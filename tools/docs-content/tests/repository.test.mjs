import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const tool = fileURLToPath(new URL("..", import.meta.url));
const tsc = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin/tsc",
);

let out;
let router;
let launch;
let origami;

before(async () => {
  out = await mkdtemp(join(tmpdir(), "docs-content-repository-"));
  execFileSync(process.execPath, [join(tool, "src/cli.ts"), "--out", join(out, "content")], {
    stdio: "pipe",
  });

  const routerModule = await import(
    pathToFileURL(join(out, "content/angular-router.generated.ts")).href
  );
  const launchModule = await import(
    pathToFileURL(join(out, "content/angular-launch.generated.ts")).href
  );

  const origamiModule = await import(
    pathToFileURL(join(out, "content/origami-ui.generated.ts")).href
  );

  router = routerModule.content;
  launch = launchModule.content;
  origami = origamiModule.content;
});

after(async () => {
  await rm(out, { recursive: true, force: true });
});

/** A guide page's HTML blocks, joined; running snippets are left out. */
function pageHtml(guide) {
  let html = "";

  for (const block of guide.blocks) {
    if (block.kind === "html") {
      html += block.html;
    }
  }

  return html;
}

function entryPoint(content, importPath) {
  for (const candidate of content.entryPoints) {
    if (candidate.importPath === importPath) {
      return candidate;
    }
  }

  return undefined;
}

test("router's root entry point yields its 21 public symbols with descriptions", () => {
  const names = [];

  for (const apiSymbol of entryPoint(router, "@loozo/angular-router").symbols) {
    names.push(apiSymbol.name);
    assert.notEqual(apiSymbol.summaryHtml, "", `${apiSymbol.name} has a description`);
  }

  assert.equal(names.length, 21);
  assert.deepEqual(
    new Set(names),
    new Set([
      "Destination",
      "LocaleUrl",
      "ParamCodec",
      "ParamsOf",
      "Route",
      "SearchOf",
      "SearchRestore",
      "SearchStorage",
      "TargetOf",
      "arrayParam",
      "booleanParam",
      "createUrl",
      "defineRoute",
      "enumParam",
      "localeUrls",
      "serverRoutePath",
      "numberParam",
      "remembered",
      "retained",
      "stringParam",
      "withFallback",
    ]),
  );
  assert.deepEqual(
    router.entryPoints.map((candidate) => candidate.importPath),
    ["@loozo/angular-router"],
  );
});

test("router's defineRoute carries params, returns, throws and an example", () => {
  let defineRoute;

  for (const apiSymbol of entryPoint(router, "@loozo/angular-router").symbols) {
    if (apiSymbol.name === "defineRoute") {
      defineRoute = apiSymbol;
    }
  }

  assert.equal(defineRoute.slug, "define-route");
  assert.equal(defineRoute.signatures.length, 1);

  const [signature] = defineRoute.signatures;

  assert.deepEqual(
    signature.params.map((param) => param.name),
    ["path", "facts"],
  );
  assert.match(signature.params[0].descriptionHtml, /^<p>The literal local path/);
  assert.notEqual(signature.returnsHtml, "");
  assert.equal(signature.throwsHtml.length, 1);
  assert.equal(defineRoute.examplesHtml.length, 1);
  assert.match(
    defineRoute.sourceUrl,
    /\/blob\/[0-9a-f]{40}\/packages\/angular-router\/_core\/src\/route\.ts#L\d+-L\d+$/,
  );
});

test("router's Handle lands in generatedApi and Destination on the root, without duplicates", () => {
  const publicSymbols = new Map();
  const generated = new Map();

  for (const apiSymbol of entryPoint(router, "@loozo/angular-router").symbols) {
    publicSymbols.set(apiSymbol.name, apiSymbol);
  }

  for (const apiSymbol of router.generatedApi) {
    generated.set(apiSymbol.name, apiSymbol);
    assert.equal(publicSymbols.has(apiSymbol.name), false, `${apiSymbol.name} is not public`);
  }

  assert.equal(generated.get("Handle").importPath, "@loozo/angular-router/_generated");
  assert.equal(generated.has("Destination"), false);
  assert.equal(publicSymbols.get("Destination").kind, "class");
  // #private and symbol-keyed members are not documented.
  assert.deepEqual(publicSymbols.get("Destination").members, []);

  // Route sets and their identity helpers don't exist.
  for (const name of [
    "RouteSet",
    "RecordBinding",
    "createDestination",
    "destinationId",
    "getRouteSet",
  ]) {
    assert.equal(publicSymbols.has(name), false, `${name} is gone from the root`);
    assert.equal(generated.has(name), false, `${name} is gone from generatedApi`);
  }
});

