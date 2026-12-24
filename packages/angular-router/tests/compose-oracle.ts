/**
 * The grammar, plans, model, driver, reach and histories the three composition oracles share:
 * `compose-results`, `compose-independence` and `compose-read-back`, one law each. Together they
 * own `_generated/src/compose.ts#compose`: the tree a handle's `link` and `navigate` build from
 * the current URL and a destination's own URL, or from a close's outlet and anchor pattern.
 * Importing this module registers no tests.
 *
 * ```ts
 * // On /teams/4/(list//detail:item/3)(chat:room//detail:home)?tag=a&tag=b#top
 * route.link({ to: chat })               // → (chat:room//detail:home): chat keeps its place
 * route.link({ to: chat, params: other }) // → (chat:other//detail:home): replaced where it was
 * route.link({ to: aside })              // → (chat:room//detail:home//aside:…): a new outlet goes last
 * route.link({ to: item, close: true })  // → /teams/4/list(chat:room//detail:home)?tag=a&tag=b#top
 * route.link({ to: list, params: { teamId: 5 } }) // → /teams/5/list(chat:room//detail:home)
 * ```
 *
 * Why does reopening chat with the same content matter? After a commit with the browser and
 * router URLs aligned, Angular skips the identical URL by default. Moving chat to the end can
 * start a navigation instead. Recognition can restore the original outlet order, leaving a
 * duplicate history entry. Changing query or matrix key order can also trigger a navigation.
 * A last or lone outlet hides the move. With three siblings, even keeping the selected slot
 * can hide a swap of its neighbors.
 *
 * Three parts decide the result. The anchor is the primary path a named outlet hangs from,
 * counted in decoded primary segments, matrix params ignored. The siblings are the named outlets
 * under one parent at an anchor, in the order the current URL gives them. The row is SPEC §6's composition row
 * that the action selects: a primary destination, a branch whose concrete anchor is on the
 * current path, a branch whose anchor isn't, or a close.
 *
 * The laws. Composition: for every admitted current URL and action, `compose` returns a tree
 * whose primary segments, matrix params, named outlets in order at every anchor, subtrees, query
 * and fragment follow the row, where a replaced outlet keeps its place among its siblings, only a
 * new outlet is appended after them, and every surviving sibling keeps its relative order
 * (SPEC §6 "Composition with the current URL"; decision by Theophilos Matzavinos, 16 December
 * 2026). Where the row gives B's own URL, an identical reopen or a close with nothing to close,
 * every call keeps B's exact serialization if it reads back. A pathless primary child alone
 * under its anchor can produce a double slash that loses its contents. Omit that redundant
 * level in the result. Append a new name to the outermost list at its position and keep
 * occupied parents separate (Theophilos Matzavinos, 20 December 2026). At position zero
 * Angular would write / and lose the path. Return one list, inner siblings first, when
 * the remaining names are distinct across all lists. Keep every list separate if any name
 * repeats (Theophilos Matzavinos, 21 and 24 December 2026).
 * Independence: neither input changes, even in which parts a caller can still edit.
 * The result shares no tree, group, child map,
 * segment list, segment, matrix map, query map or repeated query array with either input or with
 * an earlier result, so editing the result changes nothing else (SPEC §6: "It never mutates B or
 * shares a group, segment or parameter map with it"; `compose`'s contract: "either input").
 * Reading the tree: Angular's default serializer writes the result, and parsing that URL gives
 * back the same decoded tree where representable and the same query and fragment in every
 * case. The URL must serialize the same way again. A broken composition opens
 * a duplicate history entry, drops or misplaces a panel, or loses the page's query. A broken
 * independence edits the router's current URL through a link. A broken read-back hands Angular
 * a tree that no URL describes.
 *
 * How the oracle knows: a history is a set of choices over small pools of words, outlets, query
 * pairs and matrix params. `resolve` turns it into a plan: the current URL and the action, both
 * as decoded data (primary segments with matrix params, named outlets with their position and
 * parent and subtree, query pairs, fragment). The model reads that plan alone and applies the row to it; it
 * never calls Angular's parser or serializer, or any router function. The driver spells the plan
 * as URL text with an independent percent-encoder, has Angular's default parser build the input
 * trees, checks that they hold exactly the planned data, records each input's URL before the
 * first call and calls `compose`. A repeat runs twice on the same operands, then twice on
 * fresh ones. The first pair tries to edit the earlier result between calls, leaving any
 * parts borrowed from an input alone so the next call still sees the plan. The second keeps
 * it intact so an implementation that reuses only unchanged data must also produce independent
 * links. Both pairs retain the earlier public maps. Each call records decoded data, the
 * public segment and query map reads (even for an empty query), serialization and read-back, which
 * objects it shares with the inputs and earlier result, and the inputs' state after the call
 * and any edit. The check of each law compares those observations with the model, or, for read-back,
 * with each other. Whether the row gives B's own URL comes from the plan alone, never from what
 * `compose` returned. Only a name repeated across expected root lists puts the path beyond
 * Angular’s default serializer. The full result and independence checks still apply.
 *
 * Limits: a direct edit of a name held by multiple parents at one position is not drawn. An outlet named like an array index (`"1"`) is not drawn; Angular's child map is a
 * plain object, which lists such names first in numeric order whatever order the URL gives. The
 * result may write query keys and matrix params in any order except on an identical on-path
 * reopen or a close that removes nothing with a readable base. Even a primary target equal to B
 * has that freedom.
 * Both inputs must retain their own order regardless of the result.
 * The typed target, retained keys and Angular's navigation are other oracles' and the outlets
 * suite's; a branch target is always one named outlet at the end of its anchor, with no query or
 * fragment, as `createUrl` writes it. Generated catchall anchors, custom serializers, two opened
 * outlets at once, zero-segment named groups and subtrees beyond an inner outlet and its pathless parent aren't
 * drawn. Matrix params and nested groups in a branch target exercise the helper directly.
 */
import { isDeepStrictEqual } from "node:util";
import {
  convertToParamMap,
  DefaultUrlSerializer,
  type ParamMap,
  PRIMARY_OUTLET,
  UrlSegment,
  UrlSegmentGroup,
  UrlTree,
} from "@angular/router";
import type { Observation } from "@tanstack/oracles";
import { violation } from "@tanstack/oracles";
import fc from "fast-check";
import { compose, type Composition } from "../_generated/src/compose.js";

const serializer = new DefaultUrlSerializer();

// ---------------------------------------------------------------- pools
// Small pools, so prefixes and outlet names collide often. "user:1" carries a colon, "a b" a
// space, "é" a multibyte letter and "(x)" the outlet syntax; the driver percent-encodes them.

