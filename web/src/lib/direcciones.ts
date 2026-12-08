// Direcciones visuales de prueba (roadmap de la interfaz, paso 2.1): tres identidades bien
// distintas, cada una como un juego de tokens de la capa semántica (web/README.md, «Estilos»)
// que se aplica con un atributo en <html> (`data-direccion="<id>"`) sin tocar las páginas.
// Se ven y se comparan en /sistema/componentes/direcciones; las capturas y la comparación,
// en docs/interfaz/direcciones/.
//
// Son maquetas para que la persona elija (paso 2.2), no el aspecto de la web: ninguna hoja de
// src/app/estilos/ las carga, y sin el atributo la web se ve como siempre. La elegida pasará a
// src/lib/paleta.ts y a variables.css en el paso 2.3, y entonces este archivo se borra.
//
// Las tipografías se sirven desde el repositorio (public/fuentes/, con su licencia OFL al
// lado): la web no tiene red. Contraste AA de cada dirección, en claro y en oscuro,
// comprobado en tests/direcciones.test.ts.

/** Un color en el tema claro y en el oscuro. */
export type Par = readonly [claro: string, oscuro: string];

/**
 * Los colores de la capa semántica que define cada dirección. Son los de variables.css menos
 * los que se calculan a partir de estos (velos, bordes de estado, anillos), que se escriben
 * aquí abajo con la misma fórmula; y las cuatro series, el «un color por magnitud».
 */
export const TOKENS_COLOR = [
  "superficie-fondo",
  "superficie-papel",
  "superficie-hundida",
  "superficie-elevada",
  "superficie-invertida",
  "texto",
  "texto-secundario",
  "texto-tenue",
  "texto-invertido",
  "borde-sutil",
  "borde-control",
  "acento",
  "acento-fondo",
  "sobre-acento",
  "enlace",
  "foco",
  "exito",
  "exito-fondo",
  "aviso",
  "aviso-fondo",
  "peligro",
  "peligro-fondo",
  "info",
  "info-fondo",
  "serie-hr",
  "serie-co2",
  "serie-temp",
  "serie-vpd",
] as const;

export type TokenColor = (typeof TOKENS_COLOR)[number];

/** Las medidas que cambia cada dirección: letra, espaciado (la densidad), radios y sombras. */
export const TOKENS_MEDIDA = [
  "letra-minima",
  "letra-pequena",
  "letra-base",
  "letra-titulo",
  "letra-grande",
  "espacio-1",
  "espacio-2",
  "espacio-3",
  "espacio-4",
  "espacio-5",
  "espacio-6",
  "espacio-7",
  "radio-pequeno",
  "radio",
  "sombra-1",
  "sombra-2",
  "sombra-3",
  "interlinea-texto",
] as const;

export type TokenMedida = (typeof TOKENS_MEDIDA)[number];

/** Un archivo de letra de public/fuentes/. */
export interface ArchivoFuente {
  /** Ruta desde public/: `fuentes/fraunces/fraunces-latin-standard-normal.woff2`. */
  archivo: string;
  /** Peso o rango de pesos (las variables llevan rango: `100 900`). */
  peso: string;
  estilo: "normal" | "italic";
}

/** Una familia tipográfica, con sus archivos y su licencia (junto a los archivos). */
export interface Fuente {
  /** El nombre con el que se declara en `@font-face`, propio para no chocar con una instalada. */
  familia: string;
  /** El nombre público de la familia. */
  nombre: string;
  /** Licencia y su archivo, desde public/. */
  licencia: { nombre: "SIL Open Font License 1.1"; archivo: string };
  /** De dónde sale (paquete de npm de Fontsource, subconjunto latino). */
  origen: string;
  archivos: ArchivoFuente[];
}

const OFL = "SIL Open Font License 1.1" as const;

