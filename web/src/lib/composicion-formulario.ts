// El formulario «Qué conmuta cada salida» (Configuración → Instalación) sin React: de la
// composición de la estación (`GET /api/composicion`) a lo que enseña, de lo que se envía a
// lo que se pide a la placa, cómo se describe un cambio y qué se dice de cada error.

import {
  aparatoDe,
  cambioDeComposicion,
  cambioDeModelo,
  combinarModelo,
  esConmutador,
  funcionRegulable,
  funcionesDisponibles,
  llevaScd40,
  modeloDeEstacion,
  NOMBRES_CONMUTADOR,
  pidePwm,
  pidePwmDeFabrica,
  pinesLibres,
  tipoPin,
  usosPin,
  type AlcanceComposicion,
  type Composicion,
  type ModeloComposicion,
  type PinesSuelo,
  type SalidaModelo,
} from "@/lib/api-estacion/composicion";
import type { AparatoFrio } from "@/lib/api-estacion/frio";
import { esModeloClima, esModeloClima2, esSitioClima, type ModeloClima, type ModeloClima2 } from "@/lib/api-estacion/modelos-sensor";
import type { SegundoClimaModelo } from "@/lib/api-estacion/composicion";
import { PINES_ADC1, type IdSondaSuelo } from "@/lib/api-estacion/suelo";
import {
  CAPACIDADES,
  IDS_ACTUADOR,
  NOMBRES_ACTUADOR,
  esIdFijo,
  nombreSalida,
  type ComposicionEstacion,
  type Conmutador,
  type DetalleError,
  type FuncionSalida,
  type IdActuador,
} from "@/lib/api-estacion/tipos";
import { PIEZAS_CONMUTADOR, piezaConmutador, piezaDe } from "@/lib/componentes/catalogo";
// Solo el tipo: este módulo lo usan los formularios del navegador, que no pueden cargar la base.
import type { PiezaMontada } from "@/lib/composicion";

/** Opción del desplegable de una salida que no es una pieza del catálogo. */
export const SIN_DECLARAR = "sin_declarar";
/** Prefijo de la opción «lo guardado» cuando no corresponde a ninguna pieza del catálogo. */
const PREFIJO_TIPO = "tipo:";

/** Lo que el formulario lleva de una salida. */
export interface ValorSalida {
  /** Lo elegido en el desplegable: `sin_declarar`, el `id` de una pieza o `tipo:<conmutador>`. */
  opcion: string;
  conmutador: Conmutador;
  activoBajo: boolean;
}

export type ValoresComposicion = Record<IdActuador, ValorSalida>;

/** La opción del desplegable que corresponde a un conmutador con su polaridad. */
export function opcionDe(conmutador: Conmutador, activoBajo: boolean): string {
  if (conmutador === "sin_declarar") return SIN_DECLARAR;
  return piezaDe(conmutador, activoBajo)?.id ?? `${PREFIJO_TIPO}${conmutador}`;
}

export function valoresComposicionDesde(c: ComposicionEstacion): ValoresComposicion {
  return Object.fromEntries(
    IDS_ACTUADOR.map((id) => {
      const s = c.salidas[id];
      return [id, { opcion: opcionDe(s.conmutador, s.activo_bajo), conmutador: s.conmutador, activoBajo: s.activo_bajo }];
    }),
  ) as ValoresComposicion;
}

/**
 * Lo que pasa al elegir otra opción: una pieza fija el conmutador y propone su polaridad;
 * `sin_declarar` y lo guardado conservan la polaridad que había.
 */
export function elegirOpcion(actual: ValorSalida, opcion: string): ValorSalida {
  const pieza = piezaConmutador(opcion);
  if (pieza) return { opcion, conmutador: pieza.conmutador, activoBajo: pieza.activoBajo };
  if (opcion === SIN_DECLARAR) return { opcion, conmutador: "sin_declarar", activoBajo: actual.activoBajo };
  const tipo = opcion.startsWith(PREFIJO_TIPO) ? opcion.slice(PREFIJO_TIPO.length) : "";
  return esConmutador(tipo) ? { opcion, conmutador: tipo, activoBajo: actual.activoBajo } : actual;
}

