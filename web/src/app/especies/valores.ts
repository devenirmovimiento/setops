// Lo escrito en el formulario de una especie, tal cual, y una especie como valores suyos.

import type { Especie, Rango } from "@/lib/especies";
import { COLUMNAS_LIMITES, limitesAColumnas } from "@/lib/limites-especie";
import { TIPO_POR_DEFECTO } from "@/lib/tipo-cultivo";

const CAMPOS_DE_SIEMPRE = ["nombre", "dias_min", "dias_max", "t_min", "t_max", "hr_min", "hr_max", "perfil"] as const;

/**
 * Los campos de una fila de fase: van como `fase_<fila>_<campo>`. Detrás de los de siempre, los de
 * los límites (src/lib/limites-especie.ts), que se llaman como su columna, y la fuente.
 */
export const CAMPOS_FASE: readonly string[] = [...CAMPOS_DE_SIEMPRE, ...COLUMNAS_LIMITES, "fuente"];

export type FaseEspecieEscrita = Record<(typeof CAMPOS_DE_SIEMPRE)[number] | "fuente", string> & Record<string, string>;

/** `true` si en la fila hay escrito algún límite: su bloque del formulario sale abierto. */
export function conLimitesEscritos(f: FaseEspecieEscrita | undefined): boolean {
  return f !== undefined && [...COLUMNAS_LIMITES, "fuente"].some((c) => (f[c] ?? "") !== "");
}

export interface ValoresEspecie {
  nombre: string;
  cientifico: string;
  tipo: string;
  dificultad: string;
  co2_alto: string;
  luz: string;
  notas: string;
  /** La casilla «Pide agua de pocas sales». */
  agua_pocas_sales: boolean;
  fases: FaseEspecieEscrita[];
}

export const ESPECIE_VACIA: ValoresEspecie = {
  nombre: "",
  cientifico: "",
  tipo: TIPO_POR_DEFECTO,
  dificultad: "",
  co2_alto: "",
  luz: "",
  notas: "",
  agua_pocas_sales: false,
  fases: [],
};

export function valoresDeEspecie(e: Especie): ValoresEspecie {
  const extremos = (r: Rango | null) => (r ? [String(r.min), String(r.max)] : ["", ""]);
  return {
    nombre: e.nombre,
    cientifico: e.cientifico,
    tipo: e.tipo,
    dificultad: e.notas.dificultad ?? "",
    co2_alto: e.notas.co2Alto ?? "",
    luz: e.notas.luz ?? "",
    notas: e.notas.otras ?? "",
    agua_pocas_sales: e.notas.aguaPocasSales === true,
    fases: e.fases.map((f) => {
      const [dias_min, dias_max] = extremos(f.dias);
      const [t_min, t_max] = extremos(f.temperatura);
      const [hr_min, hr_max] = extremos(f.humedad);
      const limites = Object.fromEntries(Object.entries(limitesAColumnas(f)).map(([c, v]) => [c, v === null ? "" : String(v)]));
      return { ...limites, nombre: f.nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil: f.perfil ?? "", fuente: f.fuente ?? "" };
    }),
  };
}
