import type { Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import {
  assertReferences,
  attachFile,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

// Rating (section 47, RT). RT1's Node half is ssr-checks.mjs and rating-checks.mjs; its package,
// type and documentation half is the P/D gates.

type Attributes = Record<string, string | null>;

type Flag = "starsDisabled" | "rtl" | "locked" | "frozen" | "foreignDisabled" | "foreignEmpty";

type Seeded = "stars" | "halves" | "strings" | "outer" | "inner";

interface Step {
  readonly key: string;
  readonly value: number;
}

/** The fixture as `window.ratingFixture` exposes it; only the members the cases call. */
interface RatingFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  readonly values: Record<Seeded, () => number | null>;
  readonly reviewForm: { stars(): { value: { set(value: number | null): void } } };
  readonly aliasForm: { stars(): { value: { set(value: number | null): void } } };
  readonly disabled: { set(value: boolean): void };
  seed(section: Seeded, value: number | null): void;
  setSteps(steps: readonly Step[]): void;
  blinkReplaced(): void;
}

interface RatingWindow {
  readonly ratingFixture: RatingFixture;
}

const names = [
  "role",
  "type",
  "tabindex",
  "aria-checked",
  "data-checked",
  "data-filled",
  "disabled",
  "aria-disabled",
  "data-disabled",
  "data-previewing",
  "aria-label",
  "aria-labelledby",
  "aria-describedby",
  "aria-invalid",
  "aria-required",
  "aria-readonly",
];

/** Every attribute a Rating part binds or must not bind, null when absent. */
async function attributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function flag(page: Page, name: Flag, value: boolean): Promise<void> {
  await page.evaluate(
    ([name, value]) => {
      (window as unknown as RatingWindow).ratingFixture.flags[name].set(value);
    },
    [name, value] as const,
  );
  await frames(page);
}

/** An external write, rendered before it returns. */
async function seed(page: Page, section: Seeded, value: number | null): Promise<void> {
  await page.evaluate(
    ([section, value]) => {
      (window as unknown as RatingWindow).ratingFixture.seed(section, value);
    },
    [section, value] as const,
  );
  // The model input takes a parent write at the next render.
  await frames(page);
}

async function setSteps(page: Page, steps: readonly Step[]): Promise<void> {
  await page.evaluate((steps) => {
    (window as unknown as RatingWindow).ratingFixture.setSteps(steps);
  }, steps);
  await frames(page);
}

function wholeSteps(): Step[] {
  const steps: Step[] = [];

  for (let value = 1; value <= 5; value += 1) {
    steps.push({ key: String(value), value });
  }

  return steps;
}

async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** The section's value as the fixture prints it (`none` for null) and its user writes. */
async function expectValue(
  page: Page,
  section: string,
  value: string,
  writes?: number,
): Promise<void> {
  await expect(out(page, `${section}-value`)).toHaveText(value);

  if (writes !== undefined) {
    await expect(out(page, `${section}-writes`)).toHaveText(String(writes));
  }
}

interface Row {
  /** The test IDs of the checked items. */
  readonly checked: readonly string[];
  /** The test IDs of the filled items. */
  readonly filled: readonly string[];
  /** The test IDs of the items with `tabindex="0"`. */
  readonly stops: readonly string[];
}

/** Which of the root's radios are checked, filled and tab stops, in DOM order. */
async function row(root: Locator): Promise<Row> {
  return root.evaluate((element) => {
    const checked: string[] = [];
    const filled: string[] = [];
    const stops: string[] = [];

    for (const radio of element.querySelectorAll('[role="radio"]')) {
      const id = radio.getAttribute("data-testid") ?? "";

      if (radio.getAttribute("aria-checked") === "true") {
        checked.push(id);

        if (!radio.hasAttribute("data-checked")) {
          checked.push(`${id} without data-checked`);
        }
      } else if (radio.hasAttribute("data-checked")) {
        checked.push(`${id} with only data-checked`);
      }

      if (radio.hasAttribute("data-filled")) {
        filled.push(id);
      }

      if (radio.getAttribute("tabindex") === "0") {
        stops.push(id);
      }
    }

    return { checked, filled, stops };
  });
}

async function expectRow(root: Locator, expected: Row): Promise<void> {
  await expect.poll(() => row(root)).toEqual(expected);
}

function ids(prefix: string, keys: readonly (number | string)[]): string[] {
  const result: string[] = [];

  for (const key of keys) {
    result.push(`${prefix}-${key}`);
  }

  return result;
}

async function expectFocused(locator: Locator): Promise<void> {
  await expect
    .poll(() => locator.evaluate((element) => element === document.activeElement))
    .toBe(true);
}

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  await locator.scrollIntoViewIfNeeded();

  const box = await locator.boundingBox();

  expect(box).not.toBeNull();

  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

/** Moves the mouse to the gap after `locator`, inside its row. */
async function gapAfter(page: Page, locator: Locator): Promise<void> {
  const box = await locator.boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) + 4,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
}

/** Records, at the window, whether each later keydown's default was prevented. */
async function recordPrevented(page: Page): Promise<void> {
  await page.evaluate(() => {
    const prevented: boolean[] = [];

    (window as unknown as { prevented: boolean[] }).prevented = prevented;
    window.addEventListener("keydown", (event) => {
      prevented.push(event.defaultPrevented);
    });
  });
}

async function prevented(page: Page): Promise<boolean[]> {
  return page.evaluate(() => (window as unknown as { prevented: boolean[] }).prevented.splice(0));
}

/**
 * Where an action before hydration waits: `main`, while the main bundle is held, once Angular's
 * early event contract listens for body clicks (eager replays it once the application is stable;
 * incremental hands it to the fixture's interaction-triggered block, which replays it as
 * `EventPhase.REPLAY`); or `block`, under incremental hydration only, once the shell runs, with
 * the fixture's deferred chunk held, so the dormant block's own queue replays it (`Event.NONE`).
 * Eager hydration has no block, so there `block` holds the main bundle as `main` does.
 */
type Hold = "main" | "block";

const holds: readonly Hold[] = ["main", "block"];

function holding(hold: Hold): string {
  if (hold === "main") {
    return "holding the main bundle";
  }

  return "in its dormant hydrate block (eager: holding the main bundle)";
}

