import assert from "node:assert/strict";
import { shardedTest } from "../../../tools/test-compiler/shard.mjs";
import ts from "typescript";
import {
  mkdir,
  writeFile,
  appendFile,
  readFile,
  readdir,
  stat,
  rm,
  rename,
  symlink,
} from "node:fs/promises";
import { resolve, dirname, join, relative, sep } from "node:path";
import { createBuilderSession, runGeneration } from "../dist/generation/run.js";

const test = shardedTest(import.meta.url);
// The builders call generation internally; this is the cold run they make.
const generate = (workspace, generationOptions, stopped = () => false) =>
  runGeneration(workspace, generationOptions, stopped, "generation test");

const scratch = resolve(import.meta.dirname, "../../../examples/angular-launch/.scratch");
const options = {
  tsconfig: "tsconfig.json",
  scanDirectories: ["src/routes"],
  outDirectory: "generated",
};
let sequence = 0;

async function put(root, file, text) {
  const target = resolve(root, file);

  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text);
}

const launch = `import { defineRoute } from '@loozo/angular-launch';`;

// A leaf route under +auth: `remote` is its `.remote()` callback, `before` goes above the
// default export and `after` after `.remote(…)`.
function leaf(name, remote, { before = "", after = "" } = {}) {
  return `${launch} import parent from '../+auth/route';
${before}
export default defineRoute('${name}', {parent}).remote(${remote})${after};`;
}

// root (a stage) → +auth (pathless, the session namespace) → left (todos) and right (items).
async function fixture() {
  const root = resolve(scratch, `generation-${process.pid}-${++sequence}`);

  await mkdir(root, { recursive: true });
  await put(
    root,
    "package.json",
    JSON.stringify({ name: "launch-generated-fixture", private: true, type: "module" }),
  );
  await put(
    root,
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        skipLibCheck: true,
        experimentalDecorators: true,
        types: ["node"],
      },
      include: ["src/**/*.ts", "generated/**/*.ts"],
    }),
  );
  await put(
    root,
    "src/routes/route.ts",
    `${launch} export default defineRoute('', {}).context(async ({ request }) => ({ request, user: null as {id: string} | null, value: 7 }));`,
  );
  await put(
    root,
    "src/routes/+auth/route.ts",
    `${launch} import parent from '../route'; export default defineRoute('', {parent}).remote(({query}) => ({session: {current: query({handler: ({context}) => context.value})}}));`,
  );

  for (const [name, namespace] of [
    ["left", "todos"],
    ["right", "items"],
  ]) {
    await put(
      root,
      `src/routes/${name}/route.ts`,
      leaf(
        name,
        `({query}) => ({${namespace}: {list: query({handler: async ({context}) => ({value: context.value})})}})`,
      ),
    );
    await put(
      root,
      `src/routes/${name}/page.ts`,
      `import { Component } from '@angular/core'; @Component({selector:'fixture-${name}',template:'ok'}) export default class Page {}`,
    );
  }

  return root;
}

async function snapshot(root) {
  const result = {};

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);

      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.isFile() && entry.name.includes(".generated.")) {
        // Keyed with / on every platform, as the tests look files up.
        result[relative(root, path).split(sep).join("/")] = {
          bytes: await readFile(path, "utf8"),
          mtime: (await stat(path, { bigint: true })).mtimeNs.toString(),
        };
      }
    }
  }

  await visit(root);

  return result;
}

async function rejectUnchanged(root, expected, configuration = options) {
  const before = await snapshot(root);

  await assert.rejects(generate(root, configuration), expected);
  assert.deepEqual(await snapshot(root), before);
}

// The `routegen$own()` data of a route copy.
function ownData(copy) {
  const own = /function routegen\$own\(\) \{ return (.*); \}/.exec(copy);

  return own && JSON.parse(own[1]);
}

const appIdPattern = /bindApplication\("([a-f0-9]{64})"/;

test("cold generation writes seeded copies with their own data, the server binding and record stamps; bytes are deterministic and checked", async () => {
  const root = await fixture();

  await put(
    root,
    "src/schema.ts",
    `import type { Schema } from '@loozo/angular-launch/server';
export const schema: Schema<string, {length:number}> = {'~standard': {version:1,vendor:'test',validate: async value => {
if (typeof value !== 'string') { return {issues:[{message:'string required'}]}; }
return {value: {length: value.length}};
}}};`,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({todos: {
list: query({handler: async ({context}) => ({value: context.value})}),
length: query({input:schema, use:[checked], handler: ({input,context}) => {
// @ts-expect-error the root stage's user is nullable, and nothing narrowed it
context.user.id;
// @ts-expect-error transformed input is not the caller's string
input.toUpperCase();
return {length:input.length};
}})}})`,
      {
        before: `import { middleware, type MiddlewareArgs } from '@loozo/angular-launch/server'; import {schema} from '../../schema'; import { LeftError } from './error';
const checked = middleware(async ({context,request,input,signal,next}: MiddlewareArgs<{value:number}, {length:number}>) => {
if (!(request instanceof Request) || signal.aborted || input.length === 0 || context.value === 0) { throw new Error('unexpected'); }
return next();
});`,
        // A router step after the contributed ones: its import stays in the browser copy.
        after: `.resolve({ session: ({ remote }) => remote.session.current(), length: ({ remote }) => remote.todos.length('abc') }).errorComponent(LeftError)`,
      },
    ),
  );
  await put(
    root,
    "src/routes/left/error.ts",
    `import { Component } from '@angular/core'; @Component({selector:'fixture-left-error',template:'failed'}) export class LeftError {}`,
  );
  await put(
    root,
    "src/checks.ts",
    `import { injectRoute, type Remote, type Context } from './routes/left/route.generated';
import { injectRoute as injectAuth } from './routes/+auth/route.generated';
import { injectRoute as injectRight } from './routes/right/route.generated';
const route = injectRoute();
const result: Promise<{length:number}> = route.remote.todos.length('hello', {signal:new AbortController().signal});
const kind: 'query' = route.remote.todos.length.kind;
const session: Promise<number> = route.remote.session.current();
const resolved: number = route.data().session;
const length: {length:number} = route.data().length;
const context: Context = { request: new Request('http://test'), user: null, value: 7 };
const remote: Remote = route.remote;
route.remote.todos.list({signal:new AbortController().signal});
declare const value: unknown;
if (route.remote.todos.list.isError(value)) { if (value.code === 'INVALID_INPUT') { const issues: readonly {readonly path: readonly (string|number)[]; readonly message: string}[] = value.data.issues; void issues; } else { const data:null = value.data; } }
// @ts-expect-error missing caller input
route.remote.todos.length();
// @ts-expect-error caller is string, not validated object
route.remote.todos.length({length:1});
// @ts-expect-error no input procedure takes options only
route.remote.todos.list('input');
// @ts-expect-error an ancestor has no descendant namespace
injectAuth().remote.todos;
// @ts-expect-error a sibling's namespace isn't inherited
injectRight().remote.todos;
// @ts-expect-error cannot relabel kind
const mutation: 'mutation' = kind;
// @ts-expect-error framework errors have no declared payload factory
route.remote.todos.list.errors;
void result; void session; void resolved; void length; void context; void remote;`,
  );
  await generate(root, options);

  const first = await snapshot(root);
  const left = first["src/routes/left/route.generated.ts"].bytes;
  const auth = first["src/routes/+auth/route.generated.ts"].bytes;
  const server = first["generated/server.generated.ts"].bytes;
  const routes = first["generated/routes.generated.ts"].bytes;

  // Own data only: inherited namespaces come from the parent copy's record at runtime.
  assert.deepEqual(ownData(left), {
    remote: {
      todos: {
        methods: [
          { name: "list", input: false, kind: "query", errors: [] },
          { name: "length", input: true, kind: "query", errors: [] },
        ],
      },
    },
  });
  assert.deepEqual(ownData(auth), {
    remote: {
      session: { methods: [{ name: "current", input: false, kind: "query", errors: [] }] },
    },
  });
  assert.equal(ownData(first["src/routes/route.generated.ts"].bytes), null);
  assert.match(
    left,
    /routegen\$authoredRouteOf<typeof routegen\$Authored>\(\)\(routegen\$clientRoute, /,
  );
  assert.match(left, /import type routegen\$Authored from "\.\/route\.js";/);
  assert.match(
    left,
    /type routegen\$type_Remote = routegen\$t0<typeof routegen\$route>;\nexport type \{ routegen\$type_Remote as Remote \};/,
  );
  assert.match(
    left,
    /type routegen\$type_Context = routegen\$t1<typeof routegen\$route>;\nexport type \{ routegen\$type_Context as Context \};/,
  );
  assert.match(left, /type routegen\$Members = \{ readonly remote: routegen\$type_Remote \};/);
  assert.doesNotMatch(left, /\.remote\(|middleware|schema|Queries/);
  // The copy keeps only the router steps: the server's imports are gone with their steps.
  assert.doesNotMatch(left, /@loozo\/angular-launch\/server|\.\.\/\.\.\/schema/);
  assert.match(left, /\.resolve\(\{ session: \(\{ remote \}\) => remote\.session\.current\(\)/);
  assert.match(left, /import \{ LeftError \} from '\.\/error';/);
  assert.match(left, /\.errorComponent\(LeftError\)/);

  const id = appIdPattern.exec(server)[1];

  assert.equal(
    server,
    [
      "// @loozo/angular-launch: owned server.generated.ts",
      "import type { HandleOptions } from '@loozo/angular-launch/server';",
      "import { bindApplication, createRequestScope as scopeFor, handleChannelUpgrade, handleRpc } from '@loozo/angular-launch/_server';",
      // Declaration id order, by code unit.
      'import route0 from "../src/routes/+auth/route.js";',
      'import route1 from "../src/routes/left/route.js";',
      'import route2 from "../src/routes/right/route.js";',
      'import route3 from "../src/routes/route.js";',
      "type Entry = Parameters<typeof bindApplication>[1][number];",
      'const entry0: Entry = [route0, "src/routes/+auth/route.ts"];',
      'const entry1: Entry = [route1, "src/routes/left/route.ts"];',
      'const entry2: Entry = [route2, "src/routes/right/route.ts"];',
      'const entry3: Entry = [route3, "src/routes/route.ts"];',
      `const application = bindApplication("${id}", [entry0, entry1, entry2, entry3]);`,
      "export const createRequestScope = (request: Request) => scopeFor(application, request);",
      "export const handleRequest = (request: Request, options: HandleOptions) => handleRpc(application, request, options);",
      "export const handleUpgrade = (request: Request, options: HandleOptions) => handleChannelUpgrade(application, request, options);",
      "export { application as ɵapplication };",
      "",
    ].join("\n"),
  );

  const ssr = first["generated/ssr.generated.ts"].bytes;

  assert.match(ssr, /import \{ ɵapplication \} from '\.\/server\.generated\.js'/);
  assert.match(ssr, /provideRenderingBackend\(ɵapplication\)/);
  assert.match(ssr, /export \{ finishLaunchRendering \} from '@loozo\/angular-launch\/_ssr'/);
  assert.match(left, /from "@loozo\/angular-launch\/_client"/);

  // Every non-redirect Launch record carries its copy's extension stamp, in the table that
  // holds it: the global table or a parent's children table.
  const tables = Object.entries(first)
    .filter(([path]) => /(?:^|\/)(?:routes|children)\.generated\.ts$/.test(path))
    .map(([, file]) => file.bytes)
    .join("\n");

  assert.equal(tables.match(/\.\.\.extension\(route_\w+\)/g).length, 4);
  assert.match(routes, /readonly remote: routegen\$t0<typeof route_left_route>/);
  // The error component reaches left's record through the native options of its copy.
  assert.match(tables, /\{ \.\.\.nativeOptions\(route_left_route\),\npath: "left",/);

  await generate(root, options);
  assert.deepEqual(await snapshot(root), first);
  await generate(root, { ...options, check: true });

  const routesFile = resolve(root, "generated/routes.generated.ts");

  await writeFile(routesFile, first["generated/routes.generated.ts"].bytes + "\n// drift");

  const drift = await snapshot(root);

  // The router's regenerate and formatter hints reach Launch's check failures (README "Versions").
  await assert.rejects(
    generate(root, { ...options, check: true }),
    /Generated artifacts changed:\n[^]*\nRun ng build to update them and commit the result; this is expected after upgrading\.\nIf a formatter or linter rewrote them, exclude \*\*\/\*\.generated\.ts from it; see "Formatters and linters" in the @loozo\/angular-router README\.$/,
  );
  assert.deepEqual(await snapshot(root), drift);
});

// The binding checks each entry on its own line, not one array literal of every route's own
// type, so no entry's route escapes bindApplication's route contract.
test("each server binding entry is checked against bindApplication's route contract", async () => {
  const root = await fixture();

  await generate(root, options);

  const file = resolve(root, "generated/server.generated.ts");
  const native = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(native.config, ts.sys, root);
  const check = () => {
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const source = program.getSourceFile(file);

    return ts.getPreEmitDiagnostics(program, source).map((diagnostic) => ({
      line: source.text.split("\n")[source.getLineAndCharacterOfPosition(diagnostic.start).line],
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    }));
  };

  assert.deepEqual(check(), []);

  const server = await readFile(file, "utf8");

  // route1 (left) bound to a default export that isn't a route.
  await put(root, "generated/not-a-route.ts", "export default { notARoute: true };");
  await writeFile(
    file,
    server.replace(/^import route1 from .*$/m, 'import route1 from "./not-a-route.js";'),
  );

  const [only, ...rest] = check();

  assert.deepEqual(rest, []);
  assert.equal(only.line, 'const entry1: Entry = [route1, "src/routes/left/route.ts"];');
  assert.match(only.message, /\{ notARoute: boolean; \}.*Route<string,/);
});

test("an application whose last server-only step goes away binds no entries and declares no unused entry type", async () => {
  const root = await fixture();
  const file = resolve(root, "generated/server.generated.ts");
  // Only the server binding: it's what this file's emitter owns. Parsed after each generation,
  // so the program's roots hold the binding.
  const unused = () => {
    const native = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(native.config, ts.sys, root);
    const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noUnusedLocals: true });
    const source = program.getSourceFile(file);

    assert.ok(source);

    return ts
      .getPreEmitDiagnostics(program, source)
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  };

  await generate(root, options);
  assert.match(await readFile(file, "utf8"), /^const entry0: Entry = /m);
  assert.deepEqual(unused(), []);

  await put(root, "src/routes/route.ts", `${launch} export default defineRoute('', {});`);
  await put(
    root,
    "src/routes/+auth/route.ts",
    `${launch} import parent from '../route'; export default defineRoute('', {parent});`,
  );

  for (const name of ["left", "right"]) {
    await put(
      root,
      `src/routes/${name}/route.ts`,
      `${launch} import parent from '../+auth/route'; export default defineRoute('${name}', {parent});`,
    );
  }

  await generate(root, options);

  const server = await readFile(file, "utf8");

  assert.doesNotMatch(server, /Entry|entry\d/);
  assert.match(server, /^const application = bindApplication\("[a-f0-9]{64}", \[\]\);$/m);
  assert.deepEqual(unused(), []);
});

test("an application with noUnusedLocals and a named-outlet route generates and type-checks, with and without tanstackQuery", async () => {
  const root = await fixture();
  const tsconfig = resolve(root, "tsconfig.json");
  const native = JSON.parse(await readFile(tsconfig, "utf8"));

  native.compilerOptions.noUnusedLocals = true;
  await writeFile(tsconfig, JSON.stringify(native));
  // A named-outlet route under left: its record lives in left's children table, and RouteTypes
  // doesn't name it, so routes.generated.ts must not import its copy.
  await put(
    root,
    "src/routes/left/detail/route.ts",
    `${launch} import parent from '../route'; export default defineRoute('detail', {parent, outlet: 'detail'});`,
  );
  await put(
    root,
    "src/routes/left/detail/page.ts",
    `import { Component } from '@angular/core'; @Component({selector:'fixture-detail',template:'ok'}) export default class Page {}`,
  );

  // The consumer's own check of every generated file, under its options.
  const generatedDiagnostics = () => {
    const config = ts.readConfigFile(tsconfig, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const messages = [];

    for (const source of program.getSourceFiles()) {
      if (!source.fileName.includes(".generated.")) {
        continue;
      }

      for (const diagnostic of ts.getPreEmitDiagnostics(program, source)) {
        messages.push(
          `${relative(root, source.fileName)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
        );
      }
    }

    return messages;
  };

  for (const tanstackQuery of [false, true]) {
    await generate(root, { ...options, tanstackQuery });
    assert.deepEqual(generatedDiagnostics(), [], `tanstackQuery: ${tanstackQuery}`);
  }
});

