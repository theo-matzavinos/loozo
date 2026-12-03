import { test, expect, type ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";

type Attributes = Record<string, string | null>;

/** The fixture's browser handle, `window.colorFixture`, as CP12 drives it. */
interface ColorWindow {
  readonly colorFixture: {
    liveSlider(): { readonly disabled: { set(value: boolean): void } } | undefined;
    livePicker(): { focus(): void } | undefined;
  };
}

const HUE_STOPS =
  "hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), " +
  "hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%)";

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

function thumb(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-thumb`);
}

function track(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-track`);
}

async function thumbAttributes(locator: Locator): Promise<Attributes> {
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
      "aria-readonly",
    ];
    const attributes: Attributes = {};

    for (const name of names) {
      attributes[name] = element.getAttribute(name);
    }

    return attributes;
  });
}

async function sliderAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => {
    const style = (element as HTMLElement).style;

    return {
      color: style.getPropertyValue("--og-color"),
      stops: style.getPropertyValue("--og-color-slider-stops"),
      percent: style.getPropertyValue("--og-slider-percent"),
      orientation: element.getAttribute("data-orientation"),
      disabled: element.getAttribute("data-disabled"),
      role: element.getAttribute("role"),
    };
  });
}

async function pickerAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => ({
    role: element.getAttribute("role"),
    color: (element as HTMLElement).style.getPropertyValue("--og-color"),
    disabled: element.getAttribute("data-disabled"),
    labelledby: element.getAttribute("aria-labelledby"),
    describedby: element.getAttribute("aria-describedby"),
    invalid: element.getAttribute("aria-invalid"),
  }));
}

/** A point over a Track at a fraction of its width from its left edge. */
async function point(
  page: Page,
  name: string,
  fraction: number,
): Promise<{ x: number; y: number }> {
  await track(page, name).scrollIntoViewIfNeeded();

  const box = await track(page, name).boundingBox();

  expect(box).not.toBeNull();

  return { x: box!.x + box!.width * fraction, y: box!.y + box!.height / 2 };
}

async function commits(page: Page, name: string, entries: string[]): Promise<void> {
  await expect(out(page, `${name}-commits`), `${name} commits`).toHaveText(entries.join(" "));
}

/** Presses keys on the focused Thumb and expects the value after each. */
async function keys(page: Page, name: string, steps: [string, string][]): Promise<void> {
  for (const [key, expected] of steps) {
    await page.keyboard.press(key);
    await expect(out(page, `${name}-value`), key).toHaveText(expected);
  }
}

/** The incompatible-pair error, through `ErrorHandler`. */
function isIncompatible(record: ErrorRecord): boolean {
  const message =
    'ogColorSlider: channel "hue" is not in space "rgb"; use hsb or leave space unset';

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

test("CP5: server HTML carries the picker's group semantics, colour and Field associations and each part's channel, gradient and value text, and eager and incremental hydration keep them", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const parts = ["picker-hue", "picker-saturation", "picker-brightness", "picker-alpha"];

  await fixture(page, "color", info, async () => {
    server["picker"] = await pickerAttributes(out(page, "picker"));

    for (const name of parts) {
      server[name] = await sliderAttributes(out(page, name));
      server[`${name}-thumb`] = await thumbAttributes(thumb(page, name));
    }
  });

  expect(server["picker"]).toEqual({
    role: "group",
    color: "rgb(31 66 102)",
    disabled: null,
    labelledby: "picker-label",
    describedby: "picker-description",
    invalid: null,
  });
  expect(server["picker-hue"]).toEqual({
    color: "rgb(31 66 102)",
    stops: HUE_STOPS,
    percent: "58.333333333333336%",
    orientation: "horizontal",
    disabled: null,
    role: null,
  });
  expect(server["picker-hue-thumb"]).toEqual({
    role: "slider",
    tabindex: "0",
    "aria-valuenow": "210",
    "aria-valuemin": "0",
    "aria-valuemax": "360",
    "aria-valuetext": "210°",
    "aria-disabled": null,
    "aria-orientation": null,
    "aria-labelledby": null,
    "aria-describedby": null,
    "aria-invalid": null,
    "aria-readonly": null,
  });
  expect(server["picker-saturation"]?.["stops"]).toBe("rgb(102 102 102), rgb(0 51 102)");
  expect(server["picker-saturation-thumb"]?.["aria-valuetext"]).toBe("70%");
  expect(server["picker-brightness"]?.["stops"]).toBe("rgb(0 0 0), rgb(77 166 255)");
  expect(server["picker-brightness-thumb"]?.["aria-valuenow"]).toBe("40");
  expect(server["picker-alpha"]?.["stops"]).toBe("rgb(31 66 102 / 0), rgb(31 66 102)");
  expect(server["picker-alpha-thumb"]).toMatchObject({
    "aria-valuenow": "1",
    "aria-valuemin": "0",
    "aria-valuemax": "1",
    "aria-valuetext": "100%",
  });

  expect(await pickerAttributes(out(page, "picker"))).toEqual(server["picker"]);

  for (const name of parts) {
    expect(await sliderAttributes(out(page, name)), name).toEqual(server[name]);
    expect(await thumbAttributes(thumb(page, name)), name).toEqual(server[`${name}-thumb`]);
  }

  await expect(out(page, "picker")).toHaveAccessibleName("Accent");
  await expect(out(page, "picker")).toHaveAccessibleDescription("Pick a brand accent.");
  await expect(thumb(page, "picker-hue")).toHaveAccessibleName("Hue");
  await expect(out(page, "picker-state")).toHaveAttribute("data-value", "hsb(210 70% 40%)");
});

