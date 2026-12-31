// Qué está haciendo cada salida de la caja y por qué, en una frase: «Nebulizando desde
// hace 40 s: la humedad (82 %) está por debajo de 85 %». Sale del motivo que manda el
// firmware (docs/api.md, «Motivos»), de las lecturas de control y de las consignas.
// Función pura: no lee nada ni pide nada a la placa. Sin consignas leídas no cita umbrales.

import { duracion } from "./duracion";
import { maximoDe as maximoQueVentila, minimoCo2, regula, type MagnitudConMaximo } from "./api-estacion/consignas";
import { HISTERESIS_CORTE_LUZ_C, LUZ_REGULABLE_DE_FABRICA, luzDeSalida, textoMinuto } from "./api-estacion/funciones";
import { CO2_DUDOSO_PPM, CO2_TECHO_PPM, textoCausaCo2 } from "./api-estacion/co2";
import { restoDeLuz } from "./api-estacion/luces-a-mano";
import { textoCausaBloqueo } from "./api-estacion/rellenado";
import { FRIO_MINIMO_ENCENDIDO_S, FRIO_SUELO_C } from "./api-estacion/frio";
import { textoCausaRiego, textoSondaRiego } from "./api-estacion/riego";
import {
  esFalloDeBus,
  HISTERESIS_TECHO_MANUAL_C,
  MOTIVO_CALENTANDO,
  MOTIVO_CO2_BAJO,
  MOTIVO_EXTERIOR_NO_AYUDA,
  MOTIVO_LECTURA_DUDOSA,
  MOTIVO_SENSORES_EN_DESACUERDO,
  MOTIVO_MINIMO_COMPRESOR,
  MOTIVO_SIN_EXTRACCION,
  MOTIVO_SIN_LUZ,
  MOTIVO_TEMPERATURA_MINIMA,
  MOTIVO_VENTILANDO,
  ORIGEN_HUMEDAD_MAXIMA,
  ORIGEN_TEMPERATURA_MAXIMA,
  TEMPERATURA_TECHO_MANUAL_C,
  type Consignas,
  type EstadoActuador,
  type EstadoAireExterior,
  type EstadoAutoajuste,
  type EstadoEstacion,
  type EstadoRellenado,
  type EstadoCo2,
  type EstadoRiego,
  type FalloSensor,
  type FuncionesEstacion,
  type HoraPlaca,
  type LucesAMano,
  type NivelDeposito,
  type Pausa,
  type Prueba,
} from "./api-estacion/tipos";

/** El reposo tras cada ráfaga con el autoajuste y el reposo a 0 (docs/api.md). */
export const REPOSO_AUTOAJUSTE_S = 60;

/**
 * Cómo pintar la frase: `activo`, la salida trabaja; `normal`, parada porque no hace
 * falta; `alerta`, parada por una salvaguarda (tiempo máximo, sin efecto, sin agua, sensor caído);
 * `detenido`, parada a propósito (pausa, fuera de servicio, prueba, sin lazo o con él apagado, no instalada).
 */
export type TonoExplicacion = "activo" | "normal" | "alerta" | "detenido";

export interface Explicacion {
  frase: string;
  tono: TonoExplicacion;
}

/** Lo que hace falta del estado de la caja, aparte del propio actuador. */
export interface ContextoExplicacion {
  control: EstadoEstacion["control"];
  /** `null` o ausentes si aún no se han leído: entonces la frase no cita umbrales. */
  consignas?: Consignas | null;
  pausa?: Pausa;
  prueba?: Prueba;
  fallos?: FalloSensor[];
  /**
   * Los parámetros de `/api/funciones` (horario de la luz, recirculación, bomba), si se han
   * leído: entonces las frases de esas salidas citan horas y tiempos.
   */
  funciones?: FuncionesEstacion | null;
  /** El grupo `luces_a_mano` del estado, si viene. */
  lucesAMano?: LucesAMano;
  /** El grupo `rellenado` del estado (la bomba), si viene. */
  rellenado?: EstadoRellenado;
  /** El grupo `riego` del estado, si viene. */
  riego?: EstadoRiego;
  /** El grupo `co2` del estado (la válvula de CO₂), si viene. */
  co2?: EstadoCo2;
  /** El grupo `hora` del estado, si viene. */
  hora?: HoraPlaca;
  /** El flotador del depósito (`sensores.deposito`), si viene. */
  deposito?: NivelDeposito;
  /** El autoajuste de la ráfaga (grupo `autoajuste`), si viene. */
  autoajuste?: EstadoAutoajuste;
  /**
   * La caja se declaró sin sensor de CO₂ (`sensores.scd40.instalado: false`, firmware 0.31.0):
   * el ventilador solo hace la renovación periódica y sus frases no hablan del CO₂.
   */
  sinCo2?: boolean;
  /**
   * La caja lleva deshumidificador y seca sin ventilar (`secado.orden: "solo_secar"`): la extracción
   * no mira la humedad máxima y sus frases no la citan.
   */
  soloSeca?: boolean;
  /** Lo mismo con el aparato de frío (`frio.orden: "solo_enfriar"`) y la temperatura máxima. */
  soloEnfria?: boolean;
  /**
   * Lo que la caja ha comparado con el aire de fuera (grupo `aire_exterior`, capacidad
   * `aire_exterior`) y la temperatura que mide fuera, si vienen: con ellos la frase de
   * `exterior_no_ayuda` cita las cifras.
   */
  aireExterior?: EstadoAireExterior;
  temperaturaExterior_c?: number | null;
  /**
   * Lo que mide el segundo sensor de clima dentro de la caja, si la caja frena con él (grupo
   * `desacuerdo_clima`, capacidad `desacuerdo_clima`): con ello la frase de `sensores_en_desacuerdo`
   * cita las dos lecturas.
   */
  segundoEnCaja?: { humedad_pct: number | null; temperatura_c: number | null };
  /** La caja lleva deshumidificador, o aparato de frío, montado: es quien baja ese máximo si ventilar no ayuda. */
  conSecado?: boolean;
  conFrio?: boolean;
  /**
   * La ráfaga y el reposo de la niebla de los ajustes de la caja (capacidad `rafagas_caja`), si se
   * han leído. En un firmware anterior van en las consignas (`humedad.rafaga_s` y `reposo_s`).
   */
  rafagaCaja?: RafagaNiebla | null;
}

/** La ráfaga y el reposo de la niebla, vengan de los ajustes o de las consignas. */
export interface RafagaNiebla {
  rafaga_s: number;
  reposo_s: number;
}

/** La ráfaga y el reposo de unos ajustes, si los traen (capacidad `rafagas_caja`). */
export function rafagaDeAjustes(
  a: { atomizadores_rafaga_s?: number; atomizadores_reposo_s?: number } | null | undefined,
): RafagaNiebla | null {
  if (a?.atomizadores_rafaga_s === undefined || a.atomizadores_reposo_s === undefined) return null;
  return { rafaga_s: a.atomizadores_rafaga_s, reposo_s: a.atomizadores_reposo_s };
}

/** La ráfaga y el reposo con los que nebuliza la caja: los de sus ajustes o, si no, los de las consignas. */
function rafagaNiebla(ctx: ContextoExplicacion): Partial<RafagaNiebla> {
  if (ctx.rafagaCaja) return ctx.rafagaCaja;
  const h = ctx.consignas?.humedad;
  return { rafaga_s: h?.rafaga_s, reposo_s: h?.reposo_s };
}

