// The compiler model: consumer snippets and the verdict the type contract gives each one,
// derived from SPEC §2–§9 and the router 1.0 decisions, never from what the compiler reports.
// `compiler.mjs` compiles them against the built declarations and compares.
//
// A case is one statement block. `accept` means no diagnostic inside it. A rejection marks its
// offending fact with ⟦ ⟧, names the kind of error (`kinds` in compiler.mjs), and gives `fix`:
// the text that replaces the marked fact, and nothing else, to make the block valid. A
// diagnostic of that kind must lie at the fact (touching it, on its property, or, for a failed
// overload set, in its call), every other diagnostic of the block must too, and compiler.mjs
// derives the rejection's neighbour from the rejection itself, with only the fact repaired, and
// requires it to be accepted. So an unbound name, or an error on a sibling argument, property
// or list element, can't stand in for the rejection.

/** The shared declarations every block can use. */
export const preamble = `import {
  arrayParam,
  createUrl,
  defineRoute,
  localeUrls,
  numberParam,
  stringParam,
  withFallback,
} from "@loozo/angular-router";
import { defineDestination, routeOf, type RouteSchema } from "@loozo/angular-router/_core";
import type { ActiveRoute, Handle } from "@loozo/angular-router/_generated";
import { RedirectCommand } from "@angular/router";
import { of, type Observable } from "rxjs";
import { defineRoute as extended } from "./extension/index.js";

type Equal<L, R> = (<T>() => T extends L ? 1 : 2) extends <T>() => T extends R ? 1 : 2 ? true : false;
declare function exact<T extends true>(): void;
// Flattens an intersection and keeps each key's readonly and optional modifiers.
type Flat<T> = { [K in keyof T]: T[K] };
declare const redirected: RedirectCommand;
declare const coin: boolean;
// Typed values: a literal in a union keeps its literal type, so the shapes use these instead.
declare const n: number;
declare const text: string;
declare function later<T>(value: T): Promise<T>;
declare function thenable<T>(value: T): PromiseLike<T>;
declare const asyncCodec: { parse(raw: string): Promise<number>; stringify(value: number): string };

const notes = defineRoute("notes/$id", {
  params: { id: numberParam },
  search: { tag: arrayParam(stringParam), q: stringParam, page: withFallback(numberParam, 1) },
  fragments: ["summary", "top"],
});
const notesDestination = defineDestination(
  "notes/$id",
  {
    params: { id: numberParam },
    search: { tag: arrayParam(stringParam), q: stringParam, page: withFallback(numberParam, 1) },
    fragments: ["summary", "top"],
  },
  "notes",
);
const home = defineRoute("", {});
const homeDestination = defineDestination("", {}, "home");
const chat = defineRoute("chat/$room", { outlet: "chat", params: { room: stringParam } });
const chatDestination = defineDestination(
  "chat/$room",
  { outlet: "chat", params: { room: stringParam } },
  "chat",
);
const edit = defineRoute("edit", { parent: notes });
declare const notesPage: Handle<typeof notes>;
declare const homePage: Handle<typeof home>;
declare const chatPage: Handle<typeof chat>;
declare const editPage: Handle<typeof edit, typeof notesDestination>;
declare const active: ActiveRoute<{
  notes: { schema: RouteSchema<typeof notes> };
  home: { schema: RouteSchema<typeof home> };
}>;
const docs = defineRoute("docs/$rest[]", { params: { rest: stringParam } });
const owner = defineRoute("", { search: { 0: numberParam, q: stringParam } });
const spelledOwner = defineRoute("", { search: { "1": numberParam } });
const middle = defineRoute("middle", { parent: owner });
const inbox = defineRoute("inbox", { outlet: "chat" });
`;

export const cases = [];

function accept(id, rule, text) {
  cases.push({ id, rule, text, expect: () => "accept" });
}

/** A rejection, its offending fact marked, and `fix`, which repairs that fact alone. */
function reject(id, rule, text, fix, kind) {
  cases.push({ id, rule, text, fix, expect: () => kind });
}

/**
 * A rejection judged only with exact optional property types on, as is its neighbour: for a
 * rule the other mode can't show because it rejects the repaired neighbour too.
 */
function rejectWhereExact(id, rule, text, fix, kind) {
  cases.push({ id, rule, text, fix, expect: (exactOptional) => (exactOptional ? kind : "skip") });
}

/** A rejection of `template` with `§` as `⟦bad⟧`, which `good` repairs. */
function swap(id, rule, template, good, bad, kind) {
  reject(
    id,
    rule,
    template.replace("§", () => `⟦${bad}⟧`),
    good,
    kind,
  );
}

// ---------------------------------------------------------------- Rule 1: declarations
// SPEC §3: the path grammar. A literal path the grammar rejects is the argument's error.
for (const [good, bad] of [
  ["a/b", "a//b"],
  ["a", "/a"],
  ["a", "a/"],
  ["a/b", "a/./b"],
  ["a/b", "a/../b"],
  ["x", "*"],
  ["x", "**"],
  ["x", ":id"],
  ["a.b", "."],
  [".well-known", ".."],
  ["a b/é", "a b//é"],
]) {
  for (const factory of ["defineRoute", "extended"]) {
    swap(
      `path ${JSON.stringify(bad)} by ${factory}`,
      1,
      `${factory}(§, {});`,
      `"${good}"`,
      `"${bad}"`,
      "assign",
    );
  }
}

// Placeholder names and the catchall: the facts are cast away so only the path is judged.
for (const [good, bad] of [
  ["$id", "$__proto__"],
  ["a/$rest[]", "$rest[]/a"],
  ["a/$rest[]", "$rest[]/$rest[]"],
  ["$id/$id", "$id/$id[]"],
  ["$id", "$"],
]) {
  swap(
    `placeholder path ${JSON.stringify(bad)}`,
    1,
    "defineRoute(§, {} as never);",
    `"${good}"`,
    `"${bad}"`,
    "assign",
  );
}

// SPEC §2: local params cover exactly the local placeholders, through a literal or a variable.
swap(
  "an extra codec on a literal map",
  1,
  'defineRoute("$id", { params: { id: numberParam§ } });',
  "",
  ", extra: stringParam",
  "assign",
);
reject(
  "an extra codec on a variable map",
  1,
  'const map = { id: numberParam, extra: stringParam };\ndefineRoute("$id", { ⟦params: map⟧ });',
  "params: { id: numberParam }",
  "assign",
);
swap(
  "a missing codec",
  1,
  'defineRoute("$id/$slug", { § });',
  "params: { id: numberParam, slug: stringParam }",
  "params: { id: numberParam }",
  "assign",
);
swap(
  "params on a static path",
  1,
  'defineRoute("a", { § });',
  "fragments: []",
  "params: {}",
  "assign",
);
swap(
  "an asynchronous path codec",
  1,
  'defineRoute("$id", { params: { § } });',
  "id: numberParam",
  "id: asyncCodec",
  "assign",
);
swap(
  "an asynchronous search codec",
  1,
  'defineRoute("a", { search: { § } });',
  "q: numberParam",
  "q: asyncCodec",
  "assign",
);
swap(
  "a fallback path codec",
  1,
  'defineRoute("$id", { params: { § } });',
  "id: numberParam",
  "id: withFallback(numberParam, 1)",
  "assign",
);
swap(
  "an array path codec",
  1,
  'defineRoute("$id", { params: { § } });',
  "id: numberParam",
  "id: arrayParam(numberParam)",
  "assign",
);
swap("a catchall parent", 1, 'defineRoute("c", { § });', "parent: notes", "parent: docs", "assign");
// The path and the map both name the placeholder, so the fact is the whole declaration.
reject(
  "an inherited param redeclared",
  1,
  'defineRoute(⟦"c/$x/$id", { parent: notes, params: { x: numberParam, id: numberParam } }⟧);',
  '"c/$x", { parent: notes, params: { x: numberParam } }',
  "assign",
);
swap(
  "an unknown URL facts key",
  1,
  'defineRoute("a", { § });',
  "fragments: []",
  "children: []",
  "assign",
);

// SPEC §2 "Parent composition" and the search names decision: an inherited search key is one
// JavaScript property name, so 0 and "0" are one key and "00", "-0", "01", "1.0" are others.
for (const [parent, key] of [
  ["owner", '"0"'],
  ["owner", "0"],
  ["owner", '"q"'],
  ["middle", '"0"'],
  ["middle", "0"],
  ["spelledOwner", "1"],
  ["spelledOwner", '"1"'],
]) {
  swap(
    `inherited search key ${key} below ${parent}`,
    1,
    `defineRoute("item", { parent: ${parent}, search: { § } });`,
    '"00": stringParam',
    `${key}: stringParam`,
    "assign",
  );
}

for (const key of ['"00"', '"-0"', '"01"', '"1.0"', '"0 "', "10", "1"]) {
  accept(
    `a distinct search name ${key} below owner`,
    1,
    `defineRoute("item", { parent: owner, search: { ${key}: stringParam } });`,
  );
}

// A union of search maps: each member's keys are checked, so one member that redeclares an
// inherited key is enough.
for (const [parent, key] of [
  ["owner", "0"],
  ["owner", '"0"'],
  ["spelledOwner", "1"],
]) {
  reject(
    `a search union with inherited key ${key} below ${parent}`,
    1,
    `declare const codecs: { ${key}: typeof stringParam } | { x: typeof stringParam };\ndefineRoute("item", { parent: ${parent}, search: ⟦codecs⟧ });`,
    'null as unknown as { "00": typeof stringParam }',
    "assign",
  );
}

// A search map TypeScript widens to the broad codec map, an inline conditional or a union with a
// string index, still can't hold an inherited key; a valid conditional and a map known only by
// its index stay legal.
for (const [parent, key, other] of [
  ["owner", "q", "z"],
  ["owner", '"0"', "x"],
]) {
  reject(
    `an inline conditional search with inherited key ${key} below ${parent}`,
    1,
    `defineRoute("item", { parent: ${parent}, search: ⟦coin ? { ${key}: stringParam } : { ${other}: stringParam }⟧ });`,
    `{ ${other}: stringParam }`,
    "assign",
  );
}

// A named map or a number index. Both modes admit the same union without the inherited key.
reject(
  "a search union of an inherited key and a number index",
  1,
  'declare const codecs: { q: typeof stringParam } | Record<number, typeof stringParam>;\ndefineRoute("item", { parent: owner, search: ⟦codecs⟧ });',
  "null as unknown as { x: typeof stringParam } | Record<number, typeof stringParam>",
  "assign",
);
accept(
  "a valid inline conditional search below owner",
  1,
  'defineRoute("item", { parent: owner, search: coin ? { a: stringParam } : { "00": stringParam } });',
);
accept(
  "a search map known only by a string index below owner",
  1,
  'declare const codecs: Record<string, typeof stringParam>;\ndefineRoute("item", { parent: owner, search: codecs });',
);

// An index signature (number, a numeric or other template pattern) hides a named key beside it
// from `keyof`, so a map with one is checked against every inherited name, in any union member.
const ancestors = {
  owner: "{ 0: numberParam, q: stringParam }",
  spelledOwner: '{ "1": numberParam }',
};

// In the two unions here one member has both an index and a named key. Without exact optional
// properties even their repaired neighbours are refused, so only exact mode can judge them.
for (const [label, type, parent, valid = '{ "00": C }'] of [
  ["a number index beside key 0", "Record<number, C> & { 0: C }", "owner"],
  ['a number index beside key "1"', 'Record<number, C> & { "1": C }', "spelledOwner"],
  ['a numeric pattern index beside key "1"', 'Record<`${number}`, C> & { "1": C }', "spelledOwner"],
  ["a pattern index beside the key q it covers", "Record<`q${string}`, C> & { q: C }", "owner"],
  [
    "a union member with a number index beside key 0",
    "(Record<number, C> & { 0: C }) | { x: C }",
    "owner",
    "(Record<number, C> & { 1: C }) | { x: C }",
  ],
  [
    "a union member with a pattern index beside the key q",
    "(Record<`q${string}`, C> & { q: C }) | { x: C }",
    "owner",
    "(Record<`q${string}`, C> & { qa: C }) | { x: C }",
  ],
]) {
  const codecs = `type C = typeof stringParam;\ndeclare const codecs: ${type};\n`;
  const refuse = type.includes(" | ") ? rejectWhereExact : reject;

  for (const factory of ["defineRoute", "extended"]) {
    refuse(
      `a search map with ${label} below ${parent} by ${factory}`,
      1,
      `${codecs}${factory}("item", { parent: ${parent}, search: ⟦codecs⟧ });`,
      `null as unknown as ${valid}`,
      "assign",
    );
  }

  refuse(
    `a destination search map with ${label} below ${parent}`,
    1,
    `${codecs}const parent = defineDestination("", { search: ${ancestors[parent]} }, "parent");\ndefineDestination("item", { parent, search: ⟦codecs⟧ }, "item");`,
    `null as unknown as ${valid}`,
    "assign",
  );
}

accept(
  "indexed search maps without an inherited key below owner",
  1,
  `type C = typeof stringParam;
declare const numbered: Record<number, C> & { 1: C };
declare const patterned: Record<\`x\${string}\`, C> & { xq: C };
declare const opaque: Record<number, C>;
const parent = defineDestination("", { search: ${ancestors.owner} }, "parent");
${["numbered", "patterned", "opaque"]
  .map(
    (search) => `defineRoute("item", { parent: owner, search: ${search} });
extended("item", { parent: owner, search: ${search} });
defineDestination("item", { parent, search: ${search} }, "item");`,
  )
  .join("\n")}`,
);

// Every object has Object's methods, so an inherited key named like one (`constructor`,
// `toString`, `valueOf`, `hasOwnProperty`) is no reason to refuse an indexed map; a codec at that
// name, callable or not, still is.
const methods =
  "{ constructor: stringParam, toString: stringParam, valueOf: stringParam, hasOwnProperty: stringParam }";
const methodOwners = `type C = typeof stringParam;
const methods = defineRoute("", { search: ${methods} });
const below = defineRoute("m", { parent: methods });
const parent = defineDestination("", { search: ${methods} }, "parent");
`;

accept(
  "indexed search maps below an owner of Object's method names",
  1,
  `${methodOwners}declare const numbered: Record<number, C>;
declare const patterned: Record<\`c\${string}\`, C>;
declare const digits: Record<\`\${number}\`, C>;
declare const broad: Record<string, C>;
${[
  "numbered",
  "patterned",
  "digits",
  "broad",
  "{ 1: stringParam }",
  "coin ? { x: stringParam } : { z: stringParam }",
]
  .map(
    (search) => `defineRoute("item", { parent: methods, search: ${search} });
extended("item", { parent: below, search: ${search} });
defineDestination("item", { parent, search: ${search} }, "item");`,
  )
  .join("\n")}`,
);

