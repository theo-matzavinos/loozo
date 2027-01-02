/**
 * The shared grammar, model and driver of the two generated-file oracles: which files a
 * generation pass may change (`generation-ownership.oracle.test.ts`) and what an accepted write
 * and its rerun leave on disk (`generation-writes.oracle.test.ts`). It registers no tests.
 *
 * The scan directory `generated-src/routes` shares a name prefix with the output directory
 * `generated` but lies outside it. Cleanup must still reach stale per-route files there.
 * The record directories are `a`, `.b`, `c` (which a deletion can empty) and `.new`, which
 * doesn't exist until a write creates it. The layout is plain, or `generated-src` is a
 * symbolic link to a directory outside the workspace, or the output
 * directory doesn't exist yet, or a regular file stands at `.new`. The scan directory may hold a
 * `node_modules` directory with a package manager's link to a package outside it, or
 * `node_modules` may itself be a link. The pass sees the platform's own `lstat` errors or,
 * simulated, Windows' (ENOENT where POSIX reports ENOTDIR below a regular file) or EACCES for
 * every path below `.b`.
 *
 * A slot is a file location at a generated name: each of the nine names directly in the output
 * directory and in `generated/nested` (where another application's output may stand), the three
 * per-route names in every record directory, and the other six names in `a`. §11 lists some of
 * those locations for some names in each mode; a marked file at any other is someone else's. A
 * slot is absent, a directory, a symbolic link to a file outside the workspace, or a file
 * labelled by where its ownership marker sits and what surrounds it, with non-ASCII text in its
 * body. Generation desires its own bytes at some listed slots; each of two editable declarations
 * is kept, edited, seeded, or seeded while another writer creates it. The pass runs in Router or
 * Launch mode, as a check, a stopped write or a write.
 *
 * The model reads only those labels and the documented markers (SPEC §11 "Ownership and
 * filesystem effects", §12 "Editable filesystem definitions", Launch SPEC "Generation and
 * builders"). It never asks production which file is owned. The driver lists the two
 * directories with `walk`, as discovery and both generators do, plans with `planOutputs` with
 * the inventory and globals the Router's `generate` or Launch's `runGeneration` passes, and
 * publishes with `publish`, observing every refusal, the paths a report names and the disk: every
 * entry in the workspace, found without following a link, with its kind, and a file's bytes and
 * whether its modification time is still the one the history set.
 */
