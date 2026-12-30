// Rangos y validación de consignas tal como los define docs/api.md («Rangos válidos»).
// La autoridad es el firmware; esta copia la usan el simulador y la web para avisar
// antes de enviar. Si cambian los rangos, cambian en los tres sitios a la vez.

import { CO2_MARGEN_PPM, CO2_MINIMO_PPM } from "./co2";
import { humedadParaVpd_pct } from "../psicrometria";
import { MODOS_HUMEDAD, type Consignas, type ConsignasParciales, type DetalleError, type EstadoEstacion, type EstadoHumedadObjetivo, type ModoHumedad } from "./tipos";

export interface Rango {
  min: number;
  max: number;
  paso: number;
  entero: boolean;
  /** Admite `null`: sin ese valor (los máximos de humedad y temperatura, el CO₂ mínimo). */
  opcional?: boolean;
}

export const RANGOS: { [G in keyof Consignas]: { [C in Exclude<keyof Consignas[G], "regular" | "modo">]-?: Rango } } = {
  humedad: {
    objetivo_pct: { min: 30, max: 98, paso: 0.5, entero: false },
    banda_pct: { min: 1, max: 10, paso: 0.5, entero: false },
    maxima_pct: { min: 35, max: 99, paso: 0.5, entero: false, opcional: true },
    vpd_objetivo_kpa: { min: 0.1, max: 3, paso: 0.05, entero: false, opcional: true },
    rafaga_s: { min: 5, max: 600, paso: 1, entero: true },
    reposo_s: { min: 0, max: 600, paso: 1, entero: true },
  },
  co2: {
    maximo_ppm: { min: 400, max: 5000, paso: 1, entero: true },
    minimo_ppm: { min: CO2_MINIMO_PPM[0], max: CO2_MINIMO_PPM[1], paso: 1, entero: true, opcional: true },
  },
  temperatura: {
    objetivo_c: { min: 5, max: 30, paso: 0.1, entero: false },
    banda_c: { min: 0.5, max: 5, paso: 0.1, entero: false },
    maxima_c: { min: 8, max: 40, paso: 0.1, entero: false, opcional: true },
  },
  renovacion: {
    periodo_s: { min: 60, max: 86_400, paso: 1, entero: true },
    duracion_s: { min: 10, max: 600, paso: 1, entero: true },
  },
  tiempos_maximos: {
    atomizadores_s: { min: 10, max: 600, paso: 1, entero: true },
    ventilador_s: { min: 30, max: 3600, paso: 1, entero: true },
    calentador_s: { min: 60, max: 1800, paso: 1, entero: true },
    pausa_s: { min: 30, max: 1800, paso: 1, entero: true },
  },
};

/** Los rangos distintos de un firmware sin la capacidad `lazos_apagables` (anterior al 0.32.0). */
const RANGOS_ANTERIORES: Record<string, Partial<Rango>> = {
  "humedad.objetivo_pct": { min: 60 },
  "temperatura.objetivo_c": { min: 10 },
  "renovacion.periodo_s": { max: 7200 },
};

/** Lo mínimo que puede dar `objetivo_pct − banda_pct`. */
const MINIMO_HR_BAJA = 20;
const MINIMO_HR_BAJA_ANTERIOR = 50;

/**
 * Lo que tiene que haber, como mínimo, entre `objetivo + banda` (donde para la niebla o el
 * calor) y el máximo que ventila: con menos, un lazo desharía lo que hace el otro.
 */
export const HOLGURA_MAXIMO_HUMEDAD_PCT = 2;
export const HOLGURA_MAXIMO_TEMPERATURA_C = 1;

/** Los grupos con un lazo que se puede apagar (`regular`). */
export const LAZOS = ["humedad", "co2", "temperatura", "renovacion"] as const;
export type Lazo = (typeof LAZOS)[number];

export function esLazo(grupo: string): grupo is Lazo {
  return (LAZOS as readonly string[]).includes(grupo);
}

/**
 * `true` si esas consignas son de un firmware con la capacidad `lazos_apagables`: traen
 * `regular`. De ello dependen también los rangos.
 */
