import assert from "node:assert/strict";
import { resolve } from "node:path";
import { defineConfig } from "playwright/test";
import base from "./playwright.config.js";

// `controls.mjs` runs the product cases against a server it started and warmed itself.
const origin = process.env.ORIGAMI_CONTROLS_ORIGIN;
const output = process.env.ORIGAMI_CONTROLS_OUTPUT;

assert.ok(origin && output, "Run this through `pnpm run test:controls`");

const projects = (base.projects ?? []).map((project) => ({
  ...project,
  use: { ...project.use, baseURL: origin },
}));

export default defineConfig({
  ...base,
  projects,
  outputDir: resolve(output, "browser-results"),
  reporter: [["json", { outputFile: resolve(output, "report.json") }]],
  webServer: undefined,
  globalSetup: undefined,
  globalTeardown: undefined,
  workers: 1,
});
