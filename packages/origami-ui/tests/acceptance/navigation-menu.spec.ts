import { test, expect } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { assertReferences, bootstrapHeld, fixture } from "./observation.js";

// Navigation menu (section 51, NV). Cases run against the `navigation-menu` fixture: the main
// header navigation (open delay 200 ms, close delay 150 ms unless a case sets them) with a
// Products item whose panel holds links, a Docs hybrid item (a link and its own disclosure
// button), a plain Pricing link and a Company item that can be disabled; a factory composer; and a
// lifecycle menu whose root and parts can be removed or mount a second Trigger or Panel. Server
// rendering and replay run against `navigation-menu-server`, the split boundary against
// `navigation-menu-split`.

type Hooks = {
  readonly log: string[];
  main(state: {
    disabled?: boolean;
    exit?: boolean;
    automation?: boolean;
    focusSwitch?: boolean;
    docsTriggerHidden?: boolean;
    motionExit?: boolean;
    openDelay?: number;
    closeDelay?: number;
  }): void;
  write(value: string | null): void;
  factory(value: string | null): void;
  factoryItemDisabled(disabled: boolean): void;
  factoryDelays(openDelay: number, closeDelay: number): void;
  dialogNav(value: string | null): void;
  life(state: {
    root?: boolean;
    item?: boolean;
    trigger?: boolean;
    panel?: boolean;
    value?: string | null;
    openDelay?: number;
  }): void;
  tick(): void;
  readonly errors: { name: string; message: string }[];
};

declare global {
  interface Window {
    navigationMenuFixture?: Hooks;
    navigationMenuSplitTrigger?: Element | null;
    navigationMenuServerFixture?: { close(): void };
  }
}

type Point = { x: number; y: number };

function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

type MainState = Parameters<Hooks["main"]>[0];
type LifeState = Parameters<Hooks["life"]>[0];

function main(page: Page, state: MainState): Promise<void> {
  return page.evaluate((value) => window.navigationMenuFixture!.main(value), state);
}

function write(page: Page, value: string | null): Promise<void> {
  return page.evaluate((next) => window.navigationMenuFixture!.write(next), value);
}

function factory(page: Page, value: string | null): Promise<void> {
  return page.evaluate((next) => window.navigationMenuFixture!.factory(next), value);
}

function life(page: Page, state: LifeState): Promise<void> {
  return page.evaluate((value) => window.navigationMenuFixture!.life(value), state);
}

async function log(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.navigationMenuFixture!.log]);
}

async function center(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();

  expect(box).not.toBeNull();

  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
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

async function shell(page: Page, runtime: unknown): Promise<void> {
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-runtime", String(runtime));
}

const trigger = (page: Page, name: string) => page.getByTestId(`${name}-trigger`);
const panel = (page: Page, name: string) => page.getByTestId(`${name}-panel`);

/** The disclosure state of one item, as its Trigger and Panel expose it. */
async function disclosure(page: Page, name: string) {
  const button = await trigger(page, name).evaluate((node) => ({
    expanded: node.getAttribute("aria-expanded"),
    controls: node.getAttribute("aria-controls"),
    id: node.id,
  }));
  const region = await panel(page, name).evaluate((node) => ({
    id: node.id,
    labelledby: node.getAttribute("aria-labelledby"),
    hidden: node.hasAttribute("hidden"),
    inert: node.hasAttribute("inert"),
  }));

  return { button, region };
}

/**
 * Clicks an item's Trigger and waits until its panel is rendered open: a key or `focus()` sent
 * before Angular's render would find the panel still hidden.
 */
async function clickOpen(page: Page, name: string): Promise<void> {
  await trigger(page, name).click();
  await expect(panel(page, name)).not.toHaveAttribute("hidden");
}

/** Waits in the page for `ms`, so pending timers run. */
async function elapse(page: Page, ms: number): Promise<void> {
  await page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), ms);
}

/**
 * Records the main root's `valueChange` log at the end of each `pointerenter` dispatch on an
 * element: Angular's own host listener ran first, so a write it made in that event is in it.
 */
async function recordAtEnter(page: Page, testid: string): Promise<void> {
  await page.evaluate((id) => {
    const records: string[][] = [];

    (window as unknown as { navigationMenuAtEnter: string[][] }).navigationMenuAtEnter = records;
    document
      .querySelector(`[data-testid="${id}"]`)!
      .addEventListener("pointerenter", () => records.push([...window.navigationMenuFixture!.log]));
  }, testid);
}

function atEnter(page: Page): Promise<string[][]> {
  return page.evaluate(() => [
    ...(window as unknown as { navigationMenuAtEnter: string[][] }).navigationMenuAtEnter,
  ]);
}

/** Moves a mouse onto an item's Trigger in a few steps. */
async function hover(page: Page, name: string): Promise<Point> {
  const point = await center(trigger(page, name));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  return point;
}

/**
 * Moves the mouse out of the main nav to its right in one jump, then a little further: the second
 * move ends a corridor the jump may have armed.
 */
async function away(page: Page): Promise<void> {
  const nav = await page.getByTestId("main-root").boundingBox();

  expect(nav).not.toBeNull();

  const point = { x: nav!.x + nav!.width + 20, y: nav!.y + 22 };

  await page.mouse.move(point.x, point.y);
  await page.mouse.move(point.x + 10, point.y);
}

/** Moves from an item's Trigger straight up out of the nav, across the top to another and down. */
async function overTheTop(page: Page, from: Point, name: string): Promise<void> {
  const to = await center(trigger(page, name));
  const box = await trigger(page, name).boundingBox();
  const top = box!.y - 6;

  await page.mouse.move(from.x, top, { steps: 2 });
  await page.mouse.move(to.x, top);
  await page.mouse.move(to.x, to.y);
}

async function expectOpen(page: Page, name: string | null): Promise<void> {
  await expect(page.getByTestId("main-value")).toHaveText(name ?? "none");

  for (const item of ["products", "docs", "company"]) {
    const open = item === name;

    await expect(trigger(page, item)).toHaveAttribute("aria-expanded", String(open));

    if (open) {
      await expect(panel(page, item)).not.toHaveAttribute("hidden");
      await expect(panel(page, item)).not.toHaveAttribute("inert");
    } else {
      // Settled closed: hidden only; inert is for a panel Presence retains through an exit.
      await expect(panel(page, item)).toHaveAttribute("hidden", "");
      await expect(panel(page, item)).not.toHaveAttribute("inert");
    }
  }
}

test("NV1 server HTML: each Trigger is a native button with aria-expanded=false and aria-controls naming its Panel; each Panel is hidden, not inert, and labelled by its Trigger; the root and plain links carry only authored attributes; hydration keeps them and their ids", async ({
  page,
}, info) => {
  const read = async () => ({
    products: await disclosure(page, "products"),
    docs: await disclosure(page, "docs"),
    docsLabel: await trigger(page, "docs").getAttribute("aria-label"),
    root: await attributes(page.getByTestId("main-root")),
    item: await attributes(page.getByTestId("products-item")),
    pricing: await attributes(page.getByTestId("pricing")),
  });
  let server: Awaited<ReturnType<typeof read>> | null = null;

  await fixture(page, "navigation-menu", info, async () => {
    server = await read();
  });

  // Generated IDs are opaque: checked by association, not by their spelling; the fixture's
  // reference observer fails any duplicate ID.
  const named = expect.stringMatching(/\S/);
  const item = {
    button: { expanded: "false", controls: named, id: named },
    region: { id: named, labelledby: named, hidden: true, inert: false },
  };
  const expected = {
    products: item,
    docs: item,
    docsLabel: "More Docs pages",
    root: ["aria-label=Main", "data-testid=main-root", "ognavigationmenu="],
    item: ["data-testid=products-item", "ognavigationmenuitem=", "value=products"],
    pricing: ["class=link", "data-testid=pricing", "href=#pricing"],
  };
  expect(server).toEqual(expected);

  const hydrated = await read();

  expect(hydrated).toEqual(expected);

  for (const name of ["products", "docs"] as const) {
    const before = server![name];
    const after = hydrated[name];

    expect(after.button.id).toBe(before.button.id);
    expect(after.region.id).toBe(before.region.id);
    expect(after.button.controls).toBe(after.region.id);
    expect(after.region.labelledby).toBe(after.button.id);
  }

  await expect(trigger(page, "products")).toHaveAttribute("type", "button");
  await assertReferences(page, info);
});