export const FUENTES = {
  fraunces: {
    familia: "Fraunces setops",
    nombre: "Fraunces",
    licencia: { nombre: OFL, archivo: "fuentes/fraunces/OFL.txt" },
    origen: "@fontsource-variable/fraunces 5.3.1 (ejes de peso y tamaño óptico)",
    archivos: [{ archivo: "fuentes/fraunces/fraunces-latin-standard-normal.woff2", peso: "100 900", estilo: "normal" }],
  },
  sourceSans: {
    familia: "Source Sans 3 setops",
    nombre: "Source Sans 3",
    licencia: { nombre: OFL, archivo: "fuentes/source-sans-3/OFL.txt" },
    origen: "@fontsource-variable/source-sans-3 5.3.2 (eje de peso)",
    archivos: [{ archivo: "fuentes/source-sans-3/source-sans-3-latin-wght-normal.woff2", peso: "200 900", estilo: "normal" }],
  },
  plexSans: {
    familia: "IBM Plex Sans setops",
    nombre: "IBM Plex Sans",
    licencia: { nombre: OFL, archivo: "fuentes/ibm-plex-sans/OFL.txt" },
    origen: "@fontsource/ibm-plex-sans 5.3.1 (400 y 600)",
    archivos: [
      { archivo: "fuentes/ibm-plex-sans/ibm-plex-sans-latin-400-normal.woff2", peso: "400", estilo: "normal" },
      { archivo: "fuentes/ibm-plex-sans/ibm-plex-sans-latin-600-normal.woff2", peso: "600", estilo: "normal" },
    ],
  },
  plexMono: {
    familia: "IBM Plex Mono setops",
    nombre: "IBM Plex Mono",
    licencia: { nombre: OFL, archivo: "fuentes/ibm-plex-mono/OFL.txt" },
    origen: "@fontsource/ibm-plex-mono 5.3.2 (400 y 600)",
    archivos: [
      { archivo: "fuentes/ibm-plex-mono/ibm-plex-mono-latin-400-normal.woff2", peso: "400", estilo: "normal" },
      { archivo: "fuentes/ibm-plex-mono/ibm-plex-mono-latin-600-normal.woff2", peso: "600", estilo: "normal" },
    ],
  },
  instrumentSerif: {
    familia: "Instrument Serif setops",
    nombre: "Instrument Serif",
    licencia: { nombre: OFL, archivo: "fuentes/instrument-serif/OFL.txt" },
    origen: "@fontsource/instrument-serif 5.3.1 (400, redonda y cursiva)",
    archivos: [
      { archivo: "fuentes/instrument-serif/instrument-serif-latin-400-normal.woff2", peso: "400", estilo: "normal" },
      { archivo: "fuentes/instrument-serif/instrument-serif-latin-400-italic.woff2", peso: "400", estilo: "italic" },
    ],
  },
  archivo: {
    familia: "Archivo setops",
    nombre: "Archivo",
    licencia: { nombre: OFL, archivo: "fuentes/archivo/OFL.txt" },
    origen: "@fontsource-variable/archivo 5.3.1 (eje de peso)",
    archivos: [{ archivo: "fuentes/archivo/archivo-latin-wght-normal.woff2", peso: "100 900", estilo: "normal" }],
  },
} as const satisfies Record<string, Fuente>;

/** Respaldo de cada clase de letra, por si un archivo no carga (o le falta un signo, como «₂»). */
const RESPALDO = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
};

const familia = (f: Fuente, respaldo: string) => `"${f.familia}", ${respaldo}`;

export interface Direccion {
  id: "cuaderno" | "laboratorio" | "editorial";
  nombre: string;
  /** Una línea: la idea. */
  lema: string;
  fuentes: Fuente[];
  /** Las cuatro familias de la capa semántica. */
  familias: { texto: string; titulos: string; datos: string; mono: string };
  /** Peso de los títulos (`h1`–`h3`): una serif de una sola grosura no se engorda a la fuerza. */
  pesoTitulos: number;
  colores: Record<TokenColor, Par>;
  medidas: Record<TokenMedida, string>;
  /**
   * Lo que cambia en pantallas estrechas (hasta 40rem, como estilos/movil.css): una escala de
   * letra muy grande no deja caber tres cifras en fila en un móvil.
   */
  movil?: Partial<Record<TokenMedida, string>>;
  /**
   * Rasgos que solo usa la maqueta del cuadro de mandos (paginas/direcciones.css), con su
   * valor por defecto allí: rótulos en versalitas o no, y su espaciado.
   */
  rasgos: { rotulos: "uppercase" | "none"; espaciadoRotulos: string };
}

