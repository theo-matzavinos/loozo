import type { Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import type { ErrorExpectation } from "./contract-test.js";
import { bootstrapHeld, fixture } from "./observation.js";

// Splitter (section 53, SR). SR2 is splitter-checks.mjs; SR1's Node half is ssr-checks.mjs and
// its package, type and documentation half the P/D gates.

type Attributes = Record<string, string | null>;

type Flag =
  | "rtl"
  | "outerDisabled"
  | "latePanel"
  | "lateFirstRemoved"
  | "lateHandleRemoved"
  | "threeRemoved"
  | "roundAfter"
  | "twinsAfter";

type Root = "workspace" | "nested" | "three" | "late" | "round" | "twins" | "bare" | "coarse";

/** The fixture as `window.splitterFixture` exposes it; only the members the cases call. */
interface SplitterFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  readonly layouts: Record<Exclude<Root, "coarse">, { set(value: Record<string, number>): void }>;
  readonly history: Record<Root, () => readonly string[]>;
  readonly commits: Record<Root, () => readonly string[]>;
  readonly appRef: { tick(): void };
  reaction: ((root: Root, layout: Record<string, number>) => void) | null;
  readonly threeRoot: () =>
    | {
        readonly state: {
          readonly layoutCommit: {
            subscribe(observer: {
              next: (layout: Record<string, number>) => void;
              complete: () => void;
            }): unknown;
          };
        };
      }
    | undefined;
  readonly saves: () => readonly string[];
  readonly coarseSettings: {
    allowCollapse: boolean;
    throws: "never" | "collapse" | "always";
    beforeThrow: (() => void) | null;
    beforeEqual: (() => void) | null;
  };
  readonly coarse: { set(value: Record<string, number>): void };
}

/** What the State subscribers in SR13 saw, on `window.splitterStateEvents`. */
interface StateEventsWindow {
  splitterStateEvents: string[];
  /** Each `next`'s payload, as JSON. */
  splitterStatePayloads: string[];
}

interface SplitterWindow {
  readonly splitterFixture: SplitterFixture;
}

const names = [
  "id",
  "style",
  "role",
  "tabindex",
  "inert",
  "aria-orientation",
  "aria-valuenow",
  "aria-valuemin",
  "aria-valuemax",
  "aria-controls",
  "aria-disabled",
  "data-orientation",
  "data-collapsed",
  "data-disabled",
  "data-dragging",
];

const parts = [
  "workspace",
  "sidebar",
  "outer",
  "content",
  "editor",
  "inner",
  "terminal",
  "a",
  "h1",
  "b",
  "h2",
  "c",
  "late-first",
  "late-handle",
];

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function attributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

/** Every part's attributes and border box, keyed by test ID. */
async function snapshot(page: Page): Promise<Record<string, Attributes & { box: string }>> {
  const result: Record<string, Attributes & { box: string }> = {};

  for (const id of parts) {
    const locator = out(page, id);
    const box = await locator.evaluate((element) => {
      const rect = element.getBoundingClientRect();

      return [rect.x, rect.y, rect.width, rect.height].map((value) => value.toFixed(2)).join(" ");
    });

    result[id] = { ...(await attributes(locator)), box };
  }

  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The coarse layout's rejection, thrown out of a listener and reported from `source`. Firefox's
 * console text is only "ERROR Error": the message is in the arguments.
 */
function rejectedWrite(source: "pageerror" | "console"): ErrorExpectation {
  const rejection = "The coarse layout rejects this write";

  return {
    description: `the coarse layout's rejection, as a ${source}`,
    matches: (record) =>
      record.source === source &&
      (record.text.includes(rejection) ||
        (record.arguments ?? []).some(
          (argument) =>
            isRecord(argument) &&
            typeof argument.message === "string" &&
            argument.message.includes(rejection),
        )),
  };
}

/** Sets what the coarse root's layout signal throws on. */
async function setCoarseThrows(page: Page, throws: "never" | "collapse" | "always"): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as SplitterWindow).splitterFixture.coarseSettings.throws = value;
  }, throws);
}

async function setFlag(page: Page, flag: Flag, value: boolean): Promise<void> {
  await page.evaluate(
    ([flag, value]) => {
      (window as unknown as SplitterWindow).splitterFixture.flags[flag].set(value);
    },
    [flag, value] as const,
  );
}

for (const width of [1280, 800]) {
  test(`SR1 server HTML at ${width} px renders every panel's size, collapse and ID and every Handle's separator semantics from its sibling panels; eager and incremental hydration keep the nodes, attributes and boxes`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });

    let server: Awaited<ReturnType<typeof snapshot>> = {};

    await fixture(page, "splitter", info, async () => {
      server = await snapshot(page);
    });

    const none = Object.fromEntries(names.map((name) => [name, null]));
    const sidebarId = server["sidebar"]?.id ?? null;
    const terminalId = server["terminal"]?.id ?? null;

    expect(sidebarId).toMatch(/^og-splitter-panel-s\d+$/);
    expect(server["workspace"]).toMatchObject({ ...none, "data-orientation": "horizontal" });
    expect(server["sidebar"]).toMatchObject({
      ...none,
      id: sidebarId,
      style: "--og-splitter-size: 25;",
    });
    expect(server["content"]).toMatchObject({
      style: "--og-splitter-size: 75;",
      "data-orientation": "vertical",
    });
    expect(server["outer"]).toMatchObject({
      ...none,
      role: "separator",
      tabindex: "0",
      "aria-orientation": "vertical",
      "aria-valuenow": "25",
      "aria-valuemin": "0",
      "aria-valuemax": "40",
      "aria-controls": sidebarId,
    });
    expect(server["inner"]).toMatchObject({
      ...none,
      role: "separator",
      tabindex: "0",
      "aria-orientation": "horizontal",
      "aria-valuenow": "30",
      "aria-valuemin": "0",
      "aria-valuemax": "60",
      "aria-controls": terminalId,
    });
    expect(server["h1"]).toMatchObject({
      "aria-valuenow": "25",
      "aria-valuemin": "10",
      "aria-valuemax": "30",
    });
    expect(server["h2"]).toMatchObject({
      "aria-valuenow": "45",
      "aria-valuemin": "40",
      "aria-valuemax": "55",
    });
    expect(server["late-handle"]).toMatchObject({
      ...none,
      role: "separator",
      tabindex: "-1",
      "aria-orientation": "vertical",
    });

    // The panel space: the root's width less the 8 px Handle.
    const outerSpace = Number(server["workspace"]?.box.split(" ")[2]) - 8;

    expect(outerSpace).toBeLessThan(width);

    expect(Number(server["sidebar"]?.box.split(" ")[2])).toBeCloseTo(outerSpace * 0.25, 1);
    expect(Number(server["content"]?.box.split(" ")[2])).toBeCloseTo(outerSpace * 0.75, 1);

    // The nested vertical root shares its height less the 8 px Handle: 70 editor, 30 terminal.
    const innerSpace = Number(server["content"]?.box.split(" ")[3]) - 8;

    expect(Number(server["editor"]?.box.split(" ")[3])).toBeCloseTo(innerSpace * 0.7, 1);
    expect(Number(server["terminal"]?.box.split(" ")[3])).toBeCloseTo(innerSpace * 0.3, 1);
    expect(await snapshot(page)).toEqual(server);
  });
}

for (const [query, sidebar] of [
  ["saved", 30],
  ["collapsed", 0],
] as const) {
  test(`SR1 server HTML of a ${query} layout bound before the first render renders it, collapse and inert included, and eager and incremental hydration keep it`, async ({
    page,
  }, info) => {
    let server: Awaited<ReturnType<typeof snapshot>> = {};

    await fixture(page, `splitter?${query}`, info, async () => {
      server = await snapshot(page);
    });

    const collapsed = sidebar === 0 ? "" : null;

    expect(server["sidebar"]).toMatchObject({
      style: `--og-splitter-size: ${sidebar};`,
      "data-collapsed": collapsed,
      inert: collapsed,
    });
    expect(server["content"]).toMatchObject({ style: `--og-splitter-size: ${100 - sidebar};` });
    expect(server["outer"]).toMatchObject({
      tabindex: "0",
      "aria-valuenow": String(sidebar),
      "aria-valuemin": "0",
      "aria-valuemax": "40",
    });

    const outerSpace = Number(server["workspace"]?.box.split(" ")[2]) - 8;

    expect(Number(server["sidebar"]?.box.split(" ")[2])).toBeCloseTo(
      (outerSpace * sidebar) / 100,
      1,
    );
    expect(await snapshot(page)).toEqual(server);
  });
}

