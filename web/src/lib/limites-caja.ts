// Los límites críticos que valen ahora en una caja: los de la fase en curso de cada cultivo que
// tiene dentro, mande o no, según su especie (src/lib/limites-especie.ts). Los mira la alerta grave
// `limite_critico` (src/lib/alertas.ts), que no depende de la consigna ni de que la caja regule. El que
// está fuera de la caja (`fuera_desde`: un reposo en la ventana) no cuenta: su clima no es el de ella.
//
// La especie de un cultivo se busca por su texto, como en el resto de la web. Su fase en curso se
// casa con una de las de la especie por el nombre (sin la vuelta: «Fructificación, 2.ª vuelta» es
// «Fructificación»); si no coincide, por el perfil que lleva, si solo una fase lo sugiere; y si la
// especie tiene una sola fase, es esa. Si no se sabe en cuál está, no se vigila nada: los límites
// de otra fase darían una alarma falsa. Con el mismo criterio, la luz diaria que piden
// (`luzPedidaEnCaja`), que mira el aviso `dli_fuera`, y los límites del agua (`criticosDeAguaDeCaja`),
// que mira el aviso `agua_critica` con lo que miden las sondas de pH y de conductividad.

import type { DatabaseSync } from "node:sqlite";
import { perfilActual } from "./asistente-cultivo";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEspecie, normalizarEspecie, type Especie, type FaseEspecie, type Rango } from "./especies";
import { MAGNITUDES_AGUA, MAGNITUDES_LIMITE, esMagnitudAgua, topesDe, type Critico, type MagnitudAgua, type MagnitudCritica, type MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { vpd_kPa } from "./psicrometria";
import { faseDelCultivo } from "./recetas";
import { zonaHoraria } from "./zona-horaria";

/** El límite crítico de una magnitud para los cultivos de una caja que comparten especie y fase. */
export interface CriticoDeCaja<M extends MagnitudCritica = MagnitudLimite> {
  /** `<magnitud>:<especie>:<posición de la fase>`: la clave de su alerta. */
  clave: string;
  magnitud: M;
  critico: Critico;
  fase: string;
  cultivos: { id: number; nombre: string }[];
}

/** La fase de una especie en la que está un cultivo (posición, desde 0), o `null` si no se sabe. */
export function faseDeEspecie(fases: readonly Pick<FaseEspecie, "nombre" | "perfil">[], nombre: string, perfil: string | null): number | null {
  const suyo = normalizarEspecie(nombre.replace(/, \d+\.ª vuelta$/, ""));
  const porNombre = fases.findIndex((f) => normalizarEspecie(f.nombre) === suyo);
  if (porNombre >= 0) return porNombre;
  const porPerfil = perfil === null ? [] : fases.flatMap((f, i) => (f.perfil === perfil ? [i] : []));
  if (porPerfil.length === 1) return porPerfil[0];
  return fases.length === 1 ? 0 : null;
}

/** La especie de un cultivo por su texto: antes una de su tipo que otra que se llame igual. */
export function especieDeCultivo(c: Pick<Cultivo, "especie" | "tipo">, catalogo: readonly Especie[]): Especie | null {
  return buscarEspecie(c.especie, catalogo.filter((e) => e.tipo === c.tipo)) ?? buscarEspecie(c.especie, catalogo);
}

/** La fase de su especie en la que está ahora un cultivo en curso, o `null` si no tiene especie conocida o no se sabe cuál es. */
export function faseEnCursoDeCultivo(
  c: Pick<Cultivo, "id" | "especie" | "tipo" | "inicio" | "receta">,
  ahora_s: number,
  catalogo: readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): FaseEspecie | null {
  const especie = c.especie ? especieDeCultivo(c, catalogo) : null;
  if (!especie) return null;
  const i = faseDeEspecie(especie.fases, faseDelCultivo(c, ahora_s, zonaHoraria(), db).nombre, perfilActual(c.id, ahora_s, db));
  return i === null ? null : especie.fases[i];
}

/** Un cultivo de la caja con la fase de su especie en la que está. */
interface FaseEnCaja {
  cultivo: { id: number; nombre: string };
  /** `<especie>:<posición de la fase>`. */
  clave: string;
  fase: FaseEspecie;
}

/**
 * Los cultivos en curso de una caja de los que se sabe la fase de su especie. Solo mira las especies
 * con alguna fase que `interesa`; `catalogo` solo se pide si hay algún cultivo.
 */
function fasesEnCaja(
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  interesa: (f: FaseEspecie) => boolean,
  db: DatabaseSync,
): FaseEnCaja[] {
  const cultivos = db
    .prepare("SELECT id, nombre, especie, tipo, inicio, receta FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND fuera_desde IS NULL AND especie <> '' ORDER BY manda DESC, inicio, id")
    .all(estacionId) as unknown as Pick<Cultivo, "id" | "nombre" | "especie" | "tipo" | "inicio" | "receta">[];
  return cultivos.flatMap((c): FaseEnCaja[] => {
    const especie = especieDeCultivo(c, catalogo());
    if (!especie?.fases.some(interesa)) return [];
    const i = faseDeEspecie(especie.fases, faseDelCultivo(c, ahora_s, zonaHoraria(), db).nombre, perfilActual(c.id, ahora_s, db));
    return i === null ? [] : [{ cultivo: { id: c.id, nombre: c.nombre }, clave: `${especie.clave}:${i}`, fase: especie.fases[i] }];
  });
}

/** Los límites críticos de los cultivos que están dentro de una caja (no los que pasan una fase fuera). `catalogo` solo se pide si hay alguno. */
export function criticosDeCaja(
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): CriticoDeCaja[] {
  return criticosDe(MAGNITUDES_LIMITE, estacionId, ahora_s, catalogo, db);
}

/**
 * Lo mismo con el pH y la conductividad del agua: lo que daña a los cultivos que están dentro de la
 * caja, en su fase. El agua es la del depósito de la caja, así que el que pasa una fase fuera no cuenta.
 */
export function criticosDeAguaDeCaja(
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): CriticoDeCaja<MagnitudAgua>[] {
  return criticosDe(MAGNITUDES_AGUA, estacionId, ahora_s, catalogo, db);
}

function criticosDe<M extends MagnitudCritica>(
  magnitudes: readonly M[],
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  db: DatabaseSync,
): CriticoDeCaja<M>[] {
  const porClave = new Map<string, CriticoDeCaja<M>>();
  const interesa = (f: FaseEspecie) => magnitudes.some((m) => f.criticos?.[m] !== undefined);
  for (const { cultivo, clave: suya, fase } of fasesEnCaja(estacionId, ahora_s, catalogo, interesa, db)) {
    for (const magnitud of magnitudes) {
      const critico = fase.criticos?.[magnitud];
      if (!critico || (critico.min === null && critico.max === null)) continue;
      const clave = `${magnitud}:${suya}`;
      const ya = porClave.get(clave);
      if (ya) ya.cultivos.push(cultivo);
      else porClave.set(clave, { clave, magnitud, critico, fase: fase.nombre, cultivos: [cultivo] });
    }
  }
  return [...porClave.values()];
}

/** La luz que pide la fase de los cultivos de una caja que comparten especie y fase. */
export interface LuzPedida {
  /** `<especie>:<posición de la fase>`: la clave de su alerta. */
  clave: string;
  fase: string;
  /** Luz diaria (DLI), en mol·m⁻²·día⁻¹. */
  dli: Rango | null;
  horas_luz: Rango | null;
  cultivos: { id: number; nombre: string }[];
}

/** La luz diaria y las horas de luz que piden los cultivos en curso de una caja, de los que lo dicen. */
export function luzPedidaEnCaja(
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): LuzPedida[] {
  const porClave = new Map<string, LuzPedida>();
  const pideLuz = (f: FaseEspecie) => Boolean(f.dli || f.horas_luz);
  for (const { cultivo, clave, fase } of fasesEnCaja(estacionId, ahora_s, catalogo, pideLuz, db)) {
    if (!pideLuz(fase)) continue;
    const ya = porClave.get(clave);
    if (ya) ya.cultivos.push(cultivo);
    else porClave.set(clave, { clave, fase: fase.nombre, dli: fase.dli ?? null, horas_luz: fase.horas_luz ?? null, cultivos: [cultivo] });
  }
  return [...porClave.values()];
}

/** Desde cuándo (segundos Unix) está en la caja y en su fase el primero de esos cultivos; 0 si no se sabe. */
export function enSuFaseDesde(cultivos: readonly { id: number }[], ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  const { t } = db
    .prepare(
      `SELECT MIN(MAX(COALESCE((SELECT MAX(e.desde) FROM estancias e WHERE e.cultivo_id = c.id), c.inicio),
                      COALESCE((SELECT MAX(a.ts) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'fase' AND a.borrada_en IS NULL AND a.ts <= ?), 0))) AS t
         FROM cultivos c WHERE c.id IN (SELECT value FROM json_each(?))`,
    )
    .get(ahora_s, JSON.stringify(cultivos.map((c) => c.id))) as { t: number | null };
  return t ?? 0;
}

/**
 * Dónde queda una medida frente a su límite crítico: `min` o `max` si lo pasa; `margen` si está
 * dentro pero pegada a él, sin haber vuelto del todo; `dentro` si no. El margen es el de las reglas
 * de esa magnitud, y como mucho un cuarto de lo que hay entre los dos límites (o hasta lo que puede
 * valer), para que siempre se pueda volver.
 */
export function frenteAlCritico(m: MagnitudCritica, valor: number, c: Pick<Critico, "min" | "max">): "min" | "max" | "margen" | "dentro" {
  if (c.min !== null && valor < c.min) return "min";
  if (c.max !== null && valor > c.max) return "max";
  const topes = topesDe(m);
  const margen = Math.min(REGISTRO_MAGNITUDES[m].regla.margen, ((c.max ?? topes.max) - (c.min ?? topes.min)) / 4);
  return (c.min !== null && valor < c.min + margen) || (c.max !== null && valor > c.max - margen) ? "margen" : "dentro";
}

/** Lo que mide la caja de cada magnitud con límite, de sus tres valores de control; el VPD se calcula. */
export function medidasConLimite(control: {
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
}): Record<MagnitudLimite, number | null> {
  return {
    temperatura: control.temperatura_c,
    humedad: control.humedad_pct,
    vpd: vpd_kPa(control.temperatura_c, control.humedad_pct),
    co2: control.co2_ppm,
  };
}

/**
 * Desde cuándo (segundos Unix) valen las lecturas de una caja para juzgar a esos cultivos: ni antes de
 * la última pausa o fuera de servicio, ni antes de que llegaran a la caja o entraran en su fase.
 */
export function lecturasValenDesde(estacionId: number, cultivos: readonly { id: number }[], ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  const { t: corte } = db
    .prepare("SELECT COALESCE(MAX(ts), 0) AS t FROM eventos WHERE estacion_id = ? AND tipo IN ('pausa', 'pausa_fin', 'fuera_de_servicio', 'en_servicio') AND ts <= ?")
    .get(estacionId, ahora_s) as { t: number };
  return Math.max(corte, enSuFaseDesde(cultivos, ahora_s, db));
}

/** Un hueco mayor que este entre dos lecturas guardadas corta la cuenta: no se sabe qué pasó. */
const HUECO_MAXIMO_S = 10 * 60;

/**
 * Desde cuándo (segundos Unix) lleva la caja pasada de ese límite según las lecturas guardadas, como
 * mucho `atras_s` hacia atrás; `ahora_s` si no se sabe. Es para que reiniciar la web no empiece de
 * cero una espera de horas o de días. No pasa de `lecturasValenDesde`.
 */
export function fueraDesdeSegunLecturas(estacionId: number, l: CriticoDeCaja<MagnitudCritica>, ahora_s: number, atras_s: number, db: DatabaseSync = dbCompartida()): number {
  const lecturas = db
    .prepare("SELECT ts, temperatura_c, humedad_pct, co2_ppm, ph, ec_us_cm FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ? ORDER BY ts DESC")
    .iterate(estacionId, Math.max(ahora_s - atras_s, lecturasValenDesde(estacionId, l.cultivos, ahora_s, db)), ahora_s) as Iterable<{
    ts: number;
    temperatura_c: number | null;
    humedad_pct: number | null;
    co2_ppm: number | null;
    ph: number | null;
    ec_us_cm: number | null;
  }>;
  const { magnitud } = l;
  let desde = ahora_s;
  let previa = ahora_s;
  for (const f of lecturas) {
    const valor = esMagnitudAgua(magnitud) ? (magnitud === "ph" ? f.ph : f.ec_us_cm) : medidasConLimite(f)[magnitud];
    if (valor === null) continue;
    if (previa - f.ts > HUECO_MAXIMO_S) break;
    previa = f.ts;
    const donde = frenteAlCritico(l.magnitud, valor, l.critico);
    if (donde === "dentro") break;
    if (donde !== "margen") desde = f.ts;
  }
  return desde;
}
