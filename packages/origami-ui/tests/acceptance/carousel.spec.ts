import { test, expect } from "./contract-test.js";
import type { Page, TestInfo } from "playwright/test";
import { bootstrapHeld, fixture } from "./observation.js";

// Carousel (section 54, CR). Cases run against the `carousel` fixture: a six-slide carousel
// (a–f) in a 600 px viewport with a 12 px gap, smooth CSS scroll-behavior under
// `prefers-reduced-motion: no-preference`, Previous, Next, a grouped picker and a rotation
// control; query parameters set the initial value, loop, the interval, one slide, a hidden
// viewport, a shifted snap area on slide c, RTL, a bordered and padded viewport, output-listener
// reentry and a destination focus handler. A factory-composed carousel (x–z) sits below it.

type Hooks = NonNullable<Window["carouselFixture"]>;

declare global {
  interface Window {
    carouselFixture?: {
      readonly log: string[];
      value(value: string | null): void;
      slides(values: string[]): void;
      show(value: boolean): void;
      interval(value: number | null): void;
      hide(value: boolean): void;
      factory(value: string | null): void;
      arm(): void;
      lateRotation(): boolean;
    };
  }
}

interface Snapshot {
  /** The slides that aren't inert. */
  readonly interactive: string;
  /** The slide marked `data-current`. */
  readonly current: string;
  /** The slide whose box holds the viewport's centre. */
  readonly visible: string;
  /** The requested model, as the fixture renders it. */
  readonly requested: string;
  readonly moving: boolean;
  readonly rotating: boolean;
  readonly focus: string;
  /** The current slide's distance from its snap offset, in px. */
  readonly snapError: number;
}

async function snapshot(page: Page, root = "carousel"): Promise<Snapshot> {
  return page.evaluate((testId) => {
    const section = document.querySelector<HTMLElement>(`[data-testid=${testId}]`)!;
    const viewport = section.querySelector<HTMLElement>("[ogCarouselViewport]")!;
    const slides = [...viewport.querySelectorAll<HTMLElement>("[data-slide]")];
    const bounds = viewport.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2;
    const current = slides.find((slide) => slide.hasAttribute("data-current"));
    const style = getComputedStyle(viewport);
    const rtl = style.direction === "rtl";
    const offset = rtl ? -viewport.scrollLeft : viewport.scrollLeft;
    let snapError = 0;

    if (current !== undefined) {
      const rect = current.getBoundingClientRect();
      // An ancestor's scale, divided out: rects are rendered px, scroll offsets layout px.
      const used = (value: string) => parseFloat(value);
      const layout =
        style.boxSizing === "border-box"
          ? used(style.width)
          : used(style.width) +
            used(style.paddingLeft) +
            used(style.paddingRight) +
            used(style.borderLeftWidth) +
            used(style.borderRightWidth);
      const scale =
        bounds.width > 0 && layout > 0 && Math.abs(bounds.width - layout) > 0.05
          ? bounds.width / layout
          : 1;
      const delta = rtl
        ? (bounds.right - rect.right) / scale - parseFloat(style.borderRightWidth)
        : (rect.left - bounds.left) / scale - parseFloat(style.borderLeftWidth);
      const padding = parseFloat(style.scrollPaddingInlineStart) || 0;
      const expected = Math.max(
        0,
        Math.min(delta + offset - padding, viewport.scrollWidth - viewport.clientWidth),
      );

      snapError = Math.abs(expected - offset);
    }

    const active = document.activeElement as HTMLElement | null;

    return {
      interactive: slides
        .filter((slide) => !slide.inert)
        .map((slide) => slide.dataset["slide"])
        .join(""),
      current: current?.dataset["slide"] ?? "",
      visible:
        slides.find((slide) => {
          const rect = slide.getBoundingClientRect();

          return rect.left <= center && rect.right > center;
        })?.dataset["slide"] ?? "",
      requested: section.querySelector("#requested")?.textContent?.trim() ?? "",
      moving: section.hasAttribute("data-moving"),
      rotating: section.hasAttribute("data-rotating"),
      focus: active?.id || active?.dataset["slide"] || active?.getAttribute("data-testid") || "",
      snapError,
    };
  }, root);
}

/** Waits until the carousel rests on `slide`: marked, the one interactive slide, no move, on snap. */
async function rests(page: Page, slide: string, timeout = 4000): Promise<void> {
  await expect
    .poll(
      async () => {
        const state = await snapshot(page);

        return [state.current, state.interactive, state.moving, state.snapError <= 1];
      },
      { timeout, intervals: [20, 50, 100] },
    )
    .toEqual([slide, slide, false, true]);
}

async function open(page: Page, info: TestInfo, query = ""): Promise<void> {
  await fixture(page, `carousel${query === "" ? "" : `?${query}`}`, info);
  await expect(page.getByTestId("carousel")).toBeAttached();
}

async function log(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.carouselFixture!.log]);
}

async function hooks<T>(page: Page, run: (hooks: Hooks) => T): Promise<void> {
  await page.evaluate(`(${run.toString()})(window.carouselFixture)`);
}

