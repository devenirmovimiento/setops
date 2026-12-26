"use client";

// Alta y edición de una especie propia: nombre, científico, tipo, sus fases (las que haga falta,
// con rangos orientativos y perfil sugerido) y notas; e «Importar especies» desde un archivo.
// Funcionan sin JavaScript: son formularios con una acción de servidor, el de la especie trae unas
// filas de fase en blanco (con JavaScript se añaden más) y tras un error vuelve con lo escrito.

import { useActionState, useState } from "react";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { MensajeResultado } from "@/app/componentes/compartidos";
import { useAccionFormulario } from "@/app/componentes/usar-accion-formulario";
import { guardar, importar, type EstadoEspecie } from "@/app/especies/acciones";
import type { FaseEspecieEscrita, ValoresEspecie } from "@/app/especies/valores";
import { DIFICULTADES, LONGITUD_ESPECIE, MAXIMO_FASES_ESPECIE, RANGOS_ESPECIE } from "@/lib/especies";
import { conRutaBase } from "@/lib/ruta-base";
import { NOMBRES_TIPO, TIPOS_CULTIVO } from "@/lib/tipo-cultivo";

/** Filas de fase en blanco que se ofrecen tras las escritas. */
const FILAS_DE_MAS = 3;

const RANGOS = [
  { min: "dias_min", max: "dias_max", nombre: "Días", unidad: "días", limites: RANGOS_ESPECIE.dias },
  { min: "t_min", max: "t_max", nombre: "Temperatura", unidad: "°C", limites: RANGOS_ESPECIE.temperatura },
  { min: "hr_min", max: "hr_max", nombre: "Humedad", unidad: "%", limites: RANGOS_ESPECIE.humedad },
] as const;

