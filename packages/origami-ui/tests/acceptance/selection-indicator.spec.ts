import { test, expect } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { fixture } from "./observation.js";

// Selection indicator (sections 13, 14 and 16, SI). SI1 is the package, type and documentation
// gates. Every mark fills its measured box exactly (`.si-mark`), so a case compares the mark's
// rect with its item's, after the mark's own transitions finished.

test.use({ viewport: { width: 1000, height: 800 } });

const tolerance = 0.5;

/** The three single-selection groups the layout, `dir` and orientation controls restyle together. */
const groups = [
  { mark: "tabs-mark", item: "tab", frame: "tabs-frame" },
  { mark: "single-mark", item: "single", frame: "single-frame" },
  { mark: "radio-mark", item: "radio", frame: "radio-frame" },
] as const;

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

/** Waits `count` animation frames. */
async function frames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;

        function tick(): void {
          left -= 1;

          if (left === 0) {
            resolve();

            return;
          }

          requestAnimationFrame(tick);
        }

        requestAnimationFrame(tick);
      }),
    count,
  );
}

/**
 * The largest edge difference, in viewport px, between the mark and the item: after the mark's
 * running transitions finished when `settle`, else as they are now. Infinity while the mark is
 * hidden.
 */
async function misalignment(
  page: Page,
  mark: string,
  item: string,
  { settle = true, perValue = false }: { settle?: boolean; perValue?: boolean } = {},
): Promise<number> {
  return page.evaluate(
    async ({ mark, item, settle, perValue }) => {
      const markElement = document.querySelector<HTMLElement>(`[data-testid="${mark}"]`);
      const itemElement = document.querySelector<HTMLElement>(`[data-testid="${item}"]`);

      // Mid-render, a keyed item can be briefly absent: not aligned yet.
      if (markElement === null || itemElement === null) {
        return Number.POSITIVE_INFINITY;
      }

      if (settle) {
        await Promise.all(markElement.getAnimations().map((animation) => animation.finished));
      }

      if (markElement.hidden) {
        return Number.POSITIVE_INFINITY;
      }

      const a = markElement.getBoundingClientRect();
      const b = itemElement.getBoundingClientRect();

      // Per value: each of left, top, width and height on its own, as the contract states its
      // precision; by edge, right and bottom add the width's and height's error to the offset's.
      if (perValue) {
        return Math.max(
          Math.abs(a.left - b.left),
          Math.abs(a.top - b.top),
          Math.abs(a.width - b.width),
          Math.abs(a.height - b.height),
        );
      }

      return Math.max(
        Math.abs(a.left - b.left),
        Math.abs(a.top - b.top),
        Math.abs(a.right - b.right),
        Math.abs(a.bottom - b.bottom),
      );
    },
    { mark, item, settle, perValue },
  );
}

/** The mark settles on the item within the tolerance. */
async function expectAligned(
  page: Page,
  mark: string,
  item: string,
  { perValue = false, within = tolerance }: { perValue?: boolean; within?: number } = {},
): Promise<void> {
  await expect
    .poll(() => misalignment(page, mark, item, { perValue }), { message: `${mark} on ${item}` })
    .toBeLessThanOrEqual(within);
}

/** Viewport px per axis: a local tolerance times the axis's scale, plus the rects' snapping. */
interface AxisTolerance {
  x: number;
  y: number;
}

/** The tolerance for a parent under `scale(1.5, 0.75)`: 0.5 local px on each axis. */
const scaledTolerance: AxisTolerance = {
  x: tolerance * 1.5 + 1 / 16,
  y: tolerance * 0.75 + 1 / 16,
};

/**
 * Each value's difference between the mark and the item, in viewport px, per axis: `x` the left's
 * and the width's, `y` the top's and the height's. Infinity while the mark is hidden.
 */
async function axisMisalignment(page: Page, mark: string, item: string): Promise<AxisTolerance> {
  return page.evaluate(
    async ({ mark, item }) => {
      const markElement = document.querySelector<HTMLElement>(`[data-testid="${mark}"]`)!;
      const itemElement = document.querySelector<HTMLElement>(`[data-testid="${item}"]`)!;

      await Promise.all(markElement.getAnimations().map((animation) => animation.finished));

      if (markElement.hidden) {
        return { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY };
      }

      const a = markElement.getBoundingClientRect();
      const b = itemElement.getBoundingClientRect();

      return {
        x: Math.max(Math.abs(a.left - b.left), Math.abs(a.width - b.width)),
        y: Math.max(Math.abs(a.top - b.top), Math.abs(a.height - b.height)),
      };
    },
    { mark, item },
  );
}

/** Every single-selection mark settles on its `key` item within `within` on each axis. */
async function expectAllAlignedPerAxis(
  page: Page,
  key: string,
  within: AxisTolerance,
): Promise<void> {
  for (const group of groups) {
    await expect
      .poll(
        async () => {
          const error = await axisMisalignment(page, group.mark, `${group.item}-${key}`);

          if (error.x <= within.x && error.y <= within.y) {
            return "aligned";
          }

          return JSON.stringify(error);
        },
        { message: `${group.mark} on ${group.item}-${key}, per axis` },
      )
      .toBe("aligned");
  }
}

/** Scrolls each single-selection frame to its `key` item, within the frame only. */
async function scrollToItem(page: Page, key: string): Promise<void> {
  for (const group of groups) {
    await out(page, `${group.item}-${key}`).evaluate((item) => {
      const frame = item.parentElement!;
      const itemRect = item.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();

      frame.scrollBy(
        ((itemRect.left - frameRect.left) * frame.offsetWidth) / frameRect.width,
        ((itemRect.top - frameRect.top) * frame.offsetHeight) / frameRect.height,
      );
    });
  }
}

async function expectHidden(page: Page, mark: string): Promise<void> {
  await expect(out(page, mark)).toHaveAttribute("hidden", "");
  await expect(out(page, mark)).toBeHidden();
}

async function expectAllAligned(
  page: Page,
  key: string,
  { perValue = false, within = tolerance }: { perValue?: boolean; within?: number } = {},
): Promise<void> {
  for (const group of groups) {
    await expectAligned(page, group.mark, `${group.item}-${key}`, { perValue, within });
  }
}

async function expectAllHidden(page: Page): Promise<void> {
  for (const group of groups) {
    await expectHidden(page, group.mark);
  }
}

/** Scrolls a frame to 60 % of its inline scroll range, toward the end in either direction. */
async function scrollFrame(page: Page, frame: string): Promise<number> {
  return out(page, frame).evaluate((element) => {
    const range = element.scrollWidth - element.clientWidth;
    let direction = 1;

    if (getComputedStyle(element).direction === "rtl") {
      direction = -1;
    }

    element.scrollLeft = direction * range * 0.6;

    return element.scrollLeft;
  });
}

async function scrollOffset(page: Page, frame: string): Promise<number> {
  return out(page, frame).evaluate((element) => element.scrollLeft);
}

/** A frame's scrollbar gutters, in layout px: the vertical bar's width, the horizontal bar's height. */
async function gutters(page: Page, frame: string): Promise<{ inline: number; block: number }> {
  return out(page, frame).evaluate((element: HTMLElement) => {
    const style = getComputedStyle(element);
    const inline =
      element.offsetWidth -
      element.clientWidth -
      Number.parseFloat(style.borderLeftWidth) -
      Number.parseFloat(style.borderRightWidth);
    const block =
      element.offsetHeight -
      element.clientHeight -
      Number.parseFloat(style.borderTopWidth) -
      Number.parseFloat(style.borderBottomWidth);

    return { inline: Math.round(inline), block: Math.round(block) };
  });
}

interface LiveResult {
  mark: string;
  moved: number;
  misalignment: number;
  orientation: string | null;
  /** The item's and the frame's rect sizes before and after, which must not change. */
  sizes: string[];
}

/**
 * Makes a live change through the fixture's synchronous render and reads every pair in the same
 * task, before any frame: what the render's own measurement wrote. `moved` is how far the item's
 * rect moved in viewport px.
 */
