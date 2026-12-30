// Canales por los que salen las alertas (src/lib/alertas.ts), el informe semanal
// (src/lib/informes.ts), el resumen de la mañana (src/lib/resumen-tareas.ts) y los avisos
// de las reglas de la persona (src/lib/reglas.ts) y los de las copias de seguridad programadas
// (src/lib/copias-programadas.ts) y el de una parada de la web (src/lib/parada.ts). Todos son opcionales y están apagados si
// falta su variable:
//   SETOPS_NTFY_URL                               POST de texto a un tema de ntfy
//   SETOPS_WEBHOOK_URL                            POST JSON genérico
//   SETOPS_TELEGRAM_TOKEN + SETOPS_TELEGRAM_CHAT  mensaje por un bot de Telegram
// Los valores de esas variables (direcciones, credenciales) no se escriben nunca en el
// registro ni en los errores: solo el nombre de la variable y el del canal.

import { modoDemo } from "./demo";

export type TipoNotificacion = "activada" | "recordatorio" | "resuelta" | "prueba" | "informe" | "tareas" | "regla" | "copia" | "tope" | "parada";

export interface Notificacion {
  tipo: TipoNotificacion;
  gravedad: "aviso" | "grave";
  titulo: string;
  mensaje: string;
  /** Hora del aviso, ISO 8601. */
  ts: string;
  /** Solo en las de una alerta suelta: `null` en las de varias cajas (`grupo`) y en las que no son de una alerta. */
  alerta: {
    id: number;
    regla: string;
    clave: string;
    estado: "activa" | "resuelta";
    desde: string;
    activada_en: string;
    resuelta_en: string | null;
  } | null;
  /**
   * Solo cuando el mismo aviso (`activada`, `recordatorio` o `resuelta`) es de varias cajas
   * (src/lib/avisos-agrupados.ts): cuántas, la alerta de cada una y la ruta del centro de alertas.
   */
  grupo?: {
    regla: string;
    cajas: number;
    alertas: (NonNullable<Notificacion["alerta"]> & { estacion: NonNullable<Notificacion["estacion"]> })[];
    ruta: string;
  };
  /** Solo en `tipo: "tope"`: los avisos que cuenta, el tope de mensajes por hora y la ruta del centro de alertas. */
  tope?: { avisos: number; por_hora: number; ruta: string };
  estacion: { id: number; nombre: string; mac: string; direccion: string } | null;
  /** Solo en `tipo: "informe"`: la semana ISO, sus límites (ISO 8601) y la ruta de su página en la web. */
  informe?: { semana: string; desde: string; hasta: string; ruta: string };
  /** Solo en `tipo: "tareas"`: el día (`AAAA-MM-DD`), cuántas hay vencidas y para hoy, y la ruta de /tareas. */
  tareas?: { dia: string; vencidas: number; hoy: number; ruta: string };
  /**
   * Solo en `tipo: "tareas"` (el resumen de la mañana, src/lib/resumen-tareas.ts): cuántos
   * cambios de fase próximos, cajas fuera de consigna, depósitos agotados o para dos días o
   * menos, oleadas que pueden llegar o se retrasan y alertas activas cuenta.
   */
  resumen?: { fases: number; cajas_fuera: number; depositos: number; oleadas: number; alertas: number };
  /** Solo en `tipo: "regla"`: la regla que se ha disparado y la ruta de su página en la web. */
  regla?: { id: number; nombre: string; ruta: string };
  /**
   * Solo en `tipo: "copia"`: `fallida` (el primer fallo de una racha, con su motivo) o
   * `recuperada` (la primera copia buena después, con su archivo), y la ruta de /sistema.
   */
  copia?: { estado: "fallida" | "recuperada"; error: string | null; archivo: string | null; ruta: string };
  /** Solo en `tipo: "parada"` (src/lib/parada.ts): entre qué horas (ISO 8601) ha estado parado setops. */
  parada?: { desde: string; hasta: string };
}

export interface ContextoEnvio {
  fetch: typeof fetch;
  timeoutMs: number;
}

export interface Canal {
  nombre: "ntfy" | "webhook" | "telegram" | (string & {});
  /** Envía la notificación. Lanza si no se ha podido entregar. */
  enviar(notificacion: Notificacion, contexto: ContextoEnvio): Promise<void>;
}

/** El canal ha respondido, pero no con un 2xx. */
export class ErrorCanal extends Error {}

/**
 * Motivo de un fallo de envío, para el registro y para la web. No usa el mensaje del
 * error de red, que puede traer la dirección: solo el código HTTP o el de la conexión.
 */
export function describirErrorCanal(e: unknown, timeoutMs: number): string {
  if (e instanceof ErrorCanal) return e.message;
  const error = e as { name?: string; cause?: { code?: unknown } } | null;
  if (error?.name === "TimeoutError" || error?.name === "AbortError") {
    return `sin respuesta en ${Math.round(timeoutMs / 1000)} s`;
  }
  const codigo = error?.cause?.code;
  return typeof codigo === "string" && /^[A-Z0-9_]+$/.test(codigo) ? `no se pudo conectar (${codigo})` : "no se pudo conectar";
}

async function publicar(url: string, cabeceras: Record<string, string>, cuerpo: string, { fetch, timeoutMs }: ContextoEnvio) {
  const respuesta = await fetch(url, {
    method: "POST",
    headers: cabeceras,
    body: cuerpo,
    signal: AbortSignal.timeout(timeoutMs),
  });
  await respuesta.body?.cancel().catch(() => {});
  if (!respuesta.ok) throw new ErrorCanal(`respondió HTTP ${respuesta.status}`);
}

