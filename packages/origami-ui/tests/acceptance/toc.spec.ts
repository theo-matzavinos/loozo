import { test, expect } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";
import { fixture } from "./observation.js";

// Table of contents (section 42, TC). TC1 is the package, type, documentation and Node rule
// gates. Every case scrolls the page itself (`window.scrollTo`, the wheel, `location.hash`, a link
// click, the End key) and reads the marks after the scroll settles and two more frames.

// The article's geometry is designed for a 600 px viewport: the last three sections can't reach
// the 80 px padding line, and Testing, the last reachable heading, lies inside the stretch a sweep
// over the final overflow (Zag's form) would cover.
test.use({ viewport: { width: 1000, height: 600 } });

const headings = [
  "install",
  "usage",
  "options",
  "styling",
  "testing",
  "faq",
  "changelog",
  "license",
] as const;

type Heading = (typeof headings)[number];

const articleLinks = headings.map((id) => `article-${id}`);

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

/** Waits two frames: a mark written by a measurement has rendered by then. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** Waits until the document's scroll position holds for three frames, then two more frames. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let stable = 0;

        function tick(): void {
          const now = window.scrollY;

          if (now === last) {
            stable += 1;
          } else {
            stable = 0;
            last = now;
          }

          if (stable >= 3) {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));

            return;
          }

          requestAnimationFrame(tick);
        }

        requestAnimationFrame(tick);
      }),
  );
}

/** Scrolls the document to `top` from the page itself and waits for it to settle. */
async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((top) => {
    window.scrollTo(0, top);
  }, top);
  await settle(page);
}

/** Follows a fragment by assigning `location.hash`, as a page script would. */
async function hash(page: Page, id: string): Promise<void> {
  await page.evaluate((id) => {
    location.hash = `#${id}`;
  }, id);
  await settle(page);
}

/** Clears the fragment without a navigation, so the next assignment of the same one jumps. */
async function clearHash(page: Page): Promise<void> {
  await page.evaluate(() => {
    history.replaceState(history.state, "", location.pathname + location.search);
  });
}

interface Snapshot {
  scrollY: number;
  maxScroll: number;
  height: number;
  /** Each rendered article heading's viewport top minus its `scroll-margin-top`. */
  tops: Partial<Record<string, number>>;
  probe: string | null;
  /** The links carrying both marks. */
  marked: string[];
  /** Links carrying only one mark, or a mark with another value. */
  inconsistent: string[];
}

/** Reads the scroll metrics, the headings, a probe and a set of links in one task. */
async function snapshot(
  page: Page,
  { probe = "article-probe", links = articleLinks }: { probe?: string; links?: string[] } = {},
): Promise<Snapshot> {
  return page.evaluate(
    ({ ids, probe, links }) => {
      const scroller = document.scrollingElement!;
      const tops: Record<string, number> = {};

      for (const id of [...ids, "appendix"]) {
        const element = document.getElementById(id);

        if (element === null || !element.checkVisibility() || element.hasAttribute("hidden")) {
          continue;
        }

        const margin = Number.parseFloat(getComputedStyle(element).scrollMarginTop);

        tops[id] = element.getBoundingClientRect().top - margin;
      }

      const marked: string[] = [];
      const inconsistent: string[] = [];

      for (const testId of links) {
        const link = document.querySelector(`[data-testid="${testId}"]`);

        if (link === null) {
          continue;
        }

        const aria = link.getAttribute("aria-current");
        const data = link.getAttribute("data-current");
        const isMarked = aria === "location" && data === "";
        const isUnmarked = aria === null && data === null;

        if (isMarked) {
          marked.push(testId);
        } else if (!isUnmarked) {
          inconsistent.push(testId);
        }
      }

      return {
        scrollY: window.scrollY,
        maxScroll: scroller.scrollHeight - scroller.clientHeight,
        height: scroller.clientHeight,
        tops,
        probe:
          document.querySelector(`[data-testid="${probe}"]`)?.getAttribute("data-state") ?? null,
        marked,
        inconsistent,
      };
    },
    { ids: [...headings], probe, links },
  );
}

/** Where a heading reaches the line: the scroll position that puts its top on `base`. */
function alignment(state: Snapshot, id: string, base: number): number {
  const top = state.tops[id];

  if (top === undefined) {
    throw new Error(`Heading ${id} is not rendered`);
  }

  return top + state.scrollY - base;
}

/** The plain line rule, independent of the library: the last heading whose top is on the line. */
function passed(state: Snapshot, base: number): string | null {
  let current: string | null = null;

  for (const id of [...headings, "appendix"]) {
    const top = state.tops[id];

    if (top !== undefined && top <= base + 1) {
      current = id;
    }
  }

  return current;
}

/** The probe names `current` and exactly its article link carries both marks. */
async function expectCurrent(page: Page, current: string | null, label: string): Promise<void> {
  const state = await snapshot(page);

  expect(state.inconsistent, label).toEqual([]);
  expect(state.probe, label).toBe(current ?? "null");

  if (current === null) {
    expect(state.marked, label).toEqual([]);
  } else {
    expect(state.marked, label).toEqual([`article-${current}`]);
  }
}

/** A probe's State and the marked links of its root. */
async function expectRoot(
  page: Page,
  {
    probe,
    links,
    current,
    marked,
  }: { probe: string; links: string[]; current: string | null; marked: string[] },
  label: string,
): Promise<void> {
  const state = await snapshot(page, { probe, links });

  expect(state.inconsistent, label).toEqual([]);
  expect(state.probe, label).toBe(current ?? "null");
  expect(state.marked, label).toEqual(marked);
}

/** The resolved `scroll-padding-top` for a padding control at a viewport height. */
function inset(padding: string, height: number): number {
  const lengths: Record<string, number> = {
    "80px": 80,
    "12.5%": 0.125 * height,
    "calc(5% + 50px)": 0.05 * height + 50,
    "calc(10% - 100px)": 0.1 * height - 100,
    auto: 0,
  };
  const value = lengths[padding];

  if (value === undefined) {
    throw new Error(`Unknown padding ${padding}`);
  }

  return Math.max(0, value);
}

/**
 * Jumps to every heading by its article link and then by `location.hash`, expecting each reachable
 * target to land on the line and be current, and each unreachable one to end at the bottom with
 * the last heading current.
 */