test("SR3 a Handle pairs only with registered sibling panels of its root: one added later pairs it, and so do both added around a Handle with no element beside it, and a repeated End at a fractional bound writes once; a panel size that isn't a number renders 0 and inert, stays in State, and its Handle announces a fixed range at it; disabling drops the tab stop and keeps the values", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  const late = out(page, "late-handle");

  await expect(late).toHaveAttribute("tabindex", "-1");
  await expect(late).not.toHaveAttribute("aria-valuenow");
  await setFlag(page, "latePanel", true);
  await expect(late).toHaveAttribute("tabindex", "0");
  await expect(late).toHaveAttribute("aria-valuenow", "50");
  await expect(late).toHaveAttribute("aria-valuemin", "0");
  await expect(late).toHaveAttribute("aria-valuemax", "99.8");
  await expect(late).toHaveAttribute("aria-controls", /^og-splitter-panel-/);
  // End gives the peer its min 0.2, which 100 − 99.8, 0.20000000000000284, is within the
  // tolerance of; End again keeps the first panel's size, so it writes nothing.
  await late.focus();
  await page.keyboard.press("End");
  await expect(late).toHaveAttribute("aria-valuenow", "99.8");
  expect(await dispatchKey(late, "End")).toBe(true);
  expect(await history(page, "late")).toEqual(["first:99.8 second:0.2"]);
  await setFlag(page, "latePanel", false);
  await expect(late).toHaveAttribute("tabindex", "-1");
  await expect(late).not.toHaveAttribute("aria-controls");

  // With its first panel removed too, the Handle renders with no element on either side; both
  // panels mounting around it pair it.
  await setFlag(page, "lateFirstRemoved", true);
  await expect(out(page, "late-first")).toHaveCount(0);
  await expect(late).toHaveAttribute("tabindex", "-1");
  await setFlag(page, "lateFirstRemoved", false);
  await setFlag(page, "latePanel", true);
  await expect(late).toHaveAttribute("tabindex", "0");
  await expect(late).toHaveAttribute("aria-valuenow", "99.8");
  await setFlag(page, "latePanel", false);

  // A size that isn't a number renders 0 and is kept in State; its Handle stays a valid
  // separator at that size and reaches nothing.
  const invalid = out(page, "invalid-handle");

  await expect(out(page, "invalid-p")).toHaveAttribute("style", "--og-splitter-size: 0;");
  await expect(out(page, "invalid-p")).toHaveAttribute("inert", "");

  // A negative size of yours renders as 0, so the panel is empty where it is inert.
  const b1 = out(page, "b1");

  await setLayout(page, "bare", { b1: -5, b2: 105 });
  await expect(b1).toHaveAttribute("style", "--og-splitter-size: 0;");
  await expect(b1).toHaveAttribute("inert", "");
  expect(await width(b1)).toBe(0);
  // The Handle announces the size as it renders.
  await expect(out(page, "bare-handle")).toHaveAttribute("aria-valuenow", "0");
  await expect(out(page, "bare-handle")).toHaveAttribute("aria-valuemin", "0");
  await expect(out(page, "invalid-state")).toHaveText("p:NaN q:50");
  await expect(invalid).toHaveAttribute("tabindex", "0");
  await expect(invalid).toHaveAttribute("aria-valuenow", "0");
  await expect(invalid).toHaveAttribute("aria-valuemin", "0");
  await expect(invalid).toHaveAttribute("aria-valuemax", "0");

  const outer = out(page, "outer");

  await setFlag(page, "outerDisabled", true);
  await expect(outer).not.toHaveAttribute("tabindex");
  await expect(outer).toHaveAttribute("aria-disabled", "true");
  await expect(outer).toHaveAttribute("data-disabled", "");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
});

async function setLayout(
  page: Page,
  root: Exclude<Root, "coarse">,
  layout: Record<string, number>,
): Promise<void> {
  await page.evaluate(
    ([root, layout]) => {
      (window as unknown as SplitterWindow).splitterFixture.layouts[root].set(layout);
    },
    [root, layout] as const,
  );
}

async function history(page: Page, root: Root): Promise<readonly string[]> {
  return page.evaluate(
    (root) => (window as unknown as SplitterWindow).splitterFixture.history[root](),
    root,
  );
}

interface Modifiers {
  readonly repeat?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

async function commits(page: Page, root: Root): Promise<readonly string[]> {
  return page.evaluate(
    (root) => (window as unknown as SplitterWindow).splitterFixture.commits[root](),
    root,
  );
}

/** Dispatches a synthetic keydown on the part and returns whether its default was prevented. */
async function dispatchKey(
  locator: Locator,
  key: string,
  modifiers: Modifiers = {},
): Promise<boolean> {
  return locator.evaluate(
    (element, init) =>
      !element.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
      ),
    { key, ...modifiers },
  );
}

test("SR4 the axis arrows move a Handle's line by the keyboard step, physically in a right-to-left root; Home and End reach the primary panel's lowest and highest sizes, a collapse included; with primary after, the panel after moves; handled keys prevent their default even at a bound, while off-axis arrows, modified keys, an already prevented key and a disabled Handle do nothing; a default panel at 0 is inert though not collapsed", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  const outer = out(page, "outer");
  const sidebar = out(page, "sidebar");

  await outer.focus();
  await page.keyboard.press("ArrowRight");
  await expect(outer).toHaveAttribute("aria-valuenow", "30");
  await expect(sidebar).toHaveAttribute("style", "--og-splitter-size: 30;");
  expect(await history(page, "workspace")).toEqual(["content:70 sidebar:30"]);
  await page.keyboard.press("ArrowLeft");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  await page.keyboard.press("End");
  await expect(outer).toHaveAttribute("aria-valuenow", "40");
  await page.keyboard.press("Home");
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await expect(sidebar).toHaveAttribute("data-collapsed", "");
  await expect(sidebar).toHaveAttribute("inert", "");
  await expect(outer).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(outer).toHaveAttribute("aria-valuenow", "15");
  await expect(sidebar).not.toHaveAttribute("inert");
  expect(await history(page, "workspace")).toEqual([
    "content:70 sidebar:30",
    "content:75 sidebar:25",
    "content:60 sidebar:40",
    "content:100 sidebar:0",
    "content:85 sidebar:15",
  ]);
  // Each key that wrote committed once, the layout it wrote.
  expect(await commits(page, "workspace")).toEqual(await history(page, "workspace"));

  // Off-axis, modified and already prevented keys are left alone; a bound key is still handled.
  expect(await dispatchKey(outer, "ArrowUp")).toBe(false);
  expect(await dispatchKey(outer, "ArrowRight", { shiftKey: true })).toBe(false);
  expect(await dispatchKey(outer, "ArrowRight", { altKey: true })).toBe(false);
  expect(await dispatchKey(outer, "ArrowRight", { ctrlKey: true })).toBe(false);
  expect(await dispatchKey(outer, "ArrowRight", { metaKey: true })).toBe(false);
  await outer.evaluate((element) => {
    element.addEventListener("keydown", (event) => event.preventDefault(), {
      capture: true,
      once: true,
    });
  });
  expect(await dispatchKey(outer, "ArrowRight")).toBe(true);
  await expect(outer).toHaveAttribute("aria-valuenow", "15");

  const h1 = out(page, "h1");

  await h1.focus();
  await page.keyboard.press("End");
  await expect(h1).toHaveAttribute("aria-valuenow", "30");
  expect(await dispatchKey(h1, "End")).toBe(true);
  expect(await dispatchKey(h1, "ArrowRight")).toBe(true);
  expect(await history(page, "three")).toEqual(["a:30 b:40 c:30"]);
  expect(await commits(page, "three")).toEqual(["a:30 b:40 c:30"]);

  // End reaches the peer's collapse point and collapses it, from an expanded 0.3 to its collapsed
  // 0.2; End again writes nothing.
  const round = out(page, "round-handle");
  const r2 = out(page, "r2");

  await setLayout(page, "round", { r1: 99.7, r2: 0.3 });
  await expect(r2).not.toHaveAttribute("data-collapsed");
  await round.focus();
  await page.keyboard.press("End");
  await expect(r2).toHaveAttribute("data-collapsed", "");
  expect(await dispatchKey(round, "End")).toBe(true);
  expect(await history(page, "round")).toEqual(["r1:99.8 r2:0.2"]);
  expect(await commits(page, "round")).toEqual(["r1:99.8 r2:0.2"]);

  // The inner root is vertical and its Handle's primary panel is the terminal, after it.
  const inner = out(page, "inner");

  await inner.focus();
  expect(await dispatchKey(inner, "ArrowRight")).toBe(false);
  await page.keyboard.press("ArrowDown");
  await expect(inner).toHaveAttribute("aria-valuenow", "25");
  await expect(out(page, "editor")).toHaveAttribute("style", "--og-splitter-size: 75;");
  await page.keyboard.press("Home");
  await expect(inner).toHaveAttribute("aria-valuenow", "0");
  expect(await history(page, "nested")).toEqual(["editor:75 terminal:25", "editor:100 terminal:0"]);
  expect(await history(page, "workspace")).toHaveLength(5);

  // Right to left: the sidebar sits on the right, so ArrowRight moves the line right and shrinks it.
  await setFlag(page, "rtl", true);
  await expect(out(page, "workspace")).toHaveAttribute("dir", "rtl");
  await page.evaluate(() => {
    (window as unknown as SplitterWindow).splitterFixture.layouts.workspace.set({});
  });
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  await outer.focus();
  await page.keyboard.press("ArrowRight");
  await expect(outer).toHaveAttribute("aria-valuenow", "20");
  await page.keyboard.press("ArrowLeft");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");

  await setFlag(page, "outerDisabled", true);
  await expect(outer).toHaveAttribute("aria-disabled", "true");
  expect(await dispatchKey(outer, "ArrowLeft")).toBe(false);
  await expect(outer).toHaveAttribute("aria-valuenow", "25");

  // Two default panels, min 0 and not collapsible: a panel at 0 is inert though not collapsed, so
  // Tab skips its button, and it isn't once it grows again.
  const bare = out(page, "bare-handle");
  const b1 = out(page, "b1");
  const b2 = out(page, "b2");

  await bare.focus();
  await page.keyboard.press("Home");
  await expect(bare).toHaveAttribute("aria-valuenow", "0");
  await expect(b1).toHaveAttribute("style", "--og-splitter-size: 0;");
  await expect(b1).toHaveAttribute("inert", "");
  await expect(b1).not.toHaveAttribute("data-collapsed");
  await expect(b2).not.toHaveAttribute("inert");
  await page.keyboard.press("Shift+Tab");
  await expect(out(page, "b1-button")).not.toBeFocused();
  await bare.focus();
  await page.keyboard.press("End");
  await expect(bare).toHaveAttribute("aria-valuenow", "100");
  await expect(b1).not.toHaveAttribute("inert");
  await expect(b2).toHaveAttribute("inert", "");
  await page.keyboard.press("Tab");
  await expect(out(page, "b2-button")).not.toBeFocused();
  await bare.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(out(page, "b1-button")).toBeFocused();
  expect(await commits(page, "bare")).toEqual(["b1:0 b2:100", "b1:100 b2:0"]);
});

