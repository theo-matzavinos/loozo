import { test, expect } from "./contract-test.js";
import type { Locator, Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";

// Stepper (section 41, SP). SP1 is the package, type and documentation gates; SP2's Node half is
// in ssr-checks.mjs.

type Attributes = Record<string, string | null>;

/** The fixture as `window.stepperFixture` exposes it; only the members the cases call. */
interface StepperFixture {
  readonly flags: Record<string, { set(value: boolean): void }>;
  readonly checkoutStep: { set(value: string | null): void };
  readonly registryStep: { set(value: string | null): void };
  readonly labelsStep: { set(value: string | null): void };
  readonly draftStep: { set(value: string | null): void };
  seedCheckout(values: { name?: string; address?: string; card?: string }): void;
  seedGate(x: string, y: string): void;
  seedWhole(code: string): void;
  seedDraft(name: string): void;
  resetSkip(): void;
  releasePending(): void;
  reverseShipping(): void;
}

interface StepperWindow {
  readonly stepperFixture: StepperFixture;
  stepperFocus: string[];
}

const names = [
  "id",
  "type",
  "role",
  "tabindex",
  "hidden",
  "disabled",
  "aria-current",
  "aria-disabled",
  "aria-labelledby",
  "data-current",
  "data-complete",
  "data-invalid",
  "data-disabled",
  "data-linear",
];

/** Every attribute Stepper binds, null when absent. */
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

async function flag(page: Page, name: string, value: boolean): Promise<void> {
  await page.evaluate(
    ([name, value]) => {
      (window as unknown as StepperWindow).stepperFixture.flags[name].set(value);
    },
    [name, value] as const,
  );
}

/** Writes a root's model from outside, as an application would. */
async function write(
  page: Page,
  root: "checkoutStep" | "registryStep" | "labelsStep" | "draftStep",
  value: string | null,
): Promise<void> {
  await page.evaluate(
    ([root, value]) => {
      (window as unknown as StepperWindow).stepperFixture[root].set(value);
    },
    [root, value] as const,
  );
}

async function seed(page: Page, values: { name?: string; address?: string; card?: string }) {
  await page.evaluate((values) => {
    (window as unknown as StepperWindow).stepperFixture.seedCheckout(values);
  }, values);
}

/**
 * Records each `focusin` target (its `data-testid`, else its ID or tag), followed, for a control
 * with `aria-describedby`, by the text of the described elements as they are at that moment.
 */
async function recordFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stepper = window as unknown as StepperWindow;

    stepper.stepperFocus = [];
    document.addEventListener("focusin", (event) => {
      const target = event.target as Element;
      const label = target.getAttribute("data-testid") ?? (target.id || target.tagName);
      const described: string[] = [];

      for (const id of (target.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
        const text = document.getElementById(id)?.textContent?.trim();

        if (id !== "" && text) {
          described.push(text);
        }
      }

      if (described.length === 0) {
        stepper.stepperFocus.push(label);

        return;
      }

      stepper.stepperFocus.push(`${label}: ${described.join(" ")}`);
    });
  });
}

async function focusLog(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window as unknown as StepperWindow).stepperFocus]);
}

async function clearFocusLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFocus.length = 0;
  });
}

/**
 * Writes `value` into an input without focusing it and dispatches `input`, as browser autofill
 * does: a time-debounced field holds it as a draft, and no blur flushes it.
 */
async function autofill(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, value) => {
    (element as HTMLInputElement).value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

/** Waits `count` animation frames, so after-render work and a focus request have run. */
async function frames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let remaining = count;

        function tick(): void {
          remaining -= 1;

          if (remaining === 0) {
            resolve();

            return;
          }

          requestAnimationFrame(tick);
        }

        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function active(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const element = document.activeElement;

    if (element === null) {
      return null;
    }

    return element.getAttribute("data-testid") ?? (element.id || element.tagName);
  });
}

async function open(page: Page, info: TestInfo): Promise<void> {
  await fixture(page, "stepper", info);
  await recordFocus(page);
}

/** A Step's or Trigger's data markers, as a short string: c(urrent), x (complete), i(nvalid), d(isabled), h(idden). */
async function markers(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    let result = "";

    for (const [name, letter] of [
      ["data-current", "c"],
      ["data-complete", "x"],
      ["data-invalid", "i"],
      ["data-disabled", "d"],
      ["hidden", "h"],
    ]) {
      if (element.hasAttribute(name)) {
        result += letter;
      }
    }

    return result;
  });
}

const sections = ["checkout", "registry", "labels", "gate"] as const;
const serverParts = [
  "checkout",
  "checkout-trigger-shipping",
  "checkout-trigger-payment",
  "checkout-trigger-review",
  "checkout-shipping",
  "checkout-payment",
  "checkout-review",
  "registry-trigger-a",
  "registry-trigger-x",
  "registry-a",
  "registry-b",
  "labels-one",
  "labels-two",
  "labels-three",
  "gate-one",
];

