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

// Both tiers run reduced motion only on the Presence specs: the cases that need the project's
// preference to cover Presence and its composers. Other specs either don't react to it, react
// outside Presence (ScrollArea's hide transition, left uncovered) or set it per case (Toast's TO5).
//
// The commit tier runs chromium only; the release tier runs all three engines.
//
// The commit tier also runs the other axes only where they reach the library. A project's `grep`
// also sees the file name. Production and incremental hydration change only creation through
// hydration and Angular's production errors; the Calendar's seed cases (CA10–CA12), its split
// Heading boundary (CA21), its hydrated several days and range (CA23) and its hydrated years view
// and month Calendar (CA44), and the date field's seed (DF12) and its typing replayed into a
// hydrating block (DF13), the time field's and the date-time field's seeds under eager and
// incremental hydration (DF32, DF47), and the Menu's server HTML and deferred items
// (MN8), its checkable items' server HTML (MN23) and its submenus' server HTML (MN33), the Toast
// region's server HTML (TO1) and its toasts waiting for, and replaced before, a deferred region
// (TO7), the Slider's server HTML (SL1), its input replayed into a hydrating slider (SL12), the
// same two for a vertical slider (SL17, SL20) and for several thumbs (SL21, SL30), a consumer-bound
// Thumb role (SL33), and
// the number field's server HTML in a Field (NF9) and its text typed or stepped before its block
// hydrates (NF12), the OTP field's server HTML (OT11) and its digits typed before its block
// hydrates (OT12), the file field's server HTML (FF2), its picks and departures before hydration
// (FF7) and its split layouts (FF9), the mixed Checkbox's server HTML (J10) and its click replayed
// into a hydrating select-all parent (J13), Progress's server HTML (PR2) and its bar in a
// dehydrated block (PR7), and the Avatar's server HTML and first client pass (AV2), its images
// completed before hydration (AV3), its image events while dormant (AV4), its split boundary (AV10)
// and its fallback-delay recipe before hydration (AV11), the ScrollArea's server HTML and first
// client pass (SA2), its input and a resting pointer before hydration (SA3), its split boundaries
// (SA12), its authored hydrate triggers (SA18) and what hydration keeps between its passes (SA19),
// the Meter's server HTML (ME2) and its gauge in a dehydrated block (ME7), Pagination's server
// HTML (PG2), its click held before hydration (PG11), its step replayed against a page that changed
// while its block was dehydrated (PG12) and its link activated before its block hydrates (PG13),
// the Menubar's server HTML (MB2), its replaced Options after hydration (MB5), its split
// boundaries (MB16) and its replayed trigger click (MB26), the Stepper's server HTML (SP2), its
// clicks before hydration (SP18) and its Trigger in a dehydrated block (SP19), the table of
// contents' server HTML and hydration (TC2) and its split hydrate boundaries with fragment clicks
// held before hydration (TC11), Sort's server HTML (SH1), its hydration and the presses and
// link clicks held in its dormant blocks (SH9) and its table nested in a deferred block (SH10), and
// the Fieldset's server HTML (FS2), its server Legend and Errors removed after hydration (FS3),
// its Legend in a dehydrated block (FS4) and its shared authored description ID (FS8), the
// Checkbox group's server HTML (CG1), its clicks replayed before hydration (CG9) and its split
// hydrate boundary (CG10), the password field's server HTML and hydration (PW1), text typed
// before hydration (PW10), its child-view transient (PW12), split boundaries (PW14), replayed
// presses (PW15) and visible start (PW16), the selection indicator's server HTML, hydration, split
// boundaries and held replay (SI2), and the context menu's server HTML (CM2), its area and Content
// removed and remounted (CM12), its replayed gesture (CM20), its split boundaries (CM26, CM40) and
// its replaced root Options (CM27), the Rating's server HTML and hydration (RT1), its clicks
// (RT12) and keys (RT13) replayed before hydration, its split hydrate boundary (RT14), a replayed
// focus the user has left or still holds (RT16), a hover alone before hydration (RT17) and a
// queued click on a step whose fieldset is then disabled (RT18), the Hover card's server HTML
// and hydration (HC1), its initially open server render (HC27), its replayed focus and blur (HC28)
// and its split boundary (HC29), the Tree's server HTML and hydration (TR1), its Groups in a
// child component through hydration (TR17), its clicks and key replayed before hydration (TR18),
// and input that reaches its items before their first update: clicks in arrival order across child components
// (TR28), a focus kept (TR29) or left (TR30), a Toggle click (TR31) and a throwing write that
// leaves later clicks applied (TR33), the Autocomplete's search recipe submitted before and
// after hydration (AC4), its server HTML (AC13, AC28), its draft adopted and its replayed events
// ignored (AC29) and its split hydrate boundaries (AC31), the Navigation menu's server HTML
// and hydration (NV1), its initially open server render (NV8), its replayed clicks, Escape and
// focus (NV9) and its split boundary (NV10), the colour picker's server HTML and hydration (CP5), a
// server-only readonly its hydration removes (CP20), a standalone slider's server HTML (CP22) and
// its key and press replayed before hydration (CP24), the colour area's server HTML and hydration
// (CP25), its server-only readonly and Field associations (CP32) and its key and presses replayed
// before hydration (CP33), the colour field's and swatches' server HTML and hydration (CP39,
// CP51), a hydrated Input's text held through a composition (CP47), the field's text and blur and
// a swatch click replayed before hydration (CP49, CP60), their split hydrate boundaries (CP50,
// CP60) and the integrated theme picker's server render and replayed click (CP62), the Splitter's server HTML and hydration (SR1), its key (SR5) and
// press (SR8) replayed before hydration, its split hydrate boundaries (SR14, SR15), its composed
// parts' server values (SR16) and, since its keys, drags and collapse are its core, its keys (SR4),
// drags (SR6) and Enter's collapse with `inert` (SR11), the Dialog Swipe handle's server element
// and a press held across its hydration (SW13), the Carousel's server HTML and hydration (CR2),
// its Next replayed before hydration (CR20), its scroll adopted at hydration (CR21), its
// non-first initial slide (CR22), its replayed rotation press (CR23) and its focus (CR24) and
// pointer (CR25) at hydration, and the Reorder list's server HTML (DN9), its key, Move click and
// drag before hydration (DN10), its split hydrate boundary (DN11), its composed parts' server
// values (DN12) and, since they are its core, its keyboard grab (DN6) and pointer drag (DN7),
// check what hydration keeps, so they run there too. The Checkbox's leak check (J14) does for the
// optimized build. The Hover card's and the Autocomplete's
// specs run under reduced motion too, as the other Popover compositions with Presence-retained
// Content do, and so do the Navigation menu's, whose Panels Presence retains through an exit, the
// Swipe handle's, whose exits continue Presence's, and the Carousel's, whose moves and rotation
// follow the preference.
const presenceSpecs =
  /\b(?:core|composition|popover|tooltip|hover-card|autocomplete|navigation-menu|dialog-swipe|carousel|lifetimes|hydration)\.spec\.ts\b/;
