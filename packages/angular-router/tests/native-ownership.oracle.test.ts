/**
 * This oracle owns which remaining URL segments a sibling pathless group admits, checked on the
 * result of the ownership guard that `owned(claims)` puts first in the group record's `canMatch`.
 * It owns `_generated/src/owned.ts#owned`.
 *
 * ```ts
 * owned([["team", ":"], ["docs", "**"]]).canMatch[0](route, url("team/7"))   // → true
 * owned([["team", ":"], ["docs", "**"]]).canMatch[0](route, url("team/7/x")) // → false: no prefix
 * owned([["docs", "**"]]).canMatch[0](route, url("docs"))                    // → true: ** takes nothing
 * owned([["home"]]).canMatch[0](route, url("Home"))                          // → false: exact text
 * owned([]).canMatch[0](route, url(""))                                      // → false: owns nothing
 * ```
 *
 * Why does `team/7/x` stay with another group when `team/7` belongs to this one? A group record
 * keeps `path: ""` and matches by prefix, so Angular offers it every remaining segment; only the
 * guard keeps the group from claiming URLs below its own routes. A claim is a whole path, never a
 * prefix: a guard that stops comparing once a claim's words run out hands the group every
 * longer URL, and the visitor gets the group's layout around a not-found page instead of the
 * sibling's route.
 *
 * Two parts decide. The claims are the paths, relative to the group, of its descendants in its
 * own outlet group, as generation writes them: static words, `":"` for one param and a final
 * `"**"` for a catchall's rest. The remaining segments are Angular's decoded segments below the
 * group's parent, each with its own matrix params.
 *
 * The law. Ownership: for every list of valid sibling pathless group claims and remaining decoded
 * segments, the ownership guard admits the candidate exactly when a whole claim describes that
 * sequence: a static word equals the decoded text exactly (case and Unicode form included), `":"`
 * takes one segment whatever its text, a final `"**"` takes zero or more. Matrix values do not
 * participate. An empty list owns nothing, one empty claim owns only the empty sequence. Changing
 * the caller's arrays after `owned` returns changes nothing. (SPEC §8 "Matching": "it admits the
 * remaining segments only when one of the group's claims fits them … static text exactly and
 * decoded, one segment per param, zero or more for a catchall's rest"; §11 emission of claims;
 * decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule B of the native
 * records design.)
 *
 * How the oracle knows: the model is a recursive matcher over whole word sequences, written from
 * the three token rules and nothing else; it never sees the guard. Histories draw up to four
 * claims and up to six URLs; most URLs are instantiated from a drawn claim (exact, one word
 * longer, one word shorter, a static word with another case or Unicode form, with matrix params),
 * so admitted and near-miss URLs are both common, beside free random ones. After `owned` returns,
 * the driver may rewrite, truncate or extend the caller's claim arrays; the model keeps the
 * claims as drawn. The driver builds real `UrlSegment`s and records each guard result exactly, so
 * a truthy non-boolean is a violation too.
 *
 * Limits: which claims a group gets is the generator's (§11, the generation checks); this oracle
 * takes them as given and owns only the guard. The adapters `owned` puts after the guard, and
 * everything it passes through, are the matching-guard oracle's (`native-guards.oracle.test.ts`).
 * Claims hold at most three words before an optional `"**"`, URLs at most six segments, over a
 * fixed vocabulary that covers each rule's boundary; a rule that only shows on longer paths is not
 * seen.
 */
import "@angular/compiler";
import { UrlSegment } from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { owned } from "../_generated/src/owned.js";
import {
  at,
  groupOwns,
  judged,
  segmentWords,
  staticWords,
  type Claim,
  type Observe,
  type Subject,
} from "./native-oracle.js";

const law = "ownership";

// A claim as drawn: words before an optional final "**". `":"` stands for a param.
const claimDraw = fc.record({
  words: fc.array(fc.oneof(fc.constantFrom(...staticWords), fc.constant(":")), { maxLength: 3 }),
  rest: fc.boolean(),
});

// Matrix params Angular keeps beside a segment's path, a key named `path` included.
const matrices = [{}, { view: "compact" }, { path: "x", ";": "" }] as const;

