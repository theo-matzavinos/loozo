/**
 * The drivers' side of the hydration oracles: real declarations, route copies and generated
 * records for a chain of `hydration-oracle.ts` levels, a controlled router whose state, events
 * and navigation signals the driver sets, Angular's own injector, TransferState and event
 * classes, and the existing provider. It registers no test, and nothing here predicts a result:
 * models never import it.
 *
 * The controlled router has only what the provider and the active reader read: `events`, `config`,
 * `currentNavigation`, `lastSuccessfulNavigation`, `routerState`, and Angular's own default URL
 * serializer for `parseUrl` and `serializeUrl`. Its route records are plain objects with
 * Angular's field names whose observables are subjects the driver emits on and counts.
 */
import "@angular/compiler";
import { Location } from "@angular/common";
import type { EnvironmentInjector } from "@angular/core";
import {
  APP_INITIALIZER,
  Injector,
  PLATFORM_ID,
  TransferState,
  createEnvironmentInjector,
  isDevMode,
  makeStateKey,
  runInInjectionContext,
  signal,
  ɵINJECTOR_SCOPE as INJECTOR_SCOPE,
  type WritableSignal,
} from "@angular/core";
import type { UrlSegment } from "@angular/router";
import {
  DefaultUrlSerializer,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationSkippedCode,
  NavigationStart,
  Router,
  RoutesRecognized,
  type Event,
  type Navigation,
  type Route,
  type RouterStateSnapshot,
  type UrlTree,
} from "@angular/router";
import { Subject } from "rxjs";
import {
  createRouteFactory,
  defineDestination,
  defineRoute,
  routeOf,
  withFallback,
} from "../_core/src/index.js";
import { callbacks } from "../_generated/src/callbacks.js";
import { provideActiveRouteHydration } from "../_generated/src/hydration.js";
import { nativePath } from "../_generated/src/native-path.js";
import { extension, record } from "../_generated/src/record.js";
import { restoreAngularDevMode } from "./native-oracle.js";
import {
  fallbackValue,
  levelId,
  scripted,
  type Attempt,
  type GuardFailure,
  type Level,
  type TitleKind,
} from "./hydration-oracle.js";

restoreAngularDevMode();

/** The TransferState key the provider uses (SPEC §7 "Hydrated pages" step 1; private, same build). */
export const seedKey = makeStateKey<unknown>("@loozo/angular-router:active-route");

export const serializer = new DefaultUrlSerializer();

/** A resolver key a level declares, by name or as a fresh symbol. */
export type KeyName = string | { readonly symbol: string };

/** What the driver declares for one level beyond its URL shape. */
export interface LevelFacts {
  readonly keys: readonly KeyName[];
  readonly title: TitleKind;
  /** Built by an extension factory, so its record carries the extension stamp. */
  readonly extended?: boolean;
  /** Declares no search keys, not even level 0's `f`. */
  readonly searchless?: boolean;
}

/** The declarations and generated records of one chain. */
export interface Chain {
  readonly destinations: readonly object[];
  readonly routes: readonly object[];
  /** Each level's genuine record, without `loadChildren`; the driver adds tables. */
  readonly configs: readonly Route[];
  /** Each level's resolver keys as the record holds them: strings, or the symbols made. */
  readonly keys: readonly (readonly PropertyKey[])[];
}

interface Stage {
  readonly [step: string]: (...args: unknown[]) => Stage;
}

const looseDestination = defineDestination as unknown as (
  path: string,
  facts: object,
  generated: { id: string },
) => object;
const looseRouteOf = routeOf as unknown as (
  factory: unknown,
  destination: unknown,
  parent?: unknown,
) => Stage;
const looseCallbacks = callbacks as unknown as (route: unknown) => Record<PropertyKey, unknown>;
const looseRecord = record as unknown as (destination: unknown) => Record<PropertyKey, unknown>;
const looseExtension = extension as unknown as (route: unknown) => Record<PropertyKey, unknown>;
const looseNativePath = nativePath as unknown as (destination: unknown) => string;

