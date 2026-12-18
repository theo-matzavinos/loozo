// Runs the built ng-add (dist/) against workspaces made by Angular's own schematics.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { SchematicTestRunner } from "@angular-devkit/schematics/testing";

const collection = fileURLToPath(
  new URL("../dist/node/schematics/collection.json", import.meta.url),
);

function createRunner() {
  const runner = new SchematicTestRunner("@loozo/angular-router", collection);
  const messages = [];

  runner.logger.subscribe((entry) => {
    messages.push(entry.message);
  });

  return { runner, messages };
}

async function createWorkspace(
  runner,
  { name = "app", nested = false, ssr = false, routing } = {},
) {
  let tree = await runner.runExternalSchematic("@schematics/angular", "workspace", {
    name: "workspace",
    version: "22.3.0",
    newProjectRoot: "projects",
  });

  tree = await runner.runExternalSchematic(
    "@schematics/angular",
    "application",
    { name, projectRoot: nested ? undefined : "", skipTests: true, ssr, routing },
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

// Every file under the root app's source root, with its content.
function sourceFiles(tree) {
  return new Map([...snapshot(tree)].filter(([path]) => path.startsWith("/src/")));
}

function readJson(tree, path) {
  return JSON.parse(tree.readText(path));
}

function editAngularJson(tree, edit) {
  const angularJson = readJson(tree, "angular.json");

  edit(angularJson.projects);
  tree.overwrite("angular.json", JSON.stringify(angularJson, null, 2));
}

// Moves the root app's tsconfig into config/, keeping what it extends and includes.
function moveAppTsconfig(tree) {
  tree.create(
    "config/tsconfig.app.json",
    tree
      .readText("tsconfig.app.json")
      .replace(/"extends": "(?:\.\/)?/, '"extends": "../')
      .replaceAll('"src/', '"../src/'),
  );
  tree.delete("tsconfig.app.json");
  tree.overwrite(
    "tsconfig.json",
    tree.readText("tsconfig.json").replace('"./tsconfig.app.json"', '"./config/tsconfig.app.json"'),
  );
  editAngularJson(tree, (projects) => {
    projects.app.architect.build.options.tsConfig = "config/tsconfig.app.json";
  });
}

async function assertRefuses(runner, tree, project, message, { retry = true } = {}) {
  const before = snapshot(tree);

  await assert.rejects(runner.runSchematic("ng-add", { project }, tree), (error) => {
    assert.match(error.message, message);

    if (retry) {
      assert.match(
        error.message,
        new RegExp(
          `installed; ng add changed nothing else\\. .*\`ng add @loozo/angular-router --project ${project}\``,
        ),
      );
    }

    return true;
  });
  assert.deepEqual(snapshot(tree), before, "a refusal changes no file");
}

describe("ng-add", () => {
  test("sets a stock root application up as the router's Setup describes", async () => {
    const { runner, messages } = createRunner();
    const workspace = await createWorkspace(runner);
    const appTsconfigBefore = workspace.readText("tsconfig.app.json");
    const sourceBefore = sourceFiles(workspace);
    const tree = await runner.runSchematic("ng-add", { project: "app" }, workspace);
    const { build, serve } = readJson(tree, "angular.json").projects.app.architect;

    assert.equal(build.builder, "@loozo/angular-router:application");
    assert.equal(build.options.tsconfig, "tsconfig.routes.json");
    assert.deepEqual(build.options.scanDirectories, ["src/routes"]);
    assert.equal(build.options.outDirectory, "generated");
    assert.equal(build.options.tsConfig, "tsconfig.app.json");
    assert.deepEqual(build.configurations.ci, { check: true });
    assert.equal(build.defaultConfiguration, "production");
    assert.equal(serve.builder, "@loozo/angular-router:serve");
    assert.deepEqual(serve.configurations, {
      production: { buildTarget: "app:build:production" },
      development: { buildTarget: "app:build:development" },
    });
    assert.equal(serve.defaultConfiguration, "development");
    assert.deepEqual(readJson(tree, "tsconfig.routes.json"), {
      extends: "./tsconfig.app.json",
      files: [],
      include: ["src/**/*.ts"],
    });

    // The stock app tsconfig is commented JSONC; the edit appends one entry and keeps the rest.
    const appTsconfig = tree.readText("tsconfig.app.json");

    assert.ok(appTsconfigBefore.startsWith("/* To learn more"));
    assert.ok(appTsconfig.startsWith("/* To learn more"));
    assert.match(appTsconfig, /"src\/\*\*\/\*\.ts",\s*"generated\/\*\*\/\*\.ts"\s*\]/);
    assert.equal(tree.readText(".prettierignore"), "**/*.generated.ts\n");

    const output = messages.join("\n");

    assert.match(
      output,
      /Add a page, a default-exported standalone component, at src\/routes\/page\.ts \("\/"\)\./,
    );
    assert.match(
      output,
      /\(a new app's src\/app\/app\.config\.ts\), add or replace its provideRouter/,
    );
    assert.match(output, /import \{ provideRouter \} from "@angular\/router";/);
    assert.match(output, /import \{ routes \} from "\.\.\/\.\.\/generated\/routes\.generated";/);
    assert.match(output, /The routes import is from src\/app\/; adjust it for a file elsewhere/);
    assert.match(output, /RouterModule\.forRoot\(routes\) in its routing module/);
    assert.match(output, /adds RouterModule\.forRoot\(routes\) to its root module's imports/);
    assert.match(output, /template needs a <router-outlet \/>; a standalone root component also/);
    assert.match(output, /needs RouterOutlet \(from "@angular\/router"\) in its imports/);
    assert.match(output, /your route declarations, which the build seeds/);
    assert.match(output, /`ng build app --configuration production,ci`/);
    assert.doesNotMatch(output, /explicit-authoring/);
    assert.deepEqual(sourceFiles(tree), sourceBefore, "ng add writes nothing under src/");
  });

  test("a second run changes nothing", async () => {
    const { runner } = createRunner();
    const first = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner),
    );
    const before = snapshot(first);
    const second = await runner.runSchematic("ng-add", { project: "app" }, first);

    assert.deepEqual(snapshot(second), before);
  });

  test("sets a nested application up beside its sibling", async () => {
    const { runner, messages } = createRunner();
    let tree = await createWorkspace(runner);

    tree = await runner.runExternalSchematic(
      "@schematics/angular",
      "application",
      { name: "foo", skipTests: true },
      tree,
    );

    const rootBefore = JSON.stringify(readJson(tree, "angular.json").projects.app);
    const rootTsconfig = tree.readText("tsconfig.app.json");

    tree = await runner.runSchematic("ng-add", { project: "foo" }, tree);

    const { projects } = readJson(tree, "angular.json");
    const { build } = projects.foo.architect;

    assert.equal(build.options.tsconfig, "projects/foo/tsconfig.routes.json");
    assert.deepEqual(build.options.scanDirectories, ["src/routes"]);
    assert.equal(build.options.outDirectory, "projects/foo/generated");
    assert.deepEqual(readJson(tree, "projects/foo/tsconfig.routes.json").include, ["src/**/*.ts"]);
    assert.match(tree.readText("projects/foo/tsconfig.app.json"), /"generated\/\*\*\/\*\.ts"/);
    assert.equal(JSON.stringify(projects.app), rootBefore);
    assert.equal(tree.readText("tsconfig.app.json"), rootTsconfig);
    assert.equal(tree.exists("tsconfig.routes.json"), false);

    const output = messages.join("\n");

    assert.match(output, /at projects\/foo\/src\/routes\/page\.ts/);
    assert.match(output, /import \{ routes \} from "\.\.\/\.\.\/generated\/routes\.generated";/);
    assert.match(output, /`ng build foo`/);
  });

  test("keeps generation options the build already has", async () => {
    const { runner, messages } = createRunner();
    const tree = await createWorkspace(runner);

    tree.create("tsconfig.generation.json", '{ "extends": "./tsconfig.app.json" }\n');
    editAngularJson(tree, (projects) => {
      Object.assign(projects.app.architect.build.options, {
        tsconfig: "tsconfig.generation.json",
        outDirectory: "artifacts/router",
      });
    });

    const result = await runner.runSchematic("ng-add", { project: "app" }, tree);
    const { build } = readJson(result, "angular.json").projects.app.architect;

    assert.equal(build.options.tsconfig, "tsconfig.generation.json");
    assert.equal(build.options.outDirectory, "artifacts/router");
    assert.deepEqual(build.options.scanDirectories, ["src/routes"]);
    assert.equal(result.exists("tsconfig.routes.json"), false);
    assert.match(result.readText("tsconfig.app.json"), /"artifacts\/router\/\*\*\/\*\.ts"/);
    assert.match(messages.join("\n"), /from "\.\.\/\.\.\/artifacts\/router\/routes\.generated"/);

    // Without a default configuration, ng build reads the options alone, and so does ci.
    const plain = await createWorkspace(runner);

    editAngularJson(plain, (projects) => {
      delete projects.app.architect.build.defaultConfiguration;
    });
    messages.length = 0;
    await runner.runSchematic("ng-add", { project: "app" }, plain);
    assert.match(messages.join("\n"), /`ng build app --configuration ci` in CI/);

    // A scan directory that climbs out of the generation tsconfig's directory but stays in the
    // workspace is fine.
    const nested = await createWorkspace(runner);

    nested.create("config/tsconfig.generation.json", '{ "extends": "../tsconfig.app.json" }\n');
    editAngularJson(nested, (projects) => {
      projects.app.architect.build.options.tsconfig = "config/tsconfig.generation.json";
    });

    const climbed = await runner.runSchematic("ng-add", { project: "app" }, nested);

    assert.deepEqual(
      readJson(climbed, "angular.json").projects.app.architect.build.options.scanDirectories,
      ["../src/routes"],
    );
  });

  test("sets up server-rendered and routing-less applications", async () => {
    const { runner } = createRunner();
    const ssr = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner, { ssr: true }),
    );
    const { build } = readJson(ssr, "angular.json").projects.app.architect;

    assert.equal(build.builder, "@loozo/angular-router:application");
    assert.equal(build.options.outputMode, "server");
    assert.equal(build.options.server, "src/main.server.ts");
    assert.deepEqual(build.options.ssr, { entry: "src/server.ts" });

    const plain = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner, { routing: false }),
    );

    assert.equal(
      readJson(plain, "angular.json").projects.app.architect.build.builder,
      "@loozo/angular-router:application",
    );
  });

  test("keeps an existing .prettierignore and doesn't repeat the line", async () => {
    const { runner } = createRunner();
    const tree = await createWorkspace(runner);

    tree.create(".prettierignore", "dist\ncoverage");

    const first = await runner.runSchematic("ng-add", { project: "app" }, tree);

    assert.equal(first.readText(".prettierignore"), "dist\ncoverage\n**/*.generated.ts\n");

    const second = await runner.runSchematic("ng-add", { project: "app" }, first);

    assert.equal(second.readText(".prettierignore"), "dist\ncoverage\n**/*.generated.ts\n");
  });

  describe("refuses without changing a file", () => {
    test("a project that isn't an application", async () => {
      const { runner } = createRunner();
      let tree = await createWorkspace(runner);

      tree = await runner.runExternalSchematic(
        "@schematics/angular",
        "library",
        { name: "kit", skipInstall: true },
        tree,
      );

      await assertRefuses(runner, tree, "kit", /"kit" isn't an application/);
      await assertRefuses(runner, tree, "missing", /"missing" isn't an application/);
    });

    test("another build or serve builder", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.builder = "@angular-devkit/build-angular:application";
      });
      await assertRefuses(runner, tree, "app", /builds with @angular-devkit\/build-angular/);

      const serving = await createWorkspace(runner);

      editAngularJson(serving, (projects) => {
        projects.app.architect.serve.builder = "@custom/serve:dev";
      });
      await assertRefuses(runner, serving, "app", /serves with @custom\/serve:dev/);
    });

    test("an application Launch already sets up", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.builder = "@loozo/angular-launch:application";
        projects.app.architect.serve.builder = "@loozo/angular-launch:serve";
      });
      await assertRefuses(
        runner,
        tree,
        "app",
        /angular-launch already generates routes for "app"/,
        {
          retry: false,
        },
      );
    });

    test("serve references ng add can't follow", async () => {
      const cases = [
        ["other:build:development", /builds other:build:development; ng add needs it/],
        ["app:build:development,ci", /a list of configurations/],
        ["app:build:missing", /configuration "missing", which build doesn't have/],
        ["app:build:verify", /configuration "verify", which sets check: true/],
      ];

      for (const [reference, message] of cases) {
        const { runner } = createRunner();
        const tree = await createWorkspace(runner);

        editAngularJson(tree, (projects) => {
          projects.app.architect.build.configurations.verify = { check: true };
          projects.app.architect.serve.configurations.development.buildTarget = reference;
        });
        await assertRefuses(runner, tree, "app", message);
      }

      // A base reference counts even when every configuration overrides it.
      const { runner } = createRunner();
      const based = await createWorkspace(runner);

      editAngularJson(based, (projects) => {
        projects.app.architect.serve.options = { buildTarget: "other:build:development" };
      });
      await assertRefuses(runner, based, "app", /serve options builds other:build:development/);
    });

    test("a path the Tree would read differently", async () => {
      const { runner } = createRunner();
      const backslash = await createWorkspace(runner);

      backslash.create("src/tsconfig.app.json", backslash.readText("tsconfig.app.json"));
      editAngularJson(backslash, (projects) => {
        projects.app.architect.build.options.tsConfig = "src\\tsconfig.app.json";
      });
      await assertRefuses(
        runner,
        backslash,
        "app",
        /tsConfig \(src\\tsconfig\.app\.json\) must be a workspace-relative path with forward slashes/,
      );

      const absolute = await createWorkspace(runner);

      editAngularJson(absolute, (projects) => {
        projects.app.architect.build.options.outDirectory = "/generated";
      });
      await assertRefuses(
        runner,
        absolute,
        "app",
        /outDirectory \(\/generated\) must be a workspace-relative/,
      );
    });

    test("a layout generation would refuse on every build", async () => {
      for (const [outDirectory, scan] of [
        ["src", "src/routes"],
        ["src/routes/generated", "src/routes"],
      ]) {
        const { runner } = createRunner();
        const tree = await createWorkspace(runner);

        editAngularJson(tree, (projects) => {
          projects.app.architect.build.options.outDirectory = outDirectory;
        });
        await assertRefuses(
          runner,
          tree,
          "app",
          new RegExp(
            `output directory \\(${outDirectory}\\) and the scan directory \\(${scan}\\) overlap`,
          ),
        );
      }

      const { runner } = createRunner();
      const outside = await createWorkspace(runner);

      editAngularJson(outside, (projects) => {
        projects.app.architect.build.options.scanDirectories = ["features"];
      });
      await assertRefuses(runner, outside, "app", /scan directory \(features\) is outside src/);

      const file = await createWorkspace(runner);

      file.create("generated", "");
      await assertRefuses(
        runner,
        file,
        "app",
        /generated is a file, and generation needs generated to be a directory/,
      );

      // Angular empties its output path on every build, whichever configuration sets it.
      const emptied = await createWorkspace(runner);

      editAngularJson(emptied, (projects) => {
        projects.app.architect.build.configurations.production.outputPath = "generated";
      });
      await assertRefuses(
        runner,
        emptied,
        "app",
        /configuration "production" writes Angular's output to generated, which Angular empties/,
      );

      const based = await createWorkspace(runner);

      editAngularJson(based, (projects) => {
        projects.app.architect.build.options.outputPath = { base: "src" };
      });
      await assertRefuses(
        runner,
        based,
        "app",
        /build options writes Angular's output to src, .* generation scan directory \(src\/routes\)\. Point outputPath or build\.options\.scanDirectories elsewhere/,
      );

      // An output path ng add can't compare as Angular resolves it could alias the scan directory:
      // in a workspace named app, ../app/src/routes is src/routes.
      const spelling = "must be a workspace-relative path with forward slashes";
      const escape = "leads outside the workspace";

      for (const [where, outputPath, shown, reason] of [
        ["options", "src\\routes", "src\\\\routes", spelling],
        ["options", "/work/app/src/routes", "/work/app/src/routes", spelling],
        ['configuration "production"', { base: "C:/out" }, "C:/out", spelling],
        ["options", "../app/src/routes", "\\.\\./app/src/routes", escape],
        [
          'configuration "production"',
          { base: "src/../../app/src" },
          "src/\\.\\./\\.\\./app/src",
          escape,
        ],
      ]) {
        const aliased = await createWorkspace(runner);

        editAngularJson(aliased, (projects) => {
          const build = projects.app.architect.build;

          (where === "options" ? build.options : build.configurations.production).outputPath =
            outputPath;
        });
        await assertRefuses(
          runner,
          aliased,
          "app",
          new RegExp(`build ${where} outputPath \\(${shown}\\) ${reason}`),
        );
      }

      // So could generation's own directories alias Angular's dist/app, or each other.
      for (const [option, value, shown] of [
        ["outDirectory", "../app/dist/app", "\\.\\./app/dist/app"],
        ["scanDirectories", ["../../app/src/routes"], "\\.\\./\\.\\./app/src/routes"],
      ]) {
        const escaped = await createWorkspace(runner);

        editAngularJson(escaped, (projects) => {
          projects.app.architect.build.options[option] = value;
        });
        await assertRefuses(
          runner,
          escaped,
          "app",
          new RegExp(`build\\.options\\.${option} \\(${shown}\\) ${escape}`),
        );
      }

      const ancestor = await createWorkspace(runner);

      editAngularJson(ancestor, (projects) => {
        projects.app.architect.build.options.outDirectory = "artifacts/router";
      });
      ancestor.create("artifacts", "");
      await assertRefuses(
        runner,
        ancestor,
        "app",
        /artifacts is a file, and generation needs artifacts\/router to be a directory/,
      );
    });

    test("an app tsconfig another project's build uses", async () => {
      const { runner } = createRunner();
      let tree = await createWorkspace(runner);

      tree = await runner.runExternalSchematic(
        "@schematics/angular",
        "application",
        { name: "foo", skipTests: true },
        tree,
      );
      editAngularJson(tree, (projects) => {
        projects.foo.architect.build.options.tsConfig = "tsconfig.app.json";
      });
      await assertRefuses(
        runner,
        tree,
        "foo",
        /tsconfig\.app\.json is also "app"'s build tsConfig/,
      );
      await assertRefuses(
        runner,
        tree,
        "app",
        /tsconfig\.app\.json is also "foo"'s build tsConfig/,
      );

      // A shared tsconfig that already includes the project's generated files needs no edit.
      tree.overwrite(
        "tsconfig.app.json",
        tree
          .readText("tsconfig.app.json")
          .replace('"src/**/*.ts"', '"src/**/*.ts", "projects/foo/generated/**/*.ts"'),
      );

      const result = await runner.runSchematic("ng-add", { project: "foo" }, tree);

      assert.equal(
        readJson(result, "angular.json").projects.foo.architect.build.builder,
        "@loozo/angular-router:application",
      );

      // In a workspace named app, ../app/tsconfig.app.json is the root app's tsconfig.
      const aliased = await runner.runExternalSchematic(
        "@schematics/angular",
        "application",
        { name: "foo", skipTests: true },
        await createWorkspace(runner),
      );

      editAngularJson(aliased, (projects) => {
        projects.foo.architect.build.configurations.development.tsConfig =
          "../app/tsconfig.app.json";
      });
      await assertRefuses(
        runner,
        aliased,
        "app",
        /"foo"'s build tsConfig \(\.\.\/app\/tsconfig\.app\.json\) isn't a workspace-relative path with forward slashes, so ng add can't tell whether it's tsconfig\.app\.json/,
      );
    });

    test("a directory where ng add writes a file", async () => {
      const { runner } = createRunner();
      const ignore = await createWorkspace(runner);

      ignore.create(".prettierignore/keep", "");
      await assertRefuses(runner, ignore, "app", /\.prettierignore is a directory/);

      const routes = await createWorkspace(runner);

      routes.create("tsconfig.routes.json/keep", "");
      await assertRefuses(runner, routes, "app", /tsconfig\.routes\.json is a directory/);
    });

    test("an output or scan directory at a file ng add writes", async () => {
      // tsconfig.routes.json and .prettierignore don't exist yet; ng add would create them as
      // files where generation needs a directory, whatever their case.
      for (const { project, option, value, file } of [
        {
          project: "app",
          option: "outDirectory",
          value: "tsconfig.routes.json/child",
          file: "tsconfig.routes.json",
        },
        {
          project: "app",
          option: "outDirectory",
          value: ".PRETTIERIGNORE",
          file: ".prettierignore",
        },
        {
          project: "foo",
          option: "outDirectory",
          value: "./.prettierignore/new/",
          file: ".prettierignore",
        },
        {
          project: "foo",
          option: "outDirectory",
          value: "PROJECTS/FOO/TSCONFIG.ROUTES.JSON",
          file: "projects/foo/tsconfig.routes.json",
        },
        {
          project: "app",
          option: "scanDirectories",
          value: ["src/../.prettierignore/routes"],
          file: ".prettierignore",
        },
      ]) {
        const { runner } = createRunner();
        const tree = await runner.runExternalSchematic(
          "@schematics/angular",
          "application",
          { name: "foo", skipTests: true },
          await createWorkspace(runner),
        );

        editAngularJson(tree, (projects) => {
          projects[project].architect.build.options[option] = value;
        });
        await assertRefuses(
          runner,
          tree,
          project,
          new RegExp(
            `${file.replaceAll(".", "\\.")} or inside it, .*Set build\\.options\\.${option} elsewhere`,
          ),
        );
      }
    });

    test("an output directory at the default generation tsconfig beside a moved app tsconfig", async () => {
      // The default generation tsconfig goes beside the app tsconfig, so config/ holds it.
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      moveAppTsconfig(tree);
      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.outDirectory = "config/tsconfig.routes.json/out";
      });
      await assertRefuses(
        runner,
        tree,
        "app",
        /config\/tsconfig\.routes\.json\/out is config\/tsconfig\.routes\.json or inside it, .*Set build\.options\.outDirectory elsewhere/,
      );
    });

    test("a configuration overriding the layout or server options", async () => {
      /** @type {[string, unknown][]} */
      const overrides = [
        ["tsConfig", "tsconfig.prod.json"],
        ["outDirectory", "elsewhere"],
        ["ssr", { entry: "src/server.ts" }],
        ["autoDefineRoutes", false],
      ];

      for (const [option, value] of overrides) {
        const { runner } = createRunner();
        const tree = await createWorkspace(runner);

        editAngularJson(tree, (projects) => {
          projects.app.architect.build.configurations.production[option] = value;
        });
        await assertRefuses(
          runner,
          tree,
          "app",
          new RegExp(`configuration "production" sets ${option}`),
        );
      }
    });

    test("a router option the router builder would reject", async () => {
      const { runner } = createRunner();
      const auto = await createWorkspace(runner);

      editAngularJson(auto, (projects) => {
        projects.app.architect.build.options.autoDefineRoutes = true;
      });
      await assertRefuses(
        runner,
        auto,
        "app",
        /build\.options: autoDefineRoutes must be false or an object\./,
      );

      const translated = await createWorkspace(runner);

      editAngularJson(translated, (projects) => {
        projects.app.architect.build.configurations.production.translateSegments = "yes";
      });
      await assertRefuses(
        runner,
        translated,
        "app",
        /build configuration "production": translateSegments must be a boolean\./,
      );
    });

    test("check: true in the base options", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.check = true;
      });
      await assertRefuses(runner, tree, "app", /build\.options sets check: true/);
    });

    test("an app tsconfig under the source root, or without its own include", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      tree.create("src/tsconfig.app.json", tree.readText("tsconfig.app.json"));
      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.tsConfig = "src/tsconfig.app.json";
      });
      await assertRefuses(runner, tree, "app", /is under src; ng add doesn't write there/);

      // On a case-insensitive file system, SRC is src.
      const cased = await createWorkspace(runner);

      cased.create("SRC/tsconfig.app.json", cased.readText("tsconfig.app.json"));
      editAngularJson(cased, (projects) => {
        projects.app.architect.build.options.tsConfig = "SRC/tsconfig.app.json";
      });
      await assertRefuses(runner, cased, "app", /is under src; ng add doesn't write there/);

      // A directory whose name starts with ".." is still under the source root.
      const dotted = await createWorkspace(runner);

      dotted.create("src/..settings/tsconfig.app.json", dotted.readText("tsconfig.app.json"));
      editAngularJson(dotted, (projects) => {
        projects.app.architect.build.options.tsConfig = "src/..settings/tsconfig.app.json";
      });
      await assertRefuses(runner, dotted, "app", /is under src; ng add doesn't write there/);

      const inherited = await createWorkspace(runner);

      inherited.overwrite("tsconfig.app.json", '{ "extends": "./tsconfig.json" }\n');
      await assertRefuses(runner, inherited, "app", /has no "include" of its own/);
    });

    test("a ci configuration ng add can't use", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.configurations.ci = { optimization: true };
      });
      await assertRefuses(runner, tree, "app", /configuration "ci" exists without check: true/);

      const byDefault = await createWorkspace(runner);

      editAngularJson(byDefault, (projects) => {
        projects.app.architect.build.configurations.ci = { check: true };
        projects.app.architect.build.defaultConfiguration = "ci";
      });
      await assertRefuses(runner, byDefault, "app", /"ci" is the build's defaultConfiguration/);
    });

    test("a generation tsconfig that isn't ng add's", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      tree.create("tsconfig.routes.json", '{ "extends": "./tsconfig.app.json" }\n');
      await assertRefuses(runner, tree, "app", /tsconfig\.routes\.json exists with other content/);

      const missing = await createWorkspace(runner);

      editAngularJson(missing, (projects) => {
        projects.app.architect.build.options.tsconfig = "tsconfig.gone.json";
      });
      await assertRefuses(
        runner,
        missing,
        "app",
        /names "tsconfig\.gone\.json", which doesn't exist/,
      );
    });
  });

  describe("follow-up cases", () => {
    test("reuses the generation tsconfig it wrote once the option is gone", async () => {
      const { runner } = createRunner();
      const first = await runner.runSchematic(
        "ng-add",
        { project: "app" },
        await createWorkspace(runner),
      );
      const written = first.read("tsconfig.routes.json");

      editAngularJson(first, (projects) => {
        delete projects.app.architect.build.options.tsconfig;
      });

      const second = await runner.runSchematic("ng-add", { project: "app" }, first);

      assert.equal(
        readJson(second, "angular.json").projects.app.architect.build.options.tsconfig,
        "tsconfig.routes.json",
      );
      assert.deepEqual(second.read("tsconfig.routes.json"), written);
    });

    test("prints the declaration step when autoDefineRoutes is false", async () => {
      const { runner, messages } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.autoDefineRoutes = false;
      });
      await runner.runSchematic("ng-add", { project: "app" }, tree);

      const output = messages.join("\n");

      assert.match(output, /and its declaration beside it: autoDefineRoutes is false/);
      assert.match(output, /#explicit-authoring/);
      assert.doesNotMatch(output, /which the build seeds/);
    });

    test("accepts an explicit check: false and a base serve reference", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        const { build, serve } = projects.app.architect;

        build.options.check = false;
        serve.options = { buildTarget: "app:build:development" };
        delete serve.configurations.development.buildTarget;
      });

      const result = await runner.runSchematic("ng-add", { project: "app" }, tree);
      const { build } = readJson(result, "angular.json").projects.app.architect;

      assert.equal(build.options.check, false);
      assert.deepEqual(build.configurations.ci, { check: true });
    });

    test("keeps comments beside the existing configurations", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);
      const text = tree.readText("angular.json");

      assert.ok(text.includes('"outputHashing": "all"'));
      tree.overwrite(
        "angular.json",
        text.replace('"outputHashing": "all"', '"outputHashing": "all" // keep me'),
      );

      const result = await runner.runSchematic("ng-add", { project: "app" }, tree);

      assert.match(result.readText("angular.json"), /"outputHashing": "all" \/\/ keep me/);
    });

    test("leaves the names it doesn't write free, and reruns clean", async () => {
      // A named generation tsconfig leaves tsconfig.routes.json unwritten, and a longer name is
      // another path.
      for (const edit of [
        (options) => {
          options.tsconfig = "tsconfig.generation.json";
          options.outDirectory = "tsconfig.routes.json/child";
        },
        (options) => {
          options.outDirectory = ".prettierignore-old";
        },
      ]) {
        const { runner } = createRunner();
        const tree = await createWorkspace(runner);

        tree.create("tsconfig.generation.json", '{ "extends": "./tsconfig.app.json" }\n');
        editAngularJson(tree, (projects) => edit(projects.app.architect.build.options));

        const first = await runner.runSchematic("ng-add", { project: "app" }, tree);
        const before = snapshot(first);
        const second = await runner.runSchematic("ng-add", { project: "app" }, first);

        assert.equal(
          readJson(first, "angular.json").projects.app.architect.build.builder,
          "@loozo/angular-router:application",
        );
        assert.deepEqual(snapshot(second), before);
      }
    });

    test("prints the scan directory without a trailing slash", async () => {
      const { runner, messages } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.scanDirectories = ["./src/site/"];
      });
      await runner.runSchematic("ng-add", { project: "app" }, tree);

      const output = messages.join("\n");

      assert.match(output, / at src\/site\/page\.ts \("\/"\)/);
      assert.match(output, /then commit src\/site\/ \(/);
    });

    test("keeps the planned files' names free in other directories", async () => {
      // Each case names a planned file's name somewhere setup writes nothing: a deeper directory,
      // the workspace root when the app tsconfig sits in config/, and a scan directory resolved
      // from a generation tsconfig below the source root.
      const cases = [
        {
          name: "generated/.prettierignore",
          edit: (tree) =>
            editAngularJson(tree, (projects) => {
              projects.app.architect.build.options.outDirectory = "generated/.prettierignore";
            }),
          option: ["outDirectory", "generated/.prettierignore"],
        },
        {
          name: "the root's tsconfig.routes.json with config/tsconfig.app.json",
          edit: (tree) => {
            moveAppTsconfig(tree);
            editAngularJson(tree, (projects) => {
              projects.app.architect.build.options.outDirectory = "tsconfig.routes.json/out";
            });
          },
          option: ["outDirectory", "tsconfig.routes.json/out"],
        },
        {
          name: ".prettierignore scanned from src/routes/",
          edit: (tree) => {
            tree.create(
              "src/routes/tsconfig.generation.json",
              '{ "extends": "../../tsconfig.app.json" }\n',
            );
            editAngularJson(tree, (projects) => {
              projects.app.architect.build.options.tsconfig = "src/routes/tsconfig.generation.json";
              projects.app.architect.build.options.scanDirectories = [".prettierignore"];
            });
          },
          option: ["scanDirectories", [".prettierignore"]],
        },
      ];

      for (const { name, edit, option } of cases) {
        const { runner } = createRunner();
        const tree = await createWorkspace(runner);

        edit(tree);

        const first = await runner.runSchematic("ng-add", { project: "app" }, tree);
        const before = snapshot(first);
        const second = await runner.runSchematic("ng-add", { project: "app" }, first);
        const options = readJson(first, "angular.json").projects.app.architect.build.options;

        assert.deepEqual(options[option[0]], option[1], name);
        assert.deepEqual(snapshot(second), before, name);
      }
    });

    test("scans the generation tsconfig's own directory as '.'", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      tree.create(
        "src/routes/tsconfig.generation.json",
        '{ "extends": "../../tsconfig.app.json" }\n',
      );
      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options.tsconfig = "src/routes/tsconfig.generation.json";
      });

      const result = await runner.runSchematic("ng-add", { project: "app" }, tree);

      assert.deepEqual(
        readJson(result, "angular.json").projects.app.architect.build.options.scanDirectories,
        ["."],
      );
    });

    test("appends after an indented line Prettier reads as another pattern", async () => {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      tree.create(".prettierignore", "  **/*.generated.ts\n**/*.generated.ts\t\n");

      const result = await runner.runSchematic("ng-add", { project: "app" }, tree);

      assert.equal(
        result.readText(".prettierignore"),
        "  **/*.generated.ts\n**/*.generated.ts\t\n**/*.generated.ts\n",
      );
    });

    test("refuses mixed target keys, a checking default, a missing serve reference and blank options", async () => {
      const { runner } = createRunner();
      let mixed = await createWorkspace(runner);

      mixed = await runner.runExternalSchematic(
        "@schematics/angular",
        "application",
        { name: "foo", skipTests: true },
        mixed,
      );
      editAngularJson(mixed, (projects) => {
        projects.foo.targets = projects.foo.architect;
        delete projects.foo.architect;
      });
      await assertRefuses(runner, mixed, "app", /mixes "architect" and "targets"/);

      const checking = await createWorkspace(runner);

      editAngularJson(checking, (projects) => {
        const { build, serve } = projects.app.architect;

        build.configurations.verify = { check: true };
        build.defaultConfiguration = "verify";
        serve.configurations.production.buildTarget = "app:build:development";
      });
      await assertRefuses(
        runner,
        checking,
        "app",
        /defaultConfiguration "verify" sets check: true/,
      );

      const unreferenced = await createWorkspace(runner);

      editAngularJson(unreferenced, (projects) => {
        delete projects.app.architect.serve.configurations.development.buildTarget;
      });
      await assertRefuses(
        runner,
        unreferenced,
        "app",
        /serve configuration "development" has no buildTarget/,
      );

      const stacked = await createWorkspace(runner);

      editAngularJson(stacked, (projects) => {
        const { build } = projects.app.architect;

        build.configurations.verify = { check: true };
        build.defaultConfiguration = "development,verify";
      });
      await assertRefuses(
        runner,
        stacked,
        "app",
        /"development,verify" is a list of configurations/,
      );

      const nulled = await createWorkspace(runner);

      editAngularJson(nulled, (projects) => {
        const { serve } = projects.app.architect;

        serve.options = { buildTarget: "app:build:development" };
        serve.configurations.development.buildTarget = null;
      });
      await assertRefuses(
        runner,
        nulled,
        "app",
        /configuration "development" has a buildTarget that isn't a string/,
      );

      const malformed = await createWorkspace(runner);

      malformed.overwrite("tsconfig.app.json", '{ "include": [ }');
      await assertRefuses(runner, malformed, "app", /tsconfig\.app\.json/);

      const blank = await createWorkspace(runner);

      editAngularJson(blank, (projects) => {
        projects.app.architect.build.options.outDirectory = " ";
      });
      await assertRefuses(runner, blank, "app", /outDirectory must be a non-empty string/);
    });
  });
});
