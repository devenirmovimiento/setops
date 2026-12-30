// El configurador de /referencia/cableado: una caja elegida pieza a pieza, con su estado en la URL
// (formulario GET, sin JavaScript), validada con las mismas reglas que la composición de la
// placa (src/lib/api-estacion/composicion.ts: tabla de pines de la DevKit, 10 salidas, 4 con
// PWM) y convertida en la `Configuracion` que dibujan el esquema, la lista de materiales y
// los pasos. También saca la configuración de una estación dada de alta (de su
// `GET /api/composicion`, sus ajustes y las piezas que la web tiene apuntadas), que usan
// «Partir de mi estación» y el «Armado» de la subsección «Placa y composición». Sin React.
//
// Parámetros (todos opcionales; sin ninguno, el preajuste «Base»):
//   preajuste=<variante>        una configuración de VARIANTES (también `variante=`, el de antes)
//   n=<salidas>                 cuántas salidas hay (4 a 10); las cuatro primeras, las de siempre
//   i<k>  id de la salida añadida k (las de siempre no lo llevan)
//   f<k>  función de la salida añadida k
//   c<k>  carga (pieza del catálogo)          m<k>  conmutador (pieza del catálogo)
//   p<k>  GPIO                                u<k>  GPIO del pulso (atomizador por pulso)
//   x3=1  el calentador está montado (con e=1 o e=2, si falta, no lo está)
//   x0, x1, x2=0                la caja no lleva el atomizador A, el B o el ventilador
//   co=0                        la caja no lleva el sensor de CO₂ (SCD40); el SHT45 va siempre
//   mc=sht31, mc=bme280         el modelo del sensor de temperatura y humedad; sin él, SHT45
//   mo=scd41                    el del sensor de CO₂; sin él, SCD40
//   mc2=sht31, mc2=bme280       el segundo sensor de temperatura y humedad; sin él, no lo lleva
//   sc2=exterior                está fuera de la caja; sin él, dentro
//   fl=1, so=1                  flotador del depósito y sonda del sustrato
//   s1=<GPIO>, s2=<GPIO>        las sondas de humedad del suelo; sin ellos, no las lleva
//   ba=<GPIO>                   el flotador de la bandeja del riego; sin él, no lo lleva
//   pd, ps, sda, scl            sus GPIO y los del bus I²C
//   e=2                         lo manda el formulario: una casilla que falta es «no». Con e=1
//                               (el formulario de antes del firmware 0.31.0, que solo tenía la
//                               casilla del calentador) lo demás que falta se da por montado
//   accion=anadir&nueva=<funcion>, accion=quitar-<k>   añadir o quitar una salida añadida

import { AVISO_BME280, compartenDireccion, esModeloClima, esModeloClima2, esSitioClima, nombreModelo } from "@/lib/api-estacion/modelos-sensor";
import {
  MAX_PWM,
  MAX_SALIDAS,
  PINES_FABRICA,
  modeloDeEstacion,
  modeloDeFabrica,
  pinesLibres,
  usosPin,
  validarUsosPin,
  idSalidaValido,
  esFuncionConocida,
  type ModeloComposicion,
  type PinesSuelo,
} from "@/lib/api-estacion/composicion";
import {
  FUNCIONES_SALIDA,
  IDS_ACTUADOR,
  esIdFijo,
  nombreSalida,
  type Ajustes,
  type ComposicionEstacion,
  type FuncionConocida,
} from "@/lib/api-estacion/tipos";
import { PIEZAS_CONMUTADOR, piezaCarga, piezaConmutador, piezaDe } from "@/lib/componentes/catalogo";
import type { PiezaMontada } from "@/lib/composicion";
import {
  CARGA_POR_DEFECTO,
  VARIANTES,
  conScd40,
  configuracionDe,
  esVariante,
  pinSensor,
  sondasDeSuelo,
  type Configuracion,
  type PinSensor,
  type SalidaDeCaja,
  type Variante,
} from "./datos";

export type Parametros = Record<string, string | string[] | undefined>;

/** Un error de un campo del formulario: `campo` es el `name` del control. */
export interface ErrorCampo {
  campo: string;
  mensaje: string;
}

export interface EstadoConfigurador {
  configuracion: Configuracion;
  /** El preajuste elegido, si la configuración es exactamente uno. */
  preajuste: Variante | null;
  errores: ErrorCampo[];
  /** Lo que no impide montarla pero conviene saber. */
  avisos: string[];
}

const uno = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

function entero(v: string | undefined): number | null {
  if (v === undefined || v.trim() === "" || !/^\d{1,2}$/.test(v.trim())) return null;
  return Number(v.trim());
}

