// Qué anunciar a un lector de pantalla tras un refresco automático: solo los avisos y
// alertas que no estaban en el anterior (src/app/componentes/anuncio.tsx).

import type { Alerta } from "./alertas";
import type { Aviso } from "./recolector";

/** Algo que se anuncia una vez cuando aparece. */
export interface Anunciable {
  /** Igual de un refresco a otro mientras siga siendo lo mismo. */
  clave: string;
  /** Lo que se lee al aparecer. */
  texto: string;
}

/** Los elementos de `actuales` cuya clave no estaba en `vistos`, sin repetir clave. */
export function nuevosDesde(vistos: ReadonlySet<string>, actuales: Anunciable[]): Anunciable[] {
  const dados = new Set<string>();
  return actuales.filter((e) => {
    if (vistos.has(e.clave) || dados.has(e.clave)) return false;
    dados.add(e.clave);
    return true;
  });
}

export function anunciablesDeAvisos(avisos: Aviso[]): Anunciable[] {
  return avisos.map((a) => ({ clave: `aviso:${a.clave ?? `${a.tipo}:${a.mensaje}`}`, texto: `Aviso: ${a.mensaje}` }));
}

export function anunciablesDeAlertas(alertas: Pick<Alerta, "id" | "titulo" | "mensaje">[]): Anunciable[] {
  return alertas.map((a) => ({ clave: `alerta:${a.id}`, texto: `Alerta: ${a.titulo}. ${a.mensaje}` }));
}