/** Las opciones del desplegable de una salida: sin declarar, las piezas y, si hace falta, lo guardado. */
export function opcionesDe(guardado: ValorSalida): { valor: string; texto: string }[] {
  const opciones = [
    { valor: SIN_DECLARAR, texto: "Sin declarar" },
    ...PIEZAS_CONMUTADOR.map((p) => ({ valor: p.id, texto: p.nombre })),
  ];
  if (guardado.opcion.startsWith(PREFIJO_TIPO)) {
    opciones.push({
      valor: guardado.opcion,
      texto: `Lo guardado: ${NOMBRES_CONMUTADOR[guardado.conmutador]}, activo a nivel ${guardado.activoBajo ? "bajo" : "alto"}`,
    });
  }
  return opciones;
}

/**
 * Lee lo enviado: `conmutador_<id>` y la casilla `bajo_<id>` de cada salida. `null` si
 * falta un conmutador o no es uno de los conocidos.
 */
export function leerFormularioComposicion(datos: FormData): Composicion | null {
  const conmutadores = {} as Record<IdActuador, Conmutador>;
  for (const id of IDS_ACTUADOR) {
    const v = datos.get(`conmutador_${id}`);
    if (!esConmutador(v)) return null;
    conmutadores[id] = v;
  }
  return { conmutadores, activasBajo: IDS_ACTUADOR.filter((id) => datos.get(`bajo_${id}`) !== null) };
}

/** «relé, activo a nivel alto»: lo que dice una salida para la persona. */
export function textoSalida(conmutador: Conmutador, activoBajo: boolean): string {
  const pieza = piezaDe(conmutador, activoBajo);
  const polaridad = `activo a nivel ${activoBajo ? "bajo" : "alto"}`;
  if (conmutador === "sin_declarar") return `${NOMBRES_CONMUTADOR.sin_declarar} (${polaridad})`;
  return pieza ? `${pieza.nombre} (${polaridad})` : `${NOMBRES_CONMUTADOR[conmutador]} (${polaridad})`;
}

/** Cada salida que cambia, en una frase: «Ventilador: sin declarar (…) → Relé KY-019 (…)». */
export function describirCambiosComposicion(antes: Composicion, despues: Composicion): string[] {
  const cambio = cambioDeComposicion(antes, despues);
  if (!cambio) return [];
  return IDS_ACTUADOR.filter((id) => cambio.salidas[id]).map(
    (id) =>
      `${NOMBRES_ACTUADOR[id]}: ${textoSalida(antes.conmutadores[id], antes.activasBajo.includes(id))} → ${textoSalida(
        despues.conmutadores[id],
        despues.activasBajo.includes(id),
      )}`,
  );
}

/** Las salidas instaladas que no tienen declarado qué las conmuta, por su nombre. */
export function salidasSinDeclarar(c: ComposicionEstacion): string[] {
  return IDS_ACTUADOR.filter((id) => c.salidas[id].instalada && c.salidas[id].conmutador === "sin_declarar").map(
    (id) => NOMBRES_ACTUADOR[id],
  );
}

/**
 * Texto para la persona de un error al cambiar la composición, por su `codigo`
 * (docs/api.md). `mensajeEstacion` es el `mensaje` que manda la estación, de respaldo.
 */
export function mensajeErrorComposicion(codigo: string, mensajeEstacion: string): string {
  switch (codigo) {
    case "composicion_protegida":
      return (
        "Esta estación no tiene contraseña de actualización, así que no deja cambiar qué conmuta cada salida " +
        "por la red. Ponle una en su portal de configuración. No se ha cambiado nada."
      );
    case "composicion_invalida":
      return `La estación no ha aceptado la composición: ${mensajeEstacion}. No se ha cambiado nada.`;
    case "no_autorizado":
      return `No se ha cambiado nada: ${mensajeEstacion}.`;
    case "tiempo_agotado":
      return (
        "La estación no ha respondido a tiempo y no se sabe si ha guardado el cambio. Si lo guardó, se está " +
        "reiniciando: espera unos segundos y mira aquí qué tiene declarado cada salida."
      );
    case "sin_conexion":
      return "No se puede conectar con la estación; no se ha cambiado nada.";
    case "ocupado":
      return "La estación está ocupada (arrancando o atendiendo otra petición). No se ha cambiado nada; reinténtalo en unos segundos.";
    default:
      return `No se ha podido cambiar la composición: ${mensajeEstacion}. La estación sigue con la que tenía.`;
  }
}

