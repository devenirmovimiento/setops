// La línea junto al título de cada panel del acordeón de «Configuración» y de «Placa y
// composición» de una estación (y de lo que va plegado): el valor actual, para no tener que
// abrirlo a ciegas. Sale de lo que ya tiene el contexto del panel (`secciones/contexto.ts`: estado
// y consignas del recolector, funciones, alertas calladas, la propia estación y, en «Placa y
// composición», la placa que ya ha leído `ctx.datosPlaca()` con lo que la web guarda de ella), sin
// preguntar nada más a la placa. Lo que no está ahí sin preguntar (p. ej. la altitud, que vive en
// `/api/ajustes`) no se resume: el resumen dice lo que hay dentro. Sin React: lo usan el panel y
// los tests.

import { CAPACIDADES, type Consignas, type EstadoEstacion, type FuncionesEstacion } from "./api-estacion/tipos";
import { regula } from "./api-estacion/consignas";
import { textoHumedad } from "./consignas-formulario";
import { textoMinuto } from "./api-estacion/funciones";
import type { Estacion } from "./estaciones";
import { formatoFecha } from "./fechas";
import { resumenCo2, resumenRiego } from "./funciones-formulario";
import { llevaCo2 } from "./piezas-caja";
import type { FilaSalida, FilaSensor } from "./placas";
import type { IdSeccionEstacion } from "./secciones-estacion";

/** Lo que necesita el resumen: un trozo del contexto del panel. */
export interface DatosResumen {
  estacion: Pick<Estacion, "nombre" | "nombre_red" | "capacidades" | "plazas" | "tiene_token" | "tiene_camara">;
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  funciones: FuncionesEstacion | null;
  /** Reglas de alerta calladas en esta caja. */
  calladas: number;
  /** La estación pide token en las escrituras. */
  loPide: boolean;
  /** Solo en «Placa y composición»: lo que ya se ha leído de la placa y lo que la web guarda de ella. */
  placa?: DatosResumenPlaca;
}

/** Lo de «Placa y composición» que usan sus resúmenes, sacado de `ctx.datosPlaca()` y de la base. */
export interface DatosResumenPlaca {
  salidas: readonly Pick<FilaSalida, "id" | "funcion" | "instalada" | "encendida" | "conmutador">[];
  sensores: readonly Pick<FilaSensor, "nombre" | "instalado" | "responde">[];
  /** El estado es de ahora: sin eso, «encendidas» sería de un estado viejo. */
  enVivo: boolean;
  /** Los cables del esquema de conexión; `null` si la web no sabe cómo está montada. */
  cables: number | null;
  /** s Unix del último cambio apuntado de la composición; `null` si no hay ninguno. */
  ultimoCambio_s: number | null;
  /** La potencia apuntada de cada salida (`consumo_salidas`). */
  consumo: Partial<Record<string, { potencia_w: number | null }>>;
  /** Las luces de las que se ha dicho cuánta luz dan (`luz_lamparas`). */
  lamparas: readonly string[];
  zona: string;
}

