import { test, expect } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";
import { fixture } from "./observation.js";

// Fieldset (section 44, FS). FS1 is the package, type and documentation gates.

type Attributes = Record<string, string | null>;

type Address = { street?: string; postcode?: string; city?: string };

type Flag = "laterLegend" | "staticLegend" | "staticDescription" | "serverLegend";

/** The fixture as `window.fieldsetFixture` exposes it; only the members the cases call. */
interface FieldsetFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  resetBilling(address: Address): void;
  setServerCity(city: string): void;
}

interface FieldsetWindow {
  readonly fieldsetFixture: FieldsetFixture;
}

const names = [
  "id",
  "role",
  "disabled",
  "aria-labelledby",
  "aria-describedby",
  "aria-disabled",
  "aria-invalid",
  "aria-required",
  "data-invalid",
  "data-disabled",
];

/** Every attribute a Fieldset binds or must not bind, null when absent. */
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
      (window as unknown as FieldsetWindow).fieldsetFixture.flags[name].set(value);
    },
    [name, value] as const,
  );
}

/** Resets the billing form to `address`, untouched, with "Same as shipping" off. */
async function resetBilling(page: Page, address: Address): Promise<void> {
  await page.evaluate((address) => {
    (window as unknown as FieldsetWindow).fieldsetFixture.resetBilling(address);
  }, address);
}

async function setServerCity(page: Page, city: string): Promise<void> {
  await page.evaluate((city) => {
    (window as unknown as FieldsetWindow).fieldsetFixture.setServerCity(city);
  }, city);
}

const mismatching = { street: "1 Market Street", postcode: "10115", city: "Hamburg" };
const unbound = {
  role: null,
  disabled: null,
  "aria-disabled": null,
  "aria-invalid": null,
  "aria-required": null,
};
const serverGroups = [
  "billing",
  "names-two",
  "names-child",
  "shared",
  "bare",
  "server-full",
  "server-sole",
  "server-disabled",
];
const serverParts = [
  "billing-legend",
  "billing-description",
  "names-two-first",
  "names-two-second",
  "names-child-legend",
  "server-legend",
  "server-description",
  "server-error",
  "server-sole-legend",
  "server-sole-error",
];

test("FS2 server HTML carries every part's ID and each Fieldset's aria-labelledby, aria-describedby and markers from the same registrations as the browser, and eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const serverIds: Record<string, string | null> = {};
  let serverState = "";

  await fixture(page, "fieldset", info, async () => {
    for (const id of serverGroups) {
      server[id] = await attributes(out(page, id));
    }

    for (const id of serverParts) {
      serverIds[id] = await out(page, id).getAttribute("id");
    }

    serverState = (await out(page, "billing-state").textContent()) ?? "";
  });

  for (const id of serverParts) {
    expect(serverIds[id], id).toMatch(/\S/);
  }

  expect(server["billing"]).toEqual({
    ...unbound,
    id: null,
    "aria-labelledby": serverIds["billing-legend"],
    "aria-describedby": serverIds["billing-description"],
    "data-invalid": null,
    "data-disabled": null,
  });
  expect(server["names-two"]["aria-labelledby"]).toBe(
    `${serverIds["names-two-first"]} ${serverIds["names-two-second"]}`,
  );
  // A Legend in a child component registers after the root's first binding pass.
  expect(server["names-child"]["aria-labelledby"]).toBe(serverIds["names-child-legend"]);
  expect(server["shared"]["aria-describedby"]).toBe("shared-hint");
  expect(server["bare"]).toMatchObject({ "data-invalid": null, "data-disabled": null });
  expect(server["server-full"]).toEqual({
    ...unbound,
    id: null,
    "aria-labelledby": serverIds["server-legend"],
    "aria-describedby": `${serverIds["server-description"]} ${serverIds["server-error"]}`,
    "data-invalid": "",
    "data-disabled": null,
  });
  expect(server["server-sole"]).toMatchObject({
    "aria-labelledby": serverIds["server-sole-legend"],
    "aria-describedby": serverIds["server-sole-error"],
    "data-invalid": "",
  });
  expect(server["server-disabled"]).toMatchObject({
    ...unbound,
    "data-disabled": "",
    "data-invalid": null,
  });
  expect(serverState).toBe("false|false|-|false");

  // `fixture` already proved the saved nodes were kept; their attributes are unchanged too.
  for (const id of serverGroups) {
    expect(await attributes(out(page, id)), id).toEqual(server[id]);
  }

  for (const id of serverParts) {
    await expect(out(page, id), id).toHaveAttribute("id", serverIds[id] ?? "");
  }

  await expect(out(page, "billing-state")).toHaveText(serverState);
  await expect(out(page, "billing")).toHaveRole("group");
  await expect(out(page, "billing")).toHaveAccessibleName("Billing address");
  await expect(out(page, "server-full")).toHaveAccessibleDescription(
    "Address on file. That postcode isn't in this city.",
  );
});

