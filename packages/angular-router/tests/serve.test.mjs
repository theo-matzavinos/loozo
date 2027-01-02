// Drives the serve builder through a real Architect with a fake watcher, generation and dev server,
// and mocked timers for the settle delay, so the lifecycle's interleavings (edits during a pass,
// stops during startup and teardown) are deterministic. The filesystem, navigation and lifecycle proofs cover the real collaborators.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { lstatSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { mock, test } from "node:test";
import { concat, from, ignoreElements, Observable } from "rxjs";

const packageDirectory = resolve(import.meta.dirname, "..");
const require = createRequire(resolve(packageDirectory, "package.json"));
const { Architect, createBuilder, jobs } = require("@angular-devkit/architect");
const { TestingArchitectHost } = require("@angular-devkit/architect/testing");
const nativeRequire = createRequire(require.resolve("@angular-devkit/architect"));
const core = nativeRequire("@angular-devkit/core");
const settleDelay = 150;

// The fakes read the current scenario, which each test replaces.
let scenario;

// Settled at once unless the scenario holds teardown, so the test settles it.
function teardownPromise(held) {
  const deferred = Promise.withResolvers();

  if (!held) {
    deferred.resolve();
  }

  return deferred;
}

class FakeWatcher extends EventEmitter {
  closed = false;
  closes = 0;

  constructor(roots, options, held) {
    super();
    this.roots = roots;
    this.options = options;
    this.closure = teardownPromise(held);
  }

  close() {
    this.closed = true;
    this.closes++;

    return this.closure.promise;
  }
}

mock.module("chokidar", {
  exports: {
    default: {
      watch(roots, options) {
        const watcher = new FakeWatcher(roots, options, scenario.holdTeardown);

        scenario.watchers.push(watcher);

        return watcher;
      },
    },
  },
});

// Counts each compiler-state clear; anchor clears last.
function spyOnClears(state) {
  const clear = state.anchor.clear.bind(state.anchor);

  scenario.state = state;
  state.anchor.clear = () => {
    clear();
    scenario.clears++;
  };
}

mock.module(new URL("../node/src/generation/generate.js", import.meta.url).href, {
  exports: {
    generate(workspaceRoot, router, isStopped, state) {
      const { promise, resolve, reject } = Promise.withResolvers();
      // resolve(words) ends a pass that wrote no filesystem definition; publish(authored, words)
      // one that wrote these, by path.
      const pass = {
        router,
        isStopped,
        resolve: (words) => resolve({ words, authored: new Map() }),
        publish: (authored, words) => resolve({ words, authored }),
        reject,
        settled: false,
      };

      if (scenario.state !== state) {
        spyOnClears(state);
      }

      scenario.events.push("generate");

      void promise.then(
        () => (pass.settled = true),
        () => (pass.settled = true),
      );
      scenario.passes.push(pass);

      return promise;
    },
  },
});

const filesUrl = new URL("../node/src/generation/files.js", import.meta.url).href;
const files = await import(filesUrl);

mock.module(filesUrl, {
  exports: {
    ...files,
    async workspacePaths(workspace) {
      scenario.resolvingWorkspace = true;
      await scenario.workspaceGate;

      return files.workspacePaths(workspace);
    },
  },
});

// Serve reads a generated file's marker and inspects an asset event's path before it starts the
// settle delay. Read synchronously, both finish within settle()'s turns, so the mocked delay is
// never ticked before it starts. A scenario can hold the inspection open.
const fsPromises = await import("node:fs/promises");

mock.module("node:fs/promises", {
  exports: {
    ...fsPromises,
    default: fsPromises.default,
    async readFile(path, options) {
      return readFileSync(path, options);
    },
    async lstat(path) {
      scenario.inspections++;
      await scenario.inspectionGate;

      // An error other than ENOENT, which no path gives on every platform: Windows reports ENOENT
      // where Linux and macOS report ENOTDIR.
      const code = scenario.inspectionErrors.get(path);

      if (code !== undefined) {
        throw Object.assign(new Error(`${code}: ${path}`), { code });
      }

      return lstatSync(path);
    },
  },
});

// Serve checks an echoed file synchronously when the settle delay ends. A scenario can make that
// check fail for a path: syncFaults maps it to the error code lstat or the read throws. Patched on
// node:fs itself and synced to its named exports, which serve imports.
const fs = createRequire(import.meta.url)("node:fs");
const { lstatSync: realLstatSync, readFileSync: realReadFileSync } = fs;

function syncFault(path, call) {
  const code = scenario?.syncFaults.get(resolve(String(path)))?.[call];

  if (code !== undefined) {
    throw Object.assign(new Error(`${code}: ${path}`), { code });
  }
}

fs.lstatSync = (path, options) => {
  syncFault(path, "lstat");

  return realLstatSync(path, options);
};
fs.readFileSync = (path, options) => {
  syncFault(path, "read");

  return realReadFileSync(path, options);
};
syncBuiltinESMExports();

const { default: serveBuilder } = await import("../node/src/builders/serve.js");
const { renamedDirectory } = await import("../node/src/builders/serve-events.js");

// The settle delay runs on these; until() and settle() wait on setImmediate instead.
mock.timers.enable({ apis: ["setTimeout", "setInterval"] });

const devServerBuilder = createBuilder((options, context) => {
  return new Observable((subscriber) => {
    const server = {
      options,
      subscriber,
      stopped: false,
      teardowns: 0,
      teardown: teardownPromise(scenario.holdTeardown),
    };

    context.addTeardown(() => {
      server.teardowns++;

      return server.teardown.promise;
    });
    scenario.servers.push(server);

    return () => {
      server.stopped = true;
    };
  });
});

// Counts the stop messages Architect sends the dev server's job, one for each run.stop(), and holds
// the job's end, which each run.stop() waits for, until the scenario's gate opens.
const devServerJob = {
  ...devServerBuilder,
  handler(argument, context) {
    const current = scenario;

    context.inboundBus.subscribe((message) => {
      if (message.kind === jobs.JobInboundMessageKind.Stop) {
        current.devServerStops++;
      }
    });

    return concat(
      devServerBuilder.handler(argument, context),
      from(Promise.resolve(current.devServerEndGate)).pipe(ignoreElements()),
    );
  },
};

function createScenario() {
  return {
    watchers: [],
    passes: [],
    servers: [],
    events: [],
    clears: 0,
    inspections: 0,
    inspectionErrors: new Map(),
    syncFaults: new Map(),
    devServerStops: 0,
    logs: [],
    outputs: [],
    errors: [],
    done: false,
  };
}

