import { test, expect } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import {
  assertReferences,
  attachFile,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

// Sort (section 43, SH). SH1 is also the package, type, documentation and Node cycle gates.

type Attributes = Record<string, string | null>;

/** A header or header button: its owned attributes and its rendered text, fixture outputs aside. */
interface Control {
  attributes: Attributes;
  text: string;
}

const names = [
  "aria-sort",
  "data-sort",
  "type",
  "disabled",
  "aria-disabled",
  "data-disabled",
  "aria-pressed",
  "tabindex",
];

/** Every attribute a Sort part binds or composes, and those it promises not to, null when absent. */
async function attributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

/** A header's attributes: marked with `direction` or not. */
function header(direction: string | null = null): Attributes {
  return {
    "aria-sort": direction,
    "data-sort": direction,
    type: null,
    disabled: null,
    "aria-disabled": null,
    "data-disabled": null,
    "aria-pressed": null,
    tabindex: null,
  };
}

/** A Sort Button's attributes: its header's direction, enabled or focusable-disabled. */
function button(direction: string | null = null, { disabled = false } = {}): Attributes {
  return {
    "aria-sort": null,
    "data-sort": direction,
    type: "button",
    disabled: null,
    "aria-disabled": disabled ? "true" : null,
    "data-disabled": disabled ? "" : null,
    "aria-pressed": null,
    tabindex: null,
  };
}

/**
 * Every `th` and every button inside one under `host`, found by the fixture's structure rather
 * than by the attributes under test, keyed by test ID: owned attributes and rendered text without
 * the fixture's own `output` probes (each has a `data-testid`; any other `output` counts).
 */
async function controls(page: Page, host: string): Promise<Record<string, Control>> {
  return page.locator(host).evaluate((root, names) => {
    const result: Record<string, { attributes: Record<string, string | null>; text: string }> = {};
    let index = 0;

    for (const node of root.querySelectorAll("th, th button")) {
      const key = node.getAttribute("data-testid") ?? `untagged ${node.tagName} ${index}`;
      const attributes: Record<string, string | null> = {};

      for (const name of names) {
        attributes[name] = node.getAttribute(name);
      }

      // A nested table is its own root, whose text and surroundings `tableTexts` compares.
      const copy = node.cloneNode(true) as Element;

      for (const excluded of copy.querySelectorAll("output[data-testid], table")) {
        excluded.remove();
      }

      // Text nodes joined by spaces, as adjacent cells and inline parts read.
      const parts: string[] = [];
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);

      while (walker.nextNode()) {
        parts.push((walker.currentNode as Text).data);
      }

      result[key] = { attributes, text: parts.join(" ").replace(/\s+/g, " ").trim() };
      index++;
    }

    return result;
  }, names);
}

/** Each table's attribute names under `host`, keyed by test ID, without Angular's own markers. */
async function roots(page: Page, host: string): Promise<Record<string, string[]>> {
  return page.locator(host).evaluate((root) => {
    const result: Record<string, string[]> = {};

    for (const table of root.querySelectorAll("table")) {
      const attributes = table
        .getAttributeNames()
        .filter((name) => name !== "ngh" && name !== "jsaction" && !name.startsWith("_ng"));

      result[table.getAttribute("data-testid") ?? "untagged"] = attributes.sort((a, b) =>
        a.localeCompare(b),
      );
    }

    return result;
  });
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

/** Waits two frames: a write a click would make, or Angular's replay, has rendered by then. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/**
 * Expects `active` marked with `direction` on its header and its button, and every other column of
 * `table` unmarked on both. A link table's anchors carry no mark of their own.
 */
async function marks(
  page: Page,
  table: string,
  columns: readonly string[],
  active: string | null,
  direction: string | null,
  { links = false } = {},
): Promise<void> {
  for (const column of columns) {
    let mark: string | null = null;

    if (column === active) {
      mark = direction;
    }

    const headerLocator = out(page, `${table}-${column}-header`);
    const control = out(page, `${table}-${column}`);

    await expect
      .poll(() => headerLocator.getAttribute("aria-sort"), `${table} ${column}`)
      .toBe(mark);
    expect(await headerLocator.getAttribute("data-sort"), `${table} ${column}`).toBe(mark);

    if (links) {
      expect(await control.getAttribute("data-sort"), `${table} ${column} link`).toBeNull();
    } else {
      expect(await control.getAttribute("data-sort"), `${table} ${column} button`).toBe(mark);
    }
  }
}

/** Saves each element under its name on the window, for identity checks after hydration. */
async function saveNodes(page: Page, nodes: Record<string, Locator>): Promise<void> {
  for (const [name, locator] of Object.entries(nodes)) {
    await locator.evaluate((element, name) => {
      const saved = ((window as unknown as { sortNodes?: Record<string, Element> }).sortNodes ??=
        {});

      saved[name] = element;
    }, name);
  }
}

/** Whether the element is the node saved under `name`. */
async function sameNode(locator: Locator, name: string): Promise<boolean> {
  return locator.evaluate(
    (element, name) =>
      (window as unknown as { sortNodes: Record<string, Element> }).sortNodes[name] === element,
    name,
  );
}

async function shellAttached(page: Page, info: TestInfo): Promise<void> {
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("setup-readiness")).toHaveAttribute(
    "data-runtime",
    String(info.project.metadata.runtime),
  );
}

