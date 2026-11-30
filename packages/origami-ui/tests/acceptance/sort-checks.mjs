import assert from "node:assert/strict";

// SH1 in Node: Sort's package-private cycle, through its framework-free source, which no entry
// point exports: section 43's cycle table, the effective sort and the effective `start`.
// Resolved from this file, so the check runs from the package or from the repository root.
const math = await import(new URL("../../sort/src/sort-math.ts", import.meta.url).href);

/** A descriptor as text: `name ascending`, or `null`. */
function show(sort) {
  if (sort === null) {
    return "null";
  }

  return `${sort.column} ${sort.direction}`;
}

/** Text back to a descriptor. */
function parse(text) {
  if (text === "null") {
    return null;
  }

  const [column, direction] = text.split(" ");

  return { column, direction };
}

// Section 41's cycle table: current, column, start, clearable ("either" runs both), next.
const table = [
  ["null", "name", "ascending", "either", "name ascending"],
  ["submitted descending", "name", "ascending", "either", "name ascending"],
  ["name ascending", "name", "ascending", false, "name descending"],
  ["name descending", "name", "ascending", false, "name ascending"],
  ["name ascending", "name", "ascending", true, "name descending"],
  ["name descending", "name", "ascending", true, "null"],
  ["null", "name", "descending", "either", "name descending"],
  ["name ascending", "name", "descending", true, "null"],
];
let checked = 0;

for (const [current, column, start, clearable, next] of table) {
  let modes = [clearable];

  if (clearable === "either") {
    modes = [false, true];
  }

  for (const mode of modes) {
    const label = `${current}, press ${column}, start ${start}, clearable ${mode}`;

    assert.equal(show(math.nextSort(parse(current), column, start, mode)), next, label);
    checked++;
  }
}

// The rest of the cycle with start descending: the rule, not only the table's rows.
assert.equal(
  show(math.nextSort(parse("name descending"), "name", "descending", false)),
  "name ascending",
);
assert.equal(
  show(math.nextSort(parse("name ascending"), "name", "descending", false)),
  "name descending",
);
assert.equal(
  show(math.nextSort(parse("name descending"), "name", "descending", true)),
  "name ascending",
);
assert.equal(
  show(math.nextSort(parse("submitted ascending"), "name", "descending", true)),
  "name descending",
);

// Every activation writes: across both starts, both clear modes and every current value of two
// columns, the next sort never equals the current one.
const currents = [null];

for (const column of ["name", "submitted"]) {
  for (const direction of ["ascending", "descending"]) {
    currents.push({ column, direction });
  }
}

for (const current of currents) {
  for (const start of ["ascending", "descending"]) {
    for (const clearable of [false, true]) {
      for (const column of ["name", "submitted"]) {
        const next = math.nextSort(current, column, start, clearable);

        assert.notEqual(show(next), show(current), `${show(current)} → ${column} writes`);
        checked++;
      }
    }
  }
}

// The effective sort: a descriptor as is, anything else null.
const valid = { column: "name", direction: "descending" };

assert.equal(math.effectiveSort(valid), valid, "a descriptor is returned as is");
assert.deepEqual(math.effectiveSort({ column: "", direction: "ascending" }), {
  column: "",
  direction: "ascending",
});

for (const value of [
  null,
  undefined,
  "name",
  42,
  { column: "name", direction: "asc" },
  { column: "name", direction: "desc" },
  { column: "name" },
  { direction: "ascending" },
  { column: 1, direction: "ascending" },
  { column: null, direction: "descending" },
]) {
  assert.equal(math.effectiveSort(value), null, `${JSON.stringify(value)} is no sort`);
}

// The effective start: descending only when exactly that.
assert.equal(math.effectiveStart("descending"), "descending");

for (const value of ["ascending", "desc", "Descending", undefined, null, 1]) {
  assert.equal(math.effectiveStart(value), "ascending", `${String(value)} starts ascending`);
}

console.log(`Sort math checks passed (${checked} cycle steps).`);
