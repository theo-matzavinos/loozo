import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [
      "docs/generated/**/*.generated.ts",
      "docs/src/routes/**/route.generated.ts",
      "docs/src/routes/**/destination.generated.ts",
      "docs/src/routes/**/children.generated.ts",
      "packages/angular-router/SPEC.md",
      "examples/angular-router/**/*.generated.ts",
      "packages/angular-router/snippets/**/*.generated.ts",
      "packages/origami-ui/SPEC.md",
      "packages/origami-ui/SPEC-POPOVER.md",
      "packages/origami-ui/acceptance/CASES.md",
      "packages/origami-ui/acceptance/types.ts",
    ],
  },
  lint: {
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      "./tools/origami-lint/plugin.mjs",
    ],
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    // The preset turns every category off, which would drop the correctness rules it doesn't name.
    categories: { correctness: "warn" },
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // node:test runs what these register; their promises need no await.
      "typescript/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            {
              from: "package",
              package: "node:test",
              name: [
                "after",
                "afterEach",
                "before",
                "beforeEach",
                "describe",
                "it",
                "suite",
                "test",
              ],
            },
          ],
        },
      ],
      "typescript/consistent-type-imports": ["error", { disallowTypeAnnotations: false }],
      // Warnings before the preset, with findings left in tests.
      "no-unused-expressions": "warn",
      "no-unused-vars": "warn",
      "require-yield": "warn",
      "typescript/await-thenable": "warn",
      "typescript/no-misused-spread": "warn",
      "typescript/require-array-sort-compare": "warn",
      "typescript/unbound-method": "warn",
      "unicorn/no-useless-spread": "warn",
      // A fix would change behavior: `typeof` guards the build-time locale global, JSON clones drop
      // undefined, and `new URL("./")` keeps its trailing slash.
      "unicorn/no-typeof-undefined": "off",
      "unicorn/prefer-import-meta-properties": "off",
      "unicorn/prefer-structured-clone": "off",
      // The generic route, search and token types are built on these; each use needs its own design.
      "typescript/no-empty-object-type": "off",
      "typescript/no-explicit-any": "off",
      "typescript/no-non-null-assertion": "off",
      "typescript/no-unnecessary-type-assertion": "off",
      "typescript/no-unsafe-argument": "off",
      "typescript/no-unsafe-assignment": "off",
      "typescript/no-unsafe-call": "off",
      "typescript/no-unsafe-member-access": "off",
      "typescript/no-unsafe-return": "off",
      "typescript/no-unsafe-type-assertion": "off",
      "quality/no-chained-type-assertions": "off",
      "quality/no-reflect-apply": "off",
      "quality/no-reflect-get": "off",
      "quality/no-unknown-returns": "off",
      "quality/no-unsafe-dictionary-type": "off",
      // Style and micro-optimizations the code doesn't follow.
      "@nkzw/no-instanceof": "off",
      "import/consistent-type-specifier-style": "off",
      "import/no-namespace": "off",
      "no-console": "off",
      "no-promise-executor-return": "off",
      "no-regex-spaces": "off",
      "no-unexpected-multiline": "off",
      "no-useless-assignment": "off",
      "object-shorthand": "off",
      "oxc/no-accumulating-spread": "off",
      "prefer-arrow-callback": "off",
      "quality/no-array-filter-map": "off",
      "quality/no-conditional-empty-object-spread": "off",
      "typescript/array-type": "off",
      "unicorn/catch-error-name": "off",
      "unicorn/consistent-function-scoping": "off",
      "unicorn/no-array-fill-with-reference-type": "off",
      "unicorn/no-hex-escape": "off",
      "unicorn/no-useless-promise-resolve-reject": "off",
      "unicorn/numeric-separators-style": "off",
      "unicorn/prefer-at": "off",
      "unicorn/prefer-dom-node-append": "off",
      "unicorn/prefer-native-coercion-functions": "off",
      "unicorn/prefer-number-properties": "off",
      "unicorn/prefer-set-has": "off",
      "unicorn/prefer-single-call": "off",
      "unicorn/prefer-string-raw": "off",
      "unicorn/prefer-string-replace-all": "off",
      // No React here; its hook names match ordinary functions.
      "react-hooks/rules-of-hooks": "off",
    },
    overrides: [
      {
        files: [
          "packages/angular-launch/src/**/*.ts",
          "packages/angular-router/{src,_core/src,_generated/src,schematics}/**/*.ts",
          "packages/fold-ui/{components,schematics}/**/*.ts",
          "packages/origami-ui/src/**/*.ts",
          "packages/origami-ui/*/src/**/*.ts",
        ],
        excludeFiles: [
          "packages/origami-ui/{snippets,bench,acceptance,tests}/**",
          "**/*.{test,spec,integration,e2e}.ts",
          "**/{tests,__tests__}/**",
        ],
        rules: {
          "typescript/no-unsafe-argument": "error",
          "typescript/no-unsafe-call": "error",
          "typescript/no-unsafe-member-access": "error",
        },
      },
      // The preset turns these off in TypeScript as the compiler's job, but typescript 6 reports
      // unreachable code only as a suggestion, and they applied there before the preset.
      {
        files: ["**/*.{ts,tsx,mts,cts}"],
        rules: {
          "constructor-super": "warn",
          "getter-return": "warn",
          "no-class-assign": "warn",
          "no-const-assign": "warn",
          "no-dupe-class-members": "warn",
          "no-dupe-keys": "warn",
          "no-func-assign": "warn",
          "no-import-assign": "warn",
          "no-new-native-nonconstructor": "warn",
          "no-obj-calls": "warn",
          "no-setter-return": "warn",
          "no-this-before-super": "warn",
          "no-unreachable": "warn",
          "no-unsafe-negation": "warn",
          "no-with": "warn",
        },
      },
      // Snippets are consumer code shown in the README; consumers' Angular specs import Vitest.
      {
        files: ["packages/angular-router/snippets/**", "packages/angular-launch/snippets/**"],
        rules: { "vite-plus/prefer-vite-plus-imports": "off" },
      },
      // Node's createServer and event listeners take async callbacks in tests, tools and examples.
      {
        files: ["**/tests/**", "**/bench/**", "examples/**", "tools/**"],
        rules: { "typescript/no-misused-promises": ["error", { checksVoidReturn: false }] },
      },
      // JavaScript can't annotate a caught value.
      {
        files: ["**/*.{js,mjs}"],
        rules: { "typescript/use-unknown-in-catch-callback-variable": "off" },
      },
      // The preset turns this off in tests; it warned there before.
      {
        files: [
          "**/*.{test,spec,integration,e2e}.{ts,tsx,mts,cts}",
          "**/__tests__/**/*.{ts,tsx,mts,cts}",
        ],
        rules: { "typescript/unbound-method": "warn" },
      },
      // Oracles rethrow whatever production throws.
      {
        files: ["packages/angular-router/tests/*oracle*.ts"],
        rules: { "typescript/only-throw-error": "off" },
      },
      // Shipped errors. The generation ones already carry the failure in their message or cause, and
      // Launch's stream error would expose the response text that failed to parse.
      {
        files: [
          "packages/angular-launch/src/stream.ts",
          "packages/angular-launch/src/generation/{output-lock,run}.ts",
          "packages/angular-router/src/generation/filesystem.ts",
        ],
        rules: { "preserve-caught-error": "off" },
      },
      // The recorded public type surface.
      {
        files: ["packages/origami-ui/acceptance/types.ts"],
        rules: { "typescript/consistent-type-imports": "off" },
      },
      // The ignored line resolves only in the generated app; the file says why.
      {
        files: ["packages/fold-ui/tests/consumer-app.ts"],
        rules: { "typescript/ban-ts-comment": "off" },
      },
      {
        files: ["examples/angular-launch/runtimes/**"],
        globals: { Deno: "readonly", WebSocketPair: "readonly" },
      },
      // Shipped Origami directives only: snippets are consumer code that may write these attributes.
      {
        files: ["packages/origami-ui/*/src/**/*.ts"],
        excludeFiles: ["packages/origami-ui/snippets/**", "**/*.spec.ts", "**/*.test.ts"],
        rules: { "origami/host-attribute-owner": "error" },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
  },
});
