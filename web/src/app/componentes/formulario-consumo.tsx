"use client";

import { useActionState } from "react";
// Solo tipos y funciones puras: src/lib/actividad.ts no abre la base.
import { consumoDe, esAtomizador, type ConsumoSalidas } from "@/lib/actividad";
import { IDS_ACTUADOR, esIdFijo, nombreSalida, type FuncionSalida } from "@/lib/api-estacion/tipos";
import { guardarConsumoSalidas, guardarPrecio, type EstadoAccionConsumo } from "../acciones-consumo";
import { MensajeResultado } from "./compartidos";

const texto = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));

/**
 * Potencia de cada salida (W) y caudal de los atomizadores (ml/h) de una caja: con ellos, la
 * actividad estima la energía y el agua (src/lib/actividad.ts). `instaladas` marca las que la
 * caja no tiene, que se pueden dejar vacías. `salidas`: las de la caja con su función (las
 * cuatro de siempre y las añadidas); sin ella, las cuatro de siempre.
 */
export function FormularioConsumo({
  estacionId,
  consumo,
  instaladas,
  salidas,
}: {
  estacionId: number;
  consumo: ConsumoSalidas;
  instaladas?: Partial<Record<string, boolean | null>>;
  salidas?: readonly { id: string; funcion: FuncionSalida | null }[];
}) {
  const lista = salidas ?? IDS_ACTUADOR.map((id) => ({ id, funcion: null }));
  const [resultado, accion, enviando] = useActionState<EstadoAccionConsumo | null, FormData>(guardarConsumoSalidas, null);
  const errorDe = (campo: string) => resultado?.errores.find((e) => e.campo === campo)?.mensaje;
  const marca = resultado?.marca ?? 0;
  return (
    <form action={accion} className="formulario-consumo" data-formulario-consumo>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {lista
        .filter((s) => !esIdFijo(s.id))
        .map((s) => (
          <span key={s.id} hidden>
            <input type="hidden" name="extra" value={s.id} />
            <input type="hidden" name={`funcion_${s.id}`} value={s.funcion ?? ""} />
          </span>
        ))}
      <div className="campos">
        {lista.map(({ id, funcion }) => {
          const nombre = nombreSalida(id);
          const sinInstalar = instaladas?.[id] === false;
          const c = consumoDe(consumo, id);
          const campos: { campo: string; etiqueta: string; unidad: string; valor: number | null }[] = [
            { campo: `potencia_${id}`, etiqueta: `${nombre}: potencia`, unidad: "W", valor: c.potencia_w },
            ...(esAtomizador(id, funcion)
              ? [{ campo: `caudal_${id}`, etiqueta: `${nombre}: caudal`, unidad: "ml/h", valor: c.caudal_ml_h }]
              : []),
          ];
          return campos.map(({ campo, etiqueta, unidad, valor }) => {
            const error = errorDe(campo);
            return (
              <div key={campo} className={`campo${error ? " invalido" : ""}`} data-campo-consumo={campo}>
                <label htmlFor={`consumo-${campo}`}>
                  {etiqueta}
                  {sinInstalar ? " (no instalada)" : ""}
                </label>
                <div className="con-unidad">
                  <input
                    id={`consumo-${campo}`}
                    name={campo}
                    inputMode="decimal"
                    defaultValue={texto(valor)}
                    key={`${campo}-${marca}-${valor ?? ""}`}
                    autoComplete="off"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `consumo-${campo}-error` : undefined}
                  />
                  <span className="unidad">{unidad}</span>
                </div>
                {error ? (
                  <small id={`consumo-${campo}-error`} className="error">
                    {error}
                  </small>
                ) : null}
              </div>
            );
          });
        })}
      </div>
      <p className="acciones-fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar el consumo"}
        </button>
      </p>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}

/** Precio del kWh, para el coste de la energía estimada. */
export function FormularioPrecioKwh({ precio }: { precio: number | null }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionConsumo | null, FormData>(guardarPrecio, null);
  return (
    <form action={accion} className="formulario-mantenimiento" data-formulario-precio>
      <div className="campo">
        <label htmlFor="precio-kwh">Precio del kWh</label>
        <div className="fila">
          <input
            id="precio-kwh"
            name="precio_kwh"
            inputMode="decimal"
            defaultValue={texto(precio)}
            key={`${precio ?? "vacio"}-${resultado?.marca ?? 0}`}
            aria-describedby="precio-kwh-ayuda"
            autoComplete="off"
          />
          <button type="submit" className="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </button>
        </div>
        <small id="precio-kwh-ayuda" className="ayuda">
          En la moneda que uses (p. ej. 0,18). Vacío: sin coste. Se usa para el coste estimado de la energía que gastan
          las salidas.
        </small>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
