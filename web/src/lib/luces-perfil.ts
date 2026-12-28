// El brillo de cada tipo de luz que puede llevar un perfil de cultivo (src/lib/perfiles.ts): azul,
// roja, blanca cálida y blanca fría (src/lib/tipos-luz.ts). Solo cuenta en una caja con luces de
// esos tipos y la capacidad `luz_por_canal`: en las demás no hace nada. Las horas son las de la luz
// del perfil o, si no lleva (los de setas no tocan la luz de la caja), unas suyas. Lógica pura: la
// usan los formularios del navegador, el servidor y los tests; quien lo manda a la placa es
// src/lib/luz-caja.ts.

import { RANGOS_LUZ_REGULABLE, leerHoraMinuto, luzDeSalida, textoMinuto } from "./api-estacion/funciones";
import type { DetalleError, FuncionesEstacion, FuncionesParciales, ProgramaLuz } from "./api-estacion/tipos";
import { textoHorarioLuz, validarHorarioLuz, type HorarioLuz, type TramoLuz } from "./horario-luz";
import { DATOS_TIPO_LUZ, TIPOS_LUZ, tipoDeLuz, type TipoLuz } from "./tipos-luz";

/** El brillo de cada tipo, en %; 0, apagada. `tramo`, sus horas; `null`, las de la luz del perfil. */
export type LucesPerfil = Record<TipoLuz, number> & { tramo: TramoLuz | null };

const [BRILLO_MINIMO, BRILLO_MAXIMO] = RANGOS_LUZ_REGULABLE.brillo_pct;

/** Los campos en los formularios de perfil y en los errores. */
export const CAMPOS_LUCES = { encender: "luces.encender_min", apagar: "luces.apagar_min" } as const;
export const campoLuz = (tipo: TipoLuz) => `luces.${tipo}`;

export const AYUDA_LUCES_PERFIL = `Para cajas con luces de varios colores, cada una en su salida. De ${BRILLO_MINIMO} a ${BRILLO_MAXIMO} %; 0 o vacío, apagada. Con los cuatro vacíos no las distingue.`;

export type LecturaLuces = { ok: true; luces: LucesPerfil | null } | { ok: false; detalles: DetalleError[] };

/**
 * Comprueba el reparto con los límites de la placa. `luz` es la del perfil: siempre apagada, no hay
 * reparto que valga; sin horario, el reparto necesita sus horas si enciende algo.
 */
export function validarLucesPerfil(v: unknown, luz: HorarioLuz | null): LecturaLuces {
  if (v === null || v === undefined || luz === "apagada") return { ok: true, luces: null };
  if (typeof v !== "object" || Array.isArray(v)) return { ok: false, detalles: [{ campo: campoLuz("azul"), motivo: "no es un reparto de luz válido" }] };
  const crudo = v as Record<string, unknown>;
  const detalles: DetalleError[] = [];
  const brillos = {} as Record<TipoLuz, number>;
  for (const tipo of TIPOS_LUZ) {
    const n = crudo[tipo];
    if (typeof n === "number" && Number.isInteger(n) && (n === 0 || (n >= BRILLO_MINIMO && n <= BRILLO_MAXIMO))) brillos[tipo] = n;
    else detalles.push({ campo: campoLuz(tipo), motivo: `debe ser 0 o un número entero de ${BRILLO_MINIMO} a ${BRILLO_MAXIMO}` });
  }
  let tramo: TramoLuz | null = null;
  if (crudo.tramo !== null && crudo.tramo !== undefined) {
    const r = validarHorarioLuz(crudo.tramo);
    if (!r.ok) detalles.push(...r.detalles.map((d) => ({ ...d, campo: d.campo.replace(/^luz\.?/, "luces.") })));
    else if (r.luz === "apagada") detalles.push({ campo: CAMPOS_LUCES.encender, motivo: "no es una hora válida" });
    else tramo = r.luz;
  } else if (detalles.length === 0 && luz === null && TIPOS_LUZ.some((t) => brillos[t] > 0)) {
    detalles.push({ campo: CAMPOS_LUCES.encender, motivo: "pon sus horas, o un horario de luz en el perfil" });
  }
  return detalles.length > 0 ? { ok: false, detalles } : { ok: true, luces: { ...brillos, tramo } };
}

/** Lee los campos del formulario: los cuatro brillos vacíos, sin reparto. */
export function leerCamposLuces(texto: (campo: string) => string, luz: HorarioLuz | null): LecturaLuces {
  const escritos = TIPOS_LUZ.map((t) => [t, texto(campoLuz(t)).trim().replace(",", ".")] as const);
  if (escritos.every(([, v]) => v === "")) return { ok: true, luces: null };
  const horas = [texto(CAMPOS_LUCES.encender), texto(CAMPOS_LUCES.apagar)];
  const tramo = horas.every((h) => h.trim() === "") ? null : { encender_min: leerHoraMinuto(horas[0]), apagar_min: leerHoraMinuto(horas[1]) };
  return validarLucesPerfil({ ...Object.fromEntries(escritos.map(([t, v]) => [t, Number(v)])), tramo }, luz);
}

