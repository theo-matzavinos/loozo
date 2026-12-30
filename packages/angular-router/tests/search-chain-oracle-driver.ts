/**
 * The driver of the remembered-search navigation oracles: the real `provideSearchStorage`,
 * `currentSearchRestore` and generated records with their restore gates, Angular's injector,
 * `ErrorHandler` token, event classes and URL serializer, a controlled router and an instrumented
 * storage adapter. It registers no test, and nothing here predicts a result: the model never
 * imports it.
 *
 * The controlled router has what the store, the gate and the committed-tree check read: `events`,
 * `currentNavigation` (with each navigation's `extras.state`), `lastSuccessfulNavigation`,
 * `routerState` and Angular's own `parseUrl` and `serializeUrl`. The driver plays Angular's part
 * in each history: it starts every attempt, calls the gates of every primary record during the
 * resolve phase, continues a `RedirectCommand` with its URL, fails a navigation whose gate throws,
 * and delivers the outcome the plan names, as Angular 22.3 orders them (SPEC §7 "Restore").
 */
import "@angular/compiler";
import {
  ErrorHandler,
  Injector,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
  type EnvironmentInjector,
  type EnvironmentProviders,
} from "@angular/core";
import {
  DefaultUrlSerializer,
  GuardsCheckStart,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationSkippedCode,
  NavigationStart,
  RedirectCommand,
  ResolveStart,
  RoutesRecognized,
  Router,
  type Event,
  type Route,
  type UrlTree,
} from "@angular/router";
import { Subject, config as rxjs } from "rxjs";
import {
  arrayParam,
  defineDestination,
  defineRoute,
  numberParam,
  remembered,
  routeOf,
  withFallback,
} from "../_core/src/index.js";
import { callbacks } from "../_generated/src/callbacks.js";
import { nativePath } from "../_generated/src/native-path.js";
import { record } from "../_generated/src/record.js";
import { currentSearchRestore, provideSearchStorage } from "../_generated/src/search-store.js";
import {
  angularDevMode,
  errorClass,
  judged,
  namesRecord,
  restoreAngularDevMode,
  type Observe,
  type Subject as ProductionSubject,
} from "./native-oracle.js";
import {
  bareUrl,
  checkpointOf,
  failNavigation,
  interruptNavigation,
  queryOf,
  storedTexts,
  urlOf,
  visitNavigation,
  type EndVariant,
  type Fault,
  type GateResult,
  type History,
  type Interrupt,
  type Key,
  type Listener,
  type Navigation,
  type Outcome,
  type Page,
  type StepKind,
  type StorageId,
  type ViewDescription,
} from "./search-chain-oracle.js";

restoreAngularDevMode();

const serializer = new DefaultUrlSerializer();

const looseDestination = defineDestination as unknown as (
  path: string,
  facts: object,
  id: string,
) => object;
const looseRouteOf = routeOf as unknown as (
  factory: unknown,
  destination: unknown,
  parent?: unknown,
) => object;
const looseCallbacks = callbacks as unknown as (route: unknown) => Record<PropertyKey, unknown>;
const looseRecord = record as unknown as (destination: unknown) => Record<PropertyKey, unknown>;
const looseNativePath = nativePath as unknown as (destination: unknown) => string;

/** A plain stand-in for an ActivatedRouteSnapshot with what the store and the gate read. */
interface Snapshot {
  readonly routeConfig: Route | null;
  readonly outlet: string;
  readonly children: Snapshot[];
  readonly queryParamMap: UrlTree["queryParamMap"];
}

/** A plain stand-in for an ActivatedRoute: its snapshot and children. */
interface Activated {
  snapshot: Snapshot;
  readonly outlet: string;
  readonly children: Activated[];
}

/** Angular's Navigation, as the store reads it: the same object is current and, once it succeeds, last successful. */
interface ControlledNavigation {
  readonly id: number;
  readonly extras: { readonly state: object };
  finalUrl?: UrlTree;
}

interface ControlledRouter {
  readonly events: Subject<Event>;
  readonly currentNavigation: ReturnType<typeof signal<ControlledNavigation | null>>;
  readonly lastSuccessfulNavigation: ReturnType<typeof signal<ControlledNavigation | null>>;
  routerState: { root: Activated; snapshot: { url: string; root: Snapshot } };
  parseUrl(url: string): UrlTree;
  serializeUrl(tree: UrlTree): string;
}

/**
 * A codec for `key` whose stringify follows the plan's script (see `search-chain-oracle.ts`):
 * every error it throws is scripted and remembered, so a report can be matched by identity.
 */
