import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// TR1 in Node: the Tree reuses the roving focus unchanged (ADR 0017). An item under a collapsed
// branch registers as disabled and not focusable, so the core's own rules, which no entry point
// exports, skip it for arrows, Home and End, typeahead and the tab stop; a visible focusable
// disabled item stays reachable. Checked through the framework-free sources, with members built
// the way a Tree item registers them: this proves the shared core's rules for that registration,
// not the Tree's own wiring (an item's real registration), which the browser cases (TR2, TR4,
// TR10) cover.
const { targetOf, searchable, reachable } = await import(
  pathToFileURL(resolve("collection/src/roving-targets.ts")).href
);
const { ɵmatchTypeahead } = await import(
  pathToFileURL(resolve("collection/src/typeahead.ts")).href
);

/**
 * A roving member as a Tree item registers it: `disabled` is effectively disabled or hidden,
 * `focusable` is visible and focusable while disabled, and every item has a typeahead text.
 */
function item(name, { visible = true, disabled = false, focusableWhenDisabled = false } = {}) {
  return {
    name,
    disabled: () => disabled || !visible,
    focusable: () => visible && focusableWhenDisabled,
    label: () => name,
  };
}

// Projects (expanded): Report, Drafts (collapsed): Zebra notes, Queued; Notes. Zebra desk.
{
  const projects = item("Projects");
  const report = item("Report");
  const drafts = item("Drafts");
  const zebraNotes = item("Zebra notes", { visible: false });
  const queued = item("Queued", { visible: false, focusableWhenDisabled: true });
  const notes = item("Notes");
  const zebraDesk = item("Zebra desk");
  const ordered = [projects, report, drafts, zebraNotes, queued, notes, zebraDesk];

  assert.equal(targetOf(ordered, drafts, "next", false), notes, "Down skips hidden children");
  assert.equal(targetOf(ordered, notes, "previous", false), drafts, "Up skips them too");
  assert.equal(targetOf(ordered, zebraDesk, "next", false), null, "No wrap past the last");
  assert.equal(targetOf(ordered, projects, "previous", false), null, "No wrap before the first");
  assert.equal(targetOf(ordered, report, "last", false), zebraDesk);
  assert.equal(reachable(queued), false, "A hidden focusable disabled item can't take focus");

  const candidates = searchable(ordered);

  assert.deepEqual(
    candidates.map((member) => member.name),
    ["Projects", "Report", "Drafts", "Notes", "Zebra desk"],
    "Typeahead searches visible items only",
  );
  assert.equal(
    ɵmatchTypeahead(candidates, report, "z", (member) => member.label()),
    zebraDesk,
    "z reaches the visible Zebra desk past the hidden Zebra notes",
  );
  assert.equal(
    ɵmatchTypeahead(candidates, report, "q", (member) => member.label()),
    null,
    "A hidden match is no match",
  );
}

// A disabled branch disables its subtree; a visible child focusable while disabled stays reachable.
{
  const locked = item("Locked", { disabled: true });
  const lockedA = item("Locked A", { disabled: true, focusableWhenDisabled: true });
  const lockedB = item("Locked B", { disabled: true });
  const closed = item("Closed");
  const ordered = [locked, lockedA, lockedB, closed];

  assert.equal(targetOf(ordered, closed, "previous", false), lockedA);
  assert.equal(targetOf(ordered, lockedA, "previous", false), null);
  assert.equal(targetOf(ordered, lockedA, "next", false), closed, "Locked B is skipped");
  assert.equal(targetOf(ordered, null, "first", false), lockedA);
}

console.log("Tree roving, visibility and typeahead checks passed.");
