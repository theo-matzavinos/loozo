import { test, expect, type ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import {
  assertReferences,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

type Attributes = Record<string, string | null>;

/** The fixture's browser handle, `window.colorFieldFixture`. */
/** A colour as the fixture's models hold it, read in the page. */
interface PageColor {
  readonly space: string;
  get(channel: string): number;
  toString(format: string): string;
}

interface FieldWindow {
  readonly colorFieldFixture: {
    readonly format: { set(value: string): void };
    readonly fieldForm: { color(): { value: { set(value: unknown): void } } };
    readonly flags: Record<string, { set(value: boolean): void }>;
    readonly logs: Record<string, () => readonly string[]>;
    readonly fieldModel: () => { color: PageColor | null };
    readonly nullableValue: () => PageColor | null;
    readonly roundedValue: () => PageColor | null;
    detectChanges(): void;
  };
  readonly colorFieldSplitFixture: {
    readonly hydrateItems: { set(value: boolean): void };
    readonly swatchChanges: () => readonly string[];
  };
  colorFieldReleaseStability?: () => void;
}

const accentText = "#1f4266ff";
const accentHsl = "hsl(210 54% 26%)";

/**
 * Reads a fixture model now, without waiting for a render: a write an event made shows here
 * synchronously, so a "nothing was written" read can't pass before the write lands.
 */
async function model(
  page: Page,
  name: "fieldModel" | "nullableValue" | "roundedValue",
): Promise<string> {
  return page.evaluate((key) => {
    const fixture = (window as unknown as FieldWindow).colorFieldFixture;
    const value = key === "fieldModel" ? fixture.fieldModel().color : fixture[key]();

    if (value === null) {
      return "null";
    }

    return key === "roundedValue" ? String(value.get("brightness")) : value.toString(value.space);
  }, name);
}

/** Reads a fixture log now, without waiting for a render. */
async function logNow(page: Page, name: string): Promise<readonly string[]> {
  return page.evaluate(
    (key) => (window as unknown as FieldWindow).colorFieldFixture.logs[key]!(),
    name,
  );
}

/** The split swatch group's `valueChange` log, read at once. */
async function splitChanges(page: Page): Promise<readonly string[]> {
  return page.evaluate(() =>
    (window as unknown as FieldWindow).colorFieldSplitFixture.swatchChanges(),
  );
}

/** Every node the server rendered with a test ID is the one hydration kept. */
async function retained(page: Page, info: TestInfo): Promise<void> {
  await assertReferences(page, info);
  await stopRetentionObservation(page);
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function inputAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => {
    const attributes: Attributes = {};

    for (const name of [
      "type",
      "value",
      "autocomplete",
      "spellcheck",
      "readonly",
      "disabled",
      "aria-invalid",
      "aria-required",
      "aria-describedby",
    ]) {
      attributes[name] = element.getAttribute(name);
    }

    return attributes;
  });
}

async function swatchAttributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element) => ({
    role: element.getAttribute("role"),
    checked: element.getAttribute("aria-checked"),
    tabindex: element.getAttribute("tabindex"),
    disabled: element.getAttribute("disabled"),
    color: (element as HTMLElement).style.getPropertyValue("--og-color"),
  }));
}

async function colorProperty(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    return (element as HTMLElement).style.getPropertyValue("--og-color");
  });
}

async function commits(page: Page, name: string, entries: string[]): Promise<void> {
  await expect(out(page, `${name}-commits`), `${name} commits`).toHaveText(entries.join(" "));
}

/** Types `text` over the Input's text, as a user replacing it would, then presses `key`. */
async function type(input: Locator, text: string, key: "Enter" | "Tab" | null): Promise<void> {
  await input.fill(text);

  if (key !== null) {
    await input.press(key);
  }
}

/** Moves focus out of an Input without a click, so no button's handler runs. */
async function leave(input: Locator): Promise<void> {
  await input.evaluate((element: HTMLElement) => element.blur());
}

async function checked(page: Page, ids: string[], value: string): Promise<void> {
  for (const id of ids) {
    await expect(out(page, id), id).toHaveAttribute("aria-checked", value);
  }
}

async function onlyChecked(page: Page, all: string[], id: string | null): Promise<void> {
  for (const other of all) {
    const expected = other === id ? "true" : "false";

    await expect(out(page, other), other).toHaveAttribute("aria-checked", expected);
  }
}

const swatchIds = ["swatch-rose", "swatch-red", "swatch-pure", "swatch-blue", "swatch-grey"];

function isMessage(message: string): (record: ErrorRecord) => boolean {
  return (record) => {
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
  };
}

