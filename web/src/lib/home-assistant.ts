// Generadores de texto de /sistema/integraciones: el paquete de Home Assistant con sensores
// `rest` sobre /api/v1 (docs/api-web.md), el `scrape_config` de Prometheus y una tarjeta de
// Lovelace de ejemplo. Solo generan texto: no llaman a Home Assistant ni a nada.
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

import { nombreSalida } from "./api-estacion/tipos";

/** Lo que el generador necesita saber de una estación. */
export interface EquipoEstacion {
  id: number;
  mac: string;
  /** El nombre que se ve en la web: solo para los nombres de las entidades. */
  nombre: string;
  /** Salidas instaladas, en el orden de la estación. */
  actuadores: string[];
  /** Lleva sonda de temperatura del sustrato. */
  sustrato: boolean;
  /** Lleva sensor de nivel del depósito. */
  deposito: boolean;
  /**
   * Se ha leído su estado desde que arrancó la web. Si no, `actuadores` son los cuatro de
   * siempre y no se sabe de los sensores opcionales.
   */
  conocido: boolean;
}

/** Nombre legible de las salidas conocidas; las demás, con su id. */
const NOMBRES_SALIDA: Record<string, string> = {
  atomizador_a: "atomizador A",
  atomizador_b: "atomizador B",
  ventilador: "ventilador",
  ventilador_interior: "ventilador interior",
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
 * registrado antes): minúsculas, sin tildes y con `_` entre palabras. Solo sirve para la
 * tarjeta de ejemplo: si se renombra la entidad en Home Assistant, cambia.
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

interface Sensor {
  dominio: "sensor" | "binary_sensor";
  nombre: string;
  unique_id: string;
  plantilla: string;
  disponible?: string;
  unidad?: string;
  clase?: string;
  estado?: "measurement";
  atributos?: string[];
}

const CONECTADA = "value_json.conexion == 'conectada'";

function sensoresDeEstacion(e: EquipoEstacion): Sensor[] {
  const id = idEstable(e);
  const medida = (clave: string, nombre: string, ruta: string, unidad: string, clase?: string): Sensor => ({
    dominio: "sensor",
    nombre: `${e.nombre} ${nombre}`,
    unique_id: `${id}_${clave}`,
    plantilla: `{{ value_json.${ruta} }}`,
    disponible: `{{ ${CONECTADA} and value_json.${ruta} is not none }}`,
    unidad,
    clase,
    estado: "measurement",
  });
  const sensores: Sensor[] = [
    medida("temperatura", "temperatura", "control.temperatura_c", "°C", "temperature"),
    medida("humedad", "humedad", "control.humedad_pct", "%", "humidity"),
    medida("co2", "CO2", "control.co2_ppm", "ppm", "carbon_dioxide"),
    medida("vpd", "VPD", "control.vpd_kpa", "kPa", "pressure"),
    medida("punto_rocio", "punto de rocío", "control.punto_rocio_c", "°C", "temperature"),
  ];
  if (e.sustrato) {
    const s = medida("sustrato", "temperatura del sustrato", "sustrato.temperatura_c", "°C", "temperature");
    s.disponible = `{{ ${CONECTADA} and value_json.sustrato is not none and value_json.sustrato.temperatura_c is not none }}`;
    sensores.push(s);
  }
  sensores.push(
    {
      dominio: "sensor",
      nombre: `${e.nombre} alertas activas`,
      unique_id: `${id}_alertas`,
      plantilla: "{{ value_json.alertas_activas | count }}",
      estado: "measurement",
    },
    {
      dominio: "sensor",
      nombre: `${e.nombre} cultivo`,
      unique_id: `${id}_cultivo`,
      plantilla: "{{ value_json.cultivo.nombre if value_json.cultivo else 'Sin cultivo' }}",
    },
    {
      dominio: "sensor",
      nombre: `${e.nombre} fase`,
      unique_id: `${id}_fase`,
      plantilla: "{{ value_json.cultivo.fase.nombre if value_json.cultivo else 'Sin cultivo' }}",
    },
    {
      dominio: "sensor",
      nombre: `${e.nombre} día del cultivo`,
      unique_id: `${id}_dia_cultivo`,
      plantilla: "{{ value_json.cultivo.dia }}",
      disponible: "{{ value_json.cultivo is not none }}",
      unidad: "d",
      clase: "duration",
    },
    {
      dominio: "sensor",
      nombre: `${e.nombre} próximo cambio de fase`,
      unique_id: `${id}_proximo_cambio_fase`,
      plantilla: "{{ value_json.cultivo.siguiente_fase.cuando }}",
      disponible: "{{ value_json.cultivo is not none and value_json.cultivo.siguiente_fase is not none }}",
      clase: "timestamp",
    },
    {
      dominio: "binary_sensor",
      nombre: `${e.nombre} conectada`,
      unique_id: `${id}_conectada`,
      plantilla: `{{ ${CONECTADA} }}`,
      clase: "connectivity",
    },
  );
  for (const a of e.actuadores) {
    sensores.push({
      dominio: "binary_sensor",
      nombre: `${e.nombre} ${NOMBRES_SALIDA[a] ?? nombreSalida(a).replace(/^./, (l) => l.toLowerCase())}`,
      unique_id: `${id}_${a}`,
      plantilla: `{{ value_json.actuadores.${a}.encendido }}`,
      disponible: `{{ ${CONECTADA} and value_json.actuadores.${a} is defined }}`,
      clase: "running",
    });
  }
  if (e.deposito) {
    sensores.push({
      dominio: "binary_sensor",
      nombre: `${e.nombre} depósito sin agua`,
      unique_id: `${id}_deposito_sin_agua`,
      plantilla: "{{ value_json.deposito.sin_agua }}",
      disponible: `{{ ${CONECTADA} and value_json.deposito is not none and value_json.deposito.ok is not none }}`,
      clase: "problem",
    });
  }
  return sensores;
}

