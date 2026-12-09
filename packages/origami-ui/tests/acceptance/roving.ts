import type { Locator } from "playwright/test";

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
