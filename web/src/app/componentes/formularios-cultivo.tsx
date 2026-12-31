"use client";

// Formularios de los cultivos: alta y edición, cierre, anotación rápida en el diario y
// cambio de fase programado.
// Las acciones validan en el servidor (src/lib/cultivos.ts) y devuelven el resultado aquí.

import { AYUDA_POCO_A_POCO, DIAS_ACLIMATAR, HORAS_DE_FABRICA, HORAS_ENTRE_PASOS, textoCadaHoras } from "@/lib/aclimatacion-pasos";
import Link from "./enlace";
import { useState } from "react";
import { ESPECIES, buscarEspecie, especiesDeTipo, recetaDePartida, textoDeEspecie, type Especie } from "@/lib/especies";
import {
  anotarEnDiario,
  editarAnotacionDiario,
  cambiarDeFase,
  seguirSalida,
  cerrar,
  crear,
  editar,
  mandar,
  mover,
  plazas,
  programarFase,
  valorar,
  type EstadoCultivo,
} from "../cultivos/acciones";
import { semillaTotal } from "@/lib/inventario-formato";
import { motivoPorDefecto, motivosOfrecidos } from "@/lib/cierre-cultivo";
import { HECHOS_ANOTABLES, HECHOS_PLANTA, esHechoPlanta, tieneHechos } from "@/lib/hechos-planta";
import { tituloPaginaCultivo } from "@/lib/secciones-cultivo";
import { LISTA_UNIDADES_COSECHA, UNIDADES_COSECHA, type UnidadCosecha } from "@/lib/cosecha";
import { CamposMedidaCultivo } from "./campos-medida";
import type { CamposMedida, MedidaApuntada } from "@/lib/medidas-cultivo";
import { CampoEtiquetas } from "./campo-etiquetas";
import { CampoFotos } from "./campo-fotos";
import { CamposGasto, propuestaDeGasto, type InsumoDelAlta } from "./formularios-inventario";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import type { ValoresOrigen } from "@/lib/origen-formulario";
import { useAccionFormulario } from "./usar-accion-formulario";
import { AyudaTermino } from "./ayuda-termino";
import {
  NOMBRES_TIPO,
  TIPOS_CULTIVO,
  TIPO_POR_DEFECTO,
  aplicaModulo,
  laTanda,
  mayuscula,
  relacionDeTipo,
  seCosecha,
  vocabulario,
  type TipoCultivo,
} from "@/lib/tipo-cultivo";

export interface ValoresCultivo {
  id?: number;
  estacion?: number;
  nombre: string;
  /** Tipo de cultivo (src/lib/tipo-cultivo.ts); sin él, seta. */
  tipo?: TipoCultivo;
  especie: string;
  sustrato: string;
  sustrato_g: number | null;
  /** Cuántas plantas o bandejas son; solo se pregunta en los tipos que las cuentan. */
  ejemplares?: number | null;
  /** Gramos de semilla por bandeja; solo se pregunta en brotes. */
  semilla_g?: number | null;
  /** `AAAA-MM-DD`. */
  inicio: string;
  notas: string;
  /** De dónde viene (src/lib/genealogia.ts). Sin `origen`, el formulario no enseña el campo. */
  origen?: ValoresOrigen;
}