/**
 * Opens the rating route and acts before it hydrates, at `hold`. `server` runs against the
 * server-rendered HTML before the action and again before release.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  hold: Hold,
  act: () => Promise<void>,
  server: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/rating", info);
  let releaseChunk = () => {};

  try {
    await server();

    if (!incremental || hold === "main") {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await act();
      await server();
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

      return;
    }

    const gate = new Promise<void>((resolve) => {
      releaseChunk = resolve;
    });
    let held = false;

    await page.route(
      (url) => /\.m?js$/.test(url.pathname),
      async (route) => {
        const response = await route.fetch();
        const source = await response.text();

        if (source.includes("Attach rating behavior")) {
          held = true;
          await gate;
        }

        await route.fulfill({ response });
      },
    );
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    await act();
    await expect.poll(() => held).toBe(true);
    await server();
    releaseChunk();
  } finally {
    release();
    releaseChunk();
  }
}

/** Waits until Angular replayed the queued events: it drops `jsaction` from the item after that. */
async function replayed(page: Page, item: Locator): Promise<void> {
  await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
    "data-client-rendered",
    "true",
  );
  await expect(item).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
}

const serverParts = [
  "stars",
  ...ids("stars", [1, 2, 3, 4, 5]),
  "halves",
  ...ids("halves", [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]),
  "review",
  ...ids("review", [1, 2, 3, 4, 5]),
  "outer",
  "inner",
  "locked",
  ...ids("locked", [1, 2, 3, 4, 5]),
];

interface AttachTrace {
  /** Every attribute record on the stars, with the value read when its batch was delivered. */
  readonly records: { id: string | null; name: string; old: string | null; value: string | null }[];
  /** The stars' `tabindex="0"` steps when each observer batch was delivered. */
  readonly batches: string[][];
  /** The stars' `tabindex="0"` steps at every animation frame from before attach. */
  readonly frames: string[][];
  stop: boolean;
}

test("RT1 server HTML carries the radio group, every radio's checked, filled and disabled attributes, one tab stop and the Field ARIA; eager and incremental hydration keep the nodes and the settled attributes, the repeated stars keep one stop at every observer batch and frame of the attach; an early State read of the bound root is null", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  let labelId: string | null = null;
  let descriptionId: string | null = null;
  let early: string | null = null;

  await fixture(page, "rating", info, async () => {
    for (const id of serverParts) {
      server[id] = await attributes(out(page, id));
    }

    labelId = await out(page, "review-label").getAttribute("id");
    descriptionId = await out(page, "review-description").getAttribute("id");
    early = await out(page, "review-early-preview").textContent();
    // Every attribute record on the repeated stars while they attach, the stops at each observer
    // batch, which runs at the first microtask checkpoint after the attaching task's mutations,
    // and the stops at every frame until the case reads them.
    await out(page, "stars").evaluate((root) => {
      const trace: AttachTrace = { records: [], batches: [], frames: [], stop: false };

      function stops(): string[] {
        const found: string[] = [];

        for (const step of root.querySelectorAll('[role="radio"][tabindex="0"]')) {
          found.push(step.getAttribute("data-testid") ?? "");
        }

        return found;
      }

      function sample(): void {
        if (trace.stop) {
          return;
        }

        trace.frames.push(stops());
        requestAnimationFrame(sample);
      }

      (window as unknown as { ratingTrace: AttachTrace }).ratingTrace = trace;
      requestAnimationFrame(sample);
      new MutationObserver((records) => {
        trace.batches.push(stops());

        for (const record of records) {
          const target = record.target as Element;
          const name = record.attributeName ?? "";

          trace.records.push({
            id: target.getAttribute("data-testid"),
            name,
            old: record.oldValue,
            value: target.getAttribute(name),
          });
        }
      }).observe(root, {
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: [
          "tabindex",
          "aria-checked",
          "data-checked",
          "data-filled",
          "disabled",
          "aria-disabled",
          "data-disabled",
        ],
      });
    });
  });

  expect(early).toBe("none");
  expect(labelId).toMatch(/\S/);
  expect(descriptionId).toMatch(/\S/);
  expect(server["stars"]).toEqual({
    ...Object.fromEntries(names.map((name) => [name, null])),
    role: "radiogroup",
    "aria-label": "Stars",
    "aria-describedby": "stars-note",
    "aria-required": "false",
  });

  for (const value of [1, 2, 3, 4, 5]) {
    const isChecked = value === 2;
    const isFilled = value <= 2;

    expect(server[`stars-${value}`], String(value)).toEqual({
      ...Object.fromEntries(names.map((name) => [name, null])),
      role: "radio",
      type: "button",
      tabindex: isChecked ? "0" : "-1",
      "aria-checked": String(isChecked),
      "data-checked": isChecked ? "" : null,
      "data-filled": isFilled ? "" : null,
      "aria-label": `${value} stars`,
    });
  }

  for (const value of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]) {
    const item = server[`halves-${value}`];

    expect(item, String(value)).toMatchObject({
      role: "radio",
      tabindex: value === 2.5 ? "0" : "-1",
      "aria-checked": String(value === 2.5),
      "data-filled": value <= 2.5 ? "" : null,
    });
  }

  expect(server["review"]).toMatchObject({
    role: "radiogroup",
    "aria-labelledby": labelId,
    "aria-describedby": descriptionId,
    "aria-required": "true",
    "aria-invalid": null,
    "aria-readonly": null,
    "data-disabled": null,
  });
  expect(server["review-2"]).toMatchObject({ "aria-checked": "true", tabindex: "0" });
  expect(server["outer"]).toMatchObject({ role: "radiogroup", "data-previewing": null });
  expect(server["inner"]).toMatchObject({ role: "radiogroup" });
  expect(server["locked"]).toMatchObject({ role: "radiogroup", "data-disabled": null });

  // Disabled from the start: each disabled attribute on its own, and no stop.
  for (const value of [1, 2, 3, 4, 5]) {
    expect(server[`locked-${value}`], String(value)).toMatchObject({
      tabindex: "-1",
      disabled: "",
      "aria-disabled": "true",
      "data-disabled": "",
      "aria-checked": String(value === 2),
      "data-filled": value <= 2 ? "" : null,
    });
  }

  // `fixture` already proved the saved nodes were kept; their attributes are unchanged too.
  for (const id of serverParts) {
    expect(await attributes(out(page, id)), id).toEqual(server[id]);
  }

  // Attaching the repeated stars changes no settled attribute; a transient second stop, if any, is
  // gone by the first observer batch and never reaches a frame.
  await frames(page);

  const trace = await page.evaluate(() => {
    const recorded = (window as unknown as { ratingTrace: AttachTrace }).ratingTrace;

    recorded.stop = true;

    return recorded;
  });

  await attachFile(info, "rating-attach-trace", JSON.stringify(trace, null, 2), "application/json");

  for (const record of trace.records) {
    if (record.name !== "tabindex") {
      expect(record.value, `${record.id} ${record.name}`).toBe(record.old);
    }
  }

  expect(trace.batches.length, "the attach wrote the stars' attributes").toBeGreaterThan(0);
  expect(trace.frames.length).toBeGreaterThan(1);

  for (const [index, batch] of trace.batches.entries()) {
    expect(batch, `observer batch ${index}`).toEqual(["stars-2"]);
  }

  for (const [index, frame] of trace.frames.entries()) {
    expect(frame, `frame ${index}`).toEqual(["stars-2"]);
  }

  await expect(out(page, "review-early-preview")).toHaveText("none");
  await expect(out(page, "stars")).toHaveAccessibleName("Stars");
  await expect(out(page, "stars")).toHaveAccessibleDescription("Five is best.");
  await expect(out(page, "stars-2")).toHaveAccessibleName("2 stars");
  await expect(out(page, "review")).toHaveAccessibleName("How was your stay?");
  await expect(out(page, "review")).toHaveAccessibleDescription("Five is best.");
  await expectValue(page, "stars", "2", 0);
  await expectValue(page, "halves", "2.5", 0);
});