test("the app identity is stable across route edits, relocation and a workspace move, and follows the package name", async () => {
  const root = await fixture();

  await generate(root, options, () => true);
  assert.deepEqual(await snapshot(root), {});
  await generate(root, options);

  const server = async (at) => (await snapshot(at))["generated/server.generated.ts"].bytes;
  const id = appIdPattern.exec(await server(root))[1];

  await put(
    root,
    "src/routes/route.ts",
    `${launch} export default defineRoute('', {}).context(async ({ request }) => ({ request, user: null as {id: string} | null, value: 8 }));`,
  );
  await generate(root, options);
  assert.equal(appIdPattern.exec(await server(root))[1], id);

  await rename(resolve(root, "src/routes/left"), resolve(root, "src/routes/relocated"));
  await generate(root, options);
  assert.equal(appIdPattern.exec(await server(root))[1], id);
  assert.match(await server(root), /"src\/routes\/relocated\/route\.ts"/);
  assert.equal(
    ownData((await snapshot(root))["src/routes/relocated/route.generated.ts"].bytes).remote.todos
      .methods[0].name,
    "list",
  );

  const moved = root + "-moved";

  await rename(root, moved);
  await generate(moved, options);
  assert.equal(appIdPattern.exec(await server(moved))[1], id);
  await put(
    moved,
    "package.json",
    JSON.stringify({ name: "launch-renamed-fixture", private: true, type: "module" }),
  );
  await generate(moved, options);
  assert.notEqual(appIdPattern.exec(await server(moved))[1], id);
});

// A case-only directory rename is a plain rename on Linux; on case-insensitive macOS and Windows
// volumes the old and new names are the same entry, so stale output there keeps its old path.
test("a case-only route directory rename republishes the copy and server binding under the new casing", async () => {
  const root = await fixture();

  await generate(root, options);

  const id = appIdPattern.exec((await snapshot(root))["generated/server.generated.ts"].bytes)[1];

  await rename(resolve(root, "src/routes/left"), resolve(root, "src/routes/Left"));

  const renamed = await snapshot(root);

  await assert.rejects(generate(root, { ...options, check: true }), /Generated artifacts changed/);
  assert.deepEqual(await snapshot(root), renamed);
  await generate(root, options);

  const files = await snapshot(root);
  const server = files["generated/server.generated.ts"].bytes;

  assert.equal(
    ownData(files["src/routes/Left/route.generated.ts"].bytes).remote.todos.methods[0].name,
    "list",
  );
  assert.match(server, /import route1 from "\.\.\/src\/routes\/Left\/route\.js";/);
  assert.match(server, /\[route1, "src\/routes\/Left\/route\.ts"\]/);
  assert.equal(appIdPattern.exec(server)[1], id);

  // The route's own path stays "left"; only the directory's old spelling must be gone.
  for (const [file, { bytes }] of Object.entries(files)) {
    assert.doesNotMatch(file, /left\//, file);
    assert.doesNotMatch(bytes, /left\/|_left_/, file);
  }

  await generate(root, { ...options, check: true });
});

test("generation deletes a marked rpc.generated.ts or context.generated.d.ts an earlier version wrote, and leaves unmarked ones", async () => {
  const root = await fixture();

  await generate(root, options);

  await put(
    root,
    "src/routes/left/rpc.generated.ts",
    "// @loozo/angular-launch: owned rpc.generated.ts\nimport { injectClient } from '@loozo/angular-launch/_generated';\nimport type group0 from './rpc.js';\n",
  );
  await put(
    root,
    "generated/context.generated.d.ts",
    "// @loozo/angular-launch: owned context.generated.d.ts\nimport type context from '../src/context.js';\n",
  );
  await put(root, "src/routes/right/rpc.generated.ts", "// an authored file of the same name\n");
  await assert.rejects(generate(root, { ...options, check: true }), /Generated artifacts/);
  await generate(root, options);
  await assert.rejects(readFile(resolve(root, "src/routes/left/rpc.generated.ts")), /ENOENT/);
  await assert.rejects(readFile(resolve(root, "generated/context.generated.d.ts")), /ENOENT/);
  assert.equal(
    await readFile(resolve(root, "src/routes/right/rpc.generated.ts"), "utf8"),
    "// an authored file of the same name\n",
  );
  await generate(root, { ...options, check: true });
});

// Every file below root, with its bytes and modification time in nanoseconds.
async function everything(root) {
  const result = {};

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);

      if (entry.isDirectory()) {
        await visit(path);
      } else {
        result[relative(root, path).split(sep).join("/")] = {
          bytes: (await readFile(path)).toString("base64"),
          mtime: (await stat(path, { bigint: true })).mtimeNs.toString(),
        };
      }
    }
  }

  await visit(root);

  return result;
}

test("two applications, one's output nested in the other's: each pass leaves the other's outputs and kept copies of generated files alone", async () => {
  const root = resolve(scratch, `generation-${process.pid}-${++sequence}`);
  const apps = {
    shop: {
      tsconfig: "tsconfig.shop.json",
      scanDirectories: ["src/shop"],
      outDirectory: "generated",
    },
    admin: {
      tsconfig: "tsconfig.admin.json",
      scanDirectories: ["src/admin"],
      outDirectory: "generated/admin",
    },
  };
  const pass = (app, check) => generate(root, { ...apps[app], check });

  async function expectUnresolvedImport(path) {
    const kept = await everything(root);
    const spelled = path.replaceAll(".", "\\.").replaceAll("/", "[\\\\/]");

    for (const check of [true, false]) {
      await assert.rejects(
        pass("shop", check),
        new RegExp(`${spelled}:\\d+:\\d+: Unresolved import`),
      );
      const refused = await everything(root);

      assert.deepEqual(refused, kept);
      await pass("admin", check);

      const accepted = await everything(root);

      assert.deepEqual(accepted, kept);
    }
  }

  await put(
    root,
    "package.json",
    JSON.stringify({ name: "launch-two-apps-fixture", private: true, type: "module" }),
  );

  for (const [app, { tsconfig, outDirectory }] of Object.entries(apps)) {
    await put(
      root,
      tsconfig,
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          skipLibCheck: true,
          experimentalDecorators: true,
          types: ["node"],
        },
        include: [`src/${app}/**/*.ts`, `${outDirectory}/**/*.ts`],
      }),
    );
    await put(
      root,
      `src/${app}/route.ts`,
      `${launch} export default defineRoute('${app}', {}).context(async ({ request }) => ({ request, app: '${app}' }));`,
    );
    await put(
      root,
      `src/${app}/page.ts`,
      `import { Component } from '@angular/core'; @Component({selector:'fixture-${app}',template:'${app}'}) export default class Page {}`,
    );
  }

  for (const app of ["shop", "admin"]) {
    await pass(app, false);
    await pass(app, true);
  }

  const copy = await readFile(resolve(root, "src/shop/route.generated.ts"));

  assert.match(
    copy.toString().trimEnd(),
    /\/\/ @loozo\/angular-router routegen: owned route.generated.ts$/,
  );

  // The recursive include from ng add admits the copy. Its relative imports now point at
  // the wrong files, so both modes must refuse without deleting it or changing either app.
  const fixturePath = "generated/fixtures/route.generated.ts";

  await pass("shop", true);

  // Leave a write pending so publishing before validation would change the snapshot.
  const table = "generated/routes.generated.ts";
  const clean = await everything(root);

  await appendFile(resolve(root, table), "\n");
  await put(root, fixturePath, copy);
  await expectUnresolvedImport(fixturePath);

  // Exclude just the fixtures. The shop still sees the admin app's nested output.
  const configText = await readFile(resolve(root, apps.shop.tsconfig), "utf8");
  const config = JSON.parse(configText);
  const server = await readFile(resolve(root, "generated/server.generated.ts"));

  config.exclude = ["generated/fixtures"];
  await put(root, apps.shop.tsconfig, JSON.stringify(config));
  await put(root, "generated/fixtures/server.generated.ts", server);

  // With the broken copy excluded, the shop can repair its table and only its table.
  const { [table]: drift, ...otherFiles } = await everything(root);

  assert.notEqual(drift.bytes, clean[table].bytes);
  await pass("shop", false);

  const before = await everything(root);
  const { [table]: repaired, ...afterRepair } = before;

  assert.equal(repaired.bytes, clean[table].bytes);
  assert.deepEqual(afterRepair, otherFiles);
  assert.ok(before["generated/admin/server.generated.ts"]);

  for (const [app, other] of [
    ["shop", "admin"],
    ["admin", "shop"],
  ]) {
    await pass(app, false);
    await pass(other, true);
    await pass(app, true);
    assert.deepEqual(await everything(root), before);
  }

  // A copy that the application's tsconfig includes is source: its imports no longer resolve
  // where it stands, so validation refuses the pass, and nothing changes. The other application
  // doesn't include it and passes.
  for (const [path, source] of [
    ["generated/route.generated.ts", "src/shop/route.generated.ts"],
    ["src/shop/fixtures/server.generated.ts", "generated/server.generated.ts"],
  ]) {
    const bytes = await readFile(resolve(root, source));

    await put(root, path, bytes);
    await expectUnresolvedImport(path);
    await rm(resolve(root, path));
  }

  await rm(resolve(root, "src/shop/fixtures"), { recursive: true });
  await pass("shop", true);
  await pass("admin", true);
  assert.deepEqual(await everything(root), before);
});