import fsp, {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";
import fc from "fast-check";
import { planOutputs, publish, walk } from "../src/generation/files.js";

const scratch = resolve(import.meta.dirname, "../../../.scratch/router-generation-oracle");

// Markers, as SPEC §11 "Ownership and filesystem effects" and Launch SPEC "Generation and
// builders" spell them.
const routerMarker = (name: string) => `// @loozo/angular-router routegen: owned ${name}`;
const launchMarker = (name: string) => `// @loozo/angular-launch: owned ${name}`;
const launchNames = [
  "server.generated.ts",
  "redirects.generated.ts",
  "rpc.generated.ts",
  "context.generated.d.ts",
];

export const output = "generated";
const source = "generated-src";
export const scan = `${source}/routes`;
const recordDirectories = [`${scan}/a`, `${scan}/.b`, `${scan}/c`, `${scan}/.new`] as const;

/**
 * A location for a file at a generated name: directly in the output directory, in a directory
 * below it (where another application's output may stand), or in the scan tree.
 */
export interface Slot {
  readonly path: string;
  readonly name: string;
  readonly place: "output" | "nested" | "scan";
}

const generatedNames = [
  "routes.generated.ts",
  "destinations.generated.ts",
  "server.generated.ts",
  "redirects.generated.ts",
  "context.generated.d.ts",
  "rpc.generated.ts",
  "route.generated.ts",
  "destination.generated.ts",
  "children.generated.ts",
] as const;
const routeNames = ["route.generated.ts", "destination.generated.ts", "children.generated.ts"];

export const slots: readonly Slot[] = [
  // Every name at the output directory's root and below it.
  ...generatedNames.map((name) => ({ path: `${output}/${name}`, name, place: "output" as const })),
  ...generatedNames.map((name) => ({
    path: `${output}/nested/${name}`,
    name,
    place: "nested" as const,
  })),
  // The per-route names in every record directory, and every other name in one of them.
  ...recordDirectories.flatMap((directory) =>
    routeNames.map((name) => ({ path: `${directory}/${name}`, name, place: "scan" as const })),
  ),
  ...generatedNames
    .filter((name) => !routeNames.includes(name))
    .map((name) => ({ path: `${scan}/a/${name}`, name, place: "scan" as const })),
];

// A package manager's link to a dependency, in a `node_modules` directory below the scan
// directory: not an application source, so not a refusal (§10). A link at `node_modules` itself
// is a source link like any other, refused.
const modules = `${scan}/node_modules`;
const dependencyLink = `${modules}/pkg`;
const store = "outside/store";
const dependencyPackage = `${store}/pkg`;
/** No `node_modules`, a real one holding a dependency link, or `node_modules` itself a link. */
export type Dependencies = "none" | "inside" | "linked";

const declarations = [`${scan}/a/route.ts`, `${scan}/.b/route.ts`] as const;
const newDirectory = `${scan}/.new`;
// Unrelated content next to the generated locations: generation never changes it (§11). `c` holds
// none, so a stale output there can be its directory's only entry.
const unrelated = [
  `${output}/keep.txt`,
  `${scan}/a/page.ts`,
  `${scan}/a/notes.txt`,
  `${scan}/.b/notes.txt`,
  "outside/target.ts",
] as const;

const labels = [
  "current",
  "changed",
  "crlf",
  "mixed",
  "trailing",
  "unmarked",
  "almost",
  "flipped",
  "foreign",
  "pushed",
  "indented",
  "spaced",
  "recased",
] as const;
type Label = (typeof labels)[number];
export type Content = Label | "absent" | "directory" | "link";
export const allContents: readonly Content[] = [...labels, "absent", "directory", "link"];
type Authoring = "keep" | "edit" | "seed" | "race";
export type Layout = "plain" | "linked source" | "no output" | "file at .new";
/**
 * Which errors `lstat` reports: the platform's own; Windows', simulated (ENOENT where POSIX
 * reports ENOTDIR below a regular file); or EACCES for every path below `.b`, simulating a
 * directory the pass can't search, so a file there can't be inspected.
 */
export type Lstat = "native" | "windows" | "denied";
const deniedDirectory = `${scan}/.b`;

export function historyDraw(phases: readonly Phase[], contents: readonly Content[] = allContents) {
  return fc.record({
    mode: fc.constantFrom<FilesHistory["mode"]>("router", "router-and-launch"),
    phase: fc.constantFrom(...phases),
    slots: fc.array(
      fc.record({
        slot: fc.nat({ max: slots.length - 1 }),
        content: fc.constantFrom<Content>(...contents),
        desired: fc.boolean(),
      }),
      { maxLength: 8 },
    ),
    a: fc.constantFrom<Authoring>("keep", "edit", "seed", "race"),
    b: fc.constantFrom<Authoring>("keep", "edit", "seed", "race"),
    layout: fc.oneof(
      { arbitrary: fc.constant<Layout>("plain"), weight: 7 },
      {
        arbitrary: fc.constantFrom<Layout>("linked source", "no output", "file at .new"),
        weight: 3,
      },
    ),
    dependencies: fc.constantFrom<Dependencies>("none", "inside", "linked"),
    lstat: fc.constantFrom<Lstat>("native", "windows", "denied"),
  });
}

export type Phase = "check" | "stop" | "write";
export type FilesHistory = {
  mode: "router" | "router-and-launch";
  phase: Phase;
  slots: { slot: number; content: Content; desired: boolean }[];
  a: Authoring;
  b: Authoring;
  layout: Layout;
  dependencies: Dependencies;
  lstat: Lstat;
};

export interface Entry {
  readonly slot: Slot;
  readonly content: Content;
  readonly desired: boolean;
}

export interface FilesPlan {
  readonly mode: FilesHistory["mode"];
  readonly phase: Phase;
  readonly entries: readonly Entry[];
  readonly authoring: ReadonlyMap<string, Authoring>;
  readonly layout: Layout;
  readonly dependencies: Dependencies;
  readonly lstat: Lstat;
}

// Legality: one entry per slot; generation desires bytes only at a current name in its own
// listed place, never below the output directory's root, Launch's two current outputs only in Launch mode (§11 "Generated product", Launch SPEC);
// `.new` doesn't exist yet, and without an output directory nothing is in it; a racing writer
// exists only in a write (only a write publishes), so elsewhere it's a plain seed; Launch
// publishes no definitions, which the Router's generation synchronizes. A stopped check isn't a
// pass either builder runs: the serve builder, the only one that stops, rejects check mode (§13).
export function resolveHistory(history: FilesHistory): FilesPlan {
  const entries: Entry[] = [];
  const seen = new Set<number>();

  for (const drawn of history.slots) {
    if (seen.has(drawn.slot)) {
      continue;
    }

    seen.add(drawn.slot);

    const slot = slots[drawn.slot];
    const isCurrentName =
      (slot.place === "scan" && routeNames.includes(slot.name)) ||
      (slot.place === "output" &&
        (slot.name === "routes.generated.ts" ||
          (history.mode === "router-and-launch" &&
            (slot.name === "server.generated.ts" || slot.name === "redirects.generated.ts"))));
    let content = drawn.content;

    const isGone =
      slot.path.startsWith(`${scan}/.new/`) ||
      (history.layout === "no output" && slot.path.startsWith(`${output}/`));

    if (isGone) {
      content = "absent";
    }

    entries.push({ slot, content, desired: drawn.desired && isCurrentName });
  }

  entries.sort((x, y) => (x.slot.path < y.slot.path ? -1 : 1));

  const authoring = new Map<string, Authoring>();

  for (const [path, kind] of [
    [declarations[0], history.a],
    [declarations[1], history.b],
  ] as const) {
    let resolved = kind;

    if (history.mode === "router-and-launch") {
      resolved = "keep";
    } else if (kind === "race" && history.phase !== "write") {
      resolved = "seed";
    }

    authoring.set(path, resolved);
  }

  return {
    mode: history.mode,
    phase: history.phase,
    entries,
    authoring,
    layout: history.layout,
    dependencies: history.dependencies,
    lstat: history.lstat,
  };
}

// The marker belongs on the last non-empty line of the per-route files and on the first line of
// every other generated file (§11).
function home(name: string): "first" | "last" {
  return name === "route.generated.ts" || name === "destination.generated.ts" ? "last" : "first";
}

function marker(name: string): string {
  return launchNames.includes(name) ? launchMarker(name) : routerMarker(name);
}

function withMarker(text: string, body: string, where: "first" | "last"): string {
  return where === "first" ? `${text}\n${body}` : `${body}${text}\n`;
}

// Non-ASCII text, so a write in another encoding than UTF-8 changes the bytes.
const body = (slot: Slot) => `export const slot = ${JSON.stringify(slot.path)}; // διαδρομή\n`;

/** The bytes generation desires at a slot: LF, with its marker at home (§11). */
export function desiredBytes(slot: Slot): string {
  return withMarker(marker(slot.name), body(slot), home(slot.name));
}

/** The bytes a history puts at a slot for a file label. */
export function fileBytes(slot: Slot, label: Label): string {
  const where = home(slot.name);
  const other = where === "first" ? "last" : "first";
  const text = body(slot);
  const desired = desiredBytes(slot);
  // Another generated file's marker: ownership is per exact name.
  const foreign = routerMarker(
    slot.name === "children.generated.ts" ? "routes.generated.ts" : "children.generated.ts",
  );

  switch (label) {
    case "current":
      return desired;
    case "changed":
      return withMarker(marker(slot.name), `${text}// edited\n`, where);
    case "crlf":
      return desired.replaceAll("\n", "\r\n");
    case "mixed":
      return desired.replace("\n", "\r\n");
    case "trailing":
      return `${desired}\n\n`;
    case "unmarked":
      return `// mine\n${text}`;
    case "almost":
      return withMarker(`${marker(slot.name)} extra`, text, where);
    case "flipped":
      return withMarker(marker(slot.name), text, other);
    case "foreign":
      return withMarker(foreign, text, where);
    // The exact marker, moved off its line: below a blank first line, or above a last line.
    case "pushed":
      return where === "first"
        ? `\n${marker(slot.name)}\n${text}`
        : `${text}${marker(slot.name)}\n// after\n`;
    case "indented":
      return withMarker(`  ${marker(slot.name)}`, text, where);
    case "spaced":
      return withMarker(`${marker(slot.name)}\t`, text, where);
    case "recased":
      return withMarker(marker(slot.name).toUpperCase(), text, where);
  }
}

/** One tracked path's state on disk. */
export type State =
  | "absent"
  | "directory"
  | "link"
  | { readonly bytes: string; readonly mtime: "kept" | "new" };

export interface Expected {
  /** Paths any one of which a refusal may name; undefined when the plan is accepted. */
  readonly refusal: readonly string[] | undefined;
  readonly initial: Readonly<Record<string, State>>;
  /** The reports a check may give, each a kind of drift and exactly its paths; none when it passes. */
  readonly reports: readonly Report[];
  readonly drift: {
    readonly changed: readonly string[];
    readonly missing: readonly string[];
    readonly stale: readonly string[];
  };
  /** The write's failure code, or null. */
  readonly writeError: string | null;
  /** Every entry after a write that completes everything but a raced seed. */
  readonly written: Readonly<Record<string, State>>;
  /**
   * After a raced seed, every entry as before the write but for the other writer's file: each
   * entry is then either this or as `written` has it, since §11 and §12 promise neither an order
   * between definitions and generated files nor atomicity. Null without a race.
   */
  readonly raced: Readonly<Record<string, State>> | null;
  /** The disk after a rerun of the same plan, once every file carried the history's time again. */
  readonly rerun: Readonly<Record<string, State>>;
  /** The definitions a pass that doesn't fail reports it wrote, by path, with their bytes. */
  readonly returned: Readonly<Record<string, string>>;
}

export type DriftKind = "definitions" | "changed" | "missing" | "stale";
export interface Report {
  readonly kind: DriftKind;
  readonly paths: readonly string[];
}

const seedBytes = (path: string) => `// synchronized ${path}: συγχρονισμένο\n`;
export const racerBytes = "// another writer\n";

function line(bytes: string, where: "first" | "last"): string | undefined {
  const lines = bytes.split("\n").map((text) => text.replace(/\r$/, ""));

  if (where === "first") {
    return lines[0];
  }

  return [...lines].reverse().find((text) => text !== "");
}

/**
 * Whether §11 lists a slot's location for its name, whatever the file there says: the global
 * and retired outputs directly in the output directory (Launch's only in Launch mode), and the
 * per-route files in the scan tree, with Launch's retired `rpc.generated.ts` beside them in Launch
 * mode (§11 "Ownership and filesystem effects"; Launch SPEC "Generation and builders"; ADR 0007).
 * A marked file anywhere else, such as another application's output nested below this one's or a
 * route copy kept below the output directory, is someone else's.
 */
export function listed(slot: Slot, mode: FilesPlan["mode"]): boolean {
  const isLaunch = mode === "router-and-launch";

  if (slot.place === "output") {
    return (
      slot.name === "routes.generated.ts" ||
      slot.name === "destinations.generated.ts" ||
      (isLaunch &&
        (slot.name === "server.generated.ts" ||
          slot.name === "redirects.generated.ts" ||
          slot.name === "context.generated.d.ts"))
    );
  }

  if (slot.place === "scan") {
    return routeNames.includes(slot.name) || (isLaunch && slot.name === "rpc.generated.ts");
  }

  return false;
}

// Ownership at a listed location (§11 "Ownership and filesystem effects"): the exact marker of
// the file's own name at its position; a first-line `route.generated.ts` marker also owns the
// retired 0.0.x facade, which stood beside declarations; Launch's names only in Launch mode.
export function owned(entry: Entry, bytes: string, mode: FilesPlan["mode"]): boolean {
  const name = entry.slot.name;
  const isLaunch = launchNames.includes(name);
  const first = line(bytes, "first");
  const last = line(bytes, "last");

  if (isLaunch) {
    return mode === "router-and-launch" && first === marker(name);
  }

  if (home(name) === "last") {
    return last === marker(name) || (name === "route.generated.ts" && first === marker(name));
  }

  return first === marker(name);
}

// Whether a pass looks at a slot: only a listed location, and there generation's own outputs,
// every global and retired location in the output directory, and any file at a generated name the
// inventories list (Launch SPEC; §11 "Ownership").
export function considered(entry: Entry, mode: FilesPlan["mode"]): boolean {
  const isFile = (labels as readonly string[]).includes(entry.content);

  if (!listed(entry.slot, mode)) {
    return false;
  }

  if (entry.desired) {
    return true;
  }

  if (entry.slot.place === "output") {
    return true;
  }

  return isFile;
}

/** The tracked paths a history starts with, as the workspace spells them; absent ones included. */
export function logicalDisk(plan: FilesPlan): Record<string, State> {
  const disk: Record<string, State> = {};

  for (const slot of slots) {
    disk[slot.path] = "absent";
  }

  for (const path of unrelated) {
    if (plan.layout !== "no output" || !path.startsWith(`${output}/`)) {
      disk[path] = { bytes: `unrelated ${path}\n`, mtime: "kept" };
    }
  }

  if (plan.layout === "file at .new") {
    disk[newDirectory] = { bytes: `unrelated ${newDirectory}\n`, mtime: "kept" };
  }

  for (const entry of plan.entries) {
    if (entry.content === "absent" || entry.content === "directory" || entry.content === "link") {
      disk[entry.slot.path] = entry.content;
    } else {
      disk[entry.slot.path] = { bytes: fileBytes(entry.slot, entry.content), mtime: "kept" };
    }
  }

  for (const [path, kind] of plan.authoring) {
    disk[path] =
      kind === "keep" || kind === "edit"
        ? { bytes: `// authored ${path}\n`, mtime: "kept" }
        : "absent";
  }

  return disk;
}

function ancestors(path: string): string[] {
  const parts = path.split("/");

  return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("/"));
}