test("RT2 a click, Enter or Space checks an unchecked step once; on the checked step it writes nothing, or with clearable writes null and empties the row at once; a focused step wins over a hovered one", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const stars = out(page, "stars");

  await out(page, "stars-4").click();
  await expectValue(page, "stars", "4", 1);
  await expectFocused(out(page, "stars-4"));
  await expectRow(stars, {
    checked: ["stars-4"],
    filled: ids("stars", [1, 2, 3, 4]),
    stops: ["stars-4"],
  });
  // Not clearable: the checked step writes nothing by click, Enter or Space.
  await out(page, "stars-4").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await frames(page);
  await expectValue(page, "stars", "4", 1);
  await expect(out(page, "stars-history")).toHaveText("4");

  // Clearable, with a live hover on the checked step it already focused: no focus event ends the
  // preview, so the activation does, and the row empties at once.
  const halves = out(page, "halves");

  await out(page, "halves-2.5").focus();
  await out(page, "halves-2.5").hover();
  await expect(halves).toHaveAttribute("data-previewing", "");
  await page.mouse.down();
  await page.mouse.up();
  await expectValue(page, "halves", "none", 1);
  await expect(halves).not.toHaveAttribute("data-previewing");
  await expect(out(page, "halves-preview")).toHaveText("none");
  await expectRow(halves, { checked: [], filled: [], stops: ["halves-2.5"] });
  await page.keyboard.press("Enter");
  await expectValue(page, "halves", "2.5", 2);
  await page.keyboard.press("Enter");
  await expectValue(page, "halves", "none", 3);
  await page.keyboard.press("Space");
  await expectValue(page, "halves", "2.5", 4);
  await page.keyboard.press("Space");
  await expectValue(page, "halves", "none", 5);
  await expect(out(page, "halves-history")).toHaveText("none,2.5,none,2.5,none");

  // Enter and Space on the focused step while another is hovered write the focused one.
  await out(page, "stars-2").focus();
  await out(page, "stars-5").hover();
  await expect(out(page, "stars-preview")).toHaveText("5");
  await page.keyboard.press("Enter");
  await expectValue(page, "stars", "2", 2);
  await expect(out(page, "stars-preview")).toHaveText("none");
  await out(page, "stars-1").focus();
  await out(page, "stars-5").hover();
  await out(page, "stars-4").hover();
  await expect(out(page, "stars-preview")).toHaveText("4");
  await page.keyboard.press("Space");
  await expectValue(page, "stars", "1", 3);
  await expectRow(stars, { checked: ["stars-1"], filled: ["stars-1"], stops: ["stars-1"] });
});

test("RT3 arrows check the step they land on and stop at both ends, Left and Right swap in right-to-left text, Home and End never clear, modified keys are ignored and the tab stop is the focused, else checked, else first step", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);
  await recordPrevented(page);

  const stars = out(page, "stars");

  await out(page, "stars-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-2"));
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "stars", "3", 1);
  await page.keyboard.press("ArrowDown");
  await expectValue(page, "stars", "4", 2);
  await page.keyboard.press("End");
  await expectValue(page, "stars", "5", 3);
  await expectFocused(out(page, "stars-5"));
  // At the last step outward arrows prevent their default and do nothing else.
  await prevented(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await frames(page);
  expect(await prevented(page)).toEqual([true, true]);
  await expectFocused(out(page, "stars-5"));
  await expectValue(page, "stars", "5", 3);
  await page.keyboard.press("Home");
  await expectValue(page, "stars", "1", 4);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await frames(page);
  expect(await prevented(page)).toEqual([true, true, true]);
  await expectFocused(out(page, "stars-1"));
  await expectValue(page, "stars", "1", 4);
  await page.keyboard.press("ArrowDown");
  await expectValue(page, "stars", "2", 5);
  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-2"],
  });

  // Modified arrows are ignored.
  for (const key of [
    "Shift+ArrowRight",
    "Control+ArrowRight",
    "Alt+ArrowRight",
    "Meta+ArrowRight",
  ]) {
    await page.keyboard.press(key);
  }

  await frames(page);
  await expectValue(page, "stars", "2", 5);
  await expectFocused(out(page, "stars-2"));

  // The focused step holds the stop over the checked one.
  await seed(page, "stars", 4);
  await expectRow(stars, {
    checked: ["stars-4"],
    filled: ids("stars", [1, 2, 3, 4]),
    stops: ["stars-2"],
  });
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-after"));
  await expectRow(stars, {
    checked: ["stars-4"],
    filled: ids("stars", [1, 2, 3, 4]),
    stops: ["stars-4"],
  });

  // From no value: the first step holds the stop; Tab focuses it without checking it.
  await seed(page, "stars", null);
  await expectRow(stars, { checked: [], filled: [], stops: ["stars-1"] });
  await out(page, "stars-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-1"));
  await page.keyboard.press("ArrowLeft");
  await frames(page);
  await expectValue(page, "stars", "none", 5);
  await page.keyboard.press("Space");
  await expectValue(page, "stars", "1", 6);
  await seed(page, "stars", null);
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "stars", "2", 7);
  await expectFocused(out(page, "stars-2"));

  // Right-to-left: ArrowLeft moves to the next step and ArrowRight to the previous one.
  await flag(page, "rtl", true);
  await out(page, "halves-2.5").focus();
  await page.keyboard.press("ArrowLeft");
  await expectValue(page, "halves", "3", 1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "halves", "2", 3);
  await flag(page, "rtl", false);

  // Clearable: Home and End on a checked boundary write nothing.
  await seed(page, "halves", 5);
  await out(page, "halves-5").focus();
  await page.keyboard.press("End");
  await seed(page, "halves", 0.5);
  await out(page, "halves-0.5").focus();
  await page.keyboard.press("Home");
  await frames(page);
  await expect(out(page, "halves-history")).toHaveText("3,2.5,2");
  await expectValue(page, "halves", "0.5", 3);
  await expectFocused(out(page, "halves-0.5"));
});

