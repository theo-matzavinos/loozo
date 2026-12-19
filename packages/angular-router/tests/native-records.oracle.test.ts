/**
 * This oracle owns what generated code puts on a native Angular route record about its own
 * declaration, and what survives Angular's shallow copies of that record: the record facts
 * (destination and `..` target), the extension stamp, the authored resolver keys, the record's
 * paths, its forwarded native options and its activation slots (guards, resolvers, the private
 * restore entry and the title). It owns `_generated/src/record.ts`, `_generated/src/native-path.ts`,
 * `_generated/src/index.ts#nativeOptions` and the activation part of
 * `_generated/src/callbacks.ts#callbacks`.
 *
 * ```ts
 * const config = { path: nativePath(items), ...record(items, shelf), ...extension(route), ...callbacks(route) };
 * recordFacts({ ...config })          // → { destination: items, up: shelf }, the same frozen object
 * recordFacts(Object.create(config))  // → undefined: an inherited stamp is no stamp
 * config.resolve[angularTitle] = fn;  // Angular 22.3.0 writes into the record's map
 * resolverKeys({ ...config })         // → still exactly the authored keys, the same frozen list
 * effectivePath(items)                // → "shelf/items/:id"
 * ```
 *
 * Why does a handle still read only the authored resolver data after Angular adds its own title
 * entry to the record's resolve map? Because the keys were stamped beside the map when the record
 * was generated, frozen, and nothing reads the map's keys again. Angular has changed how it treats
 * that map between patch releases (22.3.0 writes into it, 22.3.3 builds a temporary one), so a
 * reader that re-reads the map, or a stamp that can be reached through a prototype or changed
 * later, would let Angular's version decide which data a page sees.
 *
 * Three parts decide. The declaration: an independently described chain of destinations (static
 * words, params, a catchall, translated static text), its route copies (plain, made by an
 * extension factory, with a contribution, or a plain copy below an extension copy) and its steps.
 * Generation's choices: the `..` target and whether the record gets an extension stamp. And what
 * happens to the record after it is handed to Angular: object spread (standardization, lazy
 * children), a prototype or lookalike in place of a copy, and entries Angular adds to the map.
 *
 * The law. Native records: for every generated record and its shallow copies, the destination,
 * selected `..` target, declared extension (runtime and contribution chain), authored resolver
 * keys, local and hoisted paths and forwarded native options agree exactly with the declaration
 * and generation's choices, by reference; missing, inherited and lookalike metadata contributes
 * nothing, and entries added to the native resolve map later never become authored keys. Each
 * authored activation callback gets its own adapter, which calls it once with the activation
 * inputs and Angular's arguments and returns its result unchanged; a primary record with
 * remembered search keys also gets one private restore entry, and its resolvers and dynamic title
 * run the restore gate first; a static title is forwarded as authored. (SPEC §8 "Guard
 * adaptation" and "Authored data", §11 "Generated product" and the native record contract; ADR
 * 0001; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A of the
 * native records design and the resolver-name decision.)
 *
 * How the oracle knows: the model computes every expectation from the plan alone, as labels: which
 * destination, target, runtime, chain and contribution a reader must return, which keys a stamp
 * lists, what a path spells and which authored callback each slot reaches. The driver declares
 * real destinations and route copies, builds the record as generated code does, copies it the way
 * Angular does, and reads it back only through the package's readers, recording references as
 * labels. The declaration's own state (`routeMetadata`) names the values the record must carry,
 * such as the stored option values and the contribution chain; the readers under test never
 * supply an expectation.
 *
 * Limits: which `..` target and paths generation chooses for an application, and which records
 * it stamps, are the generation checks'; Angular's own use of the record (matching, resolver
 * scheduling, title projection, how restoring decides) is the application proofs' (lifecycle,
 * navigation, outlets). The restore gate runs without storage, where it must throw before any
 * authored callback, and with a controlled store and router whose gate already decided the
 * navigation (a redirect, or a pass): that premise is the real restore's, which ADR 0001's
 * navigation proof supplies. Key order within a stamp is not judged: stamps are compared as sets.
 * Chains have at most three destinations of two segments, five resolver keys. Assertions that a
 * snapshot belongs to the record (wiring identity) carry no contract and are not judged.
 */
import "@angular/compiler";
import { InjectionToken, Injector, inject, runInInjectionContext } from "@angular/core";
import { RedirectCommand, Router, UrlSegment, UrlTree, convertToParamMap } from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  createRouteFactory,
  defineDestination,
  defineRoute,
  remembered,
  routeMetadata,
  routeOf,
  stringParam,
} from "../_core/src/index.js";
import { callbacks } from "../_generated/src/callbacks.js";
import { nativeOptions } from "../_generated/src/index.js";
import { SEARCH_STORE } from "../_generated/src/search-store.js";
import { effectivePath, nativePath } from "../_generated/src/native-path.js";
import {
  extension,
  record,
  recordExtension,
  recordFacts,
  resolverKeys,
} from "../_generated/src/record.js";
import {
  Labels,
  at,
  errorClass,
  judged,
  restoreAngularDevMode,
  staticWords,
} from "./native-oracle.js";

restoreAngularDevMode();

const law = "native records";

// ---------------------------------------------------------------------------------------------
// Shared declaration plumbing for the drivers.

interface Stage {
  readonly [step: string]: (...args: unknown[]) => Stage;
}

const looseDestination = defineDestination as unknown as (
  path: string,
  facts: object,
  id: string,
  segments?: readonly string[],
) => object;
const looseRouteOf = routeOf as unknown as (
  factory: unknown,
  destination: unknown,
  parent?: unknown,
) => Stage;
const looseDefineRoute = defineRoute as unknown as (path: string, facts: object) => Stage;
const looseMetadata = routeMetadata as unknown as (route: unknown) => {
  readonly config: Record<string, unknown>;
  readonly extension?: {
    readonly runtime: object;
    readonly chain: readonly Record<string, unknown>[];
  };
};
type Config = Record<PropertyKey, unknown>;

let declarations = 0;

/** A fresh extension factory whose `input` logs into `log` and returns one named member. */
function makeFactory(labels: Labels, log: string[], round: InjectionToken<object>): unknown {
  let members = 0;

  return createRouteFactory({
    steps: [{ name: "extra", arity: { min: 1, max: 1 }, serverOnly: false }],
    input(chain: readonly Record<string, unknown>[]) {
      members += 1;

      const member = { member: members };

      labels.name(member, `member#${members}`);
      log.push(
        `input ${chain.flatMap((entry) => Object.entries(entry).map(([step, value]) => `${step}:${labels.of(value)}`)).join(",")} ${labels.of(inject(round))}`,
      );

      return { member };
    },
    handle: () => ({}),
  } as never);
}

// =============================================================================================
// Property 1: record facts, extension stamps, copies and paths.

