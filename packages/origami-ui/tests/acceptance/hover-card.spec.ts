import { test, expect } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { assertReferences, bootstrapHeld, fixture } from "./observation.js";

// Hover card (section 48, HC). Cases run against the `hover-card` fixture: the main card on a link
// in running text (open delay 200 ms, close delay 150 ms unless a case sets them) whose Content
// holds a Follow button, a profile link, a nested Menu, Popover and Tooltip, a press stopper, a
// draggable chip and a removable control; a widget above the text that stops `pointermove`; an
// outer Popover whose Content holds a card; a card inside Menu Content and inside a Dialog; a card
// with a Popover root between its root and its Trigger; two independent cards; a Field control
// Trigger and a disabled Trigger; a lifecycle card; a factory composer; and cards that fail to
// mount. Server rendering and replay run against `hover-card-server`, the split boundary against
// `hover-card-split`.

type HoverCardRecord = {
  readonly name: string;
  readonly open: boolean;
  readonly at: number;
  readonly event: string;
};
type Hooks = {
  readonly log: HoverCardRecord[];
  onMainOpen: (() => void) | null;
  main(state: {
    open?: boolean;
    disabled?: boolean;
    openDelay?: number;
    closeDelay?: number;
    trigger?: boolean;
    content?: boolean;
    removable?: boolean;
  }): void;
  mainWrite(open: boolean): void;
  outer(state: {
    open?: boolean;
    anchor?: boolean;
    innerOpen?: boolean;
    innerCloseDelay?: number;
  }): void;
  life(state: { root?: boolean; trigger?: boolean; content?: boolean; open?: boolean }): void;
  factory(state: {
    open?: boolean;
    disabled?: boolean;
    openDelay?: number | undefined;
    closeDelay?: number | undefined;
  }): void;
  twin(state: { a?: boolean; b?: boolean }): void;
  tick(): void;
  readonly errors: { name: string; message: string }[];
  readonly afterMainOpen: boolean[];
  gap(value: number): void;
  armInvalidGap(focusOutside?: boolean): void;
  gapCloseDelay(value: number): void;
  gapOpenDelay(value: number): void;
  gapWrite(open: boolean): void;
  onGapOpen: (() => void) | null;
  rethrowErrors(rethrow: boolean): void;
};
type Trace = { type: string; target: string; at: number; pointerId?: number };

declare global {
  interface Window {
    hoverCardFixture?: Hooks;
    hoverCardTrace?: Trace[];
    hoverCardSplit?: { hydrateContent(): void; log: { open: boolean; at: number }[] };
  }
}

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

const OPEN_DELAY = 200;
const CLOSE_DELAY = 150;
/** Timer sampling and event-order slack, in milliseconds. */
const SLACK = 2;

function native(locator: Locator): Promise<boolean> {
  return locator.evaluate((node) => node.matches(":popover-open"));
}

/** Shown and participating: natively open and not inert. */
async function expectShown(content: Locator): Promise<void> {
  await expect.poll(() => native(content)).toBe(true);
  await expect(content).not.toHaveAttribute("inert");
}

/** Hidden: not natively open and inert. */
async function expectHidden(content: Locator): Promise<void> {
  await expect.poll(() => native(content)).toBe(false);
  await expect(content).toHaveAttribute("inert", "");
}

/** A page-side wait, for claims that something does not happen within `ms`; not evidence of a positive. */
async function elapse(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => new Promise((resolve) => setTimeout(resolve, ms)), ms);
}

/** Waits out the zoneless scheduler's next turn, so a scripted change has rendered. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))),
  );
}

async function box(locator: Locator): Promise<Box> {
  const measured = await locator.boundingBox();

  if (measured === null) {
    throw new Error("Expected a rendered box");
  }

  return measured;
}

function center(measured: Box): Point {
  return { x: measured.x + measured.width / 2, y: measured.y + measured.height / 2 };
}

/** Scrolls a case's stage to the top of the viewport, so its card has room below. */
async function stage(page: Page, id: string): Promise<void> {
  await page.getByTestId(id).evaluate((node) => node.scrollIntoView({ block: "start" }));
}

/** Parks the pointer on a corner of the viewport, outside every case. */
async function away(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
}

/** Keyboard focus: focus the element before `target` by script, then Tab onto it. */
async function tabTo(page: Page, before: Locator, target: Locator): Promise<void> {
  await before.focus();
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}

async function hooks<K extends keyof Hooks>(
  page: Page,
  name: K,
  state: Hooks[K] extends (state: infer S) => void ? S : never,
): Promise<void> {
  await page.evaluate(
    ([name, state]) => {
      const hook = window.hoverCardFixture![name] as (state: unknown) => void;

      hook(state);
    },
    [name, state] as const,
  );
  await settle(page);
}

/** Takes the `openChange` records since the last call. */
async function takeLog(page: Page): Promise<HoverCardRecord[]> {
  return page.evaluate(() => window.hoverCardFixture!.log.splice(0));
}

/** The `name:open` records since the last call. */
async function takeChanges(page: Page): Promise<string[]> {
  const records = await takeLog(page);
  const changes: string[] = [];

  for (const record of records) {
    changes.push(`${record.name}:${record.open}`);
  }

  return changes;
}

/** The `name:open` records reach exactly `expected`, collected across polls. */
async function expectChanges(page: Page, expected: string[]): Promise<void> {
  const seen: string[] = [];

  await expect
    .poll(async () => {
      seen.push(...(await takeChanges(page)));

      return seen;
    })
    .toEqual(expected);
}

/** Records pointer boundary and focus events at the document, by target test ID, with their time. */
async function traceEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.hoverCardTrace = [];

    for (const type of ["pointerover", "pointerout", "focusin", "focusout", "pointerup"]) {
      document.addEventListener(
        type,
        (event) => {
          const target = event.target;
          let id = "";

          if (target instanceof HTMLElement) {
            id = target.dataset["testid"] ?? target.localName;
          }

          window.hoverCardTrace!.push({
            type,
            target: id,
            at: performance.now(),
            pointerId: event instanceof PointerEvent ? event.pointerId : undefined,
          });
        },
        true,
      );
    }
  });
}

async function takeTrace(page: Page): Promise<Trace[]> {
  return page.evaluate(() => window.hoverCardTrace!.splice(0));
}

function lastAt(trace: Trace[], type: string, target: string): number {
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const entry = trace[index];

    if (entry.type === type && entry.target === target) {
      return entry.at;
    }
  }

  throw new Error(`No ${type} on ${target} in the trace`);
}

/** The last event of `type`, whatever its target. */
function lastOf(trace: Trace[], type: string): number {
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    if (trace[index].type === type) {
      return trace[index].at;
    }
  }

  throw new Error(`No ${type} in the trace`);
}

function changeAt(records: HoverCardRecord[], name: string, open: boolean): number {
  for (const record of records) {
    if (record.name === name && record.open === open) {
      return record.at;
    }
  }

  throw new Error(`No ${name}:${open} record`);
}

function consoleMessage(record: ErrorRecord, message: string): boolean {
  if (record.source !== "console") {
    return false;
  }

  for (const argument of record.arguments ?? []) {
    const matches =
      typeof argument === "object" &&
      argument !== null &&
      "message" in argument &&
      argument.message === message;

    if (matches) {
      return true;
    }
  }

  return false;
}

function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

const mainTrigger = (page: Page) => page.getByTestId("main-trigger");
const mainContent = (page: Page) => page.getByTestId("main-content");

/** Hovers the main Trigger until the card the hover opened is shown. */
async function hoverOpen(page: Page): Promise<Point> {
  await stage(page, "main-stage");
  await away(page);

  const point = center(await box(mainTrigger(page)));

  await page.mouse.move(point.x, point.y);
  await expectShown(mainContent(page));

  return point;
}

/** Attributes the consumer didn't author on an element, without Angular's own markers. */
async function attributes(locator: Locator): Promise<string[]> {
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

test("HC1 the Trigger binds nothing and keeps its authored id; Content is a Popover's: an id, popover=manual, inert while closed, its consumer role and name; the root binds nothing; server HTML and hydration keep them", async ({
  page,
}, info) => {
  const read = async () => ({
    trigger: await attributes(mainTrigger(page)),
    root: await attributes(page.getByTestId("main-root")),
    content: await mainContent(page).evaluate((node) => ({
      id: node.id,
      popover: node.getAttribute("popover"),
      inert: node.hasAttribute("inert"),
      role: node.getAttribute("role"),
      labelledby: node.getAttribute("aria-labelledby"),
      position: node.style.position,
      children: node.querySelectorAll("button").length,
    })),
  });
  let server: Awaited<ReturnType<typeof read>> | null = null;

  await fixture(page, "hover-card", info, async () => {
    server = await read();
  });

  const expected = {
    trigger: [
      "class=link",
      "data-testid=main-trigger",
      "href=#people-ada",
      "id=ada-link",
      "oghovercardtrigger=",
    ],
    root: ["data-testid=main-root", "oghovercard="],
    content: {
      id: expect.stringMatching(/^og-hover-card-content-/),
      popover: "manual",
      inert: true,
      role: "dialog",
      labelledby: "ada-link",
      position: "fixed",
      children: 6,
    },
  };

  expect(server).toEqual(expected);
  expect(await read()).toEqual(expected);
  expect((await read()).content.id).toBe(server!.content.id);
  await assertReferences(page, info);
});

test("HC2 a Trigger co-applied with ogFieldControl keeps the Field's id and label, and keyboard focus on it opens its card", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "field-stage");

  const trigger = page.getByTestId("field-trigger");
  const id = await trigger.getAttribute("id");

  expect(id).toMatch(/.+/);
  await expect(page.getByRole("textbox", { name: "Reviewer" })).toHaveAttribute("id", id ?? "");
  await tabTo(page, page.getByTestId("field-before"), trigger);
  await expectShown(page.getByTestId("field-content"));
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("id", id ?? "");
});

