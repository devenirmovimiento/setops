"use client";

import Link from "./enlace";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  COOKIE_ORDEN_NAV,
  DURACION_ORDEN_NAV_S,
  desplazarEnNav,
  entradaActiva,
  esOrdenDeFabrica,
  escribirOrdenNav,
  hrefEstacionEn,
  moverEnNav,
  ordenDe,
  ordenarNav,
  type EntradaNav,
  type GrupoNav,
  type GrupoOrdenado,
} from "@/lib/navegacion";
import { claveGrupoNav, claveNav, editandoEn } from "@/lib/vistas-claves";
import { CasillaVista } from "./controles-vista";
import { IlustracionEspecie } from "./ilustracion";
import { IconoNav } from "./icono-nav";
import { Paleta } from "./paleta";
import { Boton } from "./boton";

/** Tipo de dato propio del arrastre de la barra: no se confunde con soltar un enlace o un archivo. */
const TIPO_ARRASTRE = "application/x-setops-nav";

type Arrastre = { tipo: "entrada"; id: string } | { tipo: "grupo"; id: GrupoNav };

function guardar(grupos: readonly GrupoOrdenado[] | null) {
  // La cookie la lee el layout en la próxima carga completa: la barra sale ya ordenada.
  document.cookie =
    grupos === null
      ? `${COOKIE_ORDEN_NAV}=; path=/; max-age=0; samesite=lax`
      : `${COOKIE_ORDEN_NAV}=${encodeURIComponent(escribirOrdenNav(ordenDe(grupos)))}; path=/; max-age=${DURACION_ORDEN_NAV_S}; samesite=lax`;
}

/**
 * Navegación de la barra lateral: las entradas por grupos, con la de la página actual
 * marcada (`aria-current`) y, arriba, «Buscar» (la paleta de Ctrl+K). En pantallas estrechas se pliega tras «Más», el
 * último botón de la navegación de abajo, que es la etiqueta de una casilla (funciona sin JavaScript); con JavaScript
 * se vuelve a plegar al cambiar de página.
 *
 * El orden es el que propone la web (src/lib/navegacion.ts) o el que haya elegido este
 * dispositivo: las entradas y los títulos de los grupos se arrastran con el ratón, y con el
 * teclado una entrada sube o baja con Alt+Mayús+↑/↓. Se guarda en una cookie; «Restablecer el
 * orden» vuelve al de fábrica.
 *
 * Vistas (web/README.md, «Vistas»): las entradas y los grupos que oculta la vista en uso
 * (`ocultas`, claves `nav:…`) no salen; en «Editar vista» (`?editar-vista=1`, leído aquí
 * porque el layout no se vuelve a pintar al cambiar de página) salen todos, lo oculto rayado,
 * cada uno con su casilla. `vistaEditable` es el id de la vista en uso si se puede editar.
 */