test("SP2 server HTML carries every Trigger's, Step's and root's attributes from the same registrations and DOM order as the browser, and eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  const server: Record<string, Attributes> = {};
  const serverState: Record<string, string> = {};

  await fixture(page, "stepper", info, async () => {
    for (const id of serverParts) {
      server[id] = await attributes(out(page, id));
    }

    for (const section of sections) {
      if (section !== "labels") {
        serverState[section] = (await out(page, `${section}-state`).textContent()) ?? "";
      }
    }
  });

  const step = { id: null, type: null, role: "group", tabindex: "-1", disabled: null };
  const none = { "aria-current": null, "aria-disabled": null, "data-linear": null };
  const unmarked = {
    "data-current": null,
    "data-complete": null,
    "data-invalid": null,
    "data-disabled": null,
  };
  const trigger = {
    type: "button",
    role: null,
    tabindex: null,
    hidden: null,
    "aria-labelledby": null,
  };
  const locked = { disabled: "", "aria-disabled": "true", "data-disabled": "" };

  expect(server["checkout"]).toEqual({
    ...Object.fromEntries(names.map((name) => [name, null])),
    "data-linear": "",
  });
  expect(server["checkout-trigger-shipping"]).toEqual({
    ...trigger,
    ...unmarked,
    ...none,
    id: "checkout-trigger-shipping",
    disabled: null,
    "aria-current": "step",
    "data-current": "",
  });

  for (const value of ["payment", "review"]) {
    expect(server[`checkout-trigger-${value}`], value).toEqual({
      ...trigger,
      ...unmarked,
      ...none,
      ...locked,
      id: `checkout-trigger-${value}`,
    });
  }

  expect(server["checkout-shipping"]).toEqual({
    ...step,
    ...unmarked,
    ...none,
    id: "checkout-shipping",
    hidden: null,
    "aria-labelledby": "checkout-trigger-shipping",
    "data-current": "",
  });

  for (const value of ["payment", "review"]) {
    expect(server[`checkout-${value}`], value).toEqual({
      ...step,
      ...unmarked,
      ...none,
      id: `checkout-${value}`,
      hidden: "",
      "aria-labelledby": `checkout-trigger-${value}`,
    });
  }

  // A Trigger whose value no Step has is disabled; `focusableWhenDisabled` keeps it focusable.
  expect(server["registry-trigger-x"]).toMatchObject({
    disabled: null,
    "aria-disabled": "true",
    "data-disabled": "",
    "aria-current": null,
  });
  expect(server["registry-trigger-a"]).toMatchObject({ "aria-current": "step", disabled: null });
  expect(server["registry-a"]).toMatchObject({ hidden: null, "data-current": "" });
  expect(server["registry-b"]).toMatchObject({ hidden: "", "data-current": null });
  expect(server["labels-one"]["aria-labelledby"]).toBe("labels-trigger-one");
  expect(server["labels-two"]["aria-labelledby"]).toBeNull();
  expect(server["labels-three"]["aria-labelledby"]).toBe("labels-three-list");
  expect(server["gate-one"]).toMatchObject({ hidden: null, "data-current": "" });
  expect(serverState).toEqual({
    checkout: "shipping|0|3|false|true|true|false",
    registry: "a|0|3|false|true|false|false",
    gate: "one|0|4|false|true|false|false",
  });

  // `fixture` already proved the saved nodes were kept; their attributes are unchanged too.
  for (const id of serverParts) {
    expect(await attributes(out(page, id)), id).toEqual(server[id]);
  }

  for (const section of ["checkout", "registry", "gate"]) {
    await expect(out(page, `${section}-state`)).toHaveText(serverState[section]);
  }

  await expect(out(page, "checkout-trigger-shipping")).toHaveAccessibleName("Shipping");
  await expect(out(page, "checkout-shipping")).toHaveRole("group");
  await expect(out(page, "checkout-shipping")).toHaveAccessibleName("Shipping");
  await expect(out(page, "labels-one")).toHaveAccessibleName("One");
});

test("SP3 with the model null or naming no registered Step the first eligible Step is current without a write; the named Step becomes current when it registers, falls back while unregistered, and a user move from the fallback writes the model", async ({
  page,
}, info) => {
  await open(page, info);

  const state = out(page, "registry-state");
  const value = out(page, "registry-value");
  const log = out(page, "registry-log");

  await expect(state).toHaveText("a|0|3|false|true|false|false");
  await expect(value).toHaveText("null");

  await write(page, "registryStep", "x");
  await expect(state).toHaveText("a|0|3|false|true|false|false");
  await expect(out(page, "registry-a")).not.toHaveAttribute("hidden");

  // The named Step registers later: it becomes current, and nothing is written.
  await flag(page, "xMounted", true);
  await expect(state).toHaveText("x|3|4|true|false|false|false");
  await expect(out(page, "registry-x")).not.toHaveAttribute("hidden");
  await expect(out(page, "registry-a")).toHaveAttribute("hidden", "");
  await expect(out(page, "registry-trigger-x")).toHaveAttribute("aria-current", "step");

  // The current Step unregisters, then registers again.
  await flag(page, "xMounted", false);
  await expect(state).toHaveText("a|0|3|false|true|false|false");
  await expect(value).toHaveText("x");
  await flag(page, "xMounted", true);
  await expect(state).toHaveText("x|3|4|true|false|false|false");
  await flag(page, "xMounted", false);
  await expect(state).toHaveText("a|0|3|false|true|false|false");
  await expect(log).toHaveText("");

  // One user move from the fallback, before the match appears, writes the model.
  await out(page, "registry-next").click();
  await expect(state).toHaveText("b|1|3|true|true|false|false");
  await expect(value).toHaveText("b");
  await expect(log).toHaveText("b");
  await flag(page, "xMounted", true);
  await expect(state).toHaveText("b|1|4|true|true|false|false");
  expect(await markers(out(page, "registry-x"))).toBe("h");
});

