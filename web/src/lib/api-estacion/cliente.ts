// Cliente tipado de la API HTTP de la estación (docs/api.md).
// Solo se usa desde el servidor: la estación no envía cabeceras CORS.

import {
  IDS_SONDAS_AGUA,
  PUNTOS_AGUA,
  type CalibracionAgua,
  type CalibracionesAgua,
  type IdSondaAgua,
  type PeticionCalibracionAgua,
  type PuntoAgua,
  type ResultadoCalibracionAgua,
} from "./agua";
import { normalizarMac, urlBase } from "./direccion";
import { leerSalidasActivasBajo } from "./ajustes";
import { esConmutador, idSalidaValido } from "./composicion";
import { combinarYValidar, parteDeLaCaja } from "./consignas";
import { horaDeMinuto } from "../tramos";
import { CAMPOS_HISTORIAL, CAMPO_CLIMA_2_HUMEDAD, CAMPO_CLIMA_2_TEMPERATURA } from "./historial";
import { MODELOS_CLIMA_2, SITIOS_CLIMA } from "./modelos-sensor";
import { esOrdenFrio } from "./frio";
import { MODOS_RIEGO } from "./riego";
import { esOrdenSecado } from "./secado";
import { IDS_SONDAS_SUELO, esSondaSuelo, type CalibracionSuelo, type CalibracionesSuelo, type IdSondaSuelo } from "./suelo";
import { leerRespuestaClave, type RespuestaClave } from "./clave";
import { esModoManual } from "./manual";
import { mensajeConNvs } from "./nvs";
import {
  CAPACIDAD_REGISTRO,
  IDS_ACTUADOR,
  IDS_SENSOR_PLACA,
  IDS_SENSOR_OPCIONAL,
  LUGARES_SONDA,
  TIPOS_FALLO_SENSOR,
  PIN_MAXIMO,
  apiCompatible,
  motivoIncompatible,
  type Ajustes,
  type AjustesParciales,
  type CalibracionCo2,
  type CambioComposicion,
  type CambioNombre,
  type CicloPlaca,
  type EstadoCicloPlaca,
  type EstadoHumedadObjetivo,
  MODOS_HUMEDAD,
  type ModoHumedad,
  type ComposicionEstacion,
  type Consignas,
  type ConsignasParciales,
  type CuerpoError,
  type DetalleError,
  type Diagnostico,
  type EstadoActuador,
  type EstadoEstacion,
  type FalloSensor,
  type FichaPlaca,
  type FuncionesEstacion,
  type FuncionesParciales,
  type HistorialEstacion,
  type HoraPlaca,
  type EstadoRellenado,
  type EstadoCo2,
  type EstadoRiego,
  type NivelBandeja,
  type ParamCo2,
  type ParamFrio,
  type ParamRiego,
  type ParamSecado,
  type PeticionHora,
  type InfoEstacion,
  type InfoOta,
  type ModelosDeInfo,
  type IdActuador,
  type MuestraHistorial,
  type LecturaBh1750,
  type EstadoAireExterior,
  type EstadoDesacuerdoClima,
  type LecturaClima2,
  type ModeloClima2,
  type SitioClima,
  type LecturaEc,
  type LecturaPh,
  type LecturaSuelo,
  type LecturaSustrato,
  type CambioLuces,
  type CambioManual,
  type LucesAMano,
  type EstadoAutoajuste,
  type ModosManual,
  type NivelDeposito,
  type NvsPlaca,
  type Pausa,
  type Prueba,
  type RecuperacionRed,
  type RedPlaca,
  type RegistroArranques,
  type SalidaComposicion,
  type SalidaPlaca,
  type SensorPlaca,
  type Servicio,
  type TipoFalloSensor,
} from "./tipos";

/**
 * Error al hablar con una estación. `codigo` es el de la API (`consigna_invalida`,
 * `ajuste_invalido`, `pausa_invalida`, `no_preparado`, `ocupado`…) o uno de la web: `sin_conexion`, `tiempo_agotado`,
 * `respuesta_invalida`, `api_incompatible`. `no_autorizado` (401) lleva un mensaje de la web
 * que dice si falta el token de la estación o si el guardado ya no vale.
 */
export class ErrorEstacion extends Error {
  constructor(
    public readonly codigo: string,
    mensaje: string,
    public readonly estadoHttp: number | null = null,
    public readonly detalles: DetalleError[] = [],
  ) {
    super(mensaje);
    this.name = "ErrorEstacion";
  }
}

export interface OpcionesCliente {
  /** Milisegundos antes de abandonar una petición. Por defecto 4000. */
  timeoutMs?: number;
  /** Para tests. */
  fetch?: typeof fetch;
  /**
   * Versión de la API que se conoce de la estación (`estaciones.version_api`). Si está
   * fuera de `API_MINIMA`..`VERSION_API`, las escrituras fallan con `api_incompatible`
   * sin llegar a enviarse.
   */
  versionApi?: number | null;
  /**
   * Token de la estación (`estaciones.token`). Solo viaja en las escrituras, como
   * `Authorization: Bearer`; las lecturas no lo llevan. No aparece en ningún error.
   */
  token?: string | null;
  /**
   * La estación anuncia la capacidad `ciclo` (el ciclo día y noche de las consignas vive en la
   * placa): `consignas()` devuelve las del tramo en vigor y `cambiarConsignas()` cambia esas,
   * que es lo que ve y toca una persona. `clienteDe` lo pone solo.
   */
  ciclo?: boolean;
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function esCuerpoError(v: unknown): v is CuerpoError {
  return esObjeto(v) && esObjeto(v.error) && typeof v.error.codigo === "string";
}

function comprobarInfo(v: unknown): InfoEstacion {
  if (
    !esObjeto(v) ||
    typeof v.nombre !== "string" ||
    typeof v.mac !== "string" ||
    typeof v.version !== "string" ||
    typeof v.api !== "number"
  ) {
    throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/info no tiene la forma esperada");
  }
  const mac = normalizarMac(v.mac);
  if (!mac) throw new ErrorEstacion("respuesta_invalida", `MAC no válida en /api/info: ${v.mac}`);
  // Desde el firmware 0.3.0. Sin `ota`, la estación no se puede actualizar por WiFi.
  let ota: InfoOta | undefined;
  if (esObjeto(v.ota) && typeof v.ota.habilitado === "boolean") {
    ota = {
      habilitado: v.ota.habilitado,
      particion: typeof v.ota.particion === "string" ? v.ota.particion : null,
      // Si no lo dice, se da por confirmado: es lo que pasa casi siempre.
      confirmado: typeof v.ota.confirmado === "boolean" ? v.ota.confirmado : true,
    };
  }
  // Desde el firmware 0.38.0. Solo informa: si no se entiende, como si no viniera.
  let sensores: ModelosDeInfo | undefined;
  if (esObjeto(v.sensores) && esObjeto(v.sensores.sht45) && typeof v.sensores.sht45.modelo === "string") {
    const co2 = esObjeto(v.sensores.scd40) ? v.sensores.scd40.modelo : null;
    sensores = { sht45: { modelo: v.sensores.sht45.modelo }, scd40: { modelo: typeof co2 === "string" ? co2 : null } };
  }
  return {
    nombre: v.nombre,
    mac,
    version: v.version,
    api: v.api,
    hardware: typeof v.hardware === "string" ? v.hardware : "",
    auth: typeof v.auth === "string" ? v.auth : "ninguna",
    // Los firmwares anteriores no la mandan: sin ella no se ofrece nada opcional.
    capacidades: Array.isArray(v.capacidades)
      ? v.capacidades.filter((c): c is string => typeof c === "string")
      : [],
    ...(ota ? { ota } : {}),
    ...(sensores ? { sensores } : {}),
  };
}

/**
 * Falla al validar una respuesta: se convierte en `respuesta_invalida` con la ruta del
 * campo que no vale. Lo desconocido se ignora; lo que falta o no es del tipo esperado no.
 */
class CampoInvalido extends Error {}

function campo(o: Record<string, unknown>, nombre: string, ruta: string): unknown {
  if (!(nombre in o)) throw new CampoInvalido(`falta ${ruta}${nombre}`);
  return o[nombre];
}

function objeto(o: Record<string, unknown>, nombre: string, ruta = ""): Record<string, unknown> {
  const v = campo(o, nombre, ruta);
  if (!esObjeto(v)) throw new CampoInvalido(`${ruta}${nombre} no es un objeto`);
  return v;
}

function numero(o: Record<string, unknown>, nombre: string, ruta = ""): number {
  const v = campo(o, nombre, ruta);
  if (typeof v !== "number" || !Number.isFinite(v)) throw new CampoInvalido(`${ruta}${nombre} no es un número`);
  return v;
}

function numeroONulo(o: Record<string, unknown>, nombre: string, ruta = ""): number | null {
  const v = campo(o, nombre, ruta);
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new CampoInvalido(`${ruta}${nombre} no es un número ni null`);
  }
  return v;
}

function texto(o: Record<string, unknown>, nombre: string, ruta = ""): string {
  const v = campo(o, nombre, ruta);
  if (typeof v !== "string") throw new CampoInvalido(`${ruta}${nombre} no es un texto`);
  return v;
}

function booleano(o: Record<string, unknown>, nombre: string, ruta = ""): boolean {
  const v = campo(o, nombre, ruta);
  if (typeof v !== "boolean") throw new CampoInvalido(`${ruta}${nombre} no es true ni false`);
  return v;
}

/** Un texto que tiene que ser uno de `valores`. */
function unoDe<T extends string>(o: Record<string, unknown>, nombre: string, valores: readonly string[], ruta = ""): T {
  const v = campo(o, nombre, ruta);
  if (typeof v !== "string" || !valores.includes(v)) throw new CampoInvalido(`${ruta}${nombre} no es ${valores.join(", ")}`);
  return v as T;
}

function validar<T>(ruta: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof CampoInvalido) {
      throw new ErrorEstacion("respuesta_invalida", `La respuesta de ${ruta} no tiene la forma esperada: ${e.message}`);
    }
    throw e;
  }
}

function leerActuador(a: Record<string, unknown>, ruta: string): EstadoActuador {
  const actuador: EstadoActuador = {
    instalado: booleano(a, "instalado", ruta),
    encendido: booleano(a, "encendido", ruta),
    motivo: texto(a, "motivo", ruta),
    encendido_s: numero(a, "encendido_s", ruta),
    bloqueo_restante_s: numero(a, "bloqueo_restante_s", ruta),
  };
  if ("potencia_pct" in a) actuador.potencia_pct = numero(a, "potencia_pct", ruta);
  // Opcional: solo lo mandan los firmwares con la capacidad `salidas_extra`.
  if ("funcion" in a && a.funcion !== null) actuador.funcion = texto(a, "funcion", ruta);
  // Opcional: solo lo mandan los firmwares con la capacidad `prueba`.
  if ("salida" in a && a.salida !== null) {
    const s = objeto(a, "salida", ruta);
    const nivel = texto(s, "nivel", `${ruta}salida.`);
    if (nivel !== "alto" && nivel !== "bajo") throw new CampoInvalido(`${ruta}salida.nivel no es alto ni bajo`);
    actuador.salida = {
      pin: numero(s, "pin", `${ruta}salida.`),
      activo_bajo: booleano(s, "activo_bajo", `${ruta}salida.`),
      nivel,
    };
  }
  return actuador;
}

function leerPrueba(p: Record<string, unknown>, ruta: string): Prueba {
  const actuador = campo(p, "actuador", ruta);
  if (actuador !== null && typeof actuador !== "string") {
    throw new CampoInvalido(`${ruta}actuador no es un texto ni null`);
  }
  return { activa: booleano(p, "activa", ruta), actuador, restante_s: numero(p, "restante_s", ruta) };
}

function leerPausa(p: Record<string, unknown>, ruta: string): Pausa {
  return { activa: booleano(p, "activa", ruta), restante_s: numero(p, "restante_s", ruta) };
}

function leerHora(h: Record<string, unknown>, ruta: string): HoraPlaca {
  const valida = booleano(h, "valida", ruta);
  const cambioCrudo = campo(h, "cambio", ruta);
  let cambio: HoraPlaca["cambio"] = null;
  if (cambioCrudo !== null) {
    if (!esObjeto(cambioCrudo)) throw new CampoInvalido(`${ruta}cambio no es un objeto ni null`);
    cambio = { epoch_s: numero(cambioCrudo, "epoch_s", `${ruta}cambio.`), desfase_min: numero(cambioCrudo, "desfase_min", `${ruta}cambio.`) };
  }
  const hora: HoraPlaca = {
    valida,
    epoch_s: numeroONulo(h, "epoch_s", ruta),
    desfase_min: numeroONulo(h, "desfase_min", ruta),
    minuto_del_dia: numeroONulo(h, "minuto_del_dia", ruta),
    edad_s: numeroONulo(h, "edad_s", ruta),
    cambio,
  };
  // Opcional: los firmwares anteriores al 0.25.0 no lo mandan.
  if ("origen" in h) {
    const origen = h.origen;
    if (origen !== null && origen !== "web" && origen !== "restaurada") {
      throw new CampoInvalido(`${ruta}origen no es "web", "restaurada" ni null`);
    }
    hora.origen = origen;
  }
  // Con hora, los cuatro números van; sin ella, ninguno.
  if (valida && (hora.epoch_s === null || hora.desfase_min === null || hora.minuto_del_dia === null || hora.edad_s === null)) {
    throw new CampoInvalido(`${ruta}valida es true y falta algún dato de la hora`);
  }
  return hora;
}

