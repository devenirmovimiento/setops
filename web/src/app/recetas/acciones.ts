"use server";

// Acciones de las recetas propias: alta, edición y borrado. La validación vive en
// src/lib/recetas.ts; si falla, lo escrito vuelve al formulario para no perderlo.

import { revalidatePath } from "next/cache";
import {
  MAXIMO_FASES,
  MAXIMO_TAREAS_FASE,
  RecetaInvalida,
  buscarReceta,
  eliminarReceta,
  esLineal,
  guardarReceta,
  type DatosReceta,
} from "@/lib/recetas";
import type { TipoTarea } from "@/lib/tareas-formato";
import { exigirSesion } from "@/lib/sesion-servidor";

/** Lo que se escribió en una fila de tarea plantilla de una fase, tal cual. */
export interface TareaEscrita {
  titulo: string;
  tipo: string;
  dia: string;
  repetir: string;
}

/** Lo que se escribió en una fila de fase del formulario, tal cual. */
export interface FaseEscrita {
  nombre: string;
  perfil: string;
  dias: string;
  tareas?: TareaEscrita[];
}

export interface ValoresReceta {
  nombre: string;
  descripcion: string;
  fases: FaseEscrita[];
}

export interface EstadoReceta {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresReceta;
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

function leerValores(datos: FormData): ValoresReceta {
  const fases: FaseEscrita[] = [];
  for (let i = 0; i < MAXIMO_FASES; i++) {
    const tareas: TareaEscrita[] = [];
    for (let j = 0; j < MAXIMO_TAREAS_FASE; j++) {
      tareas.push({
        titulo: texto(datos, `fase_${i}_tarea_${j}_titulo`),
        tipo: texto(datos, `fase_${i}_tarea_${j}_tipo`),
        dia: texto(datos, `fase_${i}_tarea_${j}_dia`).trim(),
        repetir: texto(datos, `fase_${i}_tarea_${j}_repetir`).trim(),
      });
    }
    fases.push({
      nombre: texto(datos, `fase_nombre_${i}`),
      perfil: texto(datos, `fase_perfil_${i}`),
      dias: texto(datos, `fase_dias_${i}`).trim(),
      tareas,
    });
  }
  return { nombre: texto(datos, "nombre"), descripcion: texto(datos, "descripcion"), fases };
}

const entero = (v: string): number => (/^\d+$/.test(v) ? Number(v) : NaN);

/**
 * Filas escritas → fases. Las filas en blanco se saltan (las de tarea, las que no tienen
 * título); unos días que no son un entero dan `NaN`. El día de una tarea vacío es el 0.
 */
function aDatos(v: ValoresReceta): DatosReceta {
  const fases = v.fases
    .filter((f) => f.nombre.trim() || f.perfil || f.dias)
    .map((f) => ({
      nombre: f.nombre,
      perfil: f.perfil,
      dias: f.dias === "" ? null : entero(f.dias),
      tareas: (f.tareas ?? [])
        .filter((t) => t.titulo.trim())
        .map((t) => ({
          titulo: t.titulo,
          tipo: t.tipo as TipoTarea,
          dia: t.dia === "" ? 0 : entero(t.dia),
          repetir_dias: t.repetir === "" ? null : entero(t.repetir),
        })),
    }));
  return { nombre: v.nombre, descripcion: v.descripcion, fases };
}

export async function guardar(_previo: EstadoReceta | null, datos: FormData): Promise<EstadoReceta> {
  await exigirSesion();
  const valores = leerValores(datos);
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  try {
    const datosReceta = aDatos(valores);
    // El formulario aún no edita las ramas: una receta con ramas las conserva mientras no
    // cambie su número de fases (si cambia, no se sabría a qué fase lleva cada una).
    const previa = id === null ? null : buscarReceta(`propia:${id}`);
    if (previa && !esLineal(previa)) {
      if (datosReceta.fases.length !== previa.fases.length) {
        throw new RecetaInvalida(
          `«${previa.nombre}» tiene ramas: para no perderlas, este formulario no le cambia el número de fases (tiene ${previa.fases.length}).`,
        );
      }
      datosReceta.transiciones = previa.transiciones;
    }
    const receta = guardarReceta(datosReceta, id);
    revalidatePath("/recetas");
    revalidatePath("/cultivos");
    return {
      ok: true,
      mensaje: id === null ? `Receta «${receta.nombre}» guardada.` : "Cambios guardados.",
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof RecetaInvalida) return { ok: false, mensaje: e.message, marca: Date.now(), valores };
    console.error(e);
    return { ok: false, mensaje: "No se pudo guardar la receta.", marca: Date.now(), valores };
  }
}

export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = texto(datos, "id");
  if (/^\d+$/.test(id)) eliminarReceta(Number(id));
  revalidatePath("/recetas");
  revalidatePath("/cultivos");
}