/** A scripted codec for `key` that logs each parse into `log`. */
export function codec(
  key: string,
  log: string[],
): { parse(raw: string): string; stringify(value: string): string } {
  return {
    parse(raw: string): string {
      log.push(`${key}=${raw}`);

      if (scripted(raw) === "throws") {
        throw new Error(`scripted ${key} failure ${raw}`);
      }

      return `${key}:${raw}`;
    },
    stringify(value: string): string {
      return value.slice(key.length + 1);
    },
  };
}

/** Members an extension gives a handle, and how many times each was built. */
export interface ExtensionLog {
  builds: number;
  readonly injectors: unknown[];
}

/**
 * Declares the chain's destinations and route copies, each below the level before it, and builds
 * each level's genuine record the way generated code does: `nativePath`, `record`, the extension
 * stamp for an extended level, and `callbacks`. With `above`, the first level is declared below
 * that destination and route, and the levels are numbered from its `index`.
 */
export function declareChain(
  levels: readonly Level[],
  facts: readonly LevelFacts[],
  log: string[],
  extensionLog: ExtensionLog,
  prefix = "",
  above?: { readonly destination: object; readonly route: object; readonly index: number },
): Chain {
  const destinations: object[] = [];
  const routes: object[] = [];
  const configs: Route[] = [];
  const keys: PropertyKey[][] = [];
  const factory = createRouteFactory({
    steps: [],
    input: () => ({}),
    handle: (_chain: unknown, injector: unknown) => {
      extensionLog.builds += 1;
      extensionLog.injectors.push(injector);

      return { member: extensionLog.builds };
    },
  } as never);

  levels.forEach((level, position) => {
    const index = (above?.index ?? 0) + position;
    const parent = destinations.at(-1) ?? above?.destination;
    const own: Record<string, unknown> = {};
    const search: Record<string, unknown> = {};

    if (parent) {
      own.parent = parent;
    }

    if (!level.pathless) {
      own.params = { [`p${index}`]: codec(`p${index}`, log) };
    }

    if (!level.pathless && !facts[position].searchless) {
      search[`s${index}`] = codec(`s${index}`, log);
    }

    if (index === 0 && !facts[position].searchless) {
      search.f = withFallback(codec("f", log) as never, fallbackValue as never);
    }

    if (Object.keys(search).length > 0) {
      own.search = search;
    }

    const destination = looseDestination(level.pathless ? "" : `l${index}/$p${index}`, own, {
      id: `${prefix}${levelId(index)}`,
    });
    const resolvers: Record<PropertyKey, unknown> = {};
    const made: PropertyKey[] = [];

    for (const name of facts[position].keys) {
      const key = typeof name === "string" ? name : Symbol(name.symbol);

      resolvers[key] = () => undefined;
      made.push(key);
    }

    let stage = looseRouteOf(
      facts[position].extended ? factory : defineRoute,
      destination,
      routes.at(-1) ?? above?.route,
    );

    if (made.length > 0) {
      stage = stage.resolve(resolvers);
    }

    if (facts[position].title === "static") {
      stage = stage.title(`static title ${index}`);
    } else if (facts[position].title === "dynamic") {
      stage = stage.title(() => `dynamic title ${index}`);
    }

    const config: Record<PropertyKey, unknown> = {
      path: looseNativePath(destination),
      ...looseRecord(destination),
      ...(facts[position].extended ? looseExtension(stage) : {}),
      ...looseCallbacks(stage),
    };

    destinations.push(destination);
    routes.push(stage);
    configs.push(config as Route);
    keys.push(made);
  });

  return { destinations, routes, configs, keys };
}

/** A plain stand-in for an ActivatedRouteSnapshot, with the fields the readers use. */
export interface Snapshot {
  readonly routeConfig: Route | null;
  readonly url: UrlSegment[];
  readonly params: Record<string, string>;
  readonly firstChild: Snapshot | null;
  readonly queryParams: UrlTree["queryParams"];
  readonly fragment: string | null;
  readonly queryParamMap: UrlTree["queryParamMap"];
  readonly data: Record<PropertyKey, unknown>;
  readonly title: string | undefined;
  readonly outlet: string;
  readonly children: Snapshot[];
  readonly pathFromRoot: Snapshot[];
}

