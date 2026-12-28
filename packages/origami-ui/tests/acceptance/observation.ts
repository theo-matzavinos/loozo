import { rm, writeFile } from "node:fs/promises";
import { expect } from "playwright/test";
import type { Page, TestInfo } from "playwright/test";

interface SavedNode {
  key: string;
  testid: string | null;
  unit: Element | null;
  unitLabel: string | null;
  settledPresent: boolean;
  node: Element;
  parent: Node | null;
  id: string;
  controls: string | null;
  labelledBy: string | null;
  generated: string | null;
}
interface Discovery {
  testid: string | null;
  entering: boolean;
  leaving: boolean;
  present: boolean;
  hidden: boolean;
  inert: boolean;
  children: number;
  native: boolean;
  opacity: string;
  left: string;
  top: string;
  stack: string | undefined;
}
interface BrowserObservation {
  saved: SavedNode[];
  removed: string[];
  duplicateIds: string[];
  duplicateLabels: string[];
  entered: string[];
  flushRetention: () => void;
  stopRetention: () => void;
  watching: boolean;
  registrations: { type: string; target: string }[];
  discoveries: Discovery[];
  trust: { type: string; trusted: boolean; pointerId?: number; button?: number }[];
  focus: (string | null)[];
  geometry: { testid: string | null; connected: boolean; stack: string | undefined }[];
  observers: { kind: string; targets: Element[]; stack: string | undefined }[];
  frames: number;
}
declare global {
  interface Window {
    acceptanceObservation: BrowserObservation;
  }
}

/**
 * Attaches `body` by file, not inline: the JSON reporter then records the attachment's path instead
 * of its base64 body, so a full run's report stays under V8's maximum string length.
 */
export async function attachFile(
  testInfo: TestInfo,
  name: string,
  body: string,
  contentType: string,
): Promise<void> {
  const path = testInfo.outputPath(`scratch-${name}`);

  await writeFile(path, body);

  try {
    await testInfo.attach(name, { path, contentType });
  } finally {
    await rm(path, { force: true });
  }
}

export async function installObservation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const observation: BrowserObservation = {
      saved: [],
      removed: [],
      duplicateIds: [],
      duplicateLabels: [],
      entered: [],
      flushRetention: () => {},
      stopRetention: () => {},
      watching: false,
      registrations: [],
      discoveries: [],
      trust: [],
      focus: [],
      geometry: [],
      observers: [],
      frames: 0,
    };

    window.acceptanceObservation = observation;

    const add = EventTarget.prototype.addEventListener;

    EventTarget.prototype.addEventListener = function (...args: Parameters<typeof add>) {
      const [type] = args;

      if (type === "click" || type === "keydown") {
        let target = "other";

        if (this === document) {
          target = "document";
        }

        if (this === document.body) {
          target = "body";
        }

        observation.registrations.push({ type, target });
      }

      return add.apply(this, args);
    };
    add.call(
      document,
      "focusin",
      (event: Event) => {
        if (event.target instanceof Element) {
          observation.focus.push(event.target.getAttribute("data-testid"));
        }
      },
      true,
    );

    const getRectangle = Element.prototype.getBoundingClientRect;

    Element.prototype.getBoundingClientRect = function (...args: Parameters<typeof getRectangle>) {
      const testid = this.getAttribute("data-testid");

      if (testid) {
        observation.geometry.push({
          testid,
          connected: this.isConnected,
          stack: new Error().stack,
        });
      }

      return getRectangle.apply(this, args);
    };

    const observers = new WeakMap<
      object,
      { kind: string; targets: Element[]; stack: string | undefined }
    >();

    for (const [kind, prototype] of [
      ["resize", ResizeObserver.prototype],
      ["intersection", IntersectionObserver.prototype],
    ] as const) {
      const observe = prototype.observe;
      const unobserve = prototype.unobserve;
      const disconnect = prototype.disconnect;

      prototype.observe = function (...args: Parameters<typeof observe>) {
        const result = Reflect.apply(observe, this, args);
        let record = observers.get(this);

        if (!record) {
          record = { kind, targets: [], stack: new Error().stack };
          observers.set(this, record);
          observation.observers.push(record);
        }

        if (!record.targets.includes(args[0])) {
          record.targets.push(args[0]);
        }

        return result;
      };
      prototype.unobserve = function (...args: Parameters<typeof unobserve>) {
        const result = Reflect.apply(unobserve, this, args);
        const record = observers.get(this);

        if (record) {
          record.targets = record.targets.filter((target) => target !== args[0]);
        }

        return result;
      };
      prototype.disconnect = function (...args: Parameters<typeof disconnect>) {
        const result = Reflect.apply(disconnect, this, args);
        const record = observers.get(this);

        if (record) {
          record.targets = [];
        }

        return result;
      };
    }

    const getAnimations = Element.prototype.getAnimations;

    Element.prototype.getAnimations = function (...args: Parameters<typeof getAnimations>) {
      if (this instanceof HTMLElement) {
        const style = getComputedStyle(this);

        observation.discoveries.push({
          testid: this.getAttribute("data-testid"),
          entering: this.hasAttribute("data-entering"),
          leaving: this.hasAttribute("data-leaving"),
          present: this.hasAttribute("data-present"),
          hidden: this.hasAttribute("hidden"),
          inert: this.inert,
          children: this.children.length,
          native: this.matches(":popover-open"),
          opacity: style.opacity,
          left: this.style.left,
          top: this.style.top,
          stack: new Error().stack,
        });
      }

      return getAnimations.apply(this, args);
    };

    for (const type of [
      "pointerdown",
      "pointerup",
      "pointercancel",
      "lostpointercapture",
      "beforematch",
      "dragstart",
      "dragend",
    ]) {
      add.call(
        document,
        type,
        (event: Event) => {
          if (event instanceof PointerEvent) {
            observation.trust.push({
              type,
              trusted: event.isTrusted,
              pointerId: event.pointerId,
              button: event.button,
            });
          } else {
            observation.trust.push({ type, trusted: event.isTrusted });
          }
        },
        true,
      );
    }

    function frame(): void {
      observation.frames += 1;
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  });
}

