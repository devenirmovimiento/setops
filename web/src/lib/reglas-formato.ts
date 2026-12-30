// Lo de las reglas que también usa el navegador (el editor): tipos de condición y de acción,
// sus nombres, la validación y el texto que describe una regla. Sin base de datos ni nada de
// Node. El motor y el ensayo contra el histórico están en reglas.ts.
//
// Una regla tiene UNA condición y UNA O VARIAS acciones. Las acciones posibles son solo tres:
// crear una tarea, mandar un aviso y anotar en el diario. Ninguna enciende ni apaga
// actuadores ni cambia consignas: el control vive en la placa y sus salvaguardas no se
// rodean desde la web (AGENTS.md). No añadas acciones de control aquí.

import { MedidaInvalida, VALOR_MAXIMO, nombreMedida, normalizarMedida, normalizarUnidad, valorConUnidad } from "./medidas-cultivo";
import { CLAVES_MAGNITUD, definicion, type ClaveConRegla, sufijoUnidad } from "./magnitudes";
import { TIPOS_TAREA, esTipoTarea, type TipoTarea } from "./tareas-formato";

// ------------------------------------------------------------ condiciones

/** Una medida que se puede vigilar: su nombre y sus topes, del registro de magnitudes. */
export interface DatosMedida {
  nombre: string;
  unidad: string;
  decimales: number;
  margen: number;
  /** Tiene consigna: vale «fuera de consigna». */
  consigna: boolean;
  minimo: number;
  maximo: number;
}
export type Medida = ClaveConRegla;

export const MEDIDAS = Object.fromEntries(
  CLAVES_MAGNITUD.flatMap((clave): [string, DatosMedida][] => {
    const { regla, unidad, consigna, plausible } = definicion(clave);
    return regla && plausible ? [[clave, { ...regla, unidad, consigna: consigna.tipo !== "ninguna", ...plausible }]] : [];
  }),
) as Record<Medida, DatosMedida>;

export const COMPARACIONES = {
  mayor: "por encima de",
  menor: "por debajo de",
  fuera_consigna: "fuera de consigna",
  sobre_maximo: "por encima de su máximo",
} as const;
export type Comparacion = keyof typeof COMPARACIONES;

/**
 * Las que no llevan umbral: usan la consigna de cada momento. `sobre_maximo` es el máximo que
 * ventila (`humedad.maxima_pct`, `temperatura.maxima_c`) o el de CO₂; sin él, no se cumple.
 */
export function comparaConConsigna(c: string): boolean {
  return c === "fuera_consigna" || c === "sobre_maximo";
}

/**
 * Las salidas de la caja que se pueden vigilar (solo vigilar: ninguna regla las mueve): las
 * cuatro de siempre por su id y, por su función, cualquiera de las que hacen lo mismo
 * (también las añadidas en «Placa y composición»). Las de función van detrás: las reglas guardadas
 * con los ids de siempre no cambian.
 */
export const ACTUADORES_REGLA = {
  atomizador_a: "Atomizador A",
  atomizador_b: "Atomizador B",
  ventilador: "Ventilador",
  calentador: "Calentador",
  humedad: "Algún atomizador",
  extraccion: "Algún ventilador de renovación",
  calor: "Algún calentador",
  recirculacion: "Algún ventilador interior",
  luz: "El alumbrado",
} as const;
export type ActuadorRegla = keyof typeof ACTUADORES_REGLA;

/** Las opciones de `ACTUADORES_REGLA` que van por función, con la función y las columnas de siempre que la hacen. */
export const ACTUADORES_POR_FUNCION = {
  humedad: ["atomizador_a", "atomizador_b"],
  extraccion: ["ventilador"],
  calor: ["calentador"],
  recirculacion: [],
  luz: [],
} as const satisfies Partial<Record<ActuadorRegla, readonly ActuadorRegla[]>>;

export const MODOS_ACTUADOR = {
  encendido: "encendido más de",
  sin_encender: "sin encenderse en",
} as const;
export type ModoActuador = keyof typeof MODOS_ACTUADOR;

/** Sucesos: los tres primeros son de una caja, los otros tres de un cultivo. */
export const SUCESOS = {
  desconexion: "La caja deja de responder",
  reinicio: "La caja se reinicia",
  sin_agua: "La caja se queda sin agua",
  fase: "El cultivo entra en una fase",
  cosecha: "Se anota una cosecha",
  incidencia: "Se anota una incidencia",
} as const;
export type Suceso = keyof typeof SUCESOS;
export const SUCESOS_DE_CAJA: readonly Suceso[] = ["desconexion", "reinicio", "sin_agua"];

