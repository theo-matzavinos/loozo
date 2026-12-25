import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { freemem } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import warm from "./warm-servers.mjs";

// Replays a file of red controls on live development servers. Each server compiles its own copy of
// the library and example source, so the checkout is only read. The cases run unmodified once per
// server, then once under each control's edits. README.md "Red controls" documents the file and
// what a verdict is worth.

const browserNames = ["chromium", "firefox", "webkit"];
const hydrations = ["eager", "incremental"];
const fields = ["name", "cases", "edits", "browsers", "hydration"];
// Set for another run, any of these would select fewer cases here or in the printed commands.
const selections = [
  "ORIGAMI_SUITE",
  "ORIGAMI_TIER",
  "ORIGAMI_SHARD",
  "ORIGAMI_BROWSER",
  "ORIGAMI_MATRIX_TARGET",
];
const copies = path.resolve(".scratch/controls");
const evidence = path.resolve(".acceptance-evidence/controls");
const consumer = path.resolve(".scratch/consumer");
const firstPort = 4390;
const maximumServers = 3;
const memoryPerServer = 6 * 2 ** 30;

// Aborted by the first failure or signal. Its reason is what the command reports.
const stop = new AbortController();
const aborted = new Promise((_, reject) => {
  stop.signal.addEventListener("abort", () => reject(stop.signal.reason), { once: true });
});
const servers = [];
const finished = new Set();

class Interrupted extends Error {
  constructor(signal, exitCode) {
    super(`Stopped by ${signal}`);
    this.exitCode = exitCode;
  }
}

// Read where a step waits on it; without one, the abort is reported by the next step.
aborted.catch(() => {});
process.on("SIGINT", () => stop.abort(new Interrupted("SIGINT", 130)));
process.on("SIGTERM", () => stop.abort(new Interrupted("SIGTERM", 143)));

/** Where an editable source file lives in a server's copy, or null for any other file. */
function copiedPath(file) {
  if (path.posix.normalize(file) !== file) {
    return null;
  }

  const library = /^packages\/origami-ui\/([\w-]+\/src\/.+)$/.exec(file);

  if (library) {
    return `lib/${library[1]}`;
  }

  const example = /^examples\/origami-ui\/(src\/.+)$/.exec(file);

  if (example) {
    return example[1];
  }

  return null;
}

/** Reads the controls file and applies every edit in memory, collecting all problems first. */
async function readControls(filename) {
  const entries = JSON.parse(await readFile(filename, "utf8"));

  assert.ok(Array.isArray(entries) && entries.length > 0, "The file must hold a list of controls");

  const problems = [];
  const originals = new Map();
  const controls = [];

  for (const [index, entry] of entries.entries()) {
    const { name, cases, edits, browsers = ["chromium"], hydration = "eager" } = entry;
    const report = (problem) => problems.push(`${name ?? `control ${index + 1}`}: ${problem}`);

    for (const field of Object.keys(entry)) {
      if (!fields.includes(field)) {
        report(`unknown field "${field}"`);
      }
    }

    if (typeof name !== "string" || name === "") {
      report("name must be text");
    }

    if (!hydrations.includes(hydration)) {
      report(`hydration must be one of ${hydrations.join(", ")}`);
    }

    const knownBrowsers =
      Array.isArray(browsers) &&
      browsers.length > 0 &&
      browsers.every((browser) => browserNames.includes(browser));

    if (!knownBrowsers) {
      report(`browsers must list one or more of ${browserNames.join(", ")}`);
    }

    if (typeof cases !== "string" || cases === "") {
      report("cases must be a pattern for Playwright's -g");
    } else if (/^\/|\\[1-9k]/.test(cases)) {
      // Patterns are joined into one for the unmodified run and the printed commands.
      report("cases can't use the /pattern/ form or a backreference");
    } else {
      try {
        new RegExp(cases);
      } catch (error) {
        report(`cases: ${error.message}`);
      }
    }

    if (!Array.isArray(edits) || edits.length === 0) {
      report("edits must list at least one [file, old text, new text]");
      continue;
    }

    const files = new Map();

    for (const edit of edits) {
      const isEdit =
        Array.isArray(edit) &&
        edit.length === 3 &&
        edit.every((part) => typeof part === "string") &&
        edit[1] !== "";

      if (!isEdit) {
        report("each edit must be [file, old text, new text]");
        continue;
      }

      const [file, oldText, newText] = edit;
      const copied = copiedPath(file);

      if (copied === null) {
        report(`${file} isn't library source or example source`);
        continue;
      }

      if (!originals.has(copied)) {
        try {
          originals.set(copied, await readFile(path.resolve("../..", file), "utf8"));
        } catch (error) {
          report(`${file} can't be read: ${error.code}`);
          continue;
        }
      }

      const current = files.get(copied) ?? originals.get(copied);
      const pieces = current.split(oldText);

      if (pieces.length !== 2) {
        report(`${file}: old text found ${pieces.length - 1} times: ${JSON.stringify(oldText)}`);
        continue;
      }

      files.set(copied, pieces.join(newText));
    }

    controls.push({ number: index + 1, name, cases, browsers, hydration, files });
  }

  if (problems.length > 0) {
    throw new Error(`Nothing ran.\n${problems.join("\n")}`);
  }

  return { controls, originals };
}

