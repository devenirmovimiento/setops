// «Tus resultados» de la ficha de una especie (/recetas): sus cultivos cerrados con lo que
// duraron, el clima medio de cada fase, lo cosechado o lo que crecieron y cómo se cerraron, el
// mejor primero. Son datos para mirar, no una conclusión: con unos pocos cultivos, en los que
// además cambian a la vez la cepa, el sustrato y la época del año, no se puede decir que una
// temperatura o una humedad «cause» un resultado, y aquí no se dice.
//
// «El mejor» es un orden fijo y dicho en la página (`CRITERIO_ORDEN`): los que no se
// estropearon (contaminación, plaga o espigado) antes que los que sí; dentro, por eficiencia
// biológica si se pesó el sustrato, después por lo pesado en las cosechas y, a igualdad, el
// más reciente.

import type { DatabaseSync } from "node:sqlite";
import { diasTranscurridos, listarAnotaciones, listarCultivos, type CultivoConTotales } from "./cultivos";
import type { MotivoCierre } from "./cierre-cultivo";
import { db as dbCompartida } from "./db";
import { buscarEspecie, type Especie } from "./especies";
import { climaCultivo } from "./estadisticas";
import { seriesDeCultivo } from "./medidas-cultivo-datos";
import { valorConUnidad } from "./medidas-cultivo";
import { zonaHoraria } from "./zona-horaria";

/** Cultivos que se enseñan por especie, como mucho: los mejores. */
export const MAXIMO_RESULTADOS = 5;
/** Con menos cultivos cerrados que estos se avisa de que son muy pocos para sacar nada en claro. */
export const MINIMO_PARA_COMPARAR = 5;

export const CRITERIO_ORDEN =
  "Primero los que no se estropearon; dentro, por eficiencia biológica si se pesó el sustrato, después por lo cosechado y, a igualdad, el más reciente.";

const ESTROPEADOS: readonly MotivoCierre[] = ["contaminado", "plaga", "espigado"];

export interface ClimaDeFase {
  nombre: string;
  segundos: number;
  /** Medias de la fase; `null` sin datos. */
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
}

export interface ResultadoCultivo {
  cultivo: CultivoConTotales;
  duracion_dias: number;
  /** Se cerró por contaminación, plaga o espigado. */
  estropeado: boolean;
  fases: ClimaDeFase[];
  /** Lo medido en la planta o el bloque, de la primera medida a la última: «Altura: 4 → 32 cm». */
  crecimiento: string[];
}

export interface ResultadosEspecie {
  /** Cultivos cerrados de la especie. */
  total: number;
  /** Los `MAXIMO_RESULTADOS` mejores, el mejor primero. */
  mostrados: ResultadoCultivo[];
}

/** El orden de «el mejor primero» (ver el comentario del módulo). */
export function compararResultados(a: CultivoConTotales, b: CultivoConTotales): number {
  const mal = (c: CultivoConTotales) => (c.cierre_motivo !== null && ESTROPEADOS.includes(c.cierre_motivo) ? 1 : 0);
  return (
    mal(a) - mal(b) ||
    (b.eficiencia_pct ?? -1) - (a.eficiencia_pct ?? -1) ||
    b.cosechado_g - a.cosechado_g ||
    (b.fin ?? 0) - (a.fin ?? 0) ||
    b.id - a.id
  );
}

/** Lo que dice la página bajo la tabla: cuántos son y qué no se puede concluir de ellos. */
export function avisoEstadistico(total: number): string {
  const cuantos = total === 1 ? "Es un solo cultivo" : `Son ${total} cultivos`;
  return total < MINIMO_PARA_COMPARAR
    ? `${cuantos}: muy pocos para decir que una temperatura o una humedad cause el resultado. Son los datos, no una conclusión.`
    : `${cuantos}, y entre uno y otro cambian a la vez la cepa, el sustrato y la época: que dos cosas vayan juntas no dice que una cause la otra. Son los datos, no una conclusión.`;
}

