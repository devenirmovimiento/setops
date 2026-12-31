"use server";

// Acciones de las tareas: apuntar una, editarla, marcarla hecha (y crear la siguiente si se repite; si
// es de un aviso de mantenimiento, también apuntando el mantenimiento),
// reabrirla (también con el «Deshacer» del aviso que sale al marcarla hecha), posponerla y borrarla (va a la papelera y se puede deshacer). Las de un botón no
// devuelven nada: la lista se repinta.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { leerFecha } from "@/lib/cultivos";
import { registrarConRelleno } from "@/lib/mantenimiento";
import { exigirSesion } from "@/lib/sesion-servidor";
import {
  TareaInvalida,
  buscarTarea,
  completarTarea,
  crearTarea,
  deshacerTareaHecha,
  editarTarea,
  eliminarTarea,
  esTipoTarea,
  posponerTarea,
  reabrirTarea,
  textoVence,
  type EdicionTarea,
  type TareaConNombres,
} from "@/lib/tareas";
import { rutaDeVuelta } from "@/lib/vistas-claves";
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

/** Los campos del formulario de una tarea, o el mensaje de lo que no vale. */
function leerFormulario(datos: FormData, zona: string): EdicionTarea | string {
  const tipo = texto(datos, "tipo");
  if (!esTipoTarea(tipo)) return "Elige el tipo de tarea.";
  const fecha = texto(datos, "vence").trim();
  const vence = fecha === "" ? null : leerFecha(fecha, zona);
  if (vence !== null && Number.isNaN(vence)) return "La fecha no es válida.";
  const cultivo_id = enteroOpcional(datos, "cultivo");
  const estacion_id = enteroOpcional(datos, "estacion");
  const repetir_dias = enteroOpcional(datos, "repetir_dias");
  if ([cultivo_id, estacion_id].some((n) => Number.isNaN(n))) return "El cultivo o la estación no valen.";
  if (Number.isNaN(repetir_dias)) return "Se puede repetir cada 1 a 365 días.";
  return { tipo, titulo: texto(datos, "titulo"), detalle: texto(datos, "detalle"), cultivo_id, estacion_id, vence, repetir_dias };
}

export async function crear(_previo: EstadoTarea | null, datos: FormData): Promise<EstadoTarea> {
  await exigirSesion();
  const mal = (mensaje: string): EstadoTarea => ({ ok: false, mensaje, marca: Date.now() });
  try {
    const zona = zonaHoraria();
    const leida = leerFormulario(datos, zona);
    if (typeof leida === "string") return mal(leida);
    const ahora = Math.floor(Date.now() / 1000);
    const tarea = crearTarea(leida, zona, ahora);
    revalidatePath("/", "layout");
    return { ok: true, mensaje: `Apuntada: «${tarea.titulo}» (${textoVence(tarea, ahora, zona)}).`, marca: Date.now() };
  } catch (e) {
    if (e instanceof TareaInvalida) return mal(e.message);
    console.error(e);
    return mal("No se pudo apuntar la tarea.");
  }
}

/**
 * Guarda los cambios de una tarea pendiente (el formulario de la tarea en modo edición, en el
 * panel derecho). Si viene `volver` (la página sin el panel), vuelve a ella con el aviso de
 * «Tarea guardada.»; si no, responde como al apuntarla.
 */
export async function editar(_previo: EstadoTarea | null, datos: FormData): Promise<EstadoTarea> {
  await exigirSesion();
  const mal = (mensaje: string): EstadoTarea => ({ ok: false, mensaje, marca: Date.now() });
  let tarea: TareaConNombres | null;
  try {
    const zona = zonaHoraria();
    const leida = leerFormulario(datos, zona);
    if (typeof leida === "string") return mal(leida);
    if (!Number.isInteger(id(datos))) return mal("Esa tarea no existe.");
    tarea = editarTarea(id(datos), leida, zona);
  } catch (e) {
    if (e instanceof TareaInvalida) return mal(e.message);
    console.error(e);
    return mal("No se pudo guardar la tarea.");
  }
  if (!tarea) return mal("Esa tarea ya no se puede editar: está hecha o en la papelera.");
  revalidatePath("/", "layout");
  const volver = texto(datos, "volver");
  if (volver) {
    await ponerAviso({ texto: "Tarea guardada." });
    redirect(rutaDeVuelta(volver));
  }
  return { ok: true, mensaje: `Guardada: «${tarea.titulo}».`, marca: Date.now() };
}