/**
 * Ends the pointer's hover of Content without any pointer move: a `pointerleave` out of the window
 * (synthetic), so no buttonless move of the real pointer can end a press before an assertion.
 */
async function leaveContent(page: Page): Promise<void> {
  await mainContent(page).evaluate((node) => {
    node.dispatchEvent(
      new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", relatedTarget: null }),
    );
  });
}

/** A point in the gap between the main Trigger and its Content, right of the Trigger, inside the corridor. */
async function gapPoint(page: Page): Promise<Point> {
  const link = await box(mainTrigger(page));
  const card = await box(mainContent(page));
  const top = link.y + link.height;

  return { x: link.x + link.width + 30, y: top + (card.y - top) / 2 };
}

/** Sets the main card's `onMainOpen` listener to one of the fixture actions. */
async function onMainOpen(page: Page, action: "focus-outside" | "remove-content"): Promise<void> {
  await page.evaluate((action) => {
    const hooks = window.hoverCardFixture!;

    hooks.onMainOpen = () => {
      if (action === "focus-outside") {
        document.querySelector<HTMLElement>('[data-testid="outside-input"]')!.focus();

        return;
      }

      hooks.main({ content: false });
      hooks.tick();
    };
  }, action);
}

test("HC3 mouse hover opens after openDelay and not before, below the link at its start, with focus left in place; entering and leaving first cancels; a leave closes closeDelay later and not before; re-entering within closeDelay keeps it open", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await traceEvents(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);
  const point = await hoverOpen(page);
  let trace = await takeTrace(page);
  let log = await takeLog(page);

  expect(
    changeAt(log, "main", true) - lastAt(trace, "pointerover", "main-trigger"),
  ).toBeGreaterThanOrEqual(OPEN_DELAY - SLACK);
  expect(log[0].event).toBe("none");
  await expect(content).toHaveAttribute("data-side", "block-end");

  const link = await box(trigger);
  const card = await box(content);

  expect(card.y).toBeGreaterThanOrEqual(link.y + link.height + 24 - 1);
  expect(Math.abs(card.x - link.x)).toBeLessThanOrEqual(1);
  await expect(trigger).not.toBeFocused();

  // Straight up, away from Content: the corridor ends on the first move and the close waits.
  await page.mouse.move(point.x, link.y - 30);
  await expectHidden(content);
  trace = await takeTrace(page);
  log = await takeLog(page);
  expect(
    changeAt(log, "main", false) - lastAt(trace, "pointerout", "main-trigger"),
  ).toBeGreaterThanOrEqual(CLOSE_DELAY - SLACK);

  // Entering and leaving before the delay: nothing opens.
  await page.mouse.move(point.x, point.y);
  await away(page);
  await elapse(page, OPEN_DELAY + 150);
  expect(await takeChanges(page)).toEqual([]);

  // Re-entering within the close delay cancels the close.
  await page.mouse.move(point.x, point.y);
  await expectShown(content);
  await page.mouse.move(point.x, link.y - 30);
  await page.mouse.move(point.x, point.y);
  await elapse(page, CLOSE_DELAY + 100);
  expect(await native(content)).toBe(true);
  await away(page);
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);
});

test("HC4 hover and keyboard focus pending together share one deadline, and either ending alone keeps the open pending, in both orders", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { openDelay: 500 });
  await traceEvents(page);
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);
  const point = center(await box(trigger));

  // Focus first, then hover; focus leaves and the hover keeps it pending.
  await tabTo(page, page.getByTestId("before"), trigger);

  const focusedAt = lastAt(await takeTrace(page), "focusin", "main-trigger");

  await elapse(page, 150);
  await page.mouse.move(point.x, point.y);
  await page.getByTestId("outside-input").focus();
  await expectShown(content);

  let log = await takeLog(page);

  expect(changeAt(log, "main", true) - focusedAt).toBeLessThan(500 + 120);
  await away(page);
  await expectHidden(content);
  await takeLog(page);

  // Hover first, then focus; the pointer leaves and the focus keeps it pending.
  await page.mouse.move(point.x, point.y);

  const hoveredAt = lastAt(await takeTrace(page), "pointerover", "main-trigger");

  await elapse(page, 150);
  await tabTo(page, page.getByTestId("before"), trigger);
  await away(page);
  await expectShown(content);
  log = await takeLog(page);
  expect(changeAt(log, "main", true) - hoveredAt).toBeLessThan(500 + 120);
  expect(changeAt(log, "main", true) - hoveredAt).toBeGreaterThanOrEqual(500 - SLACK);
});

test("HC5 Enter on the link and a mouse press retire a pending open, the press while still held past openDelay; a click on the link of an open card leaves it open", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);

  await tabTo(page, page.getByTestId("before"), trigger);
  await page.keyboard.press("Enter");
  await elapse(page, OPEN_DELAY + 150);
  expect(await takeChanges(page)).toEqual([]);
  await page.getByTestId("outside-input").focus();

  const point = center(await box(trigger));

  // The button stays down past the delay: only the pointerdown retired the pending open, not a
  // click that hasn't happened yet.
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(false);
  expect(await takeChanges(page)).toEqual([]);
  await page.mouse.up();
  await elapse(page, 100);
  expect(await takeChanges(page)).toEqual([]);

  await away(page);
  await hoverOpen(page);
  await trigger.click();
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  expect(await takeChanges(page)).toEqual(["main:true"]);
});

test("HC6 the corridor: a diagonal path toward Content pausing between the parts longer than closeDelay keeps it open; leaving Content closes it closeDelay later; leaving onto a widget that stops pointermove still ends the corridor", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);

  const content = mainContent(page);
  const point = await hoverOpen(page);
  const gap = await gapPoint(page);

  await page.mouse.move(gap.x, gap.y, { steps: 6 });
  await elapse(page, 240);
  expect(await native(content)).toBe(true);

  const card = center(await box(content));

  await page.mouse.move(card.x, card.y, { steps: 4 });
  await elapse(page, CLOSE_DELAY + 50);
  expect(await native(content)).toBe(true);
  await traceEvents(page);
  await page.mouse.move(1000, card.y);
  await expectHidden(content);

  let trace = await takeTrace(page);
  let log = await takeLog(page);

  expect(changeAt(log, "main", false) - lastOf(trace, "pointerout")).toBeGreaterThanOrEqual(
    CLOSE_DELAY - SLACK,
  );

  // Onto the widget above the text in one move: its stopped pointermove still ends the corridor.
  await page.mouse.move(point.x, point.y);
  await expectShown(content);

  const mover = center(await box(page.getByTestId("mover")));

  await page.mouse.move(point.x, mover.y);
  await expectHidden(content);
  trace = await takeTrace(page);
  log = await takeLog(page);
  expect(
    changeAt(log, "main", false) - lastAt(trace, "pointerout", "main-trigger"),
  ).toBeGreaterThanOrEqual(CLOSE_DELAY - SLACK);
});

test("HC7 a leave out of the window arms no corridor, and an armed corridor ends when the pointer leaves the window (synthetic handler check)", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);

  const content = mainContent(page);
  const point = await hoverOpen(page);

  await mainTrigger(page).evaluate((node, point) => {
    for (const type of ["pointerout", "pointerleave"]) {
      node.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "mouse",
          pointerId: 1,
          clientX: point.x,
          clientY: point.y,
          relatedTarget: null,
          bubbles: type === "pointerout",
        }),
      );
    }
  }, point);
  await expectHidden(content);
  await away(page);
  await takeLog(page);

  await hoverOpen(page);
  await traceEvents(page);

  const gap = await gapPoint(page);

  await page.mouse.move(gap.x, gap.y, { steps: 4 });

  const trace = await takeTrace(page);
  let pointerId = 1;

  for (const entry of trace) {
    if (entry.type === "pointerout" && entry.target === "main-trigger") {
      pointerId = entry.pointerId ?? 1;
    }
  }

  await elapse(page, CLOSE_DELAY + 50);
  expect(await native(content)).toBe(true);
  await page.evaluate(
    ({ pointerId, gap }) => {
      document.body.dispatchEvent(
        new PointerEvent("pointerout", {
          pointerType: "mouse",
          pointerId,
          clientX: gap.x,
          clientY: gap.y,
          relatedTarget: null,
          bubbles: true,
        }),
      );
    },
    { pointerId, gap },
  );
  await expectHidden(content);
});

