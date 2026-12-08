// Tabla de datos compartida: ordenar por columna, filtrar por texto o por el valor de una
// columna y paginar. El estado va en parámetros de la URL (src/lib/tabla.ts) y lo resuelve
// el servidor: las cabeceras y la paginación son enlaces y el filtro un formulario GET, así
// que funciona sin JavaScript y el enlace se puede compartir. Con JavaScript, Next navega
// sin recargar la página entera ni mover el desplazamiento.
//
// Dos formas de usarla:
// - `TablaDatos`: se le dan todas las filas y los parámetros de la página, y ella filtra,
//   ordena y pagina en memoria. Para las listas que caben enteras.
// - `Tabla`: se le da la página ya resuelta (p. ej. por una consulta SQL con LIMIT). Sin
//   `url`, es una tabla quieta: mismas columnas y mismo aspecto, sin controles.
//
// Sin hooks ni "use client". Sus clases están en src/app/estilos/componentes/tablas.css y
// se enseña en /sistema/componentes.

import Form from "next/form";
import type { ReactNode } from "react";
import {
  aplicarTabla,
  clavesTabla,
  conCambio,
  enlaceTabla,
  hayFiltro,
  leerEstadoTabla,
  sentidoAlPulsar,
  TAMANOS,
  type ColumnaDatos,
  type EstadoTabla,
  type OpcionesTabla,
  type PaginaTabla,
  type ParametrosPagina,
} from "@/lib/tabla";
import { Vacio } from "./compartidos";
import Link from "./enlace";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";

/** Atributos `data-*` que se pasan tal cual al elemento (los usan los tests y el e2e). */
type AtributosData = { [k: `data-${string}`]: string | number | boolean | undefined };

/** Una columna: lo que necesita el estado (`ColumnaDatos`) y cómo se pinta. */
export interface ColumnaTabla<F> extends ColumnaDatos<F> {
  titulo: string;
  celda: (fila: F) => ReactNode;
  /** La celda es la cabecera de su fila (`<th scope="row">`): lo que la nombra. */
  cabeceraDeFila?: boolean;
  /** Cifras: alineadas a la derecha. */
  numerica?: boolean;
  /** En pantallas estrechas, con las filas en ficha, la celda no lleva delante su título. */
  sinEtiqueta?: boolean;
}

/** Dónde está la tabla, para sus enlaces: la ruta y los parámetros de la página. */
export interface UrlTabla {
  ruta: string;
  parametros: ParametrosPagina;
  /** `id` del elemento al que vuelven los enlaces sin JavaScript (sin `#`). */
  ancla?: string;
}

interface PropiedadesComunes<F> {
  /** Qué lista es: el `<caption>` (para lectores de pantalla) y el nombre de sus regiones. */
  titulo: string;
  columnas: readonly ColumnaTabla<F>[];
  clave: (fila: F) => string | number;
  /** Lo que se hace con cada fila: la última columna, «Acciones». */
  acciones?: (fila: F) => ReactNode;
  /** Clase y `data-*` de cada fila. */
  fila?: (fila: F) => ({ className?: string } & AtributosData) | undefined;
  /** Lo que se dice si no hay ninguna fila (sin filtros puestos). */
  vacio?: ReactNode;
  /** Filtro de texto. Un texto: la etiqueta del campo (por defecto, «Buscar»). */
  buscar?: boolean | string;
  /**
   * En pantallas estrechas: cada fila en una ficha (`fichas`, por defecto) o la tabla
   * desplazándose en horizontal con la primera columna fija (`desplaza`).
   */
  estrecho?: "fichas" | "desplaza";
  opciones?: OpcionesTabla;
  className?: string;
}

const NOMBRE_SENTIDO = { asc: "ascendente", desc: "descendente" } as const;