async function jumpToEvery(page: Page, base: number, label: string): Promise<void> {
  for (const method of ["click", "hash"] as const) {
    for (const id of headings) {
      if (method === "click") {
        await out(page, `article-${id}`).click();
        await settle(page);
      } else {
        await hash(page, id);
      }

      const state = await snapshot(page);
      const target = alignment(state, id, base);
      const reachable = target <= state.maxScroll + 1;
      const step = `${label}, ${method} ${id} at ${state.scrollY} of ${state.maxScroll}`;
      let expected: Heading = "license";

      if (reachable) {
        expected = id;
        // The browser put the heading on the line the padding (or its margin) sets.
        expect(Math.abs(state.tops[id]! - base), step).toBeLessThanOrEqual(1);
      } else {
        expect(state.scrollY, step).toBeGreaterThanOrEqual(state.maxScroll - 1);
      }

      await expectCurrent(page, expected, step);
    }
  }
}

const serverLinks = [
  ...articleLinks,
  "nested-usage",
  "nested-styling",
  "controls-i1",
  "controls-t1",
  "composer-usage",
  "composer-styling",
  "factory-link",
  "existing-link",
];
const serverRoots = [
  "article-toc",
  "nested-toc",
  "controls-toc",
  "composer",
  "factory-toc",
  "existing-toc",
];
const serverProbes = [
  "article-probe",
  "nested-probe",
  "controls-probe",
  "composer-probe",
  "factory-probe",
  "existing-probe",
];

interface ServerPart {
  "aria-current": string | null;
  "data-current": string | null;
  jsaction: string | null;
}

/** The mark attributes and any `jsaction` of each part. */
async function parts(page: Page, testIds: string[]): Promise<Record<string, ServerPart>> {
  return page.evaluate((testIds) => {
    const result: Record<string, ServerPart> = {};

    for (const testId of testIds) {
      const element = document.querySelector(`[data-testid="${testId}"]`);

      if (element === null) {
        throw new Error(`Missing ${testId}`);
      }

      result[testId] = {
        "aria-current": element.getAttribute("aria-current"),
        "data-current": element.getAttribute("data-current"),
        jsaction: element.getAttribute("jsaction"),
      };
    }

    return result;
  }, testIds);
}

/** Records every node added to or removed from the given subtrees until `takeMutations`. */
async function observeSubtrees(page: Page, testIds: string[]): Promise<void> {
  await page.evaluate((testIds) => {
    const records: string[] = [];
    const observers: MutationObserver[] = [];

    function consume(list: MutationRecord[]): void {
      for (const record of list) {
        const target = record.target;
        let owner = "unknown";

        if (target instanceof Element) {
          owner = target.closest("[data-testid]")?.getAttribute("data-testid") ?? "unknown";
        }

        for (const node of record.addedNodes) {
          records.push(`added ${node.nodeName} in ${owner}`);
        }

        for (const node of record.removedNodes) {
          records.push(`removed ${node.nodeName} in ${owner}`);
        }
      }
    }

    for (const testId of testIds) {
      const element = document.querySelector(`[data-testid="${testId}"]`);

      if (element === null) {
        throw new Error(`Missing ${testId}`);
      }

      const observer = new MutationObserver(consume);

      observer.observe(element, { childList: true, subtree: true });
      observers.push(observer);
    }

    (window as unknown as { tocMutations: () => string[] }).tocMutations = () => {
      for (const observer of observers) {
        consume(observer.takeRecords());
        observer.disconnect();
      }

      return records;
    };
  }, testIds);
}

async function takeMutations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { tocMutations: () => string[] }).tocMutations(),
  );
}

test("TC2 server HTML carries no current mark and no Origami jsaction, and eager and incremental hydration keep the nodes, add none and mark none at the top", async ({
  page,
}, info) => {
  let server: Record<string, ServerPart> = {};
  let rootParts: Record<string, ServerPart> = {};
  const serverStates: Record<string, string | null> = {};

  await fixture(page, "toc", info, async () => {
    server = await parts(page, serverLinks);
    rootParts = await parts(page, serverRoots);

    for (const probe of serverProbes) {
      serverStates[probe] = await out(page, probe).getAttribute("data-state");
    }

    await observeSubtrees(page, serverRoots);
  });

  // `fixture` already proved every saved node was kept through the attach.
  expect(await takeMutations(page)).toEqual([]);

  const unmarked: ServerPart = { "aria-current": null, "data-current": null, jsaction: null };

  for (const testId of serverLinks) {
    expect(server[testId], testId).toEqual(unmarked);
  }

  for (const testId of serverRoots) {
    expect(rootParts[testId]?.jsaction, testId).toBeNull();
  }

  for (const probe of serverProbes) {
    expect(serverStates[probe], probe).toBe("null");
  }

  await settle(page);

  // At the top of the page nothing has passed the line: no mark, and every State is null.
  for (const testId of serverLinks) {
    expect(await parts(page, [testId]), testId).toEqual({ [testId]: unmarked });
  }

  for (const probe of serverProbes) {
    await expect(out(page, probe), probe).toHaveAttribute("data-state", "null");
  }
});