for (const [value, label, checked, filled] of [
  [null, "null", [], []],
  [3, "an item's value", [3], [1, 2, 3]],
  [3.7, "an unmatched value", [], [1, 2, 3]],
  [0, "zero", [], []],
  [-1, "a negative value", [], []],
  [Number.NaN, "NaN", [], []],
  [Number.NEGATIVE_INFINITY, "-Infinity", [], []],
  [Number.POSITIVE_INFINITY, "Infinity", [], [1, 2, 3, 4, 5]],
] as const) {
  test(`RT4 an external ${label} checks and fills as written, never normalized, with no write`, async ({
    page,
  }, info) => {
    await fixture(page, "rating", info);
    await seed(page, "stars", value);

    let stop = "stars-1";

    if (checked.length > 0) {
      stop = `stars-${checked[0]}`;
    }

    await expectRow(out(page, "stars"), {
      checked: ids("stars", checked),
      filled: ids("stars", filled),
      stops: [stop],
    });
    await expect(out(page, "stars-value")).toHaveText(value === null ? "none" : String(value));
    await expect(out(page, "stars-writes")).toHaveText("0");
    expect(
      await page.evaluate(() => (window as unknown as RatingWindow).ratingFixture.values.stars()),
    ).toBe(value);
  });
}

test("RT4 authored string values convert to numbers, and a malformed one is NaN: it never checks or fills, and its click writes NaN", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const strings = out(page, "strings");

  await out(page, "strings-2").click();
  await expectValue(page, "strings", "2", 1);
  expect(
    await page.evaluate(() => (window as unknown as RatingWindow).ratingFixture.values.strings()),
  ).toBe(2);
  await expectRow(strings, {
    checked: ["strings-2"],
    filled: ["strings-1", "strings-2"],
    stops: ["strings-2"],
  });
  await out(page, "strings-three").click();
  await expectValue(page, "strings", "NaN", 2);
  await expectRow(strings, { checked: [], filled: [], stops: ["strings-three"] });
  // NaN checks nothing, so it prefers nothing either: Tab out and back lands on the first step.
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "outer-1"));
  await expectRow(strings, { checked: [], filled: [], stops: ["strings-1"] });
  await page.keyboard.press("Shift+Tab");
  await expectFocused(out(page, "strings-1"));
  await out(page, "strings-1").click();
  await expectValue(page, "strings", "1", 3);
});

test("RT5 a mouse hovering a step previews it without changing the value, the checked step or the tab stop; the preview keeps the last step in a gap and ends when the pointer leaves, on a key and on keyboard focus; touch never previews", async ({
  page,
  browserName,
}, info) => {
  await fixture(page, "rating", info);

  const stars = out(page, "stars");

  await out(page, "stars-4").hover();
  await expect(stars).toHaveAttribute("data-previewing", "");
  await expect(out(page, "stars-preview")).toHaveText("4");
  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2, 3, 4]),
    stops: ["stars-2"],
  });
  await expect(out(page, "stars-state")).toHaveText("2|false");
  // In the gap after a step the preview keeps it.
  await gapAfter(page, out(page, "stars-4"));
  await frames(page);
  await expect(out(page, "stars-preview")).toHaveText("4");
  await out(page, "stars-5").hover();
  await expect(out(page, "stars-preview")).toHaveText("5");
  await out(page, "stars-after").hover();
  await expect(stars).not.toHaveAttribute("data-previewing");
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-2"],
  });
  await expectValue(page, "stars", "2", 0);

  // A key with the pointer still on a step: the key's value wins and stays.
  await out(page, "stars-2").focus();
  await out(page, "stars-5").hover();
  await expect(out(page, "stars-preview")).toHaveText("5");
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "stars", "3", 1);
  await expect(out(page, "stars-preview")).toHaveText("none");
  await page.waitForTimeout(300);
  await expectRow(stars, {
    checked: ["stars-3"],
    filled: ids("stars", [1, 2, 3]),
    stops: ["stars-3"],
  });

  // A key that moves nothing, with the pointer on a step: the keydown alone ends the preview.
  await out(page, "stars-4").hover();
  await expect(out(page, "stars-preview")).toHaveText("4");
  await page.keyboard.press("Shift");
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expectFocused(out(page, "stars-3"));

  // Tab into the Rating while the pointer rests on a step.
  await out(page, "stars-after").hover();
  await out(page, "stars-4").hover();
  await expect(out(page, "stars-preview")).toHaveText("4");
  await out(page, "stars-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-3"));
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expect(stars).not.toHaveAttribute("data-previewing");

  // A click while hovering commits its own step and ends the preview.
  await out(page, "stars-5").hover();
  await out(page, "stars-4").hover();
  await page.mouse.down();
  await page.mouse.up();
  await expectValue(page, "stars", "4", 2);
  await expect(out(page, "stars-preview")).toHaveText("none");

  if (browserName === "chromium") {
    // A Chromium touch tap: a touch pointerenter previews nothing, with the finger down or after.
    const session = await page.context().newCDPSession(page);
    const point = await center(out(page, "stars-1"));

    await out(page, "stars-after").hover();
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: point.x, y: point.y }],
    });
    await frames(page);
    await expect(out(page, "stars-preview")).toHaveText("none");
    await expect(stars).not.toHaveAttribute("data-previewing");
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expectValue(page, "stars", "1", 3);
    await frames(page);
    await expect(out(page, "stars-preview")).toHaveText("none");
  }
});

