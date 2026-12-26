/**
 * This oracle owns generation's promise that every module reference it emits between two of an
 * application's files names the file it means: for each import a generated file, a seeded
 * declaration or Launch's server aggregate makes, TypeScript resolves the emitted specifier to
 * that file. It owns `src/generation/files.ts#specifier` and `#tableSpecifier`, the two helpers
 * every such import uses: a route table's imports of generated outputs, everything else.
 *
 * ```ts
 * specifier("src/routes/children.generated.ts", "src/routes/.well-known/page.ts") // → resolves to src/routes/.well-known/page.ts
 * specifier("src/routes/a/route.generated.ts", "src/routes/route.generated.ts") // → resolves to src/routes/route.generated.ts
 * specifier("src/routes/a/route.generated.ts", "src/routes/..sibling/destination.generated.ts") // → "../..sibling/destination.generated.js"
 * tableSpecifier("src/routes/children.generated.ts", "src/routes/.well-known/destination.generated.ts") // → "./.well-known/destination.generated"
 * tableSpecifier("generated/routes.generated.ts", "src/routes/a/route.generated.ts") // → "../src/routes/a/route.generated"
 * ```
 *
 * A route's children table lives in the parent's directory and imports down into each child's
 * directory. `.well-known/page.js` looks relative because it starts with a dot, but an ES module
 * specifier is relative only when it starts with `./` or `../`, so TypeScript and Angular's
 * bundler look `.well-known` up as a package and the page is lost; `./.well-known/page.js` is the
 * same file spelled relatively. A name such as `..sibling` starts with two dots without being
 * the parent directory, so a rule that tests for a leading `..` breaks it as well. Dropping the
 * extension from a table's import, `./.well-known/destination.generated`, keeps that prefix: the
 * name still means the file only when spelled relatively.
 *
 * Three parts decide each import. The tree is the scan directory's directories, each with a page
 * or not: a directory with a page is a record, and a record's parent is its nearest record
 * ancestor (SPEC §12 "Editable filesystem definitions"), across `-` transparent and `+` pathless
 * directories and page-less prefixes alike. The roles are the imports §11 "Generated product"
 * gives each generated file: a children table or `routes.generated.ts` imports the pages,
 * destinations, route copies and children tables of the records it holds and the destinations of
 * their `..` winners, and `routes.generated.ts` also every route copy for `RouteTypes`; a route
 * copy imports its own destination and declaration, its parent's copy and its `..` winner's
 * destination; a destination copy imports its parent's destination; a seeded declaration
 * imports its parent's declaration (§12); and Launch's `server.generated.ts` imports
 * declarations (Launch SPEC "Generation and builders"). A table's imports of route copies,
 * destinations and children tables are the table imports; only Angular's bundler reads a table,
 * while the copies are also read by Launch's client under Node's own resolution. The resolver is
 * TypeScript's own module resolution under the Bundler mode Angular applications compile with.
 *
 * The law. Generated imports resolve: for every tree in the grammar and every import a role
 * gives a file, the emitted specifier is the relative path from the importing file's directory
 * to the intended file in `/`-separated components, one `../` for each directory up and a
 * leading `./` when it goes up none, naming a table import's file without its extension and any
 * other `.ts` file by its `.js` name, and TypeScript resolves it from the importing file to
 * exactly the intended file (SPEC §11 "Generated product"; decision by Theophilos Matzavinos,
 * 2026-12-16: every generated import resolves to its intended file, `./` and `../` are the
 * relative prefixes, and a bare child name gets the leading `./` even when it starts with a dot;
 * decision by Theophilos Matzavinos, 2026-12-26: route tables import route copies, destinations
 * and children tables, statically, type-only and by `import()`, without an extension, and every
 * other generated import keeps its `.js` name). A table import that kept `.js`, or a copy's
 * import that lost it, breaks the law; so does `.well-known/destination.generated` without its
 * `./`.
 *
 * How the oracle knows: the model computes records, parents, effective paths and `..` winners
 * from the tree alone, as §6 "Shared paths" and §12 define them, and lists each role's
 * importer and intended target, and counts the components between them on the plan's own
 * paths. The driver writes every target file into a fresh directory, asks `specifier` for each
 * import (`tableSpecifier` for a table import, `specifier` otherwise, as generation calls them),
 * and resolves the answer with `ts.resolveModuleName` from the importer; the check
 * compares the specifier and the file it resolves to with the model. The
 * grammar draws up to seven directories, up to four levels deep, named from ordinary names
 * (`a`, `b`, `well-known`, `a.b`, `Ελλάδα`, and `chart.js` and `lib.ts`, which hold an extension
 * inside a directory name), dot-prefixed ones (`.well-known`, `.x`, `...x`,
 * `..sibling`), a `+` pathless and a `-` transparent name, under a scan root `src/routes` or
 * `src/.routes` and an output directory `generated` or `src/.generated`.
 *
 * Limits: which of the roles' imports generation actually emits, which helper it calls for each,
 * and its lazy page imports' extensionless form, are judged by the real generation histories in
 * `generation-cases.mjs`, not here; names with `$` params, route outlets and redirects, whose
 * imports follow the same roles; a file beside a generated output that a table import's
 * extensionless name can reach in its place isn't drawn, and generation doesn't guard against it
 * (SPEC §11): one named exactly like that name, which Angular's bundler takes and then fails on,
 * a `.js` sibling, whose code Angular's build then includes, and a `.d.generated.ts` declaration,
 * which TypeScript resolves the name to;
 * Windows paths, which the oracle meets only where the CI job runs it on Windows, so on Linux a
 * change to how the helpers join native separators is invisible; case-insensitive spellings.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, posix, relative, resolve, sep } from "node:path";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import ts from "typescript";
import { specifier, tableSpecifier } from "../src/generation/files.js";

const scratch = resolve(import.meta.dirname, "../../../.scratch/router-generation-oracle");

// `chart.js` and `lib.ts` hold the extensions inside a directory name, so only the file's own
// `.js` or `.ts` at the end of a specifier is its extension.
const ordinary = ["a", "b", "well-known", "a.b", "Ελλάδα", "chart.js", "lib.ts"] as const;
// No name ends with a dot: Windows drops trailing dots from a path, where the oracle also runs.
const dotted = [".well-known", ".x", "...x", "..sibling"] as const;
const pathless = "+layout";
const transparent = "-group";

const directoryDraw = fc.record({
  // An index into the directories before this one, or the scan root: taken modulo in resolve.
  parent: fc.nat({ max: 6 }),
  name: fc.constantFrom(...ordinary, ...dotted, pathless, transparent),
  page: fc.boolean(),
});
const treeDraw = fc.record({
  rootPage: fc.boolean(),
  scanRoot: fc.constantFrom("src/routes", "src/.routes"),
  output: fc.constantFrom("generated", "src/.generated"),
  directories: fc.array(directoryDraw, { minLength: 1, maxLength: 7 }),
});
type TreeHistory = typeof treeDraw extends fc.Arbitrary<infer H> ? H : never;

/** One directory of the tree, by its POSIX path below the workspace. */
interface Directory {
  readonly path: string;
  readonly name: string;
  readonly page: boolean;
  readonly parent: Directory | undefined;
  readonly depth: number;
}

