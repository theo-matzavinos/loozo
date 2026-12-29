// Compiles the consumer snippets of compiler-cases.mjs against the built declarations with the
// installed TypeScript, in NodeNext and Bundler resolution with exact optional property types
// off and on, and compares each block with its expected verdict. Then it compiles them again
// against deliberately wrong declarations, one at a time, each itself free of diagnostics with
// library checking on, and requires the cases each one names to notice it: type aliases vanish
// from emitted JavaScript, so the oracle gap check can't mutate them.
//
// A diagnostic counts by its span and kind, never by its message text. A rejection needs a
// diagnostic of the expected kind at its marked fact: touching the fact (on it, inside it, or on
// its containing argument), on the property that holds it, or, for a failed overload set,
// anywhere inside the innermost call that holds the fact. Every other diagnostic of the block
// must be there too. Those places also hold the fact's siblings, so each rejection's neighbour
// is derived here from the rejection itself, its marked fact replaced by the case's `fix` and
// nothing else, and must be accepted: a diagnostic a sibling causes survives the repair.
// Diagnostics outside every block (the imports, the shared declarations) fail the run. A case
// that only one exact optional mode can judge is skipped in the other, with its neighbour.
//
// Each mode, declaration file, calibration and forgery is a job of its own, compiled in a worker
// thread that loads this file too. ROUTER_COMPILER_SHARD="<current>/<total>" runs one share of
// them, so CI can spread them over runners.
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort } from "node:worker_threads";
import ts from "typescript";
import { runInWorkers, serve } from "../../../tools/test-compiler/pool.mjs";
import { cases, preamble } from "./compiler-cases.mjs";

const tests = dirname(fileURLToPath(import.meta.url));
const types = join(tests, "../dist/types");
// Never written: the compiler host serves it from memory.
const caseFile = join(tests, "compiler-cases.generated.ts");

/**
 * One name per file. TypeScript names files with forward slashes and normalized segments, while
 * a native path on Windows has backslashes; where the file system ignores case, so does the
 * name. Every comparison and key of a file goes through it, the whole path, never its base name.
 */
function identity(fileName) {
  const slashed = posix.normalize(fileName.replaceAll("\\", "/"));

  return ts.sys.useCaseSensitiveFileNames ? slashed : slashed.toLowerCase();
}

// Diagnostic kinds, by TypeScript's diagnostic code: the error families a rejection may name.
const kinds = {
  // Not assignable (a computed property's value included, and the exact optional property
  // forms), no overload matches, excess or missing property.
  assign: new Set([2322, 2345, 2353, 2375, 2379, 2412, 2418, 2559, 2561, 2739, 2740, 2741, 2769]),
  // No such member, with or without a suggestion.
  member: new Set([2339, 2551]),
  // A readonly property or element written.
  readonly: new Set([2540, 2542]),
  // A wrong argument count.
  arity: new Set([2554]),
};

function kindOf(code) {
  for (const [kind, codes] of Object.entries(kinds)) {
    if (codes.has(code)) {
      return kind;
    }
  }

  return `TS${code}`;
}

/** The block with its marked fact replaced by `fix`, and the rest of its text unchanged. */
function repair(entry) {
  const open = entry.text.indexOf("⟦");
  const close = entry.text.indexOf("⟧");

  return entry.text.slice(0, open) + entry.fix + entry.text.slice(close + 1);
}

/** Each case, every rejection preceded by its neighbour. */
function expand(entries) {
  return entries.flatMap((entry) => {
    const rejects = [false, true].some(
      (exactOptional) => !["accept", "skip"].includes(entry.expect(exactOptional)),
    );
    const marks = entry.text.split("⟦").length - 1;

    if (!rejects) {
      return [entry];
    }

    if (marks !== 1 || entry.text.split("⟧").length !== 2 || typeof entry.fix !== "string") {
      throw new Error(`compiler: rejection "${entry.id}" needs one marked fact and its fix`);
    }

    // A case judged in one mode only has its neighbour judged there too.
    const neighbour = {
      id: `${entry.id} (neighbour)`,
      text: repair(entry),
      expect: (exactOptional) => (entry.expect(exactOptional) === "skip" ? "skip" : "accept"),
    };

    return [neighbour, entry];
  });
}

/** The case file's text, each case in a namespace of its own, with its block and fact spans. */
function layout(entries = expand(cases)) {
  let text = `${preamble}\n`;
  const blocks = [];

  for (const [index, entry] of entries.entries()) {
    const open = entry.text.indexOf("⟦");
    const close = entry.text.indexOf("⟧");
    const body = entry.text.replace("⟦", "").replace("⟧", "");
    const head = `namespace Case${index} {\n`;
    const start = text.length;
    const bodyStart = start + head.length;
    let fact;

    if (open >= 0) {
      fact = { start: bodyStart + open, end: bodyStart + close - 1 };
    }

    text += `${head}${body}\n}\n`;
    blocks.push({ entry, start, end: text.length, fact });
  }

  // The innermost call and property holding each fact: an overloaded call's errors land anywhere
  // inside it, and a wrong value's on its property's name.
  const file = ts.createSourceFile(caseFile, text, ts.ScriptTarget.Latest, true);

  for (const block of blocks) {
    if (!block.fact) {
      continue;
    }

    block.site = block.fact;
    block.property = block.fact;

    const visit = (node) => {
      if (node.getStart(file) > block.fact.start || node.end < block.fact.end) {
        return;
      }

      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        block.site = { start: node.getStart(file), end: node.end };
      }

      if (ts.isPropertyAssignment(node)) {
        block.property = { start: node.getStart(file), end: node.end };
      }

      ts.forEachChild(node, visit);
    };

    visit(file);
  }

  return { text, blocks };
}

const sources = new Map();

function compile(resolution, exactOptional, text, overlays = new Map()) {
  const path = join(tests, `tsconfig.${resolution}.json`);
  const config = ts.readConfigFile(path, (file) => ts.sys.readFile(file));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, tests);
  const options = { ...parsed.options, exactOptionalPropertyTypes: exactOptional };
  const host = ts.createCompilerHost(options, true);
  const read = host.getSourceFile.bind(host);
  const cases = identity(caseFile);
  const replaced = new Map([...overlays].map(([path, source]) => [identity(path), source]));
  // The files served from memory, so a run proves its case file and each overlay were compiled.
  const served = new Set();

  host.getSourceFile = (fileName, version, ...rest) => {
    const id = identity(fileName);

    if (id === cases || replaced.has(id)) {
      served.add(id);

      const source = id === cases ? text : replaced.get(id);

      return ts.createSourceFile(fileName, source, version, true, ts.ScriptKind.TS);
    }

    const key = `${id}\0${JSON.stringify(version)}`;

    if (!sources.has(key)) {
      sources.set(key, read(fileName, version, ...rest));
    }

    return sources.get(key);
  };
  host.fileExists = (fileName) => identity(fileName) === cases || ts.sys.fileExists(fileName);

  const program = ts.createProgram([caseFile], options, host);

  for (const id of [cases, ...replaced.keys()]) {
    if (!served.has(id)) {
      throw new Error(`compiler: ${id} was never compiled from memory`);
    }
  }

  return ts.getPreEmitDiagnostics(program);
}

/** Whether a diagnostic is in the case file, by the file's identity. */
const inCases = (diagnostic) =>
  diagnostic.file !== undefined && identity(diagnostic.file.fileName) === identity(caseFile);

const within = (span, outer) => span.start >= outer.start && span.end <= outer.end;
const touches = (span, fact) => within(fact, span) || within(span, fact);
// TypeScript reports a wrong value on its property's name, and a failed overload set (TS2769)
// at whichever argument the last candidate tripped on, anywhere in the call; any other
// diagnostic must touch the fact itself.
const at = (span, block) =>
  touches(span, block.fact) ||
  within(span, block.property) ||
  (span.code === 2769 && within(span, block.site));

