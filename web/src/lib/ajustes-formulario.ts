// Formularios de «Ajustes de la instalación» y «Calibrar el sensor de CO₂» del panel:
// leer lo que escribe la persona, validarlo con las reglas de docs/api.md antes de
// enviar y traducir a texto claro lo que contesta la estación. Sin nada del servidor:
// lo usan el navegador (validación al escribir) y las acciones (validación de verdad).

import {
  ALTITUD_MAXIMA_M,
  ALTITUD_MINIMA_M,
  combinarYValidarAjustes,
  mismoValorDeAjuste,
} from "./api-estacion/ajustes";
import {
  REFERENCIA_CO2_MAXIMA_PPM,
  REFERENCIA_CO2_MINIMA_PPM,
  NOMBRES_ACTUADOR,
  type Ajustes,
  type AjustesParciales,
  type DetalleError,
} from "./api-estacion/tipos";

/** Referencia que se propone al calibrar: aire exterior. */
export const REFERENCIA_CO2_POR_DEFECTO_PPM = 420;

/** Lo que llega del formulario de ajustes, como texto (las casillas, `true` si están marcadas). */
export interface ValoresAjustes {
  calentador_instalado: boolean;
  altitud_m: string;
  co2_autocalibracion: boolean;
  /** Solo si el firmware lo trae (capacidad `deposito`): sin él no hay casilla. */
  deposito_sensor?: boolean;
  /** Solo si el firmware lo trae (capacidad `sustrato`). */
  sonda_sustrato?: boolean;
  /** Solo si el firmware lo trae (capacidad `ventilador_pwm`). */
  ventilador_potencia_pct?: string;
}

export const ETIQUETAS_AJUSTES: Record<keyof Ajustes, string> = {
  calentador_instalado: "Calentador",
  altitud_m: "Altitud",
  co2_autocalibracion: "Autocalibración del CO₂",
  deposito_sensor: "Sensor de nivel del depósito",
  sonda_sustrato: "Sonda de temperatura del sustrato",
  ventilador_potencia_pct: "Potencia del ventilador",
  salidas_activas_bajo: "Salidas activas a nivel bajo",
};

const UNIDADES_AJUSTES: Partial<Record<keyof Ajustes, string>> = { altitud_m: "m", ventilador_potencia_pct: "%" };

export const TEXTO_RANGO_ALTITUD = `Entero de ${ALTITUD_MINIMA_M} a ${ALTITUD_MAXIMA_M.toLocaleString("es-ES")} m`;
export const TEXTO_RANGO_REFERENCIA = `Entero de ${REFERENCIA_CO2_MINIMA_PPM} a ${REFERENCIA_CO2_MAXIMA_PPM.toLocaleString("es-ES")} ppm`;

export function valoresAjustesDesde(a: Ajustes): ValoresAjustes {
  return {
    calentador_instalado: a.calentador_instalado,
    altitud_m: String(a.altitud_m),
    co2_autocalibracion: a.co2_autocalibracion,
    ...(a.deposito_sensor !== undefined ? { deposito_sensor: a.deposito_sensor } : {}),
    ...(a.sonda_sustrato !== undefined ? { sonda_sustrato: a.sonda_sustrato } : {}),
    ...(a.ventilador_potencia_pct !== undefined
      ? { ventilador_potencia_pct: String(a.ventilador_potencia_pct) }
      : {}),
  };
}

/** Entero escrito por una persona: admite espacios y el punto de miles («1.200»); no decimales. */
function leerEntero(texto: string): number | "vacio" | "no_numero" | "no_entero" {
  const t = texto.trim().replace(/\s+/g, "");
  if (t === "") return "vacio";
  const sinMiles = /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  const n = Number(sinMiles.replace(",", "."));
  if (!/^-?[\d.,]+$/.test(sinMiles) || !Number.isFinite(n)) return "no_numero";
  if (!Number.isInteger(n)) return "no_entero";
  return n;
}

function motivoDeLectura(r: "vacio" | "no_numero" | "no_entero"): string {
  return r === "vacio" ? "falta el valor" : r === "no_numero" ? "no es un número" : "debe ser un número entero";
}

/**
 * Texto para la persona de un error al cambiar la polaridad de las salidas, por su `codigo`
 * (docs/api.md). `mensajeEstacion` es el `mensaje` que manda la estación, de respaldo.
 */