/** Lo que hace falta del estado para el contexto de las frases (todo menos las consignas). */
export function contextoDe(
  estado: Pick<EstadoEstacion, "control" | "pausa" | "prueba" | "fallos" | "rellenado" | "riego" | "co2" | "hora" | "sensores" | "autoajuste"> &
    Partial<Pick<EstadoEstacion, "actuadores" | "luces_a_mano" | "aire_exterior" | "desacuerdo_clima">>,
  consignas?: Consignas | null,
  funciones?: FuncionesEstacion | null,
): ContextoExplicacion {
  return {
    control: estado.control,
    consignas,
    pausa: estado.pausa,
    prueba: estado.prueba,
    fallos: estado.fallos,
    funciones,
    ...(estado.luces_a_mano ? { lucesAMano: estado.luces_a_mano } : {}),
    ...(estado.rellenado ? { rellenado: estado.rellenado } : {}),
    ...(estado.riego ? { riego: estado.riego } : {}),
    ...(estado.co2 ? { co2: estado.co2 } : {}),
    ...(estado.hora ? { hora: estado.hora } : {}),
    ...(estado.sensores.deposito ? { deposito: estado.sensores.deposito } : {}),
    ...(estado.autoajuste ? { autoajuste: estado.autoajuste } : {}),
    ...(estado.sensores.scd40?.instalado === false ? { sinCo2: true } : {}),
    ...(funciones?.secado?.orden === "solo_secar" && Object.values(estado.actuadores ?? {}).some((a) => a.funcion === "secado" && a.instalado)
      ? { soloSeca: true }
      : {}),
    ...(funciones?.frio?.orden === "solo_enfriar" && Object.values(estado.actuadores ?? {}).some((a) => a.funcion === "frio" && a.instalado)
      ? { soloEnfria: true }
      : {}),
    ...(estado.aire_exterior
      ? { aireExterior: estado.aire_exterior, temperaturaExterior_c: estado.sensores.clima_2?.ok ? estado.sensores.clima_2.temperatura_c : null }
      : {}),
    ...(estado.desacuerdo_clima && estado.sensores.clima_2?.ok
      ? { segundoEnCaja: { humedad_pct: estado.sensores.clima_2.humedad_pct, temperatura_c: estado.sensores.clima_2.temperatura_c } }
      : {}),
    ...(Object.values(estado.actuadores ?? {}).some((a) => a.funcion === "secado" && a.instalado) ? { conSecado: true } : {}),
    ...(Object.values(estado.actuadores ?? {}).some((a) => a.funcion === "frio" && a.instalado) ? { conFrio: true } : {}),
  };
}

export type Clase = "atomizador" | "calentador" | "ventilador" | "luz" | "recirculacion" | "bomba" | "riego" | "secado" | "frio" | "co2" | "otro";

/**
 * Qué es la salida, por su función (`actuadores.<id>.funcion`, capacidad `salidas_extra`): un
 * atomizador añadido se explica como los de siempre. Sin función, por su id.
 */
export function clase(id: string, funcion?: string): Clase {
  if (funcion === "humedad") return "atomizador";
  if (funcion === "extraccion") return "ventilador";
  if (funcion === "calor") return "calentador";
  if (funcion === "luz") return "luz";
  if (funcion === "recirculacion") return "recirculacion";
  if (funcion === "rellenado") return "bomba";
  if (funcion === "riego") return "riego";
  if (funcion === "secado") return "secado";
  if (funcion === "frio") return "frio";
  if (funcion === "co2") return "co2";
  if (funcion !== undefined) return "otro";
  if (id.startsWith("atomizador")) return "atomizador";
  if (id.startsWith("ventilador")) return "ventilador";
  if (id === "calentador") return "calentador";
  return "otro";
}

/** El orden de las salidas en una lista: por función, como se leen en la caja. */
const ORDEN_CLASE: Record<Clase, number> = { atomizador: 0, ventilador: 1, recirculacion: 2, calentador: 3, luz: 4, bomba: 5, riego: 6, secado: 7, frio: 8, co2: 9, otro: 10 };

/**
 * Las salidas de `actuadores` ordenadas por función (atomizadores, ventilador, recirculación,
 * calentador, luz, bombas, deshumidificador, frío, CO₂ y otras) y, dentro de cada una, en el orden en que llegan: con
 * salidas añadidas, el atomizador C va junto a A y B y no detrás del calentador.
 */
export function ordenarSalidas<A extends { funcion?: string }>(actuadores: Record<string, A>): [string, A][] {
  return Object.entries(actuadores)
    .map((e, i) => [e, i] as const)
    .sort(([[ia, a], i], [[ib, b], j]) => ORDEN_CLASE[clase(ia, a.funcion)] - ORDEN_CLASE[clase(ib, b.funcion)] || i - j)
    .map(([e]) => e);
}