async function wheel(page: Page, deltaX: number): Promise<void> {
  const box = (await page.getByTestId("viewport").boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(deltaX, 0);
}

/** The viewport's scroll offset from its start edge, in px. */
async function offset(page: Page): Promise<number> {
  return page.getByTestId("viewport").evaluate((viewport) => Math.abs(viewport.scrollLeft));
}

/**
 * Starts a move in the page (a button's click, or `value:<v>` as an application write), then acts
 * on the first animation frame where the viewport is strictly between `from` and `to`. WebKit runs
 * a smooth move in about 210 ms, too short for a round trip from the test, so the action runs in
 * the page. Resolves to what the action reports, or `never between` if the move didn't pass.
 */
async function duringMove(
  page: Page,
  start: string,
  from: number,
  to: number,
  action: "hide" | "resize" | "observe",
): Promise<string> {
  return page.evaluate(
    ([start, from, to, action]) =>
      new Promise<string>((resolve) => {
        const viewport = document.querySelector<HTMLElement>("[data-testid=viewport]")!;
        const low = Math.min(from, to) + 1;
        const high = Math.max(from, to) - 1;
        const began = performance.now();

        if (start.startsWith("wheel+")) {
          // A qualifying wheel in the command's own task, before the move's scroll can start.
          document.querySelector<HTMLElement>(start.slice("wheel+".length))!.click();
          viewport.dispatchEvent(new WheelEvent("wheel", { deltaX: -100 }));
        } else if (start.startsWith("value:")) {
          window.carouselFixture!.value(start.slice("value:".length));
        } else {
          document.querySelector<HTMLElement>(start)!.click();
        }

        const tick = () => {
          const at = Math.abs(viewport.scrollLeft);

          if (at > low && at < high) {
            if (action === "hide") {
              window.carouselFixture!.hide(true);
              resolve("hidden");
            } else if (action === "resize") {
              // Record the carousel's own scroll requests from the first change on.
              const root = viewport.closest<HTMLElement>("[data-testid=carousel]")!;
              const calls: { left: number; moving: boolean }[] = [];
              const scrollTo = viewport.scrollTo.bind(viewport);

              viewport.scrollTo = ((options: ScrollToOptions) => {
                calls.push({
                  left: Math.abs(options.left ?? 0),
                  moving: root.hasAttribute("data-moving"),
                });
                scrollTo(options);
              }) as typeof viewport.scrollTo;

              // Two frames apart, so each change gets its own read a frame after it.
              viewport.style.width = "460px";
              let frames = 0;
              const later = () => {
                frames += 1;

                if (frames < 2) {
                  requestAnimationFrame(later);

                  return;
                }

                const now = Math.abs(viewport.scrollLeft);

                if (!(now > low && now < high)) {
                  delete (viewport as { scrollTo?: unknown }).scrollTo;
                  resolve(`ended before the second change: ${now}`);

                  return;
                }

                viewport.style.width = "440px";

                // Where the move stops being in progress, and the scroll requests until then.
                const watch = () => {
                  if (!root.hasAttribute("data-moving")) {
                    delete (viewport as { scrollTo?: unknown }).scrollTo;
                    resolve(JSON.stringify({ cleared: Math.abs(viewport.scrollLeft), calls }));
                  } else if (performance.now() - began > 3000) {
                    delete (viewport as { scrollTo?: unknown }).scrollTo;
                    resolve(`still at ${Math.round(Math.abs(viewport.scrollLeft))}`);
                  } else {
                    requestAnimationFrame(watch);
                  }
                };
                requestAnimationFrame(watch);
              };
              requestAnimationFrame(later);
            } else {
              const slides = [...viewport.querySelectorAll<HTMLElement>("[data-slide]")];

              resolve(
                `${document.activeElement?.getAttribute("data-testid")} ${slides.every((slide) => slide.inert)}`,
              );
            }

            return;
          }

          if (performance.now() - began > 3000) {
            resolve(`never between: ${at}`);

            return;
          }

          requestAnimationFrame(tick);
        };

        requestAnimationFrame(tick);
      }),
    [start, from, to, action] as const,
  );
}

/**
 * A move from `from` to `to` (both at 480 px), by a silent application write unless `start`
 * names another (as `duringMove`), with two width changes during it: where the move stopped being in progress, the scroll requests made after the first change,
 * and the offset it rests at. WebKit's motion, about 210 ms long, can end before the second
 * change: up to three attempts.
 */
async function resizedMove(
  page: Page,
  from: string,
  to: string,
  start = `value:${to}`,
): Promise<{ cleared: number; calls: { left: number; moving: boolean }[]; final: number }> {
  let result = "";

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.getByTestId("viewport").evaluate((viewport) => {
      viewport.style.width = "480px";
    });

    for (const slide of [to, from]) {
      await page.evaluate((value) => window.carouselFixture!.value(value), slide);
      await rests(page, slide);
    }

    const destination = await page.evaluate((value) => {
      const viewport = document.querySelector<HTMLElement>("[data-testid=viewport]")!;
      const slide = viewport.querySelector<HTMLElement>(`[data-slide="${value}"]`)!;

      return slide.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
    }, to);
    const at = await offset(page);

    result = await duringMove(page, start, at, at + destination, "resize");

    if (!result.startsWith("ended before")) {
      break;
    }
  }

  expect(result).toMatch(/^\{/);
  await rests(page, to);
  await page.waitForTimeout(300);
  await rests(page, to);

  return { ...JSON.parse(result), final: await offset(page) };
}

function changes(entries: string[]): string[] {
  return entries.filter((entry) => entry.startsWith("valueChange"));
}

test("CR2 server HTML carries the region, slide groups, inert slides, the current marks, the live region and the controls' focusable disabled state, and hydration keeps them", async ({
  page,
}, info) => {
  const read = () =>
    page.evaluate(() => {
      const section = document.querySelector("[data-testid=carousel]")!;
      const viewport = section.querySelector("[ogCarouselViewport]")!;
      const attributes = (element: Element, names: string[]) =>
        Object.fromEntries(names.map((name) => [name, element.getAttribute(name)]));

      return {
        root: attributes(section, ["role", "aria-roledescription", "data-moving", "data-rotating"]),
        viewport: attributes(viewport, ["tabindex", "aria-live", "aria-atomic"]),
        controls: viewport.id === section.querySelector("#next")!.getAttribute("aria-controls"),
        slides: [...viewport.querySelectorAll("[data-slide]")].map((slide) =>
          attributes(slide, ["role", "aria-roledescription", "tabindex", "inert", "data-current"]),
        ),
        previous: attributes(section.querySelector("#previous")!, ["type", "aria-disabled"]),
        next: attributes(section.querySelector("#next")!, ["type", "aria-disabled"]),
        picks: [...section.querySelectorAll("[ogCarouselPickerItem]")].map(
          (item) =>
            `${item.getAttribute("aria-disabled") ?? "-"}${item.hasAttribute("data-current") ? "*" : ""}`,
        ),
        rotation: attributes(section.querySelector("#rotation")!, ["aria-disabled"]),
      };
    });
  let server!: Awaited<ReturnType<typeof read>>;

  await fixture(page, "carousel?initial=c", info, async () => {
    server = await read();
  });

  const slide = (current: boolean) => ({
    role: "group",
    "aria-roledescription": "slide",
    tabindex: "-1",
    inert: current ? null : "",
    "data-current": current ? "" : null,
  });

  expect(server).toEqual({
    root: {
      role: "region",
      "aria-roledescription": "carousel",
      "data-moving": null,
      "data-rotating": null,
    },
    viewport: { tabindex: "-1", "aria-live": "polite", "aria-atomic": "false" },
    controls: true,
    slides: ["a", "b", "c", "d", "e", "f"].map((value) => slide(value === "c")),
    previous: { type: "button", "aria-disabled": null },
    next: { type: "button", "aria-disabled": null },
    picks: ["-", "-", "true*", "-", "-", "-"],
    rotation: { "aria-disabled": "true" },
  });
  await rests(page, "c");
  expect(await read()).toEqual(server);
  await expect(page.locator("[data-slide=c]")).toHaveAccessibleName("Product c");
});

test("CR3 Next and Previous move one slide from the target, write the model once each, and are disabled but focusable at the ends without loop", async ({
  page,
}, info) => {
  await open(page, info);
  await expect(page.locator("#previous")).toHaveAttribute("aria-disabled", "true");
  await page.locator("#next").click();
  await rests(page, "b");
  expect((await snapshot(page)).requested).toBe("b");
  await page.locator("#previous").click();
  await rests(page, "a");
  expect(changes(await log(page))).toEqual(["valueChange b", "valueChange a"]);

  // Next then Previous in one task: both write, and only the newer move takes effect.
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>("#next")!.click();
    document.querySelector<HTMLButtonElement>("#previous")!.click();
  });
  await rests(page, "a");
  expect(changes(await log(page))).toEqual([
    "valueChange b",
    "valueChange a",
    "valueChange b",
    "valueChange a",
  ]);
  expect(await offset(page)).toBe(0);

  // Two quick presses step from the target: a → b → c.
  await page.locator("#next").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await rests(page, "c");
  expect((await snapshot(page)).focus).toBe("next");

  await hooks(page, (fixture) => fixture.value("e"));
  await rests(page, "e");
  await page.locator("#next").click();
  await rests(page, "f");
  await expect(page.locator("#next")).toHaveAttribute("aria-disabled", "true");
  expect((await snapshot(page)).focus).toBe("next");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect((await snapshot(page)).requested).toBe("f");
});

