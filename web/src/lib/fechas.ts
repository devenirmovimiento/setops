// Formato de fechas de toda la web: un único sitio del que salen todas las fechas y horas que
// se leen en pantalla, para que un mismo concepto se escriba siempre igual (auditoría visual,
// «Inconsistencias entre páginas»: había seis formatos). Fuera de aquí no se crea ningún
// `Intl.DateTimeFormat` ni se llama a `toLocaleDateString`/`toLocaleTimeString`
// (tests/fechas.test.ts lo comprueba); lo que se pinta en JSX va además en un `<time>` con la
// fecha completa (componentes/fecha.tsx).
//
// Los estilos son un conjunto cerrado. Los tres de siempre:
// - `fecha`: «7 dic 2026». Un día: inicio de un cultivo, una cosecha, una novedad.
// - `fechaHora`: «7 dic 2026, 23:12». Un suceso: una anotación, una alerta, un movimiento.
// - relativa (`fechaRelativa`): «hace 3 h», para lo reciente; más allá de un día, `fechaHora`.
// Y los de sitios con poco espacio o con el año ya dicho: `corta` («7 dic»), `cortaHora`
// («7 dic, 23:12»), `hora` («23:12»), los de segundos de diagnóstico, los del día de la semana y
// los de mes para títulos de periodo y ejes.
//
// Sin React ni Next: lo usan las páginas, las librerías y los tests.

/** Los formatos de fecha de la web. Ver la cabecera del archivo. */
export const ESTILOS_FECHA = {
  /** «7 dic 2026». */
  fecha: { day: "numeric", month: "short", year: "numeric" },
  /** «7 dic 2026, 23:12». */
  fechaHora: { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** «7 dic 2026, 23:12:05»: sucesos de la placa, donde importan los segundos. */
  fechaHoraSegundos: {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  },
  /** «7 dic»: sin año, donde el año se sobreentiende (ejes, días de una lista). */
  corta: { day: "numeric", month: "short" },
  /** «7 dic, 23:12». */
  cortaHora: { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** «23:12». */
  hora: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** «23:12:05». */
  horaSegundos: { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" },
  /** «lun, 7 dic 2026»: un día que se va a planificar (cambios de fase, oleadas). */
  diaSemana: { weekday: "short", day: "numeric", month: "short", year: "numeric" },
  /** «lun, 7 dic»: los días de una tabla por días. */
  diaSemanaCorta: { weekday: "short", day: "numeric", month: "short" },
  /** «lun, 7 dic, 23:12». */
  diaSemanaHora: { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  /** «jueves»: un día de esta semana dicho en una frase («cambia de fase el jueves»). */
  diaSemanaLargo: { weekday: "long" },
  /** «lunes, 7 de diciembre»: el encabezado de un día. */
  diaLargo: { weekday: "long", day: "numeric", month: "long" },
  /** «lunes, 7 de diciembre de 2026»: el encabezado de un día de otro año. */
  diaLargoAnio: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  /** «diciembre de 2026»: el título de un mes. */
  mes: { month: "long", year: "numeric" },
  /** «dic 26»: el eje de un periodo de más de un año. */
  mesCorto: { month: "short", year: "2-digit" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type EstiloFecha = keyof typeof ESTILOS_FECHA;

/** Un instante: segundos Unix (lo habitual en la base), o un `Date`. */
export type Instante = number | Date;

const formateadores = new Map<string, Intl.DateTimeFormat>();

/**
 * El formateador de un estilo en `zona` (sin zona, la del proceso o el navegador). Se guarda
 * uno por estilo y zona. Devuelve un `Intl.DateTimeFormat` para que lo reciban los
 * componentes que ya pasan uno de mano en mano.
 */
export function formatoFecha(estilo: EstiloFecha, zona?: string): Intl.DateTimeFormat {
  const clave = `${estilo}|${zona ?? ""}`;
  let f = formateadores.get(clave);
  if (!f) {
    f = new Intl.DateTimeFormat("es-ES", { ...ESTILOS_FECHA[estilo], ...(zona ? { timeZone: zona } : {}) });
    formateadores.set(clave, f);
  }
  return f;
}

function comoDate(t: Instante): Date {
  return typeof t === "number" ? new Date(t * 1000) : t;
}

/** El texto de `t` (segundos Unix o `Date`) en un estilo y una zona. */
export function formatearFecha(t: Instante, estilo: EstiloFecha, zona?: string): string {
  return formatoFecha(estilo, zona).format(comoDate(t));
}

/** Atajo de `formatearFecha` con milisegundos (lo de `Date.now()`). */
export function formatearMs(ms: number, estilo: EstiloFecha, zona?: string): string {
  return formatoFecha(estilo, zona).format(new Date(ms));
}

/**
 * Un día `AAAA-MM-DD` (sin hora ni zona: ya es un día de calendario) en un estilo sin hora:
 * «7 dic», «lun, 7 dic»…
 */
export function formatearDia(dia: string, estilo: EstiloFecha = "corta"): string {
  const [a, m, d] = dia.split("-").map(Number);
  return formatoFecha(estilo, "UTC").format(new Date(Date.UTC(a, m - 1, d, 12)));
}

/** El valor de `datetime` de un `<time>`: el instante completo en ISO 8601 (UTC). */
export function fechaIso(t: Instante): string {
  return comoDate(t).toISOString();
}

/**
 * Fecha relativa para lo cercano: «ahora mismo», «hace 5 min», «hace 3 h» (hasta 12 h),
 * «ayer, 23:12»; lo de antes, y lo que está en el futuro, con `fechaHora`. `t` y `ahora` en
 * segundos Unix.
 */
export function fechaRelativa(t: number, ahora: number, zona?: string): string {
  const s = ahora - t;
  if (s < 0) return formatearFecha(t, "fechaHora", zona);
  if (s < 60) return "ahora mismo";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 12 * 3600) return `hace ${Math.floor(s / 3600)} h`;
  const dia = (v: number) => formatearFecha(v, "fecha", zona);
  if (dia(t) === dia(ahora)) return `hoy, ${formatearFecha(t, "hora", zona)}`;
  if (dia(t) === dia(ahora - 86_400)) return `ayer, ${formatearFecha(t, "hora", zona)}`;
  return formatearFecha(t, "fechaHora", zona);
}
