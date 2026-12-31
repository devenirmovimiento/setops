// Acciones sobre varias cajas a la vez: aplicar un perfil, poner y quitar la pausa de
// mantenimiento y actualizar el firmware (web/README.md, «Acciones sobre varias cajas»).
//
// - `preverLote` dice qué cambiaría en cada caja, sin escribir nada: es la confirmación.
// - `lanzarLote` lo hace caja a caja, en segundo plano y con pocas a la vez. Cada caja pasa por
//   el mismo código que su panel (src/lib/acciones-caja.ts, src/lib/firmware-disponible.ts), así
//   que se comprueba, se pide y se anota en su registro lo mismo que a mano. Una caja que falla
//   no detiene a las demás.
// - El firmware va escalonado: primero una caja y, solo si arranca con la versión nueva y pasa su
//   minuto de prueba, las demás. Si la primera no arranca bien, las demás no se tocan.
//
// Los lotes viven en la memoria del proceso: si la web se reinicia a medias, lo que quedaba no se
// hace, y lo hecho está en el registro de cada caja. Las contraseñas de actualización escritas
// no se guardan en el lote (solo en la caja que lo pida, si sale bien).
//
// El modo manual y la prueba de salidas no se hacen por lotes, a propósito (AGENTS.md).

import type { AccionLote } from "./acciones-lote";
import { aplicarConsignas, cambiarPausa } from "./acciones-caja";
import { cacheAjustes } from "./ajustes-en-cache";
import { ErrorEstacion } from "./api-estacion/cliente";
import { cambioParaCaja, combinarYValidar } from "./api-estacion/consignas";
import { CAPACIDADES, fueraDeServicio, type Consignas } from "./api-estacion/tipos";
import { estadoCiclo } from "./ciclo";
import { cambiosPendientes, camposDe, diferencias, mensajeDeDetalle, valoresDesde } from "./consignas-formulario";
import { anotarEvento } from "./eventos";
import { actualizarIdentidad, avisoIncompatible, buscarEstacion, clienteDe, guardarClaveOta, tieneCapacidad, type Estacion } from "./estaciones";
import { actualizacionPara, actualizarAlDisponible, firmwareDisponible, type FirmwareDisponible } from "./firmware-disponible";
import { consejoDe, entreParentesis, eventoNoArranca, firmwareFallido, motivoDeLaVuelta, textoFirmwareFallido } from "./firmware-fallido";
import { horarioDePlaca, mismoHorario, textoHorarioLuz } from "./horario-luz";
import { textoLucesDeCaja, tiposDeLuces } from "./luces-perfil";
import { cambioDeLuzDePerfil, tieneLuz } from "./luz-caja";
import { tieneRiego } from "./riego-caja";
import type { OpcionesActualizacion } from "./ota";
import type { Perfil } from "./perfiles";
import { TIMEOUT_PETICION_MS, consignasPuestas, recolector, type EstadoVivo } from "./recolector";

/** Cuántas cajas a la vez. El firmware, menos: cada envío son casi 2 MB por la WiFi. */
const A_LA_VEZ = 4;
const A_LA_VEZ_FIRMWARE = 3;
/** Cuántos lotes terminados se recuerdan. */
const LOTES_RECORDADOS = 20;

export type OrdenLote =
  | { accion: "perfil"; perfil: Perfil }
  | { accion: "pausar"; minutos: number }
  | { accion: "reanudar" }
  | {
      accion: "firmware";
      /** Las escritas en la confirmación, por caja; las demás usan la guardada. */
      claves?: ReadonlyMap<number, { clave: string; recordar: boolean }>;
    };

export type EstadoPaso = "pendiente" | "en_curso" | "hecho" | "fallo" | "omitida";

export interface PasoLote {
  id: number;
  nombre: string;
  estado: EstadoPaso;
  /** Qué ha pasado: el mismo mensaje que daría su panel, o por qué se ha omitido. */
  mensaje: string | null;
  /** Merece otro intento: ha fallado, o no se ha llegado a intentar. */
  reintentar: boolean;
}

export interface Lote {
  id: number;
  accion: AccionLote;
  /** «Perfil «Shiitake»», «Pausa de 20 min», «Firmware 0.32.0». */
  detalle: string;
  creado_s: number;
  terminado: boolean;
  /** Alguien ha pedido no seguir con las que faltaban. */
  parado: boolean;
  pasos: PasoLote[];
}