export function tieneLazos(consignas: unknown): boolean {
  return esObjeto(consignas) && LAZOS.every((g) => esObjeto(consignas[g]) && typeof consignas[g].regular === "boolean");
}

/** Si la caja regula ese lazo. Sin consignas o sin `regular` (firmware anterior), sí. */
export function regula(consignas: { [G in Lazo]?: { regular?: boolean } } | null | undefined, lazo: Lazo): boolean {
  return consignas?.[lazo]?.regular !== false;
}

/** `true` si esas consignas son de un firmware con la capacidad `maximos_clima`: traen los máximos, aunque sean `null`. */
export function tieneMaximos(consignas: unknown): boolean {
  return (
    esObjeto(consignas) &&
    esObjeto(consignas.humedad) &&
    esObjeto(consignas.temperatura) &&
    consignas.humedad.maxima_pct !== undefined &&
    consignas.temperatura.maxima_c !== undefined
  );
}

/** `true` si esas consignas son de un firmware con la capacidad `humedad_vpd`: traen `humedad.modo`. */
export function tieneVpd(consignas: unknown): boolean {
  return esObjeto(consignas) && esObjeto(consignas.humedad) && consignas.humedad.modo !== undefined;
}

/** Si esas consignas regulan la humedad por VPD. Sin `modo` (firmware anterior, o un perfil por humedad), no. */
export function porVpd(consignas: { humedad?: { modo?: ModoHumedad } } | null | undefined): boolean {
  return consignas?.humedad?.modo === "vpd";
}

/** Copia de `consignas` sin el modo ni el VPD objetivo, como las da un firmware anterior al 0.47.0. */
export function sinVpd<C extends Pick<Consignas, "humedad">>(consignas: C): C {
  const copia = structuredClone(consignas);
  delete copia.humedad.modo;
  delete copia.humedad.vpd_objetivo_kpa;
  return copia;
}

/**
 * Por debajo de este VPD el valor no es fiable: cerca de la saturación, el error del sensor de
 * humedad (±1,5 puntos o más por encima del 80 %) mueve el VPD un 30 % (docs/especies-delicadas.md,
 * apartado 3). Se avisa junto al campo; no se impide.
 */
export const VPD_POCO_FIABLE_KPA = 0.3;

/** Rangos de la humedad objetivo y de objetivo ± banda: los mismos para la equivalente a un VPD. */
const HUMEDAD_SUELO_BANDA_PCT = 20;
const HUMEDAD_TECHO_BANDA_PCT = 99;

/**
 * La humedad objetivo que la caja saca de unas consignas en modo `vpd` a esa temperatura, con los
 * mismos recortes que el firmware (firmware/lib/setops_core/src/vpd.cpp): el rango de
 * `objetivo_pct`, objetivo ± banda entre 20 y 99 %, y máxima − banda − 2. La usan el simulador y
 * los formularios, para decir a cuánto equivale. `null` si no es modo `vpd` o falta un dato.
 */
export function objetivoPorVpd(
  consignas: Pick<Consignas, "humedad">,
  temperatura_c: number | null | undefined,
): { objetivo_pct: number; motivo: "vpd" | "limite_minimo" | "limite_maximo" | "humedad_maxima" } | null {
  const h = consignas.humedad;
  if (h.modo !== "vpd" || h.vpd_objetivo_kpa == null) return null;
  const cruda = humedadParaVpd_pct(h.vpd_objetivo_kpa, temperatura_c);
  if (cruda === null) return null;
  const humedad = Math.round(cruda * 10) / 10;
  const minimo = Math.max(RANGOS.humedad.objetivo_pct.min, HUMEDAD_SUELO_BANDA_PCT + h.banda_pct);
  let maximo = Math.min(RANGOS.humedad.objetivo_pct.max, HUMEDAD_TECHO_BANDA_PCT - h.banda_pct);
  let porMaxima = false;
  if (h.maxima_pct != null && h.maxima_pct - h.banda_pct - HOLGURA_MAXIMO_HUMEDAD_PCT < maximo) {
    maximo = h.maxima_pct - h.banda_pct - HOLGURA_MAXIMO_HUMEDAD_PCT;
    porMaxima = true;
  }
  if (humedad > maximo) return { objetivo_pct: maximo, motivo: porMaxima ? "humedad_maxima" : "limite_maximo" };
  if (humedad < Math.min(minimo, maximo)) return { objetivo_pct: Math.min(minimo, maximo), motivo: "limite_minimo" };
  return { objetivo_pct: humedad, motivo: "vpd" };
}

