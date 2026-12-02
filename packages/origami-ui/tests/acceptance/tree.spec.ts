import type { BrowserContext, Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import { attachFile, bootstrapHeld, fixture } from "./observation.js";

// Tree (section 49, TR). TR1's Node half is ssr-checks.mjs and tree-checks.mjs; its package,
// type and documentation half is the P/D gates.

type Attributes = Record<string, string | null>;

type Flag =
  | "rtl"
  | "filesDisabled"
  | "redirect"
  | "fallbackDisabled"
  | "rewrite"
  | "hostDisabled"
  | "locked"
  | "frozen"
  | "cancelKeys"
  | "vegGroup"
  | "multiMounted"
  | "collapseOnKey"
  | "collapseOnFocus"
  | "composedFrozen"
  | "remountShown"
  | "stealFocus"
  | "dropGroupOnFocus"
  | "thirdClick"
  | "earlyShown";

type ValueSection = "files" | "fallback" | "lazy" | "animated" | "nested" | "inner" | "remount";

type ExpandedSection =
  | "files"
  | "multi"
  | "fallback"
  | "reveal"
  | "lazy"
  | "animated"
  | "field"
  | "children"
  | "siblings"
  | "remount";

/** The fixture as `window.treeFixture` exposes it; only the members the cases call. */
interface TreeFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  readonly multiValue: { set(value: readonly string[]): void };
  readonly dateValue: { set(value: string): void };
  readonly replacedValue: { set(value: string | null): void };
  readonly replacedDisabled: { set(value: boolean): void };
  seed(section: ValueSection, value: string | null): void;
  seedExpanded(section: ExpandedSection, value: readonly string[]): void;
  resolveLazy(): void;
}

interface TreeWindow {
  readonly treeFixture: TreeFixture;
}

const names = [
  "role",
  "type",
  "tabindex",
  "hidden",
  "aria-level",
  "aria-expanded",
  "aria-selected",
  "aria-disabled",
  "aria-multiselectable",
  "data-expanded",
  "data-selected",
  "data-disabled",
  "disabled",
  "aria-label",
  "aria-labelledby",
  "aria-describedby",
  "aria-invalid",
  "aria-required",
];

/** Every attribute a Tree part binds or must not bind, null when absent. */
async function attributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function flag(page: Page, name: Flag, value: boolean): Promise<void> {
  await page.evaluate(
    ([name, value]) => {
      (window as unknown as TreeWindow).treeFixture.flags[name].set(value);
    },
    [name, value] as const,
  );
  await frames(page);
}

/** An external selection write, rendered before it returns. */
async function seed(page: Page, section: ValueSection, value: string | null): Promise<void> {
  await page.evaluate(
    ([section, value]) => {
      (window as unknown as TreeWindow).treeFixture.seed(section, value);
    },
    [section, value] as const,
  );
  await frames(page);
}

/** An external expansion write, rendered before it returns. */
async function seedExpanded(
  page: Page,
  section: ExpandedSection,
  value: readonly string[],
): Promise<void> {
  await page.evaluate(
    ([section, value]) => {
      (window as unknown as TreeWindow).treeFixture.seedExpanded(section, value);
    },
    [section, value] as const,
  );
  await frames(page);
}

async function expectFocused(locator: Locator): Promise<void> {
  await expect
    .poll(() => locator.evaluate((element) => element === document.activeElement))
    .toBe(true);
}

/** The test IDs of the root's items holding `tabindex="0"`, in DOM order. */
async function stops(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const found: string[] = [];

    for (const item of element.querySelectorAll('[role="treeitem"][tabindex="0"]')) {
      found.push(item.getAttribute("data-testid") ?? "");
    }

    return found;
  });
}

async function expectStops(root: Locator, expected: string[]): Promise<void> {
  await expect.poll(() => stops(root)).toEqual(expected);
}

/** The test IDs of the root's selected items (`aria-selected="true"` with `data-selected`). */
async function selected(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const found: string[] = [];

    for (const item of element.querySelectorAll('[role="treeitem"]')) {
      const id = item.getAttribute("data-testid") ?? "";
      const isSelected = item.getAttribute("aria-selected") === "true";

      if (isSelected !== item.hasAttribute("data-selected")) {
        found.push(`${id} with mismatched data-selected`);
      }

      if (isSelected) {
        found.push(id);
      }
    }

    return found;
  });
}

/**
 * Records, at the window, whether each later non-modifier keydown's default was prevented; then
 * cancels Alt chords, so Back never navigates.
 */
async function recordPrevented(page: Page): Promise<void> {
  await page.evaluate(() => {
    const prevented: boolean[] = [];

    (window as unknown as { prevented: boolean[] }).prevented = prevented;
    const modifiers = ["Shift", "Control", "Alt", "Meta"];

    window.addEventListener("keydown", (event) => {
      if (!modifiers.includes(event.key)) {
        prevented.push(event.defaultPrevented);
      }

      if (event.altKey) {
        event.preventDefault();
      }
    });
  });
}

async function prevented(page: Page): Promise<boolean[]> {
  return page.evaluate(() => (window as unknown as { prevented: boolean[] }).prevented.splice(0));
}

/** The keydown fields a synthetic key sets. */
interface KeyInit {
  readonly key: string;
  readonly isComposing?: boolean;
  readonly shiftKey?: boolean;
}

/** Dispatches one synthetic keydown on `locator`'s element. */
async function dispatchKey(locator: Locator, init: KeyInit): Promise<boolean> {
  return locator.evaluate((element, init) => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

    element.dispatchEvent(event);

    return event.defaultPrevented;
  }, init);
}

type InspectorPage = Page & {
  _connection: {
    toImpl(page: Page): {
      delegate: {
        _session: { send<T>(method: string, params?: Record<string, unknown>): Promise<T> };
      };
    };
  };
};

/**
 * The engine's own accessible name for an element: Chromium's accessibility tree through CDP,
 * WebKit's through the pinned in-process Inspector session prototype-1 used. Firefox exposes
 * neither, so it returns null there and the case falls back to Playwright's computed name.
 */
async function nativeName(
  page: Page,
  context: BrowserContext,
  browserName: string,
  testId: string,
): Promise<string | null> {
  const selector = `[data-testid="${testId}"]`;

  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", {
      nodeId,
      fetchRelatives: false,
    });

    await cdp.detach();

    return String(nodes[0]?.name?.value ?? "");
  }

  if (browserName === "webkit") {
    const session = (page as InspectorPage)._connection.toImpl(page).delegate._session;
    const { root } = await session.send<{ root: { nodeId: number } }>("DOM.getDocument");
    const { nodeId } = await session.send<{ nodeId: number }>("DOM.querySelector", {
      nodeId: root.nodeId,
      selector,
    });
    const { properties } = await session.send<{ properties: { label: string } }>(
      "DOM.getAccessibilityPropertiesForNode",
      { nodeId },
    );

    return properties.label;
  }

  return null;
}

const serverParts = [
  "files",
  "projects",
  "projects-toggle",
  "projects-group",
  "report",
  "drafts",
  "drafts-toggle",
  "drafts-group",
  "zebra-notes",
  "queue",
  "notes",
  "archive",
  "archive-toggle",
  "archive-group",
  "old",
  "zebra-desk",
  "multi",
  "fruits",
  "apple",
  "cherry",
  "veg",
  "veg-group",
  "fallback",
  "locked",
  "locked-toggle",
  "locked-a",
  "locked-b",
  "closed",
  "closed-group",
  "closed-a",
  "open-leaf",
  "outer-group",
  "inner-group",
  "sealed-group",
  "remote",
  "remote-group",
  "field-single",
  "field-multiple",
  "children",
  "child-open",
  "child-open-group",
  "child-open-file",
  "child-closed",
  "child-closed-group",
  "child-closed-file",
  "child-lazy",
  "child-lazy-group",
  "nested-host",
  "inner-a",
];