const levelDraw = fc.record({
  tokens: fc.array(
    fc.oneof(
      fc.record({ word: fc.constantFrom(...staticWords) }),
      fc.record({ param: fc.constantFrom("a", "b") }),
    ),
    { maxLength: 2 },
  ),
  catchall: fc.boolean(),
  translate: fc.option(fc.array(fc.constantFrom(...staticWords), { maxLength: 2 }), { nil: null }),
});
const ups = ["none", "parent", "top", "self", "unrelated"] as const;
const extensionModes = ["none", "factory", "contributed", "below"] as const;
const copyKinds = ["spread", "inherit", "nest", "realign"] as const;
const refusals = [
  "none",
  "cloned destination",
  "cloned up",
  "route as destination",
  "ordinary copy",
  "copy below an extension",
  "route over an extension",
  "callbacks without a copy",
] as const;
const factsDraw = fc.record({
  levels: fc.array(levelDraw, { minLength: 1, maxLength: 3 }),
  up: fc.constantFrom(...ups),
  extension: fc.constantFrom(...extensionModes),
  copies: fc.array(fc.constantFrom(...copyKinds), { maxLength: 3 }),
  refusal: fc.constantFrom(...refusals),
});
type FactsHistory = typeof factsDraw extends fc.Arbitrary<infer H> ? H : never;

type PathToken =
  | { readonly kind: "static"; readonly word: string; readonly text: string }
  | { readonly kind: "param"; readonly name: string }
  | { readonly kind: "catchall"; readonly name: string };

interface FactsPlan {
  readonly levels: readonly {
    readonly tokens: readonly PathToken[];
    readonly segments: readonly string[] | null;
  }[];
  /** The `..` target: a level index, an unrelated destination, or none. */
  readonly up: number | "unrelated" | "none";
  readonly extension: FactsHistory["extension"];
  readonly copies: FactsHistory["copies"];
  readonly refusal: FactsHistory["refusal"];
}

function resolveFacts(h: FactsHistory): FactsPlan {
  const last = h.levels.length - 1;
  const levels = h.levels.map((level, index) => {
    const statics = level.tokens.flatMap((token) => ("word" in token ? [token.word] : []));
    const segments =
      level.translate === null || statics.length === 0
        ? null
        : statics.map((word, position) => level.translate![position] ?? word);
    let position = 0;
    const tokens: PathToken[] = level.tokens.map((token): PathToken => {
      if ("word" in token) {
        const text = segments === null ? token.word : segments[position];

        position += 1;

        return { kind: "static", word: token.word, text };
      }

      return { kind: "param", name: `${token.param}${index}` };
    });

    if (level.catchall && index === last) {
      tokens.push({ kind: "catchall", name: `r${index}` });
    }

    return { tokens, segments };
  });
  const up =
    h.up === "none"
      ? "none"
      : h.up === "unrelated"
        ? "unrelated"
        : h.up === "top"
          ? 0
          : h.up === "self"
            ? last
            : last > 0
              ? last - 1
              : "none";

  return {
    levels,
    up,
    // A plain copy below an extension copy needs a parent to sit below.
    extension: h.extension === "below" && last === 0 ? "factory" : h.extension,
    copies: h.copies,
    refusal: h.refusal,
  };
}

type FactsView =
  | "none"
  | {
      readonly destination: string;
      readonly up: string;
      readonly hasUp: boolean;
      readonly frozen: boolean;
      readonly object: string;
    };
type ExtensionView =
  | "none"
  | {
      readonly runtime: string;
      readonly chain: string;
      readonly entries: readonly string[];
      readonly frozen: boolean;
    };

interface FactsExpected {
  readonly stamp: string;
  readonly stages: readonly { readonly facts: FactsView; readonly extension: ExtensionView }[];
  readonly paths: readonly (readonly [string, string])[];
  readonly refusal: string;
  readonly states: readonly string[];
}

function localText(tokens: readonly PathToken[]): string {
  return tokens
    .map((token) =>
      token.kind === "static" ? token.text : token.kind === "param" ? `:${token.name}` : "**",
    )
    .join("/");
}

function factsModel(plan: FactsPlan): FactsExpected {
  const last = plan.levels.length - 1;
  const declared = plan.extension === "factory" || plan.extension === "contributed";
  const upLabel =
    plan.up === "none" ? "none" : plan.up === "unrelated" ? "unrelated" : `level${plan.up}`;
  // First sight names facts objects: the record's own first, then a realigned record's.
  const own: FactsView = {
    destination: `level${last}`,
    up: upLabel,
    hasUp: plan.up !== "none",
    frozen: true,
    object: "facts#1",
  };
  const other = (count: number): FactsView => ({
    destination: "other",
    up: "none",
    hasUp: false,
    frozen: true,
    object: `facts#${count + 1}`,
  });
  const stamp: ExtensionView = declared
    ? {
        runtime: "runtime",
        chain: "chain",
        entries: plan.extension === "contributed" ? ["extra:contribution"] : [],
        frozen: true,
      }
    : "none";
  let state: "record" | "other" | "none" = "record";
  let realigned = 0;
  const stages: { facts: FactsView; extension: ExtensionView }[] = [
    { facts: own, extension: stamp },
  ];

  for (const copy of plan.copies) {
    if (copy === "inherit" || copy === "nest") {
      state = "none";
    } else if (copy === "realign") {
      state = "other";
      realigned += 1;
    }

    stages.push(
      state === "record"
        ? { facts: own, extension: stamp }
        : { facts: state === "other" ? other(realigned) : "none", extension: "none" },
    );
  }

  const paths: [string, string][] = [];
  const effective: string[] = [];

  for (const level of plan.levels) {
    const text = localText(level.tokens);

    if (text !== "") {
      effective.push(text);
    }

    paths.push([text, effective.join("/")]);
  }

  return {
    stamp: declared ? "accepted" : "threw TypeError",
    stages,
    paths,
    refusal: plan.refusal === "none" ? "none" : "threw TypeError",
    states: factsStates(plan),
  };
}

function factsStates(plan: FactsPlan): readonly string[] {
  const states = new Set<string>([
    `up ${typeof plan.up === "number" ? (plan.up === plan.levels.length - 1 ? "self" : "ancestor") : plan.up}`,
    `extension ${plan.extension}`,
    `refusal ${plan.refusal}`,
  ]);
  const tokens = plan.levels.flatMap((level) => level.tokens);

  if (plan.levels.some((level) => level.segments !== null)) {
    states.add("translated static text");
  }

  if (tokens.some((token) => token.kind === "catchall")) {
    states.add("catchall");
  }

  if (tokens.some((token) => token.kind === "param")) {
    states.add("param");
  }

  if (
    plan.levels.length > 1 &&
    plan.levels.slice(0, -1).some((level) => level.tokens.length === 0)
  ) {
    states.add("pathless ancestor");
  }

  if (plan.levels.length === 3) {
    states.add("three levels");
  }

  for (const [index, copy] of plan.copies.entries()) {
    states.add(`copy ${copy}`);

    if (
      copy === "spread" &&
      plan.copies.slice(0, index).includes("realign") &&
      !plan.copies.slice(0, index).includes("inherit")
    ) {
      states.add("spread after realign");
    }
  }

  if (
    plan.copies.filter((copy) => copy === "spread").length >= 2 &&
    plan.copies.every((copy) => copy === "spread")
  ) {
    states.add("copied twice");
  }

  return [...states];
}

