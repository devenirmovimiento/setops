"use client";

// Editor de una regla por formulario: cuándo (la condición), dónde (el ámbito) y qué hace
// (las acciones), sin lenguaje de programación. Solo enseña los campos del tipo de condición
// elegido y de las acciones marcadas. «Probar» la evalúa contra los últimos 7 días sin
// guardarla. Las acciones son solo tres (crear una tarea, mandar un aviso, anotar): ninguna
// regla enciende, apaga ni cambia consignas.

import { useActionState, useState } from "react";
import {
  ACTUADORES_REGLA,
  COMPARACIONES,
  DESDE_FECHA,
  HUECOS_TEXTO,
  LIMITES_REGLA,
  MEDIDAS,
  MODOS_ACTUADOR,
  SUCESOS,
  TIPOS_CONDICION,
  type Medida,
  type TipoCondicion,
} from "@/lib/reglas-formato";
import type { ValoresFormularioRegla } from "@/lib/reglas-formulario";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { MensajeResultado } from "../componentes/compartidos";
import { guardar, probar, type EstadoRegla } from "./acciones";
import { ResultadoEnsayoVista } from "./piezas";

const opciones = (o: Record<string, string>) =>
  Object.entries(o).map(([valor, texto]) => (
    <option key={valor} value={valor}>
      {texto}
    </option>
  ));

