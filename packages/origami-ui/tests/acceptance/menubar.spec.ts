import { test, expect } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import {
  assertReferences,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

// Menubar (section 40, MB). MB1 is the package, type and documentation gates. Cases run against
// the `menubar` fixture: the editor bar (File with Export › Format › PDF and a disabled Recent
// submenu, Edit whose trigger has replaced Options from the fixture's signals and whose menu holds
// a non-dismissible Popover, View whose root has replaced Options), an Options bar of composers,
// a single-menu Help bar, a keyed `@for` bar and an all-disabled bar. MB16 runs against
// `menubar-split`.

type Hooks = {
  readonly writes: string[];
  readonly clicks: string[];
  write(menu: "file" | "edit" | "view", open: boolean): void;
  edit(state: {
    disabled?: boolean;
    focusable?: boolean;
    hidden?: boolean;
    dir?: string | null;
    rootDisabled?: boolean;
  }): void;
  bar(state: { dir?: string; shifted?: boolean }): void;
  reorder(): void;
};

declare global {
  interface Window {
    menubarFixture?: Hooks;
    menubarFocus?: string[];
  }
}

/** The focused element's test ID, the menus open in the top layer, and the editor bar's tab stops. */
type Snapshot = { focus: string | null; open: string[]; stops: string[] };

async function snapshot(page: Page, bar = "editor"): Promise<Snapshot> {
  return page.evaluate((bar) => {
    const id = (element: Element | null) => {
      return element instanceof HTMLElement ? (element.dataset["testid"] ?? null) : null;
    };
    const open: string[] = [];

    for (const element of document.querySelectorAll(":popover-open")) {
      open.push(id(element) ?? "?");
    }

    const stops: string[] = [];

    for (const element of document.querySelectorAll(
      `[data-testid="${bar}"] [role="menuitem"][tabindex="0"]`,
    )) {
      stops.push(id(element) ?? "?");
    }

    return { focus: id(document.activeElement), open, stops };
  }, bar);
}

/** Polls until focus, the open menus and the tab stop are the expected ones. */
async function expectState(
  page: Page,
  focus: string | null,
  open: string[],
  stop: string,
  bar = "editor",
): Promise<void> {
  await expect.poll(() => snapshot(page, bar)).toEqual({ focus, open, stops: [stop] });
}

/** The expected state, then the same 300 ms later: nothing pulls focus back or reopens a menu. */
async function expectSettled(
  page: Page,
  focus: string | null,
  open: string[],
  stop: string,
  bar = "editor",
): Promise<void> {
  await expectState(page, focus, open, stop, bar);
  await page.waitForTimeout(300);
  expect(await snapshot(page, bar)).toEqual({ focus, open, stops: [stop] });
}

async function setBar(page: Page, state: { dir?: string; shifted?: boolean }): Promise<void> {
  await page.evaluate((state) => {
    window.menubarFixture!.bar(state);
  }, state);
}

/** Takes the writes and trigger clicks recorded since the last call. */
async function takeWrites(page: Page): Promise<{ writes: string[]; clicks: string[] }> {
  return page.evaluate(() => {
    const hooks = window.menubarFixture!;

    return { writes: hooks.writes.splice(0), clicks: hooks.clicks.splice(0) };
  });
}

/** Records every `focusin` target's test ID from now on. */
async function traceFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.menubarFocus = [];
    document.addEventListener(
      "focusin",
      (event) => {
        const target = event.target;

        window.menubarFocus?.push(
          target instanceof HTMLElement ? (target.dataset["testid"] ?? "") : "",
        );
      },
      true,
    );
  });
}

async function focusTrace(page: Page): Promise<string[]> {
  return page.evaluate(() => window.menubarFocus ?? []);
}

async function openFile(page: Page): Promise<void> {
  await page.getByTestId("file-trigger").focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "file-new", ["file-content"], "file-trigger");
}

async function writeOpen(page: Page, menu: "file" | "edit" | "view", open: boolean): Promise<void> {
  await page.evaluate(
    ({ menu, open }) => {
      window.menubarFixture!.write(menu, open);
    },
    { menu, open },
  );
}

async function setEdit(
  page: Page,
  state: {
    disabled?: boolean;
    focusable?: boolean;
    hidden?: boolean;
    dir?: string | null;
    rootDisabled?: boolean;
  },
): Promise<void> {
  await page.evaluate((state) => {
    window.menubarFixture!.edit(state);
  }, state);
}

/** The center of `target`, in viewport coordinates. */
async function center(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();

  expect(box).not.toBeNull();

  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

const triggerNames = [
  "role",
  "type",
  "tabindex",
  "aria-haspopup",
  "aria-expanded",
  "aria-controls",
  "aria-disabled",
  "data-disabled",
  "disabled",
  "id",
];

async function triggerAttributes(trigger: Locator): Promise<Record<string, string | null>> {
  return trigger.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    // The trigger's own Menu Content, authored beside it: its ID and the ID that names it.
    const content = element.parentElement?.querySelector(":scope > [role='menu']") ?? null;

    result["content-id"] = content?.getAttribute("id") ?? null;
    result["content-labelledby"] = content?.getAttribute("aria-labelledby") ?? null;

    return result;
  }, triggerNames);
}