/** The `sort` fixture's controls as authored: marks, disabled state and text. */
const expectedControls: Record<string, Control> = {
  "default-name-header": { attributes: header(), text: "Name" },
  "default-name": { attributes: button(), text: "Name" },
  "default-submitted-header": { attributes: header(), text: "Submitted" },
  "default-submitted": { attributes: button(), text: "Submitted" },
  "default-actions-header": { attributes: header(), text: "Actions" },
  "seeded-name-header": { attributes: header(), text: "Name" },
  "seeded-name": { attributes: button(null, { disabled: true }), text: "Name" },
  "seeded-submitted-header": { attributes: header("descending"), text: "Submitted" },
  "seeded-submitted": { attributes: button("descending", { disabled: true }), text: "Submitted" },
  "clearable-name-header": { attributes: header(), text: "Name" },
  "clearable-name": { attributes: button(), text: "Name" },
  "clearable-submitted-header": { attributes: header(), text: "Submitted" },
  "clearable-submitted": { attributes: button(), text: "Submitted" },
  "descending-name-header": { attributes: header(), text: "Name" },
  "descending-name": { attributes: button(), text: "Name" },
  "descending-submitted-header": { attributes: header(), text: "Submitted" },
  "descending-submitted": { attributes: button(), text: "Submitted" },
  "invalid-name-header": { attributes: header(), text: "Name" },
  "invalid-name": { attributes: button(), text: "Name" },
  "invalid-moving-header": { attributes: header(), text: "Moving" },
  "invalid-moving": { attributes: button(), text: "Moving" },
  // The composer's replacement says Submitted ascending and enabled, over the decoys' Name and
  // disabled.
  "composer-name-header": { attributes: header(), text: "Name" },
  "composer-name": { attributes: button(), text: "Name" },
  "composer-submitted-header": { attributes: header("ascending"), text: "Submitted" },
  "composer-submitted": { attributes: button("ascending"), text: "Submitted" },
  // The record headers' keys come from their object columns, never their decoys.
  "record-name-header": { attributes: header("ascending"), text: "Name" },
  "record-name": { attributes: button("ascending"), text: "Name" },
  "record-submitted-header": { attributes: header(), text: "Submitted" },
  "record-submitted": { attributes: button(), text: "Submitted" },
  "outer-name-header": { attributes: header(), text: "Name" },
  "outer-name": { attributes: button(), text: "Name" },
  // Its nested table is a root of its own, whose text `tableTexts` compares.
  "outer-inner-cell": { attributes: header(), text: "" },
  "inner-name-header": { attributes: header("descending"), text: "Name" },
  "inner-name": { attributes: button("descending"), text: "Name" },
};

/** The `sort` fixture's roots carry only their authored static attributes. */
const expectedRoots: Record<string, string[]> = {
  default: ["data-testid", "ogsort"],
  seeded: ["data-testid", "ogsort"],
  clearable: ["clearable", "data-testid", "ogsort"],
  descending: ["clearable", "data-testid", "ogsort", "start"],
  invalid: ["data-testid", "ogsort"],
  composer: ["data-testid", "decoystart", "sortapptable"],
  record: ["data-testid", "ogsort"],
  outer: ["data-testid", "ogsort"],
  inner: ["data-testid", "ogsort"],
};

/**
 * Each table under `host`, keyed by test ID: its whole rendered text, caption included and the
 * fixture's own `output` probes excluded, and the text right around it (the text nodes between it
 * and its nearest sibling elements), where the HTML parser moves text a root would put directly
 * into its `<table>`.
 */
async function tableTexts(
  page: Page,
  host: string,
): Promise<{ tables: Record<string, string>; around: Record<string, string> }> {
  return page.locator(host).evaluate((root) => {
    const tables: Record<string, string> = {};
    const around: Record<string, string> = {};
    const read = (parts: string[]) => parts.join(" ").replace(/\s+/g, " ").trim();

    for (const table of root.querySelectorAll("table")) {
      const key = table.getAttribute("data-testid") ?? "untagged";
      const copy = table.cloneNode(true) as Element;

      for (const probe of copy.querySelectorAll("output[data-testid]")) {
        probe.remove();
      }

      // Text nodes joined by spaces, as adjacent cells read.
      const parts: string[] = [];
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);

      while (walker.nextNode()) {
        parts.push((walker.currentNode as Text).data);
      }

      tables[key] = read(parts);

      const outside: string[] = [];

      for (const step of ["previousSibling", "nextSibling"] as const) {
        for (let node = table[step]; node && !(node instanceof Element); node = node[step]) {
          if (node instanceof Text) {
            outside.push(node.data);
          }
        }
      }

      around[key] = read(outside);
    }

    return { tables, around };
  });
}

/** Every text claim at once: headers and buttons, whole tables and the text around each table. */
async function authoredText(page: Page, host: string, controlMap: Record<string, Control>) {
  return { controls: split(controlMap).texts, ...(await tableTexts(page, host)) };
}

/** The `sort` fixture's tables as authored: captions, header names and rows. */
const expectedTableTexts: Record<string, string> = {
  default:
    "Applications (column headers with buttons are sortable) Name Submitted Actions Beck 2026-11-14 View Adler 2026-11-20 View Okafor 2026-11-02 View",
  seeded: "Seeded, disabled Name Submitted",
  clearable: "Clearable Name Submitted",
  descending: "Descending first, clearable Name Submitted",
  invalid: "Invalid values Name Moving",
  composer: "Composed applications Name Submitted",
  record: "Record columns Name Submitted",
  outer: "Outer Name Inner Name",
  inner: "Inner Name",
};

/** The `sort` fixture's text as authored: no text of Origami's anywhere in or around a root. */
function expectedText() {
  const around: Record<string, string> = {};

  for (const key of Object.keys(expectedTableTexts)) {
    around[key] = "";
  }

  return { controls: split(expectedControls).texts, tables: expectedTableTexts, around };
}

