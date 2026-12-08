// Paleta de la web: la única fuente de los colores. De aquí salen
// - los valores de src/app/estilos/variables.css (`npm run paleta` reescribe sus dos bloques
//   de paleta; tests/paleta.test.ts falla si no coinciden), y
// - los colores que no pueden leer variables CSS: el icono (src/lib/icono.ts), la barra del
//   navegador (src/app/layout.tsx), el manifiesto (src/app/manifest.ts) y los respaldos de los
//   esquemas SVG (src/lib/cableado/svg.ts).
//
// Los tonos crudos (`TONOS_CRUDOS`) llevan nombre de color y solo los usa variables.css, para
// definir la capa semántica (--acento, --exito, --superficie-papel…), que es lo que usan las
// hojas (web/README.md, «Estilos»). Los demás grupos ya tienen nombre de función (una serie,
// un paso del mapa de calor, un cable) y las hojas los usan tal cual. Contraste comprobado en
// tests/accesibilidad.test.ts, tests/patrones.test.ts y tests/cableado.test.ts.

/** Un color: su valor en el tema claro y en el oscuro (sin oscuro, vale lo mismo en los dos). */
export type Color = { readonly claro: string; readonly oscuro?: string };

type Grupo = {
  /** Comentario que lo precede en variables.css. */
  readonly nota?: string;
  readonly colores: Readonly<Record<string, Color & { readonly nota?: string }>>;
};

/** Los grupos de la paleta, en el orden en que van en variables.css. */
export const GRUPOS_PALETA = {
  tonos: {
    nota: "Tonos crudos: solo los usa esta hoja, para la capa semántica de más abajo.",
    colores: {
      fondo: { claro: "#efe7d6", oscuro: "#15120e" },
      papel: { claro: "#fbf6ea", oscuro: "#1f1b15" },
      hundido: { claro: "#e6dcc6", oscuro: "#292319" },
      elevado: { claro: "#fffaf0", oscuro: "#27221a" },
      tinta: { claro: "#2a2118", oscuro: "#efe6d4" },
      suave: { claro: "#65553f", oscuro: "#b6a88f" },
      borde: { claro: "#d8cbb0", oscuro: "#3b3329" },
      "borde-campo": {
        claro: "#8a785c",
        oscuro: "#8f8270",
        nota: "Borde de campos y botones: 3:1 sobre papel, fondo y ámbar claro (WCAG 1.4.11).",
      },
      musgo: { claro: "#435a2e", oscuro: "#adc78c", nota: "Musgo: solo acción y «en consigna»." },
      "musgo-claro": { claro: "#e1e5cc", oscuro: "#2b3820" },
      "sobre-musgo": {
        claro: "#fbf6ea",
        oscuro: "#141a0e",
        nota: "Texto sobre fondo musgo (botón principal, rango activo, «Saltar al contenido»).",
      },
      sepia: { claro: "#7d3c17", oscuro: "#e8ab7f", nota: "Sepia: enlaces y anillo de foco." },
      ambar: { claro: "#87500f", oscuro: "#e8ae5f", nota: "Contraste de texto comprobado (AA, 4,5:1)." },
      "ambar-claro": { claro: "#f3e2c2", oscuro: "#3e2c13" },
      rojo: { claro: "#9b3122", oscuro: "#f2957f" },
      "rojo-claro": { claro: "#f4d9cd", oscuro: "#47211a" },
      azul: { claro: "#2c5c75", oscuro: "#8ec3dc", nota: "Azul: información (una versión nueva, un aviso que se va solo)." },
      "azul-claro": { claro: "#dde7e8", oscuro: "#1b3240" },
    },
  },
  series: {
    nota:
      "Un color por magnitud (humedad azul, CO₂ ocre, temperatura teja, VPD violeta): el mismo en la tesela, la " +
      "gráfica, la línea de vida y el icono. Solo para esa magnitud; 3:1 sobre papel y sobre lo hundido.",
    colores: {
      "serie-hr": { claro: "#2b6987", oscuro: "#77badb" },
      "serie-co2": { claro: "#7c5c14", oscuro: "#d8b46a" },
      "serie-temp": { claro: "#a8412a", oscuro: "#f09574" },
      "serie-vpd": { claro: "#6b4a8e", oscuro: "#bea5e4" },
    },
  },
  categorias: {
    nota:
      "Categorías: lo que no es una magnitud y necesita un color por elemento (una caja en el explorador, un " +
      "cultivo al comparar, una especie apilada, un tipo de evento del calendario). Tonos distintos de los de las " +
      "magnitudes, para no confundirlos; siempre con trazo, icono o texto además del color. 3:1 sobre papel.",
    colores: {
      "categoria-1": { claro: "#22685f", oscuro: "#72c6b9" },
      "categoria-2": { claro: "#93315a", oscuro: "#eb93b8" },
      "categoria-3": { claro: "#4a5a6f", oscuro: "#a9b7c8" },
      "categoria-4": { claro: "#5b6516", oscuro: "#bdc867" },
    },
  },
  calor: {
    nota:
      "Mapa de calor (componentes/patrones.css): un solo tono en cinco pasos, del valor más bajo al más alto. " +
      "Cada paso se distingue del anterior (y el primero del papel) por luminosidad, no por tono, así que se lee " +
      "igual con daltonismo; el último lleva texto del color del papel encima. Comprobado en tests/patrones.test.ts.",
    colores: {
      "calor-1": { claro: "#c6dce7", oscuro: "#27414f" },
      "calor-2": { claro: "#9cc0d2", oscuro: "#30627a" },
      "calor-3": { claro: "#6ca3be", oscuro: "#4588a7" },
      "calor-4": { claro: "#3d7c9b", oscuro: "#78b4d2" },
      "calor-5": { claro: "#1c4f6b", oscuro: "#bfe0f1" },
    },
  },
  cables: {
    nota:
      "Cables de los esquemas de /referencia/cableado: 3:1 sobre papel (tests/cableado.test.ts). Los valores claros son " +
      "también el respaldo de los SVG de docs/esquemas/.",
    colores: {
      "cable-rojo": { claro: "#c0392b", oscuro: "#f0705f" },
      "cable-negro": { claro: "#2b2721", oscuro: "#d8d2c4" },
      "cable-naranja": { claro: "#b85a0b", oscuro: "#f0a04b" },
      "cable-azul": { claro: "#2563a8", oscuro: "#7ab3ee" },
      "cable-amarillo": { claro: "#8f7400", oscuro: "#e6cf4d" },
      "cable-verde": { claro: "#2e7d4f", oscuro: "#7fcf9b" },
      "cable-violeta": { claro: "#7a4ea3", oscuro: "#c3a1e6" },
      "cable-gris": { claro: "#6f675b", oscuro: "#a89f90" },
      "cable-marron": { claro: "#7a4a2b", oscuro: "#c99672" },
    },
  },
  etiquetas: {
    nota:
      "Etiquetas con QR (componentes/etiquetas.css): papel blanco y tinta negra en los dos temas, sin par oscuro. " +
      "Un QR invertido (claro sobre oscuro) no lo leen todos los móviles, y la hoja es una vista previa de lo que " +
      "sale de la impresora.",
    colores: {
      "etiqueta-papel": { claro: "#fff" },
      "etiqueta-tinta": { claro: "#000" },
    },
  },
} as const satisfies Record<string, Grupo>;

