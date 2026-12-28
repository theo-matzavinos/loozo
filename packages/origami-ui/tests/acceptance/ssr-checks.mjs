import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { performCompilation, readConfiguration } from "@angular/compiler-cli";

// Real AOT compilation of SSR-only consumer fixtures, then official renderApplication through
// the consumer's own installed Angular and package. No browser globals, DOM shim or forced
// change detection: every render is driven only by Angular and PendingTasks.
const sourceRoot = path.resolve(".scratch/consumer/src");
const outDir = path.resolve(".scratch/consumer/.runtime/acceptance-ssr");
const fixtures = [
  "server-order",
  "server-errors",
  "server-identity",
  "server-roving",
  "server-opener",
  "stepper-server",
  "checkbox-group-server",
  "checkbox-group-deferred",
  "rating-server",
  "rating-deferred",
  "hover-card-server",
  "hover-card-deferred",
  "tree-deferred",
  "autocomplete-server",
  "autocomplete-deferred",
  "navigation-menu-server",
  "navigation-menu-deferred",
  "password-field-server",
  "color-server",
  "color-deferred",
  "splitter-deferred",
  "color-area-deferred",
  "color-field-deferred",
  "reorder-deferred",
];
const configuration = readConfiguration(path.resolve(".scratch/consumer/tsconfig.app.json"));

await rm(outDir, { recursive: true, force: true });

const rootNames = [];

for (const name of fixtures) {
  rootNames.push(path.join(sourceRoot, "fixtures", `${name}.ts`));
}

const compiled = performCompilation({
  rootNames,
  options: {
    ...configuration.options,
    noEmit: false,
    declaration: false,
    sourceMap: false,
    outDir,
    rootDir: sourceRoot,
    compilationMode: "full",
  },
});
const compileErrors = [];

