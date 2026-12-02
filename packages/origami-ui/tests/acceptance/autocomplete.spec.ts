import type { Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import { pauseExitOnStart, resumeAnimations } from "./animations.js";
import { assertReferences, bootstrapHeld, fixture } from "./observation.js";

// Autocomplete (section 50, AC).

interface Parts {
  readonly input: Locator;
  readonly list: Locator;
  readonly item: (name: string) => Locator;
}

async function open(page: Page, info: TestInfo): Promise<void> {
  await fixture(page, "autocomplete", info);
}

function parts(page: Page, name: "commands" | "search" | "palette"): Parts {
  const list = page.getByTestId(`${name}-list`);

  return {
    input: page.getByTestId(`${name}-input`),
    list,
    item: (title) => list.getByRole("option", { name: title, exact: true }),
  };
}

/** A command as the fixture's palette holds it. */
interface Command {
  readonly id: string;
  readonly title: string;
  readonly disabled?: boolean;
  readonly value?: string;
}

/** The fixture as `window.autocompleteFixture` exposes it; only the members the cases call. */
interface AutocompleteFixture {
  readonly commandsAutoHighlight: { set(value: boolean): void };
  readonly paletteAutoHighlight: { set(value: boolean): void };
  readonly palette: { (): readonly Command[]; set(value: readonly Command[]): void };
  readonly renders: { update(update: (value: number) => number): void };
}

/**
 * Runs `change` on the fixture in the page, through a handle Playwright passes it as the first
 * argument. `change` runs in the browser: it can't close over test variables.
 */
async function onFixture(
  page: Page,
  change: (fixture: AutocompleteFixture) => void,
): Promise<void> {
  const fixture = await page.evaluateHandle(
    () => (window as unknown as { autocompleteFixture: AutocompleteFixture }).autocompleteFixture,
  );

  try {
    await fixture.evaluate(change);
  } finally {
    await fixture.dispose();
  }
}

/** Waits three frames, so after-render work and its re-render settled. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }),
  );
}

/** The input names `item` as its active descendant and the item is the selected option. */
async function expectActive(input: Locator, item: Locator): Promise<void> {
  const id = await item.getAttribute("id");

  expect(id).toMatch(/\S/);
  await expect(input).toHaveAttribute("aria-activedescendant", id!);
  await expect(item).toHaveAttribute("aria-selected", "true");
  await expect(item).toHaveAttribute("data-active", "");
}

test("AC1 typing non-empty text requests a list, which a gated inline List and gated popup Content mount by; emptying the input ends the request and unmounts them; aria-expanded follows the mount", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await expect(commands.input).toHaveAttribute("aria-expanded", "false");
  await expect(commands.list).toHaveCount(0);
  await commands.input.focus();
  await commands.input.pressSequentially("open");
  await expect(page.getByTestId("commands-open")).toHaveText("true");
  await expect(commands.list).toBeVisible();
  await expect(commands.input).toHaveAttribute("aria-expanded", "true");
  await expect(commands.input).toHaveAttribute(
    "aria-controls",
    (await commands.list.getAttribute("id"))!,
  );
  await expect(commands.list.getByRole("option")).toHaveText(["Open settings", "Open workspace"]);
  await expectActive(commands.input, commands.item("Open settings"));
  await commands.input.fill("");
  await expect(page.getByTestId("commands-open")).toHaveText("false");
  await expect(commands.list).toHaveCount(0);
  await expect(commands.input).toHaveAttribute("aria-expanded", "false");
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");

  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("ap");
  await expect(page.getByTestId("search-open")).toHaveText("true");
  await expect.poll(() => search.list.evaluate((list) => list.matches(":popover-open"))).toBe(true);
  await expect(search.input).toHaveAttribute("aria-expanded", "true");
  await expect(search.input).not.toHaveAttribute("aria-activedescendant");
  await search.input.fill("");
  await expect(search.list).toHaveCount(0);
  await expect(search.input).toHaveAttribute("aria-expanded", "false");
  await expect(search.input).toHaveValue("");
});

test("AC3 a valued item, by Enter after the arrows and by a click, writes its value as the text, ends the request, unmounts gated Content and emits chosen once; focus stays in the input", async ({
  page,
}, info) => {
  await open(page, info);

  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("a");
  await expect(search.item("Apricot")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expectActive(search.input, search.item("Apricot"));
  await page.keyboard.press("Enter");
  await expect(search.input).toHaveValue("Apricot");
  await expect(page.getByTestId("search-text")).toHaveText("Apricot");
  await expect(page.getByTestId("search-open")).toHaveText("false");
  await expect(search.list).toHaveCount(0);
  await expect(page.getByTestId("search-chosen")).toHaveText("Apricot");
  await expect(page.getByTestId("search-submissions")).toHaveText("");
  await expect(search.input).toBeFocused();
  await expect(page).toHaveURL(/\/autocomplete$/);

  await search.input.fill("b");
  await search.item("Blueberry").click();
  await expect(search.input).toHaveValue("Blueberry");
  await expect(search.list).toHaveCount(0);
  await expect(page.getByTestId("search-chosen")).toHaveText("Apricot, Blueberry");
  await expect(search.input).toBeFocused();

  const commands = parts(page, "commands");

  await commands.input.focus();
  await commands.input.pressSequentially("open");
  await expectActive(commands.input, commands.item("Open settings"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("commands-ran")).toHaveText("Open settings");
  await expect(commands.input).toHaveValue("open");
  await expect(commands.list).toHaveCount(0);
  await expect(commands.input).toBeFocused();
});

test("AC33 an opening key on a closed gated list lands its target once the rows render: ArrowDown the first, ArrowUp the last enabled item, Alt+ArrowDown none; a later edit or key drops the target", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await page.evaluate(() =>
    (
      window as unknown as {
        autocompleteFixture: { commandsAutoHighlight: { set(value: boolean): void } };
      }
    ).autocompleteFixture.commandsAutoHighlight.set(false),
  );
  await commands.input.focus();
  await page.keyboard.press("ArrowDown");
  await expect(commands.list).toBeVisible();
  await expectActive(commands.input, commands.item("Create report"));
  await page.keyboard.press("Escape");
  await expect(commands.list).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expectActive(commands.input, commands.item("Export data"));
  await page.keyboard.press("Alt+ArrowUp");
  await expect(commands.list).toHaveCount(0);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(commands.list).toBeVisible();
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");
  await page.keyboard.press("Escape");
  await expect(commands.list).toHaveCount(0);

  // A key that keeps its native default, dispatched with the opening key, retires its target.
  await commands.input.evaluate((input) => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  });
  await expect(commands.list).toBeVisible();
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");

  const search = parts(page, "search");

  await search.input.focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => search.list.evaluate((list) => list.matches(":popover-open"))).toBe(true);
  await expectActive(search.input, search.item("Cherry"));
});

test("AC22 under autoHighlight every edit puts the highlight on the first enabled match in DOM order, also after the matches change, and a list with no enabled match highlights nothing", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await expectActive(palette.input, palette.item("Create report"));
  await palette.input.focus();
  await palette.input.pressSequentially("open");
  await expectActive(palette.input, palette.item("Open settings"));
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Open workspace"));
  // An edit returns to the automatic highlight.
  await palette.input.press("Backspace");
  await expectActive(palette.input, palette.item("Open settings"));
  await palette.input.fill("zzz");
  await expect(palette.list.getByRole("option")).toHaveCount(0);
  await expect(palette.input).not.toHaveAttribute("aria-activedescendant");
  await expect(palette.input).toHaveAttribute("aria-expanded", "true");
  await onFixture(page, (fixture) =>
    fixture.palette.set(fixture.palette().map((c) => ({ ...c, disabled: true }))),
  );
  await palette.input.fill("open");
  await expect(palette.list.getByRole("option")).toHaveText(["Open settings", "Open workspace"]);
  for (const option of await palette.list.getByRole("option").all()) {
    await expect(option).toHaveAttribute("aria-disabled", "true");
  }
  await settle(page);
  await expect(palette.input).not.toHaveAttribute("aria-activedescendant");
  await expect(palette.list.locator("[data-active]")).toHaveCount(0);
});

test("AC23 async replacement highlights the first enabled new row; ArrowDown with no rows leaves the highlight automatic, so arriving results highlight their first row", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await palette.input.focus();
  await onFixture(page, (fixture) =>
    fixture.palette.set([
      { id: "a", title: "Alpha", disabled: true },
      { id: "b", title: "Bravo" },
      { id: "c", title: "Charlie" },
    ]),
  );
  await expectActive(palette.input, palette.item("Bravo"));
  await onFixture(page, (fixture) => fixture.palette.set([]));
  await expect(palette.list.getByRole("option")).toHaveCount(0);
  await palette.input.press("ArrowDown");
  await expect(palette.input).not.toHaveAttribute("aria-activedescendant");
  await onFixture(page, (fixture) =>
    fixture.palette.set([
      { id: "d", title: "Delta" },
      { id: "e", title: "Echo" },
    ]),
  );
  await expectActive(palette.input, palette.item("Delta"));
  // Still automatic: an insertion ahead moves it.
  await onFixture(page, (fixture) =>
    fixture.palette.set([{ id: "z", title: "Zulu" }, ...fixture.palette()]),
  );
  await expectActive(palette.input, palette.item("Zulu"));
});

