import { expect } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";

// What the date-field, time-field and date-time-field specs share: a root's segments and literals.

export function root(page: Page, name: string): Locator {
  return page.getByTestId(`${name}-root`);
}

export function segment(page: Page, name: string, unit: string): Locator {
  return root(page, name).locator(`[data-segment="${unit}"]`);
}

/** The root's segment and literal texts in DOM order. */
export async function texts(page: Page, name: string): Promise<string[]> {
  return root(page, name)
    .locator("[data-segment], [data-literal]")
    .evaluateAll((elements) => elements.map((element) => element.textContent ?? ""));
}

export async function order(page: Page, name: string): Promise<string[]> {
  return root(page, name)
    .locator("[data-segment]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-segment")!));
}

/** The code points of the root's literals, so U+202F and U+0020 stay apart. */
export async function literals(page: Page, name: string): Promise<string[]> {
  return root(page, name)
    .locator("[data-literal]")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const points: string[] = [];

        for (const character of element.textContent ?? "") {
          points.push(`U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
        }

        return points.join(" ");
      }),
    );
}

/** The focused element's segment unit, or its test ID, or its tag. */
export async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const active = document.activeElement;

    if (active === null) {
      return "none";
    }

    return (
      active.getAttribute("data-segment") ?? active.getAttribute("data-testid") ?? active.tagName
    );
  });
}

/** Every segment of the root holds exactly one text node and no element. */
export async function expectClean(page: Page, name: string): Promise<void> {
  const shapes = await root(page, name)
    .locator("[data-segment]")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const kinds: string[] = [];

        for (const node of element.childNodes) {
          kinds.push(node.nodeName);
        }

        return kinds.join(",");
      }),
    );

  for (const shape of shapes) {
    expect(shape).toBe("#text");
  }
}

/** The `direct` Field case's naming, layout, literals and segments, as rendered now. */
export async function describeDirect(page: Page): Promise<Record<string, unknown>> {
  const group = page.getByTestId("direct-group");
  const layout = JSON.parse((await root(page, "direct").getAttribute("data-layout")) ?? "null");

  return {
    group: {
      role: await group.getAttribute("role"),
      labelledBy: await group.getAttribute("aria-labelledby"),
      describedBy: await group.getAttribute("aria-describedby"),
    },
    layout,
    literals: await literals(page, "direct"),
    segments: await root(page, "direct")
      .locator("[data-segment]")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const read: Record<string, unknown> = { text: element.textContent };

          for (const attribute of [
            "data-segment",
            "role",
            "id",
            "aria-label",
            "aria-labelledby",
            "aria-valuenow",
            "aria-valuemin",
            "aria-valuemax",
            "aria-valuetext",
            "aria-required",
            "inputmode",
            "contenteditable",
            "tabindex",
            "data-placeholder",
          ]) {
            read[attribute] = element.getAttribute(attribute);
          }

          return read;
        }),
      ),
  };
}

/** Pastes `text` on `target` with a plain event: Firefox drops a constructed ClipboardEvent's data. */
export async function paste(target: Locator, text: string): Promise<void> {
  const prevented = await target.evaluate((element: HTMLElement, data: string) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });

    Object.defineProperty(event, "clipboardData", {
      value: { getData: (type: string) => (type === "text/plain" ? data : "") },
    });
    element.dispatchEvent(event);

    return event.defaultPrevented;
  }, text);

  expect(prevented).toBe(true);
}
