"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { exigirSesion, rechazarEnDemo } from "@/lib/sesion-servidor";
import { motorAlertas } from "@/lib/alertas";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { DireccionInvalida } from "@/lib/api-estacion/direccion";
import { buscarEnLaRed } from "@/lib/descubrimiento";
import { COOKIE_AL_ABRIR, DURACION_AL_ABRIR_S, leerAlAbrir } from "@/lib/aplicacion";
import { COOKIE_ATAJOS } from "@/lib/atajos";
import { COOKIE_BARRA, leerBarra } from "@/lib/navegacion";
import { COOKIE_TEMA, DURACION_TEMA_S, TEMAS, type Tema } from "@/lib/tema";
import { COOKIE_DENSIDAD, DENSIDADES, DURACION_DENSIDAD_S, type Densidad } from "@/lib/densidad";
import { CONFIRMACION_QUITAR, buscarEstacion, darDeAltaPorDireccion, eliminarEstacion } from "@/lib/estaciones";
import { guardarHoraResumen, textoHora } from "@/lib/resumen-tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface EstadoFormulario {
  ok: boolean;
  mensaje: string;
}

/** Tras un alta o una búsqueda: la portada (tarjetas), Sistema (recuento) y Cultivos (estaciones libres). */
function revalidarAltas(): void {
  revalidatePath("/");
  revalidatePath("/sistema");
  revalidatePath("/cultivos");
}

export async function darDeAlta(_previo: EstadoFormulario | null, datos: FormData): Promise<EstadoFormulario> {
  await exigirSesion();
  const direccion = String(datos.get("direccion") ?? "");
  try {
    const { estacion, nueva } = await darDeAltaPorDireccion(direccion, "manual");
    revalidarAltas();
    return {
      ok: true,
      mensaje: nueva
        ? `Estación «${estacion.nombre}» dada de alta.`
        : `«${estacion.nombre}» ya estaba dada de alta; se ha actualizado su dirección.`,
    };
  } catch (e) {
    if (e instanceof DireccionInvalida || e instanceof ErrorEstacion) return { ok: false, mensaje: e.message };
    console.error(e);
    return { ok: false, mensaje: "No se pudo dar de alta la estación." };
  }
}

export async function buscar(): Promise<EstadoFormulario> {
  await exigirSesion();
  try {
    const resultados = await buscarEnLaRed(3000);
    revalidarAltas();
    if (resultados.length === 0) {
      return { ok: true, mensaje: "No se ha encontrado ninguna estación que se anuncie por mDNS." };
    }
    const partes = resultados.map((r) =>
      r.ok
        ? `${r.nombre} (${r.direccion})${r.nueva ? ": nueva" : ": ya estaba"}`
        : `${r.nombre} (${r.direccion}): no responde, ${r.error}`,
    );
    return { ok: resultados.every((r) => r.ok), mensaje: `Encontradas: ${partes.join("; ")}.` };
  } catch (e) {
    return { ok: false, mensaje: (e as Error).message };
  }
}

/** Manda una notificación de prueba por cada canal de alertas configurado. */
export async function probarNotificacion(): Promise<EstadoFormulario> {
  await exigirSesion();
  const resultados = await motorAlertas().probar();
  if (resultados.length === 0) {
    return { ok: false, mensaje: "No hay ningún canal de notificación configurado." };
  }
  const partes = resultados.map((r) => (r.ok ? `${r.canal}: enviada` : `${r.canal}: ha fallado, ${r.error}`));
  return { ok: resultados.every((r) => r.ok), mensaje: `Notificación de prueba: ${partes.join("; ")}.` };
}

/**
 * Resumen diario de tareas por los canales de alerta (src/lib/resumen-tareas.ts): la hora
 * (`0`–`23`) o vacío para apagarlo.
 */
export async function guardarResumenTareas(_previo: EstadoFormulario | null, datos: FormData): Promise<EstadoFormulario> {
  await exigirSesion();
  const valor = String(datos.get("hora") ?? "").trim();
  const hora = valor === "" ? null : /^\d{1,2}$/.test(valor) && Number(valor) <= 23 ? Number(valor) : NaN;
  if (Number.isNaN(hora)) return { ok: false, mensaje: "Elige una hora de la lista." };
  guardarHoraResumen(hora, zonaHoraria());
  revalidatePath("/sistema");
  return {
    ok: true,
    mensaje:
      hora === null
        ? "Guardado: sin resumen diario de tareas."
        : `Guardado: el resumen de tareas saldrá cada día a las ${textoHora(hora)}, si hay alguna vencida o para hoy.`,
  };
}

/**
 * Quita una estación con todo su histórico (lecturas, horas, eventos, alertas y cultivos
 * caen con ella por ON DELETE CASCADE). Solo actúa si el formulario trae el campo
 * `confirmar`, que pone la página `/estaciones/<id>/quitar` tras explicar lo que se borra:
 * sin él no hace nada. Tras borrar vuelve a la portada.
 */
