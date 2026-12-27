// Capturas reales de la web para la portada de promoción (src/app/componentes/promocion.tsx).
// Las genera `npm run capturas-portada` (scripts/capturas-portada.ts) desde el modo demo, en
// claro y en oscuro, y se guardan en el repositorio en `public/portada/<id>-<tema>.webp`: se
// regeneran con cada versión que cambie el aspecto. Esta lista es la única fuente: el script
// captura lo que dice y la portada pinta lo que dice (tests/capturas-portada.test.ts comprueba que
// están todas y lo que pesan).

export type TemaCaptura = "claro" | "oscuro";
export const TEMAS_CAPTURA: readonly TemaCaptura[] = ["claro", "oscuro"];

/** Carpeta de las capturas dentro de `public/` (y su ruta en la web). */
export const CARPETA_PORTADA = "portada";

/** Calidad WebP de las capturas (0 a 1): texto legible y poco peso. */
export const CALIDAD_CAPTURA = 0.8;

/** Lo que más puede pesar una captura y todas juntas, en bytes (tests/capturas-portada.test.ts). */
export const PESO_MAXIMO_CAPTURA = 120 * 1024;
export const PESO_MAXIMO_CAPTURAS = 600 * 1024;

export interface CapturaPortada {
  id: string;
  /** La página que se captura, con los id de la demo. */
  ruta: (ids: { estacion: number; cultivo: number }) => string;
  /** Ventana del navegador: lo que se ve sin desplazar, tal cual (sin escalar). */
  ancho: number;
  alto: number;
  movil?: boolean;
  /** Texto alternativo: qué se ve en la captura. */
  alt: string;
  /** Pie de la figura en la portada. */
  pie: string;
}

export const CAPTURAS_PORTADA: readonly CapturaPortada[] = [
  {
    id: "inicio",
    ruta: () => "/inicio",
    ancho: 1280,
    alto: 800,
    alt: "Panel de inicio de setops: dos cajas de setas, un armario de albahaca y unas bandejas de brotes, cada una con su humedad, CO₂ y temperatura, y lo que toca hoy.",
    pie: "El panel: todas las cajas y lo que toca hoy.",
  },
  {
    id: "estacion",
    ruta: ({ estacion }) => `/estaciones/${estacion}`,
    ancho: 1280,
    alto: 800,
    alt: "Una caja en «Ahora»: el esquema de la caja con cada salida encendida o apagada y sus medidas frente a la consigna.",
    pie: "Una caja ahora: qué mide y qué está encendido.",
  },
  {
    id: "cultivo",
    ruta: ({ cultivo }) => `/cultivos/${cultivo}/rendimiento`,
    ancho: 1280,
    alto: 800,
    alt: "Rendimiento y clima de un cultivo: su línea de vida con las fases, las cosechas y el clima de cada día.",
    pie: "Un cultivo: sus fases, sus cosechas y su clima.",
  },
  {
    id: "movil",
    ruta: () => "/inicio",
    ancho: 390,
    alto: 844,
    movil: true,
    alt: "El panel en un móvil: cada caja con su humedad, CO₂ y temperatura.",
    pie: "Y en el móvil.",
  },
];

/** Nombre del archivo de una captura en un tema. */
export function archivoCaptura(id: string, tema: TemaCaptura): string {
  return `${id}-${tema}.webp`;
}

/** Ruta en la web de una captura en un tema. */
export function rutaCaptura(id: string, tema: TemaCaptura): string {
  return `/${CARPETA_PORTADA}/${archivoCaptura(id, tema)}`;
}
