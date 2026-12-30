// Línea de vida de un cultivo: su historia entera sobre un solo eje de tiempo, del inicio a
// hoy (o al cierre), en bandas alineadas: las fases, las cajas por las que pasó, los hitos
// del diario (cosechas, incidencias, notas y fotos), el clima de cada día (cuánto estuvo en
// consigna) y sus tareas. De aquí salen el dibujo y su tabla cronológica
// (src/app/componentes/linea-de-vida.tsx).
//
// El eje va por días de calendario enteros (en la zona de la web): empieza en la medianoche
// del día del inicio y acaba en la del día siguiente al último. En un cultivo en curso se
// alarga hacia delante hasta la última fase programada o la última tarea con fecha.
//
// `construirLineaDeVida` no toca la base (la usan los tests y el catálogo con datos fijos);
// `lineaDeVida` carga lo del cultivo y la llama.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import {
  diasTranscurridos,
  estanciasDe,
  fechaFormulario,
  listarAnotaciones,
  type Anotacion,
  type Cultivo,
  type EstanciaConNombre,
  type Mando,
  mandosDe,
} from "./cultivos";
import { VARIABLES_CLIMA, estadisticasCultivo, type VariableClima } from "./estadisticas";
import { enlaceAGraficas } from "./explorador";
import { fotosDeCultivo } from "./fotos";
import type { CamposMedida } from "./medidas-cultivo";
import { partirTextoFase } from "./nombre-fase";
import { listarProgramaciones, type Programacion } from "./programaciones";
import { etiquetaFase, lineaDeTiempo } from "./recetas";
import { enlaceAnotacion, rutaPaginaCultivo } from "./secciones-cultivo";
import { enlaceTarea, inicioDelDia, sumarDias, tareasHechas, tareasPendientes, type Tarea } from "./tareas";
import { enlaceCon } from "./vista";
import { textoMedida, type UnidadCosecha } from "./cosecha";
import { TIPO_POR_DEFECTO, nombreTanda, seCosecha, vocabulario, type Termino, type TipoCultivo } from "./tipo-cultivo";
import { HECHOS_PLANTA, hechoDeEtiquetas, tieneHechos, type HechoPlanta } from "./hechos-planta";
import { etiquetasDe } from "./diario";

export { PASOS_EJE, nivelesZoom, pasoEje } from "./linea-de-vida-eje";

const DIA_S = 86_400;

/** Lo que el eje se alarga, como mucho, por una anotación fechada fuera del cultivo. */
export const MARGEN_HITOS_DIAS = 30;
/** Lo que el eje se alarga, como mucho, hacia delante (fases programadas y tareas con fecha). */
export const MARGEN_FUTURO_DIAS = 366;
/** Días de clima que se calculan como mucho, contando hacia atrás desde el final. */
export const DIAS_DE_CLIMA = 731;
/** Días que se le dan en el eje a una fase programada sin duración (la última de una receta). */
const DIAS_FASE_ABIERTA = 3;
/** Tareas hechas que se leen de un cultivo. */
const TAREAS_HECHAS = 500;

export const NOMBRES_CLIMA: Record<VariableClima, string> = { humedad: "Humedad", temperatura: "Temperatura", co2: "CO₂" };

/** Un tramo de la banda de fases. */
export interface FaseVida {
  nombre: string;
  /** Segundos Unix: `[desde_s, hasta_s)`. */
  desde_s: number;
  hasta_s: number;
  /**
   * `pasada` y `actual` ya han ocurrido (la `actual` llega hasta ahora); `prevista` es lo
   * que queda de la fase actual hasta la siguiente programada; `programada`, una que aún
   * no ha llegado.
   */
  estado: "pasada" | "actual" | "prevista" | "programada";
  /** De dónde sale: la receta (una programación), un cambio de fase del diario o el tramo inicial. */
  origen: "receta" | "diario" | "inicio";
  /** Días de calendario que duró (o lleva, o se prevé que dure); `null` si no se sabe. */
  dias: number | null;
  /** Días que le da la receta; `null` si no tiene fin o no viene de una receta. */
  previstos: number | null;
  /** En la fase actual: en qué día va (desde 1). */
  dia: number | null;
  /** El perfil no se ha aplicado todavía o no se pudo aplicar. */
  aviso: string | null;
  /** «Incubación · 14 días», «Fructificación · día 3 de 10»: para el dibujo y la tabla. */
  texto: string;
}

/**
 * Un tramo de la banda de cajas: una estancia, o un trozo de ella si mientras estuvo allí
 * pasó a mandar o dejó de hacerlo.
 */