/** Cada luz con su modo, lo que le queda y su brillo. */
function leerLuces(v: Record<string, unknown>, ruta: string): LucesAMano {
  return Object.fromEntries(
    Object.keys(v).map((id) => {
      const l = objeto(v, id, ruta);
      const donde = `${ruta}${id}.`;
      const modo = campo(l, "modo", donde);
      if (!esModoManual(modo)) throw new CampoInvalido(`${donde}modo no es auto, encendido ni apagado`);
      return [id, { modo, restante_s: numero(l, "restante_s", donde), brillo_pct: numeroONulo(l, "brillo_pct", donde) }];
    }),
  );
}

/** Las cuatro de siempre con su modo; lo que no es una de ellas se ignora. */
function leerManual(m: Record<string, unknown>, ruta: string): ModosManual {
  const modos = {} as ModosManual;
  for (const id of IDS_ACTUADOR) {
    const v = campo(m, id, ruta);
    if (!esModoManual(v)) throw new CampoInvalido(`${ruta}${id} no es auto, encendido ni apagado`);
    modos[id] = v;
  }
  return modos;
}

function leerAutoajuste(a: Record<string, unknown>, ruta: string): EstadoAutoajuste {
  return {
    activo: booleano(a, "activo", ruta),
    ganancia_pct_s: numero(a, "ganancia_pct_s", ruta),
    aprendida: booleano(a, "aprendida", ruta),
    ciclos: enteroNoNegativo(campo(a, "ciclos", ruta), `${ruta}ciclos`),
    rafaga_s: enteroNoNegativo(campo(a, "rafaga_s", ruta), `${ruta}rafaga_s`),
  };
}

function leerNvs(n: Record<string, unknown>, ruta: string): NvsPlaca {
  const entradas = (nombre: string): number | null => {
    const v = campo(n, nombre, ruta);
    return v === null ? null : enteroNoNegativo(v, `${ruta}${nombre}`);
  };
  const error = campo(n, "ultimo_error", ruta);
  let ultimo_error: NvsPlaca["ultimo_error"] = null;
  if (error !== null) {
    if (!esObjeto(error)) throw new CampoInvalido(`${ruta}ultimo_error no es un objeto ni null`);
    const r = `${ruta}ultimo_error.`;
    ultimo_error = {
      codigo: texto(error, "codigo", r),
      clave: texto(error, "clave", r),
      hace_s: enteroNoNegativo(campo(error, "hace_s", r), `${r}hace_s`),
    };
  }
  return {
    entradas_usadas: entradas("entradas_usadas"),
    entradas_libres: entradas("entradas_libres"),
    entradas_total: entradas("entradas_total"),
    ultimo_error,
  };
}

/** Las caídas de la WiFi de `red` en `GET /api/placa`: los cuatro campos van juntos. */
function leerCaidasRed(
  red: Record<string, unknown>,
  ruta: string,
): Required<Pick<RedPlaca, "caidas" | "ultima_caida_s" | "sin_red_s" | "portales_sin_red">> {
  const ultima = campo(red, "ultima_caida_s", ruta);
  return {
    caidas: enteroNoNegativo(campo(red, "caidas", ruta), `${ruta}caidas`),
    ultima_caida_s: ultima === null ? null : enteroNoNegativo(ultima, `${ruta}ultima_caida_s`),
    sin_red_s: enteroNoNegativo(campo(red, "sin_red_s", ruta), `${ruta}sin_red_s`),
    portales_sin_red: enteroNoNegativo(campo(red, "portales_sin_red", ruta), `${ruta}portales_sin_red`),
  };
}

/** `red.recuperacion` de `GET /api/placa` (capacidad `recuperacion_red`). */
function leerRecuperacionRed(red: Record<string, unknown>): RecuperacionRed {
  const ruta = "red.recuperacion.";
  const r = objeto(red, "recuperacion", "red.");
  const cuenta = (o: Record<string, unknown>, nombre: string, donde: string) => enteroNoNegativo(campo(o, nombre, donde), `${donde}${nombre}`);
  const error = (o: Record<string, unknown>, donde: string) => {
    if (campo(o, "ultimo_error", donde) === null) return null;
    const eo = objeto(o, "ultimo_error", donde);
    return { codigo: cuenta(eo, "codigo", `${donde}ultimo_error.`), clase: texto(eo, "clase", `${donde}ultimo_error.`) };
  };
  const l = campo(r, "ultima_larga", ruta) === null ? null : objeto(r, "ultima_larga", ruta);
  const enLarga = `${ruta}ultima_larga.`;
  return {
    reintentos: cuenta(r, "reintentos", ruta),
    reinicios_radio: cuenta(r, "reinicios_radio", ruta),
    clientes_portal: cuenta(r, "clientes_portal", ruta),
    ultimo_error: error(r, ruta),
    ultima_larga: l && {
      sin_red_s: cuenta(l, "sin_red_s", enLarga),
      reintentos: cuenta(l, "reintentos", enLarga),
      reinicios_radio: cuenta(l, "reinicios_radio", enLarga),
      reinicios_placa: cuenta(l, "reinicios_placa", enLarga),
      clientes_portal: cuenta(l, "clientes_portal", enLarga),
      ultimo_error: error(l, enLarga),
      resuelta_con: textoONulo(l, "resuelta_con", enLarga),
    },
  };
}

function leerRellenado(r: Record<string, unknown>, ruta: string): EstadoRellenado {
  const causa = campo(r, "causa", ruta);
  if (causa !== null && typeof causa !== "string") throw new CampoInvalido(`${ruta}causa no es un texto ni null`);
  return {
    estado: texto(r, "estado", ruta),
    causa,
    llenando_s: numero(r, "llenando_s", ruta),
    llenados_24h: numero(r, "llenados_24h", ruta),
    espera_s: numero(r, "espera_s", ruta),
  };
}

function leerRiego(r: Record<string, unknown>, ruta: string): EstadoRiego {
  const causa = campo(r, "causa", ruta);
  if (causa !== null && typeof causa !== "string") throw new CampoInvalido(`${ruta}causa no es un texto ni null`);
  return {
    estado: texto(r, "estado", ruta),
    modo: texto(r, "modo", ruta),
    causa,
    regando_s: numero(r, "regando_s", ruta),
    segundos_hoy: numero(r, "segundos_hoy", ruta),
    max_dia_s: numero(r, "max_dia_s", ruta),
    tope_diario: booleano(r, "tope_diario", ruta),
    espera_s: numero(r, "espera_s", ruta),
    ultimo_hace_s: numeroONulo(r, "ultimo_hace_s", ruta),
    riegos_sin_subida: numero(r, "riegos_sin_subida", ruta),
  };
}

function leerCo2(c: Record<string, unknown>, ruta: string): EstadoCo2 {
  const causa = campo(c, "causa", ruta);
  if (causa !== null && typeof causa !== "string") throw new CampoInvalido(`${ruta}causa no es un texto ni null`);
  return {
    estado: texto(c, "estado", ruta),
    causa,
    abierta_s: numero(c, "abierta_s", ruta),
    segundos_hoy: numero(c, "segundos_hoy", ruta),
    max_dia_s: numero(c, "max_dia_s", ruta),
    tope_diario: booleano(c, "tope_diario", ruta),
    litros_hoy: numeroONulo(c, "litros_hoy", ruta),
    espera_s: numero(c, "espera_s", ruta),
    pulsos_sin_subida: numero(c, "pulsos_sin_subida", ruta),
    peligro: booleano(c, "peligro", ruta),
  };
}