// ---------------------------------------------------------------------------------------------
// La subsección «Placa y composición» entera (capacidades `composicion_pines` y `salidas_extra`): cada
// salida con su carga del catálogo, su conmutador, su polaridad, su pin y su pulso; las
// añadidas, que se pueden desmontar o quitar; los pines de los sensores; y una salida nueva.
// Con un firmware sin esas capacidades, lo mismo sin pines ni salidas añadidas.
// ---------------------------------------------------------------------------------------------

/** Lo que el formulario lleva de cada salida, además del conmutador y la polaridad. */
export interface ValorSalidaCompleta extends ValorSalida {
  id: string;
  funcion: FuncionSalida;
  fija: boolean;
  pin: number;
  pinPulso: number | null;
  instalada: boolean;
  /** Pide regularse por PWM (solo cuenta en las funciones regulables). */
  pidePwm: boolean;
  /** Una luz que calienta la caja. */
  calienta: boolean;
  /** Qué aparato de frío es (solo cuenta en los de frío). */
  aparato: AparatoFrio;
  /** Quitar esta salida añadida. */
  quitar: boolean;
  /** Pieza del catálogo de la carga (`""` sin decir). */
  carga: string;
  /** Marca y modelo, a mano. */
  modelo: string;
}

/** La salida nueva que se está añadiendo (con `id` vacío, ninguna). */
export interface ValorSalidaNueva extends ValorSalida {
  id: string;
  funcion: string;
  pin: number | null;
  carga: string;
  /** `null`: lo de fábrica de su función. */
  pidePwm: boolean | null;
  calienta: boolean;
  aparato: AparatoFrio;
}

export interface ValoresCompletos {
  salidas: ValorSalidaCompleta[];
  deposito: number;
  sustrato: number;
  sda: number;
  scl: number;
  /** El GPIO de cada sonda de humedad del suelo; `null`, no la lleva. Sin la capacidad `suelo`, falta. */
  suelo?: PinesSuelo;
  /** El GPIO del flotador de la bandeja del riego; `null`, no lo lleva. Sin la capacidad `riego`, falta. */
  bandeja?: number | null;
  /** El modelo del sensor de temperatura y humedad. Sin la capacidad `modelos_sensor`, falta. */
  modeloClima?: ModeloClima;
  /** El segundo sensor de temperatura y humedad. Sin la capacidad `clima_2`, falta. */
  clima2?: SegundoClimaModelo;
  nueva: ValorSalidaNueva;
  /**
   * La estación deja declarar piezas que no lleva (capacidad `piezas_ausentes`): cada una de
   * las cuatro salidas de siempre tiene su casilla «instalada» y el SCD40 la suya (`scd40`).
   */
  ausentes: boolean;
  /** La caja lleva el sensor de CO₂ (SCD40). Sin `ausentes`, siempre `true`. */
  scd40: boolean;
}

/** Si la función elegida para una salida se puede regular por PWM, y si lo pide de entrada. */
export function regulacionDe(funcion: string): { regulable: boolean; deFabrica: boolean } {
  return { regulable: funcionRegulable(funcion), deFabrica: pidePwmDeFabrica(funcion) };
}

export const NUEVA_VACIA: ValorSalidaNueva = {
  id: "",
  funcion: "humedad",
  pin: null,
  carga: "",
  opcion: SIN_DECLARAR,
  conmutador: "sin_declarar",
  activoBajo: false,
  pidePwm: null,
  calienta: false,
  aparato: "compresor",
};

