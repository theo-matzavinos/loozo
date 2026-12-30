import { computed, signal, type Signal } from "@angular/core";
import type { ActivatedRoute, ActivatedRouteSnapshot, Router } from "@angular/router";
import type { AnyRoute, Destination } from "@loozo/angular-router/_core";
import { BehaviorSubject, merge, switchMap, type Observable, type Subscription } from "rxjs";
import {
  assertIdentity,
  destinationOwners,
  parseInputs,
  routeIdentity,
  type SnapshotLike,
} from "./inputs.js";
import { resolverKeys } from "./record.js";

export interface RouteView {
  readonly params: Signal<Readonly<Record<string, unknown>>>;
  readonly search: Signal<Readonly<Record<string, unknown>>>;
  readonly data: Signal<Readonly<Record<PropertyKey, unknown>>>;
  readonly title: Signal<string | undefined>;
}

/** What a handle created by a caller binds: a record, or, for the diagnostic, the nearest one. */
export type Binding =
  | { readonly record: ActivatedRoute }
  | { readonly record: null; readonly nearest: Destination<AnyRoute> | undefined };

/**
 * The record a handle created by `caller` binds for `destination`: the caller's own record
 * when it carries the destination, else the nearest record above it that does. Without one,
 * the nearest generated destination at or above the caller, or undefined, from the same scan.
 *
 * @remarks
 * The caller's own record is checked first and directly: a stored page whose cached parent
 * Angular reattached with other children keeps its own record but has an empty ancestry.
 * Ancestors come from one `pathFromRoot` read, so they all belong to the caller's router
 * state; each record's `parent` would ask that record's own state instead, which differs
 * for a detached subtree.
 */
export function ownRecord(
  destination: Destination<AnyRoute>,
  caller: ActivatedRoute | null,
): Binding {
  if (caller === null) {
    return { record: null, nearest: undefined };
  }

  const own = routeIdentity(caller.snapshot);

  if (own === destination) {
    return { record: caller };
  }

  const scan = scanAncestors(destination, caller);

  return scan.record ? { record: scan.record } : { record: null, nearest: own ?? scan.nearest };
}

// One pass over the caller's proper ancestors in its router state, nearest first
// (`pathFromRoot` ends with the caller itself): the first record whose committed snapshot
// carries the destination, and the first that carries any generated destination.
function scanAncestors(
  destination: Destination<AnyRoute>,
  caller: ActivatedRoute,
): { record: ActivatedRoute | null; nearest: Destination<AnyRoute> | undefined } {
  const path = caller.pathFromRoot;
  let nearest: Destination<AnyRoute> | undefined;

  for (let index = path.length - 2; index >= 0; index -= 1) {
    const record = path[index];
    // Angular installs the future router state before it advances a new record, so a
    // reattached caller can sit below a record without a committed snapshot yet.
    const snapshot = record.snapshot as ActivatedRouteSnapshot | undefined;
    const identity = snapshot && routeIdentity(snapshot);

    if (identity === destination) {
      return { record, nearest };
    }

    nearest ??= identity;
  }

  return { record: null, nearest };
}

// The record's own observables. Activation replaces the snapshot, then emits the route's
// changed observables, then ActivationEnd: with router events merged in, reads stay current
// inside subscribers registered after the handle, and a new snapshot whose values are all
// equal is still seen.
function recordChanges(record: ActivatedRoute): Observable<unknown> {
  return merge(record.queryParams, record.fragment, record.params, record.url, record.data);
}

/**
 * Signals of the committed snapshot of the generated record that carries `destination`.
 * Angular replaces ActivatedRoute.snapshot only when a navigation activates, so a pending
 * navigation, or one cancelled or failed before activation, leaves the values alone (a
 * failure during activation can leave reused records advanced and, for a handle bound above
 * its caller, a replacement record bound, as SPEC §7 says); params, search, data and title
 * change together, from one snapshot. Every value comes from the snapshot's generated
 * records alone. Whoever calls this owns the lifetime: `teardown` receives the function that
 * stops following the route, after which the signals keep their last values.
 *
 * The record to read is `activated`. When a page creates a handle below its route,
 * `caller` is the page's ActivatedRoute. Each emission finds the record again from
 * the caller, so the handle follows a new ancestor after reattachment. If no record
 * matches, the handle keeps the last one. Omitting `caller` or passing `activated`
 * as the caller fixes the handle to that record.
 */