/**
 * Every entry of a workspace whose tracked paths are `disk`, as a walk that follows no link finds
 * it: each present path and its directories, the directories every history has, the dependency
 * link and its package, and under a linked source, the source's entries below its target.
 */
export function inventory(plan: FilesPlan, disk: Readonly<Record<string, State>>) {
  const entries: Record<string, State> = {};
  const directories = new Set([...recordDirectories.slice(0, 3), "outside"]);

  if (plan.layout !== "no output") {
    directories.add(output);
  }

  const present = Object.entries(disk).filter(([, state]) => state !== "absent");

  if (plan.dependencies !== "none") {
    present.push(
      [plan.dependencies === "inside" ? dependencyLink : modules, "link"],
      [`${dependencyPackage}/index.d.ts`, { bytes: "export {};\n", mtime: "kept" }],
    );
  }

  for (const [path, state] of present) {
    entries[path] = state;

    for (const directory of ancestors(path)) {
      directories.add(directory);
    }
  }

  for (const directory of directories) {
    for (const parent of [...ancestors(directory), directory]) {
      entries[parent] ??= "directory";
    }
  }

  const spelled = Object.entries(entries).map(([path, state]): [string, State] => {
    const isSource = path === source || path.startsWith(`${source}/`);

    return [plan.layout === "linked source" && isSource ? `outside/${path}` : path, state];
  });

  if (plan.layout === "linked source") {
    spelled.push([source, "link"]);
  }

  spelled.sort(([x], [y]) => (x < y ? -1 : 1));

  return Object.fromEntries(spelled);
}

