"use client";

// Editor de una regla por formulario: cuándo (la condición), dónde (el ámbito) y qué hace
// (las acciones), sin lenguaje de programación. Solo enseña los campos del tipo de condición
// elegido y de las acciones marcadas. «Probar» la evalúa contra los últimos 7 días sin
// guardarla. Las acciones son solo tres (crear una tarea, mandar un aviso, anotar): ninguna
// regla enciende, apaga ni cambia consignas.

import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { useState } from "react";
import {
  ACTUADORES_REGLA,
  COMPARACIONES,
  COMPARACIONES_MEDIDA_CULTIVO,
  DESDE_FECHA,
  HUECOS_TEXTO,
  LIMITES_REGLA,
  MEDIDAS,
  MODOS_ACTUADOR,
  SUCESOS,
  TIPOS_CONDICION,
  type Medida,
  type TipoCondicion,
  comparaConConsigna,
} from "@/lib/reglas-formato";
import type { ValoresFormularioRegla } from "@/lib/reglas-formulario";
import { CLAVES_MEDIDA, LONGITUD_MEDIDA, nombreMedida } from "@/lib/medidas-cultivo";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { MensajeResultado } from "../componentes/compartidos";
import { guardar, probar, type EstadoRegla } from "./acciones";
import { ResultadoEnsayoVista } from "./piezas";
import { useAccionBoton, useAccionFormulario } from "@/app/componentes/usar-accion-formulario";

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
  medidasPropias = [],
  zona,
}: {
  /** Sin él, es una regla nueva. */
  id?: number;
  inicial: ValoresFormularioRegla;
  cajas: { id: number; nombre: string }[];
  cultivos: { id: number; nombre: string }[];
  /** Las medidas del cultivo con nombre propio que ya hay, para proponerlas. */
  medidasPropias?: string[];
  zona: string;
}) {
  const [estado, accionGuardar, guardando] = useAccionFormulario<EstadoRegla>(guardar);
  const [ensayo, accionProbar, probando] = useAccionBoton<EstadoRegla>(probar);
  const [tipo, setTipo] = useState<TipoCondicion>(inicial.cond_tipo);
  const [medida, setMedida] = useState<Medida>((Object.hasOwn(MEDIDAS, inicial.medida) ? inicial.medida : "co2") as Medida);
  const [comparacion, setComparacion] = useState(inicial.comparacion);
  const [suceso, setSuceso] = useState(inicial.suceso);
  const [desde, setDesde] = useState(inicial.desde);
  const [conTarea, setConTarea] = useState(inicial.acc_tarea);
  const [conAviso, setConAviso] = useState(inicial.acc_aviso);
  const [conAnotar, setConAnotar] = useState(inicial.acc_anotar);
  const m = MEDIDAS[medida];
  const sinUmbral = comparaConConsigna(comparacion) && m.consigna;
  const pideFase = (tipo === "suceso" && suceso === "fase") || tipo === "dias_en_fase" || (tipo === "fecha" && desde === "fase");
  const pideDuracion = tipo === "medida" || tipo === "actuador";
  const pideDias = tipo === "dias_en_fase" || tipo === "fecha";

  return (
    <form {...accionGuardar} className="formulario-cultivo pila hueco-4 editor-regla" data-formulario="regla">
      {id !== undefined ? <input type="hidden" name="id" value={id} /> : null}
      <div className="campos">
        <Campo etiqueta="Nombre" className="campo-ancho">
          <input id="regla-nombre" name="nombre" required maxLength={LIMITES_REGLA.nombre} defaultValue={inicial.nombre} autoComplete="off" placeholder="CO₂ alto en la caja 1" />
        </Campo>
        <Campo etiqueta="Dónde">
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
        </Campo>
      </div>

      {/* El «Cuando…» y el «…haz esto», lado a lado si caben los dos (paginas/reglas.css). */}
      <div className="bloques-regla">
        <fieldset className="bloque-regla" data-bloque="cuando">
          <legend>Cuando…</legend>
          <div className="campos">
            <Campo etiqueta="Qué tiene que pasar">
              <select id="regla-tipo" name="cond_tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoCondicion)}>
                {opciones(TIPOS_CONDICION)}
              </select>
            </Campo>
            {tipo === "medida" ? (
              <>
                <Campo etiqueta="Medida">
                  <select id="regla-medida" name="medida" value={medida} onChange={(e) => {
                      const nueva = e.target.value as Medida;
                      setMedida(nueva);
                      if (!MEDIDAS[nueva].consigna && comparaConConsigna(comparacion)) setComparacion("mayor");
                    }}>
                    {Object.entries(MEDIDAS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="Está">
                  <select id="regla-comparacion" name="comparacion" value={comparacion} onChange={(e) => setComparacion(e.target.value)}>
                    {Object.entries(COMPARACIONES)
                      .filter(([k]) => !comparaConConsigna(k) || m.consigna)
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </Campo>
                {!sinUmbral ? (
                  <Campo etiqueta="Valor" unidad={m.unidad}>
                    <input id="regla-valor" name="valor" inputMode="decimal" required defaultValue={inicial.valor} autoComplete="off" />
                  </Campo>
                ) : null}
              </>
            ) : null}
            {tipo === "actuador" ? (
              <>
                <Campo etiqueta="Salida">
                  <select id="regla-actuador" name="actuador" defaultValue={inicial.actuador}>
                    {opciones(ACTUADORES_REGLA)}
                  </select>
                </Campo>
                <Campo etiqueta="Está">
                  <select id="regla-modo" name="modo" defaultValue={inicial.modo}>
                    {opciones(MODOS_ACTUADOR)}
                  </select>
                </Campo>
              </>
            ) : null}
            {tipo === "suceso" ? (
              <Campo etiqueta="Suceso">
                <select id="regla-suceso" name="suceso" value={suceso} onChange={(e) => setSuceso(e.target.value)}>
                  {opciones(SUCESOS)}
                </select>
              </Campo>
            ) : null}
            {tipo === "fecha" ? (
              <Campo etiqueta="Contando desde">
                <select id="regla-desde" name="desde" value={desde} onChange={(e) => setDesde(e.target.value)}>
                  {opciones(DESDE_FECHA)}
                </select>
              </Campo>
            ) : null}
            {tipo === "medida_cultivo" ? (
              <>
                <Campo etiqueta="Qué se mide" ayuda="Lo que apuntas en el diario como «Medida». Se mira cada vez que apuntas una.">
                  <input id="regla-mc-medida" name="mc_medida" required list="regla-mc-medidas" maxLength={LONGITUD_MEDIDA.nombre} defaultValue={inicial.mc_medida} autoComplete="off" />
                </Campo>
                <datalist id="regla-mc-medidas">
                  {[...CLAVES_MEDIDA.map(nombreMedida), ...medidasPropias].map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
                <Campo etiqueta="Está">
                  <select id="regla-mc-comparacion" name="mc_comparacion" defaultValue={inicial.mc_comparacion}>
                    {opciones(COMPARACIONES_MEDIDA_CULTIVO)}
                  </select>
                </Campo>
                <Campo etiqueta="Valor">
                  <input id="regla-mc-valor" name="mc_valor" inputMode="decimal" required defaultValue={inicial.mc_valor} autoComplete="off" />
                </Campo>
                <Campo etiqueta="Unidad" ayuda="g, kg, cm… Vacía en el número de hojas.">
                  <input id="regla-mc-unidad" name="mc_unidad" maxLength={LONGITUD_MEDIDA.unidad} defaultValue={inicial.mc_unidad} autoComplete="off" autoCapitalize="none" />
                </Campo>
              </>
            ) : null}
            {pideFase ? (
              <Campo
                etiqueta="Fase"
                ayuda="Parte del nombre de la fase, sin importar tildes ni mayúsculas. Vacío: cualquiera."
              >
                <input id="regla-fase" name="fase" maxLength={LIMITES_REGLA.fase} defaultValue={inicial.fase} autoComplete="off" placeholder="Incubación, Germinación…" />
              </Campo>
            ) : null}
            {pideDias ? (
              <Campo etiqueta={tipo === "dias_en_fase" ? "Lleva" : "Pasados"} unidad="días">
                <input id="regla-dias" name="dias" inputMode="numeric" required defaultValue={inicial.dias} autoComplete="off" />
              </Campo>
            ) : null}
            {pideDuracion ? (
              <Campo
                etiqueta={tipo === "medida" ? "Durante" : "Tiempo"}
                unidad={
                  <select name="duracion_unidad" defaultValue={inicial.duracion_unidad} aria-label="Unidad del tiempo">
                    <option value="min">min</option>
                    <option value="h">horas</option>
                    <option value="d">días</option>
                  </select>
                }
              >
                <input id="regla-duracion" name="duracion" inputMode="decimal" required defaultValue={inicial.duracion} autoComplete="off" />
              </Campo>
            ) : null}
            {tipo === "medida" ? (
              <Campo
                etiqueta="Margen para rearmarse"
                unidad={m.unidad}
                ayuda="Cuánto tiene que volver al lado bueno para que pueda dispararse otra vez."
              >
                <input id="regla-margen" name="margen" inputMode="decimal" defaultValue={inicial.margen} placeholder={String(m.margen).replace(".", ",")} autoComplete="off" />
              </Campo>
            ) : null}
          </div>
        </fieldset>

        <fieldset className="bloque-regla" data-bloque="haz">
          <legend>…haz esto</legend>
          <p className="ayuda">
            {`Una o varias. En los textos puedes usar ${HUECOS_TEXTO}. Una regla nunca enciende ni apaga nada ni cambia consignas: eso lo decide la caja.`}
          </p>
          <div className="accion-regla" data-accion-regla="tarea">
            <CampoCasilla etiqueta="Crear una tarea">
              <input type="checkbox" name="acc_tarea" value="1" checked={conTarea} onChange={(e) => setConTarea(e.target.checked)} />
            </CampoCasilla>
            {conTarea ? (
              <div className="campos aparece">
                <Campo etiqueta="Qué hay que hacer" className="campo-ancho">
                  <input id="regla-tarea-titulo" name="tarea_titulo" required maxLength={LIMITES_REGLA.texto} defaultValue={inicial.tarea_titulo} autoComplete="off" placeholder="Revisar {cultivo}" />
                </Campo>
                <Campo etiqueta="Tipo">
                  <select id="regla-tarea-tipo" name="tarea_tipo" defaultValue={inicial.tarea_tipo}>
                    {opciones(TIPOS_TAREA)}
                  </select>
                </Campo>
                <Campo etiqueta="Para dentro de" unidad="días" ayuda="0: el mismo día. Vacío: sin fecha.">
                  <input id="regla-tarea-plazo" name="tarea_plazo" inputMode="numeric" defaultValue={inicial.tarea_plazo} autoComplete="off" />
                </Campo>
              </div>
            ) : null}
          </div>
          <div className="accion-regla" data-accion-regla="aviso">
            <CampoCasilla etiqueta="Mandar un aviso">
              <input type="checkbox" name="acc_aviso" value="1" checked={conAviso} onChange={(e) => setConAviso(e.target.checked)} />
            </CampoCasilla>
            {conAviso ? (
              <Campo
                etiqueta="Texto del aviso"
                ayuda="Sale por los canales de aviso configurados (los de las alertas). Vacío: lo que ha pasado."
                className="aparece"
              >
                <input id="regla-aviso-texto" name="aviso_texto" maxLength={LIMITES_REGLA.texto} defaultValue={inicial.aviso_texto} autoComplete="off" placeholder="{caja}: {valor}" />
              </Campo>
            ) : null}
          </div>
          <div className="accion-regla" data-accion-regla="anotar">
            <CampoCasilla etiqueta="Anotar en el diario">
              <input type="checkbox" name="acc_anotar" value="1" checked={conAnotar} onChange={(e) => setConAnotar(e.target.checked)} />
            </CampoCasilla>
            {conAnotar ? (
              <Campo
                etiqueta="Texto de la anotación"
                ayuda="Una nota en el diario del cultivo (o de los cultivos en curso de la caja), con la etiqueta «regla»."
                className="aparece"
              >
                <input id="regla-anotar-texto" name="anotar_texto" required maxLength={LIMITES_REGLA.texto} defaultValue={inicial.anotar_texto} autoComplete="off" placeholder="{valor}" />
              </Campo>
            ) : null}
          </div>
        </fieldset>
      </div>

      <div className="campos">
        <Campo
          etiqueta="Tiempo mínimo entre disparos"
          unidad="min"
          ayuda="Para la misma caja o cultivo, aunque la condición vuelva a cumplirse antes."
        >
          <input id="regla-espera" name="espera_min" inputMode="numeric" defaultValue={inicial.espera_min} autoComplete="off" />
        </Campo>
        <CampoCasilla etiqueta="Activa">
          <input id="regla-activa" type="checkbox" name="activa" value="1" defaultChecked={inicial.activa} />
        </CampoCasilla>
      </div>

      <div className="fila">
        <Boton type="submit" disabled={guardando}>
          {guardando ? "Guardando…" : id === undefined ? "Crear la regla" : "Guardar los cambios"}
        </Boton>
        <Boton type="submit" variante="secundario" {...accionProbar} formNoValidate disabled={probando}>
          {probando ? "Probando…" : "Probar con los últimos 7 días"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} enviando={guardando} />
      <MensajeResultado resultado={ensayo} enviando={probando} esperando="Probando contra el histórico…">
        {ensayo?.ensayo ? <ResultadoEnsayoVista ensayo={ensayo.ensayo} zona={zona} /> : null}
      </MensajeResultado>
    </form>
  );
}
