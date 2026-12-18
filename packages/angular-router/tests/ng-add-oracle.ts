/**
 * The setup oracles' shared parts, with no tests of their own: the seed workspace Angular's own
 * schematics make, the history grammar, the model of what `ng add @loozo/angular-router` owes and
 * the driver that runs the source rule through Angular's rule runner. `ng-add.oracle.test.ts`
 * states the three laws over them.
 *
 * Model terms. A *cause* is one reason the README's Setup section gives for a refusal, with the
 * facts a message has to name (the project, option or path) and whether it carries the retry
 * command. Setup reserves both *planned files* even when their contents already match.
 * These are the workspace's `.prettierignore` and, when the build names no generation tsconfig,
 * the default generation tsconfig (decision by Theophilos
 * Matzavinos (GitHub theo-matzavinos), 16 December 2026). The *effects* are the files a completed
 * setup leaves; the *instructions* are the facts its printed next steps must hold. Production's
 * `Layout` and `Selection` are its own; the model rebuilds the coordinates it needs from the
 * workspace's text.
 */
import { Tree, type Rule, type SchematicContext } from "@angular-devkit/schematics";
import { SchematicTestRunner, UnitTestTree } from "@angular-devkit/schematics/testing";
import fc from "fast-check";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { lastValueFrom } from "rxjs";
import ts from "typescript";
import ngAdd from "../schematics/ng-add/index.js";

export type ProjectName = "app" | "shop";
type TargetKey = "architect" | "targets";

/**
 * Where a generation directory points, built from a named location and a spelling of it.
 *
 * - `free`: a directory nothing else claims (`<root>/artifacts/router`, `<sourceRoot>/site` for
 *   the scan).
 * - `ignore`, `routes`: the planned `.prettierignore` and default generation tsconfig, which sits
 *   beside the app tsconfig.
 * - `project routes`, `workspace routes`: the default generation tsconfig's file name at the
 *   project root and at the workspace root, which is the planned file only when the app tsconfig
 *   sits there.
 * - `nested ignore`: the ignore file's name below another directory (`<root>/generated/`).
 * - `local ignore`: the ignore file's name in the generation tsconfig's directory, which is the
 *   planned file only when that directory is the workspace root.
 * - `generation`: the generation tsconfig the build uses, its own file when it names one.
 * - `existing`: a file the workspace already has (`<root>/notes.md`).
 * - `scan`, `source`, `dist`: the scan root, the source root and Angular's default output.
 * - `outside`: a directory outside the source root (`<root>/features`).
 * - `app`: a directory under the app directory (`<sourceRoot>/app/.internal`).
 * - `escape`, `parent`, `backslash`, `absolute`, `drive`: spellings ng add can't compare.
 */
export type Target =
  | "default"
  | "free"
  | "ignore"
  | "routes"
  | "project routes"
  | "workspace routes"
  | "nested ignore"
  | "local ignore"
  | "generation"
  | "existing"
  | "scan"
  | "source"
  | "dist"
  | "outside"
  | "app"
  | "escape"
  | "parent"
  | "backslash"
  | "absolute"
  | "drive";

/** How the path names its location: as is, below it, as an alias, by case, or as a sibling. */
export type Relation =
  | "equal"
  | "child"
  | "dotted"
  | "traversal"
  | "trailing"
  | "upper"
  | "upper child"
  | "suffix";

/** One labelled refusal from the README's Setup section, applied over the variations. */
export const faults = [
  "none",
  "missing project",
  "no projects",
  "null project",
  "library",
  "no build target",
  "no serve target",
  "launch",
  "other builder",
  "other serve builder",
  "mixed keys",
  "serve other project",
  "serve list",
  "serve missing configuration",
  "serve checking configuration",
  "serve no reference",
  "serve null reference",
  "serve missing default",
  "serve base other project",
  "serve without default or base",
  "serve default without configurations",
  "build missing default",
  "null build default",
  "default without configurations",
  "ci default",
  "default list",
  "checking default",
  "ci without check",
  "base check",
  "configuration tsConfig",
  "configuration tsconfig",
  "configuration scanDirectories",
  "configuration outDirectory",
  "configuration autoDefineRoutes",
  "configuration server",
  "configuration ssr",
  "configuration outputMode",
  "auto true",
  "translate yes",
  "no tsConfig",
  "no build options",
  "tsConfig on a drive",
  "blank out",
  "out not a string",
  "scan list",
  "scan string",
  "blank scan",
  "missing tsconfig",
  "blank tsconfig",
  "tsconfig not a string",
  "no app tsconfig",
  "no include",
  "malformed app tsconfig",
  "app tsconfig under source",
  "app tsconfig under cased source",
  "shared app tsconfig",
  "shared app tsconfig in configuration",
  "shared cased app tsconfig",
  "unplaceable other tsConfig",
  "routes differs",
  "routes directory",
  "ignore directory",
] as const;

export type Fault = (typeof faults)[number];

export interface SetupHistory {
  readonly project: ProjectName;
  readonly key: TargetKey;
  readonly defaultConfiguration: "production" | "none" | "demo";
  /** `kept`: a `ci` configuration with check: true and another option, which setup keeps. */
  readonly ci: "absent" | "kept";
  /** Another check configuration, `test`, which setup leaves alone. */
  readonly extraCheck: boolean;
  readonly checkFalse: boolean;
  /**
   * `base`: serve's base options name the build, and development inherits it. `plain`: every
   * reference names the build without a configuration, so the build's default applies.
   */
  readonly serve: "configurations" | "base" | "plain";
  /**
   * `absent`: the build has no configurations and no default, and serve names the plain build.
   * Applies only without a labelled refusal, which may need a configuration.
   */
  readonly configurations: "present" | "absent";
  /**
   * Absent defaults to <root>/src, custom names <root>/source. Only for a refusal without a
   * labelled fault, a yet uncreated source root may name the default config setup would create.
   */
  readonly sourceRoot: "set" | "absent" | "custom" | "planned tsconfig";
  /** `bare`: the other application's build has no base options. */
  readonly otherBuild: "full" | "bare";
  /** `identical`: the default generation tsconfig exists with what setup would write. */
  readonly tsconfig: "default" | "custom" | "identical";
  /** `config`: the app tsconfig sits in `<root>/config/`, and so does the default beside it. */
  readonly appTsconfig: "root" | "config";
  readonly explicit: boolean;
  /** `present`: the app tsconfig already includes the generated files. */
  readonly include: "missing" | "present";
  readonly ignore: "absent" | "empty" | "unterminated" | "listed" | "indented" | "tabbed";
  /** `nested`: Angular's output below the generation output directory. */
  readonly outputPath:
    | "absent"
    | "free"
    | "overlap"
    | "nested"
    | "source"
    | "escape"
    | "drive"
    | "object";
  readonly out: Target;
  readonly outRelation: Relation;
  readonly scan: Target;
  readonly scanRelation: Relation;
  /**
   * How the scan option spells its directory, which generation reads from the generation
   * tsconfig's directory: `workspace` climbs to the workspace root first, so the spelling reads the
   * same from either place; `generation` is the shortest spelling from that directory.
   */
  readonly scanFrom: "workspace" | "generation";
  readonly fault: Fault;
}

