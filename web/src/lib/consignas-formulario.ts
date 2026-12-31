// Lógica del formulario de consignas, sin dependencias del servidor: la usan el
// componente del navegador (para avisar mientras se escribe) y las acciones del
// servidor (que vuelven a validar antes de mandar nada a la estación).

import {
  LAZOS,
  cambioParaCaja,
  combinarYValidar,
  esLazo,
  maximoDe,
  minimoCo2,
  porVpd,
  rangoEn,
  regula,
  tieneMaximos,
  tieneVpd,
  VPD_POCO_FIABLE_KPA,
  type Lazo,
  type MagnitudConMaximo,
  type Rango,
} from "./api-estacion/consignas";
import { CO2_MARGEN_PPM, CO2_PULSOS_SIN_SUBIDA, CO2_TECHO_PPM } from "./api-estacion/co2";
import type { Consignas, ConsignasParciales, DetalleError } from "./api-estacion/tipos";
import { CAMPO_BRILLO_LUZ, leerCampoBrillo } from "./brillo-luz";
import { leerCamposLuz, type HorarioLuz } from "./horario-luz";
import { CAMPOS_LUCES, campoLuz, leerCamposLuces, type LucesPerfil } from "./luces-perfil";
import { DATOS_TIPO_LUZ, TIPOS_LUZ } from "./tipos-luz";
import { CAMPOS_FRANJA, leerCamposFranja, type FranjaAgua } from "./franja-agua";
import { MAX_TRAMOS_EXTRA } from "./tramos";
import { CAMPO_UMBRAL_RIEGO, leerCampoUmbral } from "./umbral-riego";

export type GrupoConsignas = keyof Consignas;

export interface CampoConsigna {
  /** `grupo.campo`, como en los `detalles` de la API. Es también el `name` del input. */
  ruta: string;
  grupo: GrupoConsignas;
  campo: string;
  etiqueta: string;
  unidad: string;
  /**
   * Ajuste de la caja dentro de un grupo que rellenan los perfiles: los perfiles no lo
   * guardan ni lo cambian, y puede faltar en un firmware anterior. Si la estación no lo
   * trae, el formulario no lo muestra y no se envía.
   */
  deLaCaja?: boolean;
  /**
   * Un valor que se puede dejar vacío (`textoSinValor`). Los máximos son del cultivo y van en los
   * perfiles; el CO₂ mínimo, además, es `deLaCaja`. En una caja cuyo firmware no lo trae, el
   * formulario no lo muestra.
   */
  opcional?: boolean;
  /** Explicación que acompaña al rango, debajo del campo. */
  ayuda?: string;
}

function campo(
  grupo: GrupoConsignas,
  nombre: string,
  etiqueta: string,
  unidad: string,
  extra: Pick<CampoConsigna, "deLaCaja" | "opcional" | "ayuda"> = {},
): CampoConsigna {
  return { ruta: `${grupo}.${nombre}`, grupo, campo: nombre, etiqueta, unidad, ...extra };
}

/** Campos del formulario, en el orden en que se muestran. */
export const CAMPOS: CampoConsigna[] = [
  campo("humedad", "objetivo_pct", "HR objetivo", "%"),
  campo("humedad", "banda_pct", "Banda de HR", "%"),
  campo("humedad", "maxima_pct", "HR máxima", "%", {
    opcional: true,
    ayuda: "Por encima, ventila. Vacío: sin máximo.",
  }),
  campo("humedad", "vpd_objetivo_kpa", "VPD objetivo", "kPa", {
    opcional: true,
    ayuda:
      "El VPD del aire que se busca: la caja lo traduce a una humedad con la temperatura que mide. Por debajo de 0,3 kPa no es fiable, por la exactitud del sensor de humedad.",
  }),
  campo("humedad", "rafaga_s", "Ráfaga de niebla", "s", {
    deLaCaja: true,
    ayuda: "Lo que nebuliza cada vez; solo cuenta con reposo. Con el autoajuste de la ráfaga, es el máximo de cada una.",
  }),
  campo("humedad", "reposo_s", "Reposo tras la ráfaga", "s", {
    deLaCaja: true,
    ayuda: "0 es niebla seguida (con el autoajuste de la ráfaga, 60 s). Menor que la pausa de seguridad.",
  }),
  campo("co2", "maximo_ppm", "CO₂ máximo", "ppm"),
  campo("co2", "minimo_ppm", "CO₂ mínimo", "ppm", {
    deLaCaja: true,
    opcional: true,
    ayuda: `Por debajo, y con la luz encendida, la válvula de CO₂ dosifica. Al menos ${CO2_MARGEN_PPM} ppm por debajo del máximo. Vacío: sin enriquecer.`,
  }),
  campo("temperatura", "objetivo_c", "Temperatura objetivo", "°C"),
  campo("temperatura", "banda_c", "Banda de temperatura", "°C"),
  campo("temperatura", "maxima_c", "Temperatura máxima", "°C", {
    opcional: true,
    ayuda: "Por encima, ventila. Vacío: sin máximo.",
  }),
  campo("renovacion", "periodo_s", "Renovación cada", "s"),
  campo("renovacion", "duracion_s", "Duración de la renovación", "s"),
  campo("tiempos_maximos", "atomizadores_s", "Máximo de cada atomizador", "s"),
  campo("tiempos_maximos", "ventilador_s", "Máximo del ventilador", "s"),
  campo("tiempos_maximos", "calentador_s", "Máximo del calentador", "s"),
  campo("tiempos_maximos", "pausa_s", "Pausa de seguridad", "s"),
];