export const words = [
  "teams",
  "4",
  "5",
  "list",
  "products",
  "item",
  "3",
  "1",
  "chat",
  "7",
  "8",
  "plain",
  "settings",
  "account",
  "profile",
  "help",
  "a",
  "b",
  "unknown",
  "path",
  "user:1",
  "a b",
  "é",
  "(x)",
  "y",
  "c",
  "d",
  "room",
  "home",
  "e",
  "x",
  "n",
  "f",
] as const;
export const outlets = ["chat", "detail", "aside", "extra", "notes", "feed"] as const;
export const innerOutlets = ["x", "side", "detail"] as const;
export const matrixKeys = ["view", "tab"] as const;
export const matrixValues = ["grid", "specs", "list", ""] as const;
export const queryKeys = ["sort", "page", "x", "old", "new", "q", "tag", "a b", "z", "a"] as const;
export const queryValues = ["price", "2", "1", "4", "a", "b", "", "x&y", "3"] as const;
export const fragments = [null, "", "top", "end", "old", "new", "keep", "f", "a b"] as const;

type Word = (typeof words)[number];
type Outlet = (typeof outlets)[number];
type InnerOutlet = (typeof innerOutlets)[number];
type MatrixKey = (typeof matrixKeys)[number];
type MatrixValue = (typeof matrixValues)[number];
type QueryKey = (typeof queryKeys)[number];
type QueryValue = (typeof queryValues)[number];
type Fragment = (typeof fragments)[number];

// ---------------------------------------------------------------- histories
// A history is choices only. Positions and prefix lengths are drawn as small numbers that
// `resolve` reduces modulo the current path's length plus one, so every draw is legal.

/** A matrix param on the segment at `index` (modulo the path's length). */
export type MatrixSpec = readonly [index: number, key: MatrixKey, value: MatrixValue];

/** A named outlet's subtree: segments, and optionally one inner named outlet beside a primary child. */
export interface SubtreeSpec {
  readonly segments: readonly Word[];
  readonly matrix: readonly MatrixSpec[];
  readonly primary: readonly Word[];
  readonly primaryMatrix?: readonly MatrixSpec[];
  readonly innerMatrix?: readonly MatrixSpec[];
  readonly inner: readonly (readonly [InnerOutlet, readonly Word[]])[];
}

export interface NamedSpec {
  /** Put the inner outlet under a pathless child, optionally beside a namesake. */
  readonly children?: "wrapped" | "twins";
  readonly at: number;
  readonly outlet: Outlet;
  readonly subtree: SubtreeSpec;
}

export interface ActionSpec {
  readonly kind: "primary" | "branch" | "close";
  /** How many of the current path's segments the target's path starts with. */
  readonly keep: number;
  /** The target's segments after those. */
  readonly tail: readonly Word[];
  /** Whether the driver spells the target with every byte percent-encoded. */
  readonly escaped: boolean;
  readonly matrix: readonly MatrixSpec[];
  readonly outlet: Outlet;
  readonly subtree: SubtreeSpec;
  /** For a close: which entries of its anchor pattern are scalars, by position. */
  readonly scalars: readonly boolean[];
  readonly query: readonly (readonly [QueryKey, QueryValue])[];
  readonly fragment: Fragment;
}

export interface History {
  readonly primary: readonly Word[];
  readonly matrix: readonly MatrixSpec[];
  readonly named: readonly NamedSpec[];
  /** A separate parent reached through a pathless primary child. */
  readonly wrapped?: NamedSpec;
  /** At the root a peer can begin the next list down the pathless primary chain. */
  readonly wrappedPeers?: readonly (Pick<NamedSpec, "outlet" | "subtree"> & {
    readonly nextList?: boolean;
  })[];
  readonly query: readonly (readonly [QueryKey, QueryValue])[];
  readonly fragment: Fragment;
  readonly action: ActionSpec;
  readonly calls: 1 | 2;
}

const word = fc.constantFrom(...words);
const matrixSpec = fc.tuple(
  fc.nat({ max: 3 }),
  fc.constantFrom(...matrixKeys),
  fc.constantFrom(...matrixValues),
);
const matrixSpecs = fc.array(matrixSpec, { maxLength: 2 });
const subtreeSpec = fc.record(
  {
    segments: fc.array(word, { minLength: 1, maxLength: 3 }),
    matrix: matrixSpecs,
    primary: fc.array(word, { maxLength: 2 }),
    primaryMatrix: matrixSpecs,
    innerMatrix: matrixSpecs,
    inner: fc.array(
      fc.tuple(fc.constantFrom(...innerOutlets), fc.array(word, { minLength: 1, maxLength: 2 })),
      { maxLength: 1 },
    ),
  },
  { requiredKeys: ["segments", "matrix", "primary", "inner"] },
);
const queryPairs = (maxLength: number) =>
  fc.array(fc.tuple(fc.constantFrom(...queryKeys), fc.constantFrom(...queryValues)), {
    maxLength,
  });

// Keep 0 through 3 as the existing choices of a positive wrapped position.
// One additional draw reaches the root, even with no primary segments.
export const rootParent = 4;
const namedSpec = (max: number) =>
  fc.record(
    {
      at: fc.nat({ max }),
      outlet: fc.constantFrom(...outlets),
      subtree: subtreeSpec,
      children: fc.constantFrom("wrapped" as const, "twins" as const),
    },
    { requiredKeys: ["at", "outlet", "subtree"] },
  );

export const historyArbitrary: fc.Arbitrary<History> = fc.record(
  {
    primary: fc.array(word, { maxLength: 3 }),
    matrix: matrixSpecs,
    named: fc.array(namedSpec(3), { maxLength: 4 }),
    wrapped: namedSpec(rootParent),
    wrappedPeers: fc.array(
      fc.record(
        { outlet: fc.constantFrom(...outlets), subtree: subtreeSpec, nextList: fc.boolean() },
        { requiredKeys: ["outlet", "subtree"] },
      ),
      { maxLength: 3 },
    ),
    query: queryPairs(4),
    fragment: fc.constantFrom(...fragments),
    action: fc.record({
      kind: fc.constantFrom("primary" as const, "branch" as const, "close" as const),
      keep: fc.nat({ max: 3 }),
      tail: fc.array(word, { maxLength: 2 }),
      escaped: fc.boolean(),
      matrix: matrixSpecs,
      outlet: fc.constantFrom(...outlets),
      subtree: subtreeSpec,
      scalars: fc.array(fc.boolean(), { maxLength: 5 }),
      query: queryPairs(3),
      fragment: fc.constantFrom(...fragments),
    }),
    calls: fc.constantFrom(1 as const, 2 as const),
  },
  { requiredKeys: ["primary", "matrix", "named", "query", "fragment", "action", "calls"] },
);

