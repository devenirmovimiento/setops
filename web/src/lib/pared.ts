// Vista de pared (/pared): lo que se deja abierto en una tablet o un monitor junto a las
// cajas para leerlo de lejos. Aquí, la lógica sin interfaz para poder probarla: qué dice la
// URL (tema, cajas, zona y densidad), qué es urgente, cuántas cajas caben y cómo se rota entre grupos, y el
// desplazamiento periódico que evita marcar la pantalla. La página está en
// src/app/pared/page.tsx y la parte de cliente en src/app/pared/pared-cliente.tsx.

import { tituloAlerta } from "./titulo-alerta";

/** Ruta de la vista. El layout (src/app/layout.tsx) la pinta sin la barra lateral. */
export const RUTA_PARED = "/pared";

/**
 * Cabecera interna con la ruta pedida: la pone el proxy (src/proxy.ts) para que el layout,
 * que no ve la URL, sepa si tiene que pintar la barra.
 */
export const CABECERA_RUTA = "x-setops-ruta";

/** `true` si la ruta se pinta sin barra lateral ni cabecera (la vista de pared y lo que cuelgue de ella). */
export function rutaSinBarra(ruta: string | null | undefined): boolean {
  if (!ruta) return false;
  return ruta === RUTA_PARED || ruta.startsWith(`${RUTA_PARED}/`);
}

// ------------------------------------------------------------------ parámetros

/** El tema de la vista: oscuro por defecto (se lee mejor de lejos y deslumbra menos); «auto» sigue al sistema. */
export type TemaPared = "oscuro" | "claro" | "auto";

/** `columnas`, una columna alta por caja; `mosaico`, una tesela pequeña por caja, para muchas a la vez. */
export type DensidadPared = "columnas" | "mosaico";

export interface ParametrosPared {
  tema: TemaPared;
  densidad: DensidadPared;
  /** Ids de las cajas que se enseñan, en el orden de la URL; `null` = todas. */
  cajas: number[] | null;
}

