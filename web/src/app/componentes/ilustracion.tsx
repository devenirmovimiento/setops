// Ilustraciones propias de la web: un dibujo a línea por especie del catálogo
// (src/lib/especies.ts), uno genérico para las que no son del catálogo, el de la caja y tres
// escenas para los estados vacíos (sin cultivos, sin datos, todo en orden). Dibujadas a mano
// en SVG, sin librería ni archivos aparte, y con `currentColor`: toman el color del texto, así
// que valen igual en claro y en oscuro.
//
// Son decorativas (`aria-hidden`) salvo que lleven `titulo`: el nombre de la especie o lo que
// dice el estado vacío va siempre al lado en texto. Los trazos de detalle (`trazo-detalle`) (láminas, anillos,
// motas) se esconden en tamaño pequeño, donde solo emborronarían (ilustraciones.css).

import type { ReactNode } from "react";
import { buscarEspecie } from "@/lib/especies";
import type { TipoCultivo } from "@/lib/tipo-cultivo";

/** Un dibujo: su lienzo y sus trazos (los de `detalle` llevan esa clase). */
interface Dibujo {
  /** Ancho y alto del lienzo. Las especies y la caja, 48 x 48; las escenas, 96 x 64. */
  lienzo: [number, number];
  trazos: ReactNode;
}

const D = "trazo-detalle";

/** Suelo de las setas que salen de la tierra o del sustrato. */
const SUELO = <path d="M6 43h36" />;

