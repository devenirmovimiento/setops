// Base de datos SQLite local con el módulo `node:sqlite` de Node (sin dependencias
// nativas que compilar). Las migraciones se aplican solas al abrirla.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { aplicarMigraciones } from "./migraciones";

/**
 * Ruta del archivo, por orden: `SETOPS_DB` (una ruta), `DATABASE_URL` si es de SQLite
 * (`file:/data/setops.db` o una ruta sin esquema) o `datos/setops.db` dentro de web/.
 * Un `DATABASE_URL` de otro motor (`postgresql://…`) no vale aquí y se ignora.
 */
export function rutaBaseDeDatos(env: Record<string, string | undefined> = process.env): string {
  const configurada = env.SETOPS_DB?.trim();
  if (configurada) return path.resolve(configurada);
  const desdeUrl = rutaDesdeDatabaseUrl(env.DATABASE_URL);
  if (desdeUrl) return desdeUrl;
  return path.join(process.cwd(), "datos", "setops.db");
}

/** `file:/data/setops.db`, `file:./datos/x.db`, `sqlite:/data/x.db` o una ruta; `null` si es de otro motor. */
export function rutaDesdeDatabaseUrl(url: string | undefined): string | null {
  const valor = url?.trim();
  if (!valor) return null;
  const conEsquema = /^(file|sqlite):(\/\/)?(.*)$/i.exec(valor);
  if (conEsquema) {
    const ruta = conEsquema[3].split("?")[0];
    return ruta ? path.resolve(ruta) : null;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(valor)) return null;
  return path.resolve(valor);
}

const global_ = globalThis as unknown as { __setopsDb?: DatabaseSync };

export function abrirBaseDeDatos(ruta: string): DatabaseSync {
  if (ruta !== ":memory:") mkdirSync(path.dirname(ruta), { recursive: true });
  const db = new DatabaseSync(ruta);
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  aplicarMigraciones(db);
  return db;
}

/** Conexión compartida del proceso (sobrevive a la recarga en caliente de `next dev`). */
export function db(): DatabaseSync {
  global_.__setopsDb ??= abrirBaseDeDatos(rutaBaseDeDatos());
  return global_.__setopsDb;
}
