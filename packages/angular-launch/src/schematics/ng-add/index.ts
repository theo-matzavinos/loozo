import type { Rule, Tree } from "@angular-devkit/schematics";
import { readWorkspace, writeWorkspace } from "@schematics/angular/utility";
import { addDependency, DependencyType } from "@schematics/angular/utility/dependency";
import { JSONFile } from "@schematics/angular/utility/json-file";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { message, validateLaunchOptions, type JsonObject } from "../../builders/launch-options.js";
import {
  addCheckConfiguration,
  addIgnoreLine,
  appendInclude,
  checkPlannedFiles,
  checkSharedAppTsconfig,
  checkTargetKeys,
  configureTargets,
  ignoreLine,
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
  name: "@loozo/angular-launch",
  builders: {
    application: "@loozo/angular-launch:application",
    serve: "@loozo/angular-launch:serve",
  },
  checkConfiguration: "check",
};

const routerBuilders = {
  application: "@loozo/angular-router:application",
  serve: "@loozo/angular-router:serve",
};

const router = "@loozo/angular-router";
const readme = "https://github.com/theo-matzavinos/loozo/tree/main/packages/angular-launch";
const routerReadme = "https://github.com/theo-matzavinos/loozo/tree/main/packages/angular-router";

export default function ngAdd({ project: name }: NgAddOptions): Rule {
  return async (tree, context) => {
    const workspace = await readWorkspace(tree);
    const { selection, layout, pin, include, checkConfiguration, ignore } = await validate(
      owner,
      name,
      () => {
        checkTargetKeys(owner, tree);

        const selection = selectProject(owner, {
          workspace,
          name,
          accepted: {
            application: [
              stockBuilders.application,
              routerBuilders.application,
              owner.builders.application,
            ],
            serve: [stockBuilders.serve, routerBuilders.serve, owner.builders.serve],
          },
        });

        checkServerRendering(selection);
        checkRouterOnlyOptions(selection);
        checkPackageName(tree);

        // Launch generation reads the app tsconfig unless the build names another.
        const layout = resolveLayout(owner, tree, {
          selection,
          defaultTsconfig: (appTsconfig) => appTsconfig,
        });

        // Launch creates no generation tsconfig; .prettierignore is the one file it may create.
        checkPlannedFiles(owner, layout, []);
        checkLaunchOptions(selection, layout);

        const pin = routerPin(tree);
        const include = needsInclude(owner, tree, layout);

        // Only the include edit reaches other projects; a run that doesn't need it can't.
        if (include) {
          checkSharedAppTsconfig(owner, workspace, { name, layout });
        }

        return {
          selection,
          layout,
          pin,
          include,
          checkConfiguration: needsCheckConfiguration(owner, selection.build),
          ignore: needsIgnoreLine(owner, tree),
        };
      },
    );

    configureTargets(owner, selection, layout);

    if (checkConfiguration) {
      addCheckConfiguration(owner, selection.build);
    }

    await writeWorkspace(tree, workspace);

    if (include) {
      appendInclude(tree, layout);
    }

    if (ignore) {
      addIgnoreLine(tree);
    }

    context.logger.info(nextSteps(name, layout, selection.build.defaultConfiguration));

    // An unchanged pin is a no-op: addDependency queues no install for it.
    return addDependency(router, pin.version, { type: pin.type });
  };
}

// Launch renders on the server, so the build needs Angular SSR's entries and server output.
function checkServerRendering({ name, build }: Selection): void {
  const options = build.options ?? {};
  const ssr = options["ssr"];
  const hasEntries =
    isPath(options["server"]) &&
    typeof ssr === "object" &&
    ssr !== null &&
    !Array.isArray(ssr) &&
    isPath(ssr["entry"]);

  if (!hasEntries) {
    const retry = `run \`ng add @angular/ssr --project ${name}\`, then \`ng add ${owner.name} --project ${name}\` again`;

    // Angular's SSR schematic recognizes only its own application builder.
    if (build.builder !== stockBuilders.application) {
      refuse(
        owner,
        `Launch needs Angular SSR on "${name}": build.options needs server and ssr.entry, and Angular's SSR schematic doesn't recognize ${build.builder}. Restore them, or set build back to ${stockBuilders.application} and serve to ${stockBuilders.serve}, ${retry}.`,
      );
    }

    refuse(
      owner,
      `Launch needs Angular SSR on "${name}": build.options needs server and ssr.entry. ${capitalized(retry)}.`,
    );
  }

  if (options["outputMode"] !== "server") {
    refuse(
      owner,
      `Launch needs server output on "${name}": set build.options.outputMode to "server", then run \`ng add ${owner.name} --project ${name}\` again.`,
    );
  }
}

