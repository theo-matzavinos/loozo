import { test, expect, type ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";

type Attributes = Record<string, string | null>;

/** The fixture's browser handle, `window.colorAreaFixture`, as the lifetime and focus cases drive it. */
interface AreaWindow {
  readonly colorAreaFixture: {
    readonly lifeShown: { set(value: boolean): void };
    readonly lifeThumbShown: { set(value: boolean): void };
    readonly lifeDisabled: { set(value: boolean): void };
    readonly disableOnChange: { set(value: boolean): void };
    readonly disableDestroyOnChange: { set(value: boolean): void };
    readonly restoreOnChange: { set(value: boolean): void };
    readonly disableLiveOnCommit: { set(value: boolean): void };
    readonly removeThumbOnFocus: { set(value: boolean): void };
    readonly liveFocusArm: { set(value: "disable" | "resize" | "detach" | null): void };
    readonly lastPointerId: number | null;
    readonly pickerForm: { color(): { focusBoundControl(): void } };
    resetLife(): void;
    resetLive(): void;
  };
  lifePointerId?: number;
  captureAtDown?: boolean;
}

/** The plane at a hue: HSB's two gradient layers. */
function hsbBackground(hue: number): string {
  return (
    "linear-gradient(to top in srgb, #000, transparent), " +
    `linear-gradient(to right in srgb, #fff, hsl(${hue} 100% 50%))`
  );
}

/** The plane at a hue: HSL's two gradient layers. */
function hslBackground(hue: number): string {
  return (
    "linear-gradient(to top in srgb, #000, transparent, #fff), " +
    `linear-gradient(to right in srgb, hsl(0 0% 50%), hsl(${hue} 100% 50%))`
  );
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function areaAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => {
    const style = (element as HTMLElement).style;

    return {
      role: element.getAttribute("role"),
      x: style.getPropertyValue("--og-color-area-x"),
      y: style.getPropertyValue("--og-color-area-y"),
      color: style.getPropertyValue("--og-color"),
      background: style.getPropertyValue("--og-color-area-background"),
      disabled: element.getAttribute("data-disabled"),
      dragging: element.getAttribute("data-dragging"),
      labelledby: element.getAttribute("aria-labelledby"),
      describedby: element.getAttribute("aria-describedby"),
    };
  });
}

async function sliderAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => {
    const names = [
      "role",
      "tabindex",
      "aria-valuenow",
      "aria-valuemin",
      "aria-valuemax",
      "aria-valuetext",
      "aria-orientation",
      "aria-disabled",
      "aria-readonly",
      "aria-invalid",
      "aria-labelledby",
    ];
    const attributes: Attributes = {};

    for (const name of names) {
      attributes[name] = element.getAttribute(name);
    }

    return attributes;
  });
}

/**
 * A point on an area at fractions of its width from its left edge and of its height from its
 * bottom edge, as whole CSS pixels, since Gecko floors pointer coordinates to them: 0 and 1 land on
 * the pixel just inside the edge, at most a quarter unit from it on a 400 px area.
 */
async function point(
  page: Page,
  testId: string,
  fx: number,
  fy: number,
): Promise<{ x: number; y: number }> {
  // Every edge pixel must be inside the viewport, which a partly visible element's isn't.
  await out(page, testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const isInside =
      rect.top >= 0 && rect.left >= 0 && rect.bottom < innerHeight && rect.right < innerWidth;

    if (!isInside) {
      element.scrollIntoView({ block: "center", inline: "center" });
    }
  });

  const box = await out(page, testId).boundingBox();

  expect(box).not.toBeNull();

  const isEdge = fx <= 0 || fx >= 1 || fy <= 0 || fy >= 1;

  // Engines snap a fractionally placed box to device pixels, which moves its edge rows.
  if (isEdge) {
    expect(box!.x % 1, `${testId} on whole pixels`).toBe(0);
    expect(box!.y % 1, `${testId} on whole pixels`).toBe(0);
  }

  const left = box!.x;
  const right = box!.x + box!.width;
  const top = box!.y;
  const bottom = box!.y + box!.height;
  let x = Math.round(left + box!.width * fx);
  let y = Math.round(bottom - box!.height * fy);

  if (fx <= 0) {
    x = Math.ceil(left);
  } else if (fx >= 1) {
    x = Math.ceil(right) - 1;
  }

  if (fy <= 0) {
    y = Math.ceil(bottom) - 1;
  } else if (fy >= 1) {
    y = Math.ceil(top);
  }

  return { x, y };
}

async function down(page: Page, testId: string, fx: number, fy: number): Promise<void> {
  const at = await point(page, testId, fx, fy);

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
}

async function moveTo(page: Page, testId: string, fx: number, fy: number): Promise<void> {
  const at = await point(page, testId, fx, fy);

  await page.mouse.move(at.x, at.y);
}

async function press(page: Page, testId: string, fx: number, fy: number): Promise<void> {
  await down(page, testId, fx, fy);
  await page.mouse.up();
}

async function commits(page: Page, name: string, entries: string[]): Promise<void> {
  await expect(out(page, `${name}-commits`), `${name} commits`).toHaveText(entries.join(" "));
}

/** Presses keys on the focused axis slider and expects the value after each. */
async function keys(page: Page, name: string, steps: [string, string][]): Promise<void> {
  for (const [key, expected] of steps) {
    await page.keyboard.press(key);
    await expect(out(page, `${name}-value`), key).toHaveText(expected);
  }
}

async function focus(locator: Locator): Promise<void> {
  await locator.evaluate((element: HTMLElement) => element.focus());
}

async function lifeLog(page: Page, entries: string[]): Promise<void> {
  await expect(out(page, "life-log")).toHaveText(entries.join(" "));
}

/** Whether an area holds the capture of the pointer the last press recorded; fails without one. */
async function captured(page: Page, testId: string): Promise<boolean> {
  return out(page, testId).evaluate((element) => {
    const pointerId = (window as unknown as AreaWindow).lifePointerId;

    if (pointerId === undefined) {
      throw new Error("no press recorded a pointer ID");
    }

    return element.hasPointerCapture(pointerId);
  });
}

/**
 * Records, as the next pointerdown finishes dispatching and before any render, whether the element
 * holds that pointer's capture.
 */