/**
 * El conmutador de cada lazo que se puede apagar (`regular` de las consignas). En los
 * formularios va al revés, como casilla «no regular»: lo normal es dejarla sin marcar.
 */
export const CONMUTADORES: Record<Lazo, { etiqueta: string; ayuda: string; apagado: string; encendido: string }> = {
  humedad: {
    etiqueta: "No regular la humedad",
    ayuda: "Los atomizadores no nebulizan; la humedad se mide, pero no avisa.",
    apagado: "sin regular",
    encendido: "regulada",
  },
  co2: {
    etiqueta: "Sin límite de CO₂",
    ayuda: "El ventilador no enciende por el CO₂, que se mide pero no avisa.",
    apagado: "sin límite",
    encendido: "con límite",
  },
  temperatura: {
    etiqueta: "No regular la temperatura",
    ayuda: "El calentador no enciende; la temperatura se mide, pero no avisa.",
    apagado: "sin regular",
    encendido: "regulada",
  },
  renovacion: {
    etiqueta: "Sin renovación periódica",
    ayuda: "El ventilador ya no enciende cada cierto tiempo, solo por el CO₂ o al pasar de un máximo.",
    apagado: "sin renovación periódica",
    encendido: "periódica",
  },
};

/** El `name` de la casilla de un lazo: marcada (`si`), no se regula. */
export function rutaNoRegular(lazo: Lazo): string {
  return `${lazo}.no_regular`;
}

/** El `name` de la casilla «Regular por VPD»: marcada (`si`), `humedad.modo` es `vpd`. */
export const RUTA_POR_VPD = "humedad.por_vpd";
/** El campo del VPD objetivo: solo se enseña con la casilla marcada. */
export const RUTA_VPD_OBJETIVO = "humedad.vpd_objetivo_kpa";

/** La casilla «Regular por VPD» (`humedad.modo`), para las cajas con la capacidad `humedad_vpd` y para los perfiles. */
export const CONMUTADOR_VPD = {
  etiqueta: "Regular la humedad por VPD",
  ayuda:
    "En vez de una humedad fija, un VPD: con la misma humedad, el aire seca mucho más cuanto más calor hace. La caja calcula en cada momento la humedad que da ese VPD con la temperatura que mide, sin salirse de los rangos de la HR objetivo ni de la HR máxima, y con las mismas salvaguardas. Es el VPD del aire: la hoja suele estar a otra temperatura, y la caja no la mide. La HR objetivo se queda como reserva: es la que usa una caja con un firmware anterior al 0.47.0.",
  apagado: "por humedad relativa",
  encendido: "por VPD",
} as const;

/** Todas las casillas del formulario de consignas: las de «no regular» y la del VPD. */
export const RUTAS_CASILLAS: readonly string[] = [...LAZOS.map(rutaNoRegular), RUTA_POR_VPD];

/**
 * El aviso que va junto al VPD objetivo cuando es tan bajo que no es fiable
 * (docs/especies-delicadas.md, apartado 3), o `null`.
 */
export function avisoVpdBajo(texto: string | undefined): string | null {
  const n = Number((texto ?? "").trim().replace(",", "."));
  if ((texto ?? "").trim() === "" || !Number.isFinite(n) || n <= 0 || n >= VPD_POCO_FIABLE_KPA) return null;
  return `Por debajo de ${formatearValor(VPD_POCO_FIABLE_KPA)} kPa el VPD no es fiable: tan cerca de la saturación, el error del sensor de humedad lo mueve un 30 % o más. La caja no distingue 0,10 de 0,15 kPa.`;
}

export const GRUPOS: {
  grupo: GrupoConsignas;
  titulo: string;
  ayuda: string;
  /** Se añade a `ayuda` si el formulario enseña los campos `deLaCaja` del grupo (las ráfagas, el CO₂ mínimo). */
  ayudaDeLaCaja?: string;
}[] = [
  {
    grupo: "humedad",
    titulo: "Humedad relativa",
    ayuda: "Los atomizadores encienden por debajo de objetivo − banda y apagan al llegar a objetivo + banda. Con una HR máxima, el ventilador saca aire al pasarla y para una banda por debajo; mientras tanto no se nebuliza. Tiene que quedar al menos 2 puntos por encima de objetivo + banda. Solo seca si el aire de fuera es más seco.",
    ayudaDeLaCaja:
      "Con reposo, nebulizan por ráfagas: una ráfaga, el reposo sin mirar la humedad (para que la niebla se reparta antes de volver a medir) y vuelta a decidir. Sirve si la niebla seguida satura el sensor o se pasa del objetivo. Si el reposo es largo para lo que nebuliza la ráfaga, la humedad no llegará al objetivo. La ráfaga y el reposo no los cambian los perfiles. Con el autoajuste de la ráfaga (en «Ajustes de la instalación»), la caja calcula cada ráfaga para llegar al objetivo sin pasarse: la ráfaga es el máximo, siempre reposa después (60 s si el reposo es 0) y los atomizadores paran al llegar al objetivo.",
  },
  {
    grupo: "co2",
    titulo: "CO₂",
    ayuda: "El ventilador se enciende por encima del máximo y apaga 100 ppm por debajo.",
    ayudaDeLaCaja:
      `Con un CO₂ mínimo, la válvula de la botella se abre a pulsos por debajo de él: solo con la luz encendida, nunca mientras se ventila, y nunca a partir de ${CO2_TECHO_PPM} ppm, que además hacen ventilar aunque el máximo sea mayor. Si ${CO2_PULSOS_SIN_SUBIDA} pulsos seguidos no suben el CO₂, se bloquea. El mínimo no lo cambian los perfiles.`,
  },
  {
    grupo: "temperatura",
    titulo: "Temperatura",
    ayuda: "El calentador (solo en las cajas que lo llevan) enciende por debajo de objetivo − banda. Con una temperatura máxima, el ventilador saca aire al pasarla y para una banda por debajo; mientras tanto no se calienta. Tiene que quedar al menos 1 °C por encima de objetivo + banda. Es ventilación, no frío: solo baja si fuera hace menos calor. Si la caja lleva un aparato de frío, esa máxima es también la que lo enciende.",
  },
  {
    grupo: "renovacion",
    titulo: "Renovación de aire",
    ayuda: "Cada cierto tiempo, y durante el rato que digas, el ventilador mete aire fresco aunque el CO₂ esté bien.",
  },
  {
    grupo: "tiempos_maximos",
    titulo: "Tiempos máximos (salvaguardas)",
    ayuda:
      "Lo más que puede estar encendido cada actuador seguido; luego descansa la pausa. El firmware no deja subirlos por encima de su tope.",
  },
];