test("SP4 ineligible Steps are skipped by Next and Previous and the fallback; with every Step ineligible nothing is current unless the model names one, which then is current although disabled", async ({
  page,
}, info) => {
  await open(page, info);

  const state = out(page, "registry-state");

  await flag(page, "aDisabled", true);
  await expect(state).toHaveText("b|1|3|false|true|false|false");
  await flag(page, "bDisabled", true);
  await expect(state).toHaveText("c|2|3|false|false|false|false");
  await flag(page, "cDisabled", true);
  await expect(state).toHaveText("null|-1|3|false|false|false|false");

  for (const value of ["a", "b", "c"]) {
    expect(await markers(out(page, `registry-${value}`)), value).toBe("dh");
    await expect(out(page, `registry-trigger-${value}`)).toBeDisabled();
  }

  await expect(out(page, "registry-next")).toBeDisabled();
  await expect(out(page, "registry-previous")).toBeDisabled();

  // An external write to an ineligible Step is authoritative; its Trigger is current and disabled.
  await write(page, "registryStep", "b");
  await expect(state).toHaveText("b|1|3|false|false|false|false");
  expect(await markers(out(page, "registry-b"))).toBe("cd");
  await expect(out(page, "registry-trigger-b")).toHaveAttribute("aria-current", "step");
  await expect(out(page, "registry-trigger-b")).toBeDisabled();

  await flag(page, "aDisabled", false);
  await flag(page, "cDisabled", false);
  await expect(state).toHaveText("b|1|3|true|true|false|false");
  await out(page, "registry-next").click();
  await expect(state).toHaveText("c|2|3|true|false|false|false");

  // Previous skips the ineligible b.
  await out(page, "registry-previous").click();
  await expect(state).toHaveText("a|0|3|false|true|false|false");
  await expect(out(page, "registry-value")).toHaveText("a");
  await expect(out(page, "registry-log")).toHaveText("c,a");
});

test("SP5 root disabled blocks every user move and disables every Trigger, the current one included, and Next and Previous, while the current Step, completion and the targets stay as they are, with an unset and with a matched model", async ({
  page,
}, info) => {
  await open(page, info);

  const state = out(page, "registry-state");
  const parts = ["a", "b", "c"];

  async function facts(): Promise<string[]> {
    const result: string[] = [];

    for (const value of parts) {
      result.push(await markers(out(page, `registry-${value}`)));
    }

    return result;
  }

  for (const model of [null, "b"]) {
    await write(page, "registryStep", model);

    const enabled = (await state.textContent()) ?? "";
    const before = await facts();

    await flag(page, "registryDisabled", true);
    await expect(state).toHaveText(enabled.replace(/false$/, "true"));
    expect(await facts()).toEqual(before);
    await expect(out(page, "registry")).toHaveAttribute("data-disabled", "");

    for (const value of parts) {
      await expect(out(page, `registry-trigger-${value}`)).toBeDisabled();
    }

    await expect(out(page, "registry-next")).toBeDisabled();
    await expect(out(page, "registry-previous")).toBeDisabled();

    const current = out(page, `registry-trigger-${model ?? "a"}`);

    await expect(current).toHaveAttribute("aria-current", "step");
    await flag(page, "registryDisabled", false);
    await expect(state).toHaveText(enabled);
    expect(await facts()).toEqual(before);
  }

  expect(await facts()).toEqual(["xh", "c", "h"]);

  // External writes stay authoritative while disabled.
  await flag(page, "registryDisabled", true);
  await write(page, "registryStep", "c");
  await expect(state).toHaveText("c|2|3|true|false|false|true");
  await expect(out(page, "registry-log")).toHaveText("");
});

test("SP6 a Trigger is disabled while no registered Step has its value and while its Step is ineligible; a focusable disabled Trigger takes focus but never moves", async ({
  page,
}, info) => {
  await open(page, info);

  const x = out(page, "registry-trigger-x");

  await expect(x).toHaveAttribute("aria-disabled", "true");
  await expect(x).not.toHaveAttribute("disabled");
  // A trusted click on a focusable disabled button, which Playwright's actionability check refuses.
  await x.click({ force: true });
  await frames(page);
  expect(await active(page)).toBe("registry-trigger-x");
  await expect(out(page, "registry-value")).toHaveText("null");
  await expect(out(page, "registry-log")).toHaveText("");

  await flag(page, "xMounted", true);
  await expect(x).not.toHaveAttribute("aria-disabled");
  await x.click();
  await expect(out(page, "registry-value")).toHaveText("x");
  await frames(page);
  // A Trigger's move queues no focus request: focus stays on it.
  expect(await active(page)).toBe("registry-trigger-x");

  await flag(page, "bDisabled", true);
  await expect(out(page, "registry-trigger-b")).toBeDisabled();
  await expect(out(page, "registry-trigger-b")).toHaveAttribute("data-disabled", "");
  expect(await markers(out(page, "registry-b"))).toBe("dh");

  // Activating the current Trigger writes nothing.
  await x.click();
  await frames(page);
  await expect(out(page, "registry-log")).toHaveText("x");
});

test("SP7 a Step is named by the first registered Trigger with its value, else its static aria-labelledby, else nothing; every Trigger of a value mirrors the Step", async ({
  page,
}, info) => {
  await open(page, info);

  const one = out(page, "labels-one");
  const three = out(page, "labels-three");

  await expect(one).toHaveAttribute("aria-labelledby", "labels-trigger-one");
  await flag(page, "oneTrigger", false);
  await expect(one).toHaveAttribute("aria-labelledby", "labels-one-heading");
  await expect(one).toHaveAccessibleName("One heading");
  await flag(page, "oneTrigger", true);
  await expect(one).toHaveAttribute("aria-labelledby", "labels-trigger-one");
  await expect(out(page, "labels-two")).not.toHaveAttribute("aria-labelledby");

  await expect(three).toHaveAttribute("aria-labelledby", "labels-three-list");
  await flag(page, "threeSheet", true);
  await expect(three).toHaveAttribute("aria-labelledby", "labels-three-list");
  await flag(page, "threeList", false);
  await expect(three).toHaveAttribute("aria-labelledby", "labels-three-sheet");
  await flag(page, "threeList", true);
  await expect(three).toHaveAttribute("aria-labelledby", "labels-three-sheet");

  await write(page, "labelsStep", "three");

  for (const copy of ["list", "sheet"]) {
    await expect(out(page, `labels-three-${copy}`)).toHaveAttribute("aria-current", "step");
    await expect(out(page, `labels-three-${copy}`)).toHaveAttribute("data-current", "");
  }

  await out(page, "labels-trigger-one").click();
  await expect(out(page, "labels-three-sheet")).not.toHaveAttribute("aria-current");
  await expect(one).not.toHaveAttribute("hidden");
});

