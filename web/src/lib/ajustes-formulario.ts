// Formularios de «Ajustes de la instalación» y «Calibrar el sensor de CO₂» del panel:
// leer lo que escribe la persona, validarlo con las reglas de docs/api.md antes de
// enviar y traducir a texto claro lo que contesta la estación. Sin nada del servidor:
// lo usan el navegador (validación al escribir) y las acciones (validación de verdad).

import {
  ALTITUD_MAXIMA_M,
  ALTITUD_MINIMA_M,
  CAMPOS_CORRECCION,
  CORRECCION_HUMEDAD_MAXIMA_PCT,
  CORRECCION_SUSTRATO_MAXIMA_C,
  CORRECCION_TEMPERATURA_MAXIMA_C,
  RAFAGA_MAXIMA_S,
  RAFAGA_MINIMA_S,
  REPOSO_MAXIMO_S,
  REPOSO_MINIMO_S,
  combinarYValidarAjustes,
  CAMPOS_CORRECCION_2,
  conCorreccionClima2,
  conCorreccionSht45,
  mismoValorDeAjuste,
  type CampoCorreccion,
  type CampoCorreccion2,
} from "./api-estacion/ajustes";
import {
  REFERENCIA_CO2_MAXIMA_PPM,
  REFERENCIA_CO2_MINIMA_PPM,
  NOMBRES_ACTUADOR,
  type Ajustes,
  type AjustesParciales,
  type DetalleError,
  type EstadoAutoajuste,
  type LugarSonda,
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
  /** Solo si el firmware lo trae (capacidad `autoajuste_rafaga`). */
  atomizadores_autoajuste?: boolean;
  /**
   * Solo si el firmware los trae (capacidad `rafagas_caja`): la ráfaga y el reposo de la
   * niebla, que en un firmware anterior van en las consignas.
   */
  atomizadores_rafaga_s?: string;
  atomizadores_reposo_s?: string;
  /**
   * Solo si el firmware lo trae (capacidad `correccion_sustrato`). Se lee solo con la sonda
   * marcada: sin ella el campo no se enseña y la corrección guardada no cambia.
   */
  correccion_sustrato_c?: string;
  /** Solo si el firmware lo trae (capacidad `ph_ec`), y también solo con la sonda marcada. */
  sonda_sustrato_en?: string;
}

export const ETIQUETAS_AJUSTES: Record<keyof Ajustes, string> = {
  calentador_instalado: "Calentador",
  altitud_m: "Altitud",
  co2_autocalibracion: "Autocalibración del CO₂",
  deposito_sensor: "Sensor de nivel del depósito",
  sonda_sustrato: "Sonda de temperatura del sustrato",
  ventilador_potencia_pct: "Potencia del ventilador",
  atomizadores_autoajuste: "Autoajuste de la ráfaga de niebla",
  atomizadores_rafaga_s: "Ráfaga de niebla",
  atomizadores_reposo_s: "Reposo tras la ráfaga",
  correccion_humedad_pct: "Corrección de la humedad del SHT45",
  correccion_temperatura_c: "Corrección de la temperatura del SHT45",
  correccion_sustrato_c: "Corrección de la sonda del sustrato",
  correccion_humedad_2_pct: "Corrección de la humedad del segundo sensor",
  correccion_temperatura_2_c: "Corrección de la temperatura del segundo sensor",
  sonda_sustrato_en: "Dónde está la sonda de temperatura",
  salidas_activas_bajo: "Salidas activas a nivel bajo",
};

const UNIDADES_AJUSTES: Partial<Record<keyof Ajustes, string>> = {
  altitud_m: "m",
  ventilador_potencia_pct: "%",
  atomizadores_rafaga_s: "s",
  atomizadores_reposo_s: "s",
  correccion_humedad_pct: "%",
  correccion_temperatura_c: "°C",
  correccion_sustrato_c: "°C",
  correccion_humedad_2_pct: "%",
  correccion_temperatura_2_c: "°C",
};

/** Las correcciones de calibración (las del SHT45, las del segundo sensor y la de la sonda del sustrato) llevan signo. */
function esCorreccion(campo: string): campo is CampoCorreccion | CampoCorreccion2 | "correccion_sustrato_c" {
  return campo in CAMPOS_CORRECCION || campo in CAMPOS_CORRECCION_2 || campo === "correccion_sustrato_c";
}

