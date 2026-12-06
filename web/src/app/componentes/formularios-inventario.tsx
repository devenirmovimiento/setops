"use client";

// Formularios del inventario (src/lib/inventario.ts): alta y edición de un insumo, alta
// desde la lista sugerida, apuntar un movimiento (entrada, salida o ajuste) y los botones
// de copiar e imprimir la lista de la compra. Validan en el servidor (src/app/inventario/acciones.ts).

import { useActionState, useState } from "react";
import {
  CATEGORIAS_INSUMO,
  LONGITUD_INSUMO,
  TIPOS_MOVIMIENTO,
  UNIDADES_INSUMO,
  abreviaturaUnidad,
  leerCantidad,
  textoCantidad,
  type CategoriaInsumo,
  type TipoMovimiento,
  type UnidadInsumo,
} from "@/lib/inventario-formato";
import { crear, crearSugeridos, editar, mover, type EstadoInventario } from "../inventario/acciones";
import { MensajeResultado } from "./compartidos";

export interface ValoresInsumo {
  id?: number;
  nombre: string;
  categoria: CategoriaInsumo;
  unidad: UnidadInsumo;
  minimo: number;
  precio: number | null;
  notas: string;
}

/** Un número para un campo de texto, con coma decimal («1,5»); vacío si no hay. */
const paraCampo = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

