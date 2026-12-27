// Fails when the Origami version fold's ng-add installs isn't on npm, or doesn't declare every
// @loozo/origami-ui/<subpath> fold's components import. Publish runs it before a fold release.
import { readFileSync, readdirSync } from "node:fs";

const foldRoot = new URL("../", import.meta.url);
const schematic = readFileSync(new URL("schematics/ng-add/index.ts", foldRoot), "utf8");
// The shape scripts/bump-version.mjs writes on an Origami release.
const pinMatch = /"@loozo\/origami-ui": "(\d+\.\d+\.\d+)"/.exec(schematic);

if (pinMatch === null) {
  throw new Error("fold-ui: can't find the @loozo/origami-ui pin in schematics/ng-add/index.ts");
}

const pin = pinMatch[1];
// Each quoted subpath, in any import form, mapped to a file that has it.
const needed = new Map();
const components = new URL("components/", foldRoot);

for (const file of readdirSync(components, { recursive: true })) {
  if (!file.endsWith(".ts")) {
    continue;
  }

  const source = readFileSync(new URL(file, components), "utf8");

  for (const [, subpath] of source.matchAll(/["'`]@loozo\/origami-ui\/([^"'`]+)["'`]/g)) {
    needed.set(`./${subpath}`, `components/${file}`);
  }
}

const response = await fetch(`https://registry.npmjs.org/@loozo%2forigami-ui/${pin}`);

if (response.status === 404) {
  console.error(
    `fold-ui cannot publish: @loozo/origami-ui@${pin} isn't on npm. If its Origami release run pushed the tag but failed to publish, rerun that run's publish job; then start a new Fold Publish run.`,
  );
  process.exit(1);
}

if (!response.ok) {
  throw new Error(`fold-ui: the npm registry answered HTTP ${response.status}. Retry the run.`);
}

const manifest = await response.json();
const exports = manifest.exports ?? {};
const missing = [];

for (const [subpath, file] of needed) {
  if (!Object.hasOwn(exports, subpath)) {
    missing.push(`  ${subpath}  (imported in ${file})`);
  }
}

if (missing.length > 0) {
  console.error(
    `fold-ui cannot publish: @loozo/origami-ui@${pin} doesn't export ${missing.length} of the ${needed.size} subpaths fold imports:\n${missing.join("\n")}\nRelease Origami with these entry points first. Its bump rewrites this pin; then start a new Fold Publish run from the updated main.`,
  );
  process.exit(1);
}

console.log(`@loozo/origami-ui@${pin} exports all ${needed.size} subpaths fold imports.`);
