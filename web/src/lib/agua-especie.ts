// El agua que pide la fase en curso de un cultivo (pH y conductividad: `MAGNITUDES_AGUA`,
// src/lib/limites-especie.ts) frente a lo que hay: lo que mide la sonda de su caja si la lleva, está
// bien y está calibrada, o la última medida hecha a mano y apuntada en su diario. La sonda mide el
// agua del depósito, no la de la maceta, y nada la corrige: esto solo enseña y, con sonda, avisa
// (`agua_critica`, src/lib/alertas.ts). Sin sonda no se inventa un sitio nuevo para la medida a mano:
// es una medida con nombre propio del diario (src/lib/medidas-cultivo.ts), con los nombres de aquí.
//
// Solo datos y funciones puras: lo usan «Cómo va» del cultivo (componentes/agua-de-la-fase.tsx) y los tests.

import type { EstadoEstacion } from "./api-estacion/tipos";
import { aguaMedida } from "./api-estacion/tipos";
import type { FaseEspecie } from "./especies";
import { MAGNITUDES_AGUA, NOMBRE_AGUA, filasDeLimites, pideAgua, type FilaLimites, type MagnitudAgua } from "./limites-especie";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { claveTexto, type MedidaApuntada } from "./medidas-cultivo";

/** Con qué nombre y unidad se apunta en el diario una medida del agua hecha a mano. */
export const MEDIDA_A_MANO: Record<MagnitudAgua, { medida: string; unidad: string }> = {
  ph: { medida: NOMBRE_AGUA.ph, unidad: REGISTRO_MAGNITUDES.ph.unidad },
  ec: { medida: NOMBRE_AGUA.ec, unidad: REGISTRO_MAGNITUDES.ec.unidad },
};

/** La medida a mano que pide `?medida=ph` o `?medida=ec` en el panel de anotar; otra cosa, ninguna. */
export function medidaAManoPedida(v: unknown): { medida: string; unidad: string } | null {
  return typeof v === "string" && (MAGNITUDES_AGUA as readonly string[]).includes(v) ? MEDIDA_A_MANO[v as MagnitudAgua] : null;
}

/**
 * Qué se sabe de la sonda de esa magnitud: `sin_caja`, no se ha podido leer la caja; `sin_sonda`, no la
 * lleva; `sin_calibrar`, lo que mide no vale; `fallo`, no responde; `sin_saber`, la placa aún no ha
 * dicho si está calibrada; `mide`, vale lo que mide.
 */
export type EstadoSondaAgua = "sin_caja" | "sin_sonda" | "sin_calibrar" | "fallo" | "sin_saber" | "mide";

/** Dónde queda un valor frente a lo que pide la fase; `null`, la fase no dice con qué compararlo. */
export type DondeAgua = "ideal" | "fuera_del_ideal" | "critico" | "dentro" | null;

export interface AguaDeMagnitud {
  magnitud: MagnitudAgua;
  /** La fila de la ficha: nombre, ideal, crítico y aguante, ya escritos. */
  pide: FilaLimites;
  sonda: EstadoSondaAgua;
  /** Lo que mide la sonda; solo con `sonda: "mide"`. */
  valor: number | null;
  donde: DondeAgua;
  /** La última apuntada a mano en el diario, con dónde queda. */
  aMano: (Pick<MedidaApuntada, "valor" | "ts" | "unidad_medida"> & { donde: DondeAgua }) | null;
}

function estadoSonda(estado: Pick<EstadoEstacion, "sensores"> | null, m: MagnitudAgua): EstadoSondaAgua {
  if (!estado) return "sin_caja";
  const s = estado.sensores[m];
  if (!s) return "sin_sonda";
  if (s.puntos_calibracion === 0) return "sin_calibrar";
  if (!s.ok) return "fallo";
  return s.puntos_calibracion === null ? "sin_saber" : "mide";
}

/** Dónde queda un valor: antes el crítico que el ideal. */
export function dondeQueda(fase: FaseEspecie, m: MagnitudAgua, valor: number): DondeAgua {
  const [c, ideal] = [fase.criticos?.[m], fase[m] ?? null];
  if (c && ((c.min !== null && valor < c.min) || (c.max !== null && valor > c.max))) return "critico";
  if (ideal) return valor < ideal.min || valor > ideal.max ? "fuera_del_ideal" : "ideal";
  return c && (c.min !== null || c.max !== null) ? "dentro" : null;
}

/**
 * Lo que la fase pide del agua, magnitud a magnitud, con lo que mide la caja (`estado`; `null` si no
 * responde) y lo último apuntado a mano (`ultimas`: la última de cada medida del cultivo). Vacío si
 * la fase no dice nada del agua.
 */
export function aguaDeLaFase(fase: FaseEspecie, estado: Pick<EstadoEstacion, "sensores"> | null, ultimas: readonly MedidaApuntada[]): AguaDeMagnitud[] {
  if (!pideAgua(fase)) return [];
  const filas = filasDeLimites(fase);
  return MAGNITUDES_AGUA.flatMap((m): AguaDeMagnitud[] => {
    const pide = filas.find((f) => f.magnitud === m);
    if (!pide) return [];
    const sonda = estadoSonda(estado, m);
    const valor = sonda === "mide" ? aguaMedida(estado, m) : null;
    // La más reciente con ese nombre, sea del ejemplar que sea: `ultimas` viene de la más nueva a la más vieja.
    const apuntada = ultimas.find((u) => claveTexto(u.medida) === claveTexto(MEDIDA_A_MANO[m].medida)) ?? null;
    return [
      {
        magnitud: m,
        pide,
        sonda,
        valor,
        donde: valor === null ? null : dondeQueda(fase, m, valor),
        aMano: apuntada ? { valor: apuntada.valor, ts: apuntada.ts, unidad_medida: apuntada.unidad_medida, donde: dondeQueda(fase, m, apuntada.valor) } : null,
      },
    ];
  });
}