test("TC2 the split toc-block roots carry no current mark in server HTML and keep their nodes through the attach", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const blockLinks = [
    "split-alpha",
    "split-beta",
    "split-plain",
    "split-router",
    "dormant-alpha",
    "dormant-beta",
    "inner-block-beta",
    "heading-delta",
    "heading-epsilon",
  ];
  let server: Record<string, ServerPart> = {};
  let splitState: string | null = null;

  await fixture(page, "toc-block", info, async () => {
    splitState = await out(page, "split-probe").getAttribute("data-state");

    if (!incremental) {
      // Without incremental hydration the server renders the blocks' placeholders.
      await expect(out(page, "split-alpha")).toHaveCount(0);
      await observeSubtrees(page, ["split-toc", "heading-toc"]);

      return;
    }

    server = await parts(page, [
      ...blockLinks,
      "split-wake-alpha",
      "dormant-toc",
      "outer-block-toc",
    ]);
    await observeSubtrees(page, ["split-toc", "dormant-toc", "outer-block-toc", "heading-toc"]);
  });

  expect(splitState).toBe("null");

  if (incremental) {
    for (const testId of blockLinks) {
      expect(server[testId]?.["aria-current"], testId).toBeNull();
      expect(server[testId]?.["data-current"], testId).toBeNull();
    }

    // Origami adds no `jsaction`. A dormant `hydrate on interaction` block's root nodes carry
    // Angular's hydrate trigger, the same as the block's plain button; the RouterLink link's is
    // the router's click listener too.
    const trigger = server["split-wake-alpha"]?.jsaction ?? null;

    expect(trigger).not.toBeNull();

    for (const testId of [
      "split-alpha",
      "split-beta",
      "dormant-toc",
      "outer-block-toc",
      "inner-block-beta",
    ]) {
      expect(server[testId]?.jsaction ?? null, testId).toBe(trigger);
    }

    for (const testId of [
      "split-plain",
      "dormant-alpha",
      "dormant-beta",
      "heading-delta",
      "heading-epsilon",
    ]) {
      expect(server[testId]?.jsaction ?? null, testId).toBeNull();
    }

    // Attaching hydrates the route component; the blocks stay dormant and untouched.
    expect(await takeMutations(page)).toEqual([]);
  } else {
    // The blocks render on idle, after the attach: only their placeholders are replaced.
    const mutations = await takeMutations(page);

    for (const mutation of mutations) {
      expect(mutation).not.toMatch(/ in (split-(alpha|beta|plain|router)|heading-.*)$/);
    }
  }
});

test("TC2 loaded with #install, Install is marked after hydration where the browser scrolls there on load", async ({
  page,
}, info) => {
  await fixture(page, "toc#install", info);
  await settle(page);

  const state = await snapshot(page);
  const landed = Math.abs(state.tops["install"]! - 80) <= 1;
  let description = `${info.project.use.browserName}: stayed at ${state.scrollY}`;

  if (landed) {
    description = `${info.project.use.browserName}: scrolled to Install`;
  }

  info.annotations.push({ type: "fragment-load", description });

  if (landed) {
    await expectCurrent(page, "install", "after the fragment load");
  } else {
    await expectCurrent(page, passed(state, 80), "after a load that kept its position");
  }
});

test("TC3 scrolling by wheel and by window.scrollTo moves State and both marks, through the child component's link, with none above the first heading", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);
  const align: Record<string, number> = {};

  for (const id of headings) {
    align[id] = alignment(start, id, 80);
  }

  // Testing is the last heading that reaches the line; past it the end sweep starts (TC5).
  const sweepStart = align["testing"]! + 1;

  await expectCurrent(page, null, "at the top");

  // The wheel, in steps, while the plain line rule applies.
  await page.mouse.move(200, 400);

  let previous = -1;
  let steps = 0;

  for (;;) {
    const before = await snapshot(page);
    const beyond = before.scrollY + 160 > sweepStart;

    if (beyond) {
      break;
    }

    await page.mouse.wheel(0, 120);
    await settle(page);

    const state = await snapshot(page);
    const expected = passed(state, 80);
    const label = `wheel at ${state.scrollY}`;

    expect(state.scrollY, label).toBeGreaterThan(before.scrollY);
    await expectCurrent(page, expected, label);

    const index = headings.indexOf(expected as Heading);

    expect(index, label).toBeGreaterThanOrEqual(previous);
    previous = index;
    steps += 1;
    expect(steps, "the wheel keeps scrolling").toBeLessThan(80);
  }

  // Each reachable heading: just before its alignment, at it, and through its section.
  const reachable: Heading[] = ["install", "usage", "options", "styling", "testing"];
  let before: Heading | null = null;

  for (const [index, id] of reachable.entries()) {
    await scrollTo(page, align[id]! - 2);
    await expectCurrent(page, before, `just before ${id}`);
    await scrollTo(page, align[id]!);
    await expectCurrent(page, id, `at ${id}`);

    const next = reachable[index + 1];

    if (next !== undefined) {
      await scrollTo(page, (align[id]! + align[next]!) / 2);
      await expectCurrent(page, id, `inside ${id}`);
    }

    before = id;
  }

  // The article Options link lives in a child component's view.
  await scrollTo(page, align["options"]!);
  await expect(out(page, "article-options")).toHaveAttribute("aria-current", "location");
  await expect(out(page, "article-options")).toHaveAttribute("data-current", "");
  await expect(out(page, "article-ref-state")).toHaveText("options");

  await scrollTo(page, 0);
  await expectCurrent(page, null, "back at the top");
});

test("TC4 fragment jumps by link click and by location.hash mark their targets with a px or percentage padding, including Testing inside the end sweep's range", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);

  for (const padding of ["80px", "12.5%"]) {
    await out(page, `padding-${padding}`).click();
    await jumpToEvery(page, inset(padding, 600), padding);
  }
});

test("TC4 fragment jumps mark their targets with a calc() padding, clamped at 0 across a viewport resize from 600 to 1200 px", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await out(page, "padding-calc(5% + 50px)").click();
  await jumpToEvery(page, inset("calc(5% + 50px)", 600), "calc(5% + 50px)");
  await out(page, "padding-calc(10% - 100px)").click();
  // calc(10% − 100px) is −40 at 600 px: the used value is 0, so the line is at 1 px.
  expect(inset("calc(10% - 100px)", 600)).toBe(0);
  await jumpToEvery(page, 0, "calc(10% - 100px) at 600 px");
  await page.setViewportSize({ width: 1000, height: 1200 });
  await settle(page);
  await jumpToEvery(page, inset("calc(10% - 100px)", 1200), "calc(10% - 100px) at 1200 px");
});

test("TC4 fragment jumps mark their targets with scroll-padding-top auto and scroll-margin-top on the headings", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await out(page, "padding-auto").click();
  await out(page, "margins-on").click();
  // The headings' margin puts them where the padding did; the line itself is at 1 px.
  await jumpToEvery(page, 0, "auto with 80px margins");
});

test("TC4 under a root zoom of 1.5, fragment jumps by link click and by location.hash mark their targets: the padding's length scales with the zoom, its percentage follows the scrollport", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await out(page, "zoom-root").click();
  await settle(page);
  // Rects and scroll offsets are in viewport pixels: 80 CSS pixels of padding at zoom 1.5 is 120.
  await jumpToEvery(page, 120, "root zoom 1.5 with 80px");
  await out(page, "padding-12.5%").click();
  // 12.5% of the 600 px scrollport is 75 viewport pixels, zoomed or not.
  await jumpToEvery(page, 75, "root zoom 1.5 with 12.5%");
});