/** Each block whose diagnostics disagree with its expectation, and any stray diagnostic. */
function judge(diagnostics, blocks, exactOptional, source = text) {
  const found = new Map(blocks.map((block) => [block, []]));
  const stray = [];

  for (const diagnostic of diagnostics) {
    const at = diagnostic.start ?? -1;
    const block = blocks.find((b) => inCases(diagnostic) && at >= b.start && at < b.end);
    const span = {
      start: at,
      end: at + (diagnostic.length ?? 0),
      code: diagnostic.code,
      kind: kindOf(diagnostic.code),
    };

    if (block) {
      found.get(block).push(span);
    } else {
      stray.push(`${diagnostic.file?.fileName ?? "(no file)"}:${at} ${span.kind}`);
    }
  }

  const wrong = [];

  for (const [block, spans] of found) {
    const expected = block.entry.expect(exactOptional);

    if (expected === "skip") {
      continue;
    }

    const seen = spans.map(
      (s) => `${s.kind} ${JSON.stringify(source.slice(s.start, s.end)).slice(0, 60)}`,
    );

    if (expected === "accept") {
      if (spans.length > 0) {
        wrong.push({ id: block.entry.id, expected, seen });
      }

      continue;
    }

    const relevant = spans.some((s) => s.kind === expected && at(s, block));
    const unrelated = spans.some((s) => !at(s, block) || s.kind.startsWith("TS"));

    if (!relevant || unrelated) {
      wrong.push({ id: block.entry.id, expected, seen });
    }
  }

  return { wrong, stray };
}

