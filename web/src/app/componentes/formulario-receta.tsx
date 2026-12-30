"use client";

// Alta y edición de una receta propia por formulario: nombre, descripción, hasta
// MAXIMO_FASES filas de fase (las que se dejan en blanco no cuentan), cada una con sus tareas
// plantilla (las que se crean al entrar un cultivo en la fase, src/lib/tareas-receta.ts), y
// las transiciones entre fases (ramas y vueltas), una por fila. Es la alternativa completa al
// editor visual (editor-receta.tsx), sin arrastrar nada, y funciona sin JavaScript: es un
// formulario con una acción de servidor, y tras un error vuelve con lo que se había escrito.

import { AYUDA_ACLIMATAR_FASE, DIAS_ACLIMATAR, HORAS_DE_FABRICA, HORAS_ENTRE_PASOS, textoCadaHoras } from "@/lib/aclimatacion-pasos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useActionState, useState } from "react";
import { nombreConExtras, type ExtrasPerfil } from "@/lib/umbral-riego";
import { CLASES_FASE, opcionesClase } from "@/lib/clase-fase";
import { MESES } from "@/lib/grafo-receta";
import { tareasSugeridas } from "@/lib/tareas-sugeridas";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { guardar, type EstadoReceta, type TareaEscrita, type TransicionEscrita, type ValoresReceta } from "../recetas/acciones";
import { MensajeResultado } from "./compartidos";
import { Plegable } from "./plegable";
import { NOMBRES_TIPO, TIPOS_CULTIVO, TIPO_POR_DEFECTO, leerTipoCultivo, otraTanda, seCosecha, segundaTanda, vocabulario, type Termino, type TipoCultivo } from "@/lib/tipo-cultivo";

const TAREA_VACIA: TareaEscrita = { titulo: "", tipo: "cultivo", dia: "", repetir: "" };
const TRANSICION_VACIA: TransicionEscrita = { desde: "", a: "", condicion: "dias", hito_tipo: "", hito_marca: "", vueltas: "", nombre: "" };

/** Una especie del catálogo (de serie o propia), para elegir la de una receta. */
export interface EspecieElegible {
  clave: string;
  nombre: string;
  tipo: TipoCultivo;
}

/**
 * Las opciones del desplegable «Especie» de una receta, por tipo. Si la que tiene (`actual`) no
 * está en el catálogo, está en la papelera: sale también, para no quitársela al guardar otra cosa.
 */
