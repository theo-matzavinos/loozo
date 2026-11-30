import type { Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import {
  assertReferences,
  bootstrapHeld,
  fixture,
  stopRetentionObservation,
} from "./observation.js";

// Checkbox group (section 45, CG). CG1's Node half is ssr-checks.mjs; its package, type and
// documentation half is the P/D gates.

type Attributes = Record<string, string | null>;

type Flag =
  | "secondLabel"
  | "locked"
  | "frozen"
  | "hideOlive"
  | "redirectOlive"
  | "returnOlive"
  | "pepperFocusable"
  | "plainDisabled"
  | "bareLocked"
  | "lockX"
  | "lockY"
  | "lockZ"
  | "locksDisabled"
  | "basil"
  | "misuse"
  | "secondControl";

type Seeded = "plain" | "locks" | "alias" | "dynamic" | "later";

interface DynamicItem {
  readonly key: string;
  readonly value: string;
  readonly id: string;
  readonly disabled: boolean;
}

/** The fixture as `window.checkboxGroupFixture` exposes it; only the members the cases call. */
interface CheckboxGroupFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  readonly toppingsForm: { toppings(): { focusBoundControl(): void } };
  seed(section: Seeded, value: readonly string[]): void;
  seedToppings(value: readonly string[]): void;
  setItems(items: readonly DynamicItem[]): void;
}

interface CheckboxGroupWindow {
  readonly checkboxGroupFixture: CheckboxGroupFixture;
}

const names = [
  "id",
  "role",
  "type",
  "aria-checked",
  "data-checked",
  "data-mixed",
  "disabled",
  "aria-disabled",
  "data-disabled",
  "aria-controls",
  "aria-labelledby",
  "aria-describedby",
  "aria-invalid",
  "aria-readonly",
  "aria-required",
];

/** Every attribute a group part binds or must not bind, null when absent. */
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

async function idOf(page: Page, testId: string): Promise<string> {
  const id = await out(page, testId).getAttribute("id");

  expect(id, testId).toMatch(/\S/);

  return id ?? "";
}

async function flag(page: Page, name: Flag, value: boolean): Promise<void> {
  await page.evaluate(
    ([name, value]) => {
      (window as unknown as CheckboxGroupWindow).checkboxGroupFixture.flags[name].set(value);
    },
    [name, value] as const,
  );
}

/** An external write of a frozen copy of `value`. */
async function seed(page: Page, section: Seeded, value: readonly string[]): Promise<void> {
  await page.evaluate(
    ([section, value]) => {
      (window as unknown as CheckboxGroupWindow).checkboxGroupFixture.seed(section, value);
    },
    [section, value] as const,
  );
}

async function seedToppings(page: Page, value: readonly string[]): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as CheckboxGroupWindow).checkboxGroupFixture.seedToppings(value);
  }, value);
}

async function setItems(page: Page, items: readonly DynamicItem[]): Promise<void> {
  await page.evaluate((items) => {
    (window as unknown as CheckboxGroupWindow).checkboxGroupFixture.setItems(items);
  }, items);
}

function item(key: string, overrides: Partial<DynamicItem> = {}): DynamicItem {
  return { key, value: key, id: `dynamic-${key}`, disabled: false, ...overrides };
}

/** The section's value as the fixture prints it (`none` or comma-separated) and its user writes. */
async function expectValue(
  page: Page,
  section: string,
  value: string,
  writes?: number,
): Promise<void> {
  await expect(out(page, `${section}-value`)).toHaveText(value);

  if (writes !== undefined) {
    await expect(out(page, `${section}-writes`)).toHaveText(String(writes));
  }
}

/** `aria-checked` with its matching marker, and no other. */
async function expectChecked(locator: Locator, state: "true" | "false" | "mixed"): Promise<void> {
  await expect(locator).toHaveAttribute("aria-checked", state);

  const isChecked = state === "true";
  const isMixed = state === "mixed";

  if (isChecked) {
    await expect(locator).toHaveAttribute("data-checked", "");
  } else {
    await expect(locator).not.toHaveAttribute("data-checked");
  }

  if (isMixed) {
    await expect(locator).toHaveAttribute("data-mixed", "");
  } else {
    await expect(locator).not.toHaveAttribute("data-mixed");
  }
}

/** Focusable but disabled: `aria-disabled` and `data-disabled` without native `disabled`. */
async function expectFocusableDisabled(locator: Locator): Promise<void> {
  await expect(locator).toHaveAttribute("aria-disabled", "true");
  await expect(locator).toHaveAttribute("data-disabled", "");
  await expect(locator).not.toHaveAttribute("disabled");
}

async function expectEnabled(locator: Locator): Promise<void> {
  await expect(locator).toBeEnabled();
  await expect(locator).not.toHaveAttribute("aria-disabled");
  await expect(locator).not.toHaveAttribute("data-disabled");
}

