// Contraseña opcional de acceso a la web (README.md, «Contraseña de acceso»). Sin
// usuarios: si `SETOPS_CLAVE` está definida, todo pide una sesión salvo `GET /api/salud`, la
// página de entrada, el manifiesto y los iconos; sin ella, la web sigue abierta como siempre.
//
// La sesión es una cookie firmada con HMAC-SHA256 que lleva su caducidad:
// `<caduca en segundos Unix>.<firma en base64url>`. La clave de la firma se deriva de
// `SETOPS_CLAVE`, así que cambiar la contraseña cierra todas las sesiones abiertas. La
// contraseña no se guarda en ningún sitio: ni en la base de datos, ni en la cookie, ni en
// el registro.
//
// Este módulo no depende de Next: lo usan el proxy (`src/proxy.ts`), las acciones de
// servidor (`sesion-servidor.ts`) y los tests.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { modoDemo } from "./demo";

export const COOKIE_SESION = "setops_sesion";
export const DURACION_SESION_S = 30 * 24 * 3600;
export const RUTA_ENTRAR = "/entrar";

/**
 * Rutas que no piden sesión aunque haya contraseña. El manifiesto y los iconos
 * (src/app/manifest.ts, src/lib/icono.ts) los pide el navegador sin cookie al añadir la web
 * a la pantalla de inicio, y no dicen nada de las estaciones.
 */
const RUTAS_LIBRES = new Set([
  RUTA_ENTRAR,
  "/api/salud",
  "/manifest.webmanifest",
  "/icon.svg",
  "/apple-icon.png",
  "/icono-192.png",
  "/icono-512.png",
  "/icono-mascara-192.png",
  "/icono-mascara-512.png",
  // El service worker y la página sin conexión (src/lib/aplicacion.ts): el navegador los pide
  // por su cuenta y la página no dice nada de las estaciones.
  "/sw.js",
  "/sin-conexion",
]);

/**
 * La contraseña configurada, o `null` si la web va sin contraseña (variable ausente o vacía).
 * En modo demo (src/lib/demo.ts) siempre `null`: se entra sin contraseña aunque esté puesta.
 */
export function claveConfigurada(entorno: Record<string, string | undefined> = process.env): string | null {
  if (modoDemo(entorno)) return null;
  const clave = entorno.SETOPS_CLAVE;
  return clave && clave.length > 0 ? clave : null;
}

function claveDeFirma(clave: string): Buffer {
  return createHmac("sha256", "setops-sesion-v1").update(clave, "utf8").digest();
}

function firmar(clave: string, caduca: number): string {
  return createHmac("sha256", claveDeFirma(clave)).update(`sesion.${caduca}`).digest("base64url");
}

function igualesEnTiempoConstante(a: string, b: string): boolean {
  // Se comparan los resúmenes para que la longitud tampoco se filtre.
  const ra = createHash("sha256").update(a, "utf8").digest();
  const rb = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(ra, rb);
}

/** ¿Es la contraseña correcta? Compara en tiempo constante. */
export function claveCorrecta(intento: string, clave: string): boolean {
  return igualesEnTiempoConstante(intento, clave);
}

/** Valor de una cookie de sesión nueva, que caduca a los 30 días de `ahora` (segundos Unix). */
export function crearValorSesion(clave: string, ahora = Math.floor(Date.now() / 1000)): string {
  const caduca = ahora + DURACION_SESION_S;
  return `${caduca}.${firmar(clave, caduca)}`;
}

/** ¿Vale esta cookie? Tiene que estar bien firmada con la contraseña actual y no haber caducado. */
export function sesionValida(
  valor: string | undefined | null,
  clave: string,
  ahora = Math.floor(Date.now() / 1000),
): boolean {
  if (!valor) return false;
  const partes = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(valor);
  if (!partes) return false;
  const caduca = Number(partes[1]);
  // La firma se comprueba siempre, también si ha caducado, para no dar pistas por el tiempo.
  const firmaBuena = igualesEnTiempoConstante(partes[2], firmar(clave, caduca));
  return firmaBuena && caduca > ahora && caduca <= ahora + DURACION_SESION_S;
}

/** Opciones de la cookie de sesión. `Secure` solo si la web se sirve por HTTPS. */
export function opcionesCookie(https: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: https,
    path: "/",
    maxAge: DURACION_SESION_S,
  };
}

/**
 * Las letras de la web (public/fuentes/<familia>/<archivo>.woff2): las pide también la
 * página de entrar, antes de tener sesión, y no dicen nada de las estaciones.
 */
const RUTA_FUENTE = /^\/fuentes\/[a-z0-9-]+\/[a-z0-9-]+\.woff2$/;

/** ¿Hay que pedir sesión para esta ruta? */
export function rutaLibre(ruta: string): boolean {
  return RUTAS_LIBRES.has(ruta) || RUTA_FUENTE.test(ruta);
}

