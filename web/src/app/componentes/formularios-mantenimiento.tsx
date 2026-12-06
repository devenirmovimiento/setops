"use client";

import { useActionState } from "react";
// Solo el tipo: src/lib/mantenimiento.ts abre la base y no puede llegar al navegador.
import type { TipoMantenimiento } from "@/lib/mantenimiento";
import { textoCantidad, type UnidadInsumo } from "@/lib/inventario-formato";
import { guardarDeposito, marcarMantenimiento, type EstadoAccionMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { MensajeResultado } from "./compartidos";

/** La acción recorta la nota a `NOTA_MAXIMA` de src/lib/mantenimiento.ts: el mismo valor. */
const NOTA_MAXIMA = 200;

/** Un repuesto del inventario que se puede descontar al hacer el mantenimiento. */
export interface Repuesto {
  id: number;
  nombre: string;
  unidad: UnidadInsumo;
  existencias: number;
}

/**
 * «Hecho hoy» de un tipo de mantenimiento, con una nota opcional. Con `repuestos` (el
 * filtro, los discos), ofrece descontar uno del inventario.
 */
export function FormularioHechoHoy({
  estacionId,
  tipo,
  nombre,
  repuestos = [],
}: {
  estacionId: number;
  tipo: TipoMantenimiento;
  nombre: string;
  repuestos?: Repuesto[];
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionMantenimiento | null, FormData>(marcarMantenimiento, null);
  const idNota = `mantenimiento-nota-${tipo}`;
  const idRepuesto = `mantenimiento-repuesto-${tipo}`;
  return (
    <form action={accion} className="formulario-mantenimiento">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="tipo" value={tipo} />
      <div className="fila">
        <input
          id={idNota}
          name="nota"
          maxLength={NOTA_MAXIMA}
          placeholder="Nota (opcional)"
          aria-label={`Nota sobre «${nombre}» (opcional)`}
          autoComplete="off"
        />
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Apuntando…" : "Hecho hoy"}
        </button>
      </div>
      {repuestos.length > 0 ? (
        <div className="fila repuesto-mantenimiento">
          <label htmlFor={idRepuesto}>Descontar del inventario</label>
          <select id={idRepuesto} name="repuesto" defaultValue={String(repuestos[0].id)}>
            <option value="">Nada</option>
            {repuestos.map((r) => (
              <option key={r.id} value={r.id}>
                {`1 de ${r.nombre} (hay ${textoCantidad(r.existencias, r.unidad)})`}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}

/** Horas de atomizador que aguanta el depósito de esta caja. */
export function FormularioDeposito({ estacionId, horas }: { estacionId: number; horas: number | null }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionMantenimiento | null, FormData>(guardarDeposito, null);
  return (
    <form action={accion} className="formulario-mantenimiento">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div className="campo">
        <label htmlFor="mantenimiento-deposito">Horas de atomizador que aguanta el depósito</label>
        <div className="fila">
          <input
            id="mantenimiento-deposito"
            name="deposito_horas"
            inputMode="decimal"
            defaultValue={horas === null ? "" : String(horas).replace(".", ",")}
            key={horas ?? "vacio"}
            aria-describedby="mantenimiento-deposito-ayuda"
            autoComplete="off"
          />
          <button type="submit" className="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </button>
        </div>
        <small id="mantenimiento-deposito-ayuda" className="ayuda">
          Lo que dura un depósito lleno en esta caja, contado en horas con algún atomizador encendido. Vacío: sin
          recordatorio del depósito.
        </small>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