/** Alta (con selector de estación) o edición de un cultivo. */
export function FormularioCultivo({
  valores,
  estaciones,
  recetas: todasLasRecetas,
  insumos = [],
  consumos = {},
  origenes = [],
  especies = ESPECIES,
}: {
  valores: ValoresCultivo;
  /** El catálogo de especies, con las propias (`catalogoEspecies`); sin él, las de serie. */
  especies?: readonly Especie[];
  /** Solo en el alta: los insumos en uso, para descontar lo que gasta (src/lib/inventario.ts). */
  insumos?: InsumoDelAlta[];
  /** Solo en el alta: el consumo habitual de cada receta, por su id. */
  consumos?: Record<string, { insumo_id: number; cantidad: number }[]>;
  /** Solo en el alta: recetas con las que se puede empezar (`resumen`: sus fases en una línea). */
  recetas?: { id: string; nombre: string; resumen: string; especie?: string | null; tipo?: TipoCultivo }[];
  /** Solo en el alta: estaciones donde se puede empezar un cultivo. */
  estaciones?: { id: number; nombre: string; ocupada: string | null }[];
  /** Cultivos de los que puede venir (en la edición, sin él ni los que salen de él). */
  origenes?: { id: number; nombre: string; detalle: string }[];
}) {
  const alta = valores.id === undefined;
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(alta ? crear : editar);
  const sufijo = alta ? "alta" : `edicion-${valores.id}`;
  const id = (campo: string) => `${campo}-${sufijo}`;
  // Receta elegida en el alta. Al escribir una especie del catálogo se propone la suya,
  // salvo que la persona ya haya elegido otra a mano.
  const [receta, setReceta] = useState("");
  const [recetaAMano, setRecetaAMano] = useState(false);
  const [propuesta, setPropuesta] = useState<string | null>(null);
  // Lo que hace falta para proponer el gasto de insumos: el sustrato y su peso.
  const [sustrato, setSustrato] = useState(valores.sustrato);
  const [sustratoG, setSustratoG] = useState(valores.sustrato_g === null ? "" : String(valores.sustrato_g));
  const [semillaG, setSemillaG] = useState("");
  const [ejemplares, setEjemplares] = useState("");
  // El tipo decide cómo se llama cada campo y qué ejemplos se proponen (src/lib/tipo-cultivo.ts).
  const [tipo, setTipo] = useState<TipoCultivo>(valores.tipo ?? TIPO_POR_DEFECTO);
  const voc = vocabulario(tipo);
  const delTipo = especiesDeTipo(tipo, especies);
  // Solo las recetas del tipo elegido, como en el asistente.
  const recetas = todasLasRecetas?.filter((r) => r.tipo === undefined || r.tipo === tipo);
  const alCambiarTipo = (nuevo: TipoCultivo) => {
    setTipo(nuevo);
    setReceta("");
    setRecetaAMano(false);
    setPropuesta(null);
  };
  // Lo escrito en «Especie»: si no es del catálogo, se puede guardar como propia al empezar.
  const [especieEscrita, setEspecieEscrita] = useState(valores.especie);
  const nombreSustrato = mayuscula(voc.sustrato.singular);
  const alCambiarEspecie = (texto: string) => {
    setEspecieEscrita(texto);
    if (!alta || !recetas) return;
    const especie = buscarEspecie(texto, delTipo);
    const suya = recetaDePartida(especie, recetas);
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
    <form {...accion} className="formulario-cultivo pila hueco-4">
      {alta ? null : <input type="hidden" name="id" value={valores.id} />}
      <div className="campos">
        {estaciones ? (
          <Campo etiqueta="Estación">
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
          </Campo>
        ) : null}
        <Campo etiqueta="Nombre">
          <input
            id={id("nombre")}
            name="nombre"
            defaultValue={valores.nombre}
            required
            maxLength={80}
            placeholder={voc.ejemplos.nombre}
            autoComplete="off"
          />
        </Campo>
        {/* Antes de la especie: de él depende cómo se llama lo demás. */}
        <Campo
          etiqueta="Tipo"
          trasEtiqueta={<AyudaTermino clave="tipo-cultivo" />}
          ayuda={alta ? NOMBRES_TIPO[tipo].descripcion : `${NOMBRES_TIPO[tipo].descripcion} Cambiarlo no toca lo ya anotado.`}
        >
          <select id={id("tipo")} name="tipo" value={tipo} onChange={(e) => alCambiarTipo(e.target.value as TipoCultivo)}>
            {TIPOS_CULTIVO.map((t) => (
              <option key={t} value={t}>
                {NOMBRES_TIPO[t].nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo
          etiqueta="Especie"
          ayuda={
            delTipo.length > 0 ? (
              <>
                Texto libre. Las del catálogo tienen <Link href="/recetas">ficha</Link>
                {alta && recetas ? " y proponen su receta" : ""}.
              </>
            ) : (
              "Texto libre."
            )
          }
          extra={
            // Sugerencias del catálogo, las de su tipo; se puede escribir cualquier otra.
            <>
              <datalist id={id("especies")}>
                {delTipo.map((e) => (
                  <option key={e.clave} value={textoDeEspecie(e)}>
                    {e.propia ? e.cientifico : e.nombre}
                  </option>
                ))}
              </datalist>
              {alta && especieEscrita.trim() && !buscarEspecie(especieEscrita, delTipo) ? (
                <CampoCasilla etiqueta="Guardarla en mis especies">
                  <input type="checkbox" name="guardar_especie" value="1" />
                </CampoCasilla>
              ) : null}
            </>
          }
        >
          <input
            id={id("especie")}
            name="especie"
            defaultValue={valores.especie}
            maxLength={80}
            placeholder={voc.ejemplos.especie}
            autoComplete="off"
            list={id("especies")}
            onChange={(e) => alCambiarEspecie(e.target.value)}
          />
        </Campo>
        <Campo etiqueta={nombreSustrato}>
          <input
            id={id("sustrato")}
            name="sustrato"
            defaultValue={valores.sustrato}
            onChange={(e) => setSustrato(e.target.value)}
            maxLength={120}
            placeholder={voc.ejemplos.sustrato}
            autoComplete="off"
          />
        </Campo>
        {/* En el alta, solo donde sirve (la eficiencia de las setas); al editar, siempre: puede haber uno anotado. */}
        {!alta || aplicaModulo(tipo, "eficiencia") ? (
          <Campo
            etiqueta={`Peso del ${voc.sustrato.singular}`}
            unidad="g"
            ayuda={aplicaModulo(tipo, "eficiencia") ? "Opcional. En seco, para calcular la eficiencia biológica." : "Opcional. En seco."}
          >
            <input
              id={id("sustrato_g")}
              name="sustrato_g"
              defaultValue={valores.sustrato_g ?? ""}
              onChange={(e) => setSustratoG(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
            />
          </Campo>
        ) : null}
        <CampoSemilla id={id("semilla_g")} tipo={tipo} valor={valores.semilla_g ?? null} alCambiar={setSemillaG} />
        <CampoEjemplares id={id("ejemplares")} tipo={tipo} valor={valores.ejemplares ?? null} alCambiar={setEjemplares} />
        <Campo etiqueta="Inicio">
          <input id={id("inicio")} name="inicio" type="date" defaultValue={valores.inicio} required />
        </Campo>
        {alta && recetas && recetas.length > 0 ? (
          <Campo
            etiqueta="Receta"
            ayuda={
              <>
                Opcional. Programa sola el perfil de cada fase: la primera se aplica al momento y las siguientes a las
                09:00 del día que les toca, contando desde el inicio.
              </>
            }
            extra={
              <small className="ayuda" id={id("propuesta-receta")} aria-live="polite">
                {propuesta ?? ""}
              </small>
            }
          >
            <select
              id={id("receta")}
              name="receta"
              value={receta}
              onChange={(e) => {
                setReceta(e.target.value);
                setRecetaAMano(true);
                setPropuesta(null);
              }}
              aria-describedby={id("propuesta-receta")}
            >
              <option value="">Sin receta</option>
              {recetas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre}: {r.resumen}
                </option>
              ))}
            </select>
          </Campo>
        ) : null}
      </div>
      {valores.origen ? <CamposOrigen valores={valores.origen} origenes={origenes} sufijo={sufijo} tipo={tipo} /> : null}
      <Campo etiqueta="Notas">
        <textarea id={id("notas")} name="notas" defaultValue={valores.notas} maxLength={2000} rows={3} />
      </Campo>
      {alta ? (
        <CamposGasto
          insumos={insumos}
          propuesta={propuestaDeGasto(insumos, receta ? consumos[receta] : undefined, sustrato, aplicaModulo(tipo, "eficiencia") ? sustratoG : "", voc.pideSemilla ? semillaTotal(semillaG, ejemplares) : 0)}
          receta={recetas?.find((r) => r.id === receta)?.nombre ?? null}
          sufijo={sufijo}
        />
      ) : null}
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : alta ? "Empezar el cultivo" : "Guardar cambios"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

interface CampoSegunTipo {
  id: string;
  tipo: TipoCultivo;
  valor: number | string | null;
  alCambiar?: (texto: string) => void;
}

/** «Semilla por bandeja», en gramos: solo en los tipos que la preguntan (brotes). */
export function CampoSemilla({ id, tipo, valor, alCambiar }: CampoSegunTipo) {
  const { pideSemilla, ejemplar } = vocabulario(tipo);
  if (!pideSemilla || !ejemplar) return null;
  return (
    <Campo etiqueta={`Semilla por ${ejemplar.singular}`} unidad="g" ayuda="Opcional. En seco, para repetir la densidad que funcione.">
      <input id={id} name="semilla_g" defaultValue={valor ?? ""} onChange={(e) => alCambiar?.(e.target.value)} inputMode="decimal" autoComplete="off" />
    </Campo>
  );
}

/** «Número de plantas» o «Número de bandejas»: entre cuántas se reparte el rendimiento. */
export function CampoEjemplares({ id, tipo, valor, alCambiar }: CampoSegunTipo) {
  const { ejemplar } = vocabulario(tipo);
  if (!ejemplar) return null;
  return (
    <Campo etiqueta={`Número de ${ejemplar.plural}`} ayuda={`Opcional. Para ver el rendimiento por ${ejemplar.singular}.`}>
      <input
        id={id}
        name="ejemplares"
        defaultValue={valor ?? ""}
        onChange={(e) => alCambiar?.(e.target.value)}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
      />
    </Campo>
  );
}

/**
 * De dónde viene el cultivo: sin indicar, otro cultivo de la web (inoculado con él, división,
 * semilla, esqueje o trasplante, según el tipo) o un lote externo (proveedor, referencia y fecha). Solo se ven los campos del elegido;
 * los demás no se envían.
 */
function CamposOrigen({
  valores,
  origenes,
  sufijo,
  tipo: tipoCultivo,
}: {
  valores: ValoresOrigen;
  origenes: { id: number; nombre: string; detalle: string }[];
  sufijo: string;
  /** El tipo del cultivo: de él sale cómo se dice que procede de otro. */
  tipo: TipoCultivo;
}) {
  const voc = vocabulario(tipoCultivo);
  const [tipo, setTipo] = useState(valores.tipo);
  const id = (campo: string) => `${campo}-${sufijo}`;
  /** Qué es lo que procede de otro: el desplegable, con las frases que tocan en cada caso. */
  const relacion = (textos: typeof voc.relaciones) => (
    <Campo etiqueta="Cómo">
      {/* key: cada tipo ofrece las suyas; al cambiarlo se elige la equivalente. */}
      <select
        key={`${tipoCultivo}-${tipo}`}
        id={id("origen-relacion")}
        name="origen_relacion"
        defaultValue={relacionDeTipo(tipoCultivo, valores.relacion)}
      >
        {voc.relacionesOfrecidas.map((r) => (
          <option key={r} value={r}>
            {textos[r]}
          </option>
        ))}
      </select>
    </Campo>
  );
  return (
    <fieldset data-origen={tipo || "sin"}>
      <legend>{voc.origen.titulo}</legend>
      <div>
        {(
          [
            ["", "Sin indicar"],
            ["cultivo", voc.origen.cultivo],
            ["lote", voc.origen.lote],
          ] as const
        ).map(([valor, texto]) => (
          <CampoCasilla key={valor} etiqueta={texto}>
            <input
              type="radio"
              name="origen_tipo"
              value={valor}
              checked={tipo === valor}
              onChange={() => setTipo(valor)}
              disabled={valor === "cultivo" && origenes.length === 0 && valores.tipo !== "cultivo"}
            />
          </CampoCasilla>
        ))}
      </div>
      {tipo === "cultivo" ? (
        <div className="campos">
          {relacion(voc.relaciones)}
          <Campo etiqueta="Cultivo">
            <select id={id("origen-cultivo")} name="origen_cultivo" defaultValue={valores.cultivo ?? ""} required>
              <option value="" disabled>
                Elige uno
              </option>
              {origenes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nombre} ({o.detalle})
                </option>
              ))}
            </select>
          </Campo>
        </div>
      ) : tipo === "lote" ? (
        <div className="campos">
          {/* De una planta comprada se dice si es semilla, esqueje o plantón; en setas es inóculo. */}
          {tipoCultivo === "seta" ? null : relacion(voc.relacionesCortas)}
          <Campo etiqueta="Proveedor">
            <input
              id={id("lote-proveedor")}
              name="lote_proveedor"
              defaultValue={valores.proveedor}
              maxLength={80}
              placeholder={voc.ejemplos.proveedor}
              autoComplete="off"
            />
          </Campo>
          <Campo etiqueta="Referencia">
            <input
              id={id("lote-referencia")}
              name="lote_referencia"
              defaultValue={valores.referencia}
              maxLength={80}
              placeholder={voc.ejemplos.lote}
              autoComplete="off"
              aria-describedby={id("ayuda-lote")}
            />
          </Campo>
          <Campo etiqueta="Fecha del lote">
            <input id={id("lote-fecha")} name="lote_fecha" type="date" defaultValue={valores.fecha} />
          </Campo>
        </div>
      ) : null}
      <small className="ayuda" id={id("ayuda-lote")}>
        {tipo === "lote"
          ? "Al menos el proveedor o la referencia. Los cultivos con el mismo proveedor y referencia son hermanos: si uno se contamina o enferma, se avisa de los demás."
          : tipo === "cultivo"
            ? `Sirve para ver su linaje y, ${voc.origen.aviso}.`
            : "Opcional: de qué cultivo o de qué lote comprado viene, para seguir su linaje."}
      </small>
    </fieldset>
  );
}

/** Traslado a otra caja: destino y, si no es ahora, cuándo fue. */
export function FormularioTraslado({
  id,
  destinos,
  ahora,
}: {
  id: number;
  /** Las demás cajas; `llena` dice por qué no se puede elegir. */
  destinos: { id: number; nombre: string; llena: string | null }[];
  /** `AAAA-MM-DDTHH:MM` de ahora, tope de la fecha. */
  ahora: string;
}) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(mover);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="traslado">
      <input type="hidden" name="id" value={id} />
      <div className="fila">
        <label htmlFor={`destino-${id}`}>Trasladar a</label>
        <select id={`destino-${id}`} name="destino" required defaultValue="">
          <option value="" disabled>
            Elige la caja…
          </option>
          {destinos.map((d) => (
            <option key={d.id} value={d.id} disabled={d.llena !== null}>
              {d.llena ? `${d.nombre} (${d.llena})` : d.nombre}
            </option>
          ))}
        </select>
        <label htmlFor={`cuando-${id}`}>Cuándo</label>
        <input id={`cuando-${id}`} name="cuando" type="datetime-local" max={ahora} aria-describedby={`cuando-ayuda-${id}`} />
      </div>
      <CampoCasilla etiqueta="Llevar a la caja nueva las consignas de esta (humedad, CO₂, temperatura y renovación), si el cultivo va a mandar allí">
        <input type="checkbox" name="consignas" value="si" defaultChecked />
      </CampoCasilla>
      <div className="fila">
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Trasladando…" : "Trasladar"}
        </Boton>
      </div>
      <p className="meta" id={`cuando-ayuda-${id}`}>
        Sin fecha, el traslado es ahora. Pon la hora real si lo moviste antes: hasta ese momento su clima es el de la
        caja de origen.
      </p>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** «Pasar a la fase…»: lo mismo que arrastrar el cultivo a otro paso de su flujo, sin ratón. */
export function FormularioCambioFase({
  cultivoId,
  recetaId,
  fases,
  actual,
}: {
  cultivoId: number;
  recetaId: string;
  fases: { indice: number; nombre: string }[];
  /** La fase en la que está, o `null`. */
  actual: number | null;
}) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(cambiarDeFase);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="cambio-fase">
      <input type="hidden" name="cultivo" value={cultivoId} />
      <input type="hidden" name="receta" value={recetaId} />
      <div className="fila">
        <label htmlFor={`fase-${cultivoId}`}>Pasar a la fase</label>
        <select id={`fase-${cultivoId}`} name="fase" required defaultValue="">
          <option value="" disabled>
            Elige la fase…
          </option>
          {fases.map((f) => (
            <option key={f.indice} value={f.indice} disabled={f.indice === actual}>
              {f.indice + 1}. {f.nombre}
              {f.indice === actual ? " (en la que está)" : ""}
            </option>
          ))}
        </select>
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Cambiando…" : "Cambiar de fase"}
        </Boton>
      </div>
      <p className="meta">
        La fase elegida empieza ahora: se cancelan los cambios de fase pendientes y se reprograman los siguientes. Con
        ratón, también se puede arrastrar el cultivo a otro paso.
      </p>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/**
 * Las salidas de la fase en la que está un cultivo que no van por días (receta con ramas): un
 * botón por cada una para pasarla ya. Las de hito también se siguen solas al anotarlo.
 */
export function FormularioSalidas({
  cultivoId,
  salidas,
  compacto = false,
}: {
  cultivoId: number;
  salidas: { transicion: number; fase: string; rama: string; condicion: "manual" | "hito"; texto: string }[];
  /** En la tarjeta de un cultivo (/flujo): solo los botones, sin la explicación. */
  compacto?: boolean;
}) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(seguirSalida);
  return (
    <form {...accion} className={compacto ? "formulario-cultivo pila hueco-4 salidas-compactas" : "formulario-cultivo"} data-formulario="salidas">
      <input type="hidden" name="cultivo" value={cultivoId} />
      {compacto ? null : <p className="meta">Esta fase no acaba por días. Sigue cuando toque:</p>}
      <ul className="salidas-fase lista-limpia pila hueco-2">
        {salidas.map((s) => (
          <li key={s.transicion} data-salida={s.fase}>
            <Boton
              type="submit"
              name="transicion"
              value={s.transicion}
              variante="secundario"
              tamano={compacto ? "pequeno" : "normal"}
              disabled={enviando}
              aria-label={s.rama ? `${s.rama}: pasar a «${s.fase}»` : undefined}
            >
              {s.rama || `Pasar a «${s.fase}»`}
            </Boton>
            {compacto ? null : (
              <>
                {" "}
                <span className="meta">
                  {s.rama ? `(pasa a «${s.fase}», ` : "("}
                  {s.condicion === "hito" ? `o solo, ${s.texto})` : "a mano)"}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Botón para que un cultivo que comparte caja pase a mandar en sus consignas. */
export function BotonMandar({ id }: { id: number }) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(mandar);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="mandar">
      <input type="hidden" name="id" value={id} />
      <Boton type="submit" variante="secundario" disabled={enviando}>
        {enviando ? "Cambiando…" : "Hacer que mande este cultivo"}
      </Boton>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Plazas de una caja: cuántos cultivos caben a la vez. */
export function FormularioPlazas({ estacionId, plazas: actuales, maximo }: { estacionId: number; plazas: number; maximo: number }) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(plazas);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="plazas">
      <input type="hidden" name="estacion" value={estacionId} />
      <div className="fila">
        <label htmlFor={`plazas-${estacionId}`}>Plazas de la caja</label>
        <select id={`plazas-${estacionId}`} name="plazas" defaultValue={actuales} className="corto">
          {Array.from({ length: maximo }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Motivo del cierre y «qué haría distinto»: al cerrar un cultivo y, después, en su informe. */
function CamposCierre({ id, motivo, valoracion, tipo }: { id: string; motivo: string; valoracion: string; tipo?: TipoCultivo }) {
  return (
    <>
      <Campo etiqueta="Por qué se cierra">
        <select id={`motivo-${id}`} name="motivo" defaultValue={motivo} required>
          <option value="" disabled>
            Elige uno
          </option>
          {motivosOfrecidos(tipo, motivo).map((m) => (
            <option key={m.motivo} value={m.motivo}>
              {m.texto}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Qué harías distinto" ayuda="Opcional. Una valoración breve: sale en el informe de cierre, para el próximo.">
        <textarea
          id={`valoracion-${id}`}
          name="valoracion"
          defaultValue={valoracion}
          maxLength={2000}
          rows={3}
          placeholder={vocabulario(tipo ?? TIPO_POR_DEFECTO).ejemplos.valoracion}
        />
      </Campo>
    </>
  );
}

/** Cierre de un cultivo: fecha, motivo y valoración. Al cerrarlo lleva a su informe. */
export function FormularioCierre({ id, hoy, tipo }: { id: number; hoy: string; tipo?: TipoCultivo }) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(cerrar);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="cierre">
      <input type="hidden" name="id" value={id} />
      <div className="campos">
        <Campo etiqueta="Fecha de cierre">
          <input id={`fin-${id}`} name="fin" type="date" defaultValue={hoy} max={hoy} required className="corto" />
        </Campo>
        <CamposCierre id={String(id)} motivo={motivoPorDefecto(tipo)} valoracion="" tipo={tipo} />
      </div>
      <div className="fila">
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Cerrando…" : "Cerrar el cultivo"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Motivo y valoración de un cultivo ya cerrado, para completarlos o corregirlos desde su informe. */
export function FormularioValoracion({
  id,
  motivo,
  valoracion,
  tipo,
}: {
  id: number;
  motivo: string;
  valoracion: string;
  /** El tipo del cultivo, para las palabras de los motivos. */
  tipo?: TipoCultivo;
}) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(valorar);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="valoracion">
      <input type="hidden" name="id" value={id} />
      <div className="campos">
        <CamposCierre id={`valorar-${id}`} motivo={motivo} valoracion={valoracion} tipo={tipo} />
      </div>
      <div className="fila">
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar la valoración"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

const TIPOS: { valor: string; texto: string }[] = [
  { valor: "nota", texto: "Nota" },
  { valor: "fase", texto: "Cambio de fase" },
  { valor: "cosecha", texto: "Cosecha" },
  { valor: "incidencia", texto: "Incidencia" },
  { valor: "medida", texto: "Medida" },
];

/**
 * Lo que se puede anotar en un cultivo de ese tipo. En los que no se cosechan (una planta de
 * colección) no sale «Cosecha» y, tras «Nota», van sus hechos propios (floración, trasplante,
 * poda: src/lib/hechos-planta.ts), que se guardan como notas con su etiqueta.
 */
function tiposDeAnotacion(tipoCultivo: TipoCultivo): { valor: string; texto: string }[] {
  const sinCosecha = TIPOS.filter((t) => t.valor !== "cosecha" || seCosecha(tipoCultivo));
  if (!tieneHechos(tipoCultivo)) return sinCosecha;
  const hechos = HECHOS_ANOTABLES.map((h) => ({ valor: h, texto: HECHOS_PLANTA[h].nombre }));
  return [sinCosecha[0], ...hechos, ...sinCosecha.slice(1)];
}

/** Los campos de un hecho de la planta: un comentario opcional; sin él, la nota dice su nombre. */
function camposDeHecho(tipo: string): { etiqueta: string; ayuda: string; obligatorio: boolean; boton: string } | null {
  if (!esHechoPlanta(tipo)) return null;
  const h = HECHOS_PLANTA[tipo];
  return { etiqueta: "Comentario (opcional)", ayuda: `Queda en el diario como una nota con la etiqueta «${h.etiqueta}».`, obligatorio: false, boton: h.boton };
}

/** Lo que cambia en el formulario con cada tipo de anotación. Los ejemplos, de cada tipo de cultivo (`ejemplos.diario`). */
const CAMPOS_ANOTACION: Record<string, { etiqueta: string; ayuda: string; obligatorio: boolean; boton: string }> = {
  nota: { etiqueta: "Texto", ayuda: "Una observación suelta.", obligatorio: true, boton: "Anotar la nota" },
  fase: {
    etiqueta: "Fase a la que pasa",
    ayuda: "Solo lo apunta en el diario (y lo marca en las gráficas). Para cambiar además las consignas, usa la pestaña Fases.",
    obligatorio: true,
    boton: "Anotar el cambio de fase",
  },
  cosecha: { etiqueta: "Comentario (opcional)", ayuda: "Pon el peso, la cantidad o las dos cosas.", obligatorio: false, boton: "Anotar la cosecha" },
  medida: { etiqueta: "Comentario (opcional)", ayuda: "Cada medida tiene su gráfica en su pestaña.", obligatorio: false, boton: "Anotar la medida" },
  incidencia: { etiqueta: "Qué ha pasado", ayuda: "Un problema: contaminación, plaga, un fallo de la caja…", obligatorio: true, boton: "Anotar la incidencia" },
};

/** Una anotación, como la quiere el formulario para editarla. */
export interface AnotacionEnFormulario extends CamposMedida {
  id: number;
  tipo: string;
  texto: string;
  peso_g: number | null;
  cantidad: number | null;
  unidad: UnidadCosecha | null;
  oleada: number | null;
  /** `AAAA-MM-DDTHH:MM` en la zona de la web. */
  ts: string;
  etiquetas: string[];
  /** Cuántas fotos tiene ya: se le añaden las que quepan hasta el máximo. */
  fotos?: number;
}

/**
 * Anotación rápida en el diario. Primero se elige el tipo y el formulario enseña solo sus
 * campos: en una cosecha, el peso, la cantidad y la oleada (la última apuntada, `ultimaOleada`, 1 si no
 * hay ninguna, o empezar la siguiente) delante del comentario. La fecha, vacía, es ahora.
 * Tras anotar, el formulario vuelve entero a «Nota»: el tipo y sus campos, no solo el texto.
 *
 * Con `anotacion` la edita (el panel derecho de «Editar» del diario): relleno y sin elegir el
 * tipo; se le añaden fotos hasta el máximo (las que tiene se borran desde el diario); un
 * cambio de fase no deja cambiar la fecha.
 */
export function FormularioAnotacion({
  cultivoId,
  ultimaOleada,
  tipoCultivo = TIPO_POR_DEFECTO,
  tipoInicial = "nota",
  etiquetasUsadas = [],
  ultimasMedidas = [],
  medidasPropias = [],
  medidaPedida,
  anotacion,
  volver,
}: {
  cultivoId: number;
  ultimaOleada: number | null;
  /** El tipo del cultivo: de él sale cómo se llama la tanda de una cosecha («oleada», «corte»). */
  tipoCultivo?: TipoCultivo;
  /** El tipo con el que se abre (p. ej. «cosecha» al llegar desde el QR de la etiqueta). */
  tipoInicial?: string;
  /** Las etiquetas ya usadas en el diario, para el autocompletado. */
  etiquetasUsadas?: string[];
  /** La última de cada cosa que se mide en el cultivo: una medida nueva parte de la más reciente. */
  ultimasMedidas?: MedidaApuntada[];
  /** Las medidas con nombre propio que ya hay. */
  medidasPropias?: string[];
  /** La medida con la que se abre, ya elegida (la del agua hecha a mano, src/lib/agua-especie.ts). */
  medidaPedida?: { medida: string; unidad: string };
  /** La anotación que se edita. */
  anotacion?: AnotacionEnFormulario;
  /** Al editar, la página a la que volver tras guardar (la misma, sin el panel). */
  volver?: string;
}) {
  const editando = anotacion !== undefined;
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(editando ? editarAnotacionDiario : anotarEnDiario);
  const ofrecidos = tiposDeAnotacion(tipoCultivo);
  const [tipo, setTipo] = useState(anotacion?.tipo ?? (ofrecidos.some((t) => t.valor === tipoInicial) ? tipoInicial : "nota"));
  // Mientras el navegador reduce las fotos elegidas no se puede enviar (campo-fotos.tsx).
  const [reduciendo, setReduciendo] = useState(false);
  // Al anotar bien, el formulario se vacía (usar-accion-formulario.ts) pero no este estado: sin esto el
  // tipo se quedaba en el anterior (p. ej. «Cosecha», con su peso y su oleada a la vista)
  // mientras el botón de radio volvía a «Nota».
  const [marcaVista, setMarcaVista] = useState(0);
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok && !editando) setTipo("nota");
  }
  const medidaEnSuPestana = { ...CAMPOS_ANOTACION.medida, ayuda: `Cada medida tiene su gráfica en «${tituloPaginaCultivo("rendimiento", tipoCultivo)}».` };
  const campos = camposDeHecho(tipo) ?? (tipo === "medida" ? medidaEnSuPestana : (CAMPOS_ANOTACION[tipo] ?? CAMPOS_ANOTACION.nota));
  const { ejemplos } = vocabulario(tipoCultivo);
  const texto = (
    <Campo key="texto" etiqueta={campos.etiqueta} ayuda={editando && tipo === "fase" ? undefined : campos.ayuda}>
      <textarea
        id="texto-anotacion"
        name="texto"
        rows={2}
        maxLength={2000}
        required={campos.obligatorio}
        placeholder={esHechoPlanta(tipo) ? HECHOS_PLANTA[tipo].ejemplo : (ejemplos.diario[tipo as keyof typeof ejemplos.diario] ?? ejemplos.diario.nota)}
        defaultValue={anotacion?.texto}
      />
    </Campo>
  );
  return (
    <form
      {...accion}
      className="formulario-cultivo pila hueco-4"
      data-tipo-anotacion={tipo}
      data-formulario={editando ? "editar-anotacion" : "anotacion"}
      data-editar-anotacion={anotacion?.id}
    >
      <input type="hidden" name="cultivo" value={cultivoId} />
      {anotacion ? (
        <>
          <input type="hidden" name="id" value={anotacion.id} />
          <input type="hidden" name="ts_antes" value={anotacion.ts} />
          {volver ? <input type="hidden" name="volver" value={volver} /> : null}
          <p className="meta" data-tipo-fijo={tipo}>
            {TIPOS.find((t) => t.valor === tipo)?.texto ?? tipo}.{" "}
            {tipo === "fase"
              ? "Su fecha ordena las fases del cultivo: aquí se cambian el texto y las etiquetas, y se le añaden fotos."
              : "El tipo no se cambia aquí; las fotos que ya tiene se borran desde el diario."}
          </p>
        </>
      ) : (
        <fieldset className="tipos-anotacion">
          <legend>Qué anotas</legend>
          {ofrecidos.map((t) => (
            <label key={t.valor} className="tipo-anotacion" data-tipo={t.valor}>
              <input
                type="radio"
                name="tipo"
                value={t.valor}
                checked={tipo === t.valor}
                onChange={() => setTipo(t.valor)}
              />
              <span>{t.texto}</span>
            </label>
          ))}
        </fieldset>
      )}
      {/* key: al cambiar de tipo, sus campos entran de nuevo (y se animan). */}
      <div className="campos-anotacion" key={tipo}>
        {tipo === "cosecha" ? (
          <div className="campos">
            <Campo etiqueta="Peso cosechado" unidad="g">
              <input
                id="peso-anotacion"
                name="peso_g"
                inputMode="decimal"
                autoComplete="off"
                placeholder="350"
                defaultValue={anotacion?.peso_g === null || anotacion === undefined ? undefined : String(anotacion.peso_g).replace(".", ",")}
              />
            </Campo>
            <CamposCantidad id="anotacion" tipo={tipoCultivo} cantidad={anotacion?.cantidad} unidad={anotacion?.unidad} />
            {/* Al editar, la suya elegida; una cosecha antigua «sin oleada» se queda así. */}
            {anotacion?.oleada === null ? null : <CampoOleada ultima={ultimaOleada} elegida={anotacion?.oleada ?? undefined} tipo={tipoCultivo} />}
          </div>
        ) : tipo === "medida" ? (
          <CamposMedidaCultivo id="anotacion" ultimas={ultimasMedidas} propias={medidasPropias} editada={anotacion} pedida={medidaPedida} />
        ) : null}
        {texto}
      </div>
      {editando && tipo === "fase" ? null : (
        <div className="campos">
          <Campo etiqueta="Cuándo" ayuda={editando ? undefined : "Vacío: ahora."}>
            <input id="ts-anotacion" name="ts" type="datetime-local" defaultValue={anotacion?.ts} required={editando} />
          </Campo>
        </div>
      )}
      {/* key: tras anotar bien el formulario se vacía, y el estado de estos campos con él; con un error se quedan. */}
      <CampoEtiquetas
        key={`etiquetas-${estado?.ok ? estado.marca : 0}`}
        id="etiquetas-anotacion"
        ejemplo={ejemplos.etiquetas}
        usadas={etiquetasUsadas}
        valorInicial={anotacion?.etiquetas.join(", ")}
      />
      <CampoFotos key={estado?.ok ? estado.marca : 0} alOcupado={setReduciendo} yaHay={anotacion?.fotos ?? 0} />
      <div className="fila">
        <Boton type="submit" disabled={enviando || reduciendo}>
          {editando ? (enviando ? "Guardando…" : "Guardar los cambios") : enviando ? "Anotando…" : campos.boton}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Lo contado en una cosecha y en qué: unidades, manojos o bandejas (la propuesta, la del tipo). */
export function CamposCantidad({
  id,
  tipo = TIPO_POR_DEFECTO,
  cantidad = null,
  unidad = null,
}: {
  /** Para los `id` de los campos: uno por formulario. */
  id: string;
  tipo?: TipoCultivo;
  cantidad?: number | null;
  unidad?: UnidadCosecha | null;
}) {
  return (
    <>
      <Campo etiqueta="Cantidad">
        <input
          id={`cantidad-${id}`}
          name="cantidad"
          inputMode="decimal"
          pattern="[0-9]+([.,][0-9]+)?"
          autoComplete="off"
          placeholder="12"
          defaultValue={cantidad === null ? undefined : String(cantidad).replace(".", ",")}
        />
      </Campo>
      <Campo etiqueta="Contada en">
        <select id={`unidad-${id}`} name="unidad" defaultValue={unidad ?? vocabulario(tipo).unidadCosecha}>
          {LISTA_UNIDADES_COSECHA.map((u) => (
            <option key={u} value={u}>
              {UNIDADES_COSECHA[u].plural}
            </option>
          ))}
        </select>
      </Campo>
    </>
  );
}

/**
 * Selector de la oleada de una cosecha: de la 1 a la siguiente de la última, con la última
 * elegida (o `elegida`, la de la cosecha que se edita).
 */
export function CampoOleada({
  ultima,
  elegida,
  tipo = TIPO_POR_DEFECTO,
}: {
  ultima: number | null;
  elegida?: number;
  /** El tipo del cultivo: en setas es «Oleada»; en plantas y brotes, «Corte». */
  tipo?: TipoCultivo;
}) {
  const { tanda } = vocabulario(tipo);
  const actual = ultima ?? 1;
  const siguiente = ultima === null ? null : ultima + 1;
  const numeros = Array.from({ length: siguiente ?? actual }, (_, i) => i + 1);
  return (
    <Campo
      etiqueta={mayuscula(tanda.singular)}
      ayuda={
        ultima === null
          ? `Es la primera cosecha con ${tanda.singular}: ${laTanda(tanda, 1)}.`
          : tanda.femenino
            ? `La última apuntada es la ${ultima}. Elige la ${siguiente} cuando empiece otra tanda.`
            : `El último apuntado es el ${ultima}. Elige el ${siguiente} cuando empiece otro.`
      }
    >
      {/* key: al apuntar una oleada nueva, el selector vuelve a proponer la última. */}
      <select key={actual} id="oleada-anotacion" name="oleada" defaultValue={String(elegida ?? actual)}>
        {numeros.map((n) => (
          <option key={n} value={n}>
            {n === siguiente ? `${n} (nueva)` : n === actual ? `${n} (actual)` : String(n)}
          </option>
        ))}
      </select>
    </Campo>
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
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(programarFase);
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" id="programar">
      <input type="hidden" name="cultivo" value={cultivoId} />
      <div className="campos">
        <Campo etiqueta="Perfil">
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
        </Campo>
        <Campo etiqueta="Cuándo" ayuda={`Hora de ${zona}.`}>
          <input
            id="cuando-programado"
            name="cuando"
            type="datetime-local"
            defaultValue={propuesta}
            min={minimo}
            required
          />
        </Campo>
        <Campo etiqueta="Aplicar poco a poco, en" unidad="días" ayuda={AYUDA_POCO_A_POCO}>
          <input
            id="aclimatar-programado"
            name="aclimatar_dias"
            type="number"
            min={DIAS_ACLIMATAR.min}
            max={DIAS_ACLIMATAR.max}
            step={1}
            placeholder="0"
            inputMode="numeric"
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Un paso">
          <select id="aclimatar-cada-programado" name="aclimatar_cada_h" defaultValue={HORAS_DE_FABRICA}>
            {HORAS_ENTRE_PASOS.map((h) => (
              <option key={h} value={h}>
                {textoCadaHoras(h)}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Programando…" : "Programar"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}
