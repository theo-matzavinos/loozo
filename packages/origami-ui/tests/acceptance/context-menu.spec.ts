import { test, expect } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import {
  assertReferences,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

// Context menu (section 26's Context menu subsection, CM). Cases run against the `context-menu`
// fixture: the canvas area (Node A, Next node, Node B with its own Menu authored inside the area,
// a Popover authored inside the area) whose Content holds Copy, Paste, an Arrange submenu and a
// Selection area with its own Menu; a second area; an ordinary Popover; a Dialog holding an area
// and a Query field; menus that fail to mount; a lifecycle menu whose area and animated Content
// can be removed or replaced; and a menu whose Options a factory replaces. The split boundaries
// run against `context-menu-split`.

type Hooks = {
  readonly log: string[];
  readonly selectFocus: string[];
  readonly selectOpen: boolean[];
  onCanvasClose: (() => void) | null;
  refuseCanvasClose: boolean;
  canvasWrite(open: boolean): void;
  otherWrite(open: boolean): void;
  readonly clicks: string[];
  canvas(state: {
    open?: boolean;
    disabled?: boolean;
    dir?: string | null;
    animate?: boolean;
    nodeBDisabled?: boolean;
    protectedOpen?: boolean;
  }): void;
  dialog(state: { open?: boolean; menuOpen?: boolean }): void;
  dialogMenuWrite(open: boolean): void;
  life(state: {
    area?: boolean;
    content?: boolean;
    replaceContent?: boolean;
    open?: boolean;
    disabled?: boolean;
  }): void;
  factory(state: { open?: boolean; disabled?: boolean }): void;
  nest(state: { outer?: boolean; guard?: boolean }): void;
  canvasOpen(): boolean;
};

type Trace = { type: string; target: string; prevented: boolean; key?: string };

declare global {
  interface Window {
    contextMenuFixture?: Hooks;
    contextMenuTrace?: Trace[];
    /** Whether each primary `mousedown` was prevented, recorded at the window after every listener. */
    contextMenuMousedowns?: boolean[];
    contextMenuSplit?: { hydrateContent(): void };
    /** Timers `holdTimers` held back, in order. */
    contextMenuTimers?: { delay: number; run: () => void }[];
    contextMenuTimersEnd?: () => void;
  }
}

type Point = { x: number; y: number };

/** The open menus in the top layer, by test ID, and the focused element's test ID. */
async function snapshot(page: Page): Promise<{ focus: string | null; open: string[] }> {
  return page.evaluate(() => {
    const id = (element: Element | null) => {
      if (element === null || element === document.body) {
        return null;
      }

      if (element instanceof HTMLElement) {
        return element.dataset["testid"] ?? element.localName;
      }

      return element.localName;
    };
    const open: string[] = [];

    for (const element of document.querySelectorAll(":popover-open")) {
      open.push(id(element) ?? "?");
    }

    return { focus: id(document.activeElement), open };
  });
}

async function expectState(page: Page, focus: string | null, open: string[]): Promise<void> {
  await expect.poll(() => snapshot(page)).toEqual({ focus, open });
}

/** The expected state, then the same 300 ms later: nothing reopens or moves focus. */
async function expectSettled(page: Page, focus: string | null, open: string[]): Promise<void> {
  await expectState(page, focus, open);
  await page.waitForTimeout(350);
  expect(await snapshot(page)).toEqual({ focus, open });
}

/**
 * No menu is shown, then still none 300 ms later. Where focus ends after a gesture that opened
 * nothing is the engine's (a touch press's compatibility mousedown, a native right-click).
 */
async function expectNoneOpen(page: Page): Promise<void> {
  await expect.poll(async () => (await snapshot(page)).open).toEqual([]);
  await page.waitForTimeout(350);
  expect((await snapshot(page)).open).toEqual([]);
}

/** Two animation frames, so a stray reopen or click would have rendered. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

/** Takes the `openChange` and `select` records since the last call. */
async function takeLog(page: Page): Promise<string[]> {
  return page.evaluate(() => window.contextMenuFixture!.log.splice(0));
}

/** Whether canvas Content is shown and leaving at once, with an exit animation running. */
async function exiting(page: Page): Promise<boolean> {
  return page.getByTestId("canvas-content").evaluate((node) => {
    const running = node.getAnimations().some((animation) => animation.playState === "running");

    return node.hasAttribute("data-leaving") && node.matches(":popover-open") && running;
  });
}

/** Finishes canvas Content's exit animations, as their end would. */
async function finishExit(page: Page): Promise<void> {
  await page.getByTestId("canvas-content").evaluate((node) => {
    for (const animation of node.getAnimations()) {
      animation.finish();
    }
  });
}

/** Writes the canvas fixture's signals, then waits for the render that binds them. */
async function canvas(page: Page, state: Parameters<Hooks["canvas"]>[0]): Promise<void> {
  await page.evaluate((state) => window.contextMenuFixture!.canvas(state), state);
  await frames(page);
}

/** Writes the lifecycle menu's signals, then waits for the render that applies them. */
async function life(page: Page, state: Parameters<Hooks["life"]>[0]): Promise<void> {
  await page.evaluate((state) => window.contextMenuFixture!.life(state), state);
  await frames(page);
}

/** `content`'s box, resolved side, `--og-anchor-width` and whether it's shown. */
async function placement(content: Locator) {
  return content.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();

    return {
      left: Math.round(left),
      top: Math.round(top),
      right: Math.round(right),
      bottom: Math.round(bottom),
      side: element.getAttribute("data-side"),
      width: (element as HTMLElement).style.getPropertyValue("--og-anchor-width"),
      open: element.matches(":popover-open"),
    };
  });
}

/** Content shown with its block-start, inline-start corner at `point` (`edge` "right" in RTL). */
async function expectAt(
  content: Locator,
  point: Point,
  edge: "left" | "right" = "left",
): Promise<void> {
  await expect
    .poll(async () => {
      const box = await placement(content);

      return [box[edge], box.top, box.width, box.open];
    })
    .toEqual([Math.round(point.x), Math.round(point.y), "0px", true]);
}

async function rightClick(page: Page, point: Point): Promise<void> {
  await page.mouse.click(point.x, point.y, { button: "right" });
}

/** A blank point right of the canvas area, outside every area and menu. */
async function beside(page: Page): Promise<Point> {
  const box = await page.getByTestId("canvas").boundingBox();

  expect(box).not.toBeNull();

  return { x: Math.round(box!.x + box!.width + 80), y: Math.round(box!.y + 300) };
}

/** Holds back every page timer of 100 ms or more, recording its delay, until `releaseTimers`. */
async function holdTimers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = window.setTimeout;
    const held: { delay: number; run: () => void }[] = [];

    window.contextMenuTimers = held;
    window.contextMenuTimersEnd = () => {
      window.setTimeout = original;
    };
    window.setTimeout = ((handler: TimerHandler, delay?: number, ...rest: unknown[]) => {
      if (typeof handler === "function" && (delay ?? 0) >= 100) {
        held.push({ delay: delay!, run: () => (handler as () => void)() });

        return 0;
      }

      return original(handler, delay, ...rest);
    }) as typeof window.setTimeout;
  });
}

/** Stops holding timers back; the held ones' delays, each still runnable by hand. */
async function releaseTimers(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    window.contextMenuTimersEnd!();

    return window.contextMenuTimers!.map((timer) => timer.delay);
  });
}

/** Writes the nested areas' signals, then waits for the render that binds them. */
async function nest(page: Page, state: Parameters<Hooks["nest"]>[0]): Promise<void> {
  await page.evaluate((state) => window.contextMenuFixture!.nest(state), state);
  await frames(page);
}

/** A blank point right of `target`, outside every area and menu. */
async function besideOf(target: Locator): Promise<Point> {
  const box = await target.boundingBox();

  expect(box).not.toBeNull();

  return { x: Math.round(box!.x + box!.width + 80), y: Math.round(box!.y + 20) };
}

/** A point inside `target`, offset from its top-left corner. */
async function inside(target: Locator, dx: number, dy: number): Promise<Point> {
  const box = await target.boundingBox();

  expect(box).not.toBeNull();

  return { x: Math.round(box!.x + dx), y: Math.round(box!.y + dy) };
}

/** Records `contextmenu`, `keydown`, `keyup` and `click` at the window, after every listener. */
async function traceEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.contextMenuTrace = [];

    for (const type of ["contextmenu", "keydown", "keyup", "click"]) {
      window.addEventListener(type, (event) => {
        const target = event.target;
        let name = "";

        if (target instanceof HTMLElement) {
          name = target.dataset["testid"] ?? target.localName;
        }

        const sample: Trace = { type, target: name, prevented: event.defaultPrevented };

        if (event instanceof KeyboardEvent) {
          sample.key = event.key;
        }

        window.contextMenuTrace?.push(sample);
      });
    }
  });
}

async function takeTrace(page: Page): Promise<Trace[]> {
  return page.evaluate(() => (window.contextMenuTrace ?? []).splice(0));
}

function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

const canvasContent = (page: Page) => page.getByTestId("canvas-content");

/** Opens the canvas menu by a right-click at `point`, on Copy. */
async function openCanvas(page: Page, point: Point): Promise<void> {
  await rightClick(page, point);
  await expectAt(canvasContent(page), point);
  await expect(page.getByTestId("canvas-copy")).toBeFocused();
}

test("CM2 server HTML carries nothing on the area, its authored id kept, and a closed menu Content without a name from a Trigger; eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  const read = async (area: Locator, content: Locator) =>
    area.evaluate(
      (element, content) => {
        const names: string[] = [];

        for (const attribute of element.attributes) {
          // Angular's own hydration and event-replay markers aren't the area's.
          const isAngular =
            attribute.name.startsWith("_ng") ||
            attribute.name === "ngb" ||
            attribute.name === "ngh" ||
            attribute.name === "jsaction";

          if (!isAngular) {
            names.push(`${attribute.name}=${attribute.value}`);
          }
        }

        return {
          area: names.sort(),
          role: content!.getAttribute("role"),
          popover: content!.getAttribute("popover"),
          inert: content!.hasAttribute("inert"),
          labelledby: content!.getAttribute("aria-labelledby"),
          label: content!.getAttribute("aria-label"),
        };
      },
      await content.elementHandle(),
    );
  let server: Awaited<ReturnType<typeof read>> | null = null;

  await fixture(page, "context-menu", info, async () => {
    server = await read(page.getByTestId("canvas"), canvasContent(page));
  });

  const expected = {
    area: ["class=canvas", "data-testid=canvas", "id=canvas-authored-id", "ogcontextmenutrigger="],
    role: "menu",
    popover: "manual",
    inert: true,
    labelledby: null,
    label: "Canvas actions",
  };

  expect(server).toEqual(expected);
  expect(await read(page.getByTestId("canvas"), canvasContent(page))).toEqual(expected);
});

