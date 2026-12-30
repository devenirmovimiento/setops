// El registro de errores que la persona puede enviar al autor de setops (`/sistema/errores`): lo
// que ha ido mal en una caja, o en todas, durante unos días, en texto. La web solo lo escribe;
// lo envía la persona desde su correo, y lo ve entero antes. Sin direcciones, MAC ni
// contraseñas (`tapar`).
//
// Un enlace `mailto:` no admite adjuntos y los programas de correo cortan los largos: el correo
// lleva el resumen, y el registro completo va aparte, en un archivo.

import type { DatabaseSync } from "node:sqlite";
import { resumenCaidasRed, resumenUltimaLarga } from "./api-estacion/diagnostico-red";
import type { RedPlaca } from "./api-estacion/tipos";
import { textoMotivo } from "./arranques";
import { db as dbCompartida } from "./db";
import { duracion } from "./duracion";
import { listarEstaciones, type Estacion } from "./estaciones";
import { nombreParaArchivo, rangoExportacion, type RangoExportacion } from "./exportar";
import { formatoFecha } from "./fechas";
import { VERSION_WEB } from "./novedades";
import { leerPlaca } from "./placas";
import { conexionDe, recolector, type EstadoVivo } from "./recolector";
import { VARIABLES_DESPLIEGUE } from "./variables-despliegue";
import { zonaHoraria } from "./zona-horaria";

export const CORREO_ERRORES = "info@devenirmovimiento.es";
/** Lo que se puede contar de lo que ha pasado. */
export const LARGO_COMENTARIO = 500;
/** Días que se piden si no se dicen otros, contando hoy. */
const DIAS = 7;
/** Líneas del detalle de cada caja: las últimas. */
const MAXIMO_DETALLE = 400;
/** Por encima de unos 2.000 caracteres hay programas de correo que cortan la dirección. */
const LARGO_MAILTO = 1_900;

/** Eventos sin gravedad que ayudan a entender un fallo; los demás (consignas, ajustes) no salen. */
const TIPOS_CON_CONTEXTO = ["reinicio", "reconexion", "firmware", "firmware_web", "alta", "fallo_sensor_fin", "historial_recuperado", "resumen_corte", "pausa", "pausa_fin", "fuera_de_servicio", "en_servicio"];

