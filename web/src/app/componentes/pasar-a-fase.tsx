"use client";

// «Pasar a…» de una tarjeta del tablero de fases (tablero-fases.tsx): lo mismo que arrastrarla
// a otra columna, sin ratón. Es un plegable con un desplegable de las fases a las que puede
// pasar y un botón. Con JavaScript pide la misma confirmación que el arrastre
// (`confirmacionCambioFase`) y cuenta el resultado en la región viva de `ArrastrarFases`; sin
// JavaScript, el formulario va directo a la acción `cambiarDeFase` (abrir el plegable, elegir
// y pulsar el botón ya es decidirlo) y la página vuelve con el cultivo en su columna nueva.

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { cambiarDeFase, type EstadoCultivo } from "../cultivos/acciones";
import { COLUMNAS_TABLERO, valorDestino, type DestinoTablero } from "@/lib/tablero-fases";
import { confirmacionCambioFase, EVENTO_RESULTADO_FASE } from "./arrastrar-fases";
import { useConfirmacion } from "./dialogo-confirmar";
import { avisarSiDemo } from "./guarda-demo";
import { Plegable } from "./plegable";
import { Boton } from "./boton";
import { MensajeResultado } from "./compartidos";

const TITULO_COLUMNA = new Map(COLUMNAS_TABLERO.map((c) => [c.id, c.titulo]));

function avisar(ok: boolean, texto: string) {
  window.dispatchEvent(new CustomEvent(EVENTO_RESULTADO_FASE, { detail: { ok, texto } }));
}

export function PasarAFase({
  cultivoId,
  nombre,
  recetaId,
  fase,
  siguientes,
  opciones,
}: {
  cultivoId: number;
  nombre: string;
  /** La receta que sigue, o `null`. */
  recetaId: string | null;
  /** La fase en la que está (índice y nombre), o `null`. */
  fase: { indice: number; nombre: string } | null;
  /** Fases a las que lleva la suya en la receta. */
  siguientes: number[];
  opciones: DestinoTablero[];
}) {
  const router = useRouter();
  const [estado, accion] = useActionState<EstadoCultivo | null, FormData>(cambiarDeFase, null);
  const [enviando, setEnviando] = useState(false);
  const { confirmar, dialogo } = useConfirmacion();
  if (opciones.length === 0) return null;

  // Agrupadas por receta si hay más de una (un cultivo sin receta puede pasar a cualquiera).
  const recetas = [...new Set(opciones.map((o) => o.recetaId))];
  const opcion = (o: DestinoTablero) => (
    <option key={valorDestino(o)} value={valorDestino(o)}>
      {o.fase} ({TITULO_COLUMNA.get(o.columna)}){o.sigue ? ", sigue la receta" : ""}
    </option>
  );
  const id = `pasar-a-${cultivoId}`;

  return (
    <Plegable
      className="pasar-a-fase"
      forma="discreto"
      resumen="Pasar a…"
      propsResumen={{ "aria-label": `Pasar «${nombre}» a otra fase` }}
      data-pasar-a-fase={cultivoId}
    >
      {dialogo}
      <form
        action={accion}
        className="pila hueco-2"
        data-formulario="pasar-a-fase"
        onSubmit={async (e) => {
          // Con JavaScript: la confirmación del arrastre, y el resultado en la región viva.
          e.preventDefault();
          if (avisarSiDemo()) return;
          const datos = new FormData(e.currentTarget);
          const destino = opciones.find((o) => valorDestino(o) === datos.get("destino"));
          if (!destino) return;
          const aceptado = await confirmar(
            confirmacionCambioFase(
              {
                nombre,
                receta: recetaId ?? "",
                fase: fase ? String(fase.indice) : "",
                faseNombre: fase?.nombre ?? "",
                destinos: siguientes.map(String),
              },
              { recetaId: destino.recetaId, recetaNombre: destino.recetaNombre, soltarFase: String(destino.indice), fase: destino.fase },
            ),
          );
          if (!aceptado) return;
          setEnviando(true);
          avisar(true, `Pasando «${nombre}» a «${destino.fase}»…`);
          try {
            const r = await cambiarDeFase(null, datos);
            avisar(r.ok, r.mensaje);
            router.refresh();
          } catch {
            avisar(false, "No se pudo cambiar la fase: comprueba que la web sigue en marcha y vuelve a intentarlo, o cámbiala desde la página del cultivo.");
          } finally {
            setEnviando(false);
          }
        }}
      >
        <input type="hidden" name="cultivo" value={cultivoId} />
        <label htmlFor={id}>Fase a la que pasa</label>
        <select id={id} name="destino" required defaultValue="">
          <option value="" disabled>
            Elige la fase…
          </option>
          {recetas.length === 1
            ? opciones.map(opcion)
            : recetas.map((r) => {
                const deLaReceta = opciones.filter((o) => o.recetaId === r);
                return (
                  <optgroup key={r} label={deLaReceta[0].recetaNombre}>
                    {deLaReceta.map(opcion)}
                  </optgroup>
                );
              })}
        </select>
        <Boton type="submit" variante="secundario" tamano="pequeno" disabled={enviando}>
          {enviando ? "Cambiando…" : "Cambiar de fase"}
        </Boton>
        <MensajeResultado resultado={estado} />
      </form>
    </Plegable>
  );
}
