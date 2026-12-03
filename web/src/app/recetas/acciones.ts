"use server";

// Acciones de las recetas propias: alta, edición y borrado. La validación vive en
// src/lib/recetas.ts; si falla, lo escrito vuelve al formulario para no perderlo.

import { revalidatePath } from "next/cache";
import { MAXIMO_FASES, RecetaInvalida, eliminarReceta, guardarReceta, type DatosReceta } from "@/lib/recetas";
import { exigirSesion } from "@/lib/sesion-servidor";

/** Lo que se escribió en una fila de fase del formulario, tal cual. */
export interface FaseEscrita {
  nombre: string;
  perfil: string;
  dias: string;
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
    fases.push({
      nombre: texto(datos, `fase_nombre_${i}`),
      perfil: texto(datos, `fase_perfil_${i}`),
      dias: texto(datos, `fase_dias_${i}`).trim(),
    });
  }
  return { nombre: texto(datos, "nombre"), descripcion: texto(datos, "descripcion"), fases };
}

/** Filas escritas → fases. Las filas en blanco se saltan; unos días que no son un entero dan `NaN`. */
function aDatos(v: ValoresReceta): DatosReceta {
  const fases = v.fases
    .filter((f) => f.nombre.trim() || f.perfil || f.dias)
    .map((f) => ({
      nombre: f.nombre,
      perfil: f.perfil,
      dias: f.dias === "" ? null : /^\d+$/.test(f.dias) ? Number(f.dias) : NaN,
    }));
  return { nombre: v.nombre, descripcion: v.descripcion, fases };
}

export async function guardar(_previo: EstadoReceta | null, datos: FormData): Promise<EstadoReceta> {
  await exigirSesion();
  const valores = leerValores(datos);
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  try {
    const receta = guardarReceta(aDatos(valores), id);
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
