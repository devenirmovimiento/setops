// Pruebas de extremo a extremo (`npm run test:e2e`): compilan si hace falta y arrancan
// la web con `next start` contra el simulador. Lentas: fuera de `npm test`.

import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/e2e/**/*.e2e.ts"],
    environment: "node",
    // Resumen de los archivos que saltaron el navegador por no tener Chromium (tests/e2e/navegador.ts).
    globalSetup: ["./tests/e2e/navegador-registro.ts"],
    // Un solo entorno a la vez: cada archivo levanta su propia web.
    fileParallelism: false,
    // beforeAll puede incluir `next build`.
    hookTimeout: 300_000,
    testTimeout: 30_000,
  },
});