export const DESDE_FECHA = {
  cultivo: "el inicio del cultivo",
  fase: "la entrada en una fase",
} as const;
export type DesdeFecha = keyof typeof DESDE_FECHA;

export const TIPOS_CONDICION = {
  medida: "Una medida",
  actuador: "Una salida de la caja",
  suceso: "Un suceso",
  dias_en_fase: "Días en una fase",
  fecha: "Una fecha relativa",
  medida_cultivo: "Una medida del cultivo (peso, altura…)",
} as const;
export type TipoCondicion = keyof typeof TIPOS_CONDICION;

export type Condicion =
  | {
      tipo: "medida";
      medida: Medida;
      comparacion: Comparacion;
      /** Umbral; `null` con `fuera_consigna` y `sobre_maximo`, que usan la consigna de cada momento. */
      valor: number | null;
      /** Durante cuánto, en minutos. */
      minutos: number;
      /** Lo que tiene que volver al lado bueno para que la regla se rearme. */
      margen: number;
    }
  | { tipo: "actuador"; actuador: ActuadorRegla; modo: ModoActuador; minutos: number }
  /** `fase`: texto que tiene que contener la fase (sin distinguir tildes ni mayúsculas); vacío = cualquiera. */
  | { tipo: "suceso"; suceso: Suceso; fase: string }
  | { tipo: "dias_en_fase"; fase: string; dias: number }
  | { tipo: "fecha"; desde: DesdeFecha; fase: string; dias: number }
  /** Lo que se mide a mano en la planta o el bloque (src/lib/medidas-cultivo.ts): se mira cada vez que se apunta. */
  | { tipo: "medida_cultivo"; medida: string; comparacion: ComparacionMedidaCultivo; valor: number; unidad: string | null };

export const COMPARACIONES_MEDIDA_CULTIVO = { menor: "por debajo de", mayor: "por encima de" } as const;
export type ComparacionMedidaCultivo = keyof typeof COMPARACIONES_MEDIDA_CULTIVO;

/** ¿La condición mira una caja (lecturas, eventos) o un cultivo (diario, fases, fechas)? */
export function condicionDeCaja(c: Condicion): boolean {
  return c.tipo === "medida" || c.tipo === "actuador" || (c.tipo === "suceso" && SUCESOS_DE_CAJA.includes(c.suceso));
}

/**
 * ¿Se cumple durante un rato y se rearma al dejar de cumplirse (medida, salida)? Las demás
 * se disparan una vez por cada cosa que pasa (un suceso, una fase, una fecha, una medida apuntada).
 */
export function condicionDeNivel(c: Condicion): boolean {
  return c.tipo === "medida" || c.tipo === "actuador";
}

// ------------------------------------------------------------ acciones

/**
 * Las únicas acciones que existe. Encender, apagar o cambiar consignas NO es una acción
 * posible (cabecera del archivo); los tests comprueban que la lista es esta y solo esta.
 */
export const TIPOS_ACCION = {
  tarea: "Crear una tarea",
  aviso: "Mandar un aviso",
  anotar: "Anotar en el diario",
} as const;
export type TipoAccion = keyof typeof TIPOS_ACCION;

export type Accion =
  | {
      tipo: "tarea";
      titulo: string;
      tipo_tarea: TipoTarea;
      /** Días desde el disparo hasta su fecha (0 = hoy); `null` = sin fecha. */
      plazo_dias: number | null;
    }
  | { tipo: "aviso"; texto: string }
  | { tipo: "anotar"; texto: string };

// ------------------------------------------------------------ límites

export const LIMITES_REGLA = {
  nombre: 80,
  texto: 300,
  fase: 60,
  /** Minutos de una condición de medida. */
  minutosMedida: { minimo: 1, maximo: 24 * 60 },
  /** Minutos de una condición de salida (hasta una semana sin encenderse). */
  minutosActuador: { minimo: 1, maximo: 7 * 24 * 60 },
  dias: { minimo: 0, maximo: 365 },
  plazo: { minimo: 0, maximo: 365 },
  espera: { minimo: 0, maximo: 7 * 24 * 60 },
} as const;

