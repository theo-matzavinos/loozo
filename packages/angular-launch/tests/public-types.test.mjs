import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));

// "_" entries couple generated code to this package; they're not public API.
const entries = [];

for (const [entry, target] of Object.entries(manifest.exports)) {
  if (entry === "./package.json" || entry.startsWith("./_")) {
    continue;
  }

  entries.push(fileURLToPath(new URL(`../${target.types}`, import.meta.url)));
}

// `/_route` exports the route-extension types a route's inferred type names (`LaunchSpec`,
// `LaunchStep` and the step signatures), so declarations an application emits for an exported
// route can name them. The entry is private (SPEC §Stability "Emitted declarations").
const routeEntry = fileURLToPath(
  new URL(`../${manifest.exports["./_route"].types}`, import.meta.url),
);

// The only references to unexported types Launch's declarations may make, each from its named
// owners: types the owners' declarations name package-locally, which consumers never spell.
// packed.mjs's declaration emit proves that for route exports on an installed consumer; a
// QueriesOf-typed export has no installed-consumer emit check. A new owner, or a same-named type
// declared elsewhere, fails the check. Line numbers are dropped so edits elsewhere don't matter.
// The optional Effect augmentation and its projections are implementation
// types. Emitted routes name the binding and middleware definition instead.
const packageLocal = [
  "ChainNamespaces (route-types.d.ts) referenced by RemoteFor at route-types.d.ts, QueriesOf at tanstack-query/queries.d.ts",
  "ChainRuntime (effect-types.d.ts) referenced by RuntimeOf at effect.d.ts, UseStep at route-types.d.ts, RemoteStep at route-types.d.ts, ContextStep at route-types.d.ts",
  "DeclaredFailure (server/errors.d.ts) referenced by Procedure at server/definitions.d.ts",
  "EffectIntegration (effect-types.d.ts) referenced by WithEffect at effect-types.d.ts",
  'EffectRouteTypes (effect.d.ts) referenced by "./effect-types.js" at effect.d.ts',
  "LaunchInput (route-types.d.ts) referenced by LaunchSpec at route-types.d.ts",
  "MiddlewareFor (server/definitions.d.ts) referenced by UseStep at route-types.d.ts, CheckChain at server/definitions.d.ts, CheckChain at server/definitions.d.ts",
  "Outcome (server/outcomes.d.ts) referenced by OutcomeError at server/outcomes.d.ts",
  "RouteTypes (effect-types.d.ts) referenced by WithEffect at effect-types.d.ts, WithEffect at effect-types.d.ts, EffectRouteTypes at effect.d.ts",
  "WithEffect (effect-types.d.ts) referenced by EffectMiddlewareDefinition at server/definitions.d.ts, EffectMiddlewareDefinition at server/definitions.d.ts, StageValue at route-types.d.ts, MiddlewareFor at server/definitions.d.ts, ProcedureBuilder at server/definitions.d.ts, ProcedureBuilder at server/definitions.d.ts, ProcedureOptions at server/definitions.d.ts, ContextStep at route-types.d.ts, CallProcedureOptions at testing/call-procedure.d.ts, FirstStatement at server/definitions.d.ts",
];
const packageLocalNames = packageLocal.map((reference) => reference.split(" ")[0]);

const routeNames = [
  "ContextStep",
  "EffectMiddlewareDefinition",
  "LaunchSpec",
  "LaunchStep",
  "OutcomeError",
  "ProcedureDefinition",
  "RemoteStep",
  "UseStep",
];

const namedTypes =
  ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Class | ts.SymbolFlags.Enum;

function referencedName(node) {
  if (ts.isTypeReferenceNode(node)) {
    return node.typeName;
  }

  if (ts.isExpressionWithTypeArguments(node)) {
    return node.expression;
  }

  if (ts.isTypeQueryNode(node)) {
    return node.exprName;
  }

  if (ts.isImportTypeNode(node)) {
    return node.qualifier;
  }

  return undefined;
}

function location(root, node) {
  const source = node.getSourceFile();
  const { line } = ts.getLineAndCharacterOfPosition(source, node.getStart());
  let statement = node;

  while (!ts.isSourceFile(statement.parent)) {
    statement = statement.parent;
  }

  const owner = statement.name?.getText() ?? ts.SyntaxKind[statement.kind];

  return `${owner} at ${relative(root, source.fileName)}:${line + 1}`;
}

