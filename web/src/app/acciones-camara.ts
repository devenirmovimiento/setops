"use server";

// Acciones de la cámara de una estación (src/lib/camara.ts): conectarla y programar sus fotos
// (Configuración › Cámara), hacer una foto ahora (src/lib/foto-camara.ts), y crear y borrar los timelapses de un cultivo (su pestaña «Fotos»).

import { revalidatePath } from "next/cache";
import { ponerAviso } from "@/lib/aviso-servidor";
import { CamaraInvalida, CamaraNoResponde, configCamara, guardarCamara, leerUrlCamara, pedirFoto } from "@/lib/camara";
import { fotosAlDia, leerHora } from "@/lib/camara-horario";
import { carpetaCamara, olvidarFallo } from "@/lib/capturas";
import { encolarTimelapse, resumenDeCultivo } from "@/lib/capturas-cultivo";
import { buscarCultivo, CultivoInvalido } from "@/lib/cultivos";
import { buscarEstacion } from "@/lib/estaciones";
import { fotografiarCultivo } from "@/lib/foto-camara";
import { recolector } from "@/lib/recolector";
import { exigirSesion } from "@/lib/sesion-servidor";
import { eliminarTimelapse } from "@/lib/timelapse";
import { ALTOS_TIMELAPSE, FPS_TIMELAPSE, MIN_FOTOS_TIMELAPSE } from "@/lib/timelapse-opciones";

export interface EstadoAccionCamara {
  ok: boolean;
  mensaje: string;
  errores: { campo: string; mensaje: string }[];
  /** Guardado, pero la cámara no contesta. */
  aviso?: string;
  /** El cultivo en cuyo diario ha quedado la foto. */
  cultivo?: number;
  /** Cambia en cada respuesta. */
  marca: number;
}

const respuesta = (ok: boolean, mensaje: string, extra: Partial<EstadoAccionCamara> = {}): EstadoAccionCamara => ({
  ok,
  mensaje,
  errores: [],
  ...extra,
  marca: Date.now(),
});

/** Guarda la dirección de la cámara y su captura automática, y prueba a pedirle una foto. */
export async function guardarCamaraDeEstacion(_previo: EstadoAccionCamara | null, datos: FormData): Promise<EstadoAccionCamara> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const texto = (campo: string) => String(datos.get(campo) ?? "").trim();
  let url: string | null;
  const periodo = texto("periodo");
  const periodo_min = periodo ? Number(periodo) : null;
  const desde = leerHora(texto("desde") || "12:00");
  const hasta = texto("hasta") ? leerHora(texto("hasta")) : null;
  try {
    url = leerUrlCamara(texto("url"));
    if (desde === null) throw new CamaraInvalida("Pon una hora, como 08:00.", "desde");
    if (texto("hasta") && hasta === null) throw new CamaraInvalida("Pon una hora, como 20:00, o déjala vacía.", "hasta");
    // Sin el campo (la caja no enseña luces ahora), la que hubiera se queda.
    const antes = configCamara(estacion.id)?.luz ?? null;
    const suyas = [...Object.keys(recolector().vivo(estacion.id)?.estado?.luces_a_mano ?? {}), ...(antes ? [antes.id] : [])];
    const elegida = texto("luz");
    if (elegida && !suyas.includes(elegida)) throw new CamaraInvalida("Esa luz no está en la caja.", "luz");
    const luz = !datos.has("luz") ? antes : elegida ? { id: elegida, brillo_pct: Number(texto("luz_brillo_pct") || 100) } : null;
    if (!guardarCamara(estacion.id, { url, periodo_min, desde_min: desde, hasta_min: hasta, luz })) {
      return respuesta(false, "Esa estación ya no está dada de alta.");
    }
  } catch (e) {
    if (!(e instanceof CamaraInvalida)) throw e;
    return respuesta(false, "No se ha guardado nada.", { errores: [{ campo: e.campo, mensaje: e.message }] });
  }
  olvidarFallo(estacion.id);
  revalidatePath(`/estaciones/${estacion.id}`, "layout");
  if (!url) return respuesta(true, "Guardado: esta estación no tiene cámara. Las fotos que ya hizo se conservan.");
  const horario = configCamara(estacion.id)?.horario;
  const n = horario ? fotosAlDia(horario) : 0;
  const automatica = horario ? ` Hará ${n} ${n === 1 ? "foto" : "fotos"} al día mientras haya un cultivo en la caja.` : "";
  try {
    const foto = await pedirFoto(url);
    return respuesta(true, `Guardado: la cámara responde, a ${foto.ancho} × ${foto.alto}.${automatica}`);
  } catch (e) {
    if (!(e instanceof CamaraNoResponde)) throw e;
    return respuesta(true, `Guardado.${automatica}`, { aviso: `${e.message} Tiene que llegar a ella el equipo donde corre la web, no este navegador.` });
  }
}

/** Hace una foto con la cámara de la caja de un cultivo y la guarda en su diario. */
export async function hacerFotoCamara(_previo: EstadoAccionCamara | null, datos: FormData): Promise<EstadoAccionCamara> {
  await exigirSesion();
  try {
    const { cultivo_id, estacion_id } = await fotografiarCultivo(Number(datos.get("cultivo")));
    revalidatePath("/cultivos");
    revalidatePath(`/cultivos/${cultivo_id}`, "layout");
    revalidatePath(`/estaciones/${estacion_id}`);
    return respuesta(true, "Foto guardada en el diario del cultivo.", { cultivo: cultivo_id });
  } catch (e) {
    if (e instanceof CamaraNoResponde || e instanceof CultivoInvalido) return respuesta(false, `No se ha hecho la foto. ${e.message}`);
    throw e;
  }
}

/** Pide el vídeo de un cultivo con las fotos que lleva; se arma en segundo plano. */
export async function crearTimelapse(_previo: EstadoAccionCamara | null, datos: FormData): Promise<EstadoAccionCamara> {
  await exigirSesion();
  const id = Number(datos.get("cultivo"));
  const cultivo = Number.isInteger(id) ? buscarCultivo(id) : null;
  if (!cultivo) return respuesta(false, "Ese cultivo ya no existe.");
  const fps = Number(datos.get("fps"));
  const alto = Number(datos.get("alto"));
  if (!(FPS_TIMELAPSE as readonly number[]).includes(fps) || !(ALTOS_TIMELAPSE as readonly number[]).includes(alto)) {
    return respuesta(false, "Elige la velocidad y el tamaño del vídeo.");
  }
  if (resumenDeCultivo(id).fotos < MIN_FOTOS_TIMELAPSE) {
    return respuesta(false, `Hacen falta al menos ${MIN_FOTOS_TIMELAPSE} fotos automáticas de este cultivo.`);
  }
  encolarTimelapse(id, { fps, alto });
  revalidatePath(`/cultivos/${id}/fotos`);
  return respuesta(true, "Pedido. Se arma en segundo plano y sale aquí cuando esté; con muchas fotos puede tardar varios minutos.");
}

/** Borra un vídeo (las fotos se quedan, así que se puede volver a crear). */
export async function borrarTimelapse(datos: FormData): Promise<void> {
  await exigirSesion();
  const cultivoId = eliminarTimelapse(Number(datos.get("id")), carpetaCamara());
  if (cultivoId === null) return;
  await ponerAviso({ texto: "Vídeo borrado. Las fotos siguen: puedes crearlo otra vez." });
  revalidatePath(`/cultivos/${cultivoId}/fotos`);
}