export function valoresCompletosDesde(c: ComposicionEstacion, piezas: readonly PiezaMontada[] = []): ValoresCompletos {
  const m = modeloDeEstacion(c);
  const de = new Map<string, Partial<Record<PiezaMontada["rol"], PiezaMontada>>>();
  for (const p of piezas) de.set(p.elemento, { ...de.get(p.elemento), [p.rol]: p });
  return {
    salidas: m.salidas.map((s) => {
      const p = de.get(s.id);
      const conmutadorPieza = p?.conmutador?.pieza ? piezaConmutador(p.conmutador.pieza) : undefined;
      // La pieza del conmutador guardada en la web, si sigue diciendo lo mismo que la placa.
      const opcion =
        conmutadorPieza && conmutadorPieza.conmutador === s.conmutador && conmutadorPieza.activoBajo === s.activoBajo
          ? conmutadorPieza.id
          : opcionDe(s.conmutador, s.activoBajo);
      return {
        id: s.id,
        funcion: s.funcion,
        fija: esIdFijo(s.id),
        opcion,
        conmutador: s.conmutador,
        activoBajo: s.activoBajo,
        pin: s.pin,
        pinPulso: s.pinPulso,
        instalada: s.instalada,
        pidePwm: pidePwm(s),
        calienta: s.calienta ?? false,
        aparato: aparatoDe(s.aparato),
        quitar: false,
        carga: p?.carga?.pieza ?? "",
        modelo: p?.carga?.modelo ?? "",
      };
    }),
    deposito: m.deposito,
    sustrato: m.sustrato,
    sda: m.sda,
    scl: m.scl,
    ...(m.suelo ? { suelo: { ...m.suelo } } : {}),
    ...(m.bandeja !== undefined ? { bandeja: m.bandeja } : {}),
    ...(m.modeloClima ? { modeloClima: m.modeloClima } : {}),
    ...(m.clima2 ? { clima2: { ...m.clima2 } } : {}),
    nueva: { ...NUEVA_VACIA },
    ausentes: m.piezasAusentes === true,
    scd40: llevaScd40(m),
  };
}

/** `pidePwm`, `calienta` y `aparato` de lo editado, solo donde significan algo. */
function propiosDe(s: { funcion: string; pidePwm: boolean | null; calienta: boolean; aparato: AparatoFrio }): Pick<SalidaModelo, "pidePwm" | "calienta" | "aparato"> {
  return {
    ...(funcionRegulable(s.funcion) && s.pidePwm !== null ? { pidePwm: s.pidePwm } : {}),
    ...(s.funcion === "luz" ? { calienta: s.calienta } : {}),
    ...(s.funcion === "frio" ? { aparato: s.aparato } : {}),
  };
}

/** El modelo que piden los valores: sin las que se quitan y con la nueva, si tiene id. */
export function modeloDeValores(v: ValoresCompletos): ModeloComposicion {
  const salidas: SalidaModelo[] = v.salidas
    .filter((s) => !s.quitar)
    .map((s) => ({
      id: s.id,
      funcion: s.funcion,
      conmutador: s.conmutador,
      activoBajo: s.activoBajo,
      pin: s.pin,
      pinPulso: s.funcion === "humedad" ? s.pinPulso : null,
      instalada: s.instalada,
      ...propiosDe(s),
    }));
  if (v.nueva.id.trim() !== "") {
    salidas.push({
      id: v.nueva.id.trim(),
      funcion: v.nueva.funcion,
      conmutador: v.nueva.conmutador,
      activoBajo: v.nueva.activoBajo,
      pin: v.nueva.pin ?? -1,
      pinPulso: null,
      instalada: true,
      ...propiosDe(v.nueva),
    });
  }
  return {
    salidas,
    deposito: v.deposito,
    sustrato: v.sustrato,
    sda: v.sda,
    scl: v.scl,
    ...(v.ausentes ? { piezasAusentes: true, scd40Instalado: v.scd40 } : {}),
    ...(v.suelo ? { suelo: { ...v.suelo } } : {}),
    ...(v.bandeja !== undefined ? { bandeja: v.bandeja } : {}),
    ...(v.modeloClima ? { modeloClima: v.modeloClima } : {}),
    ...(v.clima2 ? { clima2: { ...v.clima2 } } : {}),
  };
}