/** El id de una salida añadida nueva para esa función: `luz`, `bomba`, `atomizador_c`, `ventilador_2`… */
export function idNuevo(funcion: FuncionConocida, usados: readonly string[]): string {
  const bases: Record<FuncionConocida, string[]> = {
    humedad: ["atomizador_c", "atomizador_d", "atomizador_e", "atomizador_f", "atomizador_g", "atomizador_h"],
    extraccion: ["ventilador_2", "ventilador_3", "ventilador_4", "ventilador_5", "ventilador_6", "ventilador_7"],
    calor: ["calentador_2", "calentador_3", "calentador_4", "calentador_5", "calentador_6", "calentador_7"],
    luz: ["luz", "luz_2", "luz_3", "luz_4", "luz_5", "luz_6"],
    recirculacion: ["recirculacion", "recirculacion_2", "recirculacion_3", "recirculacion_4", "recirculacion_5", "recirculacion_6"],
    rellenado: ["bomba", "bomba_2", "bomba_3", "bomba_4", "bomba_5", "bomba_6"],
    riego: ["bomba_riego", "bomba_riego_2", "bomba_riego_3", "bomba_riego_4", "bomba_riego_5", "bomba_riego_6"],
    secado: ["deshumidificador", "secado_2", "secado_3", "secado_4", "secado_5", "secado_6"],
    frio: ["frio", "frio_2", "frio_3", "frio_4", "frio_5", "frio_6"],
    co2: ["valvula_co2", "co2_2", "co2_3", "co2_4", "co2_5", "co2_6"],
  };
  return bases[funcion].find((id) => !usados.includes(id))!;
}

/**
 * El modelo de composición de la placa que corresponde a una configuración (para validar sus
 * pines). Con las reglas del firmware 0.31.0 (`piezas_ausentes`): una de las cuatro de siempre
 * que la caja no lleva deja libre su pin. `pideAusentes` dice si la caja depende de eso.
 */
export function modeloDeConfiguracion(c: Configuracion): ModeloComposicion {
  return {
    piezasAusentes: true,
    scd40Instalado: conScd40(c),
    salidas: c.salidas.map((s) => ({
      id: s.id,
      funcion: s.funcion,
      conmutador: s.conmutador,
      activoBajo: s.activoBajo,
      pin: s.pin,
      pinPulso: s.funcion === "humedad" ? s.pinPulso : null,
      instalada: s.instalada,
    })),
    deposito: pinSensor(c, "PIN_NIVEL_DEPOSITO"),
    sustrato: pinSensor(c, "PIN_SONDA_SUSTRATO"),
    sda: pinSensor(c, "PIN_I2C_SDA"),
    scl: pinSensor(c, "PIN_I2C_SCL"),
    ...(c.suelo ? { suelo: c.suelo } : {}),
    ...(typeof c.bandeja === "number" ? { bandeja: c.bandeja } : {}),
  };
}

/** El `name` de la casilla «La caja lleva…» de la salida de siempre número `k` (`x0` a `x3`). */
export const campoInstalada = (k: number) => `x${k}`;
/** El `name` de la casilla del SCD40. */
export const CAMPO_SCD40 = "co";
/** El `name` de los desplegables con el modelo de los dos sensores del bus. */
export const CAMPO_MODELO_CLIMA = "mc";
export const CAMPO_MODELO_CO2 = "mo";
/** El `name` de los desplegables del segundo sensor de temperatura y humedad: su modelo (vacío, no lo lleva) y dónde está. */
export const CAMPO_CLIMA_2 = "mc2";
export const CAMPO_SITIO_CLIMA_2 = "sc2";
/** Los modelos del sensor de CO₂ que se ofrecen. */
export const MODELOS_CO2_CONFIGURADOR = ["scd40", "scd41"] as const;

/**
 * Lo que esta caja pide del firmware 0.31.0 (capacidad `piezas_ausentes`), en frases: estar
 * sin un atomizador, sin el ventilador o sin el SCD40, y reutilizar el pin del calentador que
 * no lleva (estar sin calentador, sin más, lo admiten todos los firmwares).
 */
