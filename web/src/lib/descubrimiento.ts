// Descubrimiento de estaciones por mDNS/DNS-SD (`_setops._tcp`) desde el servidor.
// Cada servicio encontrado se confirma con `GET /api/info` antes de guardarlo.

import { Bonjour, type Service } from "bonjour-service";
import { darDeAltaPorDireccion } from "./estaciones";
import { estaIgnorada } from "./estaciones-ignoradas";

export const TIPO_SERVICIO = "setops";

/** En un servidor el mDNS no suele cruzar de red: con SETOPS_MDNS=no no se intenta. */
export function mdnsDesactivado(): boolean {
  return process.env.SETOPS_MDNS === "no";
}

export interface ServicioEncontrado {
  nombre: string;
  mac: string | null;
  direccion: string;
}

export interface ResultadoDescubrimiento {
  nombre: string;
  direccion: string;
  ok: boolean;
  nueva?: boolean;
  error?: string;
}

/** `ip` o `ip:puerto` (sin `:80`) a partir de un servicio anunciado. Prefiere IPv4. */
export function direccionDeServicio(s: Pick<Service, "addresses" | "referer" | "port" | "host">): string | null {
  const ipv4 = (s.addresses ?? []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a));
  const host = ipv4 ?? (s.referer?.family === "IPv4" ? s.referer.address : null);
  if (!host) return null;
  return s.port && s.port !== 80 ? `${host}:${s.port}` : host;
}

function aServicio(s: Service): ServicioEncontrado | null {
  const direccion = direccionDeServicio(s);
  if (!direccion) return null;
  const txt = (s.txt ?? {}) as Record<string, unknown>;
  return {
    nombre: typeof txt.nombre === "string" ? txt.nombre : s.name,
    mac: typeof txt.mac === "string" ? txt.mac : null,
    direccion,
  };
}

function crearBonjour(alFallar: (e: Error) => void): Bonjour {
  const bonjour = new Bonjour({}, alFallar);
  // multicast-dns emite 'error' (puerto 5353 ocupado, sin permisos) y, sin oyente,
  // tumbaría el proceso. bonjour-service no lo expone, así que se engancha aquí.
  const mdns = (bonjour as unknown as { server?: { mdns?: NodeJS.EventEmitter } }).server?.mdns;
  mdns?.on("error", alFallar);
  mdns?.on("warning", () => {});
  return bonjour;
}

async function confirmarYGuardar(s: ServicioEncontrado): Promise<ResultadoDescubrimiento> {
  try {
    const { estacion, nueva } = await darDeAltaPorDireccion(s.direccion, "mdns");
    return { nombre: estacion.nombre, direccion: estacion.direccion, ok: true, nueva };
  } catch (e) {
    return { nombre: s.nombre, direccion: s.direccion, ok: false, error: (e as Error).message };
  }
}

/** Escucha la red durante `duracionMs`, confirma lo encontrado y lo guarda. */
export async function buscarEnLaRed(duracionMs = 3000): Promise<ResultadoDescubrimiento[]> {
  if (mdnsDesactivado()) {
    throw new Error("El descubrimiento por mDNS está desactivado (SETOPS_MDNS=no): da de alta la estación por su IP.");
  }
  const encontrados = new Map<string, ServicioEncontrado>();
  let fallo: Error | null = null;
  const bonjour = crearBonjour((e) => {
    fallo = e;
  });
  try {
    const browser = bonjour.find({ type: TIPO_SERVICIO, protocol: "tcp" }, (s) => {
      const servicio = aServicio(s);
      if (servicio) encontrados.set(servicio.mac ?? servicio.direccion, servicio);
    });
    await new Promise((r) => setTimeout(r, duracionMs));
    browser.stop();
  } finally {
    bonjour.destroy();
  }
  if (fallo && encontrados.size === 0) {
    throw new Error(`No se puede escuchar mDNS en este equipo: ${(fallo as Error).message}`);
  }
  return Promise.all([...encontrados.values()].map(confirmarYGuardar));
}

const global_ = globalThis as unknown as { __setopsDescubrimiento?: Bonjour };

/**
 * Deja un navegador mDNS escuchando mientras corre el servidor: cada estación que se
 * anuncie se da de alta sola (o se le actualiza la IP). Se desactiva con SETOPS_MDNS=no.
 */
export function iniciarDescubrimientoContinuo(): void {
  if (mdnsDesactivado() || global_.__setopsDescubrimiento) return;
  const bonjour = crearBonjour((e) => {
    console.warn(`[setops] mDNS no disponible, el descubrimiento automático queda parado: ${e.message}`);
  });
  global_.__setopsDescubrimiento = bonjour;
  const browser = bonjour.find({ type: TIPO_SERVICIO, protocol: "tcp" });
  const alAparecer = (s: Service) => {
    const servicio = aServicio(s);
    if (!servicio) return;
    // Se quitó al restablecer la instalación: solo vuelve si la persona la da de alta.
    if (servicio.mac && estaIgnorada(servicio.mac)) return;
    void confirmarYGuardar(servicio).then((r) => {
      if (r.ok && r.nueva) console.log(`[setops] Estación descubierta: ${r.nombre} en ${r.direccion}`);
      else if (!r.ok) console.warn(`[setops] ${servicio.nombre} se anuncia pero no responde: ${r.error}`);
    });
  };
  browser.on("up", alAparecer);
  browser.on("srv-update", alAparecer);
  // Vuelve a preguntar de vez en cuando por si una estación cambió de IP.
  setInterval(() => browser.update(), 60_000).unref();
}
