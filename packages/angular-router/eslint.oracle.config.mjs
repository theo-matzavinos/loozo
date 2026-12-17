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
      "src/generation/files.ts",
      "src/builders/serve.ts",
      "src/builders/serve-events.ts",
    ],
    languageOptions: { parser: typescript },
  },
  // The oracles own `_core/src`, which the production preset's `src/**` doesn't reach.
  {
    files: ["_core/src/**/*.ts"],
    plugins: { oracle: oracles },
    rules: { "oracle/probe-form": "error" },
  },
];