/**
 * Loads the fixture with bootstrap held and runs `before` while it is still the server's: under
 * eager hydration before the application bootstraps, under incremental hydration once the shell
 * attached with the fixture's block still dormant and every later script request held, so only
 * `before` can request the block. Then lets hydration finish without the attach click.
 */
async function hydrateAfter(
  page: Page,
  info: TestInfo,
  before: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const host = page.locator("acceptance-splitter-fixture");
  const release = await bootstrapHeld(page, "/splitter", info);
  let releaseChunks = (): void => {};
  let chunkHeld = false;

  try {
    if (incremental) {
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

      const gate = new Promise<void>((resolve) => {
        releaseChunks = resolve;
      });

      await page.route("**/*", async (route) => {
        if (route.request().resourceType() !== "script") {
          await route.fallback();

          return;
        }

        chunkHeld = true;
        await gate;
        await route.continue();
      });
    }

    await expect(host).not.toHaveAttribute("data-client-rendered", /.*/);
    expect(chunkHeld).toBe(false);
    await before();

    if (incremental) {
      await expect.poll(() => chunkHeld, "the key requested the block's chunk").toBe(true);
      await expect(host).not.toHaveAttribute("data-client-rendered", /.*/);
    }
  } finally {
    releaseChunks();
    release();
  }

  await expect(host).toHaveAttribute("data-client-rendered", "true");
}

test("SR5 an arrow key pressed on a server-rendered Handle before hydration applies once when it hydrates: eager before bootstrap, incremental after the shell attached, where the key alone requests the block", async ({
  page,
}, info) => {
  await hydrateAfter(page, info, async () => {
    await out(page, "outer").focus();
    await page.keyboard.press("ArrowRight");
  });

  await expect(out(page, "outer")).toHaveAttribute("aria-valuenow", "30");
  expect(await history(page, "workspace")).toEqual(["content:70 sidebar:30"]);
  expect(await commits(page, "workspace")).toEqual(["content:70 sidebar:30"]);
  await expect(out(page, "outer")).toBeFocused();
});

/** The center of a part, in client pixels. */
async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error("The part has no box.");
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function width(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().width);
}

async function height(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().height);
}

async function valueNow(locator: Locator): Promise<number> {
  return Number(await locator.getAttribute("aria-valuenow"));
}

test("SR6 dragging a Handle moves its line with the pointer through its pair's own pixels, from where it was pressed, writing once per move and committing once at release, also away from the Handle; it focuses the Handle, selects no text and marks the root and Handle while live; past halfway to its collapse point a collapsible panel collapses; the vertical inner Handle and a right-to-left row map the pointer to the panel that moves; a drag back to the press point restores the press sizes, or the bound a write snaps one of them to, and from press sizes outside the reach the nearest reachable ones", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  const workspace = out(page, "workspace");
  const outer = out(page, "outer");
  const sidebar = out(page, "sidebar");
  // The panel space: the sidebar and content panels' widths, the pair this Handle resizes.
  const pixels = (await width(sidebar)) + (await width(out(page, "content")));
  const start = await center(outer);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expect(outer).toBeFocused();
  await expect(workspace).toHaveAttribute("data-dragging", "");
  await expect(outer).toHaveAttribute("data-dragging", "");
  expect(await history(page, "workspace")).toEqual([]);
  await page.mouse.move(start.x + 100, start.y, { steps: 4 });
  expect(await valueNow(outer)).toBeCloseTo(25 + (100 * 100) / pixels, 6);
  expect(await width(sidebar)).toBeCloseTo((pixels * 25) / 100 + 100, 1);
  expect(await history(page, "workspace")).toHaveLength(4);
  expect(await commits(page, "workspace")).toEqual([]);
  // Back to the press point: the sizes it was pressed at.
  await page.mouse.move(start.x, start.y);
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  // Released away from the Handle, the capture still delivers the release to it.
  const away = { x: start.x + 60, y: start.y + 250 };

  await page.mouse.move(away.x, away.y);
  expect(
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("role"), away),
  ).not.toBe("separator");
  await page.mouse.up();
  await expect(workspace).not.toHaveAttribute("data-dragging");
  await expect(outer).not.toHaveAttribute("data-dragging");

  const released = await history(page, "workspace");

  expect(released).toHaveLength(6);
  expect(await commits(page, "workspace")).toEqual([released.at(-1)]);
  expect(await page.evaluate(() => String(getSelection()))).toBe("");

  // Past halfway between the collapse point 0 and the minimum of 15, 7.5, the sidebar collapses.
  const here = await center(outer);
  const pressed = await valueNow(outer);
  const toSize = (size: number): number => here.x + ((size - pressed) * pixels) / 100;

  await page.mouse.move(here.x, here.y);
  await page.mouse.down();
  await page.mouse.move(toSize(8), here.y);
  await expect(outer).toHaveAttribute("aria-valuenow", "15");
  await page.mouse.move(toSize(7), here.y);
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await expect(sidebar).toHaveAttribute("inert", "");
  await page.mouse.up();
  expect(await commits(page, "workspace")).toEqual([released.at(-1), "content:100 sidebar:0"]);

  // The inner root is vertical; its primary panel is the terminal, after the Handle.
  const inner = out(page, "inner");
  const terminal = out(page, "terminal");
  const innerPixels = (await height(out(page, "editor"))) + (await height(terminal));
  const innerStart = await center(inner);

  await page.mouse.move(innerStart.x, innerStart.y);
  await page.mouse.down();
  await page.mouse.move(innerStart.x, innerStart.y + 40);
  await page.mouse.up();
  expect(await valueNow(inner)).toBeCloseTo(30 - (40 * 100) / innerPixels, 6);
  expect(await commits(page, "nested")).toHaveLength(1);

  // With primary after, a drag back to the press point restores the press sizes exactly: the
  // collapsed 0.2 after the Handle, not 100 − 99.8, which would reopen it.
  await setFlag(page, "roundAfter", true);

  const round = out(page, "round-handle");
  const r2 = out(page, "r2");

  await expect(round).toHaveAttribute("aria-controls", (await r2.getAttribute("id")) ?? "");
  await expect(r2).toHaveAttribute("data-collapsed", "");

  const roundStart = await center(round);

  await page.mouse.move(roundStart.x, roundStart.y);
  await page.mouse.down();
  await page.mouse.move(roundStart.x - 40, roundStart.y);
  await expect(r2).not.toHaveAttribute("data-collapsed");
  await page.mouse.move(roundStart.x, roundStart.y);
  await expect(r2).toHaveAttribute("data-collapsed", "");
  await page.mouse.up();
  expect((await history(page, "round")).at(-1)).toBe("r1:99.8 r2:0.2");
  expect(await commits(page, "round")).toEqual(["r1:99.8 r2:0.2"]);

  // The same with primary before and a peer the total doesn't reconstruct: 64.01 + 35.99 − 64.01
  // is 35.989999999999995, and the drag back restores 35.99.
  await setFlag(page, "roundAfter", false);

  // Two collapsible panels whose minimums leave no expanded pair: a drag from one collapse point
  // to the exact middle ties the two, and the tie takes the one whose panel before the Handle is
  // smaller, with the primary panel on either side of the Handle.
  const twins = out(page, "twins-handle");

  for (const after of [false, true]) {
    await setFlag(page, "twinsAfter", after);
    await setLayout(page, "twins", { t1: 100, t2: 0 });
    // The first run leaves aria-valuenow 0, as the reset does under an after primary, so wait
    // for the reset's own geometry and primary.
    await expect(out(page, "t1")).toHaveAttribute("style", "--og-splitter-size: 100;");
    await expect(twins).toHaveAttribute(
      "aria-controls",
      (await out(page, after ? "t2" : "t1").getAttribute("id")) ?? "",
    );
    await expect(twins).toHaveAttribute("aria-valuenow", after ? "0" : "100");

    const twinsStart = await center(twins);
    const pixels = await out(page, "twins").evaluate(
      (root) => root.getBoundingClientRect().width - 8,
    );

    expect(pixels % 2).toBe(0);
    await page.mouse.move(twinsStart.x, twinsStart.y);
    await page.mouse.down();
    await page.mouse.move(twinsStart.x - pixels / 2, twinsStart.y);
    await page.mouse.up();
    await expect(twins).toHaveAttribute("aria-valuenow", after ? "100" : "0");
    expect(await history(page, "twins")).toEqual(
      after ? ["t1:0 t2:100", "t1:0 t2:100"] : ["t1:0 t2:100"],
    );
    expect(await commits(page, "twins")).toEqual(
      after ? ["t1:0 t2:100", "t1:0 t2:100"] : ["t1:0 t2:100"],
    );
  }

  await setFlag(page, "twinsAfter", false);
  await setLayout(page, "round", { r1: 64.01, r2: 35.99 });
  await expect(round).toHaveAttribute("aria-valuenow", "64.01");

  const fractional = await center(round);

  await page.mouse.move(fractional.x, fractional.y);
  await page.mouse.down();
  await page.mouse.move(fractional.x + 30, fractional.y);
  await page.mouse.move(fractional.x, fractional.y);
  await page.mouse.up();
  expect((await history(page, "round")).at(-1)).toBe("r1:64.01 r2:35.99");

  // A peer pressed within the tolerance of its min isn't restored as it was: the drag back writes
  // the min, as any write would, and A takes the rest of the pair's total.
  const h1 = out(page, "h1");

  await setLayout(page, "three", { a: 30, b: 40.0000000002, c: 30 });
  await expect(h1).toHaveAttribute("aria-valuenow", "30");

  const nearMin = await center(h1);

  await page.mouse.move(nearMin.x, nearMin.y);
  await page.mouse.down();
  await page.mouse.move(nearMin.x - 30, nearMin.y);
  await page.mouse.move(nearMin.x, nearMin.y);
  await page.mouse.up();
  expect((await history(page, "three")).at(-1)).toBe(`a:${30 + 40.0000000002 - 40} b:40 c:30`);
  expect((await commits(page, "three")).at(-1)).toBe(`a:${30 + 40.0000000002 - 40} b:40 c:30`);

  // With the sidebar at its own max 40 and the content within the tolerance of its min 30, the
  // drag back gets the sidebar's 40 from the solver, so the rendered state matches the press; it
  // still writes the content's min rather than restoring 30.0000000002.
  await setLayout(page, "workspace", { sidebar: 40, content: 30.0000000002 });
  await expect(outer).toHaveAttribute("aria-valuenow", "40");

  const atMax = await center(outer);

  await page.mouse.move(atMax.x, atMax.y);
  await page.mouse.down();
  await page.mouse.move(atMax.x - 30, atMax.y);
  await page.mouse.move(atMax.x, atMax.y);
  await page.mouse.up();
  expect((await history(page, "workspace")).at(-1)).toBe("content:30 sidebar:40");
  expect((await commits(page, "workspace")).at(-1)).toBe("content:30 sidebar:40");

  // Press sizes outside the reach aren't restored either (review-4 F5): B pressed at
  // 39.9999999985, 1.5e-9 below its min 40, beyond the tolerance. The drag back stops where B
  // is at its min.
  await setLayout(page, "three", { a: 30, b: 39.9999999985, c: 30 });
  await expect(h1).toHaveAttribute("aria-valuenow", "30");

  const outsideMin = await center(h1);

  await page.mouse.move(outsideMin.x, outsideMin.y);
  await page.mouse.down();
  await page.mouse.move(outsideMin.x - 30, outsideMin.y);
  await page.mouse.move(outsideMin.x, outsideMin.y);
  await page.mouse.up();
  expect((await history(page, "three")).at(-1)).toBe(`a:${30 + 39.9999999985 - 40} b:40 c:30`);

  // Right to left: the sidebar sits on the right, so a drag to the right shrinks it.
  await setFlag(page, "rtl", true);
  await expect(out(page, "workspace")).toHaveAttribute("dir", "rtl");
  await page.evaluate(() => {
    (window as unknown as SplitterWindow).splitterFixture.layouts.workspace.set({});
  });
  await expect(outer).toHaveAttribute("aria-valuenow", "25");

  const rtlStart = await center(outer);

  await page.mouse.move(rtlStart.x, rtlStart.y);
  await page.mouse.down();
  await page.mouse.move(rtlStart.x + 40, rtlStart.y);
  await page.mouse.up();
  expect(await valueNow(outer)).toBeCloseTo(25 - (40 * 100) / pixels, 6);

  // At a second viewport width the same drag maps the pointer through the pair's new pixels.
  await setFlag(page, "rtl", false);
  await expect(out(page, "workspace")).not.toHaveAttribute("dir");
  await page.evaluate(() => {
    (window as unknown as SplitterWindow).splitterFixture.layouts.workspace.set({});
  });
  await page.setViewportSize({ width: 800, height: page.viewportSize()?.height ?? 720 });
  await expect(outer).toHaveAttribute("aria-valuenow", "25");

  const narrowPixels = (await width(sidebar)) + (await width(out(page, "content")));
  const narrowStart = await center(outer);

  expect(narrowPixels).toBeLessThan(pixels - 100);
  await page.mouse.move(narrowStart.x, narrowStart.y);
  await page.mouse.down();
  await page.mouse.move(narrowStart.x + 60, narrowStart.y, { steps: 3 });
  expect(await valueNow(outer)).toBeCloseTo(25 + (60 * 100) / narrowPixels, 6);
  expect(await width(sidebar)).toBeCloseTo((narrowPixels * 25) / 100 + 60, 1);
  await page.mouse.up();
});