/** Lo que cambiaría en una caja. */
export interface PrevisionCaja {
  id: number;
  nombre: string;
  /** Por qué no se tocará, o `null`. */
  omitida: string | null;
  /** Una línea por cambio: «HR objetivo: 90 → 88 %». Vacía si ya está así. */
  cambios: string[];
  /** Lo que conviene saber antes (no responde, el ciclo volverá a mandar…). */
  notas: string[];
  /** Firmware: hay que escribir su contraseña de actualización. */
  pideClave: boolean;
}

const minutos = (s: number) => Math.max(1, Math.ceil(s / 60));

/** El estado de la caja si es de su última respuesta; `null` si el último sondeo ha fallado o no lo hay. */
function estadoFiable(vivo: EstadoVivo | undefined) {
  return vivo && vivo.error === null ? vivo.estado : null;
}

/** Por qué esa acción no toca esta caja, con lo que se sabe de ella ahora; `null` si la toca. */
function motivoOmitir(estacion: Estacion, orden: OrdenLote, vivo: EstadoVivo | undefined, disponible: FirmwareDisponible | null): string | null {
  if (recolector().enPausaPorActualizacion(estacion.id)) return "Se está actualizando su firmware.";
  // En un lote nadie mira la dirección de cada caja: si allí contesta otra, no se le escribe.
  if (vivo?.avisoGrave?.tipo === "otra_estacion") return `${vivo.avisoGrave.mensaje.replace(/\.$/, "")}.`;
  const incompatible = avisoIncompatible(estacion);
  const estado = estadoFiable(vivo);
  if (orden.accion === "firmware") {
    if (!disponible) return "La web no tiene ningún firmware disponible.";
    if (!actualizacionPara(estacion, disponible)) {
      return estacion.version_firmware === null ? "No se sabe qué firmware tiene." : `Ya tiene el ${estacion.version_firmware}.`;
    }
    if (estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota)) {
      return "Su firmware no se actualiza por WiFi: hay que flashearla una vez por USB.";
    }
    if (firmwareFallido(estacion.id, disponible.version)) return `${textoFirmwareFallido(disponible.version)} Para insistir, en su página de firmware.`;
    // Reiniciarla quita la pausa: puede haber alguien con las manos dentro (como la actualización sola).
    if (estado?.pausa?.activa) return "Está en pausa de mantenimiento: reiniciarla la quitaría.";
    if (estado?.prueba?.activa) return "Tiene una prueba de salida en marcha.";
    return null;
  }
  if (incompatible) return `${incompatible[0].toUpperCase()}${incompatible.slice(1)}.`;
  if (orden.accion === "perfil") {
    const actuales = consignasPuestas(vivo);
    if (!actuales) return null;
    const r = combinarYValidar(actuales, cambioParaCaja(actuales, orden.perfil.consignas));
    return r.ok ? null : `El perfil no vale para esta caja: ${r.detalles.map(mensajeDeDetalle).join("; ")}.`;
  }
  if (!tieneCapacidad(estacion, CAPACIDADES.pausa)) return "Su firmware no admite la pausa de mantenimiento.";
  if (orden.accion === "reanudar" && estado && !estado.pausa?.activa) return "No está en pausa.";
  return null;
}

/** «HR objetivo: 90 → 88 %», una por campo que cambia. */
function cambiosDePerfil(actuales: Consignas, perfil: Perfil): string[] {
  const r = combinarYValidar(actuales, cambioParaCaja(actuales, perfil.consignas));
  if (!r.ok) return [];
  return cambiosPendientes(valoresDesde(actuales), valoresDesde(r.consignas), camposDe(actuales)).map((c) => c.texto);
}