/**
 * Grupos que rellena un perfil de cultivo. Los tiempos máximos son de la caja, no del
 * cultivo, y tampoco entran los campos `deLaCaja` de estos grupos (ráfaga y reposo).
 */
/**
 * Límite del ciclo día y noche de un perfil (src/lib/ciclo.ts), igual en la interfaz y en
 * docs: con un firmware sin la capacidad `ciclo`, el horario vive en la web, no en la placa.
 */
export const AVISO_LIMITE_CICLO =
  "Con un firmware anterior al 0.27.0, el horario del ciclo vive en la web, no en la placa: si la web está parada, la caja se queda con las últimas consignas que recibió, sean las de día o las de noche.";

/** Lo que se dice en su lugar en una caja cuya placa lleva el horario (capacidad `ciclo`). */
export const AVISO_CICLO_EN_PLACA =
  "El horario del ciclo lo lleva la placa: cambia de tramo a su hora aunque la web esté parada.";

export const GRUPOS_PERFIL = ["humedad", "co2", "temperatura", "renovacion"] as const;
export type ConsignasPerfil = Pick<Consignas, (typeof GRUPOS_PERFIL)[number]>;

/** El CO₂ mínimo de una caja con válvula de CO₂ (capacidad `co2`). */
export const RUTA_CO2_MINIMO = "co2.minimo_ppm";

const POR_RUTA = new Map(CAMPOS.map((c) => [c.ruta, c]));

/** Campos que guarda y rellena un perfil. */
export function esDePerfil(c: CampoConsigna): boolean {
  return (GRUPOS_PERFIL as readonly string[]).includes(c.grupo) && !c.deLaCaja;
}

/**
 * Campos que tiene el formulario de una estación con esas consignas: todos menos los
 * `deLaCaja` y los `opcional` que su firmware no trae. Con `valores`, también el opcional que un
 * perfil cargado ha rellenado: con su error a la vista, para poder quitarlo. El CO₂ mínimo, solo
 * con una válvula de CO₂ montada (`conValvulaCo2`) o si ya hay uno puesto, para poder quitarlo.
 */
export function camposDe(consignas: Partial<Consignas>, valores?: ValoresFormulario, conValvulaCo2 = false): CampoConsigna[] {
  return CAMPOS.filter((c) => {
    if (c.ruta === RUTA_CO2_MINIMO) return consignas.co2?.minimo_ppm !== undefined && (conValvulaCo2 || minimoCo2(consignas) !== null);
    // El VPD objetivo, solo en una caja que regula por VPD (capacidad `humedad_vpd`) y con su
    // casilla marcada; sin `valores`, si es su modo. A una caja sin ella no se le manda.
    if (c.ruta === RUTA_VPD_OBJETIVO) return tieneVpd(consignas) && (valores ? valores[RUTA_POR_VPD] === "si" : porVpd(consignas));
    if (c.opcional) return tieneMaximos(consignas) || (valores?.[c.ruta] ?? "").trim() !== "";
    if (!c.deLaCaja) return true;
    const grupo = consignas[c.grupo] as Record<string, unknown> | undefined;
    return typeof grupo?.[c.campo] === "number";
  });
}

/** Valores del formulario: texto tal cual lo escribe la persona, por ruta. */
export type ValoresFormulario = Record<string, string>;

/** Número con coma decimal, como se escribe en español. */
export function formatearValor(n: number): string {
  return String(n).replace(".", ",");
}

export function valoresDesde(consignas: Partial<Consignas>): ValoresFormulario {
  const valores: ValoresFormulario = {};
  for (const c of CAMPOS) {
    const valor = (consignas[c.grupo] as Record<string, number | null> | undefined)?.[c.campo];
    if (typeof valor === "number") valores[c.ruta] = formatearValor(valor);
    else if (valor === null) valores[c.ruta] = "";
  }
  // Las casillas «no regular», solo si la caja las tiene (o si el perfil apaga ese lazo).
  for (const lazo of LAZOS) {
    const regular = consignas[lazo]?.regular;
    if (typeof regular === "boolean") valores[rutaNoRegular(lazo)] = regular ? "" : "si";
  }
  // La casilla «por VPD», igual: solo si la caja tiene ese modo (o si el perfil lo pide).
  if (consignas.humedad?.modo !== undefined) valores[RUTA_POR_VPD] = porVpd(consignas) ? "si" : "";
  return valores;
}