interface AttachTrace {
  /** The files' `tabindex="0"` items when each observer batch was delivered. */
  readonly batches: string[][];
  /** The files' `tabindex="0"` items at every animation frame from before attach. */
  readonly frames: string[][];
  stop: boolean;
}

test("TR1 server HTML carries the tree, every item's role, level, selection, expansion and disabled attributes, the Groups' hidden, the Toggles' button attributes, one tab stop per tree and the Field ARIA; eager and incremental hydration keep the nodes and the settled attributes, with one stop at every observer batch and frame of the attach; a branch row the recipe names is named by its own text, not its Toggle's", async ({
  page,
  context,
  browserName,
}, info) => {
  const server: Record<string, Attributes> = {};
  let labelId: string | null = null;
  let descriptionId: string | null = null;

  await fixture(page, "tree", info, async () => {
    for (const id of serverParts) {
      server[id] = await attributes(out(page, id));
    }

    labelId = await out(page, "field-label").getAttribute("id");
    descriptionId = await out(page, "field-description").getAttribute("id");
    await out(page, "files").evaluate((root) => {
      const trace: AttachTrace = { batches: [], frames: [], stop: false };

      function stopsNow(): string[] {
        const found: string[] = [];

        for (const item of root.querySelectorAll('[role="treeitem"][tabindex="0"]')) {
          found.push(item.getAttribute("data-testid") ?? "");
        }

        return found;
      }

      function sample(): void {
        if (trace.stop) {
          return;
        }

        trace.frames.push(stopsNow());
        requestAnimationFrame(sample);
      }

      (window as unknown as { treeTrace: AttachTrace }).treeTrace = trace;
      requestAnimationFrame(sample);
      new MutationObserver(() => {
        trace.batches.push(stopsNow());
      }).observe(root, { subtree: true, attributes: true, attributeFilter: ["tabindex"] });
    });
  });

  const none = Object.fromEntries(names.map((name) => [name, null]));

  expect(server["files"]).toEqual({ ...none, role: "tree", "aria-label": "Files" });
  expect(server["multi"]).toEqual({
    ...none,
    role: "tree",
    "aria-label": "Produce",
    "aria-multiselectable": "true",
  });
  expect(server["projects"]).toEqual({
    ...none,
    role: "treeitem",
    tabindex: "-1",
    "aria-level": "1",
    "aria-expanded": "true",
    "aria-selected": "false",
    "data-expanded": "",
    "aria-label": "Projects",
  });
  expect(server["projects-toggle"]).toEqual({
    ...none,
    type: "button",
    tabindex: "-1",
    "aria-expanded": "true",
    "data-expanded": "",
    "aria-label": "Toggle Projects",
  });
  expect(server["projects-group"]).toEqual({ ...none, role: "group", "data-expanded": "" });
  expect(server["report"]).toEqual({
    ...none,
    role: "treeitem",
    tabindex: "0",
    "aria-level": "2",
    "aria-selected": "true",
    "data-selected": "",
    "aria-label": "report.pdf",
  });
  expect(server["drafts"]).toMatchObject({
    "aria-level": "2",
    "aria-expanded": "false",
    "data-expanded": null,
    tabindex: "-1",
  });
  expect(server["drafts-toggle"]).toMatchObject({ "aria-expanded": "false", tabindex: "-1" });
  expect(server["drafts-group"]).toEqual({ ...none, role: "group", hidden: "" });
  expect(server["zebra-notes"]).toMatchObject({ "aria-level": "3", "aria-expanded": null });
  expect(server["archive-group"]).toMatchObject({ hidden: "" });
  expect(server["old"]).toMatchObject({ "aria-level": "2", tabindex: "-1" });
  expect(server["zebra-desk"]).toMatchObject({
    "aria-level": "1",
    "aria-expanded": null,
    tabindex: "-1",
  });

  // Multiple with nothing selected: the first visible enabled item holds the stop.
  expect(server["fruits"]).toMatchObject({ tabindex: "0", "aria-selected": "false" });
  expect(server["apple"]).toMatchObject({ tabindex: "-1", "aria-level": "2" });
  expect(server["cherry"]).toMatchObject({
    "aria-disabled": "true",
    "data-disabled": "",
    tabindex: "-1",
  });
  expect(server["veg"]).toMatchObject({ "aria-expanded": "false" });
  expect(server["veg-group"]).toMatchObject({ hidden: "" });

  // A disabled branch disables its subtree; the first visible enabled item holds the stop.
  expect(server["locked"]).toMatchObject({
    "aria-disabled": "true",
    "data-disabled": "",
    "aria-expanded": "true",
    tabindex: "-1",
  });
  expect(server["locked-toggle"]).toMatchObject({
    disabled: "",
    "aria-disabled": "true",
    "data-disabled": "",
    tabindex: "-1",
  });
  expect(server["locked-a"]).toMatchObject({ "aria-disabled": "true", tabindex: "-1" });
  expect(server["locked-b"]).toMatchObject({ "aria-disabled": "true", tabindex: "-1" });
  expect(server["closed"]).toMatchObject({ "aria-disabled": null, tabindex: "0" });
  expect(server["closed-group"]).toMatchObject({ hidden: "" });
  expect(server["closed-a"]).toMatchObject({ "aria-disabled": "true", tabindex: "-1" });

  // Opted-in until-found Groups render ordinary hidden on the server, as does a disabled one.
  expect(server["sealed-group"]?.["hidden"]).toBe("");
  // A lazy branch is a branch before its children exist.
  expect(server["remote"]).toMatchObject({ "aria-expanded": "false", tabindex: "0" });
  expect(server["remote-group"]).toMatchObject({ hidden: "" });

  expect(labelId).toMatch(/\S/);
  expect(descriptionId).toMatch(/\S/);
  expect(server["field-single"]).toMatchObject({
    role: "tree",
    "aria-labelledby": labelId,
    "aria-describedby": descriptionId,
    "aria-required": "true",
    "aria-invalid": null,
  });
  expect(server["field-multiple"]).toMatchObject({
    role: "tree",
    "aria-multiselectable": "true",
    "aria-invalid": null,
  });
  expect(server["field-multiple"]?.["aria-required"]).not.toBe("true");

  // Groups in a child component of their item.
  expect(server["child-open"]).toMatchObject({ "aria-expanded": "true", tabindex: "0" });
  expect(server["child-open-group"]).toMatchObject({ hidden: null, "data-expanded": "" });
  expect(server["child-open-file"]).toMatchObject({ "aria-level": "2" });
  expect(server["child-closed"]).toMatchObject({ "aria-expanded": "false" });
  expect(server["child-closed-group"]).toMatchObject({ hidden: "" });
  expect(server["child-closed-file"]).toMatchObject({ "aria-level": "2" });
  expect(server["child-lazy"]).toMatchObject({ "aria-expanded": "false" });
  expect(server["child-lazy-group"]).toMatchObject({ hidden: "" });

  // A tree inside another tree's item is independent: its items start at level 1.
  expect(server["inner-a"]).toMatchObject({ "aria-level": "1", tabindex: "0" });

  // `fixture` already proved the saved nodes were kept; their attributes are unchanged too, except
  // the opted-in Groups' `hidden`: the server can't detect `beforematch`, so it renders ordinary
  // hidden, which the client makes `until-found` where the engine supports it (Collapsible's rule).
  const supported = await page.evaluate(() => "onbeforematch" in document.body);
  let revealable = "";

  if (supported) {
    revealable = "until-found";
  }

  for (const id of serverParts) {
    let expected = server[id];

    if (id === "outer-group" || id === "inner-group") {
      expect(server[id]?.["hidden"], id).toBe("");
      expected = { ...server[id], hidden: revealable };
    }

    expect(await attributes(out(page, id)), id).toEqual(expected);
  }

  await expect(out(page, "child-lazy-file")).toHaveCount(0);
  await frames(page);

  const trace = await page.evaluate(() => {
    const recorded = (window as unknown as { treeTrace: AttachTrace }).treeTrace;

    recorded.stop = true;

    return recorded;
  });

  await attachFile(info, "tree-attach-trace", JSON.stringify(trace, null, 2), "application/json");
  expect(trace.frames.length).toBeGreaterThan(1);

  for (const [index, batch] of trace.batches.entries()) {
    expect(batch, `observer batch ${index}`).toEqual(["report"]);
  }

  for (const [index, frame] of trace.frames.entries()) {
    expect(frame, `frame ${index}`).toEqual(["report"]);
  }

  await expect(out(page, "files")).toHaveAccessibleName("Files");
  await expect(out(page, "projects-toggle")).toHaveAccessibleName("Toggle Projects");

  // The recipe's row `aria-label` keeps the named Toggle out of the branch's name: without it,
  // every engine names Projects "Toggle Projects Projects".
  for (const [id, name] of [
    ["projects", "Projects"],
    ["drafts", "Drafts"],
    ["report", "report.pdf"],
  ] as const) {
    await expect(out(page, id)).toHaveAccessibleName(name);

    const native = await nativeName(page, context, browserName, id);

    if (native !== null) {
      expect(native, `${browserName} native name of ${id}`).toBe(name);
    }
  }
  await expect(out(page, "field-single")).toHaveAccessibleName("Folder");
  await expect(out(page, "field-single")).toHaveAccessibleDescription("Pick one folder.");
  await expect(out(page, "files-writes")).toHaveText("0");
  await expect(out(page, "files-expansions")).toHaveText("0");
});

