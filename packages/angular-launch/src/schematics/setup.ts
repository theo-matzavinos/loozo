// Shared by the router's and Launch's ng-add: this file is byte-identical in both packages, and
// Launch's tests check that. Each function reads and validates; nothing here writes to the Tree
// until the caller has run every check, so a refusal leaves the workspace as it was.
import { SchematicsException, type Tree } from "@angular-devkit/schematics";
import type {
  ProjectDefinition,
  TargetDefinition,
  WorkspaceDefinition,
} from "@schematics/angular/utility";
import { JSONFile } from "@schematics/angular/utility/json-file";
import { posix } from "node:path";

export interface Builders {
  readonly application: string;
  readonly serve: string;
}

/** What differs between the packages that run this setup. */
export interface Owner {
  readonly name: string;
  readonly builders: Builders;
  /** The configuration that runs generation in check mode, `ci` or `check`. */
  readonly checkConfiguration: string;
}

export interface Selection {
  readonly name: string;
  readonly project: ProjectDefinition;
  readonly build: TargetDefinition;
  readonly serve: TargetDefinition;
}

/** Workspace-relative paths, except `scanDirectories`, which is relative to `tsconfig`'s directory. */
export interface Layout {
  readonly sourceRoot: string;
  /** Angular's own compilation config, the build's `tsConfig`. */
  readonly appTsconfig: string;
  /** The generation tsconfig, the build's `tsconfig`. */
  readonly tsconfig: string;
  readonly scanDirectories: readonly string[];
  /** The scan directory, workspace-relative. */
  readonly scanRoot: string;
  readonly outDirectory: string;
  /** The app tsconfig `include` entry that covers the generated files. */
  readonly include: string;
  /** The import of the generated routes from the stock `<sourceRoot>/app/app.config.ts`. */
  readonly routesImport: string;
}

/** A target's options, or one configuration's. */
type Options = NonNullable<TargetDefinition["options"]>;

export const stockBuilders: Builders = {
  application: "@angular/build:application",
  serve: "@angular/build:dev-server",
};

const generationOptions = ["tsconfig", "scanDirectories", "outDirectory"] as const;

// Options every configuration must take from the base, so one layout and one server setup hold
// for every build.
// autoDefineRoutes too: the printed steps follow the base generation mode.
const baseOnlyOptions = [
  "tsConfig",
  ...generationOptions,
  "autoDefineRoutes",
  "server",
  "ssr",
  "outputMode",
];

export const ignoreLine = "**/*.generated.ts";

/** The workspace root's ignore file, which setup creates or appends to. */
const ignoreFile = ".prettierignore";

export function refuse(owner: Owner, message: string): never {
  throw new SchematicsException(`${owner.name}: ${message}`);
}

/** Whether `child` is `parent` or inside it, both workspace-relative POSIX paths. */
export function isWithin(parent: string, child: string): boolean {
  const path = posix.relative(posix.join("/", parent), posix.join("/", child));

  return path !== ".." && !path.startsWith("../");
}

// For guards: on a case-insensitive file system, spellings that differ only by case name one
// directory, so they count as the same everywhere. That also refuses case-only distinctions a
// case-sensitive file system keeps apart, which automatic setup leaves out.
function mayBeWithin(parent: string, child: string): boolean {
  return isWithin(parent.toLowerCase(), child.toLowerCase());
}

// The Tree reads a backslash as a separator and the path arithmetic here doesn't, so a path the
// two could read differently refuses. So does a path that leaves the workspace, `from` included:
// `../app/src` can lead back to `src`, which the comparisons here can't see without the
// workspace's own name.
function workspacePath(
  owner: Owner,
  label: string,
  { value, from = "." }: { value: string; from?: string | undefined },
): string {
  if (!isRelativePosix(value)) {
    refuse(owner, `${label} (${value}) must be a workspace-relative path with forward slashes.`);
  }

  if (!isComparable(value, from)) {
    refuse(
      owner,
      `${label} (${value}) leads outside the workspace; ng add compares paths inside it.`,
    );
  }

  return value;
}