test("CR4 with loop, Next at the last slide wraps to the first and Previous at the first to the last", async ({
  page,
}, info) => {
  await open(page, info, "loop&initial=f");
  await rests(page, "f");
  await page.locator("#next").click();
  await rests(page, "a");
  await page.locator("#previous").click();
  await rests(page, "f");
});

/** Chromium's own accessible names of the picker items; Playwright's snapshot computes its own. */
async function nativePickerNames(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page);

  try {
    const { root } = await session.send("DOM.getDocument", { depth: 0 });
    const { nodeIds } = await session.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: "[data-testid=picker] button",
    });
    const names: string[] = [];

    for (const nodeId of nodeIds) {
      const { nodes } = await session.send("Accessibility.getPartialAXTree", {
        nodeId,
        fetchRelatives: false,
      });

      names.push(String(nodes[0]?.name?.value ?? ""));
    }

    return names;
  } finally {
    await session.detach();
  }
}

test("CR5 a picker item jumps across slides, the target's item is aria-disabled and stays focusable, and focus stays on the item", async ({
  page,
}, info) => {
  await open(page, info);
  await page.locator("#pick-e").click();
  await rests(page, "e");
  await expect(page.locator("#pick-e")).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("#pick-e")).toHaveAttribute("data-current", "");
  await expect(page.locator("#pick-a")).not.toHaveAttribute("aria-disabled", "true");
  expect((await snapshot(page)).focus).toBe("pick-e");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  expect(changes(await log(page))).toEqual(["valueChange e"]);
  await expect(page.locator("#pick-e")).toHaveAccessibleName("Product e");

  // Every item keeps its name while its slide is inert, in Chromium's own tree too.
  if (info.project.use.browserName === "chromium") {
    expect(await nativePickerNames(page)).toEqual(
      ["a", "b", "c", "d", "e", "f"].map((slide) => `Product ${slide}`),
    );
  }
});

test("CR6 application writes move silently: a registered value, null to the first slide, an unknown value kept until its slide registers", async ({
  page,
}, info) => {
  await open(page, info);
  await hooks(page, (fixture) => fixture.value("d"));
  await rests(page, "d");
  await hooks(page, (fixture) => fixture.value(null));
  await rests(page, "a");
  await hooks(page, (fixture) => fixture.value("g"));
  await page.waitForTimeout(300);
  await rests(page, "a");
  expect((await snapshot(page)).requested).toBe("g");
  await hooks(page, (fixture) => fixture.slides(["a", "b", "c", "d", "e", "f", "g"]));
  await rests(page, "g");
  expect(changes(await log(page))).toEqual([]);

  // A swipe replaces a request still waiting for its slide: h arriving later moves nothing.
  await hooks(page, (fixture) => fixture.value("h"));
  await page.waitForTimeout(200);
  await hooks(page, (fixture) => fixture.value("c"));
  await rests(page, "c");
  await hooks(page, (fixture) => fixture.value("h"));
  await page.waitForTimeout(200);
  await wheel(page, 620);
  await rests(page, "d");
  await hooks(page, (fixture) => fixture.slides(["a", "b", "c", "d", "e", "f", "g", "h"]));
  await page.waitForTimeout(400);
  await rests(page, "d");
  expect((await snapshot(page)).requested).toBe("d");
  expect(changes(await log(page))).toEqual(["valueChange d"]);
});

test("CR7 a native scroll settles on the nearest slide, writes the model once and hands focus from the outgoing slide to the new one", async ({
  page,
}, info) => {
  await open(page, info);
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "b");
  expect((await snapshot(page)).requested).toBe("b");
  expect(changes(await log(page))).toEqual(["valueChange b"]);
  expect((await snapshot(page)).focus).toBe("b");
});

test("CR8 focus inside the settled slide parks on the viewport during a move and lands on the target slide, and Tab mid-move skips the inert slides", async ({
  page,
}, info) => {
  await open(page, info);
  await page.locator("#link-a").focus();
  await hooks(page, (fixture) => fixture.value("c"));
  await rests(page, "c");
  expect((await snapshot(page)).focus).toBe("c");

  if (info.project.metadata.motion === "reduce") {
    return;
  }

  // Mid-move, focus waits on the viewport and every slide is inert, so Tab can't enter one.
  const from = await offset(page);

  await page.locator("#link-c").focus();
  expect(await duringMove(page, "value:e", from, from + 1224, "observe")).toBe("viewport true");
  await rests(page, "e");
  expect((await snapshot(page)).focus).toBe("e");
});

