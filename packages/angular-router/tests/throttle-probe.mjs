// TEMPORARY casing diagnostics (strip before sign-off). Does chokidar lose a directory rename when
// the parent's rescan, started by a write just before the rename, takes longer than its 1 s
// readdir throttle? The libuv threadpool is kept busy with slow pbkdf2 jobs so every fs call
// queues behind them, as a saturated pool of polling stats would. Each trial: fresh tree and
// watcher, a write into the parent, a short delay, then the rename. The watcher stays open until an
// event under the new name arrives or OBSERVE_MS passes; a miss is a trial with none by then. Each
// trial records phase timestamps and the event loop's worst lag, and with LOOZO_SERVE_TRACE=1 on a
// patched chokidar 5 (chokidar-trace-patch.mjs), a miss prints chokidar's internal records.
import { pbkdf2 } from "node:crypto";
import { mkdtemp, mkdir, readdir, rename, rm, writeFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// CHOKIDAR_MODULE points at another chokidar build to compare, such as Angular's 6.0.0.
const chokidar = (
  await import(process.env.CHOKIDAR_MODULE ? pathToFileURL(resolve(process.env.CHOKIDAR_MODULE)).href : "chokidar")
).default;

const [, , loadArg = "0", trialsArg = "10", newNameArg = "items", delayArg = "20"] = process.argv;
const load = Number(loadArg);
const trialCount = Number(trialsArg);
const observeMs = Number(process.env.OBSERVE_MS ?? 30_000);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const trace = () => (globalThis.__loozoServeTrace ??= []);
let stopLoad = false;

function job() {
  if (stopLoad) {
    return;
  }

  pbkdf2("x", "y", 60_000, 32, "sha256", () => job());
}

for (let index = 0; index < load; index++) {
  job();
}

// The event loop's worst lag in each trial: whether timers, not only fs calls, ran late.
let lagMax = 0;
let lagLast = Date.now();
const lagTimer = setInterval(() => {
  const now = Date.now();

  lagMax = Math.max(lagMax, now - lagLast - 100);
  lagLast = now;
}, 100);

let missed = 0;
// Misses a native rename notification naming the new spelling still reached.
let rawCovered = 0;
// Misses after which an edit inside the renamed directory still produced an event.
let followOnSeen = 0;

for (let trial = 0; trial < trialCount; trial++) {
  const phases = { start: Date.now() };
  const mark = (name) => (phases[name] = Date.now());

  lagMax = 0;
  trace().length = 0;

  const root = await realpath(await mkdtemp(join(tmpdir(), "throttle-")));
  const routes = join(root, "routes");

  for (const name of ["home", "teams", "changed", "Items", "a", "b", "c", "d", "e", "f"]) {
    await mkdir(join(routes, name), { recursive: true });
    await writeFile(join(routes, name, "page.ts"), `export default "${name}";\n`);
  }

  mark("setup");

  const watcher = chokidar.watch([routes], { ignoreInitial: true, followSymlinks: false });
  const events = [];
  let sawNew;
  const sawNewPromise = new Promise((done) => (sawNew = done));

  watcher.on("all", (event, path) => {
    const relative = path.slice(root.length);

    events.push([Date.now(), event, relative]);

    if (phases.renamed && relative.split(/[\\/]/).includes(newNameArg)) {
      sawNew();
    }
  });
  // The native notifications chokidar received, whatever it emitted: whether a fallback on them
  // would see the rename when `all` stays silent.
  const raws = [];

  watcher.on("raw", (event, name, details) =>
    raws.push([Date.now(), event, String(name), String(details?.watchedPath ?? "").slice(root.length)]),
  );
  await new Promise((done) => watcher.once("ready", done));
  mark("ready");
  await wait(300);

  // A pass's write into the parent starts its rescan; the rename follows shortly after.
  await writeFile(join(routes, "children.generated.ts"), `// ${trial}\n`);
  mark("written");
  await wait(delayArg === "mix" ? [100, 200, 300, 400, 500, 600][trial % 6] : Number(delayArg));
  await rename(join(routes, "Items"), join(routes, newNameArg));
  mark("renamed");

  const saw = await Promise.race([sawNewPromise.then(() => true), wait(observeMs).then(() => false)]);

  mark("observed");

  // After a miss: does chokidar still report an edit inside the renamed directory, under either
  // spelling, with its registration possibly stale? A fallback that only schedules a pass needs it.
  let followOn = "n/a";

  if (!saw) {
    const before = events.length;

    await writeFile(join(routes, newNameArg, "page.ts"), `export default "edited ${trial}";\n`);

    const deadline = Date.now() + 15_000;

    followOn = "none";

    while (Date.now() < deadline) {
      const hit = events.slice(before).find(([, , path]) => /page\.ts$/.test(path));

      if (hit) {
        followOn = `${hit[1]} ${hit[2]} +${hit[0] - phases.observed}`;
        break;
      }

      await wait(100);
    }

    if (followOn !== "none" && followOn !== "n/a") {
      followOnSeen++;
    }
  }

  const closed = await Promise.race([watcher.close().then(() => true), wait(30_000).then(() => false)]);

  mark("closed");

  const listing = await readdir(routes);

  await rm(root, { recursive: true, force: true });
  mark("cleaned");

  if (!saw) {
    missed++;
  }

  const rawNew = raws.some(
    ([time, event, name]) => time >= phases.renamed && event === "rename" && name.split(/[\\/]/).includes(newNameArg),
  );

  if (!saw && rawNew) {
    rawCovered++;
  }

  const relativeTo = phases.renamed;
  const phaseLine = Object.entries(phases)
    .map(([name, time]) => `${name}=${time - relativeTo}`)
    .join(" ");

  console.log(
    `trial ${trial} load=${load} saw=${saw} rawNew=${rawNew} followOn=[${followOn}] closed=${closed} lagMax=${lagMax} listing-has-new=${listing.includes(newNameArg)} phases[${phaseLine}] events=${JSON.stringify(events.map(([time, event, path]) => [time - relativeTo, event, path]))}`,
  );

  if (!saw) {
    console.log(
      `trial ${trial} raw ${JSON.stringify(raws.map(([time, ...rest]) => [time - relativeTo, ...rest]))}`,
    );
  }

  if (!saw && trace().length > 0) {
    const window = trace().filter(([time]) => time >= phases.written - 1000 && time <= phases.observed);

    console.log(
      `trial ${trial} chokidar-trace ${JSON.stringify(window.map(([time, ...rest]) => [time - relativeTo, ...rest.map((part) => (typeof part === "string" ? part.replace(root, "") : part))]))}`,
    );
  }
}

stopLoad = true;
clearInterval(lagTimer);
console.log(
  `missed ${missed} of ${trialCount} (load ${load}, observe ${observeMs} ms); raw rename reached ${rawCovered} of the misses; a follow-on edit was seen after ${followOnSeen}`,
);
process.exit(missed > 0 ? 1 : 0);
