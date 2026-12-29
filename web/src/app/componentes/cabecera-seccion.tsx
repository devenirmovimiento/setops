// Cabecera de una sección de la web: su título, lo que va junto a él (el estado de la
// conexión, una insignia, el refresco), sus botones y las pestañas de sus subsecciones. Se
// queda pegada arriba al desplazarse (`position: sticky`), así que las pestañas están siempre
// a mano, y con las flechas ← y → (o deslizando el dedo en una pantalla táctil) se pasa a la
// subsección de al lado (teclas-pestanas.tsx).
//
// Regla de las secciones (web/README.md, «Secciones y subsecciones»): la primera subsección
// es la del día a día; las siguientes añaden complejidad o profundidad. Las pestañas son
// enlaces normales: funcionan sin JavaScript y la página pinta la suya marcada.
//
// `nivel` y `pegada` son para enseñarla dentro de otra página (el catálogo de componentes): con
// `nivel` 2 o 3 el título es un `<h2>`/`<h3>` y las flechas no hacen nada (son de la cabecera de
// la página, la del `<h1>`); con `pegada={false}` no se queda arriba.
//
// En el móvil (hasta 40rem) ocupa como mucho dos filas: la del título, con lo que va junto a
// él y un botón «⋯» que abre las acciones (y «Editar vista») en un `popover`, y la de las
// pestañas, que se desplazan si no caben. El `popover` es HTML (`popovertarget`): se abre y se
// cierra sin JavaScript. En pantallas más anchas el «⋯» no sale y las acciones se ven en la
// fila del título, como siempre. La línea de `debajo` va justo después de la cabecera, fuera de
// ella: no se queda pegada arriba ni le suma filas.
//
// `ancho="lectura"` pide para la página el ancho de lectura en vez del de datos (estructura/
// pagina.css, «los dos anchos de página»): se dice en la cabecera y no con un `max-width` en
// la hoja de la página.
//
// Vistas (web/README.md, «Vistas»): la de la página (`nivel` 1) lleva el botón «Editar vista»
// y, en ese modo, la franja que dice qué vista se edita; las pestañas que la vista oculta no
// salen (salvo la de la página en la que se está) y, al editar, cada una lleva su casilla.

import type { ReactNode } from "react";
import { clavePestana, enlaceEditarVista } from "@/lib/vistas-claves";
import { editandoVista, estadoVista, type EstadoVista } from "@/lib/vistas-estado";
import { CasillaVista } from "./controles-vista";
import Link from "./enlace";
import { IndicioPestanas } from "./indicio-pestanas";
import { TeclasPestanas } from "./teclas-pestanas";
import { TIPO_PESTANA } from "./transiciones-vista";
import { Boton, BotonEnlace } from "./boton";

/** El id del `popover` con las acciones de la cabecera de la página (solo hay una con `nivel` 1). */
const ID_ACCIONES = "acciones-cabecera";

export interface Pestana {
  id: string;
  titulo: string;
  href: string;
  /**
   * Algo pendiente dentro (un mantenimiento vencido, avisos de la caja, un firmware nuevo): una
   * forma tras el título (▲ aviso, ✕ peligro, ● info) y la etiqueta para el lector de pantalla.
   */
  marca?: { tono: "aviso" | "peligro" | "info"; etiqueta: string };
}

const FORMA_MARCA: Record<NonNullable<Pestana["marca"]>["tono"], string> = { aviso: "▲", peligro: "✕", info: "●" };

