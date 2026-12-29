// Se carga antes de cada archivo de test (vitest.config.ts, setupFiles). Cada archivo
// tiene su propia base SQLite temporal en SETOPS_DB: lo que llegue a la conexión
// compartida (`db()` de src/lib/db, el valor por defecto de casi todo src/lib) no
// toca nunca web/datos/setops.db ni la comparte con otros workers de vitest, que
// corren en paralelo y aplicaban las migraciones a la vez sobre el mismo archivo.
//
// También fija la zona horaria (`TZ` y `SETOPS_TZ` a Europe/Madrid, como vitest.config.ts): los
// tests dan lo mismo en una máquina en UTC o en Auckland.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, vi } from "vitest";

const global_ = globalThis as unknown as { __setopsDb?: DatabaseSync };

process.env.TZ = "Europe/Madrid";
process.env.SETOPS_TZ = "Europe/Madrid";

const carpeta = mkdtempSync(path.join(tmpdir(), "setops-test-"));
process.env.SETOPS_DB = path.join(carpeta, "setops.db");
global_.__setopsDb = undefined;

afterAll(() => {
  global_.__setopsDb?.close();
  global_.__setopsDb = undefined;
  rmSync(carpeta, { recursive: true, force: true });
});

// Las acciones se llaman aquí fuera de una petición, donde no hay cabeceras que leer: nadie va en
// «solo ver» (src/lib/acceso.ts). Lo prueba de verdad tests/solo-ver.test.ts.
vi.mock("@/lib/acceso-servidor", () => ({ peticionSoloVer: async () => false }));