export function mensajeErrorPolaridad(codigo: string, mensajeEstacion: string): string {
  switch (codigo) {
    case "polaridad_protegida":
      return (
        "Esta estación no tiene contraseña de actualización, así que no deja cambiar la polaridad de sus " +
        "salidas por la red. Ponle una en su portal de configuración (o cambia allí la polaridad). No se ha " +
        "cambiado nada."
      );
    case "no_autorizado":
      return `No se ha cambiado nada: ${mensajeEstacion}.`;
    case "tiempo_agotado":
      return (
        "La estación no ha respondido a tiempo y no se sabe si ha guardado el cambio. Si lo guardó, se está " +
        "reiniciando: espera unos segundos y mira aquí qué polaridad tiene."
      );
    case "sin_conexion":
      return "No se puede conectar con la estación; no se ha cambiado nada.";
    case "ocupado":
      return "La estación está ocupada (arrancando o atendiendo otra petición). No se ha cambiado nada; reinténtalo en unos segundos.";
    default:
      return `No se ha podido cambiar la polaridad: ${mensajeEstacion}. La estación sigue con la que tenía.`;
  }
}

/** Mensaje para mostrar de un detalle de error de ajustes (de la web o de la estación). */
export function mensajeDeDetalleAjustes(d: DetalleError): string {
  const campo = d.campo as keyof Ajustes;
  const etiqueta = ETIQUETAS_AJUSTES[campo];
  if (!etiqueta) return d.campo ? `${d.campo}: ${d.motivo}` : d.motivo;
  const unidad = UNIDADES_AJUSTES[campo];
  const motivo = unidad && /^debe estar entre \d+ y \d+$/.test(d.motivo) ? `${d.motivo} ${unidad}` : d.motivo;
  return `${etiqueta}: ${motivo}`;
}

export type ResultadoFormularioAjustes =
  | { ok: true; cambio: AjustesParciales; ajustes: Ajustes }
  | { ok: false; detalles: DetalleError[] };

/**
 * Lee el formulario, se queda con lo que cambia respecto a `base` (lo que la persona vio
 * al cargar) y lo valida con las reglas de la estación. Todo o nada.
 */
export function validarFormularioAjustes(base: Ajustes, valores: ValoresAjustes): ResultadoFormularioAjustes {
  const altitud = leerEntero(valores.altitud_m);
  if (typeof altitud !== "number") {
    return { ok: false, detalles: [{ campo: "altitud_m", motivo: motivoDeLectura(altitud) }] };
  }
  // Con un firmware que no trae la potencia del ventilador, ni se lee ni se envía.
  let potencia: number | undefined;
  if (base.ventilador_potencia_pct !== undefined) {
    const leida = leerEntero(valores.ventilador_potencia_pct ?? String(base.ventilador_potencia_pct));
    if (typeof leida !== "number") {
      return { ok: false, detalles: [{ campo: "ventilador_potencia_pct", motivo: motivoDeLectura(leida) }] };
    }
    potencia = leida;
  }
  const leidos: Ajustes = {
    calentador_instalado: valores.calentador_instalado,
    altitud_m: altitud,
    co2_autocalibracion: valores.co2_autocalibracion,
    // Con un firmware que no lo trae, ni se compara ni se envía.
    ...(base.deposito_sensor !== undefined ? { deposito_sensor: valores.deposito_sensor ?? false } : {}),
    ...(base.sonda_sustrato !== undefined ? { sonda_sustrato: valores.sonda_sustrato ?? false } : {}),
    ...(potencia !== undefined ? { ventilador_potencia_pct: potencia } : {}),
  };
  const cambio: AjustesParciales = {};
  for (const k of Object.keys(leidos) as (keyof Ajustes)[]) {
    if (!mismoValorDeAjuste(leidos[k], base[k])) (cambio as Record<string, unknown>)[k] = leidos[k];
  }
  const r = combinarYValidarAjustes(base, cambio);
  if (!r.ok) return r;
  return { ok: true, cambio, ajustes: r.ajustes };
}

function textoValor(campo: keyof Ajustes, v: boolean | number | readonly string[]): string {
  if (typeof v === "object") {
    return v.length === 0 ? "ninguna" : v.map((id) => (NOMBRES_ACTUADOR[id] ?? id).toLowerCase()).join(" y ");
  }
  if (typeof v === "boolean") {
    if (campo === "calentador_instalado" || campo === "deposito_sensor") return v ? "instalado" : "no instalado";
    if (campo === "sonda_sustrato") return v ? "instalada" : "no instalada";
    return v ? "activada" : "desactivada";
  }
  return `${v.toLocaleString("es-ES")} ${UNIDADES_AJUSTES[campo] ?? ""}`.trim();
}

/** Campos que cambian entre `anteriores` y `nuevos`, con sus valores. */
export function cambiosDeAjustes(
  anteriores: Ajustes,
  nuevos: Ajustes,
): { anterior: Partial<Ajustes>; nuevo: Partial<Ajustes> } {
  const anterior: Record<string, unknown> = {};
  const nuevo: Record<string, unknown> = {};
  for (const k of Object.keys(ETIQUETAS_AJUSTES) as (keyof Ajustes)[]) {
    if (!mismoValorDeAjuste(anteriores[k], nuevos[k])) {
      anterior[k] = anteriores[k];
      nuevo[k] = nuevos[k];
    }
  }
  return { anterior: anterior as Partial<Ajustes>, nuevo: nuevo as Partial<Ajustes> };
}