/**
 * Una de las cuatro salidas de siempre que la caja no lleva, en una estación que deja
 * declararlo: no usa su pin y sus campos (qué la conmuta, polaridad, carga, GPIO y pulso) no
 * se enseñan.
 */
export function salidaAusente(v: Pick<ValoresCompletos, "ausentes">, s: Pick<ValorSalidaCompleta, "fija" | "instalada">): boolean {
  return v.ausentes && s.fija && !s.instalada;
}

/** La caja, tal como se está editando, lleva bomba de riego (montada, o la que se está añadiendo). */
export function valoresConRiego(v: ValoresCompletos): boolean {
  return v.salidas.some((s) => s.funcion === "riego" && s.instalada && !s.quitar) || (v.nueva.id.trim() !== "" && v.nueva.funcion === "riego");
}

/**
 * El cambio monta una válvula de CO₂ que no estaba montada (nueva, o una que estaba sin instalar):
 * hay que aceptar su aviso de seguridad.
 */
export function montaCo2(antes: Pick<ModeloComposicion, "salidas">, despues: Pick<ModeloComposicion, "salidas">): boolean {
  const lleva = (m: Pick<ModeloComposicion, "salidas">) => m.salidas.some((s) => s.funcion === "co2" && s.instalada);
  return lleva(despues) && !lleva(antes);
}

/** Lo que la web guarda de cada salida que queda: su carga y la pieza de su conmutador. */
export interface PiezaDelFormulario {
  elemento: string;
  rol: "carga" | "conmutador";
  pieza: string | null;
  modelo?: string | null;
}

/** Qué partes ofrece el formulario, según las capacidades de la estación. */
export function alcanceDe(
  capacidades: readonly string[] | null | undefined,
  c?: (Pick<ComposicionEstacion, "funciones" | "sensores"> & Partial<Pick<ComposicionEstacion, "salidas">>) | null,
  depositoSensor?: boolean,
): AlcanceComposicion {
  const caps = capacidades ?? [];
  return {
    pines: caps.includes(CAPACIDADES.composicion_pines),
    extras: caps.includes(CAPACIDADES.salidas_extra),
    funciones: funcionesDisponibles(caps, c),
    // Lo anuncia la capacidad o la propia composición, que con ella trae `sensores.scd40` (las
    // capacidades guardadas pueden ser de antes de actualizar el firmware).
    ...(caps.includes(CAPACIDADES.piezas_ausentes) || c?.sensores?.scd40 !== undefined ? { ausentes: true } : {}),
    ...(caps.includes(CAPACIDADES.luz_regulable) || c?.salidas?.ventilador?.pide_pwm !== undefined ? { regulables: true } : {}),
    // Los pines de las sondas de suelo los trae la propia composición, aunque no lleve ninguna.
    ...(c?.sensores?.suelo_1 !== undefined ? { suelo: true } : {}),
    // Y el del flotador de la bandeja, igual.
    ...(c?.sensores?.bandeja !== undefined ? { riego: true } : {}),
    // Y el modelo del sensor de temperatura y humedad, si es de los que esta web conoce.
    ...(esModeloClima(c?.sensores?.sht45?.modelo) ? { modelos: true } : {}),
    // Y el segundo sensor de clima, que con la capacidad `clima_2` viene siempre.
    ...(c?.sensores?.clima_2 !== undefined ? { clima2: true } : {}),
    // La bomba de rellenado exige el flotador: solo se comprueba si se sabe el ajuste.
    ...(depositoSensor !== undefined ? { depositoSensor } : {}),
  };
}

/**
 * Lo que la estación rechazaría de los valores, con los motivos del firmware: se comprueba lo
 * que se le va a mandar (`cambioDeModelo`) contra lo que tiene (`combinarModelo`).
 */
