import type { Locator, Page, TestInfo } from "playwright/test";
import { expect, test } from "./contract-test.js";
import type { ErrorExpectation } from "./contract-test.js";
import { bootstrapHeld, fixture } from "./observation.js";

// Reorder list (section 55, DN). DN1 is reorder-checks.mjs.

type Flag = "rootDisabled" | "supportDisabled" | "late" | "frozen" | "locked" | "gripless";

/** The fixture as `window.reorderFixture` exposes it; only the members the cases call. */
interface ReorderFixture {
  readonly flags: Record<Flag, { set(value: boolean): void }>;
  readonly values: { readonly tickets: { set(value: readonly string[]): void } };
  reaction: ((value: readonly string[]) => void) | null;
  formReaction: (() => void) | null;
  resetForm(): void;
  setRejecting(value: boolean): void;
  setThrowing(value: boolean): void;
  focusAfterRender(testId: string): void;
  removeAfterRender(testId: string): void;
  restoreAfterRender(value: readonly string[]): void;
  renderNow(): void;
  focusThroughAfterRender(inside: string, outside: string): void;
  ticketsActive(): string | null;
  setModel(list: "tickets" | "long", value: readonly string[]): void;
  onMoved: (() => void) | null;
  onDropped: (() => void) | null;
  redirectGripFocus: boolean;
}

interface ReorderWindow {
  readonly reorderFixture: ReorderFixture;
}

function out(page: Page, testId: string): Locator {
  return page.getByTestId(testId);
}

async function setFlag(page: Page, flag: Flag, value: boolean): Promise<void> {
  await page.evaluate(
    ([flag, value]) => {
      (window as unknown as ReorderWindow).reorderFixture.flags[flag].set(value);
    },
    [flag, value] as const,
  );
}

/** The rendered rows of a list, by test ID, in DOM order. */
async function rows(page: Page, list: string): Promise<string[]> {
  return out(page, list)
    .locator("[ogReorderItem]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-testid") ?? ""),
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `signal` root's thrown rejection, reported from `source`. */
function rejectedWrite(source: "pageerror" | "console"): ErrorExpectation {
  const rejection = "The signal list rejects this write";

  return {
    description: `the signal list's rejection, as a ${source}`,
    matches: (record) =>
      record.source === source &&
      (record.text.includes(rejection) ||
        (record.arguments ?? []).some(
          (argument) =>
            isRecord(argument) &&
            typeof argument.message === "string" &&
            argument.message.includes(rejection),
        )),
  };
}

/** Whether `locator`'s element, as it was before a move, is the focused element now. */
async function stillFocused(
  page: Page,
  locator: Locator,
  run: () => Promise<void>,
): Promise<boolean> {
  const before = await locator.elementHandle();

  await run();

  return page.evaluate((element) => document.activeElement === element, before);
}

/** Whether a Move button reads as disabled but stays focusable. */
async function expectEdge(button: Locator, disabled: boolean): Promise<void> {
  if (disabled) {
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("data-disabled", "");
  } else {
    await expect(button).not.toHaveAttribute("aria-disabled");
    await expect(button).not.toHaveAttribute("data-disabled");
  }

  await expect(button).not.toHaveAttribute("disabled");
  await expect(button).toHaveAttribute("type", "button");
}

test("DN2 Move buttons move their item one slot or to an end among the rendered items, writing one new array that keeps unrendered values beside the item they followed; focus stays on the button after Angular moves the row, Status announces the drop, the edges read as disabled right after the move and after a later registration, and the row's other buttons are untouched", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  expect(await rows(page, "tickets")).toEqual([
    "row-billing",
    "row-support",
    "row-sales",
    "row-legal",
  ]);
  await expectEdge(out(page, "billing-up"), true);
  await expectEdge(out(page, "billing-first"), true);
  await expectEdge(out(page, "billing-down"), false);
  await expectEdge(out(page, "legal-down"), true);
  await expectEdge(out(page, "legal-last"), true);
  await expectEdge(out(page, "sales-up"), false);
  await expect(out(page, "tickets-status")).toHaveAttribute("role", "status");
  await expect(out(page, "tickets-status")).toHaveText("");

  // Sales moves after Billing; Archived, which followed Billing, now follows Sales. The very
  // button that acted keeps focus, on the very row that moved.
  const salesRow = await out(page, "row-sales").elementHandle();
  const kept = await stillFocused(page, out(page, "sales-up"), async () => {
    await out(page, "sales-up").click();
    await expect(out(page, "tickets-value")).toHaveText(
      "billing,sales,archived,support,legal,late",
    );
    await expect(out(page, "tickets-status")).toHaveText("Moved Sales to position 2 of 4.");
  });

  expect(kept).toBe(true);
  expect(
    await page.evaluate(
      (row) => row?.isConnected === true && row.getAttribute("data-testid") === "row-sales",
      salesRow,
    ),
  ).toBe(true);
  expect(await rows(page, "tickets")).toEqual([
    "row-billing",
    "row-sales",
    "row-support",
    "row-legal",
  ]);
  await expect(out(page, "sales-up")).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("Moved Sales to position 2 of 4.");

  // A second keyed move of the same row, with no remount: the edge updates at once.
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-value")).toHaveText("sales,billing,archived,support,legal,late");
  await expect(out(page, "sales-up")).toBeFocused();
  await expectEdge(out(page, "sales-up"), true);
  await expectEdge(out(page, "billing-up"), false);
  await expect(out(page, "tickets-status")).toHaveText("Moved Sales to position 1 of 4.");

  // Space at the edge writes nothing.
  await page.keyboard.press("Space");
  await expect(out(page, "tickets-history")).toHaveText(
    "billing,sales,archived,support,legal,late|sales,billing,archived,support,legal,late",
  );

  // To the bottom: past Legal, not past the unrendered Late.
  await out(page, "billing-last").click();
  await expect(out(page, "tickets-value")).toHaveText("sales,archived,support,legal,billing,late");
  await expect(out(page, "billing-last")).toBeFocused();
  await expectEdge(out(page, "billing-last"), true);
  await expectEdge(out(page, "billing-down"), true);
  await expectEdge(out(page, "legal-down"), false);
  await expect(out(page, "tickets-status")).toHaveText("Moved Billing to position 4 of 4.");

  // Late registers after Billing: Billing's bottom edge opens.
  await setFlag(page, "late", true);
  await expectEdge(out(page, "billing-down"), false);
  await expectEdge(out(page, "late-down"), true);
  await out(page, "late-first").click();
  await expect(out(page, "tickets-value")).toHaveText("late,sales,archived,support,legal,billing");
  await expect(out(page, "late-first")).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("Moved Late to position 1 of 5.");

  // The rows' other buttons stay plain.
  for (const id of ["late", "sales", "support", "legal", "billing"]) {
    const edit = out(page, `${id}-edit`);

    await expect(edit).not.toHaveAttribute("aria-disabled");
    await expect(edit).not.toHaveAttribute("data-disabled");
  }

  await expect(out(page, "tickets-history")).toHaveText(
    [
      "billing,sales,archived,support,legal,late",
      "sales,billing,archived,support,legal,late",
      "sales,archived,support,legal,billing,late",
      "late,sales,archived,support,legal,billing",
    ].join("|"),
  );
});

test("DN2 a move to an end of a scrolled list scrolls the moved row into view with focus on its button", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const scroller = out(page, "tickets-scroller");

  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await out(page, "billing-last").click();
  await expect(out(page, "billing-last")).toBeFocused();
  await expect(out(page, "row-billing")).toBeInViewport();

  const visible = await scroller.evaluate((element) => {
    const row = element.querySelector('[data-testid="row-billing"]');

    if (row === null) {
      return false;
    }

    const box = element.getBoundingClientRect();
    const rect = row.getBoundingClientRect();

    return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
  });

  expect(visible).toBe(true);
});

test("DN3 a disabled item, a disabled list and a readonly or disabled field write nothing, even when the field is disabled in the activating turn: their Move buttons read as disabled but stay focusable, and a click changes nothing; other items still move past a disabled one", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await setFlag(page, "supportDisabled", true);
  await expect(out(page, "row-support")).toHaveAttribute("data-disabled", "");
  await expectEdge(out(page, "support-up"), true);
  await expectEdge(out(page, "support-down"), true);
  await out(page, "support-up").click({ force: true });
  await expect(out(page, "support-up")).toBeFocused();
  await expect(out(page, "tickets-history")).toHaveText("");
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-value")).toHaveText("billing,sales,archived,support,legal,late");
  await setFlag(page, "supportDisabled", false);
  await expect(out(page, "row-support")).not.toHaveAttribute("data-disabled");

  await setFlag(page, "rootDisabled", true);
  await expect(out(page, "tickets")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "row-billing")).toHaveAttribute("data-disabled", "");

  for (const id of ["billing", "sales", "support", "legal"]) {
    await expectEdge(out(page, `${id}-up`), true);
    await expectEdge(out(page, `${id}-down`), true);
  }

  await out(page, "legal-up").click({ force: true });
  await expect(out(page, "tickets-value")).toHaveText("billing,sales,archived,support,legal,late");
  await expect(out(page, "tickets-state")).toHaveText(
    "billing,sales,archived,support,legal,late|true||Moved Sales to position 2 of 4.",
  );
  await setFlag(page, "rootDisabled", false);
  await expect(out(page, "tickets")).not.toHaveAttribute("data-disabled");

  await setFlag(page, "frozen", true);
  await expectEdge(out(page, "form-b-up"), true);
  await out(page, "form-b-up").click({ force: true });
  await expect(out(page, "form-value")).toHaveText("a,b,c");
  await setFlag(page, "frozen", false);
  await expectEdge(out(page, "form-b-up"), false);
  await out(page, "form-b-up").click();
  await expect(out(page, "form-value")).toHaveText("b,a,c");
  await expect(out(page, "form-status")).toHaveText("Moved Bravo to position 1 of 3.");

  // A focus handler that disables the field in the click's own turn, before `[formField]` passes
  // the root's `disabled` input on, still stops the write.
  await out(page, "form-after").focus();
  await out(page, "form-b-down").evaluate((button: HTMLElement) => {
    button.addEventListener(
      "focus",
      () => {
        (window as unknown as ReorderWindow).reorderFixture.flags.locked.set(true);
      },
      { once: true },
    );
    button.click();
  });
  await expect(out(page, "form-b-down")).toBeFocused();
  await expect(out(page, "form-value")).toHaveText("b,a,c");
  await expect(out(page, "form-writes")).toHaveText("1");
  await setFlag(page, "locked", false);
});