test("a dot-prefixed route directory beside its ordinary sibling: every generated import resolves, and a rerun writes nothing", async () => {
  const root = await fixture();
  const tsconfig = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

  // TypeScript's `**` skips directories whose names start with a dot.
  tsconfig.include.push("src/routes/.well-known/**/*.ts");
  await put(root, "tsconfig.json", JSON.stringify(tsconfig));

  for (const [name, namespace] of [
    [".well-known", "security"],
    ["well-known", "known"],
  ]) {
    // Children of the root route, so the root's children table imports down into each.
    await put(
      root,
      `src/routes/${name}/route.ts`,
      `${launch} import parent from '../route';
export default defineRoute('${name}', {parent}).remote(({query}) => ({${namespace}: {list: query({handler: async () => ({value: 1})})}}));`,
    );
    await put(
      root,
      `src/routes/${name}/page.ts`,
      `import { Component } from '@angular/core'; @Component({selector:'fixture-${namespace}',template:'ok'}) export default class Page {}`,
    );
  }

  await generate(root, options);

  const resolution = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const generated = await snapshot(root);
  const references = [];
  // Each route record of a table, with what its references resolve to.
  const records = {};

  for (const [file, { bytes }] of Object.entries(generated)) {
    const from = resolve(root, file);
    const source = ts.createSourceFile(from, bytes, ts.ScriptTarget.Latest, true);
    const target = (specifier) => {
      const found = ts.resolveModuleName(specifier, from, resolution, ts.sys).resolvedModule;

      return found ? relative(root, resolve(found.resolvedFileName)).split(sep).join("/") : null;
    };
    const bindings = new Map();

    for (const statement of source.statements) {
      const named = statement.importClause?.namedBindings;

      if (ts.isImportDeclaration(statement) && named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          bindings.set(element.name.text, target(statement.moduleSpecifier.text));
        }
      }
    }

    const lazy = (node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        return target(node.arguments[0].text);
      }

      return ts.forEachChild(node, lazy);
    };

    records[file] = [];

    function collect(node) {
      if (ts.isObjectLiteralExpression(node)) {
        const record = {};

        for (const property of node.properties) {
          if (ts.isSpreadAssignment(property) && ts.isCallExpression(property.expression)) {
            record[property.expression.expression.getText(source)] =
              property.expression.arguments.map((argument) =>
                bindings.get(argument.getText(source)),
              );
          } else if (ts.isPropertyAssignment(property)) {
            const name = property.name.getText(source);

            record[name] =
              name === "path" ? property.initializer.text : (lazy(property.initializer) ?? null);
          }
        }

        if ("path" in record) {
          records[file].push(record);
        }
      }

      ts.forEachChild(node, collect);
    }

    collect(source);

    function visit(node) {
      let argument;

      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        argument = node.moduleSpecifier;
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword
      ) {
        argument = node.arguments[0];
      }

      if (argument && ts.isStringLiteral(argument) && argument.text.startsWith(".")) {
        const found = ts.resolveModuleName(argument.text, from, resolution, ts.sys).resolvedModule;
        const target =
          found && relative(root, resolve(found.resolvedFileName)).split(sep).join("/");

        references.push({ file, specifier: argument.text, target });
      }

      ts.forEachChild(node, visit);
    }

    visit(source);
  }

  for (const { file, specifier, target } of references) {
    assert.match(specifier, /^\.\.?\//, `${file}: ${specifier}`);
    assert.ok(target, `${file}: ${specifier}`);
  }

  const targets = (file) =>
    references.filter((reference) => reference.file === file).map((r) => r.target);

  // Each record of the root's children table loads its own page, destination and route copy:
  // the dot-prefixed route's and its ordinary sibling's are never each other's.
  assert.deepEqual(
    records["src/routes/children.generated.ts"].filter(({ path }) => /known/.test(path)),
    [".well-known", "well-known"].map((name) => ({
      path: name,
      record: [`src/routes/${name}/destination.generated.ts`],
      extension: [`src/routes/${name}/route.generated.ts`],
      loadComponent: `src/routes/${name}/page.ts`,
    })),
  );

  for (const name of [".well-known", "well-known"]) {
    assert.ok(
      targets("generated/server.generated.ts").includes(`src/routes/${name}/route.ts`),
      name,
    );
    assert.ok(
      targets(`src/routes/${name}/route.generated.ts`).includes(
        `src/routes/${name}/destination.generated.ts`,
      ),
      name,
    );
  }

  await generate(root, { ...options, check: true });
  await generate(root, options);
  assert.deepEqual(await snapshot(root), generated);
});

test("every server payload import rejects native suffix redirection before writes/check", async () => {
  const route = `${launch} export default defineRoute('fake', {}).remote(({query}) => ({fake: {list: query({handler: () => 999})}}));`;
  const server = `import { bindApplication } from "@loozo/angular-launch/_server";
export const ɵapplication = bindApplication("different-application", []);`;

  for (const [target, alternate] of [
    ["generated/server.generated", server],
    ["src/routes/left/route", route],
    ["src/routes/right/route", route],
  ]) {
    const root = await fixture();

    await generate(root, options);

    const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

    config.compilerOptions.moduleSuffixes = [".fake", ""];
    config.exclude = ["**/*.fake.ts"];
    await put(root, "tsconfig.json", JSON.stringify(config));
    await put(root, `${target}.fake.ts`, alternate);

    // Independent native consumer compile proves this is a compatible payload,
    // not a rejection caused by an incidental structural type mismatch.
    const native = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(native.config, ts.sys, root);
    const consumer = ts.createProgram(parsed.fileNames, parsed.options);

    assert.deepEqual(ts.getPreEmitDiagnostics(consumer), []);
    await rejectUnchanged(root, /Generated payload import must resolve/);

    const before = await snapshot(root);

    await assert.rejects(
      generate(root, { ...options, check: true }),
      /Generated payload import must resolve/,
    );
    assert.deepEqual(await snapshot(root), before);
  }
});

test("combined semantic preflight is strict and prevents all router and Launch writes", async () => {
  const root = await fixture();

  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({todos: {list: query({handler: ({context}) => context.nonexistent})}})`,
    ),
  );
  await rejectUnchanged(root, /nonexistent/);
  await put(
    root,
    "src/routes/left/route.ts",
    leaf("left", `({query}) => ({todos: {list: query({handler: () => 7})}})`, {
      after: ".resolve({x: () => missingRouteValue})",
    }),
  );
  await rejectUnchanged(root, /missingRouteValue/);
  // Generation checks only its own domain; an unrelated application declaration
  // error is left to the application's build and no longer blocks publication.
  await put(
    root,
    "src/routes/left/route.ts",
    leaf("left", `({query}) => ({todos: {list: query({handler: () => 7})}})`),
  );
  await put(root, "src/broken.d.ts", "export interface Broken { value: MissingType; }");
  await generate(root, options);

  const stale = await fixture();

  await generate(stale, options);
  await put(
    stale,
    "generated/routes.generated.ts",
    "// @loozo/angular-router routegen: owned routes.generated.ts\n// obsolete",
  );
  await put(
    stale,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({todos: {list: query({handler: ({context}) => context.nonexistent})}})`,
    ),
  );
  await rejectUnchanged(stale, /nonexistent/);
});

test("final check covers generated outputs, declarations and direct importers but not unrelated files", async () => {
  const root = await fixture();

  await put(root, "src/unrelated.ts", "export const wrong: number = 'unrelated';");
  await generate(root, options);
  await generate(root, { ...options, check: true });

  for (const reference of [
    "import {injectRoute} from './routes/left/route.generated'; void injectRoute;",
    "export {injectRoute} from './routes/left/route.generated';",
    "export const load = () => import('./routes/left/route.generated');",
    "export type Remote = import('./routes/left/route.generated').Remote;",
    "import {handleRequest} from '../generated/server.generated'; void handleRequest;",
  ]) {
    await put(root, "src/consumer.ts", `${reference}\nexport const wrong: number = 'importer';`);
    await rejectUnchanged(root, /consumer\.ts/);
  }

  await rm(resolve(root, "src/consumer.ts"));
  await generate(root, { ...options, check: true });
});

// With an outDir, TypeScript 6 checks each source it would emit against rootDir, which otherwise
// defaults to the tsconfig's own directory. Generation defaults it to the workspace root instead,
// so an app tsconfig kept in config/ reads sources in src/; a rootDir the tsconfig or a config it
// extends sets still decides.
test("an app tsconfig in config/ checks sources against the workspace root unless a config sets rootDir", async (t) => {
  const settings = {
    omitted: {},
    explicit: { app: { rootDir: ".." } },
    inherited: { base: { rootDir: "." } },
    "narrower than the sources": { app: { rootDir: "." }, narrow: true },
  };
  const moved = {
    tsconfig: "config/tsconfig.app.json",
    scanDirectories: ["../src/routes"],
    outDirectory: "generated",
  };

  for (const [name, { app = {}, base = {}, narrow = false }] of Object.entries(settings)) {
    await t.test(`rootDir ${name}`, async () => {
      const root = await fixture();
      const baseConfig = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));
      const appConfig = JSON.stringify({
        extends: "../tsconfig.json",
        compilerOptions: app,
        include: ["../src/**/*.ts", "../generated/**/*.ts", "../tools/**/*.ts"],
      });

      Object.assign(baseConfig.compilerOptions, { outDir: "out-tsc" }, base);
      await put(root, "tsconfig.json", JSON.stringify(baseConfig));
      await put(root, "config/tsconfig.app.json", appConfig);
      // A file the app tsconfig includes outside both config/ and the scan directory.
      await put(root, "tools/format.ts", "export const format = (text: string) => text.trim();\n");

      if (narrow) {
        await rejectUnchanged(root, /TS6059/, moved);
        await rejectUnchanged(root, /TS6059/, { ...moved, check: true });
        assert.equal(await readFile(resolve(root, "config/tsconfig.app.json"), "utf8"), appConfig);

        return;
      }

      await generate(root, moved);

      const cold = await snapshot(root);

      assert.match(cold["generated/server.generated.ts"].bytes, /src\/routes\/left\/route\.ts/);
      await generate(root, { ...moved, check: true });

      const session = createBuilderSession(root, moved, "generation test");

      try {
        await session.generate();
        await session.generate();
        await session.generate({ check: true });
      } finally {
        await session.dispose();
      }

      assert.deepEqual(await snapshot(root), cold);
      assert.equal(await readFile(resolve(root, "config/tsconfig.app.json"), "utf8"), appConfig);
    });
  }
});

// Angular's own tsconfig templates set no outDir, so TypeScript checks no root and a route can
// import a source the app shares with a sibling outside the workspace; generation adds no root.
test("without an outDir, a route imports a source from outside the workspace", async () => {
  const root = await fixture();
  // Not `${root}-shared`: TypeScript tests containment in rootDir as a string prefix.
  const shared = resolve(dirname(root), `shared-${sequence}-${process.pid}/filters.ts`);
  const route = resolve(root, "src/routes/left/route.ts");
  const specifier = relative(dirname(route), shared.slice(0, -".ts".length)).split(sep).join("/");

  await put(dirname(shared), "filters.ts", "export const filters = 'shared filters';\n");
  await put(
    root,
    "src/routes/left/route.ts",
    leaf("left", `({query}) => ({todos: {list: query({handler: () => filters})}})`, {
      before: `import { filters } from '${specifier}';`,
    }),
  );

  await generate(root, options);

  const cold = await snapshot(root);

  assert.match(cold["generated/server.generated.ts"].bytes, /"src\/routes\/left\/route\.ts"/);
  await generate(root, { ...options, check: true });

  const session = createBuilderSession(root, options, "generation test");

  try {
    await session.generate();
    await session.generate({ check: true });
  } finally {
    await session.dispose();
  }

  assert.deepEqual(await snapshot(root), cold);
});

// The default is the workspace root as the file system spells it, not the app tsconfig's parent
// nor the path the workspace was reached through: the tsconfig sits two directories down, and
// generation runs through a link to the workspace from outside it.
test("an app tsconfig in config/ts/ reached through a workspace link checks sources against the real workspace root", async () => {
  const root = await fixture();
  const link = resolve(dirname(root), `link-${sequence}-${process.pid}`);
  const deep = {
    tsconfig: "config/ts/tsconfig.app.json",
    scanDirectories: ["../../src/routes"],
    outDirectory: "generated",
  };
  const baseConfig = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));
  const appConfig = JSON.stringify({
    extends: "../../tsconfig.json",
    include: ["../../src/**/*.ts", "../../generated/**/*.ts"],
  });

  baseConfig.compilerOptions.outDir = "out-tsc";
  await put(root, "tsconfig.json", JSON.stringify(baseConfig));
  await put(root, "config/ts/tsconfig.app.json", appConfig);
  await symlink(root, link, "dir");

  await generate(link, deep);

  const cold = await snapshot(root);

  assert.match(cold["generated/server.generated.ts"].bytes, /src\/routes\/left\/route\.ts/);
  await generate(link, { ...deep, check: true });

  const session = createBuilderSession(link, deep, "generation test");

  try {
    await session.generate();
    await session.generate({ check: true });
  } finally {
    await session.dispose();
  }

  assert.deepEqual(await snapshot(root), cold);
  assert.equal(await readFile(resolve(root, "config/ts/tsconfig.app.json"), "utf8"), appConfig);
});