/** «Calentador instalado → no instalado, Altitud 0 → 620 m». */
export function describirCambiosAjustes(anteriores: Ajustes, nuevos: Ajustes): string[] {
  const { anterior, nuevo } = cambiosDeAjustes(anteriores, nuevos);
  return (Object.keys(nuevo) as (keyof Ajustes)[]).map((k) => {
    const a = textoValor(k, anterior[k]!);
    const b = textoValor(k, nuevo[k]!);
    // «Altitud 0 m → 620 m» se lee mejor como «Altitud 0 → 620 m».
    const unidad = UNIDADES_AJUSTES[k];
    const aCorto = unidad && a.endsWith(` ${unidad}`) ? a.slice(0, -unidad.length - 1) : a;
    return `${ETIQUETAS_AJUSTES[k]} ${aCorto} → ${b}`;
  });
}

export type ResultadoReferencia = { ok: true; referencia_ppm: number } | { ok: false; detalles: DetalleError[] };

/**
 * Lee la referencia de la calibración y la casilla de confirmación. Sin la casilla marcada
 * no se calibra: es una operación que mueve la medida del sensor para siempre.
 */
export function validarCalibracion(referencia: string, confirmado: boolean): ResultadoReferencia {
  const detalles: DetalleError[] = [];
  const r = leerEntero(referencia);
  if (typeof r !== "number") {
    detalles.push({ campo: "referencia_ppm", motivo: motivoDeLectura(r) });
  } else if (r < REFERENCIA_CO2_MINIMA_PPM || r > REFERENCIA_CO2_MAXIMA_PPM) {
    detalles.push({
      campo: "referencia_ppm",
      motivo: `debe estar entre ${REFERENCIA_CO2_MINIMA_PPM} y ${REFERENCIA_CO2_MAXIMA_PPM}`,
    });
  }
  if (!confirmado) {
    detalles.push({
      campo: "confirmar",
      motivo: "marca la casilla para confirmar que la caja está abierta y ventilada al aire exterior",
    });
  }
  if (detalles.length > 0 || typeof r !== "number") return { ok: false, detalles };
  return { ok: true, referencia_ppm: r };
}

/** Mensaje para mostrar de un detalle de error de la calibración. */
export function mensajeDeDetalleCalibracion(d: DetalleError): string {
  if (d.campo === "referencia_ppm") {
    const motivo = /^debe estar entre \d+ y \d+$/.test(d.motivo) ? `${d.motivo} ppm` : d.motivo;
    return `Referencia: ${motivo}`;
  }
  if (d.campo === "confirmar") return `Confirmación: ${d.motivo}`;
  return d.campo ? `${d.campo}: ${d.motivo}` : d.motivo;
}

/**
 * Texto para la persona de un error de `POST /api/calibracion/co2` por su `codigo`
 * (docs/api.md). `mensajeEstacion` es el `mensaje` que manda la estación, de respaldo.
 */
export function mensajeErrorCalibracion(codigo: string, mensajeEstacion: string): string {
  switch (codigo) {
    case "no_preparado":
      return (
        "El sensor de CO₂ todavía no está listo para calibrar: tiene que llevar al menos 3 minutos seguidos " +
        "midiendo sin fallos y con la altitud y la autocalibración ya aplicadas. No se ha calibrado nada. " +
        "Deja la caja abierta al aire exterior unos minutos más y vuelve a intentarlo."
      );
    case "calibracion_rechazada":
      return "El sensor de CO₂ ha rechazado la calibración y sigue con la que tenía. Repite dentro de unos minutos.";
    case "calibracion_invalida":
      return "La estación no acepta esa referencia; no se ha calibrado nada.";
    case "error_interno":
      return (
        "El sensor no ha contestado bien y no se sabe si la calibración se ha aplicado. Mira si hay fallos " +
        "en el estado de la estación y repítela."
      );
    case "tiempo_agotado":
      return (
        "La estación no ha respondido a tiempo y no se sabe si la calibración se ha aplicado. Espera a que " +
        "vuelva a dar lecturas de CO₂ y repítela."
      );
    case "sin_conexion":
      return "No se puede conectar con la estación; no se ha calibrado nada.";
    case "ocupado":
      return "La estación está ocupada (arrancando o atendiendo otra petición). No se ha calibrado nada; reinténtalo en unos segundos.";
    case "api_incompatible":
    case "no_autorizado":
      return `No se ha calibrado nada: ${mensajeEstacion}.`;
    default:
      return `No se ha podido calibrar: ${mensajeEstacion}.`;
  }
}

/** `true` si tras ese error no se sabe si el sensor quedó calibrado (merece un evento). */
export function calibracionIncierta(codigo: string): boolean {
  return codigo === "error_interno" || codigo === "tiempo_agotado";
}
