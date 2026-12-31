// Los compañeros de cada caja, leídos de la base: qué cultivos hay dentro, en qué fase de su especie
// está cada uno, si conviven (src/lib/companeros.ts) con el que se quiere meter y qué cambio de fase
// próximo del que manda saca a otro de su límite crítico. Solo lee: ni guarda perfiles ni toca una caja.
//
// Se lee para todas las cajas a la vez, con las mismas consultas sean dos cultivos o cien: la portada
// lo pinta cada pocos segundos (tests/consultas-inicio.test.ts).

import type { DatabaseSync } from "node:sqlite";
import { CONSIGNAS_DE_FABRICA } from "./api-estacion/consignas";
import type { Consignas } from "./api-estacion/tipos";
import { perfilEn } from "./asistente-cultivo";
import { convivencia, type BasePropuesta, type Companero, type Convivencia } from "./companeros";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import type { Especie } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { formatoFecha } from "./fechas";
import { especieDeCultivo, faseDeEspecie } from "./limites-caja";
import { MAGNITUDES_LIMITE, avisosDePerfilEnFase, idealesDe } from "./limites-especie";
import { listarPerfiles, type Perfil } from "./perfiles";
import { programacionesDeCultivos, type Programacion } from "./programaciones";
import { PRIORIDAD, type ElementoQueToca } from "./que-toca";
import { etiquetaFase, fasesDeCultivos, lineaDeTiempo } from "./recetas";
import { rutaSeccion } from "./secciones-estacion";
import { enlaceCon } from "./vista";

type FilaCultivo = Pick<Cultivo, "id" | "nombre" | "especie" | "tipo" | "inicio" | "receta" | "estacion_id" | "manda" | "fuera_desde">;

const COLUMNAS = "c.id, c.nombre, c.especie, c.tipo, c.inicio, c.receta, c.estacion_id, c.manda, c.fuera_desde";

/** Un compañero con los rangos de la fase `i` de su especie, o con lo que falta para saberlos. */
function companero(nombre: string, especie: Especie | null, i: number | null): Companero {
  const fase = especie && i !== null ? (especie.fases[i] ?? null) : null;
  const conRangos =
    fase !== null && MAGNITUDES_LIMITE.some((m) => idealesDe(fase, m).length > 0 || fase.criticos?.[m]?.min != null || fase.criticos?.[m]?.max != null);
  const falta = !especie
    ? "su especie no está en el catálogo"
    : !fase
      ? `no se sabe en qué fase de «${especie.nombre}» está`
      : conRangos
        ? null
        : `la fase «${fase.nombre}» de «${especie.nombre}» no tiene rangos en su ficha`;
  return { nombre, especie: especie?.nombre ?? "", fase: falta ? null : fase, falta };
}

/** Los compañeros de unos cultivos, por su id, en la fase en la que está cada uno ahora. */
function companerosDe(cultivos: readonly FilaCultivo[], ahora_s: number, zona: string, db: DatabaseSync): Map<number, Companero> {
  if (cultivos.length === 0) return new Map();
  const catalogo = catalogoEspecies(db);
  const fases = fasesDeCultivos(cultivos, ahora_s, zona, db);
  const programaciones = programacionesDeCultivos(cultivos.map((c) => c.id), db);
  return new Map(
    cultivos.map((c) => {
      const especie = especieDeCultivo(c, catalogo);
      const i = especie ? faseDeEspecie(especie.fases, fases.get(c.id)!.nombre, perfilEn(programaciones.get(c.id)!, ahora_s)) : null;
      return [c.id, companero(c.nombre, especie, i)];
    }),
  );
}

/** Los compañeros que hay dentro de cada caja (los que pasan una fase fuera no cuentan), por id de caja y de cultivo. */
export function companerosPorCaja(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): Map<number, Map<number, Companero>> {
  const filas = db
    .prepare(`SELECT ${COLUMNAS} FROM cultivos c WHERE c.fin IS NULL AND c.fuera_desde IS NULL ORDER BY c.estacion_id, c.manda DESC, c.inicio, c.id`)
    .all() as unknown as FilaCultivo[];
  const todos = companerosDe(filas, ahora_s, zona, db);
  const porCaja = new Map<number, Map<number, Companero>>();
  for (const f of filas) {
    if (!porCaja.has(f.estacion_id)) porCaja.set(f.estacion_id, new Map());
    porCaja.get(f.estacion_id)!.set(f.id, todos.get(f.id)!);
  }
  return porCaja;
}

/** El compañero que sería un cultivo que ya existe, esté en la caja que esté; `null` si no está en curso. */
export function companeroDeCultivo(id: number, ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): Companero | null {
  const fila = db.prepare(`SELECT ${COLUMNAS} FROM cultivos c WHERE c.id = ? AND c.fin IS NULL`).get(id) as unknown as FilaCultivo | undefined;
  return fila ? companerosDe([fila], ahora_s, zona, db).get(id)! : null;
}

