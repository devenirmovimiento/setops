"use client";

// Formulario de una tarea nueva y los botones de una tarea de la lista. El formulario vale
// en `/tareas` (con todos los campos) y dentro de un cultivo o de una estación, donde el
// vínculo ya está puesto y no se pregunta.

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { EJEMPLOS_TAREA, LONGITUD_TAREA, TIPOS_TAREA, type TipoTarea } from "@/lib/tareas-formato";
import { crear, type EstadoTarea } from "../tareas/acciones";
import { MensajeResultado } from "./compartidos";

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
    <form action={accion} className="formulario-cultivo formulario-tarea" data-formulario="tarea">
      {cultivoId !== undefined ? <input type="hidden" name="cultivo" value={cultivoId} /> : null}
      {cultivoId === undefined && estacionId !== undefined ? <input type="hidden" name="estacion" value={estacionId} /> : null}
      <div className="campos">
        <div className="campo">
          <label htmlFor={`tipo-tarea-${sufijo}`}>Tipo</label>
          <select id={`tipo-tarea-${sufijo}`} name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoTarea)}>
            {(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => (
              <option key={t} value={t}>
                {TIPOS_TAREA[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo campo-ancho">
          <label htmlFor={`titulo-tarea-${sufijo}`}>Qué hay que hacer</label>
          <input
            id={`titulo-tarea-${sufijo}`}
            name="titulo"
            required
            maxLength={LONGITUD_TAREA.titulo}
            autoComplete="off"
            placeholder={EJEMPLOS_TAREA[tipo]}
          />
        </div>
        <div className="campo">
          <label htmlFor={`vence-tarea-${sufijo}`}>Para cuándo</label>
          <input id={`vence-tarea-${sufijo}`} name="vence" type="date" defaultValue={vence} required={repite} aria-describedby={`ayuda-vence-${sufijo}`} />
          <small className="ayuda" id={`ayuda-vence-${sufijo}`}>
            {repite ? "La primera vez." : "Vacío: sin fecha."}
          </small>
        </div>
      </div>
      <div className="campos">
        {cultivoId === undefined && estacionId === undefined && cultivos.length > 0 ? (
          <div className="campo">
            <label htmlFor={`cultivo-tarea-${sufijo}`}>Cultivo</label>
            <select id={`cultivo-tarea-${sufijo}`} name="cultivo" defaultValue="">
              <option value="">Ninguno</option>
              {cultivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {cultivoId === undefined && estacionId === undefined && estaciones.length > 0 ? (
          <div className="campo">
            <label htmlFor={`estacion-tarea-${sufijo}`}>Estación</label>
            <select id={`estacion-tarea-${sufijo}`} name="estacion" defaultValue="">
              <option value="">Ninguna</option>
              {estaciones.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="campo">
          <label className="casilla">
            <input type="checkbox" checked={repite} onChange={(e) => setRepite(e.target.checked)} /> Se repite
          </label>
          {repite ? (
            <span className="con-unidad aparece">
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
          ) : null}
        </div>
      </div>
      <details className="mas-campos">
        <summary>Añadir detalle</summary>
        <div className="campo">
          <label htmlFor={`detalle-tarea-${sufijo}`}>Detalle</label>
          <textarea
            id={`detalle-tarea-${sufijo}`}
            name="detalle"
            rows={2}
            maxLength={LONGITUD_TAREA.detalle}
            placeholder={tipo === "compra" ? "Cantidad, dónde comprarlo, enlace…" : undefined}
          />
        </div>
      </details>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Apuntando…" : "Apuntar la tarea"}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** El círculo que marca una tarea como hecha; mientras se envía, la tarea se atenúa (CSS). */
export function BotonHecha({ titulo, hecha = false }: { titulo: string; hecha?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className="marcar-tarea"
      aria-busy={pending || undefined}
      aria-label={hecha ? `Volver a dejar pendiente: ${titulo}` : `Marcar como hecha: ${titulo}`}
      title={hecha ? "Volver a dejarla pendiente" : "Marcar como hecha"}
      data-hecha={hecha ? "si" : "no"}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
