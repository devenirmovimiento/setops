// `Tarjeta`: la caja de papel con borde y radio de la web, la única. Con `titulo`, una
// cabecera con el título (`h2` a `h4`), lo que va `junto` a él (una insignia) y sus
// `acciones` a la derecha; con `pie`, una fila al pie (enlaces a un lado, la hora al otro).
//
// Variante enlace: con `href`, el título es un enlace que cubre la tarjeta entera, y lo que
// haya dentro que se pulse (otros enlaces, botones) sigue por encima. Con `enlace="cabecera"`,
// el enlace cubre solo la cabecera: para una tarjeta con mucho que tocar dentro. `variante`:
// `caducada` (último estado conocido de algo que ya no responde: hundida y con borde
// discontinuo), `destacada` (lo que está en curso: borde del acento), `aviso` (algo que
// pide atención, como un mantenimiento vencido: borde del aviso, y el porqué en el texto) y
// `peligro` (algo grave, como una caja con una alerta grave: borde del peligro). El color
// nunca va solo: la forma y el texto de dentro dicen lo mismo.
//
// Sin hooks: sirve en el servidor y en el navegador. Estilos en
// `estilos/componentes/tarjetas.css`; se enseña en el catálogo (/referencia/componentes/tarjetas).

import type { ReactNode } from "react";
import Link from "./enlace";
import { clases, type AtributosData } from "./tono";

export type VarianteTarjeta = "normal" | "caducada" | "destacada" | "aviso" | "peligro";

type Elemento = "div" | "li" | "article" | "section";

/**
 * La cabecera de una tarjeta sola: el título con lo que va junto y sus acciones, para un bloque
 * que no es una caja (el cultivo dentro de una caja del panel, la cabecera de un informe).
 */
export function CabeceraTarjeta({
  titulo,
  nivel = 2,
  href,
  junto,
  acciones,
  idTitulo,
}: {
  titulo: ReactNode;
  nivel?: 1 | 2 | 3 | 4;
  href?: string;
  junto?: ReactNode;
  acciones?: ReactNode;
  idTitulo?: string;
}) {
  const Titulo = `h${nivel}` as const;
  return (
    <div className="tarjeta-cabecera fila">
      <Titulo id={idTitulo}>{href ? <Link href={href}>{titulo}</Link> : titulo}</Titulo>
      {junto}
      {acciones !== undefined ? <div className="tarjeta-acciones">{acciones}</div> : null}
    </div>
  );
}

export function Tarjeta({
  como = "div",
  titulo,
  nivel = 2,
  href,
  enlace = "tarjeta",
  junto,
  acciones,
  pie,
  variante = "normal",
  id,
  idTitulo,
  "aria-labelledby": nombradoPor,
  className,
  children,
  ...data
}: {
  como?: Elemento;
  titulo?: ReactNode;
  nivel?: 1 | 2 | 3 | 4;
  /** La tarjeta entera lleva aquí (variante enlace). Necesita `titulo`: es el enlace. */
  href?: string;
  /** Con `href`, lo que cubre el enlace: la tarjeta entera o solo su cabecera. */
  enlace?: "tarjeta" | "cabecera";
  /** Junto al título: una insignia de estado. */
  junto?: ReactNode;
  /** A la derecha del título: botones o enlaces. */
  acciones?: ReactNode;
  /** Una fila al pie. */
  pie?: ReactNode;
  variante?: VarianteTarjeta;
  id?: string;
  /** `id` del título (para un `aria-labelledby`). */
  idTitulo?: string;
  /** Lo que la nombra (una `section` con su propio título). */
  "aria-labelledby"?: string;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  const Raiz = como;
  return (
    <Raiz
      id={id}
      aria-labelledby={nombradoPor}
      className={clases("tarjeta", href && titulo !== undefined && (enlace === "cabecera" ? "tarjeta-enlace-cabecera" : "tarjeta-enlace"), variante !== "normal" && `tarjeta-${variante}`, className)}
      {...data}
    >
      {titulo !== undefined ? (
        <CabeceraTarjeta titulo={titulo} nivel={nivel} href={href} junto={junto} acciones={acciones} idTitulo={idTitulo} />
      ) : null}
      {children}
      {pie !== undefined ? <div className="tarjeta-pie">{pie}</div> : null}
    </Raiz>
  );
}