test("DN4 a consumer that answers the write with the old order, a form reset or replacement Options that keep their value gets the cancel announced, one that adjusts it gets the drop where the row renders, and the rows render the kept order", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.values.tickets.set(["billing", "archived", "support", "sales", "legal", "late"]);
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-history")).toHaveText(
    "billing,sales,archived,support,legal,late",
  );
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
  expect(await rows(page, "tickets")).toEqual([
    "row-billing",
    "row-support",
    "row-sales",
    "row-legal",
  ]);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Sales canceled.");

  // Sales asked for position 2; the parent puts it first.
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      fixture.values.tickets.set(["sales", "billing", "archived", "support", "legal", "late"]);
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-value")).toHaveText("sales,billing,archived,support,legal,late");
  expect(await rows(page, "tickets")).toEqual([
    "row-sales",
    "row-billing",
    "row-support",
    "row-legal",
  ]);
  await expect(out(page, "tickets-status")).toHaveText("Moved Sales to position 1 of 4.");

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.formReaction = () => fixture.resetForm();
  });
  await out(page, "form-c-up").click();
  await expect(out(page, "form-writes")).toHaveText("1");
  await expect(out(page, "form-value")).toHaveText("a,b,c");
  expect(await rows(page, "form")).toEqual(["form-row-a", "form-row-b", "form-row-c"]);
  await expect(out(page, "form-status")).toHaveText("Reorder of Charlie canceled.");

  await page.evaluate(() => {
    (window as unknown as ReorderWindow).reorderFixture.setRejecting(true);
  });
  await out(page, "signal-x-down").click();
  await expect(out(page, "signal-attempts")).toContainText("y,x,z");
  await expect(out(page, "signal-value")).toHaveText("x,y,z");
  expect(await rows(page, "signal")).toEqual(["signal-row-x", "signal-row-y", "signal-row-z"]);
  await expect(out(page, "signal-status")).toHaveText("Reorder of X-ray ↓ canceled.");

  await page.evaluate(() => {
    (window as unknown as ReorderWindow).reorderFixture.setRejecting(false);
  });
  await out(page, "signal-x-down").click();
  await expect(out(page, "signal-value")).toHaveText("y,x,z");
  await expect(out(page, "signal-x-down")).toBeFocused();
  // With no label, the message names the row by its trimmed text, the button's glyph included.
  await expect(out(page, "signal-status")).toHaveText("Moved X-ray ↓ to position 2 of 3.");
});

test("DN4 a parent that accepts a move and drops another row in the same answer gets the outcome by mounted position: the moved row back at its starting index reads as canceled", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  // Sales moves down past Legal; the parent keeps that order and drops Billing, so Sales ends at
  // index 2 of [Support, Legal, Sales], its starting index.
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      fixture.values.tickets.set(["archived", "support", "legal", "sales", "late"]);
    };
  });
  await out(page, "sales-down").click();
  await expect(out(page, "tickets-value")).toHaveText("archived,support,legal,sales,late");
  expect(await rows(page, "tickets")).toEqual(["row-support", "row-legal", "row-sales"]);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Sales canceled.");
});

test("DN4 a keyboard drop the parent rejects announces the cancel after the pickup and the step, so Status doesn't keep the candidate", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      fixture.values.tickets.set(["billing", "archived", "support", "sales", "legal", "late"]);
    };
  });
  await out(page, "billing-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 2 of 4.");
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,billing,sales,legal,late",
  );
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-grabbed");
  await expect(out(page, "billing-grip")).toBeFocused();
  expect(await rows(page, "tickets")).toEqual([
    "row-billing",
    "row-support",
    "row-sales",
    "row-legal",
  ]);
});

test("DN4 a valueChange handler that picks another item up keeps its pickup in Status: the move's drop announcement doesn't overwrite it", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      document.querySelector<HTMLElement>('[data-testid="billing-grip"]')?.click();
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-value")).toHaveText("billing,sales,archived,support,legal,late");
  await expect(out(page, "billing-grip")).toBeFocused();
  await expect(out(page, "row-billing")).toHaveAttribute("data-grabbed", "");
  // Two frames: the move's render and its settle have run.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
});

test("DN4 a render callback that takes the moved row out of the document in its write phase gets no drop announcement and no focus attempt", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      fixture.removeAfterRender("row-sales");
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-value")).toHaveText("billing,sales,archived,support,legal,late");
  await expect(out(page, "row-sales")).toHaveCount(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "tickets-status")).toHaveText("");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("DN4 a render callback that puts the old value back and renders it at once gets the cancel announced: the row settled back at its start", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      fixture.reaction = null;
      fixture.restoreAfterRender(["billing", "archived", "support", "sales", "legal", "late"]);
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "row-sales")).toHaveCount(1);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Sales canceled.");
});

test("DN4 a dropped formatter that takes the moved row out of the document publishes no drop announcement: Status keeps the last step", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();
  await out(page, "long-01-grip").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "long-status")).toHaveText("long-01 over 2/20.");
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.onDropped = () => {
      fixture.onDropped = null;
      document.querySelector('[data-testid="row-long-01"]')?.remove();
    };
  });
  await page.keyboard.press("Enter");
  await expect(out(page, "long-history")).toHaveText(
    "long-02,long-01,long-03,long-04,long-05,long-06,long-07,long-08,long-09,long-10,long-11,long-12,long-13,long-14,long-15,long-16,long-17,long-18,long-19,long-20",
  );
  await expect(out(page, "row-long-01")).toHaveCount(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "long-status")).toHaveText("long-01 over 2/20.");
});

test("DN4 a dropped formatter that renders a shorter list publishes no drop announcement: its total no longer holds", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();
  await out(page, "long-01-grip").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "long-status")).toHaveText("long-01 over 2/20.");
  await page.evaluate(
    (shorter) => {
      const fixture = (window as unknown as ReorderWindow).reorderFixture;

      // long-20 leaves; long-01 stays at position 2.
      fixture.onDropped = () => {
        fixture.onDropped = null;
        fixture.setModel("long", shorter);
        fixture.renderNow();
      };
    },
    [
      "long-02",
      "long-01",
      "long-03",
      "long-04",
      "long-05",
      "long-06",
      "long-07",
      "long-08",
      "long-09",
      "long-10",
      "long-11",
      "long-12",
      "long-13",
      "long-14",
      "long-15",
      "long-16",
      "long-17",
      "long-18",
      "long-19",
    ],
  );
  await page.keyboard.press("Enter");
  await expect(out(page, "row-long-20")).toHaveCount(0);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "long-status")).toHaveText("long-01 over 2/20.");
});

test("DN4 a valueChange handler that removes the moved row gets no focus attempt and no error; one that focuses another element keeps focus there; a move doesn't touch the bound field, and focus leaving the list does", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = (value) => {
      const kept: string[] = [];

      for (const id of value) {
        if (id !== "sales") {
          kept.push(id);
        }
      }

      fixture.values.tickets.set(kept);
    };
  });
  await out(page, "sales-up").click();
  await expect(out(page, "row-sales")).toHaveCount(0);
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,legal,late");
  await expect(out(page, "tickets-status")).toHaveText("");

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => {
      document.querySelector<HTMLElement>('[data-testid="tickets-after"]')?.focus();
    };
  });
  await out(page, "legal-up").click();
  await expect(out(page, "tickets-value")).toHaveText("billing,legal,archived,support,late");
  await expect(out(page, "tickets-after")).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("Moved Legal to position 2 of 3.");

  // A consumer that focuses elsewhere in the render's own write phase keeps that focus too.
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => fixture.focusAfterRender("tickets-before");
  });
  await out(page, "legal-up").click();
  await expect(out(page, "tickets-value")).toHaveText("legal,billing,archived,support,late");
  await expect(out(page, "tickets-status")).toHaveText("Moved Legal to position 1 of 3.");
  await expect(out(page, "tickets-before")).toBeFocused();

  await out(page, "form-b-up").click();
  await expect(out(page, "form-value")).toHaveText("b,a,c");
  await expect(out(page, "form-b-up")).toBeFocused();
  await expect(out(page, "form-touched")).toHaveText("false");
  await out(page, "form-b-down").focus();
  await expect(out(page, "form-touched")).toHaveText("false");
  await out(page, "form-after").focus();
  await expect(out(page, "form-touched")).toHaveText("true");
});

test("DN4 a move whose consumer's render callback focuses a control inside the list and then one outside emits touch exactly once, the transient focusout of the keyed move included", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.reaction = () => fixture.focusThroughAfterRender("billing-edit", "tickets-after");
  });
  await out(page, "sales-first").click();
  await expect(out(page, "tickets-value")).toHaveText("sales,billing,archived,support,legal,late");
  await expect(out(page, "tickets-status")).toHaveText("Moved Sales to position 1 of 4.");
  await expect(out(page, "tickets-after")).toBeFocused();
  await expect(out(page, "tickets-touches")).toHaveText("1");
  // One more render, so a held-back notification would have been delivered by now.
  await out(page, "tickets-before").focus();
  await expect(out(page, "tickets-touches")).toHaveText("1");
});

test("DN4 a bound list's own move whose handler sends focus outside touches the field", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.formReaction = () => {
      document.querySelector<HTMLElement>('[data-testid="form-after"]')?.focus();
    };
  });
  await out(page, "form-b-up").click();
  await expect(out(page, "form-value")).toHaveText("b,a,c");
  await expect(out(page, "form-status")).toHaveText("Moved Bravo to position 1 of 3.");
  await expect(out(page, "form-after")).toBeFocused();
  await expect(out(page, "form-touched")).toHaveText("true");
});

test("DN4 a replacement value signal that throws on a move propagates the error and leaves no touch held back: a later blur touches once, and the next move announces", async ({
  page,
  runtimeErrors,
}, info) => {
  await fixture(page, "reorder", info);

  await page.evaluate(() => {
    (window as unknown as ReorderWindow).reorderFixture.setThrowing(true);
  });
  await out(page, "signal-x-down").click();
  await expect(out(page, "signal-attempts")).toContainText("y,x,z");
  await expect(out(page, "signal-value")).toHaveText("x,y,z");
  await expect(out(page, "signal-x-down")).toBeFocused();
  await page.evaluate(() => {
    (window as unknown as ReorderWindow).reorderFixture.setThrowing(false);
  });

  await out(page, "signal-x-down").evaluate((element) => {
    element.blur();
  });
  await expect(out(page, "signal-touches")).toHaveText("1");

  await out(page, "signal-x-down").click();
  await expect(out(page, "signal-value")).toHaveText("y,x,z");
  await expect(out(page, "signal-status")).toHaveText("Moved X-ray ↓ to position 2 of 3.");
  await runtimeErrors.drain();
  runtimeErrors.expectExactly([rejectedWrite("console")]);
});

test("DN5 values match items with Object.is: an item bound to 0 takes no part for a value holding -0, and a move keeps -0", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await expectEdge(out(page, "zero-0-up"), true);
  await expectEdge(out(page, "zero-7-up"), true);
  await expectEdge(out(page, "zero-9-up"), false);
  await out(page, "zero-9-up").click();
  await expect(out(page, "zeros-value")).toHaveText("-0,9,7");
  await expect(out(page, "zero-9-up")).toBeFocused();
  await expectEdge(out(page, "zero-9-up"), true);
});

/** The tickets State as the fixture prints it: value, disabled, active and status. */
function ticketsState(page: Page): Locator {
  return out(page, "tickets-state");
}