test("AC24 a keyed reorder and an insertion ahead move an automatic highlight to the new first row and keep a key's or the pointer's highlight; an unrelated render never scrolls the list back", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");
  const options = palette.list.getByRole("option");

  await expectActive(palette.input, palette.item("Create report"));
  const before = await options.evaluateAll((elements) => elements.map((element) => element.id));

  await onFixture(page, (fixture) => {
    const [first, second, ...rest] = fixture.palette();

    fixture.palette.set([second, first, ...rest]);
  });
  await expectActive(palette.input, palette.item("Open settings"));
  // Keyed: the rows kept their elements and IDs, only their order changed.
  expect(await options.nth(1).getAttribute("id")).toBe(before[0]);
  await onFixture(page, (fixture) =>
    fixture.palette.set([{ id: "new", title: "New first" }, ...fixture.palette()]),
  );
  await expectActive(palette.input, palette.item("New first"));

  // A key's highlight sticks through a reorder and an insertion.
  await palette.input.focus();
  await palette.input.press("ArrowDown");
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Create report"));
  await onFixture(page, (fixture) => {
    const [first, second, ...rest] = fixture.palette();

    fixture.palette.set([{ id: "ahead", title: "Ahead" }, second, first, ...rest]);
  });
  await settle(page);
  await expectActive(palette.input, palette.item("Create report"));

  // The pointer's highlight sticks too.
  await palette.item("Open workspace").hover();
  await expectActive(palette.input, palette.item("Open workspace"));
  // Off the list first: WebKit sends a mouse move when rows shift under a resting pointer, which
  // would highlight the row that is under it now.
  await page.mouse.move(0, 0);
  await onFixture(page, (fixture) =>
    fixture.palette.set([{ id: "ahead-2", title: "Ahead again" }, ...fixture.palette()]),
  );
  await settle(page);
  await expectActive(palette.input, palette.item("Open workspace"));

  // An automatic highlight, scrolled out of view by the wheel, stays put on an unrelated render.
  await palette.input.pressSequentially("a");
  await palette.input.press("Backspace");
  await expectActive(palette.input, palette.item("Ahead again"));
  await palette.list.evaluate((list) => {
    list.scrollTop = 200;
  });
  await onFixture(page, (fixture) => fixture.renders.update((count) => count + 1));
  await expect(page.getByTestId("palette-renders")).toHaveText("1");
  await settle(page);
  expect(await palette.list.evaluate((list) => list.scrollTop)).toBe(200);
  await expectActive(palette.input, palette.item("Ahead again"));
});

test("AC25 disabling the highlighted row moves an automatic highlight to the next first enabled row and ends a key's highlight; re-enabling an earlier row moves the automatic highlight back to it; a valued inline choice writes its value and starts over from the first row", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await expectActive(palette.input, palette.item("Create report"));
  await onFixture(page, (fixture) =>
    fixture.palette.set(
      fixture.palette().map((c) => (c.id === "create" ? { ...c, disabled: true } : c)),
    ),
  );
  await expectActive(palette.input, palette.item("Open settings"));
  await palette.input.focus();
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Open workspace"));
  await onFixture(page, (fixture) =>
    fixture.palette.set(
      fixture.palette().map((c) => (c.id === "workspace" ? { ...c, disabled: true } : c)),
    ),
  );
  // The key's row is gone: the highlight is automatic again, on the first enabled row.
  await expectActive(palette.input, palette.item("Open settings"));
  await onFixture(page, (fixture) =>
    fixture.palette.set(fixture.palette().map((c) => ({ ...c, disabled: false }))),
  );
  await expectActive(palette.input, palette.item("Create report"));

  // Both rows match "sea" and still match the filled "search"; a key puts the highlight on the
  // second, so only the valued choice's reset returns it to the first.
  await palette.input.fill("sea");
  await expect(palette.list.getByRole("option")).toHaveText(["Search docs", "Fill search"]);
  await expectActive(palette.input, palette.item("Search docs"));
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Fill search"));
  await palette.input.press("Enter");
  await expect(palette.input).toHaveValue("search");
  await expect(page.getByTestId("commands-ran")).toHaveText("Fill search");
  await expect(palette.input).toHaveAttribute("aria-expanded", "true");
  await expect(palette.list.getByRole("option")).toHaveText(["Search docs", "Fill search"]);
  await expectActive(palette.input, palette.item("Search docs"));
  await palette.input.press("Enter");
  await expect(page.getByTestId("commands-ran")).toHaveText("Fill search, Search docs");
  await expect(palette.input).toHaveValue("search");
});

test("AC22 turning autoHighlight off ends the highlight it set on the same mounted rows, so Enter submits; turning it on highlights the first row again; a key's highlight, even on that row, survives turning it off", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await commands.input.focus();
  await commands.input.pressSequentially("open");
  await expectActive(commands.input, commands.item("Open settings"));
  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));
  await expect(commands.list.getByRole("option")).toHaveText(["Open settings", "Open workspace"]);
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");
  await commands.input.press("Enter");
  await expect(page.getByTestId("commands-submissions")).toHaveText("open");
  await expect(page.getByTestId("commands-ran")).toHaveText("");
  await expect(page.getByTestId("commands-open")).toHaveText("false");
  await expect(commands.list).toHaveCount(0);
  await commands.input.pressSequentially(" ");
  await commands.input.press("Backspace");
  await expect(commands.list).toBeVisible();
  await settle(page);
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");
  // On again over mounted rows with nothing active: the first row is highlighted.
  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(true));
  await expectActive(commands.input, commands.item("Open settings"));
  // A key takes the policy's own row, so turning it off keeps that row.
  await commands.input.press("ArrowDown");
  await expectActive(commands.input, commands.item("Open workspace"));
  await commands.input.press("ArrowUp");
  await expectActive(commands.input, commands.item("Open settings"));
  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));
  await settle(page);
  await expectActive(commands.input, commands.item("Open settings"));
  await commands.input.press("Enter");
  await expect(page.getByTestId("commands-ran")).toHaveText("Open settings");
  await expect(page.getByTestId("commands-submissions")).toHaveText("open");
});

test("AC25 under a manual policy a key's row that turns disabled keeps its place until the next key, also when it was the row the automatic policy had highlighted", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await palette.input.focus();
  await palette.input.pressSequentially("open");
  await expectActive(palette.input, palette.item("Open settings"));
  await palette.input.press("ArrowDown");
  await palette.input.press("ArrowUp");
  await expectActive(palette.input, palette.item("Open settings"));
  await onFixture(page, (fixture) => fixture.paletteAutoHighlight.set(false));
  await settle(page);
  await expectActive(palette.input, palette.item("Open settings"));
  await onFixture(page, (fixture) =>
    fixture.palette.set(
      fixture.palette().map((c) => (c.id === "settings" ? { ...c, disabled: true } : c)),
    ),
  );
  await expect(palette.item("Open settings")).toHaveAttribute("aria-disabled", "true");
  await settle(page);
  await expect(palette.input).toHaveAttribute(
    "aria-activedescendant",
    (await palette.item("Open settings").getAttribute("id"))!,
  );
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Open workspace"));
});

/** Whether popup Content is natively shown. */
function shown(list: Locator): Promise<boolean> {
  return list.evaluate((node) => node.matches(":popover-open"));
}

/** Counts `submit` events at the document and cancels them, so the page stays. */
async function countSubmits(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const record = window as unknown as { autocompleteSubmits: number };

    record.autocompleteSubmits = 0;
    document.addEventListener(
      "submit",
      (event) => {
        record.autocompleteSubmits++;
        event.preventDefault();
      },
      { capture: true },
    );
  });

  return () =>
    page.evaluate(() => (window as unknown as { autocompleteSubmits: number }).autocompleteSubmits);
}

/** A keydown dispatched on `input`, returning whether its default was prevented. */
function dispatchKey(
  input: Locator,
  init: {
    readonly key: string;
    readonly repeat?: boolean;
    readonly shiftKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
  },
): Promise<boolean> {
  return input.evaluate((node, keyInit) => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...keyInit });

    node.dispatchEvent(event);

    return event.defaultPrevented;
  }, init);
}

function mounted(page: Page): Parts {
  const list = page.getByTestId("mounted-list");

  return {
    input: page.getByTestId("mounted-input"),
    list,
    item: (title) => list.getByRole("option", { name: title, exact: true }),
  };
}

test("AC2 Escape, Tab, an outside press and a blur to an element or to nothing keep the text; Escape, Tab and the press end the request; an inline List keeps its highlight across a blur", async ({
  page,
}, info) => {
  await open(page, info);

  const search = parts(page, "search");
  const request = page.getByTestId("search-open");

  await search.input.focus();
  await search.input.pressSequentially("ap");
  await expect.poll(() => shown(search.list)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(request).toHaveText("false");
  await expect(search.list).toHaveCount(0);
  await expect(search.input).toHaveValue("ap");
  await expect(search.input).toBeFocused();

  await search.input.pressSequentially("r");
  await expect.poll(() => shown(search.list)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("search-submit")).toBeFocused();
  await expect(request).toHaveText("false");
  await expect(search.input).toHaveValue("apr");

  await search.input.focus();
  await search.input.press("Backspace");
  await expect.poll(() => shown(search.list)).toBe(true);
  await page.getByTestId("outside").click();
  await expect(request).toHaveText("false");
  await expect(search.list).toHaveCount(0);
  await expect(search.input).toHaveValue("ap");

  // A blur to nothing, as when the window loses focus, keeps the text and the request.
  await search.input.focus();
  await search.input.pressSequentially("p");
  await expect.poll(() => shown(search.list)).toBe(true);
  await search.input.evaluate((node) => node.dispatchEvent(new FocusEvent("blur")));
  await expect(search.input).toHaveValue("app");
  await expect(request).toHaveText("true");

  const palette = parts(page, "palette");

  await palette.input.focus();
  await palette.input.pressSequentially("open");
  await expectActive(palette.input, palette.item("Open settings"));
  await palette.input.press("ArrowDown");
  await expectActive(palette.input, palette.item("Open workspace"));
  // Focus moves to another element, a button, which ends the request.
  await page.getByTestId("mounted-outside").click();
  await expect(page.getByTestId("mounted-outside")).toBeFocused();
  await expect(page.getByTestId("palette-open")).toHaveText("false");
  await expect(palette.input).toHaveValue("open");
  await expectActive(palette.input, palette.item("Open workspace"));
  await palette.input.focus();
  await palette.input.press("Enter");
  await expect(page.getByTestId("commands-ran")).toHaveText("Open workspace");
});

test("AC4 Enter with nothing highlighted keeps its native default: the form submits once and submitted emits the text; Enter on a highlighted item chooses it and doesn't submit", async ({
  page,
}, info) => {
  await open(page, info);

  const submits = await countSubmits(page);
  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("zz");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("search-submissions")).toHaveText("zz");
  expect(await submits()).toBe(1);
  await expect(page.getByTestId("search-open")).toHaveText("false");

  await search.input.fill("ch");
  await page.keyboard.press("ArrowDown");
  await expectActive(search.input, search.item("Cherry"));
  await page.keyboard.press("Enter");
  await expect(search.input).toHaveValue("Cherry");
  await expect(page.getByTestId("search-chosen")).toHaveText("Cherry");
  await expect(page.getByTestId("search-submissions")).toHaveText("zz");
  expect(await submits()).toBe(1);

  // The request ended, so the next Enter has nothing highlighted and submits.
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("search-submissions")).toHaveText("zz, Cherry");
  expect(await submits()).toBe(2);
});