export function erroresDeValores(actual: ModeloComposicion, v: ValoresCompletos, alcance: AlcanceComposicion): DetalleError[] {
  const errores: DetalleError[] = [];
  const nueva = v.nueva.id.trim();
  if (nueva) {
    if (v.salidas.some((s) => s.id === nueva)) errores.push({ campo: `salidas.${nueva}`, motivo: "ya hay una salida con ese id" });
    if (v.nueva.pin === null) errores.push({ campo: `salidas.${nueva}.pin`, motivo: "elige su GPIO" });
  }
  if (errores.length > 0) return errores;
  const cambio = cambioDeModelo(actual, modeloDeValores(v));
  if (!cambio) return [];
  const r = combinarModelo(actual, cambio, alcance);
  return r.ok ? [] : r.detalles;
}

/**
 * Los GPIO que se pueden elegir para un elemento: el suyo, los libres que da la placa
 * (`GET /api/placa`, o los que deja la composición guardada) y los que suelta lo editado, sin
 * los que ya usa otra cosa en lo editado.
 */
export function pinesElegibles(
  propio: number | null,
  actual: ModeloComposicion,
  v: ValoresCompletos,
  libresPlaca?: readonly number[] | null,
): number[] {
  const deseado = modeloDeValores(v);
  const usados = new Set(usosPin(deseado).map((u) => u.pin));
  if (propio !== null) usados.delete(propio);
  const candidatos = new Set<number>([...(libresPlaca ?? pinesLibres(actual)), ...usosPin(actual).map((u) => u.pin)]);
  if (propio !== null) candidatos.add(propio);
  return [...candidatos].filter((p) => !usados.has(p) && tipoPin(p) === "libre").sort((a, b) => a - b);
}

/**
 * Los GPIO para una sonda de humedad del suelo: los del ADC1 que no usa otra cosa en lo editado.
 * No salen de `pines.libres_salida` de la placa, que no cuenta los de solo entrada.
 */
export function pinesElegiblesSuelo(propio: number | null, v: ValoresCompletos): number[] {
  const usados = new Set(usosPin(modeloDeValores(v)).map((u) => u.pin));
  if (propio !== null) usados.delete(propio);
  return PINES_ADC1.filter((p) => !usados.has(p));
}

function pinDe(datos: FormData, nombre: string): number | undefined {
  const v = datos.get(nombre);
  if (typeof v !== "string" || !/^\d{1,2}$/.test(v)) return undefined;
  return Number(v);
}

function sueloDe(datos: FormData, id: IdSondaSuelo, actual: PinesSuelo): number | null {
  const nombre = `pin_${id}`;
  return datos.get(nombre) === "" ? null : (pinDe(datos, nombre) ?? actual[id]);
}

/** Lo enviado en el formulario completo: el modelo pedido y las piezas, sobre lo que hay. */
export interface FormularioCompletoLeido {
  modelo: ModeloComposicion;
  piezas: PiezaDelFormulario[];
}

/**
 * Lee el formulario de la subsección «Placa y composición» sobre lo que tiene la estación (`actual`):
 * lo que no venga se queda como está. Por salida, `conmutador_<id>` y `bajo_<id>` (como el
 * formulario de antes) y, si vienen, `pieza_<id>`, `carga_<id>`, `modelo_<id>`, `pin_<id>`,
 * `pulso_<id>` (vacío = sin pulso), `instalada_<id>` y `quitar_<id>`; `pin_deposito`,
 * `pin_sustrato`, `pin_sda`, `pin_scl`, `pin_suelo_1`, `pin_suelo_2` y `pin_bandeja` (vacío = no la lleva);
 * `modelo_clima`, el del sensor de temperatura y humedad; `clima_2_modelo` (vacío = no lo lleva) y
 * `clima_2_sitio`, el segundo; y la nueva en `nueva_id`, `nueva_funcion`,
 * `nueva_pin`, `nueva_carga`, `nueva_pieza` y `nueva_conmutador`. `null` si un conmutador no
 * o el modelo del sensor no es de los conocidos. `pide_pwm_<id>` y `calienta_<id>` (y `nueva_pide_pwm` y
 * `nueva_calienta`) se leen solo si viene su `hay_…`; `aparato_<id>` y `nueva_aparato`, solo en las de frío.
 *
 * Una casilla sin marcar no se envía, así que `instalada_<id>` solo se lee si el formulario
 * dice que la lleva: con `pin_<id>` (las añadidas) o con `hay_instalada_<id>` (las cuatro de
 * siempre, que al desmarcarse dejan de enseñar su pin). Las de siempre y el SCD40
 * (`hay_scd40` y `scd40_instalado`), solo si la estación deja declararlos ausentes
 * (`actual.piezasAusentes`).
 */