function numero(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

function tiene(estacion: DatosResumen["estacion"], capacidad: string): boolean {
  return estacion.capacidades?.includes(capacidad) ?? false;
}

/** «a», «a y b», «a, b y c». */
function enumerar(partes: readonly string[], y = "y"): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} ${y} ${partes[partes.length - 1]}`;
}

function resumenConsignas({ consignas, estado }: DatosResumen): string {
  const co2 = llevaCo2(estado);
  if (!consignas) return `humedad,${co2 ? " CO₂," : ""} temperatura y tiempos máximos`;
  return [
    textoHumedad(consignas, false),
    ...(co2 ? [regula(consignas, "co2") ? `CO₂ ${numero(consignas.co2.maximo_ppm)} ppm` : "CO₂ sin límite"] : []),
    regula(consignas, "temperatura") ? `${numero(consignas.temperatura.objetivo_c)} °C` : "temperatura sin regular",
  ].join(" · ");
}

function resumenFunciones({ estacion, funciones, estado }: DatosResumen): string {
  const luz = tiene(estacion, CAPACIDADES.luz);
  const aire = tiene(estacion, CAPACIDADES.recirculacion);
  const bomba = tiene(estacion, CAPACIDADES.rellenado);
  const riego = tiene(estacion, CAPACIDADES.riego);
  const secado = tiene(estacion, CAPACIDADES.secado);
  const frio = tiene(estacion, CAPACIDADES.frio);
  const co2 = tiene(estacion, CAPACIDADES.co2);
  if (!funciones) {
    return enumerar([luz ? "horario de la luz" : null, aire ? "recirculación" : null, bomba ? "bomba de rellenado" : null, riego ? "riego" : null, secado ? "deshumidificador" : null, frio ? "aparato de frío" : null, co2 ? "válvula de CO₂" : null].filter((x): x is string => x !== null));
  }
  const partes: string[] = [];
  if (luz && funciones.luz.apagada) partes.push("luz siempre apagada");
  else if (luz) partes.push(`luz de ${textoMinuto(funciones.luz.encender_min)} a ${textoMinuto(funciones.luz.apagar_min)}${funciones.luz.brillo_pct !== undefined && funciones.luz.brillo_pct < 100 ? ` al ${funciones.luz.brillo_pct} %` : ""}`);
  const propias = Object.values(funciones.luces ?? {}).filter(Boolean).length;
  if (luz && propias > 0) partes.push(propias === 1 ? "una luz con su propia programación" : `${propias} luces con su propia programación`);
  if (aire && funciones.recirculacion.continua) partes.push("aire siempre en marcha");
  else if (aire) partes.push(`aire ${funciones.recirculacion.duracion_s} s cada ${numero(funciones.recirculacion.periodo_s / 60)} min`);
  if (bomba) {
    const n = funciones.rellenado.rellenados_dia_max;
    partes.push(`bomba hasta ${n} ${n === 1 ? "llenado" : "llenados"} al día`);
  }
  // El riego viene apagado en todas: solo se cuenta el que está puesto.
  if (riego && funciones.riego && funciones.riego.modo !== "apagado") partes.push(`riego ${resumenRiego(funciones.riego)}`);
  // Los parámetros del deshumidificador vienen siempre: solo se cuentan si la caja lo lleva.
  if (secado && funciones.secado && Object.values(estado?.actuadores ?? {}).some((a) => a.funcion === "secado" && a.instalado)) {
    partes.push(`deshumidificador ${{ ventilar_primero: "tras ventilar", solo_secar: "sin ventilar", a_la_vez: "a la vez que ventila" }[funciones.secado.orden]}`);
  }
  if (frio && funciones.frio && Object.values(estado?.actuadores ?? {}).some((a) => a.funcion === "frio" && a.instalado)) {
    partes.push(`frío ${{ ventilar_primero: "tras ventilar", solo_enfriar: "sin ventilar", a_la_vez: "a la vez que ventila" }[funciones.frio.orden]}`);
  }
  if (co2 && funciones.co2 && estado?.co2) partes.push(`CO₂ en ${resumenCo2(funciones.co2)}`);
  return partes.join(" · ");
}

/**
 * Lo que lleva la caja según su estado: el calentador y los sensores opcionales que su firmware
 * conoce («con calentador · flotador · sin sonda del sustrato»). Sin estado, lo que hay dentro.
 */
function resumenInstalacion({ estacion, estado }: DatosResumen): string {
  const conDeposito = tiene(estacion, CAPACIDADES.deposito);
  const conSustrato = tiene(estacion, CAPACIDADES.sustrato);
  if (!estado) {
    return enumerar(
      ["calentador", "altitud", "CO₂", conDeposito ? "flotador del depósito" : null, conSustrato ? "sonda del sustrato" : null].filter(
        (x): x is string => x !== null,
      ),
    );
  }
  const lleva: string[] = [];
  const falta: string[] = [];
  (estado.actuadores.calentador?.instalado ? lleva : falta).push("calentador");
  if (conDeposito || estado.sensores.deposito) (estado.sensores.deposito?.instalado ? lleva : falta).push("flotador");
  if (conSustrato || estado.sensores.sustrato) (estado.sensores.sustrato ? lleva : falta).push("sonda del sustrato");
  return [lleva.length ? `con ${lleva.join(" · ")}` : null, falta.length ? `sin ${enumerar(falta, "ni")}` : null]
    .filter(Boolean)
    .join(" · ");
}

function resumenAlertas({ calladas }: DatosResumen): string {
  if (calladas === 0) return "avisa de todo";
  return calladas === 1 ? "1 callada" : `${calladas} calladas`;
}

function resumenToken({ estacion, loPide }: DatosResumen): string {
  return `${loPide ? "lo pide" : "no lo pide"} · ${estacion.tiene_token ? "guardado" : "sin guardar"}`;
}

/** Con signo siempre («+1,5», «−0,3», «0»): es lo que se suma. */
function conSigno(v: number): string {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "−"}${numero(Math.abs(r))}`;
}