/** Quita lo que no debe salir de la instalación: direcciones, MAC, correos y los secretos conocidos. */
export function tapar(texto: string, secretos: readonly string[] = []): string {
  let t = texto;
  for (const s of secretos) if (s.length >= 4) t = t.replaceAll(s, "[secreto]");
  return t
    .replace(/\/api\/hassio_ingress\/[\w-]+/g, "[panel]")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>«»)]+/gi, "[dirección]")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[correo]")
    .replace(/\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "[MAC]")
    .replace(/\b[0-9a-f]{12}\b/gi, "[MAC]")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, "[IP]")
    .replace(/\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){3,7}/gi, "[IP]")
    .replace(/\b[\w-]+\.(local|lan|home|internal)\b(:\d+)?/gi, "[equipo]")
    .replace(/\b(token|clave|password|contraseña)=[^\s&"']+/gi, "$1=[secreto]");
}

function secretosConocidos(db: DatabaseSync, env: Record<string, string | undefined>): string[] {
  const deCajas = db.prepare("SELECT token, clave_ota FROM estaciones").all() as { token: string | null; clave_ota: string | null }[];
  return [...VARIABLES_DESPLIEGUE.filter((v) => v.secreto).map((v) => env[v.nombre]), ...deCajas.flatMap((c) => [c.token, c.clave_ota])]
    .filter((s): s is string => Boolean(s))
    .sort((a, b) => b.length - a.length);
}

export interface PeticionRegistro {
  /** El id de una caja, o nada para todas. */
  estacion?: string | null;
  desde?: string | null;
  hasta?: string | null;
  comentario?: string | null;
}

export interface Registro {
  /** Una caja, o `null` si son todas. */
  estacion: Estacion | null;
  rango: RangoExportacion;
  comentario: string;
  /** El registro entero. */
  texto: string;
  archivo: string;
  /** Lo que ha ido mal: eventos y alertas que no son informativos, y errores de la web. */
  problemas: number;
  /** `mailto:` con el resumen ya escrito. */
  correo: string;
}

export interface OpcionesRegistro {
  db?: DatabaseSync;
  zona?: string;
  ahora_s?: number;
  env?: Record<string, string | undefined>;
  vivo?: (id: number) => EstadoVivo | undefined;
  /** Lo que cada placa cuenta de su WiFi (`redesDeLasCajas`), por el id de la caja. */
  redes?: ReadonlyMap<number, RedPlaca>;
}

interface FilaEvento {
  ts: number;
  tipo: string;
  gravedad: string;
  mensaje: string;
  datos: string | null;
}

/** Los mensajes repetidos (iguales salvo las cifras), con cuántas veces y la última. */
function agrupar(filas: readonly FilaEvento[]): { mensaje: string; gravedad: string; veces: number; ultima: number }[] {
  const grupos = new Map<string, { mensaje: string; gravedad: string; veces: number; ultima: number }>();
  for (const f of filas) {
    const clave = `${f.tipo}|${f.mensaje.replace(/\d+([.,]\d+)?/g, "#")}`;
    const g = grupos.get(clave);
    if (!g) grupos.set(clave, { mensaje: f.mensaje, gravedad: f.gravedad, veces: 1, ultima: f.ts });
    else {
      g.veces += 1;
      if (f.ts >= g.ultima) Object.assign(g, { mensaje: f.mensaje, ultima: f.ts });
    }
  }
  return [...grupos.values()].sort((a, b) => Number(b.gravedad === "grave") - Number(a.gravedad === "grave") || b.veces - a.veces);
}

/** La red de cada caja según su ficha, para `componerRegistro`; sin la que no contesta. */
export async function redesDeLasCajas(db: DatabaseSync = dbCompartida()): Promise<Map<number, RedPlaca>> {
  const fichas = await Promise.all(listarEstaciones(db).map(async (e) => [e.id, (await leerPlaca(e)).placa.ficha?.red] as const));
  return new Map(fichas.flatMap(([id, red]) => (red ? [[id, red] as const] : [])));
}

/** El registro de una caja desde poco antes de un fallo hasta hoy, ya elegido. */
export function enlaceRegistroErrores(estacionId: number, fallo_s: number, ahora_s: number = Math.floor(Date.now() / 1000), zona: string = zonaHoraria()): string {
  const dia = (s: number) => rangoExportacion(null, null, zona, s).hasta;
  return `/sistema/errores?${new URLSearchParams({ estacion: String(estacionId), desde: dia(fallo_s - 3600), hasta: dia(ahora_s) })}`;
}

/** Lanza `Error` con el motivo si las fechas o la caja no valen. */
export function componerRegistro(p: PeticionRegistro = {}, o: OpcionesRegistro = {}): Registro {
  const db = o.db ?? dbCompartida();
  const zona = o.zona ?? zonaHoraria();
  const ahora_s = o.ahora_s ?? Math.floor(Date.now() / 1000);
  const env = o.env ?? process.env;
  const vivoDe = o.vivo ?? ((id: number) => recolector().vivo(id));
  const hoy = rangoExportacion(null, null, zona, ahora_s).hasta;
  const inicio = rangoExportacion(null, null, zona, ahora_s - (DIAS - 1) * 86_400).hasta;
  const rango = rangoExportacion(p.desde?.trim() || (p.hasta?.trim() ? null : inicio), p.hasta?.trim() || (p.desde?.trim() ? null : hoy), zona, ahora_s);
  const todas = listarEstaciones(db);
  const estacion = p.estacion ? (todas.find((e) => String(e.id) === p.estacion) ?? null) : null;
  if (p.estacion && !estacion) throw new Error("Esa caja ya no está en la web.");
  const cajas = estacion ? [estacion] : todas;
  const comentario = (p.comentario ?? "").trim().slice(0, LARGO_COMENTARIO);
  const fecha = formatoFecha("fechaHora", zona);
  const cuando = (s: number) => fecha.format(new Date(s * 1000));
  const { desde_s, hasta_s } = rango;

  const cabecera = [
    "setops · registro de errores",
    `Periodo: del ${rango.desde} al ${rango.hasta} (${zona})`,
    `Generado: ${cuando(ahora_s)}`,
    `Web ${VERSION_WEB} · Node ${process.versions.node} · ${process.platform} ${process.arch} · ${todas.length} ${todas.length === 1 ? "caja" : "cajas"}`,
  ];
  if (comentario) cabecera.push("", "Qué ha pasado:", comentario);

  const resumen: string[] = [];
  const detalle: string[] = [];
  let problemas = 0;

  for (const caja of cajas) {
    const vivo = vivoDe(caja.id);
    const d = vivo?.estado?.diagnostico;
    const conexion = conexionDe(vivo, ahora_s * 1000);
    const eventos = db
      .prepare(
        `SELECT ts, tipo, gravedad, mensaje, datos FROM eventos
          WHERE estacion_id = ? AND ts >= ? AND ts < ? AND (gravedad <> 'info' OR tipo IN (SELECT value FROM json_each(?)))
          ORDER BY ts, id`,
      )
      .all(caja.id, desde_s, hasta_s, JSON.stringify(TIPOS_CON_CONTEXTO)) as unknown as FilaEvento[];
    // Las que estuvieron activas en algún momento del periodo, aunque empezaran antes.
    const alertas = db
      .prepare(
        `SELECT regla, clave, gravedad, titulo, mensaje, activada_en, resuelta_en FROM alertas
          WHERE estacion_id = ? AND activada_en < ? AND (resuelta_en IS NULL OR resuelta_en >= ?) ORDER BY activada_en, id`,
      )
      .all(caja.id, hasta_s, desde_s) as { regla: string; clave: string; gravedad: string; titulo: string; mensaje: string; activada_en: number; resuelta_en: number | null }[];
    const lecturas = Number((db.prepare("SELECT COUNT(*) AS n FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?").get(caja.id, desde_s, hasta_s) as { n: number }).n);
    const minutos = Math.max(0, Math.floor((Math.min(hasta_s, ahora_s) - desde_s) / 60));
    const malos = eventos.filter((e) => e.gravedad !== "info");
    problemas += malos.length + alertas.length;

    const motivos = new Map<string, number>();
    for (const e of eventos.filter((x) => x.tipo === "reinicio")) {
      let motivo = "sin motivo";
      try {
        const m = (JSON.parse(e.datos ?? "{}") as { motivo?: unknown }).motivo;
        if (typeof m === "string") motivo = textoMotivo(m as Parameters<typeof textoMotivo>[0]);
      } catch {
        /* sin datos legibles */
      }
      motivos.set(motivo, (motivos.get(motivo) ?? 0) + 1);
    }

    resumen.push(
      "",
      `== ${caja.nombre} ==`,
      `Firmware ${caja.version_firmware ?? "sin saber"} (API ${caja.version_api ?? "?"}) · ${caja.hardware ?? "placa sin identificar"} · ahora ${conexion}`,
    );
    if (d) resumen.push(`Encendida desde hace ${duracion(vivo!.estado!.uptime_s)}${vivo!.estado!.wifi_rssi_dbm === null ? "" : ` · WiFi ${vivo!.estado!.wifi_rssi_dbm} dBm`}`);
    const red = o.redes?.get(caja.id);
    const caidas = red ? resumenCaidasRed(red) : null;
    const larga = red ? resumenUltimaLarga(red) : null;
    if (caidas) resumen.push(`Caídas de la WiFi: ${caidas}`);
    if (larga) resumen.push(`Última caída larga: ${larga}`);
    resumen.push(`Lecturas guardadas: ${lecturas} de ${minutos} minutos`);
    if (motivos.size > 0) resumen.push(`Reinicios: ${[...motivos].map(([m, n]) => `${n} por ${m}`).join("; ")}`);
    if (alertas.length === 0 && malos.length === 0) resumen.push("Sin alertas ni errores en estos días.");
    for (const g of agrupar(alertas.map((a) => ({ ts: a.activada_en, tipo: `${a.regla}/${a.clave}`, gravedad: a.gravedad, mensaje: `${a.titulo}: ${a.mensaje}`, datos: null }))))
      resumen.push(`- Alerta ${g.gravedad}${g.veces > 1 ? ` ×${g.veces}` : ""}: ${g.mensaje} (${cuando(g.ultima)})`);
    for (const g of agrupar(malos)) resumen.push(`- ${g.gravedad === "grave" ? "Grave" : "Aviso"}${g.veces > 1 ? ` ×${g.veces}` : ""}: ${g.mensaje} (${cuando(g.ultima)})`);

    const lineas = [
      ...eventos.map((e) => ({ ts: e.ts, texto: `[${e.gravedad}] ${e.tipo}: ${e.mensaje}${e.datos ? ` ${e.datos}` : ""}` })),
      ...alertas.map((a) => ({
        ts: a.activada_en,
        texto: `[${a.gravedad}] alerta ${a.regla}${a.clave ? `/${a.clave}` : ""}: ${a.titulo}: ${a.mensaje} (${a.resuelta_en === null ? "sigue activa" : `hasta el ${cuando(a.resuelta_en)}`})`,
      })),
    ].sort((a, b) => a.ts - b.ts);
    detalle.push("", `== Detalle de ${caja.nombre} ==`);
    detalle.push(`Capacidades: ${caja.capacidades?.join(", ") || "ninguna"}`);
    if (d) detalle.push(`Diagnóstico de ahora: ${JSON.stringify(d)}`);
    if (lineas.length > MAXIMO_DETALLE) detalle.push(`(Las últimas ${MAXIMO_DETALLE} de ${lineas.length} líneas.)`);
    for (const l of lineas.slice(-MAXIMO_DETALLE)) detalle.push(`${cuando(l.ts)}  ${l.texto}`);
  }

  // La web: lo suyo va siempre, sea de la caja que sea.
  const errores = db.prepare("SELECT origen, mensaje, pila, primera, ultima, veces FROM errores_web WHERE ultima >= ? AND primera < ? ORDER BY ultima").all(desde_s, hasta_s) as {
    origen: string;
    mensaje: string;
    pila: string | null;
    primera: number;
    ultima: number;
    veces: number;
  }[];
  const sucesos = db.prepare("SELECT ts, tipo, gravedad, mensaje FROM sucesos_web WHERE gravedad <> 'info' AND ts >= ? AND ts < ? ORDER BY ts, id").all(desde_s, hasta_s) as unknown as FilaEvento[];
  problemas += errores.length + sucesos.length;
  resumen.push("", "== La web ==");
  if (errores.length === 0 && sucesos.length === 0) resumen.push("Sin errores en estos días.");
  for (const e of errores) resumen.push(`- ${e.origen}${e.veces > 1 ? ` ×${e.veces}` : ""}: ${e.mensaje} (${cuando(e.ultima)})`);
  for (const s of agrupar(sucesos)) resumen.push(`- ${s.mensaje}${s.veces > 1 ? ` ×${s.veces}` : ""} (${cuando(s.ultima)})`);
  const conPila = errores.filter((e) => e.pila);
  if (conPila.length > 0) detalle.push("", "== Detalle de la web ==");
  for (const e of conPila) detalle.push(`${e.origen}, desde el ${cuando(e.primera)}:`, e.pila!);

  const secretos = secretosConocidos(db, env);
  const limpio = (lineas: string[]) => lineas.map((l) => tapar(l, secretos));
  const archivo = `setops-errores-${estacion ? `${nombreParaArchivo(estacion.nombre, estacion.id)}-` : ""}${rango.desde}-${rango.hasta}.txt`;
  const principio = limpio(cabecera);
  const cuerpo = limpio(resumen);
  return {
    estacion,
    rango,
    comentario,
    texto: [...principio, ...cuerpo, ...limpio(detalle), ""].join("\n"),
    archivo,
    problemas,
    correo: enlaceCorreo(`Errores de setops ${VERSION_WEB}: ${tapar(estacion?.nombre ?? "todas las cajas", secretos)}, del ${rango.desde} al ${rango.hasta}`, [...principio, ...cuerpo], archivo),
  };
}

/** El `mailto:` con tantas líneas del resumen como quepan, y qué archivo hay que adjuntar. */
export function enlaceCorreo(asunto: string, lineas: readonly string[], archivo: string): string {
  const base = `mailto:${CORREO_ERRORES}?subject=${encodeURIComponent(asunto)}&body=`;
  const pie = `\r\n\r\n(Adjunta el registro completo: ${archivo})`;
  const cortado = "\r\n[…]";
  let cuerpo = "";
  for (const linea of lineas) {
    const siguiente = cuerpo ? `${cuerpo}\r\n${linea}` : linea;
    if (base.length + encodeURIComponent(siguiente + cortado + pie).length > LARGO_MAILTO) {
      cuerpo += cortado;
      break;
    }
    cuerpo = siguiente;
  }
  return base + encodeURIComponent(cuerpo + pie);
}
