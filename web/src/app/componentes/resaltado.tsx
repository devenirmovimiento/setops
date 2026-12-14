import type { ComponentProps } from "react";
import { trozos } from "@/lib/busqueda-formato";
import Link from "./enlace";
import { conRutaBase } from "@/lib/ruta-base";

/**
 * El enlace de un resultado de la búsqueda. Si lleva a un ancla (`/tareas#tarea-3`) es un
 * `<a>` normal: con la navegación interna de Next el navegador no marca el destino
 * (`:target`), y aquí interesa que se vea a qué fila se ha llegado.
 */
export function EnlaceResultado({ href, children, ...resto }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  return href.includes("#") ? (
    <a href={conRutaBase(href)} {...resto}>
      {children}
    </a>
  ) : (
    <Link href={href} {...resto}>
      {children}
    </Link>
  );
}

/** Abre un resultado desde el teclado, igual que su enlace: carga normal si lleva a un ancla. */
export function vaConCargaNormal(href: string): boolean {
  return href.includes("#");
}

/** Un texto con lo buscado resaltado (`<mark>`), sin mirar acentos ni mayúsculas. */
export function Resaltado({ texto, terminos }: { texto: string; terminos: readonly string[] }) {
  return (
    <>
      {trozos(texto, terminos).map((t, i) =>
        t.marca ? (
          <mark key={i} className="resaltado">
            {t.texto}
          </mark>
        ) : (
          t.texto
        ),
      )}
    </>
  );
}
