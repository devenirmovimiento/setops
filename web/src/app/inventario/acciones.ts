"use server";

// Acciones del inventario (src/lib/inventario.ts): dar de alta y editar insumos, darlos de
// alta desde la lista sugerida, apuntar entradas, salidas y ajustes, retirar un insumo (o
// volverlo a usar), «comprado» desde la lista de la compra y apuntar la entrada al hacer su
// tarea de compra.

import { revalidatePath } from "next/cache";
import { ponerAviso } from "@/lib/aviso-servidor";
import {
  ExistenciasInsuficientes,
  INSUMOS_SUGERIDOS,
  InsumoInvalido,
  apuntarCompra,
  buscarInsumo,
  crearInsumo,
  crearVarios,
  editarInsumo,
  esTipoMovimiento,
  leerCantidad,
  registrarMovimiento,
  retirarInsumo,
  textoCantidad,
  type DatosInsumo,
} from "@/lib/inventario";
import { exigirSesion } from "@/lib/sesion-servidor";
import { buscarTarea, completarTarea } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface EstadoInventario {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** La salida dejaría el insumo en negativo: el formulario ofrece apuntarla igualmente. */
  negativo?: boolean;
}

const bien = (mensaje: string): EstadoInventario => ({ ok: true, mensaje, marca: Date.now() });
const mal = (mensaje: string, negativo = false): EstadoInventario => ({ ok: false, mensaje, marca: Date.now(), ...(negativo ? { negativo } : {}) });

const texto = (datos: FormData, campo: string): string => {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
};

function entero(datos: FormData, campo: string): number {
  const v = texto(datos, campo);
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

function revalidar() {
  revalidatePath("/", "layout");
}

function error(e: unknown, generico: string): EstadoInventario {
  if (e instanceof ExistenciasInsuficientes) return mal(`${e.message} Si es así, marca «Apuntarla aunque quede en negativo».`, true);
  if (e instanceof InsumoInvalido) return mal(e.message);
  console.error(e);
  return mal(generico);
}

/** Los datos de un insumo desde su formulario; lanza `InsumoInvalido` si un número no vale. */
function datosInsumo(datos: FormData, prefijo = ""): DatosInsumo {
  const minimo = leerCantidad(datos.get(`${prefijo}minimo`));
  if (Number.isNaN(minimo)) throw new InsumoInvalido("El mínimo tiene que ser un número de 0 en adelante.");
  const precio = leerCantidad(datos.get(`${prefijo}precio`));
  if (Number.isNaN(precio)) throw new InsumoInvalido("El precio tiene que ser un número de 0 en adelante.");
  return {
    nombre: texto(datos, `${prefijo}nombre`),
    categoria: texto(datos, `${prefijo}categoria`),
    unidad: texto(datos, `${prefijo}unidad`),
    minimo,
    precio,
    notas: texto(datos, `${prefijo}notas`),
  };
}

export async function crear(_previo: EstadoInventario | null, datos: FormData): Promise<EstadoInventario> {
  await exigirSesion();
  try {
    const iniciales = leerCantidad(datos.get("existencias"));
    if (Number.isNaN(iniciales)) return mal("Las existencias tienen que ser un número de 0 en adelante.");
    const insumo = crearInsumo(datosInsumo(datos), { existenciasIniciales: iniciales, zona: zonaHoraria() });
    revalidar();
    return bien(
      `Dado de alta: «${insumo.nombre}», con ${textoCantidad(insumo.existencias, insumo.unidad)}.${
        insumo.tarea_id !== null ? " Está por debajo de su mínimo: va a la lista de la compra." : ""
      }`,
    );
  } catch (e) {
    return error(e, "No se pudo dar de alta el insumo.");
  }
}

export async function editar(_previo: EstadoInventario | null, datos: FormData): Promise<EstadoInventario> {
  await exigirSesion();
  try {
    const insumo = editarInsumo(entero(datos, "id"), datosInsumo(datos), zonaHoraria());
    revalidar();
    return bien(`Guardado: «${insumo.nombre}».`);
  } catch (e) {
    return error(e, "No se pudieron guardar los cambios.");
  }
}

/** Alta de los insumos marcados de la lista sugerida, cada uno con lo contado y su mínimo. */
export async function crearSugeridos(_previo: EstadoInventario | null, datos: FormData): Promise<EstadoInventario> {
  await exigirSesion();
  try {
    const elegidos: { datos: DatosInsumo; existencias: number | null }[] = [];
    INSUMOS_SUGERIDOS.forEach((s, i) => {
      if (texto(datos, `sugerido-${i}`) !== "1") return;
      const existencias = leerCantidad(datos.get(`sugerido-${i}-existencias`));
      const minimo = leerCantidad(datos.get(`sugerido-${i}-minimo`));
      if (Number.isNaN(existencias) || Number.isNaN(minimo)) {
        throw new InsumoInvalido(`Las existencias y el mínimo de «${s.nombre}» tienen que ser números de 0 en adelante.`);
      }
      elegidos.push({ datos: { ...s, minimo: minimo ?? 0 }, existencias });
    });
    if (elegidos.length === 0) return mal("Marca al menos uno.");
    const creados = crearVarios(elegidos, zonaHoraria());
    revalidar();
    const faltan = creados.filter((i) => i.falta).length;
    return bien(
      `${creados.length === 1 ? "Dado de alta 1 insumo" : `Dados de alta ${creados.length} insumos`}.${
        faltan > 0 ? ` ${faltan === 1 ? "Uno está" : `${faltan} están`} por debajo de su mínimo: a la lista de la compra.` : ""
      }`,
    );
  } catch (e) {
    return error(e, "No se pudieron dar de alta.");
  }
}

/** Entrada, salida o ajuste de un insumo. */
export async function mover(_previo: EstadoInventario | null, datos: FormData): Promise<EstadoInventario> {
  await exigirSesion();
  try {
    const tipo = texto(datos, "tipo");
    if (!esTipoMovimiento(tipo)) return mal("Elige si entra, sale o es un ajuste.");
    const cantidad = leerCantidad(datos.get("cantidad"));
    if (cantidad === null || Number.isNaN(cantidad)) return mal("Escribe la cantidad (un número de 0 en adelante).");
    const id = entero(datos, "id");
    const { tarea } = registrarMovimiento(
      id,
      { tipo, cantidad, motivo: texto(datos, "motivo"), forzar: texto(datos, "forzar") === "1" },
      zonaHoraria(),
    );
    const insumo = buscarInsumo(id)!;
    revalidar();
    return bien(
      `Apuntado. Quedan ${textoCantidad(insumo.existencias, insumo.unidad)}.${
        tarea ? " Ha bajado de su mínimo: va a la lista de la compra." : ""
      }`,
    );
  } catch (e) {
    return error(e, "No se pudo apuntar el movimiento.");
  }
}

/** Retira un insumo de la lista, o lo vuelve a poner en uso (`volver=1`). */
export async function retirar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = entero(datos, "id");
  const volver = texto(datos, "volver") === "1";
  let hecho = false;
  try {
    hecho = Number.isInteger(id) && retirarInsumo(id, !volver, zonaHoraria());
  } catch (e) {
    // El equipo montado en alguna caja no se retira.
    if (!(e instanceof InsumoInvalido)) throw e;
    await ponerAviso({ texto: e.message, error: true });
  }
  if (hecho) {
    const insumo = buscarInsumo(id);
    await ponerAviso({
      texto: volver ? `«${insumo?.nombre}» vuelve a estar en uso.` : `«${insumo?.nombre}» retirado: sigue en «Retirados», abajo, por si vuelves a usarlo.`,
    });
  }
  revalidar();
}

