// Una receta dibujada como un flujo: sus fases colocadas por niveles (de izquierda a derecha,
// de arriba abajo en pantallas estrechas) con `colocarGrafo` (src/lib/grafo-receta.ts), y sus
// transiciones como flechas con la condición escrita; las que vuelven atrás, como arcos
// discontinuos con ↺ (flechas-flujo.tsx, que las traza en el navegador). Cada fase lleva lo
// que dura, su perfil y los cultivos que están en ella. Lo usan el tablero de `/flujo` (con
// todos los cultivos de la receta, que se pueden arrastrar a otra fase: arrastrar-fases.tsx)
// y la página de un cultivo (con el suyo, para ver por dónde va).
//
// Sin JavaScript no hay flechas: en una receta con ramas cada fase dice sus salidas en lista
// (que se quedan para los lectores de pantalla cuando hay dibujo), y en una lineal una «→»
// entre fase y fase.

import type { CSSProperties } from "react";
import Link from "./enlace";
import type { CultivoEnFlujo, NodoFlujo } from "@/lib/flujo";
import { aristasDeReceta, colocarGrafo, transicionesLineales } from "@/lib/grafo-receta";
import { extrasDePerfil } from "@/lib/umbral-riego";
import type { TransicionReceta } from "@/lib/recetas";
import { FlechasFlujo } from "./flechas-flujo";
import { FormularioSalidas } from "./formularios-cultivo";
import { Chip } from "@/app/componentes/chip";

function duracion(dias: number | null, hasta: string): string {
  return dias === null ? hasta : dias === 1 ? "1 día" : `${dias} días`;
}

/** La tarjeta de un cultivo dentro de una fase. `arrastrable`: se puede llevar a otra fase. */
export function TarjetaCultivoFlujo({
  cultivo,
  recetaId,
  indice,
  arrastrable,
  destinos = [],
  faseNombre = "",
}: {
  cultivo: CultivoEnFlujo;
  /** La receta y la fase en la que está, o `null` si no tiene. */
  recetaId: string | null;
  indice: number | null;
  arrastrable: boolean;
  /** Fases a las que su fase tiene transición: al arrastrarlo se destacan (arrastrar-fases.tsx). */
  destinos?: number[];
  /** Nombre de la fase en la que está, para el aviso de saltarse el flujo. */
  faseNombre?: string;
}) {
  const salidas = arrastrable ? (cultivo.salidas ?? []) : [];
  return (
    <li
      className="cultivo-flujo"
      data-cultivo={cultivo.nombre}
      draggable={arrastrable}
      data-cultivo-fase-id={cultivo.id}
      data-receta-actual={recetaId ?? ""}
      data-fase-actual={indice ?? ""}
      data-destinos={destinos.join(" ")}
      data-fase-nombre={faseNombre || undefined}
    >
      <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>
      <span className="meta">
        {cultivo.estacion_nombre} · día {cultivo.dia}
        {cultivo.fase ? ` · día ${cultivo.fase.dia}${cultivo.fase.de !== null ? ` de ${cultivo.fase.de}` : ""} de la fase` : ""}
        {cultivo.fase && cultivo.fase.vuelta > 1 ? ` · ${cultivo.fase.vuelta}.ª vuelta` : ""}
        {cultivo.fase?.hasta ? ` · ${cultivo.fase.hasta}` : ""}
      </span>
      {cultivo.fase?.estado === "pendiente" ? (
        <Chip tono="aviso">sus consignas aún no se han aplicado</Chip>
      ) : cultivo.fase?.estado === "fallida" ? (
        <Chip tono="peligro">sus consignas no se pudieron aplicar</Chip>
      ) : null}
      {cultivo.fase && !cultivo.manda ? <span className="meta">No manda en su caja: la fase solo se anota.</span> : null}
      {salidas.length > 0 ? (
        // Las salidas a mano de su fase, como botones: se pasan sin arrastrar.
        <FormularioSalidas
          cultivoId={cultivo.id}
          compacto
          salidas={salidas.map((s) => ({ ...s, condicion: "manual" as const, texto: "a mano" }))}
        />
      ) : null}
    </li>
  );
}

export function FlujoReceta({
  recetaId,
  nombre,
  nodos,
  transiciones,
  actual,
  arrastrable = false,
}: {
  recetaId: string;
  nombre: string;
  nodos: NodoFlujo[];
  /** Las transiciones de la receta; sin ellas, cada fase con duración pasa a la siguiente. */
  transiciones?: TransicionReceta[];
  /** Índice de la fase que se resalta (la del cultivo cuya página se está viendo), si la hay. */
  actual?: number | null;
  arrastrable?: boolean;
}) {
  const lista = transiciones ?? transicionesLineales(nodos);
  const colocacion = colocarGrafo(nodos.length, lista);
  const aristas = aristasDeReceta(nodos, lista, colocacion);
  const lineal = JSON.stringify(lista) === JSON.stringify(transicionesLineales(nodos));
  return (
    <div
      className="flujo-grafo"
      data-flujo={recetaId}
      data-lineal={lineal ? "si" : undefined}
      data-vueltas={aristas.some((a) => a.tipo === "vuelta") ? "si" : undefined}
      data-saltos={aristas.some((a) => a.tipo === "salto") ? "si" : undefined}
      data-arcos-vertical={aristas.some((a) => a.tipoVertical !== "avance") ? "si" : undefined}
    >
      <ol className="flujo" aria-label={`Fases de la receta ${nombre}`}>
        {nodos.map((n) => {
          const pos = colocacion.nodos[n.indice];
          const destinos = [...new Set(lista.filter((t) => t.desde === n.indice).map((t) => t.a))];
          return (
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
              data-nodo-grafo={n.indice}
              data-nivel={pos?.nivel}
              style={{ "--col": (pos?.nivel ?? n.indice) + 1, "--fil": (pos?.fila ?? 0) + 1, "--ord": (pos?.orden ?? n.indice) + 1 } as CSSProperties}
            >
              <div className="nodo-flujo-cabecera fila fila-continua">
                <span className="nodo-flujo-paso" aria-hidden="true">
                  {n.indice + 1}
                </span>
                <strong>{n.nombre}</strong>
              </div>
              <span className="meta">
                {duracion(n.dias, n.hasta)}
                {n.fuera ? (
                  <span data-fuera-de-la-caja> · fuera de la caja</span>
                ) : (
                  <>
                    {" "}
                    · perfil «{n.perfil_nombre}»{extrasDePerfil(n) ? ` · ${extrasDePerfil(n)}` : ""}
                  </>
                )}
              </span>
              {n.salidas.length > 0 ? (
                // Receta con ramas: sus salidas en texto (con el dibujo, solo para lectores de pantalla).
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
                    <TarjetaCultivoFlujo
                      key={c.id}
                      cultivo={c}
                      recetaId={recetaId}
                      indice={n.indice}
                      arrastrable={arrastrable}
                      destinos={destinos}
                      faseNombre={n.nombre}
                    />
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
      <FlechasFlujo aristas={aristas} />
    </div>
  );
}