type Grupos = typeof GRUPOS_PALETA;
/** Nombre de un color de la paleta (sin `--`). */
export type NombreColor = { [G in keyof Grupos]: keyof Grupos[G]["colores"] }[keyof Grupos] & string;

/** Todos los colores de la paleta, por nombre. */
export const PALETA = Object.fromEntries(
  Object.values(GRUPOS_PALETA).flatMap((g) => Object.entries(g.colores)),
) as Record<NombreColor, Color>;

/** Los tonos con nombre de color: fuera de variables.css no se usan (tests/paleta.test.ts). */
export const TONOS_CRUDOS = Object.keys(GRUPOS_PALETA.tonos.colores) as NombreColor[];

/** Valor de un color en un tema. */
export const valorEn = (nombre: NombreColor, tema: "claro" | "oscuro"): string => {
  const c = PALETA[nombre];
  return tema === "oscuro" ? (c.oscuro ?? c.claro) : c.claro;
};

// --- Bloques de variables.css -------------------------------------------------------------

/** Marcas que delimitan cada bloque generado en variables.css. */
export const MARCAS_PALETA = {
  inicio: "/* Paleta (src/lib/paleta.ts). La escribe `npm run paleta`: no se edita a mano. */",
  fin: "/* Fin de la paleta. */",
} as const;

/** Parte un comentario en líneas de 96 columnas como mucho, con la sangría dada. */
function comentario(texto: string, sangria: string): string[] {
  const lineas: string[] = [];
  let actual = "/*";
  for (const palabra of texto.split(" ")) {
    if (`${sangria}${actual} ${palabra}`.length > 93 && actual.trim() !== "/*") {
      lineas.push(actual);
      actual = "  ";
    }
    actual += ` ${palabra}`;
  }
  lineas.push(`${actual} */`);
  return lineas.map((l) => `${sangria}${l}`);
}

/**
 * Las líneas de cada bloque de paleta: `claro`, el del primer `:root` (el tema claro y el
 * respaldo de los navegadores sin light-dark()), y `temas`, el de dentro de @supports, con el
 * par claro/oscuro de los colores que lo tienen.
 */
export function bloquesPaleta(): { claro: string; temas: string } {
  const claro: string[] = [];
  const temas: string[] = [];
  for (const grupo of Object.values(GRUPOS_PALETA) as Grupo[]) {
    if (grupo.nota) claro.push(...comentario(grupo.nota, "  "));
    for (const [nombre, c] of Object.entries(grupo.colores)) {
      if (c.nota) claro.push(...comentario(c.nota, "  "));
      claro.push(`  --${nombre}: ${c.claro};`);
      if (c.oscuro) temas.push(`    --${nombre}: light-dark(${c.claro}, ${c.oscuro});`);
    }
  }
  const envolver = (lineas: string[], sangria: string) =>
    [`${sangria}${MARCAS_PALETA.inicio}`, ...lineas, `${sangria}${MARCAS_PALETA.fin}`].join("\n");
  return { claro: envolver(claro, "  "), temas: envolver(temas, "    ") };
}

/** variables.css con sus dos bloques de paleta al día. Falla si no encuentra las marcas. */
export function variablesConPaleta(css: string): string {
  const { claro, temas } = bloquesPaleta();
  const inicio = MARCAS_PALETA.inicio.replace(/[.*+?^${}()|[\]\\`]/g, "\\$&");
  const fin = MARCAS_PALETA.fin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bloque = new RegExp(`[ ]*${inicio}[\\s\\S]*?${fin}`, "g");
  const encontrados = css.match(bloque) ?? [];
  if (encontrados.length !== 2) throw new Error(`variables.css debe tener 2 bloques de paleta y tiene ${encontrados.length}`);
  let i = 0;
  return css.replace(bloque, () => (i++ === 0 ? claro : temas));
}
