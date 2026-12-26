// Etiquetas imprimibles de los cultivos y de las estaciones: nombre, especie, inicio,
// origen y un QR (src/lib/qr.ts, generado aquí, sin servicios externos) que abre su página.
//
// - Formatos pensados para hojas A4 de etiquetas adhesivas comunes (sin separación entre
//   etiquetas, así que la rejilla centrada en la hoja cae sobre ellas) y para papel normal
//   recortable, con líneas de corte.
// - El QR lleva la dirección con la que se está viendo la web, o la que se haya puesto en
//   /sistema («Etiquetas con QR»): desde el móvil la web puede tener otra (la IP de la red
//   local en vez de `localhost`, o un nombre de Tailscale).
// - El de un cultivo lleva `?desde=qr`: su página abre entonces con lo que se hace con el
//   bloque delante (anotar, hacer una foto, apuntar una cosecha).

import type { DatabaseSync } from "node:sqlite";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { textoLote, textoRelacion, type Ascendencia } from "./genealogia";
import { formatoFecha } from "@/lib/fechas";
import { RUTA_BASE } from "./ruta-base";
import { vocabulario } from "./tipo-cultivo";

export type IdFormatoEtiqueta = "adhesiva-70x37" | "adhesiva-105x57" | "adhesiva-105x74" | "recortable";

export interface FormatoEtiqueta {
  id: IdFormatoEtiqueta;
  nombre: string;
  /** Para qué hoja es, en una frase. */
  descripcion: string;
  ancho_mm: number;
  alto_mm: number;
  columnas: number;
  filas: number;
  /** Papel normal: lleva líneas de corte y separación entre etiquetas. */
  recortable: boolean;
}

export const FORMATOS_ETIQUETA: readonly FormatoEtiqueta[] = [
  {
    id: "adhesiva-70x37",
    nombre: "Adhesiva 70 × 37 mm",
    descripcion: "Hoja A4 de 24 etiquetas (3 × 8), sin márgenes entre ellas: la más común.",
    ancho_mm: 70,
    alto_mm: 37,
    columnas: 3,
    filas: 8,
    recortable: false,
  },
  {
    id: "adhesiva-105x57",
    nombre: "Adhesiva 105 × 57 mm",
    descripcion: "Hoja A4 de 10 etiquetas (2 × 5): más grandes, para cajas y bolsas.",
    ancho_mm: 105,
    alto_mm: 57,
    columnas: 2,
    filas: 5,
    recortable: false,
  },
  {
    id: "adhesiva-105x74",
    nombre: "Adhesiva 105 × 74 mm",
    descripcion: "Hoja A4 de 8 etiquetas (2 × 4), A7: para la puerta de una caja.",
    ancho_mm: 105,
    alto_mm: 74,
    columnas: 2,
    filas: 4,
    recortable: false,
  },
  {
    id: "recortable",
    nombre: "Papel normal, para recortar",
    descripcion: "A4 normal con 8 etiquetas de 90 × 60 mm y líneas de corte; se pegan con cinta o en una funda.",
    ancho_mm: 90,
    alto_mm: 60,
    columnas: 2,
    filas: 4,
    recortable: true,
  },
];

export const FORMATO_POR_DEFECTO: IdFormatoEtiqueta = "adhesiva-70x37";

/** El formato pedido en la URL, o el de por defecto. */
export function leerFormatoEtiqueta(v: string | string[] | undefined): FormatoEtiqueta {
  const id = typeof v === "string" ? v : "";
  return FORMATOS_ETIQUETA.find((f) => f.id === id) ?? FORMATOS_ETIQUETA.find((f) => f.id === FORMATO_POR_DEFECTO)!;
}

/** Etiquetas por hoja de un formato. */
export function porHoja(f: Pick<FormatoEtiqueta, "columnas" | "filas">): number {
  return f.columnas * f.filas;
}

/** Copias pedidas de una etiqueta: de 1 a una hoja entera. */
export function leerCopias(v: string | string[] | undefined, formato: FormatoEtiqueta): number {
  const n = typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : 1;
  return Math.min(Math.max(n, 1), porHoja(formato));
}

/** Etiquetas que se pueden imprimir de una vez en la hoja de varias. */
export const MAXIMO_ETIQUETAS = 96;

/** Ids de la hoja de varias (`?ids=1,2,3` o repetido, como lo manda un formulario de casillas). */
export function leerIdsEtiquetas(v: string | string[] | undefined): number[] {
  const ids = (Array.isArray(v) ? v : v === undefined ? [] : [v])
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter((s) => /^\d{1,9}$/.test(s) && Number(s) > 0)
    .map(Number);
  return [...new Set(ids)].slice(0, MAXIMO_ETIQUETAS);
}

// --- La dirección del QR -----------------------------------------------------------------

/** Clave en `ajustes_web` de la dirección base de los QR. */
export const AJUSTE_DIRECCION_QR = "etiquetas_direccion";

export class DireccionInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "DireccionInvalida";
  }
}

/**
 * Normaliza la dirección base de los QR: `http(s)://host[:puerto][/ruta]`, sin consulta, sin
 * ancla y sin la barra final. Sin esquema se supone `http://`. Vacía = `null` (usar la de la
 * petición). Falla si no es una dirección web.
 */