test("NV2 click, Enter and Space toggle an item's panel; opening another item closes the first; focus stays on the Trigger; valueChange and State follow the root value", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await expectOpen(page, null);

  await trigger(page, "products").click();
  await expectOpen(page, "products");
  await expect(trigger(page, "products")).toBeFocused();

  await trigger(page, "products").click();
  await expectOpen(page, null);

  await trigger(page, "products").click();
  await trigger(page, "docs").click();
  await expectOpen(page, "docs");
  await expect(trigger(page, "docs")).toBeFocused();

  await trigger(page, "docs").press("Enter");
  await expectOpen(page, null);
  await trigger(page, "products").press("Space");
  await expectOpen(page, "products");
  await trigger(page, "products").press("Space");
  await expectOpen(page, null);

  expect(await log(page)).toEqual(["products", "-", "products", "docs", "-", "products", "-"]);
});

test("NV3 a disabled item ignores click and Enter and stays focusable with focusableWhenDisabled; the application still opens and closes it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { disabled: true });

  const company = trigger(page, "company");

  await expect(company).toHaveAttribute("aria-disabled", "true");
  await expect(company).not.toHaveAttribute("disabled");
  await expect(page.getByTestId("company-item")).toHaveAttribute("data-disabled", "");

  const point = await center(company);

  // A real press: Playwright's actionability treats aria-disabled as disabled.
  await page.mouse.click(point.x, point.y);
  await company.press("Enter");
  await expect(company).toBeFocused();
  await expectOpen(page, null);

  await write(page, "company");
  await expectOpen(page, "company");
  await write(page, null);
  await expectOpen(page, null);
  expect(await log(page)).toEqual([]);
});

test("NV4 replaced Options: a root composer's factory value opens and closes items and activation writes it, with no output from the unused root model; Item, Trigger and Panel composers' factory Options supply the item value, disabled policy and both ids", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const value = page.getByTestId("factory-value");

  await factory(page, "two");
  await expect(value).toHaveText("two");
  await expect(page.getByTestId("factory-two")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("factory-two-panel")).not.toHaveAttribute("hidden");

  await page.getByTestId("factory-one").click();
  await expect(value).toHaveText("one");
  await expect(page.getByTestId("factory-two")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("factory-one-panel")).not.toHaveAttribute("hidden");
  await page.getByTestId("factory-one").click();
  await expect(value).toHaveText("none");

  const three = page.getByTestId("factory-three");
  const threePanel = page.getByTestId("factory-three-panel");

  await expect(three).toHaveAttribute("id", "factory-three-trigger");
  await expect(three).toHaveAttribute("aria-controls", "factory-three-panel");
  await expect(threePanel).toHaveAttribute("id", "factory-three-panel");
  await expect(threePanel).toHaveAttribute("aria-labelledby", "factory-three-trigger");
  await three.click();
  await expect(value).toHaveText("three");
  await expect(threePanel).not.toHaveAttribute("hidden");
  await three.click();
  await expect(value).toHaveText("none");

  await page.evaluate(() => window.navigationMenuFixture!.factoryItemDisabled(true));
  await expect(three).toHaveAttribute("aria-disabled", "true");
  await expect(three).not.toHaveAttribute("disabled");

  const point = await center(three);

  await page.mouse.click(point.x, point.y);
  await expect(value).toHaveText("none");
  await factory(page, "three");
  await expect(threePanel).not.toHaveAttribute("hidden");

  await expect(page.getByTestId("factory-outputs")).toHaveText("0");
  expect(await log(page)).toEqual([]);
});

test("NV5 a panel retained through a finite exit is inert: switching items leaves it visible and leaving, a click where its link shows reaches nothing, Tab and Shift+Tab pass it, and Tab enters the new panel; once hidden it is no longer inert", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { exit: true });

  await trigger(page, "products").click();
  await expectOpen(page, "products");

  const link = await center(page.getByTestId("analytics"));
  const products = panel(page, "products");

  // The Docs panel would cover the same place; hide it by style only.
  await panel(page, "docs").evaluate((node) => {
    (node as HTMLElement).style.visibility = "hidden";
  });
  await trigger(page, "docs").click();
  await expect(products).toHaveAttribute("data-leaving", "");

  // Still leaving: forward from its own Trigger and back from the next stop both skip it.
  await trigger(page, "products").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("docs-link")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(trigger(page, "products")).toBeFocused();
  await expect(products).toHaveAttribute("data-leaving", "");
  await expect(products).not.toHaveAttribute("hidden");

  const during = await products.evaluate(
    (node, point) => ({
      hidden: node.hasAttribute("hidden"),
      inert: node.hasAttribute("inert"),
      // An inert element is skipped by hit-testing, as if it had `pointer-events: none`.
      hitsLink:
        document.elementFromPoint(point.x, point.y)?.getAttribute("data-testid") === "analytics",
    }),
    link,
  );

  expect(during).toEqual({ hidden: false, inert: true, hitsLink: false });
  // The press lands outside the nav (the inert panel is skipped), so it also closes Docs.
  await page.mouse.click(link.x, link.y);
  await expect(page.getByTestId("main-followed")).toHaveText("");
  await expectOpen(page, null);

  await panel(page, "docs").evaluate((node) => {
    (node as HTMLElement).style.visibility = "";
  });
  await clickOpen(page, "docs");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("tutorials")).toBeFocused();
  await expect(products).toHaveAttribute("hidden", "");
  await expect(products).not.toHaveAttribute("inert");
});

test("NV5 an exit the consumer gates on prefers-reduced-motion runs only without reduced motion: with reduce, Escape from a panel link retains no exit, the panel settles hidden and not inert, and focus is on its Trigger", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { motionExit: true });

  const reduced = info.project.metadata.motion === "reduce";
  const products = panel(page, "products");
  const phase = () =>
    products.evaluate((node) => ({
      hidden: node.hasAttribute("hidden"),
      leaving: node.hasAttribute("data-leaving"),
      inert: node.hasAttribute("inert"),
    }));

  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await page.keyboard.press("Escape");
  await expect(trigger(page, "products")).toBeFocused();

  if (reduced) {
    // Well inside the 2 s exit the motion would take: nothing was retained.
    await expect
      .poll(phase, { timeout: 1000 })
      .toEqual({ hidden: true, leaving: false, inert: false });
  } else {
    await expect.poll(phase).toEqual({ hidden: false, leaving: true, inert: true });
    await expect.poll(phase).toEqual({ hidden: true, leaving: false, inert: false });
  }

  await expect(trigger(page, "products")).toBeFocused();
  await expectOpen(page, null);
  await main(page, { motionExit: false });
});

test("NV6 lifetimes: removing an open item, its Trigger or its Panel leaves the root value alone and remounting shows it again; removing the root writes nothing", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const value = page.getByTestId("life-value");

  await page.getByTestId("life-trigger").click();
  await expect(value).toHaveText("life");
  await expect(page.getByTestId("life-panel")).not.toHaveAttribute("hidden");

  await life(page, { item: false });
  await expect(page.getByTestId("life-item")).toHaveCount(0);
  await expect(value).toHaveText("life");
  await life(page, { item: true });
  await expect(page.getByTestId("life-trigger")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("life-panel")).not.toHaveAttribute("hidden");

  await life(page, { panel: false });
  await expect(page.getByTestId("life-trigger")).not.toHaveAttribute("aria-controls");
  await expect(value).toHaveText("life");
  await life(page, { panel: true });
  await expect(page.getByTestId("life-panel")).not.toHaveAttribute("hidden");

  await life(page, { trigger: false });
  await expect(page.getByTestId("life-panel")).not.toHaveAttribute("aria-labelledby");
  await expect(value).toHaveText("life");
  await life(page, { trigger: true });
  await page.getByTestId("life-trigger").click();
  await expect(value).toHaveText("none");

  await page.getByTestId("life-trigger").click();
  await life(page, { root: false });
  await expect(page.getByTestId("life-root")).toHaveCount(0);
  await expect(value).toHaveText("life");
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
});