test("CR9 an output listener that writes another value, removes the target or destroys the carousel during a command, or presses a control during a native settle, leaves one coherent state", async ({
  page,
}, info) => {
  await open(page, info, "reentry=value");
  await page.locator("#next").click();
  await rests(page, "d");
  expect((await snapshot(page)).requested).toBe("d");

  await open(page, info, "reentry=remove");
  await page.locator("#next").click();
  await rests(page, "c");
  expect((await snapshot(page)).requested).toBe("b");

  await open(page, info, "reentry=destroy");
  await page.locator("#next").click();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("carousel")).toHaveCount(0);

  // Destroyed on the listener's own stack: the command registers nothing on the dead view (any
  // error fails the test), and a remount rests on the written value.
  await open(page, info, "reentry=destroyNow");
  await page.locator("#next").click();
  await expect(page.getByTestId("carousel")).toHaveCount(0);
  await page.waitForTimeout(300);
  await hooks(page, (fixture) => fixture.show(true));
  await rests(page, "b");
  expect(changes(await log(page))).toEqual(["valueChange b"]);

  // A native settle on b commits b before its write: a listener's Next steps from b, and a
  // listener's picker press survives the settle's completion.
  await open(page, info, "reentry=next");
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "c");
  expect((await snapshot(page)).requested).toBe("c");
  // Focus left a for the newer move, which hands it to c.
  expect((await snapshot(page)).focus).toBe("c");
  expect(changes(await log(page))).toEqual(["valueChange b", "valueChange c"]);

  await open(page, info, "reentry=pick");
  await wheel(page, 620);
  await rests(page, "d");
  expect((await snapshot(page)).requested).toBe("d");
  expect(changes(await log(page))).toEqual(["valueChange b", "valueChange d"]);

  // A listener that moves focus outside keeps it there: the settle doesn't take it back.
  await open(page, info, "reentry=focusOut");
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "b");
  expect((await snapshot(page)).focus).toBe("before");

  // The settled slide is interactive by the write: a listener can focus inside it.
  await open(page, info, "reentry=focusInside");
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "b");
  expect((await snapshot(page)).focus).toBe("link-b");

  // A listener that removes the destination on its own stack: the viewport holds focus for the
  // removal's fallback, which hands it to the slide now in its place.
  await open(page, info, "reentry=removeNow");
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "c");
  expect((await snapshot(page)).focus).toBe("c");
  expect(changes(await log(page))).toEqual(["valueChange b"]);

  // A listener that focuses inside the outgoing slide would leave focus in an inert slide: the
  // settle hands it to the new slide.
  await open(page, info, "reentry=focusOutgoing");
  await page.locator("#before").focus();
  await wheel(page, 620);
  await rests(page, "b");
  expect((await snapshot(page)).focus).toBe("b");
});

test("CR10 removing the target mid-move, the trailing settled slide, then every slide, and inserting slides again, keeps one target and an interactive slide", async ({
  page,
}, info) => {
  await open(page, info, "initial=f");
  await rests(page, "f");
  await hooks(page, (fixture) => fixture.slides(["a", "b", "c", "d", "e"]));
  await rests(page, "e");
  // A fallback writes nothing, and an end while it is pending settles nothing.
  expect(changes(await log(page))).toEqual([]);
  await page.locator("#previous").click();
  await hooks(page, (fixture) => fixture.slides(["a", "b", "c", "e"]));
  await rests(page, "e");
  expect(changes(await log(page))).toEqual(["valueChange d"]);
  await hooks(page, (fixture) => fixture.slides([]));
  await page.waitForTimeout(100);
  await expect(page.locator("#next")).toHaveAttribute("aria-disabled", "true");
  await hooks(page, (fixture) => fixture.slides(["x", "y"]));
  await rests(page, "x");
  // Insertion before the target keeps it.
  await page.locator("#next").click();
  await rests(page, "y");
  await hooks(page, (fixture) => fixture.slides(["w", "x", "y"]));
  await page.waitForTimeout(200);
  await rests(page, "y");

  // With no request, a refill rests on its first slide, not on one whose value is empty.
  await open(page, info);
  await hooks(page, (fixture) => fixture.slides([]));
  await page.waitForTimeout(100);
  await hooks(page, (fixture) => fixture.slides(["x", ""]));
  await rests(page, "x");
  expect(changes(await log(page))).toEqual([]);

  // A render hook between the reconciliation and a picker jump's render callback requests an
  // unknown value and removes the settled `b`: the removal is handled once, falling back to `c`
  // in `b`'s place, not again to the first slide.
  await open(page, info, "initial=b");
  await rests(page, "b");
  await hooks(page, (fixture) => fixture.arm());
  await page.locator("#pick-d").click();
  await rests(page, "c");
  await page.waitForTimeout(300);
  await rests(page, "c");
  expect(await log(page)).toEqual(["valueChange d", "hook"]);
});

test("CR11 a command to a hidden viewport completes logically and aligns on reveal; hiding a viewport that is already scrolling finishes the move", async ({
  page,
}, info) => {
  await open(page, info, "hidden");
  await hooks(page, (fixture) => fixture.value("d"));
  await page.waitForTimeout(200);
  await hooks(page, (fixture) => fixture.hide(false));
  await rests(page, "d");

  const from = await offset(page);

  if (info.project.metadata.motion === "reduce") {
    await page.locator("#next").click();
    await hooks(page, (fixture) => fixture.hide(true));
  } else {
    // Hide on a frame where the viewport is visibly between d and e.
    expect(await duringMove(page, "#next", from, from + 612, "hide")).toBe("hidden");
  }

  await page.waitForTimeout(400);
  // An end delivered while hidden, after the logical completion, has no geometry to settle by.
  await page.getByTestId("viewport").evaluate((viewport) => {
    viewport.dispatchEvent(new Event("scrollend"));
  });
  await hooks(page, (fixture) => fixture.hide(false));
  await rests(page, "e");
  expect((await snapshot(page)).requested).toBe("e");

  // A narrower viewport keeps the slide: it realigns without a write.
  await page.getByTestId("viewport").evaluate((viewport) => {
    viewport.style.width = "480px";
  });
  await rests(page, "e");
  expect(changes(await log(page))).toEqual(["valueChange e"]);

  if (info.project.metadata.motion === "reduce") {
    return;
  }

  // Two width changes, each read on its own, during a silent application move leave it its own:
  // it stays in progress until its motion reaches a, and writes nothing.
  const toA = await resizedMove(page, "e", "a");

  expect(Math.abs(toA.cleared - toA.final)).toBeLessThanOrEqual(1);
  expect(changes(await log(page))).toEqual(["valueChange e"]);

  // A wheel before the move's own scroll starts doesn't make the move the user's: width changes
  // during it still aim it again at b, where it ends with only Next's write.
  const early = await resizedMove(page, "a", "b", "wheel+#next");
  const writes = changes(await log(page));

  expect(Math.abs(early.cleared - early.final)).toBeLessThanOrEqual(1);
  expect(early.calls.some((call) => call.moving && Math.abs(call.left - early.final) <= 1)).toBe(
    true,
  );
  // Another attempt presses Next again: one write of b per attempt.
  expect(writes[0]).toBe("valueChange e");
  expect(new Set(writes.slice(1))).toEqual(new Set(["valueChange b"]));

  // An interior destination moves with the width: the move is aimed again at b's offset at the
  // final width while it is still in progress, and ends there.
  const toB = await resizedMove(page, "e", "b");

  expect(Math.abs(toB.cleared - toB.final)).toBeLessThanOrEqual(1);
  expect(toB.calls.some((call) => call.moving && Math.abs(call.left - toB.final) <= 1)).toBe(true);
  expect(new Set(changes(await log(page)))).toEqual(new Set(["valueChange e", "valueChange b"]));
});