export interface CajaVida {
  estacion_id: number;
  nombre: string;
  /** Qué estancia es, por orden desde 0 (los trozos de una misma estancia comparten número). */
  estancia: number;
  desde_s: number;
  hasta_s: number;
  /** Sigue en ella (solo el último trozo de la estancia abierta). */
  abierta: boolean;
  /**
   * Si mandaba en sus consignas en este tramo. `null` si no se sabe: las estancias anteriores
   * a que se empezara a guardar (migración 43), salvo la última, que se da por la de ahora.
   */
  manda: boolean | null;
  /** Explorador de gráficas con el cultivo y los días de la estancia. */
  href: string;
}

/**
 * `hecho`: lo que le pasa a una planta de colección (floración, trasplante, poda, división:
 * src/lib/hechos-planta.ts), que va en el carril que en los demás tipos es el de las cosechas.
 */
export type TipoHito = "cosecha" | "hecho" | "incidencia" | "nota";

/** Una anotación del diario que sale como marca. */
export interface HitoVida {
  id: number;
  ts: number;
  tipo: TipoHito;
  texto: string;
  peso_g: number | null;
  cantidad: number | null;
  unidad: UnidadCosecha | null;
  oleada: number | null;
  /** Fotos que lleva. */
  fotos: number;
  /** La primera de sus fotos, con la dirección de su miniatura; `null` si no lleva. */
  foto: { id: number; mini: string } | null;
  /** «Cosecha, oleada 2: 350 g», «Incidencia: moho verde», «Nota con 2 fotos: …». */
  etiqueta: string;
  /** La anotación en el diario. */
  href: string;
}

export interface TareaVida {
  id: number;
  titulo: string;
  estado: "hecha" | "pendiente" | "vencida";
  /** Cuándo se hizo o cuándo toca (segundos Unix). */
  ts: number;
  etiqueta: string;
  href: string;
}

/** Cuánto de un día estuvo cada magnitud en consigna. */
export interface ClimaDia {
  /** % del tiempo evaluado en consigna, por magnitud; `null` sin dato. */
  en_consigna: Record<VariableClima, number | null>;
  /** % de los minutos del día con lectura guardada; `null` si el tramo no dura nada. */
  cobertura_pct: number | null;
  /** Las lecturas por minuto ya se borraron (retención): quedan medias, no el tiempo en consigna. */
  recortado: boolean;
}

export type NivelClima = "bien" | "regular" | "mal" | "sin-dato";

/** Un día del eje, con todo lo que cae en él (es una fila de la tabla cronológica). */
export interface DiaVida {
  indice: number;
  /** `AAAA-MM-DD` en la zona de la web. */
  fecha: string;
  /** Medianoche de ese día y la del siguiente. */
  desde_s: number;
  hasta_s: number;
  /** Día del cultivo: 1 el del inicio (0 o negativo, antes de empezar). */
  dia: number;
  /** Todavía no ha llegado. */
  futuro: boolean;
  /** Es hoy (en un cultivo en curso). */
  hoy: boolean;
  /** Fases que tocan el día, por orden. */
  fases: FaseVida[];
  cajas: CajaVida[];
  hitos: HitoVida[];
  tareas: TareaVida[];
  /** `null` fuera de la vida del cultivo, en el futuro o más allá de `DIAS_DE_CLIMA`. */
  clima: ClimaDia | null;
  /** Explorador de gráficas con el cultivo y este día; `null` si no hay nada que ver. */
  href: string | null;
}

export interface LineaDeVida {
  cultivo_id: number;
  nombre: string;
  enCurso: boolean;
  /** El eje: días de calendario enteros. */
  desde_s: number;
  hasta_s: number;
  /** Vida del cultivo dentro del eje: del inicio a ahora o al cierre. */
  inicio_s: number;
  fin_s: number;
  /** Ahora, si el cultivo sigue en curso y cae dentro del eje. */
  hoy_s: number | null;
  dias: DiaVida[];
  fases: FaseVida[];
  cajas: CajaVida[];
  hitos: HitoVida[];
  tareas: TareaVida[];
  /** Anotaciones fechadas tan lejos del cultivo que no caben en el eje. */
  hitos_fuera: number;
  /** Tareas pendientes sin fecha, o con una que no cabe en el eje. */
  tareas_fuera: number;
  /** Algún día tiene clima. */
  conClima: boolean;
  /** De un tipo que no se cosecha (una planta de colección): sin carril ni cuenta de cosechas, y con el de sus hechos. */
  sinCosecha?: boolean;
  /** Las pestañas a las que llevan los tramos. */
  hrefFases: string;
  hrefGraficas: string;
}

