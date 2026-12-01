import { test, expect } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";
import { expectPreferred, geometry, placedSide, settled } from "./geometry.js";

// CB means section 31. Cases run against the `combobox` fixture. "Open" is `:popover-open` on
// Content with the input's `aria-expanded="true"`; "active" is the input's
// `aria-activedescendant` naming the option, which alone has `data-active`.

function shown(content: Locator): () => Promise<boolean> {
  return () => content.evaluate((node) => node.matches(":popover-open"));
}

async function expectOpen(input: Locator, content: Locator): Promise<void> {
  await expect.poll(shown(content)).toBe(true);
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(content).not.toHaveAttribute("inert", /.*/);
}

async function expectClosed(input: Locator, content: Locator): Promise<void> {
  await expect.poll(shown(content)).toBe(false);
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.*/);
}

/** The input names `option` as its active descendant, and only `option` is marked active. */
async function expectActive(input: Locator, option: Locator, content: Locator): Promise<void> {
  const id = await option.getAttribute("id");

  expect(id).toMatch(/\S/);
  await expect(input).toHaveAttribute("aria-activedescendant", id ?? "");
  await expect(option).toHaveAttribute("data-active", "");
  await expect(content.locator("[data-active]")).toHaveCount(1);
}

async function expectNoneActive(input: Locator, content: Locator): Promise<void> {
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.*/);
  await expect(content.locator("[data-active]")).toHaveCount(0);
}

/** Two animation frames, so a stray write or a scheduled reopen would have rendered. */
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

/** A script action: a click without the pointer, so no layer sees an outside press. */
async function script(control: Locator): Promise<void> {
  await control.evaluate((node) => (node as HTMLElement).click());
}

/** Selects the input's whole text and deletes it, a trusted edit. */
async function empty(page: Page, input: Locator): Promise<void> {
  await input.focus();
  await input.evaluate((node: HTMLInputElement) => node.select());
  await page.keyboard.press("Backspace");
}

/** Puts the caret at the end of the input's text. */
async function caretAtEnd(input: Locator): Promise<void> {
  await input.focus();
  await input.evaluate((node: HTMLInputElement) =>
    node.setSelectionRange(node.value.length, node.value.length),
  );
}

function countryParts(page: Page) {
  return {
    input: page.getByTestId("country-input"),
    trigger: page.getByTestId("country-trigger"),
    content: page.getByTestId("country-content"),
    option: (code: string) => page.getByTestId(`country-${code}`),
    value: page.getByTestId("country-value"),
    query: page.getByTestId("country-query"),
    open: page.getByTestId("country-open"),
    valueOutputs: page.getByTestId("country-value-outputs"),
    submits: page.getByTestId("country-submits"),
  };
}

/** The Country combobox's server HTML: closed, Greece chosen, its name in the input. */
async function expectServerCountry(page: Page): Promise<void> {
  const { input, trigger, content, option } = countryParts(page);
  const contentId = await content.getAttribute("id");

  expect(contentId).toMatch(/\S/);
  await expect(input).toHaveAttribute("role", "combobox");
  await expect(input).toHaveAttribute("aria-autocomplete", "list");
  await expect(input).toHaveAttribute("autocomplete", "off");
  await expect(input).toHaveAttribute("id", /\S/);
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).toHaveAttribute("aria-controls", contentId ?? "");
  await expect(input).toHaveAttribute("value", "Greece");
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.*/);
  await expect(trigger).toHaveAttribute("type", "button");
  await expect(trigger).toHaveAttribute("tabindex", "-1");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toHaveAttribute("aria-controls", contentId ?? "");
  await expect(content).toHaveAttribute("role", "listbox");
  await expect(content).toHaveAttribute("popover", "manual");
  await expect(content).toHaveAttribute("inert", "");
  await expect(content).toHaveAttribute("aria-label", "Country");
  await expect(option("gr")).toHaveAttribute("role", "option");
  await expect(option("gr")).toHaveAttribute("id", /\S/);
  await expect(option("gr")).toHaveAttribute("aria-selected", "true");
  await expect(option("gr")).toHaveAttribute("data-selected", "");
  await expect(option("al")).toHaveAttribute("aria-selected", "false");
  await expect(option("be")).toHaveAttribute("aria-disabled", "true");
  await expect(option("be")).toHaveAttribute("data-disabled", "");
}

test("CB1 H1 H2: the input is a list-autocomplete combobox controlling a listbox, with its query as its value, a template autocomplete winning, and an optional tabindex -1 button; server HTML is closed and hydration keeps it", async ({
  page,
}, info) => {
  const { input, trigger, content, option, value, query, open } = countryParts(page);

  await fixture(page, "combobox", info, async () => {
    await expectServerCountry(page);
    await expect(page.getByTestId("customer-input")).toHaveAttribute("value", "Bianca Rossi");
  });

  await expectServerCountry(page);
  await expect(input).toHaveValue("Greece");
  await expect(value).toHaveText("string:gr");
  await expect(query).toHaveText("Greece");
  await expect(open).toHaveText("false false");
  await expect(page.getByRole("combobox", { name: "Country" })).toHaveAttribute(
    "data-testid",
    "country-input",
  );
  await expect(page.getByTestId("named-own-input")).toHaveAttribute("autocomplete", "on");
  await expect(option("be")).not.toHaveAttribute("data-active", /.*/);

  // Clicking or focusing the input doesn't open the list.
  await input.click();
  await frames(page);
  await expectClosed(input, content);
  await expect(input).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Country" })).toHaveCount(0);

  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expect(open).toHaveText("true true");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listbox", { name: "Country" })).toHaveAttribute(
    "data-testid",
    "country-content",
  );
  await expectActive(input, option("gr"), content);

  // A click on the open input keeps it open.
  await input.click();
  await frames(page);
  await expectOpen(input, content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toBeFocused();
});

test("CB2: closed, ArrowDown and ArrowUp open on the chosen option, else the first or last enabled one; Alt+ArrowDown opens with nothing active; Enter submits the form natively and Escape does nothing; a disabled Combobox doesn't open and disabling an open one closes it", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, trigger, content, option, value, query, valueOutputs, submits } =
    countryParts(page);

  for (const key of ["ArrowDown", "ArrowUp"]) {
    await input.focus();
    await page.keyboard.press(key);
    await expectOpen(input, content);
    await expectActive(input, option("gr"), content);
    await page.keyboard.press("Escape");
    await expectClosed(input, content);
  }

  await page.keyboard.press("Alt+ArrowDown");
  await expectOpen(input, content);
  await expectNoneActive(input, content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);

  // Emptied: every country matches and nothing is chosen.
  await empty(page, input);
  await expect(value).toHaveText("null");
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("al"), content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await page.keyboard.press("ArrowUp");
  await expectActive(input, option("zw"), content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);

  // Closed, Enter is the form's implicit submission and Escape isn't handled.
  await page.keyboard.press("Enter");
  await expect(submits).toHaveText("1");
  await page.keyboard.press("Escape");
  await frames(page);
  await expectClosed(input, content);
  await expect(input).toBeFocused();
  await expect(query).toHaveText("");

  // Modified keys do nothing.
  await page.keyboard.press("Control+ArrowDown");
  await frames(page);
  await expectClosed(input, content);

  await script(page.getByTestId("toggle-country-disabled"));
  await expect(input).toBeDisabled();
  await expect(trigger).toBeDisabled();
  await trigger.click({ force: true });
  await frames(page);
  await expectClosed(input, content);
  await script(page.getByTestId("toggle-country-disabled"));
  await expect(input).toBeEnabled();

  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await script(page.getByTestId("toggle-country-disabled"));
  await expectClosed(input, content);
  await script(page.getByTestId("toggle-country-disabled"));
  await expect(valueOutputs).toHaveText("1");
});

test("CB3: open, arrows move without wrapping and skip disabled options, PageUp/PageDown move ten; Home and End move the caret; Enter chooses the active option, writing its value and label and closing with focus kept, and with nothing active is prevented and does nothing; Alt+ArrowUp, Escape and Tab close without a choice", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, content, option, value, query, valueOutputs, submits } = countryParts(page);

  await empty(page, input);
  await expectOpen(input, content);
  await expectNoneActive(input, content);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("al"), content);

  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("ArrowDown");
  }

  await expectActive(input, option("at"), content);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("br"), content);
  await page.keyboard.press("ArrowUp");
  await expectActive(input, option("at"), content);
  await page.keyboard.press("PageDown");
  await expectActive(input, option("zw"), content);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("zw"), content);
  await page.keyboard.press("PageUp");
  await expectActive(input, option("ar"), content);
  await page.keyboard.press("Home");
  await page.keyboard.press("End");
  await expectActive(input, option("ar"), content);

  await page.keyboard.press("Enter");
  await expectClosed(input, content);
  await expect(value).toHaveText("string:ar");
  await expect(query).toHaveText("Argentina");
  await expect(input).toHaveValue("Argentina");
  await expect(input).toBeFocused();
  await expect(submits).toHaveText("0");
  await frames(page);
  expect(await shown(content)()).toBe(false);

  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("ar"), content);
  // Home and End move the caret in nonempty text and leave the list, the text and the active option alone.
  await input.evaluate((element: HTMLInputElement) => element.setSelectionRange(3, 3));
  await page.keyboard.press("Home");
  expect(
    await input.evaluate((element: HTMLInputElement) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([0, 0]);
  await page.keyboard.press("End");
  expect(
    await input.evaluate((element: HTMLInputElement) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([9, 9]);
  await expectOpen(input, content);
  await expectActive(input, option("ar"), content);
  await expect(input).toHaveValue("Argentina");
  await expect(query).toHaveText("Argentina");
  await expect(value).toHaveText("string:ar");
  await page.keyboard.press("Alt+ArrowUp");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Argentina");

  // Typed text opens with nothing active; Enter is prevented and does nothing.
  await caretAtEnd(input);
  await page.keyboard.type("x");
  await expectOpen(input, content);
  await expect(page.getByTestId("country-empty")).toBeVisible();
  await page.keyboard.press("Enter");
  await frames(page);
  await expectOpen(input, content);
  await expect(submits).toHaveText("0");
  await expect(query).toHaveText("Argentinax");
  await expect(value).toHaveText("string:ar");
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Argentina");
  await expect(query).toHaveText("Argentina");

  // Space is text; Tab closes without a choice and moves focus natively, past the button.
  await input.evaluate((node: HTMLInputElement) => node.select());
  await page.keyboard.type("C");
  await expect(content.locator("[role=option]")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("ca"), content);
  await page.keyboard.press(" ");
  await expect(input).toHaveValue("C ");
  await expectNoneActive(input, content);
  await page.keyboard.press("Backspace");
  await expect(input).toHaveValue("C");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("ca"), content);
  await page.keyboard.press("Tab");
  await expectClosed(input, content);
  await expect(page.getByTestId("after")).toBeFocused();
  await expect(input).toHaveValue("Argentina");
  await expect(value).toHaveText("string:ar");
  await page.keyboard.press("Shift+Tab");
  await expect(input).toBeFocused();
  // Emptying wrote null, and Enter wrote Argentina.
  await expect(valueOutputs).toHaveText("2");
});

test("CB4: typing writes the query, opens the list with nothing active and keeps the value; every edit clears the active option; emptying the input writes null and commits empty text; an outside query write becomes the committed text and an outside value write leaves the text", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, content, option, value, query, valueOutputs } = countryParts(page);

  await input.focus();
  await input.evaluate((node: HTMLInputElement) => node.select());
  await page.keyboard.type("a");
  await expectOpen(input, content);
  await expect(query).toHaveText("a");
  await expect(value).toHaveText("string:gr");
  await expect(content.locator("[role=option]")).toHaveCount(7);
  await expectNoneActive(input, content);
  await page.keyboard.type("n");
  await expect(content.locator("[role=option]")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("ad"), content);
  await page.keyboard.type("g");
  await expect(query).toHaveText("ang");
  await expectNoneActive(input, content);
  await expect(option("ao")).toHaveCount(1);

  // Emptying writes null once and opens every option.
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("Backspace");
  }

  await expect(value).toHaveText("null");
  await expect(valueOutputs).toHaveText("1");
  await expect(content.locator("[role=option]")).toHaveCount(16);
  await expectOpen(input, content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("");
  await expect(query).toHaveText("");

  // A query written from outside shows and is what a close restores.
  await script(page.getByTestId("write-query"));
  await expect(input).toHaveValue("Denmark");
  await expect(value).toHaveText("null");
  await input.focus();
  await caretAtEnd(input);
  await page.keyboard.type("zz");
  await expect(query).toHaveText("Denmarkzz");
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("Denmark");

  // A value written from outside leaves the text (caveat C1).
  await script(page.getByTestId("write-cyprus"));
  await expect(value).toHaveText("string:cy");
  await expect(option("cy")).toHaveCount(0);
  await expect(input).toHaveValue("Denmark");
  await expect(query).toHaveText("Denmark");
  await expect(valueOutputs).toHaveText("1");

  // A query the consumer writes once from inside queryChange, while the Combobox writes a choice
  // or an emptying, stays the committed text: the close doesn't restore the Combobox's own text.
  const reentry = page.getByTestId("reentry-input");
  const reentryContent = page.getByTestId("reentry-content");
  const reentryValue = page.getByTestId("reentry-value");
  const reentryQuery = page.getByTestId("reentry-query");

  await reentry.focus();
  await page.keyboard.type("C");
  await expectOpen(reentry, reentryContent);
  await page.getByTestId("reentry-cy").click();
  await expectClosed(reentry, reentryContent);
  await expect(reentryValue).toHaveText("string:cy");
  await expect(reentry).toHaveValue("CYPRUS");
  await expect(reentryQuery).toHaveText("CYPRUS");
  await caretAtEnd(reentry);
  await page.keyboard.type("x");
  await expectOpen(reentry, reentryContent);
  await page.keyboard.press("Escape");
  await expectClosed(reentry, reentryContent);
  await expect(reentry).toHaveValue("CYPRUS");

  // A consumer that undoes an edit by writing back the text the input showed before it: the
  // input shows that text again, though the value binding's last write was that same text.
  await caretAtEnd(reentry);
  await page.keyboard.type("!");
  await expectOpen(reentry, reentryContent);
  await expect(reentryQuery).toHaveText("CYPRUS");
  await expect(reentry).toHaveValue("CYPRUS");
  await page.keyboard.press("Escape");
  await expectClosed(reentry, reentryContent);
  await expect(reentry).toHaveValue("CYPRUS");
  await expect(reentryQuery).toHaveText("CYPRUS");

  // The same undo written a microtask after the edit, past the input's own input handler but
  // before the next render.
  await caretAtEnd(reentry);
  await page.keyboard.type("?");
  await expectOpen(reentry, reentryContent);
  await frames(page);
  await expect(reentryQuery).toHaveText("CYPRUS");
  await expect(reentry).toHaveValue("CYPRUS");
  await page.keyboard.press("Escape");
  await expectClosed(reentry, reentryContent);
  await expect(reentry).toHaveValue("CYPRUS");
  await expect(reentryQuery).toHaveText("CYPRUS");
  await empty(page, reentry);
  await expectOpen(reentry, reentryContent);
  await expect(reentryValue).toHaveText("null");
  await expect(reentry).toHaveValue("Any");
  await page.keyboard.press("Escape");
  await expectClosed(reentry, reentryContent);
  await expect(reentry).toHaveValue("Any");
  await expect(reentryQuery).toHaveText("Any");
});