test("SP8 linear mode gates forward moves on every eligible earlier Step, not on position: a non-linear jump, then a backward move, never touch; the next forward move touches and returns to the first known error; ineligible Steps are skipped and never complete", async ({
  page,
}, info) => {
  await open(page, info);

  const state = out(page, "gate-state");

  // Non-linear: a jump over two invalid Steps moves and touches nothing.
  await out(page, "gate-trigger-four").click();
  await expect(state).toHaveText("four|3|4|true|false|false|false");
  expect(await markers(out(page, "gate-one"))).toBe("h");
  expect(await markers(out(page, "gate-two"))).toBe("h");
  expect(await markers(out(page, "gate-three"))).toBe("xh");

  await flag(page, "gateLinear", true);
  await expect(state).toHaveText("four|3|4|true|false|true|false");

  for (const value of ["one", "two", "three"]) {
    await expect(out(page, `gate-trigger-${value}`)).toBeEnabled();
  }

  // Backward moves are never gated and touch nothing.
  await out(page, "gate-trigger-two").click();
  await expect(state).toHaveText("two|1|4|true|true|true|false");
  expect(await markers(out(page, "gate-one"))).toBe("h");
  await expect(out(page, "gate-trigger-three")).toBeDisabled();
  await expect(out(page, "gate-trigger-four")).toBeDisabled();

  // The next forward move touches one and two, and takes the user back to one's first error.
  await clearFocusLog(page);
  await out(page, "gate-next").click();
  await expect(state).toHaveText("one|0|4|false|true|true|false");
  await expect(out(page, "gate-x")).toBeFocused();
  expect(await markers(out(page, "gate-one"))).toBe("ci");
  expect(await markers(out(page, "gate-two"))).toBe("ih");
  await expect(out(page, "gate-trigger-one")).toHaveAttribute("data-invalid", "");
  await expect(out(page, "gate-trigger-two")).toHaveAttribute("data-invalid", "");
  expect(await focusLog(page)).toEqual(["gate-next", "gate-x"]);

  // An ineligible Step between the current one and the target is skipped.
  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFixture.seedGate("1", "2");
  });
  await flag(page, "threeIneligible", true);
  await out(page, "gate-next").click();
  await expect(state).toHaveText("two|1|4|true|true|true|false");
  await expect(out(page, "gate-two")).toBeFocused();
  await out(page, "gate-next").click();
  await expect(state).toHaveText("four|3|4|true|false|true|false");
  expect(await markers(out(page, "gate-one"))).toBe("xh");
  expect(await markers(out(page, "gate-two"))).toBe("xh");
  expect(await markers(out(page, "gate-three"))).toBe("dh");
  await expect(out(page, "gate-trigger-three")).toBeDisabled();
  await out(page, "gate-previous").click();
  await expect(state).toHaveText("two|1|4|true|true|true|false");
});

test("SP9 Continue on an invalid Step touches it and focuses its first invalid control; a valid Continue moves and the new Step takes focus although its own Continue was destroyed; Back focuses the earlier Step; a Trigger's move leaves focus on it and the current Trigger writes nothing", async ({
  page,
}, info) => {
  await open(page, info);

  const state = out(page, "checkout-state");

  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-name")).toBeFocused();
  await expect(out(page, "checkout-name-error")).toBeVisible();
  await expect(out(page, "checkout-address-error")).toBeVisible();
  await expect(out(page, "checkout-value")).toHaveText("null");
  expect(await markers(out(page, "checkout-shipping"))).toBe("ci");
  await expect(out(page, "checkout-trigger-shipping")).toHaveAttribute("data-invalid", "");
  await expect(out(page, "checkout-trigger-payment")).toBeDisabled();
  expect((await focusLog(page)).at(-1)).toBe("checkout-name: Enter a name");

  await out(page, "checkout-name").fill("Theo");
  await out(page, "checkout-address").fill("Main");
  await expect(out(page, "checkout-trigger-payment")).toBeEnabled();
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await expect(state).toHaveText("payment|1|3|true|true|true|false");
  await expect(out(page, "checkout-payment")).toBeFocused();
  expect(await focusLog(page)).toEqual(["checkout-shipping-next", "checkout-payment"]);
  expect(await markers(out(page, "checkout-shipping"))).toBe("xh");
  await expect(out(page, "checkout-trigger-shipping")).toHaveAttribute("data-complete", "");

  await out(page, "checkout-payment-previous").click();
  await expect(state).toHaveText("shipping|0|3|false|true|true|false");
  await expect(out(page, "checkout-shipping")).toBeFocused();

  await out(page, "checkout-trigger-payment").click();
  await expect(state).toHaveText("payment|1|3|true|true|true|false");
  await frames(page);
  expect(await active(page)).toBe("checkout-trigger-payment");
  await out(page, "checkout-trigger-payment").click();
  await out(page, "checkout-trigger-shipping").click();
  await expect(state).toHaveText("shipping|0|3|false|true|true|false");
  await frames(page);
  expect(await active(page)).toBe("checkout-trigger-shipping");
  await expect(out(page, "checkout-log")).toHaveText("payment,shipping,payment,shipping");
});

test("SP10 Continue on Payment while Shipping, earlier, has a known error moves back to Shipping and focuses Name once, with its rendered error already described", async ({
  page,
}, info) => {
  await open(page, info);
  await seed(page, { name: "Theo", address: "Main", card: "4242" });
  await write(page, "checkoutStep", "payment");
  await expect(out(page, "checkout-payment-next")).toBeVisible();
  await seed(page, { name: "" });
  await clearFocusLog(page);

  await out(page, "checkout-payment-next").click();
  await expect(out(page, "checkout-value")).toHaveText("shipping");
  await expect(out(page, "checkout-name")).toBeFocused();

  const log = await focusLog(page);

  expect(log.at(-1)).toBe("checkout-name: Enter a name");
  expect(log.filter((entry) => entry.startsWith("checkout-name"))).toHaveLength(1);
  await expect(out(page, "checkout-log")).toHaveText("shipping");
  expect(await markers(out(page, "checkout-shipping"))).toBe("ci");
  await expect(out(page, "checkout-address-error")).toHaveCount(0);
});

