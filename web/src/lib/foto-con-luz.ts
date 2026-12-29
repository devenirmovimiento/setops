// Encender una luz de la caja mientras su cámara hace una foto (Configuración › Cámara; de fábrica,
// ninguna). Solo con `PUT /api/luces` (docs/api.md): la luz se pide para unos segundos, así que si la
// web se corta a mitad la placa la devuelve sola a su horario, y las salvaguardas las sigue poniendo
// ella. Una luz que ya está a mano no se toca. Si no se puede encender, la foto se hace igual, y se
// apunta un evento la primera vez, no en cada foto (`estaciones.camara_luz_fallo`). El encendido en sí
// no deja evento.

import type { DatabaseSync } from "node:sqlite";
import { ErrorEstacion } from "./api-estacion/cliente";
import { CAPACIDADES, enMinuscula, nombreSalida, type LuzAMano } from "./api-estacion/tipos";
import { configCamara, fotoDeEstacion, pedirFoto, type FotoCamara, type LuzDeFoto } from "./camara";
import { db as dbCompartida } from "./db";
import { avisoIncompatible, buscarEstacion, claveOtaDe, clienteDe, tieneCapacidad } from "./estaciones";
import { anotarEvento } from "./eventos";
import { TIMEOUT_PETICION_MS } from "./recolector";

/** Lo que se pide a la placa: cubre la espera y el plazo de la cámara (TIMEOUT_CAMARA_MS), con margen. */
export const DURACION_LUZ_FOTO_S = 30;
/** Lo que tarda la cámara en ajustar la exposición; la de instalacion/camara va a 1 foto por segundo en reposo. */
export const ESPERA_EXPOSICION_MS = 5_000;

export interface OpcionesLuz {
  db?: DatabaseSync;
  espera_ms?: number;
}

/** Lo que no deja encender la luz; el mensaje se puede enseñar. */
class SinLuz extends Error {}

// En `globalThis`: el planificador y las acciones de la web pueden cargar copias distintas de este módulo.
const global_ = globalThis as unknown as { __setopsLuzFoto?: Map<number, Promise<unknown>> };
const colas = (global_.__setopsLuzFoto ??= new Map());

/** De una en una por caja: la que acaba no le apaga la luz a la siguiente. */
function enCola<T>(estacionId: number, tarea: () => Promise<T>): Promise<T> {
  const turno = (colas.get(estacionId) ?? Promise.resolve()).then(tarea);
  const fin = turno.then(
    () => {},
    () => {},
  );
  colas.set(estacionId, fin);
  void fin.then(() => colas.get(estacionId) === fin && colas.delete(estacionId));
  return turno;
}

function motivo(e: unknown): string {
  if (e instanceof SinLuz) return e.message;
  if (!(e instanceof ErrorEstacion)) {
    console.error(e);
    return "un error de la web";
  }
  if (e.codigo === "manual_desactivado") return "la caja no tiene contraseña de actualización";
  if (e.codigo === "no_autorizado") return "la caja no ha aceptado la contraseña de actualización que recuerda la web";
  // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
  return enMinuscula(e.message.replace(/\.$/, ""));
}

function apuntarFallo(estacionId: number, luz: LuzDeFoto, porque: string, db: DatabaseSync): void {
  const primero = db.prepare("UPDATE estaciones SET camara_luz_fallo = ? WHERE id = ? AND camara_luz_fallo IS NULL").run(porque, estacionId);
  if (Number(primero.changes) === 0) {
    db.prepare("UPDATE estaciones SET camara_luz_fallo = ? WHERE id = ?").run(porque, estacionId);
    return;
  }
  anotarEvento(
    estacionId,
    {
      tipo: "foto_sin_luz",
      gravedad: "aviso",
      mensaje: `La cámara hace las fotos sin encender ${enMinuscula(nombreSalida(luz.id))}: ${porque}. No se repite este aviso hasta que vuelva a funcionar`,
      datos: { actuador: luz.id },
    },
    undefined,
    db,
  );
}

/** Enciende la luz y devuelve cómo dejarla como estaba, o `null` si ya estaba a mano y no se ha tocado. */
async function encender(estacionId: number, luz: LuzDeFoto, db: DatabaseSync): Promise<(() => Promise<void>) | null> {
  const estacion = buscarEstacion(estacionId, db);
  if (!estacion) throw new SinLuz("la estación ya no está dada de alta");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) throw new SinLuz(incompatible);
  if (!tieneCapacidad(estacion, CAPACIDADES.luces_a_mano)) throw new SinLuz("el firmware de la caja no enciende las luces a mano (llega con el 0.46.0)");
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }, db);
  const antes: LuzAMano | undefined = (await cliente.luces())[luz.id];
  if (!antes) throw new SinLuz("la caja ya no lleva esa luz");
  if (antes.modo !== "auto") return null;
  const clave = claveOtaDe(estacionId, db);
  if (!clave) throw new SinLuz("la web no recuerda la contraseña de actualización de la caja");
  await cliente.cambiarLuces({ [luz.id]: { modo: "encendido", duracion_s: DURACION_LUZ_FOTO_S, brillo_pct: luz.brillo_pct } }, clave);
  return async () => {
    // Si entretanto alguien la ha puesto a mano, es suya: la de la foto nunca tiene más por delante.
    const ahora: LuzAMano | undefined = (await cliente.luces())[luz.id];
    const esLaDeLaFoto = ahora?.modo === "encendido" && ahora.restante_s <= DURACION_LUZ_FOTO_S && ahora.brillo_pct === luz.brillo_pct;
    if (esLaDeLaFoto) await cliente.cambiarLuces({ [luz.id]: { modo: "auto" } }, clave);
  };
}

/** Hace la foto con esa luz encendida. Sin luz elegida, la hace sin más. */
export async function conLuzDeFoto<T>(estacionId: number, luz: LuzDeFoto | null, hacer: () => Promise<T>, o: OpcionesLuz = {}): Promise<T> {
  if (!luz) return hacer();
  const db = o.db ?? dbCompartida();
  return enCola(estacionId, async () => {
    let devolver: (() => Promise<void>) | null = null;
    try {
      devolver = await encender(estacionId, luz, db);
      if (devolver) db.prepare("UPDATE estaciones SET camara_luz_fallo = NULL WHERE id = ? AND camara_luz_fallo IS NOT NULL").run(estacionId);
    } catch (e) {
      try {
        apuntarFallo(estacionId, luz, motivo(e), db);
      } catch (otro) {
        console.error(`[setops] No se ha podido anotar la foto sin luz: ${(otro as Error).message}`);
      }
    }
    if (!devolver) return hacer();
    try {
      await new Promise((ok) => setTimeout(ok, o.espera_ms ?? ESPERA_EXPOSICION_MS));
      return await hacer();
    } finally {
      // Si no contesta, vuelve sola al acabarse su tiempo.
      await devolver().catch(() => {});
    }
  });
}

/** La foto de ahora para guardar, con su luz si la tiene elegida; `null` si no tiene cámara. */
export async function fotoDeEstacionConLuz(estacionId: number, o: OpcionesLuz = {}): Promise<FotoCamara | null> {
  const db = o.db ?? dbCompartida();
  const c = configCamara(estacionId, db);
  // Con luz se pide siempre otra: la reciente que guarda `fotoDeEstacion` puede ser de antes de encenderla.
  if (c?.url && c.luz) return conLuzDeFoto(estacionId, c.luz, () => pedirFoto(c.url!), { ...o, db });
  return fotoDeEstacion(estacionId, db);
}
