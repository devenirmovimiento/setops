// Lo que hacen en una caja «Aplicar a la estación» y la pausa de mantenimiento, sin formulario:
// lo usan las acciones de su panel (src/app/estaciones/[id]/acciones.ts) y las acciones sobre
// varias cajas (src/lib/lotes.ts), así que las dos comprueban, escriben y anotan lo mismo. No
// lanzan: devuelven el resultado con un mensaje para la persona. Quien llama ha comprobado la
// sesión y revalida sus páginas.

import { abrirAclimatacion, brilloComunDeCaja, brillosDeCaja, cicloEnLaWeb, haciaDonde, necesitaBrillos, perfilSuelto, soloDePerfil, textoValores } from "./aclimatacion";
import { pasosDe, pasosDeAclimatacion, textoPaso, textoPlan, type OrigenAclimatacion, type PlanAclimatacion } from "./aclimatacion-pasos";
import { MENSAJE_FALTA_ACEPTAR_CO2 } from "./api-estacion/co2";
import { LAZOS, avisoSinVpd, cambioParaCaja, combinarYValidar, minimoCo2 } from "./api-estacion/consignas";
import { ErrorEstacion } from "./api-estacion/cliente";
import { PAUSA_MAXIMA_S, PAUSA_MINIMA_S, validarPausa } from "./api-estacion/pausa";
import { CAPACIDADES, type Consignas, type ConsignasParciales, type DetalleError } from "./api-estacion/tipos";
import { CAMPOS, CONMUTADORES, etiquetaDe, mensajeDeDetalle, valorConUnidad } from "./consignas-formulario";
import { db } from "./db";
import { avisoIncompatible, clienteDe, tieneCapacidad, type Estacion } from "./estaciones";
import { anotarCambioConsignas, anotarEvento, anotarFinPausa, anotarPausa } from "./eventos";
import { prepararLuz, tieneLuz, type ResultadoLuz } from "./luz-caja";
import { prepararRiego, type ResultadoRiego } from "./riego-caja";
import type { Perfil } from "./perfiles";
import { TIMEOUT_PETICION_MS, recolector } from "./recolector";

export interface ResultadoConsignas {
  ok: boolean;
  mensaje: string;
  detalles: DetalleError[];
  /** Las que quedan en uso, si se han cambiado. */
  consignas?: Consignas;
}

/** «HR objetivo 90 %, banda de HR 5 %»: los campos de `cambio` como han quedado en `nuevas`. */
function resumenCambio(cambio: ConsignasParciales, nuevas: Consignas): string {
  return Object.entries(cambio)
    .flatMap(([grupo, campos]) =>
      Object.keys(campos ?? {}).map((campo) => {
        const ruta = `${grupo}.${campo}`;
        const valor = (nuevas as unknown as Record<string, Record<string, number | boolean | null>>)[grupo][campo];
        const unidad = CAMPOS.find((c) => c.ruta === ruta)?.unidad ?? "";
        const lazo = LAZOS.find((l) => ruta === `${l}.regular`);
        const etiqueta = etiquetaDe(lazo ?? ruta);
        // «Banda de HR» → «banda de HR»; «HR objetivo» y «CO₂ máximo» se quedan como están.
        const texto = /^.[a-záéíóúñ]/.test(etiqueta) ? etiqueta[0].toLowerCase() + etiqueta.slice(1) : etiqueta;
        if (lazo) return `${texto}: ${CONMUTADORES[lazo][valor ? "encendido" : "apagado"]}`;
        return `${texto} ${valorConUnidad(valor as number | null, unidad, ruta)}`;
      }),
    )
    .join(", ");
}

/**
 * Cambia consignas de una caja (`PUT /api/consignas`). `cambio` son los campos que tocar o una
 * función que los saca de las que la caja tiene en ese momento. Valida el resultado con las
 * reglas de docs/api.md antes de mandarlo, y la estación vuelve a validar: todo o nada. Con
 * `perfil` pone también su horario de luz, si lleva (src/lib/luz-caja.ts), y su
 * umbral de riego (src/lib/riego-caja.ts), justo antes: si la caja no los tiene o no los admite, lo dice el mensaje y las consignas se cambian igual.
 * Si el perfil regula la humedad por VPD y la caja no (sin la capacidad `humedad_vpd`), va su humedad relativa y el mensaje lo dice.
 * Empezar a enriquecer con CO₂ (un mínimo donde no lo había) exige `aceptaCo2`: que la persona haya
 * aceptado su aviso de seguridad.
 */
