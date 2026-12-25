import { access, cp, mkdir, mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, sep } from "node:path";

if (process.argv.length !== 4) {
  throw new Error("Usage: node prepare.mjs <checkout> <router example>");
}

const checkout = await realpath(process.argv[2]);
const source = await realpath(process.argv[3]);
const examples = join(checkout, "examples/angular-router");
if (source !== examples && !source.startsWith(examples + sep)) {
  throw new Error("Choose an example in this checkout's examples/angular-router directory");
}

const pkg = join(checkout, "packages/angular-router");
const metadata = JSON.parse(await readFile(join(pkg, "package.json"), "utf8"));
await access(join(source, "angular.json"));
await access(join(pkg, metadata.exports["."].default));
await access(join(pkg, metadata.exports["./_generation"].node));
await access(join(pkg, "node_modules/@angular/cli/bin/ng.js"));

const cache = join(homedir(), ".cache");
await mkdir(cache, { recursive: true });
const scratch = await mkdtemp(join(cache, "router-consumer-"));
const app = join(scratch, "app");
const skip = new Set([".angular", ".scratch", "dist", "node_modules", "out-tsc"]);
try {
  await mkdir(join(scratch, "tmp"));
  await cp(source, app, { recursive: true, filter: (path) => !skip.has(basename(path)) });
  const dependencies = new Set([
    ...Object.keys(metadata.dependencies),
    ...Object.keys(metadata.devDependencies),
    metadata.name,
  ]);
  for (const name of dependencies) {
    let target = join(pkg, "node_modules", name);
    if (name === metadata.name) {
      target = pkg;
    }

    const link = join(app, "node_modules", name);
    await mkdir(dirname(link), { recursive: true });
    await symlink(target, link, "dir");
  }
} catch (error) {
  await rm(scratch, { recursive: true, force: true });
  throw error;
}

console.log(scratch);