test("RT6 the preview hides while disabled or readonly and shows again once editing returns with the pointer inside, follows its step's live value, ends when that step is destroyed, and a nested Rating's keys leave the outer preview", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const stars = out(page, "stars");

  await out(page, "stars-4").hover();
  await expect(out(page, "stars-preview")).toHaveText("4");
  await flag(page, "starsDisabled", true);
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expect(stars).not.toHaveAttribute("data-previewing");
  await expectRow(stars, { checked: ["stars-2"], filled: ids("stars", [1, 2]), stops: [] });
  await flag(page, "starsDisabled", false);
  await expect(out(page, "stars-preview")).toHaveText("4");
  await expect(stars).toHaveAttribute("data-previewing", "");

  // The form's readonly rule hides it the same way.
  await out(page, "review-4").hover();
  await expect(out(page, "review-preview")).toHaveText("4");
  await flag(page, "locked", true);
  await expect(out(page, "review-preview")).toHaveText("none");
  await expectRow(out(page, "review"), {
    checked: ["review-2"],
    filled: ids("review", [1, 2]),
    stops: ["review-2"],
  });
  await flag(page, "locked", false);
  await expect(out(page, "review-preview")).toHaveText("4");
  // A step entered while readonly is recorded too: unlocking with the pointer still on it shows it.
  await flag(page, "locked", true);
  await out(page, "review-outside").hover();
  await out(page, "review-5").hover();
  await expect(out(page, "review-preview")).toHaveText("none");
  await flag(page, "locked", false);
  await expect(out(page, "review-preview")).toHaveText("5");

  // A replacement disabled signal set true, then false in one task leaves the preview shown.
  const replaced = out(page, "replaced");

  await out(page, "replaced-3").hover();
  await expect(replaced).toHaveAttribute("data-previewing", "");
  await page.evaluate(() => {
    (window as unknown as RatingWindow).ratingFixture.blinkReplaced();
  });
  await frames(page);
  await expect(replaced).toHaveAttribute("data-previewing", "");
  await expectRow(replaced, {
    checked: ["replaced-2"],
    filled: ids("replaced", [1, 2, 3]),
    stops: ["replaced-2"],
  });

  // Rebinding the hovered step's value: the preview follows it.
  await out(page, "stars-4").hover();
  await expect(out(page, "stars-preview")).toHaveText("4");
  await setSteps(page, [
    { key: "1", value: 1 },
    { key: "2", value: 2 },
    { key: "3", value: 3 },
    { key: "4", value: 4.5 },
    { key: "5", value: 5 },
  ]);
  await expect(out(page, "stars-preview")).toHaveText("4.5");
  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2, 3, 4]),
    stops: ["stars-2"],
  });

  // Removing the hovered last step, the pointer still inside the wider root: the preview ends.
  await setSteps(page, wholeSteps());
  await out(page, "stars-5").hover();
  await expect(out(page, "stars-preview")).toHaveText("5");
  await setSteps(page, wholeSteps().slice(0, 4));
  await expect(out(page, "stars-5")).toHaveCount(0);
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expect(stars).not.toHaveAttribute("data-previewing");
  await expect.poll(() => stars.evaluate((root) => root.matches(":hover"))).toBe(true);

  // An inner Rating's arrow while the outer previews: the outer preview stays.
  await out(page, "outer-3").hover();
  await expect(out(page, "outer-preview")).toHaveText("3");
  await out(page, "inner-1").focus();
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "inner", "2");
  await expect(out(page, "outer-preview")).toHaveText("3");
  await expectValue(page, "outer", "1");
});

test("RT7 a disabled root natively disables every step, removes the tab stop, writes nothing and binds no data-disabled of its own", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);
  await flag(page, "starsDisabled", true);

  const stars = out(page, "stars");

  for (const value of [1, 2, 3, 4, 5]) {
    const item = out(page, `stars-${value}`);

    await expect(item).toBeDisabled();
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toHaveAttribute("data-disabled", "");
    await expect(item).toHaveAttribute("tabindex", "-1");
  }

  await expect(stars).not.toHaveAttribute("data-disabled");
  await expect(out(page, "stars-state")).toHaveText("2|true");
  await out(page, "stars-4").click({ force: true });
  await out(page, "stars-after").hover();
  await out(page, "stars-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-after"));
  // focus() finds no tab stop: focus stays on the button that called it.
  await out(page, "stars-focus").focus();
  await page.keyboard.press("Enter");
  await expectFocused(out(page, "stars-focus"));
  await expectValue(page, "stars", "2", 0);
  await flag(page, "starsDisabled", false);
  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-2"],
  });
  await out(page, "stars-focus").focus();
  await page.keyboard.press("Enter");
  await expectFocused(out(page, "stars-2"));
});

test("RT8 [formField] binds the value both ways with one valueChange per user write, required() is invalid after a clearable clear and shows on blur, readonly() moves focus but writes nothing, only leaving the root touches it, focusBoundControl() focuses the tab stop, reset() emits nothing and disabled() disables every step", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const review = out(page, "review");

  // The clearable clear: invalid, shown once the root is left.
  await out(page, "review-2").click();
  await expectValue(page, "review", "none", 1);
  await expect(out(page, "review-state")).toHaveText("false|true");
  await expect(out(page, "review-error")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "review", "3", 2);
  await expect(out(page, "review-state")).toHaveText("false|false");
  await out(page, "review-3").click();
  await expectValue(page, "review", "none", 3);
  await out(page, "review-outside").click();
  await expect(out(page, "review-state")).toHaveText("true|true");
  await expect(out(page, "review-error")).toBeVisible();
  await expect(review).toHaveAttribute("aria-invalid", "true");

  // An external write checks and emits nothing.
  await page.evaluate(() => {
    (window as unknown as RatingWindow).ratingFixture.reviewForm.stars().value.set(3);
  });
  await expectValue(page, "review", "3", 3);
  await expectRow(review, {
    checked: ["review-3"],
    filled: ids("review", [1, 2, 3]),
    stops: ["review-3"],
  });

  // Readonly: focus moves, nothing writes.
  await flag(page, "locked", true);
  await expect(review).toHaveAttribute("aria-readonly", "true");
  await out(page, "review-4").click();
  await expectFocused(out(page, "review-4"));
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "review-5"));
  await page.keyboard.press("Home");
  await expectFocused(out(page, "review-1"));
  await frames(page);
  await expectValue(page, "review", "3", 3);
  await flag(page, "locked", false);
  await expect(review).not.toHaveAttribute("aria-readonly");

  // focusBoundControl() focuses the tab stop; reset() writes without an output.
  await out(page, "review-outside").focus();
  await out(page, "review-focus").click();
  await expectFocused(out(page, "review-3"));
  await out(page, "review-reset").click();
  await expectValue(page, "review", "4", 3);
  await expect(out(page, "review-state")).toHaveText("false|false");

  // Moving between steps doesn't touch; leaving does.
  await out(page, "review-4").focus();
  await page.keyboard.press("ArrowLeft");
  await expectValue(page, "review", "3", 4);
  await expect(out(page, "review-state")).toHaveText("false|false");
  await page.keyboard.press("Tab");
  await expect(out(page, "review-state")).toHaveText("true|false");
  await expect(out(page, "stars-touches")).toHaveText("0");
  await out(page, "stars-2").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "stars-touches")).toHaveText("0");
  await out(page, "stars-after").focus();
  await expect(out(page, "stars-touches")).toHaveText("1");

  // disabled() disables every step.
  await flag(page, "frozen", true);

  for (const value of [1, 2, 3, 4, 5]) {
    await expect(out(page, `review-${value}`)).toBeDisabled();
  }

  await flag(page, "frozen", false);
  await expect(out(page, "review-1")).toBeEnabled();
  await expect(out(page, "review-history")).toHaveText("none,3,none,3");
});

