"use server";

// Acciones de la página «Perfiles»: crear un perfil propio desde cero o a partir de otro
// (duplicar), cambiar uno propio por su id (también el nombre), borrarlo si nada lo usa e
// importar un paquete de perfiles en dos pasos (src/lib/perfiles-archivo.ts). La
// validación vive en src/lib/perfiles.ts y dónde se usa cada uno en src/lib/perfiles-usos.ts; si
// algo falla, lo escrito vuelve al formulario para no perderlo. Los predefinidos no se cambian:
// aquí solo llegan ids de propios.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { erroresEnSuRanura, leerPerfilDeFormulario, mensajeDeDetalle } from "@/lib/consignas-formulario";
import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { PerfilInvalido, actualizarPerfil, crearPerfil, textoHora, textoTramosDeMas, type Perfil } from "@/lib/perfiles";
import {
  FORMATO_ARCHIVO_PERFILES,
  TAMANO_MAXIMO_ARCHIVO_PERFILES,
  VERSION_ARCHIVO_PERFILES,
  importarPerfiles,
  leerArchivoPerfiles,
  planDeImportacion,
  type DecisionChoque,
  type PerfilArchivo,
  type SituacionPerfil,
} from "@/lib/perfiles-archivo";
import { borrarPerfilSinUso, usosDePerfil } from "@/lib/perfiles-usos";
import { catalogoEspecies } from "@/lib/especies-propias";
import { avisosDePerfil } from "@/lib/limites-especie";
import { exigirSesion } from "@/lib/sesion-servidor";
import { extrasDePerfil } from "@/lib/umbral-riego";
import { anclaPerfil } from "./ancla";

/** Lo que se escribió en el formulario, tal cual: campo → texto. */
export type ValoresPerfil = Record<string, string>;

export interface ErrorPerfil {
  /** Ruta del campo (`humedad.banda_pct`, `noche.dia_desde`…), su grupo o vacío si es general. */
  campo: string;
  mensaje: string;
}

export interface EstadoPerfil {
  ok: boolean;
  mensaje: string;
  errores: ErrorPerfil[];
  /** Cambia en cada respuesta, para que el formulario se vuelva a pintar con lo escrito. */
  marca: number;
  /** Tras un error: lo que se había escrito. */
  valores?: ValoresPerfil;
}

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

/** Todo lo escrito, para devolverlo al formulario tras un error. */
function escrito(datos: FormData): ValoresPerfil {
  const valores: ValoresPerfil = {};
  for (const [clave, valor] of datos.entries()) {
    if (typeof valor === "string" && !clave.startsWith("$")) valores[clave] = valor;
  }
  return valores;
}

/** Lo que se dice al guardar un perfil que tiene en su fase actual algún cultivo en curso. */
function avisoDeUso(perfil: Perfil): string {
  const ahora = usosDePerfil(perfil.id).cultivos.filter((c) => c.ahora);
  if (ahora.length === 0) return "";
  const quien = ahora.length === 1 ? `la caja de «${ahora[0].nombre}»` : `las cajas de ${ahora.length} cultivos`;
  return ` ${quien[0].toUpperCase()}${quien.slice(1)} lo recibe en su siguiente cambio de fase o de día a noche.`;
}

/** Lo que se dice al guardar un perfil cuya consigna ± banda sale del límite crítico de una especie que lo sugiere: se guarda igual. */
function avisoDeLimites(perfil: Perfil): string {
  const avisos = avisosDePerfil(perfil, catalogoEspecies());
  if (avisos.length === 0) return "";
  // Corto: el aviso temporal tiene un largo máximo. El detalle está al editar el perfil y en la ficha de la especie.
  const otras = new Set(avisos.map((a) => `${a.especie}/${a.fase}`)).size - 1;
  return ` Ojo: sale del límite crítico de «${avisos[0].especie}» (${avisos[0].fase})${otras > 0 ? ` y de ${otras} más` : ""}; el detalle, al editarlo.`;
}

/**
 * Crea un perfil propio (sin `id`) o cambia el propio `id`. Si sale bien, vuelve a la lista con
 * el perfil a la vista y un aviso; si no, devuelve lo escrito con los errores.
 */
