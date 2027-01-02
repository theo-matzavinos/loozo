import ts from "typescript";
import { readFile, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePath, type Segment } from "../../_core/src/path.js";
import {
  auditPath,
  contains,
  metadata,
  walk,
  workspacePaths,
  markers,
  ownedOrRetired,
  colocatedFiles,
} from "./files.js";
import { overlayDirectory, overlayHost } from "./overlay.js";
import type { CompilerState } from "./compiler.js";
import { synchronize, transparent, type AutoDefineRoutes } from "./filesystem.js";

export interface Declaration {
  file: string;
  id: string;
  source: ts.SourceFile;
  rawText: string;
  // URL facts and router steps (one argument each), flattened from the chain.
  config: Map<string, ts.Expression>;
  // defineRoute(path, facts), the chain's innermost call.
  root: ts.CallExpression;
  // Every chained step, in source order.
  steps: readonly RouteStep[];
  // Absent for the router's own factory.
  extension?: RouteExtension;
  path: string;
  segments: readonly Segment[];
  // The effective segments; in a named outlet, the segments inside the outlet group.
  effective: readonly Segment[];
  // The declaration's own `outlet` fact.
  outlet?: string;
  // In a named outlet: the branch root's outlet and the primary segments it hangs below.
  branch?: Branch;
  parent?: Declaration;
  // The parent's default import, rewritten in place by both copies.
  parentImport?: ts.ImportDeclaration;
  target?: Declaration;
  children: Declaration[];
  page?: string;
  retained: boolean;
  full: boolean;
  // An empty leaf at a named branch's anchor: prefix-matched, its canMatch adapters gated.
  anchorLeaf: boolean;
  // A sibling pathless group: an empty-path route with retained children and an empty-path
  // sibling. It ends no URL itself; its descendants' claims decide which URLs reach it.
  group: boolean;
  // A group holding a catchall claim, emitted after its table's other records.
  fallback: boolean;
}

export interface Branch {
  readonly outlet: string;
  readonly anchor: readonly Segment[];
}

export interface RouteStep {
  readonly name: string;
  readonly call: ts.CallExpression;
  // Source order; exactly one for router steps.
  readonly args: readonly ts.Expression[];
  readonly contributed: boolean;
  // Always false for router steps.
  readonly serverOnly: boolean;
}

export interface ManifestStep {
  readonly name: string;
  readonly serverOnly: boolean;
  readonly arity: { readonly min: number; readonly max: number | null };
}

export interface RouteExtension {
  // The bare package root as imported.
  readonly specifier: string;
  // The physical .d.ts entry the import resolves to.
  readonly entry: string;
  // The full manifest, in order.
  readonly steps: readonly ManifestStep[];
}

export interface Sources {
  configFile: string;
  parsed: ts.ParsedCommandLine;
  roots: string[];
  output: string;
  encountered: string[];
  declarations: Declaration[];
  // The discovery program that produced every declaration's SourceFile; copies read its
  // checker's symbols, never another program's.
  program: ts.Program;
  factoryEntry: string;
  // The router's physical `/_core` types entry, which declares RouteFactory.
  coreEntry: string;
  authored: ReadonlyMap<string, string>;
  filesystem: boolean;
  // Launch mode: generation adds Launch's server aggregate and copy data.
  launch: boolean;
}

/**
 * The declarations through which URLs reach a group: its retained descendants in its own outlet
 * group, other groups excluded, in tree order. Named branch roots and their members sit in
 * another outlet group, and redirect sources in the root table, so neither is reached through it.
 */
export function groupClaims(group: Declaration): Declaration[] {
  const claims: Declaration[] = [];

  function visit(declaration: Declaration): void {
    if (!declaration.retained || declaration.outlet !== undefined) {
      return;
    }

    if (!declaration.group) {
      claims.push(declaration);
    }

    for (const child of declaration.children) {
      visit(child);
    }
  }

  for (const child of group.children) {
    visit(child);
  }

  return claims;
}

export function fail(node: ts.Node, message: string): never {
  const source = node.getSourceFile();

  failAt(source, node.getStart(source), message);
}

export function failAt(source: ts.SourceFile, at: number, message: string): never {
  const position = source.getLineAndCharacterOfPosition(at);

  // Native, like the generator's other file diagnostics; TypeScript's fileName uses "/" everywhere.
  const file = resolve(source.fileName);

  throw new Error(`${file}:${position.line + 1}:${position.character + 1}: ${message}`);
}

export function properties(node: ts.Expression, label: string): Map<string, ts.Expression> {
  if (!ts.isObjectLiteralExpression(node)) {
    fail(node, `${label} must be an inline object`);
  }

  const result = new Map<string, ts.Expression>();

  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) {
      fail(property, `${label} requires explicit unique keys; no spreads/accessors`);
    }

    const name = property.name;

    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) {
      fail(name, `${label} requires noncomputed keys`);
    }

    if (result.has(name.text)) {
      fail(property, `Duplicate ${label} key: ${name.text}`);
    }

    let value: ts.Expression;

    if (ts.isPropertyAssignment(property)) {
      value = property.initializer;
    } else {
      value = property.name;
    }

    result.set(name.text, value);
  }

  return result;
}

