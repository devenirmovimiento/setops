"use server";

// Acciones de las especies propias (src/lib/especies-propias.ts), desde «Especies y recetas»
// (/recetas): alta y edición, duplicado (también de una de serie), borrado a la papelera e
// importación desde un archivo JSON: de especies sueltas (src/lib/especies-archivo.ts) o de una
// completa, con sus recetas y sus perfiles (src/lib/especie-completa.ts).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { MAXIMO_FASES_ESPECIE, type Dificultad, type Rango } from "@/lib/especies";
import {
  PaqueteInvalido,
  esEspecieCompleta,
  importarEspecieCompleta,
  revisarEspecieCompleta,
  type DecisionPieza,
  type EspecieImportada,
} from "@/lib/especie-completa";
import { TAMANO_MAXIMO_ARCHIVO_ESPECIES, importarEspecies } from "@/lib/especies-archivo";
import { EspecieInvalida, duplicarEspecie, eliminarEspecie, guardarEspecie, idDeEspecie, type DatosEspecie } from "@/lib/especies-propias";
import { COLUMNAS_LIMITES, limitesDeColumnas } from "@/lib/limites-especie";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { exigirSesion } from "@/lib/sesion-servidor";
import type { TipoCultivo } from "@/lib/tipo-cultivo";
import { resumenDeCompleta, type ResumenCompleta } from "./resumen-completa";
import { CAMPOS_FASE, type FaseEspecieEscrita, type ValoresEspecie } from "./valores";

