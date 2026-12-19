/**
 * This oracle owns what Angular reads back from the URL `createUrl(target, values)` builds: the
 * URL is root-relative, names one URL on the app's origin from any page, keeps a named-outlet
 * branch at its anchor's level, and Angular's `UrlSerializer` and the router's readers read it as
 * the params, search and fragment it was given. It owns `_core/src/url.ts#createUrl`; the
 * grammar, plan and driver are in `create-url-oracle.ts`.
 *
 * ```ts
 * createUrl(product, { params: { productId: 42 }, fragment: "summary" }) // → "/products/42#summary", read back as 42 and "summary"
 * createUrl(docs, { params: { rest: ["a/b", "c@d é"] } }) // → "/docs/a%2Fb/c%40d%20%C3%A9", read back as ["a/b", "c@d é"]
 * createUrl(item, { params: { sku: 7 } }) // → "/items/sku%2F7", read back as 7 when sku's codec writes "sku/7"
 * ```
 *
 * The law. Read back: for every chain of static, `$param` and terminal `$rest[]` segments, in the
 * primary outlet or a named-outlet branch, every values record its codecs accept, and each kind
 * of target, the URL starts with exactly one `/`
 * and names one URL on the app's origin, a named-outlet branch sits at its anchor's level with
 * no other branch, and Angular's `UrlSerializer` and the router's readers read it as the same
 * params, search and fragment, `-0` as `0` and an omitted, `undefined` or `[]` key as absent, its
 * fallback or `[]` (JSDoc, README "Search params"). Where the primary destination declares a
 * search record or a fragment, an own `undefined` for it reads as one left out: a conditional
 * `{ fragment: show ? "top" : undefined }` writes no `#` (decision by Theophilos Matzavinos,
 * 2026-12-16).
 *
 * How the oracle knows: the model predicts from the plan alone, with the documented codec texts,
 * the decoded segments and query pairs Angular's parser yields, and the values the router's
 * readers return. The values go in as plain records or as records with no prototype, both own
 * records, with a declared search record and fragment given, left out or an own `undefined`.
 * Constructed histories add the application codec at each position, reserved text, every target
 * and outlet placement, and an own undefined search record and fragment. One values record
 * offers defaults on a direct read of missing options. Only the URL is judged, never the reads.
 *
 * Limits: the exact text, which `create-url-spelling` judges. Codec aliases `createUrl` never
 * writes (`numberParam` reading `0x32`), the codecs' own promise. Search keys `""` and
 * `__proto__`, which no declaration accepts (`search-keys.oracle.test.ts`), and keys with a lone
 * surrogate. This oracle leaves locale tables to `localeUrls` and retained keys to `withSearch`.
 */
import fc from "fast-check";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import {
  applicationHistory,
  applicationTexts,
  appOrigin,
  at,
  byKey,
  chainSearch,
  driver,
  givenSlots,
  historyFields,
  m,
  plainDecl,
  type Plan,
  presentTexts,
  type Read,
  resolve,
  searchEntry,
  segmentTexts,
  slotsDraw,
  type Value,
  withSlots,
} from "./create-url-oracle.js";

/** What a codec parses its own text back to: the value, with `-0` as `0` (numberParam's JSDoc). */
function readValue(value: Value): Value {
  return value === 0 ? 0 : value;
}

function expectedRead(plan: Plan): Read {
  const { parent, child, values } = plan;
  const parentTexts = parent ? segmentTexts(parent, values.params) : [];
  const childTexts = segmentTexts(child, values.params);
  const given = values.search ?? {};
  const search: [string, Value | Value[]][] = [];

  for (const entry of chainSearch(plan)) {
    const value = Object.hasOwn(given, entry.key) ? given[entry.key] : undefined;

    if (entry.wrap === "array") {
      // "[] and undefined leave the key out, so an empty list and a missing key share one URL."
      search.push([entry.key, ((value as Value[] | undefined) ?? []).map(readValue)]);
    } else if (value !== undefined) {
      search.push([entry.key, readValue(value as Value)]);
    } else if (entry.wrap === "fallback") {
      // "The fallback is returned as is."
      search.push([entry.key, entry.fallback]);
    }
  }

  return {
    primary: child.outlet ? parentTexts : [...parentTexts, ...childTexts],
    outlet: child.outlet ? childTexts : null,
    // SPEC §5: a named-outlet destination's URL has its branch "with no other branch".
    outlets: child.outlet ? [child.outlet] : [],
    query: byKey(presentTexts(plan)),
    fragment: (values.fragment as string | undefined) ?? null,
    params: byKey(
      Object.entries(values.params ?? {}).map(([k, v]): [string, Value | Value[]] => [
        k,
        Array.isArray(v) ? v.map(readValue) : readValue(v),
      ]),
    ),
    search: byKey(search),
  };
}