function primero(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Lee `?tema=claro|oscuro|auto`, `?densidad=mosaico` y `?cajas=1,3` (ids de las estaciones,
 * separados por comas). La zona (`?zona=`) la lee `leerFiltroZona` (src/lib/zonas.ts), que
 * necesita las que hay.
 * Lo que no se entiende se ignora: un tema raro es el oscuro y una lista sin ningún id
 * válido son todas las cajas. Así el enlace guardado en el dispositivo nunca deja la
 * pantalla en blanco por una errata.
 */
export function leerParametrosPared(p: Record<string, string | string[] | undefined>): ParametrosPared {
  const t = primero(p.tema);
  const tema: TemaPared = t === "claro" || t === "auto" ? t : "oscuro";
  const ids = (primero(p.cajas) ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^\d+$/.test(x))
    .map(Number)
    .filter((n) => n > 0);
  const unicos = [...new Set(ids)];
  const densidad: DensidadPared = primero(p.densidad) === "mosaico" ? "mosaico" : "columnas";
  return { tema, densidad, cajas: unicos.length > 0 ? unicos : null };
}

/** Con más cajas que estas, el generador de enlaces propone el mosaico: en columnas rotarían. */
export const UMBRAL_MOSAICO = 4;

/** El enlace de la pared con lo elegido; lo que está en su valor por defecto no se escribe. */
export function enlacePared({ zona = "", densidad = "columnas", tema = "oscuro" }: { zona?: string; densidad?: DensidadPared; tema?: TemaPared }): string {
  const p = new URLSearchParams();
  if (zona !== "") p.set("zona", zona);
  if (densidad !== "columnas") p.set("densidad", densidad);
  if (tema !== "oscuro") p.set("tema", tema);
  const q = p.toString();
  return q ? `${RUTA_PARED}?${q}` : RUTA_PARED;
}

/** Las cajas pedidas en la URL, en su orden; sin lista, todas en el suyo. Las que no existen se saltan. */
export function elegirCajas<T extends { id: number }>(todas: T[], pedidas: number[] | null): T[] {
  if (!pedidas) return todas;
  const porId = new Map(todas.map((c) => [c.id, c]));
  return pedidas.map((id) => porId.get(id)).filter((c): c is T => c !== undefined);
}

// ------------------------------------------------------------------ lo urgente

export type TipoUrgencia = "alerta" | "sin_respuesta" | "sin_agua" | "fuera_de_servicio" | "pausa";

export interface UrgenciaPared {
  tipo: TipoUrgencia;
  caja: string;
  /** El id de la caja. */
  cajaId: number;
  texto: string;
  /** Grave se pinta en rojo y primero; si no, en ámbar. Siempre con su palabra delante. */
  grave: boolean;
  clave: string;
}

export interface CajaParaUrgencias {
  id: number;
  nombre: string;
  conexion: "conectada" | "desconectada" | "comprobando";
  /** Texto del aviso de desconexión del recolector («No responde desde hace 3 min»), si lo hay. */
  desconexion?: string | null;
  alertas: { id: number; regla: string; clave: string; titulo: string; gravedad: "aviso" | "grave" }[];
  sinAgua: boolean;
  fueraDeServicio: boolean;
  /** Segundos que le quedan a la pausa de mantenimiento; `null` si no está en pausa. */
  pausa_s: number | null;
}

/** «3 min», «1 h 20 min»: lo que queda de una pausa. */
function minutos(s: number): string {
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/**
 * Lo que hay que ver desde lejos, de todas las cajas: primero lo grave (caja sin respuesta,
 * alertas graves, depósito sin agua), luego lo demás. La desconexión y el depósito vacío
 * se dicen una vez aunque además haya su alerta activa (la alerta tarda su espera en
 * saltar; el estado lo dice ya). Con la caja desconectada no se habla de su depósito ni de
 * su pausa: esos datos son viejos.
 */
export function urgenciasPared(cajas: CajaParaUrgencias[]): UrgenciaPared[] {
  const res: UrgenciaPared[] = [];
  for (const c of cajas) {
    const caida = c.conexion === "desconectada";
    if (caida) {
      res.push({
        tipo: "sin_respuesta",
        caja: c.nombre,
        cajaId: c.id,
        texto: c.desconexion ?? "No responde",
        grave: true,
        clave: `${c.id}:sin_respuesta`,
      });
    }
    const conDatos = c.conexion === "conectada";
    if (conDatos && c.fueraDeServicio) {
      res.push({ tipo: "fuera_de_servicio", caja: c.nombre, cajaId: c.id, texto: "Fuera de servicio: no regula nada", grave: false, clave: `${c.id}:fuera` });
    }
    if (conDatos && c.pausa_s !== null) {
      res.push({
        tipo: "pausa",
        caja: c.nombre,
        cajaId: c.id,
        texto: `En pausa de mantenimiento: vuelve a regular en unos ${minutos(c.pausa_s)}`,
        grave: false,
        clave: `${c.id}:pausa`,
      });
    }
    if (conDatos && c.sinAgua) {
      res.push({ tipo: "sin_agua", caja: c.nombre, cajaId: c.id, texto: "Depósito sin agua: los atomizadores no pueden humedecer", grave: true, clave: `${c.id}:sin_agua` });
    }
    for (const a of c.alertas) {
      if (a.regla === "desconectada" && caida) continue;
      if (a.regla === "fallo_sensor" && a.clave === "deposito" && conDatos && c.sinAgua) continue;
      res.push({ tipo: "alerta", caja: c.nombre, cajaId: c.id, texto: `Alerta: ${tituloAlerta(a.titulo)}`, grave: a.gravedad === "grave", clave: `${c.id}:alerta:${a.id}` });
    }
  }
  // Orden estable: lo grave primero, y dentro de cada grupo como venía (por caja).
  return [...res.filter((u) => u.grave), ...res.filter((u) => !u.grave)];
}

// ------------------------------------------------------------------ rotación

/** Ancho mínimo de la columna de una caja, en rem: por debajo, las cifras grandes no caben. */
export const ANCHO_MINIMO_CAJA_REM = 26;

/** Cada cuánto se pasa al siguiente grupo de cajas cuando no caben todas. */
export const ROTACION_MS = 20_000;

/** Cuántas columnas de caja caben en `ancho_px` con columnas de al menos `minimo_px`. Al menos una. */
export function cajasPorPagina(ancho_px: number, minimo_px: number): number {
  if (!(ancho_px > 0) || !(minimo_px > 0)) return 1;
  return Math.max(1, Math.floor(ancho_px / minimo_px));
}

/** Cuántas páginas hacen falta para `total` cajas de `porPagina` en `porPagina`. Al menos una. */
export function numeroPaginas(total: number, porPagina: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, porPagina)));
}

