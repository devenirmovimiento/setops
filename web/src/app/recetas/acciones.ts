"use server";

// Acciones de las recetas propias: alta y edición (con el formulario o con el editor
// visual), importación desde un archivo JSON (src/lib/recetas-archivo.ts), duplicado y borrado. La validación vive en src/lib/recetas.ts; si falla, lo
// escrito vuelve al formulario para no perderlo.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import type { ClaseFase } from "@/lib/clase-fase";
import { datosDeBorrador } from "@/lib/editor-receta";
import {
  MAXIMO_FASES,
  MAXIMO_SALIDAS,
  MAXIMO_TAREAS_FASE,
  RecetaInvalida,
  anclaReceta,
  desfasarReceta,
  duplicarReceta,
  eliminarReceta,
  guardarReceta,
  idPropio,
  type CondicionTransicion,
  type DatosReceta,
  type TipoHito,
} from "@/lib/recetas";
import { FaltaPerfilDeReceta, TAMANO_MAXIMO_ARCHIVO_RECETA, importarReceta } from "@/lib/recetas-archivo";
import type { TipoTarea } from "@/lib/tareas-formato";
import { exigirSesion } from "@/lib/sesion-servidor";
import type { TipoCultivo } from "@/lib/tipo-cultivo";

/** Lo que se escribió en una fila de tarea plantilla de una fase, tal cual. */
export interface TareaEscrita {
  titulo: string;
  tipo: string;
  dia: string;
  repetir: string;
}

/** Lo que se escribió en una fila de fase del formulario, tal cual. */
export interface FaseEscrita {
  nombre: string;
  /** Clase de la fase (src/lib/clase-fase.ts); vacía, la que se propone por su sitio. */
  clase?: string;
  perfil: string;
  dias: string;
  tareas?: TareaEscrita[];
  /** «si» si la fase se pasa fuera de la caja. */
  fuera?: string;
  /** Días en los que se aclimata al entrar (vacío o 0, de golpe) y cada cuántas horas hay un paso. */
  aclimatar_dias?: string;
  aclimatar_cada_h?: string;
}

/**
 * Lo que se escribió en una fila de transición, tal cual. `desde` y `a` son la fila de la
 * fase (desde 0) en el formulario, no su posición final: las filas en blanco no cuentan.
 */
export interface TransicionEscrita {
  desde: string;
  a: string;
  condicion: string;
  hito_tipo: string;
  hito_marca: string;
  vueltas: string;
  nombre: string;
  /** Día y mes de una salida por fecha. */
  fecha_dia?: string;
  fecha_mes?: string;
}

export interface ValoresReceta {
  nombre: string;
  descripcion: string;
  /** Tipo de cultivo de la receta (src/lib/tipo-cultivo.ts); sin él, no se toca. */
  tipo?: string;
  /** Clave de su especie (src/lib/especies.ts); vacía, ninguna; sin ella, no se toca. */
  especie?: string;
  fases: FaseEscrita[];
  /** Sin ninguna escrita, la receta es una lista: cada fase pasa por días a la siguiente. */
  transiciones?: TransicionEscrita[];
}

/** Filas de transición que lee el formulario, como mucho. */
const FILAS_TRANSICION = MAXIMO_FASES * MAXIMO_SALIDAS;