/** Runs entirely in the browser. Native records are replayed in a read-only graph, never in the DOM. */
export function captureDomRetention(): void {
  const observation = window.acceptanceObservation;

  observation.stopRetention();

  const occurrences = new Map<string, number>();
  const labels = new Map<Element | null, Map<string, { maximum: number; key: string }>>();
  const originalUnits = new Set<Element>();
  const originals = new Map<Node, SavedNode>();

  observation.saved = [];
  observation.removed = [];
  observation.duplicateIds = [];
  observation.duplicateLabels = [];
  observation.entered = [];

  for (const node of document.querySelectorAll("[data-testid], [data-unit]")) {
    const unit = node.closest("[data-unit]");
    const testid = node.getAttribute("data-testid");
    const prefix = `${unit?.getAttribute("data-unit") ?? "page"}:${testid ?? "unit-host"}`;
    const occurrence = occurrences.get(prefix) ?? 0;
    const key = `${prefix}:${occurrence}`;

    occurrences.set(prefix, occurrence + 1);

    if (unit) {
      originalUnits.add(unit);
    }

    if (testid !== null) {
      let unitLabels = labels.get(unit);

      if (!unitLabels) {
        unitLabels = new Map();
        labels.set(unit, unitLabels);
      }

      const group = unitLabels.get(testid) ?? { maximum: 0, key };

      group.maximum += 1;
      unitLabels.set(testid, group);
    }

    if (node.hasAttribute("data-entering")) {
      observation.entered.push(key);
    }

    observation.saved.push({
      key,
      testid,
      unit,
      unitLabel: node.getAttribute("data-unit"),
      settledPresent: node.hasAttribute("data-present"),
      node,
      parent: node.parentNode,
      id: node.id,
      controls: node.getAttribute("aria-controls"),
      labelledBy: node.getAttribute("aria-labelledby"),
      generated: node.getAttribute("data-generated-id"),
    });
  }

  for (const saved of observation.saved) {
    originals.set(saved.node, saved);
  }

  const attributes = ["id", "data-testid", "data-unit", "data-entering"];

  function consume(records: MutationRecord[]): void {
    if (!observation.watching) {
      return;
    }

    const graph = new Map<Node, { parent: Node | null; attributes: Map<string, string | null> }>();

    function collect(node: Node): void {
      if (graph.has(node)) {
        return;
      }

      const values = new Map<string, string | null>();

      if (node instanceof Element) {
        for (const name of attributes) {
          values.set(name, node.getAttribute(name));
        }
      }

      graph.set(node, { parent: node.parentNode, attributes: values });

      for (const child of node.childNodes) {
        collect(child);
      }

      if (node.parentNode) {
        collect(node.parentNode);
      }
    }

    collect(document);

    for (const saved of observation.saved) {
      collect(saved.node);
    }

    for (const record of records) {
      collect(record.target);

      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        collect(node);
      }
    }

    // Restore the graph to the start of this delivery. Record.target preserves the
    // insertion/removal owner even when the candidate/wrapper is now detached.
    const attributeAfter = new Map<MutationRecord, string | null>();

    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index]!;

      if (record.type === "attributes" && record.attributeName) {
        const values = graph.get(record.target)!.attributes;

        attributeAfter.set(record, values.get(record.attributeName) ?? null);
        values.set(record.attributeName, record.oldValue);
      }

      if (record.type === "childList") {
        for (const node of record.addedNodes) {
          graph.get(node)!.parent = null;
        }

        for (const node of record.removedNodes) {
          graph.get(node)!.parent = record.target;
        }
      }
    }

    function contains(ancestor: Node, candidate: Node): boolean {
      let current: Node | null = candidate;

      while (current) {
        if (current === ancestor) {
          return true;
        }

        current = graph.get(current)!.parent;
      }

      return false;
    }

    function scan(): void {
      const ids = new Map<string, number>();
      const counts = new Map<Element | null, Map<string, number>>();
      // Whether each node is in the document and its nearest unit, resolved once per scan from its
      // parent's, so a scan costs one pass over the graph instead of one ancestor walk per node.
      const placements = new Map<Node, { connected: boolean; unit: Element | null }>();

      function place(node: Node): { connected: boolean; unit: Element | null } {
        let placement = placements.get(node);

        if (placement) {
          return placement;
        }

        const state = graph.get(node)!;
        let above: { connected: boolean; unit: Element | null } | undefined;

        if (state.parent) {
          above = place(state.parent);
        }

        let unit = above?.unit ?? null;

        if (
          node instanceof Element &&
          (originalUnits.has(node) || state.attributes.get("data-unit") !== null)
        ) {
          unit = node;
        }

        placement = { connected: node === document || (above?.connected ?? false), unit };
        placements.set(node, placement);

        return placement;
      }

      for (const [node, state] of graph) {
        if (!(node instanceof Element) || !place(node).connected) {
          continue;
        }

        const id = state.attributes.get("id");

        if (id) {
          ids.set(id, (ids.get(id) ?? 0) + 1);
        }

        let testid = state.attributes.get("data-testid");
        let unit = place(node).unit;
        const original = originals.get(node);

        if (original && original.testid !== null) {
          testid = original.testid;
          unit = original.unit;
        }

        if (testid !== null && testid !== undefined) {
          let unitCounts = counts.get(unit);

          if (!unitCounts) {
            unitCounts = new Map();
            counts.set(unit, unitCounts);
          }

          unitCounts.set(testid, (unitCounts.get(testid) ?? 0) + 1);
        }
      }

      for (const saved of observation.saved) {
        if (
          saved.id &&
          (ids.get(saved.id) ?? 0) > 1 &&
          !observation.duplicateIds.includes(saved.id)
        ) {
          observation.duplicateIds.push(saved.id);
        }

        if (
          saved.settledPresent &&
          graph.get(saved.node)!.attributes.get("data-entering") !== null &&
          !observation.entered.includes(saved.key)
        ) {
          observation.entered.push(saved.key);
        }
      }

      for (const [unit, groups] of labels) {
        for (const [testid, group] of groups) {
          if (
            (counts.get(unit)?.get(testid) ?? 0) > group.maximum &&
            !observation.duplicateLabels.includes(group.key)
          ) {
            observation.duplicateLabels.push(group.key);
          }
        }
      }
    }

    scan();

    for (const record of records) {
      if (record.type === "childList") {
        for (const removed of record.removedNodes) {
          for (const saved of observation.saved) {
            if (contains(removed, saved.node) && !observation.removed.includes(saved.key)) {
              observation.removed.push(saved.key);
            }
          }

          graph.get(removed)!.parent = null;
        }

        for (const added of record.addedNodes) {
          graph.get(added)!.parent = record.target;
        }
      }

      if (record.type === "attributes" && record.attributeName) {
        const after = attributeAfter.get(record) ?? null;

        graph.get(record.target)!.attributes.set(record.attributeName, after);

        // Hydration rewrites most attributes to the value they already had. Such a record leaves
        // the graph exactly as the previous scan saw it, so scanning again can't find anything new.
        if (after === record.oldValue) {
          continue;
        }
      }

      scan();
    }
  }

  const observer = new MutationObserver(consume);

  observation.watching = true;
  consume([]);
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: attributes,
    attributeOldValue: true,
  });
  observation.flushRetention = () => consume(observer.takeRecords());
  observation.stopRetention = () => {
    observation.flushRetention();
    observation.watching = false;
    observer.disconnect();
  };
}