// ---------------------------------------------------------------- plans
// Decoded URL data: what a URL means, independent of its spelling or of Angular's classes.

export interface Seg {
  readonly path: string;
  readonly matrix: readonly (readonly [string, string])[];
}

export interface Subtree {
  readonly segments: readonly Seg[];
  readonly primary: Subtree | null;
  readonly named: readonly (readonly [string, Subtree])[];
}

/** A named outlet below the first `position` primary segments; list order is sibling order. */
export interface Branch {
  /** Number of pathless primary children between this list and its anchor. */
  readonly wrapped?: number;
  readonly position: number;
  readonly outlet: string;
  readonly subtree: Subtree;
}

export type QueryEntry = readonly [string, string | readonly string[]];

export interface Url {
  readonly primary: readonly Seg[];
  readonly named: readonly Branch[];
  readonly query: readonly QueryEntry[];
  readonly fragment: string | null;
}

export type Pattern = readonly (
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "scalar"; readonly name: string }
)[];

export type Action =
  | { readonly kind: "primary"; readonly target: Url }
  | {
      readonly kind: "branch";
      readonly anchor: readonly Seg[];
      readonly outlet: string;
      readonly subtree: Subtree;
    }
  | { readonly kind: "close"; readonly outlet: string; readonly pattern: Pattern };

export interface Plan {
  readonly base: Url;
  readonly action: Action;
  readonly escaped: boolean;
  readonly calls: 1 | 2;
}

/** The position a named spec takes on a path of `length` segments. */
export function positionOf(at: number, length: number): number {
  return at % (length + 1);
}

function segments(texts: readonly string[], matrix: readonly MatrixSpec[]): Seg[] {
  const result: { path: string; matrix: [string, string][] }[] = [];

  for (const path of texts) {
    result.push({ path, matrix: [] });
  }

  // A key a segment already has keeps its first value, as one spelling of the URL can only
  // carry one.
  for (const [index, key, value] of matrix) {
    if (result.length === 0) {
      break;
    }

    const segment = result[index % result.length];
    const isNewKey = !segment.matrix.some(([existing]) => existing === key);

    if (isNewKey) {
      segment.matrix.push([key, value]);
    }
  }

  return result;
}

// One inner outlet beside a primary child, or the primary words joined to the segments: a group
// with a primary child alone is the same URL as one group with more segments.
function subtreeOf(spec: SubtreeSpec): Subtree {
  if (spec.inner.length === 0) {
    return {
      segments: segments([...spec.segments, ...spec.primary], spec.matrix),
      primary: null,
      named: [],
    };
  }

  let primary: Subtree | null = null;

  if (spec.primary.length > 0) {
    primary = {
      segments: segments(spec.primary, spec.primaryMatrix ?? []),
      primary: null,
      named: [],
    };
  }

  return {
    segments: segments(spec.segments, spec.matrix),
    primary,
    named: spec.inner.map(([outlet, texts]) => [
      outlet,
      { segments: segments(texts, spec.innerMatrix ?? []), primary: null, named: [] },
    ]),
  };
}

function nativeSubtree(spec: Omit<NamedSpec, "at">): Subtree {
  const group = subtreeOf(spec.subtree);
  if (!spec.children || group.named.length === 0) {
    return group;
  }

  const name = group.named[0][0];
  const peer = { segments: segments(["e"], []), primary: null, named: [] };

  return {
    segments: group.segments,
    primary: { ...group, segments: [] },
    named: spec.children === "twins" ? [[name, peer]] : [],
  };
}

// Repeated keys make one entry with every value, in order; the first appearance sets its place.
function queryOf(pairs: readonly (readonly [string, string])[]): QueryEntry[] {
  const entries: [string, string | string[]][] = [];

  for (const [key, value] of pairs) {
    const entry = entries.find(([existing]) => existing === key);

    if (entry === undefined) {
      entries.push([key, value]);
    } else if (typeof entry[1] === "string") {
      entry[1] = [entry[1], value];
    } else {
      entry[1].push(value);
    }
  }

  return entries;
}

export function resolve(history: History): Plan {
  const primary = segments(history.primary, history.matrix);
  const named: Branch[] = [];

  // One outlet name per parent. A pathless primary child has a separate set of siblings.
  for (const spec of history.named) {
    const position = positionOf(spec.at, primary.length);
    const isTaken = named.some(
      (branch) => branch.position === position && branch.outlet === spec.outlet,
    );

    if (!isTaken) {
      named.push({ position, outlet: spec.outlet, subtree: nativeSubtree(spec) });
    }
  }

  const base: Url = {
    primary,
    named,
    query: queryOf(history.query),
    fragment: history.fragment,
  };
  const spec = history.action;
  const keep = positionOf(spec.keep, primary.length);
  const texts = [...primary.slice(0, keep).map((segment) => segment.path), ...spec.tail];
  let action: Action;

  switch (spec.kind) {
    case "primary":
      action = {
        kind: "primary",
        target: {
          primary: segments(texts, spec.matrix),
          named: [],
          query: queryOf(spec.query),
          fragment: spec.fragment,
        },
      };
      break;
    case "branch":
      action = {
        kind: "branch",
        anchor: segments(texts, spec.matrix),
        outlet: spec.outlet,
        subtree: subtreeOf(spec.subtree),
      };
      break;
    case "close":
      action = {
        kind: "close",
        outlet: spec.outlet,
        pattern: texts.map((text, index) => {
          if (spec.scalars[index] === true) {
            return { kind: "scalar", name: `p${index}` };
          }

          return { kind: "static", text };
        }),
      };
      break;
  }

  // An unrelated action can preserve two same-name outlets without deciding which one
  // a direct edit of that name would mean.
  const wrapped = history.wrapped;

  if (wrapped && (wrapped.at === rootParent || primary.length > 0)) {
    let position = 0;
    if (wrapped.at !== rootParent) {
      position = 1 + (wrapped.at % primary.length);
    }
    let depth = 1;
    const siblings = new Set<Outlet>();
    function add(child: Pick<NamedSpec, "outlet" | "subtree">) {
      const selectsName =
        action.kind !== "primary" && action.outlet === child.outlet && texts.length === position;
      const taken = named.some(
        (branch) => branch.position === position && branch.outlet === child.outlet,
      );
      if (siblings.has(child.outlet) || (selectsName && taken)) {
        return;
      }

      siblings.add(child.outlet);
      named.push({
        position,
        outlet: child.outlet,
        wrapped: depth,
        subtree: nativeSubtree(child),
      });
    }

    add(wrapped);
    for (const peer of history.wrappedPeers ?? []) {
      if (position === 0 && peer.nextList && siblings.size > 0) {
        depth++;
        siblings.clear();
      }
      add(peer);
    }
  }

  return { base, action, escaped: spec.escaped, calls: history.calls };
}

