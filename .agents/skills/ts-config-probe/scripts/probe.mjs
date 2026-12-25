import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";

const [snippet, ...configs] = process.argv.slice(2);
if (!configs.length || !/\.(?:[cm]?ts|tsx)$/.test(snippet)) {
  throw new Error("Usage: node probe.mjs snippet.ts tsconfig.json [more configs...]");
}

const text = readFileSync(snippet, "utf8");
const labels = new Map();
const seen = new Set();

for (const [line, source] of text.split(/\r?\n/).entries()) {
  const match = /^\s*\/\*([\w.-]+)\*\/\s*\S/.exec(source);
  if (!match) {
    continue;
  }

  const label = match[1];
  if (seen.has(label)) {
    throw new Error(`Duplicate label ${label}`);
  }
  seen.add(label);
  labels.set(line, label);
}

if (!labels.size || /@ts-(ignore|expect-error|nocheck)\b/.test(text)) {
  throw new Error("Use labelled one-line cases without diagnostic suppression");
}

for (const config of configs) {
  const path = resolve(config);
  const ts = createRequire(path)("typescript");
  const file = resolve(dirname(path), basename(snippet));
  if (ts.sys.fileExists(file)) {
    throw new Error(`Use a snippet name distinct from ${file}`);
  }

  const parsed = ts.getParsedCommandLineOfConfigFile(
    path,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: fail,
    },
  );
  for (const error of parsed.errors) {
    fail(error);
  }

  function fail(error) {
    const message = ts.flattenDiagnosticMessageText(error.messageText, "\n");
    throw new Error(`${config} ${error.file?.fileName ?? ""} TS${error.code} ${message}`);
  }

  for (const exactOptionalPropertyTypes of [false, true]) {
    const options = { ...parsed.options, exactOptionalPropertyTypes, noCheck: false, noEmit: true };
    const host = ts.createCompilerHost(options);
    const canonical = (name) => host.getCanonicalFileName(resolve(name).replaceAll("\\", "/"));
    const target = canonical(file);
    const { getSourceFile, fileExists } = host;
    let input;

    host.fileExists = (name) => canonical(name) === target || fileExists(name);
    host.getSourceFile = (name, version, ...args) => {
      if (canonical(name) !== target) {
        return getSourceFile(name, version, ...args);
      }
      input = ts.createSourceFile(name, text, version, true);
      return input;
    };

    const program = ts.createProgram([file], options, host);
    if (!input || program.getSourceFile(file) !== input) {
      throw new Error(`TypeScript did not load ${file} from memory`);
    }

    const errors = new Map();
    for (const error of ts.getPreEmitDiagnostics(program)) {
      if (error.file !== input || error.start === undefined) {
        fail(error);
      }
      const { line, character } = input.getLineAndCharacterOfPosition(error.start);
      if (!labels.has(line)) {
        fail(error);
      }
      const span = text.slice(error.start, error.start + error.length);
      const issues = errors.get(line) ?? [];
      issues.push(`TS${error.code}@${character + 1} ${JSON.stringify(span)}`);
      errors.set(line, issues);
    }

    console.log(
      `TypeScript ${ts.version}  ${config}  exactOptionalPropertyTypes=${exactOptionalPropertyTypes}`,
    );
    for (const [line, label] of labels) {
      console.log(label, errors.get(line)?.join(" | ") ?? "OK");
    }
  }
}
