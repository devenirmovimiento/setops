// Lógica del formulario de consignas, sin dependencias del servidor: la usan el
// componente del navegador (para avisar mientras se escribe) y las acciones del
// servidor (que vuelven a validar antes de mandar nada a la estación).

import { RANGOS, combinarYValidar } from "./api-estacion/consignas";
import type { Consignas, ConsignasParciales, DetalleError } from "./api-estacion/tipos";

export type GrupoConsignas = keyof Consignas;

export interface CampoConsigna {
  /** `grupo.campo`, como en los `detalles` de la API. Es también el `name` del input. */
  ruta: string;
  grupo: GrupoConsignas;
  campo: string;
  etiqueta: string;
  unidad: string;
}

function campo(grupo: GrupoConsignas, nombre: string, etiqueta: string, unidad: string): CampoConsigna {
  return { ruta: `${grupo}.${nombre}`, grupo, campo: nombre, etiqueta, unidad };
}

/** Campos del formulario, en el orden en que se muestran. */
export const CAMPOS: CampoConsigna[] = [
  campo("humedad", "objetivo_pct", "HR objetivo", "%"),
  campo("humedad", "banda_pct", "Banda de HR", "%"),
  campo("co2", "maximo_ppm", "CO₂ máximo", "ppm"),
  campo("temperatura", "objetivo_c", "Temperatura objetivo", "°C"),
  campo("temperatura", "banda_c", "Banda de temperatura", "°C"),
  campo("renovacion", "periodo_s", "Renovación cada", "s"),
  campo("renovacion", "duracion_s", "Duración de la renovación", "s"),
  campo("tiempos_maximos", "atomizadores_s", "Máximo de cada atomizador", "s"),
  campo("tiempos_maximos", "ventilador_s", "Máximo del ventilador", "s"),
  campo("tiempos_maximos", "calentador_s", "Máximo del calentador", "s"),
  campo("tiempos_maximos", "pausa_s", "Pausa de seguridad", "s"),
];

export const GRUPOS: { grupo: GrupoConsignas; titulo: string; ayuda: string }[] = [
  {
    grupo: "humedad",
    titulo: "Humedad relativa",
    ayuda: "Los atomizadores encienden por debajo de objetivo − banda y apagan al llegar a objetivo + banda.",
  },
  {
    grupo: "co2",
    titulo: "CO₂",
    ayuda: "El ventilador se enciende por encima del máximo y apaga 100 ppm por debajo.",
  },
  {
    grupo: "temperatura",
    titulo: "Temperatura",
    ayuda: "El calentador (solo en las cajas que lo llevan) enciende por debajo de objetivo − banda. No hay frío.",
  },
  {
    grupo: "renovacion",
    titulo: "Renovación de aire",
    ayuda: "Cada cierto tiempo el ventilador mete aire fresco aunque el CO₂ esté bien.",
  },
  {
    grupo: "tiempos_maximos",
    titulo: "Tiempos máximos (salvaguardas)",
    ayuda:
      "Lo más que puede estar encendido cada actuador seguido; luego descansa la pausa. El firmware no deja subirlos por encima de su tope.",
  },
];

/** Grupos que rellena un perfil de cultivo. Los tiempos máximos son de la caja, no del cultivo. */
export const GRUPOS_PERFIL = ["humedad", "co2", "temperatura", "renovacion"] as const;
export type ConsignasPerfil = Pick<Consignas, (typeof GRUPOS_PERFIL)[number]>;

const POR_RUTA = new Map(CAMPOS.map((c) => [c.ruta, c]));

/** Valores del formulario: texto tal cual lo escribe la persona, por ruta. */
export type ValoresFormulario = Record<string, string>;

/** Número con coma decimal, como se escribe en español. */
export function formatearValor(n: number): string {
  return String(n).replace(".", ",");
}

export function valoresDesde(consignas: Partial<Consignas>): ValoresFormulario {
  const valores: ValoresFormulario = {};
  for (const c of CAMPOS) {
    const grupo = consignas[c.grupo] as Record<string, number> | undefined;
    if (grupo && typeof grupo[c.campo] === "number") valores[c.ruta] = formatearValor(grupo[c.campo]);
  }
  return valores;
}

export function rangoDe(ruta: string): { min: number; max: number; paso: number; entero: boolean } | null {
  const c = POR_RUTA.get(ruta);
  if (!c) return null;
  return (RANGOS[c.grupo] as Record<string, { min: number; max: number; paso: number; entero: boolean }>)[c.campo];
}

