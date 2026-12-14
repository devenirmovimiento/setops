// Cabeceras de seguridad de todas las respuestas de la web (next.config.ts, `headers()`).
// La web se sirve por HTTP en una red privada: no lleva Strict-Transport-Security.
//
// Marcos: la web no se deja meter en ningún marco (`frame-ancestors 'none'` y
// `X-Frame-Options: DENY`), salvo la imagen de la app de Home Assistant, que va dentro del
// panel de Home Assistant (ingress) y admite solo los marcos de su misma dirección
// (`frame-ancestors 'self'` y `SAMEORIGIN`). Se decide al compilar (`SETOPS_HOME_ASSISTANT`
// en next.config.ts): cualquier otra imagen sigue prohibiéndolos.

export interface OpcionesCabeceras {
  /** Admitir marcos de la misma dirección (la app de Home Assistant). */
  enMarco?: boolean;
}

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
export function politicaContenido(desarrollo: boolean, { enMarco = false }: OpcionesCabeceras = {}): string {
  const directivas = [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    desarrollo ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
    desarrollo ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
    enMarco ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
  ];
  return directivas.join("; ");
}

export function cabecerasSeguridad(desarrollo: boolean, opciones: OpcionesCabeceras = {}): Cabecera[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "X-Frame-Options", value: opciones.enMarco ? "SAMEORIGIN" : "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: politicaContenido(desarrollo, opciones) },
  ];
}