const serverTriggers = [
  "file-trigger",
  "edit-trigger",
  "view-trigger",
  "factory-trigger",
  "plain-disabled-trigger",
  "existing-trigger",
  "help-trigger",
  "ordered-alpha",
  "ordered-beta",
  "ordered-gamma",
  "disabled-one",
  "disabled-two",
  "fallback-native",
  "fallback-focusable",
];

const bars = ["editor", "options", "single", "ordered", "all-disabled", "fallback"];

/**
 * A closed trigger's full attribute set: a Menu Trigger's `role="menuitem"` button naming its own
 * Content, and the Content named by the trigger's ID. `state` overrides the tab stop and the
 * disabled attributes.
 */
function closedTrigger(
  read: Record<string, string | null>,
  state: { tabindex?: string; disabled?: "native" | "focusable"; id?: string } = {},
): Record<string, string | null> {
  const id = state.id ?? read["id"];
  let disabled: Record<string, string | null> = {
    "aria-disabled": null,
    "data-disabled": null,
    disabled: null,
  };

  if (state.disabled === "native") {
    disabled = { "aria-disabled": "true", "data-disabled": "", disabled: "" };
  } else if (state.disabled === "focusable") {
    disabled = { "aria-disabled": "true", "data-disabled": "", disabled: null };
  }

  return {
    role: "menuitem",
    type: "button",
    tabindex: state.tabindex ?? "-1",
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    "aria-controls": read["content-id"],
    ...disabled,
    id,
    "content-id": read["content-id"],
    "content-labelledby": id,
  };
}

test("MB2 server HTML carries the bar's and triggers' roles, the single tab stop with its focusable disabled fallback, the Menu Triggers' attributes and replaced Options, and eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  const server: Record<string, Record<string, string | null>> = {};
  const serverBars: Record<string, (string | null)[]> = {};

  await fixture(page, "menubar", info, async () => {
    for (const id of serverTriggers) {
      server[id] = await triggerAttributes(page.getByTestId(id));
    }

    for (const id of bars) {
      const bar = page.getByTestId(id);

      serverBars[id] = [await bar.getAttribute("role"), await bar.getAttribute("aria-orientation")];
    }
  });

  for (const id of bars) {
    expect(serverBars[id], id).toEqual(["menubar", null]);
  }

  const expected: Record<string, Record<string, string | null>> = {
    "file-trigger": closedTrigger(server["file-trigger"], { tabindex: "0" }),
    "edit-trigger": closedTrigger(server["edit-trigger"], { id: "edit-trigger-id" }),
    "view-trigger": closedTrigger(server["view-trigger"]),
    // Factory Options enable the trigger its input disables and name it; existing Options disable
    // its enabled input but keep it focusable.
    "factory-trigger": closedTrigger(server["factory-trigger"], {
      tabindex: "0",
      id: "factory-trigger-id",
    }),
    "plain-disabled-trigger": closedTrigger(server["plain-disabled-trigger"], {
      disabled: "native",
    }),
    "existing-trigger": closedTrigger(server["existing-trigger"], {
      id: "existing-trigger-id",
      disabled: "focusable",
    }),
    "help-trigger": closedTrigger(server["help-trigger"], { tabindex: "0" }),
    "ordered-alpha": closedTrigger(server["ordered-alpha"], { tabindex: "0" }),
    "ordered-beta": closedTrigger(server["ordered-beta"]),
    "ordered-gamma": closedTrigger(server["ordered-gamma"]),
    // Every trigger natively disabled: no tab stop at all.
    "disabled-one": closedTrigger(server["disabled-one"], { disabled: "native" }),
    "disabled-two": closedTrigger(server["disabled-two"], { disabled: "native" }),
    // No enabled trigger: the stop falls back to the first focusable disabled one.
    "fallback-native": closedTrigger(server["fallback-native"], { disabled: "native" }),
    "fallback-focusable": closedTrigger(server["fallback-focusable"], {
      tabindex: "0",
      disabled: "focusable",
    }),
  };

  for (const id of serverTriggers) {
    expect(server[id], id).toEqual(expected[id]);
    expect(server[id]["id"], id).toMatch(/\S/);
    expect(server[id]["content-id"], id).toMatch(/\S/);
  }

  // `fixture` already proved the saved nodes were kept; the attributes are unchanged too.
  for (const id of serverTriggers) {
    expect(await triggerAttributes(page.getByTestId(id)), id).toEqual(server[id]);
  }

  for (const id of bars) {
    await expect(page.getByTestId(id)).toHaveAttribute("role", "menubar");
    await expect(page.getByTestId(id)).not.toHaveAttribute("aria-orientation", /.*/);
  }

  await expect(page.getByTestId("editor")).toHaveAccessibleName("Editor");
});

