"use client";

// Paso «Con qué» del asistente de /cultivos/nuevo: el sustrato, su peso y lo que gasta de cada
// insumo. Con JavaScript, el gasto propuesto (la receta y el peso del sustrato, como en el alta
// rápida) sigue a lo que se escribe; sin él, sale el que el servidor calculó con lo enviado.

import { useState } from "react";
import { propuestaDeGasto } from "@/lib/inventario-formato";
import { CamposGasto, type InsumoDelAlta } from "./formularios-inventario";

export function CamposSustratoYGasto({
  sustrato: inicialSustrato,
  sustratoG: inicialPeso,
  insumos,
  consumoReceta,
  escritos,
  receta,
}: {
  sustrato: string;
  sustratoG: string;
  insumos: InsumoDelAlta[];
  /** El consumo habitual de la receta elegida. */
  consumoReceta?: { insumo_id: number; cantidad: number }[];
  /** Lo que ya se escribió al pasar antes por este paso; `null` si es la primera vez. */
  escritos: Record<number, number> | null;
  receta: string | null;
}) {
  const [sustrato, setSustrato] = useState(inicialSustrato);
  const [peso, setPeso] = useState(inicialPeso);
  const propuesta = escritos ?? propuestaDeGasto(insumos, consumoReceta, sustrato, peso);
  return (
    <>
      <div className="campos">
        <div className="campo">
          <label htmlFor="sustrato-asistente">Sustrato</label>
          <input
            id="sustrato-asistente"
            name="sustrato"
            defaultValue={inicialSustrato}
            onChange={(e) => setSustrato(e.target.value)}
            maxLength={120}
            placeholder="Paja pasteurizada"
            autoComplete="off"
          />
        </div>
        <div className="campo">
          <label htmlFor="sustrato_g-asistente">Peso del sustrato</label>
          <span className="con-unidad">
            <input
              id="sustrato_g-asistente"
              name="sustrato_g"
              defaultValue={inicialPeso}
              onChange={(e) => setPeso(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              aria-describedby="ayuda-sustrato-asistente"
            />
            <span className="unidad">g</span>
          </span>
          <small className="ayuda" id="ayuda-sustrato-asistente">
            Opcional. En seco, para calcular la eficiencia biológica.
          </small>
        </div>
      </div>
      {insumos.length > 0 ? <CamposGasto insumos={insumos} propuesta={propuesta} receta={receta} sufijo="asistente" /> : null}
    </>
  );
}