/** Lo que haría la orden en cada caja, con lo último que se sabe de ellas. No escribe nada. */
export async function preverLote(orden: OrdenLote, estaciones: readonly Estacion[]): Promise<PrevisionCaja[]> {
  const disponible = orden.accion === "firmware" ? firmwareDisponible() : null;
  return Promise.all(
    estaciones.map(async (estacion): Promise<PrevisionCaja> => {
      const { vivo, conexion } = await recolector().instantanea(estacion);
      const omitida = motivoOmitir(estacion, orden, vivo, disponible);
      const base = { id: estacion.id, nombre: estacion.nombre, omitida, cambios: [], notas: [], pideClave: false };
      if (omitida !== null) return base;
      const cambios: string[] = [];
      const notas: string[] = [];
      const { estado } = vivo;
      if (conexion === "desconectada") notas.push("Ahora no responde: se intentará igual.");
      if (orden.accion === "perfil") {
        const puestas = consignasPuestas(vivo);
        if (puestas) cambios.push(...cambiosDePerfil(puestas, orden.perfil));
        else notas.push("No se conocen sus consignas de ahora.");
        const { luz } = orden.perfil;
        if (luz && estado && !tieneLuz(estado)) {
          notas.push(`No tiene salida de luz: el horario del perfil (${textoHorarioLuz(luz)}) no se aplica.`);
        } else if (luz && vivo.funciones) {
          const ahora = horarioDePlaca(vivo.funciones.luz);
          if (!mismoHorario(ahora, luz)) cambios.push(`Horario de luz: ${textoHorarioLuz(ahora)} → ${textoHorarioLuz(luz)}`);
        } else if (luz) {
          notas.push(`Se pone también su horario de luz (${textoHorarioLuz(luz)}), si tiene salida de luz.`);
        }
        // El brillo de la luz común y las luces de colores, solo en una caja que los admita.
        const deLuz = vivo.funciones && estado && tieneLuz(estado) ? cambioDeLuzDePerfil(vivo.funciones, orden.perfil) : null;
        const brillo = orden.perfil.luz_brillo_pct ?? null;
        if (deLuz && deLuz.brillo !== null && deLuz.cambio?.luz?.brillo_pct !== undefined) {
          cambios.push(`Brillo de la luz: ${vivo.funciones!.luz.brillo_pct} % → ${deLuz.brillo} %`);
        } else if (brillo !== null && !vivo.funciones && estado && tieneLuz(estado) && tieneCapacidad(estacion, CAPACIDADES.luz_regulable)) {
          notas.push(`Se pone también el brillo de su luz (${brillo} %).`);
        }
        if (deLuz?.reparto && deLuz.cambio?.luces) cambios.push(`Luces: ${textoLucesDeCaja(vivo.funciones!)} → ${deLuz.reparto}`);
        else if (!vivo.funciones && estado && orden.perfil.luces && tiposDeLuces(Object.keys(estado.actuadores)).length > 0) {
          notas.push("Se pone también el brillo de cada luz del perfil, si su firmware las programa por separado.");
        }
        const umbral = orden.perfil.riego_umbral_pct ?? null;
        const puesto = vivo.funciones?.riego?.umbral_pct;
        if (umbral !== null && estado && !tieneRiego(estado)) {
          notas.push(`No lleva bomba de riego: el umbral del perfil (${umbral} %) no se aplica.`);
        } else if (umbral !== null && puesto !== undefined) {
          if (puesto !== umbral) cambios.push(`Umbral de riego: ${puesto} % → ${umbral} %`);
        } else if (umbral !== null) {
          notas.push(`Se pone también su umbral de riego (${umbral} %), si lleva bomba de riego.`);
        }
        if (estadoCiclo(estacion.id)) {
          notas.push("Tiene un ciclo día y noche en marcha: en el siguiente cambio de tramo volverá a sus consignas.");
        }
      } else if (orden.accion === "firmware") {
        cambios.push(`Firmware: ${estacion.version_firmware} → ${disponible!.version}`);
      } else {
        const queda = estado?.pausa?.activa ? minutos(estado.pausa.restante_s) : null;
        if (orden.accion === "reanudar") cambios.push(queda === null ? "Vuelve a regular" : `Vuelve a regular (le quedaban ${queda} min de pausa)`);
        else cambios.push(queda === null ? "Se apaga todo salvo las luces" : `Ya está en pausa (le quedan ${queda} min): solo se alarga`);
      }
      if (estado && fueraDeServicio(estado) && orden.accion !== "firmware") notas.push("Está fuera de servicio: no regula hasta reactivarla.");
      return { ...base, cambios, notas, pideClave: orden.accion === "firmware" && !estacion.tiene_clave_ota };
    }),
  );
}

const global_ = globalThis as unknown as { __setopsLotes?: Map<number, Lote> };
const lotes = (): Map<number, Lote> => (global_.__setopsLotes ??= new Map());

export function buscarLote(id: number): Lote | null {
  return lotes().get(id) ?? null;
}

/** El último despliegue de firmware, en marcha o terminado, o `null`. */
export function ultimoDespliegue(): Lote | null {
  return [...lotes().values()].filter((l) => l.accion === "firmware").at(-1) ?? null;
}

/** El despliegue de firmware en marcha: solo puede haber uno. */
export function despliegueEnMarcha(): Lote | null {
  return [...lotes().values()].find((l) => l.accion === "firmware" && !l.terminado) ?? null;
}

/** No sigue con las cajas que faltan; las que están a medias terminan. */
export function pararLote(id: number): boolean {
  const lote = buscarLote(id);
  if (!lote || lote.terminado) return false;
  lote.parado = true;
  return true;
}

