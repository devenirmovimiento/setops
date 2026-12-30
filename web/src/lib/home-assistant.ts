// Generadores de texto de /sistema/integraciones: el paquete de Home Assistant con sensores
// `rest` sobre /api/v1 (docs/api-web.md), el `scrape_config` de Prometheus y una tarjeta de
// Lovelace de ejemplo. Solo generan texto: no llaman a Home Assistant ni a nada. Aquí está
// también la lista de entidades (`gruposDeEntidades`) que comparten el paquete REST y el
// descubrimiento por MQTT (src/lib/mqtt-home-assistant.ts).
//
// Sin dependencias del servidor (ni base de datos ni Node), para que la página los use
// también en el navegador al cambiar la dirección base. Lo que necesitan de cada estación
// llega ya resuelto en `EquipoEstacion` (src/lib/integraciones.ts lo arma).
//
// Reglas que se prueban (tests/integraciones.test.ts):
// - El token nunca sale: la cabecera es `!secret setops_api`.
// - Mismo equipo, mismo texto: sin fechas ni nada que cambie entre ejecuciones.
// - Los `unique_id` salen de la MAC de la estación, no de su nombre visible: renombrarla en
//   la web no crea entidades nuevas en Home Assistant.

import { esSondaAgua, type IdSondaAgua } from "./api-estacion/agua";
import { esSondaSuelo, type IdSondaSuelo } from "./api-estacion/suelo";
import { nombreSalida } from "./api-estacion/tipos";
import { CLAVES_INTEGRACION, definicion, type ClaveMagnitud, type SensorMagnitud } from "./magnitudes";

/** Lo que el generador necesita saber de una estación. */
export interface EquipoEstacion {
  id: number;
  mac: string;
  /** El nombre que se ve en la web: solo para los nombres de las entidades. */
  nombre: string;
  /** El nombre de su zona (src/lib/zonas.ts), si tiene: el área que se le sugiere a Home Assistant. */
  zona?: string;
  /** Salidas instaladas, en el orden de la estación. */
  actuadores: string[];
  /** Lleva sonda de temperatura del sustrato. */
  sustrato: boolean;
  /** Lleva sensor de luz (BH1750). Sin poner, no. */
  sensorLuz?: boolean;
  /** Lleva segundo sensor de temperatura y humedad (`sensores.clima_2`). Sin poner, no. */
  segundoClima?: boolean;
  /** Las sondas de humedad del suelo que lleva. Sin poner, ninguna. */
  sondasSuelo?: readonly IdSondaSuelo[];
  /** Las sondas del agua (pH y conductividad) que lleva. Sin poner, ninguna. */
  sondasAgua?: readonly IdSondaAgua[];
  /** Lleva sensor de nivel del depósito. */
  deposito: boolean;
  /** Lleva bomba de riego. Sin poner, no. */
  riego?: boolean;
  /** Lleva deshumidificador. Sin poner, no. */
  secado?: boolean;
  /** Lleva aparato de frío. Sin poner, no. */
  frio?: boolean;
  /** Lleva válvula de CO₂. Sin poner, no. */
  valvulaCo2?: boolean;
  /** Lleva flotador en la bandeja del riego. Sin poner, no. */
  bandeja?: boolean;
  /** `false` si la caja declara que no lleva sensor de CO₂ (SCD40): sin su entidad. */
  co2?: boolean;
  /**
   * Se ha leído su estado desde que arrancó la web. Si no, `actuadores` son los cuatro de
   * siempre y no se sabe de los sensores opcionales.
   */
  conocido: boolean;
}

/** Si la caja lleva cada sensor que puede faltar (`sensor` del registro de magnitudes). */
const LLEVA: Record<Exclude<SensorMagnitud["id"], IdSondaSuelo | IdSondaAgua>, (e: EquipoEstacion) => boolean> = {
  scd40: (e) => e.co2 !== false,
  sustrato: (e) => e.sustrato,
  bh1750: (e) => e.sensorLuz === true,
  clima_2: (e) => e.segundoClima === true,
};