export function FormularioEspecie({
  id,
  valores,
  perfiles,
}: {
  /** Número de la especie que se edita; sin él, es un alta. */
  id?: number;
  valores: ValoresEspecie;
  perfiles: { id: string; nombre: string }[];
}) {
  const [estado, accion, enviando] = useActionState<EstadoEspecie | null, FormData>(guardar, null);
  // Tras un error se pinta lo escrito; tras guardar, lo guardado (o vacío, en un alta).
  const v = estado?.valores ?? valores;
  const [anadidas, setAnadidas] = useState(0);
  const filas = Math.min(MAXIMO_FASES_ESPECIE, v.fases.length + FILAS_DE_MAS + anadidas);
  const campo = (nombre: string) => `especie-${id ?? "alta"}-${nombre}`;
  return (
    <form action={accion} key={estado?.marca ?? 0} className="formulario-cultivo pila hueco-4" data-formulario-especie={id ?? "alta"}>
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campos">
        <Campo etiqueta="Nombre">
          <input id={campo("nombre")} name="nombre" defaultValue={v.nombre} required maxLength={LONGITUD_ESPECIE.nombre} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Nombre científico" ayuda="Opcional.">
          <input id={campo("cientifico")} name="cientifico" defaultValue={v.cientifico} maxLength={LONGITUD_ESPECIE.cientifico} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Tipo de cultivo">
          <select id={campo("tipo")} name="tipo" defaultValue={v.tipo}>
            {TIPOS_CULTIVO.map((t) => (
              <option key={t} value={t}>
                {NOMBRES_TIPO[t].nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Dificultad">
          <select id={campo("dificultad")} name="dificultad" defaultValue={v.dificultad}>
            <option value="">Sin indicar</option>
            {DIFICULTADES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <p className="ayuda">
        Las fases, en orden y con el nombre que quieras. Todo menos el nombre es opcional y orientativo: no cambia ninguna
        caja. Las filas en blanco no cuentan.
      </p>
      {Array.from({ length: filas }, (_, i) => (
        <Fase key={i} fila={i} valores={v.fases[i]} perfiles={perfiles} campo={campo} />
      ))}
      {filas < MAXIMO_FASES_ESPECIE ? (
        <div>
          <Boton type="button" variante="secundario" tamano="pequeno" onClick={() => setAnadidas(anadidas + 1)} data-anadir-fase>
            Añadir otra fase
          </Boton>
        </div>
      ) : null}
      <Campo etiqueta="Con CO₂ alto" ayuda="Cómo se nota que le falta aire fresco.">
        <textarea id={campo("co2")} name="co2_alto" defaultValue={v.co2_alto} maxLength={LONGITUD_ESPECIE.nota} rows={2} />
      </Campo>
      <Campo etiqueta="Luz">
        <textarea id={campo("luz")} name="luz" defaultValue={v.luz} maxLength={LONGITUD_ESPECIE.nota} rows={2} />
      </Campo>
      <Campo etiqueta="Notas">
        <textarea id={campo("notas")} name="notas" defaultValue={v.notas} maxLength={LONGITUD_ESPECIE.nota} rows={3} />
      </Campo>
      <div className="fila">
        <Boton type="submit" ocupado={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la especie" : "Guardar cambios"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} enviando={enviando}>
        {estado?.ok && estado.ancla && !enviando ? (
          <p>
            <a href={conRutaBase(`/recetas#${estado.ancla}`)}>Ver la especie</a>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}

function Fase({
  fila,
  valores,
  perfiles,
  campo,
}: {
  fila: number;
  valores: FaseEspecieEscrita | undefined;
  perfiles: { id: string; nombre: string }[];
  campo: (nombre: string) => string;
}) {
  const nombre = (c: keyof FaseEspecieEscrita) => `fase_${fila}_${c}`;
  const id = (c: string) => campo(`fase-${fila}-${c}`);
  return (
    <fieldset data-fase-especie={fila}>
      <legend>Fase {fila + 1}</legend>
      <div className="campos">
        <Campo etiqueta="Nombre">
          <input id={id("nombre")} name={nombre("nombre")} defaultValue={valores?.nombre} maxLength={LONGITUD_ESPECIE.fase} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Perfil sugerido">
          <select id={id("perfil")} name={nombre("perfil")} defaultValue={valores?.perfil}>
            <option value="">Ninguno</option>
            {perfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </Campo>
        {RANGOS.flatMap((r) =>
          (["min", "max"] as const).map((extremo) => (
            <Campo key={r[extremo]} etiqueta={`${r.nombre}, ${extremo === "min" ? "de" : "a"}`} unidad={r.unidad}>
              <input
                id={id(r[extremo])}
                name={nombre(r[extremo])}
                type="number"
                min={r.limites.min}
                max={r.limites.max}
                step={r.limites.entero ? 1 : 0.5}
                defaultValue={valores?.[r[extremo]]}
                inputMode="decimal"
                autoComplete="off"
              />
            </Campo>
          )),
        )}
      </div>
    </fieldset>
  );
}

export function ImportarEspecies({ maximoBytes }: { maximoBytes: number }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoEspecie>(importar);
  const [problema, setProblema] = useState<string | null>(null);
  return (
    <form {...accion} className="pila" data-importar-especies>
      <p className="meta">
        El archivo especies.json que da «Descargar» en una especie propia, de esta web o de otra. Se guardan como tuyas; si
        ya hay una con ese nombre y otros datos, como copia.
      </p>
      <Campo etiqueta="Archivo de especies (.json)" error={problema ? <span role="alert">{problema}</span> : undefined}>
        <input
          id="importar-especies-archivo"
          name="archivo"
          type="file"
          accept=".json,application/json"
          required
          disabled={enviando}
          onChange={(e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(archivo && archivo.size > maximoBytes ? `El archivo es demasiado grande: como mucho, ${maximoBytes / 1024} KB.` : null);
          }}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" ocupado={enviando} disabled={problema !== null}>
          {enviando ? "Importando…" : "Importar"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando}>
        {resultado?.ok && resultado.ancla && !enviando ? (
          <p>
            <a href={conRutaBase(`/recetas#${resultado.ancla}`)}>Verlas en el catálogo</a>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