function reachedStates(plan: Plan): string[] {
  const states: string[] = [];
  const chain = [...(plan.parent?.segments ?? []), ...plan.child.segments];
  const params = plan.values.params ?? {};
  const allValues = [
    ...Object.values(params).flat(),
    ...Object.values(plan.values.search ?? {}).flat(),
  ];

  if (chain.some((s) => s.kind === "catchall" && (params[s.name] as Value[]).length >= 2)) {
    states.push("catchall");
  }

  if (plan.child.outlet) {
    states.push("named outlet");
  }

  if (plan.child.outlet && (plan.parent?.segments.length ?? 0) === 0) {
    states.push("root outlet");
  }

  if (plan.target === "route") {
    states.push("route target");
  }

  if (plan.target === "copy" && plan.parent) {
    states.push("route copy target");
  }

  if (chain.length === 0) {
    states.push("empty path");
  }

  const given = plan.values.search ?? {};
  const search = chainSearch(plan);

  if (
    search.some(
      (e) => e.wrap === "array" && ((given[e.key] as Value[] | undefined)?.length ?? 0) >= 2,
    )
  ) {
    states.push("array key");
  }

  if (search.some((e) => e.wrap === "fallback" && given[e.key] === undefined)) {
    states.push("fallback read");
  }

  if ((plan.parent?.search ?? []).some((e) => given[e.key] !== undefined)) {
    states.push("inherited search");
  }

  if (allValues.some((v) => typeof v === "string" && /[/?#&=+%()]/.test(v))) {
    states.push("reserved text");
  }

  if (allValues.some((v) => Object.is(v, -0))) {
    states.push("negative zero");
  }

  if (
    Object.values(given)
      .flat()
      .some((v) => v === "")
  ) {
    states.push("empty search text");
  }

  const names = plan.child.segments.flatMap((s) => (s.kind === "scalar" ? [s.name] : []));

  if (new Set(names).size < names.length) {
    states.push("repeated param");
  }

  // An application codec's text isn't String(value), so only its own parse reads the value back.
  if (applicationTexts(plan).some(({ path, written }) => path && written)) {
    states.push("application text in the path");
  }

  if (applicationTexts(plan).some(({ path, written }) => !path && written)) {
    states.push("application text in the query");
  }

  const passed = plan.passed?.value;

  if (passed !== undefined && Object.getPrototypeOf(passed) === null) {
    states.push("prototype-free records");
  }

  if (
    passed &&
    typeof passed === "object" &&
    !("search" in passed) &&
    !("fragment" in passed) &&
    Reflect.get(passed, "search") !== undefined &&
    Reflect.get(passed, "fragment") !== undefined
  ) {
    states.push("omitted options with readable defaults");
  }

  for (const option of ["search", "fragment"] as const) {
    if (Object.hasOwn(plan.values, option) && plan.values[option] === undefined) {
      states.push(`own undefined ${option}`);
    }
  }

  return states;
}

// The values go in as plain records or with no prototype; both are own records (SPEC §5). A
// declared search record or fragment may be left out or passed as an own undefined.
const readBackDraw = fc.record({
  ...historyFields,
  records: fc.constantFrom("plain", "prototype-free", "defaults"),
  slots: slotsDraw,
});

type ReadBackHistory = typeof readBackDraw extends fc.Arbitrary<infer H> ? H : never;

/** A record with the same own entries and no prototype. */
function withoutPrototype(record: object): object {
  return Object.assign(Object.create(null) as object, record);
}

/** Readable defaults don't add entries to the options record. */
function resolveReadBack(history: ReadBackHistory): Plan {
  const source = resolve(history);
  const plan = withSlots(source, history.slots);

  if (history.records === "defaults") {
    const value = new Proxy(plan.values, {
      get(record, key, receiver): unknown {
        if ((key === "search" || key === "fragment") && !Reflect.has(record, key)) {
          return source.values[key];
        }

        return Reflect.get(record, key, receiver);
      },
    });

    return { ...plan, passed: { value } };
  }

  if (history.records === "plain") {
    return plan;
  }

  const records: Record<string, unknown> = { ...plan.values };

  for (const key of ["params", "search"]) {
    const record = records[key];

    if (record !== undefined) {
      records[key] = withoutPrototype(record as object);
    }
  }

  return { ...plan, passed: { value: withoutPrototype(records) } };
}

const readBackStates = [
  "catchall",
  "named outlet",
  "empty path",
  "array key",
  "fallback read",
  "inherited search",
  "reserved text",
  "negative zero",
  "repeated param",
  "root outlet",
  "route target",
  "route copy target",
  "empty search text",
  "application text in the path",
  "application text in the query",
  "prototype-free records",
  "own undefined search",
  "own undefined fragment",
  "omitted options with readable defaults",
] as const;

const readBackConstructed = [
  {
    name: "prototype-free records with application codecs",
    enters: [
      "prototype-free records",
      "application text in the path",
      "application text in the query",
    ],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      ...applicationHistory(h),
      records: "prototype-free",
      slots: givenSlots,
    }),
  },
  {
    name: "application codecs in every position",
    enters: [
      "application text in the path",
      "application text in the query",
      "catchall",
      "array key",
    ],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      ...applicationHistory(h),
      slots: givenSlots,
    }),
  },
  {
    name: "a catchall of two elements",
    enters: ["catchall"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      outlet: false,
      child: {
        ...h.child,
        catchall: true,
        catchallCodec: { kind: "string", members: ["m"] },
        catchallValues: [m("a/b"), m("c")],
      },
    }),
  },
  {
    name: "a named-outlet branch below an anchor",
    enters: ["named outlet"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      outlet: true,
      parent: { ...plainDecl, segments: [{ kind: "static", text: "prod", name: 0 }] },
    }),
  },
  {
    name: "a named-outlet branch at the root",
    enters: ["named outlet", "root outlet"],
    build: (h: ReadBackHistory): ReadBackHistory => ({ ...h, outlet: true, parent: null }),
  },
  {
    name: "a route declared with the same facts",
    enters: ["route target"],
    build: (h: ReadBackHistory): ReadBackHistory => ({ ...h, target: "route" }),
  },
  {
    name: "a route copy below its parent's copy",
    enters: ["route copy target"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      target: "copy",
      parent: h.parent ?? plainDecl,
    }),
  },
  {
    // "Present empty strings produce key=, including an empty-string array element" (SPEC §5 "Serialization").
    name: "an empty search text",
    enters: ["empty search text"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      slots: givenSlots,
      outlet: false,
      parent: null,
      child: {
        ...h.child,
        search: [
          searchEntry("q", "plain", "present", [m("")]),
          searchEntry("tag", "array", "present", [m(""), m("x")]),
        ],
      },
    }),
  },
  {
    name: "the empty path",
    enters: ["empty path"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      outlet: false,
      parent: null,
      child: { ...h.child, segments: [], catchall: false },
    }),
  },
  {
    name: "an array key with two values",
    enters: ["array key"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      slots: givenSlots,
      outlet: false,
      parent: null,
      child: { ...h.child, search: [searchEntry("tag", "array", "present", [m("y"), m("x")])] },
    }),
  },
  {
    name: "an omitted key with a fallback",
    enters: ["fallback read"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      outlet: false,
      parent: null,
      child: { ...h.child, search: [searchEntry("page", "fallback", "omitted", [])] },
    }),
  },
  {
    name: "a value for a key the parent owns",
    enters: ["inherited search"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      slots: givenSlots,
      outlet: false,
      parent: { ...plainDecl, search: [searchEntry("b", "plain", "present", [m("1")])] },
    }),
  },
  {
    name: "the caller omitted both options despite readable defaults",
    enters: ["omitted options with readable defaults"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      records: "defaults",
      slots: { search: "omitted", fragment: "omitted" },
      outlet: false,
      child: {
        ...h.child,
        search: [searchEntry("q", "plain", "present", [m("x")])],
        fragments: ["f"],
        fragment: 0,
      },
    }),
  },
  {
    // An own undefined is no value where the destination declares the option (SPEC §5): a
    // declared fragment, and a search record whose keys hold values and an inherited fallback.
    name: "an own undefined search record and fragment",
    enters: ["own undefined search", "own undefined fragment", "fallback read"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      slots: { search: "undefined", fragment: "undefined" },
      outlet: false,
      parent: { ...plainDecl, search: [searchEntry("page", "fallback", "present", [m("3")])] },
      child: {
        ...h.child,
        search: [searchEntry("q", "plain", "present", [m("x")])],
        fragments: ["f"],
        fragment: 0,
      },
    }),
  },
  {
    name: "a param holding every reserved character",
    enters: ["reserved text"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "string", members: ["m"] }, value: m("(/?#&=%+") },
          h.child.params[1],
          h.child.params[2],
        ],
      },
    }),
  },
  {
    name: "a number param of -0",
    enters: ["negative zero"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      child: {
        ...h.child,
        segments: [{ kind: "scalar", name: 0, text: "" }],
        params: [
          { codec: { kind: "number", members: ["m"] }, value: m("", -0) },
          h.child.params[1],
          h.child.params[2],
        ],
      },
    }),
  },
  {
    name: "one param in two positions",
    enters: ["repeated param"],
    build: (h: ReadBackHistory): ReadBackHistory => ({
      ...h,
      child: {
        ...h.child,
        segments: [
          { kind: "scalar", name: 0, text: "" },
          { kind: "static", name: 0, text: "cmp" },
          { kind: "scalar", name: 0, text: "" },
        ],
      },
    }),
  },
];