/** Los valores de un perfil, con sus cuatro casillas «no regular» y sus máximos dichos aunque regule o no los tenga. */
export function valoresConLazos(consignas: ConsignasPerfil): ValoresFormulario {
  return {
    ...Object.fromEntries(CAMPOS.filter((c) => c.opcional && !c.deLaCaja).map((c) => [c.ruta, ""])),
    ...valoresDesde(consignas),
    ...Object.fromEntries(LAZOS.map((lazo) => [rutaNoRegular(lazo), regula(consignas, lazo) ? "" : "si"])),
    [RUTA_POR_VPD]: porVpd(consignas) ? "si" : "",
  };
}

/**
 * El rango de un campo. `lazos` a `false`: el de una caja con un firmware sin la capacidad
 * `lazos_apagables` (`tieneLazos` de sus consignas).
 */
export function rangoDe(ruta: string, lazos = true): Rango | null {
  const c = POR_RUTA.get(ruta);
  return (c && rangoEn(c.grupo, c.campo, lazos)) ?? null;
}

/** Texto del rango para mostrar junto al campo, p. ej. «30–98 %, de 0,5 en 0,5». */
export function textoRango(ruta: string, lazos = true): string {
  const r = rangoDe(ruta, lazos);
  const c = POR_RUTA.get(ruta);
  if (!r || !c) return "";
  const base = `${formatearValor(r.min)}–${formatearValor(r.max)} ${c.unidad}`;
  return r.entero ? base : `${base}, de ${formatearValor(r.paso)} en ${formatearValor(r.paso)}`;
}

/**
 * Lee del formulario los campos de `grupos`. Acepta coma o punto decimal. Lo que no es
 * un número va a `errores` con la ruta del campo, igual que un detalle de la API.
 * Un campo `deLaCaja` que no está en `valores` (el formulario no lo mostraba porque la
 * estación no lo tiene) se salta: no es un error y no se envía. Un `opcional` vacío es `null`
 * (sin máximo); si no está en `valores`, tampoco se dice nada. Con `soloPerfil` se leen
 * solo los campos que guarda un perfil.
 */
export function leerValores(
  valores: ValoresFormulario,
  grupos: readonly GrupoConsignas[] = GRUPOS.map((g) => g.grupo),
  { soloPerfil = false }: { soloPerfil?: boolean } = {},
): { cambio: ConsignasParciales; errores: DetalleError[] } {
  const cambio: Record<string, Record<string, number | boolean | null>> = {};
  const errores: DetalleError[] = [];
  for (const lazo of LAZOS) {
    // Sin la casilla en `valores` (la caja no la tiene, o un perfil que regula), no se dice nada.
    const casilla = valores[rutaNoRegular(lazo)];
    if (grupos.includes(lazo) && casilla !== undefined) (cambio[lazo] ??= {}).regular = casilla !== "si";
  }
  // Lo mismo con «por VPD»: sin la casilla en `valores`, no se dice el modo.
  const porVpdMarcada = valores[RUTA_POR_VPD];
  if (grupos.includes("humedad") && porVpdMarcada !== undefined) {
    (cambio.humedad ??= {} as Record<string, number | boolean | null>);
    (cambio.humedad as Record<string, unknown>).modo = porVpdMarcada === "si" ? "vpd" : "humedad";
  }
  for (const c of CAMPOS) {
    if (!grupos.includes(c.grupo)) continue;
    if (soloPerfil && !esDePerfil(c)) continue;
    if ((c.deLaCaja || c.opcional) && valores[c.ruta] === undefined) continue;
    const texto = (valores[c.ruta] ?? "").trim().replace(",", ".");
    if (texto === "" && c.opcional) {
      (cambio[c.grupo] ??= {})[c.campo] = null;
      continue;
    }
    if (texto === "") {
      errores.push({ campo: c.ruta, motivo: "falta el valor" });
      continue;
    }
    const n = Number(texto);
    if (!/^-?\d+(\.\d+)?$/.test(texto) || !Number.isFinite(n)) {
      errores.push({ campo: c.ruta, motivo: "no es un número" });
      continue;
    }
    (cambio[c.grupo] ??= {})[c.campo] = n;
  }
  return { cambio: cambio as ConsignasParciales, errores };
}

/** El nombre del campo de un tramo de más en el formulario de un perfil: `noche.tramos.<ranura>.<campo>`. */
export function campoTramo(ranura: number, campo: string): string {
  return `noche.tramos.${ranura}.${campo}`;
}

/**
 * Los campos de los tramos de más de un perfil, como los lee `leerPerfilDeFormulario`: de cada
 * uno, su hora («04:00») y sus consignas con sus casillas. Con `dePartida`, los cuatro huecos del
 * formulario: los que sobran van sin hora (no se guardan) y con esas consignas, para quien ponga
 * uno. Sin `dePartida`, solo los tramos que hay (los campos ocultos de «Guardar como perfil»).
 */
export function camposDeTramosDeMas(
  tramos: readonly { desde_min: number; consignas: ConsignasPerfil }[] | null | undefined,
  dePartida?: ConsignasPerfil,
): Record<string, string> {
  const lista = tramos ?? [];
  const rutas = [...RUTAS_CASILLAS, ...CAMPOS.filter(esDePerfil).map((c) => c.ruta)];
  const hora = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const campos: Record<string, string> = {};
  for (let n = 0; n < (dePartida ? MAX_TRAMOS_EXTRA : lista.length); n++) {
    const consignas = lista[n]?.consignas ?? dePartida;
    if (!consignas) continue;
    const valores = valoresConLazos(consignas);
    campos[campoTramo(n, "desde")] = lista[n] ? hora(lista[n].desde_min) : "";
    for (const ruta of rutas) campos[campoTramo(n, ruta)] = valores[ruta] ?? "";
  }
  return campos;
}