test("CR12 a destination the browser refuses, stopping 40 px short after the one re-send, settles on the nearest slide without a model write and without staying in a move", async ({
  page,
}, info) => {
  await open(page, info, "margin&initial=b");
  await rests(page, "b");
  await page.locator("#next").click();
  // An instant move can finish before `data-moving` renders; read after the command's render.
  await page.waitForTimeout(100);
  await expect
    .poll(
      async () => {
        const state = await snapshot(page);

        return [state.moving, state.current, state.interactive];
      },
      { timeout: 4000 },
    )
    .toEqual([false, "c", "c"]);
  await page.waitForTimeout(300);
  const state = await snapshot(page);

  // c's shifted snap area holds the viewport at 1184 px, 40 px short of rule G's 1224 px.
  expect([state.moving, state.current, state.interactive]).toEqual([false, "c", "c"]);
  expect(Math.round(await offset(page))).toBe(1184);
  expect(changes(await log(page))).toEqual(["valueChange c"]);

  // A first write the browser drops without moving or ending: its stillness check re-sends it.
  await open(page, info, "initial=b");
  await rests(page, "b");
  await page.getByTestId("viewport").evaluate((viewport) => {
    const native = viewport.scrollTo;
    let dropped = false;

    viewport.scrollTo = function (this: HTMLElement, ...args: unknown[]) {
      if (!dropped) {
        dropped = true;

        return;
      }

      Reflect.apply(native, this, args);
    } as HTMLElement["scrollTo"];
  });
  await page.locator("#next").click();
  await rests(page, "c");
  expect(changes(await log(page))).toEqual(["valueChange c"]);

  // The re-send starts late too (60 ms, past two frames): its stillness check waits as long as
  // the first write's, so the move stays in progress until it lands, never resting in between.
  await open(page, info, "initial=b");
  await rests(page, "b");
  await page.getByTestId("viewport").evaluate((viewport) => {
    const native = viewport.scrollTo;
    const states: string[] = [];
    const output = document.querySelector("#state")!;
    let calls = 0;

    new MutationObserver(() => states.push(output.textContent!.trim())).observe(output, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    (window as unknown as { carouselStates: string[] }).carouselStates = states;
    viewport.scrollTo = function (this: HTMLElement, ...args: unknown[]) {
      calls += 1;

      if (calls === 1) {
        return;
      }

      if (calls === 2) {
        setTimeout(() => Reflect.apply(native, this, args), 60);

        return;
      }

      Reflect.apply(native, this, args);
    } as HTMLElement["scrollTo"];
  });
  await page.locator("#next").click();
  await rests(page, "c");
  const states = await page.evaluate(
    () => (window as unknown as { carouselStates: string[] }).carouselStates,
  );

  expect(states.filter((state) => state.includes("still"))).toEqual([states.at(-1)]);
  expect(changes(await log(page))).toEqual(["valueChange c"]);
});

test("CR13 a destination focus handler that starts the next move is not undone by the completing move", async ({
  page,
}, info) => {
  await open(page, info, "focusNext=b");
  await page.locator("#link-a").focus();
  await hooks(page, (fixture) => fixture.value("b"));
  await rests(page, "c");
  expect((await log(page)).filter((entry) => entry !== "valueChange b")).toContain("focus b");
  expect((await snapshot(page)).requested).toBe("c");
  expect((await snapshot(page)).focus).toBe("c");

  // The same handler after a swipe: the settle's write comes first, the handler's Next last.
  await open(page, info, "focusNext=b");
  await page.locator("#link-a").focus();
  await wheel(page, 620);
  await rests(page, "c");
  expect((await snapshot(page)).requested).toBe("c");
  expect(changes(await log(page))).toEqual(["valueChange b", "valueChange c"]);
});

test("CR14 a backwards wheel during a picker jump takes the move over: the slide where the browser settles is committed with one write after the jump's", async ({
  page,
}, info) => {
  await open(page, info);

  if (info.project.metadata.motion === "reduce") {
    // The move is instant, so no wheel can arrive during it: the jump alone rests on f.
    await page.locator("#pick-f").click();
    await rests(page, "f");
    expect(changes(await log(page))).toEqual(["valueChange f"]);

    return;
  }

  // Press the jump by key so the pointer stays over the viewport for the wheel. WebKit runs a
  // smooth move in about 210 ms, the others in about 800 ms, starting 100–250 ms after the
  // press; wheel once the viewport has visibly left a. A capture listener records where the
  // wheel arrived: a wheel that missed the move is another attempt.
  let during = false;

  for (let attempt = 0; attempt < 5 && !during; attempt += 1) {
    if (attempt > 0) {
      await open(page, info);
    }

    const box = (await page.getByTestId("viewport").boundingBox())!;

    await page.evaluate(() => {
      const viewport = document.querySelector<HTMLElement>("[data-testid=viewport]")!;
      const root = viewport.closest<HTMLElement>("[data-testid=carousel]")!;
      const f = viewport.querySelector<HTMLElement>('[data-slide="f"]')!;
      const end = f.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
      const record = window as { wheelDuring?: boolean; pulledBack?: boolean };
      // Chromium applies a wheel's scroll before its listeners run: judge by the offset the last
      // scroll before the wheel left.
      let last = 0;
      let peak: number | null = null;

      viewport.addEventListener(
        "scroll",
        () => {
          last = Math.abs(viewport.scrollLeft);

          // The move only advances: any later drop from the furthest offset is the wheel's.
          if (peak !== null) {
            peak = Math.max(peak, last);

            if (last < peak - 20) {
              record.pulledBack = true;
            }
          }
        },
        { passive: true },
      );
      viewport.addEventListener(
        "wheel",
        () => {
          if (record.wheelDuring === undefined) {
            record.wheelDuring = root.hasAttribute("data-moving") && last > 1 && last < end - 1;
            peak = last;
          }
        },
        { capture: true, passive: true },
      );
    });
    await page.locator("#pick-f").focus();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press("Enter");
    // WebKit's whole move is shorter than a poll round trip: a fixed wait lands inside it.
    if (info.project.name.startsWith("webkit")) {
      await page.waitForTimeout(30);
    } else {
      await page.waitForFunction(
        () => Math.abs(document.querySelector("[data-testid=viewport]")!.scrollLeft) > 60,
        undefined,
        { polling: "raf", timeout: 3000 },
      );
    }
    await page.mouse.wheel(-1300, 0);
    // Chromium resolves the wheel before the page's listeners have run.
    await page.waitForFunction(
      () => (window as { wheelDuring?: boolean }).wheelDuring !== undefined,
    );
    // Engines snap after the wheel with an animation of their own; wait for the move to end.
    await expect.poll(async () => (await snapshot(page)).moving, { timeout: 4000 }).toBe(false);
    // The wheel arrived mid-move and scrolled the viewport back (WebKit can let the move's own
    // motion win instead, which is the browser's choice, not a takeover).
    during = await page.evaluate(() => {
      const record = window as { wheelDuring?: boolean; pulledBack?: boolean };

      return record.wheelDuring === true && record.pulledBack === true;
    });
  }

  expect(during).toBe(true);
  await expect
    .poll(
      async () => {
        const state = await snapshot(page);

        return [
          state.moving,
          state.interactive !== "" && state.interactive === state.current,
          state.requested === state.current,
          state.snapError <= 1,
        ];
      },
      { timeout: 4000 },
    )
    .toEqual([false, true, true, true]);
  await page.waitForTimeout(300);
  const settled = (await snapshot(page)).current;

  // The gesture pulls back short of f, so the takeover commits its own slide with one write.
  expect(settled).not.toBe("f");
  expect(changes(await log(page))).toEqual(["valueChange f", `valueChange ${settled}`]);

  // A move hidden right after the wheel's first scroll (taken over when that scroll is the
  // wheel's) still completes, on its target: no width has no nearest slide. The browser may continue the gesture after the reveal
  // (Firefox does), and the carousel then settles where it ends.
  let hidden = "";

  for (let attempt = 0; attempt < 3 && hidden === ""; attempt += 1) {
    await open(page, info);

    const box = (await page.getByTestId("viewport").boundingBox())!;

    await page.locator("#pick-f").focus();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press("Enter");
    // WebKit's whole move is shorter than a poll round trip: a fixed wait lands inside it.
    if (info.project.name.startsWith("webkit")) {
      await page.waitForTimeout(30);
    } else {
      await page.waitForFunction(
        () => Math.abs(document.querySelector("[data-testid=viewport]")!.scrollLeft) > 60,
        undefined,
        { polling: "raf", timeout: 3000 },
      );
    }

    const scrolled = page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const viewport = document.querySelector<HTMLElement>("[data-testid=viewport]")!;
          const root = viewport.closest<HTMLElement>("[data-testid=carousel]")!;
          let wheeled = false;

          viewport.addEventListener("wheel", () => (wheeled = true), { capture: true, once: true });
          // The wheel's own scroll records the takeover; hide right after it, mid-move.
          viewport.addEventListener("scroll", function after() {
            if (!wheeled) {
              return;
            }

            viewport.removeEventListener("scroll", after);

            if (!root.hasAttribute("data-moving")) {
              resolve("");

              return;
            }

            // Hidden in this task, before the gesture can end: the fixture's own hide waits for
            // a render.
            document.getElementById("positioned")!.style.display = "none";
            // A few frames for the resize read and the render that follows it.
            let frames = 0;
            const read = () => {
              frames += 1;

              if (frames < 4) {
                requestAnimationFrame(read);

                return;
              }

              const current = viewport.querySelector<HTMLElement>("[data-current]");

              resolve(`${root.hasAttribute("data-moving")} ${current?.dataset["slide"]}`);
            };
            requestAnimationFrame(read);
          });
          setTimeout(() => resolve(""), 1000);
        }),
    );

    await page.mouse.wheel(-300, 0);
    hidden = await scrolled;
  }

  expect(hidden).toBe("false f");
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    document.getElementById("positioned")!.style.display = "";
  });
  await expect
    .poll(
      async () => {
        const state = await snapshot(page);

        return [
          state.moving,
          state.interactive !== "" && state.interactive === state.current,
          state.requested === state.current,
          state.snapError <= 1,
        ];
      },
      { timeout: 4000 },
    )
    .toEqual([false, true, true, true]);

  const revealed = (await snapshot(page)).current;

  expect(changes(await log(page))).toEqual(
    revealed === "f" ? ["valueChange f"] : ["valueChange f", `valueChange ${revealed}`],
  );
});