test("MB3 ArrowLeft, ArrowRight, Home and End move between the triggers in DOM order, wrapping, reading the focused trigger's direction, skip a natively disabled trigger and reach a focusable disabled one, open nothing, and Tab enters and leaves the bar at one stop", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  const file = page.getByTestId("file-trigger");

  await page.getByTestId("before").focus();
  await page.keyboard.press("Tab");
  await expect(file).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expectState(page, "edit-trigger", [], "edit-trigger");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "view-trigger", [], "view-trigger");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "file-trigger", [], "file-trigger");
  await page.keyboard.press("ArrowLeft");
  await expectState(page, "view-trigger", [], "view-trigger");
  await page.keyboard.press("Home");
  await expectState(page, "file-trigger", [], "file-trigger");
  await page.keyboard.press("End");
  await expectState(page, "view-trigger", [], "view-trigger");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("after")).toBeFocused();
  // Leaving the bar returns the stop to the first enabled trigger, as a Toolbar's.
  await page.keyboard.press("Shift+Tab");
  await expectState(page, "file-trigger", [], "file-trigger");
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByTestId("before")).toBeFocused();

  // Right to left on the bar: ArrowLeft is next.
  await setBar(page, { dir: "rtl" });
  await expect(page.getByTestId("editor")).toHaveAttribute("dir", "rtl");
  await file.focus();
  await page.keyboard.press("ArrowLeft");
  await expectState(page, "edit-trigger", [], "edit-trigger");
  // Edit's own direction decides on Edit: left to right there, so ArrowRight is next.
  await setEdit(page, { dir: "ltr" });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("dir", "ltr");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "view-trigger", [], "view-trigger");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "edit-trigger", [], "edit-trigger");
  await setEdit(page, { dir: null });
  await setBar(page, { dir: "ltr" });

  // The Options bar: the natively disabled Plain is skipped; the focusable disabled Existing is
  // reached and opens nothing.
  await page.getByTestId("factory-trigger").focus();
  await page.keyboard.press("ArrowRight");
  await expectState(page, "existing-trigger", [], "existing-trigger", "options");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectSettled(page, "existing-trigger", [], "existing-trigger", "options");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "factory-trigger", [], "factory-trigger", "options");
});

/** Closes every menu by writes, restores Edit and the bar, and clears the logs. */
async function reset(page: Page): Promise<void> {
  await page.evaluate(() => {
    const hooks = window.menubarFixture!;

    hooks.edit({
      disabled: false,
      focusable: false,
      hidden: false,
      dir: null,
      rootDisabled: false,
    });
    hooks.bar({ dir: "ltr", shifted: false });
    hooks.write("file", false);
    hooks.write("edit", false);
    hooks.write("view", false);
  });
  await page.getByTestId("before").focus();
  await expect
    .poll(() => snapshot(page))
    .toEqual({ focus: "before", open: [], stops: ["file-trigger"] });
  await expect(page.getByTestId("edit-trigger")).not.toHaveAttribute("hidden", /.*/);
  await expect(page.getByTestId("edit-trigger")).not.toHaveAttribute("disabled", /.*/);
  await takeWrites(page);
}

/** Opens File with a mouse click, then moves the mouse onto Edit, which switches to it. */
async function hoverOpenEdit(page: Page): Promise<void> {
  await page.getByTestId("file-trigger").click();
  await expectState(page, "file-new", ["file-content"], "file-trigger");
  await page.getByTestId("edit-trigger").hover();
  await expectState(page, "edit-trigger", ["edit-content"], "edit-trigger");
}

test("MB4 a trigger keeps the tab stop while focus is in its menu or a submenu, and Escape returns focus to it", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await openFile(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expectState(page, "format-trigger", ["file-content", "export-content"], "file-trigger");
  await page.keyboard.press("ArrowRight");
  await expectState(
    page,
    "format-pdf",
    ["file-content", "export-content", "format-content"],
    "file-trigger",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expectSettled(page, "file-trigger", [], "file-trigger");

  // Edit's menu, reached from the bar, keeps Edit as the stop.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expectState(page, "edit-copy", ["edit-content"], "edit-trigger");
  await page.keyboard.press("Escape");
  await expectSettled(page, "edit-trigger", [], "edit-trigger");
});

test("MB5 composers replace a trigger's Options with a factory and an existing provider whose ID and disabled state win over their inputs after hydration, and Options that turn Edit focusable-disabled during the arrow's event are read there", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  const factory = page.getByTestId("factory-trigger");
  const existing = page.getByTestId("existing-trigger");

  await expect(factory).toHaveAttribute("id", "factory-trigger-id");
  await expect(factory).not.toHaveAttribute("disabled", /.*/);
  await expect(page.getByTestId("factory-content")).toHaveAttribute(
    "aria-labelledby",
    "factory-trigger-id",
  );
  await expect(existing).toHaveAttribute("id", "existing-trigger-id");
  await expect(existing).toHaveAttribute("aria-disabled", "true");
  await expect(existing).not.toHaveAttribute("disabled", /.*/);

  // The factory trigger opens and its arrow reaches the focusable disabled composer, closing it.
  await factory.focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "factory-item", ["factory-content"], "factory-trigger", "options");
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "existing-trigger", [], "existing-trigger", "options");

  // Edit turns focusable-disabled inside the arrow's own event, before the bar reads it.
  await openFile(page);
  await takeWrites(page);
  await page.evaluate(() => {
    document.addEventListener(
      "keydown",
      () => {
        window.menubarFixture!.edit({ disabled: true, focusable: true });
      },
      { capture: true, once: true },
    );
  });
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "edit-trigger", [], "edit-trigger");
  expect((await takeWrites(page)).writes).toEqual(["file:false"]);
});