test("HC8 an application open and close during a pending open retire it, so its expiry opens nothing with the pointer still on the link; a keyboard source started under the newer decision while the old timer is still pending opens at its own deadline (edges sequenced in one page task)", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { openDelay: 400 });
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);

  // Keyboard modality for the script focus below, from the control before "Before".
  await tabTo(page, page.getByTestId("attach-fixture"), page.getByTestId("before"));

  // One page task: a hover (synthetic handler check), then an application open and close. The
  // hover's expiry, 400 ms later, opens nothing.
  await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;
    const trigger = document.querySelector<HTMLElement>('[data-testid="main-trigger"]')!;

    trigger.dispatchEvent(new PointerEvent("pointerenter", { pointerId: 1, pointerType: "mouse" }));
    hooks.mainWrite(true);
    hooks.mainWrite(false);
  });
  await elapse(page, 400 + 200);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);
  await expectHidden(content);

  // One page task again, the old timer certainly still pending: leave and hover, open and close by
  // the application, then focus the link by keyboard modality. The focus's own open replaces the
  // old one and fires no sooner than 400 ms after the focus, once.
  const edges = await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;
    const trigger = document.querySelector<HTMLElement>('[data-testid="main-trigger"]')!;

    trigger.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerId: 1,
        pointerType: "mouse",
        relatedTarget: document.body,
      }),
    );
    trigger.dispatchEvent(new PointerEvent("pointerenter", { pointerId: 1, pointerType: "mouse" }));
    hooks.mainWrite(true);
    hooks.mainWrite(false);
    trigger.focus();

    return { focusedAt: performance.now(), visible: trigger.matches(":focus-visible") };
  });

  expect(edges.visible).toBe(true);
  await expectShown(content);

  const log = await takeLog(page);
  const changes: string[] = [];

  for (const record of log) {
    changes.push(`${record.name}:${record.open}`);
  }

  expect(changes).toEqual(["main:true", "main:false", "main:true"]);
  expect(log[2].at - edges.focusedAt).toBeGreaterThanOrEqual(400 - SLACK);
});

test("HC9 an openChange listener that moves focus away leaves no card up: closed in the same task for closeDelay 0 and no sooner than the delay otherwise; one that removes Content inside the opening write leaves the request closed, and remounting Content shows nothing", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);
  const takeAfterOpen = () => page.evaluate(() => window.hoverCardFixture!.afterMainOpen.splice(0));

  for (const closeDelay of [0, CLOSE_DELAY]) {
    await hooks(page, "main", { closeDelay });
    await takeAfterOpen();
    await onMainOpen(page, "focus-outside");
    await tabTo(page, page.getByTestId("before"), trigger);

    const log: HoverCardRecord[] = [];
    const changes: string[] = [];

    await expect
      .poll(async () => {
        for (const record of await takeLog(page)) {
          log.push(record);
          changes.push(`${record.name}:${record.open}`);
        }

        return changes;
      })
      .toEqual(["main:true", "main:false"]);
    await expectHidden(content);
    await expect(page.getByTestId("outside-input")).toBeFocused();

    // A microtask after the open: closed already for 0, still open for a positive delay.
    expect(await takeAfterOpen()).toEqual([closeDelay !== 0]);

    if (closeDelay !== 0) {
      expect(changeAt(log, "main", false) - changeAt(log, "main", true)).toBeGreaterThanOrEqual(
        closeDelay - SLACK,
      );
    }
  }

  await onMainOpen(page, "remove-content");
  await tabTo(page, page.getByTestId("before"), trigger);
  await expectChanges(page, ["main:true", "main:false"]);
  await expect(page.getByTestId("main-state")).toHaveText("false");
  await hooks(page, "main", { content: true });
  await elapse(page, OPEN_DELAY + 150);
  await expectHidden(content);
  await expect(page.getByTestId("main-state")).toHaveText("false");
  expect(await takeChanges(page)).toEqual([]);
});

test("HC10 a card in Popover Content: removing the Popover's Anchor, or closing and reopening the Popover, closes the card's own open at once and keeps an application open, which presents again", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "outer-stage");
  await away(page);
  await hooks(page, "outer", { innerCloseDelay: 5000 });

  const outerContent = page.getByTestId("outer-content");
  const innerContent = page.getByTestId("inner-content");

  await page.getByTestId("outer-trigger").click();
  await expectShown(outerContent);

  const hoverInner = async () => {
    const point = center(await box(page.getByTestId("inner-trigger")));

    await page.mouse.move(point.x, point.y);
    await expectShown(innerContent);
    // Away from both, below everything: the 5 s close delay keeps it open meanwhile.
    await page.mouse.move(1200, 700);
    await elapse(page, 100);
    expect(await native(innerContent)).toBe(true);
    await takeLog(page);
  };

  await hoverInner();
  await hooks(page, "outer", { anchor: false });
  await expectHidden(innerContent);
  expect(await takeChanges(page)).toEqual(["inner:false"]);
  await hooks(page, "outer", { anchor: true });
  await expectShown(outerContent);
  await elapse(page, 200);
  await expectHidden(innerContent);

  await hoverInner();
  await hooks(page, "outer", { open: false });
  await expectHidden(innerContent);
  expect(await takeChanges(page)).toEqual(["inner:false"]);
  await hooks(page, "outer", { open: true });
  await expectShown(outerContent);
  await elapse(page, 200);
  await expectHidden(innerContent);
  await takeLog(page);

  // An application open survives both and presents again.
  await hooks(page, "outer", { innerOpen: true });
  await expectShown(innerContent);
  await hooks(page, "outer", { anchor: false });
  await expectHidden(innerContent);
  await hooks(page, "outer", { anchor: true });
  await expectShown(innerContent);
  await hooks(page, "outer", { open: false });
  await expectHidden(innerContent);
  await hooks(page, "outer", { open: true });
  await expectShown(innerContent);
  // Input writes emit nothing: no intent write reached either root.
  expect(await takeChanges(page)).toEqual([]);
});

test("HC11 Escape on a card and a zero-delay keyboard open of the same card in one task keep the new open", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { openDelay: 0 });
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);

  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await takeLog(page);
  await page.evaluate(() => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="main-trigger"]')!;

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    document.querySelector<HTMLElement>('[data-testid="before"]')!.focus();
    trigger.focus();
  });
  expect(await trigger.evaluate((node) => node.matches(":focus-visible"))).toBe(true);
  await expectShown(content);
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  expect(await takeChanges(page)).toEqual(["main:false", "main:true"]);
});

test("HC12 a press inside Content holds the card while dragged out, also when a descendant stops its pointerdown, until its own release; another pointer's events don't end it; a release a child stops from bubbling still ends it; a dragend a child stops ends it; a real native drag ends it; an untrusted press never holds", async ({
  page,
}, info) => {
  await countDocumentListeners(page);
  await fixture(page, "hover-card", info);

  const content = mainContent(page);
  const stopper = page.getByTestId("main-stopper");
  const pressOnStopper = async () => {
    await hoverOpen(page);

    const point = center(await box(stopper));

    await page.mouse.move(point.x, point.y, { steps: 4 });
    await page.mouse.down();
  };

  // Dragged out with the button down: held past the close delay, through another pointer's
  // terminal events and buttonless move (synthetic), until the release, which closes it with no
  // move after it.
  await pressOnStopper();
  await page.mouse.move(1000, 650, { steps: 6 });
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  await page.evaluate(() => {
    for (const type of ["pointerup", "pointercancel", "lostpointercapture", "pointermove"]) {
      document.body.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 4242,
          pointerType: "touch",
          buttons: 0,
          bubbles: true,
        }),
      );
    }
  });
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  await page.mouse.up();
  await expectHidden(content);
  await away(page);

  // Released on the stopper, which stops pointerup from bubbling: the document's capture listener
  // still ends the press. The hover ends without a pointer move, so nothing else can end it.
  await pressOnStopper();
  await page.mouse.up();
  await leaveContent(page);
  await expectHidden(content);
  await away(page);

  // A dragend from the draggable chip, which stops it from bubbling, ends the press (synthetic
  // handler check), with the button still down.
  await pressOnStopper();
  await page.getByTestId("main-chip").evaluate((node) => {
    node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
  });
  await leaveContent(page);
  await expectHidden(content);
  await page.mouse.up();
  await away(page);

  // A real native drag of the chip out of the card: the engine reports a trusted dragstart on the
  // chip and a dragend at the document, ending the press (pointercancel at drag start, or the
  // dragend), with no ordinary pointerup first; the press's listeners are gone after the drop,
  // before any buttonless move. The follow-up move waits until the pointer is observed outside the
  // card (Firefox re-enters the drag source after the drop).
  await hoverOpen(page);

  const pressKeys = [
    "document:pointerup",
    "document:pointercancel",
    "document:lostpointercapture",
    "document:dragend",
    "document:drop",
    "window:blur",
  ];
  const chip = center(await box(page.getByTestId("main-chip")));

  await page.evaluate(() => {
    const events: string[] = [];
    const chip = document.querySelector('[data-testid="main-chip"]')!;

    (window as unknown as { hoverCardDrag: string[] }).hoverCardDrag = events;
    chip.addEventListener("dragstart", (event) => events.push(`dragstart:${event.isTrusted}`));

    for (const type of ["dragend", "pointercancel", "pointerup"]) {
      document.addEventListener(
        type,
        (event) => {
          const pointerType = event instanceof PointerEvent ? event.pointerType : "";

          events.push(`${type}:${event.isTrusted}:${pointerType}`);
        },
        true,
      );
    }
  });
  // Counted after this case's own recorders are registered.
  const idle = await listenerCounts(page, pressKeys);

  await page.mouse.move(chip.x, chip.y, { steps: 4 });
  await page.mouse.down();
  expect(await listenerCounts(page, pressKeys)).not.toEqual(idle);
  await page.mouse.move(chip.x + 40, chip.y + 10, { steps: 4 });
  await page.mouse.move(1000, 650, { steps: 8 });
  await page.mouse.up();

  const dragEvents = () =>
    page.evaluate(() => [...(window as unknown as { hoverCardDrag: string[] }).hoverCardDrag]);

  await expect.poll(dragEvents).toContain("dragend:true:");

  const drag = await dragEvents();
  const ended = drag.findIndex(
    (entry) => entry.startsWith("pointercancel:true") || entry.startsWith("dragend:true"),
  );
  const released = drag.findIndex((entry) => entry.startsWith("pointerup:true:mouse"));

  expect(drag[0]).toBe("dragstart:true");
  expect(released === -1 || released > ended, drag.join(" ")).toBe(true);
  await expect.poll(() => listenerCounts(page, pressKeys)).toEqual(idle);
  await expect
    .poll(async () => {
      await page.mouse.move(1000 + Math.random() * 40, 650);

      return content.evaluate((node) => node.matches(":hover"));
    })
    .toBe(false);
  await expectHidden(content);
  await away(page);

  // An untrusted press holds nothing; no terminal event or buttonless move follows it.
  await hoverOpen(page);

  const point = center(await box(stopper));

  await page.mouse.move(point.x, point.y, { steps: 4 });
  await stopper.evaluate((node) =>
    node.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        buttons: 1,
        bubbles: true,
      }),
    ),
  );
  await leaveContent(page);
  await expectHidden(content);
});

