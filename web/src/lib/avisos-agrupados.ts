// Agrupación y tope de los avisos de alertas (src/lib/alertas.ts): si cae el WiFi con treinta
// cajas, sale un mensaje por canal, no treinta. Aquí se decide qué sale junto, cuándo y con qué
// texto; el envío, los reintentos y lo ya entregado por cada canal siguen en `MotorAlertas`.
//
// - Se juntan los avisos del mismo tipo (se activa, se recuerda, se resuelve) y de la misma
//   alerta (regla y título). La ventana cuenta desde el más antiguo del grupo que aún no ha
//   salido por ese canal, con la hora guardada en la base (`aviso_desde`): sobrevive a un reinicio.
// - Lo que no espera (`esUrgente`): lo que no se arregla solo y puede dañar el cultivo o la caja.
//   Sale en la misma vuelta, con las que haya iguales en ese momento, y el tope no lo retiene.
//   «Sin conexión» y los reinicios son graves pero sí esperan: son justo lo que un corte de red
//   o de luz provoca en todas las cajas a la vez.
// - El tope cuenta los mensajes de alertas de cada canal en la última hora. Al alcanzarlo sale
//   un solo «Hay N avisos más» con lo que tocaba, y lo que llegue después se queda pendiente
//   hasta que haya hueco (agrupándose mientras). La cuenta va en `ajustes_web`, sin migración.

import type { DatabaseSync } from "node:sqlite";
import { haceCuanto, type Alerta } from "./alertas";
import type { Notificacion } from "./canales-alerta";
import { leerDireccionQr } from "./etiquetas";
import { tituloAlerta } from "./titulo-alerta";

/** Lo que se avisa de una alerta. */
export type TipoAviso = NonNullable<Alerta["aviso_pendiente"]>;

/** Una alerta con su aviso pendiente y los datos de su estación. */
export type FilaPendiente = Alerta & { estacion_nombre: string; estacion_mac: string; estacion_direccion: string };

/** Centro de alertas: a donde lleva un mensaje de varias. */
const RUTA_ALERTAS = "/actividad/alertas";
/** Cajas con nombre en el título, y con su detalle en el texto. */
const NOMBRES_EN_TITULO = 3;
const LINEAS_EN_TEXTO = 10;
const HORA_S = 3600;

/**
 * Alertas que salen sin esperar a la ventana: un sensor o actuador que falla, el depósito sin
 * agua (`fallo_sensor` grave), la bomba de rellenado, el riego o la válvula de CO₂ bloqueados, demasiado
 * CO₂, el sustrato pasado de temperatura y el límite crítico de un cultivo. Solo al activarse: su recordatorio y su resolución se agrupan como los demás.
 */
export function esUrgente(f: Pick<Alerta, "regla" | "gravedad" | "aviso_pendiente">): boolean {
  if (f.aviso_pendiente !== "activada") return false;
  return (
    f.regla === "co2_peligroso" ||
    f.regla === "co2_bloqueado" ||
    f.regla === "bomba_bloqueada" ||
    f.regla === "riego_bloqueado" ||
    f.regla === "sustrato_caliente" ||
    f.regla === "limite_critico" ||
    (f.regla === "fallo_sensor" && f.gravedad === "grave")
  );
}

export interface GrupoAvisos {
  tipo: TipoAviso;
  urgente: boolean;
  /** Del más antiguo al más nuevo. */
  filas: FilaPendiente[];
}

/**
 * Los grupos que ya toca enviar, los urgentes primero. `ventanaMs = null` no agrupa (un grupo
 * por alerta, sin espera); 0 junta solo lo que coincide en la misma vuelta.
 */