test("FS3 after hydration cleared server Errors leave no dangling ID and are named again when shown, and a removed server Legend leaves no aria-labelledby", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const full = out(page, "server-full");
  const sole = out(page, "server-sole");
  const descriptionId = await idOf(page, "server-description");

  // The Errors first, so the Legend's assertion can't mask theirs.
  await setServerCity(page, "Berlin");
  await expect(out(page, "server-error")).toHaveCount(0);
  await expect(out(page, "server-sole-error")).toHaveCount(0);
  await expect(sole).not.toHaveAttribute("aria-describedby");
  await expect(full).toHaveAttribute("aria-describedby", descriptionId);
  await expect(full).not.toHaveAttribute("data-invalid");
  await expect(sole).not.toHaveAttribute("data-invalid");

  await setServerCity(page, "Hamburg");
  await expect(out(page, "server-sole-error")).toHaveCount(1);
  await expect(sole).toHaveAttribute("aria-describedby", await idOf(page, "server-sole-error"));
  await expect(full).toHaveAttribute(
    "aria-describedby",
    `${descriptionId} ${await idOf(page, "server-error")}`,
  );
  await expect(sole).toHaveAccessibleDescription("That postcode isn't in this city.");

  await flag(page, "serverLegend", false);
  await expect(out(page, "server-legend")).toHaveCount(0);
  await expect(full).not.toHaveAttribute("aria-labelledby");
});

test("FS4 a Legend in its own deferred block isn't registered until it renders or hydrates: the group loses and then regains its name on the same nodes", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const group = page.locator("#split");
  const legend = out(page, "split-legend");
  let serverLabelledBy: string | null = null;
  let serverLegends = 0;

  await fixture(page, "fieldset-split", info, async () => {
    serverLabelledBy = await group.getAttribute("aria-labelledby");
    serverLegends = await legend.count();

    if (serverLegends > 0) {
      await legend.evaluate((node) => {
        (window as unknown as { serverSplitLegend: Element }).serverSplitLegend = node;
      });
    }

    await group.evaluate((node) => {
      (window as unknown as { serverSplit: Element }).serverSplit = node;
    });
  });

  if (!incremental) {
    // Without incremental hydration the server renders the block's placeholder; the browser
    // renders the Legend once the block loads, and it names the group from then on.
    expect(serverLegends).toBe(0);
    expect(serverLabelledBy).toBeNull();
    await expect(group).toHaveAttribute("aria-labelledby", "split-legend");
    await expect(group).toHaveAccessibleName("Delivery slot");
  } else {
    expect(serverLabelledBy).toBe("split-legend");

    // Still dehydrated: the hydrated root has no registered Legend and no static value.
    await expect(group).not.toHaveAttribute("aria-labelledby");

    await legend.scrollIntoViewIfNeeded();
    await expect(group).toHaveAttribute("aria-labelledby", "split-legend");
    await expect(group).toHaveAccessibleName("Delivery slot");
    // The Legend's own hydration kept its server node.
    expect(
      await legend.evaluate(
        (node) => node === (window as unknown as { serverSplitLegend: Element }).serverSplitLegend,
      ),
    ).toBe(true);
  }

  expect(
    await group.evaluate(
      (node) => node === (window as unknown as { serverSplit: Element }).serverSplit,
    ),
  ).toBe(true);
});

test("FS5 the group is named by a div Legend, by two Legends in order, by a Legend in a child component and by one mounted later, and nested Fieldsets name and describe only their own parts", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  for (const name of ["Contact preferences", "Shipping options", "Delivery window"]) {
    await expect(page.getByRole("group", { name, exact: true }), name).toHaveCount(1);
  }

  await expect(out(page, "names-div")).toHaveAccessibleName("Contact preferences");
  await expect(out(page, "names-two")).toHaveAccessibleName("Shipping options");
  await expect(out(page, "names-child")).toHaveAccessibleName("Delivery window");

  const later = out(page, "names-later");

  await expect(later).not.toHaveAttribute("aria-labelledby");
  await flag(page, "laterLegend", true);
  await expect(later).toHaveAttribute("aria-labelledby", await idOf(page, "names-later-legend"));
  await expect(page.getByRole("group", { name: "Gift options", exact: true })).toHaveCount(1);
  await flag(page, "laterLegend", false);
  await expect(out(page, "names-later-legend")).toHaveCount(0);
  await expect(later).not.toHaveAttribute("aria-labelledby");

  const outer = out(page, "outer");
  const inner = out(page, "inner");

  await expect(outer).toHaveAccessibleName("Outer group");
  await expect(inner).toHaveAccessibleName("Inner group");
  await expect(outer).toHaveAttribute("aria-describedby", await idOf(page, "outer-description"));
  await expect(inner).toHaveAttribute("aria-describedby", await idOf(page, "inner-description"));
  await expect(outer).toHaveAccessibleDescription("About the outer group.");
  await expect(inner).toHaveAccessibleDescription("About the inner group.");
});