// Wrong declarations, each a single replacement in an emitted declaration file, and the cases
// that must notice it. Each comes from the decision it would break.
const calibrations = [
  {
    id: "an empty interior segment admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Segment extends "" | "." | ".."',
    replace: 'Segment extends "." | ".."',
    catches: ['path "a//b" by defineRoute', 'path "a b//é" by extended'],
  },
  {
    id: "every path admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: "type ValidPath<Path extends string> = string extends Path",
    replace:
      "type ValidPath<Path extends string> = Path; type Unused<Path extends string> = string extends Path",
    catches: ['path "a//b" by defineRoute', 'placeholder path "$__proto__"'],
  },
  // Remove one open target's restriction at a time. Own navigation extends the link shape.
  ...[
    ["own primary", "WithoutParams", "Search, Fragment"],
    ["own params", "WithParams", "Params, Search, Fragment"],
  ].map(([name, suffix, args]) => {
    const header = `interface OwnLink${suffix}<${args}> extends UrlValues${suffix}<${args}> {`;

    return {
      id: `a stored close admitted on ${name}`,
      file: "loozo-angular-router-_generated.d.ts",
      find:
        header +
        "\n  /** Omitted: this exact declaration, not its pathless winner. */\n  readonly to?: undefined;\n  readonly close?: never;",
      replace: header + "\n  readonly to?: undefined;",
      catches: [`stored close with ${name} on link`, `stored close with ${name} on navigate`],
    };
  }),
  ...[
    ["parent", "Up<Parent>"],
    ["destination", "NoInfer<To>"],
  ].flatMap(([name, target]) =>
    ["link", "navigate"].map((method) => {
      const end =
        method === "link" ? "): UrlTree;" : " & NavigationBehaviorOptions): Promise<boolean>;";
      const values = `  } & UrlValues<${target}, Keys>${end}`;

      return {
        id: `a stored close admitted on ${name} ${method}`,
        file: "loozo-angular-router-_generated.d.ts",
        find: "    readonly close?: never;\n" + values,
        replace: values,
        catches: [`stored close with ${name} on ${method}`],
      };
    }),
  ),
  {
    id: "every route may close itself",
    file: "loozo-angular-router-_generated.d.ts",
    find: "type OwnCloseOf<Target, Close> = OutletOf<Target> extends string ? Close : never;",
    replace: "type OwnCloseOf<Target, Close> = Close;",
    catches: ["a primary close", "a primary close by navigation"],
  },
  {
    id: "search lists read as mutable arrays",
    file: "loozo-angular-router-_core.d.ts",
    find: "readonly CodecValue<Codec>[] : CodecValue<Codec>",
    replace: "CodecValue<Codec>[] : CodecValue<Codec>",
    catches: ["page params and search", "pushing onto a search list"],
  },
  {
    id: "a direct redirect left in data",
    file: "loozo-angular-router-_core.d.ts",
    find: "Exclude<Delivered<Value>, RedirectCommand>",
    replace: "Delivered<Value>",
    catches: ["page data of a direct redirect", "narrowed data of a redirect or a number"],
  },
  {
    id: "every promise and stream layer unwrapped",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Delivered<Value> = Value extends Observable<infer Emitted> ? Emitted : Awaited<Value>;",
    replace:
      "type Delivered<Value> = Value extends Promise<infer Inner> | Observable<infer Inner> ? Delivered<Inner> : Value;",
    catches: [
      "page data of a promise of a stream",
      "narrowed data of an async callback returning a stream",
      "a promise of a stream: toFixed on the page",
      "page data of a stream of a promise",
    ],
  },
  {
    id: "a stream's emission awaited too",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Delivered<Value> = Value extends Observable<infer Emitted> ? Emitted : Awaited<Value>;",
    replace:
      "type Delivered<Value> = Value extends Observable<infer Emitted> ? Awaited<Emitted> : Awaited<Value>;",
    catches: [
      "page data of a stream of a promise",
      "a stream of a promise: subscribe on the page (neighbour)",
    ],
  },
  {
    id: "resolver data widened to any",
    file: "loozo-angular-router-_core.d.ts",
    find: "]: Resolved<Own[Key]> | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>) | (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace: "]: any; } : never;",
    catches: ["page data of a number", "a number: subscribe on the page"],
  },
  {
    id: "resolver data collapsed to never",
    file: "loozo-angular-router-_core.d.ts",
    find: "]: Resolved<Own[Key]> | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>) | (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace: "]: never; } : never;",
    catches: ["page data of a number", "a number: subscribe on the page (neighbour)"],
  },
  {
    id: "inherited search dropped",
    file: "loozo-angular-router-_core.d.ts",
    find: "SearchOf<Parent> & SearchValues<Codecs>",
    replace: "SearchValues<Codecs>",
    catches: ["narrowed params, search and an inherited key"],
  },
  {
    id: "inherited search keys compared as raw key types",
    file: "loozo-angular-router-_core.d.ts",
    find: "Record<OwnedKeys<MemberKeys<Search>, MemberKeys<SearchOf<Parent>>>, never>",
    replace: "Record<Extract<MemberKeys<Search>, MemberKeys<SearchOf<Parent>>>, never>",
    catches: ['inherited search key "0" below owner', "inherited search key 1 below spelledOwner"],
  },
  {
    id: "inherited search keys compared as numbers",
    file: "loozo-angular-router-_core.d.ts",
    find: "type KeyIdentity<Key> = Key extends number ? `${Key}` : Key;",
    replace: "type KeyIdentity<Key> = Key extends number | `${number}` ? number : Key;",
    catches: ['a distinct search name "00" below owner', 'a distinct search name "01" below owner'],
  },
  {
    id: "any string accepted as an outlet",
    file: "loozo-angular-router-_core.d.ts",
    find: "type OutletName<Outlet> = string extends Outlet ? never :",
    replace: "type OutletName<Outlet> = string extends Outlet ? unknown :",
    catches: [
      "outlet type a plain string by defineRoute",
      "outlet type a plain string by extended",
    ],
  },
  {
    id: "lowercase primary admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Name extends "primary" ? false',
    replace: 'Name extends "reserved" ? false',
    catches: ['outlet "primary" by defineRoute', "outlet type a union with primary by extended"],
  },
  {
    id: "the reserved name compared without case",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Name extends "primary" ? false',
    replace: 'Lowercase<Name & string> extends "primary" ? false',
    catches: ['outlet "Primary" by defineRoute', 'outlet "PRIMARY" by extended'],
  },
  {
    id: "an illegal final character ignored",
    file: "loozo-angular-router-_core.d.ts",
    find: "Head extends OutletRest ? OutletTail<Tail> : false",
    replace: 'Head extends OutletRest ? OutletTail<Tail> : Tail extends "" ? true : false',
    catches: ['outlet "chat!" by defineRoute', 'outlet "chat/" by extended'],
  },
  {
    id: "a union with one valid name accepted",
    file: "loozo-angular-router-_core.d.ts",
    find: "false extends OutletSpelling<Outlet> ? never : unknown",
    replace: "true extends OutletSpelling<Outlet> ? unknown : never",
    catches: [
      "outlet type a union with primary by defineRoute",
      "outlet type a union with an illegal name by extended",
    ],
  },
  {
    id: "an own __proto__ resolver admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Record<ProtoKeys<New> & "__proto__", never>',
    replace: "unknown",
    catches: [
      "a computed __proto__ resolver by defineRoute",
      "a __proto__ resolver through a constant",
    ],
  },
  {
    id: "every Object prototype name refused as a resolver",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Record<ProtoKeys<New> & "__proto__", never>',
    replace:
      'Record<(ProtoKeys<New> & "__proto__") | Extract<keyof New, "constructor" | "toString" | "valueOf" | "hasOwnProperty">, never>',
    catches: ["an ordinary resolver name constructor", "an ordinary resolver name toString"],
  },
  {
    id: "a resolver name checked only where every union member has it",
    file: "loozo-angular-router-_core.d.ts",
    find: 'type ProtoKeys<Value> = Value extends unknown ? keyof { [K in keyof Value as K extends "__proto__" ? "__proto__" : never]: never; } : never;',
    replace:
      'type ProtoKeys<Value> = keyof { [K in keyof Value as K extends "__proto__" ? "__proto__" : never]: never; };',
    catches: [
      "a resolver map with __proto__ in a member by defineRoute",
      "a resolver map with __proto__ in an intersection member by extended",
    ],
  },
  {
    id: "an enum member kept instead of the forbidden resolver name",
    file: "loozo-angular-router-_core.d.ts",
    find: 'K in keyof Value as K extends "__proto__" ? "__proto__" : never',
    replace: 'K in keyof Value as K extends "__proto__" ? K : never',
    catches: [
      "an enum resolver named __proto__ by defineRoute",
      "an enum resolver named __proto__ in a union by extended",
    ],
  },
  {
    id: "the resolver name rule applied while the map is inferred",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Record<ProtoKeys<New> & "__proto__", never>',
    replace: "Record<ProtoKeys<New>, never>",
    catches: [
      "resolver callbacks typed by their route by defineRoute",
      "resolver callbacks typed by their route by extended",
    ],
  },
  {
    id: "only the search keys every union member shares checked",
    file: "loozo-angular-router-_core.d.ts",
    find: "type MemberKeys<Value> = Value extends unknown ? keyof Value : never;",
    replace: "type MemberKeys<Value> = keyof Value;",
    exactOptional: true,
    catches: ["a search union with inherited key 0 below owner"],
  },
  // A declared optional search record or fragment takes undefined in exact mode too; a forbidden
  // field doesn't. Only exact optional property types can show either.
  {
    id: "a declared search record or fragment refused as undefined",
    file: "loozo-angular-router-_core.d.ts",
    find: "type OptionalField<Value> = [Value] extends [never] ? never : Value | undefined;",
    replace: "type OptionalField<Value> = Value;",
    exactOptional: true,
    catches: [
      "createUrl with an undefined search record and fragment",
      "createUrl with a conditional search record and fragment",
      "createUrl of a route copy with an undefined search record and fragment",
      "createUrl of a route copy with a conditional search record and fragment",
      "localeUrls with an undefined search record and fragment",
      "localeUrls with a conditional search record and fragment",
      "link with an undefined search record and fragment",
      "link with a conditional search record and fragment",
      "navigate with an undefined search record and fragment",
      "navigate with a conditional search record and fragment",
      "narrowed link with an undefined search record and fragment",
      "narrowed link with a conditional search record and fragment",
      "narrowed navigation with an undefined search record and fragment",
      "narrowed navigation with a conditional search record and fragment",
      "destination link with an undefined search record and fragment",
      "destination link with a conditional search record and fragment",
      "destination navigation with an undefined search record and fragment",
      "destination navigation with a conditional search record and fragment",
      "parent link with an undefined search record and fragment",
      "parent link with a conditional search record and fragment",
      "parent navigation with an undefined search record and fragment",
      "parent navigation with a conditional search record and fragment",
    ],
  },
  {
    id: "undefined admitted for a forbidden search record or fragment",
    file: "loozo-angular-router-_core.d.ts",
    find: "type OptionalField<Value> = [Value] extends [never] ? never : Value | undefined;",
    replace: "type OptionalField<Value> = Value | undefined;",
    exactOptional: true,
    catches: [
      "an undefined search record on a searchless route",
      "an undefined fragment on a route without fragments",
      "an undefined search record in localeUrls on a searchless route",
      "an undefined search record in a searchless link",
      "an undefined fragment in a navigation without fragments",
      "an undefined fragment in a destination link without fragments",
      "an undefined fragment on a branch",
      "an undefined search record in a branch link",
      "an undefined search record in a branch destination navigation",
    ],
  },
  {
    id: "undefined params admitted on a pathless route",
    file: "loozo-angular-router-_core.d.ts",
    find: "  /** Forbidden: the destination has no effective path params. */\n  params?: never;",
    replace:
      "  /** Forbidden: the destination has no effective path params. */\n  params?: undefined;",
    exactOptional: true,
    catches: ["explicitly undefined params on a pathless route"],
  },
  {
    id: "an undefined search record admitted on a close",
    file: "loozo-angular-router-_generated.d.ts",
    find: "readonly search?: never;",
    replace: "readonly search?: undefined;",
    exactOptional: true,
    catches: ["an undefined search record on a destination close"],
  },
  {
    id: "an undefined fragment admitted on a close",
    file: "loozo-angular-router-_generated.d.ts",
    find: "readonly fragment?: never;",
    replace: "readonly fragment?: undefined;",
    exactOptional: true,
    catches: ["an undefined fragment on a close"],
  },
  {
    id: "an outlet that may be undefined admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: "false extends OutletSpelling<Outlet>",
    replace: "false extends OutletSpelling<Exclude<Outlet, undefined>>",
    exactOptional: true,
    catches: ["an outlet that may be undefined", "an explicitly undefined outlet"],
  },
  // The outlet alphabet, as the grammar spells it: each change misses one generated case.
  {
    id: "a lowercase letter left out of the outlet alphabet",
    file: "loozo-angular-router-_core.d.ts",
    find: '"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"',
    replace: '"abcdefghijklmnoprstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"',
    catches: ["every ASCII letter first in an outlet name", "every later outlet character"],
  },
  {
    id: "an uppercase letter left out of the outlet alphabet",
    file: "loozo-angular-router-_core.d.ts",
    find: '"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"',
    replace: '"abcdefghijklmnopqrstuvwxyzABCDEFGHIKLMNOPQRSTUVWXYZ"',
    catches: ["every ASCII letter first in an outlet name", "every later outlet character"],
  },
  {
    id: "a digit left out of the later outlet characters",
    file: "loozo-angular-router-_core.d.ts",
    find: '"0123456789-_"',
    replace: '"012345689-_"',
    catches: ["every later outlet character"],
  },
  {
    id: "a dollar sign admitted after the first outlet character",
    file: "loozo-angular-router-_core.d.ts",
    find: '"0123456789-_"',
    replace: '"0123456789-_$"',
    catches: ['outlet character "$" later'],
  },
  {
    id: "a digit admitted first in an outlet name",
    file: "loozo-angular-router-_core.d.ts",
    find: "Head extends OutletLetter ? OutletTail<Rest> : false",
    replace: "Head extends OutletRest ? OutletTail<Rest> : false",
    catches: ['outlet character "0" first', 'outlet character "_" first'],
  },
  {
    id: "a literal __proto__ lost beside a string index",
    file: "loozo-angular-router-_core.d.ts",
    find: 'type ProtoKeys<Value> = Value extends unknown ? keyof { [K in keyof Value as K extends "__proto__" ? "__proto__" : never]: never; } : never;',
    replace: 'type ProtoKeys<Value> = Extract<MemberKeys<Value>, "__proto__">;',
    catches: [
      "a resolver map with __proto__ in a string index by defineRoute",
      "a resolver map with __proto__ in a union with a string index by extended",
      "a resolver map with __proto__ in an intersection with a string index by defineRoute",
    ],
  },
  {
    id: "a broad search map's inherited keys unchecked",
    file: "loozo-angular-router-_core.d.ts",
    find: "(true extends IndexKey<MemberKeys<Search>> ? { [Key in KeyIdentity<MemberKeys<SearchOf<Parent>>>]?: Key extends keyof Apparent ? Apparent[Key] & {\n    parse?: never;\n  } : never; } : unknown)",
    replace: "unknown",
    catches: [
      "an inline conditional search with inherited key q below owner",
      'an inline conditional search with inherited key "0" below owner',
    ],
  },
  {
    id: "only a string index's inherited keys checked",
    file: "loozo-angular-router-_core.d.ts",
    find: "(true extends IndexKey<MemberKeys<Search>> ?",
    replace: "(string extends MemberKeys<Search> ?",
    catches: [
      "a search map with a number index beside key 0 below owner by defineRoute",
      'a search map with a numeric pattern index beside key "1" below spelledOwner by extended',
      "a destination search map with a pattern index beside the key q it covers below owner",
    ],
  },
  // In these two unions a member has both an index and a named key. Only exact mode admits
  // the repaired neighbours and can show the inherited keys escaping.
  {
    id: "only a string index's inherited keys checked in a union member",
    file: "loozo-angular-router-_core.d.ts",
    find: "(true extends IndexKey<MemberKeys<Search>> ?",
    replace: "(string extends MemberKeys<Search> ?",
    exactOptional: true,
    catches: [
      "a search map with a union member with a number index beside key 0 below owner by defineRoute",
      "a destination search map with a union member with a pattern index beside the key q below owner",
    ],
  },
  {
    id: "a union of resolver maps laid over the inherited data as one map",
    file: "loozo-angular-router-_core.d.ts",
    find: "type EffectiveData<Resolvers, Parent> = Resolvers extends unknown ? Overlay<",
    replace: "type EffectiveData<Resolvers, Parent> = [Resolvers] extends [unknown] ? Overlay<",
    catches: [
      "page data of a typed choice",
      "narrowed data of an inline choice: toFixed(0)",
      "page data of a typed choice below a pathless parent",
      "narrowed data of an extension's typed choice",
    ],
  },
  {
    id: "an inline conditional's absent keys read as resolvers",
    file: "loozo-angular-router-_core.d.ts",
    find: "[Resolvers[Key]] extends [undefined] ? never : PropertyName<Key>",
    replace: "PropertyName<Key>",
    catches: [
      "page data of an inline choice",
      "narrowed data of a choice of a promise of a stream",
    ],
  },
  // Kept as optional keys without a callback, the placeholders above add nothing to an inherited
  // key; read as resolvers that deliver undefined, they would.
  {
    id: "an absent key read as a resolver that delivers undefined",
    file: "loozo-angular-router-_core.d.ts",
    find: "type DeclaredResolvers<Resolvers> = { [Key in keyof Resolvers as unknown extends Resolvers[Key] ? PropertyName<Key> : [Resolvers[Key]] extends [undefined] ? never : PropertyName<Key>]: Resolvers[Key]; };",
    replace:
      "type DeclaredResolvers<Resolvers> = { [Key in keyof Resolvers as PropertyName<Key>]: [Resolvers[Key]] extends [undefined] ? () => undefined : Resolvers[Key]; };",
    catches: [
      "page data of an inline choice",
      "narrowed data of a choice of a promise of a stream",
      "page data of a choice of numeric and symbol keys",
    ],
  },
  {
    id: "a resolver typed any read as an absent key",
    file: "loozo-angular-router-_core.d.ts",
    find: "unknown extends Resolvers[Key] ? PropertyName<Key> : ",
    replace: "",
    catches: [
      "page data of resolvers typed any",
      "narrowed data of resolvers typed any: view.data().score",
    ],
  },
  {
    id: "a local key that may be absent replaces the inherited one",
    file: "loozo-angular-router-_core.d.ts",
    find: "KeyIdentity<Key> extends KeyIdentity<RequiredKeys<Own>> ? never : Key]: Inherited[Key] | Resolved<Overlapping<Own, Key>>; } & { readonly [Key in keyof Own as Key extends RequiredKeys<Own> ? Key : KeyIdentity<Key> extends KeyIdentity<Names<Inherited>> ? never : Key]: Resolved<Own[Key]> | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>) | (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never);",
    replace:
      "KeyIdentity<Key> extends KeyIdentity<keyof Own> ? never : Key]: Inherited[Key]; } & { readonly [Key in keyof Own]: Resolved<Own[Key]>;",
    catches: [
      "page data of an optional resolver",
      "narrowed data of an optional resolver in one alternative",
      "page data of an optional resolver on a route copy",
      "narrowed data of an index-only resolver map",
      "page data of an index member of a union",
    ],
  },
  {
    id: "a local result that may be absent left out of the inherited value",
    file: "loozo-angular-router-_core.d.ts",
    find: "Inherited[Key] | Resolved<Overlapping<Own, Key>>",
    replace: "Inherited[Key]",
    catches: [
      "page data of an extension's optional resolver",
      "narrowed data of an optional resolver below a pathless parent",
      "page data of an optional resolver below an optional one",
      "page data of a numeric index over a numeric and a named key",
    ],
  },
  {
    id: "an index's results kept from the inherited keys it covers",
    file: "loozo-angular-router-_core.d.ts",
    find: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    replace: ": Key extends Names<Map> ? Map[Key & keyof Map] : never;",
    catches: [
      "page data of an index-only resolver map",
      "narrowed data of a numeric index over a numeric and a named key",
    ],
  },
  {
    id: "a hidden numeric key compared by its spelling",
    file: "loozo-angular-router-_core.d.ts",
    find: "KeyIdentity<Key> extends KeyIdentity<RequiredKeys<Own>> ? never : Key]",
    replace: "Key extends RequiredKeys<Own> ? never : Key]",
    catches: ["inherited, shadowed and symbol data"],
  },
  {
    id: "an optional numeric key compared by its spelling",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Name, Map[Key]> : never;",
    replace:
      "? Name extends number ? Name extends Key ? Map[Key] : never : CoveredValue<Key, Name, Map[Key]> : never;",
    catches: ["page data of optional numeric and symbol resolvers"],
  },
  {
    id: "Object's methods read as inherited codecs beside a search index",
    file: "loozo-angular-router-_core.d.ts",
    find: "Key extends keyof Apparent ? Apparent[Key] & {\n    parse?: never;\n  } : never",
    replace: "never",
    catches: ["indexed search maps below an owner of Object's method names"],
  },
  {
    id: "a callable codec admitted at an Object method name",
    file: "loozo-angular-router-_core.d.ts",
    find: "Apparent[Key] & {\n    parse?: never;\n  }",
    replace: "Apparent[Key]",
    catches: [
      "a search map with a string index beside a callable constructor codec below methods by defineRoute",
      "a search map with a string index beside a callable constructor codec below a child of methods by extended",
      "a destination search map with a string index beside a callable constructor codec below methods",
    ],
  },
  {
    id: "a conditional held in a variable refused",
    file: "loozo-angular-router-_core.d.ts",
    find: "Record<PropertyKey, Callback | undefined>",
    replace: "Record<PropertyKey, Callback>",
    catches: [
      "page data of a conditional held in a variable",
      "narrowed data of an extension's conditional returned by a function",
    ],
  },
  {
    id: "a key without a callback admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: " & { [Key in keyof New]: Callback; } & Record<Uncallable<New>, Callback>",
    replace: "",
    catches: [
      "an undefined resolver by defineRoute",
      "a resolver that may be undefined by extended",
    ],
  },
  {
    id: "a key that may be absent without a callback admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: " & Record<Uncallable<New>, Callback>",
    replace: "",
    catches: [
      "a spread key without a callback by defineRoute",
      "a typed optional key without a callback by extended",
      "an optional key typed never by defineRoute",
    ],
  },
  {
    id: "an optional resolver typed any read as an absent key",
    file: "loozo-angular-router-_core.d.ts",
    find: "as unknown extends Resolvers[Key] ? PropertyName<Key> :",
    replace:
      "as unknown extends Resolvers[Key] ? ({} extends Pick<Resolvers, Key> ? never : PropertyName<Key>) :",
    catches: [
      "page data of an optional resolver typed any: view.data().score",
      "narrowed data of a spread resolver typed any: view.data().score",
    ],
  },
  {
    id: "a quoted numeric name read past a numeric index",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Name, Map[Key]> : never;",
    replace:
      "? Name extends `${number}` ? Name extends Key ? Map[Key] : never : CoveredValue<Key, Name, Map[Key]> : never;",
    catches: [
      "page data of a numeric index over an inherited key spelled as a string",
      "narrowed data of a numeric index over an inherited key spelled as a string",
    ],
  },
  {
    id: "a name known only through an index read as present",
    file: "loozo-angular-router-_core.d.ts",
    find: " | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace: "; } : never;",
    catches: [
      "page data of an index-only map read by a name it may lack",
      "narrowed data of numeric and symbol indexes",
      "page data of partly overlapping patterns",
    ],
  },
  {
    id: "a local index left without the inherited indexes it shares names with",
    file: "loozo-angular-router-_core.d.ts",
    find: "| (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>)",
    replace:
      "| (Key extends RequiredKeys<Own> ? never : {} extends Record<Key, 1> ? IndexedNames<Inherited, Key> : Overlapping<Inherited, Key>)",
    catches: [
      "page data of partly overlapping patterns",
      "narrowed data of partly overlapping patterns",
    ],
  },
  // The approved mixed-index rule: a read through an index gives every result its key could
  // select. The narrow experiment kept only the index's own results.
  {
    id: "an index read without the names it can select",
    file: "loozo-angular-router-_core.d.ts",
    find: " | IndexedNames<Map, Key> :",
    replace: " :",
    catches: [
      "page data of a required resolver below an index-only map: toFixed(2)",
      "narrowed data of a required resolver below an index-only map: toPrecision(2)",
      "page data of a required resolver after an optional one below an index-only map: toPrecision(2)",
      "narrowed data of a string index below a required name: toFixed(2)",
    ],
  },
  {
    id: "a local index left without the inherited names it can select",
    file: "loozo-angular-router-_core.d.ts",
    find: "| (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>)",
    replace:
      "| (Key extends RequiredKeys<Own> ? never : {} extends Record<Key, 1> ? SharedIndex<Inherited, Key> : Overlapping<Inherited, Key>)",
    catches: [
      "page data of a string index below a required name: toFixed(2)",
      "narrowed data of a string index below a required name: toFixed(2)",
    ],
  },
  {
    id: "partly overlapping indexes compared by cover only",
    file: "loozo-angular-router-_core.d.ts",
    find: "[KeyIdentity<Key> & KeyIdentity<Other>] extends [never] ? never : Map[Other]",
    replace:
      "KeyIdentity<Other> extends KeyIdentity<Key> ? Map[Other] : KeyIdentity<Key> extends KeyIdentity<Other> ? Map[Other] : never",
    catches: ["page data of partly overlapping patterns"],
  },
  {
    id: "a name spelled like a number laid over a numeric index",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Names<Map> = keyof { [Key in keyof Map as {} extends Record<Key, 1> ? never : Key]: never; };",
    replace: "type Names<Map> = keyof Map;",
    catches: ["page data of names spelled like numbers below a numeric index"],
  },
  {
    id: "a name spelled like a number read through a numeric index",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Other, Map[Other]> : never;",
    replace: "? KeyIdentity<Other> extends KeyIdentity<Key> ? Map[Other] : never : never;",
    catches: ["narrowed data of names spelled like numbers below a numeric index"],
  },
  // A read through a local index selects the same map's names and indexes too.
  {
    id: "a local index left without the same map's names",
    file: "loozo-angular-router-_core.d.ts",
    find: "(Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>)",
    replace:
      "(Key extends RequiredKeys<Own> ? never : {} extends Record<Key, 1> ? never : Resolved<Overlapping<Own, Key>>)",
    catches: [
      "page data of an index and a name of another type in one map: toFixed(2)",
      "narrowed data of an index and a name of another type in one map: toPrecision(2)",
      "page data of a resolver below a map with an index and a name of another type",
      "narrowed data of overlapping patterns in one map",
    ],
  },
  {
    id: "a local index below inherited required names read as always present",
    file: "loozo-angular-router-_core.d.ts",
    find: "| ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace:
      "| ({} extends Record<Key, 1> ? ({} extends Inherited ? undefined : never) : never); } : never;",
    catches: [
      "page data of a string index below a required name",
      "narrowed data of a string index below a required name: view.data()[key]",
    ],
  },
  {
    id: "a local index without undefined where anything is inherited at its names",
    file: "loozo-angular-router-_core.d.ts",
    find: "| ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace:
      "| ({} extends Record<Key, 1> ? ([Overlapping<Inherited, Key>] extends [never] ? undefined : never) : never); } : never;",
    catches: [
      "page data of a string index below a required name: view.data()[key]",
      "narrowed data of a numeric name below a string index",
    ],
  },
  {
    id: "a string enum member kept apart from its string",
    file: "loozo-angular-router-_core.d.ts",
    find: "type PropertyName<Key> = Key extends string ? `${Key}` : Key;",
    replace: "type PropertyName<Key> = Key;",
    catches: [
      "page data of a string enum member over an inherited name",
      "narrowed data of a string enum member that may be absent over an inherited name: toFixed(0)",
      "page data of a name that may be absent over an inherited string enum member: toUpperCase()",
    ],
  },
  {
    id: "a numeric name not read through a string or pattern index",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Other, Map[Other]> : never;",
    replace:
      "? Other extends number ? Other extends Key ? Map[Other] : never : CoveredValue<Key, Other, Map[Other]> : never;",
    catches: [
      "page data of a numeric name below a string index",
      "narrowed data of a string index above a numeric name",
      "page data of a numeric name below a pattern of numbers",
      "narrowed data of a pattern of numbers above a numeric name",
    ],
  },
  {
    id: "non-finite names not read through a numeric index",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Other, Map[Other]> : never;",
    replace:
      "? Other extends NonFinite ? Other extends Key ? Map[Other] : never : CoveredValue<Key, Other, Map[Other]> : never;",
    catches: [
      "page data of non-finite names below a numeric index",
      "narrowed data of non-finite names below a numeric index: toPrecision(2)",
    ],
  },
  {
    id: "a non-finite name read without the numeric index that covers it",
    file: "loozo-angular-router-_core.d.ts",
    find: "? CoveredValue<Key, Name, Map[Key]> : never;",
    replace:
      "? Name extends NonFinite ? Name extends Key ? Map[Key] : never : CoveredValue<Key, Name, Map[Key]> : never;",
    catches: [
      "page data of a numeric index below non-finite names",
      "narrowed data of a numeric index below non-finite names: toLowerCase()",
      "page data of a numeric index below a non-finite name that may be absent",
    ],
  },
  {
    id: "every pair of indexes treated as sharing names",
    file: "loozo-angular-router-_core.d.ts",
    find: "? [KeyIdentity<Key> & KeyIdentity<Other>] extends [never] ? never : Map[Other] : never : never;",
    replace: "? Map[Other] : never : never;",
    catches: [
      "page data of a symbol index below a numeric index",
      "narrowed data of a symbol index below a numeric index",
    ],
  },
  // Every key of every union member holds a callback in some member.
  {
    id: "a key without a callback checked only where every member has it",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Uncallable<New, Key = MemberKeys<New>>",
    replace: "type Uncallable<New, Key = keyof New>",
    catches: [
      "a member's key no alternative supplies by defineRoute",
      "a member's key beside a callback that no alternative supplies by extended",
      "a member's symbol key no alternative supplies by defineRoute",
      "a member's numeric key no alternative supplies by extended",
    ],
  },
  {
    id: "a key's callback looked up by its own spelling only",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Entries<New, Key extends PropertyKey> = New extends unknown ? Key extends keyof New ? New[Key] : Overlapping<DeclaredResolvers<New>, PropertyName<Key>> : never;",
    replace:
      "type Entries<New, Key extends PropertyKey> = New extends unknown ? (Key extends keyof New ? New[Key] : never) : never;",
    catches: [
      "a numeric key a quoted alternative supplies by defineRoute",
      "a quoted key a numeric alternative supplies by extended",
    ],
  },
  {
    id: "only string keys without a callback refused",
    file: "loozo-angular-router-_core.d.ts",
    find: "} & Record<Uncallable<New>, Callback>;",
    replace: "} & Record<Uncallable<New> & string, Callback>;",
    catches: [
      "a symbol key without a callback by defineRoute",
      "a numeric key without a callback by extended",
      "a member's symbol key no alternative supplies by extended",
    ],
  },
  // Resolver data has no prototype: a name like an Object method that only an index covers is
  // that index's entry, while a declared one keeps its result.
  {
    id: "Object methods read past a dictionary",
    file: "loozo-angular-router-_generated.d.ts",
    find: 'type ApparentEntries<Data> = Exclude<keyof Data & keyof ObjectConstructor["prototype"], Names<Data>>;',
    replace: "type ApparentEntries<Data> = never;",
    catches: [
      "page data of a dictionary's entries named like Object methods",
      "narrowed data of a dictionary's entries named like Object methods: view.data().toString",
      "page data of a pattern's entries named like Object methods: view.data().toString",
      "narrowed data of a dictionary below a name like an Object method",
    ],
  },
  {
    id: "declared results named like Object methods read as the dictionary's entries",
    file: "loozo-angular-router-_generated.d.ts",
    find: 'Exclude<keyof Data & keyof ObjectConstructor["prototype"], Names<Data>>',
    replace: 'keyof Data & keyof ObjectConstructor["prototype"]',
    catches: [
      "page data of callable results named like Object methods below a dictionary",
      "narrowed data of callable results named like Object methods below a dictionary",
    ],
  },
  {
    id: "Object-method entries writable",
    file: "loozo-angular-router-_generated.d.ts",
    find: "{ readonly [Key in ApparentEntries<Data>]?: IndexValue<Data, Key>; }",
    replace: "{ [Key in ApparentEntries<Data>]?: IndexValue<Data, Key>; }",
    catches: [
      "page data of a dictionary's entries named like Object methods beside a symbol resolver: view.data().toString = 1",
      "narrowed data of a dictionary's entries named like Object methods beside a symbol resolver: view.data().toString = 1",
    ],
  },
  {
    id: "Object-method entries always present",
    file: "loozo-angular-router-_generated.d.ts",
    find: "{ readonly [Key in ApparentEntries<Data>]?: IndexValue<Data, Key>; }",
    replace: "{ readonly [Key in ApparentEntries<Data>]: IndexValue<Data, Key>; }",
    catches: [
      "page data of a dictionary's entries named like Object methods beside a symbol resolver",
      "narrowed data of a dictionary's entries named like Object methods beside a symbol resolver",
    ],
  },
  {
    id: "Object-method entries read from every key",
    file: "loozo-angular-router-_generated.d.ts",
    find: "type IndexValue<Map, Key, Index = keyof Map> = Index extends keyof Map ? Key extends Index ? Map[Index] : never : never;",
    replace:
      "type IndexValue<Map, Key, Index = keyof Map> = Index extends keyof Map ? Map[Index] : never;",
    catches: [
      "page data of a dictionary's entries named like Object methods beside a symbol resolver",
      "narrowed data of a dictionary's entries named like Object methods beside a symbol resolver",
    ],
  },
  // A key is required when the map always has it, whatever its name: the old test compared `{}`'s
  // own `toString` and `valueOf` with the resolver.
  {
    id: "requiredness told by comparing with an empty object",
    file: "loozo-angular-router-_core.d.ts",
    find: "type RequiredKeys<Map> = keyof { [Key in keyof Map as {} extends Record<Key, 1> ? never : Map extends Record<Key, unknown> ? Key : never]: never; };",
    replace:
      "type RequiredKeys<Map> = keyof { [Key in keyof Map as {} extends Pick<Map, Key> ? never : Key]: never; };",
    catches: [
      "page data of resolvers that may be absent named like Object members over inherited ones",
      "narrowed data of resolvers that may be absent named like Object members over inherited ones: view.data().valueOf",
      "page data of a spread resolver that may be absent named like an Object method",
      "narrowed data of a callable resolver that may be absent named like an Object method",
      "page data of required resolvers named like Object methods over inherited ones",
      "narrowed data of a resolver below a required override named like an Object method",
    ],
  },
  {
    id: "Object's member read in place of an index entry",
    file: "loozo-angular-router-_core.d.ts",
    find: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    replace:
      ': Key extends keyof Map & keyof ObjectConstructor["prototype"] ? Map[Key] : ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;',
    catches: [
      "page data of resolvers that may be absent named like Object members below a dictionary",
      "narrowed data of a callable resolver that may be absent named like an Object method below a dictionary",
      "page data of resolvers that may be absent named like Object members below a matching pattern",
    ],
  },
  {
    id: "a hidden pattern skipped at an inherited name",
    file: "loozo-angular-router-_core.d.ts",
    find: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    replace: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, Names<Map>>;",
    catches: [
      "page data of a string index and a narrower pattern over inherited names",
      "narrowed data of a string index and a narrower pattern over inherited names",
    ],
  },
  {
    id: "a broad index skipped at an inherited name",
    file: "loozo-angular-router-_core.d.ts",
    find: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    replace: ": ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    catches: [
      "page data of a string index and a narrower pattern over inherited names",
      "narrowed data of a string index and a narrower pattern over inherited names",
    ],
  },
  {
    id: "an index hiding an optional callback at an inherited name",
    file: "loozo-angular-router-_core.d.ts",
    find: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>> | ValuesAt<Map, Key, Names<Map>>;",
    replace: ": ValuesAt<Map, Key> | ValuesAt<Map, Key, NarrowerKeys<Map>>;",
    catches: [
      "page data of an optional name and its map's pattern below inherited names",
      "narrowed data of an optional name and its map's pattern below inherited names",
      "page data of an optional name and its map's pattern below inherited names: view.data().id",
      "narrowed data of an optional name and its map's pattern below inherited names: view.data().item",
      "page data of an optional numeric name over a number index below a required name: view.data()[1]",
      "narrowed data of an optional symbol over a symbol index below a required name: view.data()[mark]",
    ],
  },
  {
    id: "an optional numeric resolver looked up only by its declared spelling",
    file: "loozo-angular-router-_core.d.ts",
    find: " | ValuesAt<Map, Key, Names<Map>>;",
    replace: " | (Key extends Names<Map> ? Map[Key & keyof Map] : never);",
    catches: [
      "page data of optional numeric resolvers spelled differently from their inherited names",
      "narrowed data of optional numeric resolvers spelled differently from their inherited names",
      "page data of optional numeric resolvers spelled differently from their inherited names: view.data()[1]",
      "narrowed data of optional numeric resolvers spelled differently from their inherited names: view.data()[1]",
      'page data of optional numeric resolvers spelled differently from their inherited names: view.data()["2"]',
      'narrowed data of optional numeric resolvers spelled differently from their inherited names: view.data()["2"]',
    ],
  },
  {
    id: "a narrower pattern skipped at an optional local name",
    file: "loozo-angular-router-_core.d.ts",
    find: "Resolved<Own[Key]> | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>) | (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); }",
    replace:
      "Resolved<Own[Key]> | (Key extends RequiredKeys<Own> ? never : Overlapping<Inherited, Key>) | (Key extends RequiredKeys<Own> ? never : {} extends Record<Key, 1> ? Resolved<Overlapping<Own, Key>> : Resolved<ValuesAt<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); }",
    catches: [
      "page data of an optional name covered by a dictionary and a narrower pattern in one map",
      "page data of an optional name covered by a dictionary and a narrower pattern in one map: view.data().itemA",
      "narrowed data of an optional name covered by a dictionary and a narrower pattern in one map",
      "narrowed data of an optional name covered by a dictionary and a narrower pattern in one map: view.data().itemA",
    ],
  },
  {
    id: "a matching index dropped at an optional local name",
    file: "loozo-angular-router-_core.d.ts",
    find: "| (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace:
      "| ({} extends Record<Key, 1> ? Resolved<Overlapping<Own, Key>> | undefined : never); } : never;",
    catches: [
      "page data of an optional name over its own map's dictionary",
      "narrowed data of an optional name over its own map's dictionary",
      "narrowed data of a dictionary over an optional name in one map",
      "page data of an optional name beside a matching pattern in one map",
      "narrowed data of optional numeric names over their map's numeric index",
    ],
  },
  {
    id: "a required local name read with its map's indexes",
    file: "loozo-angular-router-_core.d.ts",
    find: "| (Key extends RequiredKeys<Own> ? never : Resolved<Overlapping<Own, Key>>) | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    replace:
      "| Resolved<Overlapping<Own, Key>> | ({} extends Record<Key, 1> ? undefined : never); } : never;",
    catches: [
      "page data of a required name over its own map's dictionary",
      "narrowed data of a required name over its own map's dictionary",
    ],
  },
  {
    id: "a narrower pattern left out of a read through a string index",
    file: "loozo-angular-router-_core.d.ts",
    find: "? SharedIndex<Map, Key> | SharedIndex<Map, Key, NarrowerKeys<Map>> | IndexedNames<Map, Key> :",
    replace: "? SharedIndex<Map, Key> | IndexedNames<Map, Key> :",
    catches: [
      "page data of a string index and a narrower pattern in one map",
      "narrowed data of a narrower pattern and a string index in one map: toFixed(2)",
      "page data of a string index and a pattern of Object method names in one map",
    ],
  },
  {
    id: "a key's callback looked up by its raw spelling",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Entries<New, Key extends PropertyKey> = New extends unknown ? Key extends keyof New ? New[Key] : Overlapping<DeclaredResolvers<New>, PropertyName<Key>> : never;",
    replace:
      "type Entries<New, Key extends PropertyKey> = New extends unknown ? Overlapping<New, Key> : never;",
    catches: [
      "an undefined key an enum alternative supplies by defineRoute",
      "a never key an enum alternative supplies by extended",
      "a never key another enum of the same string supplies by defineRoute",
      "page data of a choice whose callback a string enum member supplies",
      "narrowed data of a choice whose callback a string enum member supplies",
    ],
  },
  {
    id: "an empty resolver map dropping the inherited data",
    file: "loozo-angular-router-_core.d.ts",
    find: "type Overlay<Inherited, Own> = keyof Own extends never ? Inherited :",
    replace: "type Overlay<Inherited, Own> = keyof Own extends never ? {} :",
    catches: [
      "page data of an empty resolver map below a typed choice",
      "narrowed data of an empty resolver map below a typed choice",
    ],
  },
  {
    id: "a resolver whose result is undefined dropped",
    file: "loozo-angular-router-_core.d.ts",
    find: "[Resolvers[Key]] extends [undefined] ? never : PropertyName<Key>",
    replace: "[Resolved<Resolvers[Key]>] extends [undefined] ? never : PropertyName<Key>",
    catches: ["page data of a choice of a callback returning undefined"],
  },
  {
    id: "data takes surplus arguments",
    file: "loozo-angular-router-_core.d.ts",
    find: 'data(data: NonNullable<Route$1["data"]>): RouteBuilder',
    replace: 'data(data: NonNullable<Route$1["data"]>, ...surplus: unknown[]): RouteBuilder',
    catches: ["a second data argument"],
  },
  {
    id: "a route copy's title takes a surplus argument",
    file: "loozo-angular-router-_core.d.ts",
    find: "title(title: string | Enrich<TitleResolver<Eff<P, Params, Parent>, Srch<Search, Parent>>, X<E, Parent, Own>>): RouteBuilder",
    replace:
      "title(title: string | Enrich<TitleResolver<Eff<P, Params, Parent>, Srch<Search, Parent>>, X<E, Parent, Own>>, surplus?: unknown): RouteBuilder",
    catches: [
      "a second title argument",
      "a second title argument on a route copy",
      "a second title argument by extended",
    ],
  },
  {
    id: "the factories take a third argument",
    file: "loozo-angular-router-_core.d.ts",
    find: "facts: UrlFacts<Path, Parent, Params, Search, Fragments, Outlet>): RouteBuilder<Path, ParentSchema<Parent>, Params, Search, {}, Fragments, unknown, EffectiveOutlet<Outlet, Parent>, never, NoExtension>;",
    replace:
      "facts: UrlFacts<Path, Parent, Params, Search, Fragments, Outlet>, surplus?: unknown): RouteBuilder<Path, ParentSchema<Parent>, Params, Search, {}, Fragments, unknown, EffectiveOutlet<Outlet, Parent>, never, NoExtension>;",
    catches: ["a third defineRoute argument"],
  },
];