function scriptedCodec(
  key: Key,
  number: boolean,
  subject: ProductionSubject,
  thrown: Map<unknown, string>,
) {
  return {
    parse: subject.fixture((raw: string): unknown => {
      if (!number) {
        return raw;
      }

      // numberParam rejects invalid text by throwing: the product input the plan chose.
      try {
        return numberParam.parse(raw);
      } catch (error) {
        throw subject.scripted(error);
      }
    }),
    stringify: subject.fixture((value: unknown): string => {
      if (value === "!throw" || value === 901) {
        const error = subject.scripted(new Error(`scripted ${key} stringify failure`));

        thrown.set(error, `stringify ${key}`);
        throw error;
      }

      if (value === "!number" || value === 902) {
        return 7 as unknown as string;
      }

      if (value === "!lone" || value === 903) {
        return "\uD800";
      }

      return String(value);
    }),
  };
}

/** The four pages' generated records, primary chain root first. */
function declarePages(
  subject: ProductionSubject,
  thrown: Map<unknown, string>,
): Readonly<Record<Page, readonly Route[]>> {
  const team = looseDestination(
    "team/$t",
    {
      params: { t: numberParam },
      search: { density: remembered(scriptedCodec("density", false, subject, thrown), "density") },
    },
    "team",
  );
  const items = looseDestination(
    "items",
    {
      parent: team,
      search: {
        size: remembered(
          withFallback(scriptedCodec("size", true, subject, thrown) as never, 20 as never),
          "size",
        ),
        tag: remembered(arrayParam(scriptedCodec("tag", false, subject, thrown) as never), "tag"),
      },
    },
    "items",
  );
  const other = looseDestination(
    "else",
    { search: { extra: remembered(scriptedCodec("extra", false, subject, thrown), "other") } },
    "other",
  );
  const outside = looseDestination("outside", {}, "outside");
  const teamRoute = looseRouteOf(defineRoute, team);
  const config = (destination: object, route: object): Route =>
    ({
      path: looseNativePath(destination),
      ...looseRecord(destination),
      ...looseCallbacks(route),
    }) as Route;
  const teamRecord = config(team, teamRoute);

  return {
    team: [teamRecord],
    items: [teamRecord, config(items, looseRouteOf(defineRoute, items, teamRoute))],
    other: [config(other, looseRouteOf(defineRoute, other))],
    outside: [config(outside, looseRouteOf(defineRoute, outside))],
  };
}

/** A router state for `url`: Angular's root record, then `records` down the primary outlet. */
function stateFor(
  url: string,
  records: readonly Route[],
): { root: Activated; snapshot: { url: string; root: Snapshot } } {
  const tree = serializer.parse(url);
  const snapshots: Snapshot[] = [];
  const routes: Activated[] = [];

  for (const config of [null, ...records]) {
    const snapshot: Snapshot = {
      routeConfig: config,
      outlet: "primary",
      children: [],
      queryParamMap: tree.queryParamMap,
    };
    const route: Activated = { snapshot, outlet: "primary", children: [] };

    snapshots.at(-1)?.children.push(snapshot);
    routes.at(-1)?.children.push(route);
    snapshots.push(snapshot);
    routes.push(route);
  }

  return { root: routes[0], snapshot: { url, root: snapshots[0] } };
}

/** Angular's initial state: one root record, the URL "". */
function initialState(): ControlledRouter["routerState"] {
  return stateFor("", []);
}

function restoreEntry(snapshot: Snapshot) {
  const resolvers = (snapshot.routeConfig?.resolve ?? {}) as Record<
    PropertyKey,
    (snapshot: Snapshot, state: object) => unknown
  >;
  return resolvers[Reflect.ownKeys(resolvers)[0]];
}

function describeView(view: unknown): ViewDescription {
  if (view === undefined) {
    return null;
  }

  const fields = view as { readonly originalUrl: unknown };

  return { originalUrl: String(fields.originalUrl), frozen: Object.isFrozen(view) };
}

/**
 * Runs one history. Every observation carries the storage operations and the errors reported to
 * `ErrorHandler` since the previous one, and a step's checkpoint is named like the model's.
 */
export async function driveHistory(
  plan: History,
  observe: Observe,
  subject: ProductionSubject,
): Promise<void> {
  // An error that escapes a router event subscriber reaches RxJS's unhandled-error hook on a
  // later task, never ErrorHandler: it is recorded, so the check can reject it.
  const escaped: unknown[] = [];
  const previousHook = rxjs.onUnhandledError;

  rxjs.onUnhandledError = (error: unknown) => {
    escaped.push(error);
  };

  try {
    await runHistory(plan, observe, subject, escaped);
  } finally {
    rxjs.onUnhandledError = previousHook;
  }
}