/** A trusted click at the center: Playwright's click() waits for an `aria-disabled` element. */
async function clickCenter(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();

  const box = await locator.boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.click(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
}

/**
 * A trusted click on a wrapping label's text, at its far end, away from the checkbox it wraps, so
 * only the label's activation can reach the checkbox.
 */
async function clickLabelText(page: Page, text: string): Promise<void> {
  const label = page.getByText(text, { exact: true });
  const box = await label.boundingBox();

  expect(box).not.toBeNull();
  await label.click({ position: { x: (box?.width ?? 0) - 2, y: (box?.height ?? 0) / 2 } });
}

/**
 * Opens the checkbox group route and clicks before it hydrates: under eager hydration while the
 * main bundle is held, once Angular's early event contract listens for body clicks; under
 * incremental hydration once the shell runs, holding the fixture's deferred chunk, so the block's
 * queue replays it. `server` runs against the server-rendered HTML before the click and again
 * before release.
 */
async function clickBeforeHydration(
  page: Page,
  info: TestInfo,
  control: Locator,
  server: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/checkbox-group", info);
  let releaseChunk = () => {};

  try {
    await server();

    if (!incremental) {
      await expect
        .poll(() =>
          page.evaluate(() =>
            window.acceptanceObservation.registrations.some(
              (registration) => registration.type === "click" && registration.target === "body",
            ),
          ),
        )
        .toBe(true);
      await control.click();
      await server();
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

        if (source.includes("Attach checkbox group behavior")) {
          held = true;
          await gate;
        }

        await route.fulfill({ response });
      },
    );
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
    await control.click();
    await expect.poll(() => held).toBe(true);
    await server();
    releaseChunk();
  } finally {
    release();
    releaseChunk();
  }
}

const serverParts = [
  "toppings",
  "toppings-parent",
  "toppings-olive",
  "toppings-mushroom",
  "toppings-pepper",
  "plain",
  "plain-parent",
  "plain-a",
  "plain-b",
  "plain-c",
  "plain-d",
  "later-parent",
  "later-olive",
  "later-mushroom",
];

test("CG1 server HTML carries the root's role and Field IDs only, every part's Checkbox semantics and a Parent complete over members registered after it, and eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  let labelId: string | null = null;
  let descriptionId: string | null = null;

  await fixture(page, "checkbox-group", info, async () => {
    for (const id of serverParts) {
      server[id] = await attributes(out(page, id));
    }

    labelId = await out(page, "toppings-label").getAttribute("id");
    descriptionId = await out(page, "toppings-description").getAttribute("id");
  });

  expect(labelId).toMatch(/\S/);
  expect(descriptionId).toMatch(/\S/);
  expect(server["toppings"]).toMatchObject({
    role: "group",
    "aria-labelledby": labelId,
    "aria-describedby": descriptionId,
    "aria-invalid": null,
    "aria-readonly": null,
    "aria-required": null,
    "data-disabled": null,
    disabled: null,
  });

  const memberIds: string[] = [];

  for (const value of ["olive", "mushroom", "pepper"]) {
    const member = server[`toppings-${value}`];

    expect(member, value).toMatchObject({
      role: "checkbox",
      type: "button",
      "aria-invalid": null,
      "aria-readonly": null,
      "aria-required": null,
    });
    expect(member.id, value).toMatch(/\S/);
    memberIds.push(member.id ?? "");
  }

  expect(new Set(memberIds).size).toBe(3);
  expect(server["toppings-parent"]).toMatchObject({
    role: "checkbox",
    type: "button",
    "aria-checked": "mixed",
    "data-mixed": "",
    "data-checked": null,
    disabled: null,
    "aria-disabled": null,
    "data-disabled": null,
    "aria-controls": memberIds.join(" "),
    "aria-describedby": null,
    "aria-invalid": null,
    "aria-readonly": null,
  });
  expect(server["toppings-olive"]).toMatchObject({
    "aria-checked": "true",
    "data-checked": "",
    "aria-describedby": null,
  });
  // A member's own aria-describedby is its static value; the Field's IDs describe only the root.
  expect(server["toppings-mushroom"]).toMatchObject({
    "aria-checked": "false",
    "data-checked": null,
    "aria-describedby": "mushroom-note",
  });
  expect(server["toppings-pepper"]).toMatchObject({
    "aria-checked": "false",
    disabled: "",
    "aria-disabled": "true",
    "data-disabled": "",
  });
  expect(server["plain"]).toMatchObject({ role: "group", "aria-labelledby": null });
  expect(server["plain-parent"]).toMatchObject({
    id: "plain-parent",
    "aria-checked": "mixed",
    "aria-controls": [
      server["plain-a"].id,
      "plain-b",
      await idOf(page, "plain-e"),
      server["plain-c"].id,
      server["plain-d"].id,
    ].join(" "),
  });
  // Outside a Field each part keeps its authored form ARIA.
  expect(server["plain-a"]).toMatchObject({
    "aria-checked": "true",
    "aria-invalid": "spelling",
    "aria-readonly": "false",
  });
  expect(server["plain-b"]).toMatchObject({ id: "plain-b", "aria-checked": "false" });
  expect(server["plain-d"]).toMatchObject({
    disabled: null,
    "aria-disabled": "true",
    "data-disabled": "",
  });
  // Mushroom is in a child component after the Parent and Olive.
  expect(server["later-parent"]).toMatchObject({
    "aria-checked": "mixed",
    disabled: null,
    "aria-controls": `${server["later-olive"].id} ${server["later-mushroom"].id}`,
  });
  expect(server["later-olive"]["aria-checked"]).toBe("true");
  expect(server["later-mushroom"]["aria-checked"]).toBe("false");

  // `fixture` already proved the saved nodes were kept; their attributes are unchanged too.
  for (const id of serverParts) {
    expect(await attributes(out(page, id)), id).toEqual(server[id]);
  }

  await expect(out(page, "toppings")).toHaveRole("group");
  await expect(out(page, "toppings")).toHaveAccessibleName("Toppings");
  await expect(out(page, "toppings")).toHaveAccessibleDescription("Pick at least one.");
  await expect(out(page, "toppings-parent")).toHaveAccessibleName("All available toppings");
  await expect(out(page, "toppings-olive")).toHaveAccessibleName("Olives");
  await expect(out(page, "toppings-mushroom")).toHaveAccessibleDescription("Foraged this morning.");
  await expect(out(page, "plain")).toHaveAccessibleName("Plain choices");
  await expect(out(page, "plain-parent")).toHaveAccessibleName("Every plain choice");
  await expect(out(page, "plain-b")).toHaveAccessibleName("Choice B");
  await expectValue(page, "toppings", "olive", 0);
  await expectValue(page, "plain", "a", 0);
});