/** Los campos del formulario rellenos con un reparto. */
export function camposDeLuces(luces: LucesPerfil | null | undefined): Record<string, string> {
  return {
    ...Object.fromEntries(TIPOS_LUZ.map((t) => [campoLuz(t), luces ? String(luces[t]) : ""])),
    [CAMPOS_LUCES.encender]: luces?.tramo ? textoMinuto(luces.tramo.encender_min) : "",
    [CAMPOS_LUCES.apagar]: luces?.tramo ? textoMinuto(luces.tramo.apagar_min) : "",
  };
}

export function mismasLuces(a: LucesPerfil | null | undefined, b: LucesPerfil | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return TIPOS_LUZ.every((t) => a[t] === b[t]) && a.tramo?.encender_min === b.tramo?.encender_min && a.tramo?.apagar_min === b.tramo?.apagar_min;
}

/**
 * «azul 60 %, roja 100 %, cálida apagada», de los tipos que se digan (por defecto, los cuatro). Con
 * horas propias, detrás. Si no enciende ninguno, «luces de color apagadas».
 */
export function textoLucesPerfil(luces: LucesPerfil, tipos: readonly TipoLuz[] = TIPOS_LUZ): string {
  if (tipos.every((t) => luces[t] === 0)) return "luces de color apagadas";
  const brillos = tipos.map((t) => `${DATOS_TIPO_LUZ[t].corto.toLowerCase()} ${luces[t] === 0 ? "apagada" : `${luces[t]} %`}`).join(", ");
  return luces.tramo ? `${brillos}, ${textoHorarioLuz(luces.tramo)}` : brillos;
}

/** Los tipos de luz de una caja, en su orden, de los ids de sus luces. */
export function tiposDeLuces(ids: readonly string[]): TipoLuz[] {
  const hay = new Set(ids.map(tipoDeLuz));
  return TIPOS_LUZ.filter((t) => hay.has(t));
}

/**
 * Lo que un perfil cambia en la programación propia de cada luz (`luces` de `PUT /api/funciones`);
 * `undefined` si nada. `comun` es el horario común como quedará.
 * - Con reparto, cada luz con tipo recibe las horas y su brillo, o queda apagada. Conserva su rampa.
 * - Con la luz siempre apagada, se apagan también las que van por su cuenta.
 * - Con horario y sin reparto, las que van por su cuenta cambian de horas y conservan su brillo.
 */
export function lucesDePerfil(
  actuales: FuncionesEstacion,
  perfil: { luz: HorarioLuz | null; luces?: LucesPerfil | null },
  comun: FuncionesEstacion["luz"],
): FuncionesParciales["luces"] {
  const { luz, luces } = perfil;
  const cambio: Record<string, Partial<ProgramaLuz>> = {};
  for (const [id, propia] of Object.entries(actuales.luces ?? {})) {
    const tipo = tipoDeLuz(id);
    let deseada: Partial<ProgramaLuz> | null = null;
    if (luz === "apagada") deseada = propia ? { apagada: true } : null;
    else if (luces && tipo) {
      const horas = luces.tramo ?? luz ?? {};
      deseada = luces[tipo] === 0 ? { ...horas, apagada: true } : { ...horas, brillo_pct: luces[tipo], apagada: false };
    } else if (luz && propia) deseada = { ...luz };
    if (!deseada) continue;
    if (!propia) {
      // Estrena programación: no hace falta si la común ya la deja apagada.
      if (!(deseada.apagada && comun.apagada)) cambio[id] = deseada;
      continue;
    }
    const distinto = Object.entries(deseada).filter(([campo, valor]) => propia[campo as keyof ProgramaLuz] !== valor);
    if (distinto.length > 0) cambio[id] = Object.fromEntries(distinto);
  }
  return Object.keys(cambio).length > 0 ? cambio : undefined;
}

/** El brillo que tiene ahora cada tipo de luz de la caja, para decir qué cambia: «azul 100 %, roja apagada». */
export function textoLucesDeCaja(f: FuncionesEstacion): string {
  return Object.keys(f.luces ?? {})
    .flatMap((id) => {
      const tipo = tipoDeLuz(id);
      if (!tipo) return [];
      const l = luzDeSalida(f, id);
      return [`${DATOS_TIPO_LUZ[tipo].corto.toLowerCase()} ${l.apagada ? "apagada" : `${l.brillo_pct ?? 100} %`}`];
    })
    .join(", ");
}