function crecimientoDe(cultivoId: number, db: DatabaseSync): string[] {
  return seriesDeCultivo(cultivoId, db).flatMap((s) => {
    // Con varios ejemplares, la media de cada extremo.
    const primeras = s.lineas.map((l) => l.puntos[0].valor);
    const ultimas = s.lineas.map((l) => l.puntos[l.puntos.length - 1].valor);
    const media = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
    const puntos = s.lineas.reduce((n, l) => n + l.puntos.length, 0);
    if (puntos === 0) return [];
    const [de, a] = [media(primeras), media(ultimas)];
    return [puntos > s.lineas.length ? `${s.nombre}: ${valorConUnidad(de, null, 1)} → ${valorConUnidad(a, s.unidad, 1)}` : `${s.nombre}: ${valorConUnidad(a, s.unidad, 1)}`];
  });
}

/** Lo calculado de cada cultivo cerrado: no cambia mientras no cambien sus fechas, su caja o su diario. */
const cache = new Map<number, { firma: string; resultado: Omit<ResultadoCultivo, "cultivo"> }>();

function resultadoDe(c: CultivoConTotales, ahora_s: number, zona: string, db: DatabaseSync, conCache: boolean): ResultadoCultivo {
  const firma = (
    db.prepare("SELECT COUNT(*) || ':' || COALESCE(MAX(id), 0) || ':' || COALESCE(SUM(ts), 0) AS f FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL").get(c.id) as {
      f: string;
    }
  ).f;
  const clave = `${c.estacion_id}:${c.inicio}:${c.fin}:${c.cierre_motivo}:${firma}`;
  const guardado = conCache ? cache.get(c.id) : undefined;
  if (guardado?.firma === clave) return { cultivo: c, ...guardado.resultado };
  const clima = climaCultivo(c, listarAnotaciones(c.id, db), ahora_s, db);
  const resultado = {
    duracion_dias: diasTranscurridos(c.inicio, c.fin ?? ahora_s, zona),
    estropeado: c.cierre_motivo !== null && ESTROPEADOS.includes(c.cierre_motivo),
    fases: clima.fases.map(({ fase, estadisticas: e }) => ({
      nombre: fase.nombre,
      segundos: fase.hasta_s - fase.desde_s,
      temperatura_c: e.temperatura.media,
      humedad_pct: e.humedad.media,
      co2_ppm: e.co2.media,
    })),
    crecimiento: crecimientoDe(c.id, db),
  };
  if (conCache) cache.set(c.id, { firma: clave, resultado });
  return { cultivo: c, ...resultado };
}

/**
 * Los resultados propios de cada especie del catálogo que tiene algún cultivo cerrado, por la
 * clave de la especie. El clima por fase solo se calcula de los que se enseñan, y se guarda en
 * memoria (un cultivo cerrado ya no cambia) salvo con una base que no sea la del proceso.
 */
export function resultadosPorEspecie(
  catalogo: readonly Especie[],
  ahora_s: number,
  baseDada?: DatabaseSync,
  zona: string = zonaHoraria(),
): Map<string, ResultadosEspecie> {
  const conCache = baseDada === undefined;
  const db = baseDada ?? dbCompartida();
  const porEspecie = new Map<string, CultivoConTotales[]>();
  for (const c of listarCultivos({}, db)) {
    if (c.fin === null) continue;
    const especie = buscarEspecie(c.especie, catalogo.filter((e) => e.tipo === c.tipo)) ?? buscarEspecie(c.especie, catalogo);
    if (!especie) continue;
    const suyos = porEspecie.get(especie.clave);
    if (suyos) suyos.push(c);
    else porEspecie.set(especie.clave, [c]);
  }
  return new Map(
    [...porEspecie].map(([clave, cultivos]) => [
      clave,
      {
        total: cultivos.length,
        mostrados: [...cultivos].sort(compararResultados).slice(0, MAXIMO_RESULTADOS).map((c) => resultadoDe(c, ahora_s, zona, db, conCache)),
      },
    ]),
  );
}
