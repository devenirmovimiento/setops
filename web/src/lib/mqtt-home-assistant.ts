// Las cajas, los cultivos y lo general de setops como entidades de Home Assistant por MQTT
// discovery (docs/api-web.md, «Home Assistant por MQTT»): los mensajes que se publican. Quién
// los publica, cuándo y con qué conexión está en src/lib/mqtt-publicador.ts.
//
// Las entidades son las del paquete REST, de la misma lista (`gruposDeEntidades`, en
// src/lib/home-assistant.ts): mismos nombres, mismos `unique_id` y el mismo `entity_id`
// (`default_entity_id`), para que un panel hecho con el paquete REST siga valiendo. Cada grupo
// (el recurso de /api/v1 que lee el paquete REST) tiene su tema de estado, donde se publica el
// mismo JSON que da esa ruta, y cada entidad lo lee con la misma plantilla que en el paquete.
//
//   <prefijo>/<sensor|binary_sensor>/setops/<unique_id>/config   configuración (retenida)
//   setops/estaciones/<idEstable>                                  JSON de /api/v1/estaciones/<id>
//   setops/general/resumen | alertas | tareas                      JSON de /api/v1/<lo mismo>
//   setops/disponible                                              online / offline (LWT)
//
// Todo va retenido: Home Assistant lo recibe al arrancar aunque setops no haya publicado aún.

import type { DatabaseSync } from "node:sqlite";
import { detalleEstacion, listaAlertas, listaTareas, resumenGeneral, type FuenteVivo } from "./api-v1";
import { entityIdDe, type DefinicionEntidad, type EquipoEstacion, type GrupoEntidades } from "./home-assistant";

/** Raíz de los temas propios de setops (los de estado y el de disponibilidad). */
export const TEMA_BASE = "setops";
/** Disponibilidad de setops: `online` al conectar, `offline` (LWT) si se cae o se para. */
export const TEMA_DISPONIBLE = `${TEMA_BASE}/disponible`;
/** El `node_id` de los temas de configuración: separa los de setops de los demás. */
export const NODO = "setops";
/**
 * Sin ningún mensaje de estado en este tiempo, Home Assistant da la entidad por no disponible
 * (`expire_after`). El estado se repite cada 5 min aunque no cambie. Cubre lo que `setops/disponible`
 * no puede: un broker que se cae a la vez que la web vuelve con su `online` retenido.
 */
export const CADUCIDAD_ESTADO_S = 15 * 60;
export const PREFIJO_POR_DEFECTO = "homeassistant";

/** Un mensaje que se publica retenido. Carga vacía: borrar lo retenido. */
export interface Mensaje {
  tema: string;
  carga: string;
}

