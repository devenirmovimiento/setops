"use server";

// Acciones del panel de una estación: cambiar sus consignas (PUT /api/consignas), sus
// ajustes de instalación y la polaridad de sus salidas (PUT /api/ajustes), qué conmuta cada salida
// (PUT /api/composicion), recalibrar el CO₂ (POST /api/calibracion/co2), calibrar las sondas de
// humedad del suelo (PUT /api/calibracion/suelo) y las de pH y conductividad del agua
// (POST /api/calibracion/agua),
// pausarla para abrir la caja y reanudarla (POST y DELETE /api/pausa), ponerla fuera de
// servicio y reactivarla (PUT /api/servicio), renombrarla (PUT /api/nombre), probar sus salidas
// al cablear (POST /api/prueba), encender y apagar a mano las cuatro de siempre (PUT /api/manual), gestionar los perfiles de cultivo propios, actualizar su firmware (POST /api/ota) y
// guardar el token que la estación pide en las escrituras, y cambiar o quitar la contraseña de
// la caja (PUT /api/clave).
// La llamada a la estación sale del servidor.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirSesion } from "@/lib/sesion-servidor";
import { cacheAjustes } from "@/lib/ajustes-en-cache";
import { cachePlaca } from "@/lib/placa-en-cache";
import {
  alcanceDe,
  leerFormularioCompleto,
  mensajeErrorComposicion,
  montaCo2,
  textoDetalle,
} from "@/lib/composicion-formulario";
import { CAMPO_ACEPTA_CO2, MENSAJE_FALTA_ACEPTAR_CO2, textoCausaCo2 } from "@/lib/api-estacion/co2";
import { cambioDeModelo, combinarModelo, erroresRellenadoSinFlotador, modeloDeEstacion } from "@/lib/api-estacion/composicion";
import { esSondaAgua, leerCalibracionAgua, nombreSondaAgua, type CalibracionAgua } from "@/lib/api-estacion/agua";
import {
  SUELO_MAXIMA_MV,
  SUELO_MINIMA_MV,
  SUELO_SEPARACION_MINIMA_MV,
  esSondaSuelo,
} from "@/lib/api-estacion/suelo";
import { piezaCatalogo } from "@/lib/componentes/catalogo";
import { recalcularEquipo } from "@/lib/equipo";
import { ajustesDeFabricaComo, combinarYValidarAjustes, mismasSalidas } from "@/lib/api-estacion/ajustes";
import {
  CONSIGNAS_DE_FABRICA,
  LAZOS,
  cambioParaCaja,
  combinarYValidar,
  sinLazos,
  sinMaximos,
  sinMinimoCo2,
  sinVpd,
  tieneVpd,
  sinRafagas,
  tieneLazos,
  tieneMaximos,
  tieneRafagas,
} from "@/lib/api-estacion/consignas";
import { avisoNombreRepetido, validarNombre } from "@/lib/api-estacion/nombre";
import { PRUEBAS_DEL_PANEL, duracionTotal_s, segundosDeEncender, validarPrueba } from "@/lib/api-estacion/prueba";
import { esModoManual, fraseModo } from "@/lib/api-estacion/manual";
import { fraseLuces, validarLuces } from "@/lib/api-estacion/luces-a-mano";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { salidasDe } from "@/lib/api-estacion/salidas";
import {
  borrarPiezasDe,
  describirDiferencia,
  fotoDe,
  guardarPieza,
  leerPiezas,
  marcarProbado,
  registrarCambioWeb,
  type PiezaMontada,
} from "@/lib/composicion";
import {
  CAPACIDADES,
  IDS_ACTUADOR,
  co2Bloqueado,
  esIdFijo,
  enMinuscula,
  nombreSalida,
  nombreSondaSuelo,
  riegoBloqueado,
  type Ajustes,
  type ComposicionEstacion,
  type Consignas,
  type DetalleError,
  type FuncionesEstacion,
  type EstadoRellenado,
} from "@/lib/api-estacion/tipos";
import {
  calibracionIncierta,
  describirCambiosAjustes,
  mensajesDeDetallesAjustes,
  mensajeDeDetalleCalibracion,
  mensajeErrorCalibracion,
  mensajeErrorPolaridad,
  validarCalibracion,
  validarFormularioAjustes,
} from "@/lib/ajustes-formulario";
import {
  CAMPOS,
  diferencias,
  rutaNoRegular,
  RUTA_POR_VPD,
  leerPerfilDeFormulario,
  leerValores,
  mensajeDeDetalle,
  type ValoresFormulario,
} from "@/lib/consignas-formulario";
import { CLAVE_OTA_VALIDA } from "@/lib/api-estacion/ota";
import type { ErroresClave } from "@/lib/api-estacion/clave";
import { cambiarClaveDeLaCaja, quitarClaveDeLaCaja } from "@/lib/clave-caja";
import { enlaceCon } from "@/lib/vista";
import { enlaceRegistroErrores } from "@/lib/registro-errores";
import { rutaSeccion } from "@/lib/secciones-estacion";
import {
  avisoIncompatible,
  buscarEstacion,
  clienteDe,
  guardarToken,
  NombreWebInvalido,
  claveOtaDe,
  guardarClaveOta,
  ponerOtaAuto,
  otrasConNombre,
  ponerNombreWeb,
  pideToken,
  renombrarEstacion,
  tieneCapacidad,
} from "@/lib/estaciones";
import { aplicarConsignas, aplicarPocoAPoco, cambiarPausa } from "@/lib/acciones-caja";
import { aclimatacionDe, pararAclimatacion, revisarAclimataciones, saltarAlFinal, volverALaAclimatacion } from "@/lib/aclimatacion";
import { MENSAJE_PLAN_INVALIDO, leerPlan } from "@/lib/aclimatacion-pasos";
import { revisarCiclos, volverAlCiclo } from "@/lib/ciclo";
import { combinarFunciones } from "@/lib/api-estacion/funciones";
import { textoCausaBloqueo } from "@/lib/api-estacion/rellenado";
import { textoCausaRiego } from "@/lib/api-estacion/riego";
import { duracion } from "@/lib/duracion";
import {
  CAMPOS_HORA_RIEGO,
  GRUPOS_FUNCION,
  leerGrupoFunciones,
  mensajeDeDetalleFunciones,
  resumenBrillo,
  resumenLuces,
  resumenCo2,
  resumenFrio,
  resumenLuz,
  resumenRiego,
  resumenSecado,
  type GrupoFuncion,
  type ValoresLuzPropia,
  type ValoresFunciones,
} from "@/lib/funciones-formulario";
import {
  anotarCalibracionCo2,
  anotarCalibracionAgua,
  anotarCalibracionSuelo,
  textoPuntoAgua,
  anotarEvento,
  anotarCambioAjustes,
  anotarLuzAMano,
  anotarManual,
  anotarNombre,
  anotarPruebaSalida,
  anotarServicio,
} from "@/lib/eventos";
import { actualizarAlDisponible } from "@/lib/firmware-disponible";
import { TAMANO_MAXIMO_FIRMWARE, actualizarFirmware, comprobarClaveOta } from "@/lib/ota";
import { PerfilInvalido, buscarPerfil, guardarPerfil, textoHora, textoTramosDeMas } from "@/lib/perfiles";
import { borrarPerfilSinUso } from "@/lib/perfiles-usos";
import { ponerAviso } from "@/lib/aviso-servidor";
import { TIMEOUT_PETICION_MS, recolector } from "@/lib/recolector";

export interface ErrorCampo {
  /** Ruta de la API (`humedad.banda_pct`), grupo (`humedad`) o vacío si es general. */
  campo: string;
  mensaje: string;
}

export interface EstadoAccionConsignas {
  ok: boolean;
  mensaje: string;
  errores: ErrorCampo[];
  /** Consignas que quedan en uso tras un cambio aplicado. */
  consignas?: Consignas;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
}

function errores(detalles: DetalleError[]): ErrorCampo[] {
  return detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalle(d) }));
}

function fallo(mensaje: string, detalles: DetalleError[] = []): EstadoAccionConsignas {
  return { ok: false, mensaje, errores: errores(detalles), marca: Date.now() };
}

function valoresDe(datos: FormData, conLazos: boolean, conVpd: boolean): ValoresFormulario {
  const valores: ValoresFormulario = {};
  for (const c of CAMPOS) {
    // Un campo de la caja que el formulario no traía (la estación no lo tiene) no se lee.
    if ((c.deLaCaja || c.opcional) && !datos.has(c.ruta)) continue;
    valores[c.ruta] = String(datos.get(c.ruta) ?? "");
  }
  // Una casilla «no regular» sin marcar no llega. Si la caja no apaga lazos, solo cuenta la marcada
  // (la de un perfil): se rechaza con su motivo en lugar de regular lo que se pidió no regular.
  for (const ruta of LAZOS.map(rutaNoRegular)) {
    const marcada = datos.get(ruta) === "si";
    if (conLazos || marcada) valores[ruta] = marcada ? "si" : "";
  }
  // «Regular por VPD», igual: sin la casilla en el formulario (la caja no tiene ese modo) no se dice.
  if (conVpd) valores[RUTA_POR_VPD] = datos.get(RUTA_POR_VPD) === "si" ? "si" : "";
  return valores;
}

function revalidarPaneles() {
  revalidatePath("/estaciones/[id]", "page");
}

/**
 * Cambia las consignas de una estación. Manda solo los campos que la persona ha tocado
 * respecto a lo que vio al cargar el formulario (`original`), así no pisa un cambio
 * hecho entretanto en otro campo. Valida antes con las reglas de docs/api.md y la
 * estación vuelve a validar: si algo no vale, no cambia nada. `perfil_luz` es el perfil cargado
 * en el formulario, si lleva horario o brillo de luz o umbral de riego: se ponen con las consignas. Para
 * empezar a enriquecer con CO₂ hace falta `acepta_co2` (`AvisoSeguridadCo2`). Con `aclimatar_dias`
 * va poco a poco: el primer paso ya y los demás, uno cada `aclimatar_cada_h` horas.
 */
export async function cambiarConsignas(
  _previo: EstadoAccionConsignas | null,
  datos: FormData,
): Promise<EstadoAccionConsignas> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return fallo("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`No se ha cambiado nada: ${incompatible}.`);

  let original: Consignas;
  try {
    const crudo: unknown = JSON.parse(String(datos.get("original") ?? ""));
    // Lo que vio la persona, con o sin ráfagas, lazos que se apagan, máximos y CO₂ mínimo según el firmware de la estación.
    const deVpd = tieneVpd(crudo) ? CONSIGNAS_DE_FABRICA : sinVpd(CONSIGNAS_DE_FABRICA);
    const deCo2 = (crudo as Partial<Consignas> | null)?.co2?.minimo_ppm !== undefined ? deVpd : sinMinimoCo2(deVpd);
    const deMaximos = tieneMaximos(crudo) ? deCo2 : sinMaximos(CONSIGNAS_DE_FABRICA);
    const deLazos = tieneLazos(crudo) ? deMaximos : sinLazos(CONSIGNAS_DE_FABRICA);
    const fabrica = tieneRafagas(crudo) ? deLazos : sinRafagas(deLazos);
    const r = combinarYValidar(fabrica, crudo);
    if (!r.ok) throw new Error("original no válido");
    original = r.consignas;
  } catch {
    return fallo("El formulario está incompleto; recarga la página.");
  }

  const leido = leerValores(valoresDe(datos, tieneLazos(original), tieneVpd(original)));
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; no se ha cambiado nada.", leido.errores);
  const cambio = diferencias(original, cambioParaCaja(original, leido.cambio));
  const conLuz = String(datos.get("perfil_luz") ?? "");
  const perfil = conLuz ? buscarPerfil(conLuz) : null;
  if (conLuz && !perfil) return fallo("El perfil cargado ya no existe: recarga la página.");
  if (Object.keys(cambio).length === 0 && !perfil?.luz && perfil?.luz_brillo_pct == null && !perfil?.luces && perfil?.riego_umbral_pct == null) {
    return { ok: true, mensaje: "No has cambiado ningún valor.", errores: [], marca: Date.now() };
  }

  const plan = leerPlan(String(datos.get("aclimatar_dias") ?? "").trim(), String(datos.get("aclimatar_cada_h") ?? "").trim());
  if (plan === undefined) return fallo(MENSAJE_PLAN_INVALIDO);

  const opciones = { aceptaCo2: datos.get(CAMPO_ACEPTA_CO2) === "si" };
  const r = plan ? await aplicarPocoAPoco(estacion, cambio, plan, perfil, opciones) : await aplicarConsignas(estacion, cambio, perfil, opciones);
  if (!r.ok) return fallo(r.mensaje, r.detalles);
  revalidarPaneles();
  return { ok: true, mensaje: r.mensaje, errores: [], consignas: r.consignas, marca: Date.now() };
}