async function driveFacts(
  plan: FactsPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const labels = new Labels();
  const round = new InjectionToken<object>("round");
  const factory = makeFactory(labels, [], round);
  const id = `records-${(declarations += 1)}`;
  const last = plan.levels.length - 1;
  const destinations: object[] = [];

  for (const [index, level] of plan.levels.entries()) {
    const path = level.tokens
      .map((token) =>
        token.kind === "static"
          ? token.word
          : token.kind === "param"
            ? `$${token.name}`
            : `$${token.name}[]`,
      )
      .join("/");
    const names = [
      ...new Set(level.tokens.flatMap((token) => (token.kind === "static" ? [] : [token.name]))),
    ];
    const destination = looseDestination(
      path,
      {
        ...(index > 0 ? { parent: destinations[index - 1] } : {}),
        ...(names.length > 0
          ? { params: Object.fromEntries(names.map((name) => [name, stringParam])) }
          : {}),
      },
      `${id}-${index}`,
      level.segments ?? undefined,
    );

    labels.name(destination, `level${index}`);
    destinations.push(destination);
  }

  const leaf = destinations[last];
  const other = looseDestination("other", {}, `${id}-other`);
  const unrelated = looseDestination("unrelated", {}, `${id}-unrelated`);
  const contribution = { contribution: true };

  labels.name(other, "other");
  labels.name(unrelated, "unrelated");
  labels.name(contribution, "contribution");
  // The factory's runtime, as the declaration of another copy it made holds it.
  labels.name(looseMetadata(looseRouteOf(factory, unrelated)).extension!.runtime, "runtime");

  // Route copies, top down, as generation writes them.
  let parent: Stage | undefined;
  let leafStage: Stage | undefined;

  for (const [index, destination] of destinations.entries()) {
    const viaFactory =
      plan.extension === "factory" ||
      plan.extension === "contributed" ||
      (plan.extension === "below" && index < last);
    let copy = looseRouteOf(viaFactory ? factory : defineRoute, destination, parent);

    if (
      (plan.extension === "contributed" && index === last) ||
      (plan.extension === "below" && index === last - 1)
    ) {
      copy = copy.extra!(contribution);
    }

    parent = copy;
    leafStage = copy;
  }

  const declaration = looseMetadata(leafStage).extension;

  if (declaration && (plan.extension === "factory" || plan.extension === "contributed")) {
    labels.name(declaration.chain, "chain");
  }

  let stamp: object = {};

  try {
    stamp = extension(leafStage as never);
    observe("stamp", "accepted");
  } catch (error) {
    observe("stamp", `threw ${errorClass(error)}`);
  }

  const up =
    plan.up === "none" ? undefined : plan.up === "unrelated" ? unrelated : destinations[plan.up];
  const config: Config = {
    path: nativePath(leaf as never),
    ...record(leaf as never, up as never),
    ...stamp,
  };
  const view = (value: object): { facts: FactsView; extension: ExtensionView } => {
    const facts = recordFacts(value as never);
    const slot = recordExtension(value as never);

    return {
      facts:
        facts === undefined
          ? "none"
          : {
              destination: labels.of(facts.destination),
              up: facts.up === undefined ? "none" : labels.of(facts.up),
              hasUp: Object.hasOwn(facts, "up"),
              frozen: Object.isFrozen(facts),
              object: labels.of(facts, "facts"),
            },
      extension:
        slot === undefined
          ? "none"
          : {
              runtime: labels.of(slot.runtime),
              chain: labels.of(slot.chain),
              entries: slot.chain.flatMap((entry) =>
                Object.entries(entry as object).map(
                  ([step, value]) => `${step}:${labels.of(value)}`,
                ),
              ),
              frozen: Object.isFrozen(slot),
            },
    };
  };
  const stages = [view(config)];
  let current: object = config;

  for (const copy of plan.copies) {
    switch (copy) {
      case "spread":
        current = { ...current };
        break;
      case "inherit":
        current = Object.create(current) as object;
        break;
      case "nest":
        current = { path: "", data: { ...current } };
        break;
      default:
        current = { ...(Object.create(current) as object), ...record(other as never) };
    }

    stages.push(view(current));
  }

  observe("stages", stages);
  observe(
    "paths",
    destinations.map((destination) => [
      nativePath(destination as never),
      effectivePath(destination as never),
    ]),
  );

  const refuse = (): unknown => {
    switch (plan.refusal) {
      case "cloned destination":
        return record({ ...leaf } as never);
      case "cloned up":
        return record(leaf as never, { ...destinations[0] } as never);
      case "route as destination":
        return record(looseDefineRoute("loose", {}) as never);
      case "ordinary copy":
        return extension(looseRouteOf(defineRoute, unrelated) as never);
      case "copy below an extension": {
        const above = looseDestination("above", {}, `${id}-above`);
        const below = looseDestination("below", { parent: above }, `${id}-below`);

        return extension(
          looseRouteOf(
            defineRoute,
            below,
            looseRouteOf(factory, above).extra!(contribution),
          ) as never,
        );
      }
      case "callbacks without a copy":
        return callbacks(looseDefineRoute("loose", {}) as never);
      default:
        return extension(
          looseDefineRoute("child", {
            parent: looseRouteOf(factory, unrelated).extra!(contribution),
          }) as never,
        );
    }
  };

  if (plan.refusal === "none") {
    observe("refusal", "none");
  } else {
    try {
      refuse();
      observe("refusal", "accepted");
    } catch (error) {
      observe("refusal", `threw ${errorClass(error)}`);
    }
  }
}

const level = (
  tokens: FactsHistory["levels"][number]["tokens"],
  extra: Partial<FactsHistory["levels"][number]> = {},
) => ({
  tokens,
  catchall: false,
  translate: null,
  ...extra,
});
const factsHistory = (h: FactsHistory, overrides: Partial<FactsHistory>): FactsHistory => ({
  ...h,
  levels: [level([{ word: "home" }]), level([{ word: "item" }, { param: "a" }])],
  up: "parent",
  extension: "none",
  copies: ["spread"],
  refusal: "none",
  ...overrides,
});

