import ts from "typescript";
import { realpath } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";
import {
  auditPath,
  contains,
  holdsAny,
  colocatedFiles,
  routeFiles,
  specifier as importSpecifier,
} from "./files.js";
import { moduleReferences, RuntimeGraph, type Edge, type ModuleReference } from "./graph.js";
import {
  fail,
  failAt,
  factoryAnnotation,
  isPackageRoot,
  namedImport,
  properties,
  resolveModule,
  routeChain,
  unalias,
  type Branch,
  type Declaration,
  type Sources,
} from "./sources.js";
import type { Segment } from "../../_core/src/path.js";
import { overlayHost } from "./overlay.js";
import { seedsCopy } from "./copies.js";
import type { CompilerState } from "./compiler.js";
import { AnchorState, type Anchor, type AnchoredDeclaration } from "./anchor.js";

function spellings(segments: readonly Segment[]): string[] {
  const parts: string[] = [];

  for (const segment of segments) {
    if (segment.kind === "static") {
      parts.push(segment.text);
    } else if (segment.kind === "catchall") {
      parts.push(`$${segment.name}[]`);
    } else {
      parts.push(`$${segment.name}`);
    }
  }

  return parts;
}

/**
 * A declaration's effective path as authored, for diagnostics and ordering only: in a named
 * outlet, `/products/(detail:item/$id)` or `/(chat:chat/$id)`. Static text can spell
 * outlet syntax, so it's no identity; {@link positionKey} is.
 */
export function authoredPath(declaration: Pick<Declaration, "branch" | "effective">): string {
  const group = spellings(declaration.effective).join("/");
  const branch = declaration.branch;

  if (!branch) {
    return `/${group}`;
  }

  const anchor = spellings(branch.anchor);

  if (anchor.length === 0) {
    return `/(${branch.outlet}:${group})`;
  }

  return `/${anchor.join("/")}/(${branch.outlet}:${group})`;
}

// Emitted order within one table: records whose own last segment isn't a catchall, and groups
// that hold no catchall, first; then authored path, then id.
function recordOrder(a: Declaration, b: Declaration): number {
  const catchA = a.segments.at(-1)?.kind === "catchall" || a.fallback;
  const catchB = b.segments.at(-1)?.kind === "catchall" || b.fallback;

  if (catchA !== catchB) {
    if (catchA) {
      return 1;
    }

    return -1;
  }

  return authoredPath(a).localeCompare(authoredPath(b), "en") || a.id.localeCompare(b.id, "en");
}

/**
 * The root table's records in emitted order: redirects that don't end in a catchall, then
 * parentless routes, then catchall redirects, each group in {@link recordOrder}. `records` is
 * the selected set (retained routes and redirects); a redirect sits here with its effective path.
 */
export function rootTable(records: readonly Declaration[]): Declaration[] {
  const before: Declaration[] = [];
  const ordinary: Declaration[] = [];
  const after: Declaration[] = [];

  for (const declaration of records) {
    if (declaration.target) {
      if (declaration.effective.at(-1)?.kind === "catchall") {
        after.push(declaration);
      } else {
        before.push(declaration);
      }
    } else if (!declaration.parent) {
      ordinary.push(declaration);
    }
  }

  for (const group of [before, ordinary, after]) {
    group.sort(recordOrder);
  }

  return [...before, ...ordinary, ...after];
}

/**
 * A route's children table in emitted order: its retained children, none for a redirect. A
 * retained child's parent is always retained (sources retain()).
 */
export function childTable(declaration: Declaration): Declaration[] {
  if (declaration.target) {
    return [];
  }

  return declaration.children.filter((child) => child.retained).sort(recordOrder);
}

/**
 * The identity of a declaration's matching position: its outlet ("primary" outside a named
 * one), its anchor and its effective segments, each in authored spelling.
 */
export function positionKey(declaration: Pick<Declaration, "branch" | "effective">): string {
  const branch = declaration.branch;

  return JSON.stringify([
    branch?.outlet ?? "primary",
    spellings(branch?.anchor ?? []),
    spellings(declaration.effective),
  ]);
}

function compatible(a: Segment, b: Segment): boolean {
  return a.kind !== "static" || b.kind !== "static" || a.text === b.text;
}

// Whether two declarations can match in the same outlet group: same outlet, and anchors of
// equal length that can match the same URL.
function sameGroup(a: Declaration, b: Declaration): boolean {
  const left = a.branch?.anchor ?? [];
  const right = b.branch?.anchor ?? [];

  if (a.branch?.outlet !== b.branch?.outlet || left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (!compatible(left[index], right[index])) {
      return false;
    }
  }

  return true;
}

function ancestor(a: Declaration, b: Declaration): boolean {
  let parent = b.parent;

  while (parent) {
    if (parent === a) {
      return true;
    }

    parent = parent.parent;
  }

  return false;
}

// Where two declarations' chains part: the sibling pathless groups directly below their common
// parent, when both sides part at one.
function siblingGroups(
  a: Declaration,
  b: Declaration,
): readonly [Declaration, Declaration] | undefined {
  const left = chain(a);
  const right = chain(b);
  let at = 0;

  while (at < left.length && at < right.length && left[at] === right[at]) {
    at += 1;
  }

  if (at < left.length && at < right.length && left[at].group && right[at].group) {
    return [left[at], right[at]];
  }

  return undefined;
}

/**
 * The winner of each matching position, keyed by {@link positionKey}. Sets `full` on the
 * empty leaves that match exactly, and `anchorLeaf` instead on those at a named branch's
 * anchor. Emitted order, which decides catchall shadowing, comes from `canonical`; a translated
 * view passes the canonical sources.
 */
