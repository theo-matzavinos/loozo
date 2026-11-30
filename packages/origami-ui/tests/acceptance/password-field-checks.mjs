import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { performCompilation, readConfiguration } from "@angular/compiler-cli";

// PW1 in Node: the password field's server render, through a real AOT compilation of the
// consumer's `password-field-server` fixture and the official `renderApplication`, with the
// consumer's own installed Angular and package. The server always renders the password hidden:
// `type="password"` whatever the Options or an authored `type` say, `aria-pressed="false"`, no
// `data-visible`, and State `visible()` false.
const sourceRoot = path.resolve(".scratch/consumer/src");
const outDir = path.resolve(".scratch/consumer/.runtime/acceptance-password-field");
const configuration = readConfiguration(path.resolve(".scratch/consumer/tsconfig.app.json"));

await rm(outDir, { recursive: true, force: true });

const compiled = performCompilation({
  rootNames: [path.join(sourceRoot, "fixtures", "password-field-server.ts")],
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

assert.deepEqual(compileErrors, [], "the password field server fixture compiles with strict AOT");

// Emitted modules resolve Angular and the package from .scratch/consumer/node_modules; load the
// same consumer copies here.
const consumer = createRequire(path.resolve(".scratch/consumer/package.json"));

async function load(specifier) {
  return import(pathToFileURL(consumer.resolve(specifier)).href);
}

await load("@angular/compiler");

const { ErrorHandler } = await load("@angular/core");
const { bootstrapApplication } = await load("@angular/platform-browser");
const { renderApplication, provideServerRendering } = await load("@angular/platform-server");
const { PasswordFieldServer } = await import(
  pathToFileURL(path.join(outDir, "fixtures", "password-field-server.js")).href
);

const errors = [];
const html = await renderApplication(
  (context) =>
    bootstrapApplication(
      PasswordFieldServer,
      {
        providers: [
          provideServerRendering(),
          { provide: ErrorHandler, useValue: { handleError: (error) => errors.push(error) } },
        ],
      },
      context,
    ),
  {
    document: "<password-field-server></password-field-server>",
    url: "http://localhost/",
    allowedHosts: ["localhost"],
  },
);

assert.deepEqual(errors, [], "the server render reports no error");

/** The server tag of the element marked `data-server="name"`. */
function tag(name) {
  const match = new RegExp(`<[a-z]+[^>]*data-server="${name}"[^>]*>`).exec(html);

  assert.ok(match, `${name} is rendered`);

  return match[0];
}

let checked = 0;

for (const input of ["model-input", "composer-input", "authored-text", "authored-number-input"]) {
  const rendered = tag(input);
  const types = rendered.match(/\stype="[^"]*"/g) ?? [];

  assert.deepEqual(types, [' type="password"'], `${input} renders only type="password"`);
  assert.match(rendered, /\sspellcheck="false"/, `${input} spellcheck`);
  assert.match(rendered, /\sautocapitalize="off"/, `${input} autocapitalize`);
  assert.match(rendered, /\sautocorrect="off"/, `${input} autocorrect`);
  assert.match(rendered, /\sid="og-password-field-input-s\d+"/, `${input} generated server ID`);
  checked++;
}

for (const toggle of ["model-toggle", "composer-toggle"]) {
  const rendered = tag(toggle);

  assert.match(rendered, /\saria-pressed="false"/, `${toggle} unpressed on the server`);
  assert.match(rendered, /\stype="button"/, `${toggle} type`);
  assert.match(rendered, /\saria-controls="og-password-field-input-s\d+"/, `${toggle} controls`);
  checked++;
}

assert.doesNotMatch(html, /data-visible/, "no visible marker on the server");
assert.match(
  html,
  /data-server="model-state"[^>]*>false</,
  "State visible() is false on the server",
);
checked += 2;

console.log(`password field Node checks passed (${checked} checks)`);