/** Alta (con las existencias de partida) o edición de un insumo. */
export function FormularioInsumo({ valores }: { valores?: ValoresInsumo }) {
  const alta = valores?.id === undefined;
  const [estado, accion, enviando] = useActionState<EstadoInventario | null, FormData>(alta ? crear : editar, null);
  const sufijo = alta ? "alta" : `edicion-${valores!.id}`;
  const id = (campo: string) => `insumo-${campo}-${sufijo}`;
  const [unidad, setUnidad] = useState<UnidadInsumo>(valores?.unidad ?? "unidades");
  return (
    <form action={accion} className="formulario-cultivo formulario-insumo" data-formulario={alta ? "insumo" : "editar-insumo"}>
      {alta ? null : <input type="hidden" name="id" value={valores!.id} />}
      <div className="campos">
        <div className="campo campo-ancho">
          <label htmlFor={id("nombre")}>Nombre</label>
          <input
            id={id("nombre")}
            name="nombre"
            required
            maxLength={LONGITUD_INSUMO.nombre}
            defaultValue={valores?.nombre}
            autoComplete="off"
            placeholder="Paja picada"
          />
        </div>
        <div className="campo">
          <label htmlFor={id("categoria")}>Categoría</label>
          <select id={id("categoria")} name="categoria" defaultValue={valores?.categoria ?? "sustrato"}>
            {(Object.keys(CATEGORIAS_INSUMO) as CategoriaInsumo[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORIAS_INSUMO[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor={id("unidad")}>Unidad</label>
          <select id={id("unidad")} name="unidad" value={unidad} onChange={(e) => setUnidad(e.target.value as UnidadInsumo)}>
            {(Object.keys(UNIDADES_INSUMO) as UnidadInsumo[]).map((u) => (
              <option key={u} value={u}>
                {UNIDADES_INSUMO[u]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="campos">
        {alta ? (
          <div className="campo">
            <label htmlFor={id("existencias")}>Hay ahora</label>
            <span className="con-unidad">
              <input id={id("existencias")} name="existencias" inputMode="decimal" autoComplete="off" />
              <span className="unidad">{abreviaturaUnidad(unidad)}</span>
            </span>
          </div>
        ) : null}
        <div className="campo">
          <label htmlFor={id("minimo")}>Mínimo</label>
          <span className="con-unidad">
            <input
              id={id("minimo")}
              name="minimo"
              inputMode="decimal"
              defaultValue={paraCampo(valores?.minimo)}
              autoComplete="off"
              aria-describedby={id("ayuda-minimo")}
            />
            <span className="unidad">{abreviaturaUnidad(unidad)}</span>
          </span>
          <small className="ayuda" id={id("ayuda-minimo")}>
            Por debajo, a la lista de la compra.
          </small>
        </div>
        <div className="campo">
          <label htmlFor={id("precio")}>Precio por {unidad === "unidades" ? "unidad" : unidad}</label>
          <input
            id={id("precio")}
            name="precio"
            inputMode="decimal"
            defaultValue={paraCampo(valores?.precio)}
            autoComplete="off"
            aria-describedby={id("ayuda-precio")}
          />
          <small className="ayuda" id={id("ayuda-precio")}>
            Opcional y orientativo: da el coste de cada cultivo.
          </small>
        </div>
      </div>
      <div className="campo">
        <label htmlFor={id("notas")}>Notas</label>
        <input
          id={id("notas")}
          name="notas"
          maxLength={LONGITUD_INSUMO.notas}
          defaultValue={valores?.notas}
          autoComplete="off"
          placeholder="Dónde se compra, marca, formato"
        />
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : alta ? "Dar de alta" : "Guardar cambios"}
        </button>
      </div>
      <MensajeResultado resultado={estado} enviando={enviando} />
    </form>
  );
}

export interface InsumoElegible {
  id: number;
  nombre: string;
  unidad: UnidadInsumo;
  existencias: number;
}

const ETIQUETA_CANTIDAD: Record<TipoMovimiento, string> = {
  entrada: "Cuánto entra",
  salida: "Cuánto sale",
  ajuste: "Cuánto hay de verdad",
};

const EJEMPLO_MOTIVO: Record<TipoMovimiento, string> = {
  entrada: "Compra en la tienda X",
  salida: "Pasteurizar un lote",
  ajuste: "Recuento",
};

/**
 * Apuntar una entrada, una salida o un ajuste. Con `insumos` de uno solo, el insumo ya está
 * elegido. Una salida que dejaría el insumo en negativo pide marcar que se apunte igualmente.
 */
export function FormularioMovimiento({ insumos }: { insumos: InsumoElegible[] }) {
  const [estado, accion, enviando] = useActionState<EstadoInventario | null, FormData>(mover, null);
  const fijo = insumos.length === 1 ? insumos[0] : null;
  const sufijo = fijo ? String(fijo.id) : "todos";
  const id = (campo: string) => `movimiento-${campo}-${sufijo}`;
  // Controlados: siguen ahí si el servidor responde con un error.
  const [insumoId, setInsumoId] = useState<string>(fijo ? String(fijo.id) : "");
  const [tipo, setTipo] = useState<TipoMovimiento>("entrada");
  const [cantidad, setCantidad] = useState("");
  const [marcaVista, setMarcaVista] = useState(0);
  if (estado && estado.marca !== marcaVista) {
    setMarcaVista(estado.marca);
    if (estado.ok) setCantidad("");
  }
  const insumo = insumos.find((i) => String(i.id) === insumoId) ?? null;
  const valor = leerCantidad(cantidad);
  const quedarian = insumo && tipo === "salida" && valor !== null && !Number.isNaN(valor) ? insumo.existencias - valor : null;
  const negativo = (quedarian !== null && quedarian < -1e-9) || (estado?.negativo === true && tipo === "salida");
  return (
    <form action={accion} className="formulario-cultivo formulario-movimiento" data-formulario="movimiento">
      {fijo ? <input type="hidden" name="id" value={fijo.id} /> : null}
      <div className="campos">
        {fijo ? null : (
          <div className="campo">
            <label htmlFor={id("insumo")}>Insumo</label>
            <select id={id("insumo")} name="id" required value={insumoId} onChange={(e) => setInsumoId(e.target.value)}>
              <option value="" disabled>
                Elige uno
              </option>
              {insumos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nombre}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="campo">
          <label htmlFor={id("tipo")}>Movimiento</label>
          <select id={id("tipo")} name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoMovimiento)}>
            {(Object.keys(TIPOS_MOVIMIENTO) as TipoMovimiento[]).map((t) => (
              <option key={t} value={t}>
                {t === "entrada" ? "Entrada (compra)" : t === "salida" ? "Salida (gasto)" : "Ajuste (recuento)"}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor={id("cantidad")}>{ETIQUETA_CANTIDAD[tipo]}</label>
          <span className="con-unidad">
            <input
              id={id("cantidad")}
              name="cantidad"
              inputMode="decimal"
              required
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              autoComplete="off"
              aria-describedby={id("ayuda-cantidad")}
            />
            <span className="unidad">{abreviaturaUnidad(insumo?.unidad)}</span>
          </span>
          <small className="ayuda" id={id("ayuda-cantidad")}>
            {insumo ? `Ahora constan ${textoCantidad(insumo.existencias, insumo.unidad)}.` : "Elige el insumo."}
            {tipo === "ajuste" ? " Se apunta la diferencia." : ""}
          </small>
        </div>
        <div className="campo campo-ancho">
          <label htmlFor={id("motivo")}>Motivo</label>
          <input
            id={id("motivo")}
            name="motivo"
            maxLength={LONGITUD_INSUMO.motivo}
            autoComplete="off"
            placeholder={EJEMPLO_MOTIVO[tipo]}
          />
        </div>
      </div>
      {negativo ? (
        <label className="casilla aviso-negativo" data-aviso-negativo>
          <input type="checkbox" name="forzar" value="1" required />
          {quedarian !== null && insumo
            ? `Apuntarla aunque quede en negativo (quedarían ${textoCantidad(Math.round(quedarian * 1000) / 1000, insumo.unidad)})`
            : "Apuntarla aunque quede en negativo"}
        </label>
      ) : null}
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Apuntando…" : "Apuntar"}
        </button>
      </div>
      <MensajeResultado resultado={estado} enviando={enviando} />
    </form>
  );
}

export interface Sugerido {
  nombre: string;
  categoria: CategoriaInsumo;
  unidad: UnidadInsumo;
  minimo: number;
  notas: string;
  /** Su posición en INSUMOS_SUGERIDOS: el nombre de sus campos. */
  indice: number;
}

/** La lista sugerida: se marcan los que se usan, con lo que hay de cada uno y su mínimo. */
export function FormularioSugeridos({ sugeridos }: { sugeridos: Sugerido[] }) {
  const [estado, accion, enviando] = useActionState<EstadoInventario | null, FormData>(crearSugeridos, null);
  return (
    <form action={accion} className="formulario-cultivo formulario-sugeridos" data-formulario="sugeridos">
      <table className="tabla-sugeridos">
        <caption className="solo-lector">Insumos sugeridos</caption>
        <thead>
          <tr>
            <th scope="col">Usar</th>
            <th scope="col">Insumo</th>
            <th scope="col">Hay ahora</th>
            <th scope="col">Mínimo</th>
          </tr>
        </thead>
        <tbody>
          {sugeridos.map((s) => {
            const campo = `sugerido-${s.indice}`;
            return (
              <tr key={s.indice}>
                <td>
                  <input type="checkbox" name={campo} value="1" defaultChecked aria-label={`Usar «${s.nombre}»`} />
                </td>
                <th scope="row">
                  {s.nombre}
                  <span className="meta">
                    {" "}
                    · {CATEGORIAS_INSUMO[s.categoria]}
                    {s.notas ? ` · ${s.notas}` : ""}
                  </span>
                </th>
                <td>
                  <span className="con-unidad">
                    <input name={`${campo}-existencias`} inputMode="decimal" autoComplete="off" aria-label={`Cuánto hay de «${s.nombre}»`} />
                    <span className="unidad">{abreviaturaUnidad(s.unidad)}</span>
                  </span>
                </td>
                <td>
                  <span className="con-unidad">
                    <input
                      name={`${campo}-minimo`}
                      inputMode="decimal"
                      autoComplete="off"
                      defaultValue={paraCampo(s.minimo)}
                      aria-label={`Mínimo de «${s.nombre}»`}
                    />
                    <span className="unidad">{abreviaturaUnidad(s.unidad)}</span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Dando de alta…" : "Dar de alta los marcados"}
        </button>
      </div>
      <MensajeResultado resultado={estado} enviando={enviando} />
    </form>
  );
}

/** Copia la lista de la compra como texto. */
export function BotonCopiarLista({ texto }: { texto: string }) {
  const [copiada, setCopiada] = useState<boolean | null>(null);
  return (
    <>
      <button
        type="button"
        className="secundario pequeno"
        data-copiar-lista
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(texto);
            setCopiada(true);
          } catch {
            setCopiada(false);
          }
        }}
      >
        Copiar la lista
      </button>
      <span role="status" className="meta">
        {copiada === true ? "Copiada." : copiada === false ? "No se pudo copiar: selecciona el texto a mano." : ""}
      </span>
    </>
  );
}

/** Imprime la página: la hoja de impresión deja solo la lista de la compra. */
export function BotonImprimir() {
  return (
    <button type="button" className="secundario pequeno" data-imprimir-lista onClick={() => window.print()}>
      Imprimir
    </button>
  );
}

export interface InsumoDelAlta extends InsumoElegible {
  categoria: CategoriaInsumo;
}

/** Lo que propone gastar de cada insumo: la receta y, para el sustrato, el peso que se ha escrito. */
export function propuestaDeGasto(
  insumos: InsumoDelAlta[],
  consumoReceta: { insumo_id: number; cantidad: number }[] | undefined,
  sustrato: string,
  sustratoG: string,
): Record<number, number> {
  const propuesta: Record<number, number> = {};
  for (const g of consumoReceta ?? []) propuesta[g.insumo_id] = g.cantidad;
  const gramos = leerCantidad(sustratoG);
  if (gramos !== null && !Number.isNaN(gramos) && gramos > 0) {
    // El insumo del sustrato: el único de esa categoría que se pesa o el que comparte una
    // palabra con lo escrito en «Sustrato» («Paja pasteurizada» → «Paja picada»).
    const pesables = insumos.filter((i) => i.categoria === "sustrato" && (i.unidad === "g" || i.unidad === "kg"));
    const palabras = sustrato
      .toLocaleLowerCase("es")
      .split(/[^\p{L}]+/u)
      .filter((p) => p.length >= 4);
    const suyo =
      pesables.length === 1
        ? pesables[0]
        : pesables.find((i) => palabras.some((p) => i.nombre.toLocaleLowerCase("es").includes(p)));
    if (suyo) propuesta[suyo.id] = suyo.unidad === "kg" ? gramos / 1000 : gramos;
  }
  return propuesta;
}

/**
 * «Insumos que gasta», en el alta de un cultivo: una cantidad por insumo en uso, propuesta
 * por la receta elegida y por el peso del sustrato, que se puede cambiar. Si alguno se
 * quedaría en negativo, pide marcar que se descuente igualmente. Con receta, ofrece
 * recordar lo puesto como su consumo habitual.
 */
export function CamposGasto({
  insumos,
  propuesta,
  receta,
  sufijo,
}: {
  insumos: InsumoDelAlta[];
  propuesta: Record<number, number>;
  /** Nombre de la receta elegida, si la hay. */
  receta: string | null;
  sufijo: string;
}) {
  // Lo escrito a mano manda sobre lo propuesto.
  const [manual, setManual] = useState<Record<number, string>>({});
  if (insumos.length === 0) return null;
  const valor = (i: InsumoDelAlta) => manual[i.id] ?? (propuesta[i.id] !== undefined ? paraCampo(Math.round(propuesta[i.id] * 1000) / 1000) : "");
  const faltan = insumos.filter((i) => {
    const v = leerCantidad(valor(i));
    return v !== null && !Number.isNaN(v) && v > 0 && i.existencias - v < -1e-9;
  });
  const algo = insumos.some((i) => {
    const v = leerCantidad(valor(i));
    return v !== null && !Number.isNaN(v) && v > 0;
  });
  return (
    <fieldset className="gasto-insumos" data-gasto-insumos>
      <legend>Insumos que gasta</legend>
      <p className="ayuda">
        Se descuentan del inventario al empezarlo. Vacío o 0: no gasta de ese.
        {Object.keys(propuesta).length > 0 ? " Lo propuesto sale de la receta y del peso del sustrato." : ""}
      </p>
      <div className="campos">
        {insumos.map((i) => {
          const idCampo = `gasto-${i.id}-${sufijo}`;
          return (
            <div className="campo" key={i.id}>
              <label htmlFor={idCampo}>{i.nombre}</label>
              <span className="con-unidad">
                <input
                  id={idCampo}
                  name={`gasto-${i.id}`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={valor(i)}
                  onChange={(e) => setManual((m) => ({ ...m, [i.id]: e.target.value }))}
                  aria-describedby={`${idCampo}-hay`}
                />
                <span className="unidad">{abreviaturaUnidad(i.unidad)}</span>
              </span>
              <small className="ayuda" id={`${idCampo}-hay`}>
                Hay {textoCantidad(i.existencias, i.unidad)}.
              </small>
            </div>
          );
        })}
      </div>
      {faltan.length > 0 ? (
        <label className="casilla aviso-negativo" data-aviso-negativo>
          <input type="checkbox" name="forzar_gasto" value="1" required />
          {`Descontarlo aunque ${faltan.length === 1 ? `«${faltan[0].nombre}» quede` : "queden"} en negativo (no hay bastante de ${faltan
            .map((f) => f.nombre)
            .join(", ")})`}
        </label>
      ) : null}
      {receta && algo ? (
        <label className="casilla">
          <input type="checkbox" name="recordar_consumo" value="1" />
          {`Recordarlo como el consumo habitual de «${receta}»`}
        </label>
      ) : null}
    </fieldset>
  );
}