async function liveChange(
  page: Page,
  change: string,
  pairs: (readonly [string, string, string])[],
): Promise<LiveResult[]> {
  return page.evaluate(
    ({ change, pairs }) => {
      const element = (testId: string) =>
        document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
      const size = (testId: string) => {
        const rect = element(testId).getBoundingClientRect();

        return `${testId} ${rect.width.toFixed(3)}x${rect.height.toFixed(3)}`;
      };
      const before = pairs.map(([, item]) => element(item).getBoundingClientRect());
      const sizesBefore = pairs.map(([, item, frame]) => [size(item), size(frame)]);

      (window as unknown as { siLive: (change: string) => void }).siLive(change);

      return pairs.map(([mark, item], index) => {
        const a = element(mark).getBoundingClientRect();
        const b = element(item).getBoundingClientRect();
        let misalignment = Math.max(
          Math.abs(a.left - b.left),
          Math.abs(a.top - b.top),
          Math.abs(a.right - b.right),
          Math.abs(a.bottom - b.bottom),
        );

        if (element(mark).hidden) {
          misalignment = Number.POSITIVE_INFINITY;
        }

        return {
          mark,
          moved: Math.abs(b.left - before[index]!.left) + Math.abs(b.top - before[index]!.top),
          misalignment,
          orientation: element(mark).getAttribute("data-orientation"),
          sizes: [...sizesBefore[index]!, size(item), size(pairs[index]![2])],
        };
      });
    },
    { change, pairs },
  );
}

function expectLive(results: LiveResult[], orientation?: string): void {
  for (const result of results) {
    expect(result.moved, `${result.mark}'s item moved`).toBeGreaterThan(1);
    expect(result.sizes.slice(2), `${result.mark}'s item and frame sizes`).toEqual(
      result.sizes.slice(0, 2),
    );
    expect(result.misalignment, `${result.mark} in the same render`).toBeLessThanOrEqual(tolerance);

    if (orientation !== undefined) {
      expect(result.orientation, `${result.mark}'s data-orientation`).toBe(orientation);
    }
  }
}

interface NotifiedResult {
  misalignment: number;
  movedX: number;
  movedY: number;
  /** The item's height before the change, to tell a new row from a shift on the same one. */
  height: number;
  renders: number;
  sizes: string;
}

/**
 * Applies `change` to `target` outside Angular, in an animation frame, and reads the mark in the
 * frame right after the resize notification: a ResizeObserver on `target` created after the Indicator's runs after it in
 * the same delivery and requests that read, which runs after the frame the Indicator requested.
 * Also returns how far the item moved, how many Angular renders ran in between, and the sizes of
 * every element in `fixed` before and after (which must not change).
 */
async function readAfterNotification(
  page: Page,
  { mark, item, target, change, fixed = [] }: NotifiedInput,
): Promise<NotifiedResult> {
  return page.evaluate(
    ({ mark, item, target, change, fixed }) =>
      new Promise<NotifiedResult>((resolve) => {
        const element = (testId: string) =>
          document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
        const renders = (window as unknown as { siRenders: () => number }).siRenders;
        const sizes = () =>
          fixed
            .map((testId) => {
              const rect = element(testId).getBoundingClientRect();

              return `${testId}:${rect.width.toFixed(3)}x${rect.height.toFixed(3)}`;
            })
            .join(" ");
        const before = element(item).getBoundingClientRect();
        const sizesBefore = sizes();
        let rendersBefore = 0;
        let initial = true;
        const observer = new ResizeObserver(() => {
          if (initial) {
            initial = false;
            // A write inside an observer callback would raise the loop error itself: change
            // the target in the next frame instead, before that frame's resize step.
            requestAnimationFrame(() => {
              rendersBefore = renders();

              const changed = element(target);

              if (change.text !== undefined) {
                changed.textContent = change.text;
              }

              if (change.style !== undefined) {
                changed.style.setProperty(change.style[0], change.style[1]);
              }
            });

            return;
          }

          observer.disconnect();
          requestAnimationFrame(() => {
            const a = element(mark).getBoundingClientRect();
            const b = element(item).getBoundingClientRect();
            let misalignment = Math.max(
              Math.abs(a.left - b.left),
              Math.abs(a.top - b.top),
              Math.abs(a.right - b.right),
              Math.abs(a.bottom - b.bottom),
            );

            if (element(mark).hidden) {
              misalignment = Number.POSITIVE_INFINITY;
            }

            const sizesAfter = sizes();

            resolve({
              misalignment,
              movedX: b.left - before.left,
              movedY: b.top - before.top,
              height: before.height,
              renders: renders() - rendersBefore,
              sizes: `${sizesBefore} → ${sizesAfter}`,
            });
          });
        });

        observer.observe(element(target), { box: "border-box" });
      }),
    { mark, item, target, change, fixed },
  );
}

interface NotifiedInput {
  mark: string;
  item: string;
  target: string;
  /** New text for the target, a style property to set on it, or both. */
  change: { text?: string; style?: [string, string] };
  fixed?: string[];
}

/** Records every `transitionrun` on the marks, by mark and property, until taken. */
async function recordTransitions(page: Page, marks: string[]): Promise<void> {
  await page.evaluate((marks) => {
    const runs: string[] = [];

    for (const mark of marks) {
      document
        .querySelector(`[data-testid="${mark}"]`)!
        .addEventListener("transitionrun", (event) => {
          runs.push(`${mark}:${(event as TransitionEvent).propertyName}`);
        });
    }

    (window as unknown as { siRuns: string[] }).siRuns = runs;
  }, marks);
}

/** The transitions recorded since the last take, after two more frames for late events. */
async function takeTransitions(page: Page): Promise<string[]> {
  await frames(page, 2);

  return page.evaluate(() => {
    const runs = (window as unknown as { siRuns: string[] }).siRuns;

    return runs.splice(0, runs.length).sort();
  });
}

interface ServerMark {
  hidden: string | null;
  "aria-hidden": string | null;
  style: string | null;
  "data-orientation": string | null;
}

const serverMarks = [
  "tabs-mark",
  "single-mark",
  "radio-mark",
  "multiple-mark",
  "resize-mark",
  "media-mark",
  "feedback-mark",
  "toolbar-single-mark",
  "toolbar-multiple-mark",
  "toolbar-radio-mark",
  "outer-tabs-mark",
  "inner-tabs-mark",
  "mixed-toggle-mark",
  "mixed-radio-mark",
  "composed-radio-mark",
  "composed-toggle-mark",
  "teardown-mark",
];

async function markAttributes(page: Page, testIds: string[]): Promise<Record<string, ServerMark>> {
  return page.evaluate((testIds) => {
    const result: Record<string, ServerMark> = {};

    for (const testId of testIds) {
      const element = document.querySelector(`[data-testid="${testId}"]`);

      if (element === null) {
        throw new Error(`Missing ${testId}`);
      }

      result[testId] = {
        hidden: element.getAttribute("hidden"),
        "aria-hidden": element.getAttribute("aria-hidden"),
        style: element.getAttribute("style"),
        "data-orientation": element.getAttribute("data-orientation"),
      };
    }

    return result;
  }, testIds);
}

test("SI2 server HTML hides every Indicator with no variables or inline style, and eager and incremental hydration keep the nodes and show each one on its selected item", async ({
  page,
}, info) => {
  let server: Record<string, ServerMark> = {};

  await fixture(page, "selection-indicator", info, async () => {
    server = await markAttributes(page, serverMarks);
  });

  // `fixture` already proved every saved node, the marks included, was kept with no transient
  // removal.
  const radioMarks = new Set([
    "radio-mark",
    "media-mark",
    "toolbar-radio-mark",
    "mixed-radio-mark",
    "composed-radio-mark",
  ]);

  for (const testId of serverMarks) {
    const isRadio = radioMarks.has(testId);
    let orientation: string | null = "horizontal";

    if (isRadio) {
      orientation = null;
    }

    expect(server[testId], testId).toEqual({
      hidden: "",
      "aria-hidden": "true",
      style: null,
      "data-orientation": orientation,
    });
  }

  await expectAllAligned(page, "b");
  await expectAligned(page, "resize-mark", "resize-b");
  await expectAligned(page, "media-mark", "media-b");
  await expectAligned(page, "toolbar-single-mark", "toolbar-single-b");
  await expectAligned(page, "toolbar-multiple-mark", "toolbar-multiple-c");
  await expectAligned(page, "toolbar-radio-mark", "toolbar-radio-b");
  await expectAligned(page, "outer-tabs-mark", "outer-tab-nested");
  await expectAligned(page, "inner-tabs-mark", "inner-tab-three");
  await expectAligned(page, "teardown-mark", "teardown-b");
  // Nothing pressed, and a selected item without a box.
  await expectHidden(page, "multiple-mark");
  await expectHidden(page, "feedback-mark");

  for (const testId of serverMarks) {
    await expect(out(page, testId), testId).toHaveAttribute("aria-hidden", "true");
  }

  await expect(out(page, "tabs-mark")).toHaveCSS("pointer-events", "none");
});