test("CB5: closing without a choice by Escape, Tab, an outside press, Alt+ArrowUp, the button, an open write or disabling restores the committed text and keeps the value, also when the consumer cancels an edit's open before it renders; a click on an option chooses it with focus kept", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, trigger, content, option, value, query, open, valueOutputs } = countryParts(page);
  const closers: [string, () => Promise<void>][] = [
    ["Escape", () => page.keyboard.press("Escape")],
    ["Tab", () => page.keyboard.press("Tab")],
    [
      "outside press",
      () => page.getByRole("heading", { name: "Customer search", exact: true }).click(),
    ],
    ["Alt+ArrowUp", () => page.keyboard.press("Alt+ArrowUp")],
    ["button", () => trigger.click()],
    ["open write", () => script(page.getByTestId("close-country"))],
    ["disabling", () => script(page.getByTestId("toggle-country-disabled"))],
  ];

  for (const [name, close] of closers) {
    await caretAtEnd(input);
    await page.keyboard.type("zz");
    await expectOpen(input, content);
    await expect(query, name).toHaveText("Greecezz");
    await close();
    await expectClosed(input, content);
    await expect(input, name).toHaveValue("Greece");
    await expect(query, name).toHaveText("Greece");
    await expect(value, name).toHaveText("string:gr");

    if (name === "disabling") {
      await script(page.getByTestId("toggle-country-disabled"));
      await expect(input).toBeEnabled();
    }
  }

  // The consumer cancels the open an edit makes before the list renders open, so no effect ever
  // sees it open: from `openChange` itself, then a microtask later.
  for (const veto of ["veto-open", "veto-open-later"]) {
    await script(page.getByTestId(veto));
    await caretAtEnd(input);
    await page.keyboard.type("x");
    await expectClosed(input, content);
    await expect(open, veto).toHaveText("false false");
    await expect(input, veto).toHaveValue("Greece");
    await expect(query, veto).toHaveText("Greece");
    await expect(value, veto).toHaveText("string:gr");
  }

  await script(page.getByTestId("allow-open"));
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await option("cy").click();
  await expectClosed(input, content);
  await expect(value).toHaveText("string:cy");
  await expect(query).toHaveText("Cyprus");
  await expect(input).toHaveValue("Cyprus");
  await expect(input).toBeFocused();
  await expect(valueOutputs).toHaveText("1");
});

test("CB6: the button toggles the list, highlights nothing and keeps focus in the input, also from elsewhere; a press inside the list keeps focus; the pointer highlights enabled options without scrolling; disabled options ignore it; an outside click closes", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, trigger, content, option, value, query } = countryParts(page);

  await page.getByTestId("after").focus();
  await trigger.click();
  await expectOpen(input, content);
  await expect(input).toBeFocused();
  await expectNoneActive(input, content);
  await trigger.click();
  await expectClosed(input, content);
  await expect(input).toBeFocused();

  await trigger.hover();
  await page.mouse.down();
  await expect(input).toBeFocused();
  await page.mouse.up();
  await expectOpen(input, content);
  await expect(input).toBeFocused();

  await page.getByTestId("country-padding").click();
  await frames(page);
  await expectOpen(input, content);
  await expect(input).toBeFocused();

  const scrollTop = await content.evaluate((node) => node.scrollTop);

  await option("br").hover();
  await expectActive(input, option("br"), content);
  await option("be").hover();
  await expectActive(input, option("br"), content);
  expect(await content.evaluate((node) => node.scrollTop)).toBe(scrollTop);
  await option("be").click({ force: true });
  await frames(page);
  await expectOpen(input, content);
  await expect(value).toHaveText("string:gr");

  await option("br").click();
  await expectClosed(input, content);
  await expect(value).toHaveText("string:br");
  await expect(query).toHaveText("Brazil");
  await expect(input).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await page.getByRole("heading", { name: "Country", exact: true }).click();
  await expectClosed(input, content);
  await expect(value).toHaveText("string:br");
});

test("CB7: keys reveal the active option in a capped list of 111 by scrolling the list, never the page", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const input = page.getByTestId("long-input");
  const content = page.getByTestId("long-content");
  const option = (item: number) => page.getByTestId(`long-${item}`);

  await input.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));

  const scrollY = await page.evaluate(() => window.scrollY);
  const visible = (item: number) =>
    page.evaluate(
      ([list, target]) => {
        const box = document.querySelector<HTMLElement>(`[data-testid="${list}"]`);
        const node = document.querySelector<HTMLElement>(`[data-testid="${target}"]`);

        if (box === null || node === null) {
          return false;
        }

        const outer = box.getBoundingClientRect();
        const inner = node.getBoundingClientRect();

        return inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
      },
      ["long-content", `long-${item}`],
    );

  await input.evaluate((node) => node.focus({ preventScroll: true }));
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expectActive(input, option(80), content);
  await expect.poll(() => visible(80)).toBe(true);

  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("ArrowDown");
  }

  await expectActive(input, option(92), content);
  await expect.poll(() => visible(92)).toBe(true);
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageUp");
  await expectActive(input, option(52), content);
  await expect.poll(() => visible(52)).toBe(true);
  await page.keyboard.press("PageDown");
  await expectActive(input, option(62), content);
  await expect.poll(() => visible(62)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
});

test("CB7: under a half scale and a fractional height, opening and page moves keep the active option inside the painted list", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const input = page.getByTestId("long-input");
  const content = page.getByTestId("long-content");
  const option = (item: number) => page.getByTestId(`long-${item}`);

  // The fraction makes `offsetHeight` round: a scale read from it clips an option far down.
  await page.addStyleTag({
    content:
      '[data-testid="long-content"] { scale: 0.5; transform-origin: top left; max-block-size: 90.3px !important; }',
  });

  /** How far the option's painted box lies outside the list's painted padding box, in px. */
  const miss = (item: number) =>
    page.evaluate(
      ([list, target]) => {
        const box = document.querySelector<HTMLElement>(`[data-testid="${list}"]`);
        const node = document.querySelector<HTMLElement>(`[data-testid="${target}"]`);

        if (box === null || node === null) {
          return Infinity;
        }

        const style = getComputedStyle(box);
        const outer = box.getBoundingClientRect();
        const top = outer.top + parseFloat(style.borderTopWidth) * 0.5;
        const bottom = outer.bottom - parseFloat(style.borderBottomWidth) * 0.5;
        const inner = node.getBoundingClientRect();

        return Math.max(0, top - inner.top, inner.bottom - bottom);
      },
      ["long-content", `long-${item}`],
    );

  await input.scrollIntoViewIfNeeded();

  const scrollY = await page.evaluate(() => window.scrollY);

  await input.evaluate((node) => node.focus({ preventScroll: true }));
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expectActive(input, option(80), content);
  await expect.poll(() => miss(80)).toBeLessThanOrEqual(1);

  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press("PageUp");
  }

  await expectActive(input, option(1), content);
  await expect.poll(() => miss(1)).toBeLessThanOrEqual(1);

  for (let step = 0; step < 11; step += 1) {
    await page.keyboard.press("PageDown");
  }

  await expectActive(input, option(111), content);
  await expect.poll(() => miss(111)).toBeLessThanOrEqual(1);
  expect(await content.evaluate((node) => getComputedStyle(node).scale)).toBe("0.5");
  expect(await content.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
});

test("CB8: server-search results never highlight by themselves; Enter with nothing highlighted does nothing; an active option that unmounts stops being active; a rich option chooses its label", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const input = page.getByTestId("customer-input");
  const content = page.getByTestId("customer-content");
  const option = (id: number) => page.getByTestId(`customer-${id}`);
  const value = page.getByTestId("customer-value");
  const query = page.getByTestId("customer-query");
  const searches = page.getByTestId("customer-searches");

  await expect(input).toHaveValue("Bianca Rossi");
  await expect(content.locator("[role=option]")).toHaveCount(1);
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expectActive(input, option(2), content);

  /** Types `key` and waits for its search's results, which arrive after a task as new elements. */
  async function search(key: string): Promise<void> {
    const count = Number(await searches.textContent());

    await page.keyboard.type(key);
    await expect(searches).toHaveText(String(count + 1));
  }

  await input.evaluate((node: HTMLInputElement) => node.select());
  await search("b");
  await expect(content.locator("[role=option]")).toHaveCount(2);
  await expectNoneActive(input, content);
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option(2), content);
  await search("i");
  await expectNoneActive(input, content);
  await expect(content.locator("[role=option]")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await frames(page);
  await expectOpen(input, content);
  await expect(value).toHaveText("number:2");
  await expect(query).toHaveText("bi");

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option(3), content);

  // The same results as new records: the active option unmounts, and its replacement isn't active.
  const before = await searches.textContent();

  await script(page.getByTestId("customer-refresh"));
  await expect(option(3)).toHaveCount(1);
  await expectNoneActive(input, content);
  await expect(searches).toHaveText(before ?? "");
  await expectOpen(input, content);

  await page.keyboard.press("ArrowDown");
  await expectActive(input, option(2), content);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectClosed(input, content);
  await expect(value).toHaveText("number:3");
  await expect(query).toHaveText("Bilal Haddad");
  await expect(input).toHaveValue("Bilal Haddad");
});

