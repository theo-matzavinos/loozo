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

/**
 * The named outlet groups hanging below the first `position` primary segments, by position,
 * each position's by outlet in sibling order. A Map keeps a replaced key where it was and
 * appends a new one, which is the sibling order composition promises.
 */
type Named = Map<number, Map<string, UrlSegmentGroup>>;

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
      current.named.get(anchor.length)?.delete(outlet);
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

    for (const [outlet, child] of Object.entries(group.children)) {
      if (outlet !== PRIMARY_OUTLET) {
        const siblings = named.get(primary.length) ?? new Map<string, UrlSegmentGroup>();

        siblings.set(outlet, child);
        named.set(primary.length, siblings);
      }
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

  for (const [position, siblings] of named) {
    if (prefix(primary.slice(0, position), to)) {
      kept.set(position, siblings);
    }
  }

  return kept;
}

// Each opened group takes its outlet's place among the siblings at its position, or follows
// them when the outlet is new there.
function opened(named: Named, groups: Named): Named {
  for (const [position, outlets] of groups) {
    const siblings = named.get(position) ?? new Map<string, UrlSegmentGroup>();

    for (const [outlet, group] of outlets) {
      siblings.set(outlet, group);
    }

    named.set(position, siblings);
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

  for (const [position, siblings] of named) {
    if (siblings.size > 0) {
      splits.push(position);
    }
  }

  splits.sort((a, b) => a - b);

  function childrenAt(position: number): Record<string, UrlSegmentGroup> {
    const children: Record<string, UrlSegmentGroup> = {};

    for (const [outlet, group] of named.get(position) ?? []) {
      children[outlet] = copyGroup(group);
    }

    if (position < primary.length) {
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
