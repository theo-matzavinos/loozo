/**
 * The shared grammar, model and driver of the two generated-file oracles: which files a
 * generation pass may change (`generation-ownership.oracle.test.ts`) and what an accepted write
 * and its rerun leave on disk (`generation-writes.oracle.test.ts`). It registers no tests.
 *
 * A history is a small workspace: an output directory `generated`, a scan directory
 * `src/routes` with the record directories `a`, `.b` and `c`, and `.new`, which doesn't exist
 * until a write creates it. Its layout is plain, or `src` is a symbolic link to a directory
 * outside the workspace, or the output directory doesn't exist yet. Each generated-file location
 * (a slot) is absent, a directory, a
 * symbolic link to a file outside the workspace, or a file labelled by where its ownership
 * marker sits and what surrounds it; generation desires its own bytes at some slots; each of two
 * editable declarations is kept, edited, seeded, or seeded while another writer creates it. The
 * pass runs in Router or Launch mode, as a check, a stopped write or a write.
 *
 * The model reads only those labels and the documented markers (SPEC §11 "Ownership and
 * filesystem effects", §12 "Editable filesystem definitions", Launch SPEC "Generation and
 * builders"). It never asks production which file is owned. The driver lists the two
 * directories with `walk`, as discovery and both generators do, plans with `planOutputs` with
 * the inventory and globals the Router's `generate` or Launch's `runGeneration` passes, and
 * publishes with `publish`, observing every refusal and the disk: each tracked path's entry kind,
 * bytes and whether its modification time is still the one the history set.
 */
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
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
export const scan = "src/routes";
const recordDirectories = [`${scan}/a`, `${scan}/.b`, `${scan}/c`, `${scan}/.new`] as const;

/** A generated-file location: in the output directory or a scan directory. */
export interface Slot {
  readonly path: string;
  readonly name: string;
  readonly place: "output" | "scan";
}

export const slots: readonly Slot[] = [
  ...[
    "routes.generated.ts",
    "destinations.generated.ts",
    "server.generated.ts",
    "redirects.generated.ts",
    "context.generated.d.ts",
    "rpc.generated.ts",
    "route.generated.ts",
  ].map((name) => ({ path: `${output}/${name}`, name, place: "output" as const })),
  ...recordDirectories.flatMap((directory) =>
    ["route.generated.ts", "destination.generated.ts", "children.generated.ts"].map((name) => ({
      path: `${directory}/${name}`,
      name,
      place: "scan" as const,
    })),
  ),
  { path: `${scan}/a/rpc.generated.ts`, name: "rpc.generated.ts", place: "scan" },
];

const declarations = [`${scan}/a/route.ts`, `${scan}/.b/route.ts`] as const;
// Unrelated content next to every generated location: generation never changes it (§11).
const unrelated = [
  `${output}/keep.txt`,
  `${scan}/a/page.ts`,
  `${scan}/a/notes.txt`,
  `${scan}/.b/notes.txt`,
  `${scan}/c/notes.txt`,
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
] as const;
type Label = (typeof labels)[number];
export type Content = Label | "absent" | "directory" | "link";
export const allContents: readonly Content[] = [...labels, "absent", "directory", "link"];
type Authoring = "keep" | "edit" | "seed" | "race";
export type Layout = "plain" | "linked source" | "no output";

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
        arbitrary: fc.constantFrom<Layout>("linked source", "no output"),
        weight: 3,
      },
    ),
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
}

// Legality: one entry per slot; generation desires bytes only at a current name in its own
// place, Launch's two current outputs only in Launch mode (§11 "Generated product", Launch SPEC);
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
      (slot.place === "scan" && !slot.name.startsWith("rpc")) ||
      slot.name === "routes.generated.ts" ||
      (history.mode === "router-and-launch" &&
        (slot.name === "server.generated.ts" || slot.name === "redirects.generated.ts"));
    let content = drawn.content;

    const isGone =
      slot.path.startsWith(`${scan}/.new/`) ||
      (history.layout === "no output" && slot.place === "output");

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

/** The bytes generation desires at a slot: LF, with its marker at home (§11). */
export function desiredBytes(slot: Slot): string {
  return withMarker(
    marker(slot.name),
    `export const slot = ${JSON.stringify(slot.path)};\n`,
    home(slot.name),
  );
}

