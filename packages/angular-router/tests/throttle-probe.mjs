// TEMPORARY casing diagnostics (strip before sign-off). Does chokidar lose a directory rename when
// the parent's rescan, started by a write just before the rename, takes longer than its 1 s
// readdir throttle? The libuv threadpool is kept busy with slow pbkdf2 jobs so every fs call
// queues behind them, as a saturated pool of polling stats would. Each trial: fresh tree and
// watcher, a write into the parent, a short delay, then the rename; a miss is a trial with no
// event under the new name within 6 s.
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
// Queued pbkdf2 jobs kept outstanding; each takes roughly `cost` ms of one pool thread.
const load = Number(loadArg);
const trialCount = Number(trialsArg);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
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

let missed = 0;

for (let trial = 0; trial < trialCount; trial++) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "throttle-")));
  const routes = join(root, "routes");

  for (const name of ["home", "teams", "changed", "Items", "a", "b", "c", "d", "e", "f"]) {
    await mkdir(join(routes, name), { recursive: true });
    await writeFile(join(routes, name, "page.ts"), `export default "${name}";\n`);
  }

  const watcher = chokidar.watch([routes], { ignoreInitial: true, followSymlinks: false });
  const events = [];

  watcher.on("all", (event, path) => events.push([Date.now(), event, path.slice(root.length)]));
  await new Promise((done) => watcher.once("ready", done));
  await wait(300);

  // A pass's write into the parent starts its rescan; the rename follows shortly after.
  await writeFile(join(routes, "children.generated.ts"), `// ${trial}\n`);
  await wait(delayArg === "mix" ? [100, 200, 300, 400, 500, 600][trial % 6] : Number(delayArg));

  const renamedAt = Date.now();

  await rename(join(routes, "Items"), join(routes, newNameArg));
  await wait(6000);

  const closedAt = Date.now();
  const closed = await Promise.race([watcher.close().then(() => true), wait(10_000).then(() => false)]);

  if (!closed || Date.now() - closedAt > 1000) {
    console.log(`trial ${trial} close took ${Date.now() - closedAt} ms (settled: ${closed})`);
  }

  const saw = events.some(
    ([time, , path]) => time >= renamedAt && path.split(/[\\/]/).includes(newNameArg),
  );
  const listing = await readdir(routes);

  if (!saw) {
    missed++;
  }

  console.log(
    `trial ${trial} load=${load} saw=${saw} listing-has-new=${listing.includes(newNameArg)} events=${JSON.stringify(events.map(([time, event, path]) => [time - renamedAt, event, path]))}`,
  );
  await rm(root, { recursive: true, force: true });
}

stopLoad = true;
console.log(`missed ${missed} of ${trialCount} (load ${load})`);
process.exit(missed > 0 ? 1 : 0);
