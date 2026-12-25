// The states, reach, constructed and fixed histories, authority and limits the three composition
// oracles share. `compose-oracle.ts` opens with the account of what they promise and how they
// know it. Importing this module registers no tests.
import { isDeepStrictEqual } from "node:util";
import type { Observation } from "@tanstack/oracles";
import {
  closes,
  composed,
  historyArbitrary,
  rootParent,
  isOnPath,
  isNoOp,
  matrixKeys,
  innerOutlets,
  keepsBaseUrl,
  matrixValues,
  outlets,
  positionOf,
  queryKeys,
  queryValues,
  samePaths,
  words,
  type ActionSpec,
  type History,
  type MatrixSpec,
  type NamedSpec,
  type Plan,
  type Seg,
  type Subtree,
  type SubtreeSpec,
  type Url,
} from "./compose-oracle.js";

export const authority =
  'SPEC §6 "Composition with the current URL"; _generated/src/compose.ts#compose ("Pure: the result shares no group, segment or parameter map with either input"). Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the three composition laws, with the existing examples kept as fixed inputs and each assertion retired only once a wrong result it rejects fails an oracle; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an existing named outlet is replaced in its place among its siblings at its anchor, only a new outlet is appended after them, and every surviving sibling keeps its relative order. Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-20: preserve the contents and keep the exact spelling of readable no-op URLs. Omit a redundant empty level that would lose content on read-back. On the same date he chose the outermost parent with outlets at the anchor for a brand-new name. Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-21: combine two occupied lists at position zero with distinct names into one list, inner siblings first, so Angular can write the path. On 2026-12-24 he extended this to any number of occupied root lists. If any name repeats in the result, preserve all lists separately.';

export const limits =
  "Outlet names like array indices aren't drawn: Angular's child map is a plain object that lists them first in numeric order. When B reads back, an identical on-path reopen or a close that removes nothing must serialize exactly as B. Other results may write query keys and matrix params in any order, even when a primary target equals B. Both inputs keep their own order. A branch target is one named outlet at the end of its anchor with no query or fragment. Matrix params and nested groups in that outlet exercise the helper directly. The grammar draws up to four outlets under a pathless primary child. At position zero these outlets can span up to four successive pathless children, for at most five occupied lists including the outermost. Distinct names share one list, innermost first. If any root name repeats, every list must survive even though Angular cannot write the path. Direct edits of a name held by multiple parents aren't drawn. Named subtrees may have one inner named child beside a primary child, under an optional pathless parent with or without a namesake, with up to two matrix entries per segment group. Generated catchall anchors, custom serializers, two outlets opened at once and zero-segment named groups aren't drawn. The typed target, retained keys and Angular's navigation, history and activation are other oracles' and the outlets suite's.";

// ---------------------------------------------------------------- reach

// Comparing only the keys already present misses additions. Comparing only the new
// keys misses removals. Exercise both ends of the two-key range on the same segment.
const primaryKeyChanges = [
  [0, 1, "add the first primary child matrix key"],
  [1, 2, "add a second primary child matrix key"],
  [1, 0, "remove the last primary child matrix key"],
  [2, 1, "remove one of two primary child matrix keys"],
  [0, 2, "add both primary child matrix keys"],
  [2, 0, "remove both primary child matrix keys"],
  [1, 1, "replace the sole primary child matrix key"],
] as const;

const paths = [
  ["leaf", "extend a branch", "shorten a branch"],
  ["head", "extend a head above children", "shorten a head above children"],
  ["primary", "extend a primary child", "shorten a primary child"],
  ["inner", "extend an inner outlet", "shorten an inner outlet"],
] as const;

const innerActions = [
  "absent root close above multiple inner siblings",
  "replace the first of multiple inner siblings",
  "close the first of multiple inner siblings",
  "append outside multiple inner siblings",
  "keep multiple inner siblings beside a namesake",
] as const;

// An inner list can be mistaken for a different parent if only its leading name
// is consulted. Distinguish a trailing slot from one with a surviving peer after it.
const laterSlots = [
  {
    size: 2,
    index: 1,
    replace: "replace the second of two inner siblings",
    reopen: "reopen the second of two inner siblings",
    remove: "close the second of two inner siblings",
  },
  {
    size: 3,
    index: 1,
    replace: "replace the middle inner sibling",
    reopen: "reopen the middle inner sibling",
    remove: "close the middle inner sibling",
  },
  {
    size: 3,
    index: 2,
    replace: "replace the third inner sibling",
    reopen: "reopen the third inner sibling",
    remove: "close the third inner sibling",
  },
] as const;

export const laterInnerActions = [
  ...laterSlots.flatMap(({ replace, reopen, remove }) => [replace, reopen, remove]),
  "close an absent name at the inner siblings' anchor",
] as const;

const overlapEdits = [
  {
    inner: true,
    replace: "change a unique inner outlet beside two namesakes",
    reopen: "reopen a unique inner outlet beside two namesakes",
    remove: "close a unique inner outlet beside two namesakes",
    rootReplace: "replace a unique inner outlet beside repeated root names",
    rootReopen: "reopen a unique inner outlet beside repeated root names",
  },
  {
    inner: false,
    replace: "change a unique outer outlet beside two namesakes",
    reopen: "reopen a unique outer outlet beside two namesakes",
    remove: "close a unique outer outlet beside two namesakes",
    rootReplace: "replace a unique outer outlet beside repeated root names",
    rootReopen: "reopen a unique outer outlet beside repeated root names",
  },
] as const;

function ownerEdit(inside: boolean) {
  const [under, above] = overlapEdits;
  if (inside) {
    return under;
  }
  return above;
}

const twoShared = "keep two different names shared by both root lists";
export const overlapActions = [
  ...overlapEdits.flatMap(({ replace, reopen, remove, rootReplace, rootReopen }) => [
    replace,
    reopen,
    remove,
    rootReplace,
    rootReopen,
  ]),
  twoShared,
] as const;

const wrappedActions = [
  "reopen beside a pathless parent",
  "reopen under a pathless parent",
  "replace under a pathless parent",
  "close under a pathless parent",
  "close a lone wrapped outlet",
  "close beside a pathless parent",
  "close an absent outlet beside two parents",
  "reopen a root outlet above two parents",
  "keep same-name outlets on primary navigation",
  "drop same-name outlets on primary navigation",
  "open above same-name outlets",
  "open off path below same-name outlets",
  "close a peer beside same-name outlets",
  "append after two parents",
  "append beside a lone wrapped outlet",
  "close an absent outlet above same-name outlets",
  "close above a lone wrapped outlet",
  "close an absent peer of a lone wrapped outlet",
  "reopen a lone wrapped outlet",
  "replace a lone wrapped outlet",
  "keep a lone wrapped outlet on primary navigation",
  "append beside same-name outlets",
  "append after two outer siblings above a wrapped outlet",
] as const;

const rootListActions = [
  "absent close beside repeated root names",
  "append beside repeated root names",
  "remove a sibling beside repeated root names",
  "absent close beside two root lists",
  "reopen an inner root outlet",
  "replace an inner root outlet",
  "reopen an outer root outlet",
  "replace an outer root outlet",
  "append after both root lists",
  "close one of several inner root outlets",
  "close one of several outer root outlets",
  "close the last inner root outlet",
  "close the last outer root outlet",
  "keep both root lists on primary replacement",
  "keep both root lists on an off-path open",
] as const;

const primaryChange = "change the primary path beside repeated root names";
const offPathOpen = "open off path beside repeated root names";
const rootPathChanges = [primaryChange, offPathOpen] as const;
const orderedRoots = "join four or more distinct root lists with ordered siblings";
const repeatedPrimary = "keep four or more lists with separated root namesakes on a primary change";
const repeatedOffPath = "keep four or more lists with separated root namesakes on an off-path open";
const threePrimary = "keep three root lists with namesakes on a primary change";
const threeOffPath = "keep three root lists with namesakes on an off-path open";
const repeatedClose = "keep four or more root lists with namesakes on a close";
const repeatedOpen = "keep four or more root lists with namesakes on an on-path open";
const deepRootActions = [
  "close an absent name beside three root lists",
  "join four or more distinct root lists",
  "replace a middle root sibling",
  "append outside three root lists",
  "empty the middle root list",
  "keep three root lists on a primary change",
  "keep three root lists on an off-path open",
  "keep nonadjacent root namesakes after a close",
  "keep inner root namesakes beside a new outer sibling",
  orderedRoots,
  repeatedPrimary,
  repeatedOffPath,
  threePrimary,
  threeOffPath,
  repeatedClose,
  repeatedOpen,
] as const;
export const rootActions = [...rootListActions, ...rootPathChanges, ...deepRootActions] as const;

export const repeatActions = [
  "repeat after an edit attempt with matrix params and repeated query values",
  "repeat with the earlier matrix params and repeated query values intact",
] as const;

export const allStates = [
  ...repeatActions,
  ...overlapActions,
  ...rootActions,
  "unsorted matrix on an inner outlet beside an outer root list",
  ...paths.flatMap(([, extend, shorten]) => [extend, shorten]),
  "rename a head matrix key",
  "change a head matrix value",
  "rename an inner matrix key",
  ...wrappedActions,
  ...innerActions,
  ...laterInnerActions,
  "keep a lone pathless child inside a named outlet",
  "keep both namesakes inside a named outlet",
  "identical reopen of an earlier root sibling",
  "identical reopen of an earlier deeper sibling",
  "identical reopen of the last sibling",
  "replacement of an earlier sibling with other content",
  "same-path reopen changing the matrix params shown",
  "same-path reopen changing the inner outlet shown",
  "identical reopen beside unsorted query and matrix keys",
  "a new outlet beside siblings",
  "open at a new position above a deeper branch",
  "replacement beside the same outlet at another position",
  "close before a later sibling",
  "close of an absent outlet",
  "close with a mismatched static",
  "unchanged close beside unsorted query and matrix keys",
  "close longer than the path",
  "open at the empty root",
  "open off the current path",
  "anchor longer than the path",
  "target spelled with escapes",
  "primary target shorter than the path",
  "primary target leaves an anchor",
  "base matrix kept by an open",
  "target matrix",
  "base matrix with a primary target",
  "repeated query values kept",
  "repeated target query values",
  "empty fragment kept",
  "colon after an outlet split",
  "native subtree kept",
  "repeated call",
  "root reopen beside unsorted named matrices",
  "deeper reopen beside unsorted named matrices",
  "absent root close beside unsorted named matrices",
  "absent deeper close beside unsorted named matrices",
  "primary action with unsorted keys on both inputs",
  "same-path reopen adding matrix params",
  "same-path reopen adding an inner outlet",
  "same-path reopen changing content under the same inner name",
  "identical interior root reopen",
  "identical interior deeper reopen",
  "changed interior root replacement",
  "changed interior deeper replacement",
  "identical reopen with unsorted keys on the selected group and children",
  "add an inner matrix key",
  "remove an inner matrix key",
  "change an inner matrix value",
  "add the primary child",
  "remove the primary child",
  "change the primary child path",
  "change a primary child matrix value",
  ...primaryKeyChanges.map(([, , state]) => state),
] as const;

export type State = (typeof allStates)[number];

const hasRepeated = (url: Url) => url.query.some(([, value]) => typeof value !== "string");

// Whether some key comes before a key that sorts ahead of it: a sort or a reversal moves it.
function isUnsorted(keys: readonly string[]): boolean {
  return keys.some((key, index) => index > 0 && keys[index - 1] > key);
}

function hasUnsortedMatrix(segments: readonly Seg[]): boolean {
  return segments.some((segment) => isUnsorted(segment.matrix.map(([key]) => key)));
}

// A different outlet at this anchor keeps its own segments and both kinds of child.
function keepsNamedMatrices(base: Url, position: number, outlet: string): boolean {
  return base.named.some(
    ({ position: at, outlet: name, subtree }) =>
      at === position &&
      name !== outlet &&
      hasUnsortedMatrix(subtree.segments) &&
      subtree.primary !== null &&
      hasUnsortedMatrix(subtree.primary.segments) &&
      subtree.named.some(([, child]) => hasUnsortedMatrix(child.segments)),
  );
}

// Keys whose order a respelling would change: unsorted query keys with a repeated value, and
// unsorted matrix params on one primary segment.
function hasUnsortedKeys(url: Url): boolean {
  return (
    isUnsorted(url.query.map(([key]) => key)) && hasRepeated(url) && hasUnsortedMatrix(url.primary)
  );
}

// Look for a proper prefix of whole segments. A different matrix on a shared
// segment, or a change elsewhere in the subtree, would hide a one-sided comparison.
function comparePaths(
  part: (typeof paths)[number][0],
  before: readonly Seg[],
  after: readonly Seg[],
  states: State[],
) {
  for (const [where, extend, shorten] of paths) {
    if (part !== where) {
      continue;
    }

    if (before.length < after.length && isDeepStrictEqual(before, after.slice(0, before.length))) {
      states.push(extend);
    }

    if (after.length < before.length && isDeepStrictEqual(after, before.slice(0, after.length))) {
      states.push(shorten);
    }
  }
}

function renamed(before: readonly Seg[], after: readonly Seg[]): boolean {
  if (!samePaths(before, after)) {
    return false;
  }

  let changed = false;
  for (const [index, segment] of before.entries()) {
    const old = segment.matrix;
    const next = after[index].matrix;
    if (isDeepStrictEqual(old, next)) {
      continue;
    }

    if (
      changed ||
      old.length !== 1 ||
      next.length !== 1 ||
      old[0][0] === next[0][0] ||
      old[0][1] !== next[0][1]
    ) {
      return false;
    }

    changed = true;
  }
  return changed;
}

