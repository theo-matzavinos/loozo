/**
 * What the redirect oracles share: a visit through the eager or the lazy redirect adapter, as
 * Angular makes one, and views of what comes back that a model can predict without the router's
 * helpers. The visit runs in an environment injector whose Router is a recording stand-in: its
 * `config` is the history's root configuration and its `parseUrl` is Angular's own default
 * serializer, counted. The views read a returned tree's groups, query and fragment, the tree
 * Angular reads back from its serialization, and a thrown value's class and input-error fields.
 * The models never import this module.
 */
import "@angular/compiler";
import {
  Injector,
  createEnvironmentInjector,
  runInInjectionContext,
  type EnvironmentInjector,
} from "@angular/core";
import {
  DefaultUrlSerializer,
  Router,
  UrlSegment,
  UrlTree,
  type Params,
  type Routes,
  type UrlSegmentGroup,
} from "@angular/router";
import { lazyRedirect, redirect } from "../_generated/src/callbacks.js";
import { errorClass, type Subject } from "./native-oracle.js";

/** What Angular hands a redirect function: the decoded segments, the query and the fragment. */
export interface Incoming {
  readonly url: readonly string[];
  readonly query: Params;
  readonly fragment: string | null;
}

/** `redirect(route)`, read when the routes table evaluates, or `lazyRedirect(load)`. */
export type Adapter = "eager" | "lazy";

export interface Visit {
  readonly outcome: { readonly returned: unknown } | { readonly threw: unknown };
  /** Each path the adapter gave `Router.parseUrl`, in order, whatever its type. */
  readonly natives: readonly unknown[];
  /** How many times the lazy adapter loaded its route copy. */
  readonly loads: number;
}

const serializer = new DefaultUrlSerializer();

/**
 * One redirect, as Angular runs it: the adapter is built (the eager one reads the declaration
 * then), called in an injection context, and a lazy one's promise awaited. `declare` runs where
 * the declaration would: before the eager adapter is built, or when the lazy one first loads.
 */
export async function visit(
  subject: Subject,
  options: {
    readonly adapter: Adapter;
    readonly declare: () => unknown;
    readonly incoming: Incoming;
    readonly config: Routes;
    /** A value the lazy load rejects with, instead of loading. */
    readonly loadFailure?: unknown;
  },
): Promise<Visit> {
  const natives: unknown[] = [];
  let loads = 0;
  const router = {
    config: options.config,
    // A value that isn't a path is recorded and gets an empty tree, so the models see it.
    parseUrl: subject.fixture((path: unknown): UrlTree => {
      natives.push(path);

      return typeof path === "string" ? serializer.parse(path) : new UrlTree();
    }),
  };
  const injector = createEnvironmentInjector(
    [{ provide: Router, useValue: router }],
    Injector.create({ providers: [] }) as EnvironmentInjector,
  );
  const snapshot = {
    url: options.incoming.url.map((path) => new UrlSegment(path, {})),
    queryParams: options.incoming.query,
    fragment: options.incoming.fragment,
  };

  try {
    let run: (value: never) => unknown;

    if (options.adapter === "eager") {
      const route = subject.call(options.declare);

      run = subject.call(() => redirect(route as never)) as never;
    } else {
      const load = async (): Promise<{ route: never }> => {
        loads += 1;

        if (options.loadFailure !== undefined) {
          throw subject.scripted(options.loadFailure);
        }

        return { route: options.declare() as never };
      };

      run = subject.call(() => lazyRedirect(load)) as never;
    }

    const result = subject.attempt(() =>
      runInInjectionContext(injector, () => run(snapshot as never)),
    );

    if ("threw" in result) {
      return { outcome: { threw: result.threw }, natives, loads };
    }

    if (options.adapter === "lazy") {
      try {
        return { outcome: { returned: await result.value }, natives, loads };
      } catch (error) {
        return { outcome: { threw: error }, natives, loads };
      }
    }

    return { outcome: { returned: result.value }, natives, loads };
  } finally {
    injector.destroy();
  }
}

/** A segment group: its decoded segment paths, how many carry matrix params, its children. */
export interface GroupView {
  readonly segments: readonly string[];
  readonly matrix: number;
  /** Each child in order: its outlet, whether its parent link is this group, and the child. */
  readonly children: ReadonlyArray<readonly [string, boolean, GroupView]>;
}

export interface TreeView {
  readonly root: GroupView;
  /** Each key in sorted order with its values in order; one value reads as a list of one. */
  readonly query: ReadonlyArray<readonly [string, readonly string[]]>;
  readonly fragment: string | null;
}

export function groupView(group: UrlSegmentGroup): GroupView {
  return {
    segments: group.segments.map((segment) => segment.path),
    matrix: group.segments.filter((segment) => Object.keys(segment.parameters).length > 0).length,
    children: Object.entries(group.children).map(
      ([outlet, child]): readonly [string, boolean, GroupView] => [
        outlet,
        child.parent === group,
        groupView(child),
      ],
    ),
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : `${typeof value}:${String(value)}`;
}

export function queryView(query: Params): TreeView["query"] {
  return Object.keys(query)
    .sort()
    .map((key): readonly [string, readonly string[]] => {
      const value: unknown = query[key];

      return [key, Array.isArray(value) ? value.map(text) : [text(value)]];
    });
}

/** What a redirect returned: a tree's view, or what else it was. */
export function returnedView(value: unknown): TreeView | string {
  if (!(value instanceof UrlTree)) {
    return value instanceof Promise ? "a Promise" : `not a UrlTree: ${typeof value}`;
  }

  return {
    root: groupView(value.root),
    query: queryView(value.queryParams),
    fragment: value.fragment,
  };
}

/** The tree Angular parses back from its own serialization of the returned one. */
export function readBackView(value: unknown): TreeView | string {
  if (!(value instanceof UrlTree)) {
    return "nothing to read back";
  }

  return returnedView(serializer.parse(serializer.serialize(value)));
}

/** A thrown value: its class, its name if it is a scripted one, and its input-error fields. */
export interface ThrownView {
  readonly class: string;
  readonly scripted: string | null;
  readonly source: unknown;
  readonly key: unknown;
  readonly reason: unknown;
  readonly cause: string | null;
}

export function thrownView(thrown: unknown, scripted: ReadonlyMap<unknown, string>): ThrownView {
  const fields = (typeof thrown === "object" && thrown !== null ? thrown : {}) as Record<
    string,
    unknown
  >;

  return {
    class: errorClass(thrown),
    scripted: scripted.get(thrown) ?? null,
    source: fields.source,
    key: fields.key,
    reason: fields.reason,
    cause: fields.cause === undefined ? null : (scripted.get(fields.cause) ?? "another value"),
  };
}

/** Lets every queued microtask and the next macrotask run, so stray thenables settle. */
export async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}