for (const diagnostic of compiled.diagnostics) {
  if (diagnostic.category === ts.DiagnosticCategory.Error) {
    compileErrors.push(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
  }
}

assert.deepEqual(compileErrors, [], "SSR fixtures must compile with strict AOT templates");

// Emitted modules resolve Angular and the package from .scratch/consumer/node_modules; load the
// same consumer copies here instead of the root tool installation.
const consumer = createRequire(path.resolve(".scratch/consumer/package.json"));
const emitted = createRequire(path.join(outDir, "fixtures", "server-order.js"));

for (const specifier of ["@angular/core", "@loozo/origami-ui/accordion"]) {
  assert.equal(
    emitted.resolve(specifier),
    consumer.resolve(specifier),
    `${specifier} must resolve to the consumer installation from emitted fixtures`,
  );
}

async function load(specifier) {
  return import(pathToFileURL(consumer.resolve(specifier)).href);
}

async function fixture(name) {
  return import(pathToFileURL(path.join(outDir, "fixtures", `${name}.js`)).href);
}

await load("@angular/compiler");

const { ErrorHandler, isDevMode } = await load("@angular/core");
const {
  bootstrapApplication,
  provideClientHydration,
  withEventReplay,
  withNoIncrementalHydration,
} = await load("@angular/platform-browser");
const { renderApplication, provideServerRendering, BEFORE_APP_SERIALIZED } = await load(
  "@angular/platform-server",
);

/**
 * `hydration` creates its providers inside the render, once `renderApplication` has set
 * `ngServerMode`, which Angular's hydration features read when they are created.
 */
async function render(component, selector, providers, hydration = () => []) {
  const errors = [];
  const html = await renderApplication(
    (context) =>
      bootstrapApplication(
        component,
        {
          providers: [
            provideServerRendering(),
            { provide: ErrorHandler, useValue: { handleError: (error) => errors.push(error) } },
            ...providers,
            ...hydration(),
          ],
        },
        context,
      ),
    {
      document: `<${selector}></${selector}>`,
      url: "http://localhost/",
      allowedHosts: ["localhost"],
    },
  );

  return { html, errors };
}

function serverItemValues(nodes) {
  const values = [];

  for (const node of nodes) {
    values.push(
      node.getAttribute("data-server-item") ?? node.getAttribute("data-server-accordion-item"),
    );
  }

  return values;
}

// C2 A3 K9: construction failures surface from a genuine server render, including a Toolbar
// group outside a Toolbar.
const errors = await fixture("server-errors");

for (const [name, expected] of [
  ["OrphanCollection", /NG0201: No provider found/],
  ["OrphanAccordion", /NG0201: No provider found/],
  ["OrphanAccordionPanel", /NG0201: No provider found/],
  ["OrphanToolbarToggleGroupSingle", /NG0201: No provider found for `ToolbarContext`/],
  ["OrphanToolbarToggleGroupMultiple", /NG0201: No provider found for `ToolbarContext`/],
  ["OrphanToolbarRadioGroup", /NG0201: No provider found for `ToolbarContext`/],
]) {
  const handled = [];

  await assert.rejects(
    () =>
      renderApplication(
        (context) =>
          bootstrapApplication(
            errors[name],
            {
              providers: [
                {
                  provide: ErrorHandler,
                  useValue: { handleError: (error) => handled.push(error) },
                },
              ],
            },
            context,
          ),
        {
          document: "<error-app></error-app>",
          url: "http://localhost/",
          allowedHosts: ["localhost"],
        },
      ),
    expected,
    `${name} must fail clearly during SSR`,
  );

  for (const error of handled) {
    assert.match(String(error), expected, `${name} reported an unrelated error`);
  }
}

console.log("C2 A3 K9: six SSR construction failures rejected clearly.");

// L2: a second mounted part throws when it registers in ngOnInit, during change detection, so
// Angular reports it once through the application's ErrorHandler.
for (const [name, expected] of [
  ["DuplicateTrigger", /only one mounted trigger/],
  ["DuplicatePanel", /only one mounted panel/],
]) {
  const duplicate = await render(errors[name], "error-app", []);

  assert.equal(duplicate.errors.length, 1, `${name} must report exactly one error`);
  assert.match(String(duplicate.errors[0]), expected, `${name} must fail clearly during SSR`);
}

console.log("L2: two duplicate SSR parts reported clearly at registration.");

// C3 A5: an async PendingTasks keyed move after the first public State read retains all nodes,
// parents and Collection records. Membership is unchanged, so no reader is notified: `items`
// stays the same array and the serialized public order is the order before the move.
const {
  ServerOrderConsumer,
  ServerOrderEvidence,
  ServerLateOrderConsumer,
  ServerLateOrderEvidence,
} = await fixture("server-order");
const evidence = new ServerOrderEvidence();
const ordered = await render(ServerOrderConsumer, "order-app", [
  { provide: BEFORE_APP_SERIALIZED, multi: true, useValue: () => evidence.observeFinal() },
  { provide: ServerOrderEvidence, useValue: evidence },
]);

assert.deepEqual(ordered.errors, []);
assert.deepEqual(evidence.initialValues, ["one", "two"]);
assert.equal(evidence.initialNodes.length, 4);
assert.equal(evidence.retained, true, "Nodes, parents and Collection records are retained");
assert.deepEqual(serverItemValues(evidence.finalNodes), ["two", "one", "two", "one"]);
assert.equal(evidence.sameItems, true, "A keyed move notifies no items reader");
assert.deepEqual(evidence.finalCollectionValues, ["one", "two"]);
assert.deepEqual(evidence.finalValues, ["one", "two"]);
assert.ok(evidence.observations >= 2 && evidence.observations < 20, "No stabilization loop");
assert.match(ordered.html, /id="server-collection-order"[^>]*>one,two<\/output>/);
assert.match(ordered.html, /id="server-accordion-order"[^>]*>one,two<\/output>/);
console.log(
  `C3 A5: pending-task SSR keyed move retained four nodes/records and notified no reader (${evidence.observations} observations).`,
);

// C3 A5: order first read after unread moves and an insertion is current DOM order; a further
// keyed move keeps it, and a later removal reads current DOM order again before serialization.
const late = new ServerLateOrderEvidence();
const lateRender = await render(ServerLateOrderConsumer, "late-order-app", [
  { provide: BEFORE_APP_SERIALIZED, multi: true, useValue: () => late.observeFinal() },
  { provide: ServerLateOrderEvidence, useValue: late },
]);

assert.deepEqual(lateRender.errors, []);
assert.deepEqual(late.firstCollection, ["three", "two", "one"]);
assert.deepEqual(late.firstAccordion, ["three", "two", "one"]);
assert.deepEqual(late.movedCollection, ["three", "two", "one"]);
assert.deepEqual(late.movedAccordion, ["three", "two", "one"]);
assert.deepEqual(serverItemValues(late.finalNodes), ["one", "two", "one", "two"]);
assert.deepEqual(late.finalCollection, ["one", "two"]);
assert.deepEqual(late.finalAccordion, ["one", "two"]);
console.log(
  "C3 A5: first reads after unread moves and insertion returned three,two,one; a keyed move kept it; a removal read one,two.",
);

// I3: unhosted allocations are valid and application-unique; hosted allocations correspond
// across independent renders (no process-global leakage). No unhosted SSR matching is claimed.
const { ServerIdentityConsumer, ServerIdentityEvidence } = await fixture("server-identity");
const renders = [];

for (let index = 0; index < 2; index += 1) {
  const identity = new ServerIdentityEvidence();
  const result = await render(ServerIdentityConsumer, "server-identity-app", [
    { provide: ServerIdentityEvidence, useValue: identity },
  ]);

  assert.deepEqual(result.errors, []);
  assert.equal(identity.unhosted.length, 5);
  assert.equal(new Set(identity.unhosted).size, 5, "Unhosted allocations are unique");
  assert.equal(identity.hosted.length, 6);
  assert.equal(new Set(identity.hosted).size, 6, "Repeated keys never collide");

  for (const value of [...identity.unhosted, ...identity.hosted]) {
    assert.equal(typeof value, "string");
    assert.notEqual(value, "");
  }

  assert.match(result.html, /data-hosted-identity="[^"]+"/);
  renders.push(identity);
}

assert.deepEqual(
  renders[1].hosted,
  renders[0].hosted,
  "Independent renders allocate corresponding hosted identities",
);
console.log(
  "I3: five unique unhosted SSR allocations; six distinct hosted allocations correspond across independent renders.",
);

/** The attributes of the element whose `data-testid` is `testid`, from serialized HTML. */
function attributesOf(html, testid) {
  const tag = html.match(new RegExp(`<[a-z]+\\b[^>]*data-testid="${testid}"[^>]*>`))?.[0];

  assert.ok(tag, `${testid} is rendered`);

  const attributes = new Map();

  for (const match of tag.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) {
    attributes.set(match[1], match[2] ?? "");
  }

  return attributes;
}

// S8 U7 K8 Q7: repeated roving items with required replacement inputs render in development
// mode, where Angular checks for NG0100, without NG0950; the third item is each widget's only
// tab stop. S9 L5 V15: associations to parts rendered later (a later `@for`, a later sibling
// component) are complete in server HTML.
const { ServerRovingConsumer } = await fixture("server-roving");
const roving = await render(ServerRovingConsumer, "roving-app", []);

assert.deepEqual(roving.errors, []);

for (const widget of ["tab", "mark", "tool", "radio"]) {
  const stops = [];

  for (const key of ["one", "two", "three"]) {
    if (attributesOf(roving.html, `repeated-${widget}-${key}`).get("tabindex") === "0") {
      stops.push(key);
    }
  }

  assert.deepEqual(stops, ["three"], `${widget}: one server tab stop, on the third item`);
}

for (const key of ["one", "two", "three"]) {
  const trigger = attributesOf(roving.html, `repeated-tab-${key}`);
  const panel = attributesOf(roving.html, `repeated-panel-${key}`);

  assert.equal(trigger.get("aria-controls"), `ssr-repeated-panel-${key}`);
  assert.equal(panel.get("id"), `ssr-repeated-panel-${key}`);
  assert.equal(panel.get("aria-labelledby"), trigger.get("id"));
}

const splitTrigger = attributesOf(roving.html, "split-collapsible-trigger");
const splitPanel = attributesOf(roving.html, "split-collapsible-panel");

assert.equal(splitTrigger.get("id"), "ssr-split-trigger");
assert.equal(splitTrigger.get("aria-controls"), "ssr-split-panel");
assert.equal(splitPanel.get("aria-labelledby"), "ssr-split-trigger");
assert.equal(
  attributesOf(roving.html, "split-popover-trigger").get("aria-controls"),
  "ssr-split-content",
);
console.log(
  "S8 U7 K8 Q7: repeated required-input items rendered one server tab stop per widget, on the third; S9 L5 V15: later parts' associations are complete in server HTML.",
);

// Y21: the dialog opener's open() throws during a server render, before creating anything: the
// component is never constructed, so its host isn't in the serialized document.
const { ServerOpenerConsumer } = await fixture("server-opener");
const opener = await render(ServerOpenerConsumer, "server-opener-app", []);

assert.deepEqual(opener.errors, []);
assert.match(
  opener.html,
  /data-testid="server-opener-error"[^>]*>The dialog opener can't open ServerOpenedDialog on the server\./,
);
assert.doesNotMatch(opener.html, /<server-opened-dialog\b/);
assert.doesNotMatch(opener.html, /<dialog\b/);
console.log("Y21: the dialog opener threw on the server before mounting anything.");

// SP2: Steps sort by DOM order, not registration order: Step "one", in a child component,
// registers after Step "two" yet is the fallback current Step. Triggers from a later `@for` name
// their Steps with their server IDs, a Step without a Trigger keeps its static `aria-labelledby`
// or has none, and the State read before any Step registered is complete in server HTML.
const { ServerStepperConsumer } = await fixture("stepper-server");
const stepper = await render(ServerStepperConsumer, "server-stepper-app", []);

assert.deepEqual(stepper.errors, []);
assert.match(stepper.html, /data-testid="server-stepper-state"[^>]*>one\|0\|4<\/output>/);

const serverTriggers = {};

for (const value of ["one", "two"]) {
  const trigger = attributesOf(stepper.html, `server-trigger-${value}`);

  assert.match(trigger.get("id"), /^og-stepper-trigger-s\d+$/);
  serverTriggers[value] = trigger;
}

assert.notEqual(serverTriggers.one.get("id"), serverTriggers.two.get("id"));
assert.equal(serverTriggers.one.get("aria-current"), "step");
assert.equal(serverTriggers.two.has("aria-current"), false);

const serverSteps = {};

for (const value of ["one", "two", "three", "four"]) {
  serverSteps[value] = attributesOf(stepper.html, `server-step-${value}`);
  assert.equal(serverSteps[value].get("role"), "group");
  assert.equal(serverSteps[value].get("tabindex"), "-1");
}

assert.equal(serverSteps.one.get("aria-labelledby"), serverTriggers.one.get("id"));
assert.equal(serverSteps.two.get("aria-labelledby"), serverTriggers.two.get("id"));
assert.equal(serverSteps.three.get("aria-labelledby"), "server-three-heading");
assert.equal(serverSteps.four.has("aria-labelledby"), false);
assert.equal(serverSteps.one.has("hidden"), false);
assert.equal(serverSteps.one.get("data-current"), "");

for (const value of ["two", "three", "four"]) {
  assert.equal(serverSteps[value].get("hidden"), "", `${value} is hidden`);
}

console.log(
  "SP2: server Steps sorted by DOM order over registration order; later Triggers named their Steps; static and absent label fallbacks.",
);

// CG1: with the consumers' eager and incremental hydration providers, in development mode, where
// Angular checks for NG0100: a Parent rendered before a `@for` of members inside a Field, and one
// rendered before Olive with Mushroom in a later child component, are complete in server HTML,
// though every member registers after the Parent's first binding pass. The browser fixture renders
// without a single ErrorHandler call too.
assert.equal(isDevMode(), true);

const { ServerCheckboxGroupConsumer } = await fixture("checkbox-group-server");
const { CheckboxGroupDeferred } = await fixture("checkbox-group-deferred");
const { CheckboxGroupFixture } = await fixture("checkbox-group");
// Each route's own component: the eager routes render the fixture, the incremental ones its
// `@defer (hydrate on interaction)` wrapper.
const hydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    CheckboxGroupFixture,
    "acceptance-checkbox-group-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    CheckboxGroupDeferred,
    "acceptance-checkbox-group-deferred",
  ],
];