test("SR7 a drag ends without writing again when its Handle is disabled while the pointer holds still, committing once; a drag whose panel is destroyed ends without a commit; an external layout that reached the root ends a held drag when it renders, with one commit of that layout; secondary buttons don't drag, and releasing the primary one while a secondary is held ends the drag with one commit", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  const workspace = out(page, "workspace");
  const outer = out(page, "outer");
  const start = await center(outer);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 50, start.y);
  await setFlag(page, "outerDisabled", true);
  await expect(workspace).not.toHaveAttribute("data-dragging");

  const disabled = await history(page, "workspace");

  expect(disabled).toHaveLength(1);
  expect(await commits(page, "workspace")).toEqual(disabled);
  await page.mouse.move(start.x + 90, start.y);
  await page.mouse.up();
  expect(await history(page, "workspace")).toEqual(disabled);
  expect(await commits(page, "workspace")).toEqual(disabled);
  await setFlag(page, "outerDisabled", false);

  // The late panel is destroyed mid-drag.
  await setFlag(page, "latePanel", true);

  const late = out(page, "late-handle");

  await expect(late).toHaveAttribute("tabindex", "0");

  const lateStart = await center(late);

  await page.mouse.move(lateStart.x, lateStart.y);
  await page.mouse.down();
  await page.mouse.move(lateStart.x - 30, lateStart.y);
  await expect(late).toHaveAttribute("data-dragging", "");
  await setFlag(page, "latePanel", false);
  await expect(late).not.toHaveAttribute("data-dragging");
  await page.mouse.move(lateStart.x - 60, lateStart.y);
  await page.mouse.up();
  expect(await history(page, "late")).toHaveLength(1);
  expect(await commits(page, "late")).toEqual([]);

  // An external write that reached the root ends the held drag at its next move.
  const h1 = out(page, "h1");
  const h1Start = await center(h1);

  await page.mouse.move(h1Start.x, h1Start.y);
  await page.mouse.down();
  await page.mouse.move(h1Start.x + 20, h1Start.y);
  await page.evaluate(() => {
    (window as unknown as SplitterWindow).splitterFixture.layouts.three.set({
      a: 12,
      b: 58,
      c: 30,
    });
  });
  await expect(h1).toHaveAttribute("aria-valuenow", "12");
  // The render that brought it ended the drag, before any move.
  await expect(out(page, "three")).not.toHaveAttribute("data-dragging");
  expect(await commits(page, "three")).toEqual(["a:12 b:58 c:30"]);
  await page.mouse.move(h1Start.x + 40, h1Start.y);
  await page.mouse.up();
  await expect(h1).toHaveAttribute("aria-valuenow", "12");
  expect(await history(page, "three")).toHaveLength(1);
  expect(await commits(page, "three")).toEqual(["a:12 b:58 c:30"]);

  // A secondary button doesn't drag.
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(start.x + 50, start.y);
  await page.mouse.up({ button: "right" });
  expect(await history(page, "workspace")).toEqual(disabled);

  // Releasing the primary button while the secondary is held sends no pointerup: the move that
  // reports the release ends the drag with one commit, and later moves write nothing.
  const bare = out(page, "bare-handle");

  await bare.scrollIntoViewIfNeeded();

  const bareStart = await center(bare);

  await page.mouse.move(bareStart.x, bareStart.y);
  await page.mouse.down();
  await page.mouse.move(bareStart.x + 40, bareStart.y);
  await expect(bare).toHaveAttribute("data-dragging", "");
  await page.mouse.down({ button: "right" });
  await page.mouse.move(bareStart.x + 60, bareStart.y);
  await expect(bare).toHaveAttribute("data-dragging", "");
  await page.mouse.up();
  await expect(bare).not.toHaveAttribute("data-dragging");

  const chorded = await history(page, "bare");

  expect(chorded).toHaveLength(2);
  expect(await commits(page, "bare")).toEqual([chorded[1]]);
  await page.mouse.move(bareStart.x + 120, bareStart.y);
  await page.mouse.up({ button: "right" });
  expect(await history(page, "bare")).toEqual(chorded);
  expect(await commits(page, "bare")).toEqual([chorded[1]]);
});

test("SR8 a drag pressed before hydration does nothing once it hydrates, and later moves without a new press write nothing; a fresh press then drags and commits once; under incremental hydration, a pointer crossing a dormant Handle requests no chunk", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";

  if (incremental) {
    // Hovering and moving over the dormant Handle, without pressing, leaves its block dormant.
    const release = await bootstrapHeld(page, "/splitter", info);
    let scripts = 0;

    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    page.on("request", (request) => {
      if (request.resourceType() === "script") {
        scripts += 1;
      }
    });

    const hover = await center(out(page, "outer"));

    await page.mouse.move(hover.x - 40, hover.y);
    await page.mouse.move(hover.x + 40, hover.y, { steps: 8 });
    await page.mouse.move(hover.x, hover.y + 30, { steps: 4 });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(scripts, "no chunk for a hover").toBe(0);
    await expect(page.locator("acceptance-splitter-fixture")).not.toHaveAttribute(
      "data-client-rendered",
      /.*/,
    );
    await page.goto("about:blank");
  }

  const outer = out(page, "outer");

  await hydrateAfter(page, info, async () => {
    const start = await center(outer);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y, { steps: 4 });
  });

  const start = await center(outer);

  await page.mouse.move(start.x + 120, start.y, { steps: 4 });
  await page.mouse.up();
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  await expect(out(page, "workspace")).not.toHaveAttribute("data-dragging");
  expect(await history(page, "workspace")).toEqual([]);
  expect(await commits(page, "workspace")).toEqual([]);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y);
  await page.mouse.up();
  expect(await valueNow(outer)).toBeGreaterThan(25);
  expect(await commits(page, "workspace")).toHaveLength(1);
});