/** A copy of the staged consumer whose library imports resolve to a copy of the library source. */
async function copySources(directory) {
  await mkdir(path.join(directory, "node_modules"), { recursive: true });
  await cp(path.join(consumer, "src"), path.join(directory, "src"), { recursive: true });

  for (const file of ["angular.json", "package.json", "tsconfig.app.json"]) {
    await cp(path.join(consumer, file), path.join(directory, file));
  }

  // Without the packed library, an import the copy misses fails to compile.
  for (const dependency of await readdir(path.join(consumer, "node_modules"))) {
    if (dependency !== "@loozo") {
      await symlink(
        path.join(consumer, "node_modules", dependency),
        path.join(directory, "node_modules", dependency),
      );
    }
  }

  const library = JSON.parse(await readFile("tsconfig.json", "utf8"));
  const application = JSON.parse(await readFile(path.join(consumer, "tsconfig.json"), "utf8"));
  const paths = {};

  for (const [specifier, [target]] of Object.entries(library.compilerOptions.paths)) {
    const source = path.dirname(target);

    paths[specifier] = [`./${path.posix.join("lib", target)}`];
    await cp(source, path.join(directory, "lib", source), { recursive: true });
  }

  application.compilerOptions.paths = paths;
  await writeFile(path.join(directory, "tsconfig.json"), JSON.stringify(application, null, 2));
}

/** Waits until `check` returns something, and gives up when the batch stops or time runs out. */
async function until(server, seconds, purpose, check) {
  const deadline = Date.now() + seconds * 1000;

  for (;;) {
    stop.signal.throwIfAborted();

    const result = check();

    if (result) {
      return result;
    }

    if (Date.now() > deadline) {
      throw new Error(`${server.origin} took over ${seconds} s ${purpose}; see ${server.log}`);
    }

    await delay(50);
  }
}

async function startServer(index, hydration) {
  const directory = path.join(copies, String(index));
  const port = firstPort + index;
  const log = path.join(evidence, `serve-${hydration}-${index}.log`);

  await copySources(directory);
  stop.signal.throwIfAborted();

  const logFile = createWriteStream(log);
  const child = spawn(
    process.execPath,
    [
      path.resolve("node_modules/@angular/cli/bin/ng.js"),
      "serve",
      "consumer",
      `--configuration=development-${hydration}`,
      "--host=127.0.0.1",
      `--port=${port}`,
      "--no-hmr",
      "--verbose",
    ],
    {
      cwd: directory,
      // As in playwright.config.ts: servers render in another zone, with two build workers.
      env: { ...process.env, TZ: "Pacific/Kiritimati", NG_BUILD_MAX_WORKERS: "2" },
      // Its own process group, so stopping it reaches every process it started.
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const server = {
    index,
    directory,
    log,
    child,
    origin: `http://127.0.0.1:${port}`,
    stopping: false,
    // What it printed since the last write, and the outcome of the build after that write.
    output: "",
    build: { error: null },
    // The edited files as they are in the copy now.
    edited: new Map(),
    // The case rows that passed unmodified.
    passed: new Set(),
  };

  // Without its server a case fails like a red control, so losing one stops the batch.
  const lost = (reason) => {
    if (!server.stopping) {
      stop.abort(new Error(`${server.origin} ${reason}; see ${log}`));
    }
  };

  child.once("error", (error) => lost(`didn't start: ${error.message}`));
  child.once("exit", () => lost("exited"));
  logFile.once("error", (error) => lost(`can't write its log: ${error.message}`));

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (text) => {
      server.output += stripVTControlCharacters(text);
      logFile.write(text);
    });
  }

  if (child.pid) {
    servers.push(server);
  }

  await until(server, 180, "starting", () => server.output.includes("Local:"));
  await Promise.race([warm({ projects: [{ use: { baseURL: server.origin } }] }), aborted]);

  // A rebuild tells connected pages to reload. With none connected, Vite keeps that message for the
  // next page, which then reloads in the middle of its case. This connection takes it instead.
  const client = new WebSocket(server.origin.replace("http", "ws"), "vite-hmr");

  client.addEventListener("close", () => lost("closed its reload connection"));
  await Promise.race([once(client, "open"), aborted]);

  return server;
}