// An application's exported value whose inferred type mentions one of this package's types
// emits a reference to it. A type its module exports is then named by a deep path the exports
// map blocks (TS2883, or a non-portable import), so an entry must export it: a public one, or
// /_route for a route-extension type only declaration emit needs. A module's
// unexported interface, class or enum can't be named at all (TS4058); only an unexported type
// alias is safe, because TypeScript writes out its definition instead. "Exports" means the
// module's export table, so `type X = …; export { X };` counts as exported.
//
// `problems` lists anything that would make that check pass without looking: compiler errors
// (such as a missing module), a public entry with no exports, and exports or references that
// don't resolve to a declaration.
function checkDeclarations(directory, files) {
  // With / separators, as TypeScript names its source files on every platform.
  const root = directory.split(sep).join("/");
  const program = ts.createProgram(files, {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const problems = [];

  for (const source of program.getSourceFiles()) {
    if (!source.fileName.startsWith(root)) {
      continue;
    }

    const diagnostics = [
      ...program.getSyntacticDiagnostics(source),
      ...program.getSemanticDiagnostics(source),
    ];

    for (const diagnostic of diagnostics) {
      const { line } = ts.getLineAndCharacterOfPosition(source, diagnostic.start);
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");

      problems.push(
        `TS${diagnostic.code} at ${relative(root, source.fileName)}:${line + 1}: ${message}`,
      );
    }
  }

  function resolved(symbol) {
    if (symbol.flags & ts.SymbolFlags.Alias) {
      return checker.getAliasedSymbol(symbol);
    }

    return symbol;
  }

  const moduleExports = new Map();

  function exportsOf(source) {
    let symbols = moduleExports.get(source);

    if (symbols) {
      return symbols;
    }

    symbols = new Set();

    const module = checker.getSymbolAtLocation(source);

    if (module) {
      for (const symbol of checker.getExportsOfModule(module)) {
        symbols.add(resolved(symbol));
      }
    }

    moduleExports.set(source, symbols);

    return symbols;
  }

  const exported = new Set();
  const pending = [];

  for (const file of files) {
    const source = program.getSourceFile(file);

    assert.ok(source, `Published declarations must exist: ${file}`);

    const module = checker.getSymbolAtLocation(source);

    assert.ok(module, `Published declarations must be a module: ${file}`);

    const symbols = checker.getExportsOfModule(module);

    if (symbols.length === 0) {
      problems.push(`${relative(root, file)} exports nothing`);
    }

    for (const symbol of symbols) {
      const target = resolved(symbol);

      if (!target.declarations?.length) {
        problems.push(`${symbol.name} exported by ${relative(root, file)} doesn't resolve`);
      }

      for (const declaration of target.declarations ?? []) {
        exported.add(declaration);
        pending.push(declaration);
      }
    }
  }

  const visited = new Set();
  const unexported = new Map();

  function visit(node) {
    const name = referencedName(node);

    if (name) {
      let identifier = name;

      if (ts.isQualifiedName(name)) {
        identifier = name.right;
      }

      let symbol = checker.getSymbolAtLocation(identifier);

      if (symbol) {
        symbol = resolved(symbol);
      }

      if (!symbol?.declarations?.length) {
        problems.push(`${name.getText()} referenced by ${location(root, node)} doesn't resolve`);
      }

      const declarations = [];

      for (const declaration of symbol?.declarations ?? []) {
        if (declaration.getSourceFile().fileName.startsWith(root)) {
          declarations.push(declaration);
        }
      }

      if (declarations.length > 0 && symbol.flags & namedTypes) {
        let isPublic = false;
        let isInlined = (symbol.flags & ts.SymbolFlags.TypeAlias) !== 0;

        for (const declaration of declarations) {
          if (exported.has(declaration)) {
            isPublic = true;
          }

          if (exportsOf(declaration.getSourceFile()).has(symbol)) {
            isInlined = false;
          }
        }

        if (!isInlined && !isPublic) {
          const key = `${symbol.name} (${relative(root, declarations[0].getSourceFile().fileName)})`;
          const sites = unexported.get(key) ?? new Set();

          sites.add(location(root, node));
          unexported.set(key, sites);
        }
      }

      for (const declaration of declarations) {
        pending.push(declaration);
      }
    }

    ts.forEachChild(node, visit);
  }

  while (pending.length > 0) {
    const declaration = pending.pop();

    if (visited.has(declaration)) {
      continue;
    }

    visited.add(declaration);
    visit(declaration);
  }

  const offenders = [];

  for (const [type, sites] of unexported) {
    offenders.push(`${type} referenced by ${[...sites].join(", ")}`);
  }

  offenders.sort();

  return { problems, offenders };
}

await test("published declarations only reference types exported from public entries or /_route, or package-local ones", () => {
  const { problems, offenders } = checkDeclarations(dist, [...entries, routeEntry]);
  const withoutLines = [];

  for (const offender of offenders) {
    // With / separators on every platform, as the expected list spells them.
    withoutLines.push(offender.replace(/:\d+/g, "").replaceAll("\\", "/"));
  }

  assert.deepEqual(problems, [], "Published declarations must resolve completely");
  assert.deepEqual(
    withoutLines,
    packageLocal,
    "A type a declaration references must be nameable: exported from a public entry, from /_route if only declaration emit needs it, or one of the package-local references listed above",
  );
});

await test("the package-local and route-extension types stay off the public entries, and /_route exports exactly the route-extension ones", () => {
  const program = ts.createProgram([...entries, routeEntry], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();

  // Each export's own spelling and, through an alias such as `export type { A as B }`, the
  // name of the declaration it resolves to.
  function exportedNames(file) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(file));
    const names = [];

    for (const symbol of checker.getExportsOfModule(module)) {
      names.push(symbol.name);

      if (symbol.flags & ts.SymbolFlags.Alias) {
        const target = checker.getAliasedSymbol(symbol);

        if (target.name !== symbol.name) {
          names.push(target.name);
        }

        // A namespace re-export (`export type * as X from …`) exposes its module's members.
        if (target.flags & ts.SymbolFlags.ValueModule) {
          for (const member of checker.getExportsOfModule(target)) {
            names.push(member.name);
          }
        }
      }
    }

    return names;
  }

  const leaked = [];

  for (const file of entries) {
    for (const name of exportedNames(file)) {
      const isPrivate = packageLocalNames.includes(name) || routeNames.includes(name);

      if (isPrivate) {
        leaked.push(`${name} (${relative(dist, file)})`);
      }
    }
  }

  assert.deepEqual(leaked, []);
  assert.deepEqual(exportedNames(routeEntry).sort(), routeNames);
});

await test("a type alias exported through an export list counts as exported", () => {
  const fixture = fileURLToPath(new URL("fixtures/export-list/", import.meta.url));
  const { problems, offenders } = checkDeclarations(fixture, [`${fixture}index.d.ts`]);

  assert.deepEqual(problems, []);
  assert.deepEqual(offenders, [
    "Status (definitions.d.ts) referenced by Definition at definitions.d.ts:4",
  ]);
});

// A consumer module type-checked against the built package and the real router, as an app's
// route.ts files are: the package resolves itself by name through its exports map.
// With / separators, as TypeScript names the files it asks the host for.
const consumerDirectory = fileURLToPath(new URL("./.types/", import.meta.url))
  .split(sep)
  .join("/");

function program(files, options = {}) {
  const compilerOptions = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2024.d.ts", "lib.dom.d.ts"],
    types: [],
    strict: true,
    skipLibCheck: false,
    noEmit: true,
    ...options,
  };
  const host = ts.createCompilerHost(compilerOptions);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const paths = new Map();

  for (const [name, text] of Object.entries(files)) {
    paths.set(`${consumerDirectory}${name}`, text);
  }

  host.readFile = (name) => paths.get(name) ?? readFile(name);
  host.fileExists = (name) => paths.has(name) || fileExists(name);
  // The consumer's files exist only in memory, so their directory does too.
  host.directoryExists = (name) =>
    `${name.replace(/\/$/, "")}/` === consumerDirectory || ts.sys.directoryExists(name);

  const emitted = {};

  host.writeFile = (name, text) => {
    emitted[relative(consumerDirectory, name)] = text;
  };

  const built = ts.createProgram([...paths.keys()], compilerOptions, host);
  const messages = [];
  const diagnostics = [...ts.getPreEmitDiagnostics(built)];

  // Declaration emit reports a type it can't name (TS4082 and the like) only while emitting.
  if (!compilerOptions.noEmit) {
    diagnostics.push(...built.emit().diagnostics);
  }

  for (const diagnostic of diagnostics) {
    const where = diagnostic.file
      ? `${relative(consumerDirectory, diagnostic.file.fileName)}:${
          ts.getLineAndCharacterOfPosition(diagnostic.file, diagnostic.start).line + 1
        } `
      : "";

    messages.push(
      `${where}TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
    );
  }

  return { built, messages, emitted };
}

const routeProof = `
import { defineRoute, type ContextOf, type RemoteOf } from "@loozo/angular-launch";
import {
  middleware,
  readCookies,
  redirect,
  type MiddlewareArgs,
  type Schema,
  type StageArgs,
} from "@loozo/angular-launch/server";
import { defineDestination } from "@loozo/angular-router/_generated";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expect<T extends true>(): T | void {}

const signInPage = defineDestination("sign-in", {}, "src/routes/sign-in/route.ts");

export interface User { id: string }

export const root = defineRoute("", {}).context(({ request }) => ({ request, user: null as User | null, depth: 0 }));

// A standalone stage takes and returns the whole context, and middleware declares what it
// needs.
export function signedIn({ context }: StageArgs<ContextOf<typeof root>>) {
  if (context.user === null) {
    throw redirect(signInPage, {});
  }

  return { ...context, user: context.user };
}
export const audit = middleware<{ user: User }>(async ({ context, next }) => {
  void context.user.id;

  return next();
});
export const needsTeam = middleware<{ team: string }>(async ({ next }) => next());
export const needsInput = middleware(async ({ next }: MiddlewareArgs<{}, { id: string }>) => next());
export declare const titleSchema: Schema<string, { title: string }>;

export const auth = defineRoute("", { parent: root })
  .context(signedIn)
  // .use() is checked against the context including the route's own stage. A bare arrow
  // receives that context; middleware() names the keys it reads, or needs nothing and sees {}.
  .use(
    async ({ context, input, next }) => {
      expect<Equal<typeof context, Readonly<{ request: Request; depth: number; user: User }>>>();
      expect<Equal<typeof input, unknown>>();

      return next();
    },
    middleware<{ user: User }>(async ({ context, next }) => {
      const user: User = context.user;

      void user;

      return next();
    }),
    middleware(async ({ context, next }) => {
      expect<Equal<typeof context, Readonly<{}>>>();

      return next();
    }),
    audit,
  )
  .remote(({ query }) => ({
    session: { current: query({ handler: ({ context }) => ({ user: context.user.id }) }) },
  }));

expect<Equal<ContextOf<typeof auth>, { request: Request; depth: number; user: User }>>();

// @ts-expect-error audit needs a non-null user, which the root's context doesn't have
defineRoute("x", { parent: root }).use(audit);
// @ts-expect-error no stage adds a team
defineRoute("y", { parent: auth }).use(needsTeam);
// @ts-expect-error a route's middleware runs before validation and gets no input
defineRoute("z", { parent: auth }).use(needsInput);
// @ts-expect-error a bare arrow's context is the route's, which has no team
defineRoute("w", { parent: auth }).use(async ({ next }: MiddlewareArgs<{ team: string }>) => next());

// A procedure's bare arrow receives the route's context and the validated input.
export const titled = defineRoute("titled", { parent: auth }).remote(({ query, mutation }) => ({
  titled: {
    add: mutation({
      input: titleSchema,
      use: [
        async ({ context, input, next }) => {
          expect<Equal<typeof context, Readonly<{ request: Request; depth: number; user: User }>>>();
          expect<Equal<typeof input, { title: string }>>();

          return next();
        },
        audit,
      ],
      handler: ({ input }) => input.title,
    }),
    // @ts-expect-error the validated input has no id
    get: query({ input: titleSchema, use: [async ({ next }: MiddlewareArgs<{}, { id: string }>) => next()], handler: () => 1 }),
  },
}));

export const todos = defineRoute("todos", { parent: auth })
  .remote(({ query, mutation }) => ({
    todos: {
      list: query({ handler: ({ context }): { owner: string }[] => [{ owner: context.user.id }] }),
      add: mutation({
        input: undefined,
        handler: () => null,
      }),
    },
  }))
  .resolve({
    // Own and inherited namespaces, exactly typed, in a kept router callback.
    list: ({ remote }) => remote.todos.list(),
    session: ({ remote }) => {
      const current: Promise<{ user: string }> = remote.session.current();

      // @ts-expect-error no such namespace
      remote.missing;
      // @ts-expect-error a query without input takes options only
      remote.todos.list("input");

      return current;
    },
  });

expect<Equal<Awaited<ReturnType<RemoteOf<typeof todos>["todos"]["list"]>>, { owner: string }[]>>();
expect<Equal<Awaited<ReturnType<RemoteOf<typeof todos>["session"]["current"]>>, { user: string }>>();
expect<Equal<keyof RemoteOf<typeof auth>, "session">>();

// Seven stages deep, each spreading the context it receives, replacing depth and adding a key.
export const d1 = defineRoute("d1", { parent: auth }).context(({ context }) => ({ ...context, depth: 1 as const, l1: true as const }));
export const d2 = defineRoute("d2", { parent: d1 }).context(({ context }) => ({ ...context, depth: 2 as const, l2: context.l1 }));
export const d3 = defineRoute("d3", { parent: d2 }).context(({ context }) => ({ ...context, depth: 3 as const, l3: context.l2 }));
export const d4 = defineRoute("d4", { parent: d3 }).context(({ context }) => ({ ...context, depth: 4 as const, l4: context.l3 }));
export const d5 = defineRoute("d5", { parent: d4 }).context(({ context }) => ({ ...context, depth: 5 as const, l5: context.l4 }));
export const d6 = defineRoute("d6", { parent: d5 }).context(({ context }) => ({ ...context, depth: 6 as const, l6: context.l5 }));
export const d7 = defineRoute("d7", { parent: d6 })
  .context(async ({ context }) => ({ ...context, depth: 7 as const, l7: context.l6, user: { id: context.user.id, admin: true } }))
  .remote(({ query }) => ({ deep: { depth: query({ handler: ({ context }) => context.depth }) } }));

expect<
  Equal<
    ContextOf<typeof d7>,
    {
      request: Request;
      depth: 7;
      user: { id: string; admin: boolean };
      l1: true;
      l2: true;
      l3: true;
      l4: true;
      l5: true;
      l6: true;
      l7: true;
    }
  >
>();
expect<Equal<Awaited<ReturnType<RemoteOf<typeof d7>["deep"]["depth"]>>, 7>>();

// A stage's value is the context as it is: a class instance keeps its methods.
export class Session {
  user = "alice";

  signedIn(): boolean {
    return true;
  }
}
export const sessioned = defineRoute("sessioned", {})
  .context(() => new Session())
  .remote(({ query }) => ({ sessioned: { current: query({ handler: ({ context }) => context.signedIn() }) } }));

expect<Equal<ContextOf<typeof sessioned>, Session>>();
expect<Equal<Awaited<ReturnType<RemoteOf<typeof sessioned>["sessioned"]["current"]>>, boolean>>();

// A key the stage doesn't return is gone below it.
export const dropped = defineRoute("dropped", { parent: root })
  .context(({ context }) => ({ user: context.user }))
  .remote(({ query }) => ({
    dropped: {
      // @ts-expect-error the stage returned no depth
      depth: query({ handler: ({ context }) => context.depth }),
    },
  }));

expect<Equal<ContextOf<typeof dropped>, { user: User | null }>>();

// An index signature is the context as it is.
export const flagged = defineRoute("flagged", { parent: root }).context((): Record<string, string> => ({ locale: "en" }));

expect<Equal<ContextOf<typeof flagged>, Record<string, string>>>();

// A union context spreads per member, so it keeps its correlation under a later stage.
export const modes = defineRoute("modes", {}).context(
  (): { mode: "a"; a: number } | { mode: "b"; b: string } =>
    Math.random() > 0.5 ? { mode: "a", a: 1 } : { mode: "b", b: "b" },
);
export const moded = defineRoute("moded", { parent: modes }).context(({ context }) => ({ ...context, extra: true }));

expect<
  Equal<ContextOf<typeof moded>, { mode: "a"; a: number; extra: boolean } | { mode: "b"; b: string; extra: boolean }>
>();

// readCookies returns a read-only map whose get is typed for every name, Object member names
// included.
const cookies = readCookies(new Request("http://test/"));
const toStringCookie = cookies.get("toString");

expect<Equal<typeof cookies, ReadonlyMap<string, string>>>();
expect<Equal<typeof toStringCookie, string | undefined>>();
// @ts-expect-error the map is read-only to the caller
cookies.set("session", "x");

// @ts-expect-error steps come in order: no .context() after .remote()
defineRoute("late", {}).remote(() => ({})).context(() => ({}));
// @ts-expect-error each step at most once
defineRoute("twice", {}).context(() => ({})).context(() => ({}));
`;

await test("Launch routes type their stages, middleware and remote callbacks exactly, on the real router", () => {
  const { messages } = program({ "proof.ts": routeProof });

  assert.deepEqual(messages, []);
});

await test("a Launch route chain's declarations emit and recheck with skipLibCheck: false", () => {
  const { messages, emitted } = program(
    { "proof.ts": routeProof },
    {
      noEmit: false,
      declaration: true,
      emitDeclarationOnly: true,
      rootDir: consumerDirectory,
      outDir: consumerDirectory,
    },
  );

  assert.deepEqual(messages, []);
  assert.ok(emitted["proof.d.ts"]?.includes("export declare const d7"), "proof.d.ts was emitted");

  const recheck = program({
    "emitted.d.ts": emitted["proof.d.ts"],
    "use.ts": `import { todos } from "./emitted.js";
import type { RemoteOf } from "@loozo/angular-launch";
const list: RemoteOf<typeof todos>["todos"]["list"] = null!;
const result: Promise<{ owner: string }[]> = list();
void result;`,
  });

  assert.deepEqual(recheck.messages, []);
});

const callProcedureProof = `
import { defineRoute } from "@loozo/angular-launch";
import { redirect, type Schema } from "@loozo/angular-launch/server";
import { callProcedure } from "@loozo/angular-launch/testing";
import { defineDestination } from "@loozo/angular-router/_generated";

const signInPage = defineDestination("sign-in", {}, "src/routes/sign-in/route.ts");

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expect<T extends true>(): T | void {}

interface Todo { id: string; done: boolean }
declare const idSchema: Schema<{ id: string }>;
declare const store: { complete(user: string, id: string): Promise<Todo | null> };

export const root = defineRoute("", {})
  .context(async ({ request }) => ({ store, user: request.headers.get("cookie") }))
  .remote(({ query }) => ({ session: { current: query({ handler: ({ context }) => context.user }) } }));
export const signedIn = defineRoute("", { parent: root }).context(({ context }) => {
  if (context.user === null) {
    throw redirect(signInPage, {});
  }

  return { ...context, user: context.user };
});
export const todos = defineRoute("todos", { parent: signedIn }).remote(({ query, mutation, stream }) => ({
  todos: {
    list: query({ handler: async (): Promise<Todo[]> => [] }),
    complete: mutation({
      input: idSchema,
      errors: { NOT_FOUND: { status: 404, message: "Todo does not exist", data: idSchema } },
      handler: async ({ context, input, errors }) => {
        const todo = await context.store.complete(context.user, input.id);

        if (todo === null) {
          throw errors.NOT_FOUND({ id: input.id });
        }

        return todo;
      },
    }),
    ticks: stream({ handler: async function* () { yield 1; } }),
  },
}));
const bare = defineRoute("bare", {}).remote(({ query }) => ({ bare: { ok: query({ handler: () => true }) } }));

export async function calls() {
  // The context is the root stage's value, whatever the stages below it make of it.
  const context = { store, user: "alice" as string | null };
  const call = await callProcedure(todos, "todos", "complete", { context, input: { id: "1" } });

  if ("result" in call) {
    expect<Equal<typeof call.result, Todo>>();
    expect<Equal<typeof call.status, 200>>();
  }

  if ("error" in call) {
    const status: number = call.status;

    void status;

    if (call.error.code === "NOT_FOUND") {
      expect<Equal<typeof call.error.data, { id: string }>>();
    }

    if (call.error.code === "INVALID_INPUT") {
      const issues = call.error.data.issues;

      void issues;
    }

    if (call.error.code === "FORBIDDEN" || call.error.code === "INTERNAL") {
      expect<Equal<typeof call.error.data, null>>();
    }

    // @ts-expect-error RPC_NOT_FOUND can't happen: the name is typed
    void (call.error.code === "RPC_NOT_FOUND");
  }

  if ("redirect" in call) {
    expect<Equal<typeof call.redirect.to, \`/\${string}\`>>();
  }

  const cookies: readonly string[] = call.cookies;
  const headers: Headers = call.headers;
  const listed = await callProcedure(todos, "todos", "list", { context });

  if ("result" in listed) {
    expect<Equal<typeof listed.result, Todo[]>>();
  }

  await callProcedure(todos, "todos", "list", { context, request: new Request("http://localhost/") });
  await callProcedure(root, "session", "current", { context });
  await callProcedure(bare, "bare", "ok", { context: {} });

  // @ts-expect-error a procedure with input needs it
  await callProcedure(todos, "todos", "complete", { context });
  // @ts-expect-error the input is the schema's input type
  await callProcedure(todos, "todos", "complete", { context, input: { id: 1 } });
  // @ts-expect-error a procedure without input takes none
  await callProcedure(todos, "todos", "list", { context, input: { id: "1" } });
  // @ts-expect-error an ancestor's namespace is called through the ancestor's route
  await callProcedure(todos, "session", "current", { context });
  // @ts-expect-error no such procedure
  await callProcedure(todos, "todos", "missing", { context });
  // @ts-expect-error streams can't be called
  await callProcedure(todos, "todos", "ticks", { context });
  // @ts-expect-error the context is the root stage's value, not the context below it
  await callProcedure(todos, "todos", "list", { context: { store, user: 1 } });
  // @ts-expect-error the context is required
  await callProcedure(todos, "todos", "list", {});

  return [cookies, headers];
}
`;

const redirectProof = `
import { redirect } from "@loozo/angular-launch/server";
import { createUrl, numberParam, stringParam } from "@loozo/angular-router";
import { defineDestination } from "@loozo/angular-router/_generated";

const signIn = defineDestination("sign-in", { search: { next: stringParam } }, "src/routes/sign-in/route.ts");
const todo = defineDestination("todos/$id", { params: { id: numberParam }, fragments: ["title"] }, "src/routes/todos/$id/route.ts");
const help = defineDestination("help/$topic[]", { params: { topic: stringParam } }, "src/routes/help/$topic[]/route.ts");

const errors: Error[] = [
  redirect(signIn, {}),
  redirect(signIn, { search: { next: createUrl(todo, { params: { id: 2 } }) } }),
  redirect(todo, { params: { id: 2 }, fragment: "title" }),
  redirect(help, { params: { topic: [] } }),
  redirect(help, { params: { topic: ["a", "b"] } }),
];
// The same values createUrl takes, through one variable.
const values = { params: { id: 3 } } as const;
createUrl(todo, values);
redirect(todo, values);

// @ts-expect-error a URL string isn't a destination
redirect("/sign-in");
// @ts-expect-error values are required, as for createUrl
redirect(signIn);
// @ts-expect-error a missing path value
redirect(todo, {});
// @ts-expect-error a wrong path value
redirect(todo, { params: { id: "2" } });
// @ts-expect-error an unknown search key
redirect(signIn, { search: { other: "x" } });
// @ts-expect-error an undeclared fragment
redirect(todo, { params: { id: 2 }, fragment: "body" });
// @ts-expect-error a catchall takes an array
redirect(help, { params: { topic: "a" } });
// @ts-expect-error a destination without params takes none
redirect(signIn, { params: {} });

void errors;
`;

await test("redirect() takes a destination and values typed exactly as createUrl's", () => {
  const { messages } = program({ "redirect.ts": redirectProof });

  assert.deepEqual(messages, []);
});

await test("callProcedure types its options from the route's root stage and its result from the procedure", () => {
  const { messages } = program({ "call.ts": callProcedureProof });

  assert.deepEqual(messages, []);
});

await test("the route-seam and bookkeeping types aren't importable, and a request scope exposes only request", () => {
  // Each line must fail with its own diagnostic, naming the module or type and the missing name,
  // so a typo can't stand in for the removal.
  const removed = [];

  for (const name of [
    "LaunchSpec",
    "LaunchStep",
    "ContextStep",
    "UseStep",
    "RemoteStep",
    "LaunchInput",
    "ChainNamespaces",
  ]) {
    removed.push({ entry: "@loozo/angular-launch", name });
  }

  for (const name of ["ProcedureDefinition", "DeclaredFailure"]) {
    removed.push({ entry: "@loozo/angular-launch/server", name });
  }

  const lines = [];
  const expected = [];

  for (const { entry, name } of removed) {
    lines.push(`import type { ${name} } from "${entry}";`);
    expected.push({ line: lines.length, code: /TS(2305|2724)/, text: `"${entry}"`, name });
  }

  lines.push(
    `import type { RequestScope } from "@loozo/angular-launch/server";`,
    `declare const scope: RequestScope;`,
    `const request: Request = scope.request;`,
  );

  for (const name of ["appId", "binding"]) {
    lines.push(`scope.${name};`);
    expected.push({ line: lines.length, code: /TS2339/, text: "RequestScope", name });
  }

  lines.push(`void request;`);

  const { messages } = program({ "removed.ts": lines.join("\n") });

  assert.equal(messages.length, expected.length, messages.join("\n"));

  for (const [index, { line, code, text, name }] of expected.entries()) {
    const message = messages[index];

    assert.ok(message.startsWith(`removed.ts:${line} `), message);
    assert.match(message, code);
    assert.ok(message.includes(text) && message.includes(`'${name}'`), message);
  }
});

// A mutation's input may hold File leaves; no other kind's may, and only exactly File.
const fileInputs = `
import { defineRoute, type RemoteOf } from "@loozo/angular-launch";
import type { MutationOptions, Schema } from "@loozo/angular-launch/server";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expect<T extends true>(): T | void {}

declare const topLevel: Schema<File>;
declare const nested: Schema<{ label: string; upload: { file: File } }>;
declare const listed: Schema<{ files: File[] }>;
declare const optional: Schema<{ file: File | null }>;
declare const mixed: Schema<(File | string)[]>;
declare const blob: Schema<{ file: Blob }>;
declare const checked: Schema<{ file: File & { checksum: string } }>;
declare const either: Schema<{ file: (File & { checksum: string }) | null }>;
declare class Upload extends File {
  checksum: string;
}
declare const subclass: Schema<{ file: Upload }>;
// A refused File subtype beside an object member it would fit structurally.
declare const overlapping: Schema<(File & { checksum: string }) | { checksum: string }>;
declare const overlappingNested: Schema<{ file: (File & { checksum: string }) | { checksum: string } }>;
declare const overlappingListed: Schema<((File & { checksum: string }) | { checksum: string })[]>;
// A plain File beside such an object member, and a recursive input, pass.
declare const fileOrObject: Schema<File | { checksum: string }>;
interface Tree {
  label: string;
  children: Tree[];
  file: File | null;
}
declare const tree: Schema<Tree>;
declare const message: Schema<string>;

export const uploads = defineRoute("uploads", {}).remote(({ mutation }) => ({
  uploads: {
    top: mutation({ input: topLevel, handler: ({ input }) => input.size }),
    nested: mutation({ input: nested, handler: ({ input }) => input.upload.file.name }),
    listed: mutation({ input: listed, handler: ({ input }) => input.files.length }),
    optional: mutation({ input: optional, handler: ({ input }) => input.file?.type ?? null }),
    mixed: mutation({ input: mixed, handler: ({ input }) => input.length }),
    fileOrObject: mutation({ input: fileOrObject, handler: () => 1 }),
    tree: mutation({ input: tree, handler: ({ input }) => input.children.length }),
  },
}));

type Remote = RemoteOf<typeof uploads>["uploads"];

expect<Equal<Parameters<Remote["top"]>[0], File>>();
expect<Equal<Parameters<Remote["listed"]>[0], { files: File[] }>>();
expect<Equal<Parameters<Remote["optional"]>[0], { file: File | null }>>();

export function send(file: File) {
  const remote = {} as Remote;

  void remote.top(file);
  void remote.nested({ label: "Q3", upload: { file } });
  void remote.mixed([file, "note"]);
}

// A body over the cap is one of the framework failures isError narrows to, with null data.
export async function attach(file: File) {
  const remote = {} as Remote;

  try {
    await remote.top(file);
  } catch (error) {
    if (remote.top.isError(error) && error.code === "PAYLOAD_TOO_LARGE") {
      expect<Equal<typeof error.data, null>>();
    }
  }
}

type Options = MutationOptions<{}, typeof topLevel, [], number, {}>;
expect<Equal<Options["input"] extends infer Input ? Input extends undefined ? never : true : never, true>>();

export const refused = defineRoute("refused", {}).remote(({ query, mutation, stream, channel }) => ({
  refused: {
    query: query({ input: topLevel, handler: () => 1 }),
    stream: stream({ input: topLevel, handler: async function* () {} }),
    channel: channel({ input: nested, message, handler: async function* () {} }),
    blob: mutation({ input: blob, handler: () => 1 }),
    checked: mutation({ input: checked, handler: () => 1 }),
    either: mutation({ input: either, handler: () => 1 }),
    subclass: mutation({ input: subclass, handler: () => 1 }),
    overlapping: mutation({ input: overlapping, handler: () => 1 }),
    overlappingNested: mutation({ input: overlappingNested, handler: () => 1 }),
    overlappingListed: mutation({ input: overlappingListed, handler: () => 1 }),
  },
}));
`;

await test("a mutation's input takes exactly File leaves anywhere; other kinds and other leaves are refused", () => {
  const { messages } = program({ "files.ts": fileInputs });
  const lines = fileInputs.split("\n");
  const refusedAt = (label) =>
    lines.findIndex(
      (line) => line.trimStart().startsWith(`${label}: `) && line.includes("input:"),
    ) + 1;
  const expected = [
    "query",
    "stream",
    "channel",
    "blob",
    "checked",
    "either",
    "subclass",
    "overlapping",
    "overlappingNested",
    "overlappingListed",
  ].map((label) => `files.ts:${refusedAt(label)} TS2322`);

  assert.deepEqual(
    messages.map((message) =>
      message
        .split(":")
        .slice(0, 2)
        .join(":")
        .replace(/ TS(\d+)$/, " TS$1"),
    ),
    expected,
    messages.join("\n"),
  );
});

// A file procedure's handler returns a Blob; its client is a Blob call with a typed url().
const fileProcedures = `
import { defineRoute, type FileCallOptions, type RemoteOf } from "@loozo/angular-launch";
import type { FileOptions, Schema } from "@loozo/angular-launch/server";
import type { QueriesOf } from "@loozo/angular-launch/tanstack-query";
import { callProcedure } from "@loozo/angular-launch/testing";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expect<T extends true>(): T | void {}

declare const id: Schema<{ id: string }>;
declare const withFile: Schema<{ id: string; file: File }>;
declare const dated: Schema<{ at: Date }>;

export const files = defineRoute("files", {}).remote(({ query, file }) => ({
  files: {
    named: file({ input: id, handler: () => new File([], "a.png") }),
    blob: file({ handler: () => new Blob([]) }),
    later: file({ input: id, handler: async () => new Blob([]) }),
    list: query({ handler: () => [1] }),
  },
}));

type Remote = RemoteOf<typeof files>["files"];

expect<Equal<ReturnType<Remote["named"]>, Promise<Blob>>>();
expect<Equal<ReturnType<Remote["later"]>, Promise<Blob>>>();
expect<Equal<Parameters<Remote["named"]>[0], { id: string }>>();
expect<Equal<Parameters<Remote["named"]>[1], FileCallOptions | undefined>>();
expect<Equal<Parameters<Remote["blob"]>[0], FileCallOptions | undefined>>();
expect<Equal<Parameters<Remote["named"]["url"]>, [input: { id: string }]>>();
expect<Equal<Parameters<Remote["blob"]["url"]>, []>>();
expect<Equal<Remote["named"]["kind"], "file">>();
expect<Equal<keyof QueriesOf<typeof files>["files"], "$key" | "list">>();

type Options = FileOptions<{}, typeof id, [], File, {}>;
expect<Equal<ReturnType<Options["handler"]>, File | Promise<File>>>();

export async function test() {
  const call = await callProcedure(files, "files", "named", { context: {}, input: { id: "a" } });

  if ("result" in call) {
    expect<Equal<typeof call.result, Blob>>();
  }

  const remote = {} as Remote;

  remote.named.url({ id: 1 });
}

export const refused = defineRoute("refused", {}).remote(({ file }) => ({
  refused: {
    text: file({ handler: () => "text" }),
    object: file({ handler: () => ({}) }),
    withFile: file({ input: withFile, handler: () => new Blob([]) }),
    dated: file({ input: dated, handler: () => new Blob([]) }),
  },
}));
`;

await test("a file procedure returns a Blob, its client is a Blob call with a typed url(), and its input stays strict JSON", () => {
  const { messages } = program({ "files.ts": fileProcedures });
  const lines = fileProcedures.split("\n");
  const at = (text) => lines.findIndex((line) => line.includes(text)) + 1;
  const expected = [
    `files.ts:${at("remote.named.url({ id: 1 })")} TS2322`,
    `files.ts:${at("text: file(")} TS2322`,
    `files.ts:${at("object: file(")} TS2322`,
    `files.ts:${at("withFile: file(")} TS2322`,
    `files.ts:${at("dated: file(")} TS2322`,
  ];

  assert.deepEqual(
    messages.map((message) => message.split(":").slice(0, 2).join(":")),
    expected,
    messages.join("\n"),
  );
});