const MAX_DELAY = 2_147_483_647;

/**
 * In one page task: a synthetic mouse hover of the main link (scheduling its open), optionally an
 * application open and close, then root input changes with change detection run, so the changes
 * are in force before any deadline the hover set (synthetic handler check).
 */
async function hoverInOneTask(
  page: Page,
  steps: { applicationOpenClose?: boolean; main?: Parameters<Hooks["main"]>[0] },
): Promise<void> {
  await page.evaluate((steps) => {
    const hooks = window.hoverCardFixture!;
    const trigger = document.querySelector<HTMLElement>('[data-testid="main-trigger"]')!;

    trigger.dispatchEvent(new PointerEvent("pointerenter", { pointerId: 1, pointerType: "mouse" }));

    if (steps.applicationOpenClose === true) {
      hooks.mainWrite(true);
      hooks.mainWrite(false);
    }

    if (steps.main !== undefined) {
      hooks.main(steps.main);
    }

    hooks.tick();
  }, steps);
}

/** A synthetic `pointerleave` of the main link out of the window: no corridor, no pointer move. */
async function leaveOutOfWindow(page: Page): Promise<void> {
  await mainTrigger(page).evaluate((node) => {
    node.dispatchEvent(
      new PointerEvent("pointerleave", { pointerId: 1, pointerType: "mouse", relatedTarget: null }),
    );
  });
}

/**
 * Focus on the button before the gap card's link, by keyboard, from the case's own start button:
 * no keyboard step lands on another card's Trigger, whose keyboard source could open that card.
 */
async function keyboardOnGapBefore(page: Page): Promise<void> {
  await tabTo(page, page.getByTestId("gap-start"), page.getByTestId("gap-before"));
}

const GAP_MESSAGE = "Popover gap must be finite and nonnegative (CSS pixels).";

function delayMessage(name: "openDelay" | "closeDelay"): string {
  return `Hover card ${name} must be a finite number of milliseconds between 0 and ${MAX_DELAY}.`;
}

/** A `RangeError` with this message, logged by the application's `ErrorHandler`. */
function consoleRangeError(record: ErrorRecord, message: string): boolean {
  if (!consoleMessage(record, message)) {
    return false;
  }

  for (const argument of record.arguments ?? []) {
    const isRangeError =
      typeof argument === "object" &&
      argument !== null &&
      "name" in argument &&
      argument.name === "RangeError";

    if (isRangeError) {
      return true;
    }
  }

  return false;
}

/** What the fixture's own `ErrorHandler`, the one the card's timers and listeners use, received. */
function fixtureErrors(page: Page): Promise<{ name: string; message: string }[]> {
  return page.evaluate(() => [...window.hoverCardFixture!.errors]);
}

test("HC13 delays: 0 opens in the entering event, 0.5 in a later task; NaN, ±Infinity, negative, above the timer limit and an explicit undefined through replaced Options throw RangeError when an open is scheduled; an obsolete or blocked expiry validates and reports nothing; a closeDelay made invalid during a pending open doesn't stop it, and the close a document listener then schedules reports RangeError through the injected ErrorHandler and keeps the card open until the delay is fixed", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  info.annotations.push({ type: "expected-error", description: "invalid delays" });
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);
  const point = center(await box(mainTrigger(page)));
  const errors = async () => {
    await drainIssues();

    return runtimeErrors.records.length;
  };

  for (const [openDelay, event] of [
    [0, "pointerover"],
    [0.5, "none"],
  ] as const) {
    await hooks(page, "main", { openDelay });
    await page.mouse.move(point.x, point.y);
    await expectShown(content);

    const [record] = await takeLog(page);

    // The consumer's own listeners don't run in between: the open is in the enter's dispatch.
    expect(record.event === "none").toBe(event === "none");
    await away(page);
    await expectHidden(content);
    await takeLog(page);
  }

  // Scheduling in a template listener: Angular reports each through the application's handler.
  let expected = 0;

  for (const openDelay of [Number.NaN, Infinity, -Infinity, -1, MAX_DELAY + 1]) {
    await hooks(page, "main", { openDelay });
    await page.mouse.move(point.x, point.y);
    expected += 1;
    await expect.poll(errors).toBe(expected);
    await away(page);
  }

  await hooks(page, "main", { openDelay: OPEN_DELAY });

  // Explicit undefined through the factory's replaced Options.
  await stage(page, "factory-stage");
  await hooks(page, "factory", { openDelay: undefined });

  const factoryPoint = center(await box(page.getByTestId("factory-trigger")));

  await page.mouse.move(factoryPoint.x, factoryPoint.y);
  expected += 1;
  await expect.poll(errors).toBe(expected);
  await away(page);
  await hooks(page, "factory", { openDelay: 120 });
  expect(await fixtureErrors(page)).toEqual([]);

  // Each mid-flight change below is made in the same page task as the hover that schedules the
  // open, with change detection run in it, so it is in force long before the 400 ms deadline.
  // An openDelay made invalid between scheduling and expiry isn't read again: the accepted open
  // fires and nothing is reported.
  await stage(page, "main-stage");
  await hooks(page, "main", { openDelay: 400 });
  await hoverInOneTask(page, { main: { openDelay: Number.NaN } });
  await expectShown(content);
  expect(await errors()).toBe(expected);
  expect(await fixtureErrors(page)).toEqual([]);
  await leaveOutOfWindow(page);
  await expectHidden(content);
  await hooks(page, "main", { openDelay: 400 });
  await takeLog(page);

  // An obsolete expiry (an application open and close retired it) and a blocked one (disabled)
  // read no delay: invalid ones set before they expire report nothing.
  await hoverInOneTask(page, { applicationOpenClose: true, main: { closeDelay: Number.NaN } });
  await elapse(page, 400 + 150);
  await leaveOutOfWindow(page);
  await hooks(page, "main", { closeDelay: CLOSE_DELAY });
  await hoverInOneTask(page, { main: { disabled: true, closeDelay: Number.NaN } });
  await elapse(page, 400 + 150);
  expect(await errors()).toBe(expected);
  expect(await fixtureErrors(page)).toEqual([]);
  expect(await native(content)).toBe(false);
  await leaveOutOfWindow(page);
  await hooks(page, "main", { disabled: false, closeDelay: CLOSE_DELAY });
  await takeLog(page);

  // A closeDelay made invalid during a pending open: the expiry still opens it. The real pointer
  // then enters the link and leaves straight up, which arms the corridor; its document pointermove
  // ends the corridor and schedules the close, which throws: the injected ErrorHandler receives
  // the RangeError and the card stays open.
  await hoverInOneTask(page, { main: { closeDelay: Number.NaN } });
  await expectShown(content);

  const link = await box(mainTrigger(page));

  await page.mouse.move(point.x, point.y);
  await page.mouse.move(point.x, link.y - 30);
  await expect
    .poll(() => fixtureErrors(page))
    .toEqual([{ name: "RangeError", message: delayMessage("closeDelay") }]);
  await elapse(page, CLOSE_DELAY + 100);
  expect(await native(content)).toBe(true);
  expect(await errors()).toBe(expected);

  // Fixed, the next hold change closes it.
  await hooks(page, "main", { closeDelay: CLOSE_DELAY });
  await page.mouse.move(point.x, point.y);
  await away(page);
  await expectHidden(content);

  await drainIssues();

  for (const record of runtimeErrors.records) {
    const isDelayError =
      consoleRangeError(record, delayMessage("openDelay")) ||
      consoleRangeError(record, delayMessage("closeDelay"));

    expect(isDelayError, record.text).toBe(true);
  }
});