// ---------------------------------------------------------------- model
// SPEC §6's rows over decoded data, with sibling order from the 16 December 2026 decision.

/** What a decoded segment looks like to a check: its path and its matrix params by key. */
export type SegmentView = readonly [path: unknown, matrix: readonly (readonly [string, unknown])[]];

export interface GroupView {
  readonly segments: readonly SegmentView[];
  readonly primary: GroupView | null;
  readonly named: readonly (readonly [string, GroupView])[];
}

/** A tree as primary segments, named outlets by anchor in sibling order, query and fragment. */
export interface FlatView {
  readonly primary: readonly SegmentView[];
  readonly named: readonly (readonly [number, readonly (readonly [string, GroupView])[]])[];
  readonly query: readonly (readonly [string, unknown])[];
  readonly fragment: unknown;
}

export interface Expected {
  readonly calls: number;
  readonly tree: FlatView;
  /** Whether the row preserves B and its default serialization reads back. */
  readonly keepsUrl: boolean;
}

function byKey<T extends readonly [string, unknown]>(entries: readonly T[]): T[] {
  return [...entries].sort(([a], [b]) => {
    if (a < b) {
      return -1;
    }

    if (a > b) {
      return 1;
    }

    return 0;
  });
}

function segmentView(segment: Seg): SegmentView {
  return [segment.path, byKey(segment.matrix)];
}

function subtreeView(subtree: Subtree): GroupView {
  let primary: GroupView | null = null;

  if (subtree.primary !== null) {
    primary = subtreeView(subtree.primary);
  }

  return {
    segments: subtree.segments.map(segmentView),
    primary,
    named: subtree.named.map(([outlet, child]) => [outlet, subtreeView(child)]),
  };
}

/** The decoded view of a planned URL, as the driver's reading of a tree gives it. */
export function flatOf(url: Url): FlatView {
  const positions = [...new Set(url.named.map((branch) => branch.position))].sort((a, b) => a - b);
  const named: [number, [string, GroupView][]][] = [];

  for (const position of positions) {
    const depths = new Set<number>();
    for (const branch of url.named) {
      if (branch.position === position) {
        depths.add(branch.wrapped ?? 0);
      }
    }

    for (const depth of [...depths].sort((a, b) => a - b)) {
      const siblings: [string, GroupView][] = [];

      for (const branch of url.named) {
        if (branch.position === position && (branch.wrapped ?? 0) === depth) {
          siblings.push([branch.outlet, subtreeView(branch.subtree)]);
        }
      }

      if (siblings.length > 0) {
        named.push([position, siblings]);
      }
    }
  }

  return {
    primary: url.primary.map(segmentView),
    named,
    query: byKey(url.query),
    fragment: url.fragment,
  };
}

/** Whether two primary paths have the same decoded segments, matrix params aside. */
export function samePaths(a: readonly Seg[], b: readonly Seg[]): boolean {
  return a.length === b.length && a.every((segment, index) => segment.path === b[index].path);
}

// SPEC §6: "each of B's branches at position n kept when B's first n primary segments equal T's".
function kept(base: Url, path: readonly Seg[]): Branch[] {
  return base.named.filter(
    (branch) =>
      branch.position <= path.length &&
      samePaths(base.primary.slice(0, branch.position), path.slice(0, branch.position)),
  );
}

// SPEC §6. A replacement keeps its parent. A new name follows the outermost list at its position.
// If the only outlets are wrapped, they share one list with the new name once unwrapped.
function placed(named: readonly Branch[], opened: Branch): Branch[] {
  const index = named.findIndex(
    (branch) => branch.position === opened.position && branch.outlet === opened.outlet,
  );

  if (index === -1) {
    const first = named.find((branch) => branch.position === opened.position);
    if (first?.wrapped) {
      return [...named, { ...opened, wrapped: first.wrapped }];
    }

    return [...named, opened];
  }

  const result = [...named];

  result[index] = { ...named[index], subtree: opened.subtree };

  return result;
}

/** The URL SPEC §6's row gives for the plan. */
export function composed(plan: Plan): Url {
  const { base, action } = plan;

  switch (action.kind) {
    case "primary":
      return { ...action.target, named: kept(base, action.target.primary) };
    case "branch": {
      const position = action.anchor.length;
      const opened = { position, outlet: action.outlet, subtree: action.subtree };
      const isOnPath =
        position <= base.primary.length &&
        samePaths(base.primary.slice(0, position), action.anchor);

      if (isOnPath) {
        return { ...base, named: placed(base.named, opened) };
      }

      return {
        primary: action.anchor,
        named: placed(kept(base, action.anchor), opened),
        query: [],
        fragment: null,
      };
    }
    case "close": {
      const position = action.pattern.length;

      if (!closes(base, action.pattern)) {
        return base;
      }

      return {
        ...base,
        named: base.named.filter(
          (branch) => !(branch.position === position && branch.outlet === action.outlet),
        ),
      };
    }
  }
}

/** Whether a close's anchor pattern matches the current path: a static entry equals its segment. */
export function closes(base: Url, pattern: Pattern): boolean {
  return (
    pattern.length <= base.primary.length &&
    pattern.every(
      (entry, index) => entry.kind === "scalar" || entry.text === base.primary[index].path,
    )
  );
}

/**
 * Whether SPEC §6 gives B's own URL: a branch on the current path that reopens its outlet with
 * the subtree it shows, or a close with nothing to close. Every other row leaves the order of
 * query keys and matrix params free, even when a primary target coincides with B.
 */
export function isNoOp(plan: Plan): boolean {
  const { base, action } = plan;

  switch (action.kind) {
    case "primary":
      return false;
    case "branch":
      return isOnPath(base, action.anchor) && reopened(base, action) !== undefined;
    case "close": {
      const position = action.pattern.length;

      return (
        !closes(base, action.pattern) ||
        !base.named.some(
          (branch) => branch.position === position && branch.outlet === action.outlet,
        )
      );
    }
  }
}

// SPEC §6. Without any peers, a pathless primary child writes a double slash.
// This can happen on the primary path or inside a named group.
function redundantChild({ subtree }: Branch) {
  return subtree.named.length === 0 && subtree.primary?.segments.length === 0;
}

export function keepsBaseUrl(plan: Plan): boolean {
  const { named } = plan.base;
  const inner = named.find((branch) => branch.wrapped);
  const readable =
    !inner ||
    (inner.position > 0 &&
      named.some((branch) => branch.position === inner.position && !branch.wrapped));

  return isNoOp(plan) && readable && !named.some(redundantChild);
}