for (const [control, part, message] of [
  ["mount-second-trigger", "Trigger", "Collapsible supports only one mounted trigger."],
  ["mount-second-panel", "Panel", "Collapsible supports only one mounted panel."],
] as const) {
  test(`NV7 a second mounted ${part} in one item fails clearly through ErrorHandler`, async ({
    page,
    runtimeErrors,
    drainIssues,
  }, info) => {
    await fixture(page, "navigation-menu", info);
    await drainIssues();
    expect(runtimeErrors.records).toEqual([]);
    info.annotations.push({ type: "expected-error", description: `second ${part}` });

    await page.getByTestId(control).click();
    await expect
      .poll(async () => {
        await drainIssues();

        return runtimeErrors.records.length;
      })
      .toBeGreaterThan(0);

    for (const record of runtimeErrors.records) {
      expect(consoleMessage(record, message), record.text).toBe(true);
    }
  });
}

test("NV8 server HTML: an initial value renders that item open (aria-expanded=true, Panel shown and not inert) and the others closed; hydration keeps it open without an entrance, and a click switches", async ({
  page,
}, info) => {
  const read = async () => ({
    expanded: await page.getByTestId("start-trigger").getAttribute("aria-expanded"),
    hidden: await page.getByTestId("start-panel").evaluate((node) => node.hasAttribute("hidden")),
    inert: await page.getByTestId("start-panel").evaluate((node) => node.hasAttribute("inert")),
    other: await page.getByTestId("start-other-panel").evaluate((node) => ({
      hidden: node.hasAttribute("hidden"),
      inert: node.hasAttribute("inert"),
    })),
  });
  const expected = {
    expanded: "true",
    hidden: false,
    inert: false,
    other: { hidden: true, inert: false },
  };
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    expect(await read()).toEqual(expected);
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  // Enter, not a click: a press outside the open menu would close it. Its keydown hydrates the
  // deferred block under incremental hydration.
  await page.getByTestId("attach-fixture").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  expect(await read()).toEqual(expected);
  await expect(page.getByTestId("start-panel")).not.toHaveAttribute("data-entering");
  await expect(page.getByTestId("start-value")).toHaveText("open");
  await assertReferences(page, info);

  await page.getByTestId("start-other").click();
  await expect(page.getByTestId("start-value")).toHaveText("closed");
  await expect(page.getByTestId("start-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("start-other-panel")).not.toHaveAttribute("hidden");
});

test("NV9 a Trigger clicked before hydration opens its panel once after the click is replayed", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    await page.getByTestId("replay-trigger").click();
    await expect(page.getByTestId("replay-trigger")).toHaveAttribute("aria-expanded", "false");
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  await expect(page.getByTestId("replay-changes")).toHaveText("replay");
  await expect(page.getByTestId("replay-trigger")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("replay-panel")).not.toHaveAttribute("hidden");
  await expect(page.getByTestId("replay-panel")).not.toHaveAttribute("inert");
  await assertReferences(page, info);
});

test("NV9 an Escape pressed before hydration in a panel open in server HTML closes it once replayed, without an error, and focus moves to its Trigger", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    await page.getByTestId("start-link").focus();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("start-trigger")).toHaveAttribute("aria-expanded", "true");
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  await expect(page.getByTestId("start-value")).toHaveText("none");
  await expect(page.getByTestId("start-trigger")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("start-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("start-trigger")).toBeFocused();
});

test("NV9 focus moved before hydration isn't replayed into a claim or a dismissal: a panel open in server HTML stays open and focus stays where it went", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    await page.getByTestId("start-link").focus();
    await page.getByTestId("attach-fixture").focus();
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  // Enter on the focused attach button hydrates the deferred block under incremental hydration,
  // which replays its queued focus events then.
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  await expect(page.getByTestId("start-value")).toHaveText("open");
  await expect(page.getByTestId("start-panel")).not.toHaveAttribute("hidden");
  await expect(page.getByTestId("attach-fixture")).toBeFocused();
});

test("NV9 focus held in a panel open in server HTML through hydration is claimed: an application close then returns focus to its Trigger", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    await page.getByTestId("start-link").focus();
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  // Shift's keydown hydrates the deferred block under incremental hydration without activating
  // the link.
  await page.keyboard.press("Shift");
  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  await expect(page.getByTestId("start-link")).toBeFocused();
  await page.evaluate(() => window.navigationMenuServerFixture!.close());
  await expect(page.getByTestId("start-value")).toHaveText("none");
  await expect(page.getByTestId("start-trigger")).toBeFocused();
});

test("NV9 focus that left a panel open in server HTML for nowhere before hydration isn't pulled back to its Trigger", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/navigation-menu-server", info);

  try {
    await page.getByTestId("start-link").focus();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  } finally {
    release();
  }

  await shell(page, info.project.metadata.runtime);
  // A keydown dispatched inside the deferred block hydrates it under incremental hydration and
  // leaves focus where it is.
  await page
    .getByTestId("start-value")
    .evaluate((node) => node.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true })));
  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  await expect(page.getByTestId("start-value")).toHaveText("open");
  await page.evaluate(() => window.navigationMenuServerFixture!.close());
  await expect(page.getByTestId("start-value")).toHaveText("none");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("NV11 a native validation reveal: a required control in a closed panel that fails a form's validation opens its item and takes focus", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await expectOpen(page, null);

  await page.getByTestId("docs-search-submit").click();
  await expectOpen(page, "docs");
  await expect(page.getByTestId("docs-search")).toBeFocused();
  expect(await log(page)).toEqual(["docs"]);
});

/** Records whether each Escape `keydown` reached the window already prevented. */
async function recordEscapes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const escapes: boolean[] = [];

    (window as unknown as { navigationMenuEscapes: boolean[] }).navigationMenuEscapes = escapes;
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        escapes.push(event.defaultPrevented);
      }
    });
  });
}

function escapes(page: Page): Promise<boolean[]> {
  return page.evaluate(() => [
    ...(window as unknown as { navigationMenuEscapes: boolean[] }).navigationMenuEscapes,
  ]);
}

test("NV12 Escape: inside a panel it closes and focuses that panel's Trigger; on a Trigger or a top-level link it closes and leaves focus there; it is prevented while a panel is open, not with none; the next Tab after Escape skips the closing panel", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await recordEscapes(page);

  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await expect(trigger(page, "products")).toBeFocused();

  await clickOpen(page, "products");
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await expect(trigger(page, "products")).toBeFocused();

  await clickOpen(page, "docs");
  await page.getByTestId("docs-link").focus();
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await expect(page.getByTestId("docs-link")).toBeFocused();

  // Nothing open: the key goes on unprevented.
  await page.keyboard.press("Escape");
  expect(await escapes(page)).toEqual([true, true, true, false]);

  // With a finite exit, Escape then Tab at once: focus is on the Trigger and the panel is inert
  // before Angular renders, so Tab passes the leaving panel.
  await main(page, { exit: true });
  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("docs-link")).toBeFocused();
  await expect(panel(page, "products")).toHaveAttribute("data-leaving", "");
  await expect(panel(page, "products")).toHaveAttribute("inert", "");
  await main(page, { exit: false });
  await expectOpen(page, null);

  // The Trigger's own focus handler opens another item while Escape moves focus to it: that
  // newer value stands.
  await write(page, "products");
  await expectOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await main(page, { focusSwitch: true });
  await page.keyboard.press("Escape");
  await expectOpen(page, "docs");
  await expect(trigger(page, "products")).toBeFocused();
  await main(page, { focusSwitch: false });
});