test("CB9: in a Dialog and in Popover Content, the first Escape and a press inside the parent close only the list, Escape with focus kept in the input and the press with focus where the browser puts it, and choosing keeps the parent open", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const cases = [
    {
      trigger: page.getByTestId("dialog-trigger"),
      parent: page.getByTestId("dialog-content"),
      parentOpen: page.getByTestId("dialog-open"),
      inside: page.getByTestId("dialog-inside"),
      input: page.getByTestId("dialog-input"),
      list: page.getByTestId("dialog-list"),
      option: page.getByTestId("dialog-cy"),
      value: page.getByTestId("dialog-value"),
    },
    {
      trigger: page.getByTestId("popover-trigger"),
      parent: page.getByTestId("popover-content"),
      parentOpen: page.getByTestId("popover-open"),
      inside: page.getByTestId("popover-inside"),
      input: page.getByTestId("popover-input"),
      list: page.getByTestId("popover-list"),
      option: page.getByTestId("popover-cy"),
      value: page.getByTestId("popover-value"),
    },
  ];

  for (const nested of cases) {
    // Room below for the list, so it never covers the parent's text. A whole-pixel scroll: after
    // scrollIntoView to a fractional offset, Firefox scrolls 1px more a frame later; a click that
    // sees the trigger move retries by scrolling it to the viewport's bottom edge.
    await nested.trigger.evaluate((node) => {
      window.scrollTo(0, Math.floor(node.getBoundingClientRect().top + window.scrollY));
    });
    await nested.trigger.click();
    await expect(nested.parentOpen).toHaveText("true");
    await nested.input.focus();
    await page.keyboard.press("ArrowDown");
    await expectOpen(nested.input, nested.list);
    await page.keyboard.press("Escape");
    await expectClosed(nested.input, nested.list);
    await expect(nested.input).toBeFocused();
    await expect(nested.parentOpen).toHaveText("true");

    await page.keyboard.press("ArrowDown");
    await expectOpen(nested.input, nested.list);
    // Popover's outside rule closes the list; the text isn't focusable, so focus leaves the input.
    await nested.inside.click();
    await expectClosed(nested.input, nested.list);
    await expect(nested.parentOpen).toHaveText("true");
    await expect(nested.input).not.toBeFocused();

    await nested.input.focus();
    await page.keyboard.type("C");
    await expectOpen(nested.input, nested.list);
    await nested.option.click();
    await expectClosed(nested.input, nested.list);
    await expect(nested.value).toHaveText("string:cy");
    await expect(nested.input).toHaveValue("Cyprus");
    await expect(nested.parentOpen).toHaveText("true");
    await expect(nested.input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(nested.parentOpen).toHaveText("false");
  }
});

test("CB10: with [formField] the Field's label for names and focuses the input; its Description then Error describe it; required and invalid reach it; choosing writes a number without touching; leaving touches; readonly opens and browses but never writes; disabled; focusBoundControl(); an external value write keeps the text", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const input = page.getByTestId("planet-input");
  const content = page.getByTestId("planet-content");
  const label = page.getByTestId("planet-label");
  const state = page.getByTestId("planet-state");
  const option = (id: number) => page.getByTestId(`planet-${id}`);
  const inputId = await input.getAttribute("id");
  const labelId = await label.getAttribute("id");

  await expect(label).toHaveAttribute("for", inputId ?? "");
  await expect(page.getByRole("combobox", { name: "Planet", exact: true })).toHaveAttribute(
    "data-testid",
    "planet-input",
  );
  await expect(input).toHaveAttribute(
    "aria-describedby",
    (await page.getByTestId("planet-description").getAttribute("id")) ?? "",
  );
  await expect(input).toHaveAttribute("aria-required", "true");
  await expect(input).not.toHaveAttribute("aria-invalid", /.*/);
  await expect(input).not.toHaveAttribute("aria-labelledby", /.*/);
  await expect(content).toHaveAttribute("aria-labelledby", labelId ?? "");
  await expect(state).toHaveText("null||false|false");

  await label.click();
  await expect(input).toBeFocused();
  await page.keyboard.type("m");
  await expectOpen(input, content);
  await expect(content.locator("[role=option]")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option(4), content);
  await page.keyboard.press("Enter");
  await expectClosed(input, content);
  await expect(state).toHaveText("number:4|Mars|false|true");
  await expect(page.getByRole("combobox", { name: "Planet", exact: true })).toHaveValue("Mars");
  await page.keyboard.press("Tab");
  await expect(state).toHaveText("number:4|Mars|true|true");

  // Emptied: null, and the Field shows the required error.
  await empty(page, input);
  await page.keyboard.press("Escape");
  await script(page.getByTestId("planet-submit"));
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAttribute(
    "aria-describedby",
    `${await page.getByTestId("planet-description").getAttribute("id")} ${await page.getByTestId("planet-error").getAttribute("id")}`,
  );

  await script(page.getByTestId("planet-write"));
  await expect(state).toHaveText("number:4||true|true");
  await expect(input).toHaveValue("");
  await expect(input).not.toHaveAttribute("aria-invalid", /.*/);

  await script(page.getByTestId("planet-readonly"));
  await expect(input).toHaveJSProperty("readOnly", true);
  await input.focus();
  await page.keyboard.type("v");
  await expect(input).toHaveValue("");
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expectActive(input, option(4), content);
  await page.keyboard.press("ArrowUp");
  await expectActive(input, option(3), content);
  await page.keyboard.press("Enter");
  await frames(page);
  await expectOpen(input, content);
  await option(1).click();
  await frames(page);
  await expectOpen(input, content);
  // Signal Forms reports a readonly field neither touched nor dirty; the value and text stay.
  await expect(state).toHaveText(/^number:4\|\|/);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await script(page.getByTestId("planet-readonly"));
  await expect(input).toHaveJSProperty("readOnly", false);

  await script(page.getByTestId("planet-disabled"));
  await expect(input).toBeDisabled();
  await expect(page.getByTestId("planet-field")).toHaveAttribute("data-disabled", "");
  await script(page.getByTestId("planet-disabled"));
  await expect(input).toBeEnabled();

  await page.getByTestId("planet-after").focus();
  await script(page.getByTestId("planet-focus"));
  await expect(input).toBeFocused();
  await script(page.getByTestId("planet-reset"));
  await expect(state).toHaveText("null||false|false");

  // A consumer component composing the root through hostDirectives is the bound control.
  const wrapped = page.getByTestId("wrapped-input");
  const wrappedState = page.getByTestId("wrapped-state");

  await expect(page.getByRole("combobox", { name: "Wrapped planet" })).toHaveAttribute(
    "data-testid",
    "wrapped-input",
  );
  // The form's submit() above touched it already.
  await wrapped.focus();
  await page.keyboard.type("e");
  await expect(page.getByTestId("wrapped-content").locator("[role=option]")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(wrappedState).toHaveText("number:3|Earth|true");
  await page.getByTestId("planet-after").focus();
  await script(page.getByTestId("wrapped-focus"));
  await expect(wrapped).toBeFocused();
});

test("CB11: outside a Field the list takes the input's static aria-label or aria-labelledby; its own static aria-label wins over the input's aria-label; the input's aria-labelledby wins over its own aria-labelledby and names it over its own aria-label; a bound input aria-label isn't copied", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const own = page.getByTestId("named-own-content");
  const heading = page.getByTestId("named-heading-content");
  const bound = page.getByTestId("named-bound-content");

  await expect(page.getByTestId("country-content")).toHaveAttribute("aria-label", "Country");
  await expect(page.getByTestId("country-content")).not.toHaveAttribute("aria-labelledby", /.*/);
  await expect(own).toHaveAttribute("aria-label", "Own name");
  await expect(heading).toHaveAttribute("aria-labelledby", "named-heading");
  await expect(heading).not.toHaveAttribute("aria-label", /.*/);
  await expect(page.getByRole("combobox", { name: "Heading name" })).toHaveAttribute(
    "data-testid",
    "named-heading-input",
  );
  await expect(page.getByTestId("named-bound-input")).toHaveAttribute("aria-label", "Bound name");
  await expect(bound).not.toHaveAttribute("aria-label", /.*/);
  await expect(bound).not.toHaveAttribute("aria-labelledby", /.*/);

  // Select's rule: the input's aria-labelledby wins over the list's own.
  const both = page.getByTestId("named-both-content");
  const mixed = page.getByTestId("named-mixed-content");

  await expect(both).toHaveAttribute("aria-labelledby", "named-input-heading");
  await expect(both).not.toHaveAttribute("aria-label", /.*/);
  // The list's own aria-label stays beside the input's aria-labelledby, which names it.
  await expect(mixed).toHaveAttribute("aria-labelledby", "named-input-heading");
  await expect(mixed).toHaveAttribute("aria-label", "Own name");

  for (const [input, content] of [
    [page.getByTestId("named-both-input"), both],
    [page.getByTestId("named-mixed-input"), mixed],
  ] as const) {
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await expectOpen(input, content);
    await expect(content).toHaveAccessibleName("Input heading");
    await page.keyboard.press("Escape");
    await expectClosed(input, content);
  }
});

for (const name of ["combobox-factory", "combobox-existing"]) {
  test(`CB12 O1 O3: ${name.replace("combobox-", "")} replacements of every host-composed part drive value, query, open, disabled, IDs and placement over the composed parts' contradicting own inputs, and the unused models emit nothing`, async ({
    page,
  }, info) => {
    await fixture(page, "combobox", info);

    const co = (role: string) => page.locator(`[data-case="${name}"] [data-co="${role}"]`);
    const input = co("input");
    const trigger = co("trigger");
    const content = co("content");

    await expect(co("value")).toHaveText("number:2");
    await expect(co("query")).toHaveText("Two");
    await expect(input).toHaveValue("Two");
    await expect(co("open")).toHaveText("false false");
    await expect(co("disabled")).toHaveText("true");
    expect(await shown(content)()).toBe(false);
    await expect(input).toBeDisabled();
    await expect(trigger).toBeDisabled();
    await expect(input).toHaveAttribute("id", `${name}-input`);
    await expect(trigger).toHaveAttribute("id", `${name}-trigger`);
    await expect(content).toHaveAttribute("id", `${name}-content`);
    await expect(input).toHaveAttribute("aria-controls", `${name}-content`);
    await expect(trigger).toHaveAttribute("aria-controls", `${name}-content`);

    for (const code of [1, 2, 3]) {
      await expect(co(`option-${code}`)).toHaveAttribute("id", `${name}-option-${code}`);
    }

    await expect(co("option-2")).toHaveAttribute("aria-selected", "true");
    await expect(co("option-1")).not.toHaveAttribute("aria-disabled", /.*/);
    await expect(co("option-3")).toHaveAttribute("aria-disabled", "true");

    await co("enable").click();
    await expect(input).toBeEnabled();
    await input.evaluate((node) => node.scrollIntoView({ block: "center", inline: "center" }));
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await expect(co("open")).toHaveText("true true");
    await expectOpen(input, content);
    await expectActive(input, co("option-2"), content);
    await expectPreferred(page, "inline-end", "center", 11, {
      anchor: `${name}-input`,
      content: `${name}-content`,
    });
    await page.keyboard.press("ArrowDown");
    await expectActive(input, co("option-2"), content);
    await page.keyboard.press("ArrowUp");
    await expectActive(input, co("option-1"), content);
    await page.keyboard.press("Enter");
    await expectClosed(input, content);
    await expect(co("value")).toHaveText("number:1");
    await expect(co("query")).toHaveText("One");
    await expect(input).toHaveValue("One");
    await expect(co("open")).toHaveText("false false");

    await trigger.click();
    await expectOpen(input, content);
    await co("option-3").click({ force: true });
    await frames(page);
    await expect(co("value")).toHaveText("number:1");
    await co("option-2").click();
    await expectClosed(input, content);
    await expect(co("value")).toHaveText("number:2");
    await expect(input).toBeFocused();

    await co("ids").click();
    await expect(input).toHaveAttribute("id", `${name}-input-changed`);
    await expect(trigger).toHaveAttribute("id", `${name}-trigger-changed`);
    await expect(input).toHaveAttribute("aria-controls", `${name}-content-changed`);
    await expect(co("unused-outputs")).toHaveText("0");
  });
}