/**
 * Opens a route and acts before it hydrates: under eager hydration while the main bundle is
 * held, so Angular's early event contract replays the input; under incremental hydration once the
 * shell runs, holding the fixture's deferred chunk, so the block's queue replays it.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  act: () => Promise<void>,
  path = "/color-field",
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, path, info);

  if (!incremental) {
    try {
      await act();
    } finally {
      release();
    }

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

      if (source.includes("Attach colour field behavior")) {
        held = true;
        await gate;
      }

      await route.fulfill({ response });
    },
  );
  release();

  try {
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    await act();
    await expect.poll(() => held).toBe(true);
  } finally {
    releaseChunk();
  }
}

test("CP39: server HTML gives each colour field Input its text in the field's format, its ID, Field naming and no invalid state, and eager and incremental hydration keep them", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const inputs = ["field-input", "nullable-input", "alpha-input", "picker-input", "composer-input"];

  await fixture(page, "color-field", info, async () => {
    for (const name of inputs) {
      server[name] = await inputAttributes(out(page, name));
    }

    server["field-id"] = { id: await out(page, "field-input").getAttribute("id") };
  });

  const base = {
    type: "text",
    autocomplete: "off",
    spellcheck: "false",
    readonly: null,
    disabled: null,
    "aria-invalid": null,
    "aria-required": null,
    "aria-describedby": null,
  };

  expect(server["field-input"]).toEqual({
    ...base,
    value: accentText,
    "aria-required": "true",
    "aria-describedby": "field-description",
  });
  expect(server["nullable-input"]).toEqual({ ...base, value: "" });
  expect(server["alpha-input"]).toEqual({ ...base, value: "#3366ff80" });
  expect(server["picker-input"]).toEqual({ ...base, value: accentHsl });
  expect(server["composer-input"]).toEqual({ ...base, value: "hsl(0 100% 50%)" });
  expect(server["field-id"]!["id"]).toMatch(/^og-color-field-input-\w+$/);

  for (const name of inputs) {
    expect(await inputAttributes(out(page, name)), name).toEqual(server[name]);
    await expect(out(page, name), name).toHaveValue(server[name]!["value"]!);
  }

  await expect(out(page, "field-input")).toHaveAttribute("id", server["field-id"]!["id"]!);
  await expect(out(page, "field-input")).toHaveAccessibleName("Accent");
  await expect(out(page, "field-input")).toHaveAccessibleDescription("Type a colour.");
  await expect(out(page, "composer-input")).toHaveAttribute("id", "composer-input");
  await expect(out(page, "composer-input")).toHaveAccessibleName("Composer");
  await expect(out(page, "picker-input")).not.toHaveAttribute("aria-labelledby");
  await expect(out(page, "field-state")).toHaveAttribute("data-text", accentText);
  await expect(out(page, "field-state")).toHaveAttribute("data-invalid", "false");
});

test("CP40: a blur or Enter commits edited text once and shows it in the format; bare hex digits read as hex; text naming the current colour, the shown text and a blur without an edit write nothing; empty text writes null; Enter keeps its default", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");

  await input.focus();
  await leave(input);
  await commits(page, "field", []);
  await expect(out(page, "field-touches")).toHaveText("1");
  await expect(out(page, "field-touched")).toHaveText("true");

  await type(input, "#3366ff", "Enter");
  await expect(out(page, "field-value")).toHaveText("rgb(51 102 255)");
  await expect(input).toHaveValue("#3366ffff");
  await commits(page, "field", ["rgb(51 102 255)/rgb(51 102 255)"]);
  await expect(out(page, "field-changes")).toHaveText("rgb(51 102 255)");
  await expect(out(page, "field-enter")).toHaveText("false");
  // The Enter's native submit runs after the commit: the attempt and the save see the new colour.
  await expect(out(page, "field-attempts")).toHaveText("rgb(51 102 255)||1");
  await expect(out(page, "field-saves")).toHaveText("rgb(51 102 255)");
  await expect(out(page, "field-state")).toHaveAttribute("data-text", "#3366ffff");

  await type(input, "3366FF", "Tab");
  await expect(input).toHaveValue("#3366ffff");
  await type(input, "hsl(225 100% 60%)", "Tab");
  await expect(input).toHaveValue("#3366ffff");
  await expect(out(page, "field-value")).toHaveText("rgb(51 102 255)");
  await type(input, "#3366ffff", "Tab");
  await commits(page, "field", ["rgb(51 102 255)/rgb(51 102 255)"]);
  await expect(out(page, "field-changes")).toHaveText("rgb(51 102 255)");

  await type(input, "00ff00", "Tab");
  await expect(out(page, "field-value")).toHaveText("rgb(0 255 0)");
  await expect(input).toHaveValue("#00ff00ff");

  await type(input, "  ", "Tab");
  await expect(out(page, "field-value")).toHaveText("null");
  await expect(input).toHaveValue("");
  await commits(page, "field", [
    "rgb(51 102 255)/rgb(51 102 255)",
    "rgb(0 255 0)/rgb(0 255 0)",
    "null/null",
  ]);
  await expect(out(page, "field-errors")).toHaveText("required");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription("Type a colour. Fix the colour.");

  // `hsb(210 70% 50.4%)` shows as `hsb(210 70% 50%)`, which parses to another grey: untouched
  // text, Enter on it and an edit back to it write nothing; the exact brightness stays.
  const rounded = out(page, "rounded-input");

  await expect(rounded).toHaveValue("hsb(210 70% 50%)");
  await rounded.focus();
  await leave(rounded);
  expect(await model(page, "roundedValue")).toBe("50.4");
  await rounded.focus();
  await rounded.press("Enter");
  expect(await model(page, "roundedValue")).toBe("50.4");
  await rounded.fill("hsb(210 70% 5");
  await type(rounded, "hsb(210 70% 50%)", "Enter");
  await leave(rounded);
  expect(await model(page, "roundedValue")).toBe("50.4");
  await type(rounded, "hsb(210 70% 51%)", "Enter");
  expect(await model(page, "roundedValue")).toBe("51");
  await commits(page, "rounded", ["hsb(210 70% 51%)/hsb(210 70% 51%)"]);
});

test("CP41: unparseable text stays on blur or Enter, writes nothing and is a colorParse parse error, so submit() skips its action; a valid commit, an external write and a reset to the same value each replace the text and clear it", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");

  await type(input, "#12", "Enter");
  await expect(input).toHaveValue("#12");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  await expect(out(page, "field-state")).toHaveAttribute("data-invalid", "true");
  await expect(out(page, "field-state")).toHaveAttribute("data-text", "#12");
  await expect(out(page, "field-value")).toHaveText("hsb(210 70% 40%)");
  await commits(page, "field", []);
  // The Enter's native submit ran once, after the commit published the error; submit() skipped it.
  await expect(out(page, "field-attempts")).toHaveText("hsb(210 70% 40%)|colorParse|0");
  await expect(out(page, "field-saves")).toHaveText("");
  // submit() marked the field touched, so the Field shows the error.
  await expect(input).toHaveAttribute("aria-invalid", "true");

  await type(input, "#3366ff", "Enter");
  await expect(out(page, "field-errors")).toHaveText("");
  await expect(input).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "field-attempts")).toHaveText(
    "hsb(210 70% 40%)|colorParse|0 rgb(51 102 255)||1",
  );
  await expect(out(page, "field-saves")).toHaveText("rgb(51 102 255)");

  await type(input, "#zz", "Tab");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  await out(page, "field-reset").click();
  await expect(input).toHaveValue(accentText);
  await expect(out(page, "field-errors")).toHaveText("");

  await type(input, "#zz", "Tab");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  await out(page, "field-blue").click();
  await expect(input).toHaveValue("#3366ffff");
  await expect(out(page, "field-errors")).toHaveText("");

  await out(page, "field-reset").click();
  await expect(input).toHaveValue(accentText);
  await type(input, "#zz", "Tab");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  // A reset to the value already committed still replaces the text.
  await out(page, "field-reset").click();
  await expect(input).toHaveValue(accentText);
  await expect(out(page, "field-errors")).toHaveText("");
  await expect(out(page, "field-state")).toHaveAttribute("data-invalid", "false");
  await commits(page, "field", ["rgb(51 102 255)/rgb(51 102 255)"]);
});

test("CP42: text without alpha keeps the current alpha, text with it sets it, a null value takes opaque text, and hex hides alpha it keeps", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const alpha = out(page, "alpha-input");

  await expect(alpha).toHaveValue("#3366ff80");
  await type(alpha, "#ff0000", "Tab");
  await expect(out(page, "alpha-value")).toHaveText("rgb(255 0 0 / 0.5)");
  await expect(alpha).toHaveValue("#ff000080");
  await type(alpha, "rgb(0 255 0)", "Tab");
  await expect(out(page, "alpha-value")).toHaveText("rgb(0 255 0 / 0.5)");
  await type(alpha, "hsl(240 100% 50% / 1)", "Tab");
  await expect(out(page, "alpha-value")).toHaveText("hsl(240 100% 50%)");
  await expect(alpha).toHaveValue("#0000ffff");
  await type(alpha, "#f008", "Tab");
  await expect(out(page, "alpha-value")).toHaveText("rgb(255 0 0 / 0.53)");
  await expect(alpha).toHaveValue("#ff000088");
  await out(page, "alpha-toggle-format").click();
  await expect(alpha).toHaveValue("#ff0000");
  await type(alpha, "#00f", "Tab");
  await expect(out(page, "alpha-value")).toHaveText("rgb(0 0 255 / 0.53)");
  await expect(alpha).toHaveValue("#0000ff");
  await commits(page, "alpha", [
    "rgb(255 0 0 / 0.5)/rgb(255 0 0 / 0.5)",
    "rgb(0 255 0 / 0.5)/rgb(0 255 0 / 0.5)",
    "hsl(240 100% 50%)/hsl(240 100% 50%)",
    "rgb(255 0 0 / 0.53)/rgb(255 0 0 / 0.53)",
    "rgb(0 0 255 / 0.53)/rgb(0 0 255 / 0.53)",
  ]);

  const nullable = out(page, "nullable-input");

  await type(nullable, "#3366ff80", "Tab");
  await expect(out(page, "nullable-value")).toHaveText("rgb(51 102 255 / 0.5)");
  await expect(nullable).toHaveValue("rgb(51 102 255 / 0.5)");
  await type(nullable, "", "Tab");
  await expect(out(page, "nullable-value")).toHaveText("null");
  await type(nullable, "#36f", "Tab");
  await expect(out(page, "nullable-value")).toHaveText("rgb(51 102 255)");
  await commits(page, "nullable", [
    "rgb(51 102 255 / 0.5)/rgb(51 102 255 / 0.5)",
    "null/null",
    "rgb(51 102 255)/rgb(51 102 255)",
  ]);
});

test("CP43: a new format shows the colour in it, discarding unpublished text and clearing a parse error; a replacement format written in the same task as a blur applies before the blur's commit", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");

  await out(page, "field-toggle-format").click();
  await expect(input).toHaveValue(accentHsl);
  await type(input, "#12", "Tab");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  await out(page, "field-toggle-format").click();
  await expect(input).toHaveValue(accentText);
  await expect(out(page, "field-errors")).toHaveText("");

  // The composer's replacement format is a signal the field reads directly: written in the same
  // task as the blur, before any render or effect, it still applies before the blur's commit.
  const composer = out(page, "composer-input");

  await composer.fill("#3366ff");
  await composer.evaluate((element: HTMLElement) => {
    (window as unknown as FieldWindow).colorFieldFixture.format.set("hexa");
    element.blur();
  });
  await expect(composer).toHaveValue("#ff0000ff");
  await expect(out(page, "composer-value")).toHaveText("hsl(0 100% 50%)");
  await commits(page, "composer", []);
});

test("CP44: inside a picker the field edits the picker's colour: its parse error is the picker's and marks the Input invalid at once, another part's write clears it, the picker commits and touches while the field's own outputs stay silent, and the Field's shown errors mark the Input", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "picker-input");

  await input.fill("#12");
  await out(page, "picker-hue-thumb").focus();
  await expect(out(page, "picker-errors")).toHaveText("colorParse");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(out(page, "picker-touches")).toHaveText("0");
  // The parse error alone marks the Input: the bound field is untouched, so its errors aren't shown.
  await expect(out(page, "picker-touched")).toHaveText("false");
  await expect(out(page, "picker-field-state")).toHaveAttribute("data-invalid", "true");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "picker-value")).toHaveText("hsb(211 70% 40%)");
  await expect(input).toHaveValue("hsl(211 54% 26%)");
  await expect(out(page, "picker-errors")).toHaveText("");
  await expect(input).not.toHaveAttribute("aria-invalid");

  await input.focus();
  await type(input, "#3366ff", "Tab");
  await expect(out(page, "picker-hue-thumb")).toBeFocused();
  await expect(out(page, "picker-value")).toHaveText("rgb(51 102 255)");
  await expect(input).toHaveValue("hsl(225 100% 60%)");
  await expect(out(page, "picker-preview")).toHaveCSS("--og-color", "rgb(51 102 255)");
  await commits(page, "picker", [
    "hsb(211 70% 40%)/hsb(211 70% 40%)",
    "rgb(51 102 255)/rgb(51 102 255)",
  ]);
  await expect(out(page, "picker-field-own")).toHaveText("");
  await expect(out(page, "picker-field-state-log")).toHaveText("");
  await expect(out(page, "picker-touches")).toHaveText("0");
  await expect(out(page, "picker-touched")).toHaveText("false");
  await out(page, "picker-after").focus();
  await expect(out(page, "picker-touches")).toHaveText("1");
  await expect(out(page, "picker-touched")).toHaveText("true");
  await expect(out(page, "picker-field-touches")).toHaveText("0");

  // The shown required error alone marks the Input: the field holds no parse error.
  await out(page, "picker-null").click();
  await expect(input).toHaveValue("");
  await expect(out(page, "picker-errors")).toHaveText("required");
  await expect(out(page, "picker-field-state")).toHaveAttribute("data-invalid", "false");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await out(page, "picker-reset").click();
  await expect(input).toHaveValue(accentHsl);
  await expect(input).not.toHaveAttribute("aria-invalid");
  await out(page, "picker-focus").click();
  await expect(input).toBeFocused();
});

test("CP45: readonly makes the Input natively readonly and a commit writes nothing; disabled, the picker's or the field's own, disables it natively and marks the root", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");

  await out(page, "field-toggle-readonly").click();
  await expect(input).toHaveAttribute("readonly", "");
  await expect(out(page, "field-state")).toHaveAttribute("data-readonly", "true");
  await input.focus();
  await input.evaluate((element: HTMLInputElement) => {
    element.value = "#3366ff";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await leave(input);
  await expect(out(page, "field-value")).toHaveText("hsb(210 70% 40%)");
  await expect(out(page, "field-errors")).toHaveText("");
  await out(page, "field-toggle-readonly").click();
  await expect(input).not.toHaveAttribute("readonly");

  await out(page, "field-toggle-disabled").click();
  await expect(input).toBeDisabled();
  await expect(out(page, "field")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "field-state")).toHaveAttribute("data-disabled", "true");
  await out(page, "field-toggle-disabled").click();
  await expect(input).toBeEnabled();
  await expect(out(page, "field")).not.toHaveAttribute("data-disabled");

  await out(page, "picker-toggle-readonly").click();
  await expect(out(page, "picker-input")).toHaveAttribute("readonly", "");
  await out(page, "picker-toggle-readonly").click();
  await out(page, "picker-toggle-disabled").click();
  await expect(out(page, "picker-input")).toBeDisabled();
  await expect(out(page, "picker-field")).toHaveAttribute("data-disabled", "");
  await out(page, "picker-toggle-disabled").click();
  await out(page, "picker-toggle-field-disabled").click();
  await expect(out(page, "picker-input")).toBeDisabled();
  await expect(out(page, "picker")).not.toHaveAttribute("data-disabled");
  await out(page, "picker-focus").click();
  await expect(out(page, "picker-hue-thumb")).toBeFocused();
  await commits(page, "field", []);
  await commits(page, "picker", []);
});

test("CP46: replacement Options win: a factory field edits its replacement in its format, ignoring its decoy inputs, and a replacement Input ID is the one the Field's Label names", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "composer-input");

  await expect(input).toBeEnabled();
  await type(input, "#3366ff", "Tab");
  await expect(out(page, "composer-value")).toHaveText("rgb(51 102 255)");
  await expect(input).toHaveValue("hsl(225 100% 60%)");
  await commits(page, "composer", ["rgb(51 102 255)/rgb(51 102 255)"]);
  await out(page, "composer-toggle-disabled").click();
  await expect(input).toBeDisabled();
});

test("CP47: nothing commits while an input method composes: Enter is ignored, a blur commits once at the composition's end, a write during it replaces the text only at its end and drops the held blur, and the value attribute holds an untouched Input's text meanwhile", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");
  const compose = async (kind: "compositionstart" | "compositionend"): Promise<void> => {
    await input.evaluate((element, name) => {
      element.dispatchEvent(new CompositionEvent(name, { bubbles: true, data: "" }));
    }, kind);
  };

  // An untouched, server-rendered Input: a write during a composition leaves its live text.
  await input.focus();
  await compose("compositionstart");
  await out(page, "field-blue").dispatchEvent("click");
  await expect(out(page, "field-value")).toHaveText("rgb(51 102 255)");
  await page.evaluate(() => (window as unknown as FieldWindow).colorFieldFixture.detectChanges());
  await expect(input).toHaveValue(accentText);
  await compose("compositionend");
  await expect(input).toHaveValue("#3366ffff");

  await compose("compositionstart");
  await input.evaluate((element: HTMLInputElement) => {
    element.value = "#00ff00";
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
    );
  });
  await leave(input);
  await expect(out(page, "field-value")).toHaveText("rgb(51 102 255)");
  await commits(page, "field", []);
  await compose("compositionend");
  await expect(out(page, "field-value")).toHaveText("rgb(0 255 0)");
  await expect(input).toHaveValue("#00ff00ff");
  await commits(page, "field", ["rgb(0 255 0)/rgb(0 255 0)"]);

  await input.focus();
  await compose("compositionstart");
  await input.evaluate((element: HTMLInputElement) => {
    element.value = "#ff00ff";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.evaluate(() => {
    const target = window as unknown as FieldWindow;

    target.colorFieldFixture.fieldForm.color().value.set(null);
    target.colorFieldFixture.detectChanges();
  });
  await expect(input).toHaveValue("#ff00ff");
  await leave(input);
  await compose("compositionend");
  await expect(input).toHaveValue("");
  await expect(out(page, "field-value")).toHaveText("null");
  await commits(page, "field", ["rgb(0 255 0)/rgb(0 255 0)"]);
});

test("CP47 Enter: an Enter whose event says it composes or carries keyCode 229 commits nothing, nor does a plain Enter during an open composition or that composition's end, or one whose default a listener prevented; a plain Enter then commits the text; in Chromium a native composition's text commits on the following Enter", async ({
  page,
  browserName,
}, info) => {
  await fixture(page, "color-field", info);
  // The nullable field is outside any form, so no Enter submits.
  const input = out(page, "nullable-input");

  await input.fill("#3366ff");
  // A plain Enter while a composition is open, then the composition's end: neither commits.
  await input.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(await model(page, "nullableValue")).toBe("null");
  await input.evaluate((element) => {
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  });
  expect(await model(page, "nullableValue")).toBe("null");
  await input.evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
    );
  });
  expect(await model(page, "nullableValue")).toBe("null");
  await input.evaluate((element) => {
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });

    Object.defineProperty(enter, "keyCode", { value: 229 });
    element.dispatchEvent(enter);
  });
  expect(await model(page, "nullableValue")).toBe("null");
  // A genuine Enter whose default a listener before the Input's prevented.
  await page.evaluate(() => {
    document.addEventListener("keydown", (event) => event.preventDefault(), {
      capture: true,
      once: true,
    });
  });
  await input.press("Enter");
  expect(await model(page, "nullableValue")).toBe("null");
  await input.press("Enter");
  expect(await model(page, "nullableValue")).toBe("rgb(51 102 255)");
  await expect(input).toHaveValue("rgb(51 102 255)");
  await commits(page, "nullable", ["rgb(51 102 255)/rgb(51 102 255)"]);

  if (browserName !== "chromium") {
    return;
  }

  // A real input-method composition through CDP: nothing commits while it composes or when it
  // ends; the following Enter commits its text, and a blur during a second one commits once the
  // browser ends it.
  const cdp = await page.context().newCDPSession(page);
  const ends = async (): Promise<number> =>
    (await logNow(page, "nullableEvents")).filter((entry) => entry === "compositionend:live")
      .length;
  const endsBefore = await ends();

  await input.selectText();
  await cdp.send("Input.imeSetComposition", { text: "#0f0", selectionStart: 4, selectionEnd: 4 });
  await input.press("Enter");
  expect(await model(page, "nullableValue")).toBe("rgb(51 102 255)");
  await cdp.send("Input.insertText", { text: "#0f0" });
  // The browser's own composition end reached the Input and left its text pending.
  await expect.poll(ends).toBe(endsBefore + 1);
  await expect(input).toHaveValue("#0f0");
  expect(await model(page, "nullableValue")).toBe("rgb(51 102 255)");
  expect(await logNow(page, "nullable")).toHaveLength(1);
  await input.press("Enter");
  expect(await model(page, "nullableValue")).toBe("rgb(0 255 0)");
  await input.selectText();
  await cdp.send("Input.imeSetComposition", { text: "#f00", selectionStart: 4, selectionEnd: 4 });
  await leave(input);
  await expect(input).toHaveValue("rgb(255 0 0)");
  await commits(page, "nullable", [
    "rgb(51 102 255)/rgb(51 102 255)",
    "rgb(0 255 0)/rgb(0 255 0)",
    "rgb(255 0 0)/rgb(255 0 0)",
  ]);
});

test("CP48: removing only the Input, or the whole field, clears a published parse error; a second field on one owner fails; a valueChange handler that restores the picker gets one commit carrying it, and one that blurs the Input adds none", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "color-field", info);
  const input = out(page, "field-input");

  await out(page, "field-toggle-format").click();
  await expect(input).toHaveValue(accentHsl);
  await type(input, "#12", "Tab");
  await expect(out(page, "field-errors")).toHaveText("colorParse");
  await out(page, "field-toggle-input").click();
  await expect(out(page, "field-errors")).toHaveText("");
  await expect(out(page, "field-state")).toHaveAttribute("data-invalid", "false");
  await expect(out(page, "field-state")).toHaveAttribute("data-text", accentText);
  await out(page, "field-toggle-input").click();
  await expect(input).toHaveValue(accentHsl);

  const pickerInput = out(page, "picker-input");

  await type(pickerInput, "#12", "Tab");
  await expect(out(page, "picker-errors")).toHaveText("colorParse");
  await out(page, "picker-toggle-field").click();
  await expect(out(page, "picker-errors")).toHaveText("");
  await expect(out(page, "picker-field-state-log")).toHaveText("complete");
  await out(page, "picker-toggle-field").click();
  await expect(pickerInput).toHaveValue(accentHsl);

  await out(page, "picker-arm-restore").click();
  await type(pickerInput, "#3366ff", "Tab");
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await expect(pickerInput).toHaveValue(accentHsl);
  await commits(page, "picker", ["hsb(210 70% 40%)/hsb(210 70% 40%)"]);

  await out(page, "picker-arm-blur").click();
  await pickerInput.focus();
  await type(pickerInput, "#3366ff", "Enter");
  await expect(out(page, "picker-value")).toHaveText("rgb(51 102 255)");
  await expect(pickerInput).not.toBeFocused();
  await commits(page, "picker", [
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
    "rgb(51 102 255)/rgb(51 102 255)",
  ]);

  const show = async (flags: Record<string, boolean>): Promise<void> => {
    await page.evaluate((next) => {
      const fixture = (window as unknown as FieldWindow).colorFieldFixture;

      for (const [flag, value] of Object.entries(next)) {
        fixture.flags[flag]!.set(value);
      }

      fixture.detectChanges();
    }, flags);
  };

  // Each handler below renders its change inside the write, before the commit would emit.
  // Removing only the Input: the field lives, so the commit emits, its text canonical in `hexa`.
  await out(page, "picker-arm-remove-input").click();
  await type(pickerInput, "00ff00", "Enter");
  await expect(pickerInput).toHaveCount(0);
  await show({ pickerInputShown: true });
  await expect(pickerInput).toHaveValue("hsl(120 100% 50%)");

  // Swapping to the second field, in `hexa`: its Input shows the canonical text as the commit emits.
  await out(page, "picker-arm-swap").click();
  await type(pickerInput, "ff0000", "Enter");
  await expect(out(page, "picker-second-input")).toHaveValue("#ff0000ff");
  await show({ pickerSecondField: false, pickerInputShown: true });
  await expect(pickerInput).toHaveValue("hsl(0 100% 50%)");

  // A restore on change and a blur in the commit handler: one commit carrying the restored colour,
  // whose text the Input already shows; the nested blur adds nothing.
  await out(page, "picker-arm-restore").click();
  await out(page, "picker-arm-commit-blur").click();
  await type(pickerInput, "0000ff", "Enter");
  await expect(pickerInput).not.toBeFocused();
  await expect(pickerInput).toHaveValue(accentHsl);

  // Removing the whole field: the colour is written, but a destroyed field commits nothing.
  await out(page, "picker-arm-remove-field").click();
  await type(pickerInput, "ffff00", "Tab");
  await expect(out(page, "picker-field")).toHaveCount(0);
  await expect(out(page, "picker-value")).toHaveText("rgb(255 255 0)");
  await expect(out(page, "picker-field-state-log")).toHaveText("complete complete");
  await commits(page, "picker", [
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
    "rgb(51 102 255)/rgb(51 102 255)",
    "rgb(0 255 0)/rgb(0 255 0)",
    "rgb(255 0 0)/rgb(255 0 0)",
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
  ]);
  expect(await logNow(page, "pickerSamples")).toEqual([
    `${accentHsl}|${accentHsl}`,
    "hsl(225 100% 60%)|hsl(225 100% 60%)",
    "#00ff00ff|-",
    "#ff0000ff|#ff0000ff",
    `${accentHsl}|${accentHsl}`,
  ]);
  await out(page, "picker-toggle-field").click();

  const message = "A colour owner supports only one mounted ogColorFieldInput.";

  await out(page, "picker-toggle-second").click();
  await expect.poll(() => runtimeErrors.records.some(isMessage(message))).toBe(true);
  runtimeErrors.expectExactly([{ description: "second field", matches: isMessage(message) }]);
});

test("CP49 replay: text left or entered before hydration commits once when the field hydrates, touching once for a blur; unparseable text publishes its error", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await type(out(page, "field-input"), "#3366ff", null);
    await leave(out(page, "field-input"));
    await type(out(page, "picker-input"), "#12", null);
    await leave(out(page, "picker-input"));
    // Last, so no blur follows the Enter; the alpha field is outside any form, so the Enter
    // submits nothing before hydration.
    await type(out(page, "alpha-input"), "#ff0000", "Enter");
  });
  await expect(out(page, "field-value")).toHaveText("rgb(51 102 255)");
  await expect(out(page, "field-input")).toHaveValue("#3366ffff");
  await commits(page, "field", ["rgb(51 102 255)/rgb(51 102 255)"]);
  await expect(out(page, "field-touches")).toHaveText("1");
  await expect(out(page, "picker-errors")).toHaveText("colorParse");
  await expect(out(page, "picker-input")).toHaveValue("#12");
  await commits(page, "picker", []);
  await expect(out(page, "alpha-value")).toHaveText("rgb(255 0 0 / 0.5)");
  await expect(out(page, "alpha-input")).toHaveValue("#ff000080");
  await expect(out(page, "alpha-input")).toBeFocused();
  await commits(page, "alpha", ["rgb(255 0 0 / 0.5)/rgb(255 0 0 / 0.5)"]);
  await retained(page, info);
});

test("CP49 replay: text typed before hydration with no blur or Enter stays an uncommitted edit, which a later live blur commits", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await type(out(page, "nullable-input"), "#00ff00", null);
  });
  // Replay has delivered the typed text's `input` to the hydrated Input (Firefox's typing also
  // replays a `compositionend` before it), and nothing live has reached it.
  await expect(out(page, "nullable-events")).toContainText("input:replayed");
  expect(
    (await logNow(page, "nullableEvents")).filter((entry) => !entry.endsWith(":replayed")),
  ).toEqual([]);
  await expect(out(page, "nullable-input")).toBeFocused();
  await expect(out(page, "nullable-input")).toHaveValue("#00ff00");
  expect(await model(page, "nullableValue")).toBe("null");
  expect(await logNow(page, "nullable")).toEqual([]);
  await retained(page, info);
  await leave(out(page, "nullable-input"));
  expect(await model(page, "nullableValue")).toBe("rgb(0 255 0)");
  await commits(page, "nullable", ["rgb(0 255 0)/rgb(0 255 0)"]);
});

test("CP49 replay: an Enter or blur followed by more typing before hydration commits nothing, leaving the later text an uncommitted edit, which a later live Enter commits once", async ({
  page,
}, info) => {
  const input = out(page, "nullable-input");

  await beforeHydration(page, info, async () => {
    await type(input, "#3366ff", "Enter");
    await type(input, "#ff0000", null);
    await leave(input);
    await type(input, "#00ff00", null);
  });
  // Replay has delivered the Enter, the blur and the typing after them, and nothing live has
  // reached the Input.
  await expect(out(page, "nullable-events")).toHaveText(
    /keydown:replayed .*blur:replayed .*input:replayed$/,
  );
  const events = await logNow(page, "nullableEvents");

  expect(events.filter((entry) => !entry.endsWith(":replayed"))).toEqual([]);
  expect(
    events.filter((entry) => !entry.startsWith("input:") && !entry.startsWith("compositionend:")),
  ).toEqual(["keydown:replayed", "blur:replayed"]);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("#00ff00");
  expect(await model(page, "nullableValue")).toBe("null");
  expect(await logNow(page, "nullable")).toEqual([]);
  await retained(page, info);
  await input.press("Enter");
  await leave(input);
  expect(await model(page, "nullableValue")).toBe("rgb(0 255 0)");
  await commits(page, "nullable", ["rgb(0 255 0)/rgb(0 255 0)"]);
});

test("CP49 replay: a blur held before hydration is dropped once the user edits live: the replayed blur, arriving after the edit, commits nothing; the live blur does", async ({
  page,
}, info) => {
  // Eager replay waits for stability, so a live edit can reach the Input before it; a deferred
  // block replays its queue as it hydrates, before any live edit (the case above).
  if (info.project.metadata.hydration === "incremental") {
    return;
  }

  const release = await bootstrapHeld(page, "/color-field?hold-stability", info);
  const input = out(page, "field-input");

  try {
    await type(input, "#3366ff", null);
    await leave(input);
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("acceptance-color-field-fixture")).toHaveAttribute(
    "data-client-rendered",
    "true",
  );
  // Attached, with replay held: nothing has run yet.
  expect(await model(page, "fieldModel")).toBe("hsb(210 70% 40%)");
  await type(input, "#00ff00", null);
  await page.evaluate(() => (window as unknown as FieldWindow).colorFieldReleaseStability?.());
  // The replayed blur reaches the Input (the fixture's own blur listener counts it); the edited
  // field writes nothing.
  await expect(out(page, "field-blurs")).toHaveText("1");
  expect(await model(page, "fieldModel")).toBe("hsb(210 70% 40%)");
  expect(await logNow(page, "field")).toEqual([]);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("#00ff00");
  await leave(input);
  expect(await model(page, "fieldModel")).toBe("rgb(0 255 0)");
  await commits(page, "field", ["rgb(0 255 0)/rgb(0 255 0)"]);
  await retained(page, info);
});

/** Loads the split fixture with each block dormant under incremental hydration. */
async function splitFixture(page: Page, info: TestInfo): Promise<boolean> {
  const release = await bootstrapHeld(page, "/color-field-split", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");

  return info.project.metadata.hydration === "incremental";
}

test("CP50 split: a field hydrating after its picker's colour changed shows the new colour's text, discarding text typed against the old one, and commits nothing", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  let releaseChunk!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  let held = false;

  if (incremental) {
    await page.route(
      (url) => /\.m?js$/.test(url.pathname),
      async (route) => {
        const response = await route.fetch();
        const source = await response.text();

        if (source.includes("Split colour field")) {
          held = true;
          await gate;
        }

        await route.fulfill({ response });
      },
    );
  }

  await splitFixture(page, info);
  const input = out(page, "split-input");

  try {
    if (incremental) {
      await expect(input).toHaveValue(accentText);
      await expect(input).toHaveAttribute("data-attached", "false");
      // A click is the interaction that hydrates the block; the edit then waits in its queue.
      await input.click();
      await input.fill("#00ff00");
      await expect.poll(() => held).toBe(true);
    }

    await out(page, "split-write").dispatchEvent("click");
    await expect(out(page, "split-value")).toHaveText("rgb(51 102 255)");
  } finally {
    releaseChunk();
  }

  await expect(input).toHaveAttribute("data-attached", "true");
  // The server's Input is the one that hydrated.
  await retained(page, info);
  await expect(input).toHaveValue("#3366ffff");
  await leave(input);
  await expect(out(page, "split-value")).toHaveText("rgb(51 102 255)");
  await expect(out(page, "split-commits")).toHaveText("");
});