function equipoLleva(e: EquipoEstacion, clave: ClaveMagnitud): boolean {
  const { sensor } = definicion(clave);
  if (sensor === null) return true;
  if (esSondaAgua(sensor.id)) return e.sondasAgua?.includes(sensor.id) ?? false;
  return esSondaSuelo(sensor.id) ? (e.sondasSuelo?.includes(sensor.id) ?? false) : LLEVA[sensor.id](e);
}

/** Nombre legible de las salidas conocidas; las demás, con su id. */
const NOMBRES_SALIDA: Record<string, string> = {
  atomizador_a: "atomizador A",
  atomizador_b: "atomizador B",
  ventilador: "ventilador",
  ventilador_int: "ventilador interior",
  calentador: "calentador",
};

/** Nombre del secreto de Home Assistant con `Bearer <token>`. */
export const SECRETO_HOME_ASSISTANT = "setops_api";

/** Cada cuántos segundos pregunta Home Assistant por cada estación y por lo general. */
export const INTERVALO_ESTACION_S = 30;
export const INTERVALO_GENERAL_S = 60;

/**
 * La dirección base normalizada (`http(s)://host[:puerto][/ruta]`, sin barra final), o
 * `null` si no es una dirección http(s) válida o lleva usuario, consulta o fragmento.
 */