/** The input workspace, by path without a leading slash, and the ng add request. */
export interface SetupPlan {
  /** The `--project` value. */
  readonly name: string;
  /** The application the history varies, which `name` selects except for a missing project. */
  readonly project: ProjectName;
  readonly other: ProjectName;
  readonly fault: Fault;
  readonly files: Readonly<Record<string, string>>;
  /** The history the plan came from, for reach. */
  readonly history: SetupHistory;
}

// ---------------------------------------------------------------------------------------------
// The seed: Angular 22.3's workspace and application schematics, a root app and a nested SSR app.

const require = createRequire(import.meta.url);
const runner = new SchematicTestRunner(
  "@schematics/angular",
  join(dirname(require.resolve("@schematics/angular/package.json")), "collection.json"),
);

async function makeSeed(): Promise<Readonly<Record<string, string>>> {
  let tree = await runner.runExternalSchematic("@schematics/angular", "workspace", {
    name: "workspace",
    version: "22.3.0",
    newProjectRoot: "projects",
  });

  tree = await runner.runExternalSchematic(
    "@schematics/angular",
    "application",
    { name: "app", projectRoot: "", skipTests: true },
    tree,
  );
  tree = await runner.runExternalSchematic(
    "@schematics/angular",
    "application",
    { name: "shop", skipTests: true, ssr: true },
    tree,
  );

  const files: Record<string, string> = {};

  // The favicons are binary and no rule reads them.
  for (const path of tree.files.filter((file) => !file.endsWith(".ico"))) {
    files[path.slice(1)] = tree.readText(path);
  }

  return files;
}

const seed = await makeSeed();

/** Fixture coordinates: where Angular's schematics put each application. */
export const coordinates: Readonly<
  Record<ProjectName, { readonly root: string; readonly sourceRoot: string }>
> = {
  app: { root: "", sourceRoot: "src" },
  shop: { root: "projects/shop", sourceRoot: "projects/shop/src" },
};

// ---------------------------------------------------------------------------------------------
// Paths, as the README states them: workspace-relative, forward slashes, compared by component.

/** The components of a workspace-relative path, or undefined when it leaves the workspace. */
export function components(path: string): string[] | undefined {
  const parts: string[] = [];

  for (const part of path.split("/")) {
    if (part === "" || part === ".") {
      continue;
    }

    if (part === "..") {
      if (parts.length === 0) {
        return undefined;
      }

      parts.pop();
    } else {
      parts.push(part);
    }
  }

  return parts;
}

export function under(root: string, path: string): string {
  return root === "" ? path : `${root}/${path}`;
}

/** Whether `child` is `parent` or inside it, by whole components. */
export function within(parent: string, child: string, ignoreCase: boolean): boolean {
  const fold = (path: string) => (ignoreCase ? path.toLowerCase() : path);
  const a = components(fold(parent));
  const b = components(fold(child));

  return (
    a !== undefined &&
    b !== undefined &&
    a.length <= b.length &&
    a.every((part, index) => part === b[index])
  );
}

/** The relative spelling from directory `from` to `to`; "" when they're one directory. */
export function relative(from: string, to: string): string {
  const a = components(from) ?? [];
  const b = components(to) ?? [];
  let common = 0;

  while (common < a.length && common < b.length && a[common] === b[common]) {
    common += 1;
  }

  return [...a.slice(common).map(() => ".."), ...b.slice(common)].join("/");
}

/** A TypeScript include glob for the directory at `path`, relative to the config. */
export function globOf(path: string): string {
  return path === "" ? "**/*.ts" : `${path}/**/*.ts`;
}

function directoryOf(path: string): string {
  const index = path.lastIndexOf("/");

  return index === -1 ? "" : path.slice(0, index);
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

// ---------------------------------------------------------------------------------------------
// The grammar: every leaf is a primitive, so each history maps back through the arbitrary.

const targets = [
  "default",
  "free",
  "ignore",
  "routes",
  "project routes",
  "workspace routes",
  "nested ignore",
  "local ignore",
  "generation",
  "existing",
  "scan",
  "source",
  "dist",
  "outside",
  "app",
  "escape",
  "parent",
  "backslash",
  "absolute",
  "drive",
] as const satisfies readonly Target[];
const relations = [
  "equal",
  "child",
  "dotted",
  "traversal",
  "trailing",
  "upper",
  "upper child",
  "suffix",
] as const satisfies readonly Relation[];

const sourceRoots = ["set", "absent", "custom"] as const;

function variations(
  fault: fc.Arbitrary<Fault>,
  roots: readonly SetupHistory["sourceRoot"][] = sourceRoots,
): fc.Arbitrary<SetupHistory> {
  return fc.record({
    project: fc.constantFrom<ProjectName>("app", "shop"),
    key: fc.constantFrom<TargetKey>("architect", "targets"),
    defaultConfiguration: fc.constantFrom("production" as const, "none" as const, "demo" as const),
    ci: fc.constantFrom("absent" as const, "kept" as const),
    extraCheck: fc.boolean(),
    checkFalse: fc.boolean(),
    serve: fc.constantFrom("configurations" as const, "base" as const, "plain" as const),
    configurations: fc.constantFrom("present" as const, "absent" as const),
    sourceRoot: fc.constantFrom(...roots),
    otherBuild: fc.constantFrom("full" as const, "bare" as const),
    tsconfig: fc.constantFrom("default" as const, "custom" as const, "identical" as const),
    appTsconfig: fc.constantFrom("root" as const, "config" as const),
    explicit: fc.boolean(),
    include: fc.constantFrom("missing" as const, "present" as const),
    ignore: fc.constantFrom(
      "absent" as const,
      "empty" as const,
      "unterminated" as const,
      "listed" as const,
      "indented" as const,
      "tabbed" as const,
    ),
    outputPath: fc.oneof(
      { weight: 6, arbitrary: fc.constantFrom("absent" as const, "free" as const) },
      {
        weight: 1,
        arbitrary: fc.constantFrom(
          "overlap" as const,
          "nested" as const,
          "source" as const,
          "escape" as const,
          "drive" as const,
          "object" as const,
        ),
      },
    ),
    out: fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom<Target>("default", "free") },
      { weight: 3, arbitrary: fc.constantFrom<Target>(...targets) },
    ),
    outRelation: fc.constantFrom<Relation>(...relations),
    scan: fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom<Target>("default", "free") },
      { weight: 2, arbitrary: fc.constantFrom<Target>(...targets) },
    ),
    scanRelation: fc.constantFrom<Relation>(...relations),
    scanFrom: fc.constantFrom("workspace" as const, "generation" as const),
    fault,
  });
}

/** Every history: about half carry a labelled refusal. */
export const anyHistory = variations(
  fc.oneof(
    { weight: 1, arbitrary: fc.constant<Fault>("none") },
    { weight: 1, arbitrary: fc.constantFrom<Fault>(...faults) },
  ),
  [...sourceRoots, "planned tsconfig"],
);

/**
 * Histories for the laws about completed setups: mostly without a labelled refusal, sometimes
 * with one that holds only in context (a shared app tsconfig, the default generation tsconfig),
 * so its neighbour that setup accepts is drawn too.
 */
export const setupHistory = variations(
  fc.oneof(
    { weight: 6, arbitrary: fc.constant<Fault>("none") },
    {
      weight: 1,
      arbitrary: fc.constantFrom<Fault>(
        "shared app tsconfig",
        "shared app tsconfig in configuration",
        "shared cased app tsconfig",
        "unplaceable other tsConfig",
        "routes differs",
        "routes directory",
      ),
    },
  ),
);

