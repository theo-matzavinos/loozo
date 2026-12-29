/**
 * This oracle owns generation's promise about which files a pass may touch: it changes only the
 * generated files it owns, at their exact names, locations and markers, and the filesystem
 * definitions it synchronizes; a refused pass, a check and a stopped pass change nothing; and a
 * check names the drift of the highest priority. It owns the planning and publication helpers
 * both generators share, `planOutputs`, `publish` and `walk` in `src/generation/files.ts`.
 *
 * ```ts
 * // src/routes/a/route.generated.ts holds "// mine" and generation wants a route copy there
 * generate({ check: false }) // → throws naming src/routes/a/route.generated.ts; nothing changes
 * // a changed, a missing and a stale output
 * generate({ check: true }) // → throws naming only the changed one; nothing changes
 * ```
 *
 * The workspace, its labels and the model are `generation-files-oracle.ts`'s. A file at a
 * generated name is owned only when it carries that name's marker, spelled as SPEC §11 spells it,
 * on the line §11 puts it, at a location §11 lists for that name: the global and retired outputs
 * directly in the output directory, and the per-route files (with Launch's retired
 * `rpc.generated.ts` in Launch mode) in the scan tree. A marked file anywhere else, such as
 * another application's output nested in this one's, a route copy kept below the output
 * directory, or a Launch output in the scan tree, is unrelated; the retired forms §11 keeps count
 * at their own locations only; Launch's names count only in Launch mode. From the labels alone
 * the model classifies each slot as current, changed, missing, stale, unrelated or a refusal (a
 * symbolic link, a directory where an output belongs, an unmarked file where generation wants its
 * bytes, a path it looks at but can't inspect); a package manager's dependency link in a real
 * `node_modules` directory is no refusal (§10), but a link at `node_modules` itself is.
 *
 * The law. Generation changes only the files it owns: for every workspace in the grammar, in
 * Router and Launch mode, a pass with a symbolic link in or above its scan or output directory,
 * other than a dependency link in a `node_modules` directory, a regular file where a directory
 * above an output belongs, a directory where an output belongs, an unmarked file where
 * generation wants its bytes, or an output path it can't inspect, is refused, names one such
 * path and no other, and leaves every entry, byte and modification time as it was, whether
 * `lstat` reports ENOTDIR below a regular file, as POSIX does, or ENOENT, as Windows does; a
 * check names exactly the paths of either the definitions it would synchronize or the first
 * non-empty group among the changed outputs, the missing outputs and the stale outputs, names no
 * other kind of drift for them, and changes nothing; a check that passes and a stopped pass report
 * and write nothing; and an accepted write changes no entry but the changed, missing and stale
 * owned outputs, the directories it creates for them and the definitions it synchronizes, and
 * keeps every directory, including one a deletion empties (SPEC §10 "Dependency package-manager
 * links remain valid"; §11 "Ownership and filesystem effects", "Angular build/serve entry points
 * and CI"; §12; Launch SPEC "Generation and builders"; ADR 0007).
 *
 * The driver walks the scan and output directories. Both generators give `planOutputs` the
 * desired files, output directory and scan inventory. The planner selects the global filenames
 * for the mode. In Launch mode the driver also mixes output paths into the inventory to check
 * that cleanup leaves route copies under the output directory alone.
 *
 * The driver calls `publish` after planning succeeds. It records the refusal,
 * the check's message, the stopped pass's writes and every entry in the workspace, found without
 * following a link: its kind, and a file's bytes and whether its modification time is still the
 * one the history set. It finds the paths a message names by their full spelling, and the drift
 * kinds its other words name; the wording around them isn't prescribed (§11).
 *
 * Limits: which slot a refusal names when several qualify (the model allows any of them); the
 * diagnostic words, which §11 leaves open; whether a check with both reports the definitions or
 * the outputs (§11 orders only the outputs; the model allows either); special files and a
 * regular file at the scan or output directory itself, which the grammar doesn't draw; native
 * Windows and real permissions, whose `lstat` errors the driver only simulates (the hosted
 * Windows job runs the rest); an entry another process changes between the plan and the write,
 * but for the racing seed `generation-writes.oracle.test.ts` judges; the exact result of an
 * accepted write and its rerun, which `generation-writes.oracle.test.ts` judges; real discovery,
 * the explicit mode's authored definitions, two real applications and the serve builder's
 * own-write skip, which `generation-cases.mjs` and Launch's generation tests judge; hard links,
 * which are unsupported (§11).
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  at,
  considered,
  drive,
  listed,
  fileBytes,
  historyDraw,
  initialDisk,
  kindsNamed,
  model,
  output,
  owned,
  resolveHistory,
  scan,
  slotAt,
  spelled,
  type Content,
  type FilesHistory,
  type FilesPlan,
  type State,
} from "./generation-files-oracle.js";

const law = "generation changes only the files it owns";
const notFiles: readonly Content[] = ["absent", "directory", "link"];
// The exact marker, off its line or spelled otherwise: a file that carries one is unrelated.
const moved: readonly Content[] = ["pushed", "indented", "spaced", "recased"];

function isFile(content: Content): content is Exclude<Content, "absent" | "directory" | "link"> {
  return !notFiles.includes(content);
}

function reachedStates(plan: FilesPlan): string[] {
  const expected = model(plan);
  const states = new Set<string>();
  const refused = expected.refusal !== undefined;

  if (plan.layout === "linked source") {
    states.add("refused at a symbolic link above the scan directory");
  }

  if (plan.layout === "no output" && !refused) {
    states.add("a pass without an output directory");
  }

  if (plan.dependencies === "inside" && plan.layout !== "linked source") {
    states.add(
      refused ? "refused beside a dependency link" : "an accepted pass with a dependency link",
    );
  }

  if (plan.dependencies === "linked" && plan.layout !== "linked source") {
    states.add("refused at a node_modules link");
  }

  if (plan.lstat === "denied" && !refused) {
    states.add("an accepted pass beside a directory it can't search");
  }

  // A deletion that leaves its directory with no other entry: the directory stays.
  const emptied = expected.drift.stale.some((path) => {
    const directory = path.slice(0, path.lastIndexOf("/") + 1);

    return !Object.keys(expected.written).some((other) => other.startsWith(directory));
  });

  if (!refused && plan.phase === "write" && emptied) {
    states.add("a stale deletion empties its directory");
  }

  for (const entry of plan.entries) {
    if (entry.content === "link" && plan.layout !== "linked source") {
      states.add("refused at a symbolic link");
    }

    if (
      !refused &&
      entry.content === "directory" &&
      entry.slot.name === "destinations.generated.ts"
    ) {
      states.add("a directory at the retired shared file");
    }

    const refusing = expected.refusal?.includes(entry.slot.path);
    const denied = refusing && plan.lstat === "denied" && entry.slot.path.startsWith(`${scan}/.b/`);

    if (refusing && entry.content === "directory") {
      states.add("refused at a directory");
    }

    if (denied && entry.content === "absent") {
      states.add("refused at a missing output it can't inspect");
    }

    if (!isFile(entry.content)) {
      continue;
    }

    const bytes = fileBytes(entry.slot, entry.content);

    if (!refused && !listed(entry.slot, plan.mode) && bytes.includes("// @loozo")) {
      states.add("a marked file at a location generation doesn't own");

      if (entry.slot.place === "nested") {
        states.add("a marked file in another application's output directory");
      } else if (entry.slot.place === "output") {
        states.add("an unlisted marked file directly in the output directory");
      } else {
        states.add("a marked output name in the scan tree");
      }
    }

    // A current route copy kept below the output directory belongs to whoever copied it.
    if (
      !refused &&
      plan.mode === "router-and-launch" &&
      entry.slot.place !== "scan" &&
      entry.slot.name === "route.generated.ts" &&
      (entry.content === "current" || entry.content === "crlf")
    ) {
      states.add("a current route copy below the output directory in Launch mode");
    }
    const isConsidered = considered(entry, plan.mode);
    const isOwned = owned(entry, bytes, plan.mode);

    if (entry.content === "crlf" && entry.desired && isOwned) {
      states.add("a CRLF checkout of a current output");
    }

    if (
      entry.slot.place === "scan" &&
      entry.slot.name === "route.generated.ts" &&
      entry.content === "flipped"
    ) {
      states.add("a retired route facade in a scan directory");
    }

    // 0.0.x's facade counted only beside declarations, so a copy in the output directory is unrelated.
    if (
      !refused &&
      entry.slot.place === "output" &&
      entry.slot.name === "route.generated.ts" &&
      entry.content === "flipped"
    ) {
      states.add("a retired route facade in the output directory");
    }

    if (plan.mode === "router" && entry.content === "current" && /launch/.test(bytes)) {
      states.add("a Launch output in Router mode");
    }

    if (plan.mode === "router-and-launch" && isConsidered && isOwned && /launch/.test(bytes)) {
      states.add("a Launch output in Launch mode");
    }

    if (!refused && plan.phase === "write" && isConsidered && !isOwned && !entry.desired) {
      states.add("a write next to an unowned file at a generated name");

      if (moved.includes(entry.content)) {
        states.add(`a write next to a ${entry.content} marker`);
      }
    }

    if (
      !refused &&
      plan.mode === "router-and-launch" &&
      entry.slot.name === "rpc.generated.ts" &&
      entry.slot.place === "scan" &&
      isConsidered &&
      isOwned
    ) {
      states.add("Launch's retired rpc file beside a route");
    }

    if (
      !refused &&
      plan.mode === "router-and-launch" &&
      entry.slot.path === `${output}/context.generated.d.ts` &&
      isOwned
    ) {
      states.add("Launch's retired context file in the output directory");
    }

    if (refusing && entry.desired && !isOwned) {
      states.add("refused at an unmarked collision");

      if (denied) {
        states.add("refused at an unmarked collision it can't inspect");
      }
    }

    if (denied && !entry.desired && isOwned) {
      states.add("refused at a stale output it can't inspect");
    }

    if (refused && entry.desired && moved.includes(entry.content)) {
      states.add("refused at a moved, indented, spaced or recased marker");
    }
  }

  if (refused && expected.refusal?.includes(`${scan}/.new`)) {
    states.add(
      plan.lstat === "windows"
        ? "refused below a regular file, with Windows' lstat errors"
        : "refused below a regular file",
    );
  }

  const intoMissing = plan.entries.some(
    (entry) => entry.desired && entry.slot.path.startsWith(`${scan}/.new/`),
  );

  if (!refused && plan.phase === "write" && intoMissing) {
    states.add(
      plan.lstat === "windows"
        ? "a write into a missing directory, with Windows' lstat errors"
        : "a write into a missing directory",
    );
  }

  if (!refused && plan.phase === "check") {
    const kinds = expected.reports.map((report) => report.kind);

    if (kinds.length === 0) {
      states.add("a check that passes");
    }

    for (const kind of kinds) {
      states.add(
        kind === "definitions"
          ? "a check reporting definitions"
          : `a check reporting ${kind} outputs`,
      );
    }

    if (kinds.length === 2) {
      states.add("a check with definitions and generated drift");
    }

    const { changed, missing, stale } = expected.drift;

    if ([changed, missing, stale].filter((paths) => paths.length > 0).length >= 2) {
      states.add("a check with competing drift");
    }
  }

  if (!refused && plan.phase === "stop" && expected.reports.length > 0) {
    states.add("a stopped pass with drift");
  }

  return [...states];
}

// The entries an accepted write may change: owned drift, the directories it creates for it and
// the definitions it synchronizes.
function permitted(plan: FilesPlan): Set<string> {
  const expected = model(plan);
  const synchronized = [...plan.authoring]
    .filter(([, kind]) => kind !== "keep")
    .map(([path]) => path);
  const { changed, missing, stale } = expected.drift;
  const created = Object.keys(expected.written).filter(
    (path) => expected.written[path] === "directory" && expected.initial[path] === undefined,
  );

  return new Set([...changed, ...missing, ...stale, ...synchronized, ...created]);
}

const slot = (path: string, content: Content, desired: boolean) => ({
  slot: slotAt(path),
  content,
  desired,
});

oracleProperty({
  id: "generation changes only the files it owns",
  law: {
    statement:
      "For every workspace in the grammar, in Router and Launch mode, a pass with a symbolic link in or above its scan or output directory, other than a dependency link in a node_modules directory, a regular file where a directory above an output belongs, a directory where an output belongs, an unmarked file where generation wants its bytes, or an output path it can't inspect, is refused, names one such path and no other, and leaves every entry, byte and modification time as it was, whatever lstat reports below a regular file; a check names exactly the paths of either the definitions it would synchronize or the first non-empty group among the changed, the missing and the stale outputs, names no other kind of drift for them, and changes nothing; a check that passes and a stopped pass report and write nothing; and an accepted write changes no entry but the changed, missing and stale owned outputs, the directories it creates for them and the definitions it synchronizes, and keeps every directory. An output is owned only at a location §11 lists for its name: the global and retired outputs directly in the output directory, and the per-route files and Launch's retired rpc.generated.ts in the scan tree; a marked file anywhere else is unrelated.",
    authority:
      'SPEC §10 ("Dependency package-manager links remain valid"); SPEC §11 "Ownership and filesystem effects" (exact markers and locations, the retired forms, Launch mode, "Never overwrite an unmarked expected-path collision", "Reject unsafe/symlink output paths", "A failed preflight must leave all previous output bytes unchanged") and "Angular build/serve entry points and CI" ("check is read-only", "changed, then missing, then stale", "Diagnostic wording … not prescribed"); SPEC §12; Launch SPEC "Generation and builders"; ADR 0007.',
    limits:
      "Which path a refusal names when several qualify; diagnostic wording; whether a check with both reports definitions or outputs first; special files (FIFOs, sockets, devices) and a regular file at the scan or output directory itself, which the grammar doesn't draw; native Windows and real permissions, whose lstat errors are simulated; an entry another process changes between the plan and the write (a racing seed is generation-writes.oracle.test.ts's); the exact result of an accepted write and its rerun (generation-writes.oracle.test.ts); real discovery, explicit-mode definitions, two real applications and serve's own-write skip (generation-cases.mjs, Launch's generation tests); hard links, which are unsupported.",
  },
  owns: [
    "src/generation/files.ts#planOutputs",
    "src/generation/files.ts#publish",
    "src/generation/files.ts#walk",
  ],
  histories: {
    arbitrary: historyDraw(["check", "stop", "write"]),
    runs: 100,
    fixedSeeds: [1],
    states: [
      "refused at a symbolic link",
      "refused at a symbolic link above the scan directory",
      "a pass without an output directory",
      "refused at a directory",
      "refused at an unmarked collision",
      "a directory at the retired shared file",
      "a CRLF checkout of a current output",
      "a retired route facade in a scan directory",
      "a retired route facade in the output directory",
      "a Launch output in Router mode",
      "a Launch output in Launch mode",
      "a write next to an unowned file at a generated name",
      "a check that passes",
      "a check reporting definitions",
      "a check reporting changed outputs",
      "a check reporting missing outputs",
      "a check reporting stale outputs",
      "a check with competing drift",
      "a check with definitions and generated drift",
      "a stopped pass with drift",
      "a marked file at a location generation doesn't own",
      "an accepted pass with a dependency link",
      "refused beside a dependency link",
      "refused below a regular file",
      "refused below a regular file, with Windows' lstat errors",
      "a write into a missing directory",
      "a write into a missing directory, with Windows' lstat errors",
      "refused at a moved, indented, spaced or recased marker",
      "a write next to a pushed marker",
      "a write next to a indented marker",
      "a write next to a spaced marker",
      "a write next to a recased marker",
      "refused at a node_modules link",
      "an accepted pass beside a directory it can't search",
      "a stale deletion empties its directory",
      "a marked file in another application's output directory",
      "an unlisted marked file directly in the output directory",
      "a marked output name in the scan tree",
      "a current route copy below the output directory in Launch mode",
      "Launch's retired rpc file beside a route",
      "Launch's retired context file in the output directory",
      "refused at an unmarked collision it can't inspect",
      "refused at a missing output it can't inspect",
      "refused at a stale output it can't inspect",
    ],
    constructed: [
      {
        name: "a check with changed, missing and stale outputs",
        enters: ["a check reporting changed outputs", "a check with competing drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/c/destination.generated.ts`, "trailing", true),
            slot(`${scan}/c/children.generated.ts`, "absent", true),
            slot(`${scan}/.b/destination.generated.ts`, "current", false),
          ],
        }),
      },
      {
        name: "a check with a definition to seed and changed outputs",
        enters: [
          "a check reporting definitions",
          "a check with competing drift",
          "a check with definitions and generated drift",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "check",
          a: "seed",
          b: "keep",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "trailing", true),
            slot("generated/destinations.generated.ts", "current", false),
          ],
        }),
      },
      {
        name: "a check with missing and stale outputs",
        enters: ["a check reporting missing outputs", "a check with competing drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot("generated/server.generated.ts", "absent", true),
            slot(`${scan}/a/rpc.generated.ts`, "current", false),
            slot(`${scan}/a/children.generated.ts`, "crlf", true),
            // Not a location §11 lists for it: someone else's, kept.
            slot("generated/rpc.generated.ts", "current", false),
          ],
        }),
      },
      {
        name: "a check with stale outputs only",
        enters: ["a check reporting stale outputs", "a retired route facade in a scan directory"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/c/route.generated.ts`, "flipped", false),
            slot(`${scan}/.b/children.generated.ts`, "mixed", false),
          ],
        }),
      },
      {
        name: "a check over a CRLF checkout that passes",
        enters: ["a check that passes", "a CRLF checkout of a current output"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot("generated/routes.generated.ts", "crlf", true),
            slot(`${scan}/a/destination.generated.ts`, "crlf", true),
            slot(`${scan}/c/children.generated.ts`, "current", true),
          ],
        }),
      },
      {
        name: "a write refused at a symbolic link",
        enters: ["refused at a symbolic link"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          phase: "write",
          slots: [
            slot(`${scan}/.b/children.generated.ts`, "link", false),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a write refused at a directory where an output belongs",
        enters: ["refused at a directory"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "seed",
          slots: [
            slot("generated/routes.generated.ts", "directory", false),
            slot(`${scan}/c/route.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a write refused at unmarked and almost-marked collisions",
        enters: ["refused at an unmarked collision"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "edit",
          slots: [
            slot(`${scan}/a/destination.generated.ts`, "almost", true),
            slot(`${scan}/c/children.generated.ts`, "unmarked", true),
            slot(`${scan}/.b/route.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a Router write next to Launch outputs, a retired directory and unowned files",
        enters: [
          "a Launch output in Router mode",
          "a directory at the retired shared file",
          "a write next to an unowned file at a generated name",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot("generated/server.generated.ts", "current", false),
            slot("generated/destinations.generated.ts", "directory", false),
            slot(`${scan}/a/children.generated.ts`, "foreign", false),
            slot(`${scan}/c/destination.generated.ts`, "flipped", false),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a Launch write with retired Launch outputs and a route facade in the output directory",
        enters: [
          "a Launch output in Launch mode",
          "a retired route facade in the output directory",
          "a marked file at a location generation doesn't own",
          "an unlisted marked file directly in the output directory",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase: "write",
          a: "keep",
          b: "edit",
          slots: [
            slot("generated/context.generated.d.ts", "current", false),
            slot("generated/route.generated.ts", "flipped", false),
            slot(`${scan}/a/rpc.generated.ts`, "changed", false),
            slot("generated/redirects.generated.ts", "absent", true),
          ],
        }),
      },
      {
        name: "a check refused at a symbolic link above the scan directory",
        enters: ["refused at a symbolic link above the scan directory"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          mode: "router",
          phase: "check",
          layout: "linked source",
          dependencies: "none",
          lstat: "native",
          slots: [slot(`${scan}/a/route.generated.ts`, "changed", true)],
        }),
      },
      {
        name: "a check without an output directory",
        enters: ["a pass without an output directory", "a check reporting missing outputs"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          mode: "router-and-launch",
          phase: "check",
          layout: "no output",
          dependencies: "none",
          lstat: "native",
          slots: [slot(`${output}/routes.generated.ts`, "absent", true)],
        }),
      },
      {
        name: "a stopped pass with drift",
        enters: ["a stopped pass with drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "stop",
          a: "seed",
          b: "edit",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/.new/children.generated.ts`, "absent", true),
            slot("generated/destinations.generated.ts", "current", false),
          ],
        }),
      },
      {
        name: "a Launch write beside marked files at locations generation doesn't own",
        enters: [
          "a marked file at a location generation doesn't own",
          "a Launch output in Launch mode",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/a/routes.generated.ts`, "current", false),
            slot(`${scan}/a/destinations.generated.ts`, "current", false),
            slot(`${output}/nested/routes.generated.ts`, "current", false),
            slot(`${output}/nested/destinations.generated.ts`, "crlf", false),
            slot(`${output}/destinations.generated.ts`, "current", false),
            slot(`${output}/routes.generated.ts`, "changed", true),
            slot(`${output}/server.generated.ts`, "changed", true),
            slot(`${output}/rpc.generated.ts`, "current", false),
          ],
        }),
      },
      {
        name: "a Router check beside marked files at locations generation doesn't own",
        enters: [
          "a marked file at a location generation doesn't own",
          "a check reporting stale outputs",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/a/routes.generated.ts`, "current", false),
            slot(`${scan}/a/destinations.generated.ts`, "current", false),
            slot(`${output}/nested/routes.generated.ts`, "current", false),
            slot(`${output}/destinations.generated.ts`, "current", false),
            slot(`${output}/routes.generated.ts`, "current", true),
          ],
        }),
      },
      {
        name: "a write with a dependency link below the scan directory",
        enters: ["an accepted pass with a dependency link"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "inside",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/c/children.generated.ts`, "current", false),
          ],
        }),
      },
      {
        name: "a check refused at a symbolic link beside a dependency link",
        enters: ["refused beside a dependency link", "refused at a symbolic link"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "inside",
          lstat: "native",
          mode: "router-and-launch",
          phase: "check",
          slots: [
            slot(`${scan}/c/route.generated.ts`, "link", false),
            slot(`${output}/routes.generated.ts`, "changed", true),
          ],
        }),
      },
      ...(["native", "windows"] as const).flatMap((lstat) =>
        (["check", "write"] as const).map((phase) => ({
          name: `a ${phase} refused below a regular file, with ${lstat} lstat errors`,
          enters: [
            lstat === "windows"
              ? "refused below a regular file, with Windows' lstat errors"
              : "refused below a regular file",
          ],
          build: (h: FilesHistory): FilesHistory => ({
            ...h,
            layout: "file at .new",
            dependencies: "none",
            lstat,
            mode: "router",
            phase,
            a: "seed",
            b: "edit",
            slots: [
              slot(`${scan}/.new/route.generated.ts`, "absent", true),
              slot(`${scan}/a/route.generated.ts`, "changed", true),
              slot(`${scan}/c/children.generated.ts`, "current", false),
            ],
          }),
        })),
      ),
      ...(["native", "windows"] as const).map((lstat) => ({
        name: `a write into a missing directory, with ${lstat} lstat errors`,
        enters: [
          lstat === "windows"
            ? "a write into a missing directory, with Windows' lstat errors"
            : "a write into a missing directory",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat,
          mode: "router",
          phase: "write",
          a: "seed",
          b: "edit",
          slots: [
            slot(`${scan}/.new/route.generated.ts`, "absent", true),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/c/children.generated.ts`, "current", false),
          ],
        }),
      })),
      {
        name: "a write beside moved, indented, spaced and recased markers",
        enters: [
          "a write next to a pushed marker",
          "a write next to a indented marker",
          "a write next to a spaced marker",
          "a write next to a recased marker",
          "a write next to an unowned file at a generated name",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${output}/routes.generated.ts`, "pushed", false),
            slot(`${scan}/a/children.generated.ts`, "pushed", false),
            slot(`${scan}/c/destination.generated.ts`, "pushed", false),
            slot(`${scan}/.b/children.generated.ts`, "indented", false),
            slot(`${scan}/a/destination.generated.ts`, "spaced", false),
            slot(`${scan}/c/children.generated.ts`, "spaced", false),
            slot(`${scan}/.b/destination.generated.ts`, "recased", false),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
          ],
        }),
      },
      ...(["pushed", "indented", "spaced", "recased"] as const).map((content) => ({
        name: `a write refused at a ${content} marker`,
        enters: ["refused at a moved, indented, spaced or recased marker"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "seed",
          b: "keep",
          slots: [
            slot(`${scan}/c/children.generated.ts`, content, true),
            slot(`${scan}/a/destination.generated.ts`, content, true),
          ],
        }),
      })),
      ...(["check", "write"] as const).map((phase) => ({
        name: `a Launch ${phase} beside another application's outputs and misplaced marked files`,
        enters: [
          "a marked file in another application's output directory",
          "an unlisted marked file directly in the output directory",
          "a marked output name in the scan tree",
          "Launch's retired rpc file beside a route",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase,
          a: "keep",
          b: "keep",
          slots: [
            slot(`${output}/nested/server.generated.ts`, "current", false),
            slot(`${output}/nested/destination.generated.ts`, "current", false),
            slot(`${output}/children.generated.ts`, "current", false),
            slot(`${output}/rpc.generated.ts`, "current", false),
            slot(`${scan}/a/server.generated.ts`, "current", false),
            slot(`${scan}/a/context.generated.d.ts`, "current", false),
            slot(`${scan}/a/rpc.generated.ts`, "current", false),
            slot(`${output}/routes.generated.ts`, "current", true),
          ],
        }),
      })),
      ...(["check", "write"] as const).map((phase) => ({
        name: `a Launch ${phase} beside current route copies below the output directory`,
        enters: ["a current route copy below the output directory in Launch mode"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase,
          a: "keep",
          b: "keep",
          slots: [
            slot(`${output}/route.generated.ts`, "current", false),
            slot(`${output}/nested/route.generated.ts`, "crlf", false),
            slot(`${output}/nested/routes.generated.ts`, "current", false),
            slot(`${scan}/c/route.generated.ts`, "current", false),
            slot(`${output}/routes.generated.ts`, "current", true),
          ],
        }),
      })),
      {
        name: "a Router write beside misplaced marked files",
        enters: [
          "a marked file in another application's output directory",
          "an unlisted marked file directly in the output directory",
          "a marked output name in the scan tree",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${output}/nested/children.generated.ts`, "current", false),
            slot(`${output}/destination.generated.ts`, "current", false),
            slot(`${output}/server.generated.ts`, "current", false),
            slot(`${scan}/a/routes.generated.ts`, "current", false),
            slot(`${scan}/a/rpc.generated.ts`, "current", false),
            slot(`${scan}/.b/children.generated.ts`, "current", false),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a Launch write that cleans its retired and stale outputs where it wrote them",
        enters: [
          "Launch's retired rpc file beside a route",
          "Launch's retired context file in the output directory",
          "a stale deletion empties its directory",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router-and-launch",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${output}/destinations.generated.ts`, "current", false),
            slot(`${output}/context.generated.d.ts`, "crlf", false),
            slot(`${output}/redirects.generated.ts`, "current", false),
            slot(`${scan}/a/rpc.generated.ts`, "changed", false),
            slot(`${scan}/c/children.generated.ts`, "current", false),
            slot(`${scan}/.b/route.generated.ts`, "flipped", false),
            slot(`${output}/routes.generated.ts`, "changed", true),
          ],
        }),
      },
      {
        name: "a write that deletes the only entry of its directory",
        enters: ["a stale deletion empties its directory"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "none",
          lstat: "native",
          mode: "router",
          phase: "write",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/c/destination.generated.ts`, "current", false),
            slot(`${scan}/a/route.generated.ts`, "changed", true),
          ],
        }),
      },
      ...(["check", "write"] as const).map((phase) => ({
        name: `a ${phase} refused at a node_modules link`,
        enters: ["refused at a node_modules link"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "linked",
          lstat: "native",
          mode: phase === "check" ? "router-and-launch" : "router",
          phase,
          a: "seed",
          b: "edit",
          slots: [slot(`${scan}/a/route.generated.ts`, "changed", true)],
        }),
      })),
      ...(["check", "write"] as const).flatMap((phase) =>
        (
          [
            ["unmarked", true, "an unmarked collision"],
            ["absent", true, "a missing output"],
            ["current", false, "a stale output"],
          ] as const
        ).map(([content, desired, description]) => ({
          name: `a ${phase} refused at ${description} it can't inspect`,
          enters: [`refused at ${description} it can't inspect`],
          build: (h: FilesHistory): FilesHistory => ({
            ...h,
            layout: "plain",
            dependencies: "none",
            lstat: "denied",
            mode: "router",
            phase,
            a: "seed",
            b: "edit",
            slots: [
              slot(`${scan}/.b/destination.generated.ts`, content, desired),
              slot(`${scan}/a/route.generated.ts`, "changed", true),
              slot(`${scan}/c/children.generated.ts`, "absent", true),
            ],
          }),
        })),
      ),
      {
        name: "a write beside a directory it can't search",
        enters: ["an accepted pass beside a directory it can't search"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: "inside",
          lstat: "denied",
          mode: "router",
          phase: "write",
          a: "seed",
          b: "edit",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/c/children.generated.ts`, "absent", true),
          ],
        }),
      },
    ],
  },
  resolve: resolveHistory,
  model,
  reached: reachedStates,
  driver: drive,
  check: (plan, trace: readonly Observation[], expected) => {
    const refusal = at(trace, "refusal");
    const disk = at(trace, "disk") as Record<string, State> | undefined;
    const initial = initialDisk(plan);

    if (expected.refusal === undefined) {
      const verdict = differs("refusal", law, refusal, null, "the plan is accepted");

      if (verdict) {
        return verdict;
      }
    } else {
      const names = typeof refusal === "string" ? spelled(refusal) : [];

      if (names.length !== 1 || !expected.refusal.includes(names[0])) {
        return violation("refusal", "a refusal names one refusing path and no other", law, {
          actual: refusal,
          expected: expected.refusal,
        });
      }

      return differs("disk", law, disk, initial, "a refused pass changes nothing") ?? pass;
    }

    if (plan.phase === "check") {
      const report = at(trace, "check");

      if (expected.reports.length === 0) {
        return (
          differs("check", law, report, null, "the check passes") ??
          differs(
            "returned",
            law,
            at(trace, "returned"),
            {},
            "a passing check reports no writes",
          ) ??
          differs("disk", law, disk, initial, "a check changes nothing") ??
          pass
        );
      }

      const text = typeof report === "string" ? report : "";
      const names = spelled(text).join("\n");
      // §11 orders the generated groups; §12 reports definitions as drift too, in no order
      // relative to them, so either report a history allows is right.
      const match = expected.reports.find(
        (allowed) => [...allowed.paths].sort().join("\n") === names,
      );

      if (typeof report !== "string" || !match) {
        return violation(
          "check",
          "a check names exactly the paths of one drift it may report",
          law,
          {
            actual: report,
            expected: expected.reports,
          },
        );
      }

      // Definitions a check would synchronize are missing or changed ones (§12).
      const kinds: readonly string[] =
        match.kind === "definitions" ? ["changed", "missing"] : [match.kind];
      const contradicting = kindsNamed(text).filter((kind) => !kinds.includes(kind));

      if (contradicting.length > 0) {
        return violation("check", "a check names no other kind of drift", law, {
          actual: report,
          expected: match.kind,
        });
      }

      return differs("disk", law, disk, initial, "a check changes nothing") ?? pass;
    }

    if (plan.phase === "stop") {
      return (
        differs("returned", law, at(trace, "returned"), {}, "a stopped pass reports no writes") ??
        differs("disk", law, disk, initial, "a stopped pass changes nothing") ??
        pass
      );
    }

    const allowed = permitted(plan);
    const entries = [...new Set([...Object.keys(initial), ...Object.keys(disk ?? {})])].sort();

    for (const path of entries) {
      if (allowed.has(path)) {
        continue;
      }

      const verdict = differs(
        "disk",
        law,
        disk?.[path] ?? "absent",
        initial[path] ?? "absent",
        `a write leaves ${path} alone`,
      );

      if (verdict) {
        return verdict;
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: "a check that rewrote the changed output",
      law,
      history: { constructed: "a check with changed, missing and stale outputs" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "disk"
            ? {
                ...o,
                value: {
                  ...(o.value as Record<string, State>),
                  [`${scan}/a/route.generated.ts`]: { bytes: "// rewritten\n", mtime: "new" },
                },
              }
            : o,
        ),
    },
    {
      name: "a check that reported the stale output before the changed one",
      law,
      history: { constructed: "a check with changed, missing and stale outputs" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "check"
            ? {
                ...o,
                value: `Generated artifacts stale:\n<root>/${scan}/.b/destination.generated.ts\n`,
              }
            : o,
        ),
    },
    {
      name: "a refusal that named an unrelated path",
      law,
      history: { constructed: "a write refused at unmarked and almost-marked collisions" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "refusal"
            ? { ...o, value: `Unmarked generated-output collision: <root>/${scan}/a/page.ts` }
            : o,
        ),
    },
    {
      name: "a stopped pass that seeded a definition",
      law,
      history: { constructed: "a stopped pass with drift" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "returned"
            ? { ...o, value: { [`${scan}/a/route.ts`]: "// seeded\n" } }
            : o,
        ),
    },
    {
      name: "a write that removed an unowned file at a generated name",
      law,
      history: {
        constructed: "a Router write next to Launch outputs, a retired directory and unowned files",
      },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "disk"
            ? {
                ...o,
                value: {
                  ...(o.value as Record<string, State>),
                  [`${scan}/a/children.generated.ts`]: "absent",
                },
              }
            : o,
        ),
    },
    {
      name: "a check that created the absent output directory",
      law,
      history: { constructed: "a check without an output directory" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "disk"
            ? { ...o, value: { ...(o.value as Record<string, State>), [output]: "directory" } }
            : o,
        ),
    },
    {
      name: "a check that also named a path it didn't find",
      law,
      history: { constructed: "a check with changed, missing and stale outputs" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "check"
            ? {
                ...o,
                value: `Generated artifacts changed:\n<root>/${scan}/a/route.generated.ts\n<root>/${scan}/a/route.generated.ts.bogus\n`,
              }
            : o,
        ),
    },
    {
      name: "a check that called its missing outputs changed",
      law,
      history: { constructed: "a check with missing and stale outputs" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "check"
            ? {
                ...o,
                value: `Generated artifacts changed:\n<root>/${output}/server.generated.ts\n`,
              }
            : o,
        ),
    },
    {
      name: "a write that deleted a marked file at a location generation doesn't own",
      law,
      history: {
        constructed: "a Launch write beside marked files at locations generation doesn't own",
      },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "disk") {
            return o;
          }

          const disk = { ...(o.value as Record<string, State>) };

          delete disk[`${output}/nested/routes.generated.ts`];

          return { ...o, value: disk };
        }),
    },
    {
      name: "a pass refused at a dependency link",
      law,
      history: { constructed: "a write with a dependency link below the scan directory" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "refusal"
            ? { ...o, value: `Unsafe source/output symbolic link: <root>/${scan}/node_modules/pkg` }
            : o,
        ),
    },
    {
      name: "a write that planned an output below a regular file",
      law,
      history: { constructed: "a write refused below a regular file, with windows lstat errors" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "refusal") {
            return { ...o, value: null };
          }

          if (o.checkpoint !== "disk") {
            return o;
          }

          return {
            ...o,
            value: {
              ...(o.value as Record<string, State>),
              [`${scan}/a/route.ts`]: { bytes: "// seeded\n", mtime: "new" },
            },
          };
        }),
    },
    {
      name: "a refusal that named the regular file's unrelated neighbour",
      law,
      history: { constructed: "a check refused below a regular file, with native lstat errors" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "refusal"
            ? { ...o, value: `Not a directory: <root>/${scan}/a/page.ts` }
            : o,
        ),
    },
    {
      name: "a write that deleted a file with an indented marker",
      law,
      history: { constructed: "a write beside moved, indented, spaced and recased markers" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "disk"
            ? {
                ...o,
                value: {
                  ...(o.value as Record<string, State>),
                  [`${scan}/.b/children.generated.ts`]: "absent",
                },
              }
            : o,
        ),
    },
    {
      name: "a write that deleted another application's server output",
      law,
      history: {
        constructed:
          "a Launch write beside another application's outputs and misplaced marked files",
      },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "disk") {
            return o;
          }

          const disk = { ...(o.value as Record<string, State>) };

          delete disk[`${output}/nested/server.generated.ts`];

          return { ...o, value: disk };
        }),
    },
    {
      name: "a check that reported a route copy below the output directory stale",
      law,
      history: {
        constructed: "a Launch check beside current route copies below the output directory",
      },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "check"
            ? {
                ...o,
                value: `Generated artifacts stale:\n<root>/${output}/route.generated.ts\n<root>/${scan}/c/route.generated.ts\n`,
              }
            : o,
        ),
    },
    {
      name: "a pass that accepted a node_modules link",
      law,
      history: { constructed: "a check refused at a node_modules link" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "refusal" ? { ...o, value: null } : o)),
    },
    {
      name: "a write that removed the directory its deletion emptied",
      law,
      history: { constructed: "a write that deletes the only entry of its directory" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "disk") {
            return o;
          }

          const disk = { ...(o.value as Record<string, State>) };

          delete disk[`${scan}/c`];

          return { ...o, value: disk };
        }),
    },
    {
      name: "a write that overwrote an unmarked file it couldn't inspect",
      law,
      history: { constructed: "a write refused at an unmarked collision it can't inspect" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint === "refusal") {
            return { ...o, value: null };
          }

          if (o.checkpoint !== "disk") {
            return o;
          }

          return {
            ...o,
            value: {
              ...(o.value as Record<string, State>),
              [`${scan}/.b/destination.generated.ts`]: { bytes: "// overwritten\n", mtime: "new" },
            },
          };
        }),
    },
    {
      name: "a check that named definitions and outputs together",
      law,
      history: { constructed: "a check with a definition to seed and changed outputs" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "check"
            ? {
                ...o,
                value: `Drift:\n<root>/${scan}/a/route.ts\n<root>/${scan}/a/route.generated.ts\n`,
              }
            : o,
        ),
    },
  ],
});
