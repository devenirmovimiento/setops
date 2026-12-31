"use server";

// Acciones de los cultivos: alta, edición, cierre, traslado a otra caja, cuál manda en la
// caja, plazas de cada caja, diario y cambios de fase programados. Los errores de validación
// vuelven al formulario; el alta lleva a la página del cultivo nuevo.

import { MENSAJE_PLAN_INVALIDO, leerPlan, textoPlan } from "@/lib/aclimatacion-pasos";
import { revalidatePath } from "next/cache";
import { guardaLaEspecie } from "@/lib/asistente-cultivo";
import { buscarEspecie } from "@/lib/especies";
import { catalogoEspecies, guardarEspecie } from "@/lib/especies-propias";
import { ponerAviso } from "@/lib/aviso-servidor";
import { faltaAguaPocasSales, textoFaltaAgua } from "@/lib/agua-pocas-sales";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { exigirSesion } from "@/lib/sesion-servidor";
import { redirect } from "next/navigation";
import {
  CultivoInvalido,
  buscarCultivo,
  cambiarPlazas,
  cerrarCultivo,
  crearCultivo,
  dividirCultivo,
  editarCultivo,
  eliminarCultivo,
  esMotivoCierre,
  valorarCierre,
  type DatosCierre,
  hacerMandar,
  moverCultivo,
  eliminarAnotacion,
  esTipoAnotacion,
  fechaFormulario,
  leerFecha,
  leerFechaHora,
  leerGramos,
  esRelacionOrigen,
  type Cultivo,
  type DatosCultivo,
  type OrigenCultivo,
} from "@/lib/cultivos";
import { buscarEstacion } from "@/lib/estaciones";
import {
  ExistenciasInsuficientes,
  InsumoInvalido,
  comprobarGastos,
  gastar,
  guardarConsumoDeReceta,
  leerCantidad,
  type Gasto,
} from "@/lib/inventario";
import { anotarCambioConsignas, anotarEvento } from "@/lib/eventos";
import { cambiarFase } from "@/lib/flujo";
import { partirDestino } from "@/lib/tablero-fases";
import { pasarPorHito, seguirTransicion, type CambioDeFase } from "@/lib/transiciones";
import { FotoInvalida, anotarConFotos, editarAnotacionConFotos, elegirPortada, eliminarFoto, type ArchivoFoto } from "@/lib/fotos";
import { MAX_FOTOS_POR_ANOTACION } from "@/lib/fotos-formato";
import { EtiquetaInvalida, leerEtiquetas } from "@/lib/diario-filtro";
import { ProgramacionInvalida, buscarProgramacion, cancelarProgramacion, programar } from "@/lib/programaciones";
import { RecetaInvalida, crearCultivoConReceta } from "@/lib/recetas";
import { detalleConvivencia, tituloConvivencia, type Convivencia } from "@/lib/companeros";
import { companerosPorCaja, convivenciaCon } from "@/lib/companeros-caja";
import { TIMEOUT_PETICION_MS, consignasPuestas, recolector } from "@/lib/recolector";
import { llevarConsignas } from "@/lib/traslado-consignas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { rutaDeVuelta } from "@/lib/vistas-claves";
import { TIPO_POR_DEFECTO, deTermino, esTipoCultivo, leerTipoCultivo, vocabulario } from "@/lib/tipo-cultivo";
import { esUnidadCosecha, type MedidaCosecha } from "@/lib/cosecha";
import { esHechoPlanta, notaDeHecho, tieneHechos } from "@/lib/hechos-planta";
import { MEDIDA_OTRA, type CamposMedida } from "@/lib/medidas-cultivo";

export interface EstadoCultivo {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta, para que el formulario sepa que hay una nueva. */
  marca: number;
  /** Lo creado, si la acción crea algo (la anotación del diario): para ofrecer deshacerlo. */
  id?: number;
}

const bien = (mensaje: string): EstadoCultivo => ({ ok: true, mensaje, marca: Date.now() });
const mal = (mensaje: string): EstadoCultivo => ({ ok: false, mensaje, marca: Date.now() });

function texto(datos: FormData, campo: string): string {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
}

