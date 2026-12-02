// Base de datos SQLite local con el módulo `node:sqlite` de Node (sin dependencias
// nativas que compilar). Las migraciones se aplican solas al abrirla.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { aplicarMigraciones } from "./migraciones";

/** Ruta del archivo: `SETOPS_DB` o `datos/setops.db` dentro de web/. */
export function rutaBaseDeDatos(): string {
  const configurada = process.env.SETOPS_DB?.trim();
  return configurada ? path.resolve(configurada) : path.join(process.cwd(), "datos", "setops.db");
}

const global_ = globalThis as unknown as { __setopsDb?: DatabaseSync };

export function abrirBaseDeDatos(ruta: string): DatabaseSync {
  if (ruta !== ":memory:") mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  aplicarMigraciones(db);
  return db;
}

/** Conexión compartida del proceso (sobrevive a la recarga en caliente de `next dev`). */
export function db(): DatabaseSync {
  global_.__setopsDb ??= abrirBaseDeDatos(rutaBaseDeDatos());
  return global_.__setopsDb;
}