oracleProperty({
  id: "native record facts and paths",
  law: {
    statement:
      "For every generated record and its shallow copies, the record facts name the declaration's destination and generation's `..` target (no up when there is none), frozen, the same object through any number of spreads; the extension stamp names the factory's runtime and the copy's own contribution chain, and only an extension factory's copy can be stamped; a prototype, a lookalike nested in another value, or a record realigned over an inherited one contributes nothing of the original. The local path spells the destination's local segments and the hoisted path its effective segments, in this build's text. Cloned, non-genuine or ordinary-route inputs are refused with a TypeError, and so is a route that isn't a route copy given to callbacks.",
    authority:
      'SPEC §11 "Generated product" and the native record contract; §6 destinations; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A of the native records design ("Missing, inherited and lookalike metadata contributes nothing"; "No public symbol name or representation is promised").',
    limits:
      "Which `..` target generation selects and which records it stamps are the generation checks'. At most three destinations of two segments and a catchall on the last; translated text covers static segments only.",
  },
  owns: [
    "_generated/src/record.ts#record",
    "_generated/src/record.ts#recordFacts",
    "_generated/src/record.ts#extension",
    "_generated/src/record.ts#recordExtension",
    "_generated/src/native-path.ts#nativePath",
    "_generated/src/native-path.ts#effectivePath",
  ],
  resolve: resolveFacts,
  histories: {
    arbitrary: factsDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      "up none",
      "up ancestor",
      "up self",
      "up unrelated",
      ...extensionModes.map((mode) => `extension ${mode}`),
      ...refusals.map((refusal) => `refusal ${refusal}`),
      "translated static text",
      "catchall",
      "param",
      "pathless ancestor",
      "three levels",
      ...copyKinds.map((copy) => `copy ${copy}`),
      "spread after realign",
      "copied twice",
    ],
    constructed: [
      {
        name: "a record without an up target, copied twice",
        enters: ["up none", "copied twice", "copy spread", "extension none", "refusal none"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { up: "none", copies: ["spread", "spread"] }),
      },
      {
        name: "an extension copy with a contribution and its up target",
        enters: ["up ancestor", "extension contributed", "copy spread", "param"],
        build: (h: FactsHistory): FactsHistory => factsHistory(h, { extension: "contributed" }),
      },
      {
        name: "an extension copy without a contribution points at itself",
        enters: ["up self", "extension factory"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { up: "self", extension: "factory", copies: ["spread", "inherit"] }),
      },
      {
        name: "a plain copy below an extension copy forwards a chain but gets no stamp",
        enters: ["extension below", "up unrelated"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { up: "unrelated", extension: "below" }),
      },
      {
        name: "inherited and nested records contribute nothing",
        enters: ["copy inherit", "copy nest", "extension contributed"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { extension: "contributed", copies: ["inherit", "spread", "nest"] }),
      },
      {
        name: "a record realigned over an inherited one keeps only the new facts",
        enters: ["copy realign", "spread after realign", "extension factory"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { extension: "factory", copies: ["realign", "spread"] }),
      },
      {
        name: "translated text, a pathless ancestor and a catchall",
        enters: [
          "translated static text",
          "pathless ancestor",
          "catchall",
          "three levels",
          "up ancestor",
        ],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, {
            levels: [
              level([{ word: "team" }, { param: "a" }], { translate: ["Home"] }),
              level([]),
              level([{ word: "docs" }, { param: "b" }], { catchall: true, translate: ["雪"] }),
            ],
            up: "top",
          }),
      },
      ...refusals
        .filter((refusal) => refusal !== "none")
        .map((refusal) => ({
          name: `refused: ${refusal}`,
          enters: [`refusal ${refusal}`],
          build: (h: FactsHistory): FactsHistory => factsHistory(h, { refusal }),
        })),
    ],
  },
  model: factsModel,
  reached: (_plan, _trace, expected) => expected.states,
  driver: judged(driveFacts),
  check: (_plan, trace: ReadonlyArray<Observation>, expected) =>
    differs(
      "completed",
      law,
      at(trace, "completed"),
      true,
      "production threw while the record was built or read",
    ) ??
    differs(
      "stamp",
      law,
      at(trace, "stamp"),
      expected.stamp,
      "an extension stamp was refused or allowed",
    ) ??
    differs(
      "stages",
      law,
      at(trace, "stages"),
      expected.stages,
      "a record or copy carries other facts",
    ) ??
    differs("paths", law, at(trace, "paths"), expected.paths, "a record's path differs") ??
    differs(
      "refusal",
      law,
      at(trace, "refusal"),
      expected.refusal,
      "an invalid input was accepted",
    ) ??
    pass,
  calibrations: [
    {
      name: "an up target replaced by the destination",
      law,
      history: { constructed: "an extension copy with a contribution and its up target" },
      corrupt: (trace) =>
        replaceAt(trace, "stages", (stages: { facts: { up: string } }[]) =>
          stages.map((stage) => ({ ...stage, facts: { ...stage.facts, up: "level1" } })),
        ),
    },
    {
      name: "an inherited record read as its own",
      law,
      history: { constructed: "inherited and nested records contribute nothing" },
      corrupt: (trace) =>
        replaceAt(trace, "stages", (stages: unknown[]) => stages.map(() => stages[0])),
    },
    {
      name: "a hoisted path without its ancestors",
      law,
      history: { constructed: "translated text, a pathless ancestor and a catchall" },
      corrupt: (trace) =>
        replaceAt(trace, "paths", (paths: [string, string][]) =>
          paths.map(([local]) => [local, local]),
        ),
    },
  ],
});

// =============================================================================================
// Property 2: forwarded native options.

const optionNames = [
  "providers",
  "data",
  "canDeactivate",
  "runGuardsAndResolvers",
  "errorComponent",
] as const;
const otherSteps = ["title", "canActivate", "canActivateChild", "canMatch", "resolve"] as const;
const optionsDraw = fc.record({
  steps: fc.uniqueArray(fc.constantFrom(...optionNames, ...otherSteps), { maxLength: 7 }),
  rerun: fc.constantFrom("always", "paramsChange", "function"),
  extension: fc.boolean(),
});
type OptionsHistory = typeof optionsDraw extends fc.Arbitrary<infer H> ? H : never;

interface OptionsExpected {
  readonly stages: readonly (readonly (readonly [string, string])[])[];
  readonly states: readonly string[];
}

function optionsModel(plan: OptionsHistory): OptionsExpected {
  const forwarded: string[] = [];
  const stages: (readonly (readonly [string, string])[])[] = [[]];
  const states = new Set<string>([plan.extension ? "extension copy" : "plain copy"]);

  for (const step of plan.steps) {
    states.add(`step ${step}`);

    if ((optionNames as readonly string[]).includes(step)) {
      forwarded.push(step);
    }

    stages.push([...forwarded].sort().map((key) => [key, `declared ${key}`]));
  }

  if (forwarded.length === optionNames.length) {
    states.add("every option");
  }

  if (plan.steps.includes("runGuardsAndResolvers")) {
    states.add(`rerun ${plan.rerun}`);
  }

  return { stages, states: [...states] };
}

async function driveOptions(
  plan: OptionsHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const labels = new Labels();
  const factory = makeFactory(labels, [], new InjectionToken<object>("unused"));
  const destination = looseDestination("orders", {}, `options-${(declarations += 1)}`);
  const values: Record<string, unknown> = {
    providers: [{ provide: "token", useValue: 1 }],
    data: { [Symbol("datum")]: 1, name: "orders" },
    canDeactivate: [() => true],
    runGuardsAndResolvers: plan.rerun === "function" ? () => true : plan.rerun,
    errorComponent: class Fallback {},
    title: "Orders",
    canActivate: [() => true],
    canActivateChild: [() => true],
    canMatch: [() => true],
    resolve: { value: () => 1 },
  };
  let stage = looseRouteOf(plan.extension ? factory : defineRoute, destination);
  const view = (): (readonly [string, string])[] => {
    const options = nativeOptions(stage as never);
    const declared = looseMetadata(stage).config;

    // The declaration's stored values are the references the record must forward.
    for (const key of optionNames) {
      if (Object.hasOwn(declared, key) && typeof declared[key] === "object") {
        labels.name(declared[key], `declared ${key}`);
      }
    }

    return Reflect.ownKeys(options)
      .map(String)
      .sort()
      .map((key) => {
        const value = options[key];
        // Primitive and function values match the declared value itself.
        const same = Object.hasOwn(declared, key) && declared[key] === value;

        return [
          key,
          typeof value === "object" && value !== null
            ? labels.of(value)
            : same
              ? `declared ${key}`
              : labels.of(value),
        ];
      });
  };
  const stages = [view()];

  for (const step of plan.steps) {
    stage = stage[step]!(values[step]);
    stages.push(view());
  }

  observe("stages", stages);
}