// Wrong evidence rather than wrong declarations: a rejection whose only diagnostic is an unbound
// name, one reported away from its fact, or one a sibling causes, must not count. Each replaces
// one case's block, and its fix when it gives one, and names exactly what must flag it: the
// forged rejection itself when its diagnostic has the wrong kind or place, so the kind and place
// checks are each proven on their own, or only its neighbour when a sibling causes it.
const forgeries = [
  {
    id: "an unbound name in place of the offending codec",
    case: "an extra codec on a literal map",
    text: 'defineRoute("$id", { params: { id: ⟦misspelledName⟧ } });',
    fix: "numberParam",
    flags: ["case"],
  },
  {
    id: "a rejection marked away from its diagnostic",
    case: 'outlet "primary" by defineRoute',
    text: 'defineRoute(⟦"item"⟧, { outlet: "primary" });',
    // Repairing the wrong fact leaves the outlet's diagnostic, so the neighbour fails too.
    fix: '"other"',
    flags: ["case", "neighbour"],
  },
  {
    id: "a valid param beside an unknown link target",
    case: "link with a wrong param value",
    text: 'notesPage.link({ to: "absent", params: { ⟦id: 1⟧ } });',
    flags: ["neighbour"],
  },
  {
    id: "a valid param beside an unknown navigation target",
    case: "navigate with a wrong param value",
    text: 'void notesPage.navigate({ to: "absent", params: { ⟦id: 1⟧ } });',
    flags: ["neighbour"],
  },
  {
    id: "a valid param beside a wrong search list",
    case: "link with a list of numbers",
    text: "notesPage.link({ params: { ⟦id: 1⟧ }, search: { tag: [1] } });",
    fix: "id: 2",
    flags: ["neighbour"],
  },
  {
    id: "a valid param beside an undeclared fragment",
    case: "link with an undeclared fragment",
    text: 'notesPage.link({ params: { ⟦id: 1⟧ }, fragment: "typo" });',
    fix: "id: 2",
    flags: ["neighbour"],
  },
  {
    id: "a valid search list beside a wrong param",
    case: "link with a scalar for a list",
    text: 'notesPage.link({ params: { id: "1" }, search: { ⟦tag: ["a"]⟧ } });',
    fix: 'tag: ["z"]',
    flags: ["neighbour"],
  },
  {
    id: "a valid list element beside a wrong one",
    case: "createUrl with a list of numbers",
    text: 'createUrl(notes, { params: { id: 1 }, search: { tag: [⟦"a"⟧, 42] } });',
    fix: '"z"',
    flags: ["neighbour"],
  },
  // A union holding an index refused whatever its keys must not count: judged with exact optional
  // property types, a union with no index and no inherited key is accepted, so the case flags.
  {
    id: "a union member's index case whose union is the only cause",
    case: "a search map with a union member with a number index beside key 0 below owner by defineRoute",
    text: 'type C = typeof stringParam;\ndeclare const codecs: { y: C } | { x: C };\ndefineRoute("item", { parent: owner, search: ⟦codecs⟧ });',
    exactOptional: true,
    flags: ["case"],
  },
  {
    id: "a valid operand inside a wrong param value",
    case: "createUrl with a wrong param value",
    text: 'createUrl(notes, { params: { id: ⟦1⟧ + "str" } });',
    fix: "2",
    flags: ["neighbour"],
  },
];

