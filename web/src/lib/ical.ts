// El calendario en formato iCalendar (RFC 5545), para suscribirse desde otra aplicación
// (`GET /api/v1/calendario.ics`, docs/api-web.md). Los mismos eventos que `/calendario`
// (src/lib/calendario.ts):
//
// - Los de día entero van con `DTSTART;VALUE=DATE`, con el día de la zona de la web
//   (`SETOPS_TZ`): no se mueven de día aunque el calendario que se suscribe esté en otra
//   zona. Los que tienen hora (los cambios de fase) van en UTC (`…Z`), que es un instante
//   sin ambigüedad y no necesita un `VTIMEZONE`.
// - `UID` es el `uid` estable del evento con `@setops`: al refrescar, el calendario
//   actualiza el mismo evento en vez de duplicarlo.
// - Texto escapado (`\\`, `;`, `,`, saltos de línea) y líneas plegadas a 75 octetos, con CRLF.

import type { EventoCalendario } from "./calendario";
import { NOMBRE_EVENTO } from "./calendario";
import { partesLocales } from "./zona-horaria";

/** Escapa un texto para una propiedad de tipo TEXT. */
export function escaparTexto(texto: string): string {
  return texto
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Pliega una línea a 75 octetos (sin partir un carácter UTF-8): las siguientes empiezan con un espacio. */
export function plegar(linea: string): string {
  const codificador = new TextEncoder();
  const trozos: string[] = [];
  let actual = "";
  let octetos = 0;
  for (const c of linea) {
    const n = codificador.encode(c).length;
    const limite = trozos.length === 0 ? 75 : 74;
    if (octetos + n > limite) {
      trozos.push(actual);
      actual = "";
      octetos = 0;
    }
    actual += c;
    octetos += n;
  }
  trozos.push(actual);
  return trozos.join("\r\n ");
}

const dos = (n: number) => String(n).padStart(2, "0");

/** `AAAAMMDD` del día local de `t_s` en `zona`. */
export function fechaIcal(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}${dos(p.mes)}${dos(p.dia)}`;
}

/** `AAAAMMDDTHHMMSSZ` del instante `t_s`, en UTC. */
export function instanteIcal(t_s: number): string {
  const d = new Date(t_s * 1000);
  return `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}T${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}${dos(d.getUTCSeconds())}Z`;
}

/** El día siguiente a `AAAAMMDD` (aritmética de calendario, sin zona). */
function diaSiguiente(fecha: string): string {
  const d = new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(4, 6)) - 1, Number(fecha.slice(6, 8)) + 1));
  return `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}`;
}

export interface OpcionesIcal {
  zona: string;
  ahora_s: number;
  /** Origen de la web (`http://setops.local:3000`), para los enlaces de cada evento; sin él, no llevan URL. */
  origen?: string | null;
}

function vevento(e: EventoCalendario, o: OpcionesIcal): string[] {
  const lineas = ["BEGIN:VEVENT", `UID:${e.uid}@setops`, `DTSTAMP:${instanteIcal(o.ahora_s)}`];
  if (e.hora_s !== null) {
    lineas.push(`DTSTART:${instanteIcal(e.hora_s)}`, `DTEND:${instanteIcal(e.hora_s + 30 * 60)}`);
  } else {
    lineas.push(`DTSTART;VALUE=DATE:${fechaIcal(e.dia_s, o.zona)}`, `DTEND;VALUE=DATE:${diaSiguiente(fechaIcal(e.hasta_dia_s, o.zona))}`);
  }
  const marca = e.estado === "prevision" ? " (previsto)" : e.estado === "vencida" ? " (vencida)" : e.estado === "hecha" ? " (hecha)" : "";
  lineas.push(`SUMMARY:${escaparTexto(`${NOMBRE_EVENTO[e.tipo]}: ${e.titulo}${marca}`)}`);
  if (e.detalle) lineas.push(`DESCRIPTION:${escaparTexto(e.detalle)}`);
  lineas.push(`CATEGORIES:${escaparTexto(NOMBRE_EVENTO[e.tipo])}`);
  if (o.origen) lineas.push(`URL:${o.origen}${e.href}`);
  // Los tramos de fase y las previsiones no ocupan la agenda de quien se suscribe.
  if (e.clase === "tramo_fase" || e.estado === "prevision" || e.hora_s === null) lineas.push("TRANSP:TRANSPARENT");
  if (e.estado === "prevision") lineas.push("STATUS:TENTATIVE");
  lineas.push("END:VEVENT");
  return lineas;
}

/** El archivo `.ics` entero, con CRLF. */
export function calendarioIcal(eventos: readonly EventoCalendario[], o: OpcionesIcal): string {
  const lineas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SetOps//Calendario//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:SetOps",
    `X-WR-TIMEZONE:${o.zona}`,
    ...eventos.flatMap((e) => vevento(e, o)),
    "END:VCALENDAR",
  ];
  return `${lineas.map(plegar).join("\r\n")}\r\n`;
}