// TypeScript's default rootDir, the tsconfig's directory, also maps a package's output paths back
// to sources below it. Generation keeps that default while the scan and output directories both
// lie inside the tsconfig's directory, so TypeScript's own root diagnostics stay as they are, and
// supplies the workspace root only when one lies outside.
test("an app tsconfig keeps its own directory as the root unless the scan or output directory lies outside it", async (t) => {
  const shop = {
    tsconfig: "projects/shop/tsconfig.json",
    scanDirectories: ["src/routes"],
    outDirectory: "projects/shop/generated",
  };

  // An app under projects/shop whose tsconfig sets an outDir. With `moved`, its routes move from
  // the workspace's src/ into projects/shop/src/; `filters` is the left route's import.
  async function nested({ rootDir, include, moved = true, filters }) {
    const root = await fixture();
    const config = {
      extends: "../../tsconfig.json",
      compilerOptions: { outDir: "out-tsc", ...(rootDir === undefined ? {} : { rootDir }) },
      include,
    };

    if (moved) {
      await mkdir(resolve(root, "projects/shop"), { recursive: true });
      await rename(resolve(root, "src"), resolve(root, "projects/shop/src"));
    }

    await put(root, "projects/shop/tsconfig.json", JSON.stringify(config));

    if (filters) {
      await put(
        root,
        `${moved ? "projects/shop/" : ""}src/routes/left/route.ts`,
        leaf(
          "left",
          `({query}) => ({todos: {list: query({handler: () => filters.has('open')})}})`,
          {
            before: `import { filters } from '${filters}';`,
          },
        ),
      );
    }

    return root;
  }

  // The workspace package maps `#filters` to the output path of projects/shop/src/filters.ts, and
  // the workspace's own src/filters.ts exports a number.
  async function packageImport(rootDir) {
    const root = await nested({
      rootDir,
      include: ["src/**/*.ts", "generated/**/*.ts"],
      filters: "#filters",
    });
    const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

    manifest.imports = {
      "#filters": {
        types: "./projects/shop/out-tsc/src/filters.js",
        default: "./projects/shop/src/filters.ts",
      },
    };
    await put(root, "package.json", JSON.stringify(manifest));
    await put(root, "projects/shop/src/filters.ts", "export const filters = new Set(['open']);\n");
    await put(root, "src/filters.ts", "export const filters = 47;\n");

    return { root, options: shop };
  }

  // Only the left route imports a source in the workspace's shared/.
  async function sharedImport(rootDir) {
    const root = await nested({
      rootDir,
      include: ["src/**/*.ts", "generated/**/*.ts"],
      filters: "../../../../../shared/filters",
    });

    await put(root, "shared/filters.ts", "export const filters = new Set(['open']);\n");

    return { root, options: shop };
  }

  // The workspace's own tsconfig with an outDir, and every source, generated files included,
  // under src/.
  async function underSrc(compilerOptions) {
    const root = await fixture();
    const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

    Object.assign(config.compilerOptions, compilerOptions);
    config.include = ["src/**/*.ts"];
    await put(root, "tsconfig.json", JSON.stringify(config));

    return { root, options: { ...options, outDirectory: "src/generated" } };
  }

  const layouts = {
    "an app's package import, inside the tsconfig's directory": () => packageImport(),
    "an app's package import with rootDir . set": () => packageImport("."),
    "a scan directory outside the tsconfig's directory": async () => ({
      root: await nested({ moved: false, include: ["../../src/**/*.ts", "generated/**/*.ts"] }),
      options: { ...shop, scanDirectories: ["../../src/routes"] },
    }),
    "an output directory outside the tsconfig's directory": async () => ({
      root: await nested({ include: ["src/**/*.ts", "../../generated/**/*.ts"] }),
      options: { ...shop, outDirectory: "generated" },
    }),
    "only an imported source outside the tsconfig's directory": {
      layout: () => sharedImport(),
      fails: /TS5011|TS6059/,
    },
    "an imported source outside with rootDir ../.. set": () => sharedImport("../.."),
    "a workspace tsconfig with an outDir and every source under src/": {
      layout: () => underSrc({ outDir: "out-tsc" }),
      fails: /TS5011/,
    },
    "the same with rootDir . set": () => underSrc({ outDir: "out-tsc", rootDir: "." }),
    "the same without an outDir": () => underSrc({}),
  };

  for (const [name, entry] of Object.entries(layouts)) {
    const { layout, fails } = typeof entry === "function" ? { layout: entry } : entry;

    await t.test(name, async () => {
      const { root, options: configuration } = await layout();

      if (fails) {
        await rejectUnchanged(root, fails, configuration);
        await rejectUnchanged(root, fails, { ...configuration, check: true });

        return;
      }

      await generate(root, configuration);

      const cold = await snapshot(root);
      const server = `${configuration.outDirectory}/server.generated.ts`;

      assert.match(cold[server].bytes, /routes\/left\/route\.ts/);
      await generate(root, { ...configuration, check: true });

      const session = createBuilderSession(root, configuration, "generation test");

      try {
        await session.generate();
        await session.generate({ check: true });
      } finally {
        await session.dispose();
      }

      assert.deepEqual(await snapshot(root), cold);
    });
  }
});

test("only __proto__ namespace/procedure is reserved before cold publication, updates or check", async () => {
  for (const [remote, diagnostic] of [
    [
      "({query}) => ({__proto__: {list: query({handler: () => 1})}})",
      "RPC namespace '__proto__' is reserved",
    ],
    [
      "({query}) => ({'__proto__': {list: query({handler: () => 1})}})",
      "RPC namespace '__proto__' is reserved",
    ],
    [
      "({query}) => ({todos: {__proto__: query({handler: () => 1})}})",
      "RPC procedure '__proto__' is reserved",
    ],
    [
      "({query}) => ({todos: {'__proto__': query({handler: () => 1})}})",
      "RPC procedure '__proto__' is reserved",
    ],
  ]) {
    const root = await fixture();
    const authored = leaf("left", remote);
    // Diagnostics name the file by its native path.
    const expected = (error) =>
      error.message.includes(`${join("src", "routes", "left", "route.ts")}:`) &&
      error.message.includes(diagnostic);

    await put(root, "src/routes/left/route.ts", authored);
    await rejectUnchanged(root, expected);
    assert.deepEqual(await snapshot(root), {});
    await assert.rejects(generate(root, { ...options, check: true }), expected);
    await put(
      root,
      "src/routes/left/route.ts",
      leaf("left", `({query}) => ({todos: {list: query({handler: () => 1})}})`),
    );
    await generate(root, options);
    await put(root, "src/routes/left/route.ts", authored);
    await rejectUnchanged(root, expected);
    await rejectUnchanged(root, expected, { ...options, check: true });
  }
});

test("ordinary constructor/toString identifiers and schema caller-input unions remain generated and precisely inferred", async () => {
  const root = await fixture();

  await put(
    root,
    "src/schema.ts",
    `import type {Schema} from '@loozo/angular-launch/server';
export const schema:Schema<string|number,{text:string}>={'~standard':{version:1,vendor:'test',validate:async value=>{
if(typeof value!=='string'&&typeof value!=='number'){return {issues:[{message:'input'}]};}
return {value:{text:String(value)}};
}}};`,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({constructor: {
constructor:query({input:schema,handler:({input})=>{
const text:string=input.text;
// @ts-expect-error transformed input is not the caller union
const caller:string|number=input;
return {text};
}}),toString:query({handler:()=>1})}})`,
      { before: "import {schema} from '../../schema';" },
    ),
  );
  await put(
    root,
    "src/routes/right/route.ts",
    leaf(
      "right",
      `({query}) => ({toString: {constructor:query({handler:()=>1}),toString:query({handler:()=>2})}})`,
    ),
  );
  await put(
    root,
    "src/checks.ts",
    `import {injectRoute as left} from './routes/left/route.generated';import {injectRoute as right} from './routes/right/route.generated';
const a:Promise<{text:string}>=left().remote.constructor.constructor('one');
const b:Promise<{text:string}>=left().remote.constructor.constructor(1);
const c:Promise<number>=left().remote.constructor.toString();
const d:Promise<number>=right().remote.toString.constructor();
const e:Promise<number>=right().remote.toString.toString();
// @ts-expect-error caller input union excludes boolean
left().remote.constructor.constructor(true);
// @ts-expect-error awaited result is not any
const wrong:Promise<string>=left().remote.constructor.constructor(1);
void a;void b;void c;void d;void e;`,
  );
  await generate(root, options);
  await generate(root, { ...options, check: true });

  const copy = await readFile(resolve(root, "src/routes/left/route.generated.ts"), "utf8");

  assert.deepEqual(ownData(copy).remote.constructor.methods, [
    { name: "constructor", input: true, kind: "query", errors: [] },
    { name: "toString", input: false, kind: "query", errors: [] },
  ]);
});

test("explicit optional schema expression is type-valid but cannot publish concrete-input metadata", async () => {
  const root = await fixture();

  await generate(root, options);
  await put(
    root,
    "src/schema.ts",
    `import type {Schema} from '@loozo/angular-launch/server';
const schema:Schema<string,string>={'~standard':{version:1,vendor:'test',validate:value=>{
if(typeof value!=='string'){return {issues:[{message:'input'}]};}return {value};
}}};
export const optionalSchema:Schema<string,string>|undefined=Math.random()>0.5?schema:undefined;`,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({todos: {list: query({input: optionalSchema, handler: () => 1})}})`,
      {
        before: "import {optionalSchema} from '../../schema';",
      },
    ),
  );

  const native = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(native.config, ts.sys, root);
  const consumer = ts.createProgram(parsed.fileNames, parsed.options);

  assert.deepEqual(ts.getPreEmitDiagnostics(consumer), []);

  const expected = (error) =>
    error.message.includes(`${join("src", "routes", "left", "route.ts")}:`) &&
    error.message.includes("An explicit procedure input must have a concrete Standard Schema type");

  await rejectUnchanged(root, expected);
  await rejectUnchanged(root, expected, { ...options, check: true });

  for (const file of Object.keys(await snapshot(root))) {
    await rm(resolve(root, file));
  }

  await rejectUnchanged(root, expected);
  assert.deepEqual(await snapshot(root), {});
});

test("namespaces are unique across the app, and a route from another extension fails", async () => {
  const cases = [
    [
      "ancestry",
      (root) =>
        put(
          root,
          "src/routes/left/route.ts",
          leaf("left", `({query}) => ({session: {x: query({handler: () => 7})}})`),
        ),
      /Duplicate RPC namespace: session; also declared in .*\+auth[\\/]route\.ts/,
    ],
    [
      "sibling",
      (root) =>
        put(
          root,
          "src/routes/right/route.ts",
          leaf("right", `({query}) => ({todos: {x: query({handler: () => 7})}})`),
        ),
      /Duplicate RPC namespace: todos/,
    ],
    [
      "one route",
      (root) =>
        put(
          root,
          "src/routes/left/route.ts",
          leaf(
            "left",
            `({query}) => ({todos: {x: query({handler: () => 7})}, items2: {y: query({handler: () => 1})}, items: {z: query({handler: () => 1})}})`,
          ),
        ),
      /Duplicate RPC namespace: items/,
    ],
    [
      "identifier",
      (root) =>
        put(
          root,
          "src/routes/left/route.ts",
          leaf("left", `({query}) => ({'two words': {x: query({handler: () => 7})}})`),
        ),
      /RPC namespaces must be identifier names/,
    ],
    [
      "another extension",
      async (root) => {
        await put(
          root,
          "node_modules/fake-route-extension/package.json",
          JSON.stringify({
            name: "fake-route-extension",
            type: "module",
            exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
          }),
        );
        await put(
          root,
          "node_modules/fake-route-extension/index.d.ts",
          `import type { ExtensionSpec, InputContribution, RouteFactory, StepSignature } from '@loozo/angular-router/_core';
interface TagStep extends StepSignature { readonly parameters: [tag: string]; readonly own: {}; }
interface TagInput extends InputContribution { readonly input: {}; }
declare const witness: unique symbol;
export interface TagSpec extends ExtensionSpec {
  readonly steps: readonly [{ name: 'tag'; type: TagStep; serverOnly: true; arity: { min: 1; max: 1 } }];
  readonly input: TagInput;
  readonly witness: typeof witness;
}
export declare const defineRoute: RouteFactory<TagSpec>;`,
        );
        await put(
          root,
          "node_modules/fake-route-extension/index.js",
          `import { createRouteFactory } from '@loozo/angular-router/_core';
export const defineRoute = createRouteFactory({ steps: [{ name: 'tag', serverOnly: true, arity: { min: 1, max: 1 } }], input: () => ({}), handle: () => ({}) });`,
        );
        await put(
          root,
          "src/routes/tagged/route.ts",
          `import { defineRoute } from 'fake-route-extension'; export default defineRoute('tagged', {}).tag('x');`,
        );
        await put(
          root,
          "src/routes/tagged/page.ts",
          `import { Component } from '@angular/core'; @Component({selector:'fixture-tagged',template:'ok'}) export default class Page {}`,
        );
      },
      /src[\\/]routes[\\/]tagged[\\/]route\.ts:.*Route uses a route extension that isn't Launch's defineRoute/,
    ],
  ];

  for (const [label, mutate, expected] of cases) {
    const root = await fixture();

    await mutate(root);
    await rejectUnchanged(root, expected);
    console.log(`qualified ${label}`);
  }
});

test("a stage below the first may return any object type, such as a union or one with an optional key", async () => {
  const stage = (value) =>
    `${launch} import parent from '../route'; export default defineRoute('', {parent}).context(${value}).remote(({query}) => ({session: {current: query({handler: ({context}) => context.value})}}));`;

  for (const value of [
    "({ context }) => (Math.random() > 0.5 ? { value: context.value, mode: 'a' as const } : { value: context.value, mode: 'b' as const, extra: 1 })",
    "({ context }): { value: number; role?: string } => ({ value: context.value })",
  ]) {
    const root = await fixture();

    await put(root, "src/routes/+auth/route.ts", stage(value));
    await generate(root, options);
  }
});