test("NV13 Escape order: an open Popover in a panel closes first, the panel on the next Escape; a nav in an open Dialog closes its panel first, the Dialog on the next Escape", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await clickOpen(page, "products");
  await page.getByTestId("details-trigger").click();
  await expect(page.getByTestId("details")).toBeVisible();
  await page.getByTestId("details-action").focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("details")).toBeHidden();
  await expectOpen(page, "products");
  await expect(page.getByTestId("details-trigger")).toBeFocused();
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await expect(trigger(page, "products")).toBeFocused();

  await page.getByTestId("dialog-trigger").click();
  await expect(page.getByTestId("dialog")).toBeVisible();
  await page.getByTestId("dialog-nav-trigger").click();
  await page.getByTestId("dialog-nav-link").focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();
  await expect(page.getByTestId("dialog-nav-trigger")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog")).toBeHidden();

  // A nested Popover leaving through a finite exit stays natively open, but inert: the next
  // Escape closes the nav's panel, not the Dialog around it.
  await page.getByTestId("dialog-trigger").click();
  await expect(page.getByTestId("dialog")).toBeVisible();
  await page.getByTestId("dialog-nav-trigger").click();
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await page.getByTestId("dialog-details-trigger").click();
  await expect(page.getByTestId("dialog-details")).toBeVisible();
  await page.getByTestId("dialog-details-action").focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-details")).toHaveAttribute("data-leaving", "");
  await expect(page.getByTestId("dialog-details")).toHaveAttribute("inert", "");
  await expect(page.getByTestId("dialog-details-trigger")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();
  await expect(page.getByTestId("dialog-nav-trigger")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog")).toBeHidden();
});

test("NV13 a nav in an open Dialog with focus on a control beside it: the first Escape closes its panel, hover-opened or requested before the Dialog opened, and keeps focus on that control; the next closes the Dialog", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await page.getByTestId("dialog-trigger").click();
  await expect(page.getByTestId("dialog")).toBeVisible();
  await page.getByTestId("dialog-sibling").focus();

  const point = await center(page.getByTestId("dialog-nav-trigger"));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();
  await expect(page.getByTestId("dialog-sibling")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog")).toBeHidden();

  // The item requested while the Dialog is closed; opening it focuses the button beside the nav.
  await page.mouse.move(2, 2);
  await page.evaluate(() => window.navigationMenuFixture!.dialogNav("inside"));
  await page.getByTestId("dialog-trigger").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("dialog")).toBeVisible();
  await expect(page.getByTestId("dialog-sibling")).toBeFocused();
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();
  await expect(page.getByTestId("dialog-sibling")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog")).toBeHidden();
});

test("NV14 a nav in an open Dialog: a press on blank panel space from a focused panel link keeps the panel open, also when the engine focuses the Dialog; focus then reaching the button beside the nav, by Tab or from inside the nav, closes it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await page.getByTestId("dialog-trigger").click();
  await expect(page.getByTestId("dialog")).toBeVisible();
  await page.getByTestId("dialog-nav-trigger").click();
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await page.getByTestId("dialog-nav-link").focus();

  const box = await page.getByTestId("dialog-nav-panel").boundingBox();

  expect(box).not.toBeNull();

  // Below and right of the panel's controls, inside the Dialog, which clips the panel's far end.
  const blank = { x: box!.x + 300, y: box!.y + box!.height - 16 };

  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute("data-testid"),
      blank,
    ),
  ).toBe("dialog-nav-panel");
  await page.mouse.click(blank.x, blank.y);
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await expect(page.getByTestId("dialog")).toBeVisible();

  // Tab from there: once focus reaches the button beside the nav, the panel is closed. Firefox and
  // WebKit start from the focused Dialog and land on it at once; Chromium starts at the press.
  for (let tab = 0; tab < 8; tab += 1) {
    if (
      await page.getByTestId("dialog-sibling").evaluate((node) => node === document.activeElement)
    ) {
      break;
    }

    await page.keyboard.press("Tab");
  }

  await expect(page.getByTestId("dialog-sibling")).toBeFocused();
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();

  // Focus leaving the nav for another control in the Dialog closes it too.
  await page.getByTestId("dialog-nav-trigger").click();
  await expect(page.getByTestId("dialog-nav-panel")).not.toHaveAttribute("hidden");
  await page.getByTestId("dialog-nav-link").focus();
  await page.getByTestId("dialog-sibling").focus();
  await expect(page.getByTestId("dialog-nav-panel")).toHaveAttribute("hidden", "");
  await expect(page.getByTestId("dialog")).toBeVisible();
});

test("NV14 after a blank-space press took focus out of the nav, another item leaving doesn't stop the next focus beside the nav from closing the open panel", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await page.getByTestId("life-b-trigger").click();
  await expect(page.getByTestId("life-value")).toHaveText("life-b");
  await page.getByTestId("life-b-trigger").focus();
  // The panel holds only text: the press blurs the Trigger to the body.
  await page.getByTestId("life-b-panel").click();
  await expect(page.getByTestId("life-value")).toHaveText("life-b");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  await page.evaluate(() => window.navigationMenuFixture!.life({ item: false }));
  await expect(page.getByTestId("life-item")).toHaveCount(0);
  await expect(page.getByTestId("life-value")).toHaveText("life-b");

  await page.getByTestId("mount-second-trigger").focus();
  await expect(page.getByTestId("life-value")).toHaveText("none");
});

test("NV14 presses: a press outside the nav closes at once; a press on blank panel space, and inside a nested Popover's top-layer Content don't; Escape with focus outside the nav closes an open panel without preventing the key", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await recordEscapes(page);

  await clickOpen(page, "products");

  const box = await panel(page, "products").boundingBox();

  expect(box).not.toBeNull();
  // The panel's bottom-right corner holds no control.
  await page.mouse.click(box!.x + box!.width - 8, box!.y + box!.height - 8);
  await expectOpen(page, "products");

  // From a focused link, the same press blurs to the body and leaves focus there.
  await page.getByTestId("analytics").focus();
  await page.mouse.click(box!.x + box!.width - 8, box!.y + box!.height - 8);
  await expectOpen(page, "products");
  await main(page, {});
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  await page.getByTestId("details-trigger").click();
  await page.getByTestId("details-action").click();
  await expectOpen(page, "products");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("details")).toBeHidden();

  await page.getByTestId("main-value").click();
  await expectOpen(page, null);

  await page.getByTestId("after").focus();
  await write(page, "docs");
  await expectOpen(page, "docs");
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await expect(page.getByTestId("after")).toBeFocused();
  expect((await escapes(page)).at(-1)).toBe(false);
});

test("NV14 an Escape outside the nav right after an application write of a value no registered item has, before Angular renders, writes nothing: the request stands", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  // The factory root's value is a plain signal, so the write takes effect before any render and
  // the window listener of the open item is still installed when the key arrives.
  await factory(page, "one");
  await expect(page.getByTestId("factory-value")).toHaveText("one");
  await page.getByTestId("after").focus();
  await page.evaluate(() => {
    window.navigationMenuFixture!.factory("later");
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await expect(page.getByTestId("factory-value")).toHaveText("later");
  await expect(page.getByTestId("factory-one")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("after")).toBeFocused();
});

test("NV15 focus moving within the nav keeps the panel open, also from a panel to another item's link; Tab out of the nav closes it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await clickOpen(page, "products");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("analytics")).toBeFocused();
  await page.getByTestId("integrations").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("docs-link")).toBeFocused();
  await expectOpen(page, "products");
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByTestId("integrations")).toBeFocused();
  await expectOpen(page, "products");

  await trigger(page, "company").focus();
  await expectOpen(page, "products");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("after")).toBeFocused();
  await expectOpen(page, null);
});

