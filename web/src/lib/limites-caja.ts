// Los límites críticos que valen ahora en una caja: los de la fase en curso de cada cultivo que
// tiene dentro, mande o no, según su especie (src/lib/limites-especie.ts). Los mira la alerta grave
// `limite_critico` (src/lib/alertas.ts), que no depende de la consigna ni de que la caja regule.
//
// La especie de un cultivo se busca por su texto, como en el resto de la web. Su fase en curso se
// casa con una de las de la especie por el nombre (sin la vuelta: «Fructificación, 2.ª vuelta» es
// «Fructificación»); si no coincide, por el perfil que lleva, si solo una fase lo sugiere; y si la
// especie tiene una sola fase, es esa. Si no se sabe en cuál está, no se vigila nada: los límites
// de otra fase darían una alarma falsa.

import type { DatabaseSync } from "node:sqlite";
import { perfilActual } from "./asistente-cultivo";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEspecie, normalizarEspecie, type Especie, type FaseEspecie } from "./especies";
import { MAGNITUDES_LIMITE, topesDe, type Critico, type MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { vpd_kPa } from "./psicrometria";
import { faseDelCultivo } from "./recetas";
import { zonaHoraria } from "./zona-horaria";

/** El límite crítico de una magnitud para los cultivos de una caja que comparten especie y fase. */
export interface CriticoDeCaja {
  /** `<magnitud>:<especie>:<posición de la fase>`: la clave de su alerta. */
  clave: string;
  magnitud: MagnitudLimite;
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

/** Los límites críticos de los cultivos que están dentro de una caja (no los que pasan una fase fuera). `catalogo` solo se pide si hay alguno. */
export function criticosDeCaja(
  estacionId: number,
  ahora_s: number,
  catalogo: () => readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): CriticoDeCaja[] {
  const cultivos = db
    .prepare("SELECT id, nombre, especie, tipo, inicio, receta FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND fuera_desde IS NULL AND especie <> '' ORDER BY manda DESC, inicio, id")
    .all(estacionId) as unknown as Pick<Cultivo, "id" | "nombre" | "especie" | "tipo" | "inicio" | "receta">[];
  const porClave = new Map<string, CriticoDeCaja>();
  for (const c of cultivos) {
    const especie = especieDeCultivo(c, catalogo());
    if (!especie?.fases.some((f) => f.criticos)) continue;
    const i = faseDeEspecie(especie.fases, faseDelCultivo(c, ahora_s, zonaHoraria(), db).nombre, perfilActual(c.id, ahora_s, db));
    if (i === null) continue;
    const fase = especie.fases[i];
    for (const magnitud of MAGNITUDES_LIMITE) {
      const critico = fase.criticos?.[magnitud];
      if (!critico || (critico.min === null && critico.max === null)) continue;
      const clave = `${magnitud}:${especie.clave}:${i}`;
      const ya = porClave.get(clave);
      if (ya) ya.cultivos.push({ id: c.id, nombre: c.nombre });
      else porClave.set(clave, { clave, magnitud, critico, fase: fase.nombre, cultivos: [{ id: c.id, nombre: c.nombre }] });
    }
  }
  return [...porClave.values()];
}

/**
 * Dónde queda una medida frente a su límite crítico: `min` o `max` si lo pasa; `margen` si está
 * dentro pero pegada a él, sin haber vuelto del todo; `dentro` si no. El margen es el de las reglas
 * de esa magnitud, y como mucho un cuarto de lo que hay entre los dos límites (o hasta lo que puede
 * valer), para que siempre se pueda volver.
 */
export function frenteAlCritico(m: MagnitudLimite, valor: number, c: Pick<Critico, "min" | "max">): "min" | "max" | "margen" | "dentro" {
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

/** Un hueco mayor que este entre dos lecturas guardadas corta la cuenta: no se sabe qué pasó. */
const HUECO_MAXIMO_S = 10 * 60;

/**
 * Desde cuándo (segundos Unix) lleva la caja pasada de ese límite según las lecturas guardadas, como
 * mucho `atras_s` hacia atrás; `ahora_s` si no se sabe. Es para que reiniciar la web no empiece de
 * cero una espera de horas o de días. No pasa de la última pausa o fuera de servicio, ni de cuando
 * los cultivos llegaron a la caja o entraron en su fase.
 */
export function fueraDesdeSegunLecturas(estacionId: number, l: CriticoDeCaja, ahora_s: number, atras_s: number, db: DatabaseSync = dbCompartida()): number {
  const { t: corte } = db
    .prepare("SELECT COALESCE(MAX(ts), 0) AS t FROM eventos WHERE estacion_id = ? AND tipo IN ('pausa', 'pausa_fin', 'fuera_de_servicio', 'en_servicio') AND ts <= ?")
    .get(estacionId, ahora_s) as { t: number };
  const { t: llegada } = db
    .prepare(
      `SELECT MIN(MAX(COALESCE((SELECT MAX(e.desde) FROM estancias e WHERE e.cultivo_id = c.id), c.inicio),
                      COALESCE((SELECT MAX(a.ts) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'fase' AND a.borrada_en IS NULL AND a.ts <= ?), 0))) AS t
         FROM cultivos c WHERE c.id IN (SELECT value FROM json_each(?))`,
    )
    .get(ahora_s, JSON.stringify(l.cultivos.map((c) => c.id))) as { t: number | null };
  const lecturas = db
    .prepare("SELECT ts, temperatura_c, humedad_pct, co2_ppm FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ? ORDER BY ts DESC")
    .iterate(estacionId, Math.max(ahora_s - atras_s, corte, llegada ?? 0), ahora_s) as Iterable<{
    ts: number;
    temperatura_c: number | null;
    humedad_pct: number | null;
    co2_ppm: number | null;
  }>;
  let desde = ahora_s;
  let previa = ahora_s;
  for (const f of lecturas) {
    const valor = medidasConLimite(f)[l.magnitud];
    if (valor === null) continue;
    if (previa - f.ts > HUECO_MAXIMO_S) break;
    previa = f.ts;
    const donde = frenteAlCritico(l.magnitud, valor, l.critico);
    if (donde === "dentro") break;
    if (donde !== "margen") desde = f.ts;
  }
  return desde;
}
