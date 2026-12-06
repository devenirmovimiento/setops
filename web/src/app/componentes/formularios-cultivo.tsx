"use client";

// Formularios de los cultivos: alta y edición, cierre, anotación rápida en el diario y
// cambio de fase programado.
// Las acciones validan en el servidor (src/lib/cultivos.ts) y devuelven el resultado aquí.

import Link from "./enlace";
import { useActionState, useState } from "react";
import { ESPECIES, buscarEspecie } from "@/lib/especies";
import {
  anotarEnDiario,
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
import { MOTIVOS_CIERRE } from "@/lib/cierre-cultivo";
import { CampoEtiquetas } from "./campo-etiquetas";
import { CampoFotos } from "./campo-fotos";
import { CamposGasto, propuestaDeGasto, type InsumoDelAlta } from "./formularios-inventario";
import { MensajeResultado } from "./compartidos";
import type { ValoresOrigen } from "@/lib/origen-formulario";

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
  /** De dónde viene (src/lib/genealogia.ts). Sin `origen`, el formulario no enseña el campo. */
  origen?: ValoresOrigen;
}


/** Alta (con selector de estación) o edición de un cultivo. */
export function FormularioCultivo({
  valores,
  estaciones,
  recetas,
  insumos = [],
  consumos = {},
  origenes = [],
}: {
  valores: ValoresCultivo;
  /** Solo en el alta: los insumos en uso, para descontar lo que gasta (src/lib/inventario.ts). */
  insumos?: InsumoDelAlta[];
  /** Solo en el alta: el consumo habitual de cada receta, por su id. */
  consumos?: Record<string, { insumo_id: number; cantidad: number }[]>;
  /** Solo en el alta: recetas con las que se puede empezar (`resumen`: sus fases en una línea). */
  recetas?: { id: string; nombre: string; resumen: string }[];
  /** Solo en el alta: estaciones donde se puede empezar un cultivo. */
  estaciones?: { id: number; nombre: string; ocupada: string | null }[];
  /** Cultivos de los que puede venir (en la edición, sin él ni los que salen de él). */
  origenes?: { id: number; nombre: string; detalle: string }[];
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
  // Lo que hace falta para proponer el gasto de insumos: el sustrato y su peso.
  const [sustrato, setSustrato] = useState(valores.sustrato);
  const [sustratoG, setSustratoG] = useState(valores.sustrato_g === null ? "" : String(valores.sustrato_g));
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
            onChange={(e) => setSustrato(e.target.value)}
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
              onChange={(e) => setSustratoG(e.target.value)}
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
      {valores.origen ? <CamposOrigen valores={valores.origen} origenes={origenes} sufijo={sufijo} /> : null}
      <div className="campo">
        <label htmlFor={id("notas")}>Notas</label>
        <textarea id={id("notas")} name="notas" defaultValue={valores.notas} maxLength={2000} rows={3} />
      </div>
      {alta ? (
        <CamposGasto
          insumos={insumos}
          propuesta={propuestaDeGasto(insumos, receta ? consumos[receta] : undefined, sustrato, sustratoG)}
          receta={recetas?.find((r) => r.id === receta)?.nombre ?? null}
          sufijo={sufijo}
        />
      ) : null}
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : alta ? "Empezar el cultivo" : "Guardar cambios"}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/**
 * De dónde viene el cultivo: sin indicar, otro cultivo de la web (inoculado con él o división
 * suya) o un lote externo (proveedor, referencia y fecha). Solo se ven los campos del elegido;
 * los demás no se envían.
 */
function CamposOrigen({
  valores,
  origenes,
  sufijo,
}: {
  valores: ValoresOrigen;
  origenes: { id: number; nombre: string; detalle: string }[];
  sufijo: string;
}) {
  const [tipo, setTipo] = useState(valores.tipo);
  const id = (campo: string) => `${campo}-${sufijo}`;
  return (
    <fieldset className="campos-origen" data-origen={tipo || "sin"}>
      <legend>Origen</legend>
      <div className="tipos-origen">
        {(
          [
            ["", "Sin indicar"],
            ["cultivo", "Otro cultivo"],
            ["lote", "Lote externo"],
          ] as const
        ).map(([valor, texto]) => (
          <label key={valor} className="casilla">
            <input
              type="radio"
              name="origen_tipo"
              value={valor}
              checked={tipo === valor}
              onChange={() => setTipo(valor)}
              disabled={valor === "cultivo" && origenes.length === 0 && valores.tipo !== "cultivo"}
            />
            <span>{texto}</span>
          </label>
        ))}
      </div>
      {tipo === "cultivo" ? (
        <div className="campos">
          <div className="campo">
            <label htmlFor={id("origen-relacion")}>Cómo</label>
            <select id={id("origen-relacion")} name="origen_relacion" defaultValue={valores.relacion}>
              <option value="inoculo">Inoculado con</option>
              <option value="division">División de</option>
            </select>
          </div>
          <div className="campo">
            <label htmlFor={id("origen-cultivo")}>Cultivo</label>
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
          </div>
        </div>
      ) : tipo === "lote" ? (
        <div className="campos">
          <div className="campo">
            <label htmlFor={id("lote-proveedor")}>Proveedor</label>
            <input
              id={id("lote-proveedor")}
              name="lote_proveedor"
              defaultValue={valores.proveedor}
              maxLength={80}
              placeholder="Micelios del Norte"
              autoComplete="off"
            />
          </div>
          <div className="campo">
            <label htmlFor={id("lote-referencia")}>Referencia</label>
            <input
              id={id("lote-referencia")}
              name="lote_referencia"
              defaultValue={valores.referencia}
              maxLength={80}
              placeholder="Grano PO-2211, cepa HK35"
              autoComplete="off"
              aria-describedby={id("ayuda-lote")}
            />
          </div>
          <div className="campo">
            <label htmlFor={id("lote-fecha")}>Fecha del lote</label>
            <input id={id("lote-fecha")} name="lote_fecha" type="date" defaultValue={valores.fecha} />
          </div>
        </div>
      ) : null}
      <small className="ayuda" id={id("ayuda-lote")}>
        {tipo === "lote"
          ? "Al menos el proveedor o la referencia. Los cultivos con el mismo proveedor y referencia son hermanos: si uno se contamina, se avisa de los demás."
          : tipo === "cultivo"
            ? "Sirve para ver su linaje y, si uno se contamina, avisar de los que vienen del mismo."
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
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(mover, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="traslado">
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
      <label className="casilla">
        <input type="checkbox" name="consignas" value="si" defaultChecked />
        <span>
          Llevar a la caja nueva las consignas de esta (humedad, CO₂, temperatura y renovación), si el cultivo va a
          mandar allí
        </span>
      </label>
      <div className="fila">
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Trasladando…" : "Trasladar"}
        </button>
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
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(cambiarDeFase, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="cambio-fase">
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
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Cambiando…" : "Cambiar de fase"}
        </button>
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
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(seguirSalida, null);
  return (
    <form action={accion} className={compacto ? "formulario-cultivo salidas-compactas" : "formulario-cultivo"} data-formulario="salidas">
      <input type="hidden" name="cultivo" value={cultivoId} />
      {compacto ? null : <p className="meta">Esta fase no acaba por días. Sigue cuando toque:</p>}
      <ul className="salidas-fase">
        {salidas.map((s) => (
          <li key={s.transicion} data-salida={s.fase}>
            <button
              type="submit"
              name="transicion"
              value={s.transicion}
              className={compacto ? "secundario pequeno" : "secundario"}
              disabled={enviando}
              aria-label={s.rama ? `${s.rama}: pasar a «${s.fase}»` : undefined}
            >
              {s.rama || `Pasar a «${s.fase}»`}
            </button>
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
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(mandar, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="mandar">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="secundario" disabled={enviando}>
        {enviando ? "Cambiando…" : "Hacer que mande este cultivo"}
      </button>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Plazas de una caja: cuántos cultivos caben a la vez. */
export function FormularioPlazas({ estacionId, plazas: actuales, maximo }: { estacionId: number; plazas: number; maximo: number }) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(plazas, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="plazas">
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
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Motivo del cierre y «qué haría distinto»: al cerrar un cultivo y, después, en su informe. */
function CamposCierre({ id, motivo, valoracion }: { id: string; motivo: string; valoracion: string }) {
  return (
    <>
      <div className="campo">
        <label htmlFor={`motivo-${id}`}>Por qué se cierra</label>
        <select id={`motivo-${id}`} name="motivo" defaultValue={motivo} required>
          <option value="" disabled>
            Elige uno
          </option>
          {Object.entries(MOTIVOS_CIERRE).map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <div className="campo">
        <label htmlFor={`valoracion-${id}`}>Qué harías distinto</label>
        <textarea
          id={`valoracion-${id}`}
          name="valoracion"
          defaultValue={valoracion}
          maxLength={2000}
          rows={3}
          placeholder="Más renovación en la fructificación; el sustrato, algo más húmedo"
          aria-describedby={`ayuda-valoracion-${id}`}
        />
        <small className="ayuda" id={`ayuda-valoracion-${id}`}>
          Opcional. Una valoración breve: sale en el informe de cierre, para el próximo.
        </small>
      </div>
    </>
  );
}

/** Cierre de un cultivo: fecha, motivo y valoración. Al cerrarlo lleva a su informe. */
export function FormularioCierre({ id, hoy }: { id: number; hoy: string }) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(cerrar, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="cierre">
      <input type="hidden" name="id" value={id} />
      <div className="campos">
        <div className="campo">
          <label htmlFor={`fin-${id}`}>Fecha de cierre</label>
          <input id={`fin-${id}`} name="fin" type="date" defaultValue={hoy} max={hoy} required className="corto" />
        </div>
        <CamposCierre id={String(id)} motivo="terminado" valoracion="" />
      </div>
      <div className="fila">
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Cerrando…" : "Cerrar el cultivo"}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Motivo y valoración de un cultivo ya cerrado, para completarlos o corregirlos desde su informe. */
export function FormularioValoracion({ id, motivo, valoracion }: { id: number; motivo: string; valoracion: string }) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(valorar, null);
  return (
    <form action={accion} className="formulario-cultivo" data-formulario="valoracion">
      <input type="hidden" name="id" value={id} />
      <div className="campos">
        <CamposCierre id={`valorar-${id}`} motivo={motivo} valoracion={valoracion} />
      </div>
      <div className="fila">
        <button type="submit" className="secundario" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar la valoración"}
        </button>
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
];

/** Lo que cambia en el formulario con cada tipo de anotación. */
const CAMPOS_ANOTACION: Record<string, { etiqueta: string; ejemplo: string; ayuda: string; obligatorio: boolean; boton: string }> = {
  nota: { etiqueta: "Texto", ejemplo: "Primordios en la cara norte del bloque", ayuda: "Una observación suelta.", obligatorio: true, boton: "Anotar la nota" },
  fase: {
    etiqueta: "Fase a la que pasa",
    ejemplo: "Fructificación",
    ayuda: "Solo lo apunta en el diario (y lo marca en las gráficas). Para cambiar además las consignas, usa la pestaña Fases.",
    obligatorio: true,
    boton: "Anotar el cambio de fase",
  },
  cosecha: { etiqueta: "Comentario (opcional)", ejemplo: "Racimos grandes, algo secos", ayuda: "El peso, si lo has pesado; sirve para la eficiencia.", obligatorio: false, boton: "Anotar la cosecha" },
  incidencia: { etiqueta: "Qué ha pasado", ejemplo: "Moho verde en una esquina; retirado", ayuda: "Un problema: contaminación, plaga, un fallo de la caja…", obligatorio: true, boton: "Anotar la incidencia" },
};

/**
 * Anotación rápida en el diario. Primero se elige el tipo y el formulario enseña solo sus
 * campos: en una cosecha, el peso y la oleada (la última apuntada, `ultimaOleada`, 1 si no
 * hay ninguna, o empezar la siguiente) delante del comentario. La fecha, vacía, es ahora.
 * Tras anotar, el formulario vuelve entero a «Nota»: el tipo y sus campos, no solo el texto.
 */
export function FormularioAnotacion({
  cultivoId,
  ultimaOleada,
  tipoInicial = "nota",
  etiquetasUsadas = [],
}: {
  cultivoId: number;
  ultimaOleada: number | null;
  /** El tipo con el que se abre (p. ej. «cosecha» al llegar desde el QR de la etiqueta). */
  tipoInicial?: string;
  /** Las etiquetas ya usadas en el diario, para el autocompletado. */
  etiquetasUsadas?: string[];
}) {
  const [estado, accion, enviando] = useActionState<EstadoCultivo | null, FormData>(anotarEnDiario, null);
  const [tipo, setTipo] = useState(Object.hasOwn(CAMPOS_ANOTACION, tipoInicial) ? tipoInicial : "nota");
  // Mientras el navegador reduce las fotos elegidas no se puede enviar (campo-fotos.tsx).
  const [reduciendo, setReduciendo] = useState(false);
  // Al anotar bien, React vacía los campos del formulario pero no este estado: sin esto el
  // tipo se quedaba en el anterior (p. ej. «Cosecha», con su peso y su oleada a la vista)
  // mientras el botón de radio volvía a «Nota».
  const [marcaVista, setMarcaVista] = useState(0);
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok) setTipo("nota");
  }
  const campos = CAMPOS_ANOTACION[tipo] ?? CAMPOS_ANOTACION.nota;
  const texto = (
    <div className="campo" key="texto">
      <label htmlFor="texto-anotacion">{campos.etiqueta}</label>
      <textarea
        id="texto-anotacion"
        name="texto"
        rows={2}
        maxLength={2000}
        required={campos.obligatorio}
        placeholder={campos.ejemplo}
        aria-describedby="ayuda-texto-anotacion"
      />
      <small className="ayuda" id="ayuda-texto-anotacion">
        {campos.ayuda}
      </small>
    </div>
  );
  return (
    <form action={accion} className="formulario-cultivo formulario-anotacion" data-tipo-anotacion={tipo}>
      <input type="hidden" name="cultivo" value={cultivoId} />
      <fieldset className="tipos-anotacion">
        <legend>Qué anotas</legend>
        {TIPOS.map((t) => (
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
      {/* key: al cambiar de tipo, sus campos entran de nuevo (y se animan). */}
      <div className="campos-anotacion" key={tipo}>
        {tipo === "cosecha" ? (
          <div className="campos">
            <div className="campo">
              <label htmlFor="peso-anotacion">Peso cosechado</label>
              <span className="con-unidad">
                <input id="peso-anotacion" name="peso_g" inputMode="decimal" autoComplete="off" placeholder="350" />
                <span className="unidad">g</span>
              </span>
            </div>
            <CampoOleada ultima={ultimaOleada} />
          </div>
        ) : null}
        {texto}
      </div>
      <div className="campos">
        <div className="campo">
          <label htmlFor="ts-anotacion">Cuándo</label>
          <input id="ts-anotacion" name="ts" type="datetime-local" aria-describedby="ayuda-ts-anotacion" />
          <small className="ayuda" id="ayuda-ts-anotacion">
            Vacío: ahora.
          </small>
        </div>
      </div>
      {/* key: tras cada respuesta el formulario se vacía, y el estado del campo con él. */}
      <CampoEtiquetas key={`etiquetas-${estado?.ok ? estado.marca : 0}`} id="etiquetas-anotacion" usadas={etiquetasUsadas} />
      <CampoFotos key={estado?.marca ?? 0} alOcupado={setReduciendo} />
      <div className="fila">
        <button type="submit" disabled={enviando || reduciendo}>
          {enviando ? "Anotando…" : campos.boton}
        </button>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}

/** Selector de la oleada de una cosecha: de la 1 a la siguiente de la última, con la última elegida. */
export function CampoOleada({ ultima }: { ultima: number | null }) {
  const actual = ultima ?? 1;
  const siguiente = ultima === null ? null : ultima + 1;
  const numeros = Array.from({ length: siguiente ?? actual }, (_, i) => i + 1);
  return (
    <div className="campo">
      <label htmlFor="oleada-anotacion">Oleada</label>
      {/* key: al apuntar una oleada nueva, el selector vuelve a proponer la última. */}
      <select
        key={actual}
        id="oleada-anotacion"
        name="oleada"
        defaultValue={String(actual)} aria-describedby="ayuda-oleada-anotacion">
        {numeros.map((n) => (
          <option key={n} value={n}>
            {n === siguiente ? `${n} (nueva)` : n === actual ? `${n} (actual)` : String(n)}
          </option>
        ))}
      </select>
      <small className="ayuda" id="ayuda-oleada-anotacion">
        {ultima === null
          ? "Es la primera cosecha con oleada: la 1."
          : `La última apuntada es la ${ultima}. Elige la ${siguiente} cuando empiece otra tanda.`}
      </small>
    </div>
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
      <MensajeResultado resultado={estado} />
    </form>
  );
}