test("CP51: server HTML checks the first swatch rendering as the group's value and makes it the tab stop, paints each swatch's and preview's --og-color, disables a disabled swatch natively, and hydration keeps them; a picker's group over an unmatched colour checks none", async ({
  page,
}, info) => {
  const ids = [...swatchIds, "picker-rose", "picker-blue"];
  const server: Record<string, Attributes> = {};
  const previews: Record<string, string> = {};

  await fixture(page, "color-field", info, async () => {
    for (const id of ids) {
      server[id] = await swatchAttributes(out(page, id));
    }

    for (const id of ["preview-field", "preview-null", "preview-role", "picker-preview"]) {
      previews[id] = await colorProperty(out(page, id));
    }
  });

  const swatch = (checked: string, tabindex: string, color: string, disabled: string | null) => ({
    role: "radio",
    checked,
    tabindex,
    disabled,
    color,
  });

  expect(server["swatch-rose"]).toEqual(swatch("false", "-1", "rgb(225 29 72)", null));
  expect(server["swatch-red"]).toEqual(swatch("true", "0", "rgb(255 0 0)", null));
  expect(server["swatch-pure"]).toEqual(swatch("false", "-1", "rgb(255 0 0)", null));
  expect(server["swatch-blue"]).toEqual(swatch("false", "-1", "rgb(37 99 235)", null));
  expect(server["swatch-grey"]).toEqual(swatch("false", "-1", "rgb(128 128 128)", ""));
  expect(server["picker-rose"]).toEqual(swatch("false", "0", "rgb(225 29 72)", null));
  expect(server["picker-blue"]).toEqual(swatch("false", "-1", "rgb(51 102 255)", null));
  expect(previews).toEqual({
    "preview-field": "rgb(31 66 102)",
    "preview-null": "initial",
    "preview-role": "rgb(225 29 72)",
    "picker-preview": "rgb(31 66 102)",
  });

  for (const id of ids) {
    expect(await swatchAttributes(out(page, id)), id).toEqual(server[id]);
  }

  await expect(out(page, "swatches")).toHaveAttribute("role", "radiogroup");
  await expect(out(page, "swatch-red")).toHaveAttribute("data-checked", "");
  await expect(out(page, "preview-field")).toHaveAttribute("role", "img");
  await expect(out(page, "preview-field")).toHaveAccessibleName("Accent preview");
});