/** Every entry a history's workspace starts with. */
export function initialDisk(plan: FilesPlan): Record<string, State> {
  return inventory(plan, logicalDisk(plan));
}

export function model(plan: FilesPlan): Expected {
  const initial = logicalDisk(plan);
  const links = plan.entries.filter((entry) => entry.content === "link").map((e) => e.slot.path);
  const refusing: string[] = [];

  if (plan.dependencies === "linked") {
    links.push(modules);
  }
  const changed: string[] = [];
  const missing: string[] = [];
  const stale: string[] = [];

  for (const entry of plan.entries) {
    if (!considered(entry, plan.mode)) {
      continue;
    }

    // A path the pass can't inspect is refused before any write, naming it, whatever stands
    // there: it can't tell an owned output from an unmarked file (§11 "Never overwrite an
    // unmarked expected-path collision"; §12 preflight).
    if (plan.lstat === "denied" && entry.slot.path.startsWith(`${deniedDirectory}/`)) {
      refusing.push(entry.slot.path);

      continue;
    }

    // An output below a regular file can't be written: the pass is refused before any write,
    // naming the file or the output (§12 preflight; §11 "Reject unsafe … output paths").
    const isBelowFile =
      plan.layout === "file at .new" && entry.slot.path.startsWith(`${newDirectory}/`);

    if (isBelowFile && entry.desired) {
      refusing.push(newDirectory, entry.slot.path);

      continue;
    }

    if (entry.content === "absent") {
      if (entry.desired) {
        missing.push(entry.slot.path);
      }

      continue;
    }

    // A directory where 0.0.x's shared file lived is unrelated content (§11).
    if (entry.content === "directory") {
      if (entry.slot.path !== `${output}/destinations.generated.ts`) {
        refusing.push(entry.slot.path);
      }

      continue;
    }

    if (entry.content === "link") {
      continue;
    }

    const bytes = fileBytes(entry.slot, entry.content);

    if (!owned(entry, bytes, plan.mode)) {
      if (entry.desired) {
        refusing.push(entry.slot.path);
      }

      continue;
    }

    const desired = desiredBytes(entry.slot);
    // A marked output that differs only by every LF written as CRLF is current (§11).
    const isCurrent = bytes === desired || bytes === desired.replaceAll("\n", "\r\n");

    if (!entry.desired) {
      stale.push(entry.slot.path);
    } else if (!isCurrent) {
      changed.push(entry.slot.path);
    }
  }

  // Symbolic links fail every pass before planning, a link above the scan directory first
  // (§11 "Reject unsafe/symlink output paths").
  let refusal: string[] | undefined;

  if (plan.layout === "linked source") {
    refusal = [source];
  } else if (links.length > 0) {
    refusal = links;
  } else if (refusing.length > 0) {
    refusal = [...new Set(refusing)];
  }

  const synchronized = [...plan.authoring]
    .filter(([, kind]) => kind !== "keep")
    .map(([path]) => path);
  const returned: Record<string, string> = {};

  if (plan.phase === "write") {
    for (const path of synchronized) {
      returned[path] = seedBytes(path);
    }
  }

  // Generated drift reports changed, then missing, then stale (§11 "Angular build/serve entry
  // points and CI"); definitions to synchronize are drift too (§12), with no order promised
  // between them and generated drift, so a check with both may report either.
  const generated = (
    [
      ["changed", changed],
      ["missing", missing],
      ["stale", stale],
    ] as const
  ).find(([, group]) => group.length > 0);
  const reports: Report[] = [];

  if (synchronized.length > 0) {
    reports.push({ kind: "definitions", paths: synchronized });
  }

  if (generated) {
    reports.push({ kind: generated[0], paths: generated[1] });
  }

  // Another writer creates each racing definition after the plan and before the write.
  const before: Record<string, State> = { ...initial };

  for (const [path, kind] of plan.authoring) {
    if (kind === "race") {
      before[path] = { bytes: racerBytes, mtime: "new" };
    }
  }

  // A complete write creates a seed only where no file exists yet, synchronizes the other
  // definitions, writes the generated files with LF and deletes stale ones (§11, §12). A raced
  // seed fails with EEXIST and keeps the other writer's file.
  const written: Record<string, State> = { ...before };
  const isRaced = [...plan.authoring.values()].includes("race");

  for (const [path, kind] of plan.authoring) {
    if (kind !== "keep" && kind !== "race") {
      written[path] = { bytes: seedBytes(path), mtime: "new" };
    }
  }

  for (const path of [...changed, ...missing]) {
    written[path] = {
      bytes: desiredBytes(slots.find((slot) => slot.path === path)!),
      mtime: "new",
    };
  }

  for (const path of stale) {
    written[path] = "absent";
  }

  // A write creates the directories of the outputs it creates, and nothing else (§11).
  const after = inventory(plan, written);
  // The next pass of the same final inputs writes nothing: every file keeps the time the driver
  // stamped on it after the write (§11 "Do not rewrite byte-identical outputs").
  const rerun: Record<string, State> = {};

  for (const [path, state] of Object.entries(after)) {
    rerun[path] = typeof state === "object" ? { bytes: state.bytes, mtime: "kept" } : state;
  }

  return {
    refusal,
    initial: inventory(plan, initial),
    reports,
    drift: { changed, missing, stale },
    writeError: isRaced ? "EEXIST" : null,
    written: after,
    raced: isRaced ? inventory(plan, before) : null,
    rerun,
    returned,
  };
}