test("CG2 a member checks and unchecks its value once per click, Space and click on its wrapping label or its label for, Enter does nothing, and a disabled, focusable disabled or group-disabled member writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const b = out(page, "plain-b");
  const d = out(page, "plain-d");

  await b.click();
  await expectValue(page, "plain", "a,b", 1);
  await expectChecked(b, "true");
  await expect(b).toBeFocused();
  await page.keyboard.press("Space");
  await expectValue(page, "plain", "a", 2);
  await expectChecked(b, "false");
  await page.keyboard.press("Enter");
  await expectValue(page, "plain", "a", 2);
  await expectChecked(b, "false");

  // Its `<label for>`, then the wrapping labels of Choice E and Choice A.
  await out(page, "plain-b-label").click();
  await expectValue(page, "plain", "a,b", 3);
  await clickLabelText(page, "Choice E");
  await expectValue(page, "plain", "a,b,e", 4);
  await expectChecked(out(page, "plain-e"), "true");
  await clickLabelText(page, "Choice A");
  await expectValue(page, "plain", "b,e", 5);
  await expectChecked(out(page, "plain-a"), "false");

  // Natively disabled: its label click reaches nothing.
  // Playwright waits for a label's disabled control to be enabled; `force` still clicks it.
  await page.getByText("Choice C", { exact: true }).click({ force: true });
  await expect(out(page, "plain-c")).toBeDisabled();
  await expectChecked(out(page, "plain-c"), "false");

  // Focusable disabled: its own click listener runs, but nothing is written and it stays focused.
  await expectFocusableDisabled(d);
  await clickCenter(page, d);
  await expect(out(page, "plain-d-clicks")).toHaveText("1");
  await d.focus();
  await page.keyboard.press("Space");
  await page.getByText("Choice D", { exact: true }).click({ force: true });
  await expect(d).toBeFocused();
  await expectChecked(d, "false");
  await expectValue(page, "plain", "b,e", 5);

  // The group's disabled policy disables every member and the Parent.
  await flag(page, "plainDisabled", true);

  for (const testId of ["plain-parent", "plain-a", "plain-b", "plain-e"]) {
    await expect(out(page, testId), testId).toBeDisabled();
    await expect(out(page, testId), testId).toHaveAttribute("data-disabled", "");
  }

  await expectFocusableDisabled(d);
  await page.getByText("Choice A", { exact: true }).click({ force: true });
  await clickCenter(page, d);
  await expectValue(page, "plain", "b,e", 5);
  await flag(page, "plainDisabled", false);
  await expectEnabled(out(page, "plain-a"));
  await clickLabelText(page, "Choice A");
  await expectValue(page, "plain", "b,e,a", 6);
});

test("CG3 the Parent cycles unchecked, checked, unchecked and mixed to checked by click and Space with one write each, Enter does nothing, and checking appends the missing values in DOM order after a keyed reorder", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const parent = out(page, "dynamic-parent");

  await expectChecked(parent, "false");
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-p dynamic-q dynamic-r");
  await parent.click();
  await expectValue(page, "dynamic", "p,q,r", 1);
  await expectChecked(parent, "true");

  for (const key of ["p", "q", "r"]) {
    await expectChecked(out(page, `dynamic-${key}`), "true");
  }

  await parent.click();
  await expectValue(page, "dynamic", "none", 2);
  await expectChecked(parent, "false");

  await out(page, "dynamic-q").click();
  await expectValue(page, "dynamic", "q", 3);
  await expectChecked(parent, "mixed");
  await parent.focus();
  await page.keyboard.press("Space");
  await expectValue(page, "dynamic", "q,p,r", 4);
  await expectChecked(parent, "true");
  await page.keyboard.press("Enter");
  await expectValue(page, "dynamic", "q,p,r", 4);
  await page.keyboard.press("Space");
  await expectValue(page, "dynamic", "none", 5);
  await expectChecked(parent, "false");

  // Reversed by key: the same member views move, so registration order stays.
  await setItems(page, [item("r"), item("q"), item("p")]);
  await expect
    .poll(() =>
      out(page, "dynamic").evaluate((group) => {
        const ids: string[] = [];

        for (const button of group.querySelectorAll('button[id^="dynamic-"]')) {
          ids.push(button.id);
        }

        return ids;
      }),
    )
    .toEqual(["dynamic-r", "dynamic-q", "dynamic-p"]);
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-p dynamic-q dynamic-r");
  await parent.click();
  await expectValue(page, "dynamic", "r,q,p", 6);
  await expectChecked(parent, "true");
});