test("CM3 a right-click opens Content at the pointer, below and toward the inline end, prevents the browser's menu and focuses the first item; RTL places it toward the left, it flips near the viewport's corner and keeps its viewport position on scroll", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await traceEvents(page);

  const area = page.getByTestId("canvas");
  const point = await inside(area, 240, 180);

  await openCanvas(page, point);
  await expect(page.getByTestId("canvas-state")).toHaveText("true");

  const [contextmenu] = (await takeTrace(page)).filter(({ type }) => type === "contextmenu");

  expect(contextmenu).toEqual({ type: "contextmenu", target: "canvas", prevented: true });
  expect(await takeLog(page)).toEqual(["canvas:true"]);
  expect((await placement(canvasContent(page))).side).toBe("block-end");

  // The point stays where it was in the viewport while the page scrolls.
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
  await frames(page);
  await expectAt(canvasContent(page), point);
  // Focus returns where it was before the right-click: the fixture's attach button.
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);
  await page.evaluate(() => window.scrollTo(0, 0));

  // Right to left: toward the left of the pointer.
  await canvas(page, { dir: "rtl" });
  await expect(area).toHaveAttribute("dir", "rtl");
  await rightClick(page, point);
  await expectAt(canvasContent(page), point, "right");
  await expect(page.getByTestId("canvas-copy")).toBeFocused();
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);
  await canvas(page, { dir: null });

  // Near the viewport's bottom-right corner it flips above and toward the left.
  const box = await area.boundingBox();

  await page.setViewportSize({ width: Math.round(box!.x + box!.width), height: 500 });

  const corner = { x: Math.round(box!.x + box!.width) - 8, y: 492 };

  await rightClick(page, corner);
  await expect.poll(async () => (await placement(canvasContent(page))).side).toBe("block-start");

  const flipped = await placement(canvasContent(page));

  expect(flipped.bottom).toBe(corner.y);
  expect(flipped.right).toBeLessThanOrEqual(Math.round(box!.x + box!.width));
  await expect(page.getByTestId("canvas-copy")).toBeFocused();
});

test("CM8 a right-click while the menu is shown closes it with its submenu and reopens it at the new point on its first item once it natively closed, keeping the opener", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const area = page.getByTestId("canvas");
  const first = await inside(area, 200, 120);
  const second = await inside(area, 420, 300);

  await page.getByTestId("node-a").focus();
  await openCanvas(page, first);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "canvas-front", ["canvas-content", "canvas-arrange-content"]);
  await takeLog(page);
  await page.evaluate(() => {
    window.contextMenuTrace = [];
    document
      .querySelector('[data-testid="canvas-content"]')!
      .addEventListener("beforetoggle", (event) => {
        window.contextMenuTrace!.push({
          type: "beforetoggle",
          target: (event as ToggleEvent).newState,
          prevented: false,
        });
      });
  });

  await rightClick(page, second);
  await expectAt(canvasContent(page), second);
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
  expect(await takeLog(page)).toEqual(["arrange:false", "canvas:false", "canvas:true"]);
  expect((await takeTrace(page)).map(({ target }) => target)).toEqual(["closed", "open"]);

  // The repeat kept Node A, focused before the first invocation, as the opener.
  await page.keyboard.press("Escape");
  await expectState(page, "node-a", []);
});

for (const key of ["Shift+F10", "ContextMenu"] as const) {
  test(`CM13 ${key} on a focused element in the area opens once at its block-end, inline-start corner on the first item; the key's keyup, auto-repeats and any native contextmenu are cancelled, and a right-click right after opens at the pointer`, async ({
    page,
  }, info) => {
    await fixture(page, "context-menu", info);

    const nodeA = page.getByTestId("node-a");
    const corner = await nodeA.evaluate((element) => {
      const box = element.getBoundingClientRect();

      return { x: box.left, y: box.bottom };
    });

    await nodeA.focus();
    await traceEvents(page);

    const physical = key === "Shift+F10" ? "F10" : key;

    if (key === "Shift+F10") {
      await page.keyboard.down("Shift");
    }

    await page.keyboard.down(physical);
    await expectAt(canvasContent(page), corner);
    await expect(page.getByTestId("canvas-copy")).toBeFocused();
    // Held: auto-repeats arrive on the item, which now has focus.
    await page.keyboard.down(physical);
    await page.keyboard.down(physical);
    await page.keyboard.up(physical);

    if (key === "Shift+F10") {
      await page.keyboard.up("Shift");
    }

    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:true"]);

    const trace = await takeTrace(page);

    for (const sample of trace) {
      const isTracked = sample.key === physical || sample.type === "contextmenu";

      if (isTracked) {
        expect(sample, JSON.stringify(trace)).toMatchObject({ prevented: true });
      }
    }

    expect(trace.filter(({ type, key }) => type === "keyup" && key === physical)).toHaveLength(1);

    const point = await inside(page.getByTestId("canvas"), 400, 260);

    await rightClick(page, point);
    await expectAt(canvasContent(page), point);
    await expect(page.getByTestId("canvas-copy")).toBeFocused();
    await page.keyboard.press("Escape");
    await expectState(page, "node-a", []);
  });
}

test("CM4 a Ctrl+click's contextmenu opens at the pointer; while the Menu is disabled a right-click keeps the browser's menu and opens nothing", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await traceEvents(page);

  const area = page.getByTestId("canvas");
  const point = await inside(area, 300, 220);

  // macOS sends Ctrl+click as a primary-button contextmenu.
  await area.evaluate((node, point) => {
    node.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 0,
        ctrlKey: true,
        clientX: point.x,
        clientY: point.y,
      }),
    );
  }, point);
  await expectAt(canvasContent(page), point);
  await expect(page.getByTestId("canvas-copy")).toBeFocused();
  expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
    { type: "contextmenu", target: "canvas", prevented: true },
  ]);
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);
  await takeLog(page);

  await canvas(page, { disabled: true });
  await frames(page);
  await rightClick(page, point);
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).toEqual([]);
  expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
    { type: "contextmenu", target: "canvas", prevented: false },
  ]);
  expect(await takeLog(page)).toEqual([]);
});

test("CM5 focus returns to the element focused before the invocation: Escape, activation before select emits and Tab from Node A, and Escape and activation for an outside field focused before a right-click", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const nodeA = page.getByTestId("node-a");

  // Activation focuses Node A before `select` emits.
  await nodeA.focus();
  await page.keyboard.press("Shift+F10");
  await expectState(page, "canvas-copy", ["canvas-content"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectSettled(page, "node-a", []);
  expect(await page.evaluate(() => window.contextMenuFixture!.selectFocus.splice(0))).toEqual([
    "node-a",
  ]);
  // The menu was already closed when `select` ran.
  expect(await page.evaluate(() => window.contextMenuFixture!.selectOpen.splice(0))).toEqual([
    false,
  ]);

  // Tab continues natively from Node A.
  await page.keyboard.press("Shift+F10");
  await expectState(page, "canvas-copy", ["canvas-content"]);
  await page.keyboard.press("Tab");
  await expectSettled(page, "node-next", []);

  // A right-click with an outside field focused returns there, though its mousedown moved focus.
  const outside = page.getByTestId("outside-input");
  const point = await inside(page.getByTestId("canvas"), 320, 240);

  await outside.focus();
  await openCanvas(page, point);
  await page.keyboard.press("Escape");
  await expectSettled(page, "outside-input", []);
  await outside.focus();
  await openCanvas(page, point);
  await page.getByTestId("canvas-paste").click();
  await expectSettled(page, "outside-input", []);
  expect(await page.evaluate(() => window.contextMenuFixture!.selectFocus.splice(0))).toEqual([
    "outside-input",
  ]);
  expect(await page.evaluate(() => window.contextMenuFixture!.selectOpen.splice(0))).toEqual([
    false,
  ]);
});

test("CM6 a script close with focus in the menu returns focus to the opener after render", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("node-a").focus();
  await openCanvas(page, await inside(page.getByTestId("canvas"), 260, 200));
  await canvas(page, { open: false });
  await expectSettled(page, "node-a", []);
});

test("CM7 with nothing focused before a right-click on the non-focusable area, Escape, activation and Tab close the menu and focus leaves it", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const point = await inside(page.getByTestId("canvas"), 260, 200);
  const blur = () =>
    page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
  const outcomes: Record<string, string | null> = {};
  const settledFocus = async (name: string) => {
    await expect.poll(async () => (await snapshot(page)).open).toEqual([]);
    await frames(page);

    const { focus } = await snapshot(page);

    expect(focus === null || !focus.startsWith("canvas-"), `${name}: ${focus}`).toBe(true);
    outcomes[name] = focus;
  };

  await blur();
  await openCanvas(page, point);
  await page.keyboard.press("Escape");
  await settledFocus("escape");
  await blur();
  await openCanvas(page, point);
  await page.keyboard.press("Enter");
  await settledFocus("activation");
  await blur();
  await openCanvas(page, point);
  await page.keyboard.press("Tab");
  await settledFocus("tab");
  info.annotations.push({ type: "focus outcomes", description: JSON.stringify(outcomes) });
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`CM9 with an animated exit (${motion}), right-clicks at A, B and C while A's exit runs open once, at C; Escape keeps Content with data-leaving until its exit ends`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: motion });
    await fixture(page, "context-menu", info);
    await canvas(page, { animate: true });

    const area = page.getByTestId("canvas");
    const [a, b, c] = [
      await inside(area, 120, 100),
      await inside(area, 300, 200),
      await inside(area, 480, 300),
    ];

    // The exit holds until the test finishes it: C certainly arrives while A's exit runs.
    await canvasContent(page).evaluate((node) => {
      (node as HTMLElement).style.animationDuration = "600s";
    });
    await openCanvas(page, a);
    await takeLog(page);
    await rightClick(page, b);
    await expect.poll(() => exiting(page)).toBe(true);
    await rightClick(page, c);
    await frames(page);
    expect(await exiting(page)).toBe(true);
    expect(await takeLog(page)).toEqual(["canvas:false"]);
    await finishExit(page);
    await expectAt(canvasContent(page), c);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:true"]);

    // An ordinary dismissal keeps Content shown, with `data-leaving`, until its exit ends.
    await page.keyboard.press("Escape");
    await expect.poll(() => exiting(page)).toBe(true);
    await frames(page);
    expect(await exiting(page)).toBe(true);
    await finishExit(page);
    await expect.poll(async () => (await placement(canvasContent(page))).open).toBe(false);
  });
}

test("CM10 a pending reopen is retired by a newer decision: an outside press, a model write that changes the decision, and one through substituted Options; a write of the value already in force retires nothing", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { animate: true });
  // A long exit keeps each repeat pending while the next gesture or write arrives.
  await canvasContent(page).evaluate((node) => {
    (node as HTMLElement).style.animationDuration = "1500ms";
  });

  const area = page.getByTestId("canvas");
  const a = await inside(area, 140, 120);
  const b = await inside(area, 420, 300);
  const repeat = async () => {
    await openCanvas(page, a);
    await rightClick(page, b);
    await expect(canvasContent(page)).toHaveAttribute("data-leaving", /.*/);
    await takeLog(page);
  };

  // An outside press before the native close.
  await repeat();
  await page.getByTestId("outside-input").click();
  await expectSettled(page, "outside-input", []);
  expect(await takeLog(page)).toEqual([]);

  // A model write that opens and closes again in one turn: a new decision.
  await repeat();
  await page.evaluate(() => {
    window.contextMenuFixture!.canvas({ open: true });
    window.contextMenuFixture!.canvas({ open: false });
  });
  await frames(page);
  await page.evaluate(() => {
    window.contextMenuFixture!.canvas({ open: true });
  });
  await expectAt(canvasContent(page), a);
  await canvas(page, { open: false });
  await expect.poll(async () => (await placement(canvasContent(page))).open).toBe(false);
  await page.waitForTimeout(350);
  expect((await placement(canvasContent(page))).open).toBe(false);
  await takeLog(page);

  // Writing false while it's already false changes nothing: the reopen still happens.
  await repeat();
  await canvas(page, { open: false });
  await expectAt(canvasContent(page), b);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await placement(canvasContent(page))).open).toBe(false);

  // Substituted Options: the factory root's own signal.
  const factory = page.getByTestId("factory-area");
  const fa = await inside(factory, 40, 20);
  const fb = await inside(factory, 200, 50);

  await page.getByTestId("factory-content").evaluate((node) => {
    node.setAttribute("data-animate", "");
    (node as HTMLElement).style.animationDuration = "1500ms";
  });
  await rightClick(page, fa);
  await expectAt(page.getByTestId("factory-content"), fa);
  await rightClick(page, fb);
  await expect(page.getByTestId("factory-content")).toHaveAttribute("data-leaving", /.*/);
  await page.evaluate(() => {
    window.contextMenuFixture!.factory({ open: true });
    window.contextMenuFixture!.factory({ open: false });
  });
  await expect
    .poll(async () => (await placement(page.getByTestId("factory-content"))).open)
    .toBe(false);
  await page.waitForTimeout(350);
  expect((await placement(page.getByTestId("factory-content"))).open).toBe(false);
});

