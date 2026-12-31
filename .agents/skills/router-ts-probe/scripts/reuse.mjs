// Run in a fresh Node process with the source loader. Angular copies route configs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = pathToFileURL(process.env.PKG + "/");
const local = createRequire(new URL("package.json", root));

function dependency(name) {
  return import(pathToFileURL(local.resolve(name)).href);
}

await dependency("@angular/compiler");
const [core, ng, testing, routes, generated, facts, adapters, inputs] = await Promise.all([
  dependency("@angular/core"),
  dependency("@angular/router"),
  dependency("@angular/common/testing"),
  import(new URL("_core/src/index.ts", root)),
  import(new URL("_generated/src/index.ts", root)),
  import(new URL("_generated/src/record.ts", root)),
  import(new URL("_generated/src/callbacks.ts", root)),
  import(new URL("_generated/src/inputs.ts", root)),
]);

function page(path) {
  const destination = routes.defineDestination(path, {}, { id: path });
  const copy = routes.routeOf(routes.defineRoute, destination).resolve({ slug: () => path });
  const config = { path, ...facts.record(destination), ...adapters.callbacks(copy), children: [] };

  return { destination, copy, config };
}

class Reuse extends ng.BaseRouteReuseStrategy {
  shouldReuseRoute() {
    return true;
  }
}

const a = page("a");
const b = page("b");
const platform = core.platformCore();
const app = core.createEnvironmentInjector(
  [
    { provide: core.ɵINJECTOR_SCOPE, useValue: "root" },
    core.provideZonelessChangeDetection(),
    core.ErrorHandler,
    ng.provideRouter([a.config, b.config]),
    { provide: ng.RouteReuseStrategy, useClass: Reuse },
    testing.provideLocationMocks(),
    { provide: ng.TitleStrategy, useValue: { updateTitle() {} } },
  ],
  platform.injector,
);

let scope;

try {
  const router = app.get(ng.Router);
  const first = await router.navigateByUrl("/a");
  assert.equal(first, true);
  const activated = router.routerState.root.firstChild;
  assert.equal(inputs.routeIdentity(activated.snapshot), a.destination);
  scope = core.createEnvironmentInjector(
    [{ provide: ng.ActivatedRoute, useValue: activated }],
    app,
  );
  const handle = core.runInInjectionContext(scope, () => generated.injectGeneratedRoute(a.copy));
  const before = handle.data();
  assert.equal(before.slug, "a");

  const second = await router.navigateByUrl("/b");
  assert.equal(second, true);
  assert.equal(router.routerState.root.firstChild, activated);
  assert.equal(inputs.routeIdentity(activated.snapshot), b.destination);
  assert.throws(() => handle.data(), {
    name: "Error",
    message: "Generated route wiring identity mismatch: a",
  });
  console.log(
    "Angular",
    local("@angular/router/package.json").version,
    "reused A for B. A refused B's data.",
  );
} finally {
  scope?.destroy();
  app.destroy();
  platform.destroy();
}