function isRelativePosix(value: string): boolean {
  return !value.includes("\\") && !posix.isAbsolute(value) && !/^[A-Za-z]:/.test(value);
}

/** Whether `value`, from `from`, is a relative POSIX path that stays inside the workspace. */
function isComparable(value: string, from = "."): boolean {
  const path = posix.join(from, value);

  return isRelativePosix(value) && path !== ".." && !path.startsWith("../");
}

/** Whether a directory stands where setup would read or write a file. */
export function isDirectory(tree: Tree, path: string): boolean {
  // The parent lists an empty directory too, which the directory itself can't show.
  const name = posix.basename(path).toLowerCase();

  return tree.getDir(posix.dirname(path)).subdirs.some((entry) => entry.toLowerCase() === name);
}

/**
 * Runs the read-only phase. A refusal gets one retry line naming the project: by then the CLI has
 * installed the package, and ng add has changed nothing else.
 */
export async function validate<T>(
  owner: Owner,
  project: string,
  phase: () => Promise<T> | T,
): Promise<T> {
  try {
    return await phase();
  } catch (error) {
    // Unreadable input, such as a tsconfig with a syntax error, gets the same footer.
    const message = error instanceof Error ? error.message : String(error);

    throw new SchematicsException(
      `${message}\n${owner.name} is installed; ng add changed nothing else. Once that's fixed, run \`ng add ${owner.name} --project ${project}\` again.`,
    );
  }
}

/**
 * Angular's workspace writer keeps one target key for the whole file, so a file mixing
 * `architect` and `targets` across projects could get the edits under the wrong key.
 */
export function checkTargetKeys(owner: Owner, tree: Tree): void {
  // ng add has read the workspace from angular.json already, so the file is there.
  const path = "angular.json";
  const projects = new JSONFile(tree, path).get(["projects"]);
  const keys = new Set<string>();

  if (typeof projects !== "object" || projects === null) {
    return;
  }

  const entries: unknown[] = Object.values(projects);

  for (const project of entries) {
    if (typeof project !== "object" || project === null) {
      continue;
    }

    for (const key of ["architect", "targets"]) {
      if (Object.hasOwn(project, key)) {
        keys.add(key);
      }
    }
  }

  if (keys.size > 1) {
    refuse(
      owner,
      `${path} mixes "architect" and "targets" across projects. Use one of them for every project.`,
    );
  }
}

/** The application's build and serve targets, on builders this setup accepts. */
export function selectProject(
  owner: Owner,
  {
    workspace,
    name,
    accepted,
  }: {
    workspace: WorkspaceDefinition;
    name: string;
    accepted: { readonly application: readonly string[]; readonly serve: readonly string[] };
  },
): Selection {
  const project = workspace.projects.get(name);

  if (project === undefined || project.extensions["projectType"] !== "application") {
    refuse(owner, `"${name}" isn't an application in this workspace.`);
  }

  const build = project.targets.get("build");
  const serve = project.targets.get("serve");

  if (build === undefined || serve === undefined) {
    refuse(owner, `"${name}" needs a build and a serve target.`);
  }

  if (!accepted.application.includes(build.builder)) {
    refuse(
      owner,
      `"${name}" builds with ${build.builder}; ng add supports ${accepted.application.join(" or ")}. Set it up by hand: see the Setup section of the README.`,
    );
  }

  if (!accepted.serve.includes(serve.builder)) {
    refuse(
      owner,
      `"${name}" serves with ${serve.builder}; ng add supports ${accepted.serve.join(" or ")}. Set it up by hand: see the Setup section of the README.`,
    );
  }

  for (const [configuration, options] of Object.entries(build.configurations ?? {})) {
    for (const option of baseOnlyOptions) {
      if (options !== undefined && Object.hasOwn(options, option)) {
        refuse(
          owner,
          `build configuration "${configuration}" sets ${option}; ng add needs it in build.options only. Move it there, or set the app up by hand.`,
        );
      }
    }
  }

  if (build.options?.["check"] === true) {
    refuse(
      owner,
      `build.options sets check: true, so ng build wouldn't generate. Move it to the "${owner.checkConfiguration}" configuration.`,
    );
  }

  checkServeReferences(owner, name, { build, serve });

  return { name, project, build, serve };
}