test("router's Handle groups link/navigate overloads with per-overload params", () => {
  const symbols = new Map();

  for (const apiSymbol of router.generatedApi) {
    symbols.set(apiSymbol.name, apiSymbol);
  }

  // Handle is RouteHandle (own, ".." and own-close targets) & DestinationNavigation
  // (destination and destination-close targets).
  for (const [name, count] of [
    ["RouteHandle", 3],
    ["DestinationNavigation", 2],
  ]) {
    const members = new Map();

    for (const member of symbols.get(name).members) {
      assert.equal(members.has(member.name), false, `${name}.${member.name} is unique`);
      members.set(member.name, member);
    }

    for (const method of ["link", "navigate"]) {
      const member = members.get(method);
      const params = [];

      for (const signature of member.signatures) {
        params.push(signature.params.map((param) => param.name).join(","));
        assert.notEqual(signature.returnsHtml, "", `${name}.${method} overload returns`);
        assert.equal(signature.throwsHtml.length, 1, `${name}.${method} overload throws`);

        for (const param of signature.params) {
          assert.notEqual(
            param.descriptionHtml,
            "",
            `${name}.${method} ${param.name} is described`,
          );
        }
      }

      assert.equal(member.kind, "method");
      assert.deepEqual(params, Array(count).fill("target"));
    }

    // Each overload documents its own kind of target.
    const targets = new Set();

    for (const signature of members.get("link").signatures) {
      targets.add(signature.params[0].descriptionHtml);
    }

    assert.equal(targets.size, count);
  }
});

test("router's Handle and Destination list their documented type params", () => {
  const typeParams = {};

  for (const apiSymbol of [
    ...router.generatedApi,
    ...entryPoint(router, "@loozo/angular-router").symbols,
  ]) {
    if (apiSymbol.name !== "Handle" && apiSymbol.name !== "Destination") {
      continue;
    }

    typeParams[apiSymbol.name] = [];

    for (const typeParam of apiSymbol.typeParams) {
      assert.notEqual(typeParam.descriptionHtml, "", `${apiSymbol.name} ${typeParam.name}`);
      typeParams[apiSymbol.name].push(typeParam.name);
    }
  }

  assert.deepEqual(typeParams.Handle, ["Target", "Parent"]);
  assert.deepEqual(typeParams.Destination, ["Target", "Id"]);
});

test("launch's RpcError documents code/status/data and frameworkFailures is not truncated", () => {
  const symbols = new Map();

  for (const apiSymbol of entryPoint(launch, "@loozo/angular-launch").symbols) {
    symbols.set(apiSymbol.name, apiSymbol);
  }

  const members = new Map();

  for (const member of symbols.get("RpcError").members) {
    members.set(member.name, member);
  }

  for (const name of ["code", "status", "data"]) {
    assert.equal(members.get(name)?.kind, "property", `${name} is a property`);
    assert.equal(members.get(name).readonly, true, `${name} is readonly`);
  }

  const failures = symbols.get("frameworkFailures").signatures[0].html;

  assert.doesNotMatch(failures, /\.\.\./);
  assert.match(failures, /RPC_NOT_FOUND/);
  assert.match(failures, /404/);
  assert.match(failures, /Internal server error/);
});

test("Launch keeps the root defineRoute URL and gives the Effect factory its own page", () => {
  for (const [path, slug] of [
    ["@loozo/angular-launch", "define-route"],
    ["@loozo/angular-launch/effect", "effect-define-route"],
  ]) {
    const factory = entryPoint(launch, path).symbols.find((entry) => entry.name === "defineRoute");
    assert.equal(factory?.slug, slug);
    if (path === "@loozo/angular-launch/effect") {
      assert.match(factory.descriptionHtml, /href="angular-launch\/api\/define-route"/);
    }
  }
});