export async function guardarPerfilDePagina(_previo: EstadoPerfil | null, datos: FormData): Promise<EstadoPerfil> {
  await exigirSesion();
  const idEscrito = texto(datos, "id");
  const id = /^\d+$/.test(idEscrito) ? Number(idEscrito) : null;
  const valores = escrito(datos);
  const fallo = (mensaje: string, errores: ErrorPerfil[] = []): EstadoPerfil => ({ ok: false, mensaje, errores, marca: Date.now(), valores });
  if (idEscrito !== "" && id === null) return fallo("Los perfiles predefinidos no se cambian: duplícalo y cambia la copia.");

  const leido = leerPerfilDeFormulario(datos);
  const comoErrores = (detalles: { campo: string; motivo: string }[]) =>
    detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalle(d) }));
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; el perfil no se ha guardado.", comoErrores(leido.errores));
  // Los errores de un tramo de más vuelven con su sitio en la lista: al hueco del formulario del que salió.
  const enSuHueco = (detalles: { campo: string; motivo: string }[]) => comoErrores(erroresEnSuRanura(detalles, leido.ranuras_tramos));

  let perfil: Perfil;
  try {
    const entrada = { nombre: texto(datos, "nombre"), descripcion: texto(datos, "descripcion"), consignas: leido.consignas, noche: leido.noche, luz: leido.luz, luz_brillo_pct: leido.luz_brillo_pct, luces: leido.luces, riego_umbral_pct: leido.riego_umbral_pct, agua: leido.agua };
    perfil = id === null ? crearPerfil(entrada) : actualizarPerfil(id, entrada);
  } catch (e) {
    if (e instanceof PerfilInvalido) return fallo(e.message, enSuHueco(e.detalles));
    console.error(e);
    return fallo("No se ha podido guardar el perfil.");
  }
  await ponerAviso({
    texto: (id === null ? `Perfil «${perfil.nombre}» creado.` : `Perfil «${perfil.nombre}» guardado.`) + (id === null ? "" : avisoDeUso(perfil) + avisoDeLimites(perfil)),
  });
  revalidatePath("/perfiles");
  revalidatePath("/recetas");
  revalidatePath("/estaciones/[id]", "page");
  redirect(`/perfiles#${anclaPerfil(perfil.id)}`);
}

/** Borra un perfil propio si no lo usa ninguna receta ni ningún cultivo en curso. */
export async function borrarPerfilDePagina(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = texto(datos, "id");
  if (/^\d+$/.test(id)) {
    try {
      const nombre = borrarPerfilSinUso(Number(id));
      await ponerAviso({ texto: `Perfil «${nombre}» borrado.` });
    } catch (e) {
      if (!(e instanceof PerfilInvalido)) throw e;
      await ponerAviso({ texto: e.message, error: true });
    }
  }
  revalidatePath("/perfiles");
  revalidatePath("/estaciones/[id]", "page");
}

/** Un perfil del paquete que se revisa, con lo que pasará con él si se importa. */
export interface PerfilRevisado {
  nombre: string;
  descripcion: string;
  /** Sus consignas en una línea, como en la ficha. */
  valores: string;
  /** Su variante de noche en una línea, o `null` si no trae. */
  noche: string | null;
  /** Su horario de luz y su umbral de riego; vacío si no los toca. */
  extras: string;
  situacion: SituacionPerfil;
  /** `igual`: el de aquí que ya tiene esos valores. `choque`: el que se llama igual. */
  existente: string | null;
  /** El nombre con el que entraría como copia. */
  nombreCopia: string | null;
}

export interface EstadoPaquete {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
  /**
   * Tras leer el archivo: qué trae y qué pasará con cada perfil, y el paquete ya leído
   * (`contenido`), que vuelve en un campo oculto al confirmar: así el segundo paso no necesita
   * el archivo ni guardar nada entre los dos.
   */
  revision?: { contenido: string; perfiles: PerfilRevisado[] };
}

function textoNoche(p: PerfilArchivo): string | null {
  const n = p.noche;
  if (!n) return null;
  const horas = `desde las ${textoHora(n.noche_desde_min)} hasta las ${textoHora(n.dia_desde_min)}`;
  return `${n.activa ? "De noche" : "Noche guardada y desactivada"}, ${horas}: ${textoConsignas(n.consignas)}${textoTramosDeMas(n)}`;
}

const CUENTAS: Record<string, [string, string]> = {
  creado: ["nuevo", "nuevos"],
  copiado: ["como copia", "como copia"],
  sustituido: ["sustituido", "sustituidos"],
};

