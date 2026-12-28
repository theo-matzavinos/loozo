import type { Locator, Page } from "playwright/test";

/**
 * Focuses `target` from script, as a click or a key does: focus moves straight to it. Playwright's
 * own `focus()` blurs to nothing first, which can leave a group and so touch its field.
 */
export async function moveFocus(target: Locator): Promise<void> {
  await target.evaluate((element: HTMLElement) => element.focus());
}

export async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
}

export async function selection(target: Locator): Promise<[number | null, number | null]> {
  return target.evaluate((element: HTMLInputElement) => [
    element.selectionStart,
    element.selectionEnd,
  ]);
}

export async function select(
  target: Locator,
  start: number,
  end: number,
  direction: "forward" | "backward" = "forward",
): Promise<void> {
  await target.evaluate(
    (element: HTMLInputElement, range: [number, number, "forward" | "backward"]) => {
      element.focus();
      element.setSelectionRange(range[0], range[1], range[2]);
    },
    [start, end, direction] as [number, number, "forward" | "backward"],
  );
}

/**
 * A step of a synthetic input-method composition: its start; a composing `input` that leaves
 * `text`, replacing the element's text or, with `range`, that range of it; its end; or the
 * non-composing `input` Firefox dispatches after the end.
 */
export type CompositionStep =
  | "start"
  | { readonly text: string; readonly range?: readonly [number, number] }
  | "end"
  | "trailing";

/**
 * Dispatches a composition's events on `target`. They bubble, as a browser's do, so Angular's
 * event contract on the body records them for replay before the Input hydrates. The end carries
 * the composed text: with a `range`, only that part of the element's.
 */
export async function compose(target: Locator, steps: readonly CompositionStep[]): Promise<void> {
  await target.evaluate((element: HTMLInputElement, steps: readonly CompositionStep[]) => {
    let composed: string | null = null;

    for (const step of steps) {
      if (step === "start") {
        element.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
        );
      } else if (step === "end") {
        element.dispatchEvent(
          new CompositionEvent("compositionend", {
            bubbles: true,
            data: composed ?? element.value,
          }),
        );
      } else if (step === "trailing") {
        element.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "insertCompositionText" }),
        );
      } else {
        composed = step.text;

        if (step.range === undefined) {
          element.value = step.text;
        } else {
          element.setRangeText(step.text, step.range[0], step.range[1], "end");
        }

        element.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            isComposing: true,
            inputType: "insertCompositionText",
          }),
        );
      }
    }
  }, steps);
}
