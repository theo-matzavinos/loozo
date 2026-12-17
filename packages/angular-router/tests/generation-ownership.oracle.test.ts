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
 * on the line §11 puts it, at a location §11 lists; a marked file anywhere else is unrelated; the
 * retired forms §11 keeps count at their own locations only; Launch's names count only in Launch
 * mode. From the labels alone the model classifies each slot as current, changed, missing, stale,
 * unrelated or a refusal (a symbolic link, a directory where an output belongs, an unmarked file
 * where generation wants its bytes); a package manager's dependency link in a `node_modules`
 * directory is no refusal (§10).
 *
 * The law. Generation changes only the files it owns: for every workspace in the grammar, in
 * Router and Launch mode, a pass with a symbolic link in or above its scan or output directory,
 * other than a dependency link in a `node_modules` directory, a regular file where a directory
 * above an output belongs, a directory where an output belongs or an unmarked file where
 * generation wants its bytes is refused, names one such path and no other, and leaves every
 * entry, byte and modification time as it was, whether `lstat` reports ENOTDIR below a regular
 * file, as POSIX does, or ENOENT, as Windows does; a check names exactly the paths of either the
 * definitions it would synchronize or the first non-empty group among the changed outputs, the
 * missing outputs and the stale outputs, names no other kind of drift for them, and changes
 * nothing; a check that passes and a stopped pass report and write nothing; and an
 * accepted write changes no entry but the changed, missing and stale owned outputs, the
 * directories it creates for them and the definitions it synchronizes (SPEC §10 "Dependency
 * package-manager links remain valid"; §11 "Ownership and filesystem effects", "Angular
 * build/serve entry points and CI"; §12; Launch SPEC "Generation and builders"; ADR 0007).
 *
 * How the oracle knows: the driver lists the directories with `walk`, plans with `planOutputs`
 * with the inventory and globals each generator passes, and publishes, then records the refusal,
 * the check's message, the stopped pass's writes and every entry in the workspace, found without
 * following a link: its kind, and a file's bytes and whether its modification time is still the
 * one the history set. It finds the paths a message names by their full spelling, and the drift
 * kinds its other words name; the wording around them isn't prescribed (§11).
 *
 * Limits: which slot a refusal names when several qualify (the model allows any of them); the
 * diagnostic words, which §11 leaves open; whether a check with both reports the definitions or
 * the outputs (§11 orders only the outputs; the model allows either); special files, a regular
 * file at the scan or output directory itself, and `lstat` errors other than ENOENT and ENOTDIR,
 * such as a permission error, which the grammar doesn't draw; native Windows, whose `lstat` error below a regular file the driver only
 * simulates (the hosted Windows job runs the rest); an entry another process changes between the
 * plan and the write, but for the racing seed `generation-writes.oracle.test.ts` judges; the exact result of an accepted write and its rerun,
 * which `generation-writes.oracle.test.ts` judges; real discovery, the explicit mode's authored
 * definitions and the serve builder's own-write skip, which `generation.test.mjs` judges; hard
 * links, which are unsupported (§11).
 */
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import {
  at,
  considered,
  drive,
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

  if (plan.dependencies && plan.layout !== "linked source") {
    states.add(
      refused ? "refused beside a dependency link" : "an accepted pass with a dependency link",
    );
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

    if (!isFile(entry.content)) {
      continue;
    }

    const bytes = fileBytes(entry.slot, entry.content);

    if (!refused && entry.slot.place === "stray" && bytes.startsWith("// @loozo")) {
      states.add("a marked file at a location generation doesn't own");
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

    if (
      plan.mode === "router-and-launch" &&
      entry.slot.place === "output" &&
      entry.slot.name === "route.generated.ts" &&
      entry.content === "flipped"
    ) {
      states.add("a first-line route marker in the output directory");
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

    if (refused && entry.desired && moved.includes(entry.content)) {
      states.add("refused at a moved, indented, spaced or recased marker");
    }
  }

  if (
    refused &&
    plan.layout !== "linked source" &&
    !plan.entries.some((entry) => entry.content === "link")
  ) {
    const refusing = new Set(expected.refusal);
    const contents = plan.entries.filter((e) => refusing.has(e.slot.path)).map((e) => e.content);

    if (contents.includes("directory")) {
      states.add("refused at a directory");
    }

    if (contents.some(isFile)) {
      states.add("refused at an unmarked collision");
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
      "For every workspace in the grammar, in Router and Launch mode, a pass with a symbolic link in or above its scan or output directory, other than a dependency link in a node_modules directory, a regular file where a directory above an output belongs, a directory where an output belongs, or an unmarked file where generation wants its bytes is refused, names one such path and no other, and leaves every entry, byte and modification time as it was, whatever lstat reports below a regular file; a check names exactly the paths of either the definitions it would synchronize or the first non-empty group among the changed, the missing and the stale outputs, names no other kind of drift for them, and changes nothing; a check that passes and a stopped pass report and write nothing; and an accepted write changes no entry but the changed, missing and stale owned outputs, the directories it creates for them and the definitions it synchronizes. A marked file at a location §11 doesn't list is unrelated.",
    authority:
      'SPEC §10 ("Dependency package-manager links remain valid"); SPEC §11 "Ownership and filesystem effects" (exact markers and locations, the retired forms, Launch mode, "Never overwrite an unmarked expected-path collision", "Reject unsafe/symlink output paths", "A failed preflight must leave all previous output bytes unchanged") and "Angular build/serve entry points and CI" ("check is read-only", "changed, then missing, then stale", "Diagnostic wording … not prescribed"); SPEC §12; Launch SPEC "Generation and builders"; ADR 0007.',
    limits:
      "Which path a refusal names when several qualify; diagnostic wording; whether a check with both reports definitions or outputs first; special files (FIFOs, sockets, devices), a regular file at the scan or output directory itself, and lstat errors other than ENOENT and ENOTDIR, such as a permission error, which the grammar doesn't draw; Windows, whose lstat error below a regular file the grammar simulates on the host's filesystem; an entry another process changes between the plan and the write (a racing seed is generation-writes.oracle.test.ts's); the exact result of an accepted write and its rerun (generation-writes.oracle.test.ts); real discovery, explicit-mode definitions and serve's own-write skip (generation.test.mjs); hard links, which are unsupported.",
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
      "a first-line route marker in the output directory",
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
    ],
    constructed: [
      {
        name: "a check with changed, missing and stale outputs",
        enters: ["a check reporting changed outputs", "a check with competing drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
          lstat: "native",
          mode: "router-and-launch",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot("generated/server.generated.ts", "absent", true),
            slot("generated/rpc.generated.ts", "current", false),
            slot(`${scan}/a/children.generated.ts`, "crlf", true),
          ],
        }),
      },
      {
        name: "a check with stale outputs only",
        enters: ["a check reporting stale outputs", "a retired route facade in a scan directory"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
        name: "a Launch write with retired Launch outputs and a first-line route marker",
        enters: [
          "a Launch output in Launch mode",
          "a first-line route marker in the output directory",
          "a write next to an unowned file at a generated name",
        ],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
            slot(`${output}/server.generated.ts`, "absent", true),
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
          dependencies: false,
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
          dependencies: true,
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
          dependencies: true,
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
            dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
          dependencies: false,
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