/** Which rows of a list carry `data-grabbed`, and which carry `data-drop` with what value. */
async function marks(page: Page, list: string): Promise<string[]> {
  return out(page, list)
    .locator("[ogReorderItem]")
    .evaluateAll((elements) => {
      const found: string[] = [];

      for (const element of elements) {
        const id = element.getAttribute("data-testid") ?? "";

        if (element.hasAttribute("data-grabbed")) {
          found.push(`${id}:grabbed`);
        }

        const drop = element.getAttribute("data-drop");

        if (drop !== null) {
          found.push(`${id}:${drop}`);
        }
      }

      return found;
    });
}

/** Whether a row sits wholly inside its scroll box. */
async function insideScroller(page: Page, scroller: string, testId: string): Promise<boolean> {
  return out(page, scroller).evaluate((element, testId) => {
    const target = element.querySelector(`[data-testid="${testId}"]`);

    if (target === null) {
      return false;
    }

    const box = element.getBoundingClientRect();
    const rect = target.getBoundingClientRect();

    return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
  }, testId);
}

test("DN6 Enter on the Grip picks its item up, the arrow keys move its slot, and Enter drops it with one write; Status announces each step, data-grabbed and data-drop follow the slot, State reads the active value, and the Grip keeps focus; the Grip names the Instructions", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  const instructions = out(page, "tickets-instructions");

  await expect(instructions).toHaveText(
    "Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.",
  );
  await expect(grip).toHaveAttribute("type", "button");
  await expect(grip).toHaveAttribute(
    "aria-describedby",
    (await instructions.getAttribute("id")) ?? "",
  );

  // A pointer click (detail 1) doesn't pick up.
  await grip.click();
  await expect(grip).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("");
  expect(await marks(page, "tickets")).toEqual([]);

  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-billing:grabbed"]);
  await expect(ticketsState(page)).toContainText("|billing|");

  await page.keyboard.press("ArrowDown");
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 2 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-billing:grabbed", "row-sales:before"]);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 4 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-billing:grabbed", "row-legal:after"]);

  // Clamped at the end: nothing changes.
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 4 of 4.");

  await page.keyboard.press("ArrowUp");
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 3 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-billing:grabbed", "row-legal:before"]);
  await expect(out(page, "tickets-history")).toHaveText("");

  const kept = await stillFocused(page, grip, async () => {
    await page.keyboard.press("Enter");
    await expect(out(page, "tickets-value")).toHaveText(
      "archived,support,sales,billing,legal,late",
    );
    await expect(out(page, "tickets-status")).toHaveText("Moved Billing to position 3 of 4.");
  });

  expect(kept).toBe(true);
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,sales,billing,legal,late",
  );
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(ticketsState(page)).toContainText("|false||");

  // Space picks up and drops as well.
  await page.keyboard.press("Space");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 3 of 4.");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await expect(out(page, "tickets-value")).toHaveText("archived,support,billing,sales,legal,late");
  await expect(out(page, "tickets-status")).toHaveText("Moved Billing to position 2 of 4.");
  await expect(grip).toBeFocused();
});

test("DN6 Home and End move the slot to either end, a drop back at the start slot writes nothing and announces the return, and a held Enter neither drops a grab nor picks the item up again after a drop", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "legal-grip");

  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await expect(out(page, "tickets-status")).toHaveText("Legal, position 1 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-billing:before", "row-legal:grabbed"]);
  await page.keyboard.press("End");
  await expect(out(page, "tickets-status")).toHaveText("Legal, position 4 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-legal:grabbed"]);
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Legal returned to position 4 of 4.");
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(grip).toBeFocused();

  // Held to pick up: the repeats don't drop.
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Legal, position 4 of 4.");
  expect(await marks(page, "tickets")).toEqual(["row-legal:grabbed"]);

  // Held to drop: one write, focus back on the Grip, and the repeats don't pick up again.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.down("Enter");
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,legal,sales,late");
  await expect(grip).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Moved Legal to position 3 of 4.");
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(out(page, "tickets-history")).toHaveText(
    "billing,archived,support,legal,sales,late",
  );
});

test("DN6 Escape inside a Dialog cancels only the grab and a second Escape closes the Dialog; after End on a long list, Escape brings the focused Grip back into view; custom messages and Instructions apply", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();

  const grip = out(page, "long-01-grip");

  await expect(out(page, "long-instructions")).toHaveText("Custom instructions.");
  await expect(grip).toHaveAttribute(
    "aria-describedby",
    (await out(page, "long-instructions").getAttribute("id")) ?? "",
  );
  await grip.focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "long-status")).toHaveText("Grabbed long-01 at 1/20.");
  await page.keyboard.press("End");
  await expect(out(page, "long-status")).toHaveText("long-01 over 20/20.");
  expect(await marks(page, "long")).toEqual(["row-long-01:grabbed", "row-long-20:after"]);
  expect(await insideScroller(page, "long-scroller", "row-long-20")).toBe(true);
  expect(await insideScroller(page, "long-scroller", "row-long-01")).toBe(false);

  await page.keyboard.press("Escape");
  await expect(out(page, "long-status")).toHaveText("Canceled long-01 at 1 (user).");
  await expect(out(page, "long-open-state")).toHaveText("true");
  await expect(out(page, "long-dialog")).toBeVisible();
  await expect(grip).toBeFocused();
  expect(await insideScroller(page, "long-scroller", "long-01-grip")).toBe(true);
  expect(await marks(page, "long")).toEqual([]);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(out(page, "long-status")).toHaveText("Dropped long-01 at 2/20.");
  await expect(out(page, "long-history")).toHaveText(
    "long-02,long-01,long-03,long-04,long-05,long-06,long-07,long-08,long-09,long-10,long-11,long-12,long-13,long-14,long-15,long-16,long-17,long-18,long-19,long-20",
  );

  await page.keyboard.press("Escape");
  await expect(out(page, "long-open-state")).toHaveText("false");
});

test("DN6 a drop back at the start slot, after the user scrolled the long list away, brings the focused Grip back into view", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();

  const grip = out(page, "long-01-grip");

  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await expect(out(page, "long-status")).toHaveText("long-01 over 1/20.");
  // Back at its own slot, the item itself scrolls into view; then the user scrolls away.
  expect(await insideScroller(page, "long-scroller", "long-01-grip")).toBe(true);
  await out(page, "long-scroller").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await insideScroller(page, "long-scroller", "long-01-grip")).toBe(false);

  await page.keyboard.press("Enter");
  await expect(out(page, "long-status")).toHaveText("Canceled long-01 at 1 (user).");
  await expect(grip).toBeFocused();
  expect(await insideScroller(page, "long-scroller", "long-01-grip")).toBe(true);
  await expect(out(page, "long-history")).toHaveText("");
});

test("DN6 a keyboard drop of a tall row below a short one scrolls its focused Grip back into view", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "tower-grip");

  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "tower-status")).toHaveText("tower, position 2 of 2.");
  // The step brought the short row into view, scrolling the Grip out of it.
  await expect(out(page, "row-brick")).toBeInViewport();
  await expect(grip).not.toBeInViewport();

  await page.keyboard.press("Enter");
  await expect(out(page, "tower-value")).toHaveText("brick,tower");
  await expect(out(page, "tower-status")).toHaveText("Moved tower to position 2 of 2.");
  await expect(grip).toBeFocused();
  await expect(grip).toBeInViewport();
});

test("DN6 Tab and Shift+Tab cancel a grab and move focus on, and a blur cancels it, without a write", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");

  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(out(page, "tickets-status")).toHaveText("Billing returned to position 1 of 4.");
  await expect(out(page, "billing-up")).toBeFocused();
  expect(await marks(page, "tickets")).toEqual([]);

  await out(page, "sales-grip").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Shift+Tab");
  await expect(out(page, "tickets-status")).toHaveText("Sales returned to position 3 of 4.");
  await expect(out(page, "support-edit")).toBeFocused();

  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await out(page, "tickets-after").focus();
  await expect(out(page, "tickets-status")).toHaveText("Billing returned to position 1 of 4.");
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(out(page, "tickets-history")).toHaveText("");
});

test("DN6 an external value change, a registry change, or disabling the list or the item cancels a grab with the changed message; State's active reads null in the same turn, and a drop in that turn writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");

  // A row registers.
  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await setFlag(page, "late", true);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  expect(await marks(page, "tickets")).toEqual([]);
  await setFlag(page, "late", false);

  // A write to the list's Options value: State reads null at once, before the cancel runs.
  await grip.focus();
  await page.keyboard.press("Enter");
  await expect(ticketsState(page)).toContainText("|billing|");

  const active = await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;
    const before = fixture.ticketsActive();

    fixture.setModel("tickets", ["billing", "archived", "sales", "support", "legal", "late"]);

    return [before, fixture.ticketsActive()];
  });

  expect(active).toEqual(["billing", null]);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");

  // An Options write and a drop in one turn: the drop writes nothing.
  await grip.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.setModel("tickets", ["billing", "archived", "support", "sales", "legal", "late"]);
    document.querySelector<HTMLElement>('[data-testid="billing-grip"]')?.click();
  });
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
  // The model's own `valueChange` logs the two Options writes; the drop adds none.
  await expect(out(page, "tickets-history")).toHaveText(
    "billing,archived,sales,support,legal,late|billing,archived,support,sales,legal,late",
  );

  // The list is disabled.
  await grip.focus();
  await page.keyboard.press("Enter");
  await setFlag(page, "rootDisabled", true);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(grip).toBeDisabled();
  await setFlag(page, "rootDisabled", false);

  // The item is disabled.
  await out(page, "support-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Support, position 2 of 4.");
  await setFlag(page, "supportDisabled", true);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Support canceled.");
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(out(page, "tickets-history")).toHaveText(
    "billing,archived,sales,support,legal,late|billing,archived,support,sales,legal,late",
  );
});

test("DN6 a disabled item's Grip and a readonly field's Grips are natively disabled; a Grip keeps an authored aria-describedby while its list has no Instructions; the row's other buttons keep Enter, Space and the arrow keys", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await setFlag(page, "supportDisabled", true);
  await expect(out(page, "support-grip")).toBeDisabled();
  await expect(out(page, "billing-grip")).toBeEnabled();

  await expect(out(page, "form-a-grip")).toHaveAttribute("aria-describedby", "form-help");
  await setFlag(page, "frozen", true);

  for (const id of ["a", "b", "c"]) {
    await expect(out(page, `form-${id}-grip`)).toBeDisabled();
  }

  const prevented = await out(page, "billing-edit").evaluate((element) => {
    const seen: boolean[] = [];

    element.addEventListener("keydown", (event) => {
      queueMicrotask(() => seen.push(event.defaultPrevented));
    });

    return new Promise<boolean[]>((resolve) => {
      element.focus();

      for (const key of ["Enter", " ", "ArrowDown", "ArrowUp", "Home", "End", "Escape"]) {
        element.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
        );
      }

      queueMicrotask(() => resolve(seen));
    });
  });

  expect(prevented).toEqual([false, false, false, false, false, false, false]);
  await expect(out(page, "tickets-status")).toHaveText("");
});

test("DN6 an activation whose Grip focus handler sends focus elsewhere picks nothing up", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "tickets-before").focus();
  await page.evaluate(() => {
    (window as unknown as ReorderWindow).reorderFixture.redirectGripFocus = true;
  });
  await out(page, "billing-grip").evaluate((element) => {
    (element as HTMLElement).click();
  });
  await expect(out(page, "billing-edit")).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("");
  expect(await marks(page, "tickets")).toEqual([]);
  await expect(ticketsState(page)).toContainText("|false||");
});

