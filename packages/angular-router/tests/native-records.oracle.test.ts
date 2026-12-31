/**
 * This oracle owns what generated code puts on a native Angular route record about its own
 * declaration, and what survives Angular's shallow copies of that record: the record facts
 * (destination and `..` target), the extension stamp, the authored resolver keys, the record's
 * paths, its forwarded native options and its activation slots (guards, resolvers, the private
 * restore entry and the title). It owns `_generated/src/record.ts`, `_generated/src/native-path.ts`,
 * `_generated/src/index.ts#nativeOptions` and the activation part of
 * `_generated/src/callbacks.ts#callbacks`. It checks which results a page handle reads in
 * `_generated/src/handle.ts#effectiveData`.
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
 * children), a copy of string keys alone, a prototype or lookalike, and entries Angular adds to the map.
 *
 * The law. Native records: for every generated record and its shallow copies, the destination,
 * selected `..` target, declared extension (runtime and contribution chain), authored resolver
 * keys, local and hoisted paths and forwarded native options agree exactly with the declaration
 * and generation's choices, by reference; missing, inherited and lookalike metadata contributes
 * nothing. Added native entries never become authored keys. A page handle reads each owner's
 * committed results under its own authored keys. The nearest result wins, even when it is
 * undefined. A missing result leaves the previous owner's value visible. Each
 * authored activation callback gets its own adapter, which calls it once with the activation
 * inputs and Angular's arguments and returns its result unchanged. A primary record with
 * remembered search keys also gets a private symbol entry. Primary resolvers and dynamic titles
 * run the restore gate first, even when only a descendant remembers a key. A static title is
 * forwarded as authored. An adapter that reads inputs from a snapshot of another record throws the
 * wiring error naming its own destination before any callback; one whose generated parent is
 * missing throws the ancestor error naming the parent. A page handle whose ActivatedRoute a reuse
 * strategy hands another record's snapshot throws the wiring error from data and title alike, and
 * reads its own values again once its snapshot is back. Hydration's seed chain, which starts with
 * the generated parent's record and no Angular root, gives both owners' params and the merged data.
 * A copy no extension's factory made is refused with a TypeError that names the extension copy
 * requirement. (SPEC §8 "Guard
 * adaptation", "Authored data" and "Check the exact record before parsing/callback invocation",
 * §7's wiring errors and "Handle values", §2 "Record stamp", §11 "Generated product" and the native record contract; ADR
 * 0001; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A of the
 * native records design and the resolver-name decision; and his decision of 2026-12-19 to check a
 * diagnostic's class, timing and relevant id or extension copy requirement, not its wording.)
 *
 * How the oracle knows: the model computes every expectation from the plan alone, as labels: which
 * destination, target, runtime, chain and contribution a reader must return, which keys a stamp
 * lists, what a path spells and which authored callback each slot reaches. The driver declares
 * real destinations and route copies, builds the record as generated code does, copies it the way
 * Angular does, and reads the stamps and the injected page handle's data. References become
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
 * navigation proof supplies. Compare stamp membership and resolver precedence. Neither stamp
 * order nor property enumeration order is judged. Only transferable primary chains supply
 * the seed reads (§7). The live and reuse reads include symbols and own undefined results.
 * Chains have at most three destinations of two segments, up to five resolver keys per owner. A
 * page's chain has one generated parent at most, with an optional native wrapper. A wrong snapshot
 * is drawn as another declaration's facts, no facts, or a native record in place of the generated
 * parent. A generated record at index 0 is drawn only as hydration's seed chain: snapshots Angular
 * delivers to adapters start with its own root route. How hydration builds and times its seed is
 * the hydration proofs'. Reuse and seed reads exercise the owner walk and resolver merge.
 * observeRecord, effectiveTitle and seededView remain outside mutation ownership. The lifecycle
 * suite checks inherited titles, and SSR checks hydration. Within the facts property only the
 * refusal to stamp a copy without an extension is checked for its subject as well as its class.
 */