test("SP11 a blocker that is only pending takes the user nowhere; a known error after it is focused without moving, and the move goes through once the check passes", async ({
  page,
}, info) => {
  await open(page, info);
  await flag(page, "pendingOn", true);
  await expect(out(page, "pending-shipping-pending")).toHaveText("true");

  const next = out(page, "pending-next");

  await next.click();
  await expect(out(page, "pending-card")).toBeFocused();
  await expect(out(page, "pending-value")).toHaveText("payment");
  expect(await markers(out(page, "pending-shipping"))).toBe("h");
  expect(await markers(out(page, "pending-payment"))).toBe("ci");

  await out(page, "pending-card").fill("4242");
  await clearFocusLog(page);
  await next.click();
  await frames(page, 4);
  await expect(out(page, "pending-value")).toHaveText("payment");
  expect(await active(page)).toBe("pending-next");
  expect(await focusLog(page)).toEqual(["pending-next"]);

  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFixture.releasePending();
  });
  await expect(out(page, "pending-shipping-pending")).toHaveText("false");
  await next.click();
  await expect(out(page, "pending-value")).toHaveText("review");
  await expect(out(page, "pending-review")).toBeFocused();
});

test("SP12 the touch flushes a draft both ways: a valid draft opens the gate on the same click, and an invalid draft over a committed-valid Step closes it and takes focus to the control", async ({
  page,
}, info) => {
  await open(page, info);
  await seed(page, { address: "Main" });
  await out(page, "checkout-name").click();
  await page.keyboard.type("Theo");
  await expect(out(page, "checkout-trigger-payment")).toBeDisabled();
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-value")).toHaveText("payment");
  await expect(out(page, "checkout-payment")).toBeFocused();

  await out(page, "checkout-trigger-shipping").click();
  await expect(out(page, "checkout-name")).toHaveValue("Theo");
  await out(page, "checkout-name").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  // The draft is buffered until blur: the Step is still valid, so Payment's Trigger is enabled.
  await expect(out(page, "checkout-trigger-payment")).toBeEnabled();
  // Name keeps focus through the press, so its draft is flushed inside Continue's own activation;
  // a blur at mousedown would render Name's error under the pointer before mouseup, and some
  // engines then dispatch no click.
  await flag(page, "preventMousedown", true);
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-name")).toBeFocused();
  await expect(out(page, "checkout-value")).toHaveText("shipping");
  await expect(out(page, "checkout-trigger-payment")).toBeDisabled();
  expect((await focusLog(page)).at(-1)).toBe("checkout-name: Enter a name");
  await expect(out(page, "checkout-log")).toHaveText("payment,shipping");
});

test("SP13 a forward Trigger whose own activation focus flushes an invalid draft keeps the user on the Step and focuses the control once, with mousedown's default prevented", async ({
  page,
}, info) => {
  await open(page, info);
  await seed(page, { name: "Theo", address: "Main", card: "4242" });
  await flag(page, "preventMousedown", true);

  const review = out(page, "checkout-trigger-review");

  await out(page, "checkout-name").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(review).toBeEnabled();
  await clearFocusLog(page);
  await review.click();
  await expect(out(page, "checkout-name")).toBeFocused();
  await expect(out(page, "checkout-value")).toHaveText("null");
  await expect(review).toBeDisabled();
  expect(await focusLog(page)).toEqual(["checkout-trigger-review", "checkout-name: Enter a name"]);
  await expect(out(page, "checkout-log")).toHaveText("");
});

test("SP14 focus after a move still runs when mousedown's default is prevented while a control outside the Steps had focus, is the application's when it moved it, and runs once for two moves before a render and for a nested move from valueChange", async ({
  page,
}, info) => {
  await open(page, info);
  await seed(page, { name: "Theo", address: "Main", card: "4242" });

  // Mousedown's default prevented while a control outside the Steps keeps focus: the activating
  // Next focuses itself, so the request still runs.
  await flag(page, "footer", true);
  await flag(page, "preventMousedown", true);
  await out(page, "checkout-notes").fill("Leave at the door");
  await expect(out(page, "checkout-notes")).toBeFocused();
  await out(page, "checkout-footer-next").click();
  await expect(out(page, "checkout-value")).toHaveText("payment");
  await expect(out(page, "checkout-payment")).toBeFocused();
  await flag(page, "preventMousedown", false);

  // A consumer (click) on Continue focuses elsewhere: it wins.
  await write(page, "checkoutStep", "shipping");
  await flag(page, "steal", true);
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-value")).toHaveText("payment");
  await frames(page);
  expect(await active(page)).toBe("checkout-elsewhere");
  await flag(page, "steal", false);

  // Two moves before one render: one focus, on the final Step.
  await clearFocusLog(page);
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>("[data-testid=checkout-footer-next]")?.click();
    document.querySelector<HTMLButtonElement>("[data-testid=checkout-footer-previous]")?.click();
  });
  await expect(out(page, "checkout-value")).toHaveText("payment");
  await expect(out(page, "checkout-payment")).toBeFocused();
  expect(await focusLog(page)).toEqual([
    "checkout-footer-next",
    "checkout-footer-previous",
    "checkout-payment",
  ]);

  // A nested move from valueChange reserves a later request, which wins.
  await write(page, "checkoutStep", "shipping");
  await flag(page, "chain", true);
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-value")).toHaveText("review");
  await expect(out(page, "checkout-review")).toBeFocused();
  expect(await focusLog(page)).toEqual([
    "checkout-shipping-next",
    "checkout-footer-next",
    "checkout-review",
  ]);
  await expect(out(page, "checkout-log")).toHaveText(
    "payment,payment,review,payment,payment,review",
  );
});

