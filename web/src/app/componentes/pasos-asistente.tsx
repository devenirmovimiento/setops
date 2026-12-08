// Pasos de un asistente: la lista numerada de arriba («1 Qué · 2 Cómo · …») con el paso en
// el que se está marcado (`aria-current="step"`), los anteriores como enlaces para volver y
// los siguientes como texto; y la fila de botones de abajo, con «Siguiente» primero en el
// documento para que Intro en un campo avance. Sin hooks ni JavaScript: cada botón envía el
// formulario del paso con `name="paso"`. Lo usa el asistente de /cultivos/nuevo.

import Link from "./enlace";
import { Boton } from "./boton";

export interface PasoVisible {
  id: string;
  titulo: string;
  detalle: string;
}

export function PasosAsistente({
  pasos,
  actual,
  enlace,
  etiqueta = "Pasos",
}: {
  pasos: readonly PasoVisible[];
  actual: string;
  /** Dirección de un paso anterior, con lo elegido hasta ahora. */
  enlace: (id: string) => string;
  etiqueta?: string;
}) {
  const i = pasos.findIndex((p) => p.id === actual);
  return (
    <nav className="pasos-asistente" aria-label={etiqueta}>
      <ol>
        {pasos.map((p, n) => {
          const estado = n < i ? "hecho" : n === i ? "actual" : "pendiente";
          const contenido = (
            <>
              <span className="numero-paso" aria-hidden="true">
                {n + 1}
              </span>
              <span className="titulo-paso">{p.titulo}</span>
              <span className="detalle-paso">{p.detalle}</span>
            </>
          );
          return (
            <li key={p.id} data-paso={p.id} data-estado={estado} aria-current={estado === "actual" ? "step" : undefined}>
              {estado === "hecho" ? <Link href={enlace(p.id)}>{contenido}</Link> : <span>{contenido}</span>}
            </li>
          );
        })}
      </ol>
      <p className="solo-lector">
        Paso {i + 1} de {pasos.length}: {pasos[i]?.titulo}.
      </p>
    </nav>
  );
}

/**
 * Botones de un paso: «Siguiente» (o el texto que se diga) y «Atrás». Los dos envían el
 * formulario, así que lo escrito en el paso no se pierde al volver.
 */
export function BotonesPaso({
  anterior,
  siguiente,
  textoSiguiente,
}: {
  /** Id del paso anterior; sin él, no hay «Atrás». */
  anterior?: { id: string; titulo: string } | null;
  /** Id del paso siguiente; sin él, no hay «Siguiente». */
  siguiente?: { id: string; titulo: string } | null;
  textoSiguiente?: string;
}) {
  return (
    <div className="botones-paso">
      {siguiente ? (
        <Boton type="submit" name="paso" value={siguiente.id} data-siguiente={siguiente.id}>
          {textoSiguiente ?? `Siguiente: ${siguiente.titulo}`}
        </Boton>
      ) : null}
      {anterior ? (
        <Boton type="submit" name="paso" value={anterior.id} variante="secundario" data-anterior={anterior.id} formNoValidate>
          Atrás: {anterior.titulo}
        </Boton>
      ) : null}
    </div>
  );
}