for (const [hydration, providers, browserComponent, browserSelector] of hydrations) {
  const group = await render(
    ServerCheckboxGroupConsumer,
    "server-checkbox-group-app",
    [],
    providers,
  );

  assert.deepEqual(group.errors, [], `${hydration}: no ErrorHandler call`);

  const menu = attributesOf(group.html, "server-menu");
  const label = attributesOf(group.html, "server-menu-label");
  const description = attributesOf(group.html, "server-menu-description");
  const parent = attributesOf(group.html, "server-menu-parent");
  const members = {};

  for (const value of ["olive", "mushroom", "pepper"]) {
    members[value] = attributesOf(group.html, `server-menu-${value}`);
    assert.match(members[value].get("id"), /^og-checkbox-group-item-s\d+$/);
    assert.equal(members[value].get("role"), "checkbox");
    assert.equal(members[value].get("type"), "button");
    assert.equal(members[value].has("aria-describedby"), false, `${value} has no description`);
  }

  assert.equal(menu.get("role"), "group");
  assert.equal(menu.get("aria-labelledby"), label.get("id"));
  assert.equal(menu.get("aria-describedby"), description.get("id"));

  for (const name of ["aria-invalid", "aria-required", "aria-readonly", "data-disabled"]) {
    assert.equal(menu.has(name), false, `the root binds no ${name}`);
  }

  assert.equal(label.has("for"), false, "a group's Label names no member");
  assert.equal(parent.get("role"), "checkbox");
  assert.match(parent.get("id"), /^og-checkbox-group-parent-s\d+$/);
  assert.equal(parent.get("aria-checked"), "mixed");
  assert.equal(parent.get("data-mixed"), "");
  assert.equal(parent.has("data-checked"), false);
  assert.equal(parent.has("disabled"), false);
  assert.equal(
    parent.get("aria-controls"),
    `${members.olive.get("id")} ${members.mushroom.get("id")} ${members.pepper.get("id")}`,
  );
  assert.equal(members.olive.get("aria-checked"), "true");
  assert.equal(members.olive.get("data-checked"), "");
  assert.equal(members.mushroom.get("aria-checked"), "false");
  assert.equal(members.pepper.get("aria-checked"), "false");
  assert.equal(members.pepper.get("disabled"), "");
  assert.equal(members.pepper.get("aria-disabled"), "true");
  assert.equal(members.pepper.get("data-disabled"), "");

  const laterParent = attributesOf(group.html, "server-later-parent");
  const olive = attributesOf(group.html, "server-later-olive");
  const mushroom = attributesOf(group.html, "server-later-mushroom");

  assert.notEqual(olive.get("id"), mushroom.get("id"));
  assert.equal(laterParent.get("aria-checked"), "mixed");
  assert.equal(laterParent.has("disabled"), false);
  assert.equal(laterParent.get("aria-controls"), `${olive.get("id")} ${mushroom.get("id")}`);
  assert.equal(olive.get("aria-checked"), "true");
  assert.equal(mushroom.get("aria-checked"), "false");

  const browserFixture = await render(browserComponent, browserSelector, [], providers);

  assert.deepEqual(browserFixture.errors, [], `${hydration}: the browser fixture handled no error`);
  assert.equal(
    attributesOf(browserFixture.html, "toppings-parent").get("aria-checked"),
    "mixed",
    `${hydration}: the browser fixture's content is in the server HTML`,
  );
  console.log(
    `CG1 ${hydration}: server Parents complete over a later @for and a later child component; the root carries only role and the Field's IDs; zero ErrorHandler calls.`,
  );
}

// RT1: with the consumers' eager and incremental hydration providers, in development mode, where
// Angular checks for NG0100: every root's server HTML carries its radios' checked, filled and
// disabled attributes and exactly one tab stop, the checked step, else the first, none while
// disabled, also over steps that register in a later child component; the root binds no
// `data-disabled` or `data-previewing`. The browser fixture, whose State `preview()` probe of its
// `[formField]` root sits before that root, renders without an ErrorHandler call.
const { ServerRatingConsumer } = await fixture("rating-server");
const { RatingDeferred } = await fixture("rating-deferred");
const { RatingFixture } = await fixture("rating");
const ratingHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    RatingFixture,
    "acceptance-rating-fixture",
  ],
  ["incremental", () => [provideClientHydration()], RatingDeferred, "acceptance-rating-deferred"],
];

/**
 * Asserts each step's attributes one by one: `role`, `type`, `aria-checked` with its marker,
 * `data-filled`, `tabindex` exactly `"0"` on the stop and `"-1"` elsewhere, and native
 * `disabled`, `aria-disabled="true"` and `data-disabled` each present while disabled and absent
 * otherwise.
 */