test("CB13: an IME composition suspends the keys and choosing, and holds the input's text until it ends; Chromium's composition commits its text once", async ({
  page,
  browserName,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, content, option, value, query } = countryParts(page);

  await input.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expectActive(input, option("zw"), content);
  await input.evaluate((node) =>
    node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })),
  );
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await frames(page);
  await expectOpen(input, content);
  await expectActive(input, option("zw"), content);
  await expect(value).toHaveText("string:gr");
  // The pointer still highlights; the click's choice is dropped.
  await option("cy").click();
  await frames(page);
  await expectOpen(input, content);
  await expectActive(input, option("cy"), content);
  await expect(value).toHaveText("string:gr");
  await input.evaluate((node) =>
    node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" })),
  );
  await page.keyboard.press("ArrowUp");
  await expectActive(input, option("cl"), content);
  await page.keyboard.press("Escape");
  await expectClosed(input, content);

  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);

    await caretAtEnd(input);
    await cdp.send("Input.imeSetComposition", {
      text: "愛",
      selectionStart: 1,
      selectionEnd: 1,
    });
    await expect(input).toHaveValue("Greece愛");
    await expectOpen(input, content);

    // A query written while composing waits for the composition to end.
    await script(page.getByTestId("write-query"));
    await expect(query).toHaveText("Denmark");
    await frames(page);
    await expect(input).toHaveValue("Greece愛");
    // The commit's last input event writes its text after the held write.
    await cdp.send("Input.insertText", { text: "愛" });
    await frames(page);
    await expect(input).toHaveValue("Greece愛");
    await expect(query).toHaveText("Greece愛");

    // A consumer that undoes the composition's last change by writing back the text the input
    // showed, and rendered, during the composition: once it ends, the input shows that text.
    const reentry = page.getByTestId("reentry-input");
    const reentryQuery = page.getByTestId("reentry-query");

    await reentry.focus();
    await page.keyboard.type("Cy");
    await expect(reentryQuery).toHaveText("Cy");
    await cdp.send("Input.imeSetComposition", {
      text: "a",
      selectionStart: 1,
      selectionEnd: 1,
    });
    await expect(reentryQuery).toHaveText("Cya");
    await frames(page);
    await cdp.send("Input.imeSetComposition", {
      text: "a!",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await expect(reentry).toHaveValue("Cya!");
    await cdp.send("Input.insertText", { text: "a!" });
    await frames(page);
    await expect(reentryQuery).toHaveText("Cya");
    await expect(reentry).toHaveValue("Cya");
    await cdp.detach();
  }
});

test("CB14 H1 H3: text typed into the server's input before the application hydrates is kept as the query: in the input, in the query model and in the replayed input event; the value and the committed text don't change", async ({
  page,
}, info) => {
  const input = page.getByTestId("customer-input");
  const query = page.getByTestId("customer-query");
  const value = page.getByTestId("customer-value");
  const content = page.getByTestId("customer-content");
  const release = await bootstrapHeld(page, "/combobox", info);

  try {
    await expect(input).toHaveValue("Bianca Rossi");
    await caretAtEnd(input);
    await page.keyboard.type(" xyz");
    await expect(input).toHaveValue("Bianca Rossi xyz");
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  // Typing is the incremental block's hydration trigger; its replayed input sees the draft.
  await expect(query).toHaveText("Bianca Rossi xyz");
  await expect(input).toHaveValue("Bianca Rossi xyz");
  await expect(value).toHaveText("number:2");
  await expect(input).toBeFocused();
  // Adoption alone doesn't open: the replayed input events did, with no live key yet.
  await expectOpen(input, content);

  // The draft isn't committed: closing without a choice restores the server's text.
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Bianca Rossi");
  await expect(query).toHaveText("Bianca Rossi");
});

test("CB15 H2 H3: under incremental hydration, text typed into a dehydrated block while its genuine deferred dependency is held is kept once the block hydrates", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const input = page.getByTestId("customer-input");
  const query = page.getByTestId("customer-query");
  const value = page.getByTestId("customer-value");
  const content = page.getByTestId("customer-content");
  const release = await bootstrapHeld(page, "/combobox", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  let releaseLazy = () => {};
  const requests: string[] = [];

  if (incremental) {
    const gate = new Promise<void>((resolve) => {
      releaseLazy = resolve;
    });

    await page.route("**/*", async (route) => {
      if (route.request().resourceType() !== "script") {
        await route.fallback();

        return;
      }

      const response = await route.fetch();
      const text = await response.text();

      if (text.includes("data-combobox-fixture-chunk")) {
        requests.push(route.request().url());
        await gate;
      }

      await route.fulfill({ response });
    });
  }

  try {
    // Focus isn't a hydration trigger; the first key is.
    await caretAtEnd(input);
    await page.keyboard.type(" xyz");

    if (incremental) {
      await expect.poll(() => requests.length).toBeGreaterThan(0);
      await page.keyboard.type(" abc");
      await expect(query).toHaveText("Bianca Rossi");
      await expect(input).toHaveValue("Bianca Rossi xyz abc");
    } else {
      await page.keyboard.type(" abc");
    }
  } finally {
    releaseLazy();
  }

  await expect(query).toHaveText("Bianca Rossi xyz abc");
  await expect(input).toHaveValue("Bianca Rossi xyz abc");
  await expect(value).toHaveText("number:2");

  if (incremental) {
    // The replayed input events opened it, with no live key since.
    await expectOpen(input, content);
  } else {
    // Eager typing lands before or after the input's ngOnInit: adopted (closed) or typed (open).
    await page.keyboard.press("ArrowDown");
    await expectOpen(input, content);
  }

  // The draft isn't committed: closing without a choice restores the server's text.
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Bianca Rossi");
  await expect(query).toHaveText("Bianca Rossi");
  await expect(value).toHaveText("number:2");
});

/**
 * Dispatches an edit appending " x" to the customer input when Angular attaches its `input`
 * listener, in its creation pass, before the update pass sets the root's inputs and runs the
 * input's ngOnInit, then bootstraps the held page and waits for the shell to attach.
 */
async function draftBeforeInit(page: Page, info: TestInfo): Promise<void> {
  await page.addInitScript(() => {
    const add = EventTarget.prototype.addEventListener;
    const marked = window as unknown as { cb18Dispatched?: boolean };

    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      ...args: Parameters<EventTarget["addEventListener"]>
    ): void {
      add.apply(this, args);

      if (
        args[0] === "input" &&
        marked.cb18Dispatched === undefined &&
        this instanceof HTMLInputElement &&
        this.dataset["testid"] === "customer-input"
      ) {
        marked.cb18Dispatched = true;
        this.value = `${this.value} x`;
        this.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "insertText", data: "x" }),
        );
      }
    };
  });

  const release = await bootstrapHeld(page, "/combobox", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
}

test("CB18 H3: an input event between the input's creation and its ngOnInit, before Angular set the root's inputs, is adopted as a draft: not committed, nothing opened, the consumer's query binding kept", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const input = page.getByTestId("customer-input");
  const query = page.getByTestId("customer-query");
  const value = page.getByTestId("customer-value");
  const content = page.getByTestId("customer-content");

  await draftBeforeInit(page, info);

  if (incremental) {
    // The block's listeners attach when it hydrates, which a key triggers; ArrowDown replays and opens.
    await expect(query).toHaveText("Bianca Rossi");
    await input.focus();
    await page.keyboard.press("ArrowDown");
  } else {
    await expect(query).toHaveText("Bianca Rossi x");
    // Adoption doesn't open.
    await expectClosed(input, content);
    await input.focus();
    await page.keyboard.press("ArrowDown");
  }

  await expectOpen(input, content);
  await expect
    .poll(() => page.evaluate(() => (window as { cb18Dispatched?: boolean }).cb18Dispatched))
    .toBe(true);
  await expect(input).toHaveValue("Bianca Rossi x");
  await expect(query).toHaveText("Bianca Rossi x");
  await expect(value).toHaveText("number:2");

  // The draft isn't committed: closing restores the consumer's original query.
  await page.keyboard.press("Escape");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Bianca Rossi");
  await expect(query).toHaveText("Bianca Rossi");
  await expect(value).toHaveText("number:2");
});

for (const leave of ["Tab", "a cancelled Trigger click"]) {
  test(`CB19 H3: a close leaving the adopted draft, by ${leave}, restores the committed text`, async ({
    page,
  }, info) => {
    const incremental = info.project.metadata.hydration === "incremental";
    const input = page.getByTestId("customer-input");
    const query = page.getByTestId("customer-query");
    const value = page.getByTestId("customer-value");
    const content = page.getByTestId("customer-content");

    await draftBeforeInit(page, info);

    if (incremental) {
      // The draft is adopted only when ArrowDown hydrates the block, whose replay opens the list.
      await input.focus();
      await page.keyboard.press("ArrowDown");
      await expectOpen(input, content);
    } else {
      // Adopted with the list closed: no session is pending.
      await input.focus();
      await expectClosed(input, content);
    }

    await expect(query).toHaveText("Bianca Rossi x");

    if (leave === "Tab") {
      // Focus moves to another element.
      await page.keyboard.press("Tab");
      await expect(input).not.toBeFocused();
    } else {
      // Under eager hydration the consumer cancels the Trigger's open from openChange, so no
      // effect sees it open; under incremental hydration the click closes the open list.
      await script(page.getByTestId("veto-open"));
      await page.getByTestId("customer-trigger").click();
      await expect(input).toBeFocused();
    }

    await frames(page);
    await expectClosed(input, content);
    await expect(input).toHaveValue("Bianca Rossi");
    await expect(query).toHaveText("Bianca Rossi");
    await expect(value).toHaveText("number:2");
  });
}

test("CB20: an opening key whose open the consumer cancels, from openChange or a microtask later, leaves nothing active and nothing to scroll to: the next Trigger open highlights nothing and Enter does nothing", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const input = page.getByTestId("long-input");
  const trigger = page.getByTestId("long-trigger");
  const content = page.getByTestId("long-content");
  const value = page.getByTestId("long-value");

  for (const veto of ["veto-open", "veto-open-later"]) {
    await script(page.getByTestId(veto));
    await input.focus();
    await page.keyboard.press("ArrowDown");
    await frames(page);
    await expectClosed(input, content);
    await script(page.getByTestId("allow-open"));
    await trigger.click();
    await expectOpen(input, content);
    await expect(input).toBeFocused();
    await frames(page);
    await expectNoneActive(input, content);
    expect(await content.evaluate((node) => node.scrollTop), veto).toBe(0);
    await page.keyboard.press("Enter");
    await frames(page);
    await expectOpen(input, content);
    await expectNoneActive(input, content);
    await expect(value, veto).toHaveText("number:80");
    await page.keyboard.press("Escape");
    await expectClosed(input, content);
  }
});

test("CB21 C5: an input whose view an earlier consumer hook destroys before its ngOnInit initializes nothing and writes nothing; a replacement under the same root registers and works", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const content = page.getByTestId("unregistered-input-content");
  const outputs = page.getByTestId("unregistered-input-outputs");

  await script(page.getByTestId("unregistered-input-mount"));
  await frames(page);
  // The view cleared itself during initialization: no input from it is in the document, and the
  // root wrote and emitted nothing. The contract fixture fails the case on NG0911 or any error.
  await expect(page.getByTestId("unregistered-input-gone")).toHaveCount(0);
  await expect(page.getByTestId("unregistered-input-query")).toHaveText("");
  await expect(outputs).toHaveText("0 0 0");
  expect(await content.evaluate((node) => node.matches(":popover-open"))).toBe(false);

  await script(page.getByTestId("unregistered-input-remount"));

  // The replacement is the root's input: it controls the list, opens it and chooses.
  const input = page.getByTestId("unregistered-input-kept");
  const id = await content.getAttribute("id");

  expect(id).not.toBeNull();
  await expect(input).toHaveAttribute("aria-controls", id ?? "");
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, content);
  await expectActive(input, page.getByTestId("unregistered-input-a"), content);
  await page.keyboard.press("Enter");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Alpha");
  await expect(page.getByTestId("unregistered-input-value")).toHaveText("a");
  await expect(page.getByTestId("unregistered-input-query")).toHaveText("Alpha");
  await expect(outputs).toHaveText("1 1 2");
});

test("CB17: focus moving to another element touches and closes without a choice; focus falling to nothing, as a script blur() or another window, touches and keeps the list open with its text", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, content, value, query } = countryParts(page);
  const touches = page.getByTestId("country-touches");

  await caretAtEnd(input);
  await page.keyboard.type("zz");
  await expectOpen(input, content);
  await input.evaluate((node) => (node as HTMLElement).blur());
  await expect(touches).toHaveText("1");
  await frames(page);
  await expectOpen(input, content);
  await expect(input).toHaveValue("Greecezz");
  await expect(query).toHaveText("Greecezz");

  // Back in the input, Tab closes, reverts and touches.
  await input.focus();
  await page.keyboard.press("Tab");
  await expectClosed(input, content);
  await expect(input).toHaveValue("Greece");
  await expect(touches).toHaveText("2");

  // Script focus of another element closes like Tab.
  await caretAtEnd(input);
  await page.keyboard.type("zz");
  await expectOpen(input, content);
  await page.getByTestId("after").evaluate((node) => (node as HTMLElement).focus());
  await expectClosed(input, content);
  await expect(input).toHaveValue("Greece");
  await expect(query).toHaveText("Greece");
  await expect(touches).toHaveText("3");
  await expect(value).toHaveText("string:gr");
});