/** A plain stand-in for an ActivatedRoute whose observables are subjects the driver counts. */
export interface Activated {
  readonly routeConfig: Route | null;
  snapshot: Snapshot;
  readonly outlet: string;
  readonly children: Activated[];
  readonly queryParams: Subject<unknown>;
  readonly fragment: Subject<unknown>;
  readonly params: Subject<unknown>;
  readonly url: Subject<unknown>;
  readonly data: Subject<unknown>;
  pathFromRoot: Activated[];
}

/** One node of a router state the driver installs: its record, segments, data and title. */
export interface StateNode {
  readonly config: Route | null;
  readonly segments: number;
  readonly data: Record<PropertyKey, unknown>;
  readonly title: string | undefined;
  /** Reuse this ActivatedRoute instead of a new one (a kept record). */
  readonly reuse?: Activated;
}

export function newActivated(config: Route | null, snapshot: Snapshot): Activated {
  return {
    routeConfig: config,
    snapshot,
    outlet: "primary",
    children: [],
    queryParams: new Subject(),
    fragment: new Subject(),
    params: new Subject(),
    url: new Subject(),
    data: new Subject(),
    pathFromRoot: [],
  };
}

/** The observers subscribed to a record's five observables. */
export function recordObservers(activated: Activated): number {
  return [
    activated.queryParams,
    activated.fragment,
    activated.params,
    activated.url,
    activated.data,
  ]
    .map((subject) => subject.observers.length)
    .reduce((sum, count) => sum + count, 0);
}

type RouterState = ControlledRouter["routerState"]["snapshot"];

/** The controlled router. */
export interface ControlledRouter {
  readonly events: Subject<Event>;
  config: Route[];
  readonly currentNavigation: WritableSignal<{ readonly id: number; finalUrl?: UrlTree } | null>;
  readonly lastSuccessfulNavigation: WritableSignal<{
    readonly id: number;
    readonly finalUrl?: UrlTree;
  } | null>;
  routerState: { root: Activated; snapshot: { url: string; root: Snapshot } };
  parseUrl(url: string): UrlTree;
  serializeUrl(tree: UrlTree): string;
}

export function controlledRouter(): ControlledRouter {
  const snapshot: Snapshot = {
    routeConfig: null,
    url: [],
    params: {},
    get firstChild() {
      return this.children[0] ?? null;
    },
    queryParams: {},
    fragment: null,
    queryParamMap: serializer.parse("/").queryParamMap,
    data: {},
    title: undefined,
    outlet: "primary",
    children: [],
    pathFromRoot: [],
  };

  snapshot.pathFromRoot.push(snapshot);

  return {
    events: new Subject<Event>(),
    config: [],
    currentNavigation: signal(null),
    lastSuccessfulNavigation: signal(null),
    // Angular's initial state: one root record, the URL "".
    routerState: { root: newActivated(null, snapshot), snapshot: { url: "", root: snapshot } },
    parseUrl: (url) => serializer.parse(url),
    serializeUrl: (tree) => serializer.serialize(tree),
  };
}

/**
 * Installs a router state for `url`: an Angular root record, then `nodes` down the primary
 * outlet, each taking its segments from the URL's primary segments in order, and a named-outlet
 * child of the root when `side` is given. Returns the primary records, root first. A reused
 * record gets the new snapshot, as Angular advances a kept ActivatedRoute.
 */