interface ModuleResolution {
  options: ts.CompilerOptions;
  host?: ts.ModuleResolutionHost;
}

export function resolveModule(
  name: string,
  source: string,
  { options, host = ts.sys }: ModuleResolution,
): string | undefined {
  const resolved = ts.resolveModuleName(name, source, options, host).resolvedModule
    ?.resolvedFileName;

  // TypeScript separates resolved paths with "/" on every host; callers compare native paths.
  if (resolved === undefined) {
    return undefined;
  }

  return resolve(resolved);
}

export function namedImport(
  source: ts.SourceFile,
  name: ts.Expression,
  imported: string,
): ts.ImportDeclaration | undefined {
  if (!ts.isIdentifier(name)) {
    return undefined;
  }

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) {
      continue;
    }

    const bindings = statement.importClause?.namedBindings;

    if (!bindings || !ts.isNamedImports(bindings)) {
      continue;
    }

    for (const binding of bindings.elements) {
      if (
        !binding.isTypeOnly &&
        binding.name.text === name.text &&
        (binding.propertyName?.text ?? binding.name.text) === imported
      ) {
        return statement;
      }
    }
  }

  return undefined;
}

async function installedAngular(source: string): Promise<string> {
  let directory = dirname(source);

  while (true) {
    const packageFile = resolve(directory, "node_modules/@angular/core/package.json");
    const info = await metadata(packageFile);

    if (info) {
      const bytes = await readFile(packageFile, "utf8");
      const json: unknown = JSON.parse(bytes);
      const exports =
        typeof json === "object" && json !== null && "exports" in json ? json.exports : undefined;
      const entry =
        typeof exports === "object" && exports !== null && "." in exports
          ? exports["."]
          : undefined;

      if (
        typeof entry !== "object" ||
        entry === null ||
        !("types" in entry) ||
        typeof entry.types !== "string"
      ) {
        throw new Error(`Installed Angular has no types entry: ${packageFile}`);
      }

      return realpath(resolve(dirname(packageFile), entry.types));
    }

    const parent = dirname(directory);

    if (parent === directory) {
      throw new Error(`Cannot find consumer-installed @angular/core for ${source}`);
    }

    directory = parent;
  }
}

function moduleText(statement: ts.ImportDeclaration): string {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) {
    fail(statement, "Import module must be a string literal");
  }

  return statement.moduleSpecifier.text;
}

async function importEntry(
  statement: ts.ImportDeclaration,
  options: ts.CompilerOptions,
  host: ts.ModuleResolutionHost = ts.sys,
): Promise<string | undefined> {
  const actual = resolveModule(moduleText(statement), statement.getSourceFile().fileName, {
    options,
    host,
  });

  if (!actual) {
    return undefined;
  }

  return realpath(actual);
}

function isDefault(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) {
    return false;
  }

  return (
    ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) ===
    true
  );
}

async function component(
  source: ts.SourceFile,
  node: ts.ClassDeclaration,
  options: ts.CompilerOptions,
): Promise<void> {
  let found = false;

  for (const decorator of ts.getDecorators(node) ?? []) {
    if (!ts.isCallExpression(decorator.expression)) {
      continue;
    }

    const call = decorator.expression;
    const imported = namedImport(source, call.expression, "Component");

    if (!imported) {
      continue;
    }

    const expected = await installedAngular(source.fileName);

    const entry = await importEntry(imported, options);

    if (entry !== expected) {
      fail(decorator, "Component decorator is not from consumer-installed @angular/core");
    }

    if (found || call.arguments.length !== 1 || !ts.isObjectLiteralExpression(call.arguments[0])) {
      fail(decorator, "Component requires one inline metadata object");
    }

    found = true;

    let proven = true;
    let explicit = false;

    for (const property of call.arguments[0].properties) {
      if (ts.isSpreadAssignment(property) || ts.isComputedPropertyName(property.name!)) {
        proven = false;

        continue;
      }

      const name = property.name;

      if (
        name &&
        (ts.isIdentifier(name) || ts.isStringLiteral(name)) &&
        name.text === "standalone"
      ) {
        if (explicit) {
          fail(property, "Duplicate standalone property");
        }

        explicit = true;
        proven =
          ts.isPropertyAssignment(property) &&
          property.initializer.kind === ts.SyntaxKind.TrueKeyword;

        if (!proven) {
          fail(property, "Component standalone must be final literal true or safely omitted");
        }
      }
    }

    if (!proven) {
      fail(decorator, "Component metadata cannot prove standalone after opaque override");
    }
  }

  if (!found) {
    fail(node, "Default class must have a genuine Angular Component decorator");
  }
}