test("CB22: Combobox Content wider than its input near the right edge of a narrow viewport slides inside it; near the bottom it flips above; typing still filters with Content in place", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByTestId("edge-mount").evaluate((node) => (node as HTMLElement).click());

  const input = page.getByTestId("edge-input");
  const content = page.getByTestId("edge-content");
  const hosts = { content: "edge-content", anchor: "edge-input" };

  for (const side of ["block-end", "block-start"] as const) {
    if (side === "block-start") {
      await page.getByTestId("edge-near-bottom").evaluate((node) => (node as HTMLElement).click());
    }

    await input.focus();
    await page.getByTestId("edge-open").evaluate((node) => (node as HTMLElement).click());
    await expectOpen(input, content);
    await settled(page, "edge-input", "edge-content");

    let result = await geometry(page, side, "start", 4, hosts);

    await info.attach(`CB22-${side}`, {
      body: JSON.stringify(result, null, 2),
      contentType: "application/json",
    });
    // Neither alignment fits: start-aligned it crosses the right edge, end-aligned the left.
    expect(result.anchor.left + result.content.width).toBeGreaterThan(result.viewport.width);
    expect(result.anchor.right - result.content.width).toBeLessThan(0);
    expect(result.content.left).toBeGreaterThanOrEqual(-2);
    expect(result.content.right).toBeLessThanOrEqual(result.viewport.width + 2);
    await expect(content).toHaveAttribute("data-side", side);
    expect(placedSide(result.anchor, result.content, 4, result)).toBe(side);

    await page.keyboard.type("Al");
    await expect(page.getByTestId("edge-al")).toBeVisible();
    await expect(page.getByTestId("edge-at")).toHaveCount(0);
    await settled(page, "edge-input", "edge-content");
    result = await geometry(page, side, "start", 4, hosts);
    expect(result.content.left).toBeGreaterThanOrEqual(-2);
    expect(result.content.right).toBeLessThanOrEqual(result.viewport.width + 2);
    await expect(content).toHaveAttribute("data-side", side);
    expect(placedSide(result.anchor, result.content, 4, result)).toBe(side);
    await input.fill("");
    await page.keyboard.press("Escape");
    await expectClosed(input, content);
  }
});

test("CB23: Shift with ArrowDown, ArrowUp, PageDown or PageUp is the input's native text selection, closed and open: it opens nothing, moves no active option and isn't prevented", async ({
  page,
}, info) => {
  await fixture(page, "combobox", info);

  const { input, content, option, value, query } = countryParts(page);

  // The input's last non-modifier keydown and whether the Combobox prevented it, read once it
  // bubbled past the input.
  await input.evaluate((node: HTMLInputElement) => {
    node.ownerDocument.addEventListener("keydown", (event) => {
      if (event.target === node && !["Shift", "Alt"].includes(event.key)) {
        node.dataset["keydown"] = `${event.key} ${event.defaultPrevented}`;
      }
    });
  });

  const selection = () =>
    input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd]);

  async function press(key: string): Promise<void> {
    await input.evaluate((node: HTMLInputElement) => delete node.dataset["keydown"]);
    await page.keyboard.press(key);
    await expect(input).toHaveAttribute("data-keydown", `${key.split("+").at(-1)} false`);
  }

  async function at(caret: number): Promise<void> {
    await input.focus();
    await input.evaluate((node: HTMLInputElement, at) => node.setSelectionRange(at, at), caret);
  }

  for (const open of [false, true]) {
    await input.focus();

    if (open) {
      await page.keyboard.press("ArrowDown");
      await expectOpen(input, content);
      await expectActive(input, option("gr"), content);
    }

    const expectUnchanged = async () => {
      await frames(page);

      if (open) {
        await expectOpen(input, content);
        await expectActive(input, option("gr"), content);
      } else {
        await expectClosed(input, content);
      }
    };

    // The arrows extend the selection to the far end of the single line.
    await at(0);
    await press("Shift+ArrowDown");
    await expect.poll(selection).toEqual([0, 6]);
    await expectUnchanged();
    await at(6);
    await press("Shift+ArrowUp");
    await expect.poll(selection).toEqual([0, 6]);
    await expectUnchanged();

    // The page keys are the engine's: Firefox extends to the line's end or start, Chromium and
    // WebKit keep the caret.
    for (const [key, extended] of [
      ["Shift+PageDown", [3, 6]],
      ["Shift+PageUp", [0, 3]],
    ] as const) {
      await at(3);
      await press(key);
      expect([[3, 3], extended]).toContainEqual(await selection());
      await expectUnchanged();
    }

    // With Alt too: neither opens nor closes.
    await press(open ? "Alt+Shift+ArrowUp" : "Alt+Shift+ArrowDown");
    await expectUnchanged();

    await page.keyboard.press("Escape");
    await expectClosed(input, content);
  }

  await expect(input).toHaveValue("Greece");
  await expect(query).toHaveText("Greece");
  await expect(value).toHaveText("string:gr");
});

// CB24 onward: the multiple root and its chips, against the `combobox-multiple` fixture.

function countriesParts(page: Page) {
  return {
    input: page.getByTestId("input"),
    trigger: page.getByTestId("trigger"),
    list: page.getByTestId("list"),
    chips: page.getByTestId("chips"),
    chip: (code: string) => page.getByTestId(`chip-${code}`),
    remove: (code: string) => page.getByTestId(`remove-${code}`),
    option: (code: string) => page.getByTestId(`option-${code}`),
    outside: page.getByTestId("outside"),
    value: page.getByTestId("value"),
    query: page.getByTestId("query"),
    queryEvents: page.getByTestId("query-events"),
    valueOutputs: page.getByTestId("value-outputs"),
    touches: page.getByTestId("touches"),
    touched: page.getByTestId("touched"),
  };
}

function lettersParts(page: Page) {
  return {
    input: page.getByTestId("letter-input"),
    list: page.getByTestId("letter-list"),
    chips: page.getByTestId("letter-chips"),
    chip: (letter: string) => page.getByTestId(`letter-${letter}`),
    remove: (letter: string) => page.getByTestId(`remove-letter-${letter}`),
    option: (letter: string) => page.getByTestId(`letter-option-${letter}`),
    outside: page.getByTestId("letter-outside"),
    value: page.getByTestId("letter-value"),
    query: page.getByTestId("letter-query"),
    queryEvents: page.getByTestId("letter-query-events"),
    touches: page.getByTestId("letter-touches"),
  };
}

/** The caret's selection in `input`, as [start, end]. */
function caret(input: Locator): () => Promise<[number | null, number | null]> {
  return () => input.evaluate((node: HTMLInputElement) => [node.selectionStart, node.selectionEnd]);
}

/**
 * Records the focused element's test ID after each key and click, a microtask later, on the next
 * frame and at each change to `host`'s children, such as a chip's removal.
 */
async function sampleFocus(host: Locator): Promise<void> {
  await host.evaluate((element) => {
    const samples: string[] = [];
    const sample = (): void => {
      const active = document.activeElement;

      samples.push(active?.getAttribute("data-testid") ?? active?.localName ?? "none");
    };

    for (const type of ["keydown", "click"]) {
      document.addEventListener(type, () => {
        sample();
        queueMicrotask(sample);
        requestAnimationFrame(sample);
      });
    }

    new MutationObserver(sample).observe(element, { childList: true });
    Object.assign(window, { cbFocusSamples: samples });
  });
}

async function focusSamples(page: Page): Promise<string[]> {
  await frames(page);

  return page.evaluate(() => (window as unknown as { cbFocusSamples: string[] }).cbFocusSamples);
}

/** The Countries root's server HTML: closed, three countries chosen, rendered as chips. */
async function expectServerCountries(page: Page): Promise<void> {
  const { input, trigger, list, chips, chip, remove, option } = countriesParts(page);
  const listId = await list.getAttribute("id");

  expect(listId).toMatch(/\S/);
  await expect(chips).toHaveAttribute("role", "toolbar");
  await expect(chips).toHaveAttribute("aria-label", "Chosen countries");
  await expect(chips.locator('[data-testid^="chip-"]')).toHaveText([
    /Country 03/,
    /Country 02/,
    /Country 01/,
  ]);

  for (const code of ["c03", "c02", "c01"]) {
    await expect(chip(code)).toHaveAttribute("tabindex", "-1");
    await expect(chip(code)).not.toHaveAttribute("role", /.*/);
    await expect(chip(code)).not.toHaveAttribute("data-disabled", /.*/);
    await expect(remove(code)).toHaveAttribute("type", "button");
    await expect(remove(code)).toHaveAttribute("tabindex", "-1");
    await expect(remove(code)).not.toHaveAttribute("disabled", /.*/);
  }

  await expect(remove("c03")).toHaveAttribute("aria-label", "Remove Country 03");
  await expect(input).toHaveAttribute("role", "combobox");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(input).toHaveAttribute("aria-controls", listId ?? "");
  await expect(trigger).toHaveAttribute("tabindex", "-1");
  await expect(list).toHaveAttribute("role", "listbox");
  await expect(list).toHaveAttribute("aria-multiselectable", "true");
  await expect(list).toHaveAttribute("popover", "manual");
  await expect(list).toHaveAttribute("inert", "");

  for (const code of ["c01", "c02", "c03"]) {
    await expect(option(code)).toHaveAttribute("aria-selected", "true");
    await expect(option(code)).toHaveAttribute("data-selected", "");
  }

  await expect(option("c04")).toHaveAttribute("aria-selected", "false");
  await expect(option("c01")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("single-list")).not.toHaveAttribute("aria-multiselectable", /.*/);
}

test("CB24 H1 H2: under ogComboboxMultiple the server HTML has Chips as a static toolbar, its chips with tabindex -1, Remove buttons with tabindex -1, Content aria-multiselectable and the options' aria-selected from the array; hydration keeps the nodes and the single root's Content has no aria-multiselectable", async ({
  page,
}, info) => {
  // `fixture` also asserts that hydration kept every server node with a test ID.
  await fixture(page, "combobox-multiple", info, () => expectServerCountries(page));
  await expectServerCountries(page);

  const { input, list, value } = countriesParts(page);

  await expect(value).toHaveText("c03,c02,c01");
  await expect(page.getByTestId("state-value")).toHaveText("c03,c02,c01");
  await expect(page.getByRole("toolbar", { name: "Chosen countries" })).toHaveAttribute(
    "data-testid",
    "chips",
  );
  await input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(input, list);
  await expect(page.getByRole("listbox", { name: "Countries" })).toHaveAttribute(
    "aria-multiselectable",
    "true",
  );
});

test('CB25: Enter toggles the active option in and out, keeps the list open, clears a seeded query to "" and keeps the option active, revealed again without scrolling the page; Escape keeps ""; a choice from an empty query emits no queryChange; typing a label or emptying the input writes no value', async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);
  const pageScroll = await page.evaluate(() => window.scrollY);

  // An outside query write is the committed text a pick replaces with "".
  await script(page.getByTestId("write-query"));
  await expect(ui.input).toHaveValue("Saved search");
  await ui.input.focus();
  await ui.input.evaluate((node: HTMLInputElement) => node.select());
  await page.keyboard.type("Country 57");
  await expectOpen(ui.input, ui.list);
  await expect(ui.list.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c57"), ui.list);

  const id = await ui.option("c57").getAttribute("id");

  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("c03,c02,c01,c57");
  await expect(ui.chip("c57")).toHaveText(/Country 57/);
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
  await expect(ui.queryEvents).toHaveText(/"Country 57",""$/);
  await expectOpen(ui.input, ui.list);
  await expect(ui.list.getByRole("option")).toHaveCount(60);
  await expect(ui.option("c57")).toHaveAttribute("id", id ?? "");
  await expectActive(ui.input, ui.option("c57"), ui.list);
  await expect(ui.option("c57")).toHaveAttribute("aria-selected", "true");
  await expect(ui.input).toBeFocused();

  // The keyed option is scrolled into view inside the longer list; the page doesn't move.
  const reveal = (): Promise<{ scrolled: boolean; inView: boolean; page: number }> =>
    ui.list.evaluate((list, optionId) => {
      const option = document.getElementById(optionId ?? "");
      const bounds = list.getBoundingClientRect();
      const rect = option?.getBoundingClientRect();

      return {
        scrolled: list.scrollTop > 0,
        inView:
          rect !== undefined && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
        page: window.scrollY,
      };
    }, id);

  await expect.poll(reveal).toEqual({ scrolled: true, inView: true, page: pageScroll });

  // Enter again toggles it out; the query was already empty, so queryChange stays silent.
  const events = await ui.queryEvents.textContent();

  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.chip("c57")).toHaveCount(0);
  await expect(ui.option("c57")).toHaveAttribute("aria-selected", "false");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c57"), ui.list);
  await frames(page);
  await expect(ui.queryEvents).toHaveText(events ?? "");

  await page.keyboard.press("Escape");
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");

  // An option's exact label typed in never toggles it, and emptying the input writes no value.
  await page.keyboard.type("Country 04");
  await expectOpen(ui.input, ui.list);
  await frames(page);
  await empty(page, ui.input);
  await frames(page);
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.valueOutputs).toHaveText("2");
});