test("HC14 focus holds: Trigger to Content to Trigger by keyboard at closeDelay 0 stays open; focus inside holds against a pointer leave; removing the focused descendant releases the hold", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { closeDelay: 0 });
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);

  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("main-follow")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("main-follow")).toBeFocused();
  await elapse(page, 100);
  expect(await native(content)).toBe(true);
  expect(await takeChanges(page)).toEqual(["main:true"]);
  await page.getByTestId("after").focus();
  await expectHidden(content);
  await takeLog(page);

  await hooks(page, "main", { closeDelay: CLOSE_DELAY });
  await hoverOpen(page);
  await page.getByTestId("main-removable").focus();
  await away(page);
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  await hooks(page, "main", { removable: false });
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);
});

test("HC15 a Menu opened from Content nests under the card: focus in it holds the card on a path slower than closeDelay, its top-layer Content holds the pointer, and Escape closes the Menu, then the card, restoring focus to the link without reopening", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);

  const content = mainContent(page);
  const menuContent = page.getByTestId("main-menu-content");

  await hoverOpen(page);

  let menuTrigger = center(await box(page.getByTestId("main-menu-trigger")));

  await page.mouse.move(menuTrigger.x, menuTrigger.y, { steps: 4 });
  await page.mouse.click(menuTrigger.x, menuTrigger.y);
  await expectShown(menuContent);
  await expect(page.getByTestId("main-menu-item")).toBeFocused();
  await page.mouse.move(1200, 700, { steps: 3 });
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(menuContent);
  await expect(page.getByTestId("main-menu-trigger")).toBeFocused();
  expect(await native(content)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await expect(mainTrigger(page)).toBeFocused();
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(false);
  await takeLog(page);

  // The pointer on the Menu's top-layer Content holds the card with focus elsewhere.
  await away(page);
  await hoverOpen(page);
  menuTrigger = center(await box(page.getByTestId("main-menu-trigger")));
  await page.mouse.move(menuTrigger.x, menuTrigger.y, { steps: 4 });
  await page.mouse.click(menuTrigger.x, menuTrigger.y);
  await expectShown(menuContent);

  const item = center(await box(page.getByTestId("main-menu-item")));

  await page.mouse.move(item.x, item.y, { steps: 3 });
  await page.getByTestId("outside-input").focus();
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  expect(await native(menuContent)).toBe(true);
  await page.mouse.move(1200, 700);
  await expectHidden(content);
  await expectHidden(menuContent);
});

test("HC16 restore: Escape from inside returns focus to the link and doesn't reopen; a script close with focus inside restores after render without reopening, and a focus move outside meanwhile cancels it; Escape with an unrelated input focused leaves focus there", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);
  const outside = page.getByTestId("outside-input");

  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("main-follow")).toBeFocused();
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await expect(trigger).toBeFocused();
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(false);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);

  // Script close with focus inside.
  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("main-follow")).toBeFocused();
  await page.evaluate(() => window.hoverCardFixture!.mainWrite(false));
  await expectHidden(content);
  await expect(trigger).toBeFocused();
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(false);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);

  // A focus move outside before the render cancels the restore.
  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await page.keyboard.press("Tab");
  await page.evaluate(() => {
    window.hoverCardFixture!.mainWrite(false);
    document.querySelector<HTMLElement>('[data-testid="outside-input"]')!.focus();
  });
  await expectHidden(content);
  await settle(page);
  await expect(outside).toBeFocused();
  await takeLog(page);

  // Escape with an unrelated input focused, the pointer still on the link.
  await hoverOpen(page);
  await outside.focus();
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await expect(outside).toBeFocused();
});

test("HC17 an outside press closes at once; an application-opened card ignores leave and blur and stays open until Escape", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { closeDelay: 5000 });

  const content = mainContent(page);

  await hoverOpen(page);
  // An empty spot outside the card, wherever the engine's line breaks put it.
  await page.mouse.click(1200, 700);
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false"]);

  await hooks(page, "main", { open: true, closeDelay: 0 });
  await expectShown(content);

  const point = center(await box(mainTrigger(page)));

  await page.mouse.move(point.x, point.y);
  await away(page);
  await tabTo(page, page.getByTestId("before"), mainTrigger(page));
  await page.getByTestId("after").focus();
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["main:false"]);
});

test("HC18 removing Content or the Trigger closes the card's own open and remounting shows nothing; an application open survives removal and presents again on remount", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "life-stage");
  await away(page);

  const content = page.getByTestId("life-content");
  const hover = async () => {
    const point = center(await box(page.getByTestId("life-trigger")));

    await page.mouse.move(point.x, point.y);
    await expectShown(content);
    await takeLog(page);
  };

  await hover();
  await hooks(page, "life", { content: false });
  await expectChanges(page, ["life:false"]);
  await hooks(page, "life", { content: true });
  await elapse(page, 300);
  await expectHidden(content);
  await away(page);

  await hover();
  await away(page);
  await hooks(page, "life", { trigger: false });
  await expectChanges(page, ["life:false"]);
  await hooks(page, "life", { trigger: true });
  await elapse(page, 300);
  await expectHidden(content);

  await hooks(page, "life", { open: true });
  await expectShown(content);
  await hooks(page, "life", { content: false });
  await elapse(page, 200);
  await hooks(page, "life", { content: true });
  await expectShown(content);
  await hooks(page, "life", { trigger: false });
  await expectHidden(content);
  await hooks(page, "life", { trigger: true });
  await expectShown(content);
  expect(await takeChanges(page)).toEqual([]);
});

test("HC19 a disabled root, a Trigger matching :disabled and keyboard focus on a disabled root never open; application writes still do", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { disabled: true });
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);
  const point = center(await box(mainTrigger(page)));

  await page.mouse.move(point.x, point.y);
  await tabTo(page, page.getByTestId("before"), mainTrigger(page));
  await elapse(page, OPEN_DELAY + 150);
  expect(await native(content)).toBe(false);
  await hooks(page, "main", { open: true });
  await expectShown(content);
  await hooks(page, "main", { open: false });
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual([]);
  await away(page);

  await stage(page, "field-stage");

  const disabled = center(await box(page.getByTestId("disabled-trigger")));

  await page.mouse.move(disabled.x, disabled.y);
  await elapse(page, 300);
  expect(await native(page.getByTestId("disabled-trigger-content"))).toBe(false);
  expect(await takeChanges(page)).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("HC19 touch never opens a card; the tap activates the link", async ({ page }, info) => {
    await fixture(page, "hover-card", info);
    await stage(page, "main-stage");
    await mainTrigger(page).tap();
    await elapse(page, OPEN_DELAY + 200);
    expect(await native(mainContent(page))).toBe(false);
    expect(await takeChanges(page)).toEqual([]);
  });

  test("HC12 a second pointer's press inside Content doesn't replace the held press: a touch tap in the card while the mouse press is dragged out leaves the card held until the mouse releases", async ({
    page,
  }, info) => {
    await fixture(page, "hover-card", info);

    const content = mainContent(page);
    const stopper = page.getByTestId("main-stopper");

    await hoverOpen(page);

    const point = center(await box(stopper));

    await page.mouse.move(point.x, point.y, { steps: 4 });
    await page.mouse.down();
    await page.mouse.move(1000, 650, { steps: 6 });
    // A trusted primary pointerdown in Content from another pointer, then its own release.
    await page.touchscreen.tap(point.x, point.y);
    await elapse(page, CLOSE_DELAY + 150);
    expect(await native(content)).toBe(true);
    await page.mouse.up();
    await expectHidden(content);
  });
});

test("HC20 destroying the root during a pending open or a pending close writes nothing and reports nothing", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "life-stage");
  await away(page);

  // Each destruction lands in the same page task as the edge that starts its timer (synthetic
  // handler check), so the 80 ms open and 120 ms close can't fire first however slow the harness.
  const inOneTask = (leave: boolean) =>
    page.evaluate((leave) => {
      const hooks = window.hoverCardFixture!;
      const trigger = document.querySelector<HTMLElement>('[data-testid="life-trigger"]')!;
      const type = leave ? "pointerleave" : "pointerenter";

      trigger.dispatchEvent(
        new PointerEvent(type, { pointerId: 1, pointerType: "mouse", relatedTarget: null }),
      );
      hooks.life({ root: false });
      hooks.tick();
    }, leave);

  // During a pending open.
  await inOneTask(false);
  await elapse(page, 300);
  expect(await takeChanges(page)).toEqual([]);
  await hooks(page, "life", { root: true });
  // Removing the root shortened the page, which can scroll the case out of view.
  await stage(page, "life-stage");

  // During a pending close: open by hover, then a leave out of the window (no corridor) starts
  // the 120 ms close in the same task as the destruction.
  const point = center(await box(page.getByTestId("life-trigger")));

  await page.mouse.move(point.x, point.y);
  await expectShown(page.getByTestId("life-content"));
  expect(await takeChanges(page)).toEqual(["life:true"]);
  await inOneTask(true);
  await page.mouse.move(1200, 700);
  await elapse(page, 300);
  expect(await takeChanges(page)).toEqual([]);
  // Nothing reached the injected ErrorHandler either.
  expect(await fixtureErrors(page)).toEqual([]);
});

