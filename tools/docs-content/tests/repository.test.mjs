import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inventory } from "../../../packages/origami-ui/tests/acceptance/inventory.mjs";

const tool = fileURLToPath(new URL("..", import.meta.url));
const tsc = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin/tsc",
);

let out;

/** The generated content of one package. */
async function contentOf(slug) {
  const module = await import(pathToFileURL(join(out, `content/${slug}.generated.ts`)).href);

  return module.content;
}

before(async () => {
  out = await mkdtemp(join(tmpdir(), "docs-content-repository-"));
  execFileSync(process.execPath, [join(tool, "src/cli.ts"), "--out", join(out, "content")], {
    stdio: "pipe",
  });
});

after(async () => {
  await rm(out, { recursive: true, force: true });
});

test("the real packages' entry points, symbols and playgrounds are all documented", async () => {
  for (const slug of ["angular-router", "angular-launch", "origami-ui"]) {
    const manifest = JSON.parse(
      await readFile(join(tool, "../../packages", slug, "package.json"), "utf8"),
    );
    const { entryPoints } = await contentOf(slug);
    const importPaths = [];

    for (const subpath of Object.keys(manifest.exports)) {
      const emptyRoot = slug === "origami-ui" && subpath === ".";

      if (subpath !== "./package.json" && !subpath.startsWith("./_") && !emptyRoot) {
        importPaths.push(join(manifest.name, subpath));
      }
    }

    assert.deepEqual(
      entryPoints.map((entryPoint) => entryPoint.importPath),
      importPaths,
    );
  }

  const { entryPoints, generatedApi } = await contentOf("origami-ui");

  assert.deepEqual(generatedApi, []);

  for (const { importPath, symbols, guide } of entryPoints) {
    // The inventory is of application API, without the ɵ exports the compiler needs.
    assert.deepEqual(
      symbols.map((symbol) => symbol.name).sort(),
      inventory[importPath.slice("@loozo/origami-ui/".length)].toSorted(),
      importPath,
    );
    assert.ok(guide, `${importPath} has a guide`);

    for (const block of guide.blocks) {
      for (const control of block.controls ?? []) {
        assert.notEqual(control.kind, "fixed", `${block.demo}: ${control.name} can be edited`);
      }
    }
  }
});

test("the router's navigation and route declarations are fully described", async () => {
  const { entryPoints, generatedApi } = await contentOf("angular-router");
  const symbols = new Map();

  for (const symbol of [...entryPoints[0].symbols, ...generatedApi]) {
    symbols.set(symbol.name, symbol);
  }

  const signatures = [...symbols.get("defineRoute").signatures];

  for (const name of ["RouteHandle", "DestinationNavigation"]) {
    for (const member of symbols.get(name).members) {
      if (member.kind === "method") {
        const targets = new Set(member.signatures.map(({ params }) => params[0].descriptionHtml));

        assert.equal(targets.size, member.signatures.length, `${name}.${member.name}'s targets`);
        signatures.push(...member.signatures);
      }
    }
  }

  // defineRoute, then link and navigate for each kind of target.
  assert.equal(signatures.length, 11);

  for (const { html, params, returnsHtml, throwsHtml } of signatures) {
    assert.ok(
      params.every((param) => param.descriptionHtml !== ""),
      html,
    );
    assert.notEqual(returnsHtml, "", html);
    assert.equal(throwsHtml.length, 1, html);
  }

  for (const name of ["Handle", "Destination"]) {
    const { typeParams } = symbols.get(name);

    assert.equal(typeParams.length, 2, name);
    assert.ok(
      typeParams.every((param) => param.descriptionHtml !== ""),
      name,
    );
  }

  assert.equal(symbols.get("defineRoute").examplesHtml.length, 1);
});

test("Launch's RpcError shows its code, status and data as readonly", async () => {
  const { entryPoints } = await contentOf("angular-launch");
  const error = entryPoints[0].symbols.find((symbol) => symbol.name === "RpcError");
  const names = [];

  for (const member of error.members) {
    if (member.kind === "property" && member.readonly) {
      names.push(member.name);
    }
  }

  assert.deepEqual(names, ["code", "status", "data"]);
});

test("Launch's Effect defineRoute has its own page, which links to the root's", async () => {
  const { entryPoints } = await contentOf("angular-launch");
  const pages = [];

  for (const { importPath, symbols } of entryPoints) {
    for (const symbol of symbols) {
      if (symbol.name === "defineRoute") {
        pages.push([importPath, symbol.slug]);
      }

      if (symbol.slug === "effect-define-route") {
        assert.match(symbol.descriptionHtml, /href="angular-launch\/api\/define-route"/);
      }
    }
  }

  assert.deepEqual(pages, [
    ["@loozo/angular-launch", "define-route"],
    ["@loozo/angular-launch/effect", "effect-define-route"],
  ]);
});

test("the Toggle guide runs its demo with the component's inputs as controls", async () => {
  const { entryPoints } = await contentOf("origami-ui");
  const { guide } = entryPoints.find(({ importPath }) => importPath.endsWith("/toggle"));
  const demo = guide.blocks.find((block) => block.kind === "demo");

  assert.equal(demo.view, "playground");
  assert.deepEqual(
    demo.controls.map((control) => `${control.name}:${control.binding}:${control.kind}`),
    ["muted:model:boolean", "disabled:input:boolean"],
  );
});

test("generated modules typecheck against model.generated.ts under strict settings", async () => {
  await writeFile(
    join(out, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2022"],
        types: [],
        noUnusedLocals: true,
        noImplicitReturns: true,
        exactOptionalPropertyTypes: true,
      },
      include: ["content/*.ts", "consumer.ts"],
      // Its loaders import Angular snippet components; the docs app build typechecks them.
      exclude: ["content/demos.generated.ts"],
    }),
  );
  // The index types each listed slug as a PackageSlug.
  await writeFile(
    join(out, "consumer.ts"),
    'import { loadPackage, packages, type PackageSlug } from "./content/index.generated.js";\n\n' +
      "const slug: PackageSlug = packages[0]!.slug;\n\n" +
      "export const content = loadPackage(slug);\n",
  );

  execFileSync(process.execPath, [tsc, "-p", join(out, "tsconfig.json")], { stdio: "pipe" });
});