test(".remote()'s builder callback rejects renames, defaults, rest, non-arrows, block bodies, foreign calls and unknown keys", async () => {
  const shape = /arrow function destructuring query, mutation, stream, channel and\/or file/;
  const binding =
    /may only destructure query, mutation, stream, channel and file, without renaming/;
  const cases = [
    [`({ query: read }) => ({ todos: { x: read({ handler: () => 1 }) } })`, binding],
    [
      `({ query = undefined as never }) => ({ todos: { x: query({ handler: () => 1 }) } })`,
      binding,
    ],
    [`({ ...builders }) => ({ todos: { x: builders.query({ handler: () => 1 }) } })`, binding],
    [`({ query, other }: any) => ({ todos: { x: query({ handler: () => 1 }) } })`, shape],
    [`function ({ query }) { return { todos: { x: query({ handler: () => 1 }) } }; }`, shape],
    [`build`, shape],
    [`async ({ query }) => ({ todos: { x: query({ handler: () => 1 }) } })`, shape],
    [`(builders) => ({ todos: { x: builders.query({ handler: () => 1 }) } })`, shape],
    [`({ query }) => { return { todos: { x: query({ handler: () => 1 }) } }; }`, shape],
    [`({ query }) => (namespaces)`, /RPC namespaces must be an inline object/],
    [`({ query }) => ({ todos: procedures })`, /RPC procedures must be an inline object/],
    [
      `({ query }) => ({ todos: { x: helper({ handler: () => 1 }) } })`,
      /callback's query, mutation, stream, channel or file/,
    ],
    [
      `({ query }) => ({ todos: { x: (query)({ handler: () => 1 }) } })`,
      /callback's query, mutation, stream, channel or file/,
    ],
    [
      `({ query }) => ({ todos: { x: query({ handler: () => 1, canActivate: [] }) } })`,
      /Unsupported Launch option: canActivate/,
    ],
    [
      `({ query }) => ({ todos: { x: query({ handler: () => 1, kind: 'mutation' }) } })`,
      /Unsupported Launch option: kind/,
    ],
    [
      `({ query }) => ({ todos: { x: query({ handler: () => 1 }), x: query({ handler: () => 2 }) } })`,
      /unique keys|Duplicate/,
    ],
    [
      `({ query }) => ({ todos: { x: query({ input: undefined as never }) } })`,
      /query requires handler/,
    ],
  ];

  for (const [remote, expected] of cases) {
    const root = await fixture();

    await put(
      root,
      "src/routes/left/route.ts",
      leaf("left", remote, {
        before: `const build = ({ query }: any) => ({ todos: { x: query({ handler: () => 1 }) } });
const helper = (options: unknown) => options;
const namespaces = {};
const procedures = {};
void build; void helper; void namespaces; void procedures;`,
      }),
    );
    await rejectUnchanged(root, expected);
  }
});

test("stale owned imports, escapes and links are refused before any write", async () => {
  const root = await fixture();

  await generate(root, options);

  const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

  config.exclude = ["src/routes/stale"];
  await put(root, "tsconfig.json", JSON.stringify(config));
  await put(
    root,
    "src/routes/stale/rpc.generated.ts",
    "// @loozo/angular-launch: owned rpc.generated.ts\nexport const stale=1;",
  );
  // An import of a file generation is about to delete fails the run.
  await put(root, "src/routes/stray.ts", `import './stale/rpc.generated';`);
  await rejectUnchanged(root, /Generated import is not a retained/);
  await rm(resolve(root, "src/routes/stray.ts"));
  await generate(root, options);
  await assert.rejects(readFile(resolve(root, "src/routes/stale/rpc.generated.ts")), /ENOENT/);

  const beforeEscape = await snapshot(root);

  await assert.rejects(
    generate(root, { ...options, outDirectory: "../escaped-output" }),
    /escapes application/,
  );
  assert.deepEqual(await snapshot(root), beforeEscape);
  await symlink(resolve(root, "src/routes/route.ts"), resolve(root, "generated/unsafe.ts"));
  await rejectUnchanged(root, /symbolic link/);
});

test("generated copies preserve DTO interfaces and exact awaited/transformed types without index signatures", async () => {
  const root = await fixture();

  await put(
    root,
    "src/dto.ts",
    `import type {Schema} from '@loozo/angular-launch/server';
export interface Todo {id:string;title:string;completed:boolean}
export interface ReadonlyTodo {readonly id:string;readonly details:{readonly title:string};readonly tags:readonly string[]}
export interface Input {readonly id:string}
export interface MutableInput {id:string}
export type AliasInput={readonly id:string};
export type AliasTodo={readonly id:string;completed:boolean};
export interface Transformed {readonly id:string;readonly length:number}
export const schema:Schema<Input,Transformed>={'~standard':{version:1,vendor:'test',validate:async value=>{
if(typeof value!=='object'||value===null||!('id' in value)||typeof value.id!=='string'){return {issues:[{message:'id'}]};}
return {value:{id:value.id,length:value.id.length}};
}}};
export const identity:Schema<Input,Input>={'~standard':{version:1,vendor:'test',validate:value=>{
if(typeof value!=='object'||value===null||!('id' in value)||typeof value.id!=='string'){return {issues:[{message:'id'}]};}
return {value:{id:value.id}};
}}};
export const mutableIdentity:Schema<MutableInput,MutableInput>=identity;
export const aliasIdentity:Schema<AliasInput,AliasInput>=identity;
export async function aliasTodo():Promise<AliasTodo>{return {id:'1',completed:false};}
export const functionInput:Schema<{bad:()=>number},null>={'~standard':{version:1,vendor:'test',validate:()=>({value:null})}};
export const undefinedInput:Schema<{bad:undefined},null>={'~standard':{version:1,vendor:'test',validate:()=>({value:null})}};
export const dateSchema:Schema<Date,Date>={'~standard':{version:1,vendor:'test',validate:value=>{
if(value instanceof Date){return {value};}return {issues:[{message:'date'}]};
}}};
export async function list():Promise<Todo[]>{return [{id:'1',title:'Todo',completed:false}];}
export async function readonlyList():Promise<readonly ReadonlyTodo[]>{return [{id:'1',details:{title:'Todo'},tags:['one']}];}
export function tuple():readonly [string,number]{return ['one',1];}`,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query}) => ({todos: {
list:query({handler:list}),readonlyList:query({handler:readonlyList}),tuple:query({handler:tuple}),
get:query({input:schema,use:[middleware(async({input,next}:MiddlewareArgs<unknown,Transformed>)=>{const transformed:Transformed=input;void transformed;return next();})],handler:async({input,context})=>{
const exact:Transformed=input;const value:number=context.value;
// @ts-expect-error handler sees transformed output, not caller string
const wrong:string=input;
return {id:exact.id,title:String(value),completed:false} satisfies Todo;
}}),
identity:query({input:identity,handler:({input})=>{const exact:Input=input;return exact;}}),
mutable:query({input:mutableIdentity,handler:({input})=>input}),
alias:query({input:aliasIdentity,handler:aliasTodo}),
// @ts-expect-error Date result is not structural JSON
badDate:query({handler:()=>new Date()}),
// @ts-expect-error awaited Date result is not JSON
badAsyncDate:query({handler:async()=>new Date()}),
// @ts-expect-error undefined result is not JSON
badUndefined:query({handler:()=>undefined}),
// @ts-expect-error void result is not JSON
badVoid:query({handler:()=>{}}),
// @ts-expect-error function result is not JSON
badFunction:query({handler:()=>()=>1}),
// @ts-expect-error nested undefined result is not JSON
badNested:query({handler:()=>({value:undefined})}),
// @ts-expect-error Date caller input is not JSON
badInput:query({input:dateSchema,handler:()=>null}),
// @ts-expect-error function caller field is not JSON
badFunctionInput:query({input:functionInput,handler:()=>null}),
// @ts-expect-error undefined caller field is not JSON
badUndefinedInput:query({input:undefinedInput,handler:()=>null}),
}})`,
      {
        before: `import {middleware,type MiddlewareArgs} from '@loozo/angular-launch/server';
import {schema,identity,mutableIdentity,aliasIdentity,aliasTodo,functionInput,undefinedInput,dateSchema,list,readonlyList,tuple} from '../../dto';
import type {Input,Transformed,Todo} from '../../dto';`,
      },
    ),
  );
  await put(
    root,
    "src/checks.ts",
    `import {injectRoute} from './routes/left/route.generated';
import type {Todo,ReadonlyTodo,Input,MutableInput,AliasTodo} from './dto';
import {handleRequest, createRequestScope} from '../generated/server.generated';
const handled:Promise<Response|null>=handleRequest(new Request('http://test'),{allowedHosts:['test'],allowedOrigins:['https://public.test']});
// @ts-expect-error handleRequest requires options
handleRequest(new Request('http://test'));
// @ts-expect-error allowedHosts is required
handleRequest(new Request('http://test'),{allowedOrigins:[]});
// Creating a scope is synchronous and runs nothing.
const scope=createRequestScope(new Request('http://test'));
const request:Request=scope.request;
// @ts-expect-error a scope holds no context value
scope.value;
void handled;void request;
const rpc=injectRoute().remote;
const todos:Promise<Todo[]>=rpc.todos.list();
const readonlyTodos:Promise<readonly ReadonlyTodo[]>=rpc.todos.readonlyList();
const tuple:Promise<readonly [string,number]>=rpc.todos.tuple();
const value:Promise<Todo>=rpc.todos.get({id:'1'});
const identity:Promise<Input>=rpc.todos.identity({id:'1'});
const mutableInputResult:Promise<MutableInput>=rpc.todos.mutable({id:'1'});
const alias:Promise<AliasTodo>=rpc.todos.alias({id:'1'});
const kind:'query'=rpc.todos.get.kind;
// @ts-expect-error caller interface requires id
rpc.todos.get({});
// @ts-expect-error caller is not transformed shape
rpc.todos.get({id:'1',length:1});
// @ts-expect-error exact awaited interface fields, not unknown or any
const wrong:Promise<{missing:string}[]>=rpc.todos.list();
// @ts-expect-error readonly result remains readonly
const mutable:Promise<ReadonlyTodo[]>=rpc.todos.readonlyList();
void todos;void readonlyTodos;void tuple;void value;void identity;void kind;void mutableInputResult;void alias;`,
  );
  await generate(root, options);
  await generate(root, { ...options, check: true });
});

const contractSchemas = `
import type { Schema } from '@loozo/angular-launch/server';
export interface IdInput { readonly id: string; }
export interface ErrorData { readonly id: string; readonly length: number; }
export const schema: Schema<IdInput, ErrorData> = {
  '~standard': {
    version: 1,
    vendor: 'contracts',
    async validate(value) {
      if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') {
        return { issues: [{ message: 'id required' }] };
      }

      return { value: { id: value.id.trim(), length: value.id.trim().length } };
    },
  },
};
export const idSchema: Schema<IdInput> = {
  '~standard': { version: 1, vendor: 'contracts', validate(value) {
    if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') {
      return { issues: [{ message: 'id required' }] };
    }
    return { value: { id: value.id } };
  } },
};
export const dateInputSchema: Schema<Date, string> = {
  '~standard': { version: 1, vendor: 'contracts', async validate(value) {
    if (!(value instanceof Date)) { return { issues: [{ message: 'Date required' }] }; }
    return { value: value.toISOString() };
  } },
};
export const nullSchema: Schema<null> = {
  '~standard': { version: 1, vendor: 'contracts', validate(value) {
    if (value !== null) { return { issues: [{ message: 'null required' }] }; }
    return { value: null };
  } },
};
export interface RoomInput { readonly room: string; }
export interface TextInput { readonly text: string; }
function object<Value>(key: string): Schema<Value> {
  return {
    '~standard': { version: 1, vendor: 'contracts', validate(value) {
      if (typeof value !== 'object' || value === null || !(key in value)) {
        return { issues: [{ message: key + ' required' }] };
      }
      return { value: value as Value };
    } },
  };
}
export const room = object<RoomInput>('room');
export const text = object<TextInput>('text');
export const maybe: Schema<TextInput> | undefined = text;
`;

test("mutations and declared errors preserve exact inputs, awaited outputs, code/data narrowing and browser-only metadata", async () => {
  const root = await fixture();

  await put(root, "src/schema.ts", contractSchemas);
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({ query, mutation }) => ({ todos: {
  list: query({ handler: () => ({ value: 1 }) }),
  complete: mutation({
    input: schema,
    errors: {
      NOT_FOUND: { status: 404, message: 'Todo does not exist', data: schema },
      EMPTY: { status: 409, message: 'Empty', data: nullSchema },
      RAW_DATE: { status: 409, message: 'Timestamp', data: dateInputSchema },
    },
    handler: async ({ input, context, errors }) => {
      const length: number = input.length;
      const value: number = context.value;
      const thrown: Error = errors.NOT_FOUND({ id: input.id });
      const noData: Error = errors.EMPTY(null);
      const dateError: Error = errors.RAW_DATE(new Date());
      // @ts-expect-error server factory accepts raw schema input, not output
      errors.RAW_DATE('2026-01-01');
      // @ts-expect-error factory accepts schema input, not its transformed output alone
      errors.NOT_FOUND({ length: 1 });
      // @ts-expect-error invalid data input
      errors.NOT_FOUND({ id: 1 });
      // @ts-expect-error only current declaration factories exist
      errors.UNKNOWN(null);
      void thrown; void noData; void dateError; void value;
      return { id: input.id, length };
    },
  }),
} })`,
      { before: "import { schema, nullSchema, dateInputSchema } from '../../schema';" },
    ),
  );
  await put(
    root,
    "src/mutation-checks.ts",
    `
import { injectRoute } from './routes/left/route.generated';
import type { InputIssue, InvalidInputData, RpcError } from '@loozo/angular-launch';
const rpc = injectRoute().remote;
const result: Promise<{ id: string; length: number }> = rpc.todos.complete({ id: 'todo' }, { transferCache: false });
const kind: 'mutation' = rpc.todos.complete.kind;
rpc.todos.list({ transferCache: true });
declare const error: unknown;
if (rpc.todos.complete.isError(error)) {
  if (error.code === 'NOT_FOUND') {
    const id: string = error.data.id;
    const length: number = error.data.length;
    const declared: RpcError<'NOT_FOUND', { readonly id: string; readonly length: number }> = error;
    // @ts-expect-error declared data is not null
    const frameworkData: null = error.data;
    void id; void length; void declared; void frameworkData;
  } else if (error.code === 'RAW_DATE') {
    const serialized: string = error.data;
    // @ts-expect-error public data is transformed JSON, not raw Date
    const raw: Date = error.data;
    void serialized; void raw;
  } else if (error.code === 'INVALID_INPUT') {
    const data: InvalidInputData = error.data;
    const issue: InputIssue | undefined = error.data.issues[0];
    const framework: RpcError<'INVALID_INPUT', InvalidInputData> = error;
    // @ts-expect-error INVALID_INPUT data is not null
    const nullData: null = error.data;
    // @ts-expect-error issues are read-only
    error.data.issues.push({ path: [], message: '' });
    void data; void issue; void framework; void nullData;
  } else {
    const noData: null = error.data;
    void noData;
  }
}
// @ts-expect-error mutation requires input
rpc.todos.complete();
// @ts-expect-error invalid caller input
rpc.todos.complete({ id: 1 });
// @ts-expect-error mutation cannot opt into transfer cache
rpc.todos.complete({ id: 'todo' }, { transferCache: true });
// @ts-expect-error cannot relabel mutation
const query: 'query' = kind;
// @ts-expect-error no client error factories
rpc.todos.complete.errors;
void result; void query;
`,
  );
  await generate(root, options);
  await generate(root, { ...options, check: true });

  const first = await snapshot(root);
  const copy = first["src/routes/left/route.generated.ts"].bytes;

  assert.deepEqual(ownData(copy).remote.todos.methods[1], {
    name: "complete",
    input: true,
    kind: "mutation",
    errors: [
      { code: "NOT_FOUND", status: 404, message: "Todo does not exist" },
      { code: "EMPTY", status: 409, message: "Empty" },
      { code: "RAW_DATE", status: 409, message: "Timestamp" },
    ],
  });
  assert.doesNotMatch(copy, /validate|~standard|nullSchema|handler/);
  await generate(root, options);
  assert.deepEqual(await snapshot(root), first);
});