/**
 * Los errores de los tramos de más (`noche.tramos.<i>.…`, con `i` el puesto en la lista que se
 * validó) con la ranura del formulario de la que salió cada uno, que es el nombre de su campo.
 */
export function erroresEnSuRanura(detalles: DetalleError[], ranuras: readonly number[]): DetalleError[] {
  return detalles.map((d) => {
    const m = /^noche\.tramos\.(\d+)\.(.+)$/.exec(d.campo);
    const ranura = m ? ranuras[Number(m[1])] : undefined;
    return m && ranura !== undefined ? { ...d, campo: campoTramo(ranura, m[2]) } : d;
  });
}

/** Lo que se lee de un formulario de perfil: las consignas de día y la variante de noche. */
export interface PerfilDelFormulario {
  consignas: ConsignasParciales;
  /**
   * La noche tal como llega, para `validarVarianteNoche` (src/lib/perfiles.ts), o `null` si está
   * desactivada y a medio rellenar (entonces no se guarda).
   */
  noche: {
    activa: boolean;
    dia_desde: string;
    noche_desde: string;
    consignas: ConsignasParciales;
    /** Los tramos de más con hora; `undefined` si el formulario no trae sus campos (el de una estación). */
    tramos?: { desde: string; consignas: ConsignasParciales }[];
  } | null;
  /** La ranura del formulario (0 a 3) de cada tramo de `noche.tramos`, para devolver sus errores a su campo. */
  ranuras_tramos: number[];
  /** El horario de luz (`null`, no la toca), o `undefined` si el formulario no lo trae. */
  luz: HorarioLuz | null | undefined;
  /** El brillo de la luz común (`null`, no lo toca), o `undefined` si el formulario no lo trae. */
  luz_brillo_pct: number | null | undefined;
  /** El brillo de cada tipo de luz (`null`, no las distingue), o `undefined` si el formulario no lo trae. */
  luces: LucesPerfil | null | undefined;
  /** El umbral de riego (`null`, no toca el riego), o `undefined` si el formulario no lo trae. */
  riego_umbral_pct: number | null | undefined;
  /** La franja del agua (`null`, sin ella), o `undefined` si el formulario no la trae. */
  agua: FranjaAgua | null | undefined;
  /** Lo que no se ha podido leer; los de la noche, con el prefijo `noche.` (solo si está activada). */
  errores: DetalleError[];
}

/**
 * Lee un formulario de perfil: los campos de un perfil por su ruta (`humedad.objetivo_pct`…), la
 * casilla `noche_activa` (valor `si`), las horas `noche.dia_desde` y `noche.noche_desde` y los
 * campos de noche con el prefijo `noche.`; los tramos de más, en `noche.tramos.<ranura>.desde` y
 * sus consignas con ese mismo prefijo (`campoTramo`); y el horario de luz, en `luz_modo`, `luz.encender_min` y
 * `luz.apagar_min` (src/lib/horario-luz.ts); su brillo, en `luz.brillo_pct`
 * (src/lib/brillo-luz.ts); el brillo de cada tipo de luz, en `luces.*`
 * (src/lib/luces-perfil.ts); y el umbral de riego, en `riego_umbral_pct`
 * (src/lib/umbral-riego.ts); y la franja del agua, en `CAMPOS_FRANJA` (src/lib/franja-agua.ts). Lo usan «Guardar como perfil propio» de una estación y
 * la página «Perfiles», que tienen los mismos campos.
 */