test("CG4 the Parent shows and changes only the members whose value no disabled member has: unchecked and checked disabled members stay, a value shared with a disabled member is locked, and with every member disabled it is disabled, writes nothing and summarizes them all", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const parent = out(page, "locks-parent");
  const z = out(page, "locks-z");

  // Z, disabled, unchecked: the Parent is checked once X and Y are.
  await expectChecked(parent, "false");
  await expectEnabled(parent);
  await expect(parent).toHaveAttribute(
    "aria-controls",
    `${await idOf(page, "locks-x")} ${await idOf(page, "locks-y")} ${await idOf(page, "locks-z")}`,
  );
  await parent.click();
  await expectValue(page, "locks", "x,y", 1);
  await expectChecked(parent, "true");
  await expectChecked(z, "false");
  await parent.click();
  await expectValue(page, "locks", "none", 2);
  await expectChecked(parent, "false");

  // Z, disabled, checked: the Parent leaves it in place.
  await seed(page, "locks", ["z"]);
  await expectChecked(z, "true");
  await expectChecked(parent, "false");
  await parent.click();
  await expectValue(page, "locks", "z,x,y", 3);
  await expectChecked(parent, "true");
  await parent.click();
  await expectValue(page, "locks", "z", 4);
  await expectChecked(parent, "false");
  await expectChecked(z, "true");

  // X is the last enabled member, checked; once it is disabled too, the Parent is disabled and
  // summarizes every member: X of X, Y, Z is mixed.
  await seed(page, "locks", ["x"]);
  await flag(page, "lockY", true);
  await expectChecked(parent, "true");
  await flag(page, "lockX", true);
  await expectFocusableDisabled(parent);
  await expectChecked(parent, "mixed");
  await clickCenter(page, parent);
  await expect(parent).toBeFocused();
  await page.keyboard.press("Space");
  await expectValue(page, "locks", "x", 4);
  await expectChecked(parent, "mixed");

  // Every member enabled again: the Parent is enabled over all three.
  await flag(page, "lockX", false);
  await flag(page, "lockY", false);
  await flag(page, "lockZ", false);
  await expectEnabled(parent);
  await expectChecked(parent, "mixed");
  await parent.click();
  await expectValue(page, "locks", "x,y,z", 5);
  await expectChecked(parent, "true");

  // The group disabled: every member disabled, the Parent's summary follows external writes.
  await flag(page, "locksDisabled", true);
  await expectFocusableDisabled(parent);
  await expectChecked(parent, "true");
  await seed(page, "locks", ["y"]);
  await expectChecked(parent, "mixed");
  await clickCenter(page, parent);
  await expectValue(page, "locks", "y", 5);
  await flag(page, "locksDisabled", false);
  await expectEnabled(parent);

  // Aliases: the enabled Olive shares its value with a disabled one.
  const aliasParent = out(page, "alias-parent");
  const olive = out(page, "alias-olive");
  const locked = out(page, "alias-olive-locked");

  await expectFocusableDisabled(aliasParent);
  await expectChecked(aliasParent, "false");
  await clickCenter(page, aliasParent);
  await expectValue(page, "alias", "none", 0);
  await olive.click();
  await expectValue(page, "alias", "olive", 1);
  await expectChecked(locked, "true");
  await expectChecked(aliasParent, "true");
  await expectFocusableDisabled(aliasParent);
  // The enabled member's own request removes the shared value, unchecking its disabled alias.
  await olive.click();
  await expectValue(page, "alias", "none", 2);
  await expectChecked(locked, "false");

  // With a distinct Basil the Parent changes Basil only.
  await flag(page, "basil", true);
  await expectEnabled(aliasParent);
  await expectChecked(aliasParent, "false");
  await aliasParent.click();
  await expectValue(page, "alias", "basil", 3);
  await expectChecked(aliasParent, "true");
  await expectChecked(olive, "false");
  await seed(page, "alias", ["olive"]);
  await expectChecked(aliasParent, "false");
  await aliasParent.click();
  await expectValue(page, "alias", "olive,basil", 4);
  await aliasParent.click();
  await expectValue(page, "alias", "olive", 5);
  await expectChecked(locked, "true");
});

test("CG5 member and Parent writes keep values no member has in place, a member removes every duplicate of its value, external writes are kept as written and never move focus, and no array is mutated", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const parent = out(page, "dynamic-parent");

  await seed(page, "dynamic", ["unknown"]);
  await expectValue(page, "dynamic", "unknown", 0);
  await expectChecked(parent, "false");
  await out(page, "dynamic-p").click();
  await expectValue(page, "dynamic", "unknown,p", 1);
  await expectChecked(parent, "mixed");
  await parent.click();
  await expectValue(page, "dynamic", "unknown,p,q,r", 2);
  await parent.click();
  await expectValue(page, "dynamic", "unknown", 3);

  // Duplicates and order are kept as written, not normalized.
  await seed(page, "dynamic", ["q", "p", "q"]);
  await expectValue(page, "dynamic", "q,p,q", 3);
  await expectChecked(out(page, "dynamic-q"), "true");
  await expectChecked(parent, "mixed");
  await out(page, "dynamic-q").click();
  await expectValue(page, "dynamic", "p", 4);
  await expectChecked(out(page, "dynamic-q"), "false");

  // An external write while a member has focus leaves focus there.
  await out(page, "dynamic-r").focus();
  await seed(page, "dynamic", ["r"]);
  await expectChecked(out(page, "dynamic-r"), "true");
  await expectChecked(out(page, "dynamic-p"), "false");
  await expect(out(page, "dynamic-r")).toBeFocused();
  await seed(page, "dynamic", []);
  await expect(out(page, "dynamic-r")).toBeFocused();
  await expectValue(page, "dynamic", "none", 4);

  // Every seeded and every written array is frozen: an in-place write would have thrown, and the
  // contract fixture fails on any page error.
  expect(
    await page.evaluate(() => {
      const fixture = (
        window as unknown as {
          checkboxGroupFixture: { values: Record<string, () => readonly string[]> };
        }
      ).checkboxGroupFixture;

      return Object.isFrozen(fixture.values["dynamic"]?.());
    }),
  ).toBe(true);
});