/** Stops every server and waits for the processes it started. */
async function stopServers() {
  await Promise.all(
    servers.splice(0).map(async (server) => {
      const signalGroup = (signal) => {
        try {
          return process.kill(-server.child.pid, signal);
        } catch (error) {
          assert.equal(error.code, "ESRCH");

          return false;
        }
      };

      server.stopping = true;
      signalGroup("SIGTERM");

      const deadline = Date.now() + 10_000;

      while (signalGroup(0) && Date.now() < deadline) {
        await delay(50);
      }

      // Ends whatever ignored the first signal. A container without an init process keeps ended
      // processes in the group, so this doesn't wait for it to empty.
      signalGroup("SIGKILL");
    }),
  );
}

/** Brings a server's copy to one control's sources and waits until that build is served. */
async function applySources(server, control, originals) {
  const next = new Map();

  for (const file of new Set([...server.edited.keys(), ...control.files.keys()])) {
    const wanted = control.files.get(file) ?? originals.get(file);
    const current = server.edited.get(file) ?? originals.get(file);

    if (wanted !== current) {
      next.set(path.join(server.directory, file), wanted);
    }
  }

  server.edited = control.files;

  if (next.size === 0) {
    return server.build;
  }

  server.output = "";

  // Renamed into place, so the watcher sees one change per file and never a half-written one.
  const draft = path.join(server.directory, "draft");

  for (const [file, text] of next) {
    await writeFile(draft, text);
    await rename(draft, file);
  }

  // `--verbose` lists the changed files before each rebuild. Two writes can land in two rebuilds,
  // so only the one after the last listed file counts, once it's served, unchanged or failed.
  server.build = await until(server, 180, "rebuilding", () => {
    const listed = [];

    for (const file of next.keys()) {
      listed.push(server.output.lastIndexOf(`"${file}"`));
    }

    if (Math.min(...listed) === -1) {
      return null;
    }

    const rebuild = server.output.slice(Math.max(...listed));

    // The errors follow this line, possibly in a later chunk.
    const failure = /bundle generation failed[^]*?\[ERROR\] (.+)\n/.exec(rebuild);

    if (failure) {
      return { error: failure[1] };
    }

    if (/Page reload sent to client|No output file changes/.test(rebuild)) {
      return { error: null };
    }

    return null;
  });

  return server.build;
}

function project(browser, hydration) {
  return `${browser}-development-${hydration}-no-preference`;
}

function anyOf(patterns) {
  const distinct = [...new Set(patterns)];

  if (distinct.length === 1) {
    return distinct[0];
  }

  return distinct.map((pattern) => `(?:${pattern})`).join("|");
}