test("SR8 a drag pressed, moved and released before hydration does nothing once it hydrates: no write, commit or capture, and later moves write nothing", async ({
  page,
}, info) => {
  const outer = out(page, "outer");

  await hydrateAfter(page, info, async () => {
    const start = await center(outer);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y, { steps: 4 });
    await page.mouse.up();
  });

  const start = await center(outer);

  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  await expect(out(page, "workspace")).not.toHaveAttribute("data-dragging");
  await expect(outer).not.toHaveAttribute("data-dragging");
  await page.mouse.move(start.x + 120, start.y, { steps: 4 });
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  expect(await history(page, "workspace")).toEqual([]);
  expect(await commits(page, "workspace")).toEqual([]);
});

/** Records each press's pointer ID on the part, as `data-pointer-id`. */
async function recordPointer(locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    element.addEventListener(
      "pointerdown",
      (event) => {
        element.setAttribute("data-pointer-id", String((event as PointerEvent).pointerId));
      },
      { capture: true },
    );
  });
}

test("SR9 a press is checked again after its focus listeners, so one that removes the Handle starts no drag; a pointercancel ends a drag like a release; a press from another pointer while a drag holds its capture is ignored; a drag whose capture is gone before its lostpointercapture ends first, committing once, and the new press drags; in Chromium a touch drags along the axis", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  // A focus listener removes the Handle and renders synchronously: no capture, error or write.
  await setFlag(page, "latePanel", true);

  const late = out(page, "late-handle");

  await expect(late).toHaveAttribute("tabindex", "0");
  await late.evaluate((element) => {
    element.addEventListener(
      "focus",
      () => {
        const fixture = (window as unknown as SplitterWindow).splitterFixture;

        fixture.flags.lateHandleRemoved.set(true);
        fixture.appRef.tick();
      },
      { once: true },
    );
  });

  const lateStart = await center(late);

  await page.mouse.move(lateStart.x, lateStart.y);
  await page.mouse.down();
  await expect(late).toHaveCount(0);
  await expect(out(page, "late")).not.toHaveAttribute("data-dragging");
  await page.mouse.move(lateStart.x - 40, lateStart.y);
  await page.mouse.up();
  expect(await history(page, "late")).toEqual([]);
  expect(await commits(page, "late")).toEqual([]);

  // A pointercancel ends the drag and commits once; later moves and the release do nothing.
  const workspace = out(page, "workspace");
  const outer = out(page, "outer");
  const start = await center(outer);

  await recordPointer(outer);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y);
  await outer.evaluate((element) => {
    const pointerId = Number(element.getAttribute("data-pointer-id"));

    element.dispatchEvent(
      new PointerEvent("pointercancel", { pointerId, isPrimary: true, bubbles: true }),
    );
  });
  await expect(workspace).not.toHaveAttribute("data-dragging");

  const cancelled = await history(page, "workspace");

  expect(cancelled).toHaveLength(1);
  expect(await commits(page, "workspace")).toEqual(cancelled);
  await page.mouse.move(start.x + 70, start.y);
  await page.mouse.up();
  expect(await history(page, "workspace")).toEqual(cancelled);
  expect(await commits(page, "workspace")).toEqual(cancelled);

  // The capture is gone before its lostpointercapture, as Firefox may deliver it late: a new
  // press from the same pointer ends the old drag with its one commit, then drags.
  const h1 = out(page, "h1");
  const h1Start = await center(h1);

  await recordPointer(h1);
  await page.mouse.move(h1Start.x, h1Start.y);
  await page.mouse.down();
  await page.mouse.move(h1Start.x + 20, h1Start.y);

  const first = await history(page, "three");

  expect(first).toHaveLength(1);
  await h1.evaluate(
    (element, at) => {
      const pointerId = Number(element.getAttribute("data-pointer-id"));

      element.releasePointerCapture(pointerId);
      element.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId,
          isPrimary: true,
          button: 0,
          buttons: 1,
          pointerType: "mouse",
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    await center(h1),
  );
  expect(await commits(page, "three")).toEqual(first);
  await expect(out(page, "three")).toHaveAttribute("data-dragging", "");
  await page.mouse.move(h1Start.x + 60, h1Start.y);
  await page.mouse.up();
  await expect(out(page, "three")).not.toHaveAttribute("data-dragging");

  const second = await history(page, "three");

  expect(second).toHaveLength(2);
  expect(await commits(page, "three")).toEqual(second);

  if (info.project.use.browserName !== "chromium") {
    return;
  }

  // A trusted touch drags along the axis and commits when the finger lifts.
  const session = await page.context().newCDPSession(page);
  const before = await valueNow(outer);
  const from = await center(outer);
  const committed = (await commits(page, "workspace")).length;

  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });

  for (let step = 1; step <= 4; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + step * 15, y: from.y }],
    });
  }

  expect(await valueNow(outer)).toBeGreaterThan(before);
  expect(await commits(page, "workspace")).toHaveLength(committed);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await commits(page, "workspace")).toHaveLength(committed + 1);

  // A touch tap on another Handle of the root while a mouse drag holds its capture is ignored;
  // the drag goes on and commits once at its own release.
  const h2 = out(page, "h2");
  const tap = await center(h2);
  const threeCommits = (await commits(page, "three")).length;
  const pressed = await center(h1);

  await page.mouse.move(pressed.x, pressed.y);
  await page.mouse.down();
  await page.mouse.move(pressed.x - 20, pressed.y);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [tap] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(h1).toHaveAttribute("data-dragging", "");
  await expect(h2).not.toHaveAttribute("data-dragging");
  await page.mouse.move(pressed.x - 40, pressed.y);
  await page.mouse.up();
  expect(await commits(page, "three")).toHaveLength(threeCommits + 1);
});

