// Auditoría automática de accesibilidad sobre el HTML que sirve la web (`npm run test:e2e`,
// accesibilidad.e2e.ts). Dos capas, las dos sin navegador:
//
// 1. axe-core (el motor de reglas de Deque, dependencia de desarrollo, MPL-2.0) sobre un DOM
//    simulado con jsdom. Sin navegador no hay estilos calculados: el contraste de color no se
//    mide aquí (lo miden tests/accesibilidad.test.ts y tests/escalas.test.ts sobre las variables).
// 2. Reglas propias que axe no tiene o tiene en desuso: `id` únicos, referencias por `id` que
//    existen, un solo `h1`, títulos sin saltos y tablas con cabeceras.
//
// Se pasa el HTML del servidor, sin hidratar: es lo que recibe un lector de pantalla antes de que
// cargue JavaScript, y lo que se ve si no carga. Lo que solo pinta el cliente (los modales) lo
// mira la parte con Chromium de accesibilidad.e2e.ts, si hay navegador.

import axe from "axe-core";
import { JSDOM } from "jsdom";

/** Un fallo, listo para leerlo en la salida de la prueba. */
export interface Fallo {
  regla: string;
  impacto: string;
  descripcion: string;
  /** Hasta tres selectores o fragmentos de HTML de los elementos que fallan. */
  donde: string[];
}

/**
 * Las reglas que se exigen siempre, sea cual sea el impacto que les dé axe (varias son de
 * «buenas prácticas», con impacto moderado): el mínimo de la hoja de ruta.
 */
export const REGLAS_EXIGIDAS = [
  // Nombres accesibles de botones, enlaces y campos.
  "button-name",
  "link-name",
  "input-button-name",
  "label",
  "select-name",
  "aria-input-field-name",
  "aria-toggle-field-name",
  "summary-name",
  "form-field-multiple-labels",
  // Títulos.
  "page-has-heading-one",
  "heading-order",
  "empty-heading",
  // Regiones y puntos de referencia.
  "landmark-one-main",
  "landmark-no-duplicate-main",
  "landmark-main-is-top-level",
  "landmark-unique",
  "region",
  // ARIA.
  "aria-valid-attr",
  "aria-valid-attr-value",
  "aria-allowed-attr",
  "aria-required-attr",
  "aria-required-children",
  "aria-required-parent",
  "aria-roles",
  "aria-hidden-focus",
  "duplicate-id-aria",
  // Tablas.
  "th-has-data-cells",
  "td-headers-attr",
  "empty-table-header",
  // Imágenes y SVG.
  "image-alt",
  "svg-img-alt",
  "role-img-alt",
  "input-image-alt",
  // Idioma del documento.
  "html-has-lang",
  "html-lang-valid",
  "valid-lang",
] as const;

/**
 * Reglas apagadas, con su motivo:
 * - `color-contrast`, `color-contrast-enhanced`, `link-in-text-block`: necesitan estilos
 *   calculados, que jsdom no tiene. El contraste lo comprueba tests/accesibilidad.test.ts.
 * - `target-size`: necesita medir cajas; lo comprueba acciones-rapidas.e2e.ts en el móvil.
 * - `scrollable-region-focusable`: sin estilos, jsdom no sabe qué se desplaza.
 */
const REGLAS_APAGADAS = ["color-contrast", "color-contrast-enhanced", "link-in-text-block", "target-size", "scrollable-region-focusable"];

