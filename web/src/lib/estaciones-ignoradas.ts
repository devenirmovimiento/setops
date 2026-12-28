// Las cajas que se quitaron al restablecer la instalación (src/lib/restablecer.ts): siguen
// encendidas y anunciándose por mDNS, y sin esto el descubrimiento continuo
// (src/lib/descubrimiento.ts) las volvería a dar de alta al minuto. Se guardan sus MAC en
// `ajustes_web`. Darlas de alta a mano, por su IP o con «Buscar en la red», las readmite.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";

const AJUSTE_IGNORADAS = "estaciones_ignoradas";

/** La MAC solo con sus cifras: el anuncio y `/api/info` pueden escribirla distinto. */
const limpia = (mac: string) => mac.toLowerCase().replace(/[^0-9a-f]/g, "");

function leer(db: DatabaseSync): string[] {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_IGNORADAS) as { valor: string } | undefined;
  try {
    const v: unknown = JSON.parse(f?.valor ?? "[]");
    return Array.isArray(v) ? v.filter((m) => typeof m === "string") : [];
  } catch {
    return [];
  }
}

function guardar(macs: string[], db: DatabaseSync): void {
  if (macs.length === 0) {
    db.prepare("DELETE FROM ajustes_web WHERE clave = ?").run(AJUSTE_IGNORADAS);
    return;
  }
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_IGNORADAS, JSON.stringify(macs), Math.floor(Date.now() / 1000));
}

export function estaIgnorada(mac: string, db: DatabaseSync = dbCompartida()): boolean {
  return leer(db).includes(limpia(mac));
}

export function ignorarEstaciones(macs: readonly string[], db: DatabaseSync = dbCompartida()): void {
  guardar([...new Set([...leer(db), ...macs.map(limpia)])], db);
}

/** La persona la ha vuelto a dar de alta: deja de ignorarse. */
export function readmitirEstacion(mac: string, db: DatabaseSync = dbCompartida()): void {
  const antes = leer(db);
  const despues = antes.filter((m) => m !== limpia(mac));
  if (despues.length !== antes.length) guardar(despues, db);
}
