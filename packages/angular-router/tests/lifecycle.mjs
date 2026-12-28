import assert from "node:assert/strict";
import { cp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { emitPackage, extensionSource } from "./extension/emit.mjs";

const packageDirectory = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(packageDirectory, "../..");
const evidence = resolve(process.argv[2]);

await mkdir(evidence);

const fixture = join(evidence, "consumer");

await cp(join(repository, "examples/angular-router"), fixture, {
  recursive: true,
  filter: (path) =>
    !/(?:^|\/)(?:node_modules|dist|\.angular|generated)(?:\/|$)/.test(path) &&
    !path.endsWith("route.generated.ts") &&
    !path.endsWith("destination.generated.ts"),
});

// These fixtures author paths and parents by hand, so they opt out of filesystem mode.
const configuration = JSON.parse(await readFile(join(fixture, "angular.json"), "utf8"));

configuration.projects.proof.architect.build.options.autoDefineRoutes = false;
await writeFile(join(fixture, "angular.json"), JSON.stringify(configuration));

const metadata = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));

for (const name of new Set([
  ...Object.keys(metadata.dependencies),
  ...Object.keys(metadata.devDependencies),
  "@loozo/angular-router",
])) {
  const link = join(fixture, "node_modules", name);

  await mkdir(dirname(link), { recursive: true });

  let target = join(packageDirectory, "node_modules", name);

  if (name === "@loozo/angular-router") {
    target = packageDirectory;
  }

  await symlink(target, link, "dir");
}

// The test route extension, installed as a published package: emitted JS and declarations.
await emitPackage(fixture, "@fixture/route-extension", { "index.ts": await extensionSource() });

const require = createRequire(join(packageDirectory, "package.json"));
const { Architect } = require("@angular-devkit/architect");
const { WorkspaceNodeModulesArchitectHost } = require("@angular-devkit/architect/node");
const nativeRequire = createRequire(require.resolve("@angular-devkit/architect"));
const core = nativeRequire("@angular-devkit/core");
const { NodeJsSyncHost } = nativeRequire("@angular-devkit/core/node");
const { chromium } = require("playwright");

async function write(name, value) {
  await mkdir(dirname(join(fixture, name)), { recursive: true });
  await writeFile(join(fixture, name), value);
}

await write(
  "src/probes.ts",
  `import { InjectionToken, inject } from '@angular/core';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';

export const token = new InjectionToken<string>('route entry');
export const localSymbol = Symbol('local data');
export const opaque = { nested: { value: 'opaque identity' } };
export const calls: string[] = [];
export const inputs: any[] = [];
export const constructorResults: number[] = [];
export const leaves: any[][] = [];
// Labels whose parser accepts the matching parse and rejects later ones: a nondeterministic codec.
const failAfter = new Map<string, number>();
let leave = true;

export function allowLeave(value: boolean) {
  leave = value;
}

export function canLeave(...args: any[]) {
  leaves.push(args);
  return leave;
}

export function failAfterMatching(label: string) {
  failAfter.set(label, 1);
}

export function codec(key: string) {
  return {
    parse: (raw: string): number => {
      const label = key + ':' + raw;
      const passes = failAfter.get(label);

      calls.push(label);

      if (passes === 0) {
        throw new Error('nondeterministic failure');
      }

      if (passes !== undefined) {
        failAfter.set(label, passes - 1);
      }

      const value = Number(raw);

      if (raw.trim() === '' || !Number.isFinite(value)) {
        throw new Error('bad number');
      }

      return value;
    },
    stringify: (value: number) => String(value),
  };
}

// Typed loosely enough to slip past the declaration type check, as JavaScript could.
export const thenableCodec: { parse(raw: string): any; stringify(value: any): string } = {
  parse: (raw) => {
    calls.push('thenable:' + raw);
    return Promise.reject(new Error('stray thenable rejection'));
  },
  stringify: (value) => String(value),
};

export function record(value: any): number {
  const entry = inject(token);

  if (entry !== 'item entry') {
    throw new Error('DI lost');
  }

  inputs.push(value);
  return value.params.id;
}

export function constructorResult(value: any): number {
  const result = record(value);

  constructorResults.push(result);
  return result;
}

export const slowEntries: number[] = [];
let gate: Promise<void> | undefined;

// Holds the next slow resolver until the returned function runs.
export function holdResolver(): () => void {
  let open!: () => void;

  gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return open;
}

export function slow(value: any): number | Promise<number> {
  const held = gate;

  slowEntries.push(value.params.id);
  gate = undefined;

  if (!held) {
    return value.params.id;
  }

  return held.then(() => value.params.id);
}

export const ancestry: {
  inputs: any;
  child: ActivatedRouteSnapshot;
  state: RouterStateSnapshot;
  entry: string;
}[] = [];

export function parentGuard(
  value: any,
  child: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) {
  const entry = inject(token);

  ancestry.push({ inputs: value, child, state, entry });
  return true;
}

export let promiseConstructor: PromiseConstructor = Promise;
export let guardPromise: Promise<boolean> | undefined;
export let resolverPromise: Promise<number> | undefined;
export let finishGuard: (value: boolean) => void;
export let finishResolver: (value: number) => void;
export const promiseEntries: string[] = [];

export function usePromises(constructor: PromiseConstructor) {
  promiseConstructor = constructor;
  guardPromise = undefined;
  resolverPromise = undefined;
}

export function promiseGuard(): Promise<boolean> {
  promiseEntries.push(inject(token));
  guardPromise = new promiseConstructor<boolean>((resolve) => {
    finishGuard = resolve;
  });
  return guardPromise;
}

export const resolverCalls: string[] = [];
export const matchEntries: any[] = [];
export const activations: any[] = [];
export const invalidErrors: any[] = [];
export const decisionEntries: string[] = [];
let decision: () => unknown = () => false;

export function decideWith(next: () => unknown) {
  decision = next;
}

export function decide(error: any): any {
  decisionEntries.push(inject(token));
  invalidErrors.push(error);
  return decision();
}

export function promiseResolver(): Promise<number> {
  promiseEntries.push(inject(token));
  resolverPromise = new promiseConstructor<number>((resolve) => {
    finishResolver = resolve;
  });
  return resolverPromise;
}
`,
);

const simplePage = `import { Component } from '@angular/core';

@Component({ template: '<p>native destination</p>' })
export default class Destination {}
`;

await write(
  "src/routes/plain/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { codec, canLeave } from '../../probes.js';

export default defineRoute('plain/$id', { params: { id: codec('id') }, search: { score: codec('score') } }).canDeactivate([canLeave]);
`,
);
await write(
  "src/routes/plain/page.ts",
  `import { Component, Injector, inject, runInInjectionContext } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="plain">plain</p>' })
export default class Plain {
  readonly handle = injectRoute();
  readonly injector = inject(Injector);

  constructor() {
    (window as any).plain = this;
  }

  connect() {
    const scope = Injector.create({ parent: this.injector, providers: [] });
    const handle = runInInjectionContext(scope, injectRoute);

    return { handle, destroy: () => scope.destroy() };
  }
}
`,
);
await write(
  "src/routes/blocked/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';

export default defineRoute('blocked', {});
`,
);
await write("src/routes/blocked/page.ts", simplePage);
await write(
  "src/routes/team/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import { codec } from '../../probes.js';

export default defineRoute('teams/$teamId', {
  params: { teamId: numberParam },
  search: { score: codec('score') },
});
`,
);
await write(
  "src/routes/item/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import team from '../team/definition.js';
import { codec, record, constructorResult, token, localSymbol, opaque, slow } from '../../probes.js';

export default defineRoute('items/$id', { parent: team, params: { id: codec('item') } }).providers([{ provide: token, useValue: 'item entry' }]).canActivate([(value) => {
    record(value);
    return true;
  }]).title((value) => Promise.resolve('Item ' + record(value))).resolve({
    item: record,
    [localSymbol]: record,
    constructor: constructorResult,
    empty: () => undefined,
    opaque: () => opaque,
    slow,
  }).runGuardsAndResolvers('paramsOrQueryParamsChange');
`,
);
await write(
  "src/routes/item/page.ts",
  `import { Component, effect, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="item">item</p>' })
export default class Item {
  readonly native = inject(ActivatedRoute);
  readonly handle = injectRoute();
  // Committed values exist from the first, synchronous read.
  readonly first = {
    params: this.handle.params(),
    search: this.handle.search(),
    data: this.handle.data(),
  };
  readonly seen: [any, any, any][] = [];
  // Native subscribers registered after the handle read its new values.
  readonly notified: [string, any, any][] = [];

  constructor() {
    (window as any).item = this;
    effect(() => {
      this.seen.push([this.handle.params(), this.handle.search(), this.handle.data()]);
    });
    this.native.queryParams.subscribe(() => {
      this.notified.push(['queryParams', this.handle.params(), this.handle.search()]);
    });
    this.native.params.subscribe(() => {
      this.notified.push(['params', this.handle.params(), this.handle.search()]);
    });
  }
}
`,
);
await write(
  "src/routes/preserved/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';

export default defineRoute('preserved/$id', {
  params: { id: numberParam },
  search: {
    score: {
      parse: (raw: string): number => {
        throw new Error('preserved search is never parsed by the redirect');
      },
      stringify: (value: number) => String(value),
    },
  },
});
`,
);
await write("src/routes/preserved/page.ts", simplePage);
await write(
  "src/routes/alias/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import { destination as target } from '../preserved/destination.generated.js';
import { codec } from '../../probes.js';

export default defineRoute('alias/$id', { params: { id: codec('alias') }, search: { score: numberParam } }).redirect({
    to: target,
    search: { mode: 'preserve' },
    fragment: { mode: 'drop' },
  });
`,
);
await write(
  "src/routes/thenable-alias/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { destination as target } from '../preserved/destination.generated.js';
import { thenableCodec } from '../../probes.js';

export default defineRoute('thenable-alias/$id', { params: { id: thenableCodec } }).redirect({ to: target, params: { id: 'id' }, search: { mode: 'drop' }, fragment: { mode: 'drop' } });
`,
);
await write(
  "src/routes/earlier/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';

export default defineRoute('duplicate/100', {});
`,
);
await write(
  "src/routes/declaring/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import earlier from '../earlier/definition.js';
import { parentGuard, token } from '../../probes.js';

export default defineRoute('teams/$teamId', { parent: earlier, params: { teamId: numberParam } }).providers([{ provide: token, useValue: 'parent entry' }]).canActivateChild([parentGuard]);
`,
);
await write(
  "src/routes/guarded/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import declaring from '../declaring/definition.js';

// Static, so only the declaring parent has a generated matching guard to check identity.
export default defineRoute('items/9', { parent: declaring });
`,
);
await write("src/routes/guarded/page.ts", simplePage);
await write(
  "src/routes/promise-guard/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { promiseGuard, token } from '../../probes.js';

export default defineRoute('promise-guard', {}).providers([{ provide: token, useValue: 'promise entry' }]).canActivate([promiseGuard]);
`,
);
await write("src/routes/promise-guard/page.ts", simplePage);
await write(
  "src/routes/promise-resolver/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { promiseResolver, token } from '../../probes.js';

export default defineRoute('promise-resolver', {}).providers([{ provide: token, useValue: 'promise entry' }]).resolve({ answer: promiseResolver });
`,
);
await write(
  "src/routes/promise-resolver/page.ts",
  `import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="promise">native resolved number</p>' })
export default class Answer {
  readonly native = inject(ActivatedRoute);
  readonly handle = injectRoute();

  constructor() {
    (window as any).answer = this;
  }
}
`,
);

// Matching: invalid local path params fall through to the closest catchall.
const marked = (id) => `import { Component } from '@angular/core';

@Component({ template: '<p id="${id}">${id}</p>' })
export default class Marked {}
`;

await write(
  "src/routes/missing/definition.ts",
  `import { defineRoute, stringParam } from '@loozo/angular-router';

export default defineRoute('$segments[]', { params: { segments: stringParam } });
`,
);
await write("src/routes/missing/page.ts", marked("missing"));
await write(
  "src/routes/shop/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';

export default defineRoute('shop', {});
`,
);
await write(
  "src/routes/shop/page.ts",
  `import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({ imports: [RouterOutlet], template: '<router-outlet />' })
export default class Shop {}
`,
);
await write(
  "src/routes/shop-item/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import shop from '../shop/definition.js';

export default defineRoute('$id', { parent: shop, params: { id: numberParam } });
`,
);
await write("src/routes/shop-item/page.ts", marked("shop-item"));
await write(
  "src/routes/shop-missing/definition.ts",
  `import { defineRoute, stringParam } from '@loozo/angular-router';
import shop from '../shop/definition.js';

export default defineRoute('$rest[]', { parent: shop, params: { rest: stringParam } });
`,
);
await write("src/routes/shop-missing/page.ts", marked("shop-missing"));
await write(
  "src/routes/kind/definition.ts",
  `import { defineRoute, enumParam } from '@loozo/angular-router';
import { resolverCalls } from '../../probes.js';

export default defineRoute('kinds/$kind', { params: { kind: enumParam(['a', 'b']) } }).resolve({
    seen: ({ params }) => {
      resolverCalls.push(params.kind);
      return params.kind;
    },
  });
`,
);
await write("src/routes/kind/page.ts", marked("kind"));
await write(
  "src/routes/decided/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import { decide, token } from '../../probes.js';

export default defineRoute('decided/$id', { params: { id: numberParam } }).providers([{ provide: token, useValue: 'decided entry' }]).onInvalidParams(decide);
`,
);
await write("src/routes/decided/page.ts", marked("decided"));
await write(
  "src/routes/thenable/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { decide, thenableCodec, token } from '../../probes.js';

export default defineRoute('thenable/$id', { params: { id: thenableCodec } }).providers([{ provide: token, useValue: 'thenable entry' }]).onInvalidParams(decide);
`,
);
await write("src/routes/thenable/page.ts", marked("thenable"));
await write(
  "src/routes/thenable-search/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { activations, thenableCodec } from '../../probes.js';

export default defineRoute('thenable-search', { search: { q: thenableCodec } }).canActivate([(inputs) => {
    activations.push(inputs);
    return true;
  }]);
`,
);
await write("src/routes/thenable-search/page.ts", marked("thenable-search"));
// No authored callbacks: only the generated matching guard can parse this search.
await write(
  "src/routes/thenable-plain/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { thenableCodec } from '../../probes.js';

export default defineRoute('thenable-plain', { search: { q: thenableCodec } });
`,
);
await write("src/routes/thenable-plain/page.ts", marked("thenable-plain"));
await write(
  "src/routes/thenable-query/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import { decide, thenableCodec, token } from '../../probes.js';

export default defineRoute('thenable-query/$id', { params: { id: numberParam }, search: { q: thenableCodec } }).providers([{ provide: token, useValue: 'thenable entry' }]).onInvalidParams(decide);
`,
);
await write(
  "src/routes/thenable-query/page.ts",
  `import { Component } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="thenable-query">{{ handle.params().id }}</p>' })
export default class ThenableQuery {
  readonly handle = injectRoute();

  constructor() {
    (window as any).thenableQuery = this;
  }
}
`,
);
await write(
  "src/routes/matched/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { codec, matchEntries } from '../../probes.js';

export default defineRoute('matched/$id', { params: { id: codec('matched') }, search: { q: codec('query') } }).canMatch([(inputs) => {
    matchEntries.push(inputs);
    return true;
  }]);
`,
);
await write("src/routes/matched/page.ts", marked("matched"));
await write(
  "src/routes/searching/definition.ts",
  `import { arrayParam, defineRoute, enumParam, numberParam, withFallback } from '@loozo/angular-router';

export default defineRoute('searching', { search: {
    sort: enumParam(['asc', 'desc']),
    page: withFallback(numberParam, 1),
    tag: arrayParam(enumParam(['a', 'b', 'c'])),
  } }).runGuardsAndResolvers('paramsOrQueryParamsChange').resolve({ search: ({ search }) => search });
`,
);
await write(
  "src/routes/searching/page.ts",
  `import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="searching">searching</p>' })
export default class Searching {
  readonly native = inject(ActivatedRoute);
  readonly handle = injectRoute();

  constructor() {
    (window as any).searching = this;
  }
}
`,
);

// Redirects into the list keep repeated keys (preserve) or write them (replace).
for (const [name, search] of [
  ["searching-preserve", "{ mode: 'preserve' }"],
  ["searching-replace", "{ mode: 'replace', values: { tag: ['b', 'a', 'b'], page: 2 } }"],
  ["searching-replace-empty", "{ mode: 'replace', values: { tag: [] } }"],
]) {
  await write(
    `src/routes/${name}/definition.ts`,
    `import { defineRoute } from '@loozo/angular-router';
import { destination as searching } from '../searching/destination.generated.js';

export default defineRoute('${name}', {}).redirect({ to: searching, search: ${search}, fragment: { mode: 'drop' } });
`,
  );
}

// Inherited resolver data: a layout page resolving a team, a pathless node with a resolver of
// its own, and a member page whose handle reads the whole chain's results.
await write(
  "src/squad-probes.ts",
  `export const squadCalls: string[] = [];
// An authored symbol resolver key on the dynamically titled layout, next to Angular's own symbol title entry.
export const squadSymbol = Symbol('squad symbol');
let gate: Promise<void> | undefined;

// Holds the next team resolver until the returned function runs.
export function holdTeam(): () => void {
  let open!: () => void;

  gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return open;
}

export function team(id: number): { id: number; name: string } | Promise<{ id: number; name: string }> {
  const held = gate;

  squadCalls.push('team:' + id);
  gate = undefined;

  if (held) {
    return held.then(() => ({ id, name: 'Team ' + id }));
  }

  return { id, name: 'Team ' + id };
}
`,
);
await write(
  "src/routes/squad/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import { squadSymbol, team } from '../../squad-probes.js';

export default defineRoute('squads/$teamId', { params: { teamId: numberParam } }).resolve({
    team: ({ params }) => team(params.teamId),
    label: () => 'squad label',
    [squadSymbol]: () => 'squad symbol',
  }).title(({ params }) => 'Squad ' + params.teamId);
`,
);
await write(
  "src/routes/squad/page.ts",
  `import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { injectRoute } from './route.generated.js';

@Component({ imports: [RouterOutlet], template: '<h1 id="squad">{{ handle.data().team.name }}</h1><router-outlet />' })
export default class Squad {
  readonly handle = injectRoute();

  constructor() {
    (window as any).squad = this;
  }
}
`,
);
await write(
  "src/routes/squad-scope/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import squad from '../squad/definition.js';

export default defineRoute('', { parent: squad }).resolve({ scope: () => 'pathless scope' });
`,
);
await write(
  "src/routes/squad-member/definition.ts",
  `import { defineRoute, numberParam } from '@loozo/angular-router';
import scope from '../squad-scope/definition.js';
import { squadCalls } from '../../squad-probes.js';

export default defineRoute('members/$memberId', { parent: scope, params: { memberId: numberParam } }).resolve({
    member: ({ params }) => {
      squadCalls.push('member:' + params.teamId + '/' + params.memberId);
      return { teamId: params.teamId, id: params.memberId };
    },
    // Hides the team's label of the same name.
    label: () => 42,
  });
`,
);
await write(
  "src/routes/squad-member/page.ts",
  `import { Component, effect } from '@angular/core';
import { injectRoute } from './route.generated.js';

let instances = 0;

@Component({ template: '<p id="squad-member">{{ handle.data().team.name }} / {{ handle.data().member.id }}</p>' })
export default class SquadMember {
  readonly handle = injectRoute();
  readonly instance = ++instances;
  // Inherited data exists from the first, synchronous read.
  readonly first = { params: this.handle.params(), data: this.handle.data(), title: this.handle.title() };
  readonly seen: [any, any, string][] = [];

  constructor() {
    (window as any).squadMember = this;
    effect(() => {
      this.seen.push([this.handle.params(), this.handle.data(), this.handle.title()]);
    });
  }
}
`,
);