test("CP14: each channel's keys move by its step and Page keys a tenth of its range, Home and End go to its ends, every key that writes commits once on the picker, and the part's own outputs stay silent", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await thumb(page, "picker-hue").focus();
  await keys(page, "picker", [
    ["ArrowRight", "hsb(211 70% 40%)"],
    ["PageUp", "hsb(247 70% 40%)"],
    ["PageDown", "hsb(211 70% 40%)"],
    ["End", "hsb(360 70% 40%)"],
    ["Home", "hsb(0 70% 40%)"],
  ]);
  await page.keyboard.press("Home");
  await expect(out(page, "picker-value")).toHaveText("hsb(0 70% 40%)");
  await thumb(page, "picker-saturation").focus();
  await keys(page, "picker", [
    ["ArrowLeft", "hsb(0 69% 40%)"],
    ["PageUp", "hsb(0 79% 40%)"],
  ]);
  await thumb(page, "picker-alpha").focus();
  await keys(page, "picker", [
    ["ArrowLeft", "hsb(0 79% 40% / 0.99)"],
    ["PageDown", "hsb(0 79% 40% / 0.89)"],
    ["Home", "hsb(0 79% 40% / 0)"],
  ]);
  await commits(page, "picker", [
    "hsb(211 70% 40%)/hsb(211 70% 40%)",
    "hsb(247 70% 40%)/hsb(247 70% 40%)",
    "hsb(211 70% 40%)/hsb(211 70% 40%)",
    "hsb(360 70% 40%)/hsb(360 70% 40%)",
    "hsb(0 70% 40%)/hsb(0 70% 40%)",
    "hsb(0 69% 40%)/hsb(0 69% 40%)",
    "hsb(0 79% 40%)/hsb(0 79% 40%)",
    "hsb(0 79% 40% / 0.99)/hsb(0 79% 40% / 0.99)",
    "hsb(0 79% 40% / 0.89)/hsb(0 79% 40% / 0.89)",
    "hsb(0 79% 40% / 0)/hsb(0 79% 40% / 0)",
  ]);
  await expect(thumb(page, "picker-alpha")).toHaveAttribute("aria-valuetext", "0%");
  await expect(out(page, "picker-hue-own-commits")).toHaveText("");
  await expect(out(page, "picker-hue-own-touches")).toHaveText("0");

  // An RGB colour's hue converts with floating error (210.00000000000003, 169.99999999999997): the
  // Thumb sits on the stop, so the first arrow key moves one step in either direction.
  await out(page, "picker-abc").click();
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "210");
  await thumb(page, "picker-hue").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "picker-value")).toHaveText("hsb(209 17% 80%)");
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuetext", "209°");
  await out(page, "picker-065").click();
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "170");
  await thumb(page, "picker-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "picker-value")).toHaveText("hsb(171 100% 40%)");
  await expect(out(page, "picker-commits")).toContainText(
    "hsb(209 17% 80%)/hsb(209 17% 80%) hsb(171 100% 40%)/hsb(171 100% 40%)",
  );
  // An alpha stored in the space opacity writes in is exact, however close to a stop: End
  // writes 1 and commits.
  await out(page, "picker-near-opaque").click();
  await expect(thumb(page, "picker-alpha")).toHaveAttribute("aria-valuenow", "0.9999999995");
  await thumb(page, "picker-alpha").focus();
  await page.keyboard.press("End");
  await expect(thumb(page, "picker-alpha")).toHaveAttribute("aria-valuenow", "1");
  await expect(out(page, "picker-commits")).toContainText(
    "hsb(171 100% 40%)/hsb(171 100% 40%) hsb(210 70% 40%)/hsb(210 70% 40%)",
  );
});