export function leerPerfilDeFormulario(datos: FormData): PerfilDelFormulario {
  const texto = (campo: string) => {
    const v = datos.get(campo);
    return typeof v === "string" ? v : "";
  };
  const dia: ValoresFormulario = {};
  const deNoche: ValoresFormulario = {};
  for (const c of CAMPOS) {
    if (!esDePerfil(c)) continue;
    dia[c.ruta] = texto(c.ruta);
    if (datos.has(`noche.${c.ruta}`)) deNoche[c.ruta] = texto(`noche.${c.ruta}`);
  }
  for (const lazo of LAZOS) {
    const casilla = rutaNoRegular(lazo);
    if (texto(casilla) === "si") dia[casilla] = "si";
    if (texto(`noche.${casilla}`) === "si") deNoche[casilla] = "si";
  }
  if (texto(RUTA_POR_VPD) === "si") dia[RUTA_POR_VPD] = "si";
  if (texto(`noche.${RUTA_POR_VPD}`) === "si") deNoche[RUTA_POR_VPD] = "si";
  const leido = leerValores(dia, GRUPOS_PERFIL, { soloPerfil: true });
  const activa = texto("noche_activa") === "si";
  const leidoNoche = leerValores(deNoche, GRUPOS_PERFIL, { soloPerfil: true });
  const erroresNoche = activa ? leidoNoche.errores.map((d) => ({ ...d, campo: `noche.${d.campo}` })) : [];
  // Los tramos de más (`noche.tramos.<ranura>.desde` y sus consignas): la ranura sin hora se ignora.
  const conTramos = datos.has(campoTramo(0, "desde"));
  const tramos: { desde: string; consignas: ConsignasParciales }[] = [];
  const ranuras: number[] = [];
  for (let ranura = 0; conTramos && ranura < MAX_TRAMOS_EXTRA; ranura++) {
    const desde = texto(campoTramo(ranura, "desde")).trim();
    if (desde === "") continue;
    const deTramo: ValoresFormulario = {};
    for (const c of CAMPOS) if (esDePerfil(c)) deTramo[c.ruta] = texto(campoTramo(ranura, c.ruta));
    for (const lazo of LAZOS) if (texto(campoTramo(ranura, rutaNoRegular(lazo))) === "si") deTramo[rutaNoRegular(lazo)] = "si";
    if (texto(campoTramo(ranura, RUTA_POR_VPD)) === "si") deTramo[RUTA_POR_VPD] = "si";
    const leidoTramo = leerValores(deTramo, GRUPOS_PERFIL, { soloPerfil: true });
    if (activa) erroresNoche.push(...leidoTramo.errores.map((d) => ({ ...d, campo: campoTramo(ranura, d.campo) })));
    tramos.push({ desde, consignas: leidoTramo.cambio });
    ranuras.push(ranura);
  }
  // Desactivada y a medio rellenar, la noche no se guarda; desactivada y completa, sí.
  const noche =
    activa || leidoNoche.errores.length === 0
      ? { activa, dia_desde: texto("noche.dia_desde"), noche_desde: texto("noche.noche_desde"), consignas: leidoNoche.cambio, ...(conTramos ? { tramos } : {}) }
      : null;
  const luz = datos.has("luz_modo") ? leerCamposLuz(texto("luz_modo"), texto("luz.encender_min"), texto("luz.apagar_min")) : null;
  const brillo = datos.has(CAMPO_BRILLO_LUZ) ? leerCampoBrillo(texto(CAMPO_BRILLO_LUZ), luz?.ok ? luz.luz : null) : null;
  const luces = datos.has(campoLuz("azul")) ? leerCamposLuces(texto, luz?.ok ? luz.luz : null) : null;
  const riego = datos.has(CAMPO_UMBRAL_RIEGO) ? leerCampoUmbral(texto(CAMPO_UMBRAL_RIEGO)) : null;
  const agua = datos.has(CAMPOS_FRANJA.ph.minimo) ? leerCamposFranja(texto) : null;
  return {
    consignas: leido.cambio,
    noche,
    ranuras_tramos: ranuras,
    luz: luz?.ok ? luz.luz : undefined,
    luz_brillo_pct: brillo?.ok ? brillo.brillo : undefined,
    luces: luces?.ok ? luces.luces : undefined,
    riego_umbral_pct: riego?.ok ? riego.umbral : undefined,
    agua: agua?.ok ? agua.franja : undefined,
    errores: [...leido.errores, ...(luz && !luz.ok ? luz.detalles : []), ...(brillo && !brillo.ok ? brillo.detalles : []), ...(luces && !luces.ok && luz?.ok !== false ? luces.detalles : []), ...(riego && !riego.ok ? riego.detalles : []), ...(agua && !agua.ok ? agua.detalles : []), ...erroresNoche],
  };
}

/** Un campo del formulario con un valor distinto del que tiene la estación. */
export interface CambioPendiente {
  ruta: string;
  grupo: GrupoConsignas;
  /** «HR objetivo: 90 → 88 %». */
  texto: string;
}

/** Cómo se dice un máximo opcional sin poner. */
export const SIN_MAXIMO = "sin máximo";

/** Cómo se dice vacío un campo opcional: «sin máximo», o «sin enriquecer» en el CO₂ mínimo. */
export function textoSinValor(ruta: string): string {
  if (ruta === RUTA_VPD_OBJETIVO) return "sin poner";
  return ruta === RUTA_CO2_MINIMO ? "sin enriquecer" : SIN_MAXIMO;
}

/** Un valor con su unidad, o lo que se dice sin él (`textoSinValor`). */
export function valorConUnidad(valor: number | null, unidad: string, ruta = ""): string {
  return valor === null ? textoSinValor(ruta) : `${formatearValor(valor)} ${unidad}`;
}

/** El máximo de una magnitud para un resumen («HR máx. 97 %»), o nada si no lo tiene. */
export function textosMaximo(consignas: Partial<Pick<Consignas, "humedad" | "temperatura">>, magnitud: MagnitudConMaximo): string[] {
  const maximo = maximoDe(consignas, magnitud);
  if (maximo === null) return [];
  return [magnitud === "humedad" ? `HR máx. ${formatearValor(maximo)} %` : `máx. ${formatearValor(maximo)} °C`];
}

/**
 * La humedad de unas consignas en un resumen: «HR 75 ± 5 %» (sin la banda, «HR 75 %»), «HR sin
 * regular» o, si se regula por VPD, «VPD 0,8 kPa (HR 75 % de reserva)»: la humedad guardada solo
 * cuenta donde la caja no sabe regular por VPD. Con las consignas guardadas, no con las efectivas
 * (`consignasEfectivas`), que llevan ahí la humedad equivalente.
 */
export function textoHumedad(consignas: Pick<ConsignasPerfil, "humedad">, conBanda = true): string {
  if (!regula(consignas, "humedad")) return "HR sin regular";
  const { objetivo_pct, banda_pct, vpd_objetivo_kpa } = consignas.humedad;
  const hr = `HR ${formatearValor(objetivo_pct)}`;
  if (porVpd(consignas) && vpd_objetivo_kpa != null) return `VPD ${formatearValor(vpd_objetivo_kpa)} kPa (${hr} % de reserva)`;
  return conBanda ? `${hr} ± ${formatearValor(banda_pct)} %` : `${hr} %`;
}