function guardarLote(lote: Lote): void {
  const todos = lotes();
  todos.set(lote.id, lote);
  const viejos = [...todos.values()].filter((l) => l.terminado);
  for (const l of viejos.slice(0, Math.max(0, viejos.length - LOTES_RECORDADOS))) todos.delete(l.id);
}

export interface OpcionesLote {
  /** Tests: tiempos del envío del firmware y de la espera a que se confirme. */
  actualizacion?: OpcionesActualizacion;
  esperaConfirmacionMs?: number;
  intervaloConfirmacionMs?: number;
}

interface Resultado {
  estado: "hecho" | "fallo" | "omitida";
  mensaje: string;
  reintentar?: boolean;
  /** Firmware: la caja puede haber recibido el nuevo y no ha quedado funcionando con él. */
  malArranque?: boolean;
}

function detalleDe(orden: OrdenLote, disponible: FirmwareDisponible | null): string {
  if (orden.accion === "perfil") return `Perfil «${orden.perfil.nombre}»`;
  if (orden.accion === "pausar") return `Pausa de ${orden.minutos} min`;
  if (orden.accion === "reanudar") return "Fin de la pausa";
  return `Firmware ${disponible?.version ?? "?"}`;
}

/**
 * Espera a que la caja dé por bueno el firmware recién instalado (`ota.confirmado`, a los 60 s
 * de funcionar bien). `null` si lo confirma; si no, qué ha pasado: ha vuelto al anterior o ha
 * dejado de responder.
 */
async function esperarConfirmacion(estacion: Estacion, version: string, archivo: string, o: OpcionesLote): Promise<string | null> {
  const limite = Date.now() + (o.esperaConfirmacionMs ?? 180_000);
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  let responde = false;
  for (;;) {
    try {
      const info = await cliente.info();
      responde = true;
      if (info.version !== version) {
        const motivo = await motivoDeLaVuelta(cliente, info);
        anotarEvento(estacion.id, eventoNoArranca({ version, vuelveA: info.version, motivo, archivo }));
        actualizarIdentidad(estacion.id, info);
        return `Arrancó con el ${version}, pero en el minuto de prueba ha fallado${entreParentesis(motivo)} y la caja ha vuelto sola al ${info.version}. La caja funciona con normalidad.${consejoDe(motivo)}`;
      }
      if (info.ota?.confirmado) return null;
    } catch (e) {
      if (!(e instanceof ErrorEstacion)) throw e;
      responde = false;
    }
    if (Date.now() >= limite) {
      return responde
        ? `Funciona con el ${version}, pero no lo ha dado por bueno a tiempo.`
        : `Arrancó con el ${version}, pero ha dejado de responder.`;
    }
    await new Promise((ok) => setTimeout(ok, o.intervaloConfirmacionMs ?? 5_000));
  }
}

async function pasoFirmware(
  estacion: Estacion,
  orden: Extract<OrdenLote, { accion: "firmware" }>,
  disponible: FirmwareDisponible | null,
  o: OpcionesLote,
): Promise<Resultado> {
  const escrita = orden.claves?.get(estacion.id);
  if (!escrita && !estacion.tiene_clave_ota) {
    return { estado: "omitida", mensaje: "Falta su contraseña de actualización.", reintentar: true };
  }
  const r = await actualizarAlDisponible(estacion, escrita?.clave ?? null, { recolector: recolector(), ...o.actualizacion }, disponible);
  if (r.enviado) {
    // Un firmware nuevo puede traer otros ajustes: el panel los vuelve a leer.
    cacheAjustes().olvidar(estacion.id);
    const alDia = buscarEstacion(estacion.id);
    if (alDia) await recolector().sondearEstacion(alDia).catch(() => {});
  }
  if (!r.ok || !r.versionNueva) return { estado: "fallo", mensaje: r.mensaje, malArranque: r.enviado, reintentar: !r.noArranca };
  // La contraseña ha valido.
  if (escrita?.recordar) guardarClaveOta(estacion.id, escrita.clave);
  const mal = await esperarConfirmacion(estacion, r.versionNueva, disponible!.archivo, o);
  // Una versión que falló en la caja no se le vuelve a ofrecer: no hay nada que reintentar.
  if (mal) return { estado: "fallo", mensaje: mal, malArranque: true, reintentar: !firmwareFallido(estacion.id, r.versionNueva) };
  return { estado: "hecho", mensaje: `Funciona con el ${r.versionNueva} (antes ${r.versionAnterior}) y ha pasado el minuto de prueba.` };
}