for (const [label, type, valid] of [
  [
    "a pattern index beside a constructor codec",
    "Record<`c${string}`, C> & { constructor: C }",
    "Record<`c${string}`, C>",
  ],
  [
    "a string index beside a callable constructor codec",
    "Record<string, C> & { constructor: C & Function }",
    "Record<string, C>",
  ],
  [
    "a number index beside a toString codec",
    "Record<number, C> & { toString: C }",
    "Record<number, C>",
  ],
]) {
  const codecs = `${methodOwners}declare const codecs: ${type};\n`;

  reject(
    `a search map with ${label} below methods by defineRoute`,
    1,
    `${codecs}defineRoute("item", { parent: methods, search: ⟦codecs⟧ });`,
    `null as unknown as ${valid}`,
    "assign",
  );
  reject(
    `a search map with ${label} below a child of methods by extended`,
    1,
    `${codecs}extended("item", { parent: below, search: ⟦codecs⟧ });`,
    `null as unknown as ${valid}`,
    "assign",
  );
  reject(
    `a destination search map with ${label} below methods`,
    1,
    `${codecs}defineDestination("item", { parent, search: ⟦codecs⟧ }, "item");`,
    `null as unknown as ${valid}`,
    "assign",
  );
}

for (const factory of ["defineRoute", "extended"]) {
  swap(
    `a literal constructor codec below methods by ${factory}`,
    1,
    `${methodOwners}${factory}("item", { parent: methods, search: { § } });`,
    "built: stringParam",
    "constructor: stringParam",
    "assign",
  );
  reject(
    `a search union member with a constructor codec beside a number index by ${factory}`,
    1,
    `${methodOwners}declare const codecs: { constructor: C } | Record<number, C>;\n${factory}("item", { parent: methods, search: ⟦codecs⟧ });`,
    "null as unknown as { built: C } | Record<number, C>",
    "assign",
  );
}

swap(
  "an inline conditional search with a constructor codec below methods",
  1,
  `${methodOwners}defineRoute("item", { parent: methods, search: § });`,
  "coin ? { built: stringParam } : { x: stringParam }",
  "coin ? { constructor: stringParam } : { x: stringParam }",
  "assign",
);

accept(
  "an inherited numeric search key keeps its spelling",
  1,
  'const item = defineRoute("item", { parent: owner, search: { "00": stringParam } });\nexact<Equal<keyof NonNullable<typeof item.__search>, 0 | "q" | "00">>();',
);

// SPEC §2 "Named outlets" and the outlet names decision: a known name, or a union of known
// names, each a letter then letters, digits, "-" or "_", and not "primary".
for (const name of [
  "chat",
  "Chat_2-x",
  "Primary",
  "a",
  "Z9",
  "b-",
  "c_",
  "PRIMARY",
  "x".repeat(200),
]) {
  for (const factory of ["defineRoute", "extended"]) {
    accept(
      `outlet ${JSON.stringify(name).slice(0, 12)} by ${factory}`,
      1,
      `${factory}("item", { outlet: ${JSON.stringify(name)} });`,
    );
  }
}

for (const name of [
  "primary",
  "",
  "1chat",
  "bad.name",
  "-x",
  "_x",
  "ch at",
  "chat!",
  "é",
  "chat/",
  "(chat)",
  "chat:x",
]) {
  for (const factory of ["defineRoute", "extended"]) {
    swap(
      `outlet ${JSON.stringify(name)} by ${factory}`,
      1,
      `${factory}("item", { outlet: § });`,
      '"chat"',
      JSON.stringify(name),
      "assign",
    );
  }
}

// The whole printable ASCII alphabet, generated from the grammar rather than listed: every
// letter first, every letter, digit, "-" and "_" after one, and every other character in either
// place refused.
const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const letter = (c) => /^[A-Za-z]$/.test(c);
const later = (c) => letter(c) || /^[0-9_-]$/.test(c);

accept(
  "every ASCII letter first in an outlet name",
  1,
  printable
    .filter(letter)
    .map((c) => `defineRoute("item", { outlet: ${JSON.stringify(c)} });`)
    .join("\n"),
);
accept(
  "every later outlet character",
  1,
  printable
    .filter(later)
    .map((c) => `defineRoute("item", { outlet: ${JSON.stringify(`a${c}`)} });`)
    .join("\n"),
);

for (const c of printable.filter((c) => !letter(c))) {
  swap(
    `outlet character ${JSON.stringify(c)} first`,
    1,
    'defineRoute("item", { outlet: § });',
    '"chat"',
    JSON.stringify(`${c}a`),
    "assign",
  );
}

for (const c of printable.filter((c) => !later(c))) {
  swap(
    `outlet character ${JSON.stringify(c)} later`,
    1,
    'defineRoute("item", { outlet: § });',
    '"chat"',
    JSON.stringify(`a${c}`),
    "assign",
  );
}

for (const [label, good, bad] of [
  ["a union with primary", '"chat" | "side"', '"chat" | "primary"'],
  ["a union with an illegal name", '"chat" | "side"', '"chat" | "si de"'],
  ["a plain string", '"chat"', "string"],
  ["a pattern", '"chat-1"', "`chat-${string}`"],
  ["a numeric pattern", '"x1"', "`x${number}`"],
]) {
  for (const factory of ["defineRoute", "extended"]) {
    reject(
      `outlet type ${label} by ${factory}`,
      1,
      `const name = null as unknown as ${bad};\n${factory}("item", { outlet: ⟦name⟧ });`,
      `null as unknown as ${good}`,
      "assign",
    );
  }
}

reject("an outlet on an empty path", 1, 'defineRoute("", { ⟦outlet: "chat"⟧ });', "", "assign");
swap(
  "an outlet below a branch",
  1,
  'defineRoute("x", { parent: inbox§ });',
  "",
  ', outlet: "side"',
  "assign",
);
swap(
  "search in a branch",
  1,
  'defineRoute("x", { outlet: "side"§ });',
  "",
  ", search: { q: stringParam }",
  "assign",
);
swap(
  "fragments below a branch",
  1,
  'defineRoute("x", { parent: inbox§ });',
  "",
  ', fragments: ["a"]',
  "assign",
);
// A present outlet is a name. With exact optional property types an explicit undefined is a
// type error; without them TypeScript adds undefined to every optional property, so it can't be.
reject(
  "an outlet that may be undefined",
  1,
  'declare const name: "chat" | undefined;\ndefineRoute("item", { outlet: ⟦name⟧ });',
  '"chat"',
  "assign",
);
cases.at(-1).expect = (exactOptional) => (exactOptional ? "assign" : "accept");
reject(
  "an explicitly undefined outlet",
  1,
  'defineRoute("item", { outlet: ⟦undefined⟧ });',
  '"chat"',
  "assign",
);
cases.at(-1).expect = (exactOptional) => (exactOptional ? "assign" : "accept");
accept(
  "an omitted outlet is the primary outlet",
  1,
  'const item = defineRoute("item", {});\nexact<Equal<typeof item.__outlet, undefined>>();',
);
accept(
  "a known outlet union stays on the route",
  1,
  'const name = null as unknown as "chat" | "side";\nconst item = defineRoute("item", { outlet: name });\nexact<Equal<NonNullable<typeof item.__outlet>, "chat" | "side">>();',
);

// A resolver callback takes its inputs from the route: the name rule below leaves them typed.
for (const factory of ["defineRoute", "extended"]) {
  accept(
    `resolver callbacks typed by their route by ${factory}`,
    1,
    `const route = ${factory}("items/$id", { params: { id: numberParam }, search: { q: stringParam } }).resolve({\n  item: ({ params, search }) => ({ id: params.id, q: search.q }),\n  whole: (inputs) => inputs.params.id,\n});\ndeclare const page: Handle<typeof route>;\nexact<Equal<Flat<ReturnType<typeof page.data>>, { readonly item: { id: number; q: string | undefined }; readonly whole: number }>>();`,
  );
}

// The resolver name decision: an own string key "__proto__" is refused at the call that
// supplies it when TypeScript knows it; every other name, symbols included, is ordinary.
for (const factory of ["defineRoute", "extended"]) {
  swap(
    `a computed __proto__ resolver by ${factory}`,
    1,
    `${factory}("a", {}).resolve({ answer: () => 1, § });`,
    "other: () => 2",
    '["__proto__"]: () => 2',
    "assign",
  );
}

swap(
  "a __proto__ resolver through a constant",
  1,
  'const key = "__proto__";\ndefineRoute("a", {}).resolve({ § });',
  '["other"]: () => 1',
  "[key]: () => 1",
  "assign",
);

for (const name of [
  "constructor",
  "toString",
  '""',
  "0",
  '"__proto__ "',
  "__proto",
  "hasOwnProperty",
  "valueOf",
]) {
  accept(
    `an ordinary resolver name ${name}`,
    1,
    `const route = defineRoute("a", {}).resolve({ ${name}: () => 1 });\ndeclare const page: Handle<typeof route>;\nconst n: number = page.data()[${name.startsWith('"') || name === "0" ? name : JSON.stringify(name)}];`,
  );
}

// A union of resolver maps: each member is checked, so one member with a known own
// "__proto__" key is enough, whole or in an intersection; a broad string map stays legal.
for (const factory of ["defineRoute", "extended"]) {
  for (const [label, type] of [
    ["a member", '{ readonly valid: () => number } | { readonly ["__proto__"]: () => number }'],
    [
      "an intersection member",
      '{ readonly valid: () => number } | ({ readonly ["__proto__"]: () => number } & { readonly valid: () => number })',
    ],
    ["an optional key", '{ readonly ["__proto__"]?: () => number }'],
    [
      "a string index",
      '{ readonly ["__proto__"]: () => number; readonly [key: string]: () => number }',
    ],
    [
      "a union with a string index",
      '{ readonly ["__proto__"]: () => number } | Record<string, () => number>',
    ],
    [
      "an intersection with a string index",
      '{ readonly ["__proto__"]: () => number } & Record<string, () => number>',
    ],
  ]) {
    reject(
      `a resolver map with __proto__ in ${label} by ${factory}`,
      1,
      `declare const maps: ${type};\n${factory}("a", {}).resolve(⟦maps⟧);`,
      "null as unknown as { readonly valid: () => number } | { readonly other: () => number }",
      "assign",
    );
  }
}

for (const factory of ["defineRoute", "extended"]) {
  reject(
    `an enum resolver named __proto__ by ${factory}`,
    1,
    `enum Name { Proto = "__proto__" }\nconst map = { [Name.Proto]: () => 1 };\n${factory}("a", {}).resolve(⟦map⟧);`,
    "{ id: () => 1 }",
    "assign",
  );
  reject(
    `an enum resolver named __proto__ in a union by ${factory}`,
    1,
    `enum Name { Proto = "__proto__" }\ndeclare const maps: { [Name.Proto]: () => number } | { id: () => number };\n${factory}("a", {}).resolve(⟦maps⟧);`,
    "{ id: () => 1 }",
    "assign",
  );
  reject(
    `an inline conditional resolver map with __proto__ by ${factory}`,
    1,
    `${factory}("a", {}).resolve(⟦coin ? { ["__proto__"]: () => 1 } : { other: () => 2 }⟧);`,
    "{ other: () => 2 }",
    "assign",
  );
}

// A map typed only by an unresolved type parameter can't show its keys, so forwarding one is a
// compiler limit, not part of the contract; these forms are the supported alternatives.
accept(
  "a resolver map forwarded with its own type",
  1,
  'function fixed(resolvers: Record<"a" | "b", () => number>) {\n  return defineRoute("a", {}).resolve(resolvers);\n}\nfunction dynamic(resolvers: Record<string, () => number>) {\n  return defineRoute("a", {}).resolve(resolvers);\n}\nfunction projected<R extends { a: () => number; b: () => number }>(resolvers: R) {\n  return defineRoute("a", {}).resolve({ a: resolvers.a, b: resolvers.b });\n}',
);
accept(
  "a union of resolver maps",
  1,
  'declare const maps: { readonly a: () => number } | { readonly b: () => string } | Record<string, () => number>;\ndefineRoute("a", {}).resolve(maps);',
);
accept(
  "a symbol resolver named __proto__",
  1,
  'const key = Symbol("__proto__");\nconst route = defineRoute("a", {}).resolve({ [key]: () => 1 });\ndeclare const page: Handle<typeof route>;\nconst n: number = page.data()[key];',
);
accept(
  "a resolver map known only by a string index",
  1,
  'const map: Record<string, () => number> = {};\ndefineRoute("a", {}).resolve(map);',
);
accept(
  "a nested __proto__ in a resolver payload",
  1,
  'defineRoute("a", {}).resolve({ value: () => ({ ["__proto__"]: 1 }) });',
);

// Every key a map has holds a callback, and only a record is a map. The `?: undefined` keys a
// conditional held in a variable gives its alternatives are no exception: they have no key.
for (const factory of ["defineRoute", "extended"]) {
  for (const [label, block, fix] of [
    ["an undefined resolver", `${factory}("a", {}).resolve({ x: ⟦undefined⟧ });`, "() => 1"],
    [
      "a resolver that may be undefined",
      `declare const maybe: (() => number) | undefined;\n${factory}("a", {}).resolve({ score: ⟦maybe⟧ });`,
      "() => 1",
    ],
    ["a scalar resolver map", `${factory}("a", {}).resolve(⟦3⟧);`, "{ a: () => 1 }"],
    ["an array of resolvers", `${factory}("a", {}).resolve(⟦[() => 1]⟧);`, "{ a: () => 1 }"],
    ["a function for a resolver map", `${factory}("a", {}).resolve(⟦() => 1⟧);`, "{ a: () => 1 }"],
  ]) {
    reject(`${label} by ${factory}`, 1, block, fix, "assign");
  }
}