test("CG6 members mounted, unmounted and changed in place join the Parent's aria-controls, display and next write; removing a checked member keeps its value; with no member the Parent is disabled", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const parent = out(page, "dynamic-parent");

  await setItems(page, []);
  await expect(parent).toBeDisabled();
  await expect(parent).toHaveAttribute("data-disabled", "");
  await expect(parent).not.toHaveAttribute("aria-controls");
  await expectChecked(parent, "false");

  await setItems(page, [item("p"), item("q")]);
  await expectEnabled(parent);
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-p dynamic-q");
  await seed(page, "dynamic", ["p"]);
  await expectChecked(parent, "mixed");

  // Removing checked P keeps its value: the group never prunes.
  await setItems(page, [item("q")]);
  await expect(out(page, "dynamic-p")).toHaveCount(0);
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-q");
  await expectChecked(parent, "false");
  await expectValue(page, "dynamic", "p", 0);
  await parent.click();
  await expectValue(page, "dynamic", "p,q", 1);
  await expectChecked(parent, "true");

  // Q's value changes in place: it is no longer checked, and the Parent adds the new value.
  await setItems(page, [item("q", { value: "q2" })]);
  await expectChecked(out(page, "dynamic-q"), "false");
  await expectChecked(parent, "false");
  await parent.click();
  await expectValue(page, "dynamic", "p,q,q2", 2);

  // Its ID changes in place.
  await setItems(page, [item("q", { value: "q2", id: "dynamic-q-renamed" })]);
  await expect(out(page, "dynamic-q")).toHaveAttribute("id", "dynamic-q-renamed");
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-q-renamed");

  // It becomes disabled in place while R mounts: the Parent changes R only.
  await setItems(page, [
    item("q", { value: "q2", id: "dynamic-q-renamed", disabled: true }),
    item("r"),
  ]);
  await expect(out(page, "dynamic-q")).toBeDisabled();
  await expect(parent).toHaveAttribute("aria-controls", "dynamic-q-renamed dynamic-r");
  await expectChecked(parent, "false");
  await parent.click();
  await expectValue(page, "dynamic", "p,q,q2,r", 3);
  await expectChecked(parent, "true");
  await parent.click();
  await expectValue(page, "dynamic", "p,q,q2", 4);
  await expectChecked(out(page, "dynamic-q"), "true");
});

test("CG7 [formField] binds the array both ways, its disabled() rule disables every part, readonly() blocks members and the Parent, only leaving the group touches it, and focusBoundControl() focuses the first member that takes focus", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const group = out(page, "toppings");
  const parent = out(page, "toppings-parent");
  const olive = out(page, "toppings-olive");
  const mushroom = out(page, "toppings-mushroom");
  const pepper = out(page, "toppings-pepper");
  const touched = out(page, "toppings-touched");

  // Writes go to the model; Tab and Shift+Tab between parts don't touch, leaving the group does.
  await mushroom.click();
  await expectValue(page, "toppings", "olive,mushroom", 1);
  await expectChecked(parent, "true");
  await mushroom.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(olive).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(parent).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(mushroom).toBeFocused();
  await expect(touched).toHaveText("false");
  await page.keyboard.press("Tab");
  await expect(out(page, "toppings-submit")).toBeFocused();
  await expect(touched).toHaveText("true");

  // A model write is authoritative.
  await seedToppings(page, ["pepper"]);
  await expectValue(page, "toppings", "pepper", 1);
  await expectChecked(olive, "false");
  await expectChecked(pepper, "true");
  await expectChecked(parent, "false");

  // readonly(): every part says so and nothing writes.
  await flag(page, "locked", true);

  for (const part of [parent, olive, mushroom, pepper]) {
    await expect(part).toHaveAttribute("aria-readonly", "true");
  }

  await olive.click();
  await parent.click();
  await mushroom.focus();
  await page.keyboard.press("Space");
  await expectValue(page, "toppings", "pepper", 1);
  await expectChecked(olive, "false");
  await expectChecked(parent, "false");
  await flag(page, "locked", false);
  await expect(olive).not.toHaveAttribute("aria-readonly");
  await olive.click();
  await expectValue(page, "toppings", "pepper,olive", 2);

  // disabled(): every part is disabled; the root binds no data-disabled.
  await flag(page, "frozen", true);

  for (const part of [parent, olive, mushroom, pepper]) {
    await expect(part).toBeDisabled();
    await expect(part).toHaveAttribute("data-disabled", "");
  }

  await expect(group).not.toHaveAttribute("data-disabled");
  await flag(page, "frozen", false);
  await expectEnabled(parent);
  await expectEnabled(olive);

  // focusBoundControl(): the first enabled member in DOM order, never the Parent.
  await out(page, "toppings-focus").click();
  await expect(olive).toBeFocused();
  // Again while Olive has focus: it keeps it.
  await page.evaluate(() => {
    const control = (window as unknown as CheckboxGroupWindow).checkboxGroupFixture.toppingsForm;

    control.toppings().focusBoundControl();
    control.toppings().focusBoundControl();
  });
  await expect(olive).toBeFocused();

  // A hidden first member is passed over.
  await flag(page, "hideOlive", true);
  await out(page, "toppings-focus").click();
  await expect(mushroom).toBeFocused();
  await flag(page, "hideOlive", false);

  // Olive's focus handler hands focus elsewhere: the handoff wins.
  await flag(page, "redirectOlive", true);
  await out(page, "toppings-focus").click();
  await expect(out(page, "toppings-outside")).toBeFocused();
  await flag(page, "redirectOlive", false);

  // Olive's focus handler returns focus to the button that had it: the active element ends where
  // it started, yet the attempt took focus, so nothing advances to Mushroom.
  await flag(page, "returnOlive", true);
  await out(page, "toppings-focus").click();
  await expect(out(page, "toppings-focus")).toBeFocused();
  await expect(mushroom).not.toBeFocused();
  await flag(page, "returnOlive", false);

  // Every member disabled: a focusable disabled member is the fallback; without one, nothing.
  await flag(page, "frozen", true);
  await flag(page, "pepperFocusable", true);
  await out(page, "toppings-focus").click();
  await expect(pepper).toBeFocused();
  await flag(page, "pepperFocusable", false);
  await out(page, "toppings-focus").click();
  await expect(out(page, "toppings-focus")).toBeFocused();
  await flag(page, "frozen", false);

  // FocusOptions reach the member's native focus(): preventScroll keeps the page where it is.
  await page.evaluate(() => window.scrollTo(0, 0));
  await out(page, "far-focus-quiet").click();
  await expect(out(page, "far-f")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await out(page, "far-focus").click();
  await expect(out(page, "far-f")).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

/**
 * An ErrorHandler report whose error message starts with `message`. Chromium prints the message
 * in the console text, Firefox and WebKit only in the error argument.
 */
function isReported(record: ErrorRecord, message: string): boolean {
  if (record.source !== "console") {
    return false;
  }

  if (record.text.includes(message)) {
    return true;
  }

  for (const argument of record.arguments ?? []) {
    const hasMessage = typeof argument === "object" && argument !== null && "message" in argument;

    if (hasMessage && String(argument.message).startsWith(message)) {
      return true;
    }
  }

  return false;
}

test("CG7 [formField] on a member raises Angular's NG01914", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "checkbox-group", info);
  runtimeErrors.expectExactly([
    {
      description: "NG01914 from binding a member as a form control",
      matches: (record) => isReported(record, "NG01914"),
    },
  ]);
  await flag(page, "misuse", true);
  await expect.poll(() => runtimeErrors.records.length).toBe(1);
});