/** A control map's attributes alone, and its texts alone, so each failure names one claim. */
function split(map: Record<string, Control>) {
  const attributes: Record<string, Attributes> = {};
  const texts: Record<string, string> = {};

  for (const [key, control] of Object.entries(map)) {
    attributes[key] = control.attributes;
    texts[key] = control.text;
  }

  return { attributes, texts };
}

const probes = ["default-probe", "seeded-probe", "composer-probe", "invalid-probe"];

test("SH1 server HTML marks only the active header, binds every Sort Button's type and disabled attributes and nothing else, renders no text or live region of its own, and eager and incremental hydration keep the nodes, the attributes and the text", async ({
  page,
}, info) => {
  const host = "acceptance-sort-fixture";
  let server: Record<string, Control> = {};
  let serverRoots: Record<string, string[]> = {};
  const serverProbes: Record<string, string | null> = {};

  const expected = split(expectedControls);

  // Asserted on the held server page, before anything in the browser could change it.
  await fixture(page, "sort", info, async () => {
    server = await controls(page, host);
    serverRoots = await roots(page, host);

    for (const id of probes) {
      serverProbes[id] = await out(page, id).getAttribute("data-state");
    }

    expect(split(server).attributes).toEqual(expected.attributes);
    expect(serverRoots).toEqual(expectedRoots);
    // Rendered text equals the authored text in headers, buttons, captions, whole tables and
    // around each table: Origami adds none.
    expect(await authoredText(page, host, server)).toEqual(expectedText());
    expect(serverProbes).toEqual({
      "default-probe": "none | enabled",
      "seeded-probe": "submitted descending | disabled",
      "composer-probe": "submitted ascending | enabled",
      "invalid-probe": "none | enabled",
    });
  });

  // `fixture` already proved the saved nodes were kept; attributes and text are unchanged too.
  const attached = await controls(page, host);

  expect(split(attached).attributes).toEqual(expected.attributes);
  expect(await roots(page, host)).toEqual(expectedRoots);
  expect(await authoredText(page, host, attached)).toEqual(expectedText());

  // The fixture renders no status or live region beyond its own tagged `output` probes, and
  // Origami adds none: no explicit live region and no implicit one, an untagged `output` (implicit
  // role `status`).
  const html = await (await page.request.get("/sort")).text();
  const liveRegions = [
    "[aria-live]",
    "[role=status]",
    "[role=log]",
    "[role=alert]",
    "output:not([data-testid])",
  ]
    .map((selector) => `${host} ${selector}`)
    .join(", ");

  expect(html).not.toMatch(/role="(?:status|log|alert)"|aria-live=|<output(?![^>]*data-testid)/);
  await expect(page.locator(liveRegions)).toHaveCount(0);
  await expect(out(page, "default-name")).toHaveAccessibleName("Name");
  await expect(out(page, "seeded-submitted-header")).toHaveAttribute("scope", "col");
});

test("SH2 a Sort Button cycles its column from no sort to start, the opposite direction and start again, one write and one sortChange per press", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];
  const name = out(page, "default-name");
  const cells = page.locator("[data-testid=default] tbody td:first-child");

  await marks(page, "default", columns, null, null);
  await name.click();
  await marks(page, "default", columns, "name", "ascending");
  await expect(out(page, "default-changes")).toHaveText("name ascending");
  await expect(cells).toHaveText(["Adler", "Beck", "Okafor"]);

  await name.focus();
  await page.keyboard.press("Enter");
  await marks(page, "default", columns, "name", "descending");
  await expect(out(page, "default-changes")).toHaveText("name ascending,name descending");
  await expect(cells).toHaveText(["Okafor", "Beck", "Adler"]);

  await page.keyboard.press("Space");
  await marks(page, "default", columns, "name", "ascending");
  await frames(page);
  await expect(out(page, "default-changes")).toHaveText(
    "name ascending,name descending,name ascending",
  );
  await expect(out(page, "default-sort")).toHaveText("name ascending");
  await expect(out(page, "default-probe")).toHaveAttribute(
    "data-state",
    "name ascending | enabled",
  );
});

test("SH3 a clearable root's third press on a column clears the sort and removes both attributes", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];
  const name = out(page, "clearable-name");

  await name.focus();
  await page.keyboard.press("Enter");
  await marks(page, "clearable", columns, "name", "ascending");
  await page.keyboard.press("Space");
  await marks(page, "clearable", columns, "name", "descending");
  await name.click();
  await marks(page, "clearable", columns, null, null);
  await frames(page);
  await expect(out(page, "clearable-changes")).toHaveText("name ascending,name descending,none");
});

test("SH4 start descending begins each column descending, and a press from the opposite direction clears a clearable sort, also from a consumer's write", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];
  const name = out(page, "descending-name");

  await name.focus();
  await page.keyboard.press("Space");
  await marks(page, "descending", columns, "name", "descending");
  await page.keyboard.press("Enter");
  await marks(page, "descending", columns, "name", "ascending");
  await name.click();
  await marks(page, "descending", columns, null, null);
  await expect(out(page, "descending-changes")).toHaveText("name descending,name ascending,none");

  // A consumer's write through the binding emits nothing; the press from it clears.
  await out(page, "descending-set-name-ascending").click();
  await marks(page, "descending", columns, "name", "ascending");
  await frames(page);
  await expect(out(page, "descending-changes")).toHaveText("name descending,name ascending,none");
  await name.click();
  await marks(page, "descending", columns, null, null);
  await frames(page);
  await expect(out(page, "descending-changes")).toHaveText(
    "name descending,name ascending,none,none",
  );
});