import "@angular/compiler";
import { Location } from "@angular/common";
import {
  InjectionToken,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  type StaticProvider,
} from "@angular/core";
import {
  ActivatedRoute,
  RedirectCommand,
  Router,
  UrlSegment,
  UrlTree,
  convertToParamMap,
} from "@angular/router";
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import fc from "fast-check";
import { NEVER, Subject as Emitter } from "rxjs";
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
import { seededView } from "../_generated/src/handle.js";
import { injectGeneratedRoute, nativeOptions } from "../_generated/src/index.js";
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
  angularDevMode,
  at,
  contributionView,
  errorClass,
  fieldsOf,
  injectedLabel,
  isRecord,
  judged,
  messageOf,
  namesRecord,
  restoreAngularDevMode,
  staticWords,
  type Observe,
  type Subject,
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
  generated: { id: string; segments?: readonly string[] },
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
function makeFactory(
  labels: Labels,
  log: string[],
  round: InjectionToken<object>,
  subject: Subject,
): unknown {
  let members = 0;
  const input = subject.fixture((chain: unknown) => {
    members += 1;

    const member = { member: members };

    labels.name(member, `member#${members}`);
    log.push(`input ${contributionView(chain, labels).join(",")} ${injectedLabel(labels, round)}`);

    return { member };
  });

  return subject.call(() =>
    createRouteFactory({
      steps: [{ name: "extra", arity: { min: 1, max: 1 }, serverOnly: false }],
      input,
      handle: () => ({}),
    } as never),
  );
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
const copyKinds = ["spread", "inherit", "nest", "strings", "realign"] as const;
const refusals = [
  "none",
  "cloned destination",
  "cloned up",
  "route as destination",
  "ordinary copy",
  "copy below an extension",
  "plain authored route",
  "route over an extension",
  "callbacks without a copy",
] as const;
// The refusals that ask `extension` to stamp a copy no extension's factory made.
const extensionRefusals: readonly string[] = ["ordinary copy", "copy below an extension"];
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
  let up: FactsPlan["up"] = "none";

  if (h.up === "unrelated") {
    up = "unrelated";
  } else if (h.up === "top") {
    up = 0;
  } else if (h.up === "self") {
    up = last;
  } else if (h.up !== "none" && last > 0) {
    up = last - 1;
  }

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

/** A path token as Angular's local path spells it. */
function localSpelling(token: PathToken): string {
  if (token.kind === "static") {
    return token.text;
  }

  if (token.kind === "param") {
    return `:${token.name}`;
  }

  return "**";
}

/** A path token as the declaration spells it. */
function declaredSpelling(token: PathToken): string {
  if (token.kind === "static") {
    return token.word;
  }

  if (token.kind === "param") {
    return `$${token.name}`;
  }

  return `$${token.name}[]`;
}

/** The facts property's state for the record's `..` target. */
function upState(plan: FactsPlan): string {
  if (typeof plan.up !== "number") {
    return plan.up;
  }

  if (plan.up === plan.levels.length - 1) {
    return "self";
  }

  return "ancestor";
}

function localText(tokens: readonly PathToken[]): string {
  return tokens.map(localSpelling).join("/");
}

function factsModel(plan: FactsPlan): FactsExpected {
  const last = plan.levels.length - 1;
  const declared = plan.extension === "factory" || plan.extension === "contributed";
  let upLabel = `level${plan.up}`;

  if (plan.up === "none" || plan.up === "unrelated") {
    upLabel = plan.up;
  }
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
  let stamp: ExtensionView = "none";

  if (declared) {
    const entries = plan.extension === "contributed" ? ["extra:contribution"] : [];

    stamp = { runtime: "runtime", chain: "chain", entries, frozen: true };
  }
  let state: "record" | "other" | "none" = "record";
  let realigned = 0;
  const stages: { facts: FactsView; extension: ExtensionView }[] = [
    { facts: own, extension: stamp },
  ];

  for (const copy of plan.copies) {
    if (copy === "inherit" || copy === "nest" || copy === "strings") {
      state = "none";
    } else if (copy === "realign") {
      state = "other";
      realigned += 1;
    }

    if (state === "record") {
      stages.push({ facts: own, extension: stamp });
    } else if (state === "other") {
      stages.push({ facts: other(realigned), extension: "none" });
    } else {
      stages.push({ facts: "none", extension: "none" });
    }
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

  // §2 "Record stamp" refuses a copy no extension's factory made, ordinary or forwarded below one,
  // naming the extension copy it needs; its wording may change (§1). The other refusals are judged
  // by class.
  const unstamped = "threw TypeError: extension copy";

  let refusal = "threw TypeError";

  if (plan.refusal === "none") {
    refusal = "none";
  } else if (extensionRefusals.includes(plan.refusal)) {
    refusal = unstamped;
  }

  return {
    stamp: declared ? "accepted" : unstamped,
    stages,
    paths,
    refusal,
    states: factsStates(plan),
  };
}

function factsStates(plan: FactsPlan): readonly string[] {
  const states = new Set<string>([
    `up ${upState(plan)}`,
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

    if (copy === "spread" && plan.copies[index - 1] === "realign") {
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

/**
 * A stamp refusal as its class and whether it names its subject: the words "extension" and "copy"
 * or "copies", in any order and capitalization. The message itself stays out of the trace.
 */
function stampRefusal(thrown: unknown): string {
  const text = messageOf(thrown);

  if (/\bextension\b/i.test(text) && /\bcop(?:y|ies)\b/i.test(text)) {
    return `threw ${errorClass(thrown)}: extension copy`;
  }

  return `threw ${errorClass(thrown)} without the subject`;
}

async function driveFacts(plan: FactsPlan, observe: Observe, subject: Subject): Promise<void> {
  const labels = new Labels();
  const round = new InjectionToken<object>("round");
  const factory = makeFactory(labels, [], round, subject);
  const id = `records-${(declarations += 1)}`;
  const last = plan.levels.length - 1;
  const destinations: object[] = [];

  for (const [index, level] of plan.levels.entries()) {
    const path = level.tokens.map(declaredSpelling).join("/");
    const names = [
      ...new Set(level.tokens.flatMap((token) => (token.kind === "static" ? [] : [token.name]))),
    ];
    const facts = {
      ...(index > 0 ? { parent: destinations[index - 1] } : {}),
      ...(names.length > 0
        ? { params: Object.fromEntries(names.map((name) => [name, stringParam])) }
        : {}),
    };
    const destination = subject.call(() =>
      looseDestination(path, facts, {
        id: `${id}-${index}`,
        segments: level.segments ?? undefined,
      }),
    );

    labels.name(destination, `level${index}`);
    destinations.push(destination);
  }

  const leaf = destinations[last];
  const other = subject.call(() => looseDestination("other", {}, { id: `${id}-other` }));
  const unrelated = subject.call(() =>
    looseDestination("unrelated", {}, { id: `${id}-unrelated` }),
  );
  const contribution = { contribution: true };

  labels.name(other, "other");
  labels.name(unrelated, "unrelated");
  labels.name(contribution, "contribution");
  // The factory's runtime, as the declaration of another copy it made holds it.
  labels.name(
    subject.call(() => looseMetadata(looseRouteOf(factory, unrelated)).extension!.runtime),
    "runtime",
  );

  // Route copies, top down, as generation writes them.
  let parent: Stage | undefined;
  let leafStage: Stage | undefined;

  for (const [index, destination] of destinations.entries()) {
    const viaFactory =
      plan.extension === "factory" ||
      plan.extension === "contributed" ||
      (plan.extension === "below" && index < last);
    const above = parent;
    let copy = subject.call(() =>
      looseRouteOf(viaFactory ? factory : defineRoute, destination, above),
    );

    if (
      (plan.extension === "contributed" && index === last) ||
      (plan.extension === "below" && index === last - 1)
    ) {
      const contributed = copy;

      copy = subject.call(() => contributed.extra!(contribution));
    }

    parent = copy;
    leafStage = copy;
  }

  const declaration = subject.call(() => looseMetadata(leafStage).extension);

  if (declaration && (plan.extension === "factory" || plan.extension === "contributed")) {
    labels.name(declaration.chain, "chain");
  }

  let stamp: object = {};
  const stamped = subject.attempt(() => extension(leafStage as never));

  if ("value" in stamped) {
    stamp = stamped.value;
    observe("stamp", "accepted");
  } else {
    observe("stamp", stampRefusal(stamped.threw));
  }

  let up: unknown;

  if (plan.up === "unrelated") {
    up = unrelated;
  } else if (plan.up !== "none") {
    up = destinations[plan.up];
  }
  const config: Config = {
    path: subject.call(() => nativePath(leaf as never)),
    ...subject.call(() => record(leaf as never, up as never)),
    ...stamp,
  };
  const view = (value: object): { facts: FactsView; extension: ExtensionView } => {
    const facts = subject.call(() => recordFacts(value as never));
    const slot = subject.call(() => recordExtension(value as never));

    let factsView: FactsView = "none";

    if (facts !== undefined) {
      factsView = {
        destination: labels.of(facts.destination),
        up: facts.up === undefined ? "none" : labels.of(facts.up),
        hasUp: Object.hasOwn(facts, "up"),
        frozen: Object.isFrozen(facts),
        object: labels.of(facts, "facts"),
      };
    }

    let extensionView: ExtensionView = "none";

    if (slot !== undefined) {
      extensionView = {
        runtime: labels.of(slot.runtime),
        chain: labels.of(slot.chain),
        entries: contributionView(slot.chain, labels),
        frozen: Object.isFrozen(slot),
      };
    }

    return { facts: factsView, extension: extensionView };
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
      case "strings":
        // Preserve every enumerable string, without naming or comparing private symbols.
        current = Object.fromEntries(Object.entries(current));
        break;
      case "nest":
        current = { path: "", data: { ...current } };
        break;
      default: {
        const realigned = subject.call(() => record(other as never));

        current = { ...(Object.create(current) as object), ...realigned };
      }
    }

    stages.push(view(current));
  }

  observe("stages", stages);
  observe(
    "paths",
    destinations.map((destination) =>
      subject.call(() => [nativePath(destination as never), effectivePath(destination as never)]),
    ),
  );

  const refuse = (): unknown => {
    switch (plan.refusal) {
      case "cloned destination":
        return record({ ...leaf } as never);
      case "cloned up":
        return record(leaf as never, { ...destinations[0] } as never);
      case "route as destination":
        return record(looseDefineRoute("loose", {}) as never);
      case "plain authored route":
        return extension(looseDefineRoute("loose", {}) as never);
      case "ordinary copy":
        return extension(looseRouteOf(defineRoute, unrelated) as never);
      case "copy below an extension": {
        const above = looseDestination("above", {}, { id: `${id}-above` });
        const below = looseDestination("below", { parent: above }, { id: `${id}-below` });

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
    return;
  }

  const refused = subject.attempt(refuse);

  if ("value" in refused) {
    observe("refusal", "accepted");
  } else if (extensionRefusals.includes(plan.refusal)) {
    observe("refusal", stampRefusal(refused.threw));
  } else {
    observe("refusal", `threw ${errorClass(refused.threw)}`);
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
      "For every generated record and its shallow copies, the record facts name the declaration's destination and generation's `..` target (no up when there is none), frozen, the same object through any number of spreads; the extension stamp names the factory's runtime and the copy's own contribution chain, and only an extension factory's copy can be stamped; a prototype, a copy of string keys alone, a lookalike nested in another value, or a record realigned over an inherited one contributes nothing of the original. The local path spells the destination's local segments and the hoisted path its effective segments, in this build's text. Cloned, non-genuine or ordinary-route inputs are refused with a TypeError, and so is a route that isn't a route copy given to callbacks; a copy no extension's factory made, ordinary or forwarded below one, is refused with a TypeError that names the extension copy it needs.",
    authority:
      'SPEC §11 "Generated product" and the native record contract, §2 "Record stamp", §6 destinations; decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A of the native records design ("Missing, inherited and lookalike metadata contributes nothing"; "No public symbol name or representation is promised"); decision by Theophilos Matzavinos, 2026-12-19: the stamp refusal is checked for its class, timing and extension copy requirement, not its wording.',
    limits:
      "Which `..` target generation selects and which records it stamps are the generation checks'. At most three destinations of two segments and a catchall on the last; translated text covers static segments only. For a copy without an extension, the refusal must use the words extension and copy or copies, in any order and capitalization; its sentence isn't judged (§1, §2). Other refusals in this property, including an authored declaration passed as a copy, are judged by class.",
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
        name: "string keys alone carry neither the destination nor the extension",
        enters: ["copy strings", "extension contributed"],
        build: (h: FactsHistory): FactsHistory =>
          factsHistory(h, { extension: "contributed", copies: ["spread", "strings", "spread"] }),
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
  driver: judged(driveFacts, [angularDevMode]),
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
      name: "the extension stamp's refusal keeps its class but loses its subject",
      law,
      history: { constructed: "refused: ordinary copy" },
      corrupt: (trace) => replaceAt(trace, "refusal", () => "threw TypeError: Cannot stamp"),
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
  observe: Observe,
  subject: Subject,
): Promise<void> {
  const labels = new Labels();
  const factory = makeFactory(labels, [], new InjectionToken<object>("unused"), subject);
  const id = `options-${(declarations += 1)}`;
  const destination = subject.call(() => looseDestination("orders", {}, { id }));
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
  let stage = subject.call(() => looseRouteOf(plan.extension ? factory : defineRoute, destination));
  const view = (): (readonly [string, string])[] => {
    const options = subject.call(() => nativeOptions(stage as never));
    const declared = subject.call(() => looseMetadata(stage).config);

    // The declaration's stored values are the references the record must forward.
    for (const key of optionNames) {
      if (Object.hasOwn(declared, key) && typeof declared[key] === "object") {
        labels.name(declared[key], `declared ${key}`);
      }
    }

    if (!isRecord(options)) {
      return [["not a record", labels.of(options)]];
    }

    return Reflect.ownKeys(options)
      .map(String)
      .sort()
      .map((key) => {
        const value = options[key];
        // Primitive and function values match the declared value itself.
        const same = Object.hasOwn(declared, key) && declared[key] === value;

        if (same && (typeof value !== "object" || value === null)) {
          return [key, `declared ${key}`];
        }

        return [key, labels.of(value)];
      });
  };
  const stages = [view()];

  for (const step of plan.steps) {
    stage = subject.call(() => stage[step]!(values[step]));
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
  driver: judged(driveOptions, [angularDevMode]),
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
const keyNames = [
  "name",
  "2",
  "10",
  "constructor",
  "toString",
  "__restore",
  "one",
  "one again",
  "two",
] as const;
const keyOf: Record<(typeof keyNames)[number], PropertyKey> = {
  name: "name",
  2: "2",
  10: "10",
  constructor: "constructor",
  toString: "toString",
  __restore: "__restore",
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
// Parent and local declarations choose their maps independently. The same key can be
// committed by both owners, with distinct results, even across a native wrapper.
const resolverNames = fc.uniqueArray(fc.constantFrom(...keyNames), { maxLength: 5 });
const resultKinds = ["value", "undefined", "missing"] as const;
const resultKind = fc.constantFrom(...resultKinds);
const slotsDraw = fc.record({
  keys: fc.option(resolverNames, { nil: null }),
  title: fc.constantFrom("none", "static", "dynamic"),
  guards: fc.uniqueArray(fc.constantFrom("canActivate", "canActivateChild", "canMatch"), {
    maxLength: 3,
  }),
  counts: fc.record({
    canActivate: fc.integer({ min: 0, max: 3 }),
    canActivateChild: fc.integer({ min: 0, max: 3 }),
  }),
  kind: fc.constantFrom("ordinary", "remember", "outlet"),
  descendant: fc.constantFrom("none", "plain", "remember"),
  extension: fc.boolean(),
  added: fc.uniqueArray(fc.constantFrom(...additions), { maxLength: 4 }),
  // The first local key's committed result varies independently of its native adapter.
  firstResult: resultKind,
  copies: fc.array(fc.constantFrom("spread", "inherit"), { maxLength: 2 }),
  // Where the record sits: at the top, below a parent with a param, or with a native record between.
  ancestry: fc.constantFrom("top", "parent", "native between"),
  // The record's own path: static, a static word and a param, or a param alone.
  param: fc.constantFrom("none", "with static", "only"),
  // The restore gate's decision for this navigation, when storage is installed.
  storage: fc.constantFrom("none", "redirect", "pass"),
  parentResolvers: fc.uniqueArray(
    fc.record({
      key: fc.constantFrom(...keyNames),
      result: resultKind,
      adapter: fc.constantFrom("kept", "removed"),
    }),
    { selector: ({ key }) => key, maxLength: 5 },
  ),
});
type SlotsHistory = typeof slotsDraw extends fc.Arbitrary<infer H> ? H : never;

// Fixture domain at seededView, not a check of the transfer protocol. In this grammar
// defined results are ordinary objects with a single string property (§7 Hydrated pages).
function drawsSeed(plan: SlotsHistory): boolean {
  if (plan.ancestry === "top" || plan.kind === "outlet") {
    return false;
  }

  for (const { key, result } of plan.parentResolvers) {
    if (typeof keyOf[key] === "symbol" || result === "undefined") {
      return false;
    }
  }

  for (const key of plan.keys ?? []) {
    if (typeof keyOf[key] === "symbol" || plan.firstResult === "undefined") {
      return false;
    }
  }

  return true;
}

interface StampView {
  readonly keys: readonly string[];
  readonly frozen: boolean;
  readonly same?: boolean;
}

interface CallView {
  readonly outcome: string;
  readonly calls: readonly string[];
}

/**
 * An adapter invoked on a snapshot it doesn't belong to: its outcome and whether its error names the
 * expected record's whole id.
 */
interface MismatchView extends CallView {
  readonly namesRecord: boolean;
}

/** SPEC §8 excludes inherited keys. The lifecycle test also checks the shallow freeze. */
interface DataView {
  readonly entries: readonly string[];
  readonly nullPrototype: boolean;
  readonly frozen: boolean;
}

/** A page handle's data and title, or what reading each threw. */
interface HandleRead {
  readonly data: DataView | string;
  readonly title: string;
}

/** One page handle on a reused ActivatedRoute: its own snapshot, another record's, its own again. */
interface ReuseView {
  readonly before: HandleRead;
  readonly swapped: HandleRead;
  readonly restored: HandleRead;
}

/** What hydration's seed view reads from a chain of generated records alone, or what it threw. */
type SeedView =
  | {
      readonly params: readonly (readonly [string, unknown])[] | string;
      readonly data: DataView | string;
    }
  | { readonly threw: string };

interface SlotsExpected {
  readonly slots: readonly (readonly [string, number | string])[];
  readonly map: readonly string[] | "absent";
  readonly stamps: readonly StampView[];
  readonly data: DataView;
  readonly reuse: ReuseView;
  readonly seeded: SeedView | "page only";
  readonly title: string;
  readonly calls: Readonly<Record<string, CallView>>;
  readonly mismatched: Readonly<Record<string, Readonly<Record<string, MismatchView>>>>;
  readonly values: Readonly<Record<string, object>>;
  readonly inputs: readonly string[];
  readonly states: readonly string[];
}

/** The title slot as generated: absent, the authored string, or an adapter. */
function titleSlot(plan: SlotsHistory): string {
  if (plan.title === "none") {
    return "absent";
  }

  if (plan.title === "static") {
    return "authored";
  }

  return "adapter";
}

/** The inputs value an authored callback receives: its members, own params and search. */
function inputsValue(plan: SlotsHistory): object {
  const params: string[][] = [];

  if (plan.param !== "none") {
    params.push(["id", "i1"]);
  }

  if (plan.ancestry !== "top") {
    params.push(["s", "s1"]);
  }

  return {
    keys: plan.extension ? ["member", "params", "search"] : ["params", "search"],
    frozen: true,
    params,
    search: plan.kind === "outlet" ? [] : [["t", "x"]],
  };
}

/** The page's declared path for its param draw. */
function pagePath(param: SlotsHistory["param"]): string {
  if (param === "none") {
    return "orders";
  }

  if (param === "only") {
    return "$id";
  }

  return "orders/$id";
}

/** The page's own URL segments for its param draw. */
function pageUrl(param: SlotsHistory["param"]): string[] {
  if (param === "none") {
    return ["orders"];
  }

  if (param === "only") {
    return ["i1"];
  }

  return ["orders", "i1"];
}

function slotsModel(plan: SlotsHistory): SlotsExpected {
  const hasRestoreEntry = plan.kind === "remember";
  const gated = hasRestoreEntry || (plan.kind === "ordinary" && plan.descendant === "remember");
  const authored = (plan.keys ?? []).map((key) => `key ${key}`).sort();
  const slots: [string, number | string][] = [];

  for (const guard of ["canActivate", "canActivateChild"] as const) {
    if (plan.guards.includes(guard)) {
      slots.push([guard, plan.counts[guard]]);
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

  if (plan.keys !== null || hasRestoreEntry) {
    slots.push(["resolve", "map"]);
  }

  if (plan.title !== "none") {
    slots.push(["title", plan.title === "static" ? "string" : "function"]);
  }

  let map: SlotsExpected["map"] = "absent";

  if (plan.keys !== null || hasRestoreEntry) {
    const entries = [...authored];

    if (hasRestoreEntry) {
      entries.push("restore entry");
    }

    map = entries.sort();
  }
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

  // Only an authored key with its own result contributes to a handle (§8). The stamp
  // is unchanged in all three cases. A missing result and an own undefined differ.
  const first = plan.keys?.[0];
  // Ask for the closest committed result of each declared name, without walking snapshots.
  const parents = new Map<(typeof keyNames)[number], string>();

  if (plan.ancestry !== "top") {
    for (const { key, result } of plan.parentResolvers) {
      if (result === "value") {
        parents.set(key, `parent ${key}`);
      } else if (result === "undefined") {
        parents.set(key, "undefined");
      }
    }
  }

  const data: string[] = [];

  for (const key of new Set([...parents.keys(), ...(plan.keys ?? [])])) {
    const localMissing = key === first && plan.firstResult === "missing";
    const localUndefined = key === first && plan.firstResult === "undefined";
    let value = parents.get(key);

    if (localUndefined) {
      value = "undefined";
    } else if (plan.keys?.includes(key) && !localMissing) {
      value = `key ${key}`;
    }

    if (value !== undefined) {
      data.push(`key ${key} = ${value}`);
    }
  }

  // Invocations: authored callbacks run unless the restore gate decides first: without storage
  // it throws, with a decided redirect it returns it, with a decided pass the callback runs.
  const calls: Record<string, CallView> = {};
  let gate: CallView | undefined;

  if (gated && plan.storage === "none") {
    gate = { outcome: "threw Error", calls: [] };
  } else if (gated && plan.storage === "redirect") {
    gate = { outcome: "restore redirect", calls: [] };
  }
  const call = (name: string): string => `${name} inputs#1 injected [true,true]`;
  let invoked = false;
  const authoredCall = (slot: string, result: string, name: string): void => {
    calls[slot] = { outcome: result, calls: [call(name)] };
    invoked = true;
  };

  if (plan.guards.includes("canActivate")) {
    for (let i = 0; i < plan.counts.canActivate; i += 1) {
      authoredCall(`canActivate ${i}`, `activated ${i}`, `activate ${i}`);
    }
  }

  if (plan.guards.includes("canActivateChild")) {
    for (let i = 0; i < plan.counts.canActivateChild; i += 1) {
      authoredCall(`canActivateChild ${i}`, `child activated ${i}`, `child ${i}`);
      authoredCall(`canActivateChild grandchild ${i}`, `child activated ${i}`, `child ${i}`);
      calls[`canActivateChild orphan ${i}`] = { outcome: "threw Error", calls: [] };
    }
  }

  for (const key of plan.keys ?? []) {
    if (gate) {
      calls[`resolve key ${key}`] = gate;
    } else {
      authoredCall(`resolve key ${key}`, `resolved ${key}`, `resolver ${key}`);
    }
  }

  if (hasRestoreEntry) {
    calls["resolve restore entry"] = gate ?? { outcome: "boolean:true", calls: [] };
  }

  if (plan.title === "dynamic") {
    if (gate) {
      calls.title = gate;
    } else {
      authoredCall("title", "string:Order details", "title");
    }
  }

  // §7 "Input ownership and errors", §8 "Check the exact record before parsing/callback
  // invocation": on a snapshot whose record carries another declaration's facts, or none, every
  // adapter that reads inputs fails with the wiring error naming its own destination; with no
  // generated record left for its parent, with the ancestor error naming the parent. Neither
  // calls the callback, and the restore entry, which reads no inputs, isn't among them.
  const mismatched: Record<string, Record<string, MismatchView>> = {};
  const variants = [
    "foreign facts",
    "no facts",
    ...(plan.ancestry === "top" ? [] : ["no generated parent"]),
  ];

  for (const variant of variants) {
    const refused: MismatchView = { outcome: "threw Error", namesRecord: true, calls: [] };
    const views: Record<string, MismatchView> = {};

    if (plan.guards.includes("canActivate")) {
      for (let i = 0; i < plan.counts.canActivate; i += 1) {
        views[`canActivate ${i}`] = refused;
      }
    }

    for (const key of plan.keys ?? []) {
      views[`resolve key ${key}`] = refused;
    }

    if (plan.title === "dynamic") {
      views.title = refused;
    }

    mismatched[variant] = views;
  }

  // §7 "Handle values": a page handle reads its own record's snapshot, the nearest declared title
  // included, and throws the wiring error naming its own destination while a reuse strategy has
  // handed that ActivatedRoute another record's snapshot; restored, it reads the same again.
  const titles = {
    none: "undefined",
    static: "string:Orders",
    dynamic: "string:Order details",
  };
  const page = {
    data: { entries: data.sort(), nullPrototype: true, frozen: true },
    title: titles[plan.title],
  };
  const refusal = "threw Error naming the destination";
  // Hydration's seed chain holds the generated records alone, the parent first, at index 0. Its
  // view reads both owners' params and the same merged data.
  let seeded: SeedView | "page only" = "page only";

  if (drawsSeed(plan)) {
    const params: [string, string][] = [];

    if (plan.param !== "none") {
      params.push(["id", "i1"]);
    }

    params.push(["s", "s1"]);
    seeded = { params, data: page.data };
  }

  return {
    slots,
    map,
    stamps,
    data: page.data,
    reuse: { before: page, swapped: { data: refusal, title: refusal }, restored: page },
    seeded,
    mismatched,
    title: titleSlot(plan),
    calls,
    values: invoked ? { "inputs#1": inputsValue(plan) } : {},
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

  if (drawsSeed(plan)) {
    states.add("seeded parent at index 0");
    if (plan.parentResolvers.some(({ result }) => result === "value") && keys.length) {
      states.add("seed with parent and local resolvers");
    }
  }

  if (plan.ancestry !== "top") {
    for (const { key, result, adapter } of plan.parentResolvers) {
      const shared = keys.includes(key);
      let local = "value";

      if (!shared) {
        local = "absent";
        states.add(`parent adapter ${adapter}, result ${result}`);
      } else if (key === keys[0]) {
        local = plan.firstResult;
      }

      if (result !== "value") {
        states.add(`parent ${result}, local ${local}`);
        if (plan.ancestry === "native between") {
          states.add(`wrapped parent ${result}, local ${local}`);
        }
      } else if (!shared) {
        states.add("parent-only result");
      } else if (local === "value") {
        states.add("nearer result wins");
      } else {
        states.add(`shared key, local ${local}`);
      }
    }
  }

  if (plan.param !== "none") {
    states.add(plan.param === "only" ? "param-only path" : "local param");
  }

  if (plan.kind === "remember" && (plan.keys !== null || plan.title === "dynamic")) {
    states.add(`gated with storage ${plan.storage}`);
  }

  if (plan.kind === "ordinary" && keys.length > 0 && plan.title === "dynamic") {
    if (plan.descendant === "remember") {
      states.add(`ordinary ancestor with storage ${plan.storage}`);
    } else if (plan.descendant === "plain" && plan.storage === "redirect") {
      states.add("ordinary child does not gate");
    }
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
    if (guard !== "canMatch") {
      states.add(`${guard} length ${plan.counts[guard]}`);
    }
  }

  if (
    plan.extension &&
    plan.guards.some((guard) => guard !== "canMatch" && plan.counts[guard] > 0)
  ) {
    states.add("extension inputs");
  }

  if (keys.length) {
    if (plan.added.includes("authored removed")) {
      states.add(`removed result ${plan.firstResult}`);
    } else {
      states.add(`kept result ${plan.firstResult}`);
    }
  }

  for (const addition of plan.added) {
    states.add(`added ${addition}`);
  }

  if (plan.copies.includes("inherit")) {
    states.add("inherited copy");

    if (keys.length > 0) {
      states.add("inherited copy of authored keys");
    }
  }

  const readsInputs =
    (plan.guards.includes("canActivate") && plan.counts.canActivate > 0) ||
    keys.length > 0 ||
    plan.title === "dynamic";

  if (readsInputs) {
    states.add("adapters refuse another record's snapshot");

    if (plan.ancestry !== "top") {
      states.add("adapters refuse a missing generated parent");
    }
  }

  if (plan.copies.includes("spread")) {
    states.add("spread copy");
  }

  return [...states];
}

/**
 * What an authored callback's inputs hold: own keys, each param and search value, freezing. Any
 * value production passes is described, so a wrong one is an observation rather than a throw.
 */
function inputsView(value: unknown): object {
  const isMap = (map: unknown): map is Record<string, unknown> =>
    map !== null && typeof map === "object";
  const entries = (map: unknown) =>
    isMap(map)
      ? Object.keys(map)
          .sort()
          .map((key) => [key, map[key]])
      : String(map);

  if (!isMap(value)) {
    return { notAnObject: String(value) };
  }

  return {
    keys: Object.keys(value).sort(),
    frozen: Object.isFrozen(value),
    params: entries(value.params),
    search: entries(value.search),
  };
}

async function driveSlots(plan: SlotsHistory, observe: Observe, subject: Subject): Promise<void> {
  const labels = new Labels();
  const inputs: string[] = [];
  const round = new InjectionToken<object>("round");
  const factory = makeFactory(labels, inputs, round, subject);
  const id = `slots-${(declarations += 1)}`;
  // The page's own facts: a remembered search key, a named outlet, or neither.
  const factsOf = () => {
    if (plan.kind === "remember") {
      return { search: { q: subject.call(() => remembered(stringParam as never, `${id}-q`)) } };
    }

    if (plan.kind === "outlet") {
      return { outlet: "detail" };
    }

    return {};
  };
  const facts = factsOf();
  const parentDestination =
    plan.ancestry === "top"
      ? undefined
      : subject.call(() =>
          looseDestination("shop/$s", { params: { s: stringParam } }, { id: `${id}-shop` }),
        );
  const destinationFacts = {
    ...facts,
    ...(parentDestination ? { parent: parentDestination } : {}),
    ...(plan.param !== "none" ? { params: { id: stringParam } } : {}),
    ...(plan.kind === "outlet"
      ? {}
      : { search: { ...(facts as { search?: object }).search, t: stringParam } }),
  };
  const destination = subject.call(() =>
    looseDestination(pagePath(plan.param), destinationFacts, { id }),
  );
  const calls: Record<string, CallView> = {};
  const values: Record<string, unknown> = {};
  let log: string[] = [];
  let snapshot: Record<string, unknown> = {};
  let state: Record<string, unknown> = {};
  let child: Record<string, unknown> = {};
  const injected = { injected: true };

  labels.name(injected, "injected");

  const authored = (name: string, result: unknown, isChild = false) =>
    subject.fixture((value: unknown, first: unknown, second: unknown): unknown => {
      const label = labels.of(value, "inputs");

      values[label] ??= inputsView(value);
      log.push(
        `${name} ${label} ${injectedLabel(labels, round)} [${first === (isChild ? child : snapshot)},${second === state}]`,
      );

      return result;
    });
  const token = (name: string): object => {
    const value = { result: name };

    labels.name(value, name);

    return value;
  };
  const make = plan.extension ? factory : defineRoute;
  let parentCopy: Stage | undefined;

  if (parentDestination) {
    const parent = subject.call(() => looseRouteOf(make, parentDestination));
    parentCopy = parent;

    if (plan.parentResolvers.length) {
      const resolvers: Record<PropertyKey, unknown> = {};

      for (const { key, result } of plan.parentResolvers) {
        if (result === "undefined") {
          resolvers[keyOf[key]] = () => undefined;
        } else {
          resolvers[keyOf[key]] = () => token(`parent ${key}`);
        }
      }

      parentCopy = subject.call(() => parent.resolve!(resolvers));
    }
  }

  let stage = subject.call(() => looseRouteOf(make, destination, parentCopy));

  for (const guard of plan.guards) {
    if (guard === "canMatch") {
      stage = subject.call(() => stage[guard]!([() => true]));
      continue;
    }
    const handlers = Array.from({ length: plan.counts[guard] }, (_, i) =>
      guard === "canActivate"
        ? authored(`activate ${i}`, token(`activated ${i}`))
        : authored(`child ${i}`, token(`child activated ${i}`), true),
    );
    stage = subject.call(() => stage[guard]!(handlers));
  }

  if (plan.keys !== null) {
    const map: Record<PropertyKey, unknown> = {};

    for (const key of plan.keys) {
      map[keyOf[key]] = authored(`resolver ${key}`, token(`resolved ${key}`));
    }

    stage = subject.call(() => stage.resolve!(map));
  }

  const resolvedTitle = "Order details";
  const titleFn = authored("title", resolvedTitle);
  let committedTitle: string | undefined;

  if (plan.title === "static") {
    committedTitle = "Orders";
    stage = subject.call(() => stage.title!(committedTitle));
  } else if (plan.title === "dynamic") {
    committedTitle = resolvedTitle;
    stage = subject.call(() => stage.title!(titleFn));
  }

  const keyLabel = (key: PropertyKey): string => {
    const name = keyNames.find((candidate) => keyOf[candidate] === key);

    if (name !== undefined) {
      return `key ${name}`;
    }
    return typeof key === "symbol" ? "restore entry" : `unexpected string ${String(key)}`;
  };
  const base = subject.call(() => callbacks(stage as never)) as Record<string, unknown>;

  observe(
    "slots",
    Object.keys(base)
      .sort()
      .map((slot) => {
        const value = base[slot];

        if (Array.isArray(value)) {
          return [slot, value.length];
        }

        if (slot === "resolve") {
          return [slot, "map"];
        }

        return [slot, typeof value];
      }),
  );

  const map = base.resolve as Record<PropertyKey, (...args: unknown[]) => unknown> | undefined;
  const mapKeys = map === undefined ? [] : Reflect.ownKeys(map);
  // The adapters as generated, before Angular writes into the shared map.
  const adapters = mapKeys.map((key) => [key, map![key]] as const);

  observe("map", map === undefined ? "absent" : mapKeys.map(keyLabel).sort());
  const titleView = (): string => {
    if (base.title === undefined) {
      return "absent";
    }

    if (base.title === "Orders") {
      return "authored";
    }

    if (base.title === titleFn) {
      return "the authored function";
    }

    if (typeof base.title === "function") {
      return "adapter";
    }

    return "other";
  };

  observe("title", titleView());

  // The record as generated, then Angular's copies; Angular may then write into the shared map.
  const config: Config = {
    path: "orders",
    ...subject.call(() => record(destination as never)),
    ...base,
  };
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

  const recordStamp = subject.call(() => resolverKeys(config as never));

  observe(
    "stamps",
    copies.map((copy): StampView => {
      const keys: unknown = subject.call(() => resolverKeys(copy as never));

      if (!Array.isArray(keys)) {
        return { keys: [`not a list: ${labels.of(keys)}`], frozen: Object.isFrozen(keys) };
      }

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
    data: {},
  });
  const root = node(null, []);
  const path: Record<string, unknown>[] = [root];

  if (parentDestination && parentCopy) {
    // Stamp the actual parent callbacks before adding an unrelated native entry. The
    // parent's committed data lives on that snapshot alone, separate from the leaf.
    const parentRecord: Config = {
      path: "shop/:s",
      ...subject.call(() => record(parentDestination as never)),
      ...subject.call(() => callbacks(parentCopy as never)),
    };
    const parentNode = node(parentRecord, ["shop", "s1"]);
    const results: Config = { unrelated: token("parent native") };
    const native = (parentRecord.resolve ??= {}) as Config;

    native.unrelated = () => "unrelated";
    for (const { key, result, adapter } of plan.parentResolvers) {
      const name = keyOf[key];

      if (adapter === "removed") {
        delete native[name];
      }

      if (result === "undefined") {
        results[name] = undefined;
      } else if (result === "value") {
        results[name] = token(`parent ${key}`);
      }
    }

    parentNode.data = results;
    path.push(parentNode);
  }

  if (plan.ancestry === "native between") {
    path.push(node({ path: "" }, []));
  }

  const ownUrl = pageUrl(plan.param);
  const outlet = plan.kind === "outlet" ? "detail" : "primary";

  snapshot = node(config, ownUrl, outlet);

  const holder = path.at(-1)!;

  for (const [index, parentNode] of path.slice(0, -1).entries()) {
    parentNode.children = [path[index + 1]];
  }

  holder.children = [snapshot];

  if (plan.kind === "outlet") {
    const primaryRecord = subject.call(() =>
      record(
        looseDestination(
          "primary",
          { search: { q: remembered(stringParam as never, `${id}-p`) } },
          { id: `${id}-primary` },
        ) as never,
      ),
    );

    holder.children = [node({ path: "primary", ...primaryRecord }, ["primary"]), snapshot];
  } else if (plan.descendant !== "none") {
    const nextRecord = subject.call(() =>
      record(
        looseDestination(
          "next",
          {
            parent: destination,
            ...(plan.descendant === "remember"
              ? { search: { x: remembered(stringParam as never, `${id}-x`) } }
              : {}),
          },
          { id: `${id}-next` },
        ) as never,
      ),
    );
    const leaf = node({ path: "next", ...nextRecord }, ["next"]);
    leaf.pathFromRoot = [...path, snapshot, leaf];
    snapshot.children = [leaf];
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
  const storage: StaticProvider[] = [];

  if (plan.storage !== "none") {
    const result = plan.storage === "redirect" ? restoreRedirect : true;

    storage.push(
      { provide: SEARCH_STORE, useValue: { decided: { id: 7, result } } },
      { provide: Router, useValue: { currentNavigation: () => ({ id: 7 }) } },
    );
  }
  const injector = Injector.create({
    providers: [{ provide: round, useValue: injected }, ...storage],
  });
  const invoke = (slot: string, run: () => unknown): void => {
    log = [];

    const result = subject.attempt(() => runInInjectionContext(injector, run));
    const outcome =
      "threw" in result ? `threw ${errorClass(result.threw)}` : labels.of(result.value);

    calls[slot] = { outcome, calls: log };
  };
  const guards = base as Record<string, ((...args: unknown[]) => unknown)[] | undefined>;

  try {
    for (const [i, adapter] of (guards.canActivate ?? []).entries()) {
      invoke(`canActivate ${i}`, () => adapter(snapshot, state));
    }

    for (const [i, adapter] of (guards.canActivateChild ?? []).entries()) {
      child = direct;
      invoke(`canActivateChild ${i}`, () => adapter(child, state));
      child = grandchild;
      invoke(`canActivateChild grandchild ${i}`, () => adapter(child, state));
      child = orphan;
      invoke(`canActivateChild orphan ${i}`, () => adapter(child, state));
    }

    for (const [key, adapter] of adapters) {
      invoke(`resolve ${keyLabel(key)}`, () => adapter(snapshot, state));
    }

    if (typeof base.title === "function") {
      invoke("title", () => (base.title as (...args: unknown[]) => unknown)(snapshot, state));
    }
  } finally {
    injector.destroy();
  }

  // Separately supply a committed snapshot, independent of the restore decision above.
  // Include native entries, even a title or a private symbol. At either owner a
  // result may be missing despite a current adapter or present after its removal.
  const committed: Record<PropertyKey, unknown> = { staticData: token("static") };

  for (const key of Reflect.ownKeys(config.resolve ?? {})) {
    committed[key] = token("native");
  }

  for (const key of plan.keys ?? []) {
    committed[keyOf[key]] = token(`key ${key}`);
  }

  if (plan.keys?.length) {
    const first = keyOf[plan.keys[0]];

    if (plan.firstResult === "missing") {
      delete committed[first];
    } else if (plan.firstResult === "undefined") {
      committed[first] = undefined;
    }
  }

  snapshot.data = committed;
  snapshot.title = committedTitle;

  const dataView = (data: unknown): DataView | string => {
    if (!isRecord(data)) {
      return `not a record: ${labels.of(data)}`;
    }

    const entries = Reflect.ownKeys(data)
      .map((key) => `${keyLabel(key)} = ${labels.of(data[key])}`)
      .sort();

    return {
      entries,
      nullPrototype: Object.getPrototypeOf(data) === null,
      frozen: Object.isFrozen(data),
    };
  };
  const activated = {
    snapshot,
    queryParams: NEVER,
    fragment: NEVER,
    params: NEVER,
    url: NEVER,
    data: NEVER,
  };
  const page = Injector.create({
    providers: [
      { provide: ActivatedRoute, useValue: activated },
      { provide: Router, useValue: { events: NEVER } },
      { provide: Location, useValue: {} },
      { provide: PLATFORM_ID, useValue: "server" },
    ],
  });

  try {
    const data: Readonly<Record<PropertyKey, unknown>> = subject.call(() =>
      runInInjectionContext(page, () => injectGeneratedRoute(stage as never)).data(),
    );

    observe("data", dataView(data));
  } finally {
    page.destroy();
  }

  // The same adapters on snapshots they don't belong to, apart from the ordinary ones above and
  // the page's read: a record carrying another declaration's facts, one carrying none, and,
  // below a parent, Angular's root and a native record where the generated parent belongs. A
  // store whose gate lets this navigation pass keeps the restore from deciding first.
  const unrelatedRecord = subject.call(() =>
    record(looseDestination("unrelated", {}, { id: `${id}-unrelated` }) as never),
  );
  const foreign = node({ path: "orders", ...unrelatedRecord, ...base }, ownUrl, outlet);
  const factless = node({ path: "orders", ...base }, ownUrl, outlet);
  const variants: [string, Record<string, unknown>][] = [
    ["foreign facts", foreign],
    ["no facts", factless],
  ];

  foreign.pathFromRoot = [...path, foreign];
  factless.pathFromRoot = [...path, factless];

  if (parentDestination) {
    const nativeRoot = node(null, []);
    const wrapper = node({ path: "" }, []);
    const orphaned = node(config, ownUrl, outlet);

    orphaned.pathFromRoot = [nativeRoot, wrapper, orphaned];
    variants.push(["no generated parent", orphaned]);
  }

  // A handle's wiring error names the page's own destination by its whole id (§7), in any wording.
  // Fixture ids differ between runs, so a failure's message never enters the trace.
  const failure = (thrown: unknown): string => {
    if (namesRecord(thrown, id)) {
      return `threw ${errorClass(thrown)} naming the destination`;
    }

    if (namesRecord(thrown, `${id}-shop`)) {
      return `threw ${errorClass(thrown)} naming the parent`;
    }

    return `threw ${errorClass(thrown)} naming neither`;
  };
  const read = (handle: unknown): HandleRead => {
    const fields = fieldsOf(handle) as { data?: () => unknown; title?: () => unknown };
    const data = subject.attempt(() => fields.data!());
    const title = subject.attempt(() => fields.title!());

    return {
      data: "threw" in data ? failure(data.threw) : dataView(data.value),
      title: "threw" in title ? failure(title.threw) : labels.of(title.value),
    };
  };

  // §7 "Handle values": a page handle follows its ActivatedRoute, and a reuse strategy can hand
  // that same ActivatedRoute another generated record's snapshot. Angular replaces the snapshot,
  // then emits; the handle is read on its own snapshot, on the other one, and on its own again.
  const otherConfig = { ...config, ...unrelatedRecord, title: "Other orders" };
  const other = node(otherConfig, ownUrl, outlet);
  const otherData: Record<PropertyKey, unknown> = {};

  for (const key of Reflect.ownKeys(committed)) {
    otherData[key] = token("other result");
  }

  other.data = otherData;
  other.title = otherConfig.title;
  other.pathFromRoot = [...path, other];

  const emissions = new Emitter<void>();
  const reused: Record<string, unknown> = {
    snapshot,
    queryParams: NEVER,
    fragment: NEVER,
    params: NEVER,
    url: NEVER,
    data: emissions,
  };
  const reusedPage = Injector.create({
    providers: [
      { provide: ActivatedRoute, useValue: reused },
      { provide: Router, useValue: { events: NEVER } },
      { provide: Location, useValue: {} },
      { provide: PLATFORM_ID, useValue: "server" },
    ],
  });

  try {
    const handle: unknown = subject.call(() =>
      runInInjectionContext(reusedPage, () => injectGeneratedRoute(stage as never)),
    );
    const before = read(handle);

    reused.snapshot = other;
    emissions.next();

    const swapped = read(handle);

    reused.snapshot = snapshot;
    emissions.next();
    observe("reuse", { before, swapped, restored: read(handle) });
  } finally {
    reusedPage.destroy();
  }

  // Hydration's seed chain: plain snapshots of the generated records alone, so the parent's record
  // comes first, at index 0, with no Angular root above it. Its view parses and merges as a page.
  let seeded: SeedView | "page only" = "page only";

  if (drawsSeed(plan)) {
    // The seed carries only own, authored results. Angular's other entries stay on the page.
    const seedData = (names: readonly (typeof keyNames)[number][], values: Config) => {
      const result: Config = {};

      for (const name of names) {
        const key = keyOf[name];

        if (Object.hasOwn(values, key)) {
          result[key] = values[key];
        }
      }

      return result;
    };
    const parentNode = path[1]!;
    const parentKeys = plan.parentResolvers.map(({ key }) => key);
    const seedParent: Record<string, unknown> = {
      routeConfig: parentNode.routeConfig,
      url: parentNode.url,
      queryParamMap: query,
      data: seedData(parentKeys, fieldsOf(parentNode.data)),
      title: undefined,
    };
    const seedLeaf: Record<string, unknown> = {
      routeConfig: config,
      url: snapshot.url,
      queryParamMap: query,
      data: seedData(plan.keys ?? [], committed),
      title: snapshot.title,
    };

    seedParent.pathFromRoot = [seedParent];
    seedLeaf.pathFromRoot = [seedParent, seedLeaf];

    const view = subject.attempt(() => seededView(destination as never, seedLeaf as never));

    if ("threw" in view) {
      seeded = { threw: failure(view.threw) };
    } else {
      const fields = fieldsOf(view.value) as { params?: () => unknown; data?: () => unknown };
      const params = subject.attempt(() => fields.params!());
      const data = subject.attempt(() => fields.data!());

      let pairs: string | (readonly [string, unknown])[];

      if ("threw" in params) {
        pairs = failure(params.threw);
      } else {
        const value = params.value;

        if (isRecord(value)) {
          pairs = Object.keys(value)
            .sort()
            .map((key) => [key, value[key]] as const);
        } else {
          pairs = `not a record: ${labels.of(value)}`;
        }
      }

      seeded = {
        params: pairs,
        data: "threw" in data ? failure(data.threw) : dataView(data.value),
      };
    }
  }

  observe("seeded", seeded);

  const passing = Injector.create({
    providers: [
      { provide: round, useValue: injected },
      { provide: SEARCH_STORE, useValue: { decided: { id: 7, result: true } } },
      { provide: Router, useValue: { currentNavigation: () => ({ id: 7 }) } },
    ],
  });
  const mismatched: Record<string, Record<string, MismatchView>> = {};

  try {
    for (const [variant, wrong] of variants) {
      // The ancestor error names the missing parent; the wiring error, the adapter's destination.
      const expected = variant === "no generated parent" ? `${id}-shop` : id;
      const views: Record<string, MismatchView> = {};
      const refuse = (slot: string, run: () => unknown): void => {
        log = [];

        const result = subject.attempt(() => runInInjectionContext(passing, run));

        if ("threw" in result) {
          views[slot] = {
            outcome: `threw ${errorClass(result.threw)}`,
            namesRecord: namesRecord(result.threw, expected),
            calls: log,
          };
        } else {
          views[slot] = { outcome: labels.of(result.value), namesRecord: false, calls: log };
        }
      };

      for (const [i, adapter] of (guards.canActivate ?? []).entries()) {
        refuse(`canActivate ${i}`, () => adapter(wrong, state));
      }

      for (const [key, adapter] of adapters) {
        if (keyLabel(key) !== "restore entry") {
          refuse(`resolve ${keyLabel(key)}`, () => adapter(wrong, state));
        }
      }

      if (typeof base.title === "function") {
        refuse("title", () => (base.title as (...args: unknown[]) => unknown)(wrong, state));
      }

      mismatched[variant] = views;
    }
  } finally {
    passing.destroy();
  }

  observe("mismatched", mismatched);
  observe("values", values);
  observe("calls", calls);
  observe("inputs", inputs);
}

const slotsHistory = (h: SlotsHistory, overrides: Partial<SlotsHistory>): SlotsHistory => ({
  ...h,
  keys: ["name", "2", "constructor", "one", "one again"],
  parentResolvers: [],
  title: "dynamic",
  guards: ["canActivate"],
  counts: { canActivate: 1, canActivateChild: 1 },
  kind: "ordinary",
  descendant: "none",
  extension: false,
  added: [],
  firstResult: "value",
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
      "For every route copy, the record's resolver stamp lists exactly the authored resolver keys (numeric-looking and inherited-looking names and distinct symbols with one description included), frozen and the same list through spreads; an inherited record has none; entries Angular adds to or removes from the native map never change it or which authored results a page handle reads. For each key the nearest owner with its own committed result supplies the value, including undefined, across native wrappers. The native map holds one adapter per authored key. A primary record with remembered keys also gets one private symbol entry for restore. No other record gets that entry. The activation arrays preserve length and order. Each authored activation callback is called once by its own adapter with the activation inputs and Angular's arguments, in Angular's injection context, and its result comes back unchanged; the activation inputs hold the record's and its ancestors' path params and its effective search, skipping native records between; canActivateChild finds its declaring ancestor, however deep, or throws; the private entry, primary resolvers and dynamic titles run the restore gate first, even when only a descendant remembers a key. When the gate redirects or throws for missing storage, no authored resolver or title runs; a named-outlet record is never gated; a static title is forwarded as authored. Every input-reading adapter given a snapshot of another record throws the wiring error naming its own destination before its callback, and one without its generated parent throws the ancestor error naming the parent. A page handle whose reused ActivatedRoute holds another record's snapshot throws the wiring error from data and from title, and reads its own values again once restored. Hydration's seed chain, its generated parent at index 0 with no Angular root, reads both owners' params and the merged data.",
    authority:
      'SPEC §8 "Guard adaptation" and "Authored data" (handles read the authored keys; Angular\'s title entry is not data), §7 remembered search and provideSearchStorage, §7 wiring identity and ancestor errors and "Handle values", §8 checking the exact record before parsing or callback invocation, ADR 0001 (restore in the resolve phase); decision by Theophilos Matzavinos (GitHub theo-matzavinos), 2026-12-17: rule A and the resolver-name decision (the own key `__proto__` is refused upstream); decision by Theophilos Matzavinos, 2026-12-19: these tests check the class, timing and relevant id of a diagnostic, not its wording.',
    limits:
      "How restoring decides is the lifecycle and navigation proofs'; here a controlled store and router supply a gate that already decided. Key order in a stamp and enumeration order in merged data are not judged. Seed reads use only transferable primary chains (§7). The matching slot's adapters are the matching-guard oracle's; here only its presence and length are. The wiring and ancestor checks look for the destination's or the missing parent's whole id in the diagnostic, so a longer id that starts with it doesn't count, and allow any wording (§1, §7). A wrong snapshot is drawn as another declaration's facts, none, or a native record in place of the generated parent. A generated record at index 0 is drawn only as hydration's seed chain, since snapshots Angular delivers start with its own root route; hydration's seed protocol and timing are the hydration proofs'. The reused handle's notification is one emission after the snapshot is replaced, as Angular activates. Reuse and seed histories reach the owner walk and resolver merge. Mutation checks here leave observeRecord, effectiveTitle and seededView unowned. The lifecycle suite exercises title inheritance and the SSR suite exercises seed hydration. At most five authored resolver keys per owner, one generated parent and an optional native wrapper, three guards per activation slot and one primary descendant.",
  },
  owns: [
    "_generated/src/callbacks.ts#callbacks",
    "_generated/src/record.ts#resolverStamp",
    "_generated/src/record.ts#resolverKeys",
    "_generated/src/handle.ts#effectiveData",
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
      ...[0, 1, 2, 3].flatMap((n) => [`canActivate length ${n}`, `canActivateChild length ${n}`]),
      "ordinary ancestor with storage none",
      "ordinary ancestor with storage redirect",
      "ordinary ancestor with storage pass",
      "ordinary child does not gate",
      "extension inputs",
      ...additions.map((addition) => `added ${addition}`),
      "removed result value",
      "removed result missing",
      "removed result undefined",
      ...resultKinds.flatMap((result) => [
        `kept result ${result}`,
        `parent adapter kept, result ${result}`,
        `parent adapter removed, result ${result}`,
      ]),
      "inherited copy",
      "inherited copy of authored keys",
      "spread copy",
      "adapters refuse another record's snapshot",
      "adapters refuse a missing generated parent",
      "parent-only result",
      "nearer result wins",
      "shared key, local missing",
      "shared key, local undefined",
      ...["undefined", "missing"].flatMap((parent) =>
        ["absent", "value", "missing", "undefined"].flatMap((local) => [
          `parent ${parent}, local ${local}`,
          `wrapped parent ${parent}, local ${local}`,
        ]),
      ),
      "ancestry top",
      "ancestry parent",
      "ancestry native between",
      "local param",
      "param-only path",
      "gated with storage none",
      "gated with storage redirect",
      "gated with storage pass",
      "seeded parent at index 0",
      "seed with parent and local resolvers",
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
          "removed result value",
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
        name: "a parent-only symbol and a nearer result across a native wrapper",
        enters: ["parent-only result", "nearer result wins", "ancestry native between"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            ancestry: "native between",
            parentResolvers: [
              { key: "one", result: "value", adapter: "kept" },
              { key: "constructor", result: "value", adapter: "kept" },
              { key: "name", result: "value", adapter: "kept" },
            ],
            keys: ["one again", "name"],
            param: h.param,
            extension: h.extension,
          }),
      },
      ...resultKinds.map((result) => ({
        name: `a parent ${result} result with and without its adapter beside a kept local adapter`,
        enters: [
          `parent adapter kept, result ${result}`,
          `parent adapter removed, result ${result}`,
          `kept result ${result}`,
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            ancestry: "native between",
            param: h.param,
            title: h.title,
            extension: h.extension,
            parentResolvers: [
              { key: "constructor", result, adapter: "kept" },
              { key: "one", result, adapter: "removed" },
              { key: "one again", result, adapter: "kept" },
              { key: "name", result, adapter: "removed" },
              { key: "2", result: "value", adapter: "removed" },
            ],
            keys: ["2", "two"],
            firstResult: result,
          }),
      })),
      {
        name: "a page without local resolvers still reads its parent",
        enters: ["parent-only result", "no resolve step"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            ancestry: "parent",
            parentResolvers: [
              { key: "2", result: "value", adapter: "kept" },
              { key: "one", result: "value", adapter: "kept" },
            ],
            keys: null,
            param: h.param,
          }),
      },
      ...(["missing", "undefined"] as const).map((firstResult) => ({
        name: `a local ${firstResult} result beside the parent's result`,
        enters: [`shared key, local ${firstResult}`],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            ancestry: "parent",
            param: h.param,
            title: h.title,
            extension: h.extension,
            parentResolvers: [
              { key: "constructor", result: "value", adapter: "kept" },
              { key: "10", result: "value", adapter: "kept" },
            ],
            keys: ["constructor", "2"],
            added: ["authored removed"],
            firstResult,
          }),
      })),
      ...(["undefined", "missing"] as const).flatMap((result) =>
        (["missing", "undefined"] as const).map((firstResult) => ({
          name: `parent ${result} behind a local ${firstResult} and beside an independent symbol`,
          enters: [
            `parent ${result}, local absent`,
            `parent ${result}, local value`,
            `parent ${result}, local ${firstResult}`,
            `wrapped parent ${result}, local absent`,
            `wrapped parent ${result}, local value`,
            `wrapped parent ${result}, local ${firstResult}`,
          ],
          build: (h: SlotsHistory): SlotsHistory =>
            slotsHistory(h, {
              ancestry: "native between",
              param: h.param,
              title: h.title,
              extension: h.extension,
              parentResolvers: [
                { key: "constructor", result, adapter: "removed" },
                { key: "one", result, adapter: "removed" },
                { key: "name", result, adapter: "removed" },
                { key: "toString", result, adapter: "removed" },
                { key: "2", result: "value", adapter: "kept" },
              ],
              keys: ["constructor", "name", "one again"],
              added: ["authored removed"],
              firstResult,
            }),
        })),
      ),
      {
        name: "an inherited constructor is not a committed result",
        enters: ["removed result missing"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            keys: ["constructor", "name"],
            added: ["authored removed"],
            firstResult: "missing",
          }),
      },
      {
        name: "a committed undefined still belongs to the page",
        enters: ["removed result undefined"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            keys: ["constructor", "name"],
            added: ["authored removed"],
            firstResult: "undefined",
          }),
      },
      {
        name: "the authored __restore name and private symbol coexist",
        enters: ["key __restore", "gated with storage pass"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { kind: "remember", keys: ["__restore", "one"], storage: "pass" }),
      },
      ...(["none", "redirect", "pass"] as const).map((storage) => ({
        name: `only the descendant remembers a key with storage ${storage}`,
        enters: [`ordinary ancestor with storage ${storage}`],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { descendant: "remember", keys: ["name", "two"], storage, guards: [] }),
      })),
      {
        name: "a plain descendant does not use a stored redirect",
        enters: ["ordinary child does not gate"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            descendant: "plain",
            keys: ["name", "two"],
            storage: "redirect",
            guards: [],
          }),
      },
      ...(
        [
          [0, 0],
          [2, 3],
          [3, 2],
        ] as const
      ).map(([canActivate, canActivateChild]) => ({
        name: `${canActivate} activation guards and ${canActivateChild} child guards`,
        enters: [
          `canActivate length ${canActivate}`,
          `canActivateChild length ${canActivateChild}`,
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            guards: ["canActivate", "canActivateChild"],
            counts: { canActivate, canActivateChild },
            extension: true,
            keys: null,
            title: "none",
          }),
      })),
      {
        name: "a remembered primary gets the restore entry and gates every resolver",
        enters: [
          "kind remember",
          "guard canActivate",
          "guard canActivateChild",
          "canActivate length 1",
          "canActivateChild length 1",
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
          "seeded parent at index 0",
          "seed with parent and local resolvers",
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            kind: "remember",
            storage: "pass",
            ancestry: "parent",
            extension: true,
            parentResolvers: [
              { key: "10", result: "value", adapter: "kept" },
              { key: "name", result: "value", adapter: "kept" },
            ],
            keys: ["name", "2"],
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
        name: "an inherited copy of authored keys stamps none, beside a spread copy that keeps them",
        enters: ["inherited copy of authored keys", "inherited copy", "spread copy"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, { keys: ["name", "one"], copies: ["spread", "inherit"] }),
      },
      {
        name: "every input-reading adapter refuses another record's snapshot before its callback",
        enters: ["adapters refuse another record's snapshot", "gated with storage none"],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            kind: "remember",
            keys: ["name", "two"],
            guards: ["canActivate", "canActivateChild"],
            counts: { canActivate: 2, canActivateChild: 1 },
            extension: true,
          }),
      },
      {
        name: "with a native record in place of the generated parent, adapters name the parent",
        enters: [
          "adapters refuse a missing generated parent",
          "ancestry native between",
          "local param",
        ],
        build: (h: SlotsHistory): SlotsHistory =>
          slotsHistory(h, {
            ancestry: "native between",
            param: "with static",
            keys: ["name"],
            counts: { canActivate: 2, canActivateChild: 1 },
            extension: true,
          }),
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
  driver: judged(driveSlots, [angularDevMode]),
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
    differs("data", law, at(trace, "data"), expected.data, "a page read other resolver data") ??
    differs(
      "reuse",
      law,
      at(trace, "reuse"),
      expected.reuse,
      "a page handle on a reused record read another record's snapshot, or didn't recover",
    ) ??
    differs(
      "seeded",
      law,
      at(trace, "seeded"),
      expected.seeded,
      "a seed chain with its generated parent first read other params or data",
    ) ??
    differs(
      "calls",
      law,
      at(trace, "calls"),
      expected.calls,
      "an adapter called other callbacks or returned another result",
    ) ??
    differs(
      "mismatched",
      law,
      at(trace, "mismatched"),
      expected.mismatched,
      "an adapter ran on a snapshot of another record, or with no generated parent, without the wiring error",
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
      name: "the data inherits Object methods despite the right own keys",
      law,
      history: { constructed: "a page without local resolvers still reads its parent" },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({ ...data, nullPrototype: false })),
    },
    {
      name: "the data can be mutated despite the right own keys",
      law,
      history: { constructed: "a page without local resolvers still reads its parent" },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({ ...data, frozen: false })),
    },
    {
      name: "the parent-only resolver result disappears",
      law,
      history: { constructed: "a page without local resolvers still reads its parent" },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({
          ...data,
          entries: data.entries.slice(1),
        })),
    },
    {
      name: "an own undefined from a parent disappears behind a missing local result",
      law,
      history: {
        constructed: "parent undefined behind a local missing and beside an independent symbol",
      },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({
          ...data,
          entries: data.entries.filter((entry) => entry !== "key constructor = undefined"),
        })),
    },
    {
      name: "a missing parent result becomes an own undefined",
      law,
      history: {
        constructed: "parent missing behind a local undefined and beside an independent symbol",
      },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({
          ...data,
          entries: [...data.entries, "key one = undefined"].sort(),
        })),
    },
    {
      name: "a parent result replaces a nearer result",
      law,
      history: { constructed: "a parent-only symbol and a nearer result across a native wrapper" },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({
          ...data,
          entries: data.entries.map((item) => {
            if (item === "key name = key name") {
              return "key name = parent name";
            }
            return item;
          }),
        })),
    },
    {
      name: "a page handle includes an unrelated result despite a correct stamp",
      law,
      history: { constructed: "authored keys survive every addition Angular makes" },
      corrupt: (trace) =>
        replaceAt(trace, "data", (data: DataView) => ({
          ...data,
          entries: [...data.entries, "native"],
        })),
    },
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
      name: "the ancestor title runs despite the descendant's redirect",
      law,
      history: { constructed: "only the descendant remembers a key with storage redirect" },
      corrupt: (trace) =>
        replaceAt(trace, "calls", (calls: Record<string, CallView>) => ({
          ...calls,
          title: { outcome: "string:Order details", calls: [] },
        })),
    },
    {
      name: "the second activation adapter returns the first guard's result",
      law,
      history: { constructed: "2 activation guards and 3 child guards" },
      corrupt: (trace) =>
        replaceAt(trace, "calls", (calls: Record<string, CallView>) => ({
          ...calls,
          "canActivate 1": { ...calls["canActivate 1"], outcome: "activated 0" },
        })),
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
      name: "an adapter calls its callback on another record's snapshot",
      law,
      history: {
        constructed:
          "every input-reading adapter refuses another record's snapshot before its callback",
      },
      corrupt: (trace) =>
        replaceAt(
          trace,
          "mismatched",
          (mismatched: Record<string, Record<string, MismatchView>>) => ({
            ...mismatched,
            "foreign facts": {
              ...mismatched["foreign facts"],
              "canActivate 0": {
                outcome: "activated 0",
                namesRecord: false,
                calls: ["activate 0"],
              },
            },
          }),
        ),
    },
    {
      name: "a missing generated parent paired with Angular's root",
      law,
      history: {
        constructed:
          "with a native record in place of the generated parent, adapters name the parent",
      },
      corrupt: (trace) =>
        replaceAt(
          trace,
          "mismatched",
          (mismatched: Record<string, Record<string, MismatchView>>) => ({
            ...mismatched,
            "no generated parent": {
              ...mismatched["no generated parent"],
              title: { outcome: "threw Error subclass", namesRecord: false, calls: [] },
            },
          }),
        ),
    },
    {
      name: "a page handle reads a reused record's other snapshot",
      law,
      history: { constructed: "a remembered primary below its parent, its gate decided to pass" },
      corrupt: (trace) =>
        replaceAt(trace, "reuse", (reuse: ReuseView) => ({ ...reuse, swapped: reuse.before })),
    },
    {
      name: "a seed chain's generated parent at index 0 reads as missing",
      law,
      history: { constructed: "a remembered primary below its parent, its gate decided to pass" },
      corrupt: (trace) =>
        replaceAt(trace, "seeded", () => ({
          threw: "threw Error naming the parent",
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
