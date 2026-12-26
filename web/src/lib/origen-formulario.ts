// Valores del campo «Origen» del formulario de un cultivo (src/app/componentes/formularios-cultivo.tsx).
// Aparte de src/lib/genealogia.ts, que abre la base: esto lo usan también los componentes de cliente.

import type { Cultivo, RelacionOrigen } from "./cultivos";
import { relacionDeTipo } from "./tipo-cultivo";

export interface ValoresOrigen {
  /** `""`: sin indicar. */
  tipo: "" | "cultivo" | "lote";
  cultivo: number | null;
  relacion: RelacionOrigen;
  proveedor: string;
  referencia: string;
  /** `AAAA-MM-DD` o vacío. */
  fecha: string;
}

export const SIN_ORIGEN_FORMULARIO: ValoresOrigen = { tipo: "", cultivo: null, relacion: "inoculo", proveedor: "", referencia: "", fecha: "" };

/** Lo que rellena el campo al editar un cultivo; `fecha` pasa los segundos a `AAAA-MM-DD`. */
export function valoresOrigen(
  c: Pick<Cultivo, "origen_cultivo_id" | "origen_relacion" | "lote_proveedor" | "lote_referencia" | "lote_fecha" | "tipo">,
  fecha: (t_s: number) => string,
): ValoresOrigen {
  if (c.origen_cultivo_id !== null) {
    return { ...SIN_ORIGEN_FORMULARIO, tipo: "cultivo", cultivo: c.origen_cultivo_id, relacion: relacionDeTipo(c.tipo, c.origen_relacion ?? "inoculo") };
  }
  if (c.lote_proveedor || c.lote_referencia) {
    return {
      ...SIN_ORIGEN_FORMULARIO,
      tipo: "lote",
      relacion: relacionDeTipo(c.tipo, c.origen_relacion ?? "inoculo"),
      proveedor: c.lote_proveedor,
      referencia: c.lote_referencia,
      fecha: c.lote_fecha === null ? "" : fecha(c.lote_fecha),
    };
  }
  return SIN_ORIGEN_FORMULARIO;
}