function expectSteps(html, prefix, keys, { checked, filled, stop, disabled = false }) {
  for (const key of keys) {
    const id = `${prefix}-${key}`;
    const step = attributesOf(html, id);
    const isChecked = key === checked;
    let tabIndex = "-1";

    if (key === stop) {
      tabIndex = "0";
    }

    assert.equal(step.get("role"), "radio", id);
    assert.equal(step.get("type"), "button", id);
    assert.equal(step.get("aria-checked"), String(isChecked), `${id} aria-checked`);
    assert.equal(step.has("data-checked"), isChecked, `${id} data-checked`);
    assert.equal(step.has("data-filled"), filled !== null && key <= filled, `${id} data-filled`);
    assert.equal(step.get("tabindex"), tabIndex, `${id} tabindex`);

    if (disabled) {
      assert.equal(step.get("disabled"), "", `${id} native disabled`);
      assert.equal(step.get("aria-disabled"), "true", `${id} aria-disabled`);
      assert.equal(step.get("data-disabled"), "", `${id} data-disabled`);
    } else {
      assert.equal(step.has("disabled"), false, `${id} native disabled`);
      assert.equal(step.has("aria-disabled"), false, `${id} aria-disabled`);
      assert.equal(step.has("data-disabled"), false, `${id} data-disabled`);
    }
  }
}

for (const [hydration, providers, browserComponent, browserSelector] of ratingHydrations) {
  const rating = await render(ServerRatingConsumer, "server-rating-app", [], providers);

  assert.deepEqual(rating.errors, [], `${hydration}: no ErrorHandler call`);

  const field = attributesOf(rating.html, "server-field");
  const label = attributesOf(rating.html, "server-field-label");
  const description = attributesOf(rating.html, "server-field-description");

  assert.equal(field.get("role"), "radiogroup");
  assert.equal(field.get("aria-labelledby"), label.get("id"));
  assert.equal(field.get("aria-describedby"), description.get("id"));
  assert.equal(label.has("for"), false, "a group's Label names no step");

  for (const id of ["server-field", "server-later", "server-unmatched", "server-locked"]) {
    const root = attributesOf(rating.html, id);

    assert.equal(root.get("role"), "radiogroup", id);
    assert.equal(root.has("data-disabled"), false, `${id} binds no data-disabled`);
    assert.equal(root.has("data-previewing"), false, `${id} has no preview on the server`);
  }

  const five = [1, 2, 3, 4, 5];

  expectSteps(rating.html, "server-field", five, { checked: 3, filled: 3, stop: 3 });
  expectSteps(rating.html, "server-later", [1, 2, 3], { checked: 3, filled: 3, stop: 3 });
  expectSteps(rating.html, "server-unmatched", five, { checked: null, filled: 3.5, stop: 1 });
  expectSteps(rating.html, "server-empty", five, { checked: null, filled: null, stop: 1 });
  expectSteps(rating.html, "server-locked", five, {
    checked: 2,
    filled: 2,
    stop: null,
    disabled: true,
  });
  assert.equal(attributesOf(rating.html, "server-bare").get("role"), "radiogroup");

  const browserFixture = await render(browserComponent, browserSelector, [], providers);

  assert.deepEqual(browserFixture.errors, [], `${hydration}: the browser fixture handled no error`);
  // The probe reads the `[formField]` root's State before that root renders.
  assert.match(
    browserFixture.html,
    /data-testid="review-early-preview"[^>]*>none</,
    `${hydration}: the early State read of the bound root renders null`,
  );
  // The bound review root carries the Field ARIA its `[formField]` and Field give it: the Label
  // names it, the Description describes it, `required()` makes it `aria-required`, and it is
  // neither invalid (untouched) nor readonly.
  const review = attributesOf(browserFixture.html, "review");

  const labelId = attributesOf(browserFixture.html, "review-label").get("id");
  const descriptionId = attributesOf(browserFixture.html, "review-description").get("id");

  assert.equal(review.get("role"), "radiogroup");
  assert.match(labelId ?? "", /\S/, `${hydration}: the bound review's Label has an ID`);
  assert.match(descriptionId ?? "", /\S/, `${hydration}: the bound review's Description has an ID`);
  assert.equal(
    review.get("aria-labelledby"),
    labelId,
    `${hydration}: the Label names the bound root`,
  );
  assert.equal(
    review.get("aria-describedby"),
    descriptionId,
    `${hydration}: the Description describes the bound root`,
  );
  assert.equal(review.get("aria-required"), "true", `${hydration}: required() on the bound root`);
  assert.equal(review.has("aria-invalid"), false);
  assert.equal(review.has("aria-readonly"), false);
  assert.equal(review.has("data-disabled"), false);
  expectSteps(browserFixture.html, "review", five, { checked: 2, filled: 2, stop: 2 });
  expectSteps(browserFixture.html, "stars", five, { checked: 2, filled: 2, stop: 2 });
  expectSteps(browserFixture.html, "locked", five, {
    checked: 2,
    filled: 2,
    stop: null,
    disabled: true,
  });
  console.log(
    `RT1 ${hydration}: server radios carry the value's checked and filled steps and one tab stop, also over a later child component, none while disabled; the early preview read is null; zero ErrorHandler calls.`,
  );
}

// HC1 HC27: the Hover card's server render, with the consumers' eager and incremental hydration
// providers in development mode: Content closed with `popover="manual"`, its generated ID, `inert`
// and its children, `data-present` only on the card that starts open; the Trigger and the root
// carry only their authored attributes; no timers or listeners keep the render pending.
const { HoverCardServerFixture } = await fixture("hover-card-server");
const { HoverCardServerDeferred } = await fixture("hover-card-deferred");
const hoverCardRenders = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    HoverCardServerFixture,
    "acceptance-hover-card-server-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    HoverCardServerDeferred,
    "acceptance-hover-card-server-deferred",
  ],
];

for (const [hydration, providers, component, selector] of hoverCardRenders) {
  const card = await render(component, selector, [], providers);

  assert.deepEqual(card.errors, [], `${hydration}: no ErrorHandler call`);

  for (const [name, present] of [
    ["start", true],
    ["replay", false],
  ]) {
    const content = attributesOf(card.html, `${name}-content`);
    const trigger = attributesOf(card.html, `${name}-trigger`);

    assert.match(content.get("id"), /^og-hover-card-content-s\d+$/);
    assert.equal(content.get("popover"), "manual");
    assert.equal(content.get("inert"), "");
    assert.equal(content.get("role"), "group");
    assert.equal(content.has("data-present"), present, `${name}: data-present ${present}`);
    assert.match(content.get("style") ?? "", /position: fixed/);

    for (const attribute of ["id", "aria-describedby", "aria-expanded", "aria-controls", "role"]) {
      assert.equal(trigger.has(attribute), false, `${name}: the Trigger binds no ${attribute}`);
    }
  }

  assert.ok(card.html.includes('data-testid="replay-inside"'), `${hydration}: Content's children`);
  console.log(
    `HC1 HC27 ${hydration}: closed Content with popover="manual", its ID, inert and children; data-present only when open; the Trigger binds nothing; zero ErrorHandler calls.`,
  );
}