/** Valida `/api/estado` y devuelve solo los campos que conoce la web, con sus tipos. */
export function comprobarEstado(v: unknown): EstadoEstacion {
  return validar("/api/estado", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const sensores = objeto(v, "sensores");
    const sht = objeto(sensores, "sht45", "sensores.");
    // Opcional: solo lo mandan los firmwares con la capacidad `correccion_sht45`.
    const medido = "medido" in sht ? objeto(sht, "medido", "sensores.sht45.") : null;
    const scd = objeto(sensores, "scd40", "sensores.");
    const control = objeto(v, "control");
    const actuadoresCrudos = objeto(v, "actuadores");

    const actuadores: Record<string, EstadoActuador> = {};
    for (const id of IDS_ACTUADOR) {
      actuadores[id] = leerActuador(objeto(actuadoresCrudos, id, "actuadores."), `actuadores.${id}.`);
    }
    // Actuadores que la web aún no conoce (p. ej. `ventilador_int`): se muestran si
    // tienen la forma de un actuador y se ignoran si no.
    for (const [id, a] of Object.entries(actuadoresCrudos)) {
      if (id in actuadores || !esObjeto(a)) continue;
      try {
        actuadores[id] = leerActuador(a, `actuadores.${id}.`);
      } catch (e) {
        if (!(e instanceof CampoInvalido)) throw e;
      }
    }

    const fallosCrudos = campo(v, "fallos", "");
    if (!Array.isArray(fallosCrudos)) throw new CampoInvalido("fallos no es una lista");
    const fallos: FalloSensor[] = fallosCrudos.map((f, i) => {
      const ruta = `fallos[${i}].`;
      if (!esObjeto(f)) throw new CampoInvalido(`${ruta.slice(0, -1)} no es un objeto`);
      return {
        sensor: texto(f, "sensor", ruta),
        codigo: texto(f, "codigo", ruta),
        mensaje: texto(f, "mensaje", ruta),
        desde_s: numero(f, "desde_s", ruta),
      };
    });

    let mac: string | undefined;
    if ("mac" in v && v.mac !== null) {
      const cruda = texto(v, "mac");
      mac = normalizarMac(cruda) ?? undefined;
      if (!mac) throw new CampoInvalido(`mac no es una MAC: ${cruda}`);
    }

    // Opcional: los firmwares sin la capacidad `diagnostico` no lo mandan. Si viene,
    // tiene que tener su forma.
    let diagnostico: Diagnostico | undefined;
    if ("diagnostico" in v && v.diagnostico !== null) {
      const d = objeto(v, "diagnostico");
      diagnostico = {
        motivo_reinicio: texto(d, "motivo_reinicio", "diagnostico."),
        memoria_libre_bytes: numero(d, "memoria_libre_bytes", "diagnostico."),
        memoria_minima_bytes: numero(d, "memoria_minima_bytes", "diagnostico."),
        ciclo_maximo_ms: numeroONulo(d, "ciclo_maximo_ms", "diagnostico."),
      };
      // Solo con la capacidad `registro`.
      if ("arranques" in d) diagnostico.arranques = enteroNoNegativo(d.arranques, "diagnostico.arranques");
    }

    // Opcional: solo lo mandan los firmwares con la capacidad `pausa`.
    const pausa = "pausa" in v && v.pausa !== null ? leerPausa(objeto(v, "pausa"), "pausa.") : undefined;

    // Opcional: solo lo mandan los firmwares con la capacidad `deposito`. Sin flotador,
    // `ok` va a null: no se sabe si hay agua.
    let deposito: NivelDeposito | undefined;
    if ("deposito" in sensores && sensores.deposito !== null) {
      const d = objeto(sensores, "deposito", "sensores.");
      const ok = campo(d, "ok", "sensores.deposito.");
      if (ok !== null && typeof ok !== "boolean") throw new CampoInvalido("sensores.deposito.ok no es true, false ni null");
      deposito = { instalado: booleano(d, "instalado", "sensores.deposito."), ok };
    }

    // Opcional: solo viene con la capacidad `sustrato` y el ajuste `sonda_sustrato` activado.
    let sustrato: LecturaSustrato | undefined;
    if ("sustrato" in sensores && sensores.sustrato !== null) {
      const s = objeto(sensores, "sustrato", "sensores.");
      sustrato = {
        ok: booleano(s, "ok", "sensores.sustrato."),
        temperatura_c: numeroONulo(s, "temperatura_c", "sensores.sustrato."),
        edad_s: numeroONulo(s, "edad_s", "sensores.sustrato."),
      };
      // Opcional: solo con la capacidad `correccion_sustrato`.
      if ("medido" in s && s.medido !== null) {
        const m = objeto(s, "medido", "sensores.sustrato.");
        sustrato.medido = { temperatura_c: numeroONulo(m, "temperatura_c", "sensores.sustrato.medido.") };
      }
    }

    // Opcional: solo viene con la capacidad `bh1750` y el sensor de luz encontrado en el bus.
    let bh1750: LecturaBh1750 | undefined;
    if ("bh1750" in sensores && sensores.bh1750 !== null) {
      const s = objeto(sensores, "bh1750", "sensores.");
      bh1750 = {
        ok: booleano(s, "ok", "sensores.bh1750."),
        luz_lux: numeroONulo(s, "luz_lux", "sensores.bh1750."),
        edad_s: numeroONulo(s, "edad_s", "sensores.bh1750."),
      };
    }

    // Opcional: solo viene con la capacidad `clima_2` y el segundo sensor de clima declarado.
    let clima_2: LecturaClima2 | undefined;
    // Solo informa: si es de un modelo o está en un sitio que esta web aún no conoce (un firmware
    // posterior), el grupo se ignora en vez de dar por mala toda la respuesta de la caja.
    const conocido = (s: Record<string, unknown>) =>
      (MODELOS_CLIMA_2 as readonly unknown[]).includes(s.modelo) && (SITIOS_CLIMA as readonly unknown[]).includes(s.sitio);
    if ("clima_2" in sensores && sensores.clima_2 !== null && conocido(objeto(sensores, "clima_2", "sensores."))) {
      const s = objeto(sensores, "clima_2", "sensores.");
      const m = objeto(s, "medido", "sensores.clima_2.");
      clima_2 = {
        modelo: unoDe(s, "modelo", MODELOS_CLIMA_2, "sensores.clima_2."),
        sitio: unoDe(s, "sitio", SITIOS_CLIMA, "sensores.clima_2."),
        ok: booleano(s, "ok", "sensores.clima_2."),
        temperatura_c: numeroONulo(s, "temperatura_c", "sensores.clima_2."),
        humedad_pct: numeroONulo(s, "humedad_pct", "sensores.clima_2."),
        edad_s: numeroONulo(s, "edad_s", "sensores.clima_2."),
        medido: {
          temperatura_c: numeroONulo(m, "temperatura_c", "sensores.clima_2.medido."),
          humedad_pct: numeroONulo(m, "humedad_pct", "sensores.clima_2.medido."),
        },
      };
    }

    // Opcional: solo vienen las sondas de humedad del suelo que lleve la caja (capacidad `suelo`).
    const suelo: Partial<Record<IdSondaSuelo, LecturaSuelo>> = {};
    for (const id of IDS_SONDAS_SUELO) {
      if (!(id in sensores) || sensores[id] === null) continue;
      const s = objeto(sensores, id, "sensores.");
      const ruta = `sensores.${id}.`;
      suelo[id] = {
        ok: booleano(s, "ok", ruta),
        humedad_pct: numeroONulo(s, "humedad_pct", ruta),
        edad_s: numeroONulo(s, "edad_s", ruta),
        calibrada: booleano(s, "calibrada", ruta),
        lectura_mv: numeroONulo(s, "lectura_mv", ruta),
      };
    }

    // Opcional: solo con la capacidad `riego` y el flotador de la bandeja montado.
    let bandeja: NivelBandeja | undefined;
    if ("bandeja" in sensores && sensores.bandeja !== null) {
      const b = objeto(sensores, "bandeja", "sensores.");
      const ok = campo(b, "ok", "sensores.bandeja.");
      if (ok !== null && typeof ok !== "boolean") throw new CampoInvalido("sensores.bandeja.ok no es true, false ni null");
      bandeja = { instalado: booleano(b, "instalado", "sensores.bandeja."), ok };
    }

    // Opcional: solo vienen las sondas del agua que la placa ha encontrado (capacidad `ph_ec`).
    const agua: { ph?: LecturaPh; ec?: LecturaEc } = {};
    for (const id of IDS_SONDAS_AGUA) {
      if (!(id in sensores) || sensores[id] === null) continue;
      const s = objeto(sensores, id, "sensores.");
      const ruta = `sensores.${id}.`;
      const comun = {
        ok: booleano(s, "ok", ruta),
        edad_s: numeroONulo(s, "edad_s", ruta),
        puntos_calibracion: numeroONulo(s, "puntos_calibracion", ruta),
        compensacion_c: numeroONulo(s, "compensacion_c", ruta),
      };
      if (id === "ph") agua.ph = { ...comun, ph: numeroONulo(s, "ph", ruta) };
      else agua.ec = { ...comun, ec_us_cm: numeroONulo(s, "ec_us_cm", ruta) };
    }

    // Opcional: solo lo mandan los firmwares con la capacidad `prueba`.
    const prueba = "prueba" in v && v.prueba !== null ? leerPrueba(objeto(v, "prueba"), "prueba.") : undefined;

    // Opcionales: `hora` lo mandan siempre los firmwares con la capacidad `hora`; `rellenado`,
    // los que tienen una bomba montada. Se leen por estar, no por la capacidad.
    const hora = "hora" in v && v.hora !== null ? leerHora(objeto(v, "hora"), "hora.") : undefined;
    const rellenado = "rellenado" in v && v.rellenado !== null ? leerRellenado(objeto(v, "rellenado"), "rellenado.") : undefined;
    // Opcional: solo con la capacidad `riego` y una salida de riego montada.
    const riego = "riego" in v && v.riego !== null ? leerRiego(objeto(v, "riego"), "riego.") : undefined;
    // Opcional: solo con la capacidad `co2` y su válvula montada.
    const co2 = "co2" in v && v.co2 !== null ? leerCo2(objeto(v, "co2"), "co2.") : undefined;
    // Opcional: solo lo mandan los firmwares con la capacidad `manual`.
    const manual = "manual" in v && v.manual !== null ? leerManual(objeto(v, "manual"), "manual.") : undefined;
    // Opcional: solo con la capacidad `luces_a_mano` y alguna luz montada.
    const luces = "luces_a_mano" in v && v.luces_a_mano !== null ? leerLuces(objeto(v, "luces_a_mano"), "luces_a_mano.") : undefined;
    // Opcional: solo lo mandan los firmwares con la capacidad `autoajuste_rafaga`.
    const autoajuste =
      "autoajuste" in v && v.autoajuste !== null ? leerAutoajuste(objeto(v, "autoajuste"), "autoajuste.") : undefined;
    // Opcional: solo lo mandan los firmwares con la capacidad `ciclo`.
    let ciclo: EstadoCicloPlaca | undefined;
    if ("ciclo" in v && v.ciclo !== null) {
      const c = objeto(v, "ciclo");
      const tramo = texto(c, "tramo", "ciclo.");
      if (tramo !== "dia" && tramo !== "noche") throw new CampoInvalido("ciclo.tramo no es dia ni noche");
      ciclo = { activo: booleano(c, "activo", "ciclo."), tramo, sin_hora: booleano(c, "sin_hora", "ciclo.") };
      // Opcional: solo con la capacidad `tramos`.
      if ("extra" in c) {
        const extra = c.extra;
        if (extra !== null && (typeof extra !== "number" || !Number.isInteger(extra) || extra < 0)) {
          throw new CampoInvalido("ciclo.extra no es un índice ni null");
        }
        ciclo.extra = extra;
      }
    }

    // Opcional: solo lo mandan los firmwares con la capacidad `humedad_vpd`.
    let humedadObjetivo: EstadoHumedadObjetivo | undefined;
    if ("humedad_objetivo" in v && v.humedad_objetivo !== null) {
      const h = objeto(v, "humedad_objetivo");
      humedadObjetivo = {
        modo: leerModoHumedad(h, "humedad_objetivo."),
        objetivo_pct: numeroONulo(h, "objetivo_pct", "humedad_objetivo."),
        motivo: texto(h, "motivo", "humedad_objetivo."),
        vpd_objetivo_kpa: numeroONulo(h, "vpd_objetivo_kpa", "humedad_objetivo."),
        temperatura_c: numeroONulo(h, "temperatura_c", "humedad_objetivo."),
      };
    }

    // Opcional: solo viene con la capacidad `aire_exterior` y el segundo sensor de clima fuera de la caja.
    let aireExterior: EstadoAireExterior | undefined;
    if ("aire_exterior" in v && v.aire_exterior !== null) {
      const a = objeto(v, "aire_exterior");
      const siONulo = (nombre: string) => (a[nombre] === null ? null : booleano(a, nombre, "aire_exterior."));
      aireExterior = {
        ok: booleano(a, "ok", "aire_exterior."),
        humedad_absoluta_g_m3: numeroONulo(a, "humedad_absoluta_g_m3", "aire_exterior."),
        interior_humedad_absoluta_g_m3: numeroONulo(a, "interior_humedad_absoluta_g_m3", "aire_exterior."),
        ventilar_seca: siONulo("ventilar_seca"),
        ventilar_enfria: siONulo("ventilar_enfria"),
      };
    }

    // Opcional: solo viene con la capacidad `desacuerdo_clima` y el segundo sensor de clima dentro de la caja.
    let desacuerdoClima: EstadoDesacuerdoClima | undefined;
    if ("desacuerdo_clima" in v && v.desacuerdo_clima !== null) {
      const d = objeto(v, "desacuerdo_clima");
      const variable = <U extends "pct" | "c">(nombre: "humedad" | "temperatura", unidad: U) => {
        const o = objeto(d, nombre, "desacuerdo_clima.");
        const prefijo = `desacuerdo_clima.${nombre}.`;
        const siONulo = (campo: string) => (o[campo] === null ? null : booleano(o, campo, prefijo));
        return {
          en_desacuerdo: siONulo("en_desacuerdo"),
          frena: siONulo("frena"),
          [`diferencia_${unidad}`]: numeroONulo(o, `diferencia_${unidad}`, prefijo),
          [`umbral_${unidad}`]: numeroONulo(o, `umbral_${unidad}`, prefijo),
        } as EstadoDesacuerdoClima[typeof nombre];
      };
      desacuerdoClima = {
        ok: booleano(d, "ok", "desacuerdo_clima."),
        humedad: variable("humedad", "pct") as EstadoDesacuerdoClima["humedad"],
        temperatura: variable("temperatura", "c") as EstadoDesacuerdoClima["temperatura"],
      };
    }

    return {
      nombre: texto(v, "nombre"),
      ...(mac ? { mac } : {}),
      version: texto(v, "version"),
      uptime_s: numero(v, "uptime_s"),
      wifi_rssi_dbm: numeroONulo(v, "wifi_rssi_dbm"),
      sensores: {
        sht45: {
          ok: booleano(sht, "ok", "sensores.sht45."),
          temperatura_c: numeroONulo(sht, "temperatura_c", "sensores.sht45."),
          humedad_pct: numeroONulo(sht, "humedad_pct", "sensores.sht45."),
          edad_s: numeroONulo(sht, "edad_s", "sensores.sht45."),
          ...(medido
            ? {
                medido: {
                  temperatura_c: numeroONulo(medido, "temperatura_c", "sensores.sht45.medido."),
                  humedad_pct: numeroONulo(medido, "humedad_pct", "sensores.sht45.medido."),
                },
              }
            : {}),
        },
        scd40: {
          // Opcional: solo lo mandan los firmwares con la capacidad `piezas_ausentes`.
          ...("instalado" in scd ? { instalado: booleano(scd, "instalado", "sensores.scd40.") } : {}),
          ok: booleano(scd, "ok", "sensores.scd40."),
          co2_ppm: numeroONulo(scd, "co2_ppm", "sensores.scd40."),
          temperatura_c: numeroONulo(scd, "temperatura_c", "sensores.scd40."),
          humedad_pct: numeroONulo(scd, "humedad_pct", "sensores.scd40."),
          edad_s: numeroONulo(scd, "edad_s", "sensores.scd40."),
          // Opcional: solo lo mandan los firmwares con la capacidad `calibracion_co2`.
          ...("configurado" in scd ? { configurado: booleano(scd, "configurado", "sensores.scd40.") } : {}),
        },
        ...(deposito ? { deposito } : {}),
        ...(sustrato ? { sustrato } : {}),
        ...(bh1750 ? { bh1750 } : {}),
        ...(clima_2 ? { clima_2 } : {}),
        ...suelo,
        ...(bandeja ? { bandeja } : {}),
        ...agua,
      },
      control: {
        temperatura_c: numeroONulo(control, "temperatura_c", "control."),
        humedad_pct: numeroONulo(control, "humedad_pct", "control."),
        co2_ppm: numeroONulo(control, "co2_ppm", "control."),
      },
      actuadores: actuadores as EstadoEstacion["actuadores"],
      fallos,
      ...(diagnostico ? { diagnostico } : {}),
      ...(pausa ? { pausa } : {}),
      ...(prueba ? { prueba } : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `fuera_de_servicio`.
      ...("fuera_de_servicio" in v ? { fuera_de_servicio: booleano(v, "fuera_de_servicio") } : {}),
      ...(hora ? { hora } : {}),
      ...(rellenado ? { rellenado } : {}),
      ...(riego ? { riego } : {}),
      ...(co2 ? { co2 } : {}),
      ...(manual ? { manual } : {}),
      ...(luces ? { luces_a_mano: luces } : {}),
      ...(autoajuste ? { autoajuste } : {}),
      ...(ciclo ? { ciclo } : {}),
      ...(humedadObjetivo ? { humedad_objetivo: humedadObjetivo } : {}),
      ...(aireExterior ? { aire_exterior: aireExterior } : {}),
      ...(desacuerdoClima ? { desacuerdo_clima: desacuerdoClima } : {}),
    };
  });
}

/** Valida la respuesta de `GET` y `PUT /api/manual`: el modo de las cuatro de siempre. */
export function comprobarManual(v: unknown): ModosManual {
  return validar("/api/manual", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerManual(v, "");
  });
}

/** Valida la respuesta de `GET` y `PUT /api/luces`. */
export function comprobarLuces(v: unknown): LucesAMano {
  return validar("/api/luces", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerLuces(v, "");
  });
}