/** The seed's own shape, which constructed histories start from. */
export const plain: SetupHistory = {
  project: "app",
  key: "architect",
  defaultConfiguration: "production",
  ci: "absent",
  extraCheck: false,
  checkFalse: false,
  serve: "configurations",
  configurations: "present",
  sourceRoot: "set",
  otherBuild: "full",
  tsconfig: "default",
  appTsconfig: "root",
  explicit: false,
  include: "missing",
  ignore: "absent",
  outputPath: "absent",
  out: "default",
  outRelation: "equal",
  scan: "default",
  scanRelation: "equal",
  scanFrom: "workspace",
  fault: "none",
};

// ---------------------------------------------------------------------------------------------
// The resolver: the history's workspace, as files.

type Json = Record<string, unknown>;

function spell(path: string, relation: Relation): string {
  switch (relation) {
    case "equal":
      return path;
    case "child":
      return `${path}/new`;
    case "dotted":
      return `./${path}/`;
    case "traversal":
      return `tmp/../${path}`;
    case "trailing":
      return `${path}/`;
    case "upper":
      return path.toUpperCase();
    case "upper child":
      return `${path.toUpperCase()}/new`;
    case "suffix":
      return `${path}-old`;
  }
}

/** Where a history's application keeps what the targets name. */
interface Places {
  readonly project: ProjectName;
  readonly sourceRoot: string;
  readonly scanRoot: string;
  /** The generation tsconfig the build uses. */
  readonly generation: string;
  /** The default generation tsconfig's place, beside the app tsconfig. */
  readonly routes: string;
}

/** The workspace path a target names for a project, before its spelling. */
function located(target: Target, places: Places): string {
  const { project, sourceRoot, scanRoot, generation, routes } = places;
  const { root } = coordinates[project];

  switch (target) {
    case "default":
    case "free":
      return under(root, "artifacts/router");
    case "ignore":
      return ".prettierignore";
    case "routes":
      return routes;
    case "project routes":
      return under(root, "tsconfig.routes.json");
    case "workspace routes":
      return "tsconfig.routes.json";
    case "nested ignore":
      return under(root, "generated/.prettierignore");
    case "local ignore":
      return under(directoryOf(generation), ".prettierignore");
    case "generation":
      return generation;
    case "existing":
      return under(root, "notes.md");
    case "scan":
      return scanRoot;
    case "source":
      return sourceRoot;
    case "dist":
      return `dist/${project}`;
    case "outside":
      return under(root, "features");
    case "app":
      return `${sourceRoot}/app/.internal`;
    case "escape":
      // Out of the workspace from the root, the nested root and config/ alike.
      return `../../../workspace/${sourceRoot}/routes`;
    case "parent":
      return "..";
    case "backslash":
      return under(root, "artifacts\\router").replaceAll("/", "\\");
    case "absolute":
      return `/${under(root, "artifacts/router")}`;
    case "drive":
      return `C:/${under(root, "artifacts/router")}`;
  }
}

/** Spellings ng add can't compare, which a relation would make another kind of path. */
const incomparable: readonly Target[] = ["escape", "parent", "backslash", "absolute", "drive"];

/** Targets whose spelling the relation can change without making it another kind of path. */
function spelled(target: Target, places: Places, relation: Relation, from = "") {
  const path = located(target, places);

  return incomparable.includes(target) ? path : spell(relative(from, path) || ".", relation);
}

/**
 * The app tsconfig moved one directory down, into `config/`: its own relative paths, the
 * `extends` and the include and exclude globs, gain one `../`.
 */
