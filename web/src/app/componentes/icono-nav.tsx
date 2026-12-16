// Iconos de la barra lateral: uno por entrada (src/lib/navegacion.ts) y los tres del tema de su
// pie, dibujados a mano en SVG para no depender de una librería. Toman el color del texto
// (`currentColor`) y son decorativos: el nombre de la entrada está al lado, o en su `title` con
// la barra plegada; el del tema, en el `aria-label` de su botón.

import type { ReactNode } from "react";

const TRAZOS: Record<string, ReactNode> = {
  // Panel: cuatro bloques.
  panel: (
    <>
      <rect x="3" y="3" width="6" height="8" rx="1" />
      <rect x="11" y="3" width="6" height="5" rx="1" />
      <rect x="3" y="13" width="6" height="4" rx="1" />
      <rect x="11" y="10" width="6" height="7" rx="1" />
    </>
  ),
  // Buscar (la paleta, paleta.tsx): una lupa.
  buscar: (
    <>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.5 12.5L17 17" />
    </>
  ),
  // Actividad: un pulso, lo que va pasando.
  actividad: <path d="M2.5 10h3.5l2-5 4 10 2-5h3.5" />,
  // Tareas: una lista con sus casillas marcadas.
  tareas: (
    <>
      <path d="M3 5l1.5 1.5L7 4M3 11l1.5 1.5L7 10M10 5.5h7M10 11.5h7M3.5 16.5h0M10 16.5h7" />
    </>
  ),
  // Calendario: una hoja de calendario con sus anillas.
  calendario: (
    <>
      <rect x="3" y="4.5" width="14" height="12.5" rx="1.5" />
      <path d="M3 8.5h14M7 2.5v4M13 2.5v4M6.5 12h1M9.5 12h1M12.5 12h1" />
    </>
  ),
  // Cultivos: una seta.
  cultivos: (
    <>
      <path d="M3 10a7 6 0 0 1 14 0z" />
      <path d="M8 10v5a2 2 0 0 0 4 0v-5" />
    </>
  ),
  // Rendimiento: una curva que sube y se aplana, como una cosecha acumulada.
  rendimiento: (
    <>
      <path d="M3 3v14h14" />
      <path d="M5 15c2-1 3-6 5-7s3 1 4-3 2-2 2-2" />
    </>
  ),
  // Todas las estaciones: dos cajas apiladas.
  todas: (
    <>
      <rect x="3" y="3" width="14" height="6" rx="1" />
      <rect x="3" y="11" width="14" height="6" rx="1" />
      <path d="M6 6h2M6 14h2" />
    </>
  ),
  // Gráficas: unos ejes con una línea.
  graficas: (
    <>
      <path d="M3 3v14h14" />
      <path d="M5.5 13l3.500-4 3 2.500L16.500 6" />
    </>
  ),
  // Una estación: una caja con su tapa.
  estacion: (
    <>
      <path d="M3 7l7-4 7 4v7l-7 4-7-4z" />
      <path d="M3 7l7 4 7-4M10 11v7" />
    </>
  ),
  // Mantenimiento de una estación: una llave inglesa.
  mantenimiento: <path d="M12.5 3a4.5 4.5 0 0 0-4.200 6.100L3 14.400V17h2.600l5.300-5.300A4.5 4.5 0 0 0 17 7.5l-2.800 2.800-2.5-2.5L14.5 5a4.5 4.5 0 0 0-2-2z" />,
  // Inventario: un estante con dos cajas.
  inventario: (
    <>
      <path d="M2.5 17h15" />
      <rect x="4" y="9" width="5" height="8" rx="1" />
      <rect x="11" y="5" width="5" height="12" rx="1" />
      <path d="M5.5 12h2M12.5 9h2" />
    </>
  ),
  // Reglas: un rayo (cuando pasa algo, se dispara).
  reglas: <path d="M11 2.5L4.5 11h5l-1 6.5L15.5 9h-5z" />,
  // Informes: unas barras.
  informes: (
    <>
      <path d="M3 17h14" />
      <path d="M5.5 17v-6M10 17V5M14.5 17v-9" />
    </>
  ),
  // Sistema: unos ajustes (tres mandos).
  sistema: (
    <>
      <path d="M3 6h7M14 6h3M3 14h3M10 14h7" />
      <circle cx="12" cy="6" r="2" />
      <circle cx="8" cy="14" r="2" />
    </>
  ),
  // Referencia: un libro abierto (lo que se consulta).
  referencia: (
    <>
      <path d="M10 5.5C8.5 4.3 6 3.8 3 4v11.5c3-.2 5.5.3 7 1.5 1.5-1.2 4-1.7 7-1.5V4c-3-.2-5.5.3-7 1.5z" />
      <path d="M10 5.5V17" />
    </>
  ),
  // Los tres del conmutador de tema (conmutador-tema.tsx), al pie de la barra.
  // Tema claro: un sol.
  "tema-claro": (
    <>
      <circle cx="10" cy="10" r="3.5" />
      <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" />
    </>
  ),
  // Tema oscuro: una luna.
  "tema-oscuro": <path d="M10 2.5a5.5 5.5 0 0 0 7.5 7.5A7.5 7.5 0 1 1 10 2.5z" />,
  // Tema del sistema: una pantalla.
  "tema-auto": (
    <>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
      <path d="M7 17h6M10 13.5V17" />
    </>
  ),
};

/** Las claves de todos los iconos, en su orden (el catálogo los enseña todos). */
export const ICONOS_NAV = Object.keys(TRAZOS);

/** La clave del icono de una entrada: su `id`, sin el número de la estación. */
export function iconoDe(idEntrada: string): keyof typeof TRAZOS {
  const clave = idEntrada.replace(/-\d+$/, "");
  return clave in TRAZOS ? clave : "estacion";
}

export function IconoNav({ entrada }: { entrada: string }) {
  return (
    <svg
      className="icono-nav"
      data-icono={iconoDe(entrada)}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRAZOS[iconoDe(entrada)]}
    </svg>
  );
}