test("DN6 a grab invalidated in the same turn as Escape or a blur ends with the changed message, and a stale Escape isn't taken from a surrounding Dialog; removing the grabbed row cancels with its label", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  // Blur in the same turn as an Options write.
  await out(page, "billing-grip").focus();
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;

    fixture.setModel("tickets", ["billing", "archived", "sales", "support", "legal", "late"]);
    document.querySelector<HTMLElement>('[data-testid="billing-grip"]')?.blur();
  });
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");

  // The grabbed row goes away.
  await setFlag(page, "late", true);
  await out(page, "late-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Late, position 5 of 5.");
  await setFlag(page, "late", false);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Late canceled.");
  expect(await marks(page, "tickets")).toEqual([]);

  // Escape in the same turn as an Options write, inside the Dialog.
  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();
  await out(page, "long-01-grip").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");

  const prevented = await page.evaluate(() => {
    const fixture = (window as unknown as ReorderWindow).reorderFixture;
    const grip = document.querySelector<HTMLElement>('[data-testid="long-01-grip"]');
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    const values: string[] = [];
    let preventedAtGrip: boolean | null = null;

    for (let index = 20; index >= 1; index -= 1) {
      values.push(`long-${String(index).padStart(2, "0")}`);
    }

    // Added after the Grip's own listener, so it reads what the Grip did, before the Dialog.
    grip?.addEventListener(
      "keydown",
      (event) => {
        preventedAtGrip = event.defaultPrevented;
      },
      { once: true },
    );
    fixture.setModel("long", values);
    grip?.dispatchEvent(escape);

    return preventedAtGrip;
  });

  expect(prevented).toBe(false);
  await expect(out(page, "long-status")).toHaveText("Canceled long-01 at 1 (changed).");
  expect(await marks(page, "long")).toEqual([]);
  // The Escape went on to the Dialog, which closed.
  await expect(out(page, "long-open-state")).toHaveText("false");
});

test("DN6 a moved formatter that moves focus to another Grip, blurs the Grip to nowhere, or changes the list takes over the step: Status keeps its cancel, nothing is marked, and the old candidate isn't scrolled into view", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();

  const cases = [
    { hook: "focus", status: "Canceled long-01 at 1 (user)." },
    { hook: "blur", status: "Canceled long-01 at 1 (user)." },
    { hook: "write", status: "Canceled long-01 at 1 (changed)." },
  ] as const;

  for (const { hook, status } of cases) {
    await out(page, "long-scroller").evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.evaluate((hook) => {
      const fixture = (window as unknown as ReorderWindow).reorderFixture;
      const grip = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

      fixture.onMoved = () => {
        fixture.onMoved = null;

        if (hook === "focus") {
          grip("long-02-grip")?.focus();
        } else if (hook === "blur") {
          grip("long-01-grip")?.blur();
        } else {
          const values: string[] = [];

          for (let index = 1; index <= 20; index += 1) {
            values.push(`long-${String(index).padStart(2, "0")}`);
          }

          // long-02 and long-03 trade places; long-20 stays last.
          [values[1], values[2]] = [values[2], values[1]];
          fixture.setModel("long", values);
        }
      };
    }, hook);
    await out(page, "long-01-grip").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await expect(out(page, "long-status")).toHaveText(status);
    expect(await marks(page, "long")).toEqual([]);
    expect(await insideScroller(page, "long-scroller", "row-long-20")).toBe(false);
  }

  await expect(out(page, "long-history")).toHaveText(
    "long-01,long-03,long-02,long-04,long-05,long-06,long-07,long-08,long-09,long-10,long-11,long-12,long-13,long-14,long-15,long-16,long-17,long-18,long-19,long-20",
  );
});

async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error("The element has no box.");
  }

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("DN7 a mouse press on a Grip stays pending for 3 px and drags from 4 px: the row follows the pointer, the slot follows the other rows' midpoints with data-drop and Status, and a release inside drops it there with one write, focus on the Grip and no trailing click on the Grip's listeners", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  const row = out(page, "row-billing");
  const start = await centre(grip);
  const sales = await centre(out(page, "row-sales"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expect(grip).toBeFocused();
  await page.mouse.move(start.x, start.y + 3);
  await expect(row).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets")).not.toHaveAttribute("data-dragging");
  await expect(ticketsState(page)).toContainText("|false||");

  await page.mouse.move(start.x, start.y + 4);
  await expect(row).toHaveAttribute("data-dragging", "");
  await expect(out(page, "tickets")).toHaveAttribute("data-dragging", "");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
  await expect(ticketsState(page)).toContainText("|billing|");

  await page.mouse.move(start.x, sales.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 3 of 4.");
  await expect.poll(() => marks(page, "tickets")).toEqual(["row-legal:before"]);

  const offset = await row.evaluate((element) =>
    Number.parseFloat(element.style.getPropertyValue("--og-reorder-offset")),
  );

  expect(offset).toBeCloseTo(sales.y + 4 - start.y, 0);
  await expect(out(page, "tickets-history")).toHaveText("");

  await page.mouse.up();
  await expect(out(page, "tickets-value")).toHaveText("archived,support,sales,billing,legal,late");
  await expect(out(page, "tickets-status")).toHaveText("Moved Billing to position 3 of 4.");
  await expect(grip).toBeFocused();
  await expect(row).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets")).not.toHaveAttribute("data-dragging");
  expect(
    await row.evaluate((element) => element.style.getPropertyValue("--og-reorder-offset")),
  ).toBe("");
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,sales,billing,legal,late",
  );
  await expect(out(page, "grip-clicks")).toHaveText("0");

  // The latch doesn't take the next keyboard activation.
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 3 of 4.");
  await page.keyboard.press("Escape");
});

test("DN7 a press released before it travels writes nothing and its click reaches the Grip; a drag released outside the list cancels and its trailing click doesn't", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  const start = await centre(grip);
  const root = await out(page, "tickets").boundingBox();

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 2);
  await page.mouse.up();
  await expect(out(page, "grip-clicks")).toHaveText("1");
  await expect(out(page, "tickets-status")).toHaveText("");

  // Past Support's midpoint, so a release inside would write.
  const support = await centre(out(page, "row-support"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, support.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 2 of 4.");
  await page.mouse.move((root?.x ?? 0) + (root?.width ?? 0) + 30, support.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 2 of 4.");
  await page.mouse.up();
  await expect(out(page, "tickets-status")).toHaveText("Billing returned to position 1 of 4.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "grip-clicks")).toHaveText("1");
  await expect(out(page, "tickets-history")).toHaveText("");
});

test("DN7 a pointerup from another pointer doesn't finish the captured drag, and a pointercancel cancels it", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);
  await trackPointer(page);

  const grip = out(page, "billing-grip");
  const start = await centre(grip);
  const sales = await centre(out(page, "row-sales"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, sales.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 3 of 4.");

  const send = (type: string, other: boolean) =>
    grip.evaluate(
      (element, [type, other, x, y]) => {
        const pressed = (window as unknown as { pressedPointer: number }).pressedPointer;

        element.dispatchEvent(
          new PointerEvent(type as string, {
            pointerId: other ? pressed + 7 : pressed,
            isPrimary: true,
            pointerType: "mouse",
            clientX: x as number,
            clientY: y as number,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [type, other, start.x, sales.y + 4] as const,
    );

  await send("pointerup", true);
  await expect(out(page, "row-billing")).toHaveAttribute("data-dragging", "");
  await expect(out(page, "tickets-history")).toHaveText("");

  await send("pointercancel", false);
  await expect(out(page, "tickets-status")).toHaveText("Billing returned to position 1 of 4.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText("");
});

test("DN7 a wheel scroll under a still pointer moves the slot before the release, which lands where Status said; a pending press released after a wheel scroll writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();

  const start = await centre(out(page, "long-01-grip"));

  // Pending: the scroll doesn't activate it, and the release writes nothing.
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.wheel(0, 120);
  await page.mouse.up();
  await expect(out(page, "long-status")).toHaveText("");
  await expect(out(page, "long-history")).toHaveText("");
  // The wheel scrolls smoothly: wait until it settles, then go back to the top.
  await out(page, "long-scroller").evaluate(async (element) => {
    let last = -1;
    let still = 0;

    while (still < 5) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = element.scrollTop === last ? still + 1 : 0;
      last = element.scrollTop;
    }

    element.scrollTop = 0;
  });
  expect(await insideScroller(page, "long-scroller", "long-01-grip")).toBe(true);

  // The second row, so the pointer stays out of the auto-scroll edge zones.
  const second = await centre(out(page, "long-02-grip"));

  await page.mouse.move(second.x, second.y);
  await page.mouse.down();
  await page.mouse.move(second.x, second.y + 10);
  await expect(out(page, "long-status")).toHaveText("Grabbed long-02 at 2/20.");
  await page.mouse.wheel(0, 200);
  await expect(out(page, "long-status")).not.toHaveText("Grabbed long-02 at 2/20.");
  await expect(out(page, "long-status")).toHaveText(/^long-02 over \d+\/20\.$/);
  // The wheel scrolls smoothly: read Status once it settled, so the release measures the same slot.
  await settledScroll(page, "long-scroller");

  const shown = Number((await out(page, "long-status").textContent())?.match(/over (\d+)/)?.[1]);

  expect(shown).toBeGreaterThan(2);
  await page.mouse.up();
  await expect(out(page, "long-status")).toHaveText(`Dropped long-02 at ${shown}/20.`);

  const value = (await out(page, "long-value").textContent())?.split(",") ?? [];

  expect(value.indexOf("long-02")).toBe(shown - 1);
});

test("DN7 a drag reorders rows of different heights with gaps between them, and table rows", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);
  await out(page, "gaps").scrollIntoViewIfNeeded();

  const tall = await centre(out(page, "tall-grip"));
  const mid = await centre(out(page, "row-mid"));

  await page.mouse.move(tall.x, tall.y);
  await page.mouse.down();
  await page.mouse.move(tall.x, tall.y + 10);
  await page.mouse.move(tall.x, mid.y + 2);
  await expect(out(page, "gaps-status")).toHaveText("tall, position 3 of 4.");
  await page.mouse.up();
  await expect(out(page, "gaps-value")).toHaveText("short,mid,tall,tiny");

  await out(page, "rows").scrollIntoViewIfNeeded();

  const rowsInstructions = await out(page, "rows-instructions").getAttribute("id");

  expect(rowsInstructions).toBeTruthy();
  await expect(out(page, "row-a-grip")).toHaveAttribute("aria-describedby", rowsInstructions!);

  const b = await centre(out(page, "row-b-grip"));
  const a = await centre(out(page, "row-row-a"));

  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y - 10);
  await page.mouse.move(b.x, a.y - 2);
  await expect(out(page, "row-row-b")).toHaveAttribute("data-dragging", "");
  await expect.poll(() => marks(page, "rows")).toEqual(["row-row-a:before"]);
  await page.mouse.up();
  await expect(out(page, "rows-value")).toHaveText("row-b,row-a,row-c,row-d");
  await expect(out(page, "rows-status")).toHaveText("Moved row-b to position 1 of 4.");
});

test("DN7 a trusted touch drag on a Grip with touch-action none reorders without scrolling the page (Chromium)", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  // CDP touch input is Chromium-only; Firefox and WebKit touch are unproven.
  if (info.project.use.browserName !== "chromium") {
    return;
  }

  const grip = out(page, "billing-grip");

  expect(await grip.evaluate((element) => getComputedStyle(element).touchAction)).toBe("none");

  const session = await page.context().newCDPSession(page);
  const from = await centre(grip);
  const sales = await centre(out(page, "row-sales"));
  const scrollY = await page.evaluate(() => window.scrollY);

  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });

  for (let step = 1; step <= 4; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x, y: from.y + ((sales.y + 4 - from.y) * step) / 4 }],
    });
  }

  await expect(out(page, "tickets-status")).toHaveText("Billing, position 3 of 4.");
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(out(page, "tickets-value")).toHaveText("archived,support,sales,billing,legal,late");
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
});