test("SP15 the error focus target is the first bound invalid control inside the Step in live DOM order that actually takes focus: a hidden duplicate falls through, and a keyed reorder wins over the summary's order", async ({
  page,
}, info) => {
  await open(page, info);
  await flag(page, "hiddenDuplicate", true);
  await expect(out(page, "checkout-name-hidden")).toBeAttached();
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-name")).toBeFocused();
  await flag(page, "hiddenDuplicate", false);

  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFixture.reverseShipping();
  });
  await expect(out(page, "checkout-shipping").locator("input").first()).toHaveAttribute(
    "data-testid",
    "checkout-address",
  );
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-address")).toBeFocused();
});

test("SP16 without a focusable bound control of its errors inside the Step, the Step itself takes focus: a whole form whose error is bound in another Step, and an error of the tree itself", async ({
  page,
}, info) => {
  await open(page, info);

  const next = out(page, "whole-next");

  await next.click();
  await expect(out(page, "whole-a")).toBeFocused();
  await expect(out(page, "whole-value")).toHaveText("null");

  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFixture.seedWhole("X");
  });
  await next.click();
  await expect(out(page, "whole-value")).toHaveText("b");
  await next.click();
  await expect(out(page, "whole-value")).toHaveText("c");
  await next.click();
  await expect(out(page, "whole-c")).toBeFocused();
  await expect(out(page, "whole-value")).toHaveText("c");
  expect(await markers(out(page, "whole-c"))).toBe("ci");
});

test("SP17 a hostDirectives composer replaces every part's Options: a plain-signal value, a required linear input, a Step's value and field under the consumer's names and a Trigger's derived ID, all live when rebound", async ({
  page,
}, info) => {
  await open(page, info);

  const details = out(page, "flow-details");

  await expect(out(page, "flow-trigger-details")).toHaveAttribute("id", "flow-trigger-details");
  await expect(details).toHaveAttribute("aria-labelledby", "flow-trigger-details");
  await expect(out(page, "flow-trigger-confirm")).toBeDisabled();
  await expect(out(page, "flow-value")).toHaveText("details|details");

  await out(page, "flow-next").click();
  await expect(out(page, "flow-email")).toBeFocused();
  await expect(out(page, "flow-details-state")).toHaveText("true|true");

  // The consumer's field binding is live: without it the Step never blocks.
  await out(page, "flow-unbind").click();
  await expect(out(page, "flow-trigger-confirm")).toBeEnabled();
  await expect(out(page, "flow-details-state")).toHaveText("true|false");

  // Rebinding the Step's value unpairs its Trigger; rebinding the Trigger's value, and so its
  // derived ID, pairs them again.
  const confirm = out(page, "flow-confirm");
  const trigger = out(page, "flow-trigger-confirm");

  await expect(confirm).toHaveAttribute("aria-labelledby", "flow-trigger-confirm");
  await out(page, "flow-rename-step").click();
  await expect(confirm).not.toHaveAttribute("aria-labelledby");
  await expect(trigger).toBeDisabled();
  await out(page, "flow-rename-trigger").click();
  await expect(trigger).toHaveAttribute("id", "flow-trigger-review");
  await expect(trigger).toBeEnabled();
  await expect(confirm).toHaveAttribute("aria-labelledby", "flow-trigger-review");
  await out(page, "flow-next").click();
  await expect(out(page, "flow-value")).toHaveText("review|review");
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleName("Confirm");
  await expect(trigger).toHaveAttribute("aria-current", "step");
});

test("SP20 a draft still buffered when a move starts, as autofill leaves one, is flushed by the move's own touch both ways, for Continue and a forward Trigger", async ({
  page,
}, info) => {
  // Five scenarios; a failing soft check waits 5 s, so a red run still reaches every one.
  test.setTimeout(120_000);
  await open(page, info);

  const name = out(page, "draft-name");
  const committed = out(page, "draft-committed");
  const value = out(page, "draft-value");

  /** Step one current with `stored` committed, then `draft` written into Name without focus. */
  async function start(stored: string, draft: string): Promise<void> {
    await write(page, "draftStep", "one");
    await page.evaluate((stored) => {
      (window as unknown as StepperWindow).stepperFixture.seedDraft(stored);
    }, stored);
    await expect(out(page, "draft-one")).not.toHaveAttribute("hidden");
    await out(page, "draft-one").focus();
    await autofill(name, draft);
    await expect(committed).toHaveText(stored);
  }

  // Each outcome is soft and each scenario starts over, so every outcome is checked.
  // A valid draft over an empty committed value opens the gate on Continue's own click.
  await start("", "Theo");
  await expect(out(page, "draft-trigger-two")).toBeDisabled();
  await out(page, "draft-next").click();
  await expect.soft(value).toHaveText("two", { timeout: 5_000 });
  await expect.soft(committed).toHaveText("Theo", { timeout: 5_000 });
  await expect.soft(out(page, "draft-two")).toBeFocused({ timeout: 5_000 });

  // An empty draft over a committed-valid value closes it: the error takes focus.
  await start("Theo", "");
  await expect(out(page, "draft-trigger-two")).toBeEnabled();
  await out(page, "draft-next").click();
  await expect.soft(name).toBeFocused({ timeout: 5_000 });
  await expect.soft(value).toHaveText("one", { timeout: 5_000 });
  await expect.soft(committed).toHaveText("", { timeout: 5_000 });

  // The same two outcomes through a forward Trigger.
  await start("Theo", "");
  await expect(out(page, "draft-trigger-two")).toBeEnabled();
  await out(page, "draft-trigger-two").click();
  await expect.soft(name).toBeFocused({ timeout: 5_000 });
  await expect.soft(value).toHaveText("one", { timeout: 5_000 });
  await expect.soft(committed).toHaveText("", { timeout: 5_000 });

  await start("Theo", "Ada");
  await out(page, "draft-trigger-three").click();
  await expect.soft(value).toHaveText("three", { timeout: 5_000 });
  await expect.soft(committed).toHaveText("Ada", { timeout: 5_000 });
  await frames(page);
  expect.soft(await active(page)).toBe("draft-trigger-three");

  // A forward Trigger whose own focus closes the gate on committed values (a requirement the
  // committed empty nickname fails turns on): only the touch, flushing the buffered nickname,
  // reopens it.
  await start("Theo", "Theo");
  await autofill(out(page, "draft-nick"), "Ada");
  await flag(page, "requireNick", true);
  await expect(out(page, "draft-trigger-two")).toBeEnabled();
  await out(page, "draft-trigger-two").click();
  await expect.soft(value).toHaveText("two", { timeout: 5_000 });
  await expect.soft(out(page, "draft-nick-committed")).toHaveText("Ada", { timeout: 5_000 });
  await flag(page, "requireNick", false);
});