/** El modelo tal cual («SHT45»); un nombre común, en minúscula dentro de la frase. */
function enFrase(nombre: string): string {
  return /^[A-Z0-9]+$/.test(nombre) ? nombre : nombre.charAt(0).toLowerCase() + nombre.slice(1);
}

/** Las salidas que la caja lleva: las que no dicen que no están instaladas. */
function salidasMontadas(placa: DatosResumenPlaca) {
  return placa.salidas.filter((s) => s.instalada !== false);
}

function resumenSalidas({ placa }: DatosResumen): string {
  const montadas = placa ? salidasMontadas(placa) : [];
  if (!placa || montadas.length === 0) return "el pin y el estado de cada salida";
  const total = `${montadas.length} ${montadas.length === 1 ? "salida" : "salidas"}`;
  if (!placa.enVivo || montadas.every((s) => s.encendida === null)) return total;
  const encendidas = montadas.filter((s) => s.encendida === true).length;
  return `${total} · ${encendidas === 0 ? "ninguna encendida" : encendidas === 1 ? "1 encendida" : `${encendidas} encendidas`}`;
}

function resumenSensores({ placa }: DatosResumen): string {
  const sabidos = (placa?.sensores ?? []).filter((s) => s.instalado !== false && s.responde !== null);
  if (sabidos.length === 0) return "cada sensor, su conexión y su última lectura";
  const verbo = (n: number) => (n === 1 ? "responde" : "responden");
  const bien = sabidos.filter((s) => s.responde).map((s) => enFrase(s.nombre));
  const mal = sabidos.filter((s) => !s.responde).map((s) => enFrase(s.nombre));
  return [bien.length ? `${enumerar(bien)} ${verbo(bien.length)}` : null, mal.length ? `${enumerar(mal)} no ${verbo(mal.length)}` : null]
    .filter(Boolean)
    .join(" · ");
}

/** Los conmutadores sin declarar de las salidas montadas (solo los firmwares con la capacidad `composicion` lo dicen). */
function resumenPiezas({ placa }: DatosResumen): string {
  const montadas = placa ? salidasMontadas(placa) : [];
  if (!montadas.some((s) => s.conmutador !== null)) return "qué lleva cada salida, sus pines y sus conmutadores";
  const sinDeclarar = montadas.filter((s) => s.conmutador === "sin_declarar").length;
  return sinDeclarar === 0 ? "todo declarado" : `${sinDeclarar} sin declarar`;
}

function resumenEsquema({ placa }: DatosResumen): string {
  if (!placa || placa.cables === null) return "el cableado de la estación";
  return placa.cables === 1 ? "1 cable" : `${placa.cables} cables`;
}

