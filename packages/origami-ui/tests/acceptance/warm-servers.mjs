import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Runs after the web servers are up and before any test. A cold Angular dev server can render a
// deferred route empty when parallel workers request it concurrently for the first time, so request
// every fixture route of every server once, one at a time.
export default async function warm(config) {
  const paths = [];

  for (const file of ["routes.ts", "shared-routes.ts"]) {
    const routes = await readFile(`.scratch/consumer/src/${file}`, "utf8");
    const found = [...routes.matchAll(/path: "([\w-]+)"/g)];

    assert.ok(found.length > 0, `No fixture routes found in the staged consumer's ${file}`);
    paths.push(...found.map((match) => match[1]));
  }

  const origins = new Set();

  for (const project of config.projects) {
    origins.add(project.use.baseURL);
  }

  for (const origin of origins) {
    for (const path of paths) {
      const response = await fetch(`${origin}/${path}`);

      assert.equal(response.status, 200, `Warming ${origin}/${path}`);
      await response.text();
    }
  }
}