oracleProperty({
  id: "forwarded native options",
  law: {
    statement:
      "For every route copy and stage, the native options a record forwards are exactly the declared providers, data, canDeactivate, runGuardsAndResolvers and errorComponent steps, each the declaration's own stored value by reference; no other step's value is forwarded as an option.",
    authority:
      'SPEC §3 steps ("use the supported Angular version\'s native types and behavior"), §7 "Error components" ("forwards it unchanged"), §11 native record contract; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A ("Check every subset of providers, data, canDeactivate, runGuardsAndResolvers and errorComponent by reference").',
    limits:
      "How a step validates and stores its value is the declaration oracles'; this property takes the stored value as the reference. Angular's use of the options is the application proofs'.",
  },
  owns: ["_generated/src/index.ts#nativeOptions"],
  histories: {
    arbitrary: optionsDraw,
    runs: 40,
    fixedSeeds: [1],
    states: [
      "plain copy",
      "extension copy",
      ...optionNames.map((name) => `step ${name}`),
      ...otherSteps.map((name) => `step ${name}`),
      "every option",
      "rerun always",
      "rerun paramsChange",
      "rerun function",
    ],
    constructed: [
      {
        name: "every option between other steps",
        enters: [
          "every option",
          "plain copy",
          "rerun function",
          ...optionNames.map((name) => `step ${name}`),
          "step title",
          "step resolve",
        ],
        build: (h: OptionsHistory): OptionsHistory => ({
          ...h,
          steps: [
            "title",
            "providers",
            "data",
            "resolve",
            "canDeactivate",
            "runGuardsAndResolvers",
            "errorComponent",
          ],
          rerun: "function",
          extension: false,
        }),
      },
      {
        name: "an extension copy with guards and some options",
        enters: [
          "extension copy",
          "rerun paramsChange",
          "step canActivate",
          "step canActivateChild",
          "step canMatch",
        ],
        build: (h: OptionsHistory): OptionsHistory => ({
          ...h,
          steps: ["canActivate", "runGuardsAndResolvers", "canActivateChild", "canMatch", "data"],
          rerun: "paramsChange",
          extension: true,
        }),
      },
      {
        name: "a string rerun policy",
        enters: ["rerun always"],
        build: (h: OptionsHistory): OptionsHistory => ({
          ...h,
          steps: ["runGuardsAndResolvers"],
          rerun: "always",
        }),
      },
    ],
  },
  model: optionsModel,
  reached: (_plan, _trace, expected) => expected.states,
  driver: judged(driveOptions),
  check: (_plan, trace: ReadonlyArray<Observation>, expected) =>
    differs(
      "completed",
      law,
      at(trace, "completed"),
      true,
      "production threw while the record was built or read",
    ) ??
    differs(
      "stages",
      law,
      at(trace, "stages"),
      expected.stages,
      "a stage forwards other options or values",
    ) ??
    pass,
  calibrations: [
    {
      name: "a copied providers array",
      law,
      history: { constructed: "every option between other steps" },
      corrupt: (trace) =>
        replaceAt(trace, "stages", (stages: [string, string][][]) =>
          stages.map((stage) =>
            stage.map(([key, value]) => [key, key === "providers" ? "object#1" : value]),
          ),
        ),
    },
    {
      name: "a title forwarded as an option",
      law,
      history: { constructed: "every option between other steps" },
      corrupt: (trace) =>
        replaceAt(trace, "stages", (stages: [string, string][][]) =>
          stages.map((stage) => [...stage, ["title", "string:Orders"]]),
        ),
    },
  ],
});

// =============================================================================================
// Property 3: resolver keys, activation slots, the restore entry and the title.

// Resolver keys: integer-like and inherited-looking strings, and distinct symbols sharing a description.
const one = Symbol("one");
const oneAgain = Symbol("one");
const two = Symbol("two");
const keyNames = ["name", "2", "10", "constructor", "toString", "one", "one again", "two"] as const;
const keyOf: Record<(typeof keyNames)[number], PropertyKey> = {
  name: "name",
  2: "2",
  10: "10",
  constructor: "constructor",
  toString: "toString",
  one,
  "one again": oneAgain,
  two,
};
const additions = [
  "angular title",
  "unrelated name",
  "unrelated symbol",
  "authored removed",
] as const;
const slotsDraw = fc.record({
  keys: fc.option(fc.uniqueArray(fc.constantFrom(...keyNames), { maxLength: 5 }), { nil: null }),
  title: fc.constantFrom("none", "static", "dynamic"),
  guards: fc.uniqueArray(fc.constantFrom("canActivate", "canActivateChild", "canMatch"), {
    maxLength: 3,
  }),
  kind: fc.constantFrom("ordinary", "remember", "outlet"),
  extension: fc.boolean(),
  added: fc.uniqueArray(fc.constantFrom(...additions), { maxLength: 4 }),
  copies: fc.array(fc.constantFrom("spread", "inherit"), { maxLength: 2 }),
  // Where the record sits: at the top, below a parent with a param, or with a native record between.
  ancestry: fc.constantFrom("top", "parent", "native between"),
  // The record's own path: static, a static word and a param, or a param alone.
  param: fc.constantFrom("none", "with static", "only"),
  // The restore gate's decision for this navigation, when storage is installed.
  storage: fc.constantFrom("none", "redirect", "pass"),
});
type SlotsHistory = typeof slotsDraw extends fc.Arbitrary<infer H> ? H : never;

interface StampView {
  readonly keys: readonly string[];
  readonly frozen: boolean;
  readonly same?: boolean;
}

interface CallView {
  readonly outcome: string;
  readonly calls: readonly string[];
}

interface SlotsExpected {
  readonly slots: readonly (readonly [string, number | string])[];
  readonly map: readonly string[] | "absent";
  readonly stamps: readonly StampView[];
  readonly title: string;
  readonly calls: Readonly<Record<string, CallView>>;
  readonly values: Readonly<Record<string, object>>;
  readonly inputs: readonly string[];
  readonly states: readonly string[];
}