export function pideAusentes(c: Configuracion): string[] {
  const pide: string[] = [];
  const faltan = c.salidas.filter((s) => esIdFijo(s.id) && s.id !== "calentador" && !s.instalada).map((s) => nombreSalida(s.id)).map((n) => n.charAt(0).toLowerCase() + n.slice(1));
  if (faltan.length > 0) pide.push(`una caja sin ${faltan.length > 1 ? `${faltan.slice(0, -1).join(", ")} ni ${faltan.at(-1)}` : faltan[0]}`);
  if (!conScd40(c)) pide.push("una caja sin sensor de CO₂ (SCD40)");
  const calentador = c.salidas.find((s) => s.id === "calentador");
  if (calentador && !calentador.instalada) {
    const m = modeloDeConfiguracion(c);
    if (usosPin(m).some((u) => u.pin === calentador.pin)) pide.push(`usar para otra cosa el GPIO ${calentador.pin} del calentador que la caja no lleva`);
  }
  return pide;
}

/** El `name` del control del formulario para un campo de la API (`salidas.<id>.pin` → `p4`). */
function campoDeApi(c: Configuracion, campoApi: string): string {
  const m = /^salidas\.([^.]+)\.(pin|pin_pulso)$/.exec(campoApi);
  if (m) {
    const k = c.salidas.findIndex((s) => s.id === m[1]);
    return `${m[2] === "pin" ? "p" : "u"}${k}`;
  }
  return (
    { "sensores.deposito.pin": "pd", "sensores.sustrato.pin": "ps", "i2c.sda": "sda", "i2c.scl": "scl", "sensores.suelo_1.pin": "s1", "sensores.suelo_2.pin": "s2", "sensores.bandeja.pin": "ba" } as Record<string, string>
  )[campoApi] ?? campoApi;
}

/** Lo que no deja montar la caja con esa configuración, con las reglas de la placa. */
export function validarConfiguracion(c: Configuracion): ErrorCampo[] {
  const errores: ErrorCampo[] = [];
  if (c.salidas.length > MAX_SALIDAS) errores.push({ campo: "n", mensaje: `Como mucho ${MAX_SALIDAS} salidas en una placa.` });
  const legible = (t: string) =>
    t
      .replace(/salidas\.([^.]+)\.pin_pulso/g, (_, id: string) => `el pulso de «${nombreSalida(id)}»`)
      .replace(/salidas\.([^.]+)\.pin/g, (_, id: string) => `«${nombreSalida(id)}»`)
      .replace("sensores.deposito.pin", "el flotador (aunque la caja no lo lleve, la placa le guarda su pin)")
      .replace("sensores.sustrato.pin", "la sonda (aunque la caja no la lleve, la placa le guarda su pin)")
      .replace("sensores.suelo_1.pin", "la sonda de humedad del suelo 1")
      .replace("sensores.suelo_2.pin", "la sonda de humedad del suelo 2")
      .replace("sensores.bandeja.pin", "el flotador de la bandeja")
      .replace("i2c.sda", "el SDA del bus")
      .replace("i2c.scl", "el SCL del bus");
  for (const e of validarUsosPin(usosPin(modeloDeConfiguracion(c)))) {
    errores.push({ campo: campoDeApi(c, e.campo), mensaje: `GPIO no válido: ${legible(e.motivo)}.` });
    // Un pin repetido se marca también en el otro campo: quien lo ha cambiado puede ser cualquiera de los dos.
    const otro = /ya lo usa (\S+)$/.exec(e.motivo)?.[1];
    if (otro) errores.push({ campo: campoDeApi(c, otro), mensaje: `GPIO repetido: también lo usa ${legible(e.campo)}.` });
  }
  const pwm = c.salidas.filter((s) => s.pwm).length;
  if (pwm > MAX_PWM) errores.push({ campo: "n", mensaje: `Como mucho ${MAX_PWM} salidas regulables por PWM.` });
  if (c.salidas.filter((s) => s.funcion === "riego").length > 1) {
    errores.push({ campo: "n", mensaje: "Como mucho una salida de riego por caja: el tope diario y el bloqueo son de una sola bomba." });
  }
  if (c.salidas.filter((s) => s.funcion === "secado").length > 1) {
    errores.push({ campo: "n", mensaje: "Como mucho un deshumidificador por caja." });
  }
  if (c.salidas.filter((s) => s.funcion === "frio").length > 1) {
    errores.push({ campo: "n", mensaje: "Como mucho un aparato de frío por caja." });
  }
  if (c.salidas.filter((s) => s.funcion === "co2").length > 1) {
    errores.push({ campo: "n", mensaje: "Como mucho una válvula de CO₂ por caja: el tope diario y el bloqueo son de una sola." });
  }
  c.salidas.forEach((s, k) => {
    const carga = piezaCarga(s.carga);
    if (s.instalada && carga?.pines === "salida_y_pulso" && s.pinPulso === null) {
      errores.push({ campo: `u${k}`, mensaje: "Un atomizador por pulso necesita el GPIO del contacto de su botón." });
    }
    if (s.funcion === "rellenado" && s.instalada && !c.flotador) {
      errores.push({ campo: "fl", mensaje: "La bomba de rellenado exige el flotador del depósito: es lo que la para." });
    }
    if (s.funcion === "co2" && s.instalada && !c.salidas.some((x) => x.funcion === "extraccion" && x.instalada)) {
      errores.push({ campo: `u${k}`, mensaje: "La válvula de CO₂ exige un ventilador de extracción montado: es lo que saca el gas si hay de más." });
    }
  });
  return errores;
}