function sensoresGenerales(): { ruta: string; sensores: Sensor[] }[] {
  return [
    {
      ruta: "/api/v1/resumen",
      sensores: [
        { dominio: "sensor", nombre: "SetOps cajas conectadas", unique_id: "setops_cajas_conectadas", plantilla: "{{ value_json.estaciones.conectadas }}", estado: "measurement" },
        { dominio: "sensor", nombre: "SetOps tareas vencidas", unique_id: "setops_tareas_vencidas", plantilla: "{{ value_json.tareas.vencidas }}", estado: "measurement" },
        { dominio: "sensor", nombre: "SetOps tareas para hoy", unique_id: "setops_tareas_hoy", plantilla: "{{ value_json.tareas.hoy }}", estado: "measurement" },
        { dominio: "sensor", nombre: "SetOps cultivos en curso", unique_id: "setops_cultivos_en_curso", plantilla: "{{ value_json.cultivos_en_curso }}", estado: "measurement" },
        {
          dominio: "sensor",
          nombre: "SetOps próximo cambio de fase",
          unique_id: "setops_proximo_cambio_fase",
          plantilla: "{{ value_json.proximo_cambio_fase.cuando }}",
          disponible: "{{ value_json.proximo_cambio_fase is not none }}",
          clase: "timestamp",
        },
      ],
    },
    {
      ruta: "/api/v1/alertas",
      sensores: [
        { dominio: "sensor", nombre: "SetOps alertas activas", unique_id: "setops_alertas_activas", plantilla: "{{ value_json.resumen.activas }}", estado: "measurement", atributos: ["alertas"] },
        { dominio: "binary_sensor", nombre: "SetOps alerta grave", unique_id: "setops_alerta_grave", plantilla: "{{ value_json.resumen.graves > 0 }}", clase: "problem" },
      ],
    },
    {
      ruta: "/api/v1/tareas",
      sensores: [
        { dominio: "sensor", nombre: "SetOps tareas pendientes", unique_id: "setops_tareas_pendientes", plantilla: "{{ value_json.resumen.pendientes }}", estado: "measurement", atributos: ["tareas"] },
      ],
    },
  ];
}

function bloqueSensor(s: Sensor): string[] {
  const l = [`      - name: ${q(s.nombre)}`, `        unique_id: ${s.unique_id}`, `        value_template: ${q(s.plantilla)}`];
  if (s.disponible) l.push(`        availability: ${q(s.disponible)}`);
  if (s.unidad) l.push(`        unit_of_measurement: ${q(s.unidad)}`);
  if (s.clase) l.push(`        device_class: ${s.clase}`);
  if (s.estado) l.push(`        state_class: ${s.estado}`);
  if (s.atributos) l.push(`        json_attributes:`, ...s.atributos.map((a) => `          - ${a}`));
  return l;
}

function recurso(base: string, ruta: string, intervalo: number, conToken: boolean, sensores: Sensor[], comentario: string): string[] {
  const l = [`  # ${comentario}`, `  - resource: ${q(`${base}${ruta}`)}`, `    scan_interval: ${intervalo}`, "    timeout: 10"];
  if (conToken) l.push("    headers:", `      Authorization: !secret ${SECRETO_HOME_ASSISTANT}`);
  for (const dominio of ["sensor", "binary_sensor"] as const) {
    const deEste = sensores.filter((s) => s.dominio === dominio);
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
  for (const e of estaciones) {
    l.push(
      ...recurso(base, `/api/v1/estaciones/${e.id}`, INTERVALO_ESTACION_S, conToken, sensoresDeEstacion(e), enComentario(`Estación «${e.nombre}» (${e.mac})`)),
    );
  }
  for (const g of sensoresGenerales()) {
    l.push(...recurso(base, g.ruta, INTERVALO_GENERAL_S, conToken, g.sensores, `General: ${g.ruta}`));
  }
  return `${l.join("\n")}\n`;
}

/** Las líneas de `secrets.yaml`, con el token sin poner. */
export function secretosHomeAssistant(): string {
  return `${SECRETO_HOME_ASSISTANT}: "Bearer <el valor de SETOPS_API_TOKEN>"\n`;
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
  const entidad = (s: Sensor) => `${s.dominio}.${slugHomeAssistant(s.nombre)}`;
  const sensores = sensoresDeEstacion(e);
  const de = (clave: string) => sensores.find((s) => s.unique_id === `${idEstable(e)}_${clave}`)!;
  const medidas = ["temperatura", "humedad", "co2", "vpd", ...(e.sustrato ? ["sustrato"] : [])].map(de);
  const estado = [
    "conectada",
    "cultivo",
    "fase",
    "proximo_cambio_fase",
    ...e.actuadores,
    ...(e.deposito ? ["deposito_sin_agua"] : []),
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