export function normalizarBase(texto: string): string | null {
  const limpio = texto.trim();
  if (!/^https?:\/\//i.test(limpio)) return null;
  let url: URL;
  try {
    url = new URL(limpio);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
}

/** Prefijo estable de las entidades de una estación: `setops_` y su MAC sin separadores. */
export function idEstable(e: Pick<EquipoEstacion, "id" | "mac">): string {
  const mac = e.mac.replace(/[^0-9a-f]/gi, "").toLowerCase();
  return mac ? `setops_${mac}` : `setops_estacion_${e.id}`;
}

/**
 * El `entity_id` que Home Assistant da a una entidad con ese nombre (sin `unique_id`
 * registrado antes): minúsculas, sin tildes y con `_` entre palabras. Lo usan la tarjeta de
 * ejemplo y el `default_entity_id` del descubrimiento por MQTT, para que las entidades de MQTT
 * tengan el mismo `entity_id` que las del paquete REST. Si se renombra la entidad en Home
 * Assistant, cambia.
 */
export function slugHomeAssistant(texto: string): string {
  const s = texto
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || "unknown";
}

/** Cadena YAML entre comillas dobles (una cadena JSON es una cadena YAML válida). */
function q(texto: string): string {
  return JSON.stringify(texto);
}

/**
 * Una entidad de Home Assistant, tal como la definen a la vez el paquete REST de aquí abajo y
 * el descubrimiento por MQTT (src/lib/mqtt-home-assistant.ts): la misma lista para los dos, para
 * que den las mismas entidades con los mismos `unique_id` y `entity_id`. El valor y la
 * disponibilidad son expresiones de plantilla de Home Assistant (Jinja, sin las llaves) sobre
 * `value_json`, el JSON de su recurso de /api/v1: el paquete REST las evalúa sobre la respuesta
 * de la ruta, y MQTT sobre el mismo JSON publicado en su tema de estado.
 */
export interface DefinicionEntidad {
  dominio: "sensor" | "binary_sensor";
  /** El nombre sin el del dispositivo («temperatura»); el completo es «<dispositivo> <nombre>». */
  nombre: string;
  /** El nombre completo, el que da el `entity_id` («Caja 1 temperatura»). */
  nombreCompleto: string;
  unique_id: string;
  /** Expresión del valor. En los binarios da `True` o `False`. */
  valor: string;
  /** Expresión que dice si hay valor; sin ella, siempre. */
  disponible?: string;
  unidad?: string;
  clase?: string;
  estado?: "measurement" | "total_increasing";
  /** Claves de `value_json` que van como atributos de la entidad. */
  atributos?: string[];
}

/** Lo que identifica un dispositivo de Home Assistant: una caja, o el general «SetOps». */
export interface DispositivoHomeAssistant {
  /** El identificador del dispositivo: `idEstable` de la caja, o `setops`. */
  id: string;
  nombre: string;
  /** La MAC de la caja, si la tiene. */
  mac?: string;
  /** La estación de la web, si es una caja. */
  estacionId?: number;
  /** La zona de la caja, si tiene: el `suggested_area` del dispositivo en MQTT. */
  zona?: string;
}

/** Las entidades que salen de un mismo recurso de /api/v1 (un JSON, una petición). */
export interface GrupoEntidades {
  dispositivo: DispositivoHomeAssistant;
  /** La ruta de /api/v1 que da su JSON («/api/v1/estaciones/3», «/api/v1/resumen»…). */
  ruta: string;
  /** Cada cuántos segundos la pide el paquete REST. */
  intervalo: number;
  entidades: DefinicionEntidad[];
}

/** El dispositivo general, con las entidades que no son de una caja. */
export const DISPOSITIVO_GENERAL: DispositivoHomeAssistant = { id: "setops", nombre: "SetOps" };

/** El `entity_id` que tiene la entidad en Home Assistant (el que daría su nombre completo). */
export function entityIdDe(d: Pick<DefinicionEntidad, "dominio" | "nombreCompleto">): string {
  return `${d.dominio}.${slugHomeAssistant(d.nombreCompleto)}`;
}

const CONECTADA = "value_json.conexion == 'conectada'";

type Entrada = Omit<DefinicionEntidad, "nombreCompleto" | "unique_id"> & { clave: string };

/** Pone el nombre completo y el `unique_id` (`<id del dispositivo>_<clave>`) a cada entrada. */
function delDispositivo(d: DispositivoHomeAssistant, entradas: Entrada[]): DefinicionEntidad[] {
  return entradas.map(({ clave, ...e }) => ({ ...e, nombreCompleto: `${d.nombre} ${e.nombre}`, unique_id: `${d.id}_${clave}` }));
}

/** El dispositivo de una caja: su `idEstable` (la MAC) y su nombre de la web. */
export function dispositivoDeEstacion(e: EquipoEstacion): DispositivoHomeAssistant {
  return { id: idEstable(e), nombre: e.nombre, ...(e.mac ? { mac: e.mac } : {}), estacionId: e.id, ...(e.zona ? { zona: e.zona } : {}) };
}

/** Las entidades de una caja, sobre el JSON de `GET /api/v1/estaciones/<id>`. */
export function entidadesDeEstacion(e: EquipoEstacion): DefinicionEntidad[] {
  const entradas = CLAVES_INTEGRACION.flatMap((c): Entrada[] => {
    const m = definicion(c);
    if (!m.homeAssistant || !m.api || !equipoLleva(e, c)) return [];
    const { clave, nombre, clase } = m.homeAssistant;
    const valor = `value_json.${m.api.grupo}.${m.api.campo}`;
    return [
      {
        dominio: "sensor",
        clave,
        nombre,
        valor,
        // `control` viene siempre; el grupo de un sensor opcional puede ser `null`.
        disponible: `${CONECTADA}${m.api.grupo === "control" ? "" : ` and value_json.${m.api.grupo} is not none`} and ${valor} is not none`,
        unidad: m.unidad,
        clase,
        estado: "measurement",
      },
    ];
  });
  entradas.push(
    { dominio: "sensor", clave: "alertas", nombre: "alertas activas", valor: "value_json.alertas_activas | count", estado: "measurement" },
    { dominio: "sensor", clave: "cultivo", nombre: "cultivo", valor: "value_json.cultivo.nombre if value_json.cultivo else 'Sin cultivo'" },
    { dominio: "sensor", clave: "fase", nombre: "fase", valor: "value_json.cultivo.fase.nombre if value_json.cultivo else 'Sin cultivo'" },
    {
      dominio: "sensor",
      clave: "dia_cultivo",
      nombre: "día del cultivo",
      valor: "value_json.cultivo.dia",
      disponible: "value_json.cultivo is not none",
      unidad: "d",
      clase: "duration",
    },
    {
      dominio: "sensor",
      clave: "proximo_cambio_fase",
      nombre: "próximo cambio de fase",
      valor: "value_json.cultivo.siguiente_fase.cuando",
      disponible: "value_json.cultivo is not none and value_json.cultivo.siguiente_fase is not none",
      clase: "timestamp",
    },
    { dominio: "binary_sensor", clave: "conectada", nombre: "conectada", valor: CONECTADA, clase: "connectivity" },
  );
  for (const a of e.actuadores) {
    entradas.push({
      dominio: "binary_sensor",
      clave: a,
      nombre: NOMBRES_SALIDA[a] ?? nombreSalida(a).replace(/^./, (l) => l.toLowerCase()),
      valor: `value_json.actuadores.${a}.encendido`,
      disponible: `${CONECTADA} and value_json.actuadores.${a} is defined`,
      clase: "running",
    });
  }
  if (e.deposito) {
    entradas.push({
      dominio: "binary_sensor",
      clave: "deposito_sin_agua",
      nombre: "depósito sin agua",
      valor: "value_json.deposito.sin_agua",
      disponible: `${CONECTADA} and value_json.deposito is not none and value_json.deposito.ok is not none`,
      clase: "problem",
    });
  }
  if (e.riego) {
    const disponible = `${CONECTADA} and value_json.riego is not none`;
    entradas.push(
      { dominio: "sensor", clave: "riego_estado", nombre: "estado del riego", valor: "value_json.riego.estado", disponible },
      {
        dominio: "sensor",
        clave: "riego_hoy",
        nombre: "bomba de riego hoy",
        valor: "value_json.riego.segundos_hoy",
        disponible,
        unidad: "s",
        clase: "duration",
        estado: "total_increasing",
      },
      { dominio: "binary_sensor", clave: "riego_bloqueado", nombre: "riego bloqueado", valor: "value_json.riego.bloqueado", disponible, clase: "problem" },
      { dominio: "binary_sensor", clave: "riego_tope_diario", nombre: "riego en su tope diario", valor: "value_json.riego.tope_diario", disponible, clase: "problem" },
    );
  }
  if (e.valvulaCo2) {
    const disponible = `${CONECTADA} and value_json.valvula_co2 is not none`;
    entradas.push(
      { dominio: "sensor", clave: "co2_estado", nombre: "estado de la válvula de CO₂", valor: "value_json.valvula_co2.estado", disponible },
      {
        dominio: "sensor",
        clave: "co2_abierta_hoy",
        nombre: "válvula de CO₂ abierta hoy",
        valor: "value_json.valvula_co2.segundos_hoy",
        disponible,
        unidad: "s",
        clase: "duration",
        estado: "total_increasing",
      },
      {
        dominio: "sensor",
        clave: "co2_gas_hoy",
        nombre: "CO₂ gastado hoy",
        valor: "value_json.valvula_co2.litros_hoy",
        // Sin el caudal del regulador no hay estimación.
        disponible: `${disponible} and value_json.valvula_co2.litros_hoy is not none`,
        unidad: "L",
        estado: "total_increasing",
      },
      { dominio: "binary_sensor", clave: "co2_bloqueado", nombre: "válvula de CO₂ bloqueada", valor: "value_json.valvula_co2.bloqueada", disponible, clase: "problem" },
      { dominio: "binary_sensor", clave: "co2_tope_diario", nombre: "CO₂ en su tope diario", valor: "value_json.valvula_co2.tope_diario", disponible, clase: "problem" },
      { dominio: "binary_sensor", clave: "co2_peligroso", nombre: "demasiado CO₂, ventila la habitación", valor: "value_json.valvula_co2.peligro", disponible, clase: "gas" },
    );
  }
  if (e.secado) {
    // Encendido o apagado ya va en su salida: esta dice si seca de verdad.
    entradas.push({
      dominio: "binary_sensor",
      clave: "secado_sin_efecto",
      nombre: "deshumidificador sin efecto",
      valor: "value_json.secado.sin_efecto",
      disponible: `${CONECTADA} and value_json.secado is not none`,
      clase: "problem",
    });
  }
  if (e.frio) {
    entradas.push({
      dominio: "binary_sensor",
      clave: "frio_sin_efecto",
      nombre: "aparato de frío sin efecto",
      valor: "value_json.frio.sin_efecto",
      disponible: `${CONECTADA} and value_json.frio is not none`,
      clase: "problem",
    });
  }
  if (e.bandeja) {
    entradas.push({
      dominio: "binary_sensor",
      clave: "bandeja_con_agua",
      nombre: "bandeja con agua",
      valor: "value_json.bandeja.con_agua",
      disponible: `${CONECTADA} and value_json.bandeja is not none and value_json.bandeja.ok is not none`,
      clase: "problem",
    });
  }
  return delDispositivo(dispositivoDeEstacion(e), entradas);
}

/** Las entidades generales, en tres grupos: resumen, alertas y tareas. */
function gruposGenerales(): GrupoEntidades[] {
  const d = DISPOSITIVO_GENERAL;
  const grupo = (ruta: string, entradas: Entrada[]): GrupoEntidades => ({ dispositivo: d, ruta, intervalo: INTERVALO_GENERAL_S, entidades: delDispositivo(d, entradas) });
  return [
    grupo("/api/v1/resumen", [
      { dominio: "sensor", clave: "cajas_conectadas", nombre: "cajas conectadas", valor: "value_json.estaciones.conectadas", estado: "measurement" },
      { dominio: "sensor", clave: "tareas_vencidas", nombre: "tareas vencidas", valor: "value_json.tareas.vencidas", estado: "measurement" },
      { dominio: "sensor", clave: "tareas_hoy", nombre: "tareas para hoy", valor: "value_json.tareas.hoy", estado: "measurement" },
      { dominio: "sensor", clave: "cultivos_en_curso", nombre: "cultivos en curso", valor: "value_json.cultivos_en_curso", estado: "measurement" },
      {
        dominio: "sensor",
        clave: "proximo_cambio_fase",
        nombre: "próximo cambio de fase",
        valor: "value_json.proximo_cambio_fase.cuando",
        disponible: "value_json.proximo_cambio_fase is not none",
        clase: "timestamp",
      },
    ]),
    grupo("/api/v1/alertas", [
      { dominio: "sensor", clave: "alertas_activas", nombre: "alertas activas", valor: "value_json.resumen.activas", estado: "measurement", atributos: ["alertas"] },
      { dominio: "binary_sensor", clave: "alerta_grave", nombre: "alerta grave", valor: "value_json.resumen.graves > 0", clase: "problem" },
    ]),
    grupo("/api/v1/tareas", [
      { dominio: "sensor", clave: "tareas_pendientes", nombre: "tareas pendientes", valor: "value_json.resumen.pendientes", estado: "measurement", atributos: ["tareas"] },
    ]),
  ];
}

/**
 * Todas las entidades de setops en Home Assistant: un grupo por caja (su recurso de
 * /api/v1/estaciones/<id>) y los tres generales. Es la única lista: la usan el paquete REST
 * (`paqueteHomeAssistant`) y el descubrimiento por MQTT.
 */
export function gruposDeEntidades(estaciones: EquipoEstacion[]): GrupoEntidades[] {
  return [
    ...estaciones.map((e) => ({
      dispositivo: dispositivoDeEstacion(e),
      ruta: `/api/v1/estaciones/${e.id}`,
      intervalo: INTERVALO_ESTACION_S,
      entidades: entidadesDeEstacion(e),
    })),
    ...gruposGenerales(),
  ];
}

function bloqueSensor(s: DefinicionEntidad): string[] {
  const l = [`      - name: ${q(s.nombreCompleto)}`, `        unique_id: ${s.unique_id}`, `        value_template: ${q(`{{ ${s.valor} }}`)}`];
  if (s.disponible) l.push(`        availability: ${q(`{{ ${s.disponible} }}`)}`);
  if (s.unidad) l.push(`        unit_of_measurement: ${q(s.unidad)}`);
  if (s.clase) l.push(`        device_class: ${s.clase}`);
  if (s.estado) l.push(`        state_class: ${s.estado}`);
  if (s.atributos) l.push(`        json_attributes:`, ...s.atributos.map((a) => `          - ${a}`));
  return l;
}

function recurso(base: string, g: GrupoEntidades, conToken: boolean, comentario: string): string[] {
  const l = [`  # ${comentario}`, `  - resource: ${q(`${base}${g.ruta}`)}`, `    scan_interval: ${g.intervalo}`, "    timeout: 10"];
  if (conToken) l.push("    headers:", `      Authorization: !secret ${SECRETO_HOME_ASSISTANT}`);
  for (const dominio of ["sensor", "binary_sensor"] as const) {
    const deEste = g.entidades.filter((s) => s.dominio === dominio);
    if (deEste.length === 0) continue;
    l.push(`    ${dominio}:`);
    for (const s of deEste) l.push(...bloqueSensor(s));
  }
  return l;
}

/** Quita saltos de línea de un texto que va en un comentario YAML. */
function enComentario(texto: string): string {
  return texto.replace(/[\r\n]+/g, " ");
}

/**
 * El paquete de Home Assistant (`packages/setops.yaml`): un recurso `rest` por estación
 * (todas sus entidades con una sola petición) y tres generales (resumen, alertas y tareas).
 * Con `conToken`, cada recurso lleva `Authorization: !secret setops_api`.
 */
export function paqueteHomeAssistant(estaciones: EquipoEstacion[], opciones: { base: string; conToken: boolean }): string {
  const { base, conToken } = opciones;
  const l: string[] = [
    "# Paquete de Home Assistant para SetOps, generado en /sistema/integraciones.",
    "# Guárdalo como packages/setops.yaml junto a configuration.yaml (docs/api-web.md).",
    ...(conToken
      ? [`# El token va en secrets.yaml: ${SECRETO_HOME_ASSISTANT}: "Bearer <el valor de SETOPS_API_TOKEN>"`]
      : ["# Sin SETOPS_API_TOKEN en la web: los recursos van sin cabecera de acceso."]),
    "# Las entidades se identifican por la MAC de cada estación: renombrar una caja en la web",
    "# no crea entidades nuevas.",
    "",
    "rest:",
  ];
  for (const g of gruposDeEntidades(estaciones)) {
    const e = estaciones.find((x) => x.id === g.dispositivo.estacionId);
    l.push(...recurso(base, g, conToken, e ? enComentario(`Estación «${e.nombre}» (${e.mac})${e.zona ? `, en «${e.zona}»` : ""}`) : `General: ${g.ruta}`));
  }
  return `${l.join("\n")}\n`;
}

/** Las líneas de `secrets.yaml`, con el token sin poner. */
export function secretosHomeAssistant(): string {
  return `${SECRETO_HOME_ASSISTANT}: "Bearer <el valor de SETOPS_API_TOKEN>"\n`;
}

/**
 * Automatización de ejemplo (un paquete aparte) que avisa si setops se para: vale con las
 * entidades de MQTT y con las del paquete `rest`, que tienen el mismo `entity_id`.
 */
export function automatizacionParada(): string {
  const entidad = entityIdDe(gruposGenerales()[0].entidades[0]);
  const l = [
    "# Avisa en Home Assistant si setops se para, generado en /sistema/integraciones.",
    "# Guárdalo como packages/setops_parado.yaml. Vale con MQTT y con el paquete de sensores rest.",
    "automation:",
    "  - id: setops_parado",
    '    alias: "setops se ha parado"',
    "    triggers:",
    "      - trigger: state",
    `        entity_id: ${entidad}`,
    '        to: ["unavailable", "unknown"]',
    '        for: "00:10:00"',
    "      # Por si setops ya estaba parado al arrancar Home Assistant.",
    "      - trigger: homeassistant",
    "        event: start",
    "        id: arranque",
    "    actions:",
    "      - if:",
    "          - condition: trigger",
    "            id: arranque",
    "        then:",
    '          - delay: "00:10:00"',
    "      - condition: state",
    `        entity_id: ${entidad}`,
    '        state: ["unavailable", "unknown"]',
    "      # Para que llegue al móvil: action: notify.mobile_app_<tu móvil>, con los mismos datos.",
    "      - action: persistent_notification.create",
    "        data:",
    '          title: "setops se ha parado"',
    '          message: "Home Assistant lleva 10 minutos sin saber nada de setops: mientras siga así, no manda alertas."',
  ];
  return `${l.join("\n")}\n`;
}

/** El `scrape_config` de Prometheus para `GET /api/v1/metricas`. */
export function scrapePrometheus(base: string, conToken: boolean): string {
  const url = new URL(base);
  const l = [
    "scrape_configs:",
    "  - job_name: setops",
    "    scrape_interval: 30s",
    `    metrics_path: ${q(`${url.pathname.replace(/\/+$/, "")}/api/v1/metricas`)}`,
  ];
  if (url.protocol === "https:") l.push("    scheme: https");
  if (conToken) l.push("    authorization:", "      type: Bearer", "      credentials_file: /etc/prometheus/setops_token");
  l.push("    static_configs:", `      - targets: [${q(url.host)}]`);
  return `${l.join("\n")}\n`;
}

/**
 * Tarjeta de Lovelace de ejemplo con las medidas de una estación: las cifras de ahora, las
 * últimas 24 h y el estado de sus salidas y su cultivo. Usa los `entity_id` que Home
 * Assistant da por defecto a las entidades del paquete.
 */
export function tarjetaLovelace(e: EquipoEstacion): string {
  const entidad = entityIdDe;
  const sensores = entidadesDeEstacion(e);
  const de = (clave: string) => sensores.find((s) => s.unique_id === `${idEstable(e)}_${clave}`)!;
  const medidas = CLAVES_INTEGRACION.flatMap((c) => {
    const ha = definicion(c).homeAssistant;
    return ha?.enTarjeta && equipoLleva(e, c) ? [de(ha.clave)] : [];
  });
  const estado = [
    "conectada",
    "cultivo",
    "fase",
    "proximo_cambio_fase",
    ...e.actuadores,
    ...(e.deposito ? ["deposito_sin_agua"] : []),
    ...(e.riego ? ["riego_estado", "riego_bloqueado"] : []),
    ...(e.secado ? ["secado_sin_efecto"] : []),
    ...(e.frio ? ["frio_sin_efecto"] : []),
    ...(e.valvulaCo2 ? ["co2_estado", "co2_bloqueado", "co2_peligroso"] : []),
    ...(e.bandeja ? ["bandeja_con_agua"] : []),
    "alertas",
  ].map(de);
  const l = [
    "type: vertical-stack",
    "cards:",
    "  - type: glance",
    `    title: ${q(e.nombre)}`,
    "    entities:",
    ...medidas.map((s) => `      - ${entidad(s)}`),
    "  - type: history-graph",
    "    hours_to_show: 24",
    "    entities:",
    ...medidas.slice(0, 3).map((s) => `      - ${entidad(s)}`),
    "  - type: entities",
    "    entities:",
    ...estado.map((s) => `      - ${entidad(s)}`),
  ];
  return `${l.join("\n")}\n`;
}
