import { defineConfig } from "playwright/test";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import type { LaunchOptions, Project, PlaywrightTestConfig } from "playwright/test";
import { webkitLaunchOptions } from "./webkit-launch.js";

type Server = Exclude<NonNullable<PlaywrightTestConfig["webServer"]>, unknown[]>;
type BrowserName = "chromium" | "firefox" | "webkit";

const suite = process.env.ORIGAMI_SUITE ?? "product";
const target = process.env.ORIGAMI_MATRIX_TARGET;
const selectedBrowser = process.env.ORIGAMI_BROWSER;
const tier = process.env.ORIGAMI_TIER ?? "release";
const selectedShard = process.env.ORIGAMI_SHARD;
const browserNames: BrowserName[] = ["chromium", "firefox", "webkit"];

assert.ok(
  suite === "product" || suite === "calibration",
  "ORIGAMI_SUITE must be product or calibration",
);
assert.ok(
  selectedBrowser === undefined || browserNames.some((name) => name === selectedBrowser),
  "ORIGAMI_BROWSER must name chromium, firefox or webkit",
);
assert.ok(tier === "commit" || tier === "release", "ORIGAMI_TIER must be commit or release");

// The commit tier runs chromium only; the release tier runs all three engines.
//
// Both tiers run reduced motion only on the Presence specs: Presence and the primitives composed
// with it wait for exit animations, which the fixtures drop under the preference. Other specs
// don't react to it, react outside Presence (ScrollArea's hide transition, left uncovered) or set
// it per case (Toast's TO5).
//
// Production and incremental hydration change only creation through hydration, input replayed into
// it and Angular's production errors, so in those builds the commit tier runs only the cases that
// check them, and the Checkbox's leak check (J14). The Splitter's keys, drags and collapse (SR4,
// SR6, SR11) and the Reorder's keyboard grab and drag (DN6, DN7) run there too: they are those
// primitives' core behavior. A `grep` also sees the file name.
const presenceSpecs =
  /\b(?:core|composition|popover|tooltip|hover-card|autocomplete|navigation-menu|dialog-swipe|carousel|hydration)\.spec\.ts\b/;
const hydrationAndErrorCases =
  /\b(?:hydration|errors)\.spec\.ts\b|\bH\d+\b|\bCA(?:1[0-2]|2[13]|44)\b|\bDF(?:1[23]|23|32|37|47)\b|\bMN(?:8|23|33)\b|\bTO[17]\b|\bSL(?:1|12|17|2[01]|3[03])\b|\bNF(?:9|12)\b|\bOT(?:11|12)\b|\bY26\b|\bFF(?:2|7|9)\b|\bJ1[034]\b|\bPR(?:2|7)\b|\bAV(?:2|3|4|10|11)\b|\bSA(?:2|3|12|18|19)\b|\bME(?:2|7)\b|\bPG(?:2|1[1-3])\b|\bMB(?:2|5|16|26)\b|\bSP(?:2|18|19)\b|\bTC(?:2|11)\b|\bSH(?:1|9|10)\b|\bFS(?:[2-4]|8)\b|\bCG(?:1|9|10)\b|\bPW(?:1|1[02456])\b|\bSI2\b|\bCM(?:2|12|20|26|27|40)\b|\bRT(?:1|1[2-4678])\b|\bHC(?:1|2[7-9])\b|\bTR(?:1|1[78]|2[7-9]|3[013])\b|\bAC(?:4|13|2[89]|31)\b|\bNV(?:1|8|9|10)\b|\bCP(?:5|2[0245]|3[239]|4[79]|5[01]|6[02])\b|\bSR(?:1|4|5|6|8|1[1456])\b|\bSW13\b|\bCR(?:2|2[0-5])\b|\bDN(?:6|7|9|1[0-2])\b/;

let browsers = browserNames;

if (tier === "commit") {
  assert.ok(
    selectedBrowser === undefined || selectedBrowser === "chromium",
    "The commit tier runs chromium only; focus another engine in the release tier",
  );
  browsers = ["chromium"];
}

if (selectedBrowser) {
  browsers = browserNames.filter((name) => name === selectedBrowser);
}

// One CI runner's share of the selected product rows: Playwright cuts them by spec file and project.
let shard: PlaywrightTestConfig["shard"] = null;

if (selectedShard) {
  const parts = /^([1-9]\d*)\/([1-9]\d*)$/.exec(selectedShard);

  assert.ok(parts, 'ORIGAMI_SHARD must be "<current>/<total>"');
  assert.equal(suite, "product", "ORIGAMI_SHARD splits the product suite only");
  shard = { current: Number(parts[1]), total: Number(parts[2]) };
}

/** Only an actually selected WebKit project evaluates the optional private dependency setup. */
function launchOptions(browserName: BrowserName): LaunchOptions {
  if (browserName === "webkit") {
    return webkitLaunchOptions();
  }

  return { headless: true };
}

// Explicit opt-in: serve the production outputs `acceptance:aot` just built instead of rebuilding.
let productionBuild = "";

if (process.env.ORIGAMI_PREBUILT !== "1") {
  productionBuild =
    "node ../../node_modules/@angular/cli/bin/ng.js build consumer --configuration ";
}

function productionCommand(configuration: string, output: string, port: number): string {
  const serve = `PORT=${port} node dist/${output}/server/server.mjs`;

  if (!productionBuild) {
    return serve;
  }

  return `${productionBuild}${configuration} && ${serve}`;
}

