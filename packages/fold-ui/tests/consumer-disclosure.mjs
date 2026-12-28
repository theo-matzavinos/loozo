// Accordion's and Collapsible's motion in one engine, against the consumer check's production build
// (consumer.mjs): panels open and close through a point in between, a second click turns them from
// where they are, reduced motion and native reveals (ID and text fragments, from a link and on a
// fresh page) move nothing, and the form recipe opens the section with errors and focuses its first
// control. Each scenario starts from a fresh hydrated page, and any page or hydration error fails
// the run.
//
// Nothing here depends on how fast the machine draws frames: a panel's transitions are held
// the moment they start, read at their start and midpoint and then let go, and every other step
// waits for a state.
//
// Usage: node tests/consumer-disclosure.mjs <app directory> <chromium|firefox|webkit>
import assert from "node:assert/strict";
import { launch, openPage } from "./consumer-scrolling.mjs";
import { startServer } from "./consumer-server.mjs";

const VIEWPORT = { width: 1184, height: 768 };
const CLOSED = { height: 0, opacity: 0 };
// An ordinary open or close: property, duration and delay.
const MOTION = ["grid-template-rows 180 0", "opacity 180 0"];
// Panels that can't be found while closed, because they opt out or their Collapsible is disabled:
// plain `hidden`. Every other closed panel is `hidden="until-found"`.
const UNFINDABLE = new Set([
  "invoice-filters-panel",
  "locked-more-panel",
  "notifications-panel",
  "profile-panel",
]);

/**
 * Runs in every page before its own scripts. Records which panels the server HTML holds open and,
 * for every panel, each transition or animation that runs, each `beforematch`, each reveal marker,
 * and its box at the moment its `hidden` goes away. `holdMotion(ids)` stops those panels' next motion halfway.
 */
function installRecorder() {
  const panels = "[data-slot=accordion-panel], [data-slot=collapsible-panel]";
  const markers = ["data-revealing", "data-concealing"];
  const recorder = { serverOpen: [], moves: {} };

  window.__disclosures = recorder;
  recorder.clear = () => {
    recorder.runs = [];
    recorder.matches = [];
    recorder.unhidden = [];
    recorder["data-revealing"] = [];
    recorder["data-concealing"] = [];
  };
  recorder.clear();

  for (const type of ["transitionrun", "animationstart"]) {
    addEventListener(
      type,
      (event) => {
        if (event.target.matches?.(panels)) {
          recorder.runs.push(event.target.id);
        }
      },
      { capture: true },
    );
  }

  addEventListener(
    "beforematch",
    (event) => {
      recorder.matches.push({
        id: event.target.id,
        trusted: event.isTrusted,
        hydrated: !document.querySelector("[ngh]"),
      });
    },
    { capture: true },
  );

  document.addEventListener("DOMContentLoaded", () => {
    for (const panel of document.querySelectorAll(panels)) {
      if (panel.hasAttribute("data-expanded")) {
        recorder.serverOpen.push(panel.id);
      }
    }
  });

  new MutationObserver((records) => {
    for (const { target, attributeName, oldValue } of records) {
      if (attributeName !== "hidden") {
        if (oldValue === null) {
          recorder[attributeName].push(target.id);
        }
      } else if (target.matches(panels) && !target.hasAttribute("hidden")) {
        recorder.unhidden.push({
          id: target.id,
          ...recorder.layout(target.id),
          clip: clip(target),
        });
      }
    }
  }).observe(document, {
    subtree: true,
    attributeFilter: ["hidden", ...markers],
    attributeOldValue: true,
  });

  const clip = (panel) => getComputedStyle(panel.firstElementChild).overflowY;

  recorder.layout = (id) => {
    const panel = document.getElementById(id);

    return {
      height: panel.getBoundingClientRect().height,
      opacity: parseFloat(getComputedStyle(panel).opacity),
    };
  };

  recorder.pose = (id) => {
    const panel = document.getElementById(id);
    const phases = ["entering", "leaving", "present"].filter((phase) =>
      panel.hasAttribute(`data-${phase}`),
    );

    return { ...recorder.layout(id), phases: phases.join(), clip: clip(panel) };
  };

  let holding = null;

  // `data-expanded` flips in the render that starts the motion, so asking for the panel's
  // animations there starts its transitions and stops them before any frame is drawn. They are
  // slowed to a standstill rather than paused: when a click turns a paused transition, Firefox
  // doesn't always start the new one from where the panel stood.
  recorder.holdMotion = (ids) => {
    const expanded = new Map();
    const read = (id) => document.getElementById(id)?.hasAttribute("data-expanded");

    for (const id of ids) {
      expanded.set(id, read(id));
    }

    holding?.disconnect();
    recorder.moves = {};
    holding = new MutationObserver(() => {
      for (const id of ids) {
        const now = read(id);

        if (now === undefined || now === expanded.get(id)) {
          continue;
        }

        expanded.set(id, now);

        const animations = document.getElementById(id).getAnimations();
        const motion = animations.map((animation) => {
          const { duration, delay } = animation.effect.getComputedTiming();

          return [animation.transitionProperty, duration, delay].join(" ");
        });

        for (const animation of animations) {
          animation.playbackRate = 1e-6;
          animation.currentTime = 0;
        }

        recorder.moves[id] = { motion: motion.sort(), start: recorder.layout(id) };

        for (const animation of animations) {
          animation.currentTime = animation.effect.getComputedTiming().endTime / 2;
        }
      }
    });
    holding.observe(document, {
      subtree: true,
      childList: true,
      attributeFilter: ["data-expanded"],
    });
  };
}