test("SI2 an Indicator and the selected item in different deferred blocks: hidden until both are registered, then on the item, in either order", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const saved = ["split-tabs-mark", "split-radio-mark", "split-tab-b", "split-radio-b"];
  let server: Record<string, ServerMark> = {};

  await fixture(page, "selection-indicator-split", info, async () => {
    if (!incremental) {
      // Without incremental hydration the server renders the blocks' placeholders.
      await expect(out(page, "split-tabs-mark")).toHaveCount(0);

      return;
    }

    server = await markAttributes(page, ["split-tabs-mark", "split-radio-mark"]);
    await page.evaluate((saved) => {
      const nodes: Record<string, Element> = {};
      const removed: string[] = [];

      for (const testId of saved) {
        nodes[testId] = document.querySelector(`[data-testid="${testId}"]`)!;
      }

      // Every removal anywhere in the document that is or contains a saved node, from before the
      // attach through both wakes: a frame or an ancestor taken out and put back counts too.
      const contained = (node: Node) => {
        const hits: string[] = [];

        for (const [testId, saved] of Object.entries(nodes)) {
          if (node === saved || node.contains(saved)) {
            hits.push(testId);
          }
        }

        return hits;
      };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.removedNodes) {
            removed.push(...contained(node));
          }
        }
      });

      observer.observe(document, { childList: true, subtree: true });

      (window as unknown as { siSplit: unknown }).siSplit = {
        nodes,
        removed,
        take: () => {
          for (const record of observer.takeRecords()) {
            for (const node of record.removedNodes) {
              removed.push(...contained(node));
            }
          }

          return removed;
        },
      };
    }, saved);
  });

  if (!incremental) {
    // The blocks render on idle; once both have, each mark is on its selected item.
    await expectAligned(page, "split-tabs-mark", "split-tab-b");
    await expectAligned(page, "split-radio-mark", "split-radio-b");

    return;
  }

  expect(server["split-tabs-mark"]).toEqual({
    hidden: "",
    "aria-hidden": "true",
    style: null,
    "data-orientation": "horizontal",
  });
  expect(server["split-radio-mark"]).toEqual({
    hidden: "",
    "aria-hidden": "true",
    style: null,
    "data-orientation": null,
  });

  // The Tabs' Indicator hydrates first, while its selected Trigger's block stays dormant: it has
  // nothing registered to measure.
  await out(page, "wake-tabs-mark").click();
  await expect(out(page, "split-tabs-mark")).toHaveAttribute("data-attached", "");
  await expect(out(page, "split-tab-b")).not.toHaveAttribute("data-attached", /.*/);
  await frames(page, 3);
  await expectHidden(page, "split-tabs-mark");
  await out(page, "wake-tabs-item").click();
  await expect(out(page, "split-tab-b")).toHaveAttribute("data-attached", "");
  await expectAligned(page, "split-tabs-mark", "split-tab-b");

  // The RadioGroup's checked item hydrates first; its Indicator shows once it hydrates.
  await out(page, "wake-radio-item").click();
  await expect(out(page, "split-radio-b")).toHaveAttribute("data-attached", "");
  await expect(out(page, "split-radio-mark")).not.toHaveAttribute("data-attached", /.*/);
  await frames(page, 3);
  await expectHidden(page, "split-radio-mark");
  await out(page, "wake-radio-mark").click();
  await expect(out(page, "split-radio-mark")).toHaveAttribute("data-attached", "");
  await expectAligned(page, "split-radio-mark", "split-radio-b");

  // Hydration kept the server nodes through both wakes, and nothing holding one left the document.
  const kept = await page.evaluate((saved) => {
    const split = (window as unknown as { siSplit: { nodes: Record<string, Element> } }).siSplit;
    const result: Record<string, boolean> = {};

    for (const testId of saved) {
      result[testId] = split.nodes[testId] === document.querySelector(`[data-testid="${testId}"]`);
    }

    return result;
  }, saved);

  expect(kept).toEqual(Object.fromEntries(saved.map((testId) => [testId, true])));
  expect(
    await page.evaluate(() =>
      (window as unknown as { siSplit: { take: () => string[] } }).siSplit.take(),
    ),
  ).toEqual([]);
});

test("SI3 each Indicator is aligned within 0.5 px horizontally and vertically, in LTR and RTL, on a bordered parent, under an unequal scale on the parent and on an ancestor, and in a zero-height frame", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  for (const dir of ["ltr", "rtl"]) {
    if (dir === "rtl") {
      await out(page, "flip-dir").click();
    }

    for (const orientation of ["horizontal", "vertical"]) {
      if (orientation === "vertical") {
        await out(page, "flip-orientation").click();
      }

      for (const layout of ["plain", "scaled-parent", "scaled-ancestor", "zero-height"]) {
        await out(page, `layout-${layout}`).click();
        await expect(out(page, "layout")).toHaveAttribute("data-layout", layout);
        await out(page, "select-c").click();
        await expectAllAligned(page, "c");
        await out(page, "select-a").click();
        await expectAllAligned(page, "a");
      }

      if (orientation === "vertical") {
        await out(page, "flip-orientation").click();
      }
    }

    await out(page, "layout-plain").click();
  }
});

/**
 * Selects c, a and the far h in each scrollbar-gutter layout, in both directions, after checking
 * the engine laid out the gutters: Chromium's test scrollbars are hidden, so only
 * `scrollbar-gutter` reserves one there (on either axis, by writing mode); WebKit draws
 * `::-webkit-scrollbar` on both axes; Firefox lays out none headless, recorded, not faked.
 */
async function checkGutterLayouts(
  page: Page,
  info: TestInfo,
  layouts: readonly string[],
  { perValue = false, within = tolerance }: { perValue?: boolean; within?: number } = {},
): Promise<void> {
  const engine = info.project.use.browserName;

  for (const dir of ["ltr", "rtl"]) {
    if (dir === "rtl") {
      await out(page, "flip-dir").click();
    }

    for (const layout of layouts) {
      await out(page, `layout-${layout}`).click();
      await expect(out(page, "layout")).toHaveAttribute("data-layout", layout);

      for (const group of groups) {
        const measured = await gutters(page, group.frame);

        info.annotations.push({
          type: "scrollbar-gutter",
          description: `${engine} ${layout} ${dir} ${group.frame}: ${measured.inline} × ${measured.block} px`,
        });

        if (engine === "chromium") {
          expect(measured.inline + measured.block, `${group.frame} gutters`).toBeGreaterThan(0);
        }

        if (engine === "webkit") {
          expect(measured.inline, `${group.frame} inline gutter`).toBeGreaterThan(0);
          expect(measured.block, `${group.frame} block gutter`).toBeGreaterThan(0);
        }
      }

      for (const key of ["c", "a", "h"]) {
        await out(page, `select-${key}`).click();
        await expectAllAligned(page, key, { perValue, within });
      }
    }

    await out(page, "layout-plain").click();
  }

  await out(page, "flip-dir").click();
}

test("SI3 each Indicator is aligned within 0.5 px with scrollbar gutters: content-box and border-box, `stable` and `stable both-edges`, `vertical-rl` and `vertical-lr` writing modes, under an ancestor scale, in LTR and RTL", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await checkGutterLayouts(page, info, [
    "gutter",
    "gutter-border-box",
    "gutter-scaled",
    "gutter-both-edges",
    "gutter-vertical-rl",
    "gutter-vertical-lr",
  ]);
});

