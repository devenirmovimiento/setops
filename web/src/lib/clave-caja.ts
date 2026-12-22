// La contraseña de la caja (la de actualización: `POST /api/ota`, la prueba de salidas, el modo
// manual, la polaridad, la composición y, con la casilla del portal, el token de las
// escrituras), vista desde la web: si la caja la tiene, y cambiarla o quitarla con
// `PUT /api/clave` (docs/api.md, capacidad `cambiar_clave`) sin que lo que la web guarda de esa
// estación se quede atrás.
//
// La web guarda esa contraseña en dos sitios, los dos opcionales: `estaciones.clave_ota` (la
// actualización con un clic y sola, la prueba de salidas y el modo manual) y `estaciones.token`
// (las escrituras de una estación con `auth: "token"`). Al cambiarla, los dos pasan a la nueva;
// al quitarla, los dos se borran y «Actualizar sola» se apaga. La contraseña no sale de aquí
// hacia ninguna página, ningún evento ni ningún registro.

import type { DatabaseSync } from "node:sqlite";
import { ErrorEstacion } from "./api-estacion/cliente";
import { REGLAS_CLAVE, validarCambioClave, type ErroresClave, type RespuestaClave } from "./api-estacion/clave";
import { CAPACIDADES } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import {
  avisoIncompatible,
  claveOtaDe,
  clienteDe,
  guardarClaveOta,
  guardarToken,
  tieneCapacidad,
  tokenDe,
  type Estacion,
} from "./estaciones";
import { anotarEvento } from "./eventos";
import { TIMEOUT_PETICION_MS, type Conexion } from "./recolector";

/** Tipo del evento que deja un cambio de la contraseña de la caja desde la web. */
export const TIPO_EVENTO_CLAVE_CAJA = "clave_caja";

/** Lo que dura lo leído de `/api/info`: una contraseña cambiada en el portal tarda eso en verse. */
export const VIGENCIA_CLAVE_MS = 60_000;
/** Lo que dura un error: menos que el refresco de 5 s del panel. */
export const VIGENCIA_ERROR_CLAVE_MS = 4_000;

type Lector = (estacion: Estacion) => Promise<boolean | null>;

/** `ota.habilitado` de su `/api/info`; `null` si el firmware no lo dice (anterior al 0.3.0). */
const leerDeLaEstacion: Lector = async (estacion) =>
  (await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).info()).ota?.habilitado ?? null;

interface Entrada {
  direccion: string;
  leido: number | null;
  vigencia: number;
  resultado: Promise<boolean | null>;
}

/**
 * Si cada caja tiene contraseña, con caché en memoria como la de los ajustes
 * (ajustes-en-cache.ts): el panel se refresca cada 5 s y a la placa le llega como mucho una
 * petición por minuto y estación.
 */
export class CacheClave {
  private readonly entradas = new Map<number, Entrada>();

  constructor(
    private readonly leer: Lector = leerDeLaEstacion,
    private readonly reloj: () => number = Date.now,
  ) {}

  /** `true` o `false` si la caja lo dice; `null` si no contesta o no lo dice. */
  obtener(estacion: Estacion): Promise<boolean | null> {
    const ahora = this.reloj();
    const e = this.entradas.get(estacion.id);
    if (e && e.direccion === estacion.direccion && (e.leido === null || (ahora >= e.leido && ahora - e.leido < e.vigencia))) {
      return e.resultado;
    }
    const entrada: Entrada = { direccion: estacion.direccion, leido: null, vigencia: VIGENCIA_CLAVE_MS, resultado: Promise.resolve(null) };
    entrada.resultado = this.leer(estacion).then(
      (conClave) => {
        entrada.leido = this.reloj();
        return conClave;
      },
      () => {
        entrada.leido = this.reloj();
        entrada.vigencia = VIGENCIA_ERROR_CLAVE_MS;
        return null;
      },
    );
    this.entradas.set(estacion.id, entrada);
    return entrada.resultado;
  }

