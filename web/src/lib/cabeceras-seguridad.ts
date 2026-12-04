// Cabeceras de seguridad de todas las respuestas de la web (next.config.ts, `headers()`).
// La web se sirve por HTTP en una red privada: no lleva Strict-Transport-Security.

export interface Cabecera {
  key: string;
  value: string;
}

/**
 * Política de contenido. Next mete scripts y estilos en línea (la carga de los componentes
 * de servidor y los estilos de React), así que necesita 'unsafe-inline'. En `next dev`
 * hace falta además 'unsafe-eval' (el JavaScript de desarrollo) y WebSocket para la recarga
 * en caliente; en producción la política es la estricta.
 */
export function politicaContenido(desarrollo: boolean): string {
  const directivas = [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    desarrollo ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
    desarrollo ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
  ];
  return directivas.join("; ");
}

export function cabecerasSeguridad(desarrollo: boolean): Cabecera[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: politicaContenido(desarrollo) },
  ];
}
