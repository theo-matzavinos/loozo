import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// RT1 in Node: the roving focus's targets, which no entry point exports, through their
// framework-free source. Rating sets `wrap: false`, so arrows stop at both ends; every other
// widget omits it and keeps wrapping. Home and End and disabled skipping don't depend on it.
const { targetOf } = await import(pathToFileURL(resolve("collection/src/roving-targets.ts")).href);

/** A roving member: a name and its disabled state and focusability. */
function member(name, { disabled = false, focusable = false } = {}) {
  return { name, disabled: () => disabled, focusable: () => focusable, label: null };
}

// Five steps, the fourth natively disabled.
{
  const one = member("1");
  const two = member("2");
  const three = member("3");
  const four = member("4", { disabled: true });
  const five = member("5");
  const steps = [one, two, three, four, five];

  assert.equal(targetOf(steps, five, "next", false), null, "No wrap: nothing past the last");
  assert.equal(targetOf(steps, one, "previous", false), null, "No wrap: nothing before the first");
  assert.equal(targetOf(steps, two, "next", false), three);
  assert.equal(targetOf(steps, three, "next", false), five, "No wrap still skips disabled steps");
  assert.equal(targetOf(steps, five, "previous", false), three);
  assert.equal(targetOf(steps, three, "next"), five, "Omitted wrap is the default");
  assert.equal(targetOf(steps, five, "next"), one, "The default wraps past the last");
  assert.equal(targetOf(steps, one, "previous", true), five, "Wrap past the first");
  assert.equal(targetOf(steps, five, "first", false), one, "Home ignores wrap");
  assert.equal(targetOf(steps, one, "last", false), five, "End ignores wrap");
}

// A disabled last step: no wrap ends at the last reachable one.
{
  const one = member("1");
  const two = member("2");
  const three = member("3", { disabled: true });

  assert.equal(targetOf([one, two, three], two, "next", false), null);
  assert.equal(targetOf([one, two, three], two, "next"), one, "Wrapping skips it to the first");
}

// A single step: no wrap moves nowhere; the default wraps onto itself.
{
  const only = member("only");

  assert.equal(targetOf([only], only, "next", false), null);
  assert.equal(targetOf([only], only, "previous", false), null);
  assert.equal(targetOf([only], only, "next"), only);
}

// The root writes a navigation's `String(value)` back as `Number`: finite values round-trip,
// -0 becomes 0, equal under `===`, and the non-finite values come back as themselves.
for (const value of [0.5, 1, 2.5, 5, 10, -1, 1e21, 0.1 + 0.2]) {
  assert.equal(Number(String(value)), value, String(value));
}

assert.equal(Object.is(Number(String(-0)), 0), true);
assert.equal(Number(String(Number.POSITIVE_INFINITY)), Number.POSITIVE_INFINITY);
assert.equal(Number.isNaN(Number(String(Number.NaN))), true);

console.log("Rating roving and value checks passed.");