test("TR2 Down, Up, Home and End move between visible items without wrapping; Right expands a closed branch, then enters it; Left collapses an open branch, then moves to the parent; every handled chord prevents its default, endpoints too, plain arrows never write, and a keydown bubbled from row content does nothing", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  await out(page, "files-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "report"));
  await prevented(page);

  // Drafts is collapsed: its mounted children are skipped.
  for (const id of ["drafts", "notes", "archive", "zebra-desk"]) {
    await page.keyboard.press("ArrowDown");
    await expectFocused(out(page, id));
  }

  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "zebra-desk"));
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "archive"));
  await page.keyboard.press("Home");
  await expectFocused(out(page, "projects"));
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "projects"));
  await page.keyboard.press("End");
  await expectFocused(out(page, "zebra-desk"));
  expect(await prevented(page)).toEqual([true, true, true, true, true, true, true, true, true]);

  // Right on a leaf and Left at level 1 do nothing but are still handled.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "zebra-desk"));
  expect(await prevented(page)).toEqual([true, true]);

  await out(page, "drafts").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "files-expanded")).toHaveText("projects,drafts");
  await expect(out(page, "drafts")).toHaveAttribute("aria-expanded", "true");
  await expect(out(page, "drafts-group")).not.toHaveAttribute("hidden", /.*/);
  await expectFocused(out(page, "drafts"));
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "zebra-notes"));
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "queue"));
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "drafts"));
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await expectFocused(out(page, "drafts"));
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "projects"));
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "files-expanded")).toHaveText("none");
  await expectFocused(out(page, "projects"));
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "archive"));
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await expect(out(page, "files-expansions")).toHaveText("4");
  await expect(out(page, "files-writes")).toHaveText("0");
  await expect(out(page, "files-value")).toHaveText("report");

  // A keydown bubbled from row content isn't the item's: nothing expands.
  const bubbled = await dispatchKey(out(page, "drafts-label"), { key: "ArrowRight" });

  expect(bubbled).toBe(false);
  await frames(page);
  await expect(out(page, "files-expanded")).toHaveText("projects");
});

test("TR3 in a mixed-direction tree each item reads its own direction: under a right-to-left branch Left expands and enters and Right returns and collapses, while left-to-right items keep Right forward", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await flag(page, "rtl", true);

  await out(page, "drafts").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "files-expanded")).toHaveText("projects,drafts");
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "zebra-notes"));
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "drafts"));
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "projects"));

  // Archive is outside the right-to-left branch.
  await out(page, "archive").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "files-expanded")).toHaveText("projects,archive");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "old"));
  await expect(out(page, "files-writes")).toHaveText("0");
});

test("TR4 typeahead moves focus to the next visible item whose own text starts with the typed characters, skipping hidden items, Toggle glyphs, decorative icons and Group text; a Space joins a running search; selection never moves", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "report").focus();
  // Zebra notes is hidden under the collapsed Drafts: z reaches Zebra desk.
  await page.keyboard.press("z");
  await expectFocused(out(page, "zebra-desk"));
  // The name follows a Toggle glyph and an aria-hidden icon: they aren't searched.
  await page.waitForTimeout(600);
  await page.keyboard.press("p");
  await expectFocused(out(page, "projects"));
  await page.waitForTimeout(600);
  await page.keyboard.press("q");
  await expectFocused(out(page, "projects"));

  await seedExpanded(page, "files", ["projects", "drafts"]);
  await out(page, "report").focus();
  await page.waitForTimeout(600);
  await page.keyboard.press("z");
  await expectFocused(out(page, "zebra-notes"));
  await page.keyboard.press("z");
  await expectFocused(out(page, "zebra-desk"));

  // "zebra d", Space included, typed as one search from Zebra notes.
  await out(page, "zebra-notes").focus();
  await page.waitForTimeout(600);
  await page.keyboard.type("zebra d");
  await expectFocused(out(page, "zebra-desk"));
  await expect(out(page, "files-value")).toHaveText("report");
  await expect(out(page, "files-writes")).toHaveText("0");
});

test("TR5 in Single a click on the row, Enter or Space selects once; a nested label selects only its item, and Group padding selects nothing; a held Enter or Space selects once without scrolling; modified Space and Enter, Alt+Left, Ctrl+Right, a composing key and a key a listener cancelled are left alone", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  await out(page, "notes-label").click();
  await expect(out(page, "files-value")).toHaveText("notes");
  await expectFocused(out(page, "notes"));
  await expect.poll(() => selected(out(page, "files"))).toEqual(["notes"]);
  await expect(out(page, "files-writes")).toHaveText("1");

  // Group padding is inside Projects' Group, not its row: nothing is selected.
  await out(page, "projects-group").click({ position: { x: 4, y: 2 } });
  await expect(out(page, "files-value")).toHaveText("notes");
  await expect(out(page, "files-writes")).toHaveText("1");

  await out(page, "report").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "files-value")).toHaveText("report");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press(" ");
  await expect(out(page, "files-value")).toHaveText("drafts");
  await expect(out(page, "files-writes")).toHaveText("3");
  await prevented(page);

  // Held keys: the repeats are prevented and write nothing.
  const scrolled = await page.evaluate(() => window.scrollY);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.down(" ");
  await page.keyboard.down(" ");
  await page.keyboard.down(" ");
  await page.keyboard.up(" ");
  await expect(out(page, "files-value")).toHaveText("notes");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(out(page, "files-value")).toHaveText("drafts");
  await expect(out(page, "files-writes")).toHaveText("5");
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await prevented(page)).toEqual([true, true, true, true, true, true, true]);

  // Unlisted chords: default kept, nothing written or moved.
  await page.keyboard.press("Shift+Space");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Control+ArrowRight");
  expect(await prevented(page)).toEqual([false, false, false, false]);
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await expectFocused(out(page, "drafts"));

  // A composing Enter and a key a capturing listener cancelled.
  expect(await dispatchKey(out(page, "drafts"), { key: "ArrowDown", isComposing: true })).toBe(
    false,
  );
  await out(page, "notes").focus();
  expect(await dispatchKey(out(page, "notes"), { key: "Enter", isComposing: true })).toBe(false);
  await flag(page, "cancelKeys", true);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "notes"));
  await flag(page, "cancelKeys", false);
  await frames(page);
  await expect(out(page, "files-value")).toHaveText("drafts");
  await expect(out(page, "files-writes")).toHaveText("5");
});