oracleProperty({
  id: "createUrl read back",
  law: {
    statement:
      "For every chain of static, $param and terminal $rest[] segments, primary or in a named-outlet branch, every values record its codecs accept, with a search record and fragment the primary destination declares given, left out or passed as an own undefined, and its destination, a route with the same facts or the destination's route copy, createUrl's URL is root-relative, so it starts with exactly one / and names one URL on the app's origin from any of its pages, a named-outlet branch sits at its anchor's level with no other branch, and Angular's UrlSerializer and the router's readers read it as the same params, search and fragment: -0 reads as 0, an omitted, undefined or [] key reads as absent, its fallback or [], and an own undefined search record or fragment reads as one left out.",
    authority:
      'createUrl JSDoc (_core/src/url.ts): "@returns A root-relative URL string", "A route copy and its destination create the same URL", component-encoded values, a dynamic slash becomes %2F, omitted and undefined values left out, one pair per arrayParam element; numberParam JSDoc (-0 becomes "0"); README "Search params"; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: an explicitly undefined search object or fragment counts as omitted where the destination declares that slot.',
    limits:
      'Not the exact text, which the raw spelling law judges; not codec aliases createUrl never writes; not search keys "" and "__proto__", which no declaration accepts, or keys with a lone surrogate; not withSearch\'s retained keys.',
  },
  owns: ["_core/src/url.ts#createUrl"],
  histories: {
    arbitrary: readBackDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [...readBackStates],
    constructed: readBackConstructed,
  },
  resolve: resolveReadBack,
  model: (plan) => ({
    // SPEC §5: a named-outlet destination's URL is one branch, "with no other branch".
    origin: {
      origin: appOrigin,
      pageIndependent: true,
      pathAbsolute: true,
      outletGroups: plan.child.outlet ? 1 : 0,
      outletSeparators: 0,
    },
    read: expectedRead(plan),
  }),
  reached: (plan) => reachedStates(plan),
  driver,
  check: (_plan, trace, expected) => {
    const created = at(trace, "createUrl") as { url?: string; error?: string } | undefined;

    if (!created || created.url === undefined) {
      return violation(
        "createUrl",
        `createUrl did not return a URL: ${JSON.stringify(at(trace, "declare") ?? created)}`,
        "read back",
      );
    }

    return (
      differs(
        "origin",
        "read back",
        at(trace, "origin"),
        expected.origin,
        `${created.url} isn't root-relative`,
      ) ??
      differs(
        "read",
        "read back",
        at(trace, "read"),
        expected.read,
        `${created.url} reads back differently`,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "an own undefined fragment written as a declared name",
      law: "read back",
      history: { constructed: "an own undefined search record and fragment" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "read" ? { ...o, value: { ...(o.value as Read), fragment: "f" } } : o,
        ),
    },
    {
      name: "a param read back as different text",
      law: "read back",
      history: { constructed: "a param holding every reserved character" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "read"
            ? {
                ...o,
                value: {
                  ...(o.value as Read),
                  primary: (o.value as Read).primary.map((t) => t.replaceAll("/", "%2F")),
                },
              }
            : o,
        ),
    },
    {
      name: "a network-path URL on the app's own host",
      law: "read back",
      history: { constructed: "the empty path" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "origin"
            ? { ...o, value: { ...(o.value as object), pathAbsolute: false } }
            : o,
        ),
    },
    {
      name: "a root outlet URL that leaves the origin",
      law: "read back",
      history: { constructed: "a named-outlet branch at the root" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "origin"
            ? {
                ...o,
                value: { ...(o.value as object), origin: "https://detail" },
              }
            : o,
        ),
    },
  ],
});