  /** Apunta lo que acaba de responder la caja a un cambio, sin volver a preguntarle. */
  apuntar(estacion: Pick<Estacion, "id" | "direccion">, conClave: boolean): void {
    this.entradas.set(estacion.id, {
      direccion: estacion.direccion,
      leido: this.reloj(),
      vigencia: VIGENCIA_CLAVE_MS,
      resultado: Promise.resolve(conClave),
    });
  }

  olvidar(estacionId?: number): void {
    if (estacionId === undefined) this.entradas.clear();
    else this.entradas.delete(estacionId);
  }
}

const global_ = globalThis as unknown as { __setopsCacheClave?: CacheClave };

/** La caché del proceso, compartida entre peticiones y recargas en desarrollo. */
export function cacheClave(): CacheClave {
  global_.__setopsCacheClave ??= new CacheClave();
  return global_.__setopsCacheClave;
}

/**
 * Qué se puede hacer con la contraseña de la caja desde la web:
 * - `sin_leer`: aún no se sabe qué firmware lleva (alta anterior a `capacidades`).
 * - `sin_capacidad`: su firmware no tiene `PUT /api/clave` (anterior al 0.30.0).
 * - `incompatible`: la web no entiende la versión de su API y no le envía cambios.
 * - `desconectada`: no responde.
 * - `sin_clave`: la caja no tiene contraseña; ponerla es cosa del portal.
 * - `con_clave`: se puede cambiar o quitar.
 * - `no_se_sabe`: responde al sondeo, pero no ha dicho si la tiene: se deja intentar.
 */
export type SituacionClave = "sin_leer" | "sin_capacidad" | "incompatible" | "desconectada" | "sin_clave" | "con_clave" | "no_se_sabe";

export interface EstadoClaveCaja {
  situacion: SituacionClave;
  /** La caja tiene contraseña (`ota.habilitado`); `null` si no se sabe. */
  conClave: boolean | null;
  /** La contraseña protege también los cambios (`auth: "token"`). */
  protegeCambios: boolean;
  /** La web tiene guardada la contraseña (como contraseña de actualización o como token). */
  guardada: boolean;
}

/** La situación, a partir de lo que ya se sabe; sin preguntar a la caja. */
export function situacionClave(
  estacion: Pick<Estacion, "capacidades" | "version_api">,
  conexion: Conexion,
  conClave: boolean | null,
): SituacionClave {
  if (estacion.capacidades === null) return "sin_leer";
  if (!tieneCapacidad(estacion, CAPACIDADES.cambiar_clave)) return "sin_capacidad";
  if (avisoIncompatible(estacion)) return "incompatible";
  if (conexion === "desconectada") return "desconectada";
  return conClave === null ? "no_se_sabe" : conClave ? "con_clave" : "sin_clave";
}

/** Lo que enseña «Contraseña de la caja» en el panel: pregunta a la caja solo si le puede servir. */
export async function estadoClaveDelPanel(estacion: Estacion, conexion: Conexion): Promise<EstadoClaveCaja> {
  const sePregunta = conexion !== "desconectada" && tieneCapacidad(estacion, CAPACIDADES.ota);
  const conClave = sePregunta ? await cacheClave().obtener(estacion) : null;
  return {
    situacion: situacionClave(estacion, conexion, conClave),
    conClave,
    protegeCambios: estacion.auth === "token",
    guardada: estacion.tiene_clave_ota || estacion.tiene_token,
  };
}

export interface ResultadoClave {
  ok: boolean;
  mensaje: string;
  /** Lo que va en un campo del formulario. */
  errores: ErroresClave;
  /** El código del error (de la estación o de la web), para quien no pinta campos. */
  codigo?: string;
}

export interface OpcionesClave {
  db?: DatabaseSync;
  cache?: CacheClave;
}

const fallo = (mensaje: string, errores: ErroresClave = {}, codigo?: string): ResultadoClave => ({
  ok: false,
  mensaje,
  errores,
  ...(codigo ? { codigo } : {}),
});