await write(
  "src/type-proof.ts",
  `import type { Signal } from '@angular/core';
import { injectRoute } from './routes/item/route.generated.js';
import { injectRoute as searchingRoute } from './routes/searching/route.generated.js';
import { injectRoute as squadRoute } from './routes/squad/route.generated.js';
import { injectRoute as squadMemberRoute } from './routes/squad-member/route.generated.js';
import { destination as squadMember } from './routes/squad-member/destination.generated.js';
import { destination as searchingDestination } from './routes/searching/destination.generated.js';
import { injectActiveRoute } from '../generated/routes.generated.js';
import { localSymbol } from './probes.js';

const handle = injectRoute();
const params = handle.params();
const team: number = params.teamId;
const id: number = params.id;
const data = handle.data();
const symbol: number = data[localSymbol];
const item: number = data.item;
// An Object.prototype name is an ordinary resolver key: its own result is delivered.
const named: number = data.constructor;
const empty: undefined = data.empty;
const slow: number = data.slow;
const search: Signal<Readonly<{ score?: number }>> = handle.search;

// @ts-expect-error readonly local symbol binding
data[localSymbol] = 1;
// @ts-expect-error readonly signal, not writable
handle.search.set({ score: 1 });
// @ts-expect-error a signal, not a Resource
handle.params.hasValue();

const searching = searchingRoute();
const searched = searching.search();
const page: number = searched.page;
// @ts-expect-error A key without a fallback may be absent.
const sort: 'asc' | 'desc' = searched.sort;
// An array key always reads an array.
const tags: readonly ('a' | 'b' | 'c')[] = searched.tag;

// Every searching key may be omitted when writing a URL.
searching.link({});
searching.link({ search: { page: 2 } });
// @ts-expect-error A supplied fallback key keeps its codec type.
searching.link({ search: { page: '2' } });
searching.link({ search: { tag: ['a', 'a'] } });
searching.link({ search: { tag: [] } });
// @ts-expect-error An array key takes an array.
searching.link({ search: { tag: 'a' } });

// A member's data carries its ancestors' resolver results; its own key wins a collision.
const memberData = squadMemberRoute().data();
const teamName: string = memberData.team.name;
const label: number = memberData.label;
const scope: string = memberData.scope;
const memberId: number = memberData.member.id;
// @ts-expect-error No route in the chain resolves this key.
memberData.missing;
// The layout's own handle has only its own keys.
const squadLabel: string = squadRoute().data().label;
// @ts-expect-error A parent's data doesn't include its descendants' results.
squadRoute().data().member;
// A title is a string when the route or an ancestor declares one, else undefined.
const ownTitle: Signal<string> = handle.title;
const layoutTitle: Signal<string> = squadRoute().title;
const inheritedTitle: Signal<string> = squadMemberRoute().title;
const untitled: Signal<undefined> = searching.title;
// @ts-expect-error No route in the chain declares a title.
const missingTitle: Signal<string> = searching.title;
// Before narrowing, the active title reads the union of the set's title types.
const active = injectActiveRoute()()!;
const activeTitle: Signal<string | undefined> = active.title;
// @ts-expect-error Not every route of the set declares a title.
const everyTitle: Signal<string> = active.title;
const crumbs: readonly (string | undefined)[] = active.chain.map((route) => route.title());

if (active.is(squadMember)) {
  const narrowedTitle: Signal<string> = active.title;
}

if (active.is(searchingDestination)) {
  const narrowedUntitled: Signal<undefined> = active.title;
}
`,
);
// Route extension callbacks: only authored callback adapters build the extension's members,
// once per route, snapshot and phase; handles keep the base inputs. Router generation writes
// no copy data, so `remote` is empty here; the Launch-shaped app below covers data.
await write(
  "src/extension-probes.ts",
  `export const extensionEntries: { kind: string; inputs: any }[] = [];
`,
);
await write(
  "src/routes/ext-reused/definition.ts",
  `import { numberParam, stringParam } from '@loozo/angular-router';
import { defineRoute } from '@fixture/route-extension';
import { extensionEntries } from '../../extension-probes.js';

export default defineRoute('ext-reused/$id', { params: { id: numberParam }, search: { q: stringParam } })
  .remote(({ query }) => ({ account: { me: query(() => 'reused me') } }))
  .resolve({
    value: (inputs) => {
      extensionEntries.push({ kind: 'reused resolver', inputs });
      return 'reused ' + Object.keys(inputs.remote).length;
    },
  });
`,
);
await write(
  "src/routes/ext-reused/page.ts",
  `import { Component } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="ext-reused">{{ handle.params().id }}:{{ handle.search().q }}</p>' })
export default class ExtensionReused {
  readonly handle = injectRoute();

  constructor() {
    (window as any).extensionReused = this;
  }
}
`,
);
await write(
  "src/routes/ext-shared/definition.ts",
  `import { numberParam, stringParam } from '@loozo/angular-router';
import { defineRoute } from '@fixture/route-extension';
import { extensionEntries } from '../../extension-probes.js';

export default defineRoute('ext-shared/$id', { params: { id: numberParam }, search: { q: stringParam } })
  .remote(({ query }) => ({ account: { me: query(() => 'shared me') } }))
  .canMatch([
    (inputs) => {
      extensionEntries.push({ kind: 'match 1', inputs });
      return true;
    },
    (inputs) => {
      extensionEntries.push({ kind: 'match 2', inputs });
      return true;
    },
  ])
  .canActivate([
    (inputs) => {
      extensionEntries.push({ kind: 'activate', inputs });
      return true;
    },
  ])
  .resolve({
    value: (inputs) => {
      extensionEntries.push({ kind: 'resolver', inputs });
      return 'shared ' + Object.keys(inputs.remote).length;
    },
  })
  .title((inputs) => {
    extensionEntries.push({ kind: 'title', inputs });
    return 'Shared ' + inputs.params.id;
  });
`,
);
await write(
  "src/routes/ext-shared/page.ts",
  `import { Component } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="ext-shared">{{ handle.data().value }}</p>' })
export default class ExtensionShared {
  readonly handle = injectRoute();

  constructor() {
    (window as any).extensionShared = this;
  }
}
`,
);
await write(
  "src/extension-proof.ts",
  `import { ApplicationRef, inject, provideEnvironmentInitializer } from '@angular/core';
import { Router } from '@angular/router';
import { inputProbe } from '@fixture/route-extension';
import { extensionEntries } from './extension-probes.js';

export const extensionProofProvider = provideEnvironmentInitializer(() => {
  const router = inject(Router);
  const app = inject(ApplicationRef);
  const probe = inject(inputProbe);

  async function visit(url: string): Promise<void> {
    if (!(await router.navigateByUrl(url))) {
      throw new Error('navigation failed: ' + url);
    }

    await app.whenStable();
  }

  (window as any).extensionProof = async () => {
    // A resolver, then a query-only navigation under the default rerun policy.
    const before = probe.calls;

    await visit('/ext-reused/8?q=first');

    const page = (window as any).extensionReused;
    const firstSearch = page.handle.search();

    await visit('/ext-reused/8?q=second');

    const reused = {
      samePage: (window as any).extensionReused === page,
      resolverRuns: extensionEntries.filter((entry) => entry.kind === 'reused resolver').length,
      inputCalls: probe.calls - before,
      first: firstSearch.q,
      search: page.handle.search().q,
      value: page.handle.data().value,
      handleHasRemote: 'remote' in page.handle.params() || 'remote' in page.handle.search(),
    };

    // Matching and activation phases on one navigation.
    const shared = probe.calls;

    await visit('/ext-shared/9?q=shared');

    const entries = extensionEntries.filter((entry) => !entry.kind.startsWith('reused'));
    const byKind = (kind: string) => entries.find((entry) => entry.kind === kind)!.inputs;
    const activation = byKind('activate');
    const matching = byKind('match 1');
    const handle = (window as any).extensionShared.handle;

    return {
      reused,
      shared: {
        kinds: entries.map((entry) => entry.kind).sort(),
        activationShared: activation === byKind('resolver') && activation === byKind('title'),
        matchingShared: matching === byKind('match 2'),
        phasesDistinct: matching !== activation,
        frozen: Object.isFrozen(activation) && Object.isFrozen(matching),
        remote: activation.remote,
        matchingRemote: matching.remote,
        request: activation.request,
        sameParams: activation.params === handle.params() && activation.search === handle.search(),
        inputCalls: probe.calls - shared,
        title: document.title,
        value: handle.data().value,
      },
    };
  };
});
`,
);
await write(
  "src/proof.ts",
  `import { ApplicationRef, Injector, inject, provideEnvironmentInitializer, runInInjectionContext } from '@angular/core';
import {
  Router, RedirectCommand, ActivationEnd, type ActivatedRouteSnapshot, type RouterStateSnapshot,
} from '@angular/router';
import { recordFacts, resolverKeys } from '@loozo/angular-router/_generated';
import { injectActiveRoute } from '../generated/routes.generated.js';
import { destination as squadDestination } from './routes/squad/destination.generated.js';
import { destination as squadScope } from './routes/squad-scope/destination.generated.js';
import { destination as squadMember } from './routes/squad-member/destination.generated.js';
import { destination as itemDestination } from './routes/item/destination.generated.js';
import {
  calls, inputs, localSymbol, leaves, allowLeave, failAfterMatching, constructorResults, opaque,
  ancestry, usePromises, promiseConstructor, guardPromise, resolverPromise, finishGuard,
  finishResolver, promiseEntries, resolverCalls, matchEntries, activations, invalidErrors,
  decisionEntries, decideWith, holdResolver, slowEntries,
} from './probes.js';
import { holdTeam, squadCalls, squadSymbol } from './squad-probes.js';
import { of } from 'rxjs';

const wait = (ms = 20) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function check(value: unknown, label: string): void {
  if (!value) {
    throw new Error(label);
  }
}

// Element-wise, so symbol keys count (JSON.stringify drops them).
function sameKeys(object: object, expected: readonly PropertyKey[]): boolean {
  return sameList(Reflect.ownKeys(object), expected);
}

// The same entries, in order.
function sameList(list: readonly PropertyKey[], expected: readonly PropertyKey[]): boolean {
  if (list.length !== expected.length) {
    return false;
  }

  for (let index = 0; index < list.length; index += 1) {
    if (list[index] !== expected[index]) {
      return false;
    }
  }

  return true;
}

// The same keys, each with the identical value.
function sameData(left: any, right: any): boolean {
  const keys = Reflect.ownKeys(left);

  if (!sameKeys(right, keys)) {
    return false;
  }

  for (const key of keys) {
    if (!Object.is(left[key], right[key])) {
      return false;
    }
  }

  return true;
}

// Whether an own key of the data holds the resolved title.
function holdsTitle(data: any, title: string): boolean {
  for (const key of Reflect.ownKeys(data)) {
    if (data[key] === title) {
      return true;
    }
  }

  return false;
}

// Path values parse once while matching and once more for the activated route.
function parses(label: string): number {
  return calls.filter((value) => value === label).length;
}

async function until(test: () => boolean, label: string) {
  const end = Date.now() + 6000;

  while (!test()) {
    check(Date.now() < end, label);
    await wait(5);
  }
}

export const proofProvider = provideEnvironmentInitializer(() => {
  const router = inject(Router);
  const app = inject(ApplicationRef);
  const environment = inject(Injector);
  const unhandled: unknown[] = [];

  // An active-route reader in its own injection context, destroyed on demand.
  function reader() {
    const scope = Injector.create({ parent: environment, providers: [] });

    return { read: runInInjectionContext(scope, injectActiveRoute), destroy: () => scope.destroy() };
  }

  // The committed snapshot of the native record at this path.
  function committed(path: string): ActivatedRouteSnapshot {
    let snapshot: ActivatedRouteSnapshot | null = router.routerState.snapshot.root;

    while (snapshot) {
      if (snapshot.routeConfig?.path === path) {
        return snapshot;
      }

      snapshot = snapshot.firstChild;
    }

    throw new Error('No committed record at ' + path);
  }

  // The committed snapshot of the generated record that carries this destination.
  function committedRecord(destination: unknown): ActivatedRouteSnapshot {
    let snapshot: ActivatedRouteSnapshot | null = router.routerState.snapshot.root;

    while (snapshot) {
      if (recordFacts(snapshot.routeConfig)?.destination === destination) {
        return snapshot;
      }

      snapshot = snapshot.firstChild;
    }

    throw new Error('No committed generated record');
  }

  window.addEventListener('unhandledrejection', (event) => {
    unhandled.push(String(event.reason));
  });

  async function failure(url: string): Promise<unknown> {
    const before = router.url;

    try {
      await router.navigateByUrl(url);
    } catch (error) {
      check(router.url === before, 'failed navigation keeps the URL: ' + url);
      return error;
    }

    throw new Error('Navigation should fail: ' + url);
  }

  (window as any).lifecycleProof = async () => {
    // Registered before any handle exists, so it runs ahead of every handle's own listener.
    const atActivation: any[][] = [];
    const activation = router.events.subscribe((event) => {
      const item = (window as any).item;

      if (event instanceof ActivationEnd && item && event.snapshot === item.native.snapshot) {
        atActivation.push([item.handle.params(), item.handle.search(), item.handle.data()]);
      }
    });
    const blocked = router.config.find((route) => route.path === 'blocked')!;
    let deny!: (value: boolean) => void;

    blocked.canActivate = [() => new Promise<boolean>((resolve) => {
      deny = resolve;
    })];

    // Without activation callbacks, the handle parses on its first read.
    await router.navigateByUrl('/plain/6?score=1');
    const page = (window as any).plain;
    const params = page.handle.params;
    const search = page.handle.search;

    check(parses('id:6') === 1, 'only the matching parse before the first read');
    const first = params();

    check(first.id === 6 && search().score === 1, 'values on the first read');
    check(params() === first && parses('id:6') === 2, 'one handle parse per snapshot');
    check(Object.isFrozen(first) && Object.isFrozen(search()), 'shallow-frozen maps');

    const scope = page.connect();

    check(scope.handle.params() === first && parses('id:6') === 2, 'a second handle shares the parse');

    // A pending navigation keeps the committed values; cancellation leaves them unchanged.
    const pending = router.navigateByUrl('/blocked');

    await until(() => router.currentNavigation() !== null && typeof deny === 'function', 'blocked pending');
    await wait();
    check(params() === first && scope.handle.params() === first, 'pending navigation keeps values');
    deny(false);
    check((await pending) === false && params() === first, 'cancellation keeps values');

    // A failed navigation leaves them unchanged; Angular keeps its own rejection value.
    blocked.canActivate = [() => {
      throw 'native failure';
    }];
    let rejected: unknown;

    try {
      await router.navigateByUrl('/blocked');
    } catch (error) {
      rejected = error;
    }

    check(rejected === 'native failure' && params() === first, 'navigation error keeps values');
    await router.navigateByUrl(router.url);
    check(params() === first && parses('id:6') === 2, 'same-URL navigation keeps values');

    // Reusing the record with new path and query values updates every handle.
    await router.navigateByUrl('/plain/7?score=2');
    const second = params();

    check((window as any).plain === page, 'plain record reused');
    check(second.id === 7 && search().score === 2 && scope.handle.params() === second,
      'reused record publishes the new snapshot');
    await router.navigateByUrl('/plain/7?score=3');
    check(params().id === 7 && search().score === 3, 'query-only navigation updates search');

    // A destroyed handle stops following the route and keeps its last values.
    scope.destroy();
    await router.navigateByUrl('/plain/8');
    check(scope.handle.search().score === 3 && params().id === 8, 'destroyed handle released');
    check(!Object.hasOwn(search(), 'score'), 'missing search key is absent');

    // A nondeterministic path codec accepts while matching and rejects afterwards. Without
    // activation callbacks the navigation commits, and reading params or search throws.
    failAfterMatching('id:9');
    check(await router.navigateByUrl('/plain/9'), 'nondeterministic codec commits without callbacks');
    let readError: any;

    try {
      params();
    } catch (error) {
      readError = error;
    }

    check(readError instanceof Error, 'reading throws an Error');
    check(readError.source === 'path' && readError.key === 'id' && readError.reason === 'invalid' &&
      readError.cause.message === 'nondeterministic failure', 'reading throws the input error');
    check(Object.keys(page.handle.data()).length === 0, 'data is unaffected');
    await router.navigateByUrl('/plain/10');
    check(params().id === 10, 'a later navigation recovers');

    // Native component-first deactivation adds no parser demand.
    allowLeave(false);
    const beforeLeave = calls.length;
    const leaveDenied = await router.navigateByUrl('/');
    const args = leaves[leaves.length - 1];

    check(leaveDenied === false, 'native deactivation blocks');
    check(args[0] === (window as any).plain && args[1].params.id === '10' &&
      args[2].url === '/plain/10' && args[3].url === '/', 'native component-first deactivation args');
    check(calls.length === beforeLeave, 'deactivation adds no parser demand');
    allowLeave(true);
    await router.navigateByUrl('/');

    // The guard, title and resolvers share one parse and one inputs container, each entered
    // synchronously in the route's injection context. Own ordinary/symbol/undefined/opaque
    // results survive projection, under an Object.prototype name too.
    const itemReader = reader();

    await router.navigateByUrl('/teams/7/items/8?score=44');
    await app.whenStable();
    const item = (window as any).item;
    const localData = item.handle.data();
    const nativeData = item.native.snapshot.data;
    const shared = inputs[0];
    const itemActive = itemReader.read();

    check(sameKeys(localData, ['item', 'constructor', 'empty', 'opaque', 'slow', localSymbol]),
      'the item handle has exactly its authored resolver keys');
    check(itemActive !== undefined && itemActive.is(itemDestination), 'the active route is the item');
    check(sameData(localData, itemActive!.data()), 'the active item has the page handle keys and values');
    itemReader.destroy();

    check(inputs.length === 5, 'guard plus title and ordinary/constructor/symbol resolvers');
    check(document.title === 'Item 8', 'title callback resolves from parsed inputs');
    for (const value of inputs) {
      check(value === shared, 'public inputs shared');
    }
    check(Object.isFrozen(shared) && Object.isFrozen(shared.params) &&
      Object.isFrozen(shared.search), 'shallow input maps frozen');
    check(parses('item:8') === 2, 'one matching parse, then one activation parse for every reader');
    check(item.first.params === shared.params && item.first.search === shared.search,
      'constructor reads share the activation parse');
    check(item.first.params.teamId === 7 && item.first.params.id === 8 &&
      item.first.search.score === 44 && item.first.data.item === 8, 'committed values in the constructor');
    check(localData[localSymbol] === 8, 'local symbol resolver projected');
    check(Object.hasOwn(localData, 'empty') && localData.empty === undefined, 'own undefined retained');
    check(localData.opaque === opaque && nativeData.opaque === opaque, 'opaque identity retained');
    check(!Object.isFrozen(opaque) && !Object.isFrozen(opaque.nested), 'opaque not recursively frozen');
    check(constructorResults.length === 1 && constructorResults[0] === 8, 'constructor callback returned 8');
    check(Object.hasOwn(nativeData, 'constructor') && nativeData.constructor === 8,
      'native constructor resolver result retained');
    check(Object.hasOwn(localData, 'constructor') && localData.constructor === 8,
      'constructor resolver result projected');

    // While a resolver delays the next navigation, all three keep the committed values.
    // When it commits, they change together, from the one new snapshot.
    const settled = [item.handle.params(), item.handle.search(), item.handle.data()];
    const open = holdResolver();

    atActivation.length = 0;
    item.notified.length = 0;
    const next = router.navigateByUrl('/teams/7/items/9?score=45');

    await until(() => slowEntries.includes(9), 'delayed resolver entered');
    await wait();
    check(router.currentNavigation() !== null, 'Angular reports the pending navigation');
    check(item.handle.params() === settled[0] && item.handle.search() === settled[1] &&
      item.handle.data() === settled[2], 'pending navigation keeps params, search and data');
    open();
    check(await next, 'delayed navigation commits');
    activation.unsubscribe();
    await app.whenStable();
    check((window as any).item === item, 'item record reused');
    const [[activatedParams, activatedSearch, activatedData]] = atActivation;

    check(atActivation.length === 1 && activatedParams.id === 9 && activatedSearch.score === 45 &&
      activatedData.item === 9 && activatedData.slow === 9, 'committed values change together');
    check(JSON.stringify(item.notified) === JSON.stringify([
      ['queryParams', { teamId: 7, id: 9 }, { score: 45 }],
      ['params', { teamId: 7, id: 9 }, { score: 45 }],
    ]), 'native subscribers read the committed values ' + JSON.stringify(item.notified));
    check(document.title === 'Item 9', 'title callback reruns with the resolvers');
    for (const [seenParams, seenSearch, seenData] of item.seen) {
      check(seenParams.id === seenData.item &&
        seenSearch.score === (seenParams.id === 8 ? 44 : 45), 'effects only see whole snapshots');
    }

    // With activation callbacks, a nondeterministic path failure fails the navigation before them.
    const entered = inputs.length;

    failAfterMatching('item:12');
    const activationError: any = await failure('/teams/7/items/12?score=45');

    check(activationError instanceof Error, 'activation parse error is an Error');
    check(activationError.source === 'path' && activationError.key === 'id' &&
      inputs.length === entered, 'activation parse error precedes callbacks');
    check(item.handle.params().id === 9, 'failed navigation keeps item values');

    // An actual complete future ancestry: earlier own-ID duplicate and supplied child's
    // own-ID spoof must not replace the nearest proper declaring parent7.
    // Routes with children load their records lazily, and Angular recognizes against its own
    // copies of loaded records (standardizeConfig). So prime the route, keep the committed
    // snapshots' native configs, leave, and reset the instrumentation the priming entered.
    await router.navigateByUrl('/duplicate/100/teams/7/items/9');
    const configs: NonNullable<ActivatedRouteSnapshot['routeConfig']>[] = [];

    for (let node = router.routerState.snapshot.root.firstChild; node; node = node.firstChild) {
      configs.push(node.routeConfig!);
    }

    const [earlier, declaring, guarded] = configs;

    check(configs.length === 3 && !earlier.children && !!earlier.loadChildren &&
      !declaring.children && !!declaring.loadChildren && !guarded.loadChildren,
      'both ancestors load their children lazily; the leaf has none');
    await router.navigateByUrl('/');
    ancestry.length = 0;
    const declaringFacts = recordFacts(declaring)!;
    const earlierFacts = recordFacts(earlier)!;
    const guardedFacts = recordFacts(guarded)!;
    // The module-private key, read back from the record that owns it.
    const key = Object.getOwnPropertySymbols(declaring).find((symbol) =>
      (declaring as any)[symbol] === declaringFacts)!;
    let nativeChild: ActivatedRouteSnapshot | undefined;
    let nativeState: RouterStateSnapshot | undefined;

    declaring.canActivateChild!.unshift((child, state) => {
      nativeChild = child;
      nativeState = state;
      return true;
    });
    (earlier as any)[key] = declaringFacts;
    (guarded as any)[key] = declaringFacts;
    const ancestryAccepted = await router.navigateByUrl('/duplicate/100/teams/7/items/9');
    const selectedParent = ancestry[0];

    check(ancestryAccepted && ancestry.length === 1, 'native declaring guard entered once');
    check(selectedParent.inputs.params.teamId === 7, 'nearest proper parent7 beats duplicate100/child9');
    check(selectedParent.child === nativeChild && selectedParent.state === nativeState,
      'original native child/state identity');
    check(selectedParent.child.parent!.url[1].path === '7' && selectedParent.entry === 'parent entry',
      'declaring future parent and native DI');

    await router.navigateByUrl('/');
    (earlier as any)[key] = earlierFacts;
    (guarded as any)[key] = guardedFacts;
    const ancestryFailures: string[] = [];

    // Another record's facts as its own, then the right facts only through the prototype.
    for (const tamper of ['wrong', 'inherited']) {
      const prototype = Object.getPrototypeOf(declaring);

      if (tamper === 'wrong') {
        (declaring as any)[key] = earlierFacts;
      } else {
        delete (declaring as any)[key];
        Object.setPrototypeOf(declaring, Object.create(prototype, { [key]: { value: declaringFacts } }));
      }

      const before = ancestry.length;
      let error: unknown;

      try {
        await router.navigateByUrl('/duplicate/100/teams/7/items/9');
      } catch (cause) {
        error = cause;
      }

      Object.setPrototypeOf(declaring, prototype);
      (declaring as any)[key] = declaringFacts;

      if (!(error instanceof Error)) {
        throw new Error('wrong/missing own parent must reject natively');
      }

      check(ancestry.length === before, 'invalid own identity never enters application callback');
      ancestryFailures.push(error.message);
    }


    // Genuine iframe intrinsic Promise vs host Promise, public generated callbacks.
    const iframe = document.createElement('iframe');

    document.body.append(iframe);
    const realm = iframe.contentWindow as Window & typeof globalThis;
    const promiseResults: { foreign: boolean; guard: boolean; answer: number }[] = [];

    for (const constructor of [Promise, realm.Promise]) {
      await router.navigateByUrl('/');
      usePromises(constructor);
      let guardOutcome: boolean | undefined;
      const guardNavigation = router.navigateByUrl('/promise-guard').then((value) => {
        guardOutcome = value;
        return value;
      });

      await until(() => guardPromise !== undefined, 'generated Promise guard entered');
      await wait();
      const pendingGuard = guardPromise!;
      const foreign = constructor !== Promise;
      const hostGuard = pendingGuard instanceof Promise;

      check(pendingGuard instanceof promiseConstructor && Object.prototype.toString.call(pendingGuard) === '[object Promise]',
        'actual intrinsic Promise guard');
      check(hostGuard !== foreign, 'foreign/host constructor identity');
      check(guardOutcome === undefined && router.url === '/', 'pending guard cannot commit');
      finishGuard(false);
      const guard = await guardNavigation;

      check(guard === false && router.url === '/', 'Promise false guard blocks natively');
      let resolverOutcome: boolean | undefined;
      const resolverNavigation = router.navigateByUrl('/promise-resolver').then((value) => {
        resolverOutcome = value;
        return value;
      });

      await until(() => resolverPromise !== undefined, 'generated Promise resolver entered');
      await wait();
      const pendingResolver = resolverPromise!;
      const hostResolver = pendingResolver instanceof Promise;

      check(pendingResolver instanceof promiseConstructor && hostResolver !== foreign,
        'actual foreign/host resolver Promise');
      check(resolverOutcome === undefined && router.url === '/', 'pending resolver cannot commit Promise object');
      finishResolver(17);
      const resolved = await resolverNavigation;

      await app.whenStable();
      const answer = (window as any).answer;
      const answerData = answer.handle.data();
      const nativeAnswer = answer.native.snapshot.data.answer;

      check(resolved && answerData.answer === 17 && nativeAnswer === 17, 'native/public resolved17, not Promise');
      promiseResults.push({ foreign, guard, answer: answerData.answer });
    }
    iframe.remove();
    check(promiseEntries.length === 4, 'both realm callback pairs entered');
    for (const entry of promiseEntries) {
      check(entry === 'promise entry', 'Promise callback native DI');
    }


    // The preserve policy copies the query text without parsing the destination's search.
    await router.navigateByUrl('/');
    check(await router.navigateByUrl('/alias/13?score=45&extra=1'), 'preserve redirect commits');
    check(router.url === '/preserved/13?score=45&extra=1', 'preserved query text ' + router.url);

    // A redirect source has no matching guard: an invalid mapped param fails the navigation.
    const sourceError: any = await failure('/alias/x?score=45');

    check(sourceError instanceof Error, 'invalid redirect source param is an Error');
    check(sourceError.source === 'path' && sourceError.key === 'id',
      'invalid redirect source param is a navigation error');

    const thenableRedirect: any = await failure('/thenable-alias/1');

    check(thenableRedirect instanceof TypeError, 'thenable redirect source is a TypeError');

    await router.navigateByUrl('/');
    blocked.canActivate = undefined;
    blocked.canMatch = [() => new RedirectCommand(router.parseUrl('/'))];
    const nativeSameUrlRedirect = await router.navigateByUrl('/blocked');

    check(nativeSameUrlRedirect === false, 'native sameURL redirect returns false');
    blocked.canMatch = undefined;
    await wait(30);
    check(unhandled.length === 0, 'no unhandled rejections ' + JSON.stringify(unhandled));

    return {
      calls, guardResolverShared: true, symbolData: true, unhandled,
      nativeSameUrlRedirect, constructorCallbackResult: constructorResults[0],
      nearestDeclaringParent: selectedParent.inputs.params.teamId, ancestryFailures,
      promiseResults, constructorValues: item.first, atActivation,
    };
  };

  (window as any).ancestorProof = async () => {
    async function visit(url: string): Promise<void> {
      const navigated = await router.navigateByUrl(url);

      check(navigated === true, 'navigated ' + url);
      await app.whenStable();
    }

    const activeReader = reader();
    const squadKeys = ['team', 'label', squadSymbol];
    const memberKeys = ['team', 'label', 'scope', 'member', squadSymbol];
    const scopeKeys = ['team', 'label', 'scope', squadSymbol];
    let squadStamp: readonly PropertyKey[] | undefined;

    // Page and active handles project exactly the authored resolver keys, never the title entry
    // Angular commits in the layout's native data, whatever the inheritance strategy.
    function exactKeys(step: string, title: string): void {
      const squad = (window as any).squad;
      const member = (window as any).squadMember;
      const active = activeReader.read();

      check(sameKeys(squad.handle.data(), squadKeys) && squad.handle.data().label === 'squad label' &&
        squad.handle.data()[squadSymbol] === 'squad symbol', step + ': the layout handle has its own keys only');
      check(sameKeys(member.handle.data(), memberKeys) && member.handle.data().label === 42 &&
        member.handle.data().scope === 'pathless scope' && member.handle.data()[squadSymbol] === 'squad symbol',
        step + ': the member handle has the chain keys');
      check(active !== undefined && active.is(squadMember), step + ': the active route is the member');
      check(sameData(member.handle.data(), active!.data()), step + ': the active member matches its page handle');

      const activeSquad = active!.chain.find((entry) => entry.is(squadDestination));
      const activeScope = active!.chain.find((entry) => entry.is(squadScope));

      check(activeSquad !== undefined && sameData(squad.handle.data(), activeSquad.data()),
        step + ': the active layout matches its page handle');
      check(activeScope !== undefined && sameKeys(activeScope.data(), scopeKeys),
        step + ': the active pathless entry has the keys above it and its own');
      check(squad.handle.title() === title && member.handle.title() === title && active!.title() === title,
        step + ': every handle reads the layout title');
      check(!holdsTitle(squad.handle.data(), title) && !holdsTitle(member.handle.data(), title) &&
        !holdsTitle(active!.data(), title) && !holdsTitle(activeSquad!.data(), title) &&
        !holdsTitle(activeScope!.data(), title), step + ': no handle data holds the title');

      // Hazard control: Angular committed the layout title, and its native data holds it as one own
      // symbol entry beside the authored keys, so the checks above exercise it. Whether Angular
      // also writes that entry into the record's resolve map depends on its version: not checked.
      const native = committed('squads/:teamId');
      const extra = Reflect.ownKeys(native.data).filter((key) => !squadKeys.includes(key));

      check(native.title === title, step + ': Angular commits the layout title');
      check(extra.length === 1 && typeof extra[0] === 'symbol' && native.data[extra[0] as any] === title,
        step + ': the native data owns one extra title entry');
      check(squadKeys.every((key) => Object.hasOwn(native.routeConfig!.resolve!, key)),
        step + ': the native resolve map keeps every authored resolver');

      // The record carries the authored keys beside the native map, frozen, as one array.
      const stamp = resolverKeys(native.routeConfig);

      check(sameList(stamp, squadKeys) && Object.isFrozen(stamp) &&
        (stamp as unknown) !== native.routeConfig!.resolve, step + ': the layout record stamps its authored keys');
      check(squadStamp === undefined || stamp === squadStamp, step + ': the stamp is the same array');
      squadStamp = stamp;
      check(sameList(resolverKeys(committedRecord(squadScope).routeConfig), ['scope']),
        step + ': the pathless record stamps its own key');
      check(resolverKeys(router.config.find((route) => route.path === 'blocked')).length === 0,
        step + ': a record without resolvers has no stamp');
    }

    await visit('/squads/1/members/5');
    const member = (window as any).squadMember;
    const squad = (window as any).squad;
    const first = member.first;

    check(first.params.teamId === 1 && first.params.memberId === 5, 'constructor params');
    check(first.data.team.id === 1 && first.data.team.name === 'Team 1' && first.data.member.id === 5,
      'the constructor read has the ancestor and own data');
    check(first.data.scope === 'pathless scope', 'a pathless ancestor contributes its resolver data');
    check(first.data.label === 42, 'the nearer resolver key wins a collision');
    check(first.title === 'Squad 1' && squad.handle.title() === 'Squad 1',
      'the member reads the layout title from the first read; the layout reads its own');
    check(Object.isFrozen(first.data) && Object.getPrototypeOf(first.data) === null,
      'frozen null-prototype data');
    check(sameKeys(first.data, memberKeys) && sameData(first.data, member.handle.data()),
      'the constructor read has the chain keys');
    check(squad.handle.data().team === first.data.team, 'the layout and member share the team result');
    exactKeys('first visit', 'Squad 1');

    // A pending ancestor resolver keeps the committed values.
    const settled = [member.handle.params(), member.handle.data()];
    const open = holdTeam();
    const next = router.navigateByUrl('/squads/2/members/5');

    await until(() => squadCalls.includes('team:2'), 'team resolver entered');
    await wait();
    check(router.currentNavigation() !== null, 'Angular reports the pending navigation');
    check(member.handle.params() === settled[0] && member.handle.data() === settled[1],
      'pending ancestor resolver keeps params and data');
    check(member.handle.title() === 'Squad 1' && squad.handle.title() === 'Squad 1',
      'pending ancestor resolver keeps the title');
    open();
    check(await next, 'ancestor-param navigation commits');
    await app.whenStable();

    const changed = member.handle.data();

    check((window as any).squadMember === member, 'member record reused');
    check(member.handle.params().teamId === 2 && changed.team.id === 2 && changed.member.teamId === 2,
      'the ancestor param change reaches the inherited data');
    check(document.getElementById('squad-member')!.textContent === 'Team 2 / 5', 'rendered team 2');
    check(member.handle.title() === 'Squad 2' && squad.handle.title() === 'Squad 2' &&
      document.title === 'Squad 2', 'the inherited title follows the ancestor param');
    exactKeys('ancestor param', 'Squad 2');

    // A child-param-only navigation keeps the team and changes the member.
    await visit('/squads/2/members/6');
    const moved = member.handle.data();

    check((window as any).squadMember === member && moved.team === changed.team,
      'the team result stays when only the child param changes');
    check(moved.member.id === 6 && member.handle.params().memberId === 6, 'own data follows the child param');
    exactKeys('child param', 'Squad 2');
    for (const [params, data, title] of member.seen) {
      check(params.teamId === data.team.id && params.teamId === data.member.teamId &&
        params.memberId === data.member.id && title === 'Squad ' + params.teamId,
        'effects never see a mixed tuple ' + JSON.stringify(member.seen));
    }

    activeReader.destroy();

    return {
      first: { params: first.params, data: { ...first.data } },
      changed: { ...changed },
      moved: { ...moved },
      squad: { ...squad.handle.data() },
      calls: squadCalls,
      seen: member.seen.length,
    };
  };

  (window as any).matchingProof = async () => {
    const shown = (id: string) => document.getElementById(id) !== null;

    async function visit(url: string): Promise<void> {
      const navigated = await router.navigateByUrl(url);

      check(navigated === true, 'navigated ' + url);
      await app.whenStable();
    }

    // An invalid local param doesn't match: Angular backtracks to the root catchall.
    await visit('/kinds/c');
    check(shown('missing') && !shown('kind'), 'invalid enum reaches the root catchall');
    check(resolverCalls.length === 0, 'resolver never sees an invalid enum');
    await visit('/kinds/a');
    check(shown('kind') && resolverCalls.join() === 'a', 'valid enum activates with its resolver');

    // The closest catchall wins.
    await visit('/shop/abc');
    check(shown('shop-missing') && !shown('missing'), 'nested catchall preferred');
    await visit('/shop/4');
    check(shown('shop-item'), 'valid nested param');

    // onInvalidParams: false falls through; the handler gets the path error in DI context.
    decideWith(() => false);
    await visit('/decided/x');
    const invalid = invalidErrors[0];

    check(shown('missing'), 'handler false falls through');
    check(invalid instanceof Error, 'handler receives an Error');
    check(invalid.source === 'path' && invalid.key === 'id' &&
      invalid.reason === 'invalid' && invalid.cause.message === 'Expected a finite number',
      'handler receives the path input error');
    check(decisionEntries.join() === 'decided entry', 'handler runs in the route injection context');

    decideWith(() => new RedirectCommand(router.parseUrl('/kinds/b')));
    await visit('/decided/y');
    check(router.url === '/kinds/b' && shown('kind'), 'handler RedirectCommand redirects');
    decideWith(() => of(router.parseUrl('/kinds/a')));
    await visit('/decided/z');
    check(router.url === '/kinds/a', 'handler Observable UrlTree redirects');

    // Invalid params can't match: true, however delivered, fails the navigation.
    const truthy = [() => true, () => Promise.resolve(true), () => of(true), () => undefined];

    for (const decision of truthy) {
      decideWith(decision);
      const error = await failure('/decided/x');

      check(error instanceof TypeError, 'handler true or unknown result is a navigation error');
    }

    const thrown = new Error('handler failure');

    for (const decision of [() => { throw thrown; }, () => Promise.reject(thrown)]) {
      decideWith(decision);
      const error = await failure('/decided/x');

      check(error === thrown, 'handler throw/rejection is the navigation error');
    }

    const decisions = invalidErrors.length;

    await visit('/decided/5');
    check(shown('decided') && invalidErrors.length === decisions, 'valid params skip the handler');

    // A thenable parse result is a programming error, not invalid input: the navigation fails
    // with a TypeError instead of falling through to the catchall or reaching onInvalidParams.
    await visit('/kinds/a');
    const thenablePath: any = await failure('/thenable/1');

    check(thenablePath instanceof TypeError && /synchronously/.test(thenablePath.message),
      'thenable path codec fails the navigation with a TypeError');
    check(shown('kind') && !shown('missing') && !shown('thenable'), 'no fall-through to the catchall');
    check(invalidErrors.length === decisions, 'onInvalidParams not called for a thenable');

    // A thenable search value fails too, rather than reading as absent; the guard isn't entered.
    const thenableSearch: any = await failure('/thenable-search?q=1');

    check(thenableSearch instanceof TypeError && activations.length === 0,
      'thenable search codec fails before the guard');
    await visit('/thenable-search');
    check(shown('thenable-search') && activations.length === 1 &&
      !Object.hasOwn(activations[0].search, 'q'), 'a missing value never calls the parser');

    // Without any authored callback, the generated matching guard still parses search, so the
    // navigation fails and the committed route stays, from another route or query-only.
    await visit('/kinds/a');
    const thenablePlain: any = await failure('/thenable-plain?q=1');

    check(thenablePlain instanceof TypeError && /synchronously/.test(thenablePlain.message),
      'thenable search fails a route without callbacks');
    check(shown('kind') && !shown('thenable-plain'), 'the prior route stays');
    await visit('/thenable-plain');
    const queryOnly: any = await failure('/thenable-plain?q=2');

    check(queryOnly instanceof TypeError && shown('thenable-plain'),
      'a query-only thenable search fails and keeps the route');
    await visit('/thenable-query/1');
    const reused = (window as any).thenableQuery;
    const thenableQuery: any = await failure('/thenable-query/1?q=3');

    check(thenableQuery instanceof TypeError && (window as any).thenableQuery === reused,
      'a query-only thenable search fails a path route without callbacks');
    check(reused.handle.params().id === 1 && !Object.hasOwn(reused.handle.search(), 'q'),
      'the committed values stay');
    check(invalidErrors.length === decisions, 'onInvalidParams not called for a thenable search');

    // User canMatch callbacks aren't entered for invalid path params, and don't error.
    await visit('/matched/x?q=1');
    check(shown('missing') && matchEntries.length === 0, 'user canMatch not entered for invalid path');
    check(!calls.includes('query:1'), 'a candidate ruled out by its path runs no search codecs');

    // Search never fails: a missing key is absent for the matching callback too.
    await visit('/matched/3');
    const [missingQuery] = matchEntries;

    check(shown('matched') && matchEntries.length === 1 && missingQuery.params.id === 3 &&
      !Object.hasOwn(missingQuery.search, 'q'), 'missing search is absent while matching');
    check(parses('matched:3') === 1, 'generated and user guards share one path parse');
    await visit('/matched/4?q=1');
    const entry = matchEntries[1];

    check(matchEntries.length === 2 && entry.params.id === 4 && entry.search.q === 1,
      'user canMatch receives path and search');

    // Search never fails: absent without a fallback, the fallback otherwise.
    const searches: Record<string, unknown>[] = [];

    for (const url of [
      '/searching?sort=bad&page=x',
      '/searching?sort=asc&sort=desc&page=1&page=2',
      '/searching',
      '/searching?sort=desc&page=3',
    ]) {
      await visit(url);
      const page = (window as any).searching;
      const resolved = page.native.snapshot.data.search;
      const handled = page.handle.search();

      check(resolved === handled, 'resolver and handle share the parse ' + url);
      searches.push(handled);
    }

    check(JSON.stringify(searches) === JSON.stringify([
      { page: 1, tag: [] }, { page: 1, tag: [] }, { page: 1, tag: [] }, { sort: 'desc', page: 3, tag: [] },
    ]), 'search recovery ' + JSON.stringify(searches));
    check(!Object.hasOwn(searches[0], 'sort'), 'recovered key is absent');

    // An array key reads every repeated value in URL order; a missing key, or one
    // with any invalid value, reads []. Scalar keys still read a repeated value as absent.
    const lists: unknown[] = [];

    for (const url of [
      '/searching?tag=a&tag=b&sort=asc&sort=desc',
      '/searching?tag=c',
      '/searching?tag=b&tag=b&tag=a',
      '/searching?tag=a&tag=zzz',
      '/searching?tag=',
      '/searching-preserve?tag=c&tag=a&page=4&other=1&other=2',
      '/searching-replace?tag=c',
      '/searching-replace-empty?tag=c',
    ]) {
      await visit(url);
      const page = (window as any).searching;
      const handled = page.handle.search();

      check(page.native.snapshot.data.search === handled, 'resolver and handle share the list ' + url);
      check(Object.isFrozen(handled.tag), 'array value is frozen ' + url);
      lists.push({ url: router.url, search: handled });
    }

    check(JSON.stringify(lists) === JSON.stringify([
      { url: '/searching?tag=a&tag=b&sort=asc&sort=desc', search: { page: 1, tag: ['a', 'b'] } },
      { url: '/searching?tag=c', search: { page: 1, tag: ['c'] } },
      { url: '/searching?tag=b&tag=b&tag=a', search: { page: 1, tag: ['b', 'b', 'a'] } },
      { url: '/searching?tag=a&tag=zzz', search: { page: 1, tag: [] } },
      { url: '/searching?tag=', search: { page: 1, tag: [] } },
      { url: '/searching?tag=c&tag=a&page=4&other=1&other=2', search: { page: 4, tag: ['c', 'a'] } },
      { url: '/searching?page=2&tag=b&tag=a&tag=b', search: { page: 2, tag: ['b', 'a', 'b'] } },
      { url: '/searching', search: { page: 1, tag: [] } },
    ]), 'array search ' + JSON.stringify(lists));

    // Links and navigation write one pair per element, and nothing for [].
    const list = (window as any).searching;
    const linked = router.serializeUrl(list.handle.link({ search: { tag: ['c', 'a'], sort: 'asc' } }));

    check(linked === '/searching?sort=asc&tag=c&tag=a', 'array link ' + linked);
    check(router.serializeUrl(list.handle.link({ search: { tag: [] } })) === '/searching',
      'empty array link');
    check(await list.handle.navigate({ search: { tag: ['b', 'c'] } }) === true, 'array navigation');
    await app.whenStable();
    check(router.url === '/searching?tag=b&tag=c', 'array navigation URL ' + router.url);
    check(JSON.stringify(list.handle.search().tag) === '["b","c"]', 'array navigation reads the list');
    await wait(30);
    check(unhandled.length === 0, 'no unhandled rejections ' + JSON.stringify(unhandled));

    return { searches, lists, decisions, matchEntries: matchEntries.length };
  };
});
`,
);

