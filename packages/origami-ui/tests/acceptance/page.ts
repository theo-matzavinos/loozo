import type { Locator, Page, TestInfo } from "playwright/test";
import { expect } from "./contract-test.js";

// Page reads, waits and actions that more than one spec uses.

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Attributes = Record<string, string | null>;

export function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

export function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

/** Waits two animation frames: a stray write, a replayed event or a scheduled reopen has rendered by then. */
export async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/**
 * Waits out the zoneless scheduler's next turn (an animation frame or a timer): a scripted change
 * has rendered by then, and so would a wrong write.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))),
  );
}

/** A page-side wait, for claims that something does not happen within `ms`; not evidence of a positive. */
export async function elapse(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);
}

/** Clicks a fixture control from script, not as a pointer gesture: focus and hover stay where they are. */
export async function script(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).evaluate((control: HTMLElement) => control.click());
}

/** The element's attributes called `names`, null when absent. */
export async function attributes(locator: Locator, names: readonly string[]): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

/** Every attribute of the element as sorted `name=value` texts, without Angular's own markers. */
export async function ownAttributes(locator: Locator): Promise<string[]> {
  return locator.evaluate((node) => {
    const names: string[] = [];

    for (const attribute of node.attributes) {
      const isAngular =
        attribute.name.startsWith("_ng") ||
        attribute.name === "ngh" ||
        attribute.name === "ngb" ||
        attribute.name === "jsaction";

      if (!isAngular) {
        names.push(`${attribute.name}=${attribute.value}`);
      }
    }

    return names.sort();
  });
}

type NodesWindow = { savedNodes?: Record<string, Element> };

/** Saves each element under its name on the window, for identity checks after hydration. */
export async function saveNodes(page: Page, nodes: Record<string, Locator>): Promise<void> {
  for (const [name, locator] of Object.entries(nodes)) {
    await locator.evaluate((element, name) => {
      const saved = ((window as unknown as NodesWindow).savedNodes ??= {});

      saved[name] = element;
    }, name);
  }
}

/** Whether the element is the node saved under `name`. */
export async function sameNode(locator: Locator, name: string): Promise<boolean> {
  return locator.evaluate(
    (element, name) => (window as unknown as NodesWindow).savedNodes?.[name] === element,
    name,
  );
}

/** Whether a popover element is natively open. */
export function native(locator: Locator): Promise<boolean> {
  return locator.evaluate((node) => node.matches(":popover-open"));
}

/** Shown and participating: natively open and not inert. */
export async function expectShown(content: Locator): Promise<void> {
  await expect.poll(() => native(content)).toBe(true);
  await expect(content).not.toHaveAttribute("inert");
}

/** Hidden: not natively open (after any retained exit) and inert. */
export async function expectHidden(content: Locator): Promise<void> {
  await expect.poll(() => native(content)).toBe(false);
  await expect(content).toHaveAttribute("inert", "");
}

export async function box(locator: Locator): Promise<Box> {
  const measured = await locator.boundingBox();

  if (measured === null) {
    throw new Error("Expected a rendered box");
  }

  return measured;
}

export function center(measured: Box): Point {
  return { x: measured.x + measured.width / 2, y: measured.y + measured.height / 2 };
}

/** Parks the pointer on a corner of the viewport, outside every case. */
export async function away(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
}

/** Keyboard focus: focus the element before `target` by script, then Tab onto it. */
export async function tabTo(page: Page, before: Locator, target: Locator): Promise<void> {
  await before.focus();
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}
