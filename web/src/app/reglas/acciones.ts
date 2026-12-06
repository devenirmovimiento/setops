"use server";

// Acciones de las reglas (src/lib/reglas.ts): guardar (alta o edición), probar contra el
// histórico sin guardar, pausar o reanudar, duplicar y borrar. Todas empiezan por
// exigirSesion(). Ninguna regla puede encender, apagar ni cambiar consignas: aquí tampoco.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import {
  ReglaInvalida,
  activarRegla,
  borrarRegla,
  crearRegla,
  duplicarRegla,
  editarRegla,
  ensayarRegla,
  validarRegla,
  type ResultadoEnsayo,
} from "@/lib/reglas";
import { datosDeFormulario } from "@/lib/reglas-formulario";
import { exigirSesion } from "@/lib/sesion-servidor";

export interface EstadoRegla {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Solo al probar: lo que habría pasado en los últimos días. */
  ensayo?: ResultadoEnsayo;
}

const mal = (mensaje: string): EstadoRegla => ({ ok: false, mensaje, marca: Date.now() });
const ahora = () => Math.floor(Date.now() / 1000);

function idDe(datos: FormData): number {
  const v = datos.get("id");
  return typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
}

function revalidar() {
  revalidatePath("/", "layout");
}

/** Da de alta una regla o guarda los cambios de una (con `id`) y lleva a su página. */
export async function guardar(_previo: EstadoRegla | null, datos: FormData): Promise<EstadoRegla> {
  await exigirSesion();
  const id = idDe(datos);
  let destino: number;
  try {
    const regla = Number.isNaN(id) ? crearRegla(datosDeFormulario(datos), ahora()) : editarRegla(id, datosDeFormulario(datos), ahora());
    destino = regla.id;
    await ponerAviso({ texto: Number.isNaN(id) ? `Regla «${regla.nombre}» creada.` : `Guardada: «${regla.nombre}».` });
  } catch (e) {
    if (e instanceof ReglaInvalida) return mal(e.message);
    console.error(e);
    return mal("No se pudo guardar la regla.");
  }
  revalidar();
  redirect(`/reglas/${destino}`);
}

/** ¿Se habría disparado en los últimos 7 días? Con lo que hay en el formulario, sin guardar nada. */
export async function probar(_previo: EstadoRegla | null, datos: FormData): Promise<EstadoRegla> {
  await exigirSesion();
  try {
    const v = validarRegla(datosDeFormulario(datos));
    const ensayo = ensayarRegla(v, ahora());
    const n = ensayo.disparos.length;
    return {
      ok: true,
      mensaje: n === 0 ? "En los últimos 7 días no se habría disparado." : n === 1 ? "En los últimos 7 días se habría disparado 1 vez." : `En los últimos 7 días se habría disparado ${n} veces.`,
      marca: Date.now(),
      ensayo,
    };
  } catch (e) {
    if (e instanceof ReglaInvalida) return mal(e.message);
    console.error(e);
    return mal("No se pudo probar la regla.");
  }
}

/** Pausa (`activa` = 0) o reanuda (`activa` = 1) una regla. */
export async function activar(datos: FormData): Promise<void> {
  await exigirSesion();
  const activa = datos.get("activa") === "1";
  const r = activarRegla(idDe(datos), activa, ahora());
  if (r) await ponerAviso({ texto: activa ? `«${r.nombre}» vuelve a estar activa.` : `«${r.nombre}» queda en pausa.` });
  revalidar();
}

/** Copia una regla, en pausa, y lleva a la copia. */
export async function duplicar(datos: FormData): Promise<void> {
  await exigirSesion();
  const copia = duplicarRegla(idDe(datos), ahora());
  if (!copia) return;
  await ponerAviso({ texto: `Copiada como «${copia.nombre}», en pausa: retócala y actívala.` });
  revalidar();
  redirect(`/reglas/${copia.id}`);
}

/** Borra una regla y su registro (con el modal de confirmación: no va a la papelera). */
export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  const r = borrarRegla(idDe(datos));
  if (r) await ponerAviso({ texto: `Regla «${r.nombre}» borrada.` });
  revalidar();
  redirect("/reglas");
}
