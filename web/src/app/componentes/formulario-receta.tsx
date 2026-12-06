"use client";

// Alta y edición de una receta propia: nombre, descripción y hasta MAXIMO_FASES filas de
// fase (las que se dejan en blanco no cuentan), cada una con sus tareas plantilla (las que se
// crean al entrar un cultivo en la fase, src/lib/tareas-receta.ts). Funciona sin JavaScript:
// es un formulario con una acción de servidor, y tras un error vuelve con lo que se había
// escrito.

import { useActionState } from "react";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { guardar, type EstadoReceta, type TareaEscrita, type ValoresReceta } from "../recetas/acciones";
import { MensajeResultado } from "./compartidos";

const TAREA_VACIA: TareaEscrita = { titulo: "", tipo: "cultivo", dia: "", repetir: "" };

export function FormularioReceta({
  id,
  valores,
  perfiles,
  filas,
  diasMin,
  diasMax,
  filasTareas,
}: {
  /** Número de la receta propia que se edita; sin él, es un alta. */
  id?: number;
  valores: ValoresReceta;
  perfiles: { id: string; nombre: string }[];
  /** Filas de fase que se ofrecen. */
  filas: number;
  diasMin: number;
  diasMax: number;
  /** Filas de tarea plantilla por fase. */
  filasTareas: number;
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
            <TareasDeLaFase
              fase={i}
              tareas={f.tareas ?? []}
              filas={filasTareas}
              campo={campo}
              diasMax={diasMax}
            />
          </fieldset>
        );
      })}
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la receta" : "Guardar cambios"}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/**
 * Las tareas plantilla de una fase, plegadas (abiertas si ya tiene alguna): título, tipo, día
 * desde el inicio de la fase y cada cuántos días se repite. Las filas sin título no cuentan.
 */
function TareasDeLaFase({
  fase,
  tareas,
  filas,
  campo,
  diasMax,
}: {
  fase: number;
  tareas: TareaEscrita[];
  filas: number;
  campo: (nombre: string) => string;
  diasMax: number;
}) {
  const escritas = tareas.filter((t) => t.titulo.trim()).length;
  const ayuda = campo(`fase-${fase}-tareas-ayuda`);
  return (
    <details className="tareas-fase" open={escritas > 0} data-tareas-fase={fase}>
      <summary>
        Tareas al entrar en la fase{escritas > 0 ? ` (${escritas})` : ""}
      </summary>
      <p className="ayuda" id={ayuda}>
        Se crean solas, ligadas al cultivo, cuando entra en esta fase. El día cuenta desde el inicio de la fase (0 = el
        mismo día) y tiene que caer dentro de ella. Deja en blanco el título de las que sobren.
      </p>
      {Array.from({ length: filas }, (_, j) => {
        const t = tareas[j] ?? TAREA_VACIA;
        const id = (nombre: string) => campo(`fase-${fase}-tarea-${j}-${nombre}`);
        const nombre = (n: string) => `fase_${fase}_tarea_${j}_${n}`;
        return (
          <div key={j} className="campos tarea-plantilla" role="group" aria-label={`Tarea ${j + 1} de la fase ${fase + 1}`}>
            <div className="campo">
              <label htmlFor={id("titulo")}>Tarea</label>
              <input
                id={id("titulo")}
                name={nombre("titulo")}
                defaultValue={t.titulo}
                maxLength={120}
                placeholder={j === 0 ? "Revisar si hay contaminación" : undefined}
                aria-describedby={ayuda}
                autoComplete="off"
              />
            </div>
            <div className="campo">
              <label htmlFor={id("tipo")}>Tipo</label>
              <select id={id("tipo")} name={nombre("tipo")} defaultValue={t.tipo || "cultivo"}>
                {Object.entries(TIPOS_TAREA).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor={id("dia")}>Día</label>
              <input
                id={id("dia")}
                name={nombre("dia")}
                type="number"
                min={0}
                max={diasMax}
                step={1}
                defaultValue={t.dia}
                placeholder="0"
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
            <div className="campo">
              <label htmlFor={id("repetir")}>Repetir cada</label>
              <span className="con-unidad">
                <input
                  id={id("repetir")}
                  name={nombre("repetir")}
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  defaultValue={t.repetir}
                  inputMode="numeric"
                  autoComplete="off"
                />
                <span className="unidad">días</span>
              </span>
            </div>
          </div>
        );
      })}
    </details>
  );
}
