"use client";

// Alta y edición de una receta propia: nombre, descripción y hasta MAXIMO_FASES filas de
// fase (las que se dejan en blanco no cuentan). Funciona sin JavaScript: es un formulario
// con una acción de servidor, y tras un error vuelve con lo que se había escrito.

import { useActionState } from "react";
import { guardar, type EstadoReceta, type ValoresReceta } from "../recetas/acciones";

export function FormularioReceta({
  id,
  valores,
  perfiles,
  filas,
  diasMin,
  diasMax,
}: {
  /** Número de la receta propia que se edita; sin él, es un alta. */
  id?: number;
  valores: ValoresReceta;
  perfiles: { id: string; nombre: string }[];
  /** Filas de fase que se ofrecen. */
  filas: number;
  diasMin: number;
  diasMax: number;
}) {
  const [estado, accion, enviando] = useActionState<EstadoReceta | null, FormData>(guardar, null);
  // Tras un error se pinta lo escrito; tras un alta correcta, el formulario vuelve vacío.
  const v = estado?.valores ?? valores;
  const sufijo = id === undefined ? "alta" : `edicion-${id}`;
  const campo = (nombre: string) => `${nombre}-receta-${sufijo}`;
  return (
    <form action={accion} className="formulario-cultivo formulario-receta" key={estado?.marca ?? 0}>
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campos">
        <div className="campo">
          <label htmlFor={campo("nombre")}>Nombre</label>
          <input
            id={campo("nombre")}
            name="nombre"
            defaultValue={v.nombre}
            required
            maxLength={60}
            placeholder="Gírgola de invierno"
            autoComplete="off"
          />
        </div>
        <div className="campo">
          <label htmlFor={campo("descripcion")}>Descripción</label>
          <input
            id={campo("descripcion")}
            name="descripcion"
            defaultValue={v.descripcion}
            maxLength={300}
            autoComplete="off"
          />
        </div>
      </div>
      <p className="ayuda" id={campo("ayuda")}>
        Las fases van en orden. Deja en blanco las filas que sobren. La duración va de {diasMin} a {diasMax} días; solo
        la última fase puede ir sin ella (dura hasta que se cierre el cultivo).
      </p>
      {Array.from({ length: filas }, (_, i) => {
        const f = v.fases[i] ?? { nombre: "", perfil: "", dias: "" };
        return (
          <fieldset key={i} className="fase-receta">
            <legend>Fase {i + 1}</legend>
            <div className="campos">
              <div className="campo">
                <label htmlFor={campo(`fase-nombre-${i}`)}>Nombre</label>
                <input
                  id={campo(`fase-nombre-${i}`)}
                  name={`fase_nombre_${i}`}
                  defaultValue={f.nombre}
                  maxLength={40}
                  required={i === 0}
                  placeholder={i === 0 ? "Incubación" : i === 1 ? "Fructificación" : undefined}
                  autoComplete="off"
                />
              </div>
              <div className="campo">
                <label htmlFor={campo(`fase-perfil-${i}`)}>Perfil</label>
                <select
                  id={campo(`fase-perfil-${i}`)}
                  name={`fase_perfil_${i}`}
                  defaultValue={perfiles.some((p) => p.id === f.perfil) ? f.perfil : ""}
                  required={i === 0}
                >
                  <option value="">{i === 0 ? "Elige uno" : "Ninguno"}</option>
                  {perfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={campo(`fase-dias-${i}`)}>Duración</label>
                <span className="con-unidad">
                  <input
                    id={campo(`fase-dias-${i}`)}
                    name={`fase_dias_${i}`}
                    type="number"
                    min={diasMin}
                    max={diasMax}
                    step={1}
                    defaultValue={f.dias}
                    inputMode="numeric"
                    aria-describedby={campo("ayuda")}
                    autoComplete="off"
                  />
                  <span className="unidad">días</span>
                </span>
              </div>
            </div>
          </fieldset>
        );
      })}
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la receta" : "Guardar cambios"}
        </button>
      </div>
      <div role="status">{estado ? <p className={estado.ok ? "aviso" : "error"}>{estado.mensaje}</p> : null}</div>
    </form>
  );
}
