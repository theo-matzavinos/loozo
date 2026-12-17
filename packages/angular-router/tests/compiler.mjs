// Compiles the consumer snippets of compiler-cases.mjs against the built declarations with the
// installed TypeScript, in NodeNext and Bundler resolution with exact optional property types
// off and on, and compares each block with its expected verdict. Then it compiles them again
// against deliberately wrong declarations, one at a time, and requires the cases each one
// names to notice it: type aliases vanish from emitted JavaScript, so the oracle gap check
// can't mutate them.
//
// A diagnostic counts by its span and kind, never by its message text. A rejection needs a
// diagnostic of the expected kind at its marked fact: touching the fact (on it, inside it, or on
// its containing argument), or, for a failed overload set, anywhere inside the innermost call
// that holds the fact. Every other diagnostic of the block must be there too. Diagnostics
// outside every block (the imports, the shared declarations) fail the run.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { cases, preamble } from "./compiler-cases.mjs";

const tests = dirname(fileURLToPath(import.meta.url));
const types = join(tests, "../dist/types");
// Never written: the compiler host serves it from memory.
const caseFile = join(tests, "compiler-cases.generated.ts");

// Diagnostic kinds, by TypeScript's diagnostic code: the error families a rejection may name.
const kinds = {
  // Not assignable (a computed property's value included), no overload matches, excess or
  // missing property.
  assign: new Set([2322, 2345, 2353, 2375, 2379, 2418, 2559, 2561, 2739, 2740, 2741, 2769]),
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

/** The case file's text, each case in a namespace of its own, with its block and fact spans. */
function layout(entries = cases) {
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

  host.getSourceFile = (fileName, version, ...rest) => {
    if (fileName === caseFile) {
      return ts.createSourceFile(fileName, text, version, true, ts.ScriptKind.TS);
    }

    if (overlays.has(fileName)) {
      return ts.createSourceFile(fileName, overlays.get(fileName), version, true, ts.ScriptKind.TS);
    }

    const key = `${fileName}\0${JSON.stringify(version)}`;

    if (!sources.has(key)) {
      sources.set(key, read(fileName, version, ...rest));
    }

    return sources.get(key);
  };
  host.fileExists = (fileName) => fileName === caseFile || ts.sys.fileExists(fileName);

  const program = ts.createProgram([caseFile], options, host);

  return ts.getPreEmitDiagnostics(program);
}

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
    const block = blocks.find(
      (b) => diagnostic.file?.fileName === caseFile && at >= b.start && at < b.end,
    );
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
    find: "type LocalData<Resolvers> = { readonly [Key in keyof Resolvers]: Resolved<Resolvers[Key]>; };",
    replace: "type LocalData<Resolvers> = { readonly [Key in keyof Resolvers]: any; };",
    catches: ["page data of a number", "a number: subscribe on the page"],
  },
  {
    id: "resolver data collapsed to never",
    file: "loozo-angular-router-_core.d.ts",
    find: "type LocalData<Resolvers> = { readonly [Key in keyof Resolvers]: Resolved<Resolvers[Key]>; };",
    replace: "type LocalData<Resolvers> = { readonly [Key in keyof Resolvers]: never; };",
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
    find: "Record<OwnedKeys<keyof Search, keyof SearchOf<Parent>>, never>",
    replace: "Record<Extract<keyof Search, keyof SearchOf<Parent>>, never>",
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
    replace: 'Lowercase<Name> extends "primary" ? false',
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
    find: "false extends OutletSpelling<Exclude<Outlet, undefined>> ? never : unknown",
    replace: "true extends OutletSpelling<Exclude<Outlet, undefined>> ? unknown : never",
    catches: [
      "outlet type a union with primary by defineRoute",
      "outlet type a union with an illegal name by extended",
    ],
  },
  {
    id: "an own __proto__ resolver admitted",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Record<Extract<keyof New, "__proto__">, never>',
    replace: "unknown",
    catches: [
      "a computed __proto__ resolver by defineRoute",
      "a __proto__ resolver through a constant",
    ],
  },
  {
    id: "every Object prototype name refused as a resolver",
    file: "loozo-angular-router-_core.d.ts",
    find: 'Record<Extract<keyof New, "__proto__">, never>',
    replace:
      'Record<Extract<keyof New, "__proto__" | "constructor" | "toString" | "valueOf" | "hasOwnProperty">, never>',
    catches: ["an ordinary resolver name constructor", "an ordinary resolver name toString"],
  },
];

// Wrong evidence rather than wrong declarations: a rejection whose only diagnostic is an unbound
// name, or one reported away from its fact, must not count.
const forgeries = [
  {
    id: "an unbound name in place of the offending codec",
    case: "an extra codec on a literal map",
    text: 'defineRoute("$id", { params: { id: ⟦misspelledName⟧ } });',
  },
  {
    id: "a rejection marked away from its diagnostic",
    case: 'outlet "primary" by defineRoute',
    text: 'defineRoute(⟦"item"⟧, { outlet: "primary" });',
  },
];

const { text, blocks } = layout();
let failed = false;

console.log(`compiler: TypeScript ${ts.version}, ${cases.length} cases`);

for (const resolution of ["nodenext", "bundler"]) {
  for (const exactOptional of [false, true]) {
    const label = `${resolution}, exact optional properties ${exactOptional ? "on" : "off"}`;
    const { wrong, stray } = judge(compile(resolution, exactOptional, text), blocks, exactOptional);

    console.log(
      `compiler: ${label}: ${blocks.length - wrong.length} of ${blocks.length} cases agree`,
    );

    for (const item of stray) {
      failed = true;
      console.log(`  stray diagnostic ${item}`);
    }

    for (const item of wrong) {
      failed = true;
      console.log(`  ${item.id}: expected ${item.expected}, saw [${item.seen.join("; ")}]`);
    }
  }
}

for (const calibration of calibrations) {
  const path = join(types, calibration.file);
  const original = readFileSync(path, "utf8");
  const at = original.indexOf(calibration.find);

  if (at < 0 || original.indexOf(calibration.find, at + 1) >= 0) {
    failed = true;
    console.log(`compiler: calibration "${calibration.id}" doesn't apply once`);

    continue;
  }

  const changed = original.replace(calibration.find, calibration.replace);
  const { wrong } = judge(
    compile("nodenext", false, text, new Map([[path, changed]])),
    blocks,
    false,
  );
  const noticed = new Set(wrong.map((item) => item.id));
  const missed = calibration.catches.filter((id) => !noticed.has(id));

  console.log(`compiler: calibration "${calibration.id}": ${wrong.length} cases notice it`);

  if (missed.length > 0) {
    failed = true;
    console.log(`  not noticed by ${missed.join("; ")}`);
  }
}

for (const forgery of forgeries) {
  const index = cases.findIndex((entry) => entry.id === forgery.case);
  const forged = cases.map((entry, at) =>
    at === index ? { ...entry, text: forgery.text } : entry,
  );
  const swapped = layout(forged);
  const { wrong } = judge(
    compile("nodenext", false, swapped.text),
    swapped.blocks,
    false,
    swapped.text,
  );
  const refused = wrong.some((item) => item.id === forgery.case);

  console.log(`compiler: forgery "${forgery.id}": ${refused ? "refused" : "accepted"}`);

  if (!refused) {
    failed = true;
  }
}

if (failed) {
  process.exitCode = 1;
}
