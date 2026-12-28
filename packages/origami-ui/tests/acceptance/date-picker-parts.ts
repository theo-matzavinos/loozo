import type { Locator, Page } from "playwright/test";
import { expect } from "./contract-test.js";

// What both date-picker specs share: script actions, the pickers' parts and their closed attributes.

/** A script action: a click from script on a fixture button, not a pointer gesture. */
export async function scriptControl(page: Page, id: string): Promise<void> {
  await page.getByTestId(id).evaluate((node) => {
    if (!(node instanceof HTMLButtonElement)) {
      throw new Error("Expected a script-action button");
    }

    node.click();
  });
}

/** The cell of `date` in picker `name`'s Calendar. */
export function cell(page: Page, name: string, date: string): Locator {
  return page.getByTestId(`${name}-content`).locator(`td[data-date="${date}"]`);
}

/** Picker `name`'s segment of `unit`. */
export function segment(page: Page, name: string, unit: string): Locator {
  return page.getByTestId(`${name}-input`).locator(`[data-segment="${unit}"]`);
}

/**
 * Picker `name`'s segment and literal texts, joined, with whitespace runs as one space: Node's
 * and the browsers' ICU differ in the space before AM (U+202F or U+0020).
 */
export async function segmentTexts(page: Page, name: string): Promise<string> {
  const texts = await page
    .getByTestId(`${name}-input`)
    .locator("[data-segment], [data-literal]")
    .evaluateAll((elements) => elements.map((element) => element.textContent ?? ""));

  return texts.join("").replace(/\s+/g, " ");
}

/** Whether picker `name`'s Content is natively shown. */
export async function shown(page: Page, name: string): Promise<boolean> {
  return page
    .getByTestId(`${name}-content`)
    .evaluate((content) => content.matches(":popover-open"));
}

/** Presses `key` until `target` has focus, at most `limit` times. */
export async function pressUntilFocused(
  page: Page,
  key: string,
  target: Locator,
  limit: number,
): Promise<void> {
  for (let press = 0; press < limit; press += 1) {
    const focused = await target.evaluate((element) => element === document.activeElement);

    if (focused) {
      return;
    }

    await page.keyboard.press(key);
  }

  await expect(target).toBeFocused();
}

/** The attributes the closed-picker cases compare, by part. */
const closedAttributes = {
  trigger: [
    "id",
    "type",
    "aria-haspopup",
    "aria-expanded",
    "aria-controls",
    "aria-label",
    "aria-labelledby",
    "aria-describedby",
    "aria-invalid",
    "aria-required",
    "aria-readonly",
    "disabled",
  ],
  input: ["role", "aria-labelledby"],
  day: ["aria-required"],
  hour: ["role", "aria-valuenow"],
  content: [
    "id",
    "role",
    "tabindex",
    "popover",
    "aria-labelledby",
    "aria-label",
    "aria-modal",
    "inert",
  ],
  grid: ["aria-labelledby"],
  root: ["data-layout"],
};

/**
 * Closed picker `name`'s naming and popup attributes, as the server rendered them or as they are
 * now, keyed "part attribute", with its Trigger's text. A picker with an Input adds the `input`
 * and `day` keys and its segments, and one with a time the `hour` keys.
 */
async function describeClosed(page: Page, name: string): Promise<Record<string, string | null>> {
  const trigger = page.getByTestId(`${name}-trigger`);
  const read: Record<string, string | null> = {
    "trigger text": ((await trigger.textContent()) ?? "").trim(),
  };

  async function readPart(part: keyof typeof closedAttributes, locator: Locator): Promise<void> {
    for (const attribute of closedAttributes[part]) {
      read[`${part} ${attribute}`] = await locator.getAttribute(attribute);
    }
  }

  await readPart("trigger", trigger);
  await readPart("content", page.getByTestId(`${name}-content`));
  await readPart("grid", page.getByTestId(`${name}-grid`));
  await readPart("root", page.getByTestId(`${name}-root`));

  const input = page.getByTestId(`${name}-input`);

  if ((await input.count()) === 0) {
    return read;
  }

  await readPart("input", input);
  await readPart("day", segment(page, name, "day"));
  read["segments"] = await segmentTexts(page, name);
  read["day periods"] = String(await segment(page, name, "dayPeriod").count());
  read["seconds"] = String(await segment(page, name, "second").count());

  const hour = segment(page, name, "hour");

  if ((await hour.count()) > 0) {
    await readPart("hour", hour);
  }

  return read;
}

/** `describeClosed` of each named picker. */
export async function describeAllClosed<Name extends string>(
  page: Page,
  names: readonly Name[],
): Promise<Record<Name, Record<string, string | null>>> {
  const read = {} as Record<Name, Record<string, string | null>>;

  for (const name of names) {
    read[name] = await describeClosed(page, name);
  }

  return read;
}