/** Una corrección o una diferencia con su signo: «+1,5», «−0,3», «0». */
export function textoConSigno(valor: number, decimales = 1): string {
  const redondeado = Math.round(valor * 10 ** decimales) / 10 ** decimales;
  const n = Math.abs(redondeado).toLocaleString("es-ES", { maximumFractionDigits: decimales });
  return redondeado > 0 ? `+${n}` : redondeado < 0 ? `−${n}` : n;
}

export const TEXTO_RANGO_CORRECCION: Record<CampoCorreccion, string> = {
  correccion_humedad_pct: `De −${CORRECCION_HUMEDAD_MAXIMA_PCT} a ${CORRECCION_HUMEDAD_MAXIMA_PCT} %, con un decimal`,
  correccion_temperatura_c: `De −${CORRECCION_TEMPERATURA_MAXIMA_C} a ${CORRECCION_TEMPERATURA_MAXIMA_C} °C, con un decimal`,
};

export const TEXTO_RANGO_CORRECCION_SUSTRATO = `De −${CORRECCION_SUSTRATO_MAXIMA_C} a ${CORRECCION_SUSTRATO_MAXIMA_C} °C, con un decimal`;

/** Un número con decimales como se escribe en un campo: «0», «4,3», «-0,5». */
function textoDecimal(n: number | undefined): string {
  return String(n ?? 0).replace(".", ",");
}

export const TEXTO_RANGO_ALTITUD = `Entero de ${ALTITUD_MINIMA_M} a ${ALTITUD_MAXIMA_M.toLocaleString("es-ES")} m`;
export const TEXTO_RANGO_RAFAGA = `Entero de ${RAFAGA_MINIMA_S} a ${RAFAGA_MAXIMA_S} s`;
export const TEXTO_RANGO_REPOSO = `Entero de ${REPOSO_MINIMO_S} a ${REPOSO_MAXIMO_S} s`;

/**
 * Ayuda de la ráfaga y el reposo en «Ajustes de la instalación» (capacidad `rafagas_caja`). Es la
 * que tenían en las consignas, dicha para la caja: valen igual de día y de noche.
 */
export const AYUDA_RAFAGA_CAJA =
  "Lo que nebuliza cada vez; solo cuenta con reposo. Con el autoajuste de la ráfaga, es el máximo de cada una. Vale de día y de noche.";
export const AYUDA_REPOSO_CAJA =
  "0 es niebla seguida (con el autoajuste de la ráfaga, 60 s). Menor que la pausa de seguridad de las consignas de día y de las de noche.";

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
    ...(a.atomizadores_autoajuste !== undefined ? { atomizadores_autoajuste: a.atomizadores_autoajuste } : {}),
    ...(a.atomizadores_rafaga_s !== undefined ? { atomizadores_rafaga_s: String(a.atomizadores_rafaga_s) } : {}),
    ...(a.atomizadores_reposo_s !== undefined ? { atomizadores_reposo_s: String(a.atomizadores_reposo_s) } : {}),
    ...(a.correccion_sustrato_c !== undefined ? { correccion_sustrato_c: textoDecimal(a.correccion_sustrato_c) } : {}),
    ...(a.sonda_sustrato_en !== undefined ? { sonda_sustrato_en: a.sonda_sustrato_en } : {}),
  };
}

/**
 * Lo aprendido por el autoajuste de la ráfaga (grupo `autoajuste` de `/api/estado`), en una
 * frase: «Aprendido: sube 0,55 % de HR por segundo de niebla (6 ráfagas medidas); última
 * ráfaga, 8 s». `null` con el autoajuste apagado: entonces no hay nada que contar.
 */