export async function captureReferences(page: Page): Promise<void> {
  await page.evaluate(captureDomRetention);
}

/** `removed`: saved keys a case intentionally removes; every other reference must be retained. */
export async function assertReferences(
  page: Page,
  testInfo: TestInfo,
  { removed = [] }: { removed?: string[] } = {},
): Promise<void> {
  const result = await page.evaluate(() => {
    const observation = window.acceptanceObservation;

    observation.flushRetention();

    const changed = [];

    for (const saved of observation.saved) {
      const node = saved.node;

      if (
        !node.isConnected ||
        node.parentNode !== saved.parent ||
        node.id !== saved.id ||
        node.getAttribute("data-testid") !== saved.testid ||
        node.getAttribute("data-unit") !== saved.unitLabel ||
        node.getAttribute("aria-controls") !== saved.controls ||
        node.getAttribute("aria-labelledby") !== saved.labelledBy ||
        node.getAttribute("data-generated-id") !== saved.generated
      ) {
        changed.push(saved.key);
      }
    }

    return {
      changed,
      removed: observation.removed,
      duplicateIds: observation.duplicateIds,
      duplicateLabels: observation.duplicateLabels,
      entered: observation.entered,
    };
  });

  await attachFile(
    testInfo,
    "prebootstrap-node-retention",
    JSON.stringify(result, null, 2),
    "application/json",
  );
  expect({ ...result, changed: result.changed.sort(), removed: result.removed.sort() }).toEqual({
    changed: [...removed].sort(),
    removed: [...removed].sort(),
    duplicateIds: [],
    duplicateLabels: [],
    entered: [],
  });
}