/** Hace la orden en una caja, tras volver a mirar cómo está. */
async function hacerPaso(id: number, orden: OrdenLote, disponible: FirmwareDisponible | null, o: OpcionesLote): Promise<Resultado> {
  if (!buscarEstacion(id)) return { estado: "omitida", mensaje: "Ya no está dada de alta." };
  const vivo = await recolector().sondearDeNuevo(buscarEstacion(id)!).catch(() => undefined);
  const estacion = buscarEstacion(id);
  if (!estacion) return { estado: "omitida", mensaje: "Ya no está dada de alta." };
  const motivo = motivoOmitir(estacion, orden, vivo, disponible);
  if (motivo) return { estado: "omitida", mensaje: motivo };
  if (orden.accion === "firmware") return pasoFirmware(estacion, orden, disponible, o);
  if (orden.accion === "perfil") {
    const r = await aplicarConsignas(estacion, (actuales) => diferencias(actuales, cambioParaCaja(actuales, orden.perfil.consignas)), orden.perfil);
    const detalles = r.detalles.map(mensajeDeDetalle).join("; ");
    return { estado: r.ok ? "hecho" : "fallo", mensaje: detalles ? `${r.mensaje} ${detalles}.` : r.mensaje };
  }
  const r = await cambiarPausa(estacion, orden.accion === "reanudar" ? "reanudar" : { minutos: orden.minutos });
  return { estado: r.ok ? "hecho" : "fallo", mensaje: r.mensaje };
}

/**
 * Empieza la orden en esas cajas, en segundo plano, y devuelve el lote para seguirlo
 * (`buscarLote`) y una promesa de cuando acaba. `null` si es un despliegue de firmware y ya hay
 * otro en marcha.
 */
export function lanzarLote(orden: OrdenLote, estaciones: readonly Estacion[], o: OpcionesLote = {}): { lote: Lote; fin: Promise<void> } | null {
  if (orden.accion === "firmware" && despliegueEnMarcha()) return null;
  const disponible = orden.accion === "firmware" ? firmwareDisponible() : null;
  // La hora como id: tras reiniciar la web, una dirección vieja no abre un lote nuevo.
  let id = Date.now();
  while (lotes().has(id)) id++;
  const lote: Lote = {
    id,
    accion: orden.accion,
    detalle: detalleDe(orden, disponible),
    creado_s: Math.floor(Date.now() / 1000),
    terminado: false,
    parado: false,
    pasos: estaciones.map((e) => ({ id: e.id, nombre: e.nombre, estado: "pendiente", mensaje: null, reintentar: false })),
  };
  guardarLote(lote);

  const uno = async (paso: PasoLote): Promise<Resultado> => {
    paso.estado = "en_curso";
    let r: Resultado;
    try {
      r = await hacerPaso(paso.id, orden, disponible, o);
    } catch (e) {
      console.error(`[setops] Fallo en «${paso.nombre}» (${lote.detalle}): ${(e as Error).message}`);
      r = { estado: "fallo", mensaje: "No se ha podido por un error de la web.", malArranque: orden.accion === "firmware" };
    }
    paso.estado = r.estado;
    paso.mensaje = r.mensaje;
    paso.reintentar = r.reintentar ?? r.estado === "fallo";
    return r;
  };
  const sinIntentar = (mensaje: string) => {
    for (const p of lote.pasos) if (p.estado === "pendiente") Object.assign(p, { estado: "omitida", mensaje, reintentar: true });
  };
  const correr = async () => {
    const cola = [...lote.pasos];
    if (orden.accion === "firmware") {
      // La primera a la que se le llega a mandar decide; las que fallan antes (apagada, la
      // contraseña no vale) no dicen nada del firmware y se prueba con la siguiente.
      while (cola.length > 0 && !lote.parado) {
        const paso = cola.shift()!;
        const r = await uno(paso);
        if (r.malArranque) return sinIntentar(`No se ha tocado: «${paso.nombre}», la primera, no ha quedado bien con el firmware nuevo.`);
        if (r.estado === "hecho") break;
      }
    }
    const trabajador = async () => {
      while (cola.length > 0 && !lote.parado) await uno(cola.shift()!);
    };
    await Promise.all(Array.from({ length: orden.accion === "firmware" ? A_LA_VEZ_FIRMWARE : A_LA_VEZ }, trabajador));
    if (lote.parado) sinIntentar("No se ha tocado: el lote se paró antes.");
  };
  const fin = correr().finally(() => {
    lote.terminado = true;
  });
  return { lote, fin };
}