/** Whether `value` is strictly between two others, in either order. */
function between(value, one, other, margin) {
  return value > Math.min(one, other) + margin && value < Math.max(one, other) - margin;
}

/** A stopped motion started where the panel was, `from`, and is on its way to `to`. */
function assertMotion({ motion, start, middle }, from, to, label) {
  const evidence = `${label}: ${JSON.stringify({ motion, from, start, middle, to })}`;
  let phase = "leaving";

  if (to.height > from.height) {
    phase = "entering";
  }

  assert.equal(motion.length, 2, `${evidence} (not one track transition and one fade)`);
  assert.ok(Math.abs(start.height - from.height) < 1, `${evidence} (height jumped)`);
  assert.ok(Math.abs(start.opacity - from.opacity) < 0.01, `${evidence} (opacity jumped)`);
  assert.ok(between(middle.height, from.height, to.height, 0.5), `${evidence} (no height between)`);
  assert.ok(
    between(middle.opacity, from.opacity, to.opacity, 0.01),
    `${evidence} (no opacity between)`,
  );

  const grown = (middle.height - from.height) / (to.height - from.height);
  const faded = (middle.opacity - from.opacity) / (to.opacity - from.opacity);

  assert.ok(Math.abs(grown - faded) < 0.02, `${evidence} (height and opacity out of step)`);
  assert.deepEqual([middle.phases, middle.clip], [phase, "hidden"], `${evidence} (phase, clip)`);
}

const layout = (page, id) => page.evaluate((id) => window.__disclosures.layout(id), id);
const text = (page, id) =>
  page.evaluate((id) => document.getElementById(id).textContent.trim(), id);
const attribute = (page, id, name) =>
  page.evaluate(([id, name]) => document.getElementById(id).getAttribute(name), [id, name]);
const byId = (entries) => entries.toSorted((a, b) => a.id.localeCompare(b.id));
const recorded = (page) => page.evaluate(() => window.__disclosures);
const clearRecord = (page) => page.evaluate(() => window.__disclosures.clear());

/** Runs `action`, which opens or closes the panels, and returns each one's start and midpoint. */
async function stopHalfway(page, ids, action) {
  await page.evaluate((ids) => window.__disclosures.holdMotion(ids), ids);
  await action();
  await page.waitForFunction((ids) => ids.every((id) => window.__disclosures.moves[id]), ids);

  // Read together, after the render that started the motion.
  return page.evaluate((ids) => {
    const { moves, pose } = window.__disclosures;

    return Object.fromEntries(ids.map((id) => [id, { ...moves[id], middle: pose(id) }]));
  }, ids);
}