/**
 * Las consignas con las que la caja regula de verdad: en modo `vpd`, con la humedad objetivo que
 * dice su estado (`humedad_objetivo.objetivo_pct`) en vez de la guardada. Es lo que usan la franja
 * de las gráficas, las alertas de consigna, el tiempo en consigna y lo que se guarda con cada
 * lectura. En modo `humedad`, sin ese grupo (firmware anterior) o sin objetivo (sensor caído),
 * devuelve las mismas.
 */
export function consignasEfectivas<C extends Pick<Consignas, "humedad"> | null | undefined>(
  consignas: C,
  estado: Pick<EstadoEstacion, "humedad_objetivo"> | null | undefined,
): C {
  const objetivo = estado?.humedad_objetivo;
  if (!consignas || !objetivo || objetivo.modo !== "vpd" || objetivo.objetivo_pct === null) return consignas;
  if (consignas.humedad.objetivo_pct === objetivo.objetivo_pct) return consignas;
  return { ...consignas, humedad: { ...consignas.humedad, objetivo_pct: objetivo.objetivo_pct } };
}

/** Cómo se dice por qué la humedad objetivo es la que es (`humedad_objetivo.motivo`), o `null` si no hay nada que decir. */
export function textoMotivoObjetivo(objetivo: EstadoHumedadObjetivo | null | undefined): string | null {
  if (!objetivo || objetivo.modo !== "vpd") return null;
  const n = (v: number, decimales = 1) => v.toFixed(decimales).replace(/\.?0+$/, "").replace(".", ",");
  const vpd = objetivo.vpd_objetivo_kpa === null ? "" : ` de ${n(objetivo.vpd_objetivo_kpa, 2)} kPa`;
  if (objetivo.motivo === "fallo_sensor") return `Regula por VPD${vpd}, pero sin lecturas del sensor no hay humedad objetivo: la niebla está apagada`;
  if (objetivo.motivo === "sin_regular" || objetivo.objetivo_pct === null) return null;
  const a = objetivo.temperatura_c === null ? "" : ` a ${n(objetivo.temperatura_c)} °C`;
  const base = `Regula por VPD${vpd}:${a} equivale a un ${n(objetivo.objetivo_pct)} % de humedad`;
  if (objetivo.motivo === "limite_maximo") return `${base}, que es lo más que se puede pedir (el VPD pedido daría más)`;
  if (objetivo.motivo === "limite_minimo") return `${base}, que es lo menos que se puede pedir (el VPD pedido daría menos)`;
  if (objetivo.motivo === "humedad_maxima") return `${base}, recortada para no pelearse con la HR máxima`;
  return base;
}

/** Las magnitudes con un máximo que ventila. */
export type MagnitudConMaximo = "humedad" | "temperatura";

/** El máximo que ventila de una magnitud, o `null` si no tiene (o el firmware no los conoce). */
export function maximoDe(
  consignas: { humedad?: { maxima_pct?: number | null }; temperatura?: { maxima_c?: number | null } } | null | undefined,
  magnitud: MagnitudConMaximo,
): number | null {
  return (magnitud === "humedad" ? consignas?.humedad?.maxima_pct : consignas?.temperatura?.maxima_c) ?? null;
}

/** El CO₂ mínimo de unas consignas, o `null` si no se enriquece (o el firmware no lo conoce). */
export function minimoCo2(consignas: { co2?: { minimo_ppm?: number | null } } | null | undefined): number | null {
  return consignas?.co2?.minimo_ppm ?? null;
}