export async function stopRetentionObservation(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.acceptanceObservation.stopRetention();
  });
}

export async function bootstrapHeld(
  page: Page,
  url: string,
  testInfo: TestInfo,
): Promise<() => void> {
  await installObservation(page);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let mainHeld = false;

  await page.route("**/*", async (route) => {
    const pathname = new URL(route.request().url()).pathname;

    if (!/\/main(?:-[\w-]+)?\.(?:m?js|ts)$/.test(pathname)) {
      await route.fallback();

      return;
    }

    mainHeld = true;
    await gate;
    await route.continue();
  });

  const response = await page.goto(url, { waitUntil: "commit" });

  expect(response?.status()).toBe(200);

  const raw = await response?.text();

  expect(raw).toBeDefined();
  expect(raw).toContain("ngh=");
  await attachFile(testInfo, "raw-genuine-ssr.html", raw ?? "", "text/html");
  await expect.poll(() => mainHeld).toBe(true);
  await page.waitForFunction(
    () => document.readyState !== "loading" && document.querySelector("[data-testid], [data-unit]"),
  );
  await captureReferences(page);

  return release;
}

/** Waits until the application shell attached, in the runtime the project names. */
export async function shell(page: Page, info: TestInfo): Promise<void> {
  const readiness = page.locator("setup-readiness");

  await expect(readiness).toHaveAttribute("data-shell-attached", "true");
  await expect(readiness).toHaveAttribute("data-runtime", String(info.project.metadata.runtime));
}

/** Waits until Angular's early event contract listens for body clicks, so it replays the next one. */
export async function clickCaptured(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.acceptanceObservation.registrations.some(
          (item) => item.type === "click" && item.target === "body",
        ),
      ),
    )
    .toBe(true);
}

export interface HeldDependency {
  readonly release: () => void;
  /** Every lazy script requested so far, held or not, from the moment its request starts. */
  readonly started: string[];
  /** The URLs held so far. */
  readonly requests: string[];
}

/**
 * Holds the genuine response of every lazy script containing `marker` until `release`; it never
 * substitutes code, HTML or annotations.
 */
export async function holdDependency(page: Page, marker: string): Promise<HeldDependency> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: string[] = [];
  const requests: string[] = [];

  await page.route("**/*", async (route) => {
    if (
      route.request().resourceType() !== "script" ||
      /\/main(?:-[\w-]+)?\.(?:m?js|ts)$/.test(new URL(route.request().url()).pathname)
    ) {
      await route.fallback();

      return;
    }

    started.push(route.request().url());

    const response = await route.fetch();
    const text = await response.text();

    if (text.includes(marker)) {
      requests.push(route.request().url());
      await gate;
    }

    await route.fulfill({ response });
  });

  return { release, started, requests };
}