test("TR6 * expands every enabled sibling branch of the focused item in one write and focus stays; a Group's mount and unmount make its item a branch and a leaf", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "report").focus();
  await page.keyboard.press("*");
  await expect(out(page, "files-expanded")).toHaveText("projects,drafts");
  await expect(out(page, "files-expansions")).toHaveText("1");
  await expectFocused(out(page, "report"));
  await out(page, "zebra-desk").focus();
  // Shift either way: a dispatched Shift+* expands too.
  expect(await dispatchKey(out(page, "zebra-desk"), { key: "*", shiftKey: true })).toBe(true);
  await expect(out(page, "files-expanded")).toHaveText("projects,drafts,archive");
  await expect(out(page, "files-expansions")).toHaveText("2");
  await page.keyboard.press("*");
  await expect(out(page, "files-expansions")).toHaveText("2");
  await expectFocused(out(page, "zebra-desk"));

  await expect(out(page, "veg")).toHaveAttribute("aria-expanded", "false");
  await flag(page, "vegGroup", false);
  await expect(out(page, "veg")).not.toHaveAttribute("aria-expanded", /.*/);
  await out(page, "veg").focus();
  await page.keyboard.press("ArrowRight");
  await frames(page);
  await expectFocused(out(page, "veg"));
  await flag(page, "vegGroup", true);
  await expect(out(page, "veg")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "veg")).toHaveAttribute("aria-expanded", "true");
});

test("TR7 a Toggle click expands or collapses only its item without selecting it and focuses the item; Enter on a focused Toggle toggles once and leaves focus on the item; a leaf's or a disabled item's Toggle expands nothing; Toggles are never tab stops", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "drafts-toggle").click();
  await expect(out(page, "files-expanded")).toHaveText("projects,drafts");
  await expect(out(page, "drafts-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(out(page, "drafts-toggle")).toHaveAttribute("data-expanded", "");
  await expectFocused(out(page, "drafts"));
  await expect(out(page, "files-value")).toHaveText("report");
  await out(page, "drafts-toggle").click();
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await expect(out(page, "files-expansions")).toHaveText("2");

  await out(page, "archive-toggle").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "files-expanded")).toHaveText("projects,archive");
  await expectFocused(out(page, "archive"));
  await out(page, "archive-toggle").focus();
  await page.keyboard.press(" ");
  await expect(out(page, "files-expanded")).toHaveText("projects");
  await expectFocused(out(page, "archive"));
  await expect(out(page, "files-expansions")).toHaveText("4");
  await expect(out(page, "files-writes")).toHaveText("0");

  // Tab from before the tree lands on the stop, the selected item once focus has left, and the
  // next Tab leaves the tree past every Toggle.
  await out(page, "files-before").focus();
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "report"));
  await page.keyboard.press("Tab");
  await expectFocused(out(page, "files-after"));

  // A leaf's Toggle only focuses its item; a disabled item's Toggle is natively disabled.
  await out(page, "open-leaf-toggle").click();
  await expectFocused(out(page, "open-leaf"));
  await expect(out(page, "fallback-expanded")).toHaveText("locked");
  await expect(out(page, "locked-toggle")).toBeDisabled();
  await out(page, "locked-toggle").click({ force: true });
  await frames(page);
  await expect(out(page, "fallback-expanded")).toHaveText("locked");
  await expect(out(page, "fallback-writes")).toHaveText("0");
});

test("TR8 in Multiple a click, Ctrl/Meta+click, Enter or Space toggles an item and makes it the anchor; Shift+click adds the visible enabled items from the anchor in DOM order, without an anchor adds the clicked item and anchors it; each gesture writes once", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  // From no anchor: Shift+click Banana selects it and anchors it; Shift+click Date then adds
  // Date, skipping the disabled Cherry.
  await out(page, "banana").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("banana");
  await out(page, "date").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("banana,date");
  // The anchor stays Banana; Kale is hidden under the collapsed Veg.
  await out(page, "grain").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("banana,date,veg,grain");
  await expect(out(page, "multi-writes")).toHaveText("3");

  await out(page, "date").click();
  await expect(out(page, "multi-value")).toHaveText("banana,veg,grain");
  await out(page, "apple").click({ modifiers: ["ControlOrMeta"] });
  await expect(out(page, "multi-value")).toHaveText("banana,veg,grain,apple");
  // The anchor is Apple now.
  await out(page, "date").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("banana,veg,grain,apple,date");
  await out(page, "apple").focus();
  await page.keyboard.press(" ");
  await expect(out(page, "multi-value")).toHaveText("banana,veg,grain,date");
  await page.keyboard.press("Enter");
  await expect(out(page, "multi-value")).toHaveText("banana,veg,grain,date,apple");
  await expect(out(page, "multi-writes")).toHaveText("8");
  await expect
    .poll(() => selected(out(page, "multi")))
    .toEqual(["apple", "banana", "date", "veg", "grain"]);

  // A disabled item's click writes nothing.
  await out(page, "cherry").click({ force: true });
  await expect(out(page, "multi-writes")).toHaveText("8");
});

test("TR9 in Multiple Shift+Down and Shift+Up move to the next reachable item without wrapping and add it, never toggling; a focus listener that redirects the move writes nothing; Ctrl/Meta+A selects every visible enabled item, then removes exactly those; in Single Shift+arrows do nothing", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  await out(page, "apple").focus();

  for (const [id, value] of [
    ["banana", "banana"],
    ["date", "banana,date"],
    ["veg", "banana,date,veg"],
    ["grain", "banana,date,veg,grain"],
  ] as const) {
    await page.keyboard.press("Shift+ArrowDown");
    await expectFocused(out(page, id));
    await expect(out(page, "multi-value")).toHaveText(value);
  }

  await page.keyboard.press("Shift+ArrowDown");
  await expectFocused(out(page, "grain"));
  await page.keyboard.press("Shift+ArrowUp");
  await expectFocused(out(page, "veg"));
  await expect(out(page, "multi-writes")).toHaveText("4");
  expect(await prevented(page)).toEqual([true, true, true, true, true, true]);

  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.multiValue.set([]);
  });
  await flag(page, "redirect", true);
  await out(page, "apple").focus();
  await page.keyboard.press("Shift+ArrowDown");
  await expectFocused(out(page, "grain"));
  await expect(out(page, "multi-value")).toHaveText("none");
  await flag(page, "redirect", false);

  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.multiValue.set(["unknown"]);
  });
  await frames(page);
  await out(page, "apple").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(out(page, "multi-value")).toHaveText("unknown,fruits,apple,banana,date,veg,grain");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(out(page, "multi-value")).toHaveText("unknown");
  await expect(out(page, "multi-writes")).toHaveText("6");

  await out(page, "report").focus();
  await prevented(page);
  await page.keyboard.press("Shift+ArrowDown");
  await expectFocused(out(page, "report"));
  expect(await prevented(page)).toEqual([false]);
  await expect(out(page, "files-writes")).toHaveText("0");
});

test("TR10 a disabled branch disables its subtree; a focusable disabled item stays in the arrow sequence while visible and is skipped while hidden; disabled items write nothing; a disabled root moves the tab stop to the first visible focusable disabled item", async ({
  page,
}, info) => {
  const fallback = (page: Page) => out(page, "fallback");

  await fixture(page, "tree", info);
  await expectStops(fallback(page), ["closed"]);

  await out(page, "closed").focus();
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "locked-a"));
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "locked-a"));
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "locked-a"));
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "closed"));

  // A collapsed branch's focusable disabled child is skipped; expanded, it is reached.
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "open-leaf"));
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "fallback-expanded")).toHaveText("locked,closed");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "closed-a"));
  await page.keyboard.press(" ");
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "closed"));
  await out(page, "locked-a").click({ force: true });
  await expectFocused(out(page, "locked-a"));
  await expect(out(page, "fallback-writes")).toHaveText("0");

  await flag(page, "fallbackDisabled", true);
  await expectStops(fallback(page), ["locked-a"]);
  await expect(out(page, "closed")).toHaveAttribute("aria-disabled", "true");
  await out(page, "open-leaf").click({ force: true });
  await out(page, "locked-a").focus();
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "closed-a"));
  await page.keyboard.press("ArrowLeft");
  await expectFocused(out(page, "closed-a"));
  await expect(out(page, "fallback-expanded")).toHaveText("locked,closed");
  await expect(out(page, "fallback-writes")).toHaveText("0");
});