export function textoAutoajuste(a: EstadoAutoajuste): string | null {
  if (!a.activo) return null;
  const ultima = a.rafaga_s > 0 ? `; última ráfaga, ${a.rafaga_s.toLocaleString("es-ES")} s` : "";
  if (!a.aprendida) {
    return `Aún aprendiendo: ninguna ráfaga medida desde que arrancó la estación, así que las primeras son cortas${ultima}.`;
  }
  const ganancia = a.ganancia_pct_s.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const medidas = `${a.ciclos.toLocaleString("es-ES")} ${a.ciclos === 1 ? "ráfaga medida" : "ráfagas medidas"}`;
  return `Aprendido: sube ${ganancia} % de HR por segundo de niebla (${medidas})${ultima}.`;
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

/**
 * El motivo con el que la estación rechaza un reposo que no cabe en la pausa de seguridad
 * (docs/api.md, `atomizadores_reposo_s`): «debe ser menor que tiempos_maximos.pausa_s de las
 * consignas de noche (60)».
 */
const MOTIVO_REPOSO_PAUSA = /^debe ser menor que tiempos_maximos\.pausa_s de las consignas de (día|noche) \((\d+)\)$/;

/**
 * «Reposo tras la ráfaga: debe ser menor que la pausa de seguridad (300 s de día y de noche)…»,
 * con dónde se cambia la pausa. La pausa es de la caja: el formulario de consignas la escribe
 * de día y de noche a la vez.
 */
function mensajeReposoPausa(pausas: { tramo: string; pausa_s: number }[]): string {
  const iguales = pausas.every((x) => x.pausa_s === pausas[0].pausa_s);
  const cuales =
    pausas.length > 1 && iguales
      ? `${pausas[0].pausa_s} s de día y de noche`
      : pausas.map((x) => `${x.pausa_s} s de ${x.tramo}`).join(" y ");
  return (
    `${ETIQUETAS_AJUSTES.atomizadores_reposo_s}: debe ser menor que la pausa de seguridad (${cuales}). ` +
    "Baja el reposo, o sube la pausa en «Cambiar consignas», «Salvaguardas: tiempos máximos»"
  );
}

/**
 * Los mensajes de unos detalles de error de ajustes, por campo. El reposo que no cabe en la
 * pausa de día ni en la de noche llega como dos detalles: sale uno solo.
 */
export function mensajesDeDetallesAjustes(detalles: readonly DetalleError[]): { campo: string; mensaje: string }[] {
  const pausas: { tramo: string; pausa_s: number }[] = [];
  const mensajes: { campo: string; mensaje: string }[] = [];
  for (const d of detalles) {
    const pausa = d.campo === "atomizadores_reposo_s" ? MOTIVO_REPOSO_PAUSA.exec(d.motivo) : null;
    if (!pausa) {
      mensajes.push({ campo: d.campo, mensaje: mensajeDeDetalleAjustes(d) });
      continue;
    }
    if (pausas.length === 0) mensajes.push({ campo: d.campo, mensaje: "" });
    pausas.push({ tramo: pausa[1], pausa_s: Number(pausa[2]) });
  }
  return mensajes.map((m) => (m.campo === "atomizadores_reposo_s" && m.mensaje === "" ? { ...m, mensaje: mensajeReposoPausa(pausas) } : m));
}

/** Mensaje para mostrar de un detalle de error de ajustes (de la web o de la estación). */
export function mensajeDeDetalleAjustes(d: DetalleError): string {
  const campo = d.campo as keyof Ajustes;
  const etiqueta = ETIQUETAS_AJUSTES[campo];
  if (!etiqueta) return d.campo ? `${d.campo}: ${d.motivo}` : d.motivo;
  // El reposo frente a la pausa: dónde se cambia la pausa, que está en otra sección.
  const pausa = campo === "atomizadores_reposo_s" ? MOTIVO_REPOSO_PAUSA.exec(d.motivo) : null;
  if (pausa) return mensajeReposoPausa([{ tramo: pausa[1], pausa_s: Number(pausa[2]) }]);
  const unidad = UNIDADES_AJUSTES[campo];
  // «debe estar entre -10 y 10» se lee mejor con el signo menos de verdad y su unidad.
  const motivo =
    unidad && /^debe estar entre -?\d+ y \d+$/.test(d.motivo)
      ? `${d.motivo.replace("entre -", "entre −")} ${unidad}`
      : d.motivo;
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
  // La corrección de la sonda, solo con un firmware que la trae y con la sonda marcada (si
  // no, el campo no se ve y se queda la guardada).
  let correccionSustrato: number | undefined = base.correccion_sustrato_c;
  if (base.correccion_sustrato_c !== undefined && valores.sonda_sustrato && valores.correccion_sustrato_c !== undefined) {
    const leida = leerDecimal(valores.correccion_sustrato_c);
    if (typeof leida !== "number") {
      return {
        ok: false,
        detalles: [
          {
            campo: "correccion_sustrato_c",
            motivo: leida === "vacio" ? "falta el valor (0 es sin corrección)" : "no es un número",
          },
        ],
      };
    }
    correccionSustrato = leida;
  }
  // La ráfaga y el reposo, solo con un firmware que los trae (capacidad `rafagas_caja`). Un campo
  // que no llega (el formulario no lo enseñaba) se queda como estaba.
  const rafagaCaja: Pick<Ajustes, "atomizadores_rafaga_s" | "atomizadores_reposo_s"> = {};
  const erroresRafaga: DetalleError[] = [];
  for (const campo of ["atomizadores_rafaga_s", "atomizadores_reposo_s"] as const) {
    if (base[campo] === undefined) continue;
    const leida = leerEntero(valores[campo] ?? String(base[campo]));
    if (typeof leida !== "number") erroresRafaga.push({ campo, motivo: motivoDeLectura(leida) });
    else rafagaCaja[campo] = leida;
  }
  if (erroresRafaga.length > 0) return { ok: false, detalles: erroresRafaga };
  const leidos: Ajustes = {
    calentador_instalado: valores.calentador_instalado,
    altitud_m: altitud,
    co2_autocalibracion: valores.co2_autocalibracion,
    // Con un firmware que no lo trae, ni se compara ni se envía.
    ...(base.deposito_sensor !== undefined ? { deposito_sensor: valores.deposito_sensor ?? false } : {}),
    ...(base.sonda_sustrato !== undefined ? { sonda_sustrato: valores.sonda_sustrato ?? false } : {}),
    ...(potencia !== undefined ? { ventilador_potencia_pct: potencia } : {}),
    ...(base.atomizadores_autoajuste !== undefined
      ? { atomizadores_autoajuste: valores.atomizadores_autoajuste ?? false }
      : {}),
    ...rafagaCaja,
    ...(correccionSustrato !== undefined ? { correccion_sustrato_c: correccionSustrato } : {}),
    ...(base.sonda_sustrato_en !== undefined
      ? { sonda_sustrato_en: ((valores.sonda_sustrato && valores.sonda_sustrato_en) || base.sonda_sustrato_en) as LugarSonda }
      : {}),
  };
  const cambio: AjustesParciales = {};
  for (const k of Object.keys(leidos) as (keyof Ajustes)[]) {
    if (!mismoValorDeAjuste(leidos[k], base[k])) (cambio as Record<string, unknown>)[k] = leidos[k];
  }
  const r = combinarYValidarAjustes(base, cambio);
  if (!r.ok) return r;
  return { ok: true, cambio, ajustes: r.ajustes };
}

/** Un ajuste para leer: «instalado», «620 m», «+1,5 %», «ventilador y calentador». */
export function textoAjuste(campo: keyof Ajustes, v: boolean | number | string | readonly string[]): string {
  if (typeof v === "string") return v === "deposito" ? "en el depósito" : "en el sustrato";
  if (typeof v === "object") {
    return v.length === 0 ? "ninguna" : v.map((id) => (NOMBRES_ACTUADOR[id] ?? id).toLowerCase()).join(" y ");
  }
  if (typeof v === "boolean") {
    if (campo === "calentador_instalado" || campo === "deposito_sensor") return v ? "instalado" : "no instalado";
    if (campo === "sonda_sustrato") return v ? "instalada" : "no instalada";
    if (campo === "atomizadores_autoajuste") return v ? "activado" : "desactivado";
    return v ? "activada" : "desactivada";
  }
  if (esCorreccion(campo)) return `${textoConSigno(v)} ${UNIDADES_AJUSTES[campo]}`;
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
    const a = textoAjuste(k, anterior[k]!);
    const b = textoAjuste(k, nuevo[k]!);
    // «Altitud 0 m → 620 m» se lee mejor como «Altitud 0 → 620 m».
    const unidad = UNIDADES_AJUSTES[k];
    const aCorto = unidad && a.endsWith(` ${unidad}`) ? a.slice(0, -unidad.length - 1) : a;
    return `${ETIQUETAS_AJUSTES[k]} ${aCorto} → ${b}`;
  });
}