test("CM11 an open write before the first invocation presents nothing; the first right-click then presents at once on its first item; after a close an open write reopens at the last point", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { open: true });
  await frames(page);
  await expectSettled(page, "attach-fixture", []);
  await expect(page.getByTestId("canvas-state")).toHaveText("false");

  const point = await inside(page.getByTestId("canvas"), 280, 160);

  await openCanvas(page, point);
  await expect(page.getByTestId("canvas-state")).toHaveText("true");
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);
  await canvas(page, { open: true });
  await expectAt(canvasContent(page), point);
  // An app write moves no focus.
  await expectSettled(page, "attach-fixture", ["canvas-content"]);
});

test("CM12 removing or replacing parts: a repeat while Content is replaced or the area removed opens nothing; an open menu whose area is removed hides, and a remounted area presents only after its first invocation", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const content = page.getByTestId("life-content");
  const point = async (dx: number, dy: number) => inside(page.getByTestId("life-area"), dx, dy);

  // Content replaced while the repeat waits for the exit.
  const a = await point(40, 20);

  await rightClick(page, a);
  await expectAt(content, a);
  await rightClick(page, await point(200, 50));
  await expect(content).toHaveAttribute("data-leaving", /.*/);
  await life(page, { replaceContent: true });
  await expectSettled(page, null, []);
  await expect(content).toHaveText("Odd");

  // The area removed while the repeat waits.
  await rightClick(page, a);
  await expectAt(content, a);
  await rightClick(page, await point(200, 50));
  await expect(content).toHaveAttribute("data-leaving", /.*/);
  await life(page, { area: false });
  await expectSettled(page, null, []);
  await life(page, { area: true });
  await expect(page.getByTestId("life-area")).toBeVisible();
  await rightClick(page, a);
  await expectAt(content, a);

  // The area removed while open: hidden, still requested; remounted, nothing until invoked.
  await life(page, { area: false });
  await expect.poll(async () => (await placement(content)).open).toBe(false);
  expect(await page.evaluate(() => window.contextMenuFixture!.log.at(-1))).toBe("life:true");
  await life(page, { area: true });
  await expect(page.getByTestId("life-area")).toBeVisible();
  await frames(page);
  expect((await placement(content)).open).toBe(false);

  const b = await point(150, 40);

  await rightClick(page, b);
  await expectAt(content, b);
  await expect(page.getByTestId("life-item")).toBeFocused();
});

test("CM14 a right-click inside open Content, inside an open submenu's Content and inside Node B's open menu is cancelled and opens or moves nothing", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const point = await inside(page.getByTestId("canvas"), 220, 140);

  await openCanvas(page, point);
  await traceEvents(page);
  await takeLog(page);
  await page.getByTestId("canvas-paste").click({ button: "right" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "canvas-front", ["canvas-content", "canvas-arrange-content"]);
  await page.getByTestId("canvas-front").click({ button: "right" });
  await expectSettled(page, "canvas-front", ["canvas-content", "canvas-arrange-content"]);
  await expectAt(canvasContent(page), point);
  expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
    { type: "contextmenu", target: "canvas-paste", prevented: true },
    { type: "contextmenu", target: "canvas-front", prevented: true },
  ]);
  expect(await takeLog(page)).toEqual(["arrange:true"]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);

  // Node B's Content is authored inside the canvas area: the canvas leaves it to Node B.
  const blank = await beside(page);

  for (const canvasFirst of [false, true]) {
    if (canvasFirst) {
      await openCanvas(page, point);
    }

    await page.getByTestId("node-b").click({ button: "right" });
    await expectState(page, "node-b-rename", ["node-b-content"]);

    if (canvasFirst) {
      // Node B's invocation closed the canvas as outside; the app reopens it at its point.
      await canvas(page, { open: true });
      await expectAt(canvasContent(page), point);
    }

    await takeLog(page);
    await takeTrace(page);
    await page.getByTestId("node-b-rename").click({ button: "right" });
    await frames(page);

    let open = ["node-b-content"];

    if (canvasFirst) {
      open = ["node-b-content", "canvas-content"];
      await expectAt(canvasContent(page), point);
    }

    await expect.poll(async () => (await snapshot(page)).open.sort()).toEqual(open.sort());
    expect(await takeLog(page)).toEqual([]);
    expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
      { type: "contextmenu", target: "node-b-rename", prevented: true },
    ]);
    await page.mouse.click(blank.x, blank.y);
    await expectState(page, null, []);
    await takeLog(page);
  }
});

test("CM15 nested areas: the innermost enabled area takes the right-click; Node B opens with the canvas closed or open, the canvas's right-click closes Node B, and with Node B disabled the canvas opens there", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const nodeB = page.getByTestId("node-b");
  const inB = await inside(nodeB, 40, 30);
  const elsewhere = await inside(page.getByTestId("canvas"), 200, 300);

  await rightClick(page, inB);
  await expectAt(page.getByTestId("node-b-content"), inB);
  await expectState(page, "node-b-rename", ["node-b-content"]);
  expect(await takeLog(page)).toEqual(["node-b:true"]);

  // The canvas's own right-click is outside Node B's menu.
  // The claiming area opens its menu first; the others then dismiss theirs as outside.
  await openCanvas(page, elsewhere);
  await expectState(page, "canvas-copy", ["canvas-content"]);
  expect(await takeLog(page)).toEqual(["canvas:true", "node-b:false"]);

  // Node B's right-click is outside the canvas menu's branch, though inside its area.
  await rightClick(page, inB);
  await expectState(page, "node-b-rename", ["node-b-content"]);
  expect(await takeLog(page)).toEqual(["node-b:true", "canvas:false"]);
  await page.keyboard.press("Escape");
  await expectState(page, null, []);
  await takeLog(page);

  await canvas(page, { nodeBDisabled: true });
  await rightClick(page, inB);
  await expectAt(canvasContent(page), inB);
  await expectState(page, "canvas-copy", ["canvas-content"]);
  expect(await takeLog(page)).toEqual(["canvas:true"]);
});

test("CM16 an area inside open Content opens its own menu, nested under the canvas menu, which stays open; Escape returns to the canvas item", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await openCanvas(page, await inside(page.getByTestId("canvas"), 120, 100));
  await traceEvents(page);
  await takeLog(page);

  const selection = page.getByTestId("selection-area");
  const point = await inside(selection, 10, 8);

  await rightClick(page, point);
  await expectAt(page.getByTestId("selection-content"), point);
  await expectSettled(page, "selection-inspect", ["canvas-content", "selection-content"]);
  expect(await takeLog(page)).toEqual(["selection:true"]);
  expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
    { type: "contextmenu", target: "selection-area", prevented: true },
  ]);
  await page.keyboard.press("Escape");
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
});

test("CM17 a right-click outside the area closes the menu without cancelling the browser's menu or moving focus, and another area's right-click closes it and opens that one", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const point = await inside(page.getByTestId("canvas"), 200, 150);

  await page.getByTestId("node-a").focus();
  await openCanvas(page, point);
  await traceEvents(page);
  await takeLog(page);
  // Right of the area, inside every engine's viewport.
  await rightClick(page, await beside(page));
  await expectSettled(page, null, []);
  expect(await takeLog(page)).toEqual(["canvas:false"]);
  const [outside] = (await takeTrace(page)).filter(({ type }) => type === "contextmenu");

  expect(outside?.prevented).toBe(false);
  expect(outside?.target).not.toBe("canvas");

  await openCanvas(page, point);
  await takeLog(page);
  await page.getByTestId("other-area").click({ button: "right" });
  await expectSettled(page, "other-item", ["other-content"]);
  expect(await takeLog(page)).toEqual(["other:true", "canvas:false"]);
});

test("CM18 the area is a branch boundary and outside the menu for presses: a Popover authored inside it opens while the canvas menu is closed, and a primary press in the area closes an open menu and runs the area's click", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("inside-trigger").click();
  await expectState(page, "inside-trigger", ["inside-content"]);
  expect(await takeLog(page)).toEqual(["inside:true"]);
  await page.keyboard.press("Escape");
  await expectState(page, "inside-trigger", []);
  await takeLog(page);

  const point = await inside(page.getByTestId("canvas"), 300, 200);

  await openCanvas(page, point);
  await page.evaluate(() => window.contextMenuFixture!.clicks.splice(0));
  // Beside Content, which covers the area right of and below the point.
  await page.mouse.click(point.x - 100, point.y + 100);
  await expectSettled(page, null, []);
  expect(await page.evaluate(() => window.contextMenuFixture!.clicks.splice(0))).toEqual([
    "canvas",
  ]);
  expect(await takeLog(page)).toEqual(["canvas:true", "canvas:false"]);

  // With the canvas menu open, the inside Popover's Trigger closes it and opens its own.
  await openCanvas(page, point);
  await page.getByTestId("inside-trigger").click();
  await expectSettled(page, "inside-trigger", ["inside-content"]);
});

test("CM19 Escape during an invocation's opening: on the area in a Dialog it closes only the menu; on a sibling Query field with open suggestions it closes them and keeps the Dialog; with only an app open write it closes the Dialog", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.evaluate(() => window.contextMenuFixture!.dialog({ open: true }));

  const dialog = page.getByTestId("dialog");
  const area = page.getByTestId("dialog-area");

  await expect(dialog).toHaveAttribute("open", "");
  await area.focus();

  // The right-click and Escape in one task: the menu was requested but isn't shown yet.
  const consumed = await area.evaluate((node) => {
    const box = node.getBoundingClientRect();

    node.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + 20,
        clientY: box.top + 20,
      }),
    );

    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });

    node.dispatchEvent(escape);

    return escape.defaultPrevented;
  });

  expect(consumed).toBe(true);
  await expectSettled(page, "dialog-area", []);
  await expect(dialog).toHaveAttribute("open", "");
  expect(await takeLog(page)).toEqual(["dialog-menu:true", "dialog-menu:false"]);

  // From the Query field, Escape follows the layer rules: its suggestions close, the Dialog stays.
  const query = page.getByTestId("dialog-query");

  await query.focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "dialog-query", ["dialog-query-content"]);
  await query.evaluate((node) => {
    const area = document.querySelector('[data-testid="dialog-area"]')!;
    const box = area.getBoundingClientRect();

    area.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + 20,
        clientY: box.top + 20,
      }),
    );
    node.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(async () => (await snapshot(page)).open).not.toContain("dialog-query-content");
  await expect(dialog).toHaveAttribute("open", "");
  info.annotations.push({ type: "after", description: JSON.stringify(await snapshot(page)) });
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await snapshot(page)).open).toEqual([]);
  await expect(dialog).toHaveAttribute("open", "");
  await takeLog(page);

  // An app write is no invocation: Escape on the area while it's requested open, not yet shown,
  // goes to the Dialog.
  await area.focus();
  await area.evaluate((node) => {
    window.contextMenuFixture!.dialogMenuWrite(true);
    node.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await expect(dialog).not.toHaveAttribute("open", /.*/);
});