// The active route: a shell reading the deepest route, page constructors reading during
// activation, and scoped readers created mid-navigation. Its pages run only in their own
// tabs, so the proofs above keep their parse counts.
// The routes' own callbacks: route copies import them, so this module reaches no shared
// generated file.
await write(
  "src/active-callbacks.ts",
  `let held: Promise<void> | undefined;
let release: (() => void) | undefined;
let guarded: ((value: boolean) => void) | undefined;

// Holds the next task resolver until releaseTask() runs.
export function holdTask() {
  held = new Promise<void>((resolve) => {
    release = resolve;
  });
}

export function releaseTask() {
  release!();
}

export const taskEntries: number[] = [];

export function taskValue({ params }: { params: { taskId: number } }): number | Promise<number> {
  const waiting = held;

  held = undefined;
  taskEntries.push(params.taskId);

  if (waiting) {
    return waiting.then(() => params.taskId);
  }

  return params.taskId;
}

export function gateGuard(): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    guarded = resolve;
  });
}

export function openGate(value: boolean) {
  guarded!(value);
}

export function gatePending() {
  return guarded !== undefined;
}

export function brokenResolver(): number {
  throw new Error('deliberate resolver failure');
}
`,
);
await write(
  "src/active-probes.ts",
  `import { Injector, inject, runInInjectionContext, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { injectActiveRoute, type ActiveRoute } from '../generated/routes.generated.js';
import { destination as crew } from './routes/crew/destination.generated.js';
import { destination as task } from './routes/task/destination.generated.js';
import { destination as good } from './routes/good/destination.generated.js';
import { destination as frame } from './routes/frame/destination.generated.js';
import { destination as part } from './routes/part/destination.generated.js';
import { destination as stem } from './routes/stem/destination.generated.js';
import { destination as leaf } from './routes/leaf/destination.generated.js';
import { destination as gate } from './routes/gate/destination.generated.js';
import { destination as crash } from './routes/crash/destination.generated.js';

export const destinations = { crew, task, good, frame, part, stem, leaf, gate, crash };

// The destination name a route is(), and its params and chain names.
export function describe(route: ActiveRoute | undefined) {
  if (!route) {
    return null;
  }

  const names = (entry: ActiveRoute) =>
    Object.entries(destinations).filter(([, destination]) => entry.is(destination)).map(([name]) => name);

  return { route: names(route).join(), params: route.params(), chain: route.chain.map((entry) => names(entry).join()) };
}

// Route callbacks live in their own module: route copies may not reach the shared generated files.
export {
  holdTask,
  releaseTask,
  taskEntries,
  taskValue,
  gateGuard,
  openGate,
  gatePending,
  brokenResolver,
} from './active-callbacks.js';

// Page constructors: each holds its own reader, first read during activation.
export const constructed: {
  name: string;
  during: boolean;
  first: ReturnType<typeof describe>;
  reader: Signal<ActiveRoute | undefined>;
}[] = [];

// A reader with no live consumer, read again in the next page constructor once armed.
export const idle: {
  reader: Signal<ActiveRoute | undefined> | undefined;
  armed: boolean;
  during: boolean;
  read: ReturnType<typeof describe>;
} = { reader: undefined, armed: false, during: false, read: null };

export function pageReader(name: string): Signal<ActiveRoute | undefined> {
  const reader = injectActiveRoute();
  const during = inject(Router).currentNavigation() !== null;

  constructed.push({ name, during, first: describe(reader()), reader });

  if (idle.armed) {
    idle.armed = false;
    idle.during = during;
    idle.read = describe(idle.reader!());
  }

  return reader;
}

// The crash page's reader outlives its component, which never finishes construction.
export let crashReader: Signal<ActiveRoute | undefined> | undefined;
export let crashFirst: unknown = 'unread';

export function crashed(injector: Injector) {
  const scope = Injector.create({ parent: injector, providers: [] });

  crashReader = runInInjectionContext(scope, injectActiveRoute);
  crashFirst = describe(crashReader());
  throw new Error('deliberate activation failure');
}
`,
);

