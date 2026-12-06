"use server";

// Acciones de las tareas: apuntar una, marcarla hecha (y crear la siguiente si se repite; si
// es de un aviso de mantenimiento, también apuntando el mantenimiento),
// reabrirla, posponerla y borrarla (va a la papelera y se puede deshacer). Las de un botón no
// devuelven nada: la lista se repinta.

import { revalidatePath } from "next/cache";
import { ponerAviso } from "@/lib/aviso-servidor";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { leerFecha } from "@/lib/cultivos";
import { registrarMantenimiento } from "@/lib/mantenimiento";
import { exigirSesion } from "@/lib/sesion-servidor";
import {
  TareaInvalida,
  buscarTarea,
  completarTarea,
  crearTarea,
  eliminarTarea,
  esTipoTarea,
  posponerTarea,
  reabrirTarea,
  textoVence,
} from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface EstadoTarea {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
}

const texto = (datos: FormData, campo: string): string => {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
};

/** Un entero positivo, `null` si el campo viene vacío y `NaN` si no vale. */
function enteroOpcional(datos: FormData, campo: string): number | null {
  const v = texto(datos, campo).trim();
  if (v === "") return null;
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

export async function crear(_previo: EstadoTarea | null, datos: FormData): Promise<EstadoTarea> {
  await exigirSesion();
  const mal = (mensaje: string): EstadoTarea => ({ ok: false, mensaje, marca: Date.now() });
  try {
    const zona = zonaHoraria();
    const tipo = texto(datos, "tipo");
    if (!esTipoTarea(tipo)) return mal("Elige el tipo de tarea.");
    const fecha = texto(datos, "vence").trim();
    const vence = fecha === "" ? null : leerFecha(fecha, zona);
    if (vence !== null && Number.isNaN(vence)) return mal("La fecha no es válida.");
    const cultivo_id = enteroOpcional(datos, "cultivo");
    const estacion_id = enteroOpcional(datos, "estacion");
    const repetir_dias = enteroOpcional(datos, "repetir_dias");
    if ([cultivo_id, estacion_id].some((n) => Number.isNaN(n))) return mal("El cultivo o la estación no valen.");
    if (Number.isNaN(repetir_dias)) return mal("Se puede repetir cada 1 a 365 días.");
    const ahora = Math.floor(Date.now() / 1000);
    const tarea = crearTarea(
      { tipo, titulo: texto(datos, "titulo"), detalle: texto(datos, "detalle"), cultivo_id, estacion_id, vence, repetir_dias },
      zona,
      ahora,
    );
    revalidatePath("/", "layout");
    return { ok: true, mensaje: `Apuntada: «${tarea.titulo}» (${textoVence(tarea, ahora, zona)}).`, marca: Date.now() };
  } catch (e) {
    if (e instanceof TareaInvalida) return mal(e.message);
    console.error(e);
    return mal("No se pudo apuntar la tarea.");
  }
}

function id(datos: FormData): number {
  const v = texto(datos, "id");
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

export async function completar(datos: FormData): Promise<void> {
  await exigirSesion();
  if (Number.isInteger(id(datos))) completarTarea(id(datos), zonaHoraria());
  revalidatePath("/", "layout");
}

/**
 * Marca hecha la tarea de un aviso de mantenimiento y apunta también el mantenimiento en su
 * estación (como «Hecho hoy»: resuelve la alerta y el uso vuelve a contar desde ahora).
 */
export async function completarConMantenimiento(datos: FormData): Promise<void> {
  await exigirSesion();
  const tarea = Number.isInteger(id(datos)) ? buscarTarea(id(datos)) : null;
  if (tarea && tarea.hecha_en === null) {
    if (tarea.mantenimiento !== null && tarea.estacion_id !== null) {
      // Apuntarlo ya deja hecha la tarea del aviso.
      registrarMantenimiento(tarea.estacion_id, tarea.mantenimiento, "Desde su tarea.");
    }
    completarTarea(tarea.id, zonaHoraria());
  }
  revalidatePath("/", "layout");
}

export async function reabrir(datos: FormData): Promise<void> {
  await exigirSesion();
  if (Number.isInteger(id(datos))) reabrirTarea(id(datos));
  revalidatePath("/", "layout");
}

export async function posponer(datos: FormData): Promise<void> {
  await exigirSesion();
  const dias = Number(texto(datos, "dias"));
  try {
    if (Number.isInteger(id(datos))) posponerTarea(id(datos), dias, zonaHoraria());
  } catch (e) {
    if (!(e instanceof TareaInvalida)) throw e;
  }
  revalidatePath("/", "layout");
}

/** Manda la tarea a la papelera, sin preguntar: el aviso que sale ofrece deshacerlo. */
export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  if (Number.isInteger(id(datos)) && eliminarTarea(id(datos))) {
    await ponerAviso({ texto: TEXTOS_AVISO.tarea.borrado, deshacer: { tipo: "tarea", id: id(datos) } });
  }
  revalidatePath("/", "layout");
}