function entero(datos: FormData, campo: string): number {
  const v = texto(datos, campo);
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

function datosCultivo(datos: FormData): DatosCultivo {
  // Sin el campo (un formulario que no lo enseña) no se toca; con él, tiene que ser uno de los tipos.
  const tipo = datos.has("tipo") ? texto(datos, "tipo").trim() : undefined;
  if (tipo !== undefined && !esTipoCultivo(tipo)) throw new CultivoInvalido("Ese tipo de cultivo no existe.");
  const sustrato_g = leerGramos(datos.get("sustrato_g"));
  if (Number.isNaN(sustrato_g)) {
    throw new CultivoInvalido(`El peso ${deTermino(vocabulario(tipo ?? TIPO_POR_DEFECTO).sustrato)} tiene que ser un número de gramos.`);
  }
  // Las plantas o bandejas: sin el campo no se tocan; vacío, sin anotar.
  const cuantas = texto(datos, "ejemplares").trim();
  if (cuantas && !/^\d+$/.test(cuantas)) throw new CultivoInvalido("El número de plantas o bandejas tiene que ser un número entero desde 1.");
  const semilla_g = leerGramos(datos.get("semilla_g"));
  if (Number.isNaN(semilla_g)) throw new CultivoInvalido("La semilla por bandeja tiene que ser un número de gramos.");
  return {
    nombre: texto(datos, "nombre"),
    tipo,
    especie: texto(datos, "especie"),
    sustrato: texto(datos, "sustrato"),
    sustrato_g,
    ejemplares: datos.has("ejemplares") ? (cuantas ? Number(cuantas) : null) : undefined,
    semilla_g: datos.has("semilla_g") ? semilla_g : undefined,
    inicio: leerFecha(datos.get("inicio"), zonaHoraria()),
    notas: texto(datos, "notas"),
    origen: origenDelFormulario(datos),
  };
}

/** El origen del formulario; `undefined` si el formulario no lo trae (no se toca). */
function origenDelFormulario(datos: FormData): OrigenCultivo | null | undefined {
  const tipo = datos.get("origen_tipo");
  if (tipo === null) return undefined;
  if (tipo === "") return null;
  if (tipo === "cultivo") {
    const relacion = texto(datos, "origen_relacion");
    return {
      tipo: "cultivo",
      cultivo_id: entero(datos, "origen_cultivo"),
      relacion: esRelacionOrigen(relacion) ? relacion : "inoculo",
    };
  }
  if (tipo === "lote") {
    const fechaTexto = texto(datos, "lote_fecha").trim();
    const fecha = fechaTexto ? leerFecha(fechaTexto, zonaHoraria()) : null;
    if (fecha !== null && Number.isNaN(fecha)) throw new CultivoInvalido("La fecha del lote no es válida.");
    // Qué es lo que viene de fuera (semilla, esqueje…); en setas no se pregunta: es inóculo.
    const relacion = texto(datos, "origen_relacion");
    return {
      tipo: "lote",
      proveedor: texto(datos, "lote_proveedor"),
      referencia: texto(datos, "lote_referencia"),
      fecha,
      relacion: leerTipoCultivo(datos.get("tipo")) !== "seta" && esRelacionOrigen(relacion) ? relacion : null,
    };
  }
  throw new CultivoInvalido("Origen desconocido.");
}

function revalidar(cultivoId?: number, estacionId?: number) {
  revalidatePath("/cultivos");
  if (cultivoId !== undefined) revalidatePath(`/cultivos/${cultivoId}`);
  if (estacionId !== undefined) revalidatePath(`/estaciones/${estacionId}`);
}

function error(e: unknown, generico: string): EstadoCultivo {
  if (e instanceof CultivoInvalido || e instanceof ProgramacionInvalida || e instanceof RecetaInvalida || e instanceof InsumoInvalido) {
    return mal(e.message);
  }
  console.error(e);
  return mal(generico);
}

/** Los gastos de insumos del alta (`gasto-<id>`), sin los vacíos ni los de 0. */
function gastosDelAlta(datos: FormData): Gasto[] {
  const gastos: Gasto[] = [];
  for (const [campo, v] of datos.entries()) {
    const m = /^gasto-(\d+)$/.exec(campo);
    if (!m) continue;
    const cantidad = leerCantidad(v);
    if (cantidad === null || cantidad === 0) continue;
    if (Number.isNaN(cantidad)) throw new InsumoInvalido("Lo que gasta de cada insumo tiene que ser un número de 0 en adelante.");
    gastos.push({ insumo_id: Number(m[1]), cantidad });
  }
  return gastos;
}

/**
 * Da de alta un cultivo con los campos del formulario (el alta rápida o el resumen del
 * asistente, que mandan los mismos): estación, datos, receta, origen e insumos que gasta.
 * Lanza el error de validación si algo no vale; no crea nada a medias. Con `conEspecie`, una
 * especie que no está en el catálogo queda además guardada como propia, con su nombre y su tipo.
 */
function altaDesdeFormulario(datos: FormData, conEspecie: boolean): Cultivo {
  const estacionId = entero(datos, "estacion");
  if (!Number.isInteger(estacionId)) throw new CultivoInvalido("Elige la estación.");
  // Con receta, el alta deja además una programación por fase; las aplica el planificador.
  const receta = texto(datos, "receta").trim();
  // La fase en la que empieza, si se eligió en el asistente; sin ella, la que toca por la fecha.
  const faseEscrita = texto(datos, "fase").trim();
  const faseInicial = /^\d{1,2}$/.test(faseEscrita) ? Number(faseEscrita) : null;
  // Lo que gasta del inventario: se comprueba antes de crear nada y se descuenta después.
  const gastos = gastosDelAlta(datos);
  const forzar = texto(datos, "forzar_gasto") === "1";
  if (!forzar) {
    const faltan = comprobarGastos(gastos);
    if (faltan.length > 0) throw new ExistenciasInsuficientes(faltan);
  }
  const cultivo = receta
    ? crearCultivoConReceta(estacionId, datosCultivo(datos), receta, zonaHoraria(), undefined, undefined, faseInicial).cultivo
    : crearCultivo(estacionId, datosCultivo(datos));
  if (gastos.length > 0) {
    gastar(gastos, {
      motivo: "Al empezar el cultivo",
      cultivo_id: cultivo.id,
      estacion_id: cultivo.estacion_id,
      forzar: true,
      zona: zonaHoraria(),
    });
  }
  if (receta && texto(datos, "recordar_consumo") === "1") guardarConsumoDeReceta(receta, gastos);
  const especie = cultivo.especie.trim();
  if (conEspecie && especie && !buscarEspecie(especie, catalogoEspecies())) {
    guardarEspecie({ nombre: especie, tipo: cultivo.tipo });
    revalidatePath("/recetas");
  }
  revalidar(cultivo.id, cultivo.estacion_id);
  return cultivo;
}

/** Si los cultivos de una caja conviven tras meter uno más; `null` si está solo o si no se ha podido mirar (el cultivo ya está dentro). */
function companerosTras(estacionId: number): Convivencia | null {
  try {
    return convivenciaCon(companerosPorCaja(Math.floor(Date.now() / 1000), zonaHoraria()).get(estacionId));
  } catch (e) {
    console.error(`[setops] No se ha podido mirar si los cultivos de la caja conviven: ${(e as Error).message}`);
    return null;
  }
}

/**
 * El aviso de que la especie del cultivo pide agua de pocas sales y su caja no la declara, o `null`.
 * No impide nada; si no se puede mirar, tampoco.
 */
function avisoAgua(cultivo: Pick<Cultivo, "especie" | "tipo">, estacionId: number, caja: string): string | null {
  try {
    const especie = faltaAguaPocasSales(cultivo, estacionId);
    return especie ? textoFaltaAgua(especie, caja) : null;
  } catch (e) {
    console.error(`[setops] No se ha podido mirar el agua que pide la especie: ${(e as Error).message}`);
    return null;
  }
}

/** El alta rápida: el formulario único de /cultivos. */
export async function crear(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  let cultivo: Cultivo;
  try {
    cultivo = altaDesdeFormulario(datos, texto(datos, "guardar_especie") === "1");
  } catch (e) {
    return error(e, "No se pudo dar de alta el cultivo.");
  }
  // El asistente lo dice antes de crear; aquí la caja se elige sin verlo. Corto: el porqué está en la caja.
  const juntos = companerosTras(cultivo.estacion_id);
  // El aviso es una frase: si además pide agua de pocas sales, eso lo dice su página, a la que se va ahora.
  const agua = juntos ? null : avisoAgua(cultivo, cultivo.estacion_id, buscarEstacion(cultivo.estacion_id)?.nombre ?? "la caja");
  if (juntos) await ponerAviso({ texto: `Comparte caja con otros cultivos. ${tituloConvivencia(juntos)}: el porqué, en «Cultivo» de la caja.` });
  else if (agua) await ponerAviso({ texto: agua });
  redirect(`/cultivos/${cultivo.id}`);
}

/**
 * El último paso del asistente (/cultivos/nuevo): da de alta el cultivo con todo lo elegido y
 * lleva a su página. Si algo falla, vuelve al resumen del asistente con lo escrito y el
 * motivo, sin perder nada. Es un formulario normal: funciona sin JavaScript.
 */
export async function crearConAsistente(datos: FormData): Promise<void> {
  await exigirSesion();
  let destino: string;
  let agua: string | null = null;
  try {
    const cultivo = altaDesdeFormulario(datos, guardaLaEspecie((c) => texto(datos, c)));
    destino = `/cultivos/${cultivo.id}`;
    // El asistente ya lo dijo al elegir la caja; aquí se recuerda, y la página del cultivo lo mantiene.
    agua = avisoAgua(cultivo, cultivo.estacion_id, buscarEstacion(cultivo.estacion_id)?.nombre ?? "la caja");
  } catch (e) {
    const q = new URLSearchParams();
    for (const [clave, valor] of datos.entries()) {
      // Los campos internos de las acciones de servidor (`$ACTION_…`) no son del asistente.
      if (typeof valor === "string" && !clave.startsWith("$")) q.append(clave, valor);
    }
    q.set("paso", "resumen");
    q.set("error", error(e, "No se pudo dar de alta el cultivo.").mensaje);
    destino = `/cultivos/nuevo?${q}`;
  }
  if (agua) await ponerAviso({ texto: agua });
  redirect(destino);
}

/**
 * Divide una planta de colección (src/lib/cultivos.ts, `dividirCultivo`): crea la planta que
 * sale, enlazada con su madre, lo apunta en el diario de esta y lleva a la nueva.
 */
export async function dividir(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  let id: number;
  try {
    const madre = buscarCultivo(entero(datos, "id"));
    if (!madre) return mal("Ese cultivo no existe.");
    if (!tieneHechos(madre.tipo)) return mal("Solo se dividen las plantas de colección: para sacar otro cultivo de este, empieza uno que salga de él.");
    const estacionId = entero(datos, "estacion");
    if (!Number.isInteger(estacionId)) return mal("Elige la caja de la planta nueva.");
    const zona = zonaHoraria();
    const escrita = texto(datos, "cuando").trim();
    const ahora = Math.floor(Date.now() / 1000);
    const cuando = leerFecha(escrita || fechaFormulario(ahora, zona), zona);
    if (Number.isNaN(cuando)) return mal("La fecha de la división no es válida.");
    if (cuando > ahora) return mal("La división no puede ser de un día que aún no ha llegado.");
    const { hija } = dividirCultivo(madre.id, { nombre: texto(datos, "nombre"), estacionId, cuando: Math.max(cuando, madre.inicio), notas: texto(datos, "notas") });
    id = hija.id;
    revalidar(madre.id, madre.estacion_id);
    revalidar(hija.id, hija.estacion_id);
  } catch (e) {
    return error(e, "No se pudo dividir la planta.");
  }
  redirect(`/cultivos/${id}`);
}

export async function editar(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cultivo = editarCultivo(entero(datos, "id"), datosCultivo(datos));
    revalidar(cultivo.id, cultivo.estacion_id);
    return bien("Cambios guardados.");
  } catch (e) {
    return error(e, "No se pudieron guardar los cambios.");
  }
}