/** Avisos de una configuración que se puede montar. */
export function avisosDe(c: Configuracion): string[] {
  const avisos: string[] = [];
  const nuevas = c.salidas.filter((s) => !esIdFijo(s.id));
  if (nuevas.some((s) => s.funcion === "luz" || s.funcion === "recirculacion" || s.funcion === "rellenado")) {
    avisos.push("La luz, la recirculación y la bomba de rellenado piden el firmware 0.21.0 o posterior (sus capacidades «luz», «recirculacion» y «rellenado»).");
  } else if (nuevas.length > 0) {
    avisos.push("Las salidas añadidas piden el firmware 0.21.0 o posterior (capacidad «salidas_extra»).");
  }
  if (nuevas.some((s) => s.funcion === "riego")) {
    avisos.push(
      "El riego pide el firmware 0.37.0 o posterior (capacidad «riego»). Si después instalas uno anterior, la placa no entiende la composición y deja sin conectar todas las salidas añadidas.",
    );
    if (typeof c.bandeja !== "number") {
      avisos.push("Falta el flotador de la bandeja del riego: es opcional, pero sin él nada para la bomba si el agua rebosa la maceta.");
    }
    if (sondasDeSuelo(c).length === 0) {
      avisos.push("Sin sonda de humedad del suelo solo se puede regar por horario, y la placa no puede saber si el agua llega a la tierra.");
    }
    if (!c.flotador) avisos.push("Sin el flotador del depósito, la bomba de riego puede funcionar en seco.");
  } else if (typeof c.bandeja === "number") {
    avisos.push("El flotador de la bandeja solo sirve con una bomba de riego, y pide el firmware 0.37.0 o posterior.");
  }
  if (nuevas.some((s) => s.funcion === "secado")) {
    avisos.push(
      "El deshumidificador pide el firmware 0.39.0 o posterior (capacidad «secado») y una humedad máxima en las consignas: sin ella no enciende. Con un firmware anterior su salida se queda sin conectar y lo demás sigue igual.",
    );
  }
  if (nuevas.some((s) => s.funcion === "frio")) {
    avisos.push(
      "El aparato de frío pide el firmware 0.40.0 o posterior (capacidad «frio») y una temperatura máxima en las consignas: sin ella no enciende. Si no lleva compresor (una Peltier), dilo en «Placa y composición». Con un firmware anterior su salida se queda sin conectar y lo demás sigue igual.",
    );
  }
  if (nuevas.some((s) => s.funcion === "co2")) {
    avisos.push(
      "El CO₂ es un gas asfixiante, y el sensor de la caja no mide la habitación: ponla en un sitio ventilado, con la botella fuera del dormitorio y un detector de CO₂ de ambiente. Nunca en un sótano sin ventilación.",
    );
    avisos.push(
      "La válvula de CO₂ pide el firmware 0.41.0 o posterior (capacidad «co2»), un CO₂ mínimo en las consignas y un horario de luz: sin ellos no se abre. Con un firmware anterior su salida se queda sin conectar, y lo que la mantiene cerrada es que sea normalmente cerrada.",
    );
    if (!conScd40(c)) avisos.push("Sin SCD40 la válvula de CO₂ no se abre nunca: es lo que mide si hace falta y si hay de más.");
  }
  if (c.modeloClima && c.modeloClima !== "sht45") {
    avisos.push(
      `El ${nombreModelo(c.modeloClima, "sht45")} pide el firmware 0.38.0 o posterior (capacidad «modelos_sensor») y hay que declararlo en «Placa y composición»: con uno anterior la placa no lo lee y no enciende la niebla ni el calor.`,
    );
  }
  if (c.modeloClima === "bme280") avisos.push(`BME280. ${AVISO_BME280}`);
  if (c.clima2) {
    avisos.push(
      `El segundo sensor de temperatura y humedad pide el firmware 0.48.0 o posterior (capacidad «clima_2») y hay que declararlo en «Placa y composición»: con uno anterior la placa no le habla. Solo informa: la caja sigue regulando con el principal.`,
    );
    if (c.clima2.modelo === "bme280") {
      avisos.push("Un BME280 de segundo sensor da ±3 % de humedad y solo entre el 20 y el 80 %: junto a un sensor al 90 % la diferencia entre los dos puede ser toda suya.");
    }
  }
  const ausentes = pideAusentes(c);
  if (ausentes.length > 0) {
    const frase = ausentes.length > 1 ? `${ausentes.slice(0, -1).join(", ")} y ${ausentes.at(-1)}` : ausentes[0];
    avisos.push(
      `${frase.charAt(0).toUpperCase()}${frase.slice(1)} ${ausentes.length > 1 ? "piden" : "pide"} el firmware 0.31.0 o posterior (capacidad «piezas_ausentes»): con uno anterior la placa da esas piezas por montadas.`,
    );
  }
  if (!conScd40(c)) {
    avisos.push(
      c.salidas.some((s) => s.funcion === "extraccion" && s.instalada)
        ? "Sin SCD40 no hay control por CO₂: el ventilador solo hace la renovación periódica."
        : "Sin SCD40 no hay medida ni control de CO₂.",
    );
  }
  if (sondasDeSuelo(c).length > 0) {
    avisos.push("Las sondas de humedad del suelo piden el firmware 0.36.0 o posterior (capacidad «suelo»), y hay que calibrarlas al montarlas.");
  }
  if (c.salidas.some((s) => s.instalada && s.pin === 14)) {
    avisos.push("El GPIO 14 emite una señal al arrancar según la bibliografía: un relé en él puede hacer clic en cada arranque (sin confirmar en la placa).");
  }
  if (c.salidas.some((s) => s.conmutador === "sin_declarar" && s.instalada)) {
    avisos.push("Hay salidas sin declarar: se dibujan con un MOSFET, o con un relé si son activas a nivel bajo. Declara lo que montes en la subsección «Placa y composición» de la estación.");
  }
  if (c.salidas.some((s) => s.funcion === "extraccion" && s.instalada && s.conmutador === "rele")) {
    avisos.push("Un ventilador en un relé gira siempre al 100 %: la potencia del ventilador no se puede bajar.");
  }
  return avisos;
}