const hydrationAndErrorCases =
  /\b(?:hydration|errors)\.spec\.ts\b|\bH\d+\b|\bCA(?:1[0-2]|2[13]|44)\b|\bDF(?:1[23]|32|47)\b|\bMN(?:8|23|33)\b|\bTO[17]\b|\bSL(?:1|12|17|2[01]|3[03])\b|\bNF(?:9|12)\b|\bOT(?:11|12)\b|\bY26\b|\bFF(?:2|7|9)\b|\bJ1[034]\b|\bPR(?:2|7)\b|\bAV(?:2|3|4|10|11)\b|\bSA(?:2|3|12|18|19)\b|\bME(?:2|7)\b|\bPG(?:2|1[1-3])\b|\bMB(?:2|5|16|26)\b|\bSP(?:2|18|19)\b|\bTC(?:2|11)\b|\bSH(?:1|9|10)\b|\bFS(?:[2-4]|8)\b|\bCG(?:1|9|10)\b|\bPW(?:1|1[02456])\b|\bSI2\b|\bCM(?:2|12|20|26|27|40)\b|\bRT(?:1|1[2-4678])\b|\bHC(?:1|2[7-9])\b|\bTR(?:1|1[78]|2[7-9]|3[013])\b|\bAC(?:4|13|2[89]|31)\b|\bNV(?:1|8|9|10)\b|\bCP(?:5|2[0245]|3[239]|4[79]|5[01]|6[02])\b|\bSR(?:1|4|5|6|8|1[1456])\b|\bSW13\b|\bCR(?:2|2[0-5])\b|\bDN(?:6|7|9|1[0-2])\b/;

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

// Read by the optional forensic hooks in the main process.
process.env.ORIGAMI_EVIDENCE_DIR = evidenceDirectory;

let forensicSetup: string[] = [];
let forensicTeardown: string[] = [];

if (process.env.ORIGAMI_FORENSIC === "1") {
  forensicSetup = ["./source-identity.mjs"];
  forensicTeardown = ["./source-freshness.mjs"];
}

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
    globalSetup: forensicSetup,
    globalTeardown: forensicTeardown,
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
    // After the servers start: any forensic fingerprint, then one sequential request per fixture route.
    globalSetup: [...forensicSetup, "./warm-servers.mjs"],
    globalTeardown: forensicTeardown,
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