async function recordCaptureAtDown(page: Page, testId: string): Promise<void> {
  await out(page, testId).evaluate((element) => {
    const target = window as unknown as AreaWindow;

    target.captureAtDown = undefined;
    element.ownerDocument.addEventListener(
      "pointerdown",
      (event) => {
        target.captureAtDown = element.hasPointerCapture(event.pointerId);
      },
      { once: true },
    );
  });
}

async function captureAtDown(page: Page): Promise<boolean | undefined> {
  return page.evaluate(() => (window as unknown as AreaWindow).captureAtDown);
}

/** The duplicate-axis error, through `ErrorHandler`. */
function isDuplicateAxis(record: ErrorRecord): boolean {
  const message = "ogColorArea supports only one mounted x slider.";

  if (record.text.includes(message)) {
    return true;
  }

  for (const argument of record.arguments ?? []) {
    if (
      typeof argument === "object" &&
      argument !== null &&
      "message" in argument &&
      argument.message === message
    ) {
      return true;
    }
  }

  return false;
}

/** Resets the lifetime area and records its pointer's ID on every press. */
async function resetLife(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as unknown as AreaWindow;

    target.colorAreaFixture.resetLife();
    document.addEventListener(
      "pointerdown",
      (event) => {
        target.lifePointerId = event.pointerId;
      },
      { capture: true },
    );
  });
  await lifeLog(page, []);
  await expect(out(page, "life-value")).toHaveText("hsb(210 70% 40%)");
}

test("CP25: server HTML carries each area's group role, position, display colour and plane and each axis slider's range, value, text and tab stop, in HSB and HSL, and eager and incremental hydration keep them", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const areas = ["standalone", "hsl"];
  const sliders = ["standalone-x", "standalone-y", "hsl-x", "hsl-y"];

  await fixture(page, "color-area", info, async () => {
    for (const name of areas) {
      server[name] = await areaAttributes(out(page, name));
    }

    for (const name of sliders) {
      server[name] = await sliderAttributes(out(page, name));
    }
  });

  expect(server["standalone"]).toEqual({
    role: "group",
    x: "70%",
    y: "40%",
    color: "rgb(31 66 102)",
    background: hsbBackground(210),
    disabled: null,
    dragging: null,
    labelledby: "standalone-label",
    describedby: "standalone-description",
  });
  expect(server["hsl"]).toEqual({
    role: "group",
    x: "80%",
    y: "50%",
    color: "rgb(26 128 230)",
    background: hslBackground(210),
    disabled: null,
    dragging: null,
    labelledby: null,
    describedby: null,
  });

  const slider = {
    role: "slider",
    tabindex: "0",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "aria-disabled": null,
    "aria-readonly": null,
    "aria-invalid": null,
    "aria-labelledby": null,
  };

  expect(server["standalone-x"]).toEqual({
    ...slider,
    "aria-valuenow": "70",
    "aria-valuetext": "70%",
    "aria-orientation": null,
  });
  expect(server["standalone-y"]).toEqual({
    ...slider,
    "aria-valuenow": "40",
    "aria-valuetext": "40%",
    "aria-orientation": "vertical",
  });
  expect(server["hsl-x"]).toEqual({
    ...slider,
    "aria-valuenow": "80",
    "aria-valuetext": "80%",
    "aria-orientation": null,
  });
  expect(server["hsl-y"]).toEqual({
    ...slider,
    "aria-valuenow": "50",
    "aria-valuetext": "50%",
    "aria-orientation": "vertical",
  });

  for (const name of areas) {
    expect(await areaAttributes(out(page, name)), name).toEqual(server[name]);
  }

  for (const name of sliders) {
    expect(await sliderAttributes(out(page, name)), name).toEqual(server[name]);
  }

  await expect(out(page, "standalone")).toHaveAccessibleName("Accent");
  await expect(out(page, "standalone-x")).toHaveAccessibleName("Saturation");
  await expect(out(page, "standalone-y")).toHaveAccessibleName("Brightness");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-x", "70");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-y", "40");
});

test("CP26: a press jumps both channels to the pointer in one change and a drag follows it, committing once on release with State dragging already false; releasing the primary button while the secondary is held ends the drag with one commit; an area with no width writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await down(page, "standalone", 0.3, 0.7);
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 30% 70%)");
  await expect(out(page, "standalone-changes")).toHaveText("hsb(210 30% 70%)");
  await expect(out(page, "standalone")).toHaveAttribute("data-dragging", "");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-dragging", "true");
  await expect(out(page, "standalone-x")).toBeFocused();
  await moveTo(page, "standalone", 0.45, 0.75);
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 45% 75%)");
  await expect(out(page, "standalone-changes")).toHaveText("hsb(210 30% 70%) hsb(210 45% 75%)");
  await commits(page, "standalone", []);
  await page.mouse.up();
  await commits(page, "standalone", ["hsb(210 45% 75%)/hsb(210 45% 75%)"]);
  await expect(out(page, "standalone-dragging-at-commit")).toHaveText("false");
  await expect(out(page, "standalone")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-dragging", "false");

  // Releasing the primary button while the secondary is held sends no pointerup: the move that
  // reports the release ends the drag with one commit, and later moves write nothing.
  await down(page, "standalone", 0.2, 0.5);
  await page.mouse.down({ button: "right" });
  await moveTo(page, "standalone", 0.3, 0.5);
  await expect(out(page, "standalone")).toHaveAttribute("data-dragging", "");
  await page.mouse.up();
  await expect(out(page, "standalone")).not.toHaveAttribute("data-dragging");
  await commits(page, "standalone", [
    "hsb(210 45% 75%)/hsb(210 45% 75%)",
    "hsb(210 30% 50%)/hsb(210 30% 50%)",
  ]);
  await moveTo(page, "standalone", 0.6, 0.5);
  await page.mouse.up({ button: "right" });
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 30% 50%)");
  await commits(page, "standalone", [
    "hsb(210 45% 75%)/hsb(210 45% 75%)",
    "hsb(210 30% 50%)/hsb(210 30% 50%)",
  ]);

  await press(page, "zero-hit", 0.3, 0.7);
  await expect(out(page, "zero-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "zero", []);
});