/** Copia de `consignas` sin el CO₂ mínimo: las de un firmware anterior al 0.41.0, y las de un perfil. */
export function sinMinimoCo2<C extends Pick<Consignas, "co2">>(consignas: C): C {
  const copia = structuredClone(consignas);
  delete copia.co2.minimo_ppm;
  return copia;
}

/** Copia de `consignas` sin los máximos (ni el CO₂ mínimo ni el modo `vpd`, posteriores), como las da un firmware anterior al 0.33.0. */
export function sinMaximos<C extends Pick<Consignas, "humedad" | "temperatura" | "co2">>(consignas: C): C {
  const copia = sinVpd(sinMinimoCo2(consignas));
  delete copia.humedad.maxima_pct;
  delete copia.temperatura.maxima_c;
  return copia;
}

/** El rango de un campo según el firmware: con `lazos` a `false`, el de antes del 0.32.0. */
export function rangoEn(grupo: string, campo: string, lazos = true): Rango | undefined {
  const rangosGrupo = (RANGOS as unknown as Record<string, Record<string, Rango>>)[grupo];
  const rango = rangosGrupo && Object.hasOwn(rangosGrupo, campo) ? rangosGrupo[campo] : undefined;
  return rango && !lazos ? { ...rango, ...RANGOS_ANTERIORES[`${grupo}.${campo}`] } : rango;
}

/** Copia de `consignas` sin `regular` (ni los máximos, que llegaron después), como las da un firmware anterior al 0.32.0. */
export function sinLazos<C extends Pick<Consignas, Lazo>>(consignas: C): C {
  const copia = sinMaximos(consignas);
  for (const lazo of LAZOS) delete copia[lazo].regular;
  return copia;
}

/**
 * Un cambio con los grupos de un perfil o del formulario, dicho como lo entiende la caja de
 * `actuales`. Con lazos que se apagan, cada grupo lleva su `regular` (`true` si no lo dice: un
 * perfil que regula vuelve a encender lo que otro apagó). Sin ellos, el `true` sobra y se quita;
 * el `false` se deja, para que `combinarYValidar` lo rechace: esa caja regularía ese lazo.
 *
 * Con los máximos, igual: un grupo que no dice el suyo lo quita (`null`), y a una caja que no
 * los conoce se le deja solo el número, que rechazará.
 *
 * El CO₂ mínimo no lo dice ningún perfil y se queda el de la caja, salvo si el máximo que llega no le
 * deja su margen: entonces se quita, que es dejar de enriquecer.
 */
export function cambioParaCaja(actuales: unknown, cambio: ConsignasParciales): ConsignasParciales {
  const copia = structuredClone(cambio);
  const lazos = tieneLazos(actuales);
  for (const lazo of LAZOS) {
    const grupo = copia[lazo];
    if (!grupo) continue;
    if (lazos) grupo.regular = grupo.regular !== false;
    else if (grupo.regular !== false) delete grupo.regular;
  }
  const maximos = tieneMaximos(actuales);
  if (copia.humedad) {
    if (maximos) copia.humedad.maxima_pct ??= null;
    else if (copia.humedad.maxima_pct == null) delete copia.humedad.maxima_pct;
  }
  if (copia.temperatura) {
    if (maximos) copia.temperatura.maxima_c ??= null;
    else if (copia.temperatura.maxima_c == null) delete copia.temperatura.maxima_c;
  }
  // El modo de la humedad, como `regular`: un grupo que no dice el suyo vuelve a la humedad
  // relativa (un perfil por humedad deshace el VPD que puso otro). A una caja que no lo conoce
  // (sin la capacidad `humedad_vpd`) no se le manda ni el modo ni el VPD: regula con la
  // `objetivo_pct` del perfil, y quien lo aplica lo dice (`avisoSinVpd`).
  if (copia.humedad) {
    if (tieneVpd(actuales)) {
      copia.humedad.modo = copia.humedad.modo === "vpd" ? "vpd" : "humedad";
    } else {
      delete copia.humedad.modo;
      delete copia.humedad.vpd_objetivo_kpa;
    }
  }
  const minimo = minimoCo2(actuales as Partial<Consignas> | null);
  if (minimo !== null && copia.co2?.maximo_ppm !== undefined && copia.co2.minimo_ppm === undefined && minimo + CO2_MARGEN_PPM > copia.co2.maximo_ppm) {
    copia.co2.minimo_ppm = null;
  }
  return copia;
}