test("SR10 a layoutChange handler that disables the Handle and renders synchronously ends the drag, which commits once after the handler returns; one that destroys the Handle or the root ends it without a commit; replacement Options whose layout signal keeps its value through a small move leave the drag going, a drag whose every write it kept commits that layout once, one whose every write it threw commits nothing, and one cancelled inside a thrown write commits what it wrote before", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "splitter", info);

  const workspace = out(page, "workspace");
  const outer = out(page, "outer");

  await page.evaluate(() => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;
    const observed = window as unknown as Record<string, unknown>;

    fixture.reaction = (root) => {
      if (root !== "workspace" || observed["handled"] === true) {
        return;
      }

      observed["handled"] = true;
      fixture.flags.outerDisabled.set(true);
      fixture.appRef.tick();
      observed["commitsInHandler"] = fixture.commits.workspace().length;
      observed["draggingInHandler"] = document
        .querySelector("[data-testid=workspace]")
        ?.hasAttribute("data-dragging");
    };
  });

  const start = await center(outer);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 50, start.y);
  await expect(workspace).not.toHaveAttribute("data-dragging");
  expect(
    await page.evaluate(() => {
      const observed = window as unknown as Record<string, unknown>;

      return [observed["commitsInHandler"], observed["draggingInHandler"]];
    }),
  ).toEqual([0, false]);

  const ended = await history(page, "workspace");

  expect(ended).toHaveLength(1);
  expect(await commits(page, "workspace")).toEqual(ended);
  await page.mouse.move(start.x + 90, start.y);
  await page.mouse.up();
  expect(await commits(page, "workspace")).toEqual(ended);

  // A handler that destroys the Handle, then one that destroys the root: no commit either time.
  await setFlag(page, "latePanel", true);

  const late = out(page, "late-handle");

  await expect(late).toHaveAttribute("tabindex", "0");
  await page.evaluate(() => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;

    fixture.reaction = (root) => {
      if (root === "late") {
        fixture.flags.lateHandleRemoved.set(true);
        fixture.appRef.tick();
      }

      if (root === "three") {
        fixture.flags.threeRemoved.set(true);
        fixture.appRef.tick();
      }
    };
  });

  for (const [part, root] of [
    [late, "late"],
    [out(page, "h1"), "three"],
  ] as const) {
    const at = await center(part);

    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 30, at.y);
    await expect(part).toHaveCount(0);
    await page.mouse.move(at.x - 60, at.y);
    await page.mouse.up();
    expect(await history(page, root)).toHaveLength(1);
    expect(await commits(page, root)).toEqual([]);
  }

  // The coarse layout keeps 50/50 through a 2 px move; the drag goes on to a larger move.
  const coarse = out(page, "coarse");
  const handle = out(page, "coarse-handle");
  const state = out(page, "coarse-state");
  const pixels = (await width(out(page, "c1"))) + (await width(out(page, "c2")));
  const at = await center(handle);

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 2, at.y);
  await expect(state).toHaveText("c1:50 c2:50");
  await expect(coarse).toHaveAttribute("data-dragging", "");
  await page.mouse.move(at.x + 60, at.y);
  expect(await valueNow(handle)).toBeCloseTo(50 + (60 * 100) / pixels, 6);
  await page.mouse.up();
  expect(await commits(page, "coarse")).toEqual([await state.textContent()]);

  // Every write kept: the unchanged layout commits once.
  const kept = await state.textContent();
  const next = await center(handle);

  await page.mouse.move(next.x, next.y);
  await page.mouse.down();
  await page.mouse.move(next.x + 2, next.y);
  await page.mouse.up();
  await expect(state).toHaveText(kept ?? "");
  expect(await commits(page, "coarse")).toEqual([kept, kept]);

  // Every write thrown from the signal's `equal` before it replaced the layout: the drag wrote
  // nothing, so it commits nothing. The one move's write throws out of the pointer listener.
  runtimeErrors.expectExactly([rejectedWrite("pageerror")]);
  await setCoarseThrows(page, "always");

  const thrown = await center(handle);

  await page.mouse.move(thrown.x, thrown.y);
  await page.mouse.down();
  await page.mouse.move(thrown.x + 60, thrown.y);
  await page.mouse.up();
  await expect(state).toHaveText(kept ?? "");
  expect(await commits(page, "coarse")).toEqual([kept, kept]);
  await setCoarseThrows(page, "never");

  // A move that writes, then one whose set cancels the drag and throws before replacing the
  // layout: the cancel ends a drag that wrote, so it commits the earlier move's layout once.
  runtimeErrors.expectExactly([rejectedWrite("pageerror")]);

  const cancelled = await center(handle);

  await page.mouse.move(cancelled.x, cancelled.y);
  await page.mouse.down();
  await page.mouse.move(cancelled.x + 60, cancelled.y);
  await expect(state).not.toHaveText(kept ?? "");

  const moved = await state.textContent();

  expect(moved).not.toBe(kept);
  await page.evaluate(() => {
    const settings = (window as unknown as SplitterWindow).splitterFixture.coarseSettings;
    const element = document.querySelector('[data-testid="coarse-handle"]');

    settings.throws = "always";
    settings.beforeThrow = () => {
      settings.beforeThrow = null;

      const pointerId = [0, 1, 2].find((id) => element?.hasPointerCapture(id));

      element?.dispatchEvent(
        new PointerEvent("pointercancel", { pointerId, isPrimary: true, bubbles: true }),
      );
    };
  });
  await page.mouse.move(cancelled.x + 120, cancelled.y);
  await expect(coarse).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(state).toHaveText(moved ?? "");
  expect(await commits(page, "coarse")).toEqual([kept, kept, moved]);
  await setCoarseThrows(page, "never");

  // The same cancel from a key's write during a drag that wrote: the key's set throws out of
  // its handler to the ErrorHandler, and the ended drag still commits its move once.
  runtimeErrors.expectExactly([rejectedWrite("console")]);

  const keyed = await center(handle);

  await page.mouse.move(keyed.x, keyed.y);
  await page.mouse.down();
  await page.mouse.move(keyed.x - 60, keyed.y);
  await expect(state).not.toHaveText(moved ?? "");

  const dragged = await state.textContent();

  expect(dragged).not.toBe(moved);
  await page.evaluate(() => {
    const settings = (window as unknown as SplitterWindow).splitterFixture.coarseSettings;
    const element = document.querySelector('[data-testid="coarse-handle"]');

    settings.throws = "always";
    settings.beforeThrow = () => {
      settings.beforeThrow = null;

      const pointerId = [0, 1, 2].find((id) => element?.hasPointerCapture(id));

      element?.dispatchEvent(
        new PointerEvent("pointercancel", { pointerId, isPrimary: true, bubbles: true }),
      );
    };
  });
  await page.keyboard.press("ArrowRight");
  await expect(coarse).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(state).toHaveText(dragged ?? "");
  expect(await commits(page, "coarse")).toEqual([kept, kept, moved, dragged]);
  await setCoarseThrows(page, "never");

  // A key whose set re-enters with the drag's first move, whose own set cancels the drag and
  // throws before replacing the layout: the drag wrote nothing, so only the key commits.
  runtimeErrors.expectExactly([rejectedWrite("pageerror")]);

  const nested = await center(handle);

  await page.mouse.move(nested.x, nested.y);
  await page.mouse.down();
  await page.evaluate(({ x, y }) => {
    const settings = (window as unknown as SplitterWindow).splitterFixture.coarseSettings;
    const element = document.querySelector('[data-testid="coarse-handle"]');
    const pointerId = [0, 1, 2].find((id) => element?.hasPointerCapture(id));
    const init = {
      pointerId,
      isPrimary: true,
      bubbles: true,
      buttons: 1,
      clientX: x + 60,
      clientY: y,
    };

    settings.beforeEqual = () => {
      settings.beforeEqual = () => {
        settings.beforeEqual = null;
        settings.throws = "always";
        settings.beforeThrow = () => {
          settings.beforeThrow = null;
          element?.dispatchEvent(new PointerEvent("pointercancel", init));
        };
      };
      element?.dispatchEvent(new PointerEvent("pointermove", init));
      settings.throws = "never";
    };
  }, nested);
  await page.keyboard.press("ArrowRight");
  await expect(coarse).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(state).not.toHaveText(dragged ?? "");

  const stepped = await state.textContent();

  expect(await commits(page, "coarse")).toEqual([kept, kept, moved, dragged, stepped]);

  // A key whose set re-enters with the cancel of a drag that wrote, then a second drag's press,
  // move and cancel: each ended drag commits once, then the key, all with the key's layout.
  const twice = await center(handle);

  await page.mouse.move(twice.x, twice.y);
  await page.mouse.down();
  await page.mouse.move(twice.x + 60, twice.y);
  await expect(state).not.toHaveText(stepped ?? "");
  await page.evaluate(({ x, y }) => {
    const settings = (window as unknown as SplitterWindow).splitterFixture.coarseSettings;
    const element = document.querySelector('[data-testid="coarse-handle"]');
    const pointerId = [0, 1, 2].find((id) => element?.hasPointerCapture(id));
    const init = { pointerId, isPrimary: true, bubbles: true, button: 0, buttons: 1, clientY: y };

    settings.beforeEqual = () => {
      settings.beforeEqual = null;
      element?.dispatchEvent(new PointerEvent("pointercancel", { ...init, clientX: x + 60 }));
      element?.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: x + 60 }));
      element?.dispatchEvent(new PointerEvent("pointermove", { ...init, clientX: x + 120 }));
      element?.dispatchEvent(new PointerEvent("pointercancel", { ...init, clientX: x + 120 }));
    };
  }, twice);

  const first = await state.textContent();

  await page.keyboard.press("ArrowRight");
  await expect(coarse).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(state).not.toHaveText(first ?? "");

  const last = await state.textContent();

  expect(await commits(page, "coarse")).toEqual([
    kept,
    kept,
    moved,
    dragged,
    stepped,
    last,
    last,
    last,
  ]);
});

test("SR11 Enter on a Handle collapses an expanded collapsible primary panel, keeping focus on the Handle, and restores a collapsed one to the size it last rendered, or to the size a collapse replaced in the same turn before it rendered, a kept or thrown collapse leaving it; a primary with nothing above its collapsed size and a non-collapsible one stay, the key still handled; an external collapse with focus inside the panel moves focus out of it, Tab skips it, and Enter restores its rendered size", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "splitter", info);

  const outer = out(page, "outer");
  const sidebar = out(page, "sidebar");

  await outer.focus();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await expect(sidebar).toHaveAttribute("inert", "");
  await expect(outer).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  await expect(sidebar).not.toHaveAttribute("inert");
  expect(await history(page, "workspace")).toEqual([
    "content:100 sidebar:0",
    "content:75 sidebar:25",
  ]);
  expect(await commits(page, "workspace")).toEqual(await history(page, "workspace"));

  // A held Enter toggles once, a repeat handled without writing; a held arrow still repeats.
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  expect(await dispatchKey(outer, "Enter", { repeat: true })).toBe(true);
  expect(await history(page, "workspace")).toHaveLength(3);
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  expect(await dispatchKey(outer, "ArrowRight", { repeat: true })).toBe(true);
  await expect(outer).toHaveAttribute("aria-valuenow", "30");
  await page.keyboard.press("ArrowLeft");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  expect(await commits(page, "workspace")).toEqual(await history(page, "workspace"));

  // ArrowRight to 30 and Home in one task: 30 never renders, and Enter restores it.
  await outer.evaluate((element) => {
    for (const key of ["ArrowRight", "Home"]) {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
  });
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "30");
  await page.keyboard.press("ArrowRight");
  await expect(outer).toHaveAttribute("aria-valuenow", "35");

  // An external collapse while focus is inside the sidebar: the browser moves focus out of the
  // inert panel, and Tab from before it skips to the Handle. Enter restores the 35 it rendered.
  await out(page, "search").focus();
  await setLayout(page, "workspace", { sidebar: 0, content: 100 });
  await expect(sidebar).toHaveAttribute("inert", "");
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await out(page, "attach-fixture").focus();
  await page.keyboard.press("Tab");
  await expect(outer).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "35");

  // The collapsed 0.2 after the round Handle has no memory and nothing above 0.2 to restore.
  await setFlag(page, "roundAfter", true);

  const round = out(page, "round-handle");

  await expect(round).toHaveAttribute("aria-valuenow", "0.2");
  expect(await dispatchKey(round, "Enter")).toBe(true);
  await expect(out(page, "r2")).toHaveAttribute("data-collapsed", "");
  expect(await history(page, "round")).toEqual([]);

  // A non-collapsible primary panel.
  expect(await dispatchKey(out(page, "h1"), "Enter")).toBe(true);
  expect(await history(page, "three")).toEqual([]);

  // Replacement Options keep their layout through Home's collapse: in one task ArrowRight writes
  // 55, Home's kept collapse leaves the memory at the rendered 50, and an external collapse they
  // allow follows. Enter restores 50, not the 55 that never rendered.
  const coarse = out(page, "coarse-handle");

  await expect(coarse).toHaveAttribute("aria-valuenow", "50");
  await coarse.evaluate((element) => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;

    for (const key of ["ArrowRight", "Home"]) {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }

    fixture.coarseSettings.allowCollapse = true;
    fixture.coarse.set({ c1: 0, c2: 100 });
  });
  await expect(coarse).toHaveAttribute("aria-valuenow", "0");
  await coarse.focus();
  await page.keyboard.press("Enter");
  await expect(coarse).toHaveAttribute("aria-valuenow", "50");

  // The same with Home's collapse thrown from the signal's `equal` before it replaced the layout:
  // the throw wrote nothing, so the memory stays at the rendered 50. Angular's ErrorHandler logs
  // the throw out of the key listener.
  runtimeErrors.expectExactly([rejectedWrite("console")]);
  await setCoarseThrows(page, "collapse");
  await coarse.evaluate((element) => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;

    fixture.coarseSettings.allowCollapse = false;

    for (const key of ["ArrowRight", "Home"]) {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }

    fixture.coarseSettings.allowCollapse = true;
    fixture.coarse.set({ c1: 0, c2: 100 });
  });
  await setCoarseThrows(page, "never");
  await expect(coarse).toHaveAttribute("aria-valuenow", "0");
  await coarse.focus();
  await page.keyboard.press("Enter");
  await expect(coarse).toHaveAttribute("aria-valuenow", "50");

  // Home's layoutChange handler puts back the exact record ArrowRight wrote and renders it: the
  // 40 that renders then is the memory, though it equals the size Home's collapse recorded. The
  // external collapse comes in the same task, so no later render records 40 again.
  await expect(outer).toHaveAttribute("aria-valuenow", "35");
  await outer.evaluate((element) => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;
    let prior: Record<string, number> | undefined;

    fixture.reaction = (root, layout) => {
      if (root !== "workspace") {
        return;
      }

      if (layout["sidebar"] === 40) {
        prior = layout;
      } else if (layout["sidebar"] === 0 && prior !== undefined) {
        const kept = prior;

        prior = undefined;
        fixture.layouts.workspace.set(kept);
        fixture.appRef.tick();
      }
    };

    for (const key of ["ArrowRight", "Home"]) {
      element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }

    fixture.reaction = null;
    fixture.layouts.workspace.set({ sidebar: 0, content: 100 });
  });
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await outer.focus();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "40");
});

