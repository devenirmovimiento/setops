import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Solo los tests rápidos: los de extremo a extremo van con `npm run test:e2e`.
  // Cada archivo, con su propia base temporal (tests/aislar-base.ts).
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    environment: "node",
    setupFiles: ["./tests/aislar-base.ts"],
    // Con los 111 archivos en paralelo, alguno de los pesados (las horas simuladas del motor
    // de alertas, el catálogo entero) pasa de los 5 s por defecto en una máquina cargada.
    testTimeout: 20_000,
  },
});