test("CP27: a press on the Thumb grabs it, keeping its offset through a drag, and writes nothing until the pointer moves", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);

  const box = await out(page, "standalone-thumb").boundingBox();

  expect(box).not.toBeNull();

  const centre = {
    x: Math.round(box!.x + box!.width / 2),
    y: Math.round(box!.y + box!.height / 2),
  };

  await page.mouse.move(centre.x + 4, centre.y - 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(out(page, "standalone-x")).toBeFocused();
  await expect(out(page, "standalone-changes")).toHaveText("");
  await commits(page, "standalone", []);

  await page.mouse.down();
  await expect(out(page, "standalone-changes")).toHaveText("");
  await page.mouse.move(centre.x + 44, centre.y - 22);
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 80% 45%)");
  await page.mouse.up();
  await expect(out(page, "standalone-changes")).toHaveText("hsb(210 80% 45%)");
  await commits(page, "standalone", ["hsb(210 80% 45%)/hsb(210 80% 45%)"]);
});

test("CP28: each axis slider's arrow keys edit its own axis only, raising on ArrowRight and ArrowUp, one commit per writing key with its default prevented, and Tab visits x, y, then the next control", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "standalone-before").focus();
  await page.keyboard.press("Tab");
  await expect(out(page, "standalone-x")).toBeFocused();
  await keys(page, "standalone", [
    ["ArrowRight", "hsb(210 71% 40%)"],
    ["ArrowUp", "hsb(210 72% 40%)"],
    ["ArrowLeft", "hsb(210 71% 40%)"],
    ["ArrowDown", "hsb(210 70% 40%)"],
  ]);
  await expect(out(page, "standalone-x")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(out(page, "standalone-y")).toBeFocused();
  await keys(page, "standalone", [
    ["ArrowUp", "hsb(210 70% 41%)"],
    ["ArrowRight", "hsb(210 70% 42%)"],
    ["ArrowDown", "hsb(210 70% 41%)"],
    ["ArrowLeft", "hsb(210 70% 40%)"],
  ]);
  await expect(out(page, "standalone-y")).toBeFocused();
  await commits(page, "standalone", [
    "hsb(210 71% 40%)/hsb(210 71% 40%)",
    "hsb(210 72% 40%)/hsb(210 72% 40%)",
    "hsb(210 71% 40%)/hsb(210 71% 40%)",
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
    "hsb(210 70% 41%)/hsb(210 70% 41%)",
    "hsb(210 70% 42%)/hsb(210 70% 42%)",
    "hsb(210 70% 41%)/hsb(210 70% 41%)",
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
  ]);
  // The four arrows on each axis are handled; Tab, which moved focus from x to y, is not.
  await expect(out(page, "defaults")).toHaveText(
    [...Array(4).fill("key:live:true"), "key:live:false", ...Array(4).fill("key:live:true")].join(
      " ",
    ),
  );
  await page.keyboard.press("Tab");
  await expect(out(page, "standalone-after")).toBeFocused();
});

test("CP28: a composer's replacement Options win: a factory area edits its replacement in HSL and ignores its decoy inputs, and an existing-Options axis slider edits y whatever its exposed axis", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await expect(out(page, "factory-value")).toHaveText("rgb(255 0 0)");
  await expect(out(page, "factory-x")).toHaveAttribute("aria-valuenow", "100");
  await expect(out(page, "factory-y")).toHaveAttribute("aria-valuenow", "50");
  await expect(out(page, "factory-x")).toHaveAttribute("aria-valuetext", "saturation 100 in hsl");
  await expect(out(page, "factory-y")).toHaveAttribute("aria-valuetext", "lightness 50 in hsl");
  await focus(out(page, "factory-y"));
  await keys(page, "factory", [["ArrowRight", "hsl(0 100% 51%)"]]);
  await expect(out(page, "factory-y")).toHaveAttribute("aria-valuetext", "lightness 51 in hsl");
  await commits(page, "factory", ["hsl(0 100% 51%)/hsl(0 100% 51%)"]);
  await out(page, "factory-toggle-disabled").click();
  await expect(out(page, "factory")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "factory-x")).toHaveAttribute("aria-disabled", "true");

  await expect(out(page, "existing-axis")).toHaveAttribute("aria-orientation", "vertical");
  await expect(out(page, "existing-axis")).toHaveAttribute("aria-valuenow", "40");
  await focus(out(page, "existing-axis"));
  await keys(page, "existing", [["ArrowRight", "hsb(210 70% 41%)"]]);
  await expect(out(page, "existing-x")).toHaveAttribute("aria-valuenow", "70");
  await focus(out(page, "existing-x"));
  await keys(page, "existing", [["ArrowRight", "hsb(210 71% 41%)"]]);
  await commits(page, "existing", [
    "hsb(210 70% 41%)/hsb(210 70% 41%)",
    "hsb(210 71% 41%)/hsb(210 71% 41%)",
  ]);
  await out(page, "standalone-focus").click();
  await expect(out(page, "standalone-x")).toBeFocused();
});

test("CP28: a second x slider in one area fails when it registers and handles no key", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "dup-show").click();
  await expect.poll(() => runtimeErrors.records.some(isDuplicateAxis)).toBe(true);
  // The failed registration leaves the slider without its bindings, so no tab stop: the keys are
  // dispatched.
  await out(page, "dup-x").evaluate((element) => {
    for (const key of ["ArrowRight", "End"]) {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
  });
  await expect(out(page, "dup-value")).toHaveText("hsb(210 70% 40%)");
  runtimeErrors.expectExactly([{ description: "duplicate x slider", matches: isDuplicateAxis }]);
});