/**
 * «Comprado» desde la lista de la compra: apunta la entrada de lo comprado con lo que se pagó
 * (opcional, en total). El resultado va en el aviso de la página, porque si el insumo vuelve
 * a su mínimo sale de la lista y su formulario desaparece.
 */
export async function comprar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = entero(datos, "id");
  const cantidad = leerCantidad(datos.get("cantidad"));
  const precio = leerCantidad(datos.get("precio"));
  try {
    if (!Number.isInteger(id)) throw new InsumoInvalido("Ese insumo ya no existe.");
    if (cantidad === null || Number.isNaN(cantidad) || cantidad <= 0) throw new InsumoInvalido("Escribe cuánto has comprado (un número mayor que 0).");
    if (Number.isNaN(precio)) throw new InsumoInvalido("El precio tiene que ser un número de 0 en adelante, o vacío.");
    const { insumo } = apuntarCompra(id, { cantidad, precio }, zonaHoraria());
    await ponerAviso({
      texto: `Apuntada la compra de ${insumo.nombre}: quedan ${textoCantidad(insumo.existencias, insumo.unidad)}.${
        insumo.falta ? " Aún no llega a su mínimo: sigue en la lista." : " Ya llega a su mínimo: sale de la lista."
      }`,
    });
  } catch (e) {
    if (!(e instanceof InsumoInvalido)) throw e;
    await ponerAviso({ texto: `No se apuntó la compra: ${e.message}`, error: true });
  }
  revalidar();
}

/**
 * Marca hecha la tarea de compra de un insumo y apunta la entrada de lo comprado. Sin
 * cantidad, solo la marca hecha.
 */
export async function completarConEntrada(datos: FormData): Promise<void> {
  await exigirSesion();
  const zona = zonaHoraria();
  const tarea = Number.isInteger(entero(datos, "id")) ? buscarTarea(entero(datos, "id")) : null;
  if (!tarea || tarea.hecha_en !== null) {
    revalidar();
    return;
  }
  const cantidad = leerCantidad(datos.get("cantidad"));
  // Primero hecha: si con lo comprado aún no llega al mínimo, la entrada crea la siguiente.
  completarTarea(tarea.id, zona);
  if (tarea.insumo_id !== null && cantidad !== null && !Number.isNaN(cantidad) && cantidad > 0) {
    try {
      const { tarea: otra } = registrarMovimiento(tarea.insumo_id, { tipo: "entrada", cantidad, motivo: "Compra (desde su tarea)" }, zona);
      const insumo = buscarInsumo(tarea.insumo_id)!;
      await ponerAviso({
        texto: `Apuntada la compra: quedan ${textoCantidad(insumo.existencias, insumo.unidad)} de ${insumo.nombre}.${
          otra ? " Aún no llega a su mínimo: queda otra tarea de compra." : ""
        }`,
      });
    } catch (e) {
      if (!(e instanceof InsumoInvalido)) throw e;
      await ponerAviso({ texto: `Tarea hecha, pero no se apuntó la entrada: ${e.message}`, error: true });
    }
  }
  revalidar();
}
