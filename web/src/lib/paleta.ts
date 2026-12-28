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
    nota:
      "Tonos crudos: solo los usa esta hoja, para la capa semántica de más abajo. Son los del panel de Home " +
      "Assistant (su tema por defecto, claro y oscuro), para que la web y la app de Home Assistant se vean igual; los " +
      "que llevan texto encima están oscurecidos (o aclarados en oscuro) lo justo para el contraste AA.",
    colores: {
      fondo: { claro: "#fafafa", oscuro: "#111111" },
      papel: { claro: "#ffffff", oscuro: "#1c1c1c" },
      hundido: { claro: "#f2f2f2", oscuro: "#282828" },
      elevado: { claro: "#ffffff", oscuro: "#242424" },
      tinta: { claro: "#141414", oscuro: "#e1e1e1" },
      suave: { claro: "#5e5e5e", oscuro: "#9b9b9b" },
      borde: { claro: "#e0e0e0", oscuro: "#333333" },
      "borde-campo": {
        claro: "#858585",
        oscuro: "#7a7a7a",
        nota: "Borde de campos y botones: 3:1 sobre papel, fondo y ámbar claro (WCAG 1.4.11).",
      },
      primario: {
        claro: "#006f99",
        oscuro: "#37c8fd",
        nota: "Primario: el azul de Home Assistant (#009ac7), más oscuro en claro para el texto blanco encima. Acción y «en consigna».",
      },
      "primario-claro": { claro: "#dff3fc", oscuro: "#002e3e" },
      "sobre-primario": {
        claro: "#ffffff",
        oscuro: "#002e3e",
        nota: "Texto sobre fondo primario (botón principal, rango activo, «Saltar al contenido»).",
      },
      vinculo: { claro: "#00668c", oscuro: "#6fd6ff", nota: "Vínculo: enlaces y anillo de foco." },
      verde: { claro: "#2e7d32", oscuro: "#81c784", nota: "Verde: lo que va bien (el éxito de Home Assistant, #43a047)." },
      "verde-claro": { claro: "#e8f5e9", oscuro: "#1b3a1d" },
      ambar: { claro: "#8a5300", oscuro: "#ffb74d", nota: "Contraste de texto comprobado (AA, 4,5:1)." },
      "ambar-claro": { claro: "#fff3dc", oscuro: "#3a2a00" },
      rojo: { claro: "#c62828", oscuro: "#ff8a80" },
      "rojo-claro": { claro: "#fdecea", oscuro: "#3d1a17" },
      azul: { claro: "#0270a8", oscuro: "#6cc4f5", nota: "Azul: información (una versión nueva, un aviso que se va solo)." },
      "azul-claro": { claro: "#e1f2fc", oscuro: "#0d2a3a" },
      "icono-fondo": {
        claro: "#435a2e",
        oscuro: "#adc78c",
        nota: "Icono: los tres colores del icono de setops (src/lib/icono.ts), el fondo musgo, el sombrero ámbar y el pie de papel. Solo el icono.",
      },
      "icono-sombrero": { claro: "#87500f", oscuro: "#e8ae5f" },
      "icono-pie": { claro: "#fbf6ea", oscuro: "#1f1b15" },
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
  luces: {
    nota:
      "Un color por tipo de luz (src/lib/tipos-luz.ts): el que se ve encendida, para distinguirlas en el esquema de la " +
      "caja, en su lista y en su uso. Siempre con su nombre al lado. 3:1 sobre papel y sobre lo hundido.",
    colores: {
      "luz-azul": { claro: "#1f4fd8", oscuro: "#8fb0ff" },
      "luz-roja": { claro: "#c4183c", oscuro: "#ff8099" },
      "luz-calida": { claro: "#a35a00", oscuro: "#ffc163" },
      "luz-fria": { claro: "#4a6f92", oscuro: "#cfe4ff" },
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
