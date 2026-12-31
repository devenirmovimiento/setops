// Recolector: un único proceso del servidor que sondea cada estación cada 10 s
// (docs/api.md recomienda 10 s y prohíbe bajar de 5 s), guarda en memoria el último
// estado para el panel y escribe una lectura por minuto en SQLite para el histórico.
//
// Las páginas leen de aquí, no de las estaciones: da igual cuántos navegadores tengan
// el panel abierto, cada estación recibe la misma carga.

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ClienteEstacion, type OpcionesCliente } from "./api-estacion/cliente";
import { motorAlertas, type MotorAlertas } from "./alertas";
import { motorReglas, type MotorReglas } from "./reglas";
import { anotarArranques } from "./arranques";
import { consignasEfectivas } from "./api-estacion/consignas";
import { PAUSA_MAXIMA_S } from "./api-estacion/pausa";
import { horaDeLaWeb, motivoParaPonerHora } from "./api-estacion/hora";
import { zonaHoraria } from "./zona-horaria";
import {
  CAPACIDADES,
  CODIGO_SIN_AGUA,
  CODIGO_SIN_EFECTO,
  IDS_ACTUADOR,
  ORIGEN_DEPOSITO,
  ORIGEN_HORA,
  esFalloDeCorteDeLuz,
  esFalloDeMaximo,
  MOTIVO_TOPE_DIARIO,
  ORIGEN_BANDEJA,
  ORIGEN_RELLENADO,
  ORIGEN_RIEGO,
  CODIGO_CO2_PELIGROSO,
  MOTIVO_FUERA_DE_SERVICIO,
  MOTIVO_PAUSA,
  nombreSalida,
  nombreOrigenFallo,
  ORIGEN_BUS,
  type Consignas,
  type EstadoEstacion,
  type FuncionesEstacion,
  type InfoEstacion,
  type ModosManual,
  type RegistroArranques,
} from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { enPuntoDeGuardado, enSegundoPlano } from "./db/segundo-plano";
import { avisarCambio } from "./en-vivo-servidor";
import { actualizarIdentidad, avisoIncompatible, buscarEstacion, clienteDe, listarEstaciones, marcarVista, type Estacion } from "./estaciones";
import {
  anotarEvento,
  anotarFinPausa,
  anotarManual,
  anotarPausa,
  anotarServicio,
  ultimoEventoDePausa,
  ultimoModoManual,
  ultimoEventoDeServicio,
  type NuevoEvento,
} from "./eventos";
import { liderActual, soltarLiderazgo, tomarLiderazgo } from "./lider";
import { PARADA_LARGA_MS, anotarFinDeTrabajo, anotarParada, ultimoTrabajo } from "./parada";
import { MARGEN_CONDENSACION_FRIO_C, riesgoCondensacion } from "./psicrometria";
import { funcionesDe, instaladosDe, rellenarConHistorial, type ResultadoRelleno } from "./relleno-historial";
import { anotarResumenCorte, ultimaAntesDelCorte } from "./resumen-corte";
import {
  actividadDe,
  agregarHoras,
  anotarMuestra,
  inicioHora,
  guardarLectura,
  muestrasVacias,
  ultimaLecturaGuardada,
  type ActividadDelMinuto,
  type MuestrasActividad,
} from "./historico";
import { micelioAlCerrarHora } from "./micelio-datos";
import { opcionalesDeEstado, recalcularEquipo } from "./equipo";
import { esperasDeReparto, TurnosSondeo } from "./turnos-sondeo";

/** Cada cuánto se pregunta a cada estación por `/api/estado`. */
export const PERIODO_SONDEO_MS = 10_000;
/** Cada cuánto se guarda una lectura en el histórico. */
export const PERIODO_GUARDADO_S = 60;
/** Las consignas guardadas en la caja: las del formulario. En modo `vpd` no son las de `vivo.consignas`. */
export function consignasPuestas(vivo: Pick<EstadoVivo, "consignas" | "consignasPuestas"> | null | undefined): Consignas | null {
  return vivo?.consignasPuestas ?? vivo?.consignas ?? null;
}

/** Cada cuánto se vuelven a pedir las consignas (para superponerlas en las gráficas). */
export const PERIODO_CONSIGNAS_MS = 60_000;
/**
 * Sin una respuesta buena en este tiempo, la estación se da por desconectada. Dos
 * sondeos fallidos seguidos: un fallo suelto de la WiFi no dispara el aviso, y una
 * estación caída aparece como desconectada en menos de 40 s (25 s + sondeo + refresco).
 */
export const UMBRAL_DESCONEXION_MS = 25_000;
/**
 * Cada cuánto se vuelve a pedir `/api/info` para refrescar nombre, versiones y
 * capacidades. También se pide al primer sondeo y cuando `uptime_s` baja (la estación
 * se ha reiniciado, quizá con un firmware nuevo).
 */
export const PERIODO_INFO_MS = 10 * 60_000;
/** Si `/api/info` falla, se reintenta al cabo de este tiempo y no en cada sondeo. */
export const REINTENTO_INFO_MS = 60_000;
/** Tiempo máximo de cada petición a una estación. */
export const TIMEOUT_PETICION_MS = 3_000;
/**
 * Lo que espera como mucho una página a que se sondee una estación de la que aún no se sabe
 * nada: algo más que una petición. Pasado esto se pinta con lo que haya («comprobando»).
 */
export const ESPERA_PAGINA_MS = TIMEOUT_PETICION_MS + 1_000;
/** Parte del periodo a lo largo de la que se reparten los sondeos con muchas cajas; el resto queda para acabarlos. */
export const PARTE_REPARTO = 0.6;
/** Con el sondeo periódico en marcha, hasta esta edad vale lo que hay en memoria: le tocará su turno. */
const VALE_EN_MEMORIA_MS = 6 * PERIODO_SONDEO_MS;
/**
 * Tras un `PUT /api/hora` que falla no se vuelve a intentar hasta pasado esto: un token que
 * no vale o un firmware que la rechaza no deben llevarse una petición en cada sondeo.
 */
export const REINTENTO_HORA_MS = 10 * 60_000;
/** Tras ponerla bien, tampoco antes de esto: el siguiente sondeo puede traer aún la de antes. */
export const ESPERA_TRAS_HORA_MS = 60_000;

export interface EstadoVivo {
  estacionId: number;
  /** Última respuesta buena de `/api/estado`. Se conserva aunque luego deje de responder. */
  estado: EstadoEstacion | null;
  /**
   * Las consignas con las que regula la caja. En una que regula la humedad por VPD (capacidad
   * `humedad_vpd`), con la humedad objetivo que dice su estado en cada sondeo
   * (`consignasEfectivas`): es lo que usan la franja, las alertas de consigna, el tiempo en
   * consigna y lo que se guarda con cada lectura. Las guardadas, en `consignasPuestas`.
   */
  consignas: Consignas | null;
  /**
   * Las consignas tal como las tiene guardadas la caja: lo que rellena el formulario y lo que se
   * compara con un perfil. Solo difieren de `consignas` en modo `vpd`; sin poner, son las mismas.
   */
  consignasPuestas?: Consignas | null;
  /** ms Unix de la última respuesta buena de `/api/estado`. */
  ultimaRespuesta: number | null;
  /** ms Unix de las últimas consignas leídas. */
  consignasLeidas: number | null;
  /**
   * `GET /api/funciones` (horario de la luz, recirculación, bomba), con las capacidades `luz`,
   * `recirculacion`, `rellenado`, `riego`, `secado`, `frio` o `co2`; se lee como las consignas, una vez por minuto.
   */
  funciones?: FuncionesEstacion | null;
  /** ms Unix de las últimas funciones leídas. */
  funcionesLeidas?: number | null;
  ultimoIntento: number | null;
  /** Error del último sondeo, o `null` si fue bien. */
  error: string | null;
  /**
   * Aviso grave del último sondeo que no es una desconexión: en la dirección responde
   * otra estación, o no se ha podido guardar la lectura. `null` si no hay.
   */
  avisoGrave?: Aviso | null;
}

export type Conexion = "conectada" | "desconectada" | "comprobando";

export function conexionDe(vivo: EstadoVivo | undefined, ahora = Date.now()): Conexion {
  if (!vivo || vivo.ultimoIntento === null) return "comprobando";
  if (vivo.ultimaRespuesta !== null && ahora - vivo.ultimaRespuesta <= UMBRAL_DESCONEXION_MS) return "conectada";
  return "desconectada";
}

