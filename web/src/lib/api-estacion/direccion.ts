// Normaliza la dirección con la que se da de alta una estación: una IP, un nombre
// (normalmente `setops-<nombre>.local`) y, opcionalmente, un puerto. El firmware
// escucha en el 80; el simulador, en otros puertos, por eso se admite `host:puerto`.

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export class DireccionInvalida extends Error {}

/**
 * Devuelve `host` o `host:puerto` (sin `:80`), en minúsculas y sin esquema ni ruta.
 * Lanza `DireccionInvalida` si no es una IPv4 ni un nombre de host válidos.
 */
export function normalizarDireccion(entrada: string): string {
  let texto = entrada.trim().toLowerCase();
  if (!texto) throw new DireccionInvalida("Escribe una IP o un nombre como setops-caja1.local");
  texto = texto.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  let host = texto;
  let puerto: number | null = null;
  const m = /^(.*):(\d+)$/.exec(texto);
  if (m) {
    host = m[1];
    puerto = Number(m[2]);
    if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
      throw new DireccionInvalida(`Puerto no válido: ${m[2]}`);
    }
  }
  const pareceIp = /^[\d.]+$/.test(host);
  if (pareceIp ? !IPV4.test(host) : !HOSTNAME.test(host)) {
    throw new DireccionInvalida(`«${entrada.trim()}» no es una IP ni un nombre de host válido`);
  }
  return puerto === null || puerto === 80 ? host : `${host}:${puerto}`;
}

export function urlBase(direccion: string): string {
  return `http://${direccion}`;
}

/** Nombre de estación válido según docs/api.md: 1–24 de `[a-z0-9-]`, sin guion en los extremos. */
export function esNombreValido(nombre: string): boolean {
  return /^[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?$/.test(nombre);
}

/** MAC en el formato del contrato: mayúsculas separadas por `:`. */
export function normalizarMac(mac: string): string | null {
  const limpia = mac.trim().toUpperCase().replace(/-/g, ":");
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(limpia) ? limpia : null;
}