// The serve builders resolve their build target's options, base and one configuration, and refuse
// check mode. Only references they read the same way ng add does are accepted.
function checkServeReferences(
  owner: Owner,
  name: string,
  { build, serve }: { build: TargetDefinition; serve: TargetDefinition },
): void {
  // Each run's reference: a configuration's own, or the base one it inherits. The default run is
  // the defaultConfiguration's, or the base alone when there's none.
  const base = serve.options?.["buildTarget"];
  const references: [string, unknown][] = [];

  for (const [configuration, options] of Object.entries(serve.configurations ?? {})) {
    // A configuration's own value wins even when it's null, as in Architect's overlay.
    let reference = base;

    if (options !== undefined && Object.hasOwn(options, "buildTarget")) {
      reference = options["buildTarget"];
    }

    references.push([`configuration "${configuration}"`, reference]);
  }

  // The base counts when the default run inherits it, and whenever it's set, so ng add keeps no
  // reference to another build.
  if (serve.defaultConfiguration === undefined || base !== undefined) {
    references.push(["options", base]);
  }

  if (
    serve.defaultConfiguration !== undefined &&
    serve.configurations?.[serve.defaultConfiguration] === undefined
  ) {
    refuse(owner, `serve's defaultConfiguration "${serve.defaultConfiguration}" doesn't exist.`);
  }

  for (const [where, reference] of references) {
    if (reference === undefined) {
      refuse(owner, `serve ${where} has no buildTarget, so that ng serve can't run.`);
    }

    if (typeof reference !== "string") {
      refuse(owner, `serve ${where} has a buildTarget that isn't a string.`);
    }

    const [project, target, configuration, ...rest] = reference.split(":");
    const isOwnBuild = project === name && target === "build" && rest.length === 0;

    if (!isOwnBuild) {
      refuse(
        owner,
        `serve ${where} builds ${reference}; ng add needs it to build "${name}:build".`,
      );
    }

    if (configuration?.includes(",")) {
      refuse(
        owner,
        `serve ${where} builds ${reference}, a list of configurations; ng add supports one.`,
      );
    }

    const selected = configuration ?? build.defaultConfiguration;

    if (selected === undefined) {
      continue;
    }

    const options = build.configurations?.[selected];

    if (options === undefined) {
      refuse(owner, `serve ${where} builds configuration "${selected}", which build doesn't have.`);
    }

    if (options["check"] === true) {
      refuse(
        owner,
        `serve ${where} builds configuration "${selected}", which sets check: true; serve always writes generated files.`,
      );
    }
  }
}

/**
 * Where generation reads and writes: the build's existing values where it has them, otherwise the
 * defaults. Paths stay POSIX and workspace-relative, as angular.json holds them.
 */