/** Records the latest pointerdown's ID on the window, for synthetic events of that pointer. */
async function trackPointer(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener(
      "pointerdown",
      (event) => {
        (window as unknown as { pressedPointer: number }).pressedPointer = event.pointerId;
      },
      { capture: true },
    );
  });
}

test("DN7 Escape during a mouse drag cancels it, and the press's click, released over the Grip a task later, still doesn't reach the Grip's listeners", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  const start = await centre(grip);
  const sales = await centre(out(page, "row-sales"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, sales.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 3 of 4.");
  await page.keyboard.press("Escape");
  await expect(out(page, "tickets-status")).toHaveText("Billing returned to position 1 of 4.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
  await page.mouse.move(start.x, start.y);
  await page.mouse.up();
  // Two frames, so a click that got through has rendered its count.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(out(page, "grip-clicks")).toHaveText("0");
  await expect(out(page, "tickets-history")).toHaveText("");

  // The next press's click is the user's again.
  await page.mouse.click(start.x, start.y);
  await expect(out(page, "grip-clicks")).toHaveText("1");
});

test("DN7 removing the dragged item's Grip, its row kept, cancels the drag with the changed message", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const start = await centre(out(page, "billing-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await expect(out(page, "row-billing")).toHaveAttribute("data-dragging", "");
  await setFlag(page, "gripless", true);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText("");
});

test("DN7 a dragged Grip taken out of the document without being destroyed ends the drag with the changed message at the next pointer event, and its release writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const start = await centre(out(page, "billing-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await expect(out(page, "row-billing")).toHaveAttribute("data-dragging", "");
  await out(page, "billing-grip").evaluate((grip) => {
    grip.remove();
  });
  await page.mouse.move(start.x, start.y + 80);
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText("");
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
});

test("DN7 a listener that takes the dragged Grip out of the document earlier in the release's own dispatch cancels the drop with the changed message and writes nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const start = await centre(out(page, "billing-grip"));
  const target = await centre(out(page, "row-legal"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await page.mouse.move(start.x, target.y + 4);
  await expect(out(page, "tickets-status")).toHaveText("Billing, position 4 of 4.");
  await page.evaluate(() => {
    window.addEventListener(
      "pointerup",
      () => {
        document.querySelector('[data-testid="billing-grip"]')?.remove();
      },
      { capture: true, once: true },
    );
  });
  await page.mouse.up();
  await expect(out(page, "tickets-status")).toHaveText("Reorder of Billing canceled.");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets-history")).toHaveText("");
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
});

test("DN7 a pending press whose list changed gives its capture back at its next move and never becomes a drag", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);
  await trackPointer(page);

  const grip = out(page, "billing-grip");
  const start = await centre(grip);
  const captured = () =>
    grip.evaluate((element) =>
      element.hasPointerCapture((window as unknown as { pressedPointer: number }).pressedPointer),
    );

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 2);
  expect(await captured()).toBe(true);
  await setFlag(page, "late", true);
  await page.mouse.move(start.x, start.y + 3);
  expect(await captured()).toBe(false);
  await page.mouse.move(start.x, start.y + 40);
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets-status")).toHaveText("");
  await expect(ticketsState(page)).toContainText("|false||");
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText("");
});

test("DN7 a dispatched pointerdown reusing the hovering mouse's pointer, whose buttons are up, gets no capture and starts nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  await grip.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    window.addEventListener(
      "pointermove",
      (event) => {
        (window as unknown as { hoveringPointer: number }).hoveringPointer = event.pointerId;
      },
      { capture: true },
    );
  });
  const at = await centre(grip);
  await page.mouse.move(at.x - 2, at.y);
  await page.mouse.move(at.x, at.y);

  const captured = await grip.evaluate((element, at) => {
    const pointerId = (window as unknown as { hoveringPointer: number }).hoveringPointer;
    const send = (type: string, y: number) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          isPrimary: true,
          button: type === "pointerdown" ? 0 : -1,
          buttons: 1,
          pointerType: "mouse",
          clientX: at.x,
          clientY: y,
          bubbles: true,
          cancelable: true,
        }),
      );

    send("pointerdown", at.y);
    const held = element.hasPointerCapture(pointerId);
    send("pointermove", at.y + 40);
    return held;
  }, at);

  expect(captured).toBe(false);
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets-status")).toHaveText("");
  await expect(ticketsState(page)).toContainText("|false||");
});

test("DN7 a dispatched pointerdown naming a pointer the engine doesn't have starts nothing and throws nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const grip = out(page, "billing-grip");
  const at = await centre(grip);

  await grip.evaluate((element, at) => {
    for (const type of ["pointerdown", "pointermove"]) {
      element.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 4242,
          isPrimary: true,
          button: 0,
          buttons: 1,
          pointerType: "mouse",
          clientX: at.x,
          clientY: at.y + (type === "pointermove" ? 40 : 0),
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  }, at);
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets-status")).toHaveText("");
});

/**
 * Waits until the scroller (`testId`, `"fixture-body"` for `<body>`, or the page's) keeps one
 * `scrollTop` for 5 frames.
 * @returns That `scrollTop` and the most it can scroll.
 */
async function settledScroll(
  page: Page,
  testId: string | null,
): Promise<{ top: number; max: number }> {
  return page.evaluate(async (testId) => {
    const element =
      testId === null
        ? document.scrollingElement!
        : testId === "fixture-body"
          ? document.body
          : document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
    let last = -1;
    let still = 0;

    while (still < 5) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = element.scrollTop === last ? still + 1 : 0;
      last = element.scrollTop;
    }

    return { top: last, max: element.scrollHeight - element.clientHeight };
  }, testId);
}

/**
 * Counts the animation frames the page requests during `ms`, other than the acceptance harness's
 * own `frame` sampler (observation.ts), then puts `requestAnimationFrame` back.
 */
async function framesRequestedWithin(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (ms) => {
    const request = window.requestAnimationFrame;
    let count = 0;

    window.requestAnimationFrame = (callback) => {
      if (callback.name !== "frame") {
        count += 1;
      }

      return request.call(window, callback);
    };

    try {
      await new Promise((resolve) => setTimeout(resolve, ms));
    } finally {
      window.requestAnimationFrame = request;
    }

    return count;
  }, ms);
}

/** How far `testId`'s bottom sits above `edge`, the visible bottom it was scrolled to. */
async function gapAbove(page: Page, testId: string, edge: number): Promise<number> {
  return (
    edge - (await out(page, testId).evaluate((element) => element.getBoundingClientRect().bottom))
  );
}

test("DN8 a still pointer in a self-scrolling root's bottom edge zone scrolls it, stops when the pointer leaves the zone and again once the last row is in view, and the drop lands on the offscreen slot Status named", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const root = out(page, "self");

  await root.scrollIntoViewIfNeeded();

  const box = (await root.boundingBox())!;
  const start = await centre(out(page, "self-01-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await expect(out(page, "self-status")).toHaveText("Picked up self-01, position 1 of 12.");
  await expect(out(page, "row-self-01")).toHaveCSS("overflow-anchor", "none");

  // Into the bottom zone, then back out once it scrolled.
  await page.mouse.move(start.x, box.y + box.height - 5);
  await expect.poll(() => root.evaluate((element) => element.scrollTop)).toBeGreaterThan(20);
  await page.mouse.move(start.x, box.y + box.height / 2);

  const left = await settledScroll(page, "self");

  expect(left.top).toBeLessThan(left.max);
  // Out of the zone, a still pointer requests no more frames.
  expect(await framesRequestedWithin(page, 250)).toBeLessThanOrEqual(1);

  // Back in: it scrolls until the last row is in view and stops there, though the dragged row's
  // own translation keeps extending the scroll range.
  await page.mouse.move(start.x, box.y + box.height - 5);
  await expect.poll(() => insideScroller(page, "self", "row-self-12")).toBe(true);

  const stopped = await settledScroll(page, "self");

  expect(stopped.top).toBeGreaterThan(left.top);
  expect((await settledScroll(page, "self")).top).toBe(stopped.top);

  // The last step stops at the row's edge, not a step past it.
  const visibleBottom = await root.evaluate(
    (element) => element.getBoundingClientRect().top + element.clientTop + element.clientHeight,
  );
  const gap = await gapAbove(page, "row-self-12", visibleBottom);

  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(1);
  await expect(out(page, "self-status")).toHaveText("self-01, position 12 of 12.");
  await page.mouse.up();
  await expect(out(page, "self-status")).toHaveText("Moved self-01 to position 12 of 12.");
  await expect(out(page, "row-self-01")).toHaveCSS("overflow-anchor", "auto");
  await expect(out(page, "self-value")).toHaveText(
    "self-02,self-03,self-04,self-05,self-06,self-07,self-08,self-09,self-10,self-11,self-12,self-01",
  );
});

test("DN8 a dragged Grip taken out of the document while a still pointer auto-scrolls ends the drag at the next frame, before any pointer event, and the scroller stops", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const root = out(page, "self");

  await root.scrollIntoViewIfNeeded();

  const box = (await root.boundingBox())!;
  const start = await centre(out(page, "self-01-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await page.mouse.move(start.x, box.y + box.height - 5);
  await expect.poll(() => root.evaluate((element) => element.scrollTop)).toBeGreaterThan(20);
  await out(page, "self-01-grip").evaluate((grip) => {
    grip.remove();
  });
  await expect(out(page, "self-status")).toHaveText("Reorder of self-01 canceled.");
  await expect(out(page, "row-self-01")).not.toHaveAttribute("data-dragging");

  const stopped = await settledScroll(page, "self");

  expect(stopped.top).toBeLessThan(stopped.max);
  expect((await settledScroll(page, "self")).top).toBe(stopped.top);
  await page.mouse.up();
  await expect(out(page, "self-value")).toHaveText(
    "self-01,self-02,self-03,self-04,self-05,self-06,self-07,self-08,self-09,self-10,self-11,self-12",
  );
});

test("DN8 a pointer in the top edge zone scrolls up to the start, and past the edge, outside the list, the drag still scrolls and then cancels on release", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const root = out(page, "self");

  await root.scrollIntoViewIfNeeded();
  await root.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });

  const box = (await root.boundingBox())!;
  const start = await centre(out(page, "self-11-grip"));

  expect(start.y - box.y).toBeGreaterThan(40);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y - 6);
  await expect(out(page, "self-status")).toHaveText("Picked up self-11, position 11 of 12.");

  await page.mouse.move(start.x, box.y + 5);
  await expect.poll(async () => (await settledScroll(page, "self")).top).toBe(0);
  await expect(out(page, "self-status")).toHaveText("self-11, position 1 of 12.");
  await page.mouse.up();
  await expect(out(page, "self-status")).toHaveText("Moved self-11 to position 1 of 12.");
  await expect(out(page, "self-value")).toHaveText(
    "self-11,self-01,self-02,self-03,self-04,self-05,self-06,self-07,self-08,self-09,self-10,self-12",
  );

  // Past the top edge and outside the root: still scrolling, released outside, so it cancels.
  await root.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });

  const again = await centre(out(page, "self-10-grip"));

  await page.mouse.move(again.x, again.y);
  await page.mouse.down();
  await page.mouse.move(again.x, again.y - 6);
  await page.mouse.move(again.x, box.y - 20);
  await expect.poll(async () => (await settledScroll(page, "self")).top).toBe(0);
  await page.mouse.up();
  await expect(out(page, "self-status")).toHaveText("self-10 returned to position 11 of 12.");
});