test("FS6 a static aria-labelledby names the group until a Legend registers and again after it leaves; a static aria-describedby is kept until a Description registers and again after it leaves", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const label = out(page, "static-label");

  await expect(label).toHaveAttribute("aria-labelledby", "external-name");
  await expect(label).toHaveAccessibleName("External group name");
  await flag(page, "staticLegend", true);
  await expect(label).toHaveAttribute("aria-labelledby", await idOf(page, "static-legend"));
  await expect(label).toHaveAccessibleName("Local group name");
  await flag(page, "staticLegend", false);
  await expect(out(page, "static-legend")).toHaveCount(0);
  await expect(label).toHaveAttribute("aria-labelledby", "external-name");

  const description = out(page, "static-description");

  await expect(description).toHaveAttribute("aria-describedby", "external-hint");
  await expect(description).toHaveAccessibleDescription("External group hint");
  await flag(page, "staticDescription", true);
  await expect(description).toHaveAttribute(
    "aria-describedby",
    await idOf(page, "static-own-description"),
  );
  await expect(description).toHaveAccessibleDescription("Local group hint.");
  await flag(page, "staticDescription", false);
  await expect(out(page, "static-own-description")).toHaveCount(0);
  await expect(description).toHaveAttribute("aria-describedby", "external-hint");
});

test("FS7 a Field's Description inside a Fieldset describes only its control, and the Fieldset's Description only the group", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  await expect(out(page, "billing")).toHaveAttribute(
    "aria-describedby",
    await idOf(page, "billing-description"),
  );
  await expect(out(page, "billing")).toHaveAccessibleDescription("Where your card statements go.");
  await expect(out(page, "street")).toHaveAttribute(
    "aria-describedby",
    await idOf(page, "street-description"),
  );
  await expect(out(page, "street")).toHaveAccessibleDescription("House number and street.");
  await expect(out(page, "street")).toHaveAccessibleName("Street");

  // A Fieldset Description placed inside a member's Field describes the group, never the member.
  await expect(out(page, "placed")).toHaveAttribute(
    "aria-describedby",
    await idOf(page, "placed-hint"),
  );
  await expect(out(page, "placed")).toHaveAccessibleDescription(
    "A group hint inside a member's Field.",
  );
  await expect(out(page, "placed-control")).not.toHaveAttribute("aria-describedby");
  await expect(out(page, "placed-control")).toHaveAccessibleDescription("");
});

test("FS8 a Fieldset Description co-applied with a Field Description with an authored id describes both the group and the control", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  await expect(out(page, "shared-hint")).toHaveAttribute("id", "shared-hint");
  await expect(out(page, "shared")).toHaveAttribute("aria-describedby", "shared-hint");
  await expect(out(page, "shared-control")).toHaveAttribute("aria-describedby", "shared-hint");
  await expect(out(page, "shared")).toHaveAccessibleDescription(
    "Applies to the group and this control.",
  );
  await expect(out(page, "shared-control")).toHaveAccessibleDescription(
    "Applies to the group and this control.",
  );
});

test("FS9 the group's own error shows once the group is touched and its rule fails, is appended to the group's description, and leaves when the values are corrected", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const billing = out(page, "billing");
  const state = out(page, "billing-state");
  const descriptionId = await idOf(page, "billing-description");

  await out(page, "street").fill("1 Market Street");
  await out(page, "postcode").fill("10115");
  await out(page, "postcode").press("Tab");
  // Touched by the blurs, but the rule compares only once City is filled.
  await expect(state).toHaveText("false|true|-|false");
  await expect(out(page, "billing-error")).toHaveCount(0);
  await expect(billing).not.toHaveAttribute("data-invalid");

  await out(page, "city").fill("Hamburg");
  await out(page, "city").press("Tab");
  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(out(page, "billing-error")).toHaveText("That postcode isn't in this city.");
  await expect(billing).toHaveAttribute("data-invalid", "");
  await expect(billing).toHaveAttribute(
    "aria-describedby",
    `${descriptionId} ${await idOf(page, "billing-error")}`,
  );
  await expect(billing).toHaveAccessibleDescription(
    "Where your card statements go. That postcode isn't in this city.",
  );
  await expect(billing).not.toHaveAttribute("aria-invalid");

  await out(page, "city").fill("Berlin");
  await out(page, "city").press("Tab");
  await expect(state).toHaveText("false|true|-|false");
  await expect(out(page, "billing-error")).toHaveCount(0);
  await expect(billing).not.toHaveAttribute("data-invalid");
  await expect(billing).toHaveAttribute("aria-describedby", descriptionId);
});