test("SH5 pressing another column starts it at start and removes the old column's marks", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];

  await out(page, "default-name").click();
  await out(page, "default-name").click();
  await marks(page, "default", columns, "name", "descending");
  await out(page, "default-submitted").click();
  await marks(page, "default", columns, "submitted", "ascending");
  await out(page, "default-name").click();
  await marks(page, "default", columns, "name", "ascending");
  await frames(page);
  await expect(out(page, "default-changes")).toHaveText(
    "name ascending,name descending,submitted ascending,name ascending",
  );
});

test("SH6 Enter and Space press a Sort Button inside a form without submitting it, and focus and the nodes stay", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];
  const name = out(page, "default-name");
  const submitted = out(page, "default-submitted");

  await saveNodes(page, {
    name,
    submitted,
    nameHeader: out(page, "default-name-header"),
    submittedHeader: out(page, "default-submitted-header"),
  });

  // Enabled Sort Buttons are native Tab stops, in order.
  await name.focus();
  await page.keyboard.press("Tab");
  await expect(submitted).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(name).toBeFocused();

  await name.focus();
  await page.keyboard.press("Enter");
  await marks(page, "default", columns, "name", "ascending");
  await expect(name).toBeFocused();
  await page.keyboard.press("Space");
  await marks(page, "default", columns, "name", "descending");
  await expect(name).toBeFocused();
  await submitted.focus();
  await page.keyboard.press("Enter");
  await marks(page, "default", columns, "submitted", "ascending");
  await expect(submitted).toBeFocused();
  await frames(page);

  await expect(out(page, "default-changes")).toHaveText(
    "name ascending,name descending,submitted ascending",
  );
  await expect(out(page, "default-submits")).toHaveText("0");
  expect(await sameNode(name, "name")).toBe(true);
  expect(await sameNode(submitted, "submitted")).toBe(true);
  expect(await sameNode(out(page, "default-name-header"), "nameHeader")).toBe(true);
  expect(await sameNode(out(page, "default-submitted-header"), "submittedHeader")).toBe(true);
});

test("SH7 a disabled root's Sort Buttons stay focusable and write nothing, the guard reads a replacement disabled set earlier in the same task, and disabling inside sortChange keeps focus", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  // Seeded: disabled from the start, Submitted descending.
  const seededName = out(page, "seeded-name");
  const seededSubmitted = out(page, "seeded-submitted");

  expect(await attributes(seededSubmitted)).toEqual(button("descending", { disabled: true }));
  await seededName.focus();
  await page.keyboard.press("Tab");
  await expect(seededSubmitted).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(seededName).toBeFocused();
  // Playwright's actionability treats `aria-disabled` as disabled; a real click still fires.
  await seededSubmitted.click({ force: true });
  await seededName.click({ force: true });
  await expect(out(page, "seeded-clicks")).toHaveText("1");
  await frames(page);
  await expect(out(page, "seeded-changes")).toHaveText("");
  await marks(page, "seeded", ["name", "submitted"], "submitted", "descending");
  await out(page, "seeded-enable").click();
  await expect(seededName).not.toHaveAttribute("aria-disabled", /.*/);
  await seededName.click();
  await marks(page, "seeded", ["name", "submitted"], "name", "ascending");
  await expect(out(page, "seeded-changes")).toHaveText("name ascending");

  // Default: the consumer disables sorting inside the first sortChange.
  const name = out(page, "default-name");

  await out(page, "default-disable-on-change").click();
  await name.focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "default-changes")).toHaveText("name ascending");
  await expect(name).toHaveAttribute("aria-disabled", "true");
  await expect(name).not.toHaveAttribute("disabled", /.*/);
  await expect(name).toBeFocused();
  await page.keyboard.press("Space");
  await frames(page);
  await expect(out(page, "default-changes")).toHaveText("name ascending");
  await expect(out(page, "default-clicks")).toHaveText("name,name");
  await expect(name).toBeFocused();
  await expect(out(page, "default-probe")).toHaveAttribute(
    "data-state",
    "name ascending | disabled",
  );

  // Composer: its replacement `disabled` is set and Name clicked in one task, before any render.
  const composerName = out(page, "composer-name");

  expect(
    await composerName.evaluate((target: HTMLButtonElement) => {
      document.querySelector<HTMLButtonElement>('[data-testid="composer-disable"]')!.click();

      const rendered = target.getAttribute("aria-disabled");

      target.click();

      return rendered;
    }),
  ).toBeNull();
  // The consumer's own listener still gets the click.
  await expect(out(page, "composer-name-delivered")).toHaveText("null");
  await expect(composerName).toHaveAttribute("aria-disabled", "true");
  await expect(out(page, "composer-writes")).toHaveText("");
  await expect(out(page, "composer-sort")).toHaveText("submitted ascending");
  await expect(out(page, "composer-decoy-changes")).toHaveText("0");
});

/** The links' `sort`, `page` and `filter` query parameters, from each link's `href`. */
async function hrefs(page: Page): Promise<Record<string, Record<string, string | null>>> {
  const result: Record<string, Record<string, string | null>> = {};

  for (const column of ["name", "submitted"]) {
    const href = await out(page, `links-${column}`).getAttribute("href");

    expect(href, column).not.toBeNull();

    const params = new URL(href ?? "", "http://localhost").searchParams;

    result[column] = {
      sort: params.get("sort"),
      page: params.get("page"),
      filter: params.get("filter"),
    };
  }

  return result;
}

/** The current URL's `sort`, `page` and `filter` query parameters. */
function location(page: Page): Record<string, string | null> {
  const params = new URL(page.url()).searchParams;

  return { sort: params.get("sort"), page: params.get("page"), filter: params.get("filter") };
}