/** Solo lo que admiten los temas de descubrimiento: `[a-zA-Z0-9_-]`. */
function segmento(texto: string): string {
  return texto.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** El tema de estado de un grupo: el de su caja, o el general de su ruta. */
export function temaEstado(g: GrupoEntidades): string {
  if (g.dispositivo.estacionId !== undefined) return `${TEMA_BASE}/estaciones/${segmento(g.dispositivo.id)}`;
  return `${TEMA_BASE}/general/${segmento(g.ruta.split("/").pop() ?? "")}`;
}

/** El tema de configuración de una entidad. */
export function temaConfig(prefijo: string, d: Pick<DefinicionEntidad, "dominio" | "unique_id">): string {
  return `${prefijo}/${d.dominio}/${NODO}/${segmento(d.unique_id)}/config`;
}

/** Los temas a los que se suscribe el publicador para ver qué configuración de setops hay retenida. */
export function temasConfigPropios(prefijo: string): string[] {
  return [`${prefijo}/sensor/${NODO}/+/config`, `${prefijo}/binary_sensor/${NODO}/+/config`];
}

export interface OpcionesDiscovery {
  prefijo: string;
  /** Versión de la web, para `origin` y el dispositivo general. */
  version: string;
}

/**
 * La configuración de descubrimiento de una entidad. El valor y la disponibilidad son las
 * expresiones de su definición, como en el paquete REST; si la entidad tiene condición de
 * disponibilidad, va también en el valor (`'None'`, desconocido, si no se cumple) para que Home
 * Assistant no avise de plantillas sobre datos que no hay.
 */
export function configDeEntidad(d: DefinicionEntidad, g: GrupoEntidades, o: OpcionesDiscovery): Record<string, unknown> {
  const estado = temaEstado(g);
  const disp = g.dispositivo;
  const caja = disp.estacionId !== undefined;
  const c: Record<string, unknown> = {
    name: d.nombre,
    unique_id: d.unique_id,
    default_entity_id: entityIdDe(d),
    state_topic: estado,
    value_template: d.disponible ? `{{ (${d.valor}) if (${d.disponible}) else 'None' }}` : `{{ ${d.valor} }}`,
    availability: [
      { topic: TEMA_DISPONIBLE },
      ...(d.disponible ? [{ topic: estado, value_template: `{{ 'online' if (${d.disponible}) else 'offline' }}` }] : []),
    ],
    availability_mode: "all",
    expire_after: CADUCIDAD_ESTADO_S,
  };
  if (d.dominio === "binary_sensor") Object.assign(c, { payload_on: "True", payload_off: "False" });
  if (d.unidad) c.unit_of_measurement = d.unidad;
  if (d.clase) c.device_class = d.clase;
  if (d.estado) c.state_class = d.estado;
  if (d.atributos) {
    c.json_attributes_topic = estado;
    c.json_attributes_template = `{{ { ${d.atributos.map((a) => `'${a}': value_json.${a}`).join(", ")} } | tojson }}`;
  }
  c.device = {
    identifiers: [disp.id],
    name: disp.nombre,
    manufacturer: "setops",
    model: caja ? "Estación de cultivo" : "Web de setops",
    // La zona de la caja es el área que Home Assistant le propone al dispositivo cuando lo
    // descubre (si ya tiene un área puesta allí, no la cambia).
    ...(caja ? { via_device: "setops", ...(disp.mac ? { serial_number: disp.mac } : {}), ...(disp.zona ? { suggested_area: disp.zona } : {}) } : { sw_version: o.version }),
  };
  c.origin = { name: "setops", sw: o.version, url: "https://github.com/devenirmovimiento/setops" };
  return c;
}

/** Los mensajes de configuración de todas las entidades de esos grupos. */
export function mensajesDiscovery(grupos: GrupoEntidades[], o: OpcionesDiscovery): Mensaje[] {
  return grupos.flatMap((g) => g.entidades.map((d) => ({ tema: temaConfig(o.prefijo, d), carga: JSON.stringify(configDeEntidad(d, g, o)) })));
}

/**
 * El JSON de estado de un grupo: el mismo que da su ruta de /api/v1, con los mismos
 * constructores (sin hacer ninguna petición). `null` si la caja ya no existe.
 */
export function datosDeGrupo(g: GrupoEntidades, fuente: FuenteVivo, ahora: number, db: DatabaseSync, zona: string): unknown {
  if (g.dispositivo.estacionId !== undefined) return detalleEstacion(g.dispositivo.estacionId, fuente, ahora, db, zona);
  if (g.ruta === "/api/v1/resumen") return resumenGeneral(fuente, ahora, db, zona);
  if (g.ruta === "/api/v1/alertas") return listaAlertas(ahora, db);
  if (g.ruta === "/api/v1/tareas") return listaTareas(ahora, db, zona);
  return null;
}

/** Los mensajes de estado: uno por grupo con datos. */
export function mensajesEstado(grupos: GrupoEntidades[], datos: (g: GrupoEntidades) => unknown): Mensaje[] {
  const mensajes: Mensaje[] = [];
  for (const g of grupos) {
    const d = datos(g);
    if (d !== null && d !== undefined) mensajes.push({ tema: temaEstado(g), carga: JSON.stringify(d) });
  }
  return mensajes;
}

/**
 * Lo de un mensaje de estado que cambia en cada vuelta sin que cambie nada de verdad (la hora
 * de generarlo y la edad del dato): fuera, para saber si hace falta volver a publicarlo.
 */
export function huellaEstado(carga: string): string {
  return carga.replace(/"(generado_en|edad_dato_s)":("[^"]*"|-?[\d.]+|null),?/g, "");
}

/** Del JSON de una configuración retenida: su dispositivo y su tema de estado. */
function leerConfig(carga: string): { dispositivo: string | null; estado: string | null } {
  try {
    const c = JSON.parse(carga) as { device?: { identifiers?: unknown }; state_topic?: unknown };
    const ids = c.device?.identifiers;
    const id = Array.isArray(ids) ? ids[0] : ids;
    return { dispositivo: typeof id === "string" ? id : null, estado: typeof c.state_topic === "string" ? c.state_topic : null };
  } catch {
    return { dispositivo: null, estado: null };
  }
}

export interface PlanDiscovery {
  /** Configuraciones que tienen que estar (las que ya están igual no hace falta mandarlas). */
  publicar: Mensaje[];
  /** Temas a borrar (carga vacía retenida): configuraciones de entidades que ya no son y sus estados. */
  borrar: string[];
}

/**
 * Qué publicar y qué borrar, viendo lo que hay retenido en el broker (`retenidos`, tema →
 * carga, solo los temas de configuración de setops). Una caja cuyo equipo no se conoce aún
 * (`conocido: false`: la web no la ha leído desde que arrancó) conserva lo que ya tenía, para
 * no quitar y volver a poner sus salidas y sensores opcionales; si no tenía nada, se publica con
 * el equipo de siempre. Una caja que ya no existe (o cuya MAC cambió) pierde sus entidades y su
 * estado retenido.
 */
export function planDiscovery(
  equipos: EquipoEstacion[],
  grupos: GrupoEntidades[],
  retenidos: Map<string, string>,
  o: OpcionesDiscovery,
): PlanDiscovery {
  const dispositivosRetenidos = new Set<string>();
  for (const carga of retenidos.values()) {
    const { dispositivo } = leerConfig(carga);
    if (dispositivo) dispositivosRetenidos.add(dispositivo);
  }
  const conservar = new Set<string>();
  for (const g of grupos) {
    const e = equipos.find((x) => x.id === g.dispositivo.estacionId);
    if (e && !e.conocido && dispositivosRetenidos.has(g.dispositivo.id)) conservar.add(g.dispositivo.id);
  }
  const publicar = mensajesDiscovery(
    grupos.filter((g) => !conservar.has(g.dispositivo.id)),
    o,
  );
  const deseados = new Set(publicar.map((m) => m.tema));
  const estadosEnUso = new Set(grupos.map(temaEstado));
  const borrar = new Set<string>();
  for (const [tema, carga] of retenidos) {
    if (!carga || deseados.has(tema)) continue;
    const { dispositivo, estado } = leerConfig(carga);
    if (dispositivo && conservar.has(dispositivo)) continue;
    borrar.add(tema);
    if (estado && estado.startsWith(`${TEMA_BASE}/`) && !estadosEnUso.has(estado)) borrar.add(estado);
  }
  return { publicar, borrar: [...borrar] };
}
