// Ciclo día y noche de consignas. Un perfil (src/lib/perfiles.ts) puede llevar una variante
// de noche con sus horas en SETOPS_TZ; el planificador de la web (src/lib/programaciones.ts)
// pone en la caja cuyo cultivo manda la variante que toca a cada hora.
//
// Reglas:
// - Por estado, no por evento: en cada vuelta se calcula qué tramo debería estar en vigor y
//   desde cuándo; si la caja no tiene ese tramo apuntado como aplicado (tabla `ciclos`), se
//   leen sus consignas y, si no son las del tramo, se ponen. Así se recupera solo tras
//   reiniciar la web o con la placa sin responder un rato, y no repite escrituras.
// - Un cambio de fase aplica el perfil nuevo con la variante del tramo en que cae (a media
//   noche, la de noche) y deja apuntado el ciclo de la caja.
// - Si alguien cambia las consignas a mano durante un tramo ya aplicado, el ciclo no las pisa
//   hasta el siguiente cambio de tramo. Se puede volver antes con `volverAlCiclo`.
// - Caja en pausa de mantenimiento o fuera de servicio: no se escribe; al volver, la vuelta
//   siguiente pone lo que toque.
// - En una caja con varios cultivos solo cuenta el que manda. Si ese cultivo deja de mandar,
//   se cierra o se traslada, el ciclo de la caja se para (un evento) y la caja se queda con
//   las consignas que tenía; en la caja de destino de un traslado no hay ciclo hasta que se
//   aplique allí un cambio de fase.
// - Cada cambio de tramo deja un evento en la estación: uno por cambio, no por vuelta.
// - Con una estación que anuncia la capacidad `ciclo` (firmware 0.27.0), el horario vive en la
//   placa: la web no escribe consignas en cada tramo, sino que mantiene las de día
//   (`/api/consignas`) y el grupo `ciclo` de `/api/funciones` (horas y consignas de noche)
//   iguales a los del perfil, y la placa cambia sola de tramo, también con la web parada. Las
//   reglas de arriba son las mismas: un cambio a mano (que va al tramo en vigor, cliente.ts) no
//   se pisa hasta el siguiente tramo, y cuando el ciclo se para la placa se queda regulando con
//   las consignas que tenía en ese momento y con su ciclo apagado.
// - Límite conocido, solo con un firmware sin esa capacidad: el horario vive en la web. Con la
//   web parada, la caja se queda con las últimas consignas que recibió, sean las de día o las
//   de noche.
// - Mientras una caja pasa poco a poco a su perfil (src/lib/aclimatacion.ts), el ciclo no la toca:
//   los tramos los pone la aclimatación, con las consignas de cada paso.
// - Un perfil puede llevar, además del día y la noche, tramos de más (src/lib/tramos.ts). Solo los
//   sigue una caja con la capacidad `tramos` (firmware 0.52.0), que los lleva en su placa con el día
//   y la noche. Las demás (con el horario en la placa o en la web) siguen el día y la noche del
//   perfil, y la web lo dice: todo lo que calcula el tramo de una caja pasa por `perfilParaCaja`.