test("RT9 inside a Field the Labels name the root, its Description then Error describe it and aria-invalid, aria-required and aria-readonly follow the field; outside a Field the root keeps its authored values", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const review = out(page, "review");
  const labelId = await out(page, "review-label").getAttribute("id");
  const descriptionId = await out(page, "review-description").getAttribute("id");

  await expect(review).toHaveAttribute("aria-labelledby", labelId ?? "");
  await expect(review).toHaveAttribute("aria-describedby", descriptionId ?? "");
  await expect(review).toHaveAttribute("aria-required", "true");
  await expect(review).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "review-label")).not.toHaveAttribute("for");
  await out(page, "review-2").click();
  await out(page, "review-outside").click();

  const errorId = await out(page, "review-error").getAttribute("id");

  expect(errorId).toMatch(/\S/);
  await expect(review).toHaveAttribute("aria-describedby", `${descriptionId} ${errorId}`);
  await expect(review).toHaveAttribute("aria-invalid", "true");
  await expect(review).toHaveAccessibleDescription("Five is best. Pick a rating.");
  await flag(page, "locked", true);
  await expect(review).toHaveAttribute("aria-readonly", "true");
  await flag(page, "locked", false);

  for (const value of [1, 2, 3, 4, 5]) {
    const item = out(page, `review-${value}`);

    await expect(item).not.toHaveAttribute("aria-invalid");
    await expect(item).not.toHaveAttribute("aria-describedby");
  }

  const stars = out(page, "stars");

  await expect(stars).toHaveAttribute("aria-describedby", "stars-note");
  await expect(stars).toHaveAttribute("aria-required", "false");
  await expect(stars).not.toHaveAttribute("aria-labelledby");
  await expect(stars).not.toHaveAttribute("aria-invalid");
});

test("RT10 a composer exposing the root's own model, disabled and touch is the control [formField] binds, with its own focus(); replacement root and step Options drive checking, filling, the tab stop, clearing and native disabled over their decoys", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const aliasing = out(page, "aliasing");

  await out(page, "aliasing-3").click();
  await expectValue(page, "aliasing", "3", 1);
  await page.evaluate(() => {
    (window as unknown as RatingWindow).ratingFixture.aliasForm.stars().value.set(2);
  });
  await expectValue(page, "aliasing", "2", 1);
  await expectRow(aliasing, {
    checked: ["aliasing-2"],
    filled: ids("aliasing", [1, 2]),
    stops: ["aliasing-3"],
  });
  await out(page, "aliasing-outside").focus();
  await expect(out(page, "aliasing-touched")).toHaveText("true");
  await out(page, "aliasing-focus").click();
  await expectFocused(out(page, "aliasing-2"));

  // Replaced: the factory's value 2, enabled and clearable, never the decoys 5, true and false;
  // each step's required `step`, never its decoy value 9.
  const replaced = out(page, "replaced");

  await expectRow(replaced, {
    checked: ["replaced-2"],
    filled: ids("replaced", [1, 2]),
    stops: ["replaced-2"],
  });
  await expect(out(page, "replaced-1")).toBeEnabled();
  await out(page, "replaced-3").click();
  await expectValue(page, "replaced", "3");
  await out(page, "replaced-3").click();
  await expectValue(page, "replaced", "none");
  await page.keyboard.press("ArrowLeft");
  await expectValue(page, "replaced", "2");
  await expect(out(page, "replaced-decoy-writes")).toHaveText("0");
  await page.evaluate(() => {
    (window as unknown as RatingWindow).ratingFixture.disabled.set(true);
  });

  for (const value of [1, 2, 3]) {
    await expect(out(page, `replaced-${value}`)).toBeDisabled();
  }

  await page.evaluate(() => {
    (window as unknown as RatingWindow).ratingFixture.disabled.set(false);
  });
  await expect(out(page, "replaced-2")).toHaveAttribute("tabindex", "0");
});

test("RT11 trusted clicks at a quarter and three quarters of each 48 px half-star hit its start and end halves in left-to-right and right-to-left text; every half is at least 24 px", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  let writes = 0;

  for (const rtl of [false, true]) {
    await flag(page, "rtl", rtl);
    await frames(page);

    for (let n = 1; n <= 5; n += 1) {
      const star = out(page, `halves-star-${n}`);

      await star.scrollIntoViewIfNeeded();

      const box = await star.boundingBox();

      expect(box).not.toBeNull();

      const left = box?.x ?? 0;
      const width = box?.width ?? 0;
      const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;

      expect(width).toBe(48);

      for (const [fraction, logical] of [
        [0.25, n - 0.5],
        [0.75, n],
      ] as const) {
        let expected: number = logical;

        if (rtl) {
          expected = n - 0.5;

          if (fraction === 0.25) {
            expected = n;
          }
        }

        await page.mouse.click(left + width * fraction, y);
        writes += 1;
        await expectValue(page, "halves", String(expected), writes);
      }
    }

    for (const value of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]) {
      const half = await out(page, `halves-${value}`).boundingBox();

      expect(half?.width ?? 0, String(value)).toBeGreaterThanOrEqual(24);
      expect(half?.height ?? 0, String(value)).toBeGreaterThanOrEqual(24);
    }
  }

  // 2.5 fills the start half of the third star: the left half in left-to-right text.
  await flag(page, "rtl", false);
  await out(page, "halves-2.5").click();
  await expectRow(out(page, "halves"), {
    checked: ["halves-2.5"],
    filled: ids("halves", [0.5, 1, 1.5, 2, 2.5]),
    stops: ["halves-2.5"],
  });

  const start = await out(page, "halves-2.5").boundingBox();
  const end = await out(page, "halves-3").boundingBox();

  expect(start?.x ?? 0).toBeLessThan(end?.x ?? 0);
  await flag(page, "rtl", true);
  await frames(page);

  const startRtl = await out(page, "halves-2.5").boundingBox();
  const endRtl = await out(page, "halves-3").boundingBox();

  expect(startRtl?.x ?? 0).toBeGreaterThan(endRtl?.x ?? 0);
});

for (const [name, act, section, value, history] of [
  [
    "a click on 3",
    async (page: Page) => {
      // A hover before hydration leaves no preview behind.
      await out(page, "stars-5").hover();
      await out(page, "stars-3").click();
    },
    "stars",
    "3",
    "3",
  ],
  [
    "clicks on 3 then 4",
    async (page: Page) => {
      await out(page, "stars-3").click();
      await out(page, "stars-4").click();
    },
    "stars",
    "4",
    "3,4",
  ],
  [
    "a clearable click on the checked 2.5",
    async (page: Page) => {
      await out(page, "halves-2.5").click();
    },
    "halves",
    "none",
    "none",
  ],
  [
    "a [formField] clearable click on the checked 2",
    async (page: Page) => {
      await out(page, "review-2").click();
    },
    "review",
    "none",
    "none",
  ],
] as const) {
  for (const hold of holds) {
    test(`RT12 ${name} before the rating route hydrates, ${holding(hold)}, is replayed once each, in order, on the server-rendered nodes`, async ({
      page,
    }, info) => {
      await beforeHydration(
        page,
        info,
        hold,
        () => act(page),
        async () => {
          await expect(out(page, `${section}-writes`)).toHaveText("0");
        },
      );

      await expectValue(page, section, value, history.split(",").length);
      await expect(out(page, `${section}-history`)).toHaveText(history);

      const target = {
        stars: `stars-${value}`,
        halves: "halves-2.5",
        review: "review-2",
      }[section];

      await expectFocused(out(page, target));
      await expect(out(page, target)).toHaveAttribute("tabindex", "0");
      await expect(out(page, `${section}-preview`)).toHaveText("none");
      await expect(out(page, section)).not.toHaveAttribute("data-previewing");

      if (section === "review") {
        await expect(out(page, "review-state")).toHaveText("false|true");
        await out(page, "review-outside").click();
        await expect(out(page, "review-error")).toBeVisible();
        await expectValue(page, "review", "none", 1);
      }

      await assertReferences(page, info);
      await stopRetentionObservation(page);
    });
  }
}