/** Motivo y valoración del cierre, del formulario (vacíos: sin decir). */
function datosCierre(datos: FormData): DatosCierre {
  const motivo = texto(datos, "motivo");
  if (!motivo) return { motivo: null, valoracion: texto(datos, "valoracion") };
  if (!esMotivoCierre(motivo)) throw new CultivoInvalido("Elige por qué se cierra el cultivo.");
  return { motivo, valoracion: texto(datos, "valoracion") };
}

/** Cierra un cultivo con su motivo y su valoración, y lleva a su informe de cierre. */
export async function cerrar(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  let id: number;
  try {
    const zona = zonaHoraria();
    const ahora = Math.floor(Date.now() / 1000);
    const dia = leerFecha(datos.get("fin"), zona);
    if (Number.isNaN(dia)) return mal("Pon la fecha de cierre.");
    // Cerrado hoy: ahora mismo. Otro día: al final de ese día, sin pasar de ahora.
    const finDelDia = leerFecha(siguienteDia(texto(datos, "fin")), zona) - 1;
    const cultivo = cerrarCultivo(entero(datos, "id"), Math.min(ahora, finDelDia), undefined, datosCierre(datos));
    revalidar(cultivo.id, cultivo.estacion_id);
    revalidatePath(`/cultivos/${cultivo.id}/informe`);
    id = cultivo.id;
  } catch (e) {
    return error(e, "No se pudo cerrar el cultivo.");
  }
  redirect(`/cultivos/${id}/informe`);
}