/** Atributos cuyo valor es una lista de `id` que tienen que existir en el documento. */
const ATRIBUTOS_REFERENCIA = ["aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "aria-activedescendant", "aria-errormessage", "aria-details", "for", "list", "form"];

/** Reglas propias sobre el documento: lo que axe no tiene o tiene en desuso. */
export function reglasPropias(doc: Document): Fallo[] {
  const fallos: Fallo[] = [];
  const ids = new Map<string, number>();
  for (const el of doc.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  const repetidos = [...ids].filter(([, n]) => n > 1).map(([id, n]) => `#${id} (${n} veces)`);
  if (repetidos.length) fallos.push({ regla: "propia:id-unico", impacto: "serious", descripcion: "Hay id repetidos", donde: repetidos.slice(0, 5) });

  const rotas: string[] = [];
  for (const atributo of ATRIBUTOS_REFERENCIA) {
    for (const el of doc.querySelectorAll(`[${atributo}]`)) {
      // `for` solo en <label> y <output>; `list` en <input>; `form` en controles.
      if (atributo === "for" && !["LABEL", "OUTPUT"].includes(el.tagName)) continue;
      const valor = el.getAttribute(atributo)!.trim();
      if (!valor) continue;
      for (const id of valor.split(/\s+/)) if (!ids.has(id)) rotas.push(`${el.tagName.toLowerCase()}[${atributo}="${valor}"] → #${id}`);
    }
  }
  if (rotas.length) fallos.push({ regla: "propia:referencia-id", impacto: "serious", descripcion: "Referencias a id que no existen", donde: rotas.slice(0, 5) });

  const h1 = doc.querySelectorAll("h1").length;
  if (h1 !== 1) fallos.push({ regla: "propia:un-h1", impacto: "moderate", descripcion: `La página tiene ${h1} h1 (debe tener uno)`, donde: [] });

  // Títulos en el orden del documento: ninguno salta más de un nivel respecto al anterior.
  const saltos: string[] = [];
  let anterior = 0;
  for (const t of doc.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const nivel = Number(t.tagName[1]);
    if (anterior > 0 && nivel > anterior + 1) saltos.push(`h${anterior} → h${nivel} «${(t.textContent ?? "").trim().slice(0, 50)}»`);
    anterior = nivel;
  }
  if (saltos.length) fallos.push({ regla: "propia:titulos-sin-saltos", impacto: "moderate", descripcion: "Saltos en la jerarquía de títulos", donde: saltos.slice(0, 5) });

  const sinCabecera: string[] = [];
  for (const tabla of doc.querySelectorAll("table")) {
    if (tabla.getAttribute("role") === "presentation" || tabla.getAttribute("role") === "none") continue;
    if (!tabla.querySelector("th")) sinCabecera.push((tabla.outerHTML ?? "").slice(0, 80));
  }
  if (sinCabecera.length) fallos.push({ regla: "propia:tabla-con-cabeceras", impacto: "serious", descripcion: "Tablas sin celdas de cabecera", donde: sinCabecera.slice(0, 3) });

  return fallos;
}

/** ¿Es grave? Lo que axe marca serio o crítico, las reglas exigidas y todas las propias. */
export function esGrave(f: Fallo): boolean {
  return f.regla.startsWith("propia:") || f.impacto === "serious" || f.impacto === "critical" || (REGLAS_EXIGIDAS as readonly string[]).includes(f.regla);
}

/** Opciones de `axe.run`: WCAG 2.2 A y AA y las buenas prácticas, sin las reglas apagadas. */
export const OPCIONES_AXE: axe.RunOptions = {
  runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"] },
  rules: Object.fromEntries(REGLAS_APAGADAS.map((r) => [r, { enabled: false }])),
  resultTypes: ["violations"],
};

/** Pasa axe y las reglas propias por un HTML completo. Devuelve todos los fallos (graves o no). */
export async function auditarHtml(html: string, url: string): Promise<Fallo[]> {
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  try {
    const ventana = dom.window as unknown as Window & { eval: (s: string) => unknown; axe: typeof axe };
    ventana.eval(axe.source);
    const resultado = await ventana.axe.run(ventana.document, OPCIONES_AXE);
    const fallos: Fallo[] = resultado.violations.map((v) => ({
      regla: v.id,
      impacto: v.impact ?? "minor",
      descripcion: v.help,
      donde: v.nodes.slice(0, 3).map((n) => String(n.target.join(" "))),
    }));
    return [...fallos, ...reglasPropias(ventana.document)];
  } finally {
    dom.window.close();
  }
}

/** Los fallos, uno por línea, para el mensaje de la prueba. */
export function describirFallos(fallos: Fallo[]): string {
  return fallos.map((f) => `- [${f.impacto}] ${f.regla}: ${f.descripcion}${f.donde.length ? `\n    ${f.donde.join("\n    ")}` : ""}`).join("\n");
}