export function installState(
  router: ControlledRouter,
  url: string,
  nodes: readonly StateNode[],
  side?: StateNode,
  beforeActivation?: (target: RouterState) => void,
): Activated[] {
  const tree = serializer.parse(url);
  const segments = primarySegments(tree);
  const records: Activated[] = [];
  const snapshots: Snapshot[] = [];
  let consumed = 0;

  const path: StateNode[] = [{ config: null, segments: 0, data: {}, title: undefined }, ...nodes];
  for (const node of path) {
    const snapshot: Snapshot = {
      routeConfig: node.config,
      url: segments.slice(consumed, consumed + node.segments),
      params: {},
      get firstChild() {
        return this.children[0] ?? null;
      },
      queryParams: tree.queryParams,
      fragment: tree.fragment,
      queryParamMap: tree.queryParamMap,
      data: {},
      title: undefined,
      outlet: "primary",
      children: [],
      pathFromRoot: [...snapshots],
    };

    consumed += node.segments;
    snapshot.pathFromRoot.push(snapshot);

    snapshots.at(-1)?.children.push(snapshot);
    snapshots.push(snapshot);
  }

  if (side) {
    const snapshot: Snapshot = {
      routeConfig: side.config,
      // Transfer gives the root sibling its own group. Handover also installs pathless siblings.
      url: tree.root.children.side?.segments ?? [],
      params: {},
      get firstChild() {
        return this.children[0] ?? null;
      },
      queryParams: tree.queryParams,
      fragment: tree.fragment,
      queryParamMap: tree.queryParamMap,
      data: side.data,
      title: side.title,
      outlet: "side",
      children: [],
      pathFromRoot: [snapshots[0]],
    };

    snapshot.pathFromRoot.push(snapshot);

    // A named outlet listed first: a reader must still walk the primary child.
    snapshots[0].children.unshift(snapshot);
  }

  // Recognition exposes the attempted tree before resolution or advancement of live records.
  const target = { url, root: snapshots[0] };
  beforeActivation?.(target);

  for (const [index, node] of path.entries()) {
    const snapshot = snapshots[index];
    Object.assign(snapshot, { data: node.data, title: node.title });
    let activated = node.reuse;

    if (activated) {
      activated.snapshot = snapshot;
      activated.children.length = 0;
    } else {
      activated = newActivated(node.config, snapshot);
    }

    activated.pathFromRoot = [...records, activated];

    const parent = records.at(-1);

    if (parent) {
      parent.children.push(activated);
    }

    records.push(activated);
  }

  if (side) {
    const branch = { ...newActivated(side.config, target.root.children[0]), outlet: "side" };
    records[0].children.unshift(branch);
  }
  router.routerState = { root: records[0], snapshot: target };

  return records;
}

/** The URL tree's primary segments, every level of primary groups in order. */
export function primarySegments(tree: UrlTree): UrlSegment[] {
  const segments: UrlSegment[] = [];

  for (let group = tree.root.children.primary; group; group = group.children.primary) {
    segments.push(...group.segments);
  }

  return segments;
}

/** A segment as the path text it was spelled from, its matrix params included. */
export function segmentText(segment: UrlSegment): string {
  return serializer.serialize(serializer.parse(`/${segment.toString()}`)).slice(1);
}

/** The navigation outcomes and other events a history can deliver, as Angular's own classes. */
export type EventKind =
  | "start"
  | "redirect"
  | "supersede"
  | "canLoad"
  | "reject"
  | "noData"
  | "abort"
  | "skip"
  | "sameUrlSkip"
  | "error";

/** Recognition builds the attempted primary branch without activating it on the live router. */
export function guardTarget(
  url: string,
  page: string,
  levels: readonly Pick<Level, "wrapper" | "pathless">[],
  config: (depth: number) => Route,
  tail = 0,
) {
  const target = controlledRouter();
  const nodes: StateNode[] = [];
  const add = (route: Route, segments: number) => {
    nodes.push({ config: route, segments, data: {}, title: undefined });
  };

  if (url !== page) {
    add({ path: "attempt" }, 1);
    installState(target, url, nodes);

    return target.routerState.snapshot;
  }

  levels.forEach((level, depth) => {
    if (level.wrapper !== "none") {
      const path = level.wrapper === "segment" ? `w${depth}` : "";
      add({ path }, path ? 1 : 0);
    }
    add(config(depth), level.pathless ? 0 : 2);
  });
  for (let i = 0; i < tail; i += 1) {
    add({ path: `t${i}` }, 1);
  }
  installState(target, url, nodes);

  return target.routerState.snapshot;
}