test("AC4 a chosen listener that submits the form sends the chosen text", async ({
  page,
}, info) => {
  await open(page, info);
  await page.evaluate(() => {
    const record = window as unknown as { autocompleteQueries: string[] };

    record.autocompleteQueries = [];
    document.addEventListener(
      "submit",
      (event) => {
        const form = event.target as HTMLFormElement;

        const query = new FormData(form).get("q");

        record.autocompleteQueries.push(typeof query === "string" ? query : "");
        event.preventDefault();
      },
      { capture: true },
    );
  });
  await page.getByTestId("search-submit-on-choose").click();

  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("ap");
  await page.keyboard.press("ArrowDown");
  await expectActive(search.input, search.item("Apple"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("search-chosen")).toHaveText("Apple");
  expect(
    await page.evaluate(
      () => (window as unknown as { autocompleteQueries: string[] }).autocompleteQueries,
    ),
  ).toEqual(["Apple"]);

  await search.input.fill("ch");
  await search.item("Cherry").click();
  expect(
    await page.evaluate(
      () => (window as unknown as { autocompleteQueries: string[] }).autocompleteQueries,
    ),
  ).toEqual(["Apple", "Cherry"]);
});

test("AC5 an item without a value keeps the text, ends the request and closes mounted popup Content, and emits chosen", async ({
  page,
}, info) => {
  await open(page, info);

  const popup = mounted(page);

  await popup.input.focus();
  await popup.input.pressSequentially("ap");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await expect(popup.list.getByRole("option")).toHaveText(["Apple", "Apricot", "Show all fruit"]);
  await page.keyboard.press("ArrowUp");
  await expectActive(popup.input, popup.item("Show all fruit"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("mounted-chosen")).toHaveText("all");
  await expect(popup.input).toHaveValue("ap");
  await expect(page.getByTestId("mounted-request")).toHaveText("false");
  await expect.poll(() => shown(popup.list)).toBe(false);
  await expect(popup.input).not.toHaveAttribute("aria-activedescendant");
  await expect(popup.input).toBeFocused();
});

test("AC7 Alt+ArrowDown requests without a highlight and Alt+ArrowUp ends it; Page keys move ten rows only while a list participates; Shift, Ctrl and Meta arrows keep their defaults; a held Enter does nothing", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));
  await commands.input.focus();
  expect(await dispatchKey(commands.input, { key: "PageDown" })).toBe(false);
  await settle(page);
  await expect(page.getByTestId("commands-open")).toHaveText("false");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(commands.list).toBeVisible();
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(commands.list).toHaveCount(0);
  // Under autoHighlight, Alt+ArrowDown's list gets the automatic first row.
  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(true));
  await page.keyboard.press("Alt+ArrowDown");
  await expectActive(commands.input, commands.item("Create report"));
  await page.keyboard.press("Alt+ArrowUp");
  await expect(commands.list).toHaveCount(0);
  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));

  for (const modifiers of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }]) {
    expect(await dispatchKey(commands.input, { key: "ArrowDown", ...modifiers })).toBe(false);
  }

  await settle(page);
  await expect(page.getByTestId("commands-open")).toHaveText("false");

  const palette = parts(page, "palette");

  await palette.input.focus();
  await expectActive(palette.input, palette.item("Create report"));
  await expect(page.getByTestId("palette-open")).toHaveText("false");
  // Ten enabled rows down: past the five named commands to the sixth extra one.
  await page.keyboard.press("PageDown");
  await expectActive(palette.input, palette.item("Extra command 6"));
  await page.keyboard.press("PageDown");
  await expectActive(palette.input, palette.item("Extra command 16"));
  await page.keyboard.press("PageUp");
  await expectActive(palette.input, palette.item("Extra command 6"));
  await page.keyboard.press("PageUp");
  await expectActive(palette.input, palette.item("Create report"));
  // Page keys move the highlight without requesting a list.
  await expect(page.getByTestId("palette-open")).toHaveText("false");
  expect(await dispatchKey(palette.input, { key: "ArrowDown", shiftKey: true })).toBe(false);
  await expectActive(palette.input, palette.item("Create report"));

  // A held Enter repeats: prevented, and nothing is chosen.
  expect(await dispatchKey(palette.input, { key: "Enter", repeat: true })).toBe(true);
  await settle(page);
  await expect(page.getByTestId("commands-ran")).toHaveText("");

  // In a form, a held Enter's repeats neither submit it nor emit submitted; the first press does.
  const submits = await countSubmits(page);
  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("zz");
  await page.keyboard.down("Enter");
  await expect(page.getByTestId("search-submissions")).toHaveText("zz");

  for (let index = 0; index < 3; index++) {
    expect(await dispatchKey(search.input, { key: "Enter", repeat: true })).toBe(true);
  }

  await page.keyboard.up("Enter");
  await settle(page);
  expect(await submits()).toBe(1);
  await expect(page.getByTestId("search-submissions")).toHaveText("zz");
});

test("AC10 a key's highlight scrolls its row into the inline List's view", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await palette.input.focus();
  await page.keyboard.press("ArrowUp");
  await expectActive(palette.input, palette.item("Create report"));
  await palette.input.fill("extra");
  await expectActive(palette.input, palette.item("Extra command 1"));
  await page.keyboard.press("ArrowUp");
  await expectActive(palette.input, palette.item("Extra command 1"));

  for (let index = 0; index < 3; index++) {
    await page.keyboard.press("PageDown");
  }

  await expectActive(palette.input, palette.item("Extra command 30"));
  await expect
    .poll(async () => {
      const row = (await palette.item("Extra command 30").boundingBox())!;
      const list = (await palette.list.boundingBox())!;

      return row.y >= list.y - 1 && row.y + row.height <= list.y + list.height + 1;
    })
    .toBe(true);
  expect(await palette.list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
});

test("AC12 and AC34 an outside press closes mounted popup Content and ends the request; typing reopens it; an edit that empties the input in the same task never presents it", async ({
  page,
}, info) => {
  await open(page, info);

  const popup = mounted(page);
  const request = page.getByTestId("mounted-request");

  await popup.input.focus();
  await popup.input.pressSequentially("b");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await page.getByTestId("mounted-outside").click();
  await expect(request).toHaveText("false");
  await expect.poll(() => shown(popup.list)).toBe(false);
  await expect(popup.input).toHaveValue("b");
  await popup.input.focus();
  await popup.input.pressSequentially("a");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(request).toHaveText("false");
  await expect.poll(() => shown(popup.list)).toBe(false);

  await popup.list.evaluate((node) => {
    const record = node as HTMLElement & { opens?: number };

    record.opens = 0;
    node.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState === "open") {
        record.opens!++;
      }
    });
  });
  await popup.input.fill("");
  await popup.input.evaluate((node: HTMLInputElement) => {
    node.value = "c";
    node.dispatchEvent(new InputEvent("input", { bubbles: true }));
    node.value = "";
    node.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await settle(page);
  await expect(request).toHaveText("false");
  expect(await popup.list.evaluate((node) => (node as HTMLElement & { opens: number }).opens)).toBe(
    0,
  );
});

test("AC34 the gated popup's own dismissal, an outside press or Escape, writes state.open() false and unmounts the gated Content", async ({
  page,
}, info) => {
  await open(page, info);

  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("b");
  await expect.poll(() => shown(search.list)).toBe(true);
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("search-open")).toHaveText("false");
  await expect(search.list).toHaveCount(0);
  await search.input.focus();
  await search.input.pressSequentially("l");
  await expect.poll(() => shown(search.list)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("search-open")).toHaveText("false");
  await expect(search.list).toHaveCount(0);
  await expect(search.input).toHaveValue("bl");
});

test("AC17 a press on an item or the list keeps focus in the input", async ({ page }, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await palette.input.focus();
  await palette.item("Open settings").dispatchEvent("mousedown");
  await expect(palette.input).toBeFocused();

  const box = (await palette.item("Open settings").boundingBox())!;

  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await expect(palette.input).toBeFocused();
  await page.mouse.up();
  await expect(page.getByTestId("commands-ran")).toHaveText("Open settings");
  await expect(palette.input).toBeFocused();
});