const activePage = (name, outlet = false) => `import { Component } from '@angular/core';
${outlet ? "import { RouterOutlet } from '@angular/router';\n" : ""}import { pageReader } from '../../active-probes.js';

@Component({ ${outlet ? "imports: [RouterOutlet], " : ""}template: '<p id="page-${name}">${name}</p>${outlet ? "<router-outlet />" : ""}' })
export default class Page {
  readonly reader = pageReader('${name}');
}
`;
const activeRoutes = {
  crew: ["defineRoute('crews/$crewId', { params: { crewId: numberParam } })", true],
  task: [
    "defineRoute('tasks/$taskId', { parent: crew, params: { taskId: numberParam }, search: { q: numberParam } }).runGuardsAndResolvers('paramsOrQueryParamsChange').resolve({ value: taskValue })",
    false,
  ],
  good: ["defineRoute('goods/$goodId', { params: { goodId: numberParam } })", false],
  // A page-less layout, deepest at its own URL.
  frame: ["defineRoute('frames/$frameId', { params: { frameId: numberParam } })"],
  part: ["defineRoute('parts/$partId', { parent: frame, params: { partId: numberParam } })", false],
  stem: ["defineRoute('stems/$stemId', { params: { stemId: numberParam } })", true],
  leaf: ["defineRoute('', { parent: stem })", false],
  gate: ["defineRoute('gate', {}).canActivate([gateGuard])", false],
  broken: ["defineRoute('broken', {}).resolve({ value: brokenResolver })", false],
};

for (const [name, [declaration, outlet]] of Object.entries(activeRoutes)) {
  let imports =
    "import { defineRoute, numberParam } from '@loozo/angular-router';\nimport { taskValue, gateGuard, brokenResolver } from '../../active-callbacks.js';\n";

  for (const parent of ["crew", "frame", "stem"]) {
    if (declaration.includes(`parent: ${parent}`)) {
      imports += `import ${parent} from '../${parent}/definition.js';\n`;
    }
  }

  await write(`src/routes/${name}/definition.ts`, `${imports}export default ${declaration};\n`);

  if (outlet !== undefined) {
    await write(`src/routes/${name}/page.ts`, activePage(name, outlet));
  }
}

await write(
  "src/routes/crash/definition.ts",
  "import { defineRoute } from '@loozo/angular-router';\nexport default defineRoute('crash', {});\n",
);
await write(
  "src/routes/crash/page.ts",
  `import { Component, Injector, inject } from '@angular/core';
import { crashed } from '../../active-probes.js';

@Component({ template: '<p id="crash">crash</p>' })
export default class Crash {
  constructor() {
    crashed(inject(Injector));
  }
}
`,
);
// A child of the crew whose constructor fails activation after Angular advanced the crew.
await write(
  "src/routes/fail/definition.ts",
  "import { defineRoute } from '@loozo/angular-router';\nimport crew from '../crew/definition.js';\nexport default defineRoute('fail', { parent: crew });\n",
);
await write(
  "src/routes/fail/page.ts",
  `import { Component } from '@angular/core';

@Component({ template: '<p id="fail">fail</p>' })
export default class Fail {
  constructor() {
    throw new Error('deliberate child activation failure');
  }
}
`,
);
// Pages whose constructors throw, each with its own error component: a top-level route, and a
// child of the crew, whose outlet already exists when the crew is on screen.
const errorComponent = (name, id) => `import { Component, computed, input } from '@angular/core';

@Component({ template: '<p id="${id}">{{ message() }}</p>' })
export class ${name} {
  readonly error = input<unknown>();
  readonly message = computed(() => {
    const error = this.error();

    return error instanceof Error ? error.message : String(error);
  });
}
`;
const throwingPage = (message) => `import { Component } from '@angular/core';

@Component({ template: '<p id="unreachable">unreachable</p>' })
export default class Page {
  constructor() {
    throw new Error('${message}');
  }
}
`;

await write(
  "src/routes/fallen/definition.ts",
  "import { defineRoute } from '@loozo/angular-router';\nimport { Fallen } from './fallen.js';\nexport default defineRoute('fallen', {}).errorComponent(Fallen);\n",
);
await write("src/routes/fallen/fallen.ts", errorComponent("Fallen", "fallen-error"));
await write("src/routes/fallen/page.ts", throwingPage("deliberate fallen failure"));
await write(
  "src/routes/crew-fallen/definition.ts",
  "import { defineRoute } from '@loozo/angular-router';\nimport crew from '../crew/definition.js';\nimport { FallenChild } from './fallen-child.js';\nexport default defineRoute('fallen', { parent: crew }).errorComponent(FallenChild);\n",
);
await write(
  "src/routes/crew-fallen/fallen-child.ts",
  errorComponent("FallenChild", "fallen-child-error"),
);
await write("src/routes/crew-fallen/page.ts", throwingPage("deliberate fallen child failure"));
await write(
  "src/native.ts",
  "import { Component } from '@angular/core';\n\n@Component({ template: '<p id=\"native\">native</p>' })\nexport default class Native {}\n",
);

// The shell's reader exists before the initial navigation. Its template renders only in
// the active tabs, so the proofs above add no parse demand.
await write(
  "src/shell.ts",
  `import { Component, Injector, computed, effect, inject, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { injectActiveRoute } from '../generated/routes.generated.js';
import { describe, destinations } from './active-probes.js';

@Component({
  selector: 'proof-app',
  imports: [RouterOutlet],
  template: \`
    @if (shown) {
      <p id="active-crew">{{ crewId() }}</p>
      <p id="active-params">{{ paramsText() }}</p>
    }
    <router-outlet />
  \`,
})
export default class Shell {
  readonly shown = (window as any).activeShell === true;
  readonly router = inject(Router);
  readonly injector = inject(Injector);
  // Registered before the reader exists.
  readonly atEnd: unknown[] = [];
  readonly early = this.router.events.subscribe((event) => {
    if (this.shown && event instanceof NavigationEnd) {
      this.atEnd.push({ url: event.urlAfterRedirects, active: describe(this.active()) });
    }
  });
  readonly active = injectActiveRoute();
  readonly initial = this.active();
  // The native lazy loaders that ran before the root existed.
  readonly initialLoads = [...((window as any).nativeLoads ?? [])];
  readonly crewId = computed(() => this.active()?.chain.find((route) => route.is(destinations.crew))?.params().crewId);
  readonly paramsText = computed(() => JSON.stringify(this.active()?.params() ?? null));
  // Each change of the selected handle, and every crew/params pair an effect sees.
  readonly emissions: unknown[] = [];
  readonly seen: [unknown, unknown][] = [];

  constructor() {
    (window as any).shell = this;

    if (this.shown) {
      effect(() => {
        const active = this.active();

        untracked(() => this.emissions.push(active));
      });
      effect(() => {
        this.seen.push([this.crewId(), this.active()?.params()]);
      });
    }
  }
}
`,
);