test("TC4 a heading whose zoomed wrapper scales its scroll-margin-top is current after a jump to it by link click and by location.hash", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  // Styling's wrapper is zoomed 1.5 and Styling has a 40 px margin: it lands 80 + 60 px down.
  await out(page, "zoom-styling").click();
  await settle(page);

  for (const method of ["click", "hash"] as const) {
    await out(page, "article-install").click();
    await settle(page);
    await expectCurrent(page, "install", `${method}: at Install first`);

    if (method === "click") {
      await out(page, "article-styling").click();
      await settle(page);
    } else {
      await clearHash(page);
      await hash(page, "styling");
    }

    const top = await page.evaluate(
      () => document.getElementById("styling")!.getBoundingClientRect().top,
    );

    expect(Math.abs(top - 140), `${method}: Styling lands at 140 px`).toBeLessThanOrEqual(1);
    await expectCurrent(page, "styling", `${method}: a jump to Styling`);
  }
});

test("TC4 document order decides over mixed margins: a later heading whose larger scroll-margin-top passes the line first stays current after a jump to the earlier one", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  // Styling's 400 px margin exceeds its 340 px distance from Options, so its adjusted top is
  // above Options' whenever both are measured.
  await out(page, "styling-margin-400").click();
  await out(page, "article-options").click();
  await settle(page);

  const state = await snapshot(page);

  // The browser put Options on the line; Styling's adjusted top passed it 60 px earlier.
  expect(Math.abs(state.tops["options"]! - 80)).toBeLessThanOrEqual(1);
  expect(state.tops["styling"]!).toBeLessThan(state.tops["options"]!);
  await expectCurrent(page, "styling", "a jump to Options with Styling's larger margin");

  await out(page, "article-styling").click();
  await settle(page);
  await expectCurrent(page, "styling", "a jump to Styling");

  // Options reaches the line only after Styling's adjusted top has: it is never current.
  await scrollTo(page, alignment(await snapshot(page), "styling", 80) - 5);
  await expectCurrent(page, "usage", "just before Styling's adjusted top, Options not passed");
  await scrollTo(page, alignment(await snapshot(page), "styling", 80));
  await expectCurrent(page, "styling", "at Styling's adjusted top");
});

test("TC4 a reachable heading a fraction of a pixel short of the end stays current at the bottom for its own link and the last one's", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  // A half pixel above the article makes every heading's alignment fractional.
  await out(page, "insert-input").fill("0.5");
  await settle(page);

  // Grow the tail until FAQ's alignment is a fraction of a pixel short of the end.
  let tail = 0;
  let state = await snapshot(page);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const short = state.maxScroll - alignment(state, "faq", 80);
    const fractional = short > 0 && short < 1;

    if (fractional) {
      break;
    }

    tail += alignment(state, "faq", 80) + 0.5 - state.maxScroll;
    await out(page, "tail-input").fill(String(tail));
    await settle(page);
    state = await snapshot(page);
  }

  const short = state.maxScroll - alignment(state, "faq", 80);

  expect(short, "FAQ reaches the line short of the end").toBeGreaterThan(0);
  expect(short, "by less than a pixel").toBeLessThan(1);
  expect(alignment(state, "changelog", 80)).toBeGreaterThan(state.maxScroll + 1);

  for (const id of ["faq", "license"]) {
    await out(page, `article-${id}`).click();
    await settle(page);

    const landed = await snapshot(page);

    expect(landed.scrollY, id).toBeGreaterThanOrEqual(landed.maxScroll - 1);
    await expectCurrent(page, "faq", `after the ${id} link`);
  }
});

test("TC5 the final short sections are marked in document order over the last stretch, never backwards, the last at the end; without a scroll range the line rule applies", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const { maxScroll } = await snapshot(page);

  for (const step of [10, 40]) {
    const order: string[] = [];

    for (let top = maxScroll - 600; top <= maxScroll; top += step) {
      await page.evaluate((top) => {
        window.scrollTo(0, top);
      }, top);
      await frames(page);

      const state = await snapshot(page);
      const label = `${step} px steps at ${state.scrollY}`;

      expect(state.inconsistent, label).toEqual([]);
      expect(state.probe, label).not.toBe("null");
      expect(state.marked, label).toEqual([`article-${state.probe}`]);

      if (order.at(-1) !== state.probe) {
        order.push(state.probe!);
      }
    }

    // Never backwards: the order of first appearance is document order.
    const indices = order.map((id) => headings.indexOf(id as Heading));
    const sorted = [...indices].sort((first, second) => first - second);

    expect(indices, `${step} px steps: ${order.join(", ")}`).toEqual(sorted);
    expect(order.at(-1), `${step} px steps end`).toBe("license");

    if (step === 10) {
      expect(order).toEqual(["styling", "testing", "faq", "changelog", "license"]);
    }
  }

  // No scroll range: a 1200 px padding line, then a viewport taller than the page.
  await out(page, "padding-1200px").click();
  await out(page, "flat").click();
  await page.setViewportSize({ width: 1000, height: 4000 });
  await settle(page);

  const flat = await snapshot(page);

  expect(flat.maxScroll).toBeLessThanOrEqual(0);
  expect(passed(flat, 1200)).toBe("usage");
  await expectCurrent(page, "usage", "without a scroll range");
});