/**
 * Las cabeceras HTTP solo admiten ASCII: un título con acentos o «CO₂» va codificado
 * como RFC 2047, que ntfy entiende.
 */
function cabeceraNtfy(texto: string): string {
  const limpio = texto.replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7e]*$/.test(limpio) ? limpio : `=?UTF-8?B?${Buffer.from(limpio, "utf8").toString("base64")}?=`;
}

/** Dirección http(s) válida o `null`. */
export function leerUrl(texto: string): URL | null {
  try {
    const url = new URL(texto);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * `fetch` no admite credenciales en la dirección (`https://usuario:clave@host/tema`):
 * se quitan de ella y se mandan en la cabecera `Authorization`.
 */
export function separarCredenciales(url: URL): { direccion: string; autorizacion: Record<string, string> } {
  if (!url.username && !url.password) return { direccion: url.toString(), autorizacion: {} };
  const credenciales = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  const limpia = new URL(url);
  limpia.username = "";
  limpia.password = "";
  return {
    direccion: limpia.toString(),
    autorizacion: { Authorization: `Basic ${Buffer.from(credenciales, "utf8").toString("base64")}` },
  };
}

/** Emoji de ntfy (`Tags`) de cada tipo de notificación. */
function etiquetaNtfy(n: Notificacion): string {
  if (n.tipo === "resuelta") return "white_check_mark";
  if (n.tipo === "prueba") return "test_tube";
  if (n.tipo === "informe") return "bar_chart";
  if (n.tipo === "tareas") return "clipboard";
  if (n.tipo === "regla") return "bell";
  if (n.tipo === "copia") return n.copia?.estado === "recuperada" ? "white_check_mark" : "floppy_disk";
  return n.gravedad === "grave" ? "rotating_light" : "warning";
}

/** ntfy (propio o ntfy.sh): el texto en el cuerpo y título, prioridad y etiqueta en cabeceras. */
export function canalNtfy(url: URL): Canal {
  const { direccion, autorizacion } = separarCredenciales(url);
  return {
    nombre: "ntfy",
    async enviar(n, contexto) {
      const alarma = n.tipo === "activada" || n.tipo === "recordatorio" || n.tipo === "copia" || n.tipo === "tope";
      await publicar(
        direccion,
        {
          "Content-Type": "text/plain; charset=utf-8",
          Title: cabeceraNtfy(n.titulo),
          Priority: alarma && n.gravedad === "grave" ? "high" : n.tipo === "informe" || n.tipo === "tareas" ? "low" : "default",
          Tags: etiquetaNtfy(n),
          ...autorizacion,
        },
        n.mensaje,
        contexto,
      );
    },
  };
}

/** Webhook genérico: la notificación entera en JSON, con `origen: "setops"`. */
export function canalWebhook(url: URL): Canal {
  const { direccion, autorizacion } = separarCredenciales(url);
  return {
    nombre: "webhook",
    async enviar(n, contexto) {
      await publicar(
        direccion,
        { "Content-Type": "application/json; charset=utf-8", ...autorizacion },
        JSON.stringify({ origen: "setops", ...n }),
        contexto,
      );
    },
  };
}

/** Bot de Telegram: `sendMessage` al chat configurado, en texto sin formato. */
export function canalTelegram(token: string, chat: string): Canal {
  const direccion = `https://api.telegram.org/bot${token}/sendMessage`;
  return {
    nombre: "telegram",
    async enviar(n, contexto) {
      await publicar(
        direccion,
        { "Content-Type": "application/json; charset=utf-8" },
        JSON.stringify({ chat_id: chat, text: `${n.titulo}\n${n.mensaje}`, disable_web_page_preview: true }),
        contexto,
      );
    },
  };
}

/**
 * Canales configurados en el entorno y los avisos de lo que está a medias o no vale. En modo
 * demo (src/lib/demo.ts), ninguno aunque haya variables: la demo no avisa a nadie.
 */
export function canalesDesdeEntorno(env: Record<string, string | undefined> = process.env): {
  canales: Canal[];
  avisos: string[];
} {
  if (modoDemo(env)) return { canales: [], avisos: [] };
  const canales: Canal[] = [];
  const avisos: string[] = [];
  const direccion = (nombre: string, crear: (url: URL) => Canal) => {
    const texto = env[nombre]?.trim();
    if (!texto) return;
    const url = leerUrl(texto);
    if (url) canales.push(crear(url));
    else avisos.push(`${nombre} no es una dirección http(s) válida: ese canal queda apagado.`);
  };
  direccion("SETOPS_NTFY_URL", canalNtfy);
  direccion("SETOPS_WEBHOOK_URL", canalWebhook);

  const token = env.SETOPS_TELEGRAM_TOKEN?.trim();
  const chat = env.SETOPS_TELEGRAM_CHAT?.trim();
  if (token && chat) {
    // El token va en la ruta de la dirección: uno con caracteres raros no es de Telegram.
    if (/^[A-Za-z0-9:_-]+$/.test(token)) canales.push(canalTelegram(token, chat));
    else avisos.push("SETOPS_TELEGRAM_TOKEN no tiene el formato de un token de bot: Telegram queda apagado.");
  } else if (token || chat) {
    avisos.push(
      `Telegram necesita SETOPS_TELEGRAM_TOKEN y SETOPS_TELEGRAM_CHAT: falta ${token ? "SETOPS_TELEGRAM_CHAT" : "SETOPS_TELEGRAM_TOKEN"} y queda apagado.`,
    );
  }
  return { canales, avisos };
}