test("AC18 parts' ARIA: the input is a combobox with list autocomplete controlling a listbox of options with generated IDs; the active one is selected and marked", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await expect(palette.input).toHaveAttribute("role", "combobox");
  await expect(palette.input).toHaveAttribute("aria-autocomplete", "list");
  await expect(palette.input).toHaveAttribute("autocomplete", "off");
  await expect(palette.list).toHaveAttribute("role", "listbox");
  await expect(palette.list).toHaveAttribute("id", /^og-autocomplete-list-/);
  await expect(palette.input).toHaveAttribute(
    "aria-controls",
    (await palette.list.getAttribute("id"))!,
  );
  await expect(palette.list).toHaveAttribute("aria-label", "Run a command");

  const rows = palette.list.getByRole("option");

  await expect(rows.first()).toHaveAttribute("id", /^og-autocomplete-item-/);
  await expectActive(palette.input, rows.first());
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "false");
  await expect(rows.nth(1)).not.toHaveAttribute("data-active");
  await expect(rows.nth(1)).not.toHaveAttribute("aria-disabled");
});

test("AC19 a disabled item is marked, skipped by the arrows, not highlighted by the pointer and not chosen by a click", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));
  await commands.input.focus();
  await commands.input.pressSequentially("e");
  await expect(commands.list.getByRole("option")).toHaveCount(6);
  await expect(commands.item("Archive old reports")).toHaveAttribute("aria-disabled", "true");
  await expect(commands.item("Archive old reports")).toHaveAttribute("data-disabled", "");
  await page.keyboard.press("ArrowDown");
  await expectActive(commands.input, commands.item("Create report"));
  await commands.item("Delete everything").hover();
  await expectActive(commands.input, commands.item("Create report"));
  // Forced: Playwright waits for an aria-disabled element to be enabled.
  await commands.item("Delete everything").click({ force: true });
  await expect(page.getByTestId("commands-ran")).toHaveText("");
  await expect(commands.list).toBeVisible();
});

test("AC20 the pointer moving over an item highlights it; Enter then chooses it", async ({
  page,
}, info) => {
  await open(page, info);

  const search = parts(page, "search");

  await search.input.focus();
  await search.input.pressSequentially("b");
  await expect.poll(() => shown(search.list)).toBe(true);
  await search.item("Blueberry").hover();
  await expectActive(search.input, search.item("Blueberry"));
  await expect(search.input).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search.input).toHaveValue("Blueberry");
  await expect(page.getByTestId("search-chosen")).toHaveText("Blueberry");
});

/** Sets the Dialog popup's mounting mode on `window.autocompleteLayers`. */
async function layeredMode(page: Page, mode: "mounted" | "suppressed" | "deferred"): Promise<void> {
  await page.evaluate((next) => {
    (
      window as unknown as { autocompleteLayers: { layeredMode: { set(value: string): void } } }
    ).autocompleteLayers.layeredMode.set(next);
  }, mode);
}

test("AC14 a command palette: opening its Dialog focuses the input with the first command highlighted; typing filters, Enter runs the highlighted command, which closes the Dialog; one Escape closes it", async ({
  page,
}, info) => {
  await open(page, info);

  const trigger = page.getByTestId("palette-dialog-trigger");
  const dialog = page.getByTestId("palette-dialog");
  const input = page.getByTestId("palette-dialog-input");
  const list = page.getByTestId("palette-dialog-list");
  const item = (name: string) => list.getByRole("option", { name, exact: true });

  await trigger.click();
  await expect(dialog).toHaveJSProperty("open", true);
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(list).not.toHaveAttribute("popover");
  await expectActive(input, item("Create report"));
  await page.keyboard.type("open");
  await expect(item("Create report")).toHaveCount(0);
  await expectActive(input, item("Open settings"));
  await page.keyboard.press("ArrowDown");
  await expectActive(input, item("Open workspace"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("palette-dialog-ran")).toHaveText("Open workspace");
  await expect(dialog).toHaveJSProperty("open", false);
  await expect(trigger).toBeFocused();

  // The Autocomplete mounts with the Dialog's Content, so a reopened palette starts over: empty
  // text and the first command highlighted.
  await expect(input).toHaveCount(0);
  await trigger.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(list.getByRole("option")).toHaveCount(3);
  await expectActive(input, item("Create report"));
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveJSProperty("open", false);
  await expect(page.getByTestId("palette-dialog-ran")).toHaveText("Open workspace");

  // Closed by Escape with a query typed, it reopens from an empty query too.
  await trigger.click();
  await expect(input).toBeFocused();
  await page.keyboard.type("settings");
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveJSProperty("open", false);
  await expect(input).toHaveCount(0);
  await trigger.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(list.getByRole("option")).toHaveCount(3);
  await expectActive(input, item("Create report"));
});

test("AC15 a Popover beside the input in a palette opens, nested under the Dialog; its Escape closes it before the Dialog's", async ({
  page,
}, info) => {
  await open(page, info);

  const dialog = page.getByTestId("palette-dialog");
  const filterTrigger = page.getByTestId("palette-filter-trigger");
  const filter = page.getByTestId("palette-filter");

  await page.getByTestId("palette-dialog-trigger").click();
  await expect(page.getByTestId("palette-dialog-input")).toBeFocused();
  await filterTrigger.click();
  await expect(page.getByTestId("palette-filter-changes")).toHaveText("true");
  await expect.poll(() => shown(filter)).toBe(true);
  await expect(filter).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => shown(filter)).toBe(false);
  await expect(dialog).toHaveJSProperty("open", true);
  await expect(filterTrigger).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveJSProperty("open", false);
});