function resume(page, ids) {
  return page.evaluate((ids) => {
    for (const id of ids) {
      for (const animation of document.getElementById(id).getAnimations()) {
        animation.playbackRate = 1;
      }
    }
  }, ids);
}

/** Waits until the panel is open and still, and returns its layout. */
async function settledOpen(page, id) {
  await page.waitForFunction((id) => {
    const panel = document.getElementById(id);

    return panel?.hasAttribute("data-present") && panel.getAnimations().length === 0;
  }, id);

  const open = await layout(page, id);

  assert.equal(await attribute(page, id, "hidden"), null, `${id} open`);
  assert.equal(
    await page.evaluate((id) => window.__disclosures.pose(id).phases, id),
    "present",
    `${id} open`,
  );
  assert.ok(open.height > 1 && open.opacity === 1, `${id} open: ${JSON.stringify(open)}`);

  return open;
}

/** Waits until the panel is closed and still, with the `hidden` it should have. */
async function settledClosed(page, id) {
  await page.waitForFunction((id) => {
    const panel = document.getElementById(id);
    const phases = ["data-entering", "data-leaving", "data-present"];

    return panel.hasAttribute("hidden") && !phases.some((phase) => panel.hasAttribute(phase));
  }, id);

  const closed = await layout(page, id);

  assert.equal(
    await attribute(page, id, "hidden"),
    UNFINDABLE.has(id) ? "" : "until-found",
    `${id} closed`,
  );
  assert.equal(closed.height, 0, `${id} closed`);
}

/** One `action` opens and closes the panels, each through a point in between. */
async function moves(page, { opening = [], closing = [] }, action) {
  const ids = [...opening, ...closing];
  const before = new Map();

  for (const id of closing) {
    before.set(id, await layout(page, id));
  }

  const halfway = await stopHalfway(page, ids, action);

  await resume(page, ids);

  for (const id of ids) {
    assert.deepEqual(halfway[id].motion, MOTION, `${id} motion`);
  }

  for (const id of opening) {
    assertMotion(halfway[id], CLOSED, await settledOpen(page, id), `${id} opening`);
  }

  for (const id of closing) {
    await settledClosed(page, id);
    assert.deepEqual(await layout(page, id), CLOSED, `${id} closed`);
    assertMotion(halfway[id], before.get(id), CLOSED, `${id} closing`);
  }
}

/**
 * A click starts the panel toward `to` and a second one, halfway there, sends it back to `from`:
 * it turns where it is instead of jumping to either end first.
 */
async function turnsBack(page, { trigger, panel }, from, to) {
  const click = () => page.click(`#${trigger}`);
  const first = await stopHalfway(page, [panel], click);
  const second = await stopHalfway(page, [panel], click);

  assertMotion(first[panel], from, to, `${panel} before turning back`);
  assertMotion(second[panel], first[panel].middle, from, `${panel} turning back`);
  await resume(page, [panel]);
}

async function keyboardFocus(page, id) {
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  await page.keyboard.press("Shift");
  await page.focus(`#${id}`);
}

/** Waits for a few rendering opportunities, in which a transition already due would start. */
function framesDrawn(page) {
  return page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame++) {
      await new Promise((done) => requestAnimationFrame(done));
    }
  });
}

async function assertInViewport(page, target) {
  const place = await page.evaluate((target) => {
    const { top, bottom, height } = document.getElementById(target).getBoundingClientRect();

    return { top, bottom, height, viewport: innerHeight };
  }, target);

  assert.ok(
    place.height > 0 && place.top >= -1 && place.bottom <= place.viewport + 1,
    `${target} is outside the viewport: ${JSON.stringify(place)}`,
  );
}

/**
 * After a native reveal settles: the browser revealed exactly `revealed`, only `closing` closed
 * with it, no panel moved, and the match is on the screen.
 */
