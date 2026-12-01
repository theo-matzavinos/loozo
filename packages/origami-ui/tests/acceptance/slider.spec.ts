import { test, expect, type ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";

type Point = { x: number; y: number; box: { x: number; y: number; width: number; height: number } };

function root(page: Page, name: string): Locator {
  return page.getByTestId(name);
}

function thumb(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-thumb`);
}

function track(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-track`);
}

function value(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-value`);
}

/** A point over a Track at a fraction of its width from its left edge, `dy` below its middle. */
async function point(page: Page, name: string, fraction: number, dy = 0): Promise<Point> {
  await track(page, name).scrollIntoViewIfNeeded();

  const box = await track(page, name).boundingBox();

  expect(box).not.toBeNull();

  return {
    x: box!.x + box!.width * fraction,
    y: box!.y + box!.height / 2 + dy,
    box: box!,
  };
}

async function press(page: Page, at: { x: number; y: number }): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
}

async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
}

async function selection(page: Page): Promise<string> {
  return page.evaluate(() => getSelection()?.toString() ?? "");
}

/** Records whether the last keydown that reached the window had its default prevented. */
async function recordKeys(page: Page): Promise<void> {
  await page.evaluate(() => {
    const record = window as unknown as { sliderKeyPrevented: boolean | null };

    record.sliderKeyPrevented = null;
    window.addEventListener("keydown", (event) => {
      record.sliderKeyPrevented = event.defaultPrevented;
    });
  });
}

async function keyPrevented(page: Page): Promise<boolean | null> {
  return page.evaluate(
    () => (window as unknown as { sliderKeyPrevented: boolean | null }).sliderKeyPrevented,
  );
}

/**
 * Presses a key on the focused Thumb, then expects the slider's shown value and whether the key's
 * default was prevented.
 */
async function key(
  page: Page,
  name: string,
  keys: string,
  expected: string,
  prevented: boolean,
): Promise<void> {
  await page.keyboard.press(keys);
  await expect(value(page, name), keys).toHaveText(expected);
  expect(await keyPrevented(page), keys).toBe(prevented);
}

/** Records the pointer ID of the next press on a Track. */
async function recordPointer(page: Page, name: string): Promise<void> {
  await track(page, name).evaluate((element) => {
    element.addEventListener(
      "pointerdown",
      (event) => {
        element.setAttribute("data-pointer-id", String((event as PointerEvent).pointerId));
      },
      { capture: true },
    );
  });
}

/** Expects a root's commit log, one entry per `valueCommit`, read inside its handler. */
async function commits(page: Page, name: string, entries: string[]): Promise<void> {
  await expect(page.getByTestId(`${name}-commits`), `${name} commits`).toHaveText(
    entries.join(" "),
  );
}

/** Expects a State probe's commit log: `payload/value/dragging` per State commit. */
async function stateCommits(page: Page, probe: string, entries: string[]): Promise<void> {
  await expect(page.getByTestId(probe), `${probe} commits`).toHaveAttribute(
    "data-commits-state",
    entries.join(" "),
  );
}

/**
 * Resets lifetime (mounted, enabled, 40, every toggle off, logs cleared) and proves both commit
 * subscriptions are live on this instance with one unarmed key, then resets again.
 */
async function lifetimeBaseline(page: Page): Promise<void> {
  for (const phase of ["baseline", "reset"]) {
    await page.getByTestId("lifetime-reset").click();
    await expect(thumb(page, "lifetime"), phase).toHaveAttribute("aria-valuenow", "40");
    await expect(thumb(page, "lifetime"), phase).not.toHaveAttribute("aria-disabled");
    await expect(page.getByTestId("lifetime-log"), phase).toHaveText("");
    await expect(page.getByTestId("lifetime-parent-commits"), phase).toHaveText("");

    if (phase === "reset") {
      return;
    }

    await thumb(page, "lifetime").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("lifetime-log")).toHaveText("change:41 commit:41");
    await expect(page.getByTestId("lifetime-parent-commits")).toHaveText("commit:41");
  }
}

/** Clicks a fixture control from script, so the mouse stays where it is. */
async function scriptClick(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).evaluate((element: HTMLElement) => element.click());
}

function isDuplicate(record: ErrorRecord, role: string): boolean {
  if (record.source !== "console") {
    return false;
  }

  for (const argument of record.arguments ?? []) {
    if (
      typeof argument === "object" &&
      argument !== null &&
      "message" in argument &&
      argument.message === `Slider supports only one mounted ${role}.`
    ) {
      return true;
    }
  }

  return false;
}

type ThumbAttributes = Record<string, string | null>;

async function thumbAttributes(locator: Locator): Promise<ThumbAttributes> {
  return locator.evaluate((element) => {
    const names = [
      "role",
      "tabindex",
      "aria-valuenow",
      "aria-valuemin",
      "aria-valuemax",
      "aria-valuetext",
      "aria-disabled",
      "aria-orientation",
      "aria-labelledby",
      "aria-describedby",
      "aria-invalid",
      "aria-required",
      "aria-readonly",
    ];
    const attributes: Record<string, string | null> = {};

    for (const name of names) {
      attributes[name] = element.getAttribute(name);
    }

    return attributes;
  });
}

async function rootAttributes(locator: Locator): Promise<ThumbAttributes> {
  return locator.evaluate((element) => ({
    percent: (element as HTMLElement).style.getPropertyValue("--og-slider-percent"),
    disabled: element.getAttribute("data-disabled"),
    dragging: element.getAttribute("data-dragging"),
    orientation: element.getAttribute("data-orientation"),
    role: element.getAttribute("role"),
  }));
}

test("SL1: server HTML carries the percentage, the Thumb's slider semantics and its Field associations, and eager and incremental hydration keep the nodes and those attributes", async ({
  page,
}, info) => {
  const server: Record<string, ThumbAttributes> = {};

  await fixture(page, "slider", info, async () => {
    for (const name of ["main", "rtl", "zoom"]) {
      server[`${name}-root`] = await rootAttributes(root(page, name));
      server[`${name}-thumb`] = await thumbAttributes(thumb(page, name));
    }
  });

  expect(server["main-root"]).toEqual({
    percent: "40%",
    disabled: null,
    dragging: null,
    orientation: "horizontal",
    role: null,
  });
  expect(server["main-thumb"]).toEqual({
    role: "slider",
    tabindex: "0",
    "aria-valuenow": "40",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "aria-valuetext": null,
    "aria-disabled": null,
    "aria-orientation": null,
    "aria-labelledby": null,
    "aria-describedby": null,
    "aria-invalid": null,
    "aria-required": null,
    "aria-readonly": null,
  });
  expect(server["rtl-root"]?.["percent"]).toBe("40%");
  expect(server["rtl-thumb"]?.["aria-valuenow"]).toBe("40");
  // The form's min() and max() rules reach the inputs on the server too.
  expect(server["zoom-root"]?.["percent"]).toBe("50%");
  expect(server["zoom-thumb"]).toEqual({
    role: "slider",
    tabindex: "0",
    "aria-valuenow": "100",
    "aria-valuemin": "20",
    "aria-valuemax": "180",
    "aria-valuetext": "100%",
    "aria-disabled": null,
    "aria-orientation": null,
    "aria-labelledby": "zoom-label",
    "aria-describedby": "zoom-description",
    "aria-invalid": null,
    "aria-required": null,
    "aria-readonly": null,
  });

  for (const name of ["main", "rtl", "zoom"]) {
    expect(await rootAttributes(root(page, name)), name).toEqual(server[`${name}-root`]);
    expect(await thumbAttributes(thumb(page, name)), name).toEqual(server[`${name}-thumb`]);
  }

  await expect(thumb(page, "zoom")).toHaveAccessibleName("Zoom");
  await expect(thumb(page, "zoom")).toHaveAccessibleDescription("From 20% to 180%.");
  await expect(page.getByTestId("main-state")).toHaveText("40 40 false false");

  const probe = page.getByTestId("main-probe");

  await expect(probe).toHaveAttribute("data-value-state", "40");
  await expect(probe).toHaveAttribute("data-percent-state", "40");
  await expect(probe).toHaveAttribute("data-disabled-state", "false");
  await expect(probe).toHaveAttribute("data-dragging-state", "false");
});

test("SL2: keys move to the next and previous allowed values, PageUp and PageDown a tenth of the range, Home and End to the ends; ArrowLeft and ArrowRight swap in right-to-left text; handled keys prevent their default, modified keys are ignored and a key that changes nothing writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);
  await thumb(page, "main").focus();

  await key(page, "main", "ArrowRight", "41", true);
  await key(page, "main", "ArrowUp", "42", true);
  await key(page, "main", "ArrowLeft", "41", true);
  await key(page, "main", "ArrowDown", "40", true);
  await key(page, "main", "PageUp", "50", true);
  await key(page, "main", "PageDown", "40", true);
  await key(page, "main", "End", "100", true);
  await expect(root(page, "main")).toHaveCSS("--og-slider-percent", "100%");
  await expect(page.getByTestId("main-writes")).toHaveText("7");

  const written = ["41", "42", "41", "40", "50", "40", "100"];

  // One commit per key that writes, after its valueChange: the bound value already holds it.
  await commits(
    page,
    "main",
    written.map((entry) => `${entry}/${entry}/${entry}`),
  );

  // At a bound the key is still handled, and writes nothing.
  await key(page, "main", "ArrowRight", "100", true);
  await key(page, "main", "PageUp", "100", true);
  await key(page, "main", "End", "100", true);
  await key(page, "main", "Home", "0", true);
  await key(page, "main", "ArrowDown", "0", true);
  await key(page, "main", "Home", "0", true);
  await expect(page.getByTestId("main-writes")).toHaveText("8");

  for (const modified of [
    "Shift+ArrowRight",
    "Alt+ArrowRight",
    "Control+ArrowRight",
    "Meta+ArrowRight",
  ]) {
    await key(page, "main", modified, "0", false);
  }

  await key(page, "main", "a", "0", false);
  await expect(page.getByTestId("main-writes")).toHaveText("8");
  await commits(
    page,
    "main",
    [...written, "0"].map((entry) => `${entry}/${entry}/${entry}`),
  );
  await expect(thumb(page, "main")).toBeFocused();

  await thumb(page, "rtl").focus();
  await key(page, "rtl", "ArrowRight", "39", true);
  await key(page, "rtl", "ArrowLeft", "40", true);
  await key(page, "rtl", "ArrowLeft", "41", true);
  await key(page, "rtl", "ArrowUp", "42", true);
  await key(page, "rtl", "ArrowDown", "41", true);
});

test("SL3: values lie on the grid from min, the upper end is the last grid value, decimals are rounded, off-grid external values land on the grid by key, and out-of-range or non-finite values only render clamped and are never written back", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);

  const main = root(page, "main");
  const writes = page.getByTestId("main-writes");

  // 20 to 185 by 10: the last allowed value is 180; a page is two steps.
  await page.getByTestId("main-config-zoom").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuemax", "185");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowRight", "50", true);
  await key(page, "main", "PageUp", "70", true);
  await key(page, "main", "End", "180", true);
  await key(page, "main", "ArrowRight", "180", true);
  await key(page, "main", "Home", "20", true);
  await key(page, "main", "PageDown", "20", true);
  await expect(writes).toHaveText("4");

  // 0 to 1 by 0.1: no floating error.
  await page.getByTestId("main-config-decimal").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuemax", "1");
  await page.getByTestId("main-write-0.3").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "0.3");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowRight", "0.4", true);
  await key(page, "main", "ArrowLeft", "0.3", true);
  await key(page, "main", "ArrowLeft", "0.2", true);
  await key(page, "main", "End", "1", true);
  await key(page, "main", "PageDown", "0.9", true);
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "0.9");

  // Back to 0 to 100 by 1.
  await page.getByTestId("main-config-default").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuemax", "100");

  const before = Number(await writes.textContent());

  // An off-grid value is kept as it is and lands on the grid by key.
  await page.getByTestId("main-write-7.3").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "7.3");
  await expect(main).toHaveCSS("--og-slider-percent", "7.3%");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowRight", "8", true);
  await page.getByTestId("main-write-7.3").click();
  await expect(value(page, "main")).toHaveText("7.3");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowLeft", "7", true);

  // Out of range and non-finite values render clamped and stay as they are.
  await page.getByTestId("main-write-150").click();
  await expect(value(page, "main")).toHaveText("150");
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "100");
  await expect(main).toHaveCSS("--og-slider-percent", "100%");
  await expect(page.getByTestId("main-state")).toHaveText("150 100 false false");
  await page.getByTestId("main-write--5").click();
  await expect(value(page, "main")).toHaveText("-5");
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "0");
  await expect(main).toHaveCSS("--og-slider-percent", "0%");
  await page.getByTestId("main-write-NaN").click();
  await expect(value(page, "main")).toHaveText("NaN");
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "0");
  await expect(main).toHaveCSS("--og-slider-percent", "0%");
  await expect(writes).toHaveText(String(before + 2));

  // A key acts from the clamped value.
  await page.getByTestId("main-write-150").click();
  await expect(value(page, "main")).toHaveText("150");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowLeft", "99", true);
  await page.getByTestId("main-write-NaN").click();
  await expect(value(page, "main")).toHaveText("NaN");
  await thumb(page, "main").focus();
  await key(page, "main", "ArrowRight", "1", true);
  await expect(writes).toHaveText(String(before + 4));
});

test("SL4: an invalid configuration renders at 0% and drops every user write; a write equal to the value emits nothing", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);

  const writes = page.getByTestId("main-writes");

  for (const configuration of ["main-config-equal", "main-config-zero-step"]) {
    await page.getByTestId(configuration).click();
    await expect(root(page, "main"), configuration).toHaveCSS("--og-slider-percent", "0%");
    await thumb(page, "main").focus();
    await key(page, "main", "ArrowRight", "40", true);
    await key(page, "main", "End", "40", true);

    const at = await point(page, "main", 0.9);

    await press(page, at);
    await page.mouse.move(at.x - 100, at.y, { steps: 3 });
    await expect(root(page, "main")).not.toHaveAttribute("data-dragging");
    await page.mouse.up();
    await expect(value(page, "main")).toHaveText("40");
  }

  await expect(writes).toHaveText("0");
  await commits(page, "main", []);

  // Equality gate: Home on min, or a press on the current value, writes nothing.
  await page.getByTestId("main-config-default").click();
  await page.getByTestId("main-write-40").click();
  await expect(root(page, "main")).toHaveCSS("--og-slider-percent", "40%");

  // 11 px above the Track's middle: the Track's 2 px gutter above the Thumb, on the value's
  // position; the target is the Track or its text, not the Thumb.
  const at = await point(page, "main", 0.4, -11);

  await track(page, "main").evaluate((element) => {
    element.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target as HTMLElement;
        let pressed = "track";

        if (target.closest('[data-testid="main-thumb"]') !== null) {
          pressed = "thumb";
        }

        element.setAttribute("data-press-target", pressed);
      },
      { capture: true, once: true },
    );
  });
  await press(page, at);
  await page.mouse.up();
  await expect(track(page, "main")).toHaveAttribute("data-press-target", "track");
  await expect(thumb(page, "main")).toBeFocused();
  await commits(page, "main", []);
  await key(page, "main", "Home", "0", true);
  await key(page, "main", "Home", "0", true);
  await expect(writes).toHaveText("1");
  await commits(page, "main", ["0/0/0"]);
});

test("SL5: a primary press on the Track focuses the Thumb and jumps to the pointer, a drag follows it and clamps outside the Track, the release ends it; nothing is selected and other buttons are ignored", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  const main = root(page, "main");
  const writes = page.getByTestId("main-writes");
  const at = await point(page, "main", 0.75);

  await press(page, at);
  await expect(value(page, "main")).toHaveText("75");
  await expect(main).toHaveAttribute("data-dragging", "");
  await expect(page.getByTestId("main-state")).toHaveText("75 75 false true");
  expect(await focusedTestId(page)).toBe("main-thumb");

  await page.mouse.move(at.box.x + at.box.width * 0.9, at.y, { steps: 3 });
  await expect(value(page, "main")).toHaveText("90");
  // Beyond the right end, above the Track; the cursor stays inside the viewport.
  await page.mouse.move(at.box.x + at.box.width + 150, at.y - 80, { steps: 4 });
  await expect(value(page, "main")).toHaveText("100");
  // Beyond the left end, below the Track; the drag crosses the Track's text.
  await page.mouse.move(at.box.x - 50, at.y + 90, { steps: 6 });
  await expect(value(page, "main")).toHaveText("0");
  expect(await selection(page)).toBe("");
  // Neither the press nor the moves commit; the release does, once.
  await commits(page, "main", []);
  await page.mouse.up();
  await expect(main).not.toHaveAttribute("data-dragging");
  await commits(page, "main", ["0/0/0"]);

  const count = await writes.textContent();

  // A move after the release, back over the Track, writes nothing.
  await page.mouse.move(at.box.x + at.box.width * 0.5, at.y, { steps: 4 });
  await expect(value(page, "main")).toHaveText("0");
  await expect(writes).toHaveText(count ?? "");

  // A right-button press neither jumps nor drags.
  await page.mouse.down({ button: "right" });
  await page.mouse.move(at.box.x + at.box.width * 0.8, at.y, { steps: 3 });
  await page.mouse.up({ button: "right" });
  await expect(value(page, "main")).toHaveText("0");
  await expect(main).not.toHaveAttribute("data-dragging");
  await expect(writes).toHaveText(count ?? "");
  expect(await selection(page)).toBe("");
  await commits(page, "main", ["0/0/0"]);
});

test("SL6: a press on the Thumb keeps its grab offset and moves from there; in right-to-left text positions run from the Track's right edge", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  // The Thumb's center sits on the value's position, 40% along; press 6 px right of it.
  const anchor = await point(page, "main", 0.4);
  const grab = { x: anchor.x + 6, y: anchor.y };

  await press(page, grab);
  await expect(root(page, "main")).toHaveAttribute("data-dragging", "");
  await expect(value(page, "main")).toHaveText("40");
  await expect(page.getByTestId("main-writes")).toHaveText("0");
  expect(await focusedTestId(page)).toBe("main-thumb");
  // 60 px on a 400 px Track is 15.
  await page.mouse.move(grab.x + 60, grab.y, { steps: 4 });
  await expect(value(page, "main")).toHaveText("55");
  await page.mouse.up();

  // Right to left: a press 70% from the left is 30 from the right.
  const rtl = await point(page, "rtl", 0.7);

  await press(page, rtl);
  await expect(value(page, "rtl")).toHaveText("30");
  await page.mouse.up();
  await expect(value(page, "rtl")).toHaveText("30");

  // The Thumb sits 30% from the right edge; pressed 6 px left of its center and dragged 60 px
  // right, it decreases the value by 15.
  await press(page, { x: rtl.x - 6, y: rtl.y });
  await expect(value(page, "rtl")).toHaveText("30");
  await page.mouse.move(rtl.x + 54, rtl.y, { steps: 4 });
  await expect(value(page, "rtl")).toHaveText("15");
  await page.mouse.move(rtl.box.x + rtl.box.width + 60, rtl.y, { steps: 4 });
  await expect(value(page, "rtl")).toHaveText("0");
  await page.mouse.up();
  expect(await focusedTestId(page)).toBe("rtl-thumb");
});

test("SL7: a drag ends on lost pointer capture, when the slider becomes disabled or readonly, and when the Thumb or the root is destroyed, and a stale drag never writes; each end commits a drag that wrote once, after the write's handlers, except destruction", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  const main = root(page, "main");

  // Lost capture.
  await recordPointer(page, "main");

  const at = await point(page, "main", 0.25);

  await press(page, at);
  await page.mouse.move(at.x + 4, at.y);
  await expect(value(page, "main")).toHaveText("26");
  await track(page, "main").evaluate((element) => {
    const id = Number(element.getAttribute("data-pointer-id"));

    element.releasePointerCapture(id);
  });
  // Engines may fire lostpointercapture only before the pointer's next event, as Firefox does.
  await page.mouse.move(at.box.x + at.box.width * 0.8, at.y, { steps: 4 });
  await expect(main).not.toHaveAttribute("data-dragging");
  await expect(value(page, "main")).toHaveText("26");
  await page.mouse.up();
  await commits(page, "main", ["26/26/26"]);

  // Disabled mid-drag, then enabled again before the next move. Each press lands on the Track,
  // away from the Thumb.
  const middle = await point(page, "main", 0.5);

  await press(page, middle);
  await expect(value(page, "main")).toHaveText("50");
  await scriptClick(page, "main-disable");
  await expect(main).toHaveAttribute("data-disabled", "");
  await expect(main).not.toHaveAttribute("data-dragging");
  await commits(page, "main", ["26/26/26", "50/50/50"]);
  await page.mouse.move(at.box.x + at.box.width * 0.6, at.y, { steps: 3 });
  await scriptClick(page, "main-disable");
  await expect(main).not.toHaveAttribute("data-disabled");
  await page.mouse.move(at.box.x + at.box.width * 0.7, at.y, { steps: 3 });
  await expect(value(page, "main")).toHaveText("50");
  await page.mouse.up();

  // Disabled and enabled again with no move in between.
  const late = await point(page, "main", 0.75);

  await press(page, late);
  await page.mouse.move(late.x + 4, late.y);
  await expect(value(page, "main")).toHaveText("76");
  await scriptClick(page, "main-disable");
  await expect(main).toHaveAttribute("data-disabled", "");
  await scriptClick(page, "main-disable");
  await expect(main).not.toHaveAttribute("data-disabled");
  await page.mouse.move(at.box.x + at.box.width * 0.9, at.y, { steps: 3 });
  await expect(value(page, "main")).toHaveText("76");
  await expect(main).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await commits(page, "main", ["26/26/26", "50/50/50", "76/76/76"]);

  // Readonly mid-drag through the form.
  const zoom = await point(page, "zoom", 0.25);

  await press(page, zoom);
  await expect(value(page, "zoom")).toHaveText("60");
  await scriptClick(page, "zoom-readonly");
  await expect(thumb(page, "zoom")).toHaveAttribute("aria-readonly", "true");
  await expect(root(page, "zoom")).not.toHaveAttribute("data-dragging");
  await scriptClick(page, "zoom-readonly");
  await expect(thumb(page, "zoom")).not.toHaveAttribute("aria-readonly");
  await page.mouse.move(zoom.box.x + zoom.box.width * 0.8, zoom.y, { steps: 3 });
  await expect(value(page, "zoom")).toHaveText("60");
  await page.mouse.up();
  await commits(page, "zoom", ["60/60"]);

  const lifetime = await point(page, "lifetime", 0.25);
  const log = page.getByTestId("lifetime-log");
  const parent = page.getByTestId("lifetime-parent-commits");

  // A valueChange handler that destroys the root synchronously: the write happens, and no
  // subscriber, the parent's State subscription that outlives the root included, gets a commit.
  await lifetimeBaseline(page);
  await page.getByTestId("lifetime-destroy-on-change").click();
  await thumb(page, "lifetime").focus();
  await page.keyboard.press("ArrowRight");
  await expect(root(page, "lifetime")).toHaveCount(0);
  await expect(value(page, "lifetime")).toHaveText("41");
  await expect(log).toHaveText("change:41 handled:41");
  await expect(parent).not.toContainText("commit");

  // Read now, checked after the next part, so a missing completion doesn't hide that part's commit.
  const afterChangeDestroy = await parent.textContent();

  // A commit handler that destroys the root stops the delivery: the parent's later subscription
  // gets no commit.
  await lifetimeBaseline(page);
  await page.getByTestId("lifetime-destroy-on-commit").click();
  await thumb(page, "lifetime").focus();
  await page.keyboard.press("ArrowRight");
  await expect(root(page, "lifetime")).toHaveCount(0);
  await expect(log).toHaveText("change:41 commit:41");
  await expect(parent).not.toContainText("commit");

  const afterCommitDestroy = await parent.textContent();

  // Both synchronous destructions completed State's commits.
  expect(afterChangeDestroy).toBe("complete");
  expect(afterCommitDestroy).toBe("complete");

  // A valueChange handler that disables the slider and runs change detection ends the drag inside
  // the write: one commit, after the handler returned, and none at the release.
  await lifetimeBaseline(page);
  await page.getByTestId("lifetime-disable-on-change").click();
  await press(page, { x: lifetime.box.x + lifetime.box.width * 0.75, y: lifetime.y });
  await expect(log).toHaveText("change:75 handled:75 commit:75");
  await expect(parent).toHaveText("commit:75");
  await expect(root(page, "lifetime")).toHaveAttribute("data-disabled", "");
  await page.mouse.up();
  await expect(value(page, "lifetime")).toHaveText("75");
  await expect(log).toHaveText("change:75 handled:75 commit:75");
  await expect(parent).toHaveText("commit:75");

  // The same handler first presses a key on the Thumb: the nested key commits its own write, and
  // the drag's commit waits for the outer handler.
  await lifetimeBaseline(page);
  await page.getByTestId("lifetime-disable-on-change").click();
  await page.getByTestId("lifetime-nest-on-change").click();
  await press(page, { x: lifetime.box.x + lifetime.box.width * 0.75, y: lifetime.y });
  await expect(log).toHaveText("change:75 change:76 commit:76 handled:75 commit:76");
  await expect(parent).toHaveText("commit:76 commit:76");
  await page.mouse.up();
  await expect(value(page, "lifetime")).toHaveText("76");
  await expect(parent).toHaveText("commit:76 commit:76");

  // The Thumb destroyed mid-drag: no commit.
  await lifetimeBaseline(page);

  const writes = Number(await page.getByTestId("lifetime-writes").textContent());

  await press(page, lifetime);
  await expect(value(page, "lifetime")).toHaveText("25");
  await scriptClick(page, "lifetime-remove-thumb");
  await expect(thumb(page, "lifetime")).toHaveCount(0);
  await expect(root(page, "lifetime")).not.toHaveAttribute("data-dragging");
  await page.mouse.move(lifetime.box.x + lifetime.box.width * 0.8, lifetime.y, { steps: 3 });
  await expect(value(page, "lifetime")).toHaveText("25");
  await page.mouse.up();
  await expect(log).toHaveText("change:25");
  // Without a Thumb a press still writes, without focusing, and commits at its release.
  await press(page, { x: lifetime.box.x + lifetime.box.width * 0.5, y: lifetime.y });
  await expect(value(page, "lifetime")).toHaveText("50");
  await page.mouse.up();
  await expect(log).toHaveText("change:25 change:50 commit:50");

  // The root destroyed mid-drag: no commit, and State's commits complete.
  await page.getByTestId("lifetime-restore").click();
  await press(page, lifetime);
  await expect(value(page, "lifetime")).toHaveText("25");
  await scriptClick(page, "lifetime-remove-root");
  await expect(root(page, "lifetime")).toHaveCount(0);
  await page.mouse.move(lifetime.box.x + lifetime.box.width * 0.8, lifetime.y, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "lifetime")).toHaveText("25");
  await expect(page.getByTestId("lifetime-writes")).toHaveText(String(writes + 3));
  await expect(log).toHaveText("change:25 change:50 commit:50 change:25");
  await expect(parent).toHaveText("commit:50 complete");

  // The policy observed by the drag's next move, before any change detection: replacement
  // Options disabled and the drag's pointer dispatched in one script call. The move ends the drag
  // and commits once; the later change detection and the release add nothing.
  info.annotations.push({
    type: "handler-check",
    description: "the move that observes the disabled policy is a dispatched pointermove",
  });
  await recordPointer(page, "factory");

  const factory = await point(page, "factory", 0.5);

  await press(page, factory);
  await expect(value(page, "factory")).toHaveText("100");
  await page.mouse.move(factory.x + 40, factory.y, { steps: 2 });
  await expect(value(page, "factory")).toHaveText("120");
  await commits(page, "factory", []);

  const synchronous = await track(page, "factory").evaluate((element, y) => {
    const id = Number(element.getAttribute("data-pointer-id"));
    const box = element.getBoundingClientRect();
    const host = document.querySelector("acceptance-slider-fixture") as HTMLElement;

    host.setAttribute("data-last-commit", "");
    (document.querySelector('[data-testid="factory-disable"]') as HTMLElement).click();
    element.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: id,
        isPrimary: true,
        bubbles: true,
        clientX: box.left + box.width * 0.8,
        clientY: y,
      }),
    );

    // Read before this task ends, so before any change detection: the move itself committed.
    return host.getAttribute("data-last-commit");
  }, factory.y);

  expect(synchronous).toBe("120/120");

  await commits(page, "factory", ["120/120"]);
  await stateCommits(page, "factory-probe", ["120/120/false"]);
  await expect(root(page, "factory")).toHaveAttribute("data-disabled", "");
  await commits(page, "factory", ["120/120"]);
  await scriptClick(page, "factory-disable");
  await expect(root(page, "factory")).not.toHaveAttribute("data-disabled");
  await page.mouse.move(factory.box.x + factory.box.width * 0.9, factory.y, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "factory")).toHaveText("120");
  await commits(page, "factory", ["120/120"]);
  await expect(page.getByTestId("factory-outputs")).toHaveText("0");
});

test("SL8: while disabled the Thumb has no tab stop and aria-disabled, and keys, presses and focus() do nothing while external writes apply; a focus listener that disables the slider during a press stops it", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  const main = root(page, "main");

  await page.getByTestId("main-disable").click();
  await expect(main).toHaveAttribute("data-disabled", "");
  await expect(thumb(page, "main")).not.toHaveAttribute("tabindex");
  await expect(thumb(page, "main")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("main-probe")).toHaveAttribute("data-disabled-state", "true");

  const at = await point(page, "main", 0.8);

  await press(page, at);
  await page.mouse.move(at.x - 100, at.y, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "main")).toHaveText("40");
  expect(await focusedTestId(page)).not.toBe("main-thumb");
  await page.getByTestId("main-focus").click();
  expect(await focusedTestId(page)).not.toBe("main-thumb");
  await thumb(page, "main").focus();
  expect(await focusedTestId(page)).not.toBe("main-thumb");
  await page.getByTestId("main-write-150").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByTestId("main-writes")).toHaveText("0");

  await page.getByTestId("main-disable").click();
  await page.getByTestId("main-focus").click();
  expect(await focusedTestId(page)).toBe("main-thumb");

  // A press whose Thumb focus listener disables the slider writes nothing and starts no drag.
  await page.getByTestId("factory-readonly-on-focus").click();

  const factory = await point(page, "factory", 0.9);

  await press(page, factory);
  await expect(root(page, "factory")).toHaveAttribute("data-disabled", "");
  await page.mouse.move(factory.x - 100, factory.y, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "factory")).toHaveText("50");
  await expect(root(page, "factory")).not.toHaveAttribute("data-dragging");
});

test("SL9: with [formField] the Slider shows the value, takes min() and max() rules as its bounds for keys and the pointer, writes the model, emits touch when focus leaves the Thumb, takes focus from focusBoundControl(), drops writes while readonly and follows disabled(); the Thumb is the Field's control without aria-required", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);

  const zoom = thumb(page, "zoom");

  await expect(page.getByTestId("zoom-touched")).toHaveText("false");
  await page.getByTestId("zoom-focus").click();
  await expect(zoom).toBeFocused();
  await key(page, "zoom", "ArrowRight", "110", true);
  await expect(zoom).toHaveAttribute("aria-valuetext", "110%");
  await key(page, "zoom", "End", "180", true);
  await key(page, "zoom", "Home", "20", true);
  await commits(page, "zoom", ["110/110", "180/180", "20/20"]);
  await expect(page.getByTestId("zoom-touched")).toHaveText("false");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("zoom-touched")).toHaveText("true");

  // A min() rule change rebinds the bound; the pointer is bounded too.
  await page.getByTestId("zoom-min").click();
  await expect(zoom).toHaveAttribute("aria-valuemin", "50");
  await expect(zoom).toHaveAttribute("aria-valuenow", "50");
  await expect(value(page, "zoom")).toHaveText("20");

  const middle = await point(page, "zoom", 0.5);

  await press(page, middle);
  await expect(value(page, "zoom")).toHaveText("120");
  await page.mouse.move(middle.box.x - 40, middle.y, { steps: 4 });
  await expect(value(page, "zoom")).toHaveText("50");
  await page.mouse.up();
  await expect(zoom).toBeFocused();
  await key(page, "zoom", "Home", "50", true);
  await key(page, "zoom", "ArrowRight", "60", true);

  // An external write out of range: rendered clamped, the Field shows the max() error.
  await page.getByTestId("zoom-write").click();
  await expect(zoom).toHaveAttribute("aria-valuenow", "180");
  await expect(zoom).toHaveAttribute("aria-invalid", "true");
  await expect(zoom).toHaveAttribute("aria-describedby", "zoom-description zoom-error");
  await expect(zoom).not.toHaveAttribute("aria-required");

  // Readonly: focus and handled keys, no writes.
  await page.getByTestId("zoom-readonly").click();
  await expect(zoom).toHaveAttribute("aria-readonly", "true");
  await zoom.focus();
  await key(page, "zoom", "ArrowLeft", "250", true);

  await press(page, middle);
  await page.mouse.move(middle.x + 80, middle.y, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "zoom")).toHaveText("250");
  await expect(zoom).toBeFocused();
  // The drag from 120 to 50 and ArrowRight committed; Home at 50 and readonly edits didn't.
  await commits(page, "zoom", ["110/110", "180/180", "20/20", "50/50", "60/60"]);
  await page.getByTestId("zoom-readonly").click();
  await expect(zoom).not.toHaveAttribute("aria-readonly");

  // disabled() rule.
  await page.getByTestId("zoom-disabled").click();
  await expect(zoom).toHaveAttribute("aria-disabled", "true");
  await expect(zoom).not.toHaveAttribute("tabindex");
  await page.getByTestId("zoom-focus").click();
  expect(await focusedTestId(page)).not.toBe("zoom-thumb");
  await page.getByTestId("zoom-disabled").click();
  await expect(zoom).toHaveAttribute("tabindex", "0");

  // A consumer directive composing the Slider through hostDirectives is the control.
  const composed = thumb(page, "composed");

  await expect(composed).toHaveAccessibleName("Opacity");
  await expect(composed).toHaveAttribute("aria-valuenow", "30");
  await page.getByTestId("composed-focus").click();
  await expect(composed).toBeFocused();
  await key(page, "composed", "ArrowRight", "31", true);
  // Through the output the consumer directive exposes.
  await commits(page, "composed", ["31"]);
  await expect(page.getByTestId("composed-touched")).toHaveText("false");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("composed-touched")).toHaveText("true");
  await page.getByTestId("composed-readonly").click();
  await expect(composed).toHaveAttribute("aria-readonly", "true");
  await composed.focus();
  await key(page, "composed", "ArrowRight", "31", true);
  await commits(page, "composed", ["31"]);
});

test("SL10: factory and existing Slider Options replace the exposed own inputs and model through hostDirectives without emitting the unused model's output", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);

  const factory = thumb(page, "factory");

  // The factory's value 50, bounds 0 to 200 and step 5, not the decoys bound to the exposed inputs.
  await expect(factory).toHaveAttribute("aria-valuenow", "50");
  await expect(factory).toHaveAttribute("aria-valuemax", "200");
  await expect(root(page, "factory")).toHaveCSS("--og-slider-percent", "25%");
  await factory.focus();
  await key(page, "factory", "ArrowRight", "55", true);
  await key(page, "factory", "PageUp", "75", true);
  await expect(page.getByTestId("factory-probe")).toHaveAttribute("data-value-state", "75");
  await expect(page.getByTestId("factory-outputs")).toHaveText("0");
  // Commits through the exposed output and State, from the replacement Options.
  await commits(page, "factory", ["55/55", "75/75"]);
  await stateCommits(page, "factory-probe", ["55/55/false", "75/75/false"]);
  await page.getByTestId("factory-disable").click();
  await expect(factory).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("factory-probe")).toHaveAttribute("data-disabled-state", "true");

  const existing = thumb(page, "existing");

  await expect(existing).toHaveAttribute("aria-valuenow", "3");
  await expect(existing).toHaveAttribute("aria-valuemax", "10");

  const at = await point(page, "existing", 0.8);

  await press(page, at);
  await stateCommits(page, "existing-probe", []);
  await page.mouse.up();
  await expect(value(page, "existing")).toHaveText("8");
  await expect(existing).toBeFocused();
  await key(page, "existing", "End", "10", true);
  await stateCommits(page, "existing-probe", ["8/8/false", "10/10/false"]);
  await page.getByTestId("existing-disable").click();
  await expect(existing).not.toHaveAttribute("tabindex");

  // The replacement Options' orientation, not the directive's own default, makes it vertical: a
  // press 3 px below the 24 px Track's top writes about 175 (0.875 of 0 to 200; a step is 0.6 px,
  // so the engine's sub-pixel rounding picks the neighbour), where the horizontal axis would write
  // 100 at the Track's middle.
  await page.getByTestId("factory-disable").click();
  await page.getByTestId("factory-vertical").click();
  await expect(root(page, "factory")).toHaveAttribute("data-orientation", "vertical");
  await expect(factory).toHaveAttribute("aria-orientation", "vertical");

  const middle = await point(page, "factory", 0.5);

  await press(page, { x: middle.x, y: middle.box.y + 3 });
  await page.mouse.up();
  await expect(value(page, "factory")).not.toHaveText("75");

  const written = Number(await value(page, "factory").textContent());

  expect(written).toBeGreaterThanOrEqual(165);
  expect(written).toBeLessThanOrEqual(185);
  await commits(page, "factory", ["55/55", "75/75", `${written}/${written}`]);
});

test("SL11: a second mounted Thumb or Track fails through ErrorHandler", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await fixture(page, "slider", info);
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  info.annotations.push({ type: "expected-error", description: "second Thumb and Track" });

  await page.getByTestId("mount-duplicate-thumb").click();
  await expect
    .poll(async () => {
      await drainIssues();

      return runtimeErrors.records.some((record) => isDuplicate(record, "thumb"));
    })
    .toBe(true);
  await page.getByTestId("mount-duplicate-track").click();
  await expect
    .poll(async () => {
      await drainIssues();

      return runtimeErrors.records.some((record) => isDuplicate(record, "track"));
    })
    .toBe(true);

  for (const record of runtimeErrors.records) {
    expect(isDuplicate(record, "thumb") || isDuplicate(record, "track"), record.text).toBe(true);
  }
});

/**
 * Opens the slider route and acts before it hydrates: under eager hydration while the main bundle
 * is held, so Angular's early event contract replays the input; under incremental hydration once
 * the shell runs, holding the fixture's deferred chunk, so the block's queue replays it.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  act: () => Promise<void>,
  writes = "main-writes",
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/slider", info);

  if (!incremental) {
    await act();
    await expect(page.getByTestId(writes)).toHaveText("0");
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

    return;
  }

  let releaseChunk!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  let held = false;

  await page.route(
    (url) => /\.m?js$/.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      const source = await response.text();

      if (source.includes("Attach slider behavior")) {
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
  await expect(page.getByTestId(writes)).toHaveText("0");
  releaseChunk();
}

test("SL12 replay: a key and a Track press before hydration are applied once when the slider hydrates, and a press dragged and released outside the Track before then continues no drag", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await thumb(page, "main").evaluate((element: HTMLElement) => element.focus());
    await page.keyboard.press("ArrowRight");
  });
  await expect(value(page, "main")).toHaveText("41");
  await expect(page.getByTestId("main-writes")).toHaveText("1");
  await commits(page, "main", ["41/41/41"]);
  await expect(thumb(page, "main")).toBeFocused();
});

test("SL12 replay: a Track press before hydration jumps once and focuses the Thumb without a drag", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    const at = await point(page, "main", 0.75);

    await press(page, at);
    await page.mouse.up();
  });
  await expect(value(page, "main")).toHaveText("75");
  await expect(page.getByTestId("main-writes")).toHaveText("1");
  // The replayed press is the whole gesture: its write commits at once.
  await commits(page, "main", ["75/75/75"]);
  await expect(thumb(page, "main")).toBeFocused();
  await expect(root(page, "main")).not.toHaveAttribute("data-dragging");
});

test("SL12 replay: a press dragged and released outside the Track before hydration moves only to the press point, and a later unpressed hover writes nothing", async ({
  page,
}, info) => {
  let at!: Point;

  await beforeHydration(page, info, async () => {
    at = await point(page, "main", 0.25);
    await press(page, at);
    await page.mouse.move(at.box.x + at.box.width * 0.6, at.y, { steps: 4 });
    await page.mouse.move(at.box.x + at.box.width + 100, at.y, { steps: 3 });
    await page.mouse.up();
  });
  await expect(value(page, "main")).toHaveText("25");
  await expect(page.getByTestId("main-writes")).toHaveText("1");
  await commits(page, "main", ["25/25/25"]);
  await expect(root(page, "main")).not.toHaveAttribute("data-dragging");
  await page.mouse.move(at.box.x + at.box.width * 0.5, at.y, { steps: 4 });
  await page.mouse.move(at.box.x + at.box.width * 0.8, at.y, { steps: 4 });
  await expect(value(page, "main")).toHaveText("25");
  await expect(page.getByTestId("main-writes")).toHaveText("1");
  await commits(page, "main", ["25/25/25"]);
});

test("SL14: a drag commits once at its end when it wrote, a press or a drag back to the start included, and never without a write; each key that writes commits, auto-repeat included; the commit carries the value as it is, also after an external write during the drag", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  const written: number[] = [];
  const expectAll = async (): Promise<void> => {
    await commits(
      page,
      "main",
      written.map((entry) => `${entry}/${entry}/${entry}`),
    );
  };

  // Held ArrowRight: one keydown, then three auto-repeated ones.
  await thumb(page, "main").focus();
  await page.evaluate(() => {
    const record = window as unknown as { sliderRepeats: boolean[] };

    record.sliderRepeats = [];
    window.addEventListener("keydown", (event) => {
      record.sliderRepeats.push(event.repeat);
    });
  });

  // Each keydown commits while the key is still held; the keyup adds nothing.
  for (const next of [41, 42, 43, 44]) {
    await page.keyboard.down("ArrowRight");
    written.push(next);
    await expectAll();
  }

  await page.keyboard.up("ArrowRight");
  expect(
    await page.evaluate(() => (window as unknown as { sliderRepeats: boolean[] }).sliderRepeats),
  ).toEqual([false, true, true, true]);
  await expectAll();

  await page.getByTestId("main-write-40").click();
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "40");

  // A Thumb press without a move writes nothing and commits nothing.
  const anchor = await point(page, "main", 0.4);

  await press(page, anchor);
  await page.mouse.up();
  await expect(page.getByTestId("main-writes")).toHaveText("4");
  await expectAll();

  // A drag away and back to the start wrote, so it commits the start value once.
  await press(page, anchor);
  await page.mouse.move(anchor.x + 120, anchor.y, { steps: 4 });
  await expect(value(page, "main")).toHaveText("70");
  await page.mouse.move(anchor.x, anchor.y, { steps: 4 });
  await expect(value(page, "main")).toHaveText("40");
  await expectAll();
  await page.mouse.up();
  written.push(40);
  await expectAll();

  // A Track press held, then released: the commit comes at the release.
  const late = await point(page, "main", 0.75);

  await press(page, late);
  await expect(value(page, "main")).toHaveText("75");
  await expectAll();
  await page.mouse.up();
  written.push(75);
  await expectAll();

  // An external write during the drag: the release commits the value as it is.
  const sixty = await point(page, "main", 0.6);

  await press(page, sixty);
  await expect(value(page, "main")).toHaveText("60");
  await scriptClick(page, "main-write-40");
  await expect(value(page, "main")).toHaveText("40");
  await page.mouse.up();
  written.push(40);
  await expectAll();

  await press(page, sixty);
  await expect(value(page, "main")).toHaveText("60");
  await scriptClick(page, "main-write-150");
  await expect(thumb(page, "main")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByTestId("main-state")).toHaveText(/^150 100 /);
  await page.mouse.up();
  written.push(150);
  await expectAll();

  // State delivers the same commits, the drag already over inside the subscriber.
  await stateCommits(
    page,
    "main-probe",
    written.map((entry) => `${entry}/${entry}/false`),
  );
});

test("SL15: a touch drag commits once at its end; a vertical pan from the Thumb commits nothing, and one from the Track commits the press point when the browser cancels it; a touch press during a mouse drag is ignored, and the mouse release commits once", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  if (info.project.use.browserName !== "chromium") {
    info.annotations.push({
      type: "handler-check",
      description:
        "Playwright has no dragged trusted touch in Firefox or WebKit; the cancel is a dispatched pointercancel",
    });
    await recordPointer(page, "main");

    const at = await point(page, "main", 0.25);

    await press(page, at);
    await expect(value(page, "main")).toHaveText("25");
    await track(page, "main").evaluate((element) => {
      const id = Number(element.getAttribute("data-pointer-id"));

      element.dispatchEvent(
        new PointerEvent("pointercancel", { pointerId: id, isPrimary: true, bubbles: true }),
      );
    });
    await commits(page, "main", ["25/25/25"]);
    await page.mouse.move(at.box.x + at.box.width * 0.8, at.y, { steps: 3 });
    await page.mouse.up();
    await expect(value(page, "main")).toHaveText("25");
    await commits(page, "main", ["25/25/25"]);

    // A touch press on the Thumb while a mouse drag that wrote still holds its capture.
    const late = await point(page, "main", 0.75);

    await press(page, late);
    await expect(value(page, "main")).toHaveText("75");
    await thumb(page, "main").evaluate((element) => {
      for (const type of ["pointerdown", "pointerup"]) {
        element.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 99,
            pointerType: "touch",
            isPrimary: true,
            button: 0,
            bubbles: true,
          }),
        );
      }
    });
    await expect(root(page, "main")).toHaveAttribute("data-dragging", "");
    await commits(page, "main", ["25/25/25"]);
    await page.mouse.up();
    await expect(value(page, "main")).toHaveText("75");
    await commits(page, "main", ["25/25/25", "75/75/75"]);

    return;
  }

  const session = await page.context().newCDPSession(page);
  const touch = async (
    from: { x: number; y: number },
    dx: number,
    dy: number,
    held: () => Promise<void>,
  ): Promise<string[]> => {
    await track(page, "main").evaluate((element) => {
      const record = element as HTMLElement & { endings?: string[] };

      if (record.endings === undefined) {
        for (const type of ["pointerup", "pointercancel"]) {
          element.addEventListener(type, (event) => {
            if (event.isTrusted) {
              record.endings?.push(type);
            }
          });
        }
      }

      record.endings = [];
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });

    for (let step = 1; step <= 4; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from.x + (dx * step) / 4, y: from.y + (dy * step) / 4 }],
      });
    }

    await held();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    return track(page, "main").evaluate(
      (element) => (element as HTMLElement & { endings?: string[] }).endings ?? [],
    );
  };

  // Horizontal from the Thumb, at 40%: 120 px is 30; nothing commits until the finger lifts.
  const horizontal = await touch(await point(page, "main", 0.4), 120, 0, async () => {
    await expect(value(page, "main")).toHaveText("70");
    await commits(page, "main", []);
  });

  expect(horizontal).toEqual(["pointerup"]);
  await commits(page, "main", ["70/70/70"]);

  // Vertical from the Thumb, now at 70%: the browser pans, nothing is written or committed.
  await touch(await point(page, "main", 0.7), 0, 120, async () => {});
  await expect(value(page, "main")).toHaveText("70");
  await commits(page, "main", ["70/70/70"]);

  // Vertical from the Track at 25%: the press writes 25, the browser cancels the pointer, and
  // that cancel commits once, before the finger lifts.
  const vertical = await touch(await point(page, "main", 0.25), 0, 120, async () => {
    await expect(value(page, "main")).toHaveText("25");
    await commits(page, "main", ["70/70/70", "25/25/25"]);
  });

  expect(vertical).toEqual(["pointercancel"]);
  await commits(page, "main", ["70/70/70", "25/25/25"]);

  // A trusted touch tap on the Thumb while a mouse drag that wrote still holds its capture: the
  // tap is ignored, the drag goes on, and the mouse release commits once.
  const late = await point(page, "main", 0.75);

  await press(page, late);
  await expect(value(page, "main")).toHaveText("75");
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: late.x, y: late.y }],
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(root(page, "main")).toHaveAttribute("data-dragging", "");
  await commits(page, "main", ["70/70/70", "25/25/25"]);
  await page.mouse.up();
  await expect(value(page, "main")).toHaveText("75");
  await commits(page, "main", ["70/70/70", "25/25/25", "75/75/75"]);
});

test("SL16: a caller whose [(value)] setter normalizes the value doesn't change the commit's payload, which stays the Slider's value", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await thumb(page, "capped").focus();

  // Entries are payload/State/caller, read inside the handler; the caller keeps at most 40.
  await page.keyboard.press("ArrowRight");
  await commits(page, "capped", ["41/41/40"]);
  await expect(thumb(page, "capped")).toHaveAttribute("aria-valuenow", "41");
  await page.keyboard.press("ArrowRight");
  await commits(page, "capped", ["41/41/40", "42/42/40"]);
  await expect(thumb(page, "capped")).toHaveAttribute("aria-valuenow", "42");
});

/**
 * A point over a vertical Track at a fraction of its height from its bottom edge, `dx` right of
 * its middle. With `center` it first centers the Track in the viewport, so points past both ends
 * stay inside it; calls during a drag don't scroll.
 */
async function verticalPoint(
  page: Page,
  name: string,
  fraction: number,
  { center = false, dx = 0 }: { center?: boolean; dx?: number } = {},
): Promise<Point> {
  if (center) {
    await track(page, name).evaluate((element) => element.scrollIntoView({ block: "center" }));
  }

  const box = await track(page, name).boundingBox();

  expect(box).not.toBeNull();

  return {
    x: box!.x + box!.width / 2 + dx,
    y: box!.y + box!.height * (1 - fraction),
    box: box!,
  };
}

test("SL17: a vertical slider's server HTML carries data-orientation on the root and aria-orientation on the Thumb, also in right-to-left text, and eager and incremental hydration keep them", async ({
  page,
}, info) => {
  const server: Record<string, ThumbAttributes> = {};

  await fixture(page, "slider", info, async () => {
    for (const name of ["vertical", "vertical-rtl"]) {
      server[`${name}-root`] = await rootAttributes(root(page, name));
      server[`${name}-thumb`] = await thumbAttributes(thumb(page, name));
    }
  });

  for (const name of ["vertical", "vertical-rtl"]) {
    expect(server[`${name}-root`], name).toEqual({
      percent: "40%",
      disabled: null,
      dragging: null,
      orientation: "vertical",
      role: null,
    });
    expect(server[`${name}-thumb`], name).toMatchObject({
      role: "slider",
      tabindex: "0",
      "aria-valuenow": "40",
      "aria-valuemin": "0",
      "aria-valuemax": "100",
      "aria-orientation": "vertical",
      "aria-disabled": null,
    });
    expect(await rootAttributes(root(page, name)), name).toEqual(server[`${name}-root`]);
    expect(await thumbAttributes(thumb(page, name)), name).toEqual(server[`${name}-thumb`]);
  }

  await expect(page.getByTestId("vertical-state")).toHaveText("vertical");
  await expect(thumb(page, "vertical")).toHaveAccessibleName("Level");
});

test("SL18: on a vertical slider ArrowUp and ArrowRight move up and ArrowDown and ArrowLeft down, also in right-to-left text, and PageUp, PageDown, Home and End work as horizontally; each key that writes commits", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);
  await recordKeys(page);
  await thumb(page, "vertical").focus();

  await key(page, "vertical", "ArrowUp", "41", true);
  await key(page, "vertical", "ArrowRight", "42", true);
  await key(page, "vertical", "ArrowDown", "41", true);
  await key(page, "vertical", "ArrowLeft", "40", true);
  await key(page, "vertical", "PageUp", "50", true);
  await key(page, "vertical", "PageDown", "40", true);
  await key(page, "vertical", "End", "100", true);
  await expect(root(page, "vertical")).toHaveCSS("--og-slider-percent", "100%");
  await key(page, "vertical", "Home", "0", true);
  await key(page, "vertical", "ArrowLeft", "0", true);

  const written = ["41", "42", "41", "40", "50", "40", "100", "0"];

  await expect(page.getByTestId("vertical-writes")).toHaveText(String(written.length));
  await commits(
    page,
    "vertical",
    written.map((entry) => `${entry}/${entry}/${entry}`),
  );

  // Right-to-left text doesn't swap ArrowLeft and ArrowRight on a vertical slider.
  await thumb(page, "vertical-rtl").focus();
  await key(page, "vertical-rtl", "ArrowRight", "41", true);
  await key(page, "vertical-rtl", "ArrowLeft", "40", true);
  await key(page, "vertical-rtl", "ArrowUp", "41", true);
  await key(page, "vertical-rtl", "ArrowDown", "40", true);
  await commits(page, "vertical-rtl", ["41/41", "40/40", "41/41", "40/40"]);
});

test("SL19: on a vertical Track a press jumps to its height from the bottom edge, a drag follows it and clamps past both ends, a Thumb grab keeps its offset, an orientation change ends a drag and commits what it wrote, a zero-height Track writes nothing, direction doesn't matter, and a vertical touch drags while a sideways one from the Thumb writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "slider", info);

  const start = await verticalPoint(page, "vertical", 0.25, { center: true });
  const { box } = start;

  await press(page, start);
  await expect(value(page, "vertical")).toHaveText("25");
  await expect(root(page, "vertical")).toHaveAttribute("data-dragging", "");
  expect(await focusedTestId(page)).toBe("vertical-thumb");
  await page.mouse.move(start.x, box.y + box.height * 0.4, { steps: 3 });
  await expect(value(page, "vertical")).toHaveText("60");
  await page.mouse.move(start.x, box.y - 60, { steps: 3 });
  await expect(value(page, "vertical")).toHaveText("100");
  await page.mouse.move(start.x, box.y + box.height + 60, { steps: 4 });
  await expect(value(page, "vertical")).toHaveText("0");
  await commits(page, "vertical", []);
  await page.mouse.up();
  await commits(page, "vertical", ["0/0/0"]);
  await expect(root(page, "vertical")).not.toHaveAttribute("data-dragging");

  // At 0 the Thumb's center is on the Track's bottom edge: a grab 6 px above it keeps that offset.
  const bottom = box.y + box.height;
  const writesBeforeGrab = await page.getByTestId("vertical-writes").textContent();

  await press(page, { x: start.x, y: bottom - 6 });
  await expect(root(page, "vertical")).toHaveAttribute("data-dragging", "");
  await expect(page.getByTestId("vertical-writes")).toHaveText(writesBeforeGrab ?? "");
  await page.mouse.move(start.x, bottom - 46, { steps: 3 });
  await expect(value(page, "vertical")).toHaveText("10");

  // Turning horizontal ends the drag at the next change detection and commits what it wrote, so
  // a move across the old axis and the release write and commit nothing more.
  await scriptClick(page, "vertical-orientation");
  await expect(root(page, "vertical")).toHaveAttribute("data-orientation", "horizontal");
  await expect(thumb(page, "vertical")).not.toHaveAttribute("aria-orientation");
  await expect(page.getByTestId("vertical-state")).toHaveText("horizontal");
  await expect(root(page, "vertical")).not.toHaveAttribute("data-dragging");
  await commits(page, "vertical", ["0/0/0", "10/10/10"]);

  const writesAfterTurn = await page.getByTestId("vertical-writes").textContent();

  await page.mouse.move(start.x + 1, bottom - 86, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "vertical")).toHaveText("10");
  await expect(page.getByTestId("vertical-writes")).toHaveText(writesAfterTurn ?? "");
  await commits(page, "vertical", ["0/0/0", "10/10/10"]);
  await scriptClick(page, "vertical-orientation");
  await expect(root(page, "vertical")).toHaveAttribute("data-orientation", "vertical");

  // A zero-height Track: a grab on the Thumb and a move write nothing and commit nothing.
  await scriptClick(page, "vertical-collapse");
  await expect(track(page, "vertical")).toHaveCSS("block-size", "0px");

  const writesBeforeCollapse = await page.getByTestId("vertical-writes").textContent();

  const handle = await thumb(page, "vertical").boundingBox();

  expect(handle).not.toBeNull();
  await press(page, { x: handle!.x + handle!.width / 2, y: handle!.y + handle!.height / 2 });
  // The grab reached the Slider and started a drag, so the moves below hit the zero-height guard.
  await expect(root(page, "vertical")).toHaveAttribute("data-dragging", "");
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y - 40, { steps: 3 });
  await page.mouse.up();
  await expect(value(page, "vertical")).toHaveText("10");
  await expect(page.getByTestId("vertical-writes")).toHaveText(writesBeforeCollapse ?? "");
  await commits(page, "vertical", ["0/0/0", "10/10/10"]);
  await scriptClick(page, "vertical-collapse");

  // Right-to-left text: positions still run from the bottom edge.
  const rtlStart = await verticalPoint(page, "vertical-rtl", 0.25, { center: true });

  await press(page, rtlStart);
  await expect(value(page, "vertical-rtl")).toHaveText("25");
  await page.mouse.up();
  await commits(page, "vertical-rtl", ["25/25"]);

  if (info.project.use.browserName !== "chromium") {
    info.annotations.push({
      type: "handler-check",
      description: "Playwright has no dragged trusted touch in Firefox or WebKit",
    });

    return;
  }

  const session = await page.context().newCDPSession(page);
  /** A trusted touch along a path, `held` running before the finger lifts; returns the trusted endings. */
  const touch = async (
    from: { x: number; y: number },
    dx: number,
    dy: number,
    held: () => Promise<void>,
  ): Promise<string[]> => {
    await track(page, "vertical").evaluate((element) => {
      const record = element as HTMLElement & { endings?: string[] };

      if (record.endings === undefined) {
        for (const type of ["pointerup", "pointercancel"]) {
          element.addEventListener(type, (event) => {
            if (event.isTrusted) {
              record.endings?.push(type);
            }
          });
        }
      }

      record.endings = [];
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });

    for (let step = 1; step <= 4; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from.x + (dx * step) / 4, y: from.y + (dy * step) / 4 }],
      });
    }

    await held();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    return track(page, "vertical").evaluate(
      (element) => (element as HTMLElement & { endings?: string[] }).endings ?? [],
    );
  };

  // Up from the Thumb at 10%: 120 px is 30; nothing commits until the finger lifts.
  const along = await touch(
    await verticalPoint(page, "vertical", 0.1, { center: true }),
    0,
    -120,
    async () => {
      await expect(value(page, "vertical")).toHaveText("40");
      await commits(page, "vertical", ["0/0/0", "10/10/10"]);
    },
  );

  expect(along).toEqual(["pointerup"]);
  await commits(page, "vertical", ["0/0/0", "10/10/10", "40/40/40"]);

  // Sideways from the Thumb, now at 40%, inside a horizontal scroller: pan-x hands the gesture to
  // the browser, which scrolls and cancels the pointer; nothing is written or committed.
  const pan = page.getByTestId("vertical-pan");
  const scrolledBefore = await pan.evaluate((element) => element.scrollLeft);
  const across = await touch(await verticalPoint(page, "vertical", 0.4), -120, 0, async () => {});

  expect(across).toEqual(["pointercancel"]);
  expect(await pan.evaluate((element) => element.scrollLeft)).toBeGreaterThan(scrolledBefore);
  await expect(value(page, "vertical")).toHaveText("40");
  await commits(page, "vertical", ["0/0/0", "10/10/10", "40/40/40"]);
});

test("SL20 replay: ArrowRight on a right-to-left vertical slider's Thumb before hydration moves it up once when it hydrates", async ({
  page,
}, info) => {
  await beforeHydration(
    page,
    info,
    async () => {
      await thumb(page, "vertical-rtl").evaluate((element: HTMLElement) => element.focus());
      await page.keyboard.press("ArrowRight");
    },
    "vertical-rtl-writes",
  );
  await expect(value(page, "vertical-rtl")).toHaveText("41");
  await expect(page.getByTestId("vertical-rtl-writes")).toHaveText("1");
  await commits(page, "vertical-rtl", ["41/41"]);
  await expect(thumb(page, "vertical-rtl")).toBeFocused();
});

test("SL20 replay: a press on a vertical Track before hydration jumps once to its height from the bottom edge, focuses the Thumb and starts no drag", async ({
  page,
}, info) => {
  await beforeHydration(
    page,
    info,
    async () => {
      const at = await verticalPoint(page, "vertical", 0.75, { center: true });

      await press(page, at);
      await page.mouse.up();
    },
    "vertical-writes",
  );
  await expect(value(page, "vertical")).toHaveText("75");
  await expect(page.getByTestId("vertical-writes")).toHaveText("1");
  await commits(page, "vertical", ["75/75/75"]);
  await expect(thumb(page, "vertical")).toBeFocused();
  await expect(root(page, "vertical")).not.toHaveAttribute("data-dragging");
});