/** Whether a branch's anchor is B's first segments, matrix params aside. */
export function isOnPath(base: Url, anchor: readonly Seg[]): boolean {
  return (
    anchor.length <= base.primary.length && samePaths(base.primary.slice(0, anchor.length), anchor)
  );
}

/** B's branch that a branch action reopens with the very subtree it shows, if there is one. */
function reopened(base: Url, action: Extract<Action, { kind: "branch" }>): Branch | undefined {
  return base.named.find(
    (branch) =>
      branch.position === action.anchor.length &&
      branch.outlet === action.outlet &&
      isDeepStrictEqual(branch.subtree, action.subtree),
  );
}

// A single child map cannot carry both entries. Decide from the modeled
// result, before looking at anything Angular writes or reads.
export function repeatedRoot(tree: FlatView): boolean {
  const seen = new Set<string>();
  for (const [position, siblings] of tree.named) {
    if (position !== 0) {
      break;
    }
    for (const [name] of siblings) {
      if (seen.has(name)) {
        return true;
      }
      seen.add(name);
    }
  }
  return false;
}

export function model(plan: Plan): Expected {
  const url = composed(plan);
  const named = url.named.map((branch) => {
    const { subtree } = branch;
    if (redundantChild(branch) && subtree.primary) {
      return { ...branch, subtree: { ...subtree.primary, segments: subtree.segments } };
    }
    return branch;
  });

  // SPEC §6. The row chooses the survivors and their slots first. At the
  // root the wrapped siblings come first when the lists can share one map.
  const tree = flatOf({ ...url, named });
  const roots = tree.named.filter(([position]) => position === 0);
  if (roots.length > 1 && !repeatedRoot(tree)) {
    const siblings: (readonly [string, GroupView])[] = [];
    for (const [, list] of roots) {
      siblings.unshift(...list);
    }
    return {
      calls: plan.calls,
      tree: { ...tree, named: [[0, siblings], ...tree.named.slice(roots.length)] },
      keepsUrl: keepsBaseUrl(plan),
    };
  }

  return { calls: plan.calls, tree, keepsUrl: keepsBaseUrl(plan) };
}

// ---------------------------------------------------------------- driver
// Input text from an independent percent-encoder; Angular's default parser builds the trees.

const unreserved = /^[A-Za-z0-9_.~-]$/;

// Every byte but an unreserved ASCII character as %HH, or every byte when `escaped`.
function percent(text: string, escaped: boolean): string {
  let spelled = "";

  for (const byte of new TextEncoder().encode(text)) {
    const character = String.fromCharCode(byte);

    if (!escaped && unreserved.test(character)) {
      spelled += character;
    } else {
      spelled += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }

  return spelled;
}

function spellSegment(segment: Seg, escaped: boolean): string {
  let text = percent(segment.path, escaped);

  for (const [key, value] of segment.matrix) {
    text += `;${percent(key, escaped)}=${percent(value, escaped)}`;
  }

  return text;
}

function spellSubtree(subtree: Subtree, escaped: boolean): string {
  const head = subtree.segments.map((segment) => spellSegment(segment, escaped)).join("/");

  if (subtree.named.length === 0 && subtree.primary === null) {
    return head;
  }

  const parts: string[] = [];

  if (subtree.primary !== null) {
    parts.push(spellSubtree(subtree.primary, escaped));
  }

  for (const [outlet, child] of subtree.named) {
    parts.push(`${outlet}:${spellSubtree(child, escaped)}`);
  }

  return `${head}/(${parts.join("//")})`;
}

function spellOutlets(url: Url, position: number, escaped: boolean, depth = 0): string[] {
  const parts: string[] = [];

  for (const branch of url.named) {
    if (branch.position === position && (branch.wrapped ?? 0) === depth) {
      parts.push(`${branch.outlet}:${spellSubtree(branch.subtree, escaped)}`);
    }
  }

  return parts;
}

// The primary path from `from` on, with the outlets of every deeper anchor in parentheses.
function spellPrimary(url: Url, from: number, escaped: boolean): string {
  const length = url.primary.length;
  let next = length + 1;

  for (const branch of url.named) {
    if (branch.position > from && branch.position < next) {
      next = branch.position;
    }
  }

  if (next > length) {
    return url.primary
      .slice(from)
      .map((segment) => spellSegment(segment, escaped))
      .join("/");
  }

  const head = url.primary
    .slice(from, next)
    .map((segment) => spellSegment(segment, escaped))
    .join("/");
  const parts: string[] = [];

  if (next < length) {
    parts.push(spellPrimary(url, next, escaped));
  }

  const inner = spellOutlets(url, next, escaped, 1);
  const outer = spellOutlets(url, next, escaped);
  parts.push(...inner);

  if (inner.length > 0) {
    return `${head}/(${[`/(${parts.join("//")})`, ...outer].join("//")})`;
  }

  parts.push(...outer);

  return `${head}/(${parts.join("//")})`;
}

/** URL text Angular's default parser reads as `url`. */
export function spellUrl(url: Url, escaped: boolean): string {
  let text = "/";
  let primary = spellPrimary(url, 0, escaped);
  let deepest = 0;
  for (const branch of url.named) {
    if (branch.position === 0) {
      deepest = Math.max(deepest, branch.wrapped ?? 0);
    }
  }
  for (let depth = deepest; depth > 0; depth--) {
    const siblings = spellOutlets(url, 0, escaped, depth);
    if (primary) {
      siblings.unshift(primary);
    }
    primary = `/(${siblings.join("//")})`;
  }

  const root = spellOutlets(url, 0, escaped);
  if (deepest > 0) {
    root.unshift(primary);
  } else {
    text += primary;
  }

  if (root.length > 0) {
    text += `(${root.join("//")})`;
  }

  const pairs: string[] = [];

  for (const [key, value] of url.query) {
    const values = typeof value === "string" ? [value] : value;

    for (const each of values) {
      pairs.push(`${percent(key, escaped)}=${percent(each, escaped)}`);
    }
  }

  if (pairs.length > 0) {
    text += `?${pairs.join("&")}`;
  }

  if (url.fragment !== null) {
    text += `#${percent(url.fragment, escaped)}`;
  }

  return text;
}

/** The destination URL a plan's open action hands `compose`, as decoded data. */
export function targetOf(action: Action): Url | undefined {
  switch (action.kind) {
    case "primary":
      return action.target;
    case "branch":
      return {
        primary: action.anchor,
        named: [{ position: action.anchor.length, outlet: action.outlet, subtree: action.subtree }],
        query: [],
        fragment: null,
      };
    case "close":
      return undefined;
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }

  return String(error);
}

function data(value: unknown): unknown {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
    return value;
  }

  if (value === undefined) {
    return { undefined: true };
  }

  if (Array.isArray(value)) {
    return value.map(data);
  }

  return { other: Object.prototype.toString.call(value) };
}

