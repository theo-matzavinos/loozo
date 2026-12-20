import { PRIMARY_OUTLET, UrlSegment, UrlSegmentGroup, UrlTree, type Params } from "@angular/router";
import type { Branch, Segment } from "@loozo/angular-router/_core";

/** What typed navigation composes with the current URL: a URL to open, or a branch to close. */
export type Composition =
  | {
      /** A destination's exact URL: primary only, or one named branch below its anchor. */
      readonly open: UrlTree;
    }
  | {
      /** A named-outlet destination's outlet and anchor pattern. */
      readonly close: Branch;
    };

// A Map preserves the slot of a replaced name and appends a new one.
type Siblings = Map<string, UrlSegmentGroup>;

// A pathless primary child and its parent share a segment count, but have
// separate outlets. Keep their sibling lists in order from parent to child.
type Named = Map<number, Siblings[]>;

interface Flat {
  readonly primary: readonly UrlSegment[];
  readonly named: Named;
}

/**
 * The URL typed `link` and `navigate` produce from `base`, the current URL.
 *
 * @remarks
 * Positions count primary URL segments. Comparisons use decoded segment paths and ignore
 * matrix params.
 *
 * - A URL without named groups replaces the primary path, query and fragment, and keeps
 *   each of the base's named groups whose concrete anchor is a prefix of the new path.
 * - A URL with a named group whose anchor is the base's current prefix replaces that
 *   outlet there, in its place among its siblings, or adds it after them when it's new, and
 *   keeps everything else, the base's matrix params, query and fragment included. Off the
 *   base's path, its anchor becomes the primary path, with the base's groups that survive
 *   against it, the new group after them, and no query or fragment.
 * - A close removes the outlet at the position its anchor pattern matches: a static entry
 *   equals the segment, a scalar takes any one. It reads no value and doesn't compare what
 *   the outlet shows; without a match the result equals the base.
 *
 * Every other surviving group keeps its order among its siblings, so reopening an outlet with
 * the content it shows gives the base's URL.
 *
 * Pure: the result shares no group, segment or parameter map with either input.
 */
export function compose(base: UrlTree, input: Composition): UrlTree {
  const current = flatten(base);

  if ("close" in input) {
    const { outlet, anchor } = input.close;

    if (matches(anchor, current.primary)) {
      remove(current.named, anchor.length, outlet);
    }

    return build(current.primary, current.named, base.queryParams, base.fragment);
  }

  const target = flatten(input.open);

  if (target.named.size === 0) {
    return build(
      target.primary,
      surviving(current, target.primary),
      input.open.queryParams,
      input.open.fragment,
    );
  }

  if (prefix(target.primary, current.primary)) {
    return build(
      current.primary,
      opened(current.named, target.named),
      base.queryParams,
      base.fragment,
    );
  }

  return build(
    target.primary,
    opened(surviving(current, target.primary), target.named),
    input.open.queryParams,
    input.open.fragment,
  );
}

function flatten(tree: UrlTree): Flat {
  const primary: UrlSegment[] = [];
  const named: Named = new Map();

  for (
    let group: UrlSegmentGroup | undefined = tree.root;
    group !== undefined;
    group = group.children[PRIMARY_OUTLET]
  ) {
    primary.push(...group.segments);

    const siblings: Siblings = new Map();

    for (const [outlet, child] of Object.entries(group.children)) {
      if (outlet !== PRIMARY_OUTLET) {
        siblings.set(outlet, child);
      }
    }

    if (siblings.size > 0 || group.children[PRIMARY_OUTLET]?.segments.length === 0) {
      const parents = named.get(primary.length) ?? [];

      parents.push(siblings);
      named.set(primary.length, parents);
    }
  }

  return { primary, named };
}

// Whether `anchor`'s concrete segments start `path`.
function prefix(anchor: readonly UrlSegment[], path: readonly UrlSegment[]): boolean {
  return (
    anchor.length <= path.length &&
    anchor.every((segment, index) => segment.path === path[index].path)
  );
}

