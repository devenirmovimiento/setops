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

export const RANGOS: { [G in keyof Consignas]: { [C in keyof Consignas[G]]: Rango } } = {
  humedad: {
    objetivo_pct: { min: 60, max: 98, paso: 0.5, entero: false },
    banda_pct: { min: 1, max: 10, paso: 0.5, entero: false },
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

/** Valores de fábrica (gírgola, *Pleurotus*). */
export const CONSIGNAS_DE_FABRICA: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 5 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 21, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 120, ventilador_s: 900, calentador_s: 600, pausa_s: 300 },
};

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
      if (!rango) {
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

export type { ConsignasParciales };