/**
 * The plan without what the model refuses: a write history in the writes oracle is an accepted
 * one, so no link stands above the scan directory or at `node_modules`, nothing stands where the
 * pass can't inspect, and generation desires no bytes where an unowned file or a directory
 * stands, or below a regular file.
 */
export function accepted(plan: FilesPlan): FilesPlan {
  const layout = plan.layout === "linked source" ? "plain" : plan.layout;
  const dependencies = plan.dependencies === "linked" ? "inside" : plan.dependencies;
  const entries = plan.entries.map((entry) => {
    const isBelowFile = layout === "file at .new" && entry.slot.path.startsWith(`${newDirectory}/`);

    // Nothing the pass looks at stands where it can't inspect.
    if (plan.lstat === "denied" && entry.slot.path.startsWith(`${deniedDirectory}/`)) {
      return { ...entry, content: "absent" as const, desired: false };
    }

    if (isBelowFile) {
      return { ...entry, desired: false };
    }

    if (!entry.desired || entry.content === "absent") {
      return entry;
    }

    const isFile = (labels as readonly string[]).includes(entry.content);
    const isOwned =
      isFile && owned(entry, fileBytes(entry.slot, entry.content as Label), plan.mode);

    return isOwned ? entry : { ...entry, desired: false };
  });

  return { ...plan, layout, dependencies, entries };
}