test("CG8 inside a Field the Labels name the root and its Descriptions then Errors describe it, every member and the Parent carry aria-invalid and aria-readonly, a member keeps its own aria-describedby, and outside a Field each part keeps its authored values", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  const group = out(page, "toppings");
  const label = out(page, "toppings-label");
  const parts = ["toppings-parent", "toppings-olive", "toppings-mushroom", "toppings-pepper"];
  const labelId = await idOf(page, "toppings-label");
  const descriptionId = await idOf(page, "toppings-description");

  await expect(label).not.toHaveAttribute("for");
  await flag(page, "secondLabel", true);
  await expect(group).toHaveAttribute(
    "aria-labelledby",
    `${labelId} ${await idOf(page, "toppings-label-second")}`,
  );
  await expect(group).toHaveAccessibleName("Toppings for the pizza");
  await expect(out(page, "toppings-label-second")).not.toHaveAttribute("for");
  await flag(page, "secondLabel", false);
  await expect(group).toHaveAttribute("aria-labelledby", labelId);
  await expect(out(page, "toppings-olive")).toHaveAccessibleName("Olives");

  // Valid and editable: the managed group replaces Olive's authored aria-invalid="spelling" and
  // aria-readonly="false" with nothing.
  await expect(out(page, "toppings-olive")).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "toppings-olive")).not.toHaveAttribute("aria-readonly");

  // Empty, then submitted: the group is touched, the Error mounts and every part is invalid.
  await out(page, "toppings-olive").click();
  await expectValue(page, "toppings", "none", 1);
  await out(page, "toppings-submit").click();
  await expect(out(page, "toppings-submissions")).toHaveText("1 blocked / 0 ordered");

  const error = out(page, "toppings-error");

  await expect(error).toHaveText("Pick at least one topping.");
  await expect(group).toHaveAttribute(
    "aria-describedby",
    `${descriptionId} ${await idOf(page, "toppings-error")}`,
  );
  await expect(group).toHaveAccessibleDescription("Pick at least one. Pick at least one topping.");
  await expect(group).not.toHaveAttribute("aria-invalid");

  for (const testId of parts) {
    await expect(out(page, testId), testId).toHaveAttribute("aria-invalid", "true");
    await expect(out(page, testId), testId).not.toHaveAttribute("aria-required");
  }

  await expect(out(page, "toppings-olive")).not.toHaveAttribute("aria-describedby");
  await expect(out(page, "toppings-mushroom")).toHaveAttribute("aria-describedby", "mushroom-note");

  await flag(page, "locked", true);

  for (const testId of parts) {
    await expect(out(page, testId), testId).toHaveAttribute("aria-readonly", "true");
  }

  await expect(group).not.toHaveAttribute("aria-readonly");
  await flag(page, "locked", false);

  // Corrected: the Error unmounts and the parts drop aria-invalid.
  await out(page, "toppings-mushroom").click();
  await expectValue(page, "toppings", "mushroom", 2);
  await expect(error).toHaveCount(0);
  await expect(group).toHaveAttribute("aria-describedby", descriptionId);

  for (const testId of parts) {
    await expect(out(page, testId), testId).not.toHaveAttribute("aria-invalid");
    await expect(out(page, testId), testId).not.toHaveAttribute("aria-readonly");
  }

  // Outside a Field, a touched, invalid [formField] adds no aria-invalid, and a readonly one blocks
  // writes but adds no aria-readonly.
  await expect(out(page, "bare-state")).toHaveText("false|true|true");

  for (const locked of [false, true]) {
    await flag(page, "bareLocked", locked);

    if (locked) {
      await expect(out(page, "bare-state")).toHaveText(/^true\|/);
    }

    await expect(out(page, "bare-p")).toHaveAttribute("aria-invalid", "spelling");

    for (const testId of ["bare-q", "bare-parent"]) {
      await expect(out(page, testId), testId).not.toHaveAttribute("aria-invalid");
    }

    for (const testId of ["bare-p", "bare-q", "bare-parent"]) {
      await expect(out(page, testId), testId).not.toHaveAttribute("aria-readonly");
    }
  }

  await expect(out(page, "bare")).not.toHaveAttribute("aria-labelledby");
  await out(page, "bare-p").click();
  await out(page, "bare-parent").click();
  await expectValue(page, "bare", "none", 0);
  await flag(page, "bareLocked", false);
  await out(page, "bare-p").click();
  await expectValue(page, "bare", "p", 1);
  await expect(out(page, "plain-a")).toHaveAttribute("aria-invalid", "spelling");
  await expect(out(page, "plain-a")).toHaveAttribute("aria-readonly", "false");
});