// A URL drawn from a claim: which claim, the words that fill its params and rest, and one change.
const tweaks = ["exact", "longer", "shorter", "other case", "other form", "matrix"] as const;
const fromClaimDraw = fc.record({
  claim: fc.nat(3),
  fill: fc.array(fc.constantFrom(...segmentWords), { maxLength: 3 }),
  tweak: fc.constantFrom(...tweaks),
});
const freeDraw = fc.array(
  fc.record({ text: fc.constantFrom(...segmentWords), matrix: fc.nat(matrices.length - 1) }),
  { maxLength: 4 },
);
const urlDraw = fc.oneof(fc.record({ from: fromClaimDraw }), fc.record({ free: freeDraw }));

const edits = ["none", "rewrite", "truncate", "extend"] as const;
// How a constructed history's name describes each edit of the caller's arrays.
const editedAs = { rewrite: "rewritten", truncate: "emptied", extend: "extended" } as const;
const historyDraw = fc.record({
  claims: fc.array(claimDraw, { maxLength: 4 }),
  urls: fc.array(urlDraw, { minLength: 1, maxLength: 6 }),
  edit: fc.constantFrom(...edits),
});
type History = typeof historyDraw extends fc.Arbitrary<infer H> ? H : never;
type UrlDraw = History["urls"][number];

/** One remaining segment: its decoded text and its matrix params. */
interface Segment {
  readonly text: string;
  readonly matrix: number;
}

/** The plan: the claims as `owned` receives them, the URLs it is asked about, the caller's edit. */
interface Plan {
  readonly claims: readonly Claim[];
  readonly urls: readonly (readonly Segment[])[];
  readonly edit: History["edit"];
  /** How each URL was made, for reach only. */
  readonly made: readonly UrlDraw[];
}

const claimOf = ({ words, rest }: History["claims"][number]): Claim =>
  rest ? [...words, "**"] : words;

// Another case of a word, or its other Unicode form; a word with neither stays.
function otherCase(word: string): string {
  return word.toUpperCase() === word ? word.toLowerCase() : word.toUpperCase();
}

function otherForm(word: string): string {
  return word.normalize("NFC") === word ? word.normalize("NFD") : word.normalize("NFC");
}

/** The segments a URL draw names: a claim filled in and changed once, or free segments. */
function urlOf(claims: readonly Claim[], draw: UrlDraw): readonly Segment[] {
  if ("free" in draw) {
    return draw.free;
  }

  const { claim: index, fill, tweak } = draw.from;
  const claim = claims.length === 0 ? [] : claims[index % claims.length];
  const words: string[] = [];
  let next = 0;
  const take = (): string => fill[next++ % Math.max(fill.length, 1)] ?? "x";

  for (const token of claim) {
    if (token === "**") {
      words.push(...fill.slice(0, 2));
    } else {
      words.push(token === ":" ? take() : token);
    }
  }

  const first = words.findIndex(
    (_, position) => claim[position] !== ":" && claim[position] !== "**",
  );

  switch (tweak) {
    case "longer":
      words.push(take());
      break;
    case "shorter":
      words.pop();
      break;
    case "other case":
      if (first >= 0) {
        words[first] = otherCase(words[first]);
      }
      break;
    case "other form":
      if (first >= 0) {
        words[first] = otherForm(words[first]);
      }
      break;
    default:
      break;
  }

  return words.map((text, position) => ({
    text,
    matrix: tweak === "matrix" ? 1 + (position % 2) : 0,
  }));
}

function resolve(history: History): Plan {
  const claims = history.claims.map(claimOf);

  return {
    claims,
    urls: history.urls.map((draw) => urlOf(claims, draw)),
    edit: history.edit,
    made: history.urls,
  };
}

/** The model: whether each URL's decoded words are described by a whole claim. */
function model(plan: Plan): { readonly results: readonly boolean[] } {
  return {
    results: plan.urls.map((url) =>
      groupOwns(
        plan.claims,
        url.map((segment) => segment.text),
      ),
    ),
  };
}

/**
 * The driver: hands `owned` fresh copies of the claims, then changes them as the caller's edit
 * says, and asks the guard about each URL with Angular's own segments. Angular's route argument
 * is a native record the guard must not read.
 */
function drive(plan: Plan, observe: Observe, subject: Subject): void {
  const callerClaims = plan.claims.map((claim) => [...claim]);
  const guard = subject.call(() => owned(callerClaims).canMatch![0]) as (
    route: unknown,
    segments: unknown,
  ) => unknown;

  switch (plan.edit) {
    case "rewrite":
      for (const claim of callerClaims) {
        claim.fill("**");
      }
      callerClaims.push(["**"]);
      break;
    case "truncate":
      for (const claim of callerClaims) {
        claim.length = 0;
      }
      callerClaims.length = 0;
      break;
    case "extend":
      for (const claim of callerClaims) {
        claim.push("**");
      }
      callerClaims.unshift([]);
      break;
    default:
      break;
  }

  const route = { path: "", children: [] };

  observe(
    "results",
    plan.urls.map((url) => {
      const segments = url.map(
        (segment) => new UrlSegment(segment.text, { ...matrices[segment.matrix] }),
      );

      return subject.call(() => guard(route, segments));
    }),
  );
}

