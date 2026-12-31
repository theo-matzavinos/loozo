// A real Router delivers a parent result, a nearer override and the child guard's snapshot.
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

const parent = routes.defineDestination("p", {}, { id: "p" });
const child = routes.defineDestination("c", { parent }, { id: "p/c" });
const paths = [];
const parentCopy = routes
  .routeOf(routes.defineRoute, parent)
  .canActivateChild([
    (_, snapshot) => {
      paths.push(snapshot.pathFromRoot.map((node) => inputs.routeIdentity(node)));
      return true;
    },
  ])
  .resolve({ inherited: () => undefined, shared: () => "parent" });
const childCopy = routes
  .routeOf(routes.defineRoute, child, parentCopy)
  .resolve({ shared: () => undefined, local: () => 1 });
const leaf = { path: "c", ...facts.record(child), ...adapters.callbacks(childCopy), children: [] };
const config = {
  path: "p",
  ...facts.record(parent),
  ...adapters.callbacks(parentCopy),
  children: [leaf],
};
const platform = core.platformCore();
const app = core.createEnvironmentInjector(
  [
    { provide: core.ɵINJECTOR_SCOPE, useValue: "root" },
    core.provideZonelessChangeDetection(),
    core.ErrorHandler,
    ng.provideRouter([config]),
    testing.provideLocationMocks(),
    { provide: ng.TitleStrategy, useValue: { updateTitle() {} } },
  ],
  platform.injector,
);

let scope;

try {
  const router = app.get(ng.Router);
  const navigated = await router.navigateByUrl("/p/c");
  assert.equal(navigated, true);
  assert.equal(paths.length, 1);
  const [path] = paths;
  assert.equal(path.length, 3);
  assert.equal(path[0], undefined);
  assert.equal(path[1], parent);
  assert.equal(path[2], child);

  const outer = router.routerState.root.firstChild;
  const inner = outer.firstChild;
  const committed = outer.snapshot.data;
  assert.equal(Object.hasOwn(committed, "inherited"), true);
  assert.equal(committed.inherited, undefined);
  assert.equal(committed.shared, "parent");
  scope = core.createEnvironmentInjector([{ provide: ng.ActivatedRoute, useValue: inner }], app);
  const handle = core.runInInjectionContext(scope, () => generated.injectGeneratedRoute(childCopy));
  const data = handle.data();
  assert.equal(Object.hasOwn(data, "inherited"), true, "missing parent result");
  assert.equal(data.inherited, undefined);
  assert.equal(Object.hasOwn(data, "shared"), true, "missing nearer override");
  assert.equal(data.shared, undefined);
  assert.equal(data.local, 1);
  console.log(
    "Angular",
    local("@angular/router/package.json").version,
    "root → parent → child",
    data,
  );
} finally {
  scope?.destroy();
  app.destroy();
  platform.destroy();
}
