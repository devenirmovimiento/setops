"use client";

// La paleta de comandos: el buscador global de la web. Se abre con Ctrl+K (⌘K en Mac) o con
// «Buscar» en la barra lateral, y encuentra cultivos, estaciones, tareas, recetas, especies,
// anotaciones del diario, páginas, acciones frecuentes y ajustes (src/lib/busqueda.ts).
//
// Es un modal (`<dialog>`, como el de confirmación) con el patrón accesible de combobox con
// lista: el foco no sale del campo; las flechas mueven la opción activa (`aria-activedescendant`),
// Intro la abre y Escape cierra. La búsqueda la resuelve el servidor (`GET /api/buscar`),
// tras una espera corta desde la última tecla. Sin JavaScript, «Buscar» es un enlace a la
// página `/buscar`, que da lo mismo.

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import {
  ESPERA_BUSQUEDA_MS,
  LONGITUD_CONSULTA,
  limpiarConsulta,
  terminosDe,
  textoTotal,
  type GrupoBusqueda,
  type RespuestaBusqueda,
} from "@/lib/busqueda-formato";
import { createPortal } from "react-dom";
import Link from "./enlace";
import { IconoNav } from "./icono-nav";
import { EnlaceResultado, Resaltado, vaConCargaNormal } from "./resaltado";
import { useModal } from "./usar-modal";
import { conRutaBase } from "@/lib/ruta-base";
import { Tecla } from "@/app/componentes/tecla";

/** Dónde está la página de resultados, con la consulta. */
export function rutaBuscar(consulta: string): string {
  const q = limpiarConsulta(consulta);
  return q ? `/buscar?q=${encodeURIComponent(q)}` : "/buscar";
}

/** ¿Es la combinación que abre la paleta? Ctrl+K, o ⌘K en Mac; sin Alt ni Mayúsculas. */
export function esAtajoPaleta(e: Pick<globalThis.KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
}

/**
 * Hacia dónde mueve una tecla la opción activa, entre `total` opciones: las flechas dan la
 * vuelta al llegar al final. `null` si la tecla no mueve nada.
 */
export function moverActiva(tecla: string, activa: number, total: number): number | null {
  if (total === 0) return null;
  if (tecla === "ArrowDown") return activa < 0 ? 0 : (activa + 1) % total;
  if (tecla === "ArrowUp") return activa <= 0 ? total - 1 : activa - 1;
  if (tecla === "PageDown") return Math.min(total - 1, Math.max(0, activa) + 5);
  if (tecla === "PageUp") return Math.max(0, activa - 5);
  return null;
}

const sinSuscripcion = () => () => {};
const esMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** El atajo como se escribe en este teclado. En el servidor, el de la mayoría. */
function useAtajo(): string {
  return useSyncExternalStore(sinSuscripcion, () => (esMac() ? "⌘K" : "Ctrl K"), () => "Ctrl K");
}

interface Estado {
  /** La consulta a la que responden estos grupos. */
  consulta: string;
  grupos: GrupoBusqueda[];
  /** Por qué no hay resultados, si la búsqueda falló. */
  error?: string;
}

/**
 * El modal con el campo y la lista. Se abre al montarse y avisa con `alCerrar` (Escape,
 * pulsar fuera o elegir un resultado). `inicial` son los resultados con los que arranca
 * (sin él, pide los atajos al servidor).
 */
