"use server";

// Acciones del centro de alertas (/actividad/alertas, src/lib/centro-alertas.ts): marcar
// vista, posponer, reanudar, en las de mantenimiento, apuntarlo, y dejar de avisar de una
// regla en una caja (src/lib/alertas-calladas.ts). Son formularios: funcionan
// sin JavaScript. Ninguna habla con la placa ni resuelve una alerta a mano: eso lo decide el
// motor cuando la condición desaparece (o el propio mantenimiento al apuntarse).

import { revalidatePath } from "next/cache";
import { motorAlertas, type Alerta } from "@/lib/alertas";
import { callarRegla, nombreReglaCallada, volverAAvisar } from "@/lib/alertas-calladas";
import { ponerAviso } from "@/lib/aviso-servidor";
import { marcarAlertaVista, marcarTodasVistas, marcarVistasDeCaja, plazoPosponer, posponerAlerta, reanudarAlerta } from "@/lib/centro-alertas";
import { ahoraSegundos } from "@/lib/cultivos";
import { db } from "@/lib/db";
import { buscarEstacion } from "@/lib/estaciones";
import { formatearFecha } from "@/lib/fechas";
import { definicionDe, esTipoMantenimiento, registrarConRelleno } from "@/lib/mantenimiento";
import { exigirSesion } from "@/lib/sesion-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";

const id = (datos: FormData) => Number(datos.get("id"));

/** Las alertas salen en casi todas las páginas (insignia, panel, tarjetas): se revalida todo. */
function revalidar() {
  revalidatePath("/", "layout");
}

/** «Marcar vista» una alerta activa. */
export async function marcarVista(datos: FormData): Promise<void> {
  await exigirSesion();
  marcarAlertaVista(id(datos), ahoraSegundos());
  revalidar();
}

/** «Marcar todas vistas». */
export async function marcarVistas(): Promise<void> {
  await exigirSesion();
  marcarTodasVistas(ahoraSegundos());
  revalidar();
}

/** «Marcar vistas las de esta caja»: las que enseña su grupo (`ids`, repetido). */
export async function marcarVistasCaja(datos: FormData): Promise<void> {
  await exigirSesion();
  marcarVistasDeCaja(Number(datos.get("estacion_id")), datos.getAll("ids").map(Number), ahoraSegundos());
  revalidar();
}

/**
 * «Posponer»: `plazo` es `1h`, `manana` o `fecha` (con `fecha`, AAAA-MM-DD). `silenciar`
 * (casilla, solo en las graves) calla también sus recordatorios por el canal de aviso.
 */
export async function posponer(datos: FormData): Promise<void> {
  await exigirSesion();
  const ahora_s = ahoraSegundos();
  const zona = zonaHoraria();
  const plazo = plazoPosponer(datos.get("plazo"), datos.get("fecha"), ahora_s, zona);
  if (!plazo.ok) {
    await ponerAviso({ texto: `No se ha pospuesto: ${plazo.mensaje}`, error: true });
    revalidar();
    return;
  }
  const alerta = posponerAlerta(id(datos), plazo.hasta, { silenciar: datos.get("silenciar") === "1", ahora_s });
  if (!alerta) {
    await ponerAviso({ texto: "No se ha pospuesto: esa alerta ya está resuelta o no se puede posponer.", error: true });
  } else {
    const canal =
      alerta.gravedad === "grave" && alerta.silenciada !== 1 && motorAlertas().canales().length > 0
        ? " Es grave: se sigue recordando por el canal de aviso."
        : "";
    await ponerAviso({ texto: `Pospuesta hasta el ${formatearFecha(plazo.hasta, "diaSemanaHora", zona)}.${canal}` });
  }
  revalidar();
}

/** «Reanudar»: quita la posposición; la alerta vuelve a contar ya. */
export async function reanudar(datos: FormData): Promise<void> {
  await exigirSesion();
  reanudarAlerta(id(datos));
  revalidar();
}

/**
 * «Apuntarlo» de una alerta de mantenimiento: apunta el mantenimiento como hecho ahora, lo que
 * resuelve la alerta y da por hecha su tarea si la había (`registrarMantenimiento`). El botón
 * «…y rellenado» de la limpieza del depósito (`con_relleno`) apunta también el relleno.
 */
export async function apuntarMantenimiento(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacionId = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(estacionId) ? buscarEstacion(estacionId) : null;
  const tipo = datos.get("tipo");
  if (!estacion || !esTipoMantenimiento(tipo)) return;
  const hecho = registrarConRelleno(estacion.id, tipo, "", datos.get("con_relleno") === "1");
  if (hecho !== null) {
    await ponerAviso({ texto: `Apuntado en ${estacion.nombre}: ${definicionDe(tipo).accion}${hecho.relleno ? " y rellenarlo" : ""}, hoy.` });
  }
  revalidar();
}

/**
 * «No avisar más de esto en caja1»: calla en la caja de esa alerta su regla. El formulario solo
 * lleva el `id` de la alerta: la caja y la regla salen de la base, y una regla grave (o que no
 * se calla por caja) se rechaza en `callarRegla`. La alerta no se resuelve aquí: lo hace el
 * motor en su siguiente vuelta.
 */
export async function noAvisarMas(datos: FormData): Promise<void> {
  await exigirSesion();
  const alertaId = id(datos);
  const alerta = Number.isInteger(alertaId)
    ? (db().prepare("SELECT * FROM alertas WHERE id = ?").get(alertaId) as unknown as Alerta | undefined)
    : undefined;
  const estacion = alerta ? buscarEstacion(alerta.estacion_id) : null;
  if (!alerta || !estacion) {
    await ponerAviso({ texto: "No se ha cambiado nada: esa alerta ya no existe.", error: true });
    revalidar();
    return;
  }
  const resultado = callarRegla(estacion.id, alerta.regla, { nota: `${alerta.titulo}: ${alerta.mensaje}`, ahora_s: ahoraSegundos() });
  if (!resultado.ok) {
    await ponerAviso({ texto: `No se ha cambiado nada: ${resultado.mensaje}`, error: true });
  } else {
    await ponerAviso({
      texto: `${estacion.nombre} ya no avisa de «${nombreReglaCallada(alerta.regla)}». Se vuelve a activar en su «Configuración».`,
    });
  }
  revalidar();
}

/** «Volver a avisar» (en «Configuración» de la estación): la regla se evalúa otra vez en esa caja. */
export async function volverAvisar(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacionId = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(estacionId) ? buscarEstacion(estacionId) : null;
  const regla = datos.get("regla");
  if (estacion && typeof regla === "string" && volverAAvisar(estacion.id, regla)) {
    await ponerAviso({ texto: `${estacion.nombre} vuelve a avisar de «${nombreReglaCallada(regla)}»: su espera empieza de cero.` });
  }
  revalidar();
}