test("TR11 [formField] binds Single's value with required(), touches only when focus leaves the tree, shows the error on blur, focusBoundControl() focuses the tab stop, readonly() blocks selection but not expansion, disabled() disables every item, reset() writes no output; Multiple's minLength(1) is invalid on an empty array; the Field's Labels, Descriptions and Errors reach the root", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  const labelId = await out(page, "field-label").getAttribute("id");
  const descriptionId = await out(page, "field-description").getAttribute("id");

  await expect(out(page, "field-single")).toHaveAttribute("aria-labelledby", labelId ?? "");
  await expect(out(page, "field-single")).toHaveAttribute("aria-required", "true");
  await expect(out(page, "field-state")).toHaveText("false|true|true");

  // Moving between items doesn't touch; leaving does.
  await out(page, "inbox").focus();
  await page.keyboard.press("ArrowDown");
  await expectFocused(out(page, "sent"));
  await expect(out(page, "field-state")).toHaveText("false|true|true");
  await out(page, "field-outside").focus();
  await expect(out(page, "field-state")).toHaveText("true|true|true");
  await expect(out(page, "field-error")).toBeVisible();
  await expect(out(page, "field-single")).toHaveAttribute("aria-invalid", "true");

  const errorId = await out(page, "field-error").getAttribute("id");

  await expect(out(page, "field-single")).toHaveAttribute(
    "aria-describedby",
    `${descriptionId} ${errorId}`,
  );

  await out(page, "inbox").click();
  await expect(out(page, "field-value")).toHaveText("inbox");
  await expect(out(page, "field-writes")).toHaveText("1");
  await expect(out(page, "field-single")).not.toHaveAttribute("aria-invalid", /.*/);

  await out(page, "field-focus").click();
  await expectFocused(out(page, "inbox"));

  await flag(page, "locked", true);
  await out(page, "sent").click();
  await expect(out(page, "field-value")).toHaveText("inbox");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "field-expanded")).toHaveText("sent");
  await flag(page, "locked", false);

  await out(page, "field-reset").click();
  await expect(out(page, "field-value")).toHaveText("sent");
  await expect(out(page, "sent")).toHaveAttribute("aria-selected", "true");
  await expect(out(page, "field-writes")).toHaveText("1");

  await flag(page, "frozen", true);
  await expect(out(page, "inbox")).toHaveAttribute("aria-disabled", "true");
  await out(page, "inbox").click({ force: true });
  await expect(out(page, "field-value")).toHaveText("sent");
  await flag(page, "frozen", false);

  await out(page, "work").click();
  await expect(out(page, "field-tags")).toHaveText("work");
  await expect(out(page, "field-state")).toHaveText(/\|false$/);
  await expect(out(page, "field-multiple")).toHaveAccessibleName("Tags");
  await expect(out(page, "field-multiple")).toHaveAccessibleDescription("Pick at least one tag.");

  // Files: touch only when focus leaves the tree.
  await out(page, "report").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "files-touches")).toHaveText("0");
  await out(page, "files-after").focus();
  await expect(out(page, "files-touches")).toHaveText("1");
  await out(page, "files-focus").click();
  await expectFocused(out(page, "report"));
});

test("TR12 a composer that replaces only the upper Options drives selection and expansion over its decoys; a form composer with its own value model and disabled input takes selections, resets and touches through [formField] and focuses through its own focus()", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await expect.poll(() => selected(out(page, "replaced"))).toEqual(["r-leaf"]);
  await expect(out(page, "r-branch")).toHaveAttribute("aria-expanded", "false");
  await out(page, "r-branch").click();
  await expect(out(page, "replaced-value")).toHaveText("r-branch");
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "replaced-expanded")).toHaveText("r-branch");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "r-child"));
  await expect(out(page, "replaced-decoy-writes")).toHaveText("0");
  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.replacedDisabled.set(true);
  });
  await expect(out(page, "r-leaf")).toHaveAttribute("aria-disabled", "true");
  await out(page, "r-leaf").click({ force: true });
  await expect(out(page, "replaced-value")).toHaveText("r-branch");

  await out(page, "form-red").click();
  await expect(out(page, "form-value")).toHaveText("red");
  await expect(out(page, "form-state")).toHaveText("false|false");
  await out(page, "form-outside").focus();
  await expect(out(page, "form-state")).toHaveText("true|false");
  await out(page, "form-reset").click();
  await expect(out(page, "form-value")).toHaveText("blue");
  await expect.poll(() => selected(out(page, "form-tree"))).toEqual(["form-blue"]);
  await out(page, "form-focus").click();
  await expectFocused(out(page, "form-blue"));
});

test("TR13 fragment navigation into a target under two collapsed until-found Groups expands both items where beforematch exists, each request adding to the current array also after an expandedChange handler rewrote it; a disabled until-found branch keeps ordinary hidden; elsewhere both stay ordinarily hidden", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  const supported = await page.evaluate(() => "onbeforematch" in document.body);

  await expect(out(page, "sealed-group")).toHaveAttribute("hidden", "");

  if (!supported) {
    await expect(out(page, "outer-group")).toHaveAttribute("hidden", "");
    await page.evaluate(() => {
      location.hash = "tree-needle";
    });
    await frames(page);
    await expect(out(page, "reveal-expanded")).toHaveText("none");

    return;
  }

  await expect(out(page, "outer-group")).toHaveAttribute("hidden", "until-found");
  await expect(out(page, "inner-group")).toHaveAttribute("hidden", "until-found");
  await flag(page, "rewrite", true);
  await page.evaluate(() => {
    location.hash = "tree-needle";
  });
  await expect(out(page, "outer")).toHaveAttribute("aria-expanded", "true");
  await expect(out(page, "inner")).toHaveAttribute("aria-expanded", "true");

  const expanded = (await out(page, "reveal-expanded").textContent()) ?? "";

  expect(expanded.split(",").sort()).toEqual(["extra", "inner", "outer"]);
  await expect(out(page, "outer-group")).not.toHaveAttribute("hidden", /.*/);
  await expect(out(page, "inner-group")).not.toHaveAttribute("hidden", /.*/);
  await expect(page.locator("#tree-needle")).toBeVisible();

  await page.evaluate(() => {
    location.hash = "tree-sealed";
  });
  await frames(page);
  await expect(out(page, "sealed")).toHaveAttribute("aria-expanded", "false");
  await expect(out(page, "sealed-group")).toHaveAttribute("hidden", "");
  expect((await out(page, "reveal-expanded").textContent())?.includes("sealed")).toBe(false);
});

test("TR14 a lazy branch is a branch before its children exist: Right expands it, Right again does nothing until the children arrive, a click on its loading text selects nothing, then Right enters the first child", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "remote").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "lazy-expanded")).toHaveText("remote");
  await expect(out(page, "remote-group")).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "remote"));
  await out(page, "remote-loading").click();
  await expect(out(page, "lazy-value")).toHaveText("none");
  await out(page, "remote").focus();
  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.resolveLazy();
  });
  await expect(out(page, "remote-a")).toBeVisible();
  await expect(out(page, "remote-group")).not.toHaveAttribute("aria-busy", /.*/);
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "remote-a"));
  await expect(out(page, "remote-a")).toHaveAttribute("aria-level", "2");
});

