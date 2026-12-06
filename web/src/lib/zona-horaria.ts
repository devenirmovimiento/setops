// Zona horaria con la que la web muestra las horas (ejes de las gráficas, pies). Las
// páginas se generan en el servidor, y en un contenedor la zona del proceso suele ser
// UTC: `SETOPS_TZ` (nombre IANA, p. ej. `Europe/Madrid`) la fija de forma explícita.
// Si falta, se usa la del proceso; si no es válida, se avisa en el registro y también.

/** Zona del proceso (la de `TZ` o la del sistema). */
export function zonaDelProceso(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** ¿Es `zona` un nombre que entiende `Intl`? */
export function esZonaValida(zona: string): boolean {
  try {
    new Intl.DateTimeFormat("es-ES", { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/**
 * Zona a usar para un valor de `SETOPS_TZ`. Nunca lanza: vacío o ausente da la zona del
 * proceso, y un valor no válido también, con un aviso por `avisar`.
 */
export function resolverZona(
  valor: string | undefined,
  avisar: (mensaje: string) => void = (m) => console.warn(m),
): string {
  const v = valor?.trim();
  if (!v) return zonaDelProceso();
  if (esZonaValida(v)) return v;
  const proceso = zonaDelProceso();
  avisar(`SETOPS_TZ="${v}" no es una zona horaria válida (nombre IANA, p. ej. Europe/Madrid); se usa ${proceso}.`);
  return proceso;
}

let enCache: { valor: string | undefined; zona: string } | null = null;

/** Zona configurada en `SETOPS_TZ`, resuelta una vez (el aviso sale una sola vez). */
export function zonaHoraria(): string {
  const valor = process.env.SETOPS_TZ;
  if (!enCache || enCache.valor !== valor) enCache = { valor, zona: resolverZona(valor) };
  return enCache.zona;
}

export interface PartesLocales {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

const formateadores = new Map<string, Intl.DateTimeFormat>();

function formateadorPartes(zona: string): Intl.DateTimeFormat {
  let f = formateadores.get(zona);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zona,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formateadores.set(zona, f);
  }
  return f;
}

/** Fecha y hora de reloj en `zona` del instante `t_s` (segundos Unix). */
export function partesLocales(t_s: number, zona: string): PartesLocales {
  const p: Record<string, number> = {};
  for (const { type, value } of formateadorPartes(zona).formatToParts(new Date(t_s * 1000))) {
    if (type !== "literal") p[type] = Number(value);
  }
  return { anio: p.year, mes: p.month, dia: p.day, hora: p.hour % 24, minuto: p.minute, segundo: p.second };
}

/** Desfase de `zona` respecto a UTC en el instante `t_s`, en segundos (Madrid en invierno: 3600). */
export function desfase(t_s: number, zona: string): number {
  const p = partesLocales(Math.floor(t_s), zona);
  return Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo) / 1000 - Math.floor(t_s);
}

/**
 * Instante (segundos Unix) en que el reloj de `zona` marca esa fecha y hora. Admite días
 * fuera de rango (día 32 = día 1 del mes siguiente). Si la hora no existe por un cambio
 * de hora, da la de justo después del salto.
 */
export function instanteLocal(anio: number, mes: number, dia: number, hora: number, zona: string, minuto = 0): number {
  const ingenuo = Date.UTC(anio, mes - 1, dia, hora, minuto) / 1000;
  const primero = ingenuo - desfase(ingenuo, zona);
  return ingenuo - desfase(primero, zona);
}