test("CB26: a click toggles its option and makes it active without scrolling while it is shown, also a click with no pointer move after a key highlighted another option; the list stays open and focus stays in the input; a disabled option's click writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c02"), ui.list);

  const scrollTop = await ui.list.evaluate((node) => node.scrollTop);

  // A click without the pointer, as a tap or a script delivers it: the clicked option is active.
  await script(ui.option("c04"));
  await expect(ui.value).toHaveText("c03,c02,c01,c04");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c04"), ui.list);
  await expect(ui.input).toBeFocused();
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(scrollTop);

  // A trusted click toggles out and keeps its highlight.
  await ui.option("c03").click();
  await expect(ui.value).toHaveText("c02,c01,c04");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c03"), ui.list);
  await expect(ui.input).toBeFocused();
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(scrollTop);

  // Country 01 is disabled: its click writes nothing and keeps the list open.
  await ui.option("c01").click({ force: true });
  await frames(page);
  await expect(ui.value).toHaveText("c02,c01,c04");
  await expectOpen(ui.input, ui.list);
  await expect(ui.valueOutputs).toHaveText("2");
});

test("CB27: ArrowDown and ArrowUp open on the first enabled selected option in DOM order, not in the value's order; an open arrow with nothing active starts there while it is shown; PageDown and PageUp with nothing active go to the ends", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  // The value is c03, c02, c01; c01 is disabled, so c02 is first.
  await ui.input.focus();

  for (const key of ["ArrowDown", "ArrowUp"]) {
    await page.keyboard.press(key);
    await expectOpen(ui.input, ui.list);
    await expectActive(ui.input, ui.option("c02"), ui.list);
    await page.keyboard.press("Escape");
    await expectClosed(ui.input, ui.list);
  }

  // Written as c10, c03: c03 comes first in the list.
  await script(page.getByTestId("write-value"));
  await expect(ui.chip("c10")).toBeVisible();
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c03"), ui.list);
  await page.keyboard.press("Escape");

  // Typing clears the active option; the next arrow starts from the shown selected one.
  await page.keyboard.type("Country 1");
  // The filtered options render before the key, so it moves through them, not stale ones.
  await expect(ui.list.locator('[role="option"]')).toHaveCount(10);
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
  await page.keyboard.press("ArrowUp");
  await expectActive(ui.input, ui.option("c10"), ui.list);
  await page.keyboard.press("Escape");
  await expectClosed(ui.input, ui.list);

  // The Trigger opens with nothing active; the page keys use the list's ends.
  await script(ui.trigger);
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
  await page.keyboard.press("PageDown");
  await expectActive(ui.input, ui.option("c02"), ui.list);
  await page.keyboard.press("Escape");
  // Closed first, so the reopen below isn't read from the first opening's attributes.
  await expectClosed(ui.input, ui.list);
  await script(ui.trigger);
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("PageUp");
  await expectActive(ui.input, ui.option("c60"), ui.list);
});

test("CB28: an outside value write renders its chips and the options' aria-selected and keeps the text; an outside query write becomes the committed text a close restores, and an equal write changes nothing", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await script(page.getByTestId("write-value"));
  await expect(ui.chips.locator('[data-testid^="chip-"]')).toHaveText([/Country 10/, /Country 03/]);
  await expect(ui.option("c10")).toHaveAttribute("aria-selected", "true");
  await expect(ui.option("c02")).toHaveAttribute("aria-selected", "false");
  await expect(ui.input).toHaveValue("");
  await expect(ui.valueOutputs).toHaveText("0");

  await script(page.getByTestId("write-query"));
  await expect(ui.input).toHaveValue("Saved search");
  await caretAtEnd(ui.input);
  await page.keyboard.type("es");
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("Escape");
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toHaveValue("Saved search");

  // Writing the same text again changes nothing: Escape after an edit still restores it.
  await script(page.getByTestId("write-query"));
  await caretAtEnd(ui.input);
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  await expect(ui.input).toHaveValue("Saved search");
  await expect(ui.query).toHaveText("Saved search");
  await expect(ui.value).toHaveText("c10,c03");
});

test("CB29: readonly keeps the list browsable and drops choices and removals, marks chips data-readonly and natively disables Remove; disabling closes the open list, disables the input and Remove, marks chips data-disabled, and the chip arrows still move", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await script(page.getByTestId("readonly"));
  await expect(ui.chip("c03")).toHaveAttribute("data-readonly", "");
  await expect(ui.remove("c03")).toBeDisabled();
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c03"), ui.list);
  await page.keyboard.press("Enter");
  await ui.option("c05").click();
  await frames(page);
  await expectOpen(ui.input, ui.list);
  await expect(ui.value).toHaveText("c03,c02,c01");

  // Backspace in the empty input reaches the last chip; its Delete removes nothing.
  await page.keyboard.press("Backspace");
  await expect(ui.chip("c01")).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await frames(page);
  await expect(ui.chip("c01")).toBeFocused();
  await expect(ui.value).toHaveText("c03,c02,c01");
  await script(page.getByTestId("readonly"));
  await expect(ui.remove("c03")).toBeEnabled();
  await expect(ui.chip("c03")).not.toHaveAttribute("data-readonly", /.*/);

  // Disabling while open closes the list.
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);
  await script(page.getByTestId("disabled"));
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toBeDisabled();
  await expect(ui.remove("c02")).toBeDisabled();
  await expect(ui.chip("c02")).toHaveAttribute("data-disabled", "");
  await ui.chip("c02").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c03")).toBeFocused();
  await page.keyboard.press("Delete");
  await frames(page);
  await expect(ui.chip("c03")).toBeFocused();
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.valueOutputs).toHaveText("0");
});

test("CB30: with [formField] on an array field a choice writes the array without touching, minLength(1) errors once the array empties and the field is touched, and focusBoundControl() focuses the input", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await script(page.getByTestId("focus"));
  await expect(ui.input).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c02"), ui.list);
  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("c03,c01");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c04"), ui.list);
  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("c03,c01,c04");
  await expect(ui.touched).toHaveText("false");
  await expect(ui.touches).toHaveText("0");

  await script(page.getByTestId("clear-value"));
  await expect(ui.chips.locator('[data-testid^="chip-"]')).toHaveCount(0);
  await expect(ui.chips).toHaveAttribute("role", "toolbar");
  await ui.outside.focus();
  await expect(ui.touched).toHaveText("true");
  await expect(page.getByTestId("error")).toHaveText("Choose a country");
  await expect(ui.input).toHaveAttribute("aria-invalid", "true");
});

/**
 * Dispatches an edit typing "x" into the Countries input when Angular attaches its `input`
 * listener, before the input's ngOnInit, so the input adopts it as a draft with the list closed,
 * as CB18 does; under incremental hydration a click on the block's Outside button hydrates it.
 */
async function countriesDraftBeforeInit(page: Page, info: TestInfo): Promise<void> {
  await page.addInitScript(() => {
    const add = EventTarget.prototype.addEventListener;
    const marked = window as unknown as { cb31Dispatched?: boolean };

    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      ...args: Parameters<EventTarget["addEventListener"]>
    ): void {
      add.apply(this, args);

      if (
        args[0] === "input" &&
        marked.cb31Dispatched === undefined &&
        this instanceof HTMLInputElement &&
        this.dataset["testid"] === "input"
      ) {
        marked.cb31Dispatched = true;
        this.value = `${this.value}x`;
        this.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "insertText", data: "x" }),
        );
      }
    };
  });

  const release = await bootstrapHeld(page, "/combobox-multiple", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (info.project.metadata.hydration === "incremental") {
    await page.getByTestId("outside").click();
  }

  await expect
    .poll(() => page.evaluate(() => (window as { cb31Dispatched?: boolean }).cb31Dispatched))
    .toBe(true);
}

test("CB31 H3: focus moving from the input into the chips, Remove buttons included, isn't touch and closes the list without a choice, also while it is closed, so a draft adopted before the input's ngOnInit reverts; focus leaving them for another element or for nothing touches once", async ({
  page,
}, info) => {
  await countriesDraftBeforeInit(page, info);

  const ui = countriesParts(page);

  // The adopted draft: the query, with the list closed and no session.
  await expect(ui.query).toHaveText("x");
  await expect(ui.input).toHaveValue("x");
  await expectClosed(ui.input, ui.list);
  await ui.input.focus();
  await ui.input.evaluate((node: HTMLInputElement) => node.setSelectionRange(0, 0));
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c01")).toBeFocused();
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
  await expectClosed(ui.input, ui.list);
  await expect(ui.touches).toHaveText("0");
  await expect(ui.touched).toHaveText("false");

  // An open typed search reverts the same way.
  await page.keyboard.press("ArrowRight");
  await expect(ui.input).toBeFocused();
  await page.keyboard.type("Country 5");
  await expectOpen(ui.input, ui.list);
  await ui.input.evaluate((node: HTMLInputElement) => node.setSelectionRange(0, 0));
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c01")).toBeFocused();
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
  await expect(ui.touches).toHaveText("0");
  await expect(ui.touched).toHaveText("false");

  // Chip to an outside element touches once.
  await ui.outside.focus();
  await expect(ui.touches).toHaveText("1");
  await expect(ui.touched).toHaveText("true");

  // Input, then its Remove by script, then outside: one touch, on the last move.
  await ui.input.focus();
  await ui.remove("c02").focus();
  await expect(ui.remove("c02")).toBeFocused();
  await expect(ui.touches).toHaveText("1");
  await ui.outside.focus();
  await expect(ui.touches).toHaveText("2");

  // A chip's script blur(), focus falling to nothing, touches.
  await ui.chip("c03").focus();
  await expect(ui.touches).toHaveText("2");
  await ui.chip("c03").evaluate((node) => (node as HTMLElement).blur());
  await expect(ui.touches).toHaveText("3");

  // The input to outside closes and touches, as under ogCombobox.
  await ui.input.focus();
  await page.keyboard.type("Country 4");
  await expectOpen(ui.input, ui.list);
  await ui.outside.focus();
  await expectClosed(ui.input, ui.list);
  await expect(ui.touches).toHaveText("4");
  await expect(ui.input).toHaveValue("");
});

test("CB32: Backspace in the empty input focuses the last chip without removing it, a held Backspace stops at the empty input, the arrow toward the chips at the caret's start enters them, the arrows walk them without wrapping and past the last chip return to the input at its start; modified keys and inputs without chips stay native", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await ui.input.focus();
  await page.keyboard.press("Backspace");
  await expect(ui.chip("c01")).toBeFocused();
  await expect(ui.value).toHaveText("c03,c02,c01");
  await page.keyboard.press("ArrowRight");
  await expect(ui.input).toBeFocused();

  // A held Backspace clearing a search: its repeats don't reach the chips.
  await page.evaluate(() => {
    const repeats: boolean[] = [];

    document.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && event.isTrusted) {
        repeats.push(event.repeat);
      }
    });
    Object.assign(window, { cbRepeats: repeats });
  });
  await page.keyboard.type("x");
  await page.keyboard.down("Backspace");
  await expect(ui.input).toHaveValue("");
  await page.keyboard.down("Backspace");
  await page.keyboard.down("Backspace");
  await page.keyboard.up("Backspace");
  expect(
    await page.evaluate(() => (window as unknown as { cbRepeats: boolean[] }).cbRepeats),
  ).toEqual([false, true, true]);
  await expect(ui.input).toBeFocused();
  await expect(ui.value).toHaveText("c03,c02,c01");

  // ArrowLeft enters only from a collapsed caret at the start of the text.
  await script(page.getByTestId("write-query"));
  await expect(ui.input).toHaveValue("Saved search");
  await ui.input.evaluate((node: HTMLInputElement) => node.setSelectionRange(1, 1));
  await page.keyboard.press("ArrowLeft");
  await expect(ui.input).toBeFocused();
  await expect.poll(caret(ui.input)).toEqual([0, 0]);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(ui.input).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c01")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c02")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c03")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("c03")).toBeFocused();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(ui.chip("c03")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("c01")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(ui.input).toBeFocused();
  await expect(ui.input).toHaveValue("Saved search");
  await expect.poll(caret(ui.input)).toEqual([0, 0]);

  // Without chips Backspace and ArrowLeft are the input's own.
  await script(page.getByTestId("clear-value"));
  await expect(ui.chip("c01")).toHaveCount(0);
  await empty(page, ui.input);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("ArrowLeft");
  await expect(ui.input).toBeFocused();
  await expect(ui.touches).toHaveText("0");
});