/** Cambia el motivo y la valoración de un cultivo ya cerrado (desde su informe). */
export async function valorar(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cultivo = valorarCierre(entero(datos, "id"), datosCierre(datos));
    revalidar(cultivo.id);
    revalidatePath(`/cultivos/${cultivo.id}/informe`);
    return bien("Valoración guardada.");
  } catch (e) {
    return error(e, "No se pudo guardar la valoración.");
  }
}

/**
 * Pasa un cultivo a otra fase de una receta (src/lib/flujo.ts): desde el tablero de `/flujo`,
 * arrastrándolo, o desde el desplegable de su página.
 */
export async function cambiarDeFase(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    // La receta y la fase por separado (el arrastre y «Pasar a la fase»), o juntas en `destino`
    // («<receta>#<fase>», el «Pasar a…» del tablero de /flujo, que puede ofrecer varias recetas).
    const destino = datos.has("destino") ? partirDestino(texto(datos, "destino")) : null;
    if (datos.has("destino") && !destino) return mal("Elige la fase.");
    const receta = destino ? destino.receta : texto(datos, "receta").trim();
    if (!receta) return mal("Elige la fase.");
    const cambio = cambiarFase(entero(datos, "cultivo"), receta, destino ? destino.fase : entero(datos, "fase"), zonaHoraria());
    revalidatePath("/", "layout");
    return bien(textoCambio(cambio));
  } catch (e) {
    return error(e, "No se pudo cambiar la fase.");
  }
}