export async function eliminar(datos: FormData): Promise<void> {
  await exigirSesion();
  if (datos.get("confirmar") !== CONFIRMACION_QUITAR) return;
  const id = Number(datos.get("id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (estacion && eliminarEstacion(id)) {
    // Sus eventos se borran con ella (ON DELETE CASCADE): la baja queda en el registro del servidor.
    console.info(`[setops] Estación «${estacion.nombre}» (${estacion.mac}) quitada, con su histórico y sus eventos.`);
  }
  revalidarAltas();
  redirect("/");
}

/**
 * Guarda el tema elegido en la cabecera (src/lib/tema.ts). No exige sesión: es solo una
 * preferencia de presentación y tiene que funcionar también en /entrar. Un valor que no
 * sea uno de los tres no cambia nada; «auto» borra la cookie y deja mandar al sistema.
 */
export async function cambiarTema(datos: FormData): Promise<void> {
  // Ni siquiera una cookie de presentación en la demo: ningún POST escribe (src/lib/demo.ts).
  rechazarEnDemo();
  const valor = datos.get("tema");
  if (typeof valor !== "string" || !TEMAS.includes(valor as Tema)) return;
  const almacen = await cookies();
  if (valor === "auto") {
    almacen.delete(COOKIE_TEMA);
  } else {
    almacen.set(COOKIE_TEMA, valor, { path: "/", sameSite: "lax", maxAge: DURACION_TEMA_S, httpOnly: true });
  }
  revalidatePath("/", "layout");
}

/**
 * Guarda la densidad elegida junto al tema (src/lib/densidad.ts), con las mismas reglas que
 * el tema: sin sesión (es una preferencia de presentación de este dispositivo) y nada en la
 * demo. «Cómoda», la de fábrica, borra la cookie.
 */
export async function cambiarDensidad(datos: FormData): Promise<void> {
  // Ni siquiera una cookie de presentación en la demo: ningún POST escribe (src/lib/demo.ts).
  rechazarEnDemo();
  const valor = datos.get("densidad");
  if (typeof valor !== "string" || !DENSIDADES.includes(valor as Densidad)) return;
  const almacen = await cookies();
  if (valor === "comoda") {
    almacen.delete(COOKIE_DENSIDAD);
  } else {
    almacen.set(COOKIE_DENSIDAD, valor, { path: "/", sameSite: "lax", maxAge: DURACION_DENSIDAD_S, httpOnly: true });
  }
  revalidatePath("/", "layout");
}

/**
 * Pliega o despliega la barra lateral (src/lib/navegacion.ts), con las mismas opciones que
 * la cookie del tema. No exige sesión: es solo una preferencia de presentación.
 */
export async function cambiarBarra(datos: FormData): Promise<void> {
  // Ni siquiera una cookie de presentación en la demo: ningún POST escribe (src/lib/demo.ts).
  rechazarEnDemo();
  const valor = datos.get("barra");
  if (valor !== "abierta" && valor !== "plegada") return;
  const almacen = await cookies();
  if (leerBarra(valor) === "abierta") {
    almacen.delete(COOKIE_BARRA);
  } else {
    almacen.set(COOKIE_BARRA, valor, { path: "/", sameSite: "lax", maxAge: DURACION_TEMA_S, httpOnly: true });
  }
  revalidatePath("/", "layout");
}

/**
 * Enciende o apaga los atajos de teclado en este dispositivo (src/lib/atajos.ts), desde
 * /sistema. Como el tema: una cookie de preferencia, sin sesión. Encendidos es lo de serie:
 * entonces no queda cookie.
 */
export async function cambiarAtajos(datos: FormData): Promise<void> {
  // Ni siquiera una cookie de presentación en la demo: ningún POST escribe (src/lib/demo.ts).
  rechazarEnDemo();
  const valor = datos.get("atajos");
  if (valor !== "si" && valor !== "no") return;
  const almacen = await cookies();
  if (valor === "si") {
    almacen.delete(COOKIE_ATAJOS);
  } else {
    almacen.set(COOKIE_ATAJOS, "no", { path: "/", sameSite: "lax", maxAge: DURACION_TEMA_S, httpOnly: true });
  }
  revalidatePath("/", "layout");
}

/**
 * Qué abre el icono de la web instalada en este dispositivo (src/lib/aplicacion.ts): el panel,
 * el de fábrica, borra la cookie. Pide sesión: es un ajuste de la web, no de presentación.
 */
export async function cambiarAlAbrir(datos: FormData): Promise<void> {
  await exigirSesion();
  const valor = datos.get("al_abrir");
  if (valor !== "panel" && valor !== "rapido") return;
  const almacen = await cookies();
  if (leerAlAbrir(valor) === "panel") {
    almacen.delete(COOKIE_AL_ABRIR);
  } else {
    almacen.set(COOKIE_AL_ABRIR, valor, { path: "/", sameSite: "lax", maxAge: DURACION_AL_ABRIR_S, httpOnly: true });
  }
  revalidatePath("/sistema");
}