export interface EstadoReceta {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresReceta;
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

function leerValores(datos: FormData): ValoresReceta {
  const fases: FaseEscrita[] = [];
  for (let i = 0; i < MAXIMO_FASES; i++) {
    const tareas: TareaEscrita[] = [];
    for (let j = 0; j < MAXIMO_TAREAS_FASE; j++) {
      tareas.push({
        titulo: texto(datos, `fase_${i}_tarea_${j}_titulo`),
        tipo: texto(datos, `fase_${i}_tarea_${j}_tipo`),
        dia: texto(datos, `fase_${i}_tarea_${j}_dia`).trim(),
        repetir: texto(datos, `fase_${i}_tarea_${j}_repetir`).trim(),
      });
    }
    fases.push({
      nombre: texto(datos, `fase_nombre_${i}`),
      clase: texto(datos, `fase_clase_${i}`),
      perfil: texto(datos, `fase_perfil_${i}`),
      dias: texto(datos, `fase_dias_${i}`).trim(),
      tareas,
      fuera: texto(datos, `fase_fuera_${i}`),
      aclimatar_dias: texto(datos, `fase_aclimatar_dias_${i}`).trim(),
      aclimatar_cada_h: texto(datos, `fase_aclimatar_cada_h_${i}`).trim(),
    });
  }
  const transiciones: TransicionEscrita[] = [];
  for (let k = 0; k < FILAS_TRANSICION; k++) {
    const campo = (n: string) => texto(datos, `tr_${k}_${n}`).trim();
    transiciones.push({
      desde: campo("desde"),
      a: campo("a"),
      condicion: campo("condicion"),
      hito_tipo: campo("hito_tipo"),
      hito_marca: campo("hito_marca"),
      vueltas: campo("vueltas"),
      nombre: campo("nombre"),
      fecha_dia: campo("fecha_dia"),
      fecha_mes: campo("fecha_mes"),
    });
  }
  return {
    nombre: texto(datos, "nombre"),
    descripcion: texto(datos, "descripcion"),
    tipo: datos.has("tipo") ? texto(datos, "tipo") : undefined,
    especie: datos.has("especie") ? texto(datos, "especie") : undefined,
    fases,
    transiciones,
  };
}

const entero = (v: string): number => (/^\d+$/.test(v) ? Number(v) : NaN);

/**
 * Filas escritas → fases y transiciones. Las filas en blanco se saltan (las de tarea, las que
 * no tienen título; las de transición, las que no dicen de qué fase sale ni a cuál llega);
 * unos días que no son un entero dan `NaN`. El día de una tarea vacío es el 0. Sin ninguna
 * transición escrita, la receta es una lista.
 */
function aDatos(v: ValoresReceta): DatosReceta {
  const usadas = v.fases.map((f, fila) => ({ f, fila })).filter(({ f }) => f.nombre.trim() || f.perfil || f.dias);
  const posicion = new Map(usadas.map((x, i) => [x.fila, i]));
  const escritas = (v.transiciones ?? []).filter((t) => t.desde || t.a);
  const transiciones = escritas.map((t, k) => {
    const desde = /^\d+$/.test(t.desde) ? posicion.get(Number(t.desde)) : undefined;
    const a = /^\d+$/.test(t.a) ? posicion.get(Number(t.a)) : undefined;
    if (desde === undefined || a === undefined) {
      throw new RecetaInvalida(`La transición ${k + 1} tiene que salir de una fase y llegar a otra, y las dos con nombre.`);
    }
    const condicion = t.condicion as CondicionTransicion;
    return {
      desde,
      a,
      condicion,
      hito: condicion === "hito" ? { tipo: (t.hito_tipo || null) as TipoHito | null, marca: t.hito_marca || null } : null,
      max_vueltas: t.vueltas === "" ? null : entero(t.vueltas),
      nombre: t.nombre,
      // Un día o un mes que falta o no es un número lo rechaza `validarReceta`.
      ...(condicion === "fecha" ? { fecha: { dia: entero(t.fecha_dia ?? ""), mes: entero(t.fecha_mes ?? "") } } : {}),
    };
  });
  const fases = usadas
    .map(({ f }) => f)
    .map((f) => ({
      nombre: f.nombre,
      // Lo que no sea una clase lo rechaza `validarReceta`.
      clase: (f.clase || undefined) as ClaseFase | undefined,
      perfil: f.perfil,
      dias: f.dias === "" ? null : entero(f.dias),
      ...(f.fuera === "si" ? { fuera: true } : {}),
      // Lo que no sea un número de días o de horas que valga lo rechaza `validarReceta`.
      ...(f.aclimatar_dias && f.aclimatar_dias !== "0"
        ? { aclimatar_dias: entero(f.aclimatar_dias), ...(f.aclimatar_cada_h ? { aclimatar_cada_h: entero(f.aclimatar_cada_h) } : {}) }
        : {}),
      tareas: (f.tareas ?? [])
        .filter((t) => t.titulo.trim())
        .map((t) => ({
          titulo: t.titulo,
          tipo: t.tipo as TipoTarea,
          dia: t.dia === "" ? 0 : entero(t.dia),
          repetir_dias: t.repetir === "" ? null : entero(t.repetir),
        })),
    }));
  return {
    nombre: v.nombre,
    descripcion: v.descripcion,
    // Lo que no sea un tipo lo rechaza `validarReceta`.
    tipo: v.tipo === undefined ? undefined : (v.tipo as TipoCultivo),
    especie: v.especie === undefined ? undefined : v.especie || null,
    fases,
    transiciones: escritas.length > 0 ? transiciones : undefined,
  };
}

export async function guardar(_previo: EstadoReceta | null, datos: FormData): Promise<EstadoReceta> {
  await exigirSesion();
  const valores = leerValores(datos);
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  try {
    const datosReceta = aDatos(valores);
    const receta = guardarReceta(datosReceta, id);
    revalidatePath("/recetas");
    revalidatePath("/cultivos");
    return {
      ok: true,
      mensaje: id === null ? `Receta «${receta.nombre}» guardada.` : "Cambios guardados.",
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof RecetaInvalida) return { ok: false, mensaje: e.message, marca: Date.now(), valores };
    console.error(e);
    return { ok: false, mensaje: "No se pudo guardar la receta.", marca: Date.now(), valores };
  }
}

/**
 * Guarda lo que se ha hecho en el editor visual (editor-receta.tsx): llega como JSON en el
 * campo `receta`, con las fases y las transiciones explícitas.
 */
export async function guardarDesdeEditor(_previo: EstadoReceta | null, datos: FormData): Promise<EstadoReceta> {
  await exigirSesion();
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  try {
    let borrador: unknown;
    try {
      borrador = JSON.parse(texto(datos, "receta"));
    } catch {
      throw new RecetaInvalida("No ha llegado la receta del editor: vuelve a intentarlo.");
    }
    const receta = guardarReceta(datosDeBorrador(borrador), id);
    revalidatePath("/recetas");
    revalidatePath("/cultivos");
    revalidatePath("/flujo");
    return {
      ok: true,
      mensaje: id === null ? `Receta «${receta.nombre}» guardada.` : "Cambios guardados.",
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof RecetaInvalida) return { ok: false, mensaje: e.message, marca: Date.now() };
    console.error(e);
    return { ok: false, mensaje: "No se pudo guardar la receta.", marca: Date.now() };
  }
}

/** Resultado de importar un archivo de receta. */
export interface EstadoImportacion {
  ok: boolean;
  mensaje: string;
  marca: number;
  /** La receta importada: su ancla en /recetas, para ir a verla. */
  ancla?: string;
  /** Insumos del archivo que no están en el inventario y quedan sin enlazar. */
  sinEnlazar?: string[];
  /** La especie del archivo que aquí no está: la receta ha entrado sin especie. */
  sinEspecie?: string | null;
  /** Fases cuyo perfil tiene aquí otro horario de luz que en el archivo. */
  luzDistinta?: string[];
  /** Falla porque aquí falta un perfil propio de la receta: se enlaza a importar perfiles. */
  faltaPerfil?: boolean;
}

/**
 * Importa una receta desde el archivo JSON del campo `archivo` (el que da «Descargar»). Se
 * mira el tamaño antes de leerlo; lo demás, `importarReceta`. Si falla, no se guarda nada.
 */
export async function importar(_previo: EstadoImportacion | null, datos: FormData): Promise<EstadoImportacion> {
  await exigirSesion();
  const archivo = datos.get("archivo");
  const mal = (mensaje: string): EstadoImportacion => ({ ok: false, mensaje, marca: Date.now() });
  if (!(archivo instanceof File) || archivo.size === 0) return mal("Elige el archivo .json de una receta.");
  if (archivo.size > TAMANO_MAXIMO_ARCHIVO_RECETA) {
    return mal(`El archivo es demasiado grande: una receta ocupa como mucho ${TAMANO_MAXIMO_ARCHIVO_RECETA / 1024} KB.`);
  }
  try {
    const { receta, renombradaDe, sinEnlazar, sinEspecie, luzDistinta } = importarReceta(await archivo.text());
    revalidatePath("/recetas");
    revalidatePath("/cultivos");
    revalidatePath("/flujo");
    const nombre = renombradaDe
      ? `Receta importada como «${receta.nombre}»: ya había una que se llamaba «${renombradaDe}».`
      : `Receta «${receta.nombre}» importada.`;
    return { ok: true, mensaje: nombre, marca: Date.now(), ancla: anclaReceta(receta.id), sinEnlazar, sinEspecie, luzDistinta };
  } catch (e) {
    if (e instanceof RecetaInvalida) {
      return { ...mal(`No se ha importado nada. ${e.message}`), faltaPerfil: e instanceof FaltaPerfilDeReceta };
    }
    console.error(e);
    return mal("No se pudo importar la receta.");
  }
}

/**
 * Duplica una receta (predefinida o propia) como propia y lleva a la copia, con su editor
 * abierto, para adaptarla.
 */
export async function duplicar(datos: FormData): Promise<void> {
  await exigirSesion();
  let destino = "/recetas#propias";
  try {
    const copia = duplicarReceta(texto(datos, "receta"));
    destino = `/recetas?editar=${idPropio(copia.id)}#${anclaReceta(copia.id)}`;
  } catch (e) {
    if (!(e instanceof RecetaInvalida)) throw e;
    await ponerAviso({ texto: `No se ha duplicado la receta: ${e.message}`, error: true });
  }
  revalidatePath("/recetas");
  redirect(destino);
}

/**
 * Mueve unos meses las salidas por fecha de una receta (hemisferio sur, un ciclo adelantado).
 * Una propia cambia en su sitio; de una predefinida se guarda una copia con el calendario movido.
 */
export async function moverCalendario(datos: FormData): Promise<void> {
  await exigirSesion();
  const origen = texto(datos, "receta");
  let destino = "/recetas";
  try {
    const meses = Number(texto(datos, "meses"));
    const movida = desfasarReceta(origen, meses);
    destino = `/recetas#${anclaReceta(movida.id)}`;
    await ponerAviso({
      texto:
        movida.id === origen
          ? `Calendario de «${movida.nombre}» movido ${meses} ${meses === 1 ? "mes" : "meses"}. Los cambios de fase que ya estaban programados en un cultivo no se han tocado.`
          : `Guardada «${movida.nombre}», con el calendario movido ${meses} ${meses === 1 ? "mes" : "meses"}.`,
    });
  } catch (e) {
    if (!(e instanceof RecetaInvalida)) throw e;
    await ponerAviso({ texto: `No se ha movido el calendario: ${e.message}`, error: true });
  }
  revalidatePath("/recetas");
  revalidatePath("/cultivos");
  revalidatePath("/flujo");
  redirect(destino);
}

export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = texto(datos, "id");
  if (/^\d+$/.test(id)) eliminarReceta(Number(id));
  revalidatePath("/recetas");
  revalidatePath("/cultivos");
}