test("CP29: Page keys move a tenth of the range to the grid, Home and End go to the ends and write nothing there again, arrows from an off-grid or converted value land on the grid, and modified keys are ignored", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "standalone-off-grid").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "35.4");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowRight", "hsb(210 36% 40%)"]]);
  await out(page, "standalone-off-grid").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "35.4");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowLeft", "hsb(210 35% 40%)"]]);
  await out(page, "standalone-half").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "35.5");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["PageDown", "hsb(210 26% 40%)"]]);
  await out(page, "standalone-half").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "35.5");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [
    ["PageUp", "hsb(210 46% 40%)"],
    ["Home", "hsb(210 0% 40%)"],
    ["Home", "hsb(210 0% 40%)"],
    ["End", "hsb(210 100% 40%)"],
    ["End", "hsb(210 100% 40%)"],
    ["PageUp", "hsb(210 100% 40%)"],
  ]);
  await out(page, "standalone-converted").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "75");
  await expect(out(page, "standalone-y")).toHaveAttribute("aria-valuenow", "80");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowLeft", "hsb(0 74% 80%)"]]);
  await out(page, "standalone-converted").click();
  await expect(out(page, "standalone-y")).toHaveAttribute("aria-valuenow", "80");
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "75");
  await focus(out(page, "standalone-y"));
  await keys(page, "standalone", [
    ["ArrowUp", "hsb(0 75% 81%)"],
    ["Shift+ArrowUp", "hsb(0 75% 81%)"],
    ["Alt+ArrowUp", "hsb(0 75% 81%)"],
    ["Control+ArrowUp", "hsb(0 75% 81%)"],
    ["Meta+ArrowUp", "hsb(0 75% 81%)"],
  ]);
  // The y key keeps x as the conversion held it, unrounded, now read exactly in the area's space.
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "75.00000000000001");
  // A key on that residue steps from the whole value it rounds to: one press reaches 74.
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowLeft", "hsb(0 74% 81%)"]]);
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "74");
  // And an x key keeps y: rgb(30.6 0 0) converts to brightness 12.000000000000002.
  await out(page, "standalone-dim").click();
  await expect(out(page, "standalone-y")).toHaveAttribute("aria-valuenow", "12");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowLeft", "hsb(0 99% 12%)"]]);
  await expect(out(page, "standalone-y")).toHaveAttribute("aria-valuenow", "12.000000000000002");
  await focus(out(page, "standalone-y"));
  await keys(page, "standalone", [["ArrowDown", "hsb(0 99% 11%)"]]);
  await commits(page, "standalone", [
    "hsb(210 36% 40%)/hsb(210 36% 40%)",
    "hsb(210 35% 40%)/hsb(210 35% 40%)",
    "hsb(210 26% 40%)/hsb(210 26% 40%)",
    "hsb(210 46% 40%)/hsb(210 46% 40%)",
    "hsb(210 0% 40%)/hsb(210 0% 40%)",
    "hsb(210 100% 40%)/hsb(210 100% 40%)",
    "hsb(0 74% 80%)/hsb(0 74% 80%)",
    "hsb(0 75% 81%)/hsb(0 75% 81%)",
    "hsb(0 74% 81%)/hsb(0 74% 81%)",
    "hsb(0 99% 12%)/hsb(0 99% 12%)",
    "hsb(0 99% 11%)/hsb(0 99% 11%)",
  ]);
});

test("CP30: under right to left the axes stay physical: ArrowRight raises saturation and a press near the right edge writes a high one, over the same plane", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await focus(out(page, "rtl-x"));
  await keys(page, "rtl", [["ArrowRight", "hsb(210 41% 60%)"]]);
  await press(page, "rtl", 0.95, 0.6);
  await expect(out(page, "rtl-value")).toHaveText("hsb(210 95% 60%)");
  await commits(page, "rtl", [
    "hsb(210 41% 60%)/hsb(210 41% 60%)",
    "hsb(210 95% 60%)/hsb(210 95% 60%)",
  ]);
  expect((await areaAttributes(out(page, "rtl")))["background"]).toBe(hsbBackground(210));
});

test("CP31: readonly and disabled rules stop every edit, standalone and in a picker; a readonly press only focuses, disabled removes both tab stops, and a reset moves the area without a commit", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "standalone-toggle-readonly").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-readonly", "true");
  await expect(out(page, "standalone-y")).toHaveAttribute("aria-readonly", "true");
  await press(page, "standalone", 0.3, 0.7);
  await expect(out(page, "standalone-x")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await out(page, "standalone-toggle-readonly").click();
  await expect(out(page, "standalone-x")).not.toHaveAttribute("aria-readonly");
  await out(page, "standalone-toggle-disabled").click();
  await expect(out(page, "standalone")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-disabled", "true");

  for (const axis of ["standalone-x", "standalone-y"]) {
    await expect(out(page, axis)).toHaveAttribute("aria-disabled", "true");
    await expect(out(page, axis)).not.toHaveAttribute("tabindex");
  }

  await out(page, "standalone-before").focus();
  await press(page, "standalone", 0.3, 0.7);
  await expect(out(page, "standalone-x")).not.toBeFocused();
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "standalone", []);
  await out(page, "standalone-toggle-disabled").click();
  await expect(out(page, "standalone-x")).toHaveAttribute("tabindex", "0");
  await focus(out(page, "standalone-x"));
  await keys(page, "standalone", [["ArrowRight", "hsb(210 71% 40%)"]]);
  await out(page, "standalone-reset").click();
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 70% 40%)");
  await expect(out(page, "standalone-x")).toHaveAttribute("aria-valuenow", "70");
  await expect(out(page, "standalone-touched")).toHaveText("false");
  await commits(page, "standalone", ["hsb(210 71% 40%)/hsb(210 71% 40%)"]);

  await out(page, "picker-toggle-readonly").click();
  await expect(out(page, "picker-x")).toHaveAttribute("aria-readonly", "true");
  await expect(out(page, "picker-y")).toHaveAttribute("aria-readonly", "true");
  await focus(out(page, "picker-x"));
  await page.keyboard.press("ArrowRight");
  await press(page, "picker-area", 0.3, 0.7);
  await out(page, "picker-toggle-readonly").click();
  await out(page, "picker-toggle-disabled").click();
  await expect(out(page, "picker-area")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "picker-x")).toHaveAttribute("aria-disabled", "true");
  await expect(out(page, "picker-y")).not.toHaveAttribute("tabindex");
  await press(page, "picker-area", 0.3, 0.7);
  await out(page, "picker-toggle-disabled").click();
  await expect(out(page, "picker-x")).toHaveAttribute("tabindex", "0");
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "picker", []);

  // The area's own disabled inside an enabled picker: no key or press reaches it, while the hue
  // slider still edits. The key is dispatched, since a disabled slider takes no focus.
  await out(page, "picker-toggle-area-disabled").click();
  await expect(out(page, "picker-area")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "picker")).not.toHaveAttribute("data-disabled");
  await expect(out(page, "picker-x")).toHaveAttribute("aria-disabled", "true");
  await expect(out(page, "picker-x")).not.toHaveAttribute("tabindex");
  await out(page, "picker-x").evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
    );
  });
  await press(page, "picker-area", 0.3, 0.7);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await focus(out(page, "picker-hue-thumb"));
  await keys(page, "picker", [["ArrowRight", "hsb(211 70% 40%)"]]);
  await commits(page, "picker", ["hsb(211 70% 40%)/hsb(211 70% 40%)"]);
});