/** La contraseña con la que se pide el cambio: la escrita o, sin ella, la que guarda la web. */
function actualDe(estacion: Estacion, escrita: string, db: DatabaseSync): string | null {
  return escrita || claveOtaDe(estacion.id, db) || tokenDe(estacion.id, db);
}

/** Lo que no deja ni intentarlo, o `null`. */
function impedimento(estacion: Estacion, nada: string): ResultadoClave | null {
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`${nada}: ${incompatible}.`, {}, "api_incompatible");
  if (!tieneCapacidad(estacion, CAPACIDADES.cambiar_clave)) {
    return fallo(
      `${nada}: el firmware de esta estación no admite cambiar la contraseña desde la web (llega con el 0.30.0). Actualízalo, o cámbiala en el portal de la placa (botón BOOT 3 s).`,
      {},
      "sin_capacidad",
    );
  }
  return null;
}

/** El error de la estación, dicho en su campo. Ningún mensaje lleva una contraseña. */
function deError(e: unknown, estacion: Estacion, nada: string, escrita: boolean, cache: CacheClave): ResultadoClave {
  if (!(e instanceof ErrorEstacion)) {
    // Sin el error entero en el registro: la petición llevaba las contraseñas.
    console.error(`[setops] Fallo al cambiar la contraseña de ${estacion.nombre}: ${(e as Error)?.name ?? "error"}`);
    return fallo(`${nada} por un error de la web.`, {}, "error_web");
  }
  switch (e.codigo) {
    case "no_autorizado":
      return fallo(
        `${nada}: la caja no ha aceptado la contraseña actual.`,
        {
          actual: escrita
            ? "No es la contraseña actual de la caja."
            : "La que la web tiene guardada ya no es la de la caja: escribe la actual.",
        },
        e.codigo,
      );
    case "demasiados_intentos":
      return fallo(
        `${nada}: demasiados intentos seguidos con una contraseña que no era.`,
        { actual: "La caja no admite otro intento durante un minuto. Espera y vuelve a probar, con la buena." },
        e.codigo,
      );
    case "clave_invalida":
      return fallo(`${nada}: la caja no admite esa contraseña nueva.`, { nueva: `La caja no la admite. ${REGLAS_CLAVE}` }, e.codigo);
    case "clave_desactivada":
      cache.apuntar(estacion, false);
      return fallo(
        `${nada}: la caja no tiene contraseña, así que no hay nada que cambiar desde aquí. Se pone en el portal de la placa (botón BOOT 3 s).`,
        {},
        e.codigo,
      );
    case "no_encontrado":
      return fallo(`${nada}: el firmware de esta estación no admite cambiar la contraseña desde la web. Actualízalo.`, {}, "sin_capacidad");
    default:
      return fallo(`${nada}: ${e.message.replace(/\.$/, "")}.`, {}, e.codigo);
  }
}

function anotar(estacion: Estacion, quitada: boolean, db: DatabaseSync): void {
  try {
    anotarEvento(
      estacion.id,
      {
        tipo: TIPO_EVENTO_CLAVE_CAJA,
        gravedad: "info",
        mensaje: quitada
          ? "Contraseña de la caja quitada desde la web: sin actualización por WiFi, prueba de salidas, modo manual ni protección de los cambios"
          : "Contraseña de la caja cambiada desde la web",
        datos: { quitada },
      },
      undefined,
      db,
    );
  } catch (e) {
    console.error(`[setops] No se ha podido anotar el cambio de contraseña: ${(e as Error).message}`);
  }
}

/** Deja en la tabla el `auth` que acaba de decir la caja, sin esperar al siguiente `/api/info`. */
function apuntarAuth(estacionId: number, auth: string, db: DatabaseSync): void {
  db.prepare("UPDATE estaciones SET auth = ?, actualizada_en = ? WHERE id = ?").run(auth, new Date().toISOString(), estacionId);
}

/**
 * Cambia la contraseña de la caja. `actual` vacía es «la que guarda la web». Si la caja la
 * acepta, la web guarda la nueva donde tenía la anterior (contraseña de actualización y token),
 * para que la actualización, la prueba de salidas, el modo manual y los cambios sigan
 * funcionando; si no tenía ninguna guardada, solo con `recordar`.
 */