const { text, blocks } = layout();

/** One resolution and exact optional mode: every case against its expected verdict. */
function judgeMode({ resolution, exactOptional }) {
  const label = `${resolution}, exact optional properties ${exactOptional ? "on" : "off"}`;
  const { wrong, stray } = judge(compile(resolution, exactOptional, text), blocks, exactOptional);
  const judged = blocks.filter((block) => block.entry.expect(exactOptional) !== "skip").length;
  const skipped = blocks.length - judged;
  const lines = [
    `compiler: ${label}: ${judged - wrong.length} of ${judged} cases agree${skipped ? `, ${skipped} judged in the other mode only` : ""}`,
  ];

  for (const item of stray) {
    lines.push(`  stray diagnostic ${item}`);
  }

  for (const item of wrong) {
    lines.push(`  ${item.id}: expected ${item.expected}, saw [${item.seen.join("; ")}]`);
  }

  return { failed: stray.length > 0 || wrong.length > 0, lines };
}

/**
 * The diagnostics TypeScript reports in one declaration file itself, checked with
 * `skipLibCheck` off: a calibration must change the declarations it names and stay well-typed,
 * or it could notice cases through the compiler's error recovery instead of the wrong rule.
 */
function declarationErrors(path, source) {
  const configPath = join(tests, "tsconfig.nodenext.json");
  const config = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, tests);
  const options = { ...parsed.options, skipLibCheck: false };
  const host = ts.createCompilerHost(options, true);
  const read = host.getSourceFile.bind(host);
  const id = identity(path);

  host.getSourceFile = (fileName, version, ...rest) =>
    identity(fileName) === id
      ? ts.createSourceFile(fileName, source, version, true, ts.ScriptKind.TS)
      : read(fileName, version, ...rest);

  const program = ts.createProgram([path], options, host);
  const file = program.getSourceFiles().find((each) => identity(each.fileName) === id);

  if (file === undefined) {
    throw new Error(`compiler: ${id} was never compiled from memory`);
  }

  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map(
    (diagnostic) => `TS${diagnostic.code}`,
  );
}

