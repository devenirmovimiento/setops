// Regresión visual (`npm run test:visual`, web/README.md, «Regresión visual»): capturas del
// catálogo, de las pantallas principales y del escenario de 30 cajas, comparadas con las de `tests/visual/referencias/`.
// Compila si hace falta y arranca la web en modo demo con el reloj parado. Fuera de `npm test`
// y de `npm run test:e2e`.

import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/visual/**/*.visual.ts"],
    environment: "node",
    // Resumen de los archivos que saltaron el navegador por no tener Chromium (tests/e2e/navegador.ts).
    globalSetup: ["./tests/e2e/navegador-registro.ts", "./tests/visual/limpiar-resultados.ts"],
    fileParallelism: false,
    // beforeAll puede incluir `next build` y la siembra de la demo.
    hookTimeout: 300_000,
    // Una captura que no coincide se repite hasta tres veces (capturas.visual.ts, INTENTOS).
    testTimeout: 180_000,
  },
});