function readSegment(segment: UrlSegment): SegmentView {
  return [
    data(segment.path),
    byKey(Object.entries(segment.parameters).map(([k, v]) => [k, data(v)])),
  ];
}

function readGroup(group: UrlSegmentGroup): GroupView {
  const named: [string, GroupView][] = [];
  let primary: GroupView | null = null;

  for (const [outlet, child] of Object.entries(group.children)) {
    if (outlet === PRIMARY_OUTLET) {
      primary = readGroup(child);
    } else {
      named.push([outlet, readGroup(child)]);
    }
  }

  return { segments: group.segments.map(readSegment), primary, named };
}

function readQuery(tree: UrlTree): (readonly [string, unknown])[] {
  return byKey(Object.entries(tree.queryParams).map(([key, value]) => [key, data(value)]));
}

/**
 * A tree as decoded data: the primary segments along the primary children, and the named
 * children of each group under the number of primary segments above them. Two groups at one
 * position stay two entries, so a split the URL can't show still differs.
 */
export function readFlat(tree: UrlTree): FlatView {
  const primary: SegmentView[] = [];
  const named: [number, [string, GroupView][]][] = [];

  for (
    let group: UrlSegmentGroup | undefined = tree.root;
    group !== undefined;
    group = group.children[PRIMARY_OUTLET]
  ) {
    primary.push(...group.segments.map(readSegment));

    const siblings: [string, GroupView][] = [];

    for (const [outlet, child] of Object.entries(group.children)) {
      if (outlet !== PRIMARY_OUTLET) {
        siblings.push([outlet, readGroup(child)]);
      }
    }

    if (siblings.length > 0) {
      named.push([primary.length, siblings]);
    }
  }

  return { primary, named, query: readQuery(tree), fragment: data(tree.fragment) };
}

/** A whole tree as nested decoded data: what read-back compares. */
export interface TreeView {
  readonly root: GroupView;
  readonly query: readonly (readonly [string, unknown])[];
  readonly fragment: unknown;
}

function readTree(tree: UrlTree): TreeView {
  return { root: readGroup(tree.root), query: readQuery(tree), fragment: data(tree.fragment) };
}

type Kind =
  | "tree"
  | "group"
  | "children"
  | "segments"
  | "segment"
  | "matrix"
  | "query"
  | "query array";

// Walk the stored data without initializing either input's lazy queryParamMap.
function mutables(tree: UrlTree): Map<object, Kind> {
  const found = new Map<object, Kind>([[tree, "tree"]]);

  function walk(group: UrlSegmentGroup) {
    found.set(group, "group");
    found.set(group.children, "children");
    found.set(group.segments, "segments");

    for (const segment of group.segments) {
      found.set(segment, "segment");
      found.set(segment.parameters, "matrix");
    }

    for (const child of Object.values(group.children)) {
      walk(child);
    }
  }

  walk(tree.root);
  found.set(tree.queryParams, "query");

  for (const value of Object.values(tree.queryParams)) {
    if (Array.isArray(value)) {
      found.set(value, "query array");
    }
  }

  return found;
}

function groupsOf(tree: UrlTree): UrlSegmentGroup[] {
  const groups: UrlSegmentGroup[] = [];

  for (const [object, kind] of mutables(tree)) {
    if (kind === "group") {
      groups.push(object as UrlSegmentGroup);
    }
  }

  return groups;
}

// Whether every group's parent is the group whose children hold it, and the root's is none.
function parentsHold(tree: UrlTree): boolean {
  if (tree.root.parent !== null) {
    return false;
  }

  return groupsOf(tree).every((group) =>
    Object.values(group.children).every((child) => child.parent === group),
  );
}

// A frozen input still has the same URL and identities. Observe the caller's ability to
// extend objects and change or delete existing properties without writing to either tree.
function integrity(object: object) {
  const restricted = [];

  for (const key of Object.getOwnPropertyNames(object)) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);

    if (descriptor && (!descriptor.configurable || !descriptor.writable)) {
      restricted.push({
        key,
        configurable: descriptor.configurable,
        writable: descriptor.writable,
      });
    }
  }

  return { extensible: Object.isExtensible(object), restricted };
}

// Angular can write just / for the path while a segment's parameterMap.keys still
// exposes a reorder. Capture matrix keys on the inputs independently of URL spelling
// and decoded content. Fresh results may order their own keys differently.
interface Snapshot {
  readonly url: string | Unreadable;
  readonly content: TreeView;
  readonly matrixKeys: readonly string[][];
  readonly objects: readonly object[];
  readonly prototypes: readonly unknown[];
  readonly integrity: readonly ReturnType<typeof integrity>[];
  readonly parents: readonly (UrlSegmentGroup | null)[];
}

function snapshot(tree: UrlTree): Snapshot {
  const parts = mutables(tree);
  const objects = [...parts.keys()];
  const matrixKeys = [];
  for (const [object, kind] of parts) {
    if (kind === "matrix") {
      matrixKeys.push(Object.keys(object));
    }
  }

  return {
    url: attempt(() => serializer.serialize(tree)),
    content: readTree(tree),
    matrixKeys,
    objects,
    prototypes: objects.map((object) => Object.getPrototypeOf(object)),
    integrity: objects.map(integrity),
    parents: groupsOf(tree).map((group) => group.parent),
  };
}

/** Which properties of an input still match its snapshot. */
export interface Unchanged {
  readonly url: boolean;
  readonly content: boolean;
  readonly matrixOrder: boolean;
  readonly objects: boolean;
  readonly integrity: boolean;
  readonly parents: boolean;
}

function unchanged(before: Snapshot, tree: UrlTree): Unchanged {
  let after: Snapshot;

  // An input a call broke so far that it can't be walked has changed in every respect.
  try {
    after = snapshot(tree);
  } catch {
    return {
      url: false,
      content: false,
      matrixOrder: false,
      objects: false,
      integrity: false,
      parents: false,
    };
  }

  return {
    url: typeof before.url === "string" && after.url === before.url,
    content: isDeepStrictEqual(after.content, before.content),
    matrixOrder: isDeepStrictEqual(after.matrixKeys, before.matrixKeys),
    integrity:
      isDeepStrictEqual(after.integrity, before.integrity) &&
      after.prototypes.every((prototype, index) => prototype === before.prototypes[index]),
    objects:
      after.objects.length === before.objects.length &&
      after.objects.every((object, index) => object === before.objects[index]),
    parents:
      after.parents.length === before.parents.length &&
      after.parents.every((parent, index) => parent === before.parents[index]),
  };
}