test.describe("at a device pixel ratio of 1.25", () => {
  test.use({ deviceScaleFactor: 1.25 });

  test("SI3 each value is within 0.5 px of the item with a fractional-width frame and its gutters, and in the other gutter layouts, in LTR and RTL", async ({
    page,
  }, info) => {
    await fixture(page, "selection-indicator", info);
    // Per value: at this ratio the engines snap the item's and the mark's edges to device pixels
    // separately, so an edge adds two snaps; each value keeps the contract's 0.5 px.
    await checkGutterLayouts(
      page,
      info,
      ["gutter-fractional", "gutter", "gutter-both-edges", "gutter-vertical-rl"],
      // The values are within 0.5 px; what the rects show also carries the engine's snapping of
      // both rects to its layout unit, which WebKit leaves at up to 1/32 px here.
      { perValue: true, within: tolerance + 1 / 16 },
    );
  });

  test("SI3 a far item in a long fractional-width, guttered scroller scrolled to 1250 px under an ancestor scale (1.5, 0.75), measured after a distant selection with the observers settled", async ({
    page,
  }, info) => {
    await fixture(page, "selection-indicator", info);
    await out(page, "layout-gutter-scaled-fractional").click();
    await expect(out(page, "layout")).toHaveAttribute("data-layout", "gutter-scaled-fractional");
    await out(page, "select-a").click();
    await expectAllAligned(page, "a");
    await frames(page, 3);

    for (const group of groups) {
      const offset = await out(page, group.frame).evaluate((element) => {
        element.scrollLeft = 1250;

        return element.scrollLeft;
      });

      expect(offset, `${group.frame} scrolled`).toBe(1250);
    }

    await out(page, "select-h").click();
    // Per value and axis, in viewport px: 0.5 local px is 0.75 px across the 1.5 scale and
    // 0.375 px across the 0.75 one, plus the engines' snapping of the two rects compared.
    await expectAllAlignedPerAxis(page, "h", scaledTolerance);
  });
});

test("SI3 a far item in a `sideways-lr` scroller with fractional logical sizes under an ancestor scale (1.5, 0.75): its inline axis is vertical", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "layout-sideways-scaled").click();
  await expect(out(page, "layout")).toHaveAttribute("data-layout", "sideways-scaled");

  await expect(out(page, "tabs-frame")).toHaveCSS("writing-mode", "sideways-lr");

  await out(page, "select-a").click();
  await expectAllAlignedPerAxis(page, "a", scaledTolerance);
  await frames(page, 3);
  await scrollToItem(page, "h");
  await out(page, "select-h").click();
  await expectAllAlignedPerAxis(page, "h", scaledTolerance);
});

test("SI3 a live switch from `horizontal-tb` to `vertical-lr` that keeps the frame's fractional logical sizes, then a far selection, under an ancestor scale (1.5, 0.75)", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "layout-writing-scaled").click();
  await expect(out(page, "layout")).toHaveAttribute("data-layout", "writing-scaled");
  await out(page, "select-a").click();
  await expectAllAlignedPerAxis(page, "a", scaledTolerance);
  await frames(page, 3);
  // The logical sizes stay, so no observer entry follows: the last one is read in the new mode.
  await out(page, "layout-writing-scaled-vertical").click();
  await expect(out(page, "layout")).toHaveAttribute("data-layout", "writing-scaled-vertical");
  await expectAllAlignedPerAxis(page, "a", scaledTolerance);
  await frames(page, 3);
  await scrollToItem(page, "h");
  await out(page, "select-h").click();
  await expectAllAlignedPerAxis(page, "h", scaledTolerance);
});

test("SI3 a frame resized by whole px in the same render as a far selection, under an ancestor scale (1.5, 0.75), is measured at its new size in that render", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "layout-resize-scaled").click();
  await expect(out(page, "layout")).toHaveAttribute("data-layout", "resize-scaled");
  await out(page, "select-a").click();
  await expectAllAlignedPerAxis(page, "a", scaledTolerance);
  await frames(page, 3);

  // Read in the caller's task, before any frame: what that render's own measurement wrote, with
  // the frame's last observer entry still from its old size.
  const errors = await page.evaluate((groups) => {
    const element = (testId: string) =>
      document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;

    (window as unknown as { siResize: (size: string, value: string) => void }).siResize(
      "256px",
      "h",
    );

    return groups.map(({ mark, item }) => {
      const a = element(mark).getBoundingClientRect();
      const b = element(`${item}-h`).getBoundingClientRect();

      return {
        mark,
        hidden: element(mark).hidden,
        x: Math.max(Math.abs(a.left - b.left), Math.abs(a.width - b.width)),
        y: Math.max(Math.abs(a.top - b.top), Math.abs(a.height - b.height)),
      };
    });
  }, groups);

  for (const error of errors) {
    expect(error.hidden, `${error.mark} hidden`).toBe(false);
    expect(error.x, `${error.mark} x in the same render`).toBeLessThanOrEqual(scaledTolerance.x);
    expect(error.y, `${error.mark} y in the same render`).toBeLessThanOrEqual(scaledTolerance.y);
  }

  await expectAllAlignedPerAxis(page, "h", scaledTolerance);
});

test("SI3 a positioned frame fragmented across two CSS columns, whose observed size never matches its offset size: the Indicator reveals and is on the selected item", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  const frame = await out(page, "columns-frame").evaluate((element: HTMLElement) => ({
    fragments: element.getClientRects().length,
    offset: `${element.offsetWidth}x${element.offsetHeight}`,
  }));

  info.annotations.push({
    type: "fragmentation",
    description: `${info.project.use.browserName}: ${frame.fragments} fragments, offset ${frame.offset}`,
  });
  expect(frame.fragments, "the frame's column fragments").toBe(2);
  await expectAligned(page, "columns-mark", "columns-b");
  await out(page, "columns-c").click();
  await expectAligned(page, "columns-mark", "columns-c");
});

test("SI3 the fragmented frame in right-to-left text: a selected tab hidden, then shown again, is revealed on it at once and runs no transition", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "motion").click();
  await expectAligned(page, "columns-mark", "columns-b");
  // Set outside Angular, with nothing resized: the next measurement is the hide.
  await out(page, "columns").evaluate((element) => element.setAttribute("dir", "rtl"));

  const fragments = await out(page, "columns-frame").evaluate((element) =>
    [...element.getClientRects()].map((rect) => rect.left),
  );

  expect(fragments, "two fragments").toHaveLength(2);
  expect(fragments[0]!, "the first fragment on the right").toBeGreaterThan(fragments[1]!);
  await out(page, "columns-b").evaluate((element: HTMLElement) => {
    element.style.display = "none";
  });
  await expectHidden(page, "columns-mark");
  await frames(page, 3);
  await watchReveal(page, "columns-mark", "columns-b");
  await out(page, "columns-b").evaluate((element: HTMLElement) => {
    element.style.removeProperty("display");
  });

  const reveal = await readReveal(page, "columns-mark", "columns-b");

  expect(reveal.atReveal, "at the reveal").not.toBeNull();
  expect(reveal.atReveal!, "at the reveal").toBeLessThanOrEqual(tolerance);
  expect(reveal.runs).toEqual([]);
});

test("SI3 a reveal under a consumer `[hidden] { display: none !important }` rule with scrollbar gutters is on the item the frame after it shows, and with motion on ends on it after the consumer's transition, in LTR and RTL", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "layout-gutter-important").click();
  await expect(out(page, "layout")).toHaveAttribute("data-layout", "gutter-important");

  for (const dir of ["ltr", "rtl"]) {
    if (dir === "rtl") {
      await out(page, "flip-dir").click();
    }

    await out(page, "select-null").click();
    await expectAllHidden(page);
    await frames(page, 3);
    await out(page, "select-c").click();

    for (const group of groups) {
      await expect(out(page, group.mark)).toBeVisible();
    }

    // Measured from `clientLeft`/`clientTop` while hidden, then from the shown Indicator in the
    // follow-up frame, with no render in between.
    await frames(page, 3);

    for (const group of groups) {
      expect(
        await misalignment(page, group.mark, `${group.item}-c`, { settle: false }),
        `${group.mark} ${dir} after the follow-up frame`,
      ).toBeLessThanOrEqual(tolerance);
    }
  }

  // With motion on, a start-side gutter's correction in the follow-up frame runs the consumer's
  // transition; the mark ends on the item once it finished.
  await out(page, "motion").click();

  for (const dir of ["rtl", "ltr"]) {
    if (dir === "ltr") {
      await out(page, "flip-dir").click();
    }

    await out(page, "select-null").click();
    await expectAllHidden(page);
    await frames(page, 3);
    await out(page, "select-c").click();
    await expectAllAligned(page, "c");
  }
});