export async function cambiarClaveDeLaCaja(
  estacion: Estacion,
  v: { actual: string; nueva: string; repetir: string; recordar?: boolean },
  opciones: OpcionesClave = {},
): Promise<ResultadoClave> {
  const db = opciones.db ?? dbCompartida();
  const cache = opciones.cache ?? cacheClave();
  const nada = "No se ha cambiado nada";
  const impide = impedimento(estacion, nada);
  if (impide) return impide;
  const errores = validarCambioClave(v);
  const actual = actualDe(estacion, v.actual, db);
  if (!actual && !errores.actual) errores.actual = "Escribe la contraseña actual de la caja: la web no la tiene guardada.";
  if (Object.keys(errores).length > 0) return fallo(`${nada}: revisa lo marcado.`, errores, "formulario");
  if (v.nueva === actual) return fallo(`${nada}.`, { nueva: "Es la misma que la actual." }, "formulario");

  let respuesta: RespuestaClave;
  try {
    respuesta = await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).cambiarClave(v.nueva, actual!);
  } catch (e) {
    return deError(e, estacion, nada, Boolean(v.actual), cache);
  }
  // La caja ya pide la nueva: lo que la web guardaba con la anterior pasa a ella.
  const teniaClave = claveOtaDe(estacion.id, db) !== null;
  const teniaToken = tokenDe(estacion.id, db) !== null;
  const recordar = v.recordar === true;
  if (teniaClave || recordar) guardarClaveOta(estacion.id, v.nueva, db);
  if (teniaToken || (recordar && respuesta.auth === "token")) guardarToken(estacion.id, v.nueva, db);
  apuntarAuth(estacion.id, respuesta.auth, db);
  cache.apuntar(estacion, respuesta.ota.habilitado);
  anotar(estacion, false, db);
  const laGuarda = teniaClave || recordar;
  return {
    ok: true,
    mensaje: laGuarda
      ? `Contraseña de «${estacion.nombre}» cambiada. La web ha guardado la nueva: la actualización, la prueba de salidas y el modo manual siguen funcionando.`
      : `Contraseña de «${estacion.nombre}» cambiada. La web no la guarda: habrá que escribirla para actualizar, probar salidas o usar el modo manual.`,
    errores: {},
  };
}

/**
 * Quita la contraseña de la caja (`"nueva": null`). Si la caja lo acepta, la web borra la que
 * tenía guardada (también como token) y apaga «Actualizar sola» de esa estación.
 */
export async function quitarClaveDeLaCaja(estacion: Estacion, v: { actual: string }, opciones: OpcionesClave = {}): Promise<ResultadoClave> {
  const db = opciones.db ?? dbCompartida();
  const cache = opciones.cache ?? cacheClave();
  const nada = "No se ha quitado nada";
  const impide = impedimento(estacion, nada);
  if (impide) return impide;
  const errores = validarCambioClave({ actual: v.actual, nueva: "relleno-valido", repetir: "relleno-valido" });
  const actual = actualDe(estacion, v.actual, db);
  if (!actual && !errores.actual) errores.actual = "Escribe la contraseña actual de la caja: la web no la tiene guardada.";
  if (errores.actual) return fallo(`${nada}: ${errores.actual}`, { actual: errores.actual }, "formulario");

  try {
    const respuesta = await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).cambiarClave(null, actual!);
    apuntarAuth(estacion.id, respuesta.auth, db);
    cache.apuntar(estacion, respuesta.ota.habilitado);
  } catch (e) {
    return deError(e, estacion, nada, Boolean(v.actual), cache);
  }
  // `guardarClaveOta(null)` apaga también la actualización automática.
  guardarClaveOta(estacion.id, null, db);
  guardarToken(estacion.id, null, db);
  anotar(estacion, true, db);
  return {
    ok: true,
    mensaje: `«${estacion.nombre}» ya no tiene contraseña. La web ha borrado la que guardaba y ya no la actualiza sola.`,
    errores: {},
  };
}