/** «Pasa a «Reposo»: su perfil se aplica a la caja en menos de un minuto.» */
function textoCambio(cambio: CambioDeFase): string {
  const cultivo = buscarCultivo(cambio.cultivo_id);
  return `${cambio.cambiaDeReceta ? `Sigue ahora la receta «${cambio.receta.nombre}». ` : ""}Pasa a «${cambio.fase}»${
    cultivo?.manda === 1
      ? ": su perfil se aplica a la caja en menos de un minuto."
      : " (comparte caja y no manda: la fase se anota en su diario, sin cambiar las consignas)."
  }`;
}

/**
 * Sigue una salida de la fase en la que está un cultivo que espera a una persona (o a un hito,
 * sin esperar a anotarlo): los botones de la pestaña Fases de su página.
 */
export async function seguirSalida(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cambio = seguirTransicion(entero(datos, "cultivo"), entero(datos, "transicion"), zonaHoraria());
    revalidatePath("/", "layout");
    return bien(textoCambio(cambio));
  } catch (e) {
    return error(e, "No se pudo pasar de fase.");
  }
}

/** Borra un cultivo con su diario, sus fotos y sus cambios de fase, y vuelve a la lista. */
export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  const cultivo = eliminarCultivo(entero(datos, "id"));
  if (cultivo) {
    anotarEvento(cultivo.estacion_id, {
      tipo: "cultivo_borrado",
      gravedad: "info",
      mensaje: `Borrado el cultivo «${cultivo.nombre}» con su diario`,
      datos: { cultivo: cultivo.id },
    });
    revalidatePath("/", "layout");
  }
  redirect("/cultivos");
}

