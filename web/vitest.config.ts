import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import mdx from "@mdx-js/rollup";
import remarkGfm from "remark-gfm";

// Zona horaria fija para los tests, sea cual sea la de la máquina (src/lib/zona-horaria.ts usa la
// del proceso si falta `SETOPS_TZ`): así `npm test` da lo mismo con TZ=UTC o en Auckland. Se pone
// aquí, antes de arrancar los workers, para que la hereden desde el principio; aislar-base.ts la
// repite en cada archivo por si un test la cambia.
export const ZONA_TESTS = "Europe/Madrid";
process.env.TZ = ZONA_TESTS;
process.env.SETOPS_TZ = ZONA_TESTS;

export default defineConfig({
  // Las páginas con contenido en MDX (la guía de construcción), igual que las compila Next
  // (next.config.ts): con remark-gfm y con los componentes de src/mdx-components.tsx.
  plugins: [mdx({ remarkPlugins: [remarkGfm], providerImportSource: fileURLToPath(new URL("./src/mdx-components.tsx", import.meta.url)) })],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Solo los tests rápidos: los de extremo a extremo van con `npm run test:e2e`.
  // Cada archivo, con su propia base temporal (tests/aislar-base.ts).
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/e2e/**"],
    environment: "node",
    setupFiles: ["./tests/aislar-base.ts"],
    env: { TZ: ZONA_TESTS, SETOPS_TZ: ZONA_TESTS },
    // Con los 111 archivos en paralelo, alguno de los pesados (las horas simuladas del motor
    // de alertas, el catálogo entero) pasa de los 5 s por defecto en una máquina cargada.
    testTimeout: 20_000,
  },
});