test("CP52: a click or an arrow move checks a swatch, writing its colour and committing once; arrows wrap over enabled swatches and skip a disabled one; Home and End reach the ends; a value no swatch renders checks none and makes the first enabled swatch the tab stop", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);

  await out(page, "swatch-rose").click();
  await onlyChecked(page, swatchIds, "swatch-rose");
  await expect(out(page, "swatches-value")).toHaveText("rgb(225 29 72)");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "swatch-red")).toBeFocused();
  await expect(out(page, "swatches-value")).toHaveText("rgb(255 0 0)");
  await page.keyboard.press("ArrowRight");
  await onlyChecked(page, swatchIds, "swatch-pure");
  await expect(out(page, "swatches-value")).toHaveText("hsb(0 100% 100%)");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "swatch-rose")).toBeFocused();
  await onlyChecked(page, swatchIds, "swatch-rose");
  await page.keyboard.press("End");
  await onlyChecked(page, swatchIds, "swatch-blue");
  await page.keyboard.press("Home");
  await onlyChecked(page, swatchIds, "swatch-rose");
  await commits(page, "swatches", [
    "rgb(225 29 72)/rgb(225 29 72)",
    "rgb(255 0 0)/rgb(255 0 0)",
    "hsb(0 100% 100%)/hsb(0 100% 100%)",
    "rgb(37 99 235)/rgb(37 99 235)",
    "rgb(225 29 72)/rgb(225 29 72)",
    "rgb(37 99 235)/rgb(37 99 235)",
    "rgb(225 29 72)/rgb(225 29 72)",
  ]);
  await expect(out(page, "swatches-changes")).toHaveText(
    "rgb(225 29 72) rgb(255 0 0) hsb(0 100% 100%) rgb(37 99 235) rgb(225 29 72) rgb(37 99 235) rgb(225 29 72)",
  );
  // Clicking the checked swatch writes nothing: both logs are as they were, read right after.
  await out(page, "swatch-rose").click();
  expect(await logNow(page, "swatches")).toHaveLength(7);
  expect(await logNow(page, "swatchesChanges")).toHaveLength(7);

  for (const write of ["swatches-unmatched", "swatches-null"]) {
    await out(page, write).click();
    await checked(page, swatchIds, "false");
    await expect(out(page, "swatch-rose"), write).toHaveAttribute("tabindex", "0");
  }
});