/** Valida la respuesta de `GET` y `PUT /api/hora`. */
export function comprobarHora(v: unknown): HoraPlaca {
  return validar("/api/hora", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerHora(v, "");
  });
}

/** Valida la respuesta de `POST /api/rellenado/rearmar`. */
export function comprobarRellenado(v: unknown): EstadoRellenado {
  return validar("/api/rellenado/rearmar", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerRellenado(v, "");
  });
}

/** Valida la respuesta de `POST /api/riego/desbloquear`. */
export function comprobarRiego(v: unknown): EstadoRiego {
  return validar("/api/riego/desbloquear", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerRiego(v, "");
  });
}

/** Valida la respuesta de `POST /api/co2/desbloquear`. */
export function comprobarCo2(v: unknown): EstadoCo2 {
  return validar("/api/co2/desbloquear", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerCo2(v, "");
  });
}

/** El grupo `riego` de `/api/funciones`. */
function leerParamRiego(r: Record<string, unknown>): ParamRiego {
  const modo = MODOS_RIEGO.find((m) => m === r.modo);
  if (!modo) throw new CampoInvalido("riego.modo no es apagado, humedad ni horario");
  const sonda = texto(r, "sonda", "riego.");
  if (!esSondaSuelo(sonda)) throw new CampoInvalido("riego.sonda no es suelo_1 ni suelo_2");
  const horas = campo(r, "horas_min", "riego.");
  if (!Array.isArray(horas) || horas.some((h) => typeof h !== "number")) throw new CampoInvalido("riego.horas_min no es una lista de números");
  return {
    modo,
    sonda,
    umbral_pct: numero(r, "umbral_pct", "riego."),
    dosis_s: numero(r, "dosis_s", "riego."),
    pausa_s: numero(r, "pausa_s", "riego."),
    max_dia_s: numero(r, "max_dia_s", "riego."),
    horas_min: horas as number[],
  };
}

function leerParamSecado(s: Record<string, unknown>): ParamSecado {
  const orden = texto(s, "orden", "secado.");
  if (!esOrdenSecado(orden)) throw new CampoInvalido("secado.orden no es ventilar_primero, solo_secar ni a_la_vez");
  return { orden, max_s: numero(s, "max_s", "secado."), pausa_s: numero(s, "pausa_s", "secado.") };
}

function leerParamFrio(f: Record<string, unknown>): ParamFrio {
  const orden = texto(f, "orden", "frio.");
  if (!esOrdenFrio(orden)) throw new CampoInvalido("frio.orden no es ventilar_primero, solo_enfriar ni a_la_vez");
  return { orden, max_s: numero(f, "max_s", "frio."), pausa_s: numero(f, "pausa_s", "frio.") };
}

function leerParamCo2(c: Record<string, unknown>): ParamCo2 {
  return {
    pulso_s: numero(c, "pulso_s", "co2."),
    pausa_s: numero(c, "pausa_s", "co2."),
    max_dia_s: numero(c, "max_dia_s", "co2."),
    caudal_l_h: numero(c, "caudal_l_h", "co2."),
  };
}

/** Valida `GET /api/funciones` (y la respuesta del `PUT`); ignora grupos y campos que no conoce. */
export function comprobarFunciones(v: unknown): FuncionesEstacion {
  return validar("/api/funciones", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const luz = objeto(v, "luz");
    const r = objeto(v, "recirculacion");
    const b = objeto(v, "rellenado");
    // Opcional: solo lo mandan los firmwares con la capacidad `ciclo`.
    let ciclo: CicloPlaca | undefined;
    if ("ciclo" in v && v.ciclo !== null) {
      const c = objeto(v, "ciclo");
      ciclo = {
        activo: booleano(c, "activo", "ciclo."),
        dia_desde_min: numero(c, "dia_desde_min", "ciclo."),
        noche_desde_min: numero(c, "noche_desde_min", "ciclo."),
        noche: leerConsignas(objeto(c, "noche"), "ciclo.noche."),
      };
      // Opcional: solo con la capacidad `tramos`.
      if ("tramos" in c && c.tramos !== null) {
        if (!Array.isArray(c.tramos)) throw new CampoInvalido("ciclo.tramos no es una lista");
        ciclo.tramos = c.tramos.map((t: unknown, i) => {
          if (!esObjeto(t)) throw new CampoInvalido(`ciclo.tramos.${i} no es un objeto`);
          return {
            desde_min: numero(t, "desde_min", `ciclo.tramos.${i}.`),
            consignas: leerConsignas(objeto(t, "consignas"), `ciclo.tramos.${i}.consignas.`),
          };
        });
      }
    }
    // Opcional: solo con la capacidad `potencia_propia`. Un campo por ventilador añadido.
    let potencias: Record<string, number> | undefined;
    if ("potencias" in v && v.potencias !== null) {
      const p = objeto(v, "potencias");
      potencias = Object.fromEntries(
        Object.keys(p)
          .filter(idSalidaValido)
          .map((id) => [id, numero(p, id, "potencias.")]),
      );
    }
    // Opcional: solo con la capacidad `luz_por_canal`. Una programación por luz, o `null`.
    let luces: FuncionesEstacion["luces"];
    if ("luces" in v && v.luces !== null) {
      const l = objeto(v, "luces");
      luces = Object.fromEntries(
        Object.keys(l)
          .filter(idSalidaValido)
          .map((id) => {
            if (l[id] === null) return [id, null];
            const propia = objeto(l, id, "luces.");
            const ruta = `luces.${id}.`;
            return [
              id,
              {
                encender_min: numero(propia, "encender_min", ruta),
                apagar_min: numero(propia, "apagar_min", ruta),
                brillo_pct: numero(propia, "brillo_pct", ruta),
                rampa_min: numero(propia, "rampa_min", ruta),
                apagada: booleano(propia, "apagada", ruta),
              },
            ];
          }),
      );
    }
    return {
      luz: {
        encender_min: numero(luz, "encender_min", "luz."),
        apagar_min: numero(luz, "apagar_min", "luz."),
        // Opcionales: solo los mandan los firmwares con la capacidad `luz_regulable`.
        ...("brillo_pct" in luz
          ? {
              brillo_pct: numero(luz, "brillo_pct", "luz."),
              rampa_min: numero(luz, "rampa_min", "luz."),
              corte_c: numero(luz, "corte_c", "luz."),
            }
          : {}),
        // Y este, con la capacidad `luz_apagada`.
        ...("apagada" in luz ? { apagada: booleano(luz, "apagada", "luz.") } : {}),
      },
      recirculacion: {
        periodo_s: numero(r, "periodo_s", "recirculacion."),
        duracion_s: numero(r, "duracion_s", "recirculacion."),
        con_niebla: booleano(r, "con_niebla", "recirculacion."),
        // Opcional: solo con la capacidad `recirculacion_continua`.
        ...("continua" in r ? { continua: booleano(r, "continua", "recirculacion.") } : {}),
      },
      rellenado: {
        max_s: numero(b, "max_s", "rellenado."),
        pausa_s: numero(b, "pausa_s", "rellenado."),
        rellenados_dia_max: numero(b, "rellenados_dia_max", "rellenado."),
      },
      // Opcional: solo con la capacidad `riego`.
      ...("riego" in v && v.riego !== null ? { riego: leerParamRiego(objeto(v, "riego")) } : {}),
      // Y `secado`, con la suya.
      ...("secado" in v && v.secado !== null ? { secado: leerParamSecado(objeto(v, "secado")) } : {}),
      ...("frio" in v && v.frio !== null ? { frio: leerParamFrio(objeto(v, "frio")) } : {}),
      ...("co2" in v && v.co2 !== null ? { co2: leerParamCo2(objeto(v, "co2")) } : {}),
      ...(ciclo ? { ciclo } : {}),
      ...(potencias ? { potencias } : {}),
      ...(luces ? { luces } : {}),
    };
  });
}

function leerModoHumedad(v: Record<string, unknown>, ruta: string): ModoHumedad {
  const modo = texto(v, "modo", ruta);
  if (!(MODOS_HUMEDAD as readonly string[]).includes(modo)) throw new CampoInvalido(`${ruta}modo no es humedad ni vpd`);
  return modo as ModoHumedad;
}

/** Unas consignas completas (las de `/api/consignas` o las de noche del ciclo); `ruta` va delante en los errores. */
function leerConsignas(v: Record<string, unknown>, ruta = ""): Consignas {
  const h = objeto(v, "humedad", ruta);
  const c = objeto(v, "co2", ruta);
  const t = objeto(v, "temperatura", ruta);
  const r = objeto(v, "renovacion", ruta);
  const m = objeto(v, "tiempos_maximos", ruta);
  // Opcional: solo lo mandan los firmwares con la capacidad `lazos_apagables`.
  const regular = (g: Record<string, unknown>, grupo: string) =>
    "regular" in g ? { regular: booleano(g, "regular", `${ruta}${grupo}.`) } : {};
  // Opcional: solo lo mandan los firmwares con la capacidad `maximos_clima` (`null`: sin máximo).
  const maximo = (g: Record<string, unknown>, campo: string, grupo: string) =>
    g[campo] === null ? null : numero(g, campo, `${ruta}${grupo}.`);
  return {
    humedad: {
      objetivo_pct: numero(h, "objetivo_pct", `${ruta}humedad.`),
      banda_pct: numero(h, "banda_pct", `${ruta}humedad.`),
      ...("maxima_pct" in h ? { maxima_pct: maximo(h, "maxima_pct", "humedad") } : {}),
      // Opcionales: solo los mandan los firmwares con la capacidad `humedad_vpd`.
      ...("modo" in h ? { modo: leerModoHumedad(h, `${ruta}humedad.`) } : {}),
      ...("vpd_objetivo_kpa" in h ? { vpd_objetivo_kpa: maximo(h, "vpd_objetivo_kpa", "humedad") } : {}),
      // Opcionales: solo los mandan los firmwares con la capacidad `rafagas`.
      ...("rafaga_s" in h ? { rafaga_s: numero(h, "rafaga_s", `${ruta}humedad.`) } : {}),
      ...("reposo_s" in h ? { reposo_s: numero(h, "reposo_s", `${ruta}humedad.`) } : {}),
      ...regular(h, "humedad"),
    },
    co2: {
      maximo_ppm: numero(c, "maximo_ppm", `${ruta}co2.`),
      // Opcional: solo con la capacidad `co2` (`null`: sin enriquecer).
      ...("minimo_ppm" in c ? { minimo_ppm: maximo(c, "minimo_ppm", "co2") } : {}),
      ...regular(c, "co2"),
    },
    temperatura: {
      objetivo_c: numero(t, "objetivo_c", `${ruta}temperatura.`),
      banda_c: numero(t, "banda_c", `${ruta}temperatura.`),
      ...("maxima_c" in t ? { maxima_c: maximo(t, "maxima_c", "temperatura") } : {}),
      ...regular(t, "temperatura"),
    },
    renovacion: {
      periodo_s: numero(r, "periodo_s", `${ruta}renovacion.`),
      duracion_s: numero(r, "duracion_s", `${ruta}renovacion.`),
      ...regular(r, "renovacion"),
    },
    tiempos_maximos: {
      atomizadores_s: numero(m, "atomizadores_s", `${ruta}tiempos_maximos.`),
      ventilador_s: numero(m, "ventilador_s", `${ruta}tiempos_maximos.`),
      calentador_s: numero(m, "calentador_s", `${ruta}tiempos_maximos.`),
      pausa_s: numero(m, "pausa_s", `${ruta}tiempos_maximos.`),
    },
  };
}

/** Valida `/api/consignas` (GET o respuesta del PUT) y devuelve solo los campos conocidos. */
export function comprobarConsignas(v: unknown): Consignas {
  return validar("/api/consignas", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerConsignas(v);
  });
}

function salidasActivasBajo(v: unknown): IdActuador[] {
  const salidas = leerSalidasActivasBajo(v);
  if (salidas === null) throw new CampoInvalido("salidas_activas_bajo no es una lista de salidas");
  return salidas;
}

