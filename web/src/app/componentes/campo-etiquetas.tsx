"use client";

// Campo de etiquetas libres separadas por comas («primordios, riego»), con autocompletado de
// las ya usadas: un <input> con su <datalist>, en el que cada sugerencia es lo ya escrito
// más una etiqueta que aún no está, así que se completa la última que se está escribiendo.
// Sin JavaScript es un campo de texto normal con las sugerencias de una etiqueta sola. El
// servidor las normaliza (src/lib/diario-filtro.ts).

import { useId, useState } from "react";
import { LARGO_ETIQUETA, MAX_ETIQUETAS, normalizarEtiqueta } from "@/lib/diario-filtro";
import { Campo } from "./campo";

/** Las opciones del autocompletado para lo escrito: lo anterior a la última coma más cada etiqueta que falta. */
export function sugerenciasEtiquetas(escrito: string, usadas: string[], maximo = 12): string[] {
  const corte = escrito.lastIndexOf(",");
  const previo = corte < 0 ? "" : `${escrito.slice(0, corte + 1).trimEnd()} `;
  const puestas = new Set(
    (corte < 0 ? [] : escrito.slice(0, corte).split(",")).map(normalizarEtiqueta).filter(Boolean),
  );
  const empieza = normalizarEtiqueta(corte < 0 ? escrito : escrito.slice(corte + 1));
  return usadas
    .filter((e) => !puestas.has(e) && e.startsWith(empieza))
    .slice(0, maximo)
    .map((e) => `${previo}${e}`);
}

export function CampoEtiquetas({
  id,
  nombre = "etiquetas",
  usadas,
  valorInicial = "",
  ejemplo = "primordios, riego",
  ayuda = `Opcional, separadas por comas: «${ejemplo}». Sirven para filtrar el diario.`,
}: {
  id: string;
  nombre?: string;
  /** Las etiquetas ya usadas, de la más usada a la menos. */
  usadas: string[];
  valorInicial?: string;
  /** Unas etiquetas de ejemplo, las del tipo de cultivo (`ejemplos.etiquetas`). */
  ejemplo?: string;
  ayuda?: string;
}) {
  const [valor, setValor] = useState(valorInicial);
  const lista = useId();
  return (
    <Campo
      etiqueta="Etiquetas"
      ayuda={ayuda}
      extra={
        <datalist id={lista} data-etiquetas-usadas={usadas.length}>
          {sugerenciasEtiquetas(valor, usadas).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      }
    >
      <input
        id={id}
        name={nombre}
        list={lista}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        autoComplete="off"
        maxLength={MAX_ETIQUETAS * (LARGO_ETIQUETA + 2)}
        placeholder={ejemplo}
      />
    </Campo>
  );
}
