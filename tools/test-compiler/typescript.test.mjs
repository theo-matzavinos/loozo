import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import "./register.mjs";
import { usesStockCompiler, withStockCompiler } from "./stock.mjs";

const stock = createRequire(import.meta.url)("typescript");
const { default: shared, ScriptTarget } = await import("typescript");
// The capital keeps this path apart from its lowercase form.
const installed = "/app/node_modules/.pnpm/Pkg/";
const options = {
  noLib: true,
  strict: true,
  types: [],
  module: stock.ModuleKind.ESNext,
  moduleResolution: stock.ModuleResolutionKind.Bundler,
};
const files = new Map([
  [`${installed}types/lib.d.ts`, "export { S } from './dep';"],
  [`${installed}types/dep.d.ts`, "export type S = string;"],
  [`${installed}src/lib.ts`, "export type S = string;"],
  [
    `${installed}tsconfig.json`,
    JSON.stringify({
      compilerOptions: {
        composite: true,
        noLib: true,
        types: [],
        rootDir: "src",
        outDir: "types",
        module: "esnext",
        moduleResolution: "bundler",
      },
      files: ["src/lib.ts"],
    }),
  ],
  ["/app/Main.ts", `import type { S } from '${installed}types/lib';\nexport const wrong: S = 42;`],
  ["/app/Source.ts", `import type { S } from '${installed}src/lib';\nexport const right: S = '';`],
]);

function hostOf(ts, canonicalize = (name) => name, sources = files) {
  const contents = new Map([...sources].map(([name, text]) => [canonicalize(name), text]));
  const read = (name) => contents.get(canonicalize(name));

  return {
    fileExists: (name) => read(name) !== undefined,
    readFile: read,
    readDirectory: () => [],
    writeFile() {},
    getSourceFile(name, language) {
      const text = read(name);

      if (text === undefined) {
        return undefined;
      }

      return ts.createSourceFile(name, text, language);
    },
    getDefaultLibFileName: () => "lib.d.ts",
    getCurrentDirectory: () => "/app",
    getCanonicalFileName: canonicalize,
    useCaseSensitiveFileNames: () => canonicalize("A") === "A",
    getNewLine: () => "\n",
  };
}

function mainProgram(ts, canonicalize) {
  return ts.createProgram(["/app/Main.ts"], options, hostOf(ts, canonicalize));
}

function dependencyOf(program) {
  return program.getSourceFile(`${installed}types/dep.d.ts`);
}

// The error a program reports after `createOther` made another one from the same files.
function codesAfter(ts, createOther) {
  const program = mainProgram(ts);

  createOther(ts).getSemanticDiagnostics();

  return program.getSemanticDiagnostics().map((diagnostic) => diagnostic.code);
}

test("programs share an installed declaration file, and stock ones don't", async () => {
  const first = dependencyOf(mainProgram(shared));

  assert.ok(first);
  assert.equal(dependencyOf(mainProgram(shared)), first);
  assert.notEqual(await withStockCompiler(() => dependencyOf(mainProgram(shared))), first);
});

test("a stock run started while a shared program is being created shares nothing", async () => {
  const first = dependencyOf(mainProgram(shared));
  const base = hostOf(shared);
  const runs = [];
  // The first file the outer program reads starts the stock run, inside createProgram.
  const host = {
    ...base,
    getSourceFile(name, language) {
      if (runs.length === 0) {
        runs.push(withStockCompiler(() => dependencyOf(mainProgram(shared))));
      }

      return base.getSourceFile(name, language);
    },
  };

  shared.createProgram(["/app/Main.ts"], options, host);

  const [dependency] = await Promise.all(runs);

  assert.ok(dependency);
  assert.notEqual(dependency, first);
});

test("a host that canonicalizes names differently doesn't change another program's error", () => {
  const createOther = (ts) => mainProgram(ts, (name) => name.toLowerCase());

  assert.deepEqual(codesAfter(stock, createOther), [2322]);
  assert.deepEqual(codesAfter(shared, createOther), [2322]);
});

test("a project reference doesn't change another program's error", () => {
  const createOther = (ts) =>
    ts.createProgram({
      rootNames: ["/app/Source.ts"],
      options,
      host: hostOf(ts),
      projectReferences: [{ path: installed }],
    });

  assert.deepEqual(codesAfter(stock, createOther), [2322]);
  assert.deepEqual(codesAfter(shared, createOther), [2322]);
});

test("an old program doesn't hide what a package's changed exports break", () => {
  const exported = (target) => JSON.stringify({ name: "dep", exports: { "./s": target } });
  const before = new Map([
    [`${installed}lib.d.ts`, "export { S } from 'dep/s';"],
    ["/app/node_modules/dep/package.json", exported("./number.d.ts")],
    ["/app/node_modules/dep/number.d.ts", "export type S = number;"],
    ["/app/node_modules/dep/string.d.ts", "export type S = string;"],
    ["/app/Uses.ts", `import type { S } from '${installed}lib';\nexport const value: S = 42;`],
  ]);
  const after = new Map([
    ...before,
    ["/app/node_modules/dep/package.json", exported("./string.d.ts")],
  ]);
  // Both targets are roots, so the swap adds and removes no file.
  const roots = ["number.d.ts", "string.d.ts"].map((file) => `/app/node_modules/dep/${file}`);

  for (const ts of [stock, shared]) {
    const create = (sources, oldProgram) =>
      ts.createProgram(
        ["/app/Uses.ts", ...roots],
        options,
        hostOf(ts, undefined, sources),
        oldProgram,
      );
    const first = create(before);

    assert.deepEqual(first.getSemanticDiagnostics(), []);

    const codes = create(after, first)
      .getSemanticDiagnostics()
      .map(({ code }) => code);

    assert.deepEqual(codes, [2322]);
  }
});

test("named exports and a host's read errors match the installed compiler", () => {
  assert.equal(ScriptTarget, stock.ScriptTarget);

  for (const ts of [stock, shared]) {
    const host = ts.createCompilerHost({});
    const errors = [];

    host.readFile = () => {
      throw new Error("unreadable");
    };

    const source = host.getSourceFile("/app/a.ts", ScriptTarget.ES2022, (message) => {
      errors.push(message);
    });

    assert.deepEqual(errors, ["unreadable"]);
    assert.equal(source?.text, "");
  }
});

test("a nested stock run leaves the outer one stock", async () => {
  await withStockCompiler(async () => {
    await withStockCompiler(() => {});
    assert.equal(usesStockCompiler(), true);
  });
  assert.equal(usesStockCompiler(), false);
});
