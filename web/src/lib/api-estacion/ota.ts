// Envío de un firmware a la estación: `POST /api/ota` (docs/api.md). Solo desde el
// servidor de la web: la estación recibe, nunca descarga.
//
// Va con `node:http` y no con `fetch` porque hace falta `Expect: 100-continue`: si la
// estación rechaza la petición por las cabeceras (contraseña, tamaño…) contesta sin leer
// el cuerpo y cierra; con la espera, el cliente recibe limpio el error y no manda nada.

import { CLAVE_VALIDA } from "./clave";
import { createHash } from "node:crypto";
import http from "node:http";
import { ErrorEstacion } from "./cliente";
import { urlBase } from "./direccion";
import type { RespuestaOta } from "./tipos";

/** Tamaño de la partición de aplicación libre (`min_spiffs.csv`): el firmware no puede pasar de aquí. */
export const TAMANO_MAXIMO_FIRMWARE = 1_966_080;
/** Primer byte de una imagen de aplicación de ESP32 (`ESP_IMAGE_HEADER_MAGIC`). */
export const BYTE_MAGICO_ESP32 = 0xe9;
/** Contraseña de actualización: de 8 a 64 caracteres ASCII imprimibles sin espacios (la regla, en clave.ts). */
export const CLAVE_OTA_VALIDA = CLAVE_VALIDA;

export function md5Hex(datos: Uint8Array): string {
  return createHash("md5").update(datos).digest("hex");
}

export interface OpcionesEnvioOta {
  /** Tope total de la subida, en ms. La estación corta a los 3 minutos; por defecto 200 s. */
  timeoutMs?: number;
  /**
   * Cuánto esperar una respuesta antes de mandar el cuerpo. El firmware no contesta
   * `100 Continue`: si en este rato no ha rechazado las cabeceras, se manda. Por defecto 1,5 s.
   */
  esperaCuerpoMs?: number;
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Sube `firmware` a la estación con la contraseña `clave`. Resuelve con la respuesta
 * `200` (la estación se reinicia `reinicio_s` después) o falla con `ErrorEstacion`: el
 * código de la API (`no_autorizado`, `firmware_invalido`, `ocupado`…) o `sin_conexion`,
 * `tiempo_agotado` o `respuesta_invalida`. Si falla, la estación sigue con su firmware.
 * La contraseña solo viaja en la cabecera: no aparece en ningún mensaje de error.
 */
export function enviarFirmware(
  direccion: string,
  firmware: Uint8Array,
  clave: string,
  opciones: OpcionesEnvioOta = {},
): Promise<RespuestaOta> {
  const timeoutMs = opciones.timeoutMs ?? 200_000;
  const esperaCuerpoMs = opciones.esperaCuerpoMs ?? 1_500;
  const md5 = md5Hex(firmware);

  return new Promise<RespuestaOta>((resolver, rechazar) => {
    let terminado = false;
    let cuerpoEnviado = false;
    let temporizadorCuerpo: NodeJS.Timeout | null = null;

    const acabar = (error: ErrorEstacion | null, respuesta?: RespuestaOta) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizadorTotal);
      if (temporizadorCuerpo) clearTimeout(temporizadorCuerpo);
      if (error) rechazar(error);
      else resolver(respuesta!);
    };

    const peticion = http.request(`${urlBase(direccion)}/api/ota`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${clave}`,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(firmware.byteLength),
        "X-MD5": md5,
        Expect: "100-continue",
      },
    });

    const temporizadorTotal = setTimeout(() => {
      peticion.destroy();
      acabar(
        new ErrorEstacion(
          "tiempo_agotado",
          `${direccion} no ha terminado de recibir el firmware en ${Math.round(timeoutMs / 1000)} s`,
        ),
      );
    }, timeoutMs);

    const mandarCuerpo = () => {
      if (cuerpoEnviado || terminado) return;
      cuerpoEnviado = true;
      if (temporizadorCuerpo) clearTimeout(temporizadorCuerpo);
      peticion.end(Buffer.from(firmware.buffer, firmware.byteOffset, firmware.byteLength));
    };
    peticion.on("continue", mandarCuerpo);
    temporizadorCuerpo = setTimeout(mandarCuerpo, esperaCuerpoMs);

    peticion.on("response", (respuesta) => {
      // Si contesta antes de recibir el cuerpo es un rechazo: no se manda nada.
      if (temporizadorCuerpo) clearTimeout(temporizadorCuerpo);
      const trozos: Buffer[] = [];
      respuesta.on("data", (t: Buffer) => trozos.push(t));
      respuesta.on("error", () => {});
      respuesta.on("end", () => {
        const estado = respuesta.statusCode ?? 0;
        let datos: unknown = null;
        const texto = Buffer.concat(trozos).toString("utf8");
        try {
          datos = texto ? JSON.parse(texto) : null;
        } catch {
          // se trata abajo como respuesta inválida
        }
        if (!cuerpoEnviado) peticion.destroy();
        if (estado === 200) {
          if (
            esObjeto(datos) &&
            datos.ok === true &&
            typeof datos.bytes === "number" &&
            typeof datos.md5 === "string" &&
            typeof datos.reinicio_s === "number"
          ) {
            return acabar(null, { ok: true, bytes: datos.bytes, md5: datos.md5, reinicio_s: datos.reinicio_s });
          }
          return acabar(
            new ErrorEstacion("respuesta_invalida", "La respuesta de /api/ota no tiene la forma esperada", estado),
          );
        }
        if (esObjeto(datos) && esObjeto(datos.error) && typeof datos.error.codigo === "string") {
          const e = datos.error;
          return acabar(
            new ErrorEstacion(
              e.codigo as string,
              typeof e.mensaje === "string" ? e.mensaje : `HTTP ${estado}`,
              estado,
              Array.isArray(e.detalles) ? e.detalles : [],
            ),
          );
        }
        acabar(new ErrorEstacion("respuesta_invalida", `HTTP ${estado} sin cuerpo de error`, estado));
      });
    });

    peticion.on("error", () => {
      acabar(
        new ErrorEstacion(
          "sin_conexion",
          cuerpoEnviado
            ? `Se ha cortado la conexión con ${direccion} durante la subida`
            : `No se puede conectar con ${direccion}`,
        ),
      );
    });
  });
}