test("streams yield strict JSON, type their client as an async iterable and stay out of route.queries", async () => {
  const root = await fixture();

  await put(root, "src/schema.ts", contractSchemas);
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({ query, stream }) => ({ todos: {
  list: query({ handler: () => ({ value: 1 }) }),
  watch: stream({
    input: idSchema,
    errors: { GONE: { status: 410, message: 'Gone', data: nullSchema } },
    handler: async function* ({ input, context, errors, signal }) {
      const value: number = context.value;
      const gone: Error = errors.GONE(null);
      void gone; void signal;
      yield { id: input.id, value };
    },
  }),
  numbers: stream({ handler: ({ signal }) => numbers(signal) }),
  // @ts-expect-error yielded values must be strict JSON
  dates: stream({ handler: async function* () { yield new Date(); } }),
  // @ts-expect-error a returned value would be lost
  returns: stream({ handler: async function* () { yield 1; return 2; } }),
} })`,
      {
        before: `import { idSchema, nullSchema } from '../../schema';
async function* numbers(signal: AbortSignal) { if (!signal.aborted) { yield 1; } }`,
      },
    ),
  );
  await put(
    root,
    "src/stream-checks.ts",
    `
import { injectRoute } from './routes/left/route.generated';
const route = injectRoute();
const rpc = route.remote;
const watched: AsyncIterable<{ id: string; value: number }> = rpc.todos.watch({ id: 'a' }, { signal: AbortSignal.timeout(1) });
const numbers: AsyncIterable<number> = rpc.todos.numbers();
const kind: 'stream' = rpc.todos.watch.kind;
declare const error: unknown;
if (rpc.todos.watch.isError(error) && error.code === 'GONE') {
  const data: null = error.data;
  void data;
}
// @ts-expect-error streams don't use the transfer cache
rpc.todos.numbers({ transferCache: false });
// @ts-expect-error stream requires input
rpc.todos.watch();
// @ts-expect-error a stream isn't a promise
rpc.todos.numbers().then;
route.queries.todos.list.queryOptions();
// @ts-expect-error streams have no TanStack options
route.queries.todos.watch;
void watched; void numbers; void kind;
`,
  );
  await generate(root, { ...options, tanstackQuery: true });
  await generate(root, { ...options, tanstackQuery: true, check: true });

  const copy = (await snapshot(root))["src/routes/left/route.generated.ts"].bytes;

  assert.deepEqual(ownData(copy).remote.todos.methods.slice(1, 3), [
    {
      name: "watch",
      input: true,
      kind: "stream",
      errors: [{ code: "GONE", status: 410, message: "Gone" }],
    },
    { name: "numbers", input: false, kind: "stream", errors: [] },
  ]);
});

test("channels type their client by yields and message schema, get handleUpgrade and stay out of route.queries", async () => {
  const root = await fixture();
  const channels = (talk = "message: text, ", list = "") =>
    leaf(
      "left",
      `({ query, channel }) => ({ todos: {
  list: query({ ${list}handler: () => ({ value: 1 }) }),
  talk: channel({
    input: room,
    message: text,
    errors: { GONE: { status: 410, message: 'Gone', data: nullSchema } },
    handler: async function* ({ input, messages, context, errors, signal }) {
      const value: number = context.value;
      const gone: Error = errors.GONE(null);
      void gone; void signal;
      yield { kind: 'history' as const, text: input.room, value };
      for await (const message of messages) {
        const said: string = message.text;
        yield { kind: 'echo' as const, text: said, value };
      }
    },
  }),
  bare: channel({ ${talk}handler: async function* () { yield 1; } }),
  // @ts-expect-error yielded values must be strict JSON
  dates: channel({ message: text, handler: async function* () { yield new Date(); } }),
} })`,
      { before: "import { room, text, maybe, nullSchema } from '../../schema'; void maybe;" },
    );

  await put(root, "src/schema.ts", contractSchemas);
  await put(root, "src/routes/left/route.ts", channels());
  await put(
    root,
    "src/channel-checks.ts",
    `
import { injectRoute } from './routes/left/route.generated';
import type { Channel, Connection } from '@loozo/angular-launch';
type Event = { readonly kind: 'history' | 'echo'; readonly text: string; readonly value: number };
const route = injectRoute();
const rpc = route.remote;
const talk: Channel<Event, { readonly text: string }> = rpc.todos.talk({ room: 'a' }, { signal: AbortSignal.timeout(1) });
void talk.send({ text: 'hi' });
// @ts-expect-error the message schema's input type
void talk.send({ words: 'hi' });
const bare: Channel<number, { readonly text: string }> = rpc.todos.bare();
const kind: 'channel' = rpc.todos.talk.kind;
// @ts-expect-error channel requires input
rpc.todos.talk();
// @ts-expect-error channels don't use the transfer cache
rpc.todos.bare({ transferCache: false });
const lines: Connection<string[], { readonly text: string }> = rpc.todos.talk.connect({
  input: () => ({ room: 'a' }),
  initial: () => [] as string[],
  reduce: (state, event) => [...state, event.kind],
});
// @ts-expect-error a channel with input needs the input option
rpc.todos.talk.connect({ initial: () => null });
route.queries.todos.list.queryOptions();
// @ts-expect-error channels have no TanStack options
route.queries.todos.talk;
void bare; void kind; void lines;
`,
  );
  await generate(root, { ...options, tanstackQuery: true });
  await generate(root, { ...options, tanstackQuery: true, check: true });

  const files = await snapshot(root);
  const copy = files["src/routes/left/route.generated.ts"].bytes;

  assert.deepEqual(ownData(copy).remote.todos.methods.slice(1, 3), [
    {
      name: "talk",
      input: true,
      kind: "channel",
      errors: [{ code: "GONE", status: 410, message: "Gone" }],
    },
    { name: "bare", input: false, kind: "channel", errors: [] },
  ]);
  assert.match(
    files["generated/server.generated.ts"].bytes,
    /export const handleUpgrade = \(request: Request, options: HandleOptions\) => handleChannelUpgrade\(application, request, options\);/,
  );

  // A channel needs its message schema, and only a channel takes one.
  await rm(resolve(root, "src/channel-checks.ts"));
  await put(root, "src/routes/left/route.ts", channels(""));
  await rejectUnchanged(root, /channel requires message/);
  await put(root, "src/routes/left/route.ts", channels(undefined, "message: text, "));
  await rejectUnchanged(root, /Unsupported Launch option: message/);
  // Its type must be concrete, as for an input schema.
  await put(root, "src/routes/left/route.ts", channels("message: maybe, "));
  await rejectUnchanged(root, /A channel's message must have a concrete Standard Schema type/);
});

test("file procedures take the query options, record kind file, type url() and a Blob call, and stay out of route.queries", async () => {
  const root = await fixture();
  const files = (content = "input: room, ", extra = "") =>
    leaf(
      "left",
      `({ query, file }) => ({ todos: {
  list: query({ handler: () => ({ value: 1 }) }),
  content: file({
    ${content}${extra}use: [async ({ next }) => next()],
    errors: { GONE: { status: 410, message: 'Gone', data: nullSchema } },
    handler: ({ errors }) => {
      void errors;
      return new File(['x'], 'a.txt', { type: 'text/plain' });
    },
  }),
  bare: file({ handler: async () => new Blob(['x']) }),
} })`,
      {
        before:
          "import { room, text, maybe, nullSchema } from '../../schema'; void maybe; void text;",
      },
    );

  await put(root, "src/schema.ts", contractSchemas);
  await put(root, "src/routes/left/route.ts", files());
  await put(
    root,
    "src/file-checks.ts",
    `
import { injectRoute } from './routes/left/route.generated';
import type { FileCallOptions } from '@loozo/angular-launch';
const route = injectRoute();
const rpc = route.remote;
const options: FileCallOptions = { signal: AbortSignal.timeout(1) };
const blob: Promise<Blob> = rpc.todos.content({ room: 'a' }, options);
const href: string = rpc.todos.content.url({ room: 'a' });
const bare: string = rpc.todos.bare.url();
const kind: 'file' = rpc.todos.content.kind;
// @ts-expect-error a file with input needs it
rpc.todos.content();
// @ts-expect-error url() takes the input schema's input type
rpc.todos.content.url({ words: 'a' });
// @ts-expect-error files don't use the transfer cache
rpc.todos.bare({ transferCache: false });
route.queries.todos.list.queryOptions();
// @ts-expect-error files have no TanStack options
route.queries.todos.content;
void blob; void href; void bare; void kind;
`,
  );
  await generate(root, { ...options, tanstackQuery: true });
  await generate(root, { ...options, tanstackQuery: true, check: true });

  const copy = (await snapshot(root))["src/routes/left/route.generated.ts"].bytes;

  assert.deepEqual(ownData(copy).remote.todos.methods.slice(1, 3), [
    {
      name: "content",
      input: true,
      kind: "file",
      errors: [{ code: "GONE", status: 410, message: "Gone" }],
    },
    { name: "bare", input: false, kind: "file", errors: [] },
  ]);

  // Only a channel takes a message; a file's input must be concrete, as for every kind.
  await rm(resolve(root, "src/file-checks.ts"));
  await put(root, "src/routes/left/route.ts", files(undefined, "message: text, "));
  await rejectUnchanged(root, /Unsupported Launch option: message/);
  await put(root, "src/routes/left/route.ts", files("input: maybe, "));
  await rejectUnchanged(
    root,
    /An explicit procedure input must have a concrete Standard Schema type/,
  );
  // A renamed file binding, and a file taken from a helper, name file in their message.
  await put(
    root,
    "src/routes/left/route.ts",
    leaf("left", `({ file: serve }) => ({ todos: { x: serve({ handler: () => new Blob([]) }) } })`),
  );
  await rejectUnchanged(
    root,
    /may only destructure query, mutation, stream, channel and file, without renaming/,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf("left", `({ file }) => ({ todos: { x: helper({ handler: () => new Blob([]) }) } })`, {
      before: "const helper = (options: unknown) => options; void file;",
    }),
  );
  await rejectUnchanged(root, /callback's query, mutation, stream, channel or file/);
});

test("declared error static DSL and schema/type/provenance failures reject cold, update and check without any publication", async () => {
  const cases = [
    "NOT_FOUND: { status: 399, message: 'Missing', data: schema }",
    "NOT_FOUND: { status: 600, message: 'Missing', data: schema }",
    "NOT_FOUND: { status: 400.5, message: 'Missing', data: schema }",
    "NOT_FOUND: { status, message: 'Missing', data: schema }",
    "NOT_FOUND: { status: 404, message: '', data: schema }",
    "NOT_FOUND: { status: 404, message, data: schema }",
    "NOT_FOUND: { status: 404, message: 'Missing' }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: schema, extra: true }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: undefined }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: null }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: maybe }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: anySchema }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: unknownSchema }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: dateSchema }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: undefinedSchema }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: anyOutputSchema }",
    "'bad-code': { status: 404, message: 'Missing', data: schema }",
    "__proto__: { status: 404, message: 'Missing', data: schema }",
    "NOT_FOUND: { status: 404, message: 'Missing', data: schema }, NOT_FOUND: { status: 404, message: 'Missing', data: schema }",
    "...otherErrors",
  ];

  for (const code of [
    "INVALID_INPUT",
    "FORBIDDEN",
    "INTERNAL",
    "RPC_NOT_FOUND",
    "PAYLOAD_TOO_LARGE",
  ]) {
    cases.push(`${code}: { status: 404, message: 'Missing', data: schema }`);
  }

  const root = await fixture();
  const original = await readFile(resolve(root, "src/routes/left/route.ts"), "utf8");
  const imports = `
import type { Schema } from '@loozo/angular-launch/server';
const schema: Schema<string> = { '~standard': { version: 1, vendor: 'contracts', validate(value) {
  if (typeof value !== 'string') { return { issues: [{ message: 'string' }] }; }
  return { value };
} } };
declare const maybe: typeof schema | undefined;
declare const anySchema: any;
declare const unknownSchema: unknown;
declare const dateSchema: Schema<string, Date>;
declare const undefinedSchema: Schema<string, undefined>;
declare const anyOutputSchema: Schema<string, any>;
const status = 404;
const message = 'Missing';
const otherErrors = { OTHER: { status: 404, message: 'Missing', data: schema } };
`;

  // One fixture per mode retains byte+mtime comparisons without performing
  // dozens of unrelated successful generations between rejection cases.
  for (const mode of ["cold", "update", "check"]) {
    if (mode === "update") {
      await put(root, "src/routes/left/route.ts", original);
      await generate(root, options);
    }

    for (const fields of cases) {
      await put(
        root,
        "src/routes/left/route.ts",
        leaf(
          "left",
          `({mutation}) => ({ todos: { write: mutation({ errors: { ${fields} }, handler: () => 1 }) } })`,
          {
            before: imports,
          },
        ),
      );

      const before = await snapshot(root);
      const configuration = { ...options, check: mode === "check" };

      await assert.rejects(generate(root, configuration));
      assert.deepEqual(await snapshot(root), before);
    }

    for (const handler of ["() => new Date()", "async () => ({ value: undefined })"]) {
      await put(
        root,
        "src/routes/left/route.ts",
        leaf("left", `({mutation}) => ({ todos: { write: mutation({ handler: ${handler} }) } })`, {
          before: imports,
        }),
      );

      const before = await snapshot(root);

      await assert.rejects(generate(root, { ...options, check: mode === "check" }));
      assert.deepEqual(await snapshot(root), before);
    }
  }

  for (const invocation of ["fake", "(mutation)"]) {
    await put(
      root,
      "src/routes/left/route.ts",
      leaf(
        "left",
        `({ mutation }) => ({ todos: { write: ${invocation}({ handler: () => 1 }) } })`,
        {
          before: `${imports}
const fake = (options: unknown) => options;`,
        },
      ),
    );
    await rejectUnchanged(root, /callback's query, mutation, stream, channel or file/);
  }
});

test("effective TS 6 strict checking rejects false overrides and noCheck before cold/update/check publication", async () => {
  const strictFlags = [
    "noImplicitAny",
    "strictNullChecks",
    "strictFunctionTypes",
    "strictBindCallApply",
    "strictPropertyInitialization",
    "strictBuiltinIteratorReturn",
    "noImplicitThis",
    "useUnknownInCatchVariables",
  ];

  assert.deepEqual(
    strictFlags,
    ts.optionDeclarations.filter((option) => option.strictFlag).map((option) => option.name),
  );

  const unsafeHead = `
import type { Schema } from '@loozo/angular-launch/server';
const data: Schema<string, string | undefined> = {
  '~standard': { version: 1, vendor: 'strict-contracts', validate(value) {
    if (typeof value !== 'string') { return { issues: [{ message: 'string required' }] }; }
    return { value: undefined };
  } },
};
`;
  const unsafe = leaf(
    "left",
    `({mutation}) => ({ todos: {
  complete: mutation({
    errors: { NOT_FOUND: { status: 404, message: 'Unsafe updated contract', data } },
    handler: ({ errors }): string => { throw errors.NOT_FOUND('id'); },
  }),
} })`,
    { before: unsafeHead },
  );
  const implicitAnyHead = `
import type { Schema } from '@loozo/angular-launch/server';
function identity(value) { return value; }
const data: Schema<string, string> = {
  '~standard': { version: 1, vendor: 'strict-contracts', validate(value) {
    if (typeof value !== 'string') { return { issues: [{ message: 'string required' }] }; }
    return { value: identity(undefined) };
  } },
};
`;
  const implicitAny = leaf(
    "left",
    `({mutation}) => ({ todos: {
  complete: mutation({
    errors: { NOT_FOUND: { status: 404, message: 'Unsafe updated contract', data } },
    handler: ({ errors }): string => { throw errors.NOT_FOUND('id'); },
  }),
} })`,
    { before: implicitAnyHead },
  );

  for (const mode of ["cold", "update", "check"]) {
    const root = await fixture();
    const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));
    const strictOptions = { ...config.compilerOptions };
    const safeSource = await readFile(resolve(root, "src/routes/left/route.ts"), "utf8");

    if (mode !== "cold") {
      await generate(root, options);
    }

    const before = await snapshot(root);
    const configuration = { ...options, check: mode === "check" };

    await put(root, "src/routes/left/route.ts", unsafe);
    await assert.rejects(generate(root, configuration), /not assignable/);
    assert.deepEqual(await snapshot(root), before);

    const weakOptions = [];

    for (const flag of strictFlags) {
      weakOptions.push({ name: flag, options: { [flag]: false } });
    }

    weakOptions.push({ name: "noImplicitAny", options: { strict: false } });
    weakOptions.push({ name: "noCheck", options: { noCheck: true } });

    for (const weak of weakOptions) {
      config.compilerOptions = { ...strictOptions, ...weak.options };
      await put(root, "tsconfig.json", JSON.stringify(config));
      await put(root, "src/routes/left/route.ts", unsafe);

      const configBefore = await readFile(resolve(root, "tsconfig.json"), "utf8");

      await assert.rejects(
        generate(root, configuration),
        new RegExp(`effective strict TypeScript checking: ${weak.name}`),
      );
      assert.deepEqual(await snapshot(root), before);
      assert.equal(await readFile(resolve(root, "tsconfig.json"), "utf8"), configBefore);
    }

    config.compilerOptions = { ...strictOptions, noImplicitAny: false };
    await put(root, "tsconfig.json", JSON.stringify(config));
    await put(root, "src/routes/left/route.ts", implicitAny);
    await assert.rejects(
      generate(root, configuration),
      /effective strict TypeScript checking: noImplicitAny/,
    );
    assert.deepEqual(await snapshot(root), before);

    config.compilerOptions = strictOptions;
    await put(root, "tsconfig.json", JSON.stringify(config));
    await assert.rejects(generate(root, configuration), /implicitly has an 'any' type/);
    assert.deepEqual(await snapshot(root), before);

    // An inherited false remains disabled even when the child says strict:true.
    await put(
      root,
      "tsconfig.base.json",
      JSON.stringify({ compilerOptions: { ...strictOptions, noImplicitAny: false } }),
    );
    await put(
      root,
      "tsconfig.json",
      JSON.stringify({
        extends: "./tsconfig.base.json",
        compilerOptions: { strict: true },
        include: config.include,
      }),
    );
    await assert.rejects(
      generate(root, configuration),
      /effective strict TypeScript checking: noImplicitAny/,
    );
    assert.deepEqual(await snapshot(root), before);

    // Effective checking, not the spelling strict:true, determines admission.
    // TS 6 defaults these checks on; explicit per-flag true overrides strict:false.
    await put(root, "src/routes/left/route.ts", safeSource);
    config.compilerOptions = { ...strictOptions };
    delete config.compilerOptions.strict;
    await put(root, "tsconfig.json", JSON.stringify(config));
    await generate(root, options);
    await generate(root, { ...options, check: true });

    config.compilerOptions = { ...strictOptions, strict: false };

    for (const flag of strictFlags) {
      config.compilerOptions[flag] = true;
      assert.equal(ts.getStrictOptionValue(config.compilerOptions, flag), true);
    }

    await put(root, "tsconfig.json", JSON.stringify(config));

    const accepted = await snapshot(root);

    await generate(root, options);
    await generate(root, { ...options, check: true });
    assert.deepEqual(await snapshot(root), accepted);
  }
});

test("tanstackQuery adds route.queries and type Queries to each copy; off writes neither", async () => {
  const root = await fixture();

  await put(
    root,
    "src/schema.ts",
    `import type { Schema } from '@loozo/angular-launch/server';
export const schema: Schema<string, {length:number}> = {'~standard': {version:1,vendor:'test',validate: async value => {
if (typeof value !== 'string') { return {issues:[{message:'string required'}]}; }
return {value: {length: value.length}};
}}};`,
  );
  await put(
    root,
    "src/routes/left/route.ts",
    leaf(
      "left",
      `({query, mutation}) => ({todos: {
list: query({handler: async ({context}) => ({value: context.value})}),
length: query({input:schema, handler: ({input}) => ({length:input.length})}),
write: mutation({input:schema, handler: ({input}) => input.length}),
clear: mutation({handler: () => null}),
}})`,
      { before: "import {schema} from '../../schema';" },
    ),
  );
  await generate(root, options);

  const off = await snapshot(root);
  const left = off["src/routes/left/route.generated.ts"].bytes;

  assert.doesNotMatch(left, /Queries|tanstack|queries/);
  await generate(root, { ...options, tanstackQuery: false });
  assert.deepEqual(await snapshot(root), off);
  await generate(root, { ...options, tanstackQuery: true });

  const on = await snapshot(root);
  const copy = on["src/routes/left/route.generated.ts"].bytes;

  assert.match(
    copy,
    /import type \{ QueriesOf as routegen\$t2 \} from "@loozo\/angular-launch\/tanstack-query";/,
  );
  assert.match(
    copy,
    /type routegen\$type_Queries = routegen\$t2<typeof routegen\$route>;\nexport type \{ routegen\$type_Queries as Queries \};/,
  );
  assert.match(
    copy,
    /type routegen\$Members = \{ readonly remote: routegen\$type_Remote; readonly queries: routegen\$type_Queries \};/,
  );
  assert.deepEqual(ownData(copy), ownData(left));
  assert.match(
    on["generated/routes.generated.ts"].bytes,
    /readonly queries: routegen\$t2<typeof route_left_route>/,
  );

  for (const [file, { bytes }] of Object.entries(on)) {
    if (!file.endsWith("route.generated.ts") && !file.endsWith("routes.generated.ts")) {
      assert.equal(bytes, off[file].bytes, file);
    }
  }

  await assert.rejects(generate(root, { ...options, check: true }), /Generated artifacts changed/);

  // Generation type-checks direct importers of generated files, so these are the public type tests.
  await put(
    root,
    "src/queries.ts",
    `import { injectMutation, injectQuery, QueryClient, skipToken } from '@tanstack/angular-query';
import { injectRoute, type Queries } from './routes/left/route.generated';
import { injectRoute as injectAuth } from './routes/+auth/route.generated';
const queries: Queries = injectRoute().queries;
const client = new QueryClient();
const namespace: readonly ['launch', 'todos'] = queries.todos.$key();
const session: readonly ['launch', 'session'] = queries.session.$key();
const procedure: readonly ['launch', 'todos', 'length'] = queries.todos.length.key();
const inputKey: readonly ['launch', 'todos', 'length', string] = queries.todos.length.key('hello');
const mutationKey: readonly ['launch', 'todos', 'write'] = queries.todos.write.key();
// Bound first, so the declared types don't drive inference.
const listedData = client.getQueryData(queries.todos.list.queryOptions().queryKey);
const listed: {value:number} | undefined = listedData;
const byInputData = client.getQueryData(queries.todos.length.key('hello'));
const byInput: {length:number} | undefined = byInputData;
// @ts-expect-error keys are tagged with the output type
const wrong: string | undefined = listedData;
declare const maybe: string | undefined;
const skippedData = client.getQueryData(queries.todos.length.queryOptions(maybe ?? skipToken).queryKey);
const skipped: {length:number} | undefined = skippedData;
queries.session.current.queryOptions({ staleTime: 0, refetchOnMount: 'always', retry: false });
// @ts-expect-error caller input is a string
queries.todos.length.queryOptions({length: 1});
// @ts-expect-error input queries need their input
queries.todos.length.queryOptions();
// @ts-expect-error queries have no mutation options
queries.todos.list.mutationOptions();
// @ts-expect-error mutations have no query options
queries.todos.write.queryOptions('hello');
// @ts-expect-error the key is generated
queries.todos.list.queryOptions({ queryKey: ['other'] });
// @ts-expect-error the mutation function is generated
queries.todos.write.mutationOptions({ mutationFn: async () => 1 });
// @ts-expect-error an ancestor has no descendant namespace
injectAuth().queries.todos;
export function page() {
  const list = injectQuery(() => queries.todos.list.queryOptions());
  const value: {value:number} | undefined = list.data();
  const write = injectMutation(() => queries.todos.write.mutationOptions({ onSuccess: (length: number, title: string) => { void length; void title; } }));
  write.mutate('title');
  // @ts-expect-error variables are the caller input
  write.mutate(1);
  const clear = injectMutation(() => queries.todos.clear.mutationOptions());
  clear.mutate();
  return { value };
}
void namespace; void session; void procedure; void inputKey; void mutationKey; void listed; void byInput; void wrong; void skipped;`,
  );
  await generate(root, { ...options, tanstackQuery: true });
  await generate(root, { ...options, tanstackQuery: true, check: true });

  const session = createBuilderSession(
    root,
    { ...options, tanstackQuery: true },
    "generation test",
  );

  try {
    await session.generate({ check: true });
  } finally {
    await session.dispose();
  }

  // Without the option, a page that reads route.queries is a type error.
  await rejectUnchanged(root, /queries\.ts.*Property 'queries' does not exist/s);
});

// A translated fixture: Angular localize types, a German catalog, and a lazy child table.
async function translatedFixture() {
  const root = await fixture();
  const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

  config.compilerOptions.types = ["node", "@angular/localize"];
  await put(root, "tsconfig.json", JSON.stringify(config));
  await put(
    root,
    "src/locale/messages.de.xlf",
    `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file source-language="en" target-language="de" datatype="plaintext" original="ng2.template">
    <body>
      <trans-unit id="route.segment.left" datatype="html"><source>left</source><target>links</target></trans-unit>
    </body>
  </file>
</xliff>
`,
  );

  return root;
}

function localization(root, polyfills = ["@angular/localize/init"]) {
  return {
    sourceLocale: "en",
    locales: [{ code: "de", files: [resolve(root, "src/locale/messages.de.xlf")] }],
    polyfills,
  };
}

const providerImport = `import { provideRedirectTranslation } from '../generated/redirects.generated';
export const providers = [provideRedirectTranslation()];
`;

test("translateSegments writes the word table, the host installer and the binding option; off removes them", async () => {
  const root = await translatedFixture();

  await generate(root, options);

  const off = await snapshot(root);

  assert.equal(off["generated/redirects.generated.ts"], undefined);
  assert.doesNotMatch(off["generated/server.generated.ts"].bytes, /_source-text|translateSegments/);

  const translated = { ...options, translateSegments: true, localization: localization(root) };

  // Turning the option on without the provider fails before any write, naming it.
  await rejectUnchanged(
    root,
    /translateSegments needs provideRedirectTranslation\(\) from generated\/redirects\.generated\.ts in your application config's providers/,
    translated,
  );
  // A type-only import or another name doesn't count.
  await put(
    root,
    "src/config.ts",
    `import type { provideRedirectTranslation } from '../generated/redirects.generated';
export type Provider = typeof provideRedirectTranslation;
`,
  );
  await rejectUnchanged(root, /needs provideRedirectTranslation\(\)/, translated);
  await put(root, "src/config.ts", providerImport);
  await generate(root, translated);

  const on = await snapshot(root);
  const server = on["generated/server.generated.ts"].bytes.split("\n");
  const message = (word) =>
    `$localize\`:URL path segment|One segment of page URLs, without "/". Changing it changes links and bookmarks.@@route.segment.${word}:${word}\``;

  assert.deepEqual(server.slice(0, 2), [
    "// @loozo/angular-launch: owned server.generated.ts",
    "import '@loozo/angular-launch/_source-text';",
  ]);
  assert.match(
    on["generated/server.generated.ts"].bytes,
    /const application = bindApplication\("[a-f0-9]{64}", \[.*\], \{ translateSegments: true \}\);/,
  );
  assert.equal(
    on["generated/redirects.generated.ts"].bytes,
    [
      "// @loozo/angular-launch: owned redirects.generated.ts",
      "import { redirectTranslation } from '@loozo/angular-launch/_redirects';",
      "",
      "// Every static route segment, canonical, with the router's own message for it.",
      "export const provideRedirectTranslation = () =>",
      "  redirectTranslation(() => ({",
      '    words: ["left", "right"],',
      "    translations: [",
      `      ${message("left")},`,
      `      ${message("right")},`,
      "    ],",
      "  }));",
      "",
    ].join("\n"),
  );
  // The router translates the copies with the same messages.
  assert.match(
    on["src/routes/left/destination.generated.ts"].bytes,
    new RegExp(message("left").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );

  // A second run is a no-op, and check passes.
  await generate(root, translated);
  assert.deepEqual(await snapshot(root), on);
  await generate(root, { ...translated, check: true });

  // A route whose word another route has too adds nothing to the table; check still reports
  // the new copies first.
  await put(
    root,
    "src/routes/left/right/route.ts",
    `import { defineRoute } from '@loozo/angular-launch'; import parent from '../route'; export default defineRoute('right', {parent});`,
  );
  await put(
    root,
    "src/routes/left/right/page.ts",
    `import { Component } from '@angular/core'; @Component({selector:'fixture-left-right',template:'ok'}) export default class Page {}`,
  );
  await assert.rejects(generate(root, { ...translated, check: true }), /Generated artifacts/);
  await generate(root, translated);
  assert.match(
    (await snapshot(root))["generated/redirects.generated.ts"].bytes,
    /words: \["left", "right"\],/,
  );

  // Off again while the config still imports the table: generation refuses, naming the import.
  await rejectUnchanged(
    root,
    /Generated import is not a retained owned target: \.\.\/generated\/redirects\.generated/,
  );

  // Without the import, the table is stale and removed, and the server file goes back to
  // today's bytes.
  await rm(resolve(root, "src/config.ts"));
  await generate(root, options);

  const back = await snapshot(root);

  assert.equal(back["generated/redirects.generated.ts"], undefined);
  assert.doesNotMatch(
    back["generated/server.generated.ts"].bytes,
    /_source-text|translateSegments/,
  );
});

test("translateSegments validates every locale with the router's rules before any write", async () => {
  const root = await translatedFixture();

  await put(root, "src/config.ts", providerImport);
  await rejectUnchanged(root, /translateSegments needs the build's localization/, {
    ...options,
    translateSegments: true,
  });
  await rejectUnchanged(root, /translateSegments needs the @angular\/localize\/init polyfill/, {
    ...options,
    translateSegments: true,
    localization: localization(root, []),
  });
  await put(
    root,
    "src/locale/messages.de.xlf",
    (await readFile(resolve(root, "src/locale/messages.de.xlf"), "utf8")).replace(
      "<target>links</target>",
      "<target>a/b</target>",
    ),
  );
  await rejectUnchanged(root, /Locale de: route\.segment\.left translates to "a\/b"/, {
    ...options,
    translateSegments: true,
    localization: localization(root),
  });
});