export function selections(
  sources: Sources,
  canonical: Sources = sources,
): Map<string, Declaration> {
  const declarations = sources.declarations.filter(
    (declaration) => declaration.retained || declaration.target,
  );

  for (const declaration of declarations) {
    if (declaration.target && declaration.branch) {
      fail(declaration.source, `Redirect sources can't be in a named outlet: ${declaration.id}`);
    }
  }

  // Groups end no URL, so only their descendants' claims can collide.
  const claims = declarations.filter((declaration) => !declaration.group);

  for (let left = 0; left < claims.length; left += 1) {
    const a = claims[left];

    for (let right = left + 1; right < claims.length; right += 1) {
      const b = claims[right];

      if (!sameGroup(a, b)) {
        continue;
      }

      const catchA = a.effective.at(-1)?.kind === "catchall";
      const catchB = b.effective.at(-1)?.kind === "catchall";

      if (catchA || catchB) {
        if (catchA && catchB) {
          let scopeA = a.parent;
          let scopeB = b.parent;

          if (a.target) {
            scopeA = undefined;
          }

          if (b.target) {
            scopeB = undefined;
          }

          if (scopeA === scopeB) {
            const length = Math.min(a.effective.length, b.effective.length) - 1;
            let overlap = true;

            for (let index = 0; index < length; index += 1) {
              if (!compatible(a.effective[index], b.effective[index])) {
                overlap = false;
              }
            }

            if (overlap) {
              fail(a.source, `Competing sibling catchalls: ${a.id}; ${b.id}`);
            }
          }
        }

        continue;
      }

      if (a.effective.length !== b.effective.length) {
        continue;
      }

      let overlap = true;

      for (let index = 0; index < a.effective.length; index += 1) {
        if (!compatible(a.effective[index], b.effective[index])) {
          overlap = false;
        }
      }

      if (overlap && !ancestor(a, b) && !ancestor(b, a)) {
        const groups = siblingGroups(a, b);
        let where = "";

        if (groups) {
          where = `, in sibling pathless groups ${groups[0].id} and ${groups[1].id}`;
        }

        fail(
          a.source,
          `Ordinary route collision/overlap: ${a.id} (${authoredPath(a)}); ${b.id} (${authoredPath(b)})${where}`,
        );
      }
    }
  }

  // A group's catchall may back its own siblings, never a route outside the group: Angular
  // would try it first there (fallback groups sort last, so only catchall pairs remain).
  for (const [catchall, other] of catchallShadows(sources, canonical).values()) {
    const left = chain(catchall);
    const right = chain(other);
    let at = 0;

    while (at < left.length && at < right.length && left[at] === right[at]) {
      at += 1;
    }

    if (left[at]?.group) {
      fail(
        catchall.source,
        `Catchall in a pathless group shadows a route outside it: ${catchall.id} (${authoredPath(catchall)}) is tried before ${other.id} (${authoredPath(other)})`,
      );
    }
  }

  // Angular reaches a branch at a group's own path only by piercing that group for its
  // outlet, and can't commit it beside a page of a sibling group.
  for (const declaration of declarations) {
    if (declaration.outlet === undefined || !declaration.retained) {
      continue;
    }

    for (
      let parent = declaration.parent;
      parent && parent.segments.length === 0;
      parent = parent.parent
    ) {
      if (parent.group) {
        fail(
          declaration.source,
          `A named-outlet route can't hang at a pathless group's own path while the group has pathless siblings: ${declaration.id}; give it a parent with a path, or declare it beside the groups`,
        );
      }
    }
  }

  const groups = new Map<string, Declaration[]>();

  for (const declaration of declarations) {
    const key = positionKey(declaration);
    const group = groups.get(key) ?? [];

    group.push(declaration);
    groups.set(key, group);
  }

  const result = new Map<string, Declaration>();
  const exact: Declaration[] = [];

  for (const [key, group] of groups) {
    if (group.length === 1) {
      result.set(key, group[0]);

      if (group[0].path === "" && !group[0].children.some((child) => child.retained)) {
        exact.push(group[0]);
      }

      continue;
    }

    const leaf = group.find((declaration) => !declaration.children.some((child) => child.retained));

    if (leaf && leaf.path === "") {
      exact.push(leaf);
      result.set(key, leaf);
    }
  }

  // Angular never matches a full-path empty route while its group has named children, so an
  // empty leaf at a branch root's anchor matches by prefix and gates its canMatch adapters.
  const anchors = new Set<string>();

  for (const declaration of declarations) {
    if (declaration.outlet !== undefined && declaration.retained) {
      anchors.add(positionKey({ effective: declaration.branch!.anchor }));
    }
  }

  for (const leaf of exact) {
    const anchored = anchors.has(positionKey(leaf));

    leaf.full = !anchored;
    leaf.anchorLeaf = anchored;
  }

  for (const declaration of declarations) {
    if (declaration.target) {
      if (
        (!declaration.target.retained && !declaration.target.target) ||
        result.get(positionKey(declaration.target)) !== declaration.target
      ) {
        fail(
          declaration.source,
          `Redirect target is pruned or not the canonical shared-path target: ${declaration.target.id}`,
        );
      }
    }
  }

  return result;
}

// Each selected record's position in the emitted table that holds it. A redirect sits only in
// the root table and a retained record only in its parent's table (or the root's), so one
// position per id is enough.
function emittedIndex(sources: Sources): Map<string, number> {
  const records = sources.declarations.filter(
    (declaration) => declaration.retained || declaration.target,
  );
  const tables = [rootTable(records)];

  for (const record of records) {
    tables.push(childTable(record));
  }

  const index = new Map<string, number>();

  for (const table of tables) {
    for (let position = 0; position < table.length; position += 1) {
      index.set(table[position].id, position);
    }
  }

  return index;
}

// The records Angular passes through to reach a declaration: a redirect is one root record.
function chain(declaration: Declaration): Declaration[] {
  if (declaration.target) {
    return [declaration];
  }

  const path: Declaration[] = [];
  let current: Declaration | undefined = declaration;

  while (current) {
    path.unshift(current);
    current = current.parent;
  }

  return path;
}

// Whether a catchall's fixed segments can match other's leading ones. An ordinary other needs
// at least as many segments (a catchall also matches zero); a catchall other can stand for
// whatever of the prefix its own fixed segments leave over.
function prefixCanMeet(catchall: Declaration, other: Declaration): boolean {
  const prefix = catchall.effective.slice(0, -1);
  let segments = other.effective;
  let length = prefix.length;

  if (segments.at(-1)?.kind === "catchall") {
    segments = segments.slice(0, -1);
    length = Math.min(length, segments.length);
  } else if (segments.length < prefix.length) {
    return false;
  }

  for (let index = 0; index < length; index += 1) {
    if (!compatible(prefix[index], segments[index])) {
      return false;
    }
  }

  return true;
}

// Angular sorts a table by the requested outlet only where it enters that outlet's group: the
// root table for an empty anchor, or the children of the non-empty primary record that ends
// the anchor. Below an empty primary wrapper it tries the wrapper's children as emitted, and
// inside the branch every record is primary. Relies on validated shapes: named outlets don't
// nest, a branch root's path isn't empty, and only a branch root has `outlet`.
function sortedOutlet(
  branch: Branch | undefined,
  parent: Declaration | undefined,
): string | undefined {
  if (!branch) {
    return undefined;
  }

  if (!parent) {
    if (branch.anchor.length === 0) {
      return branch.outlet;
    }

    return undefined;
  }

  if (
    !parent.branch &&
    parent.segments.length > 0 &&
    parent.effective.length === branch.anchor.length
  ) {
    return branch.outlet;
  }

  return undefined;
}

