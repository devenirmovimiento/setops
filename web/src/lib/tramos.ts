// Los tramos del día del ciclo de las consignas: el día, la noche y, además, hasta
// MAX_TRAMOS_EXTRA tramos de más, cada uno con su hora de inicio (firmware 0.51.0, capacidad
// `tramos`; docs/api.md, «Más de dos tramos al día»). Rige en cada momento el que empezó el
// último, también cruzando la medianoche. Sin tramos de más todo es como siempre: día y noche.
//
// Solo cuentas con minutos del día, sin base de datos ni red: lo usan el perfil
// (src/lib/perfiles.ts), el ciclo (src/lib/ciclo.ts), el cliente de la estación y las vistas.

/** Tramos de más que admite el ciclo además del día y la noche: seis al día. */
export const MAX_TRAMOS_EXTRA = 4;
/** Con algún tramo de más, lo que dura como poco cada tramo del día. */
export const TRAMO_MINIMO_MIN = 30;

export const MINUTOS_DIA = 1440;

/**
 * Qué tramo: el día, la noche o un tramo de más, que se llama por su hora de inicio (`t720` es
 * el que empieza a las 12:00). Por la hora y no por su posición, para que editar la lista de un
 * perfil no cambie quién es quién.
 */
export type IdTramo = "dia" | "noche" | `t${number}`;

/** Las horas de un ciclo: cuándo empiezan el día, la noche y los tramos de más. */
export interface HorasCiclo {
  dia_desde_min: number;
  noche_desde_min: number;
  tramos?: readonly { desde_min: number }[];
}

export const idDeExtra = (desde_min: number): IdTramo => `t${desde_min}`;

/** El minuto de inicio de un tramo de más a partir de su id; `null` si es el día o la noche. */
export function minutoDeExtra(id: string): number | null {
  const m = /^t(\d{1,4})$/.exec(id);
  return m ? Number(m[1]) : null;
}