export interface EstadoEspecie {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresEspecie;
  /** Tras un error de un campo de una fase: su nombre en el formulario (`fase_0_t_crit_min`). */
  campo?: string;
  /** El mensaje de ese campo. */
  error?: string;
  /** Tras guardar o importar: a dónde ir a verla en /recetas. */
  ancla?: string;
  /**
   * Tras leer el archivo de una especie completa: qué trae y qué pasará con cada pieza, y el propio
   * archivo (`contenido`), que vuelve en un campo oculto al confirmar.
   */
  revision?: { contenido: string; resumen: ResumenCompleta };
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

function leerValores(datos: FormData): ValoresEspecie {
  const fases: FaseEspecieEscrita[] = [];
  for (let i = 0; i < MAXIMO_FASES_ESPECIE; i++) {
    fases.push(Object.fromEntries(CAMPOS_FASE.map((c) => [c, texto(datos, `fase_${i}_${c}`).trim()])) as FaseEspecieEscrita);
  }
  const ultima = fases.findLastIndex((f) => CAMPOS_FASE.some((c) => f[c] !== ""));
  return {
    nombre: texto(datos, "nombre"),
    cientifico: texto(datos, "cientifico"),
    tipo: texto(datos, "tipo"),
    dificultad: texto(datos, "dificultad"),
    co2_alto: texto(datos, "co2_alto"),
    luz: texto(datos, "luz"),
    notas: texto(datos, "notas"),
    agua_pocas_sales: texto(datos, "agua_pocas_sales") === "1",
    fases: fases.slice(0, ultima + 1),
  };
}

/** Los dos extremos escritos → rango. Con uno solo, los dos son ese; sin ninguno, `null`. Lo que no es un número da `NaN`. */
function rango(min: string, max: string): Rango | null {
  if (min === "" && max === "") return null;
  const numero = (v: string) => (/^\d+([.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : NaN);
  return { min: numero(min || max), max: numero(max || min) };
}

/** Una cifra de un límite, que puede ser negativa (un crítico de frío); vacía, `null`; lo que no es un número, `NaN`. */
function cifra(v: string): number | null {
  if (v === "") return null;
  return /^-?\d+([.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : NaN;
}

const escrita = (f: FaseEspecieEscrita) => CAMPOS_FASE.some((c) => f[c] !== "");

/** Las filas de fase en blanco se saltan; lo demás lo valida `guardarEspecie`. */
function aDatos(v: ValoresEspecie): DatosEspecie {
  return {
    nombre: v.nombre,
    cientifico: v.cientifico,
    tipo: v.tipo as TipoCultivo,
    notas: { dificultad: (v.dificultad || null) as Dificultad | null, co2Alto: v.co2_alto, luz: v.luz, otras: v.notas, aguaPocasSales: v.agua_pocas_sales },
    fases: v.fases
      .filter(escrita)
      .map((f) => ({
        nombre: f.nombre,
        dias: rango(f.dias_min, f.dias_max),
        temperatura: rango(f.t_min, f.t_max),
        humedad: rango(f.hr_min, f.hr_max),
        perfil: f.perfil || null,
        ...limitesDeColumnas(Object.fromEntries(COLUMNAS_LIMITES.map((c) => [c, cifra(f[c])])), f.fuente),
      })),
  };
}

function revalidar(): void {
  revalidatePath("/recetas");
  revalidatePath("/cultivos", "layout");
}

export async function guardar(_previo: EstadoEspecie | null, datos: FormData): Promise<EstadoEspecie> {
  await exigirSesion();
  const valores = leerValores(datos);
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  try {
    const especie = guardarEspecie(aDatos(valores), id);
    revalidar();
    return {
      ok: true,
      mensaje: id === null ? `Especie «${especie.nombre}» guardada.` : "Cambios guardados.",
      marca: Date.now(),
      ancla: id === null ? especie.clave : undefined,
    };
  } catch (e) {
    if (e instanceof EspecieInvalida) {
      // La fase del error es la n-ésima de las escritas: las filas en blanco no se mandaron.
      const fila = e.donde === null ? -1 : valores.fases.flatMap((f, i) => (escrita(f) ? [i] : []))[e.donde.fase];
      const campo = e.donde !== null && fila !== undefined && fila >= 0 ? `fase_${fila}_${e.donde.campo}` : undefined;
      return { ok: false, mensaje: campo ? "Revisa el campo marcado; la especie no se ha guardado." : e.message, marca: Date.now(), valores, campo, ...(campo ? { error: e.message } : {}) };
    }
    console.error(e);
    return { ok: false, mensaje: "No se pudo guardar la especie.", marca: Date.now(), valores };
  }
}

/** Duplica una especie (de serie o propia) como propia y lleva a la copia, con su formulario abierto. */
export async function duplicar(datos: FormData): Promise<void> {
  await exigirSesion();
  let destino = "/recetas";
  try {
    const copia = duplicarEspecie(texto(datos, "especie"));
    destino = `/recetas?editar-especie=${idDeEspecie(copia.clave)}#${copia.clave}`;
  } catch (e) {
    if (!(e instanceof EspecieInvalida)) throw e;
    await ponerAviso({ texto: `No se ha duplicado la especie: ${e.message}`, error: true });
  }
  revalidar();
  redirect(destino);
}

/** Manda una especie propia a la papelera, sin preguntar: el aviso ofrece deshacerlo. */
export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(texto(datos, "id"));
  if (Number.isInteger(id) && eliminarEspecie(id)) {
    await ponerAviso({ texto: TEXTOS_AVISO.especie.borrado, deshacer: { tipo: "especie", id } });
  }
  revalidar();
}

/** «1 receta», «3 recetas»; vacío si no hay ninguna. */
const cuantas = (piezas: readonly { creada: boolean }[], una: string, varias: string): string => {
  const n = piezas.filter((p) => p.creada).length;
  return n === 0 ? "" : `${n} ${n === 1 ? una : varias}`;
};

/** El segundo paso de una especie completa: la vuelve a validar, la guarda entera o nada y va a verla. */
function importarCompleta(datos: FormData): EspecieImportada {
  const decision = (campo: string): DecisionPieza => (texto(datos, campo) === "omitir" ? "omitir" : "renombrar");
  const deLista = (campo: string) =>
    [...datos.keys()].reduce<DecisionPieza[]>((l, k) => {
      const m = new RegExp(`^${campo}_(\\d{1,3})$`).exec(k);
      if (m) l[Number(m[1])] = decision(k);
      return l;
    }, []);
  return importarEspecieCompleta(texto(datos, "contenido"), { especie: decision("especie"), perfiles: deLista("perfil"), recetas: deLista("receta") });
}

/**
 * Importa el archivo JSON del campo `archivo`. Uno de especies sueltas se guarda ya; el de una
 * especie completa se revisa y devuelve qué pasará con cada pieza (`revision`), y se guarda al
 * confirmar (campo `paso`, `importar`). Si algo falla, no se guarda nada.
 */
export async function importar(_previo: EstadoEspecie | null, datos: FormData): Promise<EstadoEspecie> {
  await exigirSesion();
  if (texto(datos, "paso") === "importar") {
    let hecho: EspecieImportada;
    try {
      hecho = importarCompleta(datos);
    } catch (e) {
      const mensaje = e instanceof PaqueteInvalido ? `No se ha importado nada. ${e.message}` : "No se pudo importar la especie; no se ha guardado nada.";
      if (!(e instanceof PaqueteInvalido)) console.error(e);
      return { ok: false, mensaje, marca: Date.now() };
    }
    const nuevas = [hecho.especie.creada ? "la especie" : "", cuantas(hecho.recetas, "receta", "recetas"), cuantas(hecho.perfiles, "perfil", "perfiles")].filter(Boolean);
    await ponerAviso({
      texto: nuevas.length === 0 ? `No había nada nuevo que importar de «${hecho.especie.nombre}».` : `«${hecho.especie.final.nombre}»: guardado ${nuevas.join(", ")}.`,
    });
    revalidar();
    revalidatePath("/perfiles");
    revalidatePath("/flujo");
    revalidatePath("/estaciones/[id]", "page");
    redirect(`/recetas#${hecho.especie.final.id}`);
  }
  const archivo = datos.get("archivo");
  const mal = (mensaje: string): EstadoEspecie => ({ ok: false, mensaje, marca: Date.now() });
  if (!(archivo instanceof File) || archivo.size === 0) return mal("Elige el archivo .json de especies.");
  if (archivo.size > TAMANO_MAXIMO_ARCHIVO_ESPECIES) {
    return mal(`El archivo es demasiado grande: como mucho, ${TAMANO_MAXIMO_ARCHIVO_ESPECIES / 1024} KB.`);
  }
  try {
    const contenido = await archivo.text();
    if (esEspecieCompleta(contenido)) {
      const resumen = resumenDeCompleta(revisarEspecieCompleta(contenido), PERFILES_PREDEFINIDOS);
      return { ok: true, mensaje: "", marca: Date.now(), revision: { contenido: JSON.stringify(JSON.parse(contenido.replace(/^\uFEFF/, ""))), resumen } };
    }
    const { creadas, omitidas, sinPerfil } = importarEspecies(contenido);
    revalidar();
    const frases = [
      creadas.length === 0
        ? "No se ha importado ninguna."
        : `${creadas.length === 1 ? "Especie importada" : `${creadas.length} especies importadas`}: ${creadas
            .map((c) => (c.de ? `«${c.especie.nombre}» (ya había una «${c.de}»)` : `«${c.especie.nombre}»`))
            .join(", ")}.`,
      omitidas.length > 0 ? `Ya ${omitidas.length === 1 ? "estaba, igual" : "estaban, iguales"}: ${omitidas.map((n) => `«${n}»`).join(", ")}.` : "",
      sinPerfil.length > 0
        ? `Aquí no ${sinPerfil.length === 1 ? "existe el perfil" : "existen los perfiles"} ${sinPerfil.map((n) => `«${n}»`).join(", ")}: sus fases entran sin perfil sugerido.`
        : "",
    ];
    return { ok: true, mensaje: frases.filter(Boolean).join(" "), marca: Date.now(), ancla: creadas[0]?.especie.clave };
  } catch (e) {
    if (e instanceof EspecieInvalida || e instanceof PaqueteInvalido) return mal(`No se ha importado nada. ${e.message}`);
    console.error(e);
    return mal("No se pudieron importar las especies.");
  }
}
