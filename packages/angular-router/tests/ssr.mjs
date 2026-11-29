import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer as createHttpServer, get } from "node:http";
import { createServer } from "node:net";
import { cp, lstat, mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { emitPackage, extensionSource } from "./extension/emit.mjs";
const packageDirectory = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(packageDirectory, "../..");

if (process.argv.length !== 3 || !isAbsolute(process.argv[2])) {
  throw new Error("Usage: node tests/ssr.mjs /absolute/owned/absent-evidence-directory");
}

const evidence = resolve(process.argv[2]);

await mkdir(evidence);

const fixture = join(evidence, "consumer");

await cp(join(repository, "examples/angular-router/ssr-proof"), fixture, {
  recursive: true,
  filter: (path) => !/(?:^|\/)(?:node_modules|dist|\.angular|out-tsc)(?:\/|$)/.test(path),
});

// A root not-found catchall, so invalid path params have somewhere to fall through to.
await mkdir(join(fixture, "src/routes/$segments[]"));
await writeFile(
  join(fixture, "src/routes/$segments[]/route.ts"),
  `import { defineRoute, stringParam } from "@loozo/angular-router";

export default defineRoute("$segments[]", { params: { segments: stringParam } });
`,
);
await writeFile(
  join(fixture, "src/routes/$segments[]/page.ts"),
  `import { Component } from "@angular/core";

@Component({ template: '<p id="missing">Not found</p>' })
export default class Missing {}
`,
);
// Prototype-2 Q3's first ordering competition inside a group: an ordinary redirect beats an
// ordinary catchall page. (The second, a hoisted catchall redirect, would compete with this
// fixture's root not-found catchall, which the generator rejects; tests/navigation.mjs runs it.)
for (const [path, text] of [
  [
    "order/route.ts",
    'import { defineRoute } from "@loozo/angular-router";\n\nexport default defineRoute("order", {});\n',
  ],
  [
    "order/old/$id/route.ts",
    'import { defineRoute, numberParam } from "@loozo/angular-router";\nimport parent from "../../route.js";\nimport { destination as target } from "../../../handle-only/$id/destination.generated.js";\n\nexport default defineRoute("old/$id", { parent, params: { "id": numberParam } }).redirect({ to: target, params: { id: "id" }, search: { mode: "drop" }, fragment: { mode: "drop" } });\n',
  ],
  [
    "order/$rest[]/route.ts",
    'import { defineRoute, stringParam } from "@loozo/angular-router";\nimport parent from "../route.js";\n\nexport default defineRoute("$rest[]", { parent, params: { "rest": stringParam } });\n',
  ],
  [
    "order/$rest[]/page.ts",
    'import { Component } from "@angular/core";\n\n@Component({ template: \'<p id="order-rest">order rest</p>\' })\nexport default class OrderRest {}\n',
  ],
]) {
  await mkdir(dirname(join(fixture, "src/routes", path)), { recursive: true });
  await writeFile(join(fixture, "src/routes", path), text);
}

// Active-route hydration fixtures. Every guard below is browser-only and keyed on a query marker
// of the navigation it checks, so the server always renders item 7 with a seed while the
// client's navigation diverges.
const browserMarker = `import { PLATFORM_ID, inject } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { Router } from "@angular/router";
`;

await writeFile(
  join(fixture, "src/routes/teams/$teamId/route.ts"),
  `${browserMarker}import { defineRoute, numberParam } from "@loozo/angular-router";

export default defineRoute("teams/$teamId", {
  params: { teamId: numberParam },
  search: { score: numberParam },
}).canMatch([
  () =>
    !isPlatformBrowser(inject(PLATFORM_ID)) ||
    !inject(Router).currentNavigation()?.extractedUrl.queryParamMap.has("refuse"),
]);
`,
);
await writeFile(
  join(fixture, "src/routes/teams/$teamId/items/$id/route.ts"),
  `${browserMarker}import { defineRoute, numberParam } from "@loozo/angular-router";
import team from "../../route.js";
import { ItemCatalog } from "../../../../../catalog.js";

// Runs when the route copy evaluates: in the browser, when its children table loads.
(globalThis as { proofItemCopyEvaluated?: boolean }).proofItemCopyEvaluated = true;

export default defineRoute("items/$id", { parent: team, params: { id: numberParam } })
  .runGuardsAndResolvers("paramsOrQueryParamsChange")
  .canActivate([
    () => {
      if (!isPlatformBrowser(inject(PLATFORM_ID))) {
        return true;
      }

      const router = inject(Router);
      const markers = router.currentNavigation()?.extractedUrl.queryParamMap;

      if (markers?.has("reject")) {
        return false;
      }

      if (markers?.has("redirect")) {
        return router.parseUrl("/teams/7/items/8?score=42");
      }

      if (markers?.has("fail")) {
        throw new Error("proof-seed-guard-failure");
      }

      return true;
    },
  ])
  .resolve({
    item: ({ params, search }) => {
      const catalog = inject(ItemCatalog);

      return catalog({ teamId: params.teamId, id: params.id, score: search.score });
    },
  });
`,
);
await writeFile(
  join(fixture, "src/routes/handle-only/$id/route.ts"),
  `${browserMarker}import { defineRoute, numberParam, withFallback } from "@loozo/angular-router";

export default defineRoute("handle-only/$id", {
  params: { id: numberParam },
  search: { score: numberParam, page: withFallback(numberParam, 1) },
}).canActivate([
  () =>
    !isPlatformBrowser(inject(PLATFORM_ID)) ||
    !inject(Router).currentNavigation()?.extractedUrl.queryParamMap.has("race"),
]);
`,
);
// Retained search keys before the first client commit (SPEC §6 "Retained search keys"): browser-
// only guards and resolvers hold or redirect the client's navigations by query marker. `a` acts on
// orders (A): `guard` and `resolver` hold, `redirect` sends the navigation to other (B) with B's own
// `workspace`; `b` holds B at its `guard` or `resolver`. `eager` selects eager URL updates. Every
// resolver key is a string, so the server's seed stands (F11).
await writeFile(
  join(fixture, "src/hold.ts"),
  `import { PLATFORM_ID, inject } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { Router } from "@angular/router";

type Proof = { proofHeld?: Record<string, boolean>; proofRelease?: Record<string, () => void> };

/** The current navigation's marker, in the browser; null on the server. Call before any await. */
export function marker(name: string): string | null {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) {
    return null;
  }

  return inject(Router).currentNavigation()?.extractedUrl.queryParamMap.get(name) ?? null;
}

/** Waits until the test calls proofRelease[name](). */
export function hold(name: string): Promise<void> {
  const proof = window as unknown as Proof;

  proof.proofHeld = { ...proof.proofHeld, [name]: true };

  return new Promise((resolve) => {
    proof.proofRelease = { ...proof.proofRelease, [name]: resolve };
  });
}
`,
);
await writeFile(
  join(fixture, "src/routes/+workspace/orders/route.ts"),
  `import { inject } from "@angular/core";
import { RedirectCommand, Router } from "@angular/router";
import { defineRoute, numberParam, remembered, retained, withFallback } from "@loozo/angular-router";
import workspace from "../route.js";
import { hold, marker } from "../../../hold.js";

export default defineRoute("orders", {
  parent: workspace,
  search: { pageSize: retained(remembered(withFallback(numberParam, 20), "orders.pageSize")) },
})
  .canActivate([
    async () => {
      const a = marker("a");

      if (a === "redirect") {
        return new RedirectCommand(
          inject(Router).parseUrl("/other?workspace=beta&b=" + marker("b")),
        );
      }

      if (a === "guard") {
        await hold("a");
      }

      return true;
    },
  ])
  .resolve({
    label: async () => {
      if (marker("a") === "resolver") {
        await hold("a");
      }

      return "orders";
    },
    rows: ({ search }) => String(search.pageSize) + " rows",
  });
`,
);
await writeFile(
  join(fixture, "src/routes/other/route.ts"),
  `import { defineRoute, retained, stringParam } from "@loozo/angular-router";
import { hold, marker } from "../../hold.js";

export default defineRoute("other", { search: { workspace: retained(stringParam) } })
  .canActivate([
    async () => {
      if (marker("b") === "guard") {
        await hold("b");
      }

      return true;
    },
  ])
  .resolve({
    label: async () => {
      if (marker("b") === "resolver") {
        await hold("b");
      }

      return "other";
    },
  });
`,
);
// B's page records its own and the shell's retained links in its constructor: during B's
// activation, before the first client success.
await writeFile(
  join(fixture, "src/routes/other/page.ts"),
  `import { Component, PLATFORM_ID, computed, inject } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { Router, RouterLink, RouterOutlet } from "@angular/router";
import { injectRoute } from "./route.generated.js";
import { destination as child } from "./child/destination.generated.js";
import { destination as order } from "../+workspace/orders/$id/destination.generated.js";

@Component({
  imports: [RouterLink, RouterOutlet],
  template: \`
    <article id="other">
      <h2>{{ route.data().label }}</h2>
      <a id="other-child" [routerLink]="child()">Child</a>
      <router-outlet />
    </article>
  \`,
})
export default class Other {
  readonly route = injectRoute();
  readonly child = computed(() => this.route.link({ to: child }));

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }

    const router = inject(Router);
    const proof = window as any;

    proof.proofOtherConstructor = {
      success: router.lastSuccessfulNavigation() !== null,
      page: {
        order: router.serializeUrl(this.route.link({ to: order, params: { id: 7 } })),
        otherChild: router.serializeUrl(this.route.link({ to: child })),
      },
      shell: proof.proofApp?.retainedHrefs() ?? null,
    };
  }
}
`,
);

// Resolver values JSON can't carry unchanged give no seed; a shared reference seeds.
await mkdir(join(fixture, "src/routes/values/$kind"), { recursive: true });
await writeFile(
  join(fixture, "src/routes/values/$kind/route.ts"),
  `import { defineRoute, stringParam } from "@loozo/angular-router";

export default defineRoute("values/$kind", { params: { kind: stringParam } }).resolve({
  value: ({ params }): unknown => {
    if (params.kind === "date") {
      return new Date(0);
    }

    if (params.kind === "bigint") {
      return 1n;
    }

    if (params.kind === "cycle") {
      const cycle: Record<string, unknown> = {};

      cycle["self"] = cycle;

      return cycle;
    }

    if (params.kind === "array") {
      return Object.assign([7], { total: 42 });
    }

    const shared = Object.assign(Object.create(null) as object, { x: 1 });

    return { a: shared, b: shared };
  },
});
`,
);
await writeFile(
  join(fixture, "src/routes/values/$kind/page.ts"),
  `import { Component } from "@angular/core";
import { injectRoute } from "./route.generated.js";

@Component({ template: '<p id="value-kind">{{ route.params().kind }}</p>' })
export default class Values {
  readonly route = injectRoute();
}
`,
);
await mkdir(join(fixture, "src/routes/titled/$id"), { recursive: true });
await writeFile(
  join(fixture, "src/routes/titled/$id/route.ts"),
  `import { defineRoute, numberParam } from "@loozo/angular-router";

export default defineRoute("titled/$id", { params: { id: numberParam } }).title(
  ({ params }) => \`Titled \${params.id}\`,
);
`,
);
await writeFile(
  join(fixture, "src/routes/titled/$id/page.ts"),
  `import { Component } from "@angular/core";

@Component({ template: '<p id="titled">titled</p>' })
export default class Titled {}
`,
);
// A native segment-consuming wrapper over the generated routes; a browser-only URL handling
// strategy that ignores "/" and "/legacy" on race=skip pages; and an app initializer, listed
// before the provider, that records router events and requests the race navigations.
await writeFile(
  join(fixture, "src/app.config.ts"),
  `import {
  PLATFORM_ID,
  inject,
  provideAppInitializer,
  provideEnvironmentInitializer,
  type ApplicationConfig,
} from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  EventType,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  PRIMARY_OUTLET,
  RouteReuseStrategy,
  Router,
  UrlHandlingStrategy,
  provideRouter,
  withRouterConfig,
  type UrlTree,
} from "@angular/router";
import { provideClientHydration, withNoHttpTransferCache } from "@angular/platform-browser";
import {
  provideActiveRouteHydration,
  provideSearchStorage,
  routes,
} from "../generated/routes.generated.js";
import { cookieSearchStorage } from "./search-cookies.js";
import { RosterReuse } from "./roster-reuse.js";

function race(): string | null {
  return new URLSearchParams(window.location.search).get("race");
}

function marked(name: string): boolean {
  return isPlatformBrowser(inject(PLATFORM_ID)) && new URLSearchParams(window.location.search).has(name);
}

// Read once, when the configuration evaluates: Angular takes the strategy as a static option.
function urlUpdateStrategy(): "eager" | "deferred" {
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("eager")) {
    return "eager";
  }

  return "deferred";
}

export const config: ApplicationConfig = {
  providers: [
    provideRouter(
      [{ path: "wrapped/:tenant", children: routes }, ...routes],
      withRouterConfig({ urlUpdateStrategy: urlUpdateStrategy() }),
    ),
    {
      provide: UrlHandlingStrategy,
      useFactory: (): UrlHandlingStrategy => {
        const skip = isPlatformBrowser(inject(PLATFORM_ID)) && race() === "skip";

        return {
          shouldProcessUrl: (url: UrlTree) => {
            if (!skip) {
              return true;
            }

            const primary = url.root.children[PRIMARY_OUTLET];

            return primary !== undefined && primary.segments[0]?.path !== "legacy";
          },
          extract: (url: UrlTree) => url,
          merge: (newUrlPart: UrlTree) => newUrlPart,
        };
      },
    },
    provideAppInitializer(() => {
      if (!isPlatformBrowser(inject(PLATFORM_ID))) {
        return;
      }

      const router = inject(Router);
      const proof = window as unknown as Record<string, unknown>;
      const events: { type: string; id?: number; code?: number; error?: string }[] = [];

      proof["proofEvents"] = events;
      router.events.subscribe((event) => {
        const entry: { type: string; id?: number; code?: number; error?: string } = {
          type: EventType[event.type],
        };

        if (event instanceof NavigationEnd) {
          entry.id = event.id;
        } else if (event instanceof NavigationCancel || event instanceof NavigationSkipped) {
          entry.id = event.id;
          entry.code = event.code;
        } else if (event instanceof NavigationError) {
          entry.id = event.id;
          entry.error = event.error instanceof Error ? event.error.message : String(event.error);
        }

        events.push(entry);
      });
      proof["proofWaiting"] = true;

      if (race() === "reject") {
        void router.navigateByUrl("/handle-only/1?race=reject");
      } else if (race() === "skip") {
        void router.navigateByUrl("/legacy");
      }
    }),
    // On reenter pages, a listener registered before the provider navigates again at the first
    // NavigationEnd; Angular delivers the nested same-URL skip before that NavigationEnd.
    provideEnvironmentInitializer(() => {
      if (!marked("reenter")) {
        return;
      }

      const router = inject(Router);
      let reentered = false;

      router.events.subscribe((event) => {
        if (event instanceof NavigationEnd && !reentered) {
          reentered = true;
          void router.navigateByUrl(event.urlAfterRedirects);
        }
      });
    }),
    provideClientHydration(withNoHttpTransferCache()),
    provideActiveRouteHydration(),
    // Stores only crews/$crewId/roster pages, to reattach one under a new crew record.
    { provide: RouteReuseStrategy, useClass: RosterReuse },
    // The committed workspace layout remembers its density.
    provideSearchStorage(cookieSearchStorage),
  ],
};
`,
);

// The shell reads the active route, server-side and through hydration.
await writeFile(
  join(fixture, "src/app.ts"),
  `import {
  ApplicationRef,
  Component,
  Injector,
  PLATFORM_ID,
  afterNextRender,
  computed,
  inject,
  runInInjectionContext,
} from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { ActivationEnd, RouteConfigLoadEnd, Router, RouterLink, RouterOutlet } from "@angular/router";
import { injectActiveRoute } from "../generated/routes.generated.js";
import { injectRoute as injectAgenda } from "./routes/agenda/route.generated.js";
import { synchronousResult } from "./synchronous-result.js";
import { destination as team } from "./routes/teams/$teamId/destination.generated.js";
import { destination as item } from "./routes/teams/$teamId/items/$id/destination.generated.js";
import { destination as order } from "./routes/+workspace/orders/$id/destination.generated.js";
import { destination as otherChild } from "./routes/other/child/destination.generated.js";

@Component({
  selector: "proof-app",
  imports: [RouterLink, RouterOutlet],
  template: \`
    <main>
      <h1>Router SSR proof</h1>
      <p id="active-route">{{ activeText() }}</p>
      @if (shellLinks(); as links) {
        <nav>
          <a id="shell-order" [routerLink]="links.order">Order 7</a>
          <a id="shell-other-child" [routerLink]="links.otherChild">Other child</a>
        </nav>
      }
      <a id="go-b" routerLink="/other" [queryParams]="goB">Other</a>
      <router-outlet />
    </main>
  \`,
})
export default class App {
  readonly application = inject(ApplicationRef);
  readonly router = inject(Router);
  readonly active = injectActiveRoute();
  // Never read by the template: adopts at the handover without a live consumer.
  readonly quiet = injectActiveRoute();
  // Retained links from the active handle, seeded or live, to a page below +workspace and to one
  // below other, which owns a workspace key of its own.
  readonly shellLinks = computed(() => {
    const route = this.active();

    if (!route) {
      return undefined;
    }

    return {
      order: route.link({ to: order, params: { id: 7 } }),
      otherChild: route.link({ to: otherChild }),
    };
  });
  // A plain link to B, carrying the test's B marker.
  readonly goB = { workspace: "beta", b: this.markerB() };
  readonly activeText = computed(() => {
    const route = this.active();

    if (!route) {
      return "none";
    }

    const teamId = route.chain.find((entry) => entry.is(team))?.params().teamId;

    if (route.is(item)) {
      return \`team \${teamId} item \${route.params().id}\`;
    }

    return "other";
  });

  /** The shell's retained links read now, serialized; null without an active route. */
  retainedHrefs(): { order: string; otherChild: string } | null {
    const route = this.active();

    if (!route) {
      return null;
    }

    return {
      order: this.router.serializeUrl(route.link({ to: order, params: { id: 7 } })),
      otherChild: this.router.serializeUrl(route.link({ to: otherChild })),
    };
  }

  readonly injector = inject(Injector);

  /** agenda's injectRoute() called from the bootstrapped shell's own injector. */
  agendaFromShell(): string {
    return synchronousResult(() => runInInjectionContext(this.injector, injectAgenda));
  }

  markerB(): string | null {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return null;
    }

    return new URLSearchParams(window.location.search).get("b");
  }

  constructor() {
    // The client's initial navigation: when each children table resolves, each route
    // activates and the app is stable, on one clock.
    const timeline: { event: string; path?: string; at: number }[] = [];

    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      const proof = window as any;
      const first = this.active();

      // What the shell reads before the client's initial navigation starts.
      proof.proofStart = {
        navigated: this.router.navigated,
        navigating: this.router.currentNavigation() !== null,
      };
      proof.proofFirst = first;
      proof.proofQuietFirst = this.quiet();
      proof.proofFirstData = first?.data();
      proof.proofFirstRetained = this.retainedHrefs();

      if (first?.is(item)) {
        proof.proofFirstLink = this.router.serializeUrl(
          first.link({ params: { teamId: 7, id: 8 }, search: { score: 43 } }),
        );
      }

      proof.proofApp = this;
      proof.proofTimeline = timeline;
      this.router.events.subscribe((event) => {
        if (event instanceof RouteConfigLoadEnd) {
          timeline.push({ event: "config", path: event.route.path, at: performance.now() });
        } else if (event instanceof ActivationEnd) {
          timeline.push({ event: "activation", path: event.snapshot.routeConfig?.path, at: performance.now() });
        }
      });
    }

    afterNextRender(() => {
      void this.application.whenStable().then(() => {
        timeline.push({ event: "stable", at: performance.now() });
        document.documentElement.dataset.proofStable = "true";
      });
    });
  }
}
`,
);

// Route extension routes (plan scenarios 1 and 5): a handle-only page whose route builds
// no members, and two overlapping requests whose callbacks each see their own REQUEST.
await mkdir(join(fixture, "src/routes/ext-plain/$id"), { recursive: true });
await writeFile(
  join(fixture, "src/routes/ext-plain/$id/route.ts"),
  `import { numberParam, withFallback } from "@loozo/angular-router";
import { defineRoute } from "@fixture/route-extension";

export default defineRoute("ext-plain/$id", {
  params: { id: numberParam },
  search: { score: numberParam, page: withFallback(numberParam, 1) },
}).remote(({ query }) => ({ account: { me: query(() => "me") } }));
`,
);
await writeFile(
  join(fixture, "src/routes/ext-plain/$id/page.ts"),
  `import { Component, inject } from "@angular/core";
import { inputProbe } from "@fixture/route-extension";
import { injectRoute } from "./route.generated.js";

@Component({
  template: \`
    <p id="ext-id">{{ route.params().id }}</p>
    <p id="ext-score">{{ route.search().score }}</p>
    <p id="ext-page">{{ route.search().page }}</p>
    <p id="ext-calls">{{ probe.calls }}</p>
  \`,
})
export default class ExtensionPlain {
  readonly route = injectRoute();
  readonly probe = inject(inputProbe);
}
`,
);
await writeFile(
  join(fixture, "src/barrier.ts"),
  `// Both concurrent requests must enter before either resolver finishes.
let entered = 0;
let release!: () => void;
const both = new Promise<void>((resolve) => {
  release = resolve;
});

export async function barrier(): Promise<void> {
  entered += 1;

  if (entered === 2) {
    release();
  }

  await Promise.race([
    both,
    new Promise((_, reject) => setTimeout(() => reject(new Error("barrier timed out")), 5000)),
  ]);
}
`,
);
await mkdir(join(fixture, "src/routes/ext-concurrent/$id"), { recursive: true });
await writeFile(
  join(fixture, "src/routes/ext-concurrent/$id/route.ts"),
  `import { numberParam } from "@loozo/angular-router";
import { defineRoute } from "@fixture/route-extension";
import { barrier } from "../../../barrier.js";

export default defineRoute("ext-concurrent/$id", { params: { id: numberParam } })
  .canMatch([({ request }) => request !== null])
  .canActivate([({ request }) => request !== null])
  .resolve({
    request: async ({ request }) => {
      await barrier();

      return request;
    },
  });
`,
);
await writeFile(
  join(fixture, "src/routes/ext-concurrent/$id/page.ts"),
  `import { Component, inject } from "@angular/core";
import { inputProbe } from "@fixture/route-extension";
import { injectRoute } from "./route.generated.js";

@Component({
  template: \`
    <p id="ext-request">{{ route.data().request }}</p>
    <p id="ext-calls">{{ probe.calls }}</p>
  \`,
})
export default class ExtensionConcurrent {
  readonly route = injectRoute();
  readonly probe = inject(inputProbe);
}
`,
);

// Handles created below their route (SPEC §6): a page-less agenda with two child pages that
// both render one editor calling agenda's injectRoute(); agenda resolves heading and owner, and
// each child page shadows owner. A sibling route's page and the shell call it outside agenda.
// crews/$crewId's roster page renders a reader of crews' handle; RosterReuse stores only roster
// pages, so one can be reattached under a new crew record.
for (const [path, text] of [
  [
    "synchronous-result.ts",
    `/** What a call threw, or "did not throw". */
export function synchronousResult(run: () => unknown): string {
  try {
    run();

    return "did not throw";
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }

    return error.message;
  }
}
`,
  ],
  [
    "routes/agenda/route.ts",
    `import { defineRoute } from "@loozo/angular-router";

export default defineRoute("agenda", {}).resolve({
  heading: () => "Agenda",
  owner: () => "agenda",
});
`,
  ],
  [
    "routes/agenda/$entryId/route.ts",
    `import { defineRoute, numberParam } from "@loozo/angular-router";
import parent from "../route.js";

export default defineRoute("$entryId", { parent, params: { entryId: numberParam } }).resolve({
  owner: () => "entry",
});
`,
  ],
  [
    "routes/agenda/$entryId/page.ts",
    `import { Component } from "@angular/core";
import { AgendaEditor } from "../../../agenda-editor.js";
import { injectRoute } from "./route.generated.js";

@Component({
  imports: [AgendaEditor],
  template: \`
    <h2 id="agenda-leaf">Entry {{ route.params().entryId }}</h2>
    <p id="agenda-page-heading">{{ route.data().heading }}</p>
    <p id="agenda-page-owner">{{ route.data().owner }}</p>
    <proof-agenda-editor />
  \`,
  host: { class: "agenda-entry" },
})
export default class Entry {
  readonly route = injectRoute();
}
`,
  ],
  [
    "routes/agenda/new/$kind/route.ts",
    `import { defineRoute, stringParam } from "@loozo/angular-router";
import parent from "../../route.js";

export default defineRoute("new/$kind", { parent, params: { kind: stringParam } }).resolve({
  owner: () => "new entry",
});
`,
  ],
  [
    "routes/agenda/new/$kind/page.ts",
    `import { Component } from "@angular/core";
import { AgendaEditor } from "../../../../agenda-editor.js";
import { injectRoute } from "./route.generated.js";

@Component({
  imports: [AgendaEditor],
  template: \`
    <h2 id="agenda-leaf">New {{ route.params().kind }}</h2>
    <p id="agenda-page-heading">{{ route.data().heading }}</p>
    <p id="agenda-page-owner">{{ route.data().owner }}</p>
    <proof-agenda-editor />
  \`,
  host: { class: "agenda-new" },
})
export default class NewEntry {
  readonly route = injectRoute();
}
`,
  ],
  [
    "agenda-editor.ts",
    `import { Component, afterNextRender, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { destination as entry } from "./routes/agenda/$entryId/destination.generated.js";
import { injectRoute } from "./routes/agenda/route.generated.js";

// Rendered by both agenda pages: agenda's handle, from below it. data-client is set only once
// the editor has rendered in the browser.
@Component({
  selector: "proof-agenda-editor",
  imports: [RouterLink],
  template: \`
    <article id="agenda-editor" [attr.data-client]="client()">
      <p id="agenda-heading">{{ route.data().heading }}</p>
      <p id="agenda-owner">{{ route.data().owner }}</p>
      <a id="agenda-own-link" [routerLink]="route.link({})">Agenda</a>
      <a id="agenda-up-link" [routerLink]="route.link({ to: '..' })">Up</a>
      <a id="agenda-to-link" [routerLink]="route.link({ to: entry, params: { entryId: 8 } })">Entry 8</a>
      <button id="agenda-own-nav" (click)="route.navigate({})">Agenda</button>
      <button id="agenda-up-nav" (click)="route.navigate({ to: '..' })">Up</button>
      <button id="agenda-to-nav" (click)="route.navigate({ to: entry, params: { entryId: 8 } })">
        Entry 8
      </button>
    </article>
  \`,
})
export class AgendaEditor {
  readonly route = injectRoute();
  readonly entry = entry;
  readonly client = signal<string | null>(null);

  constructor() {
    afterNextRender(() => {
      this.client.set("ready");
    });
  }
}
`,
  ],
  [
    "routes/sibling/route.ts",
    `import { defineRoute } from "@loozo/angular-router";

export default defineRoute("sibling", {});
`,
  ],
  [
    "routes/sibling/page.ts",
    `import { Component } from "@angular/core";
import { synchronousResult } from "../../synchronous-result.js";
import { injectRoute } from "../agenda/route.generated.js";

@Component({ template: '<p id="sibling-agenda">{{ result }}</p>' })
export default class Sibling {
  readonly result = synchronousResult(injectRoute);
}
`,
  ],
  [
    "routes/crews/$crewId/route.ts",
    `import { defineRoute, numberParam } from "@loozo/angular-router";

export default defineRoute("crews/$crewId", { params: { crewId: numberParam } });
`,
  ],
  [
    "routes/crews/$crewId/roster/route.ts",
    `import { defineRoute } from "@loozo/angular-router";
import parent from "../route.js";

export default defineRoute("roster", { parent });
`,
  ],
  [
    "routes/crews/$crewId/roster/page.ts",
    `import { Component, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { CrewReader } from "../../../../crew-reader.js";
import { injectRoute } from "./route.generated.js";

@Component({
  imports: [CrewReader],
  template: \`
    <proof-crew-reader />
    <p id="crew-own">{{ route.params().crewId }}</p>
    <p id="crew-parent">{{ activated.parent === firstParent }}</p>
    <input id="crew-draft" />
  \`,
})
export default class Roster {
  readonly route = injectRoute();
  readonly activated = inject(ActivatedRoute);
  readonly firstParent = this.activated.parent;

  constructor() {
    if (typeof window !== "undefined") {
      (window as { proofRoster?: Roster }).proofRoster = this;
    }
  }
}
`,
  ],
  [
    "routes/squads/$squadId/route.ts",
    `import { defineRoute, numberParam } from "@loozo/angular-router";

export default defineRoute("squads/$squadId", { params: { squadId: numberParam } });
`,
  ],
  [
    "routes/squads/$squadId/other/route.ts",
    `import { defineRoute } from "@loozo/angular-router";
import parent from "../route.js";

export default defineRoute("other", { parent });
`,
  ],
  [
    "routes/squads/$squadId/other/page.ts",
    `import { Component } from "@angular/core";

@Component({ template: '<p id="squad-other">Squad page</p>' })
export default class SquadOther {}
`,
  ],
  [
    "crew-reader.ts",
    `import { Component } from "@angular/core";
import { injectRoute } from "./routes/crews/$crewId/route.generated.js";

@Component({
  selector: "proof-crew-reader",
  template: '<p id="crew-ancestor">{{ route.params().crewId }}</p>',
})
export class CrewReader {
  readonly route = injectRoute();

  constructor() {
    if (typeof window !== "undefined") {
      (window as { proofCrewReaderComponent?: CrewReader }).proofCrewReaderComponent = this;
    }
  }
}
`,
  ],
  [
    "roster-reuse.ts",
    `import { Injectable } from "@angular/core";
import {
  BaseRouteReuseStrategy,
  type ActivatedRouteSnapshot,
  type DetachedRouteHandle,
  type Route,
} from "@angular/router";

/**
 * Stores a roster page when the router leaves it and reattaches it on its next match. A crews
 * record and a squads record are reused for each other, so a stored roster's crews record can
 * carry a squads snapshot.
 */
@Injectable()
export class RosterReuse extends BaseRouteReuseStrategy {
  private readonly stored = new Map<Route, DetachedRouteHandle>();

  private static readonly shared = new Set(["crews/:crewId", "squads/:squadId"]);

  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    const futurePath = future.routeConfig?.path ?? "";
    const currentPath = current.routeConfig?.path ?? "";
    const exchanged =
      futurePath !== currentPath && RosterReuse.shared.has(futurePath) && RosterReuse.shared.has(currentPath);

    return exchanged || super.shouldReuseRoute(future, current);
  }

  private static isRoster(route: ActivatedRouteSnapshot): boolean {
    return route.routeConfig?.path === "roster" && route.parent?.routeConfig?.path === "crews/:crewId";
  }

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return RosterReuse.isRoster(route);
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    if (handle === null) {
      this.stored.delete(route.routeConfig!);

      return;
    }

    this.stored.set(route.routeConfig!, handle);
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    return RosterReuse.isRoster(route) && this.stored.has(route.routeConfig!);
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    if (!RosterReuse.isRoster(route)) {
      return null;
    }

    return this.stored.get(route.routeConfig!) ?? null;
  }
}
`,
  ],
]) {
  await mkdir(dirname(join(fixture, "src", path)), { recursive: true });
  await writeFile(join(fixture, "src", path), text);
}

const metadataText = await readFile(join(packageDirectory, "package.json"), "utf8");
const metadata = JSON.parse(metadataText);

for (const name of new Set([
  ...Object.keys(metadata.dependencies),
  ...Object.keys(metadata.devDependencies),
  "@loozo/angular-router",
])) {
  const leaf = join(fixture, "node_modules", name);

  await mkdir(dirname(leaf), { recursive: true });

  let target = join(packageDirectory, "node_modules", name);

  if (name === "@loozo/angular-router") {
    target = packageDirectory;
  }

  await symlink(target, leaf, "dir");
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
const { Window } = require("happy-dom");
const logs = [];
const logger = new core.logging.Logger("ssr");

logger.subscribe((entry) => logs.push(entry));

const host = core.workspaces.createWorkspaceHost(new NodeJsSyncHost());
const { workspace } = await core.workspaces.readWorkspace(fixture, host);
const registry = new core.json.schema.CoreSchemaRegistry();

registry.addPostTransform(core.json.schema.transforms.addUndefinedDefaults);

const architect = new Architect(
  new WorkspaceNodeModulesArchitectHost(workspace, fixture),
  registry,
);

async function save(name, value) {
  await writeFile(join(evidence, name), JSON.stringify(value, null, 2) + "\n");
}

async function generatedInventory() {
  const result = {};

  async function visit(directory) {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      const path = join(directory, entry.name);

      if (entry.isDirectory()) {
        await visit(path);
      } else if (entry.name.endsWith(".generated.ts")) {
        const status = await lstat(path, { bigint: true });
        const bytes = await readFile(path);

        result[path.slice(fixture.length + 1)] = {
          sha256: createHash("sha256").update(bytes).digest("hex"),
          mode: Number(status.mode & 0o777n),
          size: Number(status.size),
          mtimeNs: status.mtimeNs.toString(),
        };
      }
    }
  }

  await visit(join(fixture, "src"));
  await visit(join(fixture, "generated"));

  return result;
}

const build = await architect.scheduleTarget({ project: "proof", target: "build" }, {}, { logger });

try {
  const output = await build.result;

  await save("build-report.json", { output, logs });
  assert.equal(output.success, true, JSON.stringify(logs));
} finally {
  await build.stop();
}

const beforeCheck = await generatedInventory();

await save("generated-check-before.json", beforeCheck);

const check = await architect.scheduleTarget(
  { project: "proof", target: "build", configuration: "ci" },
  {},
  { logger },
);

try {
  const output = await check.result;

  await save("check-report.json", { output, logs });
  assert.equal(output.success, true, JSON.stringify(logs));
} finally {
  await check.stop();
}

const afterCheck = await generatedInventory();

await save("generated-check-after.json", afterCheck);
assert.deepEqual(afterCheck, beforeCheck);

for (const [name, binary] of [
  ["tsc", require.resolve("typescript/lib/tsc.js")],
  [
    "ngc",
    join(dirname(require.resolve("@angular/compiler-cli/package.json")), "bundles/src/bin/ngc.js"),
  ],
]) {
  const command = [
    binary,
    "-p",
    join(fixture, "tsconfig.app.json"),
    "--noEmit",
    "--skipLibCheck",
    "false",
  ];
  const result = spawnSync(process.execPath, command, { cwd: fixture, encoding: "utf8" });

  await save(`strict-${name}.command.json`, {
    cwd: fixture,
    command: [process.execPath, ...command],
  });
  await writeFile(join(evidence, `strict-${name}.stdout`), result.stdout);
  await writeFile(join(evidence, `strict-${name}.stderr`), result.stderr);
  await writeFile(join(evidence, `strict-${name}.exit`), String(result.status) + "\n");
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

const statsText = await readFile(join(fixture, "dist/proof/browser-stats.json"), "utf8");
const stats = JSON.parse(statsText);
let mainPath;
let lazyItem = false;
let browserOutputs = 0;
const browserInputs = new Set();

for (const [file, output] of Object.entries(stats.outputs)) {
  const serverOutput = file.endsWith(".mjs") || file.includes("/server/");

  if (serverOutput || !file.endsWith(".js")) {
    continue;
  }

  browserOutputs += 1;

  if (output.entryPoint?.endsWith("src/main.ts")) {
    mainPath = file;
  }

  for (const input of Object.keys(output.inputs)) {
    browserInputs.add(input);
    assert.doesNotMatch(
      input,
      /node_modules\/(?:@angular\/build|@angular\/compiler(?:-cli)?|@angular-devkit\/|typescript\/|chokidar\/)/,
    );

    assert.doesNotMatch(input, /packages\/angular-router\/node\/|\/src\/(?:generation|builders)\//);

    if (
      input.endsWith("src/routes/teams/$teamId/items/$id/page.ts") &&
      output.entryPoint !== "src/main.ts"
    ) {
      lazyItem = true;
    }
  }

  for (const imported of output.imports) {
    assert.doesNotMatch(imported.path, /^(?:node:|fs$|fs\/|path$|child_process$|worker_threads$)/);
  }
}

assert.ok(browserOutputs > 0);
assert.ok(mainPath);
assert.equal(lazyItem, true);

const eagerPaths = [mainPath];
const visited = new Set();

for (let index = 0; index < eagerPaths.length; index += 1) {
  const file = eagerPaths[index];

  if (visited.has(file)) {
    continue;
  }

  visited.add(file);

  const output = stats.outputs[file];

  for (const input of Object.keys(output.inputs)) {
    assert.equal(
      input.endsWith("src/routes/teams/$teamId/items/$id/page.ts"),
      false,
      "page must remain genuinely lazy",
    );
    // teams/$teamId's children load with its children table, outside the initial closure.
    assert.doesNotMatch(input, /src\/routes\/teams\/\$teamId\/items\/.*route\.generated\.ts$/);
    assert.doesNotMatch(input, /children\.generated\.ts$/);
  }

  for (const imported of output.imports) {
    if (imported.external || imported.kind === "dynamic-import") {
      continue;
    }

    let next = imported.path;

    if (!stats.outputs[next]) {
      next = posix.normalize(posix.join(posix.dirname(file), next));
    }

    assert.ok(stats.outputs[next], "native metafile import " + next);
    eagerPaths.push(next);
  }
}

const reachablePaths = [{ file: mainPath, dynamic: false }];
const reachable = new Set();
const reachableWithDynamic = new Set();
const dynamicEdges = [];
let dynamicallyReachableItem = false;

for (let index = 0; index < reachablePaths.length; index += 1) {
  const { file, dynamic } = reachablePaths[index];
  let seen = reachable;

  if (dynamic) {
    seen = reachableWithDynamic;
  }

  if (seen.has(file)) {
    continue;
  }

  seen.add(file);

  const output = stats.outputs[file];

  for (const input of Object.keys(output.inputs)) {
    if (dynamic && input.endsWith("src/routes/teams/$teamId/items/$id/page.ts")) {
      dynamicallyReachableItem = true;
    }
  }

  for (const imported of output.imports) {
    if (imported.external) {
      continue;
    }

    let next = imported.path;

    if (!stats.outputs[next]) {
      next = posix.normalize(posix.join(posix.dirname(file), next));
    }

    assert.ok(stats.outputs[next], "native reachable metafile import " + next);
    assert.ok(next.endsWith(".js") && !next.includes("/server/"), "browser-only edge " + next);

    const dynamicEdge = imported.kind === "dynamic-import";

    if (dynamicEdge) {
      dynamicEdges.push({ from: file, to: next });
    }

    reachablePaths.push({ file: next, dynamic: dynamic || dynamicEdge });
  }
}

assert.equal(dynamicallyReachableItem, true, "item chunk must be dynamically reachable from main");

const teamTable = Object.entries(stats.outputs).find(
  ([file, output]) =>
    !file.includes("/server/") &&
    output.entryPoint?.endsWith("src/routes/teams/$teamId/children.generated.ts"),
)?.[0];

assert.ok(teamTable, "teams/$teamId's children table is its own lazy output");
assert.ok(reachableWithDynamic.has(teamTable), "and dynamically reachable from main");
await save("browser-closure.json", {
  mainPath,
  browserOutputs,
  browserInputs: [...browserInputs],
  eagerPaths: [...visited],
  reachablePaths: [...reachable],
  reachableWithDynamic: [...reachableWithDynamic],
  dynamicEdges,
  lazyItem,
  dynamicallyReachableItem,
});
await cp(join(fixture, "dist/proof/browser-stats.json"), join(evidence, "production-stats.json"));

// A document's base URL and its modulepreload hints resolved against it, as the browser does.
function documentBase(html, documentUrl) {
  return new URL(html.match(/<base href="([^"]*)"/)?.[1] ?? "", documentUrl);
}

function preloadHints(html, documentUrl) {
  const base = documentBase(html, documentUrl);

  return [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(
    (match) => new URL(match[1], base).href,
  );
}

function requestSsr(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const request = get(url, (response) => {
      let body = "";

      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.once("error", reject);
      response.once("end", () => {
        resolve({ url, status: response.statusCode, headers: response.headers, body });
      });
    });
    const timer = setTimeout(() => {
      request.destroy(new Error("SSR HTTP request timed out: " + url));
    }, timeoutMs);

    request.once("close", () => clearTimeout(timer));
    request.once("error", reject);
  });
}

async function port() {
  const reservation = createServer();

  await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));

  const address = reservation.address();

  assert.ok(address && typeof address !== "string");

  const value = address.port;

  await new Promise((resolve, reject) => {
    reservation.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });

  return value;
}