test("CR15 geometry lands exactly on the target in RTL inherited and on the viewport, with a border and absolute scroll-padding, inside an outer scroller that stays still", async ({
  page,
}, info) => {
  for (const query of [
    "geometry=inherited&border",
    "geometry=viewport",
    "geometry=ltr&border",
    "scale",
    "geometry=inherited&border&scale",
  ]) {
    await open(page, info, query);
    await page.locator("#next").click();
    await rests(page, "b");
    await page.locator("#pick-e").click();
    await rests(page, "e");
    expect(
      await page.evaluate(() => [document.querySelector("#outer")!.scrollLeft, window.scrollX]),
    ).toEqual([0, 0]);
  }
});

test("CR16 rotation advances on the interval, a mouse click on Stop stops it with its label still Stop until the click, and Start resumes it", async ({
  page,
}, info) => {
  await open(page, info, "interval=400");

  if (info.project.metadata.motion === "reduce") {
    // Rotation starts stopped under reduced motion; CR18 covers it in full.
    await expect(page.locator("#rotation")).toHaveText(/Start/);
    expect((await snapshot(page)).rotating).toBe(false);

    return;
  }

  await expect(page.locator("#rotation")).toHaveText(/Stop/);
  await expect(page.getByTestId("viewport")).toHaveAttribute("aria-live", "off");
  await page.mouse.move(0, 0);
  await expect
    .poll(async () => (await snapshot(page)).requested, { timeout: 4000 })
    .not.toBe("(null)");
  await page.locator("#rotation").click();
  await expect(page.locator("#rotation")).toHaveText(/Start/);
  await expect(page.getByTestId("viewport")).toHaveAttribute("aria-live", "polite");
  const stopped = (await snapshot(page)).requested;

  await page.mouse.move(0, 0);
  await page.waitForTimeout(900);
  await expect.poll(async () => (await snapshot(page)).moving).toBe(false);
  expect((await snapshot(page)).requested).toBe(stopped);
  // Start with the pointer still on the control, inside the carousel: it rotates anyway.
  await page.locator("#rotation").click();
  await expect(page.locator("#rotation")).toHaveText(/Stop/);
  await expect
    .poll(async () => (await snapshot(page)).requested, { timeout: 4000 })
    .not.toBe(stopped);

  // Once the pointer leaves and comes back, hover pauses it again.
  const box = (await page.getByTestId("viewport").boundingBox())!;

  await page.mouse.move(0, 0);
  await page.mouse.move(box.x + 10, box.y + 10);
  await expect.poll(async () => (await snapshot(page)).moving).toBe(false);
  const paused = (await snapshot(page)).requested;

  await page.waitForTimeout(900);
  expect((await snapshot(page)).requested).toBe(paused);
  expect((await snapshot(page)).rotating).toBe(true);

  // Start pressed during an application move: the timer starts when the move settles, so the
  // first advance comes a full interval (1500 ms) after the settle, not after the press.
  await open(page, info, "interval=1500");
  await page.mouse.move(0, 0);
  await page.locator("#rotation").click();
  await expect(page.locator("#rotation")).toHaveText(/Start/);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await snapshot(page)).moving).toBe(false);
  const from = (await snapshot(page)).current;
  const far = ["a", "b", "c"].includes(from) ? "f" : "a";

  await page.evaluate(() => {
    const output = document.querySelector("#state")!;
    const records: [number, string][] = [];

    new MutationObserver(() =>
      records.push([performance.now(), output.textContent!.trim()]),
    ).observe(output, { characterData: true, childList: true, subtree: true });
    (window as unknown as { carouselRecords: [number, string][] }).carouselRecords = records;
  });
  await page.evaluate((value) => window.carouselFixture!.value(value), far);
  await page.locator("#rotation").click();
  await expect(page.locator("#rotation")).toHaveText(/Stop/);
  await expect.poll(async () => (await snapshot(page)).requested, { timeout: 6000 }).not.toBe(far);
  const records = await page.evaluate(
    () => (window as unknown as { carouselRecords: [number, string][] }).carouselRecords,
  );
  const settle = records.find(([, text]) => text.startsWith(`${far} |`) && text.includes("still"));
  const tick = records.find(
    ([time, text]) => settle !== undefined && time > settle[0] && !text.startsWith(`${far} |`),
  );

  expect(settle).toBeDefined();
  expect(tick).toBeDefined();
  expect(tick![0] - settle![0]).toBeGreaterThanOrEqual(1450);
});