async function runHistory(
  plan: History,
  observe: Observe,
  subject: ProductionSubject,
  escaped: readonly unknown[],
): Promise<void> {
  const thrown = new Map<unknown, string>();
  const records = declarePages(subject, thrown);
  const memory = new Map<StorageId, string>();
  let ops: string[] = [];
  let reported: string[] = [];
  let inside: string[] = [];
  // Angular delivers a refusal, empty data or error of a navigation that reenters its cleanup.
  let reentering = false;
  let fault: Fault = "none";
  let factories = 0;

  for (const [id, token] of Object.entries(plan.memory) as [StorageId, string][]) {
    const table: Readonly<Record<string, string>> = storedTexts[id];

    memory.set(id, table[token]);
  }

  // The instrumented adapter: each operation is logged, then a planned fault throws a scripted
  // error before memory changes.
  const operation = (kind: "read" | "write" | "forget", id: string): void => {
    if (fault === `${kind} ${id}`) {
      const error = subject.scripted(new Error(`scripted ${kind} failure ${id}`));

      thrown.set(error, `${kind} ${id}`);
      throw error;
    }
  };
  const adapter = {
    read: subject.fixture((id: string): string | undefined => {
      ops.push(`read ${id}`);
      operation("read", id);

      return memory.get(id as StorageId);
    }),
    write: subject.fixture((id: string, text: string): void => {
      ops.push(`write ${id}=${text}`);
      operation("write", id);
      memory.set(id as StorageId, text);
    }),
    forget: subject.fixture((id: string): void => {
      ops.push(`forget ${id}`);
      reenter(`forget ${id}`);
      operation("forget", id);
      memory.delete(id as StorageId);
    }),
  };

  const label = (error: unknown): string => {
    const known = thrown.get(error);

    if (known !== undefined) {
      return known;
    }

    const keys = ["density", "size", "tag", "other"];
    const named = keys.find((id) => namesRecord(error, id));

    if (errorClass(error) === "Error" && named !== undefined) {
      return `Error naming ${named}`;
    }

    return errorClass(error);
  };

  const router: ControlledRouter = {
    events: new Subject<Event>(),
    currentNavigation: signal<ControlledNavigation | null>(null),
    lastSuccessfulNavigation: signal<ControlledNavigation | null>(null),
    routerState: initialState(),
    parseUrl: (url) => serializer.parse(url),
    serializeUrl: (tree) => serializer.serialize(tree),
  };

  // Angular's own record of where it is, which decides a same-URL skip (router chunk lines
  // 3964-3966, 4184-4191 and 4671-4674): the committed URL tree as a string, and whether any
  // navigation ended or was cancelled other than by a redirect or a newer navigation.
  const initialUrl = serializer.serialize(serializer.parse(""));
  let currentUrlTree = initialUrl;
  let navigated = false;

  if (plan.from !== "initial") {
    const url = bareUrl(plan.from);

    router.routerState = stateFor(url, records[plan.from]);
    currentUrlTree = serializer.serialize(serializer.parse(url));
    navigated = true;
  }

  // `onSameUrlNavigation: 'ignore'`: Angular skips a navigation to the URL it is on, once it has
  // navigated.
  const skips = (url: string): boolean =>
    navigated && serializer.serialize(serializer.parse(url)) === currentUrlTree;

  const provider = () =>
    provideSearchStorage(() => {
      factories += 1;

      return adapter;
    });
  const providers: EnvironmentProviders[] = [];

  if (plan.provider === "one") {
    providers.push(provider());
  } else if (plan.provider === "two") {
    providers.push(provider(), provider());
  }

  const injector: EnvironmentInjector = subject.call(() =>
    createEnvironmentInjector(
      [
        { provide: Router, useValue: router },
        {
          provide: ErrorHandler,
          useValue: {
            handleError: (error: unknown) => {
              reported.push(label(error));
              reenter(`report ${label(error)}`);
            },
          },
        },
        ...providers,
      ],
      Injector.NULL as EnvironmentInjector,
    ),
  );

  let navigationIndex = 0;
  let stepIndex = 0;
  let attempts = 0;
  const views: unknown[] = [];

  const step = (kind: StepKind, value: Record<string, unknown>): void => {
    observe(checkpointOf(navigationIndex, stepIndex, kind), {
      ...value,
      ops,
      reported,
      ...(inside.length > 0 ? { inside } : {}),
    });
    stepIndex += 1;
    ops = [];
    reported = [];
    inside = [];
  };

  const view = (): unknown =>
    subject.call(() => runInInjectionContext(injector, currentSearchRestore));

  // Code inside a failure's cleanup, the adapter's forget or ErrorHandler, reads the retry view
  // and calls its forget() as a navigation error handler would.
  const reenter = (where: string): void => {
    if (!reentering) {
      return;
    }

    const seen = view() as { readonly originalUrl: string; forget(): void } | undefined;

    inside.push(`${where}: ${seen === undefined ? "none" : seen.originalUrl}`);

    if (seen !== undefined) {
      subject.call(() => seen.forget());
    }
  };

  // Delivers a refusal, empty data or error, reentering its cleanup when the plan says so.
  const sendFailure = (event: Event): void => {
    reentering = ongoing.reenter;

    try {
      send(event);
    } finally {
      reentering = false;
    }
  };

  const send = (event: Event): void => {
    if (
      event instanceof NavigationEnd ||
      (event instanceof NavigationCancel &&
        event.code !== NavigationCancellationCode.Redirect &&
        event.code !== NavigationCancellationCode.SupersededByNewNavigation)
    ) {
      navigated = true;
    }

    subject.call(() => router.events.next(event));
  };

  const event = (kind: StepKind): void => {
    step(kind, { view: describeView(view()) });
  };

  // A step that names its navigation: start, end, skip and supersede steps.
  const named = (kind: StepKind, id: number, fields: Record<string, unknown> = {}): void => {
    step(kind, { id, ...fields, view: describeView(view()) });
  };

  const start = (url: string, state: object): number => {
    attempts += 1;
    router.currentNavigation.set({ id: attempts, extras: { state } });
    send(new NavigationStart(attempts, url));
    named("start", attempts);

    return attempts;
  };

  // The resolve phase: every primary record's restore entry in order, as Angular calls the first
  // resolver of each, until one throws. Returns the batch's result and whether every call
  // returned the very same value.
  const gate = (
    page: Page,
    url: string,
    state: object,
  ): { readonly result: GateResult; readonly same: boolean } => {
    const target = stateFor(url, records[page]);
    const results: unknown[] = [];
    let snapshot: Snapshot | undefined = target.snapshot.root.children[0];
    let threw: { readonly error: unknown } | undefined;

    while (snapshot !== undefined && threw === undefined) {
      const entry = restoreEntry(snapshot);
      const current = snapshot;
      const outcome = subject.attempt(() =>
        runInInjectionContext(injector, () => entry(current, { url, root: target.snapshot.root })),
      );

      if ("threw" in outcome) {
        threw = { error: outcome.threw };
      } else {
        results.push(outcome.value);
      }

      snapshot = snapshot.children[0];
    }

    const same = results.every((value) => value === results[0]);

    if (threw !== undefined) {
      return { result: { threw: label(threw.error) }, same };
    }

    const first = results[0];

    if (first instanceof RedirectCommand) {
      return {
        result: {
          redirect: serializer.serialize(first.redirectTo),
          keys: first.redirectTo.queryParamMap.keys,
          params: { ...first.redirectTo.queryParams },
          state: first.navigationBehaviorOptions?.state === state ? "same" : "other",
        },
        same,
      };
    }

    if (first !== true) {
      return { result: { threw: `returned ${typeof first}` }, same };
    }

    return { result: "allow", same };
  };

  const terminal = async (
    kind: "deny" | "empty" | "error" | "abort" | "supersede",
    id: number,
    url: string,
    trailing: Navigation["trailing"] = "none",
  ): Promise<void> => {
    const codes = {
      deny: NavigationCancellationCode.GuardRejected,
      empty: NavigationCancellationCode.NoDataFromResolver,
      abort: NavigationCancellationCode.Aborted,
      supersede: NavigationCancellationCode.SupersededByNewNavigation,
    } as const;
    const outcome = (): Event => {
      if (kind === "error") {
        return new NavigationError(id, url, new Error("navigation failed"));
      }

      return new NavigationCancel(id, url, kind, codes[kind]);
    };
    const interrupt = ongoing.interrupt;

    if (interrupt.kind === "fail" && kind !== "abort" && kind !== "supersede" && !failFired) {
      failFired = true;
      await failing(kind, id, url, outcome, interrupt);

      return;
    }

    if (kind === "abort" || kind === "supersede") {
      send(outcome());
    } else {
      sendFailure(outcome());
    }

    router.currentNavigation.set(null);

    if (kind === "supersede") {
      named(kind, id);
    } else {
      event(kind);
    }

    if (trailing !== "none") {
      const other = trailing === "older" ? 0 : 1_000_000;

      send(new NavigationError(other, "/other", new Error("other failure")));
      event("trailing");
    }
  };

  const redirectCancel = (id: number, url: string): void => {
    send(new NavigationCancel(id, url, "redirect", NavigationCancellationCode.Redirect));
    event("redirect");
  };

  // Angular installs the router state, then delivers NavigationEnd while the navigation is both
  // current and last successful. The variants change one of those facts.
  const end = (page: Page, id: number, url: string, variant: EndVariant): void => {
    const committed = stateFor(url, records[page]);
    const current = router.currentNavigation()!;
    const finalUrl = serializer.parse(url);

    current.finalUrl = finalUrl;
    router.routerState = committed;
    currentUrlTree = serializer.serialize(finalUrl);
    router.lastSuccessfulNavigation.set(current);

    if (variant === "no success") {
      router.lastSuccessfulNavigation.set(null);
    }

    if (variant === "wrong id") {
      router.lastSuccessfulNavigation.set({ id: id + 1000, extras: current.extras, finalUrl });
    }

    // A newer navigation is current while this one's NavigationEnd is delivered.
    if (variant === "replaced" || variant === "reentered") {
      router.currentNavigation.set({ id: 0, extras: { state: {} } });
    }

    if (variant === "replaced") {
      router.routerState = { ...committed, snapshot: { ...committed.snapshot, url: "/replaced" } };
    }

    if (variant === "advanced") {
      const leaf = committed.root.children[0];

      leaf.snapshot = { ...leaf.snapshot };
    }

    send(new NavigationEnd(id, url, url));
    named("end", id);

    if (variant === "twice") {
      send(new NavigationEnd(id, url, url));
      named("end", id);
    }

    router.currentNavigation.set(null);
  };

  let ongoing: Navigation = visitNavigation;
  let failFired = false;

  // Angular's recognize step awaits a promise after every NavigationStart, so the microtasks
  // queued while a start was delivered run before that navigation's next event.
  const hop = (): Promise<void> => Promise.resolve();

  /**
   * A subscriber navigates while Angular delivers this chain's first refusal, empty data or error
   * (see `Interrupt`). A late listener's store receives the failure first; a refusal or empty data
   * is then cancelled again as superseded; then the newer navigation starts, or Angular skips it
   * when its URL is the committed one, and a nested listener starts one more during that start,
   * or Angular skips that one when its URL is the committed one, which still supersedes the newer
   * navigation. An early listener's store receives the failure last, while the navigation that
   * runs, or none, is current. Then that navigation goes on.
   */
  const failing = async (
    kind: "deny" | "empty" | "error",
    id: number,
    url: string,
    outcome: () => Event,
    interrupt: Extract<Interrupt, { readonly kind: "fail" }>,
  ): Promise<void> => {
    const newer = failNavigation(interrupt);
    const newerUrl = urlOf(newer, queryOf(newer));
    const fail = (): void => {
      sendFailure(outcome());
      named(kind, id);
    };

    if (interrupt.listener === "late") {
      fail();
    }

    if (kind !== "error") {
      send(
        new NavigationCancel(
          id,
          url,
          "superseded",
          NavigationCancellationCode.SupersededByNewNavigation,
        ),
      );
      named("supersede", id);
    }

    let running:
      | {
          readonly navigation: Navigation;
          readonly url: string;
          readonly state: object;
          readonly id: number;
        }
      | undefined;

    if (skips(newerUrl)) {
      attempts += 1;
      router.currentNavigation.set({ id: attempts, extras: { state: {} } });
      send(
        new NavigationSkipped(
          attempts,
          newerUrl,
          "skipped",
          NavigationSkippedCode.IgnoredSameUrlNavigation,
        ),
      );
      named("skip", attempts);
      router.currentNavigation.set(null);
    } else if (interrupt.nested === "none") {
      const state = {};

      running = { navigation: newer, url: newerUrl, state, id: start(newerUrl, state) };
    } else {
      const nested = interruptNavigation(interrupt);
      const nestedUrl = urlOf(nested, queryOf(nested));
      const state = {};
      let displaced: number;

      if (interrupt.nested === "late") {
        displaced = start(newerUrl, {});
      } else {
        attempts += 1;
        displaced = attempts;
        router.currentNavigation.set({ id: displaced, extras: { state: {} } });
      }

      if (skips(nestedUrl)) {
        // Angular skips the nested request and clears the current navigation; the newer one's
        // start, for an early nested listener, and its supersede cancellation follow with none.
        attempts += 1;
        router.currentNavigation.set({ id: attempts, extras: { state: {} } });
        send(
          new NavigationSkipped(
            attempts,
            nestedUrl,
            "skipped",
            NavigationSkippedCode.IgnoredSameUrlNavigation,
          ),
        );
        named("skip", attempts);
        router.currentNavigation.set(null);
      } else {
        running = { navigation: nested, url: nestedUrl, state, id: start(nestedUrl, state) };
      }

      if (interrupt.nested === "early") {
        send(new NavigationStart(displaced, newerUrl));
        named("start", displaced);
      }

      send(
        new NavigationCancel(
          displaced,
          newerUrl,
          "superseded",
          NavigationCancellationCode.SupersededByNewNavigation,
        ),
      );
      named("supersede", displaced);
    }

    if (interrupt.listener === "early") {
      fail();
    }

    if (running !== undefined) {
      await proceed(
        running.navigation,
        running.url,
        running.navigation.outcome,
        false,
        false,
        running.state,
        0,
        running.id,
      );
    }
  };

  /**
   * Angular starts this attempt and a subscriber navigates during its NavigationStart: to
   * `newerUrl`, or, when Angular skips it, to the URL it is on. A late listener's store received
   * this attempt's start already. An early listener's store receives the newer navigation's start
   * or skip first, then this attempt's start, while the newer navigation, or none, is current.
   * Then this attempt's supersede cancellation, and the newer navigation runs.
   */
  const interrupted = async (
    url: string,
    state: object,
    listener: Listener,
    newer: { readonly navigation: Navigation; readonly url: string } | undefined,
    skippedUrl: string,
  ): Promise<void> => {
    let id: number;

    if (listener === "late") {
      id = start(url, state);
    } else {
      attempts += 1;
      id = attempts;
      router.currentNavigation.set({ id, extras: { state } });
    }

    const newerState = {};
    let newerId = 0;

    if (newer === undefined) {
      // Angular skips the newer navigation while it is current, then clears the current one.
      attempts += 1;
      router.currentNavigation.set({ id: attempts, extras: { state: {} } });
      send(
        new NavigationSkipped(
          attempts,
          skippedUrl,
          "skipped",
          NavigationSkippedCode.IgnoredSameUrlNavigation,
        ),
      );
      named("skip", attempts);
      router.currentNavigation.set(null);
    } else {
      newerId = start(newer.url, newerState);
    }

    if (listener === "early") {
      send(new NavigationStart(id, url));
      named("start", id);
    }

    const cancel = new NavigationCancel(
      id,
      url,
      "superseded",
      NavigationCancellationCode.SupersededByNewNavigation,
    );

    if (newer === undefined) {
      // A subscriber ahead of the store reads the view as this cancellation arrives: no
      // navigation is current.
      const before = describeView(view());

      send(cancel);
      named("supersede", id, { before });

      return;
    }

    send(cancel);
    named("supersede", id);
    await proceed(
      newer.navigation,
      newer.url,
      newer.navigation.outcome,
      false,
      false,
      newerState,
      0,
      newerId,
    );
  };

  const attempt = async (
    target: Navigation,
    url: string,
    outcome: Outcome,
    restoredAttempt: boolean,
    own: boolean,
    state: object,
    hops = 0,
    retrying = false,
  ): Promise<void> => {
    const interrupt = ongoing.interrupt;
    const at = retrying ? "retry" : own ? (restoredAttempt ? "restored" : "first") : undefined;

    if (interrupt.kind === "start" && interrupt.attempt === at) {
      const navigation = interruptNavigation(interrupt);
      const newerUrl = urlOf(navigation, queryOf(navigation));

      await interrupted(
        url,
        state,
        interrupt.listener,
        skips(newerUrl) ? undefined : { navigation, url: newerUrl },
        newerUrl,
      );

      return;
    }

    // The same to the URL Angular is on, once that is a page's: before, it is Angular's initial
    // URL, which no page here has, and the interrupt doesn't fire.
    if (
      own &&
      restoredAttempt &&
      interrupt.kind === "skip" &&
      interrupt.at === "start" &&
      currentUrlTree !== initialUrl
    ) {
      if (!skips(currentUrlTree)) {
        throw new Error("Angular skips a navigation to the committed URL once it has navigated");
      }

      await interrupted(url, state, interrupt.listener, undefined, currentUrlTree);

      return;
    }

    const id = start(url, state);

    // Controlled only: Angular never delivers a NavigationSkipped after that id's start.
    if (own && restoredAttempt && interrupt.kind === "own skip") {
      send(
        new NavigationSkipped(id, url, "skipped", NavigationSkippedCode.IgnoredSameUrlNavigation),
      );
      router.currentNavigation.set(null);
      named("skip", id);

      return;
    }

    await proceed(target, url, outcome, restoredAttempt, own, state, hops, id);
  };

  // The rest of an attempt after its start: Angular's events up to the resolve phase, the gate,
  // then the outcome.
  const proceed = async (
    target: Navigation,
    url: string,
    outcome: Outcome,
    restoredAttempt: boolean,
    own: boolean,
    state: object,
    hops: number,
    id: number,
  ): Promise<void> => {
    await hop();

    // Angular's events between the start and the resolve phase reach the store too; it ignores
    // them. Their router state snapshot isn't read.
    const snapshot = undefined as never;

    send(new RoutesRecognized(id, url, url, snapshot));
    send(new GuardsCheckStart(id, url, url, snapshot));
    const gated = records[target.page].some((config) => config.resolve !== undefined);
    const when = "when" in outcome ? outcome.when : "resolved";
    const beforeGate =
      (when === "first" && !restoredAttempt) || (when === "restored" && restoredAttempt);

    if (!beforeGate && gated) {
      send(new ResolveStart(id, url, url, snapshot));

      const { result, same } = gate(target.page, url, state);

      step("gate", { result, same });

      if (typeof result === "object" && "threw" in result) {
        await terminal("error", id, url);

        return;
      }

      if (typeof result === "object") {
        redirectCancel(id, url);

        // A lawful navigation restores once; a gate that keeps redirecting would loop forever,
        // so the driver stops following it after two hops and the steps differ from the model's.
        if (hops < 2) {
          await attempt(target, result.redirect, outcome, true, own, state, hops + 1);
        }

        return;
      }
    }

    let effective = outcome;

    if (when === "restored" && !restoredAttempt) {
      effective = { kind: "end", variant: "once" };
    }

    if (own && ongoing.peek) {
      const seen = view();

      if (seen !== undefined) {
        views.push(seen);
      }

      step("peek", { view: describeView(seen) });
    }

    if (own && ongoing.late) {
      send(new NavigationError(id - 1, url, new Error("late failure")));
      event("late");
    }

    const interrupt = ongoing.interrupt;
    const endInterrupt =
      interrupt.kind === "end" || (interrupt.kind === "skip" && interrupt.at === "end");

    if (own && endInterrupt && effective.kind === "end" && effective.variant === "once") {
      // Angular installs this navigation's state; a subscriber ahead of the store navigates
      // during this NavigationEnd, after Angular's own subscriber marked it navigated.
      const current = router.currentNavigation()!;

      current.finalUrl = serializer.parse(url);
      router.routerState = stateFor(url, records[target.page]);
      currentUrlTree = serializer.serialize(current.finalUrl);
      navigated = true;
      router.lastSuccessfulNavigation.set(current);

      const navigation = interrupt.kind === "end" ? interruptNavigation(interrupt) : undefined;
      const newerUrl = navigation === undefined ? url : urlOf(navigation, queryOf(navigation));

      if (skips(newerUrl)) {
        // Angular skips the newer navigation and clears the current one; this NavigationEnd then
        // reaches the store with no navigation current.
        attempts += 1;
        router.currentNavigation.set({ id: attempts, extras: { state: {} } });
        send(
          new NavigationSkipped(
            attempts,
            newerUrl,
            "skipped",
            NavigationSkippedCode.IgnoredSameUrlNavigation,
          ),
        );
        named("skip", attempts);
        router.currentNavigation.set(null);
        send(new NavigationEnd(id, url, url));
        named("end", id);
      } else {
        // The newer navigation's NavigationStart reaches the store before this NavigationEnd.
        const newerState = {};
        const newerId = start(newerUrl, newerState);

        send(new NavigationEnd(id, url, url));
        named("end", id);
        await proceed(
          navigation!,
          newerUrl,
          navigation!.outcome,
          false,
          false,
          newerState,
          0,
          newerId,
        );
      }
    } else if (effective.kind === "end") {
      end(target.page, id, url, effective.variant);
    } else if (effective.kind === "redirect") {
      redirectCancel(id, url);
    } else if (effective.kind === "recover") {
      await recover(id, url, effective.then, state, own);
    } else if (effective.kind !== "skip") {
      await terminal(effective.kind, id, url, own ? ongoing.trailing : "none");
    }
  };

  const recover = async (
    id: number,
    url: string,
    then: "end" | "recover" | "redirect",
    state: object,
    own: boolean,
  ): Promise<void> => {
    const restore = view() as { readonly originalUrl: string; forget(): void } | undefined;

    if (restore === undefined) {
      step("recover", { view: null, after: null, again: [] });
      await terminal("error", id, url);

      return;
    }

    views.push(restore);

    const seen = describeView(restore);

    subject.call(() => restore.forget());

    const after = describeView(view());
    const first = ops;

    ops = [];
    subject.call(() => restore.forget());

    const again = ops;

    ops = first;
    step("recover", { view: seen, after, again });
    redirectCancel(id, url);

    const originalUrl = restore.originalUrl;
    let retry: Outcome = { kind: "end", variant: "once" };

    if (then === "redirect") {
      retry = { kind: "redirect", when: "resolved" };
    } else if (then === "recover") {
      retry = { kind: "recover", then: "end" };
    }

    await attempt(
      { ...visitNavigation, page: pageOf(originalUrl) },
      originalUrl,
      retry,
      false,
      false,
      state,
      0,
      own,
    );
  };

  for (const [index, current] of plan.navigations.entries()) {
    navigationIndex = index;
    stepIndex = 0;
    fault = current.fault;
    ongoing = current;
    failFired = false;

    // Each plan navigation starts on a later task than the previous one's last event.
    await hop();

    if (current.outcome.kind === "skip") {
      attempts += 1;
      send(
        new NavigationSkipped(
          attempts,
          "/skipped",
          "skipped",
          NavigationSkippedCode.IgnoredSameUrlNavigation,
        ),
      );
      router.currentNavigation.set(null);
      named("skip", attempts);
    } else {
      const query = queryOf(current);

      await attempt(current, urlOf(current, query), current.outcome, false, true, { from: index });
    }

    if (current.stale) {
      for (const kept of views) {
        subject.call(() => (kept as { forget(): void }).forget());
      }

      step("stale", {});
    }
  }

  fault = "none";
  ongoing = visitNavigation;
  navigationIndex = plan.navigations.length;
  stepIndex = 0;

  // The next visit: commit /outside, then enter each owner's page bare and abort. A visit is one
  // observation: the entry gate's result and every storage operation the visit caused.
  for (const page of ["items", "other"] as const) {
    await hop();

    const visitState = { visit: page };
    const outsideId = (attempts += 1);

    ops = [];
    reported = [];
    const outside: ControlledNavigation = { id: outsideId, extras: { state: visitState } };

    router.currentNavigation.set(outside);
    send(new NavigationStart(outsideId, "/outside"));
    outside.finalUrl = serializer.parse("/outside");
    router.routerState = stateFor("/outside", records.outside);
    router.lastSuccessfulNavigation.set(outside);
    send(new NavigationEnd(outsideId, "/outside", "/outside"));
    router.currentNavigation.set(null);

    const entryId = (attempts += 1);
    const url = bareUrl(page);

    router.currentNavigation.set({ id: entryId, extras: { state: visitState } });
    send(new NavigationStart(entryId, url));

    const { result } = gate(page, url, visitState);

    if (typeof result === "object" && "threw" in result) {
      send(new NavigationError(entryId, url, new Error("visit failed")));
    } else {
      send(new NavigationCancel(entryId, url, "abort", NavigationCancellationCode.Aborted));
    }

    router.currentNavigation.set(null);
    observe(checkpointOf(navigationIndex, stepIndex, "visit"), { result, ops });
    stepIndex += 1;
    ops = [];
    reported = [];
  }

  subject.call(() => injector.destroy());
  // RxJS reports on a timer scheduled before this one, so this waits for every report.
  await new Promise((done) => setTimeout(done, 0));

  observe(checkpointOf(navigationIndex, stepIndex, "final"), {
    memory: [...memory].sort(([left], [right]) => left.localeCompare(right)),
    factories,
    observers: router.events.observers.length,
    unhandled: escaped.map(label),
  });
}