function slotsModel(plan: SlotsHistory): SlotsExpected {
  const restoring = plan.kind === "remember";
  const authored = (plan.keys ?? []).map((key) => `key ${key}`).sort();
  const slots: [string, number | string][] = [];

  for (const guard of ["canActivate", "canActivateChild"] as const) {
    if (plan.guards.includes(guard)) {
      slots.push([guard, 1]);
    }
  }

  // The generated matching guard comes with a local param or effective search; every primary
  // record here declares search.
  const matching =
    (plan.guards.includes("canMatch") ? 1 : 0) +
    (plan.param !== "none" || plan.kind !== "outlet" ? 1 : 0);

  if (matching > 0) {
    slots.push(["canMatch", matching]);
  }

  if (plan.keys !== null || restoring) {
    slots.push(["resolve", "map"]);
  }

  if (plan.title !== "none") {
    slots.push(["title", plan.title === "static" ? "string" : "function"]);
  }

  const map =
    plan.keys === null && !restoring
      ? "absent"
      : [...authored, ...(restoring ? ["restore entry"] : [])].sort();
  // Stamps: the record's, then each copy's after Angular's additions.
  const own: StampView =
    plan.keys === null || plan.keys.length === 0
      ? { keys: [], frozen: true }
      : { keys: authored, frozen: true, same: true };
  const stamps: StampView[] = [own];
  let inherited = false;

  for (const copy of plan.copies) {
    inherited ||= copy === "inherit";
    stamps.push(inherited ? { keys: [], frozen: true } : own);
  }

  // Invocations: authored callbacks run unless the restore gate decides first: without storage
  // it throws, with a decided redirect it returns it, with a decided pass the callback runs.
  const calls: Record<string, CallView> = {};
  const gate: CallView | undefined = !restoring
    ? undefined
    : plan.storage === "none"
      ? { outcome: "threw Error", calls: [] }
      : plan.storage === "redirect"
        ? { outcome: "restore redirect", calls: [] }
        : undefined;
  const call = (name: string): string => `${name} inputs#1 injected [true,true]`;
  let invoked = false;
  const authoredCall = (slot: string, result: string, name: string): void => {
    calls[slot] = { outcome: result, calls: [call(name)] };
    invoked = true;
  };

  if (plan.guards.includes("canActivate")) {
    authoredCall("canActivate", "activated", "activate");
  }

  if (plan.guards.includes("canActivateChild")) {
    authoredCall("canActivateChild", "child activated", "child");
    authoredCall("canActivateChild grandchild", "child activated", "child");
    calls["canActivateChild orphan"] = { outcome: "threw Error", calls: [] };
  }

  for (const key of plan.keys ?? []) {
    if (gate) {
      calls[`resolve key ${key}`] = gate;
    } else {
      authoredCall(`resolve key ${key}`, `resolved ${key}`, `resolver ${key}`);
    }
  }

  if (restoring) {
    calls["resolve restore entry"] = gate ?? { outcome: "boolean:true", calls: [] };
  }

  if (plan.title === "dynamic") {
    if (gate) {
      calls.title = gate;
    } else {
      authoredCall("title", "titled", "title");
    }
  }

  return {
    slots,
    map,
    stamps,
    title: plan.title === "none" ? "absent" : plan.title === "static" ? "authored" : "adapter",
    calls,
    values: invoked
      ? {
          "inputs#1": {
            keys: plan.extension ? ["member", "params", "search"] : ["params", "search"],
            frozen: true,
            params: [
              ...(plan.param !== "none" ? [["id", "i1"]] : []),
              ...(plan.ancestry === "top" ? [] : [["s", "s1"]]),
            ],
            search: plan.kind === "outlet" ? [] : [["t", "x"]],
          },
        }
      : {},
    inputs: plan.extension && invoked ? ["input  injected"] : [],
    states: slotsStates(plan),
  };
}

function slotsStates(plan: SlotsHistory): readonly string[] {
  const states = new Set<string>([
    `kind ${plan.kind}`,
    `title ${plan.title}`,
    `ancestry ${plan.ancestry}`,
  ]);
  const keys = plan.keys ?? [];

  if (plan.param !== "none") {
    states.add(plan.param === "only" ? "param-only path" : "local param");
  }

  if (plan.kind === "remember" && (plan.keys !== null || plan.title === "dynamic")) {
    states.add(`gated with storage ${plan.storage}`);
  }

  if (plan.keys === null) {
    states.add("no resolve step");
  } else if (keys.length === 0) {
    states.add("empty resolve map");
  }

  for (const key of keys) {
    states.add(`key ${key}`);
  }

  if (keys.includes("one") && keys.includes("one again")) {
    states.add("symbols with one description");
  }

  for (const guard of plan.guards) {
    states.add(`guard ${guard}`);
  }

  if (plan.extension && plan.guards.length > 0) {
    states.add("extension inputs");
  }

  for (const addition of plan.added) {
    states.add(`added ${addition}`);
  }

  if (plan.copies.includes("inherit")) {
    states.add("inherited copy");
  }

  if (plan.copies.includes("spread")) {
    states.add("spread copy");
  }

  return [...states];
}

/** What an authored callback's inputs hold: own keys, each param and search value, freezing. */
function inputsView(value: Record<string, unknown>): object {
  const entries = (map: unknown) =>
    map !== null && typeof map === "object"
      ? Object.keys(map)
          .sort()
          .map((key) => [key, (map as Record<string, unknown>)[key]])
      : String(map);

  return {
    keys: Object.keys(value).sort(),
    frozen: Object.isFrozen(value),
    params: entries(value.params),
    search: entries(value.search),
  };
}