/** Guarda como perfil propio la humedad, el CO₂, la temperatura y la renovación del formulario. */
export async function guardarPerfilPropio(
  _previo: EstadoAccionConsignas | null,
  datos: FormData,
): Promise<EstadoAccionConsignas> {
  await exigirSesion();
  const nombre = String(datos.get("nombre_perfil") ?? "");
  // Las consignas del formulario de arriba y la variante de noche (`noche.` y las dos horas).
  const leido = leerPerfilDeFormulario(datos);
  if (leido.errores.length > 0) return fallo("Revisa los campos marcados; el perfil no se ha guardado.", leido.errores);
  try {
    const { perfil, nuevo } = guardarPerfil(nombre, leido.consignas, undefined, leido.noche, leido.luz, leido.riego_umbral_pct, leido.agua, leido.luces, leido.luz_brillo_pct);
    revalidarPaneles();
    const conNoche = perfil.noche?.activa
      ? ` Con ciclo día y noche: de día desde las ${textoHora(perfil.noche.dia_desde_min)} y de noche desde las ${textoHora(perfil.noche.noche_desde_min)}${textoTramosDeMas(perfil.noche)}.`
      : "";
    return {
      ok: true,
      mensaje: (nuevo ? `Perfil «${perfil.nombre}» guardado.` : `Perfil «${perfil.nombre}» actualizado.`) + conNoche,
      errores: [],
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof PerfilInvalido) return fallo(e.message, e.detalles);
    console.error(e);
    return fallo("No se ha podido guardar el perfil.");
  }
}

/**
 * «Volver al ciclo ya»: deja que el ciclo día y noche (src/lib/ciclo.ts) vuelva a poner las
 * consignas del tramo en vigor sin esperar al siguiente cambio de tramo, y lo hace ya.
 */
export async function volverAlCicloAhora(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  if (!Number.isInteger(id)) return;
  const ahora = Math.floor(Date.now() / 1000);
  if (volverAlCiclo(id, ahora)) {
    anotarEvento(id, {
      tipo: "ciclo_vuelta",
      gravedad: "info",
      mensaje: "Se vuelve al ciclo día y noche desde la web: la caja recibe ya las consignas del tramo en vigor.",
    });
    await revisarCiclos({
      ahora,
      estacionId: id,
      timeoutMs: TIMEOUT_PETICION_MS,
      alAplicar: (estacionId, consignas) => recolector().anotarConsignas(estacionId, consignas),
    });
  }
  revalidarPaneles();
  revalidatePath("/cultivos/[id]", "page");
}

/** Lo que hace una vuelta de la aclimatación de una sola caja, con el recolector al tanto. */
async function revisarAclimatacionDe(id: number, ahora: number): Promise<void> {
  await revisarAclimataciones({
    ahora,
    estacionId: id,
    timeoutMs: TIMEOUT_PETICION_MS,
    alAplicar: (estacionId, consignas) => recolector().anotarConsignas(estacionId, consignas),
    alPonerLuz: (estacionId, funciones) => recolector().anotarFunciones(estacionId, funciones),
  });
}

/**
 * «Saltar al final» de una aclimatación (src/lib/aclimatacion.ts): pone ya el perfil entero. Si
 * la caja no responde, está en pausa o fuera de servicio, se pone en cuanto vuelva.
 */
export async function saltarAclimatacion(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  if (!Number.isInteger(id)) return;
  const ahora = Math.floor(Date.now() / 1000);
  const suelta = aclimatacionDe(id)?.cultivo_id === null;
  if (saltarAlFinal(id, ahora)) {
    await revisarAclimatacionDe(id, ahora);
    await ponerAviso(
      aclimatacionDe(id)
        ? { texto: `Pedido: ${suelta ? "las consignas del final se ponen" : "el perfil entero se pone"} en cuanto la caja responda y no esté en pausa ni fuera de servicio.` }
        : { texto: `Aclimatación saltada al final: la caja ya tiene ${suelta ? "las consignas elegidas" : "el perfil entero"}.` },
    );
  }
  revalidarPaneles();
  revalidatePath("/cultivos/[id]", "page");
}

/** «Parar aquí»: la aclimatación se acaba y la caja se queda con las consignas que tiene. */
export async function pararAclimatacionAhora(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  if (!Number.isInteger(id)) return;
  const parada = pararAclimatacion(id, Math.floor(Date.now() / 1000));
  if (parada) {
    const seguir = parada.cultivo_id === null ? "vuelve a pedirla en «Cambiar consignas»" : `programa de nuevo el perfil «${parada.perfil_nombre}» en el cultivo`;
    await ponerAviso({ texto: `Aclimatación parada: la caja se queda con las consignas que tiene. Para seguir, ${seguir}.` });
  }
  revalidarPaneles();
  revalidatePath("/cultivos/[id]", "page");
}

/** «Volver a la aclimatación ya»: vuelve a poner las consignas del paso en vigor tras un cambio a mano. */
export async function volverALaAclimatacionAhora(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  if (!Number.isInteger(id)) return;
  const ahora = Math.floor(Date.now() / 1000);
  if (volverALaAclimatacion(id, ahora)) {
    anotarEvento(id, {
      tipo: "aclimatacion_vuelta",
      gravedad: "info",
      mensaje: "Se vuelve a la aclimatación desde la web: la caja recibe ya las consignas del paso en vigor.",
    });
    await revisarAclimatacionDe(id, ahora);
  }
  revalidarPaneles();
  revalidatePath("/cultivos/[id]", "page");
}

/** Borra un perfil propio, salvo si lo usa una receta o un cultivo en curso (lo dice el aviso). */
export async function borrarPerfilPropio(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("perfil_id"));
  if (Number.isInteger(id)) {
    try {
      const nombre = borrarPerfilSinUso(id);
      await ponerAviso({ texto: `Perfil «${nombre}» borrado.` });
    } catch (e) {
      if (!(e instanceof PerfilInvalido)) throw e;
      await ponerAviso({ texto: e.message, error: true });
    }
  }
  revalidarPaneles();
  revalidatePath("/perfiles");
}

export interface EstadoAccionAjustes {
  ok: boolean;
  mensaje: string;
  errores: ErrorCampo[];
  /** Ajustes que quedan en uso tras un cambio aplicado. */
  ajustes?: Ajustes;
  marca: number;
}

function falloAjustes(mensaje: string, detalles: DetalleError[] = []): EstadoAccionAjustes {
  return {
    ok: false,
    mensaje,
    errores: mensajesDeDetallesAjustes(detalles),
    marca: Date.now(),
  };
}

/**
 * Cambia los ajustes de la instalación (calentador, altitud, autocalibración del CO₂, sensor
 * de nivel del depósito, sonda del sustrato, potencia del ventilador, autoajuste de la ráfaga y,
 * con la capacidad `rafagas_caja`, la ráfaga y el reposo de la niebla).
 * Misma mecánica que las consignas: solo manda lo que la persona ha tocado respecto a lo
 * que vio (`original`), valida antes con las reglas de docs/api.md y la estación vuelve a
 * validar todo o nada.
 */
export async function cambiarAjustes(
  _previo: EstadoAccionAjustes | null,
  datos: FormData,
): Promise<EstadoAccionAjustes> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return falloAjustes("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return falloAjustes(`No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.ajustes)) {
    return falloAjustes("El firmware de esta estación no admite cambiar los ajustes por la API: actualízalo.");
  }

  let original: Ajustes;
  try {
    // Lo que vio la persona: con `deposito_sensor`, `sonda_sustrato`, `ventilador_potencia_pct`,
    // `atomizadores_autoajuste`, la ráfaga y el reposo y `correccion_sustrato_c` solo si el
    // firmware los trae.
    const visto: unknown = JSON.parse(String(datos.get("original") ?? ""));
    const r = combinarYValidarAjustes(ajustesDeFabricaComo(visto), visto);
    if (!r.ok) throw new Error("original no válido");
    original = r.ajustes;
  } catch {
    return falloAjustes("El formulario está incompleto; recarga la página.");
  }

  const leido = validarFormularioAjustes(original, {
    calentador_instalado: datos.get("calentador_instalado") !== null,
    altitud_m: String(datos.get("altitud_m") ?? ""),
    co2_autocalibracion: datos.get("co2_autocalibracion") !== null,
    deposito_sensor: datos.get("deposito_sensor") !== null,
    sonda_sustrato: datos.get("sonda_sustrato") !== null,
    atomizadores_autoajuste: datos.get("atomizadores_autoajuste") !== null,
    ...(datos.get("ventilador_potencia_pct") !== null
      ? { ventilador_potencia_pct: String(datos.get("ventilador_potencia_pct")) }
      : {}),
    // Solo llega con la sonda marcada y un firmware con `correccion_sustrato`.
    ...(datos.get("sonda_sustrato_en") !== null ? { sonda_sustrato_en: String(datos.get("sonda_sustrato_en")) } : {}),
    ...(datos.get("correccion_sustrato_c") !== null
      ? { correccion_sustrato_c: String(datos.get("correccion_sustrato_c")) }
      : {}),
    // Solo llegan con un firmware con `rafagas_caja` (en uno anterior van en las consignas).
    ...(datos.get("atomizadores_rafaga_s") !== null
      ? { atomizadores_rafaga_s: String(datos.get("atomizadores_rafaga_s")) }
      : {}),
    ...(datos.get("atomizadores_reposo_s") !== null
      ? { atomizadores_reposo_s: String(datos.get("atomizadores_reposo_s")) }
      : {}),
  });
  if (!leido.ok) return falloAjustes("Revisa los campos marcados; no se ha cambiado nada.", leido.detalles);
  if (Object.keys(leido.cambio).length === 0) {
    return { ok: true, mensaje: "No has cambiado ningún ajuste.", errores: [], marca: Date.now() };
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const actuales = await cliente.ajustes();
    const previa = combinarYValidarAjustes(actuales, leido.cambio);
    if (!previa.ok) return falloAjustes("Hay ajustes que no valen; no se ha cambiado nada.", previa.detalles);
    const nuevos = await cliente.cambiarAjustes(leido.cambio);
    // El panel los guarda un minuto: el siguiente render los vuelve a pedir ya.
    cacheAjustes().olvidar(estacion.id);
    try {
      anotarCambioAjustes(estacion.id, actuales, nuevos);
    } catch (e) {
      // El cambio ya está aplicado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de ajustes: ${(e as Error).message}`);
    }
    revalidarPaneles();
    const resumen = describirCambiosAjustes(actuales, nuevos);
    return {
      ok: true,
      mensaje:
        resumen.length > 0
          ? `Ajustes guardados en «${estacion.nombre}»: ${resumen.join(", ")}.`
          : `«${estacion.nombre}» ya tenía esos ajustes.`,
      errores: [],
      ajustes: nuevos,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "ajuste_invalido") {
        return falloAjustes(`La estación ha rechazado el cambio: ${e.message}`, e.detalles);
      }
      return falloAjustes(`No se han podido cambiar los ajustes: ${e.message}. La estación sigue con los que tenía.`);
    }
    console.error(e);
    return falloAjustes("No se han podido cambiar los ajustes por un error de la web.");
  }
}

