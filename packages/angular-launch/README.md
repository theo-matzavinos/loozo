# @loozo/angular-launch

Typed server functions for Angular applications built with [`@loozo/angular-router`](../angular-router/README.md). A route declares its server behavior on its own `route.ts`: a context stage, middleware and queries, mutations, streams and channels. The route's pages and resolvers call them through a fully typed client on the route's handle.

Calls go through Angular's `HttpClient`. In the browser they're ordinary HTTP requests. During server rendering they run in-process in the current request's scope, and hydration reuses their responses through Angular's transfer cache. Errors you declare on a procedure come back typed on the client.

Use it when you want typed reads and writes between an Angular SSR app and its own server, without maintaining a separate API layer.

**Status:** pre-1.0: breaking changes come only in minor releases (see [Versions](#versions)). MIT license. It currently covers queries, mutations, streams (over server-sent events), channels (over websockets, on Node), middleware, declared errors and redirect and not-found outcomes, with optional [TanStack Query](tanstack-query/README.md) options and keys, and Angular builders that generate before `ng build` and while `ng serve` runs. There are no server-side storage adapters; remembered search keys use browser cookies through [`searchCookies()`](#remembered-search-keys). Optimistic updates and invalidation come from TanStack Query through the integration.

## Requirements

- Angular 22 with SSR: `@angular/core`, `@angular/common` and `@angular/router` `^22.0.0` and `rxjs` `^7.8.2` (the peer dependencies), plus `@angular/ssr` and `@angular/platform-server` as in the example. Supports Angular 22.3, patches included; tested with Angular 22.3.0.
- A standalone application, bootstrapped with `bootstrapApplication`. An NgModule application converts first with `ng generate @angular/core:standalone-migration`; Launch's setup and `finishLaunchRendering` don't cover `bootstrapModule`.
- `@angular/build` `~22.3.0`, for the builders. The range is narrow on purpose: the application builder's options schema is Angular's own at the version Launch was built against, so an option added in a later Angular minor is rejected until Launch is rebuilt against that minor. Launch follows the router's [Angular version policy](../angular-router/README.md#angular-versions) and releases in lockstep with it.
- `@loozo/angular-router` at exactly the version Launch pins in its `peerDependencies`, as a dependency of your app. Launch generation writes the router's files too, through an internal router entry point, so the two must match; the exact peer dependency enforces that.
- TypeScript 6 with strict checking. Generation rejects a tsconfig where any of `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, `strictBuiltinIteratorReturn`, `noImplicitThis` or `useUnknownInCatchVariables` is off, or where `noCheck` is on. `"strict": true` is enough unless a flag is explicitly turned off, including in an extended config. Generation never edits your tsconfig.
- A `package.json` with a `name` in the workspace root, the directory with `angular.json`. The name is part of the generated app identity.
- Optionally, `@tanstack/angular-query` `^5.0.0` for the [TanStack Query integration](tanstack-query/README.md) (supported as tested, with 5.108.4), and `@angular/localize` for [translated URLs](#translated-urls).

Install both packages:

```sh
pnpm add @loozo/angular-launch @loozo/angular-router@0.2.2
```

Or run `ng add @loozo/angular-launch`, which also declares the router and sets your application up (see [With `ng add`](#with-ng-add)).

## Versions

From 1.0.0, releases follow [semantic versioning](https://semver.org) over the contract in [`SPEC.md`](SPEC.md): the entry points and their types, the builder names and options, the generated file names and what they export, and the behavior it specifies. Its [Stability](SPEC.md#stability) section lists what's public and what isn't. Before 1.0.0, releases are numbered `0.MINOR.PATCH`: a patch doesn't break the contract and a minor may.

- A patch (1.0.0 → 1.0.1) fixes bugs or improves the docs.
- A minor (1.0.x → 1.1.0) adds something without breaking the contract, such as an export, an option or a procedure option. A move to a new Angular minor is a minor too.
- A major (1.x → 2.0.0) breaks the contract. A move to a new Angular major, or to a new major of the optional `@tanstack/angular-query`, is a major too.
- Error and log messages explain a failure; their wording may improve in any release. When and how something fails is part of the contract, other than which requests the wire format admits. So are the codes, statuses and messages of `frameworkFailures` and of the errors you declare.
- Generated files aren't part of the contract byte for byte, only their names, locations and what your code uses from them, so any release, a patch included, may change their contents, and a release supports only the generated files it writes itself. Launch's generation writes the router's files too, so after upgrading, run `ng build` (or `ng serve`) once and commit what it regenerates. Until you do, if the release changed them, the check (`ng run my-app:build:check`) fails and says to regenerate, and `ng test` and your editor read the old ones, which the new release doesn't support. A formatter or linter that reformats them fails the check too; see the router's [Formatters and linters](../angular-router/README.md#formatters-and-linters).
- The wire format between client and server isn't part of the contract, and neither are `@loozo/angular-launch/_server`, `/_source-text` and `/_redirects`, which only generated code imports. Deploy the browser and server builds of one release together.

Launch supports the Angular minor of the router it pins: see the router's [Angular versions](../angular-router/README.md#angular-versions), whose policy Launch follows. From 1.0.0, a Launch release for a new Angular minor is a Launch minor, and one for a new Angular major is a Launch major.

### The router pin

Launch pins `@loozo/angular-router` exactly and releases in lockstep with it: every router release is followed by a Launch release that pins it. Since you upgrade the two together, the Launch release is at least the level of the router's: from 1.0.0, a router patch brings a Launch patch, a router minor a Launch minor, and a router major a Launch major. Launch's own changes since its last release can raise that, such as a Launch major that pins a router patch. While Launch is on `0.x`, a router minor or major brings a Launch minor. Upgrade the two together, the router to the version Launch's `peerDependencies` names.

Each release's breaking changes, features and fixes are listed in its [GitHub release](https://github.com/theo-matzavinos/loozo/releases?q=angular-launch&expanded=true).

## How it fits together

```text
src/
└── routes/
    ├── route.ts                 defineRoute("").context(…): the per-request context
    └── +authenticated/
        ├── route.ts             a pathless route: .context(signedIn).remote(… session …)
        └── todos/
            ├── route.ts         defineRoute("todos").remote(… todos …).resolve(…)
            ├── page.ts          injectRoute().remote.todos.list()
            ├── destination.generated.ts  generated by the router: URL facts for links and createUrl
            └── route.generated.ts  generated: the browser copy, Remote and Context, injectRoute()
generated/
├── routes.generated.ts          router: routes for provideRouter, injectActiveRoute()
├── server.generated.ts          createRequestScope, handleRequest, handleUpgrade
└── ssr.generated.ts             provideLaunchServer, finishLaunchRendering
```

Import `defineRoute` from `@loozo/angular-launch` in each `route.ts` except an [Effect root](#effect-4). It's the router's `defineRoute` with three more steps offered first, `.context()`, `.use()` and `.remote()`, each at most once and in that order, before the router's own steps. All three run only on the server: the router writes each route's browser copy, `route.generated.ts`, without them, and Launch adds the route's procedure metadata, its `Remote` and `Context` types and `remote` on its `injectRoute()` handle. `server.generated.ts` imports the routes themselves, so the server runs the steps.

A route sees its own namespaces and its ancestors'. App code, server code included, imports a route's `destination` or its `route.generated.ts`, never its `route.ts`.

## Setup

The [todos example](../../examples/angular-launch/) is a complete app, and the snippets below are simplified from it. `db` and `sessions` stand for your own server-only modules: the example uses a test cookie instead of sessions, and its in-memory `db.todos.listForUser` also takes a test-only delay flag.

### With `ng add`

```sh
ng add @angular/ssr          # unless the app already renders on the server
ng add @loozo/angular-launch
```

With npm, an app that already declares `@loozo/angular-router` at another version can't install Launch: npm refuses Launch's exact router peer with `ERESOLVE` before `ng add` can change the declaration, and nothing changes. Set the router to Launch's pin first, then run `ng add`:

```sh
npm install --save-exact @loozo/angular-router@0.2.2
```

`ng add` installs Launch and writes [step 3](#3-generate) into an Angular 22.3 application that renders on the server: it switches `build` and `serve` to Launch's builders and sets the generation options, with `tsconfig` set to your app tsconfig, adds the `check` configuration, adds the generated files to your app tsconfig's own `include`, and adds `**/*.generated.ts` to the workspace's `.prettierignore`. It also declares `@loozo/angular-router` at the version Launch pins in your `package.json`, in `devDependencies` if it's already there and in `dependencies` otherwise, and installs it. It converts an application the router's `ng add` set up, keeping its generation tsconfig, directories and `ci` configuration. Options you already set stay as they are, nothing under your source root is written, and running it again on an application it set up changes nothing. Name the application with `--project` when the workspace has more than one.

It then prints the steps left to you, [1](#1-declare-the-context-on-the-root-route), [2](#2-declare-procedures-on-a-route) and [4](#4-wire-the-browser-and-server-apps) below, with your project's paths and its check command. If the router's install fails, run your package manager's install again: `ng add` has already declared it, so a second `ng add` installs nothing. If that install fails because the lockfile is frozen, as pnpm and Yarn 2+ keep it in CI, let it update the lockfile with `pnpm install --no-frozen-lockfile` or `yarn install --no-immutable`. An override that forces another router version can win over the declaration: pnpm's `overrides` and Yarn's `resolutions` install the forced version and report success, while npm's `overrides` fails the install with `EOVERRIDE` because it conflicts with the direct dependency. Keep any such override at Launch's pin, and check what installed with `npm ls @loozo/angular-router` or `pnpm why @loozo/angular-router`.

It leaves an existing `**/*.generated.ts` line in `.prettierignore` where it is: if a later `!` line re-includes generated files, keep the ignore line after it.

`ng add` refuses, naming the fix, when it can't set the application up safely; the CLI has installed Launch by then, and `ng add` itself has changed nothing. Fix what it names and run `ng add @loozo/angular-launch --project <name>` again, or follow step 3 by hand. It refuses what the router's [`ng add`](../angular-router/README.md#with-ng-add) refuses, with `check` in place of `ci` and Launch's builder options in place of the router's, except for the router's own `tsconfig.routes.json` checks and its refusal of a Launch app, and it also refuses when:

- `build.options` lacks a `server` or `ssr.entry` path (run `ng add @angular/ssr` first; on the router's or Launch's builders, restore them or switch back to Angular's own builders for that, since Angular's SSR schematic doesn't recognize theirs), or its `outputMode` isn't `"server"`;
- the build sets `autoDefineRoutes`, a router option Launch's builder doesn't take;
- the workspace's `package.json` has no `name`;
- `package.json` declares the router in both `dependencies` and `devDependencies`, in `optionalDependencies` (npm lets that override the exact pin), or in `peerDependencies` at another version than Launch pins.

The router's README lists [the limits](../angular-router/README.md#with-ng-add) of the path checks the two share.

### 1. Declare the context on the root route

The root route's `.context()` stage builds the context every procedure below it starts from:

```ts
// src/routes/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { db } from "../database.server";
import { sessions } from "../sessions.server";

export default defineRoute("", {}).context(async ({ request }) => ({
  db,
  user: await sessions.authenticate(request),
}));
```

A stage runs at most once per request scope, and only when a call needs it: a page render that makes no RPC runs none. Keep per-request state in the context rather than in module-level variables.

### 2. Declare procedures on a route

```ts
// src/routes/+authenticated/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { redirect } from "@loozo/angular-launch/server";
import { destination as signIn } from "../sign-in/destination.generated";
import parent from "../route";

export default defineRoute("", { parent })
  .context(({ context }) => {
    if (context.user === null) {
      throw redirect(signIn, {});
    }

    return { ...context, user: context.user }; // `User | null` above, `User` below
  })
  .remote(({ query }) => ({
    session: { current: query({ handler: ({ context }) => ({ user: context.user.id }) }) },
  }));
```

```ts
// src/routes/+authenticated/todos/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { idSchema, titleSchema } from "../../../todo-input.server";
import parent from "../route";

export default defineRoute("todos", { parent })
  .remote(({ query, mutation }) => ({
    todos: {
      list: query({
        handler: ({ context }) => context.db.todos.listForUser(context.user.id),
      }),
      add: mutation({
        input: titleSchema,
        handler: ({ input, context }) => context.db.todos.addForUser(context.user.id, input.title),
      }),
    },
  }))
  .resolve({ todos: ({ remote }) => remote.todos.list() });
```

The `+authenticated` stage narrows `context.user` for every procedure at or below it, and its redirect refuses them for a signed-out caller. The `todos` route's resolver calls its own procedure through `remote`; see [Calling RPCs](#calling-rpcs).

### 3. Generate

Generation runs inside two Angular builders that replace your project's `build` and `serve` builders. Both run Angular's official builders (`@angular/build:application` and `@angular/build:dev-server`) after generating, so everything else about your build stays the same. Use them instead of the router's builders, which don't accept Launch files. [`ng add`](#with-ng-add) writes this step; by hand, in `angular.json`:

```json
"build": {
  "builder": "@loozo/angular-launch:application",
  "options": {
    "tsconfig": "tsconfig.app.json",
    "scanDirectories": ["src/routes"],
    "outDirectory": "generated",
    "browser": "src/main.ts",
    "server": "src/main.server.ts",
    "ssr": { "entry": "src/server.ts" },
    "outputMode": "server",
    "tsConfig": "tsconfig.app.json"
  },
  "configurations": { "check": { "check": true } }
},
"serve": {
  "builder": "@loozo/angular-launch:serve",
  "options": { "buildTarget": "my-app:build" }
}
```

`ng build` and `ng serve` then generate first, and `ng serve` regenerates as you edit. `ng run my-app:build:check` verifies the generated files without writing them, then runs the build as usual, for CI. When your build has a `defaultConfiguration`, name it before `check`, as in `ng run my-app:build:production,check`: `check` sits over the options alone, so without it CI generates from different options than `ng build`, such as a `translateSegments` or `localize` set only in `production`, and reports the files `ng build` wrote as drift. `tsconfig` is the TypeScript config generation reads; `tsConfig` is Angular's own compilation config. They can be the same file.

Include the generated files in your app tsconfig: `"include": ["src/**/*.ts", "generated/**/*.ts"]`. Leave them out of your formatter and linter, as the router's [Formatters and linters](../angular-router/README.md#formatters-and-linters) describes. See [Builders](#builders) for the builder options and [Generation](#generation) for what gets written.

### 4. Wire the browser and server apps

The browser config is ordinary Angular:

```ts
// src/config.ts
import { provideHttpClient } from "@angular/common/http";
import { provideClientHydration } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import type { ApplicationConfig } from "@angular/core";
import { routes } from "../generated/routes.generated";

export const config: ApplicationConfig = {
  providers: [provideHttpClient(), provideClientHydration(), provideRouter(routes)],
};
```

The root component's template needs a `<router-outlet />`, and a standalone root component also needs `RouterOutlet` from `@angular/router` in its imports. An app created with `--routing=false` has neither, and without them it renders no page.

To have pages follow a procedure's [`redirect()` and `notFound()`](#redirects-and-not-found), add [`rpcNavigationErrors`](#navigating-on-outcomes) to `provideRouter`. With [translated URLs](#translated-urls), add `provideRedirectTranslation()` here too.

The server config adds the generated `provideLaunchServer()`, after `provideHttpClient()`:

```ts
// src/config.server.ts
import { mergeApplicationConfig } from "@angular/core";
import { provideServerRendering, withRoutes } from "@angular/ssr";
import { provideLaunchServer } from "../generated/ssr.generated";
import { config } from "./config";
import { rendering } from "./rendering";

export const serverConfig = mergeApplicationConfig(config, {
  providers: [provideServerRendering(withRoutes(rendering)), provideLaunchServer()],
});
```

Render pages on each request, so procedures run with the visitor's request:

```ts
// src/rendering.ts
import { RenderMode, type ServerRoute } from "@angular/ssr";

export const rendering: ServerRoute[] = [{ path: "**", renderMode: RenderMode.Server }];
```

`ng add @angular/ssr` writes these routes as `serverRoutes` in `src/app/app.routes.server.ts`, with a `"**"` route set to `RenderMode.Prerender`. Set `RenderMode.Server` on every server route that matches a page whose procedures read the request: a prerendered page runs its procedures once, at build time, and serves that result to every visitor. Changing the wildcard isn't enough when a route names the page itself: with `{ path: "", renderMode: RenderMode.Prerender }` in the list, the home page still prerenders. To prerender pages on purpose, see [Prerendering](#prerendering).

Wrap the server bootstrap in `finishLaunchRendering`. If an RPC fails while Angular prerenders a page, this makes the build fail instead of producing a broken page (see [Prerendering](#prerendering)):

```ts
// src/main.server.ts
import { bootstrapApplication, type BootstrapContext } from "@angular/platform-browser";
import { finishLaunchRendering } from "../generated/ssr.generated";
import { App } from "./app";
import { serverConfig } from "./config.server";

export default async function bootstrap(context: BootstrapContext) {
  const app = await bootstrapApplication(App, serverConfig, context);

  return finishLaunchRendering(app);
}
```

In the server entry, let `handleRequest` answer RPC requests (it returns `null` for anything else), and render pages with a request scope from `createRequestScope`. Give `handleRequest` and Angular the same `allowedHosts` list (see [Hosts](#hosts)), and give the web request a signal that aborts when the client goes away (see [Aborted requests](#aborted-requests)). This is the Express server that Angular's SSR setup generates, with Launch added:

```ts
// src/server.ts
import { join } from "node:path";
import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  createWebRequestFromNodeRequest,
  isMainModule,
  writeResponseToNodeResponse,
} from "@angular/ssr/node";
import { createUpgradeHandler } from "@loozo/angular-launch/node";
import express from "express";
import { createRequestScope, handleRequest, handleUpgrade } from "../generated/server.generated";

const browser = join(import.meta.dirname, "../browser");
// An explicit list stops Angular reading NG_ALLOWED_HOSTS, so read it here.
const allowedHosts = (process.env["NG_ALLOWED_HOSTS"] ?? "localhost").split(",");
const angular = new AngularNodeAppEngine({ allowedHosts });
const app = express();

app.use(express.static(browser, { maxAge: "1y", index: false, redirect: false }));

app.use(async (request, response, next) => {
  try {
    // Angular's helper only aborts while the body is still arriving; abort on a closed response.
    const closed = new AbortController();

    response.once("close", () => {
      if (!response.writableFinished) {
        // Once Angular's helper has cancelled a body it was writing.
        queueMicrotask(() => closed.abort());
      }
    });

    const native = createWebRequestFromNodeRequest(request);
    const web = new Request(native, { signal: AbortSignal.any([native.signal, closed.signal]) });
    const rpc = await handleRequest(web, { allowedHosts });

    if (rpc) {
      // The browser is still uploading the body Launch refused: close, or it waits for the
      // keep-alive timeout to see the 413.
      if (rpc.status === 413) {
        response.setHeader("connection", "close");
      }

      await writeResponseToNodeResponse(rpc, response);

      return;
    }

    const scope = createRequestScope(web); // runs nothing until an RPC needs a stage
    const page = await angular.handle(scope.request, scope);

    if (!page) {
      next();

      return;
    }

    await writeResponseToNodeResponse(page, response);
  } catch (error) {
    // Angular rejects a render whose client left; there's no one to answer.
    if (response.destroyed && error instanceof DOMException && error.name === "AbortError") {
      return;
    }

    next(error);
  }
});

// Channels arrive as websocket upgrades, which Express never sees.
const upgrade = createUpgradeHandler((request) => handleUpgrade(request, { allowedHosts }));

if (isMainModule(import.meta.url)) {
  const port = process.env["PORT"] || 4000;
  const server = app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Listening on http://localhost:${port}`);
  });

  server.on("upgrade", upgrade);
}

