"use server";

// Guarda lo que la persona dice de cada luz de una caja, para estimar la luz diaria (src/lib/dli.ts):
// «Placa y composición», /estaciones/<id>/composicion#lamparas. Solo toca la base de la web: la placa
// no lo sabe.

import { revalidatePath } from "next/cache";
import { idSalidaValido } from "@/lib/api-estacion/composicion";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { FACTOR_PLAUSIBLE, LIMITES_LAMPARA, esTipoLampara, pideMedida, type Lamparas } from "@/lib/dli";
import { guardarLamparas } from "@/lib/dli-datos";
import { buscarEstacion } from "@/lib/estaciones";
import { exigirSesion } from "@/lib/sesion-servidor";

export interface EstadoAccionLamparas {
  ok: boolean;
  mensaje: string;
  errores: { campo: string; mensaje: string }[];
  /** Cambia en cada respuesta. */
  marca: number;
}

function respuesta(ok: boolean, mensaje: string, errores: EstadoAccionLamparas["errores"] = []): EstadoAccionLamparas {
  return { ok, mensaje, errores, marca: Date.now() };
}

/** Todo o nada. */
export async function guardarLuzDeLamparas(_previo: EstadoAccionLamparas | null, datos: FormData): Promise<EstadoAccionLamparas> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const errores: EstadoAccionLamparas["errores"] = [];
  const lamparas: Lamparas = {};
  const numero = (campo: string, { min, max }: { min: number; max: number }): number | null => {
    const texto = String(datos.get(campo) ?? "").trim();
    if (!texto) return null;
    const v = Number(texto.replace(",", "."));
    if (Number.isFinite(v) && v >= min && v <= max) return v;
    errores.push({ campo, mensaje: `Un número de ${min.toLocaleString("es-ES")} a ${max.toLocaleString("es-ES")}, o vacío.` });
    return null;
  };
  for (const salida of new Set(datos.getAll("lampara").map(String))) {
    if (!idSalidaValido(salida)) continue;
    const antes = errores.length;
    const lux = numero(`lux_${salida}`, LIMITES_LAMPARA.lux);
    const ppfd = numero(`ppfd_${salida}`, LIMITES_LAMPARA.ppfd);
    const ppfd_100 = numero(`ppfd100_${salida}`, LIMITES_LAMPARA.ppfd);
    if (errores.length === antes && (lux === null) !== (ppfd === null)) {
      errores.push({ campo: `${lux === null ? "lux" : "ppfd"}_${salida}`, mensaje: "Hacen falta los dos: los lux del sensor y el PPFD del medidor, a la vez." });
    } else if (lux !== null && ppfd !== null && (ppfd / lux < FACTOR_PLAUSIBLE.min || ppfd / lux > FACTOR_PLAUSIBLE.max)) {
      errores.push({ campo: `ppfd_${salida}`, mensaje: "Esos lux y ese PPFD no cuadran con ninguna lámpara: comprueba que no estén cambiados y que los dos midan en el mismo sitio." });
    }
    const tipo = String(datos.get(`tipo_${salida}`) ?? "");
    if (tipo && !esTipoLampara(tipo)) errores.push({ campo: `tipo_${salida}`, mensaje: "Ese tipo de lámpara no está en la lista." });
    else if (tipo && pideMedida(salida)) errores.push({ campo: `lux_${salida}`, mensaje: `Con ${nombreSalida(salida)} los lux engañan: solo vale lo medido con un medidor PAR.` });
    lamparas[salida] = { medida: lux !== null && ppfd !== null ? { lux, ppfd } : null, tipo: esTipoLampara(tipo) ? tipo : null, ppfd_100 };
  }
  if (errores.length > 0) return respuesta(false, "Revisa los campos marcados; no se ha guardado nada.", errores);
  try {
    if (!guardarLamparas(estacion.id, lamparas)) return respuesta(false, "Esa estación ya no está dada de alta.");
  } catch (e) {
    console.error(`[setops] No se ha podido guardar lo que da cada lámpara: ${(e as Error).message}`);
    return respuesta(false, "No se ha guardado nada por un error de la web.");
  }
  revalidatePath("/estaciones/[id]/composicion", "page");
  revalidatePath("/estaciones/[id]/historico", "page");
  revalidatePath("/estaciones/[id]", "page");
  revalidatePath("/cultivos/[id]", "page");
  revalidatePath("/graficas");
  return respuesta(true, `Guardado. La luz diaria de «${estacion.nombre}» se estima ya con estos datos, también hacia atrás.`);
}
