// Scrolling in one engine, against the consumer check's production build (consumer.mjs): Select's,
// Combobox's, Menu's and Popover's Content and Dialog's and Sheet's bodies scroll in fold's
// ScrollArea. Their drawn thumbs, Tab out of an open list, menu or Popover, initial focus, the
// active option and the focused control scrolled into view, no scroll-behavior: smooth, height caps
// and the list scroller's box, the modal page lock and the closed surfaces' display; the tables'
// scrollers, and SearchBar's text drawn over its input. Each scenario starts from a fresh hydrated
// page with its own viewport and motion, and any page or hydration error fails the run.
//
// Usage: node tests/consumer-scrolling.mjs <app directory> <chromium|firefox|webkit>
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import { webkitLaunchOptions } from "../../origami-ui/tests/acceptance/webkit-launch.ts";
import { startServer } from "./consumer-server.mjs";

const VIEWPORT = "[data-slot=scroll-area] > [data-slot=scroll-area-viewport]";

/** A Content's scroller: the viewport of the ScrollArea fold renders inside it. */
export const contentViewport = (id) => `#${id} > ${VIEWPORT}`;
/** A Dialog's or Sheet's Body scroller. */
export const bodyViewport = (id) =>
  `#${id} :is([data-slot=dialog-body], [data-slot=sheet-body]) > ${VIEWPORT}`;

/**
 * Runs in the page: whether the key's target has been reached, as the open surface's only active
 * option or as the focused control, and whether it's inside the viewport's client box within 1px,
 * a focused control with its focus ring.
 */
function targetState({ active, focus, surface, viewport }) {
  const root = document.querySelector(surface);
  const target = document.querySelector(active ?? focus);
  const scroller = document.querySelector(viewport);
  const open =
    (root.matches(":popover-open") || root.open === true) && getComputedStyle(root).opacity === "1";

  if (
    !open ||
    !scroller.contains(target) ||
    !target.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  ) {
    return { reached: false, inside: false, past: null };
  }

  let reached = document.activeElement === target;
  let ring = 0;

  if (active) {
    const options = [...root.querySelectorAll("[data-active]")];

    reached = options.length === 1 && options[0] === target;
  } else {
    const style = getComputedStyle(target);

    if (style.outlineStyle !== "none") {
      ring = Math.max(0, parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth));
    }
  }

  const outer = scroller.getBoundingClientRect();
  const top = outer.top + scroller.clientTop;
  const left = outer.left + scroller.clientLeft;
  const rect = target.getBoundingClientRect();
  // How far the target reaches past each edge.
  const past = {
    top: top - (rect.top - ring),
    left: left - (rect.left - ring),
    bottom: rect.bottom + ring - (top + scroller.clientHeight),
    right: rect.right + ring - (left + scroller.clientWidth),
  };

  return { reached, inside: Object.values(past).every((distance) => distance <= 1), past };
}

