// Tabla de conexiones de una caja, sacada de los mismos datos que el esquema.

import { CABLES, VARIANTES, buscarBorne, datosVariante, esquema, type ColorCable, type Variante } from "./datos";

export interface FilaConexion {
  de: string;
  a: string;
  /** Código del cable y su color, como se lee en la tabla: «G-A (verde)». */
  cable: string;
  nota: string;
  etiqueta: string;
  color: ColorCable;
}

function nombreExtremo(e: ReturnType<typeof esquema>, extremo: string): string {
  const encontrado = buscarBorne(e, extremo);
  if (!encontrado) throw new Error(`El extremo ${extremo} no existe en la variante ${e.variante}`);
  const { componente, borne } = encontrado;
  // Las bornas de reparto solo tienen un borne, que se llama como ellas.
  return componente.tipo === "borna" ? componente.nombre : `${componente.nombre} · ${borne.rotulo}`;
}

/** Una fila por cable: de dónde sale, adónde va, qué cable es y qué hay que tener en cuenta. */
export function tablaConexiones(variante: Variante): FilaConexion[] {
  const e = esquema(variante);
  return e.conexiones.map((c) => ({
    de: nombreExtremo(e, c.de),
    a: nombreExtremo(e, c.a),
    cable: `${c.etiqueta} (${CABLES[c.cable]})`,
    nota: c.nota ?? "",
    etiqueta: c.etiqueta,
    color: c.cable,
  }));
}

export const AVISO_PROPUESTA =
  "Propuesta a confirmar con la placa de expansión y los módulos reales antes de cablear: es el cableado propuesto, no uno probado.";

const celda = (texto: string) => texto.replaceAll("|", "\\|");

/** `docs/esquemas/conexiones.md`: las tablas de todas las variantes. */
export function conexionesMarkdown(): string {
  const lineas = [
    "# Conexiones de una caja",
    "",
    "<!-- Archivo generado: no lo edites a mano. La fuente es web/src/lib/cableado/datos.ts",
    "     y se regenera con `npm run esquemas` desde web/. -->",
    "",
    `> **${AVISO_PROPUESTA}** El detalle de la etapa de potencia está en`,
    "> [hardware.md](../hardware.md), «Etapa de potencia y alimentación».",
    "",
    "Archivo **generado** desde `web/src/lib/cableado/datos.ts`. Para cambiarlo, edita esos datos",
    "y ejecuta `npm run esquemas` en `web/`: un test falla si lo versionado no coincide.",
    "",
    "Son esquemas de conexión, no de posición: cada borne del ESP32 va por su GPIO; confirma la",
    "posición con la serigrafía de tu placa. El código de la columna «Cable» es el que lleva",
    "cada cable en el esquema.",
  ];
  for (const v of VARIANTES) {
    const d = datosVariante(v.id);
    lineas.push(
      "",
      `## ${d.nombre}`,
      "",
      d.descripcion,
      "",
      `![Esquema de conexión: ${d.titulo}](${v.id}.svg)`,
      "",
      "| De | A | Cable | Nota |",
      "|---|---|---|---|",
      ...tablaConexiones(v.id).map((f) => `| ${celda(f.de)} | ${celda(f.a)} | ${celda(f.cable)} | ${celda(f.nota)} |`),
    );
  }
  return lineas.join("\n") + "\n";
}
