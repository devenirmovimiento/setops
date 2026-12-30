"use server";

// Acciones de la placa de una estación («Placa y composición», /estaciones/<id>/composicion): poner la corrección de calibración del
// SHT45 (`correccion_humedad_pct` y `correccion_temperatura_c` de PUT /api/ajustes) y la propia del segundo
// sensor de clima (`correccion_humedad_2_pct` y `correccion_temperatura_2_c`). La
// llamada a la estación sale del servidor.

import { revalidatePath } from "next/cache";
import { cacheAjustes } from "@/lib/ajustes-en-cache";
import { ajustesDeFabricaComo, combinarYValidarAjustes, conCorreccionClima2, conCorreccionSht45 } from "@/lib/api-estacion/ajustes";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes, type DetalleError } from "@/lib/api-estacion/tipos";
import { describirCambiosAjustes, mensajeDeDetalleAjustes, validarFormularioCorreccion, validarFormularioCorreccion2 } from "@/lib/ajustes-formulario";
import { avisoIncompatible, buscarEstacion, clienteDe, tieneCapacidad } from "@/lib/estaciones";
import { anotarCambioAjustes } from "@/lib/eventos";
import { TIMEOUT_PETICION_MS, recolector } from "@/lib/recolector";
import { exigirSesion } from "@/lib/sesion-servidor";

export interface EstadoAccionCorreccion {
  ok: boolean;
  mensaje: string;
  errores: { campo: string; mensaje: string }[];
  /** Ajustes que quedan en uso tras un cambio aplicado. */
  ajustes?: Ajustes;
  marca: number;
}

function fallo(mensaje: string, detalles: DetalleError[] = []): EstadoAccionCorreccion {
  return {
    ok: false,
    mensaje,
    errores: detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalleAjustes(d) })),
    marca: Date.now(),
  };
}

/**
 * Cambia la corrección de calibración del SHT45 de una estación. Como los demás ajustes:
 * solo manda lo que la persona ha tocado respecto a lo que vio (`original`), valida antes
 * con las reglas de docs/api.md y la estación vuelve a validar, todo o nada. El cambio queda
 * en el registro de eventos de la estación, con el valor anterior y el nuevo: a partir de
 * ahí el histórico guarda la lectura con la corrección nueva, y ese evento es lo que
 * explica el escalón en la gráfica.
 */
export async function cambiarCorreccionSht45(
  _previo: EstadoAccionCorreccion | null,
  datos: FormData,
): Promise<EstadoAccionCorreccion> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return fallo("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.correccion_sht45)) {
    return fallo("El firmware de esta estación no admite corregir la calibración del SHT45: actualízalo.");
  }

  let original: Ajustes;
  try {
    const visto: unknown = JSON.parse(String(datos.get("original") ?? ""));
    const r = combinarYValidarAjustes(ajustesDeFabricaComo(visto), visto);
    if (!r.ok || !conCorreccionSht45(r.ajustes)) throw new Error("original no válido");
    original = r.ajustes;
  } catch {
    return fallo("El formulario está incompleto; recarga la página.");
  }

  const leido = validarFormularioCorreccion(original, {
    correccion_humedad_pct: String(datos.get("correccion_humedad_pct") ?? ""),
    correccion_temperatura_c: String(datos.get("correccion_temperatura_c") ?? ""),
  });
  if (!leido.ok) return fallo("Revisa los campos marcados; no se ha cambiado nada.", leido.detalles);
  if (Object.keys(leido.cambio).length === 0) {
    return { ok: true, mensaje: "No has cambiado la corrección.", errores: [], marca: Date.now() };
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const actuales = await cliente.ajustes();
    const previa = combinarYValidarAjustes(actuales, leido.cambio);
    if (!previa.ok) return fallo("La corrección no vale; no se ha cambiado nada.", previa.detalles);
    const nuevos = await cliente.cambiarAjustes(leido.cambio);
    // La ficha y el panel los guardan un minuto: el siguiente render los vuelve a pedir ya.
    cacheAjustes().olvidar(estacion.id);
    try {
      anotarCambioAjustes(estacion.id, actuales, nuevos);
    } catch (e) {
      // El cambio ya está aplicado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de la corrección: ${(e as Error).message}`);
    }
    // La ficha enseña ya la lectura con la corrección nueva, sin esperar al siguiente sondeo.
    await recolector()
      .sondearDeNuevo(estacion)
      .catch(() => {});
    revalidatePath("/estaciones/[id]/composicion", "page");
    revalidatePath("/estaciones/[id]", "page");
    const resumen = describirCambiosAjustes(actuales, nuevos);
    return {
      ok: true,
      mensaje:
        resumen.length > 0
          ? `Corrección guardada en «${estacion.nombre}»: ${resumen.join(", ")}. La estación ya publica y regula con ella; el cambio queda anotado en sus eventos.`
          : `«${estacion.nombre}» ya tenía esa corrección.`,
      errores: [],
      ajustes: nuevos,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "ajuste_invalido") return fallo(`La estación ha rechazado el cambio: ${e.message}`, e.detalles);
      return fallo(`No se ha podido cambiar la corrección: ${e.message}. La estación sigue con la que tenía.`);
    }
    console.error(e);
    return fallo("No se ha podido cambiar la corrección por un error de la web.");
  }
}

