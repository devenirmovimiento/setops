// Motivos del cierre de un cultivo (src/lib/cultivos.ts, `cerrarCultivo`). Aparte, sin base
// de datos, porque también los usa el formulario de cierre en el navegador. Cada tipo de cultivo
// (src/lib/tipo-cultivo.ts) ofrece los suyos y nombra los comunes con sus palabras.
//
// Una planta de colección no acaba en cosecha: se cierra cuando deja de estar en la colección.
// Sus motivos son los mismos valores guardados (`cultivos.cierre_motivo` lleva un CHECK), dichos
// de otro modo: `trasplantado` es que sale de la caja y sigue en otro sitio; `terminado`, que se
// regaló, se vendió o se cambió; `agotado`, que murió.

import { TIPO_POR_DEFECTO, seCosecha, vocabulario, type TipoCultivo } from "./tipo-cultivo";

/** Por qué se cierra un cultivo. */
export type MotivoCierre = "terminado" | "agotado" | "contaminado" | "plaga" | "espigado" | "trasplantado" | "otro";

/** El motivo en corto, para fichas y tablas, con las palabras de las setas. */
const CORTOS: Record<MotivoCierre, string> = {
  terminado: "terminado",
  agotado: "agotado",
  contaminado: "contaminado",
  plaga: "plaga",
  espigado: "espigado",
  trasplantado: "trasplantado",
  otro: "otro motivo",
};

/** Los que se ofrecen al cerrar un cultivo de cada tipo, en orden. */
const MOTIVOS_DE_TIPO: Record<TipoCultivo, readonly MotivoCierre[]> = {
  seta: ["terminado", "agotado", "contaminado", "otro"],
  planta: ["terminado", "agotado", "espigado", "plaga", "contaminado", "trasplantado", "otro"],
  brotes: ["terminado", "agotado", "plaga", "contaminado", "trasplantado", "otro"],
  propagacion: ["terminado", "trasplantado", "agotado", "plaga", "contaminado", "otro"],
  coleccion: ["trasplantado", "terminado", "agotado", "plaga", "contaminado", "otro"],
};

/** El motivo que sale elegido al cerrar un cultivo de ese tipo: el primero de los suyos. */
export function motivoPorDefecto(tipo: TipoCultivo = TIPO_POR_DEFECTO): MotivoCierre {
  return seCosecha(tipo) ? "terminado" : MOTIVOS_DE_TIPO[tipo][0];
}

/**
 * Todos los motivos con las palabras del tipo de cultivo: «ya no da más oleadas» y «Contaminado»
 * en setas, «ya no da más cortes» y «Enfermo» en plantas. Sin tipo, los de setas.
 */
export function motivosCierre(tipo: TipoCultivo = TIPO_POR_DEFECTO): Record<MotivoCierre, string> {
  if (!seCosecha(tipo)) {
    return {
      terminado: "Regalada, vendida o cambiada",
      agotado: "Muerta: no ha salido adelante",
      contaminado: "Enferma: hongos, moho o podredumbre",
      plaga: "Plaga",
      espigado: "Espigada: subió a flor",
      trasplantado: "Sale de la caja: sigue en otro sitio",
      otro: "Otro motivo",
    };
  }
  return {
    terminado: "Terminado: dio lo que se esperaba",
    agotado: `Agotado: ya no da más ${vocabulario(tipo).tanda.plural}`,
    contaminado: tipo === "seta" ? "Contaminado" : "Enfermo: hongos, moho o podredumbre",
    plaga: "Plaga",
    espigado: "Espigado: subió a flor",
    trasplantado: "Trasplantado: sigue fuera de la caja",
    otro: "Otro motivo",
  };
}

/** Los motivos que se ofrecen para un tipo y, si no está entre ellos, el que ya tenía (`actual`). */
export function motivosOfrecidos(tipo: TipoCultivo = TIPO_POR_DEFECTO, actual?: string | null): { motivo: MotivoCierre; texto: string }[] {
  const textos = motivosCierre(tipo);
  const lista = MOTIVOS_DE_TIPO[tipo];
  const conActual = esMotivoCierre(actual) && !lista.includes(actual) ? [...lista, actual] : lista;
  return conActual.map((motivo) => ({ motivo, texto: textos[motivo] }));
}

/** El motivo en corto, para fichas y tablas: «contaminado» en setas, «enfermo» en los demás tipos. */
export function motivoCorto(motivo: MotivoCierre, tipo: TipoCultivo = TIPO_POR_DEFECTO): string {
  if (!seCosecha(tipo)) {
    if (motivo === "terminado") return "ya no está en la colección";
    if (motivo === "agotado") return "muerta";
    if (motivo === "trasplantado") return "fuera de la caja";
  }
  return motivo === "contaminado" && tipo !== "seta" ? "enfermo" : CORTOS[motivo];
}

export function esMotivoCierre(v: unknown): v is MotivoCierre {
  return typeof v === "string" && Object.hasOwn(CORTOS, v);
}

/** Lo que se dice al cerrar un cultivo: el motivo y la valoración, los dos opcionales. */
export interface DatosCierre {
  motivo?: MotivoCierre | null;
  valoracion?: string;
}