test("CP32: a standalone area is its Field's group: the Labels name it, the Description and a later Error describe it, and after touch its axis sliders are invalid while each keeps its own name; in a picker the picker is the Field's control", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await expect(out(page, "standalone")).toHaveAccessibleName("Accent");
  await expect(out(page, "standalone")).toHaveAccessibleDescription("Pick an accent.");
  await out(page, "standalone-second-label").click();
  await expect(out(page, "standalone")).toHaveAttribute(
    "aria-labelledby",
    "standalone-label standalone-second-label",
  );
  await out(page, "standalone-null").click();
  await expect(out(page, "standalone-x")).not.toHaveAttribute("aria-invalid");
  await focus(out(page, "standalone-x"));
  await out(page, "standalone-after").focus();
  await expect(out(page, "standalone-touched")).toHaveText("true");

  for (const axis of ["standalone-x", "standalone-y"]) {
    await expect(out(page, axis)).toHaveAttribute("aria-invalid", "true");
    await expect(out(page, axis)).not.toHaveAttribute("aria-labelledby");
    await expect(out(page, axis)).not.toHaveAttribute("aria-describedby");
  }

  await expect(out(page, "standalone-x")).toHaveAccessibleName("Saturation");
  await expect(out(page, "standalone")).toHaveAttribute(
    "aria-describedby",
    "standalone-description standalone-error",
  );
  await out(page, "standalone-reset").click();
  await expect(out(page, "standalone-x")).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "standalone")).toHaveAttribute(
    "aria-describedby",
    "standalone-description",
  );

  await expect(out(page, "picker")).toHaveAccessibleName("Brand");
  await expect(out(page, "picker-area")).not.toHaveAttribute("aria-labelledby");
  await expect(out(page, "picker-area")).not.toHaveAttribute("aria-describedby");
  await expect(out(page, "picker-x")).not.toHaveAttribute("aria-invalid");
  await out(page, "picker-null").click();
  await focus(out(page, "picker-x"));
  await out(page, "picker-after").focus();
  await expect(out(page, "picker-touches")).toHaveText("1");

  for (const axis of ["picker-x", "picker-y"]) {
    await expect(out(page, axis)).toHaveAttribute("aria-invalid", "true");
  }

  await expect(out(page, "picker")).toHaveAttribute("aria-labelledby", "picker-label");
  await expect(out(page, "picker-area")).not.toHaveAttribute("aria-labelledby");
  await out(page, "picker-reset").click();
  await expect(out(page, "picker-x")).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "picker-y")).not.toHaveAttribute("aria-invalid");
});

test("CP32: an area's aria-readonly follows its bound field, so a readonly the server rendered is removed once hydration clears it; an unbound area keeps an axis slider's authored attributes", async ({
  page,
}, info) => {
  const serverReadonly: (string | null)[] = [];

  await fixture(page, "color-area", info, async () => {
    serverReadonly.push(await out(page, "server-x").getAttribute("aria-readonly"));
    serverReadonly.push(await out(page, "server-y").getAttribute("aria-readonly"));
  });
  expect(serverReadonly).toEqual(["true", "true"]);
  await expect(out(page, "server-x")).not.toHaveAttribute("aria-readonly");
  await expect(out(page, "server-y")).not.toHaveAttribute("aria-readonly");
  await focus(out(page, "server-x"));
  await keys(page, "server", [["ArrowRight", "hsb(210 71% 40%)"]]);
  await expect(out(page, "authored-x")).toHaveAttribute("aria-readonly", "true");
  await expect(out(page, "authored-x")).toHaveAttribute("aria-invalid", "true");
});

/**
 * Opens the area route and acts before it hydrates: under eager hydration while the main bundle
 * is held, so Angular's early event contract replays the input; under incremental hydration once
 * the shell runs, holding the fixture's deferred chunk, so the block's queue replays it.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  act: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/color-area", info);

  if (!incremental) {
    await act();
    await expect(out(page, "standalone-value")).toHaveText("hsb(210 70% 40%)");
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

      if (source.includes("Attach colour area behavior")) {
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
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 70% 40%)");
  releaseChunk();
}

test("CP33 replay: a key on an axis slider before hydration is applied once and commits once, without its default prevented", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await focus(out(page, "standalone-x"));
    await page.keyboard.press("ArrowRight");
  });
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 71% 40%)");
  await commits(page, "standalone", ["hsb(210 71% 40%)/hsb(210 71% 40%)"]);
  await expect(out(page, "defaults")).toHaveText("key:replayed:false");
  await expect(out(page, "standalone-x")).toBeFocused();
});

test("CP33 replay: a press, move and release before hydration apply the press once, commit once without a drag or capture, and an unpressed move afterwards writes nothing; under incremental hydration, a pointer crossing a dormant area requests no chunk", async ({
  page,
}, info) => {
  if (info.project.metadata.hydration === "incremental") {
    // Moving over the dormant area, without pressing, leaves its block dormant.
    const release = await bootstrapHeld(page, "/color-area", info);
    let scripts = 0;

    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    page.on("request", (request) => {
      if (request.resourceType() === "script") {
        scripts += 1;
      }
    });
    await moveTo(page, "standalone", 0.1, 0.5);
    await moveTo(page, "standalone", 0.9, 0.5);
    await moveTo(page, "standalone", 0.5, 0.1);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(scripts, "no chunk for a hover").toBe(0);
    await expect(page.locator("acceptance-color-area-fixture")).not.toHaveAttribute(
      "data-client-rendered",
      /.*/,
    );
    await page.goto("about:blank");
  }

  await beforeHydration(page, info, async () => {
    await down(page, "standalone", 0.3, 0.7);
    await moveTo(page, "standalone", 0.5, 0.5);
    await page.mouse.up();
  });
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 30% 70%)");
  await commits(page, "standalone", ["hsb(210 30% 70%)/hsb(210 30% 70%)"]);
  await expect(out(page, "defaults")).toHaveText("press:replayed:false");
  await expect(out(page, "standalone-x")).toBeFocused();
  await expect(out(page, "standalone")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "standalone-state")).toHaveAttribute("data-dragging", "false");
  const pointerId = await page.evaluate(
    () => (window as unknown as AreaWindow).colorAreaFixture.lastPointerId,
  );

  expect(pointerId).not.toBeNull();
  expect(
    await out(page, "standalone").evaluate(
      (element, id) => element.hasPointerCapture(id),
      pointerId!,
    ),
  ).toBe(false);
  await moveTo(page, "standalone", 0.8, 0.2);
  await moveTo(page, "standalone", 0.6, 0.3);
  await expect(out(page, "standalone-changes")).toHaveText("hsb(210 30% 70%)");
  await commits(page, "standalone", ["hsb(210 30% 70%)/hsb(210 30% 70%)"]);
});