export function resolveLayout(
  owner: Owner,
  tree: Tree,
  {
    selection: { name, project, build },
    defaultTsconfig,
  }: { selection: Selection; defaultTsconfig: (appTsconfig: string) => string },
): Layout {
  const root = workspacePath(owner, "the project's root", { value: project.root });
  const sourceRoot =
    project.sourceRoot === undefined
      ? posix.join(root, "src")
      : workspacePath(owner, "the project's sourceRoot", { value: project.sourceRoot });
  const options = build.options ?? {};
  const appTsconfig = options["tsConfig"];

  if (typeof appTsconfig !== "string") {
    refuse(owner, `build.options has no tsConfig.`);
  }

  workspacePath(owner, "build.options.tsConfig", { value: appTsconfig });

  if (mayBeWithin(sourceRoot, appTsconfig)) {
    refuse(
      owner,
      `build.options.tsConfig (${appTsconfig}) is under ${sourceRoot}; ng add doesn't write there. Set the app up by hand.`,
    );
  }

  const configured = options["tsconfig"];
  let tsconfig: string;

  if (configured === undefined) {
    tsconfig = defaultTsconfig(appTsconfig);
  } else if (
    typeof configured === "string" &&
    tree.exists(workspacePath(owner, "build.options.tsconfig", { value: configured }))
  ) {
    tsconfig = configured;
  } else {
    refuse(
      owner,
      `build.options.tsconfig names ${JSON.stringify(configured)}, which doesn't exist.`,
    );
  }

  const outDirectory = workspacePath(owner, "build.options.outDirectory", {
    value: stringOption(owner, options, "outDirectory") ?? posix.join(root, "generated"),
  });
  const scanDirectories = scanDirectoriesOption(owner, options) ?? [
    posix.relative(posix.dirname(tsconfig), posix.join(sourceRoot, "routes")) || ".",
  ];
  // Generation resolves the scan directory from the generation tsconfig's directory. Without a
  // trailing separator, so the printed steps name `<scanRoot>/page.ts`.
  const scanRoot = trimSeparator(
    posix.join(
      posix.dirname(tsconfig),
      workspacePath(owner, "build.options.scanDirectories", {
        value: scanDirectories[0] as string,
        from: posix.dirname(tsconfig),
      }),
    ),
  );

  for (const [directory, option] of [
    [outDirectory, "outDirectory"],
    [scanRoot, "scanDirectories"],
  ] as const) {
    const file = fileOnPath(tree, directory);

    if (file !== undefined) {
      refuse(
        owner,
        `${file} is a file, and generation needs ${directory} to be a directory. Move the file, or set build.options.${option} elsewhere.`,
      );
    }
  }

  checkAngularOutput(owner, { name, build, options, generation: { outDirectory, scanRoot } });

  // Generation refuses an overlapping pair on every build (the builder compares exact paths;
  // this also refuses a pair that differs only by case).

  if (mayBeWithin(outDirectory, scanRoot) || mayBeWithin(scanRoot, outDirectory)) {
    refuse(
      owner,
      `the output directory (${outDirectory}) and the scan directory (${scanRoot}) overlap. Set build.options.outDirectory to a directory that neither contains the scan directory nor sits inside it.`,
    );
  }

  return {
    sourceRoot,
    appTsconfig,
    tsconfig,
    scanDirectories,
    scanRoot,
    outDirectory,
    include: posix.join(posix.relative(posix.dirname(appTsconfig), outDirectory), "**/*.ts"),
    routesImport: relativeImport(
      posix.join(sourceRoot, "app"),
      posix.join(outDirectory, "routes.generated"),
    ),
  };
}

// Angular empties its output path before every build, so generation's directories must stay
// clear of it in every configuration.
function checkAngularOutput(
  owner: Owner,
  {
    name,
    build,
    options,
    generation,
  }: {
    name: string;
    build: TargetDefinition;
    options: Options;
    generation: { readonly outDirectory: string; readonly scanRoot: string };
  },
): void {
  const runs: [string, unknown][] = [["options", options["outputPath"]]];

  for (const [configuration, overrides] of Object.entries(build.configurations ?? {})) {
    if (overrides !== undefined && Object.hasOwn(overrides, "outputPath")) {
      runs.push([`configuration "${configuration}"`, overrides["outputPath"]]);
    }
  }

  for (const [where, value] of runs) {
    const set = outputBase(value);
    // Only a workspace-relative path compares with generation's directories as Angular resolves it.
    const base =
      set === undefined
        ? posix.join("dist", name)
        : workspacePath(owner, `build ${where} outputPath`, { value: set });

    for (const [label, option, directory] of [
      ["output directory", "build.options.outDirectory", generation.outDirectory],
      ["scan directory", "build.options.scanDirectories", generation.scanRoot],
    ]) {
      if (mayBeWithin(base, directory) || mayBeWithin(directory, base)) {
        refuse(
          owner,
          `build ${where} writes Angular's output to ${base}, which Angular empties before each build by default, and it overlaps the generation ${label} (${directory}). Point outputPath or ${option} elsewhere.`,
        );
      }
    }
  }
}