for (const hold of holds) {
  test(`RT18 a click queued before hydration on a step whose fieldset is then disabled, ${holding(hold)}, writes nothing once replayed`, async ({
    page,
  }, info) => {
    const fenced = out(page, "fenced");
    const atTwo: Row = {
      checked: ["fenced-2"],
      filled: ids("fenced", [1, 2]),
      stops: ["fenced-2"],
    };

    await beforeHydration(
      page,
      info,
      hold,
      async () => {
        // The checked step of a clearable Rating: a live click would clear it.
        await out(page, "fenced-2").click();
        await out(page, "fenced-set").evaluate((set) => {
          (set as HTMLFieldSetElement).disabled = true;
        });
      },
      async () => {
        await expect(out(page, "fenced-writes")).toHaveText("0");
      },
    );
    await replayed(page, out(page, "fenced-2"));
    await expect(out(page, "fenced-2")).toBeDisabled();
    await expect(out(page, "fenced-value")).toHaveText("2");
    await expect(out(page, "fenced-writes")).toHaveText("0");
    await expectRow(fenced, atTwo);

    await assertReferences(page, info);
    await stopRetentionObservation(page);
  });
}

for (const key of ["ArrowRight", "Home"]) {
  for (const hold of holds) {
    test(`RT13 ${key} pressed on a step before the rating route hydrates, ${holding(hold)}, is ignored when Angular replays it: no error, no focus move and no write`, async ({
      page,
    }, info) => {
      await beforeHydration(
        page,
        info,
        hold,
        async () => {
          await out(page, "stars-2").focus();
          await page.keyboard.press(key);
        },
        async () => {
          await expect(out(page, "stars-writes")).toHaveText("0");
        },
      );
      // Asserted before any later click: the runtime-error fixture fails on a replay error.
      await replayed(page, out(page, "stars-2"));
      await expectFocused(out(page, "stars-2"));
      await expectValue(page, "stars", "2", 0);
      await expectRow(out(page, "stars"), {
        checked: ["stars-2"],
        filled: ids("stars", [1, 2]),
        stops: ["stars-2"],
      });
      await assertReferences(page, info);
      await stopRetentionObservation(page);
    });
  }
}

test("RT14 steps split across a hydrate boundary show a transient second tab stop and checked radio while the block is dormant, and converge on the retained nodes once it hydrates", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const split = out(page, "split");
  const release = await bootstrapHeld(page, "/rating-split", info);

  try {
    if (incremental) {
      await expectRow(split, {
        checked: ["split-4"],
        filled: ids("split", [1, 2, 3, 4]),
        stops: ["split-4"],
      });
    } else {
      // Without incremental hydration the server renders the dormant steps' placeholder.
      await expect(out(page, "split-4")).toHaveCount(0);
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");

  if (!incremental) {
    await expectRow(split, {
      checked: ["split-4"],
      filled: ids("split", [1, 2, 3, 4]),
      stops: ["split-4"],
    });
    await out(page, "split-2").click();
    await expectValue(page, "split", "2", 1);

    return;
  }

  // Dormant 3–5 aren't registered: the hydrated steps take the stop, and the dormant 4 keeps its
  // server attributes.
  await expect(out(page, "split-block")).not.toHaveAttribute("data-client-rendered");
  await expectRow(split, {
    checked: ["split-4"],
    filled: ids("split", [1, 2, 3, 4]),
    stops: ["split-1", "split-4"],
  });
  await out(page, "split-2").click();
  await expectValue(page, "split", "2", 1);
  await expectRow(split, {
    checked: ["split-2", "split-4"],
    filled: ids("split", [1, 2, 3, 4]),
    stops: ["split-2", "split-4"],
  });

  await out(page, "split-hydrate").click();
  await expect(out(page, "split-block")).toHaveAttribute("data-client-rendered", "true");
  await expectRow(split, {
    checked: ["split-2"],
    filled: ids("split", [1, 2]),
    stops: ["split-2"],
  });
  await out(page, "split-2").focus();
  await page.keyboard.press("End");
  await expectValue(page, "split", "5", 2);
  await assertReferences(page, info);
  await stopRetentionObservation(page);
});

test("RT15 steps inside a nested Toolbar and RadioGroup still belong to their Rating: one tab stop, arrows move and check across them, and the root's focus() reaches the checked step", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const toolbar = out(page, "toolbar");

  await expectRow(toolbar, {
    checked: ["toolbar-1"],
    filled: ["toolbar-1"],
    stops: ["toolbar-1"],
  });
  await out(page, "toolbar-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "toolbar-1"));
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "toolbar", "2");
  await expectFocused(out(page, "toolbar-2"));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "toolbar", "4");
  await expectFocused(out(page, "toolbar-4"));
  await page.keyboard.press("End");
  await expectValue(page, "toolbar", "5");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "toolbar-5"));
  await page.keyboard.press("Home");
  await expectValue(page, "toolbar", "1");
  await expectRow(toolbar, {
    checked: ["toolbar-1"],
    filled: ["toolbar-1"],
    stops: ["toolbar-1"],
  });

  // A click checks a nested step, Tab leaves the Rating from it, and focus() comes back to it.
  await out(page, "toolbar-3").click();
  await expectValue(page, "toolbar", "3");
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "toolbar-after"));
  await expectRow(toolbar, {
    checked: ["toolbar-3"],
    filled: ids("toolbar", [1, 2, 3]),
    stops: ["toolbar-3"],
  });
  await out(page, "toolbar-focus").focus();
  await page.keyboard.press("Enter");
  await expectFocused(out(page, "toolbar-3"));
});