test("TR15 an external collapse with focus inside moves focus to the tab stop, the visible selected item or else the first visible item, writes no selection, and hides the Group after its finite exit", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "anim-child").focus();
  await seedExpanded(page, "animated", []);
  await expectFocused(out(page, "anim-selected"));
  await expect(out(page, "anim-group")).not.toHaveAttribute("hidden", /.*/);
  await expect(out(page, "anim-group")).toHaveAttribute("hidden", "", { timeout: 3000 });
  await expect(out(page, "animated-value")).toHaveText("anim-selected");

  await seedExpanded(page, "files", ["projects", "drafts"]);
  await out(page, "queue").focus();
  await seedExpanded(page, "files", ["projects"]);
  await expectFocused(out(page, "report"));

  await seed(page, "files", "queue");
  await seedExpanded(page, "files", ["projects", "drafts"]);
  await out(page, "zebra-notes").focus();
  await seedExpanded(page, "files", []);
  await expectFocused(out(page, "projects"));
  await expect(out(page, "files-writes")).toHaveText("0");
  await expect(out(page, "files-value")).toHaveText("queue");
});

test("TR16 a recursive template with injector 'outlet' nests levels; a tree inside another tree's item is independent: its items start at level 1, the outer item's disabled state doesn't reach them and its keys stay inside it", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  for (const [id, level] of [
    ["projects", "1"],
    ["report", "2"],
    ["drafts", "2"],
    ["zebra-notes", "3"],
    ["queue", "3"],
    ["archive", "1"],
    ["old", "2"],
  ] as const) {
    await expect(out(page, id)).toHaveAttribute("aria-level", level);
  }

  await expect(out(page, "nested-host")).toHaveAttribute("aria-level", "1");
  await expect(out(page, "inner-a")).toHaveAttribute("aria-level", "1");
  await flag(page, "hostDisabled", true);
  await expect(out(page, "nested-host")).toHaveAttribute("aria-disabled", "true");
  await expect(out(page, "inner-a")).not.toHaveAttribute("aria-disabled", /.*/);
  // ARIA's disabled state reaches every descendant, so Playwright calls Inner B disabled; the
  // inner tree doesn't.
  await out(page, "inner-b").click({ force: true });
  await expect(out(page, "inner-value")).toHaveText("inner-b");
  await expect(out(page, "nested-value")).toHaveText("none");
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "inner-a"));
  await page.keyboard.press("ArrowUp");
  await expectFocused(out(page, "inner-a"));
  await expectStops(out(page, "nested-outer"), ["inner-a", "nested-sibling"]);
});

test("TR17 Groups declared in a child component of their item converge in server HTML and through hydration, retained, collapsed and lazy, and a lazy one renders its child once expanded", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await expect(out(page, "child-open")).toHaveAttribute("aria-expanded", "true");
  await expect(out(page, "child-open-group")).not.toHaveAttribute("hidden", /.*/);
  await expect(out(page, "child-closed")).toHaveAttribute("aria-expanded", "false");
  await expect(out(page, "child-closed-group")).toHaveAttribute("hidden", "");
  await expect(out(page, "child-lazy-file")).toHaveCount(0);

  await out(page, "child-lazy").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "child-lazy-file")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "child-lazy-file"));
  await expect(out(page, "child-lazy-file")).toHaveAttribute("aria-level", "2");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "child-lazy-group")).toHaveAttribute("hidden", "");
});

/**
 * Where an action before hydration waits: `main`, while the main bundle is held, once Angular's
 * early event contract listens for body clicks; or `block`, under incremental hydration only,
 * once the shell runs, with the fixture's deferred chunk held. Eager hydration has no block, so
 * there `block` holds the main bundle as `main` does.
 */
type Hold = "main" | "block";

const holds: readonly Hold[] = ["main", "block"];

function holding(hold: Hold): string {
  if (hold === "main") {
    return "holding the main bundle";
  }

  return "in its dormant hydrate block (eager: holding the main bundle)";
}

async function beforeHydration(
  page: Page,
  info: TestInfo,
  hold: Hold,
  act: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/tree", info);
  let releaseChunk = () => {};

  try {
    if (!incremental || hold === "main") {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await act();
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

      return;
    }

    const gate = new Promise<void>((resolve) => {
      releaseChunk = resolve;
    });
    let held = false;

    await page.route(
      (url) => /\.m?js$/.test(url.pathname),
      async (route) => {
        const response = await route.fetch();
        const source = await response.text();

        if (source.includes("Attach tree behavior")) {
          held = true;
          await gate;
        }

        await route.fulfill({ response });
      },
    );
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    await act();
    await expect.poll(() => held).toBe(true);
    releaseChunk();
  } finally {
    release();
    releaseChunk();
  }
}

for (const hold of holds) {
  test(`TR18 a click on a nested item's label and on a Toggle made before hydration, ${holding(hold)}, act once each when replayed: the item is selected and the other branch expands; a key pressed before hydration isn't replayed`, async ({
    page,
  }, info) => {
    await beforeHydration(page, info, hold, async () => {
      await out(page, "archive-toggle").click();
      await out(page, "notes-label").click();
      await page.keyboard.press("End");
    });

    await expect(page.locator("acceptance-tree-fixture")).toHaveAttribute(
      "data-client-rendered",
      "true",
    );
    await expect(out(page, "files-value")).toHaveText("notes");
    await expect(out(page, "files-expanded")).toHaveText("projects,archive");
    await frames(page);
    await expect(out(page, "files-writes")).toHaveText("1");
    await expect(out(page, "files-expansions")).toHaveText("1");
    await expect(out(page, "notes")).toHaveAttribute("aria-selected", "true");
    // The replayed click focused Notes; a forwarded End would have moved focus to Zebra desk.
    await expectFocused(out(page, "notes"));
  });
}

test("TR19 a tree unmounted and mounted again takes writes on its new owner only, once per gesture, and a Shift+click after the remount has no anchor left", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "apple").click();
  await expect(out(page, "multi-value")).toHaveText("apple");
  await flag(page, "multiMounted", false);
  await expect(out(page, "multi")).toHaveCount(0);
  await flag(page, "multiMounted", true);
  await expect.poll(() => selected(out(page, "multi"))).toEqual(["apple"]);
  await out(page, "date").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("apple,date");
  await out(page, "grain").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("apple,date,veg,grain");
  await expect(out(page, "multi-writes")).toHaveText("3");
});

/** An external write of Produce's selection, rendered before it returns. */
async function seedMulti(page: Page, value: readonly string[]): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as TreeWindow).treeFixture.multiValue.set(value);
  }, value);
  await frames(page);
}

test("TR4 typeahead text leaves out a Toggle's text, a decorative aria-hidden subtree and a Group placed before the row's label, while a label Option replaces the item's text", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  // From Kite, k wraps around: each earlier row's excluded text starts with "kappa", so only the
  // `label` override, "kappa label", matches before Kite again.
  await out(page, "t-plain").focus();
  await page.keyboard.press("k");
  await expectFocused(out(page, "t-label"));
  await page.keyboard.press("k");
  await expectFocused(out(page, "t-plain"));
});

test("TR6 one * press appends every enabled closed sibling branch in DOM order after the values already expanded, in one write, and skips a disabled branch", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "s-d").focus();
  await page.keyboard.press("*");
  await expect(out(page, "siblings-expanded")).toHaveText("unknown,s-a,s-c");
  await expect(out(page, "siblings-writes")).toHaveText("1");
  await expect(out(page, "s-b")).toHaveAttribute("aria-expanded", "false");
  await expectFocused(out(page, "s-d"));
});

