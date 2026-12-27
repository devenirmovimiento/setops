// Al trasladar un cultivo a una caja en la que va a mandar, llevarse las consignas de la
// caja de origen: humedad, CO₂, temperatura y renovación. Nunca los tiempos máximos, que
// son salvaguardas de cada caja (como en src/lib/programaciones.ts), ni la ráfaga y el
// reposo de la niebla (`humedad.rafaga_s` y `humedad.reposo_s` de un firmware anterior al
// 0.29.0), que dependen de cómo reparte la niebla cada caja, como en los perfiles, ni el CO₂
// mínimo: una caja solo empieza a abrir una botella si alguien acepta su aviso.
//
// Las consignas de origen se leen de la propia caja; si no responde (el caso de un traslado
// por avería), valen las últimas que leyó la web. De cada grupo solo se mandan los campos
// que el firmware de la caja de destino conoce (p. ej. sin ráfagas en un firmware anterior).

import type { DatabaseSync } from "node:sqlite";
import type { OpcionesCliente } from "./api-estacion/cliente";
import { cambioParaCaja, combinarYValidar, maximoDe, regula, tieneLazos, tieneMaximos } from "./api-estacion/consignas";
import type { Consignas, ConsignasParciales } from "./api-estacion/tipos";
import { mensajeDeDetalle } from "./consignas-formulario";
import { clienteDe, type Estacion } from "./estaciones";

const GRUPOS = ["humedad", "co2", "temperatura", "renovacion"] as const;

/** Campos de esos grupos que son de la caja y no del cultivo: no viajan. */
const DE_LA_CAJA: Readonly<Record<string, readonly string[]>> = { humedad: ["rafaga_s", "reposo_s"], co2: ["minimo_ppm"] };

export type ConsignasLlevadas =
  | {
      ok: true;
      /** Las que tenía la caja de destino justo antes. */
      anteriores: Consignas;
      /** Las que confirma tras el cambio. */
      nuevas: Consignas;
      /** Las de origen eran las últimas que leyó la web, no las de ahora: la caja no respondía. */
      deMemoria: boolean;
    }
  | { ok: false; motivo: string };

/**
 * Lo que hay que cambiar en `destino` para que quede como `origen`, sin campos que no conozca
 * y sin la ráfaga y el reposo de la niebla ni el CO₂ mínimo, que se quedan los de la caja de destino
 * (el mínimo se quita si el máximo que llega no le deja su margen, `cambioParaCaja`).
 */
export function consignasQueViajan(origen: Consignas, destino: Consignas): ConsignasParciales {
  const cambio: Record<string, Record<string, number | boolean | null>> = {};
  const lazos = tieneLazos(destino);
  for (const grupo of GRUPOS) {
    const de = origen[grupo] as unknown as Record<string, number> | undefined;
    const a = destino[grupo] as unknown as Record<string, number> | undefined;
    if (!de || !a) continue;
    // Un lazo apagado va aunque el destino no los apague: que se rechace, no que lo regule.
    if (lazos || !regula(origen, grupo)) (cambio[grupo] ??= {}).regular = regula(origen, grupo);
    for (const [campo, valor] of Object.entries(de)) {
      if (campo !== "regular" && !campo.startsWith("maxima_") && campo in a && !DE_LA_CAJA[grupo]?.includes(campo)) (cambio[grupo] ??= {})[campo] = valor;
    }
  }
  // Los máximos, también si no los tiene el origen (se quitan) o si el destino no los conoce (se rechaza).
  if (tieneMaximos(destino) || maximoDe(origen, "humedad") !== null) {
    (cambio.humedad ??= {}).maxima_pct = maximoDe(origen, "humedad");
  }
  if (tieneMaximos(destino) || maximoDe(origen, "temperatura") !== null) {
    (cambio.temperatura ??= {}).maxima_c = maximoDe(origen, "temperatura");
  }
  return cambioParaCaja(destino, cambio as ConsignasParciales);
}

/**
 * Pone en `destino` las consignas de `origen`. `enMemoria` son las últimas de origen que
 * leyó la web, por si la caja no responde. No toca nada si el destino no responde o no
 * admite los valores.
 */
export async function llevarConsignas(
  origen: Estacion,
  destino: Estacion,
  enMemoria: Consignas | null | undefined,
  opciones: OpcionesCliente = {},
  db?: DatabaseSync,
): Promise<ConsignasLlevadas> {
  let deOrigen: Consignas;
  let deMemoria = false;
  try {
    deOrigen = await clienteDe(origen, opciones, db).consignas();
  } catch {
    if (!enMemoria) return { ok: false, motivo: `«${origen.nombre}» no responde y la web no tiene guardadas sus consignas` };
    deOrigen = enMemoria;
    deMemoria = true;
  }
  try {
    const cliente = clienteDe(destino, opciones, db);
    const anteriores = await cliente.consignas();
    const cambio = consignasQueViajan(deOrigen, anteriores);
    const previa = combinarYValidar(anteriores, cambio);
    if (!previa.ok) {
      return { ok: false, motivo: `«${destino.nombre}» no admite esas consignas (${previa.detalles.map(mensajeDeDetalle).join("; ")})` };
    }
    const nuevas = await cliente.cambiarConsignas(cambio);
    return { ok: true, anteriores, nuevas, deMemoria };
  } catch (e) {
    return { ok: false, motivo: `«${destino.nombre}» no ha aceptado el cambio: ${(e as Error).message}` };
  }
}