/** A built declaration file is clean, so a calibration's own diagnostic is its own. */
function checkDeclarations({ file }) {
  const path = join(types, file);
  const errors = declarationErrors(path, readFileSync(path, "utf8"));

  if (errors.length > 0) {
    return { failed: true, lines: [`compiler: ${file} as built reports ${errors.join(", ")}`] };
  }

  return { failed: false, lines: [] };
}

/** One wrong declaration: it must stay well-typed, and the cases it names must notice it. */
function calibrate({ index }) {
  const calibration = calibrations[index];
  const path = join(types, calibration.file);
  const original = readFileSync(path, "utf8");
  const at = original.indexOf(calibration.find);

  if (at < 0 || original.indexOf(calibration.find, at + 1) >= 0) {
    return {
      failed: true,
      lines: [`compiler: calibration "${calibration.id}" doesn't apply once`],
    };
  }

  const changed = original.replace(calibration.find, () => calibration.replace);
  const exactOptional = calibration.exactOptional ?? false;
  const errors = declarationErrors(path, changed);

  if (errors.length > 0) {
    return {
      failed: true,
      lines: [`compiler: calibration "${calibration.id}" is ill-typed: ${errors.join(", ")}`],
    };
  }

  const { wrong } = judge(
    compile("nodenext", exactOptional, text, new Map([[path, changed]])),
    blocks,
    exactOptional,
  );
  const noticed = new Set(wrong.map((item) => item.id));
  const missed = calibration.catches.filter((id) => !noticed.has(id));
  const lines = [`compiler: calibration "${calibration.id}": ${wrong.length} cases notice it`];

  if (missed.length > 0) {
    lines.push(`  not noticed by ${missed.join("; ")}`);
  }

  return { failed: missed.length > 0, lines };
}