/** La salida que sale de una pieza de conmutador del catálogo. */
function conConmutador(s: SalidaDeCaja, idPieza: string | undefined): SalidaDeCaja {
  const pieza = idPieza ? piezaConmutador(idPieza) : undefined;
  if (!pieza) return s;
  return { ...s, conmutador: pieza.conmutador, activoBajo: pieza.activoBajo, modulo: pieza.id };
}

/** El estado del configurador que dicen los parámetros de la URL (sin aplicar `accion`). */
export function leerConfigurador(parametros: Parametros): EstadoConfigurador {
  const p = (nombre: string) => uno(parametros[nombre]);
  const pedido = p("preajuste") ?? p("variante");
  const n = entero(p("n"));
  if (n === null) {
    const preajuste: Variante = esVariante(pedido) ? pedido : "base";
    const configuracion = configuracionDe(preajuste);
    return { configuracion, preajuste, errores: [], avisos: avisosDe(configuracion) };
  }
  // e=2: el formulario de ahora, con una casilla por pieza. e=1: el de antes, solo con la del calentador.
  const enviado = p("e") === "1" || p("e") === "2";
  const todasLasCasillas = p("e") === "2";
  const lleva = (nombre: string, conCasilla: boolean) => (conCasilla ? p(nombre) === "1" : p(nombre) !== "0");
  const total = Math.min(Math.max(n, IDS_ACTUADOR.length), MAX_SALIDAS);
  const salidas: SalidaDeCaja[] = [];
  const usados: string[] = [...IDS_ACTUADOR];
  for (let k = 0; k < total; k++) {
    const fija = k < IDS_ACTUADOR.length;
    let id: string;
    let funcion: FuncionConocida;
    if (fija) {
      id = IDS_ACTUADOR[k];
      funcion = ({ atomizador_a: "humedad", atomizador_b: "humedad", ventilador: "extraccion", calentador: "calor" } as const)[IDS_ACTUADOR[k]];
    } else {
      const f = p(`f${k}`);
      funcion = esFuncionConocida(f) ? f : "luz";
      const pedidoId = p(`i${k}`);
      id = pedidoId && idSalidaValido(pedidoId) && !usados.includes(pedidoId) ? pedidoId : idNuevo(funcion, usados);
      usados.push(id);
    }
    const pedidaCarga = piezaCarga(p(`c${k}`) ?? "");
    const carga = pedidaCarga && pedidaCarga.funcion === funcion ? pedidaCarga.id : CARGA_POR_DEFECTO[funcion];
    const pin = entero(p(`p${k}`)) ?? (fija ? PINES_FABRICA[id as keyof typeof PINES_FABRICA] : -1);
    const pulso = entero(p(`u${k}`));
    const base: SalidaDeCaja = {
      id,
      funcion,
      carga,
      conmutador: "mosfet",
      modulo: "mosfet-modulo",
      activoBajo: false,
      pin,
      pinPulso: funcion === "humedad" && piezaCarga(carga)?.pines === "salida_y_pulso" ? pulso : null,
      instalada: !fija ? true : lleva(campoInstalada(k), id === "calentador" ? enviado : todasLasCasillas),
      pwm: false,
    };
    salidas.push(conConmutador(base, p(`m${k}`) ?? "mosfet-modulo"));
  }
  const pines: Partial<Record<PinSensor, number>> = {};
  const pinDe = (nombre: string, pin: PinSensor, fabrica: number) => {
    const v = entero(p(nombre));
    if (v !== null && v !== fabrica) pines[pin] = v;
  };
  pinDe("pd", "PIN_NIVEL_DEPOSITO", PINES_FABRICA.deposito);
  pinDe("ps", "PIN_SONDA_SUSTRATO", PINES_FABRICA.sustrato);
  pinDe("sda", "PIN_I2C_SDA", PINES_FABRICA.sda);
  pinDe("scl", "PIN_I2C_SCL", PINES_FABRICA.scl);
  const suelo: PinesSuelo = { suelo_1: entero(p("s1")), suelo_2: entero(p("s2")) };
  const bandeja = entero(p("ba"));
  const clima = p(CAMPO_MODELO_CLIMA);
  const co2 = p(CAMPO_MODELO_CO2);
  const clima2 = p(CAMPO_CLIMA_2);
  const sitioPedido = p(CAMPO_SITIO_CLIMA_2);
  const sitio2 = esSitioClima(sitioPedido) ? sitioPedido : undefined;
  const configuracion: Configuracion = {
    salidas,
    flotador: p("fl") === "1",
    sonda: p("so") === "1",
    ...(lleva(CAMPO_SCD40, todasLasCasillas) ? {} : { scd40: false }),
    ...(esModeloClima(clima) && clima !== "sht45" ? { modeloClima: clima } : {}),
    ...(co2 === "scd41" ? { modeloCo2: co2 } : {}),
    ...(suelo.suelo_1 !== null || suelo.suelo_2 !== null ? { suelo } : {}),
    ...(bandeja !== null ? { bandeja } : {}),
    ...(esModeloClima2(clima2) ? { clima2: { modelo: clima2, ...(sitio2 === "exterior" ? { sitio: sitio2 } : {}) } } : {}),
    ...(Object.keys(pines).length > 0 ? { pines } : {}),
  };
  const errores = validarConfiguracion(configuracion);
  // Como la placa (`validar_composicion`): dos sensores que se buscarían en la misma dirección no conviven.
  if (configuracion.clima2 && compartenDireccion(configuracion.modeloClima ?? "sht45", configuracion.clima2.modelo)) {
    errores.push({
      campo: CAMPO_CLIMA_2,
      mensaje:
        configuracion.clima2.modelo === "sht31"
          ? "Dos SHT31 compartirían dirección I²C (el principal puede contestar en la 0x45, la del segundo): pon de segundo un BME280."
          : "Dos BME280 compartirían dirección I²C (la 0x76 o la 0x77): pon de segundo un SHT31 con ADDR a 3V3 (0x45).",
    });
  }
  salidas.forEach((s, k) => {
    if (s.pin < 0) errores.push({ campo: `p${k}`, mensaje: "Elige el GPIO de esta salida." });
  });
  const iguales = (v: Variante) => parametrosDe(configuracionDe(v)).toString() === parametrosDe(configuracion).toString();
  const preajuste = VARIANTES.map((v) => v.id).find(iguales) ?? null;
  return { configuracion, preajuste, errores, avisos: avisosDe(configuracion) };
}