export function OpcionesEspecie({ especies, actual }: { especies: EspecieElegible[]; actual: string }) {
  return (
    <>
      <option value="">Ninguna</option>
      {actual && !especies.some((e) => e.clave === actual) ? <option value={actual}>La de ahora (en la papelera)</option> : null}
      {TIPOS_CULTIVO.filter((t) => especies.some((e) => e.tipo === t)).map((t) => (
        <optgroup key={t} label={NOMBRES_TIPO[t].plural}>
          {especies
            .filter((e) => e.tipo === t)
            .map((e) => (
              <option key={e.clave} value={e.clave}>
                {e.nombre}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

export function FormularioReceta({
  id,
  valores,
  perfiles,
  especies,
  filas,
  diasMin,
  diasMax,
  filasTareas,
  filasTransiciones,
}: {
  /** Número de la receta propia que se edita; sin él, es un alta. */
  id?: number;
  valores: ValoresReceta;
  perfiles: ({ id: string; nombre: string } & ExtrasPerfil)[];
  especies: EspecieElegible[];
  /** Filas de fase que se ofrecen. */
  filas: number;
  diasMin: number;
  diasMax: number;
  /** Filas de tarea plantilla por fase. */
  filasTareas: number;
  /** Filas de transición que se ofrecen. */
  filasTransiciones: number;
}) {
  const [estado, accion, enviando] = useActionState<EstadoReceta | null, FormData>(guardar, null);
  // Tras un error se pinta lo escrito; tras un alta correcta, el formulario vuelve vacío.
  const v = estado?.valores ?? valores;
  // El tipo elegido, para que los ejemplos hablen de lo suyo; tras guardar, vuelve al del formulario.
  const marca = estado?.marca ?? 0;
  const [elegido, setElegido] = useState<{ marca: number; tipo: TipoCultivo } | null>(null);
  const tipo = elegido?.marca === marca ? elegido.tipo : leerTipoCultivo(v.tipo ?? TIPO_POR_DEFECTO);
  const voc = vocabulario(tipo);
  const sufijo = id === undefined ? "alta" : `edicion-${id}`;
  const campo = (nombre: string) => `${nombre}-receta-${sufijo}`;
  return (
    <form action={accion} className="formulario-cultivo pila hueco-4" key={marca}>
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campos">
        <Campo etiqueta="Nombre">
          <input
            id={campo("nombre")}
            name="nombre"
            defaultValue={v.nombre}
            required
            maxLength={60}
            placeholder={voc.ejemplos.receta}
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Descripción">
          <input
            id={campo("descripcion")}
            name="descripcion"
            defaultValue={v.descripcion}
            maxLength={300}
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Tipo de cultivo" ayuda="Para qué clase de cultivo es la receta.">
          <select
            id={campo("tipo")}
            name="tipo"
            defaultValue={v.tipo ?? TIPO_POR_DEFECTO}
            onChange={(e) => setElegido({ marca, tipo: leerTipoCultivo(e.target.value) })}
          >
            {TIPOS_CULTIVO.map((t) => (
              <option key={t} value={t}>
                {NOMBRES_TIPO[t].nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Especie" ayuda="Opcional, del mismo tipo que la receta. Se propone al empezar un cultivo de esa especie.">
          <select id={campo("especie")} name="especie" defaultValue={v.especie ?? ""}>
            <OpcionesEspecie especies={especies} actual={v.especie ?? ""} />
          </select>
        </Campo>
      </div>
      <p className="ayuda" id={campo("ayuda")}>
        Deja en blanco las filas que sobren. La duración va de {diasMin} a {diasMax} días. Sin transiciones (abajo), las
        fases van en orden, cada una pasa a la siguiente al cumplir sus días y solo la última puede ir sin duración
        (dura hasta que se cierre el cultivo).
      </p>
      <p className="ayuda" id={campo("ayuda-fuera")}>
        «Fuera de la caja» es para una fase que la planta pasa en otro sitio, como el reposo de una carnívora en una ventana
        fría o en la nevera: el cultivo sigue en curso, pero no se aplica su perfil ni cuenta en la caja hasta que vuelva.
        La web avisa el día de sacarla y el de volver a meterla.
      </p>
      <p className="ayuda" id={campo("ayuda-aclimatar")}>
        {AYUDA_ACLIMATAR_FASE}
      </p>
      <p className="ayuda" id={campo("ayuda-clase")}>
        {seCosecha(tipo)
          ? "La clase dice qué papel tiene la fase, se llame como se llame: de ella salen su columna en el tablero y la cuenta de la próxima cosecha. Sin elegirla, la primera fase es de arranque y las demás, de producción; en plantas y brotes, las de en medio son de crecimiento, y en propagación, todas menos la primera."
          : "La clase dice qué papel tiene la fase, se llame como se llame: de ella sale su columna en el tablero. Sin elegirla, la primera fase es de adaptación, la segunda de crecimiento, la tercera de floración y las demás, de reposo."}
      </p>
      {Array.from({ length: filas }, (_, i) => {
        const f = v.fases[i] ?? { nombre: "", clase: "", perfil: "", dias: "" };
        return (
          <fieldset key={i}>
            <legend>Fase {i + 1}</legend>
            <div className="campos">
              <Campo etiqueta="Nombre">
                <input
                  id={campo(`fase-nombre-${i}`)}
                  name={`fase_nombre_${i}`}
                  defaultValue={f.nombre}
                  maxLength={40}
                  required={i === 0}
                  placeholder={i === 0 ? voc.fases.arranque.titulo : i === 1 ? voc.fases[tipo === "seta" ? "produccion" : "crecimiento"].titulo : undefined}
                  autoComplete="off"
                />
              </Campo>
              <Campo etiqueta="Clase">
                <select
                  id={campo(`fase-clase-${i}`)}
                  name={`fase_clase_${i}`}
                  defaultValue={f.clase ?? ""}
                  aria-describedby={campo("ayuda-clase")}
                >
                  <option value="">Según su posición y el tipo</option>
                  {CLASES_FASE.map((c) => (
                    <option key={c} value={c}>
                      {opcionesClase(tipo)[c]}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Perfil">
                <select
                  id={campo(`fase-perfil-${i}`)}
                  name={`fase_perfil_${i}`}
                  defaultValue={perfiles.some((p) => p.id === f.perfil) ? f.perfil : ""}
                  required={i === 0}
                >
                  <option value="">{i === 0 ? "Elige uno" : "Ninguno"}</option>
                  {perfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {nombreConExtras(p)}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Duración" unidad="días">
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
              </Campo>
              <CampoCasilla etiqueta="Fuera de la caja" data-fase-fuera>
                <input
                  id={campo(`fase-fuera-${i}`)}
                  type="checkbox"
                  name={`fase_fuera_${i}`}
                  value="si"
                  defaultChecked={f.fuera === "si"}
                  aria-describedby={campo("ayuda-fuera")}
                />
              </CampoCasilla>
              <Campo etiqueta="Aclimatar en" unidad="días" data-fase-aclimatar>
                <input
                  id={campo(`fase-aclimatar-dias-${i}`)}
                  name={`fase_aclimatar_dias_${i}`}
                  type="number"
                  min={DIAS_ACLIMATAR.min}
                  max={DIAS_ACLIMATAR.max}
                  step={1}
                  defaultValue={f.aclimatar_dias ?? ""}
                  placeholder="0"
                  inputMode="numeric"
                  aria-describedby={campo("ayuda-aclimatar")}
                  autoComplete="off"
                />
              </Campo>
              <Campo etiqueta="Un paso">
                <select id={campo(`fase-aclimatar-cada-${i}`)} name={`fase_aclimatar_cada_h_${i}`} defaultValue={f.aclimatar_cada_h || String(HORAS_DE_FABRICA)} aria-describedby={campo("ayuda-aclimatar")}>
                  {HORAS_ENTRE_PASOS.map((h) => (
                    <option key={h} value={h}>
                      {textoCadaHoras(h)}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            <TareasDeLaFase
              fase={i}
              ejemplo={tareasSugeridas(tipo, "arranque")[0]?.titulo}
              tareas={f.tareas ?? []}
              filas={filasTareas}
              campo={campo}
              diasMax={diasMax}
            />
          </fieldset>
        );
      })}
      <Transiciones
        tanda={seCosecha(tipo) ? voc.tanda : null}
        valores={v.transiciones ?? []}
        filas={filasTransiciones}
        fases={Array.from({ length: filas }, (_, i) => v.fases[i]?.nombre.trim() || `Fase ${i + 1}`)}
        campo={campo}
      />
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la receta" : "Guardar cambios"}
        </Boton>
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
  ejemplo,
  tareas,
  filas,
  campo,
  diasMax,
}: {
  fase: number;
  /** Una tarea de ejemplo del tipo de cultivo, para el primer campo vacío. */
  ejemplo?: string;
  tareas: TareaEscrita[];
  filas: number;
  campo: (nombre: string) => string;
  diasMax: number;
}) {
  const escritas = tareas.filter((t) => t.titulo.trim()).length;
  const ayuda = campo(`fase-${fase}-tareas-ayuda`);
  return (
    <Plegable
      className="tareas-fase"
      forma="titulo"
      abierto={escritas > 0}
      data-tareas-fase={fase}
      resumen={`Tareas al entrar en la fase${escritas > 0 ? ` (${escritas})` : ""}`}
    >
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
            <Campo etiqueta="Tarea">
              <input
                id={id("titulo")}
                name={nombre("titulo")}
                defaultValue={t.titulo}
                maxLength={120}
                placeholder={j === 0 ? ejemplo : undefined}
                aria-describedby={ayuda}
                autoComplete="off"
              />
            </Campo>
            <Campo etiqueta="Tipo">
              <select id={id("tipo")} name={nombre("tipo")} defaultValue={t.tipo || "cultivo"}>
                {Object.entries(TIPOS_TAREA).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Día">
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
            </Campo>
            <Campo etiqueta="Repetir cada" unidad="días">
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
            </Campo>
          </div>
        );
      })}
    </Plegable>
  );
}

/**
 * Las transiciones entre fases, una por fila (plegadas si no hay ninguna): de qué fila de fase
 * sale, a cuál llega, cuándo (por días, a mano o al anotar algo), con qué límite de vueltas y
 * con qué nombre de rama. Dentro de cada fase, el orden de las filas es su prioridad.
 */
function Transiciones({
  tanda,
  valores,
  filas,
  fases,
  campo,
}: {
  valores: TransicionEscrita[];
  filas: number;
  /** Cómo se llama cada cosecha en el tipo elegido («oleada», «corte»); `null` en los que no se cosechan. */
  tanda: Termino | null;
  /** Nombre de cada fila de fase, para los desplegables. */
  fases: string[];
  campo: (nombre: string) => string;
}) {
  const escritas = valores.filter((t) => t.desde || t.a).length;
  const ayuda = campo("transiciones-ayuda");
  return (
    <Plegable
      className="transiciones-receta"
      forma="titulo"
      abierto={escritas > 0}
      data-transiciones-receta
      resumen={`Transiciones: ramas y vueltas${escritas > 0 ? ` (${escritas})` : ""}`}
    >
      <p className="ayuda" id={ayuda}>
        Para una receta que no es una lista: cada fila une dos fases. «Por días» pasa al acabar la fase de la que sale
        (que necesita duración); «A mano», cuando alguien la pase (un botón en el cultivo); «Al anotar», al anotar en el
        diario algo del tipo elegido o con esa palabra; «Por fecha», al llegar ese día y ese mes, cada año (con una vuelta
        a una fase anterior, la receta sigue las estaciones: crecimiento hasta el 1 de noviembre, reposo hasta el 1 de
        marzo, y otra vez). Una fase puede tener varias salidas: se prueban en el orden de
        las filas. Para volver a una anterior ({tanda ? segundaTanda(tanda) : "otro ciclo de crecimiento, floración y reposo"}), pon un límite de vueltas. Deja en blanco las que sobren;
        si las dejas todas, cada fase pasa a la siguiente por días.
      </p>
      {Array.from({ length: filas }, (_, k) => {
        const t = valores[k] ?? TRANSICION_VACIA;
        const id = (n: string) => campo(`tr-${k}-${n}`);
        const nombre = (n: string) => `tr_${k}_${n}`;
        const opciones = fases.map((f, i) => (
          <option key={i} value={i}>
            {i + 1}. {f}
          </option>
        ));
        return (
          <div key={k} className="campos transicion-escrita" role="group" aria-label={`Transición ${k + 1}`}>
            <Campo etiqueta="Sale de">
              <select id={id("desde")} name={nombre("desde")} defaultValue={t.desde} aria-describedby={ayuda}>
                <option value="">—</option>
                {opciones}
              </select>
            </Campo>
            <Campo etiqueta="Llega a">
              <select id={id("a")} name={nombre("a")} defaultValue={t.a}>
                <option value="">—</option>
                {opciones}
              </select>
            </Campo>
            <Campo etiqueta="Cuándo">
              <select id={id("condicion")} name={nombre("condicion")} defaultValue={t.condicion || "dias"}>
                <option value="dias">Por días</option>
                <option value="manual">A mano</option>
                <option value="hito">Al anotar</option>
                <option value="fecha">Por fecha</option>
              </select>
            </Campo>
            <Campo etiqueta="Día" ayuda="Solo «por fecha».">
              <input
                id={id("fecha-dia")}
                name={nombre("fecha_dia")}
                type="number"
                min={1}
                max={31}
                step={1}
                defaultValue={t.fecha_dia ?? ""}
                inputMode="numeric"
                autoComplete="off"
              />
            </Campo>
            <Campo etiqueta="Mes">
              <select id={id("fecha-mes")} name={nombre("fecha_mes")} defaultValue={t.fecha_mes ?? ""}>
                <option value="">—</option>
                {MESES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Qué anotar">
              <select id={id("hito-tipo")} name={nombre("hito_tipo")} defaultValue={t.hito_tipo}>
                <option value="">Cualquier anotación</option>
                {tanda || t.hito_tipo === "cosecha" ? <option value="cosecha">Una cosecha</option> : null}
                <option value="nota">Una nota</option>
                <option value="incidencia">Una incidencia</option>
              </select>
            </Campo>
            <Campo etiqueta="Con la palabra o la etiqueta" ayuda="En el texto de la anotación o como etiqueta del diario.">
              <input
                id={id("hito-marca")}
                name={nombre("hito_marca")}
                defaultValue={t.hito_marca}
                maxLength={40}
                autoComplete="off"
              />
            </Campo>
            <Campo etiqueta="Vueltas máx.">
              <input
                id={id("vueltas")}
                name={nombre("vueltas")}
                type="number"
                min={1}
                max={20}
                step={1}
                defaultValue={t.vueltas}
                inputMode="numeric"
                autoComplete="off"
              />
            </Campo>
            <Campo etiqueta="Nombre de la rama">
              <input
                id={id("nombre")}
                name={nombre("nombre")}
                defaultValue={t.nombre}
                maxLength={40}
                placeholder={k === 0 ? (tanda ? otraTanda(tanda) : "Otro ciclo") : undefined}
                autoComplete="off"
              />
            </Campo>
          </div>
        );
      })}
    </Plegable>
  );
}