/**
 * Lo que hay que decir al aplicar a una caja sin la capacidad `humedad_vpd` unas consignas (las de
 * un perfil) que piden regular por VPD: la caja regula con la humedad relativa que traen. `null`
 * si no pasa nada de eso.
 */
export function avisoSinVpd(actuales: unknown, cambio: { humedad?: { modo?: ModoHumedad; objetivo_pct?: number } } | null | undefined): string | null {
  if (!cambio || cambio.humedad?.modo !== "vpd" || tieneVpd(actuales)) return null;
  const hr = cambio.humedad.objetivo_pct;
  return (
    "El firmware de esta caja no regula por VPD (hace falta el 0.47.0 o posterior): " +
    `regula por humedad relativa${hr === undefined ? "" : `, con el ${String(hr).replace(".", ",")} % del perfil`}.`
  );
}

/**
 * Valores de fábrica (gírgola, *Pleurotus*) de un firmware con la capacidad `rafagas`.
 * Ráfaga igual al tiempo máximo y reposo 0: niebla seguida, como antes de las ráfagas. Sin
 * máximos de humedad ni de temperatura, y sin CO₂ mínimo.
 */
export const CONSIGNAS_DE_FABRICA: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 5, maxima_pct: null, modo: "humedad", vpd_objetivo_kpa: null, rafaga_s: 120, reposo_s: 0, regular: true },
  co2: { maximo_ppm: 800, minimo_ppm: null, regular: true },
  temperatura: { objetivo_c: 21, banda_c: 1.5, maxima_c: null, regular: true },
  renovacion: { periodo_s: 900, duracion_s: 60, regular: true },
  tiempos_maximos: { atomizadores_s: 120, ventilador_s: 900, calentador_s: 600, pausa_s: 300 },
};

/** `true` si esas consignas traen los campos de las ráfagas (firmware con la capacidad `rafagas`). */
export function tieneRafagas(consignas: unknown): boolean {
  if (!esObjeto(consignas) || !esObjeto(consignas.humedad)) return false;
  return "rafaga_s" in consignas.humedad && "reposo_s" in consignas.humedad;
}

/** Copia de `consignas` sin los campos de las ráfagas, como las da un firmware anterior. */
export function sinRafagas(consignas: Consignas): Consignas {
  const copia = structuredClone(consignas);
  delete copia.humedad.rafaga_s;
  delete copia.humedad.reposo_s;
  return copia;
}

export type ResultadoValidacion =
  | { ok: true; consignas: Consignas }
  | { ok: false; detalles: DetalleError[] };

