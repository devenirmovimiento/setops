"use client";

// Editor visual de una receta propia (/recetas): la receta dibujada como en el flujo de fases
// (flujo-receta.tsx, con las mismas flechas) y, al pulsar una fase, sus datos y sus salidas
// para cambiarlos. Se añaden, renombran, mueven y quitan fases, se elige su perfil y su
// duración, y se unen dos fases arrastrando una sobre otra (o con «Unir con otra fase» y
// pulsando la de destino, o con el desplegable de sus salidas, sin ratón). Debajo, lo que
// tiene mal mientras se edita (`problemasReceta`) y la vista previa del calendario. Cada
// cambio se puede deshacer hasta guardar. Las operaciones están en src/lib/editor-receta.ts.
//
// Necesita JavaScript: sin él no pinta nada más que un aviso, y la receta se edita con el
// formulario (formulario-receta.tsx), que hace lo mismo.

import { AYUDA_ACLIMATAR_FASE, DIAS_ACLIMATAR, HORAS_DE_FABRICA, HORAS_ENTRE_PASOS, textoCadaHoras } from "@/lib/aclimatacion-pasos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  anadirFase,
  cambiarFaseBorrador,
  cambiarTransicion,
  moverFase,
  moverSalida,
  quitarFase,
  quitarTransicion,
  unirFases,
  type Borrador,
} from "@/lib/editor-receta";
import {
  MESES,
  aristasDeReceta,
  colocarGrafo,
  condicionPorDefectoTexto,
  diasDelMes,
  previsualizar,
  problemasReceta,
  type Problema,
} from "@/lib/grafo-receta";
import type { CondicionTransicion, TipoHito } from "@/lib/recetas";
import { extrasDePerfil, nombreConExtras, type ExtrasPerfil } from "@/lib/umbral-riego";
import { CLASES_FASE, opcionesClase, type ClaseFase } from "@/lib/clase-fase";
import { TIPO_POR_DEFECTO, otraTanda, seCosecha, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";
import { instanteLocal } from "@/lib/zona-horaria";
import { guardarDesdeEditor, type EstadoReceta } from "../recetas/acciones";
import { MensajeResultado } from "./compartidos";
import { FlechasFlujo } from "./flechas-flujo";
import { VistaPreviaReceta } from "./vista-previa-receta";
import { Plegable } from "./plegable";
import { Aviso } from "./aviso";
import { OpcionesEspecie, type EspecieElegible } from "./formulario-receta";
import { useAccionFormulario } from "./usar-accion-formulario";

const sinSuscripcion = () => () => {};

/** Lo que se dice dentro de la fase afectada por cada problema. */
const CORTO: Record<Problema["tipo"], string> = {
  inalcanzable: "no se llega aquí",
  "sin-salida": "sin salida",
  "bucle-cerrado": "bucle sin salida",
  "dias-sin-duracion": "sale por días sin duración",
  "hito-vacio": "hito sin nada que anotar",
  "fecha-vacia": "salida por fecha sin fecha",
  "misma-fase": "salida a sí misma",
  repetida: "salida repetida",
  "demasiadas-salidas": "demasiadas salidas",
};

/** Cambios que se pueden deshacer, como mucho. */
const HISTORIAL = 50;

export function EditorReceta({
  id,
  inicial,
  tipo = TIPO_POR_DEFECTO,
  perfiles,
  especies,
  maximoFases,
  maximoSalidas,
  diasMin,
  diasMax,
  zona,
  hoy,
}: {
  /** Número de la receta propia que se edita; sin él, es un alta. */
  id?: number;
  inicial: Borrador;
  /** Tipo de cultivo de la receta: con él se propone la clase de una fase nueva. */
  tipo?: TipoCultivo;
  perfiles: ({ id: string; nombre: string } & ExtrasPerfil)[];
  especies: EspecieElegible[];
  maximoFases: number;
  maximoSalidas: number;
  diasMin: number;
  diasMax: number;
  zona: string;
  /** Hoy, `AAAA-MM-DD` en la zona de la web: la fecha de partida de la vista previa. */
  hoy: string;
}) {
  const conJs = useSyncExternalStore(
    sinSuscripcion,
    () => true,
    () => false,
  );
  const [borrador, setBorrador] = useState<Borrador>(inicial);
  // El tipo de la receta: el de su especie si la tiene; si no, el que se pidió al abrir el editor.
  const tipoReceta = especies.find((e) => e.clave === borrador.especie)?.tipo ?? tipo;
  const [historial, setHistorial] = useState<Borrador[]>([]);
  /** El último campo de texto cambiado: escribir en él seguido es un solo cambio que deshacer. */
  const [grupo, setGrupo] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<number | null>(inicial.fases.length > 0 ? 0 : null);
  const [uniendo, setUniendo] = useState<number | null>(null);
  const [arrastrada, setArrastrada] = useState<number | null>(null);
  const [desde, setDesde] = useState(hoy);
  const [estado, accion, enviando] = useAccionFormulario<EstadoReceta>(guardarDesdeEditor);
  const [marcaVista, setMarcaVista] = useState<number | null>(null);
  // Tras guardar ya no hay nada que deshacer; tras un alta, el editor vuelve a empezar.
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok) {
      setHistorial([]);
      setGrupo(null);
      if (id === undefined) {
        setBorrador(inicial);
        setSeleccion(inicial.fases.length > 0 ? 0 : null);
      }
    }
  }

  if (!conJs) {
    return (
      <p className="meta" data-editor-sin-js>
        El editor visual necesita JavaScript. Usa el formulario de debajo: hace lo mismo.
      </p>
    );
  }

  const cambiar = (nuevo: Borrador, clave: string | null = null) => {
    if (nuevo === borrador) return;
    if (clave === null || clave !== grupo) setHistorial((h) => [...h.slice(-(HISTORIAL - 1)), borrador]);
    setGrupo(clave);
    setBorrador(nuevo);
  };
  const deshacer = () => {
    const previo = historial.at(-1);
    if (!previo) return;
    setHistorial(historial.slice(0, -1));
    setGrupo(null);
    setBorrador(previo);
    setUniendo(null);
    setSeleccion((s) => (s !== null && s < previo.fases.length ? s : previo.fases.length > 0 ? 0 : null));
  };
  const pulsar = (i: number) => {
    if (uniendo !== null) {
      cambiar(unirFases(borrador, uniendo, i));
      setSeleccion(uniendo);
      setUniendo(null);
      return;
    }
    setSeleccion(i);
  };

  const { fases, transiciones } = borrador;
  const nombreDe = (i: number) => fases[i]?.nombre.trim() || `Fase ${i + 1}`;
  const perfilDe = (perfil: string) => perfiles.find((p) => p.id === perfil);
  /** Las horas de luz y el umbral de riego de una fase: los de su perfil. */
  const extrasDe = (perfil: string) => {
    const extras = extrasDePerfil(perfilDe(perfil));
    return extras ? ` · ${extras}` : "";
  };
  const colocacion = colocarGrafo(fases.length, transiciones);
  const aristas = aristasDeReceta(fases, transiciones, colocacion);
  const problemas = problemasReceta(fases, transiciones, maximoSalidas);
  const graves = problemas.filter((p) => p.grave);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(desde);
  const previa = m && graves.length === 0 ? previsualizar(borrador, instanteLocal(Number(m[1]), Number(m[2]), Number(m[3]), 12, zona), zona) : null;
  const sel = seleccion !== null && seleccion < fases.length ? seleccion : null;
  const prefijo = `editor-receta-${id ?? "alta"}`;
  const campo = (n: string) => `${prefijo}-${n}`;

  return (
    <form {...accion} className="editor-receta" data-editor-receta={id ?? "alta"}>
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <input type="hidden" name="receta" value={JSON.stringify(borrador)} />
      <div className="campos">
        <Campo etiqueta="Nombre">
          <input
            id={campo("nombre")}
            value={borrador.nombre}
            onChange={(e) => cambiar({ ...borrador, nombre: e.target.value }, "nombre")}
            required
            maxLength={60}
            placeholder={vocabulario(especies.find((e) => e.clave === borrador.especie)?.tipo ?? tipo).ejemplos.receta}
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Descripción">
          <input
            id={campo("descripcion")}
            value={borrador.descripcion}
            onChange={(e) => cambiar({ ...borrador, descripcion: e.target.value }, "descripcion")}
            maxLength={300}
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Especie" ayuda="Opcional: la receta toma su tipo y se propone al empezar un cultivo de esa especie.">
          <select
            id={campo("especie")}
            value={borrador.especie ?? ""}
            onChange={(e) => cambiar({ ...borrador, especie: e.target.value || null })}
          >
            <OpcionesEspecie especies={especies} actual={inicial.especie ?? ""} />
          </select>
        </Campo>
      </div>

      <div className="fila barra-editor">
        <Boton
          type="button"
          variante="secundario"
          disabled={fases.length >= maximoFases}
          onClick={() => {
            const nuevo = anadirFase(borrador, sel !== null ? fases[sel].perfil : (perfiles[0]?.id ?? ""), sel, maximoFases, especies.find((e) => e.clave === borrador.especie)?.tipo ?? tipo);
            cambiar(nuevo);
            setSeleccion(nuevo.fases.length - 1);
          }}
        >
          {sel !== null ? `Añadir una fase después de «${nombreDe(sel)}»` : "Añadir una fase"}
        </Boton>
        <Boton type="button" variante="secundario" disabled={historial.length === 0} onClick={deshacer} data-deshacer>
          Deshacer el último cambio
        </Boton>
        {fases.length >= maximoFases ? <span className="meta">Una receta tiene como mucho {maximoFases} fases.</span> : null}
      </div>

      <p className="ayuda">
        Pulsa una fase para cambiarla y elegir sus salidas. Para unir dos fases, arrastra la de origen sobre la de destino,
        o usa «Unir con otra fase».
      </p>
      {uniendo !== null ? (
        <Aviso tono="info" como="p" role="status">
          Pulsa la fase a la que lleva «{nombreDe(uniendo)}».{" "}
          <Boton type="button" variante="discreto" tamano="pequeno" onClick={() => setUniendo(null)}>
            Cancelar
          </Boton>
        </Aviso>
      ) : null}

      <div
        className="flujo-grafo"
        data-vueltas={aristas.some((a) => a.tipo === "vuelta") ? "si" : undefined}
        data-saltos={aristas.some((a) => a.tipo === "salto") ? "si" : undefined}
        data-arcos-vertical={aristas.some((a) => a.tipoVertical !== "avance") ? "si" : undefined}
      >
        <ol className="flujo" aria-label={`Fases de la receta ${borrador.nombre || "nueva"}`}>
          {fases.map((f, i) => {
            const pos = colocacion.nodos[i];
            const suyos = problemas.filter((p) => p.fases.includes(i));
            return (
              <li
                key={i}
                className="nodo-flujo nodo-editor"
                data-fase={f.nombre}
                data-nodo-grafo={i}
                data-seleccionada={sel === i ? "si" : undefined}
                data-problema={suyos.length === 0 ? undefined : suyos.some((p) => p.grave) ? "grave" : "aviso"}
                data-destino-union={uniendo !== null && uniendo !== i ? "si" : undefined}
                style={{ "--col": pos.nivel + 1, "--fil": pos.fila + 1, "--ord": pos.orden + 1 } as CSSProperties}
                draggable
                onDragStart={(e) => {
                  setArrastrada(i);
                  e.dataTransfer.effectAllowed = "link";
                  e.dataTransfer.setData("text/plain", f.nombre);
                }}
                onDragEnd={() => setArrastrada(null)}
                onDragOver={(e) => {
                  if (arrastrada !== null && arrastrada !== i) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (arrastrada !== null && arrastrada !== i) {
                    cambiar(unirFases(borrador, arrastrada, i));
                    setSeleccion(arrastrada);
                  }
                  setArrastrada(null);
                }}
              >
                <Boton type="button" variante="plano" className="nodo-editor-boton" aria-pressed={sel === i} onClick={() => pulsar(i)}>
                  <span className="nodo-flujo-paso" aria-hidden="true">
                    {i + 1}
                  </span>
                  <strong>{nombreDe(i)}</strong>
                  {uniendo !== null && uniendo !== i ? <span className="solo-lector"> (unir aquí)</span> : null}
                </Boton>
                <span className="meta">
                  {f.dias === null ? "sin duración" : f.dias === 1 ? "1 día" : `${f.dias} días`} ·{" "}
                  {f.fuera ? "fuera de la caja" : `perfil «${perfilDe(f.perfil)?.nombre ?? "elige uno"}»${extrasDe(f.perfil)}`}
                </span>
                {i === 0 ? <span className="meta">Empieza aquí</span> : null}
                {suyos.map((p, j) => (
                  <span key={j} className={p.grave ? "nodo-problema grave" : "nodo-problema"}>
                    {p.grave ? "Error" : "Aviso"}: {CORTO[p.tipo]}
                  </span>
                ))}
              </li>
            );
          })}
        </ol>
        <FlechasFlujo aristas={aristas} />
      </div>

      {sel !== null ? (
        <fieldset className="fase-editor" data-fase-editor={sel}>
          <legend>
            Fase {sel + 1}: {nombreDe(sel)}
          </legend>
          <div className="campos">
            <Campo etiqueta="Nombre">
              <input
                id={campo(`fase-${sel}-nombre`)}
                value={fases[sel].nombre}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => cambiar(cambiarFaseBorrador(borrador, sel, { nombre: e.target.value }), `nombre-${sel}`)}
              />
            </Campo>
            <Campo etiqueta="Clase">
              <select
                id={campo(`fase-${sel}-clase`)}
                value={fases[sel].clase}
                aria-describedby={campo("ayuda-clase")}
                onChange={(e) => cambiar(cambiarFaseBorrador(borrador, sel, { clase: e.target.value as ClaseFase }))}
              >
                {CLASES_FASE.map((c) => (
                  <option key={c} value={c}>
                    {opcionesClase(tipoReceta)[c]}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Perfil">
              <select
                id={campo(`fase-${sel}-perfil`)}
                value={perfiles.some((p) => p.id === fases[sel].perfil) ? fases[sel].perfil : ""}
                onChange={(e) => cambiar(cambiarFaseBorrador(borrador, sel, { perfil: e.target.value }))}
              >
                <option value="">Elige uno</option>
                {perfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {nombreConExtras(p)}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Duración" unidad="días">
              <input
                id={campo(`fase-${sel}-dias`)}
                type="number"
                min={diasMin}
                max={diasMax}
                step={1}
                inputMode="numeric"
                value={fases[sel].dias ?? ""}
                aria-describedby={campo("ayuda-dias")}
                onChange={(e) =>
                  cambiar(
                    cambiarFaseBorrador(borrador, sel, { dias: e.target.value === "" ? null : Number(e.target.value) }),
                    `dias-${sel}`,
                  )
                }
              />
            </Campo>
            <CampoCasilla
              etiqueta="Fuera de la caja"
              ayuda="Para una fase que la planta pasa en otro sitio (un reposo en una ventana fría o en la nevera): no se aplica su perfil ni cuenta en la caja hasta que vuelva. La web avisa el día de sacarla y el de volver a meterla."
              data-fase-fuera
            >
              <input
                id={campo(`fase-${sel}-fuera`)}
                type="checkbox"
                checked={fases[sel].fuera === true}
                onChange={(e) => cambiar(cambiarFaseBorrador(borrador, sel, { fuera: e.target.checked }))}
              />
            </CampoCasilla>
            <Campo etiqueta="Aclimatar en" unidad="días" ayuda={AYUDA_ACLIMATAR_FASE} data-fase-aclimatar>
              <input
                id={campo(`fase-${sel}-aclimatar-dias`)}
                type="number"
                min={DIAS_ACLIMATAR.min}
                max={DIAS_ACLIMATAR.max}
                step={1}
                inputMode="numeric"
                placeholder="0"
                value={fases[sel].aclimatar_dias || ""}
                onChange={(e) =>
                  cambiar(
                    cambiarFaseBorrador(borrador, sel, { aclimatar_dias: e.target.value === "" ? undefined : Number(e.target.value) }),
                    `aclimatar-${sel}`,
                  )
                }
              />
            </Campo>
            {fases[sel].aclimatar_dias ? (
              <Campo etiqueta="Un paso">
                <select
                  id={campo(`fase-${sel}-aclimatar-cada`)}
                  value={fases[sel].aclimatar_cada_h ?? HORAS_DE_FABRICA}
                  onChange={(e) => cambiar(cambiarFaseBorrador(borrador, sel, { aclimatar_cada_h: Number(e.target.value) }))}
                >
                  {HORAS_ENTRE_PASOS.map((h) => (
                    <option key={h} value={h}>
                      {textoCadaHoras(h)}
                    </option>
                  ))}
                </select>
              </Campo>
            ) : null}
          </div>
          <p className="ayuda" id={campo("ayuda-clase")}>
            {seCosecha(tipoReceta)
              ? "La clase dice qué papel tiene la fase, se llame como se llame: de ella salen su columna en el tablero y la cuenta de la próxima cosecha."
              : "La clase dice qué papel tiene la fase, se llame como se llame: de ella sale su columna en el tablero."}
          </p>
          <p className="ayuda" id={campo("ayuda-dias")}>
            De {diasMin} a {diasMax} días. En blanco, sin duración: dura hasta que salga por un hito, a mano o hasta el
            cierre.
            {(fases[sel].tareas ?? []).length > 0
              ? ` Lleva ${(fases[sel].tareas ?? []).length} ${(fases[sel].tareas ?? []).length === 1 ? "tarea" : "tareas"} al entrar: se cambian en el formulario.`
              : ""}
          </p>
          <div className="fila">
            <Boton type="button" variante="secundario" tamano="pequeno" onClick={() => setUniendo(sel)} disabled={fases.length < 2}>
              Unir con otra fase
            </Boton>
            <Boton
              type="button"
              variante="secundario"
              tamano="pequeno"
              disabled={sel === 0}
              onClick={() => {
                cambiar(moverFase(borrador, sel, -1));
                setSeleccion(sel - 1);
              }}
            >
              Mover antes
            </Boton>
            <Boton
              type="button"
              variante="secundario"
              tamano="pequeno"
              disabled={sel === fases.length - 1}
              onClick={() => {
                cambiar(moverFase(borrador, sel, 1));
                setSeleccion(sel + 1);
              }}
            >
              Mover después
            </Boton>
            <Boton
              type="button"
              variante="peligro"
              tamano="pequeno"
              disabled={fases.length <= 1}
              onClick={() => {
                cambiar(quitarFase(borrador, sel));
                setSeleccion(sel > 0 ? sel - 1 : 0);
                setUniendo(null);
              }}
            >
              Quitar la fase
            </Boton>
          </div>

          <h4>Salidas</h4>
          {transiciones.some((t) => t.desde === sel) ? (
            <ol className="salidas-editor">
              {transiciones.map((t, k) =>
                t.desde !== sel ? null : (
                  <li key={k} data-salida-editor={nombreDe(t.a)}>
                    <div className="campos" role="group" aria-label={`Salida hacia ${nombreDe(t.a)}`}>
                      <Campo etiqueta="Lleva a">
                        <select
                          id={campo(`t-${k}-a`)}
                          value={t.a}
                          onChange={(e) => cambiar(cambiarTransicion(borrador, k, { a: Number(e.target.value) }))}
                        >
                          {fases.map((_, j) =>
                            j === sel ? null : (
                              <option key={j} value={j}>
                                {j + 1}. {nombreDe(j)}
                              </option>
                            ),
                          )}
                        </select>
                      </Campo>
                      <Campo etiqueta="Cuándo">
                        <select
                          id={campo(`t-${k}-condicion`)}
                          value={t.condicion}
                          onChange={(e) =>
                            cambiar(
                              cambiarTransicion(borrador, k, {
                                condicion: e.target.value as CondicionTransicion,
                                // En lo que no se cosecha, el hito que se propone es una nota.
                                ...(e.target.value === "hito" && !t.hito && !seCosecha(tipoReceta) ? { hito: { tipo: "nota" } } : {}),
                              }),
                            )
                          }
                        >
                          <option value="dias">Al cumplir sus días</option>
                          <option value="manual">A mano</option>
                          <option value="hito">Al anotar</option>
                          <option value="fecha">Por fecha, cada año</option>
                        </select>
                      </Campo>
                      {t.condicion === "fecha" ? (
                        <>
                          <Campo etiqueta="Día">
                            <input
                              id={campo(`t-${k}-fecha-dia`)}
                              type="number"
                              min={1}
                              max={diasDelMes(t.fecha?.mes ?? 1)}
                              step={1}
                              inputMode="numeric"
                              value={Number.isFinite(t.fecha?.dia) ? t.fecha!.dia : ""}
                              onChange={(e) =>
                                cambiar(cambiarTransicion(borrador, k, { fecha: { dia: e.target.value === "" ? Number.NaN : Number(e.target.value) } }), `fecha-dia-${k}`)
                              }
                            />
                          </Campo>
                          <Campo etiqueta="Mes" ayuda="A las 09:00 de ese día, cada año. El 29 de febrero, los años que no lo tienen, es el 28.">
                            <select
                              id={campo(`t-${k}-fecha-mes`)}
                              value={t.fecha?.mes ?? 1}
                              onChange={(e) => cambiar(cambiarTransicion(borrador, k, { fecha: { mes: Number(e.target.value) } }))}
                            >
                              {MESES.map((m, i) => (
                                <option key={m} value={i + 1}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </Campo>
                        </>
                      ) : null}
                      {t.condicion === "hito" ? (
                        <>
                          <Campo etiqueta="Qué anotar">
                            <select
                              id={campo(`t-${k}-tipo`)}
                              value={t.hito?.tipo ?? ""}
                              onChange={(e) =>
                                cambiar(cambiarTransicion(borrador, k, { hito: { tipo: (e.target.value || null) as TipoHito | null } }))
                              }
                            >
                              <option value="">Cualquier anotación</option>
                              {seCosecha(tipoReceta) || t.hito?.tipo === "cosecha" ? <option value="cosecha">Una cosecha</option> : null}
                              <option value="nota">Una nota</option>
                              <option value="incidencia">Una incidencia</option>
                            </select>
                          </Campo>
                          <Campo etiqueta="Con la palabra o la etiqueta" ayuda="En el texto de la anotación o como etiqueta del diario.">
                            <input
                              id={campo(`t-${k}-marca`)}
                              value={t.hito?.marca ?? ""}
                              maxLength={40}
                              autoComplete="off"
                              onChange={(e) =>
                                cambiar(cambiarTransicion(borrador, k, { hito: { marca: e.target.value || null } }), `marca-${k}`)
                              }
                            />
                          </Campo>
                        </>
                      ) : null}
                      <Campo etiqueta="Vueltas máx.">
                        <input
                          id={campo(`t-${k}-vueltas`)}
                          type="number"
                          min={1}
                          max={20}
                          step={1}
                          inputMode="numeric"
                          value={t.max_vueltas ?? ""}
                          onChange={(e) =>
                            cambiar(
                              cambiarTransicion(borrador, k, { max_vueltas: e.target.value === "" ? null : Number(e.target.value) }),
                              `vueltas-${k}`,
                            )
                          }
                        />
                      </Campo>
                      <Campo etiqueta="Nombre de la rama">
                        <input
                          id={campo(`t-${k}-nombre`)}
                          value={t.nombre}
                          maxLength={40}
                          placeholder={seCosecha(tipoReceta) ? otraTanda(vocabulario(tipoReceta).tanda) : "Otro ciclo"}
                          autoComplete="off"
                          onChange={(e) => cambiar(cambiarTransicion(borrador, k, { nombre: e.target.value }), `rama-${k}`)}
                        />
                      </Campo>
                    </div>
                    <div className="fila">
                      <Boton type="button" variante="discreto" tamano="pequeno" onClick={() => cambiar(moverSalida(borrador, k, -1))}>
                        Antes
                      </Boton>
                      <Boton type="button" variante="discreto" tamano="pequeno" onClick={() => cambiar(moverSalida(borrador, k, 1))}>
                        Después
                      </Boton>
                      <Boton type="button" variante="discreto" tamano="pequeno" onClick={() => cambiar(quitarTransicion(borrador, k))}>
                        Quitar la salida
                      </Boton>
                    </div>
                  </li>
                ),
              )}
            </ol>
          ) : (
            <p className="meta">Ninguna: el cultivo se queda en esta fase hasta el cierre.</p>
          )}
          <div className="fila">
            <label htmlFor={campo(`fase-${sel}-unir`)}>Nueva salida hacia</label>
            <select
              id={campo(`fase-${sel}-unir`)}
              value=""
              disabled={fases.length < 2}
              onChange={(e) => {
                if (e.target.value !== "") cambiar(unirFases(borrador, sel, Number(e.target.value)));
              }}
            >
              <option value="">Elige la fase ({condicionPorDefectoTexto(fases[sel].dias, transiciones.some((t) => t.desde === sel && t.condicion === "dias"))})</option>
              {fases.map((_, j) =>
                j === sel ? null : (
                  <option key={j} value={j}>
                    {j + 1}. {nombreDe(j)}
                  </option>
                ),
              )}
            </select>
          </div>
        </fieldset>
      ) : null}

      {problemas.length > 0 ? (
        <ul className="problemas-receta" data-problemas>
          {problemas.map((p, i) => (
            <li key={i} data-grave={p.grave ? "si" : undefined}>
              <strong>{p.grave ? "No se puede guardar" : "Aviso"}:</strong> {p.texto}
            </li>
          ))}
        </ul>
      ) : null}

      <Plegable className="vista-previa" abierto forma="titulo" resumen="Vista previa del calendario">
        <div className="fila">
          <label htmlFor={campo("previa")}>Empezando el</label>
          <input id={campo("previa")} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </div>
        {graves.length > 0 ? (
          <p className="meta">Corrige los errores de arriba para ver el calendario.</p>
        ) : previa ? (
          <VistaPreviaReceta previa={previa} zona={zona} />
        ) : null}
      </Plegable>

      <div className="fila">
        <Boton type="submit" disabled={enviando || graves.length > 0}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la receta" : "Guardar cambios"}
        </Boton>
        {historial.length > 0 ? <span className="meta">Hay cambios sin guardar.</span> : null}
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}