test("SI3 in overflowing scrolled parents, plain, a scaled fractional-width one and one scaled 1.004, a selection and a reorder made at a nonzero scroll offset are measured there, in LTR and RTL", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  for (const dir of ["ltr", "rtl"]) {
    if (dir === "rtl") {
      await out(page, "flip-dir").click();
    }

    // scroller-1004: a scale of 1.004 renders a 200 px frame 0.8 px wider, which a rendered size
    // alone can't tell from device-pixel snapping; its items are 180 px wide, so h is far away.
    for (const layout of ["scroller", "scaled-scroller", "scroller-1004"]) {
      await out(page, `layout-${layout}`).click();
      await out(page, "select-g").click();
      await expectAllAligned(page, "g");

      const offsets: Record<string, number> = {};

      for (const group of groups) {
        offsets[group.frame] = await scrollFrame(page, group.frame);
        expect(Math.abs(offsets[group.frame]!), `${group.frame} scrolled`).toBeGreaterThan(10);
      }

      // Measured at that offset, not carried along from a measurement at 0.
      await out(page, "select-h").click();
      await expectAllAligned(page, "h");
      await out(page, "reorder").click();
      await expectAllAligned(page, "h");

      for (const group of groups) {
        expect(
          Math.abs(await scrollOffset(page, group.frame)),
          `${group.frame} still scrolled`,
        ).toBeGreaterThan(10);
      }

      await out(page, "reorder").click();
      await out(page, "select-a").click();

      for (const group of groups) {
        await out(page, group.frame).evaluate((element) => {
          element.scrollLeft = 0;
        });
      }
    }

    await out(page, "layout-plain").click();
  }
});

test("SI3 a bound dir flip, a dir written by another render hook, orientation switches and a keyed reorder move each Indicator in that same render, with no box resized", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await expectAllAligned(page, "b");

  const singles: (readonly [string, string, string])[] = groups.map(
    (group) => [group.mark, `${group.item}-b`, group.frame] as const,
  );
  const oriented: (readonly [string, string, string])[] = [
    ["tabs-mark", "tab-b", "tabs-frame"],
    ["single-mark", "single-b", "single-frame"],
  ];
  const toolbar: (readonly [string, string, string])[] = [
    ["toolbar-single-mark", "toolbar-single-b", "toolbar-single-frame"],
    ["toolbar-multiple-mark", "toolbar-multiple-c", "toolbar-multiple-frame"],
    ["toolbar-radio-mark", "toolbar-radio-b", "toolbar-radio-frame"],
  ];

  await expectAligned(page, "toolbar-radio-mark", "toolbar-radio-b");

  // Every frame and item keeps its size: only the render's own measurement sees these.
  expectLive(await liveChange(page, "dir", singles));
  expectLive(await liveChange(page, "dir", singles));
  expectLive(await liveChange(page, "dir-later", singles));
  await expect(out(page, "outer")).toHaveAttribute("dir", "rtl");
  expectLive(await liveChange(page, "dir-later", singles));
  expectLive(await liveChange(page, "orientation", oriented), "vertical");
  expectLive(await liveChange(page, "orientation", oriented), "horizontal");

  const vertical = await liveChange(page, "toolbar", toolbar);

  expectLive(vertical.slice(0, 2), "vertical");
  expectLive(vertical.slice(2));
  expectLive(await liveChange(page, "reorder", singles));
});

test("SI4 a click, automatic arrows and an external write move each Indicator with the consumer's left and width transitions; first appearance and reappearance run none; manual arrows leave it until Enter or Space; a press on its area reaches the item", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await expectAllAligned(page, "b");
  await out(page, "motion").click();
  await recordTransitions(page, [
    "tabs-mark",
    "single-mark",
    "radio-mark",
    "multiple-mark",
    "toolbar-single-mark",
  ]);
  // Pauses the first `left` transition the Tabs mark runs halfway and reads its place there.
  await out(page, "tabs-mark").evaluate((element) => {
    const probe = { left: Number.NaN };

    element.addEventListener("transitionrun", function listener(event) {
      if ((event as TransitionEvent).propertyName !== "left") {
        return;
      }

      element.removeEventListener("transitionrun", listener);

      const animations = element.getAnimations();

      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 300;
      }

      probe.left = element.getBoundingClientRect().left;

      for (const animation of animations) {
        animation.play();
      }
    });
    (window as unknown as { siMidway: unknown }).siMidway = probe;
  });

  // A click: the mark runs its left and width transitions through an intermediate place to d.
  const start = await out(page, "tabs-mark").boundingBox();

  await out(page, "tab-d").click();
  await expect(out(page, "tabs-value")).toHaveText("d");
  await expectAligned(page, "tabs-mark", "tab-d");

  const end = await out(page, "tabs-mark").boundingBox();
  const midway = await page.evaluate(
    () => (window as unknown as { siMidway: { left: number } }).siMidway.left,
  );

  expect(midway, `halfway between ${start!.x} and ${end!.x}`).toBeGreaterThan(start!.x + 1);
  expect(midway).toBeLessThan(end!.x - 1);
  expect(await takeTransitions(page)).toEqual(["tabs-mark:left", "tabs-mark:width"]);

  // Reappearance: hidden, then shown in place with no transition run at all.
  await out(page, "select-null").click();
  await expectAllHidden(page);
  await takeTransitions(page);
  await out(page, "select-c").click();

  for (const group of groups) {
    await expect(out(page, group.mark)).toBeVisible();
    expect(
      await misalignment(page, group.mark, `${group.item}-c`, { settle: false }),
      group.mark,
    ).toBeLessThanOrEqual(tolerance);
  }

  expect(await takeTransitions(page)).toEqual([]);

  // First appearance: the Multiple group's mark has never been shown.
  await out(page, "multiple-a").click();
  await expect(out(page, "multiple-mark")).toBeVisible();
  expect(
    await misalignment(page, "multiple-mark", "multiple-a", { settle: false }),
  ).toBeLessThanOrEqual(tolerance);
  expect(await takeTransitions(page)).toEqual([]);

  // Automatic activation: arrows select and move the mark with its transitions.
  await out(page, "tab-c").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "tabs-value")).toHaveText("d");
  await expectAligned(page, "tabs-mark", "tab-d");
  await out(page, "radio-c").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "radio-value")).toHaveText("d");
  await expectAligned(page, "radio-mark", "radio-d");
  expect(await takeTransitions(page)).toEqual([
    "radio-mark:left",
    "radio-mark:width",
    "tabs-mark:left",
    "tabs-mark:width",
  ]);

  // An external write moves it, with its transitions, while focus stays.
  await out(page, "tab-d").focus();
  await out(page, "select-f").dispatchEvent("click");
  await expect(out(page, "tabs-value")).toHaveText("f");
  await expect(out(page, "tab-d")).toBeFocused();
  await expectAllAligned(page, "f");

  // From d, whose label is longer, the width changes too; from c it may not.
  const written = await takeTransitions(page);

  for (const run of [
    "tabs-mark:left",
    "tabs-mark:width",
    "radio-mark:left",
    "radio-mark:width",
    "single-mark:left",
  ]) {
    expect(written).toContain(run);
  }

  // Manual activation: arrows move focus only; Enter selects.
  await out(page, "manual").click();
  // The root's `activation` input applies at the render the click schedules.
  await frames(page, 2);
  await out(page, "tab-f").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "tab-g")).toBeFocused();
  await frames(page, 2);
  await expectAligned(page, "tabs-mark", "tab-f");
  expect(await takeTransitions(page)).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(out(page, "tabs-value")).toHaveText("g");
  await expectAligned(page, "tabs-mark", "tab-g");

  // ToggleGroup arrows never press; Space does.
  await out(page, "single-f").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "single-e")).toBeFocused();
  await frames(page, 2);
  await expectAligned(page, "single-mark", "single-f");
  await page.keyboard.press("Space");
  await expect(out(page, "single-value")).toHaveText("e");
  await expectAligned(page, "single-mark", "single-e");

  // A Toolbar group's arrows move only; Enter presses.
  await out(page, "toolbar-single-b").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "toolbar-single-c")).toBeFocused();
  await frames(page, 2);
  await expectAligned(page, "toolbar-single-mark", "toolbar-single-b");
  await page.keyboard.press("Enter");
  await expectAligned(page, "toolbar-single-mark", "toolbar-single-c");

  // A press on the mark reaches the pressed item under it, which unpresses.
  await expect(out(page, "multiple-mark")).toHaveCSS("pointer-events", "none");
  await out(page, "multiple-frame").scrollIntoViewIfNeeded();
  await expectAligned(page, "multiple-mark", "multiple-a");

  const pill = await out(page, "multiple-mark").boundingBox();

  expect(pill).not.toBeNull();
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-testid") ?? null,
      { x: pill!.x + pill!.width / 2, y: pill!.y + pill!.height / 2 },
    ),
  ).toBe("multiple-a");
  await page.mouse.click(pill!.x + pill!.width / 2, pill!.y + pill!.height / 2);
  await expect(out(page, "multiple-value")).toHaveText("");
  await expectHidden(page, "multiple-mark");
});