test("launch's ./server entry point extracts, and its root entry has defineRoute", () => {
  const server = entryPoint(launch, "@loozo/angular-launch/server");
  const names = new Set();
  const root = new Set();

  for (const apiSymbol of server.symbols) {
    names.add(apiSymbol.name);
  }

  for (const apiSymbol of entryPoint(launch, "@loozo/angular-launch").symbols) {
    root.add(apiSymbol.name);
  }

  assert.equal(root.has("defineRoute"), true, "defineRoute is extracted from the root entry");

  for (const name of [
    "StageArgs",
    "ProcedureBuilder",
    "middleware",
    "forbidden",
    "MiddlewareArgs",
  ]) {
    assert.equal(names.has(name), true, `${name} is extracted`);
  }

  assert.deepEqual(
    launch.entryPoints.map((candidate) => candidate.importPath),
    [
      "@loozo/angular-launch",
      "@loozo/angular-launch/angular",
      "@loozo/angular-launch/server",
      "@loozo/angular-launch/node",
      "@loozo/angular-launch/tanstack-query",
      "@loozo/angular-launch/testing",
      "@loozo/angular-launch/effect",
    ],
  );
});

test("origami's empty root is left out and its secondary entry points list the public API", () => {
  const names = {};

  for (const candidate of origami.entryPoints) {
    names[candidate.importPath] = [];

    for (const apiSymbol of candidate.symbols) {
      names[candidate.importPath].push(apiSymbol.name);
    }
  }

  assert.deepEqual(Object.keys(names), [
    "@loozo/origami-ui/collection",
    "@loozo/origami-ui/presence",
    "@loozo/origami-ui/collapsible",
    "@loozo/origami-ui/accordion",
    "@loozo/origami-ui/popover",
    "@loozo/origami-ui/toggle",
    "@loozo/origami-ui/tabs",
    "@loozo/origami-ui/toggle-group",
    "@loozo/origami-ui/toolbar",
    "@loozo/origami-ui/radio-group",
    "@loozo/origami-ui/button",
    "@loozo/origami-ui/tooltip",
    "@loozo/origami-ui/field",
    "@loozo/origami-ui/checkbox",
    "@loozo/origami-ui/switch",
    "@loozo/origami-ui/dialog",
    "@loozo/origami-ui/select",
    "@loozo/origami-ui/calendar",
    "@loozo/origami-ui/date-field",
    "@loozo/origami-ui/date-picker",
    "@loozo/origami-ui/menu",
    "@loozo/origami-ui/combobox",
    "@loozo/origami-ui/toast",
    "@loozo/origami-ui/slider",
    "@loozo/origami-ui/progress",
    "@loozo/origami-ui/number-field",
    "@loozo/origami-ui/otp-field",
    "@loozo/origami-ui/file-field",
    "@loozo/origami-ui/avatar",
    "@loozo/origami-ui/scroll-area",
    "@loozo/origami-ui/meter",
    "@loozo/origami-ui/query-field",
    "@loozo/origami-ui/pagination",
    "@loozo/origami-ui/menubar",
    "@loozo/origami-ui/stepper",
    "@loozo/origami-ui/toc",
    "@loozo/origami-ui/sort",
    "@loozo/origami-ui/fieldset",
    "@loozo/origami-ui/checkbox-group",
    "@loozo/origami-ui/password-field",
    "@loozo/origami-ui/rating",
    "@loozo/origami-ui/hover-card",
    "@loozo/origami-ui/tree",
    "@loozo/origami-ui/autocomplete",
    "@loozo/origami-ui/navigation-menu",
    "@loozo/origami-ui/color",
    "@loozo/origami-ui/splitter",
    "@loozo/origami-ui/carousel",
    "@loozo/origami-ui/reorder",
    "@loozo/origami-ui/utils",
  ]);
  assert.deepEqual(names["@loozo/origami-ui/utils"], [
    "injectDeferred",
    "injectUniqueId",
    "injectUniqueValue",
  ]);
  // Compiler-required ɵ exports are not application API.
  assert.equal(names["@loozo/origami-ui/accordion"].includes("ɵOrigamiAccordionRoot"), false);
  assert.equal(names["@loozo/origami-ui/accordion"].length, 12);
  assert.equal(names["@loozo/origami-ui/popover"].length, 12);
  assert.equal(names["@loozo/origami-ui/collection"].includes("ɵOrigamiRovingFocusContext"), false);
  assert.equal(names["@loozo/origami-ui/tabs"].length, 11);
  assert.equal(names["@loozo/origami-ui/collection"].includes("ɵrequestSingleSelection"), false);
  assert.equal(names["@loozo/origami-ui/collection"].includes("ɵrequestMultipleSelection"), false);
  assert.equal(names["@loozo/origami-ui/toggle-group"].length, 9);
  assert.equal(names["@loozo/origami-ui/collection"].includes("ɵOrigamiRovingFocusOptions"), false);
  assert.equal(names["@loozo/origami-ui/toggle-group"].includes("ɵOrigamiToggleGroupRoot"), false);
  assert.equal(names["@loozo/origami-ui/toolbar"].length, 11);
  assert.equal(names["@loozo/origami-ui/toolbar"].includes("ɵOrigamiToolbarControl"), false);
  assert.deepEqual(names["@loozo/origami-ui/button"], ["OrigamiButton", "OrigamiButtonOptions"]);
  assert.equal(names["@loozo/origami-ui/radio-group"].length, 6);
  assert.equal(names["@loozo/origami-ui/radio-group"].includes("ɵOrigamiRadioGroupRoot"), false);
  assert.equal(names["@loozo/origami-ui/popover"].includes("ɵOrigamiFloating"), false);
  assert.equal(names["@loozo/origami-ui/tooltip"].length, 9);
  assert.equal(names["@loozo/origami-ui/field"].length, 10);
  assert.equal(names["@loozo/origami-ui/field"].includes("ɵOrigamiFieldMembership"), false);
  assert.deepEqual(names["@loozo/origami-ui/checkbox"], [
    "OrigamiCheckbox",
    "OrigamiCheckboxOptions",
    "OrigamiCheckboxState",
  ]);
  assert.deepEqual(names["@loozo/origami-ui/switch"], [
    "OrigamiSwitch",
    "OrigamiSwitchOptions",
    "OrigamiSwitchState",
  ]);
  assert.equal(names["@loozo/origami-ui/dialog"].length, 23);
  assert.equal(names["@loozo/origami-ui/select"].length, 14);
  assert.equal(names["@loozo/origami-ui/calendar"].length, 22);
  assert.equal(names["@loozo/origami-ui/date-field"].length, 12);
  assert.equal(names["@loozo/origami-ui/date-picker"].length, 19);
  assert.equal(names["@loozo/origami-ui/menu"].length, 29);
  assert.equal(names["@loozo/origami-ui/combobox"].length, 19);
  assert.equal(names["@loozo/origami-ui/toast"].length, 11);
  assert.equal(names["@loozo/origami-ui/slider"].length, 9);
  assert.equal(names["@loozo/origami-ui/progress"].length, 3);
  assert.equal(names["@loozo/origami-ui/number-field"].length, 6);
  assert.equal(names["@loozo/origami-ui/otp-field"].length, 5);
  assert.equal(names["@loozo/origami-ui/file-field"].length, 6);
  assert.equal(names["@loozo/origami-ui/avatar"].length, 6);
  assert.equal(names["@loozo/origami-ui/scroll-area"].length, 9);
  assert.equal(names["@loozo/origami-ui/meter"].length, 3);
  assert.equal(names["@loozo/origami-ui/query-field"].length, 16);
  assert.equal(names["@loozo/origami-ui/pagination"].length, 11);
  assert.equal(names["@loozo/origami-ui/menubar"].length, 2);
  assert.equal(names["@loozo/origami-ui/stepper"].length, 10);
  assert.equal(names["@loozo/origami-ui/toc"].length, 4);
  assert.equal(names["@loozo/origami-ui/sort"].length, 9);
  assert.equal(names["@loozo/origami-ui/fieldset"].length, 9);
  assert.equal(names["@loozo/origami-ui/checkbox-group"].length, 7);
  assert.equal(names["@loozo/origami-ui/password-field"].length, 5);
  assert.equal(names["@loozo/origami-ui/rating"].length, 5);
  assert.equal(names["@loozo/origami-ui/hover-card"].length, 9);
  assert.equal(names["@loozo/origami-ui/tree"].length, 10);
  assert.equal(names["@loozo/origami-ui/autocomplete"].length, 11);
  assert.equal(names["@loozo/origami-ui/navigation-menu"].length, 10);
  assert.equal(names["@loozo/origami-ui/color"].length, 32);
  assert.equal(names["@loozo/origami-ui/splitter"].length, 11);
  assert.equal(names["@loozo/origami-ui/carousel"].length, 12);
  assert.equal(names["@loozo/origami-ui/reorder"].length, 14);
  assert.deepEqual(origami.generatedApi, []);
});

