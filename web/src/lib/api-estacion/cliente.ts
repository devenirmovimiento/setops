// Cliente tipado de la API HTTP de la estación (docs/api.md).
// Solo se usa desde el servidor: la estación no envía cabeceras CORS.

import { normalizarMac, urlBase } from "./direccion";
import {
  VERSION_API,
  type Consignas,
  type ConsignasParciales,
  type CuerpoError,
  type DetalleError,
  type EstadoEstacion,
  type InfoEstacion,
} from "./tipos";

/**
 * Error al hablar con una estación. `codigo` es el de la API (`consigna_invalida`,
 * `ocupado`…) o uno de la web: `sin_conexion`, `tiempo_agotado`,
 * `respuesta_invalida`, `api_incompatible`.
 */
export class ErrorEstacion extends Error {
  constructor(
    public readonly codigo: string,
    mensaje: string,
    public readonly estadoHttp: number | null = null,
    public readonly detalles: DetalleError[] = [],
  ) {
    super(mensaje);
    this.name = "ErrorEstacion";
  }
}

export interface OpcionesCliente {
  /** Milisegundos antes de abandonar una petición. Por defecto 4000. */
  timeoutMs?: number;
  /** Para tests. */
  fetch?: typeof fetch;
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function esCuerpoError(v: unknown): v is CuerpoError {
  return esObjeto(v) && esObjeto(v.error) && typeof v.error.codigo === "string";
}

function comprobarInfo(v: unknown): InfoEstacion {
  if (
    !esObjeto(v) ||
    typeof v.nombre !== "string" ||
    typeof v.mac !== "string" ||
    typeof v.version !== "string" ||
    typeof v.api !== "number"
  ) {
    throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/info no tiene la forma esperada");
  }
  const mac = normalizarMac(v.mac);
  if (!mac) throw new ErrorEstacion("respuesta_invalida", `MAC no válida en /api/info: ${v.mac}`);
  return {
    nombre: v.nombre,
    mac,
    version: v.version,
    api: v.api,
    hardware: typeof v.hardware === "string" ? v.hardware : "",
    auth: typeof v.auth === "string" ? v.auth : "ninguna",
    // Los firmwares anteriores no la mandan: sin ella no se ofrece nada opcional.
    capacidades: Array.isArray(v.capacidades)
      ? v.capacidades.filter((c): c is string => typeof c === "string")
      : [],
  };
}

function comprobarEstado(v: unknown): EstadoEstacion {
  if (
    !esObjeto(v) ||
    typeof v.uptime_s !== "number" ||
    !esObjeto(v.sensores) ||
    !esObjeto(v.control) ||
    !esObjeto(v.actuadores) ||
    !Array.isArray(v.fallos)
  ) {
    throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/estado no tiene la forma esperada");
  }
  return v as unknown as EstadoEstacion;
}

function comprobarConsignas(v: unknown): Consignas {
  const grupos = ["humedad", "co2", "temperatura", "renovacion", "tiempos_maximos"];
  if (!esObjeto(v) || !grupos.every((g) => esObjeto(v[g]))) {
    throw new ErrorEstacion("respuesta_invalida", "La respuesta de /api/consignas no tiene la forma esperada");
  }
  return v as unknown as Consignas;
}

export class ClienteEstacion {
  private readonly base: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    public readonly direccion: string,
    opciones: OpcionesCliente = {},
  ) {
    this.base = urlBase(direccion);
    this.timeoutMs = opciones.timeoutMs ?? 4000;
    this.fetchImpl = opciones.fetch ?? fetch;
  }

  private async peticion(metodo: "GET" | "PUT", ruta: string, cuerpo?: unknown): Promise<unknown> {
    let respuesta: Response;
    try {
      respuesta = await this.fetchImpl(`${this.base}${ruta}`, {
        method: metodo,
        headers:
          cuerpo === undefined
            ? { Accept: "application/json" }
            : { Accept: "application/json", "Content-Type": "application/json" },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });
    } catch (e) {
      const nombre = (e as Error)?.name;
      if (nombre === "TimeoutError" || nombre === "AbortError") {
        throw new ErrorEstacion("tiempo_agotado", `${this.direccion} no ha respondido en ${this.timeoutMs / 1000} s`);
      }
      throw new ErrorEstacion("sin_conexion", `No se puede conectar con ${this.direccion}`);
    }

    let datos: unknown = null;
    const texto = await respuesta.text();
    if (texto) {
      try {
        datos = JSON.parse(texto);
      } catch {
        throw new ErrorEstacion(
          "respuesta_invalida",
          `${this.direccion} no ha respondido con JSON (¿es una estación setops?)`,
          respuesta.status,
        );
      }
    }

    if (!respuesta.ok) {
      if (esCuerpoError(datos)) {
        throw new ErrorEstacion(
          datos.error.codigo,
          datos.error.mensaje,
          respuesta.status,
          Array.isArray(datos.error.detalles) ? datos.error.detalles : [],
        );
      }
      throw new ErrorEstacion("respuesta_invalida", `HTTP ${respuesta.status} sin cuerpo de error`, respuesta.status);
    }
    return datos;
  }

  /** `GET /api/info`. Comprueba además que la versión del contrato es la que entendemos. */
  async info(): Promise<InfoEstacion> {
    const info = comprobarInfo(await this.peticion("GET", "/api/info"));
    if (info.api !== VERSION_API) {
      throw new ErrorEstacion(
        "api_incompatible",
        `La estación usa la versión ${info.api} de la API y esta web entiende la ${VERSION_API}`,
      );
    }
    return info;
  }

  /** `GET /api/estado`. */
  async estado(): Promise<EstadoEstacion> {
    return comprobarEstado(await this.peticion("GET", "/api/estado"));
  }

  /** `GET /api/consignas`. */
  async consignas(): Promise<Consignas> {
    return comprobarConsignas(await this.peticion("GET", "/api/consignas"));
  }

  /** `PUT /api/consignas`. Devuelve las consignas completas que quedan en uso. */
  async cambiarConsignas(cambio: ConsignasParciales): Promise<Consignas> {
    return comprobarConsignas(await this.peticion("PUT", "/api/consignas", cambio));
  }
}