// The scheduler passes messages through promises and setImmediate, so states are awaited.
async function until(predicate, description) {
  const deadline = Date.now() + 2000;

  while (!predicate()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`);
    await new Promise(setImmediate);
  }
}

// Lets every queued callback run, to show that nothing further happens.
async function settle() {
  for (let turn = 0; turn < 20; turn++) {
    await new Promise(setImmediate);
  }
}

// Each gate holds one startup await open until the test resolves it, and devServerEndGate holds the
// dev server job's end. holdTeardown makes the watcher's close and the dev server's teardown wait
// for the test too.
async function serve({
  workspace = packageDirectory,
  optionsGate,
  workspaceGate,
  devServerGate,
  devServerEndGate,
  holdTeardown = false,
  build = {},
  metadata = {},
  serveOptions = {},
} = {}) {
  scenario = createScenario();
  scenario.workspaceGate = workspaceGate;
  scenario.devServerEndGate = devServerEndGate;
  scenario.holdTeardown = holdTeardown;

  const host = new TestingArchitectHost(workspace, workspace);
  const resolveBuilder = host.resolveBuilder.bind(host);
  const getOptionsForTarget = host.getOptionsForTarget.bind(host);

  host.addBuilder("@loozo/angular-router:serve", serveBuilder);
  host.addBuilder(
    "@loozo/angular-router:application",
    createBuilder(() => ({ success: true })),
  );
  host.addBuilder("@angular/build:dev-server", devServerJob);
  host.addTarget({ project: "proof", target: "build" }, "@loozo/angular-router:application", {
    tsconfig: "tsconfig.json",
    scanDirectories: ["src/routes"],
    outDirectory: "src/generated",
    ...build,
  });
  host.getProjectMetadata = async () => metadata;
  host.addTarget({ project: "proof", target: "serve" }, "@loozo/angular-router:serve", {
    buildTarget: "proof:build",
    port: 0,
    ...serveOptions,
  });

  host.getOptionsForTarget = async (target) => {
    if (target.target === "build") {
      scenario.resolvingOptions = true;
      await optionsGate;
    }

    return getOptionsForTarget(target);
  };
  host.resolveBuilder = async (name) => {
    if (name === "@angular/build:dev-server") {
      scenario.events.push("acquire");
      scenario.acquiring = true;
      await devServerGate;
    }

    return resolveBuilder(name);
  };

  const registry = new core.json.schema.CoreSchemaRegistry();
  const architect = new Architect(host, registry);
  const logger = new core.logging.Logger("serve-test");

  logger.subscribe((entry) => scenario.logs.push(entry));

  const run = await architect.scheduleTarget({ project: "proof", target: "serve" }, {}, { logger });
  const current = scenario;

  run.output.subscribe({
    // Architect adds the run's target and builder info to every output.
    next: ({ target: _target, info: _info, ...output }) => current.outputs.push(output),
    error: (error) => {
      current.errors.push(error);
      current.done = true;
    },
    complete: () => {
      current.done = true;
    },
  });

  return { run, scenario: current };
}

function watcherOf(state) {
  return state.watchers[0];
}

// A watcher event, without the settle delay running out. Serve inspects an event that arrives
// between passes before it starts the settle delay, so the event's callbacks run first.
async function touch(state, path = "src/routes/page.ts", event = "change") {
  watcherOf(state).emit("all", event, resolve(packageDirectory, path));
  await settle();
}

// A watcher event, then the settle delay running out.
async function change(state, path, event) {
  await touch(state, path, event);
  mock.timers.tick(settleDelay);
}

function errors(state) {
  const messages = [];

  for (const entry of state.logs) {
    if (entry.level === "error") {
      messages.push(entry.message);
    }
  }

  return messages;
}

// Reaches the served state: watcher ready, initial generation succeeded, dev server started.
// `initial` is what the initial pass wrote: filesystem definitions by path.
async function started({ initial = new Map(), ...options } = {}) {
  const session = await serve(options);
  const { scenario: state } = session;

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].publish(initial);
  await until(() => state.servers.length === 1, "the dev server");

  return session;
}

test("serve watches the scan directory and starts the dev server after the initial generation", async () => {
  const { run, scenario: state } = await started();
  const watcher = watcherOf(state);

  assert.deepEqual(watcher.roots, [resolve(packageDirectory, "src/routes")]);
  assert.deepEqual(watcher.options, { ignoreInitial: true, followSymlinks: false });
  assert.equal(state.passes.length, 1);
  assert.equal(state.servers[0].options.poll, 1000);
  assert.equal(state.servers[0].options.port, 0);

  state.servers[0].subscriber.next({ success: true, baseUrl: "http://localhost:4200/" });
  await until(() => state.outputs.length === 1, "the forwarded output");
  assert.deepEqual(state.outputs, [{ success: true, baseUrl: "http://localhost:4200/" }]);

  await run.stop();
  assert.equal(watcher.closed, true);
  assert.equal(state.servers[0].stopped, true);
});

test("an edit during a pass causes exactly one more pass, however many edits arrive", async () => {
  const { run, scenario: state } = await started();

  await change(state);
  await until(() => state.passes.length === 2, "the second pass");

  await change(state);
  await change(state, "src/routes/other/page.ts");
  await settle();
  assert.equal(state.passes.length, 2, "A running pass is never doubled");

  state.passes[1].resolve();
  await until(() => state.passes.length === 3, "the rerun");
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3, "One rerun covers every edit during the pass");

  await run.stop();
});

// The edit lands at each microtask boundary from the pass settling until well after the pass's
// bookkeeping finishes, covering the window between the last dirty check and finalization.
// Generation's own writes of the per-route copies need no further pass; their marker is the last
// line, also when Git checks them out with CRLF. A lookalike without it is an edit.
test("marked writes of route.generated.ts, destination.generated.ts and children.generated.ts are not edits", async () => {
  const { run, scenario: state } = await started();
  const directory = resolve(packageDirectory, "../../.scratch/router-serve", String(process.pid));
  const marker = (name) => `// @loozo/angular-router routegen: owned ${name}`;

  await mkdir(directory, { recursive: true });

  async function written(name, bytes) {
    const path = resolve(directory, name);

    await writeFile(path, bytes);
    watcherOf(state).emit("all", "change", path);
    await settle();
    mock.timers.tick(settleDelay);
  }

  await written("route.generated.ts", `const route = 1;\n${marker("route.generated.ts")}\n`);
  await written(
    "destination.generated.ts",
    `const destination = 1;\r\n${marker("destination.generated.ts")}\r\n`,
  );
  // A children table carries its marker on its first line.
  await written(
    "children.generated.ts",
    `${marker("children.generated.ts")}\nexport const routes = [];\n`,
  );
  assert.equal(state.passes.length, 1, "Owned copies and children tables are not edits");

  // The old facade carried the marker on its first line; it isn't owned output anymore.
  await written("route.generated.ts", `${marker("route.generated.ts")}\nconst route = 1;\n`);
  await until(() => state.passes.length === 2, "the pass for an unowned route.generated.ts");
  state.passes[1].resolve();
  await settle();
  await written("destination.generated.ts", "export const destination = {};\n");
  await until(() => state.passes.length === 3, "the pass for an unmarked destination.generated.ts");
  state.passes[2].resolve();
  await settle();
  await written("children.generated.ts", "export const routes = [];\n");
  await until(() => state.passes.length === 4, "the pass for an unmarked children.generated.ts");
  state.passes[3].resolve();

  await run.stop();
});

test("an edit at any point after a pass settles is never lost", async () => {
  const { run, scenario: state } = await started();

  await change(state);
  await until(() => state.passes.length === 2, "the first edit's pass");

  for (let delay = 0; delay < 40; delay++) {
    const before = state.passes.length;

    state.passes.at(-1).resolve();

    for (let tick = 0; tick < delay; tick++) {
      await Promise.resolve();
    }

    await change(state);
    await until(
      () => state.passes.length === before + 1,
      `the pass for an edit ${delay} ticks late`,
    );
  }

  state.passes.at(-1).resolve();
  await settle();
  assert.equal(state.passes.length, 42, "Every edit caused exactly one pass");

  await run.stop();
});

test("edits before the watcher is ready are covered by the initial generation", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  await change(state);
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].resolve();
  await until(() => state.servers.length === 1, "the dev server");
  await settle();
  assert.equal(state.passes.length, 1);

  await run.stop();
});

test("an edit during the initial generation causes one pass after it", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  await change(state);
  await change(state);
  await settle();
  assert.equal(state.passes.length, 1, "Edits wait for the initial generation");

  state.passes[0].resolve();
  await until(() => state.passes.length === 2, "the folded-in pass");
  state.passes[1].resolve();
  await until(() => state.servers.length === 1, "the dev server");
  await settle();
  assert.equal(state.passes.length, 2);
  assert.deepEqual(
    state.events,
    ["generate", "generate", "acquire"],
    "The folded-in pass starts before the dev server is scheduled",
  );

  await run.stop();
});

test("a failed initial generation reports a build failure and never starts the dev server", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].reject(new Error("Route diagnostics"));
  await until(() => state.done, "completion");

  assert.deepEqual(state.outputs, [{ success: false }]);
  assert.deepEqual(state.errors, []);
  assert.deepEqual(errors(state), ["Route diagnostics"]);
  assert.equal(watcherOf(state).closed, true);
  assert.equal(state.servers.length, 0);

  await change(state);
  await settle();
  assert.equal(state.passes.length, 1);

  await run.stop();
});

test("a failed later pass is logged and serving continues", async () => {
  const { run, scenario: state } = await started();

  await change(state);
  await until(() => state.passes.length === 2, "the second pass");
  state.passes[1].reject(new Error("Route diagnostics"));
  await until(() => errors(state).length === 1, "the logged failure");
  assert.deepEqual(errors(state), ["Route diagnostics"]);

  await change(state);
  await until(() => state.passes.length === 3, "the pass after the failure");
  state.passes[2].resolve();
  await settle();

  assert.equal(state.done, false);
  assert.equal(state.servers[0].stopped, false);
  assert.equal(watcherOf(state).closed, false);

  await run.stop();
});

test("a failed later pass still runs the rerun queued during it", async () => {
  const { run, scenario: state } = await started();

  await change(state);
  await until(() => state.passes.length === 2, "the second pass");
  await change(state);
  state.passes[1].reject(new Error("Route diagnostics"));
  await until(() => state.passes.length === 3, "the queued rerun");
  assert.deepEqual(errors(state), ["Route diagnostics"]);
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3);
  assert.equal(state.done, false);

  await run.stop();
});

test("a watcher error before ready fails serve; after startup it is logged", async () => {
  const failing = await serve();

  await until(() => failing.scenario.watchers.length === 1, "the watcher");
  watcherOf(failing.scenario).emit("error", new Error("EMFILE"));
  await until(() => failing.scenario.done, "the failure");

  assert.equal(failing.scenario.errors.length, 1);
  assert.match(String(failing.scenario.errors[0]), /EMFILE/);
  assert.equal(watcherOf(failing.scenario).closed, true);
  assert.equal(failing.scenario.passes.length, 0);
  assert.equal(failing.scenario.servers.length, 0);
  await failing.run.stop();

  const { run, scenario: state } = await started();

  watcherOf(state).emit("error", new Error("EMFILE"));
  await until(() => errors(state).length === 1, "the logged error");
  assert.match(errors(state)[0], /EMFILE/);
  await settle();
  assert.equal(state.done, false);
  assert.equal(state.servers[0].stopped, false);

  await run.stop();
});

test("a watcher error during the initial generation is logged and serve still starts", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  watcherOf(state).emit("error", new Error("ENOSPC"));
  await until(() => errors(state).length === 1, "the logged error");
  state.passes[0].resolve();
  await until(() => state.servers.length === 1, "the dev server");

  await change(state);
  await until(() => state.passes.length === 2, "the pass after startup");
  state.passes[1].resolve();
  await settle();
  assert.equal(errors(state).length, 1);
  assert.match(errors(state)[0], /ENOSPC/);
  assert.equal(state.done, false);
  assert.equal(state.servers[0].stopped, false);
  assert.equal(watcherOf(state).closed, false);

  await run.stop();
});

