"use server";

// Acciones de la sección «Mantenimiento» del panel de una estación: apuntar que una tarea
// se ha hecho hoy y guardar lo que aguanta el depósito. No hablan con la placa: solo con la
// base de la web (src/lib/mantenimiento.ts).

import { revalidatePath } from "next/cache";
import { buscarEstacion } from "@/lib/estaciones";
import {
  definicionDe,
  esTipoMantenimiento,
  guardarDuracionDeposito,
  registrarMantenimiento,
  validarDuracionDeposito,
} from "@/lib/mantenimiento";
import { exigirSesion } from "@/lib/sesion-servidor";

export interface EstadoAccionMantenimiento {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

function respuesta(ok: boolean, mensaje: string): EstadoAccionMantenimiento {
  return { ok, mensaje, marca: Date.now() };
}

function revalidar() {
  revalidatePath("/estaciones/[id]", "page");
  revalidatePath("/");
}

/**
 * «Hecho hoy»: apunta el mantenimiento con su nota opcional, deja un evento y resuelve la
 * alerta de ese tipo si estaba activa.
 */
export async function marcarMantenimiento(
  _previo: EstadoAccionMantenimiento | null,
  datos: FormData,
): Promise<EstadoAccionMantenimiento> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const tipo = datos.get("tipo");
  if (!esTipoMantenimiento(tipo)) return respuesta(false, "Ese mantenimiento no existe.");
  try {
    const hecho = registrarMantenimiento(estacion.id, tipo, String(datos.get("nota") ?? ""));
    if (hecho === null) return respuesta(false, "Esa estación ya no está dada de alta.");
  } catch (e) {
    console.error(`[setops] No se ha podido apuntar el mantenimiento: ${(e as Error).message}`);
    return respuesta(false, "No se ha apuntado nada por un error de la web.");
  }
  revalidar();
  const accion = definicionDe(tipo).accion;
  return respuesta(true, `Apuntado: ${accion}, hoy. El uso vuelve a contar desde ahora.`);
}

/** Guarda las horas de atomizador que aguanta el depósito de esta caja (vacío = sin recordatorio). */
export async function guardarDeposito(
  _previo: EstadoAccionMantenimiento | null,
  datos: FormData,
): Promise<EstadoAccionMantenimiento> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const validado = validarDuracionDeposito(String(datos.get("deposito_horas") ?? ""));
  if (!validado.ok) return respuesta(false, `No se ha guardado: ${validado.mensaje}`);
  if (!guardarDuracionDeposito(estacion.id, validado.horas)) return respuesta(false, "Esa estación ya no está dada de alta.");
  revalidar();
  return respuesta(
    true,
    validado.horas === null
      ? "Guardado: sin recordatorio del depósito."
      : `Guardado: avisa al llegar a ${validado.horas.toLocaleString("es-ES")} h de atomizador desde el último relleno.`,
  );
}