export const reqHandler = createNodeRequestHandler(app);
```

Angular's dev server and build use the exported `reqHandler`; `listen` only runs when you start the built server yourself (see [Deploying](#deploying)). The server must serve the `browser` build output itself: Angular's engine doesn't serve script or style files. Express isn't required; see [Other server frameworks](#other-server-frameworks). For endpoints of your own that need the request's user, see [Endpoints outside Launch](#endpoints-outside-launch). The upgrade handler only matters if you define [channels](#channels); `ng serve` uses it too. See [Channels on Node](#channels-on-node).

Launch reads an RPC's body before any stage runs, keeps at most `maxBodyBytes` of it (10 MiB by default; its reader may see the chunk that crosses the cap) and refuses a larger one with `PAYLOAD_TOO_LARGE`; the `connection: close` line above lets the browser see that refusal at once over HTTP/1.1, as we observed with Chromium. Launch sets no limit on time or connections. In production, limit body read time, request targets, concurrent connections and concurrent requests, open streams and channels included, in your host or a proxy in front of this server; a body-parsing middleware such as `express.json()` isn't the place, since it consumes the body `handleRequest` reads. See [Deploying](#deploying) and the [threat model](SPEC.md#threat-model).

Import `server.generated` before any module that reaches a route, as above: with [translated URLs](#translated-urls) that order is required.

Always pass `scope.request` together with `scope`, not your original request. The scope ties the render's stages to the request Angular renders; if they don't match, RPC calls during rendering fail with `INTERNAL` and a server log entry. This catches wiring mistakes only; it doesn't check your authentication.

## Declaring server behavior on routes

A route's server steps come before its router steps, each at most once, in this order:

```ts
defineRoute("todos", { parent })
  .context(stage)                 // derive this route's context from its ancestors'
  .use(...middleware)             // wrap this route's own procedures
  .remote(({ query, mutation, stream, channel }) => ({
    todos: {
      list: query({ input?, use?, errors?, handler }),
      add: mutation({ input?, use?, errors?, handler }),
      watch: stream({ input?, use?, errors?, handler }),
    },
  }))
  .resolve({ … });                // router steps follow, typed with `remote`
```

### Effect 4

If another caller deletes a todo before Alice clicks **Complete**, the store can fail with `TodoMissing`. Map that failure to the procedure's `NOT_FOUND` error. Middleware sees the code and Angular receives the same typed 404 as it would from a thrown declared error.

Install the optional peer with `pnpm add effect@^4.1.5`. Create the runtime in server code. Here the app wraps the database from Setup in an Effect service. The store scopes both operations to the signed-in user.

```ts
// src/services.server.ts
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { db } from "./database.server";

export class TodoMissing {
  constructor(readonly id: string) {}
}

const store = {
  list: (user: string) => Effect.promise(() => db.todos.listForUser(user)),
  complete: (user: string, id: string) =>
    Effect.gen(function* () {
      const todo = yield* Effect.promise(() => db.todos.completeForUser(user, id));
      if (todo === null) {
        return yield* Effect.fail(new TodoMissing(id));
      }
      return todo;
    }),
};

export class Todos extends Context.Service<Todos, typeof store>()("Todos") {}
export const runtime = ManagedRuntime.make(Layer.succeed(Todos, store));
```

Only the root imports `defineRoute` from `/effect`. Bind the runtime once before the root stage. Keep the signed-in check in Setup's `+authenticated` route.

```ts
// src/routes/route.ts
import { defineRoute } from "@loozo/angular-launch/effect";
import { Effect } from "effect";
import { runtime } from "../services.server";
import { sessions } from "../sessions.server";

export default defineRoute("", {})
  .effect(runtime)
  .context(({ request }) =>
    Effect.promise(async () => ({ user: await sessions.authenticate(request) })),
  );
```

Return the program directly from a query or mutation. Launch checks its required services, its success value and its typed failures. A context stage can fail with a Launch outcome. A handler can also fail with one of its own declared errors.

```ts
// src/routes/+authenticated/todos/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { effectMiddleware } from "@loozo/angular-launch/server";
import { Effect } from "effect";
import { Todos } from "../../../services.server";
import { idSchema } from "../../../todo-input.server";
import parent from "../route";

const trace = effectMiddleware(({ next }) =>
  next().pipe(
    Effect.tapError((failure) => {
      if ("code" in failure) {
        return Effect.logWarning(failure.code);
      }
      return Effect.void;
    }),
    Effect.withSpan("todos.rpc"),
  ),
);

export default defineRoute("todos", { parent })
  .use(trace)
  .remote(({ query, mutation }) => ({
    todos: {
      list: query({
        handler: ({ context }) => Effect.flatMap(Todos, (store) => store.list(context.user.id)),
      }),
      complete: mutation({
        input: idSchema,
        errors: { NOT_FOUND: { status: 404, message: "Todo does not exist", data: idSchema } },
        handler: ({ context, input, errors }) =>
          Effect.flatMap(Todos, (store) => store.complete(context.user.id, input.id)).pipe(
            Effect.mapError((missing) => errors.NOT_FOUND({ id: missing.id })),
          ),
      }),
    },
  }))
  .resolve({ todos: ({ remote }) => remote.todos.list() });
```

If you compile shared middleware separately from the app’s root route, add the first import below so TypeScript sees the Effect types for `effectMiddleware`. The import disappears from the emitted JavaScript. The root route already brings those types into the app’s compilation.

```ts
import type {} from "@loozo/angular-launch/effect";
import { effectMiddleware } from "@loozo/angular-launch/server";
import { Effect } from "effect";

export const trace = effectMiddleware(({ next }) => next().pipe(Effect.withSpan("todos")));
```

- **Middleware.** Mix `effectMiddleware` and ordinary middleware in the same lists. Execute the Effect from `next()` once and return its result on success. Spans and log annotations reach downstream Effects through promise middleware. Wait for `next()` to keep the span open through a started write. If middleware times out and replies early, its finalizers can close a span or connection while the write continues. Launch tracks the continuation for the host, so acquire resources needed until commit inside the write itself. The original declared error exposes a read-only `code`. Its data stays private until Launch validates it. Middleware also wraps files, streams and channels, whose handlers keep their usual return types.
- **Disconnects.** Launch interrupts a query or stage when its signal aborts. Pending I/O stops only if the underlying operation supports cancellation and you pass it Effect's signal. The example's database promise can still finish. A started mutation can finish after disconnect. Put writes inside the Effect because Launch can call the handler to construct it even when it will skip execution.
- **Lifetime.** The app owns startup, retry and shutdown. A failed layer produces `INTERNAL`. Effect 4.1.5 caches that failure, so even after the database recovers, the next request using that runtime fails too. Retry transient startup failures inside the layer or restart the app with a fresh runtime. Drain calls before `await runtime.dispose()`. A host can still terminate work, so don't rely on disconnect handling for durable delivery.
- **Cloudflare Workers.** A shared service can hold a function that opens a database connection. Call it inside the request and close the connection when that work finishes. [TCP sockets belong to one request](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#considerations), so never cache one in a shared layer. Follow the [Worker host setup](#deno-and-cloudflare-workers) to pass `ctx.waitUntil` for work that can outlive a disconnect.
- **Tests.** Pass a runtime explicitly to [`callProcedure`](#testing-handlers-stages-and-middleware), even for an ordinary handler under this root. For example, a test can supply a store that always reports a missing todo.

```ts
// src/routes/+authenticated/todos/procedures.spec.ts
import { callProcedure } from "@loozo/angular-launch/testing";
import { Effect, Layer, ManagedRuntime } from "effect";
import { expect, test } from "vitest";
import { TodoMissing, Todos } from "../../../services.server";
import route from "./route";

test("completing a deleted todo", async () => {
  const runtime = ManagedRuntime.make(
    Layer.succeed(Todos, {
      list: () => Effect.succeed([]),
      complete: (_, id) => Effect.fail(new TodoMissing(id)),
    }),
  );
  try {
    const reply = await callProcedure(route, "todos", "complete", {
      runtime,
      context: { user: { id: "alice" } },
      input: { id: "gone" },
    });
    expect(reply).toMatchObject({
      status: 404,
      error: { code: "NOT_FOUND", data: { id: "gone" } },
    });
  } finally {
    await runtime.dispose();
  }
});
```

### Context stages

`.context(stage)` derives a route's context. The stage receives `{ context, request, response, signal }`: the context of the stages above it (`{}` at the first), the request scope's request and signal (over HTTP a `POST`'s body is already read, so read its headers, not its body; a file `GET` has none), and the [cookies and headers](#cookies-and-headers) of the call that first needs it. It returns the route's whole context, an object, a promise of one or an [Effect](#effect-4) producing one, which the stages and procedures below receive as it is, type included. To add to the context above, spread it: `({ context }) => ({ ...context, user })`.

- **When it runs:** at most once per request scope, and only for an RPC call whose namespace sits at or below it. A call runs the stages from the root down to the route that declared its namespace; a page render that makes no RPC runs none. Its result, failures included, is reused by every later call in the scope, such as every call in one server render.
- **Refusing:** a stage can `throw forbidden()`, `notFound()` or `redirect(destination, values)`, which answers every call that needs it with that [outcome](#redirects-and-not-found): a signed-out stage on a pathless route refuses its whole subtree. Any other exception fails those calls with `INTERNAL`, logged with the route whose stage threw.
- **Its value** can be any object type: a union, an object with optional keys or a class instance, which keeps its methods. A key above that the stage doesn't return is gone below it, and so is its type.
- **Standalone stages** type their argument with `StageArgs` from `@loozo/angular-launch/server` and the context they receive, such as the parent route's `Context` from its `route.generated.ts`:

  ```ts
  // src/auth.server.ts
  import { redirect, type StageArgs } from "@loozo/angular-launch/server";
  import type { Context } from "./routes/route.generated";
  import { destination as signIn } from "./routes/sign-in/destination.generated";

  export function signedIn({ context }: StageArgs<Context>) {
    if (context.user === null) {
      throw redirect(signIn, {});
    }

    return { ...context, user: context.user };
  }
  ```

  A stage function shared by two routes still runs once per route.

- **Outside Launch,** such as in an upload endpoint of your server, no stage runs. Share the root stage's work with it through a plain function both call; see [Endpoints outside Launch](#endpoints-outside-launch).

### Procedures

`.remote(build)` declares the route's procedures in namespaces. `build` receives the `query` (a read), `mutation` (a write), `stream` (a read that sends values while it runs), `channel` (a conversation over a websocket) and `file` (a file's bytes, from a URL) builders. The route and its descendants call them as `route.remote.<namespace>.<procedure>`.

The handler receives `{ context, input, errors, request, signal, response }` and returns a value, a promise or a [query or mutation Effect](#effect-4). A [stream's](#streams) returns an async iterable and a [file's](#files) a `Blob`. `context` is what the stages from the root to this route built. It can also throw a [declared error](#declared-errors) or an [outcome](#redirects-and-not-found). `request` is the request the call runs in: the RPC request over HTTP, whose body Launch already read for a `POST` (the input arrives as `input`; a file `GET` has no body, and its request isn't consumed), the page request during server rendering, or a cookie-less `GET` of the page's URL while Angular [prerenders](#prerendering) it. `signal` aborts when the caller goes away; see [Calling RPCs](#calling-rpcs). `response` sets cookies and headers; see [Cookies and headers](#cookies-and-headers).

- **Namespaces and procedure names** are literal ASCII identifiers. `__proto__` is not allowed; `constructor` and `toString` are fine. A route may declare several namespaces, and each is unique across the app because it names the procedures' URLs.
- **The callback** is read without running it: an arrow function that destructures any of `query`, `mutation`, `stream`, `channel` and `file` without renaming, returning a parenthesized object literal of namespaces, each an object literal in which each procedure is a direct builder call with inline options.
- **Inputs** are [Standard Schema](https://standardschema.dev) V1 schemas, from any library or written by hand. Validation can be async and can transform the value: callers pass the schema's input type, and procedure middleware and handlers receive its output. The `input` schema must have a concrete type without `undefined` or `null` branches, though its caller input type may be a union such as `Schema<string | number, …>`. Omit `input` for a procedure without input.
- **File inputs.** A mutation's input may hold `File` values anywhere: `{ label, files: File[] }`, `{ avatar: File | null }`, or a `File` on its own. See [File inputs](#file-inputs).
- **A namespace belongs to the route that declares it.** A call runs that route's stages and `.use()` middleware, whichever page called it: the session namespace above runs the root and `+authenticated` stages even when `todos` calls it.

Availability isn't authorization: anyone who can reach your server can call any procedure, so protect every route and procedure that needs it with a stage or middleware. Route params aren't passed to procedures automatically; pass what you need as input and validate it.

#### File inputs

A mutation takes files the way it takes any other input: put standard `File` values in it. The schema checks them, and procedure middleware and the handler receive them as the runtime's own `File`, with their bytes in memory:

```ts
// attachments.server.ts: any Standard Schema, such as Zod's
// z.object({ label: z.string().min(1), files: z.array(z.file().max(5 * 1024 * 1024)).min(1).max(5) })
import { attachmentSchema } from "./attachments.server";

// In .remote():
attach: mutation({
  input: attachmentSchema,
  handler: async ({ input, context }) => {
    for (const file of input.files) {
      await context.db.attachments.save(context.user.id, input.label, file.name, await file.bytes());
    }

    return { saved: input.files.length };
  },
}),
```

- **Only mutations** take files. A `File` in a query's, stream's or channel's input fails type checking, and in the browser it's a `TypeError` before anything is sent.
- **Exactly `File`.** A `Blob` isn't one: wrap it, as in `new File([blob], "chart.png", { type: blob.type })`. A `File` subclass's own members and properties you add to a `File` don't arrive: `name`, `type` and `lastModified` are read from the browser's own `File`, never from a getter you define over them. Declaring a `File` subtype (a `File` with members of its own, such as `File & { checksum: string }` or a subclass) anywhere in a mutation's input is unsupported: files always arrive as base `File`s, so those members never do. The type check catches common cases only, so don't rely on it to refuse every such type.
- **The caller's claims.** `name`, `type` and `lastModified` are what the browser sent, so check them in the schema and never build a storage path from a name or serve bytes with their claimed type. `size` is the bytes received.
- **Size.** The whole request body counts toward the server's `maxBodyBytes`, 10 MiB by default: a larger upload fails with `PAYLOAD_TOO_LARGE` before any stage runs. Per-file rules, like the 5 MB above, belong in the schema. Raise or lower the cap with [`maxBodyBytes`](#request-body-size). There's no upload progress.
- **The wire.** A mutation whose input holds a `File` is sent as `multipart/form-data`; any other call keeps the JSON body. Calls work the same either way, and tests with `callProcedure` pass `File`s as they are.

### Middleware

Middleware runs around a call to refuse it or wrap the rest of it:

```ts
// src/timing.server.ts
import { middleware } from "@loozo/angular-launch/server";