/** Valida `/api/ajustes` (GET o respuesta del PUT) y devuelve solo los campos conocidos. */
export function comprobarAjustes(v: unknown): Ajustes {
  return validar("/api/ajustes", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return {
      calentador_instalado: booleano(v, "calentador_instalado"),
      altitud_m: numero(v, "altitud_m"),
      co2_autocalibracion: booleano(v, "co2_autocalibracion"),
      // Opcional: solo lo mandan los firmwares con la capacidad `deposito`.
      ...("deposito_sensor" in v ? { deposito_sensor: booleano(v, "deposito_sensor") } : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `sustrato`.
      ...("sonda_sustrato" in v ? { sonda_sustrato: booleano(v, "sonda_sustrato") } : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `ventilador_pwm`.
      ...("ventilador_potencia_pct" in v
        ? { ventilador_potencia_pct: numero(v, "ventilador_potencia_pct") }
        : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `autoajuste_rafaga`.
      ...("atomizadores_autoajuste" in v
        ? { atomizadores_autoajuste: booleano(v, "atomizadores_autoajuste") }
        : {}),
      // Opcionales: solo los mandan los firmwares con la capacidad `rafagas_caja` (0.29.0).
      ...("atomizadores_rafaga_s" in v ? { atomizadores_rafaga_s: numero(v, "atomizadores_rafaga_s") } : {}),
      ...("atomizadores_reposo_s" in v ? { atomizadores_reposo_s: numero(v, "atomizadores_reposo_s") } : {}),
      // Opcionales: solo los mandan los firmwares con la capacidad `correccion_sht45`.
      ...("correccion_humedad_pct" in v
        ? { correccion_humedad_pct: numero(v, "correccion_humedad_pct") }
        : {}),
      ...("correccion_temperatura_c" in v
        ? { correccion_temperatura_c: numero(v, "correccion_temperatura_c") }
        : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `correccion_sustrato`.
      ...("correccion_sustrato_c" in v ? { correccion_sustrato_c: numero(v, "correccion_sustrato_c") } : {}),
      // Opcionales: solo los mandan los firmwares con la capacidad `clima_2`.
      ...("correccion_humedad_2_pct" in v
        ? { correccion_humedad_2_pct: numero(v, "correccion_humedad_2_pct") }
        : {}),
      ...("correccion_temperatura_2_c" in v
        ? { correccion_temperatura_2_c: numero(v, "correccion_temperatura_2_c") }
        : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `ph_ec`.
      ...("sonda_sustrato_en" in v ? { sonda_sustrato_en: unoDe(v, "sonda_sustrato_en", LUGARES_SONDA) } : {}),
      // Opcional: solo lo mandan los firmwares con la capacidad `polaridad`.
      ...("salidas_activas_bajo" in v ? { salidas_activas_bajo: salidasActivasBajo(v.salidas_activas_bajo) } : {}),
    };
  });
}

/** Valida la respuesta de `POST /api/calibracion/co2`. */
export function comprobarCalibracionCo2(v: unknown): CalibracionCo2 {
  return validar("/api/calibracion/co2", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return {
      referencia_ppm: numero(v, "referencia_ppm"),
      correccion_ppm: numero(v, "correccion_ppm"),
    };
  });
}

const RESULTADOS_CALIBRACION_AGUA: readonly ResultadoCalibracionAgua[] = ["hecha", "rechazada", "sin_respuesta"];

/** Valida la respuesta de `GET` y `POST /api/calibracion/agua`. */
export function comprobarCalibracionesAgua(v: unknown): CalibracionesAgua {
  return validar("/api/calibracion/agua", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const leer = (id: IdSondaAgua): CalibracionAgua | null => {
      if (campo(v, id, "") === null) return null;
      const c = objeto(v, id);
      const ultima = campo(c, "ultima", `${id}.`) === null ? null : objeto(c, "ultima", `${id}.`);
      return {
        puntos: numeroONulo(c, "puntos", `${id}.`),
        en_curso: booleano(c, "en_curso", `${id}.`),
        ultima: ultima && {
          punto: unoDe<PuntoAgua>(ultima, "punto", PUNTOS_AGUA[id], `${id}.ultima.`),
          resultado: unoDe(ultima, "resultado", RESULTADOS_CALIBRACION_AGUA, `${id}.ultima.`),
        },
      };
    };
    return { ph: leer("ph"), ec: leer("ec") };
  });
}

/** Valida la respuesta de `GET` y `PUT /api/calibracion/suelo`. */
export function comprobarCalibracionesSuelo(v: unknown): CalibracionesSuelo {
  return validar("/api/calibracion/suelo", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const leer = (id: IdSondaSuelo) => {
      if (campo(v, id, "") === null) return null;
      const c = objeto(v, id);
      return { seco_mv: numero(c, "seco_mv", `${id}.`), mojado_mv: numero(c, "mojado_mv", `${id}.`) };
    };
    return { suelo_1: leer("suelo_1"), suelo_2: leer("suelo_2") };
  });
}

/** Valida la respuesta de `POST` y `DELETE /api/pausa`. */
export function comprobarPausa(v: unknown): Pausa {
  return validar("/api/pausa", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerPausa(v, "");
  });
}

/** Valida la respuesta de `GET` y `PUT /api/servicio`. */
export function comprobarServicio(v: unknown): Servicio {
  return validar("/api/servicio", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return { fuera_de_servicio: booleano(v, "fuera_de_servicio") };
  });
}

/** Valida la respuesta de `PUT /api/nombre`. */
export function comprobarCambioNombre(v: unknown): CambioNombre {
  return validar("/api/nombre", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return { nombre: texto(v, "nombre"), host: texto(v, "host"), reinicio: booleano(v, "reinicio") };
  });
}

/** Valida la respuesta de `POST /api/prueba`. */
export function comprobarPrueba(v: unknown): Prueba {
  return validar("/api/prueba", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    return leerPrueba(v, "");
  });
}

/**
 * Valida una página de `GET /api/historial`. Las columnas se buscan por su nombre en
 * `campos`: tienen que estar todas las de `CAMPOS_HISTORIAL` y las que la web no conoce
 * se ignoran. Cada fila se comprueba valor a valor, y que vayan en orden de `uptime_s`.
 */
export function comprobarHistorial(v: unknown): HistorialEstacion {
  return validar("/api/historial", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const enteroNoNegativo = (n: unknown, ruta: string): number => {
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
        throw new CampoInvalido(`${ruta} no es un entero mayor o igual que 0`);
      }
      return n;
    };
    const uptime_s = enteroNoNegativo(campo(v, "uptime_s", ""), "uptime_s");
    const periodo_s = enteroNoNegativo(campo(v, "periodo_s", ""), "periodo_s");
    if (periodo_s === 0) throw new CampoInvalido("periodo_s no puede ser 0");

    const campos = campo(v, "campos", "");
    if (!Array.isArray(campos)) throw new CampoInvalido("campos no es una lista");
    const columna = {} as Record<(typeof CAMPOS_HISTORIAL)[number], number>;
    for (const nombre of CAMPOS_HISTORIAL) {
      const i = campos.indexOf(nombre);
      if (i === -1) throw new CampoInvalido(`falta ${nombre} en campos`);
      columna[nombre] = i;
    }

    const conocidas: readonly string[] = CAMPOS_HISTORIAL;
    const extras = campos.flatMap((nombre: unknown, i): [number, string][] =>
      typeof nombre === "string" && !conocidas.includes(nombre) && idSalidaValido(nombre) ? [[i, nombre]] : [],
    );

    // Las dos columnas del segundo sensor de clima (capacidad `clima_2`): opcionales, y solo
    // valen las dos juntas.
    const iTemperatura2 = campos.indexOf(CAMPO_CLIMA_2_TEMPERATURA);
    const iHumedad2 = campos.indexOf(CAMPO_CLIMA_2_HUMEDAD);
    const conClima2 = iTemperatura2 !== -1 && iHumedad2 !== -1;

    const filas = campo(v, "muestras", "");
    if (!Array.isArray(filas)) throw new CampoInvalido("muestras no es una lista");
    let anterior_s = -1;
    const muestras: MuestraHistorial[] = filas.map((fila: unknown, i) => {
      const ruta = `muestras[${i}]`;
      if (!Array.isArray(fila)) throw new CampoInvalido(`${ruta} no es una lista`);
      if (fila.length !== campos.length) {
        throw new CampoInvalido(`${ruta} tiene ${fila.length} valores y campos, ${campos.length}`);
      }
      const medida = (nombre: "temperatura_c" | "humedad_pct" | "co2_ppm"): number | null => {
        const valor: unknown = fila[columna[nombre]];
        if (valor === null) return null;
        if (typeof valor !== "number" || !Number.isFinite(valor)) {
          throw new CampoInvalido(`${ruta}.${nombre} no es un número ni null`);
        }
        return valor;
      };
      const fraccion = (nombre: IdActuador): number => {
        const valor: unknown = fila[columna[nombre]];
        if (typeof valor !== "number" || !(valor >= 0 && valor <= 1)) {
          throw new CampoInvalido(`${ruta}.${nombre} no es un número entre 0 y 1`);
        }
        return valor;
      };
      const muestra: MuestraHistorial = {
        uptime_s: enteroNoNegativo(fila[columna.uptime_s], `${ruta}.uptime_s`),
        temperatura_c: medida("temperatura_c"),
        humedad_pct: medida("humedad_pct"),
        co2_ppm: medida("co2_ppm"),
        actuadores: {
          atomizador_a: fraccion("atomizador_a"),
          atomizador_b: fraccion("atomizador_b"),
          ventilador: fraccion("ventilador"),
          calentador: fraccion("calentador"),
        },
      };
      // Columnas de las salidas añadidas (capacidad `salidas_extra`): las que no son de la web y
      // tienen nombre de salida. Una que no sea una fracción se ignora, como cualquier columna
      // desconocida.
      for (const [i, nombre] of extras) {
        const valor: unknown = fila[i];
        if (typeof valor === "number" && valor >= 0 && valor <= 1) (muestra.extras ??= {})[nombre] = valor;
      }
      if (conClima2) {
        const medida2 = (i: number, nombre: string): number | null => {
          const valor: unknown = fila[i];
          if (valor === null) return null;
          if (typeof valor !== "number" || !Number.isFinite(valor)) {
            throw new CampoInvalido(`${ruta}.${nombre} no es un número ni null`);
          }
          return valor;
        };
        muestra.clima_2 = {
          temperatura_c: medida2(iTemperatura2, CAMPO_CLIMA_2_TEMPERATURA),
          humedad_pct: medida2(iHumedad2, CAMPO_CLIMA_2_HUMEDAD),
        };
      }
      if (muestra.uptime_s <= anterior_s) throw new CampoInvalido(`${ruta}.uptime_s no es posterior al de la fila anterior`);
      anterior_s = muestra.uptime_s;
      return muestra;
    });

    const siguiente = campo(v, "siguiente_s", "");
    const siguiente_s = siguiente === null ? null : enteroNoNegativo(siguiente, "siguiente_s");
    // Si no, pedir la página siguiente repetiría muestras o no acabaría nunca.
    if (siguiente_s !== null && siguiente_s <= anterior_s) {
      throw new CampoInvalido("siguiente_s no es posterior a la última muestra");
    }
    return { uptime_s, periodo_s, muestras, siguiente_s };
  });
}

function enteroNoNegativo(n: unknown, ruta: string): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
    throw new CampoInvalido(`${ruta} no es un entero mayor o igual que 0`);
  }
  return n;
}

/**
 * Valida `GET /api/registro`: como mucho 16 arranques, con `n` desde 1 y estrictamente
 * creciente, el último igual a `arranques`, y `duracion_s` entero o `null`. Los campos que
 * la web no conoce se ignoran.
 */
export function comprobarRegistro(v: unknown): RegistroArranques {
  return validar("/api/registro", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const arranques = enteroNoNegativo(campo(v, "arranques", ""), "arranques");
    const lista = campo(v, "reinicios", "");
    if (!Array.isArray(lista)) throw new CampoInvalido("reinicios no es una lista");
    if (lista.length > CAPACIDAD_REGISTRO) {
      throw new CampoInvalido(`reinicios tiene ${lista.length} arranques; como mucho son ${CAPACIDAD_REGISTRO}`);
    }
    let anterior = 0;
    const reinicios = lista.map((r: unknown, i) => {
      const ruta = `reinicios[${i}].`;
      if (!esObjeto(r)) throw new CampoInvalido(`reinicios[${i}] no es un objeto`);
      const n = enteroNoNegativo(campo(r, "n", ruta), `${ruta}n`);
      if (n <= anterior) throw new CampoInvalido(`${ruta}n no es posterior al del arranque anterior`);
      anterior = n;
      const duracion = campo(r, "duracion_s", ruta);
      return {
        n,
        motivo: texto(r, "motivo", ruta),
        duracion_s: duracion === null ? null : enteroNoNegativo(duracion, `${ruta}duracion_s`),
      };
    });
    if (anterior !== arranques) {
      throw new CampoInvalido(
        reinicios.length === 0 ? "arranques no es 0 y reinicios va vacía" : "el último de reinicios no es el arranque en curso",
      );
    }
    return { arranques, reinicios };
  });
}

function textoONulo(o: Record<string, unknown>, nombre: string, ruta = ""): string | null {
  const v = campo(o, nombre, ruta);
  if (v === null) return null;
  if (typeof v !== "string") throw new CampoInvalido(`${ruta}${nombre} no es un texto ni null`);
  return v;
}

function pin(o: Record<string, unknown>, nombre: string, ruta: string): number {
  const v = campo(o, nombre, ruta);
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > PIN_MAXIMO) {
    throw new CampoInvalido(`${ruta}${nombre} no es un GPIO (entero de 0 a ${PIN_MAXIMO})`);
  }
  return v;
}

const DIRECCION_I2C = /^0x[0-9A-Fa-f]{2}$/;

function direccionI2c(v: unknown, ruta: string): string {
  if (typeof v !== "string" || !DIRECCION_I2C.test(v)) {
    throw new CampoInvalido(`${ruta} no es una dirección I2C como 0x44`);
  }
  return v;
}

