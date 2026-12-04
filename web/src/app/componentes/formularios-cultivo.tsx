"use client";

// Formularios de los cultivos: alta y edición, cierre, anotación rápida en el diario y
// cambio de fase programado.
// Las acciones validan en el servidor (src/lib/cultivos.ts) y devuelven el resultado aquí.

import Link from "next/link";
import { useActionState, useState } from "react";
import { ESPECIES, buscarEspecie } from "@/lib/especies";
import { anotarEnDiario, cerrar, crear, editar, programarFase, type EstadoCultivo } from "../cultivos/acciones";

function Resultado({ estado }: { estado: EstadoCultivo | null }) {
  // Región estable: el resultado se anuncia al llegar, no al pintar la página.
  return <div role="status">{estado ? <p className={estado.ok ? "aviso" : "error"}>{estado.mensaje}</p> : null}</div>;
}

export interface ValoresCultivo {
  id?: number;
  estacion?: number;
  nombre: string;
  especie: string;
  sustrato: string;
  sustrato_g: number | null;
  /** `AAAA-MM-DD`. */
  inicio: string;
  notas: string;
}

/** Alta (con selector de estación) o edición de un cultivo. */
export function FormularioCultivo({
  valores,
  estaciones,
  recetas,
}: {
  valores: ValoresCultivo;
  /** Solo en el alta: recetas con las que se puede empezar (`resumen`: sus fases en una línea). */
  recetas?: { id: string; nombre: string; resumen: string }[];
  /** Solo en el alta: estaciones donde se puede empezar un cultivo. */
  estaciones?: { id: number; nombre: string; ocupada: string | null }[];
}) {
  const alta = valores.id === undefined;
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(alta ? crear : editar, null);
  const sufijo = alta ? "alta" : `edicion-${valores.id}`;
  const id = (campo: string) => `${campo}-${sufijo}`;
  // Receta elegida en el alta. Al escribir una especie del catálogo se propone la suya,
  // salvo que la persona ya haya elegido otra a mano.
  const [receta, setReceta] = useState("");
  const [recetaAMano, setRecetaAMano] = useState(false);
  const [propuesta, setPropuesta] = useState<string | null>(null);
  const alCambiarEspecie = (texto: string) => {
    if (!alta || !recetas) return;
    const especie = buscarEspecie(texto);
    const suya = especie ? recetas.find((r) => r.id === especie.receta) : undefined;
    if (!especie || !suya) {
      // Lo propuesto se retira; lo elegido a mano se queda.
      if (!recetaAMano) setReceta("");
      setPropuesta(null);
      return;
    }
    if (!recetaAMano) setReceta(suya.id);
    setPropuesta(
      recetaAMano && receta !== suya.id
        ? `Para ${especie.nombre.toLowerCase()} hay una receta de partida: «${suya.nombre}».`
        : `Receta propuesta para ${especie.nombre.toLowerCase()}: «${suya.nombre}». Puedes cambiarla.`,
    );
  };
  return (
    <form action={accion} className="formulario-cultivo">
      {alta ? null : <input type="hidden" name="id" value={valores.id} />}
      <div className="campos">
        {estaciones ? (
          <div className="campo">
            <label htmlFor={id("estacion")}>Estación</label>
            <select id={id("estacion")} name="estacion" defaultValue={valores.estacion ?? ""} required>
              <option value="" disabled>
                Elige una
              </option>
              {estaciones.map((e) => (
                <option key={e.id} value={e.id} disabled={e.ocupada !== null}>
                  {e.ocupada ? `${e.nombre} (en curso: ${e.ocupada})` : e.nombre}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="campo">
          <label htmlFor={id("nombre")}>Nombre</label>
          <input
            id={id("nombre")}
            name="nombre"
            defaultValue={valores.nombre}
            required
            maxLength={80}
            placeholder="Gírgola, lote 3"
            autoComplete="off"
          />
        </div>
        <div className="campo">
          <label htmlFor={id("especie")}>Especie</label>
          <input
            id={id("especie")}
            name="especie"
            defaultValue={valores.especie}
            maxLength={80}
            placeholder="Pleurotus ostreatus"
            autoComplete="off"
            list={id("especies")}
            aria-describedby={id("ayuda-especie")}
            onChange={(e) => alCambiarEspecie(e.target.value)}
          />
          {/* Sugerencias del catálogo (src/lib/especies.ts); se puede escribir cualquier otra. */}
          <datalist id={id("especies")}>
            {ESPECIES.map((e) => (
              <option key={e.clave} value={e.cientifico}>
                {e.nombre}
              </option>
            ))}
          </datalist>
          <small className="ayuda" id={id("ayuda-especie")}>
            Texto libre. Las del catálogo tienen <Link href="/especies">ficha</Link>
            {alta && recetas ? " y proponen su receta" : ""}.
          </small>
        </div>
        <div className="campo">
          <label htmlFor={id("sustrato")}>Sustrato</label>
          <input
            id={id("sustrato")}
            name="sustrato"
            defaultValue={valores.sustrato}
            maxLength={120}
            placeholder="Paja pasteurizada"
            autoComplete="off"
          />
        </div>
        <div className="campo">
          <label htmlFor={id("sustrato_g")}>Peso del sustrato</label>
          <span className="con-unidad">
            <input
              id={id("sustrato_g")}
              name="sustrato_g"
              defaultValue={valores.sustrato_g ?? ""}
              inputMode="decimal"
              aria-describedby={id("ayuda-sustrato")}
              autoComplete="off"
            />
            <span className="unidad">g</span>
          </span>
          <small className="ayuda" id={id("ayuda-sustrato")}>
            Opcional. En seco, para calcular la eficiencia biológica.
          </small>
        </div>
        <div className="campo">
          <label htmlFor={id("inicio")}>Inicio</label>
          <input id={id("inicio")} name="inicio" type="date" defaultValue={valores.inicio} required />
        </div>
        {alta && recetas && recetas.length > 0 ? (
          <div className="campo">
            <label htmlFor={id("receta")}>Receta</label>
            <select
              id={id("receta")}
              name="receta"
              value={receta}
              onChange={(e) => {
                setReceta(e.target.value);
                setRecetaAMano(true);
                setPropuesta(null);
              }}
              aria-describedby={`${id("propuesta-receta")} ${id("ayuda-receta")}`}
            >
              <option value="">Sin receta</option>
              {recetas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre}: {r.resumen}
                </option>
              ))}
            </select>
            <small className="ayuda" id={id("propuesta-receta")} aria-live="polite">
              {propuesta ?? ""}
            </small>
            <small className="ayuda" id={id("ayuda-receta")}>
              Opcional. Programa sola el perfil de cada fase: la primera se aplica al momento y las siguientes a las
              09:00 del día que les toca, contando desde el inicio.
            </small>
          </div>
        ) : null}
      </div>
      <div className="campo">
        <label htmlFor={id("notas")}>Notas</label>
        <textarea id={id("notas")} name="notas" defaultValue={valores.notas} maxLength={2000} rows={3} />
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : alta ? "Empezar el cultivo" : "Guardar cambios"}
        </button>
      </div>
      <Resultado estado={estado} />
    </form>
  );
}

/** Cierre de un cultivo en curso. */
export function FormularioCierre({ id, hoy }: { id: number; hoy: string }) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(cerrar, null);
  return (
    <form action={accion} className="formulario-cultivo">
      <input type="hidden" name="id" value={id} />
      <div className="fila">
        <label htmlFor={`fin-${id}`}>Fecha de cierre</label>
        <input id={`fin-${id}`} name="fin" type="date" defaultValue={hoy} max={hoy} required className="corto" />
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Cerrando…" : "Cerrar el cultivo"}
        </button>
      </div>
      <Resultado estado={estado} />
    </form>
  );
}