test("CP53: the checked swatch is the last activated one while its colour renders as the value, else the first in DOM order that does: activating an identical preset moves the check without a write, another rendering of the same colour writes it, and a reordered list re-projects", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);

  await onlyChecked(page, swatchIds, "swatch-red");
  await out(page, "swatch-pure").click();
  await onlyChecked(page, swatchIds, "swatch-pure");
  await expect(out(page, "swatches-value")).toHaveText("hsb(0 100% 100%)");
  await commits(page, "swatches", []);
  // The last activated swatch persists through a value no swatch renders and back.
  await out(page, "swatches-unmatched").click();
  await checked(page, swatchIds, "false");
  await out(page, "swatches-hsb-red").click();
  await onlyChecked(page, swatchIds, "swatch-pure");
  await out(page, "swatch-red").click();
  await onlyChecked(page, swatchIds, "swatch-red");
  await expect(out(page, "swatches-value")).toHaveText("rgb(255 0 0)");
  await commits(page, "swatches", ["rgb(255 0 0)/rgb(255 0 0)"]);
  await out(page, "swatches-hsb-red").click();
  await onlyChecked(page, swatchIds, "swatch-red");
});

test("CP53 order: a keyed list reordered, then a value change, projects onto the first matching swatch in the new DOM order, the same node, which becomes the tab stop", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const pure = await out(page, "swatch-pure").elementHandle();

  await out(page, "swatches-reverse").click();
  await out(page, "swatches-null").click();
  await checked(page, swatchIds, "false");
  await out(page, "swatches-rgb-red").click();
  await onlyChecked(page, swatchIds, "swatch-pure");
  expect(
    await pure!.evaluate((element) => ({
      connected: element.isConnected,
      checked: element.getAttribute("aria-checked"),
      tabindex: element.getAttribute("tabindex"),
    })),
  ).toEqual({ connected: true, checked: "true", tabindex: "0" });
  await expect(out(page, "swatch-red")).toHaveAttribute("tabindex", "-1");
});

