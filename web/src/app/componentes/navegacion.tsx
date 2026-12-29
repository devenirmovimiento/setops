"use client";

import Link from "./enlace";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import {
  COOKIE_CAJAS_NAV,
  COOKIE_ORDEN_NAV,
  DURACION_ORDEN_NAV_S,
  alternarCajasNav,
  cajasDeLaBarra,
  desplazarEnNav,
  desplazarEntreHermanos,
  desplazarGrupoEnNav,
  entradaActiva,
  esCajaNav,
  esOrdenDeFabrica,
  escribirCajasNav,
  escribirOrdenNav,
  hrefEstacionEn,
  idCajaNav,
  moverEnNav,
  ordenDe,
  ordenarNav,
  type CajasNav,
  type EntradaNav,
  type GrupoNav,
  type GrupoOrdenado,
  type ZonaNav,
} from "@/lib/navegacion";
import { claveGrupoNav, claveNav, editandoEn } from "@/lib/vistas-claves";
import { CasillaVista } from "./controles-vista";
import { IlustracionEspecie } from "./ilustracion";
import { IconoNav } from "./icono-nav";
import { Paleta } from "./paleta";
import { Boton } from "./boton";

const SIN_PREFERENCIAS: CajasNav = { fijadas: [], plegadas: [] };

/** Lo menos que mide la lista de cajas de la barra recortada: unas cuatro filas. */
const ALTO_MINIMO_CAJAS_NAV_PX = 120;
/** El aire que queda bajo la última entrada de la barra al ajustar la lista de cajas. */
const MARGEN_CAJAS_NAV_PX = 8;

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

/** Guarda las cajas fijadas y las zonas plegadas de este dispositivo, como el orden. */
function guardarCajas(cajas: CajasNav) {
  const valor = escribirCajasNav(cajas);
  document.cookie =
    valor === ""
      ? `${COOKIE_CAJAS_NAV}=; path=/; max-age=0; samesite=lax`
      : `${COOKIE_CAJAS_NAV}=${encodeURIComponent(valor)}; path=/; max-age=${DURACION_ORDEN_NAV_S}; samesite=lax`;
}