test("SI4 a hidden Indicator runs no transition while it stays hidden, and Origami never writes its display: a consumer's inline `display: none !important` stays and keeps it hidden", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await expectAllAligned(page, "b");
  // A consumer entrance: an opacity transition with a starting style.
  await page.addStyleTag({
    content: `[data-testid="tabs-mark"] { transition: opacity 300ms; }
      @starting-style { [data-testid="tabs-mark"] { opacity: 0; } }`,
  });
  await recordTransitions(page, ["tabs-mark", "single-mark"]);

  // The selected item loses its box: hidden, and renders and resize frames keep measuring.
  await out(page, "tab-b").evaluate((element) => {
    element.style.display = "none";
  });
  await expectHidden(page, "tabs-mark");
  await takeTransitions(page);

  for (const control of ["motion", "motion", "select-missing", "select-b"]) {
    await out(page, control).click();
    await frames(page, 2);
  }

  await expectHidden(page, "tabs-mark");
  expect(await takeTransitions(page)).toEqual([]);

  // The consumer keeps the ToggleGroup's mark out of sight with an inline override that beats a
  // stylesheet `display: block !important`.
  await page.addStyleTag({
    content: `[data-testid="single-mark"] { display: block !important; }`,
  });
  await out(page, "single-mark").evaluate((element) => {
    element.style.setProperty("display", "none", "important");
  });

  for (const control of ["select-c", "select-null", "select-c"]) {
    await out(page, control).click();
    await frames(page, 3);

    expect(
      await out(page, "single-mark").evaluate((element) => ({
        value: element.style.getPropertyValue("display"),
        priority: element.style.getPropertyPriority("display"),
        computed: getComputedStyle(element).display,
      })),
      `after ${control}`,
    ).toEqual({ value: "none", priority: "important", computed: "none" });
  }
});

interface FirstMount {
  /** The frame's rendered width less its whole-px offset width. */
  rounding: number;
  /** The mark's largest edge difference from the item when `hidden` was removed. */
  atReveal: number | null;
  runs: string[];
}

/**
 * Records, until `readReveal`, every `transitionrun` of `mark` and, from a MutationObserver, its
 * largest edge difference from `item` at the moment `hidden` is removed.
 */
async function watchReveal(page: Page, mark: string, item: string): Promise<void> {
  await page.evaluate(
    ({ mark, item }) => {
      const state = { atReveal: null as number | null, runs: [] as string[] };

      document.addEventListener("transitionrun", (event) => {
        const target = event.target as HTMLElement;

        // This mark's own runs: other marks on the page are other cases'.
        if (target.dataset["testid"] === mark) {
          state.runs.push(`${mark}:${(event as TransitionEvent).propertyName}`);
        }
      });
      new MutationObserver((records) => {
        for (const record of records) {
          const target = record.target as HTMLElement;

          if (target.dataset["testid"] !== mark || target.hidden || state.atReveal !== null) {
            continue;
          }

          const a = target.getBoundingClientRect();
          const b = document.querySelector(`[data-testid="${item}"]`)!.getBoundingClientRect();

          state.atReveal = Math.max(
            Math.abs(a.left - b.left),
            Math.abs(a.top - b.top),
            Math.abs(a.right - b.right),
            Math.abs(a.bottom - b.bottom),
          );
        }
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
      (window as unknown as { siReveal: typeof state }).siReveal = state;
    },
    { mark, item },
  );
}

/** Waits for the reveal, four more frames and alignment, then returns what `watchReveal` saw. */
async function readReveal(
  page: Page,
  mark: string,
  item: string,
): Promise<{ atReveal: number | null; runs: string[] }> {
  await expect(out(page, mark)).toBeVisible();
  // The frames after the reveal: the follow-up measurement and any late transition event.
  await frames(page, 4);
  await expectAligned(page, mark, item);

  return page.evaluate(
    () => (window as unknown as { siReveal: { atReveal: number | null; runs: string[] } }).siReveal,
  );
}

/** The frame's rendered width less its whole-px offset width. */
async function rounding(page: Page, frame: string): Promise<number> {
  return out(page, frame).evaluate(
    (element: HTMLElement) => element.getBoundingClientRect().width - element.offsetWidth,
  );
}

/**
 * Turns the transition on, mounts an Indicator by `button` and records the reveal
 * (`watchReveal`).
 */
async function firstMount(
  page: Page,
  { button, frame, mark, item }: { button: string; frame: string; mark: string; item: string },
): Promise<FirstMount> {
  await out(page, "motion").click();
  await watchReveal(page, mark, item);
  await out(page, button).click();

  const reveal = await readReveal(page, mark, item);

  return { rounding: await rounding(page, frame), ...reveal };
}

test("SI4 an Indicator first mounted in a fractional-width frame with the consumer's transition already on appears in place and runs no transition", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  const result = await firstMount(page, {
    button: "mount-fractional",
    frame: "fractional-frame",
    mark: "fractional-mark",
    item: "fractional-d",
  });

  // A whole-px offset width that differs from the rendered one by rounding alone.
  expect(result.rounding, "the frame's rounding").toBeGreaterThan(0.3);
  expect(result.rounding).toBeLessThan(1);
  expect(result.atReveal, "at the reveal").not.toBeNull();
  expect(result.atReveal!, "at the reveal").toBeLessThanOrEqual(tolerance);
  expect(result.runs).toEqual([]);
});

test("SI4 an Indicator first mounted in a 200 px frame under an ancestor `scaleX(1.004)` with the consumer's transition already on appears in place and runs no transition", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  const result = await firstMount(page, {
    button: "mount-small-scale",
    frame: "small-scale-frame",
    mark: "small-scale-mark",
    item: "small-scale-d",
  });

  // A scale whose rendered difference a whole-px size alone can't tell from rounding.
  expect(result.rounding, "the frame's scaled difference").toBeGreaterThan(0.3);
  expect(result.rounding).toBeLessThan(1);
  expect(result.atReveal, "at the reveal").not.toBeNull();
  expect(result.atReveal!, "at the reveal").toBeLessThanOrEqual(tolerance);
  expect(result.runs).toEqual([]);
});

test("SI4 an Indicator mounted in a `display: none` frame under an ancestor `scaleX(1.004)`, its transition on, appears in place when the frame shows and runs no transition", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await out(page, "motion").click();
  await expectHidden(page, "hidden-frame-mark");
  await watchReveal(page, "hidden-frame-mark", "hidden-frame-d");
  // The Indicator's observer has only the frame's 0 × 0 entry: the reveal waits for the next.
  await out(page, "show-hidden-frame").click();

  const reveal = await readReveal(page, "hidden-frame-mark", "hidden-frame-d");
  const difference = await rounding(page, "hidden-frame-frame");

  expect(difference, "the frame's scaled difference").toBeGreaterThan(0.3);
  expect(difference).toBeLessThan(1);
  expect(reveal.atReveal, "at the reveal").not.toBeNull();
  expect(reveal.atReveal!, "at the reveal").toBeLessThanOrEqual(tolerance);
  expect(reveal.runs).toEqual([]);
});