// The servers render in UTC+14 while Calendar cases browse at UTC−11 or another zone, so a
// "today" computed twice, once by the server and once by the browser, can't go unnoticed (CA10).
const serverEnvironment = { TZ: "Pacific/Kiritimati" };

// Development runs without HMR (`--no-hmr`): with it, Angular fetches deferred chunks eagerly.
const servers: Record<string, Server> = {
  "development-eager": {
    cwd: resolve(".scratch/consumer"),
    command:
      "node ../../node_modules/@angular/cli/bin/ng.js serve consumer --configuration development-eager --host 127.0.0.1 --port 4320 --no-hmr",
    url: "http://127.0.0.1:4320/core",
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnvironment,
  },
  "development-incremental": {
    cwd: resolve(".scratch/consumer"),
    command:
      "node ../../node_modules/@angular/cli/bin/ng.js serve consumer --configuration development-incremental --host 127.0.0.1 --port 4321 --no-hmr",
    url: "http://127.0.0.1:4321/core",
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnvironment,
  },
  "production-eager": {
    cwd: resolve(".scratch/consumer"),
    command: productionCommand("production-eager", "consumer-eager", 4322),
    url: "http://127.0.0.1:4322/core",
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnvironment,
  },
  "production-incremental": {
    cwd: resolve(".scratch/consumer"),
    command: productionCommand("production-incremental", "consumer-incremental", 4323),
    url: "http://127.0.0.1:4323/core",
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnvironment,
  },
};

assert.ok(
  target === undefined || Object.hasOwn(servers, target),
  "ORIGAMI_MATRIX_TARGET must name one of the four runtime-hydration groups",
);

// One fixed results directory per selection; a rerun of the same selection replaces it. The commit
// tier selects other cases than the release tier, so it never shares a release directory.
let scope = "all";

if (suite === "product" && target) {
  scope = target;
}

if (tier === "commit") {
  scope = `${scope}-commit`;
} else if (selectedBrowser) {
  scope = `${scope}-${selectedBrowser}`;
}

if (shard) {
  scope = `${scope}-${shard.current}-of-${shard.total}`;
}

const evidenceDirectory = resolve(".acceptance-evidence", suite, scope);

const reporter: PlaywrightTestConfig["reporter"] = [
  ["list"],
  ["json", { outputFile: resolve(evidenceDirectory, "playwright-results.json") }],
];

function calibration(): PlaywrightTestConfig {
  const projects: Project[] = [];

  for (const browserName of browsers) {
    projects.push({
      name: `${browserName}-native-observer`,
      use: { browserName, launchOptions: launchOptions(browserName) },
    });
  }

  /** Native runner calibration only: no product imports, SSR servers or qualification claims. */
  return {
    testDir: ".",
    testMatch: "observer-calibration.test.ts",
    outputDir: resolve(evidenceDirectory, "browser-results"),
    reporter,
    timeout: 20_000,
    retries: 0,
    workers: 1,
    projects,
  };
}

function product(): PlaywrightTestConfig {
  const projects: Project[] = [];

  for (const browserName of browsers) {
    for (const runtime of ["development", "production"] as const) {
      for (const hydration of ["eager", "incremental"] as const) {
        const group = `${runtime}-${hydration}`;

        if (target && target !== group) {
          continue;
        }

        const server = servers[group]!;

        for (const motion of ["no-preference", "reduce"] as const) {
          const project: Project = {
            name: `${browserName}-${runtime}-${hydration}-${motion}`,
            metadata: { runtime, hydration, motion },
            use: {
              browserName,
              baseURL: new URL(server.url!).origin,
              reducedMotion: motion,
              launchOptions: launchOptions(browserName),
            },
          };

          if (tier === "commit" && group !== "development-eager") {
            if (motion === "reduce") {
              continue;
            }

            project.grep = hydrationAndErrorCases;
          } else if (motion === "reduce") {
            project.grep = presenceSpecs;
          }

          projects.push(project);
        }
      }
    }
  }

  let webServer = Object.values(servers);

  if (target) {
    // Official Angular build setting limits processing workers; no resource cap is relaxed.
    webServer = [{ ...servers[target]!, env: { ...serverEnvironment, NG_BUILD_MAX_WORKERS: "2" } }];
  }

  /** Ordinary matching server(s) only; no alternate rendering/runtime or mode annotations. */
  return {
    testDir: ".",
    testMatch: "*.spec.ts",
    outputDir: resolve(evidenceDirectory, "browser-results"),
    reporter,
    metadata: {
      suite,
      tier,
      matrixTarget: target ?? "all",
      browser: selectedBrowser ?? (tier === "commit" ? "chromium" : "all"),
    },
    // After the servers start: one sequential request per fixture route.
    globalSetup: "./warm-servers.mjs",
    timeout: 45_000,
    expect: { timeout: 12_000 },
    retries: 0,
    // Test files run in parallel, each file's tests in order; `--workers=1` serializes a diagnostic run.
    workers: "50%",
    shard,
    use: {
      viewport: { width: 1200, height: 1000 },
      trace: "retain-on-failure",
      screenshot: "only-on-failure",
    },
    projects,
    webServer,
  };
}

let config = product();

if (suite === "calibration") {
  config = calibration();
}

export default defineConfig(config);