async function driveSlots(
  plan: SlotsHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const labels = new Labels();
  const inputs: string[] = [];
  const round = new InjectionToken<object>("round");
  const factory = makeFactory(labels, inputs, round);
  const id = `slots-${(declarations += 1)}`;
  const facts =
    plan.kind === "remember"
      ? { search: { q: remembered(stringParam as never, `${id}-q`) } }
      : plan.kind === "outlet"
        ? { outlet: "detail" }
        : {};
  const parentDestination =
    plan.ancestry === "top"
      ? undefined
      : looseDestination("shop/$s", { params: { s: stringParam } }, `${id}-shop`);
  const destination = looseDestination(
    plan.param === "none" ? "orders" : plan.param === "only" ? "$id" : "orders/$id",
    {
      ...facts,
      ...(parentDestination ? { parent: parentDestination } : {}),
      ...(plan.param !== "none" ? { params: { id: stringParam } } : {}),
      ...(plan.kind === "outlet"
        ? {}
        : { search: { ...(facts as { search?: object }).search, t: stringParam } }),
    },
    id,
  );
  const calls: Record<string, CallView> = {};
  const values: Record<string, unknown> = {};
  let log: string[] = [];
  let snapshot: Record<string, unknown> = {};
  let state: Record<string, unknown> = {};
  let child: Record<string, unknown> = {};
  const injected = { injected: true };

  labels.name(injected, "injected");

  const authored =
    (name: string, result: unknown) =>
    (value: unknown, first: unknown, second: unknown): unknown => {
      const label = labels.of(value, "inputs");

      values[label] ??= inputsView(value as Record<string, unknown>);
      log.push(
        `${name} ${label} ${labels.of(inject(round))} [${first === (name === "child" ? child : snapshot)},${second === state}]`,
      );

      return result;
    };
  const token = (name: string): object => {
    const value = { result: name };

    labels.name(value, name);

    return value;
  };
  const parentCopy = parentDestination
    ? looseRouteOf(plan.extension ? factory : defineRoute, parentDestination)
    : undefined;
  let stage = looseRouteOf(plan.extension ? factory : defineRoute, destination, parentCopy);

  for (const guard of plan.guards) {
    stage = stage[guard]!([
      guard === "canActivate"
        ? authored("activate", token("activated"))
        : guard === "canActivateChild"
          ? authored("child", token("child activated"))
          : () => true,
    ]);
  }

  if (plan.keys !== null) {
    const map: Record<PropertyKey, unknown> = {};

    for (const key of plan.keys) {
      map[keyOf[key]] = authored(`resolver ${key}`, token(`resolved ${key}`));
    }

    stage = stage.resolve!(map);
  }

  const titleFn = authored("title", token("titled"));

  if (plan.title !== "none") {
    stage = stage.title!(plan.title === "static" ? "Orders" : titleFn);
  }

  const keyLabel = (key: PropertyKey): string => {
    const name = keyNames.find((candidate) => keyOf[candidate] === key);

    return name === undefined ? "restore entry" : `key ${name}`;
  };
  const base = callbacks(stage as never) as Record<string, unknown>;

  observe(
    "slots",
    Object.keys(base)
      .sort()
      .map((slot) => {
        const value = base[slot];

        return [
          slot,
          Array.isArray(value) ? value.length : slot === "resolve" ? "map" : typeof value,
        ];
      }),
  );

  const map = base.resolve as Record<PropertyKey, (...args: unknown[]) => unknown> | undefined;
  const mapKeys = map === undefined ? [] : Reflect.ownKeys(map);
  // The adapters as generated, before Angular writes into the shared map.
  const adapters = mapKeys.map((key) => [key, map![key]] as const);

  observe("map", map === undefined ? "absent" : mapKeys.map(keyLabel).sort());
  observe(
    "title",
    base.title === undefined
      ? "absent"
      : base.title === "Orders"
        ? "authored"
        : base.title === titleFn
          ? "the authored function"
          : typeof base.title === "function"
            ? "adapter"
            : "other",
  );

  // The record as generated, then Angular's copies; Angular may then write into the shared map.
  const config: Config = { path: "orders", ...record(destination as never), ...base };
  const copies: object[] = [config];

  for (const copy of plan.copies) {
    const previous = copies.at(-1)!;

    copies.push(copy === "spread" ? { ...previous } : (Object.create(previous) as object));
  }

  if (plan.added.length > 0) {
    const native = (config.resolve ??= {}) as Record<PropertyKey, unknown>;

    for (const addition of plan.added) {
      if (addition === "angular title") {
        native[Symbol("RouteTitle")] = config.title;
      } else if (addition === "unrelated name") {
        native.unrelated = () => "unrelated";
      } else if (addition === "unrelated symbol") {
        native[Symbol("unrelated")] = () => "unrelated";
      } else if (plan.keys !== null && plan.keys.length > 0) {
        delete native[keyOf[plan.keys[0]]];
      }
    }
  }

  const recordStamp = resolverKeys(config as never);

  observe(
    "stamps",
    copies.map((copy): StampView => {
      const keys = resolverKeys(copy as never);

      return keys.length === 0
        ? { keys: [], frozen: Object.isFrozen(keys) }
        : {
            keys: keys.map(keyLabel).sort(),
            frozen: Object.isFrozen(keys),
            same: keys === recordStamp,
          };
    }),
  );

  // Invocation: a complete snapshot of this record, as Angular passes it, below its parent's
  // record and a native record when the plan says so. A named outlet record sits beside a primary
  // record with remembered keys, which never gates it.
  const query = convertToParamMap({ t: "x" });
  const node = (
    routeConfig: unknown,
    url: readonly string[],
    outlet = "primary",
  ): Record<string, unknown> => ({
    routeConfig,
    url: url.map((text) => new UrlSegment(text, {})),
    queryParamMap: query,
    outlet,
    children: [],
  });
  const root = node(null, []);
  const path: Record<string, unknown>[] = [root];

  if (parentDestination) {
    path.push(node({ path: "shop/:s", ...record(parentDestination as never) }, ["shop", "s1"]));
  }

  if (plan.ancestry === "native between") {
    path.push(node({ path: "" }, []));
  }

  snapshot = node(
    config,
    plan.param === "none" ? ["orders"] : plan.param === "only" ? ["i1"] : ["orders", "i1"],
    plan.kind === "outlet" ? "detail" : "primary",
  );

  const holder = path.at(-1)!;

  for (const [index, parentNode] of path.slice(0, -1).entries()) {
    parentNode.children = [path[index + 1]];
  }

  holder.children = [snapshot];

  if (plan.kind === "outlet") {
    const primary = looseDestination(
      "primary",
      { search: { q: remembered(stringParam as never, `${id}-p`) } },
      `${id}-primary`,
    );

    holder.children = [
      node({ path: "primary", ...record(primary as never) }, ["primary"]),
      snapshot,
    ];
  }

  const chain = [...path, snapshot];

  for (const [index, entry] of chain.entries()) {
    entry.pathFromRoot = chain.slice(0, index + 1);
  }

  // A child right below the record, a grandchild below a native record, and a record that
  // declares the guard on itself with no declaring ancestor.
  const direct = node(null, []);
  const between = node({ path: "" }, []);
  const grandchild = node(null, []);
  const orphan = node(config, []);

  direct.pathFromRoot = [...chain, direct];
  between.pathFromRoot = [...chain, between];
  grandchild.pathFromRoot = [...chain, between, grandchild];
  orphan.pathFromRoot = [root, orphan];
  state = { root, url: "/orders" };

  const restoreRedirect = new RedirectCommand(new UrlTree());

  labels.name(restoreRedirect, "restore redirect");

  // Storage whose gate already decided this navigation, and the navigation it decided.
  const storage =
    plan.storage === "none"
      ? []
      : [
          {
            provide: SEARCH_STORE,
            useValue: {
              decided: { id: 7, result: plan.storage === "redirect" ? restoreRedirect : true },
            },
          },
          { provide: Router, useValue: { currentNavigation: () => ({ id: 7 }) } },
        ];
  const injector = Injector.create({
    providers: [{ provide: round, useValue: injected }, ...storage],
  });
  const invoke = (slot: string, run: () => unknown): void => {
    log = [];

    let outcome: string;

    try {
      outcome = labels.of(runInInjectionContext(injector, run));
    } catch (error) {
      outcome = `threw ${errorClass(error)}`;
    }

    calls[slot] = { outcome, calls: log };
  };
  const guards = base as Record<string, ((...args: unknown[]) => unknown)[] | undefined>;

  if (guards.canActivate) {
    invoke("canActivate", () => guards.canActivate![0](snapshot, state));
  }

  if (guards.canActivateChild) {
    child = direct;
    invoke("canActivateChild", () => guards.canActivateChild![0](child, state));
    child = grandchild;
    invoke("canActivateChild grandchild", () => guards.canActivateChild![0](child, state));
    child = orphan;
    invoke("canActivateChild orphan", () => guards.canActivateChild![0](child, state));
  }

  for (const [key, adapter] of adapters) {
    invoke(`resolve ${keyLabel(key)}`, () => adapter(snapshot, state));
  }

  if (typeof base.title === "function") {
    invoke("title", () => (base.title as (...args: unknown[]) => unknown)(snapshot, state));
  }

  observe("values", values);
  observe("calls", calls);
  observe("inputs", inputs);
}