for (const [phase, gate, waiting] of [
  ["resolving the build target's options", "optionsGate", "resolvingOptions"],
  ["resolving the workspace paths", "workspaceGate", "resolvingWorkspace"],
]) {
  test(`stopping while ${phase} never watches, generates or serves`, async () => {
    const open = Promise.withResolvers();
    const { run, scenario: state } = await serve({ [gate]: open.promise });

    await until(() => state[waiting], phase);
    await run.stop();
    open.resolve();
    await settle();
    assert.equal(state.watchers.length, 0);
    assert.equal(state.passes.length, 0);
    assert.equal(state.servers.length, 0);
    assert.deepEqual(state.errors, []);
  });
}

test("stopping before the watcher is ready closes it and never generates", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  await run.stop();
  assert.equal(watcherOf(state).closed, true);

  watcherOf(state).emit("ready");
  await change(state);
  await settle();
  assert.equal(state.passes.length, 0);
  assert.equal(state.servers.length, 0);
});

test("stopping during the initial generation cancels it, waits for it and never serves", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");

  const pass = state.passes[0];
  let stopped = false;

  void run.stop().then(() => (stopped = true));
  await until(() => pass.isStopped(), "the cancellation signal");
  assert.equal(watcherOf(state).closed, true);
  await settle();
  assert.equal(stopped, false, "Stopping waits for the cancelled generation");

  await change(state);
  pass.resolve();
  await until(() => stopped, "the stop");
  await settle();
  assert.equal(state.passes.length, 1);
  assert.equal(state.servers.length, 0);
});

test("stopping during a later pass cancels it and stops the dev server", async () => {
  const { run, scenario: state } = await started();

  await change(state);
  await until(() => state.passes.length === 2, "the second pass");

  const pass = state.passes[1];

  void run.stop();
  await until(() => pass.isStopped(), "the cancellation signal");
  await change(state);
  pass.resolve();
  await until(() => state.servers[0].stopped, "the dev server stop");
  await settle();
  assert.equal(state.passes.length, 2);
  assert.equal(watcherOf(state).closed, true);
});

test("stopping while the dev server is being acquired waits for it, then stops it once", async () => {
  const gate = Promise.withResolvers();
  const end = Promise.withResolvers();
  const { run, scenario: state } = await serve({
    devServerGate: gate.promise,
    devServerEndGate: end.promise,
  });

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].resolve();
  await until(() => state.acquiring, "the dev server acquisition");

  let stopped = false;

  void run.stop().then(() => (stopped = true));
  await until(() => watcherOf(state).closed, "the watcher close");
  await settle();
  assert.equal(stopped, false, "Stopping waits for the acquisition");

  gate.resolve();
  await until(() => state.devServerStops > 0, "the dev server stop");
  await settle();
  assert.equal(state.devServerStops, 1);
  assert.equal(stopped, false, "Stopping waits for the dev server's stop");
  assert.equal(state.clears, 0, "Nothing clears while the dev server stops");

  end.resolve();
  await until(() => stopped, "the stop");
  await settle();
  assert.equal(state.devServerStops, 1);
  assert.equal(state.clears, 1, "Stopping clears once the dev server stopped");
  assert.deepEqual(state.outputs, []);
});

test("the dev server finishing ends serve and releases the watcher", async () => {
  const completing = await started();

  completing.scenario.servers[0].subscriber.complete();
  await until(() => completing.scenario.done, "completion");
  assert.deepEqual(completing.scenario.errors, []);
  assert.equal(watcherOf(completing.scenario).closed, true);
  await completing.run.stop();

  const { run, scenario: state } = await started();

  state.servers[0].subscriber.error(new Error("Port in use"));
  await until(() => state.done, "the failure");
  assert.equal(state.errors.length, 1);
  assert.match(String(state.errors[0]), /Port in use/);
  assert.equal(watcherOf(state).closed, true);
  await run.stop();
});

// The pass, the watcher's close and the dev server's teardown settle in turn, each one last once.
// Overlapping stops share one teardown, which releases each resource once and clears the compiler
// state only after everything settled.
for (const last of ["pass", "watcher", "dev server"]) {
  test(`stopping waits for the ${last} when it settles last`, async () => {
    const { run, scenario: state } = await started({ holdTeardown: true });
    const watcher = watcherOf(state);
    const [server] = state.servers;

    await change(state);
    await until(() => state.passes.length === 2, "the second pass");

    const pass = state.passes[1];
    const settlers = {
      pass: () => pass.resolve(),
      watcher: () => watcher.closure.resolve(),
      "dev server": () => server.teardown.resolve(),
    };
    const order = [...Object.keys(settlers).filter((name) => name !== last), last];
    let stops = 0;

    void run.stop().then(() => stops++);
    void run.stop().then(() => stops++);
    await until(() => pass.isStopped(), "the cancellation signal");
    await until(() => server.teardowns > 0, "the dev server teardown");
    await settle();
    assert.equal(watcher.closes, 1);
    assert.equal(server.teardowns, 1);
    assert.equal(state.clears, 0, "Nothing clears while the pass runs");

    for (const [index, name] of order.entries()) {
      settlers[name]();
      await settle();

      if (index < order.length - 1) {
        assert.equal(stops, 0, `Stopping waits for the ${order.slice(index + 1).join(" and ")}`);
        assert.equal(state.done, false);
        // The stopped pass clears its own partial state as it settles.
        assert.equal(state.clears, pass.settled ? 1 : 0, `Clears after the ${name} settles`);
      }
    }

    await until(() => stops === 2, "both stops");
    await until(() => state.done, "completion");
    assert.equal(state.clears, 2, "Stopping clears once everything settled");
    assert.deepEqual(state.errors, []);
    assert.deepEqual(state.outputs, []);
    assert.equal(watcher.closes, 1);
    assert.equal(server.teardowns, 1);
    assert.equal(state.passes.length, 2);
  });
}

test("with translated segments, serve watches the catalogs and checks them on every edit", async () => {
  const { run, scenario: state } = await started({
    build: { translateSegments: true, polyfills: ["@angular/localize/init"] },
    metadata: {
      i18n: {
        sourceLocale: { code: "en" },
        locales: {
          de: "src/locale/messages.de.xlf",
          fr: { translation: ["src/locale/a.fr.json", "src/locale/b.fr.json"] },
        },
      },
    },
  });
  const watcher = watcherOf(state);

  // Catalogs outside the scan directory are checked by polling (the config-input tests below), not
  // given to the watcher; an event for one, as for a catalog inside it, still runs a pass.
  assert.deepEqual(watcher.roots, [resolve(packageDirectory, "src/routes")]);
  assert.equal(state.passes[0].router.translateSegments, true);
  assert.deepEqual(state.passes[0].router.localization, {
    sourceLocale: "en",
    locales: [
      { code: "de", files: [resolve(packageDirectory, "src/locale/messages.de.xlf")] },
      {
        code: "fr",
        files: [
          resolve(packageDirectory, "src/locale/a.fr.json"),
          resolve(packageDirectory, "src/locale/b.fr.json"),
        ],
      },
    ],
    polyfills: ["@angular/localize/init"],
  });

  // A catalog edit is one more pass; a bad one is logged and serving continues.
  await change(state, "src/locale/messages.de.xlf");
  await until(() => state.passes.length === 2, "the catalog pass");
  state.passes[1].reject(new Error('Locale de: route.segment.teams translates to "a/b"'));
  await until(() => errors(state).length === 1, "the logged failure");
  await settle();
  assert.equal(state.passes.length, 2);
  assert.equal(state.servers[0].stopped, false);

  // The repair clears it on the next pass.
  await change(state, "src/locale/messages.de.xlf");
  await until(() => state.passes.length === 3, "the repair pass");
  state.passes[2].resolve();
  await settle();
  assert.equal(errors(state).length, 1);

  await run.stop();
});

test("without translated segments, serve watches no catalog and passes no localization", async () => {
  const { run, scenario: state } = await started({
    metadata: { i18n: { locales: { de: "src/locale/messages.de.xlf" } } },
  });

  assert.deepEqual(watcherOf(state).roots, [resolve(packageDirectory, "src/routes")]);
  assert.equal(state.passes[0].router.localization, undefined);

  await run.stop();
});

function warnings(state) {
  const messages = [];

  for (const entry of state.logs) {
    if (entry.level === "warn") {
      messages.push(entry.message);
    }
  }

  return messages;
}

// Starts serve like started(), resolving the initial pass with `words`.
async function startedWith(options, words) {
  const session = await serve(options);
  const { scenario: state } = session;

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].resolve(words);
  await until(() => state.servers.length === 1, "the dev server");

  return session;
}

const localized = {
  build: {
    translateSegments: true,
    polyfills: ["@angular/localize/init"],
    localize: ["de"],
    define: { appVersion: '"1"' },
  },
  metadata: {
    i18n: { sourceLocale: "en", locales: { de: "src/locale/messages.de.xlf" } },
  },
};