test("SP21 a forward Trigger blocked by a known error on a Step between the current Step and its target moves there and focuses it, unless a pending-only blocker comes first, when nothing moves or focuses", async ({
  page,
}, info) => {
  await open(page, info);

  const value = out(page, "skip-value");
  const card = out(page, "skip-card");
  const three = out(page, "skip-trigger-three");

  await expect(three).toBeEnabled();
  await autofill(card, "");
  await three.click();
  await expect(value).toHaveText("two");
  await expect(card).toBeFocused();
  expect(await markers(out(page, "skip-two"))).toBe("ci");

  // A pending-only blocker before that Step: nothing moves, nothing is focused.
  await page.evaluate(() => {
    (window as unknown as StepperWindow).stepperFixture.resetSkip();
  });
  await expect(value).toHaveText("one");
  await out(page, "skip-one").focus();
  await expect(three).toBeEnabled();
  await autofill(out(page, "skip-code"), "check");
  await autofill(card, "");
  await clearFocusLog(page);
  await three.click();
  await expect(out(page, "skip-pending")).toHaveText("true");
  await frames(page, 4);
  await expect(value).toHaveText("one");
  // No focus request: the only focus is the Trigger's own activation focus. The touch locks the
  // Trigger (Step one is pending), and a natively disabled button loses focus to the page.
  expect(await focusLog(page)).toEqual(["skip-trigger-three"]);
  await expect(three).toBeDisabled();
  expect(await markers(out(page, "skip-one"))).toBe("c");
});

test("SP22 a root whose disabled switch turns on during the move's own touch stops the move: neither a forward move nor a return to an earlier error happens", async ({
  page,
}, info) => {
  await open(page, info);

  // Valid and untouched: the touch locks the root before the move.
  await expect(out(page, "lock-a-next")).toBeEnabled();
  await out(page, "lock-a-next").click();
  await expect(out(page, "lock-a")).toHaveAttribute("data-disabled", "");
  await frames(page, 4);
  // Soft, so the second half also runs when the first one fails.
  await expect.soft(out(page, "lock-a-value")).toHaveText("null");
  expect.soft(await markers(out(page, "lock-a-one"))).toBe("c");
  await expect.soft(out(page, "lock-a-next")).toBeDisabled();

  // An earlier known error: the touch locks the root before the return to it.
  await out(page, "lock-b-next").click();
  await expect(out(page, "lock-b")).toHaveAttribute("data-disabled", "");
  await frames(page, 4);
  await expect.soft(out(page, "lock-b-value")).toHaveText("two");
  expect.soft(await markers(out(page, "lock-b-two"))).toBe("c");

  // A lock bound in the consumer's template reaches the root at the next change detection: the
  // move whose touch turns it on goes through, and the lock disables the following one.
  await out(page, "lock-c-next").click();
  await expect(out(page, "lock-c-value")).toHaveText("two");
  await expect(out(page, "lock-c")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "lock-c-next")).toBeDisabled();
});

test("SP23 the error focus never takes focus back from the application: a candidate whose focus handler hands focus on ends the request there, and one whose handler makes another Step current ends it too", async ({
  page,
}, info) => {
  await open(page, info);

  // Name's focus handler hands focus to an application element: no further candidate, no Step.
  await flag(page, "handoff", true);
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-elsewhere")).toBeFocused();
  await frames(page, 4);
  expect(await active(page)).toBe("checkout-elsewhere");
  // Name's focusin may not be logged: its own focus handler moves focus on first.
  const handoff = await focusLog(page);

  expect(handoff.at(-1)).toBe("checkout-elsewhere");
  expect(handoff.filter((entry) => entry.startsWith("checkout-address"))).toEqual([]);
  expect(handoff.filter((entry) => entry === "checkout-shipping")).toEqual([]);
  await flag(page, "handoff", false);

  // Name's focus handler makes Payment current and puts focus back on Continue: the request is
  // for a Step no longer current, so it ends without trying Address.
  await flag(page, "jump", true);
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await expect(out(page, "checkout-value")).toHaveText("payment");
  await frames(page, 4);
  const log = await focusLog(page);

  expect(log.filter((entry) => entry.startsWith("checkout-address"))).toEqual([]);
  expect(log.filter((entry) => entry === "checkout-shipping")).toEqual([]);
  await flag(page, "jump", false);
  await out(page, "checkout-payment-previous").click();
  await expect(out(page, "checkout-value")).toHaveText("shipping");

  // Name's focus handler puts focus straight back on Continue: the active element ends where it
  // started, but focus moved, so the request ends and Address never takes it.
  await flag(page, "bounce", true);
  await clearFocusLog(page);
  await out(page, "checkout-shipping-next").click();
  await frames(page, 4);
  expect(await active(page)).toBe("checkout-shipping-next");
  const bounce = await focusLog(page);

  expect(bounce.filter((entry) => entry.startsWith("checkout-address"))).toEqual([]);
  expect(bounce.filter((entry) => entry === "checkout-shipping")).toEqual([]);
  await flag(page, "bounce", false);
});

