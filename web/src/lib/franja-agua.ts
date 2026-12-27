// La franja deseada de pH y de conductividad (EC) del agua que puede llevar un perfil de cultivo
// (src/lib/perfiles.ts). Solo sirve para avisar (regla `agua_fuera`, src/lib/alertas.ts) en las
// cajas que llevan esas sondas: no se manda a la placa, no mueve nada y no hay dosificación. Lógica
// pura: la usan los formularios del navegador, el servidor y los tests.

import type { IdSondaAgua } from "./api-estacion/agua";
import type { DetalleError } from "./api-estacion/tipos";

export interface Franja {
  minimo: number;
  maximo: number;
}

/** `null` en una de las dos: esa no avisa. Las dos a `null` es no tener franja. */
export type FranjaAgua = Record<IdSondaAgua, Franja | null>;

/** Lo que se admite. La EC, en µS/cm: 2,1 mS/cm son 2100. */
export const LIMITES_FRANJA: Record<IdSondaAgua, Franja & { decimales: number; separacion: number; unidad: string }> = {
  ph: { minimo: 3, maximo: 10, decimales: 1, separacion: 0.2, unidad: "" },
  ec: { minimo: 0, maximo: 10_000, decimales: 0, separacion: 100, unidad: "µS/cm" },
};

/** Los campos en los formularios de perfil, en los errores y en las columnas de `perfiles`. */
export const CAMPOS_FRANJA = {
  ph: { minimo: "ph_minimo", maximo: "ph_maximo" },
  ec: { minimo: "ec_minima_us_cm", maximo: "ec_maxima_us_cm" },
} as const satisfies Record<IdSondaAgua, Record<keyof Franja, string>>;

const SONDAS = Object.keys(CAMPOS_FRANJA) as IdSondaAgua[];
const NOMBRES: Record<IdSondaAgua, string> = { ph: "pH", ec: "EC" };

export const AYUDA_FRANJA_AGUA =
  "Para cultivo en agua. Solo avisa, en una caja con sondas de pH o de conductividad: la caja no corrige el agua. Vacío, no avisa.";

export type LecturaFranja = { ok: true; franja: FranjaAgua | null } | { ok: false; detalles: DetalleError[] };

const numero = (v: number, decimales = 1) => v.toLocaleString("es-ES", { maximumFractionDigits: decimales });

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Comprueba una franja; `null` o sin decir, no hay. */
export function validarFranjaAgua(v: unknown): LecturaFranja {
  if (v === null || v === undefined) return { ok: true, franja: null };
  if (!esObjeto(v)) return { ok: false, detalles: [{ campo: "agua", motivo: "debe ser un objeto con ph y ec, o null" }] };
  const detalles: DetalleError[] = [];
  const franja: FranjaAgua = { ph: null, ec: null };
  for (const id of SONDAS) {
    const f = v[id];
    if (f === null || f === undefined) continue;
    const campos = CAMPOS_FRANJA[id];
    const { minimo, maximo, separacion, unidad } = LIMITES_FRANJA[id];
    const conUnidad = unidad ? ` ${unidad}` : "";
    let bien = true;
    for (const extremo of ["minimo", "maximo"] as const) {
      const n = esObjeto(f) ? f[extremo] : undefined;
      if (typeof n === "number" && Number.isFinite(n) && n >= minimo && n <= maximo) continue;
      detalles.push({ campo: campos[extremo], motivo: `debe ser un número de ${numero(minimo)} a ${numero(maximo)}${conUnidad}: hacen falta el mínimo y el máximo` });
      bien = false;
    }
    if (!bien) continue;
    const { minimo: desde, maximo: hasta } = f as unknown as Franja;
    // Con 1e-9 de holgura: 6,2 − 6,0 no llega a 0,2 en coma flotante.
    if (hasta - desde < separacion - 1e-9) {
      detalles.push({ campo: campos.maximo, motivo: `tiene que pasar del mínimo en al menos ${numero(separacion)}${conUnidad}` });
    } else franja[id] = { minimo: desde, maximo: hasta };
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, franja: franja.ph || franja.ec ? franja : null };
}

/** Lee los cuatro campos del formulario: los dos vacíos de una sonda, sin franja. */
export function leerCamposFranja(texto: (campo: string) => string): LecturaFranja {
  const leer = (campo: string) => {
    // «1.200» son miles y «6.0», decimales: en la EC no hay decimales que valgan.
    const limpio = texto(campo).trim();
    if (limpio === "") return null;
    return Number((/^\d{1,2}\.\d{3}$/.test(limpio) ? limpio.replace(".", "") : limpio).replace(",", "."));
  };
  const crudo: Record<string, unknown> = {};
  for (const id of SONDAS) {
    const minimo = leer(CAMPOS_FRANJA[id].minimo);
    const maximo = leer(CAMPOS_FRANJA[id].maximo);
    crudo[id] = minimo === null && maximo === null ? null : { minimo, maximo };
  }
  return validarFranjaAgua(crudo);
}

/** Los campos del formulario rellenos con una franja. */
export function camposDeFranja(franja: FranjaAgua | null | undefined): Record<string, string> {
  return Object.fromEntries(
    SONDAS.flatMap((id) =>
      (["minimo", "maximo"] as const).map((e) => [CAMPOS_FRANJA[id][e], franja?.[id] ? String(franja[id][e]).replace(".", ",") : ""]),
    ),
  );
}

export function mismaFranja(a: FranjaAgua | null | undefined, b: FranjaAgua | null | undefined): boolean {
  return SONDAS.every((id) => a?.[id]?.minimo === b?.[id]?.minimo && a?.[id]?.maximo === b?.[id]?.maximo);
}

/** «5,5 a 6» o «1.000 a 1.600 µS/cm». */
export function textoFranja(id: IdSondaAgua, f: Franja): string {
  const { decimales, unidad } = LIMITES_FRANJA[id];
  return `${numero(f.minimo, decimales)} a ${numero(f.maximo, decimales)}${unidad ? ` ${unidad}` : ""}`;
}

/** «agua con pH 5,5 a 6 y EC 1.000 a 1.600 µS/cm». */
export function textoFranjaAgua(franja: FranjaAgua): string {
  return `agua con ${SONDAS.flatMap((id) => (franja[id] ? [`${NOMBRES[id]} ${textoFranja(id, franja[id])}`] : [])).join(" y ")}`;
}
