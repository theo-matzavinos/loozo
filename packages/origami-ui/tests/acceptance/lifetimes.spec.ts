import { test, expect } from "./contract-test.js";
import { fixture } from "./observation.js";
import type { Page } from "playwright/test";

type JournalEntry = Record<string, unknown>;

async function journal(page: Page, testId: string): Promise<JournalEntry[]> {
  const text = await page.getByTestId(testId).textContent();
  const value: unknown = JSON.parse(text ?? "");

  if (!Array.isArray(value)) {
    throw new Error(`${testId} must hold a JSON array`);
  }

  const entries: JournalEntry[] = [];

  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`${testId} entries must be objects`);
    }

    entries.push({ ...entry });
  }

  return entries;
}

function only(entries: JournalEntry[], match: JournalEntry): JournalEntry {
  const found: JournalEntry[] = [];

  for (const entry of entries) {
    let matches = true;

    for (const [key, value] of Object.entries(match)) {
      if (entry[key] !== value) {
        matches = false;
      }
    }

    if (matches) {
      found.push(entry);
    }
  }

  expect(found, `exactly one journal entry matching ${JSON.stringify(match)}`).toHaveLength(1);

  return found[0] ?? {};
}

function count(entries: JournalEntry[], match: JournalEntry): number {
  let total = 0;

  for (const entry of entries) {
    let matches = true;

    for (const [key, value] of Object.entries(match)) {
      if (entry[key] !== value) {
        matches = false;
      }
    }

    if (matches) {
      total += 1;
    }
  }

  return total;
}

async function latePointerReady(page: Page): Promise<void> {
  await expect(page.getByTestId("late-pointer-ready")).toHaveText("true");
  await expect
    .poll(() =>
      page
        .getByTestId("late-pointer-content")
        .evaluate(
          (node) => node.matches(":popover-open") && getComputedStyle(node).opacity !== "0",
        ),
    )
    .toBe(true);
}

/** The document-capture down/up of one genuine primary gesture. */
function pointerPair(entries: JournalEntry[]): void {
  const downs: JournalEntry[] = [];
  const ups: JournalEntry[] = [];

  for (const entry of entries) {
    if (entry["stage"] === "document" && entry["type"] === "pointerdown") {
      downs.push(entry);
    }

    if (entry["stage"] === "document" && entry["type"] === "pointerup") {
      ups.push(entry);
    }
  }

  expect(downs).toHaveLength(1);
  expect(ups).toHaveLength(1);
  expect(downs[0]?.["id"]).toBe(ups[0]?.["id"]);

  for (const event of [...downs, ...ups]) {
    expect(event).toMatchObject({ trusted: true, primary: true, button: 0 });
  }
}

test("V6 V8: a later window-bubble dismissal veto during a trusted outside pointerup emits and writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "popover", info);
  await page.getByTestId("late-pointer-enable").click();
  await page.getByTestId("late-pointer-mount-veto-up").click();
  await latePointerReady(page);
  await expect(page.getByTestId("late-pointer-outputs")).toHaveText("[]");

  const start = (await journal(page, "late-pointer-journal")).length;
  const outside = await page.getByTestId("late-pointer-outside").boundingBox();

  if (!outside) {
    throw new Error("Missing the outside control");
  }

  await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect
    .poll(async () =>
      count((await journal(page, "late-pointer-journal")).slice(start), {
        stage: "after-task",
        type: "pointerup",
        target: "late-pointer-outside",
      }),
    )
    .toBe(1);

  const entries = (await journal(page, "late-pointer-journal")).slice(start);

  await info.attach("late-pointer-journal", {
    body: JSON.stringify(entries, null, 2),
    contentType: "application/json",
  });
  pointerPair(entries);

  expect(
    only(entries, { stage: "after-task", type: "pointerup", target: "late-pointer-outside" }),
  ).toMatchObject({ phase: 0 });
  await expect(page.getByTestId("late-pointer-intent")).toHaveText("true");
  await expect(page.getByTestId("late-pointer-outputs")).toHaveText("[]");
  await expect
    .poll(() =>
      page.getByTestId("late-pointer-content").evaluate((node) => node.matches(":popover-open")),
    )
    .toBe(true);
});

test("C5 N12: parts whose view is destroyed before they register leave no registration", async ({
  page,
}, info) => {
  await fixture(page, "core", info);
  await page.getByTestId("unregistered-mount").click();

  // Each view cleared itself during initialization; no part from it is in the document.
  await expect(page.getByTestId("unregistered-radio-gone")).toHaveCount(0);
  await expect(page.getByTestId("unregistered-tab-gone")).toHaveCount(0);
  await expect(page.getByTestId("unregistered-collapsible-trigger-gone")).toHaveCount(0);
  await expect(page.locator("#unregistered-gone-popover-content")).toHaveCount(0);
  await expect(page.locator("#unregistered-gone-tooltip-content")).toHaveCount(0);
  await expect(page.getByTestId("unregistered-tooltip-trigger-gone")).toHaveCount(0);
  await expect(page.getByTestId("unregistered-collection-items")).toHaveText("");
  await expect(page.getByTestId("unregistered-tooltip-trigger")).not.toHaveAttribute(
    "aria-describedby",
  );

  await page.getByTestId("unregistered-remount").click();

  // A replacement under each surviving root is the only registration it sees.
  await expect(page.getByTestId("unregistered-collection-items")).toHaveText("kept");
  await expect(page.getByTestId("unregistered-radio-kept")).toHaveAttribute("tabindex", "0");
  await expect(page.getByTestId("unregistered-tab-kept")).toHaveAttribute("tabindex", "0");
  await expect(page.getByTestId("unregistered-tab-panel")).toHaveAttribute(
    "aria-labelledby",
    "unregistered-kept-tab",
  );
  await expect(page.getByTestId("unregistered-collapsible-panel")).toHaveAttribute(
    "aria-labelledby",
    "unregistered-kept-collapsible-trigger",
  );
  await expect(page.getByTestId("unregistered-collapsible-trigger-kept")).toHaveAttribute(
    "aria-controls",
    "unregistered-collapsible-panel",
  );
  await expect(page.getByTestId("unregistered-popover-trigger")).toHaveAttribute(
    "aria-controls",
    "unregistered-kept-popover-content",
  );
  // A replacement Tooltip Content and Trigger register without a duplicate-role error.
  await expect(page.getByTestId("unregistered-tooltip-trigger")).toHaveAttribute(
    "aria-describedby",
    "unregistered-kept-tooltip-content",
  );
  await expect(page.getByTestId("unregistered-tooltip-trigger-kept")).toHaveAttribute(
    "aria-describedby",
    "unregistered-tooltip-content",
  );
});