function n(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** «la humedad (82 %)» o «la humedad» si no hay lectura. */
function conValor(nombre: string, valor: number | null, unidad: string): string {
  return valor === null ? nombre : `${nombre} (${n(valor)} ${unidad})`;
}

/** Magnitud que gobierna un atomizador o el calentador, con su franja si hay consignas. */
function variable(c: "atomizador" | "calentador", ctx: ContextoExplicacion) {
  if (c === "atomizador") {
    const h = ctx.consignas?.humedad;
    return {
      nombre: "la humedad",
      valor: ctx.control.humedad_pct,
      unidad: "%",
      franja: h ? { bajo: h.objetivo_pct - h.banda_pct, alto: h.objetivo_pct + h.banda_pct } : null,
      sensor: "el SHT45, que mide la humedad",
      pista: "¿depósito vacío?",
    };
  }
  const t = ctx.consignas?.temperatura;
  return {
    nombre: "la temperatura",
    valor: ctx.control.temperatura_c,
    unidad: "°C",
    franja: t ? { bajo: t.objetivo_c - t.banda_c, alto: t.objetivo_c + t.banda_c } : null,
    sensor: "el SHT45, que mide la temperatura",
    pista: "¿calentador sin corriente o caja abierta?",
  };
}

/** El ventilador no mira el CO₂: la caja no lleva su sensor o las consignas no le ponen límite (con válvula de CO₂ siempre hay uno). */
function sinLazoCo2(ctx: Pick<ContextoExplicacion, "sinCo2" | "consignas" | "co2">): boolean {
  return ctx.sinCo2 === true || (!regula(ctx.consignas, "co2") && !ctx.co2);
}

/** Por encima de qué CO₂ ventila: su máximo o, con una válvula de CO₂ y si es menos, el techo fijo. */
function limiteCo2(ctx: ContextoExplicacion): { ppm: number; nombre: string } | null {
  const maximo = ctx.consignas && regula(ctx.consignas, "co2") ? ctx.consignas.co2.maximo_ppm : null;
  if (ctx.co2 && ctx.consignas && (maximo === null || maximo > CO2_TECHO_PPM)) return { ppm: CO2_TECHO_PPM, nombre: "techo" };
  return maximo === null ? null : { ppm: maximo, nombre: "máximo" };
}

/** «; renueva el aire 60 s cada 15 min», o nada sin consignas o sin renovación periódica. */
function renovacion(ctx: ContextoExplicacion): string {
  const r = regula(ctx.consignas, "renovacion") ? ctx.consignas?.renovacion : null;
  return r ? `; renueva el aire ${duracion(r.duracion_s)} cada ${duracion(r.periodo_s)}` : "";
}

/** Una magnitud con máximo: cómo se nombra, su lectura, su máximo y dónde para de ventilar. */
function conMaximo(m: MagnitudConMaximo, ctx: ContextoExplicacion) {
  const unidad = m === "humedad" ? "%" : "°C";
  const valor = m === "humedad" ? ctx.control.humedad_pct : ctx.control.temperatura_c;
  const maximo = maximoQueVentila(ctx.consignas, m);
  const c = ctx.consignas;
  let para: number | null = null;
  if (c && maximo !== null) {
    // Una banda por debajo del máximo, sin bajar del objetivo si lo regula (docs/api.md).
    const [objetivo, banda] = m === "humedad" ? [c.humedad.objetivo_pct, c.humedad.banda_pct] : [c.temperatura.objetivo_c, c.temperatura.banda_c];
    para = regula(c, m) ? Math.max(maximo - banda, objetivo) : maximo - banda;
  }
  return { nombre: conValor(`la ${m}`, valor, unidad), valor, unidad, maximo, para };
}

/** Ventilando (o secando, o enfriando) porque la medida pasa de su máximo (`humedad_alta`, `temperatura_alta`). */
function ventilandoPorMaximo(m: MagnitudConMaximo, a: EstadoActuador, ctx: ContextoExplicacion, verbo = "Ventilando"): string {
  const v = conMaximo(m, ctx);
  if (v.maximo === null || v.para === null) return `${verbo}${desde(a)}: ${v.nombre} pasa del máximo`;
  if (v.valor !== null && v.valor <= v.maximo) return `${verbo}${desde(a)} hasta que ${v.nombre} baje a ${n(v.para)} ${v.unidad}`;
  return `${verbo}${desde(a)}: ${v.nombre} pasa del máximo de ${n(v.maximo)} ${v.unidad}; para al bajar a ${n(v.para)} ${v.unidad}`;
}

/**
 * Parado porque solo ventilaría por un máximo y el aire de fuera no lo bajaría (`exterior_no_ayuda`,
 * docs/api.md, «Aire de fuera»): con las cifras que comparó la caja, si vienen. La humedad se compara
 * en gramos de agua por metro cúbico, no en humedad relativa.
 */
function fueraNoAyuda(ctx: ContextoExplicacion): Explicacion {
  const aire = ctx.aireExterior;
  const h = conMaximo("humedad", ctx);
  const t = conMaximo("temperatura", ctx);
  // Sigue pasada si aún no ha bajado a donde se deja de ventilar; sin cifras, no se sabe.
  const pasada = (v: ReturnType<typeof conMaximo>) => v.maximo !== null && (v.valor === null || v.para === null || v.valor > v.para);
  let porHumedad = aire?.ventilar_seca === false && !ctx.soloSeca && pasada(h);
  let porTemperatura = aire?.ventilar_enfria === false && !ctx.soloEnfria && pasada(t);
  if (!porHumedad && !porTemperatura) {
    porHumedad = aire?.ventilar_seca === false;
    porTemperatura = aire?.ventilar_enfria === false;
  }
  const partes: string[] = [];
  if (porHumedad) {
    const fuera = aire?.humedad_absoluta_g_m3 ?? null;
    const dentro = aire?.interior_humedad_absoluta_g_m3 ?? null;
    const maximo = h.maximo === null ? "" : `, que pasa de su máximo de ${n(h.maximo)} %`;
    const cifras =
      fuera === null || dentro === null
        ? "el aire de fuera no lleva menos agua que el de dentro"
        : `fuera hay ${n(fuera)} g/m³ de agua en el aire y dentro ${n(dentro)}${fuera < dentro ? ", no lo bastante menos para secarla" : ""}`;
    partes.push(`por ${h.nombre}${maximo}: ${cifras}`);
  }
  if (porTemperatura) {
    const fuera = ctx.temperaturaExterior_c ?? null;
    const dentro = t.valor;
    const maximo = t.maximo === null ? "" : `, que pasa de su máximo de ${n(t.maximo)} °C`;
    const cifras =
      fuera === null || dentro === null
        ? "fuera no hace más fresco que dentro"
        : `fuera hay ${n(fuera)} °C y dentro ${n(dentro)}${fuera < dentro ? ", no lo bastante menos para enfriarla" : ""}`;
    partes.push(`por ${porHumedad ? "la temperatura" : t.nombre}${maximo}: ${cifras}`);
  }
  if (partes.length === 0) return { frase: "Sin ventilar por el máximo: el aire de fuera no lo bajaría", tono: "alerta" };
  // Si hay un aparato que baje cada una, lo hace él; si no, nada la está bajando.
  const atendida = (!porHumedad || ctx.conSecado === true) && (!porTemperatura || ctx.conFrio === true);
  const quien = porHumedad && porTemperatura ? "el deshumidificador y el aparato de frío" : porHumedad ? "el deshumidificador" : "el aparato de frío";
  const cola = atendida ? `. De bajarla se encarga ${quien}` : ". Ventilar no la bajaría, y la caja no tiene con qué más bajarla";
  return { frase: `Sin ventilar ${partes.join("; ni ")}${cola}`, tono: atendida ? "normal" : "alerta" };
}

/**
 * Un atomizador o un calentador que el principal pide y no enciende porque los dos sensores de clima
 * de la caja no coinciden y el segundo no lo pide (`sensores_en_desacuerdo`, docs/api.md, «Sensores
 * de clima en desacuerdo»): con las dos lecturas, si vienen, y lo que hay que hacer.
 */
function frenadoPorDesacuerdo(c: string, ctx: ContextoExplicacion): Explicacion {
  const calor = c === "calentador";
  const principal = calor ? ctx.control.temperatura_c : ctx.control.humedad_pct;
  const segundo = calor ? (ctx.segundoEnCaja?.temperatura_c ?? null) : (ctx.segundoEnCaja?.humedad_pct ?? null);
  const unidad = calor ? "°C" : "%";
  const que = calor ? "calor" : "niebla";
  const pide = calor ? "lo pide" : "la pide";
  const lecturas =
    principal === null || segundo === null
      ? `El principal pide ${que} y el segundo no`
      : `El principal mide ${n(principal)} ${unidad} y pide ${que}; el segundo mide ${n(segundo)} ${unidad} y no ${pide}`;
  const regla = calor ? "solo calienta si los dos dicen que hace frío" : "solo nebuliza si los dos dicen que falta humedad";
  const hacer = calor ? "Mira que estén juntos y lejos del calentador, y contrástalos con un termómetro de confianza" : "Contrasta los dos con la prueba de la sal";
  return {
    frase: `Frenado: los dos sensores de clima no coinciden. ${lecturas}. Uno de los dos miente y la caja no sabe cuál: mientras no coincidan ${regla}. ${hacer}`,
    tono: "alerta",
  };
}

/** «; también ventila si pasa del 97 % o de 26 °C», o nada sin máximos. */
function tambienPorMaximos(ctx: Pick<ContextoExplicacion, "consignas" | "soloSeca" | "soloEnfria">): string {
  const h = ctx.soloSeca ? null : maximoQueVentila(ctx.consignas, "humedad");
  const t = ctx.soloEnfria ? null : maximoQueVentila(ctx.consignas, "temperatura");
  const partes = [...(h === null ? [] : [`del ${n(h)} % de humedad`]), ...(t === null ? [] : [`de ${n(t)} °C`])];
  return partes.length === 0 ? "" : `; ventila si pasa ${partes.join(" o ")}`;
}

/** «desde hace 40 s» si lleva algo encendida; nada al primer segundo. */
function desde(a: EstadoActuador): string {
  return a.encendido_s > 0 ? ` desde hace ${duracion(a.encendido_s)}` : "";
}

/** «; después sigue bloqueado 3 min…» si una pausa o un fuera de servicio tapan un bloqueo. */
function bloqueoTapado(a: EstadoActuador): string {
  return a.bloqueo_restante_s > 0 ? `; después sigue bloqueado ${duracion(a.bloqueo_restante_s)} por seguridad` : "";
}

function maximoDe(c: Clase, consignas: Consignas | null | undefined): number | null {
  // La luz lleva su tope fijo de 20 h seguidas (no depende de las consignas).
  if (c === "luz") return 20 * 3600;
  if (!consignas) return null;
  const t = consignas.tiempos_maximos;
  if (c === "atomizador") return t.atomizadores_s;
  if (c === "calentador") return t.calentador_s;
  if (c === "ventilador" || c === "recirculacion") return t.ventilador_s;
  return null;
}

/** «de 08:00 a 20:00», o nada sin los parámetros leídos. */
function tramoLuz(l: FuncionesEstacion["luz"] | undefined): string {
  return l ? ` de ${textoMinuto(l.encender_min)} a ${textoMinuto(l.apagar_min)}` : "";
}

/**
 * «, al 60 %» y, en el amanecer o el atardecer, por qué es menos que el brillo de día. Nada con la
 * luz al 100 % o con un firmware que no dice su potencia.
 */
function brilloLuz(a: EstadoActuador, l: FuncionesEstacion["luz"] | undefined): string {
  if (a.potencia_pct === undefined || a.potencia_pct >= 100) return "";
  const enRampa = l?.brillo_pct !== undefined && (l.rampa_min ?? 0) > 0 && a.potencia_pct < l.brillo_pct;
  return `, al ${a.potencia_pct} %${enRampa ? ` (amanece o atardece: de día va al ${l!.brillo_pct} %)` : ""}`;
}

/** Desde qué temperatura se corta la luz y a cuál vuelve, con lo leído de la placa o con el tope. */
function corteLuz(ctx: ContextoExplicacion): { corte: number; vuelve: number } {
  const corte = Math.min(ctx.funciones?.luz.corte_c ?? LUZ_REGULABLE_DE_FABRICA.corte_c, LUZ_REGULABLE_DE_FABRICA.corte_c);
  return { corte, vuelve: corte - HISTERESIS_CORTE_LUZ_C };
}

/** «120 s cada 30 min», o nada sin los parámetros leídos. */
function cicloRecirculacion(ctx: ContextoExplicacion): string {
  const r = ctx.funciones?.recirculacion;
  return r ? ` ${duracion(r.duracion_s)} cada ${duracion(r.periodo_s)}` : "";
}

/**
 * Las frases propias de la luz, la recirculación y la bomba de rellenado. `null` si el motivo
 * es de los comunes (pausa, prueba, tiempo máximo…), que se explican como en las demás.
 */
function explicarFuncion(id: string, c: "luz" | "recirculacion" | "bomba", a: EstadoActuador, ctx: ContextoExplicacion): Explicacion | null {
  const l = ctx.funciones ? luzDeSalida(ctx.funciones, id) : undefined;
  switch (a.motivo) {
    case "horario":
      return { frase: `Encendida${desde(a)}: está dentro de su horario${tramoLuz(l)}${brilloLuz(a, l)}`, tono: "activo" };
    case "fuera_de_horario":
      if (l?.apagada) return { frase: "Apagada: está puesta en «siempre apagada»", tono: "normal" };
      return { frase: `Apagada: fuera de su horario${tramoLuz(l) ? ` (enciende${tramoLuz(l)})` : ""}`, tono: "normal" };
    case "sin_hora":
      return {
        frase: "Apagada: la placa no tiene hora (tras un reinicio, hasta que la web se la ponga en el siguiente sondeo)",
        tono: "alerta",
      };
    case "manual": {
      if (c !== "luz") return null;
      const queda = ctx.lucesAMano?.[id]?.restante_s;
      const vuelve = queda ? `vuelve a su horario en ${restoDeLuz(queda)}` : "después vuelve a su horario";
      const brillo = a.potencia_pct !== undefined && a.potencia_pct < 100 ? `, al ${a.potencia_pct} %` : "";
      return a.encendido
        ? { frase: `Encendida a mano${desde(a)}${brillo}: ${vuelve}`, tono: "activo" }
        : { frase: `Apagada a mano: ${vuelve}`, tono: "detenido" };
    }
    case "sobretemperatura": {
      if (c !== "luz") return null;
      const { corte, vuelve } = corteLuz(ctx);
      return {
        frase: `Apagada por seguridad: ${conValor("la temperatura", ctx.control.temperatura_c, "°C")} ha pasado de ${n(corte)} °C; vuelve sola al bajar a ${n(vuelve)} °C`,
        tono: "alerta",
      };
    }
    case "recirculacion":
      return { frase: `Recirculando el aire${desde(a)}: es su ciclo${cicloRecirculacion(ctx)}`, tono: "activo" };
    case "humedad_alta":
    case "temperatura_alta":
      if (c !== "recirculacion") return null;
      return {
        frase: `Recirculando el aire${desde(a)} mientras se ventila porque la ${a.motivo === "humedad_alta" ? "humedad" : "temperatura"} pasa del máximo`,
        tono: "activo",
      };
    case "niebla":
      return { frase: `Recirculando el aire${desde(a)} mientras nebulizan los atomizadores`, tono: "activo" };
    case "continua":
      return {
        frase: `Recirculando el aire${desde(a)}: está puesta en «siempre encendida»${a.potencia_pct !== undefined && a.potencia_pct < 100 ? `, al ${a.potencia_pct} %` : ""}`,
        tono: "activo",
      };
    case "rellenando": {
      const max = ctx.funciones?.rellenado.max_s;
      return {
        frase: `Llenando el depósito${desde(a)}: para cuando el flotador detecta agua${max ? ` o a los ${duracion(max)} como mucho` : ""}`,
        tono: "activo",
      };
    }
    case "en_consigna":
      if (c === "recirculacion") {
        return { frase: `Parada entre dos ciclos${cicloRecirculacion(ctx) ? `: recircula${cicloRecirculacion(ctx)}` : ""}`, tono: "normal" };
      }
      if (c === "bomba") return { frase: "Parada: el flotador detecta agua en el depósito", tono: "normal" };
      return null;
    case "reposo":
      if (c !== "bomba") return null;
      {
        const espera = ctx.rellenado?.espera_s ?? 0;
        return {
          frase: `Esperando para volver a llenar${espera > 0 ? ` (faltan ${duracion(espera)})` : ""}: falta agua, pero entre dos llenados descansa por seguridad`,
          tono: "normal",
        };
      }
    case "sin_efecto":
      if (c !== "bomba") return null;
      return {
        frase: `Bloqueada hasta que la rearmes: ${textoCausaBloqueo(ctx.rellenado?.causa)}`,
        tono: "alerta",
      };
    case "fallo_sensor":
      if (c === "luz") {
        return {
          frase: "Apagada por seguridad: es un foco que calienta y falla el SHT45, que mide la temperatura; vuelve sola cuando vuelva a medir",
          tono: "alerta",
        };
      }
      if (c !== "bomba") return null;
      return {
        frase: "Apagada por seguridad: no se enciende sin el flotador del depósito (activa «El depósito lleva sensor de nivel» en Instalación)",
        tono: "alerta",
      };
  }
  return null;
}

/** Las frases propias del riego; `null` si el motivo es de los comunes. */
function explicarRiego(a: EstadoActuador, ctx: ContextoExplicacion): Explicacion | null {
  const p = ctx.funciones?.riego;
  const r = ctx.riego;
  switch (a.motivo) {
    case "regando":
      return { frase: `Regando${desde(a)}${p ? `: una dosis de ${duracion(p.dosis_s)}` : ""}`, tono: "activo" };
    case "en_consigna":
      return {
        frase: `Parado: la tierra está húmeda${p?.modo === "humedad" ? ` (riega si ${textoSondaRiego(p.sonda)} baja del ${n(p.umbral_pct)} %)` : ""}`,
        tono: "normal",
      };
    case "fuera_de_horario":
      return { frase: `Parado: no es su hora${p?.horas_min.length ? ` (riega a las ${p.horas_min.map(textoMinuto).join(", ")})` : ""}`, tono: "normal" };
    case "sin_regular":
      return { frase: "Parado: el riego está apagado (cuándo riega se elige en «Configuración»)", tono: "normal" };
    case "reposo": {
      const espera = r?.espera_s ?? 0;
      return {
        frase: `En pausa entre dos riegos${espera > 0 ? ` (faltan ${duracion(espera)})` : ""}: el agua tarda en llegar a la sonda`,
        tono: "normal",
      };
    }
    case "sin_efecto":
      return { frase: `Bloqueado hasta que alguien lo quite en «Mantenimiento»: ${textoCausaRiego(r?.causa)}`, tono: "alerta" };
    case "tope_diario":
      return { frase: `Parado hasta mañana: ha llegado al tope de bomba del día${r ? ` (${duracion(r.max_dia_s)})` : ""}`, tono: "alerta" };
    case "bandeja_con_agua":
      return {
        frase: "Parado por seguridad: hay agua en la bandeja (o su flotador tiene un cable suelto). Vacíala y vuelve a regar solo",
        tono: "alerta",
      };
    case "sin_agua":
      return { frase: "Parado: el depósito no tiene agua. Rellénalo y vuelve a regar solo", tono: "alerta" };
    case "fallo_sensor":
      return {
        frase: `Parado por seguridad: ${p ? textoSondaRiego(p.sonda) : "la sonda"} de humedad del suelo no da una medida (falla, no está o está sin calibrar)`,
        tono: "alerta",
      };
    case "sin_hora":
      return { frase: "Parado: riega por horario y la placa no tiene hora; la web se la pone en el siguiente sondeo", tono: "alerta" };
  }
  return null;
}

/** El que se pide del atomizador o el calentador que trabaja (`bajo_consigna`). */
function trabajando(c: "atomizador" | "calentador", a: EstadoActuador, ctx: ContextoExplicacion): string {
  const v = variable(c, ctx);
  const h = ctx.consignas?.humedad;
  // Con el autoajuste, la ráfaga la calcula la caja (la última, en el grupo `autoajuste`), hay
  // ráfagas aunque el reposo sea 0 y los atomizadores paran al llegar al objetivo.
  const auto = c === "atomizador" && ctx.autoajuste?.activo === true;
  const rafagaAuto = auto && ctx.autoajuste!.rafaga_s > 0 ? ctx.autoajuste!.rafaga_s : null;
  // Ráfagas con reposo: la niebla va a tramos de `rafaga_s`.
  const r = rafagaNiebla(ctx);
  const rafagaFija =
    c === "atomizador" && !auto && r.reposo_s !== undefined && r.reposo_s > 0 && r.rafaga_s !== undefined ? r.rafaga_s : null;
  const rafaga = rafagaAuto ?? rafagaFija;
  const verbo = c === "atomizador" ? (rafaga !== null ? `Nebulizando una ráfaga de ${duracion(rafaga)}` : "Nebulizando") : "Calentando";
  const lleva = rafaga !== null ? (a.encendido_s > 0 ? ` (lleva ${duracion(a.encendido_s)})` : "") : desde(a);
  if (!v.franja) return `${verbo}${lleva}: ${conValor(v.nombre, v.valor, v.unidad)} está por debajo de su consigna`;
  const hasta = `${n(auto && h ? h.objetivo_pct : v.franja.alto)} ${v.unidad}`;
  // Con la histéresis sigue encendido aunque ya haya pasado del umbral de abajo: decir
  // «por debajo de 85 %» con la humedad a 88 % sería falso.
  if (v.valor !== null && v.valor >= v.franja.bajo) {
    return `${verbo}${lleva} hasta que ${conValor(v.nombre, v.valor, v.unidad)} llegue a ${hasta}`;
  }
  return `${verbo}${lleva}: ${conValor(v.nombre, v.valor, v.unidad)} está por debajo de ${n(v.franja.bajo)} ${v.unidad}; para al llegar a ${hasta}`;
}

/** Un atomizador o el calentador parados porque no hace falta (`en_consigna`). */
function enFranja(c: "atomizador" | "calentador", ctx: ContextoExplicacion): string {
  const v = variable(c, ctx);
  if (!v.franja) return `Parado: ${v.nombre} está en consigna`;
  const franja = `${n(v.franja.bajo)}–${n(v.franja.alto)} ${v.unidad}`;
  if (v.valor !== null && v.valor > v.franja.alto) {
    return `Parado: ${conValor(v.nombre, v.valor, v.unidad)} está por encima de su franja (${franja})`;
  }
  return `Parado: ${v.nombre} está en su franja (${franja})`;
}

/**
 * Las frases propias del deshumidificador (docs/api.md, «Secado»). `null` si el motivo es de los
 * comunes (pausa, prueba, tiempo máximo…).
 */
function explicarSecado(a: EstadoActuador, ctx: ContextoExplicacion): Explicacion | null {
  const v = conMaximo("humedad", ctx);
  const maximo = v.maximo === null ? "" : ` de ${n(v.maximo)} %`;
  const espera = a.bloqueo_restante_s > 0 ? duracion(a.bloqueo_restante_s) : null;
  switch (a.motivo) {
    case "humedad_alta":
      return { frase: ventilandoPorMaximo("humedad", a, ctx, "Secando"), tono: "activo" };
    case "en_consigna":
      return { frase: `Parado: seca cuando ${v.nombre} pasa de su máximo${maximo}`, tono: "normal" };
    case MOTIVO_VENTILANDO:
      return { frase: `Parado: ${v.nombre} pasa de su máximo${maximo} y primero se ventila; seca si así no baja`, tono: "normal" };
    case "reposo":
      return { frase: `Parado${espera ? ` ${espera} más` : ""}: su compresor descansa antes de volver a arrancar`, tono: "normal" };
    case "niebla":
      return { frase: "Parado mientras nebuliza un atomizador: nunca van a la vez", tono: "normal" };
    case "sin_regular":
      return { frase: "Apagado: las consignas no ponen humedad máxima, que es lo que lo enciende", tono: "detenido" };
    case "sobretemperatura":
      return {
        frase: `Apagado: ${conValor("la temperatura", ctx.control.temperatura_c, "°C")} pasa de su máximo y secar calienta la caja; vuelve solo al bajar`,
        tono: "alerta",
      };
    case "sin_efecto":
      return {
        frase: `Parado: no consigue bajar la humedad (¿depósito lleno, aparato apagado o caja abierta?)${espera ? `; lo vuelve a intentar en ${espera}` : ""}`,
        tono: "alerta",
      };
    case "fallo_sensor":
      return { frase: "Apagado por seguridad: falla el SHT45, que mide la humedad", tono: "alerta" };
  }
  return null;
}

/**
 * Las frases propias del aparato de frío (docs/api.md, «Frío»). `null` si el motivo es de los
 * comunes (pausa, prueba, tiempo máximo…).
 */
function explicarFrio(a: EstadoActuador, ctx: ContextoExplicacion): Explicacion | null {
  const v = conMaximo("temperatura", ctx);
  const maximo = v.maximo === null ? "" : ` de ${n(v.maximo)} °C`;
  const espera = a.bloqueo_restante_s > 0 ? duracion(a.bloqueo_restante_s) : null;
  switch (a.motivo) {
    case "temperatura_alta":
      return { frase: ventilandoPorMaximo("temperatura", a, ctx, "Enfriando"), tono: "activo" };
    case MOTIVO_MINIMO_COMPRESOR:
      return { frase: `Enfriando${desde(a)}: ya no hace falta, pero su compresor gira al menos ${duracion(FRIO_MINIMO_ENCENDIDO_S)} antes de parar`, tono: "activo" };
    case "en_consigna":
      return { frase: `Parado: enfría cuando ${v.nombre} pasa de su máximo${maximo}`, tono: "normal" };
    case MOTIVO_VENTILANDO:
      return { frase: `Parado: ${v.nombre} pasa de su máximo${maximo} y primero se ventila; enfría si así no baja`, tono: "normal" };
    case "reposo":
      return { frase: `Parado${espera ? ` ${espera} más` : ""}: su compresor descansa antes de volver a arrancar`, tono: "normal" };
    case MOTIVO_CALENTANDO:
      return { frase: "Parado mientras calienta un calentador: nunca van a la vez", tono: "normal" };
    case MOTIVO_TEMPERATURA_MINIMA:
      return { frase: `Apagado: ${v.nombre} está en su suelo, y a ${FRIO_SUELO_C} °C o menos no enfría nunca`, tono: "alerta" };
    case "sin_regular":
      return { frase: "Apagado: las consignas no ponen temperatura máxima, que es lo que lo enciende", tono: "detenido" };
    case "sin_efecto":
      return {
        frase: `Parado: no consigue bajar la temperatura (¿apagado, sin sacar su calor fuera o caja abierta?)${espera ? `; lo vuelve a intentar en ${espera}` : ""}`,
        tono: "alerta",
      };
    case "fallo_sensor":
      return { frase: "Apagado por seguridad: falla el SHT45, que mide la temperatura", tono: "alerta" };
  }
  return null;
}

/**
 * Las frases propias de la válvula de CO₂ (docs/api.md, «CO₂ para plantas»). `null` si el motivo es
 * de los comunes (pausa, prueba, tiempo máximo…).
 */
function explicarCo2(a: EstadoActuador, ctx: ContextoExplicacion): Explicacion | null {
  const p = ctx.funciones?.co2;
  const minimo = minimoCo2(ctx.consignas);
  const suMinimo = `su mínimo${minimo === null ? "" : ` (${n(minimo)} ppm)`}`;
  switch (a.motivo) {
    case MOTIVO_CO2_BAJO:
      return { frase: `Dosificando${desde(a)}: ${co2(ctx)} está por debajo de ${suMinimo}${p ? `; cada pulso dura ${duracion(p.pulso_s)}` : ""}`, tono: "activo" };
    case "en_consigna":
      return { frase: `Cerrada: ${co2(ctx)} no baja de ${suMinimo}`, tono: "normal" };
    case "reposo": {
      const espera = Math.max(ctx.co2?.espera_s ?? 0, a.bloqueo_restante_s);
      return { frase: `Cerrada entre dos pulsos${espera > 0 ? ` (faltan ${duracion(espera)})` : ""}: el gas se reparte y el sensor tarda en notarlo`, tono: "normal" };
    }
    case MOTIVO_SIN_LUZ:
      return { frase: "Cerrada: la luz está apagada, y a oscuras las plantas no aprovechan el CO₂", tono: "normal" };
    case MOTIVO_VENTILANDO:
      return { frase: "Cerrada mientras se ventila: el gas se iría a la habitación", tono: "normal" };
    case "co2_alto":
      return { frase: `Cerrada por seguridad: ${co2(ctx)} pasa del techo de ${n(CO2_TECHO_PPM)} ppm, y se ventila`, tono: "alerta" };
    case "sin_regular":
      return { frase: "Cerrada: las consignas no ponen CO₂ mínimo, que es lo que la abre", tono: "detenido" };
    case "tope_diario":
      return { frase: `Cerrada hasta mañana: ha llegado al tope de válvula abierta del día${ctx.co2 ? ` (${duracion(ctx.co2.max_dia_s)})` : ""}`, tono: "alerta" };
    case "sin_efecto":
      return { frase: `Bloqueada hasta que alguien lo quite en «Mantenimiento»: ${textoCausaCo2(ctx.co2?.causa)}`, tono: "alerta" };
    case "sin_hora":
      return { frase: "Cerrada: la placa no tiene hora y no sabe si toca luz; la web se la pone en el siguiente sondeo", tono: "alerta" };
    case MOTIVO_SIN_EXTRACCION:
      return { frase: "Cerrada por seguridad: no hay una extracción que pueda ventilar sola (falta, o está apagada a mano)", tono: "alerta" };
    case MOTIVO_LECTURA_DUDOSA:
      return {
        frase: `Cerrada por seguridad: la medida de CO₂ no es de fiar (autocalibración activada, o menos de ${CO2_DUDOSO_PPM} ppm)`,
        tono: "alerta",
      };
    case "fallo_sensor":
      return {
        frase: ctx.sinCo2 ? "Cerrada por seguridad: la caja no lleva sensor de CO₂" : "Cerrada por seguridad: falla el sensor de CO₂ (SCD40)",
        tono: "alerta",
      };
  }
  return null;
}

function co2(ctx: ContextoExplicacion): string {
  return conValor("el CO₂", ctx.control.co2_ppm, "ppm");
}

function falloSensor(c: Clase, ctx: ContextoExplicacion): string {
  // Diagnóstico del bus I²C: no contesta ningún sensor y la causa es el cableado.
  const bus = ctx.fallos?.find(esFalloDeBus);
  // El ventilador depende del SCD40 (CO₂) y, con algún máximo, del SHT45: se dice el que falla.
  const porSht45 = c === "ventilador" && tambienPorMaximos(ctx) !== "" && ctx.fallos?.some((f) => f.sensor === "sht45") === true;
  const porScd40 = !porSht45 || ctx.fallos?.some((f) => f.sensor === "scd40") === true;
  const causa = bus
    ? "no contesta ningún sensor y falla el bus I²C (mira su aviso)"
    : c === "ventilador"
      ? [...(porScd40 ? ["no hay lectura de CO₂ del SCD40"] : []), ...(porSht45 ? ["no hay lectura del SHT45 para sus máximos"] : [])].join(" y ")
      : c === "atomizador" || c === "calentador"
        ? `falla ${variable(c, ctx).sensor}`
        : "falla el sensor del que depende";
  if (c === "ventilador") {
    if (!regula(ctx.consignas, "renovacion")) return `Parado porque ${causa}, y sin renovación periódica no enciende`;
    const r = ctx.consignas?.renovacion;
    const ciclo = r ? `: solo renueva el aire ${duracion(r.duracion_s)} cada ${duracion(r.periodo_s)}` : ": solo hace la renovación periódica";
    return `Parado entre renovaciones porque ${causa}${ciclo}`;
  }
  return `Apagado por seguridad: ${causa}`;
}

/**
 * La frase y el tono de una salida. Cubre todos los motivos del contrato (docs/api.md,
 * «Motivos»); uno que no conozca la web da una frase neutra con el motivo tal cual.
 */
/**
 * El estado de una salida en una palabra (`EstadoActuador`): `en prueba` mientras la prueba de
 * salidas la maneja (encendida o entre dos repeticiones), `pausado` si está parada a propósito
 * (pausa de mantenimiento o fuera de servicio), y si no `encendido` o `apagado`.
 */
export type EstadoSalida = "encendido" | "apagado" | "pausado" | "en prueba";

export function estadoSalida(a: Pick<EstadoActuador, "encendido" | "motivo">): EstadoSalida {
  if (a.motivo === "prueba") return "en prueba";
  if (!a.encendido && (a.motivo === "pausa" || a.motivo === "fuera_de_servicio")) return "pausado";
  return a.encendido ? "encendido" : "apagado";
}

/** La forma de cada estado, para leerlo sin color. */
export const FORMA_ESTADO_SALIDA: Record<EstadoSalida, string> = {
  encendido: "●",
  apagado: "○",
  pausado: "‖",
  "en prueba": "◆",
};

/**
 * El motivo en dos o tres palabras, junto al estado: «humedad baja», «tiempo máximo», «sin
 * agua». La frase entera (`explicarActuador`) va en el detalle que se despliega.
 */
export function motivoBreve(
  id: string,
  a: Pick<EstadoActuador, "motivo" | "funcion" | "instalado">,
  /** El contexto de la caja, si se tiene: sin sensor o sin límite de CO₂, el ventilador parado no dice «CO₂ en consigna». */
  ctx?: Pick<ContextoExplicacion, "sinCo2" | "consignas" | "soloSeca" | "soloEnfria" | "co2">,
): string {
  const c = clase(id, a.funcion);
  if (!a.instalado) return "no instalada";
  if (c === "riego") {
    const propio: Partial<Record<string, string>> = {
      en_consigna: "tierra húmeda",
      reposo: "pausa entre riegos",
      sin_efecto: "bloqueado",
      sin_regular: "apagado",
      fallo_sensor: "sonda caída",
    };
    const breve = propio[a.motivo];
    if (breve) return breve;
  }
  if (c === "secado") {
    const propio: Partial<Record<string, string>> = {
      en_consigna: "por debajo del máximo",
      [MOTIVO_VENTILANDO]: "primero se ventila",
      reposo: "descansa el compresor",
      sobretemperatura: "temperatura alta",
      niebla: "espera a la niebla",
      sin_regular: "sin humedad máxima",
    };
    const breve = propio[a.motivo];
    if (breve) return breve;
  }
  if (c === "frio") {
    const propio: Partial<Record<string, string>> = {
      en_consigna: "por debajo del máximo",
      [MOTIVO_VENTILANDO]: "primero se ventila",
      reposo: "descansa el compresor",
      [MOTIVO_MINIMO_COMPRESOR]: "mínimo del compresor",
      [MOTIVO_TEMPERATURA_MINIMA]: `a ${FRIO_SUELO_C} °C o menos`,
      [MOTIVO_CALENTANDO]: "espera al calentador",
      sin_regular: "sin temperatura máxima",
    };
    const breve = propio[a.motivo];
    if (breve) return breve;
  }
  if (c === "co2") {
    const propio: Partial<Record<string, string>> = {
      [MOTIVO_CO2_BAJO]: "dosificando",
      en_consigna: "por encima del mínimo",
      [MOTIVO_VENTILANDO]: "se ventila",
      reposo: "pausa entre pulsos",
      [MOTIVO_SIN_LUZ]: "luz apagada",
      [MOTIVO_LECTURA_DUDOSA]: "lectura dudosa",
      [MOTIVO_SIN_EXTRACCION]: "sin extracción",
      co2_alto: `más de ${CO2_TECHO_PPM} ppm`,
      sin_efecto: "bloqueada",
      sin_regular: "sin CO₂ mínimo",
    };
    const breve = propio[a.motivo];
    if (breve) return breve;
  }
  switch (a.motivo) {
    case "en_consigna":
      if (c === "recirculacion") return "entre ciclos";
      if (c === "bomba") return "hay agua";
      if (c === "ventilador") {
        if (!ctx || !sinLazoCo2(ctx)) return "CO₂ en consigna";
        return !regula(ctx.consignas, "renovacion") && tambienPorMaximos(ctx) ? "por debajo del máximo" : "entre renovaciones";
      }
      return "en consigna";
    case "bajo_consigna":
      return c === "calentador" ? "temperatura baja" : c === "atomizador" ? "humedad baja" : "bajo consigna";
    case "reposo":
      return c === "bomba" ? "descansa entre llenados" : "reposo entre ráfagas";
    case "renovacion":
      return "renovación del aire";
    case "co2_alto":
      return "CO₂ alto";
    case "humedad_alta":
      return "humedad alta";
    case "temperatura_alta":
      return "temperatura alta";
    case MOTIVO_EXTERIOR_NO_AYUDA:
      return "el aire de fuera no ayuda";
    case MOTIVO_SENSORES_EN_DESACUERDO:
      return "sensores en desacuerdo";
    case "tiempo_maximo":
      return "tiempo máximo";
    case "sin_efecto":
      return c === "bomba" ? "bloqueada" : "sin efecto";
    case "sin_agua":
      return "sin agua";
    case "pausa":
      return "pausa de mantenimiento";
    case "prueba":
      return "prueba de salida";
    case "fuera_de_servicio":
      return "fuera de servicio";
    case "manual":
      return "a mano";
    case "sobretemperatura":
      // El corte de la luz se elige: su cifra va en la frase entera.
      return c === "luz" ? "temperatura alta" : `más de ${TEMPERATURA_TECHO_MANUAL_C} °C`;
    case "fallo_sensor":
      return "sensor caído";
    case "no_instalado":
      return "no instalada";
    case "sin_regular":
      return c === "ventilador" ? "sin límite ni renovación" : "sin regular";
    case "horario":
      return "en su horario";
    case "fuera_de_horario":
      return "fuera de horario";
    case "sin_hora":
      return "sin hora";
    case "recirculacion":
      return "su ciclo";
    case "niebla":
      return "con la niebla";
    case "continua":
      return "siempre encendida";
    case "rellenando":
      return "llenando el depósito";
    case "regando":
      return "regando";
    case "tope_diario":
      return "tope de hoy";
    case "bandeja_con_agua":
      return "agua en la bandeja";
  }
  return String(a.motivo).replaceAll("_", " ");
}

export function explicarActuador(id: string, a: EstadoActuador, ctx: ContextoExplicacion): Explicacion {
  const c = clase(id, a.funcion);
  if (!a.instalado || a.motivo === "no_instalado") return { frase: "No está instalado en esta caja", tono: "detenido" };
  if (c === "luz" || c === "recirculacion" || c === "bomba") {
    const propia = explicarFuncion(id, c, a, ctx);
    if (propia) return propia;
  }
  if (c === "riego") {
    const propia = explicarRiego(a, ctx);
    if (propia) return propia;
  }
  if (c === "secado") {
    const propia = explicarSecado(a, ctx);
    if (propia) return propia;
  }
  if (c === "frio") {
    const propia = explicarFrio(a, ctx);
    if (propia) return propia;
  }
  if (c === "co2") {
    const propia = explicarCo2(a, ctx);
    if (propia) return propia;
  }

  switch (a.motivo) {
    case "bajo_consigna":
      if (a.encendido && (c === "atomizador" || c === "calentador")) return { frase: trabajando(c, a, ctx), tono: "activo" };
      break;

    case "en_consigna":
      if (c === "atomizador" || c === "calentador") return { frase: enFranja(c, ctx), tono: "normal" };
      if (c === "ventilador" && sinLazoCo2(ctx)) {
        // Sin SCD40 (docs/api.md, «Piezas que la caja no lleva») o sin límite, no hay lazo de CO₂: solo renueva por tiempo.
        const porque = ctx.sinCo2 ? "la caja no lleva sensor de CO₂" : "el CO₂ no tiene límite";
        const maximos = tambienPorMaximos(ctx);
        if (!regula(ctx.consignas, "renovacion")) return { frase: `Parado: ${porque} ni hay renovación periódica${maximos}`, tono: "normal" };
        const r = ctx.consignas?.renovacion;
        const ciclo = r ? `renueva el aire ${duracion(r.duracion_s)} cada ${duracion(r.periodo_s)}` : "solo hace la renovación periódica";
        return { frase: `Parado entre renovaciones: ${porque} y ${ciclo}${maximos}`, tono: "normal" };
      }
      if (c === "ventilador") {
        const limite = limiteCo2(ctx);
        const frase = limite
          ? `Parado: el CO₂ está por debajo de su ${limite.nombre} (${n(limite.ppm)} ppm)${renovacion(ctx)}${tambienPorMaximos(ctx)}`
          : "Parado: el CO₂ está en consigna";
        return { frase, tono: "normal" };
      }
      return { frase: "Parado: no hace falta", tono: "normal" };

    case "reposo": {
      const r = rafagaNiebla(ctx);
      // Con el autoajuste, un reposo de 0 es de 60 s (docs/api.md, «Autoajuste de la ráfaga»).
      // Sin saber el reposo (firmware 0.29.0 sin los ajustes leídos), no se cita.
      const reposo = r.reposo_s ? r.reposo_s : ctx.autoajuste?.activo && r.reposo_s === 0 ? REPOSO_AUTOAJUSTE_S : 0;
      const espera = reposo ? ` ${duracion(reposo)}` : "";
      return {
        frase: `En reposo entre ráfagas: espera${espera} a que la niebla se reparta antes de volver a medir la humedad`,
        tono: "normal",
      };
    }

    case "renovacion": {
      const r = ctx.consignas?.renovacion;
      if (!r) return { frase: `Renovando el aire${desde(a)}: es la renovación periódica`, tono: "activo" };
      const lleva = a.encendido_s > 0 ? ` (lleva ${duracion(a.encendido_s)})` : "";
      return { frase: `Renovando el aire ${duracion(r.duracion_s)}${lleva}; lo hace cada ${duracion(r.periodo_s)}`, tono: "activo" };
    }

    case "co2_alto": {
      const limite = limiteCo2(ctx);
      if (!limite) return { frase: `Ventilando${desde(a)}: ${co2(ctx)} está por encima de su máximo`, tono: "activo" };
      // Histéresis fija del firmware: apaga cuando baja de máximo − 100.
      const apaga = limite.ppm - 100;
      const v = ctx.control.co2_ppm;
      if (v !== null && v <= limite.ppm) {
        return { frase: `Ventilando${desde(a)} hasta que ${co2(ctx)} baje de ${n(apaga)} ppm`, tono: "activo" };
      }
      return {
        frase: `Ventilando${desde(a)}: ${co2(ctx)} pasa del ${limite.nombre} de ${n(limite.ppm)} ppm; para por debajo de ${n(apaga)} ppm`,
        tono: "activo",
      };
    }

    case "humedad_alta":
      return { frase: ventilandoPorMaximo("humedad", a, ctx), tono: "activo" };
    case "temperatura_alta":
      return { frase: ventilandoPorMaximo("temperatura", a, ctx), tono: "activo" };

    case MOTIVO_EXTERIOR_NO_AYUDA:
      return fueraNoAyuda(ctx);

    case MOTIVO_SENSORES_EN_DESACUERDO:
      return frenadoPorDesacuerdo(c, ctx);

    case "tiempo_maximo": {
      const maximo = c === "secado" || c === "frio" ? (ctx.funciones?.[c]?.max_s ?? null) : maximoDe(c, ctx.consignas);
      const cuanto = maximo !== null ? ` (${duracion(maximo)})` : "";
      const frase =
        a.bloqueo_restante_s > 0
          ? `Bloqueado ${duracion(a.bloqueo_restante_s)}: llegó a su tiempo máximo encendido${cuanto} y descansa por seguridad`
          : `Parado: llegó a su tiempo máximo encendido${cuanto}`;
      return { frase, tono: "alerta" };
    }

    case "sin_efecto": {
      if (c === "ventilador") {
        // Lo que no baja ventilando sale de `fallos` (docs/api.md, «Máximos que ventilan»).
        const [h, t] = [ORIGEN_HUMEDAD_MAXIMA, ORIGEN_TEMPERATURA_MAXIMA].map((id) => ctx.fallos?.some((f) => f.sensor === id) === true);
        const que = h && t ? "la humedad ni la temperatura" : t ? "la temperatura" : h ? "la humedad" : "la medida";
        const fuera = h && t ? "más seco ni más fresco" : t ? "más fresco" : h ? "más seco" : "mejor";
        const vuelve = a.bloqueo_restante_s > 0 ? `; lo vuelve a intentar en ${duracion(a.bloqueo_restante_s)}` : "";
        return { frase: `Parado: ventilar no baja ${que} (¿el aire de fuera no es ${fuera}?)${vuelve}`, tono: "alerta" };
      }
      const v = c === "atomizador" || c === "calentador" ? variable(c, ctx) : null;
      const que = v ? `sin subir ${v.nombre} (${v.pista})` : "sin efecto";
      const frase =
        a.bloqueo_restante_s > 0
          ? `Bloqueado ${duracion(a.bloqueo_restante_s)}: llegó a su tiempo máximo ${que}`
          : `Parado: llegó a su tiempo máximo ${que}`;
      return { frase, tono: "alerta" };
    }

    case "sin_agua":
      return {
        frase: `Apagado: el flotador no detecta agua en el depósito; al rellenarlo vuelve solo en medio minuto${bloqueoTapado(a)}`,
        tono: "alerta",
      };

    case "pausa": {
      const vuelve = ctx.pausa?.activa && ctx.pausa.restante_s > 0 ? `; vuelve en unos ${duracion(ctx.pausa.restante_s)}` : "";
      return { frase: `Parado por la pausa de mantenimiento${vuelve}${bloqueoTapado(a)}`, tono: "detenido" };
    }

    case "fuera_de_servicio":
      return { frase: `Fuera de servicio: la caja no regula nada${bloqueoTapado(a)}`, tono: "detenido" };

    case "manual":
      return a.encendido
        ? {
            frase: `Encendido a mano${desde(a)}: no se apaga solo por tiempo; vuelve a regular cuando lo pases a automático o se reinicie la placa`,
            tono: "alerta",
          }
        : { frase: "Apagado a mano: no regula hasta que lo pases a automático o se reinicie la placa", tono: "detenido" };

    case "prueba": {
      const queda =
        ctx.prueba?.activa && ctx.prueba.actuador === id && ctx.prueba.restante_s > 0
          ? ` (quedan ${duracion(ctx.prueba.restante_s)})`
          : "";
      return a.encendido
        ? { frase: `Encendido por la prueba de salida${queda}`, tono: "activo" }
        : { frase: `Apagado entre repeticiones de la prueba de salida${queda}`, tono: "detenido" };
    }

    case "sobretemperatura": {
      // El techo del calentador a mano o en prueba (docs/api.md, «Techo de temperatura»).
      const vuelta = `${TEMPERATURA_TECHO_MANUAL_C - HISTERESIS_TECHO_MANUAL_C} °C`;
      const enPrueba = ctx.prueba?.activa === true && ctx.prueba.actuador === id;
      return {
        frase: enPrueba
          ? `Apagado: la temperatura pasa de ${TEMPERATURA_TECHO_MANUAL_C} °C y la prueba no lo enciende por seguridad; podrá encender por debajo de ${vuelta}`
          : `Apagado aunque está encendido a mano: la temperatura pasa de ${TEMPERATURA_TECHO_MANUAL_C} °C; vuelve a encender solo al bajar de ${vuelta}`,
        tono: "alerta",
      };
    }

    case "sin_regular": {
      // El lazo apagado en las consignas (docs/api.md, «Lazos que se pueden apagar»).
      const frase =
        c === "atomizador"
          ? "Apagado: las consignas dicen que no se regule la humedad; su medida es solo informativa"
          : c === "calentador"
            ? "Apagado: las consignas dicen que no se regule la temperatura; su medida es solo informativa"
            : c === "ventilador"
              ? "Parado: las consignas no ponen límite de CO₂ ni renovación periódica"
              : "Apagado: las consignas dicen que no se regule";
      return { frase, tono: "detenido" };
    }

    case "fallo_sensor":
      return { frase: falloSensor(c, ctx), tono: "alerta" };

    case "sin_control":
      return { frase: "Apagado: este firmware no tiene lazo de control", tono: "detenido" };
  }

  // Motivo que esta web no conoce (o una combinación que el contrato no prevé): se dice
  // tal cual, sin inventar el porqué.
  return {
    frase: `${a.encendido ? "Encendido" : "Apagado"}${a.encendido ? desde(a) : ""} (motivo «${a.motivo}»)`,
    tono: a.encendido ? "activo" : "normal",
  };
}

/**
 * `true` si la frase del ventilador ya dice cada cuánto renueva el aire: entonces el panel
 * no lo repite en su línea de consignas.
 */
export function ventiladorCitaRenovacion(a: EstadoActuador | undefined, consignas: Consignas | null | undefined): boolean {
  if (!a || !a.instalado || !consignas) return false;
  return a.motivo === "en_consigna" || a.motivo === "renovacion" || a.motivo === "fallo_sensor";
}