await write(
  "src/active-proof.ts",
  `import { ApplicationRef, Injector, inject, provideEnvironmentInitializer, runInInjectionContext } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, type UrlTree } from '@angular/router';
import { injectActiveRoute } from '../generated/routes.generated.js';
import {
  constructed, crashFirst, crashReader, describe, destinations, gatePending, holdTask, idle, openGate,
  releaseTask, taskEntries,
} from './active-probes.js';

const wait = (ms = 20) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function check(value: unknown, label: string): void {
  if (!value) {
    throw new Error(label);
  }
}

async function until(test: () => boolean, label: string) {
  const end = Date.now() + 6000;

  while (!test()) {
    check(Date.now() < end, label);
    await wait(5);
  }
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

export const activeProofProvider = provideEnvironmentInitializer(() => {
  const router = inject(Router);
  const app = inject(ApplicationRef);
  const environment = inject(Injector);

  function primary(): ActivatedRoute[] {
    const chain: ActivatedRoute[] = [];
    let route: ActivatedRoute | null = router.routerState.root;

    while (route) {
      chain.push(route);
      route = route.firstChild;
    }

    return chain;
  }

  // Subscribers of each live route's observables, and of the router's events.
  function subscribers() {
    const routes = primary().map((route) =>
      ['params', 'queryParams', 'fragment', 'url', 'data'].map((key) => (route as any)[key].observers.length),
    );

    return { routes, events: (router.events as any).observers.length };
  }

  // A reader in its own injection context, destroyed on demand.
  function reader() {
    const scope = Injector.create({ parent: environment, providers: [] });

    return { read: runInInjectionContext(scope, injectActiveRoute), destroy: () => scope.destroy() };
  }

  (window as any).activeDirectProof = async () => {
    await until(() => router.lastSuccessfulNavigation() !== null && router.currentNavigation() === null, 'initial navigation');
    await app.whenStable();

    const shell = (window as any).shell;

    return {
      initial: shell.initial === undefined,
      atEnd: shell.atEnd,
      constructed: constructed.map(({ name, during, first, reader }) => ({ name, during, first, settled: describe(reader()) })),
    };
  };

  // Every reader reconciles in its own NavigationEnd listener, while the navigation is still
  // current. Counts the serializations of the navigation's final URL from its start until
  // Angular has delivered its NavigationEnd to every listener, the activated pages' included.
  (window as any).activeSerializeProof = async () => {
    await until(() => router.lastSuccessfulNavigation() !== null && router.currentNavigation() === null, 'initial navigation');
    await app.whenStable();

    const readers = Array.from({ length: 5 }, () => reader());
    const commits: { url: string; current: boolean; serialized: number; read: unknown[] }[] = [];
    const serializeUrl = router.serializeUrl;
    let serializing: UrlTree[] = [];

    for (const { read } of readers) {
      read();
    }

    const listener = router.events.subscribe((event) => {
      if (!(event instanceof NavigationEnd)) {
        return;
      }

      const finalUrl = router.lastSuccessfulNavigation()!.finalUrl;
      const url = event.urlAfterRedirects;
      const current = router.currentNavigation() !== null;
      const read = readers.map(({ read }) => describe(read()));

      // Runs once the listeners after this one, which delivery calls synchronously, are done.
      queueMicrotask(() => {
        const serialized = serializing.filter((tree) => tree === finalUrl).length;

        router.serializeUrl = serializeUrl;
        commits.push({ url, current, serialized, read });
      });
    });

    for (const url of ['/goods/1', '/crews/8/tasks/9']) {
      serializing = [];
      router.serializeUrl = (tree) => {
        serializing.push(tree);

        return serializeUrl.call(router, tree);
      };

      const navigated = await router.navigateByUrl(url);

      check(navigated, 'navigated ' + url);
      await app.whenStable();
    }

    listener.unsubscribe();

    for (const { destroy } of readers) {
      destroy();
    }

    return commits;
  };

  (window as any).activeProof = async () => {
    const shell = (window as any).shell;
    const { crew, task, good } = destinations;
    const steps: unknown[] = [];

    // Pages constructed by the navigation, with what their readers read first and once settled.
    function pages(from: number) {
      return constructed.slice(from).map(({ name, during, first, reader }) => ({ name, during, first, settled: describe(reader()) }));
    }

    async function visit(url: string) {
      const before = shell.emissions.length;
      const created = constructed.length;
      const navigated = await router.navigateByUrl(url);

      await app.whenStable();
      await wait();
      check(navigated === true, 'navigated ' + url);

      const step = {
        url,
        active: describe(shell.active()),
        emitted: shell.emissions.length - before,
        dom: [document.getElementById('active-crew')!.textContent, document.getElementById('active-params')!.textContent],
        atEnd: shell.atEnd.at(-1),
        pages: pages(created),
      };

      steps.push(step);

      return step;
    }

    await until(() => router.lastSuccessfulNavigation() !== null && router.currentNavigation() === null, 'initial navigation');
    await app.whenStable();
    check(shell.initial === undefined, 'the shell reads undefined before the initial navigation');

    // The shell scenario: handles are reused while their ActivatedRoute stays active.
    const first = shell.active();
    const crewRoute = primary()[1];

    check(first.is(crew) && first.chain.length === 1 && first.chain[0] === first, 'a parent is deepest at its own URL');
    await visit('/crews/7/tasks/9');
    const taskHandle = shell.active();
    const taskRoute = primary()[2];

    check(primary()[1] === crewRoute && taskHandle.chain[0] === first, 'the crew handle stays when a child activates');

    // A scoped reader adds one subscription per route observable and one event listener per
    // entry, and destroying it removes them, while Angular keeps reusing the routes.
    const baseline = subscribers();
    const scoped = reader();
    const scopedHandle = scoped.read()!;
    const seeded = subscribers();

    scoped.destroy();
    const released = subscribers();

    check(scopedHandle !== taskHandle && scopedHandle.is(task), 'each reader has its own handles');
    await visit('/crews/7/tasks/10');
    check(shell.active() === taskHandle && primary()[2] === taskRoute && taskHandle.chain[0] === first,
      'reused routes keep their handles');

    const destroyed = describe(scopedHandle);

    await visit('/goods/1');
    const departed = ['params', 'queryParams', 'fragment', 'url', 'data'].map((key) => (taskRoute as any)[key].observers.length);
    const exited = describe(taskHandle);

    await visit('/crews/7');
    const reentered = shell.active();

    check(reentered !== first && reentered.is(crew), 'reentering creates a new handle');
    await visit('/crews/8/tasks/9');
    check(shell.active().chain[0] === reentered, 'the crew handle stays when its own param changes');
    const reused = shell.active();

    await visit('/crews/9/tasks/10');
    check(shell.active() === reused, 'one handle when the parent and child params both change');

    // A pending resolver: the shell keeps its route; a fresh reader reads the committed route.
    const committed = describe(shell.active());
    const success = router.lastSuccessfulNavigation();

    holdTask();
    const pending = router.navigateByUrl('/crews/9/tasks/11?q=3');

    await until(() => taskEntries.includes(11), 'task resolver entered');
    await wait();
    check(router.currentNavigation() !== null, 'the resolver navigation is pending');
    const resolverReader = reader();
    const shellWhileResolving = describe(shell.active());

    // The success's NavigationEnd delivery is over, so its serialization isn't shared any
    // more: the fresh reader's first read serializes the committed URL itself.
    const serializeUrl = router.serializeUrl;
    let previousSerialized = 0;

    router.serializeUrl = (tree) => {
      if (tree === success!.finalUrl) {
        previousSerialized += 1;
      }

      return serializeUrl.call(router, tree);
    };

    const freshWhileResolving = describe(resolverReader.read());

    router.serializeUrl = serializeUrl;

    const whileResolving = {
      shell: shellWhileResolving,
      fresh: freshWhileResolving,
      success: router.lastSuccessfulNavigation() === success,
      previousSerialized,
    };
    const resolverHandle = resolverReader.read();

    releaseTask();
    check(await pending, 'the held navigation commits');
    await app.whenStable();
    const afterResolving = { shell: describe(shell.active()), fresh: describe(resolverReader.read()) };
    const resolverReused = resolverReader.read() === resolverHandle;

    resolverReader.destroy();

    // A pending guard, then cancellation.
    const beforeGate = describe(shell.active());
    const gateSuccess = router.lastSuccessfulNavigation();
    const gated = router.navigateByUrl('/gate');

    await until(gatePending, 'gate guard entered');
    await wait();
    const guardReader = reader();
    const whileGuarded = { shell: describe(shell.active()), fresh: describe(guardReader.read()) };

    openGate(false);
    const gateResult = await gated;

    await app.whenStable();
    const afterCancel = { shell: describe(shell.active()), fresh: describe(guardReader.read()) };

    guardReader.destroy();

    // A failed resolver and a same-URL skip leave everything as it was.
    let failure: unknown;

    try {
      await router.navigateByUrl('/broken');
    } catch (error) {
      failure = String(error);
    }

    await app.whenStable();
    const afterFailure = describe(shell.active());

    await router.navigateByUrl(router.url);
    await app.whenStable();
    const afterSkip = describe(shell.active());
    const unchanged = router.lastSuccessfulNavigation() === gateSuccess;

    // A page-less layout, its child, a pathless child, then a native route.
    await visit('/frames/2');
    await visit('/frames/2/parts/3');
    await visit('/stems/4');
    await visit('/native');
    const linked = router.serializeUrl(taskHandle.link({ params: { crewId: 7, taskId: 12 } }));

    // Activation fails after Angular replaced the router state: a reader first read in the
    // failing constructor reads undefined and follows what commits next.
    let activationError: unknown;

    try {
      await router.navigateByUrl('/crash');
    } catch (error) {
      activationError = String(error);
    }

    await app.whenStable();
    const afterCrash = { url: router.url, reader: describe(crashReader!()), shell: describe(shell.active()) };
    const lateReader = reader();
    const late = describe(lateReader.read());

    lateReader.destroy();
    await visit('/crews/5');
    const recovered = describe(crashReader!());

    // A reader with no live consumer, read at /crews/5 and not at the /goods/2 commit, reads
    // that commit when first read again in a constructor during the /crews/6 activation. Its
    // departed crew entry is released at the commit.
    const idleScope = reader();

    idle.reader = idleScope.read;
    const idleAtCrew = describe(idleScope.read());
    const idleCrewRoute = primary()[1];

    await router.navigateByUrl('/goods/2');
    await app.whenStable();
    const idleDeparted = ['params', 'queryParams', 'fragment', 'url', 'data'].map((key) => (idleCrewRoute as any)[key].observers.length);

    idle.armed = true;
    await router.navigateByUrl('/crews/6');
    await app.whenStable();
    const idleResult = { atCrew: idleAtCrew, departed: idleDeparted, armed: idle.armed, during: idle.during, read: idle.read, settled: describe(idleScope.read()) };

    idleScope.destroy();

    // A child constructor fails after Angular advanced the reused crew: the crew handle reads
    // the new crewId next to the selected task's old params until the next commit.
    await router.navigateByUrl('/crews/7/tasks/9');
    await app.whenStable();
    const seenBeforeFail = shell.seen.length;
    const beforeFail = describe(shell.active());
    let failError: unknown;

    try {
      await router.navigateByUrl('/crews/8/fail');
    } catch (error) {
      failError = String(error);
    }

    await app.whenStable();
    await wait();
    const failReader = reader();
    const afterFail = {
      url: router.url,
      active: describe(shell.active()),
      crew: shell.active()?.chain[0].params(),
      dom: [document.getElementById('active-crew')!.textContent, document.getElementById('active-params')!.textContent],
      fresh: describe(failReader.read()),
    };

    failReader.destroy();
    await router.navigateByUrl('/goods/3');
    await app.whenStable();
    const afterFailCommit = {
      active: describe(shell.active()),
      dom: [document.getElementById('active-crew')!.textContent, document.getElementById('active-params')!.textContent],
    };

    return {
      steps,
      seen: shell.seen.slice(0, seenBeforeFail),
      failSeen: shell.seen.slice(seenBeforeFail),
      subscribers: { baseline, seeded, released, departed },
      destroyed,
      exited,
      exitedAfter: describe(taskHandle),
      linked,
      pending: { committed, whileResolving, afterResolving, resolverReused },
      guard: { beforeGate, whileGuarded, gateResult, afterCancel },
      failure,
      afterFailure,
      afterSkip,
      unchanged,
      crash: { activationError, first: crashFirst, afterCrash, late, recovered },
      idle: idleResult,
      childFailure: { beforeFail, failError, afterFail, afterFailCommit },
    };
  };
});
`,
);

// Route copies without a route set: an org layout (componentless; canActivate,
// canActivateChild and a resolver; a counting codec), a pathless child with a resolver, and an
// item (canActivate, resolver, title, a counting codec) whose page reads its handle while an
// application-level reader reads the active route.
await write(
  "src/copies-probes.ts",
  `import type { ActivatedRouteSnapshot } from '@angular/router';
import { destinationRecord } from '@loozo/angular-router/_core';
import { recordFacts } from '@loozo/angular-router/_generated';

export const counts: Record<string, number> = {};
export const entries: { group: string; kind: string; inputs: any; record: unknown }[] = [];

export function counting(key: string) {
  return {
    parse: (raw: string): number => {
      counts[key] = (counts[key] ?? 0) + 1;

      const value = Number(raw);

      if (raw.trim() === '' || !Number.isFinite(value)) {
        throw new Error('bad number');
      }

      return value;
    },
    stringify: (value: number) => String(value),
  };
}

// Records the inputs each callback gets and the generated record its native snapshot belongs to.
function enter(group: string, kind: string, inputs: any, snapshot: ActivatedRouteSnapshot) {
  const facts = recordFacts(snapshot.routeConfig);
  let record: string | null = null;

  if (facts) {
    record = destinationRecord(facts.destination).id;
  }

  entries.push({ group, kind, inputs, record });
}

export function guard(group: string, kind: string) {
  return (inputs: any, snapshot: ActivatedRouteSnapshot) => {
    enter(group, kind, inputs, snapshot);
    return true;
  };
}

export function resolver(group: string, value: unknown) {
  return (inputs: any, snapshot: ActivatedRouteSnapshot) => {
    enter(group, 'resolve', inputs, snapshot);
    return value;
  };
}

export function title(group: string) {
  return (inputs: any, snapshot: ActivatedRouteSnapshot) => {
    enter(group, 'title', inputs, snapshot);
    return 'Org item ' + inputs.params.itemId;
  };
}
`,
);
await write(
  "src/routes/orgs/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import { counting, guard, resolver } from '../../copies-probes.js';

export default defineRoute('orgs/$orgId', { params: { orgId: counting('orgId') } })
  .canActivate([guard('org', 'canActivate')])
  .canActivateChild([guard('org', 'canActivateChild')])
  .resolve({ org: resolver('org', 'org data') });
`,
);
await write(
  "src/routes/org-scope/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import org from '../orgs/definition.js';
import { resolver } from '../../copies-probes.js';

export default defineRoute('', { parent: org }).resolve({ scope: resolver('pathless', 'scope data') });
`,
);
await write(
  "src/routes/org-item/definition.ts",
  `import { defineRoute } from '@loozo/angular-router';
import scope from '../org-scope/definition.js';
import { counting, guard, resolver, title } from '../../copies-probes.js';

export default defineRoute('items/$itemId', { parent: scope, params: { itemId: counting('itemId') } })
  .canActivate([guard('item', 'canActivate')])
  .resolve({ answer: resolver('item', 42) })
  .title(title('item'));
`,
);
await write(
  "src/routes/org-item/page.ts",
  `import { Component } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="org-item">{{ handle.params().orgId }}/{{ handle.params().itemId }}</p>' })
export default class OrgItem {
  readonly handle = injectRoute();

  constructor() {
    (window as any).orgItem = this;
  }
}
`,
);
// Hand-written native records around generated ones: a component-bearing wrapper with a param
// of its own above the org, and a native parent that drops the item's generated ancestors.
await write(
  "src/native-wrappers.ts",
  `import { Component } from '@angular/core';
import { RouterOutlet, type Route, type Routes } from '@angular/router';
import { destinationRecord } from '@loozo/angular-router/_core';
import { recordFacts } from '@loozo/angular-router/_generated';

@Component({ selector: 'proof-native-wrapper', imports: [RouterOutlet], template: '<router-outlet />' })
class Wrapper {}

function owns(record: Route, id: string): boolean {
  const facts = recordFacts(record);

  return !!facts && destinationRecord(facts.destination).id === id;
}

// A route with children loads its children's records: walk through the generated loader,
// which resolves to the very records Angular loads (and then copies).
async function find(records: Routes, id: string): Promise<Route | undefined> {
  for (const record of records) {
    if (owns(record, id)) {
      return record;
    }

    let children = record.children;

    if (!children && record.loadChildren) {
      children = (await record.loadChildren()) as Routes;
    }

    const found = await find(children ?? [], id);

    if (found) {
      return found;
    }
  }

  return undefined;
}

// The authored generated records the lazy wrapper hands Angular. The item sits two children
// tables below the org, so it's found on demand.
export const lazyRecords: { org?: Route; item?: () => Promise<Route> } = {};
// Which native lazy loaders ran, for the active-route seed's walk, which never runs them.
export const nativeLoads: string[] = [];

(window as any).nativeLoads = nativeLoads;

export function nativeWrappers(routes: Routes): Routes {
  lazyRecords.org = routes.find((record) => owns(record, 'src/routes/orgs/definition.ts'))!;
  lazyRecords.item = async () => (await find(routes, 'src/routes/org-item/definition.ts'))!;

  return [
    { path: 'wrapped/:tenant', component: Wrapper, children: [lazyRecords.org] },
    // Angular standardizes lazily loaded children on their own path.
    {
      path: 'lazy/:tenant',
      component: Wrapper,
      loadChildren: () => {
        nativeLoads.push('lazy');

        return Promise.resolve([lazyRecords.org!]);
      },
    },
    {
      path: 'orphan/:orgId',
      loadChildren: async () => {
        nativeLoads.push('orphan');

        return [await lazyRecords.item!()];
      },
    },
  ];
}
`,
);
await write(
  "src/copies-proof.ts",
  `import { ApplicationRef, inject, provideEnvironmentInitializer } from '@angular/core';
import { Router, type ActivatedRouteSnapshot, type Route } from '@angular/router';
import { recordFacts, resolverKeys } from '@loozo/angular-router/_generated';
import { injectActiveRoute } from '../generated/routes.generated.js';
import { destination as orgItem } from './routes/org-item/destination.generated.js';
import { counts, entries } from './copies-probes.js';
import { lazyRecords } from './native-wrappers.js';

// How Angular's copy of an authored generated record compares with it: a different object
// that owns the identical facts and resolver stamp.
function compare(authored: Route, snapshot: ActivatedRouteSnapshot) {
  const native = snapshot.routeConfig!;

  return {
    copied: native !== authored,
    facts: recordFacts(native) !== undefined && recordFacts(native) === recordFacts(authored),
    stamp: resolverKeys(native).length > 0 && resolverKeys(native) === resolverKeys(authored),
  };
}

function committed(path: string, root: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let snapshot: ActivatedRouteSnapshot | null = root;

  while (snapshot && snapshot.routeConfig?.path !== path) {
    snapshot = snapshot.firstChild;
  }

  return snapshot!;
}

export const copiesProofProvider = provideEnvironmentInitializer(() => {
  const router = inject(Router);
  const app = inject(ApplicationRef);
  const active = injectActiveRoute();

  (window as any).copiesProof = async (prefix: string) => {
    const navigated = await router.navigateByUrl(prefix + '/orgs/4/items/2');

    await app.whenStable();

    const parsed = { ...counts };
    const page = (window as any).orgItem;
    const handle = { params: page.handle.params(), data: { ...page.handle.data() }, title: page.handle.title() };
    const current = active();
    const activeReads = {
      is: current?.is(orgItem) ?? false,
      params: current?.params(),
      chain: current?.chain.map((entry) => entry.params()),
    };
    const reread = { ...counts };
    const groups: Record<string, { kinds: string[]; records: unknown[]; shared: boolean; frozen: boolean }> = {};
    const firsts: Record<string, any> = {};

    for (const { group, kind, inputs, record } of entries) {
      firsts[group] ??= inputs;
      groups[group] ??= { kinds: [], records: [], shared: true, frozen: true };
      groups[group].kinds.push(kind);
      groups[group].records.push(record);
      groups[group].shared &&= inputs === firsts[group];
      groups[group].frozen &&= Object.isFrozen(inputs) && Object.isFrozen(inputs.params);
    }

    return {
      navigated,
      url: router.url,
      parsed,
      reread,
      groups,
      distinct: firsts.org !== firsts.pathless && firsts.pathless !== firsts.item && firsts.org !== firsts.item,
      params: { org: firsts.org?.params, pathless: firsts.pathless?.params, item: firsts.item?.params },
      handle,
      handleShared: handle.params === firsts.item?.params,
      activeReads,
      title: document.title,
      records: {
        org: compare(lazyRecords.org!, committed('orgs/:orgId', router.routerState.snapshot.root)),
        item: compare(await lazyRecords.item!(), committed('items/:itemId', router.routerState.snapshot.root)),
        dataKeys: Reflect.ownKeys(page.handle.data()),
        activeDataKeys: Reflect.ownKeys(current!.data()),
      },
    };
  };

  (window as any).orphanProof = async () => {
    try {
      return String(await router.navigateByUrl('/orphan/4/items/2'));
    } catch (error) {
      return String(error);
    }
  };
});
`,
);

// Every extension step is server-only, so the route copy strips them all, with the import only
// they used, and is typed from its declaration; the kept resolver still gets the members.
await write(
  "src/stripped-probe.ts",
  `(globalThis as any).strippedProbeLoaded = true;

export const strippedSecret = 'stripped context';
`,
);
await write(
  "src/routes/ext-stripped/definition.ts",
  `import { numberParam } from '@loozo/angular-router';
import { defineRoute } from '@fixture/route-extension';
import { strippedSecret } from '../../stripped-probe.js';

export default defineRoute('ext-stripped/$id', { params: { id: numberParam } })
  .context(() => ({ secret: strippedSecret }))
  .use(() => {
    throw new Error('middleware ran in the browser');
  })
  .remote(({ query }) => ({ account: { me: query(() => 'stripped me') } }))
  .resolve({ value: (inputs) => (typeof inputs.remote === 'object' ? 'stripped enriched' : 'bare') });
`,
);
await write(
  "src/routes/ext-stripped/page.ts",
  `import { Component } from '@angular/core';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="ext-stripped">{{ handle.data().value }}</p>' })
export default class ExtensionStripped {
  readonly handle = injectRoute();
}
`,
);

// The active-route seed's walk over hand-written payloads in the server's format: a test-only
// environment initializer, listed before the provider, puts window.activeSeed where the
// server would.
await write(
  "src/seed-proof.ts",
  `import { TransferState, inject, makeStateKey, provideEnvironmentInitializer } from '@angular/core';
import { destination as decided } from './routes/decided/destination.generated.js';
import { destination as orgItem } from './routes/org-item/destination.generated.js';

export const seedProofProvider = provideEnvironmentInitializer(() => {
  const seed = (window as any).activeSeed;

  if (seed === undefined) {
    return;
  }

  inject(TransferState).set(makeStateKey<unknown>('@loozo/angular-router:active-route'), seed);
  (window as any).seedProof = () => {
    const shell = (window as any).shell;
    const first = shell.initial;

    return {
      seeded: first !== undefined,
      orgItem: first?.is(orgItem) ?? false,
      decided: first?.is(decided) ?? false,
      chain: first?.chain.length ?? 0,
      params: first?.params() ?? null,
      loadsAtStart: shell.initialLoads,
      adopted: first !== undefined && first === shell.active(),
    };
  };
});
`,
);

const main = await readFile(join(fixture, "src/main.ts"), "utf8");

// The inheritance strategy and Angular's error boundaries come from the tab, so one build runs
// under each.
await write(
  "src/main.ts",
  `import { withErrorBoundaries, withRouterConfig } from '@angular/router';\nimport { proofProvider } from './proof.js';\nimport { activeProofProvider } from './active-proof.js';\nimport { extensionProofProvider } from './extension-proof.js';\nimport { copiesProofProvider } from './copies-proof.js';\nimport { nativeWrappers } from './native-wrappers.js';\nimport { seedProofProvider } from './seed-proof.js';\nimport { provideActiveRouteHydration } from '../generated/routes.generated.js';\n${main.replace(
    "provideRouter(routes)",
    "provideRouter([{ path: 'native', loadComponent: () => import('./native.js') }, ...nativeWrappers(routes), ...routes], withRouterConfig({ paramsInheritanceStrategy: (window as any).inheritance ?? 'emptyOnly' }), ...((window as any).errorBoundaries ? [withErrorBoundaries()] : [])), proofProvider, activeProofProvider, extensionProofProvider, copiesProofProvider, seedProofProvider, provideActiveRouteHydration()",
  )}`,
);

async function architect() {
  const host = core.workspaces.createWorkspaceHost(new NodeJsSyncHost());
  const { workspace } = await core.workspaces.readWorkspace(fixture, host);
  const registry = new core.json.schema.CoreSchemaRegistry();

  registry.addPostTransform(core.json.schema.transforms.addUndefinedDefaults);

  return new Architect(new WorkspaceNodeModulesArchitectHost(workspace, fixture), registry);
}

const instance = await architect();
const logger = new core.logging.Logger("lifecycle");
const logs = [];

logger.subscribe((entry) => logs.push(entry));

const build = await instance.scheduleTarget({ project: "proof", target: "build" }, {}, { logger });

try {
  const output = await build.result;

  await writeFile(join(evidence, "build-report.json"), JSON.stringify({ output, logs }, null, 2));
  assert.equal(output.success, true, JSON.stringify(logs));
} finally {
  await build.stop();
}

// The copy keeps the resolver, drops context, use, remote and the import only context used, and
// names its declaration in an erased import.
const strippedCopy = await readFile(
  join(fixture, "src/routes/ext-stripped/route.generated.ts"),
  "utf8",
);