test("AC8 Escape with a standing request and no participating Content reaches the Dialog; with participating Content it closes only the popup; one Escape on a gated inline List closes the List and the Dialog; a pending request survives an outside press", async ({
  page,
}, info) => {
  await open(page, info);

  const gatedDialog = page.getByTestId("gated-dialog");
  const gatedInput = page.getByTestId("gated-dialog-input");

  await page.getByTestId("gated-dialog-trigger").click();
  await expect(gatedInput).toBeFocused();
  await page.keyboard.type("open");
  await expect(page.getByTestId("gated-dialog-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gatedDialog).toHaveJSProperty("open", false);
  await expect(page.getByTestId("gated-dialog-request")).toHaveText("false");
  await expect(page.getByTestId("gated-dialog-list")).toHaveCount(0);

  const dialog = page.getByTestId("layered-dialog");
  const input = page.getByTestId("layered-input");
  const list = page.getByTestId("layered-list");
  const request = page.getByTestId("layered-request");

  await page.getByTestId("layered-dialog-trigger").click();
  await expect(input).toBeFocused();
  await page.keyboard.type("ap");
  await expect.poll(() => shown(list)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(request).toHaveText("false");
  await expect(list).toHaveCount(0);
  await expect(dialog).toHaveJSProperty("open", true);
  await expect(input).toHaveValue("ap");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveJSProperty("open", false);

  for (const mode of ["suppressed", "deferred"] as const) {
    await layeredMode(page, mode);
    await page.getByTestId("layered-dialog-trigger").click();
    await expect(input).toBeFocused();
    await input.fill("");
    await page.keyboard.type("b");
    await expect(request).toHaveText("true");
    await expect(list).toHaveCount(0);

    if (mode === "deferred") {
      await expect(page.getByTestId("layered-placeholder")).toBeVisible();
    }

    await page.getByTestId("layered-note").click();
    await expect(request).toHaveText("true");
    await expect(dialog).toHaveJSProperty("open", true);
    await input.focus();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveJSProperty("open", false);
    await expect(request).toHaveText("false");
  }
});

test("AC11 popup Content inside a Popover's Content nests under it: Escape and a press inside the Popover close only the popup, and the next Escape closes the Popover", async ({
  page,
}, info) => {
  await open(page, info);

  const popover = page.getByTestId("nested-popover");
  const input = page.getByTestId("nested-input");
  const list = page.getByTestId("nested-list");

  await page.getByTestId("nested-trigger").click();
  await expect.poll(() => shown(popover)).toBe(true);
  await input.focus();
  await page.keyboard.type("ap");
  await expect.poll(() => shown(list)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nested-request")).toHaveText("false");
  await expect(list).toHaveCount(0);
  await expect(page.getByTestId("nested-open")).toHaveText("true");
  await page.keyboard.type("r");
  await expect.poll(() => shown(list)).toBe(true);
  await page.getByTestId("nested-inside").click();
  await expect(list).toHaveCount(0);
  await expect(page.getByTestId("nested-open")).toHaveText("true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nested-open")).toHaveText("false");
});

test("AC32 an Autocomplete inside a context-menu area presents its popup while typing and chooses; the area's menu still opens by a secondary press", async ({
  page,
}, info) => {
  await open(page, info);

  const area = page.getByTestId("area");
  const menu = page.getByTestId("area-menu");
  const input = page.getByTestId("area-input");
  const list = page.getByTestId("area-list");

  await input.focus();
  await page.keyboard.type("quarter");
  await expect(page.getByTestId("area-text")).toHaveText("quarter");
  await expect.poll(() => shown(list)).toBe(true);
  expect(await shown(menu)).toBe(false);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, list.getByRole("option", { name: "Quarterly report" }));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("area-text")).toHaveText("Quarterly report");
  await expect(list).toHaveCount(0);
  await area.click({ button: "right", position: { x: 2, y: 2 } });
  await expect.poll(() => shown(menu)).toBe(true);
});

test("AC9 a list takes the input's name: a Field's Label or the input's aria-labelledby, over the list's own aria-labelledby, else the input's aria-label; the list's own aria-label or aria-labelledby wins over an aria-label", async ({
  page,
}, info) => {
  await open(page, info);

  const label = page.getByTestId("city-label");
  const input = page.getByTestId("city-input");
  const list = page.getByTestId("city-list");

  await expect(label).toHaveAttribute("for", (await input.getAttribute("id"))!);
  await expect(input).toHaveAttribute("aria-describedby", /og-field-description-/);
  await expect(input).toHaveAttribute("aria-required", "true");
  await expect(page.getByRole("combobox", { name: "City", exact: true })).toHaveCount(1);
  await input.focus();
  await input.pressSequentially("l");
  await expect(list).toBeVisible();
  await expect(list).toHaveAttribute("aria-labelledby", (await label.getAttribute("id"))!);
  await expect(list).not.toHaveAttribute("aria-label");
  await expect(page.getByRole("listbox", { name: "City", exact: true })).toHaveCount(1);

  const commands = parts(page, "commands");

  await commands.input.focus();
  await commands.input.pressSequentially("o");
  await expect(commands.list).toHaveAttribute("aria-label", "Search commands");
  await expect(commands.list).not.toHaveAttribute("aria-labelledby");

  const area = page.getByTestId("area-input");

  await area.focus();
  await area.pressSequentially("q");
  await expect(page.getByTestId("area-list")).toHaveAttribute("aria-label", "Documents");

  // Both named by aria-labelledby: the input's IDs name the list, as for Combobox Content.
  await expect(page.getByTestId("naming-labelled-list")).toHaveAttribute(
    "aria-labelledby",
    "naming-destination",
  );
  // The list's own aria-labelledby wins over the input's aria-label.
  await expect(page.getByTestId("naming-labelled-by-list")).toHaveAttribute(
    "aria-labelledby",
    "naming-suggested",
  );
  await expect(page.getByTestId("naming-labelled-by-list")).not.toHaveAttribute("aria-label");
});

test("AC26 Signal Forms: [formField] binds the text both ways, marks dirty on typing and touched on leaving, reset('') clears the text and reset() keeps it, focusBoundControl focuses the input, readonly writes nothing and disabled ends the request; a hostDirectives wrapper binds the same way", async ({
  page,
}, info) => {
  await open(page, info);

  const input = page.getByTestId("city-input");
  const list = page.getByTestId("city-list");
  const state = page.getByTestId("city-state");
  const option = (name: string) => list.getByRole("option", { name, exact: true });

  await input.focus();
  await input.pressSequentially("lo");
  await expect(state).toHaveText("lo|false|true");
  await expect(option("London")).toBeVisible();
  await option("London").click();
  await expect(state).toHaveText("London|false|true");
  await expect(input).toHaveValue("London");
  await page.getByTestId("city-after").click();
  await expect(state).toHaveText("London|true|true");

  await page.getByTestId("city-write").click();
  await expect(input).toHaveValue("Paris");
  await page.getByTestId("city-reset-empty").click();
  await expect(input).toHaveValue("");
  await expect(state).toHaveText("|false|false");
  await expect(page.getByTestId("city-error")).toHaveCount(0);
  await input.focus();
  await input.pressSequentially("x");
  await page.getByTestId("city-reset").click();
  await expect(input).toHaveValue("x");
  await expect(state).toHaveText("x|false|false");
  await page.getByTestId("city-focus").click();
  await expect(input).toBeFocused();

  // Readonly: natively readonly; typing and a highlighted Enter write nothing, and the Enter is
  // prevented. The toggles are script clicks: a real press blurs the input, which touches the
  // field and mounts its error, moving the button under the pointer in some engines.
  await input.fill("");
  await page.getByTestId("city-readonly").dispatchEvent("click");
  await expect(input).toHaveJSProperty("readOnly", true);
  await input.focus();
  await page.keyboard.type("z");
  await expect(input).toHaveValue("");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("Athens"));
  expect(await dispatchKey(input, { key: "Enter" })).toBe(true);
  await settle(page);
  await expect(input).toHaveValue("");
  await expect(state).toHaveText(/^\|/);
  await expect(page.getByTestId("city-submits")).toHaveText("0");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("city-request")).toHaveText("false");
  // With nothing highlighted, a readonly Enter submits as ever.
  expect(await dispatchKey(input, { key: "Enter" })).toBe(false);
  await expect(page.getByTestId("city-submits")).toHaveText("1");
  await expect(input).toHaveValue("");
  await page.getByTestId("city-readonly").dispatchEvent("click");
  await expect(input).toHaveJSProperty("readOnly", false);

  // Disabled: natively disabled, and the request ends.
  // A script click doesn't move focus, so only disabling can end the request.
  await input.focus();
  await input.pressSequentially("b");
  await expect(list).toBeVisible();
  await expect(page.getByTestId("city-request")).toHaveText("true");
  await page.getByTestId("city-disabled").dispatchEvent("click");
  await expect(input).toBeDisabled();
  await expect(page.getByTestId("city-request")).toHaveText("false");
  await expect(list).toHaveCount(0);
  await page.getByTestId("city-disabled").dispatchEvent("click");
  await expect(input).toBeEnabled();
  await expect(list).toHaveCount(0);

  const wrapped = page.getByTestId("wrapped-input");

  await expect(page.getByRole("combobox", { name: "Wrapped city" })).toHaveCount(1);
  await wrapped.focus();
  await wrapped.pressSequentially("pa");
  await page.getByTestId("wrapped-list").getByRole("option", { name: "Paris" }).click();
  await expect(page.getByTestId("wrapped-state")).toHaveText("Paris|false");
  await page.getByTestId("wrapped-focus").click();
  await expect(page.getByTestId("wrapped-state")).toHaveText("Paris|true");
  await page.getByTestId("wrapped-focus").click();
  await expect(wrapped).toBeFocused();
});

type OrderMode =
  | "none"
  | "destroy-root"
  | "destroy-input"
  | "destroy-item"
  | "newer"
  | "advance"
  | "layer-close";

/** Sets the order root's listener mode on `window.autocompleteLifetimes`. */
async function orderMode(page: Page, mode: OrderMode): Promise<void> {
  await page.evaluate((next) => {
    (
      window as unknown as { autocompleteLifetimes: { mode: { set(value: string): void } } }
    ).autocompleteLifetimes.mode.set(next);
  }, mode);
}

/** Opens the order root's list for `text` and highlights its first row by a key. */
async function highlightOrder(page: Page, text: string): Promise<Locator> {
  const input = page.getByTestId("order-input");

  await input.focus();
  await input.pressSequentially(text);
  await expect(page.getByTestId("order-list")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expectActive(input, page.getByTestId("order-Apple"));

  return input;
}

function consoleMessage(record: ErrorRecord, message: string): boolean {
  if (record.source !== "console") {
    return false;
  }

  for (const argument of record.arguments ?? []) {
    if (
      typeof argument === "object" &&
      argument !== null &&
      "message" in argument &&
      argument.message === message
    ) {
      return true;
    }
  }

  return false;
}

test("AC6 a valueChange listener that destroys the root during a choice ends it: no chosen, no error", async ({
  page,
}, info) => {
  await open(page, info);
  await highlightOrder(page, "ap");
  await orderMode(page, "destroy-root");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("order-input")).toHaveCount(0);
  await expect(page.getByTestId("order-query")).toHaveText("Apple");
  await settle(page);
  await expect(page.getByTestId("order-chosen")).toHaveText("");
});

test("AC6 a valueChange listener that destroys the input during an edit ends it: the root lives and requests no list, also from an unfocused input", async ({
  page,
}, info) => {
  await open(page, info);
  // Samples the root's State and the gated list once per DOM mutation batch, so a request that
  // turns true and false within one batch can escape it; the settled assertions below are the proof.
  await page.evaluate(() => {
    const seen: string[] = [];
    const request = document.querySelector('[data-testid="order-request"]')!;

    (window as unknown as { orderSeen: string[] }).orderSeen = seen;
    new MutationObserver(() => {
      seen.push(`request ${request.textContent}`);

      if (document.querySelector('[data-testid="order-list"]')) {
        seen.push("list");
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await orderMode(page, "destroy-input");
  // From an unfocused input, as an integration's script edit: removing a focused one blurs it in
  // some engines, and that blur alone would end the edit.
  await page.getByTestId("order-input").evaluate((input: HTMLInputElement) => {
    input.value = "a";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  });
  await expect(page.getByTestId("order-input")).toHaveCount(0);
  await expect(page.getByTestId("order-query")).toHaveText("a");
  await settle(page);
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await expect(page.getByTestId("order-list")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { orderSeen: string[] }).orderSeen),
  ).not.toContainEqual(expect.stringMatching(/^(request true|list)$/));
});

test("AC6 a valueChange listener that destroys the chosen item ends the request without its chosen", async ({
  page,
}, info) => {
  await open(page, info);
  await highlightOrder(page, "ap");
  await orderMode(page, "destroy-item");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("order-query")).toHaveText("Apple");
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await expect(page.getByTestId("order-list")).toHaveCount(0);
  await settle(page);
  await expect(page.getByTestId("order-chosen")).toHaveText("");
});

test("AC6 a newer choice made inside an older choice's valueChange wins: only it writes last and emits chosen", async ({
  page,
}, info) => {
  await open(page, info);
  await highlightOrder(page, "a");
  await orderMode(page, "newer");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("order-query")).toHaveText("Banana");
  await expect(page.getByTestId("order-input")).toHaveValue("Banana");
  await expect(page.getByTestId("order-chosen")).toHaveText("Banana");
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await settle(page);
  await expect(page.getByTestId("order-chosen")).toHaveText("Banana");
});

test("AC6 focus moving away inside valueChange: a choice still emits chosen; an edit doesn't request a list", async ({
  page,
}, info) => {
  await open(page, info);

  const input = await highlightOrder(page, "a");

  await orderMode(page, "advance");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("order-chosen")).toHaveText("Apple");
  await expect(page.getByTestId("order-after")).toBeFocused();
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await expect(page.getByTestId("order-touches")).toHaveText("1");

  await input.focus();
  await page.keyboard.type("c");
  await expect(page.getByTestId("order-after")).toBeFocused();
  await expect(page.getByTestId("order-query")).toHaveText("Applec");
  await settle(page);
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await expect(page.getByTestId("order-list")).toHaveCount(0);
});

