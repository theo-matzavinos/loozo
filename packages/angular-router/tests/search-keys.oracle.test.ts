/**
 * This oracle owns the declaration's promise that a search key it accepts is one Angular reads
 * back: `defineRoute` and `defineDestination` accept a set of search keys exactly when Angular's
 * URL parser keeps each, return each key's values under it, and reject the rest as they reject a
 * path name, naming the key. It owns `_core/src/route.ts#checkSearchKey`, and
 * `_core/src/url.ts#createUrl` for the URL it reads.
 *
 * ```ts
 * defineRoute("s", { search: { q: stringParam, tag: arrayParam(stringParam) } }) // createUrl → "/s?q=v&tag=a&tag=a", read back as q: ["v"], tag: ["a", "a"]
 * defineRoute("s", { search: { toString: stringParam, ["k".repeat(1024)]: stringParam } }) // → accepted, ordinary keys
 * defineRoute("s", { search: { [""]: stringParam } }) // → TypeError naming "", as for a path name
 * defineRoute("s", { search: { ["__proto__"]: stringParam } }) // → TypeError naming __proto__
 * defineRoute("s", { search: { ["\u0800".repeat(683)]: stringParam } }) // → accepted: 2,049 UTF-8 bytes read back
 * ```
 *
 * Angular's query parser keeps its pairs on a plain object, so a key it can't hold as an own
 * property is gone after parsing although `createUrl` wrote it: `?=v` and `?__proto__=v` both
 * parse to `{}`. Every other key, `constructor`, `toString` and a key of a thousand characters
 * included, is an ordinary own key, and a declaration that refused one would lose a URL that
 * reads back.
 *
 * The law. Declarable search keys: for every set of distinct well-formed strings, a
 * declaration, by `defineRoute` or `defineDestination`, accepts them as search keys exactly when
 * Angular's parser can read each back, so a set holding `""` or `__proto__` throws a TypeError at
 * declaration that identifies that key and not the other (decision by Theophilos Matzavinos, 2026-12-07; SPEC §2 "Route
 * declarations"; naming it, decision by Theophilos Matzavinos, 2026-12-16), and each accepted
 * key's present values come back under it, in order and repeats kept, while a key left out or
 * given `[]` is absent.
 *
 * How the oracle knows: the model predicts from the keys and values alone. The driver declares a
 * route or a destination with those keys, plain or `arrayParam`, calls `createUrl` with some of
 * them, and parses the URL with Angular 22.3's `DefaultUrlSerializer`, the serializer
 * `Router.parseUrl` uses. The grammar draws keys from strings of up to 32 well-formed code points,
 * the two Angular drops, every name `Object.prototype` holds, `__PROTO__`, `__ｐｒｏｔｏ__`, `__proto__` padded or combined with short strings, digits and punctuation, or inside a longer key at the start, middle or end, `a=b`, `+`, and keys of 33 to
 * 1,024 characters over one-, two-, three- and four-byte characters and the query's delimiters;
 * values are up to 3 strings of up to 6 code points; up to twelve keys per declaration, at most
 * one rejected. Constructed histories add keys of 682 and 683 three-byte characters, either side
 * of 2,048 UTF-8 bytes, and one of 1,024. The check identifies the rejected key in the message:
 * `""` quoted, said as the empty string, key or name, or as a key or name that is empty or can't be empty;
 * `__proto__` quoted or as a bare word. A message that lists both rejected keys identifies
 * neither. Advice to choose a non-empty key or a constraint on its replacement doesn't name
 * the offending key. The wording around it is free.
 *
 * Limits: keys with a lone surrogate, which `createUrl` can't encode. Which key a declaration with
 * two rejected keys names. The rest of the message, which SPEC "Stability" calls illustrative.
 */
import "@angular/compiler";
import { DefaultUrlSerializer } from "@angular/router";
import { differs, oracleProperty, pass, violation, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  arrayParam,
  createUrl,
  defineDestination,
  defineRoute,
  stringParam,
} from "../_core/src/index.js";

const serializer = new DefaultUrlSerializer();
const errorClasses = [TypeError, RangeError, Error];