/** The URL strategy extracts the whole URL. Angular copies just one level of history,
 * including for a skip nested inside delivery of the preceding success. */
function request(router: ControlledRouter, id: number, url: string, afterRedirect: boolean) {
  const initialUrl = router.parseUrl(url);
  const previous = router.lastSuccessfulNavigation();
  // A guard returning a UrlTree schedules a continuation with the replacement decision.
  // A superseding navigateByUrl call starts with its own defaults.
  const extras: Navigation["extras"] = afterRedirect
    ? {
        scroll: undefined,
        focusReset: undefined,
        browserUrl: undefined,
        info: undefined,
        skipLocationChange: false,
        replaceUrl: false,
      }
    : { skipLocationChange: false };
  const request: Pick<Navigation, "id" | "trigger" | "extras" | "initialUrl" | "extractedUrl"> = {
    id,
    trigger: "imperative",
    extras,
    initialUrl,
    extractedUrl: initialUrl,
  };
  const navigation = {
    ...request,
    previousNavigation: previous === null ? null : { ...previous, previousNavigation: null },
  };

  router.currentNavigation.set(navigation);
}

/** Angular exposes the same object at start, recognition and success. */
export function startNavigation(
  router: ControlledRouter,
  id: number,
  url: string,
  afterRedirect = false,
): void {
  request(router, id, url, afterRedirect);
  router.events.next(navigationEvent("start", id, url));
}

export function recognizeNavigation(
  router: ControlledRouter,
  initialUrl: string,
  target: RouterState,
) {
  const navigation = router.currentNavigation()!;
  navigation.finalUrl = router.parseUrl(target.url);
  router.events.next(
    new RoutesRecognized(navigation.id, initialUrl, target.url, target as RouterStateSnapshot),
  );
}

/** A skip has its own current navigation but no start. An early outcome (canMatch,
 * canLoad or an interrupted load) precedes both the final URL and the target snapshot. */
export function deliverOutcome(
  router: ControlledRouter,
  kind: Exclude<EventKind, "start" | "sameUrlSkip">,
  id: number,
  attempt: Attempt,
  beforeRecognition: boolean,
  target: () => RouterState,
  recognized: () => void,
  afterRedirect = false,
): void {
  const url = attempt.initialUrl;
  let attempted: RouterState | undefined;
  if (kind === "skip") {
    request(router, id, url, afterRedirect);
  } else if (kind !== "canLoad" && !beforeRecognition) {
    attempted = target();
    recognizeNavigation(router, url, attempted);
    recognized();
  }

  router.events.next(navigationEvent(kind, id, url, attempted, attempt.failure));
  router.currentNavigation.set(null);
}

export function skipCommittedUrl(router: ControlledRouter, id: number, afterRedirect = false) {
  const url = router.routerState.snapshot.url;
  request(router, id, url, afterRedirect);
  router.events.next(navigationEvent("sameUrlSkip", id, url));
  router.currentNavigation.set(null);
}

export function endNavigation(
  router: ControlledRouter,
  id: number,
  initialUrl: string,
  finalUrl: string,
) {
  router.events.next(new NavigationEnd(id, initialUrl, finalUrl));
  router.currentNavigation.set(null);
}