test("AC16 a second mounted list fails, and an item outside its nearest root's list fails: loose in the root, without a root, inside another root's list or on its list's own element; nested roots each own their items", async ({
  page,
  runtimeErrors,
  drainIssues,
}, info) => {
  await open(page, info);

  const outer = page.getByTestId("valid-outer-input");
  const inner = page.getByTestId("valid-inner-input");

  await outer.focus();
  await page.keyboard.press("ArrowDown");
  await expectActive(outer, page.getByTestId("valid-outer-item"));
  await page.keyboard.press("ArrowDown");
  await expectActive(outer, page.getByTestId("valid-outer-item"));
  // A press on a text field inside a list takes focus: the outer list keeps focus only off fields.
  await inner.click();
  await expect(inner).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expectActive(inner, page.getByTestId("valid-inner-item"));
  await page.getByTestId("valid-inner-item").click();
  await page.getByTestId("valid-outer-item").click();
  // A button, also an `<input type="button">`, works without focus, so a press on it keeps focus.
  await page.getByTestId("valid-outer-button").click();
  await expect(inner).toBeFocused();

  await drainIssues();
  expect(runtimeErrors.records).toEqual([]);
  info.annotations.push({ type: "expected-error", description: "misplaced Autocomplete parts" });

  const list = "Autocomplete supports only one mounted list.";
  const item =
    "ogAutocompleteItem must be inside ogAutocompleteContent or ogAutocompleteList of its nearest ogAutocomplete.";
  const cases: [string, string][] = [
    ["mount-second-list", list],
    ["mount-loose-item", item],
    ["mount-rootless-item", item],
    ["mount-foreign-item", item],
    ["mount-same-host", item],
  ];

  for (const [control, message] of cases) {
    const before = runtimeErrors.records.length;

    await page.getByTestId(control).click();
    await expect
      .poll(
        async () => {
          await drainIssues();

          return runtimeErrors.records
            .slice(before)
            .some((record) => consoleMessage(record, message));
        },
        { message: control },
      )
      .toBe(true);
  }

  for (const record of runtimeErrors.records) {
    expect(consoleMessage(record, list) || consoleMessage(record, item), record.text).toBe(true);
  }
});

function incremental(info: TestInfo): boolean {
  return info.project.metadata.hydration === "incremental";
}

/** Waits for the application shell after a held bootstrap. */
async function shell(page: Page, info: TestInfo): Promise<void> {
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("setup-readiness")).toHaveAttribute(
    "data-runtime",
    String(info.project.metadata.runtime),
  );
}

/**
 * Runs `act` before the fixture hydrates, then attaches it. Under eager hydration `act` runs
 * while the application bundle is held. Under incremental hydration the shell boots first and
 * the fixture's chunk, whose source contains `marker`, is held while `act` interacts with the
 * dehydrated block, so the interaction that starts its hydration is replayed too.
 */
async function beforeHydration(
  page: Page,
  info: TestInfo,
  name: string,
  marker: string,
  act: () => Promise<void>,
): Promise<void> {
  if (!incremental(info)) {
    await fixture(page, name, info, act);

    return;
  }

  const releaseMain = await bootstrapHeld(page, `/${name}`, info);
  let releaseChunk!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  let held = false;

  try {
    await page.route(
      (url) => /\.m?js$/.test(url.pathname),
      async (route) => {
        const response = await route.fetch();
        const source = await response.text();

        if (source.includes(marker)) {
          held = true;
          await gate;
        }

        await route.fulfill({ response });
      },
    );
    releaseMain();
    await shell(page, info);
    await act();
    await expect.poll(() => held).toBe(true);
  } finally {
    releaseMain();
    releaseChunk();
  }

  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await assertReferences(page, info);
}

const serverMarker = "Attach autocomplete server fixture";

/** As `fixture`, but keeps the node-retention observer running after the attach. */
async function observedFixture(page: Page, name: string, info: TestInfo): Promise<void> {
  const release = await bootstrapHeld(page, `/${name}`, info);

  release();
  await shell(page, info);
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
}

/** The opening tag of the element with `testid` in raw server HTML, or undefined. */
function serverTag(html: string, testid: string): string | undefined {
  return (html.match(/<[a-z]+\b[^>]*>/g) ?? []).find((tag) =>
    tag.includes(`data-testid="${testid}"`),
  );
}

function attribute(tag: string, name: string): string | null {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

/** The URLs of the `/search` documents the page requests, in order. */
function searchRequests(page: Page): readonly string[] {
  const urls: string[] = [];

  page.on("request", (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === "/search") {
      urls.push(request.url());
    }
  });

  return urls;
}

for (const by of ["Enter", "the button"] as const) {
  test(`AC4 before hydration the search recipe submits a real GET by ${by}, and its required input blocks an empty one`, async ({
    page,
  }, info) => {
    const searches = searchRequests(page);
    const release = await bootstrapHeld(page, "/autocomplete-server", info);
    const input = page.getByTestId("server-search-input");
    const submit = async () => {
      if (by === "Enter") {
        await page.keyboard.press("Enter");
      } else {
        await page.getByTestId("server-search-submit").click();
      }
    };

    try {
      // Empty, the native constraint keeps the form from submitting.
      await input.focus();
      await submit();
      expect(await input.evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(
        true,
      );
      await input.focus();
      await page.keyboard.type("ap");
      await submit();
      await page.waitForURL(/\/search\?q=ap$/, { waitUntil: "commit" });
    } finally {
      release();
    }

    await expect(page.getByTestId("search-result")).toHaveText("ap");
    // Only the valid submission was requested.
    expect(searches.map((url) => new URL(url).search)).toEqual(["?q=ap"]);
  });
}

test("AC4 after hydration the search recipe's Enter on a highlighted item stays on the page; Enter with nothing highlighted and the button submit a real GET; its required input blocks an empty one", async ({
  page,
}, info) => {
  const searches = searchRequests(page);

  await fixture(page, "autocomplete-server", info);

  const input = page.getByTestId("server-search-input");
  const list = page.getByTestId("server-search-list");

  // Empty, Enter emits submitted and keeps its default, which the native constraint stops.
  await input.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("server-search-submission-count")).toHaveText("1");
  await expect(page.getByTestId("server-search-submissions")).toHaveText("");
  expect(await input.evaluate((node: HTMLInputElement) => node.validity.valueMissing)).toBe(true);
  await expect(page).toHaveURL(/\/autocomplete-server$/);
  await page.keyboard.type("ap");
  await expect.poll(() => shown(list)).toBe(true);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, list.getByRole("option", { name: "Apple" }));
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Apple");
  await expect(page.getByTestId("server-search-chosen")).toHaveText("Apple");
  await expect(page).toHaveURL(/\/autocomplete-server$/);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/search\?q=Apple$/, { waitUntil: "commit" });
  await expect(page.getByTestId("search-result")).toHaveText("Apple");

  await fixture(page, "autocomplete-server", info);
  await input.focus();
  await page.keyboard.type("ban");
  // The popup covers the button in some engines; a user closes it first.
  await page.keyboard.press("Escape");
  await page.getByTestId("server-search-submit").click();
  await page.waitForURL(/\/search\?q=ban$/, { waitUntil: "commit" });
  await expect(page.getByTestId("search-result")).toHaveText("ban");
  // The empty Enter requested nothing.
  expect(searches.map((url) => new URL(url).search)).toEqual(["?q=Apple", "?q=ban"]);
});