function leerSensorPlaca(s: Record<string, unknown>, ruta: string): SensorPlaca {
  const detectado = campo(s, "detectado", ruta);
  if (detectado !== null && typeof detectado !== "boolean") {
    throw new CampoInvalido(`${ruta}detectado no es true, false ni null`);
  }
  const sensor: SensorPlaca = {
    instalado: booleano(s, "instalado", ruta),
    detectado,
    conexion: texto(s, "conexion", ruta),
    serie: textoONulo(s, "serie", ruta),
    fallos: enteroNoNegativo(campo(s, "fallos", ruta), `${ruta}fallos`),
  };
  // Opcional: solo con la capacidad `diagnostico_red`.
  if ("fallos_por_tipo" in s && s.fallos_por_tipo !== null) {
    const tipos = objeto(s, "fallos_por_tipo", ruta);
    const r = `${ruta}fallos_por_tipo.`;
    sensor.fallos_por_tipo = Object.fromEntries(
      TIPOS_FALLO_SENSOR.map((tipo) => [tipo, enteroNoNegativo(campo(tipos, tipo, r), `${r}${tipo}`)]),
    ) as Record<TipoFalloSensor, number>;
  }
  // Opcionales: solo con la capacidad `modelos_sensor`, y la presión solo con un BME280.
  if ("modelo" in s) sensor.modelo = textoONulo(s, "modelo", ruta);
  if ("presion_hpa" in s) sensor.presion_hpa = numeroONulo(s, "presion_hpa", ruta);
  // Opcional: solo el segundo sensor de clima (capacidad `clima_2`).
  if ("sitio" in s) sensor.sitio = texto(s, "sitio", ruta);
  // Un sensor I²C se localiza por su dirección; cualquier otro, por su pin.
  if (sensor.conexion === "i2c") {
    sensor.direccion = direccionI2c(campo(s, "direccion", ruta), `${ruta}direccion`);
  } else {
    sensor.pin = pin(s, "pin", ruta);
  }
  return sensor;
}

function leerSalidaPlaca(s: Record<string, unknown>, ruta: string): SalidaPlaca {
  const canal = campo(s, "canal", ruta);
  return {
    pin: pin(s, "pin", ruta),
    instalado: booleano(s, "instalado", ruta),
    activo_bajo: booleano(s, "activo_bajo", ruta),
    pwm: booleano(s, "pwm", ruta),
    canal: canal === null ? null : enteroNoNegativo(canal, `${ruta}canal`),
    // Opcional: solo lo mandan los firmwares con la capacidad `composicion`.
    ...("conmutador" in s ? { conmutador: conmutador(s, "conmutador", ruta) } : {}),
    // Opcional: solo con la capacidad `salidas_extra`.
    ...("funcion" in s && s.funcion !== null ? { funcion: texto(s, "funcion", ruta) } : {}),
  };
}

function listaDePines(o: Record<string, unknown>, nombre: string, ruta: string): number[] {
  const v = campo(o, nombre, ruta);
  if (!Array.isArray(v)) throw new CampoInvalido(`${ruta}${nombre} no es una lista`);
  return v.map((p: unknown, i) => pin({ [i]: p }, String(i), `${ruta}${nombre}.`));
}

/**
 * Las salidas de un objeto `salidas` (`/api/placa`, `/api/composicion`): las cuatro de siempre,
 * obligatorias y primero, y detrás las añadidas (capacidad `salidas_extra`) en su orden. Lo
 * que no tiene id ni forma de salida se ignora, como los actuadores desconocidos del estado.
 */
function leerSalidas<T>(salidas: Record<string, unknown>, leer: (s: Record<string, unknown>, ruta: string) => T): Record<string, T> {
  const leidas: Record<string, T> = {};
  for (const id of IDS_ACTUADOR) leidas[id] = leer(objeto(salidas, id, "salidas."), `salidas.${id}.`);
  for (const [id, s] of Object.entries(salidas)) {
    if (id in leidas || !idSalidaValido(id) || !esObjeto(s)) continue;
    try {
      leidas[id] = leer(s, `salidas.${id}.`);
    } catch (e) {
      if (!(e instanceof CampoInvalido)) throw e;
    }
  }
  return leidas;
}

function conmutador(o: Record<string, unknown>, nombre: string, ruta: string) {
  const v = campo(o, nombre, ruta);
  if (!esConmutador(v)) throw new CampoInvalido(`${ruta}${nombre} no es sin_declarar, mosfet, rele ni ssr`);
  return v;
}

/**
 * Valida `GET /api/composicion` y la respuesta de su `PUT`: las cuatro salidas, cada una con
 * su conmutador conocido, su polaridad, si admite PWM y su pin. Lo desconocido se ignora.
 */
export function comprobarComposicion(v: unknown): ComposicionEstacion {
  return validar("/api/composicion", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const salidas = objeto(v, "salidas");
    const composicion: ComposicionEstacion = {
      salidas: leerSalidas(salidas, (s, ruta): SalidaComposicion => {
        const salida: SalidaComposicion = {
          conmutador: conmutador(s, "conmutador", ruta),
          activo_bajo: booleano(s, "activo_bajo", ruta),
          admite_pwm: booleano(s, "admite_pwm", ruta),
          pwm: booleano(s, "pwm", ruta),
          pin: pin(s, "pin", ruta),
          instalada: booleano(s, "instalada", ruta),
        };
        // Opcionales: los primeros firmwares con la capacidad no los mandan.
        if ("funcion" in s) salida.funcion = texto(s, "funcion", ruta);
        if ("fija" in s) salida.fija = booleano(s, "fija", ruta);
        if ("pin_pulso" in s) salida.pin_pulso = s.pin_pulso === null ? null : pin(s, "pin_pulso", ruta);
        // Opcionales: solo con la capacidad `luz_regulable`.
        if ("pide_pwm" in s) salida.pide_pwm = booleano(s, "pide_pwm", ruta);
        if ("calienta" in s) salida.calienta = booleano(s, "calienta", ruta);
        // Y con la capacidad `frio`.
        if ("aparato" in s) salida.aparato = texto(s, "aparato", ruta);
        return salida;
      }) as ComposicionEstacion["salidas"],
    };
    if ("sensores" in v) {
      const sensores = objeto(v, "sensores");
      composicion.sensores = {
        deposito: { pin: pin(objeto(sensores, "deposito", "sensores."), "pin", "sensores.deposito.") },
        sustrato: { pin: pin(objeto(sensores, "sustrato", "sensores."), "pin", "sensores.sustrato.") },
        // Opcional: solo con la capacidad `modelos_sensor`.
        ...("sht45" in sensores
          ? { sht45: { modelo: texto(objeto(sensores, "sht45", "sensores."), "modelo", "sensores.sht45.") } }
          : {}),
        // Opcional: solo lo mandan los firmwares con la capacidad `piezas_ausentes`.
        ...("scd40" in sensores
          ? { scd40: { instalado: booleano(objeto(sensores, "scd40", "sensores."), "instalado", "sensores.scd40.") } }
          : {}),
        // Opcional: solo con la capacidad `clima_2`.
        ...("clima_2" in sensores
          ? {
              clima_2: ((c) => ({
                instalado: booleano(c, "instalado", "sensores.clima_2."),
                modelo: unoDe<ModeloClima2>(c, "modelo", MODELOS_CLIMA_2, "sensores.clima_2."),
                sitio: unoDe<SitioClima>(c, "sitio", SITIOS_CLIMA, "sensores.clima_2."),
              }))(objeto(sensores, "clima_2", "sensores.")),
            }
          : {}),
        // Opcional: solo con la capacidad `suelo`; `null`, la caja no la lleva.
        ...Object.fromEntries(
          IDS_SONDAS_SUELO.filter((id) => id in sensores).map((id) => {
            const s = objeto(sensores, id, "sensores.");
            return [id, { pin: s.pin === null ? null : pin(s, "pin", `sensores.${id}.`) }];
          }),
        ),
        // Opcional: solo con la capacidad `riego`; `null`, la caja no lo lleva.
        ...("bandeja" in sensores
          ? {
              bandeja: ((b) => ({ pin: b.pin === null ? null : pin(b, "pin", "sensores.bandeja.") }))(
                objeto(sensores, "bandeja", "sensores."),
              ),
            }
          : {}),
      };
    }
    if ("i2c" in v) {
      const i2c = objeto(v, "i2c");
      composicion.i2c = { sda: pin(i2c, "sda", "i2c."), scl: pin(i2c, "scl", "i2c.") };
    }
    if ("limites" in v) {
      const limites = objeto(v, "limites");
      composicion.limites = {
        salidas: enteroNoNegativo(campo(limites, "salidas", "limites."), "limites.salidas"),
        pwm: enteroNoNegativo(campo(limites, "pwm", "limites."), "limites.pwm"),
      };
    }
    if ("funciones" in v) {
      const funciones = campo(v, "funciones", "");
      if (!Array.isArray(funciones) || funciones.some((f) => typeof f !== "string")) {
        throw new CampoInvalido("funciones no es una lista de textos");
      }
      composicion.funciones = funciones as string[];
    }
    if ("reinicio" in v) composicion.reinicio = booleano(v, "reinicio");
    return composicion;
  });
}

/**
 * Valida `GET /api/placa`: los seis grupos, los cuatro sensores y las cuatro salidas, con
 * pines que son GPIO y direcciones I²C bien escritas. Los campos, sensores y usos de pin
 * que la web no conoce se ignoran o se pasan tal cual.
 */
export function comprobarPlaca(v: unknown): FichaPlaca {
  return validar("/api/placa", () => {
    if (!esObjeto(v)) throw new CampoInvalido("no es un objeto");
    const chip = objeto(v, "chip");
    const red = objeto(v, "red");
    const i2c = objeto(v, "i2c");
    const escaneo = objeto(i2c, "escaneo", "i2c.");
    const direcciones = campo(escaneo, "direcciones", "i2c.escaneo.");
    if (!Array.isArray(direcciones)) throw new CampoInvalido("i2c.escaneo.direcciones no es una lista");
    const edad = campo(escaneo, "edad_s", "i2c.escaneo.");
    const sensores = objeto(v, "sensores");
    const salidas = objeto(v, "salidas");
    const reservados = campo(v, "pines_reservados", "");
    if (!Array.isArray(reservados)) throw new CampoInvalido("pines_reservados no es una lista");
    return {
      chip: {
        modelo: texto(chip, "modelo", "chip."),
        revision: enteroNoNegativo(campo(chip, "revision", "chip."), "chip.revision"),
        nucleos: enteroNoNegativo(campo(chip, "nucleos", "chip."), "chip.nucleos"),
        frecuencia_mhz: enteroNoNegativo(campo(chip, "frecuencia_mhz", "chip."), "chip.frecuencia_mhz"),
        flash_bytes: enteroNoNegativo(campo(chip, "flash_bytes", "chip."), "chip.flash_bytes"),
        particion: textoONulo(chip, "particion", "chip."),
        sdk: texto(chip, "sdk", "chip."),
      },
      red: {
        conectada: booleano(red, "conectada", "red."),
        ip: textoONulo(red, "ip", "red."),
        mdns: textoONulo(red, "mdns", "red."),
        ssid: textoONulo(red, "ssid", "red."),
        canal: numeroONulo(red, "canal", "red."),
        rssi_dbm: numeroONulo(red, "rssi_dbm", "red."),
        // Opcional: solo con la capacidad `diagnostico_red`, y entonces los cuatro.
        ...("caidas" in red && red.caidas !== null ? leerCaidasRed(red, "red.") : {}),
        ...("recuperacion" in red && red.recuperacion !== null ? { recuperacion: leerRecuperacionRed(red) } : {}),
      },
      i2c: {
        sda: pin(i2c, "sda", "i2c."),
        scl: pin(i2c, "scl", "i2c."),
        frecuencia_hz: enteroNoNegativo(campo(i2c, "frecuencia_hz", "i2c."), "i2c.frecuencia_hz"),
        // Opcional: solo con la capacidad `diagnostico_red`.
        ...("recuperaciones" in i2c && i2c.recuperaciones !== null
          ? { recuperaciones: enteroNoNegativo(i2c.recuperaciones, "i2c.recuperaciones") }
          : {}),
        escaneo: {
          edad_s: edad === null ? null : enteroNoNegativo(edad, "i2c.escaneo.edad_s"),
          completo: booleano(escaneo, "completo", "i2c.escaneo."),
          direcciones: direcciones.map((d: unknown, i) => direccionI2c(d, `i2c.escaneo.direcciones[${i}]`)),
        },
      },
      sensores: Object.fromEntries(
        // El sensor de luz y las sondas de suelo solo vienen si están.
        [...IDS_SENSOR_PLACA, ...IDS_SENSOR_OPCIONAL.filter((id) => id in sensores && sensores[id] !== null)].map((id) => [
          id,
          leerSensorPlaca(objeto(sensores, id, "sensores."), `sensores.${id}.`),
        ]),
      ) as FichaPlaca["sensores"],
      salidas: leerSalidas(salidas, leerSalidaPlaca) as FichaPlaca["salidas"],
      pines_reservados: reservados.map((r: unknown, i) => {
        if (!esObjeto(r)) throw new CampoInvalido(`pines_reservados[${i}] no es un objeto`);
        const ruta = `pines_reservados[${i}].`;
        return { pin: pin(r, "pin", ruta), uso: texto(r, "uso", ruta) };
      }),
      // Opcional: solo con la capacidad `composicion_pines`.
      ...("pines" in v && v.pines !== null
        ? {
            pines: {
              libres_salida: listaDePines(objeto(v, "pines"), "libres_salida", "pines."),
              solo_entrada: listaDePines(objeto(v, "pines"), "solo_entrada", "pines."),
            },
          }
        : {}),
      // Opcional: solo con la capacidad `nvs`.
      ...("nvs" in v && v.nvs !== null ? { nvs: leerNvs(objeto(v, "nvs"), "nvs.") } : {}),
    };
  });
}