/** Valor tal como se enseña en el resumen: número con coma, o el texto escrito si no lo es. */
function textoDeValor(texto: string | undefined, c: CampoConsigna): string {
  const limpio = (texto ?? "").trim();
  if (limpio === "") return c.opcional ? textoSinValor(c.ruta) : "vacío";
  const normal = limpio.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(normal) ? formatearValor(Number(normal)) : limpio;
}

/**
 * Campos con un cambio sin aplicar, en el orden del formulario: los que tienen un texto
 * distinto (sin contar espacios de los extremos) del de la estación. Es el mismo criterio
 * con el que se marca cada campo, así que el resumen y las marcas dicen lo mismo.
 */
export function cambiosPendientes(
  valoresBase: ValoresFormulario,
  valores: ValoresFormulario,
  campos: readonly CampoConsigna[] = CAMPOS,
): CambioPendiente[] {
  const deLazos = LAZOS.flatMap((lazo): CambioPendiente[] => {
    const ruta = rutaNoRegular(lazo);
    const apagado = valores[ruta] === "si";
    if (apagado === (valoresBase[ruta] === "si") || !campos.some((c) => c.grupo === lazo)) return [];
    return [{ ruta, grupo: lazo, texto: `${etiquetaDe(lazo)}: ${CONMUTADORES[lazo][apagado ? "apagado" : "encendido"]}` }];
  });
  const conVpd = valores[RUTA_POR_VPD] === "si";
  const deVpd: CambioPendiente[] =
    conVpd === (valoresBase[RUTA_POR_VPD] === "si") || (valores[RUTA_POR_VPD] === undefined && valoresBase[RUTA_POR_VPD] === undefined)
      ? []
      : [{ ruta: RUTA_POR_VPD, grupo: "humedad", texto: `Humedad: ${CONMUTADOR_VPD[conVpd ? "encendido" : "apagado"]}` }];
  const deCampos = campos
    .filter((c) => (valores[c.ruta] ?? "").trim() !== (valoresBase[c.ruta] ?? "").trim())
    .map((c) => {
      const despues = textoDeValor(valores[c.ruta], c);
      // La unidad va con el valor nuevo; si se ha borrado, «→ vacío» (o «→ sin máximo») sin unidad.
      const unidad = (valores[c.ruta] ?? "").trim() === "" ? "" : ` ${c.unidad}`;
      return { ruta: c.ruta, grupo: c.grupo, texto: `${c.etiqueta}: ${textoDeValor(valoresBase[c.ruta], c)} → ${despues}${unidad}` };
    });
  return [...deLazos, ...deVpd, ...deCampos];
}

/** Solo lo que cambia respecto a `base`, para que el PUT toque lo mínimo. */
export function diferencias(base: Consignas, cambio: ConsignasParciales): ConsignasParciales {
  const resultado: Record<string, Record<string, number | boolean | null>> = {};
  for (const [grupo, campos] of Object.entries(cambio)) {
    for (const [nombre, valor] of Object.entries(campos ?? {})) {
      const anterior = (base as unknown as Record<string, Record<string, number | boolean | null>>)[grupo]?.[nombre];
      if (anterior !== valor) (resultado[grupo] ??= {})[nombre] = valor as number | boolean | null;
    }
  }
  return resultado as ConsignasParciales;
}

export type ResultadoFormulario =
  | { ok: true; cambio: ConsignasParciales; consignas: Consignas }
  | { ok: false; detalles: DetalleError[] };

/**
 * Lee el formulario entero y lo valida contra `base` con las reglas de docs/api.md.
 * `cambio` lleva solo los campos que difieren de `base`.
 */
export function validarFormulario(base: Consignas, valores: ValoresFormulario): ResultadoFormulario {
  const leido = leerValores(valores);
  const { errores } = leido;
  const cambio = cambioParaCaja(base, leido.cambio);
  const r = combinarYValidar(base, cambio);
  // Los campos que no se pudieron leer ya tienen su error; no se repiten los de rango.
  const detalles = [...errores, ...(r.ok ? [] : r.detalles)];
  if (detalles.length > 0) return { ok: false, detalles };
  if (!r.ok) return { ok: false, detalles: r.detalles };
  return { ok: true, cambio: diferencias(base, r.consignas), consignas: r.consignas };
}

/** Nombre legible de una ruta de la API (`humedad.banda_pct` → «Banda de HR»). */
export function etiquetaDe(ruta: string): string {
  const c = POR_RUTA.get(ruta);
  if (c) return c.etiqueta;
  if (ruta === RUTA_POR_VPD || ruta === "humedad.modo") return CONMUTADOR_VPD.etiqueta;
  const [lazo, resto] = ruta.split(".");
  if (esLazo(lazo) && (resto === "regular" || resto === "no_regular")) return CONMUTADORES[lazo].etiqueta;
  const g = GRUPOS.find((x) => x.grupo === ruta);
  if (g) return g.titulo;
  return ruta || "Consignas";
}

const NOMBRES_EN_MOTIVO: Record<string, string> = {
  "tiempos_maximos.ventilador_s": "el máximo del ventilador",
  "tiempos_maximos.pausa_s": "la pausa de seguridad",
  objetivo_pct: "la HR objetivo",
  banda_pct: "la banda",
  objetivo_c: "la temperatura objetivo",
  banda_c: "la banda",
  duracion_s: "la duración",
  periodo_s: "el periodo",
  "de maximo_ppm": "del CO₂ máximo",
};