/**
 * One import a role gives a file: who imports, the file it means, and why. `table` marks a
 * table import: a route table importing a route copy, destination or children table.
 */
interface Import {
  readonly role: string;
  readonly importer: string;
  readonly target: string;
  readonly table: boolean;
}

interface ImportPlan {
  readonly directories: readonly Directory[];
  readonly targets: readonly string[];
  readonly imports: readonly Import[];
}

/** A record: a directory with a page, the scan root included (§12). */
interface Record {
  readonly directory: Directory;
  readonly parent: Record | undefined;
  readonly effective: readonly string[];
}

// Legality: sibling names are distinct, so each directory is one path on disk; the grammar's
// depth stays at four levels below the scan root; a transparent directory never holds the
// page, since it is never a record (§12).
function resolveTree(history: TreeHistory): ImportPlan {
  const root: Directory = {
    path: history.scanRoot,
    name: "",
    page: history.rootPage,
    parent: undefined,
    depth: 0,
  };
  const directories: Directory[] = [root];

  for (const [index, entry] of history.directories.entries()) {
    let parent = directories[entry.parent % (index + 1)];

    while (parent.depth >= 4) {
      parent = parent.parent!;
    }

    let name: string = entry.name;
    const taken = (candidate: string) =>
      directories.some((other) => other.parent === parent && other.name === candidate);

    for (let suffix = 2; taken(name); suffix += 1) {
      name = `${entry.name}${suffix}`;
    }

    directories.push({
      path: `${parent.path}/${name}`,
      name,
      page: entry.page && !name.startsWith("-"),
      parent,
      depth: parent.depth + 1,
    });
  }

  return roles(directories, history.output);
}