/**
 * Runs `act` before the fixture hydrates: eager holds the application's bootstrap; incremental
 * releases it and holds the fixture's own chunk, which the action's interaction requests.
 */
async function beforeHydration(page: Page, info: TestInfo, act: () => Promise<void>) {
  const incremental = info.project.metadata.hydration === "incremental";
  const release = await bootstrapHeld(page, "/stepper", info);

  if (!incremental) {
    await act();
    await expect(out(page, "replay-value")).toHaveText("null");
    release();
    await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

    return;
  }

  let releaseChunk!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  let held = false;

  await page.route(
    (url) => /\.m?js$/.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      const source = await response.text();

      if (source.includes("Attach stepper behavior")) {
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
  await expect(out(page, "replay-value")).toHaveText("null");
  releaseChunk();
}

for (const [name, target] of [
  ["Continue", "replay-next"],
  ["the Trigger", "replay-trigger-two"],
] as const) {
  test(`SP18 ${name} clicked before hydration replays once after it and writes the model once, while the Triggers' locks change as the Steps register`, async ({
    page,
  }, info) => {
    await beforeHydration(page, info, async () => {
      // Trigger two's native `disabled` writes from here on: its Steps register in a child
      // component's view, after its first binding pass, so attaching locks it, then unlocks it.
      await out(page, "replay-trigger-two").evaluate((node) => {
        const writes: string[] = [];

        (window as unknown as { replayLockWrites: string[] }).replayLockWrites = writes;
        new MutationObserver((records) => {
          for (const record of records) {
            // The attribute's value before this write: absent means it was just added.
            writes.push(record.oldValue === null ? "locked" : "unlocked");
          }
        }).observe(node, {
          attributes: true,
          attributeFilter: ["disabled"],
          attributeOldValue: true,
        });
      });
      await out(page, target).click();
    });
    await expect(page.locator("acceptance-stepper-fixture")).toHaveAttribute(
      "data-client-rendered",
      "true",
    );
    await expect(out(page, "replay-value")).toHaveText("two");
    await frames(page, 4);
    await expect(out(page, "replay-log")).toHaveText("two");
    // The button's own listener counts deliveries: the click reached it exactly once.
    await expect(out(page, "replay-clicks")).toHaveText("1");
    await expect(out(page, "replay-two")).not.toHaveAttribute("hidden");
    // The lock changed while the parts registered: locked, then unlocked again.
    const lockWrites = await page.evaluate(
      () => (window as unknown as { replayLockWrites: string[] }).replayLockWrites,
    );

    expect(lockWrites.indexOf("locked")).toBeGreaterThanOrEqual(0);
    expect(lockWrites.lastIndexOf("unlocked")).toBeGreaterThan(lockWrites.indexOf("locked"));
    await expect(out(page, "replay-trigger-two")).not.toHaveAttribute("disabled");

    if (target === "replay-next") {
      await expect(out(page, "replay-two")).toBeFocused();
    }
  });
}

test("SP19 a Trigger in its own deferred block isn't registered until it renders or hydrates: its Step falls back to its static name, a dehydrated Trigger keeps its server state, and both converge on the same nodes", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  const two = page.locator("#split-two");
  const trigger = out(page, "split-trigger-two");
  const server: Record<string, Attributes> = {};
  let serverTriggers = 0;

  await fixture(page, "stepper-split", info, async () => {
    server["two"] = await attributes(two);
    serverTriggers = await trigger.count();

    if (serverTriggers > 0) {
      server["trigger"] = await attributes(trigger);
      await trigger.evaluate((node) => {
        (window as unknown as { serverTriggerTwo: Element }).serverTriggerTwo = node;
      });
    }

    await two.evaluate((node) => {
      (window as unknown as { serverStepTwo: Element }).serverStepTwo = node;
    });
  });

  if (!incremental) {
    // Without incremental hydration the server renders the block's placeholder; the browser
    // renders the Trigger once the block loads, and it names the Step from then on.
    expect(serverTriggers).toBe(0);
    expect(server["two"]["aria-labelledby"]).toBe("split-two-heading");
    await expect(two).toHaveAttribute("aria-labelledby", "split-trigger-two");
    await expect(trigger).toBeDisabled();
    await out(page, "split-name").fill("Theo");
    await out(page, "split-next").click();
    await expect(out(page, "split-value")).toHaveText("two");
    await expect(trigger).toHaveAttribute("aria-current", "step");
    await expect(trigger).toBeEnabled();
  } else {
    expect(server["two"]["aria-labelledby"]).toBe("split-trigger-two");
    expect(server["trigger"]).toMatchObject({ disabled: "", "aria-current": null });

    await expect(two).toHaveAttribute("aria-labelledby", "split-two-heading");
    await expect(trigger).toBeDisabled();

    await out(page, "split-name").fill("Theo");
    await out(page, "split-next").click();
    await expect(out(page, "split-value")).toHaveText("two");
    await expect(two).not.toHaveAttribute("hidden");
    await frames(page, 4);
    // Still dehydrated: the server's state.
    await expect(trigger).toBeDisabled();
    await expect(trigger).not.toHaveAttribute("aria-current");

    await trigger.scrollIntoViewIfNeeded();
    await expect(trigger).toHaveAttribute("aria-current", "step");
    await expect(trigger).toBeEnabled();
    await expect(two).toHaveAttribute("aria-labelledby", "split-trigger-two");
    // The Trigger's own hydration kept its server node.
    expect(
      await trigger.evaluate(
        (node) => node === (window as unknown as { serverTriggerTwo: Element }).serverTriggerTwo,
      ),
    ).toBe(true);
  }

  expect(
    await two.evaluate(
      (node) => node === (window as unknown as { serverStepTwo: Element }).serverStepTwo,
    ),
  ).toBe(true);
});