assert.match(strippedCopy, /\n {2}\.resolve\(/);
assert.match(strippedCopy, /\nimport type routegen\$Authored from "\.\/definition\.js";\n/);
assert.doesNotMatch(strippedCopy, /\.context\(|\.use\(|\.remote\(|stripped-probe|middleware ran/);

const types = spawnSync(
  process.execPath,
  [
    require.resolve("typescript/lib/tsc.js"),
    "-p",
    join(fixture, "tsconfig.app.json"),
    "--noEmit",
    "--skipLibCheck",
    "false",
  ],
  { encoding: "utf8" },
);

for (const key of ["stdout", "stderr"]) {
  await writeFile(join(evidence, `typecheck.${key}`), types[key]);
}

await writeFile(join(evidence, "typecheck.exit"), String(types.status) + "\n");
assert.equal(types.status, 0, types.stdout + types.stderr);

const server = await instance.scheduleTarget({ project: "proof", target: "serve" }, {}, { logger });
const outputs = [];
const subscription = server.output.subscribe((output) => outputs.push(output));
let browser;

try {
  const end = Date.now() + 60000;

  while (!outputs.some((output) => output.success && output.baseUrl)) {
    assert.ok(Date.now() < end, JSON.stringify(logs));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const output = outputs.find((output) => output.success && output.baseUrl);

  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  });

  const tab = await browser.newPage();
  const errors = [];

  tab.on("pageerror", (error) => errors.push(String(error)));
  await tab.goto(output.baseUrl);
  await tab.waitForFunction(() => typeof window.lifecycleProof === "function");

  const result = await tab.evaluate(() => window.lifecycleProof());
  const matching = await tab.evaluate(() => window.matchingProof());
  const ancestors = { emptyOnly: await tab.evaluate(() => window.ancestorProof()) };
  // The same chain under the other inheritance strategy, in a fresh application.
  const alwaysPage = await browser.newPage();

  alwaysPage.on("pageerror", (error) => errors.push(String(error)));
  await alwaysPage.addInitScript(() => {
    window.inheritance = "always";
  });
  await alwaysPage.goto(output.baseUrl);
  await alwaysPage.waitForFunction(() => typeof window.ancestorProof === "function");
  ancestors.always = await alwaysPage.evaluate(() => window.ancestorProof());
  await alwaysPage.close();
  const extension = await tab.evaluate(() => window.extensionProof());

  // Route copies under both inheritance strategies, at the top level and below a native
  // component wrapper with a param of its own, as eager children and through loadChildren;
  // each run is a fresh application.
  const copies = {};

  for (const inheritance of ["emptyOnly", "always"]) {
    for (const prefix of ["", "/wrapped/t1", "/lazy/t1"]) {
      const page = await browser.newPage();

      page.on("pageerror", (error) => errors.push(String(error)));
      await page.addInitScript((value) => {
        window.inheritance = value;
      }, inheritance);
      await page.goto(output.baseUrl);
      await page.waitForFunction(() => typeof window.copiesProof === "function");
      copies[`${inheritance} ${prefix || "/"}`] = await page.evaluate(
        (value) => window.copiesProof(value),
        prefix,
      );

      if (prefix === "") {
        copies[`${inheritance} orphan`] = await page.evaluate(() => window.orphanProof());
      }

      await page.close();
    }
  }

  // The stripped extension route: the resolver still gets the members, and the module only the
  // stripped context step imported never loads.
  const strippedPage = await browser.newPage();

  strippedPage.on("pageerror", (error) => errors.push(String(error)));
  await strippedPage.goto(new URL("ext-stripped/3", output.baseUrl).href);
  await strippedPage.locator("#ext-stripped").waitFor();

  const stripped = {
    value: await strippedPage.locator("#ext-stripped").textContent(),
    probeLoaded: await strippedPage.evaluate(() => globalThis.strippedProbeLoaded ?? false),
  };

  await strippedPage.close();

  // The active route, each run in a fresh application: a shell scenario from /crews/7, and a
  // direct load of a child URL.
  const active = {};

  for (const [name, path, proof] of [
    ["shell", "crews/7", "activeProof"],
    ["direct", "crews/7/tasks/9", "activeDirectProof"],
    ["serialize", "crews/7", "activeSerializeProof"],
  ]) {
    const page = await browser.newPage();

    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    await page.addInitScript(() => {
      window.activeShell = true;
    });
    await page.goto(new URL(path, output.baseUrl).href);
    await page.waitForFunction((key) => typeof window[key] === "function", proof);
    active[name] = await page.evaluate((key) => window[key](), proof);
    await page.close();
  }

  // Error components, each case a fresh application: with Angular's error boundaries, a
  // top-level page and a child of a crew already on screen render their own error component
  // in place of the throwing page; without them, the navigation rejects as before.
  const fallen = {};
  const fallenErrors = {};

  for (const [name, boundaries, start, path, shown] of [
    ["top", true, undefined, "/fallen", "#fallen-error"],
    ["top without boundaries", false, undefined, "/fallen", undefined],
    ["child of a shown crew", true, "/crews/8", "/crews/8/fallen", "#fallen-child-error"],
  ]) {
    const page = await browser.newPage();

    fallenErrors[name] = [];
    page.on("pageerror", (error) => fallenErrors[name].push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") {
        fallenErrors[name].push(message.text());
      }
    });
    await page.addInitScript((value) => {
      window.errorBoundaries = value;
    }, boundaries);
    await page.goto(output.baseUrl);
    await page.waitForFunction(() => window.shell !== undefined);

    if (start) {
      await page.evaluate((url) => window.shell.router.navigateByUrl(url), start);
      await page.locator("#page-crew").waitFor();
    }

    fallen[name] = await page.evaluate(async (url) => {
      const router = window.shell.router;
      let navigated;

      try {
        navigated = await router.navigateByUrl(url);
      } catch (error) {
        navigated = `rejected: ${error instanceof Error ? error.message : String(error)}`;
      }

      // One frame for the boundary's component to render.
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

      const text = (id) => document.getElementById(id)?.textContent ?? null;

      return {
        navigated,
        url: router.url,
        crew: text("page-crew"),
        fallen: text("fallen-error"),
        child: text("fallen-child-error"),
        unreachable: text("unreachable"),
      };
    }, path);

    if (shown) {
      await page.locator(shown).screenshot({
        path: join(evidence, `error-component-${name.replaceAll(" ", "-")}.png`),
      });
      await page.screenshot({
        path: join(evidence, `error-component-${name.replaceAll(" ", "-")}-page.png`),
      });
    }

    await page.close();
  }

  await writeFile(
    join(evidence, "error-component-observations.json"),
    JSON.stringify({ fallen, fallenErrors }, null, 2),
  );
  assert.deepEqual(fallen, {
    top: {
      navigated: true,
      url: "/fallen",
      crew: null,
      fallen: "deliberate fallen failure",
      child: null,
      unreachable: null,
    },
    "top without boundaries": {
      navigated: "rejected: deliberate fallen failure",
      url: "/",
      crew: null,
      fallen: null,
      child: null,
      unreachable: null,
    },
    "child of a shown crew": {
      navigated: true,
      url: "/crews/8/fallen",
      crew: "crew",
      fallen: null,
      child: "deliberate fallen child failure",
      unreachable: null,
    },
  });
  assert.deepEqual(fallenErrors, {
    top: [],
    "top without boundaries": [],
    "child of a shown crew": [],
  });

  // The seed's walk (T1–T3), each a fresh application: a segment-consuming native wrapper
  // over the org with a generated empty-path child, a top-level route after the native lazy
  // branches, and an item only a native lazy branch reaches.
  const seeds = {};
  const seedErrors = {};

  for (const [name, path, seed, ready] of [
    [
      "wrapped",
      "wrapped/acme/orgs/1/items/2",
      {
        url: "/wrapped/acme/orgs/1/items/2",
        routes: [
          { id: "src/routes/orgs/definition.ts", from: 2, to: 4 },
          { id: "src/routes/org-scope/definition.ts", from: 4, to: 4 },
          { id: "src/routes/org-item/definition.ts", from: 4, to: 6 },
        ],
      },
      () => document.querySelector("#org-item")?.textContent === "1/2",
    ],
    [
      "decided",
      "decided/5",
      { url: "/decided/5", routes: [{ id: "src/routes/decided/definition.ts", from: 0, to: 2 }] },
      () => window.shell !== undefined,
    ],
    [
      "orphan",
      "orphan/4/items/2",
      {
        url: "/orphan/4/items/2",
        routes: [{ id: "src/routes/org-item/definition.ts", from: 2, to: 4 }],
      },
      () => window.shell !== undefined,
    ],
  ]) {
    const page = await browser.newPage();
    const warnings = [];

    seedErrors[name] = [];
    page.on("pageerror", (error) => seedErrors[name].push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") {
        seedErrors[name].push(message.text());
      } else if (message.type() === "warning" && message.text().includes("@loozo/angular-router")) {
        warnings.push(message.text());
      }
    });
    await page.addInitScript((value) => {
      window.activeSeed = value;
    }, seed);
    await page.goto(new URL(path, output.baseUrl).href);
    await page.waitForFunction(ready);
    seeds[name] = { ...(await page.evaluate(() => window.seedProof())), warnings };
    await page.close();
  }

  await writeFile(
    join(evidence, "seed-observations.json"),
    JSON.stringify({ seeds, seedErrors }, null, 2),
  );
  assert.deepEqual(seeds.wrapped, {
    seeded: true,
    orgItem: true,
    decided: false,
    chain: 3,
    params: { orgId: 1, itemId: 2 },
    loadsAtStart: [],
    adopted: true,
    warnings: [],
  });
  assert.deepEqual(seeds.decided, {
    seeded: true,
    orgItem: false,
    decided: true,
    chain: 1,
    params: { id: 5 },
    loadsAtStart: [],
    adopted: true,
    warnings: [],
  });
  assert.deepEqual(seeds.orphan, {
    seeded: false,
    orgItem: false,
    decided: false,
    chain: 0,
    params: null,
    loadsAtStart: [],
    adopted: false,
    warnings: [
      "@loozo/angular-router: active route not seeded (unknown route src/routes/org-item/definition.ts)",
    ],
  });
  assert.deepEqual(seedErrors.wrapped, []);
  assert.deepEqual(seedErrors.decided, []);

  // Angular's own initial navigation to the orphan then fails as without a seed.
  for (const error of seedErrors.orphan) {
    assert.match(error, /Generated route ancestor missing/);
  }

  await writeFile(
    join(evidence, "browser-observations.json"),
    JSON.stringify(
      { result, matching, ancestors, extension, copies, stripped, active, errors },
      null,
      2,
    ),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(stripped, { value: "stripped enriched", probeLoaded: false });

  // Three callback groups, each sharing one frozen inputs object, pairwise distinct; each native
  // snapshot is its own record's (the child's for canActivateChild). Path values parse once
  // while matching and once while activating per record: the org's twice more for the item.
  // Second reads parse nothing, and nothing depends on the strategy or the native wrapper.
  for (const [name, run] of Object.entries(copies)) {
    if (name.endsWith("orphan")) {
      assert.match(run, /Generated route ancestor missing: src\/routes\/org-scope\/definition\.ts/);
      continue;
    }

    const prefix = name.split(" ")[1].replace(/^\/$/, "");

    assert.deepEqual(
      run,
      {
        navigated: true,
        url: `${prefix}/orgs/4/items/2`,
        parsed: { orgId: 4, itemId: 2 },
        reread: { orgId: 4, itemId: 2 },
        groups: {
          org: {
            kinds: ["canActivate", "canActivateChild", "canActivateChild", "resolve"],
            records: [
              "src/routes/orgs/definition.ts",
              "src/routes/org-scope/definition.ts",
              "src/routes/org-item/definition.ts",
              "src/routes/orgs/definition.ts",
            ],
            shared: true,
            frozen: true,
          },
          pathless: {
            kinds: ["resolve"],
            records: ["src/routes/org-scope/definition.ts"],
            shared: true,
            frozen: true,
          },
          item: {
            kinds: ["canActivate", "resolve", "title"],
            records: [
              "src/routes/org-item/definition.ts",
              "src/routes/org-item/definition.ts",
              "src/routes/org-item/definition.ts",
            ],
            shared: true,
            frozen: true,
          },
        },
        distinct: true,
        params: { org: { orgId: 4 }, pathless: { orgId: 4 }, item: { orgId: 4, itemId: 2 } },
        handle: {
          params: { orgId: 4, itemId: 2 },
          data: { org: "org data", scope: "scope data", answer: 42 },
          title: "Org item 2",
        },
        handleShared: true,
        activeReads: {
          is: true,
          params: { orgId: 4, itemId: 2 },
          chain: [{ orgId: 4 }, { orgId: 4 }, { orgId: 4, itemId: 2 }],
        },
        title: "Org item 2",
        // Angular copies each generated record, eagerly or from loadChildren, and the copy owns
        // the authored record's facts and resolver stamp.
        records: {
          org: { copied: true, facts: true, stamp: true },
          item: { copied: true, facts: true, stamp: true },
          dataKeys: ["org", "scope", "answer"],
          activeDataKeys: ["org", "scope", "answer"],
        },
      },
      name,
    );
  }

  // Extension callbacks (plan scenarios 2-4): a query-only navigation reuses the page and
  // reruns no resolver, so input() ran once in total; the handle reads the new search.
  assert.deepEqual(extension.reused, {
    samePage: true,
    resolverRuns: 1,
    inputCalls: 1,
    first: "first",
    search: "second",
    value: "reused 0",
    handleHasRemote: false,
  });
  // canActivate, resolver and title share one activation container whose params/search
  // are the handle's; both canMatch guards share one matching container; the generated
  // codec guard builds none. One input() per phase.
  assert.deepEqual(extension.shared, {
    kinds: ["activate", "match 1", "match 2", "resolver", "title"],
    activationShared: true,
    matchingShared: true,
    phasesDistinct: true,
    frozen: true,
    remote: {},
    matchingRemote: {},
    request: null,
    sameParams: true,
    inputCalls: 2,
    title: "Shared 9",
    value: "shared 0",
  });

  const task = (crewId, taskId) => ({
    route: "task",
    params: { crewId, taskId },
    chain: ["crew", "task"],
  });
  const crew = (crewId) => ({ route: "crew", params: { crewId }, chain: ["crew"] });
  const { shell, direct, serialize } = active;

  // Each settled step: the deepest route and an ancestor's params, one emission when the
  // deepest handle changes, and the same values for a NavigationEnd listener registered
  // before the reader. A page activated into a rendered outlet reads undefined first.
  const page = (name, settled) => ({ name, during: true, first: null, settled });
  const good = { route: "good", params: { goodId: 1 }, chain: ["good"] };
  const part = { route: "part", params: { frameId: 2, partId: 3 }, chain: ["frame", "part"] };
  const expected = [
    ["/crews/7/tasks/9", task(7, 9), 1, "7", [page("task", task(7, 9))]],
    ["/crews/7/tasks/10", task(7, 10), 0, "7", []],
    ["/goods/1", good, 1, "", [page("good", good)]],
    ["/crews/7", crew(7), 1, "7", [page("crew", crew(7))]],
    ["/crews/8/tasks/9", task(8, 9), 1, "8", [page("task", task(8, 9))]],
    ["/crews/9/tasks/10", task(9, 10), 0, "9", []],
    // A page-less layout is deepest at its own URL; a pathless child is its own record.
    ["/frames/2", { route: "frame", params: { frameId: 2 }, chain: ["frame"] }, 1, "", []],
    ["/frames/2/parts/3", part, 1, "", [page("part", part)]],
    ["/stems/4", { route: "leaf", params: { stemId: 4 }, chain: ["stem", "leaf"] }, 1, "", null],
    // Only routes of the generated set count.
    ["/native", null, 1, "", []],
    ["/crews/5", crew(5), 1, "5", [page("crew", crew(5))]],
  ];

  assert.equal(shell.steps.length, expected.length);

  for (const [index, [url, deepest, emitted, crewText, pages]] of expected.entries()) {
    const step = shell.steps[index];

    assert.equal(step.url, url);
    assert.deepEqual(step.active, deepest, url);
    assert.equal(step.emitted, emitted, url);
    assert.deepEqual(step.dom, [crewText, JSON.stringify(deepest?.params ?? null)], url);
    assert.deepEqual(step.atEnd, { url, active: deepest }, url);

    if (pages) {
      assert.deepEqual(step.pages, pages, url);
    }
  }

  // The stem page activates during the navigation; the pathless leaf inside its outlet after it.
  assert.deepEqual(
    shell.steps[8].pages.map(({ name, during, first }) => [name, during, first?.route ?? null]),
    [
      ["stem", true, null],
      ["leaf", false, "leaf"],
    ],
  );

  // Effects never see an ancestor's params mixed with another navigation's deepest params.
  for (const [crewId, params] of shell.seen) {
    assert.equal(crewId ?? null, params?.crewId ?? null, JSON.stringify(shell.seen));
  }

  // One subscription per route observable and an event listener per entry for a two-entry
  // reader, plus the reader's own, all released when its injector is destroyed; a departed
  // route has no subscribers left.
  const { baseline, seeded, released, departed } = shell.subscribers;

  assert.deepEqual(
    seeded.routes,
    baseline.routes.map((counts, depth) => counts.map((count) => count + Number(depth > 0))),
  );
  assert.equal(seeded.events, baseline.events + 3);
  assert.deepEqual(released, baseline);
  assert.deepEqual(departed, [0, 0, 0, 0, 0]);
  // Released and departed handles keep their last values, and still link.
  assert.deepEqual(shell.destroyed, task(7, 9));
  assert.deepEqual(shell.exited, task(7, 10));
  assert.deepEqual(shell.exitedAfter, task(7, 10));
  assert.equal(shell.linked, "/crews/7/tasks/12");

  // Pending, cancelled, failed and skipped navigations leave the selection alone. A reader
  // first read while a resolver or guard is pending reads the committed route.
  assert.deepEqual(shell.pending, {
    committed: task(9, 10),
    whileResolving: {
      shell: task(9, 10),
      fresh: task(9, 10),
      success: true,
      previousSerialized: 1,
    },
    afterResolving: { shell: task(9, 11), fresh: task(9, 11) },
    resolverReused: true,
  });
  assert.deepEqual(shell.guard, {
    beforeGate: task(9, 11),
    whileGuarded: { shell: task(9, 11), fresh: task(9, 11) },
    gateResult: false,
    afterCancel: { shell: task(9, 11), fresh: task(9, 11) },
  });
  assert.equal(shell.failure, "Error: deliberate resolver failure");
  assert.deepEqual(shell.afterFailure, task(9, 11));
  assert.deepEqual(shell.afterSkip, task(9, 11));
  assert.equal(shell.unchanged, true);

  // A reader first read in a constructor that fails activation reads undefined, not the
  // failed route, then follows the next commit.
  assert.deepEqual(shell.crash, {
    activationError: "Error: deliberate activation failure",
    first: null,
    afterCrash: { url: "/native", reader: null, shell: null },
    late: null,
    recovered: crew(5),
  });

  // A reader nobody read at a commit still reads that commit when first read again during
  // the next activation, and released its departed entry at the commit.
  assert.deepEqual(shell.idle, {
    atCrew: crew(5),
    departed: [0, 0, 0, 0, 0],
    armed: false,
    during: true,
    read: { route: "good", params: { goodId: 2 }, chain: ["good"] },
    settled: crew(6),
  });

  // A child constructor fails after Angular advanced the reused crew: the selection stays,
  // the crew handle and the shell read crewId 8 next to the task's crewId 7, and a fresh
  // reader reads undefined, until the next commit.
  assert.deepEqual(shell.childFailure, {
    beforeFail: task(7, 9),
    failError: "Error: deliberate child activation failure",
    afterFail: {
      url: "/crews/7/tasks/9",
      active: task(7, 9),
      crew: { crewId: 8 },
      dom: ["8", JSON.stringify({ crewId: 7, taskId: 9 })],
      fresh: null,
    },
    afterFailCommit: {
      active: { route: "good", params: { goodId: 3 }, chain: ["good"] },
      dom: ["", JSON.stringify({ goodId: 3 })],
    },
  });
  assert.deepEqual(shell.failSeen, [
    [8, { crewId: 7, taskId: 9 }],
    [undefined, { goodId: 3 }],
  ]);

  // The shell's reader and five more reconcile at each NavigationEnd, while the navigation is
  // still current, and serialize its final URL once between them.
  assert.deepEqual(serialize, [
    {
      url: "/goods/1",
      current: true,
      serialized: 1,
      read: Array(5).fill({ route: "good", params: { goodId: 1 }, chain: ["good"] }),
    },
    { url: "/crews/8/tasks/9", current: true, serialized: 1, read: Array(5).fill(task(8, 9)) },
  ]);

  // A direct load: the shell reads undefined before the initial navigation, the parent page's
  // reader reads undefined during activation, then everyone reads the child.
  assert.deepEqual(direct, {
    initial: true,
    atEnd: [{ url: "/crews/7/tasks/9", active: task(7, 9) }],
    constructed: [
      { name: "crew", during: true, first: null, settled: task(7, 9) },
      { name: "task", during: false, first: task(7, 9), settled: task(7, 9) },
    ],
  });

  const html = await tab.content();

  await writeFile(join(evidence, "browser.html"), html);
} finally {
  await browser?.close();
  subscription.unsubscribe();
  await server.stop();
  await writeFile(join(evidence, "serve-report.json"), JSON.stringify({ outputs, logs }, null, 2));
}