test("DN8 a root inside a scroller auto-scrolls that scroller, here inside a Dialog, and drops on a slot it brought into view", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  await out(page, "long-open").click();
  await expect(out(page, "long-dialog")).toBeVisible();

  const scroller = out(page, "long-scroller");
  const box = (await scroller.boundingBox())!;
  const start = await centre(out(page, "long-02-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "long-status")).toHaveText("Grabbed long-02 at 2/20.");
  await page.mouse.move(start.x, box.y + box.height - 4);

  await expect.poll(() => insideScroller(page, "long-scroller", "row-long-20")).toBe(true);
  expect((await settledScroll(page, "long-scroller")).top).toBeGreaterThan(400);
  await expect(out(page, "long-status")).toHaveText("long-02 over 20/20.");
  await page.mouse.up();
  await expect(out(page, "long-status")).toHaveText("Dropped long-02 at 20/20.");
  expect((await out(page, "long-value").textContent())?.split(",").at(-1)).toBe("long-02");
});

test("DN8 a list with no scrolling ancestor auto-scrolls the page at the viewport's bottom edge until its last row is in view, not to the page's end, and drops there", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 900, height: 200 });
  await fixture(page, "reorder", info);

  await out(page, "gaps").evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });

  const start = await centre(out(page, "tall-grip"));
  const before = await settledScroll(page, null);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "gaps-status")).toHaveText("Picked up tall, position 1 of 4.");

  await page.mouse.move(start.x, 196);
  await expect
    .poll(() => out(page, "row-tiny").evaluate((element) => element.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(200);

  const stopped = await settledScroll(page, null);

  expect(stopped.top).toBeGreaterThan(before.top);
  expect(stopped.top).toBeLessThan(stopped.max);

  const viewport = await page.evaluate(() => document.documentElement.clientHeight);
  const gap = await gapAbove(page, "row-tiny", viewport);

  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(1);
  expect((await settledScroll(page, null)).top).toBe(stopped.top);
  await expect(out(page, "gaps-status")).toHaveText("tall, position 4 of 4.");
  await page.mouse.up();
  await expect(out(page, "gaps-status")).toHaveText("Moved tall to position 4 of 4.");
  await expect(out(page, "gaps-value")).toHaveText("short,mid,tiny,tall");
});

// The root's overflow isn't `visible` on both axes, so the body keeps its own overflow and scrolls.
const selfScrollingBodies = [
  { layout: "under a root with hidden overflow", root: { overflow: "hidden" }, body: {} },
  {
    layout: "under a root with overflow-x clip and overflow-y visible",
    root: { overflowX: "clip", overflowY: "visible" },
    body: {},
  },
  { layout: "with layout containment under a visible root", root: {}, body: { contain: "layout" } },
  { layout: "with style containment under a visible root", root: {}, body: { contain: "style" } },
];

for (const { layout, root, body: bodyStyle } of selfScrollingBodies) {
  test(`DN8 a body that scrolls itself ${layout} is the scroller: a list with no other scrolling ancestor auto-scrolls the body and drops there`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 900, height: 200 });
    await fixture(page, "reorder", info);

    // An app shell whose body scrolls.
    await page.evaluate(
      ([root, body]) => {
        Object.assign(document.documentElement.style, root);
        Object.assign(document.body.style, {
          margin: "0",
          blockSize: "100dvh",
          overflowY: "auto",
          ...body,
        });
      },
      [root, bodyStyle],
    );
    await out(page, "gaps").evaluate((element) => {
      element.scrollIntoView({ block: "start" });
    });

    const body = await settledScroll(page, "fixture-body");
    const start = await centre(out(page, "tall-grip"));

    expect(body.max - body.top).toBeGreaterThan(100);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 10);
    await expect(out(page, "gaps-status")).toHaveText("Picked up tall, position 1 of 4.");
    await page.mouse.move(start.x, 196);
    await expect
      .poll(() =>
        out(page, "row-tiny").evaluate((element) => element.getBoundingClientRect().bottom),
      )
      .toBeLessThanOrEqual(200);
    expect((await settledScroll(page, "fixture-body")).top).toBeGreaterThan(body.top);
    await expect(out(page, "gaps-status")).toHaveText("tall, position 4 of 4.");
    await page.mouse.up();
    await expect(out(page, "gaps-status")).toHaveText("Moved tall to position 4 of 4.");
    await expect(out(page, "gaps-value")).toHaveText("short,mid,tiny,tall");
  });
}

test("DN8 a body whose own overflow clips an inner scroller bounds its visible edge: the pointer at the body's bottom scrolls the scroller", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 900, height: 500 });
  await fixture(page, "reorder", info);

  // The 150 px self-scrolling root under a 100 px body that clips it and doesn't hand its overflow
  // to the viewport.
  await page.evaluate(() => {
    document.documentElement.style.overflow = "hidden";
    Object.assign(document.body.style, {
      margin: "0",
      padding: "0",
      blockSize: "100px",
      overflow: "hidden",
    });
  });
  await out(page, "self").evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });

  const root = out(page, "self");

  expect(
    Math.abs(await root.evaluate((element) => element.getBoundingClientRect().top)),
  ).toBeLessThan(1);

  const start = await centre(out(page, "self-01-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "self-status")).toHaveText("Picked up self-01, position 1 of 12.");
  // 5 px above the body's bottom, 55 px above the scroller's own.
  await page.mouse.move(start.x, 95);
  await expect.poll(() => root.evaluate((element) => element.scrollTop)).toBeGreaterThan(20);
  await page.keyboard.press("Escape");
  await expect(out(page, "self-status")).toHaveText("self-01 returned to position 1 of 12.");
  await page.mouse.up();
});

test("DN8 a page whose overflow is locked doesn't auto-scroll: a list with no scrolling ancestor keeps the page where it is", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 900, height: 200 });
  await fixture(page, "reorder", info);

  await out(page, "gaps").evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });
  await page.addStyleTag({ content: "html { overflow: hidden; }" });

  const start = await centre(out(page, "tall-grip"));
  const before = await settledScroll(page, null);

  expect(before.max).toBeGreaterThan(before.top + 100);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "gaps-status")).toHaveText("Picked up tall, position 1 of 4.");
  await page.mouse.move(start.x, 196);
  await expect(out(page, "gaps-status")).toHaveText(/^tall, position [234] of 4\.$/);

  const after = await settledScroll(page, null);

  expect(after.top).toBe(before.top);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(out(page, "gaps-value")).toHaveText("tall,short,mid,tiny");
});

test("DN8 a scroller cut off by an ancestor pane takes the pane's bottom as its visible edge, and a display: contents wrapper in between clips nothing", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const pane = out(page, "clip-pane");

  await pane.scrollIntoViewIfNeeded();

  const box = (await pane.boundingBox())!;
  const start = await centre(out(page, "clip-01-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");

  // 5 px above the pane's bottom, 165 px above the scroller's own.
  await page.mouse.move(start.x, box.y + box.height - 5);
  await expect
    .poll(() => out(page, "clip-scroller").evaluate((element) => element.scrollTop))
    .toBeGreaterThan(40);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(out(page, "clip-value")).toHaveText(
    "clip-01,clip-02,clip-03,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12",
  );
});

test("DN8 a release below a pane that clips the list cancels, though the root's border box reaches there; one inside the pane drops", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const pane = out(page, "clip-pane");
  const initial =
    "clip-01,clip-02,clip-03,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12";

  await pane.scrollIntoViewIfNeeded();

  const box = (await pane.boundingBox())!;
  const root = (await out(page, "clip").boundingBox())!;
  const below = box.y + box.height + 10;
  let start = await centre(out(page, "clip-01-grip"));

  expect(root.y + root.height).toBeGreaterThan(below);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 30);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");
  await page.mouse.move(start.x, below);
  await page.mouse.up();
  await expect(out(page, "clip-status")).toHaveText("clip-01 returned to position 1 of 12.");
  await expect(out(page, "clip-value")).toHaveText(initial);

  await out(page, "clip-scroller").evaluate((element) => {
    element.scrollTop = 0;
  });
  start = await centre(out(page, "clip-01-grip"));

  const third = await centre(out(page, "clip-03-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");
  await page.mouse.move(third.x, third.y + 4);
  await expect(out(page, "clip-status")).toHaveText("clip-01, position 3 of 12.");
  await page.mouse.up();
  await expect(out(page, "clip-value")).toHaveText(
    "clip-02,clip-03,clip-01,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12",
  );
});

test("DN8 a release counts a clipping ancestor only on the axes it clips: past an x-only clip it cancels, in a y-only clip's horizontal overhang it drops", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  const initial =
    "clip-01,clip-02,clip-03,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12";
  const clipPane = (overflowX: string, overflowY: string) =>
    page.evaluate(
      ([x, y]) => {
        const pane = document.querySelector<HTMLElement>('[data-testid="clip-pane"]')!;

        pane.style.overflowX = x;
        pane.style.overflowY = y;
      },
      [overflowX, overflowY],
    );

  // A 100 px pane around a 300 px scroller: the list overhangs the pane to the right.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="clip-pane"]')!.style.inlineSize = "100px";
    document.querySelector<HTMLElement>('[data-testid="clip-scroller"]')!.style.inlineSize =
      "300px";
  });
  await clipPane("clip", "visible");
  await out(page, "clip-pane").scrollIntoViewIfNeeded();

  const pane = (await out(page, "clip-pane").boundingBox())!;
  const root = (await out(page, "clip").boundingBox())!;
  const right = pane.x + 200;
  const start = await centre(out(page, "clip-01-grip"));
  const third = await centre(out(page, "clip-03-grip"));

  expect(root.x + root.width).toBeGreaterThan(right);

  // The pane clips only x: the point right of it is hidden, though inside the list's box.
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");
  await page.mouse.move(right, third.y + 4);
  await expect(out(page, "clip-status")).toHaveText("clip-01, position 3 of 12.");
  await page.mouse.up();
  await expect(out(page, "clip-status")).toHaveText("clip-01 returned to position 1 of 12.");
  await expect(out(page, "clip-value")).toHaveText(initial);

  // The pane clips only y: the same point is in its visible horizontal overhang.
  await clipPane("visible", "clip");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");
  await page.mouse.move(right, third.y + 4);
  await expect(out(page, "clip-status")).toHaveText("clip-01, position 3 of 12.");
  await page.mouse.up();
  await expect(out(page, "clip-value")).toHaveText(
    "clip-02,clip-03,clip-01,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12",
  );
});