test("SR12 a panel that starts collapsed, with no size rendered before, restores to its defaultSize on Enter", async ({
  page,
}, info) => {
  await fixture(page, "splitter?collapsed", info);

  const outer = out(page, "outer");

  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await expect(out(page, "sidebar")).toHaveAttribute("inert", "");
  await outer.focus();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  expect(await commits(page, "workspace")).toEqual(["content:75 sidebar:25"]);
});

/** Subscribes `count` State subscribers to the `three` root's commits, logging to the window. */
async function subscribeThree(page: Page, count: number, destroyFirst = false): Promise<void> {
  await page.evaluate(
    ([count, destroyFirst]) => {
      const fixture = (window as unknown as SplitterWindow).splitterFixture;
      const events: string[] = [];
      const payloads: string[] = [];
      const root = fixture.threeRoot();

      (window as unknown as StateEventsWindow).splitterStateEvents = events;
      (window as unknown as StateEventsWindow).splitterStatePayloads = payloads;

      if (root === undefined) {
        throw new Error("The three root isn't mounted.");
      }

      for (let index = 0; index < count; index++) {
        root.state.layoutCommit.subscribe({
          next: (layout) => {
            events.push(`next ${index}`);
            payloads.push(JSON.stringify(layout));

            if (destroyFirst && index === 0) {
              fixture.flags.threeRemoved.set(true);
              fixture.appRef.tick();
            }
          },
          complete: () => events.push(`complete ${index}`),
        });
      }
    },
    [count, destroyFirst] as const,
  );
}

async function stateEvents(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => (window as unknown as StateEventsWindow).splitterStateEvents);
}

test("SR13 State's layoutCommit carries the root's commits; a key layoutChange handler that destroys the root completes it with no commit, and a commit subscriber that destroys the root stops the delivery before later subscribers; a remounted root renders the layout it committed; an external reset and the README recipe's buttons commit nothing, the buttons stopping where the keys stop, and its toggle collapses and restores, while the Handle's Enter restores a size the buttons rendered", async ({
  page,
}, info) => {
  await fixture(page, "splitter", info);

  const h1 = out(page, "h1");
  const nexts = async (): Promise<readonly string[]> =>
    (await stateEvents(page)).filter((event) => event.startsWith("next"));

  // A key's layoutChange handler destroys the root: no commit, then one completion.
  await subscribeThree(page, 1);
  await page.evaluate(() => {
    const fixture = (window as unknown as SplitterWindow).splitterFixture;

    fixture.reaction = (root) => {
      if (root === "three") {
        fixture.flags.threeRemoved.set(true);
        fixture.appRef.tick();
      }
    };
  });
  await h1.focus();
  await page.keyboard.press("ArrowRight");
  await expect(h1).toHaveCount(0);
  expect(await nexts()).toEqual([]);
  expect(await stateEvents(page)).toEqual(["complete 0"]);
  expect(await commits(page, "three")).toEqual([]);

  // Remounted, the root renders the layout its binding holds.
  await page.evaluate(() => {
    (window as unknown as SplitterWindow).splitterFixture.reaction = null;
  });
  await setFlag(page, "threeRemoved", false);
  await expect(h1).toHaveAttribute("aria-valuenow", "30");

  // A State subscriber sees each commit and completes when the root is destroyed. The layout it
  // received, saved and fed to a fresh root after the binding was cleared, renders again.
  await subscribeThree(page, 1);
  await h1.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  expect(await stateEvents(page)).toEqual(["next 0", "next 0"]);
  expect(await commits(page, "three")).toEqual(["a:25 b:45 c:30", "a:20 b:50 c:30"]);

  const saved = await page.evaluate(
    () => (window as unknown as StateEventsWindow).splitterStatePayloads.at(-1) ?? "{}",
  );

  await setFlag(page, "threeRemoved", true);
  await expect(h1).toHaveCount(0);
  expect(await stateEvents(page)).toEqual(["next 0", "next 0", "complete 0"]);
  await setLayout(page, "three", {});
  await setFlag(page, "threeRemoved", false);
  await expect(h1).toHaveAttribute("aria-valuenow", "25");
  await setFlag(page, "threeRemoved", true);
  await expect(h1).toHaveCount(0);
  await setLayout(page, "three", JSON.parse(saved) as Record<string, number>);
  await setFlag(page, "threeRemoved", false);
  await expect(h1).toHaveAttribute("aria-valuenow", "20");
  await expect(out(page, "b")).toHaveAttribute("style", "--og-splitter-size: 50;");

  // The first of two subscribers destroys the root: the second gets only the completion.
  await subscribeThree(page, 2, true);
  await h1.focus();
  await page.keyboard.press("ArrowRight");
  await expect(h1).toHaveCount(0);
  expect(await stateEvents(page)).toEqual(["next 0", "complete 0", "complete 1"]);

  // An external reset renders the defaults and commits nothing.
  const outer = out(page, "outer");

  await outer.focus();
  await page.keyboard.press("ArrowRight");
  await expect(outer).toHaveAttribute("aria-valuenow", "30");
  await setLayout(page, "workspace", {});
  await expect(outer).toHaveAttribute("aria-valuenow", "25");
  expect(await commits(page, "workspace")).toEqual(["content:70 sidebar:30"]);

  // The recipe: + stops at 40 as End does, − steps 25 → 20 → 15 → 0 as the arrows do, + from 0
  // opens at 15, and the toggle collapses and restores the last open size. None commits.
  const widen = out(page, "recipe-widen");
  const narrow = out(page, "recipe-narrow");
  const toggle = out(page, "recipe-toggle");

  for (const expected of ["30", "35", "40", "40"]) {
    await widen.click();
    await expect(outer).toHaveAttribute("aria-valuenow", expected);
  }

  await outer.focus();
  await page.keyboard.press("End");
  await expect(outer).toHaveAttribute("aria-valuenow", "40");

  for (const expected of ["35", "30", "25", "20", "15", "0", "0"]) {
    await narrow.click();
    await expect(outer).toHaveAttribute("aria-valuenow", expected);
  }

  await widen.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "15");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "15");
  expect(await commits(page, "workspace")).toEqual(["content:70 sidebar:30"]);

  // The recipe also remembers what the Handle opened: 35 by keys, then Hide and Show restore 35.
  await outer.focus();

  for (let step = 0; step < 4; step++) {
    await page.keyboard.press("ArrowRight");
  }

  await expect(outer).toHaveAttribute("aria-valuenow", "35");
  await toggle.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await toggle.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "35");
  expect(
    (await page.evaluate(() => (window as unknown as SplitterWindow).splitterFixture.saves())).at(
      -1,
    ),
  ).toBe("content:65 sidebar:35");
  expect(
    await page.evaluate(() => (window as unknown as SplitterWindow).splitterFixture.saves()),
  ).toHaveLength(16);

  // The Handle's own memory follows what the buttons render: Widen renders 40, Hide collapses,
  // and Enter on the Handle restores 40.
  await widen.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "40");
  await toggle.click();
  await expect(outer).toHaveAttribute("aria-valuenow", "0");
  await outer.focus();
  await page.keyboard.press("Enter");
  await expect(outer).toHaveAttribute("aria-valuenow", "40");
  expect((await commits(page, "workspace")).at(-1)).toBe("content:60 sidebar:40");
});

