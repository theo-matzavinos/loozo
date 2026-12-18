/**
 * This oracle owns `ng add @loozo/angular-router`'s three setup promises, checked on what the
 * source rule `schematics/ng-add/index.ts#ngAdd` does through Angular's rule runner to a workspace
 * Angular's own schematics made: which workspaces it refuses and how, the files a completed setup
 * leaves, and an unchanged rerun with its printed next steps.
 *
 * ```ts
 * ngAdd({ project: "app" }) // → refuses, naming the cause and `ng add … --project app`, files untouched, when Setup lists the shape
 * ngAdd({ project: "app" }) // → builders, missing options, ci, include, tsconfig.routes.json and the ignore line; nothing else
 * ngAdd({ project: "app" }) // → on its own result: no edit, no task, the same next steps
 * ```
 *
 * Why does an output directory of `tsconfig.routes.json/child` refuse on a fresh application?
 * Nothing stands there yet, but setup itself creates `tsconfig.routes.json` as a file, so the
 * first build would fail to create the directory and the next ng add would refuse. The same holds
 * for `.prettierignore` and for spellings that differ only by case, `.PRETTIERIGNORE` included:
 * ng add treats them as one file, as a case-insensitive file system does.
 *
 * Three parts decide every observation. The *causes*: each shape the README's Setup section lists
 * as a refusal, named by the project, option or path to change and, where the rule offers a
 * choice the suite's handwritten cases already require, by the rule broken: forward slashes or
 * the workspace boundary for a spelling ng add can't compare, a missing buildTarget or one that
 * isn't a string, a non-empty string, exactly one scan directory, `ci` as the default itself, the
 * `tsConfig` a missing app tsconfig comes from, and the builders ng add supports. The *planned files*: the
 * workspace's `.prettierignore`, and the default generation tsconfig beside the app tsconfig when
 * the build names no `tsconfig`; generation's output and scan directories may be neither of them
 * nor below them. The *effects*: the files a completed setup leaves, each either untouched or
 * carrying exactly setup's additions.
 *
 * The laws. *Refusals are safe and named*: for every workspace and `--project`, ng add accepts
 * exactly the shapes with no cause, and otherwise refuses before requesting any edit or task,
 * naming one true cause and, except for Launch's ownership, the retry command. *Setup makes exactly
 * its effects*: for every accepted workspace, the files after ng add are the files before with
 * the builders switched, the missing generation options and `ci` added, the generated glob
 * appended to the app tsconfig's own `include`, the default generation tsconfig created and the
 * ignore line appended where missing; every other value and file, the sibling application's
 * included, stays, and the rule requests edits to exactly the files that change; a refusal leaves
 * none of those effects, so refusing an accepted workspace breaks this law too. *A rerun changes
 * nothing*: ng add run again on that result requests no edit or task and keeps every byte, and
 * both runs print next steps naming the project, the page in the scan directory, the routes import
 * from the app directory, `ng build`, what to commit, the ignore glob and the CI command with the
 * build's default configuration before `ci`. When precedence among several causes is open, any one
 * of them names a true fix; wording is free.
 *
 * How the oracle knows: `ng-add-oracle.ts` builds each workspace from Angular's own seed, labelled
 * refusals and path relations by construction, predicts causes, files and next steps from that
 * workspace's text and the fixture's coordinates, and runs the source rule on a fresh tree with
 * every requested tree edit and task recorded; a completed run is run again on its own result.
 */
import {
  differs,
  oracleProperty,
  pass,
  violation,
  type Observation,
  type Verdict,
} from "@tanstack/oracles";
import ts from "typescript";
import {
  anyHistory,
  ignoreLine,
  model,
  plain,
  resolve,
  run,
  setupHistory,
  type Cause,
  type Expected,
  type ExpectedFile,
  type Instructions,
  type Run,
  type SetupHistory,
  type SetupPlan,
} from "./ng-add-oracle.js";

const refusalLaw = "refusals are safe and named";
const effectsLaw = "setup makes exactly its effects";
const rerunLaw = "a rerun changes nothing";

const authority =
  'README.md Setup, "With ng add" (the refusal list: "`ng add` itself has changed nothing", the retry line, "Running it again on an application it set up, with that setup unchanged, changes nothing") and SPEC.md §1 Stability (ng add); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 16 December 2026: setup refuses an output or scan directory that is, or lies below, a file setup creates, whatever its case; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 17 December 2026: the three setup laws.';

async function driver(plan: SetupPlan, observe: (checkpoint: string, value: unknown) => void) {
  const first = await run(plan.name, plan.files);

  observe("first", first);

  if (first.outcome === "accepted") {
    observe("second", await run(plan.name, first.files));
  }
}

function runAt(trace: readonly Observation[], checkpoint: string): Run | undefined {
  return trace.find((entry) => entry.checkpoint === checkpoint)?.value as Run | undefined;
}