function moved(text: string): string {
  return text.replace(/"extends": "(?:\.\/)?/, '"extends": "../').replaceAll('"src/', '"../src/');
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function targetsOf(project: Json, key: TargetKey): Json {
  return project[key] as Json;
}

export function resolve(history: SetupHistory): SetupPlan {
  const files: Record<string, string> = { ...seed };
  const workspace = JSON.parse(files["angular.json"] as string) as {
    projects: Record<ProjectName, Json>;
  };
  const { project: name, key } = history;
  const other: ProjectName = name === "app" ? "shop" : "app";
  const { root } = coordinates[name];
  const appTsconfig = under(
    root,
    history.appTsconfig === "config" ? "config/tsconfig.app.json" : "tsconfig.app.json",
  );
  const routes = under(directoryOf(appTsconfig), "tsconfig.routes.json");
  let sourceRoot = coordinates[name].sourceRoot;

  if (history.sourceRoot === "custom") {
    sourceRoot = under(root, "source");
  } else if (
    history.sourceRoot === "planned tsconfig" &&
    history.tsconfig === "default" &&
    history.fault === "none"
  ) {
    sourceRoot = routes;
  }

  for (const each of Object.values(workspace.projects)) {
    if (key === "targets") {
      each["targets"] = each["architect"];
      delete each["architect"];
    }
  }

  const project = workspace.projects[name];
  const build = targetsOf(project, key)["build"] as Json;
  const serve = targetsOf(project, key)["serve"] as Json;
  const options = build["options"] as Json;
  const configurations = build["configurations"] as Record<string, Json>;
  const serving = serve["configurations"] as Record<string, Json>;
  const development = serving["development"] as Json;

  if (history.appTsconfig === "config") {
    const seeded = under(root, "tsconfig.app.json");

    files[appTsconfig] = moved(files[seeded] as string);
    delete files[seeded];
    options["tsConfig"] = appTsconfig;
    files["tsconfig.json"] = (files["tsconfig.json"] as string).replace(
      `"./${seeded}"`,
      `"./${appTsconfig}"`,
    );
  }

  if (history.sourceRoot === "absent") {
    delete project["sourceRoot"];
  } else {
    project["sourceRoot"] = sourceRoot;
  }

  if (history.otherBuild === "bare") {
    delete (targetsOf(workspace.projects[other], key)["build"] as Json)["options"];
  }

  if (history.defaultConfiguration === "none") {
    delete build["defaultConfiguration"];
  } else if (history.defaultConfiguration === "demo") {
    configurations["demo"] = { fileReplacements: [] };
    build["defaultConfiguration"] = "demo";
  }

  if (history.ci === "kept") {
    configurations["ci"] = { check: true, sourceMap: false };
  }

  if (history.extraCheck) {
    configurations["test"] = { check: true };
  }

  if (history.checkFalse) {
    options["check"] = false;
  }

  if (history.serve === "base") {
    serve["options"] = { buildTarget: `${name}:build:development` };
    delete development["buildTarget"];
  } else if (history.serve === "plain") {
    plainReferences(serve, name);
  }

  if (history.tsconfig === "custom") {
    files["config/tsconfig.generation.json"] = json({ extends: `../${appTsconfig}` });
    options["tsconfig"] = "config/tsconfig.generation.json";
  } else if (history.tsconfig === "identical") {
    files[routes] = json({
      extends: "./tsconfig.app.json",
      files: [],
      include: [globOf(relative(directoryOf(routes), sourceRoot))],
    });
  }

  if (history.explicit) {
    options["autoDefineRoutes"] = false;
  }

  const generation = history.tsconfig === "custom" ? "config/tsconfig.generation.json" : routes;
  // The generation tsconfig's directory, which the scan directory is read from.
  const tsconfigDirectory = directoryOf(generation);
  const places = { project: name, sourceRoot, scanRoot: "", generation, routes };

  if (history.out === "existing" || history.scan === "existing") {
    files[under(root, "notes.md")] = "keep\n";
  }

  const defaultScan = `${sourceRoot}/routes`;
  let scanRoot = defaultScan;

  if (history.scan !== "default") {
    const scanPlaces = { ...places, scanRoot: defaultScan };

    // The workspace-relative targets outside the workspace stay outside from the generation
    // tsconfig's directory, however deep it is.
    const up = (components(tsconfigDirectory) ?? []).map(() => "../").join("");
    const outside = history.scan === "escape" || history.scan === "parent" ? up : "";

    if (history.scanFrom === "generation") {
      // The shortest spelling from the generation tsconfig's directory.
      const path =
        history.scan === "free" ? `${sourceRoot}/site` : located(history.scan, scanPlaces);
      const spelling = incomparable.includes(history.scan)
        ? `${outside}${path}`
        : spell(relative(tsconfigDirectory, path) || ".", history.scanRelation);

      options["scanDirectories"] = [spelling];
      scanRoot = incomparable.includes(history.scan) ? path : `${tsconfigDirectory}/${spelling}`;
    } else {
      scanRoot =
        history.scan === "free"
          ? spell(`${sourceRoot}/site`, history.scanRelation)
          : spelled(history.scan, scanPlaces, history.scanRelation);

      // Spelled from the generation tsconfig's directory, as the option is, keeping the spelling.
      options["scanDirectories"] = [
        incomparable.includes(history.scan) ? `${outside}${scanRoot}` : `${up}${scanRoot}`,
      ];
    }
  }

  if (history.out !== "default") {
    options["outDirectory"] = spelled(history.out, { ...places, scanRoot }, history.outRelation);
  }

  const out = (options["outDirectory"] as string | undefined) ?? under(root, "generated");

  switch (history.outputPath) {
    case "absent":
      break;
    case "free":
      options["outputPath"] = `build/${name}`;
      break;
    case "overlap":
      configurations["production"] = { ...configurations["production"], outputPath: out };
      break;
    case "nested":
      options["outputPath"] = { base: `${out}/site` };
      break;
    case "source":
      options["outputPath"] = { base: sourceRoot };
      break;
    case "escape":
      options["outputPath"] = `../workspace/${sourceRoot}/routes`;
      break;
    case "drive":
      configurations["production"] = {
        ...configurations["production"],
        outputPath: { base: "C:/out" },
      };
      break;
    case "object":
      options["outputPath"] = { browser: "" };
      break;
  }

  if (history.include === "present") {
    const glob = globOf(relative(directoryOf(appTsconfig), out));
    const text = files[appTsconfig] as string;

    files[appTsconfig] = text.replace('"include": [', `"include": [\n    ${JSON.stringify(glob)},`);
  }

  switch (history.ignore) {
    case "absent":
      break;
    case "empty":
      files[".prettierignore"] = "";
      break;
    case "unterminated":
      files[".prettierignore"] = "dist\ncoverage";
      break;
    case "listed":
      files[".prettierignore"] = "build\r\n**/*.generated.ts   \r\n!*.ts";
      break;
    case "indented":
      files[".prettierignore"] = "  **/*.generated.ts\n";
      break;
    case "tabbed":
      files[".prettierignore"] = "**/*.generated.ts\t\n";
      break;
  }

  const requested = applyFault(history.fault, {
    files,
    workspace: workspace as unknown as Json,
    name,
    other,
    key,
    project,
    build,
    serve,
    options,
    configurations,
    development,
    appTsconfig,
    routes,
    sourceRoot,
  });

  if (history.configurations === "absent" && history.fault === "none") {
    delete build["configurations"];
    delete build["defaultConfiguration"];
    plainReferences(serve, name);
  }

  files["angular.json"] = json(workspace);

  return { name: requested, project: name, other, fault: history.fault, files, history };
}

/** Points every serve reference that names a build at the plain build, with no configuration. */
function plainReferences(serve: Json, name: ProjectName): void {
  const options = serve["options"] as Json | undefined;

  for (const each of [options, ...Object.values(serve["configurations"] as Record<string, Json>)]) {
    if (each !== undefined && Object.hasOwn(each, "buildTarget")) {
      each["buildTarget"] = `${name}:build`;
    }
  }
}

interface Scene {
  readonly files: Record<string, string>;
  readonly workspace: Json;
  readonly name: ProjectName;
  readonly other: ProjectName;
  readonly key: TargetKey;
  readonly project: Json;
  readonly build: Json;
  readonly serve: Json;
  readonly options: Json;
  readonly configurations: Record<string, Json>;
  readonly development: Json;
  readonly appTsconfig: string;
  readonly routes: string;
  readonly sourceRoot: string;
}

/** Applies a labelled refusal over the variations; returns the `--project` value. */
function applyFault(fault: Fault, scene: Scene): string {
  const { files, name, other, key, project, build, serve, options, configurations } = scene;
  const otherProject = (scene.workspace["projects"] as Record<ProjectName, Json>)[other];
  const otherBuild = targetsOf(otherProject, key)["build"] as Json;
  const reference = (value: unknown) => {
    // The reference the development run reads: its own, or the base one it inherits.
    if (Object.hasOwn(scene.development, "buildTarget")) {
      scene.development["buildTarget"] = value;
    } else {
      (serve["options"] as Json)["buildTarget"] = value;
    }
  };

  switch (fault) {
    case "none":
      break;
    case "missing project":
      return "missing";
    case "no projects":
      delete scene.workspace["projects"];
      break;
    case "null project":
      (scene.workspace["projects"] as Record<ProjectName, Json | null>)[name] = null;
      break;
    case "library":
      project["projectType"] = "library";
      break;
    case "no build target":
      delete targetsOf(project, key)["build"];
      break;
    case "no serve target":
      delete targetsOf(project, key)["serve"];
      break;
    case "launch":
      build["builder"] = "@loozo/angular-launch:application";
      serve["builder"] = "@loozo/angular-launch:serve";
      break;
    case "other builder":
      build["builder"] = "@angular-devkit/build-angular:application";
      break;
    case "other serve builder":
      serve["builder"] = "@custom/serve:dev";
      break;
    case "mixed keys": {
      const other = key === "architect" ? "targets" : "architect";

      otherProject[other] = otherProject[key];
      delete otherProject[key];
      break;
    }
    case "serve other project":
      reference(`${other}:build:development`);
      break;
    case "serve list":
      reference(`${name}:build:development,production`);
      break;
    case "serve missing configuration":
      reference(`${name}:build:absent`);
      break;
    case "serve checking configuration":
      configurations["verify"] = { check: true };
      reference(`${name}:build:verify`);
      break;
    case "serve no reference":
      delete scene.development["buildTarget"];
      delete serve["options"];
      break;
    case "serve null reference":
      serve["options"] = { buildTarget: `${name}:build:development` };
      scene.development["buildTarget"] = null;
      break;
    case "serve missing default":
      serve["defaultConfiguration"] = "nothing";
      break;
    case "serve base other project":
      // The configurations keep their own references; the base still names another build.
      serve["options"] = { buildTarget: `${other}:build` };
      scene.development["buildTarget"] ??= `${name}:build:development`;
      break;
    case "serve without default or base":
      // Every configuration names the build, but the default run, the base alone, has none.
      scene.development["buildTarget"] ??= `${name}:build:development`;
      delete serve["defaultConfiguration"];
      delete serve["options"];
      break;
    case "serve default without configurations":
      serve["options"] = { buildTarget: `${name}:build:development` };
      delete serve["configurations"];
      break;
    case "default without configurations":
      build["defaultConfiguration"] = "production";
      delete build["configurations"];
      plainReferences(serve, name);
      break;
    case "null build default":
      build["defaultConfiguration"] = null;
      break;
    case "build missing default":
      build["defaultConfiguration"] = "nothing";
      break;
    case "ci default":
      configurations["ci"] = { check: true };
      build["defaultConfiguration"] = "ci";
      break;
    case "default list":
      // Even a configuration named that way: Angular reads the name as a list.
      configurations["development,production"] = {};
      build["defaultConfiguration"] = "development,production";
      break;
    case "checking default":
      configurations["verify"] = { check: true };
      build["defaultConfiguration"] = "verify";
      break;
    case "ci without check":
      configurations["ci"] = { optimization: true };
      break;
    case "base check":
      options["check"] = true;
      break;
    case "configuration tsConfig":
    case "configuration tsconfig":
    case "configuration scanDirectories":
    case "configuration outDirectory":
    case "configuration autoDefineRoutes":
    case "configuration server":
    case "configuration ssr":
    case "configuration outputMode": {
      const option = fault.slice("configuration ".length);

      configurations["production"] = {
        ...configurations["production"],
        [option]: overrides[option],
      };
      break;
    }
    case "auto true":
      options["autoDefineRoutes"] = true;
      break;
    case "translate yes":
      configurations["production"] = { ...configurations["production"], translateSegments: "yes" };
      break;
    case "no tsConfig":
      delete options["tsConfig"];
      break;
    case "no build options":
      delete build["options"];
      break;
    case "tsConfig on a drive":
      options["tsConfig"] = `C:/${scene.appTsconfig}`;
      break;
    case "blank out":
      options["outDirectory"] = " ";
      break;
    case "out not a string":
      options["outDirectory"] = 7;
      break;
    case "blank scan":
      options["scanDirectories"] = [""];
      break;
    case "tsconfig not a string":
      options["tsconfig"] = 7;
      break;
    case "scan list":
      options["scanDirectories"] = ["src/a", "src/b"];
      break;
    case "scan string":
      options["scanDirectories"] = "src/routes";
      break;
    case "missing tsconfig":
      options["tsconfig"] = "missing-config.json";
      break;
    case "blank tsconfig":
      options["tsconfig"] = " ";
      break;
    case "no app tsconfig":
      delete files[scene.appTsconfig];
      break;
    case "no include":
      files[scene.appTsconfig] = '{ "extends": "./tsconfig.json" }\n';
      break;
    case "malformed app tsconfig":
      files[scene.appTsconfig] = '{ "include": [ }';
      break;
    case "app tsconfig under source":
    case "app tsconfig under cased source": {
      const source =
        fault === "app tsconfig under source" ? scene.sourceRoot : scene.sourceRoot.toUpperCase();
      const path = `${source}/tsconfig.app.json`;

      files[path] = files[scene.appTsconfig] as string;
      options["tsConfig"] = path;
      break;
    }
    case "shared app tsconfig":
      otherBuild["options"] = { ...(otherBuild["options"] as Json), tsConfig: scene.appTsconfig };
      break;
    case "shared app tsconfig in configuration":
      (otherBuild["configurations"] as Record<string, Json>)["development"] = {
        ...(otherBuild["configurations"] as Record<string, Json>)["development"],
        tsConfig: scene.appTsconfig,
      };
      break;
    case "shared cased app tsconfig":
      otherBuild["options"] = {
        ...(otherBuild["options"] as Json),
        tsConfig: scene.appTsconfig.replace("tsconfig", "TsConfig"),
      };
      break;
    case "unplaceable other tsConfig":
      (otherBuild["configurations"] as Record<string, Json>)["development"] = {
        ...(otherBuild["configurations"] as Record<string, Json>)["development"],
        tsConfig: `../workspace/${scene.appTsconfig}`,
      };
      break;
    case "routes differs":
      files[scene.routes] = '{ "extends": "./tsconfig.app.json" }\n';
      break;
    case "routes directory":
      delete files[scene.routes];
      files[`${scene.routes}/keep`] = "";
      break;
    case "ignore directory":
      delete files[".prettierignore"];
      files[".prettierignore/keep"] = "";
      break;
  }

  return name;
}

const overrides: Readonly<Record<string, unknown>> = {
  tsConfig: "tsconfig.prod.json",
  tsconfig: "tsconfig.prod.json",
  scanDirectories: ["src/pages"],
  outDirectory: "elsewhere",
  autoDefineRoutes: false,
  server: "src/http.ts",
  ssr: { entry: "src/server.ts" },
  outputMode: "static",
};

// ---------------------------------------------------------------------------------------------
// The model.

/** One reason the README gives to refuse, and what its message must name. */
export interface Cause {
  readonly reason: string;
  /** Text the message holds: the project, option or rule. */
  readonly facts: readonly string[];
  /**
   * Paths the message names as whole words, each by one of its spellings, so a path that merely
   * starts with another's name doesn't stand in for it: the planned file and the directory on it.
   */
  readonly paths: readonly (readonly string[])[];
  /** Whether the message ends with the retry command; Launch's ownership has none. */
  readonly retry: boolean;
}

/** What each run's next steps owe, each judged in its own instruction. */
export interface Instructions {
  readonly project: string;
  /** The scan directory: the page goes at `<scanRoot>/page.ts`, and it's committed. */
  readonly scanRoot: string;
  /** The app directory, `<source root>/app`, which the routes import is relative to. */
  readonly app: string;
  /** The module `routes` is imported from. */
  readonly routesImport: string;
  /** The one CI configuration list, after `ng build <name> --configuration `. */
  readonly ci: string;
  /** autoDefineRoutes is false: the page step adds its declaration, and nothing is seeded. */
  readonly explicit: boolean;
}

export type Expected =
  | { readonly outcome: "refused"; readonly causes: readonly Cause[] }
  | {
      readonly outcome: "accepted";
      /** Every file after setup: JSON files as values, the rest as text. */
      readonly files: Readonly<Record<string, ExpectedFile>>;
      /** The files setup edits or creates. */
      readonly changed: readonly string[];
      readonly instructions: Instructions;
    };

export type ExpectedFile =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "json"; readonly value: unknown; readonly prefix?: string };

const routerBuild = "@loozo/angular-router:application";
const routerServe = "@loozo/angular-router:serve";
const ignoreFile = ".prettierignore";
export const ignoreLine = "**/*.generated.ts";

/** What each labelled refusal names, from the README's Setup list. */
const named: Readonly<Record<Exclude<Fault, "none">, (plan: SetupPlan, at: At) => Cause>> = {
  "missing project": (plan) => notAnApplication(plan),
  "no projects": (plan) => notAnApplication(plan),
  "null project": (plan) => notAnApplication(plan),
  library: (plan) => cause("not an application", [`"${plan.name}"`]),
  "no build target": (plan) => cause("no build target", [`"${plan.name}"`, "build"]),
  "no serve target": (plan) => cause("no serve target", [`"${plan.name}"`, "serve"]),
  launch: (plan) => cause("Launch sets it up", ["@loozo/angular-launch", `"${plan.name}"`], false),
  // The builders ng add supports are the remedy, so the message names them too.
  "other builder": () =>
    cause("unsupported builder", [
      "@angular-devkit/build-angular:application",
      "@angular/build:application",
      routerBuild,
    ]),
  "other serve builder": () =>
    cause("unsupported serve builder", [
      "@custom/serve:dev",
      "@angular/build:dev-server",
      routerServe,
    ]),
  "mixed keys": () => cause("mixed target keys", ['"architect"', '"targets"']),
  "serve other project": (plan) =>
    cause("serve builds another build", [`${plan.other}:build:development`]),
  "serve list": (plan) =>
    cause("serve builds a list", [`${plan.name}:build:development,production`]),
  "serve missing configuration": () => cause("serve builds a missing configuration", ['"absent"']),
  "serve checking configuration": () =>
    cause("serve builds a check configuration", ['"verify"', "check: true"]),
  "serve no reference": () => cause("serve has no build", ['"development"', "no buildTarget"]),
  "serve null reference": () =>
    cause("serve has no build", ['"development"', "buildTarget", "isn't a string"]),
  "serve missing default": () => cause("serve default is missing", ['"nothing"']),
  "serve base other project": (plan) =>
    cause("serve builds another build", [`${plan.other}:build`]),
  "serve without default or base": () => cause("serve has no build", ["no buildTarget"]),
  "serve default without configurations": () =>
    cause("serve default is missing", ['"development"']),
  "default without configurations": () =>
    cause("serve builds a missing configuration", ['"production"']),
  "null build default": () => cause("build default is missing", ["defaultConfiguration", '"null"']),
  "build missing default": () => cause("build default is missing", ['"nothing"']),
  "ci default": () =>
    cause("the check configuration is the default", [
      '"ci"',
      "is the build's defaultConfiguration",
    ]),
  "default list": () => cause("the default is a list", ['"development,production"']),
  "checking default": () => cause("the default checks", ['"verify"', "check: true"]),
  "ci without check": () => cause("ci doesn't check", ['"ci"', "check: true"]),
  "base check": () => cause("the base checks", ["build.options", "check: true"]),
  "configuration tsConfig": () => overridden("tsConfig"),
  "configuration tsconfig": () => overridden("tsconfig"),
  "configuration scanDirectories": () => overridden("scanDirectories"),
  "configuration outDirectory": () => overridden("outDirectory"),
  "configuration autoDefineRoutes": () => overridden("autoDefineRoutes"),
  "configuration server": () => overridden("server"),
  "configuration ssr": () => overridden("ssr"),
  "configuration outputMode": () => overridden("outputMode"),
  "auto true": () => cause("an option the builder rejects", ["autoDefineRoutes"]),
  "translate yes": () =>
    cause("an option the builder rejects", ['"production"', "translateSegments"]),
  "no tsConfig": () => cause("no app tsconfig option", ["build.options", "tsConfig"]),
  "no build options": () => cause("no app tsconfig option", ["build.options", "tsConfig"]),
  "tsConfig on a drive": (_, at) =>
    cause("an app tsconfig ng add can't compare", ["tsConfig", at.appTsconfig, "forward slashes"]),
  "blank out": () => cause("a blank option", ["outDirectory", "non-empty string"]),
  "out not a string": () => cause("a blank option", ["outDirectory", "non-empty string"]),
  "scan list": () => cause("not one scan directory", ["scanDirectories", "exactly one"]),
  "scan string": () => cause("not one scan directory", ["scanDirectories", "exactly one"]),
  "blank scan": () => cause("not one scan directory", ["scanDirectories", "exactly one"]),
  "missing tsconfig": () => cause("a missing generation tsconfig", ["missing-config.json"]),
  "blank tsconfig": () => cause("a missing generation tsconfig", ["tsconfig"]),
  "tsconfig not a string": () => cause("a missing generation tsconfig", ["tsconfig"]),
  "no app tsconfig": (_, at) => cause("a missing app tsconfig", [at.appTsconfig, "tsConfig"]),
  "no include": (_, at) => cause("no include of its own", [at.appTsconfig, '"include"']),
  "malformed app tsconfig": (_, at) => cause("an unreadable app tsconfig", [at.appTsconfig]),
  "app tsconfig under source": (_, at) => underSource(at),
  "app tsconfig under cased source": (_, at) => underSource(at),
  "shared app tsconfig": (plan, at) => shared(plan, at),
  "shared app tsconfig in configuration": (plan, at) => shared(plan, at),
  "shared cased app tsconfig": (plan, at) => shared(plan, at),
  "unplaceable other tsConfig": (plan, at) =>
    cause("another app's tsconfig can't be placed", [
      `"${plan.other}"`,
      `../workspace/${at.appTsconfig}`,
    ]),
  "routes differs": (_, at) => cause("the default generation tsconfig differs", [at.tsconfig]),
  "routes directory": (_, at) => cause("a directory at a planned file", [at.tsconfig]),
  "ignore directory": () => cause("a directory at a planned file", [ignoreFile]),
};

/** The serve refusal each build-default fault adds when serve builds the default. */
const servedDefault: Partial<Record<Fault, Cause>> = {
  "null build default": cause("serve builds a missing configuration", ['"null"']),
  "build missing default": cause("serve builds a missing configuration", ['"nothing"']),
  "ci default": cause("serve builds a check configuration", ['"ci"', "check: true"]),
  "checking default": cause("serve builds a check configuration", ['"verify"', "check: true"]),
};

function cause(reason: string, facts: readonly string[], retry = true): Cause {
  return { reason, facts, paths: [], retry };
}

function notAnApplication(plan: SetupPlan): Cause {
  return cause("not an application", [`"${plan.name}"`]);
}

function overridden(option: string): Cause {
  return cause("a configuration sets a base-only option", ['"production"', option]);
}

function underSource(at: At): Cause {
  return cause("the app tsconfig is under the source root", [at.appTsconfig]);
}

function shared(plan: SetupPlan, at: At): Cause {
  return cause("another app's build uses the app tsconfig", [at.appTsconfig, `"${plan.other}"`]);
}

/** The selected application's coordinates, read from the plan's workspace. */
interface At {
  readonly root: string;
  readonly sourceRoot: string;
  readonly appTsconfig: string;
  /** The generation tsconfig: the option, or the default beside the app tsconfig. */
  readonly tsconfig: string;
  readonly isDefault: boolean;
}

interface Selected {
  readonly workspace: Json;
  readonly key: TargetKey;
  readonly project: Json;
  readonly build: Json;
  readonly options: Json;
  readonly at: At;
}

function select(plan: SetupPlan): Selected {
  const workspace = JSON.parse(plan.files["angular.json"] as string) as Json;
  const project = (workspace["projects"] as Record<string, Json>)[plan.project] as Json;
  const key: TargetKey = Object.hasOwn(project, "targets") ? "targets" : "architect";
  const build = (targetsOf(project, key)["build"] ?? {}) as Json;
  const options = (build["options"] ?? {}) as Json;
  const root = project["root"] as string;
  const sourceRoot = (project["sourceRoot"] as string | undefined) ?? under(root, "src");
  const appTsconfig = (options["tsConfig"] as string | undefined) ?? "";
  const configured = options["tsconfig"];
  const tsconfig =
    typeof configured === "string"
      ? configured
      : under(directoryOf(appTsconfig), "tsconfig.routes.json");

  return {
    workspace,
    key,
    project,
    build,
    options,
    at: { root, sourceRoot, appTsconfig, tsconfig, isDefault: configured === undefined },
  };
}

/** Generation's directories as setup resolves them, when their spelling is one ng add compares. */
interface Directories {
  readonly out: string;
  readonly outValue: string;
  readonly scanRoot: string;
  readonly scanValue: string;
}

/** Whether a path is spelled relative with forward slashes, as the README's path rules need. */
function forwardRelative(value: string): boolean {
  return !value.includes("\\") && !value.startsWith("/") && !/^[A-Za-z]:/.test(value);
}

/** A relative spelling that also stays inside the workspace. */
function comparable(value: string): boolean {
  return forwardRelative(value) && components(value) !== undefined;
}

/**
 * What a refusal of a spelling ng add can't compare names, as the handwritten suite requires:
 * the spelling rule for a backslash, absolute path or drive letter, else the workspace boundary.
 */
function spellingFact(value: string): string {
  return forwardRelative(value) ? "outside the workspace" : "forward slashes";
}

/** A non-blank string, as the README's Setup section needs an option's path to be. */
function isPath(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Generation's directories, each judged only when its option names one: a blank or non-string
 * output directory, or a scan option that isn't one non-blank directory, is its own cause (the
 * labelled refusal), and no path rule reads a directory the option doesn't name.
 */
function directories(selected: Selected): { causes: Cause[]; directories?: Directories } {
  const { options, at } = selected;
  const out: unknown = options["outDirectory"] ?? under(at.root, "generated");
  const scans: unknown = options["scanDirectories"];
  const scan: unknown =
    scans === undefined
      ? relative(directoryOf(at.tsconfig), `${at.sourceRoot}/routes`) || "."
      : Array.isArray(scans) && scans.length === 1
        ? scans[0]
        : undefined;
  const causes: Cause[] = [];

  if (isPath(out) && !comparable(out)) {
    causes.push(
      cause("an outDirectory ng add can't compare", ["outDirectory", out, spellingFact(out)]),
    );
  }

  // The scan directory is spelled from the generation tsconfig's directory.
  if (
    isPath(scan) &&
    (!forwardRelative(scan) || components(`${directoryOf(at.tsconfig)}/${scan}`) === undefined)
  ) {
    causes.push(
      cause("a scan directory ng add can't compare", ["scanDirectories", scan, spellingFact(scan)]),
    );
  }

  if (!isPath(out) || !isPath(scan) || causes.length > 0) {
    return { causes };
  }

  return {
    causes,
    directories: {
      out,
      outValue: out,
      scanRoot: `${directoryOf(at.tsconfig)}/${scan}`,
      scanValue: scan,
    },
  };
}

/**
 * The README's path rules for generation's directories: no file where generation needs a
 * directory (existing files by exact spelling, the planned files whatever their case), the two
 * directories apart, both clear of Angular's emptied output, and the scan directory under the
 * source root that a default generation tsconfig includes.
 */
function directoryCauses(plan: SetupPlan, selected: Selected, found: Directories): Cause[] {
  const { at, build, options } = selected;
  const causes: Cause[] = [];
  const planned = [ignoreFile, ...(at.isDefault ? [at.tsconfig] : [])];
  const pairs = [
    ["outDirectory", found.out, found.outValue],
    ["scanDirectories", found.scanRoot, found.scanValue],
  ] as const;

  for (const [option, directory, spelling] of pairs) {
    for (const file of Object.keys(plan.files)) {
      if (within(file, directory, false)) {
        causes.push(cause("a file where generation needs a directory", [file, option]));
      }
    }

    for (const file of planned) {
      if (within(file, directory, true)) {
        causes.push({
          reason: "a planned file where generation needs a directory",
          facts: [option],
          // The directory as the option spells it or as generation resolves it.
          paths: [[file], [spelling, directory]],
          retry: true,
        });
      }
    }
  }

  if (within(found.out, found.scanRoot, true) || within(found.scanRoot, found.out, true)) {
    causes.push(cause("the generation directories overlap", ["outDirectory", found.outValue]));
  }

  const outputs: [string, unknown][] = [["options", options["outputPath"]]];

  for (const [name, configuration] of Object.entries(
    (build["configurations"] ?? {}) as Record<string, Json>,
  )) {
    if (Object.hasOwn(configuration, "outputPath")) {
      outputs.push([`configuration "${name}"`, configuration["outputPath"]]);
    }
  }

  for (const [where, value] of outputs) {
    const set =
      typeof value === "string"
        ? value
        : typeof value === "object" && value !== null && typeof (value as Json)["base"] === "string"
          ? ((value as Json)["base"] as string)
          : undefined;
    const base = set ?? `dist/${plan.name}`;

    if (!comparable(base)) {
      causes.push(
        cause("an outputPath ng add can't compare", [
          where,
          "outputPath",
          base,
          spellingFact(base),
        ]),
      );
      continue;
    }

    for (const [option, directory] of pairs) {
      if (within(base, directory, true) || within(directory, base, true)) {
        causes.push(cause("Angular empties the output path", [where, base, option]));
      }
    }
  }

  if (at.isDefault && !within(at.sourceRoot, found.scanRoot, false)) {
    causes.push(cause("the scan directory is outside the source root", [at.sourceRoot]));
  }

  return causes;
}

/** The app tsconfig's own value, read with TypeScript's own parser, or undefined. */
function appConfig(plan: SetupPlan, path: string): Json | undefined {
  const text = plan.files[path];

  if (text === undefined) {
    return undefined;
  }

  const parsed = ts.parseConfigFileTextToJson(path, text);

  return parsed.error === undefined ? (parsed.config as Json) : undefined;
}

function includeGlob(at: At, out: string): string {
  return globOf(relative(directoryOf(at.appTsconfig), out));
}

/** Whether `.prettierignore` already has the pattern: Prettier drops trailing spaces only. */
function hasIgnoreLine(text: string): boolean {
  return text.split(/\r?\n/).some((line) => line.replace(/ +$/, "") === ignoreLine);
}

/**
 * Two refusals hold only in context: another app's build shares the app tsconfig only when setup
 * would edit it, and only the default generation tsconfig is setup's to check.
 */
function applies(fault: Fault, at: At, needsInclude: boolean): boolean {
  if (fault.startsWith("shared") || fault === "unplaceable other tsConfig") {
    return needsInclude;
  }

  if (fault === "routes differs" || fault === "routes directory") {
    return at.isDefault;
  }

  return true;
}

export function model(plan: SetupPlan): Expected {
  // Without the selected project there's no application to read.
  if (["missing project", "no projects", "null project"].includes(plan.fault)) {
    return { outcome: "refused", causes: [notAnApplication(plan)] };
  }

  const selected = select(plan);
  const { at } = selected;
  const causes: Cause[] = [];

  // Without a build target or comparable app tsconfig option there are no generation directories
  // to judge.
  const found = [
    "no build target",
    "no tsConfig",
    "no build options",
    "tsConfig on a drive",
  ].includes(plan.fault)
    ? undefined
    : directories(selected);

  causes.push(...(found?.causes ?? []));

  if (found?.directories !== undefined) {
    causes.push(...directoryCauses(plan, selected, found.directories));
  }

  // The include edit, and the shared-config refusal, only when the glob is missing.
  const config = appConfig(plan, at.appTsconfig);
  const include = config?.["include"];
  const out = found?.directories?.out;
  const glob = out === undefined ? undefined : includeGlob(at, out);
  const needsInclude = Array.isArray(include) && glob !== undefined && !include.includes(glob);

  if (plan.fault !== "none" && applies(plan.fault, at, needsInclude)) {
    causes.push(named[plan.fault](plan, at));
  }

  // Plain serve references build the build's default in every serve run, so a default that
  // checks or doesn't exist is a serve refusal too.
  const served = plan.history.serve === "plain" ? servedDefault[plan.fault] : undefined;

  if (served !== undefined) {
    causes.push(served);
  }

  if (causes.length > 0) {
    return { outcome: "refused", causes };
  }

  return accepted(plan, selected, found?.directories as Directories, glob as string, needsInclude);
}

function accepted(
  plan: SetupPlan,
  selected: Selected,
  found: Directories,
  glob: string,
  needsInclude: boolean,
): Expected {
  const { at, workspace, build, options, key } = selected;
  const files: Record<string, ExpectedFile> = {};
  const changed = ["angular.json"];

  for (const [path, text] of Object.entries(plan.files)) {
    files[path] = { kind: "text", text };
  }

  // angular.json: both builders, the missing generation options and the ci configuration.
  const expected = structuredClone(workspace);
  const project = (expected["projects"] as Record<string, Json>)[plan.project] as Json;
  const owned = targetsOf(project, key);
  const nextBuild = owned["build"] as Json;
  const nextOptions = nextBuild["options"] as Json;
  const configurations = (nextBuild["configurations"] ?? {}) as Record<string, Json>;

  nextBuild["builder"] = routerBuild;
  (owned["serve"] as Json)["builder"] = routerServe;
  nextOptions["tsconfig"] ??= at.tsconfig;
  nextOptions["scanDirectories"] ??= [found.scanValue];
  nextOptions["outDirectory"] ??= found.outValue;

  if (configurations["ci"] === undefined) {
    configurations["ci"] = { check: true };
    nextBuild["configurations"] = configurations;
  }

  files["angular.json"] = { kind: "json", value: expected };

  if (needsInclude) {
    const text = plan.files[at.appTsconfig] as string;
    const value = structuredClone(appConfig(plan, at.appTsconfig) as Json);

    value["include"] = [...(value["include"] as unknown[]), glob];
    // The comments before the object stay.
    files[at.appTsconfig] = { kind: "json", value, prefix: text.slice(0, text.indexOf("{")) };
    changed.push(at.appTsconfig);
  }

  if (at.isDefault && plan.files[at.tsconfig] === undefined) {
    files[at.tsconfig] = {
      kind: "json",
      value: {
        extends: `./${baseName(at.appTsconfig)}`,
        files: [],
        include: [globOf(relative(directoryOf(at.tsconfig), at.sourceRoot))],
      },
    };
    changed.push(at.tsconfig);
  }

  const ignore = plan.files[ignoreFile];

  if (ignore === undefined) {
    files[ignoreFile] = { kind: "text", text: `${ignoreLine}\n` };
    changed.push(ignoreFile);
  } else if (!hasIgnoreLine(ignore)) {
    const separator = ignore.length > 0 && !ignore.endsWith("\n") ? "\n" : "";

    files[ignoreFile] = { kind: "text", text: `${ignore}${separator}${ignoreLine}\n` };
    changed.push(ignoreFile);
  }

  return {
    outcome: "accepted",
    files,
    changed: changed.sort(),
    instructions: instructions(plan, at, found, build, options),
  };
}

/**
 * The README's next steps: the page in the scan directory, the routes import from the stock app
 * config's directory, ng build, what to commit, the ignore glob and the CI command, which names
 * the build's default configuration before ci when there is one.
 */
function instructions(
  plan: SetupPlan,
  at: At,
  found: Directories,
  build: Json,
  options: Json,
): Instructions {
  const scanRoot = (components(found.scanRoot) as string[]).join("/") || ".";
  const app = `${at.sourceRoot}/app`;
  const target = relative(app, `${found.out}/routes.generated`);
  const defaultConfiguration = build["defaultConfiguration"] as string | undefined;

  return {
    project: plan.name,
    scanRoot,
    app,
    routesImport: target.startsWith("../") ? target : `./${target}`,
    ci: defaultConfiguration === undefined ? "ci" : `${defaultConfiguration},ci`,
    explicit: options["autoDefineRoutes"] === false,
  };
}

// ---------------------------------------------------------------------------------------------
// The driver.

/** One ng add run: its outcome, requested edits, scheduled tasks and the files it leaves. */
export interface Run {
  readonly outcome: "accepted" | "refused";
  /** The refusal's message, or the logged next steps. */
  readonly text: string;
  /** Everything the run logged, a refusal's included, apart from the message it threw. */
  readonly logs: string;
  /** Tree edits the rule requested, as `operation path`. */
  readonly requests: readonly string[];
  readonly tasks: readonly string[];
  readonly files: Readonly<Record<string, string>>;
}

const editing = new Set(["create", "overwrite", "delete", "rename", "commitUpdate"]);

/** Runs `ngAdd` once through Angular's rule runner on a fresh tree holding `files`. */
export async function run(name: string, files: Readonly<Record<string, string>>): Promise<Run> {
  const tree = new UnitTestTree(Tree.empty());

  for (const [path, text] of Object.entries(files)) {
    tree.create(path, text);
  }

  const requests: string[] = [];
  const tasks: string[] = [];
  const messages: string[] = [];
  // Records every edit the rule asks for, so a write that a later one undoes is still seen.
  const observed = new Proxy(tree, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);

      if (typeof value !== "function") {
        return value;
      }

      if (typeof property === "string" && editing.has(property)) {
        return (...args: unknown[]) => {
          const [path] = args;

          requests.push(`${property} ${typeof path === "string" ? path.replace(/^\//, "") : ""}`);

          return (value as (...args: unknown[]) => unknown).apply(target, args);
        };
      }

      return (value as (...args: unknown[]) => unknown).bind(target);
    },
  });
  // A child of the runner's logger, so this run's messages are its own.
  const logger = runner.logger.createChild("ng-add");
  const subscription = logger.subscribe((entry) => messages.push(entry.message));

  const rule: Rule = (host, context) =>
    ngAdd({ project: name })(
      host,
      Object.assign(Object.create(context) as SchematicContext, {
        logger,
        addTask: (...args: Parameters<SchematicContext["addTask"]>) => {
          tasks.push(args[0].toConfiguration().name);

          return context.addTask(...args);
        },
      }),
    );
  let outcome: Run["outcome"] = "accepted";
  let text: string | undefined;

  try {
    await lastValueFrom(runner.callRule(rule, observed));
  } catch (error) {
    outcome = "refused";
    text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } finally {
    subscription.unsubscribe();
    logger.complete();
  }

  const logs = messages.join("\n");

  const after: Record<string, string> = {};

  for (const path of tree.files) {
    after[path.slice(1)] = tree.readText(path);
  }

  return { outcome, text: text ?? logs, logs, requests, tasks, files: after };
}