test("TC6 a heading under hidden or hidden=until-found, on itself or on its wrapper, is never current, and is current again after its reveal", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);
  const reader = alignment(start, "options", 80) + 100;

  for (const variant of ["heading", "heading-until-found", "wrapper", "wrapper-until-found"]) {
    await scrollTo(page, reader);
    await expectCurrent(page, "options", `${variant}: before`);
    await out(page, `hide-${variant}`).click();

    let owner = "heading";

    if (variant.startsWith("wrapper")) {
      owner = "wrap";
    }

    let value = "";

    if (variant.endsWith("until-found")) {
      value = "until-found";
    }

    await expect(out(page, `options-${owner}`)).toHaveAttribute("hidden", value);
    // A page scroll triggers a measurement whether or not hiding changed the page's size.
    await scrollTo(page, reader + 2);
    await expectCurrent(page, "usage", `${variant}: hidden`);
    await scrollTo(page, reader + 20);
    await expectCurrent(page, "usage", `${variant}: still hidden`);

    if (variant.endsWith("until-found")) {
      await clearHash(page);
      await hash(page, "options");
      await expect(out(page, `options-${owner}`)).not.toHaveAttribute("hidden", /.*/);
      await expectCurrent(page, "options", `${variant}: revealed by the fragment`);
    } else {
      await out(page, "show-options").click();
      await scrollTo(page, reader);
      await expectCurrent(page, "options", `${variant}: shown`);
    }
  }
});

/** Counts the document's scroll events from now on. */
async function countScrolls(page: Page): Promise<void> {
  await page.evaluate(() => {
    const counter = window as unknown as { tocScrolls: number };

    counter.tocScrolls = 0;
    window.addEventListener("scroll", () => {
      counter.tocScrolls += 1;
    });
  });
}

async function scrolls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { tocScrolls: number }).tocScrolls);
}

test("TC7 content inserted above the reader re-marks without a scroll", async ({ page }, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);
  const reader = alignment(start, "options", 80) + 10;

  await scrollTo(page, reader);
  await expectCurrent(page, "options", "before");
  await countScrolls(page);
  await out(page, "insert-200").click();
  await settle(page);
  expect(await scrolls(page)).toBe(0);
  expect((await snapshot(page)).scrollY).toBe(reader);
  await expectCurrent(page, "usage", "after 200 px above the reader");
});

test("TC7 a root fixed at height 100% re-marks when its body grows", async ({ page }, info) => {
  await fixture(page, "toc", info);
  await out(page, "fix-root").click();
  await settle(page);

  const start = await snapshot(page);
  const reader = alignment(start, "options", 80) + 10;

  await scrollTo(page, reader);
  await expectCurrent(page, "options", "before");
  await countScrolls(page);
  await out(page, "insert-200").click();
  await settle(page);
  expect(await scrolls(page)).toBe(0);
  await expectCurrent(page, "usage", "after the body grew under a fixed root");
});

test("TC7 a root fixed at height 100% re-marks when only the body's padding grows", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await out(page, "fix-root").click();
  await settle(page);

  const start = await snapshot(page);
  // Options sits 10 px above the line: current. 20 px of body padding puts it 10 px below.
  const reader = alignment(start, "options", 80) + 10;

  await scrollTo(page, reader);
  await expectCurrent(page, "options", "before");

  const boxes = await page.evaluate(() => ({
    root: document.documentElement.getBoundingClientRect().height,
    content: getComputedStyle(document.body).height,
  }));

  await countScrolls(page);
  await out(page, "body-padding-20").click();
  await settle(page);
  expect(await scrolls(page)).toBe(0);
  // Neither observed element's content box changed: the root is fixed, and padding sits outside
  // the body's content box.
  expect(
    await page.evaluate(() => ({
      root: document.documentElement.getBoundingClientRect().height,
      content: getComputedStyle(document.body).height,
    })),
  ).toEqual(boxes);
  expect((await snapshot(page)).tops["options"]).toBeGreaterThan(81);
  await expectCurrent(page, "usage", "after the body's padding grew under a fixed root");
});

test("TC7 a viewport-only resize re-marks when the percentage padding crosses a heading", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await out(page, "padding-12.5%").click();
  await out(page, "fix-sizes").click();
  await settle(page);

  const start = await snapshot(page);
  // Options sits 110 px below the viewport top: under the 75 px line at 600 px, above the
  // 150 px line at 1200 px.
  const reader = start.tops["options"]! + start.scrollY - 110;

  await scrollTo(page, reader);
  await expectCurrent(page, "usage", "at 600 px");
  await countScrolls(page);
  await page.setViewportSize({ width: 1000, height: 1200 });
  await settle(page);
  expect(await scrolls(page)).toBe(0);
  expect((await snapshot(page)).scrollY).toBe(reader);
  await expectCurrent(page, "options", "at 1200 px");
});

const controlLinks = ["controls-i1", "controls-i2", "controls-t1", "controls-a1", "controls-child"];

async function expectControls(
  page: Page,
  current: string | null,
  marked: string[],
  label: string,
): Promise<void> {
  await expectRoot(page, { probe: "controls-probe", links: controlLinks, current, marked }, label);
}

test("TC8 adding, retargeting, replacing and removing links and linking a missing heading re-mark after their render while the viewport stays still; nested roots mark independently", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);
  const align: Record<string, number> = {};

  for (const id of headings) {
    align[id] = alignment(start, id, 80);
  }

  await scrollTo(page, align["options"]!);
  await expectCurrent(page, "options", "the article at Options");
  // The controls root links Install and Testing.
  await expectControls(page, "install", ["controls-i1"], "initial controls");

  const still = (await snapshot(page)).scrollY;

  // A link added in a child view to the heading at the line.
  await out(page, "child-mount").click();
  await frames(page);
  await expectControls(page, "options", ["controls-child"], "added child link");

  // Retargeted: the mark and the State follow its new heading.
  await out(page, "child-retarget-usage").click();
  await frames(page);
  await expectControls(page, "usage", ["controls-child"], "retargeted to Usage");
  await out(page, "child-retarget-styling").click();
  await frames(page);
  await expectControls(page, "install", ["controls-i1"], "retargeted to Styling, not passed");

  // A keyed link replaced by a new node for the same heading.
  const replaced = out(page, "controls-i1");

  await replaced.evaluate((element) => {
    (window as unknown as { tocReplaced: Element }).tocReplaced = element;
  });
  await out(page, "replace-install").click();
  await frames(page);
  await expect(out(page, "controls-i1")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as { tocReplaced: Element }).tocReplaced.isConnected,
    ),
  ).toBe(false);
  await expectControls(page, "install", ["controls-i2"], "replaced keyed link");

  // Removed: nothing the controls root links has passed the line any more.
  await out(page, "remove-install").click();
  await frames(page);
  await expectControls(page, null, [], "removed the Install link");

  // A link to a heading that doesn't exist yet is skipped until it exists and a trigger runs.
  await out(page, "link-appendix").click();
  await frames(page);
  await expectControls(page, null, [], "linked the missing Appendix");
  expect((await snapshot(page)).scrollY, "the viewport stayed still").toBe(still);
  await out(page, "append-appendix").click();
  await settle(page);
  await expectControls(page, null, [], "appended Appendix below the reader");

  const end = await snapshot(page);

  await scrollTo(page, end.maxScroll);
  await expectControls(page, "appendix", ["controls-a1"], "at the end with Appendix last");

  // Nested roots: each link and probe belongs to its nearest root.
  const nestedLinks = ["nested-usage", "nested-styling"];

  await scrollTo(page, align["options"]!);
  await expectCurrent(page, "options", "outer at Options");
  await expectRoot(
    page,
    { probe: "nested-probe", links: nestedLinks, current: "usage", marked: ["nested-usage"] },
    "nested at Options",
  );
  await out(page, "nested-toggle").click();
  await expect(out(page, "nested-toc")).toHaveCount(0);
  await frames(page);
  await expectCurrent(page, "options", "outer without the nested root");
  await out(page, "nested-toggle").click();
  await expect(out(page, "nested-toc")).toHaveCount(1);
  await frames(page);
  await expectRoot(
    page,
    { probe: "nested-probe", links: nestedLinks, current: "usage", marked: ["nested-usage"] },
    "nested remounted",
  );
  await scrollTo(page, align["styling"]!);
  await expectCurrent(page, "styling", "outer at Styling");
  await expectRoot(
    page,
    { probe: "nested-probe", links: nestedLinks, current: "styling", marked: ["nested-styling"] },
    "nested at Styling",
  );
});