const DIBUJOS = {
  // Genérica: la seta de siempre, sombrero y pie, para una especie fuera del catálogo.
  generica: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M9 25C9 12 39 12 39 25Q24 28 9 25Z" />
        <path d="M20 26.5V38a4 4 0 0 0 8 0V26.5" />
        <g className={D}>
          <circle cx="18" cy="19" r="2" />
          <circle cx="28" cy="17" r="1.5" />
          <circle cx="32" cy="22" r="1.2" />
        </g>
        {SUELO}
      </>
    ),
  },
  // Gírgola (Pleurotus ostreatus): repisas en abanico, unas sobre otras, pegadas de lado a un tronco.
  girgola: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M9 4v40" />
        <path d="M9 14C15 6 33 5 40 11C40 17 29 19 9 17" />
        <path d="M9 25C14 19 28 18 34 22C34 27 25 29 9 27" />
        <path d="M9 36C13 31 23 31 27 34C27 38 20 39 9 38" />
        <g className={D}>
          <path d="M10 15.5L33 10M10 16L28 15M10 26L29 22M10 26.5L24 26" />
          <path d="M5 10v3M5 22v4M5 33v3" />
        </g>
      </>
    ),
  },
  // Gírgola de verano (Pleurotus pulmonarius): dos repisas más finas y el sol de su estación.
  "girgola-verano": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M7 14v30" />
        <path d="M7 24C12 17 27 16 33 21C33 26 23 28 7 27" />
        <path d="M7 35C11 30 21 30 25 33C25 37 18 38 7 37" />
        <circle cx="36" cy="10" r="4" />
        <g className={D}>
          <path d="M36 2.5v2M36 15.5v2M28.5 10h2M41.5 10h2M30.7 4.7l1.4 1.4M39.9 13.9l1.4 1.4M30.7 15.3l1.4-1.4M39.9 6.1l1.4-1.4" />
          <path d="M8 25.5L27 21M8 26L23 25.5M8 36L20 33" />
        </g>
      </>
    ),
  },
  // Seta de cardo (Pleurotus eryngii): pie grueso y carnoso, sombrero pequeño y plano.
  cardo: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M12 21C14 14 34 14 36 21C30 23.5 18 23.5 12 21Z" />
        <path d="M19 23C18 30 16 37 19 43M29 23C30 30 32 37 29 43" />
        <g className={D}>
          <path d="M16 21.5L19 23M32 21.5L29 23M21 28c1 4 0 9 1 13M26 30c0 3 1 7 0 10" />
        </g>
        {SUELO}
      </>
    ),
  },
  // Gírgola rosa (Pleurotus djamor): un ramillete de sombreros de borde rizado.
  "girgola-rosa": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M8 6v38" />
        <path d="M8 19C12 9 29 6 37 11q3 2 1 4.5q3 2 .5 4.5q2 3-2 4C28 26 17 25 8 22" />
        <path d="M8 33C11 27 21 26 27 29q2 1.5 .5 3.5q2 2-1 3.5C21 38 14 37 8 35" />
        <g className={D}>
          <path d="M9 20.5L35 12M9 21L33 19M9 21.5L29 24M9 34L24 29.5M9 34.5L23 35" />
        </g>
      </>
    ),
  },
  // Gírgola amarilla (Pleurotus citrinopileatus): un ramo de embudos pequeños sobre pies finos.
  "girgola-amarilla": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 42C22 34 16 29 13 23M24 42V18M24 42C26 34 32 29 35 23M24 42C21 37 12 36 8 33" />
        <path d="M7 22Q13 26 19 22Q13 19.5 7 22Z" />
        <path d="M18 17Q24 21 30 17Q24 14.5 18 17Z" />
        <path d="M29 22Q35 26 41 22Q35 19.5 29 22Z" />
        <path d="M3 32Q8 35.5 13 32Q8 29.5 3 32Z" />
        <g className={D}>
          <path d="M13 23v-1M24 18v-1M35 23v-1" />
        </g>
        {SUELO}
      </>
    ),
  },
  // Shiitake (Lentinula edodes): sombrero en cúpula con grietas, pie corto, sobre un tronco.
  shiitake: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M8 24C8 9 40 9 40 24Q24 27.5 8 24Z" />
        <path d="M21 25.5L20 35M27 25.5L28 35" />
        <path d="M5 35H39M5 43H39M39 35a2.5 4 0 0 1 0 8M5 35v8" />
        <g className={D}>
          <path d="M15 17l3 2M24 13v3M31 16l-2 2.5M34 21l-3 .5M13 22l3-.5" />
          <ellipse cx="39" cy="39" rx="1" ry="1.8" />
        </g>
      </>
    ),
  },
  // Melena de león (Hericium erinaceus): una bola de la que cuelgan púas, pegada a un tronco.
  melena: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M4 8H44" />
        <path d="M10 22C10 13 38 13 38 22" />
        <path d="M24 9v5" />
        <path d="M11 22v8M15 22v12M19 22v10M23 22v14M27 22v11M31 22v13M35 22v9" />
        <g className={D}>
          <path d="M13 26v8M17 26v12M21 26v13M25 26v12M29 26v11M33 26v9" />
        </g>
      </>
    ),
  },
  // Reishi (Ganoderma lucidum): repisa en riñón con anillos de crecimiento y un pie lacado.
  reishi: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M7 19C7 7 41 7 41 19C41 25 31 27 24 25C17 27 7 25 7 19Z" />
        <path d="M22 25.5C21 32 23 37 20 43M27 25.5C27 32 28 37 26 43" />
        <g className={D}>
          <path d="M12 19C12 11 36 11 36 19" />
          <path d="M17 19C17 14 31 14 31 19" />
          <path d="M22 19C22 17 26 17 26 19" />
        </g>
        {SUELO}
      </>
    ),
  },
  // Seta de chopo (Cyclocybe aegerita): una mata de setas de pie largo, cada una con su anillo.
  chopo: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M16 16C16 8 32 8 32 16Q24 18 16 16Z" />
        <path d="M23 17V43M25 17V43" />
        <path d="M4 25C4 18 15 17 16 23Q10 25.5 4 25Z" />
        <path d="M10 24.5Q12 34 17 43" />
        <path d="M32 22C32 15 44 15 44 22Q38 24 32 22Z" />
        <path d="M38 23Q36 33 31 43" />
        <g className={D}>
          <path d="M21 22.5Q24 25 27 22.5M8.5 29.5Q11 31 13 29M35 28.5Q37 30 39.5 28.5" />
        </g>
        {SUELO}
      </>
    ),
  },
  // La caja de fructificación: el frente con su ventana y una seta dentro, el ventilador al
  // lado y las patas.
  caja: {
    lienzo: [48, 48],
    trazos: (
      <>
        <rect x="5" y="7" width="38" height="33" rx="2" />
        <path d="M5 12H43" />
        <rect x="9" y="16" width="20" height="20" rx="1" />
        <circle cx="36" cy="22" r="4" />
        <path d="M9 40v4M39 40v4" />
        <g className={D}>
          <path d="M13 30C13 24 25 24 25 30Q19 31 13 30ZM18 30.5v4M22 30.5v4" />
          <path d="M36 18v8M32 22h8" />
          <path d="M34 31v1M37 33v1M35 35v1" />
        </g>
      </>
    ),
  },
  // Tipos de cultivo que no son setas (el de setas es la genérica). Planta: tallo con hojas.
  "tipo-planta": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 43V13" />
        <path d="M24 34C14 34 9 28 9 21C18 21 24 26 24 34Z" />
        <path d="M24 28C34 28 39 22 39 15C30 15 24 20 24 28Z" />
        <path d="M24 14C19 11 19 6 24 3C29 6 29 11 24 14Z" />
        <path className={D} d="M13 24.5L22 32M35 18.5L26 26" />
        {SUELO}
      </>
    ),
  },
  // Brotes: una bandeja llena de tallos cortos con sus dos hojas.
  "tipo-brotes": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M5 33H43L40 43H8Z" />
        <path d="M13 33V20M24 33V15M35 33V20" />
        <path d="M13 20C9 20 7 17 7 14C11 14 13 16 13 20C13 16 15 14 19 14C19 17 17 20 13 20Z" />
        <path d="M24 15C20 15 18 12 18 9C22 9 24 11 24 15C24 11 26 9 30 9C30 12 28 15 24 15Z" />
        <path d="M35 20C31 20 29 17 29 14C33 14 35 16 35 20C35 16 37 14 41 14C41 17 39 20 35 20Z" />
        <path className={D} d="M18.5 33V26M29.5 33V26M12 38H36" />
      </>
    ),
  },
  // Propagación: un esqueje en su taco, echando raíces.
  "tipo-propagacion": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 32V8" />
        <path d="M24 20C16 20 12 15 12 9C20 9 24 13 24 20Z" />
        <path d="M24 16C32 16 36 11 36 5C28 5 24 9 24 16Z" />
        <path d="M12 25H36L33 44H15Z" />
        <path className={D} d="M24 32C23 35 20 35 19 39M24 32V41M24 32C25 35 28 35 29 39" />
      </>
    ),
  },
  // Escena: la caja vacía, con la silueta discontinua de la seta que falta.
  "sin-cultivos": {
    lienzo: [96, 64],
    trazos: (
      <>
        <rect x="22" y="8" width="52" height="46" rx="3" />
        <path d="M22 15H74" />
        <path d="M27 54v5M69 54v5M12 59H84" />
        <g strokeDasharray="3 3">
          <path d="M36 38C36 25 60 25 60 38Q48 40.5 36 38Z" />
          <path d="M44 39.5V48M52 39.5V48" />
        </g>
        <g className={D}>
          <path d="M80 22l3-3M82 28h4M80 34l3 3" />
        </g>
      </>
    ),
  },
  // Escena: unos ejes con la línea aún por dibujar y una seta que espera junto a ellos.
  "sin-datos": {
    lienzo: [96, 64],
    trazos: (
      <>
        <path d="M14 8V52H62" />
        <path d="M18 40H58" strokeDasharray="2 4" />
        <path d="M66 42C66 32 86 32 86 42Q76 44 66 42Z" />
        <path d="M73 43.5V52M79 43.5V52" />
        <path d="M60 58H90" />
        <g className={D}>
          <path d="M10 18h4M10 30h4M10 42h4M26 52v4M40 52v4M54 52v4" />
          <circle cx="72" cy="38" r="1.5" />
        </g>
      </>
    ),
  },
  // Escena: una seta sana y su marca de visto bueno: todo en orden.
  "en-orden": {
    lienzo: [96, 64],
    trazos: (
      <>
        <path d="M14 34C14 18 46 18 46 34Q30 37 14 34Z" />
        <path d="M25 35.5V50a5 5 0 0 0 10 0V35.5" />
        <path d="M8 58H86" />
        <circle cx="70" cy="28" r="14" />
        <path d="M63 28.5l5 5 9-10" />
        <g className={D}>
          <circle cx="23" cy="27" r="2" />
          <circle cx="35" cy="25" r="1.5" />
          <path d="M62 58c1-3 2-5 2-5M67 58v-6M72 58c-1-3-2-5-2-5" />
        </g>
      </>
    ),
  },
} satisfies Record<string, Dibujo>;