export interface EntradaLineaDeVida {
  cultivo: Pick<Cultivo, "id" | "nombre" | "inicio" | "fin" | "manda" | "estacion_id"> & { estacion_nombre?: string; tipo?: TipoCultivo };
  programaciones: Programacion[];
  /** Del diario, en cualquier orden y sin las de la papelera. */
  anotaciones: (Pick<Anotacion, "id" | "ts" | "tipo" | "texto" | "peso_g" | "cantidad" | "unidad" | "oleada" | keyof CamposMedida> & {
    /** Sus etiquetas, si se han leído: con ellas se reconocen los hechos de una planta de colección. */
    etiquetas?: readonly string[];
  })[];
  estancias: (Pick<EstanciaConNombre, "estacion_id" | "estacion_nombre" | "desde" | "hasta"> & { id?: number })[];
  /**
   * Si mandaba en cada estancia y desde cuándo (`mandosDe`). Sin ellos, solo se sabe de la
   * última estancia (lo que dice `cultivo.manda`).
   */
  mandos?: Pick<Mando, "estancia_id" | "desde" | "manda">[];
  /**
   * Fotos por anotación. La miniatura sale de `GET /cultivos/fotos/<id>?miniatura=1`, salvo
   * que la foto traiga la suya (`mini`, como las de muestra del catálogo).
   */
  fotos?: Map<number, readonly { id: number; mini?: string }[]>;
  tareas?: Pick<Tarea, "id" | "titulo" | "vence" | "hecha_en">[];
  /** Clima del cultivo en `[desde_s, hasta_s)`; sin ella no hay banda de clima. */
  clima?: (desde_s: number, hasta_s: number) => ClimaDia | null;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function corto(texto: string, largo = 120): string {
  const t = texto.trim().replace(/\s+/g, " ");
  return t.length > largo ? `${t.slice(0, largo - 1).trimEnd()}…` : t;
}

/** Nombre corto de una fase a partir del texto de una anotación de fase («Fructificación: Gírgola (programado)» → «Fructificación»). */
function nombreDeAnotacion(texto: string): string {
  return partirTextoFase(texto).nombre;
}

/** La fase de un cambio de receta, con su vuelta y, si se pasa fuera de la caja, diciéndolo. */
function nombreDeFase(p: Pick<Programacion, "fase" | "vuelta" | "fuera">): string {
  return `${etiquetaFase(p.fase!, p.vuelta)}${Number(p.fuera) === 1 ? " (fuera de la caja)" : ""}`;
}

function textoFase(f: Omit<FaseVida, "texto">): string {
  if (f.estado === "actual") {
    return `${f.nombre} · día ${f.dia ?? 1}${f.previstos !== null ? ` de ${f.previstos}` : ""}`;
  }
  if (f.estado === "prevista") return `${f.nombre} · sigue hasta el cambio de fase`;
  if (f.estado === "programada") {
    return `${f.nombre} · programada${f.previstos !== null ? `, ${plural(f.previstos, "día", "días")}` : ""}`;
  }
  return `${f.nombre}${f.dias !== null ? ` · ${plural(f.dias, "día", "días")}` : ""}`;
}

/**
 * Las fases de un cultivo, por orden. Lo ya ocurrido sale de los cambios de fase de su
 * receta (las programaciones con fase que ya han llegado, canceladas aparte: las que se
 * cancelan al adelantar una fase a mano no cuentan) y, antes de la primera, de los cambios
 * de fase anotados en el diario; sin receta, solo del diario. El primer tramo se llama
 * «Inicio» si nada lo nombra. En un cultivo en curso siguen las programadas que aún no han
 * llegado, hasta `hasta_s` (el final del eje) la última si no tiene duración.
 */
export function fasesDeVida(
  cultivo: Pick<Cultivo, "inicio" | "fin">,
  programaciones: Programacion[],
  anotaciones: Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[],
  ahora_s: number,
  zona: string,
): FaseVida[] {
  const enCurso = cultivo.fin === null;
  const tope = Math.max(cultivo.fin ?? ahora_s, cultivo.inicio);
  const vivas = programaciones.filter((p) => p.estado !== "cancelada").sort((a, b) => a.cuando - b.cuando || a.id - b.id);
  const deReceta = vivas.filter((p) => p.fase !== null && p.cuando <= tope);
  const primera = deReceta[0]?.cuando ?? Infinity;
  type Cambio = { t: number; orden: number; nombre: string; origen: "receta" | "diario"; previstos: number | null; aviso: string | null };
  const cambios: Cambio[] = [
    ...anotaciones
      .filter((a) => a.tipo === "fase" && a.ts < primera && (a.ts < tope || a.ts <= cultivo.inicio))
      .map((a) => ({ t: a.ts, orden: a.id, nombre: nombreDeAnotacion(a.texto), origen: "diario" as const, previstos: null, aviso: null })),
    ...deReceta.map((p) => ({
      t: p.cuando,
      orden: p.id,
      nombre: nombreDeFase(p),
      origen: "receta" as const,
      previstos: p.fase_dias,
      aviso:
        Number(p.fuera) === 1
          ? null
          : p.estado === "pendiente"
          ? "sus consignas aún no se han aplicado"
          : p.estado === "fallida"
            ? "sus consignas no se pudieron aplicar"
            : null,
    })),
  ].sort((a, b) => a.t - b.t || (a.origen === b.origen ? a.orden - b.orden : a.origen === "diario" ? -1 : 1));

  type Borrador = Omit<FaseVida, "texto" | "dias" | "dia">;
  const tramos: Borrador[] = [
    { nombre: "Inicio", desde_s: cultivo.inicio, hasta_s: tope, estado: "pasada", origen: "inicio", previstos: null, aviso: null },
  ];
  for (const c of cambios) {
    const actual = tramos[tramos.length - 1];
    const nuevo = { nombre: c.nombre, origen: c.origen, previstos: c.previstos, aviso: c.aviso };
    if (c.t <= actual.desde_s) Object.assign(actual, nuevo);
    else {
      actual.hasta_s = c.t;
      tramos.push({ ...nuevo, desde_s: c.t, hasta_s: tope, estado: "pasada" });
    }
  }
  if (enCurso) tramos[tramos.length - 1].estado = "actual";

  // Lo que viene: las pendientes que aún no han llegado, con o sin nombre de fase.
  const futuras = enCurso ? vivas.filter((p) => p.estado === "pendiente" && p.cuando > tope) : [];
  if (futuras.length > 0) {
    const ultima = tramos[tramos.length - 1];
    tramos.push({ ...ultima, desde_s: tope, hasta_s: futuras[0].cuando, estado: "prevista", aviso: null });
    futuras.forEach((p, i) => {
      const fin = futuras[i + 1]?.cuando ?? sumarDias(p.cuando, p.fase_dias ?? DIAS_FASE_ABIERTA, zona);
      tramos.push({
        nombre: p.fase ? nombreDeFase(p) : p.perfil_nombre,
        desde_s: p.cuando,
        hasta_s: Math.max(fin, p.cuando),
        estado: "programada",
        origen: "receta",
        previstos: p.fase_dias,
        aviso: null,
      });
    });
  }

  // El día de la fase actual, como lo cuenta la tarjeta del cultivo (`lineaDeTiempo`).
  const linea = enCurso ? lineaDeTiempo(programaciones, ahora_s, zona) : null;
  return tramos.map((t) => {
    const transcurridos = diasTranscurridos(t.desde_s, t.hasta_s, zona);
    let dia: number | null = null;
    if (t.estado === "actual") {
      dia = t.origen === "receta" && linea?.actual?.nombre === t.nombre ? linea.actual.dia : transcurridos + 1;
    }
    const sin = {
      ...t,
      dias: t.estado === "programada" ? t.previstos : t.estado === "pasada" ? Math.max(1, transcurridos) : transcurridos,
      dia,
    };
    return { ...sin, texto: textoFase(sin) };
  });
}

/** `AAAA-MM-DD` del último día que toca un tramo `[desde_s, hasta_s)`. */
function ultimoDia(desde_s: number, hasta_s: number, zona: string): string {
  return fechaFormulario(Math.max(desde_s, hasta_s - 1), zona);
}

/**
 * Si mandaba en una estancia `[desde_s, hasta_s)`, por trozos seguidos, con lo apuntado en
 * ella (`mandos`). Lo de antes de la primera fila, o la estancia entera sin filas, vale
 * `sinDato`. Dos trozos seguidos con el mismo valor se juntan.
 */
function trozosDeMando(
  desde_s: number,
  hasta_s: number,
  filas: Pick<Mando, "desde" | "manda">[],
  sinDato: boolean | null,
): { desde_s: number; hasta_s: number; manda: boolean | null }[] {
  const trozos: { desde_s: number; hasta_s: number; manda: boolean | null }[] = [{ desde_s, hasta_s, manda: sinDato }];
  const ordenadas = [...filas].sort((a, b) => Number(a.desde) - Number(b.desde));
  for (const f of ordenadas) {
    const t = Math.max(desde_s, Number(f.desde));
    if (t >= hasta_s && hasta_s > desde_s) continue;
    const manda = Number(f.manda) === 1;
    const ultimo = trozos[trozos.length - 1];
    if (t <= ultimo.desde_s) ultimo.manda = manda;
    else if (ultimo.manda !== manda) {
      ultimo.hasta_s = t;
      trozos.push({ desde_s: t, hasta_s, manda });
    }
  }
  // Un cambio que deja a uno igual que el anterior (al pisar el primero) los junta.
  return trozos.reduce<typeof trozos>((acc, x) => {
    const prev = acc[acc.length - 1];
    if (prev && prev.manda === x.manda) prev.hasta_s = x.hasta_s;
    else acc.push({ ...x });
    return acc;
  }, []);
}

/**
 * Las cajas por las que pasó, por orden: una por estancia (sin estancias, la suya entera),
 * partida en trozos si mientras estuvo en ella pasó a mandar en sus consignas o dejó de hacerlo.
 */
export function cajasDeVida(
  cultivo: EntradaLineaDeVida["cultivo"],
  estancias: EntradaLineaDeVida["estancias"],
  ahora_s: number,
  zona: string,
  mandos?: EntradaLineaDeVida["mandos"],
): CajaVida[] {
  const tope = Math.max(cultivo.fin ?? ahora_s, cultivo.inicio);
  const lista =
    estancias.length > 0
      ? [...estancias].sort((a, b) => a.desde - b.desde)
      : [{ estacion_id: cultivo.estacion_id, estacion_nombre: cultivo.estacion_nombre ?? "su caja", desde: cultivo.inicio, hasta: cultivo.fin }];
  return lista.flatMap((e, i) => {
    const desde_s = Number(e.desde);
    const hasta_s = Math.max(desde_s, e.hasta === null ? tope : Number(e.hasta));
    const id = "id" in e && e.id !== undefined ? Number(e.id) : null;
    const filas = id === null ? [] : (mandos ?? []).filter((m) => Number(m.estancia_id) === id);
    // Sin nada apuntado, de la última se sabe lo de ahora (o lo del cierre); de las demás, no.
    const sinDato = filas.length === 0 && i === lista.length - 1 ? cultivo.manda === 1 : null;
    const trozos = trozosDeMando(desde_s, hasta_s, filas, sinDato);
    return trozos.map((t, j) => ({
      estacion_id: Number(e.estacion_id),
      nombre: e.estacion_nombre,
      estancia: i,
      desde_s: t.desde_s,
      hasta_s: t.hasta_s,
      abierta: e.hasta === null && j === trozos.length - 1,
      manda: t.manda,
      href: enlaceAGraficas({ cultivo: cultivo.id, desde: fechaFormulario(t.desde_s, zona), hasta: ultimoDia(t.desde_s, t.hasta_s, zona) }),
    }));
  });
}

function etiquetaHito(
  a: Pick<Anotacion, "tipo" | "texto" | "peso_g" | "cantidad" | "unidad" | "oleada" | keyof CamposMedida>,
  fotos: number,
  tanda: Termino,
  hecho: HechoPlanta | null = null,
): string {
  const conFotos = fotos > 0 ? ` con ${plural(fotos, "foto", "fotos")}` : "";
  const texto = corto(a.texto);
  if (hecho) {
    const { nombre } = HECHOS_PLANTA[hecho];
    return `${nombre}${conFotos}${texto && texto !== nombre ? `: ${texto}` : ""}`;
  }
  if (a.tipo === "cosecha") {
    const medida = textoMedida(a);
    const oleada = nombreTanda(tanda, a.oleada).toLowerCase();
    return `Cosecha, ${oleada}${medida ? `: ${medida}` : ", sin pesar"}${conFotos}${texto ? ` (${texto})` : ""}`;
  }
  if (a.tipo === "medida") return `${textoMedida(a)}${conFotos}${texto ? ` (${texto})` : ""}`;
  return `${a.tipo === "incidencia" ? "Incidencia" : "Nota"}${conFotos}${texto ? `: ${texto}` : ""}`;
}

/** Nivel de un % en consigna, para el tono de su celda (la altura de la barra dice lo mismo). */
export function nivelClima(pct: number | null): NivelClima {
  if (pct === null) return "sin-dato";
  return pct >= 90 ? "bien" : pct >= 60 ? "regular" : "mal";
}

export const NIVELES_CLIMA: Record<NivelClima, string> = {
  bien: "90 % o más del día en consigna",
  regular: "del 60 al 90 %",
  mal: "menos del 60 %",
  "sin-dato": "sin lecturas",
};

/** «Humedad: 92 % del día en consigna». */
export function textoClima(variable: VariableClima, clima: ClimaDia): string {
  const pct = clima.en_consigna[variable];
  if (pct !== null) return `${NOMBRES_CLIMA[variable]}: ${Math.round(pct)} % del día en consigna`;
  return `${NOMBRES_CLIMA[variable]}: ${clima.recortado ? "sin detalle por minuto (solo quedan medias por hora)" : "sin lecturas"}`;
}

/** Posición de un instante en el eje, en % (de 0 a 100). */
export function posicion(linea: Pick<LineaDeVida, "desde_s" | "hasta_s">, t_s: number): number {
  const p = ((t_s - linea.desde_s) / (linea.hasta_s - linea.desde_s)) * 100;
  return Math.round(Math.min(100, Math.max(0, p)) * 1000) / 1000;
}

/**
 * Los tramos (fases, cajas) en renglones enteros, para el móvil: allí el eje baja con un renglón
 * de 44 px por día (`--toque-min`) y un tramo de unas horas no se tocaría. Cada tramo empieza y
 * acaba en el límite de día más cercano, mide al menos un día y no se monta sobre el anterior
 * (si dos cambian el mismo día, el segundo baja al siguiente). Devuelve, en el orden de
 * `tramos`, dónde empieza y cuánto ocupa, en % del eje como `posicion`.
 */
export function tramosEnRenglones(
  dias: Pick<DiaVida, "desde_s" | "hasta_s">[],
  tramos: { desde_s: number; hasta_s: number }[],
): { i: number; l: number }[] {
  const n = dias.length;
  if (n === 0) return tramos.map(() => ({ i: 0, l: 0 }));
  /** En qué renglón cae un instante, con decimales (0 al principio del eje, `n` al final). */
  const renglon = (t: number) => {
    if (t <= dias[0].desde_s) return 0;
    const k = dias.findIndex((x) => t < x.hasta_s);
    if (k === -1) return n;
    const x = dias[k];
    return k + (t - x.desde_s) / Math.max(1, x.hasta_s - x.desde_s);
  };
  const pct = (k: number) => Math.round((k / n) * 100 * 1000) / 1000;
  const orden = tramos.map((_, j) => j).sort((a, b) => tramos[a].desde_s - tramos[b].desde_s || a - b);
  const salida: { i: number; l: number }[] = new Array(tramos.length);
  let anterior = 0;
  for (const j of orden) {
    const desde = Math.min(n - 1, Math.max(Math.round(renglon(tramos[j].desde_s)), anterior));
    const hasta = Math.min(n, Math.max(Math.round(renglon(tramos[j].hasta_s)), desde + 1));
    salida[j] = { i: pct(desde), l: pct(hasta - desde) };
    anterior = hasta;
  }
  return salida;
}

export function construirLineaDeVida(entrada: EntradaLineaDeVida, ahora_s: number, zona: string): LineaDeVida {
  const { cultivo } = entrada;
  const enCurso = cultivo.fin === null;
  const inicio_s = cultivo.inicio;
  const fin_s = Math.max(cultivo.fin ?? ahora_s, inicio_s);
  const fases = fasesDeVida(cultivo, entrada.programaciones, entrada.anotaciones, ahora_s, zona);
  const cajas = cajasDeVida(cultivo, entrada.estancias, ahora_s, zona, entrada.mandos);
  const hrefDiario = (id: number) => enlaceAnotacion(cultivo.id, id);

  // Hasta dónde puede alargarse el eje por lo que cae fuera de la vida del cultivo.
  const suelo = inicio_s - MARGEN_HITOS_DIAS * DIA_S;
  const techoHitos = fin_s + MARGEN_HITOS_DIAS * DIA_S;
  const techoFuturo = fin_s + MARGEN_FUTURO_DIAS * DIA_S;

  // Las medidas tienen su propia gráfica: aquí solo salen las que llevan foto, como una nota.
  // En un tipo que no se cosecha (una planta de colección) no hay cosechas que marcar, y sus
  // floraciones, trasplantes, podas y divisiones (notas con su etiqueta) tienen carril propio.
  const tipoCultivo = entrada.cultivo.tipo ?? TIPO_POR_DEFECTO;
  const sinCosecha = !seCosecha(tipoCultivo);
  const hechoDe = (a: EntradaLineaDeVida["anotaciones"][number]) =>
    a.tipo === "nota" && tieneHechos(tipoCultivo) && a.etiquetas ? hechoDeEtiquetas(a.etiquetas) : null;
  const candidatos = entrada.anotaciones.filter(
    (a) => a.tipo !== "fase" && (a.tipo !== "cosecha" || !sinCosecha) && (a.tipo !== "medida" || (entrada.fotos?.get(a.id)?.length ?? 0) > 0),
  );
  const hitos: HitoVida[] = candidatos
    .filter((a) => a.ts >= suelo && a.ts <= techoHitos)
    .sort((a, b) => a.ts - b.ts || a.id - b.id)
    .map((a) => {
      const suyas = entrada.fotos?.get(a.id) ?? [];
      const fotos = suyas.length;
      const primera = suyas[0];
      const hecho = hechoDe(a);
      return {
        id: a.id,
        ts: a.ts,
        tipo: hecho ? "hecho" : a.tipo === "medida" ? "nota" : (a.tipo as TipoHito),
        texto: a.texto,
        peso_g: a.peso_g,
        cantidad: a.cantidad,
        unidad: a.unidad,
        oleada: a.oleada,
        fotos,
        foto: primera ? { id: primera.id, mini: primera.mini ?? `/cultivos/fotos/${primera.id}?miniatura=1` } : null,
        etiqueta: etiquetaHito(a, fotos, vocabulario(tipoCultivo).tanda, hecho),
        href: hrefDiario(a.id),
      };
    });

  const hoy0 = inicioDelDia(ahora_s, zona);
  const todas = entrada.tareas ?? [];
  const tareas: TareaVida[] = [];
  for (const t of todas) {
    if (t.hecha_en !== null) {
      if (t.hecha_en < suelo || t.hecha_en > techoHitos) continue;
      tareas.push({ id: t.id, titulo: t.titulo, estado: "hecha", ts: t.hecha_en, etiqueta: `Tarea hecha: ${corto(t.titulo)}`, href: "/tareas#hechas" });
    } else if (t.vence !== null && t.vence >= suelo && t.vence <= (enCurso ? techoFuturo : techoHitos)) {
      const vencida = t.vence < hoy0;
      tareas.push({
        id: t.id,
        titulo: t.titulo,
        estado: vencida ? "vencida" : "pendiente",
        ts: t.vence,
        etiqueta: `Tarea ${vencida ? "vencida" : "pendiente"}: ${corto(t.titulo)}`,
        href: enlaceTarea(t.id),
      });
    }
  }
  tareas.sort((a, b) => a.ts - b.ts || a.id - b.id);
  const pendientes = todas.filter((t) => t.hecha_en === null).length;

  // El eje: del primer al último instante que hay que enseñar, en días enteros.
  const instantes = [...hitos.map((h) => h.ts), ...tareas.map((t) => t.ts)];
  const futuro = fases.filter((f) => f.estado === "programada").map((f) => Math.min(f.hasta_s - 1, techoFuturo));
  const desde_s = inicioDelDia(Math.min(inicio_s, ...instantes), zona);
  const hasta_s = sumarDias(Math.max(fin_s, desde_s, ...instantes, ...futuro), 1, zona);
  // Una fase programada que se pasa del margen se corta en el final del eje.
  for (const f of fases) f.hasta_s = Math.min(f.hasta_s, Math.max(hasta_s, f.desde_s));

  const hrefGraficas = enlaceAGraficas({ cultivo: cultivo.id });
  const dias: DiaVida[] = [];
  const total = Math.max(1, diasTranscurridos(desde_s, hasta_s - 1, zona) + 1);
  for (let i = 0, t = desde_s; t < hasta_s && i < 5000; i++) {
    const siguiente = sumarDias(t, 1, zona);
    const fecha = fechaFormulario(t, zona);
    const dentro = siguiente > inicio_s && t < fin_s;
    const toca = <T extends { desde_s: number; hasta_s: number }>(x: T) =>
      x.desde_s < siguiente && (x.hasta_s > t || (x.hasta_s === x.desde_s && x.desde_s >= t));
    const conClima = dentro && total - i <= DIAS_DE_CLIMA && entrada.clima !== undefined;
    dias.push({
      indice: i,
      fecha,
      desde_s: t,
      hasta_s: siguiente,
      dia: diasTranscurridos(inicio_s, t, zona) + 1,
      futuro: t >= fin_s && enCurso,
      hoy: enCurso && t === hoy0,
      fases: fases.filter(toca),
      cajas: cajas.filter(toca),
      hitos: hitos.filter((h) => h.ts >= t && h.ts < siguiente),
      tareas: tareas.filter((x) => x.ts >= t && x.ts < siguiente),
      clima: conClima ? entrada.clima!(Math.max(t, inicio_s), Math.min(siguiente, fin_s)) : null,
      href: dentro ? enlaceAGraficas({ cultivo: cultivo.id, desde: fecha, hasta: fecha }) : null,
    });
    t = siguiente;
  }

  return {
    cultivo_id: cultivo.id,
    nombre: cultivo.nombre,
    enCurso,
    desde_s,
    hasta_s,
    inicio_s,
    fin_s,
    hoy_s: enCurso && ahora_s >= desde_s && ahora_s < hasta_s ? ahora_s : null,
    dias,
    fases,
    cajas,
    hitos,
    tareas,
    hitos_fuera: candidatos.length - hitos.length,
    tareas_fuera: pendientes - tareas.filter((t) => t.estado !== "hecha").length,
    conClima: dias.some((d) => d.clima !== null),
    ...(sinCosecha ? { sinCosecha: true } : {}),
    hrefFases: enlaceCon(rutaPaginaCultivo(cultivo.id, "fases"), {}, "programadas"),
    hrefGraficas,
  };
}

/** Lo que se guarda el clima de un día ya terminado antes de volver a calcularlo. */
const CLIMA_VALE_S = 600;
/** Días guardados como mucho entre todos los cultivos; al pasarse, se vacía. */
const CLIMA_GUARDADOS = 20_000;

// El clima de un día que ya pasó casi no cambia (solo si llegan lecturas atrasadas), y son
// varias consultas por día: se guarda unos minutos, por base de datos, cultivo, estancias
// y tramo. El día en curso se calcula siempre.
const climaGuardado = new WeakMap<DatabaseSync, Map<string, { caduca: number; clima: ClimaDia }>>();

/** Las anotaciones con sus etiquetas, solo donde hacen falta: en los tipos con hechos propios. */
function conEtiquetas(anotaciones: Anotacion[], tipo: TipoCultivo | undefined, db: DatabaseSync): EntradaLineaDeVida["anotaciones"] {
  if (!tipo || !tieneHechos(tipo)) return anotaciones;
  const etiquetas = etiquetasDe(anotaciones.filter((a) => a.tipo === "nota").map((a) => a.id), db);
  return anotaciones.map((a) => ({ ...a, etiquetas: etiquetas.get(a.id) ?? [] }));
}

/** La línea de vida de un cultivo, con lo que hay en la base. */
export function lineaDeVida(
  cultivo: EntradaLineaDeVida["cultivo"],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): LineaDeVida {
  const filtro = { cultivoId: cultivo.id };
  const estancias = estanciasDe(cultivo.id, db);
  const firma = `${cultivo.id}|${estancias.map((e) => `${e.estacion_id}:${e.desde}:${e.hasta}`).join(",")}`;
  let guardado = climaGuardado.get(db);
  if (!guardado) climaGuardado.set(db, (guardado = new Map()));
  if (guardado.size > CLIMA_GUARDADOS) guardado.clear();
  const calcular = (desde_s: number, hasta_s: number): ClimaDia => {
    const e = estadisticasCultivo(cultivo, desde_s, hasta_s, db);
    return {
      en_consigna: Object.fromEntries(VARIABLES_CLIMA.map((v) => [v, e[v].en_consigna_pct])) as Record<VariableClima, number | null>,
      cobertura_pct: e.cobertura_pct,
      recortado: e.recortado,
    };
  };
  return construirLineaDeVida(
    {
      cultivo,
      programaciones: listarProgramaciones(cultivo.id, db),
      anotaciones: conEtiquetas(listarAnotaciones(cultivo.id, db), cultivo.tipo, db),
      estancias,
      mandos: mandosDe(cultivo.id, db),
      fotos: fotosDeCultivo(cultivo.id, db),
      tareas: [...tareasHechas(filtro, TAREAS_HECHAS, db), ...tareasPendientes(filtro, db)],
      clima: (desde_s, hasta_s) => {
        // Con margen: el recolector guarda cada minuto con algo de retraso.
        if (hasta_s > ahora_s - 3600) return calcular(desde_s, hasta_s);
        const clave = `${firma}|${desde_s}|${hasta_s}`;
        const g = guardado.get(clave);
        if (g && g.caduca > ahora_s) return g.clima;
        const clima = calcular(desde_s, hasta_s);
        guardado.set(clave, { caduca: ahora_s + CLIMA_VALE_S, clima });
        return clima;
      },
    },
    ahora_s,
    zona,
  );
}