// A Launch-shaped app: routes generated with Launch's copy data, type exports and handle
// members (`emitLaunchRoutes`), built with Angular's own builder. Handle members are lazy,
// built in the injector captured when the handle was made, and reach narrowed active
// handles through their records' extension stamps, a bare leaf's too.
const launchApp = join(fixture, "launch-app");
const launchPage = (name, body = "") => `import { Component } from '@angular/core';

@Component({ template: '<p id="${name}">${name}</p>' })
export default class Page {${body}}
`;
const launchFiles = {
  "tsconfig.json": JSON.stringify({
    extends: "../tsconfig.app.json",
    files: ["src/main.ts"],
    include: ["src/**/*.ts", "generated/**/*.ts"],
  }),
  "src/index.html":
    '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <base href="/" />\n    <title>Launch-shaped proof</title>\n  </head>\n  <body>\n    <launch-app></launch-app>\n  </body>\n</html>\n',
  "src/main.ts": `import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { routes } from '../generated/routes.generated.js';
import App from './app.js';

void bootstrapApplication(App, { providers: [provideRouter(routes)] });
`,
  // The shell's providers reach its pages' injectors, not the app's.
  "src/routes/shell/route.ts": `import { defineRoute, remoteLabel } from '@fixture/route-extension';

export default defineRoute('shell', {})
  .context(() => ({ user: 'u' }))
  .remote(({ query }) => ({ session: { current: query(({ context }) => context.user) } }))
  .providers([{ provide: remoteLabel, useValue: 'shell route' }]);
`,
  "src/routes/shell/area/route.ts": `import { defineRoute } from '@fixture/route-extension';
import parent from '../route.js';

export default defineRoute('', { parent }).context(({ context }) => ({ user: context.user }));
`,
  // The canonical terminal of /shell: its children's ".." skips the pathless area to it.
  "src/routes/shell/area/index/route.ts": `import { defineRoute } from '@fixture/route-extension';
import parent from '../route.js';

export default defineRoute('', { parent });
`,
  "src/routes/shell/area/index/page.ts": launchPage("index"),
  "src/routes/shell/area/leaf/route.ts": `import { defineRoute } from '@fixture/route-extension';
import parent from '../route.js';

export default defineRoute('leaf', { parent });
`,
  "src/routes/shell/area/leaf/page.ts": `import { Component, inject } from '@angular/core';
import { handleProbe } from '@fixture/route-extension';
import { injectRoute } from './route.generated.js';

@Component({ template: '<p id="leaf">leaf</p>' })
export default class Leaf {
  readonly route = injectRoute();
  // Enumerates the members without reading them.
  readonly keys = Object.keys(this.route);
  readonly builds = inject(handleProbe).builds;

  constructor() {
    (window as any).leafPage = this;
  }
}
`,
  // A bare leaf whose page never imports its copy: only its record's stamp reaches it.
  "src/routes/shell/area/bare/route.ts": `import { defineRoute } from '@fixture/route-extension';
import parent from '../route.js';

export default defineRoute('bare', { parent });
`,
  "src/routes/shell/area/bare/page.ts": launchPage("bare"),
  // todos overrides the shell's label, so members built in a caller's injector inside it see
  // the override.
  "src/routes/shell/area/todos/route.ts": `import { defineRoute, remoteLabel } from '@fixture/route-extension';
import parent from '../route.js';

export default defineRoute('todos', { parent })
  .remote(({ query }) => ({ todos: { list: query(() => [] as string[]) } }))
  .providers([{ provide: remoteLabel, useValue: 'todos route' }]);
`,
  // A component inside todos that reads the page-less shell's handle.
  "src/shell-reader.ts": `import { Component } from '@angular/core';
import { injectRoute } from './routes/shell/route.generated.js';

@Component({ selector: 'shell-reader', template: '' })
export class ShellReader {
  readonly route = injectRoute();
}
`,
  "src/routes/shell/area/todos/page.ts": `import { Component, viewChild } from '@angular/core';
import { ShellReader } from '../../../../shell-reader.js';
import { injectRoute } from './route.generated.js';

@Component({ imports: [ShellReader], template: '<p id="todos">todos</p><shell-reader />' })
export default class Todos {
  readonly route = injectRoute();
  readonly reader = viewChild.required(ShellReader);

  constructor() {
    (window as any).todosPage = this;
  }
}
`,
  "src/app.ts": `import { ApplicationRef, Component, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { handleProbe } from '@fixture/route-extension';
import { injectActiveRoute } from '../generated/routes.generated.js';
import { destination as bare } from './routes/shell/area/bare/destination.generated.js';
import { destination as todos } from './routes/shell/area/todos/destination.generated.js';

// A timer task: no injection context is active when it runs.
function outside(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

@Component({ selector: 'launch-app', imports: [RouterOutlet], template: '<router-outlet />' })
export default class App {
  readonly active = injectActiveRoute();
  readonly router = inject(Router);
  readonly application = inject(ApplicationRef);
  readonly probe = inject(handleProbe);

  constructor() {
    (window as any).handleProof = () => this.proof();
  }

  async visit(url: string): Promise<void> {
    if (!(await this.router.navigateByUrl(url))) {
      throw new Error('navigation failed: ' + url);
    }

    await this.application.whenStable();
  }

  async proof() {
    const probe = this.probe;

    // A page's own handle: enumerable, unread at creation, first read outside any injection
    // context, built once in the page's injector, which sees the shell's providers.
    let before = probe.builds;

    await this.visit('/shell/leaf');

    const page = (window as any).leafPage;
    const created = { keys: page.keys, builds: page.builds - before, afterNavigation: probe.builds - before };

    await outside();

    const first = page.route.remote;
    const firstBuilds = probe.builds - before;

    await Promise.resolve();

    const local = {
      created,
      getter: typeof Object.getOwnPropertyDescriptor(page.route, 'remote')?.get,
      call: first.session.current(),
      cached: page.route.remote === first,
      builds: firstBuilds,
      label: probe.labels.at(-1),
      up: this.router.serializeUrl(page.route.link({ to: '..' })),
    };

    await page.route.navigate({ to: '..' });
    await this.application.whenStable();

    const navigated = this.router.url;

    // A narrowed active handle of the bare leaf, read later from a timer: its members come
    // from the record's stamp, built once per entry with the reader's injector.
    await this.visit('/shell/bare');
    before = probe.builds;

    const route = this.active();

    await outside();

    if (!route?.is(bare)) {
      throw new Error('not the bare leaf');
    }

    const unread = probe.builds - before;
    const members = route.remote;
    const active = {
      unread,
      call: members.session.current(),
      cached: route.remote === members,
      builds: probe.builds - before,
      label: probe.labels.at(-1),
      up: this.router.serializeUrl(route.link({ to: '..' })),
      todos: 'todos' in members,
      // Composed with the current URL from a timer: the handle injects nothing, and this app
      // installs no active-route hydration provider.
      composed: this.router.serializeUrl(route.link({ to: todos })),
    };

    // Leaving and coming back makes a new entry, with members of its own.
    await this.visit('/shell');
    await this.visit('/shell/bare');
    before = probe.builds;

    const again = this.active();

    if (!again?.is(bare)) {
      throw new Error('not the bare leaf again');
    }

    const rebuilt = again !== route && again.remote !== members && probe.builds - before === 1;

    // The entry a later commit created links and navigates outside any injection context too.
    await outside();

    const later = {
      link: this.router.serializeUrl(again.link({ to: todos })),
      navigated: await again.navigate({ to: todos }),
    };

    await this.application.whenStable();

    // Own and inherited data, on the page's handle and the narrowed active handle.

    const todosPage = (window as any).todosPage;
    const current = this.active();
    const own = {
      local: [todosPage.route.remote.todos.list(), todosPage.route.remote.session.current()],
      active: current?.is(todos) ? [current.remote.todos.list(), current.remote.session.current()] : null,
    };

    // The shell's handle read from inside todos: the shell's contribution chain, built in the
    // reader's injector, so todos' label override applies.
    const labelsBefore = probe.labels.length;
    const ancestor = {
      keys: Object.keys(todosPage.reader().route.remote),
      labels: probe.labels.slice(labelsBefore),
    };

    return { local: { ...local, navigated }, active: { ...active, rebuilt, later }, own, ancestor };
  }
}
`,
};

for (const [file, text] of Object.entries(launchFiles)) {
  await write(join("launch-app", file), text);
}

const generation = (file) =>
  import(pathToFileURL(join(packageDirectory, "node/src/generation", file)).href);
const { discover } = await generation("sources.js");
const { createValidationProgram, emitLaunchRoutes, planOutputs, publish, validateRoutes, walk } =
  await generation("index.js");
const launchSources = await discover(fixture, {
  tsconfig: "launch-app/tsconfig.json",
  scanDirectories: ["src/routes"],
  outDirectory: "launch-app/generated",
});
const launchData = new Map();

for (const declaration of launchSources.declarations) {
  if (declaration.file === join(launchApp, "src/routes/shell/route.ts")) {
    launchData.set(declaration, { remote: { session: ["current"] } });
  } else if (declaration.file === join(launchApp, "src/routes/shell/area/todos/route.ts")) {
    launchData.set(declaration, { remote: { todos: ["list"] } });
  }
}

const launchDesired = emitLaunchRoutes(launchSources, {
  data: launchData,
  types: [{ name: "Remote", type: "RemoteOf", from: "@fixture/route-extension" }],
  members: [{ member: "remote", type: "Remote" }],
});

await walk(launchSources.output);

const launchPlan = await planOutputs(launchDesired, launchSources.encountered, [
  join(launchSources.output, "routes.generated.ts"),
]);

await validateRoutes(
  launchSources,
  launchDesired,
  createValidationProgram(launchSources, launchDesired, launchPlan.stale),
);
publish(launchPlan, false, () => false, launchSources.authored, new Set());

const launchRoutes = await readFile(join(launchApp, "generated/routes.generated.ts"), "utf8");

// The bare leaf's record sits in its parent's children table, and reads its copy there for
// the stamp; its page doesn't.
const launchAreaChildren = await readFile(
  join(launchApp, "src/routes/shell/area/children.generated.ts"),
  "utf8",
);

await writeFile(join(evidence, "launch-routes.generated.ts"), launchRoutes);
await writeFile(join(evidence, "launch-area-children.generated.ts"), launchAreaChildren);
assert.match(launchAreaChildren, /\nimport \{ route as route_shell_area_bare_route \} from /);
assert.match(launchAreaChildren, /\.\.\.extension\(route_shell_area_bare_route\)/);

const launchTypes = spawnSync(
  process.execPath,
  [
    require.resolve("typescript/lib/tsc.js"),
    "-p",
    join(launchApp, "tsconfig.json"),
    "--noEmit",
    "--skipLibCheck",
    "false",
  ],
  { encoding: "utf8" },
);

assert.equal(launchTypes.status, 0, launchTypes.stdout + launchTypes.stderr);

const workspaceFile = join(fixture, "angular.json");
const launchWorkspace = JSON.parse(await readFile(workspaceFile, "utf8"));

launchWorkspace.projects.launch = {
  projectType: "application",
  root: "launch-app",
  sourceRoot: "launch-app/src",
  architect: {
    build: {
      builder: "@angular/build:application",
      options: {
        browser: "launch-app/src/main.ts",
        index: "launch-app/src/index.html",
        tsConfig: "launch-app/tsconfig.json",
        outputPath: "dist/launch",
        optimization: { scripts: false, styles: false, fonts: false },
      },
    },
  },
};
await writeFile(workspaceFile, JSON.stringify(launchWorkspace));

const launchArchitect = await architect();
const launchBuild = await launchArchitect.scheduleTarget(
  { project: "launch", target: "build" },
  {},
  { logger },
);

try {
  const output = await launchBuild.result;

  assert.equal(output.success, true, JSON.stringify(logs));
} finally {
  await launchBuild.stop();
}

// Serves the built browser output, falling back to index.html for route URLs.
const launchRoot = join(fixture, "dist/launch/browser");
const launchServer = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  let file = join(launchRoot, path);

  if (!extname(path)) {
    file = join(launchRoot, "index.html");
  }

  try {
    const body = await readFile(file);
    let type = "text/html";

    if (file.endsWith(".js")) {
      type = "text/javascript";
    } else if (file.endsWith(".css")) {
      type = "text/css";
    }

    response.writeHead(200, { "content-type": type });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
});

await new Promise((resolve) => launchServer.listen(0, "127.0.0.1", resolve));

let launchBrowser;

try {
  launchBrowser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });

  const tab = await launchBrowser.newPage();
  const errors = [];

  tab.on("pageerror", (error) => errors.push(String(error)));
  await tab.goto(`http://127.0.0.1:${launchServer.address().port}/`);
  await tab.waitForFunction(() => typeof window.handleProof === "function");

  const handles = await tab.evaluate(() => window.handleProof());

  await writeFile(
    join(evidence, "launch-handles.json"),
    JSON.stringify({ handles, errors }, null, 2),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(handles, {
    local: {
      // Enumerable, but nothing read it: no build at creation or on navigation.
      created: {
        keys: ["params", "search", "data", "title", "link", "navigate", "remote"],
        builds: 0,
        afterNavigation: 0,
      },
      getter: "function",
      call: "session.current()",
      cached: true,
      builds: 1,
      label: "shell route",
      up: "/shell",
      navigated: "/shell",
    },
    active: {
      unread: 0,
      call: "session.current()",
      cached: true,
      builds: 1,
      label: "root",
      up: "/shell",
      todos: false,
      composed: "/shell/todos",
      rebuilt: true,
      later: { link: "/shell/todos", navigated: true },
    },
    own: {
      local: ["todos.list()", "session.current()"],
      active: ["todos.list()", "session.current()"],
    },
    ancestor: { keys: ["session"], labels: ["todos route"] },
  });
} finally {
  await launchBrowser?.close();
  await new Promise((resolve) => launchServer.close(resolve));
}

// Remembered search keys (SPEC §7): the restore hook (currentSearchRestore), the storage
// provider and adapters, the per-chain id check and commit writes, in a built browser app.
const { openRemembered, rememberedFixture, reset, summary } = await import("./remembered.mjs");
const { buildFixture: buildRemembered, staticServer: rememberedServer } =
  await import("./sibling-groups.mjs");
const rememberedApp = await rememberedFixture(evidence);

await buildRemembered(rememberedApp, { statsJson: false });

const rememberedHost = await rememberedServer(rememberedApp);
const rememberedBrowser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const remembered = {};