// Angular caches the map over the first query record it sees. Even after a copy
// replaces that record, getAll can still expose the original repeated values.
function resultMutables(tree: UrlTree, inputs: ReadonlySet<object>): Map<object, Kind> {
  const found = mutables(tree);
  // A result can be an input itself. Record the sharing without warming its lazy map.
  if (inputs.has(tree)) {
    return found;
  }

  const map = attempt(() => tree.queryParamMap);

  // Composition reports a failed public read. Still check the underlying objects for sharing.
  if ("unreadable" in map) {
    return found;
  }

  for (const key of map.keys) {
    const values = map.getAll(key);
    // Scalars get a new wrapper on every read. Count each stored array once.
    if (values === map.getAll(key)) {
      found.set(values, "query array");
    }
  }

  return found;
}

// A public map can still read the old dictionary after its owner installs a copy.
// Try a key outside both key pools first, even on an empty dictionary. Never
// read an input's lazy map. Restore the dictionary before the next observation.
function readsFrom(maps: readonly ParamMap[], dictionary: object): boolean {
  const key = "added";
  if (maps.length === 0 || Object.hasOwn(dictionary, key) || maps.some((map) => map.has(key))) {
    return false;
  }

  const added = Reflect.defineProperty(dictionary, key, {
    value: "yes",
    enumerable: true,
    configurable: true,
  });
  if (!added) {
    // Even when insertion fails, writable or configurable data fields can change.
    // Replace the value in place. A deleted key couldn't be added back here.
    // Angular's get reads the first repeated value, so leave the array intact.
    for (const name of Object.getOwnPropertyNames(dictionary)) {
      const field = Object.getOwnPropertyDescriptor(dictionary, name);
      const replaceable = field && "value" in field && (field.writable || field.configurable);
      if (!replaceable) {
        continue;
      }

      const original: unknown = field.value;
      let value: string | string[];
      if (typeof original === "string") {
        value = original + "!";
      } else if (Array.isArray(original)) {
        value = [`${original[0]}!`, ...original.slice(1)];
      } else {
        continue;
      }

      const before = maps.map((map) => map.get(name));
      const changed = Reflect.defineProperty(dictionary, name, { value });
      if (!changed) {
        continue;
      }

      try {
        return maps.some((map, index) => map.get(name) !== before[index]);
      } finally {
        Object.defineProperty(dictionary, name, field);
      }
    }

    return false;
  }

  let visible;
  try {
    visible = maps.some((map) => map.has(key));
  } finally {
    Reflect.deleteProperty(dictionary, key);
  }
  if (Object.hasOwn(dictionary, key)) {
    throw new Error("could not restore the parameter dictionary");
  }
  return visible;
}

function sharedKinds(
  result: UrlTree,
  others: readonly UrlTree[],
  maps: readonly ParamMap[],
  inputs: ReadonlySet<object>,
): Kind[][] {
  const owned = resultMutables(result, inputs);

  return others.map((other) => {
    const kinds = new Set<Kind>();

    for (const [object, kind] of resultMutables(other, inputs)) {
      const shared = owned.get(object);

      if (shared !== undefined) {
        kinds.add(shared);
      } else if ((kind === "matrix" || kind === "query") && readsFrom(maps, object)) {
        kinds.add(kind);
      }
    }

    return [...kinds].sort();
  });
}

// Sharing is already recorded. Edit the independent parts even on a partially shared result.
function edit(tree: UrlTree, inputs: ReadonlySet<object>) {
  for (const [object, kind] of resultMutables(tree, inputs)) {
    if (inputs.has(object)) {
      continue;
    }

    try {
      switch (kind) {
        case "children":
          (object as Record<string, UrlSegmentGroup>)["edited"] = new UrlSegmentGroup([], {});
          break;
        case "segments":
          (object as UrlSegment[]).push(new UrlSegment("edited", {}));
          break;
        case "matrix":
        case "query":
          (object as Record<string, string>)["edited"] = "yes";
          break;
        case "query array":
          (object as string[]).push("edited");
          break;
        case "segment":
          (object as UrlSegment).path += "-edited";
          break;
        case "tree":
          (object as UrlTree).fragment = "edited";
          break;
        case "group":
          break;
      }
    } catch {
      // A frozen result keeps its part; the law doesn't promise an editable tree.
    }
  }
}

/** One call's observation. */
export interface CallObservation {
  readonly outcome:
    | { readonly threw: string }
    | {
        readonly returned: {
          readonly isTree: boolean;
          readonly segments: ReturnType<typeof publicReads> | Unreadable;
          readonly flat: FlatView | string;
          /** Angular's default serialization of the result. */
          readonly url: string | Unreadable;
        };
      };
  readonly readBack:
    | {
        readonly first: string;
        readonly second: string;
        readonly tree: TreeView;
        readonly reread: TreeView;
      }
    | { readonly failed: string }
    | null;
  readonly shared: readonly (readonly Kind[])[] | Unreadable;
  readonly parents: boolean | Unreadable | null;
  readonly afterCall: readonly Unchanged[];
  readonly afterEdit: readonly Unchanged[];
  readonly sharedWithEarlier: readonly Kind[] | Unreadable;
}

/** A result the driver couldn't walk: a missing list or map where a tree has one. */
export interface Unreadable {
  readonly unreadable: string;
}

function attempt<T>(read: () => T): T | Unreadable {
  try {
    return read();
  } catch (error) {
    return { unreadable: describe(error) };
  }
}

/** The planned trees as Angular's default parser builds them, checked against the plan. */
export function inputsOf(plan: Plan): { base: UrlTree; input: Composition; trees: UrlTree[] } {
  const base = serializer.parse(spellUrl(plan.base, false));
  const target = targetOf(plan.action);

  // The premise: the parsed trees hold exactly the planned data. A mismatch is the harness's.
  if (!isDeepStrictEqual(readFlat(base), flatOf(plan.base))) {
    throw new Error(`premise: ${spellUrl(plan.base, false)} doesn't parse to the planned URL`);
  }

  if (target === undefined) {
    const action = plan.action as Extract<Action, { kind: "close" }>;

    return {
      base,
      input: { close: { outlet: action.outlet, anchor: action.pattern } },
      trees: [base],
    };
  }

  const open = serializer.parse(spellUrl(target, plan.escaped));

  if (!isDeepStrictEqual(readFlat(open), flatOf(target))) {
    throw new Error(`premise: ${spellUrl(target, plan.escaped)} doesn't parse to the planned URL`);
  }

  return { base, input: { open }, trees: [base, open] };
}