const fixedTime = 1_700_000_000;
let sequence = 0;

/**
 * Every entry below the workspace root, by workspace path: a link as a link, never followed, a
 * directory as a directory, and a file with its bytes and whether its modification time is still
 * the one the history set; anything else as its own kind, which no model predicts.
 */
async function snapshot(root: string): Promise<Record<string, State>> {
  const disk: Record<string, State> = {};

  async function visit(directory: string, prefix: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      const native = resolve(directory, entry.name);

      if (entry.isSymbolicLink()) {
        disk[path] = "link";
      } else if (entry.isDirectory()) {
        disk[path] = "directory";
        await visit(native, `${path}/`);
      } else if (entry.isFile()) {
        const info = await lstat(native, { bigint: true });
        const isKept = info.mtimeNs === BigInt(fixedTime) * 1_000_000_000n;

        disk[path] = { bytes: await readFile(native, "utf8"), mtime: isKept ? "kept" : "new" };
      } else {
        disk[path] = { bytes: "<special file>", mtime: "new" };
      }
    }
  }

  await visit(root, "");

  return Object.fromEntries(Object.entries(disk).sort(([x], [y]) => (x < y ? -1 : 1)));
}

/**
 * Makes `lstat` report the history's errors for every module that imports it, until the
 * returned function restores it: Windows' ENOENT where POSIX reports ENOTDIR below a regular
 * file, or EACCES for every path below `denied`. A simulation of those error codes, not of a
 * Windows filesystem or a permission model.
 */