test("MB6 a keyed @for bar reordered at runtime moves and switches in the new DOM order", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await page.evaluate(() => window.menubarFixture!.reorder());
  await expect(page.getByTestId("ordered").locator("[role=menuitem]").first()).toHaveText("gamma");
  await page.getByTestId("ordered-gamma").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("ordered-beta")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("ordered-beta-item")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("ordered-alpha-item")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("ordered-gamma-item")).toBeFocused();
});

for (const touch of [false, true]) {
  test.describe(touch ? "touch" : "mouse", () => {
    test.use({ hasTouch: touch });

    test(`MB7 a ${touch ? "touch tap" : "mouse click"} on Edit while File is open, with no hover over the open bar, opens Edit on its first item and closes File, and nothing pulls focus back`, async ({
      page,
    }, info) => {
      await fixture(page, "menubar", info);

      const edit = page.getByTestId("edit-trigger");

      if (!touch) {
        // Parked before File opens, so the press needs no move over the open bar.
        await edit.hover();
      }

      await openFile(page);
      await takeWrites(page);
      await traceFocus(page);

      if (touch) {
        await edit.tap();
      } else {
        await page.mouse.down();
        await page.mouse.up();
      }

      await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
      expect(await focusTrace(page)).not.toContain("file-trigger");
      expect((await takeWrites(page)).writes).toEqual(["file:false", "edit:true"]);
    });
  });
}

test("MB8 an outside press that closes File before Edit's click is a later gesture: Edit's click opens it on its first item", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await openFile(page);
  await takeWrites(page);

  const box = await page.getByTestId("editor").boundingBox();

  // An empty point of the bar, past its last trigger: outside File's layer.
  await page.mouse.click(box!.x + box!.width - 4, box!.y + 4);
  await expect.poll(async () => (await snapshot(page)).open).toEqual([]);
  expect((await takeWrites(page)).writes).toEqual(["file:false"]);
  await page.getByTestId("edit-trigger").click();
  await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
  expect((await takeWrites(page)).writes).toEqual(["edit:true"]);
});

test("MB13 menus opened by writes through a model and through replaced Options both stay open; a user's opening closes them in order", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  const edit = page.getByTestId("edit-trigger");

  await writeOpen(page, "file", true);
  await writeOpen(page, "view", true);
  await expect
    .poll(async () => (await snapshot(page)).open)
    .toEqual(["file-content", "view-content"]);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).toEqual(["file-content", "view-content"]);

  // A user's opening closes both written menus, in document order, before Edit opens.
  await edit.focus();
  await takeWrites(page);
  await page.keyboard.press("ArrowDown");
  await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
  expect((await takeWrites(page)).writes).toEqual(["file:false", "view:false", "edit:true"]);
});

test("MB14 a hidden enabled Edit and a hidden focusable disabled Edit as arrow targets close nothing; shown and focusable disabled, Edit takes focus and File closes", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await setEdit(page, { hidden: true });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("hidden", "");
  await openFile(page);
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "file-new", ["file-content"], "file-trigger");

  await setEdit(page, { disabled: true, focusable: true });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "file-new", ["file-content"], "file-trigger");

  await setEdit(page, { hidden: false });
  await expect(page.getByTestId("edit-trigger")).not.toHaveAttribute("hidden", /.*/);
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "edit-trigger", [], "edit-trigger");
});

