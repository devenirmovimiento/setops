"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SECCIONES, seccionActiva } from "@/lib/navegacion";

/** Navegación de la cabecera, con la sección de la página actual marcada (`aria-current`). */
export function Navegacion() {
  const actual = seccionActiva(usePathname());
  return (
    <nav className="navegacion" aria-label="Secciones">
      {SECCIONES.map((s) => (
        <Link key={s.id} href={s.href} aria-current={s.id === actual ? "page" : undefined}>
          {s.texto}
        </Link>
      ))}
    </nav>
  );
}