export function gruposQueTocan(filas: FilaPendiente[], ventanaMs: number | null, ahora: number): GrupoAvisos[] {
  const grupos = new Map<string, GrupoAvisos>();
  for (const f of filas) {
    const tipo = f.aviso_pendiente!;
    const urgente = esUrgente(f);
    const clave = ventanaMs === null ? String(f.id) : JSON.stringify([tipo, urgente, f.regla, f.titulo]);
    const grupo = grupos.get(clave);
    if (grupo) grupo.filas.push(f);
    else grupos.set(clave, { tipo, urgente, filas: [f] });
  }
  const toca = (g: GrupoAvisos) => {
    if (g.urgente || ventanaMs === null) return true;
    const desde_s = Math.min(...g.filas.map((f) => f.aviso_desde ?? 0));
    return ahora - desde_s * 1000 >= ventanaMs;
  };
  return [...grupos.values()].filter(toca).sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

// ------------------------------------------------------------ textos

/** «A, B, C y 9 más»; si solo sobraría uno, su nombre. */
function enumerar(nombres: string[]): string {
  const visibles = nombres.length <= NOMBRES_EN_TITULO + 1 ? nombres : [...nombres.slice(0, NOMBRES_EN_TITULO), `${nombres.length - NOMBRES_EN_TITULO} más`];
  return visibles.length === 1 ? visibles[0] : `${visibles.slice(0, -1).join(", ")} y ${visibles.at(-1)}`;
}

/** La última línea de un mensaje de varias: el centro de alertas, con la dirección de la web si se sabe. */
function lineaEnlace(db: DatabaseSync): string {
  const base = leerDireccionQr(db);
  return base === null ? "Todas, en la web: Actividad › Alertas." : `Todas: ${base}${RUTA_ALERTAS}`;
}

function conResto(lineas: string[]): string[] {
  return lineas.length <= LINEAS_EN_TEXTO ? lineas : [...lineas.slice(0, LINEAS_EN_TEXTO), `… y ${lineas.length - LINEAS_EN_TEXTO} más.`];
}

/** La última fila de cada caja, por nombre («caja2» antes que «caja10»). */
function unaPorCaja(filas: FilaPendiente[]): FilaPendiente[] {
  const porCaja = new Map(filas.map((f) => [f.estacion_id, f]));
  return [...porCaja.values()].sort((a, b) => a.estacion_nombre.localeCompare(b.estacion_nombre, "es", { numeric: true }));
}

function tituloDeGrupo(tipo: TipoAviso, cajas: FilaPendiente[]): string {
  const { regla, titulo } = cajas[0];
  const frase = regla === "desconectada" ? `${cajas.length} cajas ${titulo}` : `${titulo} en ${cajas.length} cajas`;
  const que = tipo === "resuelta" ? `Resuelto — ${frase}` : tipo === "recordatorio" ? `Sigue — ${frase}` : tituloAlerta(frase);
  return `${que}: ${enumerar(cajas.map((f) => f.estacion_nombre))}`;
}

function lineaDeCaja(f: FilaPendiente, tipo: TipoAviso, ahora: number): string {
  if (tipo === "resuelta") return `${f.estacion_nombre}: vuelve a la normalidad tras ${haceCuanto(f.desde, (f.resuelta_en ?? f.desde) * 1000)}.`;
  return `${f.estacion_nombre}: ${f.mensaje}${tipo === "recordatorio" ? `, desde hace ${haceCuanto(f.desde, ahora)}` : ""}.`;
}

const gravedadDe = (filas: FilaPendiente[]) => (filas.some((f) => f.gravedad === "grave") ? "grave" : "aviso");

/**
 * El mensaje de un grupo. Si es de una sola caja, el de siempre (`componerUna`), con su alerta
 * más reciente.
 */
export function componerGrupo(
  grupo: GrupoAvisos,
  ahora: number,
  db: DatabaseSync,
  componerUna: (fila: FilaPendiente, tipo: TipoAviso, ahora: number) => Notificacion,
): Notificacion {
  const cajas = unaPorCaja(grupo.filas);
  if (cajas.length === 1) return componerUna(cajas[0], grupo.tipo, ahora);
  const sueltas = cajas.map((f) => componerUna(f, grupo.tipo, ahora));
  return {
    tipo: grupo.tipo,
    gravedad: gravedadDe(cajas),
    titulo: tituloDeGrupo(grupo.tipo, cajas),
    mensaje: [...conResto(cajas.map((f) => lineaDeCaja(f, grupo.tipo, ahora))), lineaEnlace(db)].join("\n"),
    ts: new Date(ahora).toISOString(),
    alerta: null,
    estacion: null,
    grupo: {
      regla: cajas[0].regla,
      cajas: cajas.length,
      alertas: sueltas.map((n) => ({ ...n.alerta!, estacion: n.estacion! })),
      ruta: RUTA_ALERTAS,
    },
  };
}

/** «Hay N avisos más»: lo que tocaba enviar al alcanzar el tope, en un solo mensaje. */
export function componerTope(grupos: GrupoAvisos[], tope: number, ahora: number, db: DatabaseSync): Notificacion {
  const filas = grupos.flatMap((g) => g.filas);
  const lineas = grupos.map((g) => {
    const cajas = unaPorCaja(g.filas);
    if (cajas.length > 1) return `${tituloDeGrupo(g.tipo, cajas)}.`;
    const [f] = cajas;
    return `${f.estacion_nombre}: ${g.tipo === "resuelta" ? "resuelto — " : g.tipo === "recordatorio" ? "sigue — " : ""}${f.titulo}.`;
  });
  return {
    tipo: "tope",
    gravedad: gravedadDe(filas.filter((f) => f.aviso_pendiente !== "resuelta")),
    titulo: filas.length === 1 ? "Hay 1 aviso más" : `Hay ${filas.length} avisos más`,
    mensaje: [
      `Este canal ha llegado a su tope de ${tope} ${tope === 1 ? "mensaje" : "mensajes"} de alertas en una hora. Los siguientes esperan a que haya hueco; los urgentes salen igual.`,
      ...conResto(lineas),
      lineaEnlace(db),
    ].join("\n"),
    ts: new Date(ahora).toISOString(),
    alerta: null,
    estacion: null,
    tope: { avisos: filas.length, por_hora: tope, ruta: RUTA_ALERTAS },
  };
}

// ------------------------------------------------------------ tope por hora

/** Clave en `ajustes_web` de lo enviado por cada canal en la última hora. */
const AJUSTE_ENVIOS = "alertas_envios_hora";

interface EnviosCanal {
  /** Segundos Unix de cada mensaje de alertas de la última hora. */
  mensajes: number[];
  /** Segundos Unix del último «Hay N avisos más»; `null` si no ha salido en la última hora. */
  tope_en: number | null;
}

function leerTodos(db: DatabaseSync): Record<string, Partial<EnviosCanal> | undefined> {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_ENVIOS) as { valor: string } | undefined;
  try {
    const v: unknown = JSON.parse(f?.valor ?? "{}");
    return v !== null && typeof v === "object" ? (v as Record<string, Partial<EnviosCanal>>) : {};
  } catch {
    return {};
  }
}

/** Lo enviado por un canal en la última hora. Una hora futura (el reloj ha ido atrás) no cuenta. */
export function enviosDeLaHora(canal: string, ahora_s: number, db: DatabaseSync): EnviosCanal {
  const deLaHora = (s: unknown): s is number => typeof s === "number" && s > ahora_s - HORA_S && s <= ahora_s;
  const v = leerTodos(db)[canal];
  return {
    mensajes: Array.isArray(v?.mensajes) ? v.mensajes.filter(deLaHora) : [],
    tope_en: deLaHora(v?.tope_en) ? v.tope_en : null,
  };
}

/** Apunta un mensaje entregado por un canal, o que ha salido su «Hay N avisos más». */
export function apuntarEnvio(canal: string, que: "mensaje" | "tope", ahora_s: number, db: DatabaseSync): void {
  const e = enviosDeLaHora(canal, ahora_s, db);
  if (que === "mensaje") e.mensajes.push(ahora_s);
  else e.tope_en = ahora_s;
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_ENVIOS, JSON.stringify({ ...leerTodos(db), [canal]: e }), ahora_s);
}