function germanWords(entries) {
  return new Map([["de", new Map(entries)]]);
}

test("a single-locale serve defines the locale table, with the served locale at its flat base", async () => {
  const { run, scenario: state } = await startedWith(
    localized,
    germanWords([
      ["products", "produkte"],
      ["teams", "teams"],
      ["members", "mitglieder"],
    ]),
  );
  const { define } = state.servers[0].options;

  // The build target's own define reaches Angular through the build options; serve adds the table
  // to the dev server's, which Angular merges into them.
  assert.deepEqual(Object.keys(define), ["loozoRouterLocales"]);
  assert.deepEqual(JSON.parse(define.loozoRouterLocales), {
    locales: [
      { code: "en", baseHref: "/en/", words: [] },
      {
        code: "de",
        baseHref: "/",
        words: [
          ["members", "mitglieder"],
          ["products", "produkte"],
        ],
      },
    ],
  });
  assert.deepEqual(warnings(state), []);

  await run.stop();
});

test("serve merges the table into its own define, and rejects the reserved key in either", async () => {
  const merged = await startedWith(
    {
      ...localized,
      build: { ...localized.build, baseHref: "/app/" },
      // As angular.json gives it: JSON.parse keeps "__proto__" an own entry.
      serveOptions: { define: JSON.parse('{"__proto__":"\\"p\\"","apiUrl":"\\"/api\\""}') },
    },
    germanWords([]),
  );
  const { define } = merged.scenario.servers[0].options;

  assert.equal(define.apiUrl, '"/api"');
  assert.deepEqual(Object.getOwnPropertyDescriptor(define, "__proto__")?.value, '"p"');
  assert.equal(Object.getPrototypeOf(define), Object.prototype);
  // The served locale sits at the build's baseHref; the others keep their production base.
  assert.deepEqual(JSON.parse(define.loozoRouterLocales).locales, [
    { code: "en", baseHref: "/app/en/", words: [] },
    { code: "de", baseHref: "/app/", words: [] },
  ]);
  await merged.run.stop();

  for (const reserved of [
    { ...localized, build: { ...localized.build, define: { loozoRouterLocales: "{}" } } },
    { ...localized, serveOptions: { define: { loozoRouterLocales: "{}" } } },
  ]) {
    const { scenario: state } = await serve(reserved);

    await until(() => state.done, "the failed serve");
    assert.equal(state.passes.length, 0);
    assert.equal(state.servers.length, 0);
    assert.match(
      String(state.errors[0]?.message ?? state.errors[0]),
      /define\.loozoRouterLocales is reserved by @loozo\/angular-router: remove it from the build options/,
    );
  }
});

test("serve defines no table unless it serves exactly one locale", async () => {
  for (const localize of [undefined, false, true, ["en", "de"]]) {
    const build = { ...localized.build, localize };

    if (localize === undefined) {
      delete build.localize;
    }

    const { run, scenario: state } = await startedWith(
      { ...localized, build },
      germanWords([["products", "produkte"]]),
    );

    assert.equal(state.servers[0].options.define, undefined, String(localize));
    await run.stop();
  }
});

test("a later pass that changes the table warns once per distinct table; the dev server keeps its own", async () => {
  const { run, scenario: state } = await startedWith(
    localized,
    germanWords([
      ["products", "produkte"],
      ["members", "mitglieder"],
    ]),
  );
  const define = state.servers[0].options.define.loozoRouterLocales;

  // Unchanged words: no warning.
  await change(state);
  await until(() => state.passes.length === 2, "the unchanged pass");
  state.passes[1].resolve(
    germanWords([
      ["products", "produkte"],
      ["members", "mitglieder"],
    ]),
  );
  await settle();
  assert.deepEqual(warnings(state), []);

  // A changed word warns, naming it.
  await change(state, "src/locale/messages.de.xlf");
  await until(() => state.passes.length === 3, "the changed pass");
  state.passes[2].resolve(
    germanWords([
      ["products", "produkte"],
      ["members", "mitwirkende"],
    ]),
  );
  await until(() => warnings(state).length === 1, "the warning");
  assert.equal(
    warnings(state)[0],
    "Locale words changed (route.segment.members in de). Links from localeUrls keep the words ng serve started with until you restart it.",
  );

  // The same changed table again: no second warning. A failed pass warns nothing.
  await change(state);
  await until(() => state.passes.length === 4, "the repeated pass");
  state.passes[3].resolve(
    germanWords([
      ["products", "produkte"],
      ["members", "mitwirkende"],
    ]),
  );
  await change(state);
  await until(() => state.passes.length === 5, "the failed pass");
  state.passes[4].reject(new Error("broken"));
  await until(() => errors(state).length === 1, "the logged failure");
  await settle();
  assert.equal(warnings(state).length, 1);

  // Another distinct table warns again, naming up to three words.
  await change(state);
  await until(() => state.passes.length === 6, "the next pass");
  state.passes[5].resolve(
    germanWords([
      ["products", "waren"],
      ["members", "mitwirkende"],
      ["offers", "angebote"],
      ["teams", "mannschaften"],
      ["docs", "dokumente"],
    ]),
  );
  await until(() => warnings(state).length === 2, "the second warning");
  assert.equal(
    warnings(state)[1],
    "Locale words changed (route.segment.docs in de, route.segment.members in de, route.segment.offers in de and 2 more). Links from localeUrls keep the words ng serve started with until you restart it.",
  );

  // Back to the started table: nothing new.
  await change(state);
  await until(() => state.passes.length === 7, "the restoring pass");
  state.passes[6].resolve(
    germanWords([
      ["products", "produkte"],
      ["members", "mitglieder"],
    ]),
  );
  await settle();
  assert.equal(warnings(state).length, 2);
  assert.equal(state.servers.length, 1);
  assert.equal(state.servers[0].options.define.loozoRouterLocales, define);

  await run.stop();
});

// Events for files no generation pass reads. The watcher is fake, but serve inspects each path, so
// these are real files in a scratch directory.
const inertExtensions = [
  ".html",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".md",
];
const scratch = resolve(packageDirectory, "../../.scratch/router-serve", String(process.pid));

async function scratchDirectory(name) {
  const directory = resolve(scratch, name);

  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });

  return directory;
}

// A regular file serve may skip an event for.
async function asset(name = "page.html") {
  const path = resolve(await scratchDirectory(`asset-${name}`), name);

  await writeFile(path, "<p>Page</p>\n");

  return path;
}

test("adding, changing or removing a template, style, image, font or Markdown file between passes runs no pass", async () => {
  const { run, scenario: state } = await started();
  const directory = await scratchDirectory("inert");

  // The extension is compared without case.
  for (const extension of [...inertExtensions, ".SVG"]) {
    const path = resolve(directory, `file${extension}`);

    await writeFile(path, "content\n");
    await change(state, path, "add");
    await change(state, path, "change");
    await rm(path);
    await change(state, path, "unlink");
  }

  await settle();
  assert.equal(state.passes.length, 1);

  await run.stop();
});

test("every event serve can't prove inert runs a pass", async () => {
  const { run, scenario: state } = await started();
  const directory = await scratchDirectory("regenerates");
  const target = resolve(directory, "target.svg");
  const regular = resolve(directory, "regular.css");

  await writeFile(target, "<svg/>\n");
  await writeFile(regular, "p {}\n");
  await symlink(target, resolve(directory, "linked.svg"));
  await symlink(resolve(directory, "missing.svg"), resolve(directory, "dangling.svg"));
  state.inspectionErrors.set(resolve(directory, "unreadable.css"), "EACCES");

  const cases = [
    ["a route", "change", "src/routes/teams/route.ts"],
    ["a helper", "change", "src/routes/teams/helper.ts"],
    ["a page with an inline template", "change", "src/routes/teams/page.ts"],
    ["a removed route", "unlink", "src/routes/teams/route.ts"],
    ["a JSON file", "change", "src/routes/tsconfig.json"],
    ["an added directory", "addDir", "src/routes/teams"],
    ["a removed directory", "unlinkDir", "src/routes/teams"],
    ["a removed directory whose path now holds an asset", "unlinkDir", regular],
    ["a symlinked asset", "add", resolve(directory, "linked.svg")],
    ["a removal with a dangling symlink at its path", "unlink", resolve(directory, "dangling.svg")],
    ["an asset path lstat fails on", "unlink", resolve(directory, "unreadable.css")],
    ["an asset that isn't there on a change", "change", resolve(directory, "gone.css")],
  ];

  for (const [name, event, path] of cases) {
    const before = state.passes.length;

    await change(state, path, event);
    await until(() => state.passes.length === before + 1, `the pass for ${name}`);
    state.passes.at(-1).resolve();
    await settle();
  }

  await run.stop();
});

test("an event for a catalog runs a pass whatever its extension or case", async () => {
  const directory = await scratchDirectory("catalogs");
  const catalog = resolve(directory, "messages.de.html");

  await writeFile(catalog, "<p>Katalog</p>\n");

  const { run, scenario: state } = await started({
    build: { translateSegments: true, polyfills: ["@angular/localize/init"] },
    metadata: {
      i18n: {
        sourceLocale: "en",
        locales: { de: `../../.scratch/router-serve/${process.pid}/catalogs/messages.de.html` },
      },
    },
  });

  assert.deepEqual(watcherOf(state).roots, [resolve(packageDirectory, "src/routes")]);

  await change(state, catalog);
  await until(() => state.passes.length === 2, "the catalog's pass");
  state.passes[1].resolve();
  await settle();

  // On a case-insensitive filesystem this is the catalog too.
  await change(state, catalog.toUpperCase(), "unlink");
  await until(() => state.passes.length === 3, "the pass for the catalog in another case");
  state.passes[2].resolve();
  await settle();

  await run.stop();
});