test("CM20 a contextmenu replayed after eager or incremental hydration opens nothing; the next live right-click opens the menu", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/context-menu", info);
  const dispatch = () =>
    page.getByTestId("canvas").evaluate((node) => {
      const box = node.getBoundingClientRect();

      node.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: box.left + 200,
          clientY: box.top + 150,
        }),
      );
    });

  expect(await page.getByTestId("canvas").getAttribute("jsaction")).toContain("contextmenu");

  if (incremental(info)) {
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    await dispatch();
  } else {
    await dispatch();
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  }

  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await frames(page);
  await expectSettled(page, "attach-fixture", []);
  expect(await takeLog(page)).toEqual([]);

  const point = await inside(page.getByTestId("canvas"), 300, 200);

  await openCanvas(page, point);
  expect(await takeLog(page)).toEqual(["canvas:true"]);
  await assertReferences(page, info);
  await stopRetentionObservation(page);
});

/** Touch input: trusted CDP touch in Chromium, dispatched pointer events and click elsewhere. */
type Touch = {
  readonly trusted: boolean;
  down(point: Point): Promise<void>;
  move(point: Point): Promise<void>;
  up(point: Point): Promise<void>;
  cancel(point: Point): Promise<void>;
};

/**
 * The dispatched release's click: a touch `PointerEvent` (default), the mouse-shaped ones WebKit
 * can report for a touch (a `MouseEvent`, or a `PointerEvent` with `pointerType` `mouse`), or none.
 * It goes to `target` (a test ID), else to the pressed element.
 */
type ReleaseClick = {
  readonly shape: "touch" | "mouse" | "pointer-mouse" | "none";
  readonly target?: string;
};

async function touchscreen(
  page: Page,
  browserName: string,
  release: ReleaseClick = { shape: "touch" },
): Promise<Touch> {
  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    const send = async (
      type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
      points: Point[],
    ) => {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map((point) => ({ ...point, id: 1 })),
      });
    };

    return {
      trusted: true,
      down: (point) => send("touchStart", [point]),
      move: (point) => send("touchMove", [point]),
      up: () => send("touchEnd", []),
      cancel: () => send("touchCancel", []),
    };
  }

  const dispatch = async (type: string, point: Point) => {
    await page.evaluate(
      ({ type, point, release }) => {
        const store = window as unknown as { contextMenuPressTarget?: Element };
        const target = document.elementFromPoint(point.x, point.y) ?? document.body;

        if (type === "pointerdown") {
          store.contextMenuPressTarget = target;
        }
        const init = {
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0,
          buttons: 1,
          clientX: point.x,
          clientY: point.y,
        };

        if (type === "pointermove") {
          init.button = -1;
        }

        if (type === "pointerup" || type === "pointercancel") {
          init.buttons = 0;
        }

        target.dispatchEvent(new PointerEvent(type, init));

        // The release's compatibility mousedown and click go where the press began, as an engine's
        // do for a contact that didn't move, so a listener on the pressed element would see them.
        if (type === "pointerup") {
          const pressed = store.contextMenuPressTarget ?? target;
          const mouse = { ...init, buttons: 1, detail: 1 };

          pressed.dispatchEvent(new MouseEvent("mousedown", mouse));
          pressed.dispatchEvent(new MouseEvent("mouseup", { ...mouse, buttons: 0 }));

          const clicked =
            release.target === undefined
              ? pressed
              : document.querySelector(`[data-testid="${release.target}"]`)!;
          // A pointer's click has detail 1; a keyboard activation's has 0.
          const click = { ...init, buttons: 0, detail: 1 };

          if (release.shape === "touch") {
            clicked.dispatchEvent(new PointerEvent("click", click));
          } else if (release.shape === "mouse") {
            clicked.dispatchEvent(new MouseEvent("click", click));
          } else if (release.shape === "pointer-mouse") {
            clicked.dispatchEvent(
              new PointerEvent("click", { ...click, pointerType: "mouse", pointerId: 1 }),
            );
          }
        }
      },
      { type, point, release },
    );
  };

  return {
    trusted: false,
    down: (point) => dispatch("pointerdown", point),
    move: (point) => dispatch("pointermove", point),
    up: (point) => dispatch("pointerup", point),
    cancel: (point) => dispatch("pointercancel", point),
  };
}

/** Records, at the window after every listener, whether each primary `mousedown` was prevented. */
async function traceMousedowns(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.contextMenuMousedowns = [];
    window.addEventListener("mousedown", (event) => {
      if (event.button === 0) {
        window.contextMenuMousedowns?.push(event.defaultPrevented);
      }
    });
  });
}

async function takeMousedowns(page: Page): Promise<boolean[]> {
  return page.evaluate(() => (window.contextMenuMousedowns ?? []).splice(0));
}

async function takeClicks(page: Page): Promise<string[]> {
  return page.evaluate(() => window.contextMenuFixture!.clicks.splice(0));
}

/**
 * Dispatches a native-shaped `contextmenu` for the touch contact at `point` on the canvas area, the
 * pressed element, as an engine sends it for a hold, also once Content is shown under the finger.
 * With `onRelease`, it's sent from the contact's `pointerup` (document bubble), after the release
 * and before its click, as Pointer Events allows.
 */
async function touchContextMenu(
  page: Page,
  point: Point,
  mouseShaped: boolean,
  onRelease = false,
): Promise<void> {
  await page.evaluate(
    ({
      point,
      mouseShaped,
      onRelease,
    }: {
      point: Point;
      mouseShaped: boolean;
      onRelease: boolean;
    }) => {
      const send = () => {
        const target = document.querySelector('[data-testid="canvas"]')!;
        const init = { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y };

        // Mouse-shaped: an event with mouse data only, matched by its coordinates, as next to
        // Chromium's trusted CDP contact; else one with the dispatched contact's pointer data.
        if (mouseShaped) {
          target.dispatchEvent(new MouseEvent("contextmenu", init));

          return;
        }

        target.dispatchEvent(
          new PointerEvent("contextmenu", { ...init, pointerId: 7, pointerType: "touch" }),
        );
      };

      if (onRelease) {
        document.addEventListener("pointerup", send, { once: true });

        return;
      }

      send();
    },
    { point, mouseShaped, onRelease },
  );
}

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("CM21 a touch hold opens at the point on its first item after 500 ms and its click reaches no listener; a move past 10 px or an early release opens nothing, and a tap after a hold clicks", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const nodeA = await inside(page.getByTestId("node-a"), 8, 8);
    const blank = await inside(page.getByTestId("canvas"), 300, 300);

    // On Node A: neither its click listener nor the area's runs, and its compatibility mousedown,
    // where the engine sends one, is prevented, so focus stays on Copy.
    await traceMousedowns(page);
    await takeClicks(page);
    await touch.down(nodeA);
    await expectAt(canvasContent(page), nodeA);
    await expect(page.getByTestId("canvas-copy")).toBeFocused();
    await touch.up(nodeA);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeClicks(page)).toEqual([]);

    const holdMousedowns = await takeMousedowns(page);

    expect(
      holdMousedowns.every((prevented) => prevented),
      JSON.stringify(holdMousedowns),
    ).toBe(true);

    if (!touch.trusted) {
      expect(holdMousedowns).toEqual([true]);
    }

    expect(await takeLog(page)).toEqual(["canvas:true"]);
    await page.keyboard.press("Escape");
    await expectState(page, "attach-fixture", []);

    // A tap right after: its click runs (the menu was closed).
    await touch.down(blank);
    await touch.up(blank);
    await expect.poll(() => takeClicks(page)).toEqual(["canvas"]);
    await takeLog(page);

    // Moving 11 px.
    await touch.down(blank);
    await touch.move({ x: blank.x + 11, y: blank.y });
    await page.waitForTimeout(600);
    await touch.up({ x: blank.x + 11, y: blank.y });
    await expectNoneOpen(page);
    await takeClicks(page);

    // Released early (after 200 ms, leaving room for slow round trips): nothing opens, the click
    // runs and its mousedown isn't prevented.
    await takeMousedowns(page);
    await touch.down(blank);
    await page.waitForTimeout(200);
    await touch.up(blank);
    await page.waitForTimeout(200);
    await expectNoneOpen(page);
    expect(await takeClicks(page)).toEqual(["canvas"]);
    expect(await takeLog(page)).toEqual([]);
    expect((await takeMousedowns(page)).some((prevented) => prevented)).toBe(false);

    // The threshold in controlled time, with dispatched touch in every engine: the press's timer is
    // held back, so nothing else opens the menu; the press asked for exactly 500 ms, and running
    // that timer opens it at its point.
    const dispatched = await touchscreen(page, "dispatched");

    await holdTimers(page);
    await dispatched.down(blank);
    await page.waitForTimeout(700);
    await frames(page);
    expect((await snapshot(page)).open).toEqual([]);
    expect(await takeLog(page)).toEqual([]);
    expect(await releaseTimers(page)).toEqual([500]);
    await page.evaluate(() => window.contextMenuTimers![0]!.run());
    expect(await takeLog(page)).toEqual(["canvas:true"]);
    await expectAt(canvasContent(page), blank);
    await dispatched.up(blank);
    await page.keyboard.press("Escape");
    await expectNoneOpen(page);
    await takeLog(page);
    await takeClicks(page);

    // Cancelled after 200 ms: nothing opens at 500 ms.
    await touch.down(blank);
    await page.waitForTimeout(200);
    await touch.cancel(blank);
    await page.waitForTimeout(500);
    await expectNoneOpen(page);
    expect(await takeLog(page)).toEqual([]);
  });

  test("CM22 nested areas start one hold: Node B's opens, a disabled Node B leaves it to the canvas; the area removed or the Menu disabled during the hold opens nothing", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const inB = await inside(page.getByTestId("node-b"), 40, 30);

    await touch.down(inB);
    await expectState(page, "node-b-rename", ["node-b-content"]);
    await touch.up(inB);
    await expectSettled(page, "node-b-rename", ["node-b-content"]);
    expect(await takeLog(page)).toEqual(["node-b:true"]);
    await page.keyboard.press("Escape");
    await expectState(page, "attach-fixture", []);
    await takeLog(page);

    await canvas(page, { nodeBDisabled: true });
    await touch.down(inB);
    await expectAt(canvasContent(page), inB);
    await touch.up(inB);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:true"]);
    await page.keyboard.press("Escape");
    await expectState(page, "attach-fixture", []);
    await takeLog(page);

    // The Menu disabled during the hold.
    const blank = await inside(page.getByTestId("canvas"), 300, 300);

    await touch.down(blank);
    await page.waitForTimeout(200);
    await canvas(page, { disabled: true });
    await page.waitForTimeout(500);
    await touch.up(blank);
    await expectNoneOpen(page);
    await canvas(page, { disabled: false });

    // The area removed during the hold.
    const lifeArea = await inside(page.getByTestId("life-area"), 40, 20);

    await touch.down(lifeArea);
    await page.waitForTimeout(200);
    await life(page, { area: false });
    await page.waitForTimeout(500);
    await touch.up(lifeArea);
    await expectNoneOpen(page);
    expect(await takeLog(page)).toEqual([]);
  });

  test("CM23 one hold opens once: a native contextmenu during the hold before or after its timer, or for its contact after its release, opens nothing more and the click is still cancelled; a right-click after the hold opens normally", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const area = page.getByTestId("canvas");
    const blank = await inside(area, 300, 300);

    for (const when of ["before", "after", "released"] as const) {
      await takeClicks(page);
      await touch.down(blank);

      if (when === "before") {
        await page.waitForTimeout(100);
        await touchContextMenu(page, blank, touch.trusted);
        await expectAt(canvasContent(page), blank);
        await page.waitForTimeout(500);
      } else {
        await expectAt(canvasContent(page), blank);
      }

      if (when === "after") {
        await touchContextMenu(page, blank, touch.trusted);
      }

      if (when === "released") {
        await touchContextMenu(page, blank, touch.trusted, true);
      }

      await touch.up(blank);

      await expectSettled(page, "canvas-copy", ["canvas-content"]);
      expect(await takeLog(page), when).toEqual(["canvas:true"]);
      expect(await takeClicks(page), when).toEqual([]);
      await page.keyboard.press("Escape");
      await expectState(page, "attach-fixture", []);
      await takeLog(page);
    }

    const point = await inside(area, 420, 200);

    await rightClick(page, point);
    await expectAt(canvasContent(page), point);
    expect(await takeLog(page)).toEqual(["canvas:true"]);
  });

  test("CM24 a hold while the menu is shown reopens it at the new point and the release doesn't dismiss it; a hold while another Popover is open closes that one as an outside press (trusted touch)", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const area = page.getByTestId("canvas");
    const a = await inside(area, 200, 140);
    const b = await inside(area, 460, 320);

    await touch.down(a);
    await expectAt(canvasContent(page), a);
    await touch.up(a);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    await takeLog(page);
    await touch.down(b);
    await expectAt(canvasContent(page), b);
    await touch.up(b);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:false", "canvas:true"]);
    await page.keyboard.press("Escape");
    await expectState(page, "attach-fixture", []);
    await takeLog(page);

    if (!touch.trusted) {
      // Outside dismissal reads trusted presses only; dispatched touch can't exercise it.
      return;
    }

    await page.getByTestId("ordinary-trigger").click();
    await expectState(page, "ordinary-trigger", ["ordinary-content"]);
    await takeLog(page);
    await touch.down(a);
    await expectAt(canvasContent(page), a);
    await touch.up(a);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect((await takeLog(page)).sort()).toEqual(["canvas:true", "ordinary:false"]);
  });
});