/** La tabla con su página ya resuelta. Sin `url` y `estado`, sin controles. */
export function Tabla<F>({
  titulo,
  columnas,
  clave,
  acciones,
  fila: atributosFila,
  vacio = "No hay nada todavía.",
  buscar = false,
  estrecho = "fichas",
  opciones = {},
  className,
  pagina,
  estado,
  url,
  ...data
}: PropiedadesComunes<F> & {
  pagina: PaginaTabla<F>;
  estado?: EstadoTabla;
  url?: UrlTabla;
} & AtributosData) {
  const viva = estado && url ? { estado, url } : null;
  const fichas = estrecho === "fichas";
  const enlace = (cambio: Partial<EstadoTabla>) =>
    viva ? enlaceTabla(viva.url.ruta, viva.url.parametros, conCambio(viva.estado, cambio), columnas, opciones, viva.url.ancla) : "";
  const filtrada = viva ? hayFiltro(viva.estado) : false;
  const conFiltros = viva !== null && (buscar !== false || columnas.some((c) => c.filtro));
  const tamanos = opciones.tamanos ?? TAMANOS;
  const desde = pagina.porPagina > 0 ? (pagina.pagina - 1) * pagina.porPagina : 0;
  // Con las filas en ficha la tabla deja de pintarse como tabla: los roles la mantienen
  // siendo una para los lectores de pantalla.
  const rol = <R extends string>(r: R): R | undefined => (fichas ? r : undefined);

  return (
    <div className={`tabla-datos tabla-${estrecho}${className ? ` ${className}` : ""}`} data-estrecho={estrecho} {...data}>
      {conFiltros && viva && (pagina.sinFiltrar > 0 || filtrada) ? (
        <FiltrosTabla
          titulo={titulo}
          columnas={columnas}
          estado={viva.estado}
          url={viva.url}
          opciones={opciones}
          buscar={buscar}
          quitar={filtrada ? enlace({ texto: "", filtros: {} }) : null}
        />
      ) : null}

      {pagina.filas.length === 0 ? (
        filtrada ? (
          <Vacio motivo="filtro" data-tabla-vacia="filtro">
            Nada coincide con el filtro. <Link href={enlace({ texto: "", filtros: {} })} scroll={false}>Quitar el filtro</Link>
          </Vacio>
        ) : (
          <Vacio data-tabla-vacia="sin-datos">{vacio}</Vacio>
        )
      ) : (
        <div className="tabla-caja" tabIndex={0} role="region" aria-label={titulo}>
          <table role={rol("table")}>
            <caption className="solo-lector">{titulo}</caption>
            <thead role={rol("rowgroup")}>
              <tr role={rol("row")}>
                {columnas.map((c) => {
                  const ordenable = viva !== null && c.orden !== undefined;
                  const manda = viva?.estado.orden?.columna === c.id ? viva.estado.orden.sentido : null;
                  const siguiente = viva ? sentidoAlPulsar(viva.estado, c) : "asc";
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      role={rol("columnheader")}
                      className={[c.numerica ? "numerica" : "", ordenable ? "ordenable" : ""].filter(Boolean).join(" ") || undefined}
                      aria-sort={manda ? (manda === "asc" ? "ascending" : "descending") : undefined}
                      data-columna={c.id}
                    >
                      {ordenable ? (
                        <Link
                          href={enlace({ orden: { columna: c.id, sentido: siguiente } })}
                          scroll={false}
                          className="orden-columna"
                          title={`Ordenar por ${c.titulo.toLowerCase()}, ${NOMBRE_SENTIDO[siguiente]}`}
                        >
                          {c.titulo}
                          <span className="flecha" aria-hidden="true">
                            {manda === "asc" ? "▲" : manda === "desc" ? "▼" : "↕"}
                          </span>
                        </Link>
                      ) : (
                        c.titulo
                      )}
                    </th>
                  );
                })}
                {acciones ? (
                  <th scope="col" role={rol("columnheader")} className="columna-acciones" data-columna="acciones">
                    Acciones
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody role={rol("rowgroup")}>
              {pagina.filas.map((f) => {
                const { className: claseFila, ...dataFila } = atributosFila?.(f) ?? {};
                return (
                  <tr key={clave(f)} role={rol("row")} className={claseFila} {...dataFila}>
                    {columnas.map((c) =>
                      c.cabeceraDeFila ? (
                        <th key={c.id} scope="row" role={rol("rowheader")}>
                          {c.celda(f)}
                        </th>
                      ) : (
                        <td
                          key={c.id}
                          role={rol("cell")}
                          className={c.numerica ? "numerica" : undefined}
                          data-titulo={c.sinEtiqueta ? undefined : c.titulo}
                        >
                          {c.celda(f)}
                        </td>
                      ),
                    )}
                    {acciones ? (
                      <td role={rol("cell")} className="columna-acciones">
                        <div className="acciones-de-fila">{acciones(f)}</div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viva && pagina.porPagina > 0 && pagina.total > 0 ? (
        <nav className="tabla-pie" aria-label={`Páginas de ${titulo.toLowerCase()}`}>
          <p className="meta" data-tabla-cuenta>
            {`Del ${desde + 1} al ${desde + pagina.filas.length} de ${pagina.total}`}
            {pagina.total !== pagina.sinFiltrar ? ` (filtrado de ${pagina.sinFiltrar})` : ""}
          </p>
          {pagina.paginas > 1 ? (
            <p className="tabla-paginas fila fila-continua hueco-4">
              {pagina.pagina > 1 ? (
                <Link href={enlace({ pagina: pagina.pagina - 1 })} rel="prev" scroll={false}>
                  ← Anterior
                </Link>
              ) : (
                <span className="inactivo">← Anterior</span>
              )}
              <span className="meta" aria-current="page">
                {`Página ${pagina.pagina} de ${pagina.paginas}`}
              </span>
              {pagina.pagina < pagina.paginas ? (
                <Link href={enlace({ pagina: pagina.pagina + 1 })} rel="next" scroll={false}>
                  Siguiente →
                </Link>
              ) : (
                <span className="inactivo">Siguiente →</span>
              )}
            </p>
          ) : null}
          {pagina.total > Math.min(...tamanos) ? (
            <p className="tabla-tamanos fila fila-continua hueco-4">
              Por página:{" "}
              {tamanos.map((n) =>
                n === pagina.porPagina ? (
                  <strong key={n} aria-current="true">
                    {n}
                  </strong>
                ) : (
                  <Link key={n} href={enlace({ porPagina: n })} scroll={false} aria-label={`${n} por página`}>
                    {n}
                  </Link>
                ),
              )}
            </p>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

/**
 * El formulario GET del filtro. Lleva en campos ocultos los demás parámetros de la página
 * (también el orden y el tamaño de la tabla) y no la página: filtrar vuelve a la primera.
 */
function FiltrosTabla<F>({
  titulo,
  columnas,
  estado,
  url,
  opciones,
  buscar,
  quitar,
}: {
  titulo: string;
  columnas: readonly ColumnaTabla<F>[];
  estado: EstadoTabla;
  url: UrlTabla;
  opciones: OpcionesTabla;
  buscar: boolean | string;
  quitar: string | null;
}) {
  const claves = clavesTabla(opciones.prefijo);
  const propias = new Set([claves.buscar, claves.pagina, ...columnas.filter((c) => c.filtro).map((c) => claves.filtro(c.id))]);
  const ocultos = Object.entries(url.parametros).flatMap(([clave, valor]) =>
    propias.has(clave) || valor === undefined ? [] : (typeof valor === "string" ? [valor] : valor).filter((v) => v !== "").map((v) => [clave, v] as const),
  );
  const id = (campo: string) => `tabla-${opciones.prefijo ? `${opciones.prefijo}-` : ""}${campo}`;
  return (
    <Form
      action={`${url.ruta}${url.ancla ? `#${url.ancla}` : ""}`}
      scroll={false}
      className="tabla-filtros"
      role="search"
      aria-label={`Filtrar ${titulo.toLowerCase()}`}
    >
      {ocultos.map(([clave, valor], i) => (
        <input key={`${clave}-${i}`} type="hidden" name={clave} value={valor} />
      ))}
      {buscar !== false ? (
        <Campo etiqueta={typeof buscar === "string" ? buscar : "Buscar"}>
          <input id={id("buscar")} type="search" name={claves.buscar} defaultValue={estado.texto} maxLength={100} />
        </Campo>
      ) : null}
      {columnas.map((c) =>
        c.filtro ? (
          <Campo etiqueta={c.titulo} key={c.id}>
            <select id={id(`filtro-${c.id}`)} name={claves.filtro(c.id)} defaultValue={estado.filtros[c.id] ?? ""}>
              <option value="">{c.filtro.todos ?? "Todos"}</option>
              {c.filtro.opciones.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.texto}
                </option>
              ))}
            </select>
          </Campo>
        ) : null,
      )}
      <Boton type="submit" variante="secundario" tamano="pequeno">
        Filtrar
      </Boton>
      {quitar ? (
        <Link href={quitar} scroll={false} data-quitar-filtro>
          Quitar el filtro
        </Link>
      ) : null}
    </Form>
  );
}

/**
 * La tabla de una lista que cabe entera en memoria: lee su estado de los parámetros de la
 * página y filtra, ordena y pagina aquí. Sin `url`, pinta todas las filas, sin controles.
 */
export function TablaDatos<F>({
  filas,
  url,
  ...resto
}: PropiedadesComunes<F> & { filas: readonly F[]; url?: UrlTabla } & AtributosData) {
  const opciones = resto.opciones ?? {};
  if (!url) {
    const pagina: PaginaTabla<F> = { filas: [...filas], total: filas.length, sinFiltrar: filas.length, pagina: 1, paginas: 1, porPagina: 0 };
    return <Tabla {...resto} pagina={pagina} />;
  }
  const estado = leerEstadoTabla(url.parametros, resto.columnas, opciones);
  return <Tabla {...resto} pagina={aplicarTabla(filas, resto.columnas, estado)} estado={estado} url={url} />;
}