test("CP11: a null value renders the null base; a key that changes no coordinate keeps it null, and the first that does writes the first colour", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await expect(thumb(page, "nullable-hue")).toHaveAttribute("aria-valuenow", "0");
  await expect(thumb(page, "nullable-alpha")).toHaveAttribute("aria-valuenow", "1");
  await expect(out(page, "nullable")).toHaveCSS("--og-color", "rgb(0 0 0)");
  await thumb(page, "nullable-hue").focus();
  await page.keyboard.press("Home");
  await thumb(page, "nullable-alpha").focus();
  await page.keyboard.press("End");
  await expect(out(page, "nullable-value")).toHaveText("null");
  await commits(page, "nullable", []);
  await thumb(page, "nullable-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "nullable-value")).toHaveText("hsb(1 0% 0%)");
  await commits(page, "nullable", ["hsb(1 0% 0%)/hsb(1 0% 0%)"]);
});

test("CP17: an opacity edit keeps an HSL colour's space, so a later lightness edit at white restores its saturation; a saturation edit in HSL keeps it HSL", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await thumb(page, "hsl-alpha").focus();
  await keys(page, "hsl", [["ArrowLeft", "hsl(210 80% 100% / 0.99)"]]);
  await thumb(page, "hsl-lightness").focus();
  await keys(page, "hsl", [["PageDown", "hsl(210 80% 90% / 0.99)"]]);
  await thumb(page, "hsl-saturation").focus();
  await keys(page, "hsl", [["ArrowLeft", "hsl(210 79% 90% / 0.99)"]]);
  await expect(out(page, "hsl")).toHaveCSS("--og-color", "rgb(209 230 250 / 0.99)");
});

test("CP21: hue survives a trip through black: brightness to 0 and back keeps the hue, and a hue key at black is a real write", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await thumb(page, "picker-brightness").focus();
  await keys(page, "picker", [["Home", "hsb(210 70% 0%)"]]);
  await thumb(page, "picker-hue").focus();
  await keys(page, "picker", [["ArrowRight", "hsb(211 70% 0%)"]]);
  await thumb(page, "picker-brightness").focus();
  await keys(page, "picker", [["End", "hsb(211 70% 100%)"]]);
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "211");
  await expect(out(page, "picker-commits")).toContainText("hsb(211 70% 0%)/hsb(211 70% 0%)");
});

test("CP19: a channel outside its explicit space fails when the slider first renders", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "color", info);
  await out(page, "invalid-show").click();
  await expect.poll(() => runtimeErrors.records.some(isIncompatible)).toBe(true);
  runtimeErrors.expectExactly([
    { description: "incompatible channel and space", matches: isIncompatible },
  ]);
});