/**
 * Las cajas de la página `pagina` (desde 0), como `[desde, hasta)`. Las páginas van llenas
 * menos la última; si la página no existe (cambió el ancho y ahora hay menos), la primera.
 */
export function grupoDePagina(total: number, porPagina: number, pagina: number): [number, number] {
  const n = Math.max(1, porPagina);
  const p = pagina >= 0 && pagina < numeroPaginas(total, n) ? pagina : 0;
  return [p * n, Math.min(total, (p + 1) * n)];
}

/**
 * Las cajas de una página del mosaico, por su posición. Las `fijas` primeras (las que piden algo)
 * salen en todas las páginas y las demás rotan en el sitio que queda; si las que piden algo no
 * dejan sitio, siempre queda uno, y las que sobran rotan con el resto.
 */
export function grupoConFijas(total: number, fijas: number, capacidad: number, pagina: number): { indices: number[]; paginas: number; pagina: number } {
  const n = Math.max(1, capacidad);
  const quietas = total <= n ? 0 : Math.min(fijas, n - 1);
  const paginas = numeroPaginas(total - quietas, n - quietas);
  const [desde, hasta] = grupoDePagina(total - quietas, n - quietas, pagina);
  const rango = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);
  return { indices: [...rango(0, quietas), ...rango(desde + quietas, hasta + quietas)], paginas, pagina: desde / (n - quietas) };
}

/**
 * En cuántas columnas se reparten `n` teselas si caben `columnas` por `filas`: las menos con las
 * que caben todas sin que ninguna quede más alta que ancha a ojos vista (al menos la mitad de
 * las que caben), para que con pocas cajas llenen la pantalla.
 */
export function columnasMosaico(n: number, columnas: number, filas: number): number {
  if (!Number.isFinite(filas)) return columnas;
  const justas = Math.ceil(n / Math.max(1, filas));
  return Math.max(1, Math.min(columnas, Math.max(justas, Math.ceil(Math.sqrt((n * columnas) / Math.max(1, filas))))));
}

/** Lo que mide como poco una tesela del mosaico, en em de su letra: el nombre, tres medidas y una línea de estado. */
export const TESELA_MOSAICO_EM = { ancho: 11.5, alto: 7.6 } as const;

/** La página que sigue a `pagina`, volviendo a la primera tras la última. */
export function siguientePagina(pagina: number, paginas: number): number {
  if (paginas <= 1) return 0;
  return pagina + 1 >= paginas || pagina < 0 ? 0 : pagina + 1;
}

// ------------------------------------------------------------------ desplazamiento

/** Cada cuánto se mueve un poco todo el contenido, para que nada quede fijo en la pantalla. */
export const DESPLAZAMIENTO_MS = 60_000;

/** Los pasos del desplazamiento, en píxeles: un cuadrado pequeño que se recorre despacio. */
const PASOS: readonly [number, number][] = [
  [0, 0],
  [3, 0],
  [6, 0],
  [6, 3],
  [6, 6],
  [3, 6],
  [0, 6],
  [0, 3],
];

/** El desplazamiento del paso `n` (cuenta desde que se abrió la vista). Nunca más de 6 px. */
export function desplazamiento(n: number): { x: number; y: number } {
  const i = ((Math.trunc(n) % PASOS.length) + PASOS.length) % PASOS.length;
  const [x, y] = PASOS[i];
  return { x: x - 3, y: y - 3 };
}