test("SI5 a growing preceding label, a preceding item's border, a narrowing parent that wraps and a viewport media query move the Indicator in the frame after the notification, with no Angular render", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await expectAligned(page, "resize-mark", "resize-b");
  await expectAligned(page, "media-mark", "media-b");

  const label = await readAfterNotification(page, {
    mark: "resize-mark",
    item: "resize-b",
    target: "resize-a",
    change: { text: "Size a, longer" },
  });

  expect(label).toMatchObject({ renders: 0 });
  expect(Math.abs(label.movedX) + Math.abs(label.movedY)).toBeGreaterThan(1);
  expect(label.misalignment).toBeLessThanOrEqual(tolerance);

  // Only the item's border grows: its content box and the fixed frame keep their sizes.
  const border = await readAfterNotification(page, {
    mark: "media-mark",
    item: "media-b",
    target: "media-a",
    change: { style: ["border-inline-start-width", "14px"] },
    fixed: ["media-frame", "media-b"],
  });

  expect(border).toMatchObject({ renders: 0 });
  // The selected item shifts along its row only.
  expect(border.movedX).toBeGreaterThan(1);
  expect(Math.abs(border.movedY)).toBeLessThan(0.01);
  expect(border.misalignment).toBeLessThanOrEqual(tolerance);
  expect(border.sizes.split(" → ")[0]).toBe(border.sizes.split(" → ")[1]);

  const wrap = await readAfterNotification(page, {
    mark: "resize-mark",
    item: "resize-b",
    target: "resize-frame",
    change: { style: ["inline-size", "120px"] },
  });

  expect(wrap).toMatchObject({ renders: 0 });
  // A new row: the selected item moves down by more than half its own height.
  expect(wrap.movedY).toBeGreaterThan(wrap.height / 2);
  expect(wrap.misalignment).toBeLessThanOrEqual(tolerance);

  // Only the viewport changes: the frame and its items keep their sizes. A window `resize`
  // listener added after the Indicator's reads in the frame after the one it requested.
  const before = await out(page, "media-b").boundingBox();

  await page.evaluate(() => {
    const element = (testId: string) =>
      document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
    const renders = (window as unknown as { siRenders: () => number }).siRenders;
    const rendersBefore = renders();
    const sizes = () =>
      ["media-frame", "media-a", "media-b"]
        .map((testId) => {
          const rect = element(testId).getBoundingClientRect();

          return `${rect.width.toFixed(3)}x${rect.height.toFixed(3)}`;
        })
        .join(" ");
    const sizesBefore = sizes();

    (window as unknown as { siMedia: Promise<unknown> }).siMedia = new Promise((resolve) => {
      window.addEventListener(
        "resize",
        () => {
          requestAnimationFrame(() => {
            const a = element("media-mark").getBoundingClientRect();
            const b = element("media-b").getBoundingClientRect();

            resolve({
              misalignment: Math.max(
                Math.abs(a.left - b.left),
                Math.abs(a.top - b.top),
                Math.abs(a.right - b.right),
                Math.abs(a.bottom - b.bottom),
              ),
              renders: renders() - rendersBefore,
              sizesUnchanged: sizes() === sizesBefore,
            });
          });
        },
        { once: true },
      );
    });
  });
  await page.setViewportSize({ width: 1200, height: 800 });

  const media = await page.evaluate(
    () => (window as unknown as { siMedia: Promise<unknown> }).siMedia,
  );
  const after = await out(page, "media-b").boundingBox();

  expect(media).toEqual({ misalignment: expect.any(Number), renders: 0, sizesUnchanged: true });
  expect((media as { misalignment: number }).misalignment).toBeLessThanOrEqual(tolerance);
  expect(after!.x).toBeGreaterThan(before!.x + 100);
});

test("SI5 the Indicator's reveal narrows the item it measures: no ResizeObserver loop error, settled alignment", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await page.evaluate(() => {
    const errors: string[] = [];

    window.addEventListener("error", (event) => errors.push(event.message));
    (window as unknown as { siErrors: string[] }).siErrors = errors;
  });

  // Settled with the selected item hidden by CSS: no box, so the mark is hidden.
  await frames(page, 3);
  await expectHidden(page, "feedback-mark");

  const full = await out(page, "feedback-frame").evaluate((element) => element.clientWidth);

  // Revealed without an Angular render or a window resize: only the observer sees it. Showing
  // the mark then narrows that same observed item (the fixture's `:has()` rule).
  await out(page, "feedback-b").evaluate((element) => {
    element.style.display = "";
  });
  await expectAligned(page, "feedback-mark", "feedback-b");
  expect(
    await out(page, "feedback-b").evaluate((element) => element.getBoundingClientRect().width),
  ).toBeCloseTo(full * 0.8, 1);

  await frames(page, 4);
  await expectAligned(page, "feedback-mark", "feedback-b");
  expect(await page.evaluate(() => (window as unknown as { siErrors: string[] }).siErrors)).toEqual(
    [],
  );
});

test("SI6 hidden for none, a missing value, a removed or boxless selected item, duplicate selected values, several pressed and an inline parent; shown again in place", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);
  await expectAllAligned(page, "b");

  await out(page, "select-null").click();
  await expectAllHidden(page);
  await out(page, "select-missing").click();
  await expectAllHidden(page);
  await out(page, "select-b").click();
  await expectAllAligned(page, "b");

  await out(page, "remove-b").click();
  await expectAllHidden(page);
  await out(page, "remove-b").click();
  await expectAllAligned(page, "b");

  // A boxless selected item, set outside Angular: only the observer sees it.
  for (const group of groups) {
    await out(page, `${group.item}-b`).evaluate((element) => {
      element.style.display = "none";
    });
  }

  await expectAllHidden(page);

  for (const group of groups) {
    await out(page, `${group.item}-b`).evaluate((element) => {
      element.style.display = "";
    });
  }

  await expectAllAligned(page, "b");

  await out(page, "duplicate").click();
  await expect(out(page, "tab-b2")).toHaveAttribute("aria-selected", "true");
  await expectAllHidden(page);
  await out(page, "duplicate").click();
  await expectAllAligned(page, "b");

  // Multiple: shown while exactly one is pressed.
  await out(page, "multiple-a").click();
  await expectAligned(page, "multiple-mark", "multiple-a");
  await out(page, "multiple-b").click();
  await expectHidden(page, "multiple-mark");
  await out(page, "multiple-b").click();
  await expectAligned(page, "multiple-mark", "multiple-a");
  await out(page, "multiple-b").click();
  await out(page, "multiple-b").evaluate((element) => {
    element.style.display = "none";
  });
  await frames(page, 3);
  await expectHidden(page, "multiple-mark");

  await out(page, "layout-inline").click();
  await expectAllHidden(page);
  await out(page, "layout-zero-height").click();
  await expectAllAligned(page, "b");
  await out(page, "layout-plain").click();
  await expectAllAligned(page, "b");
});

