import { fileURLToPath } from "node:url";

// A plain object, not vite-plus's defineConfig: that one adds Vite+'s own Vitest setup, which
// fails to start under the router's Vitest 4.1.
export default {
  resolve: {
    alias: {
      "@loozo/angular-router/_core": fileURLToPath(
        new URL("./_core/src/index.ts", import.meta.url),
      ),
    },
  },
  test: { include: ["tests/**/*.oracle.test.ts"] },
};
