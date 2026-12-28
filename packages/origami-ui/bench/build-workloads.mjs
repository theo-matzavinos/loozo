// The build bench's workloads: which entries exist, which companions a workload imports, and the
// check that holds every workload to them. See bench/README.md, "Workloads".
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

// A companion is another entry the entry's README makes part of its working anatomy. Each needs a
// reason.
export const companions = {
  // date-picker/README.md: "Inside the popup you author an ordinary ogCalendar"; the picker binds it.
  "date-picker": ["calendar"],
  // menubar/README.md: "Each top-level item is an ordinary ogMenu whose Trigger is ogMenubarTrigger".
  menubar: ["menu"],
};

// Workloads `all` renders besides one per entry.
const variants = ["combobox-multiple"];

const origami = "@loozo/origami-ui/";

// The package's code entry points, in exports order: every key but "." (an empty public API) and
// "./package.json".
export function entries(manifest) {
  const names = [];

  for (const key of Object.keys(manifest.exports)) {
    if (key !== "." && key !== "./package.json") {
      names.push(key.slice("./".length));
    }
  }

  return names;
}

// A workload imports its entry and declared companions, Angular, and nothing else: another entry or
// a local file would add bytes that aren't the entry's, and a companion left out would drop them.
// `baseline` imports only Angular: every entry's added bytes are measured against it.
// `all` renders every file in the directory, so a file that is none of these would change it.
export async function checkWorkloads(directory, names) {
  const files = (await readdir(directory)).filter((file) => file.endsWith(".ts"));
  const known = ["baseline", ...names, ...variants].map((name) => `${name}.ts`);

  assert.deepEqual(new Set(files), new Set(known), "bench/workloads files");

  for (const entry of ["baseline", ...names]) {
    const source = await readFile(join(directory, `${entry}.ts`), "utf8");
    const imported = new Set();

    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (!fileName.startsWith("@angular/")) {
        imported.add(fileName);
      }
    }

    const expected = new Set();

    if (entry !== "baseline") {
      for (const name of [entry, ...(companions[entry] ?? [])]) {
        expected.add(origami + name);
      }
    }

    assert.deepEqual(imported, expected, `workloads/${entry}.ts imports`);
  }
}