test("CG8 a group its Field ignores as a second control is reported once, and its parts keep their authored aria-invalid and aria-readonly while its readonly [formField] still blocks writes", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "checkbox-group", info);
  runtimeErrors.expectExactly([
    {
      description: "the second control reported through ErrorHandler",
      matches: (record) => isReported(record, "Field supports only one control."),
    },
  ]);
  await flag(page, "secondControl", true);
  await expect.poll(() => runtimeErrors.records.length).toBe(1);

  // The Checkbox is the Field's control: its Label names it.
  await expect(out(page, "second-label")).toHaveAttribute(
    "for",
    await idOf(page, "second-checkbox"),
  );
  await expect(out(page, "second-checkbox")).toHaveAccessibleName("Terms");
  await expect(out(page, "second-group")).not.toHaveAttribute("aria-labelledby");

  const member = out(page, "second-s");

  await expect(member).toHaveAttribute("aria-invalid", "spelling");
  await expect(member).toHaveAttribute("aria-readonly", "false");
  await expect(out(page, "second-parent")).not.toHaveAttribute("aria-invalid");
  await expect(out(page, "second-parent")).not.toHaveAttribute("aria-readonly");

  await member.click();
  await out(page, "second-parent").click();
  await expectValue(page, "second", "none", 0);
  await expectChecked(member, "false");
});

for (const [target, writes] of [
  ["plain-b", "a,b"],
  ["plain-parent", "a,b,e"],
  ["later-parent", "olive,mushroom"],
] as const) {
  test(`CG9 a click on ${target} before the checkbox group route hydrates is replayed once on the server-rendered node`, async ({
    page,
  }, info) => {
    const section = target.split("-")[0] ?? "";
    const parent = out(page, `${section}-parent`);
    let controls: string | null = null;

    await clickBeforeHydration(page, info, out(page, target), async () => {
      controls = await parent.getAttribute("aria-controls");
      await expectChecked(parent, "mixed");

      if (section === "plain") {
        await expectValue(page, "plain", "a", 0);
      } else {
        await expectValue(page, "later", "olive", 0);
      }
    });

    expect(controls).toMatch(/\S \S/);
    await expectValue(page, section, writes, 1);

    if (target === "plain-b") {
      await expectChecked(out(page, "plain-b"), "true");
      await expectChecked(parent, "mixed");
    } else {
      await expectChecked(parent, "true");
    }

    if (target === "later-parent") {
      await expectChecked(out(page, "later-mushroom"), "true");
    }

    await expect(parent).toHaveAttribute("aria-controls", controls ?? "");
    await assertReferences(page, info);
    await stopRetentionObservation(page);
  });
}

test("CG10 a Parent hydrated before members in a separate hydrate block counts and writes only the hydrated ones, is disabled with none, and converges on the retained nodes once they hydrate", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const some = page.locator("#some-parent");
  const none = page.locator("#none-parent");
  const release = await bootstrapHeld(page, "/checkbox-group-split", info);
  let a = "";
  let b = "";
  let tea = "";
  let milk = "";

  try {
    if (incremental) {
      a = await idOf(page, "some-a");
      b = await idOf(page, "some-b");
      tea = await idOf(page, "none-tea");
      milk = await idOf(page, "none-milk");
      await expectChecked(some, "mixed");
      await expect(some).toHaveAttribute("aria-controls", `${a} ${b}`);
      await expectChecked(none, "mixed");
      await expect(none).toHaveAttribute("aria-controls", `${tea} ${milk}`);
      await expectEnabled(none);
    } else {
      // Without incremental hydration the server renders the members' placeholders.
      await expect(out(page, "some-b")).toHaveCount(0);
      await expect(out(page, "none-tea")).toHaveCount(0);
    }
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");

  if (!incremental) {
    // The blocks render on the client and every member registers.
    await expect(some).toHaveAttribute(
      "aria-controls",
      `${await idOf(page, "some-a")} ${await idOf(page, "some-b")}`,
    );
    await expectChecked(some, "mixed");
    await expectChecked(none, "mixed");
    await out(page, "some-b").click();
    await expectValue(page, "some", "a,b", 1);
    await expectChecked(some, "true");

    return;
  }

  // Dormant B: the Parent sees A only.
  await expect(out(page, "some-block")).not.toHaveAttribute("data-client-rendered");
  await expect(some).toHaveAttribute("aria-controls", a);
  await expectChecked(some, "true");
  await expectEnabled(some);
  // No member hydrated: disabled, unchecked, controlling nothing, and a press writes nothing.
  await expectFocusableDisabled(none);
  await expectChecked(none, "false");
  await expect(none).not.toHaveAttribute("aria-controls");
  await clickCenter(page, none);
  await page.keyboard.press("Space");
  await expectValue(page, "none", "tea", 0);

  await some.click();
  await expectValue(page, "some", "none", 1);
  await expectChecked(some, "false");
  await expect(out(page, "some-block")).not.toHaveAttribute("data-client-rendered");

  await out(page, "some-hydrate").click();
  await expect(out(page, "some-block")).toHaveAttribute("data-client-rendered", "true");
  await expect(some).toHaveAttribute("aria-controls", `${a} ${b}`);
  await expectChecked(some, "false");
  await expectChecked(out(page, "some-b"), "false");
  await expectValue(page, "some", "none", 1);

  await out(page, "none-hydrate").click();
  await expect(out(page, "none-block")).toHaveAttribute("data-client-rendered", "true");
  await expectEnabled(none);
  await expect(none).toHaveAttribute("aria-controls", `${tea} ${milk}`);
  await expectChecked(none, "mixed");
  await none.click();
  await expectValue(page, "none", "tea,milk", 1);
  await assertReferences(page, info);
  await stopRetentionObservation(page);
});

