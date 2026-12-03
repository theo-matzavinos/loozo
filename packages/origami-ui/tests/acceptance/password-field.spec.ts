import { test, expect } from "./contract-test.js";
import type { ErrorRecord } from "./contract-test.js";
import type { Locator, Page } from "playwright/test";
import { attachFile, bootstrapHeld, fixture, stopRetentionObservation } from "./observation.js";

// Password field (section 46, PW). PW1 is also the package, type, documentation and Node gates.

type Attributes = Record<string, string | null>;

const names = [
  "type",
  "id",
  "spellcheck",
  "autocapitalize",
  "autocorrect",
  "autocomplete",
  "aria-pressed",
  "aria-controls",
  "aria-describedby",
  "aria-invalid",
  "aria-required",
  "data-visible",
  "disabled",
  "aria-disabled",
  "data-disabled",
];

const generatedServerId = /^og-password-field-input-s\d+$/;

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

/** Every attribute a password part binds, composes or promises not to, null when absent. */
async function attributes(locator: Locator): Promise<Attributes> {
  return locator.evaluate((element, names) => {
    const result: Record<string, string | null> = {};

    for (const name of names) {
      result[name] = element.getAttribute(name);
    }

    return result;
  }, names);
}

/** Only the attributes that are present. */
function present(attributes: Attributes): Attributes {
  const result: Attributes = {};

  for (const [name, value] of Object.entries(attributes)) {
    if (value !== null) {
      result[name] = value;
    }
  }

  return result;
}

/** The unit's root, Input and Toggle attributes, keyed `root`, `input` and `toggle`. */
async function unit(page: Page, prefix: string): Promise<Record<string, Attributes>> {
  return {
    root: present(await attributes(out(page, `${prefix}-root`))),
    input: present(await attributes(out(page, `${prefix}-input`))),
    toggle: present(await attributes(out(page, `${prefix}-toggle`))),
  };
}

/** Attaches a fixture opened with `bootstrapHeld`, without the shared retention check. */
async function attach(page: Page): Promise<void> {
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await stopRetentionObservation(page);
}

/** Waits two frames: a write a press makes, or Angular's replay, has rendered by then. */
async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** A unit's visibility everywhere Origami shows it: `type`, `aria-pressed` and the markers. */
async function shown(page: Page, prefix: string, visible: boolean): Promise<void> {
  const input = out(page, `${prefix}-input`);
  const toggle = out(page, `${prefix}-toggle`);

  await expect
    .poll(() => input.evaluate((element: HTMLInputElement) => element.type))
    .toBe(visible ? "text" : "password");
  await expect(toggle).toHaveAttribute("aria-pressed", String(visible));

  for (const part of [out(page, `${prefix}-root`), input, toggle]) {
    if (visible) {
      await expect(part).toHaveAttribute("data-visible", "");
    } else {
      await expect(part).not.toHaveAttribute("data-visible", /.*/);
    }
  }
}

async function inputType(page: Page, testId: string): Promise<string> {
  return out(page, testId).evaluate((element: HTMLInputElement) => element.type);
}

/**
 * Counts the `submit` and `reset` capture listeners on `document` and the `pagehide` listeners on
 * `window` that are added and not yet removed, from before the application loads.
 */
async function countListeners(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const active = {
      submit: new Set<unknown>(),
      reset: new Set<unknown>(),
      pagehide: new Set<unknown>(),
    };
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const tracked = (target: EventTarget, type: string, options: unknown): Set<unknown> | null => {
      const capture =
        options === true ||
        (typeof options === "object" &&
          options !== null &&
          (options as { capture?: boolean }).capture === true);

      if (target === document && capture && (type === "submit" || type === "reset")) {
        return active[type];
      }

      if (target === window && type === "pagehide") {
        return active.pagehide;
      }

      return null;
    };

    EventTarget.prototype.addEventListener = function (type, listener, options) {
      tracked(this, type, options)?.add(listener);
      add.call(this, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      const set = tracked(this, type, options);
      const record = window as unknown as {
        removalProbe?: () => string;
        removalSamples?: string[];
      };

      // A probe the case installs, read synchronously as Origami removes a listener.
      if (set?.has(listener) && type === "submit" && record.removalProbe !== undefined) {
        (record.removalSamples ??= []).push(record.removalProbe());
      }

      set?.delete(listener);
      remove.call(this, type, listener, options);
    };
    (window as unknown as { passwordListeners: () => Record<string, number> }).passwordListeners =
      () => ({
        submit: active.submit.size,
        reset: active.reset.size,
        pagehide: active.pagehide.size,
      });
  });
}

/**
 * Records the `type` of the element with `testId` each time `console.error` is called, which the
 * default ErrorHandler does synchronously when it reports an error.
 */
async function sampleOnError(page: Page, testId: string): Promise<void> {
  await page.addInitScript((testId) => {
    const record = window as unknown as { errorSamples: string[] };
    const original = console.error.bind(console);

    record.errorSamples = [];
    console.error = (...args: unknown[]) => {
      const element = document.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);

      if (element !== null) {
        record.errorSamples.push(element.type);
      }

      original(...args);
    };
  }, testId);
}

async function errorSamples(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { errorSamples: string[] }).errorSamples);
}

async function listenerCounts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() =>
    (window as unknown as { passwordListeners: () => Record<string, number> }).passwordListeners(),
  );
}

/** Saves each element under its name on the window, for identity checks after hydration. */
async function saveNodes(page: Page, testIds: readonly string[]): Promise<void> {
  await page.evaluate((testIds) => {
    const saved = ((
      window as unknown as { passwordNodes?: Record<string, Element> }
    ).passwordNodes ??= {});

    for (const id of testIds) {
      saved[id] = document.querySelector(`[data-testid="${id}"]`)!;
    }
  }, testIds);
}

/** The saved names whose element is no longer the one in the document. */
async function replacedNodes(page: Page, testIds: readonly string[]): Promise<string[]> {
  return page.evaluate((testIds) => {
    const saved = (window as unknown as { passwordNodes: Record<string, Element> }).passwordNodes;
    const replaced: string[] = [];

    for (const id of testIds) {
      if (saved[id] !== document.querySelector(`[data-testid="${id}"]`)) {
        replaced.push(id);
      }
    }

    return replaced;
  }, testIds);
}

