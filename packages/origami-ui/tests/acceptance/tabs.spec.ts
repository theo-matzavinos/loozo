import { test, expect } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";
import { fixture } from "./observation.js";
import { settle } from "./page.js";

const coreKeys = ["profile", "billing", "security"];

function tab(page: Page, key: string): Locator {
  return page.getByTestId(`tab-${key}`);
}

function panel(page: Page, key: string): Locator {
  return page.getByTestId(`panel-${key}`);
}

/** Exactly one Trigger of `list` is the tab stop, and it is `expected`; null means none is. */
async function expectTabStop(list: Locator, expected: Locator | null): Promise<void> {
  const stops = list.locator('[role="tab"][tabindex="0"]');

  if (expected === null) {
    await expect(stops).toHaveCount(0);

    return;
  }

  await expect(stops).toHaveCount(1);
  await expect(expected).toHaveAttribute("tabindex", "0");
}

test("S1: native Trigger, selected Panel links and exactly one model write", async ({
  page,
}, info) => {
  await fixture(page, "core", info);
  const list = page.getByTestId("tabs-list");
  await expect(list).toHaveRole("tablist");
  await expect(list).toHaveAccessibleName("Account");
  await expectTabStop(list, tab(page, "profile"));
  for (const key of coreKeys) {
    const trigger = tab(page, key);
    const content = panel(page, key);
    await expect(trigger).toHaveRole("tab");
    await expect(trigger).toHaveAttribute("type", "button");
    await expect(content).toHaveAttribute(
      "aria-labelledby",
      (await trigger.getAttribute("id")) ?? "",
    );
  }
  await expect(tab(page, "profile")).toHaveAttribute(
    "aria-controls",
    (await panel(page, "profile").getAttribute("id")) ?? "",
  );
  await expect(tab(page, "security")).not.toHaveAttribute("aria-controls", /.*/);
  await tab(page, "security").click();
  await expect(panel(page, "security")).toBeVisible();
  await expect(panel(page, "security")).toHaveAccessibleName("Security");
  await expect(panel(page, "profile")).toBeHidden();
  await expect(tab(page, "security")).toHaveAttribute(
    "aria-controls",
    (await panel(page, "security").getAttribute("id")) ?? "",
  );
  await tab(page, "security").click();
  await expect(page.getByTestId("tab-outputs")).toHaveText("1");
  await expect(page.getByTestId("tab-submits")).toHaveText("0");
  await tab(page, "security").focus();
  await page.keyboard.press("Tab");
  await expect(panel(page, "security").getByRole("button")).toBeFocused();
});

test("S2: Zag skips disabled buttons and wraps horizontal navigation", async ({ page }, info) => {
  await fixture(page, "core", info);
  const first = tab(page, "profile");
  const last = tab(page, "security");
  await expect(tab(page, "billing")).toBeDisabled();
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await expect(last).toBeFocused();
  await expect(page.getByTestId("tabs-state")).toHaveText("security");
  await page.keyboard.press("ArrowRight");
  await expect(first).toBeFocused();
  await expect(page.getByTestId("tabs-state")).toHaveText("profile");
  await expect(page.getByTestId("tab-outputs")).toHaveText("2");
});

test("S10: the List receives modified and cross-axis keys and respects cancellation", async ({
  page,
}, info) => {
  await fixture(page, "core", info);
  const first = tab(page, "profile");
  await first.focus();
  for (const key of ["ArrowDown", "ArrowUp"]) {
    const canceled = await first.evaluate(
      (node, key) =>
        !node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
      key,
    );
    expect(canceled).toBe(false);
  }
  await first.evaluate((node) =>
    node.addEventListener("keydown", (event) => event.preventDefault(), { once: true }),
  );
  await page.keyboard.press("ArrowRight");
  await settle(page);
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(tab(page, "security")).toBeFocused();
  await expect(page.getByTestId("tabs-state")).toHaveText("security");
});