const factsKeys = new Set(["parent", "params", "search", "fragments", "outlet"]);
// The runtime's outlet name rule (route.ts).
const outletName = /^[A-Za-z][A-Za-z0-9_-]*$/;
export const routerSteps: ReadonlySet<string> = new Set([
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "resolve",
  "title",
  "providers",
  "data",
  "runGuardsAndResolvers",
  "errorComponent",
  "onInvalidParams",
  "redirect",
]);
// Any of these steps rules a redirect out.
const redirectBlockers = new Set([
  "canMatch",
  "canActivate",
  "canActivateChild",
  "canDeactivate",
  "onInvalidParams",
  "errorComponent",
]);
const reservedStepNames = new Set([
  ...routerSteps,
  "path",
  "then",
  "__params",
  "__search",
  "__data",
  "__title",
  "__outlet",
  "__contribution",
  ...Object.getOwnPropertyNames(Object.prototype),
]);

function unwrapped(node: ts.Expression): boolean {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isElementAccessExpression(node)
  );
}

/**
 * Peels a default-exported `defineRoute(path, facts).step(…)…` chain into its root call
 * and its step calls, in source order.
 */
export function routeChain(expression: ts.Expression): {
  root: ts.CallExpression;
  calls: ts.CallExpression[];
} {
  const calls: ts.CallExpression[] = [];
  let current = expression;

  if (!ts.isCallExpression(current) && !unwrapped(current)) {
    fail(current, "Default export must be a defineRoute(...) chain or Component class");
  }

  while (true) {
    if (!ts.isCallExpression(current) || current.questionDotToken) {
      if (
        calls.length > 0 &&
        (ts.isIdentifier(current) || ts.isPropertyAccessExpression(current))
      ) {
        // ns.defineRoute(…): the innermost "step" is a factory call through a namespace.
        fail(
          calls[0],
          "Factory must be a genuine named value import of defineRoute, not a local wrapper/alias",
        );
      }

      fail(current, "Route chain must be plain calls: defineRoute(path, facts).step(…)…");
    }

    const callee = current.expression;

    if (ts.isIdentifier(callee)) {
      return { root: current, calls };
    }

    if (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken) {
      fail(callee, "Route chain must be plain calls: defineRoute(path, facts).step(…)…");
    }

    calls.unshift(current);
    current = callee.expression;
  }
}

function stepName(call: ts.CallExpression): ts.MemberName {
  return (call.expression as ts.PropertyAccessExpression).name;
}

export function unalias(
  checker: ts.TypeChecker,
  symbol: ts.Symbol | undefined,
): ts.Symbol | undefined {
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
    return checker.getAliasedSymbol(symbol);
  }

  return symbol;
}

/**
 * The factory declaration's `RouteFactory<E>` annotation with exactly one type argument,
 * or undefined. Its identity is checked in validation.
 */
export function factoryAnnotation(
  checker: ts.TypeChecker,
  root: ts.CallExpression,
): (ts.TypeReferenceNode | ts.ImportTypeNode) | undefined {
  const factory = unalias(checker, checker.getSymbolAtLocation(root.expression));
  const declaration = factory?.valueDeclaration;

  if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.type) {
    return undefined;
  }

  const annotation = declaration.type;

  if (!ts.isTypeReferenceNode(annotation) && !ts.isImportTypeNode(annotation)) {
    return undefined;
  }

  return annotation;
}

// Reads E["steps"] from the declared RouteFactory<E>: a fixed tuple of literal entries.
function readManifest(
  checker: ts.TypeChecker,
  annotation: ts.TypeReferenceNode | ts.ImportTypeNode,
  root: ts.CallExpression,
): ManifestStep[] | undefined {
  const argument = annotation.typeArguments?.[0];

  if (annotation.typeArguments?.length !== 1 || !argument) {
    return undefined;
  }

  function propertyType(type: ts.Type, name: string): ts.Type {
    const property = checker.getPropertyOfType(type, name);

    if (!property || property.flags & ts.SymbolFlags.Optional) {
      fail(root, `Manifest requires a required ${name} property`);
    }

    return checker.getTypeOfSymbolAtLocation(property, root);
  }

  const spec = checker.getTypeFromTypeNode(argument);
  const steps = propertyType(spec, "steps");

  if (!checker.isTupleType(steps)) {
    fail(root, "Extension steps must be a fixed-length tuple");
  }

  // TupleType.target.elementFlags tells optional, rest and variadic elements apart.
  const tuple = steps as ts.TupleTypeReference;

  for (const flag of tuple.target.elementFlags) {
    if (flag !== ts.ElementFlags.Required) {
      fail(root, "Extension steps must be a fixed-length tuple of required entries");
    }
  }

  const result: ManifestStep[] = [];
  const names = new Set<string>();

  for (const element of checker.getTypeArguments(tuple)) {
    const nameType = propertyType(element, "name");

    if (!nameType.isStringLiteral()) {
      fail(root, "Manifest step name must be a string literal");
    }

    const name = nameType.value;

    if (reservedStepNames.has(name)) {
      fail(root, `Reserved contributed step name: ${name}`);
    }

    if (names.has(name)) {
      fail(root, `Duplicate contributed step name: ${name}`);
    }

    names.add(name);

    const flag = propertyType(element, "serverOnly");

    if (!(flag.flags & ts.TypeFlags.BooleanLiteral)) {
      fail(root, `serverOnly must be a boolean literal: ${name}`);
    }

    const arity = propertyType(element, "arity");
    const min = propertyType(arity, "min");

    if (!min.isNumberLiteral() || !Number.isInteger(min.value) || min.value < 0) {
      fail(root, `arity.min must be a non-negative integer literal: ${name}`);
    }

    const max = propertyType(arity, "max");
    let upper: number | null = null;

    if (!(max.flags & ts.TypeFlags.Null)) {
      if (
        !max.isNumberLiteral() ||
        !Number.isInteger(max.value) ||
        max.value < Math.max(min.value, 1)
      ) {
        fail(root, `arity.max must be null or an integer literal >= max(min, 1): ${name}`);
      }

      upper = max.value;
    }

    result.push({
      name,
      serverOnly: checker.typeToString(flag) === "true",
      arity: { min: min.value, max: upper },
    });
  }

  return result;
}