// Deeper inputs count occupied parents, even if the outermost list is empty.
function deepRootChanges(plan: Plan, states: State[]) {
  const { base, action } = plan;
  const before = base.named.filter((child) => child.position === 0);
  const levels = [...new Set(before.map((child) => child.wrapped ?? 0))];
  const after = composed(plan).named.filter((child) => child.position === 0);
  const remaining = new Set(after.map((child) => child.wrapped ?? 0));
  const names = new Set(after.map((child) => child.outlet));

  if (names.size < after.length) {
    const depths = [...remaining];
    const separated = after.some((child) =>
      after.some(
        (peer) =>
          peer.outlet === child.outlet &&
          depths.indexOf(peer.wrapped ?? 0) > depths.indexOf(child.wrapped ?? 0) + 1,
      ),
    );
    // At four or more lists, one separated pair leaves at least two clean lists.
    const isolatedPair = separated && remaining.size >= 4 && names.size === after.length - 1;
    if (action.kind === "primary" && !samePaths(base.primary, action.target.primary)) {
      if (remaining.size === 3) {
        states.push(threePrimary);
      } else if (isolatedPair) {
        states.push(repeatedPrimary);
      }
    } else if (action.kind === "branch" && !isOnPath(base, action.anchor)) {
      if (remaining.size === 3) {
        states.push(threeOffPath);
      } else if (isolatedPair) {
        states.push(repeatedOffPath);
      }
    } else if (remaining.size >= 4) {
      if (action.kind === "close" && action.pattern.length === 0) {
        states.push(repeatedClose);
      } else if (action.kind === "branch" && !action.anchor.length) {
        states.push(repeatedOpen);
      }
    }
    if (
      separated &&
      action.kind === "close" &&
      action.pattern.length === 0 &&
      before.length > after.length
    ) {
      states.push("keep nonadjacent root namesakes after a close");
    }
    if (action.kind === "branch" && !action.anchor.length && after.length > before.length) {
      const inner = after.filter((child) => child.wrapped);
      if (
        inner.some((child) => inner.some((peer) => peer !== child && peer.outlet === child.outlet))
      ) {
        states.push("keep inner root namesakes beside a new outer sibling");
      }
    }
    return;
  }

  if (remaining.size >= 4) {
    states.push("join four or more distinct root lists");
    if (after.length > remaining.size) {
      states.push(orderedRoots);
    }
  }
  if (levels.length !== 3) {
    return;
  }
  if (action.kind === "primary") {
    if (!samePaths(base.primary, action.target.primary)) {
      states.push("keep three root lists on a primary change");
    }
  } else if (action.kind === "close" && action.pattern.length === 0) {
    if (!remaining.has(levels[1])) {
      states.push("empty the middle root list");
    } else if (isNoOp(plan)) {
      states.push("close an absent name beside three root lists");
    }
  } else if (action.kind === "branch") {
    if (!isOnPath(base, action.anchor)) {
      states.push("keep three root lists on an off-path open");
    } else if (!action.anchor.length) {
      const middle = before.filter((child) => child.wrapped === levels[1]);
      if (after.length > before.length) {
        states.push("append outside three root lists");
      } else if (
        middle.length > 1 &&
        middle.some((child) => child.outlet === action.outlet) &&
        !isNoOp(plan)
      ) {
        states.push("replace a middle root sibling");
      }
    }
  }
}

// Both lists must actually be present after resolving names and positions.
function rootChanges(plan: Plan, states: State[]) {
  const { base, action } = plan;
  const inner = base.named.filter((child) => child.position === 0 && child.wrapped);
  const outer = base.named.filter((child) => child.position === 0 && !child.wrapped);
  if (inner.some((child) => (child.wrapped ?? 0) > 1)) {
    deepRootChanges(plan, states);
    return;
  }
  if (!inner.length || !outer.length) {
    return;
  }

  if (inner.some(({ subtree }) => hasUnsortedMatrix(subtree.segments))) {
    states.push("unsorted matrix on an inner outlet beside an outer root list");
  }

  // The chosen name can have a single owner while other names still need both lists.
  const remaining = composed(plan).named.filter((child) => child.position === 0);
  const shared = remaining.filter(
    (child) =>
      child.wrapped && remaining.some((peer) => !peer.wrapped && peer.outlet === child.outlet),
  );
  const repeated = shared.length > 0;
  if (shared.length >= 2) {
    states.push(twoShared);
  }
  if (action.kind === "primary") {
    if (!repeated) {
      states.push("keep both root lists on primary replacement");
    } else if (!samePaths(base.primary, action.target.primary)) {
      states.push(primaryChange);
    }
    return;
  }

  const inside = inner.some((child) => child.outlet === action.outlet);
  const outside = outer.some((child) => child.outlet === action.outlet);
  if (repeated) {
    if (action.kind === "close" && action.pattern.length === 0) {
      states.push(
        inside || outside
          ? "remove a sibling beside repeated root names"
          : "absent close beside repeated root names",
      );
    }
    if (action.kind === "branch" && !isOnPath(base, action.anchor)) {
      states.push(offPathOpen);
    } else if (action.kind === "branch" && action.anchor.length === 0) {
      if (!inside && !outside) {
        states.push("append beside repeated root names");
      } else if (inside !== outside) {
        const edit = ownerEdit(inside);
        if (isNoOp(plan)) {
          states.push(edit.rootReopen);
        } else {
          states.push(edit.rootReplace);
        }
      }
    }
    return;
  }

  if (action.kind === "close") {
    if (action.pattern.length > 0) {
      return;
    }
    if (inside && inner.length === 1) {
      states.push("close the last inner root outlet");
    } else if (inside) {
      states.push("close one of several inner root outlets");
    } else if (outside && outer.length === 1) {
      states.push("close the last outer root outlet");
    } else if (outside) {
      states.push("close one of several outer root outlets");
    } else {
      states.push("absent close beside two root lists");
    }
    return;
  }

  if (!isOnPath(base, action.anchor)) {
    states.push("keep both root lists on an off-path open");
  } else if (action.anchor.length === 0) {
    const unchanged = isNoOp(plan);
    if (inside && unchanged) {
      states.push("reopen an inner root outlet");
    } else if (inside) {
      states.push("replace an inner root outlet");
    } else if (outside && unchanged) {
      states.push("reopen an outer root outlet");
    } else if (outside) {
      states.push("replace an outer root outlet");
    } else {
      states.push("append after both root lists");
    }
  }
}

function parentChanges(plan: Plan, states: State[]) {
  const { base, action } = plan;
  const siblings = base.named.filter((branch) => branch.wrapped);
  const [inner] = siblings;
  if (inner?.position === 0) {
    rootChanges(plan, states);
    return;
  }
  if (!inner) {
    return;
  }

  const peers = base.named.filter(
    (branch) => branch.position === inner.position && !branch.wrapped,
  );
  const collision = peers.some((branch) => branch.outlet === inner.outlet);
  const unchanged = isNoOp(plan);

  // The chosen outlet belongs to one list. A different name occurs in both.
  if (action.kind !== "primary") {
    const inside = siblings.some((child) => child.outlet === action.outlet);
    const outside = peers.some((child) => child.outlet === action.outlet);
    const overlap = siblings.some((child) => peers.some((peer) => peer.outlet === child.outlet));
    if (inside !== outside && overlap) {
      const edit = ownerEdit(inside);
      if (action.kind === "close") {
        if (action.pattern.length === inner.position && closes(base, action.pattern)) {
          states.push(edit.remove);
        }
      } else if (action.anchor.length === inner.position && isOnPath(base, action.anchor)) {
        if (unchanged) {
          states.push(edit.reopen);
        } else {
          states.push(edit.replace);
        }
      }
    }
  }

  // Count multiple siblings only after name deduplication, and only beside
  // a distinct outer list. Keep the one-child reach conditions separate.
  if (siblings.length > 1) {
    if (peers.length === 0) {
      return;
    }

    if (action.kind === "primary") {
      return;
    }

    const slot = siblings.findIndex((child) => child.outlet === action.outlet);
    const later = laterSlots.find(({ size, index }) => siblings.length === size && slot === index);
    const absent = slot < 0 && !peers.some((peer) => peer.outlet === action.outlet);

    if (action.kind === "close") {
      if (unchanged && action.pattern.length === 0) {
        states.push("absent root close above multiple inner siblings");
        if (siblings.some((child) => peers.some((peer) => peer.outlet === child.outlet))) {
          states.push("keep multiple inner siblings beside a namesake");
        }
      } else if (action.pattern.length === inner.position && closes(base, action.pattern)) {
        if (slot === 0) {
          states.push("close the first of multiple inner siblings");
        } else if (later) {
          states.push(later.remove);
        } else if (absent) {
          states.push("close an absent name at the inner siblings' anchor");
        }
      }
      return;
    }

    if (action.anchor.length === inner.position && isOnPath(base, action.anchor)) {
      if (slot === 0 && !unchanged) {
        states.push("replace the first of multiple inner siblings");
      } else if (later) {
        if (unchanged) {
          states.push(later.reopen);
        } else {
          states.push(later.replace);
        }
      } else if (absent) {
        states.push("append outside multiple inner siblings");
      }
    }

    return;
  }

  const lone = peers.length === 0;

  if (action.kind === "primary") {
    const survives = isOnPath(action.target, base.primary.slice(0, inner.position));
    if (lone && survives) {
      states.push("keep a lone wrapped outlet on primary navigation");
    }
    if (collision) {
      if (survives) {
        states.push("keep same-name outlets on primary navigation");
      } else {
        states.push("drop same-name outlets on primary navigation");
      }
    }
    return;
  }

  if (action.kind === "close") {
    if (!unchanged && action.pattern.length === inner.position) {
      if (collision) {
        states.push("close a peer beside same-name outlets");
      } else if (action.outlet === inner.outlet) {
        states.push(lone ? "close a lone wrapped outlet" : "close under a pathless parent");
      } else {
        states.push("close beside a pathless parent");
      }
    }

    if (
      lone &&
      unchanged &&
      action.pattern.length === inner.position &&
      action.outlet !== inner.outlet
    ) {
      states.push("close an absent peer of a lone wrapped outlet");
    }

    if (unchanged && action.pattern.length === 0) {
      if (lone) {
        states.push("close above a lone wrapped outlet");
      } else if (collision) {
        states.push("close an absent outlet above same-name outlets");
      } else {
        states.push("close an absent outlet beside two parents");
      }
    }
    return;
  }

  if (
    collision &&
    !isOnPath(base, action.anchor) &&
    samePaths(base.primary.slice(0, inner.position), action.anchor.slice(0, inner.position))
  ) {
    states.push("open off path below same-name outlets");
  }

  if (action.anchor.length === 0) {
    if (!lone && unchanged) {
      states.push("reopen a root outlet above two parents");
    }

    if (
      collision &&
      !base.named.some((branch) => branch.position === 0 && branch.outlet === action.outlet)
    ) {
      states.push("open above same-name outlets");
    }
  }

  if (isOnPath(base, action.anchor) && action.anchor.length === inner.position) {
    if (action.outlet === inner.outlet) {
      if (lone && unchanged) {
        states.push("reopen a lone wrapped outlet");
      } else if (lone) {
        states.push("replace a lone wrapped outlet");
      } else if (unchanged) {
        states.push("reopen under a pathless parent");
      } else {
        states.push("replace under a pathless parent");
      }
    } else if (unchanged) {
      states.push("reopen beside a pathless parent");
    } else if (!peers.some((branch) => branch.outlet === action.outlet)) {
      if (collision) {
        states.push("append beside same-name outlets");
      } else if (peers.length >= 2) {
        states.push("append after two outer siblings above a wrapped outlet");
      } else if (lone) {
        states.push("append beside a lone wrapped outlet");
      } else {
        states.push("append after two parents");
      }
    }
  }
}

// A stale child can hide behind a correct head and a correct sibling. Count only
// changes confined to one child, including a value change with all paths and keys intact.
function childChanges(shown: Subtree, incoming: Subtree, states: State[]) {
  const [oldChild] = shown.named;
  const [newChild] = incoming.named;

  if (!oldChild || !newChild || oldChild[0] !== newChild[0]) {
    return;
  }

  if (isDeepStrictEqual(shown.named, incoming.named)) {
    const before = shown.primary;
    const after = incoming.primary;

    if (before === null && after !== null) {
      states.push("add the primary child");
    } else if (before !== null && after === null) {
      states.push("remove the primary child");
    } else if (before !== null && after !== null) {
      if (!samePaths(before.segments, after.segments)) {
        comparePaths("primary", before.segments, after.segments, states);
        states.push("change the primary child path");
      } else if (matrixValueChanged(before.segments, after.segments)) {
        states.push("change a primary child matrix value");
      } else {
        primaryKeysChanged(before.segments, after.segments, states);
      }
    }

    return;
  }

  const before = oldChild[1].segments;
  const after = newChild[1].segments;

  if (!isDeepStrictEqual(shown.primary, incoming.primary)) {
    return;
  }

  if (renamed(before, after)) {
    states.push("rename an inner matrix key");
  }

  if (!samePaths(before, after)) {
    comparePaths("inner", before, after, states);
    return;
  }

  if (matrixValueChanged(before, after)) {
    states.push("change an inner matrix value");
  }

  for (const [index, segment] of before.entries()) {
    const next = after[index];

    if (next.matrix.length > segment.matrix.length) {
      states.push("add an inner matrix key");
    }

    if (next.matrix.length < segment.matrix.length) {
      states.push("remove an inner matrix key");
    }
  }
}

// Only one segment may differ. The common entries must survive intact, so a change
// in value or order alone cannot earn reach for a change in keys.
function primaryKeysChanged(before: readonly Seg[], after: readonly Seg[], states: State[]) {
  let changed = -1;

  for (const [index, segment] of before.entries()) {
    if (!isDeepStrictEqual(segment, after[index])) {
      if (changed !== -1) {
        return;
      }

      changed = index;
    }
  }

  if (changed === -1) {
    return;
  }

  const old = before[changed].matrix;
  const next = after[changed].matrix;
  const common = old.filter(([key, value]) =>
    next.some(([other, incoming]) => key === other && value === incoming),
  );

  if (old.length === 1 && next.length === 1) {
    if (!renamed(before, after)) {
      return;
    }
  } else if (common.length !== Math.min(old.length, next.length)) {
    return;
  }

  for (const [from, to, state] of primaryKeyChanges) {
    if (old.length === from && next.length === to) {
      states.push(state);
    }
  }
}