/**
 * Importar un paquete de perfiles, en dos pasos con la misma acción (campo `paso`). `revisar`
 * lee el archivo del campo `archivo` y devuelve qué pasará con cada perfil, sin guardar nada.
 * `importar` recibe el paquete ya leído (`contenido`) y, por cada perfil que choca con uno de
 * aquí, `decision_<posición>` (`copia` o `sustituir`); lo vuelve a validar entero, guarda todos
 * o ninguno y vuelve a la lista con un aviso.
 */
export async function importarPaquete(_previo: EstadoPaquete | null, datos: FormData): Promise<EstadoPaquete> {
  await exigirSesion();
  const mal = (mensaje: string): EstadoPaquete => ({ ok: false, mensaje, marca: Date.now() });
  const demasiado = `El archivo es demasiado grande: un paquete de perfiles ocupa como mucho ${TAMANO_MAXIMO_ARCHIVO_PERFILES / 1024} KB.`;

  if (texto(datos, "paso") !== "importar") {
    const archivo = datos.get("archivo");
    if (!(archivo instanceof File) || archivo.size === 0) return mal("Elige el archivo perfiles.json de un paquete de perfiles.");
    if (archivo.size > TAMANO_MAXIMO_ARCHIVO_PERFILES) return mal(demasiado);
    try {
      const leidos = leerArchivoPerfiles(await archivo.text());
      const perfiles = planDeImportacion(leidos).map(
        (p): PerfilRevisado => ({
          nombre: p.perfil.nombre,
          descripcion: p.perfil.descripcion,
          valores: textoConsignas(p.perfil.consignas),
          noche: textoNoche(p.perfil),
          extras: extrasDePerfil(p.perfil),
          situacion: p.situacion,
          existente: p.existente?.nombre ?? null,
          nombreCopia: p.nombreCopia,
        }),
      );
      const contenido = JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, version: VERSION_ARCHIVO_PERFILES, perfiles: leidos });
      return { ok: true, mensaje: "", marca: Date.now(), revision: { contenido, perfiles } };
    } catch (e) {
      if (e instanceof PerfilInvalido) return mal(`No se ha importado nada. ${e.message}`);
      console.error(e);
      return mal("No se pudo leer el archivo.");
    }
  }

  const contenido = texto(datos, "contenido");
  if (!contenido) return mal("No ha llegado el paquete: vuelve a elegir el archivo.");
  if (Buffer.byteLength(contenido, "utf8") > TAMANO_MAXIMO_ARCHIVO_PERFILES) return mal(demasiado);
  let hechos: ReturnType<typeof importarPerfiles>;
  try {
    const decisiones: Record<string, DecisionChoque> = {};
    leerArchivoPerfiles(contenido).forEach((p, i) => {
      if (texto(datos, `decision_${i}`) === "sustituir") decisiones[p.nombre] = "sustituir";
    });
    hechos = importarPerfiles(contenido, decisiones);
  } catch (e) {
    if (e instanceof PerfilInvalido) return mal(`No se ha importado nada. ${e.message}`);
    console.error(e);
    return mal("No se pudieron importar los perfiles; no se ha guardado ninguno.");
  }
  const partes = Object.entries(CUENTAS)
    .map(([hecho, [uno, varios]]) => {
      const n = hechos.filter((h) => h.hecho === hecho).length;
      return n === 0 ? "" : `${n} ${n === 1 ? uno : varios}`;
    })
    .filter(Boolean);
  const omitidos = hechos.filter((h) => h.hecho === "omitido").length;
  const guardados = hechos.length - omitidos;
  await ponerAviso({
    texto:
      (guardados === 0
        ? "No se ha importado ningún perfil"
        : `${guardados === 1 ? "Perfil importado" : `${guardados} perfiles importados`} (${partes.join(", ")})`) +
      (omitidos ? `; ${omitidos === 1 ? "1 omitido, que ya lo tenías igual" : `${omitidos} omitidos, que ya los tenías iguales`}.` : "."),
  });
  revalidatePath("/perfiles");
  revalidatePath("/recetas");
  revalidatePath("/estaciones/[id]", "page");
  const primero = hechos.find((h) => h.hecho !== "omitido") ?? hechos[0];
  redirect(`/perfiles#${anclaPerfil(primero.perfil.id)}`);
}