/**
 * The imports each role gives a file (SPEC §11 "Generated product", §12, Launch SPEC "Generation
 * and builders"), from records, parents and `..` winners the model derives from the tree.
 */
function roles(directories: readonly Directory[], output: string): ImportPlan {
  const records: Record[] = [];
  const byDirectory = new Map<Directory, Record>();

  // A directory's contribution to the paths below it: none for a transparent directory,
  // "" for the scan root and a pathless one, its name otherwise (§12).
  const contribution = (directory: Directory): string[] => {
    const isStructural =
      directory.parent === undefined ||
      directory.name.startsWith("+") ||
      directory.name.startsWith("-");

    return isStructural ? [] : [directory.name];
  };

  for (const directory of directories) {
    if (!directory.page) {
      continue;
    }

    let ancestor = directory.parent;
    const between: string[][] = [contribution(directory)];

    while (ancestor && !byDirectory.has(ancestor)) {
      between.unshift(contribution(ancestor));
      ancestor = ancestor.parent;
    }

    const parent = ancestor && byDirectory.get(ancestor);
    const effective = [...(parent?.effective ?? []), ...between.flat()];
    const record = { directory, parent, effective };

    records.push(record);
    byDirectory.set(directory, record);
  }

  const children = (record: Record) => records.filter((other) => other.parent === record);
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((segment, index) => segment === b[index]);

  // A path's winner: the one record that ends there, or among several the one without
  // children; none when that leaves no single record (§6 "Shared paths").
  const winner = (path: readonly string[]): Record | undefined => {
    const ending = records.filter((record) => same(record.effective, path));

    if (ending.length === 1) {
      return ending[0];
    }

    const leaves = ending.filter((record) => children(record).length === 0);

    return leaves.length === 1 ? leaves[0] : undefined;
  };

  // `..` is the nearest ancestor with a shorter effective path, or the root path; none for a
  // record at the root path itself (§6 "Exact-current and parent selectors").
  const up = (record: Record): Record | undefined => {
    if (record.effective.length === 0) {
      return undefined;
    }

    let ancestor = record.parent;

    while (ancestor && ancestor.effective.length >= record.effective.length) {
      ancestor = ancestor.parent;
    }

    return winner(ancestor?.effective ?? []);
  };

  const at = (record: Record, file: string) => `${record.directory.path}/${file}`;
  const routes = `${output}/routes.generated.ts`;
  const server = `${output}/server.generated.ts`;
  const imports: Import[] = [];
  const add = (role: string, importer: string, target: string, table = false) => {
    if (!imports.some((other) => other.importer === importer && other.target === target)) {
      imports.push({ role, importer, target, table });
    }
  };

  for (const record of records) {
    const copy = at(record, "route.generated.ts");
    const destination = at(record, "destination.generated.ts");
    const declaration = at(record, "route.ts");
    let table = routes;

    if (record.parent) {
      table = at(record.parent, "children.generated.ts");
    }

    add("route copy → own destination", copy, destination);
    add("declaration → itself, the copy's erased type import", declaration, declaration);
    add("table → page", table, at(record, "page.ts"));
    add("table → destination", table, destination, true);
    add("table → route copy", table, copy, true);
    add("routes.generated.ts → route copy for RouteTypes", routes, copy, true);
    add("server.generated.ts → declaration", server, declaration);

    if (children(record).length > 0) {
      add("table → children table", table, at(record, "children.generated.ts"), true);
    }

    if (record.parent) {
      add(
        "destination → parent destination",
        destination,
        at(record.parent, "destination.generated.ts"),
      );
      add("route copy → parent route copy", copy, at(record.parent, "route.generated.ts"));
      add("seeded declaration → parent declaration", declaration, at(record.parent, "route.ts"));
    }

    const winning = up(record);

    if (winning) {
      const target = at(winning, "destination.generated.ts");

      add("route copy → .. winner destination", copy, target);
      add("table → .. winner destination", table, target, true);
      add("routes.generated.ts → .. winner destination for RouteTypes", routes, target, true);
    }
  }

  const targets = [...new Set(imports.map((entry) => entry.target))].sort();

  return { directories, targets, imports };
}

