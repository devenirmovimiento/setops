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
      fondo: { claro: "#f4f1ea", oscuro: "#171613" },
      papel: { claro: "#fffdf8", oscuro: "#211f1b" },
      tinta: { claro: "#2b2721", oscuro: "#ece7dc" },
      suave: { claro: "#6f675b", oscuro: "#a89f90" },
      borde: { claro: "#ddd5c6", oscuro: "#3a362f" },
      "borde-campo": {
        claro: "#8a8070",
        oscuro: "#8a8172",
        nota: "Borde de campos y botones: 3:1 sobre papel, fondo y ámbar claro (WCAG 1.4.11).",
      },
      musgo: { claro: "#4d6b3c", oscuro: "#9cc083" },
      "musgo-claro": { claro: "#e3ecd9", oscuro: "#2a3a22" },
      "sobre-musgo": {
        claro: "#fff",
        oscuro: "#14180f",
        nota: "Texto sobre fondo musgo (botón principal, rango activo, «Saltar al contenido»).",
      },
      ambar: { claro: "#8c5316", oscuro: "#e0a55c", nota: "Contraste de texto comprobado (AA, 4,5:1)." },
      "ambar-claro": { claro: "#f6e7d2", oscuro: "#3d2c14" },
      rojo: { claro: "#a23b2a", oscuro: "#f0907f" },
      "rojo-claro": { claro: "#f5ddd7", oscuro: "#45211b" },
    },
  },
  series: {
    nota: "Series de las gráficas, una por magnitud: 3:1 sobre papel.",
    colores: {
      "serie-hr": { claro: "#2f6f8f", oscuro: "#6fb3d6" },
      "serie-co2": { claro: "#6b5a3c", oscuro: "#c9b48a" },
      "serie-temp": { claro: "#a3452a", oscuro: "#ef8f6f" },
      "serie-vpd": { claro: "#6a4c93", oscuro: "#b9a0e0" },
    },
  },
  calor: {
    nota:
      "Mapa de calor (componentes/patrones.css): un solo tono en cinco pasos, del valor más bajo al más alto. " +
      "Cada paso se distingue del anterior (y el primero del papel) por luminosidad, no por tono, así que se lee " +
      "igual con daltonismo; el último lleva texto del color del papel encima. Comprobado en tests/patrones.test.ts.",
    colores: {
      "calor-1": { claro: "#cbdfe9", oscuro: "#27414f" },
      "calor-2": { claro: "#a2c5d6", oscuro: "#30627a" },
      "calor-3": { claro: "#6ca3be", oscuro: "#4588a7" },
      "calor-4": { claro: "#3d7c9b", oscuro: "#78b4d2" },
      "calor-5": { claro: "#1c4f6b", oscuro: "#bfe0f1" },
    },
  },
  cables: {
    nota:
      "Cables de los esquemas de /cableado: 3:1 sobre papel (tests/cableado.test.ts). Los valores claros son " +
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
