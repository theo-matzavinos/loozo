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
 * the build names no `tsconfig`, even if that file already has the expected contents. Neither
 * the output nor the scan directory may equal a planned file or lie below one. The *effects* are
 * the files a completed setup leaves, each either untouched or carrying exactly setup's additions.
 *
 * The laws. *Refusals are safe and named*: for every workspace and `--project`, ng add accepts
 * exactly the shapes with no cause, and otherwise refuses before requesting any edit or task or
 * printing next steps, naming one true cause and, except for Launch's ownership, the retry command
 * for exactly that project. *Setup makes exactly
 * its effects*: for every accepted workspace, the files after ng add are the files before with
 * the builders switched, the missing generation options and `ci` added, the generated glob
 * appended to the app tsconfig's own `include`, the default generation tsconfig created and the
 * ignore line appended where missing; every other value and file, the sibling application's
 * included, stays, and the rule requests edits to exactly the files that change; a refusal leaves
 * none of those effects, so refusing an accepted workspace breaks this law too. *A rerun changes
 * nothing*: ng add run again on that result requests no edit or task and keeps every byte, and
 * both runs print next steps whose instructions each carry their own fact: the page in the scan
 * directory, the routes import from the app directory, the router installed with those routes, a
 * plain `ng build` of the project, the scan directory and generated files to commit, the
 * declaration or the build's seeding, the ignore glob as something to ignore, and the CI command
 * with the build's default configuration before `ci`. When precedence among several causes is
 * open, any one of them names a true fix; wording is free.
 *
 * How the oracle reads a message: the page and declaration share a line and may span two
 * sentences. Other instructions occupy a line or sentence. A path is a
 * whitespace-separated word, compared by component with one separator between them, so
 * `src/site` doesn't match inside `src/site/page.ts`; a command is `ng build` and its space-separated arguments. A few words mark an
 * instruction's kind: commit or check in, seed, declaration, ignore. Rewording that keeps these
 * passes; a step that drops its word or says the opposite with it ("don't commit") is outside what
 * the oracle can read, and the handwritten suite pins the printed text.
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
  components,
  ignoreLine,
  model,
  plain,
  resolve,
  run,
  setupHistory,
  under,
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

// Calibrations replace the call through its first argument, keeping any features and closing paren.
const standalonePrefix = /\bprovideRouter\s*\(\s*(?:routes|\(\s*routes\s*\))(?=\s*[,)])/;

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

// -----------------------------------------------------------------------------------------------
// Reading messages. Each reader takes one kind of word or one instruction as the README spells
// it, and nothing wider: wording around it is free.

/**
 * A path as a message spells it, by component: `./src/site/` and `src/site` are one. A doubled
 * separator stays its own spelling, so `src/site//page.ts` doesn't name `src/site/page.ts`.
 */
function pathKey(path: string): string {
  // A scan option can start with ../ from the generation tsconfig. In a message it is
  // a valid spelling in its own right, even when it would leave the workspace from its root.
  if (path.includes("//")) {
    return path;
  }

  return components(path)?.join("/") ?? path;
}