/**
 * Opens `url` and runs `server` on the server-rendered page, `act` before the fixture hydrates and
 * `dormant` to check that nothing was applied yet, then lets it hydrate. Under eager hydration the
 * main bundle is held, so Angular's early event contract replays what `act` did. Under incremental
 * hydration the shell runs and the fixture's deferred chunk, the script containing `marker`, is
 * held, so the block's queue replays it; that chunk must not be requested before `act`, so what
 * `act` needs first goes in `server`. `holdMain` holds the main bundle there as well. `clicks` first
 * waits until Angular's event contract captures clicks.
 */
export async function actBeforeHydration(
  page: Page,
  info: TestInfo,
  {
    url,
    marker,
    server,
    clicks = false,
    act,
    dormant,
    holdMain = false,
  }: {
    url: string;
    marker: string;
    server?: () => Promise<void>;
    clicks?: boolean;
    act: () => Promise<void>;
    dormant?: () => Promise<void>;
    holdMain?: boolean;
  },
): Promise<void> {
  const release = await bootstrapHeld(page, url, info);
  let lazy: HeldDependency | undefined;

  try {
    await server?.();

    if (info.project.metadata.hydration === "incremental" && !holdMain) {
      lazy = await holdDependency(page, marker);
      release();
      await shell(page, info);
    }

    if (clicks) {
      await clickCaptured(page);
    }

    const early = new Set(lazy?.started);

    await act();

    if (lazy !== undefined) {
      await expect.poll(() => lazy?.requests.length).toBeGreaterThan(0);
      expect(
        lazy.requests.filter((request) => early.has(request)),
        "the block's chunk was requested before the input",
      ).toEqual([]);
    }

    await dormant?.();
  } finally {
    release();
    lazy?.release();
  }

  await shell(page, info);
}

/**
 * Loads `url` with bootstrap held and runs `before` while its fixture `host` is still the server's:
 * under eager hydration before the application bootstraps, under incremental hydration once the
 * shell attached with the fixture's block still dehydrated, so `before` is what hydrates it. Then
 * lets hydration finish without the attach click.
 *
 * With `holdChunks`, incremental hydration's script requests after the shell attached are held
 * until `before` has run, so what it does lands before the block hydrates. None may come before it:
 * `before` alone requests the block.
 */
export async function hydrateAfter(
  page: Page,
  info: TestInfo,
  before: () => Promise<void>,
  { url, host, holdChunks = false }: { url: string; host: string; holdChunks?: boolean },
): Promise<void> {
  const incremental = info.project.metadata.hydration === "incremental";
  const element = page.locator(host);
  const release = await bootstrapHeld(page, url, info);
  let releaseChunks = (): void => {};
  let chunkHeld = false;

  try {
    if (incremental) {
      release();
      await shell(page, info);

      if (holdChunks) {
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
    }

    await expect(element).not.toHaveAttribute("data-client-rendered", /.*/);
    expect(chunkHeld, "a chunk was requested before the input").toBe(false);
    await before();

    if (incremental && holdChunks) {
      await expect.poll(() => chunkHeld, "the input requested the block's chunk").toBe(true);
      await expect(element).not.toHaveAttribute("data-client-rendered", /.*/);
    }
  } finally {
    releaseChunks();
    release();
  }

  await shell(page, info);
  await expect(element).toHaveAttribute("data-client-rendered", "true");
}

/**
 * Opens a fixture route and attaches it. `server` runs against the server-rendered HTML, before
 * the application bootstraps.
 */
export async function fixture(
  page: Page,
  name: string,
  testInfo: TestInfo,
  server?: () => Promise<void>,
): Promise<void> {
  const release = await bootstrapHeld(page, `/${name}`, testInfo);

  try {
    if (server !== undefined) {
      await server();
    }
  } finally {
    release();
  }

  await shell(page, testInfo);
  await page.getByTestId("attach-fixture").click();
  await expect(page.getByTestId("fixture-attached")).toHaveText("true");
  await assertReferences(page, testInfo);
  await stopRetentionObservation(page);
}

export async function attachObservation(page: Page, testInfo: TestInfo): Promise<void> {
  const result = await page.evaluate(() => {
    const observation = window.acceptanceObservation;

    return {
      registrations: observation.registrations,
      discoveries: observation.discoveries,
      trust: observation.trust,
      focus: observation.focus,
      geometry: observation.geometry,
      observers: observation.observers.map((record) => ({
        kind: record.kind,
        stack: record.stack,
        targets: record.targets.map((target) => target.getAttribute("data-testid")),
      })),
      frames: observation.frames,
    };
  });

  await attachFile(
    testInfo,
    "native-and-render-observations",
    JSON.stringify(result, null, 2),
    "application/json",
  );
}