/** Texto del rango para mostrar junto al campo, p. ej. «60–98 %, de 0,5 en 0,5». */
export function textoRango(ruta: string): string {
  const r = rangoDe(ruta);
  const c = POR_RUTA.get(ruta);
  if (!r || !c) return "";
  const base = `${formatearValor(r.min)}–${formatearValor(r.max)} ${c.unidad}`;
  return r.entero ? base : `${base}, de ${formatearValor(r.paso)} en ${formatearValor(r.paso)}`;
}

/**
 * Lee del formulario los campos de `grupos`. Acepta coma o punto decimal. Lo que no es
 * un número va a `errores` con la ruta del campo, igual que un detalle de la API.
 */
export function leerValores(
  valores: ValoresFormulario,
  grupos: readonly GrupoConsignas[] = GRUPOS.map((g) => g.grupo),
): { cambio: ConsignasParciales; errores: DetalleError[] } {
  const cambio: Record<string, Record<string, number>> = {};
  const errores: DetalleError[] = [];
  for (const c of CAMPOS) {
    if (!grupos.includes(c.grupo)) continue;
    const texto = (valores[c.ruta] ?? "").trim().replace(",", ".");
    if (texto === "") {
      errores.push({ campo: c.ruta, motivo: "falta el valor" });
      continue;
    }
    const n = Number(texto);
    if (!/^-?\d+(\.\d+)?$/.test(texto) || !Number.isFinite(n)) {
      errores.push({ campo: c.ruta, motivo: "no es un número" });
      continue;
    }
    (cambio[c.grupo] ??= {})[c.campo] = n;
  }
  return { cambio: cambio as ConsignasParciales, errores };
}

/** Solo lo que cambia respecto a `base`, para que el PUT toque lo mínimo. */
export function diferencias(base: Consignas, cambio: ConsignasParciales): ConsignasParciales {
  const resultado: Record<string, Record<string, number>> = {};
  for (const [grupo, campos] of Object.entries(cambio)) {
    for (const [nombre, valor] of Object.entries(campos ?? {})) {
      const anterior = (base as unknown as Record<string, Record<string, number>>)[grupo]?.[nombre];
      if (anterior !== valor) (resultado[grupo] ??= {})[nombre] = valor as number;
    }
  }
  return resultado as ConsignasParciales;
}

export type ResultadoFormulario =
  | { ok: true; cambio: ConsignasParciales; consignas: Consignas }
  | { ok: false; detalles: DetalleError[] };

/**
 * Lee el formulario entero y lo valida contra `base` con las reglas de docs/api.md.
 * `cambio` lleva solo los campos que difieren de `base`.
 */
export function validarFormulario(base: Consignas, valores: ValoresFormulario): ResultadoFormulario {
  const { cambio, errores } = leerValores(valores);
  const r = combinarYValidar(base, cambio);
  // Los campos que no se pudieron leer ya tienen su error; no se repiten los de rango.
  const detalles = [...errores, ...(r.ok ? [] : r.detalles)];
  if (detalles.length > 0) return { ok: false, detalles };
  if (!r.ok) return { ok: false, detalles: r.detalles };
  return { ok: true, cambio: diferencias(base, r.consignas), consignas: r.consignas };
}

/** Nombre legible de una ruta de la API (`humedad.banda_pct` → «Banda de HR»). */
export function etiquetaDe(ruta: string): string {
  const c = POR_RUTA.get(ruta);
  if (c) return c.etiqueta;
  const g = GRUPOS.find((x) => x.grupo === ruta);
  if (g) return g.titulo;
  return ruta || "Consignas";
}

const NOMBRES_EN_MOTIVO: Record<string, string> = {
  "tiempos_maximos.ventilador_s": "el máximo del ventilador",
  objetivo_pct: "la HR objetivo",
  banda_pct: "la banda",
  objetivo_c: "la temperatura objetivo",
  banda_c: "la banda",
  duracion_s: "la duración",
  periodo_s: "el periodo",
};

/**
 * Mensaje claro para un detalle de error, venga de la estación o de la web:
 * «HR objetivo: debe estar entre 60 y 98 %».
 */
export function mensajeDeDetalle(d: DetalleError): string {
  let motivo = d.motivo;
  for (const [clave, nombre] of Object.entries(NOMBRES_EN_MOTIVO)) motivo = motivo.split(clave).join(nombre);
  const c = POR_RUTA.get(d.campo);
  if (c && /^debe estar entre [\d.]+ y [\d.]+$/.test(motivo)) motivo = `${motivo} ${c.unidad}`;
  motivo = motivo.replace(/(\d)\.(\d)/g, "$1,$2");
  return `${etiquetaDe(d.campo)}: ${motivo}`;
}