for (const direction of ["ltr", "rtl"]) {
  const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
  const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft";

  test(`MB15 ${direction}: in a menu, the forward arrow on a plain item at any depth and the back arrow in the top-level menu open the neighbouring menu on its first item, wrapping, while sub-triggers and submenus keep their own arrows`, async ({
    page,
  }, info) => {
    await fixture(page, "menubar", info);
    await setBar(page, { dir: direction });
    await expect(page.getByTestId("editor")).toHaveAttribute("dir", direction);

    await openFile(page);
    await traceFocus(page);
    await page.keyboard.press(forward);
    await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
    expect(await focusTrace(page)).toEqual(["edit-trigger", "edit-copy"]);

    // From Content itself, forward and back move to the neighbouring menus too.
    await reset(page);
    await setBar(page, { dir: direction });
    await openFile(page);
    await page.getByTestId("file-content").focus();
    await expectState(page, "file-content", ["file-content"], "file-trigger");
    await page.keyboard.press(forward);
    await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");

    await reset(page);
    await setBar(page, { dir: direction });
    await openFile(page);
    await page.getByTestId("file-content").focus();
    await expectState(page, "file-content", ["file-content"], "file-trigger");
    await page.keyboard.press(back);
    await expectSettled(page, "view-zoom", ["view-content"], "view-trigger");

    await reset(page);
    await setBar(page, { dir: direction });
    await openFile(page);
    await page.keyboard.press(back);
    await expectSettled(page, "view-zoom", ["view-content"], "view-trigger");

    // A sub-trigger's forward arrow opens its submenu; a submenu's back arrow closes only it.
    await reset(page);
    await setBar(page, { dir: direction });
    await openFile(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press(forward);
    await expectState(page, "format-trigger", ["file-content", "export-content"], "file-trigger");
    await page.keyboard.press(forward);
    await expectState(
      page,
      "format-pdf",
      ["file-content", "export-content", "format-content"],
      "file-trigger",
    );
    await page.keyboard.press(back);
    await expectState(page, "format-trigger", ["file-content", "export-content"], "file-trigger");
    await page.keyboard.press(forward);
    await expectState(
      page,
      "format-pdf",
      ["file-content", "export-content", "format-content"],
      "file-trigger",
    );
    await takeWrites(page);
    await page.keyboard.press(forward);
    await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
    expect((await takeWrites(page)).writes).toEqual([
      "format:false",
      "export:false",
      "file:false",
      "edit:true",
    ]);

    // A disabled sub-trigger's forward arrow does nothing.
    await reset(page);
    await setBar(page, { dir: direction });
    await openFile(page);
    await page.keyboard.press("ArrowUp");
    await expectState(page, "recent-trigger", ["file-content"], "file-trigger");
    await page.keyboard.press(forward);
    await expectSettled(page, "recent-trigger", ["file-content"], "file-trigger");
  });
}

const splitIds = [
  "split-file-trigger",
  "split-file-content",
  "split-edit-trigger",
  "split-edit-content",
  "split-view-trigger",
  "split-view-content",
];

test("MB16 a trigger in its own hydrate boundary joins the bar when it hydrates, and a Content in an inner boundary names itself in its trigger's aria-controls only once it hydrates", async ({
  page,
}, info) => {
  const file = page.getByTestId("split-file-trigger");
  const view = page.getByTestId("split-view-trigger");
  const edit = page.getByTestId("split-edit-trigger");
  const release = await bootstrapHeld(page, "/menubar-split", info);
  const server = {
    controls: await view.getAttribute("aria-controls"),
    edit: await edit.count(),
    editTabIndex: (await edit.count()) === 1 ? await edit.getAttribute("tabindex") : null,
    fileTabIndex: await file.getAttribute("tabindex"),
  };

  // Saved here and compared by identity after hydration: View's `aria-controls` changes on purpose,
  // which the shared retention check would count as a change.
  await page.evaluate((ids) => {
    const saved: Record<string, Element | null> = {};

    for (const id of ids) {
      saved[id] = document.querySelector(`[data-testid="${id}"]`);
    }

    (window as unknown as { splitNodes: Record<string, Element | null> }).splitNodes = saved;
  }, splitIds);
  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await stopRetentionObservation(page);

  // Each server node is the one now in the document under its test ID (absent ones stay absent).
  const retained = async (): Promise<Record<string, boolean | null>> => {
    return page.evaluate((ids) => {
      const saved = (window as unknown as { splitNodes: Record<string, Element | null> })
        .splitNodes;
      const result: Record<string, boolean | null> = {};

      for (const id of ids) {
        const node = saved[id];

        result[id] = null;

        if (node !== null) {
          result[id] = document.querySelector(`[data-testid="${id}"]`) === node;
        }
      }

      return result;
    }, splitIds);
  };
  const first = await retained();

  for (const id of splitIds) {
    expect(first[id], id).not.toBe(false);
  }

  // The bar's own nodes hydrate in place in either mode.
  for (const id of ["split-file-trigger", "split-file-content", "split-view-trigger"]) {
    expect(first[id], id).toBe(true);
  }
  expect(server.fileTabIndex).toBe("0");

  if (!incremental(info)) {
    // Without incremental hydration the server renders the blocks' placeholders, and the browser
    // renders them once their default trigger fires.
    expect(server).toMatchObject({ controls: null, edit: 0 });
    await expect(edit).toHaveCount(1);
    await expect(view).toHaveAttribute("aria-controls", "split-view-content-id");
    await file.focus();
    await page.keyboard.press("ArrowRight");
    await expect(edit).toBeFocused();

    return;
  }

  expect(server).toMatchObject({ controls: "split-view-content-id", edit: 1, editTabIndex: "-1" });

  // Edit hasn't hydrated: it isn't in the arrow sequence; View's Content isn't registered.
  await expect(view).not.toHaveAttribute("aria-controls", /.*/);
  await file.focus();
  await page.keyboard.press("ArrowRight");
  await expect(view).toBeFocused();

  // Nor in the bar's switch: from File's menu the arrow passes the dehydrated Edit to View.
  const fileContent = page.getByTestId("split-file-content");
  const popoverOpen = (locator: Locator) =>
    locator.evaluate((node) => node.matches(":popover-open"));

  await file.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("split-file-new")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(view).toBeFocused();
  await expect(view).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => popoverOpen(fileContent)).toBe(false);
  await page.keyboard.press("Escape");

  await page.getByTestId("split-hydrate-edit").click();
  await expect
    .poll(async () => {
      await file.focus();
      await page.keyboard.press("ArrowRight");

      return page.evaluate(() => (document.activeElement as HTMLElement).dataset["testid"]);
    })
    .toBe("split-edit-trigger");

  // Hydrated, Edit has joined the bar too: the arrow from File's menu switches to it.
  await file.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("split-file-new")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("split-edit-copy")).toBeFocused();
  await expect.poll(() => popoverOpen(fileContent)).toBe(false);
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();

  await page.getByTestId("split-hydrate-content").click();
  await expect(view).toHaveAttribute("aria-controls", "split-view-content-id");
  await view.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("split-view-zoom")).toBeFocused();

  // Every server node, the dehydrated Edit and View's Content included, was hydrated in place.
  expect(await retained()).toEqual({
    "split-file-trigger": true,
    "split-file-content": true,
    "split-edit-trigger": true,
    "split-edit-content": true,
    "split-view-trigger": true,
    "split-view-content": true,
  });
});