export function normalizarDireccionQr(texto: string): string | null {
  const s = texto.trim();
  if (!s) return null;
  if (s.length > 200) throw new DireccionInvalida("La dirección no puede pasar de 200 caracteres.");
  const conEsquema = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`;
  let url: URL;
  try {
    url = new URL(conEsquema);
  } catch {
    throw new DireccionInvalida("Eso no es una dirección web: escribe algo como http://192.168.1.20:3000.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new DireccionInvalida("La dirección tiene que empezar por http:// o https://.");
  if (url.username || url.password) throw new DireccionInvalida("La dirección no puede llevar usuario ni contraseña.");
  if (url.search || url.hash) throw new DireccionInvalida("La dirección no puede llevar «?» ni «#»: solo el servidor y, si hace falta, una ruta.");
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
}

/** La dirección base guardada en /sistema, o `null` si no hay (se usa la de la petición). */
export function leerDireccionQr(db: DatabaseSync = dbCompartida()): string | null {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_DIRECCION_QR) as { valor: string } | undefined;
  if (!f) return null;
  try {
    return normalizarDireccionQr(f.valor);
  } catch {
    return null;
  }
}

/** Guarda la dirección base de los QR (normalizada); vacía la quita. Devuelve lo guardado. */
export function guardarDireccionQr(texto: string, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): string | null {
  const direccion = normalizarDireccionQr(texto);
  if (direccion === null) {
    db.prepare("DELETE FROM ajustes_web WHERE clave = ?").run(AJUSTE_DIRECCION_QR);
  } else {
    db.prepare(
      `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
    ).run(AJUSTE_DIRECCION_QR, direccion, ahora_s);
  }
  return direccion;
}

/**
 * Origen de la web tal como la abre el navegador, de las cabeceras de la petición (tras un
 * proxy, el que dice él), con la ruta base detrás si la hay (src/lib/ruta-base.ts), o `null`
 * si no se puede saber o el host no es de fiar.
 */
export function origenDeCabeceras(h: Pick<Headers, "get">, base: string = RUTA_BASE): string | null {
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() ?? h.get("host");
  if (!host || !/^[\w.\-:[\]]+$/.test(host)) return null;
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() === "https" ? "https" : "http";
  return `${proto}://${host}${base}`;
}

/** Base de los QR: la de /sistema si la hay; si no, la de la petición; sin ninguna, rutas relativas. */
export function baseQr(guardada: string | null, deLaPeticion: string | null): string {
  return guardada ?? deLaPeticion ?? "";
}

/** Dirección que abre un cultivo desde su etiqueta. */
export function urlQrCultivo(base: string, id: number): string {
  return `${base}/cultivos/${id}?desde=qr`;
}

/** Dirección que abre una estación desde su etiqueta. */
export function urlQrEstacion(base: string, id: number): string {
  return `${base}/estaciones/${id}`;
}

// --- Lo que lleva cada etiqueta ----------------------------------------------------------

export interface DatosEtiqueta {
  /** Para la `key` de React y los `data-` de los tests. */
  clave: string;
  titulo: string;
  /** Líneas pequeñas bajo el título, ya en texto. */
  lineas: string[];
  /** Lo que codifica el QR. */
  url: string;
}

/** «Inoculado con «Gírgola madre»», «Lote: Micelios del Norte, ref. PO-1 (3 nov 2026)», o `null`. */
export function textoOrigen(
  c: Pick<Cultivo, "origen_relacion" | "origen_cultivo_id"> & Partial<Pick<Cultivo, "tipo">>,
  ascendencia: Ascendencia | null,
  fecha: Intl.DateTimeFormat,
): string | null {
  const padre = ascendencia?.antepasados[0];
  if (c.origen_cultivo_id !== null && padre) {
    const relacion = textoRelacion(c.origen_relacion, c.tipo);
    return `${relacion.charAt(0).toLocaleUpperCase("es")}${relacion.slice(1)} «${padre.nombre}»`;
  }
  const lote = ascendencia?.lote;
  if (lote && ascendencia?.antepasados.length === 0) {
    // De una planta se dice también qué era lo comprado: «Esqueje, lote: Vivero del Valle».
    const que = c.origen_relacion && c.tipo && c.tipo !== "seta" ? `${vocabulario(c.tipo).relacionesCortas[c.origen_relacion]}, lote` : "Lote";
    return `${que}: ${textoLote(lote)}${lote.fecha !== null ? ` (${fecha.format(new Date(lote.fecha * 1000))})` : ""}`;
  }
  return null;
}

/** Etiqueta de un cultivo: nombre, especie, inicio, origen y el QR a su página. */
export function etiquetaCultivo(
  c: Pick<Cultivo, "id" | "nombre" | "especie" | "inicio" | "origen_relacion" | "origen_cultivo_id"> & Partial<Pick<Cultivo, "tipo">>,
  ascendencia: Ascendencia | null,
  base: string,
  zona: string,
): DatosEtiqueta {
  const fecha = formatoFecha("fecha", zona);
  const origen = textoOrigen(c, ascendencia, fecha);
  return {
    clave: `cultivo-${c.id}`,
    titulo: c.nombre,
    lineas: [
      ...(c.especie ? [c.especie] : []),
      `Inicio: ${fecha.format(new Date(c.inicio * 1000))}`,
      ...(origen ? [origen] : []),
      `Cultivo n.º ${c.id}`,
    ],
    url: urlQrCultivo(base, c.id),
  };
}

/**
 * Etiqueta de una estación: su nombre, su número y sus plazas, y el QR a su panel. No lleva
 * los cultivos que tiene: la etiqueta se queda pegada en la caja y ellos cambian.
 */
export function etiquetaEstacion(e: { id: number; nombre: string; plazas: number; hardware?: string | null }, base: string): DatosEtiqueta {
  return {
    clave: `estacion-${e.id}`,
    titulo: e.nombre,
    lineas: [
      "Estación de cultivo",
      `${e.plazas} ${e.plazas === 1 ? "plaza" : "plazas"}${e.hardware ? ` · ${e.hardware}` : ""}`,
      `Estación n.º ${e.id}`,
    ],
    url: urlQrEstacion(base, e.id),
  };
}
