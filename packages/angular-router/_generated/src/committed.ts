import {
  PRIMARY_OUTLET,
  type ActivatedRoute,
  type ActivatedRouteSnapshot,
  type Navigation,
  type Router,
  type UrlTree,
} from "@angular/router";

/** Each successful navigation's serialized final URL, shared by the reads during its NavigationEnd. */
const dispatchedUrls = new WeakMap<Navigation, string>();

/**
 * The live primary chain, root first, when it is the committed tree; otherwise undefined.
 *
 * @remarks
 * The chain follows the primary child at each level, never a named outlet's.
 * Angular replaces the router state and advances each route's snapshot during
 * activation, before the navigation succeeds. The tree is committed when every live
 * route holds the state's snapshot at its depth, and either no navigation runs or the
 * state is the last successful navigation's final URL.
 */
export function committedChain(
  router: Router,
  success: Navigation | null,
): ActivatedRoute[] | undefined {
  const state = router.routerState;
  const live: ActivatedRoute[] = [];
  let route: ActivatedRoute | null = state.root;
  let snapshot: ActivatedRouteSnapshot | null = state.snapshot.root;

  while (route) {
    if (route.snapshot !== snapshot) {
      return undefined;
    }

    live.push(route);
    route = primaryChild(route.children);
    snapshot = primaryChild(snapshot.children);
  }

  if (snapshot !== null) {
    return undefined;
  }

  const current = router.currentNavigation();

  if (current === null) {
    return live;
  }

  const finalUrl = success?.finalUrl;

  if (!success || !finalUrl) {
    return undefined;
  }

  const url = successUrl(router, success, finalUrl, current);
  const isCommittedUrl = url === state.snapshot.url;

  if (isCommittedUrl) {
    return live;
  }

  return undefined;
}

/**
 * The successful navigation's final URL, serialized.
 *
 * @remarks
 * While the successful navigation is still the current one, which spans its NavigationEnd
 * delivery where every reader reconciles, the reads share one serialization. Any other read,
 * such as a constructor during a later navigation's activation, serializes the tree afresh, so
 * a tree changed in place after its commit still compares as it is then. Sharing assumes no
 * code mutates the final tree in place during that delivery.
 */
function successUrl(
  router: Router,
  success: Navigation,
  finalUrl: UrlTree,
  current: Navigation,
): string {
  const isDispatching = current === success;

  if (!isDispatching) {
    return router.serializeUrl(finalUrl);
  }

  let url = dispatchedUrls.get(success);

  if (url === undefined) {
    url = router.serializeUrl(finalUrl);
    dispatchedUrls.set(success, url);
  }

  return url;
}

function primaryChild<Node extends { readonly outlet: string }>(
  children: readonly Node[],
): Node | null {
  for (const child of children) {
    if (child.outlet === PRIMARY_OUTLET) {
      return child;
    }
  }

  return null;
}