export interface EstadoAccionPolaridad {
  ok: boolean;
  mensaje: string;
  /** Ajustes que quedan guardados en la estación tras un cambio aplicado. */
  ajustes?: Ajustes;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Cambia qué salidas se activan a nivel bajo (`salidas_activas_bajo` en `PUT /api/ajustes`).
 * Va aparte de los demás ajustes: una polaridad que no coincide con lo montado deja una
 * carga encendida cuando el control la quiere apagada, así que pide la casilla de
 * confirmación y la contraseña de actualización, que llega en el formulario y solo se usa
 * para esta petición (no se guarda ni se anota). La estación se reinicia para aplicarla.
 */
export async function cambiarPolaridad(
  _previo: EstadoAccionPolaridad | null,
  datos: FormData,
): Promise<EstadoAccionPolaridad> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string, ajustes?: Ajustes): EstadoAccionPolaridad => ({
    ok,
    mensaje,
    ...(ajustes ? { ajustes } : {}),
    marca: Date.now(),
  });
  const nada = "No se ha cambiado nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.polaridad)) {
    return respuesta(
      false,
      "El firmware de esta estación fija la polaridad de las salidas al compilar: actualízalo para cambiarla desde aquí.",
    );
  }

  const salidas = IDS_ACTUADOR.filter((salida) => datos.get(`bajo_${salida}`) !== null);
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const actuales = await cliente.ajustes();
    if (actuales.salidas_activas_bajo === undefined) {
      return respuesta(false, `${nada}: la estación no dice qué polaridad tiene guardada.`);
    }
    if (mismasSalidas(actuales.salidas_activas_bajo, salidas)) {
      return respuesta(true, `«${estacion.nombre}» ya tenía esa polaridad.`, actuales);
    }
    if (datos.get("confirmar") === null) {
      return respuesta(
        false,
        `${nada}: marca la casilla para confirmar que has comprobado cómo se activa cada módulo y que las cargas van al borne NO.`,
      );
    }
    const clave = datos.get("clave");
    if (typeof clave !== "string" || clave === "") {
      return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);
    }
    const nuevos = await cliente.cambiarPolaridad(salidas, clave);
    cacheAjustes().olvidar(estacion.id);
    try {
      anotarCambioAjustes(estacion.id, actuales, nuevos);
    } catch (e) {
      // El cambio ya está guardado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido anotar el cambio de polaridad: ${(e as Error).message}`);
    }
    revalidarPaneles();
    return respuesta(
      true,
      `Polaridad guardada en «${estacion.nombre}»: ${describirCambiosAjustes(actuales, nuevos).join(", ")}. ` +
        "La estación se reinicia para aplicarla y tarda unos segundos en volver a responder. Comprueba cada " +
        "salida con la prueba de salidas antes de dejar conectado lo que calienta o moja.",
      nuevos,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      return respuesta(false, mensajeErrorPolaridad(e.codigo, e.message.replace(/\.$/, "")));
    }
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al cambiar la polaridad de ${estacion.nombre}: ${(e as Error).message}`);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

export interface EstadoAccionComposicion {
  ok: boolean;
  mensaje: string;
  /** La composición que queda guardada en la estación tras un cambio aplicado (o la que ya tenía). */
  composicion?: ComposicionEstacion;
  /** Las piezas que la web guarda de la estación tras el cambio. */
  piezas?: PiezaMontada[];
  /** Se ha guardado algo y la estación se está reiniciando: es cuando se ofrece probar las salidas. */
  reinicio?: boolean;
  /** Las salidas que han cambiado y siguen ahí: a cada una se le ofrece su prueba. */
  cambiadas?: string[];
  /** Los errores de la validación espejo, por campo de la API. */
  detalles?: DetalleError[];
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Cambia la composición de la estación (`PUT /api/composicion`) y lo que la web sabe de sus
 * piezas: qué conmuta cada salida y su polaridad y, con las capacidades `composicion_pines` y
 * `salidas_extra`, sus pines, las salidas añadidas y los pines de los sensores; con
 * `piezas_ausentes`, si la caja lleva cada salida de siempre y el SCD40; y la pieza del
 * catálogo y el modelo de cada carga. Lo de la placa se comprueba antes con la validación
 * espejo y, como la polaridad, lo mal declarado deja una carga encendida cuando el control la
 * quiere apagada o manda el PWM a un relé: pide la casilla de confirmación y la contraseña de
 * actualización, que llega en el formulario y solo se usa para esta petición (no se guarda ni
 * se anota). Manda solo lo que cambia. La estación se reinicia para aplicarlo. Las piezas solas
 * no tocan la placa y no piden nada. Montar una válvula de CO₂ exige además aceptar su aviso de
 * seguridad (`acepta_co2`, `AvisoSeguridadCo2`). Cada elemento que cambia queda en el historial de la
 * composición, con un evento en la estación.
 */
export async function cambiarComposicion(
  _previo: EstadoAccionComposicion | null,
  datos: FormData,
): Promise<EstadoAccionComposicion> {
  await exigirSesion();
  const respuesta = (
    ok: boolean,
    mensaje: string,
    extra: Omit<EstadoAccionComposicion, "ok" | "mensaje" | "marca"> = {},
  ): EstadoAccionComposicion => ({ ok, mensaje, ...extra, marca: Date.now() });
  const nada = "No se ha cambiado nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.composicion)) {
    return respuesta(
      false,
      "El firmware de esta estación no sabe qué conmuta cada salida: actualízalo (0.21.0 o posterior) para declararlo desde aquí.",
    );
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const leida = await cliente.composicion();
    const actual = modeloDeEstacion(leida);
    const pedido = leerFormularioCompleto(datos, actual);
    if (!pedido) return respuesta(false, `${nada}: falta decir qué conmuta alguna salida.`);
    const cambio = cambioDeModelo(actual, pedido.modelo);
    // Una bomba de rellenado que se monta exige el flotador: se mira el ajuste antes de mandarla.
    const montaBomba = cambio !== null && erroresRellenadoSinFlotador(actual, pedido.modelo).length > 0;
    const depositoSensor = montaBomba ? (await cliente.ajustes()).deposito_sensor === true : undefined;
    const alcance = alcanceDe(estacion.capacidades, leida, depositoSensor);
    // Validación espejo: lo que la estación rechazaría no se le manda.
    if (cambio) {
      const r = combinarModelo(actual, cambio, alcance);
      if (!r.ok) {
        return respuesta(false, `${nada}: ${r.detalles.map(textoDetalle).join(" · ")}.`, { detalles: r.detalles });
      }
    }
    for (const p of pedido.piezas) {
      if (p.pieza !== null && !piezaCatalogo(p.pieza)) return respuesta(false, `${nada}: «${p.pieza}» no es una pieza del catálogo.`);
    }
    const piezasAntes = leerPiezas(estacion.id);
    const fotoAntes = fotoDe(actual, piezasAntes);
    const deAntes = new Map(piezasAntes.map((p) => [`${p.elemento}|${p.rol}`, p]));
    const piezasCambian = pedido.piezas.some((p) => {
      const a = deAntes.get(`${p.elemento}|${p.rol}`);
      return (a?.pieza ?? null) !== p.pieza || (p.modelo !== undefined && (a?.modelo ?? "") !== (p.modelo ?? "").trim());
    });
    if (!cambio && !piezasCambian) {
      return respuesta(true, `«${estacion.nombre}» ya tenía eso declarado.`, { composicion: leida, piezas: piezasAntes });
    }

    let nueva = leida;
    if (cambio) {
      if (datos.get("confirmar") === null) {
        return respuesta(
          false,
          `${nada}: marca la casilla para confirmar que has comprobado lo montado en cada salida y que las cargas con relé van al borne NO.`,
        );
      }
      if (montaCo2(actual, pedido.modelo) && datos.get(CAMPO_ACEPTA_CO2) !== "si") return respuesta(false, MENSAJE_FALTA_ACEPTAR_CO2);
      const clave = datos.get("clave");
      if (typeof clave !== "string" || clave === "") {
        return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);
      }
      nueva = await cliente.cambiarComposicion(cambio, clave);
      cacheAjustes().olvidar(estacion.id);
      cachePlaca().olvidar(estacion.id);
    }

    // Lo que la web sabe: las piezas de lo que queda y nada de lo que se ha quitado.
    const modeloNuevo = modeloDeEstacion(nueva);
    const quedan = new Set(modeloNuevo.salidas.map((s) => s.id));
    let difs: ReturnType<typeof registrarCambioWeb> = [];
    try {
      for (const s of actual.salidas) if (!quedan.has(s.id)) borrarPiezasDe(estacion.id, s.id);
      for (const p of pedido.piezas) {
        if (!quedan.has(p.elemento)) continue;
        const a = deAntes.get(`${p.elemento}|${p.rol}`);
        guardarPieza(estacion.id, {
          elemento: p.elemento,
          rol: p.rol,
          pieza: p.pieza,
          modelo: p.modelo === undefined ? (a?.modelo ?? null) : p.modelo,
          notas: a?.notas ?? null,
        });
      }
      difs = registrarCambioWeb(estacion.id, fotoAntes, fotoDe(modeloNuevo, leerPiezas(estacion.id)));
      // El equipo de la caja en el inventario (src/lib/equipo.ts): lo montado cambia con las piezas.
      recalcularEquipo(estacion.id);
    } catch (e) {
      // El cambio ya está guardado en la estación: no se informa como fallo.
      console.error(`[setops] No se ha podido apuntar el cambio de composición: ${(e as Error).message}`);
    }
    revalidarPaneles();
    const frases = difs.map(describirDiferencia);
    // Solo se ofrece probar lo que la caja lleva: una salida sin instalar responde `no_instalado`.
    const montadas = new Set(modeloNuevo.salidas.filter((s) => s.instalada).map((s) => s.id));
    const cambiadas = difs.filter((d) => d.despues !== null && montadas.has(d.elemento)).map((d) => d.elemento);
    return respuesta(
      true,
      `Guardado en «${estacion.nombre}»${frases.length ? `: ${frases.join("; ")}` : ""}.` +
        (cambio
          ? " La estación se reinicia para aplicarlo y tarda unos segundos en volver a responder. Comprueba cada " +
            "salida con la prueba de salidas antes de dejar conectado lo que calienta o moja."
          : ""),
      {
        composicion: nueva,
        piezas: leerPiezas(estacion.id),
        ...(cambio ? { reinicio: nueva.reinicio === true } : {}),
        cambiadas,
      },
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      const detalles = e.detalles.map(textoDetalle).join(", ");
      return respuesta(false, mensajeErrorComposicion(e.codigo, (detalles || e.message).replace(/\.$/, "")));
    }
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al cambiar la composición de ${estacion.nombre}: ${(e as Error).message}`);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