test("TR20 a key whose earlier listener collapsed the focused item's ancestor acts from no hidden item: Right, * and typeahead change nothing, while the key stays handled", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  for (const key of ["ArrowRight", "*"]) {
    await seedExpanded(page, "files", ["projects"]);
    await out(page, "drafts").focus();
    await flag(page, "collapseOnKey", true);
    await prevented(page);
    await page.keyboard.press(key);
    await frames(page);
    await expect(out(page, "files-expanded"), key).toHaveText("none");
    expect(await prevented(page), key).toEqual([true]);
    await flag(page, "collapseOnKey", false);
  }

  // From the hidden Drafts, z would search from the first item and reach Zebra desk.
  await seedExpanded(page, "files", ["projects"]);
  await out(page, "drafts").focus();
  await flag(page, "collapseOnKey", true);
  await page.keyboard.press("z");
  await expectFocused(out(page, "projects"));
  await expect(out(page, "files-writes")).toHaveText("0");
});

test("TR21 in Multiple a held Space, a held Enter and a held Control+A each act once, every repeat prevented", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  await out(page, "apple").focus();
  await prevented(page);
  await page.keyboard.down(" ");
  await page.keyboard.down(" ");
  await page.keyboard.down(" ");
  await page.keyboard.up(" ");
  // Let every repeat's write render before reading the counts.
  await frames(page);
  await expect(out(page, "multi-value")).toHaveText("apple");
  await expect(out(page, "multi-writes")).toHaveText("1");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await frames(page);
  await expect(out(page, "multi-value")).toHaveText("none");
  await expect(out(page, "multi-writes")).toHaveText("2");
  // A held Control+A selects once; its repeats would deselect and select again.
  await page.keyboard.down("Control");
  await page.keyboard.down("a");
  await page.keyboard.down("a");
  await page.keyboard.down("a");
  await page.keyboard.up("a");
  await page.keyboard.up("Control");
  await frames(page);
  await expect(out(page, "multi-value")).toHaveText("fruits,apple,banana,date,veg,grain");
  await expect(out(page, "multi-writes")).toHaveText("3");
  expect(await prevented(page)).toEqual(Array.from({ length: 9 }, () => true));
});

test("TR22 the anchor stays where a click set it through a Shift+click range, stops being usable once hidden, and follows its item's renamed value", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  // Only the anchor Banana, not the last Shift+click's Grain, leaves Date, Veg and Grain out.
  await out(page, "banana").click();
  await out(page, "grain").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("banana,date,veg,grain");
  await seedMulti(page, []);
  await out(page, "apple").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("apple,banana");

  // An anchor hidden under its collapsed branch isn't usable: the Shift+click anchors Grain.
  await seedMulti(page, []);
  await out(page, "apple").click();
  await seedExpanded(page, "multi", []);
  await seedMulti(page, []);
  await out(page, "grain").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("grain");

  // The anchor is the item: after its value is renamed, the range starts at the new value.
  await seedExpanded(page, "multi", ["fruits"]);
  await seedMulti(page, []);
  await out(page, "date").click();
  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.dateValue.set("date2");
  });
  await frames(page);
  await seedMulti(page, []);
  await out(page, "grain").click({ modifiers: ["Shift"] });
  await expect(out(page, "multi-value")).toHaveText("date2,veg,grain");
});

test("TR23 Ctrl+A and Meta+A add every visible enabled item after the selected hidden, disabled and unknown values, then remove exactly those, keeping the rest in order; with no visible enabled item they write nothing", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await recordPrevented(page);

  await seedMulti(page, ["kale", "unknown", "cherry", "apple"]);
  await out(page, "banana").focus();
  await prevented(page);
  await page.keyboard.press("Control+a");
  await expect(out(page, "multi-value")).toHaveText(
    "kale,unknown,cherry,apple,fruits,banana,date,veg,grain",
  );
  await page.keyboard.press("Meta+a");
  await expect(out(page, "multi-value")).toHaveText("kale,unknown,cherry");
  await expect(out(page, "multi-writes")).toHaveText("2");

  await out(page, "lm-a").focus();
  await page.keyboard.press("Control+a");
  await frames(page);
  await expect(out(page, "locked-multi-writes")).toHaveText("0");
  expect(await prevented(page)).toEqual([true, true, true]);
});

test("TR24 an item's or a Toggle's activation whose own focus moved its item out of reach writes nothing: a script click on a row whose focus listener collapses its ancestor selects nothing, and one on a Toggle expands nothing", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await flag(page, "collapseOnFocus", true);

  await out(page, "files-before").focus();
  await out(page, "notes").evaluate((element: HTMLElement) => {
    element.click();
  });
  await frames(page);
  await expect(out(page, "files-expanded")).toHaveText("none");
  await expect(out(page, "files-value")).toHaveText("report");
  await expect(out(page, "files-writes")).toHaveText("0");

  await seedExpanded(page, "files", ["projects"]);
  await out(page, "files-before").focus();
  await out(page, "drafts-toggle").evaluate((element: HTMLElement) => {
    element.click();
  });
  await frames(page);
  await expect(out(page, "files-expanded")).toHaveText("none");
});

test("TR25 the form composer's own disabled input, written by a disabled() rule through [formField], disables its items and keeps a forced activation out of the form", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await flag(page, "composedFrozen", true);
  await expect(out(page, "form-state")).toHaveText("false|true");
  await expect(out(page, "form-red")).toHaveAttribute("aria-disabled", "true");
  await out(page, "form-red").click({ force: true });
  await frames(page);
  await expect(out(page, "form-value")).toHaveText("none");
  await flag(page, "composedFrozen", false);
  await out(page, "form-red").click();
  await expect(out(page, "form-value")).toHaveText("red");
});

test("TR26 a lazy branch's children unmount when it closes and mount again when it reopens with the data already loaded", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await out(page, "remote").focus();
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "remote-group")).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => {
    (window as unknown as TreeWindow).treeFixture.resolveLazy();
  });
  await frames(page);
  await expect(out(page, "remote-a")).toBeVisible();
  await expectFocused(out(page, "remote"));
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "remote-a"));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(out(page, "lazy-expanded")).toHaveText("none");
  await expect(out(page, "remote-a")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(out(page, "remote-a")).toBeVisible();
  await expect(out(page, "remote-loading")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expectFocused(out(page, "remote-a"));
});

test("TR27 a whole tree in its own deferred block, destroyed with focus inside while its Group's exit animation runs and then mounted again, leaves no write, focus move or error from the old owner, and the new tree starts from the current models", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  // The first click on the child also exercises the nested block's initial activation.
  if (info.project.metadata.hydration === "incremental") {
    await expect(out(page, "rm-child")).toHaveAttribute("jsaction", /\bclick:/);
  }

  await expect(out(page, "remount-value")).toHaveText("none");
  await out(page, "rm-child").click();
  await expect(out(page, "remount-value")).toHaveText("rm-child");
  await expectFocused(out(page, "rm-child"));

  // Collapse and let it render: focus repair keeps focus inside the tree, on the branch, and the
  // Group's 400 ms exit is running. Then destroy the owner mid-exit.
  await seedExpanded(page, "remount", []);
  await expect(out(page, "rm-group")).toHaveAttribute("data-leaving", "");
  // Hold the exit open until the owner is gone, so teardown can't come after it finished.
  const held = await out(page, "rm-group").evaluate((group) => {
    const animations = group.getAnimations();

    for (const animation of animations) {
      animation.pause();
    }

    return animations.map((animation) => ({
      state: animation.playState,
      finished: (Number(animation.currentTime) || 0) >= 400,
    }));
  });

  expect(held.length, "the Group's exit is running").toBeGreaterThan(0);
  expect(held, "the held exit is unfinished").toEqual(
    held.map(() => ({ state: "paused", finished: false })),
  );
  await expectFocused(out(page, "rm-branch"));
  expect(
    await out(page, "rm-group").evaluate((group) =>
      group.getAnimations().every((animation) => animation.playState === "paused"),
    ),
    "still unfinished at teardown",
  ).toBe(true);
  await flag(page, "remountShown", false);
  await expect(out(page, "remount")).toHaveCount(0);
  await flag(page, "remountShown", true);
  await expect(out(page, "rm-branch")).toBeVisible();
  await expect(out(page, "rm-branch")).toHaveAttribute("aria-expanded", "false");
  await expect(out(page, "rm-group")).toHaveAttribute("hidden", "");
  await expect(out(page, "rm-child")).toHaveAttribute("aria-selected", "true");

  // Past the old exit: nothing the destroyed owner scheduled lands.
  await page.waitForTimeout(600);
  await frames(page);
  await expect(out(page, "remount-writes")).toHaveText("1");
  await expect(out(page, "remount-expansions")).toHaveText("0");
  await expect(out(page, "remount-value")).toHaveText("rm-child");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await out(page, "rm-leaf").click();
  await expect(out(page, "remount-value")).toHaveText("rm-leaf");
  await expect(out(page, "remount-writes")).toHaveText("2");
});

