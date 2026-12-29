// Luces a mano tal como las define docs/api.md («GET /api/luces y PUT /api/luces»): encender o apagar
// una luz un tiempo, para revisar el cultivo o fotografiarlo, y que vuelva sola a su horario. La
// autoridad es el firmware (lib/setops_core/src/luces_a_mano.h y api.cpp); esta copia la usan el
// simulador y la web.

import { duracion } from "../duracion";
import { esModoManual } from "./manual";
import { enMinuscula, nombreSalida, type CambioLuces, type DetalleError, type EstadoEstacion, type LucesAMano, type ModoManual } from "./tipos";

/** Rango de `duracion_s`: como mucho 20 h, el tope que ya tiene la luz. Sin decirla, el máximo. */
export const LUZ_A_MANO_S = [10, 72_000] as const;
/** Rango de `brillo_pct`; solo cuenta en las luces que se regulan por PWM. */
export const LUZ_A_MANO_BRILLO = [1, 100] as const;

/** Cuánto tiempo ofrece la web. La última, «hasta que lo cambies», es el máximo. */
export const DURACIONES_LUZ: readonly { s: number; texto: string }[] = [
  { s: 300, texto: "5 minutos" },
  { s: 900, texto: "15 minutos" },
  { s: 1_800, texto: "30 minutos" },
  { s: 3_600, texto: "1 hora" },
  { s: 7_200, texto: "2 horas" },
  { s: 14_400, texto: "4 horas" },
  { s: 72_000, texto: "Hasta que lo cambie (20 h como mucho)" },
];
export const DURACION_LUZ_S = 900;

/** Lo que se ve en los botones de cada luz. */
export const TEXTOS_LUZ: Record<ModoManual, string> = { auto: "Su horario", encendido: "Encender", apagado: "Apagar" };

export type ResultadoLuces = { ok: true; cambio: CambioLuces } | { ok: false; detalles: DetalleError[] };

/** Valida el cuerpo de `PUT /api/luces` para una caja con esas luces. Mismos motivos que el firmware. */
export function validarLuces(cuerpo: unknown, luces: readonly string[]): ResultadoLuces {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const cambio: CambioLuces = {};
  const entero = (campo: string, v: unknown, [min, max]: readonly [number, number]): number | undefined => {
    if (typeof v !== "number" || !Number.isInteger(v)) detalles.push({ campo, motivo: "debe ser un número entero" });
    else if (v < min || v > max) detalles.push({ campo, motivo: `debe estar entre ${min} y ${max}` });
    else return v;
  };
  for (const [id, valor] of Object.entries(cuerpo)) {
    if (!luces.includes(id)) {
      detalles.push({ campo: id, motivo: "no es una luz de esta caja" });
      continue;
    }
    if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
      detalles.push({ campo: id, motivo: "debe ser un objeto con su modo" });
      continue;
    }
    const { modo, ...resto } = valor as Record<string, unknown>;
    if (!esModoManual(modo)) {
      detalles.push({ campo: `${id}.modo`, motivo: "debe ser auto, encendido o apagado" });
      continue;
    }
    const suya: CambioLuces[string] = { modo };
    for (const [nombre, v] of Object.entries(resto)) {
      const campo = `${id}.${nombre}`;
      if (nombre === "duracion_s" && modo !== "auto") suya.duracion_s = entero(campo, v, LUZ_A_MANO_S);
      else if (nombre === "brillo_pct" && modo === "encendido") suya.brillo_pct = entero(campo, v, LUZ_A_MANO_BRILLO);
      else detalles.push({ campo, motivo: nombre === "duracion_s" || nombre === "brillo_pct" ? `no va con el modo ${modo}` : "campo desconocido" });
    }
    cambio[id] = suya;
  }
  if (Object.keys(cuerpo).length === 0) detalles.push({ campo: "", motivo: "falta al menos una luz" });
  return detalles.length > 0 ? { ok: false, detalles } : { ok: true, cambio };
}

/** Una luz que no sigue su horario ahora mismo. */
export interface LuzEnManual {
  id: string;
  nombre: string;
  modo: Exclude<ModoManual, "auto">;
  restante_s: number;
}