function matrixValueChanged(before: readonly Seg[], after: readonly Seg[]): boolean {
  const sameKeys = before.every((segment, index) => {
    const next = after[index].matrix;

    return (
      segment.matrix.length === next.length &&
      segment.matrix.every(([key], at) => key === next[at][0])
    );
  });

  return sameKeys && !isDeepStrictEqual(before, after);
}

// Sharing a position doesn't make two outlets siblings. Count order only within
// the parent that holds the selected outlet, or the anchor for a new name.
function siblingsAt(base: Url, position: number, outlet: string) {
  const here = base.named.filter((branch) => branch.position === position);
  const selected = here.find((branch) => branch.outlet === outlet) ?? here[0];
  return here.filter((branch) => branch.wrapped === selected?.wrapped);
}

/** The states a plan enters, from the plan alone. */
export function reachOf(plan: Plan): State[] {
  const { base, action } = plan;
  const states: State[] = [];
  const length = base.primary.length;
  let keepsBase = action.kind === "close";
  parentChanges(plan, states);

  if (isNoOp(plan)) {
    for (const { subtree } of base.named) {
      if (subtree.primary?.segments.length === 0) {
        states.push(
          subtree.named.length
            ? "keep both namesakes inside a named outlet"
            : "keep a lone pathless child inside a named outlet",
        );
      }
    }
  }

  switch (action.kind) {
    case "branch": {
      const position = action.anchor.length;
      const isOnPath =
        position <= length && samePaths(base.primary.slice(0, position), action.anchor);

      if (!isOnPath) {
        states.push("open off the current path");

        if (
          length > 0 &&
          position > length &&
          samePaths(base.primary, action.anchor.slice(0, length))
        ) {
          states.push("anchor longer than the path");
        }

        break;
      }

      keepsBase = true;

      const siblings = siblingsAt(base, position, action.outlet);
      const index = siblings.findIndex((branch) => branch.outlet === action.outlet);
      const isLast = index === siblings.length - 1;

      if (index === -1 && siblings.length > 0) {
        states.push("a new outlet beside siblings");
      }

      if (siblings.length === 0 && base.named.some((branch) => branch.position > position)) {
        states.push("open at a new position above a deeper branch");
      }

      if (index !== -1) {
        const isIdentical = isDeepStrictEqual(siblings[index].subtree, action.subtree);

        if (isIdentical && !isLast && position === 0) {
          states.push("identical reopen of an earlier root sibling");
        }

        if (isIdentical && !isLast && position > 0) {
          states.push("identical reopen of an earlier deeper sibling");
        }

        if (isIdentical && isLast && siblings.length > 1) {
          states.push("identical reopen of the last sibling");
        }

        if (!isIdentical && !isLast) {
          states.push("replacement of an earlier sibling with other content");
        }

        if (isIdentical && !isLast && hasUnsortedKeys(base)) {
          states.push("identical reopen beside unsorted query and matrix keys");
        }

        if (isIdentical && keepsNamedMatrices(base, position, action.outlet)) {
          if (position === 0) {
            states.push("root reopen beside unsorted named matrices");
          } else {
            states.push("deeper reopen beside unsorted named matrices");
          }
        }

        const shown = siblings[index].subtree;
        const interior = index > 0 && !isLast;
        const peers = siblings.filter((branch) => branch.outlet !== action.outlet);

        if (interior && isUnsorted(peers.map((peer) => peer.outlet))) {
          if (isIdentical) {
            if (position === 0) {
              states.push("identical interior root reopen");
            } else {
              states.push("identical interior deeper reopen");
            }
          } else if (position === 0) {
            states.push("changed interior root replacement");
          } else {
            states.push("changed interior deeper replacement");
          }
        }

        if (
          isIdentical &&
          hasUnsortedMatrix(shown.segments) &&
          shown.primary !== null &&
          hasUnsortedMatrix(shown.primary.segments) &&
          shown.named.some(([, child]) => hasUnsortedMatrix(child.segments))
        ) {
          states.push("identical reopen with unsorted keys on the selected group and children");
        }

        if (
          isDeepStrictEqual(shown.primary, action.subtree.primary) &&
          isDeepStrictEqual(shown.named, action.subtree.named)
        ) {
          if (shown.named.length === 0) {
            comparePaths("leaf", shown.segments, action.subtree.segments, states);
          } else {
            comparePaths("head", shown.segments, action.subtree.segments, states);
          }

          if (renamed(shown.segments, action.subtree.segments)) {
            states.push("rename a head matrix key");
          } else if (
            samePaths(shown.segments, action.subtree.segments) &&
            matrixValueChanged(shown.segments, action.subtree.segments)
          ) {
            states.push("change a head matrix value");
          }
        }

        if (isDeepStrictEqual(shown.segments, action.subtree.segments)) {
          childChanges(shown, action.subtree, states);
        }

        const isSamePath = !isIdentical && samePaths(shown.segments, action.subtree.segments);
        const showsMatrix = shown.segments.some((segment) => segment.matrix.length > 0);

        if (
          isSamePath &&
          !showsMatrix &&
          action.subtree.segments.some((segment) => segment.matrix.length > 0)
        ) {
          states.push("same-path reopen adding matrix params");
        }

        if (isSamePath && shown.named.length === 0 && action.subtree.named.length > 0) {
          states.push("same-path reopen adding an inner outlet");
        }

        if (
          isSamePath &&
          shown.named.some(([name, child]) =>
            action.subtree.named.some(
              ([next, incoming]) => next === name && !isDeepStrictEqual(child, incoming),
            ),
          )
        ) {
          states.push("same-path reopen changing content under the same inner name");
        }

        if (
          isSamePath &&
          showsMatrix &&
          !isDeepStrictEqual(shown.segments, action.subtree.segments)
        ) {
          states.push("same-path reopen changing the matrix params shown");
        }

        if (
          isSamePath &&
          shown.named.length > 0 &&
          !isDeepStrictEqual(shown.named, action.subtree.named)
        ) {
          states.push("same-path reopen changing the inner outlet shown");
        }

        if (
          base.named.some(
            (branch) => branch.outlet === action.outlet && branch.position !== position,
          )
        ) {
          states.push("replacement beside the same outlet at another position");
        }
      }

      if (length === 0) {
        states.push("open at the empty root");
      }

      if (base.primary.some((segment) => segment.matrix.length > 0)) {
        states.push("base matrix kept by an open");
      }

      break;
    }
    case "close": {
      const position = action.pattern.length;

      if (position > length) {
        states.push("close longer than the path");
        break;
      }

      const matches = action.pattern.every(
        (entry, index) => entry.kind === "scalar" || entry.text === base.primary[index].path,
      );

      if (!matches) {
        states.push("close with a mismatched static");
        break;
      }

      const siblings = siblingsAt(base, position, action.outlet);
      const index = siblings.findIndex((branch) => branch.outlet === action.outlet);

      if (index === -1) {
        states.push("close of an absent outlet");

        if (keepsNamedMatrices(base, position, action.outlet)) {
          if (position === 0) {
            states.push("absent root close beside unsorted named matrices");
          } else {
            states.push("absent deeper close beside unsorted named matrices");
          }
        }
      } else if (index < siblings.length - 1) {
        states.push("close before a later sibling");
      }

      break;
    }
    case "primary": {
      const target = action.target.primary;

      if (hasUnsortedKeys(base) && hasUnsortedKeys(action.target)) {
        states.push("primary action with unsorted keys on both inputs");
      }

      if (plan.escaped && target.length > 0) {
        states.push("target spelled with escapes");
      }

      if (target.length < length && samePaths(base.primary.slice(0, target.length), target)) {
        states.push("primary target shorter than the path");
      }

      const leaves = base.named.some(
        (branch) =>
          branch.position <= target.length &&
          !samePaths(base.primary.slice(0, branch.position), target.slice(0, branch.position)),
      );

      if (leaves) {
        states.push("primary target leaves an anchor");
      }

      if (target.some((segment) => segment.matrix.length > 0)) {
        states.push("target matrix");
      }

      if (base.primary.some((segment) => segment.matrix.length > 0)) {
        states.push("base matrix with a primary target");
      }

      if (hasRepeated(action.target)) {
        states.push("repeated target query values");
      }

      const keepsNative = base.named.some(
        (branch) =>
          branch.subtree.named.length > 0 &&
          branch.position <= target.length &&
          samePaths(base.primary.slice(0, branch.position), target.slice(0, branch.position)),
      );

      if (keepsNative) {
        states.push("native subtree kept");
      }

      break;
    }
  }

  if (keepsBase && hasRepeated(base)) {
    states.push("repeated query values kept");
  }

  if (keepsBase && base.fragment === "") {
    states.push("empty fragment kept");
  }

  const splitsAtColon = base.named.some(
    (branch) =>
      branch.position > 0 &&
      branch.position < length &&
      base.primary[branch.position].path.includes(":"),
  );

  if (splitsAtColon) {
    states.push("colon after an outlet split");
  }

  if (action.kind === "close" && keepsBaseUrl(plan) && hasUnsortedKeys(base)) {
    states.push("unchanged close beside unsorted query and matrix keys");
  }

  if (plan.calls === 2) {
    states.push("repeated call");
    const result = composed(plan);
    if (hasRepeated(result) && result.primary.some((segment) => segment.matrix.length > 0)) {
      states.push(...repeatActions);
    }
  }

  return states;
}

// ---------------------------------------------------------------- constructed histories
// Each one rebuilds a generated history so that it enters its states on every base: it keeps
// the base's query, fragment, matrix, subtrees, scalars and other outlets wherever the state
// leaves them free, and derives the outlets, words and positions it sets from the base.

function nextOutlet(outlet: NamedSpec["outlet"], steps: number): NamedSpec["outlet"] {
  return outlets[(outlets.indexOf(outlet) + steps) % outlets.length];
}

/** Three distinct outlet names, starting from the base's action outlet. */
function trio(base: History): [NamedSpec["outlet"], NamedSpec["outlet"], NamedSpec["outlet"]] {
  const first = base.action.outlet;

  return [first, nextOutlet(first, 1), nextOutlet(first, 2)];
}

function otherWord(text: string): (typeof words)[number] {
  return words[(words.indexOf(text as (typeof words)[number]) + 1) % words.length];
}

/** The base's subtree with its last segment changed: the same outlet, other content. */
function changed(subtree: SubtreeSpec): SubtreeSpec {
  const segments = [...subtree.segments];

  segments[segments.length - 1] = otherWord(segments[segments.length - 1]);

  return { ...subtree, segments };
}

/** The base's path, extended from the word pool to at least `min` segments. */
function pathOf(base: History, min: number): History["primary"] {
  const path = [...base.primary];

  while (path.length < min) {
    path.push(otherWord(path.at(-1) ?? base.action.subtree.segments[0]));
  }

  return path;
}

/** `siblings` at `position`, in order, then the base's outlets at other positions. */
function withSiblings(
  base: History,
  path: History["primary"],
  position: number,
  siblings: readonly (readonly [NamedSpec["outlet"], SubtreeSpec])[],
): NamedSpec[] {
  const named: NamedSpec[] = siblings.map(([outlet, subtree]) => ({
    at: position,
    outlet,
    subtree,
  }));

  for (const spec of base.named) {
    if (positionOf(spec.at, path.length) !== position) {
      named.push(spec);
    }
  }

  return named.slice(0, 4);
}

function branch(
  base: History,
  keep: number,
  outlet: NamedSpec["outlet"],
  subtree: SubtreeSpec,
): ActionSpec {
  return { ...base.action, kind: "branch", keep, tail: [], outlet, subtree };
}

function close(
  base: History,
  keep: number,
  tail: ActionSpec["tail"],
  outlet: NamedSpec["outlet"],
): ActionSpec {
  return { ...base.action, kind: "close", keep, tail, outlet };
}

function primary(base: History, keep: number, tail: ActionSpec["tail"]): ActionSpec {
  return { ...base.action, kind: "primary", keep, tail };
}

/** A position on `path` the base chooses, 0 to its length. */
function anyPosition(base: History, path: History["primary"]): number {
  return positionOf(base.action.keep, path.length);
}

/** A position on `path` the base chooses, 1 to its length; `path` has a segment. */
function deeperPosition(base: History, path: History["primary"]): number {
  return 1 + (base.action.keep % path.length);
}

const second = (base: History) => base.named[0]?.subtree ?? changed(base.action.subtree);

function otherValue<T>(pool: readonly T[], value: T): T {
  return pool[(pool.indexOf(value) + 1) % pool.length];
}

/** `view` before `tab`, on one segment and with values the base chooses. */
function unsortedMatrix(base: History): MatrixSpec[] {
  const index = base.matrix[0]?.[0] ?? base.action.keep;
  const value = base.matrix[0]?.[2] ?? "grid";

  return [
    [index, "view", value],
    [index, "tab", otherValue(matrixValues, value)],
  ];
}

/** A key, a key that sorts ahead of it, the first one again, then one of the base's pairs. */
function unsortedQuery(base: History): History["query"] {
  const pick = base.query[0]?.[0] ?? "tag";
  const steps = 1 + (base.action.keep % (queryKeys.length - 1));
  const other = queryKeys[(queryKeys.indexOf(pick) + steps) % queryKeys.length];
  let later = pick;
  let earlier = other;

  if (later < earlier) {
    later = other;
    earlier = pick;
  }

  const value = base.query[0]?.[1] ?? "a";

  return [
    [later, value],
    [earlier, otherValue(queryValues, value)],
    [later, otherValue(queryValues, otherValue(queryValues, value))],
    ...base.query.slice(1, 2),
  ];
}

/** `name`'s history built on the base with a segment added if it had none, then unsorted keys. */
function withUnsortedKeys(name: string, base: History): History {
  const found = constructed.find((each) => each.name === name);

  if (found === undefined) {
    throw new Error(`no constructed history named ${name}`);
  }

  const built = found.build({ ...base, primary: pathOf(base, 1) });

  return { ...built, matrix: unsortedMatrix(built), query: unsortedQuery(built) };
}