function id(datos: FormData): number {
  const v = texto(datos, "id");
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

/** El aviso de una tarea recién hecha, con «Deshacer». */
async function avisarHecha(hecho: NonNullable<ReturnType<typeof completarTarea>>): Promise<void> {
  await ponerAviso({
    texto: `Hecha: «${hecho.hecha.titulo}».`,
    deshacer: { tipo: "tarea_hecha", id: hecho.hecha.id, siguiente: hecho.siguiente?.id ?? null },
  });
}

/** Marca hecha una tarea; el aviso que sale ofrece «Deshacer» (`deshacerHecha`). */
export async function completar(datos: FormData): Promise<void> {
  await exigirSesion();
  const hecho = Number.isInteger(id(datos)) ? completarTarea(id(datos), zonaHoraria()) : null;
  if (hecho) await avisarHecha(hecho);
  revalidatePath("/", "layout");
}

/**
 * «Deshacer» del aviso de una tarea hecha: la reabre y quita la siguiente que se creó al
 * completarla si se repite, salvo que alguien la haya cambiado (entonces se queda, y se dice).
 */
export async function deshacerHecha(datos: FormData): Promise<void> {
  await exigirSesion();
  const siguiente = texto(datos, "siguiente");
  const r = Number.isInteger(id(datos))
    ? deshacerTareaHecha(id(datos), /^\d+$/.test(siguiente) ? Number(siguiente) : null, zonaHoraria())
    : null;
  if (!r?.reabierta) {
    await ponerAviso({ texto: "No se ha reabierto: esa tarea ya no está hecha.", error: true });
  } else if (r.siguiente === "quitada") {
    await ponerAviso({ texto: `Reabierta: «${r.reabierta.titulo}». Se ha quitado la siguiente repetición.` });
  } else if (r.siguiente === "tocada") {
    await ponerAviso({ texto: `Reabierta: «${r.reabierta.titulo}». La siguiente repetición ya se había cambiado y se queda: bórrala si sobra.` });
  } else {
    await ponerAviso({ texto: `Reabierta: «${r.reabierta.titulo}».` });
  }
  revalidatePath("/", "layout");
}

/**
 * Marca hecha la tarea de un aviso de mantenimiento y apunta también el mantenimiento en su
 * estación (como «Hecho hoy»: resuelve la alerta y el uso vuelve a contar desde ahora). El botón
 * «…y rellenado» de la limpieza del depósito (`con_relleno`) apunta también el relleno.
 */
export async function completarConMantenimiento(datos: FormData): Promise<void> {
  await exigirSesion();
  const tarea = Number.isInteger(id(datos)) ? buscarTarea(id(datos)) : null;
  if (tarea && tarea.hecha_en === null) {
    if (tarea.mantenimiento !== null && tarea.estacion_id !== null) {
      // Apuntarlo ya deja hecha la tarea del aviso. Sin «Deshacer»: reabrirla no quitaría el
      // mantenimiento apuntado.
      const apuntado = registrarConRelleno(tarea.estacion_id, tarea.mantenimiento, "Desde su tarea.", datos.get("con_relleno") === "1");
      completarTarea(tarea.id, zonaHoraria());
      await ponerAviso({ texto: `Hecha: «${tarea.titulo}». ${apuntado?.relleno ? "Mantenimiento y relleno apuntados" : "Mantenimiento apuntado"}.` });
    } else {
      const hecho = completarTarea(tarea.id, zonaHoraria());
      if (hecho) await avisarHecha(hecho);
    }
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
    await ponerAviso({ texto: `No se ha pospuesto: ${e.message}`, error: true });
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