export const timing = middleware(async ({ next, response }) => {
  const start = performance.now();

  try {
    return await next();
  } finally {
    response.headers.append("server-timing", `rpc;dur=${(performance.now() - start).toFixed(1)}`);
  }
});
```

List middleware in a route's `.use()` to run it for that route's own procedures, or in a procedure's `use` to run it for that procedure. Middleware used in one place can be a bare async function written in the list, which receives the route's context, and on a procedure the validated input, already typed:

```ts
defineRoute("todos", { parent }).use(async ({ context, next }) => {
  log(context.user.id); // the stages' User

  return next();
});
```

A call runs, in order:

1. the stages from the root to the route that declared the namespace;
2. that route's `.use()` middleware, with no input;
3. input validation;
4. the procedure's middleware, with the validated input;
5. the handler.

So a caller that a stage or the route's middleware refuses gets that answer even when its input is invalid, and can't probe your schemas.

- **`next()`** continues the call and resolves to the result the middleware must return. Middleware doesn't change the context: derive values in a [stage](#context-stages). A middleware must call `next` exactly once and return its result; calling it twice or returning anything else fails the call with `INTERNAL`.
- **Wrapping:** `next()` rejects when anything after it throws, declared errors included, so a middleware can time, log or run the rest of the call in a transaction that rolls back.
- **Refusing:** `throw forbidden()` fails the call with `FORBIDDEN`, and `throw notFound()` or `throw redirect(destination, values)` answer it with that [outcome](#redirects-and-not-found); a handler can throw them too. Any other exception fails the call with `INTERNAL`. Declared errors belong to handlers.
- **Needs:** a `middleware()` needs nothing unless you say so, so it fits anywhere. Pass the context it reads as a type argument, or annotate its argument with `MiddlewareArgs<Needs, Input>` to require an input shape too. Written inline, `middleware(…)` doesn't pick up the route's context type either, so write inline middleware as a bare function and keep `middleware()` for middleware you share.

  ```ts
  export const audit = middleware<{ user: User }>(async ({ context, next }) => {
    log(context.user.id);

    return next();
  });

  export const ownTodo = middleware(
    async ({ context, input, next }: MiddlewareArgs<{ user: User; db: Db }, { id: string }>) => {
      if ((await context.db.todos.findForUser(context.user.id, input.id)) === null) {
        throw forbidden();
      }

      return next();
    },
  );
  ```

  Each entry must accept the route's context, its own stage included, and the input; the error lands on the entry that doesn't, including a bare function whose annotated argument asks for more. A route's `.use()` gets no input, so a middleware that needs input only fits on a procedure.

- **Server rendering:** stages and middleware run for every call, also during server rendering, where `request` is the page request: usually a `GET` navigation with `Sec-Fetch-Site: none` or `cross-site`. Request-shaped checks, such as on the method or `Sec-Fetch-Site`, misfire there, which is why Launch's own [cross-origin check](#cross-origin-requests) isn't middleware and runs over HTTP only.
- `.use()` isn't inherited through the route tree: a child route's procedures don't run it. There's no dedupe: middleware listed in both `.use()` and a procedure runs twice.

### Cookies and headers

Stages, middleware and handlers set cookies and headers through `response`:

```ts
login: mutation({
  input: credentialsSchema,
  errors: { WRONG_CREDENTIALS: { status: 401, message: "Wrong email or password", data: nullSchema } },
  handler: async ({ input, context, response, errors }) => {
    const session = await context.sessions.signIn(input.email, input.password);

    if (session === null) {
      throw errors.WRONG_CREDENTIALS(null);
    }

    // Defaults: Path=/; HttpOnly; Secure; SameSite=Lax
    response.setCookie("session", session.token, { maxAge: 60 * 60 * 24 * 30 });

    return { user: session.userId };
  },
}),
logout: mutation({
  handler: async ({ context, response }) => {
    await context.sessions.end(context.sessionToken);
    response.deleteCookie("session");

    return null;
  },
}),
```

- **`response.setCookie(name, value, options?)`** adds a `Set-Cookie` header. Options are `path` (default `/`), `domain`, `maxAge` in whole seconds, `expires`, `httpOnly` (default `true`), `secure` (default `true`) and `sameSite` (`"lax"` by default, `"strict"` or `"none"`, which needs `secure`). Browsers keep `Secure` cookies from `http://localhost`, so the defaults work in development; a plain-HTTP deployment on another hostname needs `secure: false`. Values aren't encoded for you: encode anything outside printable ASCII, or with spaces, `"`, `,`, `;` or `\`, first. An invalid name, value or option throws a `TypeError`, which fails the call with `INTERNAL`.
- **`response.deleteCookie(name, options?)`** expires a cookie. Pass the `path`, `domain` and security options it was set with, or the browser keeps it.
- **`response.headers`** is a `Headers` object for the RPC response. Launch's own headers (`Content-Type`, `Cache-Control`, `Vary`, `X-Content-Type-Options`, and for a [file](#files) `Content-Length` and `Content-Disposition`) replace any you set, except that a file keeps your `Cache-Control` and `Vary` selectors. A stream's `X-Accel-Buffering` is Launch's too. On every ordinary HTTP response it builds (frames, streams, files and refusals), Launch drops `Content-Length`, `Content-Disposition`, `Content-Range`, `Content-Encoding`, `Transfer-Encoding`, `Accept-Ranges` and `Location`, and appends its own `Content-Security-Policy: sandbox` after any policy you set, so you can add policies, such as `frame-ancestors 'none'`, but not remove the sandbox. A channel's `101` carries your headers as they are. The status comes from the call's outcome, never from `response`. Use `setCookie` for cookies: a `Set-Cookie` header written here is dropped during server rendering like any other header.
- **Every outcome** carries them, failures included: a cookie set before a declared error, `forbidden()` or an `INTERNAL` failure is still sent. What a cookie records has usually happened by then, such as a session a middleware refreshed before the handler failed. So set a cookie after the steps that make it true, as `login` above does: a failure before that sends none.
- **During server rendering**, cookies go on the page response, including a redirect Angular answers with, and headers are dropped, since a page's headers mustn't depend on which queries it ran. Angular copies the page's headers once the app is first stable, so only calls that settle before then send their cookies: those from guards, resolvers and rendering do, while a call made later, such as one awaited in a `BEFORE_APP_SERIALIZED` hook, still runs but its cookies are lost. Hydration reuses transferred results without calling the server, so the page response is the only chance to send such a cookie. Every call in a render shares the render's request scope, whose stages read the page request's cookies, so a cookie one call sets isn't visible to later calls. A failed initial navigation, such as a resolver whose RPC fails, makes `angular.handle` return `null`, and the cookies set during that render are lost with the page. Handle the failure in the route if they matter, so the page renders and carries them.
- **When they're sent:** once the call settled, or for a [stream](#streams) once its handler returned its iterable. After that, setting a cookie throws and header changes are ignored, so a wrapping middleware such as `timing` above can add a header after `await next()` for queries and mutations, and it's ignored for streams.
- **A stage's cookies** go to the call that ran it, once per scope: the first call that needs the stage carries them, and later calls reuse the stage's result without setting them again.

A stage can refresh a session cookie. It runs once per request scope, so the refresh runs once per page render or RPC request, however many calls need it:

```ts
// src/session.server.ts
import type { StageArgs } from "@loozo/angular-launch/server";
import type { Context } from "./routes/route.generated"; // the root's sessions and token

export function session({ context, response }: StageArgs<Context>) {
  const current = context.sessions.read(context.token);

  if (current !== null && current.expiresSoon) {
    response.setCookie("session", context.sessions.extend(current), { maxAge: 60 * 60 * 24 * 30 });
  }

  return { ...context, user: current?.user ?? null };
}
```

Concurrent RPC requests from the browser each have their own scope, so each can still refresh. Your session store has to accept that, with a sliding expiry or by keeping the old token valid for a short while. That also keeps the session usable when a refreshed cookie never arrives, as after a failed render.

`readCookies(request)` from `@loozo/angular-launch/server` reads a request's cookies, such as the root's `token` the stage above reads:

```ts
// src/routes/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { readCookies } from "@loozo/angular-launch/server";
import { sessions } from "../sessions.server";

export default defineRoute("", {}).context(({ request }) => ({
  sessions,
  token: readCookies(request).get("session") ?? null,
}));
```

- **It returns** a read-only `Map` of cookie values by name: `get` returns `undefined` for a cookie the request doesn't carry, and `Object.fromEntries(cookies)` gives a plain object, such as for a log. Values come as the browser sent them, without decoding, as `setCookie` doesn't encode them.
- **A repeated name** reads as its first occurrence in the header. Browsers usually send the cookie with the longer path first, such as one set for `/todos` before one set for `/`, but the header doesn't say which path or domain each came from, so don't rely on which one wins: give cookies that mustn't collide distinct names. Pairs without a name are skipped.
- **It reads the request you pass**, so during server rendering every call sees the page request's cookies, not the ones calls set earlier in the render, and a prerendered page reads none.

### JSON values