test("CP16: a press on a channel's Track jumps to the pointer and a drag follows it; one commit on release", async ({
  page,
}, info) => {
  await fixture(page, "color", info);

  const start = await point(page, "picker-hue", 0.25);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expect(out(page, "picker-value")).toHaveText("hsb(90 70% 40%)");
  await page.mouse.move(start.x + 90, start.y, { steps: 6 });
  await expect(out(page, "picker-value")).toHaveText("hsb(180 70% 40%)");
  await commits(page, "picker", []);
  await page.mouse.up();
  await commits(page, "picker", ["hsb(180 70% 40%)/hsb(180 70% 40%)"]);
  await expect(thumb(page, "picker-hue")).toBeFocused();
});

test("CP20: a part's aria-readonly follows the picker's bound field, so a readonly the server rendered is removed once hydration clears it; an unbound picker keeps a Thumb's authored attributes", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};

  await fixture(page, "color", info, async () => {
    server["server"] = await thumbAttributes(thumb(page, "server-hue"));
  });

  expect(server["server"]?.["aria-readonly"]).toBe("true");
  await expect(thumb(page, "server-hue")).not.toHaveAttribute("aria-readonly");
  await expect(thumb(page, "authored-hue")).toHaveAttribute("aria-readonly", "true");
  await expect(thumb(page, "authored-hue")).toHaveAttribute("aria-invalid", "true");
  await thumb(page, "server-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(thumb(page, "server-hue")).toHaveAttribute("aria-valuenow", "211");
});

test("CP23: a custom value text receives the colour in the space the part edits, also from another space and from null", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await expect(thumb(page, "text")).toHaveAttribute("aria-valuetext", "hue 225 of 360 in hsb");
  await expect(thumb(page, "text-null")).toHaveAttribute("aria-valuetext", "hue 0 of 360 in hsb");
  await thumb(page, "text-null").focus();
  await page.keyboard.press("ArrowRight");
  await expect(thumb(page, "text-null")).toHaveAttribute("aria-valuetext", "hue 1 of 360 in hsb");
});

test("CP9: inside a picker a part's State valueCommit emits nothing while the picker commits, and completes when the part is destroyed while the picker lives on", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await thumb(page, "part-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "part-value")).toHaveText("hsb(211 70% 40%)");
  await expect(out(page, "part-commits")).toHaveText("hsb(211 70% 40%)/hsb(211 70% 40%)");
  await expect(out(page, "part-events")).toHaveText("");

  await out(page, "part-toggle").click();
  await expect(thumb(page, "part-hue")).toHaveCount(0);
  await expect(out(page, "part-events")).toHaveText("complete");

  await thumb(page, "part-saturation").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "part-value")).toHaveText("hsb(211 71% 40%)");
  await expect(out(page, "part-commits")).toHaveText(
    "hsb(211 70% 40%)/hsb(211 70% 40%) hsb(211 71% 40%)/hsb(211 71% 40%)",
  );
  await expect(out(page, "part-events")).toHaveText("complete");
});

