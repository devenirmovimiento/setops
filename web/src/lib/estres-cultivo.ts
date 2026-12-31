// Horas fuera de rango de un cultivo: cuánto tiempo, y cuánto, se alejó el clima de lo que prefiere
// su especie (el ideal) y de lo que la daña (el crítico) en cada fase, y en qué episodios. Responde a
// «¿por qué se ha estropeado?», que ni las medias ni el tiempo en consigna dicen: una caja puede
// clavar una consigna equivocada.
//
// Sigue sus estancias (src/lib/cultivos.ts): cada trozo sale de la caja en la que estaba, y el que
// pasó fuera de ella no se mide. Cada fase se compara con la suya de la especie, casada como en la
// alerta de límite crítico (src/lib/limites-caja.ts); si no se sabe cuál es, ese tiempo se dice
// aparte. La cuenta es de src/lib/tiempo-en-rango.ts, y lo que falta es «sin datos», nunca bien.
//
// Los límites son los que la ficha de la especie dice hoy, también para lo ya vivido.
//
// Un episodio se mide contra el crítico y, por el lado en que la especie no dice crítico, contra el
// ideal. Qué pasaba en la caja sale de su registro de eventos, de las paradas de la web y de los huecos.

import type { DatabaseSync } from "node:sqlite";
import { PAUSA_MAXIMA_S } from "./api-estacion/pausa";
import { CODIGO_SIN_AGUA, CODIGO_SIN_EFECTO, IDS_SENSOR_OPCIONAL, IDS_SENSOR_PLACA, ORIGEN_BANDEJA, ORIGEN_BUS, ORIGEN_DEPOSITO } from "./api-estacion/tipos";
import { perfilEn } from "./asistente-cultivo";
import { conCiclo, tramoEn } from "./ciclo";
import { soloDiaYNoche } from "./tramos";
import { fechaFormulario, type Anotacion, type Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { duracion } from "./duracion";
import type { Especie, FaseEspecie } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { fasesCultivo, tramosCultivo, type FaseCultivo } from "./estadisticas";
import { enlaceAGraficas } from "./explorador";
import { especieDeCultivo, faseDeEspecie } from "./limites-caja";
import { MAGNITUDES_LIMITE, idealesDe, type MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { buscarPerfil } from "./perfiles";
import { listarProgramaciones } from "./programaciones";
import { HUECO_EPISODIO_S, juntarTiempos, unirEpisodios, type EpisodioFuera, type LadoRango, type LimitesRango, type TiempoEnRango } from "./tiempo-en-rango";
import { episodiosDeRango, medirRango } from "./tiempo-en-rango-datos";
import { zonaHoraria } from "./zona-horaria";

export type NivelLimite = "ideal" | "critico";

/** Lo que una magnitud estuvo fuera de cada uno de los dos rangos; `null`, la especie no lo dice. */
export interface EstresVariable {
  magnitud: MagnitudLimite;
  ideal: TiempoEnRango | null;
  critico: TiempoEnRango | null;
  /** Por qué lados dice la especie un crítico: del que no, no se sabe. */
  lados_criticos: Record<LadoRango, boolean>;
}

export interface EstresFase {
  fase: FaseCultivo;
  /** La fase de su especie con la que se compara; `null` si no se sabe cuál es. */
  de_especie: string | null;
  variables: EstresVariable[];
}

export type ClaseCausa = "corte" | "sensor" | "agua" | "actuador" | "pausa" | "servicio" | "reinicio" | "maximo" | "web" | "hueco" | "otro";

export const NOMBRE_CAUSA: Record<ClaseCausa, string> = {
  corte: "Sin conexión",
  sensor: "Sensor caído",
  agua: "Sin agua",
  actuador: "Actuador sin efecto",
  pausa: "En pausa",
  servicio: "Fuera de servicio",
  reinicio: "Reinicio de la placa",
  maximo: "Tiempo máximo",
  web: "Web parada",
  hueco: "Hueco de datos",
  otro: "Fallo",
};

/** Algo que pasaba en la caja durante un episodio o justo antes. */
export interface CausaEpisodio {
  clase: ClaseCausa;
  /** Lo que dice el registro de la caja. */
  texto: string;
  desde_s: number;
}

export interface EpisodioCultivo extends EpisodioFuera {
  magnitud: MagnitudLimite;
  /** Contra qué límite se mide. */
  nivel: NivelLimite;
  estacion_id: number;
  estacion_nombre: string;
  /** La fase del cultivo en la que empezó. */
  fase: string;
  /** Vacío: nada anotado en la caja. */
  causas: CausaEpisodio[];
  /** La gráfica de esa magnitud en ese rato. */
  href: string;
}

export interface EstresCultivo {
  /** Por qué no hay nada que contar: su especie no está en el catálogo, no dice límites, o aún no ha empezado. */
  motivo: "sin-especie" | "sin-limites" | "sin-empezar" | null;
  especie: string | null;
  fases: EstresFase[];
  total: EstresVariable[];
  /** Los peores primero (los del crítico delante), como mucho `MAXIMO_EPISODIOS`. */
  episodios: EpisodioCultivo[];
  /** Cuántos hay en total, y cuántos más no se listan por breves (`MINIMO_EPISODIO_S`). */
  total_episodios: number;
  breves: number;
  /** Tiempo en fases que no casan con ninguna de la especie, o que no dicen límites. */
  sin_limites_s: number;
  /** Tiempo fuera de la caja (una fase de reposo en otro sitio): no se mide. */
  fuera_de_caja_s: number;
  /** Parte sale de los resúmenes por hora. */
  aproximado: boolean;
  /** La especie pide otra temperatura de noche y no se sabe de qué hora a qué hora lo es: vale la de las dos. */
  noche_sin_horas: boolean;
}

export const MAXIMO_EPISODIOS = 30;
/** Fuera menos de esto no se lista (sí se cuenta en las horas): abrir la puerta no es un episodio. */
export const MINIMO_EPISODIO_S: Record<NivelLimite, number> = { critico: 5 * 60, ideal: 30 * 60 };
/** Lo que pasó hasta una hora antes de empezar todavía puede ser la causa. */
const ANTES_S = 3_600;

type CultivoMedible = Pick<Cultivo, "id" | "estacion_id" | "especie" | "tipo" | "inicio" | "fin">;
type AnotacionFase = Pick<Anotacion, "id" | "ts" | "tipo" | "texto">;

const dice = (l: LimitesRango | null): l is LimitesRango => l !== null && (l.min !== null || l.max !== null);
const faseConLimites = (f: FaseEspecie): boolean => MAGNITUDES_LIMITE.some((m) => idealesDe(f, m).length > 0 || dice(f.criticos?.[m] ?? null));

/** ¿Dice su especie algún límite con el que comparar? Sin tocar las lecturas: para saber si la sección sale. */
export function tieneConQueComparar(cultivo: Pick<Cultivo, "especie" | "tipo">, catalogo: readonly Especie[] = catalogoEspecies()): boolean {
  return especieDeCultivo(cultivo, catalogo)?.fases.some(faseConLimites) ?? false;
}

interface Intervalo {
  desde: number;
  hasta: number;
}

/** El ideal de una magnitud a lo largo de un intervalo: uno solo o, si la noche pide otra temperatura, por tramos. */
function idealesEn(
  f: FaseEspecie,
  m: MagnitudLimite,
  { desde, hasta }: Intervalo,
  noche: { dia_desde_min: number; noche_desde_min: number } | null,
  zona: string,
): (Intervalo & { limites: LimitesRango })[] {
  const ideales = idealesDe(f, m);
  if (ideales.length === 0) return [];
  const deDia = ideales.find((i) => i.tramo !== "noche")?.rango ?? null;
  const deNoche = ideales.find((i) => i.tramo === "noche")?.rango ?? null;
  if (!deNoche) return [{ desde, hasta, limites: deDia! }];
  if (!noche) {
    const todos = ideales.map((i) => i.rango);
    return [{ desde, hasta, limites: { min: Math.min(...todos.map((r) => r.min)), max: Math.max(...todos.map((r) => r.max)) } }];
  }
  const tramos: (Intervalo & { limites: LimitesRango })[] = [];
  for (let d = desde; d < hasta; ) {
    const t = tramoEn(noche, d, zona);
    const h = Math.max(d + 60, Math.min(hasta, t.fin));
    const limites = t.tramo === "noche" ? deNoche : deDia;
    if (limites) tramos.push({ desde: d, hasta: Math.min(h, hasta), limites });
    d = h;
  }
  return tramos;
}

type EpisodioSuelto = EpisodioFuera & Pick<EpisodioCultivo, "magnitud" | "nivel" | "estacion_id" | "fase">;

/** Lo grave que es: el crítico delante, y dentro de cada nivel lo acumulado en márgenes de su magnitud, que así se comparan. */
function gravedad(e: EpisodioSuelto): number {
  return e.acumulado / REGISTRO_MAGNITUDES[e.magnitud].regla.margen + (e.nivel === "critico" ? 1e9 : 0);
}

/** Las horas fuera de rango de un cultivo, del inicio al cierre o a `ahora_s`. */
export function estresCultivo(
  cultivo: CultivoMedible,
  anotaciones: readonly AnotacionFase[],
  ahora_s: number,
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
  catalogo: readonly Especie[] = catalogoEspecies(db),
): EstresCultivo {
  const especie = especieDeCultivo(cultivo, catalogo);
  const r: EstresCultivo = {
    motivo: null,
    especie: especie?.nombre ?? null,
    fases: [],
    total: [],
    episodios: [],
    total_episodios: 0,
    breves: 0,
    sin_limites_s: 0,
    fuera_de_caja_s: 0,
    aproximado: false,
    noche_sin_horas: false,
  };
  if (!especie) return { ...r, motivo: "sin-especie" };
  if (!especie.fases.some(faseConLimites)) return { ...r, motivo: "sin-limites" };
  // Hasta el minuto cerrado: el que corre aún no tiene por qué tener su lectura.
  const ahora = Math.floor(ahora_s / 60) * 60;
  const fases = fasesCultivo(cultivo, [...anotaciones], ahora);
  if (fases.length === 0) return { ...r, motivo: "sin-empezar" };

  const [inicio, fin] = [Math.floor(cultivo.inicio), Math.floor(fases[fases.length - 1].hasta_s)];
  // Las estancias del cultivo entero, y no las de cada fase: una fase pasada fuera de la caja no tiene
  // ninguna, y no debe tomar el clima de la caja.
  const tramos = tramosCultivo(cultivo, inicio, fin, db);
  r.fuera_de_caja_s = Math.max(0, fin - inicio - tramos.reduce((s, t) => s + (t.hasta_s - t.desde_s), 0));
  const programaciones = listarProgramaciones(cultivo.id, db);
  const sueltos: EpisodioSuelto[] = [];

  for (const fase of fases) {
    const perfil = perfilEn(programaciones, fase.desde_s);
    const i = faseDeEspecie(especie.fases, fase.nombre, perfil);
    const suya = i === null ? null : especie.fases[i];
    const intervalos = tramos.flatMap((t) => {
      const [desde, hasta] = [Math.max(t.desde_s, Math.floor(fase.desde_s)), Math.min(t.hasta_s, Math.floor(fase.hasta_s))];
      return hasta > desde ? [{ estacion_id: t.estacion_id, desde, hasta }] : [];
    });
    if (!suya || !faseConLimites(suya)) {
      r.sin_limites_s += intervalos.reduce((s, x) => s + (x.hasta - x.desde), 0);
      r.fases.push({ fase, de_especie: suya?.nombre ?? null, variables: [] });
      continue;
    }
    const delPerfil = suya.temperatura_noche && perfil ? buscarPerfil(perfil, db) : null;
    // El ideal de noche es de la especie: cuenta la noche del perfil, no sus tramos de más.
    const noche = conCiclo(delPerfil) ? soloDiaYNoche(delPerfil.noche) : null;
    if (suya.temperatura_noche && !noche && intervalos.length > 0) r.noche_sin_horas = true;

    const variables = MAGNITUDES_LIMITE.flatMap((magnitud): EstresVariable[] => {
      const critico = suya.criticos?.[magnitud] ?? null;
      const medidos: Record<NivelLimite, TiempoEnRango[]> = { ideal: [], critico: [] };
      const medir = (nivel: NivelLimite, estacion: number, x: Intervalo, limites: LimitesRango) => {
        const t = medirRango(estacion, magnitud, limites, x.desde, x.hasta, ahora, db);
        if (t) medidos[nivel].push(t);
      };
      const buscar = (nivel: NivelLimite, estacion_id: number, x: Intervalo, limites: LimitesRango) => {
        if (!dice(limites)) return;
        for (const e of episodiosDeRango(estacion_id, magnitud, limites, x.desde, x.hasta, ahora, db)) {
          sueltos.push({ ...e, magnitud, nivel, estacion_id, fase: fase.nombre });
        }
      };
      for (const { estacion_id, ...x } of intervalos) {
        if (dice(critico)) {
          const limites = { min: critico.min, max: critico.max };
          medir("critico", estacion_id, x, limites);
          buscar("critico", estacion_id, x, limites);
        }
        for (const { limites, ...trozo } of idealesEn(suya, magnitud, x, noche, zona)) {
          medir("ideal", estacion_id, trozo, limites);
          // Solo por el lado del que no se sabe el crítico: si no, saldría dos veces.
          buscar("ideal", estacion_id, trozo, {
            min: critico?.min == null ? limites.min : null,
            max: critico?.max == null ? limites.max : null,
          });
        }
      }
      const v = {
        magnitud,
        ideal: juntarTiempos(medidos.ideal),
        critico: juntarTiempos(medidos.critico),
        lados_criticos: { debajo: critico?.min != null, encima: critico?.max != null },
      };
      return v.ideal || v.critico ? [v] : [];
    });
    r.fases.push({ fase, de_especie: suya.nombre, variables });
  }

  r.total = MAGNITUDES_LIMITE.flatMap((magnitud): EstresVariable[] => {
    const suyas = r.fases.flatMap((f) => f.variables.filter((v) => v.magnitud === magnitud));
    const de = (nivel: NivelLimite) => juntarTiempos(suyas.flatMap((v) => v[nivel] ?? []));
    const lados_criticos = { debajo: suyas.some((v) => v.lados_criticos.debajo), encima: suyas.some((v) => v.lados_criticos.encima) };
    return suyas.length === 0 ? [] : [{ magnitud, ideal: de("ideal"), critico: de("critico"), lados_criticos }];
  });
  r.aproximado = r.total.some((v) => v.ideal?.aproximado || v.critico?.aproximado);

  // Un cambio de fase o de día a noche no parte un episodio: se juntan los de la misma caja, magnitud y nivel.
  const grupos = Map.groupBy(sueltos, (e) => `${e.estacion_id}:${e.magnitud}:${e.nivel}`);
  const episodios = [...grupos.values()].flatMap((g) => unirEpisodios(g) as EpisodioSuelto[]);
  const largos = episodios.filter((e) => e.fuera_s >= MINIMO_EPISODIO_S[e.nivel]);
  r.breves = episodios.length - largos.length;
  r.total_episodios = largos.length;
  largos.sort((a, b) => gravedad(b) - gravedad(a) || a.desde_s - b.desde_s);
  const nombres = new Map((db.prepare("SELECT id, nombre FROM estaciones").all() as { id: number; nombre: string }[]).map((e) => [Number(e.id), e.nombre]));
  const sucesos = new Map<number, Suceso[]>();
  r.episodios = largos.slice(0, MAXIMO_EPISODIOS).map((e) => {
    let suyos = sucesos.get(e.estacion_id);
    if (!suyos) sucesos.set(e.estacion_id, (suyos = sucesosDeCaja(e.estacion_id, inicio, fin, db)));
    return {
      ...e,
      estacion_nombre: nombres.get(e.estacion_id) ?? "",
      causas: causasDe(e, suyos, inicio, fin, db),
      href: enlaceEpisodio(cultivo.id, e, inicio, fin, zona),
    };
  });
  return r;
}

/** La gráfica de la magnitud del episodio, acercada a ese rato y a lo de alrededor. */
function enlaceEpisodio(cultivoId: number, e: EpisodioSuelto, inicio: number, fin: number, zona: string): string {
  const margen = Math.max(3_600, Math.round((e.hasta_s - e.desde_s) / 2));
  const zoom = { desde_s: Math.max(inicio, e.desde_s - margen), hasta_s: Math.min(fin, e.hasta_s + margen) };
  return enlaceAGraficas({
    cultivo: cultivoId,
    magnitudes: [e.magnitud],
    desde: fechaFormulario(zoom.desde_s, zona),
    hasta: fechaFormulario(zoom.hasta_s, zona),
    zoom,
  });
}

// ------------------------------------------------------------ qué pasaba en la caja

/** Algo que pasó en una caja, de `desde_s` a `hasta_s` (`null`: sigue). */
interface Suceso {
  clase: ClaseCausa;
  /** Los que se repiten (el mismo sensor, la misma salida) salen una vez. */
  clave: string;
  texto: string;
  desde_s: number;
  hasta_s: number | null;
}

const SENSORES = new Set<string>([...IDS_SENSOR_PLACA, ...IDS_SENSOR_OPCIONAL, ORIGEN_BUS].filter((s) => s !== ORIGEN_DEPOSITO && s !== ORIGEN_BANDEJA));

/** Principio y fin de lo que dura, y cómo se llama. Los fallos van aparte: hay uno por sensor. */
const PAREJAS: Record<string, { fin: string; clase: ClaseCausa }> = {
  desconexion: { fin: "reconexion", clase: "corte" },
  pausa: { fin: "pausa_fin", clase: "pausa" },
  fuera_de_servicio: { fin: "en_servicio", clase: "servicio" },
};
const SUELTOS: Record<string, ClaseCausa> = { reinicio: "reinicio", tiempo_maximo: "maximo" };
const TIPOS = [...Object.entries(PAREJAS).flatMap(([a, p]) => [a, p.fin]), ...Object.keys(SUELTOS), "fallo_sensor_inicio", "fallo_sensor_fin"];

function claseDeFallo(sensor: string, codigo: string): ClaseCausa {
  if (codigo === CODIGO_SIN_AGUA) return "agua";
  if (codigo === CODIGO_SIN_EFECTO) return "actuador";
  return SENSORES.has(sensor) ? "sensor" : "otro";
}

/** Lo que pasó en una caja que toca `[desde_s, hasta_s]`, de su registro de eventos y de las paradas de la web. */
function sucesosDeCaja(estacionId: number, desde_s: number, hasta_s: number, db: DatabaseSync): Suceso[] {
  // Desde el principio del registro: un fuera de servicio de hace un mes puede seguir.
  const eventos = db
    .prepare(
      `SELECT ts, tipo, mensaje, json_extract(datos, '$.sensor') AS sensor, json_extract(datos, '$.codigo') AS codigo, json_extract(datos, '$.actuador') AS actuador
         FROM eventos WHERE estacion_id = ? AND ts <= ? AND tipo IN (SELECT value FROM json_each(?)) ORDER BY ts, id`,
    )
    .all(estacionId, hasta_s, JSON.stringify(TIPOS)) as { ts: number; tipo: string; mensaje: string; sensor: string | null; codigo: string | null; actuador: string | null }[];
  const sucesos: Suceso[] = [];
  const abiertos = new Map<string, Suceso>();
  const abrir = (clave: string, s: Omit<Suceso, "clave" | "hasta_s">) => {
    const nuevo: Suceso = { ...s, clave, hasta_s: null };
    // Otro principio sin su fin: el anterior acabó sin que la web lo viera, como mucho aquí.
    cerrar(clave, s.desde_s);
    abiertos.set(clave, nuevo);
    sucesos.push(nuevo);
  };
  const cerrar = (clave: string, ts: number) => {
    const s = abiertos.get(clave);
    if (s) s.hasta_s = ts;
    abiertos.delete(clave);
  };
  const fines = new Map(Object.entries(PAREJAS).map(([tipo, p]) => [p.fin, tipo]));
  for (const e of eventos) {
    const { ts, tipo, mensaje: texto } = e;
    const deFallo = `fallo:${e.sensor}:${e.codigo}`;
    if (tipo === "fallo_sensor_inicio") abrir(deFallo, { clase: claseDeFallo(e.sensor ?? "", e.codigo ?? ""), texto, desde_s: ts });
    else if (tipo === "fallo_sensor_fin") cerrar(deFallo, ts);
    else if (PAREJAS[tipo]) abrir(tipo, { clase: PAREJAS[tipo].clase, texto, desde_s: ts });
    else if (fines.has(tipo)) cerrar(fines.get(tipo)!, ts);
    else sucesos.push({ clase: SUELTOS[tipo], clave: `${tipo}:${e.actuador ?? ""}`, texto, desde_s: ts, hasta_s: ts });
  }
  // Lo que se quedó sin fin porque la web se reinició entretanto acaba, como mucho, en la primera
  // lectura normal que lo desmiente.
  const primeraLectura = db.prepare("SELECT MIN(ts) AS t FROM lecturas WHERE estacion_id = ? AND ts > ? AND origen IS NULL");
  const primeraSinFallos = db.prepare("SELECT MIN(ts) AS t FROM lecturas WHERE estacion_id = ? AND ts > ? AND origen IS NULL AND fallos = 0");
  for (const [clave, s] of abiertos) {
    if (s.clase === "pausa") s.hasta_s = s.desde_s + PAUSA_MAXIMA_S;
    else if (s.clase === "corte") s.hasta_s = (primeraLectura.get(estacionId, s.desde_s) as { t: number | null }).t;
    else if (clave.startsWith("fallo:")) s.hasta_s = (primeraSinFallos.get(estacionId, s.desde_s) as { t: number | null }).t;
  }
  const paradas = db
    .prepare(
      `SELECT mensaje, json_extract(datos, '$.desde') AS desde, json_extract(datos, '$.hasta') AS hasta FROM sucesos_web
        WHERE tipo = 'parada' AND ts >= ? AND json_extract(datos, '$.desde') <= ? ORDER BY ts`,
    )
    .all(desde_s - ANTES_S, hasta_s) as { mensaje: string; desde: number; hasta: number }[];
  for (const p of paradas) sucesos.push({ clase: "web", clave: "web", texto: p.mensaje, desde_s: p.desde, hasta_s: p.hasta });
  return sucesos.filter((s) => s.hasta_s === null || s.hasta_s >= desde_s - ANTES_S);
}

/** Lo que pasaba durante el episodio o hasta una hora antes, y los huecos de datos que lo tocan. */
function causasDe(e: EpisodioFuera & { estacion_id: number }, sucesos: readonly Suceso[], inicio: number, fin: number, db: DatabaseSync): CausaEpisodio[] {
  const causas = new Map<string, CausaEpisodio>();
  for (const s of sucesos) {
    if (s.desde_s > e.hasta_s || (s.hasta_s !== null && s.hasta_s < e.desde_s - ANTES_S)) continue;
    if (!causas.has(s.clave)) causas.set(s.clave, { clase: s.clase, texto: s.texto, desde_s: s.desde_s });
  }
  // De los resúmenes por hora no se sabe en qué minuto falta un dato.
  if (!e.aproximado) {
    const antes = (db.prepare("SELECT MAX(ts) AS t FROM lecturas WHERE estacion_id = ? AND ts < ?").get(e.estacion_id, e.desde_s) as { t: number | null }).t;
    const despues = (db.prepare("SELECT MIN(ts) AS t FROM lecturas WHERE estacion_id = ? AND ts >= ?").get(e.estacion_id, e.hasta_s) as { t: number | null }).t;
    const hueco = (desde: number, hasta: number, donde: string) => {
      if (hasta - desde > HUECO_EPISODIO_S) causas.set(`hueco:${donde}`, { clase: "hueco", texto: `${duracion(hasta - desde)} sin lecturas justo ${donde}`, desde_s: desde });
    };
    // Solo lo que falta mientras el cultivo estaba en marcha.
    hueco(antes === null ? inicio : Math.max(inicio, antes + 60), e.desde_s, "antes");
    hueco(e.hasta_s, Math.min(fin, despues ?? fin), "después");
  }
  return [...causas.values()].sort((a, b) => a.desde_s - b.desde_s);
}

// ------------------------------------------------------------ caché de la página

const global_ = globalThis as unknown as { __setopsCacheEstres?: Map<number, { firma: string; valor: EstresCultivo }> };

/**
 * `estresCultivo` para la página de un cultivo, que se refresca cada 5 s: se recalcula como mucho
 * una vez por minuto, o antes si cambian sus fases, su caja o la ficha de su especie.
 */
export function estresCultivoEnCache(cultivo: CultivoMedible, anotaciones: readonly AnotacionFase[], ahora_s: number, zona: string): EstresCultivo {
  const cache = (global_.__setopsCacheEstres ??= new Map());
  const catalogo = catalogoEspecies();
  const fases = anotaciones.filter((a) => a.tipo === "fase").map((a) => [a.id, a.ts, a.texto]);
  const { id, estacion_id, especie, tipo, inicio, fin } = cultivo;
  const firma = JSON.stringify([Math.floor(ahora_s / 60), estacion_id, especie, tipo, inicio, fin, zona, fases, especieDeCultivo(cultivo, catalogo)?.fases]);
  const previo = cache.get(id);
  if (previo?.firma === firma) return previo.valor;
  const valor = estresCultivo(cultivo, anotaciones, ahora_s, zona, dbCompartida(), catalogo);
  if (cache.size >= 50) cache.clear();
  cache.set(id, { firma, valor });
  return valor;
}

/** Olvida lo calculado: al restablecer el histórico (src/lib/restablecer.ts). */
export function olvidarEstresEnCache(): void {
  global_.__setopsCacheEstres?.clear();
}
