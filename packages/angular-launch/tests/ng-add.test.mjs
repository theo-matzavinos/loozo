// Runs the built ng-add (dist/) against workspaces made by Angular's own schematics.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { SchematicTestRunner } from "@angular-devkit/schematics/testing";

const collection = fileURLToPath(new URL("../dist/schematics/collection.json", import.meta.url));
const routerCollection = fileURLToPath(
  new URL("../../angular-router/dist/node/schematics/collection.json", import.meta.url),
);
const pin = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  .peerDependencies["@loozo/angular-router"];
const router = "@loozo/angular-router";

function createRunner() {
  const runner = new SchematicTestRunner("@loozo/angular-launch", collection);
  const messages = [];

  runner.logger.subscribe((entry) => {
    messages.push(entry.message);
  });

  return { runner, messages };
}

async function createWorkspace(runner, { ssr = true } = {}) {
  let tree = await runner.runExternalSchematic("@schematics/angular", "workspace", {
    name: "workspace",
    version: "22.3.0",
    newProjectRoot: "projects",
  });

  tree = await runner.runExternalSchematic(
    "@schematics/angular",
    "application",
    { name: "app", projectRoot: "", skipTests: true, ssr },
    tree,
  );

  return tree;
}

function snapshot(tree) {
  const files = new Map();

  for (const path of tree.files) {
    files.set(path, tree.read(path));
  }

  return files;
}

function readJson(tree, path) {
  return JSON.parse(tree.readText(path));
}

function editJson(tree, path, edit) {
  const json = readJson(tree, path);

  edit(json);
  tree.overwrite(path, JSON.stringify(json, null, 2));
}

function editAngularJson(tree, edit) {
  editJson(tree, "angular.json", (json) => edit(json.projects));
}

function installs(runner) {
  return runner.tasks.filter((task) => task.name === "node-package");
}

async function assertRefuses(runner, tree, message) {
  const before = snapshot(tree);

  await assert.rejects(runner.runSchematic("ng-add", { project: "app" }, tree), (error) => {
    assert.match(error.message, message);
    assert.match(
      error.message,
      /installed; ng add changed nothing else\. .*`ng add @loozo\/angular-launch --project app`/,
    );

    return true;
  });
  assert.deepEqual(snapshot(tree), before, "a refusal changes no file");
}