try {
  const { tab, errors, close } = await openRemembered(rememberedBrowser, rememberedHost.base);

  async function enter(url, { memory = {}, controls = {}, extras } = {}) {
    await reset(tab, { memory, controls });

    const result = await tab.evaluate(
      ([target, options]) => window.remember.go(target, options),
      [url, extras],
    );

    return tab.evaluate((value) => {
      const proof = window.remember;

      return {
        result: value,
        url: proof.router.url,
        location: location.pathname + location.search + location.hash,
        entry: history.state?.entry ?? null,
        rendered: [...document.querySelectorAll("p[id]")].map((node) => node.id),
        handled: proof.handled,
        starts: proof.events.filter((event) => event.type === "NavigationStart").length,
        ops: proof.ops,
        memory: Object.fromEntries(proof.memory),
      };
    }, result);
  }

  // Outside a navigation there's nothing to retry.
  remembered.idle = await tab.evaluate(() => window.remember.restore() === undefined);
  assert.equal(remembered.idle, true);

  // A restored value whose data is gone: the handler forgets it and retries the original URL,
  // which commits with the fallback; the caller's state, unrelated query and fragment survive.
  const bad = await enter("/recover?origin=kept#top", {
    memory: { "recover.size": "99" },
    extras: { state: { entry: "go" } },
  });

  remembered.bad = bad;
  assert.equal(bad.result, true);
  assert.equal(bad.url, "/recover?origin=kept#top");
  assert.equal(bad.entry, "go");
  assert.equal(bad.starts, 3);
  assert.deepEqual(bad.rendered, ["-shell", "-shell-density", "-shell-density-recover"]);
  assert.equal(bad.handled.length, 1);
  assert.equal(bad.handled[0].restore, "/recover?origin=kept#top");
  assert.equal(bad.handled[0].after, true);
  assert.deepEqual(summary(bad.handled[0].forgot).ops, ["forget recover.size"]);
  // The retry reads nothing; its commit forgets the absent keys.
  assert.deepEqual(summary(bad.ops).ops, [
    "read density",
    "read recover.size",
    "forget recover.size",
    "forget density",
    "forget recover.size",
  ]);
  assert.deepEqual(bad.memory, {});

  // A stale view does nothing once its chain ended.
  remembered.stale = await tab.evaluate(() => {
    const before = window.remember.ops.length;

    window.remember.views.at(-1).forget();

    return window.remember.ops.length - before;
  });
  assert.equal(remembered.stale, 0);

  // A page missing anyway: one retry, then the handler's normal not-found at the original URL.
  const missing = await enter("/recover/42", { memory: { "recover.size": "50" } });
  const missingAgain = await enter("/recover/42");

  remembered.missing = { first: missing, second: missingAgain };
  assert.equal(missing.starts, 4);
  // The handler's not-found page renders at the original address.
  assert.equal(missing.location, "/recover/42");
  assert.equal(missing.url, "/not-found");
  assert.deepEqual(missing.rendered, ["-shell", "-shell-not-found"]);
  assert.deepEqual(
    missing.handled.map((entry) => entry.restore),
    ["/recover/42", null],
  );
  assert.deepEqual(missing.memory, {});
  assert.equal(missingAgain.starts, 2);
  assert.deepEqual(
    missingAgain.handled.map((entry) => entry.restore),
    [null],
  );

  // Two owners restored in one redirect: the retry forgets both.
  const twoOwners = await enter("/recover", {
    memory: { density: "compact", "recover.size": "99" },
  });

  remembered.twoOwners = twoOwners;
  assert.equal(twoOwners.url, "/recover");
  assert.equal(twoOwners.starts, 3);
  assert.deepEqual(summary(twoOwners.handled[0].forgot).ops.sort(), [
    "forget density",
    "forget recover.size",
  ]);
  assert.deepEqual(twoOwners.memory, {});

  // An explicit value restores nothing, so the handler gets no restore and the value stays.
  const explicit = await enter("/recover?size=99", { memory: { "recover.size": "50" } });

  remembered.explicit = explicit;
  assert.equal(explicit.starts, 2);
  assert.deepEqual(
    explicit.handled.map((entry) => entry.restore),
    [null],
  );
  assert.deepEqual(explicit.memory, { "recover.size": "50" });

  // Commits: a value is written, the fallback and an invalid value are forgotten, a refused
  // navigation writes nothing, and a navigation started from a NavigationEnd ends at its value.
  const commits = {};

  for (const url of ["/recover?size=30", "/recover?size=20", "/recover?size=abc"]) {
    commits[url] = summary((await enter(url, { memory: { "recover.size": "50" } })).ops).ops;
  }

  commits.refused = summary((await enter("/denied", { memory: { "recover.size": "50" } })).ops).ops;
  await reset(tab, {});
  await tab.evaluate(async () => {
    window.remember.reentrant = "/recover?size=40";
    await window.remember.go("/recover?size=30");
  });
  await tab.waitForFunction(() => window.remember.router.url === "/recover?size=40");
  commits.reentrant = {
    ops: summary(await tab.evaluate(() => window.remember.ops)).ops,
    memory: await tab.evaluate(() => Object.fromEntries(window.remember.memory)),
  };
  remembered.commits = commits;
  assert.deepEqual(commits["/recover?size=30"], [
    "read density",
    "forget density",
    "write recover.size=30",
  ]);
  assert.deepEqual(commits["/recover?size=20"], [
    "read density",
    "forget density",
    "forget recover.size",
  ]);
  assert.deepEqual(commits["/recover?size=abc"], [
    "read density",
    "forget density",
    "forget recover.size",
  ]);
  assert.deepEqual(commits.refused, []);
  assert.deepEqual(commits.reentrant.memory, { "recover.size": "40" });

  // Stored text holding an unpaired surrogate, which no URL can carry, reads like malformed
  // percent-encoding: only its key is forgotten, the valid sibling still restores in the same
  // redirect, and the navigation commits (SPEC §7 "Remembered search keys", Text). Each run seeds
  // `density` (a stringParam on the +density owner) and `recover.size` from code units inside the
  // page, enters /recover from /outside, leaves and comes back. A stuck navigation is reported as
  // unsettled instead of hanging the suite.
  async function enterStored(url, stored) {
    await reset(tab, {});

    return tab.evaluate(
      async ([target, seed]) => {
        const proof = window.remember;
        const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
        const shown = (text) =>
          text.replace(lone, (unit) => `\\u${unit.charCodeAt(0).toString(16)}`);
        const memory = () =>
          Object.fromEntries([...proof.memory].map(([id, text]) => [id, shown(text)]));
        const visit = async (next) => {
          const before = proof.router.url;

          proof.ops = [];
          proof.events = [];
          proof.reported = [];

          const result = await Promise.race([
            proof.go(next),
            new Promise((resolve) => setTimeout(() => resolve("unsettled after 3000ms"), 3000)),
          ]);
          // The page renders after the navigation's promise settles.
          await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

          const parsed = proof.router.parseUrl(proof.router.url);

          return {
            before,
            result,
            url: proof.router.url,
            location: location.pathname + location.search + location.hash,
            query: parsed.queryParams,
            fragment: parsed.fragment,
            starts: proof.events
              .filter((event) => event.type === "NavigationStart")
              .map((event) => event.url),
            outcomes: proof.events
              .filter((event) => /^Navigation(End|Cancel|Error|Skipped)$/.test(event.type))
              .map((event) => event.type),
            ops: proof.ops.map(
              (entry) =>
                `${entry.op} ${entry.id}${entry.text === undefined ? "" : `=${shown(entry.text)}`}`,
            ),
            memory: memory(),
            rendered: [...document.querySelectorAll("p[id]")].map((node) => node.id),
            reported: [...proof.reported],
          };
        };

        proof.memory = new Map(
          Object.entries(seed).map(([id, units]) => [id, String.fromCharCode(...units)]),
        );

        const seeded = memory();
        const entry = await visit(target);
        const away = await visit("/outside");
        const back = await visit("/recover");

        return { seeded, entry, away, back };
      },
      [url, stored],
    );
  }

  const units = (text) => Array.from({ length: text.length }, (_, index) => text.charCodeAt(index));
  const unicode = {};

  for (const [label, density] of [
    ["lone high surrogate", "\uD800"],
    ["lone low surrogate inside text", "x\uDC00"],
    ["two high surrogates", "\uD800\uD800"],
    ["escaped surrogate", "%ED%A0%80"],
  ]) {
    unicode[label] = await enterStored("/recover?untouched=1#top", {
      density: units(density),
      "recover.size": units("50"),
    });
  }

  unicode["valid pair"] = await enterStored("/recover?untouched=1#top", {
    density: units("\uD800\uDC00"),
    "recover.size": units("50"),
  });
  unicode["lone surrogate alone"] = await enterStored("/recover?untouched=1#top", {
    density: units("\uD800"),
  });
  unicode["explicit value beside a lone surrogate"] = await enterStored("/recover?density=ok", {
    density: units("\uD800"),
    "recover.size": units("50"),
  });
  remembered.unicode = unicode;

  for (const label of [
    "lone high surrogate",
    "lone low surrogate inside text",
    "two high surrogates",
    "escaped surrogate",
  ]) {
    const { entry, away, back } = unicode[label];

    // Before: the app is at /outside. Through: the original attempt, then the restore's redirect
    // with the valid size only, committed with the unrelated query and fragment kept.
    assert.equal(entry.before, "/outside", label);
    assert.equal(entry.result, true, label);
    assert.deepEqual(
      entry.starts,
      ["/recover?untouched=1#top", "/recover?untouched=1&size=50#top"],
      label,
    );
    assert.deepEqual(entry.outcomes, ["NavigationCancel", "NavigationEnd"], label);
    assert.equal(entry.url, "/recover?untouched=1&size=50#top", label);
    assert.equal(entry.location, entry.url, label);
    assert.deepEqual(entry.query, { untouched: "1", size: "50" }, label);
    assert.equal(entry.fragment, "top", label);
    assert.ok(entry.rendered.includes("-shell-density-recover"), label);
    // The damaged id is forgotten before the redirect; the sibling is read and later written.
    assert.deepEqual(
      entry.ops.slice(0, 3),
      ["read density", "forget density", "read recover.size"],
      label,
    );
    assert.ok(entry.ops.includes("write recover.size=50"), label);
    assert.deepEqual(entry.memory, { "recover.size": "50" }, label);
    assert.deepEqual(entry.reported, [], label);
    // Repeated: the next entry restores the kept size alone.
    assert.equal(away.url, "/outside", label);
    assert.equal(back.result, true, label);
    assert.equal(back.url, "/recover?size=50", label);
    assert.deepEqual(back.memory, { "recover.size": "50" }, label);
  }

  // A valid pair beside it restores both keys in one redirect; the commit stores the pair's UTF-8.
  const pair = unicode["valid pair"].entry;

  assert.equal(pair.result, true);
  assert.equal(pair.starts.length, 2);
  assert.deepEqual(pair.query, { untouched: "1", density: "\uD800\uDC00", size: "50" });
  assert.equal(pair.fragment, "top");
  assert.deepEqual(pair.ops.slice(0, 2), ["read density", "read recover.size"]);
  assert.deepEqual(pair.memory, { density: "%F0%90%80%80", "recover.size": "50" });
  assert.deepEqual(unicode["valid pair"].back.query, { density: "\uD800\uDC00", size: "50" });

  // With nothing valid left to restore, the requested URL proceeds as it was.
  const alone = unicode["lone surrogate alone"].entry;

  assert.equal(alone.result, true);
  assert.deepEqual(alone.starts, ["/recover?untouched=1#top"]);
  assert.equal(alone.url, "/recover?untouched=1#top");
  assert.deepEqual(alone.memory, {});

  // An explicit value wins: the damaged id isn't read, the size restores, the commit overwrites.
  const explicitValue = unicode["explicit value beside a lone surrogate"].entry;

  assert.equal(explicitValue.result, true);
  assert.deepEqual(explicitValue.query, { density: "ok", size: "50" });
  assert.equal(explicitValue.ops[0], "read recover.size");
  assert.deepEqual(explicitValue.memory, { density: "ok", "recover.size": "50" });

  // A storage adapter whose read throws fails the restoring navigation.
  await reset(tab, { memory: { "orders.pageSize": "50" } });

  const thrown = await tab.evaluate(async () => {
    window.remember.storageMode = "throw-read";

    return window.remember.go("/orders");
  });

  remembered.thrown = thrown;
  assert.equal(thrown, "error: storage read failed");

  // A read that throws after an earlier key's value was collected: the navigation fails, and
  // the collected value, never applied, is kept.
  await reset(tab, { memory: { density: "d", "recover.size": "30" } });

  const partial = await tab.evaluate(async () => {
    const proof = window.remember;

    proof.storageMode = "throw-read:recover.size";

    return {
      result: await proof.go("/recover"),
      ops: proof.ops.map((entry) => `${entry.op} ${entry.id}`),
      memory: Object.fromEntries(proof.memory),
    };
  });

  remembered.partial = partial;
  assert.deepEqual(partial, {
    result: "error: storage read failed",
    ops: ["read density", "read recover.size"],
    memory: { density: "d", "recover.size": "30" },
  });

  // After the handler's recovery, a redirect into another owner restores nothing there: the
  // retry reads no stored value, and the bare URL's commit forgets it as any commit does.
  const hopped = await enter("/recover", {
    memory: { "recover.size": "99", "orders.pageSize": "50" },
    controls: { hop: "orders" },
  });

  remembered.hopped = hopped;
  assert.equal(hopped.result, true);
  assert.equal(hopped.url, "/orders");
  assert.deepEqual(
    hopped.ops.filter((entry) => entry.op === "read").map((entry) => entry.id),
    ["density", "recover.size"],
  );
  assert.deepEqual(hopped.memory, {});

  // A write that throws at a commit reaches Angular's ErrorHandler; the navigation succeeds
  // and the other keys are still written.
  await reset(tab, {});

  const failedWrite = await tab.evaluate(async () => {
    const proof = window.remember;

    proof.storageMode = "throw-write:density";

    return {
      result: await proof.go("/recover?density=d&size=30"),
      ops: proof.ops.map((entry) => `${entry.op} ${entry.id}`),
      memory: Object.fromEntries(proof.memory),
      reported: proof.reported,
    };
  });

  remembered.failedWrite = failedWrite;
  assert.deepEqual(failedWrite, {
    result: true,
    ops: ["write density", "write recover.size"],
    memory: { "recover.size": "30" },
    reported: ["storage write failed: density"],
  });

  // A codec that can't write a committed value back (SPEC §7 "Commit"): the error reaches
  // Angular's ErrorHandler once, as thrown, the id keeps its previous text, and the other keys are
  // still written or forgotten. `fragile`'s stringify throws for "throw", returns a number for
  // "number" and an unpaired surrogate for "lone"; its key comes before the size.
  const fragileVisit = (url) =>
    tab.evaluate(async (target) => {
      const proof = window.remember;
      const ops = proof.ops.length;
      const reported = proof.reported.length;
      const result = await proof.go(target);

      return {
        result,
        url: proof.router.url,
        ops: proof.ops.slice(ops).map((entry) => {
          let text = `${entry.op} ${entry.id}`;

          if (entry.text !== undefined) {
            text += `=${entry.text}`;
          }

          return text;
        }),
        reported: proof.reported.slice(reported),
        memory: Object.fromEntries(proof.memory),
      };
    }, url);

  // A throw beside a written sibling; the next visit restores the kept text and the new size.
  await reset(tab, { memory: { "fragile.mode": "old" } });

  const failedPreparation = {
    commit: await fragileVisit("/fragile?mode=throw&size=50"),
    away: await fragileVisit("/outside"),
    back: await fragileVisit("/fragile"),
  };

  remembered.failedPreparation = failedPreparation;
  assert.deepEqual(failedPreparation, {
    commit: {
      result: true,
      url: "/fragile?mode=throw&size=50",
      ops: ["write fragile.size=50"],
      reported: ["fragile stringify: throw"],
      memory: { "fragile.mode": "old", "fragile.size": "50" },
    },
    away: {
      result: true,
      url: "/outside",
      ops: [],
      reported: [],
      memory: { "fragile.mode": "old", "fragile.size": "50" },
    },
    back: {
      result: true,
      url: "/fragile?mode=old&size=50",
      ops: [
        "read fragile.mode",
        "read fragile.size",
        "write fragile.mode=old",
        "write fragile.size=50",
      ],
      reported: [],
      memory: { "fragile.mode": "old", "fragile.size": "50" },
    },
  });

  // A stringify that returns a number is a TypeError, reported while the fallback size forgets
  // its sibling; an unpaired surrogate is encodeURIComponent's URIError.
  await reset(tab, { memory: { "fragile.mode": "old", "fragile.size": "50" } });

  const nonString = await fragileVisit("/fragile?mode=number&size=20");

  await reset(tab, { memory: { "fragile.mode": "old" } });

  const loneSurrogate = await fragileVisit("/fragile?mode=lone&size=30");

  remembered.nonString = nonString;
  remembered.loneSurrogate = loneSurrogate;
  assert.deepEqual(nonString, {
    result: true,
    url: "/fragile?mode=number&size=20",
    ops: ["forget fragile.size"],
    reported: ["Codec stringify must return a string"],
    memory: { "fragile.mode": "old" },
  });
  assert.deepEqual(loneSurrogate, {
    result: true,
    url: "/fragile?mode=lone&size=30",
    ops: ["write fragile.size=30"],
    reported: ["URI malformed"],
    memory: { "fragile.mode": "old", "fragile.size": "30" },
  });

  // A stored value the codec can't write back is restored and kept, so every entry that
  // restores it reports it again; the sibling is still written.
  await reset(tab, { memory: { "fragile.mode": "throw", "fragile.size": "30" } });

  const staleEntry = {
    first: await fragileVisit("/fragile"),
    away: await fragileVisit("/outside"),
    again: await fragileVisit("/fragile"),
  };
  const staleRestore = {
    result: true,
    url: "/fragile?mode=throw&size=30",
    ops: ["read fragile.mode", "read fragile.size", "write fragile.size=30"],
    reported: ["fragile stringify: throw"],
    memory: { "fragile.mode": "throw", "fragile.size": "30" },
  };

  remembered.staleEntry = staleEntry;
  assert.deepEqual(staleEntry, {
    first: staleRestore,
    away: {
      result: true,
      url: "/outside",
      ops: [],
      reported: [],
      memory: { "fragile.mode": "throw", "fragile.size": "30" },
    },
    again: staleRestore,
  });

  // One real retry: the restored size's data is gone, the handler forgets it and retries the
  // original URL, whose commit reports the mode once, keeps its text and forgets the size.
  await reset(tab, { memory: { "fragile.mode": "old", "fragile.size": "99" } });

  const retriedPreparation = await fragileVisit("/fragile?mode=throw");
  const retryHandled = await tab.evaluate(() => window.remember.handled);

  remembered.retriedPreparation = { ...retriedPreparation, handled: retryHandled };
  assert.deepEqual(retriedPreparation, {
    result: true,
    url: "/fragile?mode=throw",
    ops: ["read fragile.size", "forget fragile.size", "forget fragile.size"],
    reported: ["fragile stringify: throw"],
    memory: { "fragile.mode": "old" },
  });
  assert.equal(retryHandled.length, 1);
  assert.equal(retryHandled[0].restore, "/fragile?mode=throw");
  assert.deepEqual(
    retryHandled[0].forgot.map((entry) => `${entry.op} ${entry.id}`),
    ["forget fragile.size"],
  );
  assert.equal(retryHandled[0].after, true);

  // Two keys of one chain under one id: the lazily loaded child's destination fails the entering
  // navigation before any guard or storage operation.
  const duplicate = await enter("/dup/child", { memory: { "dup.id": "1" } });

  remembered.duplicate = duplicate;
  assert.equal(
    duplicate.result,
    'error: Remembered search id "dup.id" is used by two and by one, inherited from "/dup"',
  );
  assert.deepEqual(duplicate.ops, []);
  assert.deepEqual(errors, []);
  await close();

  // Without provideSearchStorage(): the navigation fails once every guard accepted, a refusing
  // guard still wins, routes without a remembered key work, and the hook returns undefined.
  const bare = await openRemembered(rememberedBrowser, rememberedHost.base, {
    storageKind: "none",
  });
  const missingProvider = await bare.tab.evaluate(async () => {
    const proof = window.remember;

    proof.calls = [];

    const failed = await proof.go("/orders");
    const guards = proof.calls.map(([label]) => label);

    proof.controls = { owner: "false" };

    const refused = await proof.go("/orders");

    proof.controls = {};

    return {
      failed,
      guards,
      refused,
      plain: await proof.go("/not-found"),
      hook: proof.restore() ?? null,
    };
  });

  remembered.missingProvider = missingProvider;
  assert.deepEqual(missingProvider, {
    failed: "error: Remembered search keys need provideSearchStorage(): orders.pageSize",
    guards: ["guard:owner", "guard:child", "guard:leaf"],
    refused: false,
    plain: true,
    hook: null,
  });
  await bare.close();

  // Storage the browser blocks reads nothing and keeps nothing; navigation works.
  const blocked = await openRemembered(rememberedBrowser, rememberedHost.base, {
    storageKind: "local",
    init: () => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    },
  });
  const blockedSeen = await blocked.tab.evaluate(async () => ({
    explicit: await window.remember.go("/orders?pageSize=50"),
    outside: await window.remember.go("/outside"),
    entry: await window.remember.go("/orders"),
    url: window.remember.router.url,
  }));

  remembered.blocked = { ...blockedSeen, errors: blocked.errors };
  assert.deepEqual(remembered.blocked, {
    explicit: true,
    outside: true,
    entry: true,
    url: "/orders",
    errors: [],
  });
  await blocked.close();

  // Fresh tabs whose built-in localStorage holds an unpaired surrogate beside a valid size, seeded
  // once per tab. `first` and `bareEntry` are each a tab's first navigation and restore from storage
  // alone: the page renders the restored size and the damaged entry is gone. `reloaded` is a real
  // reload of the first tab: a new document (the marker set before it is gone) over the same
  // storage, not reseeded, whose address already carries the size, so it shows the repair survives
  // a reload rather than restoring again.
  const coldTabs = [];
  const coldErrors = [];
  const openCold = async () => {
    const context = await rememberedBrowser.newContext({ colorScheme: "dark" });
    const tab = await context.newPage();

    coldTabs.push(context);
    tab.on("pageerror", (error) => coldErrors.push(String(error)));
    await tab.addInitScript(() => {
      window.storageKind = "local";

      if (sessionStorage.getItem("seeds") === null) {
        sessionStorage.setItem("seeds", "1");
        localStorage.setItem("search:density", String.fromCharCode(0xd800));
        localStorage.setItem("search:recover.size", "50");
      }
    });

    return tab;
  };
  const settled = async (tab) => {
    await tab
      .waitForFunction(() => document.querySelector("#-shell-density-recover") !== null, null, {
        timeout: 5000,
      })
      .catch(() => undefined);

    return tab.evaluate(() => {
      const stored = localStorage.getItem("search:density");

      return {
        url: window.remember?.router?.url ?? null,
        location: location.pathname + location.search + location.hash,
        rendered: [...document.querySelectorAll("p[id]")].map((node) => node.id),
        density:
          stored === null
            ? null
            : Array.from({ length: stored.length }, (_, index) => stored.charCodeAt(index)),
        size: localStorage.getItem("search:recover.size"),
        seeds: sessionStorage.getItem("seeds"),
        marker: window.coldMarker ?? null,
      };
    });
  };

  try {
    const coldTab = await openCold();

    await coldTab.goto(`${rememberedHost.base}/recover?untouched=1#top`);

    const first = await settled(coldTab);

    await coldTab.evaluate(() => {
      window.coldMarker = "before the reload";
    });
    await coldTab.reload();

    const reloaded = await settled(coldTab);
    const bareTab = await openCold();

    await bareTab.goto(`${rememberedHost.base}/recover`);

    const bareEntry = await settled(bareTab);
    const restored = {
      rendered: ["-shell", "-shell-density", "-shell-density-recover"],
      density: null,
      size: "50",
      seeds: "1",
      marker: null,
    };

    remembered.unicodeCold = { first, reloaded, bareEntry, errors: coldErrors };
    assert.deepEqual(remembered.unicodeCold, {
      first: {
        url: "/recover?untouched=1&size=50#top",
        location: "/recover?untouched=1&size=50#top",
        ...restored,
      },
      reloaded: {
        url: "/recover?untouched=1&size=50#top",
        location: "/recover?untouched=1&size=50#top",
        ...restored,
      },
      bareEntry: { url: "/recover?size=50", location: "/recover?size=50", ...restored },
      errors: [],
    });
  } finally {
    await Promise.all(coldTabs.map((context) => context.close()));
  }
} finally {
  await writeFile(join(evidence, "remembered.json"), JSON.stringify(remembered, null, 2));
  await rememberedBrowser.close();
  await rememberedHost.close();
}

console.log(
  "Native lifecycle/signals/ancestry/own-data/inherited-data/iframe-Promise/redirect/thenable/matching/route-copy/extension-handle/remembered-search proof passed",
);