import type { DatabaseSync } from "node:sqlite";
import type { ClienteEstacion } from "./api-estacion/cliente";
import { LAZOS, cambioParaCaja, combinarYValidar, maximoDe, mismasConsignas, porVpd, regula, tieneVpd } from "./api-estacion/consignas";
import { CAPACIDADES, fueraDeServicio, type CicloPlaca, type Consignas, type DetalleError, type FuncionesParciales, type TramoPlaca } from "./api-estacion/tipos";
import { mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import { buscarCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion, clienteDe, tieneCapacidad, type Estacion } from "./estaciones";
import { anotarEvento, cambiosDeConsignas } from "./eventos";
import { buscarPerfil, textoHora, type Perfil, type VarianteNoche } from "./perfiles";
import { conTramosDeMas, empiezaTramo, idDeExtra, iniciosDe, minutoDeExtra, nombreTramo, soloDiaYNoche, type HorasCiclo, type IdTramo } from "./tramos";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

/** El día, la noche o un tramo de más (`t720`, el que empieza a las 12:00): src/lib/tramos.ts. */
export type Tramo = IdTramo;

export { avisoSinTramos, nombreTramo, deTramo, empiezaTramo } from "./tramos";

/** «día», «noche» o «las 12:00»: para «las consignas de …» y «el tramo de …». */
const deQue = (t: Tramo): string => (t === "dia" ? "día" : t === "noche" ? "noche" : `las ${textoHora(minutoDeExtra(t) ?? 0)}`);

export { AVISO_CICLO_EN_PLACA, AVISO_LIMITE_CICLO } from "./consignas-formulario";

export interface TramoEnVigor {
  tramo: Tramo;
  /** Segundos Unix en que empezó este tramo. */
  inicio: number;
  /** Segundos Unix en que acaba (empieza el otro). */
  fin: number;
}

/**
 * Tramo en vigor en el instante `t_s` con las horas de la variante, en `zona`. Se calcula
 * con los límites reales de ayer, hoy y mañana, así que los días de cambio de hora duran lo
 * que duran: una hora que no existe (el salto de primavera) cae justo después del salto.
 */
export function tramoEn(horas: HorasCiclo, t_s: number, zona: string): TramoEnVigor {
  const p = partesLocales(Math.floor(t_s), zona);
  const limites: { t: number; tramo: Tramo }[] = [];
  // El día y la noche, delante: si un tramo de más empezara a la vez (no pasa la validación), ganan ellos.
  const inicios = [
    { id: "dia" as Tramo, desde_min: horas.dia_desde_min },
    { id: "noche" as Tramo, desde_min: horas.noche_desde_min },
    ...iniciosDe(horas).filter((i) => i.id !== "dia" && i.id !== "noche"),
  ];
  for (const d of [-1, 0, 1]) {
    for (const { id, desde_min: min } of inicios) {
      limites.push({ t: instanteLocal(p.anio, p.mes, p.dia + d, Math.floor(min / 60), zona, min % 60), tramo: id });
    }
  }
  // Estable: a igual instante (una hora que no existe el día del salto) se queda el último de la lista.
  limites.sort((a, b) => a.t - b.t);
  let actual = limites[0];
  let siguiente = limites[limites.length - 1];
  for (let i = 0; i < limites.length; i++) {
    if (limites[i].t <= t_s) actual = limites[i];
    else {
      siguiente = limites[i];
      break;
    }
  }
  return { tramo: actual.tramo, inicio: actual.t, fin: siguiente.t };
}

/** ¿El perfil tiene la variante de noche activada? */
export function conCiclo(perfil: Perfil | null): perfil is Perfil & { noche: VarianteNoche } {
  return perfil?.noche?.activa === true;
}

/** Consignas del perfil en ese tramo: las de noche o las de un tramo de más solo si la variante está activada. */
export function consignasDelTramo(perfil: Perfil, tramo: Tramo): ConsignasPerfil {
  if (!conCiclo(perfil) || tramo === "dia") return perfil.consignas;
  if (tramo === "noche") return perfil.noche.consignas;
  return perfil.noche.tramos?.find((t) => idDeExtra(t.desde_min) === tramo)?.consignas ?? perfil.consignas;
}

/** ¿Sigue la estación los tramos de más de un perfil (capacidad `tramos`)? Si no, solo su día y su noche. */
export function conTramosEnPlaca(estacion: Pick<Estacion, "capacidades">): boolean {
  return tieneCapacidad(estacion, CAPACIDADES.tramos);
}

/**
 * El perfil tal como lo sigue esa caja: entero si anuncia la capacidad `tramos`, y sin sus tramos
 * de más (solo el día y la noche) si no. Con `null` (la caja ya no existe), como una sin la capacidad.
 */
export function perfilParaCaja<P extends Perfil>(estacion: Pick<Estacion, "capacidades"> | null, perfil: P): P {
  if (!perfil.noche || !conTramosDeMas(perfil.noche) || (estacion && conTramosEnPlaca(estacion))) return perfil;
  return { ...perfil, noche: soloDiaYNoche(perfil.noche) };
}

/** Cuántos tramos de más de un perfil con ciclo NO sigue esa caja, por no tener la capacidad `tramos`. */
export function tramosSinAplicar(estacion: Pick<Estacion, "capacidades"> | null, perfil: Perfil | null): number {
  if (!conCiclo(perfil) || (estacion && conTramosEnPlaca(estacion))) return 0;
  return perfil.noche.tramos?.length ?? 0;
}

/** Tramo en vigor de un perfil con ciclo, o `null` si no lo tiene. */
export function tramoDelPerfil(perfil: Perfil, t_s: number, zona: string): TramoEnVigor | null {
  return conCiclo(perfil) ? tramoEn(perfil.noche, t_s, zona) : null;
}

/** ¿Tiene la caja las consignas del perfil? Compara solo lo que lleva un perfil. */
export function coinciden(actuales: Consignas, deseadas: ConsignasPerfil): boolean {
  const pares: [number, number][] = [
    [actuales.humedad.objetivo_pct, deseadas.humedad.objetivo_pct],
    [actuales.humedad.banda_pct, deseadas.humedad.banda_pct],
    [actuales.co2.maximo_ppm, deseadas.co2.maximo_ppm],
    [actuales.temperatura.objetivo_c, deseadas.temperatura.objetivo_c],
    [actuales.temperatura.banda_c, deseadas.temperatura.banda_c],
    [actuales.renovacion.periodo_s, deseadas.renovacion.periodo_s],
    [actuales.renovacion.duracion_s, deseadas.renovacion.duracion_s],
  ];
  // Sin máximo es `null` en la caja, y nada en un perfil o en un firmware que no los conoce.
  for (const m of ["humedad", "temperatura"] as const) {
    const [a, b] = [maximoDe(actuales, m), maximoDe(deseadas, m)];
    if (a === null || b === null ? a !== b : Math.abs(a - b) >= 0.01) return false;
  }
  // El modo de la humedad, solo en una caja que regula por VPD: a las demás no se les manda, y
  // regulan con la humedad del perfil.
  if (tieneVpd(actuales)) {
    if (porVpd(actuales) !== porVpd(deseadas)) return false;
    if (porVpd(deseadas) && Math.abs((actuales.humedad.vpd_objetivo_kpa ?? 0) - (deseadas.humedad.vpd_objetivo_kpa ?? 0)) >= 0.005) return false;
  }
  // El paso más fino de la API es 0,1: lo que difiere menos es redondeo.
  return pares.every(([a, b]) => Math.abs(a - b) < 0.01) && LAZOS.every((l) => regula(actuales, l) === regula(deseadas, l));
}

/** Fila de la tabla `ciclos`: el perfil en vigor en una caja y por dónde va su ciclo. */
export interface FilaCiclo {
  estacion_id: number;
  cultivo_id: number;
  perfil: string;
  perfil_nombre: string;
  tramo: Tramo | null;
  tramo_inicio: number | null;
  manual_inicio: number | null;
  fallo: string | null;
  fallo_inicio: number | null;
  actualizado_en: number;
}

export function cicloDe(estacionId: number, db: DatabaseSync = dbCompartida()): FilaCiclo | null {
  return (db.prepare("SELECT * FROM ciclos WHERE estacion_id = ?").get(estacionId) ?? null) as FilaCiclo | null;
}

/**
 * Apunta el perfil que acaba de aplicar un cambio de fase en la caja y, si tiene ciclo, el
 * tramo con el que se aplicó. Borra cualquier cambio a mano o fallo anterior.
 */
export function fijarCiclo(
  estacionId: number,
  cultivoId: number,
  perfil: Perfil,
  tramo: TramoEnVigor | null,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): void {
  db.prepare(
    `INSERT INTO ciclos (estacion_id, cultivo_id, perfil, perfil_nombre, tramo, tramo_inicio, manual_inicio, fallo, fallo_inicio, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)
     ON CONFLICT (estacion_id) DO UPDATE SET
       cultivo_id = excluded.cultivo_id, perfil = excluded.perfil, perfil_nombre = excluded.perfil_nombre,
       tramo = excluded.tramo, tramo_inicio = excluded.tramo_inicio, manual_inicio = NULL, fallo = NULL,
       fallo_inicio = NULL, actualizado_en = excluded.actualizado_en`,
  ).run(estacionId, cultivoId, perfil.id, perfil.nombre, tramo?.tramo ?? null, tramo?.inicio ?? null, ahora_s);
}

/**
 * Deja que el ciclo vuelva a poner ya las consignas del tramo en vigor, sin esperar al
 * siguiente cambio de tramo. Devuelve `false` si la caja no tiene ciclo.
 */
export function volverAlCiclo(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare(
      `UPDATE ciclos SET tramo_inicio = NULL, manual_inicio = NULL, fallo = NULL, fallo_inicio = NULL, actualizado_en = ?
        WHERE estacion_id = ?`,
    )
    .run(ahora_s, estacionId);
  return Number(r.changes) > 0;
}

/** Lo que enseña el panel de la caja y «Cómo va» del cultivo. */
export interface EstadoCiclo {
  estacion_id: number;
  cultivo_id: number;
  cultivo_nombre: string;
  perfil: Perfil & { noche: VarianteNoche };
  tramo: TramoEnVigor;
  /** Las consignas de este tramo ya están puestas (o lo estaban antes de un cambio a mano). */
  aplicado: boolean;
  /** Alguien las ha cambiado a mano en este tramo: el ciclo vuelve en `tramo.fin`. */
  manual: boolean;
  /** La estación no admitió las consignas de este tramo. */
  fallo: string | null;
  /** El horario lo lleva la placa (capacidad `ciclo`): cambia de tramo aunque la web esté parada. */
  en_placa?: boolean;
  /**
   * Tramos de más del perfil que esta caja no sigue por no tener la capacidad `tramos`: `perfil` va
   * ya sin ellos, solo con su día y su noche. 0 si los sigue o el perfil no lleva ninguno.
   */
  tramos_sin_aplicar?: number;
}

/** Por qué el ciclo de la caja ya no vale (el cultivo dejó de mandar en ella), o `null`. */
export function motivoParada(fila: Pick<FilaCiclo, "estacion_id" | "cultivo_id">, db: DatabaseSync): string | null {
  const cultivo = buscarCultivo(fila.cultivo_id, db);
  if (!cultivo) return "el cultivo ya no existe";
  if (cultivo.fin !== null) return `el cultivo «${cultivo.nombre}» se ha cerrado`;
  if (cultivo.estacion_id !== fila.estacion_id) return `el cultivo «${cultivo.nombre}» se ha trasladado a otra caja`;
  if (cultivo.manda !== 1) return `el cultivo «${cultivo.nombre}» ya no manda en las consignas de la caja`;
  return null;
}

/** Estado del ciclo de una caja, o `null` si no tiene ninguno activo. */
export function estadoCiclo(
  estacionId: number,
  ahora_s: number = Math.floor(Date.now() / 1000),
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
): EstadoCiclo | null {
  const fila = cicloDe(estacionId, db);
  if (!fila || motivoParada(fila, db) !== null || aclimatando(estacionId, db)) return null;
  const entero = buscarPerfil(fila.perfil, db);
  if (!conCiclo(entero)) return null;
  const estacion = buscarEstacion(estacionId, db);
  const perfil = perfilParaCaja(estacion, entero);
  const tramo = tramoEn(perfil.noche, ahora_s, zona);
  const cultivo = buscarCultivo(fila.cultivo_id, db)!;
  return {
    estacion_id: estacionId,
    cultivo_id: cultivo.id,
    cultivo_nombre: cultivo.nombre,
    perfil,
    tramo,
    aplicado: fila.tramo_inicio === tramo.inicio,
    manual: fila.manual_inicio === tramo.inicio,
    fallo: fila.fallo_inicio === tramo.inicio ? fila.fallo : null,
    en_placa: estacion !== null && cicloEnPlaca(estacion),
    tramos_sin_aplicar: tramosSinAplicar(estacion, entero),
  };
}

/** «Noche, hasta las 8:00». */
export function textoTramo(tramo: TramoEnVigor, zona: string): string {
  const p = partesLocales(tramo.fin, zona);
  return `${nombreTramo(tramo.tramo)}, hasta las ${textoHora(p.hora * 60 + p.minuto)}`;
}

/** Hora de reloj de un instante: «20:00». */
export function horaDe(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return textoHora(p.hora * 60 + p.minuto);
}

/** Lo que hay que escribir en la placa para que tenga un perfil, ya comprobado que lo admite. */
export interface PlanDePlaca {
  ok: true;
  /** Las consignas de día y de noche que quedarán (`noche`, `null` si el perfil no tiene ciclo). */
  dia: Consignas;
  noche: Consignas | null;
  /** Las de cada tramo de más que quedará en la placa; vacío sin la capacidad `tramos` o sin ellos. */
  tramos: TramoPlaca[];
  /** Las consignas que quedarán en ese tramo: las de día si el perfil no tiene ciclo o no lleva ese tramo. */
  delTramo: (tramo: Tramo | null | undefined) => Consignas;
  /** Si hay algo que escribir: la placa no lo tiene ya todo. */
  pendiente: boolean;
  /** Lo escribe: primero las consignas de día y después el grupo `ciclo`. */
  aplicar: () => Promise<void>;
}

/**
 * Compara lo que tiene una placa con la capacidad `ciclo` con lo que pide el perfil: sus
 * consignas en `/api/consignas` (las de día) y, en el grupo `ciclo` de `/api/funciones`, las
 * horas y las consignas de noche (con los tiempos máximos y las ráfagas de las de día, que no
 * son de ningún perfil); sin variante de noche activa, el ciclo de la placa apagado. No escribe
 * nada hasta `aplicar()`. Si la placa no admitiría alguno de los dos tramos, lo dice. `leido`
 * ahorra volver a pedirle lo que ya se tiene. Con la capacidad `tramos` (el grupo trae `tramos`),
 * los tramos de más del perfil van en el mismo grupo, cada uno con sus consignas completas (las
 * del tramo sobre las de día de la caja, como las de noche); si el perfil no lleva ninguno y la
 * placa sí, se le quitan. Sin la capacidad no se le manda `tramos`: sigue el día y la noche.
 */
export async function prepararPerfilEnPlaca(
  cliente: ClienteEstacion,
  perfil: Perfil,
  leido?: { dia: Consignas; ciclo: CicloPlaca },
): Promise<PlanDePlaca | { ok: false; tramo: Tramo; detalles: DetalleError[] }> {
  const dia = leido?.dia ?? (await cliente.consignasDeDia());
  const enPlaca = leido?.ciclo ?? (await cliente.funciones()).ciclo;
  if (!enPlaca) throw new Error("la estación anuncia el ciclo día y noche pero /api/funciones no trae el grupo ciclo");
  const deDia = combinarYValidar(dia, cambioParaCaja(dia, perfil.consignas));
  if (!deDia.ok) return { ok: false, tramo: "dia", detalles: deDia.detalles };
  let noche: Consignas | null = null;
  let cambioCiclo: NonNullable<FuncionesParciales["ciclo"]> | null = null;
  const tramos: TramoPlaca[] = [];
  if (conCiclo(perfil)) {
    const deNoche = combinarYValidar(deDia.consignas, cambioParaCaja(dia, perfil.noche.consignas));
    if (!deNoche.ok) return { ok: false, tramo: "noche", detalles: deNoche.detalles };
    noche = deNoche.consignas;
    // Los tramos de más, solo en una placa que los lleva (capacidad `tramos`), por su hora.
    const conTramos = enPlaca.tramos !== undefined;
    for (const t of conTramos ? [...(perfil.noche.tramos ?? [])].sort((a, b) => a.desde_min - b.desde_min) : []) {
      const delTramo = combinarYValidar(deDia.consignas, cambioParaCaja(dia, t.consignas));
      if (!delTramo.ok) return { ok: false, tramo: idDeExtra(t.desde_min), detalles: delTramo.detalles };
      tramos.push({ desde_min: t.desde_min, consignas: delTramo.consignas });
    }
    const mismosTramos =
      !conTramos ||
      (enPlaca.tramos!.length === tramos.length &&
        tramos.every((t, i) => enPlaca.tramos![i].desde_min === t.desde_min && mismasConsignas(enPlaca.tramos![i].consignas, t.consignas)));
    const igual =
      enPlaca.activo &&
      enPlaca.dia_desde_min === perfil.noche.dia_desde_min &&
      enPlaca.noche_desde_min === perfil.noche.noche_desde_min &&
      mismasConsignas(enPlaca.noche, noche) &&
      mismosTramos;
    if (!igual) {
      cambioCiclo = {
        activo: true,
        dia_desde_min: perfil.noche.dia_desde_min,
        noche_desde_min: perfil.noche.noche_desde_min,
        noche: structuredClone(noche),
        ...(conTramos ? { tramos: structuredClone(tramos) } : {}),
      };
    }
  } else if (enPlaca.activo || (enPlaca.tramos?.length ?? 0) > 0) {
    // Sin ciclo en el perfil: apagado, y sin tramos de más guardados que ya no son de nadie (la
    // placa los seguiría validando contra el reposo de la niebla y las horas del día y la noche).
    cambioCiclo = { activo: false, ...(enPlaca.tramos?.length ? { tramos: [] } : {}) };
  }
  const cambioDia = coinciden(dia, perfil.consignas) ? null : cambioParaCaja(dia, perfil.consignas);
  return {
    ok: true,
    dia: deDia.consignas,
    noche,
    tramos,
    delTramo: (tramo) =>
      tramo === "noche" && noche ? noche : (tramos.find((t) => tramo !== null && tramo !== undefined && idDeExtra(t.desde_min) === tramo)?.consignas ?? deDia.consignas),
    pendiente: cambioDia !== null || cambioCiclo !== null,
    aplicar: async () => {
      if (cambioDia) await cliente.cambiarConsignasDeDia(cambioDia);
      if (cambioCiclo) await cliente.cambiarFunciones({ ciclo: cambioCiclo });
    },
  };
}

/**
 * Para el ciclo de una placa con la capacidad `ciclo` sin cambiar con qué regula: si está en el
 * tramo de noche, sus consignas de noche pasan a ser las de `/api/consignas` (y si rige un tramo
 * de más, las de ese tramo), y después se apaga el ciclo. Con el ciclo ya apagado no hace nada.
 * Devuelve si ha escrito algo.
 */
export async function congelarCicloDePlaca(cliente: ClienteEstacion): Promise<boolean> {
  const ciclo = (await cliente.estado()).ciclo;
  if (!ciclo?.activo) return false;
  if (typeof ciclo.extra === "number") {
    const delTramo = (await cliente.funciones()).ciclo?.tramos?.[ciclo.extra]?.consignas;
    if (delTramo) await cliente.cambiarConsignasDeDia(structuredClone(delTramo));
  } else if (ciclo.tramo === "noche") {
    const noche = (await cliente.funciones()).ciclo?.noche;
    if (noche) await cliente.cambiarConsignasDeDia(structuredClone(noche));
  }
  // Los tramos de más se quitan con el ciclo: ya no son de ningún perfil (capacidad `tramos`).
  await cliente.cambiarFunciones({ ciclo: { activo: false, ...(ciclo.extra !== undefined ? { tramos: [] } : {}) } });
  return true;
}

/**
 * ¿Está la caja pasando poco a poco a su perfil (src/lib/aclimatacion.ts)? Mientras dura, los
 * tramos de día y de noche los pone la aclimatación, con las consignas de cada paso: el ciclo no
 * escribe ni se enseña, y sigue con el perfil entero cuando acaba.
 */
function aclimatando(estacionId: number, db: DatabaseSync): boolean {
  return db.prepare("SELECT 1 FROM aclimataciones WHERE estacion_id = ? AND estado = 'activa'").get(estacionId) !== undefined;
}

/** ¿Lleva la estación el ciclo día y noche en la placa (capacidad `ciclo`)? */
export function cicloEnPlaca(estacion: Pick<Estacion, "capacidades">): boolean {
  return tieneCapacidad(estacion, CAPACIDADES.ciclo);
}

export interface OpcionesCiclos {
  db?: DatabaseSync;
  ahora: number;
  zona?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Se llama con las consignas que quedan en uso tras cada escritura. */
  alAplicar?: (estacionId: number, consignas: Consignas) => void;
  /** Revisar solo esta caja (el botón de volver al ciclo). */
  estacionId?: number;
}

export interface ResultadoCiclos {
  /** Cajas a las que se ha escrito un tramo. */
  aplicados: number[];
  /** Cajas que ya tenían las consignas del tramo nuevo: solo se apunta. */
  confirmados: number[];
  /** Cajas en las que se ha visto un cambio a mano. */
  manuales: number[];
  /** Cajas cuyo ciclo se ha parado porque su cultivo ya no manda en ellas. */
  parados: number[];
  /** Cajas en pausa, fuera de servicio o que no responden: se mira en la vuelta siguiente. */
  esperando: number[];
}

/**
 * Una vuelta del ciclo: pone en cada caja con ciclo las consignas del tramo en vigor si no
 * las tiene. La llama el planificador cada minuto, tras los cambios de fase.
 */
export async function revisarCiclos(opciones: OpcionesCiclos): Promise<ResultadoCiclos> {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora = opciones.ahora;
  const resultado: ResultadoCiclos = { aplicados: [], confirmados: [], manuales: [], parados: [], esperando: [] };
  const filas = (
    opciones.estacionId === undefined
      ? db.prepare("SELECT * FROM ciclos ORDER BY estacion_id").all()
      : db.prepare("SELECT * FROM ciclos WHERE estacion_id = ?").all(opciones.estacionId)
  ) as unknown as FilaCiclo[];

  for (const fila of filas) {
    if (aclimatando(fila.estacion_id, db)) continue;
    const parada = motivoParada(fila, db);
    const opcionesCliente = { timeoutMs: opciones.timeoutMs ?? 5_000, fetch: opciones.fetch };
    // El ciclo que la web dejó en la placa (capacidad `ciclo`) hay que apagarlo allí antes de
    // darlo por parado: si no, la placa seguiría cambiando de tramo sola. Si no responde, se
    // reintenta en la vuelta siguiente.
    const duena = buscarEstacion(fila.estacion_id, db);
    // El perfil como lo sigue esta caja: sin sus tramos de más si no tiene la capacidad `tramos`.
    const entero = buscarPerfil(fila.perfil, db);
    const perfil = entero && perfilParaCaja(duena, entero);
    if (duena && cicloEnPlaca(duena) && fila.tramo !== null && (parada !== null || !conCiclo(perfil))) {
      try {
        await congelarCicloDePlaca(clienteDe(duena, opcionesCliente, db));
      } catch (e) {
        console.warn(`[setops] Ciclo día y noche de «${duena.nombre}»: ${(e as Error).message}`);
        resultado.esperando.push(duena.id);
        continue;
      }
      if (parada === null) {
        // El perfil ya no tiene variante de noche: la caja se queda con lo que tenía.
        db.prepare("UPDATE ciclos SET tramo = NULL, tramo_inicio = NULL, manual_inicio = NULL, fallo = NULL, fallo_inicio = NULL, actualizado_en = ? WHERE estacion_id = ?").run(
          ahora,
          duena.id,
        );
        continue;
      }
    }
    if (parada !== null) {
      db.prepare("DELETE FROM ciclos WHERE estacion_id = ? AND cultivo_id = ?").run(fila.estacion_id, fila.cultivo_id);
      if (conCiclo(perfil)) {
        anotarEvento(
          fila.estacion_id,
          {
            tipo: "ciclo_parado",
            gravedad: "info",
            mensaje: `Se para el ciclo día y noche del perfil «${fila.perfil_nombre}»: ${parada}. La caja se queda con las consignas que tiene.`,
            datos: { cultivo: fila.cultivo_id, perfil: fila.perfil },
          },
          ahora,
          db,
        );
      }
      resultado.parados.push(fila.estacion_id);
      continue;
    }
    // Sin variante de noche activa, el perfil se comporta como siempre: nada que hacer.
    if (!conCiclo(perfil)) continue;
    const tramo = tramoEn(perfil.noche, ahora, zona);
    // Cambiadas a mano o rechazadas en este tramo: hasta el siguiente no se toca.
    if (fila.manual_inicio === tramo.inicio || fila.fallo_inicio === tramo.inicio) continue;
    const estacion = buscarEstacion(fila.estacion_id, db);
    if (!estacion) continue;
    const deseadas = consignasDelTramo(perfil, tramo.tramo);
    try {
      const cliente = clienteDe(estacion, opcionesCliente, db);
      const estado = await cliente.estado();
      if (estado.pausa?.activa || fueraDeServicio(estado)) {
        resultado.esperando.push(estacion.id);
        continue;
      }
      if (cicloEnPlaca(estacion)) {
        await revisarCicloEnPlaca({ fila, perfil, tramo, estacion, cliente, ahora, zona, db, opciones, resultado });
        continue;
      }
      const actuales = await cliente.consignas();
      const ok = coinciden(actuales, deseadas);
      if (fila.tramo_inicio === tramo.inicio) {
        // Este tramo ya se puso: si ya no está, alguien lo ha cambiado a mano.
        if (!ok) {
          db.prepare("UPDATE ciclos SET manual_inicio = ?, actualizado_en = ? WHERE estacion_id = ?").run(
            tramo.inicio,
            ahora,
            estacion.id,
          );
          anotarEvento(
            estacion.id,
            {
              tipo: "ciclo_manual",
              gravedad: "info",
              mensaje: `Consignas cambiadas a mano: el ciclo día y noche no las toca hasta las ${horaDe(tramo.fin, zona)}, cuando ${empiezaTramo(tramoEn(perfil.noche, tramo.fin, zona).tramo)}.`,
              datos: { perfil: perfil.id, tramo: tramo.tramo, hasta: tramo.fin },
            },
            ahora,
            db,
          );
          resultado.manuales.push(estacion.id);
        }
        continue;
      }
      let nuevas = actuales;
      if (!ok) {
        const cambio = cambioParaCaja(actuales, deseadas);
        const previa = combinarYValidar(actuales, cambio);
        if (!previa.ok) {
          const motivo = `la estación no admite las consignas de ${deQue(tramo.tramo)} (${previa.detalles.map(mensajeDeDetalle).join("; ")})`;
          db.prepare("UPDATE ciclos SET fallo = ?, fallo_inicio = ?, actualizado_en = ? WHERE estacion_id = ?").run(
            motivo,
            tramo.inicio,
            ahora,
            estacion.id,
          );
          anotarEvento(
            estacion.id,
            {
              tipo: "ciclo_fallido",
              gravedad: "aviso",
              mensaje: `No se ha aplicado el tramo de ${deQue(tramo.tramo)} del perfil «${perfil.nombre}»: ${motivo}.`,
              datos: { perfil: perfil.id, tramo: tramo.tramo },
            },
            ahora,
            db,
          );
          continue;
        }
        nuevas = await cliente.cambiarConsignas(cambio);
        opciones.alAplicar?.(estacion.id, nuevas);
        resultado.aplicados.push(estacion.id);
      } else {
        resultado.confirmados.push(estacion.id);
      }
      db.prepare(
        `UPDATE ciclos SET tramo = ?, tramo_inicio = ?, manual_inicio = NULL, fallo = NULL, fallo_inicio = NULL, actualizado_en = ?
          WHERE estacion_id = ?`,
      ).run(tramo.tramo, tramo.inicio, ahora, estacion.id);
      // Un evento por cambio de tramo, no por vuelta ni por volver al ciclo dentro del mismo.
      if (fila.tramo !== tramo.tramo) {
        anotarEvento(
          estacion.id,
          {
            tipo: "ciclo_tramo",
            gravedad: "info",
            mensaje: `Ciclo día y noche: ${empiezaTramo(tramo.tramo)} con el perfil «${perfil.nombre}», hasta las ${horaDe(tramo.fin, zona)}${ok ? " (la caja ya tenía esas consignas)" : ""}.`,
            datos: { perfil: perfil.id, tramo: tramo.tramo, hasta: tramo.fin, ...cambiosDeConsignas(actuales, nuevas) },
          },
          ahora,
          db,
        );
      }
    } catch (e) {
      // La caja no responde: se reintenta en la vuelta siguiente, sin llenar el registro.
      console.warn(`[setops] Ciclo día y noche de «${estacion.nombre}»: ${(e as Error).message}`);
      resultado.esperando.push(estacion.id);
    }
  }
  return resultado;
}

/**
 * La vuelta del ciclo de una caja cuya placa lleva el horario (capacidad `ciclo`): en vez de
 * escribirle las consignas de cada tramo, comprueba que tiene las de día y el grupo `ciclo` del
 * perfil. Mismos apuntes, eventos y reglas que con el horario en la web.
 */
async function revisarCicloEnPlaca(c: {
  fila: FilaCiclo;
  perfil: Perfil & { noche: VarianteNoche };
  tramo: TramoEnVigor;
  estacion: Estacion;
  cliente: ClienteEstacion;
  ahora: number;
  zona: string;
  db: DatabaseSync;
  opciones: OpcionesCiclos;
  resultado: ResultadoCiclos;
}): Promise<void> {
  const { fila, perfil, tramo, estacion, cliente, ahora, zona, db, resultado } = c;
  const dia = await cliente.consignasDeDia();
  const enPlaca = (await cliente.funciones()).ciclo;
  if (!enPlaca) throw new Error("/api/funciones no trae el grupo ciclo");
  // Las consignas que tiene la placa para un tramo: las de noche, las de un tramo de más o las de día.
  const enLaPlaca = (t: Tramo): Consignas =>
    t === "noche" ? enPlaca.noche : (enPlaca.tramos?.find((x) => idDeExtra(x.desde_min) === t)?.consignas ?? dia);
  const delTramo = enLaPlaca(tramo.tramo);
  // Con el ciclo de la placa apagado no se ha llegado a poner (un firmware recién actualizado,
  // que hasta ahora recibía las consignas de cada tramo): se pone ahora, no es un cambio a mano.
  const yaPuesto = fila.tramo_inicio === tramo.inicio && enPlaca.activo;
  if (yaPuesto && !coinciden(delTramo, consignasDelTramo(perfil, tramo.tramo))) {
    // Este tramo ya se puso: si ya no está, alguien lo ha cambiado a mano.
    db.prepare("UPDATE ciclos SET manual_inicio = ?, actualizado_en = ? WHERE estacion_id = ?").run(tramo.inicio, ahora, estacion.id);
    anotarEvento(
      estacion.id,
      {
        tipo: "ciclo_manual",
        gravedad: "info",
        mensaje: `Consignas cambiadas a mano: el ciclo día y noche no las toca hasta las ${horaDe(tramo.fin, zona)}, cuando ${empiezaTramo(tramoEn(perfil.noche, tramo.fin, zona).tramo)}.`,
        datos: { perfil: perfil.id, tramo: tramo.tramo, hasta: tramo.fin },
      },
      ahora,
      db,
    );
    resultado.manuales.push(estacion.id);
    return;
  }
  // Con lo que regulaba la caja hasta ahora, para el evento del cambio de tramo.
  const antes = !enPlaca.activo
    ? dia
    : fila.tramo !== null && fila.tramo !== tramo.tramo
      ? enLaPlaca(fila.tramo)
      : delTramo;
  const plan = await prepararPerfilEnPlaca(cliente, perfil, { dia, ciclo: enPlaca });
  if (!plan.ok) {
    const motivo = `la estación no admite las consignas de ${deQue(plan.tramo)} (${plan.detalles.map(mensajeDeDetalle).join("; ")})`;
    db.prepare("UPDATE ciclos SET fallo = ?, fallo_inicio = ?, actualizado_en = ? WHERE estacion_id = ?").run(motivo, tramo.inicio, ahora, estacion.id);
    anotarEvento(
      estacion.id,
      {
        tipo: "ciclo_fallido",
        gravedad: "aviso",
        mensaje: `No se ha aplicado el tramo de ${deQue(tramo.tramo)} del perfil «${perfil.nombre}»: ${motivo}.`,
        datos: { perfil: perfil.id, tramo: tramo.tramo },
      },
      ahora,
      db,
    );
    return;
  }
  if (plan.pendiente) await plan.aplicar();
  // El tramo ya estaba puesto y lo que faltaba no era lo que está en vigor (el otro tramo o las
  // horas, tras editar el perfil): arreglado sin más.
  if (yaPuesto) return;
  const nuevas = plan.delTramo(tramo.tramo);
  c.opciones.alAplicar?.(estacion.id, nuevas);
  (plan.pendiente ? resultado.aplicados : resultado.confirmados).push(estacion.id);
  db.prepare(
    `UPDATE ciclos SET tramo = ?, tramo_inicio = ?, manual_inicio = NULL, fallo = NULL, fallo_inicio = NULL, actualizado_en = ?
      WHERE estacion_id = ?`,
  ).run(tramo.tramo, tramo.inicio, ahora, estacion.id);
  // Un evento por cambio de tramo, no por vuelta ni por volver al ciclo dentro del mismo.
  if (fila.tramo !== tramo.tramo) {
    anotarEvento(
      estacion.id,
      {
        tipo: "ciclo_tramo",
        gravedad: "info",
        mensaje: `Ciclo día y noche: ${empiezaTramo(tramo.tramo)} con el perfil «${perfil.nombre}», hasta las ${horaDe(tramo.fin, zona)}${plan.pendiente ? "" : " (lo ha cambiado la placa)"}.`,
        datos: { perfil: perfil.id, tramo: tramo.tramo, hasta: tramo.fin, ...cambiosDeConsignas(antes, nuevas) },
      },
      ahora,
      db,
    );
  }
}