export async function aplicarConsignas(
  estacion: Estacion,
  cambio: ConsignasParciales | ((actuales: Consignas) => ConsignasParciales),
  perfil: (Pick<Perfil, "id" | "nombre" | "luz" | "luz_brillo_pct" | "luces" | "riego_umbral_pct"> & Partial<Pick<Perfil, "consignas">>) | null = null,
  { aceptaCo2 = false }: { aceptaCo2?: boolean } = {},
): Promise<ResultadoConsignas> {
  const no = (mensaje: string, detalles: DetalleError[] = []): ResultadoConsignas => ({ ok: false, mensaje, detalles });
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return no(`No se ha cambiado nada: ${incompatible}.`);
  // clienteDe vuelve a negarse a escribir si la estación es incompatible.
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  let luz: ResultadoLuz | null = null;
  let riego: ResultadoRiego | null = null;
  try {
    const actuales = await cliente.consignas();
    const pedido = typeof cambio === "function" ? cambio(actuales) : cambio;
    const sinCambios = Object.keys(pedido).length === 0;
    if (!aceptaCo2 && minimoCo2(actuales) === null && minimoCo2(pedido) !== null) return no(MENSAJE_FALTA_ACEPTAR_CO2);
    const previa = combinarYValidar(actuales, pedido);
    if (!sinCambios && !previa.ok) return no("Hay consignas fuera de rango; no se ha cambiado nada.", previa.detalles);
    const plan = perfil && (await prepararLuz(estacion, cliente, perfil));
    const planRiego = perfil && (await prepararRiego(estacion.id, cliente, perfil));
    luz = plan && (await plan.aplicar());
    if (luz?.estado === "puesta") recolector().anotarFunciones(estacion.id, luz.funciones);
    riego = planRiego && (await planRiego.aplicar());
    if (riego?.estado === "puesto") recolector().anotarFunciones(estacion.id, riego.funciones);
    // Un perfil que regula por VPD en una caja que no lo sabe hacer: va su humedad, y se dice.
    const sinVpd = avisoSinVpd(actuales, perfil?.consignas);
    const extras = [luz, riego].map((r) => (r ? ` ${r.texto}` : "")).join("") + (sinVpd ? ` ${sinVpd}` : "");
    if (sinCambios) {
      return { ok: true, mensaje: `«${estacion.nombre}» ya tenía esas consignas.${extras}`, detalles: [], consignas: actuales };
    }
    const nuevas = await cliente.cambiarConsignas(pedido);
    recolector().anotarConsignas(estacion.id, nuevas);
    try {
      // `actuales` son las que tenía la estación justo antes: el evento guarda anterior y nuevo.
      anotarCambioConsignas(estacion.id, actuales, nuevas);
    } catch (e) {
      // El cambio ya está aplicado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de consignas: ${(e as Error).message}`);
    }
    return {
      ok: true,
      mensaje: `Consignas guardadas en «${estacion.nombre}»: ${resumenCambio(pedido, nuevas)}.${extras}`,
      detalles: [],
      consignas: nuevas,
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      const conExtras =
        (luz?.estado === "puesta" ? " El horario de luz del perfil sí se ha puesto." : "") +
        (riego?.estado === "puesto" ? " Su umbral de riego sí se ha puesto." : "");
      if (e.codigo === "consigna_invalida") return no(`La estación ha rechazado el cambio: ${e.message}${conExtras ? `.${conExtras}` : ""}`, e.detalles);
      return no(`No se han podido cambiar las consignas: ${e.message}. La estación sigue con las que tenía.${conExtras}`);
    }
    console.error(e);
    return no("No se han podido cambiar las consignas por un error de la web.");
  }
}

/** Por qué no se puede ir poco a poco en una caja con ciclo día y noche: los dos escribirían las mismas consignas. */
export const MENSAJE_POCO_A_POCO_CON_CICLO =
  "Esta caja alterna consignas de día y de noche: no se pueden cambiar poco a poco desde aquí. Hazlo con un perfil, en «Fases» de su cultivo, o déjalo en 0 días.";