/** Los parámetros de la URL que dicen esa configuración (la forma canónica). */
export function parametrosDe(c: Configuracion): URLSearchParams {
  const q = new URLSearchParams();
  q.set("n", String(c.salidas.length));
  c.salidas.forEach((s, k) => {
    if (k >= IDS_ACTUADOR.length) {
      q.set(`i${k}`, s.id);
      q.set(`f${k}`, s.funcion);
    }
    q.set(`c${k}`, s.carga);
    const modulo = s.modulo && piezaConmutador(s.modulo) ? s.modulo : (piezaDe(s.conmutador, s.activoBajo)?.id ?? (s.activoBajo ? "rele-activo-bajo" : "mosfet-modulo"));
    q.set(`m${k}`, modulo);
    if (s.pin >= 0) q.set(`p${k}`, String(s.pin));
    if (s.pinPulso !== null) q.set(`u${k}`, String(s.pinPulso));
    if (s.id === "calentador") q.set("x3", s.instalada ? "1" : "0");
    else if (esIdFijo(s.id) && !s.instalada) q.set(campoInstalada(k), "0");
  });
  if (!conScd40(c)) q.set(CAMPO_SCD40, "0");
  if (c.modeloClima && c.modeloClima !== "sht45") q.set(CAMPO_MODELO_CLIMA, c.modeloClima);
  if (c.modeloCo2 === "scd41") q.set(CAMPO_MODELO_CO2, c.modeloCo2);
  if (c.flotador) q.set("fl", "1");
  if (c.sonda) q.set("so", "1");
  for (const { n, pin } of sondasDeSuelo(c)) q.set(`s${n}`, String(pin));
  if (typeof c.bandeja === "number") q.set("ba", String(c.bandeja));
  if (c.clima2) {
    q.set(CAMPO_CLIMA_2, c.clima2.modelo);
    if (c.clima2.sitio === "exterior") q.set(CAMPO_SITIO_CLIMA_2, c.clima2.sitio);
  }
  const pin = (nombre: string, p: PinSensor) => {
    if (c.pines?.[p] !== undefined) q.set(nombre, String(c.pines[p]));
  };
  pin("pd", "PIN_NIVEL_DEPOSITO");
  pin("ps", "PIN_SONDA_SUSTRATO");
  pin("sda", "PIN_I2C_SDA");
  pin("scl", "PIN_I2C_SCL");
  return q;
}