// Whether Angular tries the catchall's branch before other's where their chains diverge.
function triedFirst(
  catchall: Declaration,
  other: Declaration,
  index: ReadonlyMap<string, number>,
): boolean {
  const left = chain(catchall);
  const right = chain(other);
  let at = 0;

  while (at < left.length && at < right.length && left[at] === right[at]) {
    at += 1;
  }

  if (at === left.length || at === right.length) {
    return false;
  }

  const outlet = sortedOutlet(catchall.branch, left[at - 1]);

  if (outlet !== undefined) {
    const leftMatches = left[at].outlet === outlet;
    const rightMatches = right[at].outlet === outlet;

    if (leftMatches !== rightMatches) {
      return leftMatches;
    }
  }

  return index.get(left[at].id)! < index.get(right[at].id)!;
}

/**
 * Each pair [catchall, other], keyed by `JSON.stringify([catchall.id, other.id])`, where Angular
 * tries a retained catchall's branch before other's and the catchall's fixed segments can match
 * other's leading ones, so other's URLs under that prefix reach the catchall. Order comes from
 * `canonical`'s declarations, by id; a translated view passes the canonical sources.
 */
export function catchallShadows(
  sources: Sources,
  canonical: Sources = sources,
): Map<string, readonly [catchall: Declaration, other: Declaration]> {
  const records = sources.declarations.filter(
    (declaration) => declaration.retained || declaration.target,
  );
  const byId = new Map(canonical.declarations.map((declaration) => [declaration.id, declaration]));
  const index = emittedIndex(canonical);
  const result = new Map<string, readonly [catchall: Declaration, other: Declaration]>();

  for (const catchall of records) {
    if (!catchall.retained || catchall.effective.at(-1)?.kind !== "catchall") {
      continue;
    }

    for (const other of records) {
      if (other === catchall || ancestor(other, catchall) || !sameGroup(catchall, other)) {
        continue;
      }

      if (
        prefixCanMeet(catchall, other) &&
        triedFirst(byId.get(catchall.id)!, byId.get(other.id)!, index)
      ) {
        result.set(JSON.stringify([catchall.id, other.id]), [catchall, other]);
      }
    }
  }

  return result;
}

// Overlay only final generated locations. Never evaluate application code.
export function createValidationProgram(
  sources: Sources,
  generated: ReadonlyMap<string, string>,
  stale: readonly string[],
  compiler?: CompilerState,
) {
  const options = { ...sources.parsed.options };

  if (sources.launch) {
    options.skipLibCheck = false;
  }

  const host = overlayHost(options, sources.authored);
  const originalRead = host.readFile.bind(host);
  const originalExists = host.fileExists.bind(host);
  const originalDirectoryExists = host.directoryExists!.bind(host);

  // Keyed like the authored overlay: on a case-insensitive host, TypeScript can reach a desired or
  // stale file under another spelling than the planner's, such as an include spelled unlike its
  // directory or an outDirectory spelled unlike the folder on disk.
  const key = (file: string) => host.getCanonicalFileName(resolve(file));
  const desired = new Map([...generated].map(([file, text]) => [key(file), text]));
  const holdsGenerated = holdsAny(desired.keys());

  host.directoryExists = (directory) =>
    holdsGenerated(key(directory)) || originalDirectoryExists(directory);

  const obsoleteKeys = new Set(stale.map(key));
  const obsolete = {
    has: (file: string) => obsoleteKeys.has(key(file)),
  };

  host.readFile = (file) => {
    const path = key(file);

    if (obsoleteKeys.has(path)) {
      return "";
    }

    return desired.get(path) ?? originalRead(file);
  };
  // Memoized for this pass like the overlay host's, past the generated overlay's key().
  const existence = new Map<string, boolean>();

  host.fileExists = (file) => {
    let found = existence.get(file);

    if (found === undefined) {
      found = desired.has(key(file)) || originalExists(file);
      existence.set(file, found);
    }

    return found;
  };
  host.getSourceFile = (file, language) => {
    const text = host.readFile(file);

    if (text === undefined) {
      return undefined;
    }

    return ts.createSourceFile(file, text, language, true);
  };

  const rootNames = [
    ...sources.parsed.fileNames.filter((file) => !obsolete.has(file)),
    sources.factoryEntry,
  ];

  if (sources.launch) {
    rootNames.push(...generated.keys());
  } else {
    // Every copy is validated, whether or not anything imports it yet. Children tables are
    // validated like routes.generated.ts, through the app's import of it.
    for (const file of generated.keys()) {
      if (routeFiles.has(basename(file))) {
        rootNames.push(file);
      }
    }
  }

  if (compiler) {
    const { program, semanticDiagnostics } = compiler.createCheckedProgram(
      rootNames,
      options,
      host,
    );

    return { program, host, key, obsolete, semanticDiagnostics };
  }

  const program = ts.createProgram({ rootNames, options, host });

  return {
    program,
    host,
    key,
    obsolete,
    semanticDiagnostics: (source: ts.SourceFile) => program.getSemanticDiagnostics(source),
  };
}

// The default-exported chain of a declaration in the validation program.
function chainOf(program: ts.Program, declaration: Declaration) {
  const source = program.getSourceFile(declaration.file)!;
  const assignment = source.statements.find(ts.isExportAssignment)!;

  return routeChain(assignment.expression);
}

async function matches(
  symbol: ts.Symbol | undefined,
  anchor: readonly AnchoredDeclaration[] | undefined,
): Promise<boolean> {
  if (!symbol?.declarations?.length || symbol.declarations.length !== anchor?.length) {
    return false;
  }

  for (let index = 0; index < symbol.declarations.length; index += 1) {
    const actual = symbol.declarations[index];
    const expected = anchor[index];
    const file = await realpath(actual.getSourceFile().fileName);

    if (
      file !== expected.file ||
      actual.kind !== expected.kind ||
      actual.pos !== expected.pos ||
      actual.end !== expected.end
    ) {
      return false;
    }
  }

  return true;
}

async function physical(file: string | undefined): Promise<string | undefined> {
  if (file === undefined) {
    return undefined;
  }

  return realpath(file);
}

type PassAnchors = (
  entry: string,
  names: readonly string[],
  options: ts.CompilerOptions,
) => Promise<Anchor>;