test("NV15 focus leaving the nav right after an application write of a value no registered item has writes nothing, in the write's task and after Angular renders: the request stands", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  // In the write's task: the factory root's value is a plain signal, so the write is in effect
  // when focus moves.
  await factory(page, "one");
  await page.getByTestId("factory-one").focus();
  await page.evaluate(() => {
    window.navigationMenuFixture!.factory("missing");
    document.querySelector<HTMLElement>('[data-testid="after"]')!.focus();
  });
  await expect(page.getByTestId("after")).toBeFocused();
  await expect(page.getByTestId("factory-value")).toHaveText("missing");
  await expect(page.getByTestId("factory-one")).toHaveAttribute("aria-expanded", "false");

  // After Angular renders the request.
  await factory(page, "one");
  await page.getByTestId("factory-one").focus();
  await factory(page, "later");
  await expect(page.getByTestId("factory-one")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("after").focus();
  await expect(page.getByTestId("factory-value")).toHaveText("later");
});

test("NV16 a Link's unmodified click or Enter closes the panel after the activation's own listeners and returns focus to its Trigger; Ctrl, Shift, Alt and Meta clicks leave it open; the close survives a focus promotion that follows it, and a newer write supersedes it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  for (const modifier of ["Control", "Shift", "Alt", "Meta"] as const) {
    await clickOpen(page, "products");
    await page.getByTestId("analytics").click({ modifiers: [modifier] });
    await expect(page.getByTestId("main-followed")).toHaveText("analytics@products");
    await expectOpen(page, "products");
    await trigger(page, "products").click();
    await expectOpen(page, null);
  }

  await clickOpen(page, "products");
  await page.getByTestId("integrations").click();
  await expect(page.getByTestId("main-followed")).toHaveText("integrations@products");
  await expectOpen(page, null);
  await expect(trigger(page, "products")).toBeFocused();

  await clickOpen(page, "docs");
  await page.getByTestId("tutorials").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("main-followed")).toHaveText("tutorials@docs");
  await expectOpen(page, null);
  await expect(trigger(page, "docs")).toBeFocused();

  // A Link activated in a hover-opened panel, then focus moved into that panel by a later
  // listener: the promotion keeps the same open item, so the Link's close still comes.
  await hover(page, "products");
  await expectOpen(page, "products");
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="analytics"]')!.click();
    document.querySelector<HTMLElement>('[data-testid="integrations"]')!.focus();
  });
  await expectOpen(page, null);

  // An application write to another item in the same task supersedes the Link's close.
  await clickOpen(page, "products");
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="analytics"]')!.click();
    window.navigationMenuFixture!.write("docs");
  });
  await expectOpen(page, "docs");
  await elapse(page, 50);
  await expectOpen(page, "docs");
});

test("NV17 focus return: an application close with a panel link focused, an application switch, and removing the focused link with the panel open move focus to a Trigger; focus moved elsewhere first stays there", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await write(page, null);
  await expectOpen(page, null);
  await expect(trigger(page, "products")).toBeFocused();

  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await write(page, "docs");
  await expectOpen(page, "docs");
  await expect(trigger(page, "docs")).toBeFocused();

  await clickOpen(page, "products");
  await page.getByTestId("automation").focus();
  await page.evaluate(() => window.navigationMenuFixture!.main({ automation: false }));
  await expect(page.getByTestId("automation")).toHaveCount(0);
  await expectOpen(page, "products");
  await expect(trigger(page, "products")).toBeFocused();

  await page.getByTestId("analytics").focus();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="after"]')!.focus();
    window.navigationMenuFixture!.write(null);
  });
  await expectOpen(page, null);
  await expect(page.getByTestId("after")).toBeFocused();

  // The item the value now names has a Trigger that isn't rendered: focus goes to the closed one's.
  await main(page, { docsTriggerHidden: true });
  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await write(page, "docs");
  await expect(page.getByTestId("main-value")).toHaveText("docs");
  await expect(trigger(page, "products")).toBeFocused();
  await main(page, { docsTriggerHidden: false });
  await write(page, null);

  // With a finite exit, focus moves while the closed panel is still leaving.
  await main(page, { exit: true });
  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await write(page, null);
  await expect(trigger(page, "products")).toBeFocused();
  await expect(panel(page, "products")).toHaveAttribute("data-leaving", "");

  await expect(panel(page, "products")).toHaveAttribute("hidden", "");
  await clickOpen(page, "products");
  await page.getByTestId("analytics").focus();
  await write(page, "docs");
  await expect(trigger(page, "docs")).toBeFocused();
  await expect(panel(page, "products")).toHaveAttribute("data-leaving", "");
});

test("NV18 hover: a mouse resting on a Trigger opens its panel once openDelay has passed, and leaving it first cancels the open; focus doesn't move and focus alone opens nothing", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { openDelay: 400 });

  await hover(page, "products");
  await elapse(page, 150);
  await expectOpen(page, null);
  await expectOpen(page, "products");
  await expect(trigger(page, "products")).not.toBeFocused();
  await away(page);
  await expectOpen(page, null);

  await hover(page, "products");
  await elapse(page, 150);
  await away(page);
  await elapse(page, 500);
  await expectOpen(page, null);

  await trigger(page, "docs").focus();
  await elapse(page, 500);
  await expectOpen(page, null);
  expect(await log(page)).toEqual(["products", "-"]);
});

test("NV18 an item disabled while its hover open is pending loses that open: enabled again before openDelay, it opens nothing while the pointer rests", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { openDelay: 1000 });

  await hover(page, "company");
  await main(page, { disabled: true });
  await expect(trigger(page, "company")).toHaveAttribute("aria-disabled", "true");
  await main(page, { disabled: false });
  await expect(trigger(page, "company")).not.toHaveAttribute("aria-disabled");
  await elapse(page, 1300);
  await expectOpen(page, null);
  expect(await log(page)).toEqual([]);
});

test("NV19 a hover-opened panel stays while the pointer is over its Trigger or Panel and closes closeDelay after it leaves both; re-entering in time keeps it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await hover(page, "products");
  await expectOpen(page, "products");

  const box = await panel(page, "products").boundingBox();
  const inside = { x: box!.x + box!.width - 20, y: box!.y + box!.height - 20 };
  const outside = { x: box!.x + box!.width + 30, y: inside.y };

  await page.mouse.move(inside.x, inside.y, { steps: 4 });
  await elapse(page, 200);
  await expectOpen(page, "products");

  await page.mouse.move(outside.x, outside.y, { steps: 2 });
  await page.mouse.move(inside.x, inside.y, { steps: 2 });
  await elapse(page, 200);
  await expectOpen(page, "products");

  await page.mouse.move(outside.x, outside.y, { steps: 2 });
  await expectOpen(page, null);
  expect(await log(page)).toEqual(["products", "-"]);
});

test("NV20 warm switch: with a panel open, entering another Trigger switches at once; A, B and back to A leaves A open", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  // Long delays: a switch within them is the warm one, not a timer's.
  await main(page, { openDelay: 300, closeDelay: 1000 });
  await recordAtEnter(page, "docs-trigger");

  const products = await hover(page, "products");

  await expectOpen(page, "products");
  await overTheTop(page, products, "docs");
  await expectOpen(page, "docs");
  // The switch was written in Docs' own pointerenter.
  expect((await atEnter(page)).at(-1)).toEqual(["products", "docs"]);

  const docs = await center(trigger(page, "docs"));

  await overTheTop(page, docs, "products");
  await expectOpen(page, "products");
  await elapse(page, 400);
  await expectOpen(page, "products");

  // A touch pointer entering another Trigger, as when a scroll starts on it, switches nothing
  // (a handler check: a synthetic event, not a hardware claim).
  await page.evaluate(() =>
    document
      .querySelector('[data-testid="docs-trigger"]')!
      .dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch", pointerId: 7 })),
  );
  await elapse(page, 50);
  await expectOpen(page, "products");
  expect(await log(page)).toEqual(["products", "docs", "products"]);
});

