import {
  PRIMARY_OUTLET,
  type ActivatedRoute,
  type ActivatedRouteSnapshot,
  type Navigation,
  type Router,
  type UrlTree,
} from "@angular/router";

/** Each successful navigation's serialized final URL, so its readers serialize it once. */
const successUrls = new WeakMap<Navigation, { readonly tree: UrlTree; readonly url: string }>();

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

  if (router.currentNavigation() === null) {
    return live;
  }

  if (success?.finalUrl && successUrl(router, success, success.finalUrl) === state.snapshot.url) {
    return live;
  }

  return undefined;
}

/**
 * The navigation's final URL serialized, computed once per navigation and tree.
 *
 * @remarks
 * Angular reassigns a navigation's finalUrl while it runs, so the cached string counts
 * only while finalUrl is still the tree it was computed from.
 */
function successUrl(router: Router, success: Navigation, tree: UrlTree): string {
  const cached = successUrls.get(success);
  const isSameTree = cached?.tree === tree;

  if (isSameTree) {
    return cached.url;
  }

  const url = router.serializeUrl(tree);

  successUrls.set(success, { tree, url });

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