/** Lo que llega del formulario de la corrección del SHT45, como texto. */
export interface ValoresCorreccion {
  correccion_humedad_pct: string;
  correccion_temperatura_c: string;
}

/** La corrección en uso como texto para el formulario: «0», «1,5», «-0,3». */
export function valoresCorreccionDesde(a: Ajustes): ValoresCorreccion {
  return {
    correccion_humedad_pct: textoDecimal(a.correccion_humedad_pct),
    correccion_temperatura_c: textoDecimal(a.correccion_temperatura_c),
  };
}

/**
 * Número con decimales escrito por una persona: admite la coma o el punto decimal, el signo
 * más y el menos tipográfico («−0,3»). No admite separador de miles: aquí no hay miles.
 */
export function leerDecimal(texto: string): number | "vacio" | "no_numero" {
  const t = texto.trim().replace(/\s+/g, "").replace("−", "-");
  if (t === "") return "vacio";
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return "no_numero";
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n + 0 : "no_numero";
}

/**
 * Lee el formulario de la corrección del SHT45, se queda con lo que cambia respecto a
 * `base` y lo valida con las reglas de la estación. Todo o nada. Con un firmware que no
 * trae la corrección no hay nada que validar: devuelve el error del campo desconocido.
 */
export function validarFormularioCorreccion(base: Ajustes, valores: ValoresCorreccion): ResultadoFormularioAjustes {
  if (!conCorreccionSht45(base)) {
    return { ok: false, detalles: [{ campo: "correccion_humedad_pct", motivo: "campo desconocido" }] };
  }
  const detalles: DetalleError[] = [];
  const cambio: AjustesParciales = {};
  for (const campo of Object.keys(CAMPOS_CORRECCION) as CampoCorreccion[]) {
    const leido = leerDecimal(valores[campo]);
    if (typeof leido !== "number") {
      detalles.push({ campo, motivo: leido === "vacio" ? "falta el valor (0 es sin corrección)" : "no es un número" });
    } else if (leido !== base[campo]) {
      cambio[campo] = leido;
    }
  }
  if (detalles.length > 0) return { ok: false, detalles };
  const r = combinarYValidarAjustes(base, cambio);
  if (!r.ok) return r;
  return { ok: true, cambio, ajustes: r.ajustes };
}