export interface Aviso {
  tipo:
    | "desconectada"
    | "fallo_sensor"
    | "sin_lectura"
    | "otra_estacion"
    | "incompatible"
    | "error_guardado"
    | "condensacion";
  mensaje: string;
  /**
   * Identifica el aviso de un refresco a otro cuando su mensaje cambia con el tiempo
   * («desde hace…»), para anunciarlo solo cuando aparece. Si falta, vale `tipo` + `mensaje`.
   */
  clave?: string;
  /** Se muestra resaltado: la estación no se está vigilando como debería. */
  grave?: boolean;
}

function hace(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 172_800) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86_400)} d`;
}

/**
 * Avisos visibles de una estación: otra estación en su dirección, API incompatible (si
 * se pasa la fila de la estación), desconexión, sensores que fallan y riesgo de
 * condensación (punto de rocío a menos de 1 °C de la temperatura, o de 2 con aparato de frío). Es un aviso, no una
 * alerta: no se notifica ni queda en el registro.
 */
export function avisosDe(
  vivo: EstadoVivo | undefined,
  ahora = Date.now(),
  estacion?: Pick<Estacion, "version_api">,
): Aviso[] {
  const avisos: Aviso[] = [];
  const incompatible = estacion ? avisoIncompatible(estacion) : null;
  if (incompatible) {
    avisos.push({
      tipo: "incompatible",
      grave: true,
      mensaje: `Incompatible: ${incompatible}. Mientras tanto no se le cambian las consignas.`,
    });
  }
  // Lo que responde no es esta estación: lo demás (desconexión, sensores) sería de la otra.
  if (vivo?.avisoGrave?.tipo === "otra_estacion") return [...avisos, vivo.avisoGrave];
  const conexion = conexionDe(vivo, ahora);
  if (!vivo || conexion === "comprobando") return avisos;
  if (vivo.avisoGrave) avisos.push(vivo.avisoGrave);
  if (conexion === "desconectada") {
    avisos.push({
      grave: true,
      tipo: "desconectada",
      clave: "desconectada",
      mensaje:
        vivo.ultimaRespuesta === null
          ? `No responde${vivo.error ? `: ${vivo.error}` : ""}`
          : `No responde desde hace ${hace(ahora - vivo.ultimaRespuesta)}${vivo.error ? ` (${vivo.error})` : ""}`,
    });
    // Con la estación caída, los datos de sensores que se tienen son viejos: no se avisa por ellos.
    return avisos;
  }
  const estado = vivo.estado;
  if (!estado) return avisos;
  const conFallo = new Set<string>();
  for (const f of estado.fallos) {
    conFallo.add(f.sensor);
    avisos.push({
      tipo: "fallo_sensor",
      clave: `fallo_sensor:${f.sensor}:${f.codigo}`,
      mensaje: `${nombreOrigenFallo(f.sensor)}: ${f.mensaje} (desde hace ${hace((estado.uptime_s - f.desde_s) * 1000)})`,
    });
  }
  // docs/api.md: en los primeros 30 s un sensor puede ir con ok: false sin fallo.
  if (estado.uptime_s > 30) {
    for (const [id, s] of Object.entries(estado.sensores)) {
      // El sensor de nivel del depósito no da lecturas (y sin flotador su `ok` es null).
      if (id === ORIGEN_DEPOSITO) continue;
      // Un SCD40 que la caja no lleva (`instalado: false`, firmware 0.31.0) va con `ok: false` a
      // propósito: no es un sensor sin lectura.
      if ((s as { instalado?: boolean }).instalado === false) continue;
      if (!s.ok && !conFallo.has(id)) {
        avisos.push({ tipo: "sin_lectura", mensaje: `${id.toUpperCase()}: sin lectura válida` });
      }
    }
  }
  // Con un aparato de frío hay superficies más frías que el aire: condensa antes y hay qué mirar.
  const conFrio = Object.values(estado.actuadores).some((a) => a.funcion === "frio" && a.instalado);
  if (riesgoCondensacion(estado.control.temperatura_c, estado.control.humedad_pct, conFrio ? MARGEN_CONDENSACION_FRIO_C : undefined)) {
    avisos.push({
      tipo: "condensacion",
      clave: "condensacion",
      mensaje: conFrio
        ? `Riesgo de condensación: la caja está a menos de ${MARGEN_CONDENSACION_FRIO_C} °C de su punto de rocío y el aparato de frío la enfría más. Mira su desagüe y que no gotee sobre la electrónica ni el cultivo`
        : "Riesgo de condensación: el aire está casi saturado",
    });
  }
  return avisos;
}

/**
 * Lo que el recolector recuerda de cada estación para anotar en el registro de eventos
 * solo los cambios (src/lib/eventos.ts). Vive en memoria: tras reiniciar la web, el
 * primer sondeo fija la referencia sin anotar nada, así que no salen reconexiones,
 * fallos ni reinicios falsos.
 */
interface Seguimiento {
  /** ms Unix del primer sondeo de este proceso. */
  primerIntento: number;
  /** `null` = aún sin referencia (no ha respondido ni lleva 25 s sin responder). */
  conexion: "conectada" | "desconectada" | null;
  /** MAC de la otra estación que responde en su dirección, o `null`. */
  otraMac: string | null;
  /** Fallos de sensor activos y desde cuándo (ms; `null` si ya estaban al empezar). */
  /** Por sensor; el CO₂ peligroso va aparte, para que otro fallo de la misma válvula no lo tape. */
  fallos: Map<string, { sensor: string; codigo: string; desde: number | null }> | null;
  /** Último motivo de cada actuador, sin contar la pausa de mantenimiento ni el fuera de servicio. */
  motivos: Map<string, string> | null;
  /** Si estaba en pausa de mantenimiento en el último sondeo; `null` = aún sin referencia. */
  pausa: boolean | null;
  /** Si estaba fuera de servicio en el último sondeo; `null` = aún sin referencia. */
  fueraDeServicio: boolean | null;
  /** El modo manual de las cuatro de siempre en el último sondeo; `null` = aún sin referencia o sin la capacidad. */
  manual?: ModosManual | null;
}

/** Lo que se sabe de una estación a la que aún no se ha preguntado. */
function vivoVacio(estacionId: number): EstadoVivo {
  return {
    estacionId,
    estado: null,
    consignas: null,
    ultimaRespuesta: null,
    consignasLeidas: null,
    ultimoIntento: null,
    error: null,
    avisoGrave: null,
  };
}

/** Espera a `promesa` como mucho `ms`; el temporizador no mantiene vivo el proceso. */
async function comoMucho(promesa: Promise<unknown>, ms: number): Promise<void> {
  let t: NodeJS.Timeout | undefined;
  const limite = new Promise<void>((listo) => {
    t = setTimeout(listo, ms);
    t.unref();
  });
  try {
    await Promise.race([promesa, limite]);
  } finally {
    clearTimeout(t);
  }
}

export interface OpcionesVuelta {
  /**
   * Reparte los sondeos a lo largo de este tiempo en vez de pedirlos todos a la vez
   * (src/lib/turnos-sondeo.ts). Las estaciones de las que aún no se sabe nada no esperan.
   */
  reparto_ms?: number;
  /**
   * Lo que se espera a los sondeos antes de evaluar las alertas con lo que se sepa: con
   * muchas cajas caídas, sus esperas no retrasan los avisos de las demás. Sin él, a todos.
   */
  limite_ms?: number;
}

export interface OpcionesRecolector {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  cliente?: OpcionesCliente;
  /** Motor de alertas al que se pasa el estado en cada vuelta. Sin él no hay alertas. */
  alertas?: MotorAlertas;
  /**
   * Reglas de la persona (src/lib/reglas.ts): se evalúan tras cada vuelta, como mucho una vez
   * por minuto, solo en el proceso que sondea. Sin él no se evalúan.
   */
  reglas?: MotorReglas;
  /**
   * Con `liderazgo`: se llama al volver a sondear tras más de `PARADA_LARGA_MS` sin que lo hiciera
   * ningún proceso, con el inicio y el final de la parada en ms Unix (src/lib/parada.ts).
   */
  alVolverDeParada?: (desde: number, hasta: number) => void;
  /**
   * Repartir el trabajo con otros procesos sobre la misma base (src/lib/lider.ts): solo
   * el que tiene el cerrojo sondea en cada vuelta, guarda lecturas, anota eventos y evalúa
   * alertas. Lo usa el recolector del proceso; los tests lo activan cuando lo prueban.
   */
  liderazgo?: boolean;
  /** Identificador de este proceso en el cerrojo. Por defecto, uno aleatorio. */
  instancia?: string;
  /** Zona con la que se pone la hora a las estaciones. Por defecto, `SETOPS_TZ` (`zonaHoraria`). */
  zona?: () => string;
}

/** Lo que un sondeo tiene que escribir en la base. */
interface PorGuardar {
  estacion: Estacion;
  escribir: (db: DatabaseSync) => void;
  /** Tras confirmarse en la base. */
  hecho: () => void;
  /** Si no se ha podido: que el siguiente sondeo lo intente otra vez. */
  fallido: () => void;
}

/** Cómo se cuenta que un fallo de la válvula de CO₂ ha terminado. */
function finDeFalloCo2(codigo: string): string {
  if (codigo === CODIGO_CO2_PELIGROSO) return "el CO₂ de la caja vuelve a un nivel normal";
  if (codigo === CODIGO_SIN_EFECTO) return "bloqueo quitado, vuelve a dosificar cuando toque";
  if (codigo === MOTIVO_TOPE_DIARIO) return "ya puede volver a dosificar";
  return "su medida vuelve a valer";
}

/** Nombre del recurso del recolector en la tabla `lider`. */
export const RECURSO_RECOLECTOR = "recolector";

export class Recolector {
  private readonly vivos = new Map<number, EstadoVivo>();
  private readonly ultimaGuardada = new Map<number, number>();
  /**
   * Estado de los actuadores en cada sondeo bueno desde la última lectura guardada: al
   * guardar se escribe qué fracción de esos sondeos estaba encendido cada uno.
   */
  private readonly muestras = new Map<number, MuestrasActividad>();
  /** Cuándo se pidió `/api/info` por última vez a cada estación y si respondió bien. */
  private readonly infoPedida = new Map<number, { en: number; ok: boolean }>();
  private readonly enCurso = new Map<number, Promise<EstadoVivo>>();
  /** Cuántas se sondean a la vez, también a demanda. */
  private readonly turnos = new TurnosSondeo();
  private readonly seguimientos = new Map<number, Seguimiento>();
  /** Estaciones que se están actualizando por OTA: no se les pregunta nada. */
  private readonly enPausa = new Set<number>();
  /**
   * Estaciones a las que ya se les ha pedido el historial para rellenar huecos desde la
   * última vez que la web las perdió de vista. Se vacía al arrancar (está vacío) y al
   * anotar una reconexión: un relleno que falla no se repite hasta la siguiente.
   */
  private readonly rellenoIntentado = new Set<number>();
  /**
   * La última lectura de antes del corte (s Unix) que se vio al volver, para resumirlo al acabar el
   * relleno (src/lib/resumen-corte.ts); `null`, no hubo corte largo. Se vacía con `rellenoIntentado`.
   */
  private readonly cortes = new Map<number, number | null>();
  /** Rellenos en marcha, en segundo plano: uno por estación como mucho. */
  private readonly rellenos = new Map<number, Promise<ResultadoRelleno | null>>();
  /**
   * `diagnostico.arranques` del último registro de arranques leído y anotado de cada
   * estación (src/lib/arranques.ts): mientras no cambie, no se vuelve a pedir.
   */
  private readonly arranquesLeidos = new Map<number, number>();
  /** El último registro de arranques leído de cada estación, para la subsección «Registro» de la estación. */
  private readonly registros = new Map<number, RegistroArranques>();
  /** Lecturas del registro en marcha, en segundo plano: una por estación como mucho. */
  private readonly lecturasRegistro = new Map<number, Promise<void>>();
  /** Cuándo falló la última lectura del registro de cada estación: no se repite antes de un minuto. */
  private readonly registroFallido = new Map<number, number>();
  /** `PUT /api/hora` en marcha, en segundo plano: uno por estación como mucho. */
  private readonly horasEnCurso = new Map<number, Promise<void>>();
  /** Cuándo se intentó poner la hora a cada estación y si fue bien. */
  private readonly horaIntentada = new Map<number, { en: number; ok: boolean }>();
  private readonly zona: () => string;
  /**
   * Lo que van dejando los sondeos de la vuelta en marcha, para escribirlo junto al acabarla: una
   * transacción por vuelta y no una por caja. `null` fuera de una vuelta: se escribe al momento.
   */
  private lote: PorGuardar[] | null = null;
  /** Estaciones con una lectura en el lote: hasta que se escriba no se les prepara otra. */
  private readonly enLote = new Set<number>();
  private temporizador: NodeJS.Timeout | null = null;
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly opcionesCliente: OpcionesCliente;
  private readonly alertas: MotorAlertas | null;
  private readonly reglas: MotorReglas | null;
  private readonly liderazgo: boolean;
  private readonly alVolverDeParada: OpcionesRecolector["alVolverDeParada"];
  readonly instancia: string;
  /** Si en la última vuelta este proceso tenía el cerrojo. */
  private lider = false;
  /** A quién avisar al acabar cada vuelta (src/lib/mqtt-publicador.ts), y si este proceso sondeó. */
  private readonly oyentesVuelta = new Set<(sondea: boolean) => void>();

  constructor(opciones: OpcionesRecolector = {}) {
    this.db = opciones.db ? () => opciones.db! : dbCompartida;
    this.ahora = opciones.ahora ?? Date.now;
    this.opcionesCliente = { timeoutMs: TIMEOUT_PETICION_MS, ...opciones.cliente };
    this.alertas = opciones.alertas ?? null;
    this.reglas = opciones.reglas ?? null;
    this.liderazgo = opciones.liderazgo ?? false;
    this.alVolverDeParada = opciones.alVolverDeParada;
    this.instancia = opciones.instancia ?? randomUUID();
    this.zona = opciones.zona ?? zonaHoraria;
  }

  /** Si este proceso es el que sondea (siempre, sin `liderazgo`). */
  esLider(): boolean {
    return !this.liderazgo || this.lider;
  }

  /** Si otro proceso tiene el cerrojo vigente. Si la base no responde, no se sabe de ninguno. */
  otroSondea(): boolean {
    try {
      const otro = liderActual(this.db(), RECURSO_RECOLECTOR, this.ahora());
      return otro !== null && otro.instancia !== this.instancia;
    } catch {
      return false;
    }
  }

  /**
   * Si un sondeo puede escribir en la base (lecturas y eventos). Un proceso que no tiene
   * el cerrojo aún sondea a demanda para enseñar sus páginas, pero no escribe mientras
   * otro lo tenga vigente: lo haría dos veces. Sin nadie con el cerrojo (por ejemplo, con
   * SETOPS_RECOLECTOR=no en todos) escribe como siempre.
   */
  private escribe(): boolean {
    if (this.esLider()) return true;
    try {
      const otro = liderActual(this.db(), RECURSO_RECOLECTOR, this.ahora());
      return otro === null || otro.instancia === this.instancia;
    } catch {
      return false;
    }
  }

  /**
   * Toma o renueva el cerrojo. Al ganarlo olvida lo que recordaba de cada estación:
   * mientras no lo tenía, el otro proceso ha guardado lecturas y anotado eventos, así que
   * el primer sondeo vuelve a fijar la referencia como tras reiniciar la web.
   */
  private renovarLiderazgo(): boolean {
    if (!this.liderazgo) return true;
    let ahora: boolean;
    let previo: number | null = null;
    const instante = this.ahora();
    try {
      previo = ultimoTrabajo(RECURSO_RECOLECTOR, this.db());
      ahora = tomarLiderazgo(this.db(), RECURSO_RECOLECTOR, this.instancia, instante);
    } catch (e) {
      console.warn(`[setops] No se ha podido renovar el cerrojo del recolector: ${(e as Error).message}`);
      ahora = false;
    }
    if (ahora && !this.lider) {
      this.ultimaGuardada.clear();
      this.muestras.clear();
      this.seguimientos.clear();
      // El otro proceso pudo caerse dejando un hueco: se vuelve a mirar el historial.
      this.rellenoIntentado.clear();
      this.cortes.clear();
      // El otro proceso pudo anotar arranques: se vuelve a mirar el registro.
      this.arranquesLeidos.clear();
      this.alertas?.olvidarPendientes();
      console.info(`[setops] Este proceso (${this.instancia}) pasa a sondear las estaciones.`);
    } else if (!ahora && this.lider) {
      console.info(`[setops] Otro proceso sondea las estaciones; este deja de hacerlo.`);
    }
    this.lider = ahora;
    if (ahora && previo !== null && instante - previo > PARADA_LARGA_MS) {
      try {
        this.alVolverDeParada?.(previo, instante);
      } catch (e) {
        console.warn(`[setops] No se ha podido apuntar la parada de la web: ${(e as Error).message}`);
      }
    }
    return ahora;
  }

  /**
   * Olvida lo que recordaba de lecturas y eventos, tras restablecer la instalación
   * (src/lib/restablecer.ts): el siguiente sondeo fija la referencia como al arrancar la web.
   */
  olvidarLoVisto(): void {
    this.ultimaGuardada.clear();
    this.muestras.clear();
    this.seguimientos.clear();
    this.alertas?.olvidarPendientes();
  }

  /** Suelta el cerrojo (al parar el proceso) para que otro lo tome sin esperar a que caduque. */
  soltarLiderazgo(): void {
    if (!this.liderazgo || !this.lider) return;
    this.lider = false;
    try {
      anotarFinDeTrabajo(this.ahora(), this.db());
      soltarLiderazgo(this.db(), RECURSO_RECOLECTOR, this.instancia);
    } catch {
      // Si no se puede, caduca solo.
    }
  }

  vivo(estacionId: number): EstadoVivo | undefined {
    return this.vivos.get(estacionId);
  }

  /**
   * Avisa a `oyente` al acabar cada vuelta: con `true` si este proceso sondeó (tiene el
   * cerrojo) y con `false` si no. Un fallo del oyente se registra y no toca al recolector.
   * Devuelve con qué dejar de avisar.
   */
  alTerminarVuelta(oyente: (sondea: boolean) => void): () => void {
    this.oyentesVuelta.add(oyente);
    return () => this.oyentesVuelta.delete(oyente);
  }

  private avisarVuelta(sondea: boolean): void {
    for (const oyente of this.oyentesVuelta) {
      try {
        oyente(sondea);
      } catch (e) {
        console.warn(`[setops] Fallo al acabar la vuelta del recolector: ${(e as Error).message}`);
      }
    }
  }

  /**
   * Apunta las consignas que la estación acaba de confirmar al cambiarlas desde la web,
   * para que el panel y el histórico las usen ya y no al cabo de un minuto.
   */
  anotarConsignas(estacionId: number, consignas: Consignas): void {
    const vivo = this.vivos.get(estacionId);
    if (!vivo) return;
    this.vivos.set(estacionId, {
      ...vivo,
      consignas: consignasEfectivas(consignas, vivo.estado),
      consignasPuestas: consignas,
      consignasLeidas: this.ahora(),
    });
  }

  /** Lo mismo con los parámetros de las funciones (`PUT /api/funciones`). */
  anotarFunciones(estacionId: number, funciones: FuncionesEstacion): void {
    const vivo = this.vivos.get(estacionId);
    if (!vivo) return;
    this.vivos.set(estacionId, { ...vivo, funciones, funcionesLeidas: this.ahora() });
  }

  /**
   * El estado en memoria. Si aún no se ha sondeado esa estación (recién dada de alta) o
   * el sondeo periódico no está en marcha (SETOPS_RECOLECTOR=no), la sondea ya, y espera a
   * que acabe `ESPERA_PAGINA_MS` como mucho: la página no se queda en la cola de los turnos.
   */
  async obtener(estacion: Estacion): Promise<EstadoVivo> {
    const vivo = this.vivos.get(estacion.id);
    const vale_ms = this.temporizador && this.esLider() ? VALE_EN_MEMORIA_MS : 2 * PERIODO_SONDEO_MS;
    if (vivo?.ultimoIntento != null && this.ahora() - vivo.ultimoIntento < vale_ms) return vivo;
    await comoMucho(this.sondearEstacion(estacion, true), ESPERA_PAGINA_MS);
    return this.vivos.get(estacion.id) ?? vivoVacio(estacion.id);
  }

  /** Lo que muestran las páginas: estado, conexión y avisos, y la hora (ms) a la que se calculó. */
  async instantanea(
    estacion: Estacion,
  ): Promise<{ vivo: EstadoVivo; conexion: Conexion; avisos: Aviso[]; ahora: number }> {
    const vivo = await this.obtener(estacion);
    const ahora = this.ahora();
    return { vivo, conexion: conexionDe(vivo, ahora), avisos: avisosDe(vivo, ahora, estacion), ahora };
  }

  /**
   * Deja de sondear una estación mientras recibe un firmware: durante la subida no
   * atiende `/api/estado` y una petición más solo estorba. El primer sondeo al reanudar
   * ve el reinicio y el cambio de versión y los anota como siempre.
   */
  pausar(estacionId: number): void {
    this.enPausa.add(estacionId);
  }

  reanudar(estacionId: number): void {
    this.enPausa.delete(estacionId);
  }

  enPausaPorActualizacion(estacionId: number): boolean {
    return this.enPausa.has(estacionId);
  }

  /**
   * Sondea una estación (sin solapar dos sondeos de la misma) y guarda la lectura si toca.
   * Espera su turno si ya se están sondeando bastantes (src/lib/turnos-sondeo.ts); con
   * `delante` (alguien está mirando) pasa la primera.
   */
  sondearEstacion(estacion: Estacion, delante = false): Promise<EstadoVivo> {
    if (this.enPausa.has(estacion.id)) return Promise.resolve(this.vivos.get(estacion.id) ?? vivoVacio(estacion.id));
    const pendiente = this.enCurso.get(estacion.id);
    if (pendiente) {
      if (delante) this.turnos.adelantar(estacion.id);
      return pendiente;
    }
    const p = this.sondearConTurno(estacion, delante).finally(() => this.enCurso.delete(estacion.id));
    this.enCurso.set(estacion.id, p);
    return p;
  }

  private async sondearConTurno(estacion: Estacion, delante: boolean): Promise<EstadoVivo> {
    const lenta = (this.vivos.get(estacion.id)?.error ?? null) !== null;
    const turno = this.turnos.pedir(estacion.id, { lenta, delante });
    if (turno) await turno;
    try {
      // Mientras esperaba ha podido empezar a recibir un firmware.
      if (turno && this.enPausa.has(estacion.id)) return this.vivos.get(estacion.id) ?? vivoVacio(estacion.id);
      return await this.sondear(estacion);
    } finally {
      this.turnos.soltar(estacion.id);
    }
  }

  /**
   * Sondea después del sondeo que hubiera en curso, que pudo salir antes de un cambio
   * recién hecho en la estación (una pausa): el panel enseña ya su efecto.
   */
  async sondearDeNuevo(estacion: Estacion): Promise<EstadoVivo> {
    // El que aún espera su turno saldrá después del cambio: basta con adelantarlo.
    const pendiente = this.enCurso.get(estacion.id);
    if (pendiente && !this.turnos.adelantar(estacion.id)) await pendiente.catch(() => {});
    return this.sondearEstacion(estacion, true);
  }

  private async sondear(estacion: Estacion): Promise<EstadoVivo> {
    const anterior = this.vivos.get(estacion.id);
    const vivo: EstadoVivo = anterior ? { ...anterior } : vivoVacio(estacion.id);
    const cliente = new ClienteEstacion(estacion.direccion, this.opcionesCliente);
    vivo.ultimoIntento = this.ahora();

    let estado: EstadoEstacion;
    try {
      estado = await cliente.estado();
    } catch (e) {
      vivo.error = (e as Error).message;
      this.evaluarConexion(estacion.id, vivo, false);
      this.vivos.set(estacion.id, vivo);
      return vivo;
    }

    // ¿Es la estación que tenemos dada de alta? Con DHCP, su IP puede ser ya de otra.
    if (estado.mac && estado.mac !== estacion.mac) {
      return this.otraEstacion(vivo, estacion, estado.nombre, estado.mac);
    }
    const reiniciada = anterior?.estado != null && estado.uptime_s < anterior.estado.uptime_s;
    const info = await this.refrescarInfo(estacion.id, cliente, reiniciada);
    if (info && info.mac !== estacion.mac) return this.otraEstacion(vivo, estacion, info.nombre, info.mac);

    this.anotarTransiciones(estacion.id, vivo, anterior?.estado ?? null, estado);
    vivo.estado = estado;
    vivo.ultimaRespuesta = this.ahora();
    vivo.error = null;
    vivo.avisoGrave = null;

    const capacidades = info?.capacidades ?? estacion.capacidades ?? [];
    // Con el ciclo día y noche en la placa (capacidad `ciclo`) las consignas en uso son las del
    // tramo en vigor, y cambian solas: se vuelven a leer en cuanto el estado dice otro tramo.
    const conCiclo = capacidades.includes(CAPACIDADES.ciclo);
    const otroTramo =
      conCiclo &&
      (anterior?.estado?.ciclo?.tramo !== estado.ciclo?.tramo ||
        (anterior?.estado?.ciclo?.extra ?? null) !== (estado.ciclo?.extra ?? null) ||
        anterior?.estado?.ciclo?.activo !== estado.ciclo?.activo);
    if (otroTramo || vivo.consignasLeidas === null || this.ahora() - vivo.consignasLeidas >= PERIODO_CONSIGNAS_MS) {
      try {
        vivo.consignasPuestas = conCiclo ? await cliente.consignasEnVigor(estado) : await cliente.consignas();
        vivo.consignasLeidas = this.ahora();
      } catch {
        // Sin consignas nuevas se guardan las últimas conocidas; no es motivo de aviso.
      }
    }
    // En modo `vpd` la humedad objetivo cambia con la temperatura: la de este sondeo.
    vivo.consignas = consignasEfectivas(vivo.consignasPuestas ?? vivo.consignas, estado);
    const conFunciones = [CAPACIDADES.luz, CAPACIDADES.recirculacion, CAPACIDADES.rellenado, CAPACIDADES.riego, CAPACIDADES.secado, CAPACIDADES.frio, CAPACIDADES.co2].some((c) => capacidades.includes(c));
    if (conFunciones && (vivo.funcionesLeidas == null || this.ahora() - vivo.funcionesLeidas >= PERIODO_CONSIGNAS_MS)) {
      try {
        vivo.funciones = await cliente.funciones();
        vivo.funcionesLeidas = this.ahora();
      } catch {
        // Como las consignas: se quedan las últimas conocidas.
      }
    }
    this.vivos.set(estacion.id, vivo);
    try {
      // La identidad cambia pocas veces (un nombre, un firmware nuevo): va aparte y al momento.
      if (info) actualizarIdentidad(estacion.id, info, this.db());
      const porGuardar = this.escribe() ? this.lecturaSiToca(estacion, vivo) : null;
      if (porGuardar) {
        // El primer sondeo escribe ya: el relleno del histórico, que sale ahora, mira qué falta.
        if (this.lote && this.rellenoIntentado.has(estacion.id)) this.lote.push(porGuardar);
        else this.guardar([porGuardar]);
      }
    } catch (e) {
      this.avisarSinGuardar(estacion, e as Error);
    }
    // Las pestañas con la actualización en vivo piden la página (src/lib/en-vivo-servidor.ts).
    avisarCambio({ tipo: "lectura", estacion: estacion.id });
    this.rellenarSiToca(estacion, info?.capacidades ?? estacion.capacidades, cliente, estado);
    this.leerRegistroSiToca(estacion, cliente, estado);
    this.ponerHoraSiToca(estacion, capacidades, estado);
    return vivo;
  }

  /**
   * Con la capacidad `hora`, le pone la hora de pared (`PUT /api/hora`, con la zona de
   * `SETOPS_TZ`, su desfase y el próximo cambio de hora) si la placa no la tiene, si tiene más
   * de 6 h, si difiere de la de la web más de 30 s o si lleva otro desfase. Va en segundo
   * plano, con el token de las escrituras; si falla, no se repite hasta `REINTENTO_HORA_MS`
   * (y tras ponerla, no antes de `ESPERA_TRAS_HORA_MS`). Nunca rompe el sondeo.
   */
  private ponerHoraSiToca(estacion: Estacion, capacidades: readonly string[], estado: EstadoEstacion): void {
    const id = estacion.id;
    if (!estado.hora || !capacidades.includes(CAPACIDADES.hora) || !this.escribe() || this.horasEnCurso.has(id)) return;
    if (avisoIncompatible(estacion)) return;
    const intento = this.horaIntentada.get(id);
    if (intento && this.ahora() - intento.en < (intento.ok ? ESPERA_TRAS_HORA_MS : REINTENTO_HORA_MS)) return;
    let zona: string;
    let motivo: string | null;
    try {
      zona = this.zona();
      motivo = motivoParaPonerHora(estado.hora, this.ahora(), zona);
    } catch (e) {
      console.warn(`[setops] ${estacion.nombre}: no se ha podido calcular la hora que ponerle: ${(e as Error).message}`);
      return;
    }
    if (motivo === null) return;
    this.horaIntentada.set(id, { en: this.ahora(), ok: false });
    const puesta = Promise.resolve()
      .then(() => clienteDe(estacion, this.opcionesCliente, this.db()).ponerHora(horaDeLaWeb(this.ahora(), zona)))
      .then(() => {
        this.horaIntentada.set(id, { en: this.ahora(), ok: true });
        if (!estado.hora?.valida) console.info(`[setops] ${estacion.nombre}: hora de la placa puesta (${zona}).`);
      })
      .catch((e: unknown) => {
        console.warn(
          `[setops] ${estacion.nombre}: no se le ha podido poner la hora (${motivo}): ${(e as Error).message}. Se reintenta en ${REINTENTO_HORA_MS / 60_000} min.`,
        );
      })
      .finally(() => {
        if (this.horasEnCurso.get(id) === puesta) this.horasEnCurso.delete(id);
      });
    this.horasEnCurso.set(id, puesta);
  }

  /** Espera a que acaben los `PUT /api/hora` en marcha (para tests y scripts). */
  async horasPuestas(): Promise<void> {
    await Promise.all([...this.horasEnCurso.values()]);
  }

  /**
   * Con la capacidad `registro`, lee `GET /api/registro` en el primer sondeo y cada vez que
   * `diagnostico.arranques` cambia (la placa se ha reiniciado), y anota un evento por cada
   * arranque que no se hubiera anotado (src/lib/arranques.ts). Va en segundo plano, como el
   * relleno del histórico; si falla, se reintenta en el sondeo de al cabo de un minuto.
   */
  private leerRegistroSiToca(estacion: Estacion, cliente: ClienteEstacion, estado: EstadoEstacion): void {
    const id = estacion.id;
    const arranques = estado.diagnostico?.arranques;
    if (arranques === undefined || !this.escribe() || this.lecturasRegistro.has(id)) return;
    if (this.arranquesLeidos.get(id) === arranques) return;
    const fallo = this.registroFallido.get(id);
    if (fallo !== undefined && this.ahora() - fallo < REINTENTO_INFO_MS) return;
    const lectura = cliente
      .registro()
      .then((registro) => {
        if (this.enPausa.has(id) || !this.escribe()) return;
        // El uptime de ahora: el registro se ha leído un instante después del estado.
        const uptime_s = this.vivos.get(id)?.estado?.uptime_s ?? estado.uptime_s;
        const r = anotarArranques(id, registro, { uptime_s, ahora_ms: this.ahora(), db: this.db() });
        this.registros.set(id, registro);
        this.arranquesLeidos.set(id, registro.arranques);
        this.registroFallido.delete(id);
        if (r.anotados > 0) console.info(`[setops] ${estacion.nombre}: ${r.anotados} arranques nuevos en su registro.`);
      })
      .catch((e: unknown) => {
        this.registroFallido.set(id, this.ahora());
        console.warn(`[setops] ${estacion.nombre}: no se ha podido leer su registro de arranques: ${(e as Error).message}`);
      })
      .finally(() => {
        if (this.lecturasRegistro.get(id) === lectura) this.lecturasRegistro.delete(id);
      });
    this.lecturasRegistro.set(id, lectura);
  }

  /** El último registro de arranques leído de la estación, o `undefined` si aún no hay. */
  registroArranques(estacionId: number): RegistroArranques | undefined {
    return this.registros.get(estacionId);
  }

  /** Espera a que acaben las lecturas del registro de arranques en marcha (para tests y scripts). */
  async registrosLeidos(): Promise<void> {
    await Promise.all([...this.lecturasRegistro.values()]);
  }

  /**
   * Tras la primera respuesta buena de una estación (la web acaba de arrancar o de tomar
   * el relevo) y tras cada reconexión, le pide su historial y rellena los minutos que
   * falten en `lecturas` (src/lib/relleno-historial.ts). Va en segundo plano: el sondeo
   * no lo espera. Si falla, se queda así hasta la siguiente reconexión.
   */
  private rellenarSiToca(
    estacion: Estacion,
    capacidades: string[] | null,
    cliente: ClienteEstacion,
    estado: EstadoEstacion,
  ): void {
    const id = estacion.id;
    if (this.rellenoIntentado.has(id) || !this.escribe()) return;
    // Lo que faltaba se mira ya, en el primer sondeo: en el siguiente habrá otra lectura delante.
    const vuelta_s = Math.floor(this.ahora() / 1000);
    if (!this.cortes.has(id)) this.cortes.set(id, this.antesDelCorte(estacion, vuelta_s));
    // Sin capacidades leídas aún no se sabe si tiene historial: se decide en otro sondeo.
    if (capacidades === null || this.rellenos.has(id)) return;
    this.rellenoIntentado.add(id);
    const previa_s = this.cortes.get(id) ?? null;
    const resumir = (r: ResultadoRelleno | null) => {
      if (previa_s !== null) this.resumirCorte(estacion, previa_s, vuelta_s, estado, r);
    };
    if (!capacidades.includes(CAPACIDADES.historial)) return resumir(null);
    const relleno = rellenarConHistorial(id, cliente, {
      uptime_s: estado.uptime_s,
      visto_s: this.ahora() / 1000,
      instalados: instaladosDe(estado.actuadores),
      funciones: funcionesDe(estado.actuadores),
      db: this.db(),
      ahora: this.ahora,
      seguir: () => !this.enPausa.has(id) && this.escribe(),
    })
      .then((r) => {
        if (r.minutos > 0) {
          console.info(`[setops] ${estacion.nombre}: ${r.minutos} min recuperados del historial de la estación.`);
        }
        return r;
      })
      .catch((e: unknown) => {
        console.warn(
          `[setops] ${estacion.nombre}: no se ha podido rellenar el histórico con el historial de la estación: ${(e as Error).message}`,
        );
        return null;
      })
      .then((r) => {
        resumir(r);
        return r;
      })
      .finally(() => {
        if (this.rellenos.get(id) === relleno) this.rellenos.delete(id);
      });
    this.rellenos.set(id, relleno);
  }

  private antesDelCorte(estacion: Estacion, vuelta_s: number): number | null {
    try {
      return ultimaAntesDelCorte(estacion.id, vuelta_s, this.db());
    } catch (e) {
      console.warn(`[setops] ${estacion.nombre}: no se ha podido mirar si hubo un corte: ${(e as Error).message}`);
      return null;
    }
  }

  /** Anota el resumen de un corte largo, con lo que se haya podido recuperar. Nunca rompe el sondeo. */
  private resumirCorte(estacion: Estacion, previa_s: number, vuelta_s: number, estado: EstadoEstacion, relleno: ResultadoRelleno | null): void {
    if (!this.escribe()) return;
    try {
      anotarResumenCorte(estacion.id, { previa_s, vuelta_s, estado, recuperados_min: relleno?.minutos ?? 0 }, this.zona(), this.db());
    } catch (e) {
      console.warn(`[setops] ${estacion.nombre}: no se ha podido resumir el corte: ${(e as Error).message}`);
    }
  }

  /** Espera a que acaben los rellenos del histórico que haya en marcha (para tests y scripts). */
  async rellenosTerminados(): Promise<void> {
    await Promise.all([...this.rellenos.values()]);
  }

  /** Pide `/api/info` si toca (primer sondeo, cada 10 min o tras un reinicio). */
  private async refrescarInfo(
    estacionId: number,
    cliente: ClienteEstacion,
    reiniciada: boolean,
  ): Promise<InfoEstacion | null> {
    const ahora = this.ahora();
    const ultima = this.infoPedida.get(estacionId);
    const toca =
      reiniciada || ultima === undefined || ahora - ultima.en >= (ultima.ok ? PERIODO_INFO_MS : REINTENTO_INFO_MS);
    if (!toca) return null;
    try {
      const info = await cliente.info();
      this.infoPedida.set(estacionId, { en: ahora, ok: true });
      return info;
    } catch {
      // Sin info nueva se queda lo que había en la tabla; se reintenta en un minuto.
      this.infoPedida.set(estacionId, { en: ahora, ok: false });
      return null;
    }
  }

  private seguimiento(estacionId: number): Seguimiento {
    let s = this.seguimientos.get(estacionId);
    if (!s) {
      s = { primerIntento: this.ahora(), conexion: null, otraMac: null, fallos: null, motivos: null, pausa: null, fueraDeServicio: null };
      this.seguimientos.set(estacionId, s);
    }
    return s;
  }

  /** Apunta un evento sin dejar que un fallo de la base de datos rompa el sondeo. */
  private anotar(estacionId: number, evento: NuevoEvento): void {
    if (!this.escribe()) return;
    try {
      anotarEvento(estacionId, evento, Math.floor(this.ahora() / 1000), this.db());
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el evento «${evento.tipo}»: ${(e as Error).message}`);
    }
  }

  /**
   * Desconexión y reconexión, con el mismo umbral que el panel: un sondeo fallido suelto
   * no cuenta. `ok` = respuesta buena de la estación correcta en este sondeo; hay que
   * llamarla antes de poner `vivo.ultimaRespuesta` al momento actual.
   */
  private evaluarConexion(estacionId: number, vivo: EstadoVivo, ok: boolean): void {
    const seg = this.seguimiento(estacionId);
    const ahora = this.ahora();
    const sinRespuestaDesde = vivo.ultimaRespuesta ?? seg.primerIntento;
    const nueva = ok ? "conectada" : ahora - sinRespuestaDesde > UMBRAL_DESCONEXION_MS ? "desconectada" : seg.conexion;
    const previa = seg.conexion;
    seg.conexion = nueva;
    if (previa === null || nueva === null || nueva === previa) return;
    avisarCambio({ tipo: "conexion", estacion: estacionId });
    if (nueva === "desconectada") {
      this.anotar(estacionId, {
        tipo: "desconexion",
        gravedad: "grave",
        mensaje: `Deja de responder${vivo.error ? `: ${vivo.error}` : ""}`,
        datos: {
          error: vivo.error,
          ultima_respuesta_s: vivo.ultimaRespuesta === null ? null : Math.floor(vivo.ultimaRespuesta / 1000),
        },
      });
    } else {
      const sin_respuesta_s = Math.round((ahora - sinRespuestaDesde) / 1000);
      // Lo que pasó mientras no respondía quizá lo tenga la estación en su historial.
      this.rellenoIntentado.delete(estacionId);
      this.cortes.delete(estacionId);
      this.anotar(estacionId, {
        tipo: "reconexion",
        gravedad: "info",
        mensaje: `Vuelve a responder tras ${hace(ahora - sinRespuestaDesde)} sin respuesta`,
        datos: { sin_respuesta_s },
      });
    }
  }

  /**
   * Compara una respuesta buena con lo anterior y anota lo que ha cambiado: conexión,
   * vuelta de la estación correcta, reinicio, firmware, fallos de sensor, actuadores que
   * llegan a su tiempo máximo y pausa de mantenimiento. Se llama antes de actualizar `vivo`.
   */
  private anotarTransiciones(
    estacionId: number,
    vivo: EstadoVivo,
    anterior: EstadoEstacion | null,
    estado: EstadoEstacion,
  ): void {
    const seg = this.seguimiento(estacionId);
    const ahora = this.ahora();
    this.evaluarConexion(estacionId, vivo, true);

    if (seg.otraMac !== null) {
      this.anotar(estacionId, {
        tipo: "otra_estacion_fin",
        gravedad: "info",
        mensaje: "En su dirección vuelve a responder esta estación",
        datos: { otra_mac: seg.otraMac },
      });
      seg.otraMac = null;
    }

    if (anterior) {
      // Con la capacidad `registro` cada arranque lo anota leerRegistroSiToca, con su motivo.
      if (estado.uptime_s < anterior.uptime_s && estado.diagnostico?.arranques === undefined) {
        this.anotar(estacionId, {
          tipo: "reinicio",
          gravedad: "aviso",
          mensaje: `Se ha reiniciado (llevaba ${hace(anterior.uptime_s * 1000)} encendida)`,
          datos: { uptime_anterior_s: Math.floor(anterior.uptime_s), uptime_s: Math.floor(estado.uptime_s) },
        });
      }
      if (estado.version !== anterior.version) {
        this.anotar(estacionId, {
          tipo: "firmware",
          gravedad: "info",
          mensaje: `Firmware ${anterior.version} → ${estado.version}`,
          datos: { anterior: anterior.version, nuevo: estado.version },
        });
      }
    }

    const fallos = new Map<string, { sensor: string; codigo: string; desde: number | null }>();
    for (const f of estado.fallos) {
      const clave = f.codigo === CODIGO_CO2_PELIGROSO ? `${f.sensor}|${f.codigo}` : f.sensor;
      const previo = seg.fallos?.get(clave);
      if (seg.fallos && !previo) {
        this.anotar(estacionId, {
          tipo: "fallo_sensor_inicio",
          gravedad: "aviso",
          mensaje: `${nombreOrigenFallo(f.sensor)}: ${f.mensaje}`,
          datos: { sensor: f.sensor, codigo: f.codigo, mensaje: f.mensaje },
        });
      }
      fallos.set(clave, previo ?? { sensor: f.sensor, codigo: f.codigo, desde: seg.fallos ? ahora : null });
    }
    for (const [clave, f] of seg.fallos ?? []) {
      if (fallos.has(clave)) continue;
      const { sensor } = f;
      const deCo2 = estado.actuadores[sensor]?.funcion === "co2";
      const duracion_s = f.desde === null ? null : Math.round((ahora - f.desde) / 1000);
      this.anotar(estacionId, {
        tipo: "fallo_sensor_fin",
        gravedad: "info",
        mensaje: `${nombreOrigenFallo(sensor)}: ${deCo2 ? finDeFalloCo2(f.codigo) : sensor === ORIGEN_RELLENADO && f.codigo === CODIGO_SIN_EFECTO ? "rearmada, vuelve a llenar cuando haga falta" : sensor === ORIGEN_RIEGO ? (f.codigo === CODIGO_SIN_EFECTO ? "bloqueo quitado, vuelve a regar cuando toque" : f.codigo === MOTIVO_TOPE_DIARIO ? "ya puede volver a regar" : "su sonda vuelve a medir") : sensor === ORIGEN_BANDEJA ? "sin agua, ya puede regar" : sensor === ORIGEN_HORA ? "ya tiene hora" : esFalloDeMaximo({ sensor }) ? "ya no hace falta ventilar o vuelve a bajarla" : esFalloDeCorteDeLuz(f) ? "ya no está cortada por temperatura" : f.codigo === CODIGO_SIN_EFECTO ? "vuelve a tener efecto" : f.codigo === CODIGO_SIN_AGUA ? "vuelve a tener agua" : sensor === ORIGEN_BUS ? "vuelve a funcionar" : "vuelve a leer bien"}${duracion_s === null ? "" : ` tras ${hace(duracion_s * 1000)}`}`,
        datos: { sensor, codigo: f.codigo, duracion_s },
      });
    }
    seg.fallos = fallos;

    const motivos = new Map<string, string>();
    for (const [id, a] of Object.entries(estado.actuadores)) {
      const previo = seg.motivos?.get(id);
      if (a.motivo === "tiempo_maximo" && previo !== undefined && previo !== "tiempo_maximo") {
        this.anotar(estacionId, {
          tipo: "tiempo_maximo",
          gravedad: "aviso",
          mensaje: `${nombreSalida(id)}: llega a su tiempo máximo encendido; pausa de seguridad de ${a.bloqueo_restante_s} s`,
          datos: { actuador: id, bloqueo_restante_s: a.bloqueo_restante_s },
        });
      }
      // Durante la pausa de mantenimiento (y fuera de servicio) se recuerda el motivo de
      // antes: un actuador que ya estaba bloqueado y lo sigue estando al terminar no llega
      // otra vez a su máximo.
      const parado = a.motivo === MOTIVO_PAUSA || a.motivo === MOTIVO_FUERA_DE_SERVICIO;
      motivos.set(id, parado && previo !== undefined ? previo : a.motivo);
    }
    seg.motivos = motivos;

    this.anotarPausa(estacionId, seg, estado);
    this.anotarServicio(estacionId, seg, estado);
    this.anotarManual(estacionId, seg, estado);
  }

  /**
   * Una salida cambia de modo manual sin pasar por la web: lo normal, que la placa se reinicie
   * y vuelva todo a `auto`. Lo que se hace desde el panel lo anota su acción; para no
   * repetirlo, se mira el último evento `manual` de esa salida.
   */
  private anotarManual(estacionId: number, seg: Seguimiento, estado: EstadoEstacion): void {
    const ahora = estado.manual ?? null;
    const previo = seg.manual ?? null;
    seg.manual = ahora;
    if (ahora === null || previo === null || !this.escribe()) return;
    for (const id of IDS_ACTUADOR) {
      if (ahora[id] === previo[id]) continue;
      try {
        // Sin eventos de esa salida, un cambio a `auto` no dice nada que valga la pena.
        const ultimo = ultimoModoManual(estacionId, id, this.db());
        if (ultimo === ahora[id] || (ultimo === null && ahora[id] === "auto")) continue;
        anotarManual(estacionId, id, ahora[id], "estacion", Math.floor(this.ahora() / 1000), this.db());
      } catch (e) {
        console.error(`[setops] No se ha podido anotar el cambio de modo manual: ${(e as Error).message}`);
      }
    }
  }

  /**
   * La caja pasa a fuera de servicio o vuelve a estar en servicio. Lo que se hace desde
   * el panel lo anota su acción; aquí, lo que la web no ha pedido (el portal de la placa).
   * Para no repetir, se mira el último evento de servicio del registro.
   */
  private anotarServicio(estacionId: number, seg: Seguimiento, estado: EstadoEstacion): void {
    if (estado.fuera_de_servicio === undefined) {
      seg.fueraDeServicio = null;
      return;
    }
    const fuera = estado.fuera_de_servicio;
    const previo = seg.fueraDeServicio;
    seg.fueraDeServicio = fuera;
    if (previo === null || previo === fuera || !this.escribe()) return;
    try {
      const ultimo = ultimoEventoDeServicio(estacionId, this.db());
      if (ultimo?.tipo === (fuera ? "fuera_de_servicio" : "en_servicio")) return;
      anotarServicio(estacionId, fuera, "estacion", Math.floor(this.ahora() / 1000), this.db());
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de servicio: ${(e as Error).message}`);
    }
  }

  /**
   * Principio y fin de la pausa de mantenimiento. Lo que se hace desde el panel lo anota
   * su acción; aquí se anota lo que la web no ha pedido: la pausa que se acaba sola (o por
   * un reinicio) y la que alguien empieza por otro lado. Para no repetir, se mira el
   * último evento de pausa del registro.
   */
  private anotarPausa(estacionId: number, seg: Seguimiento, estado: EstadoEstacion): void {
    const pausa = estado.pausa;
    if (!pausa) {
      seg.pausa = null;
      return;
    }
    const previa = seg.pausa;
    seg.pausa = pausa.activa;
    if (previa === null || previa === pausa.activa || !this.escribe()) return;
    const ahora_s = Math.floor(this.ahora() / 1000);
    try {
      const ultimo = ultimoEventoDePausa(estacionId, this.db());
      if (pausa.activa) {
        // Ya anotada si el último evento es un principio que todavía puede estar en curso.
        const anotada = ultimo?.tipo === "pausa" && ahora_s - ultimo.ts <= PAUSA_MAXIMA_S;
        if (!anotada) anotarPausa(estacionId, { origen: "estacion", restante_s: pausa.restante_s }, ahora_s, this.db());
      } else if (ultimo?.tipo !== "pausa_fin") {
        anotarFinPausa(estacionId, "estacion", ahora_s, this.db(), estado.fuera_de_servicio === true);
      }
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la pausa de mantenimiento: ${(e as Error).message}`);
    }
  }

  /** En la dirección de la estación responde otra: no se guarda nada y se avisa. */
  private otraEstacion(vivo: EstadoVivo, estacion: Estacion, nombre: string, mac: string): EstadoVivo {
    const mensaje = `En esta dirección responde otra estación (${nombre}, ${mac})`;
    const seg = this.seguimiento(estacion.id);
    if (seg.otraMac !== mac) {
      avisarCambio({ tipo: "conexion", estacion: estacion.id });
      this.anotar(estacion.id, {
        tipo: "otra_estacion",
        gravedad: "grave",
        mensaje: `En su dirección responde otra estación (${nombre}, ${mac})`,
        datos: { nombre, mac, direccion: estacion.direccion },
      });
      seg.otraMac = mac;
    }
    vivo.error = mensaje;
    vivo.avisoGrave = {
      tipo: "otra_estacion",
      grave: true,
      mensaje: `${mensaje}, no ${estacion.mac}. No se guardan sus lecturas: comprueba la IP de la estación o dala de alta de nuevo.`,
    };
    // Que la próxima respuesta buena vuelva a leer la info de la estación correcta.
    this.infoPedida.delete(estacion.id);
    this.vivos.set(estacion.id, vivo);
    return vivo;
  }

  /** Un fallo de la base de datos (disco lleno, bloqueo) no rompe la página: se muestra como aviso. */
  private avisarSinGuardar(estacion: Estacion, e: Error): void {
    const mensaje = `No se ha podido guardar la lectura: ${e.message}`;
    console.error(`[setops] ${estacion.nombre}: ${mensaje}`);
    const vivo = this.vivos.get(estacion.id);
    if (!vivo) return;
    vivo.error = mensaje;
    vivo.avisoGrave = { tipo: "error_guardado", grave: true, mensaje };
  }

  /**
   * Escribe lo de varias estaciones en una sola transacción, que no espera al disco
   * (src/lib/db/segundo-plano.ts). Si falla la de una, las demás se guardan igual.
   */
  private guardar(lote: PorGuardar[]): void {
    if (lote.length === 0) return;
    const fallos = new Map<PorGuardar, Error>();
    try {
      const db = this.db();
      enSegundoPlano(db, () => {
        for (const p of lote) {
          try {
            enPuntoDeGuardado(db, () => p.escribir(db));
          } catch (e) {
            fallos.set(p, e as Error);
          }
        }
      });
    } catch (e) {
      for (const p of lote) if (!fallos.has(p)) fallos.set(p, e as Error);
    }
    for (const p of lote) {
      const fallo = fallos.get(p);
      if (!fallo) {
        p.hecho();
        continue;
      }
      p.fallido();
      this.avisarSinGuardar(p.estacion, fallo);
    }
  }

  /** Cuenta la muestra de este sondeo y, si ha empezado otro minuto, devuelve la lectura por guardar. */
  private lecturaSiToca(estacion: Estacion, vivo: EstadoVivo): PorGuardar | null {
    const estacionId = estacion.id;
    const { estado, consignas } = vivo;
    if (!estado) return null;
    let muestras = this.muestras.get(estacionId);
    if (!muestras) {
      muestras = muestrasVacias();
      this.muestras.set(estacionId, muestras);
    }
    anotarMuestra(muestras, estado);
    if (this.enLote.has(estacionId)) return null;
    const ahora_s = Math.floor(this.ahora() / 1000);
    if (!this.ultimaGuardada.has(estacionId)) {
      // Tras reiniciar la web no se repite el minuto que ya estaba guardado.
      const previa = ultimaLecturaGuardada(estacionId, this.db());
      if (previa !== null) this.ultimaGuardada.set(estacionId, previa);
    }
    const ultima = this.ultimaGuardada.get(estacionId);
    if (ultima !== undefined && Math.floor(ahora_s / PERIODO_GUARDADO_S) <= Math.floor(ultima / PERIODO_GUARDADO_S)) {
      return null;
    }
    const actividad = actividadDe(muestras);
    const delMinuto = muestras;
    this.muestras.delete(estacionId);
    this.enLote.add(estacionId);
    return {
      estacion,
      escribir: (db) => this.escribirLectura(estacionId, estado, consignas, ahora_s, ultima, actividad, db),
      hecho: () => {
        this.enLote.delete(estacionId);
        this.ultimaGuardada.set(estacionId, ahora_s);
      },
      fallido: () => {
        this.enLote.delete(estacionId);
        if (!this.muestras.has(estacionId)) this.muestras.set(estacionId, delMinuto);
      },
    };
  }

  private escribirLectura(
    estacionId: number,
    estado: EstadoEstacion,
    consignas: Consignas | null,
    ahora_s: number,
    ultima: number | undefined,
    actividad: ActividadDelMinuto,
    db: DatabaseSync,
  ): void {
    // La estación puede haberse quitado de la lista mientras tanto.
    if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) return;
    // Con la lectura y no en cada sondeo: es la misma transacción, una vez por minuto.
    marcarVista(estacionId, db);
    guardarLectura(estacionId, estado, consignas, ahora_s, actividad, db);
    // El equipo de la caja en el inventario: el flotador y la sonda solo los dice su estado
    // (src/lib/equipo.ts; sin cambios no escribe nada). No para el guardado si falla.
    try {
      recalcularEquipo(estacionId, opcionalesDeEstado(estado), ahora_s, db);
    } catch (e) {
      console.warn(`[setops] No se pudo poner al día el equipo de la estación ${estacionId}: ${(e as Error).message}`);
    }
    // Primera lectura de una hora nueva: la anterior (y las que hubiera desde la última
    // lectura, si la estación estuvo caída) ya está cerrada y se resume en lecturas_hora.
    if (ultima !== undefined && inicioHora(ultima) < inicioHora(ahora_s)) {
      agregarHoras(estacionId, ultima, ahora_s, ahora_s, db);
      // Y la actividad del micelio de esa hora (src/lib/micelio-datos.ts). No cambia el
      // control ni las alertas: si falla, se avisa y lo recoge el mantenimiento.
      try {
        micelioAlCerrarHora(estacionId, ahora_s, db);
      } catch (e) {
        console.warn(`[setops] No se pudo calcular la actividad del micelio de la estación ${estacionId}: ${(e as Error).message}`);
      }
    }
  }

  /**
   * Una vuelta: sondea todas las estaciones dadas de alta y evalúa las alertas. Con
   * `liderazgo`, solo si este proceso tiene el cerrojo (o lo toma ahora).
   */
  async vuelta({ reparto_ms = 0, limite_ms }: OpcionesVuelta = {}): Promise<void> {
    if (!this.renovarLiderazgo()) {
      this.avisarVuelta(false);
      return;
    }
    const estaciones = listarEstaciones(this.db());
    const ids = new Set(estaciones.map((e) => e.id));
    for (const id of this.vivos.keys()) {
      if (!ids.has(id)) {
        this.vivos.delete(id);
        this.ultimaGuardada.delete(id);
        this.muestras.delete(id);
        this.infoPedida.delete(id);
        this.seguimientos.delete(id);
        this.rellenoIntentado.delete(id);
        this.enPausa.delete(id);
        this.arranquesLeidos.delete(id);
        this.registros.delete(id);
        this.registroFallido.delete(id);
        this.horaIntentada.delete(id);
      }
    }
    // Si la vuelta anterior aún espera a una caja lenta, lo suyo se escribe ya.
    this.guardar(this.lote ?? []);
    const lote: PorGuardar[] = [];
    this.lote = lote;
    const esperas = esperasDeReparto(estaciones.length, reparto_ms);
    const sondeos = Promise.all(
      estaciones.map((e, i) => (esperas[i] > 0 && this.vivos.has(e.id) ? this.sondearMasTarde(e.id, esperas[i]) : this.sondearEstacion(e))),
    );
    try {
      if (limite_ms === undefined) await sondeos;
      else await comoMucho(sondeos, limite_ms);
    } finally {
      // Antes de las alertas y las reglas, que leen las lecturas. Lo que llegue ya más tarde se
      // escribe al momento. Si otra vuelta ha empezado entre tanto, ya ha escrito este lote.
      if (this.lote === lote) {
        this.lote = null;
        this.guardar(lote);
      }
    }
    this.vigilarAlertas(estaciones);
    // Las reglas leen las lecturas que se acaban de guardar; sus avisos salen sin esperarlos.
    if (this.reglas) {
      void this.reglas.vuelta(this.ahora()).catch((e: unknown) => console.warn(`[setops] Fallo en las reglas: ${(e as Error).message}`));
    }
    this.avisarVuelta(true);
  }

  /**
   * El sondeo de una estación a la que le toca más adelante en la vuelta. Se vuelve a leer su
   * fila: en esos segundos se ha podido dar de baja o cambiar de dirección, o parar el recolector.
   */
  private async sondearMasTarde(id: number, espera_ms: number): Promise<void> {
    await new Promise<void>((listo) => setTimeout(listo, espera_ms).unref());
    if (!this.temporizador) return;
    const estacion = buscarEstacion(id, this.db());
    if (estacion) await this.sondearEstacion(estacion);
  }

  /**
   * Pasa al motor de alertas lo que se sabe de cada estación y deja saliendo los avisos
   * pendientes sin esperarlos: un canal lento o caído no retrasa el siguiente sondeo.
   */
  private vigilarAlertas(estaciones: Estacion[]): void {
    if (!this.alertas) return;
    const ahora = this.ahora();
    this.alertas.evaluar(
      estaciones.map((estacion) => {
        const vivo = this.vivos.get(estacion.id);
        return { estacion, vivo, conexion: conexionDe(vivo, ahora) };
      }),
      ahora,
    );
    void this.alertas.despachar(ahora);
  }

  iniciar(periodoMs = PERIODO_SONDEO_MS): void {
    if (this.temporizador) return;
    const tic = () =>
      void this.vuelta({ reparto_ms: periodoMs * PARTE_REPARTO, limite_ms: periodoMs }).catch((e: unknown) => console.warn(`[setops] Fallo en el recolector: ${(e as Error).message}`));
    tic();
    this.temporizador = setInterval(tic, periodoMs);
    this.temporizador.unref();
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
    // Lo que quedara de una vuelta a medias.
    const lote = this.lote ?? [];
    this.lote = null;
    this.guardar(lote);
    this.soltarLiderazgo();
  }
}

const global_ = globalThis as unknown as { __setopsRecolector?: Recolector };

/** Recolector compartido del proceso (sobrevive a la recarga en caliente de `next dev`). */
export function recolector(): Recolector {
  global_.__setopsRecolector ??= new Recolector({ alertas: motorAlertas(), reglas: motorReglas(), liderazgo: true, alVolverDeParada: anotarParada });
  return global_.__setopsRecolector;
}

/** Arranca el sondeo periódico. Se desactiva con SETOPS_RECOLECTOR=no. */
export function iniciarRecolector(): void {
  if (process.env.SETOPS_RECOLECTOR === "no") return;
  const r = recolector();
  r.iniciar();
  // Al salir (parada del contenedor), suelta el cerrojo para que el otro proceso de un
  // despliegue rodante tome el relevo en su siguiente vuelta y no al cabo de 30 s. Antes
  // escribe las lecturas de la vuelta que tuviera a medias.
  process.once("exit", () => r.parar());
}