export function CabeceraSeccion({
  titulo,
  junto,
  acciones,
  pestanas = [],
  actual,
  etiqueta,
  debajo,
  nivel = 1,
  pegada = true,
  ancho = "datos",
  className,
  ...datos
}: {
  /** El `<h1>` de la página (o el encabezado de `nivel`). */
  titulo: ReactNode;
  /** Junto al título: insignias, el estado de la conexión, el refresco automático. */
  junto?: ReactNode;
  /** A la derecha: botones (p. ej. los que abren el panel derecho). */
  acciones?: ReactNode;
  /** Las subsecciones, en orden; la primera es la del día a día. Con menos de dos no hay pestañas. */
  pestanas?: readonly Pestana[];
  /** El `id` de la pestaña de esta página. */
  actual?: string;
  /** Nombre de la navegación de pestañas para los lectores de pantalla. */
  etiqueta?: string;
  /** Una línea bajo el título (lo que se está viendo, un resumen). */
  debajo?: ReactNode;
  /** El nivel del encabezado: 1 en la página; 2 o 3 para enseñarla dentro de otra (sin las flechas). */
  nivel?: 1 | 2 | 3;
  /** Si se queda pegada arriba al desplazarse (sí, salvo en un ejemplo). */
  pegada?: boolean;
  /** El ancho de la página: el de datos (todo el ancho útil) o el de lectura (unos 70 caracteres). Solo con `nivel` 1. */
  ancho?: "datos" | "lectura";
  className?: string;
} & { [dato: `data-${string}`]: string | undefined }) {
  const estado = estadoVista();
  // La vista solo manda en la cabecera de la página, no en un ejemplo del catálogo.
  const conVista = nivel === 1 && estado.cargado;
  const editando = conVista && editandoVista(estado);
  const visibles = conVista && !editando ? pestanas.filter((p) => p.id === actual || !estado.ocultos.has(clavePestana(p.href))) : pestanas;
  // Al editar, las pestañas siguen en «Editar vista»: se puede pasar a la siguiente subsección sin salir.
  const hrefDe = (p: Pestana) => (conVista && estado.editando ? enlaceEditarVista(p.href, true) : p.href);
  const i = visibles.findIndex((p) => p.id === actual);
  const anterior = i > 0 ? visibles[i - 1] : null;
  const siguiente = i >= 0 && i < visibles.length - 1 ? visibles[i + 1] : null;
  const Titulo = `h${nivel}` as const;
  // Las flechas solo son de la cabecera de la página.
  const conTeclas = nivel === 1;
  const clases = ["cabecera-seccion", pegada ? null : "no-pegada", className].filter(Boolean).join(" ");
  const botonVista = conVista ? (
    <BotonEnlace
      href={enlaceEditarVista(estado.url, !estado.editando)}
      variante="secundario"
      tamano="pequeno"
      className="boton-editar-vista"
      data-editar-vista
    >
      {estado.editando ? "Terminar de editar" : "Editar vista"}
    </BotonEnlace>
  ) : null;
  const conAcciones = Boolean(acciones || botonVista);
  // El «⋯» del móvil, solo en la cabecera de la página (en un ejemplo, las acciones se ven siempre).
  const conMenu = conAcciones && nivel === 1;
  const cabecera = (
    <header
      className={clases}
      data-cabecera-seccion
      data-pegada={pegada ? undefined : "no"}
      data-ancho-pagina={nivel === 1 && ancho === "lectura" ? "lectura" : undefined}
      {...datos}
    >
      <div className="cabecera-seccion-fila">
        <div className="cabecera-seccion-titulo" data-cabecera-titulo>
          <Titulo>{titulo}</Titulo>
          {junto}
        </div>
        {conMenu ? (
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            className="boton-mas-cabecera"
            popoverTarget={ID_ACCIONES}
            aria-label="Más acciones"
            title="Más acciones"
            data-mas-cabecera
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <circle cx="3" cy="8" r="1.6" fill="currentColor" />
              <circle cx="8" cy="8" r="1.6" fill="currentColor" />
              <circle cx="13" cy="8" r="1.6" fill="currentColor" />
            </svg>
          </Boton>
        ) : null}
        {conAcciones ? (
          <div
            className="cabecera-seccion-acciones fila"
            id={conMenu ? ID_ACCIONES : undefined}
            popover={conMenu ? "auto" : undefined}
            data-cabecera-acciones
          >
            {acciones}
            {botonVista}
          </div>
        ) : null}
      </div>
      {conVista && estado.editando ? <FranjaEdicion estado={estado} /> : null}
      {visibles.length > 1 || (editando && pestanas.length > 1) ? (
        <nav className="pestanas" aria-label={etiqueta ?? "Subsecciones"} data-pestanas>
          <ul>
            {visibles.map((p) => {
              const clave = clavePestana(p.href);
              const visible = !estado.ocultos.has(clave);
              return (
              <li key={p.id} data-pestana={p.id} className={editando && !visible ? "vista-oculto" : undefined}>
                <Link
                  href={hrefDe(p)}
                  transitionTypes={[TIPO_PESTANA]}
                  aria-current={p.id === actual ? "page" : undefined}
                  data-pestana-anterior={p === anterior ? "" : undefined}
                  data-pestana-siguiente={p === siguiente ? "" : undefined}
                  aria-keyshortcuts={!conTeclas ? undefined : p === anterior ? "ArrowLeft" : p === siguiente ? "ArrowRight" : undefined}
                >
                  {p.titulo}
                  {p.marca ? (
                    <span className="pestana-marca" data-marca-pestana={p.marca.tono} title={p.marca.etiqueta}>
                      <span aria-hidden="true">{FORMA_MARCA[p.marca.tono]}</span>
                      <span className="solo-lector"> ({p.marca.etiqueta})</span>
                    </span>
                  ) : null}
                </Link>
                {editando ? <CasillaVista vista={estado.vista!.id} clave={clave} visible={visible} nombre={`Pestaña ${p.titulo}`} /> : null}
              </li>
              );
            })}
          </ul>
          <IndicioPestanas />
          {conTeclas ? <TeclasPestanas anterior={anterior ? hrefDe(anterior) : null} siguiente={siguiente ? hrefDe(siguiente) : null} /> : null}
        </nav>
      ) : null}
    </header>
  );
  if (!debajo) return cabecera;
  return (
    <>
      {cabecera}
      <div className="cabecera-seccion-debajo" data-cabecera-debajo>
        {debajo}
      </div>
    </>
  );
}

