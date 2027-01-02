import { codecs, search, checkDeclarations } from "./codec-declarations.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, cp, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageDirectory = fileURLToPath(new URL("../", import.meta.url));
const evidence = resolve(process.argv[2]);

await mkdir(evidence, { recursive: true });

async function run(label, command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";

  await Promise.all([
    writeFile(join(evidence, `${label}.stdout`), stdout),
    writeFile(join(evidence, `${label}.stderr`), stderr),
    writeFile(join(evidence, `${label}.exit`), `${result.status}\n`),
  ]);

  if (result.error) {
    throw result.error;
  }

  assert.equal(result.status, 0, `${label}\n${stdout}\n${stderr}`);
}

await run(
  "pack",
  "pnpm",
  ["pack", "--out", join(evidence, "router.tgz")],
  join(packageDirectory, "dist"),
);

const copies = [];

for (const name of ["first", "second"]) {
  const destination = join(evidence, name);

  await mkdir(destination);
  await run(
    `extract-${name}`,
    "tar",
    ["-xzf", join(evidence, "router.tgz"), "-C", destination],
    packageDirectory,
  );

  const extracted = join(destination, "package");

  copies.push(extracted);
  await symlink(join(packageDirectory, "node_modules"), join(extracted, "node_modules"), "dir");
}

const first = copies[0];
const second = copies[1];
const metadata = JSON.parse(await readFile(join(first, "package.json"), "utf8"));
const secondMetadata = JSON.parse(await readFile(join(second, "package.json"), "utf8"));
const source = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));

for (const [directory, declaration] of [
  [first, metadata],
  [second, secondMetadata],
]) {
  assert.equal(declaration.private, undefined);
  assert.equal(declaration.version, source.version);
  assert.equal(declaration.license, "MIT");

  const packedLicense = await readFile(join(directory, "LICENSE"), "utf8");
  const sourceLicense = await readFile(join(packageDirectory, "LICENSE"), "utf8");

  assert.equal(packedLicense, sourceLicense);
  assert.equal(declaration.peerDependencies["@angular/core"], "^22.0.0");
  assert.equal(declaration.peerDependencies["@angular/router"], "^22.0.0");

  const publicEntry = declaration.exports["."];

  assert.equal(typeof publicEntry.types, "string");
  assert.equal(typeof publicEntry.default, "string");

  const metadataEntry = declaration.exports["./package.json"];
  let metadataPath = metadataEntry;

  if (typeof metadataEntry !== "string") {
    metadataPath = metadataEntry.default;
  }

  assert.equal(metadataPath, "./package.json");

  for (const path of [publicEntry.types, publicEntry.default, metadataPath]) {
    assert.equal(path.startsWith("./"), true);
    assert.equal(path.startsWith("./dist/"), false);
    assert.equal((await stat(join(directory, path))).isFile(), true);
  }

  // ng add resolves the private ng-add schematic through the manifest.
  assert.equal(declaration.schematics, "./node/schematics/collection.json");
  assert.deepEqual(declaration["ng-add"], { save: "dependencies" });

  for (const path of [
    "node/schematics/collection.json",
    "node/schematics/setup.js",
    "node/schematics/ng-add/index.js",
    "node/schematics/ng-add/schema.json",
  ]) {
    assert.equal(
      (await stat(join(directory, path))).isFile(),
      true,
      `Packed schematic missing: ${path}`,
    );
  }
}

