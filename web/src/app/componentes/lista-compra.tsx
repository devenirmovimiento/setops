"use client";

// La lista de la compra, pensada para llevarla en el móvil (en /inventario y en la acción
// rápida «Lista de la compra», /rapido?accion=compra): cada insumo bajo su mínimo con lo que
// falta, una casilla grande para marcarlo «en el carro» mientras se compra (se guarda en este
// dispositivo, src/lib/lista-compra.ts), «Comprado» para apuntar la entrada con lo que se
// compró y lo que se pagó (inventario/acciones.ts, `comprar`), y compartir o copiar la lista
// como texto. Sin JavaScript, «Comprado» funciona igual (es un formulario); las casillas se
// marcan pero no se recuerdan.

import { useState, useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import Link from "./enlace";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { Plegable } from "./plegable";
import { abreviaturaUnidad, textoCantidad, textoCoste } from "@/lib/inventario-formato";
import { CLAVE_EN_CARRO, alternarEnCarro, costeEstimado, leerEnCarro, textoCompra, type ArticuloCompra } from "@/lib/lista-compra";
import { comprar } from "../inventario/acciones";

// --- Lo marcado «en el carro», en localStorage ------------------------------------------------

const oyentes = new Set<() => void>();
/** Si el navegador no deja guardar (modo privado), vale para esta visita. */
let enMemoria: string | null = null;

function leerGuardado(): string | null {
  try {
    return window.localStorage.getItem(CLAVE_EN_CARRO) ?? enMemoria;
  } catch {
    return enMemoria;
  }
}

function guardar(ids: number[]) {
  enMemoria = JSON.stringify(ids);
  try {
    window.localStorage.setItem(CLAVE_EN_CARRO, enMemoria);
  } catch {
    // Sin almacenamiento: queda en memoria.
  }
  oyentes.forEach((f) => f());
}

function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  // Marcado en otra pestaña del mismo navegador.
  const alCambiar = (e: StorageEvent) => {
    if (e.key === CLAVE_EN_CARRO) avisar();
  };
  window.addEventListener("storage", alCambiar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", alCambiar);
  };
}

const sinSuscripcion = () => () => {};

/** Un número para un campo de texto, con coma decimal («1,5»). */
const paraCampo = (v: number) => String(Math.round(v * 1000) / 1000).replace(".", ",");

// --- Piezas -----------------------------------------------------------------------------------

function BotonApuntar() {
  const { pending } = useFormStatus();
  return (
    <Boton type="submit" ocupado={pending} data-apuntar-compra>
      {pending ? "Apuntando…" : "Apuntar la compra"}
    </Boton>
  );
}

/** «Comprado»: cuánto (lo que falta, de partida) y lo que se pagó en total (opcional). */
function FormularioComprado({ articulo }: { articulo: ArticuloCompra }) {
  const coste = costeEstimado(articulo);
  return (
    <Plegable resumen="Comprado" className="comprado" data-comprado={articulo.id} propsResumen={{ "aria-label": `Comprado: ${articulo.nombre}` }}>
      <form action={comprar} className="formulario-comprado" data-formulario="comprado">
        <input type="hidden" name="id" value={articulo.id} />
        <div className="campos">
          <Campo etiqueta="Cuánto" unidad={abreviaturaUnidad(articulo.unidad)} obligatorio>
            <input name="cantidad" inputMode="decimal" autoComplete="off" defaultValue={paraCampo(articulo.cantidad)} />
          </Campo>
          <Campo
            etiqueta="Pagado en total"
            ayuda={coste !== null ? `Opcional. Al precio de siempre, unos ${textoCoste(coste)}.` : "Opcional: da su precio para la próxima vez."}
          >
            <input name="precio" inputMode="decimal" autoComplete="off" />
          </Campo>
        </div>
        <BotonApuntar />
      </form>
    </Plegable>
  );
}

/** Compartir la lista (la hoja de compartir del móvil) o, donde no se puede, copiarla. */
function CompartirLista({ texto }: { texto: string }) {
  const puedeCompartir = useSyncExternalStore(
    sinSuscripcion,
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
    () => false,
  );
  const [estado, setEstado] = useState<"" | "copiada" | "compartida" | "fallo">("");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setEstado("copiada");
    } catch {
      setEstado("fallo");
    }
  }

  async function compartir() {
    try {
      await navigator.share({ title: "Lista de la compra", text: texto });
      setEstado("compartida");
    } catch (e) {
      // Cancelar la hoja de compartir no es un error.
      if ((e as Error).name !== "AbortError") await copiar();
    }
  }

  return (
    <div className="fila acciones-compra">
      {puedeCompartir ? (
        <Boton type="button" variante="secundario" tamano="pequeno" onClick={compartir} data-compartir-lista>
          Compartir
        </Boton>
      ) : null}
      <Boton type="button" variante="secundario" tamano="pequeno" onClick={copiar} data-copiar-lista>
        Copiar la lista
      </Boton>
      <span role="status" className="meta">
        {estado === "copiada"
          ? "Copiada."
          : estado === "compartida"
            ? "Compartida."
            : estado === "fallo"
              ? "No se pudo copiar: selecciona el texto a mano."
              : ""}
      </span>
    </div>
  );
}

/** La lista entera. `conTareas`: enlaza la tarea de compra de cada uno (no en /rapido). */
export function ListaCompra({ articulos, conTareas = true }: { articulos: ArticuloCompra[]; conTareas?: boolean }) {
  const guardado = useSyncExternalStore(suscribir, leerGuardado, () => null);
  const ids = articulos.map((a) => a.id);
  const enCarro = new Set(leerEnCarro(guardado).filter((id) => ids.includes(id)));
  const texto = textoCompra(articulos, enCarro);

  return (
    <div className="lista-compra pila hueco-4" data-en-carro={enCarro.size}>
      <p className="meta progreso-compra" aria-live="polite">
        {enCarro.size === 0
          ? "Marca lo que vas metiendo en el carro; al volver, «Comprado» lo apunta en el inventario."
          : `En el carro: ${enCarro.size} de ${articulos.length}.`}
      </p>
      <ul className="articulos-compra lista-limpia pila">
        {articulos.map((a) => {
          const coste = costeEstimado(a);
          const marcado = enCarro.has(a.id);
          return (
            <li key={a.id} className="articulo-compra" data-compra={a.id} data-en-carro={marcado ? "si" : "no"}>
              <CampoCasilla
                etiqueta={
                  <span>
                    <strong>{a.nombre}</strong>: {textoCantidad(a.cantidad, a.unidad)}
                  </span>
                }
                className="marca-compra"
                ayuda={
                  <>
                    quedan {textoCantidad(a.quedan, a.unidad)}
                    {coste !== null ? ` · unos ${textoCoste(coste)}` : ""}
                    {a.notas ? ` · ${a.notas}` : ""}
                    {conTareas && a.tarea_id !== null ? (
                      <>
                        {" · "}
                        <Link href={`/tareas#tarea-${a.tarea_id}`}>su tarea</Link>
                      </>
                    ) : null}
                  </>
                }
              >
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => guardar(alternarEnCarro(leerEnCarro(leerGuardado()), a.id, ids))}
                  data-marcar-compra={a.id}
                />
              </CampoCasilla>
              <FormularioComprado articulo={a} />
            </li>
          );
        })}
      </ul>
      <CompartirLista texto={texto} />
    </div>
  );
}