test("S3: manual navigation separates focus from selection until Enter", async ({ page }, info) => {
  await fixture(page, "core", info);
  const root = page.locator('[data-tabs-case="manual"]');
  const profile = root.getByRole("tab", { name: "Profile" });
  const security = root.getByRole("tab", { name: "Security" });
  const before = page.getByTestId("before-manual");
  await before.click();
  await expect(security).toHaveAttribute("aria-selected", "true");
  await before.focus();
  await page.keyboard.press("Tab");
  await expect(security).toBeFocused();
  await profile.focus();
  await page.keyboard.press("Enter");
  await expect(profile).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(security).toBeFocused();
  await expect(security).toHaveAttribute("data-focus", "");
  await expect(profile).toHaveAttribute("aria-selected", "true");
  await expectTabStop(root, security);
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByTestId("before-manual")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(profile).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(security).toBeFocused();
  await page.keyboard.press("Enter");
  await expectTabStop(root, security);
  await expect(root.locator('[data-role="outputs"]')).toHaveText("2");
  await page.keyboard.press("ArrowUp");
  await expect(profile).toBeFocused();
  await expectTabStop(root, profile);
  const securityPanel = root.getByRole("tabpanel", { name: "Security" });
  await securityPanel.evaluate((node) => {
    node.addEventListener(
      "focus",
      () => {
        node.setAttribute(
          "data-entry",
          node.parentElement?.querySelector('[role="tab"][tabindex="0"]')?.textContent?.trim() ??
            "",
        );
      },
      { once: true },
    );
  });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(security).toBeFocused();
  await expect(securityPanel).toHaveAttribute("data-entry", "Security");
  await page.keyboard.press("ArrowUp");
  await expect(profile).toBeFocused();
  await tab(page, "profile").focus();
  await expectTabStop(root, security);
  await profile.focus();
  await page.keyboard.press("Enter");
  await expect(profile).toHaveAttribute("aria-selected", "true");
  await settle(page);
  await page.keyboard.press("Tab");
  await expect(root.getByRole("tabpanel", { name: "Profile" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(root.getByRole("button", { name: "Edit profile" })).toBeFocused();
  await security.focus();
  await expectTabStop(root, security);
  // A programmatic click removes the focused Trigger without first moving focus.
  await page.getByTestId("remove-security").dispatchEvent("click");
  await expect(security).toHaveCount(0);
  await expectTabStop(root, profile);
});

test("S4: horizontal arrows follow reading direction; vertical arrows ignore it", async ({
  page,
}, info) => {
  await fixture(page, "core", info);

  const rtl = page.locator('[data-tabs-case="rtl"]');
  const rtlPart = (role: string) => rtl.locator(`[data-role="${role}"]`);

  await rtlPart("first").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(rtlPart("second")).toBeFocused();
  await expect(rtlPart("value")).toHaveText("monthly-reports");
  const reports = rtl.getByRole("tabpanel", { name: "Monthly reports" });
  await expect(reports).toBeVisible();
  const reportsId = await reports.getAttribute("id");
  await expect(rtlPart("second")).toHaveAttribute("aria-controls", reportsId ?? "");
  await page.keyboard.press("ArrowRight");
  await expect(rtlPart("first")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(rtlPart("third")).toBeFocused();
  await expect(rtlPart("value")).toHaveText("third");

  const vertical = page.locator('[data-tabs-case="rtl-vertical"]');
  const verticalPart = (role: string) => vertical.locator(`[data-role="${role}"]`);

  await verticalPart("first").focus();
  await page.keyboard.press("ArrowDown");
  await expect(verticalPart("second")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(verticalPart("first")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(verticalPart("first")).toBeFocused();
  await expect(verticalPart("value")).toHaveText("first");
});

test("S5: an application can clear selection while all tabs are disabled and restore it without outputs", async ({
  page,
}, info) => {
  await fixture(page, "core", info);
  await page.getByTestId("script-tab-null").click();
  await expectTabStop(page.getByTestId("tabs-list"), null);
  for (const key of coreKeys) {
    await expect(tab(page, key)).toBeDisabled();
    await expect(panel(page, key)).toBeHidden();
  }
  await page.getByTestId("disable-tabs").click();
  await expect(tab(page, "profile")).toBeEnabled();
  await expectTabStop(page.getByTestId("tabs-list"), tab(page, "profile"));
  await expect(panel(page, "profile")).toBeVisible();
  await page.getByTestId("script-tab").click();
  await expectTabStop(page.getByTestId("tabs-list"), tab(page, "security"));
  await expect(page.getByTestId("tab-outputs")).toHaveText("0");
});

async function expectFactoryOrientation(page: Page, orientation: string): Promise<void> {
  for (const key of coreKeys) {
    await expect(page.getByTestId(`consumer-tab-${key}`)).toHaveAttribute(
      "data-orientation",
      orientation,
    );
  }

  for (const key of ["profile", "security"]) {
    await expect(page.getByTestId(`consumer-panel-${key}`)).toHaveAttribute(
      "data-orientation",
      orientation,
    );
  }
}

test("S6: replaced root, Trigger and Panel Options drive behavior and associations", async ({
  page,
}, info) => {
  await fixture(page, "composition", info);

  const root = page.getByTestId("factory-tabs");
  const list = page.getByTestId("factory-tabs-list");
  const profile = page.getByTestId("consumer-tab-profile");
  const billing = page.getByTestId("consumer-tab-billing");
  const security = page.getByTestId("consumer-tab-security");

  // Factory Options, not the unused root model's bound "billing".
  await expect(page.getByTestId("factory-tabs-state")).toHaveText("profile");
  await expect(root).toHaveAttribute("data-orientation", "vertical");
  await expect(list).toHaveAttribute("aria-orientation", "vertical");
  await expectFactoryOrientation(page, "vertical");
  const content = page.getByTestId("consumer-panel-profile");
  await expect(profile).toHaveAttribute("aria-controls", (await content.getAttribute("id")) ?? "");
  await expect(content).toHaveAttribute(
    "aria-labelledby",
    (await profile.getAttribute("id")) ?? "",
  );
  await expect(billing).toBeDisabled();
  await expect(page.getByTestId("tabs-observer")).toHaveAttribute("data-observed-value", "profile");

  // Manual vertical from the factory: arrows move focus only.
  await profile.focus();
  await page.keyboard.press("ArrowDown");
  await expect(security).toBeFocused();
  await expect(page.getByTestId("factory-tabs-state")).toHaveText("profile");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("factory-tabs-state")).toHaveText("security");
  await expect(page.getByTestId("consumer-panel-security")).toBeVisible();
  await expect(page.getByTestId("consumer-panel-profile")).toBeHidden();

  await page.getByTestId("factory-tabs-horizontal").click();
  await expect(root).toHaveAttribute("data-orientation", "horizontal");
  await expect(list).toHaveAttribute("aria-orientation", "horizontal");
  await expectFactoryOrientation(page, "horizontal");
  await security.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(profile).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("tabs-observer")).toHaveAttribute("data-observed-value", "profile");

  await page.getByTestId("factory-tabs-disable").click();
  await expect(profile).toBeDisabled();
  await expect(security).toBeDisabled();
  await security.click({ force: true });
  await expect(page.getByTestId("factory-tabs-state")).toHaveText("profile");
  await page.getByTestId("factory-tabs-select").click();
  await expect(security).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("factory-tabs-disable").click();
  // Ordinary writable factory signals never fabricate the unused root model output.
  await expect(page.getByTestId("unused-tab-outputs")).toHaveText("0");
});

test("S6: a nested Tabs root has its own State, keys and tab stop", async ({ page }, info) => {
  await fixture(page, "core", info);

  const root = page.locator('[data-tabs-case="nested"]');
  const part = (role: string) => root.locator(`[data-role="${role}"]`);

  await expect(part("inner-shared")).toHaveText("true");
  await expect(part("independent")).toHaveText("true");
  await expectTabStop(part("outer-list"), part("outer-a"));
  await expectTabStop(part("inner-list"), part("inner-x"));

  // Each part carries its own root's axis: the inner Tabs is vertical inside a horizontal one.
  for (const role of ["outer-a", "outer-b", "outer-panel-a", "outer-panel-b"]) {
    await expect(part(role)).toHaveAttribute("data-orientation", "horizontal");
  }

  for (const role of ["inner-x", "inner-y", "inner-panel-x"]) {
    await expect(part(role)).toHaveAttribute("data-orientation", "vertical");
  }

  await part("inner-x").focus();
  await page.keyboard.press("ArrowDown");
  await expect(part("inner-y")).toBeFocused();
  await expect(part("inner-value")).toHaveText("y");
  await expect(part("outer-value")).toHaveText("a");
  await expectTabStop(part("outer-list"), part("outer-a"));

  await part("outer-a").focus();
  await page.keyboard.press("ArrowRight");
  await expect(part("outer-b")).toBeFocused();
  await expect(part("outer-value")).toHaveText("b");
  await expect(part("inner-value")).toHaveText("y");
  await expect(part("outer-panel-a")).toBeHidden();
});
