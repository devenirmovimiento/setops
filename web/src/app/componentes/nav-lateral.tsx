// Lista lateral para pasar de una subpágina a otra de la misma cosa (las del panel de una
// estación): columna a la izquierda en pantallas anchas y fila que se desplaza en horizontal
// en el móvil (`.nav-lateral` en globals.css). Bajo la subpágina abierta van sus secciones,
// como anclas. La página sabe cuál es la actual: no necesita JavaScript.

import Link from "./enlace";

export interface PaginaLateral {
  id: string;
  titulo: string;
  href: string;
  actual: boolean;
  /** Secciones de la subpágina abierta (`#id`); vacía en las demás. */
  secciones: { id: string; titulo: string }[];
}

export function NavLateral({ etiqueta, paginas }: { etiqueta: string; paginas: PaginaLateral[] }) {
  return (
    <nav className="nav-lateral" aria-label={etiqueta} data-nav-lateral>
      <ul>
        {paginas.map((p) => (
          <li key={p.id} data-pagina={p.id}>
            <Link href={p.href} aria-current={p.actual ? "page" : undefined}>
              {p.titulo}
            </Link>
            {p.secciones.length > 0 ? (
              <ul className="nav-lateral-secciones" data-indice>
                {p.secciones.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.titulo}</a>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </nav>
  );
}