test("SH8 RouterLinks built from header State keep the other parameters, drop the page and clear the sort on the clear step; the route moves the mark, a refused navigation leaves it, and no click writes the root", async ({
  page,
  context,
}, info) => {
  const columns = ["name", "submitted"];
  const release = await bootstrapHeld(page, "/sort-links?sort=-name&page=3&filter=open", info);
  let server: Awaited<ReturnType<typeof hrefs>>;

  try {
    server = await hrefs(page);
  } finally {
    release();
  }

  await shellAttached(page, info);
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");
  await assertReferences(page, info);
  await stopRetentionObservation(page);

  const from = { sort: null, page: null, filter: "open" };

  expect(server).toEqual({ name: from, submitted: { ...from, sort: "submitted" } });
  expect(await hrefs(page)).toEqual(server);
  await marks(page, "links", columns, "name", "descending", { links: true });

  for (const column of columns) {
    const link = out(page, `links-${column}`);

    for (const name of ["aria-sort", "data-sort", "type", "aria-disabled", "data-disabled"]) {
      await expect(link).not.toHaveAttribute(name, /.*/);
    }
  }

  let requests = Number(await out(page, "links-requests").textContent());
  let navigations = Number(await out(page, "links-navigations").textContent());

  /** One plain activation: the URL, the mark, both destinations and one request and completion. */
  async function activate(
    column: string,
    sort: string | null,
    active: string | null,
    direction: string | null,
    next: Record<string, string | null>,
  ): Promise<void> {
    await out(page, `links-${column}`).click();
    await expect.poll(() => location(page)).toEqual({ ...from, sort });
    await marks(page, "links", columns, active, direction, { links: true });
    await expect(out(page, "links-navigations")).toHaveText(String(++navigations));
    await frames(page);
    await expect(out(page, "links-requests")).toHaveText(String(++requests));
    expect(await hrefs(page)).toEqual({
      name: { ...from, sort: next.name },
      submitted: { ...from, sort: next.submitted },
    });
  }

  await activate("submitted", "submitted", "submitted", "ascending", {
    name: "name",
    submitted: "-submitted",
  });
  await activate("submitted", "-submitted", "submitted", "descending", {
    name: "name",
    submitted: null,
  });

  // A modified click is the browser's: the page keeps its URL, the mark, the destinations and the
  // router's counts.
  const tabs: Page[] = [];
  const collect = (tab: Page) => tabs.push(tab);
  const before = await hrefs(page);

  context.on("page", collect);
  await out(page, "links-name").click({ modifiers: ["ControlOrMeta"] });
  await frames(page);
  await frames(page);
  expect(location(page)).toEqual({ ...from, sort: "-submitted" });
  await marks(page, "links", columns, "submitted", "descending", { links: true });
  expect(await hrefs(page)).toEqual(before);
  await expect(out(page, "links-requests")).toHaveText(String(requests));
  await expect(out(page, "links-navigations")).toHaveText(String(navigations));
  context.off("page", collect);

  for (const tab of tabs) {
    await tab.close();
  }

  // The clear step: no sort, and both links start their column again.
  await activate("submitted", null, null, null, { name: "name", submitted: "submitted" });
  await expect(out(page, "links-route-sort")).toHaveText("none");

  // A refused navigation is requested, cancelled and completes nothing; once it settles the URL,
  // the mark and the destinations stay.
  const cancels = Number(await out(page, "links-cancels").textContent());

  await out(page, "links-block").click();
  await out(page, "links-name").click();
  await expect(out(page, "links-cancels")).toHaveText(String(cancels + 1));
  await frames(page);
  expect(location(page)).toEqual(from);
  await marks(page, "links", columns, null, null, { links: true });
  expect(await hrefs(page)).toEqual({
    name: { ...from, sort: "name" },
    submitted: { ...from, sort: "submitted" },
  });
  await expect(out(page, "links-requests")).toHaveText(String(requests + 1));
  await expect(out(page, "links-navigations")).toHaveText(String(navigations));
  await out(page, "links-unblock").click();

  // Every link click reached the consumer; none wrote the root.
  await expect(out(page, "links-clicks")).toHaveText("5");
  await expect(out(page, "links-writes")).toHaveText("0");
});

/** A node's attributes by name, all of them, keyed with its test ID and whether it is a root. */
interface Tracked {
  key: string;
  root: boolean;
  attributes: Record<string, string>;
}

/**
 * Whether an attribute is one the claim covers: on a header or button every Sort and Button name,
 * `aria-pressed` included; on a root any attribute but Angular's own hydration markers.
 */
function covered(node: Tracked | undefined, name: string): boolean {
  if (node?.root) {
    return name !== "ngh" && name !== "jsaction" && !name.startsWith("_ng");
  }

  return names.includes(name);
}

function coveredAttributes(nodes: Tracked[]): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};

  for (const node of nodes) {
    const kept: Record<string, string> = {};

    for (const [name, value] of Object.entries(node.attributes)) {
      if (covered(node, name)) {
        kept[name] = value;
      }
    }

    result[node.key] = kept;
  }

  return result;
}