/** Sombra suave en dos capas, con el color de la tinta del tema. */
const sombra = (y: number, desenfoque: number, opacidad: number) =>
  `0 1px 0 color-mix(in srgb, var(--texto) ${Math.round(opacidad / 3)}%, transparent), 0 ${y}px ${desenfoque}px -${Math.round(desenfoque / 2)}px color-mix(in srgb, var(--texto) ${opacidad}%, transparent)`;

export const DIRECCIONES: readonly Direccion[] = [
  {
    id: "cuaderno",
    nombre: "Cuaderno de campo",
    lema: "El crema y el pardo de hoy, llevados a un cuaderno de micología: serif con carácter, papel y un color por magnitud.",
    fuentes: [FUENTES.fraunces, FUENTES.sourceSans],
    familias: {
      texto: familia(FUENTES.sourceSans, RESPALDO.sans),
      titulos: familia(FUENTES.fraunces, RESPALDO.serif),
      datos: familia(FUENTES.sourceSans, RESPALDO.sans),
      mono: RESPALDO.mono,
    },
    pesoTitulos: 600,
    colores: {
      "superficie-fondo": ["#efe7d6", "#15120e"],
      "superficie-papel": ["#fbf6ea", "#1f1b15"],
      "superficie-hundida": ["#e6dcc6", "#292319"],
      "superficie-elevada": ["#fffaf0", "#27221a"],
      "superficie-invertida": ["#2a2118", "#efe6d4"],
      texto: ["#2a2118", "#efe6d4"],
      "texto-secundario": ["#65553f", "#b6a88f"],
      "texto-tenue": ["#65553f", "#b6a88f"],
      "texto-invertido": ["#fbf6ea", "#1f1b15"],
      "borde-sutil": ["#d8cbb0", "#3b3329"],
      "borde-control": ["#8a785c", "#8f8270"],
      acento: ["#435a2e", "#adc78c"],
      "acento-fondo": ["#e1e5cc", "#2b3820"],
      "sobre-acento": ["#fbf6ea", "#141a0e"],
      enlace: ["#7d3c17", "#e8ab7f"],
      foco: ["#7d3c17", "#e8ab7f"],
      exito: ["#435a2e", "#adc78c"],
      "exito-fondo": ["#e1e5cc", "#2b3820"],
      aviso: ["#87500f", "#e8ae5f"],
      "aviso-fondo": ["#f3e2c2", "#3e2c13"],
      peligro: ["#9b3122", "#f2957f"],
      "peligro-fondo": ["#f4d9cd", "#47211a"],
      info: ["#2c5c75", "#8ec3dc"],
      "info-fondo": ["#dde7e8", "#1b3240"],
      "serie-hr": ["#2b6987", "#77badb"],
      "serie-co2": ["#7c5c14", "#d8b46a"],
      "serie-temp": ["#a8412a", "#f09574"],
      "serie-vpd": ["#6b4a8e", "#bea5e4"],
    },
    medidas: {
      "letra-minima": "0.8125rem",
      "letra-pequena": "0.9375rem",
      "letra-base": "1.0625rem",
      "letra-titulo": "1.5rem",
      "letra-grande": "2.5rem",
      "espacio-1": "0.125rem",
      "espacio-2": "0.3rem",
      "espacio-3": "0.6rem",
      "espacio-4": "0.875rem",
      "espacio-5": "1.15rem",
      "espacio-6": "1.75rem",
      "espacio-7": "2.5rem",
      "radio-pequeno": "3px",
      radio: "6px",
      "sombra-1": sombra(4, 10, 16),
      "sombra-2": sombra(8, 18, 20),
      "sombra-3": sombra(12, 28, 26),
      "interlinea-texto": "1.55",
    },
    movil: { "letra-titulo": "1.375rem", "letra-grande": "2rem" },
    rasgos: { rotulos: "none", espaciadoRotulos: "0" },
  },
  {
    id: "laboratorio",
    nombre: "Instrumento de laboratorio",
    lema: "La caja como aparato de medida: denso, en rejilla, cifras en monoespaciada y un cian de señal sobre gris pizarra.",
    fuentes: [FUENTES.plexSans, FUENTES.plexMono],
    familias: {
      texto: familia(FUENTES.plexSans, RESPALDO.sans),
      titulos: familia(FUENTES.plexSans, RESPALDO.sans),
      datos: familia(FUENTES.plexMono, RESPALDO.mono),
      mono: familia(FUENTES.plexMono, RESPALDO.mono),
    },
    pesoTitulos: 600,
    colores: {
      "superficie-fondo": ["#e9edf0", "#0a0e11"],
      "superficie-papel": ["#fbfcfd", "#11181d"],
      "superficie-hundida": ["#e0e5e9", "#0d1317"],
      "superficie-elevada": ["#ffffff", "#172128"],
      "superficie-invertida": ["#111a21", "#d7e3ea"],
      texto: ["#111a21", "#d7e3ea"],
      "texto-secundario": ["#4c5a65", "#8ea0ac"],
      "texto-tenue": ["#4c5a65", "#8ea0ac"],
      "texto-invertido": ["#fbfcfd", "#11181d"],
      "borde-sutil": ["#cdd5db", "#22313a"],
      "borde-control": ["#72808c", "#6a808c"],
      acento: ["#086a85", "#45d1e1"],
      "acento-fondo": ["#d7ecf2", "#0d2f37"],
      "sobre-acento": ["#ffffff", "#03161a"],
      enlace: ["#086a85", "#6fd9e7"],
      foco: ["#086a85", "#45d1e1"],
      exito: ["#1b6b3d", "#55d98a"],
      "exito-fondo": ["#dbeee2", "#0f2e1c"],
      aviso: ["#855600", "#f6bd3b"],
      "aviso-fondo": ["#f5e9cb", "#33270a"],
      peligro: ["#ad2a1d", "#ff7d6e"],
      "peligro-fondo": ["#f8dcd7", "#3a1512"],
      info: ["#3a54a3", "#98acff"],
      "info-fondo": ["#e0e6f6", "#1a2240"],
      "serie-hr": ["#0b77a0", "#3dbdf5"],
      "serie-co2": ["#766700", "#d9c44c"],
      "serie-temp": ["#c03f0c", "#fb8b5d"],
      "serie-vpd": ["#7536e0", "#c6a7ff"],
    },
    medidas: {
      "letra-minima": "0.75rem",
      "letra-pequena": "0.8125rem",
      "letra-base": "0.9375rem",
      "letra-titulo": "1.0625rem",
      "letra-grande": "1.5rem",
      "espacio-1": "0.125rem",
      "espacio-2": "0.2rem",
      "espacio-3": "0.4rem",
      "espacio-4": "0.6rem",
      "espacio-5": "0.8rem",
      "espacio-6": "1.2rem",
      "espacio-7": "1.6rem",
      "radio-pequeno": "2px",
      radio: "3px",
      "sombra-1": "0 0 0 1px var(--borde-control)",
      "sombra-2": "0 0 0 1px var(--borde-control), 0 4px 0 -2px var(--acento)",
      "sombra-3": "0 0 0 1px var(--acento)",
      "interlinea-texto": "1.45",
    },
    rasgos: { rotulos: "uppercase", espaciadoRotulos: "0.08em" },
  },
  {
    id: "editorial",
    nombre: "Editorial de alto contraste",
    lema: "Una revista de setas: negro sobre blanco, titulares enormes en serif fina, bermellón como único color y aire de sobra.",
    fuentes: [FUENTES.instrumentSerif, FUENTES.archivo],
    familias: {
      texto: familia(FUENTES.archivo, RESPALDO.sans),
      titulos: familia(FUENTES.instrumentSerif, RESPALDO.serif),
      datos: familia(FUENTES.archivo, RESPALDO.sans),
      mono: RESPALDO.mono,
    },
    pesoTitulos: 400,
    colores: {
      "superficie-fondo": ["#f7f5f0", "#0b0b0b"],
      "superficie-papel": ["#ffffff", "#141414"],
      "superficie-hundida": ["#eeebe4", "#1e1e1e"],
      "superficie-elevada": ["#ffffff", "#1a1a1a"],
      "superficie-invertida": ["#0b0b0b", "#f7f5f0"],
      texto: ["#0b0b0b", "#f7f5f0"],
      "texto-secundario": ["#4b4945", "#b7b2a8"],
      "texto-tenue": ["#4b4945", "#b7b2a8"],
      "texto-invertido": ["#ffffff", "#0b0b0b"],
      "borde-sutil": ["#d8d4cb", "#34322e"],
      "borde-control": ["#0b0b0b", "#b7b2a8"],
      acento: ["#bf3510", "#ff7043"],
      "acento-fondo": ["#fbe4dc", "#3a160a"],
      "sobre-acento": ["#ffffff", "#140500"],
      enlace: ["#0b0b0b", "#f7f5f0"],
      foco: ["#bf3510", "#ff7043"],
      exito: ["#1d6a3a", "#72d49c"],
      "exito-fondo": ["#e1f0e5", "#10301c"],
      aviso: ["#8a4d00", "#ffc56d"],
      "aviso-fondo": ["#fbeccd", "#382608"],
      peligro: ["#a3102e", "#ff8197"],
      "peligro-fondo": ["#fde0e4", "#3d0f18"],
      info: ["#1f4fc9", "#95b2ff"],
      "info-fondo": ["#e3e9fb", "#14204a"],
      "serie-hr": ["#1f5fcf", "#76a5ff"],
      "serie-co2": ["#5c5a55", "#c9c6bf"],
      "serie-temp": ["#bf3510", "#ff7a4d"],
      "serie-vpd": ["#7a2cbd", "#c9a0ff"],
    },
    medidas: {
      "letra-minima": "0.75rem",
      "letra-pequena": "0.875rem",
      "letra-base": "1rem",
      "letra-titulo": "1.875rem",
      "letra-grande": "3.25rem",
      "espacio-1": "0.125rem",
      "espacio-2": "0.25rem",
      "espacio-3": "0.5rem",
      "espacio-4": "0.875rem",
      "espacio-5": "1.25rem",
      "espacio-6": "2rem",
      "espacio-7": "3rem",
      "radio-pequeno": "0px",
      radio: "0px",
      "sombra-1": "none",
      "sombra-2": "none",
      "sombra-3": "0 0 0 2px var(--texto)",
      "interlinea-texto": "1.5",
    },
    movil: { "letra-titulo": "1.5rem", "letra-grande": "2.125rem" },
    rasgos: { rotulos: "uppercase", espaciadoRotulos: "0.12em" },
  },
];