export interface EstadoAccionCalibracion {
  ok: boolean;
  mensaje: string;
  errores: ErrorCampo[];
  /** Código del error de la estación (`no_preparado`…), si lo hubo. */
  codigo?: string;
  correccion_ppm?: number;
  marca: number;
}

function falloCalibracion(mensaje: string, detalles: DetalleError[] = [], codigo?: string): EstadoAccionCalibracion {
  return {
    ok: false,
    mensaje,
    errores: detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalleCalibracion(d) })),
    codigo,
    marca: Date.now(),
  };
}

/** La estación tarda cerca de un segundo en calibrar; se le da margen de sobra. */
const TIMEOUT_CALIBRACION_MS = 8_000;

/**
 * Recalibración forzada del SCD40 con una concentración conocida. No se envía sin la
 * casilla de confirmación marcada ni con una referencia fuera de 400–2000 ppm.
 */
export async function calibrarCo2(
  _previo: EstadoAccionCalibracion | null,
  datos: FormData,
): Promise<EstadoAccionCalibracion> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return falloCalibracion("Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return falloCalibracion(`No se ha calibrado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.calibracion_co2)) {
    return falloCalibracion("El firmware de esta estación no admite calibrar el CO₂ por la API: actualízalo.");
  }

  const leido = validarCalibracion(String(datos.get("referencia_ppm") ?? ""), datos.get("confirmar") !== null);
  if (!leido.ok) return falloCalibracion("No se ha calibrado nada.", leido.detalles);

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_CALIBRACION_MS });
  try {
    const hecha = await cliente.calibrarCo2(leido.referencia_ppm);
    try {
      anotarCalibracionCo2(estacion.id, { hecha });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la calibración del CO₂: ${(e as Error).message}`);
    }
    revalidarPaneles();
    const c = hecha.correccion_ppm;
    const explicacion =
      c === 0
        ? "el sensor ya medía bien y no ha hecho falta corregir nada"
        : `el sensor medía ${Math.abs(c).toLocaleString("es-ES")} ppm de ${c < 0 ? "más" : "menos"} y ya está corregido`;
    return {
      ok: true,
      mensaje:
        `Sensor de CO₂ de «${estacion.nombre}» calibrado a ${hecha.referencia_ppm} ppm: ${explicacion}. ` +
        "Vuelve a dar lecturas de CO₂ en unos segundos; ya puedes cerrar la caja.",
      errores: [],
      correccion_ppm: c,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (calibracionIncierta(e.codigo)) {
        try {
          anotarCalibracionCo2(estacion.id, { referencia_ppm: leido.referencia_ppm, incierta: e.codigo });
        } catch (err) {
          console.error(`[setops] No se ha podido anotar la calibración del CO₂: ${(err as Error).message}`);
        }
      }
      return falloCalibracion(
        mensajeErrorCalibracion(e.codigo, e.message),
        e.codigo === "calibracion_invalida" ? e.detalles : [],
        e.codigo,
      );
    }
    console.error(e);
    return falloCalibracion("No se ha podido calibrar por un error de la web.");
  }
}

export interface EstadoAccionSuelo {
  ok: boolean;
  mensaje: string;
  /** Lo medido hasta ahora: el siguiente paso sale de aquí. */
  seco_mv: number | null;
  mojado_mv: number | null;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Un paso del asistente de una sonda de humedad del suelo, según el botón (`paso`): `seco` y
 * `mojado` leen la sonda en ese momento, `guardar` manda los dos puntos a la placa y `empezar`
 * los olvida. La contraseña de actualización, como en la prueba de salidas: la escrita o la que
 * la web tiene guardada; nunca se anota.
 */
export async function calibrarSondaSuelo(_previo: EstadoAccionSuelo | null, datos: FormData): Promise<EstadoAccionSuelo> {
  await exigirSesion();
  const punto = (nombre: string) => {
    const v = datos.get(nombre);
    return typeof v === "string" && /^\d{3,4}$/.test(v) ? Number(v) : null;
  };
  let seco_mv = punto("seco_mv");
  let mojado_mv = punto("mojado_mv");
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionSuelo => ({ ok, mensaje, seco_mv, mojado_mv, marca: Date.now() });
  const nada = "No se ha calibrado nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  const sonda = String(datos.get("sonda") ?? "");
  if (!esSondaSuelo(sonda) || !tieneCapacidad(estacion, CAPACIDADES.suelo)) {
    return respuesta(false, `${nada}: esta estación no tiene esa sonda de humedad del suelo.`);
  }
  const paso = String(datos.get("paso") ?? "");
  if (paso === "empezar") {
    seco_mv = mojado_mv = null;
    return respuesta(true, "");
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    if (paso === "seco" || paso === "mojado") {
      const lectura = (await cliente.estado()).sensores[sonda]?.lectura_mv ?? null;
      if (lectura === null) return respuesta(false, "La estación aún no ha leído la sonda: espera unos segundos y vuelve a medir.");
      if (lectura < SUELO_MINIMA_MV || lectura > SUELO_MAXIMA_MV) {
        return respuesta(false, `La sonda da ${lectura} mV, que no es una lectura posible: revisa su cable y su alimentación a 3,3 V.`);
      }
      if (paso === "seco") {
        seco_mv = lectura;
        mojado_mv = null;
        return respuesta(true, `Al aire da ${lectura} mV.`);
      }
      if (seco_mv === null) return respuesta(false, `${nada}: mide antes con la sonda al aire.`);
      if (seco_mv - lectura < SUELO_SEPARACION_MINIMA_MV) {
        return respuesta(
          false,
          `La sonda da ${lectura} mV, casi lo mismo que al aire (${seco_mv} mV): comprueba que está en el agua hasta la línea, espera 10 segundos y vuelve a medir. Si no cambia, empieza de nuevo.`,
        );
      }
      mojado_mv = lectura;
      return respuesta(true, `En agua da ${lectura} mV.`);
    }

    if (paso !== "guardar" || seco_mv === null || mojado_mv === null) return respuesta(false, `${nada}: faltan los dos puntos medidos.`);
    const escrita = String(datos.get("clave") ?? "");
    const clave = escrita || claveOtaDe(estacion.id);
    if (!clave) return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);
    const puntos = { seco_mv, mojado_mv };
    await cliente.calibrarSuelo({ [sonda]: puntos }, clave);
    if (escrita && datos.get("recordar") === "si") guardarClaveOta(estacion.id, escrita);
    try {
      anotarCalibracionSuelo(estacion.id, sonda, puntos);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la calibración del suelo: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    seco_mv = mojado_mv = null;
    return respuesta(
      true,
      `${nombreSondaSuelo(sonda)} de «${estacion.nombre}» calibrada: ${puntos.seco_mv} mV al aire y ${puntos.mojado_mv} mV en agua. Ya puedes clavarla en la tierra.`,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      const motivos = e.detalles.map((d) => d.motivo).join(", ");
      return respuesta(false, `${nada}: ${(motivos || e.message).replace(/\.$/, "")}.`);
    }
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al calibrar el suelo de ${estacion.nombre}: ${(e as Error).message}`);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

export interface EstadoAccionAgua {
  ok: boolean;
  mensaje: string;
  /** Cuántos pasos del asistente van hechos. */
  hechos: number;
  /** Cambia en cada respuesta. */
  marca: number;
}

/** Cada cuánto se le pregunta a la placa si ya ha calibrado, y cuántas veces: tarda unos 3 s. */
const ESPERA_CALIBRACION_AGUA_MS = 1_000;
const INTENTOS_CALIBRACION_AGUA = 12;

/**
 * Un paso del asistente de una sonda del agua, según el botón (`punto`): pone ese punto en la
 * sonda, `borrar` los olvida todos y `empezar` vuelve al primer paso sin tocar nada. La placa
 * contesta enseguida y calibra después: aquí se espera a que diga cómo ha ido. La contraseña de
 * actualización, como en la del suelo; nunca se anota.
 */
export async function calibrarSondaAgua(_previo: EstadoAccionAgua | null, datos: FormData): Promise<EstadoAccionAgua> {
  await exigirSesion();
  const pasos = Number(datos.get("hechos"));
  let hechos = Number.isInteger(pasos) && pasos >= 0 && pasos <= 3 ? pasos : 0;
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionAgua => ({ ok, mensaje, hechos, marca: Date.now() });
  const nada = "No se ha calibrado nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  const sonda = String(datos.get("sonda") ?? "");
  if (!esSondaAgua(sonda) || !tieneCapacidad(estacion, CAPACIDADES.ph_ec)) {
    return respuesta(false, `${nada}: esta estación no tiene esa sonda del agua.`);
  }
  const punto = String(datos.get("punto") ?? "");
  if (punto === "empezar") {
    hechos = 0;
    return respuesta(true, "");
  }
  const valor = String(datos.get("valor") ?? "").trim();
  const leido = leerCalibracionAgua({ sonda, punto, ...(punto === "patron" ? { valor: valor === "" ? undefined : Number(valor) } : {}) });
  if (!leido.ok) return respuesta(false, `${nada}: el valor de la solución ${leido.detalles.map((d) => d.motivo).join(", ")}.`);
  const escrita = String(datos.get("clave") ?? "");
  const clave = escrita || claveOtaDe(estacion.id);
  if (!clave) return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);

  const { peticion } = leido;
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    let sigue: CalibracionAgua | null = (await cliente.calibrarAgua(peticion, clave))[sonda];
    if (escrita && datos.get("recordar") === "si") guardarClaveOta(estacion.id, escrita);
    for (let i = 0; sigue?.en_curso && i < INTENTOS_CALIBRACION_AGUA; i++) {
      await new Promise((r) => setTimeout(r, ESPERA_CALIBRACION_AGUA_MS));
      // Una pregunta perdida no es un fallo de la calibración: se vuelve a preguntar.
      sigue = await cliente.calibracionesAgua().then((c) => c[sonda], () => sigue);
    }
    const resultado = sigue?.en_curso ? null : (sigue?.ultima?.resultado ?? null);
    if (resultado === "rechazada") {
      return respuesta(false, "La sonda no ha admitido ese punto: comprueba la solución, espera a que la lectura no cambie y repítelo.");
    }
    if (resultado !== "hecha") {
      return respuesta(false, "La sonda no ha contestado a la calibración: mira arriba cuántos puntos tiene antes de repetirla.");
    }
    try {
      anotarCalibracionAgua(estacion.id, peticion);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la calibración de la sonda del agua: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    if (peticion.punto === "borrar") {
      hechos = 0;
      return respuesta(true, `${nombreSondaAgua(sonda)} de «${estacion.nombre}» sin calibrar: se ha borrado su calibración.`);
    }
    hechos += 1;
    return respuesta(true, `${nombreSondaAgua(sonda)} calibrada ${textoPuntoAgua(peticion)}.`);
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      const motivos = e.detalles.map((d) => d.motivo).join(", ");
      return respuesta(false, `${nada}: ${(motivos || e.message).replace(/\.$/, "")}.`);
    }
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al calibrar el agua de ${estacion.nombre}: ${(e as Error).message}`);
    return respuesta(false, "No se ha podido calibrar por un error de la web.");
  }
}

export interface EstadoAccionPausa {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Pausa de mantenimiento: con `minutos` la empieza o la alarga (`POST /api/pausa`) y con
 * `reanudar` la termina (`DELETE /api/pausa`). Anota el evento y sondea la estación para
 * que el panel enseñe ya los actuadores apagados (o de vuelta).
 */
export async function pausarCaja(_previo: EstadoAccionPausa | null, datos: FormData): Promise<EstadoAccionPausa> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionPausa => ({ ok, mensaje, marca: Date.now() });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const r = await cambiarPausa(estacion, datos.get("reanudar") !== null ? "reanudar" : { minutos: Number(datos.get("minutos")) });
  if (r.ok) revalidarPaneles();
  return respuesta(r.ok, r.mensaje);
}

export interface EstadoAccionServicio {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Pone la caja fuera de servicio (`fuera=1`) o la reactiva (`fuera=0`) con `PUT
 * /api/servicio`. Anota el evento y sondea la estación para que el panel y la portada
 * enseñen ya el estado nuevo.
 */
export async function cambiarServicio(
  _previo: EstadoAccionServicio | null,
  datos: FormData,
): Promise<EstadoAccionServicio> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionServicio => ({ ok, mensaje, marca: Date.now() });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const pedido = datos.get("fuera");
  if (pedido !== "1" && pedido !== "0") return respuesta(false, "No se ha cambiado nada: la petición no vale.");
  const fuera = pedido === "1";
  const sigue = fuera ? "La caja sigue regulando como estaba" : "La caja sigue fuera de servicio";
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.fuera_de_servicio)) {
    return respuesta(false, "El firmware de esta estación no admite ponerla fuera de servicio: actualízalo.");
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const servicio = await cliente.cambiarServicio(fuera);
    try {
      anotarServicio(estacion.id, servicio.fuera_de_servicio, "web");
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de servicio: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    revalidatePath("/");
    return respuesta(
      true,
      servicio.fuera_de_servicio
        ? `«${estacion.nombre}» queda fuera de servicio: atomizadores, ventilador y calentador apagados hasta que la reactives. Los sensores siguen midiendo.`
        : `«${estacion.nombre}» vuelve a estar en servicio: regula con sus consignas.`,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      return respuesta(false, `No se ha podido cambiar: ${e.message}. ${sigue}.`);
    }
    console.error(e);
    return respuesta(false, `No se ha cambiado nada por un error de la web. ${sigue}.`);
  }
}

export interface EstadoAccionNombre {
  ok: boolean;
  mensaje: string;
  /** Aviso aparte del resultado: otra estación dada de alta ya se llama así. */
  aviso?: string;
  /** El nombre que queda, para que el campo lo muestre. */
  nombre?: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Pone (o quita, con el campo vacío) el nombre con el que la estación se ve en la web. No
 * habla con la placa: su nombre de red no cambia.
 */
export async function cambiarNombreWeb(
  _previo: EstadoAccionNombre | null,
  datos: FormData,
): Promise<EstadoAccionNombre> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  try {
    const estacion = Number.isInteger(id) ? ponerNombreWeb(id, String(datos.get("nombre") ?? "")) : null;
    if (!estacion) return { ok: false, mensaje: "Esa estación ya no está dada de alta.", marca: Date.now() };
    // El nombre sale en la barra lateral y en casi todas las páginas.
    revalidatePath("/", "layout");
    return {
      ok: true,
      mensaje: estacion.nombre_propio
        ? `En la web se llama ahora «${estacion.nombre}». En la red sigue siendo setops-${estacion.nombre_red}.local.`
        : `Vuelve a verse con el nombre de la placa: «${estacion.nombre}».`,
      nombre: estacion.nombre,
      marca: Date.now(),
    };
  } catch (e) {
    if (e instanceof NombreWebInvalido) return { ok: false, mensaje: `No se ha cambiado nada: ${e.message}`, marca: Date.now() };
    console.error(e);
    return { ok: false, mensaje: "No se ha podido guardar el nombre por un error de la web.", marca: Date.now() };
  }
}

/**
 * Cambia el nombre de la estación con `PUT /api/nombre`. Valida antes con el mismo
 * criterio que la estación y que su portal; si la estación lo acepta, apunta el nombre
 * nuevo en la base al momento (y la dirección, si era su nombre mDNS) sin esperar al
 * refresco de `/api/info`, y anota el evento. Repetir el nombre de otra estación se
 * permite, pero se avisa.
 */
export async function cambiarNombre(
  _previo: EstadoAccionNombre | null,
  datos: FormData,
): Promise<EstadoAccionNombre> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string, extra: Partial<EstadoAccionNombre> = {}): EstadoAccionNombre => ({
    ok,
    mensaje,
    ...extra,
    marca: Date.now(),
  });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.nombre)) {
    return respuesta(
      false,
      "El firmware de esta estación no admite cambiar el nombre desde la web: cámbialo en el portal de la placa (botón BOOT 3 s) o actualiza el firmware.",
    );
  }
  const validado = validarNombre(String(datos.get("nombre") ?? ""));
  if (!validado.ok) return respuesta(false, `No se ha cambiado nada: ${validado.mensaje}`);
  // El de la placa: el que se ve en la web puede ser otro, puesto a mano.
  const anterior = estacion.nombre_red;
  if (validado.nombre === anterior) {
    return respuesta(true, `La estación ya se llama «${anterior}»: no hay nada que cambiar.`, { nombre: anterior });
  }

  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const cambio = await cliente.cambiarNombre(validado.nombre);
    try {
      renombrarEstacion(estacion.id, cambio.nombre);
      if (cambio.nombre !== anterior) anotarNombre(estacion.id, anterior, cambio.nombre);
    } catch (e) {
      console.error(`[setops] No se ha podido apuntar el nombre nuevo: ${(e as Error).message}`);
    }
    revalidarPaneles();
    revalidatePath("/");
    revalidatePath("/sistema");
    const aviso = avisoNombreRepetido(cambio.nombre, otrasConNombre(cambio.nombre, estacion.id).length);
    return respuesta(
      true,
      cambio.reinicio
        ? `La estación se llama ahora «${cambio.nombre}». Se está reiniciando para anunciarse como ${cambio.host}; vuelve en unos segundos.`
        : `La estación se llama ahora «${cambio.nombre}» y se anuncia en la red como ${cambio.host}.`,
      { nombre: cambio.nombre, aviso },
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      return respuesta(false, `No se ha podido cambiar el nombre: ${e.message}. Sigue llamándose «${anterior}».`);
    }
    console.error(e);
    return respuesta(false, `No se ha cambiado nada por un error de la web. Sigue llamándose «${anterior}».`);
  }
}

/**
 * La orden que se ha quedado sin hacer por la contraseña de actualización: el formulario la pide entonces
 * (`PedirClave`) y su botón repite `campo`=`valor`. Nunca lleva la contraseña.
 */
export interface PideClave {
  /** `falta`: no se había escrito ninguna. `repetir`: la escrita no ha valido, o la orden no ha llegado. */
  motivo: "falta" | "repetir";
  campo: "modo" | "prueba" | "orden_luz";
  valor: string;
  /** La casilla «Recordarla en la web», como estaba. */
  recordar: boolean;
}

function pedirClave(motivo: PideClave["motivo"], campo: PideClave["campo"], datos: FormData): PideClave {
  return { motivo, campo, valor: String(datos.get(campo) ?? ""), recordar: motivo === "falta" || datos.get("recordar") === "si" };
}

/** Tras un rechazo: si la contraseña no vale o se había escrito, se deja el campo a la vista. */
function pedirClaveTras(e: ErrorEstacion, escrita: string, campo: PideClave["campo"], datos: FormData): PideClave | undefined {
  return escrita || e.codigo === "no_autorizado" ? pedirClave("repetir", campo, datos) : undefined;
}

export interface EstadoAccionPrueba {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
  pideClave?: PideClave;
}

/**
 * Prueba de una salida (`POST /api/prueba`): `prueba` es `<actuador>:<modo>`, con los modos
 * de `PRUEBAS_DEL_PANEL`. La contraseña de actualización que pide la estación es la que la
 * web tiene guardada o, si no la tiene (o se escribe otra), la del formulario, que con
 * `recordar` se guarda si la estación la acepta. Nunca se anota. Deja un evento y sondea la
 * estación para que el panel enseñe ya la salida encendida.
 */
export async function probarSalida(_previo: EstadoAccionPrueba | null, datos: FormData): Promise<EstadoAccionPrueba> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string, pideClave?: PideClave): EstadoAccionPrueba => ({ ok, mensaje, marca: Date.now(), ...(pideClave ? { pideClave } : {}) });
  const nada = "No se ha encendido nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.prueba)) {
    return respuesta(false, "El firmware de esta estación no admite la prueba de salidas: actualízalo.");
  }

  const [actuador, modo] = String(datos.get("prueba") ?? "").split(":");
  const pedida = Object.hasOwn(PRUEBAS_DEL_PANEL, modo ?? "")
    ? PRUEBAS_DEL_PANEL[modo as keyof typeof PRUEBAS_DEL_PANEL]
    : null;
  // Las salidas que tiene ahora (las añadidas, con la capacidad `salidas_extra`), con su
  // función, que decide cuántos segundos admite la prueba.
  const { vivo } = await recolector().instantanea(estacion);
  const salidas = salidasDe(vivo.estado).map((s) => ({ id: s.id, funcion: s.funcion }));
  const funcion = salidas.find((s) => s.id === actuador)?.funcion;
  const leida = pedida
    ? validarPrueba({ actuador, duracion_s: modo === "encender" ? segundosDeEncender(actuador, funcion) : pedida.duracion_s, repeticiones: pedida.repeticiones }, salidas)
    : null;
  if (!leida?.ok) return respuesta(false, `${nada}: esa prueba no existe.`);
  // La estación pide su contraseña de actualización en cada prueba. Si la web la tiene
  // guardada (para actualizar el firmware), la pone ella: no hay que escribirla.
  const escrita = String(datos.get("clave") ?? "");
  const clave = escrita || claveOtaDe(estacion.id);
  if (!clave) {
    return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación (solo esta vez, si dejas que la web la recuerde).`, pedirClave("falta", "prueba", datos));
  }

  const nombre = nombreSalida(leida.actuador);
  const prueba = { actuador: leida.actuador, duracion_s: leida.duracion_s, repeticiones: leida.repeticiones };
  try {
    await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).probarSalida(prueba, clave);
    // La estación la ha aceptado: si se pidió, la web la recuerda para las siguientes.
    if (escrita && datos.get("recordar") === "si") guardarClaveOta(estacion.id, escrita);
    try {
      anotarPruebaSalida(estacion.id, prueba);
      // Los cambios de la composición de esa salida quedan probados.
      marcarProbado(estacion.id, prueba.actuador);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la prueba de salida: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    const total_s = duracionTotal_s(prueba.duracion_s, prueba.repeticiones);
    return respuesta(
      true,
      prueba.repeticiones > 1
        ? `${nombre} de «${estacion.nombre}»: parpadea ${prueba.repeticiones} veces y se queda apagado en ${total_s} s. Mira el LED de su relé y la carga.`
        : `${nombre} de «${estacion.nombre}»: encendido ${prueba.duracion_s} s; se apaga solo. Mira el LED de su relé y la carga.`,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "manual") {
        return respuesta(
          false,
          `${nada}: ${nombre} está en modo manual. Vuelve a ponerlo en «Auto» en su menú (toca la salida) antes de probarlo.`,
        );
      }
      if (e.codigo === "rellenado_bloqueado") {
        return respuesta(
          false,
          `${nada}: la bomba de rellenado está bloqueada. Revisa el depósito y el flotador y rearmala en Configuración («Luz, aire y bomba») antes de probarla.`,
        );
      }
      if (e.codigo === "riego_bloqueado") {
        return respuesta(false, `${nada}: el riego está bloqueado. Revísalo y quita el bloqueo en Mantenimiento («Riego») antes de probar la bomba.`);
      }
      if (e.codigo === "co2_bloqueado") {
        return respuesta(
          false,
          "No se ha abierto nada: la válvula de CO₂ está bloqueada. Ventila la habitación, revisa la botella y el tubo y quita el bloqueo en Mantenimiento («CO₂») antes de probarla.",
        );
      }
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      return respuesta(false, `${nada}: ${e.message.replace(/\.$/, "")}.`, pedirClaveTras(e, escrita, "prueba", datos));
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

export interface EstadoAccionManual {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
  pideClave?: PideClave;
  /** En una luz, el tiempo y el brillo enviados: sin JavaScript, la página vuelve con ellos. */
  elegido?: { duracion_s?: string; brillo_pct?: string };
}

/**
 * Modo manual de una de las cuatro salidas de siempre (`PUT /api/manual`): `modo` es
 * `<actuador>:<auto|encendido|apagado>`. La contraseña de actualización que pide la estación es
 * la que la web tiene guardada o la del formulario, que con `recordar` se guarda si la estación
 * la acepta (como la prueba de salidas). Anota el evento y sondea la estación para que el panel
 * enseñe ya lo que hace la salida.
 */
export async function cambiarModoManual(_previo: EstadoAccionManual | null, datos: FormData): Promise<EstadoAccionManual> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string, pideClave?: PideClave): EstadoAccionManual => ({ ok, mensaje, marca: Date.now(), ...(pideClave ? { pideClave } : {}) });
  const nada = "No se ha cambiado nada";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.manual)) {
    return respuesta(false, "El firmware de esta estación no tiene modo manual (llega con el 0.22.0): actualízalo.");
  }
  const [actuador, modo] = String(datos.get("modo") ?? "").split(":");
  if (!actuador || !esIdFijo(actuador) || !esModoManual(modo)) return respuesta(false, `${nada}: la petición no vale.`);
  const escrita = String(datos.get("clave") ?? "");
  const clave = escrita || claveOtaDe(estacion.id);
  if (!clave) {
    return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación (solo esta vez, si dejas que la web la recuerde).`, pedirClave("falta", "modo", datos));
  }

  const nombre = nombreSalida(actuador);
  try {
    const modos = await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).cambiarManual({ [actuador]: modo }, clave);
    if (escrita && datos.get("recordar") === "si") guardarClaveOta(estacion.id, escrita);
    try {
      anotarManual(estacion.id, actuador, modos[actuador], "web");
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de modo manual: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    revalidatePath("/");
    return respuesta(true, `${fraseModo(actuador, modos[actuador])}.`);
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "manual_desactivado") {
        return respuesta(
          false,
          `${nada}: la estación no tiene contraseña de actualización. Pónsela en su portal (botón BOOT 3 s) para poder usar el modo manual.`,
        );
      }
      if (e.codigo === "no_instalado") {
        return respuesta(false, `${nada}: la caja no lleva ${enMinuscula(nombre)} (márcalo en «Instalación» si lo has montado).`);
      }
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      return respuesta(false, `${nada}: ${e.message.replace(/\.$/, "")}.`, pedirClaveTras(e, escrita, "modo", datos));
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

/**
 * Enciende o apaga luces a mano un tiempo, o las devuelve a su horario (`PUT /api/luces`):
 * `orden_luz` es `<luz|todas>:<auto|encendido|apagado>`, con `duracion_s` y `brillo_pct`. La contraseña,
 * como en `cambiarModoManual`.
 */
export async function cambiarLucesAMano(_previo: EstadoAccionManual | null, datos: FormData): Promise<EstadoAccionManual> {
  await exigirSesion();
  const enviado = (campo: string) => {
    const v = datos.get(campo);
    return typeof v === "string" ? v : undefined;
  };
  const elegido = { duracion_s: enviado("duracion_s"), brillo_pct: enviado("brillo_pct") };
  const respuesta = (ok: boolean, mensaje: string, pideClave?: PideClave): EstadoAccionManual => ({ ok, mensaje, marca: Date.now(), elegido, ...(pideClave ? { pideClave } : {}) });
  const nada = "No se ha cambiado nada";
  const idEstacion = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(idEstacion) ? buscarEstacion(idEstacion) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.luces_a_mano)) {
    return respuesta(false, "El firmware de esta estación no enciende las luces a mano (llega con el 0.46.0): actualízalo.");
  }
  const [cual, modo] = String(datos.get("orden_luz") ?? "").split(":");
  const suyas = Object.keys(recolector().vivo(estacion.id)?.estado?.luces_a_mano ?? {});
  const luces = cual === "todas" ? suyas : [cual];
  const orden = {
    modo,
    ...(modo === "auto" ? {} : { duracion_s: Number(datos.get("duracion_s") || NaN) }),
    ...(modo === "encendido" && datos.get("brillo_pct") ? { brillo_pct: Number(datos.get("brillo_pct")) } : {}),
  };
  const validado = validarLuces(Object.fromEntries(luces.map((l) => [l, orden])), suyas);
  if (!validado.ok) {
    const brillo = validado.detalles.some((d) => d.campo.endsWith(".brillo_pct"));
    return respuesta(false, brillo ? `${nada}: el brillo va de 1 a 100 %.` : `${nada}: la petición no vale.`);
  }
  const escrita = String(datos.get("clave") ?? "");
  const clave = escrita || claveOtaDe(estacion.id);
  if (!clave) {
    return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación (solo esta vez, si dejas que la web la recuerde).`, pedirClave("falta", "orden_luz", datos));
  }
  try {
    const quedan = await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).cambiarLuces(validado.cambio, clave);
    if (escrita && datos.get("recordar") === "si") guardarClaveOta(estacion.id, escrita);
    try {
      for (const l of luces) anotarLuzAMano(estacion.id, l, quedan[l]);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar la luz a mano: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    revalidatePath("/");
    // Encendida pero apagada por una salvaguarda: que no parezca que no ha hecho caso.
    const estado = recolector().vivo(estacion.id)?.estado;
    const frenadas = modo === "encendido" ? luces.filter((l) => estado?.actuadores[l]?.encendido === false) : [];
    const freno = frenadas.length > 0 ? ` Ahora sigue${frenadas.length > 1 ? "n" : ""} sin encender por seguridad: mira el motivo en «Salidas».` : "";
    return respuesta(true, `${fraseLuces(luces, quedan)}.${freno}`);
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "manual_desactivado") {
        return respuesta(false, `${nada}: la estación no tiene contraseña de actualización. Pónsela en su portal (botón BOOT 3 s) para poder encender las luces a mano.`);
      }
      // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
      return respuesta(false, `${nada}: ${e.message.replace(/\.$/, "")}.`, pedirClaveTras(e, escrita, "orden_luz", datos));
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

