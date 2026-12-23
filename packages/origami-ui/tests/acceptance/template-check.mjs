// One Angular template case of type-checks.mjs, compiled in a worker thread.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parentPort } from "node:worker_threads";
import ts from "typescript";
import { performCompilation } from "@angular/compiler-cli";
import { serve } from "../../../../tools/test-compiler/pool.mjs";

async function checkTemplate({ directory, options, variant, family }) {
  const templateFile = path.join(directory, `${variant.name}.ts`);
  const source = `
import { Component, signal } from "@angular/core";
${family.imports}
@Component({ selector: "strict-mode-proof", imports: [${family.directives}], template: \`${variant.template}\` })
export class StrictModeProof {${family.members}
}
`;
  // A composer's own declaration error points into the family's imports, not the template.
  let region = variant.template;

  if (variant.expected?.inImports) {
    region = family.imports;
  }

  const regionStart = source.indexOf(region);

  await writeFile(templateFile, source);

  const compiled = performCompilation({
    rootNames: [templateFile],
    options: {
      ...options,
      noEmit: false,
      outDir: path.join(directory, "emit", variant.name),
      strictTemplates: true,
      strictInjectionParameters: true,
      strictInputAccessModifiers: true,
      compilationMode: "full",
    },
  });
  const errors = compiled.diagnostics.filter(
    (item) => item.category === ts.DiagnosticCategory.Error,
  );
  const diagnostics = [];

  for (const error of errors) {
    let span = null;

    if (error.file && typeof error.start === "number" && typeof error.length === "number") {
      span = {
        fileName: error.file.fileName,
        start: error.start,
        text: error.file.text.slice(error.start, error.start + error.length),
      };
    }

    diagnostics.push({
      code: error.code,
      message: ts.flattenDiagnosticMessageText(error.messageText, "\n"),
      span,
    });
  }

  if (variant.expected) {
    assert.equal(diagnostics.length, 1, `${variant.name}: exactly one intended diagnostic`);

    const [actual] = diagnostics;

    assert.equal(actual.code, variant.expected.code, `${variant.name}: ${actual.message}`);
    assert.match(actual.message, variant.expected.message);
    assert.ok(actual.span, `${variant.name}: diagnostic has a source location`);
    assert.equal(actual.span.fileName, templateFile);
    assert.equal(actual.span.text, variant.expected.span);
    assert.ok(
      actual.span.start >= regionStart && actual.span.start < regionStart + region.length,
      `${variant.name}: diagnostic must point into the intended template or composer`,
    );
  } else {
    assert.deepEqual(diagnostics, [], `${variant.name}: valid control must compile`);
  }

  return { name: variant.name, negative: Boolean(variant.expected), diagnostics };
}

serve(parentPort, checkTemplate);