/**
 * `Error.isError` (ES2026) reads the internal error slot, so neither a renamed object nor one
 * with a borrowed `Error` prototype passes. The ES2024 lib this package compiles with doesn't
 * declare it yet.
 */
const isError = (Error as unknown as { isError(this: void, value: unknown): value is Error })
  .isError;

function at(trace: ReadonlyArray<Observation>, checkpoint: string): unknown {
  return trace.find((o) => o.checkpoint === checkpoint)?.value;
}

function byKey<T>(entries: [string, T][]): [string, T][] {
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// Names every plain object inherits: a parser that kept its pairs on one, or a check that read a
// key through `in`, would see these before any pair is written.
const prototypeNames = [
  "constructor",
  "__defineGetter__",
  "__defineSetter__",
  "hasOwnProperty",
  "__lookupGetter__",
  "__lookupSetter__",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toString",
  "valueOf",
  "toLocaleString",
] as const;
const unreadable = new Set(["", "__proto__"]);

const keyDraw = fc.oneof(
  fc.constantFrom(
    "",
    "__proto__",
    ...prototypeNames,
    "a=b",
    "+",
    "__PROTO__",
    "a__proto__b",
    "__proto__x",
    "x__proto__",
    "__proto__-",
    "0__proto__",
    "__ｐｒｏｔｏ__",
    "prototype",
    ...["constructor", "item", "__proto__"].flatMap((name) => [
      name + ".prototype",
      name + "[prototype]",
      "\ufeff" + name,
    ]),
  ),
  fc.constantFrom(
    ...["", " ", "\t", "\ufeff", "id", "."].flatMap((before) =>
      ["", " ", "\t", "[id]", ".id", "-"].map((after) => [before, "__proto__", after].join("")),
    ),
  ),
  fc.string({ unit: "binary", maxLength: 32 }),
  // Long keys, past any length a store or a header might cap.
  fc.string({
    unit: fc.constantFrom("k", "é", "\u0800", "😀", "%", "&", "=", " "),
    minLength: 33,
    maxLength: 1024,
  }),
);
const entryDraw = fc.record({
  key: keyDraw,
  array: fc.boolean(),
  present: fc.boolean(),
  values: fc.array(fc.string({ unit: "binary", maxLength: 6 }), { maxLength: 3 }),
});
const keysDraw = fc.record({
  entries: fc.array(entryDraw, { minLength: 1, maxLength: 12 }),
  // Both declaration entry points check search keys.
  declaration: fc.constantFrom("route", "destination"),
});
type KeysHistory = typeof keysDraw extends fc.Arbitrary<infer H> ? H : never;
type Entry = KeysHistory["entries"][number];

/** A declared key and the value createUrl gets for it, if any: an array key's list, or one text. */
interface KeyPlan {
  readonly key: string;
  readonly array: boolean;
  readonly value: string | string[] | undefined;
}
interface KeysPlan {
  readonly keys: readonly KeyPlan[];
  readonly declaration: "route" | "destination";
}

// Legality: keys are distinct, and at most one is rejected, so the error has one key to name.
function resolve(history: KeysHistory): KeysPlan {
  const taken = new Set<string>();
  const keys: KeyPlan[] = [];
  let rejected = false;

  for (const entry of history.entries) {
    let key = entry.key;

    if (unreadable.has(key) && rejected) {
      key = `k${key}`;
    }

    while (taken.has(key)) {
      key = `${key}~`;
    }

    taken.add(key);
    rejected ||= unreadable.has(key);
    keys.push({ key, array: entry.array, value: valueOf(entry) });
  }

  return { keys, declaration: history.declaration as KeysPlan["declaration"] };
}

function valueOf(entry: Entry): string | string[] | undefined {
  if (!entry.present) {
    return undefined;
  }

  if (entry.array) {
    return [...entry.values];
  }

  return entry.values[0] ?? "";
}

type Expected =
  | { readonly declare: { readonly error: "TypeError"; readonly key: string } }
  | { readonly read: [string, string[]][] };

function model(plan: KeysPlan): Expected {
  const rejected = plan.keys.find((k) => unreadable.has(k.key));

  if (rejected) {
    return { declare: { error: "TypeError", key: rejected.key } };
  }

  const read: [string, string[]][] = [];

  for (const { key, value } of plan.keys) {
    // "[] writes nothing, so an empty list and a missing key are the same URL" (README).
    const values = value === undefined ? [] : Array.isArray(value) ? value : [value];

    if (values.length > 0) {
      read.push([key, values]);
    }
  }

  return { read: byKey(read) };
}

/** Whether the message names a rejected key: quoted, or the way only that key can be said. */
function names(message: string, key: string): boolean {
  const quoted = [JSON.stringify(key), `'${key}'`, `\`${key}\``, `“${key}”`].some((form) =>
    message.includes(form),
  );

  const saidEmpty =
    /(?<!\bnon[- ])\bempty (?:search )?(?:string|keys?|names?)\b/i.test(message) ||
    /(?<!\b(?:replacement|new|different) (?:search )?)\b(?:key|name)s? (?:(?:can't|cannot|can not|must not|mustn't|may not) be|is|are) empty\b/i.test(
      message,
    );

  return key === ""
    ? quoted || saidEmpty
    : quoted || /(?:^|[^\w$])__proto__(?:[^\w$]|$)/.test(message);
}

/** Whether the message identifies `key`: it names that rejected key and not the other one. */
function identifies(message: string, key: string): boolean {
  return names(message, key) && !names(message, key === "" ? "__proto__" : "");
}

function reachedStates(plan: KeysPlan): string[] {
  const states: string[] = [];
  const keys = plan.keys.map((k) => k.key);
  const accepted = plan.keys.filter((k) => !unreadable.has(k.key));

  if (keys.includes("")) {
    states.push("empty key");
  }

  if (keys.includes("__proto__")) {
    states.push("__proto__ key");
  }

  if (keys.some((key) => !unreadable.has(key))) {
    states.push("ordinary key");
  }

  if (plan.declaration === "destination") {
    states.push("destination");
  }

  if (keys.some((key) => key.length > 32)) {
    states.push("long key");
  }

  // A key a byte cap would refuse though its code units fit: 683 three-byte characters.
  if (accepted.some((k) => new TextEncoder().encode(k.key).length > 2048)) {
    states.push("key over 2,048 UTF-8 bytes");
  }

  if (keys.some((key) => (prototypeNames as readonly string[]).includes(key))) {
    states.push("inherited name");
  }

  if (accepted.length >= 2 && !keys.some((key) => unreadable.has(key))) {
    states.push("several keys");
  }

  const isRepeated = (value: KeyPlan["value"]): boolean =>
    Array.isArray(value) && new Set(value).size < value.length;

  if (accepted.some((k) => isRepeated(k.value))) {
    states.push("repeated value");
  }

  const isAbsent = (value: KeyPlan["value"]): boolean =>
    value === undefined || (Array.isArray(value) && value.length === 0);

  if (accepted.some((k) => isAbsent(k.value))) {
    states.push("absent key");
  }

  return states;
}

const present = (key: string, values: string[], array = false): Entry => ({
  key,
  array,
  present: true,
  values,
});

oracleProperty({
  id: "declarable search keys read back",
  law: {
    statement:
      'For every set of distinct well-formed strings, a declaration accepts them as search keys exactly when Angular\'s URL parser can read each back: a set holding "" or "__proto__" throws a TypeError at declaration that identifies that key and not the other, as for a path name; otherwise each key\'s present values come back under it, in order with repeats kept, and a key left out or given [] is absent.',
    authority:
      'Decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-07: a search key Angular\'s parser drops, "" or "__proto__", is rejected at declaration like a path name (_core/src/path.ts); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-16: the error identifies the rejected key. SPEC §2 "Route declarations"; README "Codecs" (array keys).',
    limits:
      "Keys with a lone surrogate, which createUrl can't encode, aren't drawn; one rejected key per declaration, so which of two the error names is open; the message's other words, which SPEC \"Stability\" calls illustrative, aren't judged. The key is identified as \"\" quoted, as the empty string, key or name, or as a key or name that is empty or can't be empty. A rule for a new or replacement key is advice. The name __proto__ can be quoted or a bare word; a new way to say either may need the check's phrases updated.",
  },
  owns: ["_core/src/url.ts#createUrl", "_core/src/route.ts#checkSearchKey"],
  histories: {
    arbitrary: keysDraw,
    runs: 100,
    fixedSeeds: [1],
    states: [
      "empty key",
      "__proto__ key",
      "ordinary key",
      "destination",
      "long key",
      "key over 2,048 UTF-8 bytes",
      "inherited name",
      "several keys",
      "repeated value",
      "absent key",
    ],
    constructed: [
      {
        name: "literal prototype and decorated keys are readable",
        enters: ["ordinary key", "several keys"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [
            "prototype",
            " __proto__ ",
            "__proto__[id]",
            "__proto__.id",
            "a\u0000b",
            "\t__proto__\t",
            "constructor.prototype",
            "constructor[prototype]",
            "\ufeffitem",
          ].map((key) => present(key, ["1"])),
        }),
      },
      {
        name: "the empty key",
        enters: ["empty key"],
        build: (h: KeysHistory): KeysHistory => ({ ...h, entries: [{ ...h.entries[0], key: "" }] }),
      },
      {
        name: "the __proto__ key",
        enters: ["__proto__ key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [{ ...h.entries[0], key: "__proto__" }],
        }),
      },
      {
        name: "an ordinary key",
        enters: ["ordinary key", "inherited name"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("constructor", ["v"])],
        }),
      },
      {
        name: "the __proto__ key on a destination beside an accepted one",
        enters: ["__proto__ key", "destination", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("q", ["v"]), { ...h.entries[0], key: "__proto__" }],
          declaration: "destination",
        }),
      },
      {
        name: "every name Object.prototype holds",
        enters: ["inherited name", "several keys", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: prototypeNames.map((name) => present(name, [name.slice(0, 6)])),
        }),
      },
      {
        name: "a key of 33 characters",
        enters: ["long key", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("k".repeat(33), ["v"])],
        }),
      },
      {
        name: "a key of 1,024 code units on a destination",
        enters: ["long key", "destination", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("k😀é %&=".repeat(128).slice(0, 1024), ["v"])],
          declaration: "destination",
        }),
      },
      {
        name: "keys of 682 and 683 three-byte characters",
        enters: ["long key", "key over 2,048 UTF-8 bytes", "several keys", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("\u0800".repeat(682), ["v"]), present("\u0800".repeat(683), ["w"])],
        }),
      },
      {
        name: "a key of 1,024 three-byte characters on a destination",
        enters: ["long key", "key over 2,048 UTF-8 bytes", "destination", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [present("\u0800".repeat(1024), ["v"])],
          declaration: "destination",
        }),
      },
      {
        name: "several keys, one repeated and one absent",
        enters: ["several keys", "repeated value", "absent key", "ordinary key"],
        build: (h: KeysHistory): KeysHistory => ({
          ...h,
          entries: [
            present("tag", ["x", "y", "x"], true),
            { key: "page", array: false, present: false, values: [] },
            present("valueOf", ["2"]),
            present("__PROTO__", ["3"]),
            present("a__proto__b", ["4"]),
            present("__proto__x", ["5"]),
            present("x__proto__", ["6"]),
            present("__proto__-", ["7"]),
            present("0__proto__", ["8"]),
            present("__ｐｒｏｔｏ__", ["9"]),
            present("list", [], true),
          ],
        }),
      },
    ],
  },
  resolve,
  model,
  reached: (plan) => reachedStates(plan),
  driver: (plan, observe) => {
    let route: object;
    const codecs = Object.fromEntries(
      plan.keys.map((k) => [k.key, k.array ? arrayParam(stringParam) : stringParam]),
    );

    try {
      if (plan.declaration === "destination") {
        route = defineDestination("s", { search: codecs } as never, {
          id: "src/routes/s/route.ts",
        });
      } else {
        route = defineRoute("s", { search: codecs } as never);
      }
    } catch (error) {
      observe("declare", {
        error: isError(error)
          ? (errorClasses.find((kind) => kind.prototype === Object.getPrototypeOf(error))?.name ??
            "an Error subclass")
          : typeof error,
        message: isError(error) ? error.message : "",
      });

      return;
    }

    const search = Object.fromEntries(
      plan.keys.filter((k) => k.value !== undefined).map((k) => [k.key, k.value]),
    );

    try {
      const tree = serializer.parse(createUrl(route as never, { search } as never));

      observe(
        "read",
        byKey(
          Object.keys(tree.queryParams).map((key): [string, string[]] => [
            key,
            tree.queryParamMap.getAll(key),
          ]),
        ),
      );
    } catch (error) {
      observe("read", { error: isError(error) ? error.message : typeof error });
    }
  },
  check: (_plan, trace, expected) => {
    const declared = at(trace, "declare") as { error: string; message: string } | undefined;

    if ("declare" in expected) {
      if (!declared) {
        return violation(
          "declare",
          `the declaration accepted ${JSON.stringify(expected.declare.key)}`,
          "declarable search keys",
        );
      }

      const observed = {
        error: declared.error,
        key: identifies(declared.message, expected.declare.key) ? expected.declare.key : null,
      };

      return (
        differs(
          "declare",
          "declarable search keys",
          observed,
          expected.declare,
          declared.message,
        ) ?? pass
      );
    }

    if (declared) {
      return violation(
        "declare",
        `the declaration threw: ${JSON.stringify(declared)}`,
        "declarable search keys",
      );
    }

    return differs("read", "declarable search keys", at(trace, "read"), expected.read) ?? pass;
  },
  calibrations: [
    {
      name: "an ordinary key read back empty",
      law: "declarable search keys",
      history: { constructed: "an ordinary key" },
      corrupt: (trace) => trace.map((o) => (o.checkpoint === "read" ? { ...o, value: [] } : o)),
    },
    {
      name: "a rejection that doesn't name its key",
      law: "declarable search keys",
      history: { constructed: "the __proto__ key on a destination beside an accepted one" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declare"
            ? { ...o, value: { ...(o.value as object), message: "Invalid search key: undefined" } }
            : o,
        ),
    },
    {
      name: "only a rule for a replacement key",
      law: "declarable search keys",
      history: { constructed: "the empty key" },
      corrupt: () => [
        {
          checkpoint: "declare",
          value: { error: "TypeError", message: "A replacement key must not be empty." },
        },
      ],
    },
    {
      name: "both rejected keys listed",
      law: "declarable search keys",
      history: { constructed: "the empty key" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declare"
            ? {
                ...o,
                value: {
                  ...(o.value as object),
                  message: 'Invalid search key: "" and "__proto__" are not allowed',
                },
              }
            : o,
        ),
    },
    {
      name: "the other rejected key named",
      law: "declarable search keys",
      history: { constructed: "the __proto__ key" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "declare"
            ? {
                ...o,
                value: { ...(o.value as object), message: "Invalid search key: the empty string" },
              }
            : o,
        ),
    },
    {
      name: "a three-byte key over 2,048 bytes refused",
      law: "declarable search keys",
      history: { constructed: "keys of 682 and 683 three-byte characters" },
      corrupt: () => [{ checkpoint: "declare", value: { error: "TypeError", message: "" } }],
    },
    {
      name: "a long key refused",
      law: "declarable search keys",
      history: { constructed: "a key of 33 characters" },
      corrupt: () => [{ checkpoint: "declare", value: { error: "TypeError", message: "" } }],
    },
    {
      name: "a repeated value read once",
      law: "declarable search keys",
      history: { constructed: "several keys, one repeated and one absent" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "read"
            ? {
                ...o,
                value: (o.value as [string, string[]][]).map(([key, values]) => [
                  key,
                  [...new Set(values)],
                ]),
              }
            : o,
        ),
    },
  ],
});