test("CP6: the picker round-trips its bound field: an external write and a reset move every part without a commit, readonly and disabled rules reach every part, and a required error shows on each part once touched", async ({
  page,
}, info) => {
  const parts = ["picker-hue", "picker-saturation", "picker-brightness", "picker-alpha"];

  await fixture(page, "color", info);
  await out(page, "picker-external").click();
  await expect(out(page, "picker-value")).toHaveText("hsb(120 50% 50%)");
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "120");
  await expect(thumb(page, "picker-saturation")).toHaveAttribute("aria-valuenow", "50");
  await expect(out(page, "picker")).toHaveCSS("--og-color", "rgb(64 128 64)");

  await out(page, "picker-toggle-readonly").click();
  await expect(out(page, "picker-state")).toHaveAttribute("data-readonly", "true");

  for (const name of parts) {
    await expect(thumb(page, name), name).toHaveAttribute("aria-readonly", "true");
  }

  await thumb(page, "picker-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "picker-value")).toHaveText("hsb(120 50% 50%)");
  await out(page, "picker-toggle-readonly").click();

  for (const name of parts) {
    await expect(thumb(page, name), name).not.toHaveAttribute("aria-readonly");
  }

  await out(page, "picker-toggle-disabled").click();
  await expect(out(page, "picker")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "picker-state")).toHaveAttribute("data-disabled", "true");

  for (const name of parts) {
    await expect(thumb(page, name), name).toHaveAttribute("aria-disabled", "true");
    await expect(thumb(page, name), name).not.toHaveAttribute("tabindex");
  }

  await out(page, "picker-toggle-disabled").click();
  await expect(thumb(page, "picker-hue")).toHaveAttribute("tabindex", "0");

  await out(page, "picker-null").click();
  await expect(out(page, "picker-value")).toHaveText("null");
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "0");
  await thumb(page, "picker-hue").focus();
  await out(page, "picker-after").focus();
  await expect(out(page, "picker-touched")).toHaveText("true");
  await expect(out(page, "picker-error")).toBeVisible();

  for (const name of parts) {
    await expect(thumb(page, name), name).toHaveAttribute("aria-invalid", "true");
  }

  await expect(out(page, "picker")).toHaveAttribute(
    "aria-describedby",
    "picker-description picker-error",
  );
  await expect(out(page, "picker-state")).toHaveAttribute("data-invalid", "true");

  await out(page, "picker-reset").click();
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await expect(out(page, "picker-touched")).toHaveText("false");
  await expect(out(page, "picker-error")).toHaveCount(0);
  await expect(thumb(page, "picker-hue")).not.toHaveAttribute("aria-invalid");
  await expect(thumb(page, "picker-hue")).toHaveAttribute("aria-valuenow", "210");
  await commits(page, "picker", []);

  await out(page, "picker-focus").click();
  await expect(thumb(page, "picker-hue")).toBeFocused();
});

test("CP7: focus moving between a picker's parts doesn't touch it; leaving the picker touches it once, and the part's own touch stays silent; a standalone slider touches on blur", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await thumb(page, "picker-hue").focus();
  await page.keyboard.press("Tab");
  await expect(thumb(page, "picker-saturation")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(out(page, "picker-touches")).toHaveText("0");
  await out(page, "picker-after").focus();
  await expect(out(page, "picker-touches")).toHaveText("1");
  await expect(out(page, "picker-touched")).toHaveText("true");
  await expect(out(page, "picker-hue-own-touches")).toHaveText("0");

  await thumb(page, "standalone").focus();
  await expect(out(page, "standalone-touched")).toHaveText("false");
  await out(page, "picker-after").focus();
  await expect(out(page, "standalone-touches")).toHaveText("1");
  await expect(out(page, "standalone-touched")).toHaveText("true");
});

test("CP12: the picker's focus() moves to its first enabled part in document order whose Thumb takes focus, skipping a disabled one or one whose Thumb is hidden or missing, even when focus is already inside it", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await out(page, "first-focus").click();
  await expect(thumb(page, "first-alpha")).toBeFocused();
  await out(page, "picker-toggle-saturation").click();
  await out(page, "picker-focus").click();
  await expect(thumb(page, "picker-hue")).toBeFocused();

  // Focus on a consumer element inside the disabled first part.
  await out(page, "first-inner-focus").focus();
  await page.keyboard.press("Enter");
  await expect(thumb(page, "first-alpha")).toBeFocused();

  // Focus on a consumer element inside an enabled part whose Thumb is hidden, or missing.
  await out(page, "hidden-thumb-focus").focus();
  await page.keyboard.press("Enter");
  await expect(thumb(page, "unfocusable-alpha")).toBeFocused();
  await out(page, "missing-thumb-focus").focus();
  await page.keyboard.press("Enter");
  await expect(thumb(page, "unfocusable-alpha")).toBeFocused();

  // The first enabled part's Thumb already has focus: focus() keeps it there.
  await thumb(page, "live-hue").focus();
  await page.evaluate(() => {
    (window as unknown as ColorWindow).colorFixture.livePicker()?.focus();
  });
  await expect(thumb(page, "live-hue")).toBeFocused();

  // The focused part is disabled through its live Options in the task that calls focus().
  await page.evaluate(() => {
    const { colorFixture } = window as unknown as ColorWindow;

    colorFixture.liveSlider()?.disabled.set(true);
    colorFixture.livePicker()?.focus();
  });
  await expect(thumb(page, "live-alpha")).toBeFocused();

  // A Thumb whose view an earlier consumer hook destroys before its ngOnInit registers nothing
  // (the contract fixture fails the case on NG0911 or any error); a replacement registers.
  await out(page, "unregistered-thumb-mount").click();
  await expect(thumb(page, "unregistered-gone")).toHaveCount(0);
  await out(page, "unregistered-thumb-focus").click();
  await expect(thumb(page, "unregistered-alpha")).toBeFocused();
  await out(page, "unregistered-thumb-remount").click();
  await out(page, "unregistered-thumb-focus").click();
  await expect(thumb(page, "unregistered-kept")).toBeFocused();

  // Document order is read when focus() runs: after a keyed reorder, the slider that registered
  // second comes first.
  await out(page, "reordered-reverse").click();
  await out(page, "reordered-focus").click();
  await expect(thumb(page, "reordered-alpha")).toBeFocused();
});

