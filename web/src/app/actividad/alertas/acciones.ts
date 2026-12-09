"use server";

// Acciones del centro de alertas (/actividad/alertas, src/lib/centro-alertas.ts): marcar
// vista, posponer, reanudar y, en las de mantenimiento, apuntarlo. Son formularios: funcionan
// sin JavaScript. Ninguna habla con la placa ni resuelve una alerta a mano: eso lo decide el
// motor cuando la condición desaparece (o el propio mantenimiento al apuntarse).

import { revalidatePath } from "next/cache";
import { motorAlertas } from "@/lib/alertas";
import { ponerAviso } from "@/lib/aviso-servidor";
import { marcarAlertaVista, marcarTodasVistas, plazoPosponer, posponerAlerta, reanudarAlerta } from "@/lib/centro-alertas";
import { ahoraSegundos } from "@/lib/cultivos";
import { buscarEstacion } from "@/lib/estaciones";
import { formatearFecha } from "@/lib/fechas";
import { definicionDe, esTipoMantenimiento, registrarMantenimiento } from "@/lib/mantenimiento";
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
    await ponerAviso({ texto: "No se ha pospuesto: esa alerta ya está resuelta.", error: true });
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
 * resuelve la alerta y da por hecha su tarea si la había (`registrarMantenimiento`).
 */
export async function apuntarMantenimiento(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacionId = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(estacionId) ? buscarEstacion(estacionId) : null;
  const tipo = datos.get("tipo");
  if (!estacion || !esTipoMantenimiento(tipo)) return;
  if (registrarMantenimiento(estacion.id, tipo, "") !== null) {
    await ponerAviso({ texto: `Apuntado en ${estacion.nombre}: ${definicionDe(tipo).accion}, hoy.` });
  }
  revalidar();
}