/**
 * La franja de «Editar vista», bajo el título: qué vista se edita y cómo salir. Con «Todo», que
 * no se edita, ofrece pasar a «Por defecto» (y seguir editando) o crear una vista nueva.
 */
function FranjaEdicion({ estado }: { estado: EstadoVista }) {
  const vista = estado.vista!;
  const aqui = enlaceEditarVista(estado.url, true);
  const terminar = enlaceEditarVista(estado.url, false);
  if (!estado.editable) {
    return (
      <div className="franja-vista" role="note" data-franja-vista="todo">
        <p>
          La vista <strong>«{vista.nombre}»</strong> enseña siempre todo y no se edita.
        </p>
        <p className="fila hueco-2">
          {/* Cambiar de vista es un GET con cookie: una carga completa, para que la barra también cambie. */}
          <BotonEnlace nativo tamano="pequeno" href={`/vistas/usar?id=defecto&volver=${encodeURIComponent(aqui)}`} data-editar-defecto>
            Editar «Por defecto»
          </BotonEnlace>
          <BotonEnlace
            variante="secundario"
            tamano="pequeno"
            href={`/sistema/vistas?desde=${vista.id}&volver=${encodeURIComponent(estado.url)}#crear`}
          >
            Crear una vista nueva
          </BotonEnlace>
          <BotonEnlace variante="secundario" tamano="pequeno" href={terminar}>
            Terminar
          </BotonEnlace>
        </p>
      </div>
    );
  }
  return (
    <div className="franja-vista" role="note" data-franja-vista="editable">
      <p>
        Editando la vista <strong>«{vista.nombre}»</strong>: marca lo que quieres ver en cada sección, en las pestañas y
        en la barra. Lo oculto sale rayado y solo se ve mientras editas.
      </p>
      <p className="fila hueco-2">
        <BotonEnlace tamano="pequeno" href={terminar}>
          Terminar
        </BotonEnlace>
        <BotonEnlace variante="secundario" tamano="pequeno" href="/sistema/vistas">
          Gestionar vistas
        </BotonEnlace>
      </p>
    </div>
  );
}