// outputPath is a path, or an object whose base Angular empties.
function outputBase(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }

  if (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "base") === "string"
  ) {
    return Reflect.get(value, "base") as string;
  }

  return undefined;
}

// The scan root is a relative path that posix.join made, so it's never `/` itself.
function trimSeparator(path: string): string {
  return path.endsWith("/") ? path.slice(0, -1) : path;
}

/**
 * Generation needs its output and scan directories to be directories, so neither may be, or sit
 * inside, a file setup itself writes: the workspace's `.prettierignore`, and `created`, such as
 * the router's default generation tsconfig. Compared by case too, as the other guards here.
 */
export function checkPlannedFiles(owner: Owner, layout: Layout, created: readonly string[]): void {
  for (const file of [ignoreFile, ...created]) {
    for (const [directory, option] of [
      [layout.outDirectory, "outDirectory"],
      [layout.scanRoot, "scanDirectories"],
    ] as const) {
      if (mayBeWithin(file, directory)) {
        refuse(
          owner,
          `${directory} is ${file} or inside it, which ng add writes as a file, so generation couldn't create that directory. Set build.options.${option} elsewhere.`,
        );
      }
    }
  }
}

/** The path itself or one of its ancestors that is a file, if any; a file has no children. */
function fileOnPath(tree: Tree, path: string): string | undefined {
  let current = "";

  for (const part of posix.normalize(path).split("/")) {
    current = posix.join(current, part);

    if (tree.exists(current)) {
      return current;
    }
  }

  return undefined;
}

function stringOption(owner: Owner, options: Options, option: string): string | undefined {
  const value = options[option];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || value.trim() === "") {
    refuse(owner, `build.options.${option} must be a non-empty string.`);
  }

  return value;
}

function scanDirectoriesOption(owner: Owner, options: Options): string[] | undefined {
  const value = options["scanDirectories"];

  if (value === undefined) {
    return undefined;
  }

  // A blank entry would make the generation tsconfig's own directory the scan directory.
  const isListOfOne =
    Array.isArray(value) &&
    value.length === 1 &&
    typeof value[0] === "string" &&
    value[0].trim() !== "";

  if (!isListOfOne) {
    refuse(owner, `build.options.scanDirectories must hold exactly one directory.`);
  }

  return [value[0] as string];
}

function relativeImport(from: string, to: string): string {
  const path = posix.relative(from, to);

  if (path.startsWith("../")) {
    return path;
  }

  return `./${path}`;
}

/**
 * Whether the app tsconfig's own `include` needs the generated glob appended. Without an own
 * `include`, adding one would replace the inputs it inherits, so that refuses.
 */
export function needsInclude(owner: Owner, tree: Tree, layout: Layout): boolean {
  if (!tree.exists(layout.appTsconfig)) {
    refuse(owner, `${layout.appTsconfig}, the build's tsConfig, doesn't exist.`);
  }

  const include = new JSONFile(tree, layout.appTsconfig).get(["include"]);

  if (!Array.isArray(include)) {
    refuse(
      owner,
      `${layout.appTsconfig} has no "include" of its own. Add one listing your sources and "${layout.include}".`,
    );
  }

  return !include.includes(layout.include);
}

/**
 * The include edit reaches every project whose build compiles with the same app tsconfig, so a
 * shared one refuses.
 */
export function checkSharedAppTsconfig(
  owner: Owner,
  workspace: WorkspaceDefinition,
  { name, layout }: { name: string; layout: Layout },
): void {
  for (const [other, project] of workspace.projects) {
    const build = project.targets.get("build");

    if (other === name || build === undefined) {
      continue;
    }

    for (const options of [build.options, ...Object.values(build.configurations ?? {})]) {
      const value = options?.["tsConfig"];

      if (typeof value !== "string") {
        continue;
      }

      // `../app/tsconfig.app.json` can name this app's file, so a spelling the comparison can't
      // place refuses.
      if (!isComparable(value)) {
        refuse(
          owner,
          `"${other}"'s build tsConfig (${value}) isn't a workspace-relative path with forward slashes, so ng add can't tell whether it's ${layout.appTsconfig}, which it adds the generated files to. Spell it from the workspace root.`,
        );
      }

      if (
        posix.normalize(value).toLowerCase() === posix.normalize(layout.appTsconfig).toLowerCase()
      ) {
        refuse(
          owner,
          `${layout.appTsconfig} is also "${other}"'s build tsConfig, so the generated files would join its compilation too. Give "${name}" a tsconfig of its own.`,
        );
      }
    }
  }
}