export const ESPERA_POR_DEFECTO_MIN = 60;

export class ReglaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ReglaInvalida";
  }
}

const esClave = <T extends object>(obj: T, v: unknown): v is keyof T => typeof v === "string" && Object.hasOwn(obj, v);

function entero(v: unknown, { minimo, maximo }: { minimo: number; maximo: number }, que: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.trim().replace(",", ".")) : NaN;
  if (!Number.isInteger(n) || n < minimo || n > maximo) throw new ReglaInvalida(`${que} tiene que ser un número entero de ${minimo} a ${maximo}.`);
  return n;
}

function numero(v: unknown, minimo: number, maximo: number, que: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.trim().replace(",", ".")) : NaN;
  if (!Number.isFinite(n) || n < minimo || n > maximo) throw new ReglaInvalida(`${que} tiene que ser un número de ${minimo} a ${maximo}.`);
  return n;
}

function texto(v: unknown, largo: number, que: string, obligatorio: boolean): string {
  const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (obligatorio && !t) throw new ReglaInvalida(`Falta ${que}.`);
  if (t.length > largo) throw new ReglaInvalida(`${que[0].toUpperCase()}${que.slice(1)} pasa de ${largo} caracteres.`);
  return t;
}

/** Valida una condición que viene de fuera (formulario o JSON guardado) y la deja limpia. */
export function validarCondicion(c: unknown): Condicion {
  const o = (c ?? {}) as Record<string, unknown>;
  switch (o.tipo) {
    case "medida": {
      if (!esClave(MEDIDAS, o.medida)) throw new ReglaInvalida("Elige qué medida.");
      if (!esClave(COMPARACIONES, o.comparacion)) throw new ReglaInvalida("Elige si es por encima, por debajo o fuera de consigna.");
      const m = MEDIDAS[o.medida];
      const sinUmbral = comparaConConsigna(o.comparacion);
      if (sinUmbral && !m.consigna) {
        throw new ReglaInvalida(`${m.nombre} no tiene consigna: elige «por encima de» o «por debajo de».`);
      }
      const valor = sinUmbral ? null : numero(o.valor, m.minimo, m.maximo, `El valor de ${m.nombre.toLowerCase()}`);
      const margen =
        o.margen === undefined || o.margen === null || o.margen === "" ? m.margen : numero(o.margen, 0, m.maximo - m.minimo, "El margen");
      return {
        tipo: "medida",
        medida: o.medida,
        comparacion: o.comparacion,
        valor,
        minutos: entero(o.minutos, LIMITES_REGLA.minutosMedida, "El tiempo"),
        margen,
      };
    }
    case "actuador":
      if (!esClave(ACTUADORES_REGLA, o.actuador)) throw new ReglaInvalida("Elige qué salida.");
      if (!esClave(MODOS_ACTUADOR, o.modo)) throw new ReglaInvalida("Elige si es encendida más de un tiempo o sin encenderse.");
      return { tipo: "actuador", actuador: o.actuador, modo: o.modo, minutos: entero(o.minutos, LIMITES_REGLA.minutosActuador, "El tiempo") };
    case "suceso":
      if (!esClave(SUCESOS, o.suceso)) throw new ReglaInvalida("Elige qué suceso.");
      return { tipo: "suceso", suceso: o.suceso, fase: o.suceso === "fase" ? texto(o.fase, LIMITES_REGLA.fase, "la fase", false) : "" };
    case "dias_en_fase":
      return {
        tipo: "dias_en_fase",
        fase: texto(o.fase, LIMITES_REGLA.fase, "la fase", false),
        dias: entero(o.dias, { minimo: 1, maximo: LIMITES_REGLA.dias.maximo }, "Los días"),
      };
    case "fecha": {
      if (!esClave(DESDE_FECHA, o.desde)) throw new ReglaInvalida("Elige desde cuándo se cuentan los días.");
      return {
        tipo: "fecha",
        desde: o.desde,
        fase: o.desde === "fase" ? texto(o.fase, LIMITES_REGLA.fase, "la fase", false) : "",
        dias: entero(o.dias, LIMITES_REGLA.dias, "Los días"),
      };
    }
    case "medida_cultivo": {
      if (!esClave(COMPARACIONES_MEDIDA_CULTIVO, o.comparacion)) throw new ReglaInvalida("Elige si es por encima o por debajo.");
      try {
        const medida = normalizarMedida(typeof o.medida === "string" ? o.medida : "");
        return {
          tipo: "medida_cultivo",
          medida,
          comparacion: o.comparacion,
          valor: numero(o.valor, 0, VALOR_MAXIMO, "El valor de la medida"),
          unidad: normalizarUnidad(medida, typeof o.unidad === "string" ? o.unidad : null),
        };
      } catch (e) {
        if (e instanceof MedidaInvalida) throw new ReglaInvalida(e.message);
        throw e;
      }
    }
    default:
      throw new ReglaInvalida("Elige qué tiene que pasar.");
  }
}