export function EditorRegla({
  id,
  inicial,
  cajas,
  cultivos,
  zona,
}: {
  /** Sin él, es una regla nueva. */
  id?: number;
  inicial: ValoresFormularioRegla;
  cajas: { id: number; nombre: string }[];
  cultivos: { id: number; nombre: string }[];
  zona: string;
}) {
  const [estado, accionGuardar, guardando] = useActionState<EstadoRegla | null, FormData>(guardar, null);
  const [ensayo, accionProbar, probando] = useActionState<EstadoRegla | null, FormData>(probar, null);
  const [tipo, setTipo] = useState<TipoCondicion>(inicial.cond_tipo);
  const [medida, setMedida] = useState<Medida>((Object.hasOwn(MEDIDAS, inicial.medida) ? inicial.medida : "co2") as Medida);
  const [comparacion, setComparacion] = useState(inicial.comparacion);
  const [suceso, setSuceso] = useState(inicial.suceso);
  const [desde, setDesde] = useState(inicial.desde);
  const [conTarea, setConTarea] = useState(inicial.acc_tarea);
  const [conAviso, setConAviso] = useState(inicial.acc_aviso);
  const [conAnotar, setConAnotar] = useState(inicial.acc_anotar);
  const m = MEDIDAS[medida];
  const fueraConsigna = comparacion === "fuera_consigna" && m.consigna;
  const pideFase = (tipo === "suceso" && suceso === "fase") || tipo === "dias_en_fase" || (tipo === "fecha" && desde === "fase");
  const pideDuracion = tipo === "medida" || tipo === "actuador";
  const pideDias = tipo === "dias_en_fase" || tipo === "fecha";

  return (
    <form action={accionGuardar} className="formulario-cultivo editor-regla" data-formulario="regla">
      {id !== undefined ? <input type="hidden" name="id" value={id} /> : null}
      <div className="campos">
        <div className="campo campo-ancho">
          <label htmlFor="regla-nombre">Nombre</label>
          <input id="regla-nombre" name="nombre" required maxLength={LIMITES_REGLA.nombre} defaultValue={inicial.nombre} autoComplete="off" placeholder="CO₂ alto en la caja 1" />
        </div>
        <div className="campo">
          <label htmlFor="regla-ambito">Dónde</label>
          <select id="regla-ambito" name="ambito" defaultValue={inicial.ambito}>
            <option value="todos">Todas las cajas y cultivos</option>
            {cajas.length > 0 ? (
              <optgroup label="Una caja">
                {cajas.map((c) => (
                  <option key={c.id} value={`e:${c.id}`}>
                    {`Caja: ${c.nombre}`}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {cultivos.length > 0 ? (
              <optgroup label="Un cultivo">
                {cultivos.map((c) => (
                  <option key={c.id} value={`c:${c.id}`}>
                    {`Cultivo: ${c.nombre}`}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>
      </div>

      <fieldset className="bloque-regla" data-bloque="cuando">
        <legend>Cuando…</legend>
        <div className="campos">
          <div className="campo">
            <label htmlFor="regla-tipo">Qué tiene que pasar</label>
            <select id="regla-tipo" name="cond_tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoCondicion)}>
              {opciones(TIPOS_CONDICION)}
            </select>
          </div>
          {tipo === "medida" ? (
            <>
              <div className="campo">
                <label htmlFor="regla-medida">Medida</label>
                <select id="regla-medida" name="medida" value={medida} onChange={(e) => {
                    const nueva = e.target.value as Medida;
                    setMedida(nueva);
                    if (!MEDIDAS[nueva].consigna && comparacion === "fuera_consigna") setComparacion("mayor");
                  }}>
                  {Object.entries(MEDIDAS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="regla-comparacion">Está</label>
                <select id="regla-comparacion" name="comparacion" value={comparacion} onChange={(e) => setComparacion(e.target.value)}>
                  {Object.entries(COMPARACIONES)
                    .filter(([k]) => k !== "fuera_consigna" || m.consigna)
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </div>
              {!fueraConsigna ? (
                <div className="campo">
                  <label htmlFor="regla-valor">Valor</label>
                  <span className="con-unidad">
                    <input id="regla-valor" name="valor" inputMode="decimal" required defaultValue={inicial.valor} autoComplete="off" />
                    <span className="unidad">{m.unidad}</span>
                  </span>
                </div>
              ) : null}
            </>
          ) : null}
          {tipo === "actuador" ? (
            <>
              <div className="campo">
                <label htmlFor="regla-actuador">Salida</label>
                <select id="regla-actuador" name="actuador" defaultValue={inicial.actuador}>
                  {opciones(ACTUADORES_REGLA)}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="regla-modo">Está</label>
                <select id="regla-modo" name="modo" defaultValue={inicial.modo}>
                  {opciones(MODOS_ACTUADOR)}
                </select>
              </div>
            </>
          ) : null}
          {tipo === "suceso" ? (
            <div className="campo">
              <label htmlFor="regla-suceso">Suceso</label>
              <select id="regla-suceso" name="suceso" value={suceso} onChange={(e) => setSuceso(e.target.value)}>
                {opciones(SUCESOS)}
              </select>
            </div>
          ) : null}
          {tipo === "fecha" ? (
            <div className="campo">
              <label htmlFor="regla-desde">Contando desde</label>
              <select id="regla-desde" name="desde" value={desde} onChange={(e) => setDesde(e.target.value)}>
                {opciones(DESDE_FECHA)}
              </select>
            </div>
          ) : null}
          {pideFase ? (
            <div className="campo">
              <label htmlFor="regla-fase">Fase</label>
              <input id="regla-fase" name="fase" maxLength={LIMITES_REGLA.fase} defaultValue={inicial.fase} autoComplete="off" placeholder="Incubación" aria-describedby="ayuda-regla-fase" />
              <small className="ayuda" id="ayuda-regla-fase">
                Parte del nombre de la fase, sin importar tildes ni mayúsculas. Vacío: cualquiera.
              </small>
            </div>
          ) : null}
          {pideDias ? (
            <div className="campo">
              <label htmlFor="regla-dias">{tipo === "dias_en_fase" ? "Lleva" : "Pasados"}</label>
              <span className="con-unidad">
                <input id="regla-dias" name="dias" inputMode="numeric" required defaultValue={inicial.dias} autoComplete="off" />
                <span className="unidad">días</span>
              </span>
            </div>
          ) : null}
          {pideDuracion ? (
            <div className="campo">
              <label htmlFor="regla-duracion">{tipo === "medida" ? "Durante" : "Tiempo"}</label>
              <span className="con-unidad">
                <input id="regla-duracion" name="duracion" inputMode="decimal" required defaultValue={inicial.duracion} autoComplete="off" />
                <select name="duracion_unidad" defaultValue={inicial.duracion_unidad} aria-label="Unidad del tiempo">
                  <option value="min">min</option>
                  <option value="h">horas</option>
                  <option value="d">días</option>
                </select>
              </span>
            </div>
          ) : null}
          {tipo === "medida" ? (
            <div className="campo">
              <label htmlFor="regla-margen">Margen para rearmarse</label>
              <span className="con-unidad">
                <input id="regla-margen" name="margen" inputMode="decimal" defaultValue={inicial.margen} placeholder={String(m.margen).replace(".", ",")} autoComplete="off" aria-describedby="ayuda-regla-margen" />
                <span className="unidad">{m.unidad}</span>
              </span>
              <small className="ayuda" id="ayuda-regla-margen">
                Cuánto tiene que volver al lado bueno para que pueda dispararse otra vez.
              </small>
            </div>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="bloque-regla" data-bloque="haz">
        <legend>…haz esto</legend>
        <p className="ayuda">
          {`Una o varias. En los textos puedes usar ${HUECOS_TEXTO}. Una regla nunca enciende ni apaga nada ni cambia consignas: eso lo decide la caja.`}
        </p>
        <div className="accion-regla" data-accion-regla="tarea">
          <label className="casilla">
            <input type="checkbox" name="acc_tarea" value="1" checked={conTarea} onChange={(e) => setConTarea(e.target.checked)} /> Crear una tarea
          </label>
          {conTarea ? (
            <div className="campos aparece">
              <div className="campo campo-ancho">
                <label htmlFor="regla-tarea-titulo">Qué hay que hacer</label>
                <input id="regla-tarea-titulo" name="tarea_titulo" required maxLength={LIMITES_REGLA.texto} defaultValue={inicial.tarea_titulo} autoComplete="off" placeholder="Revisar {cultivo}" />
              </div>
              <div className="campo">
                <label htmlFor="regla-tarea-tipo">Tipo</label>
                <select id="regla-tarea-tipo" name="tarea_tipo" defaultValue={inicial.tarea_tipo}>
                  {opciones(TIPOS_TAREA)}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="regla-tarea-plazo">Para dentro de</label>
                <span className="con-unidad">
                  <input id="regla-tarea-plazo" name="tarea_plazo" inputMode="numeric" defaultValue={inicial.tarea_plazo} autoComplete="off" aria-describedby="ayuda-regla-plazo" />
                  <span className="unidad">días</span>
                </span>
                <small className="ayuda" id="ayuda-regla-plazo">
                  0: el mismo día. Vacío: sin fecha.
                </small>
              </div>
            </div>
          ) : null}
        </div>
        <div className="accion-regla" data-accion-regla="aviso">
          <label className="casilla">
            <input type="checkbox" name="acc_aviso" value="1" checked={conAviso} onChange={(e) => setConAviso(e.target.checked)} /> Mandar un aviso
          </label>
          {conAviso ? (
            <div className="campo aparece">
              <label htmlFor="regla-aviso-texto">Texto del aviso</label>
              <input id="regla-aviso-texto" name="aviso_texto" maxLength={LIMITES_REGLA.texto} defaultValue={inicial.aviso_texto} autoComplete="off" placeholder="{caja}: {valor}" aria-describedby="ayuda-regla-aviso" />
              <small className="ayuda" id="ayuda-regla-aviso">
                Sale por los canales de aviso configurados (los de las alertas). Vacío: lo que ha pasado.
              </small>
            </div>
          ) : null}
        </div>
        <div className="accion-regla" data-accion-regla="anotar">
          <label className="casilla">
            <input type="checkbox" name="acc_anotar" value="1" checked={conAnotar} onChange={(e) => setConAnotar(e.target.checked)} /> Anotar en el diario
          </label>
          {conAnotar ? (
            <div className="campo aparece">
              <label htmlFor="regla-anotar-texto">Texto de la anotación</label>
              <input id="regla-anotar-texto" name="anotar_texto" required maxLength={LIMITES_REGLA.texto} defaultValue={inicial.anotar_texto} autoComplete="off" placeholder="{valor}" aria-describedby="ayuda-regla-anotar" />
              <small className="ayuda" id="ayuda-regla-anotar">
                Una nota en el diario del cultivo (o de los cultivos en curso de la caja), con la etiqueta «regla».
              </small>
            </div>
          ) : null}
        </div>
      </fieldset>

      <div className="campos">
        <div className="campo">
          <label htmlFor="regla-espera">Tiempo mínimo entre disparos</label>
          <span className="con-unidad">
            <input id="regla-espera" name="espera_min" inputMode="numeric" defaultValue={inicial.espera_min} autoComplete="off" aria-describedby="ayuda-regla-espera" />
            <span className="unidad">min</span>
          </span>
          <small className="ayuda" id="ayuda-regla-espera">
            Para la misma caja o cultivo, aunque la condición vuelva a cumplirse antes.
          </small>
        </div>
        <div className="campo">
          <label className="casilla">
            <input type="checkbox" name="activa" value="1" defaultChecked={inicial.activa} /> Activa
          </label>
        </div>
      </div>

      <div className="fila">
        <button type="submit" disabled={guardando}>
          {guardando ? "Guardando…" : id === undefined ? "Crear la regla" : "Guardar los cambios"}
        </button>
        <button type="submit" className="secundario" formAction={accionProbar} formNoValidate disabled={probando}>
          {probando ? "Probando…" : "Probar con los últimos 7 días"}
        </button>
      </div>
      <MensajeResultado resultado={estado} enviando={guardando} />
      <MensajeResultado resultado={ensayo} enviando={probando} esperando="Probando contra el histórico…">
        {ensayo?.ensayo ? <ResultadoEnsayoVista ensayo={ensayo.ensayo} zona={zona} /> : null}
      </MensajeResultado>
    </form>
  );
}
