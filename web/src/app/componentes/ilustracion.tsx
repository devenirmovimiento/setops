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
  // Microgreens: una bandeja corrida, muy tupida, vista de frente.
  microgreens: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M4 34H44V42H4Z" />
        <path d="M9 34V23M17 34V18M25 34V22M33 34V17M40 34V23" />
        <path d="M5 21Q9 19 9 23Q9 19 13 21M13 16Q17 14 17 18Q17 14 21 16M21 20Q25 18 25 22Q25 18 29 20M29 15Q33 13 33 17Q33 13 37 15M36 21Q40 19 40 23Q40 19 44 21" />
        <path className={D} d="M13 34V27M21 34V26M29 34V26M37 34V27M8 38H40" />
      </>
    ),
  },
  // Rábano (Raphanus sativus): dos brotes de cotiledones en corazón.
  rabano: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M17 43C17 35 16 30 17 24" />
        <path d="M17 24C10 25 5 21 5 15Q9 12 12 15Q16 17 17 24C18 17 22 14 25 14Q29 15 28 19C27 23 22 25 17 24Z" />
        <path d="M33 43C33 38 34 35 33 31" />
        <path d="M33 31C28 32 25 29 25 26Q28 24 30 26Q32 27 33 31C34 27 37 24 40 24Q43 26 41 29C39 31 36 32 33 31Z" />
        <path className={D} d="M9 17Q14 19 17 24M24 17Q20 19 17 24M37 27L33 31" />
        {SUELO}
      </>
    ),
  },
  // Guisante (Pisum sativum): brote con foliolos por pares y zarcillos.
  guisante: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M22 43C24 34 21 26 24 14" />
        <path d="M23 33C16 34 11 31 9 26C16 24 22 27 23 33ZM23 30C29 31 35 28 37 23C30 21 24 24 23 30Z" />
        <path d="M23 20C18 20 14 17 13 13C19 12 23 15 23 20ZM24 18C29 18 33 15 34 11C28 10 24 13 24 18Z" />
        <path d="M24 14C24 9 27 5 31 5C35 5 35 9 32 9" />
        <path className={D} d="M24 14C22 9 19 7 16 7C13 7 14 10 16 10M12 27L22 32M34 24L24 29" />
        {SUELO}
      </>
    ),
  },
  // Girasol (Helianthus annuus): brote grueso con dos cotiledones carnosos y la cáscara al lado.
  girasol: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M22.5 43V24M25.5 43V24" />
        <path d="M24 24C15 27 7 22 6 13C15 10 23 15 24 24Z" />
        <path d="M24 24C33 27 41 22 42 13C33 10 25 15 24 24Z" />
        <path d="M34 42C32 38 34 34 38 33C41 36 40 41 37 43Z" />
        <path className={D} d="M10 16L21 22M38 16L27 22M36 41L37.5 35.5" />
        {SUELO}
      </>
    ),
  },
  // Lechuga (Lactuca sativa): roseta abierta de hojas rizadas.
  lechuga: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 42C16 42 12 38 10 34q-4-1-4-5q-3-3 0-6q0-4 4-4q2-4 6-2" />
        <path d="M24 42C32 42 36 38 38 34q4-1 4-5q3-3 0-6q0-4-4-4q-2-4-6-2" />
        <path d="M24 42C16 36 13 27 15 19q-1-4 3-5q2-5 6-3q4-2 6 3q4 1 3 5C35 27 32 36 24 42Z" />
        <path className={D} d="M24 40V18M24 32L18 24M24 32L30 24M12 31L9 25M36 31L39 25" />
        {SUELO}
      </>
    ),
  },
  // Albahaca (Ocimum basilicum): mata de hojas anchas y abombadas, por pares.
  albahaca: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 43V16" />
        <path d="M24 37C17 40 9 37 7 30C14 26 22 29 24 37ZM24 37C31 40 39 37 41 30C34 26 26 29 24 37Z" />
        <path d="M24 25C18 28 11 25 10 18C16 15 23 18 24 25ZM24 25C30 28 37 25 38 18C32 15 25 18 24 25Z" />
        <path d="M24 16C19 13 19 7 24 4C29 7 29 13 24 16Z" />
        <path className={D} d="M11 31.5Q18 32 23 36M37 31.5Q30 32 25 36M14 20Q19 20.5 23 24M34 20Q29 20.5 25 24M24 7V13" />
        {SUELO}
      </>
    ),
  },
  // Cilantro (Coriandrum sativum): tallos finos con hojas en abanico de tres lóbulos.
  cilantro: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 43V19M24 43C22 35 17 31 12 28M24 43C26 35 31 31 36 28" />
        <path d="M24 19L17 15Q16 11 20 11Q20 5 24 5Q28 5 28 11Q32 11 31 15Z" />
        <path d="M12 28L5 26Q3 22 7 21Q7 16 11 17Q15 16 15 21Q18 23 12 28Z" />
        <path d="M36 28L43 26Q45 22 41 21Q41 16 37 17Q33 16 33 21Q30 23 36 28Z" />
        <path className={D} d="M24 18V9M24 18L20 14M24 18L28 14M12 27L10 20M36 27L38 20" />
        {SUELO}
      </>
    ),
  },
  // Guindilla (Capsicum annuum): una rama con dos frutos colgando y su flor.
  guindilla: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M5 9C16 5 30 6 43 11" />
        <path d="M17 7V13M33 8V15" />
        <path d="M13 14Q17 11 21 14C22 24 21 34 14 42C14 33 11 24 13 14Z" />
        <path d="M29 16Q33 13 37 16C38 24 37 31 31 37C31 30 28 23 29 16Z" />
        <path className={D} d="M17 18C18 25 17 31 16 35M33 20C34 25 33 29 32.5 32M25 6.5L22 2M25 6.5L28 2.5" />
      </>
    ),
  },
  // Esquejes con cúpula: la bandeja tapada, con dos esquejes dentro y su respiradero.
  esquejes: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M6 34V22C6 6 42 6 42 22V34" />
        <path d="M3 34H45L42 43H6Z" />
        <path d="M17 34V22M31 34V20" />
        <path d="M17 26C12 26 10 23 10 20C14 19 17 22 17 26ZM17 22C17 18 20 16 23 16C23 20 21 22 17 22Z" />
        <path d="M31 26C36 26 38 23 38 20C34 19 31 22 31 26ZM31 20C27 20 26 17 26 14C30 14 31 17 31 20Z" />
        <path className={D} d="M21 7V10M27 7V10M17 34V39M31 34V39M12 38.5H14M34 38.5H36" />
      </>
    ),
  },
  // Plantel: una bandeja de alvéolos con un plantón en cada uno.
  semillero: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M4 29H44" />
        <path d="M6 29L8 42H15L17 29M18 29L20 42H28L30 29M31 29L33 42H40L42 29" />
        <path d="M11.5 29V19M24 29V14M36.5 29V19" />
        <path d="M11.5 21C7 21 5 18 5 15C9 15 11.5 17 11.5 21ZM11.5 21C11.5 17 14 15 18 15C18 18 16 21 11.5 21Z" />
        <path d="M24 16C19 16 17 12 17 9C22 9 24 12 24 16ZM24 16C24 12 26 9 31 9C31 12 29 16 24 16Z" />
        <path d="M36.5 21C32 21 30 18 30 15C34 15 36.5 17 36.5 21ZM36.5 21C36.5 17 39 15 43 15C43 18 41 21 36.5 21Z" />
        <path className={D} d="M11.5 32V38M24 32V38M36.5 32V38" />
      </>
    ),
  },
  // Cordyceps (Cordyceps militaris): el bote con su grano y las mazas finas que salen de él.
  cordyceps: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M12 22V40a3 3 0 0 0 3 3H33a3 3 0 0 0 3-3V22" />
        <path d="M10 22H38" />
        <path d="M12 34H36" />
        <path d="M18 34C18 24 16 16 15 9a2 2 0 0 1 4 0C20 16 21 24 21 34" />
        <path d="M25 34C25 22 25 12 24.5 6a2 2 0 0 1 4 0C29 12 28.5 22 28.5 34" />
        <path d="M31 34C31 28 32 22 33 17a1.8 1.8 0 0 1 3.5 .5" />
        <path className={D} d="M16 38h2M22 39h2M29 38h2M17 13h1M26.5 10h1M26.5 15h1" />
      </>
    ),
  },
  // Phalaenopsis: la vara arqueada con dos flores abiertas y las hojas anchas en la base.
  phalaenopsis: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M22 40C22 26 24 14 38 8" />
        <path d="M22 40C14 40 6 37 4 32C12 31 19 34 22 40ZM22 40C30 40 40 38 44 33C36 31 27 34 22 40Z" />
        <path d="M30 20C26 17 26 12 30 11C31 14 31 17 30 20ZM30 20C34 22 38 20 38 16C35 15 32 17 30 20ZM30 20C28 24 23 24 22 20C25 18 28 18 30 20Z" />
        <path d="M17 17C14 14 15 10 18 9C19 12 19 15 17 17ZM17 17C20 19 24 17 24 14C21 13 19 15 17 17ZM17 17C15 20 11 20 10 17C12 15 15 15 17 17Z" />
        <path className={D} d="M38 8l3-1M41 7a1.5 1.5 0 1 0 .1 0M18 43h8" />
      </>
    ),
  },
  // Masdevallia: la flor triangular con sus tres colas largas sobre una hoja estrecha.
  masdevallia: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 12L33 26H15Z" />
        <path d="M24 12V3M33 26C37 30 40 36 41 43M15 26C11 30 8 36 7 43" />
        <path d="M24 26V43" />
        <path d="M24 43C19 40 18 34 20 29C23 32 24 37 24 43ZM24 43C29 40 30 34 28 29C25 32 24 37 24 43Z" />
        <path className={D} d="M24 17V22M21 22H27" />
      </>
    ),
  },
  // Nepenthes de altura: la jarra colgando del zarcillo de su hoja, con la tapa abierta.
  "nepenthes-altura": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M4 10C14 4 26 5 34 10C26 15 14 16 4 10Z" />
        <path d="M34 10C42 12 43 20 36 22" />
        <path d="M22 24C20 32 21 40 28 44C35 40 37 32 35 24" />
        <path d="M22 24Q28.5 27 35 24Q28.5 21 22 24Z" />
        <path d="M35 24C38 20 43 20 44 24C41 25 38 25 35 24Z" />
        <path className={D} d="M4 10H30M26 30V39M30 30V40" />
      </>
    ),
  },
  // Culantrillo (Adiantum): tallos finos y arqueados con sus hojuelas en abanico.
  culantrillo: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 43C24 30 20 20 9 14M24 43C24 30 28 18 40 11M24 43V22" />
        <path d="M9 14l-4 1 1-5ZM15 18l-5 2 1-5ZM20 25l-5 2 1-5Z" />
        <path d="M40 11l4 1-1-5ZM34 15l5 2-1-5ZM29 22l5 2-1-5Z" />
        <path d="M24 22l-3-4h6ZM24 30l-3-3h6Z" />
        <path className={D} d="M17 43H31" />
      </>
    ),
  },
  // Venus atrapamoscas (Dionaea muscipula): dos trampas abiertas con sus dientes.
  dionaea: {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M24 43C22 36 18 31 14 27M24 43C26 36 30 32 34 29" />
        <path d="M14 27C7 26 4 19 6 12C12 14 15 20 14 27ZM14 27C19 23 20 16 17 10C12 13 12 20 14 27Z" />
        <path d="M34 29C30 25 30 19 33 14C37 17 37 24 34 29ZM34 29C40 28 44 23 43 17C38 18 35 23 34 29Z" />
        <path className={D} d="M6 12l-2-2M8 17l-3-1M10 22l-3 0M17 10l1-3M19 15l3-1M19 21l3 0M33 14l-1-3M43 17l2-2M41 22l3 0M31 19l-3-1" />
        <path d="M17 43H31" />
      </>
    ),
  },
  // Cactus de semilla: una maceta con tres plántulas redondas y sus espinas.
  "cactus-semilla": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M8 30H40L37 43H11Z" />
        <path d="M11 30a5 6 0 0 1 10 0M19 30a6 9 0 0 1 12 0M29 30a4.5 5 0 0 1 9 0" />
        <path className={D} d="M25 21V30M16 24V30M33.5 25V30M25 21l-2-3M25 21l2-3M25 21V17M16 24l-2-2M16 24l2-2M33.5 25l-2-2M33.5 25l2-2M14 35h20" />
      </>
    ),
  },
  // Plantas salidas de in vitro: el frasco de cultivo con su tapa y la plantita dentro.
  "in-vitro": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M17 5H31V11H17Z" />
        <path d="M18 11C18 16 11 17 11 25V40a3 3 0 0 0 3 3H34a3 3 0 0 0 3-3V25C37 17 30 16 30 11" />
        <path d="M11 35H37" />
        <path d="M24 35V22" />
        <path d="M24 27C19 27 17 24 17 21C21 21 24 23 24 27ZM24 24C24 20 27 18 31 18C31 22 28 24 24 24Z" />
        <path className={D} d="M19 8H29M21 35c-1 2-2 4-3 5M24 35V41M27 35c1 2 2 4 3 5" />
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
  // Colección: una orquídea en su maceta, con dos hojas y la vara en flor.
  "tipo-coleccion": {
    lienzo: [48, 48],
    trazos: (
      <>
        <path d="M15 34H33L31 44H17Z" />
        <path d="M24 34C24 28 17 25 7 26C9 31 16 34 24 34Z" />
        <path d="M24 34C24 28 31 25 41 26C39 31 32 34 24 34Z" />
        <path d="M24 30C24 19 26 11 33 8" />
        <circle cx="36.5" cy="7" r="3.5" />
        <circle cx="29" cy="15.5" r="3" />
        <path className={D} d="M36.5 6.5V7.5M29 15V16M19 39H29" />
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