/**
 * Cambia la corrección de calibración propia del segundo sensor de clima (`correccion_humedad_2_pct`
 * y `correccion_temperatura_2_c`, capacidad `clima_2`). Ese sensor solo informa: la caja no regula
 * con él, así que esto solo mueve lo que publica y lo que la web compara con el principal. Como los demás ajustes:
 * solo manda lo que la persona ha tocado respecto a lo que vio (`original`), valida antes
 * con las reglas de docs/api.md y la estación vuelve a validar, todo o nada. El cambio queda
 * en el registro de eventos de la estación, con el valor anterior y el nuevo: a partir de
 * ahí el histórico guarda la lectura con la corrección nueva, y ese evento es lo que
 * explica el escalón en la gráfica.
 */
export async function cambiarCorreccionClima2(
  _previo: EstadoAccionCorreccion | null,
  datos: FormData,
): Promise<EstadoAccionCorreccion> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return fallo("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.clima_2)) {
    return fallo("El firmware de esta estación no conoce el segundo sensor de temperatura y humedad: actualízalo.");
  }

  let original: Ajustes;
  try {
    const visto: unknown = JSON.parse(String(datos.get("original") ?? ""));
    const r = combinarYValidarAjustes(ajustesDeFabricaComo(visto), visto);
    if (!r.ok || !conCorreccionClima2(r.ajustes)) throw new Error("original no válido");
    original = r.ajustes;
  } catch {
    return fallo("El formulario está incompleto; recarga la página.");
  }

  const leido = validarFormularioCorreccion2(original, {
    correccion_humedad_2_pct: String(datos.get("correccion_humedad_2_pct") ?? ""),
    correccion_temperatura_2_c: String(datos.get("correccion_temperatura_2_c") ?? ""),
  });
  if (!leido.ok) return fallo("Revisa los campos marcados; no se ha cambiado nada.", leido.detalles);
  if (Object.keys(leido.cambio).length === 0) {
    return { ok: true, mensaje: "No has cambiado la corrección.", errores: [], marca: Date.now() };
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const actuales = await cliente.ajustes();
    const previa = combinarYValidarAjustes(actuales, leido.cambio);
    if (!previa.ok) return fallo("La corrección no vale; no se ha cambiado nada.", previa.detalles);
    const nuevos = await cliente.cambiarAjustes(leido.cambio);
    // La ficha y el panel los guardan un minuto: el siguiente render los vuelve a pedir ya.
    cacheAjustes().olvidar(estacion.id);
    try {
      anotarCambioAjustes(estacion.id, actuales, nuevos);
    } catch (e) {
      // El cambio ya está aplicado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de la corrección: ${(e as Error).message}`);
    }
    // La ficha enseña ya la lectura con la corrección nueva, sin esperar al siguiente sondeo.
    await recolector()
      .sondearDeNuevo(estacion)
      .catch(() => {});
    revalidatePath("/estaciones/[id]/composicion", "page");
    revalidatePath("/estaciones/[id]", "page");
    const resumen = describirCambiosAjustes(actuales, nuevos);
    return {
      ok: true,
      mensaje:
        resumen.length > 0
          ? `Corrección guardada en «${estacion.nombre}»: ${resumen.join(", ")}. El segundo sensor ya publica con ella (la caja sigue regulando con el principal); el cambio queda anotado en sus eventos.`
          : `«${estacion.nombre}» ya tenía esa corrección.`,
      errores: [],
      ajustes: nuevos,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "ajuste_invalido") return fallo(`La estación ha rechazado el cambio: ${e.message}`, e.detalles);
      return fallo(`No se ha podido cambiar la corrección: ${e.message}. La estación sigue con la que tenía.`);
    }
    console.error(e);
    return fallo("No se ha podido cambiar la corrección por un error de la web.");
  }
}