test("CR17 keyboard focus anywhere in the carousel, the rotation control included, stops rotation; hover pauses it", async ({
  page,
}, info) => {
  await open(page, info, "interval=300");

  if (info.project.metadata.motion === "reduce") {
    // Rotation starts stopped under reduced motion; CR18 covers it in full.
    await expect(page.locator("#rotation")).toHaveText(/Start/);
    expect((await snapshot(page)).rotating).toBe(false);

    return;
  }

  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  expect((await snapshot(page)).focus).toBe("rotation");
  await expect(page.locator("#rotation")).toHaveText(/Start/);
  expect((await snapshot(page)).rotating).toBe(false);

  await open(page, info, "interval=1500");
  const box = (await page.getByTestId("viewport").boundingBox())!;

  await page.mouse.move(box.x + 10, box.y + 10);
  await page.waitForTimeout(2200);
  expect((await snapshot(page)).requested).toBe("(null)");
  expect((await snapshot(page)).rotating).toBe(true);
});

test("CR18 rotation is unavailable without a rotation control, with one slide or without an interval, and reduced motion starts it stopped", async ({
  page,
}, info) => {
  await open(page, info, "interval=300&noRotation");
  await page.waitForTimeout(700);
  expect((await snapshot(page)).requested).toBe("(null)");
  expect((await snapshot(page)).rotating).toBe(false);

  await open(page, info, "interval=300&one");
  await expect(page.locator("#rotation")).toHaveAttribute("aria-disabled", "true");
  await open(page, info);
  await expect(page.locator("#rotation")).toHaveAttribute("aria-disabled", "true");

  if (info.project.metadata.motion === "reduce") {
    await open(page, info, "interval=300");
    await expect(page.locator("#rotation")).toHaveText(/Start/);
    await page.waitForTimeout(700);
    expect((await snapshot(page)).requested).toBe("(null)");

    return;
  }

  // Intent survives losing availability: one slide suspends rotation, two resume it.
  await open(page, info, "interval=400");
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await snapshot(page)).requested).not.toBe("(null)");
  await hooks(page, (fixture) => fixture.slides(["a"]));
  await expect(page.locator("#rotation")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("viewport")).toHaveAttribute("aria-live", "polite");
  const single = (await snapshot(page)).requested;

  await page.waitForTimeout(900);
  expect((await snapshot(page)).requested).toBe(single);
  expect((await snapshot(page)).rotating).toBe(false);
  await hooks(page, (fixture) => fixture.slides(["a", "b", "c"]));
  await expect(page.locator("#rotation")).toHaveText(/Stop/);
  await expect
    .poll(async () => (await snapshot(page)).requested, { timeout: 4000 })
    .not.toBe(single);

  // A rotation control registers at its `ngOnInit`, not at construction: one created in an
  // embedded view leaves rotation unavailable until that view's first change detection.
  await open(page, info, "interval=400&noRotation");
  await page.mouse.move(0, 0);
  expect(await page.evaluate(() => window.carouselFixture!.lateRotation())).toBe(false);
  await expect.poll(async () => (await snapshot(page)).rotating).toBe(true);
});