/** Valida las acciones: al menos una, como mucho una de cada tipo, y solo de los tipos que existen. */
export function validarAcciones(a: unknown): Accion[] {
  if (!Array.isArray(a) || a.length === 0) throw new ReglaInvalida("Marca al menos una acción: crear una tarea, mandar un aviso o anotar en el diario.");
  const vistas = new Set<string>();
  return a.map((x): Accion => {
    const o = (x ?? {}) as Record<string, unknown>;
    if (!esClave(TIPOS_ACCION, o.tipo)) throw new ReglaInvalida("Una regla solo puede crear una tarea, mandar un aviso o anotar en el diario.");
    if (vistas.has(o.tipo)) throw new ReglaInvalida(`«${TIPOS_ACCION[o.tipo]}» está dos veces.`);
    vistas.add(o.tipo);
    switch (o.tipo) {
      case "tarea":
        return {
          tipo: "tarea",
          titulo: texto(o.titulo, LIMITES_REGLA.texto, "qué dice la tarea", true),
          tipo_tarea: esTipoTarea(o.tipo_tarea) ? o.tipo_tarea : "general",
          plazo_dias:
            o.plazo_dias === null || o.plazo_dias === undefined || o.plazo_dias === ""
              ? null
              : entero(o.plazo_dias, LIMITES_REGLA.plazo, "El plazo de la tarea"),
        };
      case "aviso":
        return { tipo: "aviso", texto: texto(o.texto, LIMITES_REGLA.texto, "el texto del aviso", false) };
      case "anotar":
        return { tipo: "anotar", texto: texto(o.texto, LIMITES_REGLA.texto, "el texto de la anotación", true) };
    }
  });
}

// ------------------------------------------------------------ textos

function n(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales });
}