/** The split fixture as `window.splitterSplitFixture` exposes it. */
interface SplitterSplitWindow {
  readonly splitterSplitFixture: {
    readonly history: Record<"middle" | "edge", () => readonly string[]>;
    readonly commits: Record<"middle" | "edge", () => readonly string[]>;
    readonly keys: () => readonly string[];
  };
}

async function split(
  page: Page,
  read: "history" | "commits",
  root: "middle" | "edge",
): Promise<readonly string[]> {
  return page.evaluate(
    ([read, root]) => (window as unknown as SplitterSplitWindow).splitterSplitFixture[read][root](),
    [read, root] as const,
  );
}

test("SR14 a key replayed onto a Handle whose sibling panel is still dehydrated is dropped: the Handle keeps focus, loses its tab stop and values, and the layout stays; once the panel hydrates the Handle pairs again and a fresh key writes and commits once", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const h1 = out(page, "middle-h1");
  const h2 = out(page, "middle-h2");
  const release = await bootstrapHeld(page, "/splitter-split", info);

  try {
    if (incremental) {
      // The server pairs both Handles around the dormant B.
      await expect(h1).toHaveAttribute("aria-valuenow", "25");
      await expect(h1).toHaveAttribute("tabindex", "0");
      await expect(h2).toHaveAttribute("aria-valuenow", "45");
      await h1.focus();
      await page.keyboard.press("ArrowRight");
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (!incremental) {
    await out(page, "attach-fixture").click();
    await expect(out(page, "fixture-attached")).toHaveText("true");
    // Without incremental hydration the browser renders B at once and both Handles pair.
    await expect(h1).toHaveAttribute("aria-valuenow", "25");
    await expect(h2).toHaveAttribute("aria-valuenow", "45");
    await h1.focus();
    await page.keyboard.press("ArrowRight");
    await expect(h1).toHaveAttribute("aria-valuenow", "30");
    expect(await split(page, "commits", "middle")).toEqual(["a:30 b:40 c:30"]);

    return;
  }

  // The key reached H1 through replay while B was dormant: H1 was unpaired, so it wrote nothing.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as Partial<SplitterSplitWindow>).splitterSplitFixture?.keys() ?? [],
      ),
    )
    .toEqual(["ArrowRight"]);
  await expect(out(page, "middle-b")).not.toHaveAttribute("data-client-rendered", /.*/);
  await expect(h1).toHaveAttribute("tabindex", "-1");
  await expect(h1).not.toHaveAttribute("aria-valuenow", /.*/);
  await expect(h1).not.toHaveAttribute("aria-controls", /.*/);
  await expect(h2).toHaveAttribute("tabindex", "-1");
  await expect(h1).toBeFocused();
  await expect(out(page, "middle-state")).toHaveText("a:25 c:30");
  expect(await split(page, "history", "middle")).toEqual([]);
  expect(await split(page, "commits", "middle")).toEqual([]);

  await out(page, "middle-hydrate").click();
  await expect(out(page, "middle-b")).toHaveAttribute("data-client-rendered", "true");
  await expect(h1).toHaveAttribute("tabindex", "0");
  await expect(h1).toHaveAttribute("aria-valuenow", "25");
  await expect(h2).toHaveAttribute("aria-valuenow", "45");
  await expect(out(page, "middle-state")).toHaveText("a:25 b:45 c:30");
  expect(await split(page, "history", "middle")).toEqual([]);

  await h1.focus();
  await page.keyboard.press("ArrowRight");
  await expect(h1).toHaveAttribute("aria-valuenow", "30");
  await expect(h2).toHaveAttribute("aria-valuenow", "40");
  expect(await split(page, "history", "middle")).toEqual(["a:30 b:40 c:30"]);
  expect(await split(page, "commits", "middle")).toEqual(["a:30 b:40 c:30"]);
});

/** The `edge` row's panel widths split its 884 px of panel space 30:20:50. */
async function expectWidths(page: Page): Promise<void> {
  for (const [panel, expected] of [
    ["edge-a", 265.2],
    ["edge-b", 176.8],
    ["edge-c", 442],
  ] as const) {
    await expect.poll(() => width(out(page, panel))).toBeCloseTo(expected, 0);
  }
}

test("SR15 an edit while a root's last panel is still dehydrated writes and commits only the mounted panels' sizes; the panel attaches with its markup's size and pairs its Handle, and a remount from the saved commit renders the same layout", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const h1 = out(page, "edge-h1");
  const h2 = out(page, "edge-h2");
  const state = out(page, "edge-state");

  // Not the shared fixture helper: without incremental hydration the server renders the blocks'
  // placeholders, so the Handles pair only in the browser, which that helper's retention check
  // would count as a change.
  const release = await bootstrapHeld(page, "/splitter-split", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");

  if (!incremental) {
    await expect(state).toHaveText("a:25 b:25 c:50");
    await expect(h2).toHaveAttribute("aria-valuenow", "25");
    await expect(h2).toHaveAttribute("tabindex", "0");

    return;
  }

  await expect(out(page, "edge-c")).not.toHaveAttribute("data-client-rendered", /.*/);
  await expect(state).toHaveText("a:25 b:25");
  await expect(h2).toHaveAttribute("tabindex", "-1");
  await expect(h1).toHaveAttribute("aria-valuenow", "25");

  // H1 still resizes A and B; the commit doesn't invent C.
  await h1.focus();
  await page.keyboard.press("ArrowRight");
  await expect(h1).toHaveAttribute("aria-valuenow", "30");
  await expect(state).toHaveText("a:30 b:20");
  expect(await split(page, "commits", "edge")).toEqual(["a:30 b:20"]);
  await expect(out(page, "edge-c")).not.toHaveAttribute("data-client-rendered", /.*/);
  // The dormant C keeps its server size, so the row still splits 30:20:50.
  await expectWidths(page);

  // C attaches with its markup's defaultSize and pairs H2.
  await out(page, "edge-hydrate").click();
  await expect(out(page, "edge-c")).toHaveAttribute("data-client-rendered", "true");
  await expect(state).toHaveText("a:30 b:20 c:50");
  await expect(h2).toHaveAttribute("tabindex", "0");
  await expect(h2).toHaveAttribute("aria-valuenow", "20");
  await expect(out(page, "edge-c")).toHaveAttribute("style", "--og-splitter-size: 50;");
  await expectWidths(page);

  // Unmounting clears the parent's binding, so only the saved commit, which has no C, seeds the
  // remount: A and B take its sizes and C its markup's size again.
  await out(page, "edge-unmount").click();
  await expect(out(page, "edge")).toHaveCount(0);
  await out(page, "edge-remount").click();
  await expect(out(page, "edge-c")).toHaveAttribute("data-client-rendered", "true");
  await expect(state).toHaveText("a:30 b:20 c:50");
  await expect(h1).toHaveAttribute("aria-valuenow", "30");
  await expect(h2).toHaveAttribute("aria-valuenow", "20");
  await expectWidths(page);
  expect(await split(page, "commits", "edge")).toEqual(["a:30 b:20"]);
});

test("SR16 consumer parts composing the Splitter's through hostDirectives: a panel exposing its own value, defaultSize and min sizes and bounds its pair, one whose factory Options replace its own inputs ignores the exposed defaultSize and takes its ID, value, size and bounds from the factory, and a Handle whose existing Options fix its primary after it and disable it from its own input; the server renders the same values", async ({
  page,
}, info) => {
  const grip = out(page, "grip");
  const state = out(page, "composed-state");

  async function paired(now: string): Promise<void> {
    await expect(grip).toHaveAttribute("aria-valuenow", now);
    await expect(grip).toHaveAttribute("aria-valuemin", "30");
    await expect(grip).toHaveAttribute("aria-valuemax", "90");
    await expect(grip).toHaveAttribute("aria-controls", "fixed-pane");
  }

  await fixture(page, "splitter-composer", info, async () => {
    await expect(out(page, "p1")).toHaveAttribute("style", "--og-splitter-size: 60;");
    await expect(out(page, "p2")).toHaveAttribute("style", "--og-splitter-size: 40;");
    await expect(out(page, "p2")).toHaveAttribute("id", "fixed-pane");
    await expect(grip).toHaveAttribute("tabindex", "0");
    await paired("40");
  });

  await expect(state).toHaveText("fixed:40 p1:60");
  await paired("40");

  // The primary panel is after the Handle, so the line moving right shrinks it.
  await grip.focus();
  await page.keyboard.press("ArrowRight");
  await paired("35");
  await expect(state).toHaveText("fixed:35 p1:65");
  await page.keyboard.press("End");
  await paired("90");
  await expect(state).toHaveText("fixed:90 p1:10");
  await page.keyboard.press("Home");
  await paired("30");
  await expect(state).toHaveText("fixed:30 p1:70");
  await expect(out(page, "composed-commits")).toHaveText(
    "fixed:35 p1:65 | fixed:90 p1:10 | fixed:30 p1:70",
  );

  // The composer's own input is the effective disabled.
  await out(page, "grip-disable").click();
  await expect(grip).toHaveAttribute("aria-disabled", "true");
  await expect(grip).toHaveAttribute("data-disabled", "");
  await expect(grip).not.toHaveAttribute("tabindex", /.*/);
  await paired("30");
  // Dispatched on the grip itself: it has no tab stop now, and the button holds focus.
  expect(await dispatchKey(grip, "ArrowLeft")).toBe(false);
  await expect(state).toHaveText("fixed:30 p1:70");
  await expect(out(page, "composed-commits")).toHaveText(
    "fixed:35 p1:65 | fixed:90 p1:10 | fixed:30 p1:70",
  );
});