// TR1: with the consumers' eager and incremental hydration providers, in development mode, where
// Angular checks for NG0100: every Tree root's server HTML carries `role="tree"`, every item its
// role, level and selection, branches alone `aria-expanded`, collapsed Groups `hidden`, and each
// root exactly one tab stop: the first visible enabled selected item, else the first visible
// enabled item, also over Groups declared in a later child component and items of a nested tree.
const { TreeDeferred } = await fixture("tree-deferred");
const { TreeFixture } = await fixture("tree");
const treeHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    TreeFixture,
    "acceptance-tree-fixture",
  ],
  ["incremental", () => [provideClientHydration()], TreeDeferred, "acceptance-tree-deferred"],
];
const treeRoots = [
  "files",
  "multi",
  "fallback",
  "reveal",
  "lazy",
  "animated",
  "nested-outer",
  "nested-inner",
  "field-single",
  "field-multiple",
  "replaced",
  "form-tree",
  "children",
  "locked-multi",
  "siblings",
  "search",
];
const treeStops = [
  "report",
  "fruits",
  "closed",
  "outer",
  "remote",
  "anim-selected",
  "nested-host",
  "inner-a",
  "inbox",
  "work",
  "r-leaf",
  "form-red",
  "child-open",
  "lm-a",
  "s-a",
  "t-toggle",
];

for (const [hydration, providers, component, selector] of treeHydrations) {
  const tree = await render(component, selector, [], providers);

  assert.deepEqual(tree.errors, [], `${hydration}: no ErrorHandler call`);

  for (const id of treeRoots) {
    assert.equal(attributesOf(tree.html, id).get("role"), "tree", `${hydration} ${id} role`);
  }

  assert.equal(attributesOf(tree.html, "multi").get("aria-multiselectable"), "true");
  assert.equal(attributesOf(tree.html, "files").has("aria-multiselectable"), false);

  const items = [...tree.html.matchAll(/<[a-z]+\b[^>]*role="treeitem"[^>]*>/g)];
  const stops = [];

  for (const [tag] of items) {
    assert.match(tag, /aria-level="\d"/, `${hydration} every item has a level: ${tag}`);
    assert.match(tag, /aria-selected="(?:true|false)"/, `${hydration} every item: ${tag}`);
    assert.match(tag, /tabindex="(?:0|-1)"/, `${hydration} every item has a tabindex: ${tag}`);

    if (tag.includes('tabindex="0"')) {
      stops.push(tag.match(/data-testid="([^"]*)"/)?.[1]);
    }
  }

  const byName = (left, right) => left.localeCompare(right);

  // The remount, order and throwing trees sit in their own `@defer (hydrate on interaction)` blocks, whose content the
  // server renders only with incremental hydration; eager renders its placeholder.
  const expectedStops = [...treeStops];

  if (hydration === "incremental") {
    expectedStops.push("rm-branch", "o-a", "t-a");
  }

  assert.deepEqual(
    stops.sort(byName),
    expectedStops.sort(byName),
    `${hydration}: one stop per root`,
  );

  const levels = { projects: "1", report: "2", "zebra-notes": "3", old: "2", "inner-a": "1" };

  for (const [id, level] of Object.entries(levels)) {
    assert.equal(attributesOf(tree.html, id).get("aria-level"), level, `${hydration} ${id}`);
  }

  for (const [id, expanded] of [
    ["projects", "true"],
    ["drafts", "false"],
    ["archive", "false"],
    ["child-open", "true"],
    ["child-closed", "false"],
    ["child-lazy", "false"],
    ["remote", "false"],
  ]) {
    assert.equal(attributesOf(tree.html, id).get("aria-expanded"), expanded, `${hydration} ${id}`);
  }

  for (const id of ["report", "zebra-desk", "child-open-file", "inner-a"]) {
    assert.equal(attributesOf(tree.html, id).has("aria-expanded"), false, `${hydration} ${id}`);
  }

  for (const id of ["drafts-group", "archive-group", "child-closed-group", "child-lazy-group"]) {
    assert.equal(attributesOf(tree.html, id).get("hidden"), "", `${hydration} ${id} hidden`);
  }

  for (const id of ["projects-group", "child-open-group"]) {
    assert.equal(attributesOf(tree.html, id).has("hidden"), false, `${hydration} ${id} shown`);
  }

  assert.equal(attributesOf(tree.html, "report").get("aria-selected"), "true");
  assert.equal(attributesOf(tree.html, "report").get("data-selected"), "");
  assert.equal(attributesOf(tree.html, "locked-toggle").get("disabled"), "");
  assert.equal(attributesOf(tree.html, "locked-b").get("aria-disabled"), "true");
  assert.equal(attributesOf(tree.html, "field-single").get("aria-required"), "true");
  assert.doesNotMatch(tree.html, /data-testid="child-lazy-file"/, `${hydration}: lazy unrendered`);
  console.log(
    `TR1 ${hydration}: server trees carry roles, levels, selection, branch expansion and hidden Groups, one tab stop per root, also over child-component Groups and a nested tree; zero ErrorHandler calls.`,
  );
}

// AC13: the Autocomplete's server render, with the consumers' eager and incremental hydration
// providers in development mode: every input is a combobox with its generated ID and nothing
// active; an always-mounted inline List is expanded, controlled and holds its rows, none selected;
// a list mounted by the request is absent, as nothing requested it; no ErrorHandler call.
const { AutocompleteServerFixture } = await fixture("autocomplete-server");
const { AutocompleteServerDeferred } = await fixture("autocomplete-deferred");
const autocompleteRenders = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    AutocompleteServerFixture,
    "acceptance-autocomplete-server-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    AutocompleteServerDeferred,
    "acceptance-autocomplete-server-deferred",
  ],
];

for (const [hydration, providers, component, selector] of autocompleteRenders) {
  const page = await render(component, selector, [], providers);

  assert.deepEqual(page.errors, [], `${hydration}: no ErrorHandler call`);

  for (const name of ["server-search-input", "server-palette-input", "server-gated-input"]) {
    const input = attributesOf(page.html, name);

    assert.equal(input.get("role"), "combobox", `${name}: role`);
    assert.equal(input.get("aria-autocomplete"), "list", `${name}: aria-autocomplete`);
    assert.equal(input.get("autocomplete"), "off", `${name}: autocomplete`);
    assert.match(input.get("id"), /^og-autocomplete-input-s\d+$/);
    assert.equal(input.has("aria-activedescendant"), false, `${name}: nothing active`);
  }

  const search = attributesOf(page.html, "server-search-input");
  const gated = attributesOf(page.html, "server-gated-input");
  const palette = attributesOf(page.html, "server-palette-input");
  const list = attributesOf(page.html, "server-palette-list");
  const first = attributesOf(page.html, "server-palette-create");

  assert.equal(search.get("aria-expanded"), "false");
  assert.equal(search.has("aria-controls"), false);
  assert.equal(gated.get("aria-expanded"), "false");
  assert.ok(!page.html.includes('data-testid="server-search-list"'), `${hydration}: no popup`);
  assert.ok(!page.html.includes('data-testid="server-gated-list"'), `${hydration}: no gated List`);
  assert.equal(palette.get("aria-expanded"), "true");
  assert.equal(list.get("role"), "listbox");
  assert.match(list.get("id"), /^og-autocomplete-list-s\d+$/);
  assert.equal(palette.get("aria-controls"), list.get("id"));
  assert.equal(first.get("role"), "option");
  assert.match(first.get("id"), /^og-autocomplete-item-s\d+$/);
  assert.equal(first.get("aria-selected"), "false");
  console.log(
    `AC13 ${hydration}: comboboxes with server IDs and nothing active; the mounted inline List expanded, controlled and unselected; request-mounted lists absent; zero ErrorHandler calls.`,
  );
}