function isPath(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function capitalized(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

// selectProject already refuses autoDefineRoutes in a configuration.
function checkRouterOnlyOptions({ build }: Selection): void {
  if (build.options !== undefined && Object.hasOwn(build.options, "autoDefineRoutes")) {
    refuse(
      owner,
      `build.options sets autoDefineRoutes, a router option Launch's builder doesn't take. Remove it, or set the app up by hand.`,
    );
  }
}

// The generated app identity includes the workspace package's name.
function checkPackageName(tree: Tree): void {
  const name = tree.exists("package.json")
    ? new JSONFile(tree, "package.json").get(["name"])
    : undefined;

  if (typeof name !== "string" || name.trim() === "") {
    refuse(
      owner,
      `the workspace's package.json needs a "name": Launch's app identity includes it.`,
    );
  }
}

/**
 * Launch's builder option rules, on what each build reads after setup: the base options with the
 * layout filled in, and each configuration over them.
 */
function checkLaunchOptions({ build }: Selection, layout: Layout): void {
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
      validateLaunchOptions(options);
    } catch (error) {
      refuse(owner, `${where}: ${message(error)}.`);
    }
  }
}

interface Pin {
  readonly version: string;
  readonly type: DependencyType.Default | DependencyType.Dev;
}

/**
 * The exact router Launch pins, in the section the app already declares it in. A matching peer
 * declaration stays, and the app gets a direct one beside it.
 */
function routerPin(tree: Tree): Pin {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  );
  const version = (manifest as { peerDependencies?: Record<string, string> }).peerDependencies?.[
    router
  ];

  if (version === undefined) {
    throw new Error(`${owner.name}'s package.json doesn't pin ${router}.`);
  }

  const declared = (section: string): unknown =>
    new JSONFile(tree, "package.json").get([section, router]);
  const dependency = declared("dependencies");
  const dev = declared("devDependencies");
  const peer = declared("peerDependencies");
  const optional = declared("optionalDependencies");

  // npm lets an optional declaration override a direct one, whatever the pin says.
  if (optional !== undefined) {
    refuse(
      owner,
      `package.json declares ${router} in optionalDependencies, which npm lets override the exact pin. Remove it, and keep the router in one of dependencies or devDependencies.`,
    );
  }

  if (dependency !== undefined && dev !== undefined) {
    refuse(
      owner,
      `package.json declares ${router} in both dependencies and devDependencies. Keep one of them.`,
    );
  }

  if (peer !== undefined && peer !== version) {
    refuse(
      owner,
      `package.json's peerDependencies declare ${router} ${String(peer)}; Launch pins ${version}. Set it to ${version}.`,
    );
  }

  return { version, type: dev === undefined ? DependencyType.Default : DependencyType.Dev };
}

function nextSteps(name: string, layout: Layout, defaultConfiguration: string | undefined): string {
  const { sourceRoot, scanRoot, outDirectory } = layout;
  // check sits over the options alone, so CI names the default configuration ng build uses too.
  const check =
    defaultConfiguration === undefined
      ? owner.checkConfiguration
      : `${defaultConfiguration},${owner.checkConfiguration}`;

  return [
    `Next steps for "${name}":`,
    `  1. Declare the context on the root route, ${scanRoot}/route.ts, and procedures on your routes:`,
    `     ${readme}#1-declare-the-context-on-the-root-route`,
    `     ${readme}#2-declare-procedures-on-a-route`,
    `  2. Wire the browser and server apps to the generated files in ${posix.join(outDirectory, "/")}: the routes,`,
    `     provideLaunchServer and the server.ts handler:`,
    `     ${readme}#4-wire-the-browser-and-server-apps`,
    `     Launch's setup is for standalone apps; an NgModule app converts first with`,
    `     ng generate @angular/core:standalone-migration.`,
    `     In ${sourceRoot}/app/app.routes.server.ts, set RenderMode.Server on every server route that`,
    `     matches a page whose procedures read the request; prerendering runs them once, at build time.`,
    `     ng add @angular/ssr writes a "**" route with RenderMode.Prerender.`,
    `     The root component's template needs a <router-outlet />; a standalone root component also`,
    `     needs RouterOutlet (from "@angular/router") in its imports.`,
    `  3. Run \`ng build ${name}\`, then commit ${scanRoot}/ and the generated files.`,
    `     Run \`ng run ${name}:build:${check}\` in CI.`,
    `  4. ESLint flat config: add { ignores: ["${ignoreLine}"] } as an object of its own.`,
    `     See ${routerReadme}#formatters-and-linters`,
    `  If installing packages fails, run your package manager's install again; re-running ng add won't.`,
    `  If it fails because the lockfile is frozen, as pnpm and Yarn 2+ keep it in CI, run`,
    `  pnpm install --no-frozen-lockfile or yarn install --no-immutable.`,
    `  Setup: ${readme}#setup`,
  ].join("\n");
}