/** Las luces que el último estado dice que están a mano. Sin el grupo `luces_a_mano`, ninguna. */
export function lucesEnManual(estado: Pick<EstadoEstacion, "luces_a_mano"> | null | undefined): LuzEnManual[] {
  return Object.entries(estado?.luces_a_mano ?? {}).flatMap(([id, l]) =>
    l.modo === "auto" ? [] : [{ id, nombre: nombreSalida(id), modo: l.modo, restante_s: l.restante_s }],
  );
}

/** «encendida» o «apagada». */
const enFemenino = (modo: LuzEnManual["modo"]) => (modo === "encendido" ? "encendida" : "apagada");

/** Lo que falta para que vuelva a su horario, en minutos enteros hacia arriba si pasa de uno. */
export function restoDeLuz(restante_s: number): string {
  return duracion(restante_s > 60 ? Math.ceil(restante_s / 60) * 60 : restante_s);
}

/** «Luz blanca fría encendida a mano (quedan 12 min)». */
export function resumenLuzEnManual(l: LuzEnManual): string {
  return `${l.nombre} ${enFemenino(l.modo)} a mano (quedan ${restoDeLuz(l.restante_s)})`;
}

/**
 * Cómo está una luz, sin su nombre: «Encendida a mano, quedan 12 min» o «Sigue su horario».
 * `frenada`: pedida encendida, pero una salvaguarda la tiene apagada.
 */
export function detalleLuzAMano({ modo, restante_s, frenada = false }: { modo: ModoManual; restante_s: number; frenada?: boolean }): string {
  if (modo === "auto") return "Sigue su horario";
  const como = frenada ? "Pedida a mano, pero sin encender por seguridad" : modo === "encendido" ? "Encendida a mano" : "Apagada a mano";
  return `${como}, quedan ${restoDeLuz(restante_s)}`;
}

/** «Luz azul, luz roja y luz cálida». */
function enumerarLuces(nombres: readonly string[]): string {
  const todos = nombres.map((n, i) => (i === 0 ? n : enMinuscula(n)));
  return todos.length > 1 ? `${todos.slice(0, -1).join(", ")} y ${todos.at(-1)}` : (todos[0] ?? "");
}

/**
 * El resumen de «Luces a mano» sin abrirla: «Todas siguen su horario» o «Luz azul encendida, quedan
 * 12 min». Las que están igual y con lo mismo por delante van juntas.
 */
export function resumenLucesAMano(luces: readonly { nombre: string; modo: ModoManual; restante_s: number }[]): string {
  const grupos = new Map<string, { nombres: string[]; modo: LuzEnManual["modo"]; resto: string }>();
  for (const { nombre, modo, restante_s } of luces) {
    if (modo === "auto") continue;
    const resto = restoDeLuz(restante_s);
    const clave = `${modo} ${resto}`;
    const grupo = grupos.get(clave) ?? { nombres: [], modo, resto };
    grupo.nombres.push(nombre);
    grupos.set(clave, grupo);
  }
  if (grupos.size === 0) return luces.length > 1 ? "Todas siguen su horario" : "Sigue su horario";
  return [...grupos.values()]
    .map(({ nombres, modo, resto }) => {
      const todas = luces.length > 1 && nombres.length === luces.length;
      return `${todas ? "Todas" : enumerarLuces(nombres)} ${enFemenino(modo)}${nombres.length > 1 ? "s" : ""}, quedan ${resto}`;
    })
    .join("; ");
}

/** Lo que se le dice a la persona tras cambiar una o varias luces, con lo que ha respondido la placa. */
export function fraseLuces(cambiadas: readonly string[], luces: LucesAMano): string {
  const varias = cambiadas.length > 1;
  const quienes = enumerarLuces(cambiadas.map(nombreSalida));
  const { modo, restante_s } = luces[cambiadas[0]];
  if (modo === "auto") return `${quienes} ${varias ? "vuelven a su horario" : "vuelve a su horario"}`;
  const s = varias ? "s" : "";
  return `${quienes} ${enFemenino(modo)}${s} a mano durante ${restoDeLuz(restante_s)}; después ${varias ? "vuelven solas a su horario" : "vuelve sola a su horario"}`;
}