const identicalReopens = [
  "an identical reopen of the earlier of two root siblings",
  "an identical reopen of the earlier of two deeper siblings",
];

const unchangedCloses = [
  "a repeated close of an outlet that isn't open",
  "a close whose static entry differs at the siblings' anchor",
  "a close longer than the path",
];

// Keep the opened branch simple. The unsorted parameters belong to a native sibling
// that the action never targets, including the children copied recursively.
function besideNative(base: History, depth: "root" | "deeper", kind: "reopen" | "close"): History {
  const path = pathOf(base, 1);
  let position = 0;

  if (depth === "deeper") {
    position = deeperPosition(base, path);
  }

  const [first, next, absent] = trio(base);
  const own = leaf(base.action.subtree.segments);
  const sibling = second(base);
  const matrix = unsortedMatrix(base);
  const native: SubtreeSpec = {
    ...sibling,
    matrix,
    primary: path.slice(0, 2),
    primaryMatrix: matrix,
    inner: [sibling.inner[0] ?? ["x", [otherWord(path[0])]]],
    innerMatrix: matrix,
  };
  let action = branch(base, position, first, own);

  if (kind === "close") {
    action = close(base, position, [], absent);
  }

  return {
    ...base,
    primary: path,
    named: withSiblings(base, path, position, [
      [first, own],
      [next, native],
    ]),
    action,
  };
}

// Replace one branch with its peers and the rest of the base held fixed.
function replaceBranch(base: History, shown: SubtreeSpec, incoming: SubtreeSpec): History {
  const position = anyPosition(base, base.primary);
  const [first, next] = trio(base);

  return {
    ...base,
    named: withSiblings(base, base.primary, position, [
      [first, shown],
      [next, second(base)],
    ]),
    action: branch(base, position, first, incoming),
  };
}

// Place the selected outlet between peers whose relative order a sort would change.
// Both their order and the selected slot matter, even when the new content differs.
function interior(base: History, depth: "root" | "deeper", content: "same" | "changed"): History {
  const path = pathOf(base, 1);
  let position = 0;

  if (depth === "deeper") {
    position = deeperPosition(base, path);
  }

  const [selected, left, right] = trio(base);
  const [earlier, later] = [left, right].sort();
  const peer = second(base);
  const shown = base.action.subtree;
  let incoming = shown;

  if (content === "changed") {
    incoming = changed(shown);
  }

  return {
    ...base,
    primary: path,
    named: withSiblings(base, path, position, [
      [later, peer],
      [selected, shown],
      [earlier, changed(peer)],
    ]),
    action: branch(base, position, selected, incoming),
  };
}

// A named child keeps Angular from folding a lone primary child into the head.
// Keep the head and the other child fixed while varying one part of this group.
function nativeGroup(base: History) {
  const own = base.action.subtree;
  const matrix = unsortedMatrix(base);

  return {
    ...own,
    matrix,
    primary: pathOf(base, 1).slice(0, 2),
    primaryMatrix: matrix,
    inner: [own.inner[0] ?? ["x", [otherWord(own.segments[0])]]] as const,
    innerMatrix: matrix,
  };
}

function changedValue(matrix: readonly MatrixSpec[]): MatrixSpec[] {
  const [[index, key, value], ...rest] = matrix;

  return [[index, key, otherValue(matrixValues, value)], ...rest];
}

function longer(base: History, part: (typeof paths)[number][0]): [SubtreeSpec, SubtreeSpec] {
  const group = nativeGroup(base);
  const value = group.segments[0];
  const extra = otherWord(value);
  const matrix = [[0, "view", group.matrix[0][2]]] as const;

  if (part === "primary") {
    const shown = { ...group, primary: [value], primaryMatrix: matrix };
    return [shown, { ...shown, primary: [value, extra] }];
  }

  if (part === "inner") {
    const name = group.inner[0][0];
    const shown = { ...group, inner: [[name, [value]]] as const, innerMatrix: matrix };
    return [shown, { ...shown, inner: [[name, [value, extra]]] }];
  }

  const segments = group.segments.slice(0, 2);
  let shown: SubtreeSpec = { ...group, segments, matrix };

  if (part === "leaf") {
    shown = { segments, matrix, primary: [], inner: [] };
  }

  return [shown, { ...shown, segments: [...segments, extra] }];
}

function renameKey(base: History, part: "head" | "inner"): History {
  const group = nativeGroup(base);
  const [index, , value] = group.matrix[0];
  const key = base.action.matrix[0]?.[1] ?? "view";
  const next = otherValue(matrixKeys, key);
  const before = [[index, key, value]] as const;
  const after = [[index, next, value]] as const;

  if (part === "inner") {
    return replaceBranch(base, { ...group, innerMatrix: before }, { ...group, innerMatrix: after });
  }

  return replaceBranch(base, { ...group, matrix: before }, { ...group, matrix: after });
}

// The wrapper adds no path word. Its child and the outer child share an anchor,
// even when they also share a name. Only unrelated actions use that collision.
function withParents(base: History, name: (typeof wrappedActions)[number]): History {
  const path = pathOf(base, 1);
  const at = deeperPosition(base, path);
  const [outer, other, root] = trio(base);
  let inner = other;
  const shown = base.action.subtree;
  const peer = changed(shown);
  const named: NamedSpec[] = [{ at, outlet: outer, subtree: peer }];
  let action: ActionSpec;

  switch (name) {
    case "reopen beside a pathless parent":
      action = branch(base, at, outer, peer);
      break;
    case "reopen under a pathless parent":
      action = branch(base, at, inner, shown);
      break;
    case "replace under a pathless parent":
      action = branch(base, at, inner, changed(shown));
      break;
    case "close above a lone wrapped outlet":
      named.length = 0;
      action = close(base, 0, [], root);
      break;
    case "close an absent peer of a lone wrapped outlet":
      named.length = 0;
      action = close(base, at, [], outer);
      break;
    case "reopen a lone wrapped outlet":
      named.length = 0;
      action = branch(base, at, inner, shown);
      break;
    case "replace a lone wrapped outlet":
      named.length = 0;
      action = branch(base, at, inner, peer);
      break;
    case "keep a lone wrapped outlet on primary navigation":
      named.length = 0;
      action = primary(base, at, base.action.tail);
      break;
    case "close a lone wrapped outlet":
      named.length = 0;
      action = close(base, at, [], inner);
      break;
    case "close under a pathless parent":
      action = close(base, at, [], inner);
      break;
    case "close beside a pathless parent":
      action = close(base, at, [], outer);
      break;
    case "reopen a root outlet above two parents":
      named.push({ at: 0, outlet: root, subtree: second(base) });
      action = branch(base, 0, root, second(base));
      break;
    case "keep same-name outlets on primary navigation":
      inner = outer;
      action = primary(base, at, base.action.tail);
      break;
    case "drop same-name outlets on primary navigation":
      inner = outer;
      action = primary(base, at - 1, []);
      break;
    case "open off path below same-name outlets":
      inner = outer;
      action = {
        ...branch(base, at, root, second(base)),
        tail: [otherWord(path[at] ?? path[0])],
      };
      break;
    case "close a peer beside same-name outlets":
      inner = outer;
      named.push({ at, outlet: root, subtree: second(base) });
      action = close(base, at, [], root);
      break;
    case "append beside a lone wrapped outlet":
      named.length = 0;
      action = branch(base, at, outer, peer);
      break;
    case "append beside same-name outlets":
      inner = outer;
      action = branch(base, at, root, second(base));
      break;
    case "append after two outer siblings above a wrapped outlet":
      named.push({ at, outlet: nextOutlet(root, 1), subtree: second(base) });
      action = branch(base, at, root, shown);
      break;
    case "append after two parents":
      action = branch(base, at, root, second(base));
      break;
    case "open above same-name outlets":
      inner = outer;
      action = branch(base, 0, root, second(base));
      break;
    case "close an absent outlet above same-name outlets":
      inner = outer;
      action = close(base, 0, [], root);
      break;
    case "close an absent outlet beside two parents":
      action = close(base, 0, [], root);
      break;
  }

  return {
    ...base,
    primary: path,
    named,
    wrapped: { at: at - 1, outlet: inner, subtree: shown },
    action,
  };
}

function withInnerSiblings(
  base: History,
  name: (typeof innerActions)[number] | (typeof laterInnerActions)[number],
): History {
  const path = pathOf(base, 1);
  const at = deeperPosition(base, path);
  const [outer, first, next] = trio(base);
  const shown = base.action.subtree;
  const peer = second(base);
  const wrappedPeers = [{ outlet: next, subtree: peer }];

  const later = laterSlots.find(
    ({ replace, reopen, remove }) => name === replace || name === reopen || name === remove,
  );
  const hasThird = later?.size === 3 || (!later && base.named.length > 1);
  if (hasThird) {
    wrappedPeers.push({
      outlet: nextOutlet(next, 1),
      subtree: base.named[1]?.subtree ?? changed(peer),
    });
  }

  let action: ActionSpec;
  switch (name) {
    case "keep multiple inner siblings beside a namesake":
      wrappedPeers[0].outlet = outer;
      action = close(base, 0, [], first);
      break;
    case "absent root close above multiple inner siblings":
      action = close(base, 0, [], first);
      break;
    case "replace the first of multiple inner siblings":
      action = branch(base, at, first, changed(shown));
      break;
    case "close the first of multiple inner siblings":
      action = close(base, at, [], first);
      break;
    case "append outside multiple inner siblings":
      action = branch(base, at, nextOutlet(next, 2), peer);
      break;
    case "close an absent name at the inner siblings' anchor":
      action = close(base, at, [], nextOutlet(next, 2));
      break;
    default: {
      if (!later) {
        throw new Error("Missing inner slot");
      }
      const { outlet, subtree } = wrappedPeers[later.index - 1];
      if (name === later.replace) {
        action = branch(base, at, outlet, changed(subtree));
      } else if (name === later.reopen) {
        action = branch(base, at, outlet, subtree);
      } else {
        action = close(base, at, [], outlet);
      }
    }
  }

  const wrapped = { at: at - 1, outlet: first, subtree: shown };
  if (later?.index === 2 && base.action.escaped) {
    // Change the order of the two earlier names without changing the target.
    wrapped.outlet = next;
    wrappedPeers[0].outlet = first;
  }

  return {
    ...base,
    primary: path,
    named: [{ at, outlet: outer, subtree: changed(peer) }],
    wrapped,
    wrappedPeers,
    action,
  };
}

// Only the unselected name belongs to both lists. Vary the target slot
// and which siblings would disappear with the other parent.
function besideNamesakes(
  base: History,
  edit: (typeof overlapEdits)[number],
  name: (typeof overlapActions)[number],
): History {
  const atRoot = name === edit.rootReplace || name === edit.rootReopen;
  let path = base.primary;
  let at = 0;
  let wrappedAt = rootParent;
  if (!atRoot) {
    path = pathOf(base, 1);
    at = deeperPosition(base, path);
    wrappedAt = at - 1;
  }
  const [common, selected, peer] = trio(base);
  const shown = base.action.subtree;
  const other = second(base);
  const outer = [{ outlet: common, subtree: changed(other) }];
  const inner = [{ outlet: common, subtree: other }];

  let target = outer;
  let untouched = inner;
  if (edit.inner) {
    target = inner;
    untouched = outer;
  }
  target.push({ outlet: selected, subtree: shown });
  if (base.action.escaped) {
    target.reverse();
  }
  if (base.named.length > 0) {
    untouched.push({ outlet: peer, subtree: base.named[0].subtree });
    if (base.calls === 2) {
      untouched.reverse();
    }
  }
  if (base.named.length > 1) {
    target.push({ outlet: nextOutlet(peer, 1), subtree: base.named[1].subtree });
  }

  let action = branch(base, at, selected, shown);
  if (name === edit.replace || name === edit.rootReplace) {
    action = branch(base, at, selected, changed(shown));
  } else if (name === edit.remove) {
    action = close(base, at, [], selected);
  }

  return {
    ...base,
    primary: path,
    named: outer.map((child) => ({ ...child, at })),
    wrapped: { ...inner[0], at: wrappedAt },
    wrappedPeers: inner.slice(1),
    action,
  };
}