test("CP54: inside a picker a swatch writes the picker's colour, which its other parts show: the picker commits and touches once focus leaves it, the group's own outputs stay silent, and the picker's readonly, disabled and shown errors reach the group", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const swatches = ["picker-rose", "picker-blue"];

  await out(page, "picker-rose").click();
  await onlyChecked(page, swatches, "picker-rose");
  await expect(out(page, "picker-value")).toHaveText("rgb(225 29 72)");
  await expect(out(page, "picker-input")).toHaveValue("hsl(347 77% 50%)");
  await expect(out(page, "picker-preview")).toHaveCSS("--og-color", "rgb(225 29 72)");
  await page.keyboard.press("ArrowRight");
  await onlyChecked(page, swatches, "picker-blue");
  await expect(out(page, "picker-value")).toHaveText("hsl(225 100% 60%)");
  await commits(page, "picker", [
    "rgb(225 29 72)/rgb(225 29 72)",
    "hsl(225 100% 60%)/hsl(225 100% 60%)",
  ]);
  await expect(out(page, "picker-swatches-own")).toHaveText("");
  await expect(out(page, "picker-swatches-state-log")).toHaveText("");
  await expect(out(page, "picker-touches")).toHaveText("0");
  await out(page, "picker-after").focus();
  await expect(out(page, "picker-touches")).toHaveText("1");
  await expect(out(page, "picker-swatches-touches")).toHaveText("0");

  await out(page, "picker-toggle-readonly").click();
  await expect(out(page, "picker-swatches")).toHaveAttribute("aria-readonly", "true");
  await out(page, "picker-rose").click();
  await expect(out(page, "picker-value")).toHaveText("hsl(225 100% 60%)");
  await onlyChecked(page, swatches, "picker-blue");
  await out(page, "picker-toggle-readonly").click();
  await expect(out(page, "picker-swatches")).not.toHaveAttribute("aria-readonly");
  await out(page, "picker-toggle-disabled").click();
  await expect(out(page, "picker-rose")).toBeDisabled();
  await expect(out(page, "picker-blue")).toBeDisabled();
  await out(page, "picker-toggle-disabled").click();
  await out(page, "picker-null").click();
  await checked(page, swatches, "false");
  await expect(out(page, "picker-swatches")).toHaveAttribute("aria-invalid", "true");
  await out(page, "picker-reset").click();
  await expect(out(page, "picker-swatches")).not.toHaveAttribute("aria-invalid");
  await commits(page, "picker", [
    "rgb(225 29 72)/rgb(225 29 72)",
    "hsl(225 100% 60%)/hsl(225 100% 60%)",
  ]);
});