function isError(record: ErrorRecord, message: string): boolean {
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

const secondAnchor = "Popover supports only one mounted anchor.";
const subArea = "ogContextMenuTrigger requires a nearest ogMenu root, not an ogMenuSub.";

test("CM25 a second opener fails as a second Anchor in either order, and an area under an ogMenuSub fails, through ErrorHandler", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await fixture(page, "context-menu", info);
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  info.annotations.push({ type: "expected-error", description: "second opener, area under a Sub" });

  for (const [control, message] of [
    ["mount-area-then-trigger", secondAnchor],
    ["mount-trigger-then-area", secondAnchor],
    ["mount-sub-area", subArea],
  ] as const) {
    const before = runtimeErrors.records.filter((record) => isError(record, message)).length;

    await page.getByTestId(control).click();
    await expect
      .poll(async () => {
        await drainIssues();

        return runtimeErrors.records.filter((record) => isError(record, message)).length;
      })
      .toBeGreaterThan(before);
  }

  for (const record of runtimeErrors.records) {
    expect(isError(record, secondAnchor) || isError(record, subArea), record.text).toBe(true);
  }
});

test("CM26 with the area and Content in separate hydrate boundaries, nothing presents until Content hydrates; a right-click made before then stays requested and presents at its point once Content registers, and a later one reopens at its own", async ({
  page,
}, info) => {
  await fixture(page, "context-menu-split", info);

  const area = page.getByTestId("split-area");
  const content = page.getByTestId("split-content");

  if (incremental(info)) {
    await page.getByTestId("split-hydrate-area").click();

    const first = await inside(area, 40, 30);

    await rightClick(page, first);
    await frames(page);
    await page.waitForTimeout(300);
    expect(await content.evaluate((node) => node.matches(":popover-open"))).toBe(false);
    expect(await page.getByTestId("split-opens").textContent()).toBe("+");
    // Hydrated from script: no press that an outside dismissal could take.
    await page.evaluate(() => window.contextMenuSplit!.hydrateContent());
    // That right-click's request is still in force: Content presents at its point.
    await expectAt(content, first);
    expect(await page.getByTestId("split-opens").textContent()).toBe("+");
  } else {
    // Without incremental hydration the server renders the blocks' placeholders, and the browser
    // renders the blocks once their default trigger fires.
    await expect(area).toHaveCount(1);
    await expect.poll(() => content.evaluate((node) => node.hasAttribute("inert"))).toBe(true);
  }

  const second = await inside(area, 200, 80);

  await rightClick(page, second);
  await expectAt(content, second);
  await expect(page.getByTestId("split-item")).toBeFocused();
  await assertReferences(page, info);
});

test("CM27 a root whose Options a factory replaces opens from its area, reopens at the last point by a factory write after a close, and closes when the factory disables it", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const area = page.getByTestId("factory-area");
  const content = page.getByTestId("factory-content");
  const point = await inside(area, 60, 30);

  await rightClick(page, point);
  await expectAt(content, point);
  await expect(page.getByTestId("factory-item")).toBeFocused();
  await expect(page.getByTestId("factory-state")).toHaveText("true");
  await page.keyboard.press("Escape");
  await expectState(page, "attach-fixture", []);
  await page.evaluate(() => window.contextMenuFixture!.factory({ open: true }));
  await expectAt(content, point);
  await page.evaluate(() => window.contextMenuFixture!.factory({ disabled: true }));
  await expect.poll(async () => (await placement(content)).open).toBe(false);
  await traceEvents(page);
  await rightClick(page, point);
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).toEqual([]);
  expect((await takeTrace(page)).filter(({ type }) => type === "contextmenu")).toEqual([
    { type: "contextmenu", target: "factory-area", prevented: false },
  ]);
});

test("CM28 a repeat whose close is refused leaves nothing waiting: the menu stays at its point, the next right-click tries again, and once closes are accepted a right-click reopens at its point", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const area = page.getByTestId("canvas");
  const [a, b, c, d] = [
    await inside(area, 120, 100),
    await inside(area, 300, 200),
    await inside(area, 420, 260),
    await inside(area, 500, 300),
  ];

  await openCanvas(page, a);
  await takeLog(page);
  await page.evaluate(() => {
    window.contextMenuFixture!.refuseCanvasClose = true;
  });

  // Refused: the close listener writes the model back open; A stays shown, nothing waits.
  await rightClick(page, b);
  await frames(page);
  await expectAt(canvasContent(page), a);
  expect(await takeLog(page)).toEqual(["canvas:false", "canvas:true"]);

  // The next right-click tries to close again, rather than only moving a waiting point.
  await rightClick(page, c);
  await frames(page);
  await expectAt(canvasContent(page), a);
  expect(await takeLog(page)).toEqual(["canvas:false", "canvas:true"]);

  // Closes accepted again: a right-click reopens at its own point.
  await page.evaluate(() => {
    window.contextMenuFixture!.refuseCanvasClose = false;
  });
  await rightClick(page, d);
  await expectAt(canvasContent(page), d);
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
  expect(await takeLog(page)).toEqual(["canvas:false", "canvas:true"]);
});

test("CM29 the newest gesture wins across the repeat's own close: a right-click from its close listener reopens at its point, and a press outside from it leaves nothing waiting", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { animate: true });

  const area = page.getByTestId("canvas");
  const [a, b, c] = [
    await inside(area, 120, 100),
    await inside(area, 300, 200),
    await inside(area, 480, 300),
  ];

  // A right-click at C dispatched inside B's close.
  await openCanvas(page, a);
  await page.evaluate((c) => {
    window.contextMenuFixture!.onCanvasClose = () => {
      document.querySelector('[data-testid="canvas"]')!.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: c.x,
          clientY: c.y,
        }),
      );
    };
  }, c);
  await takeLog(page);
  await rightClick(page, b);
  await expectAt(canvasContent(page), c);
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
  expect(await takeLog(page)).toEqual(["canvas:false", "canvas:true"]);

  // A press outside dispatched inside B's close retires B.
  await page.evaluate(() => {
    window.contextMenuFixture!.onCanvasClose = () => {
      document
        .querySelector('[data-testid="outside-input"]')!
        .dispatchEvent(
          new PointerEvent("pointerdown", { bubbles: true, cancelable: true, isPrimary: true }),
        );
    };
  });
  await takeLog(page);
  await rightClick(page, b);
  await expect.poll(async () => (await placement(canvasContent(page))).open).toBe(false);
  await page.waitForTimeout(400);
  expect((await placement(canvasContent(page))).open).toBe(false);
  expect(await takeLog(page)).toEqual(["canvas:false"]);
});

test("CM30 a right-click outside dismisses each affected branch once, from its outermost menu: a protected Popover in the canvas menu keeps the whole branch open, and without it the nested menu and the canvas menu close", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const openBranch = async () => {
    await openCanvas(page, await inside(page.getByTestId("canvas"), 120, 100));
    await page.getByTestId("selection-area").click({ button: "right" });
    await expectState(page, "selection-inspect", ["canvas-content", "selection-content"]);
  };

  await openBranch();
  await canvas(page, { protectedOpen: true });
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["canvas-content", "protected-content", "selection-content"]);
  await takeLog(page);
  await rightClick(page, await beside(page));
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open.sort()).toEqual([
    "canvas-content",
    "protected-content",
    "selection-content",
  ]);
  expect(await takeLog(page)).toEqual([]);

  // Unprotected: one dismissal of the canvas branch, the nested menu first.
  await canvas(page, { protectedOpen: false });
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await snapshot(page)).open).toEqual(["canvas-content"]);
  await page.keyboard.press("Escape");
  await expectNoneOpen(page);
  await openBranch();
  await takeLog(page);
  await rightClick(page, await beside(page));
  await expectNoneOpen(page);
  expect(await takeLog(page)).toEqual(["selection:false", "canvas:false"]);
});