export type IdDireccion = Direccion["id"];

export const IDS_DIRECCION = DIRECCIONES.map((d) => d.id);

/** La dirección de un parámetro de la URL, o `null` (la web tal cual). */
export function leerDireccion(valor: unknown): IdDireccion | null {
  return DIRECCIONES.find((d) => d.id === valor)?.id ?? null;
}

/** `@font-face` de una familia, con las rutas absolutas de public/. */
function caraDe(f: Fuente): string {
  return f.archivos
    .map(
      (a) =>
        `@font-face { font-family: "${f.familia}"; src: url("/${a.archivo}") format("woff2"); ` +
        `font-weight: ${a.peso}; font-style: ${a.estilo}; font-display: swap; }`,
    )
    .join("\n");
}

/** Los tokens que en variables.css se calculan a partir de otros: se recalculan con los nuevos. */
const DERIVADOS: Record<string, string> = {
  "exito-borde": "var(--exito)",
  "aviso-borde": "var(--aviso)",
  "peligro-borde": "var(--peligro)",
  "info-borde": "var(--info)",
  velo: "color-mix(in srgb, var(--texto) 45%, transparent)",
  "velo-ligero": "color-mix(in srgb, var(--texto) 35%, transparent)",
  "sombra-anillo": "inset 0 0 0 1px var(--borde-sutil)",
  "sombra-anillo-control": "inset 0 0 0 1px var(--borde-control)",
  "sombra-anillo-acento": "inset 0 0 0 1px var(--acento)",
  "sombra-seleccion": "0 0 0 2px var(--acento)",
  "sombra-marca-lateral": "inset 4px 0 0 var(--acento)",
  "sombra-marca-encima": "0 -2px 0 var(--acento)",
};