export interface EstadoAccionFirmware {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
  /** El firmware no ha arrancado bien: el enlace al registro de errores de la caja. */
  registro?: string;
}

/**
 * Sube un firmware a la estación desde el servidor de la web (`POST /api/ota`), espera a
 * que vuelva y comprueba la versión. La contraseña llega en el formulario y solo se usa
 * para esta petición: no se guarda ni se anota.
 */
export async function actualizarFirmwareEstacion(
  _previo: EstadoAccionFirmware | null,
  datos: FormData,
): Promise<EstadoAccionFirmware> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return { ok: false, mensaje: "Esa estación ya no está dada de alta.", marca: Date.now() };
  const archivo = datos.get("firmware");
  const clave = datos.get("clave");
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { ok: false, mensaje: "Elige el archivo .bin del firmware.", marca: Date.now() };
  }
  if (archivo.size > TAMANO_MAXIMO_FIRMWARE) {
    return {
      ok: false,
      mensaje: `El archivo es demasiado grande para la estación (como mucho ${TAMANO_MAXIMO_FIRMWARE.toLocaleString("es-ES")} bytes). No se ha enviado nada.`,
      marca: Date.now(),
    };
  }
  try {
    const resultado = await actualizarFirmware(
      estacion,
      { nombre: archivo.name || "firmware.bin", bytes: new Uint8Array(await archivo.arrayBuffer()) },
      typeof clave === "string" ? clave : "",
      { recolector: recolector() },
    );
    if (resultado.enviado) {
      // Un firmware nuevo puede traer otros ajustes: el panel los vuelve a leer.
      cacheAjustes().olvidar(estacion.id);
      // Sondeo inmediato: el panel enseña ya la versión nueva, sin esperar al siguiente.
      const alDia = buscarEstacion(estacion.id);
      if (alDia) await recolector().sondearEstacion(alDia).catch(() => {});
    }
    revalidarPaneles();
    return {
      ok: resultado.ok,
      mensaje: resultado.mensaje,
      marca: Date.now(),
      ...(resultado.noArranca ? { registro: enlaceRegistroErrores(estacion.id, Math.floor(Date.now() / 1000)) } : {}),
    };
  } catch (e) {
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al actualizar el firmware de ${estacion.nombre}: ${(e as Error).message}`);
    return { ok: false, mensaje: "No se ha podido actualizar el firmware por un error de la web.", marca: Date.now() };
  }
}

/**
 * Actualiza la estación al firmware que la web tiene disponible (src/lib/firmware-disponible.ts),
 * con la contraseña escrita o, sin ella, con la guardada. Con `recordar`, si la actualización
 * sale bien (la contraseña valía) la guarda para la próxima vez; con `auto`, además, deja
 * que la web la actualice sola en adelante.
 */
export async function actualizarAlFirmwareDisponible(
  _previo: EstadoAccionFirmware | null,
  datos: FormData,
): Promise<EstadoAccionFirmware> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return { ok: false, mensaje: "Esa estación ya no está dada de alta.", marca: Date.now() };
  const escrita = String(datos.get("clave") ?? "").trim();
  try {
    const resultado = await actualizarAlDisponible(estacion, escrita || null, { recolector: recolector() });
    let extra = "";
    if (resultado.ok && escrita && datos.get("recordar") === "si") {
      guardarClaveOta(estacion.id, escrita);
      extra = " La web recuerda la contraseña: la próxima vez basta un clic.";
    }
    if (resultado.enviado) {
      cacheAjustes().olvidar(estacion.id);
      const alDia = buscarEstacion(estacion.id);
      if (alDia) await recolector().sondearEstacion(alDia).catch(() => {});
    }
    revalidarPaneles();
    return { ok: resultado.ok, mensaje: `${resultado.mensaje}${extra}`, marca: Date.now() };
  } catch (e) {
    console.error(`[setops] Fallo al actualizar el firmware de ${estacion.nombre}: ${(e as Error).message}`);
    return { ok: false, mensaje: "No se ha podido actualizar el firmware por un error de la web.", marca: Date.now() };
  }
}

/**
 * Lo que la web recuerda para actualizar la estación: guarda la contraseña de actualización
 * (tras comprobar su forma; si vale o no lo dirá la estación al actualizar), la olvida, o
 * activa y desactiva la actualización automática.
 */
export async function guardarPreferenciasOta(
  _previo: EstadoAccionFirmware | null,
  datos: FormData,
): Promise<EstadoAccionFirmware> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionFirmware => ({ ok, mensaje, marca: Date.now() });
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const orden = datos.get("orden");
  if (orden === "olvidar") {
    guardarClaveOta(estacion.id, null);
    revalidarPaneles();
    return respuesta(true, "La web ya no guarda la contraseña de actualización de esta estación ni la actualiza sola.");
  }
  const escrita = String(datos.get("clave") ?? "").trim();
  if (escrita) {
    const mala = comprobarClaveOta(escrita);
    if (mala) return respuesta(false, mala);
    guardarClaveOta(estacion.id, escrita);
  } else if (!estacion.tiene_clave_ota) {
    return respuesta(false, "Escribe la contraseña de actualización de la estación.");
  }
  const auto = datos.get("auto") === "si";
  ponerOtaAuto(estacion.id, auto);
  revalidarPaneles();
  return respuesta(
    true,
    auto
      ? "Guardado. La web actualizará sola esta estación cuando haya un firmware nuevo."
      : "Guardado. Cuando haya un firmware nuevo, se actualiza con un clic desde aquí.",
  );
}

export interface EstadoAccionToken {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

/**
 * Guarda (o quita, con `quitar`) el token que la estación pide en las escrituras. Antes
 * de guardarlo se comprueba con un `PUT /api/consignas` vacío, que no cambia nada: si la
 * estación lo rechaza, no se guarda. El token no se anota ni se devuelve.
 */
export async function guardarTokenEstacion(
  _previo: EstadoAccionToken | null,
  datos: FormData,
): Promise<EstadoAccionToken> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionToken => ({ ok, mensaje, marca: Date.now() });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");

  if (datos.get("quitar") !== null) {
    guardarToken(estacion.id, null);
    revalidarPaneles();
    return respuesta(true, `La web ya no guarda ningún token de «${estacion.nombre}».`);
  }

  const crudo = datos.get("token");
  const token = typeof crudo === "string" ? crudo.trim() : "";
  if (!token) return respuesta(false, "Escribe el token de la estación.");
  if (!CLAVE_OTA_VALIDA.test(token)) {
    return respuesta(false, "El token tiene de 8 a 64 caracteres, sin espacios ni tildes. No se ha guardado.");
  }

  try {
    // Un cambio vacío: con el token bueno la estación responde con sus consignas de siempre.
    await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS, token }).cambiarConsignas({});
  } catch (e) {
    if (e instanceof ErrorEstacion && e.codigo === "no_autorizado") {
      return respuesta(
        false,
        "La estación no acepta ese token: no se ha guardado. Es la contraseña de actualización que se puso en su portal de configuración.",
      );
    }
    if (!(e instanceof ErrorEstacion)) {
      // Sin el FormData en el registro: lleva el token.
      console.error(`[setops] Fallo al comprobar el token de ${estacion.nombre}: ${(e as Error).message}`);
      return respuesta(false, "No se ha podido guardar el token por un error de la web.");
    }
    // No responde, o no se le pueden enviar cambios: se guarda sin comprobar.
    guardarToken(estacion.id, token);
    revalidarPaneles();
    return respuesta(
      true,
      `Token guardado, pero no se ha podido comprobar con «${estacion.nombre}» (${e.message}). Si no es el correcto, lo dirá el primer cambio.`,
    );
  }
  guardarToken(estacion.id, token);
  revalidarPaneles();
  return respuesta(
    true,
    pideToken(estacion)
      ? `Token guardado: «${estacion.nombre}» lo acepta.`
      : `Token guardado. «${estacion.nombre}» no lo pide ahora mismo; se usará cuando lo pida.`,
  );
}

export interface EstadoAccionClave {
  ok: boolean;
  mensaje: string;
  /** El error de cada campo (`actual`, `nueva`, `repetir`), dicho junto a él. */
  errores: ErroresClave;
  /** Cambia en cada respuesta. */
  marca: number;
}

/** Tras un cambio de contraseña: el panel enseña ya lo que queda (y lo que estaba a mano, de vuelta al lazo). */
async function trasCambiarClave(estacionId: number): Promise<void> {
  const alDia = buscarEstacion(estacionId);
  if (alDia) await recolector().sondearDeNuevo(alDia).catch(() => {});
  revalidarPaneles();
  revalidatePath("/");
}

/**
 * Cambia la contraseña de la caja (`PUT /api/clave`): `actual` (vacía = la que guarda la web),
 * `nueva` y `repetir`. Si la caja la acepta, la web guarda la nueva donde tenía la anterior
 * (src/lib/clave-caja.ts). Ninguna de las tres se anota ni se devuelve.
 */
export async function cambiarClaveCaja(_previo: EstadoAccionClave | null, datos: FormData): Promise<EstadoAccionClave> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return { ok: false, mensaje: "Esa estación ya no está dada de alta.", errores: {}, marca: Date.now() };
  const texto = (campo: string) => {
    const v = datos.get(campo);
    return typeof v === "string" ? v : "";
  };
  const r = await cambiarClaveDeLaCaja(estacion, {
    actual: texto("actual"),
    nueva: texto("nueva"),
    repetir: texto("repetir"),
    recordar: datos.get("recordar") === "si",
  });
  if (r.ok) await trasCambiarClave(estacion.id);
  return { ok: r.ok, mensaje: r.mensaje, errores: r.errores, marca: Date.now() };
}

/**
 * Quita la contraseña de la caja (`PUT /api/clave` con `null`), tras confirmar. Es un formulario
 * normal que vuelve a «Contraseña de la caja» con un aviso: funciona igual sin JavaScript. Si
 * falla, la dirección lleva el código del error (`?clave=`), para decirlo junto al botón.
 */
export async function quitarClaveCaja(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) {
    await ponerAviso({ texto: "Esa estación ya no está dada de alta.", error: true });
    redirect("/");
  }
  const actual = datos.get("actual");
  const r = await quitarClaveDeLaCaja(estacion, { actual: typeof actual === "string" ? actual : "" });
  if (r.ok) await trasCambiarClave(estacion.id);
  await ponerAviso({ texto: r.mensaje, error: !r.ok });
  redirect(enlaceCon(rutaSeccion(estacion.id, "clave"), r.ok ? {} : { clave: r.codigo ?? "error" }, "clave"));
}

export interface EstadoAccionFunciones {
  ok: boolean;
  mensaje: string;
  errores: ErrorCampo[];
  /** Los parámetros que quedan en la estación tras un cambio aplicado. */
  funciones?: FuncionesEstacion;
  marca: number;
}

const CAPACIDAD_DE_GRUPO: Record<GrupoFuncion, string> = {
  luz: CAPACIDADES.luz,
  recirculacion: CAPACIDADES.recirculacion,
  rellenado: CAPACIDADES.rellenado,
  riego: CAPACIDADES.riego,
  secado: CAPACIDADES.secado,
  frio: CAPACIDADES.frio,
  co2: CAPACIDADES.co2,
  potencias: CAPACIDADES.potencia_propia,
  luces: CAPACIDADES.luz_por_canal,
};

const NOMBRE_GRUPO: Record<GrupoFuncion, string> = {
  luz: "el horario de la luz",
  recirculacion: "la recirculación",
  rellenado: "la bomba de rellenado",
  riego: "el riego",
  secado: "el deshumidificador",
  frio: "el aparato de frío",
  co2: "la válvula de CO₂",
  potencias: "la potencia de cada ventilador",
  luces: "la programación de cada luz",
};

/** Los valores del formulario de un grupo, en texto, como los escribe la persona. */
function valoresGrupo(grupo: GrupoFuncion, datos: FormData): ValoresFunciones[GrupoFuncion] {
  const t = (k: string) => String(datos.get(k) ?? "");
  if (grupo === "luz") {
    // Los de una luz regulable solo vienen si el formulario los enseñaba.
    const regulable = Object.fromEntries((["brillo", "rampa", "corte"] as const).filter((k) => datos.has(k)).map((k) => [k, t(k)]));
    return { encender: t("encender"), apagar: t("apagar"), ...regulable, apagada: datos.get("apagada") !== null };
  }
  if (grupo === "potencias") {
    const prefijo = "potencia_";
    return Object.fromEntries(
      [...datos.keys()].filter((k) => k.startsWith(prefijo)).map((k) => [k.slice(prefijo.length), t(k)]),
    );
  }
  if (grupo === "luces") {
    const ids = [...datos.keys()].flatMap((k) => /^luz_modo:(.+)$/.exec(k)?.[1] ?? []);
    return Object.fromEntries(
      ids.map((id): [string, ValoresLuzPropia] => {
        const campo = (k: keyof ValoresLuzPropia) => t(`luz_${k}:${id}`);
        return [id, { modo: campo("modo"), encender: campo("encender"), apagar: campo("apagar"), brillo: campo("brillo"), rampa: campo("rampa") }];
      }),
    );
  }
  if (grupo === "recirculacion") return { periodo_min: t("periodo_min"), duracion_s: t("duracion_s"), con_niebla: datos.get("con_niebla") !== null };
  if (grupo === "riego") {
    const { hora_1, hora_2, hora_3, hora_4 } = Object.fromEntries(CAMPOS_HORA_RIEGO.map((k) => [k, t(k)]));
    return { modo: t("modo"), sonda: t("sonda"), umbral: t("umbral"), dosis_s: t("dosis_s"), pausa_min: t("pausa_min"), dia_min: t("dia_min"), hora_1, hora_2, hora_3, hora_4 };
  }
  if (grupo === "secado" || grupo === "frio") return { orden: t("orden"), max_min: t("max_min"), pausa_min: t("pausa_min") };
  if (grupo === "co2") return { pulso_s: t("pulso_s"), pausa_min: t("pausa_min"), dia_min: t("dia_min"), caudal: t("caudal") };
  return { max_s: t("max_s"), pausa_min: t("pausa_min"), dia_max: t("dia_max") };
}

/**
 * Cambia la luz, la recirculación, la bomba de rellenado o la potencia de los ventiladores añadidos (`PUT /api/funciones`,
 * grupo `grupo`). Como las consignas: solo manda lo que la persona ha tocado respecto a lo que
 * vio (`original`), lo valida antes contra lo que tiene ahora la estación (y, la
 * recirculación, contra el tiempo máximo del ventilador de sus consignas) y la estación vuelve
 * a validarlo todo o nada. No reinicia nada.
 */
export async function cambiarFunciones(
  _previo: EstadoAccionFunciones | null,
  datos: FormData,
): Promise<EstadoAccionFunciones> {
  await exigirSesion();
  const fallo = (mensaje: string, detalles: DetalleError[] = []): EstadoAccionFunciones => ({
    ok: false,
    mensaje,
    errores: detalles.map((d) => ({ campo: d.campo, mensaje: mensajeDeDetalleFunciones(d) })),
    marca: Date.now(),
  });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return fallo("Esa estación ya no está dada de alta.");
  const grupo = String(datos.get("grupo") ?? "") as GrupoFuncion;
  if (!GRUPOS_FUNCION.includes(grupo)) return fallo("No se ha cambiado nada: la petición no vale.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return fallo(`No se ha cambiado nada: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDAD_DE_GRUPO[grupo])) {
    return fallo(`El firmware de esta estación no tiene ${NOMBRE_GRUPO[grupo]}: actualízalo.`);
  }

  let vistos: FuncionesEstacion;
  try {
    vistos = JSON.parse(String(datos.get("original") ?? "")) as FuncionesEstacion;
    if (typeof vistos?.[grupo] !== "object") throw new Error("original no válido");
  } catch {
    return fallo("El formulario está incompleto; recarga la página.");
  }
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const consignas = grupo === "recirculacion" ? await cliente.consignas() : null;
    const maxVentilador = consignas?.tiempos_maximos.ventilador_s ?? null;
    const leido = leerGrupoFunciones(grupo, valoresGrupo(grupo, datos), vistos, maxVentilador);
    if (!leido.ok) return fallo("Revisa los campos marcados; no se ha cambiado nada.", leido.detalles);
    if (!leido.cambio[grupo]) return { ok: true, mensaje: "No has cambiado nada.", errores: [], marca: Date.now() };

    // Validación espejo contra lo que tiene ahora (otro cambio pudo llegar entretanto).
    const actuales = await cliente.funciones();
    const previa = combinarFunciones(actuales, leido.cambio, maxVentilador ?? Number.MAX_SAFE_INTEGER);
    if (!previa.ok) return fallo("Hay parámetros que no valen; no se ha cambiado nada.", previa.detalles);
    const nuevas = await cliente.cambiarFunciones(leido.cambio);
    recolector().anotarFunciones(estacion.id, nuevas);
    const resumen =
      grupo === "luz"
        ? `luz ${[resumenLuz(nuevas.luz), resumenBrillo(nuevas.luz)].filter(Boolean).join(", ")}${nuevas.luz.corte_c !== undefined ? `, corte a ${nuevas.luz.corte_c} °C` : ""}`
        : grupo === "recirculacion"
          ? `recirculación ${nuevas.recirculacion.duracion_s} s cada ${nuevas.recirculacion.periodo_s / 60} min${nuevas.recirculacion.con_niebla ? " y mientras nebuliza" : ""}`
          : grupo === "luces"
          ? `luces: ${resumenLuces(nuevas)}`
          : grupo === "potencias"
            ? `potencia de los ventiladores: ${Object.entries(nuevas.potencias ?? {}).map(([id, pct]) => `${nombreSalida(id)} al ${pct} %`).join(", ")}`
            : grupo === "riego" && nuevas.riego
              ? `riego: ${resumenRiego(nuevas.riego)}, ${duracion(nuevas.riego.pausa_s)} entre riegos, ${duracion(nuevas.riego.max_dia_s)} de bomba al día como mucho`
              : grupo === "secado" && nuevas.secado
                ? `deshumidificador: ${resumenSecado(nuevas.secado)}`
                : grupo === "frio" && nuevas.frio
                ? `aparato de frío: ${resumenFrio(nuevas.frio)}`
                : grupo === "co2" && nuevas.co2
                ? `válvula de CO₂: ${resumenCo2(nuevas.co2)}`
                : `bomba de rellenado: ${nuevas.rellenado.max_s} s como mucho, ${nuevas.rellenado.pausa_s / 60} min entre llenados, ${nuevas.rellenado.rellenados_dia_max} al día`;
    try {
      anotarEvento(estacion.id, {
        tipo: "funciones",
        gravedad: "info",
        mensaje: `Cambiado desde la web: ${resumen}`,
        datos: { grupo, anterior: actuales[grupo], nuevo: nuevas[grupo] },
      });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de funciones: ${(e as Error).message}`);
    }
    revalidarPaneles();
    return { ok: true, mensaje: `Guardado en «${estacion.nombre}»: ${resumen}. Se aplica ya, sin reiniciar.`, errores: [], funciones: nuevas, marca: Date.now() };
  } catch (e) {
    if (e instanceof ErrorEstacion) {
      if (e.codigo === "funcion_invalida") return fallo(`La estación ha rechazado el cambio: ${e.message}`, e.detalles);
      return fallo(`No se ha podido cambiar ${NOMBRE_GRUPO[grupo]}: ${e.message}. La estación sigue como estaba.`);
    }
    console.error(e);
    return fallo("No se ha cambiado nada por un error de la web.");
  }
}

export interface EstadoAccionRearme {
  ok: boolean;
  mensaje: string;
  rellenado?: EstadoRellenado;
  marca: number;
}

/**
 * Rearma la bomba de rellenado bloqueada (`POST /api/rellenado/rearmar`). Antes mira el estado
 * de la estación: sin flotador activado no se rearma (la bomba no se encendería y no se ve el
 * nivel), y si no está bloqueada no hace nada. Deja un evento con la causa del bloqueo.
 */
export async function rearmarBomba(_previo: EstadoAccionRearme | null, datos: FormData): Promise<EstadoAccionRearme> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string, rellenado?: EstadoRellenado): EstadoAccionRearme => ({
    ok,
    mensaje,
    ...(rellenado ? { rellenado } : {}),
    marca: Date.now(),
  });
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `No se ha rearmado: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.rellenado)) {
    return respuesta(false, "El firmware de esta estación no tiene bomba de rellenado: actualízalo.");
  }
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    // El flotador primero: sin él la bomba no se enciende y nadie vería el nivel.
    const estado = await cliente.estado();
    if (!estado.rellenado) return respuesta(false, "No se ha rearmado: la caja no tiene una bomba de rellenado montada.");
    const deposito = estado.sensores.deposito;
    if (!deposito?.instalado) {
      return respuesta(
        false,
        "No se ha rearmado: el flotador del depósito no está activado (Instalación). Sin él la bomba no se enciende; actívalo y comprueba que lee bien antes de rearmar.",
      );
    }
    if (estado.rellenado.estado !== "bloqueada") {
      return respuesta(true, `La bomba de «${estacion.nombre}» no está bloqueada: no hay nada que rearmar.`, estado.rellenado);
    }
    const causa = estado.rellenado.causa;
    const rellenado = await cliente.rearmarRellenado();
    try {
      anotarEvento(estacion.id, {
        tipo: "rellenado_rearme",
        gravedad: "aviso",
        mensaje: `Bomba de rellenado rearmada desde la web (estaba bloqueada: ${textoCausaBloqueo(causa)})`,
        datos: { causa, flotador_con_agua: deposito.ok },
      });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el rearme de la bomba: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    const espera = rellenado.espera_s > 0 ? ` Espera ${Math.ceil(rellenado.espera_s / 60)} min desde el bloqueo antes de volver a llenar.` : "";
    return respuesta(
      true,
      deposito.ok === false
        ? `Bomba de «${estacion.nombre}» rearmada. El flotador dice que falta agua: volverá a llenar en cuanto pueda; vigílala.${espera}`
        : `Bomba de «${estacion.nombre}» rearmada: llenará la próxima vez que el flotador diga que falta agua.${espera}`,
      rellenado,
    );
  } catch (e) {
    if (e instanceof ErrorEstacion) return respuesta(false, `No se ha podido rearmar: ${e.message}. La bomba sigue bloqueada.`);
    console.error(e);
    return respuesta(false, "No se ha rearmado por un error de la web.");
  }
}