test("RT16 a focus on a step queued before hydration, without a click, doesn't make it the tab stop once the user has moved focus elsewhere before Angular replays it", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const stars = out(page, "stars");
  let url = "/rating?hold-stability";

  if (incremental) {
    url = "/rating";
  }

  const release = await bootstrapHeld(page, url, info);

  try {
    if (!incremental) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await out(page, "stars-4").focus();
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (!incremental) {
    // Hydrated with live listeners while a pending task holds the eager replay: focus moves on
    // live, then the queued focus on 4 replays once the application is stable.
    await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
      "data-client-rendered",
      "true",
    );
    await out(page, "stars-before").focus();
    await page.evaluate(() => {
      (window as unknown as { ratingReleaseStability: () => void }).ratingReleaseStability();
    });
    await expect(out(page, "stars-4")).not.toHaveAttribute("jsaction", /.*/);
    await frames(page);
    await expectFocused(out(page, "stars-before"));
  } else {
    // In the dormant block the focus and the blur are both queued; a click elsewhere in the block
    // hydrates it and replays them in order.
    await out(page, "stars-4").focus();
    await out(page, "stars-before").focus();
    await out(page, "attach-fixture").click();
    await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
      "data-client-rendered",
      "true",
    );
    await expect(out(page, "stars-4")).not.toHaveAttribute("jsaction", /.*/);
    await frames(page);
  }

  await expectRow(stars, {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-2"],
  });
  await out(page, "stars-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "stars-2"));
  await expectValue(page, "stars", "2", 0);
});

test("RT17 a hover alone before the rating route hydrates leaves no preview once it attaches, with the pointer still on the step", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/rating", info);

  try {
    if (!incremental) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);

      const point = await center(out(page, "stars-4"));

      await page.mouse.move(point.x, point.y, { steps: 4 });
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (incremental) {
    // The block stays dormant under a hover; a key on a button in it, not a step, hydrates it.
    const point = await center(out(page, "stars-4"));

    await page.mouse.move(point.x, point.y, { steps: 4 });
    await out(page, "stars-before").focus();
    await page.keyboard.press("Shift");
  }

  await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
    "data-client-rendered",
    "true",
  );
  await expect(out(page, "stars-4")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  expect(await out(page, "stars-4").evaluate((step) => step.matches(":hover"))).toBe(true);
  await expect(out(page, "stars-preview")).toHaveText("none");
  await expect(out(page, "stars")).not.toHaveAttribute("data-previewing");
  await expectRow(out(page, "stars"), {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-2"],
  });
});

test("RT15 a foreign Toolbar control inside a Rating joins its arrow sequence, and moves onto it never write: the value, check and fill stay", async ({
  page,
}, info) => {
  await fixture(page, "rating", info);

  const foreign = out(page, "foreign");
  const control = out(page, "foreign-control");
  const atThree: Row = {
    checked: ["foreign-3"],
    filled: ids("foreign", [1, 2, 3]),
    stops: ["foreign-3"],
  };

  await out(page, "foreign-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "foreign-2"));
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "foreign", "3", 1);
  await page.keyboard.press("ArrowRight");
  await expectFocused(control);
  await frames(page);
  await expectValue(page, "foreign", "3", 1);
  await expectRow(foreign, { ...atThree, stops: [] });
  await expect(control).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "foreign-3"));
  await page.keyboard.press("End");
  await expectFocused(control);
  await frames(page);
  await expectValue(page, "foreign", "3", 1);
  await page.keyboard.press("Home");
  await expectValue(page, "foreign", "1", 2);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expectValue(page, "foreign", "3", 4);
  await expectRow(foreign, atThree);

  // `focus()` reaches only the root's own steps: while disabled, or without steps, the shared
  // registry's stop is the enabled foreign control, and focus stays where it was.
  const focusRating = out(page, "foreign-focus");
  const stays = async (): Promise<void> => {
    await out(page, "foreign-before").focus();
    await focusRating.dispatchEvent("click");
    await frames(page);
    await expectFocused(out(page, "foreign-before"));
  };

  await flag(page, "foreignDisabled", true);
  await expect(control).toHaveAttribute("tabindex", "0");
  await stays();
  await flag(page, "foreignDisabled", false);
  await out(page, "foreign-before").focus();
  await focusRating.dispatchEvent("click");
  await expectFocused(out(page, "foreign-3"));
  await flag(page, "foreignEmpty", true);
  await expect(control).toHaveAttribute("tabindex", "0");
  await stays();
  await expectValue(page, "foreign", "3", 4);
});

test("RT16 a focus queued before hydration that still holds its unchecked step when Angular replays it makes that step the tab stop", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/rating", info);

  try {
    if (!incremental) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await out(page, "stars-4").focus();
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (incremental) {
    // Focus 4 in the dormant block, then a key on it hydrates the block; the replayed key is
    // ignored and the replayed focus finds 4 still focused.
    await out(page, "stars-4").focus();
    await page.keyboard.press("Shift");
  }

  await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
    "data-client-rendered",
    "true",
  );
  await expect(out(page, "stars-4")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  await expectFocused(out(page, "stars-4"));
  await expectRow(out(page, "stars"), {
    checked: ["stars-2"],
    filled: ids("stars", [1, 2]),
    stops: ["stars-4"],
  });
  await expectValue(page, "stars", "2", 0);
});

test("RT12 a click replayed before hydration focuses its step even when focus moved on live before the replay", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  let url = "/rating?hold-stability";

  if (incremental) {
    url = "/rating";
  }

  const release = await bootstrapHeld(page, url, info);
  let releaseChunk = () => {};

  try {
    if (!incremental) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await out(page, "stars-3").click();
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
      // Hydrated with live listeners while a pending task holds the eager replay.
      await expect(page.locator("acceptance-rating-fixture")).toHaveAttribute(
        "data-client-rendered",
        "true",
      );
      await out(page, "stars-before").focus();
      await page.evaluate(() => {
        (window as unknown as { ratingReleaseStability: () => void }).ratingReleaseStability();
      });
    } else {
      const gate = new Promise<void>((resolve) => {
        releaseChunk = resolve;
      });
      let held = false;

      await page.route(
        (url) => /\.m?js$/.test(url.pathname),
        async (route) => {
          const response = await route.fetch();
          const source = await response.text();

          if (source.includes("Attach rating behavior")) {
            held = true;
            await gate;
          }

          await route.fulfill({ response });
        },
      );
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
      await out(page, "stars-3").click();
      await expect.poll(() => held).toBe(true);
      await out(page, "stars-before").focus();
      releaseChunk();
    }
  } finally {
    release();
    releaseChunk();
  }

  await expect(out(page, "stars-3")).not.toHaveAttribute("jsaction", /.*/);
  await expectValue(page, "stars", "3", 1);
  await frames(page);
  await expectFocused(out(page, "stars-3"));
  await expectRow(out(page, "stars"), {
    checked: ["stars-3"],
    filled: ids("stars", [1, 2, 3]),
    stops: ["stars-3"],
  });
});