// Extension and /_core anchors for one validation pass: each distinct (entry, names,
// options) builds its program once per pass, however many routes use it. A new pass
// starts empty, so dependency edits between passes are still picked up.
function passAnchors(): PassAnchors {
  const built = new Map<string, Promise<Anchor>>();

  return (entry, names, options) => {
    const { configFile: _configFile, ...settings } = options;
    const key = JSON.stringify({ entry, names, settings });
    let anchor = built.get(key);

    if (!anchor) {
      anchor = new AnchorState().anchor(entry, names, options);
      built.set(key, anchor);
    }

    return anchor;
  };
}

/**
 * Authenticates an extension factory from declarations alone: a package-root import of
 * that package's anchored defineRoute export, declared as the router's own RouteFactory
 * from its physical `/_core` types entry. The router's entries must be the anchored ones.
 */
async function authenticateExtension(
  root: ts.CallExpression,
  sources: Sources,
  program: ts.Program,
  host: ts.ModuleResolutionHost,
  routerFactory: ts.Symbol,
  routerAnchor: readonly AnchoredDeclaration[] | undefined,
  anchors: PassAnchors,
): Promise<void> {
  const checker = program.getTypeChecker();
  const source = root.getSourceFile();
  const imported = namedImport(source, root.expression, "defineRoute")!;
  const specifier = (imported.moduleSpecifier as ts.StringLiteral).text;
  const options = sources.parsed.options;
  const canonicalOptions = { ...options, paths: undefined, baseUrl: undefined };

  const effectFactory = sources.launch && specifier === "@loozo/angular-launch/effect";
  if (!effectFactory && !isPackageRoot(specifier)) {
    fail(imported, "Factory import must name a concrete package public entry");
  }

  const resolution = { options, host };
  const actualEntry = await physical(resolveModule(specifier, source.fileName, resolution));
  const expectedEntry = await physical(
    resolveModule(specifier, source.fileName, { options: canonicalOptions }),
  );

  if (!actualEntry || !expectedEntry || actualEntry !== expectedEntry) {
    fail(imported, "Factory import does not resolve to the canonical package public entry");
  }

  const factory = unalias(checker, checker.getSymbolAtLocation(root.expression));
  const entry = program.getSourceFile(actualEntry);
  const entryModule = entry && checker.getSymbolAtLocation(entry);
  let exported: ts.Symbol | undefined;

  if (entryModule) {
    exported = unalias(
      checker,
      checker.getExportsOfModule(entryModule).find((symbol) => symbol.name === "defineRoute"),
    );
  }

  const entryAnchor = await anchors(expectedEntry, ["defineRoute"], canonicalOptions);

  if (
    !factory ||
    factory !== exported ||
    !(await matches(factory, entryAnchor.get("defineRoute")))
  ) {
    fail(root, "Factory is not the anchored public defineRoute export");
  }

  const appRouter = await physical(
    resolveModule("@loozo/angular-router", source.fileName, resolution),
  );

  if (appRouter !== sources.factoryEntry) {
    fail(root, "Application router specifier does not resolve to the anchored router public entry");
  }

  if (!(await matches(routerFactory, routerAnchor))) {
    fail(root, "Router public export was redirected away from its anchored declaration");
  }

  const appCore = await physical(
    resolveModule("@loozo/angular-router/_core", source.fileName, resolution),
  );

  if (appCore !== sources.coreEntry) {
    fail(
      root,
      "Application router /_core specifier does not resolve to the anchored physical /_core types entry",
    );
  }

  const annotation = factoryAnnotation(checker, root);

  // A public-entry RouteFactory fails the extension's own compile; name it precisely.
  if (publicFactory(factory.valueDeclaration?.getSourceFile(), annotation)) {
    fail(
      root,
      "RouteFactory is not exported by @loozo/angular-router; import it from @loozo/angular-router/_core",
    );
  }

  let declared: ts.Symbol | undefined;

  if (annotation && ts.isTypeReferenceNode(annotation)) {
    declared = unalias(checker, checker.getSymbolAtLocation(annotation.typeName));
  } else if (annotation?.qualifier) {
    declared = unalias(checker, checker.getSymbolAtLocation(annotation.qualifier));
  }

  const coreAnchor = await anchors(sources.coreEntry, ["RouteFactory"], canonicalOptions);

  if (!annotation || !(await matches(declared, coreAnchor.get("RouteFactory")))) {
    fail(
      root,
      "Factory annotation must reference RouteFactory from the anchored physical router /_core types entry",
    );
  }

  if (annotation.typeArguments?.length !== 1) {
    fail(root, "RouteFactory requires one explicit manifest spec type argument");
  }
}

// Whether the factory's declaration file names RouteFactory from the public entry: a
// named import or an inline import("@loozo/angular-router").RouteFactory annotation.
function publicFactory(
  file: ts.SourceFile | undefined,
  annotation: ts.TypeReferenceNode | ts.ImportTypeNode | undefined,
): boolean {
  if (
    annotation &&
    ts.isImportTypeNode(annotation) &&
    ts.isLiteralTypeNode(annotation.argument) &&
    ts.isStringLiteral(annotation.argument.literal) &&
    annotation.argument.literal.text === "@loozo/angular-router" &&
    annotation.qualifier &&
    ts.isIdentifier(annotation.qualifier) &&
    annotation.qualifier.text === "RouteFactory"
  ) {
    return true;
  }

  return (file?.statements ?? []).some((statement) => {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== "@loozo/angular-router"
    ) {
      return false;
    }

    const bindings = statement.importClause?.namedBindings;

    return (
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      bindings.elements.some(
        (element) => (element.propertyName ?? element.name).text === "RouteFactory",
      )
    );
  });
}