// Count occupied lists after the action. A repeated name keeps every list separate.
function withDeepRoots(base: History, name: (typeof deepRootActions)[number]): History {
  const [outer, middle, inner] = trio(base);
  const peer = nextOutlet(outer, 3);
  const fresh = nextOutlet(outer, 4);
  const shown = base.action.subtree;
  const other = second(base);
  const named = [{ at: 0, outlet: outer, subtree: other }];
  const wrappedPeers = [{ nextList: true, outlet: inner, subtree: changed(other) }];
  const path = pathOf(base, 1);
  const tail = [otherWord(path[0])];
  let action: ActionSpec;
  switch (name) {
    case orderedRoots:
    case "join four or more distinct root lists":
      wrappedPeers.push({ nextList: true, outlet: peer, subtree: shown });
      if (base.action.escaped) {
        wrappedPeers.push({ nextList: true, outlet: nextOutlet(outer, 5), subtree: other });
      }
      if (name === orderedRoots) {
        named.push({ at: 0, outlet: fresh, subtree: shown });
        // Four lists leave one wrapped peer slot for a sibling in any inner list.
        if (wrappedPeers.length === 2) {
          const slot = positionOf(base.primary.length, wrappedPeers.length);
          wrappedPeers.splice(slot, 0, {
            nextList: false,
            outlet: nextOutlet(outer, 5),
            subtree: other,
          });
        }
        action = branch(base, 0, outer, changed(other));
      } else {
        action = close(base, 0, [], fresh);
      }
      break;
    case threePrimary:
    case threeOffPath:
    case repeatedPrimary:
    case repeatedOffPath:
    case repeatedClose:
    case repeatedOpen: {
      const editsRoot = name === repeatedClose || name === repeatedOpen;
      if (name === threePrimary || name === threeOffPath) {
        wrappedPeers[0].outlet = outer;
        if (base.action.escaped) {
          wrappedPeers[0].outlet = middle;
        }
      } else {
        let repeated = outer;
        if (editsRoot) {
          repeated = [outer, middle, inner][positionOf(base.action.keep, 2)];
        }
        wrappedPeers.push({ nextList: true, outlet: repeated, subtree: changed(shown) });
        if (base.action.escaped) {
          wrappedPeers.push({ nextList: true, outlet: peer, subtree: other });
        }
      }

      // Exercise absent and present targets without selecting either namesake.
      if (editsRoot && base.calls === 2) {
        named.push({ at: 0, outlet: fresh, subtree: other });
      }
      if (name === repeatedClose) {
        action = close(base, 0, [], fresh);
      } else if (name === repeatedOpen) {
        action = branch(base, 0, fresh, changed(other));
      } else if (name === repeatedPrimary || name === threePrimary) {
        action = primary(base, 0, tail);
      } else {
        action = { ...branch(base, 0, fresh, shown), tail };
      }
      break;
    }
    case "replace a middle root sibling":
      wrappedPeers.unshift({ nextList: false, outlet: peer, subtree: other });
      action = branch(base, 0, middle, changed(shown));
      break;
    case "append outside three root lists":
      named.push({ at: 0, outlet: peer, subtree: shown });
      action = branch(base, 0, fresh, other);
      break;
    case "empty the middle root list":
      action = close(base, 0, [], middle);
      break;
    case "keep three root lists on a primary change":
      action = primary(base, 0, tail);
      break;
    case "keep three root lists on an off-path open":
      action = { ...branch(base, 0, fresh, shown), tail };
      break;
    case "keep nonadjacent root namesakes after a close":
      named.push({ at: 0, outlet: peer, subtree: shown });
      wrappedPeers.push({ nextList: false, outlet: outer, subtree: changed(other) });
      action = close(base, 0, [], peer);
      break;
    case "keep inner root namesakes beside a new outer sibling":
      wrappedPeers.push({ nextList: false, outlet: middle, subtree: changed(shown) });
      action = branch(base, 0, fresh, other);
      break;
    case "close an absent name beside three root lists":
      wrappedPeers.push({ nextList: false, outlet: peer, subtree: shown });
      action = close(base, 0, [], fresh);
      break;
  }

  return {
    ...base,
    primary: path,
    named,
    wrapped: { at: rootParent, outlet: middle, subtree: shown },
    wrappedPeers,
    action,
    calls: 2,
  };
}

function withRootLists(
  base: History,
  name: (typeof rootListActions)[number] | (typeof rootPathChanges)[number],
): History {
  const [outer, inner, fresh] = trio(base);
  const shown = base.action.subtree;
  const peer = second(base);
  const named = [{ at: 0, outlet: outer, subtree: peer }];
  const wrappedPeers = [];
  if (name !== "close the last outer root outlet") {
    named.push({ at: 0, outlet: nextOutlet(outer, 3), subtree: changed(shown) });
  }
  if (name !== "close the last inner root outlet") {
    wrappedPeers.push({ outlet: nextOutlet(outer, 4), subtree: changed(peer) });
  }

  let action: ActionSpec;
  switch (name) {
    case primaryChange:
    case offPathOpen: {
      // Changing the path keeps both occurrences at zero, even when the new
      // branch opens farther down. Vary where the repeated name sits.
      wrappedPeers.push({ outlet: named[1].outlet, subtree: shown });
      if (base.action.escaped) {
        named.reverse();
      }
      if (base.calls === 2) {
        wrappedPeers.reverse();
      }
      const tail = [otherWord(base.primary[0] ?? "a")];
      if (name === primaryChange) {
        action = primary(base, 0, tail);
      } else {
        action = { ...branch(base, 0, fresh, shown), tail };
      }
      break;
    }
    case "absent close beside repeated root names":
    case "append beside repeated root names":
    case "remove a sibling beside repeated root names":
      wrappedPeers.push({ outlet: named[1].outlet, subtree: shown });
      if (name === "append beside repeated root names") {
        action = branch(base, 0, fresh, shown);
      } else {
        action = close(
          base,
          0,
          [],
          name === "absent close beside repeated root names" ? fresh : inner,
        );
      }
      break;
    case "absent close beside two root lists":
      action = close(base, 0, [], fresh);
      break;
    case "reopen an inner root outlet":
      action = branch(base, 0, inner, shown);
      break;
    case "replace an inner root outlet":
      action = branch(base, 0, inner, changed(shown));
      break;
    case "reopen an outer root outlet":
      action = branch(base, 0, outer, peer);
      break;
    case "replace an outer root outlet":
      action = branch(base, 0, outer, changed(peer));
      break;
    case "append after both root lists":
      action = branch(base, 0, fresh, shown);
      break;
    case "close one of several inner root outlets":
    case "close the last inner root outlet":
      action = close(base, 0, [], inner);
      break;
    case "close one of several outer root outlets":
    case "close the last outer root outlet":
      action = close(base, 0, [], outer);
      break;
    case "keep both root lists on primary replacement":
      action = primary(base, 0, base.action.tail);
      break;
    case "keep both root lists on an off-path open":
      action = { ...branch(base, 0, fresh, shown), tail: [otherWord(base.primary[0] ?? "a")] };
      break;
  }

  return {
    ...base,
    named,
    wrapped: { at: rootParent, outlet: inner, subtree: shown },
    wrappedPeers,
    action,
  };
}