test("HC21 a second mounted Trigger or Content fails clearly through ErrorHandler", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await fixture(page, "hover-card", info);
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  info.annotations.push({ type: "expected-error", description: "second Trigger, second Content" });

  const messages = [
    "Popover supports only one mounted anchor.",
    "Hover card supports only one mounted trigger.",
    "Popover supports only one mounted content.",
    "Hover card supports only one mounted content.",
  ];

  for (const control of ["mount-second-trigger", "mount-second-content"]) {
    const before = runtimeErrors.records.length;

    await page.getByTestId(control).click();
    await expect
      .poll(async () => {
        await drainIssues();

        return runtimeErrors.records.length;
      })
      .toBeGreaterThan(before);
  }

  for (const record of runtimeErrors.records) {
    expect(
      messages.some((message) => consoleMessage(record, message)),
      record.text,
    ).toBe(true);
  }
});

test("HC22 a composer whose Options a factory replaces opens by hover after the factory delay, opens and closes by factory writes, and stays closed while the factory disables it; factory Content Options place it above with their id", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "factory-stage");
  await away(page);

  const content = page.getByTestId("factory-content");
  const point = center(await box(page.getByTestId("factory-trigger")));

  await page.mouse.move(point.x, point.y);
  await expectShown(content);
  await expect(content).toHaveAttribute("id", "factory-card");
  await expect(content).toHaveAttribute("data-side", "block-start");
  await expect(page.getByTestId("factory-state")).toHaveText("true");
  await away(page);
  await expectHidden(content);
  await hooks(page, "factory", { open: true });
  await expectShown(content);
  await hooks(page, "factory", { open: false });
  await expectHidden(content);
  await hooks(page, "factory", { disabled: true });
  await page.mouse.move(point.x, point.y);
  await elapse(page, 300);
  expect(await native(content)).toBe(false);
});

test("HC23 nesting both ways: a Popover and a Tooltip in card Content close first on Escape; a card in Menu Content and in a Dialog closes before its host on Escape", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);

  const content = mainContent(page);

  await hoverOpen(page);

  const popoverTrigger = center(await box(page.getByTestId("main-popover-trigger")));

  await page.mouse.move(popoverTrigger.x, popoverTrigger.y, { steps: 4 });
  await page.mouse.click(popoverTrigger.x, popoverTrigger.y);
  await expectShown(page.getByTestId("main-popover-content"));
  await page.keyboard.press("Escape");
  await expectHidden(page.getByTestId("main-popover-content"));
  expect(await native(content)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await away(page);

  await tabTo(page, page.getByTestId("before"), mainTrigger(page));
  await expectShown(content);
  await page.getByTestId("main-menu-trigger").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("main-tooltip-trigger")).toBeFocused();
  await expectShown(page.getByTestId("main-tooltip-content"));
  await page.keyboard.press("Escape");
  await expectHidden(page.getByTestId("main-tooltip-content"));
  expect(await native(content)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(content);

  await stage(page, "menu-stage");
  await page.getByTestId("host-menu-trigger").click();
  await expectShown(page.getByTestId("host-menu-content"));

  const menuCard = center(await box(page.getByTestId("menu-card-trigger")));

  await page.mouse.move(menuCard.x, menuCard.y, { steps: 3 });
  await expectShown(page.getByTestId("menu-card-content"));
  await page.keyboard.press("Escape");
  await expectHidden(page.getByTestId("menu-card-content"));
  expect(await native(page.getByTestId("host-menu-content"))).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(page.getByTestId("host-menu-content"));
  await away(page);

  await stage(page, "dialog-stage");
  await page.getByTestId("dialog-open").click();
  await expect(page.getByTestId("dialog")).toHaveAttribute("open", "");

  const dialogCard = center(await box(page.getByTestId("dialog-card-trigger")));

  await page.mouse.move(dialogCard.x, dialogCard.y, { steps: 3 });
  await expectShown(page.getByTestId("dialog-card-content"));
  await page.keyboard.press("Escape");
  await expectHidden(page.getByTestId("dialog-card-content"));
  await expect(page.getByTestId("dialog")).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog")).not.toHaveAttribute("open", /.*/);
});

test("HC24 a Popover root between the card root and its Trigger, with its own Anchor, doesn't take the Trigger: the card opens against it and nothing fails", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "between-stage");
  await away(page);

  const trigger = page.getByTestId("between-trigger");
  const content = page.getByTestId("between-content");
  const point = center(await box(trigger));

  await page.mouse.move(point.x, point.y);
  await expectShown(content);

  const link = await box(trigger);
  const card = await box(content);

  expect(card.y).toBeGreaterThanOrEqual(link.y + link.height + 8 - 1);
  await away(page);
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["between:true", "between:false"]);
});

test("HC25 cards are independent: one held by keyboard focus stays open while another opens by hover, and Escape closes the newest first", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "twin-stage");
  await away(page);

  const a = page.getByTestId("twin-a-content");
  const b = page.getByTestId("twin-b-content");

  await tabTo(page, page.getByTestId("twin-before"), page.getByTestId("twin-a-trigger"));
  await expectShown(a);

  const point = center(await box(page.getByTestId("twin-b-trigger")));

  await page.mouse.move(point.x, point.y);
  await expectShown(b);
  expect(await native(a)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(b);
  expect(await native(a)).toBe(true);
  await page.keyboard.press("Escape");
  await expectHidden(a);
});

test("HC26 Tab order: keyboard focus opens the card with focus left on the link, Tab moves through its controls in authored order and on to the page, which closes it; a Tab straight past the link opens nothing", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);
  const content = mainContent(page);

  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(content);
  await expect(trigger).toBeFocused();

  for (const id of [
    "main-follow",
    "main-profile",
    "main-menu-trigger",
    "main-popover-trigger",
    "main-tooltip-trigger",
    "main-removable",
    "outside-input",
  ]) {
    await page.keyboard.press("Tab");
    await expect(page.getByTestId(id)).toBeFocused();
  }

  await expectHidden(content);
  await takeLog(page);

  await page.getByTestId("before").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("outside-input")).toBeFocused();
  await elapse(page, OPEN_DELAY + 150);
  expect(await takeChanges(page)).toEqual([]);
});

test("HC27 server HTML: an initially open card's Content carries data-present, popover=manual and inert and activates after hydration without an entrance", async ({
  page,
}, info) => {
  const read = async () =>
    page.getByTestId("start-content").evaluate((node) => ({
      present: node.hasAttribute("data-present"),
      popover: node.getAttribute("popover"),
      inert: node.hasAttribute("inert"),
      open: node.matches(":popover-open"),
    }));
  const releaseMain = await bootstrapHeld(page, "/hover-card-server", info);

  try {
    expect(await read()).toEqual({ present: true, popover: "manual", inert: true, open: false });
  } finally {
    releaseMain();
  }

  await shell(page, info.project.metadata.runtime);
  // Enter, not a click: a press outside the open card would dismiss it. Its keydown hydrates the
  // deferred block under incremental hydration.
  await page.getByTestId("attach-fixture").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await expectShown(page.getByTestId("start-content"));
  await expect(page.getByTestId("start-content")).not.toHaveAttribute("data-entering", /.*/);
  await expect(page.getByTestId("start-state")).toHaveText("true");
  await assertReferences(page, info);
});

/** Waits for the application shell after a held bootstrap. */
async function shell(page: Page, runtime: unknown): Promise<void> {
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-runtime", String(runtime));
}

for (const blurred of [false, true]) {
  const name = blurred
    ? "HC28 a Trigger keyboard-focused then blurred before hydration stays closed after its focus and blur are replayed"
    : "HC28 a Trigger keyboard-focused before hydration and still focused opens its card after openDelay once its focus is replayed";

  test(name, async ({ page }, info) => {
    const releaseMain = await bootstrapHeld(page, "/hover-card-server", info);
    const trigger = page.getByTestId("replay-trigger");

    try {
      if (incremental(info)) {
        releaseMain();
        await shell(page, info.project.metadata.runtime);
      }

      // The Tab keydown starts the deferred block's hydration under incremental hydration; eager
      // hydration's early event contract captures the focus before bootstrap.
      await tabTo(page, page.getByTestId("replay-before"), trigger);

      if (blurred) {
        await page.keyboard.press("Tab");
        await expect(page.getByTestId("replay-after")).toBeFocused();
      }

      releaseMain();
      await shell(page, info.project.metadata.runtime);
      await expect(page.getByTestId("server-hydrated")).toHaveText("true");

      if (blurred) {
        await elapse(page, 400);
        await expect(page.getByTestId("replay-changes")).toHaveText("");
        expect(await native(page.getByTestId("replay-content"))).toBe(false);
      } else {
        await expectShown(page.getByTestId("replay-content"));
        await expect(page.getByTestId("replay-changes")).toHaveText("+");
        await expect(trigger).toBeFocused();
      }
    } finally {
      releaseMain();
    }
  });
}