// The builder's own inputs, in a scratch workspace: its generation tsconfig, the configs it
// extends and its package.json.
test("each config input's change runs one pass, also mixed with a source edit or during a pass, and stop ends the check", async () => {
  const pollInterval = 500;
  const workspace = resolve(packageDirectory, ".scratch/serve-workspace", String(process.pid));
  const path = (name) => resolve(workspace, name);
  const json = (value) => `${JSON.stringify(value)}\n`;

  await rm(workspace, { recursive: true, force: true });
  await mkdir(path("src/routes"), { recursive: true });
  await writeFile(path("package.json"), json({ name: "app" }));
  await writeFile(path("tsconfig.json"), json({ extends: "./tsconfig.base.json" }));
  await writeFile(path("tsconfig.base.json"), json({ extends: "./tsconfig.root.json" }));
  await writeFile(path("tsconfig.root.json"), json({ compilerOptions: { strict: true } }));
  await writeFile(path("extra.json"), json({ compilerOptions: {} }));

  const { run, scenario: state } = await serve({
    workspace,
    build: { tsconfig: "tsconfig.json", scanDirectories: ["src/routes"] },
  });
  // The check starts before the watcher, and no mocked time has passed since.
  let elapsed = 0;

  function advance(milliseconds) {
    mock.timers.tick(milliseconds);
    elapsed += milliseconds;
  }

  // Runs the next check, then the settle delay it may have started.
  async function check() {
    advance(pollInterval - (elapsed % pollInterval));
    await settle();
    advance(settleDelay);
    await settle();
  }

  async function passed(count, description) {
    await until(() => state.passes.length === count, description);
    state.passes[count - 1].resolve();
    await settle();
  }

  await until(() => state.watchers.length === 1, "the watcher");
  assert.deepEqual(watcherOf(state).roots, [path("src/routes")]);
  // An edit before the initial pass is read by it, so no check reports it afterwards.
  await writeFile(
    path("tsconfig.json"),
    json({ extends: "./tsconfig.base.json", include: ["src"] }),
  );
  watcherOf(state).emit("ready");
  await passed(1, "the initial generation");
  await until(() => state.servers.length === 1, "the dev server");
  await check();
  assert.equal(state.passes.length, 1, "The initial pass covered the earlier edit");

  let passes = 1;

  for (const { name, value } of [
    { name: "tsconfig.json", value: { extends: "./tsconfig.base.json" } },
    { name: "tsconfig.base.json", value: { extends: "./tsconfig.root.json", compilerOptions: {} } },
    { name: "tsconfig.root.json", value: { compilerOptions: { strict: false } } },
    { name: "package.json", value: { name: "renamed" } },
  ]) {
    await writeFile(path(name), json(value));
    await check();
    passes++;
    await passed(passes, `the pass for ${name}`);
  }

  // A base named before it exists runs a pass once it's created.
  await writeFile(
    path("tsconfig.json"),
    json({ extends: ["./tsconfig.base.json", "./later.json"] }),
  );
  await check();
  passes++;
  await passed(passes, "the pass naming a missing base");
  await writeFile(path("later.json"), json({ compilerOptions: {} }));
  await check();
  passes++;
  await passed(passes, "the created base's pass");

  // A source edit and a config edit just after a check: the source edit's pass reads both, so the
  // next check finds nothing new.
  await writeFile(path("later.json"), json({ compilerOptions: { noUnusedLocals: true } }));
  await touch(state, path("src/routes/page.ts"));
  advance(settleDelay);
  passes++;
  await passed(passes, "the source edit's pass");
  await check();
  assert.equal(state.passes.length, passes, "The config edit the pass read runs no second pass");

  // A change while a pass runs queues exactly one more.
  await writeFile(path("tsconfig.root.json"), json({ compilerOptions: { strict: true } }));
  await check();
  passes++;
  await until(() => state.passes.length === passes, "the root's pass");
  await writeFile(
    path("tsconfig.root.json"),
    json({ compilerOptions: { strict: true, noImplicitAny: true } }),
  );
  await check();
  assert.equal(state.passes.length, passes, "A running pass is never doubled");
  state.passes[passes - 1].resolve();
  passes++;
  await passed(passes, "the rerun");
  await check();
  assert.equal(state.passes.length, passes, "The rerun read the change");

  // A base added to the chain is checked from the pass that reads it; one removed isn't.
  await writeFile(
    path("tsconfig.json"),
    json({ extends: ["./tsconfig.base.json", "./extra.json"] }),
  );
  await check();
  passes++;
  await passed(passes, "the pass adding a base");
  await writeFile(path("extra.json"), json({ compilerOptions: { noUnusedParameters: true } }));
  await check();
  passes++;
  await passed(passes, "the added base's pass");
  await writeFile(path("tsconfig.json"), json({ extends: "./tsconfig.base.json" }));
  await check();
  passes++;
  await passed(passes, "the pass removing it");
  await writeFile(path("extra.json"), json({ compilerOptions: {} }));
  await check();
  assert.equal(state.passes.length, passes, "A removed base runs no pass");

  // Stopping releases the check's timer.
  const clears = mock.method(globalThis, "clearInterval");

  try {
    await run.stop();
    assert.ok(clears.mock.callCount() >= 1, "The check's interval is cleared");
  } finally {
    clears.mock.restore();
  }

  await writeFile(path("tsconfig.json"), json({ compilerOptions: { strict: true } }));
  await check();
  assert.equal(state.passes.length, passes, "Stopping ends the check");
});

// Serve checks the tsconfig, its extends chain, the manifest and catalogs every 500 ms
// (serve-config.test.mjs covers what it detects); with a catalog outside the scan directory, a
// change runs one pass, and the pass takes the state it reads as the new baseline.
test("a catalog outside the scan directory is checked by polling, and a pass's baseline is what it read", async () => {
  const pollInterval = 500;
  const directory = await scratchDirectory("polled-catalogs");
  const catalog = resolve(directory, "messages.de.xlf");

  await writeFile(catalog, "<xliff/>\n");

  const { run, scenario: state } = await started({
    build: { translateSegments: true, polyfills: ["@angular/localize/init"] },
    metadata: {
      i18n: {
        sourceLocale: "en",
        locales: {
          de: `../../.scratch/router-serve/${process.pid}/polled-catalogs/messages.de.xlf`,
        },
      },
    },
  });
  // The check started with the watcher, and no mocked time has passed since.
  let elapsed = 0;

  function advance(milliseconds) {
    mock.timers.tick(milliseconds);
    elapsed += milliseconds;
  }

  // Runs the next check, then the settle delay it may have started.
  async function check() {
    advance(pollInterval - (elapsed % pollInterval));
    await settle();
    advance(settleDelay);
    await settle();
  }

  await writeFile(catalog, "<xliff version='2.0'/>\n");
  await check();
  await until(() => state.passes.length === 2, "the edited catalog's pass");
  state.passes[1].resolve();
  await settle();

  await rm(catalog);
  await check();
  await until(() => state.passes.length === 3, "the deleted catalog's pass");
  state.passes[2].resolve();
  await settle();

  await writeFile(catalog, "<xliff version='2.1'/>\n");
  await check();
  await until(() => state.passes.length === 4, "the recreated catalog's pass");
  state.passes[3].resolve();
  await settle();

  // A source edit and a catalog edit just after a check: the source edit's pass reads both, so the
  // next check finds nothing new.
  await writeFile(catalog, "<xliff version='2.2'/>\n");
  await touch(state);
  advance(settleDelay);
  await until(() => state.passes.length === 5, "the source edit's pass");
  state.passes[4].resolve();
  await settle();
  await check();
  assert.equal(state.passes.length, 5, "The catalog edit the pass read runs no second pass");

  await run.stop();

  await writeFile(catalog, "<xliff version='2.3'/>\n");
  await check();
  assert.equal(state.passes.length, 5, "Stopping ends the check");
});

