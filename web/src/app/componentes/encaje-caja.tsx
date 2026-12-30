// Si una caja puede con una especie (src/lib/encaje.ts), con lo que ha conseguido hasta ahora: el
// veredicto con su palabra, el motivo de cada variable y qué ayudaría, con su enlace a la guía de
// construcción. Dos formas: `TextoEncaje`, para dentro de una opción del asistente y de su resumen, y
// `EnTusCajas`, el bloque de la ficha de una especie. Solo informa. Sin hooks ni JavaScript.

import { AYUDAS, DIAS_ENCAJE, NOMBRE_VEREDICTO, textoConseguido, type EncajeCaja, type EncajeVariable, type VeredictoEncaje } from "@/lib/encaje";
import { REGISTRO_MAGNITUDES } from "@/lib/magnitudes";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { Chip } from "./chip";
import Link from "./enlace";
import { Plegable } from "./plegable";

const TONO: Record<VeredictoEncaje, "exito" | "aviso" | "peligro" | "neutro"> = { llega: "exito", justo: "aviso", no: "peligro", "sin-datos": "neutro" };

/** Cuántas cajas se enseñan con sus motivos en la ficha de una especie; de las demás, el nombre. */
export const MAXIMO_CAJAS_FICHA = 3;

function Variable({ v }: { v: EncajeVariable }) {
  return (
    <span data-encaje-variable={v.magnitud} data-veredicto={v.veredicto}>
      <Chip tono={TONO[v.veredicto]}>
        {REGISTRO_MAGNITUDES[v.magnitud].corto}: {NOMBRE_VEREDICTO[v.veredicto]}
      </Chip>{" "}
      {v.pide}: {v.motivo}.
      {v.ayuda ? (
        <>
          {" "}
          Ayudaría{" "}
          <Link href={AYUDAS[v.ayuda].href} data-ayudaria={v.ayuda}>
            {AYUDAS[v.ayuda].texto}
          </Link>
          .
        </>
      ) : null}
    </span>
  );
}

/** Una línea por variable. Solo elementos de texto: vale dentro de una etiqueta. */
export function TextoEncaje({ e }: { e: EncajeCaja }) {
  return (
    <span className="encaje-caja" data-encaje={e.veredicto}>
      {e.variables.map((v) => (
        <Variable key={v.magnitud} v={v} />
      ))}
    </span>
  );
}

/** «En tus cajas»: las que mejor encajan con la especie, con sus motivos y lo que han medido. Recibe las cajas ya ordenadas. */
export function EnTusCajas({ especie, cajas }: { especie: string; cajas: readonly { id: number; nombre: string; encaje: EncajeCaja }[] }) {
  if (cajas.length === 0) return null;
  const resto = cajas.slice(MAXIMO_CAJAS_FICHA);
  return (
    <Plegable forma="titulo" resumen={`En tus cajas: ${resumen(cajas.map((c) => c.encaje))}`} data-en-tus-cajas={especie}>
      <ul className="lista-limpia pila">
        {cajas.slice(0, MAXIMO_CAJAS_FICHA).map((c) => (
          <li key={c.id} data-caja-encaje={c.nombre}>
            <strong>
              <Link href={rutaSeccion(c.id, "ahora")}>{c.nombre}</Link>
            </strong>
            <TextoEncaje e={c.encaje} />
            {c.encaje.conseguido.length > 0 ? (
              <span className="meta" data-conseguido>
                Lo que ha medido. {c.encaje.conseguido.map(textoConseguido).join(". ")}.
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {resto.length > 0 ? (
        <p className="meta" data-otras-cajas>
          Las demás, de mejor a peor: {resto.map((c) => `${c.nombre} (${NOMBRE_VEREDICTO[c.encaje.veredicto]})`).join(", ")}.
        </p>
      ) : null}
      <p className="meta">
        Según las medias por hora de los últimos {DIAS_ENCAJE} días y, si las hay, las del mismo mes de otros años: en otra época del
        año puede cambiar. Es una orientación: no impide empezar un cultivo en ninguna.
      </p>
    </Plegable>
  );
}

/** «una llega, 2 justo, una no se sabe». */
function resumen(encajes: readonly EncajeCaja[]): string {
  return (["llega", "justo", "sin-datos", "no"] as const)
    .flatMap((v) => {
      const n = encajes.filter((e) => e.veredicto === v).length;
      return n === 0 ? [] : [`${n === 1 ? "una" : n} ${n > 1 && v !== "justo" ? { llega: "llegan", no: "no llegan", "sin-datos": "no se sabe" }[v] : NOMBRE_VEREDICTO[v]}`];
    })
    .join(", ");
}