// Read through the public Angular API, even when plain fields serialize correctly.
// A fresh segment gives the text in the result's own matrix order. The model separately
// compares all paths and entries. Never populate a lazy cache on a borrowed input.
function publicValues(text: string, map: ParamMap, keys: string[]) {
  const values = [];

  for (const key of keys) {
    values.push([map.has(key), data(map.get(key)), data(map.getAll(key))]);
  }

  return { text: data(text), keys: [...map.keys].sort().map(data), values };
}

function publicReads(tree: UrlTree, inputs: ReadonlySet<object>, maps: ParamMap[]) {
  const actual = [];
  const reference = [];

  for (const group of groupsOf(tree)) {
    for (const segment of group.segments) {
      if (!inputs.has(segment)) {
        const keys = [...Object.keys(segment.parameters), "absent"];
        const copy = new UrlSegment(segment.path, { ...segment.parameters });
        reference.push(publicValues(copy.toString(), copy.parameterMap, keys));
        const map = segment.parameterMap;
        actual.push(publicValues(segment.toString(), map, keys));
        maps.push(map);
      }
    }
  }

  // Even an independent cache can describe a discarded query. Compare with a fresh
  // view of the record the model checks, including the order of each key's values.
  if (!inputs.has(tree)) {
    const map = tree.queryParamMap;
    const keys = Object.keys(tree.queryParams).sort();
    reference.push(publicValues("queryParamMap", convertToParamMap(tree.queryParams), keys));
    actual.push(publicValues("queryParamMap", map, keys));
    maps.push(map);
  }

  return { actual, reference };
}

export function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  runCalls(plan, observe, "edit");
  if (plan.calls === 2) {
    runCalls(plan, observe, "intact");
  }
}

function runCalls(
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
  first: "edit" | "intact",
) {
  const { base, input, trees } = inputsOf(plan);
  const before = trees.map(snapshot);

  // A failure before compose runs is a fixture error, even if the same read fails later.
  for (const { url } of before) {
    if (typeof url !== "string") {
      throw new Error(`premise: Angular couldn't serialize an input: ${url.unreadable}`);
    }
  }

  const inputs = new Set(before.flatMap((each) => each.objects));
  const earlier: UrlTree[] = [];
  // Keep live maps local to this history. Only snapshots and sharing kinds enter the trace.
  const earlierMaps: ParamMap[] = [];

  // B's URL as Angular's default serializer writes it, taken before any call can touch B.
  if (first === "edit") {
    observe("base", { url: before[0].url } satisfies BaseObservation);
  }

  for (let call = 0; call < plan.calls; call += 1) {
    const at = first === "edit" ? `call ${call}` : `call ${call} intact`;
    let result: UrlTree;

    try {
      result = compose(base, input);
    } catch (error) {
      observe(at, {
        outcome: { threw: describe(error) },
        readBack: null,
        shared: [],
        parents: null,
        afterCall: trees.map((tree, index) => unchanged(before[index], tree)),
        afterEdit: [],
        sharedWithEarlier: [],
      } satisfies CallObservation);
      continue;
    }

    let flat: FlatView | string;
    let readBack: CallObservation["readBack"];

    try {
      flat = readFlat(result);
    } catch (error) {
      flat = `unreadable: ${describe(error)}`;
    }

    const url = attempt(() => serializer.serialize(result));

    if (typeof url === "string") {
      try {
        const reparsed = serializer.parse(url);

        readBack = {
          first: url,
          second: serializer.serialize(reparsed),
          tree: readTree(result),
          reread: readTree(reparsed),
        };
      } catch (error) {
        readBack = { failed: describe(error) };
      }
    } else {
      readBack = { failed: url.unreadable };
    }

    // A faulty compose can attach new objects to an input. Protect those too, without
    // replacing the original snapshots. The after-call check reports an unreadable input.
    for (const tree of trees) {
      const current = attempt(() => mutables(tree));
      if (!("unreadable" in current)) {
        for (const object of current.keys()) {
          inputs.add(object);
        }
      }
    }

    const maps: ParamMap[] = [];
    const reads = attempt(() => publicReads(result, inputs, maps));
    const isTree = result instanceof UrlTree && result.root instanceof UrlSegmentGroup;
    const afterCall = trees.map((tree, index) => unchanged(before[index], tree));
    const shared = attempt(() => sharedKinds(result, trees, maps, inputs));
    const sharedWithEarlier = attempt(() => {
      const kinds = new Set(sharedKinds(result, earlier, maps, inputs).flat());

      // An earlier map can still read a dictionary now exposed by this result.
      if (earlierMaps.length > 0) {
        for (const [object, kind] of mutables(result)) {
          if ((kind === "matrix" || kind === "query") && readsFrom(earlierMaps, object)) {
            kinds.add(kind);
          }
        }
      }

      return [...kinds].sort();
    });
    const parents = attempt(() => parentsHold(result));

    if (first === "edit" || call > 0) {
      attempt(() => edit(result, inputs));
    }
    earlier.push(result);
    earlierMaps.push(...maps);

    observe(at, {
      outcome: { returned: { isTree, segments: reads, flat, url } },
      readBack,
      shared,
      parents,
      afterCall,
      afterEdit: trees.map((tree, index) => unchanged(before[index], tree)),
      sharedWithEarlier,
    } satisfies CallObservation);
  }
}

/** What the driver records of B before the first call. */
export interface BaseObservation {
  readonly url: string | Unreadable;
}

/** B's serialization as the trace recorded it before the first call, if it did. */
export function baseOf(trace: ReadonlyArray<Observation>): BaseObservation | undefined {
  const found = trace.find((observation) => observation.checkpoint === "base");

  if (found === undefined) {
    return undefined;
  }

  return found.value as BaseObservation;
}

function callObservations(trace: ReadonlyArray<Observation>) {
  return trace.filter((observation) => observation.checkpoint.startsWith("call "));
}

/** The calls a trace recorded, in order. */
export function callsOf(trace: ReadonlyArray<Observation>): CallObservation[] {
  return callObservations(trace).map((observation) => observation.value as CallObservation);
}

/** The first call whose observation `judge` rejects under `law`, or none. */
export function eachCall(
  trace: ReadonlyArray<Observation>,
  expected: Expected,
  law: string,
  judge: (observed: CallObservation, at: string) => ReturnType<typeof violation> | undefined,
) {
  const calls = callObservations(trace);
  const checkpoints =
    expected.calls === 1 ? ["call 0"] : ["call 0", "call 1", "call 0 intact", "call 1 intact"];

  const observed = calls.map((call) => call.checkpoint);
  if (!isDeepStrictEqual(observed, checkpoints)) {
    return violation("calls", `expected calls in order: ${checkpoints.join(", ")}`, law);
  }

  for (const { checkpoint, value } of calls) {
    const found = judge(value as CallObservation, checkpoint);

    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
}
