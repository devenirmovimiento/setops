// La memoria NVS de la placa (capacidad `nvs`, docs/api.md): el grupo `nvs` de `GET /api/placa`
// y el detalle `{campo: "nvs", motivo: "ESP_ERR_…"}` de los `500 error_interno` cuando la placa no
// pudo guardar un cambio. Aquí se traduce el código del ESP-IDF a algo que se entienda.

import { duracion } from "../duracion";
import type { DetalleError, ErrorNvs, NvsPlaca } from "./tipos";

/** El `campo` del detalle de un `500 error_interno` que fue la NVS. */
export const CAMPO_NVS = "nvs";

/** Con menos entradas libres que estas, los cambios pueden empezar a fallar (docs/api.md). */
export const NVS_POCAS_LIBRES = 30;

const FLASH_NO_ACEPTA = "la flash no aceptó la escritura; suele ser la alimentación";

/** Lo que significa cada código conocido del ESP-IDF; los demás se dicen tal cual. */
const TEXTOS_NVS: Record<string, string> = {
  ESP_ERR_NVS_NOT_ENOUGH_SPACE: "memoria llena",
  ESP_FAIL: FLASH_NO_ACEPTA,
  ESP_ERR_FLASH_OP_FAIL: FLASH_NO_ACEPTA,
};

/** «ESP_FAIL — la flash no aceptó la escritura; suele ser la alimentación»; un código desconocido, tal cual. */
export function textoErrorNvs(codigo: string): string {
  const texto = TEXTOS_NVS[codigo];
  return texto ? `${codigo} — ${texto}` : codigo;
}

/** El código del ESP-IDF del detalle `nvs` de un error, o `null` si no lo lleva. */
export function codigoNvs(detalles: readonly DetalleError[]): string | null {
  const d = detalles.find((x) => x.campo === CAMPO_NVS && typeof x.motivo === "string" && x.motivo !== "");
  return d ? d.motivo : null;
}

/**
 * El mensaje de un `500 error_interno` con lo que le pasó a la NVS al final, entre paréntesis:
 * «No se pudo guardar el cambio; la caja sigue como estaba (memoria de la placa: ESP_FAIL — …)».
 * Sin detalle `nvs`, el mensaje tal cual.
 */
export function mensajeConNvs(mensaje: string, detalles: readonly DetalleError[]): string {
  const codigo = codigoNvs(detalles);
  if (!codigo) return mensaje;
  const base = mensaje.replace(/[.\s]+$/, "");
  return `${base} (memoria de la placa: ${textoErrorNvs(codigo)})`;
}

/** «113 de 504 entradas usadas (391 libres)»; `null` si la placa no las pudo leer. */
export function textoEntradasNvs(nvs: NvsPlaca): string | null {
  const { entradas_usadas: usadas, entradas_libres: libres, entradas_total: total } = nvs;
  if (usadas === null || libres === null || total === null) return null;
  return `${usadas} de ${total} entradas usadas (${libres} libres)`;
}

/** Quedan pocas entradas libres: los cambios pueden empezar a fallar por memoria llena. */
export function nvsCasiLlena(nvs: NvsPlaca): boolean {
  return nvs.entradas_libres !== null && nvs.entradas_libres < NVS_POCAS_LIBRES;
}

/** «ESP_FAIL — la flash no aceptó la escritura; suele ser la alimentación, al guardar «fuera_serv», hace 42 s». */
export function textoUltimoErrorNvs(error: ErrorNvs | null): string {
  if (!error) return "ninguno desde el último arranque";
  return `${textoErrorNvs(error.codigo)}, al guardar «${error.clave}», hace ${duracion(error.hace_s)}`;
}