// Serve's watcher misses some changes to the config inputs and catalogs inside its scan directory:
// a rewrite that keeps the modification time, a file deleted or recreated while its event is lost,
// and an idle event for a config with an asset extension. The check sees them there too.
async function servedWithInputsInTheScanDirectory(t, name) {
  const pollInterval = 500;
  const workspace = resolve(packageDirectory, ".scratch/serve-workspace", `${process.pid}-${name}`);
  const path = (file) => resolve(workspace, file);
  const json = (value) => `${JSON.stringify(value)}\n`;

  await rm(workspace, { recursive: true, force: true });
  await mkdir(path("src/routes"), { recursive: true });
  await writeFile(path("package.json"), json({ name: "app" }));
  await writeFile(
    path("tsconfig.json"),
    json({ extends: ["./src/routes/base.json", "./src/routes/base.md"] }),
  );
  await writeFile(path("src/routes/base.json"), json({ compilerOptions: { strict: false } }));
  await writeFile(path("src/routes/base.md"), json({ compilerOptions: {} }));
  await writeFile(path("src/routes/messages.de.xlf"), "<xliff/>\n");

  const session = await started({
    workspace,
    build: {
      tsconfig: "tsconfig.json",
      scanDirectories: ["src/routes"],
      translateSegments: true,
      polyfills: ["@angular/localize/init"],
    },
    metadata: { i18n: { sourceLocale: "en", locales: { de: "src/routes/messages.de.xlf" } } },
  });
  const { scenario: state } = session;

  // Also when an assertion fails: a held pass would keep the stop waiting.
  t.after(async () => {
    for (const pass of state.passes) {
      pass.resolve();
    }

    await session.run.stop();
    await rm(workspace, { recursive: true, force: true });
  });

  // The check started before the watcher, and no mocked time has passed since.
  let elapsed = 0;

  function advance(milliseconds) {
    mock.timers.tick(milliseconds);
    elapsed += milliseconds;
  }

  // Runs the next check, then the settle delay it may have started.
  async function check() {
    advance(pollInterval - (elapsed % pollInterval));
    await settle();
    advance(settleDelay);
    await settle();
  }

  async function passed(count, description, { fail = false } = {}) {
    await until(() => state.passes.length === count, description);

    if (fail) {
      state.passes[count - 1].reject(new Error(description));
    } else {
      state.passes[count - 1].resolve();
    }

    await settle();
  }

  await settle();
  await check();
  assert.equal(state.passes.length, 1, "Nothing changed since the initial pass");

  return { ...session, path, advance, check, passed, elapsed: () => elapsed };
}

// Rewrites `path` with `text`, which has its current byte count, and puts back `seconds` as its
// access and modification times, so only its change time differs. Retried while the change time
// hasn't moved yet: the rewrite can share a timestamp tick with the times set before it.
function rewriteKeepingTimes(path, text, seconds) {
  const before = statSync(path);
  let after;

  for (let attempt = 0; attempt < 20; attempt++) {
    writeFileSync(path, text);
    utimesSync(path, seconds, seconds);
    after = statSync(path);

    if (after.ctimeMs !== before.ctimeMs) {
      break;
    }

    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }

  assert.deepEqual(
    [after.dev, after.ino, after.size, after.mtimeMs],
    [before.dev, before.ino, before.size, before.mtimeMs],
    "Only the change time differs",
  );
  assert.notEqual(after.ctimeMs, before.ctimeMs, "The change time moved");
}

// With no watcher event: a rewrite that keeps the modification time, a deletion and a recreation.
async function checkedWithoutWatcherEvents(t, name, file, text) {
  const {
    scenario: state,
    path,
    check,
    passed,
  } = await servedWithInputsInTheScanDirectory(t, name);
  // Whole seconds, which utimes restores exactly.
  const seconds = Math.floor(Date.now() / 1000) - 60;

  // Its times set, then a pass, so the check's baseline has them.
  utimesSync(path(file), seconds, seconds);
  await check();
  await passed(2, "the pass for the new times");

  rewriteKeepingTimes(path(file), text, seconds);
  await check();
  await passed(3, "the pass for the rewrite");

  await rm(path(file));
  await check();
  await passed(4, "the deletion's failing pass", { fail: true });

  await writeFile(path(file), text);
  await check();
  await passed(5, "the recreation's pass");

  await check();
  assert.equal(state.passes.length, 5, "Each change ran one pass");
}

test("a base inside the scan directory runs a pass when the watcher misses its change", async (t) => {
  await checkedWithoutWatcherEvents(
    t,
    "in-root-base",
    "src/routes/base.json",
    // The byte count of `{"compilerOptions":{"strict":false}}`.
    `${JSON.stringify({ compilerOptions: { strict: true } }).replace("true", "true ")}\n`,
  );
});

test("a catalog inside the scan directory runs a pass when the watcher misses its change", async (t) => {
  // The byte count of `<xliff/>\n`.
  await checkedWithoutWatcherEvents(
    t,
    "in-root-catalog",
    "src/routes/messages.de.xlf",
    " <xliff/>",
  );
});

test("a base with an asset extension inside the scan directory runs a pass although its watcher event is skipped", async (t) => {
  const {
    scenario: state,
    path,
    advance,
    check,
    passed,
  } = await servedWithInputsInTheScanDirectory(t, "in-root-asset-base");

  await writeFile(
    path("src/routes/base.md"),
    `${JSON.stringify({ compilerOptions: { strict: true } })}\n`,
  );
  await touch(state, path("src/routes/base.md"));
  advance(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1, "The watcher event is inert");

  await check();
  await passed(2, "the check's pass");
  await check();
  assert.equal(state.passes.length, 2, "One pass");
});

test("a watcher event and a check that see the same edit inside the scan directory run one pass", async (t) => {
  const {
    scenario: state,
    path,
    advance,
    check,
    elapsed,
  } = await servedWithInputsInTheScanDirectory(t, "in-root-both");

  // The watcher's event 100 ms before the next check, which sees the edit inside the event's
  // settle delay and restarts it: the pass starts 150 ms after the check, not after the event.
  advance(400 - (elapsed() % 500));
  await writeFile(path("src/routes/base.json"), `${JSON.stringify({ compilerOptions: {} })}\n`);
  await touch(state, path("src/routes/base.json"));
  advance(100);
  await settle();
  advance(50);
  await settle();

  const atTheEventsDeadline = state.passes.length;

  advance(100);
  await settle();

  // Every pass ends, and any delay still pending runs out.
  for (let round = 0; round < 3; round++) {
    for (const pass of state.passes) {
      pass.resolve();
    }

    await settle();
    await check();
  }

  assert.equal(state.passes.length, 2, "Both signals ran one pass");
  assert.equal(atTheEventsDeadline, 1, "The check restarted the settle delay");
});

// Generation reads a catalog through its symlink, so an edit of the file it resolves to is a
// catalog edit, and while the symlink dangles any such file could be the catalog.
test("an event for the file a catalog symlink resolves to runs a pass", async () => {
  const directory = await scratchDirectory("linked-catalogs");
  const target = resolve(directory, "catalog.html");
  const catalog = resolve(directory, "messages.de.xlf");

  await writeFile(target, "<p>Katalog</p>\n");
  await symlink(target, catalog);

  const { run, scenario: state } = await started({
    build: { translateSegments: true, polyfills: ["@angular/localize/init"] },
    metadata: {
      i18n: {
        sourceLocale: "en",
        locales: {
          de: `../../.scratch/router-serve/${process.pid}/linked-catalogs/messages.de.xlf`,
        },
      },
    },
  });

  await change(state, target);
  await until(() => state.passes.length === 2, "the pass for the catalog's target");
  state.passes[1].resolve();
  await settle();

  await rm(target);
  await change(state, target, "unlink");
  await until(() => state.passes.length === 3, "the pass for the dangling catalog");
  state.passes[2].resolve();
  await settle();

  await run.stop();
});

// Serve on Windows, where it also listens to chokidar's raw native notifications: a scan root
// holding an `Items` directory, the watcher's `raw` tuple as chokidar 5.0.0 emits it.
async function watchingRawRenames(t, { platform = "win32" } = {}) {
  const workspace = await scratchDirectory(`raw-${platform}`);
  const routes = resolve(workspace, "src/routes");

  await mkdir(resolve(routes, "Items"), { recursive: true });
  await writeFile(resolve(workspace, "package.json"), '{"name":"app"}');
  await writeFile(resolve(workspace, "tsconfig.json"), "{}");
  t.mock.property(process, "platform", platform);

  const { run, scenario: state } = await started({ workspace });

  t.mock.restoreAll();
  // A failed assertion still stops this serve, so the next test starts from a clean scenario.
  t.after(async () => {
    for (const pass of state.passes) {
      pass.resolve();
    }

    await settle();
    await run.stop();
  });

  const watcher = watcherOf(state);

  async function raw(name = "items", watchedPath = routes) {
    watcher.emit("raw", "rename", name, { watchedPath });
    await settle();
  }

  return { run, state, routes, raw };
}

test("on Windows, a raw directory rename without an all event runs one pass", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t);

  await rename(resolve(routes, "Items"), resolve(routes, "items"));
  await raw();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);

  state.passes[1].resolve();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);
  await run.stop();
});

test("off Windows, raw notifications run no pass", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t, { platform: "linux" });

  await rename(resolve(routes, "Items"), resolve(routes, "items"));
  await raw();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1);
  await run.stop();
});

test("raw renames of files, links, missing or outside paths run no pass", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t);
  const parent = resolve(routes, "..");

  await writeFile(resolve(routes, "route.ts"), "export default 1;\n");
  await symlink(resolve(routes, "Items"), resolve(routes, "link"), "junction");
  await mkdir(resolve(parent, "outside"));

  await raw("route.ts");
  await raw("link");
  await raw("missing");
  await raw("../outside");
  await raw(resolve(routes, "Items"));
  await raw("", routes);
  await raw("outside", parent);
  // The scan root itself, named from its outside parent: the subscription must be in scope, not
  // only the child.
  await raw("routes", parent);
  await raw(".");
  await raw("..");
  await raw("Items", "src/routes");
  await raw("route.ts", resolve(routes, "route.ts"));
  watcherOf(state).emit("raw", "change", "Items", { watchedPath: routes });
  watcherOf(state).emit("raw", "rename", null, { watchedPath: routes });
  watcherOf(state).emit("raw", "rename", "Items", undefined);
  await settle();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1);

  // The same listener does schedule for a directory, so the rejections above are the rules'. On
  // Windows chokidar reports the watched path with forward slashes, as given to fs.watch.
  await raw("Items", routes.replaceAll("\\", "/"));
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);
  state.passes[1].resolve();
  await settle();
  await run.stop();
});

