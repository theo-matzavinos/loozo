import type { Locator, Page } from "playwright/test";
import { expect } from "./contract-test.js";

/**
 * Marks what the DOM held inside `container` while `target`'s next `focus` event is dispatched:
 * each `[tabindex]` element's tabindex as `data-focus-tabindex`. The listener is added after
 * Origami's own, so it runs right after the roving focus handled that event, inside the same
 * synchronous `focus()` call an arrow key makes and before any microtask, such as the previous
 * member's blur microtask, or any render.
 */
export async function recordAtNextFocus(container: Locator, target: Locator): Promise<void> {
  const element = await target.elementHandle();

  await container.evaluate((root, focused) => {
    focused!.addEventListener(
      "focus",
      () => {
        for (const member of root.querySelectorAll("[tabindex]")) {
          member.setAttribute("data-focus-tabindex", member.getAttribute("tabindex") ?? "");
        }
      },
      { once: true },
    );
  }, element);
}

/** Safari on macOS doesn't focus a clicked button; preventing mousedown's default reproduces that in every engine. */
export async function preventNextMousedownFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
      once: true,
    });
  });
}

/** Exactly one button inside `container` is the tab stop, and it is `expected`; null means none is. */
export async function expectTabStop(container: Locator, expected: Locator | null): Promise<void> {
  const stops = container.locator('button[tabindex="0"]');

  if (expected === null) {
    await expect(stops).toHaveCount(0);

    return;
  }

  await expect(stops).toHaveCount(1);
  await expect(expected).toHaveAttribute("tabindex", "0");
}