async function assertRevealed(page, { panel, revealed = [panel], closing = [], values, target }) {
  await page.waitForFunction(
    (count) => window.__disclosures.matches.length >= count,
    revealed.length,
  );

  for (const id of revealed) {
    await settledOpen(page, id);
  }

  for (const id of closing) {
    await settledClosed(page, id);
  }

  for (const value of values) {
    await page.waitForFunction(
      ([id, text]) => document.getElementById(id).textContent.trim() === text,
      value,
    );
  }

  // The markers hold the layouts for two frames; once they're gone the panels stand on their own.
  await page.waitForFunction(() => !document.querySelector("[data-revealing], [data-concealing]"));
  await framesDrawn(page);

  // Each panel was already as it ends up when it showed, which is what the browser scrolled to.
  const settled = await page.evaluate(
    (ids) =>
      ids.map((id) => {
        const { height, opacity, clip } = window.__disclosures.pose(id);

        return { id, height, opacity, clip };
      }),
    revealed,
  );
  const record = await recorded(page);

  assert.deepEqual(
    byId(record.matches),
    revealed.map((id) => ({ id, trusted: true, hydrated: true })),
    "beforematch",
  );
  assert.deepEqual(record["data-concealing"], closing, "panels closed by the reveal");
  assert.deepEqual(record.runs, [], "panels that moved during the reveal");
  assert.deepEqual(byId(record.unhidden), settled, "panels as the reveal showed them");

  for (const { id, clip } of settled) {
    assert.equal(clip, "visible", `${id} clip`);
  }

  await assertInViewport(page, target);
}

async function main() {
  const [app, engine] = process.argv.slice(2);

  assert.ok(app && engine, "Usage: node tests/consumer-disclosure.mjs <app directory> <engine>");

  const { base, server, ready } = await startServer(app);
  let browser;

  try {
    await ready;
    browser = await launch(engine);
    await run(browser, base, engine);
  } finally {
    await browser?.close();
    server.kill();
  }
}

