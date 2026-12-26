"use client";

// Paso «Con qué» del asistente de /cultivos/nuevo: en qué crece y, según el tipo de
// cultivo, su peso (setas), cuántos son y la semilla por bandeja (brotes), y lo que gasta de cada
// insumo. Con JavaScript, el gasto propuesto (la receta, el peso del sustrato y la semilla, como
// en el alta rápida) sigue a lo que se escribe; sin él, sale el que el servidor calculó con lo enviado.

import { useState } from "react";
import { Campo } from "./campo";
import { CampoEjemplares, CampoSemilla } from "./formularios-cultivo";
import { propuestaDeGasto, semillaTotal } from "@/lib/inventario-formato";
import { CamposGasto, type InsumoDelAlta } from "./formularios-inventario";
import { TIPO_POR_DEFECTO, aplicaModulo, mayuscula, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";

export function CamposSustratoYGasto({
  sustrato: inicialSustrato,
  sustratoG: inicialPeso,
  insumos,
  consumoReceta,
  escritos,
  receta,
  tipo = TIPO_POR_DEFECTO,
  ejemplares: inicialEjemplares = "",
  semillaG: inicialSemilla = "",
}: {
  /** Los gramos de semilla por bandeja, tal como se escribieron. */
  semillaG?: string;
  /** Cuántas plantas o bandejas son, tal como se escribió. */
  ejemplares?: string;
  /** El tipo del cultivo: de él sale cómo se llama en lo que crece (src/lib/tipo-cultivo.ts). */
  tipo?: TipoCultivo;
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
  const [ejemplares, setEjemplares] = useState(inicialEjemplares);
  const [semilla, setSemilla] = useState(inicialSemilla);
  const voc = vocabulario(tipo);
  const deSemilla = voc.pideSemilla ? semillaTotal(semilla, ejemplares) : 0;
  const propuesta = escritos ?? propuestaDeGasto(insumos, consumoReceta, sustrato, peso, deSemilla);
  return (
    <>
      <div className="campos">
        <Campo etiqueta={mayuscula(voc.sustrato.singular)}>
          <input
            id="sustrato-asistente"
            name="sustrato"
            defaultValue={inicialSustrato}
            onChange={(e) => setSustrato(e.target.value)}
            maxLength={120}
            placeholder={voc.ejemplos.sustrato}
            autoComplete="off"
          />
        </Campo>
        {aplicaModulo(tipo, "eficiencia") ? (
          <Campo
            etiqueta={`Peso del ${voc.sustrato.singular}`}
            unidad="g"
            ayuda="Opcional. En seco, para calcular la eficiencia biológica."
          >
            <input
              id="sustrato_g-asistente"
              name="sustrato_g"
              defaultValue={inicialPeso}
              onChange={(e) => setPeso(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
            />
          </Campo>
        ) : null}
        <CampoSemilla id="semilla_g-asistente" tipo={tipo} valor={inicialSemilla} alCambiar={setSemilla} />
        <CampoEjemplares id="ejemplares-asistente" tipo={tipo} valor={inicialEjemplares} alCambiar={setEjemplares} />
      </div>
      {insumos.length > 0 ? <CamposGasto insumos={insumos} propuesta={propuesta} receta={receta} sufijo="asistente" /> : null}
    </>
  );
}