// A key that may be absent and holds nothing but undefined has no callback either, whether a
// conditional spread or a type gives it. An alternative that supplies the callback and a callback
// that returns undefined stay legal. With exact optional property types `?: undefined` may be
// present as undefined, even beside an alternative with the callback, and `?: never` can't be
// present at all; without them both read as a key that may be absent.
for (const factory of ["defineRoute", "extended"]) {
  reject(
    `a spread key without a callback by ${factory}`,
    1,
    `${factory}("a", {}).resolve(⟦{ ...(coin ? { score: undefined } : {}) }⟧);`,
    "{ ...(coin ? { score: () => 1 } : {}) }",
    "assign",
  );
  reject(
    `a typed optional key without a callback by ${factory}`,
    1,
    `declare const empty: { score?: undefined };\n${factory}("a", {}).resolve(⟦empty⟧);`,
    "{}",
    "assign",
  );
  accept(
    `a key some alternative supplies a callback for by ${factory}`,
    1,
    `${factory}("a", {}).resolve(coin ? { score: () => 1 } : { other: () => 2 });\n${factory}("b", {}).resolve({ ...(coin ? { score: () => undefined } : {}) });`,
  );
  cases.push({
    id: `a typed choice with a key that may hold undefined by ${factory}`,
    rule: 1,
    text: `declare const either: { score?: undefined } | { score: () => number };\n${factory}("a", {}).resolve(⟦either⟧);`,
    fix: "{ score: () => 1 }",
    expect: (exactOptional) => (exactOptional ? "assign" : "accept"),
  });
  // Every key of every member: one with no callback in any member has none, a symbol and a
  // number included, while `1` and `"1"` are one key.
  for (const [label, declared, fix] of [
    [
      "a member's key no alternative supplies",
      "{ score?: undefined } | { other: () => number }",
      "{ other: () => 1 }",
    ],
    [
      "a member's key beside a callback that no alternative supplies",
      "{ score?: undefined; foo: () => number } | { other: () => number }",
      "{ foo: () => 1 }",
    ],
    ["a symbol key without a callback", "{ [mark]?: undefined }", "{}"],
    ["a numeric key without a callback", "{ 1?: undefined }", "{}"],
    [
      "a member's symbol key no alternative supplies",
      "{ [mark]?: undefined } | { other: () => number }",
      "{ other: () => 1 }",
    ],
    [
      "a member's numeric key no alternative supplies",
      "{ 1?: undefined } | { other: () => number }",
      "{ other: () => 1 }",
    ],
  ]) {
    reject(
      `${label} by ${factory}`,
      1,
      `declare const mark: unique symbol;\ndeclare const maps: ${declared};\n${factory}("a", {}).resolve(⟦maps⟧);`,
      fix,
      "assign",
    );
  }
  reject(
    `an inline choice of a spread key no alternative supplies by ${factory}`,
    1,
    `${factory}("a", {}).resolve(⟦coin ? { ...(coin ? { score: undefined } : {}) } : { other: () => 2 }⟧);`,
    "coin ? { ...(coin ? { score: () => 1 } : {}) } : { other: () => 2 }",
    "assign",
  );
  for (const [label, declared] of [
    ["a numeric key a quoted alternative supplies", '{ 1?: undefined } | { "1": () => number }'],
    ["a quoted key a numeric alternative supplies", '{ "1"?: undefined } | { 1: () => number }'],
  ]) {
    cases.push({
      id: `${label} by ${factory}`,
      rule: 1,
      text: `declare const maps: ${declared};\n${factory}("a", {}).resolve(⟦maps⟧);`,
      fix: "{ 1: () => 1 }",
      expect: (exactOptional) => (exactOptional ? "assign" : "accept"),
    });
  }
  // A string enum member is the key its string spells in every alternative, whichever side
  // spells it so; another member's string is another key.
  for (const [label, declared, expect] of /** @type {const} */ ([
    [
      "an undefined key an enum alternative supplies",
      "{ id?: undefined } | { [Name.Id]: () => number }",
      (exactOptional) => (exactOptional ? "assign" : "accept"),
    ],
    [
      "an undefined enum key a literal alternative supplies",
      "{ [Name.Id]?: undefined } | { id: () => number }",
      (exactOptional) => (exactOptional ? "assign" : "accept"),
    ],
    [
      "a never key an enum alternative supplies",
      "{ id?: never } | { [Name.Id]: () => number }",
      () => "accept",
    ],
    [
      "a never enum key a literal alternative supplies",
      "{ [Name.Id]?: never } | { id: () => number }",
      () => "accept",
    ],
    [
      "a never key another enum of the same string supplies",
      "{ [Alias.Id]?: never } | { [Name.Id]: () => number }",
      () => "accept",
    ],
    [
      "an undefined key another enum member doesn't supply",
      "{ id?: undefined } | { [Name.Other]: () => number }",
      () => "assign",
    ],
    [
      "a never enum key another enum member doesn't supply",
      "{ [Name.Id]?: never } | { [Name.Other]: () => number }",
      (exactOptional) => (exactOptional ? "accept" : "assign"),
    ],
  ])) {
    cases.push({
      id: `${label} by ${factory}`,
      rule: 1,
      text: `enum Name {\n  Id = "id",\n  Other = "other",\n}\nenum Alias {\n  Id = "id",\n}\ndeclare const maps: ${declared};\n${factory}("a", {}).resolve(⟦maps⟧);`,
      fix: "{ id: () => 1 }",
      expect,
    });
  }
  cases.push({
    id: `an optional key typed never by ${factory}`,
    rule: 1,
    text: `declare const none: { score?: never };\n${factory}("a", {}).resolve(⟦none⟧);`,
    fix: "{}",
    expect: (exactOptional) => (exactOptional ? "accept" : "assign"),
  });
}

// SPEC §2: a step is offered once, redirect ends the chain and isn't offered after a guard,
// onInvalidParams or errorComponent, and onInvalidParams needs a local placeholder. A step that
// isn't offered is a missing member at its call; an extra argument is an arity error.
const redirect = '{ to: homeDestination, search: { mode: "drop" }, fragment: { mode: "drop" } }';

for (const blocker of [
  "canMatch([])",
  "canActivate([])",
  "canActivateChild([])",
  "canDeactivate([])",
  "errorComponent(class {})",
]) {
  reject(
    `redirect after ${blocker}`,
    1,
    `defineRoute("a", {}).${blocker}.⟦redirect(${redirect})⟧;`,
    'title("t")',
    "member",
  );
}

for (const step of [
  "data({})",
  "providers([])",
  'runGuardsAndResolvers("always")',
  "resolve({ v: () => 1 })",
  'title("t")',
]) {
  accept(`redirect after ${step}`, 1, `defineRoute("a", {}).${step}.redirect(${redirect});`);
}

reject(
  "redirect after onInvalidParams",
  1,
  `defineRoute("$id", { params: { id: numberParam } }).onInvalidParams(() => false).⟦redirect(${redirect})⟧;`,
  'title("t")',
  "member",
);
reject(
  "a used step again",
  1,
  'defineRoute("a", {}).title("a").⟦title("b")⟧;',
  "data({})",
  "member",
);
reject(
  "a step after redirect",
  1,
  `const ended = defineRoute("a", {}).data({}).redirect(${redirect});\nvoid ended.⟦title("b")⟧;`,
  "path",
  "member",
);
reject(
  "onInvalidParams on a static path",
  1,
  'defineRoute("a", {}).⟦onInvalidParams(() => false)⟧;',
  'title("t")',
  "member",
);
reject(
  "onInvalidParams on an inherited placeholder only",
  1,
  'defineRoute("x", { parent: notes }).⟦onInvalidParams(() => false)⟧;',
  'title("t")',
  "member",
);
// Every built-in step takes one argument: a surplus one beside a valid first is an arity error.
for (const [step, argument, surplus, path = '"a", {}'] of [
  ["title", '"Team"', '"Members"'],
  ["canMatch", "[() => true]", "[]"],
  ["canActivate", "[() => true]", "[() => false]"],
  ["canActivateChild", "[() => true]", "[]"],
  ["canDeactivate", "[() => true]", "[]"],
  ["resolve", "{ a: () => 1 }", "{}"],
  ["providers", "[]", "[]"],
  ["data", "{}", "{}"],
  ["runGuardsAndResolvers", '"always"', '"always"'],
  ["errorComponent", "class {}", "class {}"],
  ["onInvalidParams", "() => false", "() => true", '"$id", { params: { id: numberParam } }'],
  ["redirect", redirect, "{}"],
]) {
  swap(
    `a second ${step} argument`,
    1,
    `defineRoute(${path}).${step}(${argument}§);`,
    "",
    `, ${surplus}`,
    "arity",
  );
}

for (const factory of ["defineRoute", "extended"]) {
  swap(`a third ${factory} argument`, 1, `${factory}("a", {}§);`, "", ", {}", "arity");
}

swap(
  "a second title argument on a route copy",
  1,
  'routeOf(defineRoute, homeDestination).title("Home"§);',
  "",
  ', "Start"',
  "arity",
);
swap(
  "a second title argument by extended",
  1,
  'extended("a", {}).title("Team"§);',
  "",
  ', "Members"',
  "arity",
);
reject(
  "a contributed step after a router step",
  1,
  'extended("a", {}).title("t").⟦context(() => ({}))⟧;',
  "data({})",
  "member",
);
reject(
  "an earlier contributed step after a later one",
  1,
  'extended("a", {}).remote(() => ({})).⟦use()⟧;',
  'title("t")',
  "member",
);
swap(
  "a second context argument",
  1,
  'extended("a", {}).context(() => ({})§);',
  "",
  ", () => ({})",
  "arity",
);
accept(
  "an earlier stage still offers its steps",
  1,
  `const base = defineRoute("a", {});\nbase.title("a");\nbase.canActivate([]).title("b");\nbase.redirect(${redirect});`,
);
accept(
  "a step reference in a callback position",
  1,
  'const base = defineRoute("team", {});\nconst choices = ["Team", "Members"].map(base.title);\nexact<Equal<(typeof choices)[number]["path"], "team">>();',
);

// ---------------------------------------------------------------- Rule 2: inferred results
// The resolver delivery decision: Angular delivers a stream's first emission and a promise's
// (or thenable's) settled value, and keeps whatever that value is, a stream or promise
// included; only a delivered RedirectCommand is left out of data.
const value = (type, expr) => ({ kind: "value", type, expr });
/** @type {[string, any][]} */
const shapes = [
  ["a number", value("number", "n")],
  ["a promise", { kind: "promise", inner: value("number", "n") }],
  ["a thenable", { kind: "thenable", inner: value("number", "n") }],
  ["a stream", { kind: "observable", inner: value("number", "n") }],
  ["an async callback", { kind: "async", inner: value("number", "n") }],
  [
    "a promise of a stream",
    { kind: "promise", inner: { kind: "observable", inner: value("number", "n") } },
  ],
  [
    "an async callback returning a stream",
    { kind: "async", inner: { kind: "observable", inner: value("number", "n") } },
  ],
  [
    "a thenable of a stream",
    { kind: "thenable", inner: { kind: "observable", inner: value("string", "text") } },
  ],
  [
    "a stream of a promise",
    { kind: "observable", inner: { kind: "promise", inner: value("number", "n") } },
  ],
  [
    "a stream of a stream",
    { kind: "observable", inner: { kind: "observable", inner: value("number", "n") } },
  ],
  [
    "a promise of a promise",
    { kind: "promise", inner: { kind: "promise", inner: value("number", "n") } },
  ],
  ["a direct redirect", { kind: "redirect" }],
  ["a promise of a redirect", { kind: "promise", inner: { kind: "redirect" } }],
  ["an async redirect", { kind: "async", inner: { kind: "redirect" } }],
  ["a stream of a redirect", { kind: "observable", inner: { kind: "redirect" } }],
  [
    "a stream of a promise of a redirect",
    { kind: "observable", inner: { kind: "promise", inner: { kind: "redirect" } } },
  ],
  [
    "a promise of a stream of a redirect",
    { kind: "promise", inner: { kind: "observable", inner: { kind: "redirect" } } },
  ],
  [
    "a redirect or a number",
    { kind: "union", members: [{ kind: "redirect" }, value("number", "n")] },
  ],
  [
    "a stream of a redirect or a promise of an object",
    {
      kind: "union",
      members: [
        { kind: "observable", inner: { kind: "redirect" } },
        { kind: "promise", inner: value("{ complete: boolean }", "{ complete: true }") },
      ],
    },
  ],
  [
    "a promise of a stream or a string",
    {
      kind: "union",
      members: [
        { kind: "promise", inner: { kind: "observable", inner: value("number", "n") } },
        value("string", "text"),
      ],
    },
  ],
  ["undefined", value("undefined", "undefined")],
  ["an object", value("{ label: string }", '{ label: "x" }')],
];

function expression(shape) {
  switch (shape.kind) {
    case "value":
      return shape.expr;
    case "redirect":
      return "redirected";
    case "promise":
      return `later(${expression(shape.inner)})`;
    case "thenable":
      return `thenable(${expression(shape.inner)})`;
    case "observable":
      return `of(${expression(shape.inner)})`;
    case "async":
      return expression(shape.inner);
    case "union":
      return shape.members
        .map(expression)
        .reduceRight((rest, member) => `(coin ? ${member} : ${rest})`);
  }
}

function callback(shape) {
  if (shape.kind === "async") {
    return `async () => (${expression(shape.inner)})`;
  }

  return `() => (${expression(shape)})`;
}

// The TypeScript text of a value of this shape, as a list of union members.
function typeOf(shape) {
  switch (shape.kind) {
    case "value":
      return [shape.type];
    case "redirect":
      return ["RedirectCommand"];
    case "promise":
    case "async":
      return [`Promise<${typeOf(shape.inner).join(" | ")}>`];
    case "thenable":
      return [`PromiseLike<${typeOf(shape.inner).join(" | ")}>`];
    case "observable":
      return [`Observable<${typeOf(shape.inner).join(" | ")}>`];
    case "union":
      return shape.members.flatMap(typeOf);
  }
}

// What Angular hands the page: a stream's emission as it is, or a promise's settled value,
// which a promise adopting an inner promise settles in turn.
function delivered(shape) {
  switch (shape.kind) {
    case "observable":
      return typeOf(shape.inner);
    case "promise":
    case "thenable":
    case "async":
      return settled(shape.inner);
    case "union":
      return shape.members.flatMap(delivered);
    default:
      return typeOf(shape);
  }
}

function settled(shape) {
  if (shape.kind === "promise" || shape.kind === "thenable") {
    return settled(shape.inner);
  }

  if (shape.kind === "union") {
    return shape.members.flatMap(settled);
  }

  return typeOf(shape);
}

// The page's data type for the key: never when Angular only ever delivers a redirect.
function dataType(shape) {
  const kept = delivered(shape).filter((type) => type !== "RedirectCommand");

  if (kept.length === 0) {
    return "never";
  }

  return [...new Set(kept)].join(" | ");
}