/**
 * Las peticiones que no son una página que se abre en el navegador (la API, la exportación
 * CSV, el archivo JSON de una receta, de los perfiles o de las especies, las fotos del diario, las de las cámaras y sus vídeos, las acciones de servidor, que van por POST) reciben un 401 en
 * vez de la redirección a la página de entrada.
 */
export function respondeCon401(ruta: string, metodo: string): boolean {
  return (
    ruta.startsWith("/api/") ||
    ruta.endsWith(".csv") ||
    /^\/recetas\/[^/]+\/receta\.json$/.test(ruta) ||
    ruta === "/perfiles/perfiles.json" ||
    ruta === "/especies/especies.json" ||
    ruta === "/especies/especie.json" ||
    ruta.startsWith("/cultivos/fotos/") ||
    ruta.startsWith("/cultivos/capturas/") ||
    ruta.startsWith("/cultivos/timelapses/") ||
    /^\/estaciones\/[^/]+\/camara$/.test(ruta) ||
    (metodo !== "GET" && metodo !== "HEAD")
  );
}

/** Destino tras entrar: solo rutas de esta misma web (nada de `//otro-sitio` ni URLs absolutas). */
export function destinoSeguro(desde: string | null | undefined): string {
  if (!desde || !desde.startsWith("/") || desde.startsWith("//") || desde.startsWith("/\\")) return "/";
  if (desde === RUTA_ENTRAR || desde.startsWith(`${RUTA_ENTRAR}?`)) return "/";
  return desde;
}

// --- Límite de intentos -------------------------------------------------------------

export const INTENTOS_POR_IP = 5;
export const INTENTOS_EN_TOTAL = 50;
export const VENTANA_INTENTOS_S = 15 * 60;

interface Contador {
  fallos: number;
  desde: number;
}

/**
 * Fallos de contraseña por IP, en memoria (se olvidan al reiniciar). Con 5 fallos seguidos
 * en 15 minutos, esa IP no puede volver a probar hasta que pase la ventana. Además hay un
 * tope de 50 fallos en total en la ventana, por si alguien cambia la cabecera
 * `X-Forwarded-For` para parecer muchas IP: entonces nadie puede probar hasta que pase.
 */
export class LimiteIntentos {
  private porIp = new Map<string, Contador>();
  private total: Contador = { fallos: 0, desde: 0 };

  constructor(
    private readonly maxPorIp = INTENTOS_POR_IP,
    private readonly maxTotal = INTENTOS_EN_TOTAL,
    private readonly ventana = VENTANA_INTENTOS_S,
  ) {}

  private vigente(c: Contador | undefined, ahora: number): Contador | undefined {
    return c && ahora - c.desde < this.ventana ? c : undefined;
  }

  /** Segundos que faltan para que esta IP pueda volver a probar, o 0 si puede ya. */
  espera(ip: string, ahora = Math.floor(Date.now() / 1000)): number {
    const propio = this.vigente(this.porIp.get(ip), ahora);
    const total = this.vigente(this.total, ahora);
    let espera = 0;
    if (propio && propio.fallos >= this.maxPorIp) espera = propio.desde + this.ventana - ahora;
    if (total && total.fallos >= this.maxTotal) espera = Math.max(espera, total.desde + this.ventana - ahora);
    return espera;
  }

  fallo(ip: string, ahora = Math.floor(Date.now() / 1000)): void {
    const propio = this.vigente(this.porIp.get(ip), ahora) ?? { fallos: 0, desde: ahora };
    propio.fallos++;
    this.porIp.set(ip, propio);
    if (!this.vigente(this.total, ahora)) this.total = { fallos: 0, desde: ahora };
    this.total.fallos++;
    // Que el mapa no crezca sin fin con IP que ya no cuentan.
    if (this.porIp.size > 1000) {
      for (const [k, c] of this.porIp) if (!this.vigente(c, ahora)) this.porIp.delete(k);
    }
  }

  acierto(ip: string): void {
    this.porIp.delete(ip);
  }
}

const global_ = globalThis as typeof globalThis & { __setopsLimiteIntentos?: LimiteIntentos };

/** El límite compartido por todo el proceso. */
export function limiteIntentos(): LimiteIntentos {
  return (global_.__setopsLimiteIntentos ??= new LimiteIntentos());
}

/** La IP del cliente según las cabeceras que pone Next (o el proxy inverso de delante). */
export function ipDe(cabeceras: { get(nombre: string): string | null }): string {
  const reenviada = cabeceras.get("x-forwarded-for");
  if (reenviada) {
    const primera = reenviada.split(",")[0]?.trim();
    if (primera) return primera;
  }
  return cabeceras.get("x-real-ip")?.trim() || "desconocida";
}