export function leerFormularioCompleto(datos: FormData, actual: ModeloComposicion): FormularioCompletoLeido | null {
  const piezas: PiezaDelFormulario[] = [];
  const salidas: SalidaModelo[] = [];
  const modeloClima = datos.get("modelo_clima");
  if (modeloClima !== null && !esModeloClima(modeloClima)) return null;
  // El segundo sensor: `clima_2_modelo` vacío es «No lleva» (guarda el modelo y el sitio que tenía).
  let clima2 = actual.clima2;
  if (actual.clima2 && datos.has("clima_2_modelo")) {
    const modelo2 = datos.get("clima_2_modelo");
    const sitio = datos.get("clima_2_sitio") ?? actual.clima2.sitio;
    if (modelo2 !== "" && !esModeloClima2(modelo2)) return null;
    if (!esSitioClima(sitio)) return null;
    clima2 = modelo2 === "" ? { ...actual.clima2, instalado: false } : { instalado: true, modelo: modelo2 as ModeloClima2, sitio };
  }
  for (const s of actual.salidas) {
    if (datos.get(`quitar_${s.id}`) !== null && !esIdFijo(s.id)) continue;
    const enviado = datos.has(`conmutador_${s.id}`);
    const conmutador = enviado ? datos.get(`conmutador_${s.id}`) : s.conmutador;
    if (!esConmutador(conmutador)) return null;
    const pulso = datos.get(`pulso_${s.id}`);
    salidas.push({
      ...s,
      conmutador,
      activoBajo: enviado ? datos.get(`bajo_${s.id}`) !== null : s.activoBajo,
      pin: pinDe(datos, `pin_${s.id}`) ?? s.pin,
      pinPulso: pulso === "" ? null : (pinDe(datos, `pulso_${s.id}`) ?? s.pinPulso),
      instalada: (
        esIdFijo(s.id) ? actual.piezasAusentes === true && datos.has(`hay_instalada_${s.id}`) : datos.has(`pin_${s.id}`)
      )
        ? datos.get(`instalada_${s.id}`) !== null
        : s.instalada,
      ...(datos.has(`hay_pide_pwm_${s.id}`) ? { pidePwm: datos.has(`pide_pwm_${s.id}`) } : {}),
      ...(datos.has(`hay_calienta_${s.id}`) ? { calienta: datos.has(`calienta_${s.id}`) } : {}),
      ...(s.funcion === "frio" && datos.has(`aparato_${s.id}`) ? { aparato: aparatoDe(datos.get(`aparato_${s.id}`)) } : {}),
    });
    const carga = datos.get(`carga_${s.id}`);
    if (typeof carga === "string") {
      const modelo = datos.get(`modelo_${s.id}`);
      piezas.push({ elemento: s.id, rol: "carga", pieza: carga || null, modelo: typeof modelo === "string" ? modelo : null });
    }
    const pieza = datos.get(`pieza_${s.id}`);
    if (typeof pieza === "string") piezas.push({ elemento: s.id, rol: "conmutador", pieza: piezaConmutador(pieza) ? pieza : null });
  }
  const id = String(datos.get("nueva_id") ?? "").trim();
  if (id) {
    const conmutador = datos.get("nueva_conmutador") ?? "sin_declarar";
    if (!esConmutador(conmutador)) return null;
    salidas.push({
      id,
      funcion: String(datos.get("nueva_funcion") ?? ""),
      conmutador,
      activoBajo: datos.get("nueva_bajo") !== null,
      pin: pinDe(datos, "nueva_pin") ?? -1,
      pinPulso: null,
      instalada: true,
      ...(datos.has("hay_nueva_pide_pwm") ? { pidePwm: datos.has("nueva_pide_pwm") } : {}),
      ...(datos.has("hay_nueva_calienta") ? { calienta: datos.has("nueva_calienta") } : {}),
      ...(datos.get("nueva_funcion") === "frio" ? { aparato: aparatoDe(datos.get("nueva_aparato")) } : {}),
    });
    const carga = String(datos.get("nueva_carga") ?? "");
    const pieza = String(datos.get("nueva_pieza") ?? "");
    piezas.push({ elemento: id, rol: "carga", pieza: carga || null, modelo: null });
    piezas.push({ elemento: id, rol: "conmutador", pieza: piezaConmutador(pieza) ? pieza : null });
  }
  return {
    modelo: {
      salidas,
      deposito: pinDe(datos, "pin_deposito") ?? actual.deposito,
      sustrato: pinDe(datos, "pin_sustrato") ?? actual.sustrato,
      sda: pinDe(datos, "pin_sda") ?? actual.sda,
      scl: pinDe(datos, "pin_scl") ?? actual.scl,
      ...(actual.piezasAusentes
        ? {
            piezasAusentes: true,
            scd40Instalado: datos.has("hay_scd40") ? datos.get("scd40_instalado") !== null : llevaScd40(actual),
          }
        : {}),
      ...(actual.suelo ? { suelo: { suelo_1: sueloDe(datos, "suelo_1", actual.suelo), suelo_2: sueloDe(datos, "suelo_2", actual.suelo) } } : {}),
      ...(actual.bandeja !== undefined
        ? { bandeja: datos.get("pin_bandeja") === "" ? null : (pinDe(datos, "pin_bandeja") ?? actual.bandeja) }
        : {}),
      ...(actual.modeloClima ? { modeloClima: modeloClima ?? actual.modeloClima } : {}),
      ...(clima2 ? { clima2 } : {}),
    },
    piezas,
  };
}