function simulateLstat(kind: Lstat, denied: string): () => void {
  if (kind === "native") {
    return () => {};
  }

  const promises = fsp as { lstat: typeof fsp.lstat };
  const original = promises.lstat;

  promises.lstat = (async (...args: Parameters<typeof original>) => {
    const path = String(args[0]);

    if (kind === "denied" && path.startsWith(`${denied}${sep}`)) {
      throw Object.assign(new Error(`EACCES: permission denied, lstat '${path}'`), {
        code: "EACCES",
        syscall: "lstat",
        path,
      });
    }

    try {
      return await original(...args);
    } catch (error) {
      const failure = error as NodeJS.ErrnoException;

      if (kind !== "windows" || failure.code !== "ENOTDIR") {
        throw error;
      }

      throw Object.assign(
        new Error(failure.message.replace("ENOTDIR: not a directory", "ENOENT: no such file")),
        { code: "ENOENT", syscall: failure.syscall, path: failure.path },
      );
    }
  }) as typeof original;
  syncBuiltinESMExports();

  return () => {
    promises.lstat = original;
    syncBuiltinESMExports();
  };
}

// A message with the workspace written as "<root>" and "/" separators, so the check can find
// the paths it names on every platform.
function message(error: unknown, root: string): string {
  const text = error instanceof Error ? error.message : String(error);

  return text.replaceAll(root, "<root>").replaceAll(sep, "/");
}

/**
 * Runs one history on a fresh disposable workspace and records what the pass reported and left
 * on disk: the refusal, the check's report, the stopped pass's writes or the write's failure, and
 * after a write, a check and a second write of the same plan.
 */
