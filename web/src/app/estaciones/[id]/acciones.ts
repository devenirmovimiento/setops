"use server";

// Acciones del panel de una estación: cambiar sus consignas (PUT /api/consignas),
// gestionar los perfiles de cultivo propios y actualizar su firmware (POST /api/ota).
// La llamada a la estación sale del servidor.

import { revalidatePath } from "next/cache";
import { CONSIGNAS_DE_FABRICA, combinarYValidar } from "@/lib/api-estacion/consignas";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import type { Consignas, DetalleError } from "@/lib/api-estacion/tipos";
import {
  CAMPOS,
  GRUPOS_PERFIL,
  diferencias,
  etiquetaDe,
  formatearValor,
  leerValores,
  mensajeDeDetalle,
  type ValoresFormulario,
} from "@/lib/consignas-formulario";
import { avisoIncompatible, buscarEstacion, clienteDe } from "@/lib/estaciones";
import { anotarCambioConsignas } from "@/lib/eventos";
import { TAMANO_MAXIMO_FIRMWARE, actualizarFirmware } from "@/lib/ota";
import { PerfilInvalido, eliminarPerfil, guardarPerfil } from "@/lib/perfiles";
import { TIMEOUT_PETICION_MS, recolector } from "@/lib/recolector";

export interface ErrorCampo {
  /** Ruta de la API (`humedad.banda_pct`), grupo (`humedad`) o vacío si es general. */
  campo: string;
  mensaje: string;
}

export interface EstadoAccionConsignas {
  ok: boolean;
  mensaje: string;
  errores: ErrorCampo[];
  /** Consignas que quedan en uso tras un cambio aplicado. */
  consignas?: Consignas;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
}

function errores(detalles: DetalleError[]): ErrorCampo[] {
  return detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalle(d) }));
}

function fallo(mensaje: string, detalles: DetalleError[] = []): EstadoAccionConsignas {
  return { ok: false, mensaje, errores: errores(detalles), marca: Date.now() };
}

function valoresDe(datos: FormData): ValoresFormulario {
  const valores: ValoresFormulario = {};
  for (const c of CAMPOS) valores[c.ruta] = String(datos.get(c.ruta) ?? "");
  return valores;
}

function revalidarPaneles() {
  revalidatePath("/estaciones/[id]", "page");
}

/**
 * Cambia las consignas de una estación. Manda solo los campos que la persona ha tocado
 * respecto a lo que vio al cargar el formulario (`original`), así no pisa un cambio
 * hecho entretanto en otro campo. Valida antes con las reglas de docs/api.md y la
 * estación vuelve a validar: si algo no vale, no cambia nada.
 */
export async function cambiarConsignas(
  _previo: EstadoAccionConsignas | null,
  datos: FormData,
): Promise<EstadoAccionConsignas> {
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return fallo("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`No se ha cambiado nada: ${incompatible}.`);

  let original: Consignas;
  try {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, JSON.parse(String(datos.get("original") ?? "")));
    if (!r.ok) throw new Error("original no válido");
    original = r.consignas;
  } catch {
    return fallo("El formulario está incompleto; recarga la página.");
  }

  const leido = leerValores(valoresDe(datos));
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; no se ha cambiado nada.", leido.errores);
  const cambio = diferencias(original, leido.cambio);
  if (Object.keys(cambio).length === 0) {
    return { ok: true, mensaje: "No has cambiado ningún valor.", errores: [], marca: Date.now() };
  }

  // clienteDe vuelve a negarse a escribir si la estación es incompatible.
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const actuales = await cliente.consignas();
    const previa = combinarYValidar(actuales, cambio);
    if (!previa.ok) {
      return fallo("Hay consignas fuera de rango; no se ha cambiado nada.", previa.detalles);
    }
    const nuevas = await cliente.cambiarConsignas(cambio);
    recolector().anotarConsignas(estacion.id, nuevas);
    try {
      // `actuales` son las que tenía la estación justo antes: el evento guarda anterior y nuevo.
      anotarCambioConsignas(estacion.id, actuales, nuevas);
    } catch (e) {
      // El cambio ya está aplicado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de consignas: ${(e as Error).message}`);
    }
    revalidarPaneles();
    const resumen = Object.entries(cambio).flatMap(([grupo, campos]) =>
      Object.keys(campos ?? {}).map((campo) => {
        const ruta = `${grupo}.${campo}`;
        const valor = (nuevas as unknown as Record<string, Record<string, number>>)[grupo][campo];
        const unidad = CAMPOS.find((c) => c.ruta === ruta)?.unidad ?? "";
        const etiqueta = etiquetaDe(ruta);
        // «Banda de HR» → «banda de HR»; «HR objetivo» y «CO₂ máximo» se quedan como están.
        const texto = /^.[a-záéíóúñ]/.test(etiqueta) ? etiqueta[0].toLowerCase() + etiqueta.slice(1) : etiqueta;
        return `${texto} ${formatearValor(valor)} ${unidad}`;
      }),
    );
    return {
      ok: true,
      mensaje: `Consignas guardadas en «${estacion.nombre}»: ${resumen.join(", ")}.`,
      errores: [],
      consignas: nuevas,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "consigna_invalida") {
        return fallo(`La estación ha rechazado el cambio: ${e.message}`, e.detalles);
      }
      return fallo(`No se han podido cambiar las consignas: ${e.message}. La estación sigue con las que tenía.`);
    }
    console.error(e);
    return fallo("No se han podido cambiar las consignas por un error de la web.");
  }
}