// A usable call and a missing member for the delivered kind, read from the expected text; a
// union has neither in general.
function operations(type) {
  if (type.includes(" | ")) {
    return undefined;
  }

  if (type.startsWith("Observable<")) {
    return ["subscribe()", "toFixed"];
  }

  if (type.startsWith("Promise<")) {
    return ["then()", "subscribe"];
  }

  if (type === "number") {
    return ["toFixed(0)", "subscribe"];
  }

  if (type === "string") {
    return ["toUpperCase()", "subscribe"];
  }

  if (type === "{ label: string }") {
    return ["label", "subscribe"];
  }

  return undefined;
}

for (const [label, shape] of shapes) {
  const type = dataType(shape);
  const route = `const route = defineRoute("p", {}).resolve({ v: ${callback(shape)} });
const destination = defineDestination("p", {}, "p");
declare const page: Handle<typeof route>;
declare const tree: ActiveRoute<{ p: { schema: RouteSchema<typeof route> }; home: { schema: RouteSchema<typeof home> } }>;
`;

  accept(
    `page data of ${label}`,
    2,
    `${route}exact<Equal<Flat<ReturnType<typeof page.data>>, { readonly v: ${type} }>>();`,
  );
  accept(
    `narrowed data of ${label}`,
    2,
    `${route}if (tree.is(destination)) {\n  exact<Equal<Flat<ReturnType<typeof tree.data>>, { readonly v: ${type} }>>();\n}`,
  );
  reject(
    `writing page data of ${label}`,
    2,
    `${route}const data = page.data();\n⟦data.v = data.v⟧;`,
    "void data.v",
    "readonly",
  );

  const ops = operations(type);

  if (ops) {
    const [usable, missing] = ops;

    reject(
      `${label}: ${missing} on the page`,
      2,
      `${route}void page.data().v.⟦${missing}⟧;`,
      usable,
      "member",
    );
    reject(
      `${label}: ${missing} after narrowing`,
      2,
      `${route}if (tree.is(destination)) {\n  void tree.data().v.⟦${missing}⟧;\n}`,
      usable,
      "member",
    );
  }
}

// Effective data: ancestors first, a nearer key hiding an inherited one, symbol and numeric
// keys by property identity; titles from the nearest declaration with one.
accept(
  "inherited, shadowed and symbol data",
  2,
  `const key = Symbol("k");
const root = defineRoute("r", {}).resolve({ a: () => 1, b: async () => of("b"), [key]: () => true, 1: () => 1 });
const leaf = defineRoute("l", { parent: root }).resolve({ b: () => of(2), "1": () => "one" });
declare const page: Handle<typeof leaf>;
exact<Equal<Flat<ReturnType<typeof page.data>>, { readonly a: number; readonly b: number; readonly [key]: boolean; readonly "1": string }>>();
exact<Equal<keyof ReturnType<typeof page.data>, "a" | "b" | typeof key | "1">>();`,
);
accept(
  "inherited data through a pathless layout after narrowing",
  2,
  `const root = defineRoute("r", {}).resolve({ a: async () => of(1) });
const layout = defineRoute("", { parent: root });
const leaf = defineRoute("l", { parent: layout }).resolve({ c: () => "c" });
const destination = defineDestination("l", {}, "leaf");
declare const tree: ActiveRoute<{ leaf: { schema: RouteSchema<typeof leaf> }; home: { schema: RouteSchema<typeof home> } }>;
if (tree.is(destination)) {
  exact<Equal<Flat<ReturnType<typeof tree.data>>, { readonly a: Observable<number>; readonly c: string }>>();
}`,
);

// A union of resolver maps is one map per alternative: each lies over the inherited data on
// its own, so a key one alternative replaces keeps its inherited type in the others. An inline
// conditional gives each branch the other's keys as `?: undefined`, which aren't resolvers; a
// callback that returns undefined is one, and so is a resolver typed `any`. Only a required key
// replaces an inherited one: an optional key, or an index signature's, may be absent, so the
// inherited value stays possible, and as required as it was. A record's `expected` names the
// type of each key read by name: `Flat` would lose a named key beside an index signature.
const choice = "{ readonly score: number; readonly other: number }";
const top = 'const top = defineRoute("top", {}).resolve({ score: () => 1 });\n';
const typedChoice = "declare const choice: { score: () => string } | { other: () => number };\n";
const scoreOps = {
  usable:
    'const data = view.data();\nif ("other" in data) {\n  void data.score.toFixed(0);\n  void data.other.toFixed(0);\n} else {\n  void data.score.toUpperCase();\n}',
  missing: [
    ["void view.data().score.⟦toFixed(0)⟧;", "valueOf()"],
    ["void view.data().⟦other⟧;", "score"],
  ],
};

const scoreEither = {
  usable:
    'const score = view.data().score;\nif (typeof score === "string") {\n  void score.toUpperCase();\n} else {\n  void score.toFixed(0);\n}',
  missing: [
    ["void view.data().score.⟦toUpperCase()⟧;", "valueOf()"],
    ["void view.data().score.⟦toFixed(0)⟧;", "valueOf()"],
  ],
};
const optionalScore = '{ ...(coin ? { score: () => "s" } : {}) }';
// A name known only through an index may be missing on either handle.
const dynamicTop =
  'declare const key: string;\ndeclare const dynamic: Record<string, () => number>;\nconst top = defineRoute("top", {}).resolve(dynamic);\n';
// A read through an index gives every result its key could select.
const lookup = {
  usable:
    'const value = view.data()[key];\nif (typeof value === "number") {\n  void value.toFixed(2);\n} else if (value !== undefined) {\n  void value.toUpperCase();\n}',
  missing: ["void view.data()[key]?.⟦toFixed(2)⟧;", "valueOf()"],
};
const scoreMaybe = {
  usable:
    'const score = view.data().score;\nif (typeof score === "string") {\n  void score.toUpperCase();\n} else if (score !== undefined) {\n  void score.toFixed(0);\n}',
  missing: [
    ["void later<number | string>(⟦view.data().score⟧);", "view.data().score ?? 0", "assign"],
    ["void view.data().score?.⟦toFixed(0)⟧;", "valueOf()"],
  ],
};
const idMaybe = {
  usable:
    'const id = view.data().xId;\nif (typeof id === "string") {\n  void id.toUpperCase();\n} else if (id !== undefined) {\n  void id.toFixed(0);\n}',
  missing: [
    ["void later<number | string>(⟦view.data().xId⟧);", "view.data().xId ?? 0", "assign"],
    ["void view.data().xId?.⟦toFixed(0)⟧;", "valueOf()"],
  ],
};
const either = "{ readonly score: number | string }";
// The exact type of a computed read, whatever noUncheckedIndexedAccess says.
const readAny =
  "exact<Equal<(typeof view.data extends () => infer Data ? Data : never)[string], number | string | undefined>>();";
// A map with an index and a name of another type: TypeScript gives `Object.assign` this type.
const mixedTop =
  'declare const key: string;\nconst values: Record<string, () => number> = { total: () => 41 };\nconst mixed = Object.assign(values, { id: (): string => "item" });\n';
const named = 'enum Name {\n  Id = "id",\n}\n';
const idEither = {
  usable:
    'const id = view.data().id;\nif (typeof id === "string") {\n  void id.toUpperCase();\n} else {\n  void id.toFixed(0);\n}',
  missing: [
    ["void view.data().id.⟦toFixed(0)⟧;", "valueOf()"],
    ["void view.data()[Name.Id].⟦toUpperCase()⟧;", "valueOf()"],
  ],
};
const nonFinite = '{ Infinity: () => "inf", "-Infinity": () => "minus", NaN: () => "nan" }';
// A name TypeScript gives every object, such as `toString`, is a resolver key like any other:
// the data object has no prototype.
const methodTop =
  'const methods: Record<string, () => number> = { total: () => 41, toString: () => 42 };\nconst top = defineRoute("top", {}).resolve(methods);\n';
// A string index and a narrower pattern: a name the pattern spells may hold either result.
const broadTags =
  'declare const key: string;\ndeclare const tag: `item${string}`;\nconst broad: Record<string, () => number> = { total: () => 41 };\nconst tags: Record<`item${string}`, () => string> = { itemA: () => "yes" };\n';
const tagged = {
  usable: `${readAny}\nconst picked = view.data()[tag];\nexact<Equal<typeof picked, number | string | undefined>>();\n${lookup.usable}`,
  missing: [
    lookup.missing,
    ["void later<number | undefined>(⟦view.data().itemA⟧);", "undefined", "assign"],
  ],
};
// A key typed `never` holds no resolver, so its alternative has no such data.
const enumSupplied = {
  usable:
    'const data = view.data();\nif ("other" in data) {\n  const other: boolean = data.other;\n} else {\n  void data.id.toFixed(0);\n}',
  missing: [
    [
      'const data = view.data();\nif ("other" in data) {\n  void data.other;\n} else {\n  void data.id.⟦toUpperCase()⟧;\n}',
      "toFixed(0)",
    ],
  ],
};
// Every name `Object.prototype` holds, and an ordinary one.
const memberNames =
  '"constructor" | "toString" | "toLocaleString" | "valueOf" | "hasOwnProperty" | "isPrototypeOf" | "propertyIsEnumerable" | "ordinary"';
const memberTop =
  'const top = defineRoute("top", {}).resolve({\n  constructor: () => 1,\n  toString: () => 2,\n  toLocaleString: () => 3,\n  valueOf: () => 4,\n  hasOwnProperty: () => 5,\n  isPrototypeOf: () => 6,\n  propertyIsEnumerable: () => 7,\n  ordinary: () => 8,\n});\n';
const eachMember = (type) =>
  Object.fromEntries(memberNames.split(" | ").map((name) => [JSON.parse(name), type]));