test("SH9 eager and incremental hydration reuse the server's roots, headers and buttons and change none of their Sort or Button attributes, also in flight", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/sort", info);
  // Found by the fixture's structure, not by the attributes under test.
  const tracked = page.locator("acceptance-sort-fixture").locator("table, th, th button");
  let snapshot: Tracked[] = [];

  try {
    snapshot = await tracked.evaluateAll((nodes) => {
      const records: { index: number; name: string; old: string | null }[] = [];
      const record = (mutation: MutationRecord) => ({
        index: nodes.indexOf(mutation.target as HTMLElement),
        name: mutation.attributeName ?? "",
        old: mutation.oldValue,
      });
      const observer = new MutationObserver((mutations) => {
        records.push(...mutations.map(record));
      });

      for (const node of nodes) {
        observer.observe(node, { attributes: true, attributeOldValue: true });
      }

      (window as unknown as { sortMutations: () => typeof records }).sortMutations = () => {
        records.push(...observer.takeRecords().map(record));
        observer.disconnect();

        return records;
      };

      return nodes.map((node, index) => {
        const attributes: Record<string, string> = {};

        for (const name of node.getAttributeNames()) {
          attributes[name] = node.getAttribute(name) ?? "";
        }

        return {
          key: node.getAttribute("data-testid") ?? `untagged ${index}`,
          root: node.tagName === "TABLE",
          attributes,
        };
      });
    });
  } finally {
    release();
  }

  await shellAttached(page, info);
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");
  await assertReferences(page, info);
  await stopRetentionObservation(page);

  const after: Tracked[] = await tracked.evaluateAll((nodes) =>
    nodes.map((node, index) => {
      const attributes: Record<string, string> = {};

      for (const name of node.getAttributeNames()) {
        attributes[name] = node.getAttribute(name) ?? "";
      }

      return {
        key: node.getAttribute("data-testid") ?? `untagged ${index}`,
        root: node.tagName === "TABLE",
        attributes,
      };
    }),
  );
  const records = await page.evaluate(() =>
    (
      window as unknown as {
        sortMutations: () => { index: number; name: string; old: string | null }[];
      }
    ).sortMutations(),
  );
  // A record holds the value before a write; the next record of that attribute, or the final
  // value, holds the value it wrote. A write of the same value is no change, so Angular's
  // same-value `type` writes don't count while a clear and restore in one pass does.
  const mutations: { key: string; name: string; from: string | null; to: string | null }[] = [];

  for (const [position, record] of records.entries()) {
    let to: string | null = after[record.index]?.attributes[record.name] ?? null;

    for (const later of records.slice(position + 1)) {
      if (later.index === record.index && later.name === record.name) {
        to = later.old;
        break;
      }
    }

    if (to !== record.old && covered(snapshot[record.index], record.name)) {
      mutations.push({
        key: snapshot[record.index]?.key ?? String(record.index),
        name: record.name,
        from: record.old,
        to,
      });
    }
  }

  await attachFile(
    info,
    "sort-hydration-mutations",
    JSON.stringify({ records, mutations }, null, 2),
    "application/json",
  );
  // Every control SH1 expects and every root, and nothing else.
  const byName = (a: string, b: string) => a.localeCompare(b);

  expect(snapshot.map(({ key }) => key).sort(byName)).toEqual(
    [...Object.keys(expectedControls), ...Object.keys(expectedRoots)].sort(byName),
  );
  expect(coveredAttributes(after)).toEqual(coveredAttributes(snapshot));
  expect(mutations).toEqual([]);
});

test("SH9 a press held in a dormant header block is replayed once and writes from the live sort", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const columns = ["name", "submitted", "status"];
  const name = out(page, "replay-name");
  let server: Attributes[] = [];

  await fixture(page, "sort-block", info, async () => {
    if (!incremental) {
      // Without incremental hydration the server renders the blocks' placeholders.
      await expect(name).toHaveCount(0);

      return;
    }

    server = [await attributes(out(page, "replay-name-header")), await attributes(name)];
  });

  if (incremental) {
    expect(server).toEqual([header("ascending"), button("ascending")]);
    await saveNodes(page, { name });
  }

  await out(page, "replay-set-name-descending").click();
  await expect(out(page, "replay-sort")).toHaveText("name descending");

  if (incremental) {
    // Still dormant: the server's mark stays while the live sort moved.
    await expect(name).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await attributes(out(page, "replay-name-header"))).toEqual(header("ascending"));
  } else {
    await marks(page, "replay", columns, "name", "descending");
  }

  await name.click();
  await expect(out(page, "replay-sort")).toHaveText("none");
  await marks(page, "replay", columns, null, null);
  await frames(page);
  await expect(out(page, "replay-changes")).toHaveText("none");
  await expect(out(page, "replay-presses")).toHaveText("name");

  if (incremental) {
    await expect(name).toHaveAttribute("data-block-hydrated", "true");
    expect(await sameNode(name, "name")).toBe(true);
  }
});

test("SH9 a press held in a dormant header block of a root disabled meanwhile reaches the consumer once and writes nothing", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const name = out(page, "disabled-name");

  await fixture(page, "sort-block", info);

  if (incremental) {
    expect(await attributes(name)).toEqual(button());
    await saveNodes(page, { name });
  } else {
    await expect(name).toHaveCount(1);
  }

  await out(page, "disabled-disable").click();
  // The root's `disabled` is an input binding: wait until Angular has refreshed it.
  await expect(out(page, "disabled-probe")).toHaveAttribute("data-state", "none | disabled");

  if (incremental) {
    // Still dormant, the button shows the server's enabled attributes.
    await expect(name).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await attributes(name)).toEqual(button());
  }

  await name.click({ force: true });
  await expect(out(page, "disabled-presses")).toHaveText("name");
  await expect(name).toHaveAttribute("aria-disabled", "true");
  await frames(page);
  await expect(out(page, "disabled-presses")).toHaveText("name");
  await expect(out(page, "disabled-changes")).toHaveText("");
  await expect(out(page, "disabled-sort")).toHaveText("none");

  if (incremental) {
    await expect(name).toHaveAttribute("data-block-hydrated", "true");
    expect(await sameNode(name, "name")).toBe(true);
  }
});