/** Angular's event of that kind for navigation `id`. */
export function navigationEvent(
  kind: EventKind,
  id: number,
  url: string,
  target?: ControlledRouter["routerState"]["snapshot"],
  failure: GuardFailure = "Error",
): Event {
  // Preserve empty versus populated reasons only. The outcome model never reads the prose.
  switch (kind) {
    case "start":
      return new NavigationStart(id, url);
    case "redirect":
      return new NavigationCancel(id, url, "redirect", NavigationCancellationCode.Redirect);
    case "supersede":
      return new NavigationCancel(
        id,
        url,
        isDevMode() ? "superseded" : "",
        NavigationCancellationCode.SupersededByNewNavigation,
      );
    case "canLoad":
      return new NavigationCancel(id, url, "canLoad", NavigationCancellationCode.GuardRejected);
    case "reject":
      return new NavigationCancel(id, url, "", NavigationCancellationCode.GuardRejected);
    case "noData":
      return new NavigationCancel(
        id,
        url,
        isDevMode() ? "no data" : "",
        NavigationCancellationCode.NoDataFromResolver,
      );
    case "abort":
      return new NavigationCancel(id, url, "aborted", NavigationCancellationCode.Aborted);
    case "skip":
      return new NavigationSkipped(
        id,
        url,
        isDevMode() ? "URL handling strategy" : "",
        NavigationSkippedCode.IgnoredByUrlHandlingStrategy,
      );
    case "sameUrlSkip":
      return new NavigationSkipped(
        id,
        url,
        isDevMode() ? "same URL" : "",
        NavigationSkippedCode.IgnoredSameUrlNavigation,
      );
    case "error": {
      let cause: unknown = new Error("navigation failed");
      if (failure === "object") {
        cause = { kind: "unavailable" };
      } else if (failure === "zero") {
        cause = 0;
      }
      return new NavigationError(id, url, cause, target as RouterStateSnapshot | undefined);
    }
  }
}

/** A controlled Location: the browser URL the driver sets, and no URL change events. */
export interface ControlledLocation {
  value: string;
  path(includeHash: boolean): string;
  onUrlChange(listener: () => void): () => void;
}

export function controlledLocation(value: string): ControlledLocation {
  return {
    value,
    path(includeHash) {
      if (!includeHash) {
        throw new Error("The provider reads the browser URL with its fragment");
      }

      return this.value;
    },
    onUrlChange: () => () => undefined,
  };
}

/** One application: its environment injector over the provider, its TransferState and initializers. */
export interface Application {
  readonly injector: EnvironmentInjector;
  readonly transfer: TransferState;
  /** Runs every app initializer in the injector's context and waits for all of them. */
  start(): Promise<void>;
}

/**
 * Creates the application's environment injector with the existing provider, which runs its
 * environment initializer, as Angular's bootstrap does, before any app initializer. Without
 * `provider`, the application doesn't install it.
 */
export function application(
  platform: "server" | "browser",
  router: ControlledRouter,
  location: ControlledLocation,
  transfer: TransferState,
  provider = true,
): Application {
  const injector = createEnvironmentInjector(
    [
      { provide: PLATFORM_ID, useValue: platform },
      { provide: Router, useValue: router },
      { provide: TransferState, useValue: transfer },
      { provide: Location, useValue: location },
      { provide: INJECTOR_SCOPE, useValue: "root" },
      ...(provider ? [provideActiveRouteHydration()] : []),
    ],
    Injector.NULL as EnvironmentInjector,
  );

  return {
    injector,
    transfer,
    async start() {
      const jobs = injector.get(APP_INITIALIZER, []) as readonly (() => unknown)[];

      await Promise.all(jobs.map((job) => runInInjectionContext(injector, job)));
    },
  };
}

/** Scope Angular's mode and all warnings to one history, including provider creation and teardown. */
export function captureWarnings(production: boolean) {
  const scope = globalThis as { ngDevMode?: unknown };
  const mode = Object.getOwnPropertyDescriptor(scope, "ngDevMode");
  const original = console.warn;
  const warnings: string[] = [];

  // Angular's injector reads ngDevMode directly, even when the caller had no global.
  if (production) {
    scope.ngDevMode = false;
  } else if (!scope.ngDevMode) {
    scope.ngDevMode = {};
  }
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };

  return {
    warnings,
    [Symbol.dispose]() {
      console.warn = original;
      if (mode) {
        Object.defineProperty(scope, "ngDevMode", mode);
      } else {
        delete scope.ngDevMode;
      }
    },
  };
}