test("HC29 with the Trigger and Content in separate hydrate boundaries, Trigger first: keyboard focus requests the open; leaving before Content hydrates closes the request after closeDelay, and Content hydrating later shows nothing; focus again requests it, the card presents once Content registers, and Tab then enters it", async ({
  page,
}, info) => {
  await fixture(page, "hover-card-split", info);

  const trigger = page.getByTestId("split-trigger");
  const content = page.getByTestId("split-content");

  if (incremental(info)) {
    await page.getByTestId("split-hydrate-trigger").click();
    await traceEvents(page);
    await tabTo(page, page.getByTestId("split-before"), trigger);
    await expect(page.getByTestId("split-opens")).toHaveText("+");
    // Content is still dehydrated, so not a Tab stop: Tab leaves for the next button. The request
    // closes no sooner than closeDelay (80 ms) after the Trigger's focus left.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("split-after")).toBeFocused();
    await expect(page.getByTestId("split-opens")).toHaveText("+-");

    const left = lastAt(await takeTrace(page), "focusout", "split-trigger");
    const closedAt = await page.evaluate(() => window.hoverCardSplit!.log.at(-1)!.at);

    expect(closedAt - left).toBeGreaterThanOrEqual(80 - SLACK);
    await elapse(page, 80 + 150);
    // Hydrating Content, then waiting for its client render (a marker set after its hydration,
    // not the server node), keeps the dormant request closed.
    await page.evaluate(() => window.hoverCardSplit!.hydrateContent());
    await expect(
      page.locator('acceptance-hover-card-split-content[data-client-rendered="true"]'),
    ).toHaveCount(1);
    await elapse(page, 300);
    expect(await native(content)).toBe(false);
    await expect(page.getByTestId("split-opens")).toHaveText("+-");
    await tabTo(page, page.getByTestId("split-before"), trigger);
    await expectShown(content);
  } else {
    await expect(trigger).toHaveCount(1);
    await tabTo(page, page.getByTestId("split-before"), trigger);
    await expectShown(content);
  }

  await expect(trigger).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("split-inside")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("split-after")).toBeFocused();
  await expectHidden(content);

  if (incremental(info)) {
    await expect(page.getByTestId("split-opens")).toHaveText("+-+-");
  } else {
    await expect(page.getByTestId("split-opens")).toHaveText("+-");
  }
});
test("HC29 a request kept alive across the split boundary presents: with focus kept on the hydrated Trigger while Content hydrates, the same request shows with no further openChange, and Tab then lands inside", async ({
  page,
}, info) => {
  await fixture(page, "hover-card-split", info);

  const trigger = page.getByTestId("split-trigger");
  const content = page.getByTestId("split-content");

  if (incremental(info)) {
    await page.getByTestId("split-hydrate-trigger").click();
    await tabTo(page, page.getByTestId("split-before"), trigger);
    await expect(page.getByTestId("split-opens")).toHaveText("+");
    // Focus stays on the Trigger: nothing presents before Content's client render.
    await expect(
      page.locator('acceptance-hover-card-split-content[data-client-rendered="true"]'),
    ).toHaveCount(0);
    expect(await native(content)).toBe(false);
    await page.evaluate(() => window.hoverCardSplit!.hydrateContent());
    await expect(
      page.locator('acceptance-hover-card-split-content[data-client-rendered="true"]'),
    ).toHaveCount(1);
    await expectShown(content);
    await expect(page.getByTestId("split-opens")).toHaveText("+");
  } else {
    await tabTo(page, page.getByTestId("split-before"), trigger);
    await expectShown(content);
  }

  await expect(trigger).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("split-inside")).toBeFocused();
  await expect(page.getByTestId("split-opens")).toHaveText("+");
});

test("HC30 an open a listener starts inside another open's write supersedes it: the outer open's settle leaves the newer open and its replacement Content shown", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await hooks(page, "main", { openDelay: 0 });
  await stage(page, "main-stage");
  await away(page);

  const trigger = mainTrigger(page);

  // Inside the first open's write: close it, replace Content and render, then move keyboard focus
  // away and back, which opens again with the replacement Content.
  await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;

    hooks.onMainOpen = () => {
      hooks.mainWrite(false);
      hooks.main({ content: false });
      hooks.tick();
      hooks.main({ content: true });
      hooks.tick();
      document.querySelector<HTMLElement>('[data-testid="before"]')!.focus();
      document.querySelector<HTMLElement>('[data-testid="main-trigger"]')!.focus();
    };
  });
  await tabTo(page, page.getByTestId("before"), trigger);
  await expectShown(mainContent(page));
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(mainContent(page))).toBe(true);
  expect(await takeChanges(page)).toEqual(["main:true", "main:false", "main:true"]);
  await expect(trigger).toBeFocused();
});
test("HC30 after an open nested in another's write, the outer listener closes the card and writes an invalid gap: the outer open still synchronizes the final decision, so the close applies and the gap error surfaces on the opening stack", async ({
  page,
}, info) => {
  info.annotations.push({ type: "expected-error", description: "invalid gap" });
  await fixture(page, "hover-card", info);
  await stage(page, "gap-stage");
  await away(page);
  await keyboardOnGapBefore(page);

  // One page task: open delay 0; the listener closes the card, moves keyboard focus away and back
  // (a nested open), then closes it again and writes a negative gap. The console errors reported
  // while the focus runs are collected.
  const reported = await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;
    const before = document.querySelector<HTMLElement>('[data-testid="gap-before"]')!;
    const trigger = document.querySelector<HTMLElement>('[data-testid="gap-trigger"]')!;
    const messages: string[] = [];
    const original = console.error;

    hooks.gapOpenDelay(0);
    hooks.tick();
    hooks.onGapOpen = () => {
      hooks.gapWrite(false);
      before.focus();
      trigger.focus();
      hooks.gapWrite(false);
      hooks.gap(-1);
    };
    console.error = (...values: unknown[]) => {
      for (const value of values) {
        if (value instanceof Error) {
          messages.push(value.message);
        }
      }

      original.apply(console, values);
    };

    try {
      trigger.focus();
    } finally {
      console.error = original;
    }

    return messages;
  });

  expect(reported).toContain(GAP_MESSAGE);
  expect(await takeChanges(page)).toEqual(["gap:true", "gap:false", "gap:true", "gap:false"]);
  await expect(page.getByTestId("gap-content")).toHaveAttribute("inert", "");
  await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;

    hooks.gap(8);
    hooks.gapOpenDelay(300);
    hooks.tick();
  });
  await elapse(page, 300);
  expect(await native(page.getByTestId("gap-content"))).toBe(false);
  expect(await takeChanges(page)).toEqual([]);
});

test("HC31 an error the presentation's synchronization throws inside the opening write leaves the open the card's own: after the repair it shows, and a leave closes it", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  info.annotations.push({ type: "expected-error", description: "invalid gap" });
  await fixture(page, "hover-card", info);
  await stage(page, "gap-stage");
  await away(page);

  const content = page.getByTestId("gap-content");
  const point = center(await box(page.getByTestId("gap-trigger")));

  // The listener writes a negative gap inside the open's write; the synchronization that follows
  // throws, from the timer, through the injected ErrorHandler.
  await page.evaluate(() => window.hoverCardFixture!.armInvalidGap());
  await page.mouse.move(point.x, point.y);
  await expectChanges(page, ["gap:true"]);
  await expect.poll(async () => (await fixtureErrors(page)).length).toBeGreaterThan(0);

  for (const error of await fixtureErrors(page)) {
    expect(error.name).toBe("RangeError");
  }

  await page.evaluate(() => window.hoverCardFixture!.gap(8));
  await settle(page);
  await expectShown(content);
  await away(page);
  await expectHidden(content);
  expect(await takeChanges(page)).toEqual(["gap:false"]);
  await drainIssues();

  for (const record of runtimeErrors.records) {
    const isRangeError = (record.arguments ?? []).some(
      (argument) =>
        typeof argument === "object" &&
        argument !== null &&
        "name" in argument &&
        argument.name === "RangeError",
    );

    expect(isRangeError, record.text).toBe(true);
  }
});

/**
 * Active listener registrations on `document` and `window`, keyed as the DOM keys them: target,
 * type, callback and capture flag. A removal deletes only the registration it matches, as the DOM
 * does; a duplicate registration is ignored, as the DOM ignores it.
 */