/** Todas las ilustraciones, por su clave. */
export type ClaveIlustracion = keyof typeof DIBUJOS;

/** Las claves, en su orden: especies (con la genérica), la caja, los tipos de cultivo y las escenas. */
export const ILUSTRACIONES = Object.keys(DIBUJOS) as ClaveIlustracion[];

/** Las escenas de los estados vacíos. */
export type EscenaVacio = "sin-cultivos" | "sin-datos" | "en-orden";
export const ESCENAS: readonly EscenaVacio[] = ["sin-cultivos", "sin-datos", "en-orden"];

/** ¿Hay dibujo con esta clave? */
export function esIlustracion(clave: string): clave is ClaveIlustracion {
  return Object.hasOwn(DIBUJOS, clave);
}

/**
 * La ilustración de lo escrito en el campo «especie» de un cultivo: la de su especie del
 * catálogo (por nombre común o científico, como `buscarEspecie`) o, si no es ninguna, la genérica.
 */
export function ilustracionDeEspecie(especie: string | null | undefined): ClaveIlustracion {
  const e = buscarEspecie(especie);
  return e && esIlustracion(e.clave) ? e.clave : "generica";
}

/** La ilustración de un tipo de cultivo; la de setas es la genérica. */
export function ilustracionDeTipo(tipo: TipoCultivo): ClaveIlustracion {
  return tipo === "seta" ? "generica" : `tipo-${tipo}`;
}

