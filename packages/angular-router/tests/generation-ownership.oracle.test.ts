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
 * on the line §11 puts it, at a location §11 lists; the retired forms §11 keeps count at their own
 * locations only; Launch's names count only in Launch mode. From the labels alone the model
 * classifies each slot as current, changed, missing, stale, unrelated or a refusal (a symbolic
 * link, a directory where an output belongs, an unmarked file where generation wants its bytes).
 *
 * The law. Generation changes only the files it owns: for every workspace in the grammar, in
 * Router and Launch mode, a pass with a symbolic link in or above its scan or output directory, a
 * directory where an output belongs or an unmarked file where generation wants its bytes is
 * refused, names such a path, and leaves every entry,
 * byte and modification time as it was; a check names exactly the paths of the first non-empty
 * group among the definitions it would synchronize, the changed outputs, the missing outputs and
 * the stale outputs, and changes nothing; a check that passes and a stopped pass report and write
 * nothing; and an accepted write changes no path but the changed, missing and stale owned
 * outputs and the definitions it synchronizes (SPEC §11 "Ownership and filesystem effects", "Angular
 * build/serve entry points and CI"; §12; Launch SPEC "Generation and builders"; ADR 0007).
 *
 * How the oracle knows: the driver lists the directories with `walk`, plans with `planOutputs`
 * with the inventory and globals each generator passes, and publishes, then records the refusal,
 * the check's message, the stopped pass's writes and every tracked path's entry kind, bytes and
 * whether its modification time is still the one the history set. It finds the paths a message
 * names by their full spelling; the words around them aren't prescribed (§11).
 *
 * Limits: which slot a refusal names when several qualify (the model allows any of them); the
 * diagnostic words, which §11 leaves open; the exact result of an accepted write and its rerun,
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
  model,
  named,
  output,
  owned,
  resolveHistory,
  scan,
  slotAt,
  tracked,
  type Content,
  type FilesHistory,
  type FilesPlan,
  type State,
} from "./generation-files-oracle.js";

const law = "generation changes only the files it owns";
const notFiles: readonly Content[] = ["absent", "directory", "link"];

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

  if (!refused && plan.phase === "check") {
    const { changed, missing, stale } = expected.drift;
    const group = expected.reported;

    if (group.length === 0) {
      states.add("a check that passes");
    } else if (group === changed) {
      states.add("a check reporting changed outputs");
    } else if (group === missing) {
      states.add("a check reporting missing outputs");
    } else if (group === stale) {
      states.add("a check reporting stale outputs");
    } else {
      states.add("a check reporting definitions");
    }

    if ([changed, missing, stale].filter((paths) => paths.length > 0).length >= 2) {
      states.add("a check with competing drift");
    }
  }

  if (!refused && plan.phase === "stop" && expected.reported.length > 0) {
    states.add("a stopped pass with drift");
  }

  return [...states];
}

// The paths an accepted write may change: owned drift and the definitions it synchronizes.
function permitted(plan: FilesPlan): Set<string> {
  const expected = model(plan);
  const synchronized = [...plan.authoring]
    .filter(([, kind]) => kind !== "keep")
    .map(([path]) => path);
  const { changed, missing, stale } = expected.drift;

  return new Set([...changed, ...missing, ...stale, ...synchronized]);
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
      "For every workspace in the grammar, in Router and Launch mode, a pass with a symbolic link in or above its scan or output directory, a directory where an output belongs, or an unmarked file where generation wants its bytes is refused, names such a path and leaves every entry, byte and modification time as it was; a check names exactly the paths of the first non-empty group among the definitions it would synchronize, the changed, the missing and the stale outputs, and changes nothing; a check that passes and a stopped pass report and write nothing; and an accepted write changes no path but the changed, missing and stale owned outputs and the definitions it synchronizes.",
    authority:
      'SPEC §11 "Ownership and filesystem effects" (exact markers and locations, the retired forms, Launch mode, "Never overwrite an unmarked expected-path collision", "Reject unsafe/symlink output paths", "A failed preflight must leave all previous output bytes unchanged") and "Angular build/serve entry points and CI" ("check is read-only", "changed, then missing, then stale"); SPEC §12; Launch SPEC "Generation and builders"; ADR 0007.',
    limits:
      "Which path a refusal names when several qualify; diagnostic wording; the exact result of an accepted write and its rerun (generation-writes.oracle.test.ts); real discovery, explicit-mode definitions and serve's own-write skip (generation.test.mjs); hard links, which are unsupported.",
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
      "a stopped pass with drift",
    ],
    constructed: [
      {
        name: "a check with changed, missing and stale outputs",
        enters: ["a check reporting changed outputs", "a check with competing drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
          mode: "router",
          phase: "check",
          a: "keep",
          b: "keep",
          slots: [
            slot(`${scan}/a/route.generated.ts`, "changed", true),
            slot(`${scan}/c/children.generated.ts`, "absent", true),
            slot(`${scan}/.b/destination.generated.ts`, "current", false),
          ],
        }),
      },
      {
        name: "a check with a definition to seed and changed outputs",
        enters: ["a check reporting definitions", "a check with competing drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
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
          slots: [slot(`${output}/routes.generated.ts`, "absent", true)],
        }),
      },
      {
        name: "a stopped pass with drift",
        enters: ["a stopped pass with drift"],
        build: (h: FilesHistory): FilesHistory => ({
          ...h,
          layout: "plain",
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
    ],
  },
  resolve: resolveHistory,
  model,
  reached: reachedStates,
  driver: drive,
  check: (plan, trace: readonly Observation[], expected) => {
    const paths = tracked(plan);
    const refusal = at(trace, "refusal");
    const disk = at(trace, "disk") as Record<string, State> | undefined;

    if (expected.refusal === undefined) {
      const verdict = differs("refusal", law, refusal, null, "the plan is accepted");

      if (verdict) {
        return verdict;
      }
    } else {
      const names =
        typeof refusal === "string"
          ? named(refusal, [...new Set([...paths, ...expected.refusal])])
          : [];

      if (names.length !== 1 || !expected.refusal.includes(names[0])) {
        return violation("refusal", "a refusal names one refusing path", law, {
          actual: refusal,
          expected: expected.refusal,
        });
      }

      return (
        differs("disk", law, disk, initialDisk(plan), "a refused pass changes nothing") ?? pass
      );
    }

    if (plan.phase === "check") {
      const report = at(trace, "check");
      let names: string[] | null = null;

      if (typeof report === "string") {
        names = named(report, paths).sort();
      }

      let wanted: string[] | null = null;

      if (expected.reported.length > 0) {
        wanted = [...expected.reported].sort();
      }

      if (wanted === null) {
        const verdict = differs(
          "returned",
          law,
          at(trace, "returned"),
          {},
          "a passing check reports no writes",
        );

        if (verdict) {
          return verdict;
        }
      }

      return (
        differs("check", law, names, wanted, "a check names the drift of the first priority") ??
        differs("disk", law, disk, initialDisk(plan), "a check changes nothing") ??
        pass
      );
    }

    if (plan.phase === "stop") {
      return (
        differs("returned", law, at(trace, "returned"), {}, "a stopped pass reports no writes") ??
        differs("disk", law, disk, initialDisk(plan), "a stopped pass changes nothing") ??
        pass
      );
    }

    const initial = initialDisk(plan);
    const allowed = permitted(plan);

    for (const path of paths) {
      if (allowed.has(path)) {
        continue;
      }

      const verdict = differs(
        "disk",
        law,
        disk?.[path],
        initial[path],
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
  ],
});