test("NV20 with a 0 closeDelay, the mouse moving from a hover-opened panel straight onto another Trigger switches in that Trigger's pointerenter, not after openDelay", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { openDelay: 0, closeDelay: 0 });
  await recordAtEnter(page, "docs-trigger");

  await hover(page, "products");
  await expectOpen(page, "products");
  // A long open delay: a cold open of Docs couldn't happen within the test.
  await main(page, { openDelay: 1000 });

  const box = await panel(page, "products").boundingBox();

  await page.mouse.move(box!.x + 12, box!.y + box!.height - 12, { steps: 3 });
  await expectOpen(page, "products");

  // One move: the Panel's pointerleave names Docs' Trigger as where the pointer went.
  const docs = await center(trigger(page, "docs"));

  await page.mouse.move(docs.x, docs.y);
  await expectOpen(page, "docs");
  expect((await atEnter(page)).at(-1)).toEqual(["products", "docs"]);
  expect(await log(page)).toEqual(["products", "docs"]);
});

test("NV20 with a 0 closeDelay and a Panel with no layout box, the mouse moving from the open Trigger straight onto another Trigger switches in that Trigger's pointerenter", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { openDelay: 0, closeDelay: 0 });
  await recordAtEnter(page, "docs-trigger");
  // A consumer's Panel that renders no box: the Trigger's leave arms no corridor.
  await page.addStyleTag({
    content: '[data-testid="products-panel"] { display: none !important; }',
  });

  await hover(page, "products");
  await expect(page.getByTestId("main-value")).toHaveText("products");
  await main(page, { openDelay: 1000 });

  // One move: the Trigger's pointerleave names Docs' Trigger as where the pointer went.
  const docs = await center(trigger(page, "docs"));

  await page.mouse.move(docs.x, docs.y);
  await expect(page.getByTestId("main-value")).toHaveText("docs");
  expect((await atEnter(page)).at(-1)).toEqual(["products", "docs"]);
  expect(await log(page)).toEqual(["products", "docs"]);
});

for (const closeDelay of [0, 120]) {
  test(`NV20 a hover-opened panel the mouse leaves straight onto a Trigger whose item is disabled on the way closes with the delay read at the leave (closeDelay ${closeDelay})`, async ({
    page,
  }, info) => {
    await fixture(page, "navigation-menu", info);
    await page.evaluate(
      (delay) => window.navigationMenuFixture!.factoryDelays(0, delay),
      closeDelay,
    );

    const one = await center(page.getByTestId("factory-one"));

    await page.mouse.move(one.x, one.y, { steps: 3 });
    await expect(page.getByTestId("factory-value")).toHaveText("one");

    const box = (await page.getByTestId("factory-one-panel").boundingBox())!;

    await page.mouse.move(box.x + 12, box.y + box.height - 12, { steps: 3 });
    await expect(page.getByTestId("factory-value")).toHaveText("one");
    // After the root's own leave listener: Three is enabled at the leave and disabled at its
    // enter, and the close delay raised after the leave read it doesn't apply to this close.
    await page.evaluate(() =>
      document
        .querySelector('[data-testid="factory-one-panel"]')!
        .addEventListener("pointerleave", () => {
          window.navigationMenuFixture!.factoryItemDisabled(true);
          window.navigationMenuFixture!.factoryDelays(0, 5000);
        }),
    );

    const three = await center(page.getByTestId("factory-three"));

    await page.mouse.move(three.x, three.y);
    await expect(page.getByTestId("factory-value")).toHaveText("none", { timeout: 1500 });
    await expect(page.getByTestId("factory-one-panel")).toHaveAttribute("hidden", "");
  });
}

test("NV20 with a 0 closeDelay, a hover-opened panel left toward another Trigger whose pointerenter never comes closes after the leave's task, with the delay read at the leave; re-entering its own Trigger or Panel first keeps it", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { openDelay: 0, closeDelay: 0 });

  await hover(page, "products");
  await expectOpen(page, "products");

  const box = await panel(page, "products").boundingBox();

  await page.mouse.move(box!.x + 12, box!.y + box!.height - 12, { steps: 3 });
  await expectOpen(page, "products");

  // Leaves naming Docs' Trigger with no Docs enter after them (handler checks: synthetic events),
  // the first two followed in the same task by an enter of Products' own Trigger, then its Panel.
  for (const back of ["products-trigger", "products-panel"]) {
    await page.evaluate((testid) => {
      const docs = document.querySelector('[data-testid="docs-trigger"]')!;

      document
        .querySelector('[data-testid="products-panel"]')!
        .dispatchEvent(
          new PointerEvent("pointerleave", { pointerType: "mouse", relatedTarget: docs }),
        );
      document
        .querySelector(`[data-testid="${testid}"]`)!
        .dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    }, back);
    await elapse(page, 100);
    await expect(page.getByTestId("main-value")).toHaveText("products");
  }

  // The close delay raised after the leave read it doesn't apply to this close.
  const inTask = await page.evaluate(() => {
    const docs = document.querySelector('[data-testid="docs-trigger"]')!;

    document
      .querySelector('[data-testid="products-panel"]')!
      .dispatchEvent(
        new PointerEvent("pointerleave", { pointerType: "mouse", relatedTarget: docs }),
      );
    window.navigationMenuFixture!.main({ closeDelay: 5000 });
    return [...window.navigationMenuFixture!.log];
  });

  expect(inTask).toEqual(["products"]);
  await expect(page.getByTestId("main-value")).toHaveText("none", { timeout: 1500 });
  expect(await log(page)).toEqual(["products", "-"]);
});

test("NV21 corridor: crossing another Trigger on the way from the open Trigger to its panel keeps the panel; leaving the corridor while over that Trigger switches to it; leaving the document from the corridor closes", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const a = (await trigger(page, "products").boundingBox())!;
  const b = (await trigger(page, "docs").boundingBox())!;
  const transit = { x: b.x + 12, y: b.y + 32 };
  const crossB = async () => {
    await hover(page, "products");
    await expectOpen(page, "products");
    await page.mouse.move(a.x + a.width - 4, a.y + 12);
    await page.mouse.move(a.x + a.width + 1, a.y + 13);
    await page.mouse.move(transit.x, transit.y, { steps: 5 });
    expect(
      await trigger(page, "docs").evaluate(
        (node, point) => node.contains(document.elementFromPoint(point.x, point.y)),
        transit,
      ),
    ).toBe(true);
    // Past closeDelay, and a warm switch would be at once: the corridor holds.
    await elapse(page, 200);
    await expectOpen(page, "products");
  };

  await crossB();

  const destination = { x: b.x + 78, y: a.y + 100 };

  await page.mouse.move(destination.x, destination.y, { steps: 7 });
  expect(
    await panel(page, "products").evaluate(
      (node, point) => node.contains(document.elementFromPoint(point.x, point.y)),
      destination,
    ),
  ).toBe(true);
  await elapse(page, 200);
  await expectOpen(page, "products");
  await away(page);
  await expectOpen(page, null);

  await crossB();
  await page.mouse.move(transit.x, b.y + 2, { steps: 3 });
  await expectOpen(page, "docs");
  await away(page);
  await expectOpen(page, null);

  await crossB();
  await page.mouse.move(-8, -8);
  await expectOpen(page, null);
  expect(await log(page)).toEqual(["products", "-", "products", "docs", "-", "products", "-"]);
});