test("MB17 a focusable disabled neighbour takes focus from a menu and closes it, a natively disabled one is skipped, and a single-menu bar's arrows do nothing", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await setEdit(page, { disabled: true, focusable: true });
  await openFile(page);
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "edit-trigger", [], "edit-trigger");

  await reset(page);
  await setEdit(page, { disabled: true });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("disabled", "");
  await openFile(page);
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "view-zoom", ["view-content"], "view-trigger");

  // Edit focusable while its Menu root is disabled: reached and settled the same way, from a menu
  // and from File's trigger (D6); the disabled root can't open.
  for (const from of ["menu", "trigger"] as const) {
    await reset(page);
    await setEdit(page, { rootDisabled: true, focusable: true });
    await expect(page.getByTestId("edit-trigger")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("edit-trigger")).not.toHaveAttribute("disabled", /.*/);

    if (from === "menu") {
      await openFile(page);
    } else {
      await hoverOpenFile(page);
    }

    await takeWrites(page);
    await page.keyboard.press("ArrowRight");
    await expectSettled(page, "edit-trigger", [], "edit-trigger");
    expect((await takeWrites(page)).writes).toEqual(["file:false"]);
  }

  await reset(page);
  await page.getByTestId("help-trigger").focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "help-about", ["help-content"], "help-trigger", "single");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expectSettled(page, "help-about", ["help-content"], "help-trigger", "single");
});

test("MB18 while a menu is open, ArrowLeft, ArrowRight, Home and End on a trigger switch to the focused trigger's menu without an item request, and a focusable disabled trigger only closes it", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await hoverOpenEdit(page);
  await page.keyboard.press("ArrowRight");
  await expectSettled(page, "view-trigger", ["view-content"], "view-trigger");
  await page.keyboard.press("ArrowLeft");
  await expectSettled(page, "edit-trigger", ["edit-content"], "edit-trigger");
  await page.keyboard.press("Home");
  await expectSettled(page, "file-trigger", ["file-content"], "file-trigger");
  await page.keyboard.press("End");
  await expectSettled(page, "view-trigger", ["view-content"], "view-trigger");
  await setEdit(page, { disabled: true, focusable: true });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowLeft");
  await expectSettled(page, "edit-trigger", [], "edit-trigger");
});