const TIPOS: { valor: string; texto: string }[] = [
  { valor: "nota", texto: "Nota" },
  { valor: "fase", texto: "Cambio de fase" },
  { valor: "cosecha", texto: "Cosecha" },
  { valor: "incidencia", texto: "Incidencia" },
];

/** Anotación rápida en el diario. La fecha, vacía, es ahora. */
export function FormularioAnotacion({ cultivoId }: { cultivoId: number }) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(anotarEnDiario, null);
  const [tipo, setTipo] = useState("nota");
  return (
    <form action={accion} className="formulario-cultivo" id="anotar">
      <input type="hidden" name="cultivo" value={cultivoId} />
      <fieldset className="tipos-anotacion">
        <legend>Tipo</legend>
        {TIPOS.map((t) => (
          <label key={t.valor}>
            <input
              type="radio"
              name="tipo"
              value={t.valor}
              checked={tipo === t.valor}
              onChange={() => setTipo(t.valor)}
            />{" "}
            {t.texto}
          </label>
        ))}
      </fieldset>
      <div className="campo">
        <label htmlFor="texto-anotacion">
          {tipo === "fase" ? "Fase a la que pasa" : tipo === "cosecha" ? "Comentario (opcional)" : "Texto"}
        </label>
        <textarea
          id="texto-anotacion"
          name="texto"
          rows={2}
          maxLength={2000}
          required={tipo !== "cosecha"}
          placeholder={tipo === "fase" ? "Fructificación" : undefined}
        />
      </div>
      <div className="campos">
        {tipo === "cosecha" ? (
          <div className="campo">
            <label htmlFor="peso-anotacion">Peso cosechado</label>
            <span className="con-unidad">
              <input id="peso-anotacion" name="peso_g" inputMode="decimal" autoComplete="off" />
              <span className="unidad">g</span>
            </span>
          </div>
        ) : null}
        <div className="campo">
          <label htmlFor="ts-anotacion">Cuándo</label>
          <input id="ts-anotacion" name="ts" type="datetime-local" aria-describedby="ayuda-ts-anotacion" />
          <small className="ayuda" id="ayuda-ts-anotacion">
            Vacío: ahora.
          </small>
        </div>
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Anotando…" : "Anotar"}
        </button>
      </div>
      <Resultado estado={estado} />
    </form>
  );
}

