// Novedades de la web (/referencia/novedades): las últimas entradas de CHANGELOG.md que tocan a
// la web de la versión instalada, y el aviso discreto tras una actualización.
//
// CHANGELOG.md está en la raíz del repositorio: se lee de la carpeta de la web o de la de
// arriba (`npm start` desde web/), o de la que diga `SETOPS_CHANGELOG`. La imagen Docker lo
// lleva si se construye con `scripts/publicar.sh`, que lo copia al contexto; si no lo
// encuentra, la página lo dice y no hay aviso.
//
// El aviso: la web guarda en `ajustes_web` la huella de las novedades que ya se han visto. La
// primera vez solo la apunta (una instalación nueva no tiene nada «nuevo»); si después cambia
// (se ha actualizado la web), la barra superior avisa hasta que se abren las novedades o se
// cierra el aviso.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "@/lib/db";
import { modoDemo } from "@/lib/demo";
import { compararVersiones } from "@/lib/firmware-disponible";
import { leerAjusteWeb } from "@/lib/informes";
import paquete from "../../package.json";

/** Versión de la web instalada (la de web/package.json). */
export const VERSION_WEB: string = paquete.version;

/** Clave de `ajustes_web` con la huella de las novedades vistas. */
export const AJUSTE_NOVEDADES = "novedades_vistas";

/** Cuántas versiones enseña la página. */
export const VERSIONES_EN_NOVEDADES = 3;

export interface EntradaNovedades {
  /** «Sin publicar» o el número de versión. */
  version: string | null;
  /** Lo que acompaña al título: la fecha, o «sin publicar todavía». */
  nota: string | null;
  /** Cada cambio, con sus líneas ya unidas (markdown en línea: `código`, **negrita**, [enlaces](…)). */
  cambios: string[];
}

/** Une las líneas de un elemento de lista de markdown y separa los elementos. */
function elementos(lineas: readonly string[]): string[] {
  const salida: string[] = [];
  for (const linea of lineas) {
    if (/^- /.test(linea)) salida.push(linea.slice(2).trim());
    else if (salida.length > 0 && linea.trim() !== "" && /^\s/.test(linea)) salida[salida.length - 1] += ` ${linea.trim()}`;
    else if (linea.trim() !== "" && !/^#/.test(linea)) salida.push(linea.trim());
  }
  return salida;
}

/**
 * Las entradas de la web del CHANGELOG, de la más nueva a la más antigua: lo «Sin publicar»
 * (su apartado «### Web»), si hay algo, y cada «## Web X.Y.Z» hasta `instalada` incluida.
 * Lo del firmware no sale: tiene su propia versión en cada estación.
 */
export function entradasWeb(texto: string, instalada: string = VERSION_WEB): EntradaNovedades[] {
  const secciones: { titulo: string; lineas: string[] }[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    if (/^## /.test(linea)) secciones.push({ titulo: linea.slice(3).trim(), lineas: [] });
    else secciones.at(-1)?.lineas.push(linea);
  }
  const salida: EntradaNovedades[] = [];
  for (const s of secciones) {
    if (/^sin publicar$/i.test(s.titulo)) {
      const inicio = s.lineas.findIndex((l) => /^### Web\s*$/.test(l));
      if (inicio < 0) continue;
      const fin = s.lineas.findIndex((l, i) => i > inicio && /^### /.test(l));
      const cambios = elementos(s.lineas.slice(inicio + 1, fin < 0 ? undefined : fin));
      if (cambios.length > 0) salida.push({ version: null, nota: "sin publicar", cambios });
      continue;
    }
    const m = /^Web (\d+\.\d+\.\d+)(?:\s+[—-]\s+(.*))?$/.exec(s.titulo);
    if (!m) continue;
    if ((compararVersiones(m[1], instalada) ?? 0) > 0) continue;
    salida.push({ version: m[1], nota: m[2]?.trim() || null, cambios: elementos(s.lineas) });
  }
  return salida;
}

/** Dónde buscar CHANGELOG.md, en orden. */
export function rutasChangelog(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string[] {
  const propia = env.SETOPS_CHANGELOG?.trim();
  return [...(propia ? [propia] : []), path.join(cwd, "CHANGELOG.md"), path.join(cwd, "..", "CHANGELOG.md")];
}

export interface Novedades {
  /** Las entradas que se enseñan (como mucho `VERSIONES_EN_NOVEDADES`). */
  entradas: EntradaNovedades[];
  /** Huella de lo enseñado: cambia cuando cambian las novedades. `null` sin CHANGELOG. */
  huella: string | null;
}

let enMemoria: { clave: string; novedades: Novedades } | null = null;

/** Las novedades de la versión instalada. El archivo no cambia mientras la web corre: se lee una vez. */
export function leerNovedades(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): Novedades {
  const ruta = rutasChangelog(env, cwd).find((r) => existsSync(r)) ?? null;
  const clave = `${ruta}`;
  if (enMemoria?.clave === clave) return enMemoria.novedades;
  let novedades: Novedades = { entradas: [], huella: null };
  if (ruta) {
    try {
      const entradas = entradasWeb(readFileSync(ruta, "utf8")).slice(0, VERSIONES_EN_NOVEDADES);
      const huella = createHash("sha256").update(`${VERSION_WEB}\n${JSON.stringify(entradas[0] ?? null)}`).digest("hex").slice(0, 16);
      novedades = { entradas, huella };
    } catch {
      // Ilegible: como si no estuviera.
    }
  }
  enMemoria = { clave, novedades };
  return novedades;
}

/** Olvida lo leído (para los tests). */
export function olvidarNovedades(): void {
  enMemoria = null;
}

function guardarHuella(huella: string, db: DatabaseSync, ahora_s: number): void {
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_NOVEDADES, huella, ahora_s);
}

/**
 * Si hay que avisar de novedades: la huella guardada existe y es otra. La primera vez la
 * guarda sin avisar.
 */
export function hayNovedadesSinVer(
  huella: string | null,
  db: DatabaseSync = dbCompartida(),
  ahora_s = Math.floor(Date.now() / 1000),
): boolean {
  if (modoDemo()) return false;
  if (!huella) return false;
  const vista = leerAjusteWeb(AJUSTE_NOVEDADES, db);
  if (vista === null) {
    guardarHuella(huella, db, ahora_s);
    return false;
  }
  return vista !== huella;
}

/** Apunta las novedades como vistas. */
export function marcarNovedadesVistas(huella: string | null, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  // En la demo una visita (un GET) no escribe nada: la página no tiene aviso que quitar.
  if (modoDemo()) return;
  if (huella) guardarHuella(huella, db, ahora_s);
}