/** Tamaños: `pequena` (1,25 rem, la barra y las listas), `media` (3 rem, tarjetas) y `grande` (escenas). */
export type TamanoIlustracion = "pequena" | "media" | "grande";

/**
 * Una ilustración. Sin `titulo` es decorativa (el texto de al lado dice lo mismo); con él, es
 * una imagen con nombre para los lectores de pantalla.
 */
export function Ilustracion({
  nombre,
  tamano = "media",
  titulo,
  className,
}: {
  nombre: ClaveIlustracion;
  tamano?: TamanoIlustracion;
  titulo?: string;
  className?: string;
}) {
  const { lienzo, trazos } = DIBUJOS[nombre] as Dibujo;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${lienzo[0]} ${lienzo[1]}`}
      className={["ilustracion", `ilustracion-${tamano}`, className].filter(Boolean).join(" ")}
      data-ilustracion={nombre}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(titulo ? { role: "img", "aria-label": titulo } : { "aria-hidden": true, focusable: false })}
    >
      {titulo ? <title>{titulo}</title> : null}
      {trazos}
    </svg>
  );
}

/** La ilustración de la especie de un cultivo (texto libre): la suya o la genérica. */
export function IlustracionEspecie({
  especie,
  tamano,
  titulo,
  className,
}: {
  especie: string | null | undefined;
  tamano?: TamanoIlustracion;
  titulo?: string;
  className?: string;
}) {
  return <Ilustracion nombre={ilustracionDeEspecie(especie)} tamano={tamano} titulo={titulo} className={className} />;
}