/** Runs the selected cases against one server and returns a row per case and project. */
async function runCases(server, { browsers, cases, hydration, output }) {
  stop.signal.throwIfAborted();

  const child = spawn(
    process.execPath,
    [
      path.resolve("node_modules/playwright/cli.js"),
      "test",
      "--config=tests/acceptance/controls.playwright.config.ts",
      `--grep=${cases}`,
      ...browsers.map((browser) => `--project=${project(browser, hydration)}`),
    ],
    {
      env: {
        ...process.env,
        ORIGAMI_MATRIX_TARGET: `development-${hydration}`,
        ORIGAMI_CONTROLS_ORIGIN: server.origin,
        ORIGAMI_CONTROLS_OUTPUT: output,
      },
      // Ctrl-C reaches this command alone, which passes on one interrupt: a second one makes
      // Playwright exit without closing its browsers.
      detached: true,
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  const closed = once(child, "close");
  let errors = "";
  const interrupt = () => child.kill("SIGINT");

  // A process that couldn't start may have no pipes; `closed` rejects with the reason.
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (text) => {
    errors += text;
  });
  stop.signal.addEventListener("abort", interrupt, { once: true });

  try {
    await closed;
  } finally {
    stop.signal.removeEventListener("abort", interrupt);
  }

  stop.signal.throwIfAborted();

  const report = await readFile(path.join(output, "report.json"), "utf8").catch(() => {
    throw new Error(`Playwright wrote no report to ${output}\n${errors}`);
  });
  const { suites, errors: runErrors } = JSON.parse(report);
  const rows = [];

  function collect(suite, titles) {
    for (const spec of suite.specs) {
      for (const test of spec.tests) {
        rows.push({
          key: [test.projectName, spec.file, spec.line, ...titles, spec.title].join(" › "),
          title: spec.title,
          browser: browsers.find((browser) => test.projectName === project(browser, hydration)),
          result: test.results.at(-1),
          expected: test.status === "expected",
        });
      }
    }

    for (const child of suite.suites ?? []) {
      collect(child, [...titles, child.title]);
    }
  }

  for (const suite of suites) {
    collect(suite, []);
  }

  // "No tests found" is a run error too; a control that selects nothing has no baseline.
  if (rows.length > 0 && runErrors.length > 0) {
    throw new Error(`Playwright failed in ${output}\n${runErrors[0].message}`);
  }

  return rows;
}

/** One line per failing case: where it failed and the assertion's message. */
function describeFailure({ title, result }) {
  // A timeout is reported first, without the step that hung.
  const error = result.errors.find(({ location }) => location) ?? result.errors[0];
  // Playwright's message ends with a code frame; the report keeps it.
  const [message] = stripVTControlCharacters(error?.message ?? result.status).split(
    /\n+[ >]*\d+ \|/,
  );
  let place = "";

  if (error?.location) {
    place = `${path.basename(error.location.file)}:${error.location.line}  `;
  }

  return `${place}${message.replaceAll(/\s+/g, " ").slice(0, 240)}  [${title.slice(0, 60)}]`;
}

/** The verdict of one browser's rows, with a line for each case behind it. */
function judge(server, rows) {
  // A case skipped now that passed before stays, and is reported below as having no result.
  const ran = rows.filter(
    ({ key, result }) => result?.status !== "skipped" || server.passed.has(key),
  );
  const unproven = ran.filter(({ key }) => !server.passed.has(key));

  if (ran.length === 0) {
    return { verdict: "no baseline", details: ["no case ran"] };
  }

  if (unproven.length > 0) {
    return {
      verdict: "no baseline",
      details: unproven.map(({ title }) => `didn't pass unmodified: ${title}`),
    };
  }

  const failed = [];

  for (const row of ran) {
    if (!["passed", "failed", "timedOut"].includes(row.result?.status)) {
      throw new Error(`No result after the edit: ${row.key}`);
    }

    if (!row.expected) {
      failed.push(row);
    }
  }

  if (failed.length > 0) {
    return { verdict: "red", details: failed.map(describeFailure) };
  }

  return { verdict: "survived", details: [`still passing: ${ran.length}`] };
}

function print(control, browser, verdict, details) {
  for (const detail of details) {
    console.log([control.name, verdict, browser, detail].join("   "));
  }
}

async function runBaseline(server, controls, hydration) {
  for (const browser of browserNames) {
    const wanted = controls.filter(({ browsers }) => browsers.includes(browser));

    if (wanted.length === 0) {
      continue;
    }

    const rows = await runCases(server, {
      browsers: [browser],
      cases: anyOf(wanted.map(({ cases }) => cases)),
      hydration,
      output: path.join(evidence, `unmodified-${hydration}-${server.index}-${browser}`),
    });

    for (const { key, expected, result } of rows) {
      if (expected && result?.status === "passed") {
        server.passed.add(key);
      }
    }
  }
}

/** Runs one control and returns whether every browser it names went red. */
async function runControl(server, control, originals) {
  const { error } = await applySources(server, control, originals);

  if (error) {
    print(control, control.browsers.join(", "), "build error", [error]);

    return false;
  }

  const rows = await runCases(server, {
    ...control,
    output: path.join(evidence, `control-${control.number}`),
  });
  let red = true;

  for (const browser of control.browsers) {
    const { verdict, details } = judge(
      server,
      rows.filter((row) => row.browser === browser),
    );

    print(control, browser, verdict, details);
    red &&= verdict === "red";
  }

  return red;
}

/** Runs `work` for every item at once; the first failure stops the others before it's thrown. */
async function together(items, work) {
  const settled = await Promise.allSettled(
    items.map(async (item) => {
      try {
        return await work(item);
      } catch (error) {
        stop.abort(error);
        throw error;
      }
    }),
  );

  stop.signal.throwIfAborted();

  return settled.map(({ value }) => value);
}

async function runGroup(controls, hydration, originals) {
  const affordable = Math.max(1, Math.floor(freemem() / memoryPerServer));
  const count = Math.min(maximumServers, affordable, controls.length);
  const indexes = Array.from({ length: count }, (_, index) => index);
  const started = Date.now();
  const seconds = (since) => Math.round((Date.now() - since) / 1000);

  console.log(`${controls.length} ${hydration} controls on ${count} servers`);

  const group = await together(indexes, (index) => startServer(index, hydration));

  console.log(`servers warm after ${seconds(started)} s`);
  await together(group, (server) => runBaseline(server, controls, hydration));
  console.log(`cases ran unmodified after ${seconds(started)} s`);

  const queue = [...controls];
  const replayed = Date.now();
  let allRed = true;

  await together(group, async (server) => {
    for (let control = queue.shift(); control; control = queue.shift()) {
      const red = await runControl(server, control, originals);

      allRed &&= red;
      finished.add(control);
    }
  });
  console.log(`${controls.length} controls replayed in ${seconds(replayed)} s\n`);
  await stopServers();

  return allRed;
}

/** The commands that prove the same cases pass on the packed library `acceptance:sync` installed. */
function printRestoredCommands(controls) {
  console.log("Restored check, on the packed library:");

  for (const hydration of hydrations) {
    for (const browser of browserNames) {
      const wanted = controls.filter(
        (control) => control.hydration === hydration && control.browsers.includes(browser),
      );

      if (wanted.length === 0) {
        continue;
      }

      const cases = anyOf(wanted.map((control) => control.cases)).replaceAll("'", "'\\''");

      console.log(
        `ORIGAMI_MATRIX_TARGET=development-${hydration} ORIGAMI_BROWSER=${browser} pnpm run acceptance:test --project=${project(browser, hydration)} -g '${cases}'`,
      );
    }
  }
}

async function run() {
  const [filename, ...rest] = process.argv.slice(2);

  assert.ok(filename && rest.length === 0, "Usage: pnpm run test:controls <controls.json>");
  assert.equal(process.env.LOOZO_GATE_LOCK_HELD, "1", "Run this through `pnpm run test:controls`");

  for (const name of selections) {
    assert.equal(
      process.env[name],
      undefined,
      `Unset ${name}: the controls file selects the cases`,
    );
  }

  const { controls, originals } = await readControls(filename);
  let allRed = true;

  await rm(copies, { recursive: true, force: true });
  await rm(evidence, { recursive: true, force: true });
  await mkdir(evidence, { recursive: true });

  try {
    for (const hydration of hydrations) {
      const group = controls.filter((control) => control.hydration === hydration);

      if (group.length > 0) {
        const red = await runGroup(group, hydration, originals);

        allRed &&= red;
        await rm(copies, { recursive: true, force: true });
      }
    }
  } catch (error) {
    const missing = controls.filter((control) => !finished.has(control));

    console.error(`Not replayed: ${missing.map(({ name }) => name).join(", ")}`);
    throw error;
  } finally {
    await stopServers();
    await rm(copies, { recursive: true, force: true });
  }

  stop.signal.throwIfAborted();
  printRestoredCommands(controls);
  console.log(`\nReports and server logs: ${evidence}`);

  return allRed;
}

try {
  const allRed = await run();

  if (!allRed) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = error.exitCode ?? 1;
}