/**
 * La configuración tras la `accion` del formulario: añadir una salida de la función `nueva`
 * (en el primer GPIO libre) o quitar una añadida. `null` si no hay acción o no vale.
 */
export function aplicarAccion(c: Configuracion, parametros: Parametros): Configuracion | null {
  const accion = uno(parametros.accion);
  if (!accion) return null;
  if (accion === "anadir") {
    const f = uno(parametros.nueva);
    if (!esFuncionConocida(f) || c.salidas.length >= MAX_SALIDAS) return null;
    const libres = pinesLibres(modeloDeConfiguracion(c));
    const id = idNuevo(f, c.salidas.map((s) => s.id));
    const pieza = PIEZAS_CONMUTADOR[0];
    const nueva: SalidaDeCaja = {
      id,
      funcion: f,
      carga: CARGA_POR_DEFECTO[f],
      conmutador: pieza.conmutador,
      modulo: pieza.id,
      activoBajo: pieza.activoBajo,
      pin: libres[0] ?? -1,
      pinPulso: null,
      instalada: true,
      pwm: false,
    };
    return { ...c, salidas: [...c.salidas, nueva] };
  }
  const m = /^quitar-(\d+)$/.exec(accion);
  if (m) {
    const k = Number(m[1]);
    if (k < IDS_ACTUADOR.length || k >= c.salidas.length) return null;
    return { ...c, salidas: c.salidas.filter((_, i) => i !== k) };
  }
  return null;
}

/** Lo que la web sabe de una estación para sacar su configuración. */
export interface DatosEstacion {
  ajustes: Pick<Ajustes, "calentador_instalado" | "deposito_sensor" | "sonda_sustrato" | "salidas_activas_bajo"> | null;
  composicion?: ComposicionEstacion | null;
  piezas?: readonly PiezaMontada[];
  /** El modelo del sensor de CO₂ que ha identificado la placa (`GET /api/placa`), si se sabe. */
  modeloCo2?: string | null;
}

export interface ConfiguracionDeEstacion {
  configuracion: Configuracion;
  /** Lo que no se sabe y se ha supuesto, en frases. */
  supuestos: string[];
}

/**
 * La configuración de una estación: su composición (o la de fábrica con su polaridad si el
 * firmware no la tiene), con la carga y el módulo que la web tenga apuntados en sus piezas
 * (si casan con lo que dice la placa). `null` sin ajustes ni composición: no se inventa.
 */