async function ready(origin) {
  const deadline = Date.now() + 60000;

  while (Date.now() < deadline) {
    try {
      const response = await requestSsr(origin + "/handle-only/1", 3000);

      if (response.status === 200) {
        return;
      }
    } catch {
      // Native server startup only; final requests preserve their actual failure.
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error("Native SSR server did not become ready");
}

function inspectHtml(
  body,
  ids = [
    "parsed-team",
    "parsed-id",
    "parsed-score",
    "resolved",
    "handle-id",
    "handle-score",
    "handle-page",
    "missing",
    "active-route",
  ],
) {
  const window = new Window();
  const template = window.document.createElement("template");

  template.innerHTML = body;

  const document = template.content;
  const result = {};

  for (const id of ids) {
    result[id] = document.querySelector("#" + id)?.textContent ?? null;
  }

  window.close();

  return result;
}

const seedKey = "@loozo/angular-router:active-route";

// The active-route seed in a server-rendered document's TransferState script, if any.
function transferredSeed(body) {
  const match = body.match(/<script id="ng-state"[^>]*>([\s\S]*?)<\/script>/);

  assert.ok(match, "The document carries TransferState");

  return JSON.parse(match[1])[seedKey];
}

// Each anchor's href by id, as the server rendered it.
function hrefs(body, ids) {
  const window = new Window();
  const template = window.document.createElement("template");

  template.innerHTML = body;

  const result = {};

  for (const id of ids) {
    result[id] = template.content.querySelector("#" + id)?.getAttribute("href") ?? null;
  }

  window.close();

  return result;
}

const retainedIds = [
  "shell-order",
  "shell-other-child",
  "layout-order",
  "orders-order",
  "orders-drop",
  "orders-login",
  "order-back",
  "login-orders",
  "other-child",
];

// The seed of an item page: the team record, then the item record with its resolver data,
// each with the primary segments it consumed, after `offset` segments of native wrappers.
function itemSeed(url, teamId, id, score, offset = 0) {
  return {
    url,
    routes: [
      { id: "src/routes/teams/$teamId/route.ts", from: offset, to: offset + 2 },
      {
        id: "src/routes/teams/$teamId/items/$id/route.ts",
        from: offset + 2,
        to: offset + 4,
        data: { item: { teamId, id, score, text: `team=${teamId};item=${id};score=${score}` } },
      },
    ],
  };
}

const proofSeed = itemSeed("/teams/7/items/7;teamId=999?score=42", 7, 7, 42);

// agenda's two child pages, each rendering the shared editor that reads agenda's handle.
const agendaPages = [
  { path: "/agenda/7", file: "entry", leaf: "Entry 7", owner: "entry" },
  { path: "/agenda/new/chore", file: "new", leaf: "New chore", owner: "new entry" },
];

const httpPort = await port();
const origin = "http://127.0.0.1:" + httpPort;
const nodeCommand = [join(fixture, "dist/proof/server/server.mjs")];
let nodeStdout = "";
let nodeStderr = "";
let nodeClosed;
const nodeFailures = [];
const node = spawn(process.execPath, nodeCommand, {
  cwd: fixture,
  detached: true,
  env: { ...process.env, PORT: String(httpPort) },
  stdio: ["ignore", "pipe", "pipe"],
});

try {
  nodeClosed = new Promise((resolve) => {
    node.once("close", resolve);
  });
  node.once("error", (error) => {
    nodeFailures.push(error);
  });
  node.stdout.on("data", (data) => {
    nodeStdout += data.toString();
  });
  node.stderr.on("data", (data) => {
    nodeStderr += data.toString();
  });
  await save("node-server.command.json", {
    cwd: fixture,
    command: [process.execPath, ...nodeCommand],
    PORT: httpPort,
  });
  await ready(origin);

  // Handles created below their route, server-rendered (SPEC §6): both agenda pages render the
  // shared editor with agenda's values and links, and a sibling's call names agenda and the
  // sibling. Every observation is saved before any assertion.
  const agendaIds = [
    "agenda-leaf",
    "agenda-heading",
    "agenda-owner",
    "agenda-page-heading",
    "agenda-page-owner",
  ];
  const agendaLinks = ["agenda-own-link", "agenda-up-link", "agenda-to-link"];
  const agendaSsr = {};

  for (const { path, file } of agendaPages) {
    const response = await requestSsr(origin + path);

    await writeFile(join(evidence, `http-agenda-${file}.html`), response.body);
    agendaSsr[path] = {
      status: response.status,
      shown: inspectHtml(response.body, agendaIds),
      links: hrefs(response.body, agendaLinks),
    };
  }

  const siblingResponse = await requestSsr(origin + "/sibling");

  agendaSsr["/sibling"] = {
    status: siblingResponse.status,
    shown: inspectHtml(siblingResponse.body, ["sibling-agenda"]),
  };
  await save("http-agenda.json", agendaSsr);

  for (const { path, leaf, owner } of agendaPages) {
    const { status, shown, links } = agendaSsr[path];

    assert.deepEqual(
      { status, leaf: shown["agenda-leaf"], heading: shown["agenda-heading"] },
      { status: 200, leaf, heading: "Agenda" },
      `${path}: the server-rendered editor shows agenda's values`,
    );
    assert.deepEqual(
      {
        page: shown["agenda-page-owner"],
        agenda: shown["agenda-owner"],
        pageHeading: shown["agenda-page-heading"],
      },
      { page: owner, agenda: "agenda", pageHeading: "Agenda" },
      `${path}: the page's handle shows its own shadowing owner, agenda's handle agenda's; both read the unshadowed heading`,
    );
    assert.equal(links["agenda-own-link"], "/agenda", `${path}: agenda's own href`);
    assert.equal(links["agenda-up-link"], "/", `${path}: agenda's '..' href`);
    assert.equal(links["agenda-to-link"], "/agenda/8", `${path}: agenda's href to entry 8`);
  }

  assert.deepEqual(
    agendaSsr["/sibling"],
    {
      status: 200,
      shown: {
        "sibling-agenda":
          "Cannot inject route src/routes/agenda/route.ts: nearest generated record is src/routes/sibling/route.ts",
      },
    },
    "a sibling page's call names agenda and the sibling's own record",
  );

  const alias = await requestSsr(origin + "/teams/7/old-items/7?discard=1&score=42");
  const location = new URL(alias.headers.location, origin);

  await save("http-alias.json", alias);
  assert.equal(alias.status, 302);
  assert.equal(location.pathname + location.search + location.hash, "/teams/7/items/7");

  // A redirect two declarations below the group root, hoisted with a lazy copy.
  const legacy = await requestSsr(origin + "/teams/7/items/7/legacy?score=1");

  await save("http-legacy.json", legacy);
  assert.equal(legacy.status, 302);
  assert.equal(legacy.headers.location, "/handle-only/7");

  // Retained search keys in server-rendered hrefs (SPEC §6): the page, the +workspace layout's own
  // handle and the shell's active handle keep workspace below +workspace; explicit undefined drops
  // it; login and other's subtree never receive acme.
  const retainedPages = {};

  for (const path of [
    "/orders?workspace=acme",
    "/orders/7?workspace=acme",
    "/login?workspace=acme",
    "/other?workspace=beta",
  ]) {
    const response = await requestSsr(origin + path);

    assert.equal(response.status, 200, path);
    retainedPages[path] = {
      hrefs: hrefs(response.body, retainedIds),
      seed: transferredSeed(response.body),
    };
  }

  await save("http-retained.json", retainedPages);

  const missing = Object.fromEntries(retainedIds.map((id) => [id, null]));
  const workspaceSeed = (url, routes) => ({ url, routes });

  assert.deepEqual(retainedPages["/orders?workspace=acme"], {
    hrefs: {
      ...missing,
      "shell-order": "/orders/7?workspace=acme",
      "shell-other-child": "/other/child",
      "layout-order": "/orders/7?workspace=acme",
      "orders-order": "/orders/7?workspace=acme",
      "orders-drop": "/orders",
      "orders-login": "/login",
    },
    seed: workspaceSeed("/orders?workspace=acme", [
      { id: "src/routes/+workspace/route.ts", from: 0, to: 0 },
      {
        id: "src/routes/+workspace/orders/route.ts",
        from: 0,
        to: 1,
        data: { label: "orders", rows: "20 rows" },
      },
    ]),
  });
  assert.deepEqual(retainedPages["/orders/7?workspace=acme"].hrefs, {
    ...missing,
    "shell-order": "/orders/7?workspace=acme",
    "shell-other-child": "/other/child",
    "layout-order": "/orders/7?workspace=acme",
    "orders-order": "/orders/7?workspace=acme",
    "orders-drop": "/orders",
    "orders-login": "/login",
    "order-back": "/orders?workspace=acme",
  });
  assert.deepEqual(retainedPages["/login?workspace=acme"].hrefs, {
    ...missing,
    "shell-order": "/orders/7",
    "shell-other-child": "/other/child",
    "login-orders": "/orders",
  });
  assert.deepEqual(retainedPages["/other?workspace=beta"].hrefs, {
    ...missing,
    "shell-order": "/orders/7",
    "shell-other-child": "/other/child?workspace=beta",
    "other-child": "/other/child?workspace=beta",
  });

  // The ordinary redirect beats the ordinary catchall page, which matches its control URL.
  const ordering = {
    redirect: await requestSsr(origin + "/order/old/5"),
    control: await requestSsr(origin + "/order/zzz"),
  };

  await save("http-ordering.json", ordering);
  assert.equal(ordering.redirect.status, 302);
  assert.equal(ordering.redirect.headers.location, "/handle-only/5");
  assert.equal(ordering.control.status, 200);
  assert.match(ordering.control.body, /<p id="order-rest">order rest<\/p>/);

  // The server renders through the group and hints teams/$teamId's children table.
  const groupedUrl = origin + "/teams/7/items/7?score=42";
  const grouped = await requestSsr(groupedUrl);

  assert.equal(grouped.status, 200);
  assert.equal(inspectHtml(grouped.body).resolved, "team=7;item=7;score=42");

  const hints = preloadHints(grouped.body, groupedUrl);
  // Its stats path is relative to the browser output, which the server serves at the base.
  const tableHint = new URL(teamTable, documentBase(grouped.body, groupedUrl)).href;

  await save("http-preload-hints.json", { teamTable, tableHint, hints });
  assert.ok(hints.includes(tableHint), "The server hints teams/$teamId's children table");

  const urls = ["/teams/7/items/7;teamId=999;id=888?score=42", "/teams/8/items/8?score=43"];
  const requests = [];

  for (const url of urls) {
    requests.push(requestSsr(origin + url));
  }

  const responses = await Promise.all(requests);
  const values = [];

  for (let index = 0; index < responses.length; index += 1) {
    const response = responses[index];

    await save(`http-item-${index}.json`, {
      url: response.url,
      status: response.status,
      headers: response.headers,
    });
    await writeFile(join(evidence, `http-item-${index}.html`), response.body);
    assert.equal(response.status, 200);
    values.push(inspectHtml(response.body));
  }

  assert.deepEqual(values[0], {
    "parsed-team": "7",
    "parsed-id": "7",
    "parsed-score": "42",
    resolved: "team=7;item=7;score=42",
    "handle-id": null,
    "handle-score": null,
    "handle-page": null,
    missing: null,
    "active-route": "team 7 item 7",
  });
  assert.deepEqual(values[1], {
    "parsed-team": "8",
    "parsed-id": "8",
    "parsed-score": "43",
    resolved: "team=8;item=8;score=43",
    "handle-id": null,
    "handle-score": null,
    "handle-page": null,
    missing: null,
    "active-route": "team 8 item 8",
  });
  assert.doesNotMatch(responses[0].body, /team=999;|item=888;/);
  assert.notEqual(values[0].resolved, values[1].resolved);

  // Each concurrent request sends its own committed chain; the URL keeps matrix params.
  const concurrentSeeds = [];

  for (const response of responses) {
    concurrentSeeds.push(transferredSeed(response.body));
  }

  assert.deepEqual(
    concurrentSeeds[0],
    itemSeed("/teams/7/items/7;teamId=999;id=888?score=42", 7, 7, 42),
  );
  assert.deepEqual(concurrentSeeds[1], itemSeed("/teams/8/items/8?score=43", 8, 8, 43));

  // N1: the browser proof's URL. N2: a native wrapper consumes two segments before the team.
  const seeded = await requestSsr(origin + "/teams/7/items/7;teamId=999?score=42");
  const wrapped = await requestSsr(origin + "/wrapped/acme/teams/7/items/7?score=42");

  assert.equal(seeded.status, 200);
  assert.deepEqual(transferredSeed(seeded.body), proofSeed);
  assert.equal(wrapped.status, 200);
  assert.equal(inspectHtml(wrapped.body)["active-route"], "team 7 item 7");
  assert.deepEqual(
    transferredSeed(wrapped.body),
    itemSeed("/wrapped/acme/teams/7/items/7?score=42", 7, 7, 42, 2),
  );

  // N3: one resolver value JSON can't carry unchanged drops the page's seed, and the page
  // still renders; a value reached twice through different paths isn't a cycle.
  const valueSeeds = {};

  for (const kind of ["date", "bigint", "cycle", "array", "shared"]) {
    const response = await requestSsr(origin + "/values/" + kind);

    await writeFile(join(evidence, `http-values-${kind}.html`), response.body);
    assert.equal(response.status, 200, kind);
    assert.equal(inspectHtml(response.body, ["value-kind"])["value-kind"], kind);
    valueSeeds[kind] = transferredSeed(response.body) ?? null;
  }

  assert.equal(valueSeeds.date, null, "A Date gives no seed");
  assert.equal(valueSeeds.bigint, null, "A BigInt gives no seed");
  assert.equal(valueSeeds.cycle, null, "A cycle gives no seed");
  assert.equal(valueSeeds.array, null, "An array with an extra key gives no seed");
  assert.deepEqual(valueSeeds.shared, {
    url: "/values/shared",
    routes: [
      {
        id: "src/routes/values/$kind/route.ts",
        from: 0,
        to: 2,
        data: { value: { a: { x: 1 }, b: { x: 1 } } },
      },
    ],
  });

  // N4: a declared title travels; a record without resolvers sends no data.
  const titled = await requestSsr(origin + "/titled/1");

  assert.equal(titled.status, 200);
  assert.deepEqual(transferredSeed(titled.body), {
    url: "/titled/1",
    routes: [{ id: "src/routes/titled/$id/route.ts", from: 0, to: 2, title: "Titled 1" }],
  });
  await save("http-seeds.json", {
    concurrent: concurrentSeeds,
    seeded: transferredSeed(seeded.body),
    wrapped: transferredSeed(wrapped.body),
    values: valueSeeds,
    titled: transferredSeed(titled.body),
  });

  // Handle signals render server-side without any resolver, including a search fallback.
  const handleOnlyCases = {
    "/handle-only/31?score=47": { id: "31", score: "47", page: "1" },
    "/handle-only/32?score=x&page=3": { id: "32", score: "", page: "3" },
    "/handle-only/33?page=x": { id: "33", score: "", page: "1" },
    "/handle-only/34?page=2&page=5": { id: "34", score: "", page: "1" },
  };
  const handleValues = {};

  for (const [url, expected] of Object.entries(handleOnlyCases)) {
    const handleOnly = await requestSsr(origin + url);
    const rendered = inspectHtml(handleOnly.body);

    handleValues[url] = rendered;
    await writeFile(join(evidence, `http-handle-only-${expected.id}.html`), handleOnly.body);
    assert.equal(handleOnly.status, 200, url);
    assert.equal(rendered["handle-id"], expected.id, url);
    assert.equal(rendered["handle-score"], expected.score, url);
    assert.equal(rendered["handle-page"], expected.page, url);
    assert.equal(rendered.resolved, null, url);
    assert.equal(rendered.missing, null, url);
    assert.equal(rendered["active-route"], "other", url);
  }

  await save("http-handle-only.json", handleValues);

  // Invalid path params don't match, so the server renders the catchall instead of failing:
  // the team param, the item param and the handle-only param.
  const invalidValues = {};

  for (const url of ["/teams/x/items/7", "/teams/7/items/x?score=42", "/handle-only/x"]) {
    const response = await requestSsr(origin + url);
    const values = inspectHtml(response.body);

    assert.equal(response.status, 200, url);
    assert.equal(values.missing, "Not found", url);
    assert.equal(values.resolved, null, url);
    assert.equal(values["handle-id"], null, url);
    assert.equal(values["active-route"], "other", url);
    invalidValues[url] = { status: response.status, values };
  }
  // An extension route with no authored callback: handles parse params and search, and the
  // extension's input() never runs (no injection-context error either).
  const extensionPlain = await requestSsr(origin + "/ext-plain/41?score=47&page=x");
  const plainValues = inspectHtml(extensionPlain.body, [
    "ext-id",
    "ext-score",
    "ext-page",
    "ext-calls",
  ]);

  await writeFile(join(evidence, "http-ext-plain.html"), extensionPlain.body);
  assert.equal(extensionPlain.status, 200);
  assert.deepEqual(plainValues, {
    "ext-id": "41",
    "ext-score": "47",
    "ext-page": "1",
    "ext-calls": "0",
  });

  // Two overlapping requests meet at an asynchronous resolver barrier; each request's
  // callbacks see its own REQUEST, and input() runs once per phase per request.
  const concurrent = await Promise.all([
    requestSsr(origin + "/ext-concurrent/1?who=A"),
    requestSsr(origin + "/ext-concurrent/2?who=B"),
  ]);
  const concurrentExtension = [];

  for (const [index, response] of concurrent.entries()) {
    await writeFile(join(evidence, `http-ext-concurrent-${index}.html`), response.body);
    assert.equal(response.status, 200);
    concurrentExtension.push(inspectHtml(response.body, ["ext-request", "ext-calls"]));
  }

  assert.match(concurrentExtension[0]["ext-request"], /\/ext-concurrent\/1\?who=A$/);
  assert.match(concurrentExtension[1]["ext-request"], /\/ext-concurrent\/2\?who=B$/);
  assert.equal(concurrentExtension[0]["ext-calls"], "2");
  assert.equal(concurrentExtension[1]["ext-calls"], "2");
  assert.doesNotMatch(nodeStdout + nodeStderr, /NG0203/);

  await save("http-observations.json", {
    alias: { status: alias.status, location: location.href },
    concurrentValues: values,
    handleOnly: handleValues,
    invalidValues,
    extension: { plain: plainValues, concurrent: concurrentExtension },
  });
} catch (error) {
  nodeFailures.push(error);
} finally {
  let timer;

  try {
    const pid = node.pid;

    if (pid && node.exitCode === null && node.signalCode === null) {
      timer = setTimeout(() => {
        if (node.exitCode === null && node.signalCode === null) {
          try {
            process.kill(-pid, "SIGKILL");
          } catch (error) {
            nodeFailures.push(error);
          }
        }
      }, 3000);
      process.kill(-pid, "SIGTERM");
    }
  } catch (error) {
    nodeFailures.push(error);
  } finally {
    // CLOSE follows child exit AND stdio drain; exit alone can lose buffered errors.
    await nodeClosed;
    clearTimeout(timer);

    const writes = await Promise.allSettled([
      writeFile(join(evidence, "node-server.stdout"), nodeStdout),
      writeFile(join(evidence, "node-server.stderr"), nodeStderr),
      save("node-server.exit.json", { code: node.exitCode, signal: node.signalCode, closed: true }),
    ]);

    for (const result of writes) {
      if (result.status === "rejected") {
        nodeFailures.push(result.reason);
      }
    }
  }
}

try {
  assert.equal(nodeStderr, "", "Valid native SSR proof must not log stderr errors");
  assert.doesNotMatch(nodeStdout, /unhandledRejection|uncaughtException|\berror\b/i);
} catch (error) {
  nodeFailures.push(error);
}

if (nodeFailures.length > 0) {
  process.exitCode = 1;

  throw new AggregateError(
    nodeFailures,
    "Native SSR HTTP proof or cleanup failed; raw channels retained",
  );
}

const outputs = [];
let subscription;
let browser;
let allowScripts;
const browserFailures = [];
const serve = await architect.scheduleTarget({ project: "proof", target: "serve" }, {}, { logger });

try {
  subscription = serve.output.subscribe((output) => outputs.push(output));

  const deadline = Date.now() + 90000;

  while (!outputs.some((output) => output.success && output.baseUrl)) {
    assert.ok(Date.now() < deadline, JSON.stringify(logs));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const output = outputs.find((output) => output.success && output.baseUrl);
  const baseUrl = new URL(output.baseUrl).origin;
  const response = await requestSsr(baseUrl + "/teams/7/items/7;teamId=999?score=42");

  await save("dev-ssr.json", {
    url: response.url,
    status: response.status,
    headers: response.headers,
  });
  await writeFile(join(evidence, "dev-ssr.html"), response.body);
  assert.equal(response.status, 200);

  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  });

  // Handles created below their route in the browser (SPEC §6, §7): cold hydration keeps the
  // server's editor, client navigation into and between agenda's pages, agenda's navigation
  // targets, calls from outside agenda, and crews' handle across a reused and a reattached
  // roster page. Each flow gets its own page; its observations are saved before any assertion.
  const agendaRecord = "src/routes/agenda/route.ts";
  const agendaObservations = {};

  async function agendaVisit(name, run) {
    const visitContext = await browser.newContext({
      recordVideo: { dir: join(evidence, "agenda-videos", name) },
    });
    const visitPage = await visitContext.newPage();
    const pageErrors = [];
    const warnings = [];
    let pageDocuments = 0;

    visitPage.setDefaultTimeout(15000);
    visitPage.on("pageerror", (error) => pageErrors.push(error.message));
    visitPage.on("console", (message) => {
      if (message.type() === "error") {
        pageErrors.push(message.text());
      } else if (message.type() === "warning") {
        warnings.push(message.text());
      }
    });
    visitPage.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === visitPage.mainFrame()) {
        pageDocuments += 1;
      }
    });

    try {
      const observed = await run(visitPage);

      agendaObservations[name] = {
        ...observed,
        errors: pageErrors,
        warnings,
        documents: pageDocuments,
      };
    } finally {
      await visitContext.close();
      await save("agenda-browser.json", agendaObservations);
    }

    return agendaObservations[name];
  }

  async function settled(target) {
    await target.waitForFunction(() => document.documentElement.dataset.proofStable === "true");
  }

  // A client navigation through the router, then the rendered result.
  async function clientVisit(target, url) {
    const navigated = await target.evaluate(
      (next) => window.proofApp.router.navigateByUrl(next),
      url,
    );

    assert.equal(navigated, true, "client navigation to " + url);
  }

  // Clicks a control that navigates and waits for the router to finish that navigation.
  async function clickNavigation(target, id) {
    const finished = target.evaluate(
      () =>
        new Promise((resolve) => {
          const subscription = window.proofApp.router.events.subscribe((event) => {
            // NavigationEnd, NavigationCancel, NavigationError, NavigationSkipped.
            if ([1, 2, 3, 16].includes(event.type)) {
              subscription.unsubscribe();
              resolve();
            }
          });

          // A click that starts no navigation leaves the URL as it was.
          setTimeout(() => {
            subscription.unsubscribe();
            resolve();
          }, 10000);
        }),
    );

    await target.click("#" + id);
    await finished;

    return target.evaluate(() => window.proofApp.router.url);
  }

  function agendaView(target) {
    return target.evaluate(() => {
      const text = (id) => document.getElementById(id)?.textContent.trim() ?? null;
      const href = (id) => document.getElementById(id)?.getAttribute("href") ?? null;

      return {
        leaf: text("agenda-leaf"),
        heading: text("agenda-heading"),
        owner: text("agenda-owner"),
        pageOwner: text("agenda-page-owner"),
        links: [href("agenda-own-link"), href("agenda-up-link"), href("agenda-to-link")],
      };
    });
  }

  function crewView(target) {
    return target.evaluate(() => ({
      ancestor: document.getElementById("crew-ancestor")?.textContent ?? null,
      own: document.getElementById("crew-own")?.textContent ?? null,
      sameParent: document.getElementById("crew-parent")?.textContent ?? null,
      draft: document.getElementById("crew-draft")?.value ?? null,
      sameReader: window.proofCrewReader === document.getElementById("crew-ancestor"),
    }));
  }

  for (const { path, file, leaf, owner } of agendaPages) {
    const hydrated = await agendaVisit("hydrate-" + file, async (target) => {
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });

      await target.route("**/*", async (route) => {
        if (route.request().resourceType() === "script") {
          await held;
        }

        await route.continue();
      });

      try {
        await target.goto(baseUrl + path, { waitUntil: "commit" });
        await target.waitForSelector("#agenda-editor", { state: "attached" });
        await target.evaluate(() => {
          window.proofAgendaEditor = document.getElementById("agenda-editor");
          window.proofServerMarker = window.proofAgendaEditor.dataset.client ?? null;
        });
      } finally {
        release();
      }

      await settled(target);

      return {
        ...(await agendaView(target)),
        ...(await target.evaluate(() => ({
          serverMarker: window.proofServerMarker,
          clientMarker: document.getElementById("agenda-editor")?.dataset.client ?? null,
          sameEditor: window.proofAgendaEditor === document.getElementById("agenda-editor"),
        }))),
      };
    });

    assert.deepEqual(
      {
        leaf: hydrated.leaf,
        heading: hydrated.heading,
        serverMarker: hydrated.serverMarker,
        clientMarker: hydrated.clientMarker,
        errors: hydrated.errors,
        documents: hydrated.documents,
      },
      {
        leaf,
        heading: "Agenda",
        serverMarker: null,
        clientMarker: "ready",
        errors: [],
        documents: 1,
      },
      `${path}: the editor rendered in the browser (its client-only marker), with no console error`,
    );
    assert.deepEqual(
      { owner: hydrated.owner, pageOwner: hydrated.pageOwner },
      { owner: "agenda", pageOwner: owner },
      `${path}: after cold hydration, agenda's handle shows agenda's owner and the page's handle its own`,
    );
    assert.equal(hydrated.sameEditor, true, `${path}: hydration keeps the server's editor node`);
  }

  const agendaNavigation = await agendaVisit("client-navigation", async (target) => {
    await target.goto(baseUrl + "/");
    await settled(target);
    await clientVisit(target, "/agenda/new/chore");
    await target.waitForSelector("#agenda-editor");

    const intoNew = await agendaView(target);

    await clientVisit(target, "/agenda/7");
    await target.waitForFunction(
      () => document.getElementById("agenda-leaf")?.textContent.trim() === "Entry 7",
    );

    const between = await agendaView(target);

    await clientVisit(target, "/agenda/new/chore");
    await target.waitForSelector("#agenda-up-nav");

    const up = await clickNavigation(target, "agenda-up-nav");

    await clientVisit(target, "/agenda/7");
    await target.waitForSelector("#agenda-to-nav");

    const to = await clickNavigation(target, "agenda-to-nav");

    // Each navigation starts from a page the editor renders, whatever the previous one reached.
    if (to !== "/agenda/8") {
      await clientVisit(target, "/agenda/8");
    }

    await target.waitForFunction(
      () => document.getElementById("agenda-leaf")?.textContent.trim() === "Entry 8",
    );

    const own = await clickNavigation(target, "agenda-own-nav");
    const editorAfterOwn = await target.evaluate(
      () => document.getElementById("agenda-editor") !== null,
    );

    return { intoNew, between, up, to, own, editorAfterOwn };
  });
  const agendaLinkValues = ["/agenda", "/", "/agenda/8"];

  assert.deepEqual(
    agendaNavigation.intoNew,
    {
      leaf: "New chore",
      heading: "Agenda",
      owner: "agenda",
      pageOwner: "new entry",
      links: agendaLinkValues,
    },
    "client navigation into agenda/new/chore",
  );
  assert.deepEqual(
    agendaNavigation.between,
    {
      leaf: "Entry 7",
      heading: "Agenda",
      owner: "agenda",
      pageOwner: "entry",
      links: agendaLinkValues,
    },
    "client navigation between agenda's pages",
  );
  assert.equal(agendaNavigation.up, "/", "agenda's '..' navigation");
  assert.equal(agendaNavigation.to, "/agenda/8", "agenda's navigation to entry 8");
  assert.equal(agendaNavigation.own, "/agenda", "agenda's own navigation");
  // agenda has no page: its own URL renders an empty primary outlet.
  assert.equal(agendaNavigation.editorAfterOwn, false);
  assert.deepEqual(agendaNavigation.errors, []);

  const outside = await agendaVisit("outside", async (target) => {
    await target.goto(baseUrl + "/");
    await settled(target);
    await clientVisit(target, "/agenda/7");
    await target.waitForSelector("#agenda-editor");

    const shell = await target.evaluate(() => ({
      url: window.proofApp.router.url,
      result: window.proofApp.agendaFromShell(),
    }));

    await clientVisit(target, "/sibling");
    await target.waitForSelector("#sibling-agenda");

    const sibling = await target.evaluate(() =>
      document.getElementById("sibling-agenda").textContent.trim(),
    );

    return { shell, sibling };
  });

  assert.deepEqual(
    outside.shell,
    {
      url: "/agenda/7",
      result: `Cannot inject route ${agendaRecord}: nearest generated record is none`,
    },
    "the bootstrapped shell's call, with an agenda page active, names no nearest record",
  );
  assert.equal(
    outside.sibling,
    `Cannot inject route ${agendaRecord}: nearest generated record is src/routes/sibling/route.ts`,
    "a sibling page's call after client navigation",
  );
  assert.deepEqual(outside.errors, []);

  const reused = await agendaVisit("crew-reuse", async (target) => {
    await target.goto(baseUrl + "/");
    await settled(target);
    await clientVisit(target, "/crews/1/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "1");
    await target.evaluate(() => {
      window.proofCrewReader = document.getElementById("crew-ancestor");
    });
    await target.fill("#crew-draft", "kept on reuse");

    const first = await crewView(target);

    await clientVisit(target, "/crews/2/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "2");

    return { first, second: await crewView(target) };
  });

  assert.deepEqual(reused.first, {
    ancestor: "1",
    own: "1",
    sameParent: "true",
    draft: "kept on reuse",
    sameReader: true,
  });
  assert.deepEqual(
    reused.second,
    { ancestor: "2", own: "2", sameParent: "true", draft: "kept on reuse", sameReader: true },
    "same-record reuse: crews' handle params() follows crew 1 → 2",
  );
  assert.deepEqual(reused.errors, []);

  const reattached = await agendaVisit("crew-reattach", async (target) => {
    await target.goto(baseUrl + "/");
    await settled(target);
    await clientVisit(target, "/crews/1/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "1");
    await target.evaluate(() => {
      window.proofCrewReader = document.getElementById("crew-ancestor");
    });
    await target.fill("#crew-draft", "kept while stored");

    const first = await crewView(target);

    await clientVisit(target, "/");

    const stored = await target.evaluate(() => window.proofCrewReader.isConnected);

    await clientVisit(target, "/crews/3/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "3");

    return { first, stored, reattached: await crewView(target) };
  });

  assert.deepEqual(reattached.first, {
    ancestor: "1",
    own: "1",
    sameParent: "true",
    draft: "kept while stored",
    sameReader: true,
  });
  assert.equal(reattached.stored, false, "the roster page is stored, not rendered, at /");
  assert.deepEqual(
    reattached.reattached,
    { ancestor: "3", own: "3", sameParent: "false", draft: "kept while stored", sameReader: true },
    "reattach: crews' handle follows the page to the new crew record",
  );
  assert.deepEqual(reattached.errors, []);

  // A stored roster page's crews record handed to squads by the reuse strategy (SPEC §7): the
  // detached reader's crews handle keeps its last values, then follows again once the page is
  // reattached under a crews record.
  const repurposed = await agendaVisit("crew-repurposed", async (target) => {
    await target.goto(baseUrl + "/");
    await settled(target);
    await clientVisit(target, "/crews/1/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "1");
    await clientVisit(target, "/squads/2/other");
    await target.waitForSelector("#squad-other");

    const stored = await target.evaluate(() => {
      const roster = window.proofRoster;
      const read = () => {
        try {
          return String(window.proofCrewReaderComponent.route.params().crewId);
        } catch (error) {
          return String(error);
        }
      };

      return {
        rendered: document.getElementById("crew-ancestor") !== null,
        exchanged:
          window.proofApp.router.routerState.root.firstChild === roster.firstParent &&
          roster.firstParent.snapshot.routeConfig?.path === "squads/:squadId",
        crewId: read(),
      };
    });

    await clientVisit(target, "/crews/3/roster");
    await target.waitForFunction(() => document.getElementById("crew-own")?.textContent === "3");

    return { stored, reattached: await crewView(target) };
  });

  assert.deepEqual(
    { rendered: repurposed.stored.rendered, exchanged: repurposed.stored.exchanged },
    { rendered: false, exchanged: true },
    "the stored roster's crews record now carries squads' snapshot",
  );
  assert.equal(
    repurposed.stored.crewId,
    "1",
    "a stored page's crews handle keeps its last values while its record carries another route",
  );
  assert.deepEqual(
    { ancestor: repurposed.reattached.ancestor, own: repurposed.reattached.own },
    { ancestor: "3", own: "3" },
    "reattached under a crews record, the crews handle follows again",
  );
  assert.deepEqual(repurposed.errors, []);

  const context = await browser.newContext({ recordVideo: { dir: join(evidence, "videos") } });
  const page = await context.newPage();
  const errors = [];
  const consoleMessages = [];
  const requests = [];
  let documents = 0;

  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    consoleMessages.push({ type: message.type(), text: message.text() });

    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("request", (request) => {
    requests.push({
      url: request.url(),
      resourceType: request.resourceType(),
      navigation: request.isNavigationRequest(),
    });

    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents += 1;
    }
  });

  const scripts = new Promise((resolve) => {
    allowScripts = resolve;
  });

  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.origin !== baseUrl) {
      await route.abort();

      return;
    }

    if (request.resourceType() === "script") {
      await scripts;
    }

    await route.continue();
  });
  await page.goto(baseUrl + "/teams/7/items/7;teamId=999?score=42", { waitUntil: "commit" });
  await page.waitForSelector("#resolved", { state: "attached" });

  const before = await page.evaluate(() => {
    const selectors = [
      "proof-item",
      "#item-article",
      "#parsed",
      "#resolved",
      "#parsed-team",
      "#parsed-id",
      "#parsed-score",
    ];
    const nodes = [document];

    for (const selector of selectors) {
      const node = document.querySelector(selector);

      if (!node) {
        throw new Error("Missing original SSR node: " + selector);
      }

      nodes.push(node);
    }

    const textNodes = [];

    for (const selector of ["#parsed-team", "#parsed-id", "#parsed-score", "#resolved"]) {
      textNodes.push(document.querySelector(selector).firstChild);
    }

    window.proofOriginalNodes = nodes;
    window.proofOriginalTexts = textNodes;

    return {
      resolved: document.querySelector("#resolved").textContent,
      html: document.documentElement.outerHTML,
    };
  });

  await writeFile(join(evidence, "browser-before-hydration.html"), before.html);
  assert.equal(before.resolved, "team=7;item=7;score=42");

  // Every text the shell's active route shows from the server HTML through hydration. With
  // provideActiveRouteHydration(), the client's reader reads the server's route from its first
  // read, so the shell never shows its fallback, and keeps the same text node.
  const activeBefore = await page.evaluate(() => {
    const node = document.querySelector("#active-route");

    window.proofActiveNode = node;
    window.proofActiveText = node.firstChild;
    window.proofActiveTexts = [node.textContent];
    new MutationObserver(() => {
      const text = document.querySelector("#active-route")?.textContent ?? null;

      if (window.proofActiveTexts.at(-1) !== text) {
        window.proofActiveTexts.push(text);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });

    return node.textContent;
  });

  assert.equal(activeBefore, "team 7 item 7");

  const devSeed = await page.evaluate(
    (key) => JSON.parse(document.querySelector("script#ng-state").textContent)[key],
    seedKey,
  );

  assert.deepEqual(devSeed, proofSeed);
  await page.screenshot({ path: join(evidence, "seed-before-scripts.png") });
  allowScripts();
  await page.waitForFunction(() => document.documentElement.dataset.proofStable === "true");

  // Hydration depth: the client's initial navigation resolves teams/$teamId's children table,
  // fetched once (a preloaded output is reused), before activation and stability.
  const devHints = preloadHints(before.html, page.url());
  const scriptUrls = [
    ...new Set(
      requests.filter((entry) => entry.resourceType === "script").map((entry) => entry.url),
    ),
  ];
  const tableUrls = [];

  for (const url of scriptUrls) {
    if ((await (await fetch(url)).text()).includes('path: "items/:id"')) {
      tableUrls.push(url);
    }
  }

  const timeline = await page.evaluate(() => window.proofTimeline);
  const configs = timeline.filter((entry) => entry.event === "config");
  const activations = timeline.filter((entry) => entry.event === "activation");
  const stable = timeline.find((entry) => entry.event === "stable");

  await save("browser-hydration-depth.json", { devHints, scriptUrls, tableUrls, timeline });
  assert.equal(tableUrls.length, 1, "One served output holds the children table");
  assert.ok(devHints.includes(tableUrls[0]), "The server hints the children table");
  assert.equal(
    requests.filter((entry) => entry.url === tableUrls[0]).length,
    1,
    "The children table is fetched exactly once",
  );
  // Angular reports a loaded component the same way; teams/$teamId has no page, so its event is
  // its children table's. No order between the table and the page is asserted.
  const table = configs.filter((entry) => entry.path === "teams/:teamId");

  assert.equal(table.length, 1, "teams/$teamId's children load once");
  assert.ok(activations.length > 0 && stable);
  assert.ok(table[0].at < activations[0].at, "Configuration resolves before activation");
  assert.ok(activations.at(-1).at <= stable.at, "and activation before stability");

  const activeHydrated = await page.evaluate(() => {
    const node = document.querySelector("#active-route");

    return {
      retained: node === window.proofActiveNode && node.firstChild === window.proofActiveText,
      text: node.textContent,
      texts: window.proofActiveTexts,
    };
  });

  assert.deepEqual(activeHydrated, {
    retained: true,
    text: "team 7 item 7",
    texts: ["team 7 item 7"],
  });

  // The first read is the seeded item before any navigation started, with the full handle;
  // the commit hands the same handles over, to the reactive and the never-read reader alike.
  const seedHandover = await page.evaluate(() => ({
    start: window.proofStart,
    firstLink: window.proofFirstLink,
    firstData: window.proofFirstData,
    firstIsActive: window.proofFirst === window.proofApp.active(),
    firstTeamIsActive: window.proofFirst?.chain[0] === window.proofApp.active().chain[0],
    quietFirstIsQuiet: window.proofQuietFirst === window.proofApp.quiet(),
  }));

  assert.deepEqual(seedHandover, {
    start: { navigated: false, navigating: false },
    firstLink: "/teams/7/items/8?score=43",
    firstData: proofSeed.routes[1].data,
    firstIsActive: true,
    firstTeamIsActive: true,
    quietFirstIsQuiet: true,
  });
  await page.screenshot({ path: join(evidence, "seed-hydrated.png") });

  const hydrated = await page.evaluate(() => {
    const selectors = [
      "proof-item",
      "#item-article",
      "#parsed",
      "#resolved",
      "#parsed-team",
      "#parsed-id",
      "#parsed-score",
    ];
    const current = [document];

    for (const selector of selectors) {
      current.push(document.querySelector(selector));
    }

    for (let index = 0; index < current.length; index += 1) {
      if (current[index] !== window.proofOriginalNodes[index]) {
        throw new Error("Hydration replaced original node " + index);
      }
    }

    const texts = ["#parsed-team", "#parsed-id", "#parsed-score", "#resolved"];

    for (let index = 0; index < texts.length; index += 1) {
      if (document.querySelector(texts[index]).firstChild !== window.proofOriginalTexts[index]) {
        throw new Error("Hydration replaced original text Node " + index);
      }
    }

    window.proofOriginalInstance = window.proofItemInstance;

    if (!window.proofOriginalInstance) {
      throw new Error("No actual browser item instance");
    }

    return {
      retainedNodes: true,
      retainedTextNodes: true,
      stable: true,
      parsedTeam: document.querySelector("#parsed-team").textContent,
      parsedId: document.querySelector("#parsed-id").textContent,
      parsedScore: document.querySelector("#parsed-score").textContent,
      resolved: document.querySelector("#resolved").textContent,
    };
  });

  assert.equal(hydrated.parsedTeam, "7");
  assert.equal(hydrated.parsedId, "7");
  assert.equal(hydrated.parsedScore, "42");
  assert.equal(hydrated.resolved, "team=7;item=7;score=42");

  const directLink = page.locator("#direct");
  const aliasLink = page.locator("#alias");
  const queryLink = page.locator("#query");
  const directHref = await directLink.getAttribute("href");
  const aliasHref = await aliasLink.getAttribute("href");

  assert.equal(directHref, "/teams/7/items/8?score=43");
  assert.equal(aliasHref, "/teams/7/old-items/8?score=99#old");
  await aliasLink.click();
  await page.waitForURL(baseUrl + "/teams/7/items/8");
  await page.waitForFunction(
    () => document.querySelector("#resolved")?.textContent === "team=7;item=8;score=undefined",
  );

  assert.equal(await page.locator("#active-route").textContent(), "team 7 item 8");
  assert.equal(
    await page.evaluate(() => window.proofFirst === window.proofApp.active()),
    true,
    "The adopted handle stays the active route across the alias navigation",
  );

  const idView = page.locator("#parsed-id");
  const scoreView = page.locator("#parsed-score");
  const aliasId = await idView.textContent();
  const aliasScore = await scoreView.textContent();

  assert.equal(aliasId, "8");
  assert.equal(aliasScore, "");
  assert.equal(documents, 1);

  const aliasIdentity = await page.evaluate(() => {
    return (
      window.proofOriginalNodes[0] === document &&
      window.proofOriginalNodes[1] === document.querySelector("proof-item") &&
      window.proofOriginalNodes[2] === document.querySelector("#item-article") &&
      window.proofOriginalInstance === window.proofItemInstance
    );
  });

  assert.equal(aliasIdentity, true);
  await queryLink.click();
  await page.waitForURL(baseUrl + "/teams/7/items/8?score=44");
  await page.waitForFunction(
    () => document.querySelector("#resolved")?.textContent === "team=7;item=8;score=44",
  );

  const queryScore = await scoreView.textContent();
  const final = await page.evaluate(() => {
    const selectors = [
      "proof-item",
      "#item-article",
      "#parsed",
      "#resolved",
      "#parsed-team",
      "#parsed-id",
      "#parsed-score",
    ];
    let retained = window.proofOriginalNodes[0] === document;

    for (let index = 0; index < selectors.length; index += 1) {
      if (window.proofOriginalNodes[index + 1] !== document.querySelector(selectors[index])) {
        retained = false;
      }
    }

    return {
      url: location.href,
      retainedNodes: retained,
      retainedComponent: window.proofOriginalInstance === window.proofItemInstance,
      parsed: document.querySelector("#parsed").textContent,
      resolved: document.querySelector("#resolved").textContent,
      html: document.documentElement.outerHTML,
    };
  });

  assert.equal(queryScore, "44");
  assert.equal(final.retainedNodes, true);
  assert.equal(final.retainedComponent, true);
  assert.equal(documents, 1);
  assert.deepEqual(errors, []);
  assert.equal(
    consoleMessages.some((message) => message.text.includes("active route not seeded")),
    false,
  );
  await save("browser-observations.json", {
    activeHydrated,
    hydrated,
    directHref,
    aliasHref,
    aliasIdentity,
    queryScore,
    final,
    documents,
    errors,
    consoleMessages,
    requests,
  });
  await writeFile(join(evidence, "browser-after-navigation.html"), final.html);

  const videos = { main: await page.video()?.path() };
  const cases = {};
  const proofPath = "/teams/7/items/7;teamId=999?score=42";

  // One fresh page of the proof URL plus `markers`: scripts wait until the shell's history is
  // observed and `prepare` ran; with `hold`, the children table's response waits for `release`.
  async function visit(name, markers, { hold = false, prepare } = {}) {
    const visitPage = await context.newPage();
    const visitErrors = [];
    const warnings = [];
    const visitRequests = [];
    let releaseScripts;
    let releaseTable;
    const scriptsReleased = new Promise((resolve) => {
      releaseScripts = resolve;
    });
    const tableReleased = new Promise((resolve) => {
      releaseTable = resolve;
    });

    videos[name] = await visitPage.video()?.path();
    visitPage.on("pageerror", (error) => visitErrors.push(error.message));
    visitPage.on("console", (message) => {
      if (message.type() === "error") {
        visitErrors.push(message.text());
      } else if (message.type() === "warning" && message.text().includes("@loozo/angular-router")) {
        warnings.push(message.text());
      }
    });
    visitPage.on("request", (request) => visitRequests.push(request.url()));
    await visitPage.route("**/*", async (route) => {
      const request = route.request();

      if (new URL(request.url()).origin !== baseUrl) {
        await route.abort();

        return;
      }

      if (request.resourceType() !== "script") {
        await route.continue();

        return;
      }

      await scriptsReleased;

      if (!hold) {
        await route.continue();

        return;
      }

      const response = await route.fetch();
      const body = await response.text();

      if (body.includes('path: "items/:id"')) {
        await tableReleased;
      }

      await route.fulfill({ response, body });
    });
    await visitPage.goto(baseUrl + proofPath + markers, { waitUntil: "commit" });
    await visitPage.waitForSelector("script#ng-state", { state: "attached" });
    await visitPage.evaluate(() => {
      window.proofActiveTexts = [document.querySelector("#active-route").textContent];
      new MutationObserver(() => {
        const text = document.querySelector("#active-route")?.textContent ?? null;

        if (window.proofActiveTexts.at(-1) !== text) {
          window.proofActiveTexts.push(text);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    if (prepare) {
      await prepare(visitPage);
    }

    releaseScripts();

    const stable = () =>
      visitPage.waitForFunction(() => document.documentElement.dataset.proofStable === "true");
    const observe = () =>
      visitPage.evaluate(() => {
        const terminal = new Set([
          "NavigationEnd",
          "NavigationCancel",
          "NavigationError",
          "NavigationSkipped",
        ]);

        return {
          texts: window.proofActiveTexts,
          text: document.querySelector("#active-route")?.textContent ?? null,
          firstSeeded: window.proofFirst !== undefined,
          success: window.proofApp.router.lastSuccessfulNavigation() !== null,
          terminal: window.proofEvents.filter((event) => terminal.has(event.type)),
          address: location.pathname + location.search,
        };
      });
    const finish = async (extra = {}) => {
      const observed = await observe();

      await visitPage.screenshot({ path: join(evidence, `seed-${name}.png`) });
      cases[name] = { ...observed, ...extra, errors: visitErrors, warnings };
      await visitPage.close();

      return cases[name];
    };

    return {
      page: visitPage,
      errors: visitErrors,
      warnings,
      requests: visitRequests,
      releaseTable,
      stable,
      finish,
    };
  }

  const notSeeded = (reason) => `@loozo/angular-router: active route not seeded (${reason})`;

  // B2: the client's item guard diverges from the server's.
  const rejected = await visit("reject", "&reject=1");

  await rejected.stable();

  const rejectedBefore = await rejected.page.evaluate(() => ({
    texts: [...window.proofActiveTexts],
    success: window.proofApp.router.lastSuccessfulNavigation() !== null,
  }));

  assert.deepEqual(rejectedBefore, { texts: ["team 7 item 7", "none"], success: false });
  await rejected.page.screenshot({ path: join(evidence, "seed-reject-rejected.png") });
  // A later success at the seeded destination: neither reader, the quiet one unread since the
  // rejection, adopts its retired seeded handles.
  await rejected.page.evaluate(() =>
    window.proofApp.router.navigateByUrl("/teams/7/items/7;teamId=999?score=44"),
  );
  await rejected.page.waitForFunction(
    () => document.querySelector("#active-route")?.textContent === "team 7 item 7",
  );

  const rejectedLater = await rejected.page.evaluate(() => ({
    quietReplaced: window.proofQuietFirst !== window.proofApp.quiet(),
    quietFrozen: window.proofQuietFirst.search().score,
    quietLive: window.proofApp.quiet().search().score,
    activeReplaced: window.proofFirst !== window.proofApp.active(),
    activeFrozen: window.proofFirst.search().score,
    activeLive: window.proofApp.active().search().score,
  }));

  assert.deepEqual(rejectedLater, {
    quietReplaced: true,
    quietFrozen: 42,
    quietLive: 44,
    activeReplaced: true,
    activeFrozen: 42,
    activeLive: 44,
  });

  const rejectCase = await rejected.finish({ before: rejectedBefore, later: rejectedLater });

  assert.deepEqual(rejectCase.errors, []);
  assert.deepEqual(rejectCase.warnings, []);

  const redirected = await visit("redirect", "&redirect=1");

  await redirected.stable();

  const redirectIdentity = await redirected.page.evaluate(() => ({
    firstIsActive: window.proofFirst === window.proofApp.active(),
    id: window.proofApp.active().params().id,
  }));
  const redirectCase = await redirected.finish({ identity: redirectIdentity });

  assert.deepEqual(redirectCase.texts, ["team 7 item 7", "team 7 item 8"]);
  assert.deepEqual(redirectIdentity, { firstIsActive: true, id: 8 });
  assert.equal(redirectCase.success, true);
  assert.deepEqual(redirectCase.errors, []);

  // A NavigationEnd listener registered before the provider navigates again: the nested same-URL
  // skip reaches the provider first, yet the seed is handed over to the commit that succeeded.
  const reentered = await visit("reenter", "&reenter=1");

  await reentered.stable();

  const reenterIdentity = await reentered.page.evaluate(() => ({
    firstIsActive: window.proofFirst === window.proofApp.active(),
    quietFirstIsQuiet: window.proofQuietFirst === window.proofApp.quiet(),
  }));
  const reenterCase = await reentered.finish({ identity: reenterIdentity });

  assert.deepEqual(
    reenterCase.terminal.map(({ type, code }) => ({ type, code })),
    [
      { type: "NavigationSkipped", code: 0 },
      { type: "NavigationEnd", code: undefined },
    ],
  );
  assert.deepEqual(reenterCase.texts, ["team 7 item 7"]);
  assert.equal(reenterCase.firstSeeded, true);
  assert.equal(reenterCase.success, true);
  assert.deepEqual(reenterIdentity, { firstIsActive: true, quietFirstIsQuiet: true });
  assert.deepEqual(reenterCase.errors, []);
  assert.deepEqual(reenterCase.warnings, []);

  // The throwing guard: Angular reports the initial navigation's error through ErrorHandler.
  const failed = await visit("fail", "&fail=1");

  await failed.stable();

  const failCase = await failed.finish();

  assert.deepEqual(failCase.texts, ["team 7 item 7", "none"]);
  assert.equal(failCase.success, false);
  assert.ok(
    failCase.terminal.some(
      (event) => event.type === "NavigationError" && event.error === "proof-seed-guard-failure",
    ),
    JSON.stringify(failCase.terminal),
  );
  assert.ok(failCase.errors.length > 0);

  for (const error of failCase.errors) {
    assert.match(error, /proof-seed-guard-failure/);
  }

  // B3: outcomes during the provider's wait for the children table.
  const raceRejected = await visit("race-reject", "&race=reject", { hold: true });

  await raceRejected.page.waitForFunction(() =>
    window.proofEvents?.some((event) => event.type === "NavigationCancel" && event.code === 3),
  );
  raceRejected.releaseTable();
  await raceRejected.stable();

  const raceRejectCase = await raceRejected.finish();

  assert.deepEqual(raceRejectCase.texts, ["team 7 item 7", "none"]);
  assert.equal(raceRejectCase.firstSeeded, false);
  assert.equal(raceRejectCase.success, false);
  assert.deepEqual(raceRejectCase.errors, []);
  assert.deepEqual(raceRejectCase.warnings, []);

  const raceUrl = await visit("race-url", "&race=url", { hold: true });

  await raceUrl.page.waitForFunction(() => window.proofWaiting === true);
  await raceUrl.page.evaluate(() =>
    history.replaceState(history.state, "", "/teams/7/items/7;teamId=999?score=43&race=url"),
  );
  raceUrl.releaseTable();
  await raceUrl.stable();

  const raceUrlScore = await raceUrl.page.evaluate(() => window.proofApp.active()?.search().score);
  const raceUrlCase = await raceUrl.finish({ score: raceUrlScore });

  assert.deepEqual(raceUrlCase.texts, ["team 7 item 7", "none", "team 7 item 7"]);
  assert.equal(raceUrlCase.firstSeeded, false);
  assert.equal(raceUrlScore, 43);
  assert.deepEqual(raceUrlCase.warnings, [notSeeded("URL changed")]);
  assert.deepEqual(raceUrlCase.errors, []);

  // An app initializer listed before the provider requests a navigation Angular skips
  // synchronously: observation started earlier, in the provider's environment initializer.
  const raceSkipped = await visit("race-skip", "&race=skip");

  await raceSkipped.stable();

  const raceSkipCase = await raceSkipped.finish();

  assert.deepEqual(raceSkipCase.terminal, [
    { type: "NavigationSkipped", id: raceSkipCase.terminal[0]?.id, code: 1 },
  ]);
  assert.deepEqual(raceSkipCase.texts, ["team 7 item 7", "none"]);
  assert.equal(raceSkipCase.firstSeeded, false);
  assert.equal(raceSkipCase.success, false);
  assert.equal(raceSkipCase.address, proofPath + "&race=skip");
  assert.deepEqual(raceSkipCase.warnings, []);
  assert.deepEqual(raceSkipCase.errors, []);

  // B4: the client's team canMatch refuses after the seed loaded the server's tables.
  const refused = await visit("refuse", "&refuse=1");

  await refused.stable();

  const refusedProbe = await refused.page.evaluate(() => ({
    itemCopyEvaluated: globalThis.proofItemCopyEvaluated === true,
    teamConfigs: window.proofTimeline.filter(
      (entry) => entry.event === "config" && entry.path === "teams/:teamId",
    ).length,
  }));
  const refusedTableRequests = refused.requests.filter((url) => url === tableUrls[0]).length;
  const refuseCase = await refused.finish({ ...refusedProbe, tableRequests: refusedTableRequests });

  assert.deepEqual(refuseCase.texts, ["team 7 item 7", "other"]);
  assert.deepEqual(refusedProbe, { itemCopyEvaluated: true, teamConfigs: 0 });
  assert.equal(refusedTableRequests, 1);
  assert.deepEqual(refuseCase.errors, []);

  // B5: seeds the browser can't use fall back to the undefined state until the commit.
  async function editSeed(target, edit) {
    await target.evaluate(
      ({ key, edit }) => {
        const script = document.querySelector("script#ng-state");
        const state = JSON.parse(script.textContent);

        if (edit === "unknown") {
          state[key].routes[1].id = "src/routes/unknown/route.ts";
        } else if (edit === "range") {
          state[key].routes[1].to = 99;
        } else {
          delete state[key];
        }

        script.textContent = JSON.stringify(state);
      },
      { key: seedKey, edit },
    );
  }

  const fallbacks = {
    unknown: {
      prepare: (target) => editSeed(target, "unknown"),
      warnings: [notSeeded("unknown route src/routes/unknown/route.ts")],
    },
    range: {
      prepare: (target) => editSeed(target, "range"),
      warnings: [notSeeded("invalid segment range")],
    },
    missing: { prepare: (target) => editSeed(target, "missing"), warnings: [] },
    replaced: {
      prepare: (target) =>
        target.evaluate(() =>
          history.replaceState(history.state, "", "/teams/7/items/7;teamId=999?score=43"),
        ),
      warnings: [notSeeded("URL changed")],
    },
  };

  for (const [name, fallback] of Object.entries(fallbacks)) {
    const visited = await visit("fallback-" + name, "", { prepare: fallback.prepare });

    await visited.stable();

    const fallbackCase = await visited.finish();

    assert.deepEqual(fallbackCase.texts, ["team 7 item 7", "none", "team 7 item 7"], name);
    assert.equal(fallbackCase.firstSeeded, false, name);
    assert.equal(fallbackCase.text, "team 7 item 7", name);
    assert.deepEqual(fallbackCase.warnings, fallback.warnings, name);
    assert.deepEqual(fallbackCase.errors, [], name);
  }

  // Retained search keys through hydration (SPEC §6 "Retained search keys", §7 "Hydrated pages").
  // Each case is a fresh document; the server renders A (orders below +workspace, workspace=acme)
  // and the browser's first navigation is held, redirected to B (other, its own workspace=beta) or
  // superseded by a click on B, by query marker.
  const retainedCases = {};

  async function retainedVisit(name, path) {
    const visitPage = await context.newPage();
    const visitErrors = [];
    let visitDocuments = 0;

    videos["retained-" + name] = await visitPage.video()?.path();
    visitPage.on("pageerror", (error) => visitErrors.push(error.message));
    visitPage.on("console", (message) => {
      if (message.type() === "error") {
        visitErrors.push(message.text());
      }
    });
    visitPage.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === visitPage.mainFrame()) {
        visitDocuments += 1;
      }
    });
    await visitPage.route("**/*", async (route) => {
      if (new URL(route.request().url()).origin !== baseUrl) {
        await route.abort();

        return;
      }

      await route.continue();
    });

    const response = await visitPage.goto(baseUrl + path, { waitUntil: "commit" });
    const serverHrefs = hrefs(await response.text(), ["shell-order", "shell-other-child"]);

    await visitPage.waitForFunction(() => window.proofApp !== undefined);

    // The shell's links read now and as rendered after the next frames, with what the browser
    // and the router show.
    const read = () =>
      visitPage.evaluate(async () => {
        const state = {
          address: location.pathname + location.search,
          success: window.proofApp.router.lastSuccessfulNavigation() !== null,
          shell: window.proofApp.retainedHrefs(),
        };

        for (let frame = 0; frame < 2; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }

        const href = (id) => document.querySelector("#" + id)?.getAttribute("href") ?? null;

        return {
          ...state,
          rendered: { order: href("shell-order"), otherChild: href("shell-other-child") },
        };
      });
    const first = await visitPage.evaluate(() => window.proofFirstRetained);
    const finish = async (extra = {}) => {
      await visitPage.screenshot({ path: join(evidence, `retained-${name}.png`) });
      retainedCases[name] = {
        path,
        serverHrefs,
        first,
        ...extra,
        documents: visitDocuments,
        errors: visitErrors,
      };
      await visitPage.close();

      return retainedCases[name];
    };

    return { page: visitPage, serverHrefs, first, read, finish };
  }

  const acmeShell = { order: "/orders/7?workspace=acme", otherChild: "/other/child" };
  const bareShell = { order: "/orders/7", otherChild: "/other/child" };
  const betaShell = { order: "/orders/7", otherChild: "/other/child?workspace=beta" };
  const shellHrefs = (links) => ({
    "shell-order": links.order,
    "shell-other-child": links.otherChild,
  });
  const committed = (target) =>
    target.waitForFunction(() => window.proofApp.router.lastSuccessfulNavigation() !== null);

  // The server's hrefs, the shell's first browser read and every rendered link agree; a click
  // keeps the workspace in one document; undefined drops it; login never has it.
  const retainedMain = await retainedVisit("orders", "/orders?workspace=acme");

  assert.deepEqual(retainedMain.serverHrefs, shellHrefs(acmeShell));
  assert.deepEqual(retainedMain.first, acmeShell);
  await retainedMain.page.waitForFunction(
    () => document.documentElement.dataset.proofStable === "true",
  );
  await retainedMain.page.click("#orders-order");
  await retainedMain.page.waitForFunction(
    () => document.querySelector("#order-id")?.textContent === "7",
  );

  const retainedDetail = await retainedMain.page.evaluate(() => ({
    address: location.pathname + location.search,
    hrefs: Object.fromEntries(
      ["shell-order", "layout-order", "orders-drop", "orders-login", "order-back"].map((id) => [
        id,
        document.querySelector("#" + id)?.getAttribute("href") ?? null,
      ]),
    ),
  }));

  await retainedMain.page.click("#orders-login");
  await retainedMain.page.waitForSelector("#login-orders");

  const retainedLogin = await retainedMain.page.evaluate(() => ({
    address: location.pathname + location.search,
    loginOrders: document.querySelector("#login-orders").getAttribute("href"),
    shell: window.proofApp.retainedHrefs(),
  }));
  const retainedMainCase = await retainedMain.finish({
    detail: retainedDetail,
    login: retainedLogin,
  });

  assert.deepEqual(retainedDetail, {
    address: "/orders/7?workspace=acme",
    hrefs: {
      "shell-order": "/orders/7?workspace=acme",
      "layout-order": "/orders/7?workspace=acme",
      "orders-drop": "/orders",
      "orders-login": "/login",
      "order-back": "/orders?workspace=acme",
    },
  });
  assert.deepEqual(retainedLogin, {
    address: "/login",
    loginOrders: "/orders",
    shell: bareShell,
  });
  assert.equal(retainedMainCase.documents, 1);
  assert.deepEqual(retainedMainCase.errors, []);

  // F10: values and owners always come from one URL before the first client commit.
  for (const strategy of ["deferred", "eager"]) {
    let eager = "";

    if (strategy === "eager") {
      eager = "&eager=1";
    }

    // Held A: the seed's URL is the browser's, so the seed supplies the owners.
    for (const hold of ["guard", "resolver"]) {
      const name = `${strategy}-hold-a-${hold}`;
      const path = `/orders?workspace=acme&a=${hold}${eager}`;
      const visited = await retainedVisit(name, path);

      await visited.page.waitForFunction(() => window.proofHeld?.a === true);

      const held = await visited.read();

      await visited.page.evaluate(() => window.proofRelease.a());
      await committed(visited.page);

      const after = await visited.read();
      const result = await visited.finish({ held, after });

      assert.deepEqual(result.serverHrefs, shellHrefs(acmeShell), name);
      assert.deepEqual(result.first, acmeShell, name);
      assert.deepEqual(
        held,
        { address: path, success: false, shell: acmeShell, rendered: acmeShell },
        name,
      );
      assert.deepEqual(
        after,
        { address: path, success: true, shell: acmeShell, rendered: acmeShell },
        name,
      );
      assert.deepEqual(result.errors, [], name);
    }

    // B pending after a guard redirect or a superseding click, held at its guard or resolver.
    for (const mode of ["redirect", "click"]) {
      for (const hold of ["guard", "resolver"]) {
        const name = `${strategy}-${mode}-b-${hold}`;
        let a = "redirect";

        if (mode === "click") {
          a = "guard";
        }

        const path = `/orders?workspace=acme&a=${a}&b=${hold}${eager}`;
        const target = `/other?workspace=beta&b=${hold}`;
        const visited = await retainedVisit(name, path);

        if (mode === "click") {
          await visited.page.waitForFunction(() => window.proofHeld?.a === true);
          await visited.page.click("#go-b");
        }

        await visited.page.waitForFunction(() => window.proofHeld?.b === true);

        const held = await visited.read();

        await visited.page.evaluate(() => window.proofRelease.b());
        await committed(visited.page);

        const constructed = await visited.page.evaluate(() => window.proofOtherConstructor);
        const after = await visited.read();
        const result = await visited.finish({ held, constructed, after });

        assert.deepEqual(result.serverHrefs, shellHrefs(acmeShell), name);
        assert.deepEqual(result.first, acmeShell, name);

        // Deferred: the browser still shows A, the seed's URL, so A's owners keep acme. Eager:
        // the browser shows B while neither the router state nor the seed matches it, so
        // nothing is retained, in the rendered shell too (it follows the address bar). Never
        // beta copied into A's link.
        if (strategy === "deferred") {
          assert.deepEqual(
            held,
            { address: path, success: false, shell: acmeShell, rendered: acmeShell },
            name,
          );
        } else {
          assert.deepEqual(
            held,
            { address: target, success: false, shell: bareShell, rendered: bareShell },
            name,
          );
        }

        // B's constructor runs before the first success, against B's installed state.
        assert.deepEqual(constructed, { success: false, page: betaShell, shell: betaShell }, name);
        assert.deepEqual(
          after,
          { address: target, success: true, shell: betaShell, rendered: betaShell },
          name,
        );
        assert.deepEqual(result.errors, [], name);
      }
    }
  }

  await save("retained-hydration.json", retainedCases);
  await save("seed-handover.json", { main: seedHandover, devSeed, cases, videos });
  await context.close();
} catch (error) {
  browserFailures.push(error);
} finally {
  try {
    allowScripts?.();
    await browser?.close();
  } catch (error) {
    browserFailures.push(error);
  } finally {
    try {
      subscription?.unsubscribe();
    } catch (error) {
      browserFailures.push(error);
    } finally {
      try {
        await serve.stop();
      } catch (error) {
        browserFailures.push(error);
      } finally {
        try {
          await save("serve-report.json", { outputs, logs });
        } catch (error) {
          browserFailures.push(error);
        }
      }
    }
  }
}

if (browserFailures.length > 0) {
  process.exitCode = 1;

  throw new AggregateError(
    browserFailures,
    "Native browser proof or cleanup failed; failures retained",
  );
}

console.log(
  "Native SSR HTTP302/handle-signals/search-fallback/matrix/concurrency + exact-Node hydration/SPA/query/lazy browser closure proof passed",
);

// Sibling pathless groups under SSR (SPEC §11): the server renders the owning group, the browser
// adopts its active route by id without importing the other group's table, and Angular's route
// extraction attributes `/` to the first group, so its layout chunk is hinted for `/`. Each kind
// of load is asserted on its own: an extraction-derived hint, the hint's download, a
// hydration-seed import and a recognition import.
const { buildFixture, chunkSources, requestedTables, siblingFixture } =
  await import("./sibling-groups.mjs");
const siblings = join(evidence, "sibling-groups");
const siblingObservations = {};
const authenticatedLayout = "src/routes/+authenticated/page.ts";
const authenticatedTable = "src/routes/+authenticated/children.generated.ts";
const signedInTable = "src/routes/+signed-in/children.generated.ts";

await mkdir(siblings);

// The data-layout and data-leaf labels in a document, in order.
function siblingRendered(html) {
  return [...html.matchAll(/data-(?:layout|leaf)="([^"]*)"/g)].map((match) => match[1]);
}

// Serves one tree from its own Node server, requests each URL, then opens it in a browser and
// waits for hydration. Every observation is recorded before any assertion.
async function siblingSsr(name, options, urls) {
  const directory = await siblingFixture(siblings, name, { app: "ssr-proof", ...options });

  await buildFixture(directory);

  const chunks = await chunkSources(directory);
  const httpPort = await port();
  const origin = "http://127.0.0.1:" + httpPort;
  const server = spawn(process.execPath, [join(directory, "dist/proof/server/server.mjs")], {
    cwd: directory,
    env: { ...process.env, PORT: String(httpPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((done) => server.once("close", done));
  // The Node server renders pages only; this front serves the browser files beside it.
  const front = createHttpServer(async (request, response) => {
    const path = new URL(request.url, origin).pathname;

    if (path.endsWith(".js") || path.endsWith(".css")) {
      try {
        const body = await readFile(join(directory, "dist/proof/browser", path));
        let type = "text/css";

        if (path.endsWith(".js")) {
          type = "text/javascript";
        }

        response.writeHead(200, { "content-type": type }).end(body);
      } catch {
        response.writeHead(404).end();
      }

      return;
    }

    const rendered = await requestSsr(origin + request.url);

    response.writeHead(rendered.status, { "content-type": "text/html" }).end(rendered.body);
  });

  await new Promise((done) => front.listen(0, "127.0.0.1", done));

  const frontOrigin = "http://127.0.0.1:" + front.address().port;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const result = {};

  try {
    const deadline = Date.now() + 60000;

    for (;;) {
      try {
        await requestSsr(origin + "/profile", 3000);

        break;
      } catch (error) {
        if (Date.now() > deadline) {
          throw error;
        }

        await new Promise((done) => setTimeout(done, 100));
      }
    }

    for (const url of urls) {
      const response = await requestSsr(origin + url);
      const hints = [];

      for (const href of preloadHints(response.body, origin + url)) {
        hints.push(...(chunks[new URL(href).pathname.slice(1)] ?? []));
      }

      const seen = {
        status: response.status,
        server: siblingRendered(response.body),
        seed: transferredSeed(response.body)?.routes.map((route) => route.id),
        hinted: [...new Set(hints)].sort(),
      };
      const context = await browser.newContext({ colorScheme: "dark" });
      const page = await context.newPage();
      const requests = [];
      const pageErrors = [];

      page.on("request", (request) => {
        const path = new URL(request.url()).pathname.slice(1);

        if (path.endsWith(".js")) {
          requests.push(path);
        }
      });
      page.on("pageerror", (error) => pageErrors.push(String(error)));

      let allowScripts;
      const scripts = new Promise((done) => {
        allowScripts = done;
      });

      // Scripts wait until the server's nodes are captured, so hydration can be checked against
      // them and the shell's first read is the one before the initial navigation.
      await page.route("**/*", async (route) => {
        if (route.request().resourceType() === "script") {
          await scripts;
        }

        await route.continue();
      });

      try {
        await page.goto(frontOrigin + url, { waitUntil: "commit" });
        await page.waitForSelector("script#ng-state", { state: "attached" });
        await page.evaluate(() => {
          window.proofServerNodes = [...document.querySelectorAll("[data-layout], [data-leaf]")];
        });
        allowScripts();
        await page.waitForFunction(() => document.documentElement.dataset.proofStable === "true");
        await page.waitForTimeout(100);

        const browserSide = await page.evaluate(() => {
          const nodes = [...document.querySelectorAll("[data-layout], [data-leaf]")];
          const active = window.proofShell.active();
          let reused = nodes.length === window.proofServerNodes.length;

          for (let index = 0; index < nodes.length; index += 1) {
            if (nodes[index] !== window.proofServerNodes[index]) {
              reused = false;
            }
          }

          return {
            rendered: nodes.map(
              (node) => node.getAttribute("data-layout") ?? node.getAttribute("data-leaf"),
            ),
            reused,
            calls: [...window.proof.calls],
            evaluated: [...window.proof.evaluated],
            navigationErrors: [...window.navigationErrors],
            // The shell's read before the initial navigation, and whether the commit handed the
            // same handles over.
            start: window.proofStart,
            firstChain: window.proofFirstChain ?? null,
            firstLink: window.proofFirstLink ?? null,
            firstIsActive: window.proofFirst !== undefined && window.proofFirst === active,
            firstGroupIsActive:
              window.proofFirst !== undefined && window.proofFirst.chain[0] === active?.chain[0],
          };
        });

        const downloaded = new Set();

        for (const request of requests) {
          for (const input of chunks[request] ?? []) {
            downloaded.add(input);
          }
        }

        Object.assign(seen, browserSide, {
          downloaded: [...downloaded].sort(),
          tables: requestedTables(chunks, requests),
          pageErrors,
        });
        await page.screenshot({
          path: join(siblings, `${name}-${url.replace(/[^a-z0-9]+/gi, "_") || "root"}.png`),
          fullPage: true,
        });
      } finally {
        await context.close();
      }

      result[url] = seen;
    }
  } finally {
    await browser.close();
    await new Promise((done) => front.close(done));
    server.kill();
    await closed;
    siblingObservations[name] = result;
    await save("sibling-groups.json", siblingObservations);
  }

  return result;
}

try {
  const indexed = await siblingSsr("ssr-index", {}, ["/", "/profile"]);

  // The owning group renders on the server and stays after hydration; the seed holds only its
  // chain, so hydration imports no authenticated table, and recognition never tries it either.
  assert.equal(indexed["/profile"].status, 200);
  assert.deepEqual(indexed["/profile"].server, ["signed-in", "profile"]);
  assert.deepEqual(indexed["/profile"].rendered, ["signed-in", "profile"]);
  assert.deepEqual(indexed["/profile"].seed, [
    "src/routes/+signed-in/route.ts",
    "src/routes/+signed-in/profile/route.ts",
  ]);
  assert.deepEqual(indexed["/profile"].tables, [signedInTable]);
  assert.equal(indexed["/profile"].calls.includes("authenticated:canMatch"), false);

  // Seed adoption by id: before the initial navigation starts, the shell already reads the
  // signed-in chain's handles, with the page's own link; the commit keeps those handles and the
  // server's nodes.
  for (const [url, leaf] of [
    ["/profile", "profile"],
    ["/", "index"],
  ]) {
    assert.deepEqual(
      {
        start: indexed[url].start,
        firstChain: indexed[url].firstChain,
        firstLink: indexed[url].firstLink,
        firstIsActive: indexed[url].firstIsActive,
        firstGroupIsActive: indexed[url].firstGroupIsActive,
        reused: indexed[url].reused,
      },
      {
        start: { navigated: false, navigating: false },
        firstChain: ["signed-in", leaf],
        firstLink: url,
        firstIsActive: true,
        firstGroupIsActive: true,
        reused: true,
      },
      `seed adoption on ${url}`,
    );
  }

  assert.equal(indexed["/"].status, 200);
  assert.deepEqual(indexed["/"].server, ["signed-in", "index"]);
  assert.deepEqual(indexed["/"].rendered, ["signed-in", "index"]);
  assert.deepEqual(indexed["/"].seed, [
    "src/routes/+signed-in/route.ts",
    "src/routes/+signed-in/+index/route.ts",
  ]);

  // F4, native Angular behavior. Extraction-derived hint: route extraction walks `path: ""`
  // records without canMatch and keeps the first, so `/` hints authenticated's layout chunk,
  // never its table.
  assert.ok(indexed["/"].hinted.includes(authenticatedLayout), "extraction-derived hint");
  assert.equal(indexed["/"].hinted.includes(authenticatedTable), false, "extraction-derived hint");
  // Modulepreload download: the browser fetches the hinted layout and never evaluates it.
  assert.ok(indexed["/"].downloaded.includes(authenticatedLayout), "modulepreload download");
  assert.equal(
    indexed["/"].evaluated.includes("authenticated:layout"),
    false,
    "modulepreload download",
  );
  // Hydration-seed and recognition imports: only signed-in's table.
  assert.deepEqual(indexed["/"].tables, [signedInTable], "hydration-seed and recognition imports");
  assert.equal(indexed["/"].calls.includes("authenticated:canMatch"), false, "recognition import");

  // Without an index nothing ends `/`: 200 with the app shell alone, before and after hydration.
  const shellOnly = await siblingSsr("ssr-no-index", { index: false }, ["/"]);

  assert.equal(shellOnly["/"].status, 200);
  assert.deepEqual(shellOnly["/"].server, []);
  assert.deepEqual(shellOnly["/"].rendered, []);
  assert.equal(shellOnly["/"].seed, undefined);
  assert.equal(shellOnly["/"].firstChain, null);
  assert.ok(shellOnly["/"].hinted.includes(authenticatedLayout), "extraction-derived hint");
  assert.deepEqual(shellOnly["/"].tables, [], "recognition import");
  assert.deepEqual(shellOnly["/"].navigationErrors, []);
  assert.deepEqual(shellOnly["/"].pageErrors, []);
} catch (error) {
  // The dev server above left Angular's uncaught-error handler installed, so set the code here.
  process.exitCode = 1;

  throw error;
}

console.log("Sibling pathless groups SSR, hydration and route-extraction hint proof passed");

// Remembered search keys under SSR (SPEC §7 "Remembered search keys", router README "Remembered
// search keys on the server"): the committed ssr-proof app as is, with the README's cookie
// adapter and not-found handler. The copy adds an unrelated HttpOnly cookie to every response,
// counts the server's NavigationStart events in a response header, exposes navigation to the
// browser test, and runs two server-only sequences on the first commit of a URL marked
// `sequence`: `multi` commits page sizes 100 and 50 more in one render under PendingTasks, and
// `adapter` drives the store's own cookie adapter (write, read, forget twice, read, write) and
// reports its reads in a header. Rows run against the built production server through Node's
// writer and against the development server, then in Chromium.
const rememberedSsr = join(evidence, "remembered");
const rememberedObservations = {};

try {
  await cp(join(repository, "examples/angular-router/ssr-proof"), rememberedSsr, {
    recursive: true,
    filter: (path) => !/(?:^|\/)(?:node_modules|dist|\.angular|out-tsc)(?:\/|$)/.test(path),
  });

  for (const name of new Set([
    ...Object.keys(metadata.dependencies),
    ...Object.keys(metadata.devDependencies),
    "@loozo/angular-router",
  ])) {
    const leaf = join(rememberedSsr, "node_modules", name);
    let target = join(packageDirectory, "node_modules", name);

    if (name === "@loozo/angular-router") {
      target = packageDirectory;
    }

    await mkdir(dirname(leaf), { recursive: true });
    await symlink(target, leaf, "dir");
  }

  const committedConfig = await readFile(join(rememberedSsr, "src/app.config.ts"), "utf8");

  await writeFile(
    join(rememberedSsr, "src/app.config.ts"),
    committedConfig
      .replace(
        'import type { ApplicationConfig } from "@angular/core";',
        `import { InjectionToken, PLATFORM_ID, PendingTasks, RESPONSE_INIT, inject, provideEnvironmentInitializer, type ApplicationConfig } from "@angular/core";
import { isPlatformServer } from "@angular/common";
import { EventType, ROUTER_CONFIGURATION, Router } from "@angular/router";
import { REQUEST } from "@angular/core";
import type { SearchStorage } from "@loozo/angular-router";

// The store's adapter, so the adapter sequence drives the same instance and effective map.
const proofStorage = new InjectionToken<SearchStorage>("proof storage", {
  providedIn: "root",
  factory: cookieSearchStorage,
});`,
      )
      .replace(
        "    provideSearchStorage(cookieSearchStorage),\n",
        `    provideSearchStorage(() => inject(proofStorage)),
    // A server render of a URL marked \`eager\` updates the URL eagerly.
    {
      provide: ROUTER_CONFIGURATION,
      useFactory: () => {
        const request = inject(REQUEST, { optional: true });
        const eager = request !== null && new URL(request.url).searchParams.has("eager");

        return { urlUpdateStrategy: eager ? "eager" : "deferred" };
      },
    },
    provideEnvironmentInitializer(() => {
      const response = inject(RESPONSE_INIT, { optional: true });
      const router = inject(Router);
      const pending = inject(PendingTasks);
      const storage = inject(proofStorage);
      const server = isPlatformServer(inject(PLATFORM_ID));
      let starts = 0;
      let sequenced = false;

      if (typeof window !== "undefined") {
        (window as any).proofStarts = () => starts;
        (window as any).proofGo = (url: string, extras?: object) => router.navigateByUrl(url, extras);
      }

      function header(name: string, value: string) {
        if (response) {
          let headers = response.headers;

          if (!(headers instanceof Headers)) {
            headers = new Headers(headers);
            response.headers = headers;
          }

          headers.set(name, value);
        }
      }

      router.events.subscribe((event) => {
        if (event.type === EventType.NavigationEnd && server && !sequenced) {
          const sequence = router.parseUrl(event.urlAfterRedirects).queryParamMap.get("sequence");

          if (sequence === "multi") {
            sequenced = true;

            const done = pending.add();

            void (async () => {
              try {
                // After this commit's delivery, so each commit is a navigation of its own.
                await Promise.resolve();
                await router.navigateByUrl("/orders?pageSize=100&sequence=multi");
                await router.navigateByUrl("/orders?pageSize=50&sequence=multi");
              } finally {
                done();
              }
            })();
          } else if (sequence === "adapter") {
            sequenced = true;
            storage.write("orders.pageSize", "100");

            const afterWrite = storage.read("orders.pageSize") ?? null;

            storage.forget("orders.pageSize");
            storage.forget("orders.pageSize");

            const afterForget = storage.read("orders.pageSize") ?? null;

            storage.write("orders.pageSize", "50");
            header("x-adapter-trace", JSON.stringify({ afterWrite, afterForget, end: storage.read("orders.pageSize") ?? null }));
          }
        }

        if (event.type !== EventType.NavigationStart) {
          return;
        }

        starts += 1;
        header("x-navigation-starts", String(starts));
      });

      if (response) {
        const headers = new Headers(response.headers);

        headers.append("Set-Cookie", "session=kept; Path=/; HttpOnly; SameSite=Lax");
        response.headers = headers;
      }
    }),
`,
      ),
  );

  const { buildFixture: buildRememberedSsr } = await import("./sibling-groups.mjs");

  await buildRememberedSsr(rememberedSsr);

  // One document request with a Cookie header; the response's raw status, headers and body.
  function document(origin, url, cookie) {
    return new Promise((done, fail) => {
      const headers = {};

      if (cookie !== undefined) {
        headers.cookie = cookie;
      }

      const request = get(origin + url, { headers }, (response) => {
        let body = "";

        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.once("end", () => {
          const searchCookies = [];
          const otherCookies = [];

          for (const value of response.headers["set-cookie"] ?? []) {
            if (value.startsWith("search.")) {
              searchCookies.push(value);
            } else {
              otherCookies.push(value.split(";")[0]);
            }
          }

          let location = null;

          // Path, query and hash of the redirect, whether Angular wrote it absolute or not.
          if (response.headers.location !== undefined) {
            const target = new URL(response.headers.location, origin);

            location = target.pathname + target.search + target.hash;
          }

          done({
            status: response.statusCode,
            location,
            vary: response.headers.vary ?? null,
            starts: Number(response.headers["x-navigation-starts"] ?? 0),
            searchCookies,
            otherCookies,
            pageSize: body.match(/<span id="page-size"[^>]*>([^<]*)<\/span>/)?.[1] ?? null,
            rows: body.match(/<span id="rows"[^>]*>([^<]*)<\/span>/)?.[1] ?? null,
            title: body.match(/<title>([^<]*)<\/title>/)?.[1] ?? null,
            trace: JSON.parse(response.headers["x-adapter-trace"] ?? "null"),
            notFound: body.includes('id="not-found"'),
            empty: body === "",
            body,
          });
        });
      });

      request.setTimeout(15000, () => request.destroy(new Error("timed out: " + url)));
      request.once("error", fail);
    });
  }

  const deletion = "search.orders.pageSize=; Path=/; Max-Age=0";
  const stored = (text) =>
    `search.orders.pageSize=${text}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;

  // The rows every server answers alike; `observe` records each response without its body.
  async function serverRows(origin, label) {
    const seen = {};

    async function observe(name, url, cookie) {
      const response = await document(origin, url, cookie);

      seen[name] = { ...response, body: undefined };
      await writeFile(join(rememberedSsr, `${label}-${name}.html`), response.body);

      return response;
    }

    const first = await observe("first", "/orders", "search.orders.pageSize=50");

    assert.equal(first.status, 302, label);
    assert.equal(first.location, "/orders?pageSize=50", label);
    assert.equal(first.empty, true, label);
    assert.deepEqual(first.searchCookies, [], label);
    assert.deepEqual(first.otherCookies, ["session=kept"], label);

    const recovered = await observe(
      "recovered",
      "/orders?origin=kept",
      "search.orders.pageSize=99",
    );
    const recoveredAgain = await observe("recoveredAgain", "/orders?origin=kept");

    assert.equal(recovered.status, 200, label);
    assert.equal(recovered.location, null, label);
    assert.equal(recovered.pageSize, "20", label);
    assert.equal(recovered.starts, 3, label);
    assert.deepEqual(recovered.searchCookies, [deletion], label);
    assert.deepEqual(recovered.otherCookies, ["session=kept"], label);
    assert.equal(recoveredAgain.status, 200, label);
    assert.equal(recoveredAgain.starts, 1, label);
    assert.deepEqual(recoveredAgain.searchCookies, [], label);

    const missing = await observe("missing", "/orders/42?origin=kept", "search.orders.pageSize=50");
    const missingAgain = await observe("missingAgain", "/orders/42?origin=kept");

    assert.equal(missing.status, 404, label);
    assert.equal(missing.location, null, label);
    assert.equal(missing.notFound, true, label);
    assert.equal(missing.starts, 4, label);
    assert.deepEqual(missing.searchCookies, [deletion], label);
    assert.equal(missingAgain.status, 404, label);
    assert.equal(missingAgain.starts, 2, label);
    assert.deepEqual(missingAgain.searchCookies, [], label);

    // A typed redirect into a missing order: after the retry, the not-found page answers at the
    // requested URL, with and without a remembered value.
    const aliased = await observe("aliased", "/old-order/42", "search.orders.pageSize=50");
    const aliasedBare = await observe("aliasedBare", "/old-order/42");

    // The same with eager URL updates, which move Location to the alias's target first.
    const aliasedEager = await observe(
      "aliasedEager",
      "/old-order/42?eager=1",
      "search.orders.pageSize=50",
    );

    for (const [response, cookies] of [
      [aliased, [deletion]],
      [aliasedBare, []],
      [aliasedEager, [deletion]],
    ]) {
      assert.equal(response.status, 404, label);
      assert.equal(response.location, null, label);
      assert.equal(response.notFound, true, label);
      assert.deepEqual(response.searchCookies, cookies, label);
    }

    // Pages that use a remembered key vary on the cookies, redirects included; others don't.
    const plain = await observe("plain", "/login");

    for (const response of [first, recovered, recoveredAgain, missing]) {
      assert.match(response.vary ?? "", /(?:^|,\s*)Cookie(?:\s*,|$)/, label);
    }

    assert.doesNotMatch(plain.vary ?? "", /Cookie/, label);
    assert.equal(plain.status, 200, label);

    // One render commits 50, 100 and 50 again under PendingTasks: the response carries 100 then
    // 50, in order, and the page renders the last commit.
    const multi = await observe(
      "multi",
      "/orders?pageSize=50&sequence=multi",
      "search.orders.pageSize=50",
    );

    assert.equal(multi.status, 200, label);
    assert.equal(multi.location, null, label);
    assert.equal(multi.pageSize, "50", label);
    assert.equal(multi.rows, "50 rows", label);
    assert.equal(multi.title, "Orders (50)", label);
    assert.equal(multi.starts, 3, label);
    assert.deepEqual(multi.searchCookies, [stored("100"), stored("50")], label);
    assert.deepEqual(multi.otherCookies, ["session=kept"], label);

    // The store's adapter in one server injector: a read sees the write before it, a second
    // forget appends nothing, and the request's unrelated cookie is never touched.
    const adapter = await observe(
      "adapter",
      "/login?sequence=adapter",
      "search.orders.pageSize=70; other=1",
    );

    assert.equal(adapter.status, 200, label);
    assert.deepEqual(adapter.trace, { afterWrite: "100", afterForget: null, end: "50" }, label);
    assert.deepEqual(adapter.searchCookies, [stored("100"), deletion, stored("50")], label);
    assert.deepEqual(adapter.otherCookies, ["session=kept"], label);

    return seen;
  }

  const httpPort = await port();
  const origin = "http://127.0.0.1:" + httpPort;
  const server = spawn(process.execPath, [join(rememberedSsr, "dist/proof/server/server.mjs")], {
    cwd: rememberedSsr,
    env: { ...process.env, PORT: String(httpPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((done) => server.once("close", done));
  let serverErrors = "";

  server.stderr.on("data", (data) => {
    serverErrors += data.toString();
  });

  // Serves the browser files beside the Node server, and forwards documents with their cookies,
  // status, Location and Set-Cookie headers.
  const front = createHttpServer(async (request, response) => {
    const path = new URL(request.url, origin).pathname;

    if (path.endsWith(".js") || path.endsWith(".css")) {
      try {
        const body = await readFile(join(rememberedSsr, "dist/proof/browser", path));
        let type = "text/css";

        if (path.endsWith(".js")) {
          type = "text/javascript";
        }

        response.writeHead(200, { "content-type": type }).end(body);
      } catch {
        response.writeHead(404).end();
      }

      return;
    }

    get(origin + request.url, { headers: { cookie: request.headers.cookie ?? "" } }, (rendered) => {
      response.writeHead(rendered.statusCode, rendered.headers);
      rendered.pipe(response);
    });
  });

  await new Promise((done) => front.listen(0, "127.0.0.1", done));

  const frontOrigin = "http://127.0.0.1:" + front.address().port;
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });

  try {
    await ready(origin);
    rememberedObservations.built = await serverRows(origin, "built");

    const built = rememberedObservations.built;

    // The remembered value's own document: 200 at 50, a seed of string-keyed data only.
    const second = await document(origin, "/orders?pageSize=50", "search.orders.pageSize=50");
    const seed = transferredSeed(second.body);

    rememberedObservations.second = { ...second, body: undefined, seed };
    assert.equal(second.status, 200);
    assert.equal(second.pageSize, "50");
    assert.deepEqual(second.searchCookies, []);
    assert.deepEqual(seed, {
      url: "/orders?pageSize=50",
      routes: [
        { id: "src/routes/+workspace/route.ts", from: 0, to: 0 },
        {
          id: "src/routes/+workspace/orders/route.ts",
          from: 0,
          to: 1,
          data: { label: "orders", rows: "50 rows" },
          title: "Orders (50)",
        },
      ],
    });

    // Stored text that doesn't read as a value: no redirect, the fallback, one deletion.
    for (const text of ["bad%zz", "abc"]) {
      const bad = await document(origin, "/orders", "search.orders.pageSize=" + text);

      rememberedObservations[`bad ${text}`] = { ...bad, body: undefined };
      assert.equal(bad.status, 200, text);
      assert.equal(bad.pageSize, "20", text);
      assert.deepEqual(bad.searchCookies, [deletion], text);
    }

    // Parallel requests never see each other's values.
    const parallel = await Promise.all(
      ["30", "70", "abc"].map((text) =>
        document(origin, "/orders", "search.orders.pageSize=" + text),
      ),
    );

    rememberedObservations.parallel = parallel.map((response) => [
      response.status,
      response.location,
    ]);
    assert.deepEqual(rememberedObservations.parallel, [
      [302, "/orders?pageSize=30"],
      [302, "/orders?pageSize=70"],
      [200, null],
    ]);

    // A typed redirect into the owner is followed by the restore, in one hop.
    const typed = await document(origin, "/old-orders", "search.orders.pageSize=50");

    rememberedObservations.typed = { ...typed, body: undefined };
    assert.equal(typed.status, 302);
    assert.equal(typed.location, "/orders?pageSize=50");

    // Two owners restored in one redirect, then not found: both values forgotten, 200.
    const twoOwners = await document(
      origin,
      "/orders?origin=kept",
      "search.orders.pageSize=99; search.workspace.density=compact",
    );

    rememberedObservations.twoOwners = { ...twoOwners, body: undefined };
    assert.equal(twoOwners.status, 200);
    assert.equal(twoOwners.starts, 3);
    assert.deepEqual(twoOwners.searchCookies.sort(), [
      deletion,
      "search.workspace.density=; Path=/; Max-Age=0",
    ]);

    // An explicit value restores nothing: the ordinary 404, and the stored value stays.
    const explicit = await document(origin, "/orders?pageSize=99", "search.orders.pageSize=50");

    rememberedObservations.explicit = { ...explicit, body: undefined };
    assert.equal(explicit.status, 404);
    assert.equal(explicit.starts, 2);
    assert.deepEqual(explicit.searchCookies, []);

    // An explicit fallback commits and forgets.
    const fallback = await document(origin, "/orders?pageSize=20", "search.orders.pageSize=50");

    rememberedObservations.fallback = { ...fallback, body: undefined };
    assert.equal(fallback.status, 200);
    assert.deepEqual(fallback.searchCookies, [deletion]);
    assert.ok(built.first && built.recovered && built.missing);

    // Chromium: the cookie entry redirects, hydrates at 50 and never shows another value; the
    // client neither restores nor retries.
    async function visit(url, cookies, after) {
      const context = await browser.newContext({ colorScheme: "dark" });
      const page = await context.newPage();
      const pageErrors = [];
      const consoleErrors = [];

      page.on("pageerror", (error) => pageErrors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(message.text());
        }
      });
      await context.addCookies(
        Object.entries(cookies).map(([name, value]) => ({ name, value, url: frontOrigin })),
      );
      // Every page size and not-found text the document ever shows, from parsing on.
      await page.addInitScript(() => {
        const shown = (window.proofShown = []);

        new MutationObserver(() => {
          const size = document.querySelector("#page-size")?.textContent ?? null;
          const missing = document.querySelector("#not-found") !== null;

          if (shown.at(-1)?.size !== size || shown.at(-1)?.missing !== missing) {
            shown.push({ size, missing });
          }
        }).observe(document, { subtree: true, childList: true, characterData: true });
      });
      await page.goto(frontOrigin + url);
      await page.waitForFunction(() => document.documentElement.dataset.proofStable === "true");

      const extra = await after?.(page);
      const seen = await page.evaluate(() => ({
        url: location.pathname + location.search,
        shown: window.proofShown,
        starts: window.proofStarts(),
        shellOrder: document.querySelector("#shell-order")?.getAttribute("href") ?? null,
        cookie: document.cookie,
      }));

      await page.screenshot({
        path: join(evidence, `remembered-${url.replace(/[^a-z0-9]+/gi, "_")}.png`),
      });
      await context.close();

      return { ...seen, extra, pageErrors, consoleErrors };
    }

    const hydrated = await visit("/orders", { "search.orders.pageSize": "50" });

    rememberedObservations.hydrated = hydrated;
    assert.equal(hydrated.url, "/orders?pageSize=50");
    assert.deepEqual(
      hydrated.shown.filter((entry) => entry.size !== null),
      [{ size: "50", missing: false }],
    );
    assert.equal(hydrated.starts, 1);
    assert.equal(hydrated.shellOrder, "/orders/7?pageSize=50");
    assert.deepEqual(hydrated.pageErrors, []);
    assert.deepEqual(hydrated.consoleErrors, []);

    const recoveredPage = await visit("/orders?origin=kept", { "search.orders.pageSize": "99" });

    rememberedObservations.recoveredPage = recoveredPage;
    assert.equal(recoveredPage.url, "/orders?origin=kept");
    assert.deepEqual(
      recoveredPage.shown.filter((entry) => entry.size !== null || entry.missing),
      [{ size: "20", missing: false }],
    );
    assert.equal(recoveredPage.starts, 1);
    assert.doesNotMatch(recoveredPage.cookie, /search\.orders\.pageSize/);
    assert.deepEqual(recoveredPage.pageErrors, []);
    assert.deepEqual(recoveredPage.consoleErrors, []);

    // Client-only: from /login, a click into orders restores 99, the handler forgets it and
    // retries; the browser's cookie is deleted.
    const client = await visit("/login", {}, async (page) => {
      await page
        .context()
        .addCookies([{ name: "search.orders.pageSize", value: "99", url: frontOrigin }]);
      await page.click("#login-orders");
      await page.waitForFunction(() => location.pathname === "/orders");
      await page.waitForFunction(() => document.querySelector("#page-size")?.textContent === "20");

      return page.evaluate(() => window.proofStarts());
    });

    rememberedObservations.client = client;
    assert.equal(client.url, "/orders");
    assert.equal(client.extra, 4);
    assert.doesNotMatch(client.cookie, /search\.orders\.pageSize/);
    assert.deepEqual(client.pageErrors, []);

    // The browser's jar after the multi-commit render and the adapter sequence: 50, with the
    // unrelated cookies kept.
    async function jar(page) {
      const result = {};

      for (const cookie of await page.context().cookies()) {
        result[cookie.name] = cookie.value;
      }

      return result;
    }

    const multiPage = await visit(
      "/orders?pageSize=50&sequence=multi",
      { "search.orders.pageSize": "50" },
      jar,
    );
    const adapterPage = await visit(
      "/login?sequence=adapter",
      { "search.orders.pageSize": "70", other: "1" },
      jar,
    );

    rememberedObservations.multiPage = multiPage;
    rememberedObservations.adapterPage = adapterPage;
    assert.deepEqual(multiPage.extra, { "search.orders.pageSize": "50", session: "kept" });
    assert.deepEqual(
      multiPage.shown.filter((entry) => entry.size !== null),
      [{ size: "50", missing: false }],
    );
    assert.deepEqual(multiPage.pageErrors, []);
    assert.deepEqual(adapterPage.extra, {
      "search.orders.pageSize": "50",
      other: "1",
      session: "kept",
    });
    assert.deepEqual(adapterPage.pageErrors, []);

    // Inside the hydrated orders page, clearing the page size shows the fallback with matching
    // rows and title and deletes the cookie; leaving and coming back doesn't restore.
    const flow = await visit("/orders", { "search.orders.pageSize": "50" }, async (page) => {
      const state = () =>
        page.evaluate(() => ({
          url: location.pathname + location.search,
          size: document.querySelector("#page-size")?.textContent ?? null,
          rows: document.querySelector("#rows")?.textContent ?? null,
          title: document.title,
          stored: /search\.orders\.pageSize=/.test(document.cookie),
          starts: window.proofStarts(),
        }));
      const restored = await state();

      await page.click("#orders-clear");
      await page.waitForFunction(
        () => location.search === "" && document.querySelector("#page-size")?.textContent === "20",
      );

      const cleared = await state();

      await page.click("#orders-login");
      await page.waitForFunction(() => location.pathname === "/login");
      await page.click("#login-orders");
      await page.waitForFunction(() => document.querySelector("#page-size") !== null);

      return { restored, cleared, reentered: await state() };
    });

    rememberedObservations.flow = flow;
    assert.deepEqual(flow.extra, {
      restored: {
        url: "/orders?pageSize=50",
        size: "50",
        rows: "50 rows",
        title: "Orders (50)",
        stored: true,
        starts: 1,
      },
      cleared: {
        url: "/orders",
        size: "20",
        rows: "20 rows",
        title: "Orders (20)",
        stored: false,
        starts: 2,
      },
      reentered: {
        url: "/orders",
        size: "20",
        rows: "20 rows",
        title: "Orders (20)",
        stored: false,
        starts: 4,
      },
    });
    assert.deepEqual(flow.pageErrors, []);
    assert.deepEqual(flow.consoleErrors, []);

    // Client-only entries from /login with the caller's state, each twice with /login between:
    // a missing page gets one retry, then the not-found page at its own address; two owners are
    // both forgotten and the page shows the fallbacks with the caller's state. The second entry
    // never restores.
    async function clientEntries(cookies, url) {
      return visit("/login", {}, async (page) => {
        await page
          .context()
          .addCookies(
            Object.entries(cookies).map(([name, value]) => ({ name, value, url: frontOrigin })),
          );

        const entries = [];

        for (let index = 0; index < 2; index += 1) {
          const before = await page.evaluate(() => window.proofStarts());
          const result = await page.evaluate(
            (target) => window.proofGo(target, { state: { entry: "client" } }),
            url,
          );

          entries.push(
            await page.evaluate(
              ([start, value]) => ({
                result: value,
                location: location.pathname + location.search,
                starts: window.proofStarts() - start,
                entry: history.state?.entry ?? null,
                size: document.querySelector("#page-size")?.textContent ?? null,
                density: document.querySelector("#density-value")?.textContent ?? null,
                notFound: document.querySelector("#not-found") !== null,
                cookie: document.cookie,
              }),
              [before, result],
            ),
          );
          await page.evaluate(() => window.proofGo("/login"));
        }

        return entries;
      });
    }

    const clientMissing = await clientEntries({ "search.orders.pageSize": "50" }, "/orders/42");
    const clientOwners = await clientEntries(
      { "search.orders.pageSize": "99", "search.workspace.density": "compact" },
      "/orders",
    );

    rememberedObservations.clientMissing = clientMissing;
    rememberedObservations.clientOwners = clientOwners;
    assert.deepEqual(
      clientMissing.extra.map(({ result, location, starts, notFound, cookie }) => ({
        result,
        location,
        starts,
        notFound,
        cookie,
      })),
      [
        { result: true, location: "/orders/42", starts: 4, notFound: true, cookie: "" },
        { result: true, location: "/orders/42", starts: 2, notFound: true, cookie: "" },
      ],
    );
    assert.deepEqual(clientMissing.pageErrors, []);
    assert.deepEqual(clientOwners.extra, [
      {
        result: true,
        location: "/orders",
        starts: 3,
        entry: "client",
        size: "20",
        density: "default",
        notFound: false,
        cookie: "",
      },
      {
        result: true,
        location: "/orders",
        starts: 1,
        entry: "client",
        size: "20",
        density: "default",
        notFound: false,
        cookie: "",
      },
    ]);
    assert.deepEqual(clientOwners.pageErrors, []);
  } finally {
    await browser.close();
    await new Promise((done) => front.close(done));
    server.kill("SIGTERM");
    await closed;
    rememberedObservations.serverErrors = serverErrors;
  }

  assert.equal(serverErrors, "");

  // The development server: the same rows, with Angular's development-only redirect checks.
  const devHost = core.workspaces.createWorkspaceHost(new NodeJsSyncHost());
  const { workspace: devWorkspace } = await core.workspaces.readWorkspace(rememberedSsr, devHost);
  const devRegistry = new core.json.schema.CoreSchemaRegistry();

  devRegistry.addPostTransform(core.json.schema.transforms.addUndefinedDefaults);

  const devArchitect = new Architect(
    new WorkspaceNodeModulesArchitectHost(devWorkspace, rememberedSsr),
    devRegistry,
  );
  const devLogs = [];
  const devLogger = new core.logging.Logger("remembered-ssr");

  devLogger.subscribe((entry) => devLogs.push(entry));

  const devServe = await devArchitect.scheduleTarget(
    { project: "proof", target: "serve" },
    {},
    { logger: devLogger },
  );
  const devOutputs = [];
  const devSubscription = devServe.output.subscribe((output) => devOutputs.push(output));

  try {
    const deadline = Date.now() + 90000;

    while (!devOutputs.some((output) => output.success && output.baseUrl)) {
      assert.ok(Date.now() < deadline, JSON.stringify(devLogs));
      await new Promise((done) => setTimeout(done, 100));
    }

    const devOrigin = new URL(devOutputs.find((output) => output.success).baseUrl).origin;

    rememberedObservations.development = await serverRows(devOrigin, "development");
  } finally {
    devSubscription.unsubscribe();
    await devServe.stop();
  }
} catch (error) {
  process.exitCode = 1;

  throw error;
} finally {
  await save("remembered-ssr.json", rememberedObservations);
}

console.log("Remembered search keys SSR, recovery and hydration proof passed");