test("TC8 a link outside any root fails through DI with NG0201, reported through the ErrorHandler", async ({
  page,
  drainIssues,
  runtimeErrors,
}, info) => {
  await fixture(page, "toc", info);
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  runtimeErrors.expectExactly([
    {
      description: "unrooted ogTocLink",
      // Firefox's console text is only "ERROR Error": the message is in the arguments.
      matches: (record) =>
        record.source === "console" &&
        record.text.startsWith("ERROR") &&
        /NG0201/.test(`${record.text}\n${JSON.stringify(record.arguments)}`),
    },
  ]);
  await out(page, "unrooted-toggle").click();
  await expect
    .poll(async () => {
      await drainIssues();

      return runtimeErrors.records.length;
    })
    .toBe(1);
  await expect(out(page, "unrooted-link")).toHaveCount(0);
});

test("TC9 composed links, replaced Options over decoy inputs and a composed root's State: marks follow the effective heading, which a runtime change moves", async ({
  page,
}, info) => {
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);
  const align: Record<string, number> = {};

  for (const id of headings) {
    align[id] = alignment(start, id, 80);
  }

  const factory = { probe: "factory-probe", links: ["factory-link"] };
  const existing = { probe: "existing-probe", links: ["existing-link"] };
  const composer = { probe: "composer-probe", links: ["composer-usage", "composer-styling"] };

  // Install and Usage are the decoys: neither counts for the factory or existing link.
  await scrollTo(page, align["install"]!);
  await expectRoot(page, { ...factory, current: null, marked: [] }, "factory at its decoy");
  await scrollTo(page, align["usage"]!);
  await expectRoot(page, { ...factory, current: null, marked: [] }, "factory past its decoy");
  await expectRoot(page, { ...existing, current: null, marked: [] }, "existing at its decoy");
  await expectRoot(
    page,
    { ...composer, current: "usage", marked: ["composer-usage"] },
    "composer at Usage",
  );
  await expect(out(page, "composer-ref-state")).toHaveText("usage");

  await scrollTo(page, align["options"]!);
  await expectRoot(page, { ...factory, current: "options", marked: ["factory-link"] }, "factory");
  await expectRoot(page, { ...existing, current: null, marked: [] }, "existing before Styling");

  await scrollTo(page, align["styling"]!);
  await expectRoot(page, { ...factory, current: "options", marked: ["factory-link"] }, "factory");
  await expectRoot(
    page,
    { ...existing, current: "styling", marked: ["existing-link"] },
    "existing",
  );
  await expectRoot(
    page,
    { ...composer, current: "styling", marked: ["composer-styling"] },
    "composer at Styling",
  );
  await expect(out(page, "composer-ref-state")).toHaveText("styling");

  // The factory's effective heading moves to Testing: its registration and its mark follow.
  await out(page, "factory-retarget").click();
  await frames(page);
  await expectRoot(page, { ...factory, current: null, marked: [] }, "factory retargeted");
  await scrollTo(page, align["testing"]!);
  await expectRoot(
    page,
    { ...factory, current: "testing", marked: ["factory-link"] },
    "factory at Testing",
  );
});

/** Tracks the window's active `scroll` and `resize` listeners from the first script on. */
async function trackWindowListeners(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const active: Record<string, Set<unknown>> = { scroll: new Set(), resize: new Set() };
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;

    (window as unknown as { tocListeners: Record<string, Set<unknown>> }).tocListeners = active;
    EventTarget.prototype.addEventListener = function (...args: Parameters<typeof add>) {
      const [type, listener] = args;
      const tracked = this === window && active[type] !== undefined && listener !== null;

      if (tracked) {
        active[type]!.add(listener);
      }

      return add.apply(this, args);
    };
    EventTarget.prototype.removeEventListener = function (...args: Parameters<typeof remove>) {
      const [type, listener] = args;

      if (this === window && active[type] !== undefined) {
        active[type]!.delete(listener);
      }

      return remove.apply(this, args);
    };
  });
}

/**
 * The window's active scroll and resize listeners, and the resize observers watching `<html>` and
 * `<body>`, each counted on its own.
 */
async function listeners(
  page: Page,
): Promise<{ scroll: number; resize: number; html: number; body: number }> {
  return page.evaluate(() => {
    const active = (window as unknown as { tocListeners: Record<string, Set<unknown>> })
      .tocListeners;
    let html = 0;
    let body = 0;

    for (const record of window.acceptanceObservation.observers) {
      if (record.kind !== "resize") {
        continue;
      }

      if (record.targets.includes(document.documentElement)) {
        html += 1;
      }

      if (record.targets.includes(document.body)) {
        body += 1;
      }
    }

    return { scroll: active["scroll"]!.size, resize: active["resize"]!.size, html, body };
  });
}

