// Operaciones del editor visual de recetas (src/app/componentes/editor-receta.tsx) sobre un
// borrador: añadir, cambiar, mover y quitar fases, y unirlas con transiciones. Son funciones
// puras (devuelven un borrador nuevo), así el editor guarda cada estado para deshacer y los
// tests las comprueban sin navegador. Nada de esto valida del todo: lo que falta lo dice
// `problemasReceta` (src/lib/grafo-receta.ts) mientras se edita, y al guardar, `validarReceta`.

import { proponerClase, type ClaseFase } from "./clase-fase";
import type { TipoCultivo } from "./tipo-cultivo";
import type { CondicionTransicion, DatosReceta, FaseReceta, FechaAnual, Hito, TransicionReceta } from "./recetas";

export interface Borrador {
  nombre: string;
  descripcion: string;
  /** Clave de su especie (src/lib/especies.ts); `null`, ninguna. Sin ella, no se toca. */
  especie?: string | null;
  fases: FaseReceta[];
  transiciones: TransicionReceta[];
}

/** La fecha con la que nace una salida por fecha: el 1 de marzo. */
export const FECHA_NUEVA: FechaAnual = { dia: 1, mes: 3 };

/** Días de una fase nueva. */
export const DIAS_FASE_NUEVA = 7;

/**
 * La condición con la que nace una transición desde `desde`: por días si la fase tiene
 * duración y aún no tiene salida por días; si no, a mano.
 */
export function condicionPorDefecto(b: Borrador, desde: number): CondicionTransicion {
  const f = b.fases[desde];
  if (f && f.dias !== null && !b.transiciones.some((t) => t.desde === desde && t.condicion === "dias")) return "dias";
  return "manual";
}

/** Un nombre de fase que no esté cogido: «Fase 3», «Fase 4»… */
function nombreLibre(b: Borrador): string {
  for (let n = b.fases.length + 1; ; n++) {
    const nombre = `Fase ${n}`;
    if (!b.fases.some((f) => f.nombre === nombre)) return nombre;
  }
}

/**
 * Añade una fase al final, con `perfil` y `DIAS_FASE_NUEVA` días. Con `despuesDe`, la une
 * desde esa fase (por días si se puede). Su clase es la que se propone para ese sitio en una
 * receta de ese `tipo`. Si ya hay `maximo` fases, no hace nada.
 */
export function anadirFase(b: Borrador, perfil: string, despuesDe: number | null, maximo: number, tipo: TipoCultivo): Borrador {
  if (b.fases.length >= maximo) return b;
  const nueva: FaseReceta = { nombre: nombreLibre(b), clase: proponerClase(tipo, b.fases.length), perfil, dias: DIAS_FASE_NUEVA, tareas: [] };
  const conFase: Borrador = { ...b, fases: [...b.fases, nueva] };
  return despuesDe === null || despuesDe < 0 || despuesDe >= b.fases.length ? conFase : unirFases(conFase, despuesDe, b.fases.length);
}

/** Cambia el nombre, la clase, el perfil o la duración de una fase, o si se pasa fuera de la caja. */
export function cambiarFaseBorrador(b: Borrador, i: number, cambios: Partial<Pick<FaseReceta, "nombre" | "clase" | "perfil" | "dias" | "fuera" | "aclimatar_dias" | "aclimatar_cada_h">>): Borrador {
  if (i < 0 || i >= b.fases.length) return b;
  return { ...b, fases: b.fases.map((f, j) => (j === i ? { ...f, ...cambios } : f)) };
}

/** Quita una fase y las transiciones que salen de ella o llegan a ella; las demás se renumeran. */
export function quitarFase(b: Borrador, i: number): Borrador {
  if (i < 0 || i >= b.fases.length || b.fases.length <= 1) return b;
  const nuevo = (j: number) => (j > i ? j - 1 : j);
  return {
    ...b,
    fases: b.fases.filter((_, j) => j !== i),
    transiciones: b.transiciones.filter((t) => t.desde !== i && t.a !== i).map((t) => ({ ...t, desde: nuevo(t.desde), a: nuevo(t.a) })),
  };
}

/**
 * Cambia de sitio la fase `i` con la de al lado (`sentido` -1, antes; 1, después). La
 * primera es la que empieza: moverla cambia por dónde arranca el cultivo. Las transiciones
 * siguen uniendo las mismas fases.
 */
export function moverFase(b: Borrador, i: number, sentido: -1 | 1): Borrador {
  const j = i + sentido;
  if (i < 0 || i >= b.fases.length || j < 0 || j >= b.fases.length) return b;
  const cambio = (x: number) => (x === i ? j : x === j ? i : x);
  const fases = [...b.fases];
  [fases[i], fases[j]] = [fases[j], fases[i]];
  return { ...b, fases, transiciones: b.transiciones.map((t) => ({ ...t, desde: cambio(t.desde), a: cambio(t.a) })) };
}

/**
 * Une dos fases con una transición nueva (la última salida de `desde`), con la condición por
 * defecto. No hace nada si es la misma fase, si una no existe o si ya hay una igual.
 */
export function unirFases(b: Borrador, desde: number, a: number): Borrador {
  const n = b.fases.length;
  if (desde === a || desde < 0 || a < 0 || desde >= n || a >= n) return b;
  const condicion = condicionPorDefecto(b, desde);
  if (b.transiciones.some((t) => t.desde === desde && t.a === a && t.condicion === condicion)) return b;
  const nueva: TransicionReceta = { desde, a, condicion, hito: null, max_vueltas: null, nombre: "" };
  // Detrás de las otras salidas de la misma fase (el orden es su prioridad).
  const ultima = b.transiciones.reduce((k, t, j) => (t.desde === desde ? j : k), -1);
  const transiciones = [...b.transiciones];
  transiciones.splice(ultima >= 0 ? ultima + 1 : transiciones.length, 0, nueva);
  return { ...b, transiciones };
}