// Serve skips events for templates, styles, images, fonts and Markdown between passes (the
// router's serve-events), so a pass must give the same files and words whatever those files
// hold, are, or whether they're there at all.

// The translated fixture, whose left page has an external template and style, imports an icon
// through its declaration companion and a stylesheet through a `declare module` wildcard, and sits
// next to a font and a Markdown file. Its passes share one builder session, as serve's do.
async function assetFixture({ declareStyles = true } = {}) {
  const root = await translatedFixture();
  const config = JSON.parse(await readFile(resolve(root, "tsconfig.json"), "utf8"));

  config.compilerOptions.allowArbitraryExtensions = true;
  await put(root, "tsconfig.json", JSON.stringify(config));

  if (declareStyles) {
    await put(root, "src/styles.d.ts", 'declare module "*.css";\n');
  }

  await Promise.all([
    put(
      root,
      "src/routes/left/page.ts",
      `import { Component } from '@angular/core';
import { icon } from './icon.svg';
import './theme.css';

@Component({ selector: 'fixture-left', templateUrl: './page.html', styleUrl: './page.css' })
export default class Page {
  readonly icon = icon;
}
`,
    ),
    put(root, "src/routes/left/icon.d.svg.ts", "export declare const icon: string;\n"),
    put(root, "src/routes/left/icon.svg", "<svg/>\n"),
    put(root, "src/routes/left/theme.css", "body { margin: 0; }\n"),
    put(root, "src/routes/left/page.html", "<h1>Left</h1>\n"),
    put(root, "src/routes/left/page.css", "h1 { color: red; }\n"),
    put(root, "src/routes/left/fonts/body.woff2", "font\n"),
    put(root, "src/routes/left/README.md", "# Left\n"),
    put(root, "src/config.ts", providerImport),
  ]);

  const session = createBuilderSession(
    root,
    {
      ...options,
      translateSegments: true,
      localization: localization(root),
    },
    "generation test",
  );

  return { root, session };
}