export function DialogoPaleta({ alCerrar, inicial }: { alCerrar: () => void; inicial?: RespuestaBusqueda }) {
  const ref = useModal();
  const router = useRouter();
  const id = useId();
  const idLista = `${id}-lista`;
  const idEstado = `${id}-estado`;
  const [consulta, setConsulta] = useState(inicial?.consulta ?? "");
  const [estado, setEstado] = useState<Estado | null>(inicial ?? null);
  const [activa, setActiva] = useState(0);
  const lista = useRef<HTMLDivElement>(null);

  const buscada = limpiarConsulta(consulta);
  const buscando = estado === null || estado.consulta !== buscada;

  // Pregunta al servidor al cambiar la consulta, tras una espera corta; una respuesta que
  // llega cuando ya se ha escrito otra cosa se descarta (la petición se cancela).
  useEffect(() => {
    if (inicial && inicial.consulta === buscada) return;
    const cancelar = new AbortController();
    const espera = setTimeout(
      async () => {
        try {
          const respuesta = await fetch(conRutaBase(`/api/buscar?q=${encodeURIComponent(buscada)}`), {
            signal: cancelar.signal,
            headers: { Accept: "application/json" },
          });
          if (respuesta.status === 401) {
            setEstado({ consulta: buscada, grupos: [], error: "Hace falta iniciar sesión para buscar." });
            return;
          }
          if (!respuesta.ok) throw new Error(String(respuesta.status));
          const datos = (await respuesta.json()) as RespuestaBusqueda;
          setEstado({ consulta: buscada, grupos: datos.grupos });
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
          setEstado({ consulta: buscada, grupos: [], error: "No se ha podido buscar. Prueba otra vez." });
        }
        setActiva(0);
      },
      buscada === "" ? 0 : ESPERA_BUSQUEDA_MS,
    );
    return () => {
      clearTimeout(espera);
      cancelar.abort();
    };
  }, [buscada, inicial]);

  const grupos = estado?.grupos ?? [];
  const opciones = grupos.flatMap((g) => g.resultados);
  const indice = Math.min(activa, opciones.length - 1);
  const opcionActiva = indice >= 0 ? opciones[indice] : undefined;
  // Se resalta lo que se buscó para estos resultados, no lo que se está escribiendo.
  const terminos = terminosDe(estado?.consulta ?? "");
  const idOpcion = (n: number) => `${id}-opcion-${n}`;

  // La opción activa, siempre a la vista.
  useEffect(() => {
    lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [indice, estado]);

  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    const destino = moverActiva(e.key, indice, opciones.length);
    if (destino !== null) {
      e.preventDefault();
      setActiva(destino);
      return;
    }
    // Intro abre la opción activa; sin ninguna, el formulario lleva a la página de resultados.
    if (e.key === "Enter" && opcionActiva && !buscando) {
      e.preventDefault();
      if (vaConCargaNormal(opcionActiva.href)) window.location.assign(conRutaBase(opcionActiva.href));
      else router.push(opcionActiva.href);
      alCerrar();
    }
  };

  let mensaje = "";
  if (estado?.error) mensaje = estado.error;
  else if (buscando) mensaje = "Buscando…";
  else if (opciones.length === 0) mensaje = `Sin resultados para «${estado!.consulta}».`;
  else if (estado!.consulta !== "") mensaje = `${textoTotal(grupos)}.`;

  let n = -1;
  return (
    <dialog
      ref={ref}
      className="dialogo paleta"
      aria-label="Buscar"
      data-paleta
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      // Pulsar fuera (en el fondo) cierra: el clic llega al propio <dialog>.
      onClick={(e) => {
        if (e.target === e.currentTarget) alCerrar();
      }}
    >
      <form
        className="paleta-campo"
        action={conRutaBase("/buscar")}
        method="get"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(rutaBuscar(consulta));
          alCerrar();
        }}
      >
        <label htmlFor={`${id}-campo`} className="solo-lector">
          Buscar cultivos, estaciones, tareas, recetas, especies, anotaciones, páginas, acciones y ajustes
        </label>
        <input
          id={`${id}-campo`}
          type="search"
          name="q"
          role="combobox"
          aria-expanded={opciones.length > 0}
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={opcionActiva ? idOpcion(indice) : undefined}
          aria-describedby={idEstado}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          data-autofoco
          maxLength={LONGITUD_CONSULTA}
          placeholder="Buscar o ir a…"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          onKeyDown={alTeclear}
        />
      </form>
      <div ref={lista} id={idLista} role="listbox" aria-label="Resultados" className="paleta-lista" aria-busy={buscando || undefined}>
        {grupos.map((g) => (
          <div key={g.tipo} role="group" aria-labelledby={`${id}-grupo-${g.tipo}`} className="paleta-grupo" data-grupo={g.tipo}>
            <div id={`${id}-grupo-${g.tipo}`} role="presentation" className="paleta-titulo">
              {g.titulo}
              {g.total > g.resultados.length ? <span className="paleta-cuenta">{` · ${g.resultados.length} de ${g.total}`}</span> : null}
            </div>
            {g.resultados.map((r) => {
              n++;
              const esta = n;
              return (
                <EnlaceResultado
                  key={r.id}
                  id={idOpcion(esta)}
                  href={r.href}
                  role="option"
                  aria-selected={esta === indice}
                  // El foco se queda en el campo: la lista se recorre con las flechas.
                  tabIndex={-1}
                  className="paleta-opcion"
                  data-resultado={r.id}
                  onClick={alCerrar}
                  onMouseMove={() => {
                    if (esta !== indice) setActiva(esta);
                  }}
                >
                  <span>
                    <Resaltado texto={r.titulo} terminos={terminos} />
                  </span>
                  {r.detalle ? (
                    <span className="paleta-opcion-detalle">
                      <Resaltado texto={r.detalle} terminos={terminos} />
                    </span>
                  ) : null}
                </EnlaceResultado>
              );
            })}
          </div>
        ))}
      </div>
      <div className="paleta-pie">
        <p id={idEstado} role="status" data-paleta-estado>
          {mensaje}
        </p>
        <p className="paleta-ayuda">
          <span aria-hidden="true">
            <Tecla>↑</Tecla> <Tecla>↓</Tecla> moverse · <Tecla>Intro</Tecla> abrir ·{" "}
            <Tecla>Esc</Tecla> cerrar
          </span>
          <span className="solo-lector">Flechas arriba y abajo para moverse, Intro para abrir y Escape para cerrar.</span>
          {buscada ? (
            <Link href={rutaBuscar(buscada)} onClick={alCerrar} data-paleta-todos>
              Ver todos los resultados
            </Link>
          ) : null}
        </p>
      </div>
    </dialog>
  );
}

/**
 * «Buscar» en la barra lateral y el atajo de teclado. El enlace lleva a `/buscar`; con
 * JavaScript abre la paleta en su lugar (salvo que se pida en otra pestaña).
 */
export function Paleta() {
  const [abierta, setAbierta] = useState(false);
  const atajo = useAtajo();
  useEffect(() => {
    const alPulsar = (e: globalThis.KeyboardEvent) => {
      if (!esAtajoPaleta(e)) return;
      e.preventDefault();
      setAbierta((a) => !a);
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, []);
  const abrir = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setAbierta(true);
  };
  return (
    <>
      <Link
        href="/buscar"
        className="buscar-nav"
        title={`Buscar (${atajo.replace(" ", "+")})`}
        aria-keyshortcuts="Control+K Meta+K"
        aria-haspopup="dialog"
        data-buscar
        onClick={abrir}
      >
        <IconoNav entrada="buscar" />
        <span className="texto-nav">Buscar</span>
        <Tecla className="texto-nav" aria-hidden="true">
          {atajo}
        </Tecla>
      </Link>
      {/* En <body>, no dentro de la barra: los estilos de sus enlaces no son los de las opciones. */}
      {abierta ? createPortal(<DialogoPaleta alCerrar={() => setAbierta(false)} />, document.body) : null}
    </>
  );
}