interface Resolution {
  readonly error: string | null;
  readonly specifier: string | null;
  readonly resolved: string | null;
}

// The relative components from the importer's directory to the target, counted on the tree's
// own paths: one `../` per directory up to the deepest shared one, then the names down, `./`
// when it goes up none (the 2026-12-16 decision's leading `./` for every bare child name), and
// the file without its extension for a table import, `.js` for any other `.ts` file (§11
// "Generated product"; the 2026-12-26 decision). TypeScript then resolves it to the intended
// file; `resolved` is workspace-relative and POSIX, as the plan names files.
function model(plan: ImportPlan): Resolution[] {
  return plan.imports.map((entry) => {
    const from = entry.importer.split("/").slice(0, -1);
    const to = entry.target.split("/");
    let shared = 0;

    while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) {
      shared += 1;
    }

    const ups = from.length - shared;
    const down = to
      .slice(shared)
      .join("/")
      .replace(/\.ts$/, entry.table ? "" : ".js");
    const prefix = ups === 0 ? "./" : "../".repeat(ups);

    return { error: null, specifier: `${prefix}${down}`, resolved: entry.target };
  });
}

function reachedStates(plan: ImportPlan): string[] {
  const states = new Set<string>();

  for (const entry of plan.imports) {
    const from = posix.dirname(entry.importer);
    const path = posix.relative(from, entry.target);
    const first = path.split("/")[0];

    const kinds: string[] = [];

    if (path.startsWith("../")) {
      kinds.push("import up the tree");
    } else if (!path.includes("/")) {
      kinds.push("import in the same directory");
    } else if (first.startsWith(".")) {
      kinds.push("import down into a dot-prefixed directory");

      if (first.startsWith("..")) {
        kinds.push("import down into a directory named with two leading dots");
      }
    } else {
      kinds.push("import down into an ordinary directory");
    }

    // The same shapes again for the table imports, which name their files without an extension.
    for (const kind of kinds) {
      states.add(kind);

      if (entry.table) {
        states.add(`table ${kind}`);
      }
    }

    // A directory the specifier names whose own name contains `.js` or `.ts`: only the final
    // file's extension may change.
    const names: string[] = path.split("/").slice(0, -1);

    for (const extension of [".js", ".ts"]) {
      if (names.some((name) => name.includes(extension))) {
        const kind = `import through a directory whose name contains ${extension}`;

        states.add(entry.table ? `table ${kind}` : kind);
      }
    }

    if (entry.target.includes("/-")) {
      states.add("import through a transparent directory");
    }

    if (entry.target.includes("/+")) {
      states.add("import into a pathless directory");
    }

    if (entry.role.startsWith("routes.generated.ts") || entry.role.startsWith("server")) {
      states.add("import from the output directory");
    }

    if (/\/\.[^/]*\/\.[^/]*\//.test(entry.target)) {
      states.add("nested dot-prefixed directories");
    }

    if (entry.role === "route copy → .. winner destination") {
      states.add(".. winner import");
    }
  }

  // A page-less directory that contributes its name to a record below it (§12).
  const isPrefix = (directory: Directory) =>
    !directory.page &&
    directory.parent !== undefined &&
    !directory.name.startsWith("+") &&
    !directory.name.startsWith("-") &&
    plan.imports.some((entry) => entry.target.startsWith(`${directory.path}/`));

  if (plan.directories.some(isPrefix)) {
    states.add("page-less prefix");
  }

  return [...states];
}