// NV1 NV8: the Navigation menu's server render, with the consumers' eager and incremental hydration
// providers in development mode: the initially open item's Trigger is expanded and controls its
// shown Panel; a closed item's Panel is hidden; no Panel is inert, since only a Panel retained
// through its exit is; each Panel is labelled by its Trigger and each Trigger is a native button;
// the root carries only its authored attributes; no timers or listeners keep the render pending.
const { NavigationMenuServerFixture } = await fixture("navigation-menu-server");
const { NavigationMenuServerDeferred } = await fixture("navigation-menu-deferred");
const navigationMenuRenders = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    NavigationMenuServerFixture,
    "acceptance-navigation-menu-server-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    NavigationMenuServerDeferred,
    "acceptance-navigation-menu-server-deferred",
  ],
];

for (const [hydration, providers, component, selector] of navigationMenuRenders) {
  const menu = await render(component, selector, [], providers);

  assert.deepEqual(menu.errors, [], `${hydration}: no ErrorHandler call`);

  for (const [trigger, panel, open] of [
    ["start-trigger", "start-panel", true],
    ["start-other", "start-other-panel", false],
    ["replay-trigger", "replay-panel", false],
  ]) {
    const button = attributesOf(menu.html, trigger);
    const region = attributesOf(menu.html, panel);

    assert.equal(button.get("type"), "button", `${trigger}: a native button`);
    assert.equal(button.get("aria-expanded"), String(open), `${trigger}: aria-expanded`);
    assert.ok(button.get("id"), `${trigger}: an ID`);
    assert.ok(region.get("id"), `${panel}: an ID`);
    assert.equal(button.get("aria-controls"), region.get("id"), `${trigger} controls ${panel}`);
    assert.equal(
      region.get("aria-labelledby"),
      button.get("id"),
      `${panel} is labelled by its Trigger`,
    );
    assert.equal(region.has("hidden"), !open, `${panel}: hidden ${!open}`);
    assert.equal(region.has("inert"), false, `${panel}: not inert`);
  }

  const ids = ["start-trigger", "start-panel", "start-other", "start-other-panel"].map((testid) =>
    attributesOf(menu.html, testid).get("id"),
  );

  assert.equal(new Set(ids).size, ids.length, `${hydration}: distinct generated IDs`);

  for (const name of attributesOf(menu.html, "start-root").keys()) {
    const angular =
      name.startsWith("_ng") || name === "ngh" || name === "ngb" || name === "jsaction";
    const authored = ["nav", "ognavigationmenu", "aria-label", "data-testid"].includes(
      name.toLowerCase(),
    );

    assert.ok(angular || authored, `${hydration}: the root binds no ${name}`);
  }

  assert.ok(menu.html.includes('data-testid="start-link"'), `${hydration}: Panel children`);
  console.log(
    `NV1 NV8 ${hydration}: the open item expanded with its Panel shown, closed Panels hidden, none inert; Triggers are buttons controlling the Panels that name them; the root binds nothing; zero ErrorHandler calls.`,
  );
}

// CP13 CP19: a standalone colour slider's server HTML carries its colour, gradient stops, value
// and value text; a channel outside its explicit space fails through ErrorHandler on the server.
// The browser fixture renders on the server under both hydration providers without an
// ErrorHandler call, its picker a named group whose Thumbs carry the server's readonly.
const { ServerColorConsumer } = await fixture("color-server");
const { ColorDeferred } = await fixture("color-deferred");
const { ColorFixture } = await fixture("color");
const colorServer = await render(ServerColorConsumer, "server-color-app", []);
const incompatible =
  'ogColorSlider: channel "hue" is not in space "rgb"; use hsb or leave space unset';

assert.equal(colorServer.errors.length, 1, "CP19: one ErrorHandler call");
assert.ok(colorServer.errors[0] instanceof RangeError, "CP19: a RangeError");
assert.equal(colorServer.errors[0].message, incompatible);

const saturation = attributesOf(colorServer.html, "server-saturation");
const saturationThumb = attributesOf(colorServer.html, "server-saturation-thumb");

assert.match(saturation.get("style") ?? "", /--og-color: rgb\(32 96 32\)/);
assert.match(
  saturation.get("style") ?? "",
  /--og-color-slider-stops: rgb\(64 64 64\), rgb\(0 128 0\)/,
);
assert.equal(saturation.get("data-orientation"), "horizontal");
assert.equal(saturationThumb.get("role"), "slider");
assert.equal(saturationThumb.get("aria-valuenow"), "50");
assert.equal(saturationThumb.get("aria-valuemax"), "100");
assert.equal(saturationThumb.get("aria-valuetext"), "50%");

const colorHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    ColorFixture,
    "acceptance-color-fixture",
  ],
  ["incremental", () => [provideClientHydration()], ColorDeferred, "acceptance-color-deferred"],
];

for (const [hydration, providers, component, selector] of colorHydrations) {
  const color = await render(component, selector, [], providers);

  assert.deepEqual(color.errors, [], `${hydration}: no ErrorHandler call`);

  const picker = attributesOf(color.html, "picker");

  assert.equal(picker.get("role"), "group", `${hydration} picker role`);
  assert.equal(picker.get("aria-labelledby"), "picker-label", `${hydration} picker name`);
  assert.equal(picker.get("aria-describedby"), "picker-description", `${hydration}`);
  assert.match(picker.get("style") ?? "", /--og-color: rgb\(31 66 102\)/, hydration);
  assert.equal(
    attributesOf(color.html, "server-hue-thumb").get("aria-readonly"),
    "true",
    `${hydration}: the server renders its readonly rule`,
  );
  assert.equal(attributesOf(color.html, "picker-hue-thumb").has("aria-labelledby"), false);
  assert.equal(
    attributesOf(color.html, "standalone-thumb").get("aria-labelledby"),
    "standalone-label",
  );
  console.log(
    `CP13 ${hydration}: server colour parts carry their colour, stops and value text; a channel outside its space fails on the server; zero ErrorHandler calls in the fixture.`,
  );
}

const { ColorAreaFixture } = await fixture("color-area");
const { ColorAreaDeferred } = await fixture("color-area-deferred");
const colorAreaHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    ColorAreaFixture,
    "acceptance-color-area-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    ColorAreaDeferred,
    "acceptance-color-area-deferred",
  ],
];

