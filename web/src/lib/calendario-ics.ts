// La respuesta de `GET /api/v1/calendario.ics` (src/app/api/v1/calendario.ics/route.ts),
// aparte de la ruta para probarla sin Next. Sirve del día 90 antes de hoy al 366 después.

import type { DatabaseSync } from "node:sqlite";
import { MENSAJES_CALENDARIO, accesoCalendario, respuestaNoAutorizado } from "./api-v1-acceso";
import { eventosCalendario, leerPeticionCalendario, type OpcionesCalendario } from "./calendario";
import { calendarioIcal } from "./ical";
import { sumarDias, inicioDelDia } from "./tareas";
import { zonaHoraria } from "./zona-horaria";
import { listarZonas } from "./zonas";
import { RUTA_BASE } from "./ruta-base";

/** Días hacia atrás y hacia delante que lleva el archivo. */
export const DIAS_ICAL = { antes: 90, despues: 366 } as const;

export function respuestaCalendarioIcal(
  peticion: Request,
  opciones: { db?: DatabaseSync; ahora_s?: number; zona?: string; entorno?: Record<string, string | undefined>; mantenimiento?: OpcionesCalendario["mantenimiento"] } = {},
): Response {
  const url = new URL(peticion.url);
  const acceso = accesoCalendario(peticion.headers, url.searchParams, opciones.entorno ?? process.env);
  if (acceso !== "token") return respuestaNoAutorizado(MENSAJES_CALENDARIO[acceso]);
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = opciones.ahora_s ?? Math.floor(Date.now() / 1000);
  const p = leerPeticionCalendario(Object.fromEntries([...new Set(url.searchParams.keys())].map((k) => [k, url.searchParams.getAll(k)])), zona, ahora_s, listarZonas(opciones.db));
  const hoy = inicioDelDia(ahora_s, zona);
  const eventos = eventosCalendario(sumarDias(hoy, -DIAS_ICAL.antes, zona), sumarDias(hoy, DIAS_ICAL.despues, zona), {
    zona,
    ahora_s,
    filtro: p.filtro,
    db: opciones.db,
    mantenimiento: opciones.mantenimiento,
  });
  return new Response(calendarioIcal(eventos, { zona, ahora_s, origen: url.origin + RUTA_BASE }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="setops.ics"',
      "Cache-Control": "no-store",
    },
  });
}