test("CP33 replay: a press before hydration at a null area's zero point keeps it null and commits nothing", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await press(page, "nullable", 0, 0);
  });
  await expect(out(page, "nullable-x")).toBeFocused();
  await expect(out(page, "nullable-value")).toHaveText("null");
  await commits(page, "nullable", []);
});

test("CP34: a drag ends without a commit when its area or Thumb is destroyed, and with one commit when it is cancelled, loses capture or is disabled after writing", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);

  const drag = async (): Promise<void> => {
    await down(page, "life", 0.3, 0.7);
    await moveTo(page, "life", 0.4, 0.7);
    await lifeLog(page, ["change:hsb(210 30% 70%)", "change:hsb(210 40% 70%)"]);
    expect(await captured(page, "life")).toBe(true);
  };
  const changes = ["change:hsb(210 30% 70%)", "change:hsb(210 40% 70%)"];

  // The area destroyed mid-drag.
  await resetLife(page);
  await drag();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.lifeShown.set(false),
  );
  await expect(out(page, "life")).toHaveCount(0);
  await page.mouse.up();
  await lifeLog(page, changes);

  // The Thumb destroyed mid-drag.
  await resetLife(page);
  await drag();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.lifeThumbShown.set(false),
  );
  await expect(out(page, "life-thumb")).toHaveCount(0);
  await expect(out(page, "life")).not.toHaveAttribute("data-dragging");
  expect(await captured(page, "life")).toBe(false);
  await moveTo(page, "life", 0.5, 0.7);
  await page.mouse.up();
  await lifeLog(page, changes);

  // Capture lost mid-drag; the loss arrives by the pointer's next event at the latest.
  await resetLife(page);
  await drag();
  await out(page, "life").evaluate((element) => {
    element.releasePointerCapture((window as unknown as AreaWindow).lifePointerId!);
  });
  await moveTo(page, "life", 0.5, 0.7);
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);
  await page.mouse.up();
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);

  // Cancelled mid-drag.
  await resetLife(page);
  await drag();
  await out(page, "life").evaluate((element) => {
    const pointerId = (window as unknown as AreaWindow).lifePointerId!;

    element.dispatchEvent(new PointerEvent("pointercancel", { pointerId, bubbles: true }));
  });
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);
  expect(await captured(page, "life")).toBe(false);
  await moveTo(page, "life", 0.5, 0.7);
  await page.mouse.up();
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);

  // The drag's own pointer pressed again, its release unseen: the drag ends with its commit
  // first, then the press starts a drag of its own that commits once.
  await resetLife(page);
  await drag();

  const again = await point(page, "life", 0.6, 0.7);

  await out(page, "life").evaluate((element, { x, y }) => {
    element.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: (window as unknown as AreaWindow).lifePointerId!,
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, again);
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)", "change:hsb(210 60% 70%)"]);
  await page.mouse.up();
  await lifeLog(page, [
    ...changes,
    "commit:hsb(210 40% 70%)",
    "change:hsb(210 60% 70%)",
    "commit:hsb(210 60% 70%)",
  ]);

  // Disabled mid-drag.
  await resetLife(page);
  await drag();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.lifeDisabled.set(true),
  );
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);
  await expect(out(page, "life")).toHaveAttribute("data-disabled", "");
  await moveTo(page, "life", 0.5, 0.7);
  await page.mouse.up();
  await lifeLog(page, [...changes, "commit:hsb(210 40% 70%)"]);
});

test("CP34: handlers inside a gesture: one that disables on the first change still gets one commit after it, one that also destroys the area gets none, one that restores the colour gets one carrying it, and a press after a lost capture yields to a commit handler that disables the area", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);

  // Disable and render inside the first change of a press.
  await resetLife(page);
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.disableOnChange.set(true),
  );
  await down(page, "life", 0.3, 0.7);
  await lifeLog(page, [
    "change:hsb(210 30% 70%)",
    "handled:hsb(210 30% 70%)",
    "commit:hsb(210 30% 70%)",
  ]);
  await moveTo(page, "life", 0.5, 0.7);
  await page.mouse.up();
  await lifeLog(page, [
    "change:hsb(210 30% 70%)",
    "handled:hsb(210 30% 70%)",
    "commit:hsb(210 30% 70%)",
  ]);

  // Disable, then destroy the area, inside the first change: the queued commit is dropped.
  await resetLife(page);
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.disableDestroyOnChange.set(true),
  );
  await down(page, "life", 0.3, 0.7);
  await expect(out(page, "life")).toHaveCount(0);
  await page.mouse.up();
  await lifeLog(page, ["change:hsb(210 30% 70%)", "handled:hsb(210 30% 70%)"]);

  // Restore the previous colour inside a key's change.
  await resetLife(page);
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.restoreOnChange.set(true),
  );
  await focus(out(page, "life-x"));
  await page.keyboard.press("ArrowRight");
  await lifeLog(page, [
    "change:hsb(210 71% 40%)",
    "change:hsb(210 70% 40%)",
    "handled:hsb(210 71% 40%)",
    "commit:hsb(210 70% 40%)",
  ]);
  await expect(out(page, "life-value")).toHaveText("hsb(210 70% 40%)");

  // A drag whose capture is gone before its loss arrives, then another pointer's press: the drag
  // commits first, and its handler disables the live area through its Options without rendering,
  // so its tab stops are still there, and the press yields: it neither focuses nor writes.
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.disableLiveOnCommit.set(true),
  );
  await down(page, "live", 0.3, 0.7);
  await moveTo(page, "live", 0.4, 0.7);
  await out(page, "life-outside").focus();

  const at = await point(page, "live", 0.6, 0.5);

  await out(page, "live").evaluate((element, { x, y }) => {
    const pointerId = (window as unknown as AreaWindow).lifePointerId!;

    element.releasePointerCapture(pointerId);
    element.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: pointerId + 1,
        isPrimary: true,
        button: 0,
        buttons: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, at);
  await commits(page, "live", ["hsb(210 40% 70%)/hsb(210 40% 70%)"]);
  await expect(out(page, "life-outside")).toBeFocused();
  await expect(out(page, "live")).toHaveAttribute("data-disabled", "");
  await page.mouse.up();
  await expect(out(page, "live-value")).toHaveText("hsb(210 40% 70%)");
});