/** The states a plan enters, from the plan and the model alone. */
function reached(plan: Plan): string[] {
  const states = new Set<string>();
  const expected = model(plan).results;

  if (plan.claims.length === 0) {
    states.add("no claims");
  }

  if (plan.claims.some((claim) => claim.length === 0)) {
    states.add("an empty claim");
  }

  if (plan.edit !== "none") {
    states.add("caller arrays changed");
  }

  plan.urls.forEach((url, index) => {
    const words = url.map((segment) => segment.text);
    const draw = plan.made[index];

    states.add(expected[index] ? "admitted" : "refused");

    if (plan.claims.filter((claim) => groupOwns([claim], words)).length > 1) {
      states.add("two claims admit one URL");
    }

    if (url.some((segment) => segment.matrix > 0) && expected[index]) {
      states.add("admitted with matrix params");
    }

    if ("free" in draw) {
      return;
    }

    const claim = plan.claims.length === 0 ? [] : plan.claims[draw.from.claim % plan.claims.length];
    const hasStatic = claim.some((token) => token !== ":" && token !== "**");

    if (draw.from.tweak === "longer" && !claim.includes("**") && !expected[index]) {
      states.add("one word past a claim");
    }

    if (
      draw.from.tweak === "shorter" &&
      claim.length > 0 &&
      !claim.includes("**") &&
      !expected[index]
    ) {
      states.add("one word short of a claim");
    }

    if (draw.from.tweak === "other case" && hasStatic && !expected[index]) {
      states.add("static word in another case");
    }

    if (
      draw.from.tweak === "other form" &&
      claim.some((token) => token.normalize("NFD") !== token.normalize("NFC")) &&
      !expected[index]
    ) {
      states.add("static word in another Unicode form");
    }

    if (claim.at(-1) === "**" && expected[index]) {
      states.add(words.length === claim.length - 1 ? "rest takes no word" : "rest takes words");
    }

    if (
      claim.includes(":") &&
      expected[index] &&
      words.some(
        (word, position) =>
          claim[position] === ":" && (word === "" || word === "**" || word.startsWith(":")),
      )
    ) {
      states.add("param takes an unusual word");
    }
  });

  return [...states];
}

const segment = (text: string) => ({ text, matrix: 0 });
const fromClaim = (
  claim: number,
  tweak: (typeof tweaks)[number],
  fill: string[] = [],
): UrlDraw => ({
  from: { claim, fill, tweak },
});