/** Programa un perfil para la estación del cultivo en una fecha y hora. */
export function FormularioProgramacion({
  cultivoId,
  perfiles,
  propuesta,
  minimo,
  zona,
}: {
  cultivoId: number;
  perfiles: { id: string; nombre: string }[];
  /** `AAAA-MM-DDTHH:MM` que sale rellenado. */
  propuesta: string;
  /** `AAAA-MM-DDTHH:MM` de ahora. */
  minimo: string;
  /** Zona en que se interpretan las horas (SETOPS_TZ). */
  zona: string;
}) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(programarFase, null);
  return (
    <form action={accion} className="formulario-cultivo" id="programar">
      <input type="hidden" name="cultivo" value={cultivoId} />
      <div className="campos">
        <div className="campo">
          <label htmlFor="perfil-programado">Perfil</label>
          <select id="perfil-programado" name="perfil" defaultValue="" required>
            <option value="" disabled>
              Elige uno
            </option>
            {perfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="cuando-programado">Cuándo</label>
          <input
            id="cuando-programado"
            name="cuando"
            type="datetime-local"
            defaultValue={propuesta}
            min={minimo}
            required
            aria-describedby="ayuda-cuando-programado"
          />
          <small className="ayuda" id="ayuda-cuando-programado">
            Hora de {zona}.
          </small>
        </div>
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Programando…" : "Programar"}
        </button>
      </div>
      <Resultado estado={estado} />
    </form>
  );
}