/** «30 min», «2 h», «1 h 30 min», «3 días». */
export function textoMinutos(minutos: number): string {
  if (minutos >= 1440 && minutos % 1440 === 0) return minutos === 1440 ? "1 día" : `${minutos / 1440} días`;
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

const dias = (d: number) => (d === 1 ? "1 día" : `${d} días`);
const fase = (f: string) => (f ? `«${f}»` : "cualquier fase");

/** La condición en una frase: «CO₂ por encima de 1.200 ppm durante 30 min». */
export function describirCondicion(c: Condicion): string {
  switch (c.tipo) {
    case "medida": {
      const m = MEDIDAS[c.medida];
      const que = comparaConConsigna(c.comparacion) ? COMPARACIONES[c.comparacion] : `${COMPARACIONES[c.comparacion]} ${n(c.valor!, m.decimales)}${sufijoUnidad(m.unidad)}`;
      return `${m.nombre} ${que} durante ${textoMinutos(c.minutos)}`;
    }
    case "actuador":
      return `${ACTUADORES_REGLA[c.actuador]} ${MODOS_ACTUADOR[c.modo]} ${textoMinutos(c.minutos)}`;
    case "suceso":
      return c.suceso === "fase" ? `El cultivo entra en ${fase(c.fase)}` : SUCESOS[c.suceso];
    case "dias_en_fase":
      return `El cultivo lleva ${dias(c.dias)} en ${fase(c.fase)}`;
    case "fecha":
      return c.desde === "cultivo"
        ? `${dias(c.dias)} después del inicio del cultivo`
        : `${dias(c.dias)} después de entrar en ${fase(c.fase)}`;
    case "medida_cultivo":
      return `Se apunta en el cultivo ${nombreMedida(c.medida)} ${COMPARACIONES_MEDIDA_CULTIVO[c.comparacion]} ${valorConUnidad(c.valor, c.unidad)}`;
  }
}

/** Una acción en una frase: «Crear la tarea «Revisar» para dentro de 2 días». */
export function describirAccion(a: Accion): string {
  switch (a.tipo) {
    case "tarea": {
      const plazo = a.plazo_dias === null ? "sin fecha" : a.plazo_dias === 0 ? "para el mismo día" : `para ${dias(a.plazo_dias)} después`;
      return `Crear la tarea «${a.titulo}» (${TIPOS_TAREA[a.tipo_tarea].toLowerCase()}, ${plazo})`;
    }
    case "aviso":
      return a.texto ? `Mandar el aviso «${a.texto}»` : "Mandar un aviso";
    case "anotar":
      return `Anotar «${a.texto}» en el diario`;
  }
}

/**
 * Rellena los huecos de un texto de acción: {caja}, {cultivo}, {valor} y {regla}. Un hueco
 * sin valor (un cultivo en una regla de caja) se queda vacío.
 */
export function rellenarTexto(plantilla: string, datos: { caja?: string | null; cultivo?: string | null; valor?: string; regla?: string }): string {
  return plantilla
    .replace(/\{(caja|cultivo|valor|regla)\}/g, (_, k: keyof typeof datos) => datos[k] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Las huecos que se pueden usar en los textos, para la ayuda del editor. */
export const HUECOS_TEXTO = "{caja}, {cultivo}, {valor} y {regla}";

// ------------------------------------------------------------ plantillas

export interface PlantillaRegla {
  id: string;
  titulo: string;
  nombre: string;
  condicion: Condicion;
  acciones: Accion[];
  espera_min: number;
}

/** Plantillas de partida del editor (/reglas/nueva?plantilla=…). */
export const PLANTILLAS_REGLA: readonly PlantillaRegla[] = [
  {
    id: "co2-alto",
    titulo: "CO₂ alto media hora → aviso",
    nombre: "CO₂ alto media hora",
    condicion: { tipo: "medida", medida: "co2", comparacion: "mayor", valor: 1500, minutos: 30, margen: MEDIDAS.co2.margen },
    acciones: [{ tipo: "aviso", texto: "{caja}: el CO₂ lleva media hora alto ({valor}). Mira el ventilador y el filtro." }],
    espera_min: 120,
  },
  {
    id: "tercer-dia-incubacion",
    titulo: "Tercer día de incubación → tarea de revisar",
    nombre: "Revisar al tercer día de incubación",
    condicion: { tipo: "fecha", desde: "fase", fase: "Incubación", dias: 3 },
    acciones: [{ tipo: "tarea", titulo: "Revisar {cultivo}: colonización y contaminación", tipo_tarea: "cultivo", plazo_dias: 0 }],
    espera_min: ESPERA_POR_DEFECTO_MIN,
  },
  {
    id: "revisar-germinacion",
    titulo: "Tercer día de germinación → tarea de revisar",
    nombre: "Revisar al tercer día de germinación",
    condicion: { tipo: "fecha", desde: "fase", fase: "Germinación", dias: 3 },
    acciones: [{ tipo: "tarea", titulo: "Revisar {cultivo}: si ha germinado y si hay moho", tipo_tarea: "cultivo", plazo_dias: 0 }],
    espera_min: ESPERA_POR_DEFECTO_MIN,
  },
  {
    id: "rehidratar",
    titulo: "Cosecha de setas anotada → tarea de rehidratar a los 2 días",
    nombre: "Rehidratar tras la cosecha",
    condicion: { tipo: "suceso", suceso: "cosecha", fase: "" },
    acciones: [{ tipo: "tarea", titulo: "Rehidratar {cultivo}", tipo_tarea: "cultivo", plazo_dias: 2 }],
    espera_min: ESPERA_POR_DEFECTO_MIN,
  },
  {
    id: "peso-bajo",
    titulo: "La maceta o el bloque pesa poco → tarea de regar o hidratar",
    nombre: "Regar o hidratar por peso",
    condicion: { tipo: "medida_cultivo", medida: "peso", comparacion: "menor", valor: 800, unidad: "g" },
    acciones: [{ tipo: "tarea", titulo: "Regar o hidratar {cultivo} ({valor})", tipo_tarea: "cultivo", plazo_dias: 0 }],
    espera_min: 720,
  },
];

export function plantillaRegla(id: unknown): PlantillaRegla | null {
  return PLANTILLAS_REGLA.find((p) => p.id === id) ?? null;
}