test("origami's README sections and entry-point READMEs are its guide pages", () => {
  const guides = [];
  const entryGuides = [];

  for (const guide of origami.guides) {
    guides.push(guide.slug);
  }

  for (const entryPoint of origami.entryPoints) {
    entryGuides.push(`${entryPoint.guide.slug}:${entryPoint.guide.title}`);
  }

  assert.deepEqual(guides, [
    "install",
    "how-the-primitives-fit-together",
    "server-rendering-and-hydration",
    "limitations",
    "further-reading",
    "developing-this-package",
  ]);
  assert.deepEqual(entryGuides, [
    "collection:Collection",
    "presence:Presence",
    "collapsible:Collapsible",
    "accordion:Accordion",
    "popover:Popover",
    "toggle:Toggle",
    "tabs:Tabs",
    "toggle-group:ToggleGroup",
    "toolbar:Toolbar",
    "radio-group:RadioGroup",
    "button:Button",
    "tooltip:Tooltip",
    "field:Field",
    "checkbox:Checkbox",
    "switch:Switch",
    "dialog:Dialog",
    "select:Select",
    "calendar:Calendar",
    "date-field:Date field",
    "date-picker:Date picker",
    "menu:Menu",
    "combobox:Combobox",
    "toast:Toast",
    "slider:Slider",
    "progress:Progress",
    "number-field:Number field",
    "otp-field:OTP field",
    "file-field:File field",
    "avatar:Avatar",
    "scroll-area:Scroll area",
    "meter:Meter",
    "query-field:Query field",
    "pagination:Pagination",
    "menubar:Menubar",
    "stepper:Stepper",
    "toc:Table of contents",
    "sort:Sort",
    "fieldset:Fieldset",
    "checkbox-group:Checkbox group",
    "password-field:Password field",
    "rating:Rating",
    "hover-card:Hover card",
    "tree:Tree",
    "autocomplete:Autocomplete",
    "navigation-menu:Navigation menu",
    "color:Color",
    "splitter:Splitter",
    "carousel:Carousel",
    "reorder:Reorder list",
    "utils:Utilities",
  ]);

  const install = pageHtml(origami.guides[0]);
  const toggle = pageHtml(entryPoint(origami, "@loozo/origami-ui/toggle").guide);

  assert.match(install, /<a href="origami-ui\/guide\/popover" data-docs-link="">/);
  assert.match(toggle, /<a href="origami-ui\/guide\/toggle-group" data-docs-link="">ToggleGroup/);
  assert.match(
    toggle,
    /<a href="origami-ui\/guide\/server-rendering-and-hydration" data-docs-link="">/,
  );
  assert.match(toggle, /<figcaption><code>snippets\/src\/toggle\/bold-format.ts<\/code>/);
});