oracleProperty({
  id: "pathless group ownership guard",
  law: {
    statement:
      "For every list of valid sibling pathless group claims and remaining decoded segments, the ownership guard admits the candidate exactly when a whole claim describes that sequence: a static word equals the decoded text exactly, ':' takes one segment, a final '**' takes zero or more; matrix values do not participate, an empty list owns nothing, one empty claim owns only the empty sequence, and later changes to the caller's arrays change nothing.",
    authority:
      'SPEC §8 "Matching" (sibling pathless groups: claims fit "static text exactly and decoded, one segment per param, zero or more for a catchall\'s rest"), §11 (claims as literal arrays with ":" and a final "**"); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule B of the native records design.',
    limits:
      "Which claims a group gets is the generator's; the adapters after the guard are the matching-guard oracle's. Claims have at most three words before an optional '**', URLs at most six segments, from a fixed vocabulary covering case, Unicode form, decoded slash, literal escapes, empty, ':' and '**' texts.",
  },
  owns: ["_generated/src/owned.ts#owned"],
  resolve,
  histories: {
    arbitrary: historyDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "no claims",
      "an empty claim",
      "caller arrays changed",
      "admitted",
      "refused",
      "two claims admit one URL",
      "admitted with matrix params",
      "one word past a claim",
      "one word short of a claim",
      "static word in another case",
      "static word in another Unicode form",
      "rest takes no word",
      "rest takes words",
      "param takes an unusual word",
    ],
    constructed: [
      {
        name: "no claims own nothing, the empty URL included",
        enters: ["no claims", "refused"],
        build: (h: History): History => ({
          ...h,
          claims: [],
          urls: [{ free: [] }, { free: [{ text: "home", matrix: 0 }] }, ...h.urls.slice(0, 4)],
        }),
      },
      {
        name: "one empty claim owns the empty URL only",
        enters: ["an empty claim", "admitted", "refused"],
        build: (h: History): History => ({
          ...h,
          claims: [{ words: [], rest: false }],
          urls: [{ free: [] }, { free: [{ text: "", matrix: 0 }] }, { free: [segment("home")] }],
        }),
      },
      {
        name: "a word past a claim, and a word short of it",
        enters: ["admitted", "one word past a claim", "one word short of a claim"],
        build: (h: History): History => ({
          ...h,
          claims: [{ words: ["team", ":"], rest: false }],
          urls: [
            fromClaim(0, "exact", ["x"]),
            fromClaim(0, "longer", ["x", "item"]),
            fromClaim(0, "shorter"),
          ],
        }),
      },
      {
        name: "a catchall's rest takes nothing or several words",
        enters: ["rest takes no word", "rest takes words", "two claims admit one URL"],
        build: (h: History): History => ({
          ...h,
          claims: [
            { words: ["docs"], rest: true },
            { words: ["docs", ":"], rest: false },
          ],
          urls: [
            fromClaim(0, "exact"),
            fromClaim(0, "exact", ["item", "雪"]),
            fromClaim(1, "exact", ["item"]),
          ],
        }),
      },
      {
        name: "case and Unicode form of a static word",
        enters: ["static word in another case", "static word in another Unicode form", "refused"],
        build: (h: History): History => ({
          ...h,
          claims: [
            { words: ["home"], rest: false },
            { words: ["ä", ":"], rest: false },
          ],
          urls: [
            fromClaim(0, "other case"),
            fromClaim(1, "other form", ["x"]),
            fromClaim(1, "exact", ["x"]),
          ],
        }),
      },
      {
        name: "matrix params beside admitted segments",
        enters: ["admitted with matrix params"],
        build: (h: History): History => ({
          ...h,
          claims: [{ words: ["team", ":"], rest: true }],
          urls: [fromClaim(0, "matrix", ["x", "item"]), ...h.urls.slice(0, 5)],
        }),
      },
      {
        name: "a param takes the empty, ':' and '**' texts",
        enters: ["param takes an unusual word", "admitted"],
        build: (h: History): History => ({
          ...h,
          claims: [{ words: ["%2F", ":"], rest: false }],
          urls: [
            fromClaim(0, "exact", [""]),
            fromClaim(0, "exact", [":"]),
            fromClaim(0, "exact", ["**"]),
          ],
        }),
      },
      ...edits
        .filter((edit) => edit !== "none")
        .map((edit) => ({
          name: `the caller's arrays ${editedAs[edit]} after owned returns`,
          enters: ["caller arrays changed", "admitted", "refused"],
          build: (h: History): History => ({
            ...h,
            edit,
            claims: [
              { words: ["team", ":"], rest: false },
              { words: ["%2F"], rest: false },
            ],
            urls: [
              fromClaim(0, "exact", ["x"]),
              fromClaim(1, "exact"),
              { free: [] },
              { free: [segment("**")] },
              fromClaim(0, "longer", ["x", "item"]),
            ],
          }),
        })),
    ],
  },
  model,
  reached,
  driver: judged(drive),
  check: (_plan, trace: ReadonlyArray<Observation>, expected) =>
    differs(
      "completed",
      law,
      at(trace, "completed"),
      true,
      "production threw while the record was built or read",
    ) ??
    differs("results", law, at(trace, "results"), expected.results) ??
    pass,
  calibrations: [
    {
      name: "a claim admits a URL one word longer",
      law,
      history: { constructed: "a word past a claim, and a word short of it" },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === "results" ? { ...o, value: [true, true, false] } : o)),
    },
    {
      name: "matrix params refuse a segment",
      law,
      history: { constructed: "matrix params beside admitted segments" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "results") {
            return o;
          }

          return { ...o, value: (o.value as boolean[]).map((v, i) => (i === 0 ? false : v)) };
        }),
    },
    {
      name: "a truthy non-boolean result",
      law,
      history: { constructed: "one empty claim owns the empty URL only" },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== "results") {
            return o;
          }

          return { ...o, value: (o.value as unknown[]).map((v) => (v === true ? 1 : v)) };
        }),
    },
  ],
});
