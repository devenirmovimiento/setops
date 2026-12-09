// Modo manual de las cuatro salidas de siempre tal como lo define docs/api.md («GET /api/manual
// y PUT /api/manual» y «Modo manual» en las salvaguardas). La autoridad es el firmware
// (lib/setops_core/src/manual.h y api.cpp); esta copia la usan el simulador y la web para no
// enviar lo que la estación va a rechazar y para decir qué está a mano.

import {
  IDS_ACTUADOR,
  MODOS_MANUAL,
  nombreSalida,
  type CambioManual,
  type DetalleError,
  type EstadoEstacion,
  type IdActuador,
  type ModoManual,
  type ModosManual,
} from "./tipos";

/** Todas en `auto`: como arranca la placa (el modo manual vive en RAM). */
export const MANUAL_DE_ARRANQUE: ModosManual = {
  atomizador_a: "auto",
  atomizador_b: "auto",
  ventilador: "auto",
  calentador: "auto",
};

export function esModoManual(v: unknown): v is ModoManual {
  return typeof v === "string" && (MODOS_MANUAL as readonly string[]).includes(v);
}

/** Lo que se ve en el selector de cada salida. */
export const TEXTOS_MODO: Record<ModoManual, string> = {
  auto: "Auto",
  encendido: "Encendido",
  apagado: "Apagado",
};

export type ResultadoManual = { ok: true; cambio: CambioManual } | { ok: false; detalles: DetalleError[] };

/**
 * Valida el cuerpo de `PUT /api/manual`: al menos una de las cuatro de siempre, cada una con
 * `auto`, `encendido` o `apagado`, y ningún otro campo. Mismos motivos que el firmware.
 */
export function validarManual(cuerpo: unknown): ResultadoManual {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const cambio: CambioManual = {};
  for (const [campo, valor] of Object.entries(cuerpo)) {
    if (!(IDS_ACTUADOR as readonly string[]).includes(campo)) {
      detalles.push({ campo, motivo: "campo desconocido" });
    } else if (!esModoManual(valor)) {
      detalles.push({ campo, motivo: "debe ser auto, encendido o apagado" });
    } else {
      cambio[campo as IdActuador] = valor;
    }
  }
  // Como `leer_manual` en api.cpp: sin ninguna de las cuatro (y sin otro error), qué falta.
  if (Object.keys(cambio).length === 0 && detalles.length === 0) {
    detalles.push({ campo: IDS_ACTUADOR.join(", "), motivo: "falta al menos uno" });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, cambio };
}

/** Una salida que no está en `auto`. */
export interface SalidaEnManual {
  id: IdActuador;
  nombre: string;
  modo: Exclude<ModoManual, "auto">;
}

/** Las salidas que el último estado dice que están a mano, en el orden de siempre. Sin grupo `manual`, ninguna. */
export function salidasEnManual(estado: Pick<EstadoEstacion, "manual"> | null | undefined): SalidaEnManual[] {
  const manual = estado?.manual;
  if (!manual) return [];
  return IDS_ACTUADOR.flatMap((id) => {
    const modo = manual[id];
    return modo === "encendido" || modo === "apagado" ? [{ id, nombre: nombreSalida(id), modo }] : [];
  });
}

/** «Calentador encendido a mano, Ventilador apagado a mano»; vacío si no hay ninguna. */
export function resumenManual(salidas: readonly SalidaEnManual[]): string {
  return salidas.map((s) => `${s.nombre} ${s.modo} a mano`).join(", ");
}

/**
 * Lo único que apaga una salida encendida a mano (docs/api.md, «Modo manual»): el SHT45 caído
 * (atomizadores y calentador), el depósito sin agua (atomizadores) y la pausa de mantenimiento.
 */
export function loQueLaApaga(id: IdActuador): string {
  if (id === "atomizador_a" || id === "atomizador_b") return "el SHT45 caído, el depósito sin agua o una pausa de mantenimiento";
  if (id === "calentador") return "el SHT45 caído o una pausa de mantenimiento";
  return "una pausa de mantenimiento";
}

/** Lo que se le dice a la persona al cambiar el modo de una salida. */
export function fraseModo(id: IdActuador, modo: ModoManual): string {
  const nombre = nombreSalida(id);
  switch (modo) {
    case "auto":
      return `${nombre} vuelve a automático: la caja decide desde apagado, con sus consignas`;
    case "encendido":
      return `${nombre} queda encendido a mano y no se apaga solo por tiempo; solo lo para ${loQueLaApaga(id)}`;
    case "apagado":
      return `${nombre} queda apagado a mano hasta que lo vuelvas a automático`;
  }
}