// The source README embeds snippets by linking to them; the packed one inlines them and ships the files.
const sourceReadme = await readFile(join(packageDirectory, "README.md"), "utf8");
const packedReadme = await readFile(join(first, "README.md"), "utf8");
const embeds = [...sourceReadme.matchAll(/^\[[^\]]*\]\((snippets\/[^)#]+)(?:#[^)]*)?\)$/gm)];

assert.ok(embeds.length > 0, "The source README embeds snippets");
assert.equal(packedReadme.includes("](snippets/"), false, "Packed README still links to snippets");

// Every snippet file ships, including generated files the embedded snippets import.
const snippetEntries = await readdir(join(packageDirectory, "snippets"), {
  recursive: true,
  withFileTypes: true,
});
const snippetFiles = [];

for (const entry of snippetEntries) {
  if (entry.isFile()) {
    snippetFiles.push(join(entry.parentPath, entry.name).slice(packageDirectory.length));
  }
}

assert.ok(
  snippetFiles.some((path) => path.endsWith(".generated.ts")),
  "Snippets include generated files",
);

for (const path of snippetFiles) {
  assert.equal((await stat(join(first, path))).isFile(), true, `Packed snippet missing: ${path}`);
}

for (const [, path] of embeds) {
  assert.ok(snippetFiles.includes(path), `README embeds a file outside snippets/: ${path}`);
}

const productDefinition = "snippets/src/routes/products/$productId/route.ts";
const productSource = await readFile(join(first, productDefinition), "utf8");

assert.ok(
  packedReadme.includes(`\`${productDefinition}\`\n\n\`\`\`ts\n${productSource.trim()}\n\`\`\`\n`),
  "Packed README inlines the product definition snippet under its caption",
);

await cp(join(packageDirectory, "tests/consumer.ts"), join(first, "consumer.ts"));

for (const name of ["nodenext", "bundler"]) {
  const config = JSON.parse(
    await readFile(join(packageDirectory, `tests/tsconfig.${name}.json`), "utf8"),
  );

  if (name === "bundler") {
    config.extends = "./tsconfig.nodenext.json";
  }

  config.files = ["consumer.ts"];
  await writeFile(join(first, `tsconfig.${name}.json`), JSON.stringify(config));
  await run(
    `typecheck-${name}`,
    "pnpm",
    ["exec", "tsc", "-p", join(first, `tsconfig.${name}.json`)],
    packageDirectory,
  );
}

const { generate } = await import(
  pathToFileURL(join(first, "node/src/generation/generate.js")).href
);
// Emit outside the package so TypeScript must name types through package exports.
const app = join(evidence, "application");
await mkdir(join(app, "node_modules/@loozo"), { recursive: true });
await symlink(first, join(app, "node_modules/@loozo/angular-router"), "dir");
await symlink(
  join(packageDirectory, "node_modules/@angular"),
  join(app, "node_modules/@angular"),
  "dir",
);
await writeFile(join(app, "package.json"), '{"type":"module","private":true}');
await mkdir(join(app, "src/routes"), { recursive: true });
await writeFile(
  join(app, "src/routes/route.ts"),
  `${codecs}
import { defineRoute } from '@loozo/angular-router';
export default defineRoute('', { search: ${search} });`,
);
await writeFile(
  join(app, "src/routes/page.ts"),
  `import { Component } from '@angular/core';
@Component({ template: '' }) export default class Page {}`,
);
await writeFile(
  join(app, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      strict: true,
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      types: [],
      declaration: true,
    },
    include: ["src/**/*.ts"],
  }),
);
await generate(
  app,
  {
    tsconfig: "tsconfig.json",
    scanDirectories: ["src/routes"],
    outDirectory: "generated",
    autoDefineRoutes: false,
  },
  () => false,
);
await checkDeclarations(app, (name) =>
  run(name, "pnpm", ["exec", "tsc", "-p", join(app, `tsconfig.${name}.json`)], packageDirectory),
);

await writeFile(join(evidence, "package.json"), '{"type":"module","private":true}');

// Native TypeScript canonicalizes equal package IDs across physical copies.
// Prove public structural branding in each real self scope, not distinct TS symbols.
for (const directory of copies) {
  await writeFile(
    join(directory, "brands.ts"),
    `
  import { defineRoute, type Route } from '@loozo/angular-router';
  const genuine = defineRoute('plain', {});
  const own: Route<'plain', {}, {}> = genuine;
  // @ts-expect-error A public structural fake lacks the private nominal brand.
  const fake: Route<'plain', {}, {}> = { path: 'plain' };
`,
  );
}

await writeFile(
  join(evidence, "tsconfig.brands.json"),
  JSON.stringify({
    compilerOptions: {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: "ES2022",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      types: [],
    },
    files: [join(first, "brands.ts"), join(second, "brands.ts")],
  }),
);
await run(
  "typecheck-brands",
  "pnpm",
  ["exec", "tsc", "-p", join(evidence, "tsconfig.brands.json")],
  packageDirectory,
);

const firstEntry = pathToFileURL(join(first, metadata.exports["."].default)).href;
const secondEntry = pathToFileURL(join(second, secondMetadata.exports["."].default)).href;
const firstCore = pathToFileURL(join(first, metadata.exports["./_core"].default)).href;
const secondCore = pathToFileURL(join(second, secondMetadata.exports["./_core"].default)).href;

await run(
  "plain-node-instances",
  process.execPath,
  [
    "--input-type=module",
    "-e",
    `
  import assert from 'node:assert/strict';
  const a = await import(${JSON.stringify(firstEntry)});
  const b = await import(${JSON.stringify(secondEntry)});
  const ac = await import(${JSON.stringify(firstCore)});
  const bc = await import(${JSON.stringify(secondCore)});
  const publicValues = ['arrayParam','booleanParam','createUrl','defineRoute','enumParam','localeUrls','numberParam','remembered','retained','serverRoutePath','stringParam','withFallback'];
  assert.deepEqual(Object.keys(a).sort(), publicValues);
  assert.deepEqual(Object.keys(b).sort(), publicValues);
  assert.notEqual(a.defineRoute, b.defineRoute);
  const local = a.defineRoute('local/$id', { params: { id: a.numberParam } });
  const foreign = b.defineRoute('foreign/$id', { params: { id: b.numberParam } });
  assert.equal(a.createUrl(a.defineRoute('child', { parent: local }), { params: { id: 7 } }), '/local/7/child');
  assert.equal(b.createUrl(b.defineRoute('child', { parent: foreign }), { params: { id: 8 } }), '/foreign/8/child');
  assert.throws(() => a.defineRoute('child', { parent: foreign }), TypeError);
  assert.throws(() => a.createUrl(foreign, { params: { id: 8 } }), TypeError);
  assert.throws(() => b.defineRoute('child', { parent: local }), TypeError);
  assert.throws(() => b.createUrl(local, { params: { id: 7 } }), TypeError);
  assert.equal(ac.defineRoute, a.defineRoute);
  // A destination is genuine only in its own physical package instance.
  const localTarget = ac.defineDestination('local/$id', { params: { id: a.numberParam } }, 'local');
  const foreignTarget = bc.defineDestination('foreign/$id', { params: { id: b.numberParam } }, 'foreign');
  assert.equal(a.createUrl(localTarget, { params: { id: 7 } }), '/local/7');
  assert.equal(b.createUrl(foreignTarget, { params: { id: 8 } }), '/foreign/8');
  assert.throws(() => a.createUrl(foreignTarget, { params: { id: 8 } }), { name: 'TypeError', message: /^Expected a genuine route or destination from this package instance$/ });
  assert.throws(() => b.createUrl(localTarget, { params: { id: 7 } }), { name: 'TypeError', message: /^Expected a genuine route or destination from this package instance$/ });
  assert.throws(() => ac.defineDestination('child', { parent: foreignTarget }, 'child'), { name: 'TypeError', message: /^Expected a genuine destination$/ });
  assert.throws(() => ac.routeOf(a.defineRoute, foreignTarget), { name: 'TypeError', message: /^Expected a genuine destination$/ });
  assert.throws(() => ac.routeOf(b.defineRoute, localTarget), { name: 'TypeError', message: /^Expected a route factory$/ });
  const localAlias = a.defineRoute('alias/$id', { params: { id: a.numberParam } }).redirect({ to: localTarget, search: { mode: 'drop' }, fragment: { mode: 'drop' } });
  const foreignAlias = b.defineRoute('alias/$id', { params: { id: b.numberParam } }).redirect({ to: foreignTarget, search: { mode: 'drop' }, fragment: { mode: 'drop' } });
  assert.equal(a.createUrl(localAlias, { params: { id: 7 } }), '/alias/7');
  assert.equal(b.createUrl(foreignAlias, { params: { id: 8 } }), '/alias/8');
  assert.throws(() => a.defineRoute('alias/$id', { params: { id: a.numberParam } }).redirect({ to: foreignTarget, search: { mode: 'drop' }, fragment: { mode: 'drop' } }), { name: 'TypeError', message: /^Redirect target must be a genuine destination$/ });
  assert.throws(() => b.defineRoute('alias/$id', { params: { id: b.numberParam } }).redirect({ to: localTarget, search: { mode: 'drop' }, fragment: { mode: 'drop' } }), { name: 'TypeError', message: /^Redirect target must be a genuine destination$/ });
  assert.throws(() => a.defineRoute('alias/$id', { params: { id: a.numberParam } }).redirect({ to: local, search: { mode: 'drop' }, fragment: { mode: 'drop' } }), { name: 'TypeError', message: /^Redirect target must be a genuine destination$/ });
  const product = a.defineRoute('products/$productId', { params: { productId: a.numberParam }, search: { tab: a.withFallback(a.enumParam(['details','reviews']), 'details') }, fragments: ['summary','reviews'] });
  assert.equal(a.createUrl(product, { params: { productId: 42 }, search: { tab: 'reviews' }, fragment: 'summary' }), '/products/42?tab=reviews#summary');
  console.log('fresh plain Node: 10 values; product URL; own core membership for routes and destinations; distinct physical instances');
`,
  ],
  evidence,
);
console.log(`Packed verification passed: ${evidence}`);