test("SI7 Toolbar groups, a Tabs nested in a Panel, a RadioGroup inside a ToggleGroup root and the reverse through consumer hostDirectives: each Indicator on its own group's item", async ({
  page,
}, info) => {
  await fixture(page, "selection-indicator", info);

  await expectAligned(page, "toolbar-single-mark", "toolbar-single-b");
  await expectAligned(page, "toolbar-multiple-mark", "toolbar-multiple-c");
  await expectAligned(page, "toolbar-radio-mark", "toolbar-radio-b");
  await out(page, "toolbar-multiple-a").click();
  await expectHidden(page, "toolbar-multiple-mark");
  await out(page, "toolbar-radio-c").click();
  await expectAligned(page, "toolbar-radio-mark", "toolbar-radio-c");
  await out(page, "toolbar-single-a").click();
  await expectAligned(page, "toolbar-single-mark", "toolbar-single-a");

  await expectAligned(page, "outer-tabs-mark", "outer-tab-nested");
  await expectAligned(page, "inner-tabs-mark", "inner-tab-three");
  await out(page, "inner-tab-one").click();
  await expectAligned(page, "inner-tabs-mark", "inner-tab-one");
  await expectAligned(page, "outer-tabs-mark", "outer-tab-nested");

  await expectAligned(page, "mixed-toggle-mark", "mixed-toggle-a");
  await expectAligned(page, "mixed-radio-mark", "mixed-radio-d");
  await out(page, "mixed-radio-c").click();
  await expectAligned(page, "mixed-radio-mark", "mixed-radio-c");
  await expectAligned(page, "mixed-toggle-mark", "mixed-toggle-a");
  await out(page, "mixed-toggle-b").click();
  await expectAligned(page, "mixed-toggle-mark", "mixed-toggle-b");
  await expectAligned(page, "mixed-radio-mark", "mixed-radio-c");

  await expectAligned(page, "composed-radio-mark", "composed-radio-b");
  await expectAligned(page, "composed-toggle-mark", "composed-toggle-c");
  await out(page, "composed-toggle-d").click();
  await expectAligned(page, "composed-toggle-mark", "composed-toggle-d");
  await expectAligned(page, "composed-radio-mark", "composed-radio-b");
  await out(page, "composed-radio-a").click();
  await expectAligned(page, "composed-radio-mark", "composed-radio-a");
  await expectAligned(page, "composed-toggle-mark", "composed-toggle-d");

  // A group without an Indicator observes nothing.
  const bareObserved = await page.evaluate(() => {
    const bare = new Set(
      document.querySelectorAll('[data-testid="bare-frame"], [data-testid^="bare-"]'),
    );
    let count = 0;

    for (const record of window.acceptanceObservation.observers) {
      for (const target of record.targets) {
        if (bare.has(target)) {
          count += 1;
        }
      }
    }

    return count;
  });

  expect(bareObserved).toBe(0);
});

/**
 * Records the window's `resize` listeners and every cancelled frame request, so a test can find
 * the listener one Indicator added and the frame it requested.
 */
async function trackWindow(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // A listener is its callback and its capture flag, as native removal matches it; an entry
    // goes only when a removal with the same callback and capture runs.
    const listeners = new Set<unknown>();
    const registered = new Map<unknown, Set<boolean>>();
    const cancelled: number[] = [];
    const add = window.addEventListener;
    const remove = window.removeEventListener;
    const cancel = window.cancelAnimationFrame;
    const capture = (options: unknown) => {
      if (typeof options === "boolean") {
        return options;
      }

      return Boolean((options as { capture?: boolean } | undefined)?.capture);
    };
    const sync = (callback: unknown) => {
      if ((registered.get(callback)?.size ?? 0) > 0) {
        listeners.add(callback);

        return;
      }

      listeners.delete(callback);
    };

    window.addEventListener = function (this: Window, ...args: Parameters<typeof add>) {
      if (args[0] === "resize") {
        const flags = registered.get(args[1]) ?? new Set<boolean>();

        flags.add(capture(args[2]));
        registered.set(args[1], flags);
        sync(args[1]);
      }

      return Reflect.apply(add, this, args);
    } as typeof add;
    window.removeEventListener = function (this: Window, ...args: Parameters<typeof remove>) {
      if (args[0] === "resize") {
        registered.get(args[1])?.delete(capture(args[2]));
        sync(args[1]);
      }

      return Reflect.apply(remove, this, args);
    } as typeof remove;
    window.cancelAnimationFrame = (handle: number) => {
      cancelled.push(handle);
      cancel.call(window, handle);
    };
    (window as unknown as { siWindow: unknown }).siWindow = { listeners, cancelled };
  });
}

interface TrackedWindow {
  listeners: Set<unknown>;
  cancelled: number[];
}

interface TeardownIndicator {
  listener: () => void;
  observer: { targets: Element[] };
  frame: number;
}

/**
 * Mounts the teardown Indicator again in one synchronous render and saves what that one
 * Indicator owns: the single `resize` listener and the single ResizeObserver it added.
 */
async function remountTeardownIndicator(page: Page): Promise<number> {
  return page.evaluate(() => {
    const tracked = (window as unknown as { siWindow: TrackedWindow }).siWindow;
    const hooks = window as unknown as {
      siTeardown: (part: string, present?: boolean) => void;
    };

    hooks.siTeardown("indicator", false);

    const listenersBefore = new Set(tracked.listeners);
    const observersBefore = window.acceptanceObservation.observers.length;

    hooks.siTeardown("indicator", true);

    const added = [...tracked.listeners].filter((listener) => !listenersBefore.has(listener));
    const observers = window.acceptanceObservation.observers.slice(observersBefore);

    if (added.length !== 1 || observers.length !== 1) {
      throw new Error(`Mounted ${added.length} listeners and ${observers.length} observers`);
    }

    (window as unknown as { siOwned: TeardownIndicator }).siOwned = {
      listener: added[0] as () => void,
      observer: observers[0]!,
      frame: 0,
    };

    return added.length;
  });
}

async function observedTestIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { siOwned: TeardownIndicator }).siOwned.observer.targets
      .map((target) => target.getAttribute("data-testid") ?? "")
      .sort(),
  );
}

/**
 * Calls the Indicator's own `resize` listener, so it requests its frame, ends `part` in the same
 * task with a synchronous render, and returns whether that frame was cancelled and whether the
 * listener is still registered.
 */
async function teardownWithPendingFrame(
  page: Page,
  part: "indicator" | "root",
): Promise<{ requested: number; cancelled: boolean; listening: boolean }> {
  return page.evaluate((part) => {
    const tracked = (window as unknown as { siWindow: TrackedWindow }).siWindow;
    const owned = (window as unknown as { siOwned: TeardownIndicator }).siOwned;
    const hooks = window as unknown as { siTeardown: (part: string) => void };
    const request = window.requestAnimationFrame;
    const requested: number[] = [];

    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const handle = request.call(window, callback);

      requested.push(handle);

      return handle;
    };
    owned.listener();
    window.requestAnimationFrame = request;

    if (requested.length !== 1) {
      throw new Error(`The listener requested ${requested.length} frames`);
    }

    owned.frame = requested[0]!;
    hooks.siTeardown(part);

    return {
      requested: requested.length,
      cancelled: tracked.cancelled.includes(owned.frame),
      listening: tracked.listeners.has(owned.listener),
    };
  }, part);
}

test("SI8 removing an item unobserves it and the rest keep working; removing the Indicator disconnects its own observer, removes its own window listener and cancels its own pending frame", async ({
  page,
}, info) => {
  await trackWindow(page);
  await fixture(page, "selection-indicator", info);
  await expectAligned(page, "teardown-mark", "teardown-b");
  await remountTeardownIndicator(page);
  await expectAligned(page, "teardown-mark", "teardown-b");
  expect(await observedTestIds(page)).toEqual(
    ["teardown-a", "teardown-b", "teardown-c", "teardown-frame"].sort(),
  );

  await page.evaluate(() => {
    (window as unknown as { siTeardown: (part: string) => void }).siTeardown("item");
  });
  await expect(out(page, "teardown-c")).toHaveCount(0);
  expect(await observedTestIds(page)).toEqual(
    ["teardown-a", "teardown-b", "teardown-frame"].sort(),
  );
  await out(page, "teardown-a").click();
  await expectAligned(page, "teardown-mark", "teardown-a");

  // The observer's notifications have run their frame, so none is pending.
  await frames(page, 3);

  const result = await teardownWithPendingFrame(page, "indicator");

  await expect(out(page, "teardown-mark")).toHaveCount(0);
  expect(result).toEqual({ requested: 1, cancelled: true, listening: false });
  expect(await observedTestIds(page)).toEqual([]);
  await frames(page, 3);
});

test("SI8 removing the root disconnects its Indicator's own observer, removes its own window listener and cancels its own pending frame", async ({
  page,
}, info) => {
  await trackWindow(page);
  await fixture(page, "selection-indicator", info);
  await remountTeardownIndicator(page);
  await expectAligned(page, "teardown-mark", "teardown-b");

  // The observer's notifications have run their frame, so none is pending.
  await frames(page, 3);

  const result = await teardownWithPendingFrame(page, "root");

  await expect(out(page, "teardown-tabs")).toHaveCount(0);
  expect(result).toEqual({ requested: 1, cancelled: true, listening: false });
  expect(await observedTestIds(page)).toEqual([]);
  await frames(page, 3);
});