// Checks each step's name, order and argument count; router steps feed `config`.
function analyzeSteps(
  calls: readonly ts.CallExpression[],
  manifest: readonly ManifestStep[],
  config: Map<string, ts.Expression>,
): RouteStep[] {
  const steps: RouteStep[] = [];
  const used = new Set<string>();
  let routerStarted = false;
  let lastContributed = -1;

  for (const call of calls) {
    const nameNode = stepName(call);
    const name = nameNode.text;
    const index = manifest.findIndex((entry) => entry.name === name);

    if (index < 0 && !routerSteps.has(name)) {
      fail(nameNode, `Unknown step: ${name}`);
    }

    if (used.has("redirect")) {
      fail(nameNode, `No step may follow redirect: ${name}`);
    }

    if (used.has(name)) {
      fail(nameNode, `Repeated step: ${name}`);
    }

    used.add(name);

    for (const argument of call.arguments) {
      if (ts.isSpreadElement(argument)) {
        fail(argument, `Route step arguments cannot be spread: ${name}`);
      }
    }

    if (index >= 0) {
      const entry = manifest[index];

      if (routerStarted) {
        fail(nameNode, `Contributed step must precede router steps: ${name}`);
      }

      if (index <= lastContributed) {
        fail(nameNode, `Contributed steps must follow manifest order: ${name}`);
      }

      const { min, max } = entry.arity;

      if (call.arguments.length < min || (max !== null && call.arguments.length > max)) {
        if (max === null) {
          fail(call, `Route step ${name} takes at least ${min} arguments`);
        }

        fail(call, `Route step ${name} takes ${min}…${max} arguments`);
      }

      lastContributed = index;
      steps.push({
        name,
        call,
        args: call.arguments,
        contributed: true,
        serverOnly: entry.serverOnly,
      });

      continue;
    }

    if (call.arguments.length !== 1) {
      fail(call, `Route step ${name} takes exactly one argument`);
    }

    if (name === "redirect") {
      for (const blocked of used) {
        if (redirectBlockers.has(blocked)) {
          fail(nameNode, `Redirect cannot follow ${blocked}`);
        }
      }
    }

    routerStarted = true;
    config.set(name, call.arguments[0]);
    steps.push({ name, call, args: call.arguments, contributed: false, serverOnly: false });
  }

  return steps;
}

// Explicitly authored local params are present exactly when the path declares placeholders.
function checkLocalParams({
  root,
  config,
  steps,
  segments,
}: Pick<Declaration, "root" | "config" | "steps" | "segments">): void {
  const needsParams = segments.some((segment) => segment.kind !== "static");

  if (needsParams !== config.has("params")) {
    fail(
      root.arguments[1],
      "Local params must be present exactly when the path declares placeholders",
    );
  }

  if (!needsParams && config.has("onInvalidParams")) {
    const handler = steps.find((step) => step.name === "onInvalidParams")!;

    fail(handler.call, "onInvalidParams requires local path placeholders");
  }
}

export function isPackageRoot(specifier: string): boolean {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#")) {
    return false;
  }

  const parts = specifier.split("/");

  if (specifier.startsWith("@")) {
    return parts.length === 2;
  }

  return parts.length === 1;
}

interface DiscoveryPaths {
  tsconfig: string;
  scanDirectories: readonly string[];
  outDirectory: string;
}

interface DiscoveryPass {
  auto?: AutoDefineRoutes;
  authored?: ReadonlyMap<string, string>;
  filesystem?: boolean;
  launch?: boolean;
  compiler?: CompilerState;
}