const hiddenInput = {
  type: "password",
  spellcheck: "false",
  autocapitalize: "off",
  autocorrect: "off",
};

function enabledToggle(controls: string | undefined): Attributes {
  const result: Attributes = { type: "button", "aria-pressed": "false" };

  if (controls !== undefined) {
    result["aria-controls"] = controls;
  }

  return result;
}

const disabledToggleAttributes = { disabled: "", "aria-disabled": "true", "data-disabled": "" };

/** Every unit of the `password-field` fixture that hydrates without an intended change. */
const steadyUnits = [
  "login",
  "owner",
  "root-disabled",
  "field-disabled",
  "fieldset",
  "readonly",
  "factory",
  "existing",
  "outer",
  "inner",
  "authored",
  "composed",
  "before",
  "after",
] as const;

/** The server's or hydrated attributes of every steady unit, IDs read from the Input. */
async function steadyAttributes(page: Page): Promise<Record<string, Record<string, Attributes>>> {
  const result: Record<string, Record<string, Attributes>> = {};

  for (const prefix of steadyUnits) {
    result[prefix] = await unit(page, prefix);
  }

  return result;
}

function expectSteady(server: Record<string, Record<string, Attributes>>): void {
  for (const prefix of steadyUnits) {
    const { root, input, toggle } = server[prefix]!;

    expect(root, `${prefix} root`).toEqual({});
    expect(input["type"], `${prefix} type`).toBe("password");
    expect(input["spellcheck"], prefix).toBe("false");
    expect(input["autocapitalize"], prefix).toBe("off");
    expect(input["autocorrect"], prefix).toBe("off");
    expect(input["data-visible"], prefix).toBeUndefined();
    expect(toggle["type"], prefix).toBe("button");
    expect(toggle["aria-pressed"], prefix).toBe("false");
    expect(toggle["aria-controls"], `${prefix} controls`).toBe(input["id"]);
    expect(toggle["data-visible"], prefix).toBeUndefined();
  }

  expect(server["login"]!.input).toEqual({
    ...hiddenInput,
    id: expect.stringMatching(generatedServerId),
    autocomplete: "current-password",
    "aria-describedby": expect.stringMatching(/^og-field-description-s\d+$/),
  });
  expect(server["owner"]!.input["autocomplete"]).toBe("new-password");
  expect(server["root-disabled"]!.toggle).toEqual({
    ...enabledToggle(server["root-disabled"]!.input["id"]!),
    ...disabledToggleAttributes,
  });
  expect(server["field-disabled"]!.input["disabled"]).toBe("");
  expect(server["field-disabled"]!.toggle).toEqual({
    ...enabledToggle(server["field-disabled"]!.input["id"]!),
    ...disabledToggleAttributes,
  });
  // A `<fieldset disabled>` disables the Toggle natively; Origami adds nothing.
  expect(server["fieldset"]!.toggle).toEqual(enabledToggle(server["fieldset"]!.input["id"]!));
  expect(server["readonly"]!.toggle).toEqual(enabledToggle(server["readonly"]!.input["id"]!));
  expect(server["authored"]!.input).toEqual({
    ...hiddenInput,
    id: "pw-authored",
    autocomplete: "new-password",
    "aria-describedby": "pw-authored-description pw-authored-tip",
  });
  expect(server["composed"]!.input).toEqual({
    ...hiddenInput,
    id: "pw-composed-input",
    autocomplete: "new-password",
  });
}

test("PW1 server HTML renders every Input hidden with its text attributes and ID, every Toggle unpressed with aria-controls and its Button attributes, no marker, whatever the Toggle's order, also for an Input in a child view; eager and incremental hydration keep the nodes and the attributes", async ({
  page,
}, info) => {
  let server: Record<string, Record<string, Attributes>> = {};
  let raw = "";

  await fixture(page, "password-field", info, async () => {
    server = await steadyAttributes(page);
    raw = await (await page.request.get("/password-field")).text();
    await saveNodes(
      page,
      steadyUnits.flatMap((prefix) => [`${prefix}-input`, `${prefix}-toggle`]),
    );
  });

  expectSteady(server);
  // Raw server HTML: no Origami part renders `type="text"` or a marker, and every Toggle is
  // unpressed, also for the visible start.
  expect(raw).not.toMatch(/<input[^>]*type="text"/);
  expect(raw).not.toContain("data-visible");
  expect(raw).not.toContain('aria-pressed="true"');

  // Hydration kept every node and attribute of the steady units.
  expect(
    await replacedNodes(
      page,
      steadyUnits.flatMap((prefix) => [`${prefix}-input`, `${prefix}-toggle`]),
    ),
  ).toEqual([]);
  expect(await steadyAttributes(page)).toEqual(server);
  await expect(out(page, "login-input")).toHaveAccessibleName("Password");
  await expect(out(page, "login-toggle")).toHaveAccessibleName("Show password");
});