/**
 * Cambia una transición. Al pasar a «al anotar un hito» propone una cosecha; al dejar de
 * serlo, se olvida el hito. Al pasar a «por fecha» propone el 1 de marzo; al dejar de serlo,
 * se olvida la fecha.
 */
export function cambiarTransicion(
  b: Borrador,
  k: number,
  cambios: Partial<Pick<TransicionReceta, "a" | "condicion" | "max_vueltas" | "nombre">> & { hito?: Partial<Hito>; fecha?: Partial<FechaAnual> },
): Borrador {
  const t = b.transiciones[k];
  if (!t) return b;
  const condicion = cambios.condicion ?? t.condicion;
  const hito: Hito | null =
    condicion === "hito" ? { ...(t.hito ?? { tipo: "cosecha", marca: null }), ...(cambios.hito ?? {}) } : null;
  const nueva = { ...t, ...cambios, condicion, hito } as TransicionReceta;
  if (condicion === "fecha") nueva.fecha = { ...(t.fecha ?? FECHA_NUEVA), ...(cambios.fecha ?? {}) };
  else delete nueva.fecha;
  return { ...b, transiciones: b.transiciones.map((x, j) => (j === k ? nueva : x)) };
}

export function quitarTransicion(b: Borrador, k: number): Borrador {
  if (k < 0 || k >= b.transiciones.length) return b;
  return { ...b, transiciones: b.transiciones.filter((_, j) => j !== k) };
}

/** Sube o baja la prioridad de una salida entre las de su misma fase. */
export function moverSalida(b: Borrador, k: number, sentido: -1 | 1): Borrador {
  const t = b.transiciones[k];
  if (!t) return b;
  const hermanas = b.transiciones.map((x, j) => ({ x, j })).filter((y) => y.x.desde === t.desde);
  const pos = hermanas.findIndex((y) => y.j === k);
  const otra = hermanas[pos + sentido];
  if (!otra) return b;
  const transiciones = [...b.transiciones];
  [transiciones[k], transiciones[otra.j]] = [transiciones[otra.j], transiciones[k]];
  return { ...b, transiciones };
}

const cadena = (v: unknown): string => (typeof v === "string" ? v : "");
const numeroONulo = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : typeof v === "number" ? v : Number.NaN);

/**
 * El borrador que manda el editor (JSON), como datos para `guardarReceta`: solo los campos
 * que se conocen, con su tipo (lo que no lo tiene se queda en algo que la validación
 * rechaza con su mensaje). Las transiciones van siempre explícitas: si son las de una lista,
 * la receta se sigue viendo como lineal.
 */
export function datosDeBorrador(valor: unknown): {
  nombre: string;
  descripcion: string;
  especie?: string | null;
  fases: DatosReceta["fases"];
  transiciones: TransicionReceta[];
} {
  const b = (valor && typeof valor === "object" ? valor : {}) as Record<string, unknown>;
  const fases = Array.isArray(b.fases) ? b.fases : [];
  const transiciones = Array.isArray(b.transiciones) ? b.transiciones : [];
  return {
    nombre: cadena(b.nombre),
    descripcion: cadena(b.descripcion),
    ...(b.especie === undefined ? {} : { especie: cadena(b.especie) || null }),
    fases: fases.map((f: Record<string, unknown>) => ({
      nombre: cadena(f?.nombre),
      clase: (cadena(f?.clase) || undefined) as ClaseFase | undefined,
      perfil: cadena(f?.perfil),
      dias: numeroONulo(f?.dias),
      ...(f?.fuera === true ? { fuera: true } : {}),
      ...(numeroONulo(f?.aclimatar_dias) ? { aclimatar_dias: numeroONulo(f?.aclimatar_dias)!, ...(numeroONulo(f?.aclimatar_cada_h) ? { aclimatar_cada_h: numeroONulo(f?.aclimatar_cada_h)! } : {}) } : {}),
      tareas: (Array.isArray(f?.tareas) ? f.tareas : []).map((t: Record<string, unknown>) => ({
        titulo: cadena(t?.titulo),
        tipo: cadena(t?.tipo) as NonNullable<FaseReceta["tareas"]>[number]["tipo"],
        dia: numeroONulo(t?.dia) ?? 0,
        repetir_dias: numeroONulo(t?.repetir_dias),
      })),
    })),
    transiciones: transiciones.map((t: Record<string, unknown>) => {
      const hito = (t?.hito && typeof t.hito === "object" ? t.hito : null) as Record<string, unknown> | null;
      const fecha = (t?.fecha && typeof t.fecha === "object" ? t.fecha : null) as Record<string, unknown> | null;
      return {
        desde: typeof t?.desde === "number" ? t.desde : -1,
        a: typeof t?.a === "number" ? t.a : -1,
        condicion: cadena(t?.condicion) as CondicionTransicion,
        hito: hito ? { tipo: (cadena(hito.tipo) || null) as Hito["tipo"], marca: cadena(hito.marca) || null } : null,
        max_vueltas: numeroONulo(t?.max_vueltas),
        nombre: cadena(t?.nombre),
        // Lo que no sea un número lo rechaza la validación con su mensaje.
        ...(fecha ? { fecha: { dia: numeroONulo(fecha.dia) ?? Number.NaN, mes: numeroONulo(fecha.mes) ?? Number.NaN } } : {}),
      };
    }),
  };
}