// Observes Angular, not Origami: Angular drops a dormant server slot the live view no longer has,
// so its queued click reaches no listener. No Sort code runs on that path, so no Origami mutation
// can redden it; it guards the README's and SPEC's description of Angular's behavior.
test("SH9 observes Angular-owned behavior: a press held on a dormant header slot the live view removed reaches no Sort listener and writes nothing", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const status = out(page, "removed-status");

  await fixture(page, "sort-block", info);
  await expect(status).toHaveCount(1);
  await out(page, "removed-drop-status").click();

  if (!incremental) {
    // The live block drops the slot at once; nothing can be pressed there.
    await expect(status).toHaveCount(0);
    await frames(page);
    await expect(out(page, "removed-changes")).toHaveText("");

    return;
  }

  // Dormant, the block still shows the server's Status slot.
  await expect(status).not.toHaveAttribute("data-block-hydrated", /.*/);
  await status.click();
  await expect(out(page, "removed-name")).toHaveAttribute("data-block-hydrated", "true");
  await expect(status).toHaveCount(0);
  await frames(page);
  await frames(page);
  await expect(out(page, "removed-changes")).toHaveText("");
  await expect(out(page, "removed-presses")).toHaveText("");
  await expect(out(page, "removed-sort")).toHaveText("none");
});

test("SH9 a same-tab RouterLink click in a dormant header block navigates once to the live destination and makes no Sort write", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const link = out(page, "link-name");
  const serverHref = "/sort-block?linkSort=-name&filter=open";
  let server: string | null = null;

  await fixture(page, "sort-block?linkSort=name&page=3&filter=open", info, async () => {
    if (incremental) {
      server = await link.getAttribute("href");
    }
  });

  if (incremental) {
    expect(server).toBe(serverHref);
    await saveNodes(page, { link });
  } else {
    await expect(link).toHaveCount(1);
  }

  // The route moves to Name descending outside the block.
  await out(page, "link-set-name-descending").click();
  await expect(out(page, "link-route-sort")).toHaveText("name descending");

  if (incremental) {
    // Dormant: the server's href and mark stay.
    await expect(link).not.toHaveAttribute("data-block-hydrated", /.*/);
    await expect(link).toHaveAttribute("href", serverHref);
    await expect(out(page, "link-name-header")).toHaveAttribute("aria-sort", "ascending");
  }

  const navigations = Number(await out(page, "link-navigations").textContent());
  const requests = Number(await out(page, "link-requests").textContent());

  await link.click();
  // The live sort is Name descending, so the clearable root's next clears it.
  await expect
    .poll(() => {
      const params = new URL(page.url()).searchParams;

      return [params.get("linkSort"), params.get("page"), params.get("filter")];
    })
    .toEqual([null, null, "open"]);
  await expect(out(page, "link-route-sort")).toHaveText("none");
  await expect(out(page, "link-name-header")).not.toHaveAttribute("aria-sort", /.*/);
  await expect(out(page, "link-navigations")).toHaveText(String(navigations + 1));
  await frames(page);
  await expect(out(page, "link-requests")).toHaveText(String(requests + 1));
  await expect(out(page, "link-clicks")).toHaveText("1");
  await expect(out(page, "link-writes")).toHaveText("0");

  if (incremental) {
    await expect(link).toHaveAttribute("data-block-hydrated", "true");
    expect(await sameNode(link, "link")).toBe(true);
  }
});

test("SH9 sibling roots with the same keys in blocks hydrated in reverse order each mark and write only their own table", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const a = out(page, "sibling-a-name");
  const b = out(page, "sibling-b-name");

  await fixture(page, "sort-block", info);

  if (incremental) {
    expect(await attributes(out(page, "sibling-a-name-header"))).toEqual(header("descending"));
    expect(await attributes(out(page, "sibling-b-name-header"))).toEqual(header("descending"));
    await saveNodes(page, { a, b, aHeader: out(page, "sibling-a-name-header") });
  }

  await b.click();
  await expect(out(page, "sibling-b-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "sibling-b-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "sibling-a-changes")).toHaveText("");
  await expect(out(page, "sibling-a-name-header")).toHaveAttribute("aria-sort", "descending");

  if (incremental) {
    await expect(b).toHaveAttribute("data-block-hydrated", "true");
    // A is still dormant, on its server nodes with the server's attributes.
    await expect(a).not.toHaveAttribute("data-block-hydrated", /.*/);
    expect(await attributes(a)).toEqual(button("descending"));
    expect(await sameNode(a, "a")).toBe(true);
    expect(await sameNode(out(page, "sibling-a-name-header"), "aHeader")).toBe(true);
  }

  await a.click();
  await expect(out(page, "sibling-a-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "sibling-a-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "sibling-b-changes")).toHaveText("name ascending");
  await expect(out(page, "sibling-b-name-header")).toHaveAttribute("aria-sort", "ascending");

  if (incremental) {
    await expect(a).toHaveAttribute("data-block-hydrated", "true");
    expect(await sameNode(a, "a")).toBe(true);
    expect(await sameNode(b, "b")).toBe(true);
  }
});