for (const [hydration, providers, component, selector] of colorAreaHydrations) {
  const area = await render(component, selector, [], providers);

  assert.deepEqual(area.errors, [], `CP25 ${hydration}: no ErrorHandler call`);

  const root = attributesOf(area.html, "standalone");

  assert.equal(root.get("role"), "group", `CP25 ${hydration}: area role`);
  assert.equal(root.get("aria-labelledby"), "standalone-label", `CP25 ${hydration}: area name`);
  assert.match(root.get("style") ?? "", /--og-color-area-x: 70%/, hydration);
  assert.match(root.get("style") ?? "", /--og-color-area-y: 40%/, hydration);

  for (const [testId, now] of [
    ["standalone-x", "70"],
    ["standalone-y", "40"],
  ]) {
    const slider = attributesOf(area.html, testId);

    assert.equal(slider.get("role"), "slider", `CP25 ${hydration}: ${testId} role`);
    assert.equal(slider.get("tabindex"), "0", `CP25 ${hydration}: ${testId} tab stop`);
    assert.equal(slider.get("aria-valuenow"), now, `CP25 ${hydration}: ${testId} value`);
  }

  assert.equal(
    attributesOf(area.html, "server-x").get("aria-readonly"),
    "true",
    `CP32 ${hydration}: the server renders the area's readonly rule`,
  );
  assert.equal(
    attributesOf(area.html, "server-y").get("aria-readonly"),
    "true",
    `CP32 ${hydration}: the server renders the area's readonly rule on y`,
  );
  assert.equal(attributesOf(area.html, "existing-axis").get("aria-orientation"), "vertical");

  for (const [testId, text] of [
    ["factory-x", "saturation 100 in hsl"],
    ["factory-y", "lightness 50 in hsl"],
  ]) {
    assert.equal(
      attributesOf(area.html, testId).get("aria-valuetext"),
      text,
      `CP28 ${hydration}: ${testId} carries the factory's value text`,
    );
  }

  console.log(
    `CP25 ${hydration}: the area and both axis sliders render on the server with their position and tab stops; the server-only readonly reaches both sliders; a factory's value text renders; zero ErrorHandler calls.`,
  );
}

const { ColorFieldFixture } = await fixture("color-field");
const { ColorFieldDeferred } = await fixture("color-field-deferred");
const colorFieldHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    ColorFieldFixture,
    "acceptance-color-field-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    ColorFieldDeferred,
    "acceptance-color-field-deferred",
  ],
];

for (const [hydration, providers, component, selector] of colorFieldHydrations) {
  const page = await render(component, selector, [], providers);

  assert.deepEqual(page.errors, [], `CP39 ${hydration}: no ErrorHandler call`);

  for (const [testId, value] of [
    ["field-input", "#1f4266ff"],
    ["nullable-input", ""],
    ["alpha-input", "#3366ff80"],
    ["picker-input", "hsl(210 54% 26%)"],
    ["composer-input", "hsl(0 100% 50%)"],
    ["theme-input", ""],
  ]) {
    const input = attributesOf(page.html, testId);

    assert.equal(input.get("type"), "text", `CP39 ${hydration}: ${testId} type`);
    assert.equal(input.get("value"), value, `CP39 ${hydration}: ${testId} text`);
    assert.equal(input.has("aria-invalid"), false, `CP39 ${hydration}: ${testId} valid`);
  }

  const field = attributesOf(page.html, "field-input");

  assert.match(field.get("id") ?? "", /^og-color-field-input-/, `CP39 ${hydration}: generated ID`);
  assert.equal(field.get("aria-required"), "true", `CP39 ${hydration}: required`);
  assert.equal(field.get("aria-describedby"), "field-description", `CP39 ${hydration}`);
  assert.equal(attributesOf(page.html, "composer-input").get("id"), "composer-input");

  for (const [testId, checked, tabIndex, color] of [
    ["swatch-rose", "false", "-1", "rgb(225 29 72)"],
    ["swatch-red", "true", "0", "rgb(255 0 0)"],
    ["swatch-pure", "false", "-1", "rgb(255 0 0)"],
    ["swatch-blue", "false", "-1", "rgb(37 99 235)"],
    ["picker-rose", "false", "0", "rgb(225 29 72)"],
    ["theme-rose", "false", "0", "rgb(225 29 72)"],
    ["theme-blue", "false", "-1", "rgb(37 99 235)"],
  ]) {
    const swatch = attributesOf(page.html, testId);

    assert.equal(swatch.get("role"), "radio", `CP51 ${hydration}: ${testId} role`);
    assert.equal(swatch.get("aria-checked"), checked, `CP51 ${hydration}: ${testId} checked`);
    assert.equal(swatch.get("tabindex"), tabIndex, `CP51 ${hydration}: ${testId} tab stop`);
    assert.match(swatch.get("style") ?? "", new RegExp(`--og-color: ${RegExp.escape(color)}`));
  }

  assert.equal(attributesOf(page.html, "swatch-grey").has("disabled"), true, "CP51: Grey");

  for (const [testId, color] of [
    ["preview-field", "rgb(31 66 102)"],
    ["preview-null", "initial"],
    ["theme-preview", "initial"],
  ]) {
    const preview = attributesOf(page.html, testId);

    assert.equal(preview.get("role"), "img", `CP51 ${hydration}: ${testId} role`);
    assert.match(preview.get("style") ?? "", new RegExp(`--og-color: ${RegExp.escape(color)}`));
  }

  for (const [testId, slider, text, stops] of [
    ["theme-hue", "theme-hue-slider", "0°", /--og-color-slider-stops: hsl\(0 100% 50%\), /],
    [
      "theme-brightness",
      "theme-brightness-slider",
      "0%",
      /--og-color-slider-stops: rgb\(0 0 0\), rgb\(255 255 255\)/,
    ],
  ]) {
    const thumb = attributesOf(page.html, testId);

    assert.equal(thumb.get("role"), "slider", `CP62 ${hydration}: ${testId} role`);
    assert.equal(thumb.get("aria-valuenow"), "0", `CP62 ${hydration}: ${testId} value`);
    assert.equal(thumb.get("aria-valuetext"), text, `CP62 ${hydration}: ${testId} value text`);
    assert.match(attributesOf(page.html, slider).get("style") ?? "", stops, `CP62 ${hydration}`);
  }

  console.log(
    `CP39, CP51, CP62 ${hydration}: field Inputs render their text in their format, their IDs and Field ARIA; swatches their check, tab stop and colour; previews their colour or initial; the theme's sliders their value and gradient; zero ErrorHandler calls.`,
  );
}

// SR1: with the consumers' eager and incremental hydration providers, in development mode, where
// Angular checks for NG0100: every panel's size, ID and collapse marks, every paired Handle's
// separator semantics from its sibling panels, the unpaired Handle's tabindex and each root's
// orientation are in the server HTML of the default layout, the nested root included.
const { provideRouter } = await load("@angular/router");
const { SplitterDeferred } = await fixture("splitter-deferred");
const { SplitterFixture } = await fixture("splitter");
const splitterHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    SplitterFixture,
    "acceptance-splitter-fixture",
  ],
  [
    "incremental",
    () => [provideClientHydration()],
    SplitterDeferred,
    "acceptance-splitter-deferred",
  ],
];