/** The raw server tag of the element with `testId`. */
function rawTag(html: string, testId: string): string {
  const match = new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`).exec(html);

  expect(match, testId).not.toBeNull();

  return match![0];
}

test("PW1 raw server HTML of a Toggle before its Input, after it and in a parent view of a child-view Input carries the converged aria-controls and disabled attributes", async ({
  page,
}) => {
  const html = await (await page.request.get("/password-field")).text();

  for (const prefix of ["before", "after"]) {
    const input = rawTag(html, `${prefix}-input`);
    const toggle = rawTag(html, `${prefix}-toggle`);
    const id = /\bid="([^"]+)"/.exec(input)![1]!;

    expect(input).toContain('type="password"');
    expect(id).toMatch(generatedServerId);
    expect(toggle).toContain(`aria-controls="${id}"`);
    expect(toggle).toContain('aria-pressed="false"');
    expect(toggle).not.toMatch(/\bdisabled/);
  }

  const childInput = rawTag(html, "child-input");
  const childToggle = rawTag(html, "child-toggle");
  const childId = /\bid="([^"]+)"/.exec(childInput)![1]!;

  expect(childInput).toContain('type="password"');
  expect(childInput).toMatch(/\sdisabled(?:=""|\s|>)/);
  expect(childToggle).toContain(`aria-controls="${childId}"`);
  expect(childToggle).toContain('aria-disabled="true"');
  expect(childToggle).toContain('data-disabled=""');
  expect(childToggle).toMatch(/\sdisabled=""/);
});

test("PW2 a live Toggle click shows and hides the password: type, aria-pressed, the markers and State follow, visibleChange emits once per write, a no-op write emits nothing, and two Toggles share one root", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  await shown(page, "login", false);
  await expect(out(page, "login-probe")).toHaveAttribute("data-state", "hidden enabled");
  await out(page, "login-toggle").click();
  await shown(page, "login", true);
  await expect(out(page, "login-visible")).toHaveText("true");
  await expect(out(page, "login-probe")).toHaveAttribute("data-state", "shown enabled");
  await expect(out(page, "login-changes")).toHaveText("true");
  // The consumer's icon branch on State follows.
  await expect(out(page, "login-toggle")).toHaveText("hide");

  await out(page, "login-toggle").click();
  await shown(page, "login", false);
  await expect(out(page, "login-changes")).toHaveText("true,false");

  await out(page, "login-same").click();
  await frames(page);
  await expect(out(page, "login-changes")).toHaveText("true,false");
  // A consumer write through `[(visible)]` reaches the Input after the render.
  await out(page, "login-flip").click();
  await shown(page, "login", true);
  await expect(out(page, "login-changes")).toHaveText("true,false");
  await out(page, "login-flip").click();
  await shown(page, "login", false);

  // The root's own model: `.set()` with its value emits nothing, with the other value once.
  await out(page, "login-model-same").click();
  await frames(page);
  await expect(out(page, "login-changes")).toHaveText("true,false");
  await out(page, "login-model-flip").click();
  await shown(page, "login", true);
  await expect(out(page, "login-changes")).toHaveText("true,false,true");
  await out(page, "login-model-same").click();
  await frames(page);
  await expect(out(page, "login-changes")).toHaveText("true,false,true");
  await out(page, "login-model-flip").click();
  await shown(page, "login", false);
  await expect(out(page, "login-changes")).toHaveText("true,false,true,false");

  // Two Toggles: both name the Input, either flips, both are pressed.
  const id = await out(page, "two-input").getAttribute("id");

  await expect(out(page, "two-first")).toHaveAttribute("aria-controls", id!);
  await expect(out(page, "two-second")).toHaveAttribute("aria-controls", id!);
  await out(page, "two-second").click();
  await expect.poll(() => inputType(page, "two-input")).toBe("text");
  await expect(out(page, "two-first")).toHaveAttribute("aria-pressed", "true");
  await expect(out(page, "two-second")).toHaveAttribute("aria-pressed", "true");
  await out(page, "two-first").click();
  await expect.poll(() => inputType(page, "two-input")).toBe("password");
  await expect(out(page, "two-second")).toHaveAttribute("aria-pressed", "false");
});

/** The Input's selection: start, end and direction. */
async function selection(
  page: Page,
  testId: string,
): Promise<[number | null, number | null, string | null]> {
  return out(page, testId).evaluate((element: HTMLInputElement) => [
    element.selectionStart,
    element.selectionEnd,
    element.selectionDirection,
  ]);
}

async function focused(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
}

test("PW3 a mouse press on the Toggle while typing keeps focus and the selection in the Input in both directions; unfocused, the Toggle takes focus; Enter and Space flip once each with focus on the Toggle; a drag off the Toggle flips nothing", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  const input = out(page, "login-input");
  const toggle = out(page, "login-toggle");

  await input.click();
  await page.keyboard.type("correct horse");

  const cases: [number, number, "forward" | "backward" | "none"][] = [
    [4, 4, "none"],
    [2, 8, "forward"],
    [2, 8, "backward"],
  ];
  let visible = false;

  for (const [start, end, direction] of cases) {
    await input.evaluate(
      (element: HTMLInputElement, [start, end, direction]) => {
        element.setSelectionRange(start, end, direction);
      },
      [start, end, direction] as const,
    );

    const before = await selection(page, "login-input");

    await toggle.click();
    visible = !visible;
    await shown(page, "login", visible);
    await frames(page);
    expect(await focused(page)).toBe("login-input");
    expect(await selection(page, "login-input")).toEqual(before);
  }

  // Typing continues at the caret.
  await input.evaluate((element: HTMLInputElement) => {
    element.setSelectionRange(element.value.length, element.value.length);
  });
  await page.keyboard.type("!");
  await expect(input).toHaveValue("correct horse!");

  // Unfocused: the press focuses the Toggle like any button (WebKit's buttons don't take focus
  // from a click, so focus there only leaves nothing on the Input).
  await out(page, "login-description").click();
  expect(await focused(page)).not.toBe("login-input");
  await toggle.click();
  visible = !visible;
  await shown(page, "login", visible);
  expect(await focused(page)).not.toBe("login-input");

  // Enter and Space: native activation, once each, focus on the Toggle.
  await toggle.focus();
  await page.keyboard.press("Enter");
  visible = !visible;
  await shown(page, "login", visible);
  await page.keyboard.press("Space");
  visible = !visible;
  await shown(page, "login", visible);
  expect(await focused(page)).toBe("login-toggle");
  await expect(out(page, "login-changes")).toHaveText("true,false,true,false,true,false");

  // A press dragged off the Toggle before release isn't a click.
  const box = (await toggle.boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 120);
  await page.mouse.up();
  await frames(page);
  await shown(page, "login", visible);
  await expect(out(page, "login-changes")).toHaveText("true,false,true,false,true,false");
});

test.describe("PW3 touch", () => {
  test.use({ hasTouch: true });

  test("PW3 a touch tap on the Toggle while typing keeps focus in the Input and flips once", async ({
    page,
  }, info) => {
    await fixture(page, "password-field", info);

    const input = out(page, "login-input");

    await input.click();
    await page.keyboard.type("secret");
    await input.evaluate((element: HTMLInputElement) => {
      element.setSelectionRange(1, 4, "forward");
    });
    await out(page, "login-toggle").tap();
    await shown(page, "login", true);
    await frames(page);
    expect(await focused(page)).toBe("login-input");
    expect(await selection(page, "login-input")).toEqual([1, 4, "forward"]);
    await expect(out(page, "login-changes")).toHaveText("true");
  });
});

test("PW4 Field wiring: the Label names the Input, its Description and then a shown Error describe it with aria-invalid; an authored ID and a composer's static host ID are kept, a co-applied Tooltip Trigger's description is merged", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  const id = await out(page, "login-input").getAttribute("id");
  const description = await out(page, "login-description").getAttribute("id");

  await expect(out(page, "login-label")).toHaveAttribute("for", id!);
  await expect(out(page, "login-input")).toHaveAttribute("aria-describedby", description!);
  await expect(out(page, "login-input")).not.toHaveAttribute("aria-invalid", /.*/);
  await expect(out(page, "login-input")).not.toHaveAttribute("aria-required", /.*/);
  await expect(out(page, "login-input")).toHaveAttribute("required", "");

  // An empty required password left: the Field shows its error.
  await out(page, "login-input").click();
  await out(page, "login-description").click();
  await expect(out(page, "login-error")).toBeVisible();

  const error = await out(page, "login-error").getAttribute("id");

  await expect(out(page, "login-input")).toHaveAttribute("aria-invalid", "true");
  await expect(out(page, "login-input")).toHaveAttribute(
    "aria-describedby",
    `${description} ${error}`,
  );

  await expect(out(page, "authored-label")).toHaveAttribute("for", "pw-authored");
  await expect(out(page, "authored-toggle")).toHaveAttribute("aria-controls", "pw-authored");
  await expect(out(page, "authored-input")).toHaveAttribute(
    "aria-describedby",
    "pw-authored-description pw-authored-tip",
  );
  await expect(out(page, "composed-label")).toHaveAttribute("for", "pw-composed-input");
  await expect(out(page, "composed-toggle")).toHaveAttribute("aria-controls", "pw-composed-input");
  await out(page, "composed-toggle").click();
  await expect.poll(() => inputType(page, "composed-input")).toBe("text");
});

test("PW5 the root's disabled and the Input's disabled field disable the Toggle natively, a fieldset disables it natively, readonly doesn't; a replacement disabled set earlier in the same task stops the mousedown guard and the press", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  for (const prefix of ["root-disabled", "field-disabled"]) {
    const toggle = out(page, `${prefix}-toggle`);

    await expect(toggle).toBeDisabled();
    await expect(toggle).toHaveAttribute("aria-disabled", "true");
    await expect(toggle).toHaveAttribute("data-disabled", "");
    await expect(out(page, `${prefix}-probe`)).toHaveAttribute("data-state", "hidden disabled");
    await toggle.click({ force: true });
    await frames(page);
    await expect.poll(() => inputType(page, `${prefix}-input`)).toBe("password");
  }

  await out(page, "root-enable").click();
  await expect(out(page, "root-disabled-toggle")).toBeEnabled();
  await out(page, "root-disabled-toggle").click();
  await expect.poll(() => inputType(page, "root-disabled-input")).toBe("text");

  await expect(out(page, "fieldset-toggle")).toBeDisabled();
  await expect(out(page, "fieldset-toggle")).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(out(page, "fieldset-probe")).toHaveAttribute("data-state", "hidden enabled");
  await out(page, "fieldset-toggle").click({ force: true });
  await frames(page);
  await expect.poll(() => inputType(page, "fieldset-input")).toBe("password");

  await expect(out(page, "readonly-input")).toHaveAttribute("readonly", "");
  await out(page, "readonly-toggle").click();
  await expect.poll(() => inputType(page, "readonly-input")).toBe("text");
  await expect(out(page, "readonly-visible")).toHaveText("true");

  // A live press while the factory Input has focus: the guard prevents the mousedown.
  await out(page, "factory-input").click();
  await out(page, "factory-toggle").click();
  await expect.poll(() => inputType(page, "factory-input")).toBe("text");
  await expect(out(page, "factory-shown")).toHaveText("true");
  await expect(out(page, "factory-prevented")).toHaveText("true");
  expect(await focused(page)).toBe("factory-input");
  await expect(out(page, "factory-clicks")).toHaveText("1");

  // Click-only lock: the composer disables it in the click's capture phase, while the button
  // isn't natively disabled yet, so the click still reaches the Toggle (the consumer's own
  // listener on it runs) and the Toggle's guard, read at the event, writes nothing.
  await out(page, "factory-arm-click").click();
  await out(page, "factory-toggle").click();
  await expect(out(page, "factory-clicks")).toHaveText("2");
  // The Input wasn't focused, so that press's mousedown wasn't prevented either.
  await expect(out(page, "factory-prevented")).toHaveText("true,false");
  await frames(page);
  await expect(out(page, "factory-shown")).toHaveText("true");
  await expect.poll(() => inputType(page, "factory-input")).toBe("text");
  await expect(out(page, "factory-toggle")).toBeDisabled();
  await out(page, "factory-unlock").click();
  await expect(out(page, "factory-toggle")).toBeEnabled();

  // Armed: the composer's capture listeners disable it before the Toggle's own listeners read
  // the Context in the same task, so neither the guard nor the press acts.
  await out(page, "factory-arm").click();
  await out(page, "factory-input").focus();
  await out(page, "factory-toggle").click();
  await frames(page);
  await expect(out(page, "factory-prevented")).toHaveText("true,false,false");
  await expect(out(page, "factory-shown")).toHaveText("true");
  await expect.poll(() => inputType(page, "factory-input")).toBe("text");
  await expect(out(page, "factory-toggle")).toBeDisabled();
});

test("PW6 every event-producing submit hides the password before the consumer's submit handler reads its type, State hides after the render, and a handler that shows it again ends shown", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  const input = out(page, "login-input");

  await input.fill("correct horse battery");

  const triggers: [string, () => Promise<void>][] = [
    ["submit button", () => out(page, "login-submit").click()],
    [
      "requestSubmit",
      () =>
        out(page, "login-form").evaluate((form: HTMLFormElement) => {
          form.requestSubmit();
        }),
    ],
    [
      "Enter",
      async () => {
        await input.focus();
        await page.keyboard.press("Enter");
      },
    ],
  ];
  const seen: string[] = [];

  for (const [name, trigger] of triggers) {
    await out(page, "login-toggle").click();
    await shown(page, "login", true);
    await trigger();
    seen.push("password:false");
    await expect(out(page, "login-submits"), name).toHaveText(seen.join(","));
    await shown(page, "login", false);
    await expect(out(page, "login-visible")).toHaveText("false");
  }

  await expect(page).toHaveURL(/\/password-field$/);

  // A submit handler that shows it again in the same task (the remask counter): it ends shown,
  // after the handler saw the password hidden.
  await out(page, "keep-toggle").click();
  await shown(page, "keep", true);
  await out(page, "keep-submit").click();
  await expect(out(page, "keep-seen")).toHaveText("password:false");
  await frames(page);
  await shown(page, "keep", true);
});

test("PW7 the remask follows the Input's current form owner, read at the event, and ignores an unrelated form", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  const submit = (testId: string) =>
    out(page, testId).evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
    });

  await out(page, "owner-toggle").click();
  await shown(page, "owner", true);
  await out(page, "unrelated-submit").click();
  await expect(out(page, "owner-submits")).toHaveText("unrelated:text");
  await shown(page, "owner", true);
  await submit("owner-a");
  await expect(out(page, "owner-submits")).toHaveText("unrelated:text,a:password");
  await shown(page, "owner", false);

  await out(page, "owner-move").click();
  await expect(out(page, "owner-input")).toHaveAttribute("form", "pw-owner-b");
  await out(page, "owner-toggle").click();
  await shown(page, "owner", true);
  await submit("owner-a");
  await expect(out(page, "owner-submits")).toHaveText("unrelated:text,a:password,a:text");
  await shown(page, "owner", true);
  await submit("owner-b");
  await expect(out(page, "owner-submits")).toHaveText(
    "unrelated:text,a:password,a:text,b:password",
  );
  await shown(page, "owner", false);
});

test("PW8 a native reset hides the password before the consumer's listener, canceled or not; a Signal Forms reset() dispatches none, and the recipe clears and hides", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  const input = out(page, "login-input");

  await input.fill("first secret");
  await expect(out(page, "login-value")).toHaveText("first secret");
  await out(page, "login-toggle").click();
  await shown(page, "login", true);
  await out(page, "login-native-reset").click();
  await expect(out(page, "login-resets")).toHaveText("password");
  await shown(page, "login", false);
  // Angular's: the native reset empties the input (it has no default value) while `[formField]`
  // keeps the model's value until the next edit.
  await expect(input).toHaveValue("");
  await expect(out(page, "login-value")).toHaveText("first secret");

  await input.fill("second secret");
  await out(page, "login-cancel-reset").click();
  await out(page, "login-toggle").click();
  await shown(page, "login", true);
  await out(page, "login-native-reset").click();
  await expect(out(page, "login-resets")).toHaveText("password,password");
  await shown(page, "login", false);
  await expect(input).toHaveValue("second secret");

  // A bare Signal Forms reset() keeps the value and the visibility.
  await out(page, "login-toggle").click();
  await shown(page, "login", true);
  await out(page, "login-sf-reset").click();
  await frames(page);
  await shown(page, "login", true);
  await expect(out(page, "login-value")).toHaveText("second secret");
  await expect(out(page, "login-resets")).toHaveText("password,password");

  // The README's recipe: reset("") and visible false.
  await out(page, "login-sf-recipe").click();
  await shown(page, "login", false);
  await expect(out(page, "login-value")).toHaveText("");
  await expect(input).toHaveValue("");
});

test("PW9 pagehide hides every mounted Input at once, State, aria-pressed and the markers after the next render", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  await out(page, "login-toggle").click();
  await out(page, "owner-toggle").click();
  await shown(page, "login", true);
  await shown(page, "owner", true);

  const immediate = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));

    const input = (id: string) =>
      document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;

    return {
      login: input("login-input").type,
      owner: input("owner-input").type,
      pressed: document.querySelector('[data-testid="login-toggle"]')!.getAttribute("aria-pressed"),
    };
  });

  expect(immediate).toEqual({ login: "password", owner: "password", pressed: "true" });
  await shown(page, "login", false);
  await shown(page, "owner", false);
  await expect(out(page, "login-visible")).toHaveText("false");
});

test("PW10 text typed before hydration stays in an Input without [formField], and Signal Forms replaces it with its model's value in one with it", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info, async () => {
    await out(page, "owner-input").evaluate((element: HTMLInputElement) => {
      element.value = "typed early";
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await out(page, "login-input").evaluate((element: HTMLInputElement) => {
      element.value = "typed early";
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  await expect(out(page, "owner-input")).toHaveValue("typed early");
  await expect(out(page, "login-input")).toHaveValue("");
  await expect(out(page, "login-value")).toHaveText("");
});

test("PW11 a Toggle without an Input stays enabled and writes; an Input mounted later renders it and is named; a replaced Input's listeners leave with it; a second Input is reported and adds none", async ({
  page,
  runtimeErrors,
}, info) => {
  const message = "A password field supports only one mounted Input.";

  runtimeErrors.expectExactly([
    {
      description: "one second-Input Error reported through ErrorHandler",
      matches: (record: ErrorRecord) => {
        if (record.text.includes(message)) {
          return true;
        }

        // Firefox's console text names only the Error; its argument carries the message.
        for (const argument of record.arguments ?? []) {
          const isError =
            typeof argument === "object" &&
            argument !== null &&
            (argument as { message?: unknown }).message === message;

          if (isError) {
            return true;
          }
        }

        return false;
      },
    },
  ]);
  await countListeners(page);
  await sampleOnError(page, "second-extra");
  await fixture(page, "password-field", info);

  const toggle = out(page, "mount-toggle");

  await expect(toggle).not.toHaveAttribute("aria-controls", /.*/);
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(out(page, "mount-visible")).toHaveText("true");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  const before = await listenerCounts(page);

  await out(page, "mount-show").click();
  await expect.poll(() => inputType(page, "mount-input")).toBe("text");

  const mounted = await listenerCounts(page);

  expect(mounted).toEqual({
    submit: before.submit + 1,
    reset: before.reset + 1,
    pagehide: before.pagehide + 1,
  });

  const first = await out(page, "mount-input").getAttribute("id");

  expect(first).toMatch(/^og-password-field-input-\d+$/);
  await expect(toggle).toHaveAttribute("aria-controls", first!);

  await saveNodes(page, ["mount-input"]);
  await out(page, "mount-replace").click();
  await expect(out(page, "mount-input")).toHaveAttribute("data-key", "1");

  const second = await out(page, "mount-input").getAttribute("id");

  expect(second).not.toBe(first);
  await expect(toggle).toHaveAttribute("aria-controls", second!);
  await expect.poll(() => inputType(page, "mount-input")).toBe("text");

  // The replaced Input keeps whatever type it is given: its pagehide listener left with it.
  const old = await page.evaluate(() => {
    const saved = (window as unknown as { passwordNodes: Record<string, HTMLInputElement> })
      .passwordNodes["mount-input"]!;

    saved.type = "text";
    window.dispatchEvent(new PageTransitionEvent("pagehide"));

    return saved.type;
  });

  expect(old).toBe("text");
  await expect.poll(() => inputType(page, "mount-input")).toBe("password");
  await expect(out(page, "mount-visible")).toHaveText("false");

  // The replaced Input's submit, reset and pagehide listeners left with it: one set per mounted
  // Input, before and after the replacement.
  expect(await listenerCounts(page)).toEqual(mounted);

  // A second Input fails when it registers; it joins nothing and its type isn't remasked. At the
  // error boundary (the default ErrorHandler's console.error), before any later refresh, it is
  // already `password`.
  await out(page, "second-show").click();
  await expect(out(page, "second-root")).toHaveCount(1);
  await expect.poll(() => errorSamples(page)).toEqual(["password"]);
  // Only the root's first Input registered: one more listener of each kind, none for the second.
  expect(await listenerCounts(page)).toEqual({
    submit: mounted.submit + 1,
    reset: mounted.reset + 1,
    pagehide: mounted.pagehide + 1,
  });

  // Origami reveals the root: only the registered Input shows its text; the rejected one, which
  // no remask covers, stays `password`.
  await out(page, "second-toggle").click();
  await expect.poll(() => inputType(page, "second-first")).toBe("text");
  await frames(page);
  expect(await inputType(page, "second-extra")).toBe("password");
  await out(page, "second-toggle").click();
  await expect.poll(() => inputType(page, "second-first")).toBe("password");

  const extra = await page.evaluate(() => {
    const element = document.querySelector<HTMLInputElement>('[data-testid="second-extra"]')!;

    element.type = "text";
    window.dispatchEvent(new PageTransitionEvent("pagehide"));

    return element.type;
  });

  expect(extra).toBe("text");

  // An Input that leaves with an animation is masked as it unregisters, while its node is still
  // connected (`animate.leave` keeps it until the animation ends).
  await out(page, "leave-toggle").click();
  await expect.poll(() => inputType(page, "leave-input")).toBe("text");
  await out(page, "leave-input").evaluate((element: HTMLInputElement) => {
    const record = window as unknown as { leaveSample?: string; removalProbe?: () => string };

    // Read at the moment its registration removes its submit listener: already masked.
    record.removalProbe = () => `${element.isConnected}:${element.type}`;
    const observer = new MutationObserver(() => {
      if (record.leaveSample === undefined && element.classList.contains("pw-leaving")) {
        record.leaveSample = `${element.isConnected}:${element.type}`;
      }
    });

    observer.observe(element, { attributes: true, attributeFilter: ["class"] });
  });
  await out(page, "leave-close").click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { leaveSample?: string }).leaveSample))
    .toBe("true:password");
  expect(
    await page.evaluate(
      () => (window as unknown as { removalSamples?: string[] }).removalSamples ?? [],
    ),
  ).toEqual(["true:password"]);
  await expect(out(page, "leave-input")).toHaveCount(0);
});

test("PW12 a Toggle in a parent view of a child-view Input removes and restores aria-controls and its disabled attributes in its first hydration pass, within one task, before paint, and settles on the server's values", async ({
  page,
}, info) => {
  const release = await bootstrapHeld(page, "/password-field", info);
  const server = present(await attributes(out(page, "child-toggle")));
  const watched = ["aria-controls", "disabled", "aria-disabled", "data-disabled"];

  // Each observer callback is a microtask checkpoint, which comes before the end of the task
  // that mutated the Toggle and so before any paint. A callback that reads every attribute at
  // the server's value saw a removal and its restore inside one task.
  await page.evaluate((watched) => {
    const toggle = document.querySelector('[data-testid="child-toggle"]')!;
    const record = window as unknown as {
      childBatches: { frame: number; records: [string, string | null][]; now: (string | null)[] }[];
      childFrame: number;
    };

    record.childBatches = [];
    record.childFrame = 0;

    const tick = (): void => {
      record.childFrame++;
      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);

    const observer = new MutationObserver((list) => {
      record.childBatches.push({
        frame: record.childFrame,
        records: list.map((entry) => [entry.attributeName!, entry.oldValue]),
        now: watched.map((name) => toggle.getAttribute(name)),
      });
    });

    observer.observe(toggle, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: watched,
    });
  }, watched);
  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await stopRetentionObservation(page);
  await frames(page);

  const batches = await page.evaluate(
    () =>
      (
        window as unknown as {
          childBatches: {
            frame: number;
            records: [string, string | null][];
            now: (string | null)[];
          }[];
        }
      ).childBatches,
  );

  await attachFile(
    info,
    "child-toggle-mutations",
    JSON.stringify(batches, null, 2),
    "application/json",
  );
  expect(server).toEqual({
    type: "button",
    "aria-pressed": "false",
    "aria-controls": await out(page, "child-input").getAttribute("id"),
    ...disabledToggleAttributes,
  });

  const settled = watched.map((name) => server[name] ?? null);

  // Every checkpoint saw the server's values: no removal outlived its task.
  for (const batch of batches) {
    expect(batch.now, `batch at frame ${batch.frame}`).toEqual(settled);
  }

  // Under eager hydration the first pass removed each attribute and restored it.
  if (info.project.metadata.hydration === "eager") {
    for (const name of watched) {
      const olds = batches.flatMap((batch) =>
        batch.records.filter(([attribute]) => attribute === name).map(([, old]) => old),
      );

      expect(olds, name).toContain(server[name]);
      expect(olds, name).toContain(null);
    }
  }

  expect(present(await attributes(out(page, "child-toggle")))).toEqual(server);
});

test("PW13 replacement Options by factory and by an existing provider drive the Input's type, the Toggle's aria-pressed and its Button's disabled; nested roots are independent", async ({
  page,
}, info) => {
  await fixture(page, "password-field", info);

  await out(page, "existing-toggle").click();
  await shown(page, "existing", true);
  await expect(out(page, "existing-shown")).toHaveText("true");
  await expect(out(page, "existing-probe")).toHaveAttribute("data-state", "shown enabled");
  await out(page, "existing-lock").click();
  await expect(out(page, "existing-toggle")).toBeDisabled();
  await expect(out(page, "existing-probe")).toHaveAttribute("data-state", "shown disabled");

  await out(page, "factory-toggle").click();
  await shown(page, "factory", true);
  await expect(out(page, "factory-shown")).toHaveText("true");

  await out(page, "inner-toggle").click();
  await shown(page, "inner", true);
  await shown(page, "outer", false);
  await expect(out(page, "outer-probe")).toHaveAttribute("data-state", "hidden enabled");
  await out(page, "outer-toggle").click();
  await shown(page, "outer", true);
  await shown(page, "inner", true);
  await expect(out(page, "outer-toggle")).toHaveAttribute(
    "aria-controls",
    (await out(page, "outer-input").getAttribute("id"))!,
  );
  await expect(out(page, "inner-toggle")).toHaveAttribute(
    "aria-controls",
    (await out(page, "inner-input").getAttribute("id"))!,
  );
});

test("PW14 split hydration: a dormant Toggle keeps the server's attributes and its replayed press does nothing, a hydrated Toggle names a dormant Input only once it hydrates, a dormant Input torn down and remounted registers, repeated units hydrated in reverse order keep independent IDs", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";
  let serverToggle: Attributes = {};
  let serverInputId: string | null = null;

  // Attached by hand: the split Toggle's `aria-controls` changes on purpose (section 52,
  // associations across a hydrate boundary), which the shared retention check would flag.
  const release = await bootstrapHeld(page, "/password-field-block", info);

  if (incremental) {
    serverToggle = present(await attributes(out(page, "split-toggle-toggle")));
    serverInputId = await out(page, "split-input-input").getAttribute("id");
    await saveNodes(page, [
      "split-toggle-toggle",
      "unit-a-input",
      "unit-b-input",
      "dormant-input-input",
    ]);
    // Queued before the application bootstraps: hydrating the block replays it.
    await out(page, "split-toggle-toggle").click();
  } else {
    // Without incremental hydration the server renders the blocks' placeholders.
    await expect(out(page, "split-toggle-toggle")).toHaveCount(0);
  }

  release();
  await attach(page);

  if (incremental) {
    expect(serverToggle).toEqual(
      enabledToggle((await out(page, "split-toggle-input").getAttribute("id"))!),
    );
    // Its replayed press hydrated the block and did nothing.
    await expect(out(page, "split-toggle-toggle")).toHaveAttribute("data-block-hydrated", "true");
    await frames(page);
    await expect(out(page, "split-toggle-visible")).toHaveText("false");
    expect(await replacedNodes(page, ["split-toggle-toggle"])).toEqual([]);
    expect(present(await attributes(out(page, "split-toggle-toggle")))).toEqual(serverToggle);

    // The hydrated Toggle doesn't name the dormant Input.
    expect(serverInputId).toMatch(generatedServerId);
    await expect(out(page, "split-input-toggle")).not.toHaveAttribute("aria-controls", /.*/);
    await out(page, "split-input-input").click();
    await expect(out(page, "split-input-input")).toHaveAttribute("data-block-hydrated", "true");
    await expect(out(page, "split-input-toggle")).toHaveAttribute("aria-controls", serverInputId!);
  } else {
    await expect(out(page, "split-toggle-toggle")).toHaveCount(1);
    await expect(out(page, "split-input-input")).toHaveCount(1);
  }

  await out(page, "split-toggle-toggle").click();
  await shown(page, "split-toggle", true);

  // Torn down and remounted: the new Input registers and renders the current visibility.
  await out(page, "split-input-unmount").click();
  await expect(out(page, "split-input-input")).toHaveCount(0);
  await expect(out(page, "split-input-toggle")).not.toHaveAttribute("aria-controls", /.*/);
  await out(page, "split-input-toggle").click();
  await expect(out(page, "split-input-visible")).toHaveText("true");
  await out(page, "split-input-mount").click();
  await expect.poll(() => inputType(page, "split-input-input")).toBe("text");
  await expect(out(page, "split-input-toggle")).toHaveAttribute(
    "aria-controls",
    (await out(page, "split-input-input").getAttribute("id"))!,
  );

  // Torn down while still dormant: the block never hydrates and never registers, and a remounted
  // Input registers. Angular may leave a dormant block's server markup in place when its parent
  // view is removed (observed under incremental hydration); that node stays unregistered and
  // hidden.
  if (incremental) {
    await expect(out(page, "dormant-input-input")).not.toHaveAttribute("data-block-hydrated", /.*/);
    await expect(out(page, "dormant-input-toggle")).not.toHaveAttribute("aria-controls", /.*/);
  }

  await out(page, "dormant-input-unmount").click();
  await frames(page);
  await expect(out(page, "dormant-input-toggle")).not.toHaveAttribute("aria-controls", /.*/);
  await out(page, "dormant-input-mount").click();

  /** The live Input: the one that isn't the saved server node. */
  const liveDormant = (): Promise<{ id: string; type: string; hydrated: boolean } | null> =>
    page.evaluate(() => {
      const saved = (window as unknown as { passwordNodes?: Record<string, Element> })
        .passwordNodes?.["dormant-input-input"];

      for (const element of document.querySelectorAll<HTMLInputElement>(
        '[data-testid="dormant-input-input"]',
      )) {
        if (element !== saved && element.hasAttribute("data-block-hydrated")) {
          return { id: element.id, type: element.type, hydrated: true };
        }
      }

      return null;
    });

  await expect.poll(liveDormant).not.toBeNull();

  const remounted = (await liveDormant())!.id;

  expect(remounted).toMatch(/^og-password-field-input-\d+$/);
  await expect(out(page, "dormant-input-toggle")).toHaveAttribute("aria-controls", remounted);
  await out(page, "dormant-input-toggle").click();
  await expect.poll(async () => (await liveDormant())?.type).toBe("text");
  await expect(out(page, "dormant-input-toggle")).toHaveAttribute("aria-pressed", "true");

  if (incremental) {
    // The old server node, wherever Angular left it, was never registered: nothing writes it.
    const old = await page.evaluate(() => {
      const saved = (window as unknown as { passwordNodes: Record<string, HTMLInputElement> })
        .passwordNodes["dormant-input-input"]!;

      return { type: saved.type, hydrated: saved.hasAttribute("data-block-hydrated") };
    });

    await attachFile(info, "dormant-input-old-node", JSON.stringify(old), "application/json");
    expect(old).toEqual({ type: "password", hydrated: false });
  }

  // Repeated units, the second hydrated first.
  if (incremental) {
    await out(page, "unit-b-input").click();
    await expect(out(page, "unit-b-root")).toHaveAttribute("data-block-hydrated", "true");
    await expect(out(page, "unit-a-root")).not.toHaveAttribute("data-block-hydrated", /.*/);
    await out(page, "unit-a-input").click();
    await expect(out(page, "unit-a-root")).toHaveAttribute("data-block-hydrated", "true");
    expect(await replacedNodes(page, ["unit-a-input", "unit-b-input"])).toEqual([]);
  }

  const a = await out(page, "unit-a-input").getAttribute("id");
  const b = await out(page, "unit-b-input").getAttribute("id");

  expect(a).not.toBe(b);
  await expect(out(page, "unit-a-toggle")).toHaveAttribute("aria-controls", a!);
  await expect(out(page, "unit-b-toggle")).toHaveAttribute("aria-controls", b!);
  await out(page, "unit-b-toggle").click();
  await shown(page, "unit-b", true);
  await shown(page, "unit-a", false);
});

test("PW15 a press held before the Toggle hydrates, with its Input focused, is ignored under eager and incremental replay without an error; a live press afterwards reveals", async ({
  page,
}, info) => {
  const incremental = info.project.metadata.hydration === "incremental";

  if (incremental) {
    // After bootstrap the block is still dormant; a press on it hydrates it and Angular replays
    // its own queue with phase NONE. Focus the Input without an interaction, then dispatch a
    // cancelable mousedown and a click on the dormant Toggle, kept so their cancellation can be
    // read afterwards; neither moves focus.
    const release = await bootstrapHeld(page, "/password-field-block", info);

    release();
    await attach(page);
    await expect(out(page, "replay-root")).not.toHaveAttribute("data-block-hydrated", /.*/);
    await out(page, "replay-input").focus();
    await out(page, "replay-toggle").evaluate((toggle) => {
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });

      (window as unknown as { replayedPress: MouseEvent }).replayedPress = press;
      toggle.dispatchEvent(press);
      toggle.dispatchEvent(click);
    });
    await expect(out(page, "replay-root")).toHaveAttribute("data-block-hydrated", "true");
    await frames(page);
    expect(
      await out(page, "replay-input").evaluate((element) => element === document.activeElement),
    ).toBe(true);
    // The mousedown reached the block's listeners in phase NONE with the Input focused, and the
    // Toggle didn't cancel it; the click wrote nothing.
    await expect(out(page, "replay-mousedowns")).toHaveText("0,");
    expect(
      await page.evaluate(
        () => (window as unknown as { replayedPress: MouseEvent }).replayedPress.defaultPrevented,
      ),
    ).toBe(false);
    await expect(out(page, "replay-changes")).toHaveText("0");
    await expect(out(page, "replay-visible")).toHaveText("false");
    await shown(page, "replay", false);
    await out(page, "replay-toggle").click();
    await shown(page, "replay", true);

    return;
  }

  const release = await bootstrapHeld(page, "/password-field", info);

  await out(page, "login-input").focus();
  await out(page, "login-toggle").click();
  // The click moved focus to the Toggle in Chromium; a second press queued with the Input focused
  // again, so the replayed `mousedown` meets the guard's other conditions.
  await out(page, "login-input").focus();
  await out(page, "login-toggle").dispatchEvent("mousedown", { button: 0 });
  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  // Angular replays the held events once the application is stable and then drops `jsaction`;
  // attaching earlier would move focus out of the Input before the replayed `mousedown`.
  await expect(out(page, "login-toggle")).not.toHaveAttribute("jsaction", /.*/);
  await frames(page);
  expect(
    await out(page, "login-input").evaluate((element) => element === document.activeElement),
  ).toBe(true);
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await frames(page);
  await shown(page, "login", false);
  await expect(out(page, "login-changes")).toHaveText("none");
  await out(page, "login-toggle").click();
  await shown(page, "login", true);
});

test("PW16 a root visible from the start renders hidden on the server and shows the text once it hydrates, under eager and incremental hydration; Origami's parts keep their nodes while a consumer branch on State re-renders", async ({
  page,
}, info) => {
  let server: Record<string, Attributes> = {};

  await fixture(page, "password-field", info, async () => {
    server = await unit(page, "start");
    // The consumer's icon branch renders its hidden case on the server.
    await expect(out(page, "start-toggle").locator("[data-icon]")).toHaveAttribute(
      "data-icon",
      "hidden",
    );
    await out(page, "start-toggle").evaluate((toggle) => {
      (window as unknown as { startIcon: Element }).startIcon =
        toggle.querySelector("[data-icon]")!;
    });
  });

  expect(server).toEqual({
    root: {},
    input: { ...hiddenInput, id: expect.stringMatching(generatedServerId) },
    toggle: enabledToggle(server["input"]!["id"]!),
  });
  // `fixture` proved the root, the Input and the Toggle kept their server nodes.
  await shown(page, "start", true);
  await expect(out(page, "start-visible")).toHaveText("true");
  await expect(out(page, "start-toggle").locator("[data-icon]")).toHaveAttribute(
    "data-icon",
    "shown",
  );
  expect(
    await page.evaluate(() => (window as unknown as { startIcon: Element }).startIcon.isConnected),
  ).toBe(false);
});