test("a raw rename of a directory named like its parent, or under a replaced file, runs a pass", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t);
  const docs = resolve(routes, "docs");
  const replaced = resolve(routes, "replaced.ts");

  await mkdir(resolve(docs, "docs"), { recursive: true });
  await raw("docs", docs);
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2, "A child named like its parent is a directory hint");
  state.passes[1].resolve();
  await settle();

  // A notification from a file's old subscription, where a directory with that child now is:
  // the tree changed in scope, so a pass reads it.
  await mkdir(resolve(replaced, "child"), { recursive: true });
  await raw("child", replaced);
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 3);
  state.passes[2].resolve();
  await settle();
  await run.stop();
});

test("a raw directory rename and all events in one burst run one pass", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t);
  const old = resolve(routes, "Items");
  const items = resolve(routes, "items");

  await rename(old, items);
  await touch(state, old, "unlinkDir");
  await touch(state, items, "addDir");
  mock.timers.tick(settleDelay - 1);
  await raw();
  mock.timers.tick(1);
  await settle();
  assert.equal(state.passes.length, 1, "The raw hint restarts the same delay");

  mock.timers.tick(settleDelay - 1);
  await settle();
  assert.equal(state.passes.length, 2);

  state.passes[1].resolve();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);
  await run.stop();
});

test("raw directory renames during a running pass queue one rerun", async (t) => {
  const { run, state, routes, raw } = await watchingRawRenames(t);

  await change(state, resolve(routes, "page.ts"));
  await settle();
  assert.equal(state.passes.length, 2, "The all event started a pass");

  await rename(resolve(routes, "Items"), resolve(routes, "items"));
  await raw();
  await raw();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);

  state.passes[1].resolve();
  await settle();
  assert.equal(state.passes.length, 3);

  state.passes[2].resolve();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 3);
  await run.stop();
});

for (const outcome of ["a directory", "an error"]) {
  test(`stop while a raw rename's lstat is pending runs no pass and logs nothing when it finds ${outcome}`, async (t) => {
    const { run, state, routes, raw } = await watchingRawRenames(t);
    const items = resolve(routes, "items");
    const inspection = Promise.withResolvers();

    await rename(resolve(routes, "Items"), items);

    if (outcome === "an error") {
      state.inspectionErrors.set(items, "EACCES");
    }

    state.inspectionGate = inspection.promise;
    await raw();
    assert.equal(state.inspections, 1, "The hint's lstat is in flight");

    const logs = state.logs.length;

    await run.stop();
    inspection.resolve();
    await settle();
    mock.timers.tick(settleDelay);
    await settle();
    assert.equal(state.passes.length, 1);
    assert.equal(state.logs.length, logs);
  });
}

// The check's scope with Windows path forms: a drive compares without case, and a subscription on
// another drive or UNC share is out of scope before any lstat. Whether the check looked is the
// mocked lstat's count, so the shares need not exist.
test(
  "on Windows, a raw rename's subscription is in scope by drive and share, without case",
  { skip: process.platform !== "win32" && "Windows path forms" },
  async () => {
    scenario = createScenario();

    const routes = resolve(await scratchDirectory("raw-paths"), "src/routes");
    const share = "\\\\server\\share\\app\\src\\routes";
    const drive = routes[0].toUpperCase() === "Q" ? "R" : "Q";
    // A subscription below the share's root with other case and separators: the same share.
    const below = "//SERVER/SHARE/APP/SRC/ROUTES/Docs";

    await mkdir(resolve(routes, "Items"), { recursive: true });
    // Every leaf a containment regression would look at, so the check never reaches a network
    // share or a missing drive and fails on the count instead.
    for (const leaf of [
      `${share}\\Items`,
      "\\\\SERVER\\SHARE\\APP\\SRC\\ROUTES\\Docs\\Items",
      `${share.replace("\\share\\", "\\other\\")}\\Items`,
      share,
      `${drive}:${routes.slice(2)}\\Items`,
    ]) {
      scenario.inspectionErrors.set(leaf, "ENOENT");
    }

    async function hint(watchedPath, roots, name = "Items") {
      const before = scenario.inspections;
      const renamed = await renamedDirectory(
        { event: "rename", name, details: { watchedPath } },
        roots,
      );

      return { renamed, looked: scenario.inspections - before };
    }

    assert.deepEqual(await hint(routes.toUpperCase(), [routes]), { renamed: true, looked: 1 });
    assert.deepEqual(await hint(routes, [routes.toLowerCase()]), { renamed: true, looked: 1 });
    assert.deepEqual(await hint(`${drive}:${routes.slice(2)}`, [routes]), {
      renamed: false,
      looked: 0,
    });
    assert.deepEqual(await hint(share, [share]), { renamed: false, looked: 1 });
    assert.deepEqual(await hint(below, [share]), { renamed: false, looked: 1 });
    assert.deepEqual(await hint(share.replace("\\share\\", "\\other\\"), [share]), {
      renamed: false,
      looked: 0,
    });
    assert.deepEqual(await hint(share.slice(0, -"\\routes".length), [share], "routes"), {
      renamed: false,
      looked: 0,
    });
  },
);

test("a burst of watcher events within the settle delay runs one pass", async () => {
  const { run, scenario: state } = await started();

  await touch(state);
  mock.timers.tick(settleDelay - 1);
  await touch(state, "src/routes/other/page.ts");
  await touch(state, await asset());
  mock.timers.tick(settleDelay - 1);
  await settle();
  assert.equal(state.passes.length, 1, "Each event restarts the settle delay");

  mock.timers.tick(1);
  await until(() => state.passes.length === 2, "the pass");
  state.passes[1].resolve();
  await settle();
  assert.equal(state.passes.length, 2);

  await run.stop();
});

test("a burst still settling when the initial generation starts needs no pass after it", async () => {
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  await touch(state);
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  mock.timers.tick(settleDelay);
  state.passes[0].resolve();
  await until(() => state.servers.length === 1, "the dev server");
  await settle();
  assert.equal(state.passes.length, 1);

  await run.stop();
});

test("stopping cancels an edit that's still settling", async () => {
  const { run, scenario: state } = await started();

  await touch(state);
  await run.stop();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1);
});

// The file is gone by the time the inspection finishes, so the event isn't inert: only the stop
// check after the inspection keeps it from scheduling a pass.
test("stopping while serve inspects an asset event runs no pass", async () => {
  const { run, scenario: state } = await started();
  const gate = Promise.withResolvers();
  const path = await asset();

  state.inspectionGate = gate.promise;
  await touch(state, path);
  assert.equal(state.inspections, 1);
  await run.stop();
  await rm(path);
  gate.resolve();
  await settle();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1);
});

// The pass may have read the file before or after the event, so the event still regenerates even
// when its inspection only finishes after the pass succeeded.
test("an asset event during the initial generation runs one pass after it", async () => {
  const { run, scenario: state } = await serve();
  const gate = Promise.withResolvers();

  await until(() => state.watchers.length === 1, "the watcher");
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.inspectionGate = gate.promise;
  await change(state, await asset());
  state.passes[0].resolve();
  await until(() => state.passes.length === 2, "the pass for the asset event");
  gate.resolve();
  state.passes[1].resolve();
  await until(() => state.servers.length === 1, "the dev server");
  await settle();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 2);

  await run.stop();
});

test("an asset event during a later pass runs one pass after it", async () => {
  const { run, scenario: state } = await started();
  const gate = Promise.withResolvers();

  await change(state);
  await until(() => state.passes.length === 2, "the edit's pass");
  state.inspectionGate = gate.promise;
  await change(state, await asset());
  state.passes[1].resolve();
  await settle();
  gate.resolve();
  await settle();
  mock.timers.tick(settleDelay);
  await until(() => state.passes.length === 3, "the pass for the asset event");
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3);

  await run.stop();
});

test("an asset event runs a pass when one starts while serve inspects it", async () => {
  const { run, scenario: state } = await started();
  const gate = Promise.withResolvers();

  state.inspectionGate = gate.promise;
  await touch(state, await asset());
  assert.equal(state.inspections, 1);
  state.inspectionGate = undefined;
  await change(state);
  await until(() => state.passes.length === 2, "the edit's pass");
  gate.resolve();
  await settle();
  mock.timers.tick(settleDelay);
  await settle();
  state.passes[1].resolve();
  await until(() => state.passes.length === 3, "the pass for the asset event");
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3);

  await run.stop();
});

