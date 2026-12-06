// Iconos de los tipos del calendario (src/lib/calendario.ts), dibujados a mano en SVG como
// los de la barra lateral (icono-nav.tsx). Son decorativos: el nombre del tipo va al lado,
// en la leyenda, o en texto para lectores de pantalla.

import type { ReactNode } from "react";
import type { TipoCalendario } from "@/lib/calendario";

const TRAZOS: Record<TipoCalendario, ReactNode> = {
  // Cambio de fase: dos pasos unidos por una flecha.
  fase: (
    <>
      <circle cx="4" cy="8" r="2" />
      <path d="M7 8h5M10 5.5L12.5 8 10 10.5" />
    </>
  ),
  // Tarea: una casilla marcada.
  tarea: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="M5 8.5l2 2 4-4.5" />
    </>
  ),
  // Cosecha: una seta.
  cosecha: (
    <>
      <path d="M2 8a6 5 0 0 1 12 0z" />
      <path d="M6.5 8v4a1.5 1.5 0 0 0 3 0V8" />
    </>
  ),
  // Mantenimiento: una llave inglesa.
  mantenimiento: <path d="M10 2.5a3.5 3.5 0 0 0-3.300 4.700L2.500 11.400V13.500h2.100l4.200-4.200A3.500 3.500 0 0 0 13.500 6l-2.200 2.200-2-2L11.500 4a3.500 3.500 0 0 0-1.500-1.500z" />,
  // Inicio y cierre de un cultivo: una bandera.
  cultivo: (
    <>
      <path d="M3.5 14V2.5" />
      <path d="M3.5 3h8l-2 3 2 3h-8" />
    </>
  ),
};

export function IconoCalendario({ tipo }: { tipo: TipoCalendario }) {
  return (
    <svg
      className="icono-calendario"
      data-icono={tipo}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRAZOS[tipo]}
    </svg>
  );
}
