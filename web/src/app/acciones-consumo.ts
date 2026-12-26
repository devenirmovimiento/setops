"use server";

// Acciones del consumo de las salidas (src/lib/actividad.ts): la potencia y el caudal de
// cada salida de una caja («Placa y composición», /estaciones/<id>/composicion#consumo) y el precio del kWh
// (/sistema#consumo). Solo tocan la base de la web: la placa no los sabe.

import { revalidatePath } from "next/cache";
import {
  CAUDAL_MAXIMO_ML_H,
  CAUDAL_RIEGO_MAXIMO_ML_MIN,
  POTENCIA_MAXIMA_W,
  PRECIO_MAXIMO_KWH,
  consumoVacio,
  esRiego,
  leerPositivo,
  llevaAgua,
} from "@/lib/actividad";
import { guardarConsumo, guardarPrecioKwh } from "@/lib/actividad-datos";
import { esFuncionConocida, idSalidaValido } from "@/lib/api-estacion/composicion";
import { IDS_ACTUADOR, nombreSalida, type FuncionSalida } from "@/lib/api-estacion/tipos";
import { buscarEstacion } from "@/lib/estaciones";
import { exigirSesion } from "@/lib/sesion-servidor";

export interface EstadoAccionConsumo {
  ok: boolean;
  mensaje: string;
  errores: { campo: string; mensaje: string }[];
  /** Cambia en cada respuesta. */
  marca: number;
}

function respuesta(ok: boolean, mensaje: string, errores: { campo: string; mensaje: string }[] = []): EstadoAccionConsumo {
  return { ok, mensaje, errores, marca: Date.now() };
}

function revalidar() {
  revalidatePath("/estaciones/[id]/composicion", "page");
  revalidatePath("/estaciones/[id]", "page");
  revalidatePath("/graficas");
  revalidatePath("/informes");
}

/**
 * Guarda la potencia (W) de cada salida y el caudal (ml/h) de los atomizadores. Todo o nada.
 * Las salidas añadidas llegan en `extra` (su id) con su función en `funcion_<id>`: solo las
 * de humedad llevan caudal.
 */
export async function guardarConsumoSalidas(_previo: EstadoAccionConsumo | null, datos: FormData): Promise<EstadoAccionConsumo> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const consumo = consumoVacio();
  const errores: { campo: string; mensaje: string }[] = [];
  const funciones: Record<string, FuncionSalida | null> = {};
  const extras = [...new Set(datos.getAll("extra").map(String))].filter(idSalidaValido);
  for (const id of extras) {
    const funcion = String(datos.get(`funcion_${id}`) ?? "");
    funciones[id] = esFuncionConocida(funcion) ? funcion : null;
    consumo[id] = { potencia_w: null, caudal_ml_h: null };
  }
  for (const salida of [...IDS_ACTUADOR, ...extras]) {
    const nombre = nombreSalida(salida);
    const potencia = leerPositivo(String(datos.get(`potencia_${salida}`) ?? ""), POTENCIA_MAXIMA_W, `Potencia de ${nombre}`);
    if (potencia.ok) consumo[salida]!.potencia_w = potencia.valor;
    else errores.push({ campo: `potencia_${salida}`, mensaje: potencia.mensaje });
    if (llevaAgua(salida, funciones[salida])) {
      // El del riego llega en ml/min; se guarda en ml/h, como el de los atomizadores.
      const riego = esRiego(salida, funciones[salida]);
      const caudal = leerPositivo(String(datos.get(`caudal_${salida}`) ?? ""), riego ? CAUDAL_RIEGO_MAXIMO_ML_MIN : CAUDAL_MAXIMO_ML_H, `Caudal de ${nombre}`);
      if (caudal.ok) consumo[salida]!.caudal_ml_h = riego && caudal.valor !== null ? caudal.valor * 60 : caudal.valor;
      else errores.push({ campo: `caudal_${salida}`, mensaje: caudal.mensaje });
    }
  }
  if (errores.length > 0) return respuesta(false, "Revisa los campos marcados; no se ha guardado nada.", errores);
  try {
    if (!guardarConsumo(estacion.id, consumo, undefined, funciones)) return respuesta(false, "Esa estación ya no está dada de alta.");
  } catch (e) {
    console.error(`[setops] No se ha podido guardar el consumo: ${(e as Error).message}`);
    return respuesta(false, "No se ha guardado nada por un error de la web.");
  }
  revalidar();
  return respuesta(true, `Guardado. La actividad de «${estacion.nombre}» estima ya con estos datos, también hacia atrás.`);
}

/** Guarda el precio del kWh (vacío = sin precio: no se calcula el coste). */
export async function guardarPrecio(_previo: EstadoAccionConsumo | null, datos: FormData): Promise<EstadoAccionConsumo> {
  await exigirSesion();
  const texto = String(datos.get("precio_kwh") ?? "").trim();
  let precio: number | null = null;
  if (texto) {
    const valor = Number(texto.replace(",", "."));
    if (!Number.isFinite(valor) || valor < 0 || valor > PRECIO_MAXIMO_KWH) {
      return respuesta(false, `No se ha guardado: el precio tiene que ser un número de 0 a ${PRECIO_MAXIMO_KWH}, o vacío.`, [
        { campo: "precio_kwh", mensaje: `De 0 a ${PRECIO_MAXIMO_KWH}, o vacío.` },
      ]);
    }
    precio = valor;
  }
  try {
    guardarPrecioKwh(precio);
  } catch (e) {
    console.error(`[setops] No se ha podido guardar el precio del kWh: ${(e as Error).message}`);
    return respuesta(false, "No se ha guardado nada por un error de la web.");
  }
  revalidar();
  revalidatePath("/sistema");
  return respuesta(
    true,
    precio === null ? "Guardado: sin precio, la actividad no calcula el coste." : `Guardado: ${precio.toLocaleString("es-ES")} por kWh.`,
  );
}
