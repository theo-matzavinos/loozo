import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { lstatSync, realpathSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

export const markers = {
  "routes.generated.ts": "// @loozo/angular-router routegen: owned routes.generated.ts",
  "route.generated.ts": "// @loozo/angular-router routegen: owned route.generated.ts",
  "destination.generated.ts": "// @loozo/angular-router routegen: owned destination.generated.ts",
  "children.generated.ts": "// @loozo/angular-router routegen: owned children.generated.ts",
} as const;

// A shared output 0.0.x wrote beside routes.generated.ts and no generation emits any more, kept so
// a marked leftover in the output directory is found and deleted as stale.
const retiredMarkers = {
  "destinations.generated.ts": "// @loozo/angular-router routegen: owned destinations.generated.ts",
} as const;

// The per-route copies are line-aligned with their declaration, so their marker is the last
// line; every other generated file carries it on the first line.
export const routeFiles: ReadonlySet<string> = new Set([
  "route.generated.ts",
  "destination.generated.ts",
]);

// Every generated file colocated with a declaration in a scan directory: its pair, and the
// children table of a route with children.
export const colocatedFiles: ReadonlySet<string> = new Set([
  ...routeFiles,
  "children.generated.ts",
]);

// Launch generation emits server.generated.ts and ssr.generated.ts, and redirects.generated.ts with translateSegments.
// The other two entries are retired outputs, kept so a marked file left by an earlier generation
// is found and deleted.
export const launchMarkers = {
  "rpc.generated.ts": "// @loozo/angular-launch: owned rpc.generated.ts",
  "context.generated.d.ts": "// @loozo/angular-launch: owned context.generated.d.ts",
  "ssr.generated.ts": "// @loozo/angular-launch: owned ssr.generated.ts",
  "server.generated.ts": "// @loozo/angular-launch: owned server.generated.ts",
  "redirects.generated.ts": "// @loozo/angular-launch: owned redirects.generated.ts",
} as const;

// Git may check committed generated files out with CRLF line endings (core.autocrlf on
// Windows). Such a file is still owned output, and current when that conversion is all that
// separates it from the desired bytes; the generator itself always writes LF.
export function marked(bytes: string, marker: string, where: "first" | "last"): boolean {
  let line: string | undefined;

  if (where === "first") {
    line = bytes.split("\n", 1)[0];
  } else {
    line = bytes.split("\n").findLast((text) => text !== "" && text !== "\r");
  }

  return line === marker || line === `${marker}\r`;
}

/** Whether `bytes` carry the marker the generator writes into a file named `name`. */
export function ownedBy(
  name: string,
  bytes: string,
  ownership: Readonly<Record<string, string>>,
): boolean {
  const marker = ownership[name];

  if (marker === undefined) {
    return false;
  }

  if (routeFiles.has(name)) {
    return marked(bytes, marker, "last");
  }

  return marked(bytes, marker, "first");
}

/**
 * Like `ownedBy`, and also true for the route facade 0.0.x wrote beside each declaration, which
 * carries the current marker on its first line. Discovery and output planning use it so such a
 * facade is skipped and then replaced or deleted; the serve watcher keeps `ownedBy`.
 */
export function ownedOrRetired(
  name: string,
  bytes: string,
  ownership: Readonly<Record<string, string>>,
): boolean {
  if (ownedBy(name, bytes, ownership)) {
    return true;
  }

  return name === "route.generated.ts" && marked(bytes, markers["route.generated.ts"], "first");
}

function current(bytes: string, expected: string): boolean {
  return bytes === expected || bytes === expected.replaceAll("\n", "\r\n");
}

/** The `.js`-suffixed relative specifier `from` uses to import the TypeScript file `file`. */
export function specifier(from: string, file: string): string {
  const name = relative(dirname(from), file).split(sep).join("/").replace(/\.ts$/, ".js");
  // path.relative starts a path outside the importer's directory with "../" and never with
  // "./". Anything else is below it, even a name like ".well-known" or "..sibling", and a
  // specifier is relative only with an explicit "./".
  const isAbove = name.startsWith("../");

  if (isAbove) {
    return name;
  }

  return `./${name}`;
}

/**
 * The extensionless relative specifier a route table (`routes.generated.ts` or a children table)
 * uses to import a route copy, destination copy or children table. Only the application's Angular
 * build reads the tables; every other generated import keeps `.js` (`specifier`), so the copies
 * also resolve under Node's own ESM resolution.
 */
export function tableSpecifier(from: string, file: string): string {
  // Every target is a generated `.ts` file, so its specifier ends in `.js`.
  return specifier(from, file).slice(0, -".js".length);
}

export function contains(directory: string, file: string): boolean {
  const suffix = relative(directory, file);

  return (
    suffix === "" || (!isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`))
  );
}

// Answers whether a directory holds one of these files, or is one, like testing contains()
// against each file: the compiler asks once per directory it probes, so a scan per question
// grows with directories times files. Keys compare like path.relative, case-insensitively on
// Windows. The files must not change afterwards.
export function holdsAny(files: Iterable<string>): (directory: string) => boolean {
  const key = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
  const directories = new Set<string>();

  for (const file of files) {
    let current = resolve(file);

    // An ancestor already present means all of its own ancestors are too.
    while (!directories.has(key(current))) {
      directories.add(key(current));

      const parent = dirname(current);

      if (parent === current) {
        break;
      }

      current = parent;
    }
  }

  return (directory) => directories.has(key(resolve(directory)));
}

export async function metadata(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

// Resolve only aliases for the workspace access prefix, never a source/output suffix.
export async function workspacePaths(workspace: string) {
  const canonical = await realpath(workspace);

  return {
    canonical,
    // Config matching needs synchronous directory-entry lookup. The optional
    // directory leaf uses the same restricted prefix policy as file ancestors.
    resolve(path: string, directory = false): string {
      const absolute = resolve(workspace, path);

      // Inside the workspace every link is a suffix, even a link back to its root.
      // Preserve that spelling for audit; only external access aliases may map.
      if (contains(canonical, absolute)) {
        return absolute;
      }

      if (contains(workspace, absolute)) {
        return resolve(canonical, relative(workspace, absolute));
      }

      const ancestors: string[] = [];
      let current = dirname(absolute);

      if (directory) {
        current = absolute;
      }

      while (dirname(current) !== current) {
        ancestors.unshift(current);
        current = dirname(current);
      }

      for (const ancestor of ancestors) {
        const info = lstatSync(ancestor, { throwIfNoEntry: false });

        if (info?.isSymbolicLink()) {
          const target = realpathSync(ancestor);

          if (target === canonical) {
            return resolve(canonical, relative(ancestor, absolute));
          }

          // A source/output link cannot become legitimate by resolving its target.
          return absolute;
        }
      }

      return absolute;
    },
  };
}

export async function auditPath(path: string): Promise<void> {
  await auditEntry(path, false);
}

// Every ancestor must be a real directory. A regular file there is refused by kind, not by the
// error lstat reports below it: POSIX reports ENOTDIR, but Windows reports ENOENT, which would
// otherwise read as an absent output and let a write start before mkdir fails.
async function auditEntry(path: string, isAncestor: boolean): Promise<void> {
  const parent = dirname(path);

  if (parent !== path) {
    await auditEntry(parent, true);
  }

  const info = await metadata(path);

  if (info?.isSymbolicLink()) {
    throw new Error(`Unsafe source/output symbolic link: ${path}`);
  }

  if (isAncestor && info?.isFile()) {
    throw new Error(`A regular file stands where a directory belongs: ${path}`);
  }

  if (info && parent !== path && !info.isDirectory() && !info.isFile()) {
    throw new Error(`Unsafe filesystem entry: ${path}`);
  }
}

export async function walk(directory: string): Promise<string[]> {
  await auditPath(directory);

  const info = await metadata(directory);

  if (!info) {
    return [];
  }

  if (!info.isDirectory()) {
    throw new Error(`Scan/output directory is not a directory: ${directory}`);
  }

  const result: string[] = [];

  async function visit(path: string): Promise<void> {
    const entries = await readdir(path, { withFileTypes: true });

    entries.sort((a, b) => a.name.localeCompare(b.name, "en"));

    for (const entry of entries) {
      const child = resolve(path, entry.name);

      if (entry.isSymbolicLink()) {
        throw new Error(`Unsafe source/output symbolic link: ${child}`);
      }

      if (entry.isDirectory()) {
        // Dependency package-manager links are not application sources.
        if (entry.name !== "node_modules") {
          await visit(child);
        }
      } else if (entry.isFile()) {
        result.push(child);
      } else {
        throw new Error(`Unsafe filesystem entry: ${child}`);
      }
    }
  }

  await visit(directory);

  return result;
}

export interface OutputPlan {
  changed: string[];
  missing: string[];
  stale: string[];
  desired: ReadonlyMap<string, string>;
}

export async function planOutputs(
  desired: ReadonlyMap<string, string>,
  encountered: readonly string[],
  globals: readonly string[],
  mode?: "router-and-launch",
): Promise<OutputPlan> {
  const changed: string[] = [];
  const missing: string[] = [];
  const stale: string[] = [];
  const outputDirectories = [...new Set(globals.map((path) => dirname(path)))];
  const retired = new Set<string>();

  for (const directory of outputDirectories) {
    for (const name of Object.keys(retiredMarkers)) {
      retired.add(resolve(directory, name));
    }
  }

  const possible = new Set([...desired.keys(), ...globals, ...retired]);
  // A candidate's name and location already say which generator owns it, so one table serves
  // both modes: Router mode never meets a Launch name below.
  const ownership: Record<string, string> = { ...markers, ...retiredMarkers, ...launchMarkers };
  const isLaunch = mode === "router-and-launch";

  // Cleanup reaches only the locations §11 lists: the global and retired outputs directly in the
  // output directory, added above, and the per-route files and Launch's retired rpc.generated.ts
  // in the scan inventory. A marked file anywhere else, such as another application's output
  // nested in this one's or a copy kept below the output directory, is someone else's.
  for (const path of encountered) {
    const name = path.slice(path.lastIndexOf(sep) + 1);
    const isRouteFile = colocatedFiles.has(name) || (isLaunch && name === "rpc.generated.ts");

    if (isRouteFile && !outputDirectories.some((directory) => contains(directory, path))) {
      possible.add(path);
    }
  }

  for (const path of [...possible].sort()) {
    await auditPath(path);

    const info = await metadata(path);
    const expected = desired.get(path);

    if (!info) {
      if (expected !== undefined) {
        missing.push(path);
      }

      continue;
    }

    // Nothing is expected at a retired location, so a directory there is unrelated content.
    if (retired.has(path) && info.isDirectory()) {
      continue;
    }

    if (!info.isFile()) {
      throw new Error(`Generated output is not a regular file: ${path}`);
    }

    const bytes = await readFile(path, "utf8");
    const name = path.slice(path.lastIndexOf(sep) + 1);

    // No candidate in the output directory is a route copy, so 0.0.x's facade counts only beside
    // declarations, where it stood.
    if (!ownedOrRetired(name, bytes, ownership)) {
      if (expected !== undefined) {
        throw new Error(`Unmarked generated-output collision: ${path}`);
      }

      continue;
    }

    if (expected === undefined) {
      stale.push(path);
    } else if (!current(bytes, expected)) {
      changed.push(path);
    }
  }

  return { changed, missing, stale, desired };
}

// Check mode's next step; drift right after an upgrade is the expected case (README "Versions").
const regenerate =
  "Run ng build to update them and commit the result; this is expected after upgrading.";

// A tool that rewrites generated files, such as a formatter in a commit hook, undoes every
// regeneration, so changed files also name the exclusion (README "Formatters and linters").
const rewritten =
  'If a formatter or linter rewrote them, exclude **/*.generated.ts from it; see "Formatters and linters" in the @loozo/angular-router README.';

// Returns the filesystem definitions it wrote, by path, with their bytes: none in check mode or
// when stopped.
export function publish(
  plan: OutputPlan,
  { check, stopped }: { check: boolean; stopped: () => boolean },
  definitions?: { authored: ReadonlyMap<string, string>; seeds: ReadonlySet<string> },
): ReadonlyMap<string, string> {
  if (stopped()) {
    return new Map();
  }

  if (check) {
    if (definitions && definitions.authored.size > 0) {
      throw new Error(
        `Filesystem definitions missing/changed:\n${[...definitions.authored.keys()].join("\n")}\n${regenerate}`,
      );
    }

    for (const [kind, paths, advice] of [
      ["changed", plan.changed, `${regenerate}\n${rewritten}`],
      ["missing", plan.missing, regenerate],
      ["stale", plan.stale, regenerate],
    ] as const) {
      if (paths.length > 0) {
        throw new Error(`Generated artifacts ${kind}:\n${paths.join("\n")}\n${advice}`);
      }
    }

    return new Map();
  }

  // No awaits from the final stop check through this short publication section.
  // Strings are written as UTF-8. A seed is created only where no file exists yet, so a file
  // another writer created first is kept and the write fails.
  if (definitions) {
    for (const [file, bytes] of definitions.authored) {
      writeFileSync(file, bytes, { flag: definitions.seeds.has(file) ? "wx" : "w" });
    }
  }

  for (const path of [...plan.changed, ...plan.missing]) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, plan.desired.get(path)!);
  }

  for (const path of plan.stale) {
    unlinkSync(path);
  }

  return definitions?.authored ?? new Map();
}