export function appendInclude(tree: Tree, layout: Layout): void {
  new JSONFile(tree, layout.appTsconfig).modify(["include", -1], layout.include);
}

/** Whether the conventional check configuration needs adding; any other one is left alone. */
export function needsCheckConfiguration(owner: Owner, build: TargetDefinition): boolean {
  const name = owner.checkConfiguration;
  const configurations = build.configurations ?? {};
  const existing = configurations[name];
  const defaultName = build.defaultConfiguration;

  if (defaultName === name) {
    refuse(
      owner,
      `"${name}" is the build's defaultConfiguration; ng build must generate. Pick another default.`,
    );
  }

  // Angular can pass a JSON null through here. It must still be checked as a missing name.
  if (defaultName?.includes(",")) {
    refuse(
      owner,
      `the build's defaultConfiguration "${defaultName}" is a list of configurations; ng add supports one.`,
    );
  }

  if (defaultName !== undefined) {
    const selected = configurations[defaultName];

    if (selected === undefined) {
      refuse(owner, `the build's defaultConfiguration "${defaultName}" doesn't exist.`);
    }

    if (selected["check"] === true) {
      refuse(
        owner,
        `the build's defaultConfiguration "${defaultName}" sets check: true; ng build must generate. Pick another default.`,
      );
    }
  }

  if (existing !== undefined && existing["check"] !== true) {
    refuse(
      owner,
      `build configuration "${name}" exists without check: true. Add check: true to it, or rename it.`,
    );
  }

  return existing === undefined;
}

/**
 * Swaps both builders to the owner's and sets the generation options the build doesn't have yet;
 * existing values stay.
 */
export function configureTargets(owner: Owner, selection: Selection, layout: Layout): void {
  const { build, serve } = selection;
  // resolveLayout refused a build without base options, and the layout keeps every generation
  // option the build already had, so writing all three changes only the missing ones.
  const options = build.options as Options;

  build.builder = owner.builders.application;
  serve.builder = owner.builders.serve;
  options["tsconfig"] = layout.tsconfig;
  options["scanDirectories"] = [...layout.scanDirectories];
  options["outDirectory"] = layout.outDirectory;
}

// Adds to the tracked object when there is one, so the writer edits one property and keeps the
// comments around the other configurations.
export function addCheckConfiguration(owner: Owner, build: TargetDefinition): void {
  if (build.configurations === undefined) {
    build.configurations = { [owner.checkConfiguration]: { check: true } };

    return;
  }

  build.configurations[owner.checkConfiguration] = { check: true };
}

export function needsIgnoreLine(owner: Owner, tree: Tree): boolean {
  if (isDirectory(tree, ignoreFile)) {
    refuse(
      owner,
      `.prettierignore is a directory; ng add adds a line to that file. Move the directory.`,
    );
  }

  const lines = tree.exists(ignoreFile) ? tree.readText(ignoreFile).split(/\r?\n/) : [];

  // Prettier drops trailing spaces from a pattern, and keeps leading spaces and tabs.
  return !lines.some((line) => line.replace(/ +$/, "") === ignoreLine);
}

/** Adds the ignore line to the workspace root's `.prettierignore`, after the existing lines. */
export function addIgnoreLine(tree: Tree): void {
  if (!tree.exists(ignoreFile)) {
    tree.create(ignoreFile, `${ignoreLine}\n`);

    return;
  }

  const text = tree.readText(ignoreFile);
  let separator = "";

  if (text.length > 0 && !text.endsWith("\n")) {
    separator = "\n";
  }

  tree.overwrite(ignoreFile, `${text}${separator}${ignoreLine}\n`);
}