test("TC10 a destroyed link's registration is removed by identity, and a destroyed root's window listeners, its observer's html and body targets and its render effect are gone, so its retained State holds still", async ({
  page,
}, info) => {
  await trackWindowListeners(page);
  await fixture(page, "toc", info);
  await settle(page);

  const start = await snapshot(page);

  await scrollTo(page, alignment(start, "usage", 80) + 50);
  await expectControls(page, "install", ["controls-i1"], "registered");

  // The child link is retargeted to Install, beside the keyed Install link.
  await out(page, "child-mount").click();
  await frames(page);
  await expectControls(page, "install", ["controls-i1"], "child to Options, not passed");
  await out(page, "child-retarget-install").click();
  await frames(page);
  await expectControls(page, "install", ["controls-i1", "controls-child"], "both to Install");

  // Destroying its sibling removes only the sibling's registration.
  await out(page, "remove-install").click();
  await frames(page);
  await expect(out(page, "controls-i1")).toHaveCount(0);
  await expectControls(page, "install", ["controls-child"], "the retargeted survivor");
  // Retargeting the survivor away leaves nothing at Install: no registration of the destroyed
  // sibling remains to keep it current.
  await out(page, "child-retarget-styling").click();
  await frames(page);
  await expectControls(page, null, [], "the survivor at Styling, not passed");
  await out(page, "child-retarget-install").click();
  await frames(page);
  await expectControls(page, "install", ["controls-child"], "the survivor back at Install");

  // The page keeps the root's State past its destruction.
  await out(page, "retain-controls-state").click();
  await expect(out(page, "retained-state")).toHaveText("install");

  const before = await listeners(page);

  await out(page, "controls-unmount").click();
  await expect(out(page, "controls-toc")).toHaveCount(0);
  await frames(page);
  // Its links' registrations went with it; nothing measured them away.
  await expect(out(page, "retained-state")).toHaveText("install");

  const after = await listeners(page);

  expect(after).toEqual({
    scroll: before.scroll - 1,
    resize: before.resize - 1,
    html: before.html - 1,
    body: before.body - 1,
  });

  // Scrolling, resizing the viewport and resizing the body reach nothing of the destroyed root.
  await scrollTo(page, alignment(start, "options", 80));
  await page.setViewportSize({ width: 1000, height: 700 });
  await settle(page);
  await out(page, "insert-200").click();
  await settle(page);
  expect(await listeners(page)).toEqual(after);
  // A registration change in another root renders again: the destroyed root's render effect
  // is gone with it, so its State keeps what it held.
  await out(page, "nested-toggle").click();
  await expect(out(page, "nested-toc")).toHaveCount(0);
  await out(page, "nested-toggle").click();
  await expect(out(page, "nested-toc")).toHaveCount(1);
  await frames(page);
  await expect(out(page, "retained-state")).toHaveText("install");
  await expectCurrent(page, passed(await snapshot(page), 80), "the article root still measures");
});

/** Saves each element under its name on the window, for identity checks after hydration. */
async function saveNodes(page: Page, nodes: Record<string, Locator>): Promise<void> {
  for (const [name, locator] of Object.entries(nodes)) {
    await locator.evaluate((element, name) => {
      const saved = ((window as unknown as { tocNodes?: Record<string, Element> }).tocNodes ??= {});

      saved[name] = element;
    }, name);
  }
}

/** Whether the element is the node saved under `name`. */
async function sameNode(locator: Locator, name: string): Promise<boolean> {
  return locator.evaluate(
    (element, name) =>
      (window as unknown as { tocNodes: Record<string, Element> }).tocNodes[name] === element,
    name,
  );
}

async function blockMarks(
  page: Page,
  probe: string,
  links: string[],
): Promise<{ probe: string | null; marked: string[]; inconsistent: string[] }> {
  const state = await snapshot(page, { probe, links });

  return { probe: state.probe, marked: state.marked, inconsistent: state.inconsistent };
}

async function headingAlignment(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) => document.getElementById(id)!.getBoundingClientRect().top + window.scrollY - 80,
    id,
  );
}

/** Records every node added to or removed under the toc-block fixture until `takeFixtureMutations`. */
async function observeFixture(page: Page): Promise<void> {
  await page.evaluate(() => {
    const records: string[] = [];
    const host = document.querySelector("acceptance-toc-block-fixture");

    if (host === null) {
      throw new Error("Missing the toc-block fixture");
    }

    function consume(list: MutationRecord[]): void {
      for (const record of list) {
        let owner = "unknown";

        if (record.target instanceof Element) {
          owner = record.target.closest("[data-testid]")?.getAttribute("data-testid") ?? "fixture";
        }

        for (const node of record.addedNodes) {
          records.push(`added ${node.nodeName} under ${owner}`);
        }

        for (const node of record.removedNodes) {
          records.push(`removed ${node.nodeName} under ${owner}`);
        }
      }
    }

    const observer = new MutationObserver(consume);

    observer.observe(host, { childList: true, subtree: true });
    (window as unknown as { tocFixtureMutations: () => string[] }).tocFixtureMutations = () => {
      consume(observer.takeRecords());
      observer.disconnect();

      return records;
    };
  });
}

async function takeFixtureMutations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { tocFixtureMutations: () => string[] }).tocFixtureMutations(),
  );
}