function retryOf(plan: SetupPlan): string {
  return `ng add @loozo/angular-router --project ${plan.name}`;
}

/** Whether a refusal's message names one true cause, with the retry command exactly when owed. */
function names(plan: SetupPlan, text: string, causes: readonly Cause[]): boolean {
  return causes.some(
    (cause) =>
      cause.facts.every((fact) => text.includes(fact)) &&
      text.includes(retryOf(plan)) === cause.retry,
  );
}

function checkRefusal(plan: SetupPlan, trace: readonly Observation[], expected: Expected): Verdict {
  const first = runAt(trace, "first") as Run;

  if (expected.outcome === "accepted") {
    return first.outcome === "accepted"
      ? pass
      : violation("first", `refused a shape Setup accepts: ${first.text}`, refusalLaw);
  }

  if (first.outcome !== "refused") {
    return violation(
      "first",
      `accepted a shape Setup refuses (${expected.causes.map((cause) => cause.reason).join("; ")})`,
      refusalLaw,
    );
  }

  if (!names(plan, first.text, expected.causes)) {
    return violation(
      "first",
      "the refusal names no true cause, or misplaces the retry command",
      refusalLaw,
      { actual: first.text, expected: expected.causes },
    );
  }

  return (
    differs("first", refusalLaw, first.requests, [], "a refusal requested an edit") ??
    differs("first", refusalLaw, first.tasks, [], "a refusal scheduled a task") ??
    differs("first", refusalLaw, first.files, plan.files, "a refusal changed the workspace") ??
    pass
  );
}

/** A file as the comparison reads it: JSON by its value (comments allowed), the rest by bytes. */
function seen(text: string | undefined, shape: ExpectedFile | undefined): unknown {
  if (text === undefined || shape?.kind !== "json") {
    return text;
  }

  const parsed = ts.parseConfigFileTextToJson("file.json", text);
  const value: Record<string, unknown> = {
    kind: "json",
    value: parsed.error === undefined ? parsed.config : `unreadable: ${text}`,
  };

  if (shape.prefix !== undefined) {
    value["prefix"] = text.slice(0, text.indexOf("{"));
  }

  return value;
}

function owed(shape: ExpectedFile): unknown {
  return shape.kind === "text" ? shape.text : shape;
}

/** The paths a run asked to edit, each once, and any edit that isn't a write of a whole file. */
function requested(run: Run): { paths: string[]; others: string[] } {
  const paths = new Set<string>();
  const others: string[] = [];

  for (const request of run.requests) {
    const [operation, path] = request.split(" ");

    if (operation === "create" || operation === "overwrite") {
      paths.add(path as string);
    } else {
      others.push(request);
    }
  }

  return { paths: [...paths].sort(), others };
}

function checkEffects(_: SetupPlan, trace: readonly Observation[], expected: Expected): Verdict {
  const first = runAt(trace, "first") as Run;

  if (expected.outcome !== "accepted") {
    return pass;
  }

  // A refusal leaves none of the effects an accepted workspace is owed.
  if (first.outcome !== "accepted") {
    return violation("first", `refused, so none of setup's effects: ${first.text}`, effectsLaw);
  }

  const actual: Record<string, unknown> = {};
  const wanted: Record<string, unknown> = {};

  for (const path of new Set([...Object.keys(first.files), ...Object.keys(expected.files)])) {
    actual[path] = seen(first.files[path], expected.files[path]);
    wanted[path] = expected.files[path] === undefined ? undefined : owed(expected.files[path]);
  }

  const { paths, others } = requested(first);

  return (
    differs("first", effectsLaw, actual, wanted, "the files after setup differ from its effects") ??
    differs("first", effectsLaw, paths, expected.changed, "setup asked to write other files") ??
    differs("first", effectsLaw, others, [], "setup asked for another kind of edit") ??
    differs("first", effectsLaw, first.tasks, [], "setup scheduled a task") ??
    pass
  );
}