export function Navegacion({
  entradas,
  grupos: iniciales,
  ocultas = [],
  vistaEditable = null,
}: {
  entradas: EntradaNav[];
  grupos: GrupoOrdenado[];
  ocultas?: readonly string[];
  vistaEditable?: number | null;
}) {
  const ruta = usePathname();
  const busqueda = useSearchParams();
  const editando = vistaEditable !== null && editandoEn(busqueda);
  const ocultasSet = new Set(ocultas);
  const actual = entradaActiva(ruta, entradas);
  const casilla = useRef<HTMLInputElement>(null);
  // El orden de la barra; el layout no se vuelve a pintar al cambiar de página, así que lo
  // que se arrastra se queda. Si el servidor vuelve a pintarla (una caja nueva), manda la
  // suya, que ya sale de la cookie recién guardada.
  const [grupos, setGrupos] = useState(iniciales);
  const [base, setBase] = useState(iniciales);
  if (base !== iniciales) {
    setBase(iniciales);
    setGrupos(iniciales);
  }
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const [destino, setDestino] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");
  // La barra es del layout, que no se vuelve a pintar al cambiar de página: el contador de
  // «Actividad» se oculta al abrirla, y sigue oculto hasta que el servidor mande otro (otra clave).
  const claveActividad = entradas.find((e) => e.id === "actividad")?.insignia?.clave ?? null;
  const [actividadVista, setActividadVista] = useState<string | null>(null);
  if (actual === "actividad" && claveActividad !== null && actividadVista !== claveActividad) setActividadVista(claveActividad);
  const oculta = (e: EntradaNav) => e.id === "actividad" && (actual === "actividad" || e.insignia?.clave === actividadVista);
  useEffect(() => {
    if (casilla.current) casilla.current.checked = false;
  }, [ruta]);

  const cambiar = (nuevos: GrupoOrdenado[], texto: string) => {
    setGrupos(nuevos);
    guardar(esOrdenDeFabrica(nuevos, entradas) ? null : nuevos);
    setAnuncio(texto);
  };

  const empezar = (e: DragEvent, a: Arrastre) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(TIPO_ARRASTRE, `${a.tipo}:${a.id}`);
    setArrastre(a);
  };
  const terminar = () => {
    setArrastre(null);
    setDestino(null);
  };
  /** Sobre una entrada o un grupo: se puede soltar ahí si lo que se arrastra es de la barra. */
  const encima = (e: DragEvent, clave: string) => {
    if (!arrastre) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (destino !== clave) setDestino(clave);
  };
  const soltarEnEntrada = (e: DragEvent, grupo: GrupoNav, antesDe: string | null) => {
    if (!arrastre) return;
    e.preventDefault();
    e.stopPropagation();
    if (arrastre.tipo === "entrada") {
      const texto = grupos.flatMap((g) => g.entradas).find((x) => x.id === arrastre.id)?.texto ?? "";
      cambiar(moverEnNav(grupos, { tipo: "entrada", id: arrastre.id, grupo, antesDe }), `«${texto}» movida.`);
    } else {
      cambiar(moverEnNav(grupos, { tipo: "grupo", id: arrastre.id, antesDe: grupo }), "Grupo movido.");
    }
    terminar();
  };
  const soltarAlFinal = (e: DragEvent) => {
    if (!arrastre || arrastre.tipo !== "grupo") return;
    e.preventDefault();
    cambiar(moverEnNav(grupos, { tipo: "grupo", id: arrastre.id, antesDe: null }), "Grupo movido.");
    terminar();
  };

  const conTeclado = (e: React.KeyboardEvent, x: EntradaNav) => {
    if (!e.altKey || !e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const nuevos = desplazarEnNav(grupos, x.id, e.key === "ArrowUp" ? -1 : 1);
    if (!nuevos) return;
    const grupo = nuevos.find((g) => g.entradas.some((y) => y.id === x.id))!;
    const puesto = grupo.entradas.findIndex((y) => y.id === x.id) + 1;
    cambiar(nuevos, `«${x.texto}»: puesto ${puesto} de ${grupo.entradas.length} en «${grupo.titulo}».`);
    // El enlace se vuelve a montar en su sitio nuevo: el foco lo sigue.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.navegacion [data-entrada="${CSS.escape(x.id)}"]`)?.focus());
  };

  const personalizado = !esOrdenDeFabrica(grupos, entradas);

  return (
    <>
      {/* La casilla que despliega la barra en el móvil; su etiqueta es «Más», en la navegación
          de abajo (navegacion-inferior.tsx). */}
      <input ref={casilla} type="checkbox" id="menu-abierto" className="menu-casilla solo-lector" aria-label="Más secciones" />
      <nav className="navegacion" aria-label="Secciones" data-arrastrando={arrastre?.tipo} onDragOver={(e) => arrastre?.tipo === "grupo" && encima(e, "fin")} onDrop={soltarAlFinal}>
        {/* El buscador global (paleta.tsx): un enlace a /buscar que, con JavaScript, abre la paleta (Ctrl+K). */}
        <Paleta />
        {grupos.map((g) => {
          const grupoOculto = ocultasSet.has(claveGrupoNav(g.id));
          if (grupoOculto && !editando) return null;
          const conEntradas = editando || g.entradas.some((x) => !ocultasSet.has(claveNav(x.id)));
          return (
          <div
            className={editando && grupoOculto ? "grupo-nav vista-oculto" : "grupo-nav"}
            data-grupo-nav={g.id}
            key={g.id}
            data-destino={destino === `grupo-${g.id}` ? "" : undefined}
            onDragOver={(e) => encima(e, `grupo-${g.id}`)}
            onDrop={(e) => soltarEnEntrada(e, g.id, null)}
            hidden={!conEntradas && !arrastre ? true : undefined}
          >
            <p
              className="titulo-nav"
              id={`nav-${g.id}`}
              draggable
              onDragStart={(e) => empezar(e, { tipo: "grupo", id: g.id })}
              onDragEnd={terminar}
              title="Arrastra para mover el grupo"
            >
              {g.titulo}
            </p>
            {editando ? <CasillaVista vista={vistaEditable!} clave={claveGrupoNav(g.id)} visible={!grupoOculto} nombre={`Grupo ${g.titulo}`} /> : null}
            <ul aria-labelledby={`nav-${g.id}`}>
              {g.entradas.map((x) => {
                const e = x.insignia && oculta(x) ? { ...x, insignia: undefined } : x;
                const entradaOculta = ocultasSet.has(claveNav(e.id));
                if (entradaOculta && !editando) return null;
                return (
                  <li
                    key={e.id}
                    className={editando && entradaOculta ? "vista-oculto" : undefined}
                    draggable
                    data-arrastrada={arrastre?.tipo === "entrada" && arrastre.id === e.id ? "" : undefined}
                    data-destino={destino === e.id ? "" : undefined}
                    onDragStart={(ev) => empezar(ev, { tipo: "entrada", id: e.id })}
                    onDragEnd={terminar}
                    onDragOver={(ev) => arrastre?.tipo === "entrada" && encima(ev, e.id)}
                    onDrop={(ev) => arrastre?.tipo === "entrada" && soltarEnEntrada(ev, g.id, e.id)}
                  >
                    {/* `title`: con la barra plegada solo se ve el icono (o el distintivo de la estación o el cultivo). */}
                    <Link
                      href={e.distintivo?.tipo === "caja" ? hrefEstacionEn(ruta, e.href) : e.href}
                      aria-current={e.id === actual ? "page" : undefined}
                      data-entrada={e.id}
                      title={e.insignia ? `${e.texto} (${e.insignia.etiqueta})` : e.texto}
                      aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
                      draggable={false}
                      onKeyDown={(ev) => conTeclado(ev, e)}
                    >
                      {e.distintivo?.tipo === "caja" ? (
                        <span className="caja-nav" aria-hidden="true" data-caja-nav={e.distintivo.numero}>
                          {e.distintivo.numero}
                        </span>
                      ) : e.distintivo?.tipo === "especie" ? (
                        <IlustracionEspecie especie={e.distintivo.especie} tamano="pequena" />
                      ) : (
                        <IconoNav entrada={e.id} />
                      )}
                      <span className="texto-nav" data-texto-nav>
                        {e.texto}
                      </span>
                      {e.insignia ? (
                        <span className="insignia-nav" data-insignia={e.insignia.urgente ? "urgente" : "hoy"}>
                          <span aria-hidden="true">{e.insignia.texto}</span>
                          <span className="solo-lector">{e.insignia.etiqueta}</span>
                        </span>
                      ) : null}
                    </Link>
                    {editando ? <CasillaVista vista={vistaEditable!} clave={claveNav(e.id)} visible={!entradaOculta} nombre={e.texto} /> : null}
                  </li>
                );
              })}
            </ul>
          </div>
          );
        })}
        {personalizado ? (
          <Boton
            type="button"
            variante="discreto"
            className="restablecer-nav"
            data-restablecer-nav
            onClick={() => cambiar(ordenarNav(entradas), "Orden de la barra restablecido.")}
          >
            Restablecer el orden
          </Boton>
        ) : null}
        <p className="solo-lector" aria-live="polite" data-anuncio-nav>
          {anuncio}
        </p>
      </nav>
    </>
  );
}
