// TypeScript, except that programs share the SourceFiles of installed declaration files (the DOM
// library, Angular, RxJS). Parsing and binding those again for each fixture's program was most of
// the generation tests' time. Everything a test writes is parsed afresh, and hosts, programs,
// checkers and module resolution are untouched. register.mjs adds the named exports.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { usesStockCompiler } from "./stock.mjs";

const real = new URL(import.meta.url).searchParams.get("real");
const ts = createRequire(import.meta.url)(fileURLToPath(real));
const sources = new Map();
// What the program being created shares SourceFiles by; undefined outside createProgram.
let sharing;

// A program writes its host's canonical path onto each SourceFile, so programs share one only when
// that path is the same. The options are the ones TypeScript's own DocumentRegistry separates
// shared SourceFiles by: they affect parsing or binding.
function sharingOf(options, host) {
  const settings = ts.sourceFileAffectingCompilerOptions.map((option) =>
    ts.getCompilerOptionValue(options, option),
  );

  function pathOf(fileName) {
    return ts.toPath(fileName, host.getCurrentDirectory(), host.getCanonicalFileName);
  }

  return { settings, pathOf };
}

function createSourceFile(fileName, text, language, ...rest) {
  // pnpm's store holds only installed packages; fixtures write theirs under their own directory.
  const isInstalled = fileName.includes("/node_modules/.pnpm/") && fileName.endsWith(".d.ts");

  if (sharing === undefined || usesStockCompiler() || !isInstalled) {
    return ts.createSourceFile(fileName, text, language, ...rest);
  }

  const { settings, pathOf } = sharing;
  const key = JSON.stringify([fileName, pathOf(fileName), settings, language, rest]);
  const known = sources.get(key);

  if (known?.text === text) {
    return known;
  }

  const source = ts.createSourceFile(fileName, text, language, ...rest);

  sources.set(key, source);

  return source;
}

// TypeScript's host calls its own createSourceFile, so this getSourceFile restates it: the same
// read, error report and empty file after a failed read.
function createCompilerHost(options, setParentNodes) {
  const host = ts.createCompilerHost(options, setParentNodes);

  host.getSourceFile = (fileName, language, onError) => {
    let text;

    try {
      text = host.readFile(fileName);
    } catch (error) {
      onError?.(error.message);
      text = "";
    }

    if (text === undefined) {
      return undefined;
    }

    return createSourceFile(fileName, text, language, setParentNodes);
  };

  return host;
}

/** Both of TypeScript's signatures: an options object, or root names, options and a host. */
function createProgram(first, options, host, ...rest) {
  if (usesStockCompiler()) {
    return ts.createProgram(first, options, host, ...rest);
  }

  let input = first;

  if (Array.isArray(first)) {
    const [oldProgram, configFileParsingDiagnostics] = rest;

    input = { rootNames: first, options, host, oldProgram, configFileParsingDiagnostics };
  }

  const ownHost = input.host ?? createCompilerHost(input.options);
  const outer = sharing;

  // A referenced project's program writes its source's path onto the declaration it reads instead.
  // An old program's module resolutions are reused for the files it shares with the new one, even
  // after a package's exports changed.
  if (input.projectReferences?.length > 0 || input.oldProgram !== undefined) {
    sharing = undefined;
  } else {
    sharing = sharingOf(input.options, ownHost);
  }

  try {
    return ts.createProgram({ ...input, host: ownHost });
  } finally {
    sharing = outer;
  }
}

export default { ...ts, createSourceFile, createCompilerHost, createProgram };