// A pass that failed while the event was inspected leaves no success to skip on, even though the
// last pass had succeeded when the event arrived.
test("an asset event runs a pass when one fails while serve inspects it", async () => {
  const { run, scenario: state } = await started();
  const gate = Promise.withResolvers();

  state.inspectionGate = gate.promise;
  await touch(state, await asset());
  assert.equal(state.inspections, 1);
  state.inspectionGate = undefined;
  await change(state);
  await until(() => state.passes.length === 2, "the edit's pass");
  state.passes[1].reject(new Error("Route diagnostics"));
  await settle();
  gate.resolve();
  await settle();
  mock.timers.tick(settleDelay);
  await until(() => state.passes.length === 3, "the asset's pass after the failure");
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3);

  await run.stop();
});

test("after a failed pass, asset events run passes until one succeeds", async () => {
  const { run, scenario: state } = await started();
  const path = await asset("icon.svg");

  await change(state);
  await until(() => state.passes.length === 2, "the edit's pass");
  state.passes[1].reject(new Error("Route diagnostics"));
  await settle();

  await change(state, path);
  await until(() => state.passes.length === 3, "the asset's pass after the failure");
  state.passes[2].reject(new Error("Route diagnostics"));
  await settle();

  await rm(path);
  await change(state, path, "unlink");
  await until(() => state.passes.length === 4, "the removal's pass after the failure");
  state.passes[3].resolve();
  await settle();

  await writeFile(path, "<svg/>\n");
  await change(state, path, "add");
  await settle();
  assert.equal(state.passes.length, 4, "A success makes asset events inert again");

  await run.stop();
});

// Filesystem definitions on disk with the bytes a pass reports writing, by path.
async function definitions(name, files) {
  const directory = await scratchDirectory(name);
  const written = new Map();

  for (const [file, bytes] of Object.entries(files)) {
    const path = resolve(directory, file);

    await mkdir(resolve(path, ".."), { recursive: true });
    await writeFile(path, bytes);
    written.set(path, bytes);
  }

  return written;
}

const declaration = (path) =>
  `import { defineRoute } from "@loozo/angular-router";\n\nexport default defineRoute(${JSON.stringify(path)}, {});\n`;

test("an add or change event for a filesystem definition the last pass wrote, still holding its bytes, runs no pass", async () => {
  const initial = await definitions("echo", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await change(state, path, "add");
  await change(state, path, "change");
  await settle();
  assert.equal(state.passes.length, 1, "A pass's own writes are not edits");

  await run.stop();
});

// chokidar drops a second change event for a file within 50 ms of the first, so the edit after
// the write reaches serve as no event of its own.
test("a filesystem definition edited after its echo, before the burst settles, runs a pass", async () => {
  const initial = await definitions("echo-then-edit", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await touch(state, path);
  await writeFile(path, declaration("edited"));
  mock.timers.tick(settleDelay);
  await until(() => state.passes.length === 2, "the pass for the edit");
  state.passes[1].resolve();
  await settle();
  assert.equal(state.passes.length, 2);

  await run.stop();
});

test("an echo in a burst with a source edit runs one pass", async () => {
  const initial = await definitions("echo-with-edit", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await touch(state);
  await touch(state, path);
  mock.timers.tick(settleDelay);
  await until(() => state.passes.length === 2, "the edit's pass");
  state.passes[1].resolve();
  await settle();
  assert.equal(state.passes.length, 2);

  await run.stop();
});

test("an echo in a burst with a config input's change runs one pass", async (t) => {
  const {
    scenario: state,
    path,
    advance,
    elapsed,
  } = await servedWithInputsInTheScanDirectory(t, "echo-with-config");
  const route = path("src/routes/new/route.ts");
  const pollInterval = 500;

  // A later pass writes the definition.
  await mkdir(path("src/routes/new"), { recursive: true });
  await writeFile(route, declaration("new"));
  await touch(state, path("src/routes/new/page.ts"));
  advance(settleDelay);
  await until(() => state.passes.length === 2, "the pass that writes the definition");
  state.passes[1].publish(new Map([[route, declaration("new")]]));
  await settle();

  // The next check sees the base change, then the definition's echo arrives in its delay.
  await writeFile(path("src/routes/base.json"), `${JSON.stringify({ compilerOptions: {} })}\n`);
  advance(pollInterval - (elapsed() % pollInterval));
  await settle();
  await touch(state, route);
  advance(settleDelay);
  await until(() => state.passes.length === 3, "the config change's pass");
  state.passes[2].resolve();
  await settle();
  assert.equal(state.passes.length, 3);
});

test("an echo in a burst with an inert asset event runs no pass", async () => {
  const initial = await definitions("echo-with-asset", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await touch(state, await asset());
  await touch(state, path);
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1, "Neither event needs a pass");

  await run.stop();
});

test("a burst echoing two definitions runs a pass when one of them changed", async () => {
  const initial = await definitions("two-echoes", {
    "a/route.ts": declaration("a"),
    "b/route.ts": declaration("b"),
  });
  const [first, second] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await touch(state, first);
  await touch(state, second);
  await writeFile(second, declaration("edited"));
  mock.timers.tick(settleDelay);
  await until(() => state.passes.length === 2, "the pass for the changed one");
  state.passes[1].resolve();
  await settle();
  assert.equal(state.passes.length, 2);

  await run.stop();
});

for (const outcome of ["writes nothing", "fails"]) {
  test(`after a later pass that ${outcome}, an earlier pass's write runs a pass`, async () => {
    const initial = await definitions(`echo-after-${outcome}`, {
      "new/route.ts": declaration("new"),
    });
    const [path] = initial.keys();
    const { run, scenario: state } = await started({ initial });

    await change(state);
    await until(() => state.passes.length === 2, "the edit's pass");

    if (outcome === "fails") {
      state.passes[1].reject(new Error("Route diagnostics"));
    } else {
      state.passes[1].resolve();
    }

    await settle();
    await change(state, path);
    await until(() => state.passes.length === 3, "the pass for the earlier write");
    state.passes[2].resolve();
    await settle();

    await run.stop();
  });
}

test("a written definition that was deleted, or replaced by a link, a directory or bytes that decode alike, runs a pass", async () => {
  const replacement = 'export default defineRoute("�", {});\n';
  const initial = await definitions("echo-replaced", {
    "deleted/route.ts": declaration("deleted"),
    "linked/route.ts": declaration("linked"),
    "directory/route.ts": declaration("directory"),
    "bytes/route.ts": replacement,
  });
  const [deleted, linked, directory, bytes] = initial.keys();
  const { run, scenario: state } = await started({ initial });
  const outside = resolve(await scratchDirectory("echo-replaced-target"), "route.ts");
  const replace = {
    async [deleted]() {
      await rm(deleted);
    },
    async [linked]() {
      await writeFile(outside, declaration("linked"));
      await rm(linked);
      await symlink(outside, linked);
    },
    async [directory]() {
      await rm(directory);
      await mkdir(directory);
    },
    // U+FFFD's UTF-8 bytes become one invalid byte, which decodes to the same text.
    async [bytes]() {
      const encoded = Buffer.from(replacement, "utf8");
      const at = encoded.indexOf(Buffer.from("�", "utf8"));

      await writeFile(
        bytes,
        Buffer.concat([encoded.subarray(0, at), Buffer.from([0xff]), encoded.subarray(at + 3)]),
      );
    },
  };
  let passes = 1;

  for (const path of initial.keys()) {
    await replace[path]();
    await change(state, path);
    passes++;
    await until(() => state.passes.length === passes, `the pass for ${path}`);
    // Every pass empties the record; the next one restores it.
    state.passes[passes - 1].publish(initial);
    await settle();
  }

  await run.stop();
});

for (const [call, code] of [
  ["lstat", "EACCES"],
  ["read", "ENOENT"],
]) {
  test(`an echo whose ${call} fails with ${code} when the burst settles runs a pass, and serving continues`, async () => {
    const initial = await definitions(`echo-${call}-fault`, { "new/route.ts": declaration("new") });
    const [path] = initial.keys();
    const { run, scenario: state } = await started({ initial });

    state.syncFaults.set(path, { [call]: code });
    await change(state, path);
    await until(() => state.passes.length === 2, "the pass after the failed check");
    state.syncFaults.clear();
    state.passes[1].resolve();
    await settle();
    assert.deepEqual(errors(state), []);

    await change(state);
    await until(() => state.passes.length === 3, "a later edit's pass");
    state.passes[2].resolve();
    await settle();

    await run.stop();
  });
}

test("a burst settling when the initial generation starts doesn't make that pass's echo run one", async () => {
  const initial = await definitions("echo-initial", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await serve();

  await until(() => state.watchers.length === 1, "the watcher");
  await touch(state);
  watcherOf(state).emit("ready");
  await until(() => state.passes.length === 1, "the initial generation");
  state.passes[0].publish(initial);
  await until(() => state.servers.length === 1, "the dev server");
  await change(state, path, "add");
  await settle();
  assert.equal(state.passes.length, 1);

  await run.stop();
});

test("stopping cancels an echo that's still settling", async () => {
  const initial = await definitions("echo-stop", { "new/route.ts": declaration("new") });
  const [path] = initial.keys();
  const { run, scenario: state } = await started({ initial });

  await touch(state, path);
  await writeFile(path, declaration("edited"));
  await run.stop();
  mock.timers.tick(settleDelay);
  await settle();
  assert.equal(state.passes.length, 1);
});
