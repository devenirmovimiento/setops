import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Solo los tests rápidos: los de extremo a extremo van con `npm run test:e2e`.
  test: { include: ["tests/**/*.test.ts"], exclude: [...configDefaults.exclude, "tests/e2e/**"], environment: "node" },
});