/** Traslada un cultivo en curso a otra caja; la fecha, vacía, es ahora. */
export async function mover(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const destino = entero(datos, "destino");
    if (!Number.isInteger(destino)) return mal("Elige la caja a la que se traslada.");
    const escrita = texto(datos, "cuando").trim();
    const cuando = escrita ? leerFechaHora(escrita, zonaHoraria()) : Math.floor(Date.now() / 1000);
    if (Number.isNaN(cuando)) return mal("La fecha del traslado no es válida.");
    const t = moverCultivo(entero(datos, "id"), destino, cuando);
    const datosEvento = { cultivo: t.cultivo.id, origen: t.origen.id, destino: t.destino.id };
    anotarEvento(
      t.origen.id,
      {
        tipo: "cultivo_trasladado",
        gravedad: "info",
        mensaje: `El cultivo «${t.cultivo.nombre}» se ha trasladado a «${t.destino.nombre}»${
          t.heredero ? `; en esta caja pasa a mandar «${t.heredero.nombre}»` : ""
        }`,
        datos: datosEvento,
      },
      t.cuando,
    );
    anotarEvento(
      t.destino.id,
      {
        tipo: "cultivo_trasladado",
        gravedad: "info",
        mensaje: `Llega el cultivo «${t.cultivo.nombre}», trasladado desde «${t.origen.nombre}»`,
        datos: datosEvento,
      },
      t.cuando,
    );
    revalidar(t.cultivo.id, t.origen.id);
    revalidatePath(`/estaciones/${t.destino.id}`);
    revalidatePath("/");
    const juntos = companerosTras(t.destino.id);
    const agua = avisoAgua(t.cultivo, t.destino.id, t.destino.nombre);
    const hecho = `Trasladado a «${t.destino.nombre}».${agua ? ` ${agua}` : ""}${juntos ? ` ${tituloConvivencia(juntos)}. ${detalleConvivencia(juntos)}` : ""}`;
    if (t.cultivo.manda !== 1) {
      return bien(`${hecho} Allí comparte caja y no manda: las consignas siguen siendo las del cultivo que ya estaba.`);
    }
    const manda = " Allí manda en las consignas: sus cambios de fase programados se aplicarán a esa caja.";
    if (datos.get("consignas") !== "si") {
      return bien(`${hecho}${manda} Las consignas de «${t.destino.nombre}» no se han tocado.`);
    }
    // Se lleva el clima que tenía: las consignas de la caja de origen pasan a la nueva.
    const cajaOrigen = buscarEstacion(t.origen.id);
    const cajaDestino = buscarEstacion(t.destino.id);
    const llevadas =
      cajaOrigen && cajaDestino
        ? await llevarConsignas(cajaOrigen, cajaDestino, consignasPuestas(recolector().vivo(cajaOrigen.id)), {
            timeoutMs: TIMEOUT_PETICION_MS,
          })
        : ({ ok: false, motivo: "una de las dos cajas ya no está dada de alta" } as const);
    if (!llevadas.ok) {
      // El traslado ya está hecho: se dice como aviso, no como fallo.
      return bien(
        `${hecho}${manda} Pero no se han podido llevar las consignas: ${llevadas.motivo}. Ponlas a mano en el panel de «${t.destino.nombre}».`,
      );
    }
    recolector().anotarConsignas(t.destino.id, llevadas.nuevas);
    try {
      anotarCambioConsignas(t.destino.id, llevadas.anteriores, llevadas.nuevas);
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de consignas: ${(e as Error).message}`);
    }
    return bien(
      `${hecho}${manda} «${t.destino.nombre}» tiene ya las consignas de «${t.origen.nombre}»${
        llevadas.deMemoria ? " (las últimas que leyó la web: la caja no responde)" : ""
      }.`,
    );
  } catch (e) {
    return error(e, "No se pudo trasladar el cultivo.");
  }
}

/** Hace que un cultivo sea el que manda en las consignas de su caja. */
export async function mandar(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cultivo = hacerMandar(entero(datos, "id"));
    anotarEvento(cultivo.estacion_id, {
      tipo: "cultivo_manda",
      gravedad: "info",
      mensaje: `El cultivo «${cultivo.nombre}» pasa a mandar en las consignas de la caja`,
      datos: { cultivo: cultivo.id },
    });
    // Los demás cultivos de la caja también cambian (dejan de mandar).
    revalidatePath("/cultivos", "layout");
    revalidatePath(`/estaciones/${cultivo.estacion_id}`);
    return bien("Ahora manda este cultivo: sus cambios de fase programados se aplicarán a la caja.");
  } catch (e) {
    return error(e, "No se pudo cambiar el cultivo que manda.");
  }
}

/** Cambia cuántos cultivos caben a la vez en una caja. */
export async function plazas(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const estacionId = entero(datos, "estacion");
    const n = cambiarPlazas(estacionId, entero(datos, "plazas"));
    revalidar(undefined, estacionId);
    return bien(`La caja tiene ahora ${n} ${n === 1 ? "plaza" : "plazas"}.`);
  } catch (e) {
    return error(e, "No se pudieron cambiar las plazas.");
  }
}

/** `AAAA-MM-DD` del día siguiente (sin zona: es aritmética de calendario). */
function siguienteDia(fecha: string): string {
  const [a, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Cuánto fue una cosecha: el peso y lo contado con su unidad (sin cantidad, la unidad no cuenta). */
function medidaDelFormulario(datos: FormData): MedidaCosecha {
  const peso_g = leerGramos(datos.get("peso_g"));
  if (Number.isNaN(peso_g)) throw new CultivoInvalido("El peso tiene que ser un número de gramos.");
  const cantidad = leerGramos(datos.get("cantidad"));
  if (Number.isNaN(cantidad)) throw new CultivoInvalido("La cantidad tiene que ser un número.");
  const unidad = texto(datos, "unidad");
  return { peso_g, cantidad, unidad: cantidad !== null && esUnidadCosecha(unidad) ? unidad : null };
}

/** Los campos de una medida del cultivo (componentes/campos-medida.tsx); vacío si el formulario no los trae. */
function medidaCultivoDelFormulario(datos: FormData): CamposMedida {
  if (!datos.has("medida")) return {};
  const valor = leerGramos(datos.get("valor"));
  if (Number.isNaN(valor)) throw new CultivoInvalido("La medida tiene que ser un número, por ejemplo 12,5.");
  const elegida = texto(datos, "medida");
  return {
    medida: elegida === MEDIDA_OTRA ? texto(datos, "medida_nombre") : elegida,
    valor,
    unidad_medida: texto(datos, "unidad_medida"),
    ejemplar: texto(datos, "ejemplar"),
  };
}

export async function anotarEnDiario(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cultivoId = entero(datos, "cultivo");
    // Un hecho de una planta de colección (floración, trasplante, poda) es una nota con su etiqueta.
    const elegido = texto(datos, "tipo");
    const hecho = esHechoPlanta(elegido) ? elegido : null;
    const tipo = hecho ? "nota" : elegido;
    if (!esTipoAnotacion(tipo)) return mal("Elige el tipo de anotación.");
    const medida = medidaDelFormulario(datos);
    const cuando = texto(datos, "ts").trim();
    const ts = cuando ? leerFechaHora(cuando, zonaHoraria()) : undefined;
    if (Number.isNaN(ts)) return mal("La fecha y hora no es válida.");
    // La oleada solo cuenta en las cosechas; vacía o sin el campo (p. ej. sin JavaScript), la última.
    const pedida = tipo === "cosecha" ? texto(datos, "oleada").trim() : "";
    // Lo que no es un número entero lo rechaza `anotar`, con la palabra del tipo de cultivo.
    const oleada = pedida ? Number(pedida) : undefined;
    let etiquetas: string[];
    try {
      etiquetas = leerEtiquetas(texto(datos, "etiquetas"));
    } catch (e) {
      if (e instanceof EtiquetaInvalida) return mal(e.message);
      throw e;
    }
    const nota = hecho ? notaDeHecho(hecho, texto(datos, "texto"), etiquetas) : null;
    if (nota) etiquetas = nota.etiquetas;
    const fotos = await fotosDelFormulario(datos);
    // Las miniaturas que ha hecho el navegador (campo-fotos.tsx); sin JavaScript no hay.
    const miniaturas = await fotosDelFormulario(datos, "miniaturas");
    const anotacion = anotarConFotos(
      cultivoId,
      {
        tipo,
        texto: texto(datos, "texto"),
        ...medida,
        ...(tipo === "medida" ? medidaCultivoDelFormulario(datos) : {}),
        oleada,
        ts,
        etiquetas,
        ...(nota ?? {}),
      },
      fotos,
      undefined,
      miniaturas,
    );
    // Si es el hito de una salida de la fase en la que está (una cosecha, «primordios»…),
    // el cultivo pasa de fase (src/lib/transiciones.ts). Lo anotado queda aunque eso falle.
    let cambio: CambioDeFase | null = null;
    try {
      cambio = pasarPorHito(cultivoId, { ...anotacion, etiquetas }, zonaHoraria());
    } catch (e) {
      console.error(`[setops] No se pudo pasar de fase por la anotación ${anotacion.id}: ${(e as Error).message}`);
    }
    if (cambio) revalidatePath("/", "layout");
    else revalidar(cultivoId, buscarCultivo(cultivoId)?.estacion_id);
    return {
      ...bien(
      `${
        fotos.length === 0
          ? "Anotado en el diario."
          : `Anotado en el diario con ${fotos.length === 1 ? "1 foto" : `${fotos.length} fotos`}.`
      }${cambio ? ` ${textoCambio(cambio)}` : ""}`,
      ),
      id: anotacion.id,
    };
  } catch (e) {
    return error(e, "No se pudo guardar la anotación.");
  }
}

/**
 * Corrige una anotación del diario (src/lib/cultivos.ts, `editarAnotacion`): texto, fecha y
 * hora, peso y oleada (en las cosechas) y etiquetas, con las validaciones de anotar, y le
 * añade las fotos del campo `fotos` hasta el máximo contando las que ya tiene, en la misma
 * transacción (src/lib/fotos.ts, `editarAnotacionConFotos`). El tipo no cambia, las fotos
 * que tenía se borran una a una (`borrarFoto`) y no hace pasar de fase. Revalida el cultivo y su estación (el
 * rendimiento y las marcas de las gráficas cambian con el peso y la fecha). Con `volver`
 * (el panel derecho), vuelve a esa página con el aviso temporal.
 */
export async function editarAnotacionDiario(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  let cultivoId: number;
  let nuevas: number;
  try {
    const id = entero(datos, "id");
    if (!Number.isInteger(id)) return mal("Esa anotación no existe.");
    const medida = medidaDelFormulario(datos);
    // Vacío, sin el campo (un cambio de fase) o igual que estaba: la fecha no cambia. Así no
    // se pierden los segundos que el campo datetime-local no enseña.
    const cuando = texto(datos, "ts").trim();
    const zona = zonaHoraria();
    const antes = texto(datos, "ts_antes").trim();
    const ts = cuando && cuando !== antes ? leerFechaHora(cuando, zona) : undefined;
    if (Number.isNaN(ts)) return mal("La fecha y hora no es válida.");
    const pedida = texto(datos, "oleada").trim();
    let etiquetas: string[];
    try {
      etiquetas = leerEtiquetas(texto(datos, "etiquetas"));
    } catch (e) {
      if (e instanceof EtiquetaInvalida) return mal(e.message);
      throw e;
    }
    const fotos = await fotosDelFormulario(datos);
    // Las miniaturas que ha hecho el navegador (campo-fotos.tsx); sin JavaScript no hay.
    const miniaturas = await fotosDelFormulario(datos, "miniaturas");
    const anotacion = editarAnotacionConFotos(
      id,
      {
        texto: texto(datos, "texto"),
        ...medida,
        ...medidaCultivoDelFormulario(datos),
        oleada: pedida ? Number(pedida) : undefined,
        ts,
        etiquetas,
      },
      fotos,
      undefined,
      miniaturas,
    );
    if (!anotacion) return mal("Esa anotación ya no existe o está en la papelera.");
    cultivoId = anotacion.cultivo_id;
    nuevas = fotos.length;
  } catch (e) {
    return error(e, "No se pudo guardar la anotación.");
  }
  revalidar(cultivoId, buscarCultivo(cultivoId)?.estacion_id);
  const hecho =
    nuevas === 0
      ? "Anotación guardada."
      : `Anotación guardada con ${nuevas === 1 ? "1 foto nueva" : `${nuevas} fotos nuevas`}.`;
  const volver = texto(datos, "volver");
  if (volver) {
    await ponerAviso({ texto: hecho });
    redirect(rutaDeVuelta(volver));
  }
  return bien(hecho);
}

/**
 * Las fotos del campo `fotos` (un `<input type="file" multiple>` vacío manda un archivo sin
 * nombre y de cero bytes, que no cuenta). Qué son de verdad lo decide `validarFotos` por su
 * contenido: aquí no se mira ni el nombre ni el tipo que dice el navegador.
 */
async function fotosDelFormulario(datos: FormData, campo = "fotos"): Promise<ArchivoFoto[]> {
  const archivos = datos.getAll(campo).filter((v): v is File => typeof v !== "string" && v.size > 0);
  // Antes de leer ninguna: con más de la cuenta no hace falta cargarlas en memoria.
  if (archivos.length > MAX_FOTOS_POR_ANOTACION) {
    throw new CultivoInvalido(
      `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos: has elegido ${archivos.length}.`,
    );
  }
  return Promise.all(
    archivos.map(async (a) => ({ nombre: a.name, bytes: new Uint8Array(await a.arrayBuffer()) })),
  );
}

export async function borrarFoto(datos: FormData): Promise<void> {
  await exigirSesion();
  const cultivoId = eliminarFoto(entero(datos, "id"));
  if (cultivoId !== null) revalidar(cultivoId);
}

/**
 * Elige la foto de portada de un cultivo (la de su tarjeta, su resumen y su informe), o la
 * quita con `foto` vacío: vuelve a ser la más reciente. Un formulario con un botón, así que
 * funciona sin JavaScript; lo que pasa se dice con el aviso temporal.
 */
export async function ponerPortada(datos: FormData): Promise<void> {
  await exigirSesion();
  const cultivoId = entero(datos, "cultivo");
  const pedida = texto(datos, "foto").trim();
  try {
    elegirPortada(cultivoId, pedida ? entero(datos, "foto") : null);
  } catch (e) {
    if (!(e instanceof FotoInvalida)) throw e;
    await ponerAviso({ texto: e.message, error: true });
    return;
  }
  await ponerAviso({ texto: pedida ? "Foto de portada elegida." : "Sin portada elegida: sale la foto más reciente." });
  // La portada sale en la tarjeta del panel de inicio, además de en las páginas del cultivo.
  revalidatePath("/");
  revalidar(cultivoId, buscarCultivo(cultivoId)?.estacion_id);
}

/** Manda la anotación (con sus fotos) a la papelera, sin preguntar: el aviso que sale ofrece deshacerlo. */
export async function borrarAnotacion(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = entero(datos, "id");
  const cultivoId = eliminarAnotacion(id);
  if (cultivoId === null) return;
  await ponerAviso({ texto: TEXTOS_AVISO.anotacion.borrado, deshacer: { tipo: "anotacion", id } });
  revalidar(cultivoId, buscarCultivo(cultivoId)?.estacion_id);
}

/** Programa un perfil para la estación del cultivo en una fecha y hora (en SETOPS_TZ). */
export async function programarFase(_previo: EstadoCultivo | null, datos: FormData): Promise<EstadoCultivo> {
  await exigirSesion();
  try {
    const cultivoId = entero(datos, "cultivo");
    const perfil = texto(datos, "perfil");
    if (!perfil) return mal("Elige el perfil.");
    const cuando = leerFechaHora(datos.get("cuando"), zonaHoraria());
    if (Number.isNaN(cuando)) return mal("Pon la fecha y hora.");
    const aclimatar = leerPlan(texto(datos, "aclimatar_dias").trim(), texto(datos, "aclimatar_cada_h").trim());
    if (aclimatar === undefined) return mal(MENSAJE_PLAN_INVALIDO);
    const p = programar(cultivoId, { perfil, cuando, aclimatar });
    revalidar(cultivoId);
    return bien(`Programado: «${p.perfil_nombre}»${aclimatar ? `, poco a poco: ${textoPlan(aclimatar)}` : ""}.`);
  } catch (e) {
    return error(e, "No se pudo programar el cambio de fase.");
  }
}

/** Cancela un cambio de fase pendiente: va a la papelera, sin preguntar, y el aviso ofrece deshacerlo. */
export async function cancelarFase(datos: FormData): Promise<void> {
  await exigirSesion();
  const p = buscarProgramacion(entero(datos, "id"));
  if (!p) return;
  // Solo se cancela (y va a la papelera) lo que seguía pendiente.
  if (p.estado === "pendiente" && cancelarProgramacion(p.id)?.estado === "cancelada") {
    await ponerAviso({ texto: TEXTOS_AVISO.fase.borrado, deshacer: { tipo: "fase", id: p.id } });
  }
  revalidar(p.cultivo_id);
}