test("NV21 one move along the trigger row straight onto another Trigger switches in its pointerenter; one move straight away into blank space starts the close on that move", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await recordAtEnter(page, "docs-trigger");

  await hover(page, "products");
  await expectOpen(page, "products");

  const docs = await center(trigger(page, "docs"));

  await page.mouse.move(docs.x, docs.y);
  await expectOpen(page, "docs");
  expect((await atEnter(page)).at(-1)).toEqual(["products", "docs"]);

  // Right of the last Trigger, on the row: blank header space, away from the Panel.
  const company = (await trigger(page, "company").boundingBox())!;
  const blank = { x: company.x + company.width + 160, y: docs.y };

  expect(
    await page.evaluate(
      (point) =>
        document
          .elementFromPoint(point.x, point.y)
          ?.closest("button, a, [data-testid$='-panel']") ?? null,
      blank,
    ),
  ).toBeNull();
  await page.mouse.move(blank.x, blank.y);
  // Past closeDelay (150 ms) with no further move.
  await elapse(page, 300);
  await expectOpen(page, null);
  expect(await log(page)).toEqual(["products", "docs", "-"]);
});

test("NV21 with a 0 closeDelay and a Panel with no box, one move from the open Trigger straight onto a link of its Panel keeps it open", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  await main(page, { closeDelay: 0 });
  // `display: contents`: the Panel's links render in its place and the Panel has no box.
  await page.addStyleTag({
    content: '[data-testid="products-panel"]:not([hidden]) { display: contents !important; }',
  });

  await hover(page, "products");
  await expectOpen(page, "products");

  const link = await center(page.getByTestId("analytics"));

  await page.mouse.move(link.x, link.y);
  await elapse(page, 100);
  await expectOpen(page, "products");
  expect(await log(page)).toEqual(["products"]);
});

test("NV21 the corridor also holds a panel opened by a click: crossing another Trigger toward it switches nothing", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const a = (await trigger(page, "products").boundingBox())!;
  const b = (await trigger(page, "docs").boundingBox())!;
  const transit = { x: b.x + 12, y: b.y + 32 };
  const destination = { x: b.x + 78, y: a.y + 100 };

  await clickOpen(page, "products");
  await page.mouse.move(a.x + a.width - 4, a.y + 12);
  await page.mouse.move(a.x + a.width + 1, a.y + 13);
  await page.mouse.move(transit.x, transit.y, { steps: 5 });
  expect(
    await trigger(page, "docs").evaluate(
      (node, point) => node.contains(document.elementFromPoint(point.x, point.y)),
      transit,
    ),
  ).toBe(true);
  await elapse(page, 200);
  await expectOpen(page, "products");
  await page.mouse.move(destination.x, destination.y, { steps: 7 });
  await elapse(page, 200);
  await expectOpen(page, "products");
  expect(await log(page)).toEqual(["products"]);
});

test("NV22 a click on a hover-opened Trigger keeps its panel and makes it ignore the pointer leaving; a second click closes it; after a click or Escape closes it, the resting pointer reopens nothing", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const products = await hover(page, "products");

  await expectOpen(page, "products");
  await page.mouse.click(products.x, products.y);
  await expectOpen(page, "products");
  await away(page);
  await elapse(page, 300);
  await expectOpen(page, "products");

  await page.mouse.move(products.x, products.y, { steps: 3 });
  await page.mouse.click(products.x, products.y);
  await expectOpen(page, null);
  await elapse(page, 400);
  await expectOpen(page, null);

  await away(page);
  await hover(page, "products");
  await expectOpen(page, "products");
  await page.keyboard.press("Escape");
  await expectOpen(page, null);
  await elapse(page, 400);
  await expectOpen(page, null);
  expect(await log(page)).toEqual(["products", "-", "products", "-"]);
});

test("NV23 a press or focus inside a hover-opened panel makes it ignore the pointer leaving, also during its pending close; with focus inside the open panel, hovering another Trigger switches nothing", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  await hover(page, "products");
  await expectOpen(page, "products");

  const box = await panel(page, "products").boundingBox();
  const blank = { x: box!.x + box!.width - 8, y: box!.y + box!.height - 8 };

  await page.mouse.move(blank.x, blank.y, { steps: 5 });
  await page.mouse.click(blank.x, blank.y);
  await away(page);
  await elapse(page, 300);
  await expectOpen(page, "products");
  await page.keyboard.press("Escape");
  await expectOpen(page, null);

  // Tab into the panel while its close is pending.
  const products = await hover(page, "products");

  await expectOpen(page, "products");
  await trigger(page, "products").focus();
  // Up out of the Trigger, then along: the second move leaves the corridor and starts the close.
  const top = (await trigger(page, "products").boundingBox())!.y - 6;

  await page.mouse.move(products.x, top, { steps: 2 });
  await page.mouse.move(products.x + 4, top);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("analytics")).toBeFocused();
  await elapse(page, 300);
  await expectOpen(page, "products");

  await page.mouse.move(products.x, products.y, { steps: 2 });
  await overTheTop(page, products, "docs");
  await elapse(page, 400);
  await expectOpen(page, "products");
  await expect(page.getByTestId("analytics")).toBeFocused();
});

test("NV24 delays: 0 opens in the hover's own event and closes once the pointer leaves; an invalid openDelay or closeDelay throws a RangeError when an open is scheduled, through Angular's listener error handling, and nothing opens; a closeDelay made invalid while open throws when the close is scheduled, to the ErrorHandler, and the panel stays", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await fixture(page, "navigation-menu", info);
  const message = (name: string) =>
    `Navigation menu ${name} must be a finite number of milliseconds between 0 and 2147483647.`;

  await main(page, { openDelay: 0, closeDelay: 0 });
  await recordAtEnter(page, "products-trigger");
  await hover(page, "products");
  await expectOpen(page, "products");
  expect((await atEnter(page)).at(-1)).toEqual(["products"]);
  await away(page);
  await expectOpen(page, null);
  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  info.annotations.push({ type: "expected-error", description: "invalid delays" });

  // A Trigger's pointerenter throws: Angular reports its listener's error to the application's
  // ErrorHandler, which logs it.
  await main(page, { openDelay: -1, closeDelay: 150 });
  await hover(page, "products");
  await elapse(page, 300);
  await expectOpen(page, null);
  await away(page);

  await main(page, { openDelay: 200, closeDelay: Number.POSITIVE_INFINITY });
  await hover(page, "products");
  await elapse(page, 300);
  await expectOpen(page, null);
  await away(page);

  await expect
    .poll(async () => {
      await drainIssues();

      return runtimeErrors.records.length;
    })
    .toBe(2);
  expect(consoleMessage(runtimeErrors.records[0]!, message("openDelay"))).toBe(true);
  expect(consoleMessage(runtimeErrors.records[1]!, message("closeDelay"))).toBe(true);

  // The corridor's document listener schedules the close: its error goes to the root's injected
  // ErrorHandler, here the fixture's.
  await main(page, { openDelay: 200, closeDelay: 150 });
  await hover(page, "products");
  await expectOpen(page, "products");
  await main(page, { closeDelay: -1 });

  // Down out of the Trigger toward its panel arms the corridor; leaving it schedules the close.
  const products = (await trigger(page, "products").boundingBox())!;
  const middle = products.x + products.width / 2;

  await page.mouse.move(middle, products.y + products.height - 3);
  await page.mouse.move(middle, products.y + products.height + 2);
  await away(page);
  await elapse(page, 300);
  await expectOpen(page, "products");
  expect(await page.evaluate(() => window.navigationMenuFixture!.errors)).toEqual([
    { name: "RangeError", message: message("closeDelay") },
  ]);
  await drainIssues();
  expect(runtimeErrors.records).toHaveLength(2);
});

test("NV25 a hover open scheduled for a Trigger that is removed before openDelay opens nothing", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const point = await center(page.getByTestId("life-trigger"));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  await life(page, { trigger: false });
  await elapse(page, 400);
  await expect(page.getByTestId("life-value")).toHaveText("none");
});