test("CP18: a part disabled under an enabled picker has no tab stop and takes no input, while the others stay live", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await out(page, "picker-toggle-saturation").click();
  await expect(thumb(page, "picker-saturation")).toHaveAttribute("aria-disabled", "true");
  await expect(thumb(page, "picker-saturation")).not.toHaveAttribute("tabindex");
  await expect(out(page, "picker-saturation")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "picker")).not.toHaveAttribute("data-disabled");
  await expect(thumb(page, "picker-hue")).toHaveAttribute("tabindex", "0");
  const press = await point(page, "picker-saturation", 0.1);

  await page.mouse.click(press.x, press.y);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await thumb(page, "picker-hue").focus();
  await page.keyboard.press("Tab");
  await expect(thumb(page, "picker-brightness")).toBeFocused();
});

test("CP15: a right-to-left part maps the pointer from its right edge, and a vertical part from its bottom edge with ArrowUp increasing", async ({
  page,
}, info) => {
  await fixture(page, "color", info);

  const rtl = await point(page, "rtl", 0.25);

  await page.mouse.click(rtl.x, rtl.y);
  await expect(out(page, "rtl-value")).toHaveText("hsb(210 75% 60%)");

  await track(page, "vertical").scrollIntoViewIfNeeded();

  const box = await track(page, "vertical").boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height * 0.75);
  await expect(out(page, "vertical-value")).toHaveText("hsb(210 70% 25%)");
  await expect(thumb(page, "vertical")).toHaveAttribute("aria-orientation", "vertical");
  await page.keyboard.press("ArrowUp");
  await expect(out(page, "vertical-value")).toHaveText("hsb(210 70% 26%)");
  await commits(page, "vertical", [
    "hsb(210 70% 25%)/hsb(210 70% 25%)",
    "hsb(210 70% 26%)/hsb(210 70% 26%)",
  ]);
});

test("CP22: a standalone slider is its Field's control: server HTML names and describes its Thumb and carries its gradient and value text, hydration keeps them, and its bound field's readonly rule reaches it", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};

  await fixture(page, "color", info, async () => {
    server["slider"] = await sliderAttributes(out(page, "standalone"));
    server["thumb"] = await thumbAttributes(thumb(page, "standalone"));
  });

  expect(server["slider"]).toMatchObject({ stops: HUE_STOPS, color: "rgb(31 66 102)" });
  expect(server["thumb"]).toMatchObject({
    "aria-valuenow": "210",
    "aria-valuetext": "210°",
    "aria-labelledby": "standalone-label",
    "aria-describedby": "standalone-description",
  });
  expect(await thumbAttributes(thumb(page, "standalone"))).toEqual(server["thumb"]);
  await expect(thumb(page, "standalone")).toHaveAccessibleName("Hue");
  await expect(thumb(page, "standalone")).toHaveAccessibleDescription("The colour's hue.");
  await out(page, "standalone-toggle-readonly").click();
  await expect(thumb(page, "standalone")).toHaveAttribute("aria-readonly", "true");
  await thumb(page, "standalone").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "standalone-value")).toHaveText("hsb(210 70% 40%)");
  await out(page, "standalone-toggle-readonly").click();
  await thumb(page, "standalone").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "standalone-value")).toHaveText("hsb(211 70% 40%)");
  await commits(page, "standalone", ["hsb(211 70% 40%)/hsb(211 70% 40%)"]);
  await expect(out(page, "standalone-state")).toHaveAttribute("data-channel-value", "211");
});