/** The page a retry's URL names, by its path. */
function pageOf(url: string): Page {
  const segments = serializer.parse(url).root.children.primary?.segments ?? [];
  const path = segments.map((segment) => segment.path);

  if (path[0] === "team" && path.length === 3) {
    return "items";
  }

  if (path[0] === "team") {
    return "team";
  }

  if (path[0] === "else") {
    return "other";
  }

  return "outside";
}

/** The judged driver: production throws are observations, harness faults are crashes. */
export const driver = judged(driveHistory, [angularDevMode]);

// Angular clears currentNavigation before a synchronous abort returns. Observe the gate
// itself because Angular has already cancelled and discards the resolver's result.
export const abortDuringRead = judged<string>(
  (text, observe, subject) => {
    const url = "/else";
    const { snapshot } = stateFor(url, declarePages(subject, new Map()).other);
    const page = snapshot.root.children[0];
    const entry = restoreEntry(page);
    const currentNavigation = signal<ControlledNavigation | null>({ id: 1, extras: { state: {} } });
    const events = new Subject<Event>();
    const router = {
      events,
      currentNavigation,
      routerState: initialState(),
      parseUrl: (value: string) => serializer.parse(value),
    };
    const read = subject.fixture((id: string) => {
      events.next(new NavigationCancel(1, url, "abort", NavigationCancellationCode.Aborted));
      currentNavigation.set(null);
      observe(checkpointOf(0, 0, "gate"), { read: id });
      return text;
    });
    const injector = subject.call(() =>
      createEnvironmentInjector(
        [
          { provide: Router, useValue: router },
          ErrorHandler,
          provideSearchStorage(() => ({ read, write() {}, forget() {} })),
        ],
        Injector.NULL as EnvironmentInjector,
      ),
    );

    try {
      events.next(new NavigationStart(1, url));
      subject.call(() => runInInjectionContext(injector, () => entry(page, snapshot)));
    } finally {
      injector.destroy();
    }
  },
  [angularDevMode],
);