/** Two animation frames: Angular renders by the next one after a change. */
function rendered(page) {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

/**
 * Presses `key` and waits until its target, `active` (an option) or `focus` (a control), is reached
 * and inside `viewport`, and still is once the page has rendered. Returns the target's state before
 * the key.
 */
async function reveals(page, { key, ...target }) {
  const before = await page.evaluate(targetState, target);

  assert.equal(before.reached, false, `${JSON.stringify(target)} before ${key}`);
  await page.keyboard.press(key);

  const deadline = Date.now() + 30_000;
  let shown = 0;

  while (shown < 2) {
    await rendered(page);

    const state = await page.evaluate(targetState, target);

    shown = state.reached && state.inside ? shown + 1 : 0;
    assert.ok(
      Date.now() < deadline,
      `${key} to ${JSON.stringify(target)}: ${JSON.stringify(state)}`,
    );
  }

  return before;
}

export async function launch(engine) {
  if (engine === "chromium") {
    return chromium.launch();
  }

  if (engine === "firefox") {
    return firefox.launch();
  }

  assert.equal(engine, "webkit", `unknown engine ${engine}`);

  return webkit.launch(webkitLaunchOptions());
}

/**
 * A page of its own for one scenario: the viewport and motion it names, hydrated and idle. `init`,
 * when given, runs in the page before any of its own scripts.
 */
export async function openPage(
  browser,
  base,
  errors,
  { width, height, deviceScaleFactor = 1, reducedMotion = "reduce", init = null },
) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor,
    reducedMotion,
  });

  if (init) {
    await page.addInitScript(init);
  }

  page.on("console", (message) => {
    const text = message.text();

    if (message.type() === "error" || /\bNG0\d+/.test(text)) {
      errors.push(text);
    }
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(base, { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => document.querySelector("app-root") && !document.querySelector("[ngh]"),
  );

  return page;
}

async function main() {
  const [app, engine] = process.argv.slice(2);

  assert.ok(app && engine, "Usage: node tests/consumer-scrolling.mjs <app directory> <engine>");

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
    const page = await openPage(browser, base, errors, setup);
    try {
      await body(page);
    } catch (error) {
      error.message = `${engine} · ${name}: ${error.message}`;
      throw error;
    } finally {
      await page.close();
    }
  };

  const activeId = (page) => page.evaluate(() => document.activeElement?.id);
  const isActive = (page, selector) =>
    page.evaluate((selector) => document.activeElement.matches(selector), selector);
  // Open: in the top layer and placed, fully opaque, or a shown <dialog> that's done animating.
  const shown = (page, id) =>
    page.waitForFunction((id) => {
      const surface = document.getElementById(id);

      if (surface instanceof HTMLDialogElement) {
        return surface.open && surface.getAnimations().length === 0;
      }

      return (
        surface.matches(":popover-open") &&
        surface.hasAttribute("data-present") &&
        getComputedStyle(surface).opacity === "1"
      );
    }, id);
  const hidden = (page, id) =>
    page.waitForFunction((id) => {
      const surface = document.getElementById(id);

      if (surface instanceof HTMLDialogElement) {
        return !surface.open;
      }

      return !surface.matches(":popover-open");
    }, id);
  const scrolls = (page, selector) =>
    page.evaluate((selector) => {
      const viewport = document.querySelector(selector);

      return viewport.scrollHeight > viewport.clientHeight;
    }, selector);
  const intoView = (page, id, block) =>
    page.evaluate(
      ([id, block]) => document.getElementById(id).scrollIntoView({ block }),
      [id, block],
    );
  // The Popovers sit near the page's middle, so the page gets room to scroll one to the top.
  const scrollToTop = (page, id) =>
    page.evaluate((id) => {
      document.body.style.paddingBottom = "100vh";
      document.getElementById(id).scrollIntoView({ block: "start" });
    }, id);
  const close = async (page, id) => {
    await page.keyboard.press("Escape");
    await hidden(page, id);
  };
  const countryIds = await (async () => {
    const page = await openPage(browser, base, errors, { width: 1280, height: 720 });
    const ids = await page.evaluate(() => {
      const ids = [];

      for (const option of document.querySelectorAll("#country-content [role=option]")) {
        ids.push(option.id.slice("country-".length));
      }

      return ids;
    });

    await page.close();

    return ids;
  })();

  assert.equal(countryIds.length, 40);
  assert.equal(countryIds[14], "gr");
  assert.equal(countryIds[38], "se");

  // Thumbs: a long surface's ScrollArea overflows and its scrollbar shows while the viewport is
  // hovered; a short one doesn't, and its scrollbar stays hidden.
  const overflowLook = (page, root) =>
    page.evaluate((root) => {
      const area = document.querySelector(root);
      const scrollbar = area.querySelector(":scope > [data-slot=scroll-area-scrollbar]");

      return {
        overflowY: area.hasAttribute("data-overflow-y"),
        visible: scrollbar.hasAttribute("data-visible"),
        visibility: getComputedStyle(scrollbar).visibility,
      };
    }, root);
  const thumbShows = async (page, viewport, label) => {
    const root = viewport.replace(/ > \[data-slot=scroll-area-viewport\]$/, "");

    // Origami marks the overflow once it has measured the opened surface.
    await page.waitForSelector(`${root}[data-overflow-y]`).catch(async () => {
      const look = (root) => {
        const area = document.querySelector(root);
        const viewport = area?.querySelector(":scope > [data-slot=scroll-area-viewport]");
        const scrollbar = area?.querySelector(":scope > [data-slot=scroll-area-scrollbar]");
        const thumb = scrollbar?.querySelector("[data-slot=scroll-area-thumb]");

        return {
          attributes: area && [...area.attributes].map((a) => a.name),
          scrollbar: scrollbar && [...scrollbar.attributes].map((a) => `${a.name}=${a.value}`),
          thumbStyle: thumb?.getAttribute("style"),
          scrollHeight: viewport?.scrollHeight,
          clientHeight: viewport?.clientHeight,
          display: viewport && getComputedStyle(viewport).display,
          overflowY: viewport && getComputedStyle(viewport).overflowY,
        };
      };
      const seen = await page.evaluate(look, root);

      // Origami also measures on pointer entry: tell a missing resize measurement from none at all.
      let hovered;

      try {
        await page.hover(viewport, { position: { x: 20, y: 20 }, timeout: 1000 });
        await page.waitForTimeout(300);
        hovered = await page.evaluate(look, root);
      } catch (error) {
        hovered = { hoverFailed: String(error).split("\n")[0] };
      }

      assert.fail(`${label} overflows: ${JSON.stringify({ seen, hovered })}`);
    });
    await page.hover(viewport, { position: { x: 20, y: 20 } });
    await page.waitForFunction(
      (root) =>
        document
          .querySelector(root)
          .querySelector(":scope > [data-slot=scroll-area-scrollbar]")
          .hasAttribute("data-visible"),
      root,
    );
  };
  const thumbHidden = async (page, viewport, label) => {
    const root = viewport.replace(/ > \[data-slot=scroll-area-viewport\]$/, "");

    await page.hover(viewport, { position: { x: 20, y: 10 } });
    await rendered(page);
    await page.waitForTimeout(150);

    const look = await overflowLook(page, root);

    assert.equal(look.overflowY, false, `${label} doesn't overflow`);
    assert.equal(look.visible, false, `${label}'s scrollbar isn't shown`);
    assert.equal(look.visibility, "hidden", `${label}'s scrollbar is hidden`);
  };

  await scenario("thumbs, lists and menus", { width: 1280, height: 720 }, async (page) => {
    await page.click("#country-trigger");
    await shown(page, "country-content");
    await thumbShows(page, contentViewport("country-content"), "Country");
    await close(page, "country-content");

    await page.focus("#country-search-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "country-search-content");
    await thumbShows(page, contentViewport("country-search-content"), "country search");
    await close(page, "country-search-content");

    await intoView(page, "scrolling-planet-input", "center");
    await page.focus("#scrolling-planet-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "scrolling-planet-content");
    await thumbShows(page, contentViewport("scrolling-planet-content"), "scrolling planet");
    await close(page, "scrolling-planet-content");

    await page.click("#menu-long-trigger");
    await shown(page, "menu-long-content");
    await thumbShows(page, contentViewport("menu-long-content"), "long menu");
    await close(page, "menu-long-content");

    await intoView(page, "status-trigger", "start");
    await page.click("#status-trigger");
    await shown(page, "status-content");
    await thumbHidden(page, contentViewport("status-content"), "Status");
    await close(page, "status-content");

    await intoView(page, "planet-input", "start");
    await page.focus("#planet-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "planet-content");
    await thumbHidden(page, contentViewport("planet-content"), "planet");
    await close(page, "planet-content");

    await page.click("#menu-row-trigger");
    await shown(page, "menu-row-content");
    await thumbHidden(page, contentViewport("menu-row-content"), "row menu");
    await close(page, "menu-row-content");

    await scrollToTop(page, "filters-trigger");
    await page.click("#filters-trigger");
    await shown(page, "filters-content");
    await thumbHidden(page, contentViewport("filters-content"), "filters Popover");
    await close(page, "filters-content");
  });

  await scenario("thumbs, short modals", { width: 1280, height: 720 }, async (page) => {
    await page.click("#dialog-trigger");
    await shown(page, "dialog-content");
    await thumbHidden(page, bodyViewport("dialog-content"), "edit Dialog");
    await close(page, "dialog-content");

    await page.click("#sheet-trigger");
    await shown(page, "sheet-content");
    await thumbHidden(page, bodyViewport("sheet-content"), "filters Sheet");
    await close(page, "sheet-content");
  });

  await scenario("thumbs, long panels", { width: 1280, height: 400 }, async (page) => {
    await scrollToTop(page, "notes-trigger");
    await page.click("#notes-trigger");
    await shown(page, "notes-content");
    await thumbShows(page, contentViewport("notes-content"), "notes Popover");
    await close(page, "notes-content");

    await scrollToTop(page, "scrollform-trigger");
    await page.click("#scrollform-trigger");
    await shown(page, "scrollform-content");
    await thumbShows(page, contentViewport("scrollform-content"), "scrollform Popover");
    await close(page, "scrollform-content");

    await page.click("#long-dialog-trigger");
    await shown(page, "long-dialog");
    await thumbShows(page, bodyViewport("long-dialog"), "long Dialog");
    await close(page, "long-dialog");

    await page.click("#long-sheet-trigger");
    await shown(page, "long-sheet");
    await thumbShows(page, bodyViewport("long-sheet"), "long Sheet");
    await close(page, "long-sheet");
  });

  // Tab out of an open list or menu reaches the next control and closes it: a scrolling
  // list isn't a Tab stop.
  await scenario("Tab out of lists and menus", { width: 1280, height: 600 }, async (page) => {
    await intoView(page, "country-trigger", "center");
    await page.focus("#country-trigger");
    await page.keyboard.press("ArrowDown");
    await shown(page, "country-content");
    assert.equal(await scrolls(page, contentViewport("country-content")), true);
    await page.keyboard.press("Tab");
    await rendered(page);
    assert.equal(await activeId(page), "picks-save");
    assert.equal(await page.getAttribute("#country-trigger", "aria-expanded"), "false");

    await intoView(page, "scrolling-planet-input", "center");
    await page.focus("#scrolling-planet-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "scrolling-planet-content");
    assert.equal(await scrolls(page, contentViewport("scrolling-planet-content")), true);
    await page.keyboard.press("Tab");
    await rendered(page);
    assert.equal(await activeId(page), "after-scrolling-planet");

    await intoView(page, "planet-input", "start");
    await page.focus("#planet-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "planet-content");
    assert.equal(await scrolls(page, contentViewport("planet-content")), false);
    await page.keyboard.press("Tab");
    await rendered(page);
    assert.equal(await activeId(page), "country-trigger");

    await intoView(page, "country-search-input", "center");
    await page.focus("#country-search-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "country-search-content");
    assert.equal(await scrolls(page, contentViewport("country-search-content")), true);
    await page.keyboard.press("Tab");
    await rendered(page);
    assert.equal(await activeId(page), "after-country-search");

    await intoView(page, "menu-long-trigger", "center");
    await page.focus("#menu-long-trigger");
    await page.keyboard.press("ArrowDown");
    await shown(page, "menu-long-content");
    assert.equal(await scrolls(page, contentViewport("menu-long-content")), true);
    await page.keyboard.press("Tab");
    await rendered(page);
    await hidden(page, "menu-long-content");
    assert.equal(await activeId(page), "after-menu-long");

    await page.focus("#menu-long-trigger");
    await page.keyboard.press("ArrowDown");
    await shown(page, "menu-long-content");
    await page.keyboard.press("Shift+Tab");
    await rendered(page);
    await hidden(page, "menu-long-content");
    assert.equal(await activeId(page), "before-menu-long");
  });

  // Popover Tab: an authored tabindex="0" lands on the text panel's scroller, which shows its
  // inset ring and scrolls from the keyboard; an interactive panel's first field is next after
  // the Trigger, except in Firefox, which stops on its scroller first, as it did on the panel.
  await scenario("Popover Tab, text", { width: 1280, height: 600 }, async (page) => {
    await scrollToTop(page, "notes-trigger");
    await page.click("#notes-trigger");
    await shown(page, "notes-content");

    const notes = await page.evaluate((selector) => {
      const content = document.getElementById("notes-content");
      const viewport = document.querySelector(selector);

      return {
        height: content.getBoundingClientRect().height,
        available: parseFloat(getComputedStyle(content).getPropertyValue("--og-available-height")),
        scrolls: viewport.scrollHeight > viewport.clientHeight,
      };
    }, contentViewport("notes-content"));

    assert.ok(notes.scrolls, "the notes scroll");
    assert.ok(
      notes.height <= notes.available - 8 + 0.5,
      `notes ${notes.height} of ${notes.available}`,
    );
    await page.keyboard.press("Tab");
    assert.ok(await isActive(page, contentViewport("notes-content")), "the notes scroller");
    assert.deepEqual(
      await page.evaluate((selector) => {
        const style = getComputedStyle(document.querySelector(selector));

        return {
          style: style.outlineStyle,
          width: style.outlineWidth,
          offset: style.outlineOffset,
          color: style.outlineColor,
        };
      }, contentViewport("notes-content")),
      { style: "solid", width: "2px", offset: "-2px", color: "rgb(76, 196, 111)" },
    );
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(
      (selector) => document.querySelector(selector).scrollTop > 0,
      contentViewport("notes-content"),
    );
    await close(page, "notes-content");
  });

  await scenario("Popover Tab, controls", { width: 1280, height: 400 }, async (page) => {
    await scrollToTop(page, "scrollform-trigger");
    await page.click("#scrollform-trigger");
    await shown(page, "scrollform-content");
    assert.equal(await scrolls(page, contentViewport("scrollform-content")), true);
    await page.keyboard.press("Tab");

    if (engine === "firefox") {
      assert.ok(
        await isActive(page, contentViewport("scrollform-content")),
        "Firefox stops on the scroller",
      );
      await page.keyboard.press("Tab");
    }

    assert.equal(await activeId(page), "scrollform-0");
    await close(page, "scrollform-content");
  });

  // Initial focus: a long Body's scroller doesn't take a dialog's initial focus.
  await scenario("initial focus, long", { width: 1280, height: 400 }, async (page) => {
    await page.click("#long-dialog-trigger");
    await shown(page, "long-dialog");
    assert.equal(await activeId(page), "long-dialog-0");
    await close(page, "long-dialog");

    await page.click("#long-sheet-trigger");
    await shown(page, "long-sheet");
    assert.equal(await activeId(page), "long-sheet-0");
    await close(page, "long-sheet");

    await page.click("#steps-trigger");
    await shown(page, "steps-dialog");
    assert.ok(
      await page.evaluate(
        () => document.activeElement === document.querySelector("#steps-body input"),
      ),
      "the steps dialog opens on its first input",
    );
    await close(page, "steps-dialog");
  });

  await scenario("initial focus, autofocus", { width: 1280, height: 720 }, async (page) => {
    await page.click("#dialog-trigger");
    await shown(page, "dialog-content");
    assert.equal(await activeId(page), "dialog-reference");
    await close(page, "dialog-content");
  });

  // List reveal: from the open list, each key's option starts past `edge` of the viewport and ends as
  // the only active option inside it.
  const scrollsTo = async (page, edge, options) => {
    const before = await reveals(page, options);

    assert.ok(
      before.past?.[edge] > 1,
      `${options.active} is past the ${edge} before ${options.key}`,
    );
  };

  await scenario("list reveal", { width: 1280, height: 720 }, async (page) => {
    const country = (index) => ({
      active: `#country-${countryIds[index]}`,
      surface: "#country-content",
      viewport: contentViewport("country-content"),
    });

    await intoView(page, "country-trigger", "center");
    await page.focus("#country-trigger");
    await reveals(page, { key: "ArrowDown", ...country(14) });
    await scrollsTo(page, "bottom", { key: "End", ...country(39) });
    await scrollsTo(page, "top", { key: "PageUp", ...country(29) });
    await scrollsTo(page, "top", { key: "Home", ...country(0) });
    await scrollsTo(page, "bottom", { key: "PageDown", ...country(10) });
    await close(page, "country-content");

    const search = (index) => ({
      active: `#country-search-${countryIds[index]}`,
      surface: "#country-search-content",
      viewport: contentViewport("country-search-content"),
    });

    await intoView(page, "country-search-input", "center");
    await page.focus("#country-search-input");
    await reveals(page, { key: "ArrowDown", ...search(38) });
    await scrollsTo(page, "top", { key: "PageUp", ...search(28) });
    await scrollsTo(page, "top", { key: "PageUp", ...search(18) });
    await scrollsTo(page, "bottom", { key: "PageDown", ...search(28) });
    await close(page, "country-search-content");
  });

  // Edge focus reveal: each focused control and its ring end up inside the scroller.
  const walk = async (page, prefix, count, surface, viewport) => {
    for (let index = 1; index < count; index += 1) {
      await reveals(page, { key: "Tab", focus: `#${prefix}-${index}`, surface, viewport });
    }

    for (let index = count - 2; index >= 0; index -= 1) {
      await reveals(page, { key: "Shift+Tab", focus: `#${prefix}-${index}`, surface, viewport });
    }
  };

  await scenario("edge focus reveal, modals", { width: 1280, height: 400 }, async (page) => {
    await page.click("#long-dialog-trigger");
    await shown(page, "long-dialog");
    assert.equal(await activeId(page), "long-dialog-0");
    await walk(page, "long-dialog", 20, "#long-dialog", bodyViewport("long-dialog"));
    await close(page, "long-dialog");

    await page.click("#long-sheet-trigger");
    await shown(page, "long-sheet");
    assert.equal(await activeId(page), "long-sheet-0");
    await walk(page, "long-sheet", 20, "#long-sheet", bodyViewport("long-sheet"));
    await close(page, "long-sheet");
  });

  await scenario("edge focus reveal, Popover", { width: 1280, height: 400 }, async (page) => {
    const viewport = contentViewport("scrollform-content");

    await scrollToTop(page, "scrollform-trigger");
    await page.click("#scrollform-trigger");
    await shown(page, "scrollform-content");

    if (engine === "firefox") {
      await page.keyboard.press("Tab");
      assert.ok(await isActive(page, viewport), "Firefox stops on the scroller");
    }

    await reveals(page, {
      key: "Tab",
      focus: "#scrollform-0",
      surface: "#scrollform-content",
      viewport,
    });
    await walk(page, "scrollform", 8, "#scrollform-content", viewport);
    await close(page, "scrollform-content");
  });

  await scenario("edge focus reveal, Menu", { width: 1280, height: 400 }, async (page) => {
    const item = (index) => ({
      focus: `#menu-long-${index}`,
      surface: "#menu-long-content",
      viewport: contentViewport("menu-long-content"),
    });

    await intoView(page, "menu-long-trigger", "center");
    await page.focus("#menu-long-trigger");
    await reveals(page, { key: "ArrowDown", ...item(0) });
    await reveals(page, { key: "End", ...item(39) });
    await reveals(page, { key: "Home", ...item(0) });
    await close(page, "menu-long-content");
  });

  // The waits above would let a smooth scroll arrive late. Read with motion allowed, so a style
  // that only reduced motion turns off shows too.
  await scenario(
    "no smooth scrolling",
    { width: 1280, height: 720, reducedMotion: "no-preference" },
    async (page) => {
      const selectors = [
        ...[
          "country-content",
          "country-search-content",
          "menu-long-content",
          "notes-content",
          "scrollform-content",
        ].map(contentViewport),
        ...["long-dialog", "long-sheet"].map(bodyViewport),
        `#search-bar-overflow [data-slot=search-bar-content] > ${VIEWPORT}`,
      ];
      const behaviors = await page.evaluate(
        (selectors) =>
          selectors.map((selector) => [
            selector,
            getComputedStyle(document.querySelector(selector)).scrollBehavior,
          ]),
        selectors,
      );

      for (const [selector, behavior] of behaviors) {
        assert.equal(behavior, "auto", `scroll-behavior of ${selector}`);
      }
    },
  );

  // Caps at 844×390: a Popover, and a list up to 320px, fills its available height less 8px,
  // and the list's scroller is exactly its padding box.
  await scenario("caps", { width: 844, height: 390 }, async (page) => {
    const listLook = (id) =>
      page.evaluate(
        ([id, selector]) => {
          const content = document.getElementById(id);
          const viewport = document.querySelector(selector);
          const outer = content.getBoundingClientRect();
          const inner = viewport.getBoundingClientRect();
          const padding = {
            top: outer.top + content.clientTop,
            left: outer.left + content.clientLeft,
            width: content.clientWidth,
            height: content.clientHeight,
          };
          const client = {
            top: inner.top + viewport.clientTop,
            left: inner.left + viewport.clientLeft,
            width: viewport.clientWidth,
            height: viewport.clientHeight,
          };

          return {
            height: outer.height,
            available: parseFloat(
              getComputedStyle(content).getPropertyValue("--og-available-height"),
            ),
            scrolls: viewport.scrollHeight > viewport.clientHeight,
            padding,
            client,
            scrollY: window.scrollY,
          };
        },
        [id, contentViewport(id)],
      );
    const listCapped = async (id, label) => {
      const look = await listLook(id);

      assert.ok(look.scrolls, `${label} scrolls`);
      assert.ok(
        Math.abs(look.height - Math.min(320, look.available - 8)) <= 1,
        `${label} height ${look.height} of ${look.available}`,
      );

      for (const edge of ["top", "left", "width", "height"]) {
        assert.ok(
          Math.abs(look.client[edge] - look.padding[edge]) <= 0.5,
          `${label} viewport ${edge} ${look.client[edge]} vs padding box ${look.padding[edge]}`,
        );
      }

      return look;
    };

    await intoView(page, "country-trigger", "center");
    await page.focus("#country-trigger");

    const scrollBefore = await page.evaluate(() => window.scrollY);

    await page.keyboard.press("ArrowDown");
    await shown(page, "country-content");

    const country = await listCapped("country-content", "Country");

    assert.equal(country.scrollY, scrollBefore, "opening Country doesn't scroll the page");
    await close(page, "country-content");

    await intoView(page, "country-search-input", "center");
    await page.focus("#country-search-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "country-search-content");
    await listCapped("country-search-content", "country search");
    await close(page, "country-search-content");

    await intoView(page, "scrolling-planet-input", "center");
    await page.focus("#scrolling-planet-input");
    await page.keyboard.press("ArrowDown");
    await shown(page, "scrolling-planet-content");
    assert.ok(
      Math.abs((await listLook("scrolling-planet-content")).height - 120) <= 0.5,
      "the scrolling planet's authored 120px cap",
    );
    await close(page, "scrolling-planet-content");

    await scrollToTop(page, "notes-trigger");
    await page.click("#notes-trigger");
    await shown(page, "notes-content");

    const notes = await listLook("notes-content");

    assert.ok(notes.scrolls, "the notes scroll");
    assert.ok(
      Math.abs(notes.height - (notes.available - 8)) <= 1,
      `notes height ${notes.height} of ${notes.available}`,
    );
    await close(page, "notes-content");

    // The host's own class caps the panel, and the scroller fills it: no second cap inside.
    await scrollToTop(page, "capped-notes-trigger");
    await page.click("#capped-notes-trigger");
    await shown(page, "capped-notes-content");

    const capped = await listLook("capped-notes-content");

    assert.ok(capped.scrolls, "the capped notes scroll");
    assert.ok(Math.abs(capped.height - 192) <= 0.5, `capped notes height ${capped.height}`);
    assert.ok(
      Math.abs(capped.client.height - capped.padding.height) <= 0.5,
      `capped notes scroller ${capped.client.height} fills ${capped.padding.height}`,
    );
    await close(page, "capped-notes-content");

    // A host class above the default cap: the panel grows past the room left, and its scroller
    // with it, rather than stopping at a cap of its own.
    await scrollToTop(page, "uncapped-notes-trigger");
    await page.click("#uncapped-notes-trigger");
    await shown(page, "uncapped-notes-content");

    const uncapped = await listLook("uncapped-notes-content");

    assert.ok(
      uncapped.height > uncapped.available,
      `uncapped notes ${uncapped.height} grow past the room left, ${uncapped.available}`,
    );
    assert.ok(
      Math.abs(uncapped.client.height - uncapped.padding.height) <= 0.5,
      `uncapped notes scroller ${uncapped.client.height} fills ${uncapped.padding.height}`,
    );
    assert.equal(uncapped.scrolls, false, "the uncapped notes don't scroll");
    await close(page, "uncapped-notes-content");
  });

  // Modal page lock: wheels over a long Body's rail at its end leave the page where it was.
  await scenario("modal page lock", { width: 1280, height: 400 }, async (page) => {
    const wheelOverRail = async (trigger, id, end, deltaY) => {
      await page.evaluate(() => window.scrollTo(0, 400));
      assert.equal(await page.evaluate(() => window.scrollY), 400);
      // A script click: page.click() would scroll the trigger into view.
      await page.evaluate((trigger) => document.getElementById(trigger).click(), trigger);
      await shown(page, id);

      const viewport = bodyViewport(id);

      await page.evaluate(
        ([selector, end]) => {
          const element = document.querySelector(selector);

          element.scrollTop = end === "bottom" ? element.scrollHeight : 0;
        },
        [viewport, end],
      );
      await page.hover(viewport);

      const root = viewport.replace(/ > \[data-slot=scroll-area-viewport\]$/, "");
      const rail = `${root} > [data-slot=scroll-area-scrollbar]`;

      await page.waitForSelector(`${rail}[data-visible]`);

      const point = await page.evaluate((rail) => {
        const scrollbar = document.querySelector(rail);
        const rect = scrollbar.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;

        return { x, y, hit: document.elementFromPoint(x, y)?.closest(rail) === scrollbar };
      }, rail);

      assert.ok(point.hit, `${id}'s rail is under the pointer`);
      await page.mouse.move(point.x, point.y);

      for (let wheel = 0; wheel < 3; wheel += 1) {
        await page.mouse.wheel(0, deltaY);
      }

      await page.waitForTimeout(160);
      assert.equal(await page.evaluate(() => window.scrollY), 400, `${id} keeps the page`);
      await close(page, id);
    };

    await wheelOverRail("long-dialog-trigger", "long-dialog", "bottom", 650);
    await wheelOverRail("long-sheet-trigger", "long-sheet", "top", -650);
  });

  // Closed surfaces keep the browser's display: none.
  await scenario("closed surfaces", { width: 1280, height: 720 }, async (page) => {
    const displays = await page.evaluate(() => {
      const result = {};

      for (const id of [
        "status-content",
        "country-content",
        "planet-content",
        "scrolling-planet-content",
        "country-search-content",
        "menu-row-content",
        "menu-long-content",
        "menu-long-sub-content",
        "notes-content",
        "scrollform-content",
        "capped-notes-content",
        "uncapped-notes-content",
        "filters-content",
        "long-dialog",
        "long-sheet",
      ]) {
        result[id] = getComputedStyle(document.getElementById(id)).display;
      }

      return result;
    });

    for (const [id, display] of Object.entries(displays)) {
      assert.equal(display, "none", `closed ${id}`);
    }
  });

  // List-view tables: a TableFrame's viewport is a Tab stop before and after hydration, so the
  // keyboard scrolls a wide table at phone width while its pager stays put, and still after a
  // resize to a width where the table fits. A wide empty table keeps its Empty's text in view at
  // either end. The page without scripts can't run in-page waits, so its reads poll from Node.
  {
    const frameViewport =
      "[data-slot=table-frame] > [data-slot=scroll-area] > [data-slot=scroll-area-viewport]";
    const phone = { width: 390, height: 800 };
    const near = (actual, expected, tolerance, label) =>
      assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `${label}: ${actual} isn't ${expected} ±${tolerance}`,
      );
    const until = async (read, holds, label) => {
      const deadline = Date.now() + 3000;
      let value = await read();

      while (!holds(value)) {
        assert.ok(Date.now() < deadline, `${label}: ${JSON.stringify(value)}`);
        await new Promise((done) => setTimeout(done, 25));
        value = await read();
      }

      return value;
    };
    // The server's HTML in a page without scripts, its fonts loaded.
    const openPrerendered = async (viewport) => {
      const page = await browser.newPage({
        viewport,
        deviceScaleFactor: 1,
        javaScriptEnabled: false,
      });

      page.on("pageerror", (error) => errors.push(String(error)));
      await page.goto(base);
      await until(
        () => page.evaluate(() => document.fonts.status),
        (status) => status === "loaded",
        "prerendered fonts",
      );

      return page;
    };
    const prerendered = async (name, viewport, body) => {
      const page = await openPrerendered(viewport);

      try {
        await body(page);
      } catch (error) {
        error.message = `${engine} · ${name}: ${error.message}`;
        throw error;
      } finally {
        await page.close();
      }
    };

    // Tab from the control before a list lands on its viewport, and ArrowRight scrolls it while
    // its pager's box stays put. Hydrated, the next Tab reaches the first sort button.
    const scrollsByKeyboard = async (page, root, before, hydrated) => {
      const scroller = page.locator(`${root} ${frameViewport}`);
      const pager = page.locator(`${root} nav[data-slot=table-pager]`);

      await before.focus();
      await page.keyboard.press("Tab");

      const start = await scroller.evaluate((node) => ({
        focused: document.activeElement === node,
        tabindex: node.getAttribute("tabindex"),
        scrollLeft: node.scrollLeft,
      }));

      assert.deepEqual(
        { focused: start.focused, tabindex: start.tabindex },
        { focused: true, tabindex: "0" },
        `${root}: Tab reaches the viewport`,
      );

      let pagerBefore = null;

      if ((await pager.count()) > 0) {
        pagerBefore = await pager.boundingBox();
      }

      for (let press = 0; press < 5; press++) {
        await page.keyboard.press("ArrowRight");
      }

      await until(
        () => scroller.evaluate((node) => node.scrollLeft),
        (scrollLeft) => scrollLeft > start.scrollLeft,
        `${root}: ArrowRight scrolls`,
      );

      if (pagerBefore) {
        const pagerAfter = await pager.boundingBox();

        for (const key of ["x", "y", "width", "height"]) {
          near(pagerAfter[key], pagerBefore[key], 0.5, `${root} pager ${key}`);
        }
      }

      if (hydrated && root === "#budget-list") {
        await page.keyboard.press("Tab");
        assert.deepEqual(
          await page.evaluate(() => ({
            slot: document.activeElement.getAttribute("data-slot"),
            text: document.activeElement.textContent.trim(),
          })),
          { slot: "table-sort-button", text: "Name" },
          "the next Tab reaches the first sort button",
        );
      }
    };
    const tableScrollers = async (page, hydrated) => {
      const newBudget = page
        .locator("#budget-list [data-slot=page-actions]")
        .getByRole("button", { name: "New budget", exact: true });

      await scrollsByKeyboard(page, "#budget-list", newBudget, hydrated);
      await scrollsByKeyboard(
        page,
        "#wide-report",
        page.locator("#wide-report-title-filter"),
        hydrated,
      );
    };

    await prerendered("table scroller, prerendered", phone, (page) => tableScrollers(page, false));
    await scenario("table scroller, hydrated", phone, (page) => tableScrollers(page, true));

    // The scroller stays a Tab stop once the table fits: a tradeoff the README documents.
    await scenario("table scroller, resize", phone, async (page) => {
      const scroller = page.locator(`#wide-report ${frameViewport}`);
      const widths = () =>
        scroller.evaluate((node) => ({
          clientWidth: node.clientWidth,
          scrollWidth: node.scrollWidth,
          tabindex: node.getAttribute("tabindex"),
        }));
      const narrow = await widths();

      assert.ok(
        narrow.scrollWidth > narrow.clientWidth,
        `overflows at 390px: ${JSON.stringify(narrow)}`,
      );
      await page.setViewportSize({ width: 1280, height: 800 });
      await rendered(page);

      const wide = await widths();

      assert.equal(wide.scrollWidth, wide.clientWidth, `fits at 1280px: ${JSON.stringify(wide)}`);
      assert.equal(wide.tabindex, "0");
      await page.locator("#wide-report-title-filter").focus();
      await page.keyboard.press("Tab");
      assert.equal(
        await scroller.evaluate((node) => document.activeElement === node),
        true,
        "Tab still reaches the fitting table's viewport",
      );
    });

    // The wide empty table's Empty: its text, with a long unbroken search term, inside the
    // viewport's client box at scroll start and end, as wide as the viewport less the cell's
    // padding; centered once the table fits. Each phase writes its offset once, then polls from
    // Node until the measured offset is the phase's target before using the bounds, so the page
    // without scripts settles too.
    const wideEmpty = async (page) => {
      const scroller = page.locator(`#wide-report-empty ${frameViewport}`);
      const at = async (end) => {
        const target = await scroller.evaluate((node, end) => {
          if (end) {
            node.scrollLeft = node.scrollWidth;

            return node.scrollWidth - node.clientWidth;
          }

          node.scrollLeft = 0;

          return 0;
        }, end);
        const measure = () =>
          scroller.evaluate((node) => {
            const empty = node.querySelector("[data-slot=empty]");
            const range = document.createRange();

            range.selectNodeContents(empty);

            const text = range.getBoundingClientRect();
            const box = node.getBoundingClientRect();
            const left = box.left + node.clientLeft;

            return {
              clientLeft: left,
              clientRight: left + node.clientWidth,
              clientWidth: node.clientWidth,
              scrollWidth: node.scrollWidth,
              scrollLeft: node.scrollLeft,
              textLeft: text.left,
              textRight: text.right,
              emptyWidth: empty.getBoundingClientRect().width,
            };
          });

        return until(
          measure,
          (value) => Math.abs(value.scrollLeft - target) <= 1,
          `scrolled to ${target}`,
        );
      };

      await scroller.scrollIntoViewIfNeeded();

      const start = await at(false);
      const end = await at(true);

      assert.ok(start.scrollWidth > start.clientWidth, `overflows: ${JSON.stringify(start)}`);
      near(end.scrollLeft, end.scrollWidth - end.clientWidth, 1, "scrolled to the end");

      for (const [label, value] of Object.entries({ start, end })) {
        assert.ok(value.textLeft >= value.clientLeft - 0.5, `${label}: ${JSON.stringify(value)}`);
        assert.ok(value.textRight <= value.clientRight + 0.5, `${label}: ${JSON.stringify(value)}`);
        near(value.emptyWidth, value.clientWidth - 24, 1, `${label} Empty width`);
      }

      await page.setViewportSize({ width: 1280, height: 800 });

      const wide = await until(
        () => at(false),
        (value) => value.scrollWidth === value.clientWidth,
        "the empty table fits at 1280px",
      );

      near(
        (wide.textLeft + wide.textRight) / 2,
        (wide.clientLeft + wide.clientRight) / 2,
        2,
        "centered at 1280px",
      );
    };

    await prerendered("wide empty table, prerendered", phone, wideEmpty);
    await scenario("wide empty table, hydrated", phone, wideEmpty);
  }

  // SearchBar, the narrow #search-bar-overflow over a long Greek query: the mark row's
  // translate is the input's -scrollLeft; a pick past the right edge and one past the left edge
  // each leave the caret inside the input's content box by both oracles (the mark row's caret
  // position, and typing a glyph scrolls by at most its advance), and undo restores the text and
  // the replaced selection; a range selection that scrolls the input keeps the translate; the mark
  // row's mirror text inks like the input's own glyphs at Home and End, at DPR 1 and 2, within a
  // whole-pixel shift of 1 CSS px per axis and a 3% interior residual after it; and the keyboard
  // reveals the highlighted row in the list.
  {
    const id = "search-bar-overflow";
    const input = `#${id}-input`;
    const surface = `#${id} [data-slot=search-bar-content]`;
    const listViewport = `${surface} > ${VIEWPORT}`;
    const rowAt = (index) =>
      `${surface} [data-slot=scroll-area-content] > div > [data-slot=search-bar-suggestion]:nth-child(${index + 1})`;
    const offsets = (page) =>
      page.evaluate((input) => {
        const node = document.querySelector(input);

        return [node.selectionStart, node.selectionEnd];
      }, input);
    const valueOf = (page) => page.locator(input).inputValue();
    // The row's translate follows the input's scroll offset after the next render.
    const translateFollows = (page, label) =>
      page
        .waitForFunction(
          ([input, id]) => {
            const node = document.querySelector(input);
            const row = document.querySelector(`#${id} [data-slot=search-bar-marks-row]`);
            const translate = parseFloat(getComputedStyle(row).translate) || 0;

            return Math.abs(translate + node.scrollLeft) <= 0.5;
          },
          [input, id],
          { timeout: 2000 },
        )
        .catch(async () => {
          const state = await page.evaluate(
            ([input, id]) => ({
              scrollLeft: document.querySelector(input).scrollLeft,
              translate: getComputedStyle(
                document.querySelector(`#${id} [data-slot=search-bar-marks-row]`),
              ).translate,
            }),
            [input, id],
          );

          throw new Error(`${label}: translate ${JSON.stringify(state)}`);
        });
    const listShown = (page, open) =>
      page.waitForFunction(
        ([surface, open]) => {
          const content = document.querySelector(surface);

          if (!open) {
            return !content.matches(":popover-open");
          }

          return content.matches(":popover-open") && getComputedStyle(content).opacity === "1";
        },
        [surface, open],
        { timeout: 2000 },
      );
    // The list shown for `token`, the invalid token now at the caret: its message names it and its
    // fixes have rendered. A list already open shows the previous token's rows until then, and an
    // ArrowDown on those would highlight a row the new rows replace, which lapses (Enter is then
    // consumed once, as designed).
    const fixesFor = (page, token) =>
      page.waitForFunction(
        ([surface, token]) => {
          const content = document.querySelector(surface);
          const message = content.querySelector("[data-slot=search-bar-message]");

          return (
            content.matches(":popover-open") &&
            !content.inert &&
            getComputedStyle(content).opacity === "1" &&
            message?.textContent.includes(`«${token}»`) === true &&
            content.querySelector("[data-slot=search-bar-suggestion]:not([hidden])") !== null
          );
        },
        [surface, token],
        { timeout: 2000 },
      );
    // Both oracles find the caret inside the input's content box: the mark row's position of the
    // caret's offset, and typing a glyph there scrolls by at most its advance (then undone).
    const caretVisible = async (page, label) => {
      const placed = await page.evaluate(
        ([input, id]) => {
          const node = document.querySelector(input);
          const style = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
          const right =
            box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
          let offset = node.selectionStart;
          let x = Number.NaN;

          for (const mark of document.querySelectorAll(`#${id} [data-slot=search-bar-mark]`)) {
            const text = mark.firstChild;

            if (offset <= text.length) {
              const range = document.createRange();

              range.setStart(text, offset);
              range.setEnd(text, offset);
              x = range.getBoundingClientRect().left;
              break;
            }

            offset -= text.length;
          }

          return { left, right, x };
        },
        [input, id],
      );

      assert.ok(
        placed.x >= placed.left - 2 && placed.x <= placed.right + 2,
        `${label}: the mark row's caret ${JSON.stringify(placed)}`,
      );

      const before = await page.evaluate(
        (input) => document.querySelector(input).scrollLeft,
        input,
      );

      await page.keyboard.type("·");

      const typed = await page.evaluate((input) => {
        const node = document.querySelector(input);
        const style = getComputedStyle(node);
        const context = document.createElement("canvas").getContext("2d");

        context.font = `${style.fontSize} ${style.fontFamily}`;

        return {
          scrollLeft: node.scrollLeft,
          advance: context.measureText("·").width + (parseFloat(style.letterSpacing) || 0),
        };
      }, input);

      assert.ok(
        Math.abs(typed.scrollLeft - before) <= typed.advance + 1,
        `${label}: typing scrolled ${typed.scrollLeft - before}px`,
      );
      await page.keyboard.press("ControlOrMeta+z");
    };

    await scenario("search bar scroll and picks", { width: 1280, height: 720 }, async (page) => {
      const query = await valueOf(page);

      await page.locator(input).scrollIntoViewIfNeeded();
      await page.focus(input);
      await page.keyboard.press("End");
      await page.waitForFunction((input) => document.querySelector(input).scrollLeft > 0, input);
      await translateFollows(page, "End");
      await page.keyboard.press("Home");
      await translateFollows(page, "Home");

      // Past the right edge: the caret in `staus`, placed by script so the view stays left.
      const right = query.indexOf("staus") + 3;

      await page.evaluate(
        ([input, at]) => {
          const node = document.querySelector(input);

          node.setSelectionRange(at, at);
          node.scrollLeft = 0;
        },
        [input, right],
      );
      await fixesFor(page, "staus");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(await valueOf(page), query.replace("staus", "status"));
      await translateFollows(page, "after the right pick");
      await caretVisible(page, "right pick");
      await page.keyboard.press("ControlOrMeta+z");
      assert.equal(await valueOf(page), query);
      assert.deepEqual(await offsets(page), [right - 3, right + 2]);
      await translateFollows(page, "after the right undo");

      // Past the left edge: the view at the end, the caret in `sta`.
      await page.keyboard.press("End");
      await page.waitForFunction((input) => document.querySelector(input).scrollLeft > 0, input);
      await page.evaluate((input) => {
        const node = document.querySelector(input);
        const end = node.scrollLeft;

        node.setSelectionRange(2, 2);
        node.scrollLeft = end;
      }, input);
      await fixesFor(page, "sta");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      assert.equal(await valueOf(page), query.replace("sta:", "status:"));
      await translateFollows(page, "after the left pick");
      await caretVisible(page, "left pick");
      await page.keyboard.press("ControlOrMeta+z");
      assert.equal(await valueOf(page), query);
      assert.deepEqual(await offsets(page), [0, 3]);
      await translateFollows(page, "after the left undo");
    });

    // A range selection scrolls the input as the caret does, and the row follows: selecting from
    // Home to the end, then from the end back to Home.
    await scenario("search bar range selection", { width: 1280, height: 720 }, async (page) => {
      const length = (await valueOf(page)).length;

      await page.locator(input).scrollIntoViewIfNeeded();
      await page.focus(input);
      await page.keyboard.press("Home");
      await page.keyboard.press("Shift+End");
      await page.waitForFunction((input) => document.querySelector(input).scrollLeft > 0, input);
      assert.deepEqual(await offsets(page), [0, length]);
      await translateFollows(page, "a selection to the end");
      await page.keyboard.press("End");
      await page.keyboard.press("Shift+Home");
      await page.waitForFunction((input) => document.querySelector(input).scrollLeft === 0, input);
      assert.deepEqual(await offsets(page), [0, length]);
      await translateFollows(page, "a selection back to Home");
    });

    // The interior ink difference between the input's own glyphs and the mark row's mirror text,
    // both painted white alone on the surface, at the best whole-pixel shift of the mirror within
    // 2 CSS px: the summed absolute difference over the summed ink of both, 0 for identical ink.
    // The interior leaves out 12 CSS px at each inline edge and the border.
    const inkAt = async (page, label) => {
      const clip = await page.evaluate((input) => {
        const node = document.querySelector(input);
        const style = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        const start = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        const end = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
        const border = parseFloat(style.borderTopWidth);

        return {
          x: Math.round(start + 12),
          y: Math.round(box.top + border),
          width: Math.round(end - start - 24),
          height: Math.round(box.height - 2 * border),
        };
      }, input);
      const paint = (mode) =>
        page.evaluate(
          ([input, id, mode]) => {
            const node = document.querySelector(input);
            const marks = document.querySelector(`#${id} [data-slot=search-bar-marks]`);
            let style = document.getElementById("search-bar-ink");

            if (style === null) {
              style = document.createElement("style");
              style.id = "search-bar-ink";
              document.head.append(style);
            }

            node.style.caretColor = "transparent";

            if (mode === "native") {
              node.style.color = "#ffffff";
              marks.style.visibility = "hidden";
              style.textContent = "";
            } else if (mode === "mirror") {
              node.style.color = "transparent";
              marks.style.visibility = "";
              style.textContent = `#${id} [data-slot=search-bar-marks-row] { color: #ffffff !important }
                #${id} [data-slot=search-bar-mark] { background: none !important; text-decoration: none !important }`;
            } else {
              node.style.color = "";
              node.style.caretColor = "";
              marks.style.visibility = "";
              style.textContent = "";
            }
          },
          [input, id, mode],
        );

      await paint("native");

      const native = await page.screenshot({ clip });

      await paint("mirror");

      const mirror = await page.screenshot({ clip });

      await paint("restore");

      const scale = await page.evaluate(() => window.devicePixelRatio);
      const result = await page.evaluate(
        async ({ native, mirror, reach }) => {
          async function pixels(data) {
            const image = new Image();

            image.src = `data:image/png;base64,${data}`;
            await image.decode();

            const canvas = document.createElement("canvas");

            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;

            const context = canvas.getContext("2d");

            context.drawImage(image, 0, 0);

            return context.getImageData(0, 0, canvas.width, canvas.height);
          }

          const [a, b] = await Promise.all([pixels(native), pixels(mirror)]);
          // The surface is uniform behind white glyphs, so the darkest red channel is its own.
          let background = 255;

          for (let index = 0; index < a.data.length; index += 4) {
            background = Math.min(background, a.data[index], b.data[index]);
          }

          const inkOf = (image, x, y) => image.data[(y * image.width + x) * 4] - background;
          let best = { dx: 0, dy: 0, residual: Number.POSITIVE_INFINITY };

          for (let dy = -reach; dy <= reach; dy += 1) {
            for (let dx = -reach; dx <= reach; dx += 1) {
              let difference = 0;
              let inkA = 0;
              let inkB = 0;

              for (let y = reach; y < a.height - reach; y += 1) {
                for (let x = reach; x < a.width - reach; x += 1) {
                  const first = inkOf(a, x, y);
                  const second = inkOf(b, x + dx, y + dy);

                  difference += Math.abs(first - second);
                  inkA += first;
                  inkB += second;
                }
              }

              if (inkA === 0 || inkB === 0) {
                throw new Error("The ink comparison needs two captures with ink");
              }

              const residual = difference / (inkA + inkB);

              if (residual < best.residual) {
                best = { dx, dy, residual };
              }
            }
          }

          return best;
        },
        { native: native.toString("base64"), mirror: mirror.toString("base64"), reach: 2 * scale },
      );

      assert.ok(
        Math.abs(result.dx) <= scale && Math.abs(result.dy) <= scale && result.residual <= 0.03,
        `${label}: ink ${JSON.stringify({ ...result, scale })}`,
      );

      return result;
    };
    const inkBothEnds = async (page, label) => {
      await page.locator(input).scrollIntoViewIfNeeded();
      await page.focus(input);
      await page.keyboard.press("Home");
      await translateFollows(page, `${label} Home`);

      const home = await inkAt(page, `${label} Home`);

      await page.keyboard.press("End");
      await page.waitForFunction((input) => document.querySelector(input).scrollLeft > 0, input);
      await translateFollows(page, `${label} End`);

      const end = await inkAt(page, `${label} End`);

      console.log(`${engine} · search bar ink ${label}: ${JSON.stringify({ home, end })}`);
    };

    await scenario("search bar ink at DPR 1", { width: 1280, height: 720 }, (page) =>
      inkBothEnds(page, "DPR 1"),
    );
    await scenario(
      "search bar ink at DPR 2",
      { width: 1280, height: 720, deviceScaleFactor: 2 },
      (page) => inkBothEnds(page, "DPR 2"),
    );

    // List reveal: after `city:`, 19 rows, more than fit.
    await scenario("search bar list reveal", { width: 1280, height: 720 }, async (page) => {
      const query = await valueOf(page);
      const row = (index) => ({ active: rowAt(index), surface, viewport: listViewport });

      await page.locator(input).scrollIntoViewIfNeeded();
      await page.focus(input);
      await page.evaluate(
        ([input, at]) => document.querySelector(input).setSelectionRange(at, at),
        [input, query.indexOf("city:") + 5],
      );
      // ArrowDown opens only on current rows: wait for the analysis at the new caret to render
      // them (inside the closed list) before pressing it.
      await page.waitForFunction(
        (surface) =>
          document.querySelectorAll(`${surface} [data-slot=search-bar-suggestion]:not([hidden])`)
            .length === 19,
        surface,
        { timeout: 2000 },
      );
      await reveals(page, { key: "ArrowDown", ...row(0) });
      assert.equal(await page.locator(`${surface} [data-slot=search-bar-suggestion]`).count(), 19);
      assert.equal(await scrolls(page, listViewport), true);

      await scrollsTo(page, "bottom", { key: "PageDown", ...row(10) });
      await scrollsTo(page, "top", { key: "PageUp", ...row(0) });
      await page.keyboard.press("Escape");
      await listShown(page, false);
    });
  }

  assert.deepEqual(errors, [], "page or hydration errors");
  console.log(`${engine} scrolling suite passed.`);
}

if (import.meta.main) {
  await main();
}