test("CP10: a composer's replacement Options win: a factory picker ignores its decoy value and disabled inputs, and an existing-Options slider edits its own record's channel and space", async ({
  page,
}, info) => {
  await fixture(page, "color", info);
  await expect(thumb(page, "factory-hue")).toHaveAttribute("aria-valuenow", "0");
  await thumb(page, "factory-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "factory-value")).toHaveText("hsb(1 100% 100%)");
  await commits(page, "factory", ["hsb(1 100% 100%)/hsb(1 100% 100%)"]);
  await out(page, "factory-toggle-disabled").click();
  await expect(thumb(page, "factory-hue")).toHaveAttribute("aria-disabled", "true");

  await expect(thumb(page, "existing")).toHaveAttribute("aria-valuenow", "30");
  await thumb(page, "existing").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "existing-value")).toHaveText("hsl(31 60% 50%)");
  await commits(page, "existing", ["hsl(31 60% 50%)/hsl(31 60% 50%)"]);
});

/**
 * Opens the colour route and acts before it hydrates: under eager hydration while the main bundle
 * is held, so Angular's early event contract replays the input; under incremental hydration once
 * the shell runs, holding the fixture's deferred chunk, so the block's queue replays it.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  act: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/color", info);

  if (!incremental) {
    await act();
    await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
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

      if (source.includes("Attach color behavior")) {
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
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  releaseChunk();
}

test("CP24 replay: a key on a part before hydration is applied once and commits once on the picker", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await thumb(page, "picker-hue").evaluate((element: HTMLElement) => element.focus());
    await page.keyboard.press("ArrowRight");
  });
  await expect(out(page, "picker-value")).toHaveText("hsb(211 70% 40%)");
  await commits(page, "picker", ["hsb(211 70% 40%)/hsb(211 70% 40%)"]);
  await expect(out(page, "picker-hue-own-commits")).toHaveText("");
  await expect(thumb(page, "picker-hue")).toBeFocused();
});

test("CP24 replay: a Track press on a part before hydration jumps once, commits once on the picker and focuses the part's Thumb", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    const at = await point(page, "picker-hue", 0.25);

    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.up();
  });
  await expect(out(page, "picker-value")).toHaveText("hsb(90 70% 40%)");
  await commits(page, "picker", ["hsb(90 70% 40%)/hsb(90 70% 40%)"]);
  await expect(thumb(page, "picker-hue")).toBeFocused();
});

test("CP8: the picker is its Field's group: the Label names it and the Description describes it, an Error that mounts later joins its description and leaves with it, and no part's Thumb joins the Field", async ({
  page,
}, info) => {
  const parts = ["picker-hue", "picker-saturation", "picker-brightness", "picker-alpha"];

  await fixture(page, "color", info);
  await expect(out(page, "picker")).toHaveAttribute("aria-labelledby", "picker-label");
  await expect(out(page, "picker")).toHaveAttribute("aria-describedby", "picker-description");
  await expect(out(page, "picker")).toHaveAccessibleName("Accent");

  for (const name of parts) {
    await expect(thumb(page, name), name).not.toHaveAttribute("aria-labelledby");
    await expect(thumb(page, name), name).not.toHaveAttribute("aria-describedby");
  }

  await out(page, "picker-null").click();
  await thumb(page, "picker-hue").focus();
  await out(page, "picker-after").focus();
  await expect(out(page, "picker")).toHaveAttribute(
    "aria-describedby",
    "picker-description picker-error",
  );
  await expect(out(page, "picker")).toHaveAccessibleDescription(
    "Pick a brand accent. Pick a colour.",
  );
  await out(page, "picker-reset").click();
  await expect(out(page, "picker")).toHaveAttribute("aria-describedby", "picker-description");
  await expect(thumb(page, "picker-hue")).not.toHaveAttribute("aria-describedby");
});