test("CP34: in a picker, a first change whose handler removes only the area, from a key or a press, commits nothing on the surviving picker, and the area's silent State valueCommit completes", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "picker-arm-remove").click();
  await focus(out(page, "picker-x"));
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "picker-area")).toHaveCount(0);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 71% 40%)");
  await expect(out(page, "picker-area-events")).toHaveText("complete");

  await out(page, "picker-toggle-area").click();
  await expect(out(page, "picker-area")).toHaveCount(1);
  await out(page, "picker-arm-remove").click();
  await down(page, "picker-area", 0.3, 0.7);
  await expect(out(page, "picker-area")).toHaveCount(0);
  await page.mouse.up();
  await expect(out(page, "picker-value")).toHaveText("hsb(210 30% 70%)");
  await expect(out(page, "picker-area-events")).toHaveText("complete complete");
  await commits(page, "picker", []);

  // Disabled, rendered and then removed inside the press's first change: the disable queues the
  // drag's commit, the removal drops it, and the picker, still mounted, commits its next edit.
  await out(page, "picker-toggle-area").click();
  await expect(out(page, "picker-area")).toHaveCount(1);
  await out(page, "picker-arm-disable-remove").click();
  await down(page, "picker-area", 0.6, 0.5);
  await expect(out(page, "picker-area")).toHaveCount(0);
  await page.mouse.up();
  await expect(out(page, "picker-value")).toHaveText("hsb(210 60% 50%)");
  await expect(out(page, "picker-area-events")).toHaveText("complete complete complete");
  await commits(page, "picker", []);
  await expect(out(page, "picker-area-own-commits")).toHaveText("");
  await focus(out(page, "picker-hue-thumb"));
  await keys(page, "picker", [["ArrowRight", "hsb(211 60% 50%)"]]);
  await commits(page, "picker", ["hsb(211 60% 50%)/hsb(211 60% 50%)"]);
});

test("CP34: a press re-reads its area after focusing the axis slider: one whose focus handler removes the Thumb, disables the area or takes it out of the document starts no drag, and one whose focus handler resizes the area writes the point on the new size", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);

  // The Thumb removed by x's focus, which the press on the Thumb itself moves there.
  await resetLife(page);
  await out(page, "life-outside").focus();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.removeThumbOnFocus.set(true),
  );
  await recordCaptureAtDown(page, "life");
  await down(page, "life", 0.7, 0.4);
  expect(await captureAtDown(page)).toBe(false);
  await expect(out(page, "life-thumb")).toHaveCount(0);
  await expect(out(page, "life")).not.toHaveAttribute("data-dragging");
  expect(await captured(page, "life")).toBe(false);
  await moveTo(page, "life", 0.4, 0.4);
  await page.mouse.up();
  await lifeLog(page, []);
  await expect(out(page, "life-value")).toHaveText("hsb(210 70% 40%)");

  // The live area disabled through its Options by x's focus, without rendering.
  await page.evaluate(() => (window as unknown as AreaWindow).colorAreaFixture.resetLive());
  await out(page, "life-outside").focus();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.liveFocusArm.set("disable"),
  );
  await recordCaptureAtDown(page, "live");
  await down(page, "live", 0.3, 0.7);
  expect(await captureAtDown(page)).toBe(false);
  await expect(out(page, "live")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "live")).not.toHaveAttribute("data-dragging");
  expect(await captured(page, "live")).toBe(false);
  await moveTo(page, "live", 0.4, 0.7);
  await page.mouse.up();
  await expect(out(page, "live-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "live", []);

  // The live area narrowed to 200 px by x's focus: the press at 120 px lands at 60%.
  await page.evaluate(() => (window as unknown as AreaWindow).colorAreaFixture.resetLive());
  await out(page, "life-outside").focus();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.liveFocusArm.set("resize"),
  );
  await down(page, "live", 0.3, 0.7);
  await expect(out(page, "live-value")).toHaveText("hsb(210 60% 70%)");
  await page.mouse.up();
  await commits(page, "live", ["hsb(210 60% 70%)/hsb(210 60% 70%)"]);

  // The live area taken out of the document by x's focus, as a detached view is: no capture is
  // requested on it, so nothing throws, and back in place it isn't dragging.
  await page.evaluate(() => (window as unknown as AreaWindow).colorAreaFixture.resetLive());
  await out(page, "life-outside").focus();
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.liveFocusArm.set("detach"),
  );
  await down(page, "live", 0.3, 0.7);
  await expect(out(page, "live")).toHaveCount(0);
  await page.evaluate(() => (window as unknown as AreaWindow).colorAreaFixture.resetLive());
  await expect(out(page, "live")).toHaveCount(1);
  await expect(out(page, "live")).not.toHaveAttribute("data-dragging");
  expect(await captured(page, "live")).toBe(false);
  await moveTo(page, "live", 0.4, 0.7);
  await page.mouse.up();
  await expect(out(page, "live-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "live", []);
  await page.evaluate(() => (window as unknown as AreaWindow).colorAreaFixture.resetLive());
});

test("CP35: hue survives the area's black and white edges: in a picker brightness 0, a hue key and a press back keep the new hue, and an HSL area keeps its hue at white and black", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await press(page, "picker-area", 0.3, 0);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 30% 0%)");
  await expect
    .poll(async () => (await areaAttributes(out(page, "picker-area")))["background"])
    .toBe(hsbBackground(210));
  await focus(out(page, "picker-hue-thumb"));
  await keys(page, "picker", [["ArrowRight", "hsb(211 30% 0%)"]]);
  await press(page, "picker-area", 0.3, 0.5);
  await expect(out(page, "picker-value")).toHaveText("hsb(211 30% 50%)");
  await commits(page, "picker", [
    "hsb(210 30% 0%)/hsb(210 30% 0%)",
    "hsb(211 30% 0%)/hsb(211 30% 0%)",
    "hsb(211 30% 50%)/hsb(211 30% 50%)",
  ]);
  await expect(out(page, "picker-area-own-commits")).toHaveText("");

  await press(page, "hsl", 0.8, 1);
  await expect(out(page, "hsl-value")).toHaveText("hsl(210 80% 100%)");
  await expect
    .poll(async () => (await areaAttributes(out(page, "hsl")))["background"])
    .toBe(hslBackground(210));
  await press(page, "hsl", 0.8, 0.5);
  await press(page, "hsl", 0.8, 0);
  await expect(out(page, "hsl-value")).toHaveText("hsl(210 80% 0%)");
  await expect
    .poll(async () => (await areaAttributes(out(page, "hsl")))["background"])
    .toBe(hslBackground(210));
  await press(page, "hsl", 0.8, 0.5);
  await commits(page, "hsl", [
    "hsl(210 80% 100%)/hsl(210 80% 100%)",
    "hsl(210 80% 50%)/hsl(210 80% 50%)",
    "hsl(210 80% 0%)/hsl(210 80% 0%)",
    "hsl(210 80% 50%)/hsl(210 80% 50%)",
  ]);
});

