/// <reference types="mdx" />
// Los `import … from "./algo.mdx"` (TypeScript 6 ya no carga solos los @types).
// Cómo se pinta el contenido en MDX de la web (hoy, la guía de construcción de
// src/app/referencia/construir/guia.mdx). Next.js lo pide en este sitio y con este nombre
// (@next/mdx, App Router). Lo propio de una página concreta se le pasa a su MDX con `components`.

import type { MDXComponents } from "mdx/types";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { conRutaBase } from "@/lib/ruta-base";

/** El texto de unos hijos de React, para sacar de un título su ancla. */
function texto(nodo: ReactNode): string {
  if (typeof nodo === "string" || typeof nodo === "number") return String(nodo);
  if (Array.isArray(nodo)) return nodo.map(texto).join("");
  if (nodo && typeof nodo === "object" && "props" in nodo) return texto((nodo.props as { children?: ReactNode }).children);
  return "";
}

/** «3. Perforar la caja» → «perforar-la-caja»: sin número delante, sin acentos y con guiones. */
export function anclaDeTitulo(titulo: string): string {
  return titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^\s*\d+\.\s*/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const COMPONENTES: MDXComponents = {
  // Cada título lleva su ancla, para enlazar a un paso (`/referencia/construir#perforar-la-caja`).
  h2: ({ children }) => <h2 id={anclaDeTitulo(texto(children))}>{children}</h2>,
  h3: ({ children }) => <h3 id={anclaDeTitulo(texto(children))}>{children}</h3>,
  // Los enlaces de dentro de la web, con el `Link` de la web; los de fuera, tal cual.
  a: ({ href = "", children }) =>
    href.startsWith("/") ? (
      <Link href={href}>{children}</Link>
    ) : href.startsWith("#") ? (
      <a href={conRutaBase(href)}>{children}</a>
    ) : (
      <a href={conRutaBase(href)} rel="noopener noreferrer">
        {children}
      </a>
    ),
  // Las tablas, con el marco de las tablas de cableado: se desplazan solas si no caben, y con
  // foco de teclado para poder desplazarlas sin ratón. Un grupo y no una región: con varias en la
  // página, serían varias regiones con el mismo nombre.
  table: ({ children }) => (
    <div className="conexiones" tabIndex={0} role="group" aria-label="Tabla">
      <table>{children}</table>
    </div>
  ),
};

export function useMDXComponents(propios: MDXComponents = {}): MDXComponents {
  return { ...COMPONENTES, ...propios };
}
