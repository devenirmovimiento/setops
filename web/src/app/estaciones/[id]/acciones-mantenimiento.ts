"use server";

// Acciones de la sección «Mantenimiento» del panel de una estación: apuntar que una tarea
// se ha hecho hoy, guardar lo que aguanta el depósito y la casilla del agua de pocas sales, y crear la tarea de un aviso vencido.
// No hablan con la placa: solo con la base de la web (src/lib/mantenimiento.ts).

import { revalidatePath } from "next/cache";
import { buscarEstacion } from "@/lib/estaciones";
import {
  definicionDe,
  esTipoMantenimiento,
  estadoMantenimiento,
  guardarDuracionDeposito,
  registrarConRelleno,
  textosVencido,
  validarDuracionDeposito,
} from "@/lib/mantenimiento";
import { guardarAguaPocasSales } from "@/lib/agua-pocas-sales";
import { ExistenciasInsuficientes, InsumoInvalido, buscarInsumo, registrarMovimiento, textoCantidad } from "@/lib/inventario";
import { exigirSesion } from "@/lib/sesion-servidor";
import { crearTareaDeMantenimiento } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface EstadoAccionMantenimiento {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

function respuesta(ok: boolean, mensaje: string): EstadoAccionMantenimiento {
  return { ok, mensaje, marca: Date.now() };
}

function revalidar() {
  revalidatePath("/estaciones/[id]", "page");
  revalidatePath("/");
}

/**
 * «Hecho hoy»: apunta el mantenimiento con su nota opcional, deja un evento y resuelve la
 * alerta de ese tipo si estaba activa.
 */
export async function marcarMantenimiento(
  _previo: EstadoAccionMantenimiento | null,
  datos: FormData,
): Promise<EstadoAccionMantenimiento> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const tipo = datos.get("tipo");
  if (!esTipoMantenimiento(tipo)) return respuesta(false, "Ese mantenimiento no existe.");
  let relleno = false;
  try {
    const hecho = registrarConRelleno(estacion.id, tipo, String(datos.get("nota") ?? ""), datos.get("con_relleno") === "1");
    if (hecho === null) return respuesta(false, "Esa estación ya no está dada de alta.");
    relleno = hecho.relleno;
  } catch (e) {
    console.error(`[setops] No se ha podido apuntar el mantenimiento: ${(e as Error).message}`);
    return respuesta(false, "No se ha apuntado nada por un error de la web.");
  }
  const accion = definicionDe(tipo).accion;
  const repuesto = descontarRepuesto(String(datos.get("repuesto") ?? ""), estacion.id, accion);
  revalidar();
  if (repuesto) revalidatePath("/inventario");
  return respuesta(true, `Apuntado: ${accion}${relleno ? " y rellenarlo" : ""}, hoy. El uso vuelve a contar desde ahora.${repuesto ? ` ${repuesto}` : ""}`);
}

/**
 * Descuenta un repuesto del inventario (`repuesto`: el id del insumo; vacío, nada) tras
 * apuntar el mantenimiento. Si no queda ninguno no lo deja en negativo: lo dice. Devuelve
 * la frase para el mensaje, o `null` si no se pidió.
 */
function descontarRepuesto(repuesto: string, estacionId: number, accion: string): string | null {
  if (!/^\d+$/.test(repuesto)) return null;
  const id = Number(repuesto);
  try {
    registrarMovimiento(id, { tipo: "salida", cantidad: 1, motivo: `Mantenimiento: ${accion}`, estacion_id: estacionId }, zonaHoraria());
    const insumo = buscarInsumo(id)!;
    return `Descontado 1 de ${insumo.nombre}: quedan ${textoCantidad(insumo.existencias, insumo.unidad)}.`;
  } catch (e) {
    if (e instanceof ExistenciasInsuficientes) {
      return `No se ha descontado el repuesto: en el inventario no queda ninguno de ${e.faltan[0].nombre}. Apunta la entrada o un ajuste en el inventario.`;
    }
    if (e instanceof InsumoInvalido) return `No se ha descontado el repuesto: ${e.message}`;
    throw e;
  }
}

/** Guarda las horas de atomizador que aguanta el depósito de esta caja (vacío = sin recordatorio). */
export async function guardarDeposito(
  _previo: EstadoAccionMantenimiento | null,
  datos: FormData,
): Promise<EstadoAccionMantenimiento> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const validado = validarDuracionDeposito(String(datos.get("deposito_horas") ?? ""));
  if (!validado.ok) return respuesta(false, `No se ha guardado: ${validado.mensaje}`);
  if (!guardarDuracionDeposito(estacion.id, validado.horas)) return respuesta(false, "Esa estación ya no está dada de alta.");
  revalidar();
  return respuesta(
    true,
    validado.horas === null
      ? "Guardado: sin recordatorio del depósito."
      : `Guardado: avisa al llegar a ${validado.horas.toLocaleString("es-ES")} h de atomizador desde el último relleno.`,
  );
}

/** Guarda la casilla «Agua de pocas sales» de esta caja: marcada, la declara; sin marcar, no se sabe. */
export async function guardarAgua(
  _previo: EstadoAccionMantenimiento | null,
  datos: FormData,
): Promise<EstadoAccionMantenimiento> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  const declara = datos.get("agua_pocas_sales") === "1";
  if (!estacion || !guardarAguaPocasSales(estacion.id, declara)) return respuesta(false, "Esa estación ya no está dada de alta.");
  revalidar();
  revalidatePath("/cultivos", "layout");
  return respuesta(
    true,
    declara
      ? "Guardado: esta caja usa agua de pocas sales."
      : "Guardado: no se sabe qué agua usa esta caja. Se avisará al poner en ella una especie que pida agua de pocas sales.",
  );
}

/**
 * «Crear tarea» de un aviso de mantenimiento vencido: una tarea de mantenimiento para hoy,
 * ligada a la estación. Si ya había una pendiente de ese aviso, no crea otra.
 */
export async function crearTareaMantenimiento(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  const tipo = datos.get("tipo");
  if (!estacion || !esTipoMantenimiento(tipo)) return;
  const def = definicionDe(tipo);
  const estado = estadoMantenimiento(estacion.id).find((e) => e.tipo === tipo);
  const detalle = estado?.vencido ? `${textosVencido(estado).mensaje}.` : "";
  crearTareaDeMantenimiento(estacion.id, tipo, def.accion[0].toUpperCase() + def.accion.slice(1), detalle, zonaHoraria());
  revalidatePath("/", "layout");
}