test("MB19 Tab and Shift+Tab close every menu of the bar from a trigger, after a hover or an arrow switch, from a closed trigger with another menu open, and from an item with an app-opened sibling; a prevented or Ctrl-modified Tab closes nothing", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await hoverOpenEdit(page);
  await page.keyboard.press("Tab");
  await expectSettled(page, "after", [], "file-trigger");

  await reset(page);
  await hoverOpenEdit(page);
  await page.keyboard.press("ArrowRight");
  await expectState(page, "view-trigger", ["view-content"], "view-trigger");
  await page.keyboard.press("Shift+Tab");
  await expectSettled(page, "before", [], "file-trigger");

  // File open with focus on Edit's closed trigger.
  await reset(page);
  await openFile(page);
  await page.getByTestId("edit-trigger").focus();
  await expectState(page, "edit-trigger", ["file-content"], "edit-trigger");
  await page.keyboard.press("Tab");
  await expectSettled(page, "after", [], "file-trigger");

  await reset(page);
  await openFile(page);
  await writeOpen(page, "view", true);
  await expect
    .poll(async () => (await snapshot(page)).open)
    .toEqual(["file-content", "view-content"]);
  await page.keyboard.press("Tab");
  await expectSettled(page, "after", [], "file-trigger");

  await reset(page);
  await openFile(page);
  await writeOpen(page, "view", true);
  await expect
    .poll(async () => (await snapshot(page)).open)
    .toEqual(["file-content", "view-content"]);
  await page.keyboard.press("Shift+Tab");
  await expectSettled(page, "before", [], "file-trigger");

  await reset(page);
  await hoverOpenEdit(page);

  const ignored = await page.getByTestId("edit-trigger").evaluate((element) => {
    const results: boolean[] = [];

    for (const init of [
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { isComposing: true },
    ]) {
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, ...init }),
      );
    }

    const prevented = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });

    prevented.preventDefault();
    element.dispatchEvent(prevented);
    results.push(document.querySelector('[data-testid="edit-content"]')!.matches(":popover-open"));

    return results;
  });

  expect(ignored).toEqual([true]);
  await expectSettled(page, "edit-trigger", ["edit-content"], "edit-trigger");
});

for (const key of ["Enter", "Space"]) {
  const press = key === "Space" ? " " : key;

  test(`MB20 ${key} on a trigger whose menu is open, as after a hover switch, enters it on its first item and never clicks it closed`, async ({
    page,
  }, info) => {
    await fixture(page, "menubar", info);
    await hoverOpenEdit(page);
    await takeWrites(page);
    await page.keyboard.press(press);
    await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
    expect(await takeWrites(page)).toEqual({ writes: [], clicks: [] });
  });
}

test("MB21 a pointer click on a trigger whose opening still waits for its last item toggles the menu closed", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  const help = page.getByTestId("help-trigger");

  await help.focus();
  await page.keyboard.press("ArrowUp");
  // The last item is hidden: Content holds focus and the request stays pending.
  await expectState(page, "help-content", ["help-content"], "help-trigger", "single");
  await help.click();
  await expectSettled(page, "help-trigger", [], "help-trigger", "single");
});

test("MB22 a mouse resting on Edit's second item when an arrow switch opens Edit doesn't take focus from its first item", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await page.getByTestId("edit-trigger").focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "edit-copy", ["edit-content"], "edit-trigger");

  const paste = await center(page.getByTestId("edit-paste"));

  await page.mouse.move(paste.x - 10, paste.y);
  await page.mouse.move(paste.x, paste.y);
  await expectState(page, "edit-paste", ["edit-content"], "edit-trigger");
  await page.keyboard.press("Escape");
  await expectState(page, "edit-trigger", [], "edit-trigger");
  await openFile(page);
  await page.keyboard.press("ArrowRight");
  await expectState(page, "edit-copy", ["edit-content"], "edit-trigger");
  // The engine's boundary events for the still pointer, at its last position.
  await page.mouse.move(paste.x, paste.y);
  await expectSettled(page, "edit-copy", ["edit-content"], "edit-trigger");
});

test("MB23 once a menu is open, the mouse moving over another trigger switches to its menu, focusing the trigger, and over its items focuses them; a disabled trigger or a bar with no open menu doesn't switch; a click on the hovered trigger closes it", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await page.getByTestId("file-trigger").click();
  await expectState(page, "file-new", ["file-content"], "file-trigger");
  await takeWrites(page);
  await traceFocus(page);
  await page.getByTestId("edit-trigger").hover();
  await expectSettled(page, "edit-trigger", ["edit-content"], "edit-trigger");
  expect((await takeWrites(page)).writes).toEqual(["file:false", "edit:true"]);
  expect(await focusTrace(page)).toEqual(["edit-trigger"]);
  await page.getByTestId("edit-paste").hover();
  await expectState(page, "edit-paste", ["edit-content"], "edit-trigger");
  await page.getByTestId("edit-trigger").click();
  await expectSettled(page, "edit-trigger", [], "edit-trigger");

  // No open menu: hovering opens nothing.
  await page.getByTestId("view-trigger").hover();
  await page.getByTestId("file-trigger").hover();
  await expectSettled(page, "edit-trigger", [], "edit-trigger");

  // A disabled trigger doesn't switch.
  await page.getByTestId("file-trigger").click();
  await expectState(page, "file-new", ["file-content"], "file-trigger");
  await setEdit(page, { disabled: true });
  await expect(page.getByTestId("edit-trigger")).toHaveAttribute("disabled", "");
  await page.getByTestId("edit-trigger").hover();
  await expectSettled(page, "file-new", ["file-content"], "file-trigger");
});