test("origami's guide pages run the 64 snippets that export one component", async () => {
  const loaders = await readFile(join(out, "content/demos.generated.ts"), "utf8");
  const ids = [];

  for (const match of loaders.matchAll(/^  "(origami-ui\/[^"]+)": \(\) =>$/gm)) {
    ids.push(match[1]);
  }

  assert.equal(ids.length, 64);
  assert.ok(ids.includes("origami-ui/snippets/src/toggle/mute.ts"));

  const kinds = [];

  for (const block of entryPoint(origami, "@loozo/origami-ui/toggle").guide.blocks) {
    kinds.push(block.kind);
  }

  assert.deepEqual(kinds, ["html", "demo", "html"]);
});

test("origami's playgrounds get a control for each input and model of their component", () => {
  const playgrounds = {};

  for (const entry of origami.entryPoints) {
    for (const block of entry.guide.blocks) {
      if (block.kind === "demo" && block.view === "playground") {
        const controls = [];

        for (const control of block.controls) {
          controls.push(`${control.name}:${control.binding}:${control.kind}`);
        }

        playgrounds[block.demo.replace("origami-ui/snippets/src/", "")] = controls;
      }
    }
  }

  assert.deepEqual(playgrounds, {
    "collapsible/details.ts": ["expanded:model:boolean", "disabled:input:boolean"],
    "presence/notice.ts": ["visible:model:boolean"],
    "popover/task-chooser.ts": [
      "open:model:boolean",
      "side:input:options",
      "align:input:options",
      "gap:input:number",
    ],
    "toggle/mute.ts": ["muted:model:boolean", "disabled:input:boolean"],
    "toggle-group/text-alignment.ts": ["alignment:model:options", "highlight:model:options"],
    "radio-group/shipping-speed.ts": ["speed:model:options", "sameDayAvailable:input:boolean"],
    "button/save-button.ts": ["saving:input:boolean"],
    "tooltip/copy-link.ts": ["openDelay:input:number", "side:input:options"],
    "switch/notifications.ts": ["enabled:model:boolean", "disabled:input:boolean"],
    "select/country.ts": ["disabled:input:boolean"],
    "menu/row-actions.ts": ["disabled:input:boolean"],
    "combobox/country.ts": ["disabled:input:boolean"],
    "calendar/date-of-birth.ts": [
      "disabled:input:boolean",
      "readonly:input:boolean",
      "fixedWeeks:input:boolean",
      "weekStart:input:options",
      "locale:input:options",
    ],
    "date-picker/due-date.ts": [
      "disabled:input:boolean",
      "readonly:input:boolean",
      "locale:input:options",
    ],
    "date-picker/meeting-start.ts": [
      "disabled:input:boolean",
      "readonly:input:boolean",
      "locale:input:options",
      "precision:input:options",
    ],
    "number-field/deposit-amount.ts": [
      "disabled:input:boolean",
      "readonly:input:boolean",
      "locale:input:options",
    ],
    "otp-field/verification-code.ts": [
      "disabled:input:boolean",
      "readonly:input:boolean",
      "mask:input:boolean",
    ],
    "file-field/attach-document.ts": ["disabled:input:boolean"],
    "progress/dialog-steps.ts": ["warning:model:boolean", "loading:model:boolean"],
    "avatar/profile-picture.ts": ["source:input:options"],
    "scroll-area/address-table.ts": ["hideDelay:input:number"],
    "meter/arrivals-gauge.ts": ["period:model:number", "noData:model:boolean"],
    "query-field/report-search.ts": ["disabled:input:boolean"],
    "pagination/results-pager.ts": ["page:model:number", "total:model:number"],
    "stepper/checkout.ts": ["linear:input:boolean"],
    "toc/guide-contents.ts": [],
    "sort/applications-table.ts": ["start:input:options", "clearable:input:boolean"],
    "password-field/sign-in.ts": [],
    "rating/stay-review.ts": ["clearable:input:boolean", "disabled:input:boolean"],
    "hover-card/profile-preview.ts": ["openDelay:input:number", "closeDelay:input:number"],
    "tree/project-files.ts": ["disabled:input:boolean"],
    "autocomplete/fruit-search.ts": ["autoHighlight:input:boolean", "disabled:input:boolean"],
    "navigation-menu/site-header.ts": ["openDelay:input:number", "closeDelay:input:number"],
    "color/accent-picker.ts": ["disabled:input:boolean"],
    "splitter/workspace.ts": ["disabled:input:boolean"],
    "carousel/hero-banner.ts": ["interval:input:number"],
    "reorder/tasks.ts": ["disabled:input:boolean"],
  });
});

test("generated modules typecheck against model.generated.ts under strict settings", async () => {
  await writeFile(
    join(out, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2022"],
        types: [],
        noUnusedLocals: true,
        noImplicitReturns: true,
        exactOptionalPropertyTypes: true,
      },
      include: ["content/*.ts", "consumer.ts"],
      // Its loaders import Angular snippet components; the docs app build typechecks them.
      exclude: ["content/demos.generated.ts"],
    }),
  );
  // The index types each listed slug as a PackageSlug.
  await writeFile(
    join(out, "consumer.ts"),
    'import { loadPackage, packages, type PackageSlug } from "./content/index.generated.js";\n\n' +
      "const slug: PackageSlug = packages[0]!.slug;\n\n" +
      "export const content = loadPackage(slug);\n",
  );

  execFileSync(process.execPath, [tsc, "-p", join(out, "tsconfig.json")], { stdio: "pipe" });
});
