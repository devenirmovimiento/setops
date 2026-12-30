// Historial de lecturas de la estación tal como lo define docs/api.md («/api/historial»).
// La autoridad es el firmware (lib/setops_core/src/historial.h y api.cpp); esta copia la
// usan el simulador y la web. Si cambian los límites o las columnas, cambian en los tres
// sitios a la vez.

import type { DetalleError } from "./tipos";

/** Cada cuánto guarda la estación una muestra. */
export const PERIODO_HISTORIAL_S = 60;
/** Muestras que guarda: 24 h. La siguiente pisa la más vieja. */
export const CAPACIDAD_HISTORIAL = 1440;
/** Muestras por respuesta, como mucho; un `limite` mayor se recorta. */
export const LIMITE_HISTORIAL = 240;

/** Columnas de cada fila de `muestras`, en el orden en que las manda el firmware. */
export const CAMPOS_HISTORIAL = [
  "uptime_s",
  "temperatura_c",
  "humedad_pct",
  "co2_ppm",
  "atomizador_a",
  "atomizador_b",
  "ventilador",
  "calentador",
] as const;

/**
 * Las dos columnas del segundo sensor de clima (capacidad `clima_2`): van al final de `campos`,
 * detrás de las de las salidas añadidas, y solo si la composición con la que arrancó la placa lo
 * declara. Su nombre pasa de 16 caracteres a propósito: no vale de id de salida, y una web
 * anterior las ignora en vez de tomarlas por una salida añadida.
 */
export const CAMPO_CLIMA_2_TEMPERATURA = "clima_2_temperatura_c";
export const CAMPO_CLIMA_2_HUMEDAD = "clima_2_humedad_pct";
export const CAMPOS_CLIMA_2 = [CAMPO_CLIMA_2_TEMPERATURA, CAMPO_CLIMA_2_HUMEDAD] as const;

const UINT32_MAXIMO = 4_294_967_295;

export type ConsultaHistorial =
  | { ok: true; desde_s: number; limite: number }
  | { ok: false; detalles: DetalleError[] };

/** Un entero sin signo de 32 bits escrito solo con cifras, como lo lee el firmware. */
function enteroDeConsulta(valor: string): number | null {
  if (!/^[0-9]{1,10}$/.test(valor)) return null;
  const numero = Number(valor);
  return numero <= UINT32_MAXIMO ? numero : null;
}

/**
 * Valida la consulta de `GET /api/historial` como el firmware: `desde_s` y `limite` son
 * opcionales (0 y 240), tienen que ser enteros escritos solo con cifras, `limite` al menos
 * 1 y lo que pase de 240 se recorta. Los parámetros que no se conocen se ignoran.
 */
export function validarConsultaHistorial(consulta: URLSearchParams): ConsultaHistorial {
  let desde_s = 0;
  let limite = LIMITE_HISTORIAL;
  const detalles: DetalleError[] = [];
  for (const [nombre, valor] of consulta) {
    if (nombre !== "desde_s" && nombre !== "limite") continue;
    const numero = enteroDeConsulta(valor);
    if (numero === null) {
      detalles.push({ campo: nombre, motivo: `debe ser un número entero entre 0 y ${UINT32_MAXIMO}` });
    } else if (nombre === "desde_s") {
      desde_s = numero;
    } else if (numero === 0) {
      detalles.push({ campo: "limite", motivo: "debe ser al menos 1" });
    } else {
      limite = numero;
    }
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, desde_s, limite: Math.min(limite, LIMITE_HISTORIAL) };
}
