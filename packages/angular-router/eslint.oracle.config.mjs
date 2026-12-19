// The @tanstack/oracles rules only, over the oracle files and the production source they own:
// `vp check` stays the package's linter for everything else.
import oracles from "@tanstack/eslint-plugin-oracles";
import typescript from "@typescript-eslint/parser";

export default [
  oracles.configs.recommended,
  oracles.configs.production,
  {
    files: [
      "tests/**/*oracle*.ts",
      "_core/src/**/*.ts",
      "_generated/src/**/*.ts",
      "src/generation/files.ts",
      "src/builders/serve.ts",
      "src/builders/serve-events.ts",
      "src/builders/locale-table.ts",
      "schematics/setup.ts",
      "schematics/ng-add/index.ts",
    ],
    languageOptions: { parser: typescript },
  },
  // The oracles own `_core/src`, `_generated/src` and the setup schematics, which the production
  // preset's `src/**` doesn't reach.
  {
    files: [
      "_core/src/**/*.ts",
      "_generated/src/**/*.ts",
      "schematics/setup.ts",
      "schematics/ng-add/index.ts",
    ],
    plugins: { oracle: oracles },
    rules: { "oracle/probe-form": "error" },
  },
];