export function configuracionDeEstacion(d: DatosEstacion): ConfiguracionDeEstacion | null {
  if (!d.ajustes && !d.composicion) return null;
  const supuestos: string[] = [];
  const modelo = d.composicion ? modeloDeEstacion(d.composicion) : modeloDeFabrica(undefined, d.ajustes?.salidas_activas_bajo ?? []);
  if (!d.composicion) {
    supuestos.push(
      "La placa no dice su composición (firmware anterior al 0.21.0): los pines son los de fábrica y lo que conmuta cada salida sale de su polaridad.",
    );
  }
  const piezas = d.piezas ?? [];
  const pieza = (elemento: string, rol: string) => piezas.find((p) => p.elemento === elemento && p.rol === rol)?.pieza ?? null;
  const sinDeclarar: string[] = [];
  const salidas: SalidaDeCaja[] = [];
  for (const s of modelo.salidas) {
    if (!(FUNCIONES_SALIDA as readonly string[]).includes(s.funcion)) {
      supuestos.push(`La salida «${s.id}» tiene una función que esta web no conoce (${s.funcion}): no se dibuja.`);
      continue;
    }
    const funcion = s.funcion as FuncionConocida;
    const apuntada = piezaCarga(pieza(s.id, "carga") ?? "");
    const pulso = funcion === "humedad" && s.pinPulso !== null;
    const carga = apuntada && apuntada.funcion === funcion && (apuntada.pines === "salida_y_pulso") === pulso ? apuntada.id : pulso ? "atomizador-pulso" : CARGA_POR_DEFECTO[funcion];
    const modulo = piezaConmutador(pieza(s.id, "conmutador") ?? "");
    const instalada = d.composicion?.salidas[s.id]?.instalada ?? (s.id === "calentador" ? (d.ajustes?.calentador_instalado ?? true) : s.instalada);
    if (instalada && s.conmutador === "sin_declarar") sinDeclarar.push(s.id);
    salidas.push({
      id: s.id,
      funcion,
      carga,
      conmutador: s.conmutador,
      ...(modulo && modulo.conmutador === s.conmutador && modulo.activoBajo === s.activoBajo ? { modulo: modulo.id } : {}),
      activoBajo: s.activoBajo,
      pin: s.pin,
      pinPulso: funcion === "humedad" ? s.pinPulso : null,
      instalada,
      pwm: d.composicion?.salidas[s.id]?.pwm ?? false,
    });
  }
  if (sinDeclarar.length > 0) {
    const una = sinDeclarar.length === 1;
    const nombres = sinDeclarar.map((id) => `«${nombreSalida(id)}»`);
    supuestos.push(
      `${nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}` : nombres[0]} no ${una ? "tiene" : "tienen"} declarado qué ${una ? "la" : "las"} conmuta: se ${una ? "dibuja" : "dibujan"} con un MOSFET, o con un relé si ${una ? "es activa" : "son activas"} a nivel bajo. Se declara en la subsección «Placa y composición».`,
    );
  }
  const pines: Partial<Record<PinSensor, number>> = {};
  if (modelo.deposito !== PINES_FABRICA.deposito) pines.PIN_NIVEL_DEPOSITO = modelo.deposito;
  if (modelo.sustrato !== PINES_FABRICA.sustrato) pines.PIN_SONDA_SUSTRATO = modelo.sustrato;
  if (modelo.sda !== PINES_FABRICA.sda) pines.PIN_I2C_SDA = modelo.sda;
  if (modelo.scl !== PINES_FABRICA.scl) pines.PIN_I2C_SCL = modelo.scl;
  return {
    configuracion: {
      salidas,
      flotador: d.ajustes?.deposito_sensor ?? false,
      sonda: d.ajustes?.sonda_sustrato ?? false,
      ...(d.composicion?.sensores?.scd40?.instalado === false ? { scd40: false } : {}),
      ...(modelo.modeloClima && modelo.modeloClima !== "sht45" ? { modeloClima: modelo.modeloClima } : {}),
      ...(d.modeloCo2 && d.modeloCo2 !== "scd40" ? { modeloCo2: d.modeloCo2 } : {}),
      ...(sondasDeSuelo(modelo).length > 0 ? { suelo: modelo.suelo } : {}),
      ...(typeof modelo.bandeja === "number" ? { bandeja: modelo.bandeja } : {}),
      ...(modelo.clima2?.instalado ? { clima2: { modelo: modelo.clima2.modelo, ...(modelo.clima2.sitio === "exterior" ? { sitio: modelo.clima2.sitio } : {}) } } : {}),
      ...(Object.keys(pines).length > 0 ? { pines } : {}),
    },
    supuestos,
  };
}