test("DN8 a pane clips a positioned list only when it's on the list's containing-block chain: a fixed or absolute list escapes it, as from a query container, a transformed or positioned pane clips it", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);
  await out(page, "clip-pane").scrollIntoViewIfNeeded();

  const origin = (await out(page, "clip-pane").boundingBox())!;

  // A 100 px pane that clips only x, around a 300 px list it doesn't size.
  const place = (position: string, pane: Record<string, string>, at: { x: number; y: number }) =>
    page.evaluate(
      ([position, pane, at]) => {
        const element = document.querySelector<HTMLElement>('[data-testid="clip-pane"]')!;
        const scroller = document.querySelector<HTMLElement>('[data-testid="clip-scroller"]')!;

        element.removeAttribute("style");
        Object.assign(
          element.style,
          { inlineSize: "100px", overflowX: "clip", overflowY: "visible" },
          pane,
        );
        Object.assign(scroller.style, {
          position,
          insetInlineStart: `${at.x}px`,
          insetBlockStart: `${at.y}px`,
          inlineSize: "300px",
        });
      },
      [position, pane, at] as const,
    );
  // Drags the first row to slot 3 and releases 200 px right of the pane's left edge.
  const release = async () => {
    const first = page.locator('[data-testid="clip"] li').first();
    const id = (await first.getAttribute("data-testid"))!.slice("row-".length);
    const pane = (await out(page, "clip-pane").boundingBox())!;
    const start = await centre(out(page, `${id}-grip`));
    const third = await centre(page.locator('[data-testid="clip"] li').nth(2).locator("button"));

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 10);
    await expect(out(page, "clip-status")).toHaveText(`Picked up ${id}, position 1 of 12.`);
    await page.mouse.move(pane.x + 200, third.y + 4);
    await expect(out(page, "clip-status")).toHaveText(`${id}, position 3 of 12.`);
    await page.mouse.up();

    return id;
  };
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));

  await place("fixed", {}, origin);
  let id = await release();
  await expect(out(page, "clip-status")).toHaveText(`Moved ${id} to position 3 of 12.`);

  // A query container applies no layout containment, so it doesn't hold the fixed list.
  await place("fixed", { containerType: "inline-size" }, origin);
  id = await release();
  await expect(out(page, "clip-status")).toHaveText(`Moved ${id} to position 3 of 12.`);

  await place("fixed", { transform: "translate(0)" }, { x: 0, y: 0 });
  id = await release();
  await expect(out(page, "clip-status")).toHaveText(`${id} returned to position 1 of 12.`);

  await place("absolute", {}, { x: origin.x + scroll.x, y: origin.y + scroll.y });
  id = await release();
  await expect(out(page, "clip-status")).toHaveText(`Moved ${id} to position 3 of 12.`);

  await place("absolute", { position: "relative" }, { x: 0, y: 0 });
  id = await release();
  await expect(out(page, "clip-status")).toHaveText(`${id} returned to position 1 of 12.`);
});

test("DN8 a viewport-fixed list that doesn't scroll leaves the page still at the viewport's edge", async ({
  page,
}, info) => {
  await fixture(page, "reorder", info);

  // The list's scroller, fixed with rows past the viewport's bottom, inside a pane that doesn't hold it.
  const height = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="clip-scroller"]')!;

    Object.assign(scroller.style, {
      position: "fixed",
      insetInlineStart: "0px",
      insetBlockStart: `${innerHeight - 150}px`,
      blockSize: "auto",
      overflow: "visible",
      background: "Canvas",
    });
    scrollTo(0, 0);

    return innerHeight;
  });

  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight)).toBeGreaterThan(
    height + 200,
  );

  const start = await centre(out(page, "clip-01-grip"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "clip-status")).toHaveText("Picked up clip-01, position 1 of 12.");
  await page.mouse.move(start.x, height - 10);
  await expect(out(page, "clip-status")).not.toHaveText("Picked up clip-01, position 1 of 12.");
  expect(await framesRequestedWithin(page, 500)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(out(page, "clip-value")).toHaveText(
    "clip-01,clip-02,clip-03,clip-04,clip-05,clip-06,clip-07,clip-08,clip-09,clip-10,clip-11,clip-12",
  );
});

test("DN8 a page whose overflow is locked during a drag stops auto-scrolling from the next frame", async ({
  page,
}, info) => {
  // 150 px leaves the list's end about 70 px below the edge, more than a slow frame scrolls.
  await page.setViewportSize({ width: 900, height: 150 });
  await fixture(page, "reorder", info);

  await out(page, "gaps").evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });

  const start = await centre(out(page, "tall-grip"));
  const before = await settledScroll(page, null);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10);
  await expect(out(page, "gaps-status")).toHaveText("Picked up tall, position 1 of 4.");
  await page.mouse.move(start.x, 146);

  // Lock the page as soon as it scrolls, while the list's end is still below the edge.
  const locked = await page.evaluate(async (from) => {
    while (scrollY === from) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    document.documentElement.style.overflow = "hidden";

    return scrollY;
  }, before.top);
  const after = await settledScroll(page, null);

  expect(after.top).toBeLessThanOrEqual(locked + 12);
  expect(
    await out(page, "row-tiny").evaluate((element) => element.getBoundingClientRect().bottom),
  ).toBeGreaterThan(150);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(out(page, "gaps-value")).toHaveText("tall,short,mid,tiny");
});

/** The parts DN9 compares between the server HTML and hydration. */
const serverParts = [
  "tickets",
  "row-billing",
  "row-support",
  "support-down",
  "form-b-down",
  "billing-grip",
  "billing-up",
  "billing-down",
  "legal-down",
  "support-grip",
  "tickets-instructions",
  "tickets-status",
  "form",
  "form-a-grip",
  "form-a-up",
  "form-status",
  "zeros",
  "zero-row-0",
  "zero-0-up",
  "zero-row-7",
  "zero-7-up",
  "zero-9-up",
] as const;

/** Each DN9 part's attributes, and the text of Instructions and Status. */
async function serverSnapshot(
  page: Page,
  parts: readonly string[] = serverParts,
): Promise<Record<string, Record<string, string>>> {
  return page.evaluate((ids) => {
    const snapshot: Record<string, Record<string, string>> = {};

    for (const id of ids) {
      const element = document.querySelector(`[data-testid="${id}"]`);

      if (element === null) {
        throw new Error(`${id} isn't rendered.`);
      }

      const entry: Record<string, string> = {};

      for (const attribute of Array.from(element.attributes)) {
        if (
          attribute.name.startsWith("_ng") ||
          attribute.name === "ngh" ||
          // Incremental hydration's block marker, removed once its block hydrates.
          attribute.name === "ngb" ||
          attribute.name === "jsaction"
        ) {
          continue;
        }

        entry[attribute.name] = attribute.value;
      }

      if (id.endsWith("-instructions") || id.endsWith("-help") || id.endsWith("-status")) {
        entry["#text"] = element.textContent ?? "";
      }

      snapshot[id] = entry;
    }

    return snapshot;
  }, parts);
}

test("DN9 server HTML renders the Instructions' text and generated ID, each Grip's aria-describedby naming them or keeping an authored one, an empty Status, and disabled Move buttons at the ends and for an item outside the value, with no session marks; eager and incremental hydration keep every node and attribute", async ({
  page,
}, info) => {
  let server: Awaited<ReturnType<typeof serverSnapshot>> = {};

  await fixture(page, "reorder", info, async () => {
    server = await serverSnapshot(page);
  });

  const instructionsId = server["tickets-instructions"]?.["id"];

  expect(instructionsId).toMatch(/^og-reorder-instructions-s\d+$/);
  expect(server["tickets-instructions"]?.["#text"]).toBe(
    "Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.",
  );
  expect(server["billing-grip"]).toMatchObject({
    type: "button",
    "aria-describedby": instructionsId,
  });
  expect(server["support-grip"]?.["aria-describedby"]).toBe(instructionsId);
  expect(server["form-a-grip"]?.["aria-describedby"]).toBe("form-help");
  expect(server["tickets-status"]).toMatchObject({ role: "status", "#text": "" });
  expect(server["form-status"]).toMatchObject({ role: "status", "#text": "" });

  for (const id of ["billing-up", "legal-down", "form-a-up", "zero-0-up", "zero-7-up"]) {
    expect(server[id], id).toMatchObject({ "aria-disabled": "true", "data-disabled": "" });
  }

  for (const id of ["billing-down", "zero-9-up", "billing-grip", "support-grip", "form-a-grip"]) {
    expect(server[id]?.["aria-disabled"], id).toBeUndefined();
    expect(server[id]?.["disabled"], id).toBeUndefined();
  }

  for (const id of ["tickets", "row-billing", "form", "zeros", "zero-row-0", "zero-row-7"]) {
    for (const mark of ["data-dragging", "data-grabbed", "data-drop", "data-disabled", "style"]) {
      expect(server[id]?.[mark], `${id} ${mark}`).toBeUndefined();
    }
  }

  expect(await serverSnapshot(page)).toEqual(server);

  // Hydrated, the Grip works.
  await out(page, "billing-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
  await page.keyboard.press("Escape");
});

test("DN9 server HTML of a disabled item and a readonly form renders natively disabled Grips, disabled Move buttons and the item's data-disabled, and eager and incremental hydration keep them", async ({
  page,
}, info) => {
  let server: Awaited<ReturnType<typeof serverSnapshot>> = {};

  await fixture(page, "reorder?support-disabled&frozen", info, async () => {
    server = await serverSnapshot(page);
  });

  expect(server["support-grip"]?.["disabled"]).toBe("");
  expect(server["form-a-grip"]?.["disabled"]).toBe("");
  expect(server["billing-grip"]?.["disabled"]).toBeUndefined();
  expect(server["form-a-up"]).toMatchObject({ "aria-disabled": "true", "data-disabled": "" });
  expect(await serverSnapshot(page)).toEqual(server);
  await expect(out(page, "row-support")).toHaveAttribute("data-disabled", "");
  await expect(out(page, "support-down")).toHaveAttribute("aria-disabled", "true");
  await expect(out(page, "form-b-down")).toHaveAttribute("aria-disabled", "true");
});

/**
 * Loads the fixture with bootstrap held and runs `before` while it is still the server's: under
 * eager hydration before the application bootstraps, under incremental hydration once the shell
 * attached with the fixture's block still dormant and every later script request held, so only
 * `before` can request the block. Then lets hydration finish without the attach click.
 */
async function hydrateAfter(
  page: Page,
  info: TestInfo,
  before: () => Promise<void>,
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const host = page.locator("acceptance-reorder-fixture");
  const release = await bootstrapHeld(page, "/reorder", info);
  let releaseChunks = (): void => {};
  let chunkHeld = false;

  try {
    if (incremental) {
      release();
      await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");

      const gate = new Promise<void>((resolve) => {
        releaseChunks = resolve;
      });

      await page.route("**/*", async (route) => {
        if (route.request().resourceType() !== "script") {
          await route.fallback();

          return;
        }

        chunkHeld = true;
        await gate;
        await route.continue();
      });
    }

    await expect(host).not.toHaveAttribute("data-client-rendered", /.*/);
    expect(chunkHeld).toBe(false);
    await before();

    if (incremental) {
      await expect.poll(() => chunkHeld, "the input requested the block's chunk").toBe(true);
      await expect(host).not.toHaveAttribute("data-client-rendered", /.*/);
    }
  } finally {
    releaseChunks();
    release();
  }

  await expect(host).toHaveAttribute("data-client-rendered", "true");
}

test("DN10 Enter on a server-rendered Grip before hydration picks nothing up once it hydrates, eager before bootstrap and incremental where the key requests the block; the Grip keeps focus and a fresh Enter picks up", async ({
  page,
}, info) => {
  await hydrateAfter(page, info, async () => {
    await out(page, "billing-grip").focus();
    await page.keyboard.press("Enter");
  });

  await expect(out(page, "billing-grip")).toBeFocused();
  await expect(out(page, "tickets-status")).toHaveText("");
  await expect(ticketsState(page)).toContainText("|false||");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-grabbed");
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-status")).toHaveText("Picked up Billing, position 1 of 4.");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,billing,sales,legal,late",
  );
});