const constructions: readonly {
  name: string;
  enters: readonly State[];
  build: (base: History) => History;
}[] = [
  {
    name: "an identical reopen of the earlier of two root siblings",
    enters: ["identical reopen of an earlier root sibling"],
    build: (base) => {
      const [first, next] = trio(base);
      const own = base.action.subtree;

      return {
        ...base,
        named: withSiblings(base, base.primary, 0, [
          [first, own],
          [next, second(base)],
        ]),
        action: branch(base, 0, first, own),
      };
    },
  },
  {
    name: "an identical reopen of the earlier of two deeper siblings",
    enters: ["identical reopen of an earlier deeper sibling"],
    build: (base) => {
      const path = pathOf(base, 1);
      const position = deeperPosition(base, path);
      const [first, next] = trio(base);
      const own = base.action.subtree;

      return {
        ...base,
        primary: path,
        named: withSiblings(base, path, position, [
          [first, own],
          [next, second(base)],
        ]),
        action: branch(base, position, first, own),
      };
    },
  },
  {
    name: "an identical reopen of the last sibling",
    enters: ["identical reopen of the last sibling"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const [first, next] = trio(base);
      const own = base.action.subtree;

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [next, second(base)],
          [first, own],
        ]),
        action: branch(base, position, first, own),
      };
    },
  },
  {
    name: "other content in the earlier sibling's place",
    enters: ["replacement of an earlier sibling with other content"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const [first, next] = trio(base);
      const own = base.action.subtree;

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [first, own],
          [next, second(base)],
        ]),
        action: branch(base, position, first, changed(own)),
      };
    },
  },
  {
    name: "an identical reopen of an earlier sibling beside unsorted keys",
    enters: ["identical reopen beside unsorted query and matrix keys"],
    build: (base) =>
      withUnsortedKeys(identicalReopens[base.action.keep % identicalReopens.length], base),
  },
  {
    name: "a reopen at the same paths with other matrix params",
    enters: ["same-path reopen changing the matrix params shown"],
    build: (base) => {
      const own = base.action.subtree;
      const index = own.matrix[0]?.[0] ?? base.action.keep;
      const value = own.matrix[0]?.[2] ?? "specs";
      const shown: SubtreeSpec = { ...own, matrix: [[index, "tab", value]] };
      // Without the param, or with another value for it, on the same segments.
      let matrix: MatrixSpec[] = [[index, "tab", otherValue(matrixValues, value)]];

      if (base.action.escaped) {
        matrix = [];
      }

      return replaceBranch(base, shown, { ...own, matrix });
    },
  },
  {
    name: "a reopen at the same paths with another inner outlet",
    enters: ["same-path reopen changing the inner outlet shown"],
    build: (base) => {
      const own = base.action.subtree;
      const inner = own.inner[0] ?? ["x", [otherWord(own.segments[0])]];
      const shown: SubtreeSpec = { ...own, inner: [inner] };
      // Under another inner outlet name, or without one: then the primary words would join the
      // segments, so they go too.
      let opened: SubtreeSpec = {
        ...shown,
        inner: [[otherValue(innerOutlets, inner[0]), inner[1]]],
      };

      if (base.action.escaped) {
        opened = { ...shown, primary: [], inner: [] };
      }

      return replaceBranch(base, shown, opened);
    },
  },
  {
    name: "a new outlet after its siblings",
    enters: ["a new outlet beside siblings"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const [first, next, opened] = trio(base);

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [first, base.action.subtree],
          [next, second(base)],
        ]),
        action: branch(base, position, opened, base.action.subtree),
      };
    },
  },
  {
    name: "a replacement beside the same outlet at another position",
    enters: ["replacement beside the same outlet at another position"],
    build: (base) => {
      const path = pathOf(base, 1);
      const position = deeperPosition(base, path);
      const [first, next] = trio(base);
      const own = base.action.subtree;
      const named = withSiblings(base, path, position, [
        [first, own],
        [next, second(base)],
      ]).filter((spec) => !(spec.outlet === first && positionOf(spec.at, path.length) === 0));

      return {
        ...base,
        primary: path,
        named: [{ at: 0, outlet: first, subtree: second(base) }, ...named].slice(0, 4),
        action: branch(base, position, first, changed(own)),
      };
    },
  },
  {
    name: "a close between siblings",
    enters: ["close before a later sibling"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const [first, next, last] = trio(base);

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [first, base.action.subtree],
          [next, second(base)],
          [last, changed(base.action.subtree)],
        ]),
        action: close(base, position, [], next),
      };
    },
  },
  {
    name: "a repeated close of an outlet that isn't open",
    enters: ["close of an absent outlet", "repeated call"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const [first, next, absent] = trio(base);

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [first, base.action.subtree],
          [next, second(base)],
        ]),
        action: close(base, position, [], absent),
        calls: 2,
      };
    },
  },
  {
    name: "a close whose static entry differs at the siblings' anchor",
    enters: ["close with a mismatched static"],
    build: (base) => {
      const path = pathOf(base, 1);
      const position = path.length;
      const [first, next] = trio(base);
      // The changed entry stays static, so it compares; the others keep the base's choice.
      const scalars: boolean[] = [];

      for (let index = 0; index < position; index += 1) {
        scalars.push(index !== position - 1 && base.action.scalars[index] === true);
      }

      return {
        ...base,
        primary: path,
        named: withSiblings(base, path, position, [
          [first, base.action.subtree],
          [next, second(base)],
        ]),
        action: { ...close(base, position - 1, [otherWord(path[position - 1])], first), scalars },
      };
    },
  },
  {
    name: "a close with nothing to close beside unsorted keys",
    enters: ["unchanged close beside unsorted query and matrix keys"],
    build: (base) =>
      withUnsortedKeys(unchangedCloses[base.action.keep % unchangedCloses.length], base),
  },
  {
    name: "an open at a new position above a deeper branch",
    enters: ["open at a new position above a deeper branch"],
    build: (base) => {
      const path = pathOf(base, 1);
      const deeper = deeperPosition(base, path);
      const position = base.action.keep % deeper;
      const [first, next] = trio(base);
      const named = withSiblings(base, path, deeper, [[next, second(base)]]).filter(
        (spec) => positionOf(spec.at, path.length) !== position,
      );

      return {
        ...base,
        primary: path,
        named,
        action: branch(base, position, first, base.action.subtree),
      };
    },
  },
  {
    name: "a close longer than the path",
    enters: ["close longer than the path"],
    build: (base) => {
      const position = base.primary.length;
      const [first, next] = trio(base);

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [
          [first, base.action.subtree],
          [next, second(base)],
        ]),
        // The entry past the path is static, so a close that read it would fail, not match.
        action: {
          ...close(base, position, [base.action.tail[0] ?? base.action.subtree.segments[0]], first),
          scalars: base.action.scalars.slice(0, position),
        },
      };
    },
  },
  {
    name: "an open at the empty root",
    enters: ["open at the empty root"],
    build: (base) => ({
      ...base,
      primary: [],
      action: branch(base, 0, base.action.outlet, base.action.subtree),
    }),
  },
  {
    name: "an open off the current path drops the query and fragment",
    enters: ["open off the current path"],
    build: (base) => {
      const path = pathOf(base, 1);
      const keep = base.action.keep % path.length;

      return {
        ...base,
        primary: path,
        query:
          base.query.length > 0
            ? base.query
            : [
                ["tag", "a"],
                ["tag", "b"],
              ],
        fragment: base.fragment ?? "top",
        action: {
          ...branch(base, keep, base.action.outlet, base.action.subtree),
          tail: [otherWord(path[keep])],
        },
      };
    },
  },
  {
    name: "an anchor longer than the whole path",
    enters: ["anchor longer than the path"],
    build: (base) => {
      const path = pathOf(base, 1);

      return {
        ...base,
        primary: path,
        action: {
          ...branch(base, path.length, base.action.outlet, base.action.subtree),
          tail: base.action.tail.length > 0 ? base.action.tail : [base.action.subtree.segments[0]],
        },
      };
    },
  },
  {
    name: "the same path spelled with escapes",
    enters: ["target spelled with escapes"],
    build: (base) => {
      const path = pathOf(base, 1);
      const [first] = trio(base);

      return {
        ...base,
        primary: path,
        named: withSiblings(base, path, path.length, [[first, base.action.subtree]]),
        action: { ...primary(base, path.length, []), escaped: true },
      };
    },
  },
  {
    name: "a primary target shorter than the path",
    enters: ["primary target shorter than the path"],
    build: (base) => {
      const path = pathOf(base, 2);
      const keep = 1 + (base.action.keep % (path.length - 1));
      const [first, next] = trio(base);

      return {
        ...base,
        primary: path,
        named: [
          { at: path.length, outlet: first, subtree: base.action.subtree },
          { at: 0, outlet: next, subtree: second(base) },
          ...base.named,
        ].slice(0, 4),
        action: primary(base, keep, []),
      };
    },
  },
  {
    name: "a primary target that leaves an anchor",
    enters: ["primary target leaves an anchor"],
    build: (base) => {
      const path = pathOf(base, 1);
      const keep = base.action.keep % path.length;
      const [first, next] = trio(base);

      return {
        ...base,
        primary: path,
        named: [
          { at: keep + 1, outlet: first, subtree: base.action.subtree },
          { at: 0, outlet: next, subtree: second(base) },
          ...base.named,
        ].slice(0, 4),
        action: primary(base, keep, [otherWord(path[keep])]),
      };
    },
  },
  {
    name: "an open beside the current path's matrix params",
    enters: ["base matrix kept by an open"],
    build: (base) => {
      const path = pathOf(base, 1);
      const matrix: MatrixSpec[] =
        base.matrix.length > 0 ? [...base.matrix] : [[0, "view", "grid"]];

      return {
        ...base,
        primary: path,
        matrix,
        action: branch(base, anyPosition(base, path), base.action.outlet, base.action.subtree),
      };
    },
  },
  {
    name: "a primary target with matrix params replacing the current ones",
    enters: ["target matrix", "base matrix with a primary target"],
    build: (base) => {
      const path = pathOf(base, 1);
      const matrix: MatrixSpec[] =
        base.matrix.length > 0 ? [...base.matrix] : [[0, "view", "grid"]];
      const own: MatrixSpec[] =
        base.action.matrix.length > 0
          ? [...base.action.matrix]
          : [[base.action.keep, "tab", "specs"]];

      return {
        ...base,
        primary: path,
        matrix,
        action: { ...primary(base, path.length, base.action.tail), matrix: own },
      };
    },
  },
  {
    name: "repeated query values kept by a close",
    enters: ["repeated query values kept"],
    build: (base) => ({
      ...base,
      query: [...base.query.slice(0, 2), ["tag", "a"], ["tag", "b"]],
      action: { ...base.action, kind: "close" },
    }),
  },
  {
    name: "repeated values in a primary target's query",
    enters: ["repeated target query values"],
    build: (base) => ({
      ...base,
      action: {
        ...base.action,
        kind: "primary",
        query: [...base.action.query.slice(0, 1), ["tag", "b"], ["tag", "a"]],
      },
    }),
  },
  {
    name: "an empty fragment kept by an open",
    enters: ["empty fragment kept"],
    build: (base) => ({
      ...base,
      fragment: "",
      action: branch(
        base,
        anyPosition(base, base.primary),
        base.action.outlet,
        base.action.subtree,
      ),
    }),
  },
  {
    name: "a colon in the segment after an outlet split",
    enters: ["colon after an outlet split"],
    build: (base) => {
      const path: History["primary"] = [pathOf(base, 1)[0], "user:1", ...base.primary.slice(2, 3)];

      return {
        ...base,
        primary: path,
        named: withSiblings(base, path, 1, [[base.action.outlet, base.action.subtree]]),
        action: primary(base, path.length, []),
      };
    },
  },
  ...(["wrapped", "twins"] as const).map((children) => {
    const name =
      children === "wrapped"
        ? "keep a lone pathless child inside a named outlet"
        : "keep both namesakes inside a named outlet";
    return {
      name,
      enters: [name] as const,
      build: (base: History) => {
        const [outlet, absent] = trio(base);
        const at = anyPosition(base, base.primary);
        return {
          ...base,
          named: [{ at, outlet, children, subtree: nativeGroup(base) }],
          action: close(base, 0, [], absent),
        };
      },
    };
  }),
  {
    name: "a hand-written nested subtree kept by a primary target, called twice",
    enters: ["native subtree kept", "repeated call"],
    build: (base) => {
      const position = anyPosition(base, base.primary);
      const nested: SubtreeSpec = { ...base.action.subtree, inner: [["x", ["y"]]] };

      return {
        ...base,
        named: withSiblings(base, base.primary, position, [[base.action.outlet, nested]]),
        action: primary(base, base.primary.length, []),
        calls: 2,
      };
    },
  },
  {
    name: "an identical root reopen beside a native subtree",
    enters: ["root reopen beside unsorted named matrices"],
    build: (base) => besideNative(base, "root", "reopen"),
  },
  {
    name: "an identical deeper reopen beside a native subtree",
    enters: ["deeper reopen beside unsorted named matrices"],
    build: (base) => besideNative(base, "deeper", "reopen"),
  },
  {
    name: "a missing root outlet beside a native subtree",
    enters: ["absent root close beside unsorted named matrices"],
    build: (base) => besideNative(base, "root", "close"),
  },
  {
    name: "a missing deeper outlet beside a native subtree",
    enters: ["absent deeper close beside unsorted named matrices"],
    build: (base) => besideNative(base, "deeper", "close"),
  },
  {
    name: "a primary target and an unrelated base with unsorted keys",
    enters: ["primary action with unsorted keys on both inputs", "repeated call"],
    build: (base) => {
      const path = pathOf(base, 1);
      const target = { ...base, matrix: base.action.matrix, query: base.action.query };

      return {
        ...base,
        primary: path,
        matrix: unsortedMatrix(base),
        query: unsortedQuery(base),
        calls: 2,
        action: {
          ...primary(base, 0, [otherWord(path[0])]),
          matrix: unsortedMatrix(target),
          query: unsortedQuery(target).slice(0, 3),
        },
      };
    },
  },
  {
    name: "add matrix params at the same paths",
    enters: ["same-path reopen adding matrix params"],
    build: (base) => {
      const shown = { ...base.action.subtree, matrix: [] };
      const matrix = unsortedMatrix(base).slice(0, base.calls);

      return replaceBranch(base, shown, { ...shown, matrix });
    },
  },
  {
    name: "add a child at the same paths",
    enters: ["same-path reopen adding an inner outlet"],
    build: (base) => {
      const own = base.action.subtree;
      const shown = leaf(own.segments, own.matrix);
      const inner = own.inner[0] ?? ["side", [otherWord(own.segments[0])]];

      return replaceBranch(base, shown, { ...shown, inner: [inner] });
    },
  },
  {
    name: "replace a child under the same name at the same paths",
    enters: ["same-path reopen changing content under the same inner name"],
    build: (base) => {
      const own = base.action.subtree;
      const [name, path] = own.inner[0] ?? ["x", [own.segments[0]]];
      const shown: SubtreeSpec = { ...own, inner: [[name, path]] };

      return replaceBranch(base, shown, {
        ...shown,
        inner: [[name, [otherWord(path[0]), ...path.slice(1)]]],
      });
    },
  },
  {
    name: "reopen between two unsorted root siblings",
    enters: ["identical interior root reopen"],
    build: (base) => interior(base, "root", "same"),
  },
  {
    name: "reopen between two unsorted deeper siblings",
    enters: ["identical interior deeper reopen"],
    build: (base) => interior(base, "deeper", "same"),
  },
  {
    name: "replace between two unsorted root siblings",
    enters: ["changed interior root replacement"],
    build: (base) => interior(base, "root", "changed"),
  },
  {
    name: "replace between two unsorted deeper siblings",
    enters: ["changed interior deeper replacement"],
    build: (base) => interior(base, "deeper", "changed"),
  },
  {
    name: "reopen a native group with its own unsorted keys",
    enters: ["identical reopen with unsorted keys on the selected group and children"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, shown);
    },
  },
  {
    name: "add a key on the inner outlet alone",
    enters: ["add an inner matrix key"],
    build: (base) => {
      const incoming = nativeGroup(base);

      return replaceBranch(
        base,
        { ...incoming, innerMatrix: incoming.innerMatrix.slice(1) },
        incoming,
      );
    },
  },
  {
    name: "drop a key on the inner outlet alone",
    enters: ["remove an inner matrix key"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, { ...shown, innerMatrix: shown.innerMatrix.slice(1) });
    },
  },
  {
    name: "replace a value on the inner outlet alone",
    enters: ["change an inner matrix value"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, {
        ...shown,
        innerMatrix: changedValue(shown.innerMatrix),
      });
    },
  },
  {
    name: "add a primary child beside the same named child",
    enters: ["add the primary child"],
    build: (base) => {
      const incoming = nativeGroup(base);

      return replaceBranch(base, { ...incoming, primary: [] }, incoming);
    },
  },
  {
    name: "remove a primary child beside the same named child",
    enters: ["remove the primary child"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, { ...shown, primary: [] });
    },
  },
  {
    name: "replace the primary path beside the same named child",
    enters: ["change the primary child path"],
    build: (base) => {
      const shown = nativeGroup(base);
      const [first, ...rest] = shown.primary;

      return replaceBranch(base, shown, { ...shown, primary: [otherWord(first), ...rest] });
    },
  },
  {
    name: "replace a value on the primary child alone",
    enters: ["change a primary child matrix value"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, {
        ...shown,
        primaryMatrix: changedValue(shown.primaryMatrix),
      });
    },
  },
  ...primaryKeyChanges.map(([from, to, name]) => ({
    name,
    enters: [name],
    build(base: History) {
      const group = nativeGroup(base);
      const keys = [...group.primaryMatrix];

      if (base.action.keep % 2 === 1) {
        keys.reverse();
      }

      const shown = { ...group, primaryMatrix: keys.slice(0, from) };
      const primaryMatrix = keys.slice(0, to);

      if (from === to) {
        const [index, , value] = keys[0];
        primaryMatrix[0] = [index, keys[1][1], value];
      }

      return replaceBranch(base, shown, { ...group, primaryMatrix });
    },
  })),
  ...paths.flatMap(([part, extend, shorten]) => [
    {
      name: extend,
      enters: [extend],
      build(base: History) {
        const [short, long] = longer(base, part);
        return replaceBranch(base, short, long);
      },
    },
    {
      name: shorten,
      enters: [shorten],
      build(base: History) {
        const [short, long] = longer(base, part);
        return replaceBranch(base, long, short);
      },
    },
  ]),
  {
    name: "rename a head matrix key",
    enters: ["rename a head matrix key"],
    build: (base) => renameKey(base, "head"),
  },
  {
    name: "rename an inner matrix key",
    enters: ["rename an inner matrix key"],
    build: (base) => renameKey(base, "inner"),
  },
  {
    name: "replace a value on the head alone",
    enters: ["change a head matrix value"],
    build: (base) => {
      const shown = nativeGroup(base);

      return replaceBranch(base, shown, { ...shown, matrix: changedValue(shown.matrix) });
    },
  },
  ...innerActions.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withInnerSiblings(base, name),
  })),
  ...wrappedActions.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withParents(base, name),
  })),
  ...laterInnerActions.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withInnerSiblings(base, name),
  })),
  ...overlapEdits.flatMap((edit) =>
    [edit.replace, edit.reopen, edit.remove].map((name) => ({
      name,
      enters: [name],
      build: (base: History) => besideNamesakes(base, edit, name),
    })),
  ),
  ...rootListActions.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withRootLists(base, name),
  })),
  {
    name: "close an absent outlet beside unsorted keys hidden by the root spelling",
    enters: ["unsorted matrix on an inner outlet beside an outer root list"],
    build: (base) => {
      const subtree = { ...base.action.subtree, matrix: unsortedMatrix(base) };
      const action = { ...base.action, subtree };
      return withRootLists({ ...base, action }, "absent close beside two root lists");
    },
  },
  ...overlapEdits.flatMap((edit) =>
    [edit.rootReplace, edit.rootReopen].map((name) => ({
      name,
      enters: [name],
      build: (base: History) => besideNamesakes(base, edit, name),
    })),
  ),
  {
    name: twoShared,
    enters: [twoShared],
    build: (base) => {
      const [first, next, absent] = trio(base);
      const shown = base.action.subtree;
      const peer = second(base);
      // Different lengths distinguish the names. Changing each last segment
      // distinguishes its two occurrences even when the base repeats a payload.
      const segments = [peer.segments[0]];
      if (shown.segments.length === 1) {
        segments.push(shown.segments[0]);
      }
      const inner = [
        { outlet: first, subtree: shown },
        { outlet: next, subtree: { ...peer, segments } },
      ];
      const named = inner.map(({ outlet, subtree }) => ({
        at: 0,
        outlet,
        subtree: changed(subtree),
      }));
      if (base.action.escaped) {
        named.reverse();
      }

      return {
        ...base,
        named,
        wrapped: { ...inner[0], at: rootParent },
        wrappedPeers: inner.slice(1),
        action: close(base, 0, [], absent),
      };
    },
  },
  ...rootPathChanges.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withRootLists(base, name),
  })),
  {
    name: "repeat a close with a matrix and repeated values, with and without editing the first link",
    enters: repeatActions,
    build: (base) => ({
      ...base,
      primary: pathOf(base, 1),
      matrix: unsortedMatrix(base),
      query: unsortedQuery(base),
      action: { ...base.action, kind: "close" },
      calls: 2,
    }),
  },
  ...deepRootActions.map((name) => ({
    name,
    enters: [name],
    build: (base: History) => withDeepRoots(base, name),
  })),
];

// Builders choose their own pathless parents. An incidental one could add the outlet
// an absent close needs to leave out, or make a readable spelling case unreadable.
export const constructed = constructions.map(({ name, enters, build }) => ({
  name,
  enters,
  build: ({ wrapped: _wrapped, wrappedPeers: _peers, named, ...base }: History) =>
    build({ ...base, named: named.map(({ children: _children, ...spec }) => spec) }),
}));

// ---------------------------------------------------------------- fixed histories
// The 29 distinct inputs of the seven example tests these laws replaced, as decoded data, then
// the reopens review found unjudged. Their spelling may differ (an escaped target escapes every
// byte), their trees don't. Each runs through the same model, driver and check as every other
// history.

