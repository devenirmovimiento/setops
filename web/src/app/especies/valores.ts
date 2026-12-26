// Lo escrito en el formulario de una especie, tal cual, y una especie como valores suyos.

import type { Especie, Rango } from "@/lib/especies";
import { TIPO_POR_DEFECTO } from "@/lib/tipo-cultivo";

/** Los campos de una fila de fase: van como `fase_<fila>_<campo>`. */
export const CAMPOS_FASE = ["nombre", "dias_min", "dias_max", "t_min", "t_max", "hr_min", "hr_max", "perfil"] as const;

export type FaseEspecieEscrita = Record<(typeof CAMPOS_FASE)[number], string>;

export interface ValoresEspecie {
  nombre: string;
  cientifico: string;
  tipo: string;
  dificultad: string;
  co2_alto: string;
  luz: string;
  notas: string;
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
    fases: e.fases.map((f) => {
      const [dias_min, dias_max] = extremos(f.dias);
      const [t_min, t_max] = extremos(f.temperatura);
      const [hr_min, hr_max] = extremos(f.humedad);
      return { nombre: f.nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil: f.perfil ?? "" };
    }),
  };
}