test("CG11 replacement Options drive the group over its exposed decoys without Forms, an aliasing composer and an own-model composer are the controls [formField] binds, through disabled(), reset(), submit(), touch and focus", async ({
  page,
}, info) => {
  await fixture(page, "checkbox-group", info);

  // Replacement: the factory's value and disabled, never the exposed `value` and `disabled`.
  const tea = out(page, "replaced-tea");
  const coffee = out(page, "replaced-coffee");

  await expectValue(page, "replaced", "tea");
  await expectChecked(tea, "true");
  await expectChecked(coffee, "false");
  await expectEnabled(tea);
  await coffee.click();
  await expectValue(page, "replaced", "tea,coffee");
  await out(page, "replaced-toggle-disabled").click();
  await expect(tea).toBeDisabled();
  await expect(out(page, "replaced-parent")).toBeDisabled();
  await out(page, "replaced-toggle-disabled").click();
  await expectEnabled(tea);
  await out(page, "replaced-set").click();
  await expectChecked(tea, "false");
  await expectChecked(coffee, "true");
  await out(page, "replaced-parent").click();
  await expectValue(page, "replaced", "coffee,tea");
  await expect(out(page, "replaced-decoy-writes")).toHaveText("0");

  // Aliases: the composer's exposed model is the root's own.
  const ham = out(page, "aliasing-ham");
  const egg = out(page, "aliasing-egg");

  await expectValue(page, "aliasing", "ham");
  await expectChecked(ham, "true");
  await egg.click();
  await expectValue(page, "aliasing", "ham,egg");
  await egg.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(ham).toBeFocused();
  await expect(out(page, "aliasing-touched")).toHaveText("false");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(out(page, "aliasing-outside")).toBeFocused();
  await expect(out(page, "aliasing-touched")).toHaveText("true");
  await out(page, "aliasing-parent").click();
  await expectValue(page, "aliasing", "none");
  await out(page, "aliasing-toggle-disabled").click();
  await expect(ham).toBeDisabled();
  await expect(out(page, "aliasing-parent")).toBeDisabled();
  await out(page, "aliasing-toggle-disabled").click();
  await expectEnabled(ham);
  await out(page, "aliasing-focus").click();
  await expect(ham).toBeFocused();

  // Own model: the composer is the root's Options and the control Forms binds.
  const own = out(page, "own");
  const olive = out(page, "own-olive");
  const mushroom = out(page, "own-mushroom");
  const ownParent = out(page, "own-parent");
  const touched = out(page, "own-touched");

  await expectValue(page, "own", "olive");
  await expectChecked(olive, "true");
  await expectChecked(ownParent, "mixed");
  await mushroom.click();
  await expectValue(page, "own", "olive,mushroom");
  await expectChecked(ownParent, "true");
  await mushroom.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(olive).toBeFocused();
  await expect(touched).toHaveText("false");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(out(page, "own-submit")).toBeFocused();
  await expect(touched).toHaveText("true");

  await out(page, "own-toggle-disabled").click();

  for (const part of [olive, mushroom, ownParent]) {
    await expect(part).toBeDisabled();
    await expect(part).toHaveAttribute("data-disabled", "");
  }

  await expect(own).not.toHaveAttribute("data-disabled");
  await out(page, "own-toggle-disabled").click();

  for (const part of [olive, mushroom, ownParent]) {
    await expectEnabled(part);
  }

  await out(page, "own-reset").click();
  await expectValue(page, "own", "mushroom");
  await expectChecked(olive, "false");
  await expectChecked(mushroom, "true");
  await expect(touched).toHaveText("false");
  await out(page, "own-set").click();
  await expectValue(page, "own", "olive");
  await expectChecked(olive, "true");
  await expectChecked(mushroom, "false");
  await out(page, "own-focus").click();
  await expect(olive).toBeFocused();

  // submit(): blocked while empty, and it touches the field (focus moves from the outside Clear to
  // the outside Order, never leaving the group); then ordered.
  await out(page, "own-clear").click();
  await expectValue(page, "own", "none");
  await expect(out(page, "own-invalid")).toHaveText("true");
  await expect(touched).toHaveText("false");
  await out(page, "own-submit").click();
  await expect(out(page, "own-submissions")).toHaveText("1 blocked / 0 ordered");
  await expect(touched).toHaveText("true");
  await mushroom.click();
  await out(page, "own-submit").click();
  await expect(out(page, "own-submissions")).toHaveText("1 blocked / 1 ordered");
});
