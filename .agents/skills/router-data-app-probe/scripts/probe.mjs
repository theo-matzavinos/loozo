import { execFileSync, spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (process.argv.length !== 4 || process.env.LOOZO_GATE_LOCK_HELD !== "1") {
  throw new Error("Run under the checkout's gate-lock.sh with arguments <checkout> <case.mjs>");
}

const root = await realpath(process.argv[2]);
const pkg = join(root, "packages/angular-router");
const scenario = await import(pathToFileURL(resolve(process.argv[3])));
const input = scenario.default;
const { name, read, visits = ["/child"] } = input;
if (!name || !input.resolve || typeof read !== "function" || !visits.length) {
  throw new Error("Supply a named resolver case, read(data) and at least one visit");
}

const prepare = fileURLToPath(
  new URL("../../router-consumer-probe/scripts/prepare.mjs", import.meta.url),
);
const example = join(root, "examples/angular-router");
const scratch = execFileSync(process.execPath, [prepare, root, example], {
  encoding: "utf8",
}).trim();
const app = join(scratch, "resolver");

function imports(names, from) {
  if (!names) {
    return "";
  }
  return `import { ${names} } from "${from}";`;
}

async function generate() {
  await mkdir(join(app, "src/routes/child"), { recursive: true });
  await symlink(join(scratch, "app/node_modules"), join(app, "node_modules"), "dir");
  for (const file of ["angular.json", "tsconfig.routes.json", "package.json", "src/index.html"]) {
    await copyFile(join(example, file), join(app, file));
  }
  const config = await readFile(join(example, "tsconfig.app.json"), "utf8");
  const project = JSON.parse(config);
  project.compilerOptions.exactOptionalPropertyTypes = input.exact ?? false;
  project.compilerOptions.noUncheckedIndexedAccess = input.unchecked ?? false;
  await writeFile(join(app, "tsconfig.app.json"), JSON.stringify(project));
  await writeFile(
    join(app, "src/main.ts"),
    `
import { bootstrapApplication } from "@angular/platform-browser";
import { Component } from "@angular/core";
import { provideRouter, RouterOutlet } from "@angular/router";
import { routes } from "../generated/routes.generated.js";
@Component({ selector: "proof-app", imports: [RouterOutlet], template: "<router-outlet />" })
class App {}
bootstrapApplication(App, { providers: [provideRouter(routes)] }).catch(console.error);
`,
  );
  await writeFile(join(app, "src/maps.ts"), input.maps ?? "export {};");
  await writeFile(
    join(app, "src/routes/route.ts"),
    `
import { defineRoute } from "@loozo/angular-router";
${imports(input.parentImports, "../maps.js")}
export default ${input.parent ?? 'defineRoute("", {})'};
`,
  );
  await writeFile(
    join(app, "src/routes/child/route.ts"),
    `
import { defineRoute } from "@loozo/angular-router";
import parent from "../route.js";
${imports(input.imports, "../../maps.js")}
export default defineRoute("child", { parent }).resolve(${input.resolve});
`,
  );
  await writeFile(
    join(app, "src/routes/child/page.ts"),
    `
import { Component } from "@angular/core";
import { injectRoute } from "./route.generated.js";
import { injectActiveRoute } from "../../../generated/routes.generated.js";
import { destination } from "./destination.generated.js";
${imports(input.pageImports, "../../maps.js")}
${input.prelude ?? ""}
function attempt(fn: () => unknown) {
  try {
    const value = fn();
    return { type: typeof value, value: String(value) };
  } catch (error) {
    return { error: String(error) };
  }
}
@Component({ template: "Ready" })
export default class Child {
  constructor() {
    const pageData = injectRoute().data();
    const active = injectActiveRoute();
    const check = () => {
      const current = active();
      if (!current) {
        setTimeout(check, 10);
        return;
      }
      if (!current.is(destination)) throw new Error("Unexpected active route");
      const activeData = current.data();
      document.title = JSON.stringify([
        attempt(() => ${read("pageData")}),
        attempt(() => ${read("activeData")})
      ]);
    };
    setTimeout(check, 0);
  }
}
`,
  );
}

async function visit(browser, path) {
  if (!/^\/child(?:[?#].*)?$/.test(path)) {
    throw new Error("Visit /child with an optional query or fragment");
  }
  const origin = "http://router.test";
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text().slice(0, 500));
    }
  });
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        return route.abort();
      }
      let file = url.pathname;
      if (file === "/child") {
        file = "/index.html";
      }
      return route.fulfill({ path: join(app, "dist/proof/browser", file) });
    });
    await page.goto(origin + path);
    await page.waitForFunction(() => document.title.startsWith("["), undefined, { timeout: 15000 });
    const title = await page.title();
    const [pageRead, activeRead] = JSON.parse(title);
    console.log(JSON.stringify({ name, path, page: pageRead, active: activeRead, errors }));
    if (pageRead.error || activeRead.error || errors.length) {
      process.exitCode = 3;
    }
  } catch (error) {
    console.log(JSON.stringify({ name, path, error: String(error), errors }));
    process.exitCode = 3;
  } finally {
    await page.close();
  }
}

async function run() {
  await generate();
  const cli = join(pkg, "node_modules/@angular/cli/bin/ng.js");
  const build = spawnSync(process.execPath, [cli, "run", "proof:build"], {
    cwd: app,
    encoding: "utf8",
    env: { ...process.env, TMPDIR: join(scratch, "tmp"), NG_CLI_ANALYTICS: "false", NO_COLOR: "1" },
  });
  if (build.error) {
    throw build.error;
  }
  const output = build.stdout + build.stderr;
  console.error(output);
  if (build.signal) {
    throw new Error(`Build received ${build.signal}`);
  }
  const codes = output.match(/\bTS\d+\b/g) ?? [];
  console.log(
    JSON.stringify({
      name,
      build: build.status,
      codes,
      exact: input.exact ?? false,
      unchecked: input.unchecked ?? false,
    }),
  );
  if (build.status !== 0) {
    process.exitCode = 2;
    return;
  }
  const { chromium } = await import(pathToFileURL(join(pkg, "node_modules/playwright/index.mjs")));
  const browser = await chromium.launch({ headless: true });
  try {
    for (const path of visits) {
      await visit(browser, path);
    }
  } finally {
    await browser.close();
  }
}

try {
  await run();
} finally {
  await rm(scratch, { recursive: true, force: true });
}