/** One forged case: the harness must flag exactly the blocks the forgery names. */
function forge({ index }) {
  const forgery = forgeries[index];
  const forgedCase = cases.findIndex((entry) => entry.id === forgery.case);

  if (forgedCase < 0) {
    return { failed: true, lines: [`compiler: forgery "${forgery.id}" names no case`] };
  }

  const forged = cases.map((entry, at) =>
    at === forgedCase ? { ...entry, text: forgery.text, fix: forgery.fix ?? entry.fix } : entry,
  );
  const swapped = layout(expand(forged));
  const exactOptional = forgery.exactOptional ?? false;
  const { wrong } = judge(
    compile("nodenext", exactOptional, swapped.text),
    swapped.blocks,
    exactOptional,
    swapped.text,
  );
  const pair = { case: forgery.case, neighbour: `${forgery.case} (neighbour)` };
  const flagged = Object.keys(pair).filter((name) => wrong.some((item) => item.id === pair[name]));
  const refused = flagged.join() === forgery.flags.join();

  return {
    failed: !refused,
    lines: [
      `compiler: forgery "${forgery.id}": ${refused ? "refused" : `flagged by [${flagged.join(", ")}], not [${forgery.flags.join(", ")}]`}`,
    ],
  };
}

const kindsOfJob = { mode: judgeMode, declarations: checkDeclarations, calibrate, forge };