describe("ng-add", () => {
  test("shares setup.ts byte for byte with the router", async () => {
    const [own, routers] = await Promise.all([
      readFile(new URL("../src/schematics/setup.ts", import.meta.url)),
      readFile(new URL("../../angular-router/schematics/setup.ts", import.meta.url)),
    ]);

    assert.ok(own.equals(routers), "packages/angular-launch/src/schematics/setup.ts differs");
  });

  test("loads without the router", async () => {
    // With npm the router arrives as Launch's peer during the CLI's install, in the CLI's own
    // process, which can't resolve it yet: the schematic's module graph may only reach the
    // devkit packages Launch depends on and Node's own modules.
    const seen = new Set();
    const bare = new Set();
    const pending = [new URL("../dist/schematics/ng-add/index.js", import.meta.url)];

    while (pending.length > 0) {
      const url = pending.pop();

      if (seen.has(url.href)) {
        continue;
      }

      seen.add(url.href);

      const source = await readFile(url, "utf8");

      // Static imports and re-exports, side-effect imports and dynamic imports.
      for (const match of source.matchAll(
        /^\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']/gm,
      )) {
        const specifier = match[1] ?? match[2] ?? match[3];

        if (specifier.startsWith(".")) {
          pending.push(new URL(specifier, url));
        } else {
          bare.add(specifier);
        }
      }
    }

    assert.ok(seen.size > 2, "the walk follows the schematic's relative imports");

    for (const specifier of bare) {
      assert.match(specifier, /^(node:|@angular-devkit\/schematics|@schematics\/angular\/)/);
    }
  });

  test("sets a server-rendered app up and pins the router", async () => {
    const { runner, messages } = createRunner();
    const result = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner),
    );
    const { build, serve } = readJson(result, "angular.json").projects.app.architect;

    assert.equal(build.builder, "@loozo/angular-launch:application");
    assert.equal(serve.builder, "@loozo/angular-launch:serve");
    assert.equal(build.options.tsconfig, "tsconfig.app.json");
    assert.deepEqual(build.options.scanDirectories, ["src/routes"]);
    assert.equal(build.options.outDirectory, "generated");
    assert.deepEqual(build.configurations.check, { check: true });
    assert.equal(result.exists("tsconfig.routes.json"), false);
    assert.match(result.readText("tsconfig.app.json"), /"generated\/\*\*\/\*\.ts"/);
    assert.equal(result.readText(".prettierignore"), "**/*.generated.ts\n");
    assert.equal(readJson(result, "package.json").dependencies[router], pin);
    assert.equal(installs(runner).length, 1);

    const printed = messages.join("\n");

    assert.match(printed, /src\/routes\/route\.ts/);
    assert.match(printed, /angular-launch#1-declare-the-context-on-the-root-route/);
    assert.match(printed, /angular-launch#2-declare-procedures-on-a-route/);
    assert.match(printed, /angular-launch#4-wire-the-browser-and-server-apps/);
    assert.match(
      printed,
      /In src\/app\/app\.routes\.server\.ts, set RenderMode\.Server on every server route/,
    );
    assert.match(printed, /generated files in generated\//);
    assert.match(printed, /`ng run app:build:production,check` in CI/);
    assert.match(printed, /angular-router#formatters-and-linters/);
    assert.match(printed, /re-running ng add won't/);
    assert.match(printed, /template needs a <router-outlet \/>/);
    assert.match(printed, /needs RouterOutlet \(from "@angular\/router"\) in its imports/);
    assert.match(printed, /pnpm install --no-frozen-lockfile/);
    assert.match(printed, /yarn install --no-immutable/);
    assert.match(printed, /ng generate @angular\/core:standalone-migration/);

    // A second run on the app it set up changes nothing and installs nothing.
    const before = snapshot(result);
    const again = await runner.runSchematic("ng-add", { project: "app" }, result);

    assert.deepEqual(snapshot(again), before);
    assert.equal(installs(runner).length, 0);

    // Without a default configuration, ng build reads the options alone, and so does check.
    const plain = await createWorkspace(runner);

    editAngularJson(plain, (projects) => {
      delete projects.app.architect.build.defaultConfiguration;
    });
    messages.length = 0;
    await runner.runSchematic("ng-add", { project: "app" }, plain);
    assert.match(messages.join("\n"), /`ng run app:build:check` in CI/);
  });

  test("converts a router app and keeps its generation setup", async () => {
    const { runner } = createRunner();
    const routerRunner = new SchematicTestRunner(router, routerCollection);
    const tree = await createWorkspace(runner);

    editAngularJson(tree, (projects) => {
      projects.app.architect.build.options.outDirectory = "artifacts/router";
    });

    const routed = await routerRunner.runSchematic("ng-add", { project: "app" }, tree);
    // Read before Launch runs: the runner can edit the tree it's given.
    const routesTsconfig = routed.readText("tsconfig.routes.json");
    const appTsconfig = routed.readText("tsconfig.app.json");
    const result = await runner.runSchematic("ng-add", { project: "app" }, routed);
    const { build, serve } = readJson(result, "angular.json").projects.app.architect;

    assert.equal(build.builder, "@loozo/angular-launch:application");
    assert.equal(serve.builder, "@loozo/angular-launch:serve");
    assert.equal(build.options.tsconfig, "tsconfig.routes.json");
    assert.equal(build.options.outDirectory, "artifacts/router");
    assert.deepEqual(build.configurations.ci, { check: true });
    assert.deepEqual(build.configurations.check, { check: true });
    assert.equal(result.readText("tsconfig.routes.json"), routesTsconfig);
    assert.equal(result.readText("tsconfig.app.json"), appTsconfig);

    // The scan directory is read from the router's generation tsconfig's directory.
    const nested = await createWorkspace(runner);

    nested.create("config/tsconfig.generation.json", '{ "extends": "../tsconfig.app.json" }\n');
    editAngularJson(nested, (projects) => {
      projects.app.architect.build.options.tsconfig = "config/tsconfig.generation.json";
    });

    const converted = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await routerRunner.runSchematic("ng-add", { project: "app" }, nested),
    );
    const options = readJson(converted, "angular.json").projects.app.architect.build.options;

    assert.equal(options.tsconfig, "config/tsconfig.generation.json");
    assert.deepEqual(options.scanDirectories, ["../src/routes"]);
  });

  test("pins the router in the section the app declares it in", async () => {
    for (const [section, declared, expected, install] of [
      ["dependencies", "0.0.1", { dependencies: pin }, 1],
      ["devDependencies", "0.0.1", { devDependencies: pin }, 1],
      ["dependencies", pin, { dependencies: pin }, 0],
      // A matching peer stays, and the app gets a direct declaration beside it.
      ["peerDependencies", pin, { peerDependencies: pin, dependencies: pin }, 1],
    ]) {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editJson(tree, "package.json", (json) => {
        json[section] = { ...json[section], [router]: declared };
      });

      const result = await runner.runSchematic("ng-add", { project: "app" }, tree);
      const json = readJson(result, "package.json");

      for (const [where, version] of Object.entries(expected)) {
        assert.equal(json[where][router], version, `${section} ${declared}: ${where}`);
      }

      assert.equal(installs(runner).length, install, `${section} ${declared}: installs`);

      if (section !== "dependencies") {
        assert.equal(json.dependencies[router], expected.dependencies, `${section}: dependencies`);
      }

      await runner.runSchematic("ng-add", { project: "app" }, result);
      assert.equal(installs(runner).length, 0, `${section} ${declared}: the re-run installs`);
    }
  });

  test("refuses an app without Angular SSR or server output", async () => {
    const { runner } = createRunner();

    await assertRefuses(
      runner,
      await createWorkspace(runner, { ssr: false }),
      /Launch needs Angular SSR on "app": build\.options needs server and ssr\.entry\. Run `ng add @angular\/ssr --project app`/,
    );

    const routed = await new SchematicTestRunner(router, routerCollection).runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner, { ssr: false }),
    );

    await assertRefuses(
      runner,
      routed,
      /Angular's SSR schematic doesn't recognize @loozo\/angular-router:application\. Restore them, or set build back to @angular\/build:application and serve to @angular\/build:dev-server, run `ng add @angular\/ssr --project app`/,
    );

    // An app Launch set up that lost its entries gets the same advice for Launch's builders.
    const launched = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner),
    );

    editAngularJson(launched, (projects) => {
      delete projects.app.architect.build.options.ssr;
    });
    await assertRefuses(
      runner,
      launched,
      /Angular's SSR schematic doesn't recognize @loozo\/angular-launch:application\. Restore them, or set build back/,
    );

    // Angular rejects a blank entry when it builds, after setup would have changed the app.
    for (const edit of [
      (options) => {
        options.server = "";
      },
      (options) => {
        options.ssr = { entry: " " };
      },
    ]) {
      const blank = await createWorkspace(runner);

      editAngularJson(blank, (projects) => edit(projects.app.architect.build.options));
      await assertRefuses(
        runner,
        blank,
        /Launch needs Angular SSR on "app": build\.options needs server and ssr\.entry\. Run `ng add @angular\/ssr --project app`/,
      );
    }

    const output = await createWorkspace(runner);

    editAngularJson(output, (projects) => {
      projects.app.architect.build.options.outputMode = "static";
    });
    await assertRefuses(
      runner,
      output,
      /Launch needs server output on "app": set build\.options\.outputMode to "server"/,
    );

    const configured = await createWorkspace(runner);

    editAngularJson(configured, (projects) => {
      projects.app.architect.build.configurations.production.ssr = false;
    });
    await assertRefuses(runner, configured, /build configuration "production" sets ssr/);
  });

  test("refuses an output or scan directory at .prettierignore, which it writes", async () => {
    // The file doesn't exist yet; ng add would create it where generation needs a directory.
    /** @type {[string, string | string[]][]} */
    const cases = [
      ["outDirectory", ".prettierignore/new"],
      ["outDirectory", ".PRETTIERIGNORE"],
      ["scanDirectories", ["./.prettierignore/"]],
    ];

    for (const [option, value] of cases) {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options[option] = value;
      });
      await assertRefuses(
        runner,
        tree,
        new RegExp(`\\.prettierignore or inside it, .*Set build\\.options\\.${option} elsewhere`),
      );
      assert.equal(installs(runner).length, 0, `${option} ${JSON.stringify(value)}: installs`);
    }

    // A longer name is another path: setup completes, and a second run changes nothing.
    const { runner } = createRunner();
    const tree = await createWorkspace(runner);

    editAngularJson(tree, (projects) => {
      projects.app.architect.build.options.outDirectory = ".prettierignore-old";
    });

    const first = await runner.runSchematic("ng-add", { project: "app" }, tree);
    const before = snapshot(first);
    const second = await runner.runSchematic("ng-add", { project: "app" }, first);

    assert.equal(
      readJson(first, "angular.json").projects.app.architect.build.builder,
      "@loozo/angular-launch:application",
    );
    assert.deepEqual(snapshot(second), before);
    assert.equal(installs(runner).length, 0);
  });

  test("names a null default configuration before making any changes", async () => {
    const { runner } = createRunner();
    const tree = await createWorkspace(runner);

    editAngularJson(tree, (projects) => {
      projects.app.architect.build.defaultConfiguration = null;
    });
    await assertRefuses(runner, tree, /defaultConfiguration.*"null"/);
    assert.equal(installs(runner).length, 0);
  });

  test("leaves the router's default config name free and prints one trailing slash", async () => {
    const { runner, messages } = createRunner();
    const tree = await createWorkspace(runner);

    editAngularJson(tree, (projects) => {
      projects.app.architect.build.options.outDirectory = "./tsconfig.routes.json/child//";
    });
    const first = await runner.runSchematic("ng-add", { project: "app" }, tree);

    assert.match(messages.join("\n"), /tsconfig\.routes\.json\/child\/(?!\/)/);
    const before = snapshot(first);

    messages.length = 0;
    const second = await runner.runSchematic("ng-add", { project: "app" }, first);

    assert.match(messages.join("\n"), /tsconfig\.routes\.json\/child\/(?!\/)/);
    assert.deepEqual(snapshot(second), before);
    assert.equal(installs(runner).length, 0);
  });

  test("keeps .prettierignore's name free in other directories", async () => {
    // A deeper directory of that name, and a scan directory resolved from a generation tsconfig
    // below the source root, are elsewhere: setup completes, and a second run changes nothing.
    for (const [name, edit, option, value] of [
      ["generated/.prettierignore", () => {}, "outDirectory", "generated/.prettierignore"],
      [
        ".prettierignore scanned from src/routes/",
        (tree) =>
          tree.create(
            "src/routes/tsconfig.generation.json",
            '{ "extends": "../../tsconfig.app.json" }\n',
          ),
        "scanDirectories",
        [".prettierignore"],
      ],
    ]) {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      edit(tree);
      editAngularJson(tree, (projects) => {
        if (option === "scanDirectories") {
          projects.app.architect.build.options.tsconfig = "src/routes/tsconfig.generation.json";
        }

        projects.app.architect.build.options[option] = value;
      });

      const first = await runner.runSchematic("ng-add", { project: "app" }, tree);
      const before = snapshot(first);
      const second = await runner.runSchematic("ng-add", { project: "app" }, first);

      assert.deepEqual(
        readJson(first, "angular.json").projects.app.architect.build.options[option],
        value,
        name,
      );
      assert.deepEqual(snapshot(second), before, name);
      assert.equal(installs(runner).length, 0, name);
    }
  });

  test("refuses router-only options, a nameless package and conflicting router declarations", async () => {
    const { runner } = createRunner();

    for (const [edit, message] of [
      [
        (projects) => {
          projects.app.architect.build.options.autoDefineRoutes = false;
        },
        /build\.options sets autoDefineRoutes, a router option Launch's builder doesn't take/,
      ],
      [
        (projects) => {
          projects.app.architect.build.configurations.production.autoDefineRoutes = false;
        },
        /build configuration "production" sets autoDefineRoutes/,
      ],
      [
        (projects) => {
          projects.app.architect.build.configurations.production.tanstackQuery = "yes";
        },
        /build configuration "production": tanstackQuery must be a boolean\./,
      ],
    ]) {
      const tree = await createWorkspace(runner);

      editAngularJson(tree, edit);
      await assertRefuses(runner, tree, message);
    }

    for (const [edit, message] of [
      [
        (json) => {
          delete json.name;
        },
        /the workspace's package\.json needs a "name"/,
      ],
      [
        (json) => {
          json.dependencies[router] = pin;
          json.devDependencies[router] = pin;
        },
        /declares @loozo\/angular-router in both dependencies and devDependencies/,
      ],
      [
        (json) => {
          json.peerDependencies = { [router]: "^0.1.0" };
        },
        new RegExp(
          `peerDependencies declare @loozo/angular-router \\^0\\.1\\.0; Launch pins ${pin.replaceAll(".", "\\.")}`,
        ),
      ],
      [
        // npm lets an optional declaration override the direct pin, matching or not.
        (json) => {
          json.dependencies[router] = pin;
          json.optionalDependencies = { [router]: pin };
        },
        /declares @loozo\/angular-router in optionalDependencies, which npm lets override the exact pin\. Remove it, and keep the router in one of dependencies or devDependencies\./,
      ],
    ]) {
      const tree = await createWorkspace(runner);

      editJson(tree, "package.json", edit);
      await assertRefuses(runner, tree, message);
    }
  });
});