test("FS10 a submit shows the group's error in an untouched group: Enter from inside a member, a Pay click from outside and a Pay press that blurs a member each touch it and are blocked once", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const state = out(page, "billing-state");
  const submissions = out(page, "submissions");

  await resetBilling(page, mismatching);
  await expect(state).toHaveText("false|false|postcode-city|false");
  await expect(out(page, "billing-error")).toHaveCount(0);

  await out(page, "city").focus();
  await page.keyboard.press("Enter");
  await expect(submissions).toHaveText("1 blocked / 0 paid");
  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(out(page, "billing-error")).toHaveText("That postcode isn't in this city.");
  await expect(out(page, "billing")).toHaveAttribute("data-invalid", "");

  // From outside the group: nothing blurs as Pay is pressed.
  await out(page, "city").blur();
  await resetBilling(page, mismatching);
  await expect(state).toHaveText("false|false|postcode-city|false");
  await expect(out(page, "billing-error")).toHaveCount(0);
  await out(page, "pay").click();
  await expect(submissions).toHaveText("2 blocked / 0 paid");
  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(out(page, "billing-error")).toHaveCount(1);

  // Pressing Pay blurs City, which mounts the group's Error between pointer-down and pointer-up;
  // its reserved slot keeps Pay in place, so the click still submits.
  await resetBilling(page, mismatching);
  await out(page, "city").focus();
  await expect(out(page, "billing-error")).toHaveCount(0);
  await out(page, "pay").click();
  await expect(submissions).toHaveText("3 blocked / 0 paid");
  await expect(out(page, "billing-error")).toHaveText("That postcode isn't in this city.");

  // The same with an empty required Street, whose own Field error mounts on the blur.
  await resetBilling(page, { postcode: "10115", city: "Berlin" });
  await out(page, "street").focus();
  await expect(out(page, "street-error")).toHaveCount(0);
  await out(page, "pay").click();
  await expect(submissions).toHaveText("4 blocked / 0 paid");
  await expect(out(page, "street-error")).toHaveText("Enter a street.");
  await expect(out(page, "billing-error")).toHaveCount(0);
});

test("FS11 a member's own error never shows the group's error: the group is touched but its own errors stay empty", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  await resetBilling(page, { postcode: "10115", city: "Berlin" });
  await out(page, "street").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(out(page, "billing-state")).toHaveText("false|true|-|false");
  await expect(out(page, "billing-error")).toHaveCount(0);
  await expect(out(page, "billing")).not.toHaveAttribute("data-invalid");
});

test("FS12 a disabled group disables its bound members through Signal Forms, keeps a focusable disabled Checkbox focusable, leaves an unbound control enabled and hides the error, which returns when the group is enabled again", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const billing = out(page, "billing");
  const state = out(page, "billing-state");
  const verified = out(page, "verified");

  await resetBilling(page, mismatching);
  await out(page, "city").focus();
  await out(page, "city").press("Tab");
  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(out(page, "billing-error")).toHaveCount(1);

  await out(page, "same-as-shipping").check();
  await expect(billing).toHaveAttribute("data-disabled", "");
  await expect(state).toHaveText("true|false|-|false");
  await expect(out(page, "billing-error")).toHaveCount(0);
  await expect(billing).not.toHaveAttribute("data-invalid");

  // Keyboard: from "Same as shipping", Tab skips the disabled inputs and reaches Verified, which
  // stays a Tab stop, then the unbound Newsletter, which stays enabled.
  await out(page, "same-as-shipping").focus();
  await page.keyboard.press("Tab");
  await expect(verified).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(out(page, "newsletter")).toBeFocused();
  await expect(out(page, "newsletter")).toBeEnabled();
  await page.keyboard.press("Shift+Tab");
  await expect(verified).toBeFocused();

  // Pointer: a trusted click at Verified's center (Playwright's click() waits for an enabled
  // element), then Space; neither checks it, and focus stays on it.
  const box = await verified.boundingBox();

  expect(box).not.toBeNull();
  await page.mouse.click(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await expect(verified).toHaveAttribute("aria-checked", "false");
  await expect(verified).toBeFocused();
  await page.keyboard.press("Space");
  await expect(verified).toHaveAttribute("aria-checked", "false");
  await expect(verified).toHaveAttribute("aria-disabled", "true");
  await expect(verified).not.toHaveAttribute("disabled");

  for (const member of ["street", "postcode", "city"]) {
    await expect(out(page, member), member).toBeDisabled();
  }

  // The group reflects the state only: no native or ARIA disabled on the fieldset.
  await expect(billing).not.toHaveAttribute("disabled");
  await expect(billing).not.toHaveAttribute("aria-disabled");

  await out(page, "same-as-shipping").uncheck();
  await expect(billing).not.toHaveAttribute("data-disabled");

  for (const member of ["street", "postcode", "city"]) {
    await expect(out(page, member), member).toBeEnabled();
  }

  await expect(verified).not.toHaveAttribute("aria-disabled");
  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(out(page, "billing-error")).toHaveCount(1);
  await expect(billing).toHaveAttribute("data-invalid", "");
});

