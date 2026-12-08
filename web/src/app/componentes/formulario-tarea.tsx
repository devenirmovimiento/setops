"use client";

// Formulario de una tarea nueva y los botones de una tarea de la lista. El formulario vale
// en `/tareas` (con todos los campos) y dentro de un cultivo o de una estación, donde el
// vínculo ya está puesto y no se pregunta.

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { EJEMPLOS_TAREA, LONGITUD_TAREA, TIPOS_TAREA, type TipoTarea } from "@/lib/tareas-formato";
import { crear, type EstadoTarea } from "../tareas/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { Plegable } from "./plegable";
import { prepararPlegado } from "./transicion-tarea";

export function FormularioTarea({
  tipo: tipoInicial = "general",
  cultivoId,
  estacionId,
  cultivos = [],
  estaciones = [],
  vence,
}: {
  tipo?: TipoTarea;
  /** Si viene, la tarea es de ese cultivo y no se pregunta. */
  cultivoId?: number;
  /** Si viene (y no hay cultivo), la tarea es de esa estación y no se pregunta. */
  estacionId?: number;
  cultivos?: { id: number; nombre: string }[];
  estaciones?: { id: number; nombre: string }[];
  /** Día propuesto (`AAAA-MM-DD`), p. ej. el que se pulsó en el calendario. */
  vence?: string;
}) {
  const [estado, accion, enviando] = useActionState<EstadoTarea | null, FormData>(crear, null);
  const [tipo, setTipo] = useState<TipoTarea>(tipoInicial);
  const [repite, setRepite] = useState(false);
  // Tras apuntarla, el formulario se vacía: el tipo y «se repite» vuelven también al principio.
  const [marcaVista, setMarcaVista] = useState(0);
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok) {
      setTipo(tipoInicial);
      setRepite(false);
    }
  }
  const sufijo = `${cultivoId ?? "c"}-${estacionId ?? "e"}`;
  return (
    <form action={accion} className="formulario-cultivo pila hueco-4 formulario-tarea" data-formulario="tarea">
      {cultivoId !== undefined ? <input type="hidden" name="cultivo" value={cultivoId} /> : null}
      {cultivoId === undefined && estacionId !== undefined ? <input type="hidden" name="estacion" value={estacionId} /> : null}
      <div className="campos">
        <Campo etiqueta="Tipo">
          <select id={`tipo-tarea-${sufijo}`} name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoTarea)}>
            {(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => (
              <option key={t} value={t}>
                {TIPOS_TAREA[t]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Qué hay que hacer" className="campo-ancho">
          <input
            id={`titulo-tarea-${sufijo}`}
            name="titulo"
            required
            maxLength={LONGITUD_TAREA.titulo}
            autoComplete="off"
            placeholder={EJEMPLOS_TAREA[tipo]}
          />
        </Campo>
        <Campo etiqueta="Para cuándo" ayuda={repite ? "La primera vez." : "Vacío: sin fecha."}>
          <input id={`vence-tarea-${sufijo}`} name="vence" type="date" defaultValue={vence} required={repite} />
        </Campo>
      </div>
      <div className="campos">
        {cultivoId === undefined && estacionId === undefined && cultivos.length > 0 ? (
          <Campo etiqueta="Cultivo">
            <select id={`cultivo-tarea-${sufijo}`} name="cultivo" defaultValue="">
              <option value="">Ninguno</option>
              {cultivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </Campo>
        ) : null}
        {cultivoId === undefined && estacionId === undefined && estaciones.length > 0 ? (
          <Campo etiqueta="Estación">
            <select id={`estacion-tarea-${sufijo}`} name="estacion" defaultValue="">
              <option value="">Ninguna</option>
              {estaciones.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
        ) : null}
        <CampoCasilla
          etiqueta="Se repite"
          extra={
            repite ? (
              <span className="con-unidad fila fila-continua aparece">
                <span className="unidad">cada</span>
                <input
                  name="repetir_dias"
                  inputMode="numeric"
                  required
                  defaultValue="7"
                  aria-label="Cada cuántos días se repite"
                  autoComplete="off"
                />
                <span className="unidad">días</span>
              </span>
            ) : null
          }
        >
          <input type="checkbox" checked={repite} onChange={(e) => setRepite(e.target.checked)} />
        </CampoCasilla>
      </div>
      <Plegable className="pila hueco-4" resumen="Añadir detalle">
        <Campo etiqueta="Detalle">
          <textarea
            id={`detalle-tarea-${sufijo}`}
            name="detalle"
            rows={2}
            maxLength={LONGITUD_TAREA.detalle}
            placeholder={tipo === "compra" ? "Cantidad, dónde comprarlo, enlace…" : undefined}
          />
        </Campo>
      </Plegable>
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Apuntando…" : "Apuntar la tarea"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/**
 * El círculo que marca una tarea como hecha; mientras se envía, se rellena y la marca se
 * dibuja, y la tarea se tacha (componentes/tareas.css). `pathLength` 1: el trazo de la marca
 * mide 1, para dibujarlo con `stroke-dasharray`.
 */
export function BotonHecha({ titulo, hecha = false }: { titulo: string; hecha?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Boton
      type="submit"
      variante="plano"
      className="marcar-tarea"
      aria-busy={pending || undefined}
      aria-label={hecha ? `Volver a dejar pendiente: ${titulo}` : `Marcar como hecha: ${titulo}`}
      title={hecha ? "Volver a dejarla pendiente" : "Marcar como hecha"}
      data-hecha={hecha ? "si" : "no"}
      // Cuando la tarea se vaya de la lista, su tarjeta se plegará (transicion-tarea.tsx).
      onClick={prepararPlegado}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        <path d="M3.5 8.5l3 3 6-7" pathLength={1} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Boton>
  );
}