function resumenCambios({ placa }: DatosResumen): string {
  if (!placa) return "lo que ha cambiado en la composición";
  if (placa.ultimoCambio_s === null) return "ninguno apuntado";
  return `el último, ${formatoFecha("fecha", placa.zona).format(new Date(placa.ultimoCambio_s * 1000))}`;
}

/** Lo que se suma a lo que mide el SHT45: corregido menos medido, del último estado. */
function resumenCorreccion({ estacion, estado }: DatosResumen): string {
  if (!tiene(estacion, CAPACIDADES.correccion_sht45)) return "el firmware no la admite";
  const sht45 = estado?.sensores.sht45;
  const medido = sht45?.medido;
  if (!sht45 || !medido) return "lo que se suma a la humedad y a la temperatura";
  const partes: string[] = [];
  if (sht45.humedad_pct !== null && medido.humedad_pct !== null) partes.push(`${conSigno(sht45.humedad_pct - medido.humedad_pct)} %`);
  if (sht45.temperatura_c !== null && medido.temperatura_c !== null) partes.push(`${conSigno(sht45.temperatura_c - medido.temperatura_c)} °C`);
  if (partes.length === 0) return "lo que se suma a la humedad y a la temperatura";
  return partes.every((p) => p.startsWith("0 ")) ? "sin corrección" : partes.join(" · ");
}

function resumenConsumo({ placa }: DatosResumen): string {
  const montadas = placa ? salidasMontadas(placa) : [];
  if (!placa || montadas.length === 0) return "lo que gasta cada salida";
  const con = montadas.filter((s) => placa.consumo[s.id]?.potencia_w != null).length;
  return `${con} de ${montadas.length} ${montadas.length === 1 ? "salida" : "salidas"} con potencia`;
}

function resumenLamparas({ placa }: DatosResumen): string {
  const luces = placa ? salidasMontadas(placa).filter((s) => s.funcion === "luz") : [];
  if (!placa || luces.length === 0) return "para estimar la luz diaria (DLI)";
  const con = luces.filter((s) => placa.lamparas.includes(s.id)).length;
  return `${con} de ${luces.length} ${luces.length === 1 ? "lámpara" : "lámparas"} con dato`;
}

const RESUMENES: Partial<Record<IdSeccionEstacion, (d: DatosResumen) => string>> = {
  consignas: resumenConsignas,
  funciones: resumenFunciones,
  plazas: ({ estacion }) => (estacion.plazas === 1 ? "1 plaza" : `${estacion.plazas} plazas`),
  instalacion: resumenInstalacion,
  "conectar-camara": ({ estacion }) => (estacion.tiene_camara ? "conectada" : "sin cámara"),
  "alertas-caja": resumenAlertas,
  nombre: ({ estacion }) => (estacion.nombre === estacion.nombre_red ? estacion.nombre : `${estacion.nombre} · en la red, ${estacion.nombre_red}`),
  // Si la caja la tiene lo dice su `/api/info`, que el resumen no pregunta: aquí, lo que se puede hacer.
  clave: ({ estacion }) => (tiene(estacion, CAPACIDADES.cambiar_clave) ? "cambiarla o quitarla" : "se cambia en el portal de la placa"),
  token: resumenToken,
  entregar: () => "comprobar la caja e imprimir su ficha",
  quitar: () => "dejar de vigilarla y borrar su histórico",
  salidas: resumenSalidas,
  sensores: resumenSensores,
  piezas: resumenPiezas,
  esquema: resumenEsquema,
  cambios: resumenCambios,
  correccion: resumenCorreccion,
  consumo: resumenConsumo,
  lamparas: resumenLamparas,
};

/** El resumen de una sección, o `undefined` si no lleva (las que no van en el acordeón). */
export function resumenSeccion(id: IdSeccionEstacion, datos: DatosResumen): string | undefined {
  return RESUMENES[id]?.(datos) || undefined;
}