test("CP55: a readonly group marks aria-readonly and a click or arrow move writes nothing; a disabled group disables every swatch natively and reports it in State", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);

  await out(page, "swatches-toggle-readonly").click();
  await expect(out(page, "swatches")).toHaveAttribute("aria-readonly", "true");
  await out(page, "swatch-rose").click();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "swatches-value")).toHaveText("hsb(0 100% 100%)");
  await onlyChecked(page, swatchIds, "swatch-red");
  await out(page, "swatches-toggle-readonly").click();
  await expect(out(page, "swatches")).not.toHaveAttribute("aria-readonly");

  await out(page, "swatches-toggle-disabled").click();

  for (const id of swatchIds) {
    await expect(out(page, id), id).toBeDisabled();
  }

  await expect(out(page, "swatches-state")).toHaveAttribute("data-disabled", "true");
  await out(page, "swatches-toggle-disabled").click();
  await expect(out(page, "swatch-rose")).toBeEnabled();
  await expect(out(page, "swatch-grey")).toBeDisabled();
  await expect(out(page, "swatches-state")).toHaveAttribute("data-disabled", "false");
  await commits(page, "swatches", []);
});

test("CP56: in a Field the group is named by the Label, described by the Description, required and invalid with the Field's shown errors, touches once focus leaves it, and focusBoundControl() focuses its tab stop", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const group = out(page, "swatches");

  await expect(group).toHaveAccessibleName("Preset");
  await expect(group).toHaveAccessibleDescription("Pick a preset.");
  await expect(group).toHaveAttribute("aria-required", "true");
  await expect(group).not.toHaveAttribute("aria-invalid");
  await out(page, "swatches-focus").click();
  await expect(out(page, "swatch-red")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "swatches-touches")).toHaveText("0");
  await out(page, "swatches-after").focus();
  await expect(out(page, "swatches-touches")).toHaveText("1");
  await out(page, "swatches-null").click();
  await expect(group).toHaveAttribute("aria-invalid", "true");
  await expect(group).toHaveAccessibleDescription("Pick a preset. Pick one.");
  await out(page, "swatches-reset").click();
  await expect(group).not.toHaveAttribute("aria-invalid");
  // The ArrowRight activated Pure red, identical to the reset value, so it stays the checked one.
  await onlyChecked(page, swatchIds, "swatch-pure");
});

test("CP57: replacement Options win: a factory group edits its replacement, ignoring its decoy inputs, and a fixed-colour swatch paints and matches its replacement colour, not its decoy", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const swatches = ["swatch-fixed", "swatch-composer-rose"];

  await expect(out(page, "swatch-fixed")).toHaveAttribute("aria-checked", "true");
  expect(await colorProperty(out(page, "swatch-fixed"))).toBe("rgb(51 102 255)");
  await out(page, "swatch-composer-rose").click();
  await onlyChecked(page, swatches, "swatch-composer-rose");
  await expect(out(page, "swatch-composer-value")).toHaveText("rgb(225 29 72)");
  await commits(page, "swatch-composer", ["rgb(225 29 72)/rgb(225 29 72)"]);
  await out(page, "swatch-composer-toggle-disabled").click();
  await expect(out(page, "swatch-fixed")).toBeDisabled();
  await expect(out(page, "swatch-composer-rose")).toBeDisabled();
});

test("CP58: a swatch's colour changing re-projects the check without a write, and a colour text OrigamiColor.parse rejects throws a TypeError when bound", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "color-field", info);

  await out(page, "swatches-blue").click();
  await onlyChecked(page, swatchIds, "swatch-blue");
  await out(page, "swatches-darker-blue").click();
  await expect(out(page, "swatch-blue")).toHaveCSS("--og-color", "rgb(29 78 216)");
  await checked(page, swatchIds, "false");
  await out(page, "swatches-darker-blue").click();
  await onlyChecked(page, swatchIds, "swatch-blue");
  await expect(out(page, "swatches-value")).toHaveText("rgb(37 99 235)");
  await commits(page, "swatches", []);

  const message = 'ogColorSwatchItem: "nope" is not a colour OrigamiColor.parse accepts';
  await out(page, "bad-toggle").click();
  await expect.poll(() => runtimeErrors.records.some(isMessage(message))).toBe(true);
  runtimeErrors.expectExactly([
    { description: "unparseable swatch colour", matches: isMessage(message) },
  ]);
});

test("CP59: removing the last activated swatch falls back to the first that renders as the value; removing a picker's group completes its State valueCommit; a picker valueChange handler that restores the colour gets one commit carrying it and replaces the field's published invalid text, clearing its parse error", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);

  // Pure red, then Red: the last activated swatch is Red, over a value both render.
  await out(page, "swatch-pure").click();
  await out(page, "swatches-hsb-red").click();
  await onlyChecked(page, swatchIds, "swatch-pure");
  await out(page, "swatch-red").click();
  await out(page, "swatches-hsb-red").click();
  await onlyChecked(page, swatchIds, "swatch-red");
  await out(page, "swatches-toggle-red").click();
  await expect(out(page, "swatch-red")).toHaveCount(0);
  await onlyChecked(
    page,
    ["swatch-rose", "swatch-pure", "swatch-blue", "swatch-grey"],
    "swatch-pure",
  );
  await out(page, "swatches-toggle-red").click();
  await onlyChecked(page, swatchIds, "swatch-red");

  // A restore of the same colour object still replaces the field's published invalid text and
  // clears its parse error: after a swatch click, which lets the form save, and after a hue key.
  const pickerInput = out(page, "picker-input");

  await type(pickerInput, "#12", "Tab");
  await expect(out(page, "picker-errors")).toHaveText("colorParse");
  await out(page, "picker-arm-restore").click();
  await out(page, "picker-rose").click();
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await expect(pickerInput).toHaveValue(accentHsl);
  await expect(out(page, "picker-errors")).toHaveText("");
  await checked(page, ["picker-rose", "picker-blue"], "false");
  await commits(page, "picker", ["hsb(210 70% 40%)/hsb(210 70% 40%)"]);
  await out(page, "picker-submit").click();
  await expect(out(page, "picker-saves")).toHaveText("hsb(210 70% 40%)");

  await type(pickerInput, "nope", "Tab");
  await expect(out(page, "picker-errors")).toHaveText("colorParse");
  await expect(pickerInput).toHaveValue("nope");
  await out(page, "picker-arm-restore").click();
  await out(page, "picker-hue-thumb").focus();
  await page.keyboard.press("ArrowRight");
  await commits(page, "picker", [
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
  ]);
  await expect(out(page, "picker-value")).toHaveText("hsb(210 70% 40%)");
  await expect(pickerInput).toHaveValue(accentHsl);
  await expect(out(page, "picker-errors")).toHaveText("");
  await out(page, "picker-toggle-swatches").click();
  await expect(out(page, "picker-swatches-state-log")).toHaveText("complete");

  // A valueChange handler that removes the group, rendered inside the write: the colour is
  // written, but the destroyed group commits nothing.
  await out(page, "picker-toggle-swatches").click();
  await out(page, "picker-arm-remove-swatches").click();
  await out(page, "picker-blue").click();
  await expect(out(page, "picker-swatches")).toHaveCount(0);
  await expect(out(page, "picker-value")).toHaveText("hsl(225 100% 60%)");
  await expect(out(page, "picker-swatches-state-log")).toHaveText("complete complete");
  expect(await logNow(page, "picker")).toEqual([
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
    "hsb(210 70% 40%)/hsb(210 70% 40%)",
  ]);
});

test("CP60 replay: a swatch clicked before hydration is checked, written and committed once when the group hydrates", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await out(page, "swatch-rose").click();
  });
  await onlyChecked(page, swatchIds, "swatch-rose");
  await expect(out(page, "swatches-value")).toHaveText("rgb(225 29 72)");
  await commits(page, "swatches", ["rgb(225 29 72)/rgb(225 29 72)"]);
  await retained(page, info);
});