test("CM31 another area's gesture retires a waiting repeat: Node B's right-click and its Shift+F10, inside the canvas area, open Node B and the canvas doesn't reopen", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { animate: true });
  await canvasContent(page).evaluate((node) => {
    (node as HTMLElement).style.animationDuration = "1500ms";
  });

  const area = page.getByTestId("canvas");
  const a = await inside(area, 120, 100);
  const b = await inside(area, 120, 300);
  const inB = await inside(page.getByTestId("node-b"), 40, 30);

  for (const gesture of ["right-click", "keys"] as const) {
    await openCanvas(page, a);
    await rightClick(page, b);
    await expect(canvasContent(page)).toHaveAttribute("data-leaving", /.*/);
    await takeLog(page);

    if (gesture === "right-click") {
      await rightClick(page, inB);
    } else {
      await page.getByTestId("node-b").focus();
      await page.keyboard.press("Shift+F10");
    }

    await expect
      .poll(() => snapshot(page), gesture)
      .toEqual({ focus: "node-b-rename", open: ["node-b-content"] });
    // Past the canvas's exit: it never reopens.
    await page.waitForTimeout(1800);
    expect(await snapshot(page)).toEqual({ focus: "node-b-rename", open: ["node-b-content"] });
    expect(await takeLog(page), gesture).toEqual(["node-b:true"]);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await snapshot(page)).open).toEqual([]);
    await takeLog(page);
  }
});

test("CM32 the press's focus belongs to its own gesture: a click ends it, so a screen reader's contextmenu right where the click went returns focus to Node A; a press with no click lends it only to its own contextmenu, not to one elsewhere; and a right-click's own press still returns focus to the outside field", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const outside = page.getByTestId("outside-input");
  const canvasArea = page.getByTestId("canvas");
  const nodeA = await inside(page.getByTestId("node-a"), 10, 8);
  const point = await inside(canvasArea, 320, 240);
  const command = (at: Point) =>
    canvasArea.evaluate((node, at) => {
      // A command's contextmenu: mouse data only.
      node.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: at.x,
          clientY: at.y,
        }),
      );
    }, at);

  // A primary click on Node A, then a command at the very point it went down.
  await outside.focus();
  await page.mouse.click(nodeA.x, nodeA.y);
  await expect(page.getByTestId("node-a")).toBeFocused();
  await command(nodeA);
  await expectAt(canvasContent(page), nodeA);
  await page.keyboard.press("Escape");
  await expectSettled(page, "node-a", []);

  // A press with no click (dispatched), then focus moved and a command elsewhere.
  await outside.focus();
  await canvasArea.evaluate((node, at) => {
    node.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse",
        clientX: at.x,
        clientY: at.y,
      }),
    );
  }, nodeA);
  await page.getByTestId("node-a").focus();
  await command(point);
  await expectAt(canvasContent(page), point);
  await page.keyboard.press("Escape");
  await expectSettled(page, "node-a", []);

  // The right-click's own press: its mousedown blurred the field, which still gets focus back.
  await outside.focus();
  await openCanvas(page, point);
  await page.keyboard.press("Escape");
  await expectSettled(page, "outside-input", []);
});

test("CM33 a held shortcut swallows only its own native contextmenu: while Shift+F10 is held, another area's right-click opens it and closes the canvas, one outside keeps the browser's menu, and one in the canvas moves it to the pointer", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await traceEvents(page);

  // F10 stays held; Shift is released once its keydown was taken, since Firefox keeps a
  // Shift+right-click's contextmenu from content by design.
  const hold = async () => {
    await page.getByTestId("node-a").focus();
    await page.keyboard.down("Shift");
    await page.keyboard.down("F10");
    await expectState(page, "canvas-copy", ["canvas-content"]);
    await page.keyboard.up("Shift");
    await takeLog(page);
    await takeTrace(page);
  };
  const release = async () => {
    await page.keyboard.up("F10");
  };

  // Another area.
  await hold();
  await page.getByTestId("other-area").click({ button: "right" });
  await expectState(page, "other-item", ["other-content"]);
  expect(await takeLog(page)).toEqual(["other:true", "canvas:false"]);
  await release();
  await page.keyboard.press("Escape");
  await expectNoneOpen(page);

  // Outside every area.
  await hold();
  await rightClick(page, await beside(page));
  await expectNoneOpen(page);

  const [outside] = (await takeTrace(page)).filter(({ type }) => type === "contextmenu");

  expect(outside?.prevented).toBe(false);
  expect(await takeLog(page)).toEqual(["canvas:false"]);
  await release();

  // Inside the canvas: an ordinary invocation, at the pointer.
  await hold();

  const point = await inside(page.getByTestId("canvas"), 420, 300);

  await rightClick(page, point);
  await expectAt(canvasContent(page), point);
  await release();
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
});

test.describe("touch, round 2", () => {
  test.use({ hasTouch: true });

  test("CM34 becoming disabled ends a hold for good: disabled at 200 ms and enabled again at 400 ms, nothing opens; and a disabled area no longer swallows a late contextmenu for its opened contact", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const blank = await inside(page.getByTestId("canvas"), 300, 300);

    await touch.down(blank);
    await page.waitForTimeout(200);
    await canvas(page, { disabled: true });
    await page.waitForTimeout(200);
    await canvas(page, { disabled: false });
    await page.waitForTimeout(400);
    await expectNoneOpen(page);
    await touch.up(blank);
    expect(await takeLog(page)).toEqual([]);

    // An opened hold, then the Menu disabled: its contact's late contextmenu isn't prevented.
    await touch.down(blank);
    await expectAt(canvasContent(page), blank);
    await canvas(page, { disabled: true });
    await expectNoneOpen(page);

    const prevented = await page.getByTestId("canvas").evaluate((node, point) => {
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: point.x,
        clientY: point.y,
      });

      node.dispatchEvent(event);

      return event.defaultPrevented;
    }, blank);

    expect(prevented).toBe(false);
    await touch.up(blank);
  });

  test("CM35 a contact that moved within the slop stays one hold for a mouse-shaped native contextmenu at its new point, whether that event or the timer comes first", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const blank = await inside(page.getByTestId("canvas"), 300, 300);
    const moved = { x: blank.x + 5, y: blank.y };

    // Native first, at the moved point: it opens there, and the timer adds nothing.
    await touch.down(blank);
    await touch.move(moved);
    await touchContextMenu(page, moved, true);
    await expectAt(canvasContent(page), moved);
    await page.waitForTimeout(600);
    await touch.up(moved);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:true"]);
    await page.keyboard.press("Escape");
    await expectNoneOpen(page);
    await takeLog(page);

    // The timer first, at the down point: the later native event for the moved contact adds nothing.
    await touch.down(blank);
    await touch.move(moved);
    await expectAt(canvasContent(page), blank);
    await touchContextMenu(page, moved, true);
    await touch.up(moved);
    await expectSettled(page, "canvas-copy", ["canvas-content"]);
    expect(await takeLog(page)).toEqual(["canvas:true"]);
  });
});

test("CM36 the area anchors its Menu's Popover whatever Popover sits on or above it: an ordinary Popover co-applied to the area, the area on its Menu's own element, and a Popover between the Menu and the area each work, and the co-applied Popover stays independent of the menu", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  for (const name of ["coapplied", "self", "between"] as const) {
    const area = page.getByTestId(`${name}-area`);

    await area.scrollIntoViewIfNeeded();

    const point = await inside(area, 120, 40);

    await rightClick(page, point);
    await expectAt(page.getByTestId(`${name}-content`), point);
    await expect(page.getByTestId(`${name}-item`)).toBeFocused();
    await page.keyboard.press("Escape");
    await expectNoneOpen(page);
  }

  // The co-applied Popover is inside the area: it opens while its menu is closed.
  await page.getByTestId("coapplied-trigger").scrollIntoViewIfNeeded();
  await page.getByTestId("coapplied-trigger").click();
  await expectState(page, "coapplied-trigger", ["coapplied-popover"]);
});

test("CM37 an outside right-click captures every affected branch before dismissing any: when the canvas menu's close listener closes and reopens the other menu, the other menu's newer decision stays open", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  // The other menu first, by its right-click; then the canvas, by its keys, which dismiss nothing.
  await page.getByTestId("other-area").click({ button: "right" });
  await expectState(page, "other-item", ["other-content"]);
  await page.getByTestId("node-a").focus();
  await page.keyboard.press("Shift+F10");
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["canvas-content", "other-content"]);
  await page.evaluate(() => {
    window.contextMenuFixture!.onCanvasClose = () => {
      window.contextMenuFixture!.otherWrite(false);
      window.contextMenuFixture!.otherWrite(true);
    };
  });
  await takeLog(page);
  await rightClick(page, await beside(page));
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).toEqual(["other-content"]);
  expect(await takeLog(page)).toEqual(["canvas:false", "other:false", "other:true"]);
});

test("CM38 a waiting repeat that a newer decision made stale doesn't absorb the next gesture: after net-equal open writes through the model, and through replaced Options, the next contextmenu opens at its own point", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { animate: true });
  await canvasContent(page).evaluate((node) => {
    (node as HTMLElement).style.animationDuration = "600s";
  });

  const area = page.getByTestId("canvas");
  const [a, b, c] = [
    await inside(area, 120, 100),
    await inside(area, 300, 200),
    await inside(area, 480, 300),
  ];

  // A model write supersedes the repeat at B; the command at C in the same turn starts afresh.
  await openCanvas(page, a);
  await rightClick(page, b);
  await expect.poll(() => exiting(page)).toBe(true);
  await takeLog(page);
  await page.evaluate((c) => {
    window.contextMenuFixture!.canvasWrite(true);
    window.contextMenuFixture!.canvasWrite(false);
    document.querySelector('[data-testid="canvas"]')!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: c.x,
        clientY: c.y,
      }),
    );
  }, c);
  await finishExit(page);
  await expectAt(canvasContent(page), c);
  await expect(page.getByTestId("canvas-copy")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect.poll(() => exiting(page)).toBe(true);
  await finishExit(page);
  await expectNoneOpen(page);

  // The same through substituted Options: the factory root's own signal.
  const factoryContent = page.getByTestId("factory-content");
  const factoryArea = page.getByTestId("factory-area");
  const [fa, fb, fc] = [
    await inside(factoryArea, 40, 20),
    await inside(factoryArea, 200, 50),
    await inside(factoryArea, 120, 30),
  ];

  await factoryContent.evaluate((node) => {
    node.setAttribute("data-animate", "");
    (node as HTMLElement).style.animationDuration = "600s";
  });
  await rightClick(page, fa);
  await expectAt(factoryContent, fa);
  await rightClick(page, fb);
  await expect(factoryContent).toHaveAttribute("data-leaving", /.*/);
  await page.evaluate((fc) => {
    window.contextMenuFixture!.factory({ open: true });
    window.contextMenuFixture!.factory({ open: false });
    document.querySelector('[data-testid="factory-area"]')!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: fc.x,
        clientY: fc.y,
      }),
    );
  }, fc);
  await factoryContent.evaluate((node) => {
    for (const animation of node.getAnimations()) {
      animation.finish();
    }
  });
  await expectAt(factoryContent, fc);
  await expect(page.getByTestId("factory-item")).toBeFocused();
});

test("CM39 an outside right-click leaves a request that presents nothing: an open write before the first invocation isn't dismissed, and the first right-click then presents it", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { open: true });
  await takeLog(page);
  await rightClick(page, await beside(page));
  await frames(page);
  expect(await takeLog(page)).toEqual([]);

  const point = await inside(page.getByTestId("canvas"), 280, 160);

  await openCanvas(page, point);
  expect(await takeLog(page)).toEqual([]);
});

