// Si los cultivos que comparten caja conviven (src/lib/companeros.ts): el veredicto con su palabra, el
// porqué con las cifras de cada variable, lo que no se sabe y, si hay dónde, el enlace a unas
// consignas propuestas, que se abren como un perfil nuevo sin guardar. Dos formas:
// `Convivencia`, el bloque entero (la caja, el traslado y el resumen del asistente), y
// `TextoConvivencia`, una frase para dentro de una opción. Sin hooks ni JavaScript.

import { detalleConvivencia, nombreVariable, tituloConvivencia, type Convivencia as DatosConvivencia, type EstadoVariable, type Veredicto } from "@/lib/companeros";
import Link from "./enlace";
import { Chip } from "./chip";

const TONO: Record<Veredicto, "exito" | "aviso" | "peligro" | "neutro"> = { conviven: "exito", forzando: "aviso", no: "peligro", "sin-datos": "neutro" };

const PALABRA: Record<EstadoVariable, string> = { ideal: "coinciden", forzando: "forzando", no: "no cabe", desconocido: "no se sabe" };

function ChipConvivencia({ c }: { c: DatosConvivencia }) {
  return (
    <Chip tono={TONO[c.veredicto]} data-convivencia={c.veredicto}>
      {tituloConvivencia(c)}
    </Chip>
  );
}

/** El veredicto y su porqué en una línea: solo texto, vale dentro de una etiqueta o de un párrafo. */
export function TextoConvivencia({ c }: { c: DatosConvivencia }) {
  return (
    <>
      <ChipConvivencia c={c} /> {detalleConvivencia(c)}
    </>
  );
}

export function Convivencia({
  c,
  propuesta = null,
}: {
  c: DatosConvivencia;
  /** A dónde lleva «Ver consignas propuestas»; solo se enseña si conviven, aunque sea forzando. */
  propuesta?: string | null;
}) {
  return (
    <div className="pila hueco-2" data-bloque-convivencia={c.veredicto}>
      <p>
        <ChipConvivencia c={c} />
      </p>
      {c.variables.length > 0 ? (
        <ul>
          {c.variables.map((v) => (
            <li key={`${v.magnitud}-${v.noche}`} data-variable={v.magnitud} data-estado={v.estado}>
              <strong>
                {nombreVariable(v)[0].toUpperCase()}
                {nombreVariable(v).slice(1)}
              </strong>{" "}
              ({PALABRA[v.estado]}): {v.texto}.
            </li>
          ))}
        </ul>
      ) : null}
      {c.faltan.length > 0 ? (
        <p className="meta" data-faltan-rangos>
          {c.faltan.join(". ")}. Los rangos se ponen en la ficha de la especie, en <Link href="/recetas">Especies y recetas</Link>.
        </p>
      ) : null}
      {propuesta !== null && (c.veredicto === "conviven" || c.veredicto === "forzando") ? (
        <p className="meta">
          <Link href={propuesta} data-ver-propuesta>
            Ver consignas propuestas
          </Link>
          : se abren como un perfil nuevo para revisarlas. No se aplica nada.
        </p>
      ) : null}
    </div>
  );
}