async function run(browser, base, engine) {
  const errors = [];
  const scenario = async (name, setup, body) => {
    const page = await openPage(browser, base, errors, {
      ...VIEWPORT,
      reducedMotion: "no-preference",
      init: installRecorder,
      ...setup,
    });

    try {
      await body(page);
    } catch (error) {
      const record = await recorded(page).catch(String);

      error.message = `${engine} · ${name}: ${error.message}\nrecorded: ${JSON.stringify(record)}`;
      throw error;
    } finally {
      await page.close();
    }

    console.log(`${engine}: ${name}`);
  };

  // In the FAQ (Single), the sidebar Collapsible and "Show more", whose closed panels are
  // until-found, and in the opted-out Collapsible, whose closed panel is plainly hidden.
  for (const toggler of [
    { trigger: "cancel-trigger", panel: "cancel-panel" },
    { trigger: "reports-trigger", panel: "reports-panel" },
    { trigger: "show-more-trigger", panel: "show-more-panel" },
    { trigger: "invoice-filters-trigger", panel: "invoice-filters-panel" },
  ]) {
    const { trigger, panel } = toggler;

    await scenario(`${panel} opens, closes and turns back`, {}, async (page) => {
      const click = () => page.click(`#${trigger}`);

      await settledClosed(page, panel);
      await moves(page, { opening: [panel] }, click);

      const open = await layout(page, panel);

      await turnsBack(page, toggler, open, CLOSED);
      assert.deepEqual(await settledOpen(page, panel), open, `${panel} reopened`);
      await moves(page, { closing: [panel] }, click);
      await turnsBack(page, toggler, CLOSED, open);
      await settledClosed(page, panel);
    });
  }

  // Single: switching moves both panels at once, until-found and opted out.
  await scenario("Single switch", {}, async (page) => {
    await page.click("#cancel-trigger");
    await settledOpen(page, "cancel-panel");
    await moves(page, { opening: ["exports-panel"], closing: ["cancel-panel"] }, () =>
      page.click("#exports-trigger"),
    );
    assert.equal(await text(page, "faq-value"), "exports");
    await moves(page, { opening: ["notifications-panel"], closing: ["profile-panel"] }, () =>
      page.click("#notifications-trigger"),
    );
  });

  await scenario("model write on a disabled Collapsible", {}, async (page) => {
    const write = () => page.click("#locked-more-write");

    await moves(page, { opening: ["locked-more-panel"] }, write);
    await moves(page, { closing: ["locked-more-panel"] }, write);
  });

  // Panels open in the server HTML don't slide in, from first paint through hydration:
  // `@starting-style` applies to every element's first style, so only the entering gate keeps it
  // off them. Panels mounted open on the client do slide in, which also shows that the recorder
  // sees such an entrance.
  await scenario("panels open on load and inserted open", {}, async (page) => {
    await framesDrawn(page);

    const load = await recorded(page);

    for (const id of [
      "profile-panel",
      "applicant-panel",
      "receipts-panel",
      "light-first-panel",
      "invoice-notes-panel",
    ]) {
      assert.ok(load.serverOpen.includes(id), `${id} open in the server HTML: ${load.serverOpen}`);
    }

    assert.deepEqual(load.runs, [], "panels that moved on load");

    const inserted = ["late-findable-panel", "late-hidden-panel"];

    await moves(page, { opening: inserted }, () => page.click("#late-insert"));

    const { runs } = await recorded(page);

    assert.deepEqual(new Set(runs), new Set(inserted), "inserted panels that moved");
  });

  await scenario("nested open inside a closed outer panel", {}, async (page) => {
    await moves(page, { opening: ["preferences-panel"] }, () => page.click("#preferences-trigger"));
    await settledOpen(page, "receipts-panel");
  });

  await scenario("keys", {}, async (page) => {
    for (const [trigger, panel] of [
      ["cancel-trigger", "cancel-panel"],
      ["reports-trigger", "reports-panel"],
    ]) {
      await keyboardFocus(page, trigger);
      await page.keyboard.press("Enter");
      await settledOpen(page, panel);
      await page.keyboard.press("Space");
      await settledClosed(page, panel);
    }
  });

  // Reduced motion: the panel has its final layout in the render that opens or closes it.
  await scenario("reduced motion", { reducedMotion: "reduce" }, async (page) => {
    for (const [trigger, panel] of [
      ["cancel-trigger", "cancel-panel"],
      ["reports-trigger", "reports-panel"],
      ["invoice-filters-trigger", "invoice-filters-panel"],
    ]) {
      const click = () => page.click(`#${trigger}`);
      const opened = await stopHalfway(page, [panel], click);

      assert.equal(opened[panel].motion.length, 0, `${panel} opens without motion`);

      const open = await settledOpen(page, panel);

      assert.deepEqual(opened[panel].start, open, `${panel} opens at once`);

      const closed = await stopHalfway(page, [panel], click);

      assert.equal(closed[panel].motion.length, 0, `${panel} closes without motion`);
      await settledClosed(page, panel);
      assert.equal(closed[panel].start.height, 0, `${panel} closes at once`);
    }

    await framesDrawn(page);

    const { runs } = await recorded(page);

    assert.deepEqual(runs, [], "panels that moved");
  });

  // Native find-in-page reveals open the item at once, so the browser scrolls to where the match
  // ends up. Checked at 320 px, where a panel growing after the scroll leaves the match off the
  // screen, and at the usual height. Afterwards the panels animate again.
  const exportsReveal = {
    link: "faq-fragment-link",
    panel: "exports-panel",
    values: [["faq-value", "exports"]],
    target: "faq-export-format",
  };
  const domainReveal = {
    link: "domain-fragment-link",
    panel: "domain-panel",
    values: [
      ["guide-value", "setup"],
      ["setup-steps-value", "invite,domain"],
    ],
    target: "domain-records",
  };

  for (const height of [320, VIEWPORT.height]) {
    const reveal = async (page, options) => {
      await clearRecord(page);
      await page.click(`#${options.link}`);
      await assertRevealed(page, options);
    };

    for (const { trigger, write, ...options } of [
      { ...exportsReveal, trigger: "exports-trigger", write: "faq-exports-write" },
      {
        link: "tax-fragment-link",
        panel: "reports-panel",
        values: [["reports-value", "true"]],
        target: "tax-summaries",
        trigger: "reports-trigger",
        write: "reports-write",
      },
    ]) {
      await scenario(`reveal from ${options.link} at ${height} px`, { height }, async (page) => {
        const { panel } = options;

        await reveal(page, options);
        await moves(page, { closing: [panel] }, () => page.click(`#${trigger}`));
        await moves(page, { opening: [panel] }, () => page.click(`#${write}`));
      });
    }

    await scenario(`reveal from a text fragment at ${height} px`, { height }, async (page) => {
      await reveal(page, { ...exportsReveal, link: "faq-text-link", target: "faq-export-phrase" });
    });

    // The Single's open item above the match closes in the same reveal, at once, so it doesn't
    // move the match after the browser scrolled to it.
    await scenario(`reveal below an open Single item at ${height} px`, { height }, async (page) => {
      await page.click("#cancel-trigger");
      await settledOpen(page, "cancel-panel");
      await reveal(page, { ...exportsReveal, closing: ["cancel-panel"] });
      await moves(page, { opening: ["cancel-panel"], closing: ["exports-panel"] }, () =>
        page.click("#cancel-trigger"),
      );
    });

    // The Multiple keeps both items, and the Single's panel around it stays as it is.
    await scenario(
      `reveal into a Multiple in an open Single item at ${height} px`,
      { height },
      async (page) => {
        await reveal(page, domainReveal);
        await settledOpen(page, "setup-panel");
        await settledOpen(page, "invite-panel");
      },
    );

    // With the Single's item closed and another open, the browser reveals both panels, and only
    // the Single's other item closes.
    await scenario(
      `reveal into a Multiple in a closed Single item at ${height} px`,
      { height },
      async (page) => {
        await page.click("#seats-trigger");
        await settledOpen(page, "seats-panel");
        await settledClosed(page, "setup-panel");
        await reveal(page, {
          ...domainReveal,
          revealed: ["domain-panel", "setup-panel"],
          closing: ["seats-panel"],
        });
      },
    );

    // A Single whose selection refuses the revealed item keeps its open one. The browser still
    // removes the refused panel's `hidden` (beforematch can't be cancelled), but it never shows.
    await scenario(`reveal of a refused item at ${height} px`, { height }, async (page) => {
      const plan = await settledOpen(page, "plan-panel");

      await clearRecord(page);
      await page.click("#archived-fragment-link");
      await page.waitForFunction(() => window.__disclosures.unhidden.length > 0);
      await framesDrawn(page);

      const record = await recorded(page);

      assert.deepEqual(
        record.matches,
        [{ id: "archived-panel", trusted: true, hydrated: true }],
        "beforematch",
      );
      assert.deepEqual(
        [record.runs, record["data-revealing"], record["data-concealing"]],
        [[], [], []],
        "panels that moved, were revealed or were closed",
      );
      assert.deepEqual(
        record.unhidden,
        [{ id: "archived-panel", ...CLOSED, clip: "hidden" }],
        "archived-panel as the browser unhid it",
      );
      assert.equal(await text(page, "guarded-value"), "plan");
      assert.equal(await attribute(page, "plan-trigger", "aria-expanded"), "true");
      assert.equal(await attribute(page, "archived-trigger", "aria-expanded"), "false");
      assert.deepEqual(await settledOpen(page, "plan-panel"), plan, "plan-panel");
      assert.deepEqual(await layout(page, "archived-panel"), CLOSED, "archived-panel");
    });

    // A fresh document opened at a fragment. Chromium and WebKit reveal once the page has
    // hydrated. Firefox usually looks while the server HTML's plain `hidden` is still there and
    // misses the match, as the README documents.
    await scenario(`fresh page at a fragment at ${height} px`, { height }, async (page) => {
      await page.goto(`${base}?fresh#${exportsReveal.target}`, { waitUntil: "networkidle" });
      await page.waitForFunction(
        () => document.querySelector("app-root") && !document.querySelector("[ngh]"),
      );

      if (engine === "firefox") {
        // Read together, so a reveal that comes later can't be half seen.
        const { matches, value, hidden } = await page.evaluate(() => ({
          matches: window.__disclosures.matches.length,
          value: document.getElementById("faq-value").textContent.trim(),
          hidden: document.getElementById("exports-panel").getAttribute("hidden"),
        }));

        if (matches === 0) {
          assert.deepEqual([value, hidden], ["null", "until-found"], "the documented miss");
          console.log("firefox: no beforematch once hydrated and idle, the documented miss");

          return;
        }
      }

      await assertRevealed(page, exportsReveal);
    });
  }

  // The form recipe, mounted and deferred: Save opens Billing contact, which holds the first
  // error, and focuses its RadioGroup's tab stop after the opening render. The section's errors
  // show and name their controls.
  for (const variant of ["mounted", "deferred"]) {
    await scenario(`form errors, ${variant}, pointer`, {}, async (page) => {
      if (variant === "deferred") {
        await page.click("#billing-defer");
        // Unmounted once Angular renders the switch.
        await page.waitForSelector("#billing-fields", { state: "detached" });
      }

      await settledClosed(page, "billing-panel");
      await page.click("#payment-save");
      await settledOpen(page, "billing-panel");
      await page.waitForFunction(() => document.activeElement.id === "delivery-email");

      const focused = await page.evaluate(() => {
        const active = document.activeElement;
        const rect = active.getBoundingClientRect();
        const clip = document.querySelector("#billing-panel > [data-slot=accordion-panel-clip]");

        return {
          id: active.id,
          role: active.getAttribute("role"),
          tabIndex: active.tabIndex,
          inPanel: document.getElementById("billing-panel").contains(active),
          inView:
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= innerHeight &&
            rect.right <= innerWidth,
          clip: getComputedStyle(clip).overflow,
        };
      });

      assert.equal(await text(page, "sections-value"), "applicant,billing");
      assert.equal(await text(page, "payment-saves"), "0");
      assert.deepEqual(focused, {
        id: "delivery-email",
        role: "radio",
        tabIndex: 0,
        inPanel: true,
        inView: true,
        clip: "visible",
      });
      assert.equal(await text(page, "delivery-error"), "Choose how we send invoices");
      assert.equal(await text(page, "billing-email-error"), "Enter a billing email");

      for (const [control, label, error] of [
        ["delivery", "delivery-label", "delivery-error"],
        ["billing-email", null, "billing-email-error"],
      ]) {
        assert.equal(await attribute(page, control, "aria-invalid"), "true", control);
        assert.ok((await attribute(page, control, "aria-describedby")).split(" ").includes(error));

        if (label) {
          assert.ok((await attribute(page, control, "aria-labelledby")).split(" ").includes(label));
        }
      }
    });
  }

  // A keyboard Save: the focused radio shows its ring on the indicator.
  await scenario("form errors, keyboard", {}, async (page) => {
    await keyboardFocus(page, "payment-save");
    await page.keyboard.press("Enter");
    await settledOpen(page, "billing-panel");
    await page.waitForFunction(() => document.activeElement.id === "delivery-email");

    const ring = await page.evaluate(() => {
      const style = getComputedStyle(
        document.querySelector("#delivery-email > [data-slot=radio-group-indicator]"),
      );

      return `${style.outlineStyle} ${style.outlineWidth}`;
    });

    assert.equal(ring, "solid 2px", "the indicator's ring");
  });

  assert.deepEqual(errors, [], "page or hydration errors");
  console.log(`${engine} disclosure check passed.`);
}

if (import.meta.main) {
  await main();
}