function listJobs() {
  const jobs = [];

  for (const resolution of ["nodenext", "bundler"]) {
    for (const exactOptional of [false, true]) {
      jobs.push({ kind: "mode", resolution, exactOptional });
    }
  }

  for (const file of new Set(calibrations.map((calibration) => calibration.file))) {
    jobs.push({ kind: "declarations", file });
  }

  // The platform jobs still check every consumer case and the built declarations above.
  if (process.env.ROUTER_COMPILER_SCOPE !== "consumers") {
    jobs.push(...calibrations.map((_, index) => ({ kind: "calibrate", index })));
    jobs.push(...forgeries.map((_, index) => ({ kind: "forge", index })));
  }

  return jobs;
}

/** This runner's share of the jobs: every `total`th one, so each share mixes all the kinds. */
function selectShard(jobs) {
  const shard = process.env.ROUTER_COMPILER_SHARD;

  if (!shard) {
    return jobs;
  }

  const [, current, total] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(shard) ?? []).map(Number);

  // More shares than jobs would leave some empty, and an empty one would pass.
  if (!(current <= total && total <= jobs.length)) {
    throw new Error(
      `compiler: ROUTER_COMPILER_SHARD must be "<current>/<total>", with at most ${jobs.length} shares, not "${shard}"`,
    );
  }

  return jobs.filter((_, index) => index % total === current - 1);
}

if (isMainThread) {
  const allJobs = listJobs();
  const jobs = selectShard(allJobs);

  console.log(
    `compiler: TypeScript ${ts.version}, ${cases.length} cases, ${blocks.length} blocks with the derived neighbours, ${jobs.length} of ${allJobs.length} jobs`,
  );

  for (const { failed, lines } of await runInWorkers(new URL(import.meta.url), jobs)) {
    for (const line of lines) {
      console.log(line);
    }

    if (failed) {
      process.exitCode = 1;
    }
  }
} else {
  serve(parentPort, (job) => kindsOfJob[job.kind](job));
}