/**
 * El selector de una dirección: en <html> (toda la web, también la barra) o en un elemento
 * (la muestra de la página, que así sale bien desde el primer pintado, sin esperar al script).
 */
const selector = (id: IdDireccion) => `:root[data-direccion="${id}"], [data-direccion="${id}"]`;

/** La hoja de una dirección: sus letras, sus tokens y lo poco que los tokens no alcanzan. */
export function cssDireccion(d: Direccion): string {
  const lineas: string[] = [];
  for (const t of TOKENS_COLOR) lineas.push(`  --${t}: light-dark(${d.colores[t][0]}, ${d.colores[t][1]});`);
  for (const [t, v] of Object.entries(DERIVADOS)) lineas.push(`  --${t}: ${v};`);
  for (const t of TOKENS_MEDIDA) lineas.push(`  --${t}: ${d.medidas[t]};`);
  lineas.push(`  --fuente-texto: ${d.familias.texto};`);
  lineas.push(`  --fuente-titulos: ${d.familias.titulos};`);
  lineas.push(`  --fuente-datos: ${d.familias.datos};`);
  lineas.push(`  --fuente-mono: ${d.familias.mono};`);
  lineas.push(`  --direccion-rotulos: ${d.rasgos.rotulos};`);
  lineas.push(`  --direccion-espaciado-rotulos: ${d.rasgos.espaciadoRotulos};`);
  // Lo que :root fija con los tokens de siempre: en un elemento hay que volver a darlo.
  lineas.push("  font-family: var(--fuente-texto);");
  lineas.push("  line-height: var(--interlinea-texto);");
  lineas.push("  color: var(--texto);");
  lineas.push("  background: var(--superficie-fondo);");
  return [
    ...d.fuentes.map(caraDe),
    `${selector(d.id)} {\n${lineas.join("\n")}\n}`,
    `:is(${selector(d.id)}) :is(h1, h2, h3) { font-weight: ${d.pesoTitulos}; }`,
    ...(d.movil
      ? [
          `@media (max-width: 40rem) { ${selector(d.id)} { ${Object.entries(d.movil)
            .map(([t, v]) => `--${t}: ${v};`)
            .join(" ")} } }`,
        ]
      : []),
    // «Más contraste» en el sistema: lo mismo que hace variables.css con los tonos de siempre.
    `@media (prefers-contrast: more) { ${selector(d.id)} { --texto-secundario: var(--texto); --texto-tenue: var(--texto); --borde-sutil: var(--borde-control); } }`,
  ].join("\n");
}

/** Las tres direcciones en una hoja: la que inyecta /sistema/componentes/direcciones. */
export function cssDirecciones(): string {
  return DIRECCIONES.map(cssDireccion).join("\n\n");
}
