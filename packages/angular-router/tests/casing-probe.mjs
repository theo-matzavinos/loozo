// TEMPORARY casing diagnostics (strip before sign-off). Does chokidar, configured as serve
// configures it, report a case-only directory rename on this host? Each trial uses a fresh tree
// and watcher: "created" makes the directory after the watcher is ready (the router proof),
// "present" has it before (Launch's proof), "control" renames it to another name. Writes one JSON
// file with every trial's events; exits 1 when a trial saw no event under the new name.
import chokidar from "chokidar";
import { mkdtemp, mkdir, readdir, rename, rm, writeFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const output = resolve(process.argv[2] ?? "casing-probe.json");
const repeats = Number(process.argv[3] ?? 3);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const trials = [];

await mkdir(dirname(output), { recursive: true });

async function files(directory, name) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "page.ts"), `export default "${name}";\n`);
  await writeFile(join(directory, "route.ts"), `defineRoute("${name}");\n`);
  await writeFile(join(directory, "route.generated.ts"), `// generated ${name}\n`);
}

async function trial(kind, delay, upper) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "casing-")));
  const routes = join(root, "routes");
  const [from, to] =
    kind === "control" ? ["items", "other"] : upper ? ["Items", "items"] : ["items", "Items"];

  for (const name of ["home", "teams", "changed"]) {
    await files(join(routes, name), name);
  }

  await writeFile(join(routes, "children.generated.ts"), "// v0\n");

  if (kind !== "created") {
    await files(join(routes, from), from);
  }

  const watcher = chokidar.watch([routes], { ignoreInitial: true, followSymlinks: false });
  const events = [];
  const at = () => Date.now();

  watcher.on("all", (event, path) => events.push([at(), "all", event, path.slice(root.length)]));
  watcher.on("raw", (event, path, details) =>
    events.push([at(), "raw", event, path, details?.watchedPath?.slice(root.length)]),
  );
  watcher.on("error", (error) => events.push([at(), "error", String(error)]));
  await new Promise((done) => watcher.once("ready", done));

  if (kind === "created") {
    await files(join(routes, from), from);
    await wait(400);
  }

  // A pass's writes before the move: the route's own files, then the parent's children table.
  await writeFile(join(routes, from, "route.ts"), `defineRoute("${from}"); // pass\n`);
  await writeFile(join(routes, "children.generated.ts"), `// v1 ${from}\n`);
  await wait(delay);

  const watchedBefore = watcher.getWatched();
  const renameAt = at();
  const attempts = [];

  for (let tries = 0; ; tries++) {
    try {
      await rename(join(routes, from), join(routes, to));
      attempts.push([at() - renameAt, "ok"]);
      break;
    } catch (error) {
      attempts.push([at() - renameAt, error?.code ?? String(error)]);

      if (tries > 50) {
        break;
      }

      await wait(200);
    }
  }

  const listing = await readdir(routes);

  await wait(3000);

  const watchedAfter = watcher.getWatched();

  await watcher.close();

  const relative = events.map(([time, ...rest]) => [time - renameAt, ...rest]);
  const after = relative.filter(([time]) => time >= 0);
  const seen = (name) =>
    after.some(([, type, , path]) => type === "all" && path.split(/[\\/]/).includes(name));
  const result = {
    kind,
    delay,
    from,
    to,
    attempts,
    listing,
    sawNew: seen(to),
    sawOld: seen(from),
    renamed: attempts.at(-1)?.[1] === "ok" && listing.includes(to),
    events: relative,
    watchedBefore,
    watchedAfter,
  };

  trials.push(result);
  await writeFile(output, JSON.stringify({ trials }, null, 2));
  await rm(root, { recursive: true, force: true }).catch(() => undefined);

  return result;
}

for (let repeat = 0; repeat < repeats; repeat++) {
  for (const kind of ["created", "present", "control"]) {
    for (const delay of [0, 50, 200, 600, 1100]) {
      const result = await trial(kind, delay, repeat % 2 === 0);

      console.log(
        `${kind} delay=${delay} ${result.from}->${result.to} attempts=${JSON.stringify(result.attempts)} renamed=${result.renamed} sawNew=${result.sawNew} sawOld=${result.sawOld} events=${result.events.length}`,
      );
    }
  }
}

const missed = trials.filter((result) => result.renamed && !result.sawNew);

await writeFile(output, JSON.stringify({ missed: missed.length, trials }, null, 2));
console.log(`missed ${missed.length} of ${trials.length}`);
process.exitCode = missed.length > 0 ? 1 : 0;
