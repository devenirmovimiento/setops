// Cabecera de una sección de la web: su título, lo que va junto a él (el estado de la
// conexión, una insignia, el refresco), sus botones y las pestañas de sus subsecciones. Se
// queda pegada arriba al desplazarse (`position: sticky`), así que las pestañas están siempre
// a mano, y con las flechas ← y → se pasa a la subsección de al lado (teclas-pestanas.tsx).
//
// Regla de las secciones (web/README.md, «Secciones y subsecciones»): la primera subsección
// es la del día a día; las siguientes añaden complejidad o profundidad. Las pestañas son
// enlaces normales: funcionan sin JavaScript y la página pinta la suya marcada.
//
// Las migas van fuera, encima: no hace falta que se queden pegadas.
//
// `nivel` y `pegada` son para enseñarla dentro de otra página (el catálogo de componentes): con
// `nivel` 2 o 3 el título es un `<h2>`/`<h3>` y las flechas no hacen nada (son de la cabecera de
// la página, la del `<h1>`); con `pegada={false}` no se queda arriba.

import type { ReactNode } from "react";
import Link from "./enlace";
import { TeclasPestanas } from "./teclas-pestanas";

export interface Pestana {
  id: string;
  titulo: string;
  href: string;
}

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
  className?: string;
} & { [dato: `data-${string}`]: string | undefined }) {
  const i = pestanas.findIndex((p) => p.id === actual);
  const anterior = i > 0 ? pestanas[i - 1] : null;
  const siguiente = i >= 0 && i < pestanas.length - 1 ? pestanas[i + 1] : null;
  const Titulo = `h${nivel}` as const;
  // Las flechas solo son de la cabecera de la página.
  const conTeclas = nivel === 1;
  const clases = ["cabecera-seccion", pegada ? null : "no-pegada", className].filter(Boolean).join(" ");
  return (
    <header className={clases} data-cabecera-seccion {...datos}>
      <div className="cabecera-seccion-fila">
        <div className="cabecera-seccion-titulo">
          <Titulo>{titulo}</Titulo>
          {junto}
        </div>
        {acciones ? <div className="cabecera-seccion-acciones">{acciones}</div> : null}
      </div>
      {debajo ? <div className="cabecera-seccion-debajo">{debajo}</div> : null}
      {pestanas.length > 1 ? (
        <nav className="pestanas" aria-label={etiqueta ?? "Subsecciones"} data-pestanas>
          <ul>
            {pestanas.map((p) => (
              <li key={p.id} data-pestana={p.id}>
                <Link
                  href={p.href}
                  aria-current={p.id === actual ? "page" : undefined}
                  data-pestana-anterior={p === anterior ? "" : undefined}
                  data-pestana-siguiente={p === siguiente ? "" : undefined}
                  aria-keyshortcuts={!conTeclas ? undefined : p === anterior ? "ArrowLeft" : p === siguiente ? "ArrowRight" : undefined}
                >
                  {p.titulo}
                </Link>
              </li>
            ))}
          </ul>
          {conTeclas ? <TeclasPestanas anterior={anterior?.href ?? null} siguiente={siguiente?.href ?? null} /> : null}
        </nav>
      ) : null}
    </header>
  );
}