/** El compañero que será un cultivo que aún no existe, en la fase de la receta en la que empieza (`null`, sin receta). */
export function companeroNuevo(
  nuevo: { nombre: string } & Pick<Cultivo, "especie" | "tipo">,
  fase: { nombre: string; perfil: string } | null,
  db: DatabaseSync = dbCompartida(),
): Companero {
  const especie = especieDeCultivo(nuevo, catalogoEspecies(db));
  return companero(nuevo.nombre, especie, especie ? faseDeEspecie(especie.fases, fase?.nombre ?? "", fase?.perfil ?? null) : null);
}

/**
 * Si los que hay en una caja conviven con el que se quiere meter (`mas`), o entre ellos sin él.
 * `null` si no compartirían: no hay nada que decir.
 */
export function convivenciaCon(dentro: ReadonlyMap<number, Companero> | undefined, mas: Companero | null = null): Convivencia | null {
  const todos = [...(dentro?.values() ?? []), ...(mas ? [mas] : [])];
  return todos.length < 2 ? null : convivencia(todos);
}

/**
 * De dónde parte la propuesta de una caja: el perfil que lleva ahora el que manda; si no tiene, las
 * consignas que la web leyó de ella, y si tampoco, las de fábrica.
 */
export function baseDeCaja(
  estacionId: number,
  ahora_s: number,
  leidas: Consignas | null,
  db: DatabaseSync = dbCompartida(),
): BasePropuesta & Pick<Perfil, "luz" | "luz_brillo_pct" | "luces" | "riego_umbral_pct" | "agua"> & { origen: string } {
  const manda = db.prepare("SELECT id FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND fuera_desde IS NULL AND manda = 1").get(estacionId) as { id: number } | undefined;
  const id = manda ? perfilEn(programacionesDeCultivos([manda.id], db).get(manda.id)!, ahora_s) : null;
  const perfil = id ? listarPerfiles(db).find((p) => p.id === id) : undefined;
  if (perfil) {
    const { consignas, noche, luz, luz_brillo_pct, luces, riego_umbral_pct, agua, nombre } = perfil;
    return { consignas, noche, luz, luz_brillo_pct, luces, riego_umbral_pct, agua, origen: `el perfil «${nombre}», que lleva ahora el que manda` };
  }
  const { humedad, co2, temperatura, renovacion } = leidas ?? CONSIGNAS_DE_FABRICA;
  return {
    consignas: { humedad, co2, temperatura, renovacion },
    noche: null,
    luz: null,
    origen: leidas ? "las consignas que tiene ahora la caja" : "los valores de fábrica",
  };
}

/** El panel derecho de /perfiles con un perfil nuevo relleno con la propuesta de una caja. */
export function rutaPropuesta(
  estacionId: number,
  mas: { cultivo: number } | { nombre: string; tipo: string; especie: string; fase: { nombre: string; perfil: string } | null } | null = null,
): string {
  const extra =
    mas === null
      ? {}
      : "cultivo" in mas
        ? { con: String(mas.cultivo) }
        : { con_nombre: mas.nombre || undefined, con_tipo: mas.tipo, con_especie: mas.especie, con_fase: mas.fase?.nombre, con_perfil: mas.fase?.perfil };
  return enlaceCon("/perfiles", { panel: "nuevo-perfil", convivencia: String(estacionId), ...extra });
}

// ------------------------------------------------------------ avisos antes de un cambio de fase

/** Con cuántos días de antelación se avisa de un cambio que perjudica a un compañero. */
export const DIAS_AVISO_COMPANERO = 5;

/** Un cambio programado del que manda que deja a otro cultivo de la caja fuera de su límite crítico. */
export interface AvisoCompanero {
  programacion: number;
  /** Segundos Unix del cambio. */
  cuando: number;
  estacion: { id: number; nombre: string };
  manda: { id: number; nombre: string };
  /** «a la fase «Fructificación»» o «al perfil «X»». */
  a: string;
  cultivo: { id: number; nombre: string };
  /** Las frases con las cifras, una por límite. */
  motivos: string[];
}

/**
 * Los cambios programados de los que mandan, de `ahora_s` a `hasta_s`, que dejan a un compañero fuera
 * de su límite crítico: el perfil que llega (su consigna ± banda, de día y de noche) frente a la fase
 * en la que estará el compañero ese día. Una fase que se pasa fuera de la caja no le cambia nada.
 */