test("CR19 replaced Options drive a host-composed carousel: localized role descriptions, a plain value signal and loop", async ({
  page,
}, info) => {
  await open(page, info);
  const factory = page.getByTestId("factory");

  await expect(factory).toHaveAttribute("aria-roledescription", "Karussell");
  await expect(factory.locator("[data-slide=y]")).toHaveAttribute("aria-roledescription", "Folie");
  await expect(factory.locator("[data-slide=y]")).toHaveAttribute("data-current", "");
  await expect(page.locator("#factory-state")).toHaveText(/^y \| 1 \| 3 \| x\/z/);
  await page.locator("#factory-next").click();
  await expect(page.locator("#factory-state")).toHaveText(/^z \| 2 \| 3 \| y\/x \| still/, {
    timeout: 4000,
  });
  await page.locator("#factory-next").click();
  await expect(page.locator("#factory-state")).toHaveText(/^x \| 0 \| 3/, { timeout: 4000 });

  // A value signal whose equality rejects the carousel's write (`Y` equals `y` ignoring case):
  // the render reconciles the model it still holds, and the carousel returns to `y` and rests.
  await open(page, info, "caseless");
  await expect(page.locator("#factory-state")).toHaveText(/^y \| 1 \| 3 \| x\/Y \| still/);
  await page.locator("#factory-next").click();
  await page.waitForTimeout(300);
  await expect(page.locator("#factory-state")).toHaveText(/^y \| 1 \| 3 \| x\/Y \| still/, {
    timeout: 4000,
  });
  await expect(factory.locator("[data-slide=y]")).toHaveAttribute("data-current", "");

  // A swipe whose write the signal rejects returns to `y` as Next does: the request stands.
  await open(page, info, "caseless");
  await expect(page.locator("#factory-state")).toHaveText(/^y \| 1 \| 3 \| x\/Y \| still/);
  const box = (await page.locator("#factory-viewport").boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(400, 0);
  await page.waitForTimeout(600);
  await expect(page.locator("#factory-state")).toHaveText(/^y \| 1 \| 3 \| x\/Y \| still/, {
    timeout: 4000,
  });
  await expect(factory.locator("[data-slide=y]")).toHaveAttribute("data-current", "");
});

/**
 * Loads the fixture with its main bundle held, runs `before` on the server HTML, then releases
 * it. Under incremental hydration a click or key press inside the carousel hydrates it; a case
 * that presses nothing there hydrates by Enter on the attach button.
 */
async function held(
  page: Page,
  info: TestInfo,
  query: string,
  before: () => Promise<void>,
): Promise<void> {
  const release = await bootstrapHeld(page, `/carousel${query === "" ? "" : `?${query}`}`, info);

  try {
    await before();
  } finally {
    release();
  }

  await expect(page.locator("setup-readiness")).toHaveAttribute("data-shell-attached", "true");
  await expect(page.locator("setup-readiness")).toHaveAttribute(
    "data-runtime",
    String(info.project.metadata.runtime),
  );
}

/** Scrolls the viewport instantly to `slide`, as a swipe made before hydration leaves it. */
async function scrollTo(page: Page, slide: string): Promise<void> {
  await page.getByTestId("viewport").evaluate((viewport, value) => {
    const first = viewport.querySelector<HTMLElement>("[data-slide]")!;
    const target = viewport.querySelector<HTMLElement>(`[data-slide=${value}]`)!;

    viewport.scrollTo({ left: target.offsetLeft - first.offsetLeft, behavior: "instant" });
  }, slide);
  await expect.poll(async () => (await snapshot(page)).visible).toBe(slide);
}

test("CR20 a Next pressed before hydration moves one slide once it is replayed", async ({
  page,
}, info) => {
  await held(page, info, "", async () => {
    await page.locator("#next").click();
    expect((await snapshot(page)).current).toBe("a");
  });
  await rests(page, "b");
  await expect.poll(async () => changes(await log(page))).toEqual(["valueChange b"]);
});

test("CR21 a scroll made before hydration is adopted with one model write and stops rotation, and a Next pressed before hydration steps from the adopted slide", async ({
  page,
}, info) => {
  await held(page, info, "", async () => {
    await scrollTo(page, "c");
    expect((await snapshot(page)).interactive).toBe("a");
    await page.locator("#next").click();
  });
  await rests(page, "d");
  await expect
    .poll(async () => changes(await log(page)))
    .toEqual(["valueChange c", "valueChange d"]);

  // Hydration alone, with no input after the scroll, adopts c: it needs no later scrollend.
  await held(page, info, "", async () => {
    await scrollTo(page, "c");
    await page.getByTestId("attach-fixture").evaluate((button: HTMLElement) => button.focus());
  });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await rests(page, "c");
  await expect.poll(async () => changes(await log(page))).toEqual(["valueChange c"]);

  // The adopted scroll is the user's navigation: it stops rotation until an explicit Start. The
  // pointer leaves the carousel first, so hover can't pause rotation instead.
  await page.mouse.move(0, 0);
  await held(page, info, "interval=1000", async () => {
    await scrollTo(page, "c");
    await page.getByTestId("attach-fixture").evaluate((button: HTMLElement) => button.focus());
  });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await rests(page, "c");
  await expect(page.locator("#state")).toHaveText(/\| stopped$/);
  await expect(page.getByTestId("viewport")).toHaveAttribute("aria-live", "polite");
  await page.waitForTimeout(1500);
  await rests(page, "c");
  expect(changes(await log(page))).toEqual(["valueChange c"]);
});

test("CR22 a non-first initial slide renders current and interactive on the server, is aligned at hydration without a model write, and a replayed Next steps from it", async ({
  page,
}, info) => {
  await held(page, info, "initial=c", async () => {
    const state = await snapshot(page);

    expect([state.current, state.interactive]).toEqual(["c", "c"]);
    info.annotations.push({ type: "pre-hydration paint", description: `visible ${state.visible}` });
  });
  await page.getByTestId("attach-fixture").press("Enter");
  // The server HTML already rests on c in Chromium; read only once the page has hydrated.
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await rests(page, "c");
  expect((await snapshot(page)).visible).toBe("c");
  expect(changes(await log(page))).toEqual([]);

  await held(page, info, "initial=c", async () => {
    await page.locator("#next").click();
  });
  await rests(page, "d");
  await expect.poll(async () => changes(await log(page))).toEqual(["valueChange d"]);
});

test("CR23 a rotation press replayed after hydration only stops rotation, under either motion preference", async ({
  page,
}, info) => {
  await held(page, info, "interval=1500", async () => {
    await expect(page.locator("#rotation")).toHaveText(/Stop/);
    await page.locator("#rotation").click();
  });
  await expect(page.locator("#rotation")).toHaveText(/Start/);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(2200);
  const state = await snapshot(page);

  expect([state.rotating, state.requested, state.current]).toEqual([false, "(null)", "a"]);
});

test("CR24 keyboard focus inside the carousel at hydration starts rotation stopped", async ({
  page,
}, info) => {
  await held(page, info, "interval=1500", async () => {
    await page.locator("#before").focus();
    await page.keyboard.press("Tab");
    expect((await snapshot(page)).focus).toBe("rotation");
  });
  await expect(page.locator("#rotation")).toHaveText(/Start/);
  await page.waitForTimeout(2200);
  const state = await snapshot(page);

  expect([state.rotating, state.requested, state.focus]).toEqual([false, "(null)", "rotation"]);
});

test("CR25 the pointer over the carousel at hydration pauses rotation until it leaves", async ({
  page,
}, info) => {
  await held(page, info, "interval=1500", async () => {
    const box = (await page.getByTestId("viewport").boundingBox())!;

    await page.mouse.move(box.x + 10, box.y + 10);
    await page.getByTestId("attach-fixture").evaluate((button: HTMLElement) => button.focus());
  });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");

  if (info.project.metadata.motion === "reduce") {
    // Rotation starts stopped under reduced motion, whatever the pointer does.
    await expect(page.locator("#rotation")).toHaveText(/Start/);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(2200);
    expect((await snapshot(page)).requested).toBe("(null)");
    expect((await snapshot(page)).rotating).toBe(false);

    return;
  }

  await page.waitForTimeout(2200);
  expect((await snapshot(page)).requested).toBe("(null)");
  expect((await snapshot(page)).rotating).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await snapshot(page)).requested, { timeout: 4000 }).toBe("b");
});

test("CR26 destroying the carousel mid-move and mounting it again rests on the requested slide without another write", async ({
  page,
}, info) => {
  await open(page, info);
  await page.locator("#next").click();
  await hooks(page, (fixture) => fixture.show(false));
  await expect(page.getByTestId("carousel")).not.toBeAttached();
  await hooks(page, (fixture) => fixture.show(true));
  await rests(page, "b");
  expect(changes(await log(page))).toEqual(["valueChange b"]);

  if (info.project.metadata.motion === "reduce") {
    // Rotation starts stopped, so no timer is ever pending.
    return;
  }

  // Destroyed with a rotation timer pending: no tick runs and nothing throws.
  await hooks(page, (fixture) => fixture.interval(400));
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await snapshot(page)).rotating).toBe(true);
  await hooks(page, (fixture) => fixture.show(false));
  await expect(page.getByTestId("carousel")).not.toBeAttached();
  const written = changes(await log(page)).length;

  await page.waitForTimeout(900);
  expect(changes(await log(page))).toHaveLength(written);
});