export async function drive(
  plan: FilesPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  await mkdir(scratch, { recursive: true });

  const root = await mkdtemp(resolve(scratch, `${process.pid}-${++sequence}-`));
  const native = (path: string) => resolve(root, ...path.split("/"));
  const initial = logicalDisk(plan);

  // Runs one pass with the history's lstat errors, and the platform's again before the driver
  // looks at the disk, also when the pass throws.
  async function inPass<T>(run: () => T | Promise<T>): Promise<T> {
    const restore = simulateLstat(plan.lstat, native(deniedDirectory));

    try {
      return await run();
    } finally {
      restore();
    }
  }

  try {
    if (plan.layout === "linked source") {
      const target = native(`outside/${source}`);

      await mkdir(target, { recursive: true });
      await symlink(target, native(source), "dir");
    }

    for (const directory of recordDirectories.slice(0, 3)) {
      await mkdir(native(directory), { recursive: true });
    }

    if (plan.layout !== "no output") {
      await mkdir(native(output), { recursive: true });
    }

    if (plan.dependencies !== "none") {
      await mkdir(native(dependencyPackage), { recursive: true });
      await writeFile(native(`${dependencyPackage}/index.d.ts`), "export {};\n");
      await utimes(native(`${dependencyPackage}/index.d.ts`), fixedTime, fixedTime);

      if (plan.dependencies === "inside") {
        await mkdir(native(modules), { recursive: true });
        await symlink(native(dependencyPackage), native(dependencyLink), "dir");
      } else {
        await symlink(native(store), native(modules), "dir");
      }
    }

    for (const [path, state] of Object.entries(initial)) {
      if (state === "absent") {
        continue;
      }

      await mkdir(dirname(native(path)), { recursive: true });

      if (state === "directory") {
        await mkdir(native(path));
      } else if (state === "link") {
        await symlink(native("outside/target.ts"), native(path), "file");
      } else {
        await writeFile(native(path), state.bytes);
        await utimes(native(path), fixedTime, fixedTime);
      }
    }

    const desired = new Map<string, string>();

    for (const entry of plan.entries) {
      if (entry.desired) {
        desired.set(native(entry.slot.path), desiredBytes(entry.slot));
      }
    }

    const isLaunch = plan.mode === "router-and-launch";
    // The globals each generator passes: the Router's generate, and Launch's runGeneration.
    let globals = [native(`${output}/routes.generated.ts`)];

    if (isLaunch) {
      globals = [
        "routes.generated.ts",
        "server.generated.ts",
        "redirects.generated.ts",
        "context.generated.d.ts",
      ].map((name) => native(`${output}/${name}`));
    }

    async function plan_() {
      const discovered = await walk(native(scan));
      const outputs = await walk(native(output));

      if (isLaunch) {
        return planOutputs(desired, [...discovered, ...outputs], globals, "router-and-launch");
      }

      return planOutputs(desired, discovered, globals);
    }

    let planned;

    try {
      planned = await inPass(plan_);
    } catch (error) {
      observe("refusal", message(error, root));
      observe("disk", await snapshot(root));

      return;
    }

    observe("refusal", null);

    const authored = new Map<string, string>();
    const seeds = new Set<string>();

    for (const [path, kind] of plan.authoring) {
      if (kind === "keep") {
        continue;
      }

      authored.set(native(path), seedBytes(path));

      // A definition the pass found missing is a seed, as generate computes it.
      if (initial[path] === "absent") {
        seeds.add(native(path));
      }
    }

    const definitions = plan.mode === "router" ? { authored, seeds } : undefined;

    // What publish reports it wrote: workspace paths with their bytes.
    const returned = (value: unknown) => {
      if (!(value instanceof Map)) {
        return typeof value;
      }

      const entries = [...value].map(([path, bytes]) => [
        relative(root, path).split(sep).join("/"),
        bytes,
      ]);

      entries.sort(([x], [y]) => (x < y ? -1 : 1));

      return Object.fromEntries(entries);
    };

    if (plan.phase === "check") {
      try {
        const result = await inPass(() =>
          publish(planned, { check: true, stopped: () => false }, definitions),
        );

        observe("returned", returned(result));
        observe("check", null);
      } catch (error) {
        observe("check", message(error, root));
      }

      observe("disk", await snapshot(root));

      return;
    }

    if (plan.phase === "stop") {
      const result = await inPass(() =>
        publish(planned, { check: false, stopped: () => true }, definitions),
      );

      observe("returned", returned(result));
      observe("disk", await snapshot(root));

      return;
    }

    for (const [path, kind] of plan.authoring) {
      if (kind === "race") {
        await writeFile(native(path), racerBytes);
      }
    }

    try {
      const result = await inPass(() =>
        publish(planned, { check: false, stopped: () => false }, definitions),
      );

      observe("returned", returned(result));
      observe("write", null);
    } catch (error) {
      observe("write", (error as NodeJS.ErrnoException).code ?? message(error, root));
      observe("disk", await snapshot(root));

      return;
    }

    const after = await snapshot(root);

    observe("disk", after);

    // Every file gets the history's time again, so the rerun's disk shows each file it touched.
    for (const [path, state] of Object.entries(after)) {
      if (typeof state === "object") {
        await utimes(native(path), fixedTime, fixedTime);
      }
    }

    // The next pass of the same final inputs: nothing to synchronize, nothing to report or write.
    let again;

    try {
      again = await inPass(plan_);
      observe("rerun refusal", null);
    } catch (error) {
      observe("rerun refusal", message(error, root));

      return;
    }

    const rerunDefinitions = definitions
      ? { authored: new Map<string, string>(), seeds: new Set<string>() }
      : undefined;

    try {
      await inPass(() => publish(again, { check: true, stopped: () => false }, rerunDefinitions));
      observe("rerun check", null);
    } catch (error) {
      observe("rerun check", message(error, root));
    }

    await inPass(() => publish(again, { check: false, stopped: () => false }, rerunDefinitions));
    observe("rerun disk", await snapshot(root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

// A workspace path as a message spells it, after "<root>/": up to the first space, quote,
// colon, semicolon, comma or bracket.
const pathSpelling = /<root>\/([^\s'"`:;,()[\]]+)/g;

/**
 * Every workspace path a message names, each once and sorted, without a sentence's closing dots.
 * The words around them aren't prescribed (§11 "Diagnostic wording … not prescribed").
 */
export function spelled(text: string): string[] {
  const paths = [...text.matchAll(pathSpelling)].map((match) => match[1].replace(/\.+$/, ""));

  return [...new Set(paths)].sort();
}

/** Read drift labels through the last path line, excluding the paths themselves. */
export function kindsNamed(text: string): DriftKind[] {
  // Advice follows the reported paths. It can mention other kinds of drift.
  const end = text.indexOf("\n", text.lastIndexOf("<root>/"));
  const report = end < 0 ? text : text.slice(0, end);
  const words = report.replaceAll(pathSpelling, "");

  return (["changed", "missing", "stale"] as const).filter((kind) =>
    new RegExp(`\\b${kind}\\b`, "i").test(words),
  );
}

export function at(
  trace: ReadonlyArray<{ checkpoint: string; value: unknown }>,
  checkpoint: string,
) {
  return trace.find((observation) => observation.checkpoint === checkpoint)?.value;
}

/** The index of the slot at a workspace path, for constructed histories. */
export function slotAt(path: string): number {
  const index = slots.findIndex((slot) => slot.path === path);

  if (index < 0) {
    throw new Error(`No slot at ${path}`);
  }

  return index;
}