test("CM40 with the area and Content in separate boundaries, an outside right-click before Content hydrates keeps the first right-click's request, which presents once Content registers", async ({
  page,
}, info) => {
  await fixture(page, "context-menu-split", info);

  const area = page.getByTestId("split-area");
  const content = page.getByTestId("split-content");

  if (!incremental(info)) {
    // Without incremental hydration both blocks render after their default trigger: an ordinary
    // outside right-click dismissal of the shown menu.
    await expect(area).toHaveCount(1);
    await expect.poll(() => content.evaluate((node) => node.hasAttribute("inert"))).toBe(true);

    const point = await inside(area, 40, 30);

    await rightClick(page, point);
    await expectAt(content, point);
    await rightClick(page, { x: 900, y: 400 });
    await expectNoneOpen(page);

    return;
  }

  await page.getByTestId("split-hydrate-area").click();

  const first = await inside(area, 40, 30);

  await rightClick(page, first);
  await frames(page);
  expect(await page.getByTestId("split-opens").textContent()).toBe("+");
  await rightClick(page, { x: 900, y: 400 });
  await frames(page);
  expect(await page.getByTestId("split-opens").textContent()).toBe("+");
  await page.evaluate(() => window.contextMenuSplit!.hydrateContent());
  await expectAt(content, first);
});

test("CM43 a contextmenu whose metadata names a pointer is the pointer's even while the shortcut is held and no pointerdown came: it moves the menu to the pointer, while a source-less one is still swallowed", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const canvasArea = page.getByTestId("canvas");
  const point = await inside(canvasArea, 420, 300);
  const corner = await page.getByTestId("node-a").evaluate((element) => {
    const box = element.getBoundingClientRect();

    return { x: box.left, y: box.bottom };
  });
  const send = (pointerType: string) =>
    canvasArea.evaluate(
      (node, { point, pointerType }) => {
        const event = new PointerEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: point.x,
          clientY: point.y,
          pointerId: pointerType === "" ? -1 : 1,
          pointerType,
        });

        node.dispatchEvent(event);

        return event.defaultPrevented;
      },
      { point, pointerType },
    );

  await page.getByTestId("node-a").focus();
  await page.keyboard.down("Shift");
  await page.keyboard.down("F10");
  await expectAt(canvasContent(page), corner);
  await page.keyboard.up("Shift");

  // Source-less, as the key's own event: swallowed, the menu stays at Node A's corner.
  expect(await send("")).toBe(true);
  await frames(page);
  await expectAt(canvasContent(page), corner);

  // A pointer's, by its metadata alone: an ordinary invocation at the pointer.
  expect(await send("mouse")).toBe(true);
  await expectAt(canvasContent(page), point);
  await page.keyboard.up("F10");
  await expectSettled(page, "canvas-copy", ["canvas-content"]);
});

test("CM44 a disable inside the same dispatch ends suppression there: a root disabled by a capture listener on the held key's keyup leaves that keyup unprevented", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const factory = page.getByTestId("factory-area");

  await factory.focus();
  await page.keyboard.down("Shift");
  await page.keyboard.down("F10");
  await expect(page.getByTestId("factory-item")).toBeFocused();
  await page.keyboard.up("Shift");
  await page.evaluate(() => {
    const store = window as unknown as { factoryKeyup?: boolean };

    store.factoryKeyup = undefined;
    window.addEventListener(
      "keyup",
      () => {
        window.contextMenuFixture!.factory({ disabled: true });
      },
      { capture: true, once: true },
    );
    window.addEventListener(
      "keyup",
      (event) => {
        store.factoryKeyup = event.defaultPrevented;
      },
      { once: true },
    );
  });
  await page.keyboard.up("F10");

  const prevented = await page.evaluate(
    () => (window as unknown as { factoryKeyup?: boolean }).factoryKeyup,
  );

  expect(prevented).toBe(false);
});

test("CM45 a claimed keyboard contextmenu retires a waiting repeat without a new invocation: Node B's own held-key event, after the canvas started repeating, keeps the canvas from reopening", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await canvas(page, { animate: true });
  await canvasContent(page).evaluate((node) => {
    (node as HTMLElement).style.animationDuration = "600s";
  });

  const canvasArea = page.getByTestId("canvas");
  const a = await inside(canvasArea, 120, 100);
  const p = await inside(canvasArea, 120, 300);

  await openCanvas(page, a);
  // Node B's shortcut, held: Node B opens (no outside event for the canvas).
  await page.getByTestId("node-b").focus();
  await page.keyboard.down("Shift");
  await page.keyboard.down("F10");
  await expect.poll(async () => (await snapshot(page)).open).toContain("node-b-content");
  await page.keyboard.up("Shift");
  await takeLog(page);

  // A command on the canvas while Node B's key is held starts the canvas repeat.
  await canvasArea.evaluate((node, p) => {
    node.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: p.x,
        clientY: p.y,
      }),
    );
  }, p);
  await expect.poll(() => exiting(page)).toBe(true);

  // Node B's own keyboard contextmenu: claimed by Node B, no new invocation.
  await page.getByTestId("node-b").evaluate((node) => {
    node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await finishExit(page);
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).not.toContain("canvas-content");
  expect(await takeLog(page)).not.toContain("canvas:true");
  await page.keyboard.up("F10");
});

test("CM46 while the shortcut is held, a focused outside control's own contextmenu keeps its default and dismisses the menu as outside", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("node-a").focus();
  await page.keyboard.down("Shift");
  await page.keyboard.down("F10");
  await expectState(page, "canvas-copy", ["canvas-content"]);
  await page.keyboard.up("Shift");
  await takeLog(page);

  const outside = page.getByTestId("outside-input");

  await outside.focus();

  const prevented = await outside.evaluate((node) => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

    node.dispatchEvent(event);

    return event.defaultPrevented;
  });

  expect(prevented).toBe(false);
  await expectNoneOpen(page);
  expect(await takeLog(page)).toEqual(["canvas:false"]);
  await page.keyboard.up("F10");
});

test.describe("touch, round 3", () => {
  test.use({ hasTouch: true });

  test("CM41 a press's focus ends with the press: after a cancelled touch, and after a released mouse press, a command at the same point reads focus as it is; a secondary press's release keeps it for its contextmenu; a source-less contextmenu matches no press", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const outside = page.getByTestId("outside-input");
    const nodeA = page.getByTestId("node-a");
    const at = await inside(nodeA, 10, 8);
    const command = (shape: "mouse" | "none") =>
      page.getByTestId("canvas").evaluate(
        (node, { at, shape }) => {
          const init = { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y };

          if (shape === "none") {
            node.dispatchEvent(
              new PointerEvent("contextmenu", { ...init, pointerId: -1, pointerType: "" }),
            );

            return;
          }

          node.dispatchEvent(new MouseEvent("contextmenu", init));
        },
        { at, shape },
      );
    const pressAt = (types: string[], button: number) =>
      page.getByTestId("canvas").evaluate(
        (node, { at, types, button }) => {
          for (const type of types) {
            node.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                isPrimary: true,
                pointerId: 1,
                pointerType: "mouse",
                button,
                clientX: at.x,
                clientY: at.y,
              }),
            );
          }
        },
        { at, types, button },
      );
    const closeAndCheck = async (focus: string) => {
      await page.keyboard.press("Escape");
      await expectSettled(page, focus, []);
    };

    // A touch cancelled before its hold opens.
    await outside.focus();
    await touch.down(at);
    await page.waitForTimeout(100);
    await touch.cancel(at);
    await nodeA.focus();
    await command("mouse");
    await expectAt(canvasContent(page), at);
    await closeAndCheck("node-a");

    // A mouse press released without a click.
    await outside.focus();
    await pressAt(["pointerdown", "pointerup"], 0);
    await nodeA.focus();
    await command("mouse");
    await expectAt(canvasContent(page), at);
    await closeAndCheck("node-a");

    // A source-less contextmenu at a live press's point: not that press's.
    await outside.focus();
    await pressAt(["pointerdown"], 0);
    await nodeA.focus();
    await command("none");
    await expectAt(canvasContent(page), at);
    await closeAndCheck("node-a");

    // A secondary press whose contextmenu follows its release in the same task keeps its focus.
    await outside.focus();
    await page.getByTestId("canvas").evaluate((node, at) => {
      const init = {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 2,
        clientX: at.x,
        clientY: at.y,
      };

      node.dispatchEvent(new PointerEvent("pointerdown", init));
      (document.querySelector('[data-testid="node-a"]') as HTMLElement).focus();
      node.dispatchEvent(new PointerEvent("pointerup", init));
      node.dispatchEvent(new PointerEvent("contextmenu", init));
    }, at);
    await expectAt(canvasContent(page), at);
    await closeAndCheck("outside-input");
  });

  test("CM42 a hold opened by its native contextmenu at a moved point returns focus where the press began, as one opened by its timer does", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);
    const blank = await inside(page.getByTestId("canvas"), 300, 300);
    const moved = { x: blank.x + 5, y: blank.y };

    for (const first of ["native", "timer"] as const) {
      await page.getByTestId("outside-input").focus();
      await touch.down(blank);
      await touch.move(moved);
      await page.getByTestId("node-a").focus();

      if (first === "native") {
        await touchContextMenu(page, moved, true);
        await expectAt(canvasContent(page), moved);
      } else {
        await expectAt(canvasContent(page), blank);
      }

      await touch.up(moved);
      await expect(page.getByTestId("canvas-copy")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect.poll(() => snapshot(page), first).toEqual({ focus: "outside-input", open: [] });
    }
  });

  test("CM47 a disable inside the release's compatibility mousedown ends the hold's suppression there: that mousedown isn't prevented and its click reaches the area (dispatched touch)", async ({
    page,
    browserName,
  }, info) => {
    await fixture(page, "context-menu", info);

    const touch = await touchscreen(page, browserName);

    if (touch.trusted) {
      // Chromium's CDP hold sends no compatibility mousedown or click (CM21).
      return;
    }

    const factory = await inside(page.getByTestId("factory-area"), 40, 20);

    await traceMousedowns(page);
    await takeClicks(page);
    await touch.down(factory);
    await expectAt(page.getByTestId("factory-content"), factory);
    await page.evaluate(() => {
      window.addEventListener(
        "mousedown",
        () => {
          window.contextMenuFixture!.factory({ disabled: true });
        },
        { capture: true, once: true },
      );
    });
    await touch.up(factory);
    expect(await takeMousedowns(page)).toEqual([false]);
    expect(await takeClicks(page)).toEqual(["factory"]);

    // Disabled at the click instead: the mousedown was still the hold's, the click isn't.
    await page.evaluate(() => window.contextMenuFixture!.factory({ disabled: false }));
    await frames(page);
    await touch.down(factory);
    await expectAt(page.getByTestId("factory-content"), factory);
    await page.evaluate(() => {
      window.addEventListener(
        "click",
        () => {
          window.contextMenuFixture!.factory({ disabled: true });
        },
        { capture: true, once: true },
      );
    });
    await touch.up(factory);
    expect(await takeMousedowns(page)).toEqual([true]);
    expect(await takeClicks(page)).toEqual(["factory"]);
  });
});

