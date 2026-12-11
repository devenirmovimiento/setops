"use client";

import Link from "./enlace";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  COOKIE_ORDEN_NAV,
  DURACION_ORDEN_NAV_S,
  desplazarEnNav,
  desplazarGrupoEnNav,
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

/** Lo que se mueve con un botón «Subir» o «Bajar» del modo «Ordenar». */
type Mover = Arrastre & { nombre: string };

/** Los dos botones de una entrada o un grupo en el modo «Ordenar», de 44 px para el dedo. */
function BotonesMover({
  que,
  arriba,
  abajo,
  mover,
}: {
  que: Mover;
  arriba: boolean;
  abajo: boolean;
  mover: (que: Mover, sentido: -1 | 1) => void;
}) {
  const de = que.tipo === "grupo" ? `el grupo «${que.nombre}»` : `«${que.nombre}»`;
  return (
    <span className="mover-nav" data-mover-nav={`${que.tipo}:${que.id}`}>
      <Boton type="button" variante="secundario" tamano="pequeno" className="mover-nav-boton" aria-label={`Subir ${de}`} data-sentido="subir" disabled={!arriba} onClick={() => mover(que, -1)}>
        <span aria-hidden="true">↑</span>
      </Boton>
      <Boton type="button" variante="secundario" tamano="pequeno" className="mover-nav-boton" aria-label={`Bajar ${de}`} data-sentido="bajar" disabled={!abajo} onClick={() => mover(que, 1)}>
        <span aria-hidden="true">↓</span>
      </Boton>
    </span>
  );
}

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
 * dispositivo: las entradas y los títulos de los grupos se arrastran con el ratón, con el
 * teclado una entrada sube o baja con Alt+Mayús+↑/↓, y con el dedo (el arrastre de HTML5 no
 * funciona en pantallas táctiles) «Ordenar» pone a cada entrada y cada grupo sus botones
 * «Subir» y «Bajar». Se guarda en una cookie; «Restablecer el orden» vuelve al de fábrica.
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
  const [ordenando, setOrdenando] = useState(false);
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

  /** Un botón «Subir» o «Bajar» del modo «Ordenar»: un puesto, como el teclado. */
  const mover = (que: Mover, sentido: -1 | 1) => {
    const nuevos = que.tipo === "grupo" ? desplazarGrupoEnNav(grupos, que.id, sentido) : desplazarEnNav(grupos, que.id, sentido);
    if (!nuevos) return;
    if (que.tipo === "grupo") {
      const puesto = nuevos.findIndex((g) => g.id === que.id) + 1;
      cambiar(nuevos, `Grupo «${que.nombre}»: puesto ${puesto} de ${nuevos.length}.`);
    } else {
      const grupo = nuevos.find((g) => g.entradas.some((y) => y.id === que.id))!;
      const puesto = grupo.entradas.findIndex((y) => y.id === que.id) + 1;
      cambiar(nuevos, `«${que.nombre}»: puesto ${puesto} de ${grupo.entradas.length} en «${grupo.titulo}».`);
    }
    // Los botones se vuelven a montar en el sitio nuevo: el foco los sigue (al otro, si este
    // se ha quedado sin poder moverse más hacia ese lado).
    requestAnimationFrame(() => {
      const caja = document.querySelector(`.navegacion [data-mover-nav="${CSS.escape(`${que.tipo}:${que.id}`)}"]`);
      const mismo = caja?.querySelector<HTMLButtonElement>(`[data-sentido="${sentido === -1 ? "subir" : "bajar"}"]`);
      const otro = caja?.querySelector<HTMLButtonElement>(`[data-sentido="${sentido === -1 ? "bajar" : "subir"}"]`);
      (mismo && !mismo.disabled ? mismo : otro)?.focus();
    });
  };

  const personalizado = !esOrdenDeFabrica(grupos, entradas);

  return (
    <>
      {/* La casilla que despliega la barra en el móvil; su etiqueta es «Más», en la navegación
          de abajo (navegacion-inferior.tsx). */}
      <input ref={casilla} type="checkbox" id="menu-abierto" className="menu-casilla solo-lector" aria-label="Más secciones" />
      <nav
        className="navegacion"
        aria-label="Secciones"
        data-arrastrando={arrastre?.tipo}
        data-ordenando={ordenando ? "" : undefined} onDragOver={(e) => arrastre?.tipo === "grupo" && encima(e, "fin")} onDrop={soltarAlFinal}>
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
            {ordenando ? (
              <BotonesMover
                que={{ tipo: "grupo", id: g.id, nombre: g.titulo }}
                arriba={desplazarGrupoEnNav(grupos, g.id, -1) !== null}
                abajo={desplazarGrupoEnNav(grupos, g.id, 1) !== null}
                mover={mover}
              />
            ) : null}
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
                    {ordenando ? (
                      <BotonesMover
                        que={{ tipo: "entrada", id: e.id, nombre: e.texto }}
                        arriba={desplazarEnNav(grupos, e.id, -1) !== null}
                        abajo={desplazarEnNav(grupos, e.id, 1) !== null}
                        mover={mover}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
          );
        })}
        <div className="orden-nav">
          {/* Para el dedo: el arrastre de HTML5 no se dispara en las pantallas táctiles. */}
          <Boton
            type="button"
            variante="discreto"
            data-ordenar-nav
            onClick={() => {
              setOrdenando(!ordenando);
              setAnuncio(ordenando ? "" : "Cada entrada y cada grupo tienen ahora sus botones «Subir» y «Bajar».");
            }}
          >
            {ordenando ? "Terminar de ordenar" : "Ordenar"}
          </Boton>
          {personalizado ? (
            <Boton
              type="button"
              variante="discreto"
              data-restablecer-nav
              onClick={() => cambiar(ordenarNav(entradas), "Orden de la barra restablecido.")}
            >
              Restablecer el orden
            </Boton>
          ) : null}
        </div>
        <p className="solo-lector" aria-live="polite" data-anuncio-nav>
          {anuncio}
        </p>
      </nav>
    </>
  );
}
