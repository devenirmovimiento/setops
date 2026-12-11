"use client";

// Formulario de una tarea, nueva o para editarla, y los botones de una tarea de la lista.
// Para apuntarla vale en `/tareas` (con todos los campos) y dentro de un cultivo o de una
// estación, donde el vínculo ya está puesto y no se pregunta. Con `tarea`, edita esa tarea
// (en el panel derecho, `PanelEditarTarea` de tareas.tsx): sale rellena y, si nació de una
// receta, de un mantenimiento o de un insumo, solo deja cambiar título, detalle y fecha.

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { EJEMPLOS_TAREA, LONGITUD_TAREA, TIPOS_TAREA, type TipoTarea } from "@/lib/tareas-formato";
import { crear, editar, type EstadoTarea } from "../tareas/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { Plegable } from "./plegable";
import { prepararPlegado } from "./transicion-tarea";
import { useAccionFormulario } from "./usar-accion-formulario";

/** La tarea que se edita, tal y como sale en el formulario. */
export interface TareaEnFormulario {
  id: number;
  tipo: TipoTarea;
  titulo: string;
  detalle: string;
  /** Su día (`AAAA-MM-DD`), o `undefined` si no tiene fecha. */
  vence?: string;
  repetir_dias: number | null;
  cultivo_id: number | null;
  estacion_id: number | null;
  /**
   * De dónde viene, si nació de una receta, un mantenimiento o un insumo («de la receta»):
   * entonces su tipo, su vínculo y su repetición no se cambian.
   */
  origen?: string;
}

export function FormularioTarea({
  tipo: tipoInicial = "general",
  cultivoId,
  estacionId,
  cultivos = [],
  estaciones = [],
  vence,
  tarea,
  volver,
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
  /** La tarea que se edita: el formulario sale relleno y guarda en vez de apuntar. */
  tarea?: TareaEnFormulario;
  /** Al editar, la página a la que volver tras guardar (la misma, sin el panel). */
  volver?: string;
}) {
  const editando = tarea !== undefined;
  const vinculada = tarea?.origen !== undefined;
  const [estado, accion, enviando] = useAccionFormulario<EstadoTarea>(editando ? editar : crear);
  const [tipo, setTipo] = useState<TipoTarea>(tarea?.tipo ?? tipoInicial);
  const [repite, setRepite] = useState(tarea ? tarea.repetir_dias !== null : false);
  // Tras apuntarla, el formulario se vacía: el tipo y «se repite» vuelven también al principio.
  const [marcaVista, setMarcaVista] = useState(0);
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok && !editando) {
      setTipo(tipoInicial);
      setRepite(false);
    }
  }
  const sufijo = tarea ? `editar-${tarea.id}` : `${cultivoId ?? "c"}-${estacionId ?? "e"}`;
  // Al editar, el cultivo y la estación se eligen si hay listas; si no, se conservan.
  const eligeCultivo = !vinculada && (editando || (cultivoId === undefined && estacionId === undefined)) && cultivos.length > 0;
  const eligeEstacion = !vinculada && (editando || (cultivoId === undefined && estacionId === undefined)) && estaciones.length > 0;
  return (
    <form
      {...accion}
      className="formulario-cultivo pila hueco-4 formulario-tarea"
      data-formulario={editando ? "editar-tarea" : "tarea"}
      data-editar-tarea={tarea?.id}
    >
      {tarea ? <input type="hidden" name="id" value={tarea.id} /> : null}
      {tarea && volver ? <input type="hidden" name="volver" value={volver} /> : null}
      {tarea ? (
        <>
          {!eligeCultivo && tarea.cultivo_id !== null ? <input type="hidden" name="cultivo" value={tarea.cultivo_id} /> : null}
          {!eligeEstacion && tarea.estacion_id !== null ? <input type="hidden" name="estacion" value={tarea.estacion_id} /> : null}
          {vinculada ? <input type="hidden" name="tipo" value={tarea.tipo} /> : null}
        </>
      ) : (
        <>
          {cultivoId !== undefined ? <input type="hidden" name="cultivo" value={cultivoId} /> : null}
          {cultivoId === undefined && estacionId !== undefined ? <input type="hidden" name="estacion" value={estacionId} /> : null}
        </>
      )}
      {vinculada ? (
        <p className="meta" data-tarea-vinculada>
          Viene {tarea?.origen}: su tipo, su vínculo y su repetición son los de ahí. Aquí se cambian el título, el detalle y
          la fecha.
        </p>
      ) : null}
      <div className="campos">
        {vinculada ? null : (
          <Campo etiqueta="Tipo">
            <select id={`tipo-tarea-${sufijo}`} name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoTarea)}>
              {(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => (
                <option key={t} value={t}>
                  {TIPOS_TAREA[t]}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <Campo etiqueta="Qué hay que hacer" className="campo-ancho">
          <input
            id={`titulo-tarea-${sufijo}`}
            name="titulo"
            required
            maxLength={LONGITUD_TAREA.titulo}
            autoComplete="off"
            placeholder={EJEMPLOS_TAREA[tipo]}
            defaultValue={tarea?.titulo}
          />
        </Campo>
        <Campo etiqueta="Para cuándo" ayuda={repite ? (editando ? "La próxima vez." : "La primera vez.") : "Vacío: sin fecha."}>
          <input id={`vence-tarea-${sufijo}`} name="vence" type="date" defaultValue={tarea ? tarea.vence : vence} required={repite} />
        </Campo>
      </div>
      {vinculada ? null : (
        <div className="campos">
          {eligeCultivo ? (
            <Campo etiqueta="Cultivo">
              <select id={`cultivo-tarea-${sufijo}`} name="cultivo" defaultValue={tarea?.cultivo_id ?? ""}>
                <option value="">Ninguno</option>
                {cultivos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </Campo>
          ) : null}
          {eligeEstacion ? (
            <Campo etiqueta="Estación">
              <select id={`estacion-tarea-${sufijo}`} name="estacion" defaultValue={tarea?.estacion_id ?? ""}>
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
                    defaultValue={String(tarea?.repetir_dias ?? 7)}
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
      )}
      <Plegable className="pila hueco-4" resumen={editando ? "Detalle" : "Añadir detalle"} abierto={Boolean(tarea?.detalle)}>
        <Campo etiqueta="Detalle">
          <textarea
            id={`detalle-tarea-${sufijo}`}
            name="detalle"
            rows={2}
            maxLength={LONGITUD_TAREA.detalle}
            placeholder={tipo === "compra" ? "Cantidad, dónde comprarlo, enlace…" : undefined}
            defaultValue={tarea?.detalle}
          />
        </Campo>
      </Plegable>
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {editando ? (enviando ? "Guardando…" : "Guardar los cambios") : enviando ? "Apuntando…" : "Apuntar la tarea"}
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