// The base's groups whose concrete anchor in the base is also the new path's prefix.
function surviving({ primary, named }: Flat, to: readonly UrlSegment[]): Named {
  const kept: Named = new Map();

  for (const [position, parents] of named) {
    if (prefix(primary.slice(0, position), to)) {
      kept.set(position, parents);
    }
  }

  return kept;
}

// Only drop a parent boundary if this close took its last outlet.
function remove(named: Named, position: number, outlet: string) {
  const parents = named.get(position);

  if (parents) {
    named.set(
      position,
      parents.filter((siblings) => !siblings.delete(outlet) || siblings.size > 0),
    );
  }
}

// A typed target has one outlet at the end of its anchor.
function opened(named: Named, groups: Named): Named {
  for (const [position, [outlets]] of groups) {
    let parents = named.get(position) ?? [];

    for (const [outlet, group] of outlets) {
      const existing = parents.filter((parent) => parent.has(outlet));
      let siblings: Siblings;

      if (existing.length === 0) {
        // A lone wrapped group needs a readable URL when adding a peer.
        // An empty parent would write a double slash that ends Angular's parse.
        parents = parents.filter((parent) => parent.size > 0);
        if (parents.length === 0) {
          parents.push(new Map());
        }

        siblings = parents[parents.length - 1];
      } else {
        // A direct edit still combines all occurrences of its name at this
        // position. Leave every other parent and its outlets in place.
        const index = parents.indexOf(existing[0]);

        siblings = new Map(existing.flatMap((parent) => [...parent]));
        parents = parents.filter((parent) => !parent.has(outlet));
        parents.splice(index, 0, siblings);
      }

      siblings.set(outlet, group);
    }

    named.set(position, parents);
  }

  return named;
}

function matches(pattern: readonly Segment[], path: readonly UrlSegment[]): boolean {
  return (
    pattern.length <= path.length &&
    pattern.every((entry, index) => entry.kind !== "static" || entry.text === path[index].path)
  );
}

function copySegment(segment: UrlSegment): UrlSegment {
  return new UrlSegment(segment.path, { ...segment.parameters });
}

function copyGroup(group: UrlSegmentGroup): UrlSegmentGroup {
  const children: Record<string, UrlSegmentGroup> = {};

  for (const [outlet, child] of Object.entries(group.children)) {
    children[outlet] = copyGroup(child);
  }

  return new UrlSegmentGroup(group.segments.map(copySegment), children);
}

function copyParams(params: Params): Params {
  const copied: Params = {};

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      copied[key] = [...value];
    } else {
      copied[key] = value;
    }
  }

  return copied;
}

// Splits the primary path into groups at each position that holds a named group.
function build(
  primary: readonly UrlSegment[],
  named: Named,
  queryParams: Params,
  fragment: string | null,
): UrlTree {
  const splits: number[] = [];

  for (const [position, parents] of named) {
    if (parents.some((siblings) => siblings.size > 0)) {
      splits.push(position);
    }
  }

  splits.sort((a, b) => a - b);

  function childrenAt(position: number, index = 0): Record<string, UrlSegmentGroup> {
    const parents = named.get(position) ?? [];
    const children: Record<string, UrlSegmentGroup> = {};

    for (const [outlet, group] of parents[index] ?? []) {
      children[outlet] = copyGroup(group);
    }

    if (index + 1 < parents.length) {
      children[PRIMARY_OUTLET] = new UrlSegmentGroup([], childrenAt(position, index + 1));
    } else if (position < primary.length) {
      const end = splits.find((split) => split > position) ?? primary.length;

      children[PRIMARY_OUTLET] = new UrlSegmentGroup(
        primary.slice(position, end).map(copySegment),
        childrenAt(end),
      );
    }

    return children;
  }

  return new UrlTree(new UrlSegmentGroup([], childrenAt(0)), copyParams(queryParams), fragment);
}