/** Lo que llega del formulario de la corrección del segundo sensor de clima, como texto. */
export interface ValoresCorreccion2 {
  correccion_humedad_2_pct: string;
  correccion_temperatura_2_c: string;
}

export const TEXTO_RANGO_CORRECCION_2: Record<CampoCorreccion2, string> = {
  correccion_humedad_2_pct: `De −${CORRECCION_HUMEDAD_MAXIMA_PCT} a ${CORRECCION_HUMEDAD_MAXIMA_PCT} %, con un decimal`,
  correccion_temperatura_2_c: `De −${CORRECCION_TEMPERATURA_MAXIMA_C} a ${CORRECCION_TEMPERATURA_MAXIMA_C} °C, con un decimal`,
};

/** La corrección en uso del segundo sensor, como texto; sin ella en los ajustes (firmware sin `clima_2`), «0». */
export function valoresCorreccion2Desde(a: Ajustes): ValoresCorreccion2 {
  return {
    correccion_humedad_2_pct: textoDecimal(a.correccion_humedad_2_pct ?? 0),
    correccion_temperatura_2_c: textoDecimal(a.correccion_temperatura_2_c ?? 0),
  };
}

/**
 * Como `validarFormularioCorreccion`, para la corrección propia del segundo sensor de clima
 * (`correccion_humedad_2_pct` y `correccion_temperatura_2_c`, capacidad `clima_2`).
 */
export function validarFormularioCorreccion2(base: Ajustes, valores: ValoresCorreccion2): ResultadoFormularioAjustes {
  if (!conCorreccionClima2(base)) {
    return { ok: false, detalles: [{ campo: "correccion_humedad_2_pct", motivo: "campo desconocido" }] };
  }
  const detalles: DetalleError[] = [];
  const cambio: AjustesParciales = {};
  for (const campo of Object.keys(CAMPOS_CORRECCION_2) as CampoCorreccion2[]) {
    const leido = leerDecimal(valores[campo]);
    if (typeof leido !== "number") {
      detalles.push({ campo, motivo: leido === "vacio" ? "falta el valor (0 es sin corrección)" : "no es un número" });
    } else if (leido !== base[campo]) {
      cambio[campo] = leido;
    }
  }
  if (detalles.length > 0) return { ok: false, detalles };
  const r = combinarYValidarAjustes(base, cambio);
  if (!r.ok) return r;
  return { ok: true, cambio, ajustes: r.ajustes };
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
    case "no_instalado":
      return (
        "Esta caja está declarada sin sensor de CO₂ (SCD40), así que no hay nada que calibrar. Si lo lleva, " +
        "márcalo en la subsección «Placa y composición» de la estación."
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
