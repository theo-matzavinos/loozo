import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: {
    alias: {
      "@loozo/angular-router/_core": fileURLToPath(
        new URL("./_core/src/index.ts", import.meta.url),
      ),
    },
  },
  test: { include: ["tests/**/*.oracle.test.ts"] },
});