export class ClienteEstacion {
  private readonly base: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly versionApi: number | null;
  private readonly token: string | null;
  private readonly conCiclo: boolean;

  constructor(
    public readonly direccion: string,
    opciones: OpcionesCliente = {},
  ) {
    this.base = urlBase(direccion);
    this.timeoutMs = opciones.timeoutMs ?? 4000;
    this.fetchImpl = opciones.fetch ?? fetch;
    this.versionApi = opciones.versionApi ?? null;
    this.token = opciones.token || null;
    this.conCiclo = opciones.ciclo ?? false;
  }

  /**
   * `clave`: la contraseña de actualización, para lo que la pide siempre
   * (`POST /api/prueba`, `PUT /api/manual`, cambiar la polaridad de las salidas y su composición). Va en lugar del token guardado y no se guarda en ningún sitio.
   */
  private async peticion(
    metodo: "GET" | "PUT" | "POST" | "DELETE",
    ruta: string,
    cuerpo?: unknown,
    clave?: string,
  ): Promise<unknown> {
    let respuesta: Response;
    const cabeceras: Record<string, string> = { Accept: "application/json" };
    if (cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";
    // Los GET están abiertos: el token no viaja si no hace falta.
    if (clave !== undefined) cabeceras.Authorization = `Bearer ${clave}`;
    else if (metodo !== "GET" && this.token) cabeceras.Authorization = `Bearer ${this.token}`;
    try {
      respuesta = await this.fetchImpl(`${this.base}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });
    } catch (e) {
      const nombre = (e as Error)?.name;
      if (nombre === "TimeoutError" || nombre === "AbortError") {
        throw new ErrorEstacion("tiempo_agotado", `${this.direccion} no ha respondido en ${this.timeoutMs / 1000} s`);
      }
      throw new ErrorEstacion("sin_conexion", `No se puede conectar con ${this.direccion}`);
    }

    let datos: unknown = null;
    const texto = await respuesta.text();
    if (texto) {
      try {
        datos = JSON.parse(texto);
      } catch {
        throw new ErrorEstacion(
          "respuesta_invalida",
          `${this.direccion} no ha respondido con JSON (¿es una estación setops?)`,
          respuesta.status,
        );
      }
    }

    if (!respuesta.ok) {
      if (respuesta.status === 401 && clave !== undefined) {
        throw new ErrorEstacion("no_autorizado", "la contraseña de actualización no es correcta", 401);
      }
      if (respuesta.status === 401) {
        throw new ErrorEstacion(
          "no_autorizado",
          this.token
            ? "la estación ha rechazado el token guardado en la web (¿ha cambiado su contraseña?); escribe el actual en «Token de la estación»"
            : "la estación pide un token para aceptar cambios y la web no tiene ninguno guardado; escríbelo en «Token de la estación»",
          401,
        );
      }
      if (esCuerpoError(datos)) {
        const detalles = Array.isArray(datos.error.detalles) ? datos.error.detalles : [];
        // Con la capacidad `nvs`, un guardado que falla dice qué le pasó a la memoria de la
        // placa (`{campo: "nvs", motivo: "ESP_FAIL"}`): vale para todas las escrituras.
        throw new ErrorEstacion(datos.error.codigo, mensajeConNvs(datos.error.mensaje, detalles), respuesta.status, detalles);
      }
      throw new ErrorEstacion("respuesta_invalida", `HTTP ${respuesta.status} sin cuerpo de error`, respuesta.status);
    }
    return datos;
  }

  /**
   * `GET /api/info`. No rechaza una versión de la API que la web no entiende: la
   * estación se puede dar de alta igual y queda marcada como incompatible
   * (`apiCompatible`).
   */
  async info(): Promise<InfoEstacion> {
    return comprobarInfo(await this.peticion("GET", "/api/info"));
  }

  /** `GET /api/estado`. */
  async estado(): Promise<EstadoEstacion> {
    return comprobarEstado(await this.peticion("GET", "/api/estado"));
  }

  /**
   * `GET /api/historial` (capacidad `historial`): una página de las muestras por minuto
   * que la estación guarda en memoria de sus últimas 24 h, desde la primera con
   * `uptime_s >= desde_s` y como mucho `limite` (240 si falta o si es mayor). Para
   * recorrerlo entero, se vuelve a pedir con `desde_s: siguiente_s` hasta que sea `null`.
   */
  async historial(opciones: { desde_s?: number; limite?: number } = {}): Promise<HistorialEstacion> {
    const consulta = new URLSearchParams();
    if (opciones.desde_s !== undefined) consulta.set("desde_s", String(opciones.desde_s));
    if (opciones.limite !== undefined) consulta.set("limite", String(opciones.limite));
    const cadena = consulta.toString();
    return comprobarHistorial(await this.peticion("GET", `/api/historial${cadena ? `?${cadena}` : ""}`));
  }

  /**
   * `GET /api/registro` (capacidad `registro`): los últimos 16 arranques de la placa, con
   * su motivo y cuánto estuvo encendida en cada uno.
   */
  async registro(): Promise<RegistroArranques> {
    return comprobarRegistro(await this.peticion("GET", "/api/registro"));
  }

  /**
   * `GET /api/placa` (capacidad `placa`): la ficha de la placa, con su chip, su red, el bus
   * I²C y lo que contesta en él, cada sensor, cada salida y los pines que no están libres.
   * La placa puede tardar unos 25 ms más de lo normal: una vez por minuto escanea el bus.
   */
  async placa(): Promise<FichaPlaca> {
    return comprobarPlaca(await this.peticion("GET", "/api/placa"));
  }

  /**
   * Las consignas con las que regula la caja. Es `GET /api/consignas`, salvo con la opción
   * `ciclo` y el ciclo día y noche de la placa en el tramo de noche: entonces, las de noche.
   */
  async consignas(): Promise<Consignas> {
    return this.conCiclo ? this.consignasEnVigor() : this.consignasDeDia();
  }

  /** `GET /api/consignas` tal cual: con el ciclo día y noche en la placa, las de día. */
  async consignasDeDia(): Promise<Consignas> {
    return comprobarConsignas(await this.peticion("GET", "/api/consignas"));
  }

  /**
   * Las consignas del tramo en vigor de una estación con la capacidad `ciclo`: las del tramo de
   * más que rija (`ciclo.extra` del estado, capacidad `tramos`), las de noche del grupo `ciclo` de
   * `/api/funciones` si su estado dice `noche`, y las de `/api/consignas` si no. `estado` ahorra
   * pedirlo si ya se tiene.
   */
  async consignasEnVigor(estado?: Pick<EstadoEstacion, "ciclo">): Promise<Consignas> {
    const ciclo = (estado ?? (await this.estado())).ciclo;
    const extra = ciclo?.activo ? (ciclo.extra ?? null) : null;
    if (extra !== null) {
      const tramo = (await this.funciones()).ciclo?.tramos?.[extra];
      if (tramo) return tramo.consignas;
    } else if (ciclo?.activo && ciclo.tramo === "noche") {
      const noche = (await this.funciones()).ciclo?.noche;
      if (noche) return noche;
    }
    return this.consignasDeDia();
  }

  /**
   * Cambia las consignas con las que regula la caja y devuelve las que quedan en uso. Es
   * `PUT /api/consignas`, salvo con la opción `ciclo` y el ciclo día y noche de la placa activo:
   * entonces el cambio va al tramo en vigor (de noche, a `ciclo.noche` de `/api/funciones`; en un
   * tramo de más, a su entrada de `ciclo.tramos`, que se manda entera), y lo que es de la caja y
   * no de un tramo (tiempos máximos y ráfagas) va a todos los demás, para que no se pierda al
   * cambiar de tramo. Si alguno no lo admite, no se envía nada.
   */
  async cambiarConsignas(cambio: ConsignasParciales): Promise<Consignas> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    if (!this.conCiclo) return this.cambiarConsignasDeDia(cambio);
    const ciclo = (await this.estado()).ciclo;
    if (!ciclo?.activo) return this.cambiarConsignasDeDia(cambio);
    const extra = ciclo.extra ?? null;
    const deNoche = extra === null && ciclo.tramo === "noche";
    const deLaCaja = parteDeLaCaja(cambio);
    const hayDeLaCaja = Object.keys(deLaCaja).length > 0;
    if (!hayDeLaCaja && extra === null) return deNoche ? this.cambiarConsignasDeNoche(cambio) : this.cambiarConsignasDeDia(cambio);
    const dia = await this.consignasDeDia();
    const enPlaca = (await this.funciones()).ciclo;
    if (!enPlaca) return deNoche ? this.cambiarConsignasDeNoche(cambio) : this.cambiarConsignasDeDia(cambio);
    const tramos = enPlaca.tramos ?? [];
    if (extra !== null && !tramos[extra]) {
      throw new ErrorEstacion("respuesta_invalida", "El estado dice un tramo que /api/funciones no trae");
    }
    // Se valida todo antes de enviar nada: el tramo en vigor con el cambio entero y los demás con
    // lo que es de la caja.
    const enVigor = combinarYValidar(extra !== null ? tramos[extra].consignas : deNoche ? enPlaca.noche : dia, cambio);
    if (!enVigor.ok) {
      throw new ErrorEstacion("consigna_invalida", "Hay consignas que no valen; no se ha cambiado nada", 422, enVigor.detalles);
    }
    const elOtro = (consignas: Consignas, cual: string): Consignas => {
      const r = combinarYValidar(consignas, deLaCaja);
      if (!r.ok) {
        throw new ErrorEstacion("consigna_invalida", `Las consignas ${cual} del ciclo no admiten ese cambio; no se ha cambiado nada`, 422, r.detalles);
      }
      return r.consignas;
    };
    const diaEnVigor = extra === null && !deNoche;
    if (hayDeLaCaja && !diaEnVigor) elOtro(dia, "de día");
    if (hayDeLaCaja && !deNoche) elOtro(enPlaca.noche, "de noche");
    const nuevosTramos = tramos.map((t, i) => ({
      desde_min: t.desde_min,
      consignas: i === extra ? enVigor.consignas : hayDeLaCaja ? elOtro(t.consignas, `del tramo de las ${horaDeMinuto(t.desde_min)}`) : t.consignas,
    }));
    const tramosCambian = extra !== null || (hayDeLaCaja && tramos.length > 0);
    // Primero el tramo en vigor. Lo del grupo `ciclo` (la noche y los tramos de más) va en un solo PUT.
    const delCiclo: NonNullable<FuncionesParciales["ciclo"]> = {
      ...(deNoche ? { noche: cambio } : hayDeLaCaja ? { noche: deLaCaja } : {}),
      ...(tramosCambian ? { tramos: nuevosTramos } : {}),
    };
    if (diaEnVigor) {
      const nuevas = await this.cambiarConsignasDeDia(cambio);
      await this.cambiarConsignasDelCiclo(delCiclo);
      return nuevas;
    }
    const nuevo = await this.cambiarConsignasDelCiclo(delCiclo);
    if (hayDeLaCaja) await this.cambiarConsignasDeDia(deLaCaja);
    // La placa devuelve los tramos por su hora, que es el orden de `extra`.
    return extra !== null ? (nuevo.tramos?.[extra]?.consignas ?? enVigor.consignas) : nuevo.noche;
  }

  /** `PUT /api/consignas` tal cual: con el ciclo día y noche en la placa, cambia las de día. */
  async cambiarConsignasDeDia(cambio: ConsignasParciales): Promise<Consignas> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarConsignas(await this.peticion("PUT", "/api/consignas", cambio));
  }

  /**
   * Cambia las consignas de noche del ciclo (`ciclo.noche` de `PUT /api/funciones`, capacidad
   * `ciclo`) y devuelve las que quedan. Un rechazo sale como `consigna_invalida`, con los campos
   * sin el `ciclo.noche.` de delante, igual que el de `PUT /api/consignas`.
   */
  async cambiarConsignasDeNoche(cambio: ConsignasParciales): Promise<Consignas> {
    return (await this.cambiarConsignasDelCiclo({ noche: cambio })).noche;
  }

  /**
   * Cambia consignas del grupo `ciclo` (las de noche o las de los tramos de más) y devuelve el
   * grupo que queda. Un rechazo sale como `consigna_invalida`, con los campos sin el
   * `ciclo.noche.` o el `ciclo.tramos.<i>.consignas.` de delante.
   */
  private async cambiarConsignasDelCiclo(ciclo: NonNullable<FuncionesParciales["ciclo"]>): Promise<CicloPlaca> {
    let funciones: FuncionesEstacion;
    try {
      funciones = await this.cambiarFunciones({ ciclo });
    } catch (e) {
      if (e instanceof ErrorEstacion && e.codigo === "funcion_invalida") {
        const detalles = e.detalles.map((d) => ({ campo: d.campo.replace(/^ciclo\.(noche|tramos\.\d+\.consignas)\.?/, ""), motivo: d.motivo }));
        throw new ErrorEstacion("consigna_invalida", "Hay consignas que no valen; no se ha cambiado nada", e.estadoHttp, detalles);
      }
      throw e;
    }
    if (!funciones.ciclo) {
      throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/funciones no trae el grupo ciclo");
    }
    return funciones.ciclo;
  }

  /** `GET /api/ajustes` (capacidad `ajustes`). */
  async ajustes(): Promise<Ajustes> {
    return comprobarAjustes(await this.peticion("GET", "/api/ajustes"));
  }

  /** `PUT /api/ajustes`. Devuelve los ajustes completos que quedan en uso. */
  async cambiarAjustes(cambio: AjustesParciales): Promise<Ajustes> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarAjustes(await this.peticion("PUT", "/api/ajustes", cambio));
  }

  /**
   * `PUT /api/ajustes` con `salidas_activas_bajo` (capacidad `polaridad`): qué salidas se
   * activan con el pin a nivel bajo. La estación pide siempre su contraseña de
   * actualización (`clave`), tenga o no token; falla con `polaridad_protegida` (403) si no
   * tiene ninguna. Devuelve los ajustes que quedan guardados; la estación se reinicia
   * enseguida para aplicarlos y deja de responder unos segundos.
   */
  async cambiarPolaridad(salidas: IdActuador[], clave: string): Promise<Ajustes> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarAjustes(await this.peticion("PUT", "/api/ajustes", { salidas_activas_bajo: salidas }, clave));
  }

  /**
   * `GET /api/composicion` (capacidad `composicion`): qué conmuta cada salida (MOSFET, relé,
   * SSR o sin declarar), su polaridad y si admite PWM.
   */
  async composicion(): Promise<ComposicionEstacion> {
    return comprobarComposicion(await this.peticion("GET", "/api/composicion"));
  }

  /**
   * `PUT /api/composicion` (capacidad `composicion`): cambia el conmutador o la polaridad de
   * una o varias salidas; lo que no se nombra queda como está. Pide siempre la contraseña de
   * actualización (`clave`), como la polaridad; falla con `composicion_protegida` (403) si la
   * estación no tiene ninguna y con `composicion_invalida` (422) si algo no vale. Devuelve la
   * composición guardada, con `reinicio: true` si ha cambiado algo: la estación se reinicia
   * enseguida para aplicarla y deja de responder unos segundos.
   */
  async cambiarComposicion(cambio: CambioComposicion, clave: string): Promise<ComposicionEstacion> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarComposicion(await this.peticion("PUT", "/api/composicion", cambio, clave));
  }

  /**
   * `POST /api/calibracion/co2` (capacidad `calibracion_co2`): recalibra el SCD40
   * diciéndole la concentración real de CO₂, entero de 400 a 2000 ppm. Falla con
   * `no_preparado` (409) si el sensor no lleva 3 minutos midiendo sin fallos y con
   * `calibracion_rechazada` si el sensor no la acepta. La estación tarda cerca de un
   * segundo en responder y el SCD40 queda unos segundos sin lectura.
   */
  async calibrarCo2(referencia_ppm: number): Promise<CalibracionCo2> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarCalibracionCo2(await this.peticion("POST", "/api/calibracion/co2", { referencia_ppm }));
  }

  /** `GET /api/calibracion/agua` (capacidad `ph_ec`): cómo va la calibración de cada sonda. */
  async calibracionesAgua(): Promise<CalibracionesAgua> {
    return comprobarCalibracionesAgua(await this.peticion("GET", "/api/calibracion/agua"));
  }

  /**
   * `POST /api/calibracion/agua` (capacidad `ph_ec`): pone un punto de una sonda, o los borra.
   * Contesta 202 enseguida y la placa lo hace en unos 3 s: el resultado, en `calibracionesAgua`.
   * Pide siempre la contraseña de actualización (`clave`). `falta_punto_medio` (409) si se pide el
   * pH 4 o el 10 sin el 7, y `no_preparado` (409) si la sonda no mide bien o ya se está calibrando.
   */
  async calibrarAgua(peticion: PeticionCalibracionAgua, clave: string): Promise<CalibracionesAgua> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarCalibracionesAgua(await this.peticion("POST", "/api/calibracion/agua", peticion, clave));
  }

  /** `GET /api/calibracion/suelo` (capacidad `suelo`): los dos puntos de cada sonda. */
  async calibracionesSuelo(): Promise<CalibracionesSuelo> {
    return comprobarCalibracionesSuelo(await this.peticion("GET", "/api/calibracion/suelo"));
  }

  /**
   * `PUT /api/calibracion/suelo` (capacidad `suelo`): guarda los dos puntos de una sonda, o los
   * borra con `null`. Pide siempre la contraseña de actualización (`clave`): `calibracion_protegida`
   * (403) si la estación no tiene ninguna, `calibracion_invalida` (422) si los puntos no valen y
   * `no_instalado` (409) si la caja no lleva esa sonda. No reinicia la estación.
   */
  async calibrarSuelo(cambio: Partial<Record<IdSondaSuelo, CalibracionSuelo | null>>, clave: string): Promise<CalibracionesSuelo> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarCalibracionesSuelo(await this.peticion("PUT", "/api/calibracion/suelo", cambio, clave));
  }

  /**
   * `POST /api/pausa` (capacidad `pausa`): empieza la pausa de mantenimiento o la alarga.
   * `duracion_s`, entero de 60 a 1800. Mientras dura, la caja no nebuliza, ventila ni
   * calienta; se termina sola. Pedirla otra vez nunca la acorta.
   */
  async pausar(duracion_s: number): Promise<Pausa> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarPausa(await this.peticion("POST", "/api/pausa", { duracion_s }));
  }

  /** `DELETE /api/pausa`: termina la pausa de mantenimiento. Sin pausa en curso no es un error. */
  async reanudar(): Promise<Pausa> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarPausa(await this.peticion("DELETE", "/api/pausa"));
  }

  /**
   * `PUT /api/servicio` (capacidad `fuera_de_servicio`): pone la caja fuera de servicio
   * (`true`: todo apagado y sin regular hasta nuevo aviso, también tras un reinicio o una
   * actualización) o la reactiva (`false`: vuelve a regular con sus consignas). Pedir lo
   * que ya hay no es un error.
   */
  async cambiarServicio(fuera_de_servicio: boolean): Promise<Servicio> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarServicio(await this.peticion("PUT", "/api/servicio", { fuera_de_servicio }));
  }

  /**
   * `PUT /api/nombre` (capacidad `nombre`): cambia el nombre de la estación. La estación
   * lo normaliza y valida como su portal, lo guarda y se anuncia por mDNS como
   * `setops-<nombre>.local` sin perder la WiFi. Pedir el que ya tiene no es un error.
   */
  async cambiarNombre(nombre: string): Promise<CambioNombre> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarCambioNombre(await this.peticion("PUT", "/api/nombre", { nombre }));
  }

  /** `GET /api/hora` (capacidad `hora`): la hora de pared que tiene la placa. */
  async hora(): Promise<HoraPlaca> {
    return comprobarHora(await this.peticion("GET", "/api/hora"));
  }

  /**
   * `PUT /api/hora` (capacidad `hora`): le pone la hora de pared, con el desfase de la zona y
   * el próximo cambio de hora (`horaDeLaWeb`). Escritura con el token, como las demás.
   */
  async ponerHora(hora: PeticionHora): Promise<HoraPlaca> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarHora(await this.peticion("PUT", "/api/hora", hora));
  }

  /** `GET /api/funciones` (capacidades `luz`, `recirculacion` y `rellenado`). */
  async funciones(): Promise<FuncionesEstacion> {
    return comprobarFunciones(await this.peticion("GET", "/api/funciones"));
  }

  /**
   * `PUT /api/funciones`: cambia lo que se nombra (parcial, todo o nada) sin reiniciar. Falla
   * con `funcion_invalida` (422) si algo no vale. Devuelve todos los parámetros que quedan.
   */
  async cambiarFunciones(cambio: FuncionesParciales): Promise<FuncionesEstacion> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarFunciones(await this.peticion("PUT", "/api/funciones", cambio));
  }

  /**
   * `POST /api/rellenado/rearmar` (capacidad `rellenado`): deja que la bomba bloqueada vuelva a
   * llenar. Rearmar una que no está bloqueada no hace nada. Falla con `sin_rellenado` (409) si
   * la caja no tiene bomba montada.
   */
  async rearmarRellenado(): Promise<EstadoRellenado> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarRellenado(await this.peticion("POST", "/api/rellenado/rearmar", {}));
  }

  /**
   * `POST /api/riego/desbloquear` (capacidad `riego`): quita el bloqueo del riego. Pide siempre la
   * contraseña de actualización (`clave`); falla con `riego_protegido` (403) si la estación no
   * tiene ninguna y con `sin_riego` (409) si la caja no tiene riego montado.
   */
  async desbloquearRiego(clave: string): Promise<EstadoRiego> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarRiego(await this.peticion("POST", "/api/riego/desbloquear", {}, clave));
  }

  /**
   * `POST /api/co2/desbloquear` (capacidad `co2`): quita el bloqueo de la válvula de CO₂. Pide siempre
   * la contraseña de actualización (`clave`); falla con `co2_protegido` (403) si la estación no tiene
   * ninguna y con `sin_co2` (409) si la caja no tiene la válvula montada.
   */
  async desbloquearCo2(clave: string): Promise<EstadoCo2> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarCo2(await this.peticion("POST", "/api/co2/desbloquear", {}, clave));
  }

  /**
   * `POST /api/prueba` (capacidad `prueba`): enciende una salida unos segundos, o la hace
   * parpadear, para comprobar el cableado; se apaga sola. Pide siempre la contraseña de
   * actualización de la estación (`clave`), tenga o no token.
   */
  async probarSalida(
    prueba: { actuador: string; duracion_s: number; repeticiones?: number },
    clave: string,
  ): Promise<Prueba> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarPrueba(await this.peticion("POST", "/api/prueba", prueba, clave));
  }

  /** `GET /api/manual` (capacidad `manual`): el modo de cada una de las cuatro salidas de siempre. */
  async manual(): Promise<ModosManual> {
    return comprobarManual(await this.peticion("GET", "/api/manual"));
  }

  /**
   * `PUT /api/manual` (capacidad `manual`): pone en `auto`, `encendido` o `apagado` las salidas
   * que se nombran y deja las demás. Pide siempre la contraseña de actualización (`clave`), también
   * para volver a `auto`; falla con `manual_desactivado` (403) si la estación no tiene ninguna,
   * con `manual_invalido` (422) si el cuerpo no vale y con `no_instalado` (409) al encender un
   * calentador que la caja no lleva. Encendido a mano no tiene tiempo máximo y vive en RAM: un
   * reinicio lo devuelve todo a `auto`. Devuelve el modo de las cuatro.
   */
  async cambiarManual(cambio: CambioManual, clave: string): Promise<ModosManual> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarManual(await this.peticion("PUT", "/api/manual", cambio, clave));
  }

  /** `GET /api/luces` (capacidad `luces_a_mano`): cada luz instalada, en su horario o a mano. */
  async luces(): Promise<LucesAMano> {
    return comprobarLuces(await this.peticion("GET", "/api/luces"));
  }

  /**
   * `PUT /api/luces` (capacidad `luces_a_mano`): enciende o apaga un tiempo las luces que se nombran,
   * o las devuelve a su horario (`auto`), y deja las demás. Pide siempre la contraseña de
   * actualización (`clave`); falla con `manual_desactivado` (403) si la estación no tiene ninguna y
   * con `luces_invalidas` (422). Vive en RAM. Devuelve cómo queda cada luz.
   */
  async cambiarLuces(cambio: CambioLuces, clave: string): Promise<LucesAMano> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    return comprobarLuces(await this.peticion("PUT", "/api/luces", cambio, clave));
  }

  /**
   * `PUT /api/clave` (capacidad `cambiar_clave`): cambia la contraseña de actualización por
   * `nueva`, o la quita con `null`, con la actual (`actual`) como `Authorization: Bearer`. Falla
   * con `no_autorizado` (401) si la actual no vale, `demasiados_intentos` (429) tras cinco
   * fallos seguidos, `clave_desactivada` (403) si la estación no tiene contraseña y
   * `clave_invalida` (422) si la nueva no cumple las reglas. Ninguna de las dos sale en un error.
   */
  async cambiarClave(nueva: string | null, actual: string): Promise<RespuestaClave> {
    if (!apiCompatible(this.versionApi)) {
      throw new ErrorEstacion("api_incompatible", `No se le envían cambios: ${motivoIncompatible(this.versionApi!)}`);
    }
    const respuesta = leerRespuestaClave(await this.peticion("PUT", "/api/clave", { nueva }, actual));
    if (!respuesta) throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/clave no tiene la forma esperada");
    return respuesta;
  }
}
