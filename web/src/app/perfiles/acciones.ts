"use server";

// Acciones de la página «Perfiles»: crear un perfil propio desde cero o a partir de otro
// (duplicar), cambiar uno propio por su id (también el nombre) y borrarlo si nada lo usa. La
// validación vive en src/lib/perfiles.ts y dónde se usa cada uno en src/lib/perfiles-usos.ts; si
// algo falla, lo escrito vuelve al formulario para no perderlo. Los predefinidos no se cambian:
// aquí solo llegan ids de propios.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { leerPerfilDeFormulario, mensajeDeDetalle } from "@/lib/consignas-formulario";
import { PerfilInvalido, actualizarPerfil, crearPerfil, type Perfil } from "@/lib/perfiles";
import { borrarPerfilSinUso, usosDePerfil } from "@/lib/perfiles-usos";
import { exigirSesion } from "@/lib/sesion-servidor";
import { anclaPerfil } from "./ancla";

/** Lo que se escribió en el formulario, tal cual: campo → texto. */
export type ValoresPerfil = Record<string, string>;

export interface ErrorPerfil {
  /** Ruta del campo (`humedad.banda_pct`, `noche.dia_desde`…), su grupo o vacío si es general. */
  campo: string;
  mensaje: string;
}

export interface EstadoPerfil {
  ok: boolean;
  mensaje: string;
  errores: ErrorPerfil[];
  /** Cambia en cada respuesta, para que el formulario se vuelva a pintar con lo escrito. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresPerfil;
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

/** Todo lo escrito, para devolverlo al formulario tras un error. */
function escrito(datos: FormData): ValoresPerfil {
  const valores: ValoresPerfil = {};
  for (const [clave, valor] of datos.entries()) {
    if (typeof valor === "string" && !clave.startsWith("$")) valores[clave] = valor;
  }
  return valores;
}

/** Lo que se dice al guardar un perfil que tiene en su fase actual algún cultivo en curso. */
function avisoDeUso(perfil: Perfil): string {
  const ahora = usosDePerfil(perfil.id).cultivos.filter((c) => c.ahora);
  if (ahora.length === 0) return "";
  const quien = ahora.length === 1 ? `la caja de «${ahora[0].nombre}»` : `las cajas de ${ahora.length} cultivos`;
  return ` ${quien[0].toUpperCase()}${quien.slice(1)} lo recibe en su siguiente cambio de fase o de día a noche.`;
}

/**
 * Crea un perfil propio (sin `id`) o cambia el propio `id`. Si sale bien, vuelve a la lista con
 * el perfil a la vista y un aviso; si no, devuelve lo escrito con los errores.
 */
export async function guardarPerfilDePagina(_previo: EstadoPerfil | null, datos: FormData): Promise<EstadoPerfil> {
  await exigirSesion();
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  const valores = escrito(datos);
  const fallo = (mensaje: string, errores: ErrorPerfil[] = []): EstadoPerfil => ({ ok: false, mensaje, errores, marca: Date.now(), valores });
  if (idEscrito !== "" && id === null) return fallo("Los perfiles predefinidos no se cambian: duplícalo y cambia la copia.");

  const leido = leerPerfilDeFormulario(datos);
  const comoErrores = (detalles: { campo: string; motivo: string }[]) =>
    detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalle(d) }));
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; el perfil no se ha guardado.", comoErrores(leido.errores));

  let perfil: Perfil;
  try {
    const entrada = { nombre: texto(datos, "nombre"), descripcion: texto(datos, "descripcion"), consignas: leido.consignas, noche: leido.noche };
    perfil = id === null ? crearPerfil(entrada) : actualizarPerfil(id, entrada);
  } catch (e) {
    if (e instanceof PerfilInvalido) return fallo(e.message, comoErrores(e.detalles));
    console.error(e);
    return fallo("No se ha podido guardar el perfil.");
  }
  await ponerAviso({
    texto: (id === null ? `Perfil «${perfil.nombre}» creado.` : `Perfil «${perfil.nombre}» guardado.`) + (id === null ? "" : avisoDeUso(perfil)),
  });
  revalidatePath("/perfiles");
  revalidatePath("/recetas");
  revalidatePath("/estaciones/[id]", "page");
  redirect(`/perfiles#${anclaPerfil(perfil.id)}`);
}

/** Borra un perfil propio si no lo usa ninguna receta ni ningún cultivo en curso. */
export async function borrarPerfilDePagina(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = texto(datos, "id");
  if (/^\d+$/.test(id)) {
    try {
      const nombre = borrarPerfilSinUso(Number(id));
      await ponerAviso({ texto: `Perfil «${nombre}» borrado.` });
    } catch (e) {
      if (!(e instanceof PerfilInvalido)) throw e;
      await ponerAviso({ texto: e.message, error: true });
    }
  }
  revalidatePath("/perfiles");
  revalidatePath("/estaciones/[id]", "page");
}