export async function discover(
  workspace: string,
  paths: DiscoveryPaths,
  {
    auto,
    authored = new Map(),
    filesystem = auto !== undefined,
    launch = false,
    compiler,
  }: DiscoveryPass = {},
): Promise<Sources> {
  const { tsconfig: config, scanDirectories: scans, outDirectory: out } = paths;
  if (scans.length !== 1) {
    throw new Error("scanDirectories must contain exactly one directory");
  }

  const access = await workspacePaths(workspace);
  const configFile = access.resolve(config);
  const configDirectory = dirname(configFile);
  const output = access.resolve(out);
  const root = access.resolve(resolve(configDirectory, scans[0]));
  const roots = [root];

  if (contains(root, output) || contains(output, root)) {
    throw new Error(`Output and scan directory overlap: ${output}; ${root}`);
  }

  await Promise.all([auditPath(configFile), auditPath(output)]);

  const encountered = (await walk(root)).sort();
  const fatal: ts.Diagnostic[] = [];
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configFile,
    {},
    {
      ...ts.sys,
      readDirectory: overlayDirectory(authored, (directory) => access.resolve(directory, true)),
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => fatal.push(diagnostic),
    },
  );
  const errors = [...fatal, ...(parsed?.errors ?? [])].filter((error) => error.code !== 18003);

  if (!parsed || errors.length > 0) {
    const codes = errors.map((diagnostic) => diagnostic.code).join(", ");

    throw new Error(
      `TypeScript diagnostic codes: ${codes}\n` +
        ts.formatDiagnosticsWithColorAndContext(errors, {
          getCanonicalFileName: (name) => name,
          getCurrentDirectory: () => configDirectory,
          getNewLine: () => "\n",
        }),
    );
  }

  // With any of these options, TypeScript checks every source it would emit against rootDir, which
  // otherwise defaults to the config's own directory: a tsconfig in config/ would reject the routes
  // in src/. When the scan directory lies outside the config's directory, generation's programs use
  // the workspace root instead, and so do Launch's when its output directory does: Launch checks
  // the files it generates and the compiler's options, while the router reads only route files'
  // diagnostics. Otherwise the config's directory stays the root, since TypeScript also maps a
  // package's output paths back to sources below it, and a config above the workspace keeps its
  // wider root. A rootDir the config or one it extends sets still decides, and without these
  // options TypeScript checks no root, so generation adds none. The options count when truthy, as
  // TypeScript reads them.
  const { outDir, sourceRoot, mapRoot, declarationDir, outFile, noEmit, composite, declaration } =
    parsed.options;
  const emitsDeclarations = declaration || composite;
  const checksRoot =
    outDir ||
    sourceRoot ||
    mapRoot ||
    (emitsDeclarations && declarationDir) ||
    (!noEmit && !composite && outFile);
  const needsWorkspaceRoot =
    !contains(configDirectory, root) || (launch && !contains(configDirectory, output));

  if (checksRoot && needsWorkspaceRoot) {
    parsed.options.rootDir ??= access.canonical;
  }

  // Canonicalize only permitted workspace-access prefixes, never source links.
  // Membership, candidate discovery and the final program share these roots.
  const admitted = new Set<string>();

  for (const file of parsed.fileNames) {
    admitted.add(access.resolve(file));
  }

  parsed.fileNames = [...admitted];

  for (const file of authored.keys()) {
    if (!admitted.has(file)) {
      throw new Error(`TypeScript config does not admit filesystem definition: ${file}`);
    }
  }

  const candidates: string[] = [];

  for (const normalized of parsed.fileNames) {
    if (
      !normalized.endsWith(".ts") ||
      normalized.endsWith(".d.ts") ||
      normalized.split(sep).includes("node_modules")
    ) {
      continue;
    }

    await auditPath(normalized);

    if (contains(root, normalized)) {
      candidates.push(normalized);
    }
  }

  candidates.sort();

  const packageRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const manifestBytes = await readFile(resolve(packageRoot, "package.json"), "utf8");
  const manifest: { exports: Record<"." | "./_core", { types: string }> } =
    JSON.parse(manifestBytes);
  const factoryEntry = await realpath(resolve(packageRoot, manifest.exports["."].types));
  const coreEntry = await realpath(resolve(packageRoot, manifest.exports["./_core"].types));
  const declarations: Declaration[] = [];
  const pages = new Map<string, string>();
  const syntaxHost = overlayHost(parsed.options, authored);
  // A candidate skipped as unreadable, which only the auto pass tolerates.
  let unread = false;
  let syntaxProgram: ts.Program;
  // Built only when an extension factory's manifest must be read.
  let checker: ts.TypeChecker | undefined;

  if (compiler) {
    syntaxProgram = compiler.createProgram(candidates, parsed.options, syntaxHost);
  } else {
    syntaxProgram = ts.createProgram({
      rootNames: candidates,
      options: parsed.options,
      host: syntaxHost,
    });
  }

  for (const file of candidates) {
    const bytes = syntaxHost.readFile(file);

    if (bytes === undefined) {
      if (auto) {
        // An explicit tsconfig files entry may name a not-yet-seeded definition.
        unread = true;

        continue;
      }

      throw new Error(`Cannot read admitted TypeScript source: ${file}`);
    }

    const name = basename(file);

    if (colocatedFiles.has(name) && ownedOrRetired(name, bytes, markers)) {
      continue;
    }

    const source = syntaxProgram.getSourceFile(file)!;
    const syntax = syntaxProgram.getSyntacticDiagnostics(source);

    if (syntax.length > 0) {
      throw new Error(
        ts.formatDiagnostics(syntax, {
          getCanonicalFileName: (name) => name,
          getCurrentDirectory: () => configDirectory,
          getNewLine: () => "\n",
        }),
      );
    }

    const defaults = source.statements.filter((node) => {
      if ((ts.isExportAssignment(node) && !node.isExportEquals) || isDefault(node)) {
        return true;
      }

      if (
        ts.isExportDeclaration(node) &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause)
      ) {
        return node.exportClause.elements.some((element) => element.name.text === "default");
      }

      return false;
    });

    if (defaults.length === 0) {
      continue;
    }

    if (defaults.length !== 1) {
      fail(defaults[1], "Multiple competing default exports");
    }

    const node = defaults[0];

    if (ts.isClassDeclaration(node)) {
      await component(source, node, parsed.options);

      if (pages.has(dirname(file))) {
        fail(node, `Competing colocated components: ${pages.get(dirname(file))}; ${file}`);
      }

      pages.set(dirname(file), file);

      continue;
    }

    if (!ts.isExportAssignment(node)) {
      fail(node, "Default export must be a defineRoute(...) chain or Component class");
    }

    const { root: call, calls } = routeChain(node.expression);
    const imported = namedImport(source, call.expression, "defineRoute");

    if (!imported) {
      fail(
        call,
        "Factory must be a genuine named value import of defineRoute, not a local wrapper/alias",
      );
    }

    // The destination copy rebinds `parent` to a destination, so authored type arguments that
    // name it would change meaning there; inference from the URL facts never needs them.
    if (call.typeArguments) {
      fail(
        call.typeArguments[0] ?? call,
        "Route declaration root call takes no type arguments: remove them; defineRoute infers its types from the URL facts",
      );
    }

    const [path, configNode] = call.arguments;

    if (call.arguments.length !== 2 || !path || !ts.isStringLiteral(path) || !configNode) {
      fail(call, "defineRoute requires a literal path and inline URL facts");
    }

    const config = properties(configNode, "URL facts");

    for (const key of config.keys()) {
      if (routerSteps.has(key)) {
        fail(configNode, `Behavior key in URL facts: ${key}; chain .${key}(…) instead`);
      }

      if (!factsKeys.has(key)) {
        fail(configNode, `Unknown or generation-owned URL facts key: ${key}`);
      }
    }

    // The router's own import (by name, or through any link that resolves to its public
    // entry) takes the router path; anything else is an extension.
    const specifier = moduleText(imported);
    const entry = await importEntry(imported, parsed.options, syntaxHost);
    let extension: RouteExtension | undefined;
    let manifest: readonly ManifestStep[] = [];

    if (specifier === "@loozo/angular-router" && entry !== factoryEntry) {
      fail(imported, "defineRoute import does not resolve to this package's concrete public entry");
    }

    if (entry !== factoryEntry) {
      checker ??= syntaxProgram.getTypeChecker();

      const annotation = factoryAnnotation(checker, call);
      let steps: ManifestStep[] | undefined;

      // Without a readable annotation, validation rejects the factory before any write.
      if (annotation) {
        steps = readManifest(checker, annotation, call);
      }

      manifest = steps ?? [];

      extension = { specifier, entry: entry ?? specifier, steps: manifest };
    }

    const steps = analyzeSteps(calls, manifest, config);

    let segments: readonly Segment[];

    try {
      segments = parsePath(path.text);
    } catch (error) {
      fail(path, String(error));
    }

    const outletNode = config.get("outlet");
    let outlet: string | undefined;

    if (outletNode) {
      if (!ts.isStringLiteral(outletNode)) {
        fail(outletNode, "outlet must be a string literal");
      }

      if (!outletName.test(outletNode.text) || outletNode.text === "primary") {
        fail(
          outletNode,
          `Outlet name must be a letter followed by letters, digits, '-' or '_', and not "primary": ${outletNode.text}`,
        );
      }

      if (segments.length === 0) {
        fail(
          outletNode,
          "A named-outlet route needs a path: an empty one activates with its anchor and can't be closed",
        );
      }

      outlet = outletNode.text;
    }

    const ignored = filesystem && transparent(roots[0], dirname(file));

    if (!auto && !ignored) {
      checkLocalParams({ root: call, config, steps, segments });
    }

    const id = relative(configDirectory, file).split(sep).join("/");

    if (isAbsolute(id)) {
      fail(node, "Source identity cannot be represented relative to tsconfig");
    }

    const declaration: Declaration = {
      file,
      id,
      source,
      rawText: authored.get(resolve(file)) ?? (await readFile(file, "utf8")),
      config,
      root: call,
      steps,
      extension,
      path: path.text,
      segments,
      effective: [],
      outlet,
      children: [],
      retained: true,
      full: false,
      anchorLeaf: false,
      group: false,
      fallback: false,
    };

    declarations.push(declaration);
  }

  if (auto) {
    const edits = await synchronize({
      root: roots[0],
      declarations,
      pages,
      options: parsed.options,
      filename: auto.filename,
      checker: syntaxProgram.getTypeChecker(),
    });

    // Without edits, rediscovery would read these same sources and only add the explicit-mode
    // local params checks, in candidate order. An unread candidate still needs its error.
    if (edits.size > 0 || unread) {
      return discover(workspace, paths, { authored: edits, filesystem: true, launch, compiler });
    }

    for (const declaration of declarations) {
      if (!transparent(roots[0], dirname(declaration.file))) {
        checkLocalParams(declaration);
      }
    }
  }

  if (filesystem) {
    for (let index = declarations.length - 1; index >= 0; index -= 1) {
      const declaration = declarations[index];

      if (transparent(roots[0], dirname(declaration.file))) {
        declarations.splice(index, 1);
      }
    }
  }

  const byDirectory = new Map<string, Declaration>();
  const byFile = new Map<string, Declaration>();

  for (const declaration of declarations) {
    const directory = dirname(declaration.file);

    if (byDirectory.has(directory)) {
      fail(
        declaration.source,
        `Competing colocated declarations: ${byDirectory.get(directory)!.file}; ${declaration.file}`,
      );
    }

    byDirectory.set(directory, declaration);
    byFile.set(declaration.file, declaration);
    declaration.page = pages.get(directory);

    const errorComponent = declaration.config.get("errorComponent");

    if (errorComponent && !declaration.page) {
      fail(errorComponent, "errorComponent requires a colocated page");
    }
  }

  for (const [directory, page] of pages) {
    if (!byDirectory.has(directory)) {
      throw new Error(`Component without a colocated admitted declaration: ${page}`);
    }
  }

  const compilerOptions = parsed.options;

  function parentOf(
    node: ts.Expression,
    declaration: Declaration,
  ): { parent: Declaration; statement: ts.ImportDeclaration } {
    if (!ts.isIdentifier(node)) {
      fail(node, "Parent must directly reference a default import");
    }

    for (const statement of declaration.source.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        statement.importClause?.isTypeOnly ||
        statement.importClause?.name?.text !== node.text
      ) {
        continue;
      }

      const file = resolveModule(moduleText(statement), declaration.file, {
        options: compilerOptions,
        host: syntaxHost,
      });
      const parent = file && byFile.get(file);

      if (parent) {
        return { parent, statement };
      }

      fail(node, `Parent is not an admitted declaration: ${file ?? moduleText(statement)}`);
    }

    fail(node, "Parent must directly reference a default import");
  }

  // A redirect target is a destination: an identifier bound to a named `destination` import
  // (aliases allowed) of an admitted declaration's destination.generated.ts. The file needn't
  // exist yet, so resolution falls back to the candidates TypeScript probes.
  function targetOf(node: ts.Expression, declaration: Declaration): Declaration {
    if (!ts.isIdentifier(node)) {
      fail(node, "Redirect target must directly reference a destination import");
    }

    for (const statement of declaration.source.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) {
        continue;
      }

      const bindings = statement.importClause?.namedBindings;

      if (!bindings || !ts.isNamedImports(bindings)) {
        continue;
      }

      const element = bindings.elements.find(
        (candidate) => !candidate.isTypeOnly && candidate.name.text === node.text,
      );

      if (!element) {
        continue;
      }

      if ((element.propertyName ?? element.name).text !== "destination") {
        fail(node, "Redirect target must directly reference a destination import");
      }

      const name = moduleText(statement);
      const probed: string[] = [];
      const resolutionHost: ts.ModuleResolutionHost = {
        ...syntaxHost,
        directoryExists: undefined,
        fileExists(file) {
          probed.push(resolve(file));

          return syntaxHost.fileExists(file);
        },
      };
      const resolved = resolveModule(name, declaration.file, {
        options: compilerOptions,
        host: resolutionHost,
      });
      let candidates = probed;

      if (resolved) {
        candidates = [resolved];
      }

      for (const candidate of candidates) {
        const target = byDirectory.get(dirname(candidate));

        if (basename(candidate) === "destination.generated.ts" && target) {
          return target;
        }
      }

      fail(
        node,
        `Redirect target is not an admitted declaration's destination: ${resolved ?? name}`,
      );
    }

    fail(node, "Redirect target must directly reference a destination import");
  }

  for (const declaration of declarations) {
    const parent = declaration.config.get("parent");

    if (parent) {
      const found = parentOf(parent, declaration);

      declaration.parent = found.parent;
      declaration.parentImport = found.statement;
      declaration.parent.children.push(declaration);
    }

    const redirect = declaration.config.get("redirect");

    if (redirect) {
      const fields = properties(redirect, "Redirect");

      for (const key of fields.keys()) {
        if (!["to", "params", "search", "fragment"].includes(key)) {
          fail(redirect, `Unknown redirect key: ${key}`);
        }
      }

      const target = fields.get("to");

      if (!target) {
        fail(redirect, "Redirect requires a direct target");
      }

      declaration.target = targetOf(target, declaration);

      if (declaration.page || declaration.children.length) {
        fail(redirect, "Redirect cannot have a component or children");
      }

      declaration.retained = false;
    }
  }

  const visiting = new Set<Declaration>();
  const completed = new Set<Declaration>();

  function ancestry(declaration: Declaration): void {
    if (completed.has(declaration)) {
      return;
    }

    if (visiting.has(declaration)) {
      fail(declaration.source, "Parent cycle");
    }

    visiting.add(declaration);

    const parent = declaration.parent;

    if (parent) {
      ancestry(parent);

      if (parent.effective.some((segment) => segment.kind === "catchall")) {
        fail(declaration.source, "Catchall declarations cannot have children");
      }

      const owned = new Set<string>();

      for (const segment of [...(parent.branch?.anchor ?? []), ...parent.effective]) {
        if (segment.kind !== "static") {
          owned.add(segment.name);
        }
      }

      for (const segment of declaration.segments) {
        if (segment.kind !== "static" && owned.has(segment.name)) {
          fail(declaration.source, `Ancestor already owns path param: ${segment.name}`);
        }
      }
    }

    if (declaration.outlet !== undefined && parent?.branch) {
      fail(
        declaration.config.get("outlet")!,
        `Named outlets don't nest: the parent is in outlet ${parent.branch.outlet}`,
      );
    }

    // A branch root's group starts at its own segments, below the parent's effective path.
    if (declaration.outlet !== undefined) {
      declaration.branch = { outlet: declaration.outlet, anchor: parent?.effective ?? [] };
      declaration.effective = declaration.segments;
    } else if (parent) {
      declaration.branch = parent.branch;
      declaration.effective = [...parent.effective, ...declaration.segments];
    } else {
      declaration.effective = declaration.segments;
    }

    if (
      declaration.branch &&
      (declaration.config.has("search") || declaration.config.has("fragments"))
    ) {
      fail(
        declaration.config.get("search") ?? declaration.config.get("fragments")!,
        "Routes in a named outlet can't declare search or fragments: the query and fragment belong to the primary route",
      );
    }

    visiting.delete(declaration);
    completed.add(declaration);
  }

  for (const declaration of declarations) {
    ancestry(declaration);

    const chain = new Set<Declaration>();
    let current: Declaration | undefined = declaration;

    while (current?.target) {
      if (chain.has(current)) {
        fail(declaration.source, "Redirect cycle/self redirect");
      }

      chain.add(current);
      current = current.target;
    }
  }

  // One extension per ancestry; router-made routes in between are neutral.
  for (const declaration of declarations) {
    if (!declaration.extension) {
      continue;
    }

    for (let ancestor = declaration.parent; ancestor; ancestor = ancestor.parent) {
      // Launch verifies both entries against its installed package before emission.
      const inheritsEffectRoot =
        launch &&
        !ancestor.parent &&
        ancestor.extension?.specifier === "@loozo/angular-launch/effect" &&
        declaration.extension.specifier === "@loozo/angular-launch";

      if (
        ancestor.extension &&
        ancestor.extension.entry !== declaration.extension.entry &&
        !inheritsEffectRoot
      ) {
        fail(
          declaration.root,
          `Route ancestry mixes route extensions: ${ancestor.extension.specifier}, ${declaration.extension.specifier}`,
        );
      }
    }
  }

  // Prune only ancestors made empty by redirect hoisting, not ordinary missing pages.
  function retain(declaration: Declaration): boolean {
    if (declaration.target) {
      if (declaration.children.length > 0) {
        fail(declaration.source, "Redirect cannot have authored children");
      }

      return false;
    }

    let retainedChild = false;

    for (const child of declaration.children) {
      if (retain(child)) {
        retainedChild = true;
      }
    }

    if (!declaration.page && !retainedChild) {
      if (declaration.children.length === 0) {
        fail(declaration.source, "Ordinary componentless leaf");
      }

      declaration.retained = false;
    }

    return declaration.retained;
  }

  for (const declaration of declarations) {
    if (!declaration.parent) {
      retain(declaration);
    }
  }

  // Group-ness is structural and final once retention is: translated views copy both flags.
  function pathless(declaration: Declaration): boolean {
    return declaration.retained && !declaration.target && declaration.segments.length === 0;
  }

  for (const declaration of declarations) {
    if (!pathless(declaration) || !declaration.children.some((child) => child.retained)) {
      continue;
    }

    for (const other of declarations) {
      if (other !== declaration && other.parent === declaration.parent && pathless(other)) {
        declaration.group = true;

        break;
      }
    }
  }

  for (const declaration of declarations) {
    if (!declaration.group) {
      continue;
    }

    for (const claim of groupClaims(declaration)) {
      if (claim.effective.at(-1)?.kind === "catchall") {
        declaration.fallback = true;
      }
    }
  }

  return {
    configFile,
    parsed,
    roots,
    output,
    encountered,
    declarations,
    program: syntaxProgram,
    factoryEntry,
    coreEntry,
    authored,
    filesystem,
    launch,
  };
}