/** @type {{ label: string; setup: string; declaration: string; expected: string | Record<string, string>; ops: { usable: string; missing: string[][] } }[]} */
const choices = [
  {
    label: "a typed choice",
    setup: `${top}${typedChoice}`,
    declaration: 'defineRoute("child", { parent: top }).resolve(choice)',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "an inline choice",
    setup: top,
    declaration:
      'defineRoute("child", { parent: top }).resolve(coin ? { score: () => "s" } : { other: () => 2 })',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "an extension's typed choice",
    setup: `${top}${typedChoice}`,
    declaration: 'extended("child", { parent: top }).resolve(choice)',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "a typed choice below a pathless parent",
    setup: `${top}const layout = defineRoute("", { parent: top });\n${typedChoice}`,
    declaration: 'defineRoute("child", { parent: layout }).resolve(choice)',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "a choice of a promise of a stream",
    setup: top,
    declaration:
      'defineRoute("child", { parent: top }).resolve(coin ? { score: async () => of(1) } : { other: () => 2 })',
    expected: `{ readonly score: Observable<number> } | ${choice}`,
    ops: {
      usable:
        'const data = view.data();\nif ("other" in data) {\n  void data.score.toFixed(0);\n} else {\n  data.score.subscribe();\n}',
      missing: [
        ["void view.data().score.⟦subscribe⟧;", "valueOf"],
        ["void view.data().⟦other⟧;", "score"],
      ],
    },
  },
  {
    label: "a choice of a callback returning undefined",
    setup: top,
    declaration:
      'defineRoute("child", { parent: top }).resolve(coin ? { score: () => undefined } : { other: () => 2 })',
    expected: `{ readonly score: undefined } | ${choice}`,
    ops: {
      usable:
        'const data = view.data();\nif ("other" in data) {\n  void data.score.toFixed(0);\n} else {\n  const none: undefined = data.score;\n}',
      missing: [["void view.data().⟦other⟧;", "score"]],
    },
  },
  {
    label: "a choice of numeric and symbol keys",
    setup:
      'const key = Symbol("k");\nconst top = defineRoute("top", {}).resolve({ 1: () => 1, [key]: () => true });\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve(coin ? { "1": () => "one" } : { [key]: () => "s" })',
    expected:
      '{ readonly "1": string; readonly [key]: boolean } | { readonly 1: number; readonly [key]: string }',
    ops: {
      usable:
        "const data = view.data();\nconst one: string | number = data[1];\nconst keyed: boolean | string = data[key];",
      missing: [["void view.data()[1].⟦toFixed(0)⟧;", "valueOf()"]],
    },
  },
  {
    label: "an optional resolver",
    setup: top,
    declaration: `defineRoute("child", { parent: top }).resolve(${optionalScore})`,
    expected: either,
    ops: scoreEither,
  },
  {
    label: "an extension's optional resolver",
    setup: `${top}declare const optional: { score?: () => string };\n`,
    declaration: 'extended("child", { parent: top }).resolve(optional)',
    expected: either,
    ops: scoreEither,
  },
  {
    label: "an optional resolver below a pathless parent",
    setup: `${top}const layout = defineRoute("", { parent: top });\n`,
    declaration: `defineRoute("child", { parent: layout }).resolve(${optionalScore})`,
    expected: either,
    ops: scoreEither,
  },
  {
    label: "an optional resolver on a route copy",
    setup:
      'const topPlace = defineDestination("top", {}, "top");\nconst childPlace = defineDestination("child", { parent: topPlace }, "child");\nconst top = routeOf(defineRoute, topPlace).resolve({ score: () => 1 });\n',
    declaration: `routeOf(defineRoute, childPlace, top).resolve(${optionalScore})`,
    expected: either,
    ops: scoreEither,
  },
  {
    label: "an optional resolver in one alternative",
    setup: top,
    declaration:
      'defineRoute("child", { parent: top }).resolve(coin ? { yes: () => true, ...(coin ? { score: () => "s" } : {}) } : { other: () => 2 })',
    expected: `{ readonly score: number | string; readonly yes: boolean } | ${choice}`,
    ops: {
      usable:
        'const data = view.data();\nif ("yes" in data) {\n  const score = data.score;\n  if (typeof score === "string") {\n    void score.toUpperCase();\n  } else {\n    void score.toFixed(0);\n  }\n} else {\n  void data.score.toFixed(0);\n}',
      missing: [
        [
          'const data = view.data();\nif ("yes" in data) {\n  void data.score.⟦toUpperCase()⟧;\n}',
          "valueOf()",
        ],
      ],
    },
  },
  {
    label: "optional numeric and symbol resolvers",
    setup:
      'const key = Symbol("k");\nconst top = defineRoute("top", {}).resolve({ 1: () => 1, [key]: () => true });\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ ...(coin ? { "1": () => "one", [key]: () => "s" } : {}) })',
    expected: "{ readonly 1: number | string; readonly [key]: boolean | string }",
    ops: {
      usable:
        "const data = view.data();\nconst one: number | string = data[1];\nconst keyed: boolean | string = data[key];",
      missing: [["void view.data()[1].⟦toFixed(0)⟧;", "valueOf()"]],
    },
  },
  {
    label: "an optional resolver below an optional one",
    setup:
      'declare const maybe: { score?: () => number };\nconst top = defineRoute("top", {}).resolve(maybe);\n',
    declaration: `defineRoute("child", { parent: top }).resolve(${optionalScore})`,
    expected: "{ readonly score?: number | string }",
    ops: {
      usable: "void view.data().score?.valueOf();",
      missing: [["void view.data().score?.⟦toUpperCase()⟧;", "valueOf()"]],
    },
  },
  {
    label: "resolvers typed any",
    setup: `${top}declare const legacy: any;\ndeclare function count(value: number): void;\n`,
    declaration: 'extended("child", { parent: top }).resolve({ score: legacy, user: legacy })',
    expected: "{ readonly score: unknown; readonly user: unknown }",
    ops: {
      usable:
        "const data = view.data();\nconst score: unknown = data.score;\nconst user: unknown = data.user;",
      missing: [["count(⟦view.data().score⟧);", "n", "assign"]],
    },
  },
  {
    label: "a callback typed to return any",
    setup: `${top}declare const legacy: any;\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve({ score: (): any => legacy })',
    expected: "{ readonly score: any }",
    ops: { usable: "void view.data().score.anything;", missing: [] },
  },
  {
    label: "an index-only resolver map",
    setup: `${top}declare const dynamic: Record<string, () => string>;\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(dynamic)',
    expected: { score: "number | string" },
    ops: scoreEither,
  },
  {
    label: "a numeric index over a numeric and a named key",
    setup:
      'const top = defineRoute("top", {}).resolve({ 1: () => "one", score: () => true });\ndeclare const numbered: Record<number, () => number>;\n',
    declaration: 'extended("child", { parent: top }).resolve(numbered)',
    expected: { 1: "string | number", score: "boolean" },
    ops: {
      usable:
        "const data = view.data();\nconst one: string | number = data[1];\nconst flag: boolean = data.score;",
      missing: [
        ["void view.data()[1].⟦toFixed(0)⟧;", "valueOf()"],
        ["void view.data().score.⟦toFixed(0)⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "an index member of a union",
    setup: `${top}declare const indexed: Record<string, () => string> | { score: () => string };\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(indexed)',
    expected: { score: "number | string" },
    ops: scoreEither,
  },
  {
    label: "a required resolver below an index-only map",
    setup: dynamicTop,
    declaration: 'defineRoute("child", { parent: top }).resolve({ id: () => "item" })',
    expected: { id: "string", total: "number | string | undefined" },
    ops: {
      usable: `void view.data().id.toUpperCase();\n${lookup.usable}`,
      missing: [
        ["void view.data().id.⟦toFixed(0)⟧;", "toUpperCase()"],
        lookup.missing,
        ["void view.data().total?.⟦toPrecision(2)⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "a required resolver beside a required inherited name and an index",
    setup:
      'declare const named: Record<string, () => number> & { total: () => number };\nconst top = defineRoute("top", {}).resolve(named);\n',
    declaration: 'extended("child", { parent: top }).resolve({ id: () => "item" })',
    expected: { id: "string", total: "number" },
    ops: {
      usable: "void view.data().id.toUpperCase();\nvoid view.data().total.toFixed(2);",
      missing: [["void view.data().total.⟦toUpperCase()⟧;", "toFixed(2)"]],
    },
  },
  {
    label: "a string index below a required name",
    setup:
      'declare const key: string;\nconst top = defineRoute("top", {}).resolve({ id: () => "item" });\ndeclare const dynamic: Record<string, () => number>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(dynamic)',
    expected: { id: "number | string", total: "number | string | undefined" },
    ops: {
      usable: `const id: number | string = view.data().id;\n${readAny}\n${lookup.usable}`,
      missing: [
        lookup.missing,
        ["void view.data().id.⟦toFixed(0)⟧;", "valueOf()"],
        ["void later<number | string>(⟦view.data()[key]⟧);", "view.data()[key] ?? 0", "assign"],
      ],
    },
  },
  {
    label: "a conditional held in a variable",
    setup: `${top}const held = coin ? { score: () => "s" } : { other: () => 2 };\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(held)',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "an extension's conditional returned by a function",
    setup: `${top}const pick = () => (coin ? { score: () => "s" } : { other: () => 2 });\n`,
    declaration: 'extended("child", { parent: top }).resolve(pick())',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
  {
    label: "a concrete replacement",
    setup: top,
    declaration: 'defineRoute("child", { parent: top }).resolve({ score: () => "s" })',
    expected: "{ readonly score: string }",
    ops: {
      usable: "void view.data().score.toUpperCase();",
      missing: [["void view.data().score.⟦toFixed(0)⟧;", "toUpperCase()"]],
    },
  },
  {
    label: "an optional resolver typed any",
    setup: `${top}declare const optional: { score?: any };\ndeclare function count(value: number): void;\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(optional)',
    expected: "{ readonly score: unknown }",
    ops: {
      usable: "const score: unknown = view.data().score;",
      missing: [["count(⟦view.data().score⟧);", "n", "assign"]],
    },
  },
  {
    label: "a spread resolver typed any",
    setup: `${top}declare const legacy: any;\ndeclare function count(value: number): void;\n`,
    declaration:
      'extended("child", { parent: top }).resolve({ ...(coin ? { score: legacy } : {}) })',
    expected: "{ readonly score: unknown }",
    ops: {
      usable: "const score: unknown = view.data().score;",
      missing: [["count(⟦view.data().score⟧);", "n", "assign"]],
    },
  },
  {
    label: "a numeric index over an inherited key spelled as a string",
    setup:
      'const top = defineRoute("top", {}).resolve({ "1": () => "one" });\ndeclare const numbered: Record<number, () => number>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(numbered)',
    expected: { 1: "string | number" },
    ops: {
      usable:
        'const data = view.data();\nconst one: string | number = data[1];\nconst spelled: string | number = data["1"];',
      missing: [['void view.data()["1"].⟦toUpperCase()⟧;', "valueOf()"]],
    },
  },
  {
    label: "an index-only map read by a name it may lack",
    setup: "declare const dynamic: Record<string, () => number>;\n",
    declaration: 'defineRoute("child", {}).resolve(dynamic)',
    expected: { total: "number | undefined" },
    ops: {
      usable:
        "const total = view.data().total;\nif (total !== undefined) {\n  void total.toFixed(0);\n}",
      missing: [["void later<number>(⟦view.data().total⟧);", "view.data().total ?? 0", "assign"]],
    },
  },
  {
    label: "numeric and symbol indexes",
    setup:
      "declare const key: symbol;\ndeclare const indexed: Record<number, () => number> & Record<symbol, () => string>;\n",
    declaration: 'extended("child", {}).resolve(indexed)',
    expected: { 0: "number | undefined" },
    ops: {
      usable:
        "const keyed = view.data()[key];\nexact<Equal<typeof keyed, string | undefined>>();\nconst first = view.data()[0];\nif (first !== undefined) {\n  void first.toFixed(0);\n}",
      missing: [
        ["void later<number>(⟦view.data()[0]⟧);", "view.data()[0] ?? 0", "assign"],
        ["void later<string>(⟦view.data()[key]⟧);", 'view.data()[key] ?? ""', "assign"],
      ],
    },
  },
  {
    label: "partly overlapping patterns",
    setup:
      'declare const ancestors: Record<`x${string}`, () => number>;\nconst top = defineRoute("top", {}).resolve(ancestors);\ndeclare const locals: Record<`${string}Id`, () => string>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(locals)',
    expected: { xId: "number | string | undefined" },
    ops: idMaybe,
  },
  {
    label: "a pattern below a string index",
    setup:
      'declare const broad: Record<string, () => number>;\nconst top = defineRoute("top", {}).resolve(broad);\ndeclare const locals: Record<`${string}Id`, () => string>;\n',
    declaration: 'extended("child", { parent: top }).resolve(locals)',
    expected: { xId: "number | string | undefined" },
    ops: idMaybe,
  },
  {
    label: "a required inherited name beside a local pattern",
    setup:
      'const top = defineRoute("top", {}).resolve({ xId: () => 1 });\ndeclare const locals: Record<`${string}Id`, () => string>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(locals)',
    expected: { xId: "number | string" },
    ops: {
      usable:
        'const id: number | string = view.data().xId;\nif (typeof id === "string") {\n  void id.toUpperCase();\n} else {\n  void id.toFixed(0);\n}',
      missing: [["void view.data().xId.⟦toFixed(0)⟧;", "valueOf()"]],
    },
  },
  {
    label: "an optional resolver below an index-only map",
    setup: dynamicTop,
    declaration: `defineRoute("child", { parent: top }).resolve(${optionalScore})`,
    expected: { score: "number | string | undefined", total: "number | string | undefined" },
    ops: {
      usable: `${scoreMaybe.usable}\n${lookup.usable}`,
      missing: [...scoreMaybe.missing, lookup.missing],
    },
  },
  {
    label: "a required resolver after an optional one below an index-only map",
    setup: `${dynamicTop}const middle = defineRoute("middle", { parent: top }).resolve(${optionalScore});\n`,
    declaration: 'extended("child", { parent: middle }).resolve({ score: () => true })',
    expected: { score: "boolean", total: "number | string | boolean | undefined" },
    ops: {
      usable: "const flag: boolean = view.data().score;",
      missing: [
        ["void view.data().score.⟦toFixed(0)⟧;", "valueOf()"],
        ["void view.data().total?.⟦toPrecision(2)⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "names spelled like numbers below a numeric index",
    setup:
      'declare const numbered: Record<number, () => number>;\nconst top = defineRoute("top", {}).resolve(numbered);\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ ...(coin ? { "00": () => "zeros", "-0": () => "minus", "1.0": () => "dot" } : {}) })',
    expected: {
      "00": "string | undefined",
      "-0": "string | undefined",
      "1.0": "string | undefined",
      5: "number | undefined",
    },
    ops: {
      usable:
        'const data = view.data();\nconst zeros: string | undefined = data["00"];\nconst five: number | undefined = data[5];',
      missing: [
        ["void later<number>(⟦view.data()[5]⟧);", "view.data()[5] ?? 0", "assign"],
        ['void view.data()["00"]?.⟦toFixed(0)⟧;', "valueOf()"],
      ],
    },
  },
  {
    label: "an index and a name of another type in one map",
    setup: mixedTop,
    declaration: 'defineRoute("child", {}).resolve(mixed)',
    expected: { id: "string", total: "number | string | undefined" },
    ops: {
      usable: `void view.data().id.toUpperCase();\n${readAny}\n${lookup.usable}`,
      missing: [
        ["void view.data().id.⟦toFixed(0)⟧;", "toUpperCase()"],
        lookup.missing,
        ["void view.data().total?.⟦toPrecision(2)⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "a resolver below a map with an index and a name of another type",
    setup: `${mixedTop}const top = defineRoute("top", {}).resolve(mixed);\n`,
    declaration: 'extended("child", { parent: top }).resolve({ flag: () => true })',
    expected: {
      id: "string",
      flag: "boolean",
      total: "number | string | boolean | undefined",
    },
    ops: {
      usable: "const flag: boolean = view.data().flag;\nconst id: string = view.data().id;",
      missing: [
        ["void later<number | string | undefined>(⟦view.data()[key]⟧);", "undefined", "assign"],
      ],
    },
  },
  {
    label: "overlapping patterns in one map",
    setup:
      "declare const patterns: Record<`x${string}`, () => number> & Record<`${string}Id`, () => string>;\n",
    declaration: 'defineRoute("child", {}).resolve(patterns)',
    expected: { xId: "number | string | undefined" },
    ops: idMaybe,
  },
  {
    label: "a symbol index below a numeric index",
    setup:
      'declare const at: symbol;\ndeclare const numbered: Record<number, () => number>;\nconst top = defineRoute("top", {}).resolve(numbered);\ndeclare const symbols: Record<symbol, () => string>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(symbols)',
    expected: { 0: "number | undefined" },
    ops: {
      usable:
        "const keyed = view.data()[at];\nexact<Equal<typeof keyed, string | undefined>>();\nconst first = view.data()[0];\nexact<Equal<typeof first, number | undefined>>();",
      missing: [["void later<number>(⟦view.data()[0]⟧);", "view.data()[0] ?? 0", "assign"]],
    },
  },
  {
    label: "a string enum member over an inherited name",
    setup: `${named}const top = defineRoute("top", {}).resolve({ id: () => 1 });\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve({ [Name.Id]: () => "item" })',
    expected: { id: "string" },
    ops: {
      usable: "void view.data().id.toUpperCase();\nvoid view.data()[Name.Id].toUpperCase();",
      missing: [
        ["void view.data().id.⟦toFixed(0)⟧;", "toUpperCase()"],
        ["void view.data()[Name.Id].⟦toFixed(1)⟧;", "toUpperCase()"],
      ],
    },
  },
  {
    label: "a string enum member that may be absent over an inherited name",
    setup: `${named}const top = defineRoute("top", {}).resolve({ id: () => 1 });\n`,
    declaration:
      'extended("child", { parent: top }).resolve({ ...(coin ? { [Name.Id]: () => "item" } : {}) })',
    expected: { id: "number | string" },
    ops: idEither,
  },
  {
    label: "a name that may be absent over an inherited string enum member",
    setup: `${named}const top = defineRoute("top", {}).resolve({ [Name.Id]: () => 1 });\n`,
    declaration:
      'defineRoute("child", { parent: top }).resolve({ ...(coin ? { id: () => "item" } : {}) })',
    expected: { id: "number | string" },
    ops: idEither,
  },
  {
    label: "a required name over an inherited string enum member",
    setup: `${named}const top = defineRoute("top", {}).resolve({ [Name.Id]: () => 1 });\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve({ id: () => "item" })',
    expected: { id: "string" },
    ops: {
      usable: "void view.data()[Name.Id].toUpperCase();",
      missing: [["void view.data().id.⟦toFixed(0)⟧;", "toUpperCase()"]],
    },
  },
  {
    label: "a numeric name below a string index",
    setup:
      'declare const key: string;\nconst top = defineRoute("top", {}).resolve({ 1: () => "one" });\ndeclare const dynamic: Record<string, () => number>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(dynamic)',
    expected: { 1: "string | number" },
    ops: {
      usable: `${readAny}\n${lookup.usable}`,
      missing: [lookup.missing, ['void view.data()["1"].⟦toUpperCase()⟧;', "valueOf()"]],
    },
  },
  {
    label: "a string index above a numeric name",
    setup: dynamicTop,
    declaration: 'extended("child", { parent: top }).resolve({ 1: () => "one" })',
    expected: { 1: "string" },
    ops: {
      usable: `void view.data()[1].toUpperCase();\n${readAny}\n${lookup.usable}`,
      missing: [lookup.missing],
    },
  },
  {
    label: "a numeric name below a pattern of numbers",
    setup:
      'declare const at: `${number}`;\nconst top = defineRoute("top", {}).resolve({ 1: () => "one" });\ndeclare const numbered: Record<`${number}`, () => number>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(numbered)',
    expected: { 1: "string | number" },
    ops: {
      usable:
        "const value = view.data()[at];\nexact<Equal<typeof value, number | string | undefined>>();",
      missing: [["void view.data()[at]?.⟦toFixed(2)⟧;", "valueOf()"]],
    },
  },
  {
    label: "a pattern of numbers above a numeric name",
    setup:
      'declare const at: `${number}`;\ndeclare const numbered: Record<`${number}`, () => number>;\nconst top = defineRoute("top", {}).resolve(numbered);\n',
    declaration: 'defineRoute("child", { parent: top }).resolve({ 1: () => "one" })',
    expected: { 1: "string" },
    ops: {
      usable:
        "const value = view.data()[at];\nexact<Equal<typeof value, number | string | undefined>>();",
      missing: [["void view.data()[at]?.⟦toFixed(2)⟧;", "valueOf()"]],
    },
  },
  {
    label: "non-finite names below a numeric index",
    setup:
      'declare const at: number;\ndeclare const numbered: Record<number, () => number>;\nconst top = defineRoute("top", {}).resolve(numbered);\n',
    declaration: `defineRoute("child", { parent: top }).resolve(${nonFinite})`,
    expected: { Infinity: "string", "-Infinity": "string", NaN: "string" },
    ops: {
      usable:
        "const value = view.data()[at];\nexact<Equal<typeof value, number | string | undefined>>();\nconst infinite = view.data()[Infinity];\nexact<Equal<typeof infinite, number | string | undefined>>();",
      missing: [
        ["void view.data()[at]?.⟦toFixed(2)⟧;", "valueOf()"],
        ["void view.data()[NaN]?.⟦toPrecision(2)⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "a numeric index below non-finite names",
    setup: `declare const at: number;\nconst top = defineRoute("top", {}).resolve(${nonFinite});\ndeclare const numbered: Record<number, () => number>;\n`,
    declaration: 'extended("child", { parent: top }).resolve(numbered)',
    expected: {
      Infinity: "string | number",
      "-Infinity": "string | number",
      NaN: "string | number",
    },
    ops: {
      usable:
        "const value = view.data()[at];\nexact<Equal<typeof value, number | string | undefined>>();\nconst nan: string | number = view.data().NaN;",
      missing: [
        ["void view.data().Infinity.⟦toUpperCase()⟧;", "valueOf()"],
        ['void view.data()["-Infinity"].⟦toLowerCase()⟧;', "valueOf()"],
      ],
    },
  },
  {
    label: "a numeric index below a non-finite name that may be absent",
    setup:
      'const top = defineRoute("top", {}).resolve({ ...(coin ? { NaN: () => "nan" } : {}) });\ndeclare const numbered: Record<number, () => number>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(numbered)',
    expected: { NaN: "string | number | undefined" },
    ops: {
      usable:
        'const nan = view.data().NaN;\nif (typeof nan === "number") {\n  void nan.toFixed(0);\n}',
      missing: [["void view.data().NaN?.⟦toUpperCase()⟧;", "valueOf()"]],
    },
  },
  {
    label: "names spelled unlike non-finite numbers below a numeric index",
    setup:
      'declare const at: number;\ndeclare const numbered: Record<number, () => number>;\nconst top = defineRoute("top", {}).resolve(numbered);\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ nan: () => "lower", "+Infinity": () => "plus", infinity: () => "case" })',
    expected: { nan: "string", "+Infinity": "string", infinity: "string" },
    ops: {
      usable: "const value = view.data()[at];\nexact<Equal<typeof value, number | undefined>>();",
      missing: [["void later<number>(⟦view.data()[at]⟧);", "view.data()[at] ?? 0", "assign"]],
    },
  },
  {
    label: "a dictionary's entries named like Object methods",
    setup: methodTop,
    declaration: 'defineRoute("child", { parent: top }).resolve({ id: () => "item" })',
    expected: { id: "string" },
    ops: {
      usable:
        'const data = view.data();\nconst text = data.toString;\nexact<Equal<typeof text, number | string | undefined>>();\nexact<Equal<typeof data.valueOf, number | string | undefined>>();\nexact<Equal<typeof data.hasOwnProperty, number | string | undefined>>();\nexact<Equal<typeof data.isPrototypeOf, number | string | undefined>>();\nexact<Equal<typeof data.propertyIsEnumerable, number | string | undefined>>();\nconst made = data["constructor"];\nexact<Equal<typeof made, number | string | undefined>>();\nif (typeof text === "number") {\n  void text.toFixed(2);\n}\nconst fixture: Pick<typeof data, "total"> = { total: 41 };',
      missing: [
        [
          "void later<() => string>(⟦view.data().toString⟧);",
          "() => String(view.data().toString)",
          "assign",
        ],
        [
          "void later<() => unknown>(⟦view.data().valueOf⟧);",
          "() => view.data().valueOf",
          "assign",
        ],
        ['void later<() => string>(⟦view.data()["toLocaleString"]⟧);', '() => ""', "assign"],
      ],
    },
  },
  {
    label: "a pattern's entries named like Object methods",
    setup: "declare const methods: Record<`to${string}`, () => number>;\n",
    declaration: 'extended("child", {}).resolve(methods)',
    expected: { total: "number | undefined" },
    ops: {
      usable:
        "const data = view.data();\nexact<Equal<typeof data.toString, number | undefined>>();\nexact<Equal<typeof data.toLocaleString, number | undefined>>();\nexact<Equal<typeof data.valueOf, () => Object>>();",
      missing: [["void later<() => string>(⟦view.data().toString⟧);", '() => ""', "assign"]],
    },
  },
  {
    label: "callable results named like Object methods below a dictionary",
    setup: methodTop,
    declaration:
      'defineRoute("child", { parent: top }).resolve({ toString: () => (value: number): string => value.toFixed(2), valueOf: () => 88 })',
    expected: { toString: "(value: number) => string", valueOf: "number" },
    ops: {
      usable: "void view.data().toString(7).toUpperCase();\nvoid view.data().valueOf.toFixed(1);",
      missing: [["void ⟦view.data().toString()⟧;", "view.data().toString(7)", "arity"]],
    },
  },
  {
    label: "a dictionary below a name like an Object method",
    setup:
      'const top = defineRoute("top", {}).resolve({ toString: () => "required" });\nconst methods: Record<string, () => number> = { total: () => 41 };\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(methods)',
    expected: { toString: "string | number" },
    ops: {
      usable:
        "const data = view.data();\nexact<Equal<typeof data.toString, string | number>>();\nexact<Equal<typeof data.valueOf, string | number | undefined>>();",
      missing: [["void later<() => string>(⟦view.data().toString⟧);", '() => ""', "assign"]],
    },
  },
  {
    label: "a string index and a narrower pattern over inherited names",
    setup: `const top = defineRoute("top", {}).resolve({ toString: () => true, total: () => false, other: () => true });
const broad: Record<string, () => number> = { total: () => 41 };
const methods: Record<\`to\${string}\`, () => string> = { toString: () => "yes" };
`,
    declaration: 'defineRoute("child", { parent: top }).resolve(Object.assign({}, broad, methods))',
    expected: {
      toString: "number | string | boolean",
      total: "number | string | boolean",
      other: "number | boolean",
    },
    ops: {
      usable:
        'const { toString: name, total } = view.data();\nif (typeof name === "string") void name.toUpperCase();\nif (typeof total === "number") void total.toFixed();',
      missing: [
        ["void later<number | boolean>(⟦view.data().toString⟧);", "true", "assign"],
        ["void later<string | boolean>(⟦view.data().total⟧);", "false", "assign"],
      ],
    },
  },
  {
    label: "a string index and a numeric index over inherited names",
    setup: `const top = defineRoute("top", {}).resolve({ 1: () => true, "2": () => false, NaN: () => true, Infinity: () => false, "-Infinity": () => true, "01": () => false });
const broad: Record<string, () => number> = { "2": () => 41 };
const numeric: Record<number, () => string> = { 1: () => "one" };
`,
    declaration: 'extended("child", { parent: top }).resolve(Object.assign({}, numeric, broad))',
    expected: {
      1: "string | number | boolean",
      2: "string | number | boolean",
      NaN: "string | number | boolean",
      Infinity: "string | number | boolean",
      "-Infinity": "string | number | boolean",
      "01": "number | boolean",
    },
    ops: {
      usable:
        'const entry = view.data()[1];\nif (typeof entry === "string") void entry.toUpperCase();',
      missing: [
        ["void later<string | boolean>(⟦view.data()[2]⟧);", "true", "assign"],
        ["void later<number | boolean>(⟦view.data().NaN⟧);", "false", "assign"],
      ],
    },
  },
  // One map with an optional named callback and an index that can also supply that name: the
  // name stays optional and reads every result that may sit there, unless something guarantees
  // it. A required name keeps its own result; an index that can't spell the name adds nothing.
  {
    label: "an optional name over its own map's dictionary",
    setup:
      "const numbers: Record<string, () => number> = { total: () => 41 };\nconst partial: { id?: () => string } = {};\n",
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, numbers, partial))',
    expected: { id: "string | number | undefined", total: "number | string | undefined" },
    ops: {
      usable:
        'exact<Equal<{} extends Pick<ReturnType<typeof view.data>, "id"> ? true : false, true>>();\nconst id = view.data().id;\nif (typeof id === "number") {\n  void id.toFixed(2);\n} else if (id !== undefined) {\n  void id.toUpperCase();\n}',
      missing: [
        ["void later<string | undefined>(⟦view.data().id⟧);", "undefined", "assign"],
        ["void view.data().id?.⟦toUpperCase()⟧;", "valueOf()"],
      ],
    },
  },
  {
    label: "a dictionary over an optional name in one map",
    setup:
      "const numbers: Record<string, () => number> = { total: () => 41 };\nconst partial: { id?: () => string } = {};\n",
    declaration: 'extended("child", {}).resolve(Object.assign({}, partial, numbers))',
    expected: { id: "string | number | undefined", total: "number | string | undefined" },
    ops: {
      usable:
        'exact<Equal<{} extends Pick<ReturnType<typeof view.data>, "id"> ? true : false, true>>();\nconst id = view.data().id;\nif (typeof id === "number") {\n  void id.toFixed(2);\n} else if (id !== undefined) {\n  void id.toUpperCase();\n}',
      missing: [["void later<string | undefined>(⟦view.data().id⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "an optional name beside a matching pattern in one map",
    setup:
      "const items: Record<`i${string}`, () => number> = { item: () => 41 };\nconst partial: { id?: () => string } = {};\n",
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, items, partial))',
    expected: { id: "string | number | undefined" },
    ops: {
      usable:
        'exact<Equal<{} extends Pick<ReturnType<typeof view.data>, "id"> ? true : false, true>>();\nconst id = view.data().id;\nif (typeof id === "number") {\n  void id.toFixed(2);\n} else if (id !== undefined) {\n  void id.toUpperCase();\n}',
      missing: [["void later<string | undefined>(⟦view.data().id⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "an optional name beside a pattern that can't spell it in one map",
    setup:
      "const others: Record<`x${string}`, () => number> = { xA: () => 41 };\nconst partial: { id?: () => string } = {};\n",
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, others, partial))',
    expected: { id: "string | undefined" },
    ops: {
      usable:
        'exact<Equal<{} extends Pick<ReturnType<typeof view.data>, "id"> ? true : false, true>>();\nvoid view.data().id?.toUpperCase();',
      missing: [["void later<string>(⟦view.data().id⟧);", '""', "assign"]],
    },
  },
  {
    label: "a required name over its own map's dictionary",
    setup:
      'const numbers: Record<string, () => number> = { total: () => 41 };\nconst required: { id: () => string } = { id: () => "item" };\n',
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, numbers, required))',
    expected: { id: "string", total: "number | string | undefined" },
    ops: {
      usable: "void view.data().id.toUpperCase();",
      missing: [["void view.data().id.⟦toFixed(2)⟧;", "valueOf()"]],
    },
  },
  {
    label: "an optional name and its map's dictionary below a required name",
    setup:
      'const top = defineRoute("top", {}).resolve({ id: () => true });\nconst numbers: Record<string, () => number> = { total: () => 41 };\nconst partial: { id?: () => string } = {};\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve(Object.assign({}, numbers, partial))',
    expected: { id: "boolean | string | number" },
    ops: {
      usable:
        'const id = view.data().id;\nif (typeof id === "number") {\n  void id.toFixed(2);\n} else if (typeof id === "string") {\n  void id.toUpperCase();\n}',
      missing: [["void later<boolean | string>(⟦view.data().id⟧);", "true", "assign"]],
    },
  },
  {
    label: "an optional name and its map's dictionary below an optional name",
    setup:
      'declare const maybe: { id?: () => boolean };\nconst top = defineRoute("top", {}).resolve(maybe);\nconst numbers: Record<string, () => number> = { total: () => 41 };\nconst partial: { id?: () => string } = {};\n',
    declaration: 'extended("child", { parent: top }).resolve(Object.assign({}, numbers, partial))',
    expected: { id: "boolean | string | number | undefined" },
    ops: {
      usable:
        'exact<Equal<{} extends Pick<ReturnType<typeof view.data>, "id"> ? true : false, true>>();\nconst id = view.data().id;\nif (typeof id === "number") {\n  void id.toFixed(2);\n}',
      missing: [["void later<boolean | string | number>(⟦view.data().id⟧);", "true", "assign"]],
    },
  },
  {
    label: "an optional name covered by a dictionary and a narrower pattern in one map",
    setup: `${broadTags}declare const partial: { itemA?: () => boolean; other?: () => boolean; itemB: () => boolean };\n`,
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, broad, tags, partial))',
    expected: {
      itemA: "boolean | number | string | undefined",
      other: "boolean | number | undefined",
      itemB: "boolean",
    },
    ops: {
      usable:
        'const value = view.data().itemA;\nif (typeof value === "string") void value.toUpperCase();',
      missing: [
        ["void later<boolean | number | undefined>(⟦view.data().itemA⟧);", "undefined", "assign"],
      ],
    },
  },
  {
    label: "an optional name and its map's pattern below inherited names",
    setup:
      'declare const previous: { id: () => boolean; item?: () => boolean; other: () => boolean; image: () => boolean };\nconst top = defineRoute("top", {}).resolve(previous);\nconst numbers: Record<`i${string}`, () => number> = { id: () => 7 };\nconst local: { id?: () => string; item?: () => string; other?: () => string; image: () => string } = { image: () => "image" };\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(Object.assign({}, numbers, local))',
    expected: {
      id: "boolean | number | string",
      item: "boolean | number | string | undefined",
      other: "boolean | string",
      image: "string",
    },
    ops: {
      usable:
        'const id = view.data().id;\nif (typeof id === "string") void id.toUpperCase();\nvoid view.data().image.toUpperCase();',
      missing: [
        ["void later<boolean | number>(⟦view.data().id⟧);", "true", "assign"],
        ["void later<boolean | number | undefined>(⟦view.data().item⟧);", "true", "assign"],
      ],
    },
  },
  {
    label: "an optional numeric name over a number index below a required name",
    setup:
      'const top = defineRoute("top", {}).resolve({ 1: (): boolean => true });\nconst numbers: Record<number, () => number> = { 2: () => 2 };\nconst partial: { 1?: () => string } = { 1: () => "local" };\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve(Object.assign({}, numbers, partial))',
    expected: { 1: "boolean | number | string" },
    ops: {
      usable: 'const one = view.data()[1];\nif (typeof one === "string") void one.toUpperCase();',
      missing: [["void later<boolean | number>(⟦view.data()[1]⟧);", "true", "assign"]],
    },
  },
  // Each index hides the matching spelling from keyof, so both lookups need the explicit name.
  {
    label: "optional numeric resolvers spelled differently from their inherited names",
    setup:
      'const top = defineRoute("top", {}).resolve({ "1": (): boolean => true, 2: (): boolean => false });\nconst numbers: Record<number | `${number}`, () => number> = { 2: () => 2 };\nconst partial: { 1?: () => string; "2"?: () => string } = { 1: () => "local" };\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve(Object.assign({}, numbers, partial))',
    expected: { 1: "boolean | number | string", 2: "boolean | number | string" },
    ops: {
      usable: 'const one = view.data()["1"];\nif (typeof one === "string") void one.toUpperCase();',
      missing: [
        ["void later<boolean | number>(⟦view.data()[1]⟧);", "true", "assign"],
        ['void later<boolean | number>(⟦view.data()["2"]⟧);', "false", "assign"],
      ],
    },
  },
  {
    label: "an optional symbol over a symbol index below a required name",
    setup:
      'const mark = Symbol("mark");\nconst top = defineRoute("top", {}).resolve({ [mark]: (): boolean => true });\nconst numbers: Record<symbol, () => number> = { [Symbol("other")]: () => 2 };\nconst partial: { [mark]?: () => string } = { [mark]: () => "local" };\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve(Object.assign({}, numbers, partial))',
    expected: {},
    ops: {
      usable:
        'const entry = view.data()[mark];\nexact<Equal<typeof entry, boolean | number | string>>();\nif (typeof entry === "string") void entry.toUpperCase();',
      missing: [["void later<boolean | number>(⟦view.data()[mark]⟧);", "true", "assign"]],
    },
  },
  {
    label: "optional numeric names over their map's numeric index",
    setup:
      'const numbers: Record<number, () => number> = { 2: () => 41 };\nconst partial: { 1?: () => string; "01"?: () => string } = {};\n',
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, numbers, partial))',
    expected: { 1: "string | number | undefined", "01": "string | undefined" },
    ops: {
      usable:
        'const one = view.data()[1];\nif (typeof one === "number") {\n  void one.toFixed(2);\n}\nvoid view.data()["01"]?.toUpperCase();',
      missing: [["void later<string | undefined>(⟦view.data()[1]⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "a string index and a narrower pattern in one map",
    setup: broadTags,
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, broad, tags))',
    expected: { itemA: "number | string | undefined" },
    ops: tagged,
  },
  {
    label: "a narrower pattern and a string index in one map",
    setup: broadTags,
    declaration: 'extended("child", {}).resolve(Object.assign({}, tags, broad))',
    expected: { itemA: "number | string | undefined" },
    ops: tagged,
  },
  {
    label: "a string index below a narrower pattern",
    setup: `${broadTags}const top = defineRoute("top", {}).resolve(tags);\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(broad)',
    expected: { itemA: "string | number | undefined" },
    ops: tagged,
  },
  {
    label: "a string index and a pattern of Object method names in one map",
    setup: `${broadTags}const methods: Record<\`to\${string}\`, () => string> = { toString: () => "yes" };\n`,
    declaration: 'defineRoute("child", {}).resolve(Object.assign({}, broad, methods))',
    expected: { total: "number | string | undefined" },
    ops: {
      usable: `${readAny}\nconst text = view.data().toString;\nexact<Equal<typeof text, number | string | undefined>>();\nif (typeof text === "string") {\n  void text.toUpperCase();\n}`,
      missing: [
        lookup.missing,
        ["void later<number | undefined>(⟦view.data().toString⟧);", "undefined", "assign"],
      ],
    },
  },
  {
    label: "resolvers that may be absent named like Object members over inherited ones",
    setup: `${memberTop}declare const partial: Partial<Record<${memberNames}, () => boolean>>;\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(partial)',
    expected: eachMember("number | boolean"),
    ops: {
      usable:
        'const value = view.data().valueOf;\nif (typeof value === "number") {\n  void value.toFixed(0);\n}\nconst made: number | boolean = view.data().constructor;',
      missing: [
        ["void later<boolean | undefined>(⟦view.data().valueOf⟧);", "undefined", "assign"],
        ["void later<boolean | undefined>(⟦view.data().toString⟧);", "undefined", "assign"],
        ["void later<boolean | undefined>(⟦view.data().constructor⟧);", "undefined", "assign"],
        ["void later<boolean>(⟦view.data().ordinary⟧);", "true", "assign"],
      ],
    },
  },
  {
    label: "a spread resolver that may be absent named like an Object method",
    setup: 'const top = defineRoute("top", {}).resolve({ valueOf: (): number => 41 });\n',
    declaration:
      'extended("child", { parent: top }).resolve({ ...(coin ? { valueOf: (): string => "text" } : {}) })',
    expected: { valueOf: "number | string" },
    ops: {
      usable:
        'const value = view.data().valueOf;\nif (typeof value === "string") {\n  void value.toUpperCase();\n} else {\n  void value.toFixed(0);\n}',
      missing: [["void later<string | undefined>(⟦view.data().valueOf⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "a spread number that may be absent over an inherited text named toString",
    setup: 'const top = defineRoute("top", {}).resolve({ toString: (): string => "text" });\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ ...(coin ? { toString: (): number => 41 } : {}) })',
    expected: { toString: "string | number" },
    ops: {
      usable:
        'const text = view.data().toString;\nvoid (typeof text === "number" ? text.toFixed(2) : text.toUpperCase());',
      missing: [["void later<number | undefined>(⟦view.data().toString⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "a callable resolver that may be absent named like an Object method",
    setup:
      'const top = defineRoute("top", {}).resolve({ toString: () => 41 });\ndeclare const formats: { toString?: () => (value: number) => string };\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(formats)',
    expected: { toString: "number | ((value: number) => string)" },
    ops: {
      usable:
        'const format = view.data().toString;\nvoid (typeof format === "number" ? format.toFixed(0) : format(7).toUpperCase());',
      missing: [
        ["void later<(value: number) => string>(⟦view.data().toString⟧);", "String", "assign"],
      ],
    },
  },
  {
    label: "required resolvers named like Object methods over inherited ones",
    setup:
      'const top = defineRoute("top", {}).resolve({ toString: (): number => 41, toLocaleString: (): number => 42, valueOf: (): number => 43 });\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ toString: (): string => "text", toLocaleString: (): string => "local", valueOf: (): object => ({}) })',
    expected: { toString: "string", toLocaleString: "string", valueOf: "object" },
    ops: {
      usable:
        "void view.data().toString.toUpperCase();\nvoid view.data().toLocaleString.toLowerCase();\nconst held: object = view.data().valueOf;",
      missing: [
        ["void view.data().toString.⟦toFixed(0)⟧;", "toUpperCase()"],
        ["void later<number>(⟦view.data().valueOf⟧);", "0", "assign"],
      ],
    },
  },
  {
    label: "a resolver below a required override named like an Object method",
    setup:
      'const top = defineRoute("top", {}).resolve({ toString: (): number => 41 });\nconst middle = defineRoute("middle", { parent: top }).resolve({ toString: (): string => "text" });\n',
    declaration: 'extended("child", { parent: middle }).resolve({ other: () => true })',
    expected: { toString: "string", other: "boolean" },
    ops: {
      usable: "void view.data().toString.toUpperCase();",
      missing: [["void view.data().toString.⟦toFixed(0)⟧;", "toUpperCase()"]],
    },
  },
  {
    label: "a required callable override named like an Object method",
    setup: 'const top = defineRoute("top", {}).resolve({ toString: () => 41 });\n',
    declaration:
      'defineRoute("child", { parent: top }).resolve({ toString: () => (value: number): string => value.toFixed(2) })',
    expected: { toString: "(value: number) => string" },
    ops: {
      usable: "void view.data().toString(7).toUpperCase();",
      missing: [["void ⟦view.data().toString()⟧;", "view.data().toString(7)", "arity"]],
    },
  },
  {
    label: "a resolver that may be absent named like an Object method, with no inherited one",
    setup: "",
    declaration:
      'defineRoute("child", {}).resolve({ ...(coin ? { valueOf: (): string => "text" } : {}) })',
    expected: { valueOf: "string | undefined" },
    ops: {
      usable: "void view.data().valueOf?.toUpperCase();",
      missing: [["void later<string>(⟦view.data().valueOf⟧);", '""', "assign"]],
    },
  },
  {
    label: "an explicitly optional resolver named toString over an inherited one",
    setup:
      'const top = defineRoute("top", {}).resolve({ toString: (): number => 41 });\nconst inferred = { ...(coin ? { toString: (): string => "yes" } : {}) };\nconst optional: { toString?: () => string } = inferred;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(optional)',
    expected: { toString: "number | string" },
    ops: {
      usable:
        'const text = view.data().toString;\nvoid (typeof text === "number" ? text.toFixed(2) : text.toUpperCase());',
      missing: [
        ["void later<string>(⟦view.data().toString⟧);", "String(view.data().toString)", "assign"],
      ],
    },
  },
  {
    label: "resolvers that may be absent named like Object members below a dictionary",
    setup: `${methodTop}declare const partial: Partial<Record<${memberNames}, () => string>>;\n`,
    declaration: 'defineRoute("child", { parent: top }).resolve(partial)',
    expected: eachMember("number | string | undefined"),
    ops: {
      usable:
        'const text = view.data().toString;\nif (typeof text === "number") {\n  void text.toFixed(2);\n}',
      missing: [
        [
          "void later<string | (() => string) | undefined>(⟦view.data().toString⟧);",
          "undefined",
          "assign",
        ],
        ["void later<string | undefined>(⟦view.data().valueOf⟧);", "undefined", "assign"],
        ["void later<string | undefined>(⟦view.data().constructor⟧);", "undefined", "assign"],
      ],
    },
  },
  {
    label: "a callable resolver that may be absent named like an Object method below a dictionary",
    setup: methodTop,
    declaration:
      'extended("child", { parent: top }).resolve({ ...(coin ? { toString: () => (value: number): string => value.toFixed(2) } : {}) })',
    expected: { toString: "number | ((value: number) => string) | undefined" },
    ops: {
      usable:
        'const format = view.data().toString;\nif (typeof format === "function") {\n  void format(7).toUpperCase();\n}',
      missing: [
        [
          "void later<((value: number) => string) | undefined>(⟦view.data().toString⟧);",
          "undefined",
          "assign",
        ],
      ],
    },
  },
  {
    label: "a dictionary below a resolver that may be absent named like an Object method",
    setup:
      'const top = defineRoute("top", {}).resolve({ ...(coin ? { toString: (): number => 41 } : {}) });\nconst texts: Record<string, () => string> = { total: () => "text" };\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(texts)',
    expected: { toString: "number | string | undefined" },
    ops: {
      usable:
        'const text = view.data().toString;\nif (typeof text === "number") {\n  void text.toFixed(2);\n}',
      missing: [["void later<string | undefined>(⟦view.data().toString⟧);", "undefined", "assign"]],
    },
  },
  {
    label: "resolvers that may be absent named like Object members below a matching pattern",
    setup:
      'declare const methods: Record<`to${string}`, () => number>;\nconst top = defineRoute("top", {}).resolve(methods);\ndeclare const partial: Partial<Record<"toString" | "total", () => string>>;\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(partial)',
    expected: { toString: "number | string | undefined", total: "number | string | undefined" },
    ops: {
      usable:
        'const text = view.data().toString;\nif (typeof text === "number") {\n  void text.toFixed(2);\n}',
      missing: [
        [
          "void later<string | (() => string) | undefined>(⟦view.data().toString⟧);",
          "undefined",
          "assign",
        ],
      ],
    },
  },
  {
    label: "a dictionary's entries named like Object methods beside a symbol resolver",
    setup:
      'const flagKey: unique symbol = Symbol("flag");\nconst top = defineRoute("top", {}).resolve({ [flagKey]: (): boolean => true });\nconst values: Record<string, () => number> = { total: () => 41 };\n',
    declaration: 'defineRoute("child", { parent: top }).resolve(values)',
    expected: { total: "number | undefined" },
    ops: {
      usable:
        'const entry = view.data().toString;\nexact<Equal<typeof entry, number | undefined>>();\nconst flag: boolean = view.data()[flagKey];\nexact<Equal<Pick<ReturnType<typeof view.data>, "toString"> extends Record<"toString", unknown> ? true : false, false>>();',
      missing: [
        ["⟦view.data().toString = 1⟧;", "void view.data().toString", "readonly"],
        ["void later<() => string>(⟦view.data().toString⟧);", '() => ""', "assign"],
      ],
    },
  },
  {
    label: "a choice whose callback a string enum member supplies",
    setup: `${named}declare const maps: { id?: never; other: () => boolean } | { [Name.Id]: () => number };\n`,
    declaration: 'defineRoute("child", {}).resolve(maps)',
    expected: "{ readonly other: boolean } | { readonly id: number }",
    ops: enumSupplied,
  },
  {
    label: "a choice whose string enum key a literal alternative supplies",
    setup: `${named}declare const maps: { [Name.Id]?: never; other: () => boolean } | { id: () => number };\n`,
    declaration: 'extended("child", {}).resolve(maps)',
    expected: "{ readonly other: boolean } | { readonly id: number }",
    ops: enumSupplied,
  },
  {
    label: "an empty resolver map below a typed choice",
    setup: `${top}${typedChoice}const middle = defineRoute("middle", { parent: top }).resolve(choice);\n`,
    declaration: 'extended("child", { parent: middle }).resolve({})',
    expected: `{ readonly score: string } | ${choice}`,
    ops: scoreOps,
  },
];

for (const { label, setup, declaration, expected, ops } of choices) {
  const route = `${setup}const child = ${declaration};
const destination = defineDestination("child", {}, "child");
declare const page: Handle<typeof child>;
declare const tree: ActiveRoute<{ child: { schema: RouteSchema<typeof child> }; home: { schema: RouteSchema<typeof home> } }>;
`;
  const narrowed = (body) =>
    `${route}if (tree.is(destination)) {\n  const view = tree;\n  ${body.replaceAll("\n", "\n  ")}\n}`;
  const onPage = (body) => `${route}const view = page;\n${body}`;

  const shape =
    typeof expected === "string"
      ? `exact<Equal<Flat<ReturnType<typeof view.data>>, ${expected}>>();`
      : Object.entries(expected)
          .map(
            ([key, type]) =>
              `exact<Equal<ReturnType<typeof view.data>[${JSON.stringify(key)}], ${type}>>();`,
          )
          .join("\n");

  for (const [where, block] of Object.entries({ page: onPage, narrowed })) {
    accept(`${where} data of ${label}`, 2, block(`${shape}\n${ops.usable}`));

    for (const [missing, fix, kind = "member"] of ops.missing) {
      reject(
        `${where} data of ${label}: ${missing.slice(missing.indexOf("⟦") + 1, missing.indexOf("⟧"))}`,
        2,
        block(missing),
        fix,
        kind,
      );
    }
  }
}

for (const [label, declaration, type] of [
  ["an own title", 'defineRoute("t", {}).title("T")', "string"],
  ["a callback title", 'defineRoute("t", {}).title(() => of("T"))', "string"],
  ["no title", 'defineRoute("t", {})', "undefined"],
  ["an inherited title", 'defineRoute("t", { parent: defineRoute("p", {}).title("P") })', "string"],
]) {
  accept(
    `the title of ${label}`,
    2,
    `const route = ${declaration};\ndeclare const page: Handle<typeof route>;\nexact<Equal<ReturnType<typeof page.title>, ${type}>>();`,
  );
}

// SPEC §4 and §6: path values and search reads, by key set, requiredness and readonly lists.
accept(
  "page params and search",
  2,
  `exact<Equal<Flat<ReturnType<typeof notesPage.params>>, { readonly id: number }>>();
exact<Equal<Flat<ReturnType<typeof notesPage.search>>, { readonly tag: readonly string[]; readonly page: number; readonly q?: string }>>();`,
);
accept(
  "narrowed params, search and an inherited key",
  2,
  `const child = defineRoute("c/$rest[]", { parent: owner, params: { rest: numberParam } });
const destination = defineDestination("c/$rest[]", { params: { rest: numberParam } }, "child");
declare const tree: ActiveRoute<{ child: { schema: RouteSchema<typeof child> }; home: { schema: RouteSchema<typeof home> } }>;
if (tree.is(destination)) {
  exact<Equal<Flat<ReturnType<typeof tree.params>>, { readonly rest: readonly number[] }>>();
  exact<Equal<Flat<ReturnType<typeof tree.search>>, { readonly 0?: number; readonly q?: string }>>();
}`,
);
reject(
  "pushing onto a search list",
  2,
  'void notesPage.search().tag.⟦push("new")⟧;',
  "slice()",
  "member",
);
reject("setting a handle signal", 2, "void notesPage.⟦search.set({})⟧;", "search()", "member");
reject(
  "writing a catchall element",
  2,
  'declare const page: Handle<typeof docs>;\n⟦page.params().rest[0] = "x"⟧;',
  "void page.params().rest[0]",
  "readonly",
);

// ---------------------------------------------------------------- Rule 3: operations
// SPEC §5, §6 and §9: each call accepts its supported values; changing one fact to an
// unsupported value is refused at that fact. A declared search record or fragment takes an
// explicit undefined in both optional property modes; where the field is forbidden, undefined
// is refused too, but only with exact optional property types (an optional `never` field takes
// undefined otherwise).
const full = '{ params: { id: 1 }, search: { tag: ["a"], q: "x" }, fragment: "summary" }';
/** @type {[string, (values: string) => string][]} */
const calls = [
  ["createUrl", (values) => `createUrl(notes, ${values});`],
  [
    "createUrl of a route copy",
    (values) => `createUrl(routeOf(defineRoute, notesDestination), ${values});`,
  ],
  ["localeUrls", (values) => `localeUrls(notesDestination, ${values});`],
  ["link", (values) => `notesPage.link(${values});`],
  ["navigate", (values) => `void notesPage.navigate(${values});`],
  ["narrowed link", (values) => `if (active.is(notesDestination)) {\n  active.link(${values});\n}`],
  [
    "narrowed navigation",
    (values) => `if (active.is(notesDestination)) {\n  void active.navigate(${values});\n}`,
  ],
  [
    "destination link",
    (values) => `homePage.link(${values.replace("{", "{ to: notesDestination,")});`,
  ],
  [
    "destination navigation",
    (values) => `void homePage.navigate(${values.replace("{", "{ to: notesDestination,")});`,
  ],
  ["parent link", (values) => `editPage.link(${values.replace("{", '{ to: "..",')});`],
  [
    "parent navigation",
    (values) => `void editPage.navigate(${values.replace("{", '{ to: "..",')});`,
  ],
];

for (const [operation, call] of calls) {
  accept(`${operation} with every value`, 3, call(full));
  accept(`${operation} with required values only`, 3, call("{ params: { id: 1 } }"));
  accept(
    `${operation} with an undefined search record and fragment`,
    3,
    call("{ params: { id: 1 }, search: undefined, fragment: undefined }"),
  );
  accept(
    `${operation} with a conditional search record and fragment`,
    3,
    call(
      '{ params: { id: 1 }, search: coin ? { q: "x" } : undefined, fragment: coin ? "top" : undefined }',
    ),
  );
  reject(
    `${operation} with undefined params`,
    3,
    call("{ ⟦params: undefined⟧, fragment: undefined }"),
    "params: { id: 1 }",
    "assign",
  );

  for (const [label, from, to] of [
    ["a wrong param value", "id: 1", 'id: "1"'],
    ["a scalar for a list", 'tag: ["a"]', 'tag: "a"'],
    ["a list of numbers", 'tag: ["a"]', "tag: [1]"],
    ["an unknown search key", 'q: "x"', 'other: "x"'],
    ["an undeclared fragment", '"summary"', '"typo"'],
  ]) {
    reject(
      `${operation} with ${label}`,
      3,
      call(full.replace(from, () => `⟦${to}⟧`)),
      from,
      "assign",
    );
  }

  // The whole argument is the fact: the call's own rewriting (a destination link's `to`) applies
  // to the repair too.
  const repaired = call('⟦{ params: { id: 1 }, search: { q: "x" } }⟧');

  reject(
    `${operation} without its params`,
    3,
    call('⟦{ search: { q: "x" } }⟧'),
    repaired.slice(repaired.indexOf("⟦") + 1, repaired.indexOf("⟧")),
    "assign",
  );
}

swap(
  "a link with a navigation option",
  3,
  "notesPage.link({ params: { id: 1 }§ });",
  "",
  ", replaceUrl: true",
  "assign",
);
accept(
  "a navigation with navigation options",
  3,
  "void notesPage.navigate({ params: { id: 1 }, replaceUrl: true, state: { from: 1 } });",
);
swap("a primary close", 3, "homePage.link({ § });", "", "close: true", "assign");
swap(
  "a primary close by navigation",
  3,
  "void homePage.navigate({ § });",
  "replaceUrl: true",
  "close: true",
  "assign",
);
accept(
  "a branch close",
  3,
  "chatPage.link({ close: true });\nvoid chatPage.navigate({ close: true, replaceUrl: true });",
);
// A variable bypasses the excess property check that already rejects inline targets.
for (const method of ["link", "navigate"]) {
  for (const [name, handle, values] of [
    ["own params", "chatPage", 'params: { room: "a" }'],
    ["own primary", "homePage", "to: undefined"],
    ["parent", "editPage", 'to: "..", params: { id: 1 }'],
    ["destination", "homePage", 'to: chatDestination, params: { room: "a" }'],
  ]) {
    swap(
      `stored close with ${name} on ${method}`,
      3,
      `const open = { ${values} } as const;
       const mixed = { ...open, close: true } as const;
       void ${handle}.${method}(§);`,
      "open",
      "mixed",
      "assign",
    );
  }
  swap(
    `stored undefined close on ${method}`,
    3,
    `const open = { params: { room: "a" } };
     const mixed = { ...open, close: undefined };
     void chatPage.${method}(§);`,
    "open",
    "mixed",
    "assign",
  );
  cases.at(-1).expect = (exactOptional) => (exactOptional ? "assign" : "accept");
  accept(
    `stored branch closes on ${method}`,
    3,
    `const own = { close: true } as const;
     const target = { to: chatDestination, close: true } as const;
     void chatPage.${method}(own);
     void homePage.${method}(target);`,
  );
}
swap(
  "a branch close with values",
  3,
  "chatPage.link({ close: true§ });",
  "",
  ', params: { room: "a" }',
  "assign",
);
swap(
  "a fragment on a branch",
  3,
  'createUrl(chat, { params: { room: "a" }§ });',
  "",
  ', fragment: "x"',
  "assign",
);
swap(
  "search on a branch",
  3,
  'chatPage.link({ params: { room: "a" }§ });',
  "",
  ", search: {}",
  "assign",
);
swap("params on a pathless route", 3, "createUrl(home, { § });", "", "params: {}", "assign");
// An optional `never` field takes undefined unless optional property types are exact, a
// documented compiler limit; `fix` removes the field.
for (const [label, text] of [
  ["explicitly undefined params on a pathless route", "createUrl(home, { ⟦params: undefined⟧ });"],
  ["an undefined search record on a searchless route", "createUrl(home, { ⟦search: undefined⟧ });"],
  [
    "an undefined fragment on a route without fragments",
    "createUrl(home, { ⟦fragment: undefined⟧ });",
  ],
  [
    "an undefined search record in localeUrls on a searchless route",
    "localeUrls(homeDestination, { ⟦search: undefined⟧ });",
  ],
  ["an undefined search record in a searchless link", "homePage.link({ ⟦search: undefined⟧ });"],
  [
    "an undefined fragment in a navigation without fragments",
    "void homePage.navigate({ ⟦fragment: undefined⟧ });",
  ],
  [
    "an undefined fragment in a destination link without fragments",
    "notesPage.link({ to: homeDestination, ⟦fragment: undefined⟧ });",
  ],
  [
    "an undefined fragment on a branch",
    'createUrl(chat, { params: { room: "a" }, ⟦fragment: undefined⟧ });',
  ],
  [
    "an undefined search record in a branch link",
    'chatPage.link({ params: { room: "a" }, ⟦search: undefined⟧ });',
  ],
  [
    "an undefined search record in a branch destination navigation",
    'void homePage.navigate({ to: chatDestination, params: { room: "a" }, ⟦search: undefined⟧ });',
  ],
  ["an undefined fragment on a close", "chatPage.link({ close: true, ⟦fragment: undefined⟧ });"],
  [
    "an undefined search record on a destination close",
    "void homePage.navigate({ to: chatDestination, close: true, ⟦search: undefined⟧ });",
  ],
]) {
  cases.push({
    id: label,
    rule: 3,
    text,
    fix: "",
    expect: (exactOptional) => (exactOptional ? "assign" : "accept"),
  });
}
reject(
  "search before narrowing",
  3,
  'active.link({ ⟦search: { tag: ["a"] }⟧ });',
  'to: notesDestination, params: { id: 1 }, search: { tag: ["a"] }',
  "assign",
);
swap(
  "a parent link",
  3,
  'editPage.link({ to: "..", § });',
  "params: { id: 1 }",
  'params: { id: "1" }',
  "assign",
);
swap(
  "a parent link without a parent",
  3,
  "notesPage.link({ to: §, params: { id: 1 } });",
  "notesDestination",
  '".."',
  "assign",
);
swap(
  "a destination close with values",
  3,
  "homePage.link({ to: chatDestination, close: true§ });",
  "",
  ', fragment: "x"',
  "assign",
);
swap(
  "a close of a primary destination",
  3,
  "homePage.link({ to: §, close: true });",
  "chatDestination",
  "notesDestination",
  "assign",
);

const forwarding = 'defineRoute("old/$id", { params: { id: numberParam } })';

accept(
  "a redirect forwarding by name",
  3,
  `${forwarding}.redirect({ to: notesDestination, search: { mode: "preserve" }, fragment: { mode: "drop" } });`,
);
swap(
  "a redirect fragment",
  3,
  `${forwarding}.redirect({ to: notesDestination, search: { mode: "drop" }, fragment: { mode: "replace", value: § } });`,
  '"top"',
  '"typo"',
  "assign",
);
swap(
  "a redirect search value",
  3,
  `${forwarding}.redirect({ to: notesDestination, search: { mode: "replace", values: { § } }, fragment: { mode: "drop" } });`,
  "page: 2",
  "other: 2",
  "assign",
);
reject(
  "a redirect without a search policy",
  3,
  `${forwarding}.redirect(⟦{ to: notesDestination, fragment: { mode: "drop" } }⟧);`,
  '{ to: notesDestination, search: { mode: "drop" }, fragment: { mode: "drop" } }',
  "assign",
);
reject(
  "a redirect that can't forward a param",
  3,
  'defineRoute("old", {}).redirect(⟦{ to: notesDestination, search: { mode: "drop" }, fragment: { mode: "drop" } }⟧);',
  '{ to: homeDestination, search: { mode: "drop" }, fragment: { mode: "drop" } }',
  "assign",
);
swap(
  "a redirect to a route",
  3,
  `${forwarding}.redirect({ to: §, search: { mode: "drop" }, fragment: { mode: "drop" } });`,
  "notesDestination",
  "notes",
  "assign",
);