test("DN10 a Move click before hydration writes nothing once it hydrates, and a fresh click moves once", async ({
  page,
}, info) => {
  await hydrateAfter(page, info, async () => {
    await out(page, "billing-down").click();
  });

  await expect(out(page, "tickets-history")).toHaveText("");
  await expect(out(page, "tickets-value")).toHaveText("billing,archived,support,sales,legal,late");
  await out(page, "billing-down").click();
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,billing,sales,legal,late",
  );
});

test("DN10 a press held on a Grip through hydration and moved over other rows after it never becomes a drag: no capture, active State, Status or write; a fresh drag then drops once", async ({
  page,
}, info) => {
  await hydrateAfter(page, info, async () => {
    const start = await centre(out(page, "billing-grip"));

    await trackPointer(page);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 10, { steps: 2 });
  });

  // Still held: on through Sales' slot, then released inside the list.
  const start = await centre(out(page, "billing-grip"));
  const sales = await centre(out(page, "row-sales"));

  await page.mouse.move(start.x, sales.y + 4, { steps: 6 });
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");
  await expect(out(page, "tickets-status")).toHaveText("");
  await expect(ticketsState(page)).toContainText("|false||");
  expect(
    await out(page, "billing-grip").evaluate((element) =>
      element.hasPointerCapture((window as unknown as { pressedPointer: number }).pressedPointer),
    ),
  ).toBe(false);
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText("");
  await expect(out(page, "tickets-status")).toHaveText("");

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, sales.y + 4, { steps: 4 });
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,sales,billing,legal,late",
  );
});

test("DN10 a drag pressed, moved and released on a Grip before hydration does nothing once it hydrates, and a fresh drag drops once", async ({
  page,
}, info) => {
  await hydrateAfter(page, info, async () => {
    const start = await centre(out(page, "billing-grip"));
    const sales = await centre(out(page, "row-sales"));

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, sales.y + 4, { steps: 4 });
    await page.mouse.up();
  });

  await expect(out(page, "tickets-history")).toHaveText("");
  await expect(out(page, "tickets-status")).toHaveText("");
  await expect(out(page, "row-billing")).not.toHaveAttribute("data-dragging");

  const start = await centre(out(page, "billing-grip"));
  const sales = await centre(out(page, "row-sales"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, sales.y + 4, { steps: 4 });
  await page.mouse.up();
  await expect(out(page, "tickets-history")).toHaveText(
    "archived,support,sales,billing,legal,late",
  );
  await expect(out(page, "grip-clicks")).toHaveText("0");
});

/** Sets the split fixture's `hydrateC`, which hydrates C's block under incremental hydration. */
async function hydrateC(page: Page): Promise<void> {
  await page.evaluate(() => {
    (
      window as unknown as { reorderSplitFixture: { hydrateC: { set(value: boolean): void } } }
    ).reorderSplitFixture.hydrateC.set(true);
  });
}

/**
 * Loads the split fixture: C dehydrated under incremental hydration, rendered at once otherwise.
 * Without incremental hydration the browser replaces C's server placeholder, so the fixture
 * attaches without `fixture`'s check that hydration kept every server node.
 */
async function splitFixture(page: Page, info: TestInfo): Promise<boolean> {
  const release = await bootstrapHeld(page, "/reorder-split", info);

  release();
  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await out(page, "attach-fixture").click();
  await expect(out(page, "fixture-attached")).toHaveText("true");

  const incremental = info.project.metadata.hydration === "incremental";

  if (incremental) {
    await expect(out(page, "row-c")).not.toHaveAttribute("data-client-rendered", /.*/);
  } else {
    await expect(out(page, "row-c")).toHaveAttribute("data-client-rendered", "true");
  }

  return incremental;
}

test("DN11 while an item's block is still dehydrated, a grab counts only the registered items, and a drop writes past it without making it a destination: it keeps its place among the other values", async ({
  page,
}, info) => {
  const incremental = await splitFixture(page, info);
  const total = incremental ? 3 : 4;

  await out(page, "a-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "split-status")).toHaveText(`Picked up A, position 1 of ${total}.`);
  await page.keyboard.press("End");
  await expect(out(page, "split-status")).toHaveText(`A, position ${total} of ${total}.`);
  await page.keyboard.press("Enter");
  await expect(out(page, "split-status")).toHaveText(`Moved A to position ${total} of ${total}.`);
  await expect(out(page, "split-history")).toHaveText("b,c,d,a");
  await expect(out(page, "a-grip")).toBeFocused();

  if (incremental) {
    await expect(out(page, "row-c")).not.toHaveAttribute("data-client-rendered", /.*/);
    await hydrateC(page);
    await expect(out(page, "row-c")).toHaveAttribute("data-client-rendered", "true");
  }

  // C registered: the next grab counts it.
  await out(page, "d-grip").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "split-status")).toHaveText("Picked up D, position 3 of 4.");
  await page.keyboard.press("Escape");
});

test("DN11 an item's block hydrating during a keyboard grab cancels it with the changed message and writes nothing; a pointer drag over the dormant row lands beside the registered rows", async ({
  page,
}, info) => {
  const incremental = await splitFixture(page, info);

  if (incremental) {
    // A drag of A over the dormant C, released low in C's row: the slot counts B only above it.
    const start = await centre(out(page, "a-grip"));
    const c = (await out(page, "row-c").boundingBox())!;

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, c.y + c.height - 4, { steps: 4 });
    await expect(out(page, "split-status")).toHaveText("A, position 2 of 3.");
    await page.mouse.up();
    await expect(out(page, "split-history")).toHaveText("b,a,c,d");
    await expect(out(page, "row-c")).not.toHaveAttribute("data-client-rendered", /.*/);
  }

  await out(page, "b-grip").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(out(page, "split-active")).toHaveText("b");

  if (!incremental) {
    await page.keyboard.press("Escape");

    return;
  }

  await hydrateC(page);
  await expect(out(page, "row-c")).toHaveAttribute("data-client-rendered", "true");
  await expect(out(page, "split-status")).toHaveText("Reorder of B canceled.");
  await expect(out(page, "split-active")).toHaveText("");
  await expect(out(page, "split-history")).toHaveText("b,a,c,d");
  await expect(out(page, "b-grip")).toBeFocused();
});

const composerParts = [
  "tasks",
  "row-one",
  "row-pinned",
  "one-handle",
  "pinned-handle",
  "one-down",
  "one-first",
  "three-down",
  "pinned-down",
  "tasks-help",
  "tasks-status",
];

test("DN12 consumer parts composing every Reorder part through hostDirectives: an exposed value model and item inputs, a factory item, a Grip, Instructions and Status with nothing exposed, and a Move button whose own record sets its direction; the server renders the same descriptions and disabled ends, and keys, clicks and a drag move them", async ({
  page,
}, info) => {
  let server: Awaited<ReturnType<typeof serverSnapshot>> = {};

  await fixture(page, "reorder-composer", info, async () => {
    server = await serverSnapshot(page, composerParts);
  });

  const helpId = server["tasks-help"]?.["id"];

  expect(helpId).toMatch(/^og-reorder-instructions-s\d+$/);
  expect(server["tasks-help"]?.["#text"]).toContain("Press Space or Enter to pick up.");
  expect(server["one-handle"]).toMatchObject({ type: "button", "aria-describedby": helpId });
  expect(server["pinned-handle"]?.["aria-describedby"]).toBe(helpId);
  expect(server["tasks-status"]).toMatchObject({ role: "status", "#text": "" });
  expect(server["one-first"]).toMatchObject({ "aria-disabled": "true" });
  expect(server["three-down"]).toMatchObject({ "aria-disabled": "true" });
  expect(server["one-down"]?.["aria-disabled"]).toBeUndefined();
  expect(server["pinned-down"]?.["aria-disabled"]).toBeUndefined();
  expect(await serverSnapshot(page, composerParts)).toEqual(server);

  // The keyboard, through the composed Grip, with the item's exposed label.
  await out(page, "two-handle").focus();
  await page.keyboard.press("Enter");
  await expect(out(page, "tasks-status")).toHaveText("Picked up Task two, position 3 of 4.");
  await page.keyboard.press("ArrowUp");
  await expect(out(page, "tasks-status")).toHaveText("Task two, position 2 of 4.");
  await page.keyboard.press("Enter");
  await expect(out(page, "tasks-history")).toHaveText("one,two,pinned,three");

  // The factory item's value and label, moved by a Move button whose own input is its direction.
  await out(page, "pinned-down").click();
  await expect(out(page, "tasks-status")).toHaveText("Moved Pinned task to position 4 of 4.");
  await out(page, "three-first").click();
  await expect(out(page, "tasks-value")).toHaveText("three,one,two,pinned");

  // A drag through the composed Grip.
  const start = await centre(out(page, "one-handle"));
  const two = await centre(out(page, "row-two"));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, two.y + 4, { steps: 4 });
  await expect(out(page, "tasks-status")).toHaveText("Task one, position 3 of 4.");
  await page.mouse.up();
  await expect(out(page, "tasks-value")).toHaveText("three,two,one,pinned");
  await expect(out(page, "tasks-history")).toHaveText(
    "one,two,pinned,three|one,two,three,pinned|three,one,two,pinned|three,two,one,pinned",
  );
});