const leaf = (
  segments: SubtreeSpec["segments"],
  matrix: readonly MatrixSpec[] = [],
): SubtreeSpec => ({
  segments,
  matrix,
  primary: [],
  inner: [],
});

function history(
  parts: Omit<Partial<History>, "action"> & { readonly action?: Partial<ActionSpec> },
): History {
  return {
    primary: [],
    matrix: [],
    named: [],
    query: [],
    fragment: null,
    calls: 1,
    ...parts,
    action: {
      kind: "primary",
      keep: 0,
      tail: [],
      escaped: false,
      matrix: [],
      outlet: "chat",
      subtree: leaf(["a"]),
      scalars: [],
      query: [],
      fragment: null,
      ...parts.action,
    },
  };
}

// /products/(list//detail:item/3)(chat:chat/7)?sort=price
const start = {
  primary: ["products", "list"],
  named: [
    { at: 1, outlet: "detail", subtree: leaf(["item", "3"]) },
    { at: 0, outlet: "chat", subtree: leaf(["chat", "7"]) },
  ],
  query: [["sort", "price"]],
} as const satisfies Partial<History>;

// /teams/4/(list//detail:item/3)(chat:chat/7)?old=1#old
const teams = {
  primary: ["teams", "4", "list"],
  named: [
    { at: 2, outlet: "detail", subtree: leaf(["item", "3"]) },
    { at: 0, outlet: "chat", subtree: leaf(["chat", "7"]) },
  ],
  query: [["old", "1"]],
  fragment: "old",
} as const satisfies Partial<History>;

// /products/(list//detail:item/3)
const productsDetail = {
  primary: ["products", "list"],
  named: [{ at: 1, outlet: "detail", subtree: leaf(["item", "3"]) }],
} as const satisfies Partial<History>;

// /products;view=grid/(list//detail:item/3;tab=specs)
const matrix = {
  primary: ["products", "list"],
  matrix: [[0, "view", "grid"]],
  named: [{ at: 1, outlet: "detail", subtree: leaf(["item", "3"], [[1, "tab", "specs"]]) }],
} as const satisfies Partial<History>;

// /account/(profile//aside:help/(x:y))
const nested = {
  primary: ["account", "profile"],
  named: [
    {
      at: 1,
      outlet: "aside",
      subtree: { segments: ["help"], matrix: [], primary: [], inner: [["x", ["y"]]] },
    },
  ],
} as const satisfies Partial<History>;

// /teams;view=grid;tab=specs/4(chat:chat/8//detail:item/1)?tag=a&tag=b&page=2#top
const keys = {
  primary: ["teams", "4"],
  matrix: [
    [0, "view", "grid"],
    [0, "tab", "specs"],
  ],
  named: [
    { at: 0, outlet: "chat", subtree: leaf(["chat", "8"]) },
    { at: 0, outlet: "detail", subtree: leaf(["item", "1"]) },
  ],
  query: [
    ["tag", "a"],
    ["tag", "b"],
    ["page", "2"],
  ],
  fragment: "top",
} as const satisfies Partial<History>;

function reopenHelp(shown: SubtreeSpec, incoming: SubtreeSpec): History {
  return history({
    primary: ["teams"],
    named: [{ at: 0, outlet: "aside", subtree: shown }],
    action: { kind: "branch", outlet: "aside", subtree: incoming },
    calls: 2,
  });
}

const helpWithKeys = leaf(["help"], keys.matrix);
const helpWithChildren: SubtreeSpec = {
  ...leaf(["help"]),
  primary: ["a"],
  inner: [["x", ["y"]]],
  innerMatrix: keys.matrix,
};
const helpWithoutPrimary: SubtreeSpec = { ...helpWithChildren, primary: [] };

function reopenWithPrimaryKeys(
  before: readonly MatrixSpec[],
  after: readonly MatrixSpec[],
): History {
  const group: SubtreeSpec = { ...leaf(["help"]), primary: ["a"], inner: [["x", ["y"]]] };

  return {
    ...reopenHelp({ ...group, primaryMatrix: before }, { ...group, primaryMatrix: after }),
    query: [
      ["tag", "a"],
      ["page", "2"],
    ],
    fragment: "top",
  };
}

const view = keys.matrix.slice(0, 1);

const wrapperBase = {
  primary: ["a", "b"],
  named: [{ at: 1, outlet: "detail", subtree: leaf(["d"]) }],
  wrapped: { at: 0, outlet: "aside", subtree: leaf(["c"]) },
  query: [
    ["z", "1"],
    ["z", "2"],
    ["a", "3"],
  ],
  fragment: "top",
  calls: 2,
} as const satisfies Partial<History>;

const inside = {
  at: 1,
  outlet: "aside",
  children: "wrapped",
  subtree: { ...leaf(["c"]), primary: ["b"], inner: [["detail", ["d"]]] },
} as const satisfies NamedSpec;
const insideAside = {
  primary: ["a"],
  named: [inside],
  query: wrapperBase.query,
  fragment: "top",
  calls: 2,
  action: { kind: "close" },
} as const;

const lone = { ...wrapperBase, named: [] } as const;
const coincident = {
  ...wrapperBase,
  wrapped: { ...wrapperBase.wrapped, outlet: "detail" },
} as const;
const chatBase = {
  primary: ["teams"],
  matrix: view,
  named: [
    { at: 0, outlet: "chat", subtree: leaf(["chat", "7"]) },
    { at: 0, outlet: "detail", subtree: leaf(["home"]) },
  ],
  query: [
    ["tag", "a"],
    ["tag", "b"],
  ],
  fragment: "top",
  calls: 2,
} as const satisfies Partial<History>;
const settings = leaf(["chat", "7", "settings"]);

function prefixExamples() {
  const cases: { name: string; history: History }[] = [];
  const short = { ...helpWithChildren, innerMatrix: [] };
  const tab = [[0, "tab", "grid"]] as const;
  const replacements: [string, SubtreeSpec, SubtreeSpec][] = [
    ["head", leaf(["help"]), leaf(["help", "b"])],
    ["primary child", short, { ...short, primary: ["a", "b"] }],
    ["inner child", short, { ...short, inner: [["x", ["y", "b"]]] }],
    ["head key", leaf(["help"], view), leaf(["help"], tab)],
    ["head value", leaf(["help"], view), leaf(["help"], changedValue(view))],
    ["inner key", { ...short, innerMatrix: view }, { ...short, innerMatrix: tab }],
  ];
  for (const [part, from, to] of replacements) {
    for (const [direction, shown, incoming] of [
      ["forward", from, to],
      ["back", to, from],
      ["same", from, from],
    ] as const) {
      cases.push({
        name: `help ${part} ${direction}`,
        history: {
          ...reopenHelp(shown, incoming),
          query: [
            ["tag", "a"],
            ["page", "2"],
          ],
          fragment: "top",
        },
      });
    }
  }

  return cases;
}