/** Guarda como perfil propio la humedad, el CO₂, la temperatura y la renovación del formulario. */
export async function guardarPerfilPropio(
  _previo: EstadoAccionConsignas | null,
  datos: FormData,
): Promise<EstadoAccionConsignas> {
  const nombre = String(datos.get("nombre_perfil") ?? "");
  const leido = leerValores(valoresDe(datos), GRUPOS_PERFIL);
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; el perfil no se ha guardado.", leido.errores);
  try {
    const { perfil, nuevo } = guardarPerfil(nombre, leido.cambio);
    revalidarPaneles();
    return {
      ok: true,
      mensaje: nuevo ? `Perfil «${perfil.nombre}» guardado.` : `Perfil «${perfil.nombre}» actualizado.`,
      errores: [],
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof PerfilInvalido) return fallo(e.message, e.detalles);
    console.error(e);
    return fallo("No se ha podido guardar el perfil.");
  }
}

export async function borrarPerfilPropio(datos: FormData): Promise<void> {
  const id = Number(datos.get("perfil_id"));
  if (Number.isInteger(id)) eliminarPerfil(id);
  revalidarPaneles();
}

export interface EstadoAccionFirmware {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Sube un firmware a la estación desde el servidor de la web (`POST /api/ota`), espera a
 * que vuelva y comprueba la versión. La contraseña llega en el formulario y solo se usa
 * para esta petición: no se guarda ni se anota.
 */
export async function actualizarFirmwareEstacion(
  _previo: EstadoAccionFirmware | null,
  datos: FormData,
): Promise<EstadoAccionFirmware> {
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return { ok: false, mensaje: "Esa estación ya no está dada de alta.", marca: Date.now() };
  const archivo = datos.get("firmware");
  const clave = datos.get("clave");
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { ok: false, mensaje: "Elige el archivo .bin del firmware.", marca: Date.now() };
  }
  if (archivo.size > TAMANO_MAXIMO_FIRMWARE) {
    return {
      ok: false,
      mensaje: `El archivo es demasiado grande para la estación (como mucho ${TAMANO_MAXIMO_FIRMWARE.toLocaleString("es-ES")} bytes). No se ha enviado nada.`,
      marca: Date.now(),
    };
  }
  try {
    const resultado = await actualizarFirmware(
      estacion,
      { nombre: archivo.name || "firmware.bin", bytes: new Uint8Array(await archivo.arrayBuffer()) },
      typeof clave === "string" ? clave : "",
      { recolector: recolector() },
    );
    if (resultado.enviado) {
      // Sondeo inmediato: el panel enseña ya la versión nueva, sin esperar al siguiente.
      const alDia = buscarEstacion(estacion.id);
      if (alDia) await recolector().sondearEstacion(alDia).catch(() => {});
    }
    revalidarPaneles();
    return { ok: resultado.ok, mensaje: resultado.mensaje, marca: Date.now() };
  } catch (e) {
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al actualizar el firmware de ${estacion.nombre}: ${(e as Error).message}`);
    return { ok: false, mensaje: "No se ha podido actualizar el firmware por un error de la web.", marca: Date.now() };
  }
}