for (const [hydration, providers, component, selector] of splitterHydrations) {
  const splitter = await render(component, selector, [provideRouter([])], providers);

  assert.deepEqual(splitter.errors, [], `${hydration}: no ErrorHandler call`);

  const workspace = attributesOf(splitter.html, "workspace");
  const sidebar = attributesOf(splitter.html, "sidebar");
  const content = attributesOf(splitter.html, "content");
  const outer = attributesOf(splitter.html, "outer");
  const inner = attributesOf(splitter.html, "inner");
  const terminal = attributesOf(splitter.html, "terminal");

  assert.equal(workspace.get("data-orientation"), "horizontal", `${hydration} workspace`);
  assert.equal(content.get("data-orientation"), "vertical", `${hydration} nested root`);
  assert.equal(sidebar.get("style"), "--og-splitter-size: 25;", `${hydration} sidebar size`);
  assert.equal(content.get("style"), "--og-splitter-size: 75;", `${hydration} content size`);
  assert.equal(sidebar.has("data-collapsed"), false, `${hydration} sidebar open`);
  assert.equal(sidebar.has("inert"), false, `${hydration} sidebar operable`);

  for (const { name, handle, primary, now, min, max, orientation } of [
    {
      name: "outer",
      handle: outer,
      primary: sidebar,
      now: "25",
      min: "0",
      max: "40",
      orientation: "vertical",
    },
    {
      name: "inner",
      handle: inner,
      primary: terminal,
      now: "30",
      min: "0",
      max: "60",
      orientation: "horizontal",
    },
  ]) {
    assert.equal(handle.get("role"), "separator", `${hydration} ${name} role`);
    assert.equal(handle.get("tabindex"), "0", `${hydration} ${name} tab stop`);
    assert.equal(handle.get("aria-orientation"), orientation, `${hydration} ${name} orientation`);
    assert.equal(handle.get("aria-valuenow"), now, `${hydration} ${name} now`);
    assert.equal(handle.get("aria-valuemin"), min, `${hydration} ${name} min`);
    assert.equal(handle.get("aria-valuemax"), max, `${hydration} ${name} max`);
    assert.ok(primary.get("id"), `${hydration} ${name} primary id`);
    assert.equal(handle.get("aria-controls"), primary.get("id"), `${hydration} ${name} controls`);
  }

  assert.equal(
    attributesOf(splitter.html, "late-handle").get("tabindex"),
    "-1",
    `${hydration} unpaired`,
  );
  console.log(
    `SR1 ${hydration}: server panels carry sizes, IDs and collapse marks, paired Handles their separator semantics and the unpaired one tabindex -1, roots their orientation, the nested root included; zero ErrorHandler calls.`,
  );
}

// DN9: with the consumers' eager and incremental hydration providers, in development mode, where
// Angular checks for NG0100: the Instructions' text and generated ID, each Grip's aria-describedby
// naming them or keeping an authored one, an empty Status and the disabled Move buttons at the
// ends are in the server HTML.
const { ReorderDeferred } = await fixture("reorder-deferred");
const { ReorderFixture } = await fixture("reorder");
const reorderHydrations = [
  [
    "eager",
    () => [provideClientHydration(withNoIncrementalHydration(), withEventReplay())],
    ReorderFixture,
    "acceptance-reorder-fixture",
  ],
  ["incremental", () => [provideClientHydration()], ReorderDeferred, "acceptance-reorder-deferred"],
];

/** The text of the element whose `data-testid` is `testid`, from serialized HTML. */
function textOf(html, testid) {
  return html.match(new RegExp(`data-testid="${testid}"[^>]*>([^<]*)<`))?.[1];
}

for (const [hydration, providers, component, selector] of reorderHydrations) {
  const reorder = await render(component, selector, [provideRouter([])], providers);

  assert.deepEqual(reorder.errors, [], `${hydration}: no ErrorHandler call`);

  const instructions = attributesOf(reorder.html, "tickets-instructions");
  const id = instructions.get("id");

  assert.match(id, /^og-reorder-instructions-s\d+$/, `${hydration} instructions id`);
  assert.equal(
    textOf(reorder.html, "tickets-instructions"),
    "Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.",
    `${hydration} instructions text`,
  );

  for (const grip of ["billing-grip", "support-grip", "sales-grip", "legal-grip"]) {
    assert.equal(
      attributesOf(reorder.html, grip).get("aria-describedby"),
      id,
      `${hydration} ${grip}`,
    );
  }

  assert.equal(
    attributesOf(reorder.html, "form-a-grip").get("aria-describedby"),
    "form-help",
    `${hydration} authored describedby`,
  );

  for (const status of ["tickets-status", "form-status"]) {
    assert.equal(
      attributesOf(reorder.html, status).get("role"),
      "status",
      `${hydration} ${status}`,
    );
    assert.equal(textOf(reorder.html, status), "", `${hydration} ${status} empty`);
  }

  for (const edge of ["billing-up", "legal-down", "form-a-up"]) {
    assert.equal(
      attributesOf(reorder.html, edge).get("aria-disabled"),
      "true",
      `${hydration} ${edge}`,
    );
  }

  assert.equal(attributesOf(reorder.html, "billing-down").has("aria-disabled"), false);
  assert.equal(attributesOf(reorder.html, "row-billing").has("data-grabbed"), false);
  console.log(
    `DN9 ${hydration}: server Instructions carry their text and ID, Grips name them or keep an authored description, Status renders empty and end Move buttons disabled; zero ErrorHandler calls.`,
  );
}

// PW1: the server always renders the password hidden, whatever the Options or an authored `type`
// say: `type="password"`, `aria-pressed="false"`, no `data-visible`, and State `visible()` false.
{
  const { PasswordFieldServer } = await fixture("password-field-server");
  const { html, errors } = await render(PasswordFieldServer, "password-field-server", []);

  assert.deepEqual(errors, [], "PW1: the server render reports no error");

  for (const input of ["model-input", "composer-input", "authored-text", "authored-number-input"]) {
    const [tag] = html.match(new RegExp(`<input[^>]*data-testid="${input}"[^>]*>`)) ?? [];

    assert.ok(tag, `PW1 ${input} is rendered`);
    // The raw tag: a parsed one keeps only the first of two `type` attributes.
    assert.deepEqual(tag.match(/\stype="[^"]*"/g), [' type="password"'], `PW1 ${input} type`);

    const attributes = attributesOf(html, input);

    assert.equal(attributes.get("spellcheck"), "false", `PW1 ${input} spellcheck`);
    assert.equal(attributes.get("autocapitalize"), "off", `PW1 ${input} autocapitalize`);
    assert.equal(attributes.get("autocorrect"), "off", `PW1 ${input} autocorrect`);
    assert.match(attributes.get("id"), /^og-password-field-input-s\d+$/, `PW1 ${input} ID`);
  }

  for (const name of ["model", "composer"]) {
    const toggle = attributesOf(html, `${name}-toggle`);

    assert.equal(toggle.get("aria-pressed"), "false", `PW1 ${name} unpressed on the server`);
    assert.equal(toggle.get("type"), "button", `PW1 ${name} Toggle type`);
    assert.equal(
      toggle.get("aria-controls"),
      attributesOf(html, `${name}-input`).get("id"),
      `PW1 ${name} Toggle controls its Input`,
    );
  }

  assert.doesNotMatch(html, /data-visible/, "PW1: no visible marker on the server");
  assert.equal(textOf(html, "model-state"), "false", "PW1: State visible() is false on the server");
  console.log("PW1: the server renders every password hidden; zero ErrorHandler calls.");
}
