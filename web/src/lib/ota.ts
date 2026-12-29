// Actualizar el firmware de una estación desde el panel: comprobar el archivo y la
// estación, subirlo con `POST /api/ota` desde el servidor de la web, esperar a que la
// estación vuelva, comprobar la versión con `/api/info` y anotarlo en los eventos.
//
// La contraseña de actualización la escribe la persona en cada envío: solo viaja en la
// cabecera `Authorization` hacia la estación. No se guarda, no se anota en los eventos ni
// sale en ningún mensaje.

import type { DatabaseSync } from "node:sqlite";
import { ClienteEstacion, ErrorEstacion } from "./api-estacion/cliente";
import {
  BYTE_MAGICO_ESP32,
  CLAVE_OTA_VALIDA,
  TAMANO_MAXIMO_FIRMWARE,
  enviarFirmware,
  md5Hex,
  type OpcionesEnvioOta,
} from "./api-estacion/ota";
import { CAPACIDADES, VERSION_API, type InfoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { TEXTO_SOLO_LECTURA, modoDemo } from "./demo";
import { actualizarIdentidad, buscarEstacion, tieneCapacidad, type Estacion } from "./estaciones";
import { anotarEvento, type NuevoEvento } from "./eventos";
import { consejoDe, entreParentesis, eventoNoArranca, motivoDeLaVuelta, versionDelArchivo } from "./firmware-fallido";
import type { Recolector } from "./recolector";
import { compararVersiones } from "./versiones";

export { TAMANO_MAXIMO_FIRMWARE };

export interface ArchivoFirmware {
  nombre: string;
  bytes: Uint8Array;
}

export interface ResultadoActualizacion {
  ok: boolean;
  mensaje: string;
  /** Si se ha llegado a mandar el firmware a la estación. */
  enviado: boolean;
  versionAnterior?: string;
  versionNueva?: string;
  /** La caja recibió el firmware, no arrancó bien con él y ha vuelto al anterior. */
  noArranca?: boolean;
}

export interface OpcionesActualizacion extends OpcionesEnvioOta {
  db?: DatabaseSync;
  /** Recolector que se pausa durante la subida. `null`: ninguno (tests). */
  recolector?: Recolector | null;
  /** Timeout de cada petición de comprobación (`/api/info`, `/api/estado`). Por defecto 3 s. */
  timeoutPeticionMs?: number;
  /** Cuánto esperar a que la estación vuelva tras aceptar el firmware. Por defecto 2 min. */
  esperaVueltaMs?: number;
  /** Cada cuánto preguntarle mientras tanto. Por defecto 2 s. */
  intervaloVueltaMs?: number;
  /**
   * Se manda la misma versión que ya lleva, a propósito, para que quede también en la otra
   * partición de aplicación (preparar una caja para entregarla, src/lib/entrega.ts): si vuelve
   * con la misma versión pero en la otra partición, ha salido bien.
   */
  reinstalar?: boolean;
  /** Para tests: reloj en ms y espera. */
  ahora?: () => number;
  dormir?: (ms: number) => Promise<void>;
}

/** Mensaje si el archivo no puede ser un firmware de la estación, o `null` si lo parece. */
export function comprobarArchivoFirmware(archivo: ArchivoFirmware): string | null {
  if (archivo.bytes.byteLength === 0) return "Elige el archivo .bin del firmware.";
  if (archivo.bytes.byteLength > TAMANO_MAXIMO_FIRMWARE) {
    return `El archivo ocupa ${archivo.bytes.byteLength.toLocaleString("es-ES")} bytes y en la estación caben como mucho ${TAMANO_MAXIMO_FIRMWARE.toLocaleString("es-ES")}. No se ha enviado nada.`;
  }
  // 24 bytes de cabecera de imagen y al menos un segmento: menos no es un firmware.
  if (archivo.bytes.byteLength < 32 || archivo.bytes[0] !== BYTE_MAGICO_ESP32) {
    return "El archivo no parece un firmware de ESP32 (no empieza por el byte 0xE9). Usa setops-firmware-X.Y.Z.bin o .pio/build/esp32dev/firmware.bin, no el firmware-completo.bin. No se ha enviado nada.";
  }
  return null;
}

/** Mensaje si la contraseña no puede ser válida, o `null`. */
export function comprobarClaveOta(clave: string): string | null {
  if (!clave) return "Escribe la contraseña de actualización de la estación.";
  if (!CLAVE_OTA_VALIDA.test(clave)) {
    return "La contraseña de actualización tiene de 8 a 64 caracteres, sin espacios ni tildes. No se ha enviado nada.";
  }
  return null;
}

const SIN_CAPACIDAD =
  "su firmware no admite la actualización por WiFi (es anterior al 0.3.0): hay que flashearla una vez por USB (firmware/README.md)";

/** Por qué no se puede actualizar esa estación por WiFi según su `/api/info`, o `null`. */
export function motivoSinOta(info: Pick<InfoEstacion, "capacidades" | "ota" | "api">): string | null {
  if (info.api > VERSION_API) {
    return `la estación usa la versión ${info.api} de la API y esta web solo entiende hasta la ${VERSION_API}: actualiza la web`;
  }
  if (!info.capacidades.includes(CAPACIDADES.ota) || !info.ota) {
    return SIN_CAPACIDAD;
  }
  if (!info.ota.habilitado) {
    return "no tiene contraseña de actualización: ponla en su portal de configuración (botón BOOT 3 s)";
  }
  if (!info.ota.confirmado) {
    return "acaba de recibir un firmware y aún lo está probando (60 s): espera un minuto y vuelve a intentarlo";
  }
  return null;
}

const MENSAJES_ERROR: Record<string, string> = {
  no_autorizado: "La contraseña de actualización no es correcta.",
  ota_desactivado: "La estación no tiene contraseña de actualización: ponla en su portal de configuración.",
  cuerpo_demasiado_grande: "El firmware no cabe en la estación.",
  firmware_invalido: "La estación dice que el archivo no es un firmware válido para ella (o ha llegado dañado).",
  ocupado: "La estación está ocupada: aún prueba un firmware recién instalado o ya se está reiniciando.",
  cabecera_invalida: "La estación ha rechazado la petición.",
  tipo_no_soportado: "La estación ha rechazado la petición.",
  error_interno: "La estación no ha podido escribir el firmware en su memoria.",
};

const enCurso = new Set<number>();

const dormirReal = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/**
 * Actualiza el firmware de `estacion`. Nunca lanza: devuelve el resultado con un mensaje
 * para la persona. Antes de mandar nada comprueba la contraseña, el archivo y lo que dice
 * la estación en ese momento (`/api/info`).
 */
export async function actualizarFirmware(
  estacion: Estacion,
  archivo: ArchivoFirmware,
  clave: string,
  opciones: OpcionesActualizacion = {},
): Promise<ResultadoActualizacion> {
  const noEnviado = (mensaje: string): ResultadoActualizacion => ({ ok: false, mensaje, enviado: false });
  // En la demo no se manda firmware a nadie (tampoco a las estaciones simuladas).
  if (modoDemo()) return noEnviado(TEXTO_SOLO_LECTURA);

  const malArchivo = comprobarArchivoFirmware(archivo);
  if (malArchivo) return noEnviado(malArchivo);
  const malaClave = comprobarClaveOta(clave);
  if (malaClave) return noEnviado(malaClave);
  // Con capacidades leídas y sin `ota` no hace falta preguntarle; sin leer, decide su info.
  if (estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota)) {
    return noEnviado(`No se puede actualizar «${estacion.nombre}» por WiFi: ${SIN_CAPACIDAD}. No se ha enviado nada.`);
  }
  if (enCurso.has(estacion.id)) return noEnviado("Ya se está actualizando esta estación; espera a que termine.");

  const db = opciones.db ?? dbCompartida();
  const ahora = opciones.ahora ?? Date.now;
  const dormir = opciones.dormir ?? dormirReal;
  const cliente = new ClienteEstacion(estacion.direccion, { timeoutMs: opciones.timeoutPeticionMs ?? 3_000 });
  const anotar = (evento: NuevoEvento) => {
    try {
      anotarEvento(estacion.id, evento, undefined, db);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el evento de firmware: ${(e as Error).message}`);
    }
  };

  enCurso.add(estacion.id);
  try {
    let antes: InfoEstacion;
    try {
      antes = await cliente.info();
    } catch (e) {
      return noEnviado(`No se ha podido preguntar a «${estacion.nombre}»: ${(e as Error).message}. No se ha enviado nada.`);
    }
    if (antes.mac !== estacion.mac) {
      return noEnviado(
        `En ${estacion.direccion} responde otra estación («${antes.nombre}», ${antes.mac}). No se ha enviado nada.`,
      );
    }
    const sinOta = motivoSinOta(antes);
    if (sinOta) return noEnviado(`No se puede actualizar «${estacion.nombre}» por WiFi: ${sinOta}. No se ha enviado nada.`);

    const md5 = md5Hex(archivo.bytes);
    const datosArchivo = { archivo: archivo.nombre, bytes: archivo.bytes.byteLength, md5 };

    opciones.recolector?.pausar(estacion.id);
    try {
      let respuesta;
      try {
        respuesta = await enviarFirmware(estacion.direccion, archivo.bytes, clave, opciones);
      } catch (e) {
        const error = e instanceof ErrorEstacion ? e : new ErrorEstacion("error_web", (e as Error).message);
        const explicacion = MENSAJES_ERROR[error.codigo] ?? `${error.message}.`;
        // Un rechazo por las cabeceras llega antes de mandar nada; si se corta a medias,
        // la estación descarta lo recibido. En los dos casos sigue con el de siempre.
        anotar({
          tipo: "firmware_web",
          gravedad: "aviso",
          mensaje: `Actualización de firmware desde la web sin aplicar (${archivo.nombre}). ${explicacion} Sigue con el ${antes.version}.`,
          datos: { ...datosArchivo, resultado: "rechazada", codigo: error.codigo, version: antes.version },
        });
        return {
          ok: false,
          enviado: error.codigo === "sin_conexion" || error.codigo === "tiempo_agotado",
          mensaje: `${explicacion} No se ha cambiado nada: «${estacion.nombre}» sigue con el firmware ${antes.version}.`,
          versionAnterior: antes.version,
        };
      }

      // Aceptado: la estación se reinicia en `reinicio_s` segundos. Se espera a que vuelva
      // con un `uptime_s` menor que lo que ha pasado desde ahora (se ha reiniciado).
      const aceptadoEn = ahora();
      await dormir(Math.max(0, respuesta.reinicio_s) * 1000);
      const limite = aceptadoEn + (opciones.esperaVueltaMs ?? 120_000);
      let despues: InfoEstacion | null = null;
      while (ahora() < limite) {
        try {
          const info = await cliente.info();
          if (info.mac === estacion.mac) {
            if (info.version !== antes.version) {
              despues = info;
              break;
            }
            const estado = await cliente.estado();
            if (estado.uptime_s * 1000 < ahora() - aceptadoEn) {
              despues = info;
              break;
            }
          }
        } catch {
          // Aún reiniciando.
        }
        await dormir(opciones.intervaloVueltaMs ?? 2_000);
      }

      if (!despues) {
        const minutos = Math.round((opciones.esperaVueltaMs ?? 120_000) / 60_000);
        anotar({
          tipo: "firmware_web",
          gravedad: "grave",
          mensaje: `Firmware ${archivo.nombre} enviado desde la web y aceptado, pero la estación no ha vuelto a responder en ${minutos} min`,
          datos: { ...datosArchivo, resultado: "sin_respuesta", anterior: antes.version },
        });
        return {
          ok: false,
          enviado: true,
          versionAnterior: antes.version,
          mensaje: `«${estacion.nombre}» aceptó el firmware pero no ha vuelto a responder. Si en unos minutos sigue sin aparecer, revisa la caja: si el firmware nuevo no arranca, vuelve sola al ${antes.version}.`,
        };
      }

      // La versión nueva queda ya en la tabla, sin esperar al refresco del recolector.
      if (buscarEstacion(estacion.id, db)) actualizarIdentidad(estacion.id, despues, db);
      const particionAntes = antes.ota?.particion ?? null;
      const particionDespues = despues.ota?.particion ?? null;
      if (
        opciones.reinstalar &&
        despues.version === antes.version &&
        particionAntes &&
        particionDespues &&
        particionAntes !== particionDespues
      ) {
        anotar({
          tipo: "firmware_web",
          gravedad: "info",
          mensaje: `Firmware ${despues.version} reinstalado desde la web en la otra partición (${particionAntes} → ${particionDespues}, ${archivo.nombre})`,
          datos: { ...datosArchivo, resultado: "reinstalada", anterior: antes.version, nuevo: despues.version, particion: particionDespues },
        });
        return {
          ok: true,
          enviado: true,
          versionAnterior: antes.version,
          versionNueva: despues.version,
          mensaje: `«${estacion.nombre}» ha reinstalado el firmware ${despues.version} en la otra partición (${particionDespues}): las dos llevan ya el mismo. Durante el primer minuto lo está probando.`,
        };
      }
      if (despues.version === antes.version) {
        const enviada = versionDelArchivo(archivo);
        const otraVersion = enviada !== null && compararVersiones(enviada, antes.version) !== 0;
        const motivo = await motivoDeLaVuelta(cliente, despues);
        const vuelta = { ok: false, enviado: true, versionAnterior: antes.version, versionNueva: despues.version };
        // Era otra versión, o la placa dice que se ha caído al arrancar: ha vuelto atrás.
        if (otraVersion || motivo !== null) {
          anotar(eventoNoArranca({ version: enviada, vuelveA: antes.version, motivo, archivo: archivo.nombre }, { ...datosArchivo, anterior: antes.version }));
          return {
            ...vuelta,
            noArranca: true,
            mensaje: `El firmware ${enviada ?? `de ${archivo.nombre}`} no ha arrancado bien en «${estacion.nombre}»${entreParentesis(motivo)} y la caja ha vuelto sola al ${antes.version}. La caja funciona con normalidad.${consejoDe(motivo)}`,
          };
        }
        anotar({
          tipo: "firmware_web",
          gravedad: "aviso",
          mensaje:
            enviada === null
              ? `Firmware ${archivo.nombre} enviado desde la web: la estación se ha reiniciado y sigue con el ${antes.version}`
              : `Firmware ${archivo.nombre} enviado desde la web: era la misma versión que ya tenía, la ${antes.version}`,
          datos: { ...datosArchivo, resultado: "misma_version", version: enviada, anterior: antes.version, nuevo: despues.version },
        });
        const sigue = `«${estacion.nombre}» se ha reiniciado y sigue con el firmware ${antes.version}`;
        return {
          ...vuelta,
          mensaje: opciones.reinstalar
            ? `${sigue}, pero no se ha podido comprobar que haya quedado en la otra partición.`
            : enviada === null
              ? `${sigue}: o el archivo era esa misma versión, o el firmware nuevo no ha arrancado bien y ha vuelto al anterior. La caja funciona con normalidad.`
              : `El archivo era la misma versión que la caja ya tenía: ${sigue}. Para cambiarla, elige el archivo de otra versión.`,
        };
      }
      anotar({
        tipo: "firmware_web",
        gravedad: "info",
        mensaje: `Firmware actualizado desde la web: ${antes.version} → ${despues.version} (${archivo.nombre})`,
        datos: { ...datosArchivo, resultado: "actualizada", anterior: antes.version, nuevo: despues.version, particion: particionDespues },
      });
      return {
        ok: true,
        enviado: true,
        versionAnterior: antes.version,
        versionNueva: despues.version,
        mensaje: `«${estacion.nombre}» ya funciona con el firmware ${despues.version} (antes ${antes.version}). Durante el primer minuto lo está probando: si se reinicia en ese rato, vuelve sola al ${antes.version}.`,
      };
    } finally {
      opciones.recolector?.reanudar(estacion.id);
    }
  } finally {
    enCurso.delete(estacion.id);
  }
}