test("TC11 links and roots in dormant blocks keep the server's unmarked nodes and mark the current heading once they hydrate, nested boundaries included; a heading in a dormant block counts; a plain href click under a hydrate-when block scrolls natively and marks once released; a RouterLink click held before its block hydrates navigates once and marks", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const splitLinks = ["split-alpha", "split-beta", "split-plain", "split-router"];
  const dormantLinks = ["dormant-alpha", "dormant-beta"];
  const innerLinks = ["inner-block-beta"];
  const headingLinks = ["heading-delta", "heading-epsilon"];
  const links = [...splitLinks, ...dormantLinks, ...innerLinks, ...headingLinks];
  const blocks = ["dormant-toc", "outer-block-toc", "epsilon-section"];
  const unmarked = { "aria-current": null, "data-current": null };
  let server: Record<string, ServerPart> = {};
  const serverStates: Record<string, string | null> = {};

  await fixture(page, "toc-block", info, async () => {
    for (const probe of ["split-probe", "heading-probe"]) {
      serverStates[probe] = await out(page, probe).getAttribute("data-state");
    }

    if (incremental) {
      server = await parts(page, links);
      // Every node the run will hydrate is watched from the server HTML on.
      await observeFixture(page);
    }
  });

  expect(serverStates).toEqual({ "split-probe": "null", "heading-probe": "null" });

  if (incremental) {
    for (const testId of links) {
      expect(server[testId], testId).toMatchObject(unmarked);
    }

    const nodes: Record<string, Locator> = {};

    for (const testId of [...links, ...blocks, "epsilon-heading"]) {
      nodes[testId] = out(page, testId);
    }

    await saveNodes(page, nodes);
  } else {
    // Without incremental hydration the blocks render on idle; then nothing more may change.
    for (const testId of [...splitLinks, ...blocks, ...innerLinks]) {
      await expect(out(page, testId)).toHaveAttribute("data-block-hydrated", "true");
    }

    await observeFixture(page);
  }

  // Beta, the second block's heading, is current at the reader's position.
  await scrollTo(page, (await headingAlignment(page, "beta")) + 10);

  if (incremental) {
    await expect(out(page, "split-beta")).not.toHaveAttribute("data-block-hydrated", /.*/);
    // No link of the split root has registered yet, so nothing is current there.
    expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
      probe: "null",
      marked: [],
      inconsistent: [],
    });
    expect(await parts(page, ["split-beta"])).toMatchObject({ "split-beta": unmarked });
  }

  // Hydrate the blocks in reverse order: Beta first, then Alpha.
  await out(page, "split-wake-beta").click();
  await expect(out(page, "split-beta")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
    probe: "beta",
    marked: ["split-beta"],
    inconsistent: [],
  });
  await out(page, "split-wake-alpha").click();
  await expect(out(page, "split-alpha")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
    probe: "beta",
    marked: ["split-beta"],
    inconsistent: [],
  });

  // The root in its own block marks nothing until it hydrates.
  if (incremental) {
    await expect(out(page, "dormant-toc")).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await blockMarks(page, "dormant-probe", dormantLinks)).toEqual({
      probe: "null",
      marked: [],
      inconsistent: [],
    });
  }

  await out(page, "dormant-wake").click();
  await expect(out(page, "dormant-toc")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "dormant-probe", dormantLinks)).toEqual({
    probe: "beta",
    marked: ["dormant-beta"],
    inconsistent: [],
  });

  // A root hydrated while its link's child block stays dormant: the link registers with that
  // root only once its own block hydrates.
  if (incremental) {
    await expect(out(page, "outer-block-toc")).not.toHaveAttribute("data-block-hydrated", /.*/);
  }

  await out(page, "outer-block-wake").click();
  await expect(out(page, "outer-block-toc")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);

  if (incremental) {
    await expect(out(page, "inner-block-beta")).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await blockMarks(page, "outer-block-probe", innerLinks)).toEqual({
      probe: "null",
      marked: [],
      inconsistent: [],
    });
  }

  await out(page, "inner-block-wake").click();
  await expect(out(page, "inner-block-beta")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "outer-block-probe", innerLinks)).toEqual({
    probe: "beta",
    marked: ["inner-block-beta"],
    inconsistent: [],
  });

  // A plain fragment link clicked while its `hydrate when` block is dormant: the browser scrolls
  // natively, and the mark follows once the route component releases the block.
  if (incremental) {
    await expect(out(page, "split-plain")).not.toHaveAttribute("data-block-hydrated", /.*/);
  }

  await out(page, "split-plain").click();
  await settle(page);
  await expect(page).toHaveURL(/#gamma$/);

  const landed = await page.evaluate(
    () => document.getElementById("gamma")!.getBoundingClientRect().top,
  );

  expect(Math.abs(landed - 80)).toBeLessThanOrEqual(1);

  if (incremental) {
    // Still dormant: the split root knows only Alpha and Beta, and the link keeps its server node.
    await expect(out(page, "split-plain")).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
      probe: "beta",
      marked: ["split-beta"],
      inconsistent: [],
    });
  }

  await out(page, "hydrate-plain").click();
  await expect(out(page, "split-plain")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
    probe: "gamma",
    marked: ["split-plain"],
    inconsistent: [],
  });

  // A RouterLink fragment link clicked before its block hydrates navigates once.
  if (incremental) {
    await expect(out(page, "split-router")).not.toHaveAttribute("data-block-hydrated", /.*/);
  }

  const navigations = Number(await out(page, "block-navigations").textContent());

  await out(page, "split-router").click();
  await expect(page).toHaveURL(/\/toc-block#delta$/);
  await expect(out(page, "block-navigations")).toHaveText(String(navigations + 1));
  await settle(page);
  expect(await blockMarks(page, "split-probe", splitLinks)).toEqual({
    probe: "delta",
    marked: ["split-router"],
    inconsistent: [],
  });
  await frames(page);
  await expect(out(page, "block-navigations")).toHaveText(String(navigations + 1));

  // A heading laid out by the server in a dormant block of the article counts for a live root.
  if (incremental) {
    await expect(out(page, "epsilon-section")).not.toHaveAttribute("data-block-hydrated", /.*/);
  }

  await scrollTo(page, (await headingAlignment(page, "epsilon")) + 10);
  expect(await blockMarks(page, "heading-probe", headingLinks)).toEqual({
    probe: "epsilon",
    marked: ["heading-epsilon"],
    inconsistent: [],
  });
  await out(page, "epsilon-wake").click();
  await expect(out(page, "epsilon-section")).toHaveAttribute("data-block-hydrated", "true");
  await frames(page);
  expect(await blockMarks(page, "heading-probe", headingLinks)).toEqual({
    probe: "epsilon",
    marked: ["heading-epsilon"],
    inconsistent: [],
  });

  // Every hydration kept the server's nodes: none added or removed at any point of the run.
  expect(await takeFixtureMutations(page)).toEqual([]);

  if (incremental) {
    for (const testId of [...links, ...blocks, "epsilon-heading"]) {
      expect(await sameNode(out(page, testId), testId), testId).toBe(true);
    }
  }
});