test("CB33: Backspace and Delete on a chip remove its value and move focus to the next chip, else the previous one, else the input, never to the body; a repeated key removes nothing more; Chips stays a toolbar without chips", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await ui.chip("c02").focus();
  await sampleFocus(ui.chips);
  await page.keyboard.down("Backspace");
  await expect(ui.chip("c02")).toHaveCount(0);
  await expect(ui.chip("c01")).toBeFocused();
  await page.keyboard.down("Backspace");
  await page.keyboard.up("Backspace");
  await expect(ui.value).toHaveText("c03,c01");
  await expect(ui.chip("c01")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(ui.chip("c01")).toHaveCount(0);
  await expect(ui.chip("c03")).toBeFocused();
  await expect(ui.value).toHaveText("c03");
  await page.keyboard.press("Backspace");
  await expect(ui.chip("c03")).toHaveCount(0);
  await expect(ui.input).toBeFocused();
  await expect(ui.value).toHaveText("");
  await expect(ui.valueOutputs).toHaveText("3");
  await expect(ui.chips).toHaveAttribute("role", "toolbar");

  const samples = await focusSamples(page);

  expect(samples.length).toBeGreaterThan(0);
  expect(samples.filter((sample) => sample === "body" || sample === "none")).toEqual([]);
  await expect(ui.touches).toHaveText("0");
});

test("CB34: a valueChange listener's direct write to the root's value during a removal moves focus to the chip left; its own focus move wins; an option it unmounts during a choice isn't left active", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  // Removing B also removes C: focus skips C for A.
  await page.getByTestId("reaction").selectOption("root-value");
  await ui.chip("B").focus();
  await sampleFocus(ui.chips);
  await page.keyboard.press("Delete");
  await expect(ui.value).toHaveText("A");
  await expect(ui.chip("C")).toHaveCount(0);
  await expect(ui.chip("A")).toBeFocused();

  const samples = await focusSamples(page);

  expect(samples).not.toContain("body");
  expect(samples).not.toContain("letter-C");

  // The listener moves focus itself: it stays there.
  await page.getByTestId("reaction").selectOption("focus-outside");
  await ui.chip("A").focus();
  await page.keyboard.press("Delete");
  await expect(ui.value).toHaveText("");
  await expect(ui.outside).toBeFocused();
});

test('CB34: a choice whose valueChange listener unmounts the options leaves nothing active; a pick after an outside query write clears it and Escape keeps ""', async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  await script(page.getByTestId("letter-seed"));
  await expect(ui.input).toHaveValue("seed");
  await page.getByTestId("reaction").selectOption("unregister-option");
  await ui.input.focus();
  await ui.input.evaluate((node: HTMLInputElement) => node.select());
  await page.keyboard.type("Ita");
  // The filtered options render before the key, so it moves through them, not stale ones.
  await expect(ui.list.locator('[role="option"]')).toHaveCount(1);
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("Italy"), ui.list);
  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("A,B,C,Italy");
  await expect(ui.option("Italy")).toHaveCount(0);
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
  await expectNoneActive(ui.input, ui.list);
  await page.keyboard.press("Escape");
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
});

test("CB35: Remove keeps focus where it is on a press and removes its chip's value on the click: focus returns to the input from the input or the removed chip's Remove, and stays on another chip or outside; no touch; a focused Remove's Space removes; a press while a filtered list is open closes it and reverts the search", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);
  const outsideInput = page.getByTestId("outside-input");

  // A press with focus on a surviving chip: the mousedown is prevented and focus stays.
  await ui.chip("A").focus();
  await page.evaluate(() => {
    const prevented: boolean[] = [];

    document.addEventListener("mousedown", (event) => prevented.push(event.defaultPrevented));
    Object.assign(window, { cbPrevented: prevented });
  });
  await ui.remove("B").click();
  await expect(ui.remove("B")).toHaveCount(0);
  await expect(ui.value).toHaveText("A,C");
  await expect(ui.chip("A")).toBeFocused();
  expect(
    await page.evaluate(() => (window as unknown as { cbPrevented: boolean[] }).cbPrevented),
  ).toEqual([true]);

  // Focus outside the Combobox stays outside.
  await outsideInput.focus();
  await ui.remove("C").click();
  await expect(ui.value).toHaveText("A");
  await expect(outsideInput).toBeFocused();

  // From the input it stays in the input.
  await ui.input.focus();
  await ui.remove("A").click();
  await expect(ui.value).toHaveText("");
  await expect(ui.input).toBeFocused();
  // One touch: the chip's focus leaving for the outside input.
  await expect(ui.touches).toHaveText("1");

  // Countries: a focused Remove's Space removes and focus goes to the input.
  const countries = countriesParts(page);

  await countries.remove("c02").focus();
  await page.keyboard.press("Delete");
  await frames(page);
  await expect(countries.value).toHaveText("c03,c02,c01");
  await page.keyboard.press("Space");
  await expect(countries.value).toHaveText("c03,c01");
  await expect(countries.input).toBeFocused();
  await expect(countries.touches).toHaveText("0");

  // With the filtered list open, the press is an outside press: it closes and reverts.
  await page.keyboard.type("Country 5");
  await expectOpen(countries.input, countries.list);
  await countries.remove("c03").click();
  await expect(countries.value).toHaveText("c01");
  await expectClosed(countries.input, countries.list);
  await expect(countries.input).toHaveValue("");
  await expect(countries.query).toHaveText("");
  await expect(countries.input).toBeFocused();
  await expect(countries.touches).toHaveText("0");
});

test("CB36: in right-to-left Chips on a left-to-right page ArrowRight enters the chips from the input's start and walks toward the first chip, and ArrowLeft walks back to the input", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  await script(page.getByTestId("rtl"));
  await expect(ui.chips).toHaveAttribute("dir", "rtl");
  await ui.input.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.input).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("C")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("B")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("A")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("A")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("C")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.input).toBeFocused();
  await expect.poll(caret(ui.input)).toEqual([0, 0]);
});

test("CB37: a chip's keys are its own only: Backspace in a nested Combobox inside a chip edits its text and a focused Remove's Delete does nothing, and the outer value stays", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);
  const nested = page.getByTestId("nested-input");

  await page.getByTestId("reaction").selectOption("nested");
  await expect(nested).toHaveValue("abc");
  await nested.focus();
  await nested.evaluate((node: HTMLInputElement) => node.setSelectionRange(3, 3));
  await page.keyboard.press("Backspace");
  await expect(nested).toHaveValue("ab");
  await expect(nested).toBeFocused();
  await nested.evaluate((node: HTMLInputElement) => node.setSelectionRange(0, 0));
  await page.keyboard.press("ArrowLeft");
  await expect(nested).toBeFocused();
  await ui.remove("B").focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await frames(page);
  await expect(ui.remove("B")).toBeFocused();
  await expect(ui.value).toHaveText("A,B,C");
});

test("CB38: Chips swapped for another under the same root works without an error, its keys and touch following the live Chips; the arrow past the last chip stays on it while the input is disabled or unmounted; the last removal without an input leaves focus to the browser", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  await script(page.getByTestId("swap"));
  await expect(ui.chips).toHaveCount(0);
  await ui.input.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("alternate-C")).toBeFocused();
  await expect(ui.touches).toHaveText("0");
  await ui.outside.focus();
  await expect(ui.touches).toHaveText("1");
  await script(page.getByTestId("swap"));
  await expect(ui.chips).toBeVisible();
  await ui.input.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(ui.chip("C")).toBeFocused();
  await ui.outside.focus();
  await expect(ui.touches).toHaveText("2");

  // Disabled input: the chip keeps focus; its removal is dropped with the root disabled.
  await ui.chip("C").focus();
  await script(page.getByTestId("letter-lock"));
  await expect(ui.input).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("C")).toBeFocused();
  await script(page.getByTestId("letter-lock"));
  await expect(ui.input).toBeEnabled();

  // Unmounted input: the arrow stays, and each removal falls back to a chip, then to nothing.
  await script(page.getByTestId("letter-hide-input"));
  await expect(ui.input).toHaveCount(0);
  await ui.chip("C").focus();
  await page.keyboard.press("ArrowRight");
  await expect(ui.chip("C")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(ui.chip("B")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(ui.chip("A")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(ui.value).toHaveText("");
  await expect(page.locator("body")).toBeFocused();
});

test("CB39 H2 H3: a Remove press and a chip's Delete made before hydration and replayed after it do nothing, and the next live click removes; under incremental hydration a press whose mousedown hydrates the block delivers a live click that removes", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const ui = countriesParts(page);
  const shell = page.locator("setup-readiness");
  const release = await bootstrapHeld(page, "/combobox-multiple", info);

  try {
    if (incremental) {
      release();
      await expect(shell).toHaveAttribute("data-shell-attached", "true");
    }

    await expect(ui.remove("c02")).toHaveAttribute("jsaction", /mousedown/);
    await ui.input.focus();
    // Both events queue before hydration handles the first.
    await ui.remove("c02").evaluate((button) => {
      for (const type of ["mousedown", "mouseup", "click"]) {
        button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
      }
    });
  } finally {
    release();
  }

  await expect(shell).toHaveAttribute("data-shell-attached", "true");

  // Eager replay marks the events REPLAY (101); incremental replay calls them with phase NONE.
  const phase = incremental ? 0 : 101;

  await expect(page.getByTestId("phases")).toHaveText(`mousedown:${phase},click:${phase}`);
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.input).toBeFocused();
  await ui.remove("c02").click();
  await expect(ui.value).toHaveText("c03,c01");
  await expect(ui.input).toBeFocused();
  await expect(ui.touches).toHaveText("0");
});

test("CB39 H2 H3: a trusted Remove press whose mousedown hydrates the dormant block delivers a live click that removes", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const ui = countriesParts(page);
  const phases = page.getByTestId("phases");
  const release = await bootstrapHeld(page, "/combobox-multiple", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (incremental) {
    await expect(ui.remove("c02")).toHaveAttribute("jsaction", /mousedown/);
  }

  await ui.remove("c02").scrollIntoViewIfNeeded();

  const bounds = await ui.remove("c02").boundingBox();

  expect(bounds).not.toBeNull();
  await page.mouse.move(
    (bounds?.x ?? 0) + (bounds?.width ?? 0) / 2,
    (bounds?.y ?? 0) + (bounds?.height ?? 0) / 2,
  );
  await page.mouse.down();

  try {
    if (incremental) {
      // The held press's mousedown hydrated the block and was replayed with phase NONE.
      await expect(phases).toHaveText("mousedown:0");
    }
  } finally {
    await page.mouse.up();
  }

  await expect(phases).toHaveText(/click:2$/);
  await expect(ui.value).toHaveText("c03,c01");
});

test("CB39 H2 H3: a chip's Delete and the input's Backspace made before hydration and replayed after it remove nothing and move no focus", async ({
  page,
}, info) => {
  const ui = countriesParts(page);
  const shell = page.locator("setup-readiness");
  const release = await bootstrapHeld(page, "/combobox-multiple", info);

  try {
    await ui.chip("c02").focus();
    await page.keyboard.press("Delete");
    await ui.input.focus();
    await page.keyboard.press("Backspace");
  } finally {
    release();
  }

  await expect(shell).toHaveAttribute("data-shell-attached", "true");
  // Angular removes the replay markers once it has replayed the queued events.
  await expect(ui.input).not.toHaveAttribute("jsaction", /.*/);
  await expect(ui.chip("c02")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.input).toBeFocused();

  // A live Backspace reaches the last chip once the block has hydrated; the replayed keys didn't.
  await expect(async () => {
    await ui.input.focus();
    await page.keyboard.press("Backspace");
    await expect(ui.chip("c01")).toBeFocused({ timeout: 500 });
  }).toPass();
  await expect(ui.value).toHaveText("c03,c02,c01");
});