const slotsHistory = (h: SlotsHistory, overrides: Partial<SlotsHistory>): SlotsHistory => ({
  ...h,
  keys: ["name", "2", "constructor", "one", "one again"],
  title: "dynamic",
  guards: ["canActivate"],
  kind: "ordinary",
  extension: false,
  added: [],
  copies: ["spread"],
  ancestry: "top",
  param: "none",
  storage: "none",
  ...overrides,
});

oracleProperty({
  id: "resolver keys, activation slots and title",
  law: {
    statement:
      "For every route copy, the record's resolver stamp lists exactly the authored resolver keys (numeric-looking and inherited-looking names and distinct symbols with one description included), frozen and the same list through spreads; an inherited record has none; entries Angular adds to or removes from the native map never change it. The native map holds one adapter per authored key, plus one private restore entry exactly for a primary record with remembered keys. Each authored activation callback is called once by its own adapter with the activation inputs and Angular's arguments, in Angular's injection context, and its result comes back unchanged; the activation inputs hold the record's and its ancestors' path params and its effective search, skipping native records between; canActivateChild finds its declaring ancestor, however deep, or throws; a remembered primary's resolvers, restore entry and dynamic title run the restore gate first and return its redirect, or throw without storage, before any authored callback; a named-outlet record is never gated; a static title is forwarded as authored.",
    authority:
      'SPEC §8 "Guard adaptation" and "Authored data" (handles read the authored keys; Angular\'s title entry is not data), §7 remembered search and provideSearchStorage, ADR 0001 (restore in the resolve phase); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A and the resolver-name decision (the own key `__proto__` is refused upstream).',
    limits:
      "How restoring decides is the lifecycle and navigation proofs'; here a controlled store and router supply a gate that already decided. Key order in a stamp is not judged. The matching slot's adapters are the matching-guard oracle's; here only its presence and length are. Wiring-identity assertions (a snapshot of another record) carry no contract and are not judged. At most five authored resolver keys, two ancestors.",
  },
  owns: [
    "_generated/src/callbacks.ts#callbacks",
    "_generated/src/record.ts#resolverStamp",
    "_generated/src/record.ts#resolverKeys",
  ],
  histories: {
    arbitrary: slotsDraw,
    runs: 60,
    fixedSeeds: [1],
    states: [
      "kind ordinary",
      "kind remember",
      "kind outlet",
      "title none",
      "title static",
      "title dynamic",
      "no resolve step",
      "empty resolve map",
      ...keyNames.map((key) => `key ${key}`),
      "symbols with one description",
      "guard canActivate",
      "guard canActivateChild",
      "guard canMatch",
      "extension inputs",
      ...additions.map((addition) => `added ${addition}`),
      "inherited copy",
      "spread copy",
      "ancestry top",
      "ancestry parent",
      "ancestry native between",
      "local param",
      "param-only path",
      "gated with storage none",
      "gated with storage redirect",
      "gated with storage pass",
    ],
    constructed: [
      {
        name: "authored keys survive every addition Angular makes",
        enters: [
          "ancestry top",
          "kind ordinary",
          "title dynamic",
          "key name",
          "key 2",
          "key constructor",
          "key one",
          "key one again",
          "symbols with one description",
          "spread copy",
          ...additions.map((addition) => `added ${addition}`),
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { added: [...additions], copies: ["spread", "spread"] }),
      },
      {
        name: "a remembered primary gets the restore entry and gates every resolver",
        enters: [
          "kind remember",
          "guard canActivate",
          "guard canActivateChild",
          "key 10",
          "key toString",
          "key two",
          "gated with storage none",
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            kind: "remember",
            keys: ["10", "toString", "two"],
            guards: ["canActivate", "canActivateChild"],
            added: ["angular title"],
          }),
      },
      {
        name: "a remembered primary without resolvers still gets the restore entry",
        enters: ["kind remember", "no resolve step", "title static", "inherited copy"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { kind: "remember", keys: null, title: "static", copies: ["inherit"] }),
      },
      {
        name: "a remembered primary below its parent and a native record, its gate decided to redirect",
        enters: [
          "gated with storage redirect",
          "ancestry native between",
          "local param",
          "guard canActivateChild",
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            kind: "remember",
            storage: "redirect",
            ancestry: "native between",
            param: "with static",
            guards: ["canActivate", "canActivateChild"],
          }),
      },
      {
        name: "a remembered primary below its parent, its gate decided to pass",
        enters: [
          "gated with storage pass",
          "ancestry parent",
          "extension inputs",
          "param-only path",
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            kind: "remember",
            storage: "pass",
            ancestry: "parent",
            extension: true,
            keys: ["name", "two"],
            param: "only",
          }),
      },
      {
        name: "a named outlet record is never gated",
        enters: ["kind outlet", "title dynamic", "guard canMatch"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { kind: "outlet", guards: ["canMatch", "canActivate"] }),
      },
      {
        name: "an extension copy's callbacks share one input",
        enters: ["extension inputs", "guard canActivateChild", "empty resolve map", "title none"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            extension: true,
            keys: [],
            title: "none",
            guards: ["canActivate", "canActivateChild"],
          }),
      },
    ],
  },
  model: slotsModel,
  reached: (_plan, _trace, expected) => expected.states,
  driver: judged(driveSlots),
  check: (_plan, trace: ReadonlyArray<Observation>, expected) =>
    differs(
      "completed",
      law,
      at(trace, "completed"),
      true,
      "production threw while the record was built or read",
    ) ??
    differs(
      "slots",
      law,
      at(trace, "slots"),
      expected.slots,
      "the record has other callback slots",
    ) ??
    differs("map", law, at(trace, "map"), expected.map, "the native map holds other entries") ??
    differs("title", law, at(trace, "title"), expected.title, "the title slot differs") ??
    differs("stamps", law, at(trace, "stamps"), expected.stamps, "a stamp lists other keys") ??
    differs(
      "calls",
      law,
      at(trace, "calls"),
      expected.calls,
      "an adapter called other callbacks or returned another result",
    ) ??
    differs(
      "values",
      law,
      at(trace, "values"),
      expected.values,
      "an authored callback got other inputs",
    ) ??
    differs(
      "inputs",
      law,
      at(trace, "inputs"),
      expected.inputs,
      "the extension input ran another number of times",
    ) ??
    pass,
  calibrations: [
    {
      name: "the native map's keys read as authored",
      law,
      history: { constructed: "authored keys survive every addition Angular makes" },
      corrupt: (trace) =>
        replaceAt(trace, "stamps", (stamps: StampView[]) =>
          stamps.map((stamp) => ({ ...stamp, keys: [...stamp.keys, "key unrelated"].sort() })),
        ),
    },
    {
      name: "an authored resolver called past the restore gate",
      law,
      history: {
        constructed: "a remembered primary gets the restore entry and gates every resolver",
      },
      corrupt: (trace) =>
        replaceAt(trace, "calls", (calls: Record<string, CallView>) => ({
          ...calls,
          "resolve key two": { outcome: "resolved two", calls: [] },
        })),
    },
    {
      name: "a static title replaced by an adapter",
      law,
      history: {
        constructed: "a remembered primary without resolvers still gets the restore entry",
      },
      corrupt: (trace) => replaceAt(trace, "title", () => "adapter"),
    },
  ],
});

function replaceAt<T>(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: T) => unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value as T) } : o,
  );
}