test("CP60 split: under incremental hydration a dormant swatch keeps its server check beside the live swatch the group projects until it hydrates; rendered at once, only the first matching swatch is checked", async ({
  page,
}, info) => {
  const incremental = await splitFixture(page, info);
  const swatches = ["split-pure", "split-red"];

  if (incremental) {
    // Two radios read checked and two are tab stops while Pure red's block is dormant.
    await checked(page, swatches, "true");
    expect(await splitChanges(page)).toEqual([]);

    for (const id of swatches) {
      await expect(out(page, id), id).toHaveAttribute("tabindex", "0");
    }

    await page.evaluate(() => {
      (window as unknown as FieldWindow).colorFieldSplitFixture.hydrateItems.set(true);
    });
    await expect(out(page, "split-pure")).toHaveAttribute("data-client-rendered", "true");
  }

  await onlyChecked(page, swatches, "split-pure");
  await expect(out(page, "split-pure")).toHaveAttribute("tabindex", "0");
  await expect(out(page, "split-red")).toHaveAttribute("tabindex", "-1");
  await expect(out(page, "split-swatches-value")).toHaveText("hsb(0 100% 100%)");
  await expect(out(page, "split-swatches-commits")).toHaveText("");
  // Neither attachment wrote the group's value, not even an equal colour.
  expect(await splitChanges(page)).toEqual([]);
  // The server's Pure red is the node that hydrated.
  await retained(page, info);
});

test("CP61: a preview paints its colour as --og-color and a null colour as initial, so a consumer fallback shows inside a coloured picker; it is an image an authored role replaces", async ({
  page,
}, info) => {
  await fixture(page, "color-field", info);
  const preview = out(page, "preview-field");
  const inside = out(page, "preview-inside");

  await out(page, "field-blue").click();
  await expect.poll(() => colorProperty(preview)).toBe("rgb(51 102 255)");
  await out(page, "field-null").click();
  await expect.poll(() => colorProperty(preview)).toBe("initial");
  await expect(preview).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(inside).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await out(page, "preview-rose").click();
  await expect(inside).toHaveCSS("background-color", "rgb(225, 29, 72)");
  await out(page, "preview-clear").click();
  await expect(inside).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(out(page, "preview-picker")).not.toHaveCSS("--og-color", "initial");
  await expect(inside).toHaveAttribute("role", "img");
  await expect(inside).toHaveAccessibleName("Inside");
  await expect(out(page, "preview-role")).toHaveAttribute("role", "presentation");
});

async function sliderAttributes(thumb: Locator, root: Locator): Promise<Attributes> {
  const attributes = await thumb.evaluate((element) => ({
    role: element.getAttribute("role"),
    tabindex: element.getAttribute("tabindex"),
    now: element.getAttribute("aria-valuenow"),
    text: element.getAttribute("aria-valuetext"),
  }));
  const stops = await root.evaluate((element) => {
    return (element as HTMLElement).style.getPropertyValue("--og-color-slider-stops");
  });

  return { ...attributes, stops };
}

/** Whether focus is outside `container`. */
async function focusOutside(page: Page, container: Locator): Promise<boolean> {
  return container.evaluate((element) => !element.contains(document.activeElement));
}

test("CP62: a theme picker starts empty with its sliders' server ARIA and gradients, takes hue and brightness from its sliders, shows them in its field, blocks a submit on unparseable text, takes a preset, Tabs between its parts without a touch and out with one, submits and resets to empty", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const sliders = {
    hue: [out(page, "theme-hue"), out(page, "theme-hue-slider")],
    brightness: [out(page, "theme-brightness"), out(page, "theme-brightness-slider")],
  } as const;

  await fixture(page, "color-field", info, async () => {
    server["input"] = await inputAttributes(out(page, "theme-input"));
    server["rose"] = await swatchAttributes(out(page, "theme-rose"));
    server["preview"] = { color: await colorProperty(out(page, "theme-preview")) };
    server["hue"] = await sliderAttributes(...sliders.hue);
    server["brightness"] = await sliderAttributes(...sliders.brightness);
  });
  expect(server["input"]!["value"]).toBe("");
  expect(server["rose"]!["checked"]).toBe("false");
  expect(server["rose"]!["tabindex"]).toBe("0");
  expect(server["preview"]).toEqual({ color: "initial" });
  expect(server["hue"]).toEqual({
    role: "slider",
    tabindex: "0",
    now: "0",
    text: "0°",
    stops:
      "hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%)",
  });
  expect(server["brightness"]).toEqual({
    role: "slider",
    tabindex: "0",
    now: "0",
    text: "0%",
    stops: "rgb(0 0 0), rgb(255 255 255)",
  });
  expect(await sliderAttributes(...sliders.hue)).toEqual(server["hue"]);
  expect(await sliderAttributes(...sliders.brightness)).toEqual(server["brightness"]);

  const input = out(page, "theme-input");
  const theme = out(page, "theme");

  await out(page, "theme-hue").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "theme-value")).toHaveText("hsb(1 0% 0%)");
  await page.keyboard.press("Tab");
  await expect(out(page, "theme-brightness")).toBeFocused();
  await page.keyboard.press("End");
  await expect(out(page, "theme-value")).toHaveText("hsb(1 0% 100%)");
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("#ffffffff");

  await input.fill("#12");
  await input.press("Enter");
  await expect(out(page, "theme-errors")).toHaveText("colorParse");
  await expect(out(page, "theme-attempts")).toHaveText("hsb(1 0% 100%)|colorParse|2");
  await expect(out(page, "theme-saves")).toHaveText("");
  await expect(out(page, "theme-touched")).toHaveText("true");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#theme-error")).toHaveText("Pick a theme colour.");

  await page.keyboard.press("Tab");
  await expect(out(page, "theme-rose")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(out(page, "theme-errors")).toHaveText("");
  await expect(input).toHaveValue("#e11d48ff");
  await expect(out(page, "theme-rose")).toHaveAttribute("aria-checked", "true");
  await expect(out(page, "theme-preview")).toHaveCSS("--og-color", "rgb(225 29 72)");
  await expect(out(page, "theme-touches")).toHaveText("0");
  await page.keyboard.press("Tab");
  await expect.poll(() => focusOutside(page, theme)).toBe(true);
  await expect(out(page, "theme-touches")).toHaveText("1");

  await out(page, "theme-submit").click();
  await expect(out(page, "theme-saves")).toHaveText("rgb(225 29 72)");
  await expect(out(page, "theme-attempts")).toHaveText(
    "hsb(1 0% 100%)|colorParse|2 rgb(225 29 72)||3",
  );
  await expect(out(page, "theme-touches")).toHaveText("1");
  await commits(page, "theme", [
    "hsb(1 0% 0%)/hsb(1 0% 0%)",
    "hsb(1 0% 100%)/hsb(1 0% 100%)",
    "rgb(225 29 72)/rgb(225 29 72)",
  ]);

  await out(page, "theme-reset").click();
  await expect(out(page, "theme-value")).toHaveText("null");
  await expect(input).toHaveValue("");
  await expect(out(page, "theme-touched")).toHaveText("false");
  await checked(page, ["theme-rose", "theme-blue"], "false");
});

test("CP62 replay: a theme hue key and a preset click before hydration each apply once when it hydrates", async ({
  page,
}, info) => {
  await beforeHydration(page, info, async () => {
    await out(page, "theme-hue").focus();
    await page.keyboard.press("ArrowRight");
    await out(page, "theme-blue").click();
  });
  await expect(out(page, "theme-value")).toHaveText("rgb(37 99 235)");
  await expect(out(page, "theme-input")).toHaveValue("#2563ebff");
  await expect(out(page, "theme-blue")).toHaveAttribute("aria-checked", "true");
  await commits(page, "theme", ["hsb(1 0% 0%)/hsb(1 0% 0%)", "rgb(37 99 235)/rgb(37 99 235)"]);
  await retained(page, info);
});