export async function validateRoutes(
  sources: Sources,
  generated: ReadonlyMap<string, string>,
  validation: ReturnType<typeof createValidationProgram>,
  canonical?: AnchorState,
): Promise<void> {
  const { program, host, key, obsolete, semanticDiagnostics } = validation;
  // A file's identity is its key: on a case-insensitive host, TypeScript keeps the spelling an
  // import uses, so a generated file or a declaration reached under other capitals than the
  // planner's is still that file.
  const generatedKeys = new Set([...generated.keys()].map(key));
  const isGenerated = (file: string) => generatedKeys.has(key(file));
  // A relative import can reach a project-local node_modules under other capitals, which
  // TypeScript doesn't mark external; keys use the host's separators.
  const inDependency = (file: string) => key(file).split(sep).includes("node_modules");

  if (sources.filesystem) {
    const diagnostics: ts.Diagnostic[] = [];

    for (const declaration of sources.declarations) {
      const source = program.getSourceFile(declaration.file)!;

      diagnostics.push(...program.getSyntacticDiagnostics(source), ...semanticDiagnostics(source));
    }

    if (diagnostics.length > 0) {
      throw new Error(
        ts.formatDiagnostics(diagnostics, {
          getCanonicalFileName: (name) => name,
          getCurrentDirectory: () => dirname(sources.configFile),
          getNewLine: () => "\n",
        }),
      );
    }
  }

  // A redirect source with a parent loads its copy only when it first redirects, so its hoisted
  // record can't carry the native options read from that copy.
  for (const declaration of sources.declarations) {
    if (!declaration.target || !declaration.parent) {
      continue;
    }

    for (const step of declaration.steps) {
      if (["providers", "data", "runGuardsAndResolvers"].includes(step.name)) {
        fail(
          step.call,
          `A redirect with a parent can't use .${step.name}: its record is hoisted into the eager table and would load its route copy`,
        );
      }
    }
  }

  const checker = program.getTypeChecker();

  const entry = program.getSourceFile(sources.factoryEntry)!;
  const entryModule = checker.getSymbolAtLocation(entry)!;
  const exportedFactory = checker
    .getExportsOfModule(entryModule)
    .find((symbol) => symbol.name === "defineRoute")!;
  let concreteFactory = exportedFactory;

  if (exportedFactory.flags & ts.SymbolFlags.Alias) {
    concreteFactory = checker.getAliasedSymbol(exportedFactory);
  }

  // Anchor the public export's declaration independently of application paths,
  // which can also redirect imports inside the concrete public type entry.
  const canonicalOptions = { ...sources.parsed.options, paths: undefined, baseUrl: undefined };
  const anchor = await (canonical ?? new AnchorState()).anchor(
    sources.factoryEntry,
    ["defineRoute"],
    canonicalOptions,
  );
  const canonicalFactory = anchor.get("defineRoute");
  const anchors = passAnchors();

  // Prove both the concrete module boundary and the final native alias identity.
  for (const declaration of sources.declarations) {
    const call = chainOf(program, declaration).root;

    if (declaration.extension) {
      await authenticateExtension(
        call,
        sources,
        program,
        host,
        concreteFactory,
        canonicalFactory,
        anchors,
      );

      continue;
    }

    const importedFactory = checker.getSymbolAtLocation(call.expression);
    let actualFactory = importedFactory;

    if (importedFactory && importedFactory.flags & ts.SymbolFlags.Alias) {
      actualFactory = checker.getAliasedSymbol(importedFactory);
    }

    if (
      !actualFactory?.declarations?.length ||
      actualFactory !== concreteFactory ||
      actualFactory.declarations.length !== canonicalFactory?.length
    ) {
      fail(call, "Factory binding does not resolve to the concrete defineRoute export");
    }

    for (let index = 0; index < actualFactory.declarations.length; index += 1) {
      const actual = actualFactory.declarations[index];
      const canonical = canonicalFactory[index];
      const actualFile = await realpath(actual.getSourceFile().fileName);

      if (
        actualFile !== canonical.file ||
        actual.kind !== canonical.kind ||
        actual.pos !== canonical.pos ||
        actual.end !== canonical.end
      ) {
        fail(call, "Factory binding is not the concrete defineRoute declaration");
      }
    }
  }

  const globalTargets = new Set([key(resolve(sources.output, "routes.generated.ts"))]);

  const serverAggregate = key(resolve(sources.output, "server.generated.ts"));
  const rendering = key(resolve(sources.output, "ssr.generated.ts"));

  if (sources.launch) {
    globalTargets.add(serverAggregate);
    globalTargets.add(rendering);
  }

  const declarations = new Map<string, Declaration>();

  for (const declaration of sources.declarations) {
    declarations.set(key(declaration.file), declaration);
  }

  // A declaration module has exactly its default export.
  for (const declaration of sources.declarations) {
    const source = program.getSourceFile(declaration.file)!;

    for (const statement of source.statements) {
      if (exportsBesidesDefault(statement)) {
        fail(statement, "Route declaration module may only default-export its route");
      }
    }
  }

  const verbatim = sources.parsed.options.verbatimModuleSyntax === true;
  const scanned: ts.SourceFile[] = [];

  for (const source of program.getSourceFiles()) {
    if (
      !inDependency(source.fileName) &&
      !program.isSourceFileFromExternalLibrary(source) &&
      !program.isSourceFileDefaultLibrary(source)
    ) {
      scanned.push(source);
    }
  }

  const runtime = new RuntimeGraph(program, host, inDependency);
  const outside: string[] = [];

  // Authored files first, so an authored import is reported at the author's line rather
  // than through the copy that repeats it.
  scanned.sort((a, b) => Number(isGenerated(a.fileName)) - Number(isGenerated(b.fileName)));

  // The import rule: a declaration module is imported only by its child, as that child's
  // parent default import; nothing else in the program may reference it in any form, except
  // an extension route's own copy, by an erased default import, and, in Launch mode, the
  // server aggregate, by a default import of a route with a server-only step.
  function importRule(source: ts.SourceFile, reference: ModuleReference, target: string): void {
    const declaration = declarations.get(key(target));

    if (!declaration) {
      return;
    }

    const file = key(source.fileName);
    const importer = declarations.get(file);
    const statement = reference.specifier?.parent;
    const clause = statement && ts.isImportDeclaration(statement) && statement.importClause;
    const defaultOnly = !!clause && !!clause.name && !clause.namedBindings;
    const serverSteps = declaration.steps.some((step) => step.serverOnly);

    if (
      generatedKeys.has(file) &&
      file === key(resolve(dirname(declaration.file), "route.generated.ts")) &&
      seedsCopy(declaration) &&
      defaultOnly &&
      clause.isTypeOnly
    ) {
      return;
    }

    if (
      sources.launch &&
      generatedKeys.has(file) &&
      file === serverAggregate &&
      serverSteps &&
      defaultOnly &&
      !clause.isTypeOnly
    ) {
      return;
    }

    if (
      importer?.parent === declaration &&
      importer.parentImport &&
      statement &&
      ts.isImportDeclaration(statement) &&
      statement.getStart(source) === importer.parentImport.getStart(importer.source) &&
      !statement.importClause?.isTypeOnly &&
      statement.importClause?.name &&
      !statement.importClause.namedBindings
    ) {
      return;
    }

    if (generatedKeys.has(file)) {
      failAt(
        source,
        reference.position,
        `Generated file imports a route declaration: ${reference.text}`,
      );
    }

    const destination = importSpecifier(
      source.fileName,
      resolve(dirname(declaration.file), "destination.generated.ts"),
    );

    failAt(
      source,
      reference.position,
      `Import of a route declaration: ${reference.text}. Import its destination from ${destination} instead.`,
    );
  }

  const rootKeys = sources.roots.map(key);
  // Resolution depends only on the mode, the containing directory and the name (TypeScript's
  // own cache key), so this pass resolves each once and replays its probed candidates.
  const resolutions = new Map<
    string,
    { resolved: ts.ResolvedModuleFull | undefined; candidates: ReadonlySet<string> }
  >();

  for (const source of scanned) {
    if (!isGenerated(source.fileName)) {
      await auditPath(source.fileName);
    }

    for (const reference of moduleReferences(source, verbatim)) {
      if (reference.computed) {
        failAt(source, reference.position, `Computed module specifier: ${reference.text}`);
      }

      if (reference.form === "reference") {
        importRule(source, reference, resolve(dirname(source.fileName), reference.text));

        continue;
      }

      const specifier = reference.specifier!;
      const name = specifier.text;
      let mode = program.getModeForUsageLocation(source, specifier);

      if (reference.form === "require" || reference.form === "import =") {
        mode = ts.ModuleKind.CommonJS;
      }

      const cacheKey = JSON.stringify([mode, dirname(source.fileName), name]);
      let resolution = resolutions.get(cacheKey);

      if (!resolution) {
        const probed = new Set<string>();
        const resolutionHost: ts.ModuleResolutionHost = {
          ...host,
          // Omit the optional directory shortcut so native resolution probes files
          // even below absent directories. Observe only; never invent existence.
          directoryExists: undefined,
          fileExists(file) {
            probed.add(resolve(file));

            return host.fileExists(file);
          },
        };
        const found = ts.resolveModuleName(
          name,
          source.fileName,
          sources.parsed.options,
          resolutionHost,
          undefined,
          undefined,
          mode,
        ).resolvedModule;

        if (found) {
          // A real resolved module wins over earlier failed search candidates.
          probed.clear();
          probed.add(resolve(found.resolvedFileName));
        }

        resolution = { resolved: found, candidates: probed };
        resolutions.set(cacheKey, resolution);
      }

      const { resolved, candidates } = resolution;
      const file = resolved?.resolvedFileName;

      // The SSR entry's only relative import shares the HTTP application's binding.
      // A module suffix can otherwise select a different, type-compatible application.
      if (
        sources.launch &&
        key(source.fileName) === rendering &&
        name.startsWith("./") &&
        (!file || key(file) !== serverAggregate)
      ) {
        fail(
          specifier,
          "Generated payload import must resolve to the generated server application",
        );
      }

      if (file && obsolete.has(file)) {
        fail(specifier, `Generated import is not a retained owned target: ${name}`);
      }

      for (const candidate of candidates) {
        const id = key(candidate);
        const facadeTarget =
          colocatedFiles.has(basename(id)) &&
          !inDependency(id) &&
          rootKeys.some((root) => contains(root, id));

        if ((facadeTarget || globalTargets.has(id)) && !generatedKeys.has(id)) {
          fail(specifier, `Generated import is not a retained owned target: ${name}`);
        }
      }

      // A require() names whatever its runtime finds; only TypeScript's own module forms
      // must resolve.
      if (!file && reference.form !== "require") {
        const symbol = checker.getSymbolAtLocation(specifier);
        const declaredAmbient = symbol?.declarations?.some(
          (node) => ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name),
        );

        // Let the native checker resolve exact/pattern ambient declarations.
        // Unknown/error placeholders have no actual declared module binding.
        if (!symbol || !(symbol.flags & ts.SymbolFlags.Module) || !declaredAmbient) {
          fail(specifier, `Unresolved import: ${name}`);
        }
      }

      if (file) {
        importRule(source, reference, resolve(file));
      }

      if (file && !inDependency(file) && !isGenerated(file)) {
        await auditPath(file);
      }

      if (reference.edge || reference.form === "dynamic import") {
        for (const target of runtime.runs(resolved).targets) {
          if (!program.getSourceFile(target)) {
            outside.push(target);
          }
        }
      }
    }
  }

  // The runtime files the program's modules execute that the program doesn't hold, such as a
  // `.js` behind its `.d.ts` without allowJs or a `.cjs` behind its `.d.cts`, and those they
  // execute in turn, are application code too: the import rule binds them.
  const walked = new Set<string>();

  while (outside.length > 0) {
    const file = outside.pop()!;

    if (walked.has(file)) {
      continue;
    }

    walked.add(file);

    const source = runtime.source(file);

    for (const reference of moduleReferences(source, verbatim)) {
      const resolved = runtime.resolve(source, reference);

      if (resolved && !resolved.isExternalLibraryImport) {
        importRule(source, reference, resolve(resolved.resolvedFileName));
      }

      if (reference.edge || reference.form === "dynamic import") {
        for (const target of runtime.runs(resolved).targets) {
          if (!program.getSourceFile(target)) {
            outside.push(target);
          }
        }
      }
    }
  }

  function typeWitness(declaration: Declaration, name: string): ts.Type {
    const source = program.getSourceFile(declaration.file)!;
    const module = checker.getSymbolAtLocation(source)!;
    let symbol = checker.getExportsOfModule(module).find((value) => value.name === "default")!;

    if (symbol.flags & ts.SymbolFlags.Alias) {
      symbol = checker.getAliasedSymbol(symbol);
    }

    const type = checker.getTypeOfSymbolAtLocation(symbol, source);
    const witness = type.getProperty(name);

    if (!witness) {
      fail(source, `Cannot infer route ${name} for redirect compatibility`);
    }

    return checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(witness, source));
  }

  function entryType(type: ts.Type, key: string, node: ts.Node): ts.Type {
    const property = type.getProperty(key);

    if (!property) {
      fail(node, `Redirect input key is not declared: ${key}`);
    }

    return checker.getTypeOfSymbolAtLocation(property, node);
  }

  for (const declaration of sources.declarations) {
    if (!declaration.target) {
      continue;
    }

    const redirect = declaration.config.get("redirect")!;
    const redirectCall = chainOf(program, declaration).calls.find(
      (call) => (call.expression as ts.PropertyAccessExpression).name.text === "redirect",
    )!;
    const fields = properties(redirectCall.arguments[0], "Redirect");
    const sourceParams = typeWitness(declaration, "__params");
    const targetParams = typeWitness(declaration.target, "__params");
    const mapping = fields.get("params");
    let supplied: Map<string, ts.Expression> | undefined;

    if (mapping) {
      supplied = properties(mapping, "Redirect params");

      for (const key of supplied.keys()) {
        if (!targetParams.getProperty(key)) {
          fail(mapping, `Unknown redirect mapping key: ${key}`);
        }
      }
    }

    for (const targetKey of targetParams.getProperties()) {
      let sourceKey = targetKey.name;

      if (supplied) {
        const expression = supplied.get(targetKey.name);

        if (!expression || !ts.isStringLiteral(expression)) {
          fail(mapping!, `Missing/nonliteral redirect mapping: ${targetKey.name}`);
        }

        sourceKey = expression.text;
      }

      const from = entryType(sourceParams, sourceKey, redirect);
      const to = checker.getTypeOfSymbolAtLocation(targetKey, redirect);

      if (!checker.isTypeAssignableTo(from, to)) {
        fail(redirect, `Incompatible logical redirect params: ${sourceKey} -> ${targetKey.name}`);
      }
    }

    // Every search key is optional when writing a URL, so only replacement values need checking.
    const targetSearch = typeWitness(declaration.target, "__search");
    const search = fields.get("search");
    const fragment = fields.get("fragment");

    if (!search || !fragment) {
      fail(redirect, "Redirect requires search and fragment policies");
    }

    const policy = properties(search, "Redirect search");
    const mode = policy.get("mode");

    if (
      !mode ||
      !ts.isStringLiteral(mode) ||
      !["drop", "preserve", "replace"].includes(mode.text)
    ) {
      fail(search, "Invalid redirect search mode");
    }

    for (const key of policy.keys()) {
      if (key !== "mode" && (mode.text !== "replace" || key !== "values")) {
        fail(search, `Unknown redirect search policy key: ${key}`);
      }
    }

    const fragmentPolicy = properties(fragment, "Redirect fragment");
    const fragmentMode = fragmentPolicy.get("mode");

    if (
      !fragmentMode ||
      !ts.isStringLiteral(fragmentMode) ||
      !["preserve", "drop", "replace"].includes(fragmentMode.text)
    ) {
      fail(fragment, "Invalid redirect fragment mode");
    }

    for (const key of fragmentPolicy.keys()) {
      if (key !== "mode" && (fragmentMode.text !== "replace" || key !== "value")) {
        fail(fragment, `Unknown redirect fragment policy key: ${key}`);
      }
    }

    if (fragmentMode.text === "replace") {
      const value = fragmentPolicy.get("value");
      const targetFacts = properties(
        chainOf(program, declaration.target).root.arguments[1],
        "URL facts",
      );
      const names = targetFacts.get("fragments");

      if (!value || !names) {
        fail(fragment, "Fragment replacement requires a destination-declared name");
      }

      const allowed = checker.getIndexTypeOfType(
        checker.getTypeAtLocation(names),
        ts.IndexKind.Number,
      );

      if (!allowed || !checker.isTypeAssignableTo(checker.getTypeAtLocation(value), allowed)) {
        fail(value, "Redirect replacement fragment is not declared by its destination");
      }
    }

    if (mode.text === "replace") {
      const values = policy.get("values");

      if (!values) {
        fail(search, "Redirect replacement requires values");
      }

      const type = checker.getTypeAtLocation(values);

      for (const key of type.getProperties()) {
        const targetKey = targetSearch.getProperty(key.name);

        if (!targetKey) {
          fail(values, `Unknown/incompatible redirect replacement key: ${key.name}`);
        }

        // Replacements use the write type, `Value | undefined`: undefined omits the key, even
        // one that reads a fallback, so only the other constituents must be codec values.
        const supplied = checker.getTypeOfSymbolAtLocation(key, values);
        const target = checker.getTypeOfSymbolAtLocation(targetKey, values);
        let constituents = [supplied];

        if (supplied.isUnion()) {
          constituents = supplied.types;
        }

        for (const constituent of constituents) {
          if (
            !(constituent.flags & ts.TypeFlags.Undefined) &&
            !checker.isTypeAssignableTo(constituent, target)
          ) {
            fail(values, `Unknown/incompatible redirect replacement key: ${key.name}`);
          }
        }
      }
    }
  }

  // Native Bundler resolution must preserve the discovered lazy component identity, in the global
  // table and in every children table. Their other lazy imports name generated files, a
  // children table or the copy of a redirect source with a parent, without an extension (§11),
  // and must resolve to the file they name. A table no program file imports is checked from its
  // desired text.
  const pages = new Set<string>();
  const lazyTargets = new Set<string>();

  for (const declaration of sources.declarations) {
    if (declaration.page) {
      pages.add(key(declaration.page));
    }

    if (declaration.target && declaration.parent) {
      lazyTargets.add(key(resolve(dirname(declaration.file), "route.generated.ts")));
    }
  }

  const tables = [resolve(sources.output, "routes.generated.ts")];

  for (const file of generated.keys()) {
    if (basename(file) === "children.generated.ts") {
      lazyTargets.add(key(file));
      tables.push(file);
    }
  }

  const promises: Promise<void>[] = [];

  for (const table of tables) {
    const text = generated.get(table);
    let source = program.getSourceFile(table);

    if (!source && text !== undefined) {
      source = ts.createSourceFile(table, text, ts.ScriptTarget.Latest, true);
    }

    if (!source) {
      continue;
    }

    function visit(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const name = node.arguments[0].text;
        const resolved = resolveModule(name, table, { options: sources.parsed.options, host });
        // On Windows, path.relative ignores case, so a generated specifier can spell the target
        // under the table's capitals rather than the planner's.
        const named = key(`${resolve(dirname(table), name)}.ts`);

        if (lazyTargets.has(named)) {
          if (!resolved || key(resolved) !== named) {
            fail(node, `Lazy import does not resolve to its generated target: ${name}`);
          }

          return;
        }

        if (!resolved || !pages.has(key(resolved))) {
          fail(node, `Lazy page import does not resolve to its discovered component: ${name}`);
        }

        promises.push(realpath(resolved).then(() => undefined));
      }

      ts.forEachChild(node, visit);
    }

    visit(source);
  }

  await Promise.all(promises);

  validateCopies(sources, generatedKeys, validation, globalTargets, runtime);
}

