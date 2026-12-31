import type { Rule, Tree } from "@angular-devkit/schematics";
import { readWorkspace, writeWorkspace } from "@schematics/angular/utility";
import { JSONFile } from "@schematics/angular/utility/json-file";
import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { message, validateRouterOptions, type JsonObject } from "../../src/builders/options.js";
import {
  addCheckConfiguration,
  addIgnoreLine,
  appendInclude,
  checkPlannedFiles,
  checkSharedAppTsconfig,
  checkTargetKeys,
  configureTargets,
  ignoreLine,
  isDirectory,
  isWithin,
  needsCheckConfiguration,
  needsIgnoreLine,
  needsInclude,
  refuse,
  resolveLayout,
  selectProject,
  stockBuilders,
  validate,
  type Layout,
  type Owner,
  type Selection,
} from "../setup.js";

export interface NgAddOptions {
  readonly project: string;
}

const owner: Owner = {
  name: "@loozo/angular-router",
  builders: {
    application: "@loozo/angular-router:application",
    serve: "@loozo/angular-router:serve",
  },
  checkConfiguration: "ci",
};

const launchApplication = "@loozo/angular-launch:application";
const readme = "https://github.com/theo-matzavinos/loozo/tree/main/packages/angular-router";

export default function ngAdd({ project: name }: NgAddOptions): Rule {
  return async (tree, context) => {
    const workspace = await readWorkspace(tree);
    const build = workspace.projects.get(name)?.targets.get("build");
    // Read before setup fills in the generation options; it leaves autoDefineRoutes as it is.
    const explicit = build?.options?.["autoDefineRoutes"] === false;

    if (build?.builder === launchApplication) {
      refuse(owner, `@loozo/angular-launch already generates routes for "${name}"; nothing to do.`);
    }

    const { selection, layout, routesTsconfig, include, checkConfiguration, ignore } =
      await validate(owner, name, () => {
        checkTargetKeys(owner, tree);

        const selection = selectProject(owner, {
          workspace,
          name,
          accepted: {
            application: [stockBuilders.application, owner.builders.application],
            serve: [stockBuilders.serve, owner.builders.serve],
          },
        });
        const isDefaultTsconfig = selection.build.options?.["tsconfig"] === undefined;
        const layout = resolveLayout(owner, tree, {
          selection,
          defaultTsconfig: (appTsconfig) =>
            posix.join(posix.dirname(appTsconfig), "tsconfig.routes.json"),
        });
        let routesTsconfig: object | undefined;

        // The default generation tsconfig is a file setup creates; a named one is the app's own.
        checkPlannedFiles(owner, layout, isDefaultTsconfig ? [layout.tsconfig] : []);
        checkRouterOptions(selection, layout);

        if (isDefaultTsconfig) {
          routesTsconfig = missingRoutesTsconfig(tree, layout);
        }

        const include = needsInclude(owner, tree, layout);

        // Only the include edit reaches other projects; a run that doesn't need it can't.
        if (include) {
          checkSharedAppTsconfig(owner, workspace, { name, layout });
        }

        return {
          selection,
          layout,
          routesTsconfig,
          include,
          checkConfiguration: needsCheckConfiguration(owner, selection.build),
          ignore: needsIgnoreLine(owner, tree),
        };
      });

    configureTargets(owner, selection, layout);

    if (checkConfiguration) {
      addCheckConfiguration(owner, selection.build);
    }

    await writeWorkspace(tree, workspace);

    if (routesTsconfig !== undefined) {
      tree.create(layout.tsconfig, `${JSON.stringify(routesTsconfig, null, 2)}\n`);
    }

    if (include) {
      appendInclude(tree, layout);
    }

    if (ignore) {
      addIgnoreLine(tree);
    }

    context.logger.info(nextSteps(selection, layout, explicit));
  };
}

/**
 * The router builder's own option rules, on what each build reads after setup: the base options
 * with the layout filled in, and each configuration over them.
 */