test('CM48 a Popover in the Content of a menu on its own area nests under that menu: with the dismissible="false" Popover open a right-click outside closes nothing, and the menu\'s script close closes the Popover too', async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const outer = page.getByTestId("nest-outer");

  await outer.scrollIntoViewIfNeeded();
  await rightClick(page, await inside(outer, 10, 8));
  await expectState(page, "nest-outer-item", ["nest-outer-content"]);
  await nest(page, { guard: true });
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["nest-guard-content", "nest-outer-content"]);
  await takeLog(page);

  // The protected Popover is in the menu's branch: it vetoes the whole outside dismissal.
  await rightClick(page, await besideOf(outer));
  await frames(page);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open.sort()).toEqual(["nest-guard-content", "nest-outer-content"]);
  expect(await takeLog(page)).toEqual([]);

  // A script close suppresses the branch's descendants.
  await nest(page, { outer: false });
  await expectNoneOpen(page);
});

test("CM49 a menu on its own area nested in another menu's own area, outside its Content, is independent of it: it opens with the outer menu closed, and from the outer menu open its right-click opens it and closes the outer menu", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const outer = page.getByTestId("nest-outer");
  const inner = page.getByTestId("nest-inner");

  await outer.scrollIntoViewIfNeeded();

  const inInner = await inside(inner, 120, 20);

  await rightClick(page, inInner);
  await expectAt(page.getByTestId("nest-inner-content"), inInner);
  await expectState(page, "nest-inner-item", ["nest-inner-content"]);
  expect(await takeLog(page)).toEqual(["nest-inner:true"]);
  await page.keyboard.press("Escape");
  await expectNoneOpen(page);
  await takeLog(page);

  // With the areas at the top of the viewport, the outer menu's focus scrolls nothing.
  await outer.evaluate((node) => node.scrollIntoView({ block: "start" }));

  // At the outer area's bottom edge, so its Content opens below it, clear of the inner area.
  const height = (await outer.boundingBox())!.height;

  await rightClick(page, await inside(outer, 10, height - 3));
  await expectState(page, "nest-outer-item", ["nest-outer-content"]);
  await takeLog(page);

  const again = await inside(inner, 120, 20);

  await rightClick(page, again);
  await expectAt(page.getByTestId("nest-inner-content"), again);
  await expectState(page, "nest-inner-item", ["nest-inner-content"]);
  expect(await takeLog(page)).toEqual(["nest-inner:true", "nest-outer:false"]);
});

test("CM50 an older claimed gesture leaves a newer repeat alone: when the canvas menu's outside close makes the other area repeat at a new point, Node B's right-click doesn't retire it and the other menu reopens there", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  // Registered in this order: the canvas, Node B inside it, then the other area.
  await page.getByTestId("other-area").click({ button: "right" });
  await expectState(page, "other-item", ["other-content"]);
  await page.getByTestId("node-a").focus();
  await page.keyboard.press("Shift+F10");
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["canvas-content", "other-content"]);

  const point = await inside(page.getByTestId("other-area"), 60, 10);

  await page.evaluate((point) => {
    window.contextMenuFixture!.onCanvasClose = () => {
      document.querySelector('[data-testid="other-area"]')!.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: point.x,
          clientY: point.y,
        }),
      );
    };
  }, point);
  await takeLog(page);

  // Node B's right-click is outside the canvas menu and the other menu, which it captures first.
  await rightClick(page, await inside(page.getByTestId("node-b"), 40, 30));
  await expectAt(page.getByTestId("other-content"), point);
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["node-b-content", "other-content"]);
  expect(await takeLog(page)).toEqual(["node-b:true", "canvas:false", "other:false", "other:true"]);
});

test("CM51 a secondary press chorded onto a held primary press reads focus when it begins: Escape returns to Node B, which the primary press focused, not to the field focused before it", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("outside-input").focus();

  const point = await inside(page.getByTestId("node-b"), 40, 30);

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect(page.getByTestId("node-b")).toBeFocused();
  await page.mouse.down({ button: "right" });
  await expectAt(page.getByTestId("node-b-content"), point);
  await expectState(page, "node-b-rename", ["node-b-content"]);
  await page.mouse.up({ button: "right" });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expectSettled(page, "node-b", []);
});

test("CM52 a root disabled at the event consumes no Escape: in one task, the factory area's command, the root disabled through its Options, then Escape; and the same while a repeat waits", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const area = page.getByTestId("factory-area");

  await area.scrollIntoViewIfNeeded();

  const point = await inside(area, 40, 20);
  const command = () =>
    page.evaluate((point) => {
      const node = document.querySelector('[data-testid="factory-area"]')!;

      node.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: point.x,
          clientY: point.y,
        }),
      );
      window.contextMenuFixture!.factory({ disabled: true });

      const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });

      node.dispatchEvent(escape);

      return escape.defaultPrevented;
    }, point);

  // Before Content participates.
  expect(await command()).toBe(false);
  await expectNoneOpen(page);
  await page.evaluate(() => window.contextMenuFixture!.factory({ disabled: false }));
  await frames(page);

  // While a repeat waits: with the menu open, the command starts one.
  await rightClick(page, point);
  await expectState(page, "factory-item", ["factory-content"]);
  expect(await command()).toBe(false);
  await expectNoneOpen(page);
});

test("CM53 opening from a non-focusable area leaves the page where it is: with a control near the top focused, a right-click on the other area far down the page doesn't scroll to that control, and the menu opens at the pointer", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("outside-input").focus();

  const area = page.getByTestId("other-area");

  // WebKit reveals a focused field asynchronously, which can scroll back to it after the area was
  // scrolled into view: scroll until the position holds.
  await expect
    .poll(async () => {
      await area.evaluate((node) => node.scrollIntoView({ block: "start" }));

      const before = await page.evaluate(() => window.scrollY);

      await page.waitForTimeout(250);

      return before > 0 && before === (await page.evaluate(() => window.scrollY));
    })
    .toBe(true);

  const scrolled = await page.evaluate(() => window.scrollY);
  const point = await inside(area, 40, 20);

  await rightClick(page, point);
  await expectAt(page.getByTestId("other-content"), point);
  await expectState(page, "other-item", ["other-content"]);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("CM54 a gesture leaves a repeat made or revised before its claim alone: Node A's own contextmenu listener makes the open other menu repeat at a new point, and the other area's own capture listener moves the canvas's waiting repeat to a new point; neither claim retires the newer one", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("other-area").click({ button: "right" });
  await expectState(page, "other-item", ["other-content"]);

  const point = await inside(page.getByTestId("other-area"), 60, 10);

  // A target-phase listener, before the canvas area's own: it runs before the claim.
  await page.getByTestId("node-a").evaluate((node, point) => {
    node.addEventListener(
      "contextmenu",
      () => {
        document.querySelector('[data-testid="other-area"]')!.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: point.x,
            clientY: point.y,
          }),
        );
      },
      { once: true },
    );
  }, point);
  await takeLog(page);
  await rightClick(page, await inside(page.getByTestId("node-a"), 8, 8));
  await expectAt(page.getByTestId("other-content"), point);
  await expect
    .poll(async () => (await snapshot(page)).open.sort())
    .toEqual(["canvas-content", "other-content"]);
  expect(await takeLog(page)).toEqual(["other:false", "canvas:true", "other:true"]);

  // A repeat already waiting when the right-click begins, revised from that event's own target
  // capture listener before the other area's claim: the claim retires only the revision it found.
  await page.evaluate(() => {
    window.contextMenuFixture!.otherWrite(false);
    window.contextMenuFixture!.canvasWrite(false);
  });
  await expectNoneOpen(page);
  await canvas(page, { animate: true });
  await canvasContent(page).evaluate((node) => {
    (node as HTMLElement).style.animationDuration = "600s";
  });

  const canvasArea = page.getByTestId("canvas");
  const a = await inside(canvasArea, 120, 100);
  const b = await inside(canvasArea, 120, 300);
  const c = await inside(canvasArea, 400, 200);

  await openCanvas(page, a);
  await rightClick(page, b);
  await expect.poll(() => exiting(page)).toBe(true);
  await page.getByTestId("other-area").evaluate((node, c) => {
    node.addEventListener(
      "contextmenu",
      () => {
        document.querySelector('[data-testid="canvas"]')!.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: c.x,
            clientY: c.y,
          }),
        );
      },
      { capture: true, once: true },
    );
  }, c);
  await takeLog(page);
  // A command, with no pointerdown that would retire the repeat first.
  await page.getByTestId("other-area").evaluate((node) => {
    node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => (await snapshot(page)).open).toContain("other-content");
  await finishExit(page);
  await expectAt(canvasContent(page), c);
  expect(await takeLog(page)).toEqual(["other:true", "canvas:true"]);
});

test("CM55 a secondary press chorded onto a held primary press with Ctrl held reads focus when it begins: Escape returns to Node B, not to the field focused before the primary press", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);
  await page.getByTestId("outside-input").focus();

  const point = await inside(page.getByTestId("node-b"), 40, 30);

  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Control");
  await page.mouse.down();
  await expect(page.getByTestId("node-b")).toBeFocused();
  await page.mouse.down({ button: "right" });
  await expectAt(page.getByTestId("node-b-content"), point);
  await expectState(page, "node-b-rename", ["node-b-content"]);
  await page.mouse.up({ button: "right" });
  await page.mouse.up();
  await page.keyboard.up("Control");
  await page.keyboard.press("Escape");
  await expectSettled(page, "node-b", []);
});

test("CM56 a long-press release's click reaches nothing whatever pointer data it carries: as a MouseEvent and as a mouse PointerEvent, on the pressed button and on a menu item, it is cancelled; a script's plain Event click and a keyboard activation's click after the release, and a later mouse click, run", async ({
  page,
}, info) => {
  await fixture(page, "context-menu", info);

  const nodeA = await inside(page.getByTestId("node-a"), 8, 8);

  for (const shape of ["mouse", "pointer-mouse"] as const) {
    for (const target of ["node-a", "canvas-copy"]) {
      const touch = await touchscreen(page, "dispatched", { shape, target });

      await takeClicks(page);
      await touch.down(nodeA);
      await expectState(page, "canvas-copy", ["canvas-content"]);
      await touch.up(nodeA);
      await frames(page);
      // Neither the pressed button's nor the area's listener ran, and Copy didn't activate.
      expect(await takeClicks(page), `${shape} on ${target}`).toEqual([]);
      expect(await page.evaluate(() => window.contextMenuFixture!.selectFocus.splice(0))).toEqual(
        [],
      );
      await expectState(page, "canvas-copy", ["canvas-content"]);
      await page.keyboard.press("Escape");
      await expectNoneOpen(page);
    }
  }

  // A release that sent no click: a script's plain Event click and a keyboard activation's click
  // (detail 0) on Copy still run.
  const silent = await touchscreen(page, "dispatched", { shape: "none" });

  await silent.down(nodeA);
  await expectState(page, "canvas-copy", ["canvas-content"]);
  await silent.up(nodeA);
  // A script's plain Event click isn't a pointer's: it reaches Node A's and the area's listeners.
  await takeClicks(page);
  await page.getByTestId("node-a").evaluate((node) => {
    node.dispatchEvent(new Event("click", { bubbles: true, cancelable: true }));
  });
  expect(await takeClicks(page)).toEqual(["node-a", "canvas"]);
  await page.getByTestId("canvas-copy").evaluate((node) => {
    node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await expectNoneOpen(page);
  expect(await page.evaluate(() => window.contextMenuFixture!.selectFocus.splice(0))).toHaveLength(
    1,
  );

  // A later mouse click comes after its own pointerdown, which ends the hold: it runs.
  await takeClicks(page);
  await page.getByTestId("node-a").click();
  await expect.poll(() => takeClicks(page)).toEqual(["node-a", "canvas"]);
});