/** Whether an incremental project still holds `testId`'s server listeners (its block is dormant). */
async function expectDormant(page: Page, info: TestInfo, testId: string): Promise<void> {
  if (info.project.metadata.hydration === "incremental") {
    await expect(out(page, testId)).toHaveAttribute("jsaction", /\bclick:/);
  }
}

test("TR22 a Ctrl/Meta+click, Enter and Space each move the anchor to their item", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  // Each input anchors Banana after a click anchored Grain: the range from Apple then stops at
  // Banana; from Grain it would add Date, Veg and Grain too.
  const anchorings: [string, () => Promise<void>][] = [
    [
      "Ctrl/Meta+click",
      async () => {
        await out(page, "banana").click({ modifiers: ["ControlOrMeta"] });
      },
    ],
    [
      "Enter",
      async () => {
        await out(page, "banana").focus();
        await page.keyboard.press("Enter");
      },
    ],
    [
      "Space",
      async () => {
        await out(page, "banana").focus();
        await page.keyboard.press(" ");
      },
    ],
  ];

  for (const [input, anchor] of anchorings) {
    await seedMulti(page, []);
    await out(page, "grain").click();
    await anchor();
    await seedMulti(page, []);
    await out(page, "apple").click({ modifiers: ["Shift"] });
    await expect(out(page, "multi-value"), input).toHaveText("apple,banana");
  }
});

test("TR24 a Toggle whose item's focus listener removes its Group expands nothing: the item is a leaf by then", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await flag(page, "dropGroupOnFocus", true);

  await out(page, "grain").focus();
  await out(page, "veg-toggle").evaluate((element: HTMLElement) => {
    element.click();
  });
  await frames(page);
  await expect(out(page, "veg")).not.toHaveAttribute("aria-expanded", /.*/);
  await expect(out(page, "multi-expanded")).toHaveText("fruits");
});

test("TR28 clicks that reach rows of separate child components in one tree before their first update apply in arrival order", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await expectDormant(page, info, "o-b");

  // A one-shot document listener clicks row A by script as row B's native click bubbles past, so
  // B arrives first and A second, both before the block's first update where Chromium delivers
  // them natively.
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        const target = event.target;

        if (target instanceof HTMLElement && target.dataset["testid"] === "o-b") {
          document.querySelector<HTMLElement>('[data-testid="o-a"]')?.click();
        }
      },
      { once: true },
    );
  });
  await out(page, "o-b").click();
  await expect(out(page, "order-history")).toHaveText("o-b,o-a");
  await expect(out(page, "order-value")).toHaveText("o-a");
});

test("TR29 a focus that reaches an item before its first update is recorded once the item registers: a mousedown alone leaves the item focused and holding the tab stop", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await expectDormant(page, info, "rm-child");

  await out(page, "rm-child").scrollIntoViewIfNeeded();

  const box = await out(page, "rm-child").boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.move((box?.x ?? 0) + 8, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await page.mouse.down();
  await expect(out(page, "rm-child")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  await expectFocused(out(page, "rm-child"));
  await expectStops(out(page, "remount"), ["rm-child"]);
  await page.mouse.up();
});

test("TR30 a focus that left its item before the item registered isn't recorded: the tab stop stays with the tree's own choice", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await expectDormant(page, info, "rm-child");
  await flag(page, "stealFocus", true);

  await out(page, "rm-child").scrollIntoViewIfNeeded();

  const box = await out(page, "rm-child").boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.move((box?.x ?? 0) + 8, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await page.mouse.down();
  await expectFocused(out(page, "rm-outside"));
  await expect(out(page, "rm-child")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  await expectStops(out(page, "remount"), ["rm-branch"]);
  await page.mouse.up();
});

test("TR31 a Toggle click that reaches its button before the first update, after an authored focus listener ran, expands or collapses once after the update", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);
  await expectDormant(page, info, "rm-toggle");

  await out(page, "rm-toggle").click();
  await expect(out(page, "remount-expanded")).toHaveText("none");
  await frames(page);
  await expect(out(page, "remount-expansions")).toHaveText("1");
  await expect(out(page, "rm-branch")).toHaveAttribute("aria-expanded", "false");
});

/** Clicks `other` by script, once, as a native click on `testId` bubbles to the document. */
async function clickAlongside(page: Page, testId: string, other: string): Promise<void> {
  await page.evaluate(
    ([testId, other]) => {
      // Removed only once its own target's click came by: a nested click elsewhere passes first.
      const listener = (event: Event): void => {
        const target = event.target;

        if (target instanceof HTMLElement && target.dataset["testid"] === testId) {
          document.removeEventListener("click", listener);
          document.querySelector<HTMLElement>(`[data-testid="${other}"]`)?.click();
        }
      };

      document.addEventListener("click", listener);
    },
    [testId, other] as const,
  );
}

test("TR28 a click that a deferred click's write causes on an already registered row waits behind the older deferred click: the tree applies clicks in the order they arrived", async ({
  page,
  browserName,
}, info) => {
  await fixture(page, "tree", info);
  await expectDormant(page, info, "o-b");
  await flag(page, "thirdClick", true);
  await clickAlongside(page, "o-b", "o-a");
  await out(page, "o-b").click();

  // Chromium delivers B and A before the block's first update, so both wait, and C, clicked by
  // B's selection while they're applied, arrives third. Elsewhere B is live: its selection clicks
  // C before the document listener clicks A.
  const deferred = info.project.metadata.hydration === "incremental" && browserName === "chromium";
  let history = "o-b,o-c,o-a";

  if (deferred) {
    history = "o-b,o-a,o-c";
  }

  await expect(out(page, "order-history")).toHaveText(history);
  await frames(page);
  await expect(out(page, "order-history")).toHaveText(history);
});

test("TR32 a Toggle in a child component clicked during that component's first update, before it and its Group register, expands its branch once and never selects it", async ({
  page,
}, info) => {
  await fixture(page, "tree", info);

  await flag(page, "earlyShown", true);
  await expect(out(page, "e-toggle")).toBeVisible();
  await frames(page);
  await expect(out(page, "early-expanded")).toHaveText("e-branch");
  await expect(out(page, "e-branch")).toHaveAttribute("aria-expanded", "true");
  await expect(out(page, "early-value")).toHaveText("none");
  await expect(out(page, "e-branch")).toHaveAttribute("aria-selected", "false");
});

test("TR33 a deferred click whose replacement Options write throws is reported once, and the clicks queued after it still apply", async ({
  page,
  runtimeErrors,
}, info) => {
  runtimeErrors.expectExactly([
    {
      description: "the replacement setter's refusal, reported once",
      // Firefox puts the message only in the captured arguments, not in the console text.
      matches: (record) => JSON.stringify(record).includes("refused t-b"),
    },
  ]);
  await fixture(page, "tree", info);
  await expectDormant(page, info, "t-b");
  await clickAlongside(page, "t-b", "t-a");
  await out(page, "t-b").click();
  await expect(out(page, "throwing-value")).toHaveText("t-a");
  await expect(out(page, "t-a")).toHaveAttribute("aria-selected", "true");
});