function checkRouterOptions({ build }: Selection, layout: Layout): void {
  const base = {
    ...build.options,
    tsconfig: layout.tsconfig,
    scanDirectories: [...layout.scanDirectories],
    outDirectory: layout.outDirectory,
  } as JsonObject;
  const runs: [string, JsonObject][] = [["build.options", base]];

  for (const [configuration, options] of Object.entries(build.configurations ?? {})) {
    runs.push([`build configuration "${configuration}"`, { ...base, ...options } as JsonObject]);
  }

  for (const [where, options] of runs) {
    try {
      validateRouterOptions(options);
    } catch (error) {
      refuse(owner, `${where}: ${message(error)}.`);
    }
  }
}

/**
 * The default generation tsconfig when it needs creating. An existing file at its path is used
 * only when it's exactly what ng add would write; anything else is the app's own and refuses.
 */
function missingRoutesTsconfig(tree: Tree, layout: Layout): object | undefined {
  const directory = posix.dirname(layout.tsconfig);
  const expected = {
    extends: `./${posix.basename(layout.appTsconfig)}`,
    files: [],
    include: [posix.join(posix.relative(directory, layout.sourceRoot), "**/*.ts")],
  };

  // The file includes only the source root, so a scan directory outside it would find nothing.
  if (!isWithin(layout.sourceRoot, layout.scanRoot)) {
    refuse(
      owner,
      `the scan directory (${layout.scanRoot}) is outside ${layout.sourceRoot}, which the generated ${layout.tsconfig} would include. Set build.options.tsconfig to a generation tsconfig that includes it.`,
    );
  }

  if (isDirectory(tree, layout.tsconfig)) {
    refuse(
      owner,
      `${layout.tsconfig} is a directory; ng add writes that file. Move the directory.`,
    );
  }

  if (!tree.exists(layout.tsconfig)) {
    return expected;
  }

  // Compared as JSON: the parser's objects have no prototype.
  const existing: unknown = JSON.parse(JSON.stringify(new JSONFile(tree, layout.tsconfig).get([])));

  if (!isDeepStrictEqual(existing, expected)) {
    refuse(
      owner,
      `${layout.tsconfig} exists with other content. Set build.options.tsconfig to the generation tsconfig you want, or remove the file.`,
    );
  }

  return undefined;
}

function nextSteps(
  { name, build: { defaultConfiguration } }: Selection,
  layout: Layout,
  explicit: boolean,
): string {
  const { scanRoot } = layout;
  // ci sits over the options alone, so CI names the default configuration ng build uses too.
  const check = defaultConfiguration === undefined ? "ci" : `${defaultConfiguration},ci`;
  const app = posix.join(layout.sourceRoot, "app");
  const page = `a default-exported standalone component, at ${scanRoot}/page.ts ("/")`;
  const declarations = explicit
    ? "your route declarations"
    : "your route declarations, which the build seeds";

  return [
    `Next steps for "${name}":`,
    ...(explicit
      ? [
          `  1. Add a page, ${page}, and its declaration beside it: autoDefineRoutes is false.`,
          `     See ${readme}#explicit-authoring`,
        ]
      : [`  1. Add a page, ${page}.`]),
    `  2. Install the generated routes where your app sets up Angular's router. In a standalone app`,
    `     (a new app's ${app}/app.config.ts), add or replace its provideRouter:`,
    `       import { provideRouter } from "@angular/router";`,
    `       import { routes } from "${layout.routesImport}";`,
    `       provideRouter(routes)`,
    `     The routes import is from ${app}/; adjust it for a file elsewhere. An NgModule app passes`,
    `     the routes to RouterModule.forRoot(routes) in its routing module instead or, without one,`,
    `     adds RouterModule.forRoot(routes) to its root module's imports.`,
    `     The root component's template needs a <router-outlet />; a standalone root component also`,
    `     needs RouterOutlet (from "@angular/router") in its imports.`,
    `  3. Run \`ng build ${name}\`, then commit ${scanRoot}/ (${declarations}) and the generated files.`,
    `     Run \`ng build ${name} --configuration ${check}\` in CI.`,
    `  4. ESLint flat config: add { ignores: ["${ignoreLine}"] } as an object of its own.`,
    `     See ${readme}#formatters-and-linters`,
    `  Setup: ${readme}#setup`,
  ].join("\n");
}