// Any export other than the default one: named exports (value or type), `export *`,
// `export =` and re-exports. An empty `export {}` exports nothing.
function exportsBesidesDefault(statement: ts.Statement): boolean {
  if (ts.isExportAssignment(statement)) {
    return statement.isExportEquals === true;
  }

  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;

    return (
      statement.moduleSpecifier !== undefined ||
      !clause ||
      !ts.isNamedExports(clause) ||
      clause.elements.length > 0
    );
  }

  if (ts.isNamespaceExportDeclaration(statement)) {
    return true;
  }

  if (!ts.canHaveModifiers(statement)) {
    return false;
  }

  const modifiers = ts.getModifiers(statement) ?? [];

  return (
    modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
    !modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
  );
}

/**
 * The checks of the generated copies over the runtime import graph: neither copy keeps a
 * runtime import of a server module; nothing a destination copy imports reaches a generated
 * file or a declaration module; nothing a route copy imports reaches a route copy, a shared
 * file or a declaration module. Then every copy must type-check; its diagnostics point at
 * the declaration's line. `generated` and `shared` hold the validation host's keys.
 */
function validateCopies(
  sources: Sources,
  generated: ReadonlySet<string>,
  validation: ReturnType<typeof createValidationProgram>,
  shared: ReadonlySet<string>,
  graph: RuntimeGraph,
): void {
  const { program, key, semanticDiagnostics } = validation;
  const base = dirname(sources.configFile);
  const declared = new Set(sources.declarations.map((declaration) => key(declaration.file)));

  function label(file: string): string {
    return relative(base, file).split(sep).join("/");
  }

  // Lines past the declaration's own are the copy's generated tail.
  function aligned(declaration: Declaration, line: number): boolean {
    let lines = declaration.source.getLineStarts().length;

    if (/\r?\n$/.test(declaration.source.text)) {
      lines -= 1;
    }

    return line < lines;
  }

  function location(declaration: Declaration, copy: string, position: number): string {
    const source = graph.source(copy);
    const { line, character } = source.getLineAndCharacterOfPosition(position);

    if (aligned(declaration, line)) {
      return `${declaration.file}:${line + 1}:${character + 1}`;
    }

    return `${copy}:${line + 1}:${character + 1}`;
  }

  function hop(edge: Edge, file: string): string {
    const line = graph
      .source(edge.from)
      .getLineAndCharacterOfPosition(edge.reference.position).line;

    return `${label(file)}:${line + 1}`;
  }

  function chain(
    declaration: Declaration,
    found: { readonly chain: readonly Edge[]; readonly target: string },
  ): { text: string; edge: string } {
    const hops: string[] = [];

    for (let index = 0; index < found.chain.length; index += 1) {
      const edge = found.chain[index];
      let file = edge.from;

      // The copy's lines are the declaration's.
      if (index === 0) {
        file = declaration.file;
      }

      hops.push(`${hop(edge, file)} (${edge.kind})`);
    }

    const last = found.chain[found.chain.length - 1];
    let lastFile = last.from;

    if (found.chain.length === 1) {
      lastFile = declaration.file;
    }

    return { text: [...hops, label(found.target)].join(" → "), edge: hop(last, lastFile) };
  }

  // Route copies and children tables: a children table imports copies, so a copy reaching
  // one would be a cycle.
  const routeModules = new Set<string>();

  for (const file of generated) {
    if (basename(file) === "route.generated.ts" || basename(file) === "children.generated.ts") {
      routeModules.add(file);
    }
  }

  for (const declaration of sources.declarations) {
    const directory = dirname(declaration.file);
    const destinationCopy = resolve(directory, "destination.generated.ts");
    const routeCopy = resolve(directory, "route.generated.ts");
    let parentDestination: string | undefined;
    let parentCopy: string | undefined;

    if (declaration.parent) {
      parentDestination = key(
        resolve(dirname(declaration.parent.file), "destination.generated.ts"),
      );
      parentCopy = key(resolve(dirname(declaration.parent.file), "route.generated.ts"));
    }

    // Server modules (D5): the copies are browser code.
    for (const copy of [destinationCopy, routeCopy]) {
      for (const edge of graph.edges(copy)) {
        const text = edge.reference.text;

        if (
          text.startsWith("node:") ||
          (edge.resolved && /\.server\./.test(basename(edge.resolved)))
        ) {
          throw new Error(
            `${location(declaration, copy, edge.reference.position)}: Browser route copy imports a server module: ${text}. Use \`import type\` for types.`,
          );
        }
      }
    }

    // URL facts modules reach no generated file and no declaration module.
    for (const edge of graph.edges(destinationCopy)) {
      if (edge.targets.length === 1 && key(edge.targets[0]) === parentDestination) {
        continue;
      }

      const found = graph.path(
        edge,
        (file) => {
          const id = key(file);

          return generated.has(id) || shared.has(id) || declared.has(id);
        },
        () => false,
      );

      if (found) {
        const { text, edge: last } = chain(declaration, found);

        throw new Error(
          `${location(declaration, destinationCopy, edge.reference.position)}: URL facts import reaches a generated file: ${text}. URL fact modules may import only packages and other non-generated modules; make ${last} \`import type\` if it only needs types.`,
        );
      }
    }

    // A route copy's own imports reach destinations at most: destination files can't reach
    // back, so the walk stops there. Its parent's copy is the one route module it may import;
    // no authored declaration is reachable.
    for (const edge of graph.edges(routeCopy)) {
      if (edge.targets.length === 1 && key(edge.targets[0]) === parentCopy) {
        continue;
      }

      const found = graph.path(
        edge,
        (file) => {
          const id = key(file);

          return routeModules.has(id) || shared.has(id) || declared.has(id);
        },
        (file) => {
          const id = key(file);

          return basename(id) === "destination.generated.ts" && generated.has(id);
        },
      );

      if (found) {
        const { text, edge: last } = chain(declaration, found);

        throw new Error(
          `${location(declaration, routeCopy, edge.reference.position)}: Route copy import reaches a generated route module: ${text}. Import a destination.generated.js for URLs, or make ${last} \`import type\` if it only needs types.`,
        );
      }
    }
  }

  const messages: string[] = [];

  for (const declaration of sources.declarations) {
    const directory = dirname(declaration.file);

    for (const [copy, kind] of [
      [resolve(directory, "destination.generated.ts"), "destination copy"],
      [resolve(directory, "route.generated.ts"), "route copy"],
    ] as const) {
      const source = program.getSourceFile(copy)!;
      const diagnostics = [
        ...program.getSyntacticDiagnostics(source),
        ...semanticDiagnostics(source),
      ];

      for (const diagnostic of diagnostics) {
        let text = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");

        // Translated segments are $localize messages; their types come from @angular/localize.
        if (diagnostic.code === 2304 && text.includes("'$localize'")) {
          text += "; add @angular/localize to compilerOptions.types";
        }

        messages.push(
          `${location(declaration, copy, diagnostic.start ?? 0)}: TS${diagnostic.code}: ${text} (in its generated ${kind})`,
        );
      }
    }
  }

  if (messages.length > 0) {
    throw new Error(messages.join("\n"));
  }
}