export interface EstadoAccionDesbloqueo {
  ok: boolean;
  mensaje: string;
  marca: number;
}

/**
 * Quita el bloqueo del riego (`POST /api/riego/desbloquear`). La estación pide siempre la
 * contraseña de actualización: la escrita o, si no, la que la web tenga guardada. Deja un evento
 * con la causa del bloqueo.
 */
export async function desbloquearRiego(_previo: EstadoAccionDesbloqueo | null, datos: FormData): Promise<EstadoAccionDesbloqueo> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionDesbloqueo => ({ ok, mensaje, marca: Date.now() });
  const nada = "No se ha quitado el bloqueo";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.riego)) return respuesta(false, "El firmware de esta estación no tiene riego: actualízalo.");
  const clave = String(datos.get("clave") ?? "") || claveOtaDe(estacion.id);
  if (!clave) return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const { riego } = await cliente.estado();
    if (!riego) return respuesta(false, `${nada}: la caja no tiene una bomba de riego montada.`);
    if (!riegoBloqueado({ riego })) return respuesta(true, `El riego de «${estacion.nombre}» no está bloqueado: no hay nada que quitar.`);
    const nuevo = await cliente.desbloquearRiego(clave);
    try {
      anotarEvento(estacion.id, {
        tipo: "riego_desbloqueo",
        gravedad: "aviso",
        mensaje: `Bloqueo del riego quitado desde la web (estaba bloqueado: ${textoCausaRiego(riego.causa)})`,
        datos: { causa: riego.causa },
      });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el desbloqueo del riego: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    const espera = nuevo.espera_s > 0 ? ` Quedan ${duracion(nuevo.espera_s)} de pausa antes de poder regar.` : "";
    return respuesta(true, `Bloqueo quitado en «${estacion.nombre}»: vuelve a regar cuando toque. Vigila el próximo riego.${espera}`);
  } catch (e) {
    // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
    if (e instanceof ErrorEstacion) {
      return respuesta(false, `No se ha podido quitar el bloqueo: ${e.message.replace(/\.$/, "")}. El riego sigue bloqueado.`);
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

/**
 * Quita el bloqueo de la válvula de CO₂ (`POST /api/co2/desbloquear`). Como el del riego: la estación
 * pide siempre la contraseña de actualización y queda un evento con la causa.
 */
export async function desbloquearCo2(_previo: EstadoAccionDesbloqueo | null, datos: FormData): Promise<EstadoAccionDesbloqueo> {
  await exigirSesion();
  const respuesta = (ok: boolean, mensaje: string): EstadoAccionDesbloqueo => ({ ok, mensaje, marca: Date.now() });
  const nada = "No se ha quitado el bloqueo";
  const id = Number(datos.get("estacion_id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (!estacion) return respuesta(false, "Esa estación ya no está dada de alta.");
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return respuesta(false, `${nada}: ${incompatible}.`);
  if (!tieneCapacidad(estacion, CAPACIDADES.co2)) return respuesta(false, "El firmware de esta estación no tiene válvula de CO₂: actualízalo.");
  const clave = String(datos.get("clave") ?? "") || claveOtaDe(estacion.id);
  if (!clave) return respuesta(false, `${nada}: escribe la contraseña de actualización de la estación.`);
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  try {
    const { co2 } = await cliente.estado();
    if (!co2) return respuesta(false, `${nada}: la caja no tiene una válvula de CO₂ montada.`);
    if (!co2Bloqueado({ co2 })) return respuesta(true, `La válvula de CO₂ de «${estacion.nombre}» no está bloqueada: no hay nada que quitar.`);
    const nuevo = await cliente.desbloquearCo2(clave);
    try {
      anotarEvento(estacion.id, {
        tipo: "co2_desbloqueo",
        gravedad: "aviso",
        mensaje: `Bloqueo de la válvula de CO₂ quitado desde la web (estaba bloqueada: ${textoCausaCo2(co2.causa)})`,
        datos: { causa: co2.causa },
      });
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el desbloqueo del CO₂: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    revalidarPaneles();
    const espera = nuevo.espera_s > 0 ? ` Quedan ${duracion(nuevo.espera_s)} de pausa antes de poder abrir.` : "";
    return respuesta(true, `Bloqueo quitado en «${estacion.nombre}»: vuelve a dosificar cuando toque. Mira que el CO₂ suba en los próximos pulsos.${espera}`);
  } catch (e) {
    // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
    if (e instanceof ErrorEstacion) {
      return respuesta(false, `No se ha podido quitar el bloqueo: ${e.message.replace(/\.$/, "")}. La válvula de CO₂ sigue bloqueada.`);
    }
    console.error(e);
    return respuesta(false, `${nada} por un error de la web.`);
  }
}

/**
 * El formulario del menú de una salida (`MenuSalida`): sus botones envían `modo`
 * (`<actuador>:<auto|encendido|apagado>`, a `cambiarModoManual`) o `prueba`
 * (`<actuador>:<encender|parpadear>`, a `probarSalida`), con la misma contraseña. En una luz, `orden_luz`
 * va a `cambiarLucesAMano`.
 */
export async function accionMenuSalida(_previo: EstadoAccionManual | null, datos: FormData): Promise<EstadoAccionManual> {
  await exigirSesion();
  if (datos.has("orden_luz")) return cambiarLucesAMano(null, datos);
  return datos.has("modo") ? cambiarModoManual(null, datos) : probarSalida(null, datos);
}
