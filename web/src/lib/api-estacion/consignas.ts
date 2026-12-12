// Rangos y validación de consignas tal como los define docs/api.md («Rangos válidos»).
// La autoridad es el firmware; esta copia la usan el simulador y la web para avisar
// antes de enviar. Si cambian los rangos, cambian en los tres sitios a la vez.

import type { Consignas, ConsignasParciales, DetalleError } from "./tipos";

interface Rango {
  min: number;
  max: number;
  paso: number;
  entero: boolean;
}

export const RANGOS: { [G in keyof Consignas]: { [C in keyof Consignas[G]]-?: Rango } } = {
  humedad: {
    objetivo_pct: { min: 60, max: 98, paso: 0.5, entero: false },
    banda_pct: { min: 1, max: 10, paso: 0.5, entero: false },
    rafaga_s: { min: 5, max: 600, paso: 1, entero: true },
    reposo_s: { min: 0, max: 600, paso: 1, entero: true },
  },
  co2: {
    maximo_ppm: { min: 400, max: 5000, paso: 1, entero: true },
  },
  temperatura: {
    objetivo_c: { min: 10, max: 30, paso: 0.1, entero: false },
    banda_c: { min: 0.5, max: 5, paso: 0.1, entero: false },
  },
  renovacion: {
    periodo_s: { min: 60, max: 7200, paso: 1, entero: true },
    duracion_s: { min: 10, max: 600, paso: 1, entero: true },
  },
  tiempos_maximos: {
    atomizadores_s: { min: 10, max: 600, paso: 1, entero: true },
    ventilador_s: { min: 30, max: 3600, paso: 1, entero: true },
    calentador_s: { min: 60, max: 1800, paso: 1, entero: true },
    pausa_s: { min: 30, max: 1800, paso: 1, entero: true },
  },
};

/**
 * Valores de fábrica (gírgola, *Pleurotus*) de un firmware con la capacidad `rafagas`.
 * Ráfaga igual al tiempo máximo y reposo 0: niebla seguida, como antes de las ráfagas.
 */
export const CONSIGNAS_DE_FABRICA: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 5, rafaga_s: 120, reposo_s: 0 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 21, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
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
 * `actuales` los trae: para un firmware que no los tiene son campos desconocidos.
 */
export function combinarYValidar(actuales: Consignas, cambio: unknown): ResultadoValidacion {
  const detalles: DetalleError[] = [];
  if (!esObjeto(cambio)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }

  const resultado = structuredClone(actuales) as unknown as Record<string, Record<string, number>>;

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
      const rango = rangosGrupo[campo];
      if (!rango || resultado[grupo][campo] === undefined) {
        detalles.push({ campo: ruta, motivo: "campo desconocido" });
        continue;
      }
      if (typeof valor !== "number" || !Number.isFinite(valor)) {
        detalles.push({ campo: ruta, motivo: "debe ser un número" });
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
  if (restaHr < 50) {
    detalles.push({ campo: "humedad", motivo: `objetivo_pct - banda_pct debe ser como mínimo 50 (es ${restaHr})` });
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
 * tiempos máximos y las ráfagas, que no forman parte de ningún perfil. Con el ciclo en la placa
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
  return parte;
}

/** Si dos consignas completas son las mismas (lo que difiere menos de 0,01 es redondeo). */
export function mismasConsignas(a: Consignas, b: Consignas): boolean {
  const x = a as unknown as Record<string, Record<string, number | undefined>>;
  const y = b as unknown as Record<string, Record<string, number | undefined>>;
  for (const [grupo, campos] of Object.entries(RANGOS)) {
    for (const campo of Object.keys(campos)) {
      const u = x[grupo]?.[campo];
      const v = y[grupo]?.[campo];
      if (u === undefined || v === undefined) {
        if (u !== v) return false;
      } else if (Math.abs(u - v) >= 0.01) {
        return false;
      }
    }
  }
  return true;
}

export type { ConsignasParciales };