test("CB26: a click choice drops a reveal an earlier key left pending in the same task: the clicked option is active and the list doesn't scroll to the key's target", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  // Without a value, ArrowUp with nothing active goes to Country 60, at the list's far end.
  await script(page.getByTestId("clear-value"));
  await expect(ui.chip("c03")).toHaveCount(0);
  await ui.input.focus();
  await script(ui.trigger);
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
  await frames(page);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(0);

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="input"]');
    const option = document.querySelector('[data-testid="option-c04"]');

    input?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
    );
    (option as HTMLElement | null)?.click();
  });
  await expect(ui.value).toHaveText("c04");
  await expectActive(ui.input, ui.option("c04"), ui.list);
  await frames(page);
  await frames(page);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(0);
  await expectActive(ui.input, ui.option("c04"), ui.list);
});

test("CB26: a click choice whose valueChange listener unmounts only the clicked option still drops a reveal an earlier key left pending in the same task: nothing is highlighted and nothing scrolls", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await script(page.getByTestId("clear-value"));
  await expect(ui.chip("c03")).toHaveCount(0);
  await script(page.getByTestId("unmount-on-choose"));
  await ui.input.focus();
  await script(ui.trigger);
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
  await frames(page);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(0);

  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="input"]');
    const option = document.querySelector('[data-testid="option-c04"]');

    input?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
    );
    (option as HTMLElement | null)?.click();
  });
  await expect(ui.value).toHaveText("c04");
  await expect(ui.option("c04")).toHaveCount(0);
  await expect(ui.option("c60")).toBeAttached();
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
  await frames(page);
  await frames(page);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(0);
});

test("CB26: a click choice whose valueChange listener disables the clicked option leaves no option highlighted, not the one a key highlighted before", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await script(page.getByTestId("lock-on-choose"));
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c02"), ui.list);
  await script(ui.option("c04"));
  await expect(ui.value).toHaveText("c03,c02,c01,c04");
  await expect(ui.option("c04")).toHaveAttribute("aria-disabled", "true");
  await expectOpen(ui.input, ui.list);
  await expectNoneActive(ui.input, ui.list);
});

test("CB27: after the keyed options are reordered, ArrowDown opens on the first enabled selected option in the new DOM order, not in registration order", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  // Reversed: Country 60 … 04, 03, 02, 01. Country 03 is the first selected in DOM order; in
  // registration order (01 disabled, then 02) it would be Country 02.
  await script(page.getByTestId("reverse"));
  await expect(ui.list.locator('[role="option"]').first()).toHaveText(/Country 60/);
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c03"), ui.list);
});

test("CB34: a choice from an empty query emits no queryChange; a query a valueChange listener writes to the root's model loses to the choice's clear", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  // From an empty query: the clear writes nothing new.
  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("A"), ui.list);
  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("B,C");
  await frames(page);
  await expect(ui.queryEvents).toHaveText("");

  // The listener writes "custom" during the toggle; the clear that follows wins.
  await page.getByTestId("reaction").selectOption("write-query");
  await ui.input.focus();
  await page.keyboard.type("Ita");
  // The filtered options render before the key, so it moves through them, not stale ones.
  await expect(ui.list.locator('[role="option"]')).toHaveCount(1);
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("Italy"), ui.list);
  await page.keyboard.press("Enter");
  await expect(ui.value).toHaveText("B,C,Italy");
  await expect(ui.input).toHaveValue("");
  await expect(ui.query).toHaveText("");
  await expect(ui.queryEvents).toHaveText(/"Ita","custom",""$/);
  await page.keyboard.press("Escape");
  await expectClosed(ui.input, ui.list);
  await expect(ui.input).toHaveValue("");
});

test("CB34: a Remove click whose valueChange listener moves focus keeps focus where the listener put it", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = lettersParts(page);

  await page.getByTestId("reaction").selectOption("focus-outside");
  await ui.input.focus();
  await ui.remove("B").click();
  await expect(ui.value).toHaveText("A");
  await expect(ui.outside).toBeFocused();
});

test("CB42: replaced root Options whose properties are getters keep their read timing: after switching records, the input follows the active record's disabled, shows and writes its query, opens by its open and chooses into its value, under ogCombobox and ogComboboxMultiple", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const single = page.getByTestId("record-input");
  const singleList = page.getByTestId("record-list");
  const multiple = page.getByTestId("records-input");
  const multipleList = page.getByTestId("records-list");
  const state = page.getByTestId("record-state");

  // Record A, single root: a choice writes A's value and query.
  await single.focus();
  await page.keyboard.type("Ap");
  await expect(state).toHaveText("active:a a:Ap//true b://false ma:/ mb:/");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(state).toHaveText("active:a a:Apple/Apple/false b://false ma:/ mb:/");

  // B starts disabled: both inputs follow it, and show B's empty queries.
  await script(page.getByTestId("record-switch"));
  await expect(single).toBeDisabled();
  await expect(multiple).toBeDisabled();
  await expect(single).toHaveValue("");

  // The composed Popover follows B's disabled too: each Trigger is disabled and opens nothing.
  for (const [trigger, list] of [
    ["record-trigger", "record-list"],
    ["records-trigger", "records-list"],
  ] as const) {
    await expect(page.getByTestId(trigger)).toBeDisabled();
    await script(page.getByTestId(trigger));
    await frames(page);
    await expect.poll(shown(page.getByTestId(list))).toBe(false);
  }

  await script(page.getByTestId("record-enable"));
  await expect(single).toBeEnabled();
  await expect(multiple).toBeEnabled();

  // Typing writes B's query, ArrowDown opens by B's open, Enter writes B's value.
  await single.focus();
  await page.keyboard.type("Ch");
  await expect(state).toHaveText("active:b a:Apple/Apple/false b:Ch//true ma:/ mb:/");
  await page.keyboard.press("ArrowDown");
  await expectOpen(single, singleList);
  await page.keyboard.press("Enter");
  await expect(state).toHaveText("active:b a:Apple/Apple/false b:Apple/Apple/false ma:/ mb:/");

  // Multiple root on B: typing and choosing write B's records only.
  await multiple.focus();
  await page.keyboard.type("Ba");
  await expect(state).toHaveText("active:b a:Apple/Apple/false b:Apple/Apple/false ma:/ mb:Ba/");
  await page.keyboard.press("ArrowDown");
  await expectOpen(multiple, multipleList);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("record-chip-Apple")).toBeVisible();
  await expect(state).toHaveText("active:b a:Apple/Apple/false b:Apple/Apple/false ma:/ mb:/Apple");

  // Back on A: A's query and A's empty array.
  await page.keyboard.press("Escape");
  await script(page.getByTestId("record-switch"));
  await expect(single).toHaveValue("Apple");
  await expect(page.getByTestId("record-chip-Apple")).toHaveCount(0);
  await multiple.focus();
  await page.keyboard.type("Ch");
  await expect(state).toHaveText(
    "active:a a:Apple/Apple/false b:Apple/Apple/false ma:Ch/ mb:/Apple",
  );
});

test("CB43 H3: a chip's keys before its ngOnInit, while it isn't registered, stay native: Delete and ArrowLeft dispatched when Angular attaches its keydown listener aren't prevented and change nothing", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const add = EventTarget.prototype.addEventListener;
    const marked = window as unknown as { cb43?: Record<string, boolean> };

    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      ...args: Parameters<EventTarget["addEventListener"]>
    ): void {
      add.apply(this, args);

      if (
        args[0] === "keydown" &&
        marked.cb43 === undefined &&
        this instanceof HTMLElement &&
        this.dataset["testid"] === "chip-c02"
      ) {
        const results: Record<string, boolean> = {};

        for (const key of ["Delete", "ArrowLeft"]) {
          const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });

          results[key] = this.dispatchEvent(event);
        }

        marked.cb43 = results;
      }
    };
  });

  const ui = countriesParts(page);
  const release = await bootstrapHeld(page, "/combobox-multiple", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

  if (info.project.metadata.hydration === "incremental") {
    await page.getByTestId("outside").click();
  }

  await expect
    .poll(() => page.evaluate(() => (window as { cb43?: Record<string, boolean> }).cb43))
    .toEqual({ Delete: true, ArrowLeft: true });
  await frames(page);
  await expect(ui.value).toHaveText("c03,c02,c01");
  await expect(ui.chip("c02")).toBeAttached();
});

/** Whether `option` lies inside `list`'s scrollport, within a pixel. */
function insideList(list: Locator, option: Locator): () => Promise<boolean> {
  return async () => {
    const id = await option.getAttribute("id");

    return list.evaluate((node, optionId) => {
      const row = document.getElementById(optionId ?? "");

      if (row === null) {
        return false;
      }

      const bounds = node.getBoundingClientRect();
      const rect = row.getBoundingClientRect();

      return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
    }, id);
  };
}

test("CB26: a click on the only match of a filtered search reveals it once the cleared query renders the whole list: the active option is inside Content's scrollport and the page doesn't scroll", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);
  const pageScroll = await page.evaluate(() => window.scrollY);

  await ui.input.focus();
  await page.keyboard.type("Country 57");
  await expectOpen(ui.input, ui.list);
  await expect(ui.list.locator('[role="option"]')).toHaveCount(1);
  await ui.option("c57").click();
  await expect(ui.value).toHaveText("c03,c02,c01,c57");
  await expect(ui.query).toHaveText("");
  await expect(ui.list.locator('[role="option"]')).toHaveCount(60);
  await expectOpen(ui.input, ui.list);
  await expectActive(ui.input, ui.option("c57"), ui.list);
  await expect.poll(insideList(ui.list, ui.option("c57"))).toBe(true);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(pageScroll);
});

test("CB26: a click on an option already shown in the unfiltered list toggles it, makes it active and scrolls nothing", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await ui.input.focus();
  await page.keyboard.press("ArrowDown");
  await expectOpen(ui.input, ui.list);

  // Country 12 sits in the middle of the scrollport once the list is scrolled by 200 px.
  await ui.list.evaluate((node) => {
    node.scrollTop = 200;
  });
  await frames(page);
  expect(await insideList(ui.list, ui.option("c12"))()).toBe(true);

  const scrollTop = await ui.list.evaluate((node) => node.scrollTop);

  await ui.option("c12").click();
  await expect(ui.value).toHaveText("c03,c02,c01,c12");
  await expectActive(ui.input, ui.option("c12"), ui.list);
  await frames(page);
  await frames(page);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(scrollTop);
});

test("CB26: a scripted click on an option while the list is closed toggles it but leaves no highlight: opening by the Trigger then has nothing active and the list isn't scrolled", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await expectClosed(ui.input, ui.list);

  // Content is mounted while closed, so a script can click an option; the choice still writes.
  await script(ui.option("c57"));
  await expect(ui.value).toHaveText("c03,c02,c01,c57");
  await expectClosed(ui.input, ui.list);

  // A Trigger opening highlights nothing (section 31), so nothing carried over from the click.
  await ui.trigger.click();
  await expectOpen(ui.input, ui.list);
  await frames(page);
  await frames(page);
  await expectNoneActive(ui.input, ui.list);
  expect(await ui.list.evaluate((node) => node.scrollTop)).toBe(0);
});

test("CB25: a held Enter in the open list toggles the active option once: its auto-repeated keydowns are prevented and do nothing", async ({
  page,
}, info) => {
  await fixture(page, "combobox-multiple", info);

  const ui = countriesParts(page);

  await page.evaluate(() => {
    const repeats: boolean[] = [];

    document.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.isTrusted) {
        repeats.push(event.repeat, event.defaultPrevented);
      }
    });
    Object.assign(window, { cbEnters: repeats });
  });
  await ui.input.focus();
  await page.keyboard.type("Country 1");
  // The filtered options render before the key, so it moves through them, not stale ones.
  await expect(ui.list.locator('[role="option"]')).toHaveCount(10);
  await expectOpen(ui.input, ui.list);
  await page.keyboard.press("ArrowDown");
  await expectActive(ui.input, ui.option("c10"), ui.list);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await frames(page);

  // [repeat, defaultPrevented] for each keydown: every one is prevented.
  expect(
    await page.evaluate(() => (window as unknown as { cbEnters: boolean[] }).cbEnters),
  ).toEqual([false, true, true, true, true, true]);
  await expect(ui.value).toHaveText("c03,c02,c01,c10");
  await expect(ui.valueOutputs).toHaveText("1");
  await expectOpen(ui.input, ui.list);
});