/**
 * El motivo con el que la estación rechaza una pausa de seguridad que no pasa del reposo de la
 * caja (docs/api.md, «Validación»): «debe ser mayor que el reposo de la niebla de la caja
 * (atomizadores_reposo_s en /api/ajustes: 90)».
 */
const MOTIVO_PAUSA_REPOSO = /^debe ser mayor que el reposo de la niebla de la caja \(atomizadores_reposo_s en \/api\/ajustes: (\d+)\)$/;

/**
 * Mensaje claro para un detalle de error, venga de la estación o de la web:
 * «HR objetivo: debe estar entre 30 y 98 %».
 */
export function mensajeDeDetalle(d: DetalleError): string {
  // Variante de noche de un perfil (src/lib/perfiles.ts): sus horas y sus consignas.
  if (d.campo === "noche.dia_desde") return `Empieza el día: ${d.motivo}`;
  if (d.campo === "noche.noche_desde") return `Empieza la noche: ${d.motivo}`;
  // Su horario de luz.
  if (d.campo === "luz.encender_min") return `Enciende la luz: ${d.motivo}`;
  if (d.campo === "luz.apagar_min") return `Apaga la luz: ${d.motivo}`;
  if (d.campo === CAMPO_BRILLO_LUZ) return `Brillo de la luz: ${d.motivo}`;
  if (d.campo === CAMPOS_LUCES.encender) return `Encienden las luces de color: ${d.motivo}`;
  if (d.campo === CAMPOS_LUCES.apagar) return `Apagan las luces de color: ${d.motivo}`;
  for (const t of TIPOS_LUZ) if (d.campo === campoLuz(t)) return `${DATOS_TIPO_LUZ[t].nombre}: ${d.motivo}`;
  if (d.campo === CAMPO_UMBRAL_RIEGO) return `Umbral de riego: ${d.motivo}`;
  if (d.campo === CAMPOS_FRANJA.ph.minimo) return `pH mínimo: ${d.motivo}`;
  if (d.campo === CAMPOS_FRANJA.ph.maximo) return `pH máximo: ${d.motivo}`;
  if (d.campo === CAMPOS_FRANJA.ec.minimo) return `Conductividad mínima: ${d.motivo}`;
  if (d.campo === CAMPOS_FRANJA.ec.maximo) return `Conductividad máxima: ${d.motivo}`;
  // Los tramos de más de su ciclo (src/lib/tramos.ts).
  if (d.campo === "noche.tramos") return `Más tramos al día: ${d.motivo}`;
  const tramo = /^noche\.tramos\.(\d+)\.(.+)$/.exec(d.campo);
  if (tramo) {
    const cual = `Tramo ${Number(tramo[1]) + 1}`;
    return tramo[2] === "desde" ? `${cual}, empieza: ${d.motivo}` : `${cual}, ${mensajeDeDetalle({ ...d, campo: tramo[2] })}`;
  }
  if (d.campo.startsWith("noche.")) return `De noche, ${mensajeDeDetalle({ ...d, campo: d.campo.slice("noche.".length) })}`;
  // Un lazo apagado (el de un perfil) en una caja cuyo firmware lo regula siempre.
  if (d.motivo === "campo desconocido" && d.campo.endsWith(".regular")) {
    return `${etiquetaDe(d.campo)}: el firmware de esta caja no lo permite; hace falta el 0.32.0 o posterior`;
  }
  // Un máximo (el de un perfil) en una caja cuyo firmware no ventila por él, o un CO₂ mínimo donde no se dosifica.
  if (d.motivo === "campo desconocido" && POR_RUTA.get(d.campo)?.opcional) {
    const version = d.campo === RUTA_CO2_MINIMO ? "0.41.0" : d.campo === RUTA_VPD_OBJETIVO ? "0.47.0" : "0.33.0";
    return `${etiquetaDe(d.campo)}: el firmware de esta caja no lo admite; hace falta el ${version} o posterior`;
  }
  if (d.campo === RUTA_VPD_OBJETIVO && d.motivo === "hace falta con modo vpd") return "VPD objetivo: hace falta para regular por VPD";
  if (d.campo === "humedad.modo" && d.motivo === "campo desconocido") {
    return `${CONMUTADOR_VPD.etiqueta}: el firmware de esta caja no lo admite; hace falta el 0.47.0 o posterior`;
  }
  // La pausa frente al reposo de la niebla de la caja (capacidad `rafagas_caja`): el reposo no
  // está en este formulario, así que se dice dónde se cambia.
  const reposo = MOTIVO_PAUSA_REPOSO.exec(d.motivo);
  if (reposo) {
    return (
      `${etiquetaDe(d.campo)}: debe ser mayor que el reposo de la niebla de la caja (${reposo[1]} s). ` +
      "Sube la pausa, o baja el reposo en «Ajustes de la instalación», «Reposo tras la ráfaga»"
    );
  }
  let motivo = d.motivo;
  for (const [clave, nombre] of Object.entries(NOMBRES_EN_MOTIVO)) motivo = motivo.split(clave).join(nombre);
  const c = POR_RUTA.get(d.campo);
  if (c && /^debe estar entre [\d.]+ y [\d.]+$/.test(motivo)) motivo = `${motivo} ${c.unidad}`;
  motivo = motivo.replace(/(\d)\.(\d)/g, "$1,$2");
  // «debe ser como mínimo la HR objetivo + la banda + 2 (97)» → «… (97 %)».
  if (c?.opcional) motivo = motivo.replace(/\(([\d,]+)\)$/, `($1 ${c.unidad})`);
  return `${etiquetaDe(d.campo)}: ${motivo}`;
}