export function observeRecord({
  destination,
  activated,
  router,
  teardown,
  caller,
}: {
  destination: Destination<AnyRoute>;
  activated: ActivatedRoute;
  router: Router;
  teardown: (release: () => void) => void;
  caller?: ActivatedRoute | undefined;
}): RouteView {
  assertIdentity(activated.snapshot, destination);

  const snapshot = signal<ActivatedRouteSnapshot>(activated.snapshot);
  let subscription: Subscription;

  if (caller === undefined || caller === activated) {
    // One flat merge, as before handles could bind above their caller: page handles are the
    // hot path under many mounted readers.
    subscription = merge(
      activated.queryParams,
      activated.fragment,
      activated.params,
      activated.url,
      activated.data,
      router.events,
    ).subscribe(() => {
      snapshot.set(activated.snapshot);
    });
  } else {
    const bound = new BehaviorSubject(activated);

    // switchMap releases the previous record's observables when the bound record changes.
    // The subject holds its new value before it notifies, so the replays that follow a swap
    // find the same record and don't swap again.
    subscription = merge(bound.pipe(switchMap(recordChanges)), router.events).subscribe(() => {
      const found = scanAncestors(destination, caller).record;

      if (found !== null && found !== bound.value) {
        bound.next(found);
      }

      // A reuse strategy can hand the bound record another route's snapshot while the caller
      // sits detached; the handle keeps its last values until a record of its route is back.
      if (routeIdentity(bound.value.snapshot) === destination) {
        snapshot.set(bound.value.snapshot);
      }
    });
  }

  teardown(() => subscription.unsubscribe());

  // Shares the parse of guards and resolvers for the same snapshot. An error here
  // means a codec rejected a value it accepted while matching, and reading rethrows it.
  const inputs = computed(() => parseInputs(destination, snapshot()));

  return {
    params: computed(() => inputs().params),
    search: computed(() => inputs().search),
    data: computed(() => effectiveData(destination, snapshot())),
    title: computed(() => effectiveTitle(destination, snapshot())),
  };
}

/**
 * Constant signals of a record the active-route hydration seed stands in for before it
 * activates: the parse of its plain snapshot, shared with every reader through the parse
 * memo, and the server's resolver results and title it carries.
 */
export function seededView(destination: Destination<AnyRoute>, snapshot: SnapshotLike): RouteView {
  const inputs = parseInputs(destination, snapshot);
  const data = effectiveData(destination, snapshot);
  const title = effectiveTitle(destination, snapshot);

  return {
    params: computed(() => inputs.params),
    search: computed(() => inputs.search),
    data: computed(() => data),
    title: computed(() => title),
  };
}

/**
 * The resolver results of the destination's whole chain. Each owner's keys are the
 * authored ones its generated record carries, never the native resolve map or data, which
 * can hold Angular's title entry; their values come from the owner's own record of the
 * snapshot, so the result doesn't depend on Angular's paramsInheritanceStrategy. Nearer
 * owners overwrite outer ones.
 */
function effectiveData(
  destination: Destination<AnyRoute>,
  snapshot: SnapshotLike,
): Readonly<Record<PropertyKey, unknown>> {
  const data: Record<PropertyKey, unknown> = Object.create(null);

  for (const owner of destinationOwners(destination, snapshot)) {
    for (const key of resolverKeys(owner.snapshot.routeConfig)) {
      if (Object.hasOwn(owner.snapshot.data, key)) {
        data[key] = owner.snapshot.data[key];
      }
    }
  }

  return Object.freeze(data);
}

/**
 * The resolved title of the nearest declaration in the chain that declares one, read from
 * that declaration's own record of the snapshot, so the result doesn't depend on Angular's
 * paramsInheritanceStrategy. Only generated callbacks set a record's title, so its
 * presence is the declaration's.
 */
function effectiveTitle(
  destination: Destination<AnyRoute>,
  snapshot: SnapshotLike,
): string | undefined {
  const chain = destinationOwners(destination, snapshot);

  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const owner = chain[index];

    if (owner.snapshot.routeConfig?.title === undefined) {
      continue;
    }

    return owner.snapshot.title;
  }

  return undefined;
}