test("adding, editing and removing templates, styles, images, fonts and Markdown leaves a pass's files and words unchanged", async () => {
  const { root, session } = await assetFixture();
  const remove = (path) => rm(resolve(root, path));

  try {
    const words = await session.generate();
    const files = await snapshot(root);

    assert.deepEqual(
      words,
      new Map([
        [
          "de",
          new Map([
            ["left", "links"],
            ["right", "right"],
          ]),
        ],
      ]),
    );
    assert.ok(files["src/routes/left/route.generated.ts"]);

    const steps = {
      added: () =>
        Promise.all([
          put(root, "src/routes/left/extra.html", "<p>Extra</p>\n"),
          put(root, "src/routes/left/extra.scss", "p { margin: 0; }\n"),
          put(root, "src/routes/left/extra.svg", "<svg/>\n"),
          put(root, "src/routes/left/fonts/extra.woff2", "font\n"),
          put(root, "src/routes/extra.md", "# Extra\n"),
        ]),
      edited: () =>
        Promise.all([
          put(root, "src/routes/left/page.html", "<h1>{{ icon }}</h1>\n"),
          put(root, "src/routes/left/page.css", "h1 { color: blue; }\n"),
          put(root, "src/routes/left/icon.svg", "<svg><path/></svg>\n"),
          put(root, "src/routes/left/theme.css", "not a stylesheet {\n"),
          put(root, "src/routes/left/fonts/body.woff2", "another font\n"),
          put(root, "src/routes/left/README.md", "# Edited\n"),
        ]),
      removed: () =>
        Promise.all([
          remove("src/routes/left/extra.html"),
          remove("src/routes/left/extra.scss"),
          remove("src/routes/left/extra.svg"),
          remove("src/routes/left/fonts/extra.woff2"),
          remove("src/routes/extra.md"),
          // Imported, through the companion and through the wildcard.
          remove("src/routes/left/icon.svg"),
          remove("src/routes/left/theme.css"),
          remove("src/routes/left/page.html"),
          remove("src/routes/left/page.css"),
        ]),
    };

    for (const [name, step] of Object.entries(steps)) {
      await step();
      assert.deepEqual(await session.generate(), words, `Words after the assets were ${name}`);
      assert.deepEqual(await snapshot(root), files, `Files after the assets were ${name}`);
    }

    // The session's passes published what stateless generation would.
    await generate(root, {
      ...options,
      translateSegments: true,
      localization: localization(root),
      check: true,
    });
  } finally {
    await session.dispose();
  }
});

// Such a project never has a successful pass, so serve never skips an event for that stylesheet.
test("a side-effect import of a stylesheet without a declaration fails generation, whether or not the file is there", async () => {
  const { root, session } = await assetFixture({ declareStyles: false });

  try {
    await assert.rejects(session.generate(), /Unresolved import: \.\/theme\.css/);
    await rm(resolve(root, "src/routes/left/theme.css"));
    await assert.rejects(session.generate(), /Unresolved import: \.\/theme\.css/);
  } finally {
    await session.dispose();
  }
});

test("a symlinked image in the scan directory fails generation", async () => {
  const { root, session } = await assetFixture();

  try {
    await session.generate();
    await symlink(
      resolve(root, "src/routes/left/icon.svg"),
      resolve(root, "src/routes/left/linked.svg"),
    );
    await assert.rejects(session.generate(), /Unsafe source\/output symbolic link: .*linked\.svg/);
  } finally {
    await session.dispose();
  }
});

test("a Launch leaf inherits the client through a plain router parent", async () => {
  const root = await fixture();

  await put(
    root,
    "src/routes/left/route.ts",
    `import { defineRoute } from '@loozo/angular-router';
import parent from '../+auth/route';
export default defineRoute('left', {parent});`,
  );
  await put(
    root,
    "src/routes/left/detail/route.ts",
    `${launch} import parent from '../route';
export default defineRoute('detail', {parent}).resolve({value: ({remote}) => remote.session.current()});`,
  );
  await put(
    root,
    "src/routes/left/detail/page.ts",
    `import {Component} from '@angular/core'; @Component({template:''}) export default class Page {}`,
  );

  await generate(root, options);
  const files = await snapshot(root);

  assert.doesNotMatch(files["src/routes/left/route.generated.ts"].bytes, /angular-launch\/_client/);
  assert.match(
    files["src/routes/left/detail/route.generated.ts"].bytes,
    /routegen\$routeOf\(routegen\$clientRoute,/,
  );
});

test("the Effect root binds only the server and ordinary descendants inherit its context", async () => {
  const root = await fixture();
  await generate(root, options);
  const server = resolve(root, "generated/server.generated.ts");
  const ordinary = await readFile(server, "utf8");
  assert.doesNotMatch(ordinary, /_effect|createEffectExecution/);

  await mkdir(resolve(root, "node_modules"), { recursive: true });
  await symlink(
    resolve(import.meta.dirname, "../node_modules/effect"),
    resolve(root, "node_modules/effect"),
    "junction",
  );
  const entry = "import { defineRoute } from '@loozo/angular-launch/effect';";
  await put(
    root,
    "src/runtime.server.ts",
    `import { ManagedRuntime, Layer } from "effect";
export const runtime = ManagedRuntime.make(Layer.empty);`,
  );
  await put(
    root,
    "src/routes/route.ts",
    `${entry}
import { runtime } from '../runtime.server';
import { Effect } from 'effect';
export default defineRoute('', {}).effect(runtime).context(() => Effect.succeed({ value: 7 }));`,
  );
  await generate(root, options);
  const bound = await readFile(server, "utf8");
  assert.match(bound, /import .*createEffectExecution.*angular-launch\/_effect/);
  assert.match(bound, /, \{ createEffectExecution \}\);/);
  const copy = await readFile(resolve(root, "src/routes/route.generated.ts"), "utf8");
  assert.doesNotMatch(copy, /runtime\.server|from ['"]effect['"]|\.effect\(/);
  await put(
    root,
    "src/routes/left/route.ts",
    `${entry}
import parent from '../route';
export default defineRoute('left', {parent});`,
  );
  await rejectUnchanged(root, /Only a root route can import defineRoute/);
});
