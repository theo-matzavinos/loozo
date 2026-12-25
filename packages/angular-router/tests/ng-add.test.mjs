// Runs the built ng-add (dist/) against workspaces made by Angular's own schematics, for what
// ng-add.oracle.test.ts leaves free: the printed text, angular.json's
// comments, two layouts and the options a configuration may not set.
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

async function createWorkspace(runner, { routing } = {}) {
  let tree = await runner.runExternalSchematic("@schematics/angular", "workspace", {
    name: "workspace",
    version: "22.3.0",
    newProjectRoot: "projects",
  });

  tree = await runner.runExternalSchematic(
    "@schematics/angular",
    "application",
    { name: "app", projectRoot: "", skipTests: true, ssr: false, routing },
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

async function assertRefuses(runner, tree, project, message) {
  const before = snapshot(tree);

  await assert.rejects(runner.runSchematic("ng-add", { project }, tree), (error) => {
    assert.match(error.message, message);
    assert.match(
      error.message,
      new RegExp(
        `installed; ng add changed nothing else\\. .*\`ng add @loozo/angular-router --project ${project}\``,
      ),
    );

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

  test("sets up an application without a router setup", async () => {
    const { runner } = createRunner();
    const tree = await runner.runSchematic(
      "ng-add",
      { project: "app" },
      await createWorkspace(runner, { routing: false }),
    );

    assert.equal(
      readJson(tree, "angular.json").projects.app.architect.build.builder,
      "@loozo/angular-router:application",
    );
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

  test("refuses an app tsconfig in a source directory whose name starts with ..", async () => {
    const { runner } = createRunner();
    const tree = await createWorkspace(runner);

    tree.create("src/..settings/tsconfig.app.json", tree.readText("tsconfig.app.json"));
    editAngularJson(tree, (projects) => {
      projects.app.architect.build.options.tsConfig = "src/..settings/tsconfig.app.json";
    });
    await assertRefuses(runner, tree, "app", /is under src; ng add doesn't write there/);
  });

  test("refuses an app tsconfig path with backslashes", async () => {
    const { runner } = createRunner();
    const tree = await createWorkspace(runner);

    tree.create("src/tsconfig.app.json", tree.readText("tsconfig.app.json"));
    editAngularJson(tree, (projects) => {
      projects.app.architect.build.options.tsConfig = "src\\tsconfig.app.json";
    });
    await assertRefuses(
      runner,
      tree,
      "app",
      /tsConfig \(src\\tsconfig\.app\.json\) must be a workspace-relative path with forward slashes/,
    );
  });

  test("says what a rejected router option must be", async () => {
    const { runner } = createRunner();
    const auto = await createWorkspace(runner);

    editAngularJson(auto, (projects) => {
      projects.app.architect.build.options.autoDefineRoutes = true;
    });
    await assertRefuses(runner, auto, "app", /autoDefineRoutes must be false or an object\./);

    const translated = await createWorkspace(runner);

    editAngularJson(translated, (projects) => {
      projects.app.architect.build.configurations.production.translateSegments = "yes";
    });
    await assertRefuses(runner, translated, "app", /translateSegments must be a boolean\./);
  });

  test("says which option to move when generation's directories collide with other output", async () => {
    /** @type {[string, unknown, RegExp][]} */
    const collisions = [
      [
        "outputPath",
        { base: "src" },
        /Point outputPath or build\.options\.scanDirectories elsewhere/,
      ],
      [
        "outDirectory",
        "tsconfig.routes.json/out",
        /tsconfig\.routes\.json or inside it, .*Set build\.options\.outDirectory elsewhere/,
      ],
    ];

    for (const [option, value, advice] of collisions) {
      const { runner } = createRunner();
      const tree = await createWorkspace(runner);

      editAngularJson(tree, (projects) => {
        projects.app.architect.build.options[option] = value;
      });
      await assertRefuses(runner, tree, "app", advice);
    }
  });

  test("refuses a configuration overriding the layout or server options", async () => {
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

  test("explains a refusal truthfully", async () => {
    const { runner } = createRunner();
    const file = await createWorkspace(runner);

    file.create("generated", "");
    await assertRefuses(
      runner,
      file,
      "app",
      /generated is a file, and generation needs generated to be a directory/,
    );

    const outside = await createWorkspace(runner);

    editAngularJson(outside, (projects) => {
      projects.app.architect.build.options.scanDirectories = ["features"];
    });
    await assertRefuses(runner, outside, "app", /scan directory \(features\) is outside src/);

    const launch = await createWorkspace(runner);

    editAngularJson(launch, (projects) => {
      projects.app.architect.build.builder = "@loozo/angular-launch:application";
      projects.app.architect.serve.builder = "@loozo/angular-launch:serve";
    });
    await assert.rejects(
      runner.runSchematic("ng-add", { project: "app" }, launch),
      /angular-launch already generates routes for "app"/,
    );
  });
});