test("SH10 composers: replacement root Options over decoys, a header key from a composer's own object input, child-view buttons and nested independent tables", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name", "submitted"];
  const composerName = out(page, "composer-name");

  // Composer: before any press, its replacement holds Submitted ascending and enabled sorting,
  // over the decoys' Name ascending and disabled.
  await marks(page, "composer", columns, "submitted", "ascending");
  await expect(out(page, "composer-probe")).toHaveAttribute(
    "data-state",
    "submitted ascending | enabled",
  );
  expect(await attributes(composerName)).toEqual(button());
  expect(await attributes(out(page, "composer-submitted"))).toEqual(button("ascending"));

  // Then start descending, clearable, a plain writable sort.
  for (const [sort, direction] of [
    ["name descending", "descending"],
    ["name ascending", "ascending"],
    ["none", null],
  ] as const) {
    await composerName.click();
    await expect(out(page, "composer-sort")).toHaveText(sort);
    await marks(page, "composer", columns, direction === null ? null : "name", direction);
    await expect(out(page, "composer-probe")).toHaveAttribute("data-state", `${sort} | enabled`);
  }

  await expect(out(page, "composer-writes")).toHaveText("name descending,name ascending,none");
  await expect(out(page, "composer-name-delivered")).toHaveText("null,null,null");
  await frames(page);
  await expect(out(page, "composer-decoy-changes")).toHaveText("0");

  // Record: keys from the composers' object columns; the decoy `name` marks nothing.
  await marks(page, "record", columns, "name", "ascending");
  await expect(out(page, "record-name-next")).toHaveText("name descending");
  await expect(out(page, "record-submitted-next")).toHaveText("submitted ascending");
  await out(page, "record-submitted").click();
  await marks(page, "record", columns, "submitted", "ascending");
  await expect(out(page, "record-changes")).toHaveText("submitted ascending");
  await expect(out(page, "record-submitted-next")).toHaveText("submitted descending");

  // Nested: the inner button follows the inner root only.
  await out(page, "inner-name").click();
  await expect(out(page, "inner-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "inner-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "outer-changes")).toHaveText("");
  await expect(out(page, "outer-name-header")).not.toHaveAttribute("aria-sort", /.*/);
  await out(page, "outer-name").click();
  await expect(out(page, "outer-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "outer-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "inner-changes")).toHaveText("name ascending");
});

test("SH10 a table nested in a deferred block under an outer root resolves to its own root, and its nodes stay through its hydration and both presses", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const inner = out(page, "nest-inner-name");
  const nested = {
    inner,
    innerHeader: out(page, "nest-inner-name-header"),
    outer: out(page, "nest-outer-name"),
    outerHeader: out(page, "nest-outer-name-header"),
  };

  // As `fixture` does, but the shared retention observation keeps watching every saved server
  // node, the dormant inner table's included, through the inner block's hydration and both
  // presses, so a removal, reinsertion or duplicate in flight fails here, not only a final swap.
  const release = await bootstrapHeld(page, "/sort-block", info);

  try {
    if (incremental) {
      expect(await attributes(out(page, "nest-inner-name-header"))).toEqual(header("descending"));
    } else {
      // Without incremental hydration the server renders the block's placeholder.
      await expect(inner).toHaveCount(0);
    }
  } finally {
    release();
  }

  await shellAttached(page, info);
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");
  await assertReferences(page, info);

  if (incremental) {
    await expect(inner).not.toHaveAttribute("data-block-hydrated", /.*/);
  } else {
    // Without incremental hydration the block renders on idle.
    await expect(inner).toHaveCount(1);
  }

  // The server's nodes (incremental) or the first rendered ones (eager), kept through both presses.
  await saveNodes(page, nested);

  await inner.click();
  await expect(out(page, "nest-inner-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "nest-inner-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "nest-outer-changes")).toHaveText("");
  await expect(out(page, "nest-outer-name-header")).not.toHaveAttribute("aria-sort", /.*/);

  if (incremental) {
    await expect(inner).toHaveAttribute("data-block-hydrated", "true");
  }

  await out(page, "nest-outer-name").click();
  await expect(out(page, "nest-outer-name-header")).toHaveAttribute("aria-sort", "ascending");
  await expect(out(page, "nest-outer-changes")).toHaveText("name ascending");
  await frames(page);
  await expect(out(page, "nest-inner-changes")).toHaveText("name ascending");
  await expect(out(page, "nest-inner-name-header")).toHaveAttribute("aria-sort", "ascending");

  // Marks and writes are right; now the structure: no saved node was removed, reinserted or
  // duplicated at any point since the server's HTML, and the four controls are the same nodes.
  await assertReferences(page, info);
  await stopRetentionObservation(page);

  for (const [name, locator] of Object.entries(nested)) {
    expect(await sameNode(locator, name), name).toBe(true);
  }
});

test("SH11 a value that isn't a descriptor marks nothing and the next press starts at start; a header whose key changes is marked by key", async ({
  page,
}, info) => {
  await fixture(page, "sort", info);

  const columns = ["name"];
  const name = out(page, "invalid-name");
  const moving = out(page, "invalid-moving-header");
  let changes: string[] = [];

  /** The moving header's mark, on the header and its button, `null` for unmarked. */
  async function moved(direction: string | null): Promise<void> {
    await expect.poll(() => moving.getAttribute("aria-sort")).toBe(direction);
    expect(await moving.getAttribute("data-sort")).toBe(direction);
    expect(await out(page, "invalid-moving").getAttribute("data-sort")).toBe(direction);
  }

  for (const kind of ["asc", "string", "number"]) {
    await out(page, `invalid-set-${kind}`).click();
    await expect(out(page, "invalid-probe")).toHaveAttribute("data-state", "none | enabled");
    await marks(page, "invalid", columns, null, null);
    await moved(null);
    await name.click();
    changes = [...changes, "name ascending"];
    await marks(page, "invalid", columns, "name", "ascending");
    await expect(out(page, "invalid-changes")).toHaveText(changes.join(","));
  }

  // With Name ascending, the moving header is marked while its key is `name`.
  await moved(null);
  await expect(out(page, "invalid-moving-next")).toHaveText("status ascending");
  await out(page, "invalid-move-to-name").click();
  await moved("ascending");
  await expect(out(page, "invalid-moving-next")).toHaveText("name descending");
  await out(page, "invalid-move-to-status").click();
  await moved(null);
  await expect(out(page, "invalid-moving-next")).toHaveText("status ascending");
  await frames(page);
  await expect(out(page, "invalid-changes")).toHaveText(changes.join(","));
});