/** The words of a text that read as paths, by key; quotes, brackets and end punctuation dropped. */
function pathWords(text: string): Set<string> {
  const words = new Set<string>();

  for (const raw of text.split(/\s+/)) {
    const key = pathKey(raw.replace(/^[("'`[<{]+/, "").replace(/[)"'`\]>},.:;!?]+$/, ""));

    if (key !== "") {
      words.add(key);
    }
  }

  return words;
}

function names(words: Set<string>, path: string): boolean {
  return words.has(pathKey(path));
}

/** The projects each `ng add @loozo/angular-router --project` retry in the text names. */
function retries(text: string): string[] {
  return [...text.matchAll(/ng add @loozo\/angular-router --project (\S+)/g)].map((match) =>
    (match[1] as string).replace(/[`'".,;:)]+$/, ""),
  );
}

/**
 * Each `ng build` command in the text, as its arguments. An argument ends at a space or a
 * backtick, and a clause's comma or period after it isn't part of it: `ng build app, then`.
 */
function commands(text: string): string[][] {
  return [...text.matchAll(/\bng build((?: [^\s`;]*[^\s`;,.])*)/g)].map((match) =>
    (match[1] as string).split(" ").filter((word) => word !== ""),
  );
}

/** One instruction: a line, or a sentence within one. */
function instructionsOf(text: string): string[] {
  return text.split(/\n|\.\s+/);
}

/**
 * Whether a refusal's message names one true cause, with the retry command for exactly this
 * project when owed: the cause's facts, and its paths as whole words, so that a directory spelled
 * `tsconfig.routes.json/child` doesn't stand in for the file `tsconfig.routes.json`.
 */
function namesCause(plan: SetupPlan, text: string, causes: readonly Cause[]): boolean {
  const words = pathWords(text);
  const retried = retries(text);
  const retryOk = (owed: boolean) =>
    owed
      ? retried.length > 0 && retried.every((project) => project === plan.name)
      : retried.length === 0;

  return causes.some(
    (cause) =>
      cause.facts.every((fact) => text.includes(fact)) &&
      (cause.reason !== plannedReason ||
        /\b(?:set|move|change|choose|use|pick|configure|point|select)\b/i.test(text)) &&
      cause.paths.every((spellings) => spellings.some((path) => names(words, path))) &&
      retryOk(cause.retry),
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

  if (!namesCause(plan, first.text, expected.causes)) {
    return violation(
      "first",
      "the refusal names no true cause, or misplaces the retry command",
      refusalLaw,
      { actual: first.text, expected: expected.causes },
    );
  }

  // Next steps before a refusal tell the user setup completed; other logging is free.
  if (commands(first.logs).length > 0 || /\bnext steps\b/i.test(first.logs)) {
    return violation("first", "a refusal printed setup's next steps", refusalLaw, {
      actual: first.logs,
      expected: "no next steps",
    });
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

/**
 * What one run's next steps get wrong, each instruction judged with its own words: a step can't
 * borrow a path or a command from another step.
 */
function stepsDiffer(text: string, owed: Instructions): unknown[] {
  const problems: unknown[] = [];
  const parts = instructionsOf(text);
  const page = `${owed.scanRoot}/page.ts`;
  // The page and its declaration may each have a sentence in the same numbered step.
  const pageStep = text.split("\n").find((line) => names(pathWords(line), page));

  if (pageStep === undefined) {
    problems.push({ page });
  }

  // The routes import names the binding and the module, relative to the app directory.
  const imports = [...text.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*(["'])([^"'\n]*)\2/g)];

  if (
    !names(pathWords(text), owed.app) ||
    !imports.some(
      (match) =>
        (match[1] as string).split(",").some((binding) => binding.trim() === "routes") &&
        match[3] === owed.routesImport,
    )
  ) {
    problems.push({ app: owed.app, routesImport: owed.routesImport });
  }

  // Find each call before checking its argument. A nested expression must not hide a
  // wrong standalone example behind correct NgModule examples, or the other way around.
  const calls = [...text.matchAll(/\b(provideRouter|RouterModule\.forRoot)\s*\(/g)];
  const importsProvider = imports.some((match) =>
    (match[1] as string).split(",").some((binding) => binding.trim() === "provideRouter"),
  );

  if (
    calls.length === 0 ||
    (importsProvider && !calls.some((call) => call[1] === "provideRouter"))
  ) {
    problems.push({ missingInstall: true });
  }

  for (const call of calls) {
    const argument = text.slice(call.index + call[0].length);

    // Angular takes router features or module options after the routes.
    if (!/^\s*(?:routes|\(\s*routes\s*\))\s*[,)]/.test(argument)) {
      problems.push({ install: call[1], argument: argument.split("\n")[0] });
    }
  }

  // The plain build and the CI build, for this project and no other.
  const given = commands(text);
  const ci = given.filter((args) => args.includes("--configuration"));

  if (
    !given.some((args) => args.length === 1 && args[0] === owed.project) ||
    ci.length === 0 ||
    given.some((args) => args[0] !== owed.project) ||
    ci.some((args) => args.join(" ") !== `${owed.project} --configuration ${owed.ci}`)
  ) {
    problems.push({ commands: given, project: owed.project, ci: owed.ci });
  }

  // The scan directory and the generated files go into version control, in one instruction.
  const commit = parts.find((part) => /\b(?:commit|check in)\b/i.test(part));

  if (
    commit === undefined ||
    !names(pathWords(commit), owed.scanRoot) ||
    !/\bgenerated files\b/i.test(commit)
  ) {
    problems.push({ commit, directory: owed.scanRoot });
  }

  // With autoDefineRoutes false the page step adds its declaration; otherwise the build seeds it.
  const declares = pageStep !== undefined && /\bdeclaration\b/i.test(pageStep);
  const seeds = /\bseed(?:s|ed)?\b/i.test(text);

  if (declares !== owed.explicit || seeds === owed.explicit) {
    problems.push({ explicit: owed.explicit, declares, seeds });
  }

  // The generated files are ignored, in the instruction that names their glob.
  const ignoring = parts.filter((part) => part.includes(ignoreLine));

  if (ignoring.length === 0 || ignoring.some((part) => !/\bignores?\b/i.test(part))) {
    problems.push({ ignore: ignoring });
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

/** A trace whose run at `checkpoint` printed or threw other text. */
function editText(
  trace: readonly Observation[],
  checkpoint: string,
  edit: (text: string) => string,
): Observation[] {
  return trace.map((entry) =>
    entry.checkpoint === checkpoint
      ? { ...entry, value: { ...(entry.value as Run), text: edit((entry.value as Run).text) } }
      : entry,
  );
}

// -----------------------------------------------------------------------------------------------
// Reach: what each history exercised, from the plan and the model alone.

/**
 * The selected build's paths as the plan's workspace sets them, so reach credits what the run
 * actually received: the app tsconfig, the generation tsconfig's directory (the default sits
 * beside the app tsconfig), and the output and scan directories when set.
 */
function placed(plan: SetupPlan) {
  const empty = { app: "", generationDirectory: "", directories: [] as string[], scanSet: false };
  let workspace: Record<string, Record<string, Record<string, unknown>>>;

  try {
    workspace = JSON.parse(plan.files["angular.json"] as string);
  } catch {
    return empty;
  }

  const project = workspace["projects"]?.[plan.project] as Record<string, unknown> | undefined;
  const targets = (project?.["architect"] ?? project?.["targets"]) as
    | Record<string, { options?: Record<string, unknown> }>
    | undefined;
  const options = targets?.["build"]?.options ?? {};
  const app = typeof options["tsConfig"] === "string" ? options["tsConfig"] : "";
  const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));
  const generation =
    typeof options["tsconfig"] === "string"
      ? options["tsconfig"]
      : `${parent(app)}/tsconfig.routes.json`;
  const generationDirectory = parent(generation);
  const directories: string[] = [];

  if (typeof options["outDirectory"] === "string") {
    directories.push(options["outDirectory"]);
  }

  const scans = options["scanDirectories"];

  if (Array.isArray(scans) && typeof scans[0] === "string") {
    directories.push(`${generationDirectory}/${scans[0]}`);
  }

  return { app, generationDirectory, directories, scanSet: Array.isArray(scans) };
}

/** Whether an app tsconfig sits in a directory named config. */
function inConfig(app: string): boolean {
  return app.split("/").at(-2) === "config";
}

/**
 * Whether a scan directory is set and spelled from a generation tsconfig below the workspace root,
 * so the option read as a workspace path names another directory.
 */
function scanFromGeneration(where: ReturnType<typeof placed>): boolean {
  return where.scanSet && where.generationDirectory !== "";
}

function reached(plan: SetupPlan, _: readonly Observation[], expected: Expected): string[] {
  const history = plan.history;

  const where = placed(plan);

  if (expected.outcome === "refused") {
    const states = expected.causes.map((cause) => `refuses: ${cause.reason}`);
    const planned = expected.causes.filter((cause) => cause.reason === plannedReason);
    const has = (condition: boolean, state: string) => {
      if (condition && planned.length > 0) {
        states.push(state);
      }
    };

    has(expected.causes.length === 1, "refuses: a planned file, the only cause");
    // A conflict with the workspace ignore file says nothing about the app's own config.
    const routes = under(where.generationDirectory, "tsconfig.routes.json");
    const plannedConfig = planned.some((cause) => cause.paths[0]?.includes(routes));

    has(
      plannedConfig && history.project === "shop",
      "refuses: a nested application's planned file",
    );
    has(
      plannedConfig && inConfig(where.app),
      "refuses: a planned file beside an app tsconfig in config/",
    );
    has(
      ["upper", "upper child"].includes(
        planned.some((cause) => cause.facts.includes("outDirectory"))
          ? history.outRelation
          : history.scanRelation,
      ),
      "refuses: a planned file spelled by case",
    );
    has(
      scanFromGeneration(where) && planned.some((cause) => cause.facts.includes("scanDirectories")),
      "refuses: a planned file under a scan directory spelled from the generation tsconfig",
    );

    return states;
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
  // A fixture can remove configurations and replace serve references after the draw.
  const workspace = JSON.parse(plan.files["angular.json"] as string);
  const { build, serve } = workspace.projects[plan.project][history.key];
  const configurations = build.configurations;

  has(configurations?.ci !== undefined, "keeps an existing ci configuration");
  has(
    configurations?.test?.check === true && configurations.ci === undefined,
    "adds ci beside another check configuration",
  );
  has(build.defaultConfiguration === undefined, "a build without a default configuration");
  has(build.defaultConfiguration === "demo", "another default configuration");
  has(serve.options?.buildTarget !== undefined, "a serve reference in the base options");
  const reference = serve.options?.buildTarget ?? serve.configurations?.development?.buildTarget;

  has(reference === `${plan.name}:build`, "serve references without a configuration");
  has(configurations === undefined, "a build without configurations");
  has(inConfig(where.app), "an app tsconfig in a config directory");
  // Accepted, so the name stands where setup writes no file.
  has(
    where.directories.some((directory) =>
      (components(directory) ?? []).some((part) =>
        [".prettierignore", "tsconfig.routes.json"].includes(part.toLowerCase()),
      ),
    ),
    "a generation directory at a planned file's name elsewhere",
  );
  has(
    scanFromGeneration(where),
    "a scan directory spelled from the generation tsconfig's directory",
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
  "refuses: a planned file, the only cause",
  "refuses: a nested application's planned file",
  "refuses: a planned file beside an app tsconfig in config/",
  "refuses: a planned file spelled by case",
  "refuses: a planned file under a scan directory spelled from the generation tsconfig",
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
  "an app tsconfig in a config directory",
  "a generation directory at a planned file's name elsewhere",
  "a scan directory spelled from the generation tsconfig's directory",
];

const plannedReason = "a planned file where generation needs a directory";
const planned = `refuses: ${plannedReason}`;

oracleProperty({
  id: refusalLaw,
  law: {
    statement:
      "For every workspace Angular's schematics make, varied by the labelled shapes and generation paths, and every --project, ng add completes exactly when the README's Setup section lists no refusal for the selected application; otherwise it refuses before requesting any tree edit or task, leaves every file as it was, prints no next steps, and names one true cause's project, option or path, each path as a whole word (with the rule broken where the handwritten suite requires it, and the supported builders for an unsupported one), with the retry command `ng add @loozo/angular-router --project <name>` for exactly the selected project except when Launch already sets the application up. An output or scan directory that is, or lies below, .prettierignore or the default generation tsconfig when the build names no tsconfig, whatever its case, is such a cause even when the file already has the expected contents. The message identifies the directory option to change.",
    authority,
    limits:
      "One labelled refusal per history beside any number of path causes, so combinations of two labelled refusals aren't drawn; which cause a message names when several hold, and its wording, are free; for a planned file the message names the directory as the option spells it or as generation resolves it and suggests a change with set, move, change, choose, use, pick, configure, point or select; the CLI's own package install before the rule; symbolic and hard links, which setup's path checks don't resolve (README); writes the file system rejects after validation; Launch's ng add, whose setup.ts copy ng-add.test.mjs checks byte for byte and whose own refusals it covers.",
  },
  owns: ["schematics/ng-add/index.ts#ngAdd"],
  histories: {
    arbitrary: anyHistory,
    runs: 40,
    fixedSeeds: [1],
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
      // The source root can name a directory that doesn't exist yet. Its default scan is
      // inside that root but conflicts with the file setup is about to create there.
      located(
        "the source root names the planned generation tsconfig",
        "refuses: a planned file, the only cause",
        { sourceRoot: "planned tsconfig", tsconfig: "default" },
      ),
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
      // The default generation tsconfig sits beside the app tsconfig, not at the project root.
      located(
        "an output directory below the default generation tsconfig beside an app tsconfig in config/",
        "refuses: a planned file beside an app tsconfig in config/",
        { appTsconfig: "config", tsconfig: "default", out: "routes", outRelation: "child" },
      ),
      // Each application's own default, not the workspace root's.
      located(
        "a nested application's output below its own default generation tsconfig",
        "refuses: a nested application's planned file",
        { project: "shop", tsconfig: "default", out: "routes", outRelation: "child" },
      ),
      located(
        "an output directory below the default generation tsconfig spelled by case",
        "refuses: a planned file spelled by case",
        { tsconfig: "default", out: "routes", outRelation: "upper child" },
      ),
      // `../.prettierignore/new` from config/ is the workspace's ignore file.
      located(
        "a scan directory below the ignore file, spelled from the generation tsconfig",
        "refuses: a planned file under a scan directory spelled from the generation tsconfig",
        {
          tsconfig: "custom",
          scan: "ignore",
          scanRelation: "child",
          scanFrom: "generation",
          ignore: "absent",
        },
      ),
      // A matching tsconfig still occupies the planned path even when setup needn't write it.
      located(
        "an output directory below the existing default generation tsconfig by case",
        "refuses: a planned file, the only cause",
        {
          tsconfig: "identical",
          out: "routes",
          outRelation: "upper child",
          sourceRoot: "set",
          include: "missing",
        },
      ),
      // With the ignore file present, an uppercase spelling misses it as an existing file, so the
      // planned file is the one cause.
      located(
        "an output directory below the existing ignore file by case and nothing else",
        "refuses: a planned file, the only cause",
        {
          ignore: "listed",
          out: "ignore",
          outRelation: "upper child",
          tsconfig: "custom",
          sourceRoot: "set",
          include: "missing",
          fault: "none",
        },
      ),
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
      labelled("null build default", "refuses: build default is missing"),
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
      name: "a retry for another project with the same prefix",
      law: refusalLaw,
      history: { constructed: "ci without check" },
      corrupt: (trace, plan) =>
        editText(trace, "first", (text) => text.replace(retryOf(plan), `${retryOf(plan)}-old`)),
    },
    {
      name: "a planned-file refusal without its directory or cause",
      law: refusalLaw,
      history: { constructed: "an output directory below the generation tsconfig setup creates" },
      corrupt: (trace, plan) =>
        editText(
          trace,
          "first",
          () => `Error: Invalid outDirectory for tsconfig.routes.json. Run \`${retryOf(plan)}\`.`,
        ),
    },
    {
      name: "names the ignore file for the default generation tsconfig",
      law: refusalLaw,
      history: { constructed: "an output directory below the generation tsconfig setup creates" },
      corrupt: (trace, plan) => {
        const directory = under(placed(plan).generationDirectory, "tsconfig.routes.json/new");
        return editText(
          trace,
          "first",
          () =>
            `${directory} conflicts with .prettierignore. Set build.options.outDirectory elsewhere. Run ${retryOf(plan)}.`,
        );
      },
    },
    {
      name: "a planned-file refusal with no corrective action",
      law: refusalLaw,
      history: { constructed: "an output directory below the generation tsconfig setup creates" },
      corrupt: (trace, plan) => {
        const file = under(placed(plan).generationDirectory, "tsconfig.routes.json");
        return editText(
          trace,
          "first",
          () => `Invalid outDirectory ${file}/new for ${file}. Run ${retryOf(plan)}.`,
        );
      },
    },
    {
      name: "one parent too many in the authored scan option",
      law: refusalLaw,
      history: {
        constructed: "a scan directory below the ignore file, spelled from the generation tsconfig",
      },
      corrupt: (trace, plan) =>
        editText(
          trace,
          "first",
          () =>
            `../../.prettierignore/new is inside .prettierignore. Set build.options.scanDirectories elsewhere. Retry ${retryOf(plan)}`,
        ),
    },
    {
      name: "next steps logged before the refusal",
      law: refusalLaw,
      history: { constructed: "an output directory at the ignore file" },
      corrupt: (trace, plan) =>
        trace.map((entry) =>
          entry.checkpoint === "first"
            ? {
                ...entry,
                value: { ...(entry.value as Run), logs: `Next steps for "${plan.name}":` },
              }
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
  setup("an app tsconfig in config/", ["an app tsconfig in a config directory"], {
    appTsconfig: "config",
  }),
  // Each name below is the planned file's only somewhere else, so setup accepts it.
  setup(
    "an output directory at the project root's routes name, the app tsconfig in config/",
    [
      "an app tsconfig in a config directory",
      "a generation directory at a planned file's name elsewhere",
    ],
    { appTsconfig: "config", tsconfig: "default", out: "project routes", outRelation: "child" },
  ),
  setup(
    "a nested application's output at the workspace root's routes name",
    ["a nested application", "a generation directory at a planned file's name elsewhere"],
    { project: "shop", tsconfig: "default", out: "workspace routes", outRelation: "child" },
  ),
  setup(
    "an output directory at the ignore file's name in another directory",
    ["a generation directory at a planned file's name elsewhere"],
    { out: "nested ignore", outRelation: "equal" },
  ),
  // `.prettierignore/new` from config/ is config/.prettierignore/new.
  setup(
    "a scan directory at the ignore file's name beside a named generation tsconfig",
    [
      "keeps a named generation tsconfig",
      "a generation directory at a planned file's name elsewhere",
      "a scan directory spelled from the generation tsconfig's directory",
    ],
    { tsconfig: "custom", scan: "local ignore", scanRelation: "child", scanFrom: "generation" },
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
      "For every workspace ng add accepts, running it again on the result, with the same release and nothing changed, requests no tree edit or task and keeps every file's bytes; and both runs print next steps, each instruction judged on its own words, that name the page at <scan directory>/page.ts; <source root>/app/ and an import of the binding routes from the module relative to it; provideRouter or RouterModule.forRoot, each shown passing routes as its first argument, with a call to provideRouter when imported; a plain `ng build <project>`; the scan directory and the generated files to commit, in one instruction; the page's declaration exactly when autoDefineRoutes is false, and the build's seeding otherwise; **/*.generated.ts only in an instruction to ignore it; and at least one CI command, every `ng build` naming the project and every one with --configuration naming the build's defaultConfiguration before ci, or ci alone without one.",
    authority,
    limits:
      "The steps' wording and order, which the README leaves free, as far as the oracle reads them: an instruction is a line or a sentence (the page and its declaration may span two sentences on one line), a path a whitespace-separated word compared by component with single separators, an installation passes the routes binding directly or in parentheses before a comma or closing parenthesis (later features and options are outside this check), a command `ng build` and its space-separated arguments, and an instruction's kind is marked by commit or check in, seed, declaration or ignore, so a rewording that drops these words is reported, and one that keeps them while saying the opposite passes (the handwritten suite pins the printed text); README links; a rerun after the user changes the workspace or upgrades the release; a failed write between the two runs (README Setup: fix it and run ng add again).",
  },
  owns: ["schematics/ng-add/index.ts#ngAdd"],
  histories: {
    arbitrary: setupHistory,
    runs: 30,
    fixedSeeds: [1],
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
                    /(["'])\.\.\/\.\.\/generated\/routes\.generated\1/,
                    "$1./generated/routes.generated$1",
                  ),
                },
              }
            : entry,
        ),
    },
    {
      name: "the correct page but the wrong directory to commit",
      law: rerunLaw,
      history: { constructed: "a scan directory spelled ./src/site/" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "second"
            ? {
                ...entry,
                value: {
                  ...(entry.value as Run),
                  text: (entry.value as Run).text.replace(/src\/site\/(?!page\.ts)/, "src/other/"),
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
        editText(trace, "first", (text) =>
          text.replace('page.ts ("/").', 'page.ts ("/"), and its declaration beside it.'),
        ),
    },
    {
      name: "autoDefineRoutes: false without the declaration step",
      law: rerunLaw,
      history: { constructed: "explicit authoring" },
      corrupt: (trace) =>
        editText(trace, "second", (text) => text.replace(/\bdeclaration\b/i, "details")),
    },
    {
      name: "an automatic setup that doesn't say the build seeds",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "second", (text) => text.replace(", which the build seeds", "")),
    },
    {
      name: "a page with another extension",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) => editText(trace, "first", (text) => text.replace("/page.ts", "/page.tsx")),
    },
    {
      name: "the plain build of another project",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "second", (text) => text.replace("`ng build app`", "`ng build other`")),
    },
    {
      name: "the plain build replaced by the CI build",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) =>
          text.replace("`ng build app`", "`ng build app --configuration production,ci`"),
        ),
    },
    {
      name: "nothing to commit",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) =>
          text.replace(/then (?:commit|check in)/, "then inspect"),
        ),
    },
    {
      name: "routes left out of provideRouter",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "second", (text) => text.replace(standalonePrefix, "provideRouter([]")),
    },
    {
      name: "a spaced call with no routes",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "second", (text) => text.replace(standalonePrefix, "provideRouter ([]")),
    },
    {
      name: "an empty slice of the routes in the standalone app",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) =>
          text.replace(standalonePrefix, "provideRouter(routes.slice(0, 0)"),
        ),
    },
    {
      name: "routes passed after a router feature",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) =>
          text.replace(standalonePrefix, "provideRouter(withComponentInputBinding(), routes"),
        ),
    },
    {
      name: "another binding from the routes module",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) =>
          text.replace(/import\s*\{\s*routes\s*\}/, "import { route }"),
        ),
    },
    {
      name: "the CI configurations in the wrong order",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "first", (text) => text.replace("production,ci", "ci,production")),
    },
    {
      name: "the generated files tracked, not ignored",
      law: rerunLaw,
      history: { constructed: "a plain setup" },
      corrupt: (trace) =>
        editText(trace, "second", (text) =>
          text.replace(
            'add { ignores: ["**/*.generated.ts"] } as an object of its own',
            "track **/*.generated.ts as source",
          ),
        ),
    },
  ],
});