/** Texto de un error de la validación espejo, para la persona: «Atomizador C, GPIO: …». */
export function textoDetalle(d: DetalleError): string {
  const m = /^salidas\.([^.]+)(?:\.(.+))?$/.exec(d.campo);
  if (m) {
    const nombresCampo: Record<string, string> = {
      pin: "GPIO",
      pin_pulso: "GPIO del pulso",
      funcion: "función",
      pide_pwm: "regular por PWM",
      calienta: "foco que calienta",
      aparato: "tipo de aparato",
    };
    const campo = m[2] && (nombresCampo[m[2]] ?? m[2]);
    return `${nombreSalida(m[1])}${campo ? `, ${campo}` : ""}: ${d.motivo}`;
  }
  const nombres: Record<string, string> = {
    "sensores.deposito.pin": "Flotador del depósito",
    "sensores.sustrato.pin": "Sonda del sustrato",
    "sensores.suelo_1.pin": "Sonda de humedad del suelo 1",
    "sensores.suelo_2.pin": "Sonda de humedad del suelo 2",
    "sensores.bandeja.pin": "Flotador de la bandeja del riego",
    "sensores.sht45.modelo": "Modelo del sensor de temperatura y humedad",
    "sensores.clima_2.modelo": "Segundo sensor de temperatura y humedad",
    "sensores.clima_2.sitio": "Segundo sensor de temperatura y humedad, dónde está",
    "sensores.clima_2.instalado": "Segundo sensor de temperatura y humedad",
    "sensores.scd40.instalado": "Sensor de CO₂ (SCD40)",
    "i2c.sda": "SDA del bus I²C",
    "i2c.scl": "SCL del bus I²C",
    salidas: "Salidas",
  };
  // El reparto de los canales PWM, con los nombres de las salidas y no con el campo de la API.
  const pwm = /^como mucho (\d+) salidas reguladas por PWM, y lo piden (\d+) \(([^)]+)\)/.exec(d.motivo);
  if (d.campo === "salidas" && pwm) {
    const ids = pwm[3].split(", ").map((id) => nombreSalida(id));
    return `Salidas: la placa regula ${pwm[1]} por PWM como mucho y lo piden ${pwm[2]} (${ids.join(", ")}): quita «Regular por PWM» en las que no haga falta.`;
  }
  return `${nombres[d.campo] ?? d.campo}: ${d.motivo}`;
}