/**
 * «Aplicar poco a poco» de unas consignas sueltas: pone ya el primer paso y deja abierta la
 * aclimatación de la caja (src/lib/aclimatacion.ts) desde las consignas que tiene hasta esas con
 * `cambio`. Lo que no va por pasos (la renovación, los tiempos máximos, las ráfagas, el CO₂ mínimo,
 * el horario de luz y el riego del perfil cargado) cambia al empezar. Antes de escribir nada comprueba el final y todos
 * los pasos. Mismos argumentos y reglas que `aplicarConsignas`, que es quien escribe.
 */
export async function aplicarPocoAPoco(
  estacion: Estacion,
  cambio: ConsignasParciales,
  plan: PlanAclimatacion,
  perfil: Perfil | null = null,
  { aceptaCo2 = false }: { aceptaCo2?: boolean } = {},
): Promise<ResultadoConsignas> {
  const no = (mensaje: string, detalles: DetalleError[] = []): ResultadoConsignas => ({ ok: false, mensaje, detalles });
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return no(`No se ha cambiado nada: ${incompatible}.`);
  const total = pasosDe(plan);
  // Con un solo paso no hay nada que repartir.
  if (total <= 1) return aplicarConsignas(estacion, cambio, perfil, { aceptaCo2 });
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  let origen: OrigenAclimatacion;
  let destino: Perfil;
  let primero: Perfil;
  let pedido: ConsignasParciales;
  try {
    const estado = await cliente.estado();
    if (cicloEnLaWeb(estacion.id) || estado.ciclo?.activo) return no(MENSAJE_POCO_A_POCO_CON_CICLO);
    const actuales = await cliente.consignas();
    const final = combinarYValidar(actuales, cambio);
    if (!final.ok) return no("Hay consignas fuera de rango; no se ha cambiado nada.", final.detalles);
    const funciones = perfil && necesitaBrillos(estacion, perfil) && tieneLuz(estado) ? await cliente.funciones() : null;
    origen = { dia: soloDePerfil(actuales), noche: null, luces: funciones && brillosDeCaja(funciones), luz_brillo_pct: funciones && brilloComunDeCaja(funciones) };
    destino = perfilSuelto(
      {
        consignas: soloDePerfil(final.consignas),
        luz: perfil?.luz ?? null,
        // Solo los brillos que la caja puede poner.
        luz_brillo_pct: origen.luz_brillo_pct != null ? (perfil?.luz_brillo_pct ?? null) : null,
        luces: origen.luces ? (perfil?.luces ?? null) : null,
      },
      perfil,
    );
    const pasos = pasosDeAclimatacion(origen, destino, plan);
    primero = pasos[0].perfil;
    const igual = (p: Perfil) => JSON.stringify([p.consignas, p.luz_brillo_pct, p.luces]) === JSON.stringify([destino.consignas, destino.luz_brillo_pct, destino.luces]);
    if (igual(primero)) {
      return no("Nada de lo que has cambiado va por pasos (solo la humedad, la temperatura, el CO₂ máximo y el brillo de las luces), o es tan poco que cabe en uno. No se ha cambiado nada: déjalo en 0 días para aplicarlo ya.");
    }
    // Lo que es de la caja (tiempos máximos, ráfagas, CO₂ mínimo) va entero desde el primer paso.
    const conPaso = (p: Perfil): ConsignasParciales => {
      const minimo = cambio.co2?.minimo_ppm;
      const delPaso = cambioParaCaja(actuales, { ...p.consignas, co2: { ...p.consignas.co2, ...(minimo === undefined ? {} : { minimo_ppm: minimo }) } });
      return Object.fromEntries(
        Object.keys({ ...cambio, ...delPaso }).map((g) => [g, { ...cambio[g as keyof ConsignasParciales], ...delPaso[g as keyof ConsignasParciales] }]),
      ) as ConsignasParciales;
    };
    for (const p of pasos) {
      const r = combinarYValidar(actuales, conPaso(p.perfil));
      if (!r.ok) {
        return no(`No se puede ir poco a poco: el ${textoPaso(plan, p.paso)} no cumpliría las reglas de las consignas (${r.detalles.map(mensajeDeDetalle).join("; ")}). No se ha cambiado nada.`);
      }
    }
    pedido = soloDistinto(actuales, conPaso(primero));
  } catch (e) {
    if (e instanceof ErrorEstacion) return no(`No se han podido cambiar las consignas: ${e.message}. La estación sigue con las que tenía.`);
    console.error(e);
    return no("No se han podido cambiar las consignas por un error de la web.");
  }

  const r = await aplicarConsignas(estacion, pedido, perfil && { ...perfil, luz_brillo_pct: primero.luz_brillo_pct ?? null, luces: primero.luces ?? null }, { aceptaCo2 });
  if (!r.ok) return r;
  const ahora_s = Math.floor(Date.now() / 1000);
  try {
    const fila = abrirAclimatacion({ estacionId: estacion.id, cultivoId: null, destino, plan, origen, origenNombre: "", tramo: null, enPlaca: false }, ahora_s);
    // El perfil que puso el último cambio de fase ya no es de donde parte la caja (`origenDeCaja`).
    db().prepare("DELETE FROM ciclos WHERE estacion_id = ?").run(estacion.id);
    anotarEvento(
      estacion.id,
      {
        tipo: "aclimatacion_paso",
        gravedad: "info",
        mensaje: `Empieza la aclimatación ${haciaDonde(fila)}, ${textoPlan(plan)} (${textoPaso(plan, 1)}): de ${textoValores(origen.dia)} a ${textoValores(destino.consignas)}.`,
        datos: { cultivo: null, perfil: destino.id, paso: 1, pasos: total, origen: "web" },
      },
      ahora_s,
    );
  } catch (e) {
    console.error(e);
    return no("El primer paso está puesto en la caja, pero no se ha podido guardar la aclimatación por un error de la web: la caja se queda en ese paso.");
  }
  return { ...r, mensaje: `Poco a poco, ${textoPlan(plan)}: puesto el primero. ${r.mensaje}` };
}

