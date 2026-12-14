// Markdown en línea de los textos del CHANGELOG (/referencia/novedades): `código`, **negrita** y
// [enlaces](…) a direcciones de fuera; un enlace relativo (a un archivo del repositorio) se
// queda en su texto. Lo demás, tal cual: sin HTML crudo.

import type { ReactNode } from "react";
import { conRutaBase } from "@/lib/ruta-base";

/** Markdown en línea del CHANGELOG: `código`, **negrita** y [enlaces](…); lo demás, tal cual. */
export function partesEnLinea(texto: string): ReactNode[] {
  const partes: ReactNode[] = [];
  const patron = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let desde = 0;
  for (const m of texto.matchAll(patron)) {
    if (m.index > desde) partes.push(texto.slice(desde, m.index));
    if (m[1] !== undefined) partes.push(<code key={m.index}>{m[1]}</code>);
    else if (m[2] !== undefined) partes.push(<strong key={m.index}>{m[2]}</strong>);
    else if (/^https?:\/\//.test(m[4])) {
      partes.push(
        <a key={m.index} href={conRutaBase(m[4])} rel="noreferrer">
          {m[3]}
        </a>,
      );
    } else partes.push(m[3]);
    desde = m.index + m[0].length;
  }
  if (desde < texto.length) partes.push(texto.slice(desde));
  return partes;
}


export function EnLinea({ texto }: { texto: string }) {
  return <>{partesEnLinea(texto)}</>;
}
