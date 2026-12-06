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
// - Límite conocido: el horario vive en la web. Con la web parada, la caja se queda con las
//   últimas consignas que recibió, sean las de día o las de noche.

import type { DatabaseSync } from "node:sqlite";
import { combinarYValidar } from "./api-estacion/consignas";
import { fueraDeServicio, type Consignas } from "./api-estacion/tipos";
import { mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import { buscarCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion, clienteDe } from "./estaciones";
import { anotarEvento, cambiosDeConsignas } from "./eventos";
import { buscarPerfil, textoHora, type Perfil, type VarianteNoche } from "./perfiles";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

export type Tramo = "dia" | "noche";

export const NOMBRE_TRAMO: Record<Tramo, string> = { dia: "Día", noche: "Noche" };

export { AVISO_LIMITE_CICLO } from "./consignas-formulario";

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
export function tramoEn(
  horas: Pick<VarianteNoche, "dia_desde_min" | "noche_desde_min">,
  t_s: number,
  zona: string,
): TramoEnVigor {
  const p = partesLocales(Math.floor(t_s), zona);
  const limites: { t: number; tramo: Tramo }[] = [];
  for (const d of [-1, 0, 1]) {
    for (const [min, tramo] of [
      [horas.dia_desde_min, "dia"],
      [horas.noche_desde_min, "noche"],
    ] as const) {
      limites.push({ t: instanteLocal(p.anio, p.mes, p.dia + d, Math.floor(min / 60), zona, min % 60), tramo });
    }
  }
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

/** Consignas del perfil en ese tramo: las de noche solo si la variante está activada. */
export function consignasDelTramo(perfil: Perfil, tramo: Tramo): ConsignasPerfil {
  return tramo === "noche" && conCiclo(perfil) ? perfil.noche.consignas : perfil.consignas;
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
  // El paso más fino de la API es 0,1: lo que difiere menos es redondeo.
  return pares.every(([a, b]) => Math.abs(a - b) < 0.01);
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
}

/** Por qué el ciclo de la caja ya no vale (el cultivo dejó de mandar en ella), o `null`. */
function motivoParada(fila: FilaCiclo, db: DatabaseSync): string | null {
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
  if (!fila || motivoParada(fila, db) !== null) return null;
  const perfil = buscarPerfil(fila.perfil, db);
  if (!conCiclo(perfil)) return null;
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
  };
}

/** «Noche, hasta las 8:00». */
export function textoTramo(tramo: TramoEnVigor, zona: string): string {
  const p = partesLocales(tramo.fin, zona);
  return `${NOMBRE_TRAMO[tramo.tramo]}, hasta las ${textoHora(p.hora * 60 + p.minuto)}`;
}

/** Hora de reloj de un instante: «20:00». */
export function horaDe(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return textoHora(p.hora * 60 + p.minuto);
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
    const perfil = buscarPerfil(fila.perfil, db);
    const parada = motivoParada(fila, db);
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
      const cliente = clienteDe(
        estacion,
        { timeoutMs: opciones.timeoutMs ?? 5_000, fetch: opciones.fetch },
        db,
      );
      const estado = await cliente.estado();
      if (estado.pausa?.activa || fueraDeServicio(estado)) {
        resultado.esperando.push(estacion.id);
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
              mensaje: `Consignas cambiadas a mano: el ciclo día y noche no las toca hasta las ${horaDe(tramo.fin, zona)}, cuando ${tramo.tramo === "dia" ? "empieza la noche" : "empieza el día"}.`,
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
        const previa = combinarYValidar(actuales, deseadas);
        if (!previa.ok) {
          const motivo = `la estación no admite las consignas de ${tramo.tramo === "dia" ? "día" : "noche"} (${previa.detalles.map(mensajeDeDetalle).join("; ")})`;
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
              mensaje: `No se ha aplicado el tramo de ${tramo.tramo === "dia" ? "día" : "noche"} del perfil «${perfil.nombre}»: ${motivo}.`,
              datos: { perfil: perfil.id, tramo: tramo.tramo },
            },
            ahora,
            db,
          );
          continue;
        }
        nuevas = await cliente.cambiarConsignas(structuredClone(deseadas));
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
            mensaje: `Ciclo día y noche: ${tramo.tramo === "dia" ? "empieza el día" : "empieza la noche"} con el perfil «${perfil.nombre}», hasta las ${horaDe(tramo.fin, zona)}${ok ? " (la caja ya tenía esas consignas)" : ""}.`,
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