export const fixed: readonly { name: string; history: History }[] = [
  // a primary URL keeps each named branch whose concrete anchor stays on the new path
  {
    name: "primary 1: /products/list?page=2",
    history: history({ ...start, action: { keep: 2, query: [["page", "2"]] } }),
  },
  { name: "primary 2: /plain", history: history({ ...start, action: { tail: ["plain"] } }) },
  { name: "primary 3: /products", history: history({ ...start, action: { keep: 1 } }) },
  {
    name: "primary 4: /plain?x=1#end from /products/list#top",
    history: history({
      primary: ["products", "list"],
      fragment: "top",
      action: { tail: ["plain"], query: [["x", "1"]], fragment: "end" },
    }),
  },
  {
    name: "primary 5: /teams/5/list",
    history: history({ ...teams, action: { keep: 1, tail: ["5", "list"] } }),
  },
  {
    name: "primary 6: /teams/%34/list?new=2#new",
    history: history({
      ...teams,
      action: { keep: 3, escaped: true, query: [["new", "2"]], fragment: "new" },
    }),
  },
  // a branch URL on the current path opens or replaces its outlet and keeps the rest
  {
    name: "open on path 1: detail beside /products/list",
    history: history({
      primary: ["products", "list"],
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["item", "3"]) },
    }),
  },
  {
    name: "open on path 2: detail item/4",
    history: history({
      ...start,
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["item", "4"]) },
    }),
  },
  {
    name: "open on path 3: chat chat/8",
    history: history({
      ...start,
      action: { kind: "branch", outlet: "chat", subtree: leaf(["chat", "8"]) },
    }),
  },
  {
    name: "open on path 4: chat beside /products/list?page=4#keep",
    history: history({
      primary: ["products", "list"],
      query: [["page", "4"]],
      fragment: "keep",
      action: { kind: "branch", outlet: "chat", subtree: leaf(["chat", "7"]) },
    }),
  },
  {
    name: "open on path 5: chat a/b at /",
    history: history({ action: { kind: "branch", outlet: "chat", subtree: leaf(["a", "b"]) } }),
  },
  // a branch URL off the current path takes its anchor as the primary path
  {
    name: "open off path 1: products detail from /plain(chat:chat/7)?old=1#old",
    history: history({
      primary: ["plain"],
      named: [{ at: 0, outlet: "chat", subtree: leaf(["chat", "7"]) }],
      query: [["old", "1"]],
      fragment: "old",
      action: {
        kind: "branch",
        tail: ["products"],
        outlet: "detail",
        subtree: leaf(["item", "3"]),
      },
    }),
  },
  {
    name: "open off path 2: team 5 detail",
    history: history({
      ...teams,
      query: [],
      fragment: null,
      action: {
        kind: "branch",
        keep: 1,
        tail: ["5"],
        outlet: "detail",
        subtree: leaf(["item", "1"]),
      },
    }),
  },
  // close removes the outlet its anchor pattern matches, whatever it shows
  {
    name: "close 1: chat",
    history: history({ ...start, action: { kind: "close", outlet: "chat" } }),
  },
  {
    name: "close 2: detail at products",
    history: history({ ...start, action: { kind: "close", keep: 1, outlet: "detail" } }),
  },
  {
    name: "close 3: detail at teams/$teamId",
    history: history({
      primary: ["teams", "4"],
      named: [{ at: 2, outlet: "detail", subtree: leaf(["item", "3"]) }],
      query: [["q", "1"]],
      fragment: "f",
      action: { kind: "close", keep: 2, outlet: "detail", scalars: [false, true] },
    }),
  },
  {
    name: "close 4: chat showing unknown/path",
    history: history({
      primary: ["plain"],
      named: [{ at: 0, outlet: "chat", subtree: leaf(["unknown", "path"]) }],
      query: [["q", "1"]],
      fragment: "f",
      action: { kind: "close", outlet: "chat" },
    }),
  },
  {
    name: "close 5: chat showing chat/7/settings",
    history: history({
      primary: ["products", "list"],
      named: [{ at: 0, outlet: "chat", subtree: leaf(["chat", "7", "settings"]) }],
      query: [["page", "4"]],
      fragment: "keep",
      action: { kind: "close", outlet: "chat" },
    }),
  },
  // a close with nothing to close returns a tree equal to the base (each called twice)
  {
    name: "unchanged close 1: no chat open",
    history: history({
      primary: ["products", "list"],
      query: [["page", "4"]],
      fragment: "keep",
      action: { kind: "close", outlet: "chat" },
      calls: 2,
    }),
  },
  {
    name: "unchanged close 2: detail at teams/$id off the path",
    history: history({
      primary: ["products", "list"],
      named: start.named,
      action: { kind: "close", tail: ["teams", "1"], outlet: "detail", scalars: [false, true] },
      calls: 2,
    }),
  },
  {
    name: "unchanged close 3: detail at products from /(chat:chat/7)",
    history: history({
      named: [{ at: 0, outlet: "chat", subtree: leaf(["chat", "7"]) }],
      action: { kind: "close", tail: ["products"], outlet: "detail" },
      calls: 2,
    }),
  },
  {
    name: "unchanged close 4: detail at plain",
    history: history({
      ...productsDetail,
      action: { kind: "close", tail: ["plain"], outlet: "detail" },
      calls: 2,
    }),
  },
  {
    name: "unchanged close 5: chat at products",
    history: history({
      ...productsDetail,
      action: { kind: "close", keep: 1, outlet: "chat" },
      calls: 2,
    }),
  },
  // matrix params stay with the segments they were written on
  {
    name: "matrix 1: detail item/4 opens beside view=grid",
    history: history({
      ...matrix,
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["item", "4"]) },
    }),
  },
  {
    name: "matrix 2: detail closes beside view=grid",
    history: history({ ...matrix, action: { kind: "close", keep: 1, outlet: "detail" } }),
  },
  {
    name: "matrix 3: /products/list keeps tab=specs",
    history: history({ ...matrix, action: { keep: 2 } }),
  },
  {
    name: "matrix 4: /products;view=list/list",
    history: history({ ...productsDetail, action: { keep: 2, matrix: [[0, "view", "list"]] } }),
  },
  // hand-written named groups follow the same rules and keep their subtrees
  {
    name: "native 1: /account/settings keeps aside help/(x:y), called twice",
    history: history({ ...nested, action: { keep: 1, tail: ["settings"] }, calls: 2 }),
  },
  {
    name: "native 2: aside closes",
    history: history({ ...nested, action: { kind: "close", keep: 1, outlet: "aside" } }),
  },
  // a reopen with the same segment paths replaces what the outlet showed, or keeps B's URL
  {
    name: "same paths 1: detail item/3 reopens without tab=specs",
    history: history({
      ...matrix,
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["item", "3"]) },
    }),
  },
  {
    name: "same paths 2: aside help reopens without (x:y)",
    history: history({
      ...nested,
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["help"]) },
    }),
  },
  {
    name: "same paths 3: detail item/3;tab=specs reopens as it shows",
    history: history({
      ...matrix,
      action: {
        kind: "branch",
        keep: 1,
        outlet: "detail",
        subtree: leaf(["item", "3"], [[1, "tab", "specs"]]),
      },
    }),
  },
  {
    name: "same paths 4: aside help/(x:y) reopens as it shows",
    history: history({
      ...nested,
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: nested.named[0].subtree },
    }),
  },
  // B's query keys and matrix params, in an order no sort gives, kept where B's URL is
  {
    name: "keys 1: chat chat/8 reopens before detail",
    history: history({
      ...keys,
      action: { kind: "branch", outlet: "chat", subtree: leaf(["chat", "8"]) },
      calls: 2,
    }),
  },
  {
    name: "keys 2: aside closes with nothing to close",
    history: history({ ...keys, action: { kind: "close", outlet: "aside" }, calls: 2 }),
  },
  {
    name: "same paths 5: aside help gains view=grid",
    history: reopenHelp(leaf(["help"]), leaf(["help"], [[0, "view", "grid"]])),
  },
  {
    name: "same paths 6: aside help gains (x:y)",
    history: reopenHelp(leaf(["help"]), nested.named[0].subtree),
  },
  {
    name: "same paths 7: aside help/(x:y) reopens with (x:b)",
    history: reopenHelp(nested.named[0].subtree, { ...leaf(["help"]), inner: [["x", ["b"]]] }),
  },
  {
    name: "keys 3: chat reopens beside aside help;view=grid;tab=specs",
    history: history({
      primary: ["teams"],
      named: [
        { at: 0, outlet: "chat", subtree: leaf(["help"]) },
        { at: 0, outlet: "aside", subtree: leaf(["help"], keys.matrix) },
      ],
      action: { kind: "branch", outlet: "chat", subtree: leaf(["help"]) },
      calls: 2,
    }),
  },
  {
    name: "keys 4: /a;view=grid;tab=specs?tag=1&page=2 to /b",
    history: history({
      primary: ["a"],
      matrix: keys.matrix,
      query: [
        ["tag", "1"],
        ["page", "2"],
      ],
      action: { tail: ["b"] },
    }),
  },
  {
    name: "keys 5: /a to /b?tag=1&page=2",
    history: history({
      primary: ["a"],
      action: {
        tail: ["b"],
        query: [
          ["tag", "1"],
          ["page", "2"],
        ],
      },
    }),
  },
  {
    name: "aside help reopens between extra and chat",
    history: history({
      primary: ["teams"],
      named: [
        { at: 0, outlet: "extra", subtree: leaf(["a"]) },
        { at: 0, outlet: "aside", subtree: leaf(["help"]) },
        { at: 0, outlet: "chat", subtree: leaf(["b"]) },
      ],
      action: { kind: "branch", outlet: "aside", subtree: leaf(["help"]) },
      calls: 2,
    }),
  },
  {
    name: "aside help reopens with view before tab",
    history: reopenHelp(helpWithKeys, helpWithKeys),
  },
  {
    name: "aside help changes only x:y from grid to list",
    history: reopenHelp(helpWithChildren, {
      ...helpWithChildren,
      innerMatrix: [
        [0, "view", "list"],
        [0, "tab", "specs"],
      ],
    }),
  },
  {
    name: "aside help changes a to b beside x:y",
    history: reopenHelp(helpWithChildren, { ...helpWithChildren, primary: ["b"] }),
  },
  {
    name: "aside help drops a beside x:y",
    history: reopenHelp(helpWithChildren, helpWithoutPrimary),
  },
  {
    name: "aside help adds a beside x:y",
    history: reopenHelp(helpWithoutPrimary, helpWithChildren),
  },
  {
    name: "independent query maps from /a?tag=b to /a?page=2",
    history: history({
      primary: ["a"],
      query: [["tag", "b"]],
      action: { keep: 1, query: [["page", "2"]] },
    }),
  },
  {
    name: "independent maps when reopening help from /b(aside:help)?sort=price",
    history: history({
      primary: ["b"],
      query: [["sort", "price"]],
      named: [{ at: 0, outlet: "aside", subtree: leaf(["help"]) }],
      action: { kind: "branch", outlet: "aside", subtree: leaf(["help"]) },
    }),
  },
  { name: "a gains view beside x:y", history: reopenWithPrimaryKeys([], view) },
  { name: "a gains tab beside x:y", history: reopenWithPrimaryKeys(view, keys.matrix) },
  {
    name: "a keeps tab and gains view beside x:y",
    history: reopenWithPrimaryKeys(keys.matrix.slice(1), [...keys.matrix].reverse()),
  },
  { name: "a loses view beside x:y", history: reopenWithPrimaryKeys(view, []) },
  { name: "a loses tab beside x:y", history: reopenWithPrimaryKeys(keys.matrix, view) },
  {
    name: "a keeps view and tab beside x:y",
    history: reopenWithPrimaryKeys(keys.matrix, keys.matrix),
  },
  {
    name: "a changes view beside x:y",
    history: reopenWithPrimaryKeys(view, [[0, "view", "list"]]),
  },
  {
    name: "both teams query maps keep their prototypes",
    history: history({
      primary: ["teams"],
      query: [
        ["tag", "a"],
        ["page", "2"],
      ],
      action: {
        keep: 1,
        query: [
          ["tag", "b"],
          ["page", "2"],
        ],
      },
    }),
  },
  {
    name: "chat 7 opens settings",
    history: history({ ...chatBase, action: { kind: "branch", subtree: settings } }),
  },
  {
    name: "chat 7 closes settings",
    history: history({
      ...chatBase,
      named: [{ at: 0, outlet: "chat", subtree: settings }, chatBase.named[1]],
      action: { kind: "branch", subtree: chatBase.named[0].subtree },
    }),
  },
  ...prefixExamples(),
  {
    name: "absent chat above a pathless group inside aside",
    history: history(insideAside),
  },
  {
    name: "detail alone inside a wrapped group in aside",
    history: history({
      ...insideAside,
      named: [{ ...inside, subtree: { ...inside.subtree, primary: [] } }],
    }),
  },
  {
    name: "redundant levels on the path and inside aside",
    history: history({
      ...lone,
      wrapped: { ...inside, at: 0 },
      action: { kind: "close" },
    }),
  },
  {
    name: "both detail outlets inside aside with unsorted matrix keys",
    history: history({
      ...insideAside,
      named: [
        {
          ...inside,
          children: "twins",
          subtree: {
            ...inside.subtree,
            matrix: [
              [0, "view", "grid"],
              [0, "tab", "list"],
            ],
          },
        },
      ],
    }),
  },
  {
    name: "absent root chat above aside and notes inside detail's sibling",
    history: history({
      ...wrapperBase,
      wrappedPeers: [{ outlet: "notes", subtree: leaf(["n"]) }],
      query: [],
      fragment: null,
      action: { kind: "close" },
    }),
  },
  {
    name: "change aside from c to x while both detail outlets stay open",
    history: history({
      ...wrapperBase,
      wrapped: { at: 0, outlet: "detail", subtree: leaf(["c"]) },
      wrappedPeers: [{ outlet: "aside", subtree: leaf(["c"]) }],
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["x"]) },
    }),
  },
  {
    name: "close absent chat on /(/(/(b//notes:n//aside:c)//detail:d)//feed:f)",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "feed", subtree: leaf(["f"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["d"]) },
      wrappedPeers: [
        { nextList: true, outlet: "notes", subtree: leaf(["n"]) },
        { outlet: "aside", subtree: leaf(["c"]) },
      ],
      calls: 2,
      action: { kind: "close" },
    }),
  },
  {
    name: "absent chat close beside two root detail outlets",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      calls: 2,
      action: { kind: "close" },
    }),
  },
  {
    name: "absent chat close beside two root detail outlets with a query and fragment",
    history: history({
      ...wrapperBase,
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      action: { kind: "close" },
    }),
  },
  {
    name: "absent chat close beside aside and detail at the root",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "aside", subtree: leaf(["c"]) },
      action: { kind: "close" },
    }),
  },
  {
    name: "open chat after both root lists without a primary path",
    history: history({
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "aside", subtree: leaf(["c"]) },
      query: wrapperBase.query,
      fragment: "top",
      calls: 2,
      action: { kind: "branch", subtree: leaf(["e"]) },
    }),
  },
  {
    name: "change aside after notes under a pathless parent",
    history: history({
      ...wrapperBase,
      wrapped: { at: 0, outlet: "notes", subtree: leaf(["n"]) },
      wrappedPeers: [{ outlet: "aside", subtree: leaf(["c"]) }],
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["x"]) },
    }),
  },
  {
    name: "change a lone wrapped aside from c to x",
    history: history({
      ...lone,
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["x"]) },
    }),
  },
  {
    name: "open root chat above a lone wrapped aside",
    history: history({ ...lone, action: { kind: "branch", subtree: leaf(["room"]) } }),
  },
  {
    name: "primary a/b beside a lone wrapped aside",
    history: history({ ...lone, action: { keep: 2 } }),
  },
  {
    name: "absent root chat above a lone wrapped aside",
    history: history({ ...lone, action: { kind: "close" } }),
  },
  {
    name: "absent detail beside a lone wrapped aside",
    history: history({ ...lone, action: { kind: "close", keep: 1, outlet: "detail" } }),
  },
  {
    name: "reopen a lone wrapped aside",
    history: history({
      ...lone,
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["c"]) },
    }),
  },
  {
    name: "unmatched close preserves a lone wrapped aside and primary matrix keys",
    history: history({
      ...lone,
      matrix: [
        [0, "view", "grid"],
        [0, "tab", "list"],
      ],
      action: { kind: "close", tail: ["unknown"], outlet: "aside" },
    }),
  },
  {
    name: "append chat to the anchor above a wrapped aside",
    history: history({
      ...wrapperBase,
      query: [],
      fragment: null,
      action: { kind: "branch", keep: 1, subtree: leaf(["e"]) },
    }),
  },
  {
    name: "append chat to the anchor above two detail outlets",
    history: history({ ...coincident, action: { kind: "branch", keep: 1, subtree: leaf(["e"]) } }),
  },
  {
    name: "absent chat beside two detail parents",
    history: history({ ...coincident, action: { kind: "close" } }),
  },
  {
    name: "open chat beside two detail parents",
    history: history({ ...coincident, action: { kind: "branch", subtree: leaf(["room"]) } }),
  },
  {
    name: "primary a/b beside two detail parents",
    history: history({ ...coincident, action: { keep: 2 } }),
  },
  {
    name: "absent chat above aside and detail",
    history: history({ ...wrapperBase, action: { kind: "close" } }),
  },
  {
    name: "close a lone wrapped aside above b",
    history: history({
      ...wrapperBase,
      named: [],
      action: { kind: "close", keep: 1, outlet: "aside" },
    }),
  },
  {
    name: "open detail beside a lone wrapped aside",
    history: history({
      ...wrapperBase,
      named: [],
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["d"]) },
    }),
  },
  {
    name: "reopen the outer detail",
    history: history({
      ...wrapperBase,
      action: { kind: "branch", keep: 1, outlet: "detail", subtree: leaf(["d"]) },
    }),
  },
  {
    name: "reopen the wrapped aside",
    history: history({
      ...wrapperBase,
      action: { kind: "branch", keep: 1, outlet: "aside", subtree: leaf(["c"]) },
    }),
  },
  {
    name: "reopen chat above aside and detail",
    history: history({
      ...wrapperBase,
      named: [...wrapperBase.named, { at: 0, outlet: "chat", subtree: leaf(["room"]) }],
      action: { kind: "branch", subtree: leaf(["room"]) },
    }),
  },
  {
    name: "absent chat close keeps view before tab on the pathless root's aside",
    history: history({
      ...wrapperBase,
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: {
        at: rootParent,
        outlet: "aside",
        subtree: leaf(
          ["c"],
          [
            [0, "view", "grid"],
            [0, "tab", "list"],
          ],
        ),
      },
      action: { kind: "close" },
    }),
  },
  {
    name: "replace aside while both root detail outlets survive",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      wrappedPeers: [{ outlet: "aside", subtree: leaf(["c"]) }],
      action: { kind: "branch", outlet: "aside", subtree: leaf(["x"]) },
    }),
  },
  {
    name: "close absent chat while both root lists keep detail and notes",
    history: history({
      primary: ["b"],
      named: [
        { at: 0, outlet: "detail", subtree: leaf(["d"]) },
        { at: 0, outlet: "notes", subtree: leaf(["e"]) },
      ],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      wrappedPeers: [{ outlet: "notes", subtree: leaf(["n"]) }],
      action: { kind: "close" },
    }),
  },
  {
    name: "change b to x with detail in both root lists",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      action: { kind: "primary", tail: ["x"] },
    }),
  },
  {
    name: "open chat under x with detail in both root lists",
    history: history({
      primary: ["b"],
      named: [{ at: 0, outlet: "detail", subtree: leaf(["d"]) }],
      wrapped: { at: rootParent, outlet: "detail", subtree: leaf(["c"]) },
      action: { kind: "branch", tail: ["x"], outlet: "chat", subtree: leaf(["e"]) },
    }),
  },
  {
    name: "twice close absent chat on /b;tab=list?z=1&z=2",
    history: history({
      primary: ["b"],
      matrix: [[0, "tab", "list"]],
      query: [
        ["z", "1"],
        ["z", "2"],
      ],
      action: { kind: "close", outlet: "chat" },
      calls: 2,
    }),
  },
];

// ---------------------------------------------------------------- wiring

/** The generated source every composition law runs, requiring `required` by construction. */
export function histories(required: readonly State[]) {
  return {
    arbitrary: historyArbitrary,
    runs: 100,
    fixedSeeds: [1],
    states: required,
    measured: allStates.filter((state) => !required.includes(state)),
    fixed,
    constructed: constructed.map(({ name, enters, build }) => ({
      name,
      enters: enters.filter((state) => required.includes(state)),
      build,
    })),
  };
}

// A planned repeat alone can't show which second calls actually ran.
export function reached(plan: Plan, trace: ReadonlyArray<Observation>): State[] {
  return reachOf(plan).filter((state) => {
    if (state === repeatActions[0]) {
      return trace.some(({ checkpoint }) => checkpoint === "call 1");
    }
    if (state === repeatActions[1]) {
      return trace.some(({ checkpoint }) => checkpoint === "call 1 intact");
    }
    return true;
  });
}
