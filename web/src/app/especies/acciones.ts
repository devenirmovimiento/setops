"use server";

// Acciones de las especies propias (src/lib/especies-propias.ts), desde «Especies y recetas»
// (/recetas): alta y edición, duplicado (también de una de serie), borrado a la papelera e
// importación desde un archivo JSON (src/lib/especies-archivo.ts).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { MAXIMO_FASES_ESPECIE, type Dificultad, type Rango } from "@/lib/especies";
import { TAMANO_MAXIMO_ARCHIVO_ESPECIES, importarEspecies } from "@/lib/especies-archivo";
import { EspecieInvalida, duplicarEspecie, eliminarEspecie, guardarEspecie, idDeEspecie, type DatosEspecie } from "@/lib/especies-propias";
import { exigirSesion } from "@/lib/sesion-servidor";
import type { TipoCultivo } from "@/lib/tipo-cultivo";
import { CAMPOS_FASE, type FaseEspecieEscrita, type ValoresEspecie } from "./valores";

export interface EstadoEspecie {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresEspecie;
  /** Tras guardar o importar: a dónde ir a verla en /recetas. */
  ancla?: string;
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

function leerValores(datos: FormData): ValoresEspecie {
  const fases: FaseEspecieEscrita[] = [];
  for (let i = 0; i < MAXIMO_FASES_ESPECIE; i++) {
    fases.push(Object.fromEntries(CAMPOS_FASE.map((c) => [c, texto(datos, `fase_${i}_${c}`).trim()])) as unknown as FaseEspecieEscrita);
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
    fases: fases.slice(0, ultima + 1),
  };
}

/** Los dos extremos escritos → rango. Con uno solo, los dos son ese; sin ninguno, `null`. Lo que no es un número da `NaN`. */
function rango(min: string, max: string): Rango | null {
  if (min === "" && max === "") return null;
  const numero = (v: string) => (/^\d+([.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : NaN);
  return { min: numero(min || max), max: numero(max || min) };
}

/** Las filas de fase en blanco se saltan; lo demás lo valida `guardarEspecie`. */
function aDatos(v: ValoresEspecie): DatosEspecie {
  return {
    nombre: v.nombre,
    cientifico: v.cientifico,
    tipo: v.tipo as TipoCultivo,
    notas: { dificultad: (v.dificultad || null) as Dificultad | null, co2Alto: v.co2_alto, luz: v.luz, otras: v.notas },
    fases: v.fases
      .filter((f) => CAMPOS_FASE.some((c) => f[c] !== ""))
      .map((f) => ({
        nombre: f.nombre,
        dias: rango(f.dias_min, f.dias_max),
        temperatura: rango(f.t_min, f.t_max),
        humedad: rango(f.hr_min, f.hr_max),
        perfil: f.perfil || null,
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
    if (e instanceof EspecieInvalida) return { ok: false, mensaje: e.message, marca: Date.now(), valores };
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

/** Importa las especies del archivo JSON del campo `archivo`. Si algo falla, no se guarda ninguna. */
export async function importar(_previo: EstadoEspecie | null, datos: FormData): Promise<EstadoEspecie> {
  await exigirSesion();
  const archivo = datos.get("archivo");
  const mal = (mensaje: string): EstadoEspecie => ({ ok: false, mensaje, marca: Date.now() });
  if (!(archivo instanceof File) || archivo.size === 0) return mal("Elige el archivo .json de especies.");
  if (archivo.size > TAMANO_MAXIMO_ARCHIVO_ESPECIES) {
    return mal(`El archivo es demasiado grande: como mucho, ${TAMANO_MAXIMO_ARCHIVO_ESPECIES / 1024} KB.`);
  }
  try {
    const { creadas, omitidas, sinPerfil } = importarEspecies(await archivo.text());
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
    if (e instanceof EspecieInvalida) return mal(`No se ha importado nada. ${e.message}`);
    console.error(e);
    return mal("No se pudieron importar las especies.");
  }
}