function redondearAPaso(valor: number, paso: number): number {
  const decimales = Math.max(0, -Math.floor(Math.log10(paso)));
  return Number((Math.round(valor / paso) * paso).toFixed(decimales));
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Combina un cambio (todo o parte) con las consignas actuales y valida el resultado
 * completo. Todo o nada: si hay algún error no devuelve consignas.
 *
 * Los campos opcionales (`humedad.rafaga_s` y `humedad.reposo_s`) solo se admiten si
 * `actuales` los trae: para un firmware que no los tiene son campos desconocidos. Lo mismo
 * `regular` y los rangos para plantas (`tieneLazos`), y los máximos (`tieneMaximos`), que además
 * admiten `null`: sin máximo.
 */
export function combinarYValidar(actuales: Consignas, cambio: unknown): ResultadoValidacion {
  const detalles: DetalleError[] = [];
  if (!esObjeto(cambio)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }

  const resultado = structuredClone(actuales) as unknown as Record<string, Record<string, number | boolean | null>>;
  const lazos = tieneLazos(actuales);

  for (const [grupo, valorGrupo] of Object.entries(cambio)) {
    const rangosGrupo = (RANGOS as unknown as Record<string, Record<string, Rango>>)[grupo];
    if (!rangosGrupo) {
      detalles.push({ campo: grupo, motivo: "campo desconocido" });
      continue;
    }
    if (!esObjeto(valorGrupo)) {
      detalles.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    for (const [campo, valor] of Object.entries(valorGrupo)) {
      const ruta = `${grupo}.${campo}`;
      if (campo === "regular" && lazos && esLazo(grupo)) {
        if (typeof valor === "boolean") resultado[grupo].regular = valor;
        else detalles.push({ campo: ruta, motivo: "debe ser true o false" });
        continue;
      }
      if (campo === "modo" && grupo === "humedad" && tieneVpd(actuales)) {
        if (typeof valor === "string" && (MODOS_HUMEDAD as readonly string[]).includes(valor)) {
          (resultado.humedad as Record<string, unknown>).modo = valor;
        } else {
          detalles.push({ campo: ruta, motivo: 'debe ser "humedad" o "vpd"' });
        }
        continue;
      }
      const rango = rangoEn(grupo, campo, lazos);
      if (!rango || resultado[grupo][campo] === undefined) {
        detalles.push({ campo: ruta, motivo: "campo desconocido" });
        continue;
      }
      if (valor === null && rango.opcional) {
        resultado[grupo][campo] = null;
        continue;
      }
      if (typeof valor !== "number" || !Number.isFinite(valor)) {
        detalles.push({ campo: ruta, motivo: rango.opcional ? "debe ser un número o null" : "debe ser un número" });
        continue;
      }
      if (rango.entero && !Number.isInteger(valor)) {
        detalles.push({ campo: ruta, motivo: "debe ser un entero" });
        continue;
      }
      const redondeado = rango.entero ? valor : redondearAPaso(valor, rango.paso);
      if (redondeado < rango.min || redondeado > rango.max) {
        detalles.push({ campo: ruta, motivo: `debe estar entre ${rango.min} y ${rango.max}` });
        continue;
      }
      resultado[grupo][campo] = redondeado;
    }
  }

  const c = resultado as unknown as Consignas;
  const fmt = (n: number) => Number(n.toFixed(2));
  const sumaHr = fmt(c.humedad.objetivo_pct + c.humedad.banda_pct);
  if (sumaHr > 99) {
    detalles.push({ campo: "humedad", motivo: `objetivo_pct + banda_pct debe ser como mucho 99 (es ${sumaHr})` });
  }
  const restaHr = fmt(c.humedad.objetivo_pct - c.humedad.banda_pct);
  const minimoHr = lazos ? MINIMO_HR_BAJA : MINIMO_HR_BAJA_ANTERIOR;
  if (restaHr < minimoHr) {
    detalles.push({ campo: "humedad", motivo: `objetivo_pct - banda_pct debe ser como mínimo ${minimoHr} (es ${restaHr})` });
  }
  // Con el lazo apagado no hay niebla ni calor con los que pelearse: el máximo va a su aire.
  const maximaHr = maximoDe(c, "humedad");
  const minimaHr = fmt(sumaHr + HOLGURA_MAXIMO_HUMEDAD_PCT);
  if (maximaHr !== null && regula(c, "humedad") && maximaHr < minimaHr - 1e-9) {
    detalles.push({
      campo: "humedad.maxima_pct",
      motivo: `debe ser como mínimo objetivo_pct + banda_pct + ${HOLGURA_MAXIMO_HUMEDAD_PCT} (${minimaHr})`,
    });
  }
  if (porVpd(c) && c.humedad.vpd_objetivo_kpa == null && !detalles.some((d) => d.campo === "humedad.vpd_objetivo_kpa")) {
    detalles.push({ campo: "humedad.vpd_objetivo_kpa", motivo: "hace falta con modo vpd" });
  }
  const minimo = minimoCo2(c);
  if (minimo !== null && minimo + CO2_MARGEN_PPM > c.co2.maximo_ppm) {
    detalles.push({ campo: "co2.minimo_ppm", motivo: `debe quedar al menos ${CO2_MARGEN_PPM} ppm por debajo de maximo_ppm (${c.co2.maximo_ppm})` });
  }
  const reposo = c.humedad.reposo_s;
  if (reposo !== undefined && reposo >= c.tiempos_maximos.pausa_s) {
    detalles.push({
      campo: "humedad.reposo_s",
      motivo: `debe ser menor que tiempos_maximos.pausa_s (${c.tiempos_maximos.pausa_s})`,
    });
  }
  const sumaT = fmt(c.temperatura.objetivo_c + c.temperatura.banda_c);
  if (sumaT > 32) {
    detalles.push({ campo: "temperatura", motivo: `objetivo_c + banda_c debe ser como mucho 32 (es ${sumaT})` });
  }
  const maximaT = maximoDe(c, "temperatura");
  const minimaT = fmt(sumaT + HOLGURA_MAXIMO_TEMPERATURA_C);
  if (maximaT !== null && regula(c, "temperatura") && maximaT < minimaT - 1e-9) {
    detalles.push({
      campo: "temperatura.maxima_c",
      motivo: `debe ser como mínimo objetivo_c + banda_c + ${HOLGURA_MAXIMO_TEMPERATURA_C} (${minimaT})`,
    });
  }
  if (c.renovacion.duracion_s >= c.renovacion.periodo_s) {
    detalles.push({ campo: "renovacion", motivo: "duracion_s debe ser menor que periodo_s" });
  }
  if (c.renovacion.duracion_s > c.tiempos_maximos.ventilador_s) {
    detalles.push({
      campo: "renovacion.duracion_s",
      motivo: "no puede superar tiempos_maximos.ventilador_s",
    });
  }

  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, consignas: c };
}

/**
 * Lo que de un cambio de consignas es de la caja y no de un tramo del ciclo día y noche: los
 * tiempos máximos, las ráfagas y el CO₂ mínimo, que no forman parte de ningún perfil. Con el ciclo en la placa
 * (capacidad `ciclo`) se escriben en las consignas de día y en las de noche a la vez.
 */
export function parteDeLaCaja(cambio: ConsignasParciales): ConsignasParciales {
  const parte: ConsignasParciales = {};
  if (cambio.tiempos_maximos && Object.keys(cambio.tiempos_maximos).length > 0) {
    parte.tiempos_maximos = { ...cambio.tiempos_maximos };
  }
  const rafagas: ConsignasParciales["humedad"] = {};
  if (cambio.humedad?.rafaga_s !== undefined) rafagas.rafaga_s = cambio.humedad.rafaga_s;
  if (cambio.humedad?.reposo_s !== undefined) rafagas.reposo_s = cambio.humedad.reposo_s;
  if (Object.keys(rafagas).length > 0) parte.humedad = rafagas;
  if (cambio.co2?.minimo_ppm !== undefined) parte.co2 = { minimo_ppm: cambio.co2.minimo_ppm };
  return parte;
}

/** Si dos consignas completas son las mismas (lo que difiere menos de 0,01 es redondeo). */
export function mismasConsignas(a: Consignas, b: Consignas): boolean {
  const x = a as unknown as Record<string, Record<string, number | null | undefined>>;
  const y = b as unknown as Record<string, Record<string, number | null | undefined>>;
  for (const [grupo, campos] of Object.entries(RANGOS)) {
    for (const campo of Object.keys(campos)) {
      const u = x[grupo]?.[campo];
      const v = y[grupo]?.[campo];
      if (u == null || v == null) {
        if ((u ?? null) !== (v ?? null)) return false;
      } else if (Math.abs(u - v) >= 0.01) {
        return false;
      }
    }
  }
  if (porVpd(a) !== porVpd(b)) return false;
  return LAZOS.every((lazo) => regula(a, lazo) === regula(b, lazo));
}

export type { ConsignasParciales };
