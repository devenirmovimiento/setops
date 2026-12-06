// Una receta dibujada como un flujo: sus fases, en orden y unidas por flechas, cada una
// con lo que dura y su perfil, y dentro de cada fase los cultivos que están en ella. Lo usan
// el tablero de `/flujo` (con todos los cultivos de la receta, que se pueden arrastrar a otra
// fase: arrastrar-fases.tsx) y la página de un cultivo (con el suyo, para ver por dónde va).

import Link from "./enlace";
import type { CultivoEnFlujo, NodoFlujo } from "@/lib/flujo";
import { Insignia } from "./compartidos";

function duracion(dias: number | null, hasta: string): string {
  return dias === null ? hasta : dias === 1 ? "1 día" : `${dias} días`;
}

/** La tarjeta de un cultivo dentro de una fase. `arrastrable`: se puede llevar a otra fase. */
export function TarjetaCultivoFlujo({
  cultivo,
  recetaId,
  indice,
  arrastrable,
}: {
  cultivo: CultivoEnFlujo;
  /** La receta y la fase en la que está, o `null` si no tiene. */
  recetaId: string | null;
  indice: number | null;
  arrastrable: boolean;
}) {
  return (
    <li
      className="cultivo-flujo"
      data-cultivo={cultivo.nombre}
      draggable={arrastrable}
      data-cultivo-fase-id={cultivo.id}
      data-receta-actual={recetaId ?? ""}
      data-fase-actual={indice ?? ""}
    >
      <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>
      <span className="meta">
        {cultivo.estacion_nombre} · día {cultivo.dia}
        {cultivo.fase ? ` · día ${cultivo.fase.dia}${cultivo.fase.de !== null ? ` de ${cultivo.fase.de}` : ""} de la fase` : ""}
        {cultivo.fase && cultivo.fase.vuelta > 1 ? ` · ${cultivo.fase.vuelta}.ª vuelta` : ""}
        {cultivo.fase?.hasta ? ` · ${cultivo.fase.hasta}` : ""}
      </span>
      {cultivo.fase?.estado === "pendiente" ? (
        <Insignia tono="aviso">el perfil aún no se ha aplicado</Insignia>
      ) : cultivo.fase?.estado === "fallida" ? (
        <Insignia tono="grave">el perfil no se pudo aplicar</Insignia>
      ) : null}
      {cultivo.fase && !cultivo.manda ? <span className="meta">No manda en su caja: la fase solo se anota.</span> : null}
    </li>
  );
}

export function FlujoReceta({
  recetaId,
  nombre,
  nodos,
  actual,
  arrastrable = false,
}: {
  recetaId: string;
  nombre: string;
  nodos: NodoFlujo[];
  /** Índice de la fase que se resalta (la del cultivo cuya página se está viendo), si la hay. */
  actual?: number | null;
  arrastrable?: boolean;
}) {
  return (
    <ol className="flujo" aria-label={`Fases de la receta ${nombre}`} data-flujo={recetaId}>
      {nodos.map((n) => (
        <li
          key={n.indice}
          className="nodo-flujo"
          data-fase={n.nombre}
          data-fase-actual={actual === n.indice ? "si" : undefined}
          aria-current={actual === n.indice ? "step" : undefined}
          // Destino del arrastre de un cultivo (arrastrar-fases.tsx).
          data-soltar-fase={n.indice}
          data-receta-id={recetaId}
          data-receta-nombre={nombre}
        >
          <div className="nodo-flujo-cabecera">
            <span className="nodo-flujo-paso" aria-hidden="true">
              {n.indice + 1}
            </span>
            <strong>{n.nombre}</strong>
          </div>
          <span className="meta">
            {duracion(n.dias, n.hasta)} · perfil «{n.perfil_nombre}»
          </span>
          {n.salidas.length > 0 ? (
            // Receta con ramas: sus salidas en lista (el dibujo con ramas es cosa del editor).
            <ul className="salidas-flujo" aria-label={`Salidas de ${n.nombre}`}>
              {n.salidas.map((t, k) => (
                <li key={k} className="meta" data-salida={t.fase}>
                  {t.a <= n.indice ? "↺" : "→"} {t.fase}, {t.condicion}
                  {t.rama ? ` («${t.rama}»)` : ""}
                  {t.max_vueltas !== null ? `, hasta ${t.max_vueltas} ${t.max_vueltas === 1 ? "vez" : "veces"}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          {n.cultivos.length > 0 ? (
            <ul className="cultivos-flujo">
              {n.cultivos.map((c) => (
                <TarjetaCultivoFlujo key={c.id} cultivo={c} recetaId={recetaId} indice={n.indice} arrastrable={arrastrable} />
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