test("CP36: focus moving between a standalone area's axis sliders doesn't touch it and leaving touches it once; in a picker, moving from the area to the hue slider doesn't touch and leaving the picker touches the picker once", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "standalone-before").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(out(page, "standalone-y")).toBeFocused();
  await expect(out(page, "standalone-touches")).toHaveText("0");
  await page.keyboard.press("Tab");
  await expect(out(page, "standalone-touches")).toHaveText("1");
  await expect(out(page, "standalone-touched")).toHaveText("true");

  await focus(out(page, "picker-x"));
  await page.keyboard.press("Tab");
  await expect(out(page, "picker-y")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(out(page, "picker-hue-thumb")).toBeFocused();
  await expect(out(page, "picker-touches")).toHaveText("0");
  await page.keyboard.press("Tab");
  await expect(out(page, "picker-after")).toBeFocused();
  await expect(out(page, "picker-touches")).toHaveText("1");
  await expect(out(page, "picker-area-own-touches")).toHaveText("0");
});

test("CP37: focus() and focusBoundControl() move to the x slider, or y while there's no x; a press keeps focus on an axis slider that has it; a picker focuses its area's x, recognising one already focused, passing over an area with no slider and skipping a disabled one", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await out(page, "standalone-focus").click();
  await expect(out(page, "standalone-x")).toBeFocused();
  await focus(out(page, "standalone-y"));
  await press(page, "standalone", 0.3, 0.7);
  await expect(out(page, "standalone-y")).toBeFocused();
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 30% 70%)");

  await out(page, "picker-focus").click();
  await expect(out(page, "picker-x")).toBeFocused();
  await expect(out(page, "picker-x-focuses")).toHaveText("1");
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.pickerForm.color().focusBoundControl(),
  );
  await expect(out(page, "picker-x")).toBeFocused();
  await expect(out(page, "picker-x-focuses")).toHaveText("1");
  await focus(out(page, "picker-y"));
  await page.evaluate(() =>
    (window as unknown as AreaWindow).colorAreaFixture.pickerForm.color().focusBoundControl(),
  );
  await expect(out(page, "picker-x")).toBeFocused();
  await expect(out(page, "picker-x-focuses")).toHaveText("2");

  await out(page, "only-y-focus").click();
  await expect(out(page, "only-y-y")).toBeFocused();
  await out(page, "only-y-focus").focus();
  await press(page, "only-y", 0.3, 0.7);
  await expect(out(page, "only-y-y")).toBeFocused();
  await expect(out(page, "only-y-value")).toHaveText("hsb(210 30% 70%)");

  await out(page, "order-focus").click();
  await expect(out(page, "order-hue-thumb")).toBeFocused();
  await out(page, "order-toggle").click();
  await expect(out(page, "order-x")).toHaveAttribute("tabindex", "0");
  await out(page, "order-focus").click();
  await expect(out(page, "order-x")).toBeFocused();
});

test("CP38: a press and a key that land on a null area's base keep it null, and the first that moves writes from hue 0; a press at a converted colour's position keeps it; alpha survives a drag while the area shows the colour opaque", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await press(page, "nullable", 0, 0);
  await expect(out(page, "nullable-x")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(out(page, "nullable-value")).toHaveText("null");
  await commits(page, "nullable", []);
  await press(page, "nullable", 0.3, 0.7);
  await expect(out(page, "nullable-value")).toHaveText("hsb(0 30% 70%)");
  await commits(page, "nullable", ["hsb(0 30% 70%)/hsb(0 30% 70%)"]);
  await out(page, "nullable-converted").click();
  await expect(out(page, "nullable-value")).toHaveText("rgb(204 51 51)");
  await expect(out(page, "nullable-x")).toHaveAttribute("aria-valuenow", "75");
  await press(page, "nullable", 0.75, 0.8);
  await expect(out(page, "nullable-value")).toHaveText("rgb(204 51 51)");
  await commits(page, "nullable", ["hsb(0 30% 70%)/hsb(0 30% 70%)"]);

  await out(page, "standalone-alpha").click();
  await expect(out(page, "standalone-state")).toHaveAttribute(
    "data-value",
    "hsb(210 70% 40% / 0.3)",
  );
  await expect
    .poll(async () => (await areaAttributes(out(page, "standalone")))["color"])
    .toBe("rgb(31 66 102)");
  await down(page, "standalone", 0.3, 0.7);
  await moveTo(page, "standalone", 0.4, 0.6);
  await page.mouse.up();
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 40% 60% / 0.3)");
  await commits(page, "standalone", ["hsb(210 40% 60% / 0.3)/hsb(210 40% 60% / 0.3)"]);
});

test("CP38: during an area drag a hue key commits once itself, a writing area key commits once itself and one at a bound commits nothing, and the drag still commits once at release", async ({
  page,
}, info) => {
  await fixture(page, "color-area", info);
  await down(page, "picker-area", 0.3, 0.7);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 30% 70%)");
  await focus(out(page, "picker-hue-thumb"));
  await keys(page, "picker", [["ArrowRight", "hsb(211 30% 70%)"]]);
  await focus(out(page, "picker-x"));
  await keys(page, "picker", [
    ["End", "hsb(211 100% 70%)"],
    ["End", "hsb(211 100% 70%)"],
  ]);
  await commits(page, "picker", [
    "hsb(211 30% 70%)/hsb(211 30% 70%)",
    "hsb(211 100% 70%)/hsb(211 100% 70%)",
  ]);
  await page.mouse.up();
  await commits(page, "picker", [
    "hsb(211 30% 70%)/hsb(211 30% 70%)",
    "hsb(211 100% 70%)/hsb(211 100% 70%)",
    "hsb(211 100% 70%)/hsb(211 100% 70%)",
  ]);
});