/** The bytes a history puts at a slot for a file label. */
export function fileBytes(slot: Slot, label: Label): string {
  const where = home(slot.name);
  const other = where === "first" ? "last" : "first";
  const body = `export const slot = ${JSON.stringify(slot.path)};\n`;
  const desired = desiredBytes(slot);
  // Another generated file's marker: ownership is per exact name.
  const foreign = routerMarker(
    slot.name === "children.generated.ts" ? "routes.generated.ts" : "children.generated.ts",
  );

  switch (label) {
    case "current":
      return desired;
    case "changed":
      return withMarker(marker(slot.name), `${body}// edited\n`, where);
    case "crlf":
      return desired.replaceAll("\n", "\r\n");
    case "mixed":
      return desired.replace("\n", "\r\n");
    case "trailing":
      return `${desired}\n\n`;
    case "unmarked":
      return `// mine\n${body}`;
    case "almost":
      return withMarker(`${marker(slot.name)} extra`, body, where);
    case "flipped":
      return withMarker(marker(slot.name), body, other);
    case "foreign":
      return withMarker(foreign, body, where);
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
  /** The paths a check reports, highest priority first; empty when the check passes. */
  readonly reported: readonly string[];
  readonly drift: {
    readonly changed: readonly string[];
    readonly missing: readonly string[];
    readonly stale: readonly string[];
  };
  /** The write's failure code, or null. */
  readonly writeError: string | null;
  readonly written: Readonly<Record<string, State>>;
  /** The disk after a rerun of the same plan, once every file carried the history's time again. */
  readonly rerun: Readonly<Record<string, State>>;
  /** The definitions a pass that doesn't fail reports it wrote, by path, with their bytes. */
  readonly returned: Readonly<Record<string, string>>;
}

const seedBytes = (path: string) => `// synchronized ${path}\n`;
export const racerBytes = "// another writer\n";

function line(bytes: string, where: "first" | "last"): string | undefined {
  const lines = bytes.split("\n").map((text) => text.replace(/\r$/, ""));

  if (where === "first") {
    return lines[0];
  }

  return [...lines].reverse().find((text) => text !== "");
}

// Ownership (§11 "Ownership and filesystem effects"): the exact marker of the file's own name at
// its position; a first-line `route.generated.ts` marker also owns the retired 0.0.x facade in a
// scan directory but not in the output directory, where Launch mode owns one marked on its last
// line; Launch's names only in Launch mode.
export function owned(entry: Entry, bytes: string, mode: FilesPlan["mode"]): boolean {
  const name = entry.slot.name;
  const isLaunch = launchNames.includes(name);
  const first = line(bytes, "first");
  const last = line(bytes, "last");

  if (isLaunch) {
    return mode === "router-and-launch" && first === marker(name);
  }

  if (entry.slot.place === "output" && name === "route.generated.ts") {
    return mode === "router-and-launch" && last === marker(name);
  }

  if (home(name) === "last") {
    return last === marker(name) || (name === "route.generated.ts" && first === marker(name));
  }

  return first === marker(name);
}

// Whether a pass looks at a slot: generation's own outputs and every global location; a file
// found at a generated name where discovery lists files, the scan directory, and in Launch mode
// also the output directory, whose inventory Launch passes (Launch SPEC; §11 "Ownership").
export function considered(entry: Entry, mode: FilesPlan["mode"]): boolean {
  const isFile = (labels as readonly string[]).includes(entry.content);
  const isLaunch = mode === "router-and-launch";
  const name = entry.slot.name;

  if (entry.desired) {
    return true;
  }

  if (entry.slot.place === "output") {
    if (name === "routes.generated.ts" || name === "destinations.generated.ts") {
      return true;
    }

    if (name === "server.generated.ts" || name === "redirects.generated.ts") {
      return isLaunch;
    }

    if (name === "context.generated.d.ts") {
      return isLaunch;
    }

    return isLaunch && isFile;
  }

  if (name === "rpc.generated.ts") {
    return isLaunch && isFile;
  }

  return isFile;
}

/** The disk a history starts with. */
export function initialDisk(plan: FilesPlan): Record<string, State> {
  const disk: Record<string, State> = {};

  for (const slot of slots) {
    disk[slot.path] = "absent";
  }

  for (const path of unrelated) {
    if (plan.layout !== "no output" || !path.startsWith(`${output}/`)) {
      disk[path] = { bytes: `unrelated ${path}\n`, mtime: "kept" };
    }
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

export function model(plan: FilesPlan): Expected {
  const initial = initialDisk(plan);
  const links = plan.entries.filter((entry) => entry.content === "link").map((e) => e.slot.path);
  const refusing: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  const stale: string[] = [];

  for (const entry of plan.entries) {
    if (!considered(entry, plan.mode)) {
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
    refusal = ["src"];
  } else if (links.length > 0) {
    refusal = links;
  } else if (refusing.length > 0) {
    refusal = refusing;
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

  let reported: string[] = [];

  // Definitions first, then changed, missing and stale (§11 "Angular build/serve entry points
  // and CI", §12).
  for (const group of [synchronized, changed, missing, stale]) {
    if (group.length > 0) {
      reported = group;

      break;
    }
  }

  const written: Record<string, State> = { ...initial };
  let writeError: string | null = null;

  // Another writer creates each racing definition after the plan and before the write.
  for (const [path, kind] of plan.authoring) {
    if (kind === "race") {
      written[path] = { bytes: racerBytes, mtime: "new" };
    }
  }

  // A write publishes definitions first, creating a seed only where no file exists yet, then
  // the generated files with LF, then deletes stale ones (§11, §12 "Write only changed bytes").
  for (const [path, kind] of plan.authoring) {
    if (kind === "race") {
      writeError = "EEXIST";

      break;
    }

    if (kind !== "keep") {
      written[path] = { bytes: seedBytes(path), mtime: "new" };
    }
  }

  if (writeError === null) {
    for (const path of [...changed, ...missing]) {
      written[path] = {
        bytes: desiredBytes(slots.find((slot) => slot.path === path)!),
        mtime: "new",
      };
    }

    for (const path of stale) {
      written[path] = "absent";
    }
  }

  // The next pass of the same final inputs writes nothing: every file keeps the time the driver
  // stamped on it after the write (§11 "Do not rewrite byte-identical outputs").
  const rerun: Record<string, State> = {};

  for (const [path, state] of Object.entries(written)) {
    rerun[path] = typeof state === "object" ? { bytes: state.bytes, mtime: "kept" } : state;
  }

  return {
    refusal,
    initial,
    reported,
    drift: { changed, missing, stale },
    writeError,
    written,
    rerun,
    returned,
  };
}

/**
 * The plan without what the model refuses: a write history in the writes oracle is an accepted
 * one, so no link stands above the scan directory, and generation desires no bytes where an
 * unowned file or a directory stands.
 */
export function accepted(plan: FilesPlan): FilesPlan {
  const layout = plan.layout === "linked source" ? "plain" : plan.layout;
  const entries = plan.entries.map((entry) => {
    if (!entry.desired || entry.content === "absent") {
      return entry;
    }

    const isFile = (labels as readonly string[]).includes(entry.content);
    const isOwned =
      isFile && owned(entry, fileBytes(entry.slot, entry.content as Label), plan.mode);

    return isOwned ? entry : { ...entry, desired: false };
  });

  return { ...plan, layout, entries };
}

/** Every path whose state a history tracks. */
export function tracked(plan: FilesPlan): string[] {
  return Object.keys(initialDisk(plan)).sort();
}

const fixedTime = 1_700_000_000;
let sequence = 0;

async function snapshot(root: string, paths: readonly string[]): Promise<Record<string, State>> {
  const disk: Record<string, State> = {};

  for (const path of paths) {
    const native = resolve(root, ...path.split("/"));
    let info;

    try {
      info = await lstat(native, { bigint: true });
    } catch {
      disk[path] = "absent";

      continue;
    }

    if (info.isSymbolicLink()) {
      disk[path] = "link";
    } else if (info.isDirectory()) {
      disk[path] = "directory";
    } else {
      const bytes = await readFile(native, "utf8");
      const isKept = info.mtimeNs === BigInt(fixedTime) * 1_000_000_000n;

      disk[path] = { bytes, mtime: isKept ? "kept" : "new" };
    }
  }

  return disk;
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
  const paths = tracked(plan);
  const initial = initialDisk(plan);

  try {
    if (plan.layout === "linked source") {
      await mkdir(native("outside/src"), { recursive: true });
      await symlink(native("outside/src"), native("src"), "dir");
    }

    for (const directory of recordDirectories.slice(0, 3)) {
      await mkdir(native(directory), { recursive: true });
    }

    if (plan.layout !== "no output") {
      await mkdir(native(output), { recursive: true });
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
      planned = await plan_();
    } catch (error) {
      observe("refusal", message(error, root));
      observe("disk", await snapshot(root, paths));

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
        observe("returned", returned(publish(planned, true, () => false, authored, seeds)));
        observe("check", null);
      } catch (error) {
        observe("check", message(error, root));
      }

      observe("disk", await snapshot(root, paths));

      return;
    }

    if (plan.phase === "stop") {
      observe("returned", returned(publish(planned, false, () => true, authored, seeds)));
      observe("disk", await snapshot(root, paths));

      return;
    }

    for (const [path, kind] of plan.authoring) {
      if (kind === "race") {
        await writeFile(native(path), racerBytes);
      }
    }

    try {
      observe("returned", returned(publish(planned, false, () => false, authored, seeds)));
      observe("write", null);
    } catch (error) {
      observe("write", (error as NodeJS.ErrnoException).code ?? message(error, root));
      observe("disk", await snapshot(root, paths));

      return;
    }

    const after = await snapshot(root, paths);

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
      again = await plan_();
      observe("rerun refusal", null);
    } catch (error) {
      observe("rerun refusal", message(error, root));

      return;
    }

    try {
      publish(again, true, () => false, new Map(), new Set());
      observe("rerun check", null);
    } catch (error) {
      observe("rerun check", message(error, root));
    }

    publish(again, false, () => false, new Map(), new Set());
    observe("rerun disk", await snapshot(root, paths));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The workspace paths a message names, from `candidates`, each written in full. */
export function named(text: string, candidates: readonly string[]): string[] {
  return candidates.filter((path) => {
    const spelled = `<root>/${path}`;
    let at = text.indexOf(spelled);

    while (at >= 0) {
      const next = text[at + spelled.length];

      if (next === undefined || ["\n", ":", ";", "'"].includes(next)) {
        return true;
      }

      at = text.indexOf(spelled, at + 1);
    }

    return false;
  });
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