test("MB24 a mouse that left a trigger and comes back to its exact last point switches; one standing still while the layout moves another trigger under it doesn't", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  const point = await center(page.getByTestId("edit-trigger"));
  const bar = await page.getByTestId("editor").boundingBox();

  await page.mouse.move(point.x, point.y);
  // Out to an empty point of the bar, past its last trigger.
  await page.mouse.move(bar!.x + bar!.width - 4, point.y);
  await page.getByTestId("view-trigger").focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "view-zoom", ["view-content"], "view-trigger");
  await page.mouse.move(point.x, point.y);
  await expectSettled(page, "edit-trigger", ["edit-content"], "edit-trigger");

  // Standing still on Edit while the bar shifts File under the pointer.
  await reset(page);
  await page.mouse.move(point.x - 5, point.y);
  await page.mouse.move(point.x, point.y);
  await page.getByTestId("view-trigger").focus();
  await page.keyboard.press("ArrowDown");
  await expectState(page, "view-zoom", ["view-content"], "view-trigger");
  await setBar(page, { shifted: true });
  await expect
    .poll(async () => {
      const file = await page.getByTestId("file-trigger").boundingBox();

      return file!.x <= point.x && point.x <= file!.x + file!.width;
    })
    .toBe(true);
  await page.mouse.move(point.x, point.y);
  await expectSettled(page, "view-zoom", ["view-content"], "view-trigger");
});

test("MB25 a click on Edit's trigger keeps Edit open while its non-dismissible Popover vetoes, while a switch to File closes both, and Edit reopens with the Popover closed", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);
  await page.getByTestId("edit-trigger").click();
  await expectState(page, "edit-copy", ["edit-content"], "edit-trigger");
  await page.getByTestId("edit-details-trigger").click();
  await expect
    .poll(async () => (await snapshot(page)).open)
    .toEqual(["edit-content", "edit-details"]);
  await page.getByTestId("edit-trigger").click();
  await page.waitForTimeout(300);
  expect((await snapshot(page)).open).toEqual(["edit-content", "edit-details"]);
  await page.getByTestId("file-trigger").hover();
  await expectSettled(page, "file-trigger", ["file-content"], "file-trigger");
  await page.getByTestId("edit-trigger").hover();
  await expectSettled(page, "edit-trigger", ["edit-content"], "edit-trigger");
});

test("MB26 a trigger click that hydrates the bar is replayed once and opens its menu on its first item", async ({
  page,
}, info) => {
  if (!incremental(info)) {
    await fixture(page, "menubar", info);
    await takeWrites(page);
    await page.getByTestId("file-trigger").click();
    await expectSettled(page, "file-new", ["file-content"], "file-trigger");
    expect((await takeWrites(page)).writes).toEqual(["file:true"]);

    return;
  }

  const release = await bootstrapHeld(page, "/menubar", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await page.getByTestId("file-trigger").click();
  await expectSettled(page, "file-new", ["file-content"], "file-trigger");
  expect((await takeWrites(page)).writes).toEqual(["file:true"]);
  await assertReferences(page, info);
  await stopRetentionObservation(page);
});

/** Opens View with a click, then moves the mouse onto File, which switches to it: File open, its trigger focused. */
async function hoverOpenFile(page: Page): Promise<void> {
  await page.getByTestId("view-trigger").click();
  await expectState(page, "view-zoom", ["view-content"], "view-trigger");
  await page.getByTestId("file-trigger").hover();
  await expectState(page, "file-trigger", ["file-content"], "file-trigger");
}

test("MB28 while a menu is open, a key the bar doesn't take never switches, even when a listener moves focus to another trigger: a handled Ctrl+ArrowRight, a handled printable key and an unhandled one", async ({
  page,
}, info) => {
  await fixture(page, "menubar", info);

  // A consumer shortcut on the document, before the bar: it handles the key and focuses Edit.
  await page.evaluate(() => {
    document.addEventListener(
      "keydown",
      (event) => {
        const isShortcut = event.key === "ArrowRight" && event.ctrlKey;

        if (isShortcut || event.key === "x") {
          event.preventDefault();
          document.querySelector<HTMLElement>('[data-testid="edit-trigger"]')!.focus();
        }

        // An unmodified key that isn't the bar's, left unprevented.
        if (event.key === "y") {
          document.querySelector<HTMLElement>('[data-testid="edit-trigger"]')!.focus();
        }
      },
      true,
    );
  });

  for (const key of ["Control+ArrowRight", "x", "y"]) {
    await reset(page);
    await hoverOpenFile(page);
    await takeWrites(page);
    await page.keyboard.press(key);
    await expectSettled(page, "edit-trigger", ["file-content"], "edit-trigger");
    expect((await takeWrites(page)).writes).toEqual([]);
  }
});
