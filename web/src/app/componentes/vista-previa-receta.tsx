// Vista previa de una receta (`previsualizar`, src/lib/grafo-receta.ts): el calendario que
// saldría con una fecha de inicio si todo fuera por días, con cada fase en su día y las que
// esperan a un hito o a una decisión marcadas con texto. Sin hooks: la pinta el servidor en
// /recetas y el editor visual en el navegador.

import { etiquetaFase, type VistaPrevia } from "@/lib/grafo-receta";
import { Chip } from "@/app/componentes/chip";
import { formatoFecha } from "@/lib/fechas";

const ESPERA: Record<NonNullable<VistaPrevia["pasos"][number]["espera"]>["tipo"], string> = {
  hito: "espera un hito",
  decision: "espera una decisión",
  "hito-o-decision": "espera un hito o una decisión",
  cierre: "fase final",
};

export function VistaPreviaReceta({ previa, zona }: { previa: VistaPrevia; zona: string }) {
  const fecha = formatoFecha("diaSemana", zona);
  if (previa.pasos.length === 0) return <p className="meta">La receta aún no tiene fases.</p>;
  return (
    <ol className="vista-previa-receta" data-vista-previa>
      {previa.pasos.map((p, i) => (
        <li key={i} data-paso-previa={p.fase} data-espera={p.espera?.tipo}>
          <span className="vista-previa-fecha">
            {p.estimada ? "hacia el " : ""}
            {fecha.format(new Date(p.empieza * 1000))}
          </span>{" "}
          <strong>{etiquetaFase(p.fase, p.vuelta)}</strong>
          {p.dias !== null ? <span className="meta"> · {p.dias === 1 ? "1 día" : `${p.dias} días`}</span> : null}
          {p.fuera ? <span className="meta" data-fuera-de-la-caja> · fuera de la caja</span> : null}
          {p.espera ? (
            <>
              {" "}
              <Chip tono={p.espera.tipo === "cierre" ? "neutro" : "aviso"}>{ESPERA[p.espera.tipo]}</Chip>{" "}
              <span className="meta">
                {p.espera.texto}
                {p.espera.tipo !== "cierre" && p.dias !== null && i < previa.pasos.length - 1
                  ? `; si llega al acabar ${p.dias === 1 ? "su día" : `sus ${p.dias} días`}, sigue así:`
                  : ""}
              </span>
            </>
          ) : null}
        </li>
      ))}
      {previa.cortada ? <li className="meta">… y sigue dando vueltas: el bucle no tiene límite.</li> : null}
    </ol>
  );
}