/** La chincheta de «fijar»: rellena si la caja está fijada. */
function IconoFijar({ fijada }: { fijada: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill={fijada ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
      <path d="M5.5 1.5h5l-.8 4.2 2.3 2.8H4l2.3-2.8z" />
      <path d="M8 8.5v6" />
    </svg>
  );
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
 *
 * Las cajas (`cajasDeLaBarra`, src/lib/navegacion.ts): con zonas van en un grupo por zona, que
 * se pliega con su botón (`aria-expanded`) y plegado enseña la suma de sus alertas; con más de
 * `UMBRAL_CAJAS_BARRA` solo salen las que tienen alertas, las fijadas (la chincheta de cada
 * una) y la abierta, bajo un campo que filtra por nombre entre todas. Lo fijado y lo plegado
 * se guardan en otra cookie del dispositivo (`cajas`). El bloque va donde la primera caja de
 * su grupo de la barra, y el orden propio vale dentro de cada zona. Con pocas cajas y sin
 * zonas no hay bloque: una entrada detrás de otra, como siempre.
 */
export function Navegacion({
  entradas,
  grupos: iniciales,
  ocultas = [],
  vistaEditable = null,
  zonas = [],
  cajas: cajasIniciales = SIN_PREFERENCIAS,
}: {
  entradas: EntradaNav[];
  grupos: GrupoOrdenado[];
  ocultas?: readonly string[];
  vistaEditable?: number | null;
  /** Las zonas, en su orden; sin ninguna, las cajas no se agrupan. */
  zonas?: readonly ZonaNav[];
  /** Las cajas fijadas y las zonas plegadas de este dispositivo (cookie `COOKIE_CAJAS_NAV`). */
  cajas?: CajasNav;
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
  // Lo fijado y lo plegado, igual: lo que manda el servidor sale de la cookie recién guardada.
  const [prefCajas, setPrefCajas] = useState(cajasIniciales);
  const [baseCajas, setBaseCajas] = useState(cajasIniciales);
  if (baseCajas !== cajasIniciales) {
    setBaseCajas(cajasIniciales);
    setPrefCajas(cajasIniciales);
  }
  const [filtro, setFiltro] = useState("");
  const totalCajas = entradas.filter(esCajaNav).length;
  // Con bloque de cajas (zonas, o más cajas que el umbral), las entradas de las cajas.
  const bloqueEntero = cajasDeLaBarra(entradas.filter(esCajaNav), zonas);
  const enBloque = new Set(bloqueEntero ? entradas.filter(esCajaNav).map((x) => x.id) : []);
  const recortada = bloqueEntero?.recortada === true;
  const nav = useRef<HTMLElement>(null);
  // Con la barra recortada, la lista de cajas tiene su propio desplazamiento y ocupa justo lo
  // que deja libre lo demás: así lo que no son cajas (Gráficas, Reglas, Gestión) se ve sin
  // desplazar la barra, haya las alertas que haya. Se mide aquí porque depende de la ventana
  // y de lo que lleve la barra (los cultivos, el contador); con un mínimo de unas
  // filas. Sin barra lateral (móvil) la lista va entera: la barra ya es una pantalla que se desplaza.
  useLayoutEffect(() => {
    const raiz = nav.current;
    const cabecera = raiz?.closest<HTMLElement>(".cabecera");
    if (!raiz || !cabecera || !recortada) return;
    const medir = () => {
      const lista = raiz.querySelector<HTMLElement>("[data-recortada] [data-lista-cajas-nav]");
      const ultimo = [...raiz.querySelectorAll<HTMLElement>("[data-grupo-nav]")].filter((g) => !g.hidden).at(-1);
      if (!lista || !ultimo) return;
      if (getComputedStyle(cabecera).position !== "sticky") {
        lista.style.removeProperty("--alto-cajas-nav");
        return;
      }
      // Lo que mide todo lo que no es la lista, desde arriba hasta el final del último grupo.
      const hasta = ultimo.getBoundingClientRect().bottom - cabecera.getBoundingClientRect().top + cabecera.scrollTop;
      const libre = Math.floor(cabecera.clientHeight - (hasta - lista.clientHeight) - MARGEN_CAJAS_NAV_PX);
      const alto = `${Math.max(ALTO_MINIMO_CAJAS_NAV_PX, libre)}px`;
      if (lista.style.getPropertyValue("--alto-cajas-nav") !== alto) lista.style.setProperty("--alto-cajas-nav", alto);
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(raiz);
    observador.observe(cabecera);
    window.addEventListener("resize", medir);
    return () => {
      observador.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [recortada]);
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

  const alternarCajas = (que: keyof CajasNav, id: number, texto: string) => {
    const nuevas = alternarCajasNav(prefCajas, que, id);
    setPrefCajas(nuevas);
    guardarCajas(nuevas);
    setAnuncio(texto);
  };

  /** Un puesto arriba o abajo: entre las cajas de su zona (`hermanos`) o, sin ellas, en la barra. */
  const desplazar = (id: string, sentido: -1 | 1, hermanos?: readonly string[]) =>
    hermanos ? desplazarEntreHermanos(grupos, id, sentido, hermanos) : desplazarEnNav(grupos, id, sentido);

  const conTeclado = (e: React.KeyboardEvent, x: EntradaNav, hermanos?: readonly string[]) => {
    if (!e.altKey || !e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const nuevos = desplazar(x.id, e.key === "ArrowUp" ? -1 : 1, hermanos);
    if (!nuevos) return;
    const grupo = nuevos.find((g) => g.entradas.some((y) => y.id === x.id))!;
    if (hermanos) cambiar(nuevos, `«${x.texto}» movida entre las cajas de su grupo.`);
    else cambiar(nuevos, `«${x.texto}»: puesto ${grupo.entradas.findIndex((y) => y.id === x.id) + 1} de ${grupo.entradas.length} en «${grupo.titulo}».`);
    // El enlace se vuelve a montar en su sitio nuevo: el foco lo sigue.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.navegacion [data-entrada="${CSS.escape(x.id)}"]`)?.focus());
  };

  /** Un botón «Subir» o «Bajar» del modo «Ordenar»: un puesto, como el teclado. */
  const mover = (que: Mover, sentido: -1 | 1, hermanos?: readonly string[]) => {
    const nuevos = que.tipo === "grupo" ? desplazarGrupoEnNav(grupos, que.id, sentido) : desplazar(que.id, sentido, hermanos);
    if (!nuevos) return;
    if (que.tipo === "grupo") {
      const puesto = nuevos.findIndex((g) => g.id === que.id) + 1;
      cambiar(nuevos, `Grupo «${que.nombre}»: puesto ${puesto} de ${nuevos.length}.`);
    } else if (hermanos) {
      cambiar(nuevos, `«${que.nombre}» movida entre las cajas de su grupo.`);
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

  /**
   * La fila de una entrada. Las cajas de un bloque traen sus `hermanos` (las de su zona que se
   * ven: entre ellas se ordenan) y, con la barra recortada, su chincheta (`fijable`).
   */
  const fila = (x: EntradaNav, grupo: GrupoNav, extra: { hermanos?: readonly string[]; fijable?: boolean } = {}) => {
    const { hermanos, fijable = false } = extra;
    const e = x.insignia && oculta(x) ? { ...x, insignia: undefined } : x;
    const entradaOculta = ocultasSet.has(claveNav(e.id));
    if (entradaOculta && !editando) return null;
    const idCaja = idCajaNav(e);
    const fijada = idCaja !== null && prefCajas.fijadas.includes(idCaja);
    // Una caja de un bloque solo cambia de sitio con las de su zona; lo demás, con lo que no es de un bloque.
    const seSuelta = arrastre?.tipo === "entrada" && (hermanos ? hermanos.includes(arrastre.id) : !enBloque.has(arrastre.id));
    return (
      <li
        key={e.id}
        className={[editando && entradaOculta ? "vista-oculto" : "", fijable ? "fila-caja-nav" : ""].filter(Boolean).join(" ") || undefined}
        draggable
        data-arrastrada={arrastre?.tipo === "entrada" && arrastre.id === e.id ? "" : undefined}
        data-destino={destino === e.id ? "" : undefined}
        onDragStart={(ev) => empezar(ev, { tipo: "entrada", id: e.id })}
        onDragEnd={terminar}
        onDragOver={(ev) => seSuelta && encima(ev, e.id)}
        onDrop={(ev) => seSuelta && soltarEnEntrada(ev, grupo, e.id)}
      >
        {/* `title`: con la barra plegada solo se ve el icono (o el distintivo de la estación o el
            cultivo), y desplegada el nombre de un cultivo se corta a una línea. */}
        <Link
          href={e.distintivo?.tipo === "caja" ? hrefEstacionEn(ruta, e.href) : e.href}
          aria-current={e.id === actual ? "page" : undefined}
          data-entrada={e.id}
          title={e.insignia ? `${e.texto} (${e.insignia.etiqueta})` : e.texto}
          aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
          draggable={false}
          onKeyDown={(ev) => conTeclado(ev, e, hermanos)}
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
          <span className={e.distintivo?.tipo === "especie" ? "texto-nav texto-nav-cultivo" : "texto-nav"} data-texto-nav>
            {e.texto}
          </span>
          {e.insignia ? (
            <span className="insignia-nav" data-insignia={e.insignia.urgente ? "urgente" : "aviso"}>
              <span aria-hidden="true">{e.insignia.texto}</span>
              <span className="solo-lector">{e.insignia.etiqueta}</span>
            </span>
          ) : null}
        </Link>
        {fijable && idCaja !== null ? (
          <Boton
            type="button"
            variante="plano"
            className="fijar-nav"
            aria-pressed={fijada}
            aria-label={fijada ? `Dejar de fijar «${e.texto}» en la barra` : `Fijar «${e.texto}» en la barra`}
            title={fijada ? "Dejar de fijar" : "Fijar en la barra"}
            data-fijar-caja={idCaja}
            onClick={() => alternarCajas("fijadas", idCaja, fijada ? `«${e.texto}» ya no está fijada.` : `«${e.texto}» fijada en la barra.`)}
          >
            <IconoFijar fijada={fijada} />
          </Boton>
        ) : null}
        {editando ? <CasillaVista vista={vistaEditable!} clave={claveNav(e.id)} visible={!entradaOculta} nombre={e.texto} /> : null}
        {ordenando ? (
          <BotonesMover
            que={{ tipo: "entrada", id: e.id, nombre: e.texto }}
            arriba={desplazar(e.id, -1, hermanos) !== null}
            abajo={desplazar(e.id, 1, hermanos) !== null}
            mover={(que, sentido) => mover(que, sentido, hermanos)}
          />
        ) : null}
      </li>
    );
  };

  const personalizado = !esOrdenDeFabrica(grupos, entradas);

  return (
    <>
      {/* La casilla que despliega la barra en el móvil; su etiqueta es «Más», en la navegación
          de abajo (navegacion-inferior.tsx). */}
      <input ref={casilla} type="checkbox" id="menu-abierto" className="menu-casilla solo-lector" aria-label="Más secciones" />
      <nav
        ref={nav}
        className="navegacion"
        data-cajas={recortada ? "recortadas" : undefined}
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
              {(() => {
                // Las cajas de este grupo que se pueden enseñar, y cómo (por zona, recortadas…).
                const cajasGrupo = g.entradas.filter((x) => esCajaNav(x) && (editando || !ocultasSet.has(claveNav(x.id))));
                const bloque = cajasDeLaBarra(cajasGrupo, zonas, {
                  fijadas: prefCajas.fijadas,
                  plegadas: prefCajas.plegadas,
                  actual,
                  filtro,
                  total: totalCajas,
                  todo: editando,
                });
                let bloquePintado = false;
                return g.entradas.map((x) => {
                  if (bloque && esCajaNav(x)) {
                    if (bloquePintado) return null;
                    bloquePintado = true;
                    return (
                      <li key="cajas" className="cajas-nav" data-cajas-nav data-recortada={bloque.recortada ? "" : undefined}>
                        {bloque.recortada && !editando ? (
                          <input
                            type="search"
                            className="filtro-cajas-nav"
                            value={filtro}
                            onChange={(ev) => setFiltro(ev.target.value)}
                            placeholder="Filtrar cajas"
                            aria-label={`Filtrar las ${totalCajas} cajas por nombre`}
                            autoComplete="off"
                            maxLength={60}
                            data-filtro-cajas
                          />
                        ) : null}
                        <div className="cajas-nav-lista" data-lista-cajas-nav>
                          {bloque.grupos.map((z) => {
                            const idLista = `cajas-nav-${g.id}-${z.clave}`;
                            const hermanos = z.entradas.map((y) => y.id);
                            const lista = (
                              <ul id={idLista} aria-label={z.titulo ?? "Cajas"} hidden={z.plegado ? true : undefined}>
                                {z.entradas.map((y) => fila(y, g.id, { hermanos, fijable: bloque.recortada && !editando && !ordenando }))}
                              </ul>
                            );
                            if (z.titulo === null) return <div key={z.clave}>{lista}</div>;
                            const cuenta = z.plegado || z.entradas.length === z.total ? String(z.total) : `${z.entradas.length} de ${z.total}`;
                            return (
                              <div className="zona-nav" key={z.clave} data-zona-nav={z.clave} data-plegada={z.plegado ? "" : undefined}>
                                <Boton
                                  type="button"
                                  variante="plano"
                                  className="zona-nav-boton"
                                  data-boton-zona-nav
                                  aria-expanded={!z.plegado}
                                  aria-controls={idLista}
                                  disabled={bloque.filtrando || editando}
                                  title={z.titulo}
                                  onClick={() => alternarCajas("plegadas", z.clave, z.plegado ? `«${z.titulo}» desplegada.` : `«${z.titulo}» plegada.`)}
                                >
                                  <span className="zona-nav-flecha" aria-hidden="true" />
                                  <span className="zona-nav-nombre" data-nombre-zona-nav>{z.titulo}</span>
                                  <span className="zona-nav-cuenta" aria-hidden="true">
                                    {cuenta}
                                  </span>
                                  <span className="solo-lector">{z.total === 1 ? ", 1 caja" : `, ${z.total} cajas`}</span>
                                  {z.insignia && z.plegado ? (
                                    <span className="insignia-nav" data-insignia={z.insignia.urgente ? "urgente" : "aviso"}>
                                      <span aria-hidden="true">{z.insignia.texto}</span>
                                      <span className="solo-lector">, {z.insignia.etiqueta}</span>
                                    </span>
                                  ) : null}
                                </Boton>
                                {lista}
                              </div>
                            );
                          })}
                        </div>
                        {bloque.filtrando ? (
                          <p className="cajas-nav-nota" role="status" data-resultado-filtro>
                            {bloque.visibles === 0 ? "Ninguna caja con ese nombre." : bloque.visibles === 1 ? "1 caja" : `${bloque.visibles} cajas`}
                          </p>
                        ) : bloque.recortada && bloque.visibles === 0 ? (
                          <p className="cajas-nav-nota">Ninguna con alertas ni fijada.</p>
                        ) : null}
                      </li>
                    );
                  }
                  return fila(x, g.id);
                });
              })()}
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