async function countDocumentListeners(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Registration = {
      target: string;
      type: string;
      callback: unknown;
      capture: boolean;
    };
    const registrations: Registration[] = [];
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const targetName = (target: EventTarget): string | null => {
      if (target === document) {
        return "document";
      }

      if (target === window) {
        return "window";
      }

      return null;
    };
    const captureOf = (options: unknown): boolean => {
      if (typeof options === "boolean") {
        return options;
      }

      return Boolean((options as { capture?: boolean } | undefined)?.capture);
    };
    const find = (entry: Registration): number =>
      registrations.findIndex(
        (other) =>
          other.target === entry.target &&
          other.type === entry.type &&
          other.callback === entry.callback &&
          other.capture === entry.capture,
      );

    EventTarget.prototype.addEventListener = function (type, callback, options) {
      const target = targetName(this);

      if (target !== null && callback !== null) {
        const entry = { target, type, callback, capture: captureOf(options) };

        if (find(entry) === -1) {
          registrations.push(entry);
        }
      }

      return add.call(this, type, callback, options);
    };
    EventTarget.prototype.removeEventListener = function (type, callback, options) {
      const target = targetName(this);

      if (target !== null && callback !== null) {
        const index = find({ target, type, callback, capture: captureOf(options) });

        if (index !== -1) {
          registrations.splice(index, 1);
        }
      }

      return remove.call(this, type, callback, options);
    };
    (window as unknown as { hoverCardListeners: () => Record<string, number> }).hoverCardListeners =
      () => {
        const counts: Record<string, number> = {};

        for (const entry of registrations) {
          const key = `${entry.target}:${entry.type}`;

          counts[key] = (counts[key] ?? 0) + 1;
        }

        return counts;
      };
  });
}

/** The active registrations for each `target:type` key. */
function listenerCounts(page: Page, keys: string[]): Promise<number[]> {
  return page.evaluate((keys) => {
    const counts = (
      window as unknown as { hoverCardListeners: () => Record<string, number> }
    ).hoverCardListeners();
    const result: number[] = [];

    for (const key of keys) {
      result.push(counts[key] ?? 0);
    }

    return result;
  }, keys);
}

/** Each count plus its expected delta. */
function added(baseline: number[], deltas: number[]): number[] {
  const result: number[] = [];

  for (const [index, count] of baseline.entries()) {
    result.push(count + deltas[index]);
  }

  return result;
}

/** Every listener family the corridor and the press add: on `document`, and `window`'s `blur`. */
const transientKeys = [
  "document:pointermove",
  "document:pointerout",
  "document:pointerup",
  "document:pointercancel",
  "document:lostpointercapture",
  "document:dragend",
  "document:drop",
  "window:blur",
];

test("HC32 an Escape that supersedes the card's own open while only a corridor is live detaches every corridor listener at once, with no further pointer event", async ({
  page,
}, info) => {
  await countDocumentListeners(page);
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);
  const baseline = await listenerCounts(page, transientKeys);

  await hoverOpen(page);

  const gap = await gapPoint(page);

  await page.mouse.move(gap.x, gap.y, { steps: 3 });
  // Exactly the corridor's two capture listeners: document pointermove and pointerout.
  expect(await listenerCounts(page, transientKeys)).toEqual(
    added(baseline, [1, 1, 0, 0, 0, 0, 0, 0]),
  );
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await expect.poll(() => listenerCounts(page, transientKeys)).toEqual(baseline);
});

test("HC33 an Escape that supersedes the card's own open while only a press is live detaches every press listener at once, with the button still down", async ({
  page,
}, info) => {
  await countDocumentListeners(page);
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);

  await hoverOpen(page);

  const stopper = center(await box(page.getByTestId("main-stopper")));

  // Inside Content the corridor has ended: only the press will add listeners.
  await page.mouse.move(stopper.x, stopper.y, { steps: 4 });

  const baseline = await listenerCounts(page, transientKeys);

  await page.mouse.down();
  // Exactly the press's listeners: document pointermove, pointerup, pointercancel,
  // lostpointercapture, dragend and drop, and window blur.
  expect(await listenerCounts(page, transientKeys)).toEqual(
    added(baseline, [1, 0, 1, 1, 1, 1, 1, 1]),
  );
  await page.keyboard.press("Escape");
  await expectHidden(content);
  await expect.poll(() => listenerCounts(page, transientKeys)).toEqual(baseline);
  await page.mouse.up();
});

test("HC34 a settle error and a synchronization error in one open: the settle's error is thrown and the synchronization's is reported, both reaching the injected ErrorHandler, also when that handler rethrows", async ({
  page,
}, info) => {
  info.annotations.push({ type: "expected-error", description: "invalid gap and closeDelay" });
  await fixture(page, "hover-card", info);
  await stage(page, "gap-stage");
  await away(page);

  // In one page task: arm the listener (it moves focus out, leaving no hold, and writes a negative
  // gap inside the open's write), focus the link by keyboard modality (the 300 ms open is
  // scheduled with valid delays), then make the close delay invalid and render. At the expiry the
  // settle's close throws on closeDelay and the synchronization after it throws on the gap.
  const openInOneTask = () =>
    page.evaluate(() => {
      const hooks = window.hoverCardFixture!;
      const trigger = document.querySelector<HTMLElement>('[data-testid="gap-trigger"]')!;

      hooks.armInvalidGap(true);
      trigger.focus();
      hooks.gapCloseDelay(Number.NaN);
      hooks.tick();

      return trigger.matches(":focus-visible");
    });
  const expectedErrors = [
    { name: "RangeError", message: GAP_MESSAGE },
    { name: "RangeError", message: delayMessage("closeDelay") },
  ];

  await keyboardOnGapBefore(page);
  expect(await openInOneTask()).toBe(true);
  await expectChanges(page, ["gap:true"]);
  await expect.poll(() => fixtureErrors(page)).toEqual(expectedErrors);

  // Again with a handler that rethrows what it receives: the gap error it rethrows doesn't replace
  // the close-delay error, which is still the one thrown and reaches the handler second.
  await page.evaluate(() => {
    const hooks = window.hoverCardFixture!;

    hooks.gap(8);
    hooks.gapCloseDelay(80);
    hooks.gapWrite(false);
    hooks.tick();
    hooks.errors.splice(0);
    hooks.rethrowErrors(true);
  });
  await takeLog(page);
  await keyboardOnGapBefore(page);
  expect(await openInOneTask()).toBe(true);
  await expectChanges(page, ["gap:true"]);
  await expect.poll(() => fixtureErrors(page)).toEqual(expectedErrors);
  await page.evaluate(() => window.hoverCardFixture!.rethrowErrors(false));
});

test("HC35 a text selection dragged from inside Content and released outside closes the card closeDelay after the release, with no pointer move after it", async ({
  page,
}, info) => {
  await fixture(page, "hover-card", info);
  await traceEvents(page);

  const content = mainContent(page);

  await hoverOpen(page);
  await takeLog(page);

  const name = await box(page.getByTestId("main-name"));

  await page.mouse.move(name.x + 2, name.y + name.height / 2, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(1000, 650, { steps: 8 });
  await page.mouse.up();
  // No pointer move from here on: the release point alone has to end the hover hold.
  expect(
    await page.evaluate(() => (window.getSelection()?.toString() ?? "").length),
  ).toBeGreaterThan(0);
  await expectHidden(content);

  const trace = await takeTrace(page);
  const log = await takeLog(page);

  expect(changeAt(log, "main", false) - lastOf(trace, "pointerup")).toBeGreaterThanOrEqual(
    CLOSE_DELAY - SLACK,
  );
});

test("HC36 a text selection released just past Content's edge, then moved straight back inside, keeps the card open past closeDelay; moving out then closes it closeDelay later, and the reconciliation's listener is gone", async ({
  page,
}, info) => {
  await countDocumentListeners(page);
  await fixture(page, "hover-card", info);
  await stage(page, "main-stage");
  await away(page);

  const content = mainContent(page);

  // The trace's own document listeners are registered before the baseline is taken.
  await traceEvents(page);

  const idle = await listenerCounts(page, transientKeys);

  await hoverOpen(page);
  await takeLog(page);

  const name = await box(page.getByTestId("main-name"));
  const card = await box(content);
  const y = name.y + name.height / 2;

  // Select from the name to 12 px past Content's right edge and release there, then move straight
  // back 3 px inside in one move.
  await page.mouse.move(name.x + 2, y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(card.x + card.width + 12, y, { steps: 8 });
  await page.mouse.up();
  expect(
    await page.evaluate(() => (window.getSelection()?.toString() ?? "").length),
  ).toBeGreaterThan(0);
  await page.mouse.move(card.x + card.width - 3, y);
  await elapse(page, CLOSE_DELAY + 150);
  expect(await native(content)).toBe(true);
  expect(await takeChanges(page)).toEqual([]);

  // Out again, far from the card: it closes no sooner than closeDelay after the leave.
  await takeTrace(page);
  await page.mouse.move(1200, 900);
  await expectHidden(content);

  const trace = await takeTrace(page);
  const log = await takeLog(page);

  expect(changeAt(log, "main", false) - lastOf(trace, "pointerout")).toBeGreaterThanOrEqual(
    CLOSE_DELAY - SLACK,
  );
  await expect.poll(() => listenerCounts(page, transientKeys)).toEqual(idle);
});