test("FS13 without a field every State signal is false and errors are empty, and the Fieldset binds no marker", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const bare = out(page, "bare");

  await expect(out(page, "bare-state")).toHaveText("false|false|-|false");
  await expect(bare).not.toHaveAttribute("data-invalid");
  await expect(bare).not.toHaveAttribute("data-disabled");
  await expect(bare).toHaveAccessibleName("Without a tree");
});

test("FS14 hostDirectives composers' replacement Options drive the group's tree over its exposed own field, live when swapped and cleared, and each part's ID over its exposed own id, in the rendered id and in the group's aria-labelledby and aria-describedby", async ({
  page,
}, info) => {
  await fixture(page, "fieldset", info);

  const group = out(page, "composer");
  const state = out(page, "composer-state");
  const legend = out(page, "composer-legend");
  const hint = out(page, "composer-hint");
  const error = out(page, "composer-error");
  const alt = out(page, "composer-alt");

  await expect(state).toHaveText("false|true|postcode-city|true");
  await expect(group).toHaveAttribute("data-invalid", "");
  await expect(error).toHaveCount(1);
  // The other provider of each token: a factory root and Legend, an existing Description, a
  // factory Error.
  await expect(out(page, "composer-alt-state")).toHaveText("false|true|postcode-city|true");
  await expect(alt).toHaveAttribute("data-invalid", "");
  await expect(alt).not.toHaveAttribute("data-disabled");

  // Each part renders its replaced ID, never its static own one, and the group names exactly those.
  for (const key of ["billing", "renamed"]) {
    await expect(legend).toHaveAttribute("id", `app-legend-${key}`);
    await expect(hint).toHaveAttribute("id", `app-hint-${key}`);
    await expect(error).toHaveAttribute("id", `app-error-${key}`);
    await expect(group).toHaveAttribute("aria-labelledby", `app-legend-${key}`);
    await expect(group).toHaveAttribute("aria-describedby", `app-hint-${key} app-error-${key}`);
    await expect(out(page, "alt-legend")).toHaveAttribute("id", `alt-legend-${key}`);
    await expect(out(page, "alt-hint")).toHaveAttribute("id", `alt-hint-${key}`);
    await expect(out(page, "alt-error")).toHaveAttribute("id", `alt-error-${key}`);
    await expect(alt).toHaveAttribute("aria-labelledby", `alt-legend-${key}`);
    await expect(alt).toHaveAttribute("aria-describedby", `alt-hint-${key} alt-error-${key}`);

    if (key === "billing") {
      await out(page, "composer-rename").click();
    }
  }

  await expect(group).toHaveAccessibleName("Composed address");
  await expect(group).toHaveAccessibleDescription(
    "Composed hint. That postcode isn't in this city.",
  );

  await out(page, "composer-disabled").click();
  await expect(state).toHaveText("true|false|-|false");
  await expect(group).toHaveAttribute("data-disabled", "");
  await expect(group).not.toHaveAttribute("data-invalid");
  await expect(error).toHaveCount(0);
  await expect(group).toHaveAttribute("aria-describedby", "app-hint-renamed");

  // Cleared: no tree at all, not the exposed own `field` (a disabled decoy).
  await out(page, "composer-none").click();
  await expect(state).toHaveText("false|false|-|false");
  await expect(group).not.toHaveAttribute("data-disabled");
  await expect(group).not.toHaveAttribute("data-invalid");
});