/** Los campos de `cambio` que no tienen ya ese valor: los demás no se escriben ni se dicen. */
function soloDistinto(actuales: Consignas, cambio: ConsignasParciales): ConsignasParciales {
  const tiene = actuales as unknown as Record<string, Record<string, unknown>>;
  return Object.fromEntries(
    Object.entries(cambio).flatMap(([grupo, campos]) => {
      const distintos = Object.entries(campos ?? {}).filter(([campo, valor]) => tiene[grupo]?.[campo] !== valor);
      return distintos.length > 0 ? [[grupo, Object.fromEntries(distintos)]] : [];
    }),
  ) as ConsignasParciales;
}

/**
 * Pausa de mantenimiento: con `minutos` la empieza o la alarga (`POST /api/pausa`) y con
 * `"reanudar"` la termina (`DELETE /api/pausa`). Anota el evento y sondea la estación para que
 * la web enseñe ya los actuadores apagados (o de vuelta).
 */
export async function cambiarPausa(estacion: Estacion, orden: { minutos: number } | "reanudar"): Promise<{ ok: boolean; mensaje: string }> {
  const respuesta = (ok: boolean, mensaje: string) => ({ ok, mensaje });
  const reanudar = orden === "reanudar";
  const nada = reanudar ? "No se ha reanudado nada" : "No se ha pausado nada";
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.pausa)) {
    return respuesta(false, "El firmware de esta estación no admite la pausa de mantenimiento: actualízalo.");
  }

  let duracion_s = 0;
  if (!reanudar) {
    const leido = validarPausa({ duracion_s: orden.minutos * 60 });
    if (!leido.ok) {
      return respuesta(false, `${nada}: la pausa dura de ${PAUSA_MINIMA_S / 60} a ${PAUSA_MAXIMA_S / 60} minutos enteros.`);
    }
    duracion_s = leido.duracion_s;
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const pausa = reanudar ? await cliente.reanudar() : await cliente.pausar(duracion_s);
    try {
      if (reanudar) anotarFinPausa(estacion.id, "web");
      else anotarPausa(estacion.id, { origen: "web", duracion_s, restante_s: pausa.restante_s });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la pausa: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    if (reanudar) return respuesta(true, `«${estacion.nombre}» vuelve a regular.`);
    const queda = Math.ceil(pausa.restante_s / 60);
    return respuesta(
      true,
      pausa.restante_s > duracion_s
        ? `«${estacion.nombre}» ya estaba en una pausa más larga: le quedan unos ${queda} min. Para acortarla, pulsa «Reanudar».`
        : `«${estacion.nombre}» en pausa ${queda} min: atomizadores, ventilador y calentador apagados. Vuelve sola a regular.`,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      return respuesta(
        false,
        reanudar
          ? `No se ha podido reanudar: ${e.message}. La pausa termina sola cuando se le acabe el tiempo.`
          : `No se ha podido pausar: ${e.message}. La caja sigue regulando como estaba.`,
      );
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}
