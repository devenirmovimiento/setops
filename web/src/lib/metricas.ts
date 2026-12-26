// `GET /api/v1/metricas` (docs/api-web.md): lo que hay en la memoria del recolector, en el
// formato de exposición de texto de Prometheus (0.0.4). Como el resto de /api/v1, nunca
// pregunta a una estación.
//
// Un valor desconocido no se emite: ni `0` ni `NaN`. Con la estación sin responder, sus
// medidas son desconocidas aunque la memoria guarde las últimas: Prometheus las apuntaría
// como lecturas de ahora y la gráfica seguiría plana con la caja apagada.

import type { DatabaseSync } from "node:sqlite";
import { alertasActivas } from "./alertas";
import { frescura, pospuestas, valoresEnVivo, type FuenteVivo } from "./api-v1";
import { db as dbCompartida } from "./db";
import { listarEstaciones } from "./estaciones";
import { CLAVES_MAGNITUD, REGISTRO_MAGNITUDES, type ClaveEnVivo, type MetricaMagnitud } from "./magnitudes";

export const TIPO_METRICAS = "text/plain; version=0.0.4; charset=utf-8";

/** Las de las magnitudes (src/lib/magnitudes.ts): su métrica, y la clave con la que se lee su valor. */
const DE_MAGNITUDES = CLAVES_MAGNITUD.flatMap((c) => {
  const { prometheus, api } = REGISTRO_MAGNITUDES[c];
  return prometheus && api ? [{ clave: c as ClaveEnVivo, ...prometheus }] : [];
});

/** Todas son `gauge`. El orden es el de la salida. */
export const METRICAS = {
  ...(Object.fromEntries(DE_MAGNITUDES.map((m) => [m.nombre, m.ayuda])) as Record<MetricaMagnitud, string>),
  setops_conectada: "La estación responde (1) o no (0).",
  setops_actuador_encendido: "El actuador está encendido (1) o apagado (0).",
  setops_alertas_activas: "Alertas activas de la estación.",
  setops_alertas_pospuestas: "Alertas activas de la estación pospuestas en el centro de alertas de la web (también cuentan en setops_alertas_activas).",
  setops_wifi_rssi_dbm: "Señal WiFi de la estación, en dBm.",
  setops_uptime_segundos: "Tiempo en marcha de la placa, en segundos.",
  setops_edad_dato_segundos: "Segundos desde la última respuesta de la estación.",
};

export type NombreMetrica = keyof typeof METRICAS;

export interface Muestra {
  metrica: NombreMetrica;
  etiquetas: Record<string, string>;
  valor: number | null | undefined;
}

/** Escapa el valor de una etiqueta: barra invertida, comillas y salto de línea. */
export function escaparEtiqueta(valor: string): string {
  return valor.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

/** El texto de exposición: `# HELP`, `# TYPE` y las muestras con valor de cada métrica. */
export function formatearMetricas(muestras: Muestra[]): string {
  const lineas: string[] = [];
  for (const [nombre, ayuda] of Object.entries(METRICAS)) {
    lineas.push(`# HELP ${nombre} ${ayuda}`, `# TYPE ${nombre} gauge`);
    for (const { metrica, etiquetas, valor } of muestras) {
      if (metrica !== nombre || typeof valor !== "number" || !Number.isFinite(valor)) continue;
      const pares = Object.entries(etiquetas).map(([k, v]) => `${k}="${escaparEtiqueta(v)}"`);
      lineas.push(`${nombre}{${pares.join(",")}} ${valor}`);
    }
  }
  return `${lineas.join("\n")}\n`;
}

/** Las muestras de todas las estaciones dadas de alta. */
export function muestrasDeEstaciones(
  fuente: FuenteVivo,
  ahora = Date.now(),
  db: DatabaseSync = dbCompartida(),
): Muestra[] {
  const estaciones = listarEstaciones(db);
  const alertas = alertasActivas(undefined, db);
  const muestras: Muestra[] = [];
  for (const e of estaciones) {
    // El nombre puede repetirse y dos series iguales no valen: entonces se añade el id.
    const repetido = estaciones.some((otra) => otra.id !== e.id && otra.nombre === e.nombre);
    const etiquetas: Record<string, string> = { estacion: e.nombre, ...(repetido ? { id: String(e.id) } : {}) };
    const anotar = (metrica: NombreMetrica, valor: Muestra["valor"], mas: Record<string, string> = {}) =>
      muestras.push({ metrica, etiquetas: { ...etiquetas, ...mas }, valor });

    const vivo = fuente.vivo(e.id);
    const { conexion, edad_dato_s } = frescura(vivo, ahora);
    anotar("setops_conectada", conexion === "comprobando" ? null : Number(conexion === "conectada"));
    const suyas = alertas.filter((a) => a.estacion_id === e.id);
    anotar("setops_alertas_activas", suyas.length);
    anotar("setops_alertas_pospuestas", pospuestas(suyas, ahora));
    anotar("setops_edad_dato_segundos", edad_dato_s);

    const estado = conexion === "conectada" ? (vivo?.estado ?? null) : null;
    if (!estado) continue;
    const valores = valoresEnVivo(estado);
    for (const { clave, nombre } of DE_MAGNITUDES) anotar(nombre, valores[clave]);
    anotar("setops_wifi_rssi_dbm", estado.wifi_rssi_dbm);
    anotar("setops_uptime_segundos", estado.uptime_s);
    for (const [actuador, a] of Object.entries(estado.actuadores)) {
      if (a.instalado) anotar("setops_actuador_encendido", Number(a.encendido), { actuador });
    }
  }
  return muestras;
}
