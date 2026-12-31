// Lo que de la web solo se cambia desde el despliegue (variables de entorno, web/README.md):
// la tabla plegada «Solo desde el despliegue» de Sistema › Ajustes. Lo que se puede cambiar
// desde la propia página son controles; esto es lo que no, con lo que hace y cómo está ahora.
// Sin React ni Next: la usan la página y los tests.
//
// De un secreto (contraseña, tokens, direcciones que los llevan) solo se dice si está definido:
// su valor no sale nunca en la página.

export type GrupoVariable = "acceso" | "avisos" | "datos" | "estaciones" | "integraciones" | "version" | "web";

export interface VariableDespliegue {
  /** El nombre, o el prefijo con `…` de una familia (`SETOPS_ALERTA_…`). */
  nombre: string;
  /** Para qué sirve, en una frase. */
  para: string;
  grupo: GrupoVariable;
  /** Su valor no se enseña: solo si está definida. */
  secreto?: boolean;
}

export const GRUPOS_VARIABLES: readonly { id: GrupoVariable; titulo: string }[] = [
  { id: "acceso", titulo: "Acceso" },
  { id: "avisos", titulo: "Alertas y avisos" },
  { id: "datos", titulo: "Datos y copias" },
  { id: "estaciones", titulo: "Estaciones" },
  { id: "integraciones", titulo: "Home Assistant por MQTT" },
  { id: "version", titulo: "Versión" },
  { id: "web", titulo: "La web" },
];

/** Las variables, en el orden de la tabla. */
export const VARIABLES_DESPLIEGUE: readonly VariableDespliegue[] = [
  { nombre: "SETOPS_CLAVE", para: "Contraseña para entrar en la web.", grupo: "acceso", secreto: true },
  { nombre: "SETOPS_API_TOKEN", para: "Token de la API de lectura y del calendario en iCal.", grupo: "acceso", secreto: true },
  { nombre: "SETOPS_NTFY_URL", para: "Canal ntfy para las alertas y el informe.", grupo: "avisos", secreto: true },
  { nombre: "SETOPS_WEBHOOK_URL", para: "Webhook para las alertas y el informe.", grupo: "avisos", secreto: true },
  { nombre: "SETOPS_TELEGRAM_TOKEN", para: "Bot de Telegram para las alertas y el informe.", grupo: "avisos", secreto: true },
  { nombre: "SETOPS_TELEGRAM_CHAT", para: "Chat de Telegram al que escribe el bot.", grupo: "avisos", secreto: true },
  { nombre: "SETOPS_LATIDO_URL", para: "Dirección a la que se envía un latido mientras setops funciona.", grupo: "avisos", secreto: true },
  { nombre: "SETOPS_INFORME_SEMANAL", para: "Con «no», el informe de los lunes no se envía.", grupo: "avisos" },
  { nombre: "SETOPS_ALERTA_…", para: "Umbrales y esperas de cada alerta, y cómo se agrupan sus avisos.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_FILTRO_H", para: "Horas de ventilador entre cambios del filtro.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_DISCOS_H", para: "Horas de atomizador entre cambios de los discos.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_CALIBRACION_DIAS", para: "Días entre calibraciones del CO₂.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS", para: "Días entre calibraciones de las sondas de pH y de conductividad.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS", para: "Días entre contrastes del sensor de humedad con la prueba de la sal.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS", para: "Días entre limpiezas de la caja.", grupo: "avisos" },
  { nombre: "SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS", para: "Días entre vaciados y limpiezas del depósito de la niebla.", grupo: "avisos" },
  { nombre: "SETOPS_DB", para: "Archivo de la base de datos.", grupo: "datos" },
  { nombre: "SETOPS_RETENCION_DIAS", para: "Días que se guardan las lecturas de cada minuto.", grupo: "datos" },
  { nombre: "SETOPS_COPIAS_DIR", para: "Carpeta de la copia automática de cada día.", grupo: "datos" },
  { nombre: "SETOPS_COPIAS_HORA", para: "Hora de la copia automática (HH:MM).", grupo: "datos" },
  { nombre: "SETOPS_COPIAS_GUARDAR", para: "Cuántas copias automáticas se guardan.", grupo: "datos" },
  { nombre: "SETOPS_FIRMWARE_DIR", para: "Carpeta con el firmware que se ofrece a las estaciones.", grupo: "estaciones" },
  { nombre: "SETOPS_OTA_AUTO", para: "Con «no», ninguna estación se actualiza sola (el clic sigue).", grupo: "estaciones" },
  { nombre: "SETOPS_MDNS", para: "Con «no», no busca estaciones por mDNS en la red.", grupo: "estaciones" },
  { nombre: "SETOPS_MQTT_URL", para: "Broker MQTT en el que se publican las entidades de Home Assistant.", grupo: "integraciones", secreto: true },
  { nombre: "SETOPS_MQTT_USUARIO", para: "Usuario del broker MQTT.", grupo: "integraciones" },
  { nombre: "SETOPS_MQTT_CLAVE", para: "Contraseña del broker MQTT.", grupo: "integraciones", secreto: true },
  { nombre: "SETOPS_MQTT_PREFIJO", para: "Prefijo de descubrimiento de Home Assistant (homeassistant).", grupo: "integraciones" },
  { nombre: "SETOPS_BUSCAR_VERSIONES", para: "Con «no», no pregunta a GitHub por versiones nuevas.", grupo: "version" },
  { nombre: "SETOPS_ACTUALIZADOR_URL", para: "Actualizador que pone la versión nueva con un botón.", grupo: "version" },
  { nombre: "SETOPS_ACTUALIZADOR_TOKEN", para: "Token para hablar con el actualizador.", grupo: "version", secreto: true },
  { nombre: "SETOPS_TZ", para: "Zona horaria de las fechas y de lo programado.", grupo: "web" },
];

type Entorno = Readonly<Record<string, string | undefined>>;

/**
 * Cómo está una variable en `entorno`: su valor si no es un secreto, «definida» si lo es, y
 * «sin definir» si no está (vale lo de fábrica). Una familia (`SETOPS_ALERTA_…`) dice cuántas
 * de las suyas están definidas.
 */
export function estadoVariable(v: VariableDespliegue, entorno: Entorno): string {
  if (v.nombre.endsWith("…")) {
    const prefijo = v.nombre.slice(0, -1);
    const definidas = Object.keys(entorno).filter((k) => k.startsWith(prefijo) && (entorno[k] ?? "").trim() !== "").length;
    return definidas === 0 ? "Sin definir: las de fábrica" : definidas === 1 ? "1 cambiada" : `${definidas} cambiadas`;
  }
  const valor = (entorno[v.nombre] ?? "").trim();
  if (valor === "") return "Sin definir";
  return v.secreto ? "Definida" : valor;
}