const enElDia = (min: number): number => ((min % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;

/** Minutos entre dos inicios de tramo, por el camino corto del reloj. */
export function separacionMin(a: number, b: number): number {
  const d = enElDia(a - b);
  return Math.min(d, MINUTOS_DIA - d);
}

/** Minutos desde la medianoche → «8:00». */
export function horaDeMinuto(min: number): string {
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

/** ¿Tiene el ciclo algún tramo además del día y la noche? */
export function conTramosDeMas(horas: Pick<HorasCiclo, "tramos"> | null | undefined): boolean {
  return (horas?.tramos?.length ?? 0) > 0;
}

/** El mismo ciclo sin sus tramos de más: lo que sigue una caja que solo distingue día y noche. */
export function soloDiaYNoche<T extends HorasCiclo>(horas: T): T {
  if (!conTramosDeMas(horas)) return horas;
  const copia = { ...horas };
  delete copia.tramos;
  return copia;
}

export interface InicioTramo {
  id: IdTramo;
  desde_min: number;
}

/** Los inicios de todos los tramos del día, por orden de reloj desde la medianoche. */
export function iniciosDe(horas: HorasCiclo): InicioTramo[] {
  const inicios: InicioTramo[] = [
    { id: "dia", desde_min: horas.dia_desde_min },
    { id: "noche", desde_min: horas.noche_desde_min },
    ...(horas.tramos ?? []).map((t) => ({ id: idDeExtra(t.desde_min), desde_min: t.desde_min })),
  ];
  return inicios.sort((a, b) => a.desde_min - b.desde_min);
}

export interface TramoDelDia extends InicioTramo {
  /** El minuto en que empieza el siguiente (puede ser menor que `desde_min`: cruza la medianoche). */
  hasta_min: number;
  duracion_min: number;
}

/**
 * El día partido en sus tramos, por orden de reloj: cada uno dura hasta que empieza el
 * siguiente, y el último llega hasta el primero del día siguiente.
 */
export function tramosDelDia(horas: HorasCiclo): TramoDelDia[] {
  const inicios = iniciosDe(horas);
  return inicios.map((t, i) => {
    const siguiente = inicios[(i + 1) % inicios.length];
    const duracion = enElDia(siguiente.desde_min - t.desde_min);
    return { ...t, hasta_min: siguiente.desde_min, duracion_min: inicios.length === 1 || duracion === 0 ? MINUTOS_DIA : duracion };
  });
}

/**
 * El tramo que rige a ese minuto del día (0 a 1439): el que empezó el último. Igual que
 * `tramo_extra_en_vigor()` del firmware: si un tramo de más empieza a la vez que el día o la
 * noche (no pasa la validación), ganan ellos.
 */
export function tramoEnMinuto(horas: HorasCiclo, minuto: number): IdTramo {
  const hace = (desde: number) => enElDia(minuto - desde);
  let id: IdTramo = hace(horas.noche_desde_min) < hace(horas.dia_desde_min) ? "noche" : "dia";
  let mejor = Math.min(hace(horas.dia_desde_min), hace(horas.noche_desde_min));
  for (const t of horas.tramos ?? []) {
    if (hace(t.desde_min) < mejor) {
      mejor = hace(t.desde_min);
      id = idDeExtra(t.desde_min);
    }
  }
  return id;
}

/** «Día», «Noche» o «Tramo de las 12:00». */
export function nombreTramo(id: IdTramo | string): string {
  if (id === "dia") return "Día";
  if (id === "noche") return "Noche";
  const min = minutoDeExtra(id);
  return min === null ? "Día" : `Tramo de las ${horaDeMinuto(min)}`;
}

/** «de día», «de noche» o «del tramo de las 12:00»: para «las consignas …». */
export function deTramo(id: IdTramo | string): string {
  if (id === "dia") return "de día";
  if (id === "noche") return "de noche";
  const min = minutoDeExtra(id);
  return min === null ? "de día" : `del tramo de las ${horaDeMinuto(min)}`;
}

/** «empieza el día», «empieza la noche» o «empieza el tramo de las 12:00». */
export function empiezaTramo(id: IdTramo | string): string {
  if (id === "dia") return "empieza el día";
  if (id === "noche") return "empieza la noche";
  const min = minutoDeExtra(id);
  return min === null ? "empieza el día" : `empieza el tramo de las ${horaDeMinuto(min)}`;
}

/** Un error de las horas de los tramos de más; `indice`, el del tramo en la lista, o `null` si es de la lista entera. */
export interface ErrorTramo {
  indice: number | null;
  motivo: string;
}

/**
 * Las reglas de las horas de los tramos de más, las mismas que valida la placa: como mucho
 * MAX_TRAMOS_EXTRA y, con alguno, el inicio de cada tramo (también el del día y el de la noche)
 * al menos a TRAMO_MINIMO_MIN del de cualquier otro. Sin tramos de más no hay nada que mirar.
 */
export function validarHorasTramos(horas: HorasCiclo): ErrorTramo[] {
  const tramos = horas.tramos ?? [];
  if (tramos.length === 0) return [];
  const errores: ErrorTramo[] = [];
  if (tramos.length > MAX_TRAMOS_EXTRA) {
    errores.push({ indice: null, motivo: `como mucho ${MAX_TRAMOS_EXTRA} tramos además del día y la noche` });
    return errores;
  }
  const corto = `cada tramo debe durar al menos ${TRAMO_MINIMO_MIN} min: su inicio debe estar a esa distancia del de los demás`;
  if (horas.dia_desde_min !== horas.noche_desde_min && separacionMin(horas.dia_desde_min, horas.noche_desde_min) < TRAMO_MINIMO_MIN) {
    errores.push({ indice: null, motivo: `con más tramos, el día y la noche también duran al menos ${TRAMO_MINIMO_MIN} min` });
  }
  tramos.forEach((t, i) => {
    if (!Number.isInteger(t.desde_min) || t.desde_min < 0 || t.desde_min >= MINUTOS_DIA) {
      errores.push({ indice: i, motivo: "no es una hora válida" });
      return;
    }
    const cerca =
      separacionMin(t.desde_min, horas.dia_desde_min) < TRAMO_MINIMO_MIN ||
      separacionMin(t.desde_min, horas.noche_desde_min) < TRAMO_MINIMO_MIN ||
      tramos.slice(0, i).some((o) => separacionMin(t.desde_min, o.desde_min) < TRAMO_MINIMO_MIN);
    if (cerca) errores.push({ indice: i, motivo: corto });
  });
  return errores;
}

/** El aviso de una caja que no sigue los tramos de más de su perfil; vacío si los sigue o no los hay. */
export function avisoSinTramos(sinAplicar: number): string {
  if (sinAplicar <= 0) return "";
  return `Esta caja solo distingue día y noche: sigue el día y la noche del perfil y no aplica ${sinAplicar === 1 ? "su tramo de más" : `sus ${sinAplicar} tramos de más`}. Actualiza su firmware (0.51.0 o posterior) para usarlos.`;
}