test("NV25 a Trigger remounted under the pointer while an open is pending opens from the new Trigger's own enter", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);
  // Long enough that the first open is still pending when the new Trigger is entered.
  await life(page, { openDelay: 1000 });

  const point = await center(page.getByTestId("life-trigger"));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  await life(page, { trigger: false });
  await expect(page.getByTestId("life-trigger")).toHaveCount(0);
  await life(page, { trigger: true });
  await expect(page.getByTestId("life-trigger")).toHaveCount(1);
  await page.mouse.move(point.x + 1, point.y);
  await expect(page.getByTestId("life-value")).toHaveText("life");
});

test("NV25 a corridor whose Panel is removed holds nothing: the next Trigger entered switches at once", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const a = (await page.getByTestId("life-trigger").boundingBox())!;
  const b = await center(page.getByTestId("life-b-trigger"));
  const point = await center(page.getByTestId("life-trigger"));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  await expect(page.getByTestId("life-value")).toHaveText("life");
  // Out through the bottom edge, toward the panel: the corridor holds.
  await page.mouse.move(point.x, a.y + a.height - 3);
  await page.mouse.move(point.x, a.y + a.height + 2);
  await life(page, { panel: false });
  await expect(page.getByTestId("life-panel")).toHaveCount(0);
  // One move: the enter and the move outside the stale corridor arrive together.
  await page.mouse.move(b.x, b.y);
  await expect(page.getByTestId("life-value")).toHaveText("life-b");
});

test("NV25 a corridor whose Panel is remounted holds nothing: the mouse moving away from the item's parts closes its hover-opened panel after closeDelay", async ({
  page,
}, info) => {
  await fixture(page, "navigation-menu", info);

  const a = (await page.getByTestId("life-trigger").boundingBox())!;
  const point = await center(page.getByTestId("life-trigger"));

  await page.mouse.move(point.x, point.y, { steps: 3 });
  await expect(page.getByTestId("life-value")).toHaveText("life");
  // Out through the bottom edge, toward the panel: the corridor holds past closeDelay.
  await page.mouse.move(point.x, a.y + a.height - 3);
  await page.mouse.move(point.x, a.y + a.height + 2);
  await elapse(page, 240);
  await expect(page.getByTestId("life-value")).toHaveText("life");
  await life(page, { panel: false });
  await life(page, { panel: true });
  await expect(page.getByTestId("life-panel")).not.toHaveAttribute("hidden");

  // Left out of the gap, past the Panel's left edge: the move never crosses the item's parts.
  await page.mouse.move(a.x - 10, a.y + a.height + 2);
  await expect(page.getByTestId("life-value")).toHaveText("none");
  await expect(page.getByTestId("life-panel")).toHaveAttribute("hidden", "");
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("NV26 touch never hovers: a tap opens a panel once and keeps it, a second tap closes it, and a tap outside closes it", async ({
    page,
  }, info) => {
    await fixture(page, "navigation-menu", info);

    await trigger(page, "products").tap();
    await expectOpen(page, "products");
    await elapse(page, 400);
    await expectOpen(page, "products");
    await trigger(page, "products").tap();
    await expectOpen(page, null);
    await elapse(page, 400);
    await expectOpen(page, null);
    await trigger(page, "products").tap();
    await expectOpen(page, "products");
    await page.getByTestId("after").tap();
    await expectOpen(page, null);
    expect(await log(page)).toEqual(["products", "-", "products", "-"]);
  });
});

test.describe("split boundary", () => {
  test("NV10 a Panel in its own hydrate boundary: the hydrated Trigger lacks aria-controls until the Panel hydrates; a request made meanwhile shows the panel once it registers, and a request withdrawn meanwhile leaves it closed", async ({
    page,
  }, info) => {
    // Eager hydration hydrates the Panel's boundary with the rest of the page: the Trigger
    // controls it from the start and a click shows it.
    if (!incremental(info)) {
      await fixture(page, "navigation-menu-split", info);

      const button = page.locator("#split-trigger");
      const region = page.getByTestId("split-panel");

      await expect(button).toHaveAttribute("aria-controls", "split-panel");
      await button.click();
      await expect(region).not.toHaveAttribute("hidden");
      await expect(region).not.toHaveAttribute("inert");
      await expect(page.getByTestId("split-changes")).toHaveText("split");
      return;
    }

    await fixture(page, "navigation-menu-split", info, async () => {
      await expect(page.locator("#split-trigger")).toHaveAttribute("aria-controls", "split-panel");
      await page.evaluate(() => {
        window.navigationMenuSplitTrigger = document.querySelector("#split-trigger");
      });
    });

    const button = page.locator("#split-trigger");
    const region = page.getByTestId("split-panel");
    const boundary = page.getByTestId("split-boundary");

    expect(await button.evaluate((node) => node === window.navigationMenuSplitTrigger)).toBe(true);
    await expect(button).not.toHaveAttribute("aria-controls");
    await expect(boundary).not.toHaveAttribute("data-client-rendered");
    await expect(region).toHaveAttribute("hidden", "");
    await expect(region).not.toHaveAttribute("inert");

    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("split-changes")).toHaveText("split");
    await expect(region).toHaveAttribute("hidden", "");

    await page.getByTestId("split-hydrate").click();
    await expect(boundary).toHaveAttribute("data-client-rendered", "true");
    await expect(button).toHaveAttribute("aria-controls", "split-panel");
    await expect(region).toHaveAttribute(
      "aria-labelledby",
      (await button.getAttribute("id")) ?? "",
    );
    await expect(region).not.toHaveAttribute("hidden");
    await expect(region).not.toHaveAttribute("inert");
    await expect(page.getByTestId("split-changes")).toHaveText("split");
  });

  test("NV10 an Item in its own hydrate boundary: a request made while it is dormant opens its panel once it hydrates and registers, with no valueChange", async ({
    page,
  }, info) => {
    await fixture(page, "navigation-menu-split", info);

    const region = page.getByTestId("split-item-panel");

    await expect(region).toHaveAttribute("hidden", "");

    if (incremental(info)) {
      await expect(page.getByTestId("split-item-boundary")).not.toHaveAttribute(
        "data-client-rendered",
      );
    }

    // An application write of the bound value emits no valueChange.
    await page.getByTestId("split-request-item").click();

    if (incremental(info)) {
      // Dormant: nothing registered the value, so nothing shows yet.
      await expect(region).toHaveAttribute("hidden", "");
      await page.getByTestId("split-item-wake").click();
      await expect(page.getByTestId("split-item-boundary")).toHaveAttribute(
        "data-client-rendered",
        "true",
      );
    }

    await expect(page.locator("#split-item-trigger")).toHaveAttribute("aria-expanded", "true");
    await expect(region).not.toHaveAttribute("hidden");
    await expect(region).not.toHaveAttribute("inert");
    await expect(page.getByTestId("split-changes")).toHaveText("");
  });

  test("NV10 a request withdrawn before the Panel hydrates leaves it closed once it registers", async ({
    page,
  }, info) => {
    await fixture(page, "navigation-menu-split", info);

    const button = page.locator("#split-trigger");
    const region = page.getByTestId("split-panel");

    await button.click();
    await expect(page.getByTestId("split-changes")).toHaveText("split");
    // An application write of the bound value emits no valueChange.
    await page.getByTestId("split-close").click();
    await expect(button).toHaveAttribute("aria-expanded", "false");

    // Eager hydration has no dormant Panel: the withdrawn request has already closed it.
    if (!incremental(info)) {
      await expect(region).toHaveAttribute("hidden", "");
      await expect(region).not.toHaveAttribute("inert");
      return;
    }

    await page.getByTestId("split-hydrate").click();
    await expect(page.getByTestId("split-boundary")).toHaveAttribute(
      "data-client-rendered",
      "true",
    );
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(region).toHaveAttribute("hidden", "");
    await expect(region).not.toHaveAttribute("inert");
  });
});