export function avisosDeCompaneros(ahora_s: number, hasta_s: number, zona: string, db: DatabaseSync = dbCompartida()): AvisoCompanero[] {
  const cultivos = db
    .prepare(
      `SELECT ${COLUMNAS}, e.nombre AS estacion_nombre FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id
        WHERE c.fin IS NULL AND c.estacion_id IN (SELECT estacion_id FROM cultivos WHERE fin IS NULL GROUP BY estacion_id HAVING COUNT(*) > 1)
        ORDER BY c.estacion_id, c.manda DESC, c.inicio, c.id`,
    )
    .all() as unknown as (FilaCultivo & { estacion_nombre: string })[];
  if (cultivos.length === 0) return [];
  const programaciones = programacionesDeCultivos(cultivos.map((c) => c.id), db);
  const proximos = (id: number): Programacion[] =>
    programaciones
      .get(id)!
      .filter((p) => p.estado === "pendiente" && p.cuando > ahora_s && p.cuando <= hasta_s && Number(p.fuera) !== 1)
      .sort((a, b) => a.cuando - b.cuando || a.id - b.id);
  const conCambio = cultivos.filter((c) => c.manda === 1 && c.fuera_desde === null && proximos(c.id).length > 0);
  if (conCambio.length === 0) return [];
  const catalogo = catalogoEspecies(db);
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p]));
  const ahora = fasesDeCultivos(cultivos, ahora_s, zona, db);

  return conCambio.flatMap((manda) =>
    proximos(manda.id).flatMap((p) => {
      const perfil = perfiles.get(p.perfil);
      if (!perfil) return [];
      return cultivos
        .filter((c) => c.estacion_id === manda.estacion_id && c.id !== manda.id)
        .flatMap((c): AvisoCompanero[] => {
          // Su fase ese día: la de su receta o, sin ella, en la que está ahora.
          const suyas = programaciones.get(c.id)!;
          const entonces = lineaDeTiempo(suyas, p.cuando, zona)?.actual ?? null;
          if (entonces ? entonces.fuera : c.fuera_desde !== null) return [];
          const especie = especieDeCultivo(c, catalogo);
          const i = especie ? faseDeEspecie(especie.fases, entonces?.nombre ?? ahora.get(c.id)!.nombre, perfilEn(suyas, p.cuando)) : null;
          if (!especie || i === null) return [];
          const motivos = avisosDePerfilEnFase(perfil, especie.fases[i], c.nombre).map((a) => a.texto);
          if (motivos.length === 0) return [];
          return [
            {
              programacion: p.id,
              cuando: p.cuando,
              estacion: { id: c.estacion_id, nombre: c.estacion_nombre },
              manda: { id: manda.id, nombre: manda.nombre },
              a: p.fase !== null ? `a la fase «${etiquetaFase(p.fase, p.vuelta)}» (perfil «${perfil.nombre}»)` : `al perfil «${perfil.nombre}»`,
              cultivo: { id: c.id, nombre: c.nombre },
              motivos,
            },
          ];
        });
    }),
  );
}

export const tituloAvisoCompanero = (a: AvisoCompanero): string => `«${a.cultivo.nombre}» quedará fuera de su límite crítico`;

/** «El 4 ene, «Orquídea», que manda, pasa a la fase «Reposo» (perfil «Frío»). «Helecho», fase…». */
export function detalleAvisoCompanero(a: AvisoCompanero, zona: string): string {
  return `El ${formatoFecha("corta", zona).format(new Date(a.cuando * 1000))}, «${a.manda.nombre}», que manda en la caja, pasa ${a.a}. ${a.motivos.join(" ")}`;
}

/** Los avisos de los próximos días para «Qué toca ahora»: de cada compañero, solo el primer cambio que le perjudica. */
export function elementosCompaneros(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): ElementoQueToca[] {
  const vistos = new Set<number>();
  return avisosDeCompaneros(ahora_s, ahora_s + DIAS_AVISO_COMPANERO * 86_400, zona, db)
    .sort((a, b) => a.cuando - b.cuando)
    .flatMap((a) => {
      if (vistos.has(a.cultivo.id)) return [];
      vistos.add(a.cultivo.id);
      return [
        {
          clave: `${a.estacion.id}:companero:${a.programacion}:${a.cultivo.id}`,
          tipo: "aviso" as const,
          gravedad: "aviso" as const,
          prioridad: PRIORIDAD.aviso,
          titulo: tituloAvisoCompanero(a),
          detalle: detalleAvisoCompanero(a, zona),
          caja: a.estacion,
          desde: null,
          tarea: null,
          vencida: false,
          ir: { href: rutaSeccion(a.estacion.id, "cultivo"), texto: "Ir a la caja" },
          apuntar: null,
        },
      ];
    });
}

/** Es de lo que vendrá, no de cómo está la caja: no cuenta en su tesela. */
export const esAvisoCompanero = (e: Pick<ElementoQueToca, "clave">): boolean => /^\d+:companero:/.test(e.clave);
