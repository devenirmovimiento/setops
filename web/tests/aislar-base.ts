// Se carga antes de cada archivo de test (vitest.config.ts, setupFiles). Cada archivo
// tiene su propia base SQLite temporal en SETOPS_DB: lo que llegue a la conexión
// compartida (`db()` de src/lib/db, el valor por defecto de casi todo src/lib) no
// toca nunca web/datos/setops.db ni la comparte con otros workers de vitest, que
// corren en paralelo y aplicaban las migraciones a la vez sobre el mismo archivo.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll } from "vitest";

const global_ = globalThis as unknown as { __setopsDb?: DatabaseSync };

const carpeta = mkdtempSync(path.join(tmpdir(), "setops-test-"));
process.env.SETOPS_DB = path.join(carpeta, "setops.db");
global_.__setopsDb = undefined;

afterAll(() => {
  global_.__setopsDb?.close();
  global_.__setopsDb = undefined;
  rmSync(carpeta, { recursive: true, force: true });
});