Inputs and results must be strict JSON, except for the [files](#file-inputs) a mutation's input may hold and the `Blob` a [file procedure](#files) returns. `Date`, `undefined`, `NaN` and `Infinity`, functions, class instances, sparse arrays and cycles are rejected, so convert them explicitly (for example, a date to an ISO string). Rendering and HTTP use the same encoding, so a value that works during SSR also works in the browser. Plain and readonly interfaces work as input and result types without index signatures, and keep their declared types on the client.

### Declared errors

Declare the errors a procedure can return, then throw them from the handler:

```ts
complete: mutation({
  input: idSchema,
  errors: {
    NOT_FOUND: { status: 404, message: "Todo does not exist", data: idSchema },
  },
  handler: async ({ input, context, errors }) => {
    const todo = await context.db.todos.completeForUser(context.user.id, input.id);

    if (todo === null) {
      throw errors.NOT_FOUND({ id: input.id });
    }

    return todo;
  },
}),
```

Each error needs an identifier code, an integer literal `status` from 400 to 599, a non-empty literal `message` and a `data` schema; use a `Schema<null>` for errors without data. The error map must be written inline. The server validates the data with the schema before sending it.

The options object, the error map and each error must be written inline, since generation reads their keys, codes, statuses and messages. The values of `input`, `data` and `handler` are ordinary expressions: a schema shared by several procedures, or a function declared beside the route. Type a named handler's argument with `CallArgs` from `@loozo/angular-launch/server`, given the context it reads and its input, and its `errors` with `ErrorFactories` of the codes it throws. This is `complete` from above with a named handler:

```ts
// src/routes/+authenticated/todos/route.ts, with Setup's `list`, `add` and resolver left out
import { defineRoute } from "@loozo/angular-launch";
import type {
  CallArgs,
  ErrorDefinition,
  ErrorFactories,
  OutputOf,
} from "@loozo/angular-launch/server";
import type { Context } from "../route.generated";
import { idSchema } from "../../../todo-input.server";
import parent from "../route";

type CompleteArgs = CallArgs<Context, OutputOf<typeof idSchema>> & {
  readonly errors: ErrorFactories<{ NOT_FOUND: ErrorDefinition<typeof idSchema> }>;
};

async function completeTodo({ input, context, errors }: CompleteArgs) {
  const todo = await context.db.todos.completeForUser(context.user.id, input.id);

  if (todo === null) {
    throw errors.NOT_FOUND({ id: input.id });
  }

  return todo;
}

export default defineRoute("todos", { parent }).remote(({ mutation }) => ({
  todos: {
    complete: mutation({
      input: idSchema,
      errors: {
        NOT_FOUND: { status: 404, message: "Todo does not exist", data: idSchema },
      },
      handler: completeTodo,
    }),
  },
}));
```

`Context` comes from the parent's `route.generated.ts`, since `todos` adds no stage of its own. `errors: sharedErrors`, `NOT_FOUND: notFoundError` and `message: TODO_MISSING` fail generation. What only server steps use is left out of the route's browser copy. Give a server helper or schema a declaration of its own: `const input = idSchema, label = "Todos"`, with `label` in a `.title()`, keeps the whole declaration in the copy, and generation then refuses its `*.server.*` import (see the router's [Importing routes](../angular-router/README.md#importing-routes)).

Launch itself uses five codes, which you can't declare:

| Code                | Status | When                                                                                                                        |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_INPUT`     | 400    | The request is malformed, or its input failed schema validation                                                             |
| `FORBIDDEN`         | 403    | `forbidden()` was thrown, the request wasn't proven same-origin, or a mutation or stream was called during server rendering |
| `RPC_NOT_FOUND`     | 404    | No such procedure                                                                                                           |
| `PAYLOAD_TOO_LARGE` | 413    | The request body is larger than the server's `maxBodyBytes`; refused before any stage                                       |
| `INTERNAL`          | 500    | Anything else: an unexpected exception, an invalid error payload, a non-JSON result                                         |

`INTERNAL` never exposes details to the client; they go to the server log. Your own `NOT_FOUND` is fine, but `__proto__` can't be an error code.

`INVALID_INPUT` has `InvalidInputData`: `{ issues }`, with one `InputIssue` of `{ path, message }` per issue the input schema found, in the schema's order. `path` holds property names and array indexes into the input, such as `["lines", 1, "amount"]`. It's `[]` for the input as a whole, and for an issue whose schema path can't be sent as JSON, such as one with a symbol key. Only messages and paths reach the client, never the received input or other details of the schema library, so write your schema messages for users. A malformed request, such as a body that isn't JSON or an envelope with extra fields, has no issues. Server rendering and HTTP send the same issues. The other four codes have `null` data.

```ts
try {
  await remote.todos.add({ title });
} catch (error) {
  if (remote.todos.add.isError(error) && error.code === "INVALID_INPUT") {
    for (const issue of error.data.issues) {
      showError(issue.path, issue.message); // ["title"], "Title must contain 1–200 characters"
    }
  }
}
```

### Redirects and not found

A page that can't be shown, because the visitor must sign in first or the thing it shows doesn't exist, is answered with an outcome from `@loozo/angular-launch/server` instead of an error code. Stages, middleware and handlers throw them:

```ts
// src/routes/+authenticated/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { redirect } from "@loozo/angular-launch/server";
import { destination as signIn } from "../sign-in/destination.generated";
import parent from "../route";

// Every procedure at or below this route answers a signed-out caller with the redirect.
export default defineRoute("", { parent }).context(({ context }) => {
  if (context.user === null) {
    throw redirect(signIn, {});
  }

  return { ...context, user: context.user };
});
```

```ts
import { notFound } from "@loozo/angular-launch/server";

get: query({
  input: idSchema,
  handler: async ({ input, context }) => {
    const todo = await context.db.todos.findForUser(context.user.id, input.id);

    // Another user's todo is missing too.
    if (todo === null) {
      throw notFound();
    }

    return todo;
  },
}),
```

- **`redirect(destination, values)`** goes to `createUrl(destination, values)`, and takes the same arguments: a `destination` from a `destination.generated.ts`, and its params, search and fragment, `{}` for none. Wrong values fail to type-check, and a URL string is a type error, so only declared pages are targets: to send the visitor on afterwards, declare a search key such as `next` on the sign-in route and pass `redirect(signIn, { search: { next: createUrl(todos, {}) } })`. An external redirect, such as to an OAuth provider, is data your page acts on.
- **On the wire** a redirect is a 303 with `{ "redirect": { "to": "/sign-in" } }` and no `Location` header (with [translated URLs](#translated-urls), also its `words`), so `fetch` hands it to the client instead of following it, and not-found is a 404 with `{ "notFound": null }`. Only status 200 is a result: a handler that returns `{ redirect: { to } }` returns data.
- **On the client** the call rejects with `RpcRedirect` (with its `to`) or `RpcNotFound` from `@loozo/angular-launch`. They aren't `RpcError`s, so `isError` is false for them. Nothing navigates for you, except in a guard or resolver with [`rpcNavigationErrors`](#navigating-on-outcomes).
- **Not-found isn't `RPC_NOT_FOUND`**, which means no such procedure, and it doesn't take a declared `NOT_FOUND` code. Use `notFound()` when the page can't be shown, and a declared error when the page handles the case itself, as the example's `complete` does.

### Streams

A stream sends values while it runs, such as a list that changes or an answer that's still being written. Its handler returns an async iterable, usually written as an `async function*`:

```ts
export default defineRoute("live", { parent }).remote(({ stream }) => ({
  live: {
    watch: stream({
      handler: async function* ({ context, signal }) {
        yield* context.db.todos.watchForUser(context.user.id, signal);
      },
    }),
  },
}));
```

Write the handler as `handler: async function* (…) { … }`: generation doesn't accept method shorthand (`async *handler() { … }`). A stream takes the same `input`, `use` and `errors` options as a query. It's a read, and it doesn't run during server rendering (see [Calling streams](#calling-streams)).

- **Values** must be strict JSON, like results, and each reaches the caller as soon as it's yielded. A value that isn't ends the stream with `INTERNAL`. The handler returns nothing: returning a value is a type error.
- **Yield the current state first.** A caller that reconnects starts a new call and the handler starts over, so a stream of snapshots loses nothing across a reconnect, while a stream of changes loses those made in between.
- **Stages and middleware** run once per stream, before the handler, with one context. `next()` settles when the stream ends: it resolves when the handler finishes or the caller goes away, and rejects when the handler throws. Wrapping middleware therefore spans the whole stream; one that opens a transaction keeps it open as long as the stream runs. Nothing is checked again while the stream runs, so a handler that must notice a revoked session checks before each value.
- **Cookies and headers** are sent with the stream's response, which starts once the handler returned its iterable. Set them in a stage, in middleware before `next()`, or in a handler that isn't a generator, before it returns one: an `async function*` handler's body runs after the response started, so setting a cookie there throws and ends the stream with `INTERNAL`. See [Cookies and headers](#cookies-and-headers).
- **Failures** before the handler returns its iterable, such as a refusing stage or middleware or invalid input, are ordinary responses with their status, as for a query. After that the response has started: a declared error, an outcome or any other exception ends the stream with that error. An `async function*` handler's body only runs once the response has started, so outcomes it throws arrive as an `error` event, such as `{"status":404,"notFound":null}`.
- **Cancellation:** when the caller stops reading or goes away, the handler's `signal` aborts and the generator is asked to return, which runs its `finally` blocks once it next yields. A generator waiting on something that ignores the signal finishes that wait first, and middleware's `next()` resolves only once the generator has returned. Hosts cancel a response body when its client goes away while it's being sent, but a client that leaves earlier, while the stages or middleware still run, is noticed only through the request's signal. Keep the server entry's [abort wiring](#aborted-requests), or such a stream runs until it ends by itself.

A stream is called with a `POST`, like a query or mutation. Its response is `text/event-stream`: one `value` event per value, then one `end` or `error` event, and a `: keep-alive` comment every 15 seconds so proxies don't close an idle connection, skipped while earlier data still waits for the client to read it. Every `data` line is strict JSON:

```text
event: value
data: [{"id":"1","title":"Review todos","completed":false}]

event: error
data: {"status":404,"error":{"code":"NOT_FOUND","message":"Todo does not exist","data":{"id":"1"}}}
```

### Channels

A channel is a stream that also listens: the caller sends messages while the handler yields values, over one websocket. Use it for a conversation, such as a chat or an editor that sends edits and gets the document back. Its options are a stream's plus a required `message` schema, and its handler also receives `messages`:

```ts
export default defineRoute("live", { parent }).remote(({ channel }) => ({
  live: {
    // The user's todos now, then again after each title the caller sends is added.
    add: channel({
      message: titleSchema,
      handler: async function* ({ context, messages }) {
        yield await context.db.todos.snapshotForUser(context.user.id);

        for await (const { title } of messages) {
          await context.db.todos.addForUser(context.user.id, title);
          yield await context.db.todos.snapshotForUser(context.user.id);
        }
      },
    }),
  },
}));
```

Everything in [Streams](#streams) applies: values are strict JSON, the handler is written `handler: async function* (…)`, yields the current state first and returns nothing, stages and middleware run once and `next()` settles when the channel ends, cookies must be set before the handler returns its iterable, and the handler's `signal` aborts and its generator is returned when the caller goes away; the stages' `signal` and `request.signal` abort with it. `input`, if any, is read once, when the channel opens; `message` follows the same concrete-type rule as `input`, and its caller input type is what the client's `send` takes. Channels don't run during server rendering: they fail with `FORBIDDEN` before any stage or middleware.

- **Messages** are validated with `message` as the handler reads them, in the order they arrived. A message that fails validation ends the call with `INVALID_INPUT` and the schema's issues, also when the handler catches the error. `messages` has one consumer: a second iterator throws. It ends when the caller closes the channel, after the messages already received, so a handler waiting on it returns normally; its `signal` aborts at the same time.
- **Flow control** keeps both sides bounded. The server sends at most 256 values the caller hasn't read, and the caller at most 32 messages the handler hasn't read; each side grants more as it reads half its window. A caller that stops reading pauses the handler at its `yield` (it returns at once if the caller then leaves), and a handler that stops reading `messages` makes the caller's `send` wait. The server also stops pulling values, and holds back its grants, while the socket buffers more than 1 MiB of unsent data, checking every 50 ms; a caller that keeps sending without reading the grants runs out of credit and is refused. Throughput is about 256 values per network round trip.
- **Failures** before the handler returns its iterable, such as a refusing stage or middleware, invalid input or a missing procedure (`RPC_NOT_FOUND`), still upgrade the socket, which receives the failure and closes, so the client sees the procedure's own error. Host, shape and [origin](#cross-origin-requests) checks happen earlier, before any stage runs, and are refused with a plain HTTP response as for any RPC; a browser doesn't expose that response, so the client sees only a `TypeError`. The server log says why.
- **Input rides in the URL** (`?input=…`), so it's limited by the server's header size: Node refuses headers over 16 KiB with 431, which the client sees as a `TypeError`. Send large data as messages.
- **Ending:** once the handler ends, the server sends the end or the error and closes. A message the caller sends while that's on its way is dropped.

A channel is a `GET /_rpc/<namespace>/<procedure>?input=<encoded strict JSON>` upgraded to a websocket by the generated `handleUpgrade`; `handleRequest` answers a channel's path with `RPC_NOT_FOUND`, and `handleUpgrade` answers any other procedure the same way. Every frame is strict JSON text:

```text
caller → server  {"message":{"title":"Buy milk"}}   one message
                 {"ready":128}                     "I've read 128 more values"
server → caller  {"value":[{"id":"1","title":"Buy milk","completed":false}]}
                 {"ready":16}                      "the handler read 16 more messages"
                 {"end":null}, or a failure such as {"status":410,"error":{"code":"GONE","message":"Gone","data":null}}
                 then the server closes with 1000
```

A binary or malformed frame, a message beyond the caller's credit, or a grant for more values than were sent ends the call with `INVALID_INPUT` without issues. Failure frames are exactly a stream's `error` event data.

### Files

A file procedure serves a file's bytes from a URL that a page puts in `<img src>`, `href` or `<a download>`, and that its code can also fetch as a `Blob`. Its options are a query's, and its handler returns a `Blob`, or a `File` to name it:

```ts
import { openAsBlob } from "node:fs";

// In .remote():
content: file({
  input: idSchema,
  errors: { MISSING: { status: 404, message: "No such attachment", data: idSchema } },
  handler: async ({ context, input, errors }) => {
    const attachment = await context.db.attachments.get(context.user.id, input.id);

    if (attachment === undefined) {
      throw errors.MISSING(input);
    }

    // A type you verified when you stored it, never the uploader's claim.
    const bytes = await openAsBlob(attachment.path);

    return new File([bytes], attachment.name, { type: attachment.verifiedType });
  },
}),
```

Stages, middleware, validation, declared errors and outcomes work as for a query, and a failure answers with its usual JSON frame and status. A successful response carries:

| Header                    | Value                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Type`            | the `Blob`'s `type` when it's one valid media type, such as `image/png` or `text/plain; charset=utf-8`; otherwise `application/octet-stream` |
| `Content-Length`          | the `Blob`'s size                                                                                                                            |
| `Content-Disposition`     | `inline`, with a `File`'s name as `filename` (ASCII, others replaced with `_`) and `filename*` (UTF-8)                                       |
| `Cache-Control`           | `private, no-store`, unless the handler set its own through `response.headers`                                                               |
| `Vary`                    | your own `Vary`, if any, then `Cookie, Sec-Fetch-Site, Sec-Fetch-Dest`                                                                       |
| `X-Content-Type-Options`  | `nosniff`                                                                                                                                    |
| `Content-Security-Policy` | `sandbox`, after any policy you set: an HTML or SVG file opened from its URL can't run script in your origin                                 |

- **The served type is yours.** Launch sends the type you return. Serve active types, such as HTML, SVG or JavaScript, only when you mean to, and derive a stored file's type from its bytes or your own records, never from the type its uploader claimed. The sandbox covers any document opened from a file URL, whatever the browser sends; it doesn't cover a script the page runs.
- **Only your own pages, when the browser says so.** A request whose `Sec-Fetch-Site` is `same-site`, `cross-site` or anything else but `same-origin` or `none` (an address-bar or bookmark visit) is refused with `FORBIDDEN` before any stage runs, so for browsers that send the header another site, a sibling subdomain or another port can't embed, link to or read a user's files. `allowedOrigins` doesn't open file URLs. A request without the header passes: WebKit's native download sends none, and neither do browsers over plain HTTP on hosts other than `localhost` or older browsers, which then get no protection from this check.
- **Not as code, when the browser says so.** A request whose `Sec-Fetch-Dest` is `script`, `style`, a worker or `xslt` is refused the same way, so a browser that sends the header can't load a file as a script or stylesheet in your origin, even one served as `text/javascript`. Without the header the request passes, so the served type stays your protection there. Serve scripts and stylesheets as static assets.
- **Safe on unsolicited loads.** Any markup on your own origin, user-supplied HTML or Markdown you render included, can point an `<img>` at a file URL and run that procedure's stages, middleware and handler as the viewer. Don't write, rotate credentials or spend one-time tokens in them.
- **Inputs are visible.** The input is in the URL, so it lands in browser history, access logs and server-rendered HTML: pass non-secret identifiers and authorize in stages. Keep it small: hosts limit the URL, Node to about 16 KB.
- **Caching is opt-in.** A file is `private, no-store` unless the handler sets `Cache-Control`. A browser then reuses it until it expires, even after the user's access ends, and `public` would let a shared cache serve one user's file to another, so cache only what may be stale for its lifetime, and only `private`. Launch's `Vary` (`Cookie`, `Sec-Fetch-Site`, `Sec-Fetch-Dest`) keeps a cached file from answering another cookie's, another site's or a script's request, but not another header's: when an `HttpClient` interceptor carries the identity, such as `Authorization`, a cached file can answer after an account switch. Keep such procedures `no-store`, or add every header that decides the account or the file to `Vary` through `response.headers`.
- **Whole files only.** There's no `Range` support: every response is the whole file with 200, which `<video>` and `<audio>` accept but can't seek through quickly.
- **Unchanged until sent.** The `Blob` must stay readable and unchanged until its response ends. Node's `openAsBlob` reads the file as it's sent, so write new versions under new names: if the file changes mid-download, Node fails the read and the browser sees a failed download, not a frame. On Deno, `openAsBlob` reads the whole file first, and on Workers a `Blob` is in memory too, within the isolate's 128 MB.
- **Sandboxed previews.** An HTML file shown from its URL runs in a sandbox with an opaque origin, without script, whatever the browser sends. Its `<img>` of another file URL is then a cross-site request, refused when the browser sends `Sec-Fetch-Site`; an `<iframe srcdoc>` preview of your own behaves the same.
- **During server rendering** the server doesn't fetch a file: building its URL works, so `<img [src]="content.url(…)">` renders, and the browser can load it as soon as it parses that HTML, before the app hydrates; calling the procedure fails with `FORBIDDEN`. A file never enters the transfer cache or hydration state, and has no [TanStack options](tanstack-query/README.md#limitations).

A file call is a `GET /_rpc/<namespace>/<procedure>?input=<encoded strict JSON>`, with `?input=null` for a procedure without input; a `POST` to it is `RPC_NOT_FOUND`, as is a `GET` of any other procedure.

## Calling RPCs

A route's handle carries its client: `injectRoute().remote` from the route's `route.generated.ts` has the route's own namespaces and its ancestors'. Call `injectRoute()` in an injection context, such as a field initializer; reading `remote` and calling it later, from an event or after an `await`, is fine:

```ts
import { Component } from "@angular/core";
import { injectRoute } from "./route.generated";

@Component({/* … */})
export default class Todos {
  readonly route = injectRoute();

  async complete(id: string): Promise<void> {
    const { todos } = this.route.remote;

    try {
      await todos.complete({ id });
      await todos.list(); // read again explicitly; nothing is invalidated for you
    } catch (error) {
      if (todos.complete.isError(error) && error.code === "NOT_FOUND") {
        const missingId: string = error.data.id;
      }
    }
  }
}
```

A parent route's handle works below it too: `injectRoute()` binds its route from the component's `ActivatedRoute` when that's the route's record or one below it ([the router's lookup](../angular-router/README.md#reading-inputs-and-navigating)). So a component that the pages of `schedule/new/$kind` and `schedule/$itemId` both render calls `injectRoute()` from `routes/schedule/route.generated` and gets `schedule`'s `remote`, with `schedule`'s namespaces and its ancestors', even when `schedule` has no page of its own. Members are built in the calling component's injector, so what a route between `schedule` and that component provides in its `.providers()` is what they use: its own `HttpClient` (`provideHttpClient(…)` with that route's interceptors) for `remote`'s queries, mutations and file calls (streams use `fetch` and channels a `WebSocket`, as their sections say; a file URL the browser loads itself uses neither), its `QueryClient` for `queries`. An interceptor alone, without the route's own `HttpClient`, doesn't apply, since Angular builds the interceptor chain where the `HttpClient` is provided.

Every query and mutation call returns a promise; [files](#showing-and-downloading-files) return a promise of a `Blob`, [streams](#calling-streams) an async iterable and [channels](#calling-channels) an open channel, and both can be followed as signals with [`connect()`](#following-streams-and-channels-with-connect). Procedures with input take the input first and options second; procedures without input take only options:

```ts
await remote.todos.list();
await remote.todos.list({ signal, transferCache: false });
await remote.todos.add({ title }, { signal });
```

| Option          | Effect                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signal`        | Abort the HTTP request; the call rejects with an `AbortError`. The server's stages, middleware and handler see their `signal` abort, but aborting is advisory: work that ignores it finishes, and a write may already have committed. |
| `transferCache` | Queries default to `true`. Mutations only accept `false` and never use the transfer cache.                                                                                                                                            |

A mutation with [file inputs](#file-inputs) takes the browser's `File`s as they are, such as from an `<input type="file" multiple>`. A body over the server's cap usually rejects with `PAYLOAD_TOO_LARGE`, but not always: the server refuses it either way, and whether the 413 reaches the browser depends on the host ([Request body size](#request-body-size)), so an oversized upload can also fail as a network error. Handle both:

```ts
const files = [...fileInput.files!];

try {
  await remote.notes.attach({ label, files });
} catch (error) {
  if (remote.notes.attach.isError(error) && error.code === "PAYLOAD_TOO_LARGE") {
    showError("Those files are over the upload limit");
  } else {
    showError("Upload failed. Try again."); // a refusal the connection cut short lands here
  }
}
```

`isError(error)` is true only for errors returned by that exact procedure, and narrows them to its declared errors plus the five framework codes. Network failures, aborts and the [outcomes](#redirects-and-not-found) `RpcRedirect` and `RpcNotFound` are not `RpcError`s. Each callable also has a literal `kind` of `"query"`, `"mutation"`, `"stream"`, `"channel"` or `"file"`.

Route resolvers, guards and titles kept on a route get the same client as `remote`, which is how a page gets its data during SSR:

```ts
// src/routes/+authenticated/todos/route.ts
export default defineRoute("todos", { parent })
  .remote(/* … */)
  .resolve({ session: ({ remote }) => remote.session.current() });
```

A route copy exports its client's type as `Remote`, for example to type a result: `Awaited<ReturnType<Remote["todos"]["list"]>>` with `import type { Remote } from "./route.generated"`. It names the server's types through the route's declaration, erased, so no server code reaches the browser bundle.

A narrowed [active route](../angular-router/README.md) handle carries the same `remote`, so a shell can call the active page's procedures. Its client is built with the injector of the `injectActiveRoute()` call, not the route's: a shell outside the route doesn't see providers the route adds, such as an `HttpClient` interceptor, while the route's own page does.

### Navigating on outcomes

`rpcNavigationErrors({ notFound })` from `@loozo/angular-launch/angular` is a navigation error handler for Angular's `withNavigationErrorHandler`:

```ts
// src/config.ts
import { provideRouter, withNavigationErrorHandler } from "@angular/router";
import { rpcNavigationErrors } from "@loozo/angular-launch/angular";
import { createUrl } from "@loozo/angular-router";
import { destination as notFound } from "./routes/not-found/destination.generated";

provideRouter(
  routes,
  withNavigationErrorHandler(rpcNavigationErrors({ notFound: createUrl(notFound, {}) })),
);
```

When a guard or resolver's call rejects with `RpcRedirect`, the navigation goes to its `to` instead; during server rendering, when the page then ends at a URL other than the requested one, Angular answers the page request with a redirect to it (302, unless your server route sets another redirect status). When it rejects with `RpcNotFound`, the `notFound` page is rendered and the address bar shows the URL whose navigation failed, unless a guard redirected with `skipLocationChange`, which keeps the address where it was. During server rendering the page is answered with the not-found page and status 404 at the requested URL, also after a redirect: if `/moved/42` redirects to `/todo/42`, which is missing, the server answers `/moved/42` with the not-found page and 404, and the browser then repeats the navigation and ends at `/todo/42`. Other errors are left to Angular.

- Only navigation acts on outcomes. A call from a component, a click handler or a TanStack query just rejects.
- With Angular's `withErrorBoundaries`, an outcome thrown while a page renders, such as from a resource its template reads, reaches the boundary's error component as its `error` input. `rpcNavigationErrors` never sees it, so it neither redirects nor answers 404.
- Angular takes one navigation error handler. If your app has its own, call the function `rpcNavigationErrors` returns from it, inside that handler's injection context, and return its result.
- The 404 needs the route's `RenderMode.Server`. While Angular prerenders a page, an outcome fails the build instead; see [Prerendering](#prerendering).
- When the navigation restored a [remembered search value](#remembered-search-keys), a not-found may be that value's fault, such as a filter that no longer exists. The handler then forgets the values the navigation restored and navigates again to the URL from before the restore, keeping the navigation's `state`, so the page renders with its fallbacks. It retries once: a page missing anyway gets the not-found page after the retry. A redirect keeps remembered values. The retry runs the navigation's guards, resolvers and procedures again, and in the browser each retried call is a second RPC.

The router suggests a [root catchall](../angular-router/README.md#paths) as the not-found page, since it also answers URLs no route matches. It serves both kinds of 404, but only the outcome sets the status for you, so the page sets it too:

```ts
// src/routes/$segments[]/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { stringParam } from "@loozo/angular-router";
import parent from "../route";

export default defineRoute("$segments[]", { parent, params: { segments: stringParam } });
```

```ts
// src/routes/$segments[]/page.ts
import { Component, inject, RESPONSE_INIT } from "@angular/core";

@Component({ selector: "app-not-found", template: `<h1>Not found</h1>` })
export default class NotFound {
  constructor() {
    // Null in the browser, which has no response to set.
    const response = inject(RESPONSE_INIT, { optional: true });

    if (response !== null) {
      response.status = 404;
    }
  }
}
```

```ts
// src/config.ts
import { destination as notFound } from "./routes/$segments[]/destination.generated";

provideRouter(
  routes,
  withNavigationErrorHandler(
    rpcNavigationErrors({ notFound: createUrl(notFound, { params: { segments: ["not-found"] } }) }),
  ),
);
```

- **A URL no route matches**, such as `/nope`, renders the catchall directly. No procedure is involved, so `rpcNavigationErrors` doesn't run, and without the page's own status the server answers 200, unless the server route that matches it, such as `**`, sets one.
- **A procedure's `notFound()`** in a guard or resolver makes `rpcNavigationErrors` set 404 and render the `notFound` URL at the requested one. Any segment no other route matches works: `["not-found"]` gives `/not-found`, while `[]` gives `/`, which your index page answers if you have one.

### Calling streams

In a component, follow a stream with [`connect()`](#following-streams-and-channels-with-connect), which handles rendering, reconnecting on input changes and cleanup. Underneath, a stream's callable returns an async iterable instead of a promise, and takes only `signal` as an option:

```ts
for await (const todos of remote.live.watch({ signal })) {
  this.todos.set(todos);
}
```

Each iteration sends a new request; leaving the loop early or aborting `signal` closes it. Iteration:

- ends after the stream's last value;
- throws an `RpcError` that the callable's `isError` recognizes, for a framework or declared error, and an `RpcRedirect` or `RpcNotFound` for an outcome, whether the stream was refused or ended with it;
- throws an `AbortError` when `signal` aborts;
- throws a `TypeError` when the connection fails or closes before the stream ended.

Nothing reconnects for you. To reconnect, iterate again, typically after a `TypeError` and a pause; retrying doesn't help after an `RpcError`. Each reconnect is a new call in a fresh request scope, and the stream starts over from the handler's first value.

Streams use the browser's `fetch`, not `HttpClient`, so HTTP interceptors don't see them. An `HttpClient` request keeps the app from becoming stable until it completes and keeps its whole response in memory, which an open stream would do for as long as it runs. Cookies are sent as for any same-origin request.

Streams don't run during server rendering: there, iterating one fails at once with `FORBIDDEN`, before any stage or middleware runs. Render the page from a query, then follow the stream in the browser; an open stream doesn't keep the app from becoming stable.

TanStack Query options aren't generated for streams; see the [TanStack Query guide](tanstack-query/README.md#limitations).

### Calling channels

A channel's callable opens the websocket at once and returns the channel: iterate it for the handler's values and `send` messages to it. It takes only `signal` as an option:

```ts
const adding = remote.live.add({ signal });

const sending = (async () => {
  for (const title of titles) {
    await adding.send({ title }); // typed by the channel's message schema
  }
})();

for await (const todos of adding) {
  this.todos.set(todos); // typed by what the handler yields
}
```

- **Read while you send.** Each side's window fills when the other stops reading: the server stops at 256 values you haven't read, and `send` waits once 32 messages are unread on the server. So read in a loop that runs alongside your sends, as above. Awaiting a batch of sends before reading stalls for good once both windows fill: with a handler that yields once per message, `for (const title of thousandTitles) await adding.send({ title })` followed by the read loop never gets to the loop. Its sends stop after about 290: 256 values wait unread, so the handler stops at its next `yield` and reads no more messages, and the next 32 wait unread on the server. [`connect()`](#following-streams-and-channels-with-connect) always reads, so it can't stall this way.
- **`send`** resolves once the message is handed to the socket, not once the handler has it. Messages sent before the socket opens, or while the server has no room, wait in order: up to 1,024 messages, together up to 1 MiB of JSON (counted as string length, so non-ASCII text can take more bytes). A send that would pass either limit rejects at once with a `RangeError` and isn't sent; the channel and the messages already waiting carry on, and a later send that fits goes through. When nothing waits, a message of any size is accepted, so awaiting each send, as above, never hits the limit. Once handed over, at most 32 messages the handler hasn't read are in flight, so a slow network can't grow the socket's buffer past that. `send` also rejects with the channel's closing error if the channel closes first (an `AbortError` after `signal` aborts, a `TypeError` after the channel ended or the connection closed), with a `TypeError` once the channel is closed, and with a `TypeError` for a message that isn't strict JSON.
- **Iteration** works like a stream's: it ends after the handler's last value, throws the callable's own `RpcError` or an `RpcRedirect` or `RpcNotFound` for a failure, an `AbortError` when `signal` aborts and a `TypeError` when the connection closes early, the server refused the handshake or sent a malformed frame. Values that arrive before you read them are kept, up to the server's window; aborting `signal` drops the ones not read yet, also after the handler ended. Reads may overlap: each settles in order. A channel has one iterator: iterating it twice throws. Leaving the loop early, as `break` does, or aborting `signal` closes the socket, and the handler sees its `messages` end and its `signal` abort.
- **Nothing reconnects for you,** and each call is new: a new request scope, the handler's first value again.

Channels use the browser's `WebSocket`, with the URL resolved against the page as `ws:` or `wss:`, and send the page's cookies. HTTP interceptors don't see them, and an open channel doesn't keep the app from becoming stable. During server rendering a channel fails at once with `FORBIDDEN`, without connecting. TanStack Query options aren't generated for channels.

### Following streams and channels with `connect()`

A stream's or channel's callable also has `connect()`, which follows it as signals. Call it in an injection context, such as a field initializer:

```ts
@Component({
  template: `
    <ul>
      @for (todo of todos.value(); track todo.id) {
        <li>{{ todo.title }}</li>
      }
    </ul>
    @if (todos.status() === "failed") {
      <p>Lost the live list. <button (click)="todos.reconnect()">Reconnect</button></p>
    }
    <form (submit)="add($event, title)">
      <input #title required maxlength="200" />
      <button [disabled]="adding.status() !== 'open'">Add</button>
    </form>
  `,
})
export default class Live {
  readonly #route = injectRoute();
  // The server renders the resolver's list; after hydration the stream follows it.
  protected readonly todos = this.#route.remote.live.watch.connect({
    initial: () => this.#route.data().todos,
  });
  protected readonly adding = this.#route.remote.live.add.connect({ initial: () => null });

  protected async add(event: SubmitEvent, input: HTMLInputElement): Promise<void> {
    event.preventDefault();

    try {
      await this.adding.send({ title: input.value.trim() });
      input.value = "";
    } catch {
      // adding.status() and adding.error() say why.
    }
  }
}
```

The options are:

| Option    | Effect                                                                                                                                                                                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `input`   | Read reactively. A change closes the connection and opens a new one; `undefined` keeps it closed with status `"idle"`. Required for a procedure with input, returning its input. A procedure without input connects by default; a function returning `null` connects and `undefined` keeps it closed. |
| `initial` | The value until the first value arrives, read reactively until then; also what the server renders.                                                                                                                                                                                                    |
| `reduce`  | Optional. `(state, value) => state` folds each value into the state, starting from `initial()` for each new call. Without it, the state is the latest value.                                                                                                                                          |

It returns a connection:

| Member        | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`       | A signal of the state. It's kept through failures and reconnects until a value from the new call replaces it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `status`      | A signal of `"idle"` (no input, or on the server), `"connecting"`, `"open"`, `"ended"` (the handler ended) or `"failed"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `error`       | A signal of what failed it while `"failed"`: the procedure's `RpcError` (narrow it with the callable's `isError`), an `RpcRedirect` or `RpcNotFound`, a `TypeError` for a lost or refused connection, or the `Error` `reduce` threw (anything else it throws becomes an `Error` with it as `cause`); `undefined` otherwise.                                                                                                                                                                                                                                                                          |
| `reconnect()` | After `"ended"` or `"failed"`, opens a new call, starting from the handler's first value. Does nothing otherwise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `send()`      | Channels only. Waits while connecting and for the server's room while open, and resolves once the message is handed to the socket. Rejects with a `RangeError`, leaving the connection open, when queuing it would pass 1,024 waiting messages or 1 MiB of their JSON (string length), unless none wait; with a `TypeError` while idle, ended or failed; with the same error `error()` shows when the connection fails while it waits, also when `reduce` throws; and with an `AbortError` when Launch closes the call first, for a new input, `reconnect()` or the injection context's destruction. |

On the server it never connects: `status` is `"idle"` and `value` is `initial()`. In the browser it connects after the next render. It doesn't use `HttpClient` or Angular's pending tasks, so an open connection never keeps the app from becoming stable, and destroying the injection context closes it. It reads every value as it arrives, so channel sends never stall the way they can [when you iterate yourself](#calling-channels).

- A failed connection keeps showing the last value; show `status()` or `error()` next to it so the page doesn't look current.
- Every change of `input` reconnects, without a debounce.
- The first render shows `initial()`, also after hydration, until the first value arrives.
- `reduce` runs untracked and must be pure; what it throws fails the connection.
- A `send` you don't await or catch surfaces its rejection as an unhandled rejection.

### Showing and downloading files

A [file procedure](#files) has `url(input)`, which builds its URL, and calling it fetches the file as a `Blob`, a `File` when the handler named it:

```ts
import { Component, signal } from "@angular/core";
import { injectRoute } from "./route.generated";

@Component({
  template: `
    @for (attachment of attachments(); track attachment.id) {
      <img [src]="content.url({ id: attachment.id })" alt="" />
      <a [href]="content.url({ id: attachment.id })" download>Download</a>
      <button type="button" (click)="check(attachment.id)">Check</button>
    }
    <p role="status">{{ status() }}</p>
  `,
})
export default class Attachments {
  readonly #route = injectRoute();
  protected readonly content = this.#route.remote.attachments.content;
  protected readonly attachments = signal<readonly { id: string }[]>([]);
  protected readonly status = signal("");

  async check(id: string): Promise<void> {
    try {
      const file = await this.content({ id });

      this.status.set(`${file.size} bytes`);
    } catch (error) {
      if (this.content.isError(error) && error.code === "MISSING") {
        this.status.set("That attachment is gone");
      }
    }
  }
}
```

- **`url()`** returns a root-relative string, on the server too, and throws `TypeError` for input that isn't strict JSON. Use it wherever the browser loads the file itself: `<img>`, `<video>`, links. `<a download>` saves the file under its name; a link opened directly shows it, since files are served `inline`.
- **The callable** sends `HttpClient.get` with `responseType: "blob"`, so interceptors and `HttpTestingController` see it, and resolves with the body typed by the response's `Content-Type`. Its rejections are a query's: the procedure's own `RpcError`, `RpcRedirect`, `RpcNotFound`, or Angular's `HttpErrorResponse`. Pass `{ signal }` to abort it. It's refused with `FORBIDDEN` during server rendering.
- **Keep previews on the URL.** The sandbox protects a file opened from its URL, not an object URL you make from the callable's `Blob`, which runs in your page's origin: show HTML, SVG and other active types through `url()`, and use the `Blob` for its bytes, such as a hash, a save or an upload elsewhere.
- **An interceptor's teardown that throws when a call completes without a response** stops that completion inside Angular's `HttpClient`, before Launch sees it, so the call never settles; pass a `signal` to end it.
- **Interceptors don't see URL loads.** `<img>` and links carry cookies, not the headers an interceptor adds; authenticate files with cookies in stages. An `<img>` that fails only fires `error`: call the procedure to read why.

### With TanStack Query

With the `tanstackQuery` generation option, each route's handle also has `queries`, and its copy exports `Queries`: typed query and mutation options and keys for the same namespaces as `remote`, for `@tanstack/angular-query`. See the [TanStack Query guide](tanstack-query/README.md) for setup, keys, invalidation, optimistic updates and hydration.

## Server rendering and hydration

During server rendering, calls run directly on the server with the context created for that page request. Queries are stored in Angular's HTTP transfer cache, so hydration reuses the responses instead of calling the server again. After the app is stable, calls are ordinary HTTP requests, each with a fresh context. Opt a query out with `{ transferCache: false }`. Queries run through [TanStack Query](tanstack-query/README.md) opt out and are transferred by TanStack instead.

The reuse has limits, all of them Angular's transfer cache behaving as designed:

- Only successful responses transfer. A query that fails during server rendering, with a declared error or a framework code, can still leave a rendered page when its caller handles the failure, such as a resolver that turns it into a value. When the browser then calls it again during hydration, as a resolver does that runs on both, it's a new call over HTTP with a fresh context, and the page shows whatever it returns. Each call reaches the handler only when its stages and middleware let it through: a handler both calls reach runs twice, and a stage that refuses both, such as a signed-out check that throws `forbidden()`, keeps it from running at all. A guard or resolver failure that nothing handles renders no page, so nothing hydrates; see the last bullet below.
- The cache serves calls made before the app first becomes stable. RPCs called later, for example from a `@defer` block that hydrates on interaction or when it enters the viewport, go over HTTP.
- Launch relies on your app's transfer cache settings. `withNoHttpTransferCache()`, or a `withHttpTransferCacheOptions` `filter` that rejects `/_rpc/` requests, turns reuse off without any error, and every query runs again in the browser.

Outcomes in a guard or resolver become a redirect or a 404 page with [`rpcNavigationErrors`](#navigating-on-outcomes), and both have caveats:

- A server-rendered not-found page has no transferred response, because only successes transfer, so when hydration calls the procedure again, as a resolver that runs on both does, the call goes over HTTP. As for a failed query, each call reaches the handler only when its stages let it through: a handler that threw `notFound()` on both calls runs twice, a stage that refuses both keeps it from running at all, and a stage that refused only the server's call, as after the remembered-value retry below, lets it run once. A redirect answered as a redirect renders nothing to hydrate: the browser follows it. A redirect followed by a not-found is part of the rendered page's navigation, so hydration makes both calls again when its guards and resolvers do.
- With `urlUpdateStrategy: "eager"` behind a trusted `X-Forwarded-Prefix`, a request that percent-encodes the start of the prefixed path, such as `/moved/m%69ssing` behind prefix `/moved/missing`, still gets Angular's redirect with the 404 instead of its not-found page: an empty 404 with a `Location` header in production, which browsers don't follow, and an error in development. Angular checks the prefix against the raw request, but the router has already rewritten the location.
- After a [remembered value](#remembered-search-keys) caused a not-found, the retry with fallbacks renders in the same request: the response is 200 at the requested URL, with the cookie's deletion, and a page missing anyway still answers 404. A handler that sets a cookie and runs on both attempts sets it twice on the page.
- The retry repeats the navigation, not the request's context. A stage runs once per render and keeps its failure, so a `.context()` stage that refuses because of a remembered value it reads from the request refuses the retry too: that render answers the not-found page with 404. Hydration then calls with a fresh context, after the cookie's deletion, so the browser may show the page with its fallbacks while the status stays 404, and the next visit answers 200. Pass the remembered value to the procedure as input instead, and check it in the handler, as below.
- Any other failure of a guard or resolver during server rendering, such as `FORBIDDEN`, `INTERNAL`, a declared error, or an outcome without `rpcNavigationErrors`, fails the initial navigation. Angular then renders no page and `angular.handle` returns `null`, so your server's fallback answers, such as the example's plain 404, without the cookies calls set during the render. Handle such errors in the route if the page should show something, or throw an outcome instead.

Mutations are refused during server rendering with `FORBIDDEN`, before any stage, middleware, validation or the handler runs. Rendering should only read. Streams are refused the same way, since they don't finish; see [Calling streams](#calling-streams). So are [file](#files) calls, whose bytes don't belong in a page's state; their `url()` renders, and the browser can load it as soon as it parses the server-rendered markup, before the app hydrates.

Stages, middleware and handlers run during server rendering too, with the page request as `request`. A render's calls share one request scope, so each stage runs at most once per render. They run in the server entry's copy of your server code, the one that answers RPCs: Angular bundles the server entry apart from the server application that renders, so a module both import, such as your database client, is loaded once in each, and Launch runs a render's calls in the copy that created its request scope. A page and an RPC therefore see the same module state, such as an in-memory store or a connection pool. The other copy still evaluates the module, so whatever it starts at import time, such as a pool's connections or a timer, starts twice: create those on first use instead. While Angular [prerenders](#prerendering) a page, its calls run in the server application's copy. Their `signal` aborts when the page request aborts, or when `HttpClient` unsubscribes from the call before it settled. Cookies they set go on the page response through Angular's `RESPONSE_INIT`, and headers are dropped; see [Cookies and headers](#cookies-and-headers).

Transferred responses end up in the HTML. Only return data that the user may see, and serve personalized pages with `Cache-Control: private, no-store`.

### Remembered search keys

The router can [remember a search key](../angular-router/README.md#remembered-search-keys), such as a list's page size or filter, and bring it back when the user returns to the page. To render the remembered value on the server, keep it in cookies with `searchCookies()`:

```ts
// src/config.ts (shared by the browser and server apps)
import { rpcNavigationErrors, searchCookies } from "@loozo/angular-launch/angular";
import { provideSearchStorage, routes } from "../generated/routes.generated";

providers: [
  provideRouter(
    routes,
    withNavigationErrorHandler(rpcNavigationErrors({ notFound: createUrl(notFound, {}) })),
  ),
  provideClientHydration(),
  provideSearchStorage(searchCookies()),
];
```

Opening `/todos` with a remembered filter answers `302` to `/todos?filter=…`, and the page renders it on the server and through hydration. Each remembered id is one cookie, `search.<id>`, with `Path=/`, a one-year `Max-Age`, `SameSite=Lax` and `Secure`, sent with every request to your origin. They have no `HttpOnly`, because the browser reads them too, so page scripts can read them: don't remember secrets. `searchCookies({ prefix, maxAge, secure })` changes the name's prefix, the lifetime, and `Secure`, which browsers accept from `http://localhost`; set `secure: false` for plain HTTP elsewhere.

During server rendering, a write goes on the page response next to the cookies your procedures set, and only when the value changes, so pages that change nothing send no `Set-Cookie`. A page that uses a remembered value gets `Vary: Cookie`, on its redirect too, so a shared cache doesn't serve one visitor's page to another; if your cache ignores `Vary`, send `Cache-Control: private` for those pages. Stages and handlers still read the page request's cookies, not what the render wrote. A value whose cookie would pass 4,096 bytes isn't stored, its old value is forgotten, and development builds warn. Prerendered pages have no request, so they render the fallback, and the browser restores after hydration.

A remembered value can stop working, such as a filter that was removed since. Pass it to your procedure as input, and throw `notFound()` from the handler when it no longer exists, as the [example](../../examples/angular-launch/)'s todos page does:

```ts
// src/routes/+authenticated/todos/route.ts (excerpt)
export default defineRoute("todos", {
  parent,
  search: { filter: remembered(withFallback(stringParam, "all"), "todos.filter") },
})
  .remote(({ query }) => ({
    todos: {
      filter: query({
        input: filterSchema,
        handler: ({ input }) => {
          const label = filters.get(input.filter);

          if (label === undefined) {
            throw notFound();
          }

          return { name: input.filter, label };
        },
      }),
    },
  }))
  .resolve({ filter: ({ remote, search }) => remote.todos.filter({ filter: search.filter }) })
  // The resolver reads search, so it runs again when only the search changes.
  .runGuardsAndResolvers("paramsOrQueryParamsChange");
```

[`rpcNavigationErrors`](#navigating-on-outcomes) then forgets the value and renders `/todos` with the fallback in the same request, answering 200 with the cookie's deletion. A check in a `.context()` stage doesn't recover that way, since a stage keeps its failure for the whole render ([Server rendering and hydration](#server-rendering-and-hydration)).

### Prerendering

A page Angular prerenders at build time can call queries:

```ts
// src/rendering.ts
export const rendering: ServerRoute[] = [
  { path: "about", renderMode: RenderMode.Prerender },
  { path: "**", renderMode: RenderMode.Server },
];
```

Angular prerenders without a request, so Launch creates the page's request scope from a cookie-less `GET` of the page's URL, and every call in that render shares it. A prerendered page shows what an anonymous visitor would see: a stage or middleware that needs a signed-in user refuses, and that fails the build.

Every call made while prerendering must succeed. With [`finishLaunchRendering`](#4-wire-the-browser-and-server-apps) in place, the build fails and names the call when one answers with anything but a result: a declared error, a framework code (such as `FORBIDDEN` from a stage or middleware, or for a mutation or stream), `notFound()` or `redirect()`. It also fails when a call sets a cookie, since a prerendered page is a file with no response to carry it, and when a context stage throws: the error names the stage's route and has the stage's error as its `cause`. Without it, Angular can write the page with the failure rendered into it, or skip the page and still report success.

Launch checks once the app is first stable, which covers calls from guards, resolvers and rendering. That's the last point where a render can still fail: Angular runs `BEFORE_APP_SERIALIZED` hooks afterwards and only logs their errors. So a call made later, such as one awaited in such a hook, isn't checked, and the page is written whether it fails or sets a cookie. Don't make Launch calls there.

The results reach the browser inside the page, as during server rendering: through Angular's transfer cache, or TanStack's hydration. Loading the page makes no RPC. Every call after that, such as a refetch, an invalidation or a client-side navigation to the page, is an ordinary HTTP request to your server, with the visitor's own request scope. So:

- Queries on a prerendered page should answer the same for everyone. One that reads the user shows the anonymous answer in the HTML, then the visitor's after its next call.
- Everything a prerendered call returns is in a file served to every visitor.
- The app still needs its server. A static deployment (`outputMode: "static"`) can't answer `/_rpc/`, so there, a client-side navigation to a prerendered page that calls an RPC fails.
- Context stages run at build time, at most once per prerendered page, in Angular's prerender workers, so whatever they use, such as a database, must be reachable from the build. The request's URL has the page's path on a local origin Angular picks, such as `http://localhost:<port>`; don't build absolute links from it.
- `ng serve` renders prerendered routes on every request the same way, anonymously whatever cookies the browser sends.
- With [translated URLs](#translated-urls), prerendered calls run in that locale's server app, so `createUrl` in a procedure returns the locale's words there, unlike on a live server.
- Angular's prerender timeout doesn't reach handlers: their `signal` aborts when the render's application is destroyed, or when `HttpClient` unsubscribes from the call.

Blocking initial navigation (`withEnabledBlockingInitialNavigation`) works with `finishLaunchRendering`. With it, Angular also runs the initial navigation to `/` while it discovers your routes at build time, so resolvers on the routes that match `/`, such as the root route's, make their calls then, once, with the anonymous context. A call refused there, such as one that needs a signed-in user, doesn't fail the build: Angular logs the error and still finds every route. Pages you prerender still fail the build for it, as above, and server-rendered pages make the call again with each visitor's context. Angular documents blocking initial navigation for server rendering without hydration, and Launch apps hydrate: hydration is what enables the HTTP transfer cache.

## Translated URLs

The router can [translate static URL segments](../angular-router/README.md#translated-urls) per Angular localize build, so the German build serves `/de/anmelden` where the source build serves `/en/sign-in`. A Launch app turns it on in its application builder, and Launch then also puts every RPC redirect in the page's language: a German visitor sent to sign in lands on `/de/anmelden`, whether the redirect reaches them through a call in the browser or as the 302 that answers a server-rendered page.

Set it up in this order:

1. Turn on `translateSegments` with Angular's `i18n`, `localize` and the `@angular/localize/init` polyfill, as the router's guide describes, and add `"types": ["@angular/localize"]` to the app tsconfig. With several locales, serve one at a time from a development configuration such as `"localize": ["de"]`: Angular's dev server doesn't localize a multi-locale `localize: true` build.

   ```jsonc
   // angular.json (excerpt)
   "i18n": { "sourceLocale": "en", "locales": { "de": "src/locale/messages.de.xlf" } },
   "build": {
     "builder": "@loozo/angular-launch:application",
     "options": {
       "translateSegments": true,
       "localize": true,
       "i18nMissingTranslation": "error",
       "polyfills": ["@angular/localize/init"]
       // …the rest as in Setup
     }
   }
   ```

2. Import `server.generated` in `server.ts` before any import that reaches a route: an authored module that imports a `destination.generated.ts` or `route.generated.ts`, directly or through other modules. The setup above already does. Angular runs no polyfills in the server entry, so `server.generated.ts` first installs a `$localize` that returns each message's source text, and any destination copy evaluated before it fails the build, or the server's start, with `ReferenceError: $localize is not defined`.

   The server entry must stay in the source language: if something else installs a `$localize` there first that translates, such as `loadTranslations` or a catalog loaded at runtime, Launch keeps it, and redirects are then built from translated words. That isn't supported. A word the page's build doesn't know stays as it is, so the German page can't match the URL; and a translated word that happens to be another route's canonical word is translated again, which reaches the wrong page: with `sign-in` → `anmelden` and a route whose canonical word is `anmelden`, a German visitor sent to sign in lands on that route's German path instead.

3. Add `provideRedirectTranslation()` from the generated `redirects.generated.ts` to the config both apps share. Generation fails until some application file imports it; it can't check that both the browser and the server app install it, so put it in `config.ts`, which `config.server.ts` merges:

   ```ts
   // src/config.ts
   import { provideRedirectTranslation } from "../generated/redirects.generated";

   export const config: ApplicationConfig = {
     providers: [
       provideHttpClient(),
       provideClientHydration(),
       provideRouter(
         routes,
         withNavigationErrorHandler(rpcNavigationErrors({ notFound: createUrl(notFound, {}) })),
       ),
       provideRedirectTranslation(),
     ],
   };
   ```

   An app that leaves it out redirects German visitors to the source-language path, which the German build can't match: navigation stays where it was, and the server answers a guarded German page as if it had no page.

Procedures don't change. `redirect(signIn, {})` builds the source-language URL on the server, whose code Angular never localizes, and the redirect frame also lists which of its path segments, counted from 0, are static words: `{ "redirect": { "to": "/sign-in", "words": [0] } }`. The page's own build, in the browser or rendering a live request, swaps those segments for its words when its generated client recognizes the frame, so `RpcRedirect.to` is `/anmelden` in the German build: exactly what `createUrl(signIn, {})` returns there. Parameter and catchall values, the search and the fragment stay as they are, as they do in that build's `createUrl`.

A destination in a [named outlet](../angular-router/README.md#named-outlets) counts its anchor's segments first, then its group's, and its outlet name is never a word, even when it's spelled like one. `redirect(item, { params: { team: "products", id: "3" } })` for `item/$id` in the `detail` outlet below `teams/$team` is `{ "to": "/teams/products/(detail:item/3)", "words": [0, 2] }`; the German build makes it `/mannschaften/products/(detail:artikel/3)`, and `/(chat:chat/7)` at the root becomes `/(chat:plaudern/7)`.

Which page a translated URL reaches is the router's: Launch's redirect equals the German link byte for byte, and generation rejects a catalog that puts one route's translated path under a catchall Angular tries first, where the source words don't ([Translated URLs](../angular-router/README.md#translated-urls)).

What stays in the source language:

- The wire frame, and what every `HttpInterceptor` sees of it, in the browser and during server rendering. With the option on, an interceptor or a test that compares redirect bodies exactly sees `words` too.
- URLs inside search values: `redirect(signIn, { search: { next: createUrl(todos, {}) } })` sends the visitor on to the source-language `next` after signing in, which the German build can't match. Pass an id instead and build the URL in the page.
- URLs a procedure returns as data, sets in a `Location` header through `response`, logs, or sends by email or webhook, and redirects your `server.ts` issues itself. While prerendering, procedures run in the localized server app, so `createUrl` there returns that locale's words: return ids and build URLs in the page.
- [`callProcedure`](#testing-handlers-stages-and-middleware) results, which never carry `words`.

A browser still running the client of a build from before the option was turned on doesn't recognize a frame with `words` and rejects with Angular's `HttpErrorResponse` until it reloads.

**Language switcher and hreflang.** The router's `localeUrls(destination, values)` and the active route's `localeUrls` signal work in a Launch app as they do with the router's own builders: Launch's application and serve builders hand the router every configured locale's base href and words, from the catalogs generation just checked, so the German sign-in page `/de/anmelden` links to `/en/sign-in`. Use the router's [switcher and hreflang snippets](../angular-router/README.md#translated-urls) as they are; its rules for which locales are listed, what's carried and when the list is empty apply unchanged. Live server rendering, prerendering and the browser all see the same list. A localized build gets it without `translateSegments` too, with your source words under each locale's base. The builders pass it as Angular's `define.loozoRouterLocales`, so that key is reserved in your own `define`, in the build and the serve options; every other entry, `__proto__` included, passes through unchanged. Under `ng serve`, Angular's dev server then copies the serve options' `define` onto the build target's by assignment, so when the build target has a `define` of its own, a `__proto__` entry only the serve options define is lost; put it in the build target's `define` to keep it.

`ng serve` also watches the catalogs: an edit runs the router's per-locale checks again and logs a `Locale de: …` error without stopping the server. Angular's dev server applies a catalog at its next rebuild, not at the edit. A single-locale `ng serve` (`"localize": ["de"]`) gets the switcher's list with its own locale at the dev server's unprefixed base, `/anmelden`, and the list keeps the words `ng serve` started with: after an edit that changes them, it logs `Locale words changed (route.segment.guarded in de). Links from localeUrls keep the words ng serve started with until you restart it.` Restart it to refresh the list. The other locales' links point at builds this dev server doesn't serve, so check them in a production build.

## Testing

Point Angular's unit-test builder at the Launch application target, the same way `ng new` points it at the official one:

```json
"test": {
  "builder": "@angular/build:unit-test",
  "options": { "buildTarget": "app:build", "tsConfig": "tsconfig.spec.json" }
}
```

`ng test` doesn't run generation; it uses the generated files already on disk. After you add, move or remove routes or procedures, run `ng build` first, or keep `ng serve` running. `ng test` warns that the `buildTarget` uses `@loozo/angular-launch:application`, "which is not supported". The warning is expected: the unit-test builder reads the target's options, and Angular ignores Launch's own ones.

Give specs their own `tsconfig.spec.json` with `"types": ["vitest/globals"]`, and exclude `src/**/*.spec.ts` from the application tsconfig, which also keeps them out of generation's type check. With `vitest/globals`, the imports from `vitest` below are optional.

The specs below run in this package's CI against the [snippets app](snippets/), whose `todos` route has a `list` query and a `complete` mutation with a declared `NOT_FOUND`, behind a `signedIn` stage.

### Testing components and resolvers

A route's client needs only `HttpClient`: a query or mutation is a `POST /_rpc/<namespace>/<procedure>` with the body `{ "input": … }`, `null` for a procedure without input. So Angular's HTTP testing providers work, and `HttpTestingController` answers the calls. `injectRoute()` needs its route's record at or above the component's `ActivatedRoute`, so test a page, or a component inside one, through the router: navigate with `RouterTestingHarness` over the generated routes, answer the resolver's calls, then use the page's `route.remote` or the component it rendered:

[src/routes/todos/todo-item.spec.ts](snippets/src/routes/todos/todo-item.spec.ts)

Answer a call with what the server would send:

| Outcome             | Body                                                                                     | Status           |
| ------------------- | ---------------------------------------------------------------------------------------- | ---------------- |
| Result              | the result                                                                               | 200, the default |
| Declared error      | `{ error: { code, message, data } }`, with the declared `message`                        | the declared one |
| `INVALID_INPUT`     | `{ error: { code: "INVALID_INPUT", message: "Invalid RPC input", data: { issues } } }`   | 400              |
| `FORBIDDEN`         | `{ error: { code: "FORBIDDEN", message: "RPC forbidden", data: null } }`                 | 403              |
| `RPC_NOT_FOUND`     | `{ error: { code: "RPC_NOT_FOUND", message: "RPC not found", data: null } }`             | 404              |
| `PAYLOAD_TOO_LARGE` | `{ error: { code: "PAYLOAD_TOO_LARGE", message: "RPC payload too large", data: null } }` | 413              |
| `INTERNAL`          | `{ error: { code: "INTERNAL", message: "Internal server error", data: null } }`          | 500              |
| `redirect()`        | `{ redirect: { to } }`, plus `words` with [translated URLs](#translated-urls)            | 303              |
| `notFound()`        | `{ notFound: null }`                                                                     | 404              |

The table is the wire format of the Launch release you test against, which isn't part of the [contract](#versions), so a test that answers with it may need updating after an upgrade. Pass the status as `flush(body, { status, statusText })`. The client recognizes an error only when its code, status and message all match, the procedure's declaration for a declared error and the table for Launch's own codes, and its data has the shape shown. A failing status whose body is neither a recognized error nor an outcome rejects with Angular's `HttpErrorResponse`, so a mistyped message makes `isError` false without any other sign. A body flushed with a success status is a result, whatever it contains.

A resolver calls its procedure while Angular navigates. Navigate through the generated routes with `RouterTestingHarness`, as the [router's guide](../angular-router/README.md#testing-pages) shows, and answer the call while the navigation waits for it:

[src/routes/todos/route.spec.ts](snippets/src/routes/todos/route.spec.ts)

A mutation whose input holds a [`File`](#file-inputs) sends a `FormData` body, not `{ input }`, so for those calls `req.request.body` in `HttpTestingController` and in interceptors is a `FormData`; its layout is the release's wire format too.

A [file](#showing-and-downloading-files) call is a `GET` of its `url()` with `responseType: "blob"`: flush a `Blob` with `{ headers: { "content-type": …, "content-disposition": … } }` for a result, and a failure's body above as a `Blob` of its JSON text with its status.

[Streams](#calling-streams) and [channels](#calling-channels) use the browser's `fetch` and `WebSocket`, not `HttpClient`, so `HttpTestingController` doesn't see them. A component that uses `route.queries` also needs the TanStack providers; see the [TanStack Query guide](tanstack-query/README.md#setup).

### Testing handlers, stages and middleware

To test a procedure, call it with `callProcedure` from `@loozo/angular-launch/testing`. Pass the authored route, the default export of its `route.ts`, one of the route's own namespaces, the procedure's name and the context your root route's stage returns. The root stage doesn't run, so what it provides, such as the user or a database client, can be a fake. The rest of the [call order](#middleware) runs as on the server: the stages below the root, the route's middleware, input validation, the procedure's middleware and the handler.

[src/routes/todos/procedures.spec.ts](snippets/src/routes/todos/procedures.spec.ts)

- The call settles to one of these shapes, which are `callProcedure`'s own and part of the contract even where they match the wire table above: `{ status: 200, result }`, `{ status, error: { code, message, data } }`, `{ status: 303, redirect: { to } }` (never with `words`, even in a [translated](#translated-urls) app: `to` is whatever `createUrl` gives in the graph the test imports) or `{ status: 404, notFound: null }`. It also has `cookies`, the `Set-Cookie` values the call set, and `headers`, the headers it set. Narrow with `"error" in call`, then by `call.error.code`, to reach a declared error's typed data. An unexpected failure is `INTERNAL`, and Launch logs it with `console.error` as the server does.
- Under an [Effect root](#effect-4), supply `runtime` alongside `context`. Child stages, middleware and the handler use that runtime. Launch never selects the application runtime implicitly.
- `context`, `input` and the result are typed from the route: `context` as the root route's stage returns it (`{}` without one), so input the schema refuses needs a cast. A mutation's `input` takes [`File`s](#file-inputs) as they are, such as `new File(["hello"], "a.txt", { type: "text/plain" })`; each reaches the schema as a plain `File`, as over HTTP. No body is read, so `maxBodyBytes` doesn't apply.
- Stages, middleware and the handler receive a `POST` to `http://localhost/_rpc/<namespace>/<procedure>` without a body as their `request` (a `GET` of the file URL for a [file procedure](#files), below). Pass `request` to give them your own, with headers or an abort signal. A body you give it starts unread, and the callbacks share it: the first read uses it up, so read a clone to leave it for the next. Over HTTP Launch has already read a `POST`'s body, so a read that passes here throws `TypeError` there (a file `GET`'s bodyless request isn't consumed: `bodyUsed` stays false and `clone()` works), and the call answers `INTERNAL` unless the code catches it (a stream that already started ends with an error event instead).
- A [file procedure](#files) settles to `{ status: 200, result }` with the `Blob` the browser would get: a `File` with the same name when the handler returned a named `File`, typed as Launch would serve it, so an empty or invalid type reads `application/octet-stream`. Its default `request` is a `GET` of its URL, and no site or destination check applies. `headers` holds the handler's own, such as its `Cache-Control`.
- A namespace belongs to the route whose `.remote()` declares it: call an ancestor's namespace through the ancestor's route. Streams and channels can't be called this way.
- The root route is the topmost route that uses `.effect()`, `.context()`, `.use()` or `.remote()`, normally `src/routes/route.ts`.
- Specs import `route.ts`, which application code mustn't. That's fine because the application tsconfig excludes them, as above.

`callProcedure` skips what only an HTTP request goes through: the host, origin and method checks, and the root stage. To test those too, call the generated `handleRequest` with a web `Request`, as your server does, and assert on the status and body the browser would get. The body is the wire format of the release you test against, which can change in any release:

[src/routes/todos/http.spec.ts](snippets/src/routes/todos/http.spec.ts)

- Run the file in Node with `// @vitest-environment node`: it's server code. Angular's unit-test builder otherwise runs specs in a DOM emulation, happy-dom when it's installed and jsdom if not. happy-dom's `Request` drops the `Origin` header, so Launch's [cross-origin check](#cross-origin-requests) would refuse every call with `FORBIDDEN`.
- Send `Origin` with the request URL's origin, and pass a matching `allowedHosts`.
- The call uses your real stages and what they import. Angular's unit-test builder rejects `vi.mock()` for relative imports, so you can't replace a module a stage imports, such as your database client.

A standalone stage is a function of `StageArgs`, so you can test it on its own with a context you build; a middleware's `run` likewise takes the call's arguments and a `next` you watch:

[src/auth.server.spec.ts](snippets/src/auth.server.spec.ts)

`forbidden()`, `notFound()` and `redirect()` throw plain `Error`s, not types a test can check, so a test that calls a stage directly checks that it threw. To check which outcome it answered with, call a procedure behind it with `callProcedure`, as `procedures.spec.ts` above does for `FORBIDDEN`.

## Deploying

With `outputMode: "server"`, `ng build` writes the browser files and a bundled server:

```text
dist/<app>/
├── browser/            scripts, styles and index.csr.html
└── server/server.mjs   your server.ts with Angular, Launch and their dependencies
```

Copy `dist/<app>` to the host and start the server with Node:

```sh
PORT=8080 NG_ALLOWED_HOSTS=example.com node dist/<app>/server/server.mjs
```

The server bundle includes your dependencies by default, so the host doesn't need `node_modules`. The server reads two environment variables:

| Variable                 | Effect                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NG_ALLOWED_HOSTS`       | Comma-separated hostnames allowed for pages and RPCs. The server entry above reads it and passes the list to both; it defaults to `localhost` there. Other hosts get a 400.                  |
| `NG_TRUST_PROXY_HEADERS` | Read by `AngularNodeAppEngine`: comma-separated `Forwarded` and `X-Forwarded-*` headers that Angular should trust. Set it only behind a proxy that overwrites those headers. Off by default. |

Before exposing the server, limit what reaches it in the host or a proxy in front of it: request body read time, request target and header size, concurrent connections, and concurrent in-flight requests, open streams and channels, per client and in total. Over HTTP/2 one connection carries many requests, so a connection cap alone doesn't bound them. Launch sets none of these. It reads an RPC's body before any stage runs, so authentication in your stages can't stop an upload, and each open stream or channel holds its connection, or HTTP/2 stream, for as long as it runs. Body-parsing middleware isn't the place for the limit: it consumes the body `handleRequest` reads. The [threat model](SPEC.md#threat-model) lists what else the host and your stages own.

A proxy in front must pass `Origin`, `Sec-Fetch-Site` and `Sec-Fetch-Dest` through unchanged, and must not cache `private` responses: a [file](#files) URL's checks read those headers, and its response varies on them. A file's input travels in its URL, which the host limits before Launch sees it: Node refuses a request target and headers over 16 KB (`maxHeaderSize`) with 431, Deno over about 64 KB with 400, and `wrangler dev` over about 64 KB with 414 or 500.

### Request body size

`handleRequest` keeps at most `maxBodyBytes` of an RPC's body, 10 MiB (10,485,760 bytes) by default, and answers a larger one with `PAYLOAD_TOO_LARGE` (413) before any stage runs. Its reader sees at most the chunk that crosses the cap, drops it and stops; on Node one more chunk may already have been pulled from the connection when it stops. It covers every query, mutation and stream, JSON or [file upload](#file-inputs), so a JSON body over the cap is refused too. Pass your own to `handleRequest`:

```ts
const rpc = await handleRequest(web, { allowedHosts, maxBodyBytes: 25 * 1024 * 1024 });
```

- **Not a positive safe integer** (`0`, `NaN`, `Infinity`, a fraction): `handleRequest` rejects with a `RangeError` on every request, so the mistake shows on the first one.
- **When a digits-only `Content-Length` whose value exceeds the cap reaches Launch**, the body is refused before Launch reads any of it. In our tests, Chromium's `FormData` uploads over HTTP/1.1, sent straight to Node, Deno and workerd, carried one and the 413 reached the browser; over HTTP/2 straight to Node, it didn't (below). Other browsers and proxies weren't tested. **Without one**, such as a chunked upload, Launch reads until the cap, stops and refuses; the client may then see the connection reset or closed, or a proxy's own error, instead of the 413, depending on the host. A proxy that re-chunks uploads puts browser uploads on that path too. Either way the server refused the body, so treat a failed oversized upload as refused (see [Calling RPCs](#calling-rpcs)).
- **On Node over HTTP/1.1**, the browser keeps sending the body Launch refused and only sees the 413 once Node's keep-alive timeout closes the socket, about 6 seconds later, unless the server closes the connection: the `connection: close` line in the [server entry](#4-wire-the-browser-and-server-apps) does that. Served over HTTP/2 directly (`node:http2`), Chromium didn't receive an early 413 within 12 seconds in our tests, although Launch had refused the body without reading it; the cause isn't known. Limit bodies in a proxy in front of Node there.
- **Memory.** A body is held in memory up to the cap, then parsed, which takes a few times its size while it runs; the cap bounds each request, and the host bounds how many run at once. Proxies have their own body limits, such as nginx's `client_max_body_size` (1 MB by default): raise them to match.

Launch calls `/_rpc/<namespace>/<procedure>` from the root of the domain, even when the app has a different `<base href>`. If the app is served under a path prefix, route `/_rpc/` to the same server.

Browser tabs opened before a deploy keep calling the procedures they were built with. After you rename a namespace or procedure, or change an input schema, those calls fail with `RPC_NOT_FOUND` or `INVALID_INPUT` until the page reloads. The same applies while old and new servers run side by side during a rolling deploy.

Launch supports three server runtimes: Node, and Deno and Cloudflare's workerd with a [platform-neutral build](#deno-and-cloudflare-workers). CI checks each with the [example app](../../examples/angular-launch/README.md) in Chromium: pages, RPCs, streams and channels on its built Node server, and on its platform-neutral build on Deno, in Deno's default abort mode and with `--unstable-no-legacy-abort`, and on workerd under `wrangler dev`. Channels have also been checked by hand on the built Node server and under `ng serve` in Firefox and WebKit. Deployed Cloudflare Workers and Durable Objects aren't covered by CI; a stream's abort was checked there once by hand ([Cloudflare Workers](#cloudflare-workers)).

### Streams behind proxies

Stream responses carry `Cache-Control: private, no-store, no-transform` and `X-Accel-Buffering: no`, which tell compression middleware that honors `no-transform` and buffering proxies such as nginx to pass them through as they're written. Go's reverse proxy, which Tailscale Serve uses, passes `text/event-stream` responses through as they're written anyway. Each open stream holds a connection: over HTTP/1.1, browsers open at most 6 per origin, so several open streams can hold up other requests. Over HTTP/2, usually with HTTPS, they share one connection.

### Channels on Node

Channels arrive as websocket upgrades, which Node hands to the HTTP server's `upgrade` listeners instead of its request handler. `createUpgradeHandler` from `@loozo/angular-launch/node` turns the generated `handleUpgrade` into such a listener. Create it once, at your server module's top level, and attach it to the server that serves the app: with Express, the server `app.listen()` returns, as in the [server entry](#4-wire-the-browser-and-server-apps); with plain Node:

```ts
// src/server.ts
import { createServer } from "node:http";
import { createUpgradeHandler } from "@loozo/angular-launch/node";
import { handleUpgrade } from "../generated/server.generated";

const upgrade = createUpgradeHandler((request) => handleUpgrade(request, { allowedHosts }));

if (isMainModule(import.meta.url)) {
  const server = createServer(reqHandler).listen(port);

  server.on("upgrade", upgrade);
}
```

Pass `handleUpgrade` the same `allowedHosts` and `allowedOrigins` as `handleRequest`: it checks [hosts](#hosts) and [origins](#cross-origin-requests) the same way, before a context exists. The listener builds a web `Request` from the upgrade (the protocol from the socket, the host from `Host`; like Angular's default, it trusts no proxy headers), writes refusals to the socket as plain HTTP responses, and accepts the rest with [`ws`](https://github.com/websockets/ws), with the call's headers and cookies on the `101`. Upgrades outside `/_rpc/` are left to the server's other `upgrade` listeners. It pings each open socket every 15 seconds and drops one that doesn't answer, and closes a socket whose message is over `maxPayload` bytes with 1009, which the client sees as a `TypeError`:

```ts
createUpgradeHandler((request) => handleUpgrade(request, { allowedHosts }), {
  maxPayload: 64 * 1024, // defaults to 1 MiB
});
```

Under `ng serve`, `listen` doesn't run, so your code never attaches the listener. Launch's serve builder forwards channel upgrades to it instead, through an experimental Angular dev-server API, so this forwarding isn't part of Launch's [contract](SPEC.md#stability) and may change with Angular: on the dev server's first request it adds one `upgrade` listener to the dev server, which passes `/_rpc/` upgrades to the latest listener `createUpgradeHandler` created and leaves every other upgrade, such as Vite's live-reload socket, to the dev server. The dev server loads your server module with the first request that reaches your server, such as a page, and again with the first such request after you edit server code; each load creates a new listener, which takes over. Rebuilding alone doesn't load it. With live reload, the default, the reload that follows a server edit is that request, so the reloaded page's channels reach the new code. With `--live-reload=false`, or for an upgrade sent before any page request since the rebuild, the previously loaded module keeps answering until a page request loads the new one. Channels already open stay on the code they started with. A channel upgrade that arrives while no listener exists, because the module hasn't loaded yet or creates none, is answered with a plain-text 503, and the dev server logs one warning naming `createUpgradeHandler`; the client sees a `TypeError`. An upgrade that arrives before the dev server has answered any request isn't forwarded, which doesn't happen in a browser, since the page loads first.

- **Memory:** an open channel holds about 1 MiB of unsent frames plus one value of any size, and 32 unread messages of up to `maxPayload` each. To keep to that, while the socket buffers 1 MiB or more the listener answers only a caller's latest ping, once the buffer drains; browsers don't ping. The final frame isn't held back, so keep the values and error data your procedures send to a size you're happy to buffer. How many channels may be open at once, and how large an upgrade request may be, is up to your host or proxy.
- **Leaving early:** a client that leaves while the context or middleware still run ends the call before its handler starts when its browser closes the connection (Chromium and WebKit do); Firefox's leaving isn't noticed until the upgrade is accepted, when the socket closes at once.
- **HTTP/2:** Node's `http2` server doesn't accept websockets over HTTP/2 (RFC 8441) by default. Browsers then open the channel over HTTP/1.1, so serve that too.
- **Other frameworks:** the listener needs the Node `upgrade` event. Express and plain Node give it as shown; Hono's `@hono/node-server` needs its own upgrade wiring, which isn't covered here.

### Hosts

`handleRequest` checks the hostname of the request URL before anything else, matching `allowedHosts` the way Angular does: exactly, `*.example.com` for subdomains only, or `*` for any host. RPCs for other hosts get a plain-text 400 `Host not allowed`, as Angular answers pages, and the hostname is logged. An empty list refuses every RPC.

Passing `allowedHosts` to `AngularNodeAppEngine` replaces its own read of `NG_ALLOWED_HOSTS`, which is why the server entry reads the variable itself. `security.allowedHosts` in `angular.json` still applies to pages only: Angular builds it into an internal manifest that `handleRequest` can't read, so list RPC hosts in the server entry. Under `ng serve`, Vite's host check covers `/_rpc/` as well.

### Cross-origin requests

A `POST` RPC (a query, mutation or stream) is answered only when `handleRequest` can prove it comes from the app's own origin or one you list in `allowedOrigins`. The rest get `FORBIDDEN` (403), logged with the reason, before a context is created:

1. An `Origin` listed in `allowedOrigins` passes.
2. Otherwise, if the request has `Sec-Fetch-Site`, it must be `same-origin`. `same-site` (a sibling subdomain), `cross-site` and `none` are refused.
3. Otherwise, if it has `Origin`, that must equal the request URL's origin.
4. A request with neither header is refused. There's no `Referer` fallback and no opt-out.

Launch's browser client always sends one of the two headers. curl, scripts, Node's `fetch` and server-to-server callers send neither, so they must send `Origin` with the app's origin. Browsers send `Sec-Fetch-Site` only to HTTPS and `localhost`, so a plain-HTTP deployment on any other hostname relies on `Origin` matching the request URL. Behind a proxy that rewrites `Host`, that URL isn't the public one, and those calls are refused until you list the public origin:

```ts
const rpc = await handleRequest(web, { allowedHosts, allowedOrigins: ["https://app.example.com"] });
```

List a sibling site's origin the same way to pass Launch's check. For HTTP RPCs and streams that isn't enough on its own: the browser sends a CORS preflight before the JSON `POST`, which Launch refuses, so your host must answer it and add CORS headers to responses. Channels need no CORS, and neither does a mutation with [files](#file-inputs): `multipart/form-data` needs no preflight, so a listed origin's pages send one with the user's cookies, though reading the response still needs your CORS headers. For the same reason a plain HTML form on any site can post `multipart/form-data` to `/_rpc/` with the user's cookies; only the checks above refuse it, before Launch reads its body. Only HTTP requests are checked: calls made during server rendering carry the page request, whose `Sec-Fetch-Site` is `cross-site` or `none` on an ordinary navigation, and run without these checks.

A [file](#files) `GET` follows its own rule instead, since same-origin `GET`s carry no `Origin`: a present `Sec-Fetch-Site` other than `same-origin` or `none` and a present script-like `Sec-Fetch-Dest` are refused with `FORBIDDEN`, and a request without them passes. `allowedOrigins` doesn't apply, so a listed sibling's page can't embed or read a file when its browser sends `Sec-Fetch-Site`. Where browsers send no Fetch Metadata, such as plain HTTP on a hostname other than `localhost`, a file URL has no cross-site protection beyond your stages: a sibling's request passes, and the type you serve is what keeps a file from loading as a script, while the response's sandbox still keeps an HTML or SVG document opened from it from running script.

### Endpoints outside Launch

Some requests aren't RPCs, such as an upload whose body your server streams on to storage. Downloads and previews fit a [file procedure](#files); a streamed upload still doesn't. Give such an endpoint its own route in your server, and share what the root stage knows about the request through a plain function both call:

```ts
// src/request-context.server.ts
import { db } from "./database.server";
import { sessions } from "./sessions.server";

// Read only headers here, so an endpoint that calls it can still read the body.
export async function requestContext(request: Request) {
  return { db, user: await sessions.authenticate(request) };
}
```

```ts
// src/routes/route.ts
import { defineRoute } from "@loozo/angular-launch";
import { requestContext } from "../request-context.server";

export default defineRoute("", {}).context(({ request }) => requestContext(request));
```

```ts
// src/server.ts, before the Launch middleware
import { requestContext } from "./request-context.server";

// Same-origin only, by Launch's rule for RPCs, which covers /_rpc/ alone.
function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");

  if (site !== null) {
    return site === "same-origin";
  }

  return request.headers.get("origin") === new URL(request.url).origin;
}

app.post("/uploads", async (request, response, next) => {
  try {
    const web = createWebRequestFromNodeRequest(request);

    // Exact names only: `*` and `*.example.com` entries match nothing here.
    if (!allowedHosts.includes(new URL(web.url).hostname)) {
      response.status(400).end();

      return;
    }

    if (!sameOrigin(web)) {
      response.status(403).end();

      return;
    }

    const { db, user } = await requestContext(web);

    if (user === null) {
      response.status(403).end();

      return;
    }

    const upload = await db.uploads.save(user.id, web.body);

    response.status(201).json(upload);
  } catch (error) {
    next(error);
  }
});
```

- **The endpoint owns its checks.** Launch's [host](#hosts) and [origin](#cross-origin-requests) checks, its status codes and body handling apply to `/_rpc/` only, so the endpoint does each itself, as above. Its trusted origins are its own: an origin you list in `allowedOrigins` for RPCs isn't trusted here unless you add it. Limit its body size and read time like any other request (see [Deploying](#deploying)).
- **No stage runs for it.** The endpoint isn't an RPC call, so Launch runs none of your stages: it gets only what the shared function returns. Repeat what a stage below the root checks, as the `user === null` check above repeats `+authenticated`'s, or share that stage's function the same way. Launch has no API that runs a route's stages outside a call.
- **Each caller runs the function.** The root stage calls it at most once per request scope, as for any stage, and the endpoint once per request.

### Deno and Cloudflare Workers

`ng build` can also write a server bundle that doesn't depend on Node, for Deno and Cloudflare Workers: set `"platform": "neutral"` in the build target's `ssr` option, next to `entry`. Launch's server code uses only web `Request`, `Response` and `WebSocket`, so only your server entry changes. It exports the request handler, and for channels a function that answers upgrades, for the runtime's handler to call:

```ts
// src/server.ts
import { AngularAppEngine, createRequestHandler } from "@angular/ssr";
import type { HandleOptions } from "@loozo/angular-launch/server";
import { createRequestScope, handleRequest, handleUpgrade } from "../generated/server.generated";

const allowedHosts = ["app.example.com"];
const angular = new AngularAppEngine({ allowedHosts });

// The host's waitUntil, from hosts that cancel a request's work once its client leaves.
type WaitUntil = HandleOptions["waitUntil"];

export async function handle(request: Request, waitUntil?: WaitUntil): Promise<Response> {
  const rpc = await handleRequest(request, { allowedHosts, waitUntil });

  if (rpc) {
    return rpc;
  }

  const scope = createRequestScope(request);
  const page = await angular.handle(scope.request, scope);

  return page ?? new Response("Not found", { status: 404 });
}

export const reqHandler = createRequestHandler((request) => handle(request));

export function upgrade(request: Request, waitUntil?: WaitUntil) {
  return handleUpgrade(request, { allowedHosts, waitUntil });
}
```

- Import from `@angular/ssr`, not `@angular/ssr/node`. `AngularAppEngine` doesn't read `NG_ALLOWED_HOSTS` or `NG_TRUST_PROXY_HEADERS`: pass `allowedHosts`, and `trustProxyHeaders` if you're behind a proxy (it's off by default), to its constructor, and the same hosts to `handleRequest` and `handleUpgrade`. List them in the entry as above, or read them from your platform's configuration.
- The bundle neither serves the `browser` files nor starts a server. Serve `dist/<app>/browser` as static files, and hand every other request to `reqHandler` (or `handle`), or to `upgrade` when it asks for a websocket, as below.
- `reqHandler` is what `ng serve` calls, and Angular types it with the request as its only parameter, so the entry exports `handle` too, for a host that passes its `waitUntil` (Cloudflare Workers, below). Node and Deno keep a request's work alive and pass nothing.
- Nothing polyfills Node modules for you, so your stages, handlers and their dependencies must run on the platform. In-memory state lasts only as long as the platform keeps an instance alive.
- `upgrade` resolves to `null` for a path outside `/_rpc/`, which you leave to your other websocket routes, to a `Response` that refuses the upgrade, or to an `Upgrade`: accept a websocket with its `headers` on the `101` response, the call's cookies included, and pass the server side to its `accept`.

The [example app](../../examples/angular-launch/runtimes/) runs its build this way on both runtimes.

#### Deno

```ts
// main.ts, run with: deno run --allow-net --allow-read --allow-env main.ts
import { reqHandler, upgrade } from "./dist/<app>/server/server.mjs";

Deno.serve(async (request) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return reqHandler(request); // after serving dist/<app>/browser
  }

  // Launch's signal follows the request until the upgrade, and aborts if Deno can't finish it.
  const leaving = new AbortController();
  const follow = () => leaving.abort(request.signal.reason);

  request.signal.addEventListener("abort", follow, { once: true });

  const result = await upgrade(new Request(request, { signal: leaving.signal }));

  request.signal.removeEventListener("abort", follow);

  if (result === null || result instanceof Response) {
    return result ?? new Response("Not found", { status: 404 });
  }

  let upgraded: ReturnType<typeof Deno.upgradeWebSocket>;

  try {
    upgraded = Deno.upgradeWebSocket(request);
  } catch (error) {
    leaving.abort(error);

    return new Response("Bad websocket handshake", { status: 400 });
  }

  const { socket, response } = upgraded;

  socket.addEventListener("open", () => result.accept(socket), { once: true });
  socket.addEventListener("error", () => leaving.abort(), { once: true });

  for (const [name, value] of result.headers) {
    response.headers.append(name, value);
  }

  return response;
});
```

By default, `Deno.serve` aborts `request.signal` once a request is answered, and calling `Deno.upgradeWebSocket` aborts it at once, so Launch, which follows that signal until `accept`, would close the channel as soon as it opens. Handing `upgrade` a copy whose signal follows the request only until `upgrade` settles keeps the client's leaving in view while the stages run, and is just as right under `--unstable-no-legacy-abort`, which Deno says becomes the default in an upcoming release. The rest makes sure the call ends when Deno can't finish the handshake: `Deno.upgradeWebSocket` throws for one that Launch doesn't check, such as a request without `Sec-WebSocket-Key`, and a handshake that fails after the `101` is only an `error` event, without `open` or `close`, so the socket goes to `accept` once it opens. Pages, RPCs and streams need nothing more: when a stream's client leaves, its handler's signal aborts, and the handler returns at its next step.

#### Cloudflare Workers

```ts
// worker.ts
import { handle, upgrade } from "./dist/<app>/server/server.mjs";

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    // Keeps each call's cleanup alive after its client leaves.
    const waitUntil = ctx.waitUntil.bind(ctx);

    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return handle(request, waitUntil);
    }

    const result = await upgrade(request, waitUntil);

    if (result === null || result instanceof Response) {
      return result ?? new Response("Not found", { status: 404 });
    }

    const [client, server] = Object.values(new WebSocketPair());

    server.accept();
    result.accept(server);

    return new Response(null, { status: 101, webSocket: client, headers: result.headers });
  },
};
```

```jsonc
// wrangler.jsonc
{
  "main": "./worker.ts",
  // From 2026-11-17, request-signal support is on by default: a request's signal can abort when its client leaves.
  "compatibility_date": "2026-11-20",
  "assets": { "directory": "./dist/<app>/browser" },
  // Angular's server platform imports xhr2 for HttpClient's XHR backend; with the fetch
  // backend, the default since Angular 22, a module exporting `undefined` stands in.
  "alias": { "xhr2": "./xhr2.js" },
}
```

Wrangler serves the files under `assets` and hands every other request to the worker. Use a compatibility date of 2026-11-17 or later. With an older one, add the `enable_request_signal` flag, without which an incoming request's signal never aborts, so a channel whose client leaves while its stages run isn't noticed until the upgrade; and before 2026-04-07, add `web_socket_auto_reply_to_close` too, without which workerd doesn't answer a client's close frame and Launch doesn't either, so the socket stays closing.

- **When a client leaves, Cloudflare may cancel the request's pending work unless `ctx.waitUntil` holds it.** The request's signal can abort, if request-signal support is on (the default from the compatibility date above), and code already queued runs, but without `waitUntil` the timers and I/O the request started may never finish: locally, a stream handler waiting on a timer when its client left never resumed. With `waitUntil` passed as above, Launch hands it one promise per call, which resolves once the call has ended: its stages, its middleware after `next()` (also the work a middleware started with `next()` and didn't wait for, such as a timed-out handler) and a stopped stream's or channel's handler, whose iterator Launch asks to return once: a generator suspended at a `yield` runs its `finally` blocks, and one that never started runs none of its body. On Cloudflare's hosted HTTP Workers, that work keeps running for up to 30 seconds after the client leaves. Calls a page makes while it renders aren't handed over, so a render whose client leaves can still drop their cleanup.
- **Under `wrangler dev`, a stream notices late that its client left.** In our tests on wrangler 4.168.0, with the browser closing the connection just after the first value, an idle stream's handler signal aborted about two keep-alive comments (some 30 seconds) later. In a manual check on workers.dev, as a plain Worker and as a Worker forwarding to a Durable Object, it aborted before the next comment.
- **Flow control:** workerd's `WebSocket` reports `bufferedAmount`, which the server's flow control reads, though Cloudflare doesn't document it.
- **Memory:** a Worker's isolate has 128 MB, and Launch holds an upload in memory up to `maxBodyBytes`, then parses it, which takes a few times its size. A few concurrent uploads near the 10 MiB default can exhaust it, so pass a lower [`maxBodyBytes`](#request-body-size) to `handleRequest` there.
- The CI check runs `wrangler dev` locally. Deployed Workers and Durable Objects aren't covered; only a stream's abort was checked there once, by hand.

### Aborted requests

For HTTP RPCs, Launch gives middleware and handlers a `signal` that aborts when `request.signal` does and, once a stream has started, when the host cancels its response body. Angular's `createWebRequestFromNodeRequest` gives a signal that only aborts while the request body is still arriving, so by the time an RPC handler runs, a client that disconnects no longer aborts it. That's why the server entry above links a signal that aborts when the Node response closes before it finished:

```ts
const closed = new AbortController();

response.once("close", () => {
  if (!response.writableFinished) {
    queueMicrotask(() => closed.abort());
  }
});

const native = createWebRequestFromNodeRequest(request);
const web = new Request(native, { signal: AbortSignal.any([native.signal, closed.signal]) });
```

Pass `web` to both `handleRequest` and `createRequestScope`, so page renders get the same signal. Without this wiring everything works, but query and mutation handlers never see an abort over HTTP, and a [stream](#streams) whose client left before it started runs until it ends by itself. A stream that's already being sent stops either way, since Angular's helper cancels its body when the response closes.

The abort waits a microtask because this listener runs before the one Angular's `writeResponseToNodeResponse` adds for the same `close` event later. Aborting right away fails a stream's body before Angular's helper cancels it, and the helper then logs that failure as `DOMException [AbortError]` whenever a client leaves a stream.

Angular rejects a page render whose request aborted with an `AbortError`. When the response is gone by then, nobody is left to answer, so the server entry returns instead of passing the error to `next`, which would log it. Every other error still reaches `next`:

```ts
if (response.destroyed && error instanceof DOMException && error.name === "AbortError") {
  return;
}
```

### Other server frameworks

`handleRequest` and `createRequestScope` take a web `Request`, so any framework that gives you one works. `AngularNodeAppEngine` also accepts a web `Request`. With [Hono](https://hono.dev) on Node:

```ts
// src/server.ts
import { fileURLToPath } from "node:url";
import { createRequestHandler } from "@angular/ssr";
import { AngularNodeAppEngine, isMainModule } from "@angular/ssr/node";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createRequestScope, handleRequest } from "../generated/server.generated";

const browser = fileURLToPath(new URL("../browser", import.meta.url));
// An explicit list stops Angular reading NG_ALLOWED_HOSTS, so read it here.
const allowedHosts = (process.env["NG_ALLOWED_HOSTS"] ?? "localhost").split(",");
const angular = new AngularNodeAppEngine({ allowedHosts });
const app = new Hono();

app.use("*", serveStatic({ root: browser }));

app.all("*", async (c) => {
  const rpc = await handleRequest(c.req.raw, { allowedHosts });

  if (rpc) {
    return rpc;
  }

  const scope = createRequestScope(c.req.raw);
  const page = await angular.handle(scope.request, scope);

  return page ?? c.notFound();
});

if (isMainModule(import.meta.url)) {
  const port = Number(process.env["PORT"] ?? 4000);

  serve({ fetch: app.fetch, port }, ({ port }) => {
    console.log(`Listening on http://localhost:${port}`);
  });
}

export const reqHandler = createRequestHandler(app.fetch);
```

Export the handler as `reqHandler`; Angular's dev server and build don't look for a default export. Keep `serve`'s `overrideGlobalObjects` at its default: with `false`, `c.req.raw` is Hono's lightweight stand-in rather than a web `Request`, and `handleRequest` answers every RPC with `INTERNAL`. [Channels](#channels-on-node) need their own upgrade wiring with Hono, which isn't covered here. Whether `@hono/node-server` aborts `c.req.raw.signal` when a client disconnects is unverified, so don't rely on handlers seeing an abort there. It serves HTTP/1.1 too, where a [refused upload](#request-body-size) reaches the browser late unless the connection closes; this setup isn't tested for it. Under `ng serve`, `serveStatic` logs that the `browser` directory doesn't exist. That's expected: the dev server serves those files itself.

## Generation

The [builders](#builders) run generation; there's no programmatic API. Both read these options from the application build target:

| Option              | Type       | Description                                                                                   |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------- |
| `tsconfig`          | `string`   | Your app tsconfig, relative to the workspace root (the directory with `angular.json`)         |
| `scanDirectories`   | `string[]` | Exactly one route directory, relative to the tsconfig's directory                             |
| `outDirectory`      | `string`   | Where the app-wide generated files go, relative to the workspace root                         |
| `tanstackQuery`     | `boolean`  | Also add `route.queries`; see [TanStack Query](tanstack-query/README.md)                      |
| `translateSegments` | `boolean`  | Translate static segments per Angular localize build; see [Translated URLs](#translated-urls) |
| `check`             | `boolean`  | Verify generated files without writing them; fails if anything is out of date                 |

The tsconfig, scan directory and output directory must all be inside the workspace. For an app under `projects/todos`, `tsconfig` is `projects/todos/tsconfig.app.json` and `scanDirectories` is relative to that file's directory, such as `["src/routes"]`.

When that tsconfig sets no `rootDir`, TypeScript would check sources against the tsconfig's own directory, such as with an `outDir`, and the scan or output directory lies outside the tsconfig's directory, generation's own type checks use the workspace root as `rootDir`, so an app tsconfig in `config/` reads routes in `src/`. Launch checks the files it generates, so a `rootDir` you set has to cover the output directory too; keeping the output inside the tsconfig's directory avoids the need. When both lie inside, the tsconfig's directory stays the root and TypeScript's own diagnostics apply: a workspace tsconfig with an `outDir` whose sources, generated files included, all sit under `src/` fails generation with TS5011 until you set `rootDir`, such as to `"."`, or drop the `outDir`. The root also decides where TypeScript looks for the source behind a package import that maps to an output path. A `rootDir` you set stays in force, and your tsconfig isn't changed. The router's [What gets generated](../angular-router/README.md#what-gets-generated) has the details.

Generation reads your source without running it. It writes the router's files, with Launch's additions, plus its own:

| File                                    | Contents                                                                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `route.generated.ts` beside each route  | The router's browser copy without the server steps, carrying the route's procedure metadata, `Remote`, `Context` and `remote` on `injectRoute()`; `Queries` and `queries` with `tanstackQuery` |
| `<outDirectory>/server.generated.ts`    | `createRequestScope`, `handleRequest`, `handleUpgrade`, bound to every route with a server step                                                                                                |
| `<outDirectory>/ssr.generated.ts`       | `provideLaunchServer` and `finishLaunchRendering`                                                                                                                                              |
| `<outDirectory>/redirects.generated.ts` | With `translateSegments` only: `provideRedirectTranslation`, every static route word with the router's message for it                                                                          |

Each file carries an ownership marker comment. Generation only replaces or removes files with those exact names and markers where it writes them, fails rather than overwrite an unmarked file or a symlink in their place, and removes stale ones, including the `rpc.generated.ts` files an earlier Launch version wrote beside routes and its `context.generated.d.ts` in the output directory. Generation preserves marked files elsewhere, including another application's output nested in this one's output directory. Unchanged files aren't rewritten. A run that fails validation changes nothing.

By default, `ng add` sets Launch to read your app tsconfig, which includes the output directory recursively. If you copy a route to `generated/fixtures/route.generated.ts`, Launch keeps the copy and checks its imports. A relative import that no longer resolves stops both check and write. Keep test fixtures outside the TypeScript program or exclude the fixtures directory from the tsconfig if nothing imports them.

Only one run generates into an output at a time, among your own processes on this machine: a run started while another holds that output, such as `ng build` during a `ng serve` pass, fails before reading your routes or writing anything, and names the other run's builder, pid and start time. A lock left by a run that was killed, such as by `Ctrl+C`, is normally cleared by the next run. If the run was killed in the instant it was writing its lock, or the error otherwise names a lock or recovery file it can't attribute to a running process, nothing clears it for you: a build keeps failing and a serve keeps waiting until you check that no build or serve of this app is running and delete the file the message names. The lock covers runs of your own user on this machine that use the same temporary directory. Spell each output directory the same way in every target: Launch tells spellings apart, except for letter case and Unicode normalization on Windows and macOS. Files are then written one at a time, with no rollback: a write error partway through, such as an unwritable file, or an interrupted run can leave some files updated and others not. The next successful run repairs them.

Give each file generation can rewrite its own copy. Hard links are unsupported. A write through one path can silently change every other name for that file, even outside the project. Generation sees only the files the tsconfig its `tsconfig` option names includes. If that tsconfig includes routes by wildcard, such as `"src/**/*.ts"`, a route directory whose name starts with a dot, such as `.well-known`, needs its own `include` entry, as the router's [What gets generated](../angular-router/README.md#what-gets-generated) explains.

Before writing, generation type-checks the generated files, your route declarations, and any file that directly imports a generated file, using `skipLibCheck: false`. Other files are left to your Angular build.

Generated browser code contains only names, kinds and error metadata, never your schemas, stages, middleware or handlers: a route copy drops the server steps and the imports only they used, and names their types through an erased `import type` of its own `route.ts`. Keep server-only modules out of anything a page imports at runtime; the example names them `*.server.ts`. Each route copy loads with the record that reads it: a top-level route's with `routes.generated.ts`, in the startup bundle, and a nested route's with its parent's lazily loaded children, as the router's [lazy route children](../angular-router/README.md#lazy-route-children) describes.

A Node host serving static Angular files can import `handleRequest` from `server.generated.ts` without loading `@angular/compiler` or running Angular rendering. Only the Angular server app imports `ssr.generated.ts`. The host evaluates the authored routes and their imports, so keep dependencies that need Angular compilation out of that path. The `ng add` schematic still expects an SSR project.

The app identity comes from the workspace root's `package.json` name and the generation tsconfig's and output directory's paths within the workspace, so route edits and moving the whole workspace don't change it; it changes only when the name or one of those two workspace-relative paths does.

In this release, RPC URLs are `/_rpc/<namespace>/<procedure>`, so moving a route or the generation tsconfig doesn't change them. Everything below `/_rpc/` is wire format, which a release may change, so don't point health checks or other tools at a procedure's URL. The example doesn't commit generated files: every build regenerates them, and its `check` configuration (`ng run todos:build:check`) verifies them without writing.

### Builders

#### `@loozo/angular-launch:application`

All `@angular/build:application` options, plus the generation options above (`tsconfig`, `scanDirectories`, `outDirectory`, and `tanstackQuery`, `translateSegments` and `check`, which default to `false`). It takes those out and passes every other option through unchanged. With `translateSegments`, it reads `localization` from the project's `i18n` and the build's `polyfills`, so it must run as a project target.

The builder runs generation once, then the official application build. Invalid options stop the build before generation starts. Generation errors, including drift with `check: true`, are logged and fail the build before the Angular build runs. `watch: true` is rejected; use the serve builder for watching.

#### `@loozo/angular-launch:serve`

All `@angular/build:dev-server` options, set in `angular.json` or on the command line (`ng serve --port 4300`), plus:

| Option        | Type              | Default  | Description                                                                              |
| ------------- | ----------------- | -------- | ---------------------------------------------------------------------------------------- |
| `buildTarget` | `string`          | required | A target that uses `@loozo/angular-launch:application`. Generation options come from it. |
| `poll`        | `number \| false` | `1000`   | The dev server's file-watch polling interval in milliseconds, or `false` for no default. |

Invalid options stop the serve builder before it generates anything, and so does an invalid build target. The build target must not resolve `check: true`, because serving always writes generated files. The initial generation must succeed before the dev server starts; if it fails, the error is logged and the builder reports a failed build. If another run is generating into the same output, serve waits for it instead (see below).

The builder then watches the scan directory and regenerates when files are added, changed or removed there. Wherever they live, it also checks the generation tsconfig, the configs it extends, the not-yet-created config files TypeScript looks for while resolving them, the package manifests whose `exports` choose a base, the workspace root's `package.json` and, with `translateSegments`, the catalogs every 500 ms, so editing, deleting or recreating one of them starts a pass, also when the watcher misses it, such as a rewrite that keeps the modification time. A change only this check sees starts a pass within about 0.65 s when none is running, timers run on time and no later change restarts the 150 ms delay. A config named through a package-local `#imports` alias in a directory that doesn't exist yet is picked up at the next tsconfig or `package.json` save instead. A pass starts once changes have been quiet for 150 ms, so saving several files at once or renaming a directory normally runs one pass; on Windows, serve also listens for the system's notice of a directory rename, which can settle apart from the watcher's own events and add a pass (router SPEC §13). Passes run one at a time; changes during a pass cause one more, which starts once that pass has finished and the latest change has been quiet for 150 ms, whichever is later. A save can still be read partway through if the writer pauses for longer than 150 ms or the builder misses an edit. A config file or catalog inside the scan directory can reach both the watcher and the check, and rarely runs one more pass when a signal settles after a pass has already started, such as a save during a pass, so a failing edit can log its error twice. A watcher event for adding, changing or removing a template, style, image, font or Markdown file (`.html`, `.css`, `.scss`, `.sass`, `.less`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.svg`, `.ico`, `.woff`, `.woff2`, `.ttf`, `.otf` or `.md`) doesn't regenerate, since generation never reads one as a source; Angular's dev server still rebuilds for it. Such a file still regenerates when it's a symlink or a translation catalog, or when it changes during a pass or after a failed one, and the check above still covers it when it's the generation tsconfig or a config it extends. A failed pass is logged and the server keeps running; the next change retries. When another run, such as a `ng build`, is generating into the same output, serve logs a warning naming it and runs its pass once that run finishes, checking every 500 ms; a serve started during that run starts its dev server then. The same wait applies when the warning names a lock or recovery file to delete: serve carries on once you've deleted it. Other files, such as a server module a stage imports, don't trigger generation: route copies name their types through their route's declaration, not as text, so there's nothing to regenerate, and Angular's build still checks them. A route edit rebuilds twice, once for the edit and once for its regenerated copy, so the first reload can briefly pair new server code with the old copy.

Polling is on by default because Angular 22.2.2's native file watcher misses edits to files inside a renamed directory, which leaves the dev server serving stale output. It costs some idle CPU. Set `"poll": false` in the serve target in `angular.json` to remove Launch's polling default. Angular then uses its own settings, including any `poll` on the build target. A positive number overrides the build target's `poll`. The builder rejects `0`. On the command line, `--poll` accepts milliseconds only. This option configures Angular's dev server. Launch's own watcher uses native file events, and its config check keeps its 500 ms interval.

If Angular keeps serving an old page after you edit a file inside a dot directory such as `.well-known`, restart `ng serve`. This can happen with polling or with `preserveSymlinks` enabled, even when polling is off. The router's [serve builder](../angular-router/README.md#loozoangular-routerserve) describes a native watcher setup that worked on Linux.

After a case-only rename of a route directory, see the router's [serve builder](../angular-router/README.md#loozoangular-routerserve): on some file systems, Angular's dev server needs a restart to pick up later edits inside it.

## Limitations

- On Cloudflare Workers, a handler waiting on a timer or I/O when its caller leaves may never resume. Passing the request's `waitUntil`, as [Cloudflare Workers](#cloudflare-workers) shows, holds an RPC's or channel's work, on Cloudflare's hosted HTTP Workers for up to 30 seconds after its caller leaves; calls made while rendering aren't held.
- [Files](#files) are whole: no `Range` requests, no `HEAD`, and always `inline`, so a download is the page's `<a download>` or the callable's `Blob`. Interceptors don't see a file URL the browser loads itself.
- Streams and channels don't reconnect or resume on their own (`connect()` reconnects when asked or when its input changes), and HTTP interceptors don't see them. Channels carry strict JSON text only, one call per socket, with no acknowledgements.
- Beyond hydration, the only query cache is TanStack Query's, through the optional [integration](tanstack-query/README.md#limitations), which has its own limitations. Optimistic updates and invalidation are TanStack's too, as its guide [shows](tanstack-query/README.md#optimistic-updates); Launch adds no helpers for them. Without it, nothing is invalidated for you.
- No server-side storage adapters; persistence is your handler's job. Remembered search keys use browser cookies through [`searchCookies()`](#remembered-search-keys).
- No production authentication, CORS or caching policy. You provide those. Cross-origin RPCs are refused (see [Cross-origin requests](#cross-origin-requests)); there's no CSRF token scheme.
- No success status other than 200: a result is always 200, and other statuses come from failures and outcomes. During server rendering, a cookie set by one call isn't visible to later calls in the same render, a failed initial navigation loses the render's cookies, and headers are dropped.
- Aborting is advisory: handlers get a `signal`, but work that ignores it finishes, a write may already have committed, and nothing is rolled back.
- Middleware is server-side only: there's no client middleware (use an Angular HTTP interceptor), and no dedupe of middleware listed twice.
- Redirects go to declared destinations only: an external destination, such as an OAuth provider, is data your page acts on, and a redirect target's search keys must be declared on its route. Outcomes act only in navigation, through `rpcNavigationErrors`, and nothing maps `FORBIDDEN` to a page: a stage that guards a page's reads throws `redirect()` or `notFound()` instead.
- A route can't opt out of its ancestors' stages, and a stage's failure fails every later call in the same request scope that needs that stage, such as the rest of a server render's calls below it.
- An active-route handle's `remote` and `queries` use the injector of the `injectActiveRoute()` call, so a caller outside the route, such as a shell, doesn't see providers the route adds.
- A `middleware()` definition written inline in `.use()` doesn't infer the route's context type; write inline middleware as a bare function, which does, or give `middleware()` the keys it reads.

## Further reading

- [TanStack Query](tanstack-query/README.md): the optional query and mutation integration
- [`SPEC.md`](SPEC.md): the full contract, including every edge case
- [`examples/angular-launch`](../../examples/angular-launch/): the todos app. Its cookie identity and in-memory database are test fixtures, not security or deployment guidance.
- [`@loozo/angular-router`](../angular-router/README.md): routes, codecs and navigation

## Developing this package

```sh
pnpm run build       # builder schemas, then tsc
pnpm run typecheck
pnpm run test        # node --test
node tests/packed.mjs /absolute/new-directory   # packed consumer check; directory must not exist
```

The packed check keeps its consumer, pnpm store and temporary files inside the directory you pass. The build generates the builder schemas in `schemas/`, which git ignores, from the installed `@angular/build`, and fails when Angular adds an option with one of Launch's names or changes its `conditions` option.