test("AC13 AC28 server HTML: inputs are comboboxes with server IDs, an always-mounted inline List is expanded and controlled with its rows and nothing active, a gated List is absent with aria-expanded false; hydration keeps every ID and highlights the first row under autoHighlight", async ({
  page,
}, info) => {
  const response = await page.request.get("/autocomplete-server");

  expect(response.status()).toBe(200);

  const html = await response.text();
  const search = serverTag(html, "server-search-input")!;
  const palette = serverTag(html, "server-palette-input")!;
  const paletteList = serverTag(html, "server-palette-list")!;
  const gated = serverTag(html, "server-gated-input")!;
  const first = serverTag(html, "server-palette-create")!;

  for (const tag of [search, palette, gated]) {
    expect(attribute(tag, "role")).toBe("combobox");
    expect(attribute(tag, "aria-autocomplete")).toBe("list");
    expect(attribute(tag, "autocomplete")).toBe("off");
    expect(attribute(tag, "id")).toMatch(/^og-autocomplete-input-s\d+$/);
    expect(attribute(tag, "aria-activedescendant")).toBeNull();
  }

  expect(attribute(search, "aria-expanded")).toBe("false");
  expect(attribute(search, "aria-controls")).toBeNull();
  expect(serverTag(html, "server-search-list")).toBeUndefined();
  expect(attribute(gated, "aria-expanded")).toBe("false");
  expect(serverTag(html, "server-gated-list")).toBeUndefined();
  expect(attribute(palette, "aria-expanded")).toBe("true");
  expect(attribute(paletteList, "role")).toBe("listbox");
  expect(attribute(paletteList, "id")).toMatch(/^og-autocomplete-list-s\d+$/);
  expect(attribute(palette, "aria-controls")).toBe(attribute(paletteList, "id"));
  expect(attribute(paletteList, "aria-label")).toBe("Commands");
  expect(attribute(first, "role")).toBe("option");
  expect(attribute(first, "id")).toMatch(/^og-autocomplete-item-s\d+$/);
  expect(attribute(first, "aria-selected")).toBe("false");

  // From the first parsed node on, record any gated list inserted, even one removed again.
  await page.addInitScript(() => {
    const selector = '[data-testid="server-gated-list"], [data-testid="server-search-list"]';
    const inserted: string[] = [];

    (window as unknown as { gatedInserted: string[] }).gatedInserted = inserted;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element) {
            for (const list of [node, ...node.querySelectorAll(selector)]) {
              if (list.matches(selector)) {
                inserted.push(list.getAttribute("data-testid")!);
              }
            }
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await fixture(page, "autocomplete-server", info);

  const ids = async (testid: string) => page.getByTestId(testid).getAttribute("id");

  expect(await ids("server-search-input")).toBe(attribute(search, "id"));
  expect(await ids("server-palette-input")).toBe(attribute(palette, "id"));
  expect(await ids("server-palette-list")).toBe(attribute(paletteList, "id"));
  expect(await ids("server-palette-create")).toBe(attribute(first, "id"));
  await expect(page.getByTestId("server-palette-input")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("server-gated-input")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("server-gated-list")).toHaveCount(0);
  await expectActive(
    page.getByTestId("server-palette-input"),
    page.getByTestId("server-palette-create"),
  );
  await settle(page);
  // No gated list mounted at any point through hydration and the first client renders.
  expect(
    await page.evaluate(() => (window as unknown as { gatedInserted: string[] }).gatedInserted),
  ).toEqual([]);
});

test("AC28 replaced Options through hostDirectives, by factories and by existing providers: the server and the client render their IDs and text; the composed Popover presents on their side; typing writes their value and fabricates no valueChange", async ({
  page,
}, info) => {
  const response = await page.request.get("/autocomplete");
  const html = await response.text();

  for (const label of ["factory", "existing"]) {
    const tag = serverTag(html, `${label}-input`)!;

    expect(attribute(tag, "id")).toBe(`${label}-input`);
    expect(attribute(tag, "value")).toBe("Ap");
    expect(tag).not.toContain("disabled");
  }

  await open(page, info);

  for (const label of ["factory", "existing"]) {
    const input = page.getByTestId(`${label}-input`);
    const list = page.getByTestId(`${label}-list`);

    await expect(input).toHaveValue("Ap");
    await expect(input).toBeEnabled();
    await input.evaluate((node) => node.scrollIntoView({ block: "end" }));
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => shown(list)).toBe(true);
    await expect(list).toHaveAttribute("id", `${label}-content`);
    await expect(input).toHaveAttribute("aria-controls", `${label}-content`);
    await expect(list).toHaveAttribute("data-side", "block-start");

    if (label === "factory") {
      await expect(input).toHaveAttribute("aria-activedescendant", "factory-item-apple");
      await expect(page.getByTestId("factory-apple")).toHaveAttribute("id", "factory-item-apple");
    }

    await page.keyboard.press("End");
    await page.keyboard.type("r");
    await expect(page.getByTestId(`${label}-state`)).toHaveText("Apr|true|0");
    await page.keyboard.press("Escape");
  }
});

test("AC29 AC30 hydration adopts a draft typed before it without requesting a list; replayed Enter, click and composition start are ignored; an adoption whose valueChange destroys the input's view leaves the root working; live keys and clicks then act once", async ({
  page,
}, info) => {
  const search = page.getByTestId("server-search-input");
  const palette = page.getByTestId("server-palette-input");
  const adopt = page.getByRole("combobox", { name: "Adopted" });

  await beforeHydration(page, info, "autocomplete-server", serverMarker, async () => {
    await search.evaluate((node) => {
      node.closest("form")!.addEventListener("submit", (event) => event.preventDefault(), {
        once: true,
      });
    });
    await search.focus();
    await page.keyboard.type("ap");
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("ap");
    await palette.focus();
    await page.keyboard.press("Enter");
    await palette.evaluate((node) =>
      node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })),
    );
    await page.getByTestId("server-palette-settings").click();
    await adopt.focus();
    await page.keyboard.type("draft");
  });

  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  await expect(search).toHaveValue("ap");
  await expect(page.getByTestId("server-search-text")).toHaveText("ap");
  await expect(page.getByTestId("server-search-request")).toHaveText("false");
  await expect(page.getByTestId("server-search-list")).toHaveCount(0);
  await expect(page.getByTestId("server-search-submission-count")).toHaveText("0");
  await expect(page.getByTestId("server-palette-ran")).toHaveText("");
  await expect(adopt).toHaveCount(0);
  await expect(page.getByTestId("adopt-text")).toHaveText("draft");
  await expect(page.getByTestId("adopt-changes")).toHaveText("draft");
  await settle(page);
  await expect(page.getByTestId("server-palette-ran")).toHaveText("");

  // The replayed composition start didn't hold the palette: its keys move the highlight.
  await expectActive(palette, page.getByTestId("server-palette-create"));
  await palette.focus();
  await page.keyboard.press("ArrowDown");
  await expectActive(palette, page.getByTestId("server-palette-settings"));
  // A live end of the composition whose replayed start was ignored leaves typing as usual.
  await palette.evaluate((node) =>
    node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" })),
  );
  await page.keyboard.type("work");
  await expect(page.getByTestId("server-palette-text")).toHaveText("work");
  await expect(palette).toHaveValue("work");
  await expectActive(palette, page.getByTestId("server-palette-workspace"));
  await page.getByTestId("server-palette-workspace").click();
  await expect(page.getByTestId("server-palette-ran")).toHaveText("Open workspace");

  await page.getByTestId("adopt-remount").click();
  await expect(adopt).toHaveValue("draft");
  await page.getByTestId("adopt-focus").click();
  await expect(adopt).toBeFocused();
  await page.keyboard.type("s");
  await expect(page.getByTestId("adopt-text")).toHaveText("drafts");

  await search.focus();
  await page.keyboard.press("ArrowDown");
  await expectActive(search, page.getByTestId("server-search-list").getByRole("option").first());
});

test("AC29 a press on a row that spans hydration: the live click once the root hydrated chooses the row once", async ({
  page,
}, info) => {
  const palette = page.getByTestId("server-palette-input");
  const row = page.getByTestId("server-palette-settings");
  const releaseMain = await bootstrapHeld(page, "/autocomplete-server", info);
  let releaseChunk = () => {};

  try {
    if (incremental(info)) {
      // A key starts the block's hydration, whose chunk is held until the press is down.
      const gate = new Promise<void>((resolve) => {
        releaseChunk = resolve;
      });
      let held = false;

      await page.route(
        (url) => /\.m?js$/.test(url.pathname),
        async (route) => {
          const response = await route.fetch();

          if ((await response.text()).includes(serverMarker)) {
            held = true;
            await gate;
          }

          await route.fulfill({ response });
        },
      );
      releaseMain();
      await shell(page, info);
      await palette.focus();
      await page.keyboard.press("Shift");
      await expect.poll(() => held).toBe(true);
    }

    await row.hover();
    await page.mouse.down();
  } finally {
    releaseMain();
    releaseChunk();
  }

  await expect(page.getByTestId("server-hydrated")).toHaveText("true");
  await expect(page.getByTestId("server-palette-ran")).toHaveText("");
  await page.mouse.up();
  await expect(page.getByTestId("server-palette-ran")).toHaveText("Open settings");
  await settle(page);
  await expect(page.getByTestId("server-palette-ran")).toHaveText("Open settings");
});

test("AC21 items rendered by a static row, @if, @defer and @for register in DOM order", async ({
  page,
}, info) => {
  await open(page, info);

  const input = page.getByTestId("mixed-input");
  const list = page.getByTestId("mixed-list");
  const item = (name: string) => list.getByRole("option", { name, exact: true });

  await expect(list.getByRole("option")).toHaveText([
    "Static first",
    "Deferred",
    "Repeated one",
    "Repeated two",
  ]);
  await expectActive(input, item("Static first"));
  await input.focus();

  for (const name of ["Deferred", "Repeated one", "Repeated two"]) {
    await page.keyboard.press("ArrowDown");
    await expectActive(input, item(name));
  }

  await page.evaluate(() =>
    (
      window as unknown as {
        autocompleteLifetimes: { mixedConditional: { set(value: boolean): void } };
      }
    ).autocompleteLifetimes.mixedConditional.set(true),
  );
  await expect(list.getByRole("option")).toHaveCount(5);
  await page.keyboard.press("PageUp");
  await expectActive(input, item("Static first"));
  await page.keyboard.press("ArrowDown");
  await expectActive(input, item("Conditional"));
});

test("AC27 an edit the consumer rejects by writing back its text is undone in the input", async ({
  page,
}, info) => {
  await open(page, info);

  const input = page.getByTestId("letters-input");

  await expect(input).toHaveValue("ab");
  await input.focus();
  await input.press("End");
  await page.keyboard.type("1");
  // The write back emits too.
  await expect(page.getByTestId("letters-changes")).toHaveText("ab1, ab");
  await expect(input).toHaveValue("ab");
  await expect(page.getByTestId("letters-text")).toHaveText("ab");
  await page.keyboard.type("c");
  await expect(input).toHaveValue("abc");
});