/** The facts each run's next steps miss, or a wrong CI configuration list or authoring step. */
function stepsDiffer(text: string, owedSteps: Instructions): unknown[] {
  const problems: unknown[] = owedSteps.facts.filter((fact) => !text.includes(fact));
  const prefix = `ng build ${owedSteps.project} --configuration `;
  const lists = text
    .split(prefix)
    .slice(1)
    .map((rest) => /^[^\s`]*/.exec(rest)?.[0]);

  if (lists.length === 0 || lists.some((list) => list !== owedSteps.ci)) {
    problems.push({ ci: lists, owed: owedSteps.ci });
  }

  if (text.includes("explicit-authoring") !== owedSteps.explicit) {
    problems.push({ explicitAuthoring: !owedSteps.explicit, owed: owedSteps.explicit });
  }

  if (!text.includes(ignoreLine)) {
    problems.push({ ignore: ignoreLine });
  }

  return problems;
}

function checkRerun(_: SetupPlan, trace: readonly Observation[], expected: Expected): Verdict {
  const first = runAt(trace, "first") as Run;
  const second = runAt(trace, "second");

  if (expected.outcome !== "accepted" || first.outcome !== "accepted") {
    return pass;
  }

  if (second === undefined || second.outcome !== "accepted") {
    return violation("second", `the rerun refused: ${second?.text ?? "it didn't run"}`, rerunLaw);
  }

  return (
    differs(
      "first",
      rerunLaw,
      stepsDiffer(first.text, expected.instructions),
      [],
      "the next steps miss or misstate a fact",
    ) ??
    differs("second", rerunLaw, second.requests, [], "the rerun requested an edit") ??
    differs("second", rerunLaw, second.tasks, [], "the rerun scheduled a task") ??
    differs("second", rerunLaw, second.files, first.files, "the rerun changed a file") ??
    differs(
      "second",
      rerunLaw,
      stepsDiffer(second.text, expected.instructions),
      [],
      "the rerun's next steps miss or misstate a fact",
    ) ??
    pass
  );
}

// -----------------------------------------------------------------------------------------------
// Reach: what each history exercised, from the plan and the model alone.

function reached(plan: SetupPlan, _: readonly Observation[], expected: Expected): string[] {
  const history = plan.history;

  if (expected.outcome === "refused") {
    return expected.causes.map((cause) => `refuses: ${cause.reason}`);
  }

  const states = ["accepted"];
  const has = (condition: boolean, state: string) => {
    if (condition) {
      states.push(state);
    }
  };

  has(history.project === "shop", "a nested application");
  has(history.key === "targets", "projects under targets");
  has(history.tsconfig === "default", "creates the generation tsconfig");
  has(history.tsconfig === "identical", "keeps an identical generation tsconfig");
  has(history.tsconfig === "custom", "keeps a named generation tsconfig");
  has(history.include === "present", "keeps an include that has the glob");
  has(history.ignore === "absent", "creates the ignore file");
  has(history.ignore === "empty", "appends to an empty ignore file");
  has(history.ignore === "unterminated", "appends after a last line without a newline");
  has(history.ignore === "listed", "keeps an ignore line with trailing spaces");
  has(
    history.ignore === "indented" || history.ignore === "tabbed",
    "appends beside a line Prettier reads as another pattern",
  );
  has(history.ci === "kept", "keeps an existing ci configuration");
  has(history.extraCheck, "adds ci beside another check configuration");
  has(history.defaultConfiguration === "none", "a build without a default configuration");
  has(history.defaultConfiguration === "demo", "another default configuration");
  has(history.serve === "base", "a serve reference in the base options");
  has(history.serve === "plain", "serve references without a configuration");
  has(
    history.configurations === "absent" && history.fault === "none",
    "a build without configurations",
  );
  has(history.sourceRoot === "absent", "a project without a sourceRoot");
  has(history.sourceRoot === "custom", "a sourceRoot other than src");
  has(history.otherBuild === "bare", "another build without base options");
  has(history.out === "app", "an output directory under the app directory");
  has(history.explicit, "explicit authoring");
  has(history.checkFalse, "keeps check: false in the base options");
  has(history.fault !== "none", "accepted beside a refusal that doesn't apply");
  has(
    ["routes", "ignore"].includes(history.out) && history.outRelation === "suffix",
    "an output directory beside a planned file's name",
  );
  has(
    history.tsconfig === "custom" && history.out === "routes",
    "an output directory at the unused default generation tsconfig",
  );
  has(
    history.out === "existing" && history.outRelation === "upper",
    "an output directory by case beside an existing file",
  );
  has(
    history.outputPath === "free" && history.out === "dist",
    "an output directory at Angular's unused default output",
  );
  has(
    history.tsconfig === "custom" &&
      history.out === "generation" &&
      history.outRelation === "upper child",
    "an output directory below the named generation tsconfig by case",
  );
  has(
    history.scan === "free" && ["dotted", "trailing"].includes(history.scanRelation),
    "a scan directory spelled with a trailing separator",
  );

  return states;
}

const refusalStates = [
  "refuses: a planned file where generation needs a directory",
  "refuses: a file where generation needs a directory",
  "refuses: the generation directories overlap",
  "refuses: Angular empties the output path",
  "refuses: an outputPath ng add can't compare",
  "refuses: an outDirectory ng add can't compare",
  "refuses: a scan directory ng add can't compare",
  "refuses: the scan directory is outside the source root",
  "refuses: not an application",
  "refuses: no build target",
  "refuses: no serve target",
  "refuses: Launch sets it up",
  "refuses: unsupported builder",
  "refuses: unsupported serve builder",
  "refuses: mixed target keys",
  "refuses: serve builds another build",
  "refuses: serve builds a list",
  "refuses: serve builds a missing configuration",
  "refuses: serve builds a check configuration",
  "refuses: serve has no build",
  "refuses: serve default is missing",
  "refuses: build default is missing",
  "refuses: the check configuration is the default",
  "refuses: the default is a list",
  "refuses: the default checks",
  "refuses: ci doesn't check",
  "refuses: the base checks",
  "refuses: a configuration sets a base-only option",
  "refuses: an option the builder rejects",
  "refuses: no app tsconfig option",
  "refuses: an app tsconfig ng add can't compare",
  "refuses: a blank option",
  "refuses: not one scan directory",
  "refuses: a missing generation tsconfig",
  "refuses: a missing app tsconfig",
  "refuses: no include of its own",
  "refuses: an unreadable app tsconfig",
  "refuses: the app tsconfig is under the source root",
  "refuses: another app's build uses the app tsconfig",
  "refuses: another app's tsconfig can't be placed",
  "refuses: the default generation tsconfig differs",
  "refuses: a directory at a planned file",
];

/** A labelled refusal over the generated variations, on generation paths that hold no cause. */
function labelled(fault: SetupHistory["fault"], state: string, extra: Partial<SetupHistory> = {}) {
  return {
    name: `${fault}`,
    enters: [state],
    build: (base: SetupHistory): SetupHistory => ({
      ...base,
      out: "default",
      scan: "default",
      outputPath: "absent",
      // A plain serve reference would refuse a build-default fault at serve, before its own check.
      serve: "configurations",
      // A build without configurations would drop the shapes these histories set there.
      configurations: "present",
      fault,
      ...extra,
    }),
  };
}

/** Generation paths that point at or below a planned or existing file, or overlap. */
function located(name: string, state: string, extra: Partial<SetupHistory>) {
  return {
    name,
    enters: [state],
    build: (base: SetupHistory): SetupHistory => ({
      ...base,
      out: "default",
      scan: "default",
      outputPath: "absent",
      // A build without configurations would drop the shapes these histories set there.
      configurations: "present",
      fault: "none",
      ...extra,
    }),
  };
}

const setupStates = [
  "accepted",
  "a nested application",
  "projects under targets",
  "creates the generation tsconfig",
  "keeps an identical generation tsconfig",
  "keeps a named generation tsconfig",
  "keeps an include that has the glob",
  "creates the ignore file",
  "appends after a last line without a newline",
  "keeps an ignore line with trailing spaces",
  "appends beside a line Prettier reads as another pattern",
  "keeps an existing ci configuration",
  "adds ci beside another check configuration",
  "a build without a default configuration",
  "another default configuration",
  "a serve reference in the base options",
  "serve references without a configuration",
  "a build without configurations",
  "a project without a sourceRoot",
  "a sourceRoot other than src",
  "another build without base options",
  "an output directory under the app directory",
  "appends to an empty ignore file",
  "explicit authoring",
  "keeps check: false in the base options",
  "accepted beside a refusal that doesn't apply",
  "an output directory beside a planned file's name",
  "an output directory at the unused default generation tsconfig",
  "an output directory by case beside an existing file",
  "an output directory below the named generation tsconfig by case",
  "an output directory at Angular's unused default output",
  "a scan directory spelled with a trailing separator",
];

const planned = "refuses: a planned file where generation needs a directory";

oracleProperty({
  id: refusalLaw,
  law: {
    statement:
      "For every workspace Angular's schematics make, varied by the labelled shapes and generation paths, and every --project, ng add completes exactly when the README's Setup section lists no refusal for the selected application; otherwise it refuses before requesting any tree edit or task, leaves every file as it was, and names one true cause's project, option or path (with the rule broken where the handwritten suite requires it, and the supported builders for an unsupported one), with the retry command `ng add @loozo/angular-router --project <name>` except when Launch already sets the application up. An output or scan directory that is, or lies below, .prettierignore or the default generation tsconfig setup creates, whatever its case, is such a cause.",
    authority,
    limits:
      "One labelled refusal per history beside any number of path causes, so combinations of two labelled refusals aren't drawn; which cause a message names when several hold, and its wording, are free; the CLI's own package install before the rule; symbolic and hard links, which setup's path checks don't resolve (README); writes the file system rejects after validation; Launch's ng add, whose setup.ts copy ng-add.test.mjs checks byte for byte and whose own refusals it covers.",
  },
  owns: ["schematics/ng-add/index.ts#ngAdd"],
  histories: {
    arbitrary: anyHistory,
    runs: 40,
    fixedSeeds: [1],
    bases: 1,
    states: [...refusalStates, "accepted"],
    // What an accepted history exercised belongs to the other two laws.
    measured: setupStates.filter((state) => state !== "accepted"),
    constructed: [
      { name: "a plain setup", enters: ["accepted"], build: (): SetupHistory => plain },
      located("an output directory below the generation tsconfig setup creates", planned, {
        ignore: "absent",
        out: "routes",
        outRelation: "child",
        tsconfig: "default",
      }),
      located("an output directory at the ignore file", planned, {
        ignore: "absent",
        out: "ignore",
        outRelation: "equal",
      }),
      located("an output directory at the ignore file spelled by case", planned, {
        ignore: "absent",
        out: "ignore",
        outRelation: "upper",
      }),
      located("an output directory at the generation tsconfig through an alias", planned, {
        ignore: "absent",
        out: "routes",
        outRelation: "traversal",
        tsconfig: "default",
      }),
      located("a scan directory below the ignore file", planned, {
        ignore: "absent",
        scan: "ignore",
        scanRelation: "child",
        tsconfig: "custom",
      }),
      located("a nested application's output in the workspace's ignore file", planned, {
        ignore: "absent",
        project: "shop",
        out: "ignore",
        outRelation: "dotted",
      }),
      located(
        "an output directory below an existing file",
        "refuses: a file where generation needs a directory",
        {
          out: "existing",
          outRelation: "child",
        },
      ),
      located(
        "an output directory over the scan directory",
        "refuses: the generation directories overlap",
        {
          out: "source",
          outRelation: "equal",
        },
      ),
      located(
        "Angular's output in the generation directory",
        "refuses: Angular empties the output path",
        {
          outputPath: "overlap",
        },
      ),
      located("Angular's output on a drive", "refuses: an outputPath ng add can't compare", {
        outputPath: "drive",
      }),
      located(
        "an output directory with backslashes",
        "refuses: an outDirectory ng add can't compare",
        {
          out: "backslash",
        },
      ),
      located("an absolute output directory", "refuses: an outDirectory ng add can't compare", {
        out: "absolute",
      }),
      located(
        "a scan directory outside the workspace",
        "refuses: a scan directory ng add can't compare",
        {
          scan: "escape",
        },
      ),
      located(
        "a scan directory outside the source root",
        "refuses: the scan directory is outside the source root",
        {
          scan: "outside",
          tsconfig: "default",
        },
      ),
      located(
        "an output directory inside the scan directory by case",
        "refuses: the generation directories overlap",
        {
          out: "scan",
          outRelation: "upper child",
        },
      ),
      located(
        "Angular's output inside the output directory",
        "refuses: Angular empties the output path",
        {
          outputPath: "nested",
        },
      ),
      located(
        "an output directory inside Angular's default output",
        "refuses: Angular empties the output path",
        {
          out: "dist",
          outRelation: "child",
        },
      ),
      located(
        "a scan directory at the workspace's parent",
        "refuses: a scan directory ng add can't compare",
        {
          project: "app",
          scan: "parent",
          tsconfig: "default",
        },
      ),
      located(
        "an output directory at the workspace's parent",
        "refuses: an outDirectory ng add can't compare",
        {
          out: "parent",
        },
      ),
      labelled("missing project", "refuses: not an application"),
      labelled("no projects", "refuses: not an application"),
      labelled("null project", "refuses: not an application"),
      labelled("library", "refuses: not an application"),
      labelled("no build target", "refuses: no build target"),
      labelled("no serve target", "refuses: no serve target"),
      labelled("launch", "refuses: Launch sets it up"),
      labelled("other builder", "refuses: unsupported builder"),
      labelled("other serve builder", "refuses: unsupported serve builder"),
      labelled("mixed keys", "refuses: mixed target keys"),
      labelled("serve other project", "refuses: serve builds another build"),
      labelled("serve list", "refuses: serve builds a list"),
      labelled("serve missing configuration", "refuses: serve builds a missing configuration"),
      labelled("serve checking configuration", "refuses: serve builds a check configuration"),
      labelled("serve no reference", "refuses: serve has no build"),
      labelled("serve null reference", "refuses: serve has no build"),
      labelled("serve missing default", "refuses: serve default is missing"),
      labelled("serve base other project", "refuses: serve builds another build"),
      labelled("serve without default or base", "refuses: serve has no build"),
      labelled("serve default without configurations", "refuses: serve default is missing"),
      labelled("default without configurations", "refuses: serve builds a missing configuration"),
      labelled("build missing default", "refuses: build default is missing"),
      labelled("ci default", "refuses: the check configuration is the default"),
      // Plain serve references build the default, so serve's own check may name it first.
      {
        ...labelled("ci default", "refuses: serve builds a check configuration", {
          serve: "plain",
        }),
        name: "a check default that plain serve references build",
      },
      labelled("default list", "refuses: the default is a list"),
      labelled("checking default", "refuses: the default checks"),
      labelled("ci without check", "refuses: ci doesn't check"),
      labelled("base check", "refuses: the base checks"),
      labelled("configuration tsConfig", "refuses: a configuration sets a base-only option"),
      labelled("configuration ssr", "refuses: a configuration sets a base-only option"),
      labelled("auto true", "refuses: an option the builder rejects"),
      labelled("translate yes", "refuses: an option the builder rejects"),
      labelled("no tsConfig", "refuses: no app tsconfig option"),
      labelled("no build options", "refuses: no app tsconfig option"),
      labelled("tsConfig on a drive", "refuses: an app tsconfig ng add can't compare"),
      labelled("blank out", "refuses: a blank option"),
      labelled("out not a string", "refuses: a blank option"),
      // From the root app's default generation tsconfig, a blank entry names the workspace root.
      labelled("blank scan", "refuses: not one scan directory", {
        project: "app",
        tsconfig: "default",
      }),
      labelled("tsconfig not a string", "refuses: a missing generation tsconfig"),
      labelled("scan list", "refuses: not one scan directory"),
      labelled("scan string", "refuses: not one scan directory"),
      labelled("missing tsconfig", "refuses: a missing generation tsconfig"),
      labelled("blank tsconfig", "refuses: a missing generation tsconfig"),
      labelled("no app tsconfig", "refuses: a missing app tsconfig"),
      labelled("no include", "refuses: no include of its own"),
      labelled("malformed app tsconfig", "refuses: an unreadable app tsconfig"),
      labelled("app tsconfig under source", "refuses: the app tsconfig is under the source root"),
      labelled(
        "app tsconfig under cased source",
        "refuses: the app tsconfig is under the source root",
      ),
      labelled("shared app tsconfig", "refuses: another app's build uses the app tsconfig", {
        include: "missing",
      }),
      labelled("shared cased app tsconfig", "refuses: another app's build uses the app tsconfig", {
        include: "missing",
      }),
      labelled(
        "shared app tsconfig in configuration",
        "refuses: another app's build uses the app tsconfig",
        { include: "missing" },
      ),
      labelled("unplaceable other tsConfig", "refuses: another app's tsconfig can't be placed", {
        include: "missing",
      }),
      labelled("routes differs", "refuses: the default generation tsconfig differs", {
        tsconfig: "default",
      }),
      labelled("routes directory", "refuses: a directory at a planned file", {
        tsconfig: "default",
      }),
      labelled("ignore directory", "refuses: a directory at a planned file"),
    ],
  },
  resolve,
  model,
  reached,
  driver,
  check: checkRefusal,
  calibrations: [
    {
      name: "accepts a planned-file conflict, as before the fix",
      law: refusalLaw,
      history: { constructed: "an output directory below the generation tsconfig setup creates" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? { ...entry, value: { ...(entry.value as Run), outcome: "accepted" } }
            : entry,
        ),
    },
    {
      name: "a refusal without the retry command",
      law: refusalLaw,
      difference: "retry",
      history: { constructed: "ci without check" },
      corrupt: (trace, plan) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: (entry.value as Run).text.replace(retryOf(plan), "ng add again"),
                },
              }
            : entry,
        ),
    },
    {
      name: "Launch's ownership with a retry command",
      law: refusalLaw,
      history: { constructed: "launch" },
      corrupt: (trace, plan) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: `${(entry.value as Run).text} ${retryOf(plan)}`,
                },
              }
            : entry,
        ),
    },
    {
      name: "a refusal that wrote the workspace first",
      law: refusalLaw,
      difference: "requested an edit",
      history: { constructed: "an output directory at the ignore file" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? { ...entry, value: { ...(entry.value as Run), requests: ["overwrite angular.json"] } }
            : entry,
        ),
    },
    {
      name: "refuses the plain setup",
      law: refusalLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? { ...entry, value: { ...(entry.value as Run), outcome: "refused" } }
            : entry,
        ),
    },
  ],
});

/** A first run whose files a calibration changed. */
function editFirst(
  trace: readonly Observation[],
  edit: (files: Record<string, string>) => void,
): Observation[] {
  return trace.map((entry) => {
    if (entry.checkpoint !== "first") {
      return entry;
    }

    const files = { ...(entry.value as Run).files };

    edit(files);

    return { ...entry, value: { ...(entry.value as Run), files } };
  });
}

function editWorkspace(files: Record<string, string>, edit: (workspace: any) => void) {
  const workspace = JSON.parse(files["angular.json"] as string);

  edit(workspace);
  files["angular.json"] = JSON.stringify(workspace, null, 2);
}

/** Constructed setups for the effects and rerun laws: each variation that changes an effect. */
function setup(name: string, enters: readonly string[], extra: Partial<SetupHistory>) {
  return {
    name,
    enters: ["accepted", ...enters],
    build: (base: SetupHistory): SetupHistory => ({
      ...base,
      out: "default",
      scan: "default",
      outputPath: "absent",
      // A build without configurations would drop the shapes these histories set there.
      configurations: "present",
      fault: "none",
      ...extra,
    }),
  };
}

const setupConstructed = [
  {
    name: "a plain setup",
    enters: ["accepted", "creates the generation tsconfig", "creates the ignore file"],
    build: (): SetupHistory => plain,
  },
  setup("a nested application", ["a nested application"], { project: "shop" }),
  setup("projects under targets", ["projects under targets"], { key: "targets" }),
  setup("an identical generation tsconfig", ["keeps an identical generation tsconfig"], {
    tsconfig: "identical",
  }),
  setup("a named generation tsconfig", ["keeps a named generation tsconfig"], {
    tsconfig: "custom",
  }),
  setup("an include that has the glob", ["keeps an include that has the glob"], {
    include: "present",
  }),
  setup("an ignore file without a final newline", ["appends after a last line without a newline"], {
    ignore: "unterminated",
  }),
  setup("an ignore line with trailing spaces", ["keeps an ignore line with trailing spaces"], {
    ignore: "listed",
  }),
  setup("an indented ignore line", ["appends beside a line Prettier reads as another pattern"], {
    ignore: "indented",
  }),
  setup("a kept ci configuration", ["keeps an existing ci configuration"], { ci: "kept" }),
  setup("another check configuration", ["adds ci beside another check configuration"], {
    extraCheck: true,
    ci: "absent",
  }),
  setup("no default configuration", ["a build without a default configuration"], {
    defaultConfiguration: "none",
  }),
  setup("another default configuration", ["another default configuration"], {
    defaultConfiguration: "demo",
  }),
  setup("a base serve reference", ["a serve reference in the base options"], { serve: "base" }),
  setup("serve references without a configuration", ["serve references without a configuration"], {
    serve: "plain",
  }),
  setup("a build without configurations", ["a build without configurations"], {
    configurations: "absent",
  }),
  setup("a project without a sourceRoot", ["a project without a sourceRoot"], {
    sourceRoot: "absent",
  }),
  setup("a sourceRoot other than src", ["a sourceRoot other than src"], { sourceRoot: "custom" }),
  setup("another build without base options", ["another build without base options"], {
    otherBuild: "bare",
    include: "missing",
  }),
  setup(
    "an output directory under the app directory",
    ["an output directory under the app directory"],
    { out: "app", outRelation: "equal" },
  ),
  setup("an empty ignore file", ["appends to an empty ignore file"], { ignore: "empty" }),
  setup("explicit authoring", ["explicit authoring"], { explicit: true }),
  setup("check: false in the base options", ["keeps check: false in the base options"], {
    checkFalse: true,
  }),
  setup(
    "a shared app tsconfig that already has the glob",
    ["accepted beside a refusal that doesn't apply"],
    {
      fault: "shared app tsconfig",
      include: "present",
    },
  ),
  setup(
    "an output directory beside the ignore file's name",
    ["an output directory beside a planned file's name"],
    {
      out: "ignore",
      outRelation: "suffix",
    },
  ),
  setup(
    "an output directory at the unused default generation tsconfig",
    ["an output directory at the unused default generation tsconfig"],
    {
      tsconfig: "custom",
      out: "routes",
      outRelation: "child",
    },
  ),
  setup(
    "an output directory by case beside an existing file",
    ["an output directory by case beside an existing file"],
    {
      out: "existing",
      outRelation: "upper",
    },
  ),
  // Angular writes where outputPath says, so its default output is free for generation then.
  setup(
    "an output directory at Angular's default output when outputPath moves it",
    ["an output directory at Angular's unused default output"],
    {
      outputPath: "free",
      out: "dist",
      outRelation: "equal",
    },
  ),
  // An existing file is compared by its exact spelling, even the build's own generation tsconfig.
  setup(
    "an output directory below the named generation tsconfig by case",
    ["an output directory below the named generation tsconfig by case"],
    {
      tsconfig: "custom",
      out: "generation",
      outRelation: "upper child",
    },
  ),
  setup(
    "a scan directory spelled ./src/site/",
    ["a scan directory spelled with a trailing separator"],
    {
      scan: "free",
      scanRelation: "dotted",
    },
  ),
];

// Refusals reach no effect; the refusal law judges them.
const setupMeasured = refusalStates;

oracleProperty({
  id: effectsLaw,
  law: {
    statement:
      "For every workspace the README's Setup section accepts, ng add completes, and the files after it are the files before with exactly setup's effects for the selected application: the router's build and serve builders, the generation options the build lacked (tsconfig, scanDirectories, outDirectory) and a ci configuration with check: true when there is none in angular.json; the generated glob, relative to the app tsconfig, appended once to its own include with the comments before it kept; the default generation tsconfig, extending the app tsconfig with no files and the source root's TypeScript files, created only when the build names none and it's missing; and **/*.generated.ts appended to .prettierignore on a line of its own unless a line already holds it up to trailing spaces. Every other value, configuration, target and file, the sibling application's included, stays, and the rule asks to write exactly the files that change, with no other kind of edit or task.",
    authority,
    limits:
      "Formatting and key order of edited JSON, which the comparison reads as values (comments are kept before the app tsconfig's object only; ng-add.test.mjs keeps the angular.json comment case); the CLI's package install; real builds of the result (the consumer and application suites).",
  },
  owns: ["schematics/ng-add/index.ts#ngAdd"],
  histories: {
    arbitrary: setupHistory,
    runs: 30,
    fixedSeeds: [1],
    bases: 1,
    states: setupStates,
    measured: setupMeasured,
    constructed: setupConstructed,
  },
  resolve,
  model,
  reached,
  driver,
  check: checkEffects,
  calibrations: [
    {
      name: "drops the user's ci options",
      law: effectsLaw,
      history: { constructed: "a kept ci configuration" },
      corrupt: (trace, plan) =>
        editFirst(trace, (files) =>
          editWorkspace(files, (workspace) => {
            const project = workspace.projects[plan.project];

            (project.architect ?? project.targets).build.configurations.ci = { check: true };
          }),
        ),
    },
    {
      name: "changes the sibling's serve builder",
      law: effectsLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace, plan) =>
        editFirst(trace, (files) =>
          editWorkspace(files, (workspace) => {
            const project = workspace.projects[plan.other];

            (project.architect ?? project.targets).serve.builder = "@loozo/angular-router:serve";
          }),
        ),
    },
    {
      name: "replaces the app tsconfig's include",
      law: effectsLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editFirst(trace, (files) => {
          files["tsconfig.app.json"] = (files["tsconfig.app.json"] as string).replace(
            '"src/**/*.ts",',
            "",
          );
        }),
    },
    {
      name: "writes under the source root",
      law: effectsLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editFirst(trace, (files) => {
          files["src/app/app.routes.ts"] = "export const routes = [];\n";
        }),
    },
    {
      name: "rewrites a file it doesn't change",
      law: effectsLaw,
      difference: "other files",
      history: { constructed: "an include that has the glob" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  requests: [...(entry.value as Run).requests, "overwrite tsconfig.app.json"],
                },
              }
            : entry,
        ),
    },
  ],
});

oracleProperty({
  id: rerunLaw,
  law: {
    statement:
      "For every workspace ng add accepts, running it again on the result, with the same release and nothing changed, requests no tree edit or task and keeps every file's bytes; and both runs print next steps that name the project, the page at <scan directory>/page.ts, <source root>/app/ and the routes import `import { routes } from \"<path>\";` relative to it, `ng build <project>`, the scan directory to commit, **/*.generated.ts, the explicit-authoring step exactly when autoDefineRoutes is false, and every `ng build <project> --configuration` naming the build's defaultConfiguration before ci, or ci alone without one.",
    authority,
    limits:
      "The steps' wording and order, which the README leaves free; a rerun after the user changes the workspace or upgrades the release; a failed write between the two runs (README Setup: fix it and run ng add again).",
  },
  owns: ["schematics/ng-add/index.ts#ngAdd"],
  histories: {
    arbitrary: setupHistory,
    runs: 30,
    fixedSeeds: [1],
    bases: 1,
    states: setupStates,
    measured: setupMeasured,
    constructed: setupConstructed,
  },
  resolve,
  model,
  reached,
  driver,
  check: checkRerun,
  calibrations: [
    {
      name: "a rerun that overwrites an unchanged file",
      law: rerunLaw,
      difference: "requested an edit",
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "second"
            ? {
                ...entry,
                value: { ...(entry.value as Run), requests: ["overwrite tsconfig.app.json"] },
              }
            : entry,
        ),
    },
    {
      name: "a routes import from the workspace root",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: (entry.value as Run).text.replace(
                    '"../../generated/routes.generated"',
                    '"./generated/routes.generated"',
                  ),
                },
              }
            : entry,
        ),
    },
    {
      name: "a CI command without the default configuration",
      law: rerunLaw,
      history: { constructed: "another default configuration" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "second"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: (entry.value as Run).text.replace("demo,ci", "ci"),
                },
              }
            : entry,
        ),
    },
    {
      name: "the explicit step without autoDefineRoutes: false",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: `${(entry.value as Run).text}\n#explicit-authoring`,
                },
              }
            : entry,
        ),
    },
  ],
});
