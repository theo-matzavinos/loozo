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
 *   the outlet shows. Without a match the result keeps the base's contents.
 *
 * Every surviving group keeps its order among its siblings. Reopening an outlet with the
 * content it shows or closing an absent outlet keeps the base's exact serialization when
 * Angular can read it back. Omit a redundant empty level that would lose content.
 * Join occupied root lists from innermost to outermost so Angular can write the path.
 * If any name repeats across those lists, keep all the groups separate.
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

    return build(current.primary, current.named, base);
  }

  const target = flatten(input.open);

  if (target.named.size === 0) {
    return build(target.primary, surviving(current, target.primary), input.open);
  }

  if (prefix(target.primary, current.primary)) {
    return build(current.primary, opened(current.named, target.named), base);
  }

  return build(
    target.primary,
    opened(surviving(current, target.primary), target.named),
    input.open,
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

    // Only parents with outlets need a separate list. An empty one above a pathless
    // child would write a double slash, ending Angular's parse before the child.
    if (siblings.size > 0) {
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
  let matched = 0;

  // flatten visits anchors in path order. A mismatch rules out every later anchor.
  for (const [position, parents] of named) {
    if (position > to.length) {
      break;
    }

    while (matched < position) {
      if (primary[matched].path !== to[matched].path) {
        return kept;
      }

      matched++;
    }

    kept.set(position, parents);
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
    let parents = named.get(position) ?? [new Map<string, UrlSegmentGroup>()];

    for (const [outlet, group] of outlets) {
      // Angular can match a new outlet at the anchor or through a pathless
      // primary child. Putting it inside the child rules out the anchor.
      let siblings = parents[0];
      const existing = parents.filter((parent) => parent.has(outlet));

      if (existing.length > 0) {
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
  // A native outlet can contain the same redundant level as the primary path.
  // Keep the group's own segments and skip only a pathless child with no peers.
  let source = group.children;
  while (Object.keys(source).length === 1 && source[PRIMARY_OUTLET]?.segments.length === 0) {
    source = source[PRIMARY_OUTLET].children;
  }

  const children: Record<string, UrlSegmentGroup> = {};

  for (const [outlet, child] of Object.entries(source)) {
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
  { queryParams, fragment }: UrlTree,
): UrlTree {
  // At position zero a pathless primary child with outlets would start
  // the URL with //, so Angular would discard the path. Join the lists
  // only after the action, when every name has its own slot.
  const root = named.get(0);
  if (root?.[1]) {
    const entries = [...root].reverse().flatMap((siblings) => [...siblings]);
    const joined = new Map(entries);
    if (joined.size === entries.length) {
      named.set(0, [joined]);
    }
  }

  const splits: number[] = [];

  for (const [position, parents] of named) {
    if (parents.length > 0) {
      splits.push(position);
    }
  }

  splits.sort((a, b) => a - b);
  let nextSplit = 0;

  function childrenAt(position: number, index = 0): Record<string, UrlSegmentGroup> {
    const parents = named.get(position) ?? [];
    const children: Record<string, UrlSegmentGroup> = {};

    for (const [outlet, group] of parents[index] ?? []) {
      children[outlet] = copyGroup(group);
    }

    if (index + 1 < parents.length) {
      children[PRIMARY_OUTLET] = new UrlSegmentGroup([], childrenAt(position, index + 1));
    } else if (position < primary.length) {
      while (nextSplit < splits.length && splits[nextSplit] <= position) {
        nextSplit++;
      }

      const end = splits[nextSplit] ?? primary.length;

      children[PRIMARY_OUTLET] = new UrlSegmentGroup(
        primary.slice(position, end).map(copySegment),
        childrenAt(end),
      );
    }

    return children;
  }

  return new UrlTree(new UrlSegmentGroup([], childrenAt(0)), copyParams(queryParams), fragment);
}