for (const order of ["input then compositionend", "compositionend then input"] as const) {
  test(`AC27 a composition holds the input's text against an outside write; its last input, ${order}, writes the composed text; keys are the composition's meanwhile`, async ({
    page,
  }, info) => {
    await open(page, info);

    const input = page.getByTestId("letters-input");
    const write = (text: string) =>
      page.evaluate((next) => {
        (
          window as unknown as {
            autocompleteLifetimes: { lettersRoot(): { value: { set(value: string): void } } };
          }
        ).autocompleteLifetimes
          .lettersRoot()
          .value.set(next);
      }, text);

    await input.focus();
    await input.evaluate((node: HTMLInputElement) => {
      node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      node.value = "abか";
      node.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    });
    await expect(page.getByTestId("letters-text")).toHaveText("abか");
    await write("X");
    await expect(page.getByTestId("letters-text")).toHaveText("X");
    await settle(page);
    await expect(input).toHaveValue("abか");
    expect(await dispatchKey(input, { key: "ArrowDown" })).toBe(false);
    await input.evaluate((node: HTMLInputElement, endFirst) => {
      const end = () =>
        node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "漢" }));

      if (endFirst) {
        end();
      }

      node.value = "ab漢";
      node.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: !endFirst }));

      if (!endFirst) {
        end();
      }
    }, order === "compositionend then input");
    await settle(page);
    await expect(input).toHaveValue("ab漢");
    await expect(page.getByTestId("letters-text")).toHaveText("ab漢");
  });
}

test("AC27 the Enter that confirms a candidate after compositionend, with keyCode 229 as WebKit sends it, runs nothing; the next Enter runs the highlighted command", async ({
  page,
}, info) => {
  await open(page, info);

  const palette = parts(page, "palette");

  await palette.input.focus();
  await palette.input.pressSequentially("open");
  await expectActive(palette.input, palette.item("Open settings"));

  const prevented = await palette.input.evaluate((node: HTMLInputElement) => {
    node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));

    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });

    Object.defineProperty(enter, "keyCode", { value: 229 });
    node.dispatchEvent(enter);

    return enter.defaultPrevented;
  });

  expect(prevented).toBe(false);
  await settle(page);
  await expect(page.getByTestId("commands-ran")).toHaveText("");
  await expectActive(palette.input, palette.item("Open settings"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("commands-ran")).toHaveText("Open settings");
});

test("AC33 an edit before the gated list mounts drops the opening target; mounted popup Content lands it at once, also when it reopens", async ({
  page,
}, info) => {
  await open(page, info);

  const commands = parts(page, "commands");

  await onFixture(page, (fixture) => fixture.commandsAutoHighlight.set(false));
  await commands.input.evaluate((node: HTMLInputElement) => {
    node.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    node.value = "o";
    node.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await expect(commands.list).toBeVisible();
  await settle(page);
  await expect(commands.input).not.toHaveAttribute("aria-activedescendant");

  const popup = mounted(page);

  await popup.input.focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await expectActive(popup.input, popup.item("Show all fruit"));
  await page.keyboard.press("Escape");
  await expect.poll(() => shown(popup.list)).toBe(false);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await expectActive(popup.input, popup.item("Apple"));
  // The first key after the list participates moves from the opening edge.
  await page.keyboard.press("ArrowDown");
  await expectActive(popup.input, popup.item("Apricot"));
});

for (const first of ["input", "list"] as const) {
  test(`AC31 split hydrate boundaries, the ${first} first: the popup presents once both sides registered; an inline List's opening target from a key before the List hydrates lands on its last row`, async ({
    page,
  }, info) => {
    await observedFixture(page, "autocomplete-split", info);

    const hydrate = (side: string) =>
      page.evaluate((next) => {
        (
          window as unknown as { autocompleteSplit: { hydrate(side: string): void } }
        ).autocompleteSplit.hydrate(next);
      }, side);
    const rendered = (selector: string) =>
      expect(page.locator(`${selector}[data-client-rendered="true"]`)).toHaveCount(1);
    const popupInput = page.getByTestId("split-popup-input");
    const popupList = page.getByTestId("split-popup-list");
    const inlineInput = page.getByTestId("split-inline-input");
    const inlineList = page.getByTestId("split-inline-list");

    if (!incremental(info)) {
      await popupInput.focus();
      await page.keyboard.type("ap");
      await expect.poll(() => shown(popupList)).toBe(true);
      // Both sides are mounted, so the inline List participates: ArrowUp moves from the first row.
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Apple" }));
      await inlineInput.focus();
      await page.keyboard.press("ArrowDown");
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Apricot" }));
      await assertReferences(page, info);

      return;
    }

    if (first === "input") {
      await hydrate("popup-input");
      await rendered("acceptance-autocomplete-split-input");
      await popupInput.focus();
      await page.keyboard.type("ap");
      await expect(page.getByTestId("split-popup-request")).toHaveText("true");
      await expect(popupInput).toHaveAttribute("aria-expanded", "false");
      await hydrate("popup-list");
      await rendered("acceptance-autocomplete-split-content");
      await expect.poll(() => shown(popupList)).toBe(true);
      await expect(popupInput).toHaveAttribute("aria-expanded", "true");

      await hydrate("inline-input");
      await expect(
        page.locator('acceptance-autocomplete-split-input[data-client-rendered="true"]'),
      ).toHaveCount(2);
      await inlineInput.focus();
      await page.keyboard.press("ArrowUp");
      await expect(page.getByTestId("split-inline-request")).toHaveText("true");
      await hydrate("inline-list");
      await rendered("acceptance-autocomplete-split-list");
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Banana" }));
    } else {
      await hydrate("popup-list");
      await rendered("acceptance-autocomplete-split-content");
      expect(await shown(popupList)).toBe(false);
      await hydrate("popup-input");
      await expect(popupInput).toHaveAttribute("aria-expanded", "false");
      await popupInput.focus();
      await page.keyboard.type("b");
      await expect.poll(() => shown(popupList)).toBe(true);
      await expect(popupInput).toHaveAttribute(
        "aria-controls",
        (await popupList.getAttribute("id"))!,
      );

      await hydrate("inline-list");
      await rendered("acceptance-autocomplete-split-list");
      await hydrate("inline-input");
      await expect(
        page.locator('acceptance-autocomplete-split-input[data-client-rendered="true"]'),
      ).toHaveCount(2);
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Apple" }));
      await inlineInput.focus();
      await page.keyboard.press("ArrowUp");
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Apple" }));
      await page.keyboard.press("ArrowDown");
      await expectActive(inlineInput, inlineList.getByRole("option", { name: "Apricot" }));
    }

    // The observer ran from before bootstrap until both sides hydrated: every server row is kept.
    await assertReferences(page, info);
  });
}

test("AC6 a valueChange listener whose popup layer closes inside an edit's write wins: the edit doesn't request the list again", async ({
  page,
}, info) => {
  await open(page, info);

  const input = page.getByTestId("order-input");

  await input.focus();
  await input.pressSequentially("a");
  await expect.poll(() => shown(page.getByTestId("order-list"))).toBe(true);
  await orderMode(page, "layer-close");
  await page.keyboard.type("p");
  await expect(page.getByTestId("order-query")).toHaveText("ap");
  await expect(page.getByTestId("order-request")).toHaveText("false");
  await expect(page.getByTestId("order-list")).toHaveCount(0);
  await settle(page);
  await expect(page.getByTestId("order-request")).toHaveText("false");
});

test("AC8 AC12 a cancelled native opening leaves mounted Content registered and not participating while the request stands: Escape ends the request, and the next request presents it", async ({
  page,
}, info) => {
  await open(page, info);

  const popup = mounted(page);
  const request = page.getByTestId("mounted-request");

  await popup.list.evaluate((node) => {
    node.addEventListener(
      "beforetoggle",
      (event) => {
        if ((event as ToggleEvent).newState === "open") {
          event.preventDefault();
        }
      },
      { once: true },
    );
  });
  await popup.input.focus();
  await popup.input.pressSequentially("a");
  await expect(request).toHaveText("true");
  await settle(page);
  expect(await shown(popup.list)).toBe(false);
  await expect(popup.input).toHaveAttribute("aria-expanded", "false");
  await expect(popup.input).toHaveAttribute(
    "aria-controls",
    (await popup.list.getAttribute("id"))!,
  );
  await page.keyboard.press("Escape");
  await expect(request).toHaveText("false");
  await page.keyboard.type("p");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await expect(popup.input).toHaveAttribute("aria-expanded", "true");
});

test("AC12 mounted popup Content with a finite exit stays retained and inert while it leaves, and a request during the exit reuses it; with reduced motion it hides at once", async ({
  page,
}, info) => {
  await open(page, info);

  const popup = mounted(page);
  const reduced = info.project.metadata.motion === "reduce";
  const phase = () =>
    popup.list.evaluate((node) => ({
      native: node.matches(":popover-open"),
      inert: node.hasAttribute("inert"),
      leaving: node.hasAttribute("data-leaving"),
    }));

  await popup.input.focus();
  await popup.input.pressSequentially("b");
  await expect.poll(() => shown(popup.list)).toBe(true);
  await expect(popup.list).toHaveAttribute("data-present", "");

  if (reduced) {
    await page.keyboard.press("Escape");
    await expect.poll(phase).toMatchObject({ native: false, leaving: false });

    return;
  }

  await pauseExitOnStart(popup.list);
  await page.keyboard.press("Escape");
  await expect.poll(phase).toMatchObject({ native: true, inert: true, leaving: true });
  await expect(page.getByTestId("mounted-request")).toHaveText("false");
  await page.keyboard.type("l");
  await expect.poll(phase).toMatchObject({ native: true, inert: false, leaving: false });
  await expect(page.getByTestId("mounted-request")).toHaveText("true");
  await resumeAnimations(popup.list);
  await page.keyboard.press("Escape");
  await expect.poll(phase, { timeout: 5000 }).toMatchObject({ native: false, leaving: false });
});