let sequence = 0;

type Name = TreeHistory["directories"][number]["name"];

const directory = (parent: number, name: Name, page: boolean) => ({ parent, name, page });

oracleProperty({
  id: "generated imports resolve to their intended files",
  law: {
    statement:
      "For every tree in the grammar and every import a generation role gives a file, the emitted specifier is the relative path from the importing file's directory to the intended file in /-separated components, one ../ for each directory up and a leading ./ when it goes up none, naming the file without its extension when a route table imports a route copy, destination or children table and by the .js name of the .ts file otherwise, and TypeScript's Bundler resolution resolves it from the importing file to exactly the intended file.",
    authority:
      'SPEC §11 "Generated product": every generated import resolves to the file it means, route tables import route copies, destinations and children tables by extensionless relative specifiers, and every other generated import of a .ts file uses its .js name; SPEC §12 "Editable filesystem definitions" (records and parents); Launch SPEC "Generation and builders"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: every generated import resolves to its intended file, ./ and ../ are the relative prefixes, and a bare child name gets the leading ./ even when it starts with a dot; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-26: route tables import route copies, destinations and children tables, statically, type-only and by import(), without an extension, and route copies, destination copies, seeded declarations and Launch\'s server aggregate keep .js.',
    limits:
      "Which role imports generation emits, which helper it calls for each, and its extensionless lazy page imports are judged by the real generation histories in generation-cases.mjs; $ params, outlets and redirects aren't drawn; a file beside a generated output that a table import's extensionless name can reach in its place (one named exactly like it, a .js sibling, a .d.generated.ts declaration) isn't drawn and isn't guarded against; Windows separators are met only where the oracle runs on Windows; case-insensitive spellings aren't drawn.",
  },
  owns: ["src/generation/files.ts#specifier", "src/generation/files.ts#tableSpecifier"],
  histories: {
    arbitrary: treeDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      "import down into a dot-prefixed directory",
      "import down into a directory named with two leading dots",
      "import down into an ordinary directory",
      "import up the tree",
      "import in the same directory",
      "import from the output directory",
      "import through a transparent directory",
      "import into a pathless directory",
      "nested dot-prefixed directories",
      ".. winner import",
      "page-less prefix",
      "table import down into a dot-prefixed directory",
      "table import down into a directory named with two leading dots",
      "table import down into an ordinary directory",
      "table import up the tree",
      "table import in the same directory",
      "import through a directory whose name contains .js",
      "import through a directory whose name contains .ts",
      "table import through a directory whose name contains .js",
      "table import through a directory whose name contains .ts",
    ],
    constructed: [
      {
        name: "a parent page with a .well-known child and its ordinary sibling",
        enters: [
          "import down into a dot-prefixed directory",
          "import down into an ordinary directory",
          "import up the tree",
          "import in the same directory",
          "import from the output directory",
          ".. winner import",
          "table import down into a dot-prefixed directory",
          "table import down into an ordinary directory",
          "table import up the tree",
          "table import in the same directory",
        ],
        build: (h: TreeHistory): TreeHistory => ({
          ...h,
          rootPage: true,
          directories: [directory(0, ".well-known", true), directory(0, "well-known", true)],
        }),
      },
      {
        name: "children named ...x and ..sibling below a page",
        enters: [
          "import down into a dot-prefixed directory",
          "import down into a directory named with two leading dots",
          "table import down into a directory named with two leading dots",
        ],
        build: (h: TreeHistory): TreeHistory => ({
          ...h,
          directories: [
            directory(0, "a", true),
            directory(1, "...x", true),
            directory(1, "..sibling", true),
          ],
        }),
      },
      {
        name: "a dot-prefixed child reached through transparent and pathless directories",
        enters: [
          "import through a transparent directory",
          "import into a pathless directory",
          "import down into a dot-prefixed directory",
        ],
        build: (h: TreeHistory): TreeHistory => ({
          ...h,
          rootPage: true,
          directories: [
            directory(0, "-group", false),
            directory(1, "+layout", true),
            directory(2, ".x", true),
          ],
        }),
      },
      {
        name: "a lib.ts page below a chart.js page, beside a .well-known sibling",
        enters: [
          "import through a directory whose name contains .js",
          "import through a directory whose name contains .ts",
          "table import through a directory whose name contains .js",
          "table import through a directory whose name contains .ts",
          "table import down into an ordinary directory",
          "table import down into a dot-prefixed directory",
        ],
        build: (h: TreeHistory): TreeHistory => ({
          ...h,
          rootPage: true,
          directories: [
            directory(0, "chart.js", true),
            directory(1, "lib.ts", true),
            directory(1, ".well-known", true),
          ],
        }),
      },
      {
        name: "nested dot-prefixed directories below a page-less prefix",
        enters: ["nested dot-prefixed directories", "page-less prefix"],
        build: (h: TreeHistory): TreeHistory => ({
          ...h,
          scanRoot: "src/.routes",
          output: "src/.generated",
          directories: [
            directory(0, ".well-known", false),
            directory(1, ".x", true),
            directory(2, "..sibling", true),
          ],
        }),
      },
    ],
  },
  resolve: resolveTree,
  model,
  reached: (plan) => reachedStates(plan),
  driver: async (plan, observe) => {
    await mkdir(scratch, { recursive: true });

    const root = await mkdtemp(resolve(scratch, `${process.pid}-${++sequence}-`));
    const native = (path: string) => resolve(root, ...path.split("/"));
    const options = {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    };

    try {
      for (const target of plan.targets) {
        await mkdir(dirname(native(target)), { recursive: true });
        await writeFile(native(target), "export {};\n");
      }

      const results: Resolution[] = [];

      for (const entry of plan.imports) {
        const importer = native(entry.importer);
        let emitted: unknown;

        // A throw or a non-string answer is an observation the check rejects, not a crash.
        try {
          // Generation calls tableSpecifier for a table import and specifier for every other.
          const helper = entry.table ? tableSpecifier : specifier;

          emitted = helper(importer, native(entry.target));
        } catch (error) {
          emitted = error;
        }

        if (typeof emitted !== "string") {
          results.push({
            error: emitted instanceof Error ? emitted.message : `returned ${typeof emitted}`,
            specifier: null,
            resolved: null,
          });

          continue;
        }

        const found = ts.resolveModuleName(emitted, importer, options, ts.sys).resolvedModule;
        let resolved: string | null = null;

        if (found) {
          resolved = relative(root, resolve(found.resolvedFileName)).split(sep).join("/");
        }

        results.push({ error: null, specifier: emitted, resolved });
      }

      observe("imports", results);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  check: (plan, trace, expected) => {
    const observed = trace.find((o: Observation) => o.checkpoint === "imports")?.value as
      | Resolution[]
      | undefined;

    for (const [index, entry] of plan.imports.entries()) {
      const difference = differs(
        "imports",
        "generated imports resolve",
        observed?.[index],
        expected[index],
        `${entry.role}: ${entry.importer} → ${entry.target}`,
      );

      if (difference) {
        return difference;
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: "a table import that keeps its .js name",
      law: "generated imports resolve",
      history: { constructed: "a parent page with a .well-known child and its ordinary sibling" },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value, index) =>
                  plan.imports[index].table
                    ? { ...value, specifier: `${value.specifier!}.js` }
                    : value,
                ),
              }
            : o,
        ),
    },
    {
      name: "a route copy's import that loses its .js name",
      law: "generated imports resolve",
      history: { constructed: "a parent page with a .well-known child and its ordinary sibling" },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value, index) =>
                  plan.imports[index].importer.endsWith("route.generated.ts")
                    ? { ...value, specifier: value.specifier!.replace(/\.js$/, "") }
                    : value,
                ),
              }
            : o,
        ),
    },
    {
      name: "a table import that drops the first .js in its path, not its own",
      law: "generated imports resolve",
      history: { constructed: "a lib.ts page below a chart.js page, beside a .well-known sibling" },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value, index) =>
                  plan.imports[index].table
                    ? { ...value, specifier: `${value.specifier!}.js`.replace(".js", "") }
                    : value,
                ),
              }
            : o,
        ),
    },
    {
      name: "an import that renames the first .ts in its path, not its own",
      law: "generated imports resolve",
      history: { constructed: "a lib.ts page below a chart.js page, beside a .well-known sibling" },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value, index) =>
                  plan.imports[index].table
                    ? value
                    : {
                        ...value,
                        specifier: value.specifier!.replace(/\.js$/, ".ts").replace(".ts", ".js"),
                      },
                ),
              }
            : o,
        ),
    },
    {
      name: "the .well-known child spelled as a bare name, which TypeScript doesn't resolve",
      law: "generated imports resolve",
      history: { constructed: "a parent page with a .well-known child and its ordinary sibling" },
      corrupt: (trace, plan) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value, index) =>
                  plan.imports[index].importer.endsWith("children.generated.ts") &&
                  plan.imports[index].target.includes("/.well-known/")
                    ? { ...value, specifier: value.specifier!.slice(2), resolved: null }
                    : value,
                ),
              }
            : o,
        ),
    },
    {
      name: "the .well-known child resolved to its ordinary sibling",
      law: "generated imports resolve",
      history: { constructed: "a parent page with a .well-known child and its ordinary sibling" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value) => ({
                  ...value,
                  resolved: value.resolved?.replace("/.well-known/", "/well-known/") ?? null,
                })),
              }
            : o,
        ),
    },
    {
      name: "a leading ./ before ../",
      law: "generated imports resolve",
      history: { constructed: "a parent page with a .well-known child and its ordinary sibling" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value) => ({
                  ...value,
                  specifier: value.specifier!.replace(/^\.\.\//, "./../"),
                })),
              }
            : o,
        ),
    },
    {
      name: "a .ts specifier",
      law: "generated imports resolve",
      history: { constructed: "children named ...x and ..sibling below a page" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value) => ({
                  ...value,
                  specifier: value.specifier!.replace(/\.js$/, ".ts"),
                })),
              }
            : o,
        ),
    },
    {
      name: "backslash separators",
      law: "generated imports resolve",
      history: {
        constructed: "a dot-prefixed child reached through transparent and pathless directories",
      },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "imports"
            ? {
                ...o,
                value: (o.value as Resolution[]).map((value) => ({
                  ...value,
                  specifier: value.specifier!.replaceAll("/", "\\"),
                })),
              }
            : o,
        ),
    },
  ],
});
