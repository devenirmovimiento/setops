// Tipos de la API HTTP de la estación (contrato en docs/api.md, versión 1).
// Si cambias algo aquí, actualiza docs/api.md y el firmware en el mismo PR.

import { IDS_SONDAS_AGUA, esSondaAgua, nombreSondaAgua, type IdSondaAgua } from "./agua";
import { IDS_SONDAS_SUELO, esSondaSuelo, type IdSondaSuelo } from "./suelo";
import type { ModeloClima2, SitioClima } from "./modelos-sensor";

export { MODELOS_CLIMA_2, NOMBRES_SITIO_CLIMA, SITIOS_CLIMA, type ModeloClima2, type SitioClima } from "./modelos-sensor";

/** Versión más nueva del contrato que entiende esta web. */
export const VERSION_API = 1;
/**
 * Versión más vieja del contrato que entiende esta web. Una estación fuera de
 * `API_MINIMA`..`VERSION_API` se puede dar de alta, pero queda marcada como
 * incompatible y no se le envían escrituras.
 */
export const API_MINIMA = 1;

/** `true` si la web entiende esa versión de la API. Sin versión conocida (`null`), no se marca. */
export function apiCompatible(api: number | null | undefined): boolean {
  if (api === null || api === undefined) return true;
  return Number.isInteger(api) && api >= API_MINIMA && api <= VERSION_API;
}

/** Qué hay que actualizar para que la web y una estación con esa versión de la API se entiendan. */
export function motivoIncompatible(api: number): string {
  return api < API_MINIMA
    ? `la estación usa la versión ${api} de la API y esta web necesita al menos la ${API_MINIMA}: actualiza el firmware de la estación`
    : `la estación usa la versión ${api} de la API y esta web solo entiende hasta la ${VERSION_API}: actualiza la web`;
}

export interface InfoEstacion {
  nombre: string;
  /** MAC en mayúsculas separada por `:`. Identificador estable de la estación. */
  mac: string;
  version: string;
  api: number;
  hardware: string;
  auth: "ninguna" | "token" | (string & {});
  /**
   * Lo que sabe hacer el firmware (`consignas`, `ota`…). La web decide por estas
   * cadenas qué ofrece. Vacía si la estación es anterior a este campo.
   */
  capacidades: string[];
  /** Estado de la actualización por WiFi. Falta en los firmwares anteriores al 0.3.0. */
  ota?: InfoOta;
  /** Qué modelo hay en cada hueco del bus I²C. Solo con la capacidad `modelos_sensor`. */
  sensores?: ModelosDeInfo;
}

/** `sensores` de `/api/info`: el de CO₂, `null` si no se ha identificado o la caja no lo lleva. */
export interface ModelosDeInfo {
  sht45: { modelo: string };
  scd40: { modelo: string | null };
}

/** `ota` de `/api/info` (docs/api.md). */
export interface InfoOta {
  /** Tiene contraseña de actualización y admite `POST /api/ota`. */
  habilitado: boolean;
  /** Partición de aplicación en marcha (`app0`, `app1`); cambia con cada actualización. */
  particion: string | null;
  /** `false` durante los primeros 60 s de un firmware recién llegado por OTA. */
  confirmado: boolean;
}

/** Respuesta `200` de `POST /api/ota`. */
export interface RespuestaOta {
  ok: true;
  bytes: number;
  md5: string;
  /** Segundos hasta que la estación se reinicia con el firmware nuevo. */
  reinicio_s: number;
}

/** Capacidades conocidas de `/api/info` (docs/api.md, «Capacidades»). */
export const CAPACIDADES = {
  consignas: "consignas",
  ota: "ota",
  diagnostico: "diagnostico",
  ajustes: "ajustes",
  calibracion_co2: "calibracion_co2",
  pausa: "pausa",
  prueba: "prueba",
  fuera_de_servicio: "fuera_de_servicio",
  rafagas: "rafagas",
  /**
   * La ráfaga y el reposo de la niebla son ajustes de la caja (`atomizadores_rafaga_s` y
   * `atomizadores_reposo_s` de `/api/ajustes`), iguales de día y de noche, y ya no van en las
   * consignas (firmware 0.29.0). Se anuncia en lugar de `rafagas`.
   */
  rafagas_caja: "rafagas_caja",
  historial: "historial",
  nombre: "nombre",
  registro: "registro",
  deposito: "deposito",
  sustrato: "sustrato",
  ventilador_pwm: "ventilador_pwm",
  polaridad: "polaridad",
  /** `POST /api/prueba` se admite también con la caja fuera de servicio (firmware 0.17.0). */
  prueba_fuera_de_servicio: "prueba_fuera_de_servicio",
  /** `GET /api/placa`: la ficha de la placa (firmware 0.19.0). */
  placa: "placa",
  /**
   * Corrección de calibración del SHT45: `correccion_humedad_pct` y `correccion_temperatura_c`
   * en `/api/ajustes` y `sensores.sht45.medido` en `GET /api/estado` (firmware 0.20.0).
   */
  correccion_sht45: "correccion_sht45",
  /**
   * `GET` y `PUT /api/composicion`: qué conmuta cada salida (MOSFET, relé, SSR), aparte de su
   * polaridad, y `salidas.<id>.conmutador` en `GET /api/placa` (firmware 0.21.0).
   */
  composicion: "composicion",
  /**
   * `PUT /api/composicion` cambia también los pines (`pin`, `pin_pulso`, `sensores`, `i2c`) y
   * `GET /api/placa` trae el grupo `pines` (firmware 0.21.0).
   */
  composicion_pines: "composicion_pines",
  /**
   * Salidas añadidas: `PUT /api/composicion` crea y quita salidas, que salen detrás de las
   * cuatro de siempre en el estado, la ficha, el historial y la prueba, con su `funcion`
   * (firmware 0.21.0).
   */
  salidas_extra: "salidas_extra",
  /**
   * `GET` y `PUT /api/hora`: la web le pone la hora de pared (con el desfase de su zona y el
   * próximo cambio de hora) y `/api/estado` trae el grupo `hora` (firmware 0.21.0).
   */
  hora: "hora",
  /** Salidas de `luz` con horario (`luz` de `/api/funciones`) y sus motivos (firmware 0.21.0). */
  luz: "luz",
  /** Salidas de `recirculacion` (ventilador interior), con su ciclo en `/api/funciones`. */
  recirculacion: "recirculacion",
  /**
   * Una bomba de `rellenado` del depósito, su grupo en `/api/funciones` y en `/api/estado` y
   * `POST /api/rellenado/rearmar`.
   */
  rellenado: "rellenado",
  /**
   * Ciclo día y noche de las consignas en la placa: el grupo `ciclo` de `/api/funciones` (horas
   * y consignas de noche) y de `/api/estado` (tramo en vigor). La placa cambia sola de tramo con
   * su hora de pared; sin ella, las de día (firmware 0.27.0).
   */
  ciclo: "ciclo",
  /**
   * Modo manual de las cuatro salidas de siempre: `GET` y `PUT /api/manual`, el grupo `manual`
   * de `/api/estado`, el motivo `manual` y el `409 manual` de `POST /api/prueba` (firmware 0.22.0).
   */
  manual: "manual",
  /**
   * El grupo `nvs` de `GET /api/placa` y el detalle `{campo: "nvs", motivo: "ESP_ERR_…"}` de los
   * `500 error_interno` por no poder guardar (firmware 0.22.0).
   */
  nvs: "nvs",
  /**
   * El ajuste `atomizadores_autoajuste` de `/api/ajustes` y el grupo `autoajuste` de
   * `/api/estado`: la caja calcula cada ráfaga de niebla para llegar al objetivo sin pasarse y
   * aprende cuánto sube la humedad por segundo de niebla (firmware 0.23.0).
   */
  autoajuste_rafaga: "autoajuste_rafaga",
  /**
   * En `GET /api/placa`, las caídas de la WiFi desde el arranque (`red.caidas`,
   * `red.ultima_caida_s`, `red.sin_red_s`, `red.portales_sin_red`), los fallos de cada sensor
   * por tipo (`sensores.<id>.fallos_por_tipo`) y las veces que se ha liberado el bus I²C
   * (`i2c.recuperaciones`) (firmware 0.26.0).
   */
  diagnostico_red: "diagnostico_red",
  /**
   * Corrección de calibración de la sonda del sustrato: `correccion_sustrato_c` en
   * `/api/ajustes` y `sensores.sustrato.medido` en `GET /api/estado` (firmware 0.28.0).
   */
  correccion_sustrato: "correccion_sustrato",
  /**
   * `PUT /api/clave`: cambiar o quitar la contraseña de actualización de la caja sin pasar por
   * el portal, con la actual (firmware 0.30.0).
   */
  cambiar_clave: "cambiar_clave",
  /**
   * Piezas que la caja no lleva (firmware 0.31.0): `PUT /api/composicion` admite `instalada`
   * también en las cuatro salidas de siempre y `sensores.scd40.instalado`, y `/api/estado` trae
   * `sensores.scd40.instalado`. Lo no instalado no se conmuta, no da fallo y deja libre su pin.
   * Qué lleva una caja, para la web: `piezasDeLaCaja` (`src/lib/piezas-caja.ts`).
   */
  piezas_ausentes: "piezas_ausentes",
  /**
   * Lazos que se pueden apagar (firmware 0.32.0): `regular` en `humedad`, `co2`, `temperatura` y
   * `renovacion` de `/api/consignas` y de `ciclo.noche`, el motivo `sin_regular` y los rangos
   * para plantas. La web lo sabe por las propias consignas (`tieneLazos`, consignas.ts).
   */
  lazos_apagables: "lazos_apagables",
  /**
   * Máximos de humedad y de temperatura que ventilan (firmware 0.33.0): `humedad.maxima_pct` y
   * `temperatura.maxima_c` en `/api/consignas` y en `ciclo.noche`, los motivos `humedad_alta` y
   * `temperatura_alta`, y los fallos `humedad_maxima` y `temperatura_maxima` si ventilar no baja
   * la medida. La web lo sabe por las propias consignas (`tieneMaximos`, consignas.ts).
   */
  maximos_clima: "maximos_clima",
  /**
   * Luz regulable (firmware 0.34.0): `luz.brillo_pct`, `luz.rampa_min` y `luz.corte_c` en
   * `/api/funciones`, `pide_pwm` y `calienta` en `/api/composicion`, `potencia_pct` en las luces
   * de `/api/estado` y el corte por temperatura (motivo y código de fallo `sobretemperatura`).
   */
  luz_regulable: "luz_regulable",
  /**
   * Potencia propia de cada ventilador añadido (firmware 0.34.0): el grupo `potencias` de
   * `/api/funciones` y `potencia_pct` también en la recirculación. `ventilador_potencia_pct` de
   * los ajustes queda solo para el ventilador de siempre.
   */
  potencia_propia: "potencia_propia",
  /**
   * Sensor de luz BH1750 opcional (firmware 0.35.0): la placa lo busca sola en el bus I²C. Si lo
   * ha encontrado, `/api/estado` trae `sensores.bh1750` y `/api/placa`, su ficha. Solo informa.
   */
  bh1750: "bh1750",
  /**
   * Hasta dos sondas capacitivas de humedad del suelo (firmware 0.36.0), cada una en un pin del
   * ADC1 (`sensores.suelo_1.pin` en `/api/composicion`; `null`, la caja no la lleva):
   * `sensores.suelo_1` en `/api/estado` y en `/api/placa`, y su calibración en
   * `GET` y `PUT /api/calibracion/suelo`. Solo informan.
   */
  suelo: "suelo",
  /**
   * Riego del suelo (firmware 0.37.0): una salida de función `riego`, el grupo `riego` de
   * `/api/funciones` y de `/api/estado`, el flotador de la bandeja (`sensores.bandeja`) y
   * `POST /api/riego/desbloquear`. Los topes, en `api-estacion/riego.ts`.
   */
  riego: "riego",
  /**
   * Otros modelos de sensor (firmware 0.38.0): `sensores.sht45.modelo` en `/api/composicion`
   * (SHT45, SHT31 o BME280, declarado) y el modelo de los dos sensores del bus en `/api/info` y en
   * `/api/placa` (el SCD40 y el SCD41 se distinguen solos). Ver `api-estacion/modelos-sensor.ts`.
   */
  modelos_sensor: "modelos_sensor",
  /**
   * Deshumidificador (firmware 0.39.0): una salida de función `secado`, el grupo `secado` de
   * `/api/funciones` y el motivo `ventilando`. Seca por encima de `humedad.maxima_pct`. Sus
   * límites, en `api-estacion/secado.ts`.
   */
  secado: "secado",
  /**
   * Aparato de frío (firmware 0.40.0): una salida de función `frio`, su `aparato` en `/api/composicion`,
   * el grupo `frio` de `/api/funciones` y los motivos `minimo_compresor`, `temperatura_minima` y
   * `calentando`. Enfría por encima de `temperatura.maxima_c`. Sus límites, en `api-estacion/frio.ts`.
   */
  frio: "frio",
  /**
   * CO₂ para plantas (firmware 0.41.0): una salida de función `co2` (la electroválvula de una
   * botella), `co2.minimo_ppm` en las consignas, el grupo `co2` de `/api/funciones` y de
   * `/api/estado` y `POST /api/co2/desbloquear`. Sus límites, en `api-estacion/co2.ts`.
   */
  co2: "co2",
  /**
   * Sondas de pH y de conductividad del agua (firmware 0.42.0): la placa las busca sola en el bus
   * I²C. Si las ha encontrado, `sensores.ph` y `sensores.ec` en `/api/estado` y en `/api/placa`, y
   * su calibración en `GET` y `POST /api/calibracion/agua`. El ajuste `sonda_sustrato_en` dice si
   * la sonda de temperatura está en el agua. Solo informan: no hay dosificación. Ver `api-estacion/agua.ts`.
   */
  ph_ec: "ph_ec",
  /** Luz siempre apagada (firmware 0.43.0): `luz.apagada` en `/api/funciones`. */
  luz_apagada: "luz_apagada",
  /** Programación propia de cada luz (firmware 0.44.0): `luces` en `/api/funciones`. */
  luz_por_canal: "luz_por_canal",
  /** Lo que hace la placa para volver a la WiFi (firmware 0.45.0): `red.recuperacion` en `GET /api/placa`. */
  recuperacion_red: "recuperacion_red",
  /**
   * Encender o apagar una luz a mano un tiempo (firmware 0.46.0): `GET` y `PUT /api/luces`, el grupo
   * `luces_a_mano` de `/api/estado` y el motivo `manual` en las luces.
   */
  luces_a_mano: "luces_a_mano",
  /**
   * Regular la humedad por VPD (firmware 0.47.0): `humedad.modo` y `humedad.vpd_objetivo_kpa` en
   * `/api/consignas` y en `ciclo.noche`, y el grupo `humedad_objetivo` de `/api/estado`.
   */
  humedad_vpd: "humedad_vpd",
  /**
   * Segundo sensor de temperatura y humedad, opcional y solo informativo (firmware 0.48.0):
   * `sensores.clima_2` en `/api/composicion` (`instalado`, `modelo`, `sitio`), en `/api/estado` y
   * en `/api/placa` (solo si está declarado), el fallo `clima_2`, las columnas
   * `clima_2_temperatura_c` y `clima_2_humedad_pct` de `/api/historial` y
   * `correccion_humedad_2_pct` y `correccion_temperatura_2_c` en `/api/ajustes`.
   */
  clima_2: "clima_2",
  /**
   * Más de dos tramos al día en el ciclo de las consignas (firmware 0.52.0): `ciclo.tramos` en
   * `/api/funciones` (hasta 4 tramos de más, cada uno con su `desde_min` y sus `consignas`
   * completas) y `ciclo.extra` en `/api/estado` (el que rige, o `null`). Sin ella la caja solo
   * distingue día y noche: la web le manda esos dos tramos del perfil y lo dice.
   */
  tramos: "tramos",
  /**
   * No ventilar por un máximo cuando el aire de fuera no lo bajaría (firmware 0.49.0), con el
   * segundo sensor de clima declarado con sitio `exterior`: el motivo `exterior_no_ayuda` en las
   * salidas de extracción y el grupo `aire_exterior` de `/api/estado`.
   */
  aire_exterior: "aire_exterior",
  /**
   * Con el segundo sensor de clima declarado con sitio `caja` y los dos en desacuerdo sostenido
   * (firmware 0.50.0), los atomizadores y los calentadores solo encienden si los dos lo piden: el
   * motivo `sensores_en_desacuerdo` y el grupo `desacuerdo_clima` de `/api/estado`.
   */
  desacuerdo_clima: "desacuerdo_clima",
  /**
   * Recirculación siempre encendida (firmware 0.51.0): `recirculacion.continua` en
   * `/api/funciones` y el motivo `continua` en sus salidas.
   */
  recirculacion_continua: "recirculacion_continua",
} as const;

/** Rango de `referencia_ppm` en `POST /api/calibracion/co2`. */
export const REFERENCIA_CO2_MINIMA_PPM = 400;
export const REFERENCIA_CO2_MAXIMA_PPM = 2000;

export interface LecturaSht45 {
  ok: boolean;
  /** Con la capacidad `correccion_sht45`, ya con la corrección de calibración sumada. */
  temperatura_c: number | null;
  humedad_pct: number | null;
  edad_s: number | null;
  /**
   * Lo que mide el sensor, sin la corrección de calibración (`null` si no está bien). Falta
   * en los firmwares sin la capacidad `correccion_sht45`, que publican lo medido tal cual.
   */
  medido?: { temperatura_c: number | null; humedad_pct: number | null };
}

export interface LecturaScd40 {
  /**
   * `false` si la caja se declaró sin SCD40 (capacidad `piezas_ausentes`): entonces `ok` es
   * `false`, las lecturas van a `null` y no hay fallo `scd40`. Falta en los firmwares
   * anteriores, donde la caja lo lleva siempre.
   */
  instalado?: boolean;
  ok: boolean;
  co2_ppm: number | null;
  temperatura_c: number | null;
  humedad_pct: number | null;
  edad_s: number | null;
  /**
   * El sensor aceptó la altitud y la autocalibración de `/api/ajustes`. Falta en los
   * firmwares sin la capacidad `calibracion_co2`, que no configuran el sensor.
   */
  configurado?: boolean;
}

export type MotivoActuador =
  | "en_consigna"
  | "bajo_consigna"
  | "reposo"
  | "renovacion"
  | "co2_alto"
  | "humedad_alta"
  | "temperatura_alta"
  | "tiempo_maximo"
  | "sin_efecto"
  | "sin_agua"
  | "sobretemperatura"
  | "pausa"
  | "prueba"
  | "fuera_de_servicio"
  | "fallo_sensor"
  | "no_instalado"
  | "horario"
  | "fuera_de_horario"
  | "sin_hora"
  | "recirculacion"
  | "niebla"
  | "continua"
  | "rellenando"
  | "manual"
  | "sin_regular"
  | "regando"
  | "tope_diario"
  | "bandeja_con_agua"
  | "ventilando"
  | "minimo_compresor"
  | "temperatura_minima"
  | "calentando"
  | "co2_bajo"
  | "sin_luz"
  | "lectura_dudosa"
  | "sin_extraccion"
  | "exterior_no_ayuda"
  | "sensores_en_desacuerdo"
  | (string & {});

/** Motivos de la luz (capacidad `luz`): dentro y fuera de su horario, y sin hora de pared. */
export const MOTIVO_HORARIO = "horario";
export const MOTIVO_FUERA_DE_HORARIO = "fuera_de_horario";
export const MOTIVO_SIN_HORA = "sin_hora";
/** Motivos de la recirculación (capacidad `recirculacion`): su ciclo y mientras nebuliza. */
export const MOTIVO_RECIRCULACION = "recirculacion";
export const MOTIVO_NIEBLA = "niebla";
/** Motivo de la recirculación puesta para no parar (capacidad `recirculacion_continua`). */
export const MOTIVO_CONTINUA = "continua";
/** Motivo de la bomba de rellenado llenando el depósito (capacidad `rellenado`). */
export const MOTIVO_RELLENANDO = "rellenando";
/** Motivos del riego (capacidad `riego`): regando, sin sitio para otra dosis hoy y con agua en la bandeja. */
export const MOTIVO_REGANDO = "regando";
export const MOTIVO_TOPE_DIARIO = "tope_diario";
export const MOTIVO_BANDEJA_CON_AGUA = "bandeja_con_agua";
/** Motivo del deshumidificador, o del aparato de frío, apagado mientras se intenta bajar la medida ventilando. */
export const MOTIVO_VENTILANDO = "ventilando";
/** Motivos del aparato de frío (capacidad `frio`): cumple su mínimo encendido, está en el suelo de 8 °C o espera al calentador. */
export const MOTIVO_MINIMO_COMPRESOR = "minimo_compresor";
export const MOTIVO_TEMPERATURA_MINIMA = "temperatura_minima";
export const MOTIVO_CALENTANDO = "calentando";
/**
 * Motivos de la válvula de CO₂ (capacidad `co2`): dosificando, y cerrada con la luz apagada, con una
 * lectura que no es de fiar o sin una extracción que pueda ventilar.
 */
export const MOTIVO_CO2_BAJO = "co2_bajo";
export const MOTIVO_SIN_LUZ = "sin_luz";
export const MOTIVO_LECTURA_DUDOSA = "lectura_dudosa";
export const MOTIVO_SIN_EXTRACCION = "sin_extraccion";
/** Códigos de sus fallos en `/api/estado`: la caja ha pasado de 2000 ppm, o no hay medida de CO₂. */
export const CODIGO_CO2_PELIGROSO = "co2_peligroso";
export const CODIGO_SIN_SENSOR = "sin_sensor";

/**
 * Motivos de un ventilador que saca aire porque la medida pasa de su máximo (capacidad
 * `maximos_clima`), y de la recirculación que lo acompaña.
 */
export const MOTIVO_HUMEDAD_ALTA = "humedad_alta";
export const MOTIVO_TEMPERATURA_ALTA = "temperatura_alta";
/**
 * Motivo de un ventilador de extracción parado porque solo ventilaría por un máximo y el aire de
 * fuera no lo bajaría (capacidad `aire_exterior`): no es más seco, en humedad absoluta, o más fresco.
 */
export const MOTIVO_EXTERIOR_NO_AYUDA = "exterior_no_ayuda";

/**
 * El grupo `aire_exterior` de `/api/estado` (capacidad `aire_exterior`): lo que la caja ha comparado
 * con el aire de fuera en su último ciclo. Solo viene con el segundo sensor de clima declarado con
 * sitio `exterior`. Sin comparación (`ok: false`: ese sensor o el principal sin lecturas) todo va a
 * `null` y la caja ventila por sus máximos como si no lo llevara.
 */
export interface EstadoAireExterior {
  ok: boolean;
  /** Gramos de agua por metro cúbico de aire, fuera y dentro de la caja, con un decimal. */
  humedad_absoluta_g_m3: number | null;
  interior_humedad_absoluta_g_m3: number | null;
  /** Ventilar bajaría la humedad de la caja: fuera el aire es bastante más seco, en humedad absoluta. */
  ventilar_seca: boolean | null;
  /** Ventilar bajaría su temperatura: fuera hace bastante más fresco. */
  ventilar_enfria: boolean | null;
}

/**
 * Motivo de un atomizador o de un calentador que el principal pide y no enciende porque los dos
 * sensores de clima de la caja no coinciden en su variable y el segundo no lo pide (capacidad
 * `desacuerdo_clima`). No es `en_consigna`, no cuenta como `sin_efecto` ni bloquea la salida.
 */
export const MOTIVO_SENSORES_EN_DESACUERDO = "sensores_en_desacuerdo";

/** Una variable del grupo `desacuerdo_clima`: `Unidad` es `pct` (humedad) o `c` (temperatura). */
export type DesacuerdoVariable<Unidad extends "pct" | "c"> = {
  /** Los dos sensores llevan diez minutos seguidos sin coincidir en ella, hacia el mismo lado. */
  en_desacuerdo: boolean | null;
  /** En este ciclo el principal pide encender y no se enciende porque el segundo no lo pide. */
  frena: boolean | null;
} & Record<`diferencia_${Unidad}` | `umbral_${Unidad}`, number | null>;

/**
 * El grupo `desacuerdo_clima` de `/api/estado` (capacidad `desacuerdo_clima`): lo que la caja ha
 * comparado entre sus dos sensores de clima en su último ciclo. Solo viene con el segundo declarado
 * con sitio `caja`. Sin comparación (`ok: false`: uno de los dos sin lecturas) todo va a `null` y la
 * caja decide solo con el principal. `diferencia_*` es segundo − principal.
 */
export interface EstadoDesacuerdoClima {
  ok: boolean;
  humedad: DesacuerdoVariable<"pct">;
  temperatura: DesacuerdoVariable<"c">;
}

/** Motivo de un atomizador que espera entre dos ráfagas de niebla (capacidad `rafagas_caja` o `rafagas`). */
export const MOTIVO_REPOSO = "reposo";

/** Motivo de un atomizador apagado porque el sensor de nivel no detecta agua (capacidad `deposito`). */
export const MOTIVO_SIN_AGUA = "sin_agua";

/** Motivo de un actuador apagado por la pausa de mantenimiento (`POST /api/pausa`). */
export const MOTIVO_PAUSA = "pausa";

/** Motivo de un actuador mandado por una prueba de salida (`POST /api/prueba`). */
export const MOTIVO_PRUEBA = "prueba";

/** Motivo de un actuador apagado porque la caja está fuera de servicio (`PUT /api/servicio`). */
export const MOTIVO_FUERA_DE_SERVICIO = "fuera_de_servicio";

/** Motivo de una salida encendida o apagada a mano (`PUT /api/manual`, capacidad `manual`). */
export const MOTIVO_MANUAL = "manual";

/**
 * Motivo de un calentador encendido a mano o por una prueba de salida y apagado porque el SHT45
 * pasa del techo de temperatura (firmware 0.24.0, «Techo de temperatura» en docs/api.md), y de
 * una luz apagada dentro de su horario porque pasa de `luz.corte_c` (capacidad `luz_regulable`).
 * Es también el `codigo` del fallo de esa luz, con su id en `sensor`.
 */
export const MOTIVO_SOBRETEMPERATURA = "sobretemperatura";
/** El techo de ese apagado y su histéresis, constantes del firmware (control.h). */
export const TEMPERATURA_TECHO_MANUAL_C = 35;
export const HISTERESIS_TECHO_MANUAL_C = 1;

/**
 * La salida de un actuador en la placa (capacidad `prueba`): para comparar con el LED del
 * relé o con un polímetro al cablear. `nivel` es el que el firmware pone en el pin, no una
 * medida.
 */
export interface SalidaActuador {
  /** GPIO del ESP32. */
  pin: number;
  /** La salida se activa con el pin a nivel bajo (módulos de relé sin puente H/L). */
  activo_bajo: boolean;
  nivel: "alto" | "bajo";
}

export interface EstadoActuador {
  instalado: boolean;
  encendido: boolean;
  motivo: MotivoActuador;
  encendido_s: number;
  bloqueo_restante_s: number;
  /**
   * Ciclo de PWM, 0–100: el ventilador, los de extracción añadidos y, desde el 0.34.0, los de
   * recirculación y la luz (su brillo, que sigue la rampa). 100 encendida si no se regula.
   */
  potencia_pct?: number;
  /** Falta en firmwares anteriores a la capacidad `prueba`. */
  salida?: SalidaActuador;
  /**
   * Qué hace la salida: `humedad`, `extraccion`, `calor`… (`FUNCIONES_SALIDA`). Solo con la
   * capacidad `salidas_extra`; sin ella, la de las cuatro de siempre se deduce de su id.
   */
  funcion?: FuncionSalida;
}

/**
 * Qué hace una salida (`/api/composicion`, `actuadores.<id>.funcion`): `humedad`
 * (atomizadores), `extraccion` (ventiladores que renuevan el aire), `calor` (calentadores) y, en
 * firmwares posteriores, `luz`, `recirculacion` (ventilador interior), `rellenado` (bomba del
 * depósito), `riego` (bomba o electroválvula de las macetas), `secado` (deshumidificador), `frio` (aparato de frío) y `co2` (electroválvula de CO₂ para plantas). La web acepta otras cadenas: las trata como una función que no conoce.
 */
export const FUNCIONES_SALIDA = ["humedad", "extraccion", "calor", "luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2"] as const;
export type FuncionConocida = (typeof FUNCIONES_SALIDA)[number];
export type FuncionSalida = FuncionConocida | (string & {});

/** Las funciones que controla el firmware 0.21.0 (capacidad `salidas_extra`). */
export const FUNCIONES_BASICAS = ["humedad", "extraccion", "calor"] as const satisfies readonly FuncionConocida[];

/** Las que llegan con su propia capacidad, del mismo nombre que la función. */
export const FUNCIONES_CON_CAPACIDAD = ["luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2"] as const satisfies readonly FuncionConocida[];

/** Nombre para la persona de cada función, en singular. */
export const NOMBRES_FUNCION: Record<FuncionConocida, string> = {
  humedad: "Humedad (atomizador)",
  extraccion: "Renovación de aire (ventilador)",
  calor: "Calor (calentador)",
  luz: "Luz",
  recirculacion: "Recirculación (ventilador interior)",
  rellenado: "Rellenado (bomba del depósito)",
  riego: "Riego (bomba o electroválvula)",
  secado: "Secado (deshumidificador)",
  frio: "Frío (enfriador, nevera o Peltier)",
  co2: "CO₂ para plantas (electroválvula de botella)",
};

/**
 * Las cuatro salidas de siempre, que están en todos los firmwares y siempre primero. Con la
 * capacidad `salidas_extra` puede haber más detrás: lo que lista las salidas de una estación
 * usa `salidasDe` (`api-estacion/salidas.ts`), no esta lista.
 */
export const IDS_ACTUADOR = ["atomizador_a", "atomizador_b", "ventilador", "calentador"] as const;
export type IdActuador = (typeof IDS_ACTUADOR)[number];

/** La función de cada una de las cuatro de siempre (fija: no cambia nunca). */
export const FUNCIONES_FIJAS: Record<IdActuador, FuncionConocida> = {
  atomizador_a: "humedad",
  atomizador_b: "humedad",
  ventilador: "extraccion",
  calentador: "calor",
};

export function esIdFijo(id: string): id is IdActuador {
  return (IDS_ACTUADOR as readonly string[]).includes(id);
}

/** Nombre legible de cada actuador (los de IDS_ACTUADOR y otros que puede traer). */
export const NOMBRES_ACTUADOR: Record<string, string> = {
  atomizador_a: "Atomizador A",
  atomizador_b: "Atomizador B",
  ventilador: "Ventilador",
  ventilador_int: "Ventilador interior",
  calentador: "Calentador",
  frio: "Frío",
  valvula_co2: "Válvula de CO₂",
  luz_calida: "Luz cálida",
  luz_fria: "Luz fría",
};

/**
 * Nombre para la persona de una salida: el de `NOMBRES_ACTUADOR` o, el de una añadida, su id
 * legible («atomizador_c» → «Atomizador C», «ventilador_2» → «Ventilador 2», «luz_calida_2» →
 * «Luz cálida 2»).
 */
export function nombreSalida(id: string): string {
  const conocido = NOMBRES_ACTUADOR[id];
  if (conocido) return conocido;
  const numerada = /^(.+)_(\d+)$/.exec(id);
  if (numerada && NOMBRES_ACTUADOR[numerada[1]]) return `${NOMBRES_ACTUADOR[numerada[1]]} ${numerada[2]}`;
  const palabras = id.split("_").filter(Boolean);
  if (palabras.length === 0) return id;
  return palabras
    .map((p, i) => (i === 0 ? p[0].toUpperCase() + p.slice(1) : p.length === 1 ? p.toUpperCase() : p))
    .join(" ");
}

/**
 * Un nombre o un título en mitad de una frase: solo baja la inicial, y nada si va en siglas
 * («Atomizador A» → «atomizador A», «Sonda de pH» → «sonda de pH», «CO₂» → «CO₂»).
 */
export function enMinuscula(nombre: string): string {
  return /^\p{Lu}\p{Ll}/u.test(nombre) ? nombre[0].toLowerCase() + nombre.slice(1) : nombre;
}

export type SensorId = "sht45" | "scd40";

/**
 * `sensores.deposito` de `/api/estado` (capacidad `deposito`): el sensor opcional de nivel
 * del depósito, un interruptor de flotador. `ok` es «hay agua», ya filtrado (5 s seguidos
 * sin agua para darlo por vacío y 30 s con agua para volver); `null` si la caja no lo lleva.
 */
export interface NivelDeposito {
  /** El ajuste `deposito_sensor` de `/api/ajustes`. */
  instalado: boolean;
  ok: boolean | null;
}

/** `fallos[].sensor` del sensor de nivel del depósito. */
export const ORIGEN_DEPOSITO = "deposito";
/** Código de `fallos[]` del depósito sin agua; también el motivo de los atomizadores. */
export const CODIGO_SIN_AGUA = "sin_agua";

/** `true` si el estado dice que el flotador no detecta agua. Sin sensor o sin el grupo, no. */
export function depositoSinAgua(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): boolean {
  const d = estado?.sensores.deposito;
  return d !== undefined && d.instalado && d.ok === false;
}

/**
 * `sensores.sustrato` de `/api/estado` (capacidad `sustrato`): la sonda opcional DS18B20
 * clavada en el sustrato. Solo informa: ningún actuador la mira. El grupo solo viene con el
 * ajuste `sonda_sustrato` activado. Con la sonda caída, `temperatura_c` es `null`.
 */
export interface LecturaSustrato {
  ok: boolean;
  /** Con la capacidad `correccion_sustrato`, ya con la corrección de calibración sumada. */
  temperatura_c: number | null;
  edad_s: number | null;
  /**
   * Lo que mide la sonda, sin la corrección (capacidad `correccion_sustrato`). Falta en los
   * firmwares sin ella, que publican lo medido tal cual.
   */
  medido?: { temperatura_c: number | null };
}

/**
 * `sensores.bandeja` de `/api/estado` (capacidad `riego`): el flotador opcional de la bandeja, ya
 * filtrado. El grupo solo viene si la caja lo lleva. `ok` es «sin agua»; su cable suelto se lee
 * como agua, para que no se riegue.
 */
export interface NivelBandeja {
  instalado: boolean;
  ok: boolean | null;
}

/** `true` si la caja lleva el flotador de la bandeja y marca agua. */
export function bandejaConAgua(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): boolean {
  return estado?.sensores.bandeja?.ok === false;
}

/** `fallos[].sensor` de la sonda del sustrato. */
export const ORIGEN_SUSTRATO = "sustrato";

/**
 * `sensores.bh1750` de `/api/estado` (capacidad `bh1750`): el sensor de luz opcional. Solo
 * informa: ninguna salida lo mira. El grupo solo viene si la placa lo ha encontrado en el bus I²C
 * desde que arrancó. Con el sensor caído, `luz_lux` es `null`.
 */
export interface LecturaBh1750 {
  ok: boolean;
  luz_lux: number | null;
  edad_s: number | null;
}

/** `fallos[].sensor` del sensor de luz, y su grupo en `sensores`. */
export const ORIGEN_BH1750 = "bh1750";

/**
 * `sensores.clima_2` de `/api/estado` (capacidad `clima_2`): el segundo sensor de temperatura y
 * humedad. No sustituye al principal ni enciende nada. Dentro de la caja (capacidad
 * `desacuerdo_clima`) frena la niebla y el calor si no coincide con el principal y él no los pide;
 * fuera (`sitio: "exterior"`, capacidad `aire_exterior`) sirve para no ventilar por un máximo cuando
 * el aire de fuera no lo bajaría. El grupo solo viene
 * si la composición lo declara. Lo publicado lleva su corrección de calibración; `medido`, lo que
 * mide. Con el sensor caído, todo `null`.
 */
export interface LecturaClima2 {
  modelo: ModeloClima2;
  sitio: SitioClima;
  ok: boolean;
  temperatura_c: number | null;
  humedad_pct: number | null;
  edad_s: number | null;
  medido: { temperatura_c: number | null; humedad_pct: number | null };
}

/** `fallos[].sensor` del segundo sensor de clima, y su grupo en `sensores`. */
export const ORIGEN_CLIMA_2 = "clima_2";

/**
 * `sensores.suelo_1` y `suelo_2` de `/api/estado` (capacidad `suelo`): una sonda capacitiva de
 * humedad del suelo. Solo informa. Cada grupo solo viene si la caja la lleva. `humedad_pct` es
 * `null` con la sonda en fallo o sin calibrar (sin calibrar puede estar `ok`).
 */
export interface LecturaSuelo {
  ok: boolean;
  humedad_pct: number | null;
  edad_s: number | null;
  calibrada: boolean;
  /** Lo último medido, valga o no: es lo que mira el asistente de calibración. `null` sin medir aún. */
  lectura_mv: number | null;
}

/** Lo común de `sensores.ph` y `sensores.ec` de `/api/estado` (capacidad `ph_ec`). */
interface LecturaAgua {
  ok: boolean;
  edad_s: number | null;
  /** Puntos de calibración que tiene puestos: 0, sin calibrar; `null`, la placa aún no lo sabe. */
  puntos_calibracion: number | null;
  /** La temperatura del agua con la que se ha compensado; `null`, sin sonda en el agua: a 25 °C. */
  compensacion_c: number | null;
}

/**
 * Las sondas del agua. Cada grupo solo viene si la placa ha encontrado esa sonda desde que
 * arrancó. Con ella caída, el valor es `null`. Solo informan.
 */
export interface LecturaPh extends LecturaAgua {
  ph: number | null;
}
export interface LecturaEc extends LecturaAgua {
  /** Conductividad a 25 °C, en µS/cm. */
  ec_us_cm: number | null;
}

/**
 * `fallos[].sensor` de la falta de hora de pared con alguna luz montada (código `sin_hora`,
 * capacidad `luz`): la luz queda apagada hasta que la web se la ponga.
 */
export const ORIGEN_HORA = "hora";

/**
 * `fallos[].sensor` de la bomba de rellenado (capacidad `rellenado`): con el código
 * `sin_efecto`, bloqueada hasta que la rearmen; con `sin_flotador`, montada sin el flotador.
 */
export const ORIGEN_RELLENADO = "rellenado";
/** Código de `fallos[]` de la bomba de rellenado montada sin el ajuste `deposito_sensor`. */
export const CODIGO_SIN_FLOTADOR = "sin_flotador";

/**
 * `fallos[].sensor` del riego (capacidad `riego`): `sin_efecto`, bloqueado hasta que alguien quite
 * el bloqueo; `tope_diario`, sin sitio para otra dosis hoy; `sin_sonda`, por humedad y sin su
 * sonda montada y calibrada. El agua en la bandeja va con `bandeja` y `bandeja_con_agua`.
 */
export const ORIGEN_RIEGO = "riego";
export const ORIGEN_BANDEJA = "bandeja";
export const CODIGO_SIN_SONDA = "sin_sonda";

/**
 * `fallos[].sensor` de una composición guardada que no vale (código `invalida`, capacidad
 * `salidas_extra`): la placa arrancó con las cuatro de siempre en sus pines de fábrica.
 */
export const ORIGEN_COMPOSICION = "composicion";

/**
 * Temperatura del sustrato que vale ahora: `null` si la caja no lleva sonda, si el firmware
 * no la conoce o si la sonda no está bien (nunca su último valor).
 */
export function temperaturaSustrato(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): number | null {
  const s = estado?.sensores.sustrato;
  return s?.ok ? s.temperatura_c : null;
}

/** La luz que se mide ahora, en lux: `null` si la caja no lleva sensor de luz o si no está bien. */
export function luzMedida(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): number | null {
  const s = estado?.sensores.bh1750;
  return s?.ok ? s.luz_lux : null;
}

/** El segundo sensor de clima de la caja, o `undefined` si no lo declara (o el firmware no lo conoce). */
export function segundoClima(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): LecturaClima2 | undefined {
  return estado?.sensores.clima_2;
}

/** La temperatura del segundo sensor de clima: `null` si la caja no lo lleva o si no está bien. */
export function temperatura2Medida(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): number | null {
  const s = estado?.sensores.clima_2;
  return s?.ok ? s.temperatura_c : null;
}

/** La humedad del segundo sensor de clima: `null` si la caja no lo lleva o si no está bien. */
export function humedad2Medida(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): number | null {
  const s = estado?.sensores.clima_2;
  return s?.ok ? s.humedad_pct : null;
}

/** La humedad del suelo de una sonda, en %: `null` si la caja no la lleva, falla o está sin calibrar. */
export function humedadSueloMedida(estado: Pick<EstadoEstacion, "sensores"> | null | undefined, id: IdSondaSuelo): number | null {
  const s = estado?.sensores[id];
  return s?.ok ? s.humedad_pct : null;
}

/** El pH o la EC que se mide ahora: `null` si la caja no lleva esa sonda o si no está bien. */
export function aguaMedida(estado: Pick<EstadoEstacion, "sensores"> | null | undefined, id: IdSondaAgua): number | null {
  const s = estado?.sensores[id];
  if (!s?.ok) return null;
  return "ph" in s ? s.ph : s.ec_us_cm;
}

/** «Sonda de humedad del suelo 1». */
export function nombreSondaSuelo(id: IdSondaSuelo): string {
  return `Sonda de humedad del suelo ${IDS_SONDAS_SUELO.indexOf(id) + 1}`;
}

/** `fallos[].sensor` del diagnóstico del bus I²C: no es un sensor, es el cableado de los dos. */
export const ORIGEN_BUS = "bus";

/**
 * Códigos de `fallos[]` del bus I²C (`sensor: "bus"`), cuando no contesta ningún sensor y
 * la estación mide las líneas: `…_bajo` es una línea sujeta a masa y `…_sin_subida`, una
 * sin resistencia de subida (cable suelto o sensor sin alimentar). Sin `sda`/`scl`, las dos.
 */
export const CODIGOS_BUS = [
  "bus_sda_bajo",
  "bus_scl_bajo",
  "bus_bajo",
  "bus_sda_sin_subida",
  "bus_scl_sin_subida",
  "bus_sin_subida",
] as const;
export type CodigoBus = (typeof CODIGOS_BUS)[number];

/**
 * `fallos[].sensor` de un máximo que la ventilación no consigue bajar (capacidad `maximos_clima`,
 * código `sin_efecto`). Es de la variable y no de una salida: la extracción sigue renovando aire.
 */
export const ORIGEN_HUMEDAD_MAXIMA = "humedad_maxima";
export const ORIGEN_TEMPERATURA_MAXIMA = "temperatura_maxima";

/** `true` si la entrada de `fallos` es de una luz apagada por temperatura (capacidad `luz_regulable`). */
export function esFalloDeCorteDeLuz(fallo: { codigo: string }): boolean {
  return fallo.codigo === MOTIVO_SOBRETEMPERATURA;
}

/** `true` si la entrada de `fallos` es de un máximo que no baja ventilando. */
export function esFalloDeMaximo(fallo: { sensor: string }): boolean {
  return fallo.sensor === ORIGEN_HUMEDAD_MAXIMA || fallo.sensor === ORIGEN_TEMPERATURA_MAXIMA;
}

/** `true` si la entrada de `fallos` es del bus I²C y no de un sensor ni de un actuador. */
export function esFalloDeBus(fallo: { sensor: string }): boolean {
  return fallo.sensor === ORIGEN_BUS;
}

/** Nombre para mostrar de quien firma una entrada de `fallos`: un sensor, un actuador o el bus. */
export function nombreOrigenFallo(id: string): string {
  if (id === ORIGEN_BUS) return "Bus I²C";
  if (id === ORIGEN_DEPOSITO) return "Depósito";
  if (id === ORIGEN_SUSTRATO) return "Sonda del sustrato";
  if (id === ORIGEN_BH1750) return "Sensor de luz";
  if (id === ORIGEN_CLIMA_2) return "Segundo sensor de clima";
  if (esSondaSuelo(id)) return nombreSondaSuelo(id);
  if (esSondaAgua(id)) return nombreSondaAgua(id);
  if (id === ORIGEN_COMPOSICION) return "Composición";
  if (id === ORIGEN_HORA) return "Hora de la placa";
  if (id === ORIGEN_RELLENADO) return "Bomba de rellenado";
  if (id === ORIGEN_RIEGO) return "Riego";
  if (id === ORIGEN_BANDEJA) return "Bandeja";
  if (id === ORIGEN_HUMEDAD_MAXIMA) return "Humedad máxima";
  if (id === ORIGEN_TEMPERATURA_MAXIMA) return "Temperatura máxima";
  if (NOMBRES_ACTUADOR[id]) return NOMBRES_ACTUADOR[id];
  // Los sensores (sht45, scd40) van en mayúsculas; lo demás es una salida añadida.
  return id === "sht45" || id === "scd40" ? id.toUpperCase() : nombreSalida(id);
}

/** Código de `fallos[]` de un actuador que agota su tiempo máximo sin mover su variable. */
export const CODIGO_SIN_EFECTO = "sin_efecto";

/**
 * Entrada de `fallos`: un sensor caído; con el código `sin_efecto`, un actuador que no
 * consigue nada (p. ej. atomizadores con el depósito vacío); con `sensor: "bus"`, el
 * diagnóstico de las líneas del bus I²C, que acompaña a los `sin_respuesta` de los sensores;
 * con `sensor: "deposito"` y el código `sin_agua`, el flotador que no detecta agua; o, con
 * `sensor: "sustrato"`, la sonda del sustrato, que solo informa. `humedad_maxima` y
 * `temperatura_maxima`, también con `sin_efecto`, son un máximo que ventilar no baja.
 */
export interface FalloSensor {
  /** Id del sensor; con `sin_efecto`, id del actuador (`atomizador_a`, `calentador`…); `bus` con los códigos `bus_…`. */
  sensor: SensorId | IdActuador | typeof ORIGEN_BUS | typeof ORIGEN_DEPOSITO | (string & {});
  codigo: "sin_respuesta" | "crc" | "fuera_de_rango" | "saturado" | "sin_efecto" | "sin_agua" | CodigoBus | (string & {});
  mensaje: string;
  desde_s: number;
}

/** `diagnostico.motivo_reinicio`: por qué arrancó la placa la última vez. */
export type MotivoReinicio =
  | "encendido"
  | "perro_guardian"
  | "caida_tension"
  | "reinicio_pedido"
  | "panico"
  | "otro"
  | (string & {});

/** Grupo `diagnostico` de `/api/estado` (capacidad `diagnostico`). */
export interface Diagnostico {
  motivo_reinicio: MotivoReinicio;
  memoria_libre_bytes: number;
  /** La menor memoria libre desde el arranque. */
  memoria_minima_bytes: number;
  /** Mayor tiempo entre dos ciclos del lazo en el último minuto; `null` sin medida aún. */
  ciclo_maximo_ms: number | null;
  /**
   * Cuántas veces ha arrancado la placa, este arranque incluido (capacidad `registro`).
   * Falta en los firmwares sin esa capacidad.
   */
  arranques?: number;
}

/**
 * Pausa de mantenimiento (capacidad `pausa`): el grupo `pausa` de `/api/estado` y la
 * respuesta de `POST` y `DELETE /api/pausa`. Mientras está activa, todos los actuadores
 * van apagados con el motivo `pausa`.
 */
export interface Pausa {
  activa: boolean;
  /** Segundos que le quedan; 0 si no hay pausa. */
  restante_s: number;
}

/**
 * Prueba de una salida (capacidad `prueba`): el grupo `prueba` de `/api/estado` y la
 * respuesta de `POST /api/prueba`. Mientras está activa, ese actuador hace lo que diga la
 * prueba, con el motivo `prueba`.
 */
export interface Prueba {
  activa: boolean;
  /** El actuador en prueba; `null` si no hay ninguna. */
  actuador: string | null;
  /** Segundos que le quedan; 0 si no hay prueba. */
  restante_s: number;
}

/**
 * Caja fuera de servicio (capacidad `fuera_de_servicio`): la respuesta de `GET` y `PUT
 * /api/servicio`. Mientras lo está no regula nada: todos los actuadores van apagados con
 * el motivo `fuera_de_servicio`, los sensores siguen midiendo y sobrevive a reinicios y a
 * actualizaciones hasta que alguien la reactive.
 */
export interface Servicio {
  fuera_de_servicio: boolean;
}

/**
 * Respuesta de `PUT /api/nombre` (capacidad `nombre`): el nombre que queda guardado y
 * anunciado, el host mDNS que le corresponde y si la estación se va a reiniciar para
 * anunciarlo (`reinicio`, solo si mDNS no ha vuelto a arrancar en marcha).
 */
export interface CambioNombre {
  nombre: string;
  host: string;
  reinicio: boolean;
}

/** El próximo cambio de hora de la zona: a partir de `epoch_s` (UTC) vale `desfase_min`. */
export interface CambioHora {
  epoch_s: number;
  desfase_min: number;
}

/**
 * Hora de pared de la placa (capacidad `hora`): el grupo `hora` de `/api/estado` y la
 * respuesta de `GET` y `PUT /api/hora`. Sin hora, todo `null` salvo `valida`.
 */
export interface HoraPlaca {
  /** La web se la ha puesto desde el último arranque. */
  valida: boolean;
  /** Segundos UTC según la placa. */
  epoch_s: number | null;
  /** Desfase de la zona que vale ahora, en minutos. */
  desfase_min: number | null;
  /** Minuto de la hora local (0 a 1439): el que mira el horario de la luz. */
  minuto_del_dia: number | null;
  /** Segundos desde el último `PUT /api/hora`. */
  edad_s: number | null;
  /** El próximo cambio de hora que le dio la web, si aún no ha llegado. */
  cambio: CambioHora | null;
  /**
   * De dónde sale: `web` (la puso la web con `PUT /api/hora`) o `restaurada` (la placa la
   * recuperó de su memoria RTC tras un reinicio por software, un pánico o el perro guardián).
   * `null` sin hora. Falta en los firmwares anteriores al 0.25.0.
   */
  origen?: OrigenHora | null;
}

/** El campo `origen` de `GET /api/hora`. */
export type OrigenHora = "web" | "restaurada";

/** Cuerpo de `PUT /api/hora`. */
export interface PeticionHora {
  epoch_s: number;
  desfase_min: number;
  cambio: CambioHora | null;
}

/** Estados de la bomba de rellenado. */
export const ESTADOS_RELLENADO = ["reposo", "llenando", "bloqueada"] as const;
export type EstadoBomba = (typeof ESTADOS_RELLENADO)[number];

/**
 * Por qué está bloqueada la bomba: `sin_nivel` (agotó su tiempo sin que el flotador dijera
 * agua), `limite_diario` (le tocaba un llenado más de los permitidos en 24 h) o `reinicio` (la
 * placa se reinició a medio llenado). La web acepta otras cadenas.
 */
export const CAUSAS_BLOQUEO = ["sin_nivel", "limite_diario", "reinicio"] as const;
export type CausaBloqueo = (typeof CAUSAS_BLOQUEO)[number] | (string & {});

/**
 * La bomba de rellenado (capacidad `rellenado`): el grupo `rellenado` de `/api/estado` (solo
 * con una bomba montada) y la respuesta de `POST /api/rellenado/rearmar`.
 */
export interface EstadoRellenado {
  estado: EstadoBomba | (string & {});
  /** `null` si no está bloqueada. */
  causa: CausaBloqueo | null;
  /** Segundos que lleva el llenado en curso; 0 si no llena. */
  llenando_s: number;
  /** Llenados empezados en las últimas 24 h (desde el arranque o el último rearme). */
  llenados_24h: number;
  /** Lo que falta de `rellenado.pausa_s` desde el último llenado; 0 si ya puede. */
  espera_s: number;
}

/** `true` si la bomba de rellenado está bloqueada hasta que la rearmen. */
export function bombaBloqueada(estado: Pick<EstadoEstacion, "rellenado"> | null | undefined): boolean {
  return estado?.rellenado?.estado === "bloqueada";
}

/** Por qué está bloqueado el riego: dos riegos sin subir la humedad, o lo guardado no se entiende. */
export type CausaRiego = "sin_efecto" | "ilegible";

/**
 * El riego (capacidad `riego`): el grupo `riego` de `/api/estado` (solo con una salida de riego
 * montada) y la respuesta de `POST /api/riego/desbloquear`.
 */
export interface EstadoRiego {
  estado: "reposo" | "regando" | "bloqueado" | (string & {});
  modo: ParamRiego["modo"] | (string & {});
  /** `null` si no está bloqueado. */
  causa: CausaRiego | (string & {}) | null;
  /** Segundos que lleva el riego en curso; 0 si no riega. */
  regando_s: number;
  /** Segundos de bomba de hoy (día de la hora local), pruebas incluidas. */
  segundos_hoy: number;
  max_dia_s: number;
  /** Hoy ya no cabe otra dosis. */
  tope_diario: boolean;
  /** Lo que falta de la pausa entre riegos; 0 si ya puede. */
  espera_s: number;
  /** Segundos desde el último riego; `null` si no ha regado o la placa no sabe cuándo. */
  ultimo_hace_s: number | null;
  /** Riegos seguidos sin que suba la humedad; con 2, se bloquea. */
  riegos_sin_subida: number;
}

/** `true` si el riego está bloqueado hasta que alguien quite el bloqueo. */
export function riegoBloqueado(estado: Pick<EstadoEstacion, "riego"> | null | undefined): boolean {
  return estado?.riego?.estado === "bloqueado";
}

/** El grupo `riego` de `/api/funciones`: sus límites, en `RANGOS_RIEGO` (api-estacion/riego.ts). */
export interface ParamRiego {
  /** Por humedad (al bajar de `umbral_pct` la `sonda`) o por horario (`horas_min`). */
  modo: "apagado" | "humedad" | "horario";
  sonda: IdSondaSuelo;
  umbral_pct: number;
  /** Lo que dura cada riego. */
  dosis_s: number;
  /** Lo mínimo entre dos riegos. */
  pausa_s: number;
  /** Segundos de bomba al día como mucho. */
  max_dia_s: number;
  /** Hasta cuatro minutos del día (hora local), en orden. */
  horas_min: number[];
}

/** El grupo `secado` de `/api/funciones`: sus límites, en `RANGOS_SECADO` (api-estacion/secado.ts). */
export interface ParamSecado {
  /** Quién baja la humedad por encima de su máximo. */
  orden: "ventilar_primero" | "solo_secar" | "a_la_vez";
  /** Lo que puede estar encendido seguido. */
  max_s: number;
  /** Lo que descansa al agotarlo. */
  pausa_s: number;
}

/** Por qué está bloqueada la válvula de CO₂: pulsos sin subir el CO₂, o lo guardado no se entiende o no se guarda. */
export type CausaCo2 = "sin_efecto" | "ilegible";

/**
 * La válvula de CO₂ (capacidad `co2`): el grupo `co2` de `/api/estado` (solo con ella montada) y la
 * respuesta de `POST /api/co2/desbloquear`.
 */
export interface EstadoCo2 {
  estado: "reposo" | "dosificando" | "bloqueado" | (string & {});
  /** `null` si no está bloqueada. */
  causa: CausaCo2 | (string & {}) | null;
  /** Segundos que lleva abierta; 0 cerrada. */
  abierta_s: number;
  /** Segundos de válvula abierta de hoy (día de la hora local), pruebas incluidas. */
  segundos_hoy: number;
  max_dia_s: number;
  /** Hoy ya no cabe otro pulso. */
  tope_diario: boolean;
  /** Gas gastado hoy, estimado con el caudal declarado; `null` sin él. */
  litros_hoy: number | null;
  /** Lo que falta para poder abrir otra vez. */
  espera_s: number;
  /** Pulsos seguidos sin que suba el CO₂; con 5, se bloquea. */
  pulsos_sin_subida: number;
  /** La caja ha pasado de 2000 ppm: hay que ventilar la habitación. */
  peligro: boolean;
}

/** `true` si la válvula de CO₂ está bloqueada hasta que alguien quite el bloqueo. */
export function co2Bloqueado(estado: Pick<EstadoEstacion, "co2"> | null | undefined): boolean {
  return estado?.co2?.estado === "bloqueado";
}

/** El grupo `co2` de `/api/funciones`: sus límites, en `RANGOS_CO2` (api-estacion/co2.ts). */
export interface ParamCo2 {
  /** Lo que se abre la válvula cada vez. */
  pulso_s: number;
  /** Lo mínimo cerrada entre dos aperturas. */
  pausa_s: number;
  /** Segundos de válvula abierta al día como mucho. */
  max_dia_s: number;
  /** Caudal del regulador, solo para estimar el gas gastado; 0, sin declarar. */
  caudal_l_h: number;
}

/** El grupo `frio` de `/api/funciones`: sus límites, en `RANGOS_FRIO` (api-estacion/frio.ts). */
export interface ParamFrio {
  /** Quién baja la temperatura por encima de su máximo. */
  orden: "ventilar_primero" | "solo_enfriar" | "a_la_vez";
  /** Lo que puede estar encendido seguido. */
  max_s: number;
  /** Lo que descansa al agotarlo. */
  pausa_s: number;
}

/**
 * `GET /api/funciones` (capacidades `luz`, `recirculacion` y `rellenado`): los parámetros de
 * las funciones que no dependen del cultivo. Son ajustes de la caja guardados en la placa.
 */
export interface FuncionesEstacion {
  /** Tramo de luz en minutos de la hora local; puede cruzar la medianoche. */
  luz: {
    encender_min: number;
    apagar_min: number;
    /** Brillo de día, 5 a 100. Los tres siguientes, solo con la capacidad `luz_regulable`. */
    brillo_pct?: number;
    /** Minutos de amanecer y de atardecer, dentro del tramo; 0, sin rampa. */
    rampa_min?: number;
    /** Por encima de esta temperatura (20 a 35 °C) la luz se apaga. */
    corte_c?: number;
    /** Siempre apagada: no enciende ningún minuto y el tramo se conserva. Solo con la capacidad `luz_apagada`. */
    apagada?: boolean;
  };
  recirculacion: {
    periodo_s: number;
    duracion_s: number;
    con_niebla: boolean;
    /** Siempre encendida, sin tiempo máximo ni pausa; el ciclo se conserva. Solo con la capacidad `recirculacion_continua`. */
    continua?: boolean;
  };
  rellenado: { max_s: number; pausa_s: number; rellenados_dia_max: number };
  /** El riego del suelo. Solo con la capacidad `riego`. */
  riego?: ParamRiego;
  /** El deshumidificador. Solo con la capacidad `secado`. */
  secado?: ParamSecado;
  /** El aparato de frío. Solo con la capacidad `frio`. */
  frio?: ParamFrio;
  /** La válvula de CO₂. Solo con la capacidad `co2`. */
  co2?: ParamCo2;
  /** Ciclo día y noche de las consignas. Solo con la capacidad `ciclo`. */
  ciclo?: CicloPlaca;
  /**
   * Potencia de cada ventilador añadido (extracción y recirculación) por su id, de 30 a 100 en
   * pasos de 5. Solo con la capacidad `potencia_propia`.
   */
  potencias?: Record<string, number>;
  /**
   * La programación propia de cada luz por su id, o `null` si sigue la común (`luz`). El corte por
   * temperatura es siempre el común. Solo con la capacidad `luz_por_canal`.
   */
  luces?: Record<string, ProgramaLuz | null>;
}

/** La programación propia de una luz (`luces.<id>` de `/api/funciones`): los campos de `luz` sin el corte. */
export interface ProgramaLuz {
  encender_min: number;
  apagar_min: number;
  brillo_pct: number;
  rampa_min: number;
  apagada: boolean;
}

/** Los grupos de `/api/funciones` que tienen todos los firmwares con ese recurso. */
export type GrupoFunciones = "luz" | "recirculacion" | "rellenado";

/**
 * El grupo `ciclo` de `/api/funciones` (capacidad `ciclo`): con `activo`, la placa regula con
 * las consignas de `noche` desde `noche_desde_min` hasta `dia_desde_min` (minutos de su hora
 * local) y con las de `/api/consignas`, que son las de día, el resto. Sin hora de pared, con las
 * de día. `noche` son unas consignas completas, con sus tiempos máximos.
 */
export interface CicloPlaca {
  activo: boolean;
  dia_desde_min: number;
  noche_desde_min: number;
  noche: Consignas;
  /**
   * Tramos de más del día, ordenados por su hora. Solo con la capacidad `tramos`: rige en cada
   * momento el tramo que empezó el último, sea el día, la noche o uno de estos.
   */
  tramos?: TramoPlaca[];
}

/** Un tramo de más del ciclo (`ciclo.tramos`): desde qué minuto de la hora local rige y con qué consignas, completas. */
export interface TramoPlaca {
  desde_min: number;
  consignas: Consignas;
}

/** El grupo `ciclo` de `/api/estado` (capacidad `ciclo`): con qué consignas regula la placa. */
export interface EstadoCicloPlaca {
  activo: boolean;
  /** Siempre `dia` con el ciclo apagado o sin hora de pared. */
  tramo: "dia" | "noche";
  /** El ciclo está activo pero la placa no tiene hora: regula con las de día. */
  sin_hora: boolean;
  /**
   * Solo con la capacidad `tramos`: el índice en `ciclo.tramos` de `/api/funciones` del tramo de
   * más con el que regula ahora, o `null` si regula con las de día o las de noche (`tramo`).
   */
  extra?: number | null;
}

/** Cuerpo de `PUT /api/funciones`: solo los grupos y campos que cambian. */
export type FuncionesParciales = { [G in GrupoFunciones]?: Partial<FuncionesEstacion[G]> } & {
  ciclo?: Partial<Omit<CicloPlaca, "noche" | "tramos">> & {
    noche?: ConsignasParciales;
    /** La lista entera, que sustituye a la que hubiera. A cada tramo, lo que le falte lo pone la placa de las de día. */
    tramos?: { desde_min: number; consignas?: ConsignasParciales }[];
  };
  riego?: Partial<ParamRiego>;
  secado?: Partial<ParamSecado>;
  frio?: Partial<ParamFrio>;
  co2?: Partial<ParamCo2>;
  potencias?: Record<string, number>;
  luces?: Record<string, Partial<ProgramaLuz> | null>;
};

export interface EstadoEstacion {
  nombre: string;
  /** Como en `/api/info`. Falta en firmwares anteriores a este campo. */
  mac?: string;
  version: string;
  uptime_s: number;
  wifi_rssi_dbm: number | null;
  sensores: {
    sht45: LecturaSht45;
    scd40: LecturaScd40;
    /** Falta en firmwares anteriores a la capacidad `deposito`. */
    deposito?: NivelDeposito;
    /** Solo con la capacidad `sustrato` y el ajuste `sonda_sustrato` activado. */
    sustrato?: LecturaSustrato;
    /** Solo con la capacidad `bh1750` y el sensor de luz encontrado en el bus. */
    bh1750?: LecturaBh1750;
    /** Solo con la capacidad `clima_2` y el segundo sensor de clima declarado en la composición. */
    clima_2?: LecturaClima2;
    /** Solo con la capacidad `suelo`, las que lleve la caja. */
    suelo_1?: LecturaSuelo;
    suelo_2?: LecturaSuelo;
    /** Solo con la capacidad `riego` y el flotador de la bandeja montado. */
    bandeja?: NivelBandeja;
    /** Solo con la capacidad `ph_ec`, las que la placa haya encontrado. */
    ph?: LecturaPh;
    ec?: LecturaEc;
  };
  control: {
    temperatura_c: number | null;
    humedad_pct: number | null;
    co2_ppm: number | null;
  };
  /** Los cuatro de IDS_ACTUADOR; puede traer otros (p. ej. `ventilador_int`). */
  actuadores: Record<IdActuador, EstadoActuador> & Record<string, EstadoActuador>;
  fallos: FalloSensor[];
  /** Falta en firmwares anteriores a la capacidad `diagnostico`. */
  diagnostico?: Diagnostico;
  /** Falta en firmwares anteriores a la capacidad `pausa`. */
  pausa?: Pausa;
  /** Falta en firmwares anteriores a la capacidad `prueba`. */
  prueba?: Prueba;
  /** La caja no regula nada hasta reactivarla. Falta en firmwares sin la capacidad `fuera_de_servicio`. */
  fuera_de_servicio?: boolean;
  /** Hora de pared de la placa. Solo con la capacidad `hora` (los firmwares que la tienen la mandan siempre). */
  hora?: HoraPlaca;
  /** La bomba de rellenado. Solo con la capacidad `rellenado` y una bomba montada. */
  rellenado?: EstadoRellenado;
  /** El riego. Solo con la capacidad `riego` y una salida de riego montada. */
  riego?: EstadoRiego;
  /** La válvula de CO₂. Solo con la capacidad `co2` y una montada. */
  co2?: EstadoCo2;
  /** Lo pedido a mano para cada una de las cuatro de siempre. Solo con la capacidad `manual`. */
  manual?: ModosManual;
  /** Lo pedido a mano para cada luz. Solo con la capacidad `luces_a_mano` y alguna luz montada. */
  luces_a_mano?: LucesAMano;
  /** El autoajuste de la ráfaga de niebla y lo aprendido. Solo con la capacidad `autoajuste_rafaga`. */
  autoajuste?: EstadoAutoajuste;
  /** El ciclo día y noche de las consignas y el tramo en vigor. Solo con la capacidad `ciclo`. */
  ciclo?: EstadoCicloPlaca;
  /** La humedad objetivo en vigor y de dónde sale. Solo con la capacidad `humedad_vpd`. */
  humedad_objetivo?: EstadoHumedadObjetivo;
  /** Lo comparado con el aire de fuera. Solo con la capacidad `aire_exterior` y el segundo sensor de clima fuera de la caja. */
  aire_exterior?: EstadoAireExterior;
  /** Lo comparado entre los dos sensores de clima. Solo con la capacidad `desacuerdo_clima` y el segundo dentro de la caja. */
  desacuerdo_clima?: EstadoDesacuerdoClima;
}

/**
 * El grupo `autoajuste` de `/api/estado` (capacidad `autoajuste_rafaga`). Lo aprendido vive en
 * la RAM de la placa: tras un reinicio vuelve a la suposición inicial y se aprende de nuevo.
 */
export interface EstadoAutoajuste {
  /** El ajuste `atomizadores_autoajuste`. */
  activo: boolean;
  /**
   * Puntos de humedad relativa que sube la caja por segundo de niebla (todos los atomizadores
   * a la vez), con dos decimales. `1` antes de la primera medida.
   */
  ganancia_pct_s: number;
  /** Si hay al menos una medida desde el arranque. */
  aprendida: boolean;
  /** Ráfagas medidas desde el arranque. */
  ciclos: number;
  /** Lo que duró (o dura) la última ráfaga calculada, en segundos; `0` si aún ninguna. */
  rafaga_s: number;
}

/**
 * Modo de una de las cuatro salidas de siempre (`PUT /api/manual`): `auto` decide el lazo;
 * `encendido` y `apagado` son a mano, sin tiempo máximo, hasta volver a `auto`. Vive en la RAM
 * de la placa: un reinicio lo devuelve todo a `auto`.
 */
export const MODOS_MANUAL = ["auto", "encendido", "apagado"] as const;
export type ModoManual = (typeof MODOS_MANUAL)[number];

/** `GET /api/manual`, su `PUT` y el grupo `manual` de `/api/estado`: el modo de cada una de las cuatro. */
export type ModosManual = Record<IdActuador, ModoManual>;

/** Cuerpo de `PUT /api/manual`: solo las que cambian (al menos una). */
export type CambioManual = Partial<ModosManual>;

/** Una luz en `GET` y `PUT /api/luces`: en `auto` sigue su horario; si no, le quedan `restante_s`. */
export interface LuzAMano {
  modo: ModoManual;
  /** 0 en `auto`. */
  restante_s: number;
  /** Solo encendida; vale para las que se regulan por PWM. */
  brillo_pct: number | null;
}
export type LucesAMano = Record<string, LuzAMano>;

/** Cuerpo de `PUT /api/luces`: solo las luces que cambian (al menos una). Sin `duracion_s`, 20 h. */
export type CambioLuces = Record<string, { modo: ModoManual; duracion_s?: number; brillo_pct?: number }>;

/** `true` si la estación dice que está fuera de servicio. Sin estado o sin el campo, no. */
export function fueraDeServicio(estado: Pick<EstadoEstacion, "fuera_de_servicio"> | null | undefined): boolean {
  return estado?.fuera_de_servicio === true;
}

/**
 * Una muestra de `GET /api/historial` (capacidad `historial`): lo que pasó en el minuto
 * que termina en `uptime_s`. Las medidas son la media de las lecturas válidas de ese
 * minuto, o `null` si no hubo ninguna.
 */
export interface MuestraHistorial {
  /** Segundos desde el arranque de la estación al acabar el minuto. */
  uptime_s: number;
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
  /** Fracción del minuto que estuvo encendido cada actuador, de 0 a 1. */
  actuadores: Record<IdActuador, number>;
  /**
   * Lo mismo de cada salida añadida (capacidad `salidas_extra`), por su id: las columnas de
   * `campos` que no son de las de siempre. Falta si no hay ninguna.
   */
  extras?: Record<string, number>;
  /**
   * La media del segundo sensor de clima (capacidad `clima_2`), ya corregida: las columnas
   * `clima_2_temperatura_c` y `clima_2_humedad_pct`. Falta si la respuesta no las trae.
   */
  clima_2?: { temperatura_c: number | null; humedad_pct: number | null };
}

/** Una página de `GET /api/historial`. Un reinicio de la estación vacía su historial. */
export interface HistorialEstacion {
  /** Segundos desde el arranque en el momento de responder: sitúa las muestras en el tiempo. */
  uptime_s: number;
  /** Segundos entre dos muestras. */
  periodo_s: number;
  /** En orden, de la más vieja a la más nueva. */
  muestras: MuestraHistorial[];
  /** `desde_s` de la página siguiente; `null` si no quedan más. */
  siguiente_s: number | null;
}

/** Un arranque de `GET /api/registro` (capacidad `registro`). */
export interface ArranquePlaca {
  /** Número de arranque, desde 1. */
  n: number;
  /** Por qué arrancó esa vez: las cadenas de `diagnostico.motivo_reinicio`. */
  motivo: MotivoReinicio;
  /**
   * Cuánto estuvo encendida en ese arranque, un mínimo (la placa guarda su uptime una vez
   * por hora). `null` en el arranque en curso.
   */
  duracion_s: number | null;
}

/** `GET /api/registro`: los últimos 16 arranques que la placa guarda en su NVS. */
export interface RegistroArranques {
  /** Arranques contados, este incluido: el `n` del último de `reinicios`. */
  arranques: number;
  /** Del más viejo al más nuevo; el último es el arranque en curso. */
  reinicios: ArranquePlaca[];
}

/** Arranques que guarda la placa en su registro. */
export const CAPACIDAD_REGISTRO = 16;

/** Grupo `chip` de `GET /api/placa`. */
export interface ChipPlaca {
  /** Por ejemplo `ESP32-D0WD-V3`. */
  modelo: string;
  /** Revisión del silicio: mayor × 100 + menor (`301` es la v3.1). */
  revision: number;
  nucleos: number;
  frecuencia_mhz: number;
  flash_bytes: number;
  /** Partición de aplicación en marcha (`app0` o `app1`), como `ota.particion` de `/api/info`. */
  particion: string | null;
  /** Versión del ESP-IDF con la que se compiló. */
  sdk: string;
}

/** Grupo `red` de `GET /api/placa`. Nunca trae la contraseña de la WiFi. */
export interface RedPlaca {
  conectada: boolean;
  /** `null` sin conexión, igual que `ssid`, `canal` y `rssi_dbm`. */
  ip: string | null;
  /** `setops-<nombre>.local`; `null` si mDNS no ha arrancado. */
  mdns: string | null;
  ssid: string | null;
  canal: number | null;
  rssi_dbm: number | null;
  /**
   * Veces que la placa ha perdido la WiFi desde su arranque (lo que tarda en conectar al
   * arrancar no cuenta). Este campo y los tres siguientes van juntos y solo con la capacidad
   * `diagnostico_red`; viven en RAM, así que un reinicio los pone a cero.
   */
  caidas?: number;
  /** Segundos que duró la última caída, o los que lleva si sigue caída; `null` sin ninguna. */
  ultima_caida_s?: number | null;
  /** Segundos sin WiFi desde el arranque: las caídas y lo que tardó en conectar la primera vez. */
  sin_red_s?: number;
  /** Veces que se abrió sola la red de configuración por llevar un minuto sin WiFi. */
  portales_sin_red?: number;
  /** Solo con la capacidad `recuperacion_red`. */
  recuperacion?: RecuperacionRed;
}

/** Por qué falló una conexión: el código del ESP-IDF y su clase (`red_no_vista`, `clave_rechazada`…). */
export interface ErrorRed {
  codigo: number;
  clase: string;
}

/** Lo que ha hecho la placa para volver a la WiFi desde que arrancó. */
export interface RecuperacionRed {
  reintentos: number;
  reinicios_radio: number;
  /** Aparatos conectados ahora a la red de configuración. */
  clientes_portal: number;
  ultimo_error: ErrorRed | null;
  /** La última caída de 3 min o más; la guarda la placa, también sin corriente. */
  ultima_larga: {
    sin_red_s: number;
    reintentos: number;
    reinicios_radio: number;
    reinicios_placa: number;
    clientes_portal: number;
    ultimo_error: ErrorRed | null;
    /** `reintento`, `reinicio_radio`, `reinicio_placa` o `arranque`; `null` si sigue sin red. */
    resuelta_con: string | null;
  } | null;
}

/** El último escaneo del bus I²C: la placa lo repite como mucho una vez por minuto. */
export interface EscaneoI2c {
  /** Segundos desde que se hizo; `null` si aún no hay ninguno. */
  edad_s: number | null;
  /**
   * `false` si no se pudo recorrer el bus entero (bus averiado o escaneo cortado): que una
   * dirección falte en `direcciones` entonces no quiere decir que no haya nadie.
   */
  completo: boolean;
  /** Las que contestaron, como `0x44`, de menor a mayor. */
  direcciones: string[];
}

/** Grupo `i2c` de `GET /api/placa`. */
export interface BusI2cPlaca {
  sda: number;
  scl: number;
  frecuencia_hz: number;
  /**
   * Veces que la placa ha liberado el bus desde el arranque porque los dos sensores fallaban a
   * la vez (nueve pulsos de SCL y una parada). Solo con la capacidad `diagnostico_red`.
   */
  recuperaciones?: number;
  escaneo: EscaneoI2c;
}

/** Los códigos de `sensores.<id>.fallos_por_tipo`: los de `fallos[].codigo` del estado. */
export const TIPOS_FALLO_SENSOR = ["sin_respuesta", "crc", "fuera_de_rango", "saturado"] as const;
export type TipoFalloSensor = (typeof TIPOS_FALLO_SENSOR)[number];

/** Cómo va conectado un sensor (`sensores.<id>.conexion`). La web acepta otras cadenas. */
export const CONEXIONES_SENSOR = { i2c: "i2c", digital: "digital", un_hilo: "un_hilo", analogica: "analogica" } as const;

/** Un sensor en `GET /api/placa`. */
export interface SensorPlaca {
  /**
   * La caja lo lleva: siempre el SHT45; el SCD40, salvo que se declare sin él (capacidad
   * `piezas_ausentes`); los opcionales, según su ajuste.
   */
  instalado: boolean;
  /**
   * La placa lo ve conectado. `null` si no se puede saber: un flotador (es un contacto),
   * una sonda con el ajuste apagado o un sensor I²C sin escaneo completo ni lecturas.
   */
  detectado: boolean | null;
  /** `i2c`, `digital`, `un_hilo` o `analogica` (`CONEXIONES_SENSOR`). */
  conexion: string;
  /** Solo con `conexion: "i2c"`: su dirección, como `0x44`. */
  direccion?: string;
  /** Solo si no va por I²C: su GPIO. */
  pin?: number;
  /** En hexadecimal; `null` si el sensor no lo da o todavía no se ha leído. */
  serie: string | null;
  /** Fallos desde el arranque (o desde que se activó su ajuste). */
  fallos: number;
  /**
   * `fallos` repartido por tipo (suman `fallos`). Solo con la capacidad `diagnostico_red` y en
   * el SHT45, el SCD40 y la sonda del sustrato: los `fallos` del depósito son las veces que se
   * quedó sin agua.
   */
  fallos_por_tipo?: Record<TipoFalloSensor, number>;
  /**
   * El modelo que hay en su hueco: `sht45`, `sht31` o `bme280` en el de temperatura y humedad
   * (el declarado) y `scd40`, `scd41` o `scd43` en el de CO₂ (`null`, sin identificar). Solo con
   * la capacidad `modelos_sensor`.
   */
  modelo?: string | null;
  /** Presión del aire, solo con un BME280; `null` sin medida buena. */
  presion_hpa?: number | null;
  /** Solo el segundo sensor de clima: `caja` o `exterior`. */
  sitio?: string;
}

/** Los sensores que describe siempre `GET /api/placa`. */
export const IDS_SENSOR_PLACA = ["sht45", "scd40", "deposito", "sustrato"] as const;
export type IdSensorFijo = (typeof IDS_SENSOR_PLACA)[number];
/** Los que solo vienen si están: el de luz y las sondas del agua, si la placa los ha encontrado, y las sondas de suelo y el flotador de la bandeja que lleve la caja. */
export const IDS_SENSOR_OPCIONAL = [ORIGEN_BH1750, ORIGEN_CLIMA_2, ...IDS_SONDAS_SUELO, ORIGEN_BANDEJA, ...IDS_SONDAS_AGUA] as const;
export type IdSensorOpcional = (typeof IDS_SENSOR_OPCIONAL)[number];
export type IdSensorPlaca = IdSensorFijo | IdSensorOpcional;

/**
 * Qué conmuta una salida (capacidad `composicion`): `sin_declarar` (nadie lo ha dicho; va todo
 * o nada), `mosfet` (MOSFET de canal N de nivel lógico o un módulo con él), `rele` (módulo de
 * relé electromecánico, de cualquier polaridad) o `ssr` (relé de estado sólido). Solo un
 * MOSFET activo a nivel alto se regula por PWM.
 */
export const CONMUTADORES = ["sin_declarar", "mosfet", "rele", "ssr"] as const;
export type Conmutador = (typeof CONMUTADORES)[number];

/** Una salida en `GET /api/composicion` (y en la respuesta del `PUT`). */
export interface SalidaComposicion {
  /** Lo guardado: si difiere del que usan los pines, la placa se está reiniciando. */
  conmutador: Conmutador;
  /** La polaridad guardada, la misma de `salidas_activas_bajo` en `/api/ajustes`. */
  activo_bajo: boolean;
  /** Con lo guardado se podría regular por PWM: solo `mosfet` y activa a nivel alto. */
  admite_pwm: boolean;
  /** Se regula por PWM ahora mismo (lo configurado al arrancar). */
  pwm: boolean;
  pin: number;
  /**
   * La caja la lleva. El calentador, según `calentador_instalado` (es el mismo dato); con la
   * capacidad `piezas_ausentes`, cualquiera de las cuatro de siempre puede no estar, y entonces
   * su `pin` es solo el que tomaría al volver a instalarla: no lo usa nadie y está libre.
   */
  instalada: boolean;
  /**
   * Qué hace. Los firmwares de la fase 1 del 0.21.0 no lo mandan: la web la deduce del id de
   * las cuatro de siempre (`FUNCIONES_FIJAS`).
   */
  funcion?: FuncionSalida;
  /** Es una de las cuatro de siempre (no se quita). Falta en los primeros firmwares con composición. */
  fija?: boolean;
  /** Solo las de `humedad`: GPIO del contacto del botón del atomizador; `null` sin pulso. */
  pin_pulso?: number | null;
  /**
   * Pide uno de los canales PWM (capacidad `luz_regulable`): solo en extracción, recirculación y
   * luz. Sin un MOSFET activo a nivel alto no se regula aunque lo pida (`pwm` lo dice).
   */
  pide_pwm?: boolean;
  /** Solo las de luz (capacidad `luz_regulable`): un foco que calienta; se apaga sin SHT45. */
  calienta?: boolean;
  /** Solo las de frío (capacidad `frio`): `compresor` u `otro`; lo que no se conozca se trata como un compresor. */
  aparato?: string;
}

/** Pines de los sensores en `GET /api/composicion` (capacidad `composicion_pines`). */
export interface SensoresComposicion {
  deposito: { pin: number };
  sustrato: { pin: number };
  /** El modelo del sensor de temperatura y humedad. Solo con la capacidad `modelos_sensor`. */
  sht45?: { modelo: string };
  /** Si la caja lleva el SCD40. Solo con la capacidad `piezas_ausentes`. */
  scd40?: { instalado: boolean };
  /** El segundo sensor de temperatura y humedad. Solo con la capacidad `clima_2`. */
  clima_2?: { instalado: boolean; modelo: ModeloClima2; sitio: SitioClima };
  /** Sondas de humedad del suelo, solo con la capacidad `suelo`: `null`, la caja no la lleva. */
  suelo_1?: { pin: number | null };
  suelo_2?: { pin: number | null };
  /** Flotador de la bandeja, solo con la capacidad `riego`: `null`, la caja no lo lleva. */
  bandeja?: { pin: number | null };
}

/**
 * `GET /api/composicion` (capacidad `composicion`): las salidas (las cuatro de siempre primero
 * y, con `salidas_extra`, las añadidas detrás, en su orden), qué las conmuta y en qué pin van,
 * y los pines de los sensores. Los grupos que no son `salidas` faltan en los primeros firmwares
 * con la capacidad.
 */
export interface ComposicionEstacion {
  salidas: Record<IdActuador, SalidaComposicion> & Record<string, SalidaComposicion>;
  sensores?: SensoresComposicion;
  i2c?: { sda: number; scl: number };
  limites?: { salidas: number; pwm: number };
  /** Las funciones con las que el firmware deja crear salidas. */
  funciones?: FuncionSalida[];
  /** Solo en la respuesta de un `PUT` que ha cambiado algo: la estación se reinicia. */
  reinicio?: boolean;
}

/** Lo que cambia o crea de una salida un `PUT /api/composicion`. */
export interface CambioSalidaComposicion {
  conmutador?: Conmutador;
  activo_bajo?: boolean;
  /** Capacidad `composicion_pines`. */
  pin?: number;
  /** Capacidad `composicion_pines`; solo las de `humedad`. `null` lo quita. */
  pin_pulso?: number | null;
  /** Capacidad `salidas_extra`, las añadidas; con `piezas_ausentes`, también las cuatro de siempre. */
  instalada?: boolean;
  /** Obligatoria al crear una salida (capacidad `salidas_extra`); no cambia nunca. */
  funcion?: FuncionSalida;
  /** Capacidad `luz_regulable`; `true` solo en extracción, recirculación y luz. */
  pide_pwm?: boolean;
  /** Capacidad `luz_regulable`; solo las de luz. */
  calienta?: boolean;
  /** Capacidad `frio`; solo las de frío. */
  aparato?: "compresor" | "otro";
}

/**
 * Cuerpo de `PUT /api/composicion`: solo lo que cambia. Una salida a `null` se quita (solo las
 * añadidas); un id nuevo, con `funcion` y `pin`, se crea.
 */
export type CambioComposicion = {
  salidas?: Record<string, CambioSalidaComposicion | null>;
  /** `scd40.instalado`, solo con la capacidad `piezas_ausentes`; `suelo_1` y `suelo_2`, con `suelo`; `sht45.modelo`, con `modelos_sensor`. */
  sensores?: {
    deposito?: { pin: number };
    sustrato?: { pin: number };
    sht45?: { modelo: string };
    scd40?: { instalado: boolean };
    /** Con la capacidad `clima_2`; parcial. */
    clima_2?: { instalado?: boolean; modelo?: ModeloClima2; sitio?: SitioClima };
    bandeja?: { pin: number | null };
  } & {
    [K in IdSondaSuelo]?: { pin: number | null };
  };
  i2c?: { sda?: number; scl?: number };
};

/** La salida de un actuador en `GET /api/placa`. */
export interface SalidaPlaca {
  pin: number;
  instalado: boolean;
  /** La polaridad que usan los pines, como `actuadores.<id>.salida.activo_bajo` del estado. */
  activo_bajo: boolean;
  /** La salida se regula por PWM (hoy, solo el ventilador, y solo con un MOSFET activo a nivel alto). */
  pwm: boolean;
  /** Canal del periférico LEDC; `null` sin PWM. */
  canal: number | null;
  /** Qué la conmuta (el del arranque). Solo con la capacidad `composicion`; sin ella falta. */
  conmutador?: Conmutador;
  /** Qué hace. Solo con la capacidad `salidas_extra`. */
  funcion?: FuncionSalida;
}

/** `pines` de `GET /api/placa` (capacidad `composicion_pines`). */
export interface PinesPlaca {
  /** Los GPIO que valen para una salida y no usa nada de la composición del arranque. */
  libres_salida: number[];
  /** Los de solo entrada: no valen para una salida; para una sonda de humedad del suelo, sí. */
  solo_entrada: number[];
}

/** Un GPIO que no es de un sensor ni de una salida y tampoco está libre. */
export interface PinReservado {
  pin: number;
  /** `boton_boot`, `led`, `flash`, `serie_tx`, `serie_rx`… La web acepta otras cadenas. */
  uso: string;
}

/**
 * `GET /api/placa` (capacidad `placa`): la placa descrita por ella misma. Solo lectura y
 * sin token.
 */
export interface FichaPlaca {
  chip: ChipPlaca;
  red: RedPlaca;
  i2c: BusI2cPlaca;
  sensores: Record<IdSensorFijo, SensorPlaca> & Partial<Record<IdSensorOpcional, SensorPlaca>>;
  /** Los cuatro de `IDS_ACTUADOR` y, con la capacidad `salidas_extra`, las añadidas detrás. */
  salidas: Record<IdActuador, SalidaPlaca> & Record<string, SalidaPlaca>;
  /** Ordenados por número de pin. */
  pines_reservados: PinReservado[];
  /** Solo con la capacidad `composicion_pines`. */
  pines?: PinesPlaca;
  /** La memoria NVS de la placa. Solo con la capacidad `nvs`. */
  nvs?: NvsPlaca;
}

/**
 * El grupo `nvs` de `GET /api/placa` (capacidad `nvs`): las entradas de 32 bytes de la
 * partición (`null` si la placa no las pudo leer) y el último fallo al escribir desde el arranque.
 */
export interface NvsPlaca {
  entradas_usadas: number | null;
  entradas_libres: number | null;
  entradas_total: number | null;
  ultimo_error: ErrorNvs | null;
}

export interface ErrorNvs {
  /** Código del ESP-IDF: `ESP_ERR_NVS_NOT_ENOUGH_SPACE`, `ESP_FAIL`, `ESP_ERR_FLASH_OP_FAIL`… */
  codigo: string;
  /** La clave que no se pudo escribir (`fuera_serv`, `consignas`…). */
  clave: string;
  /** Segundos desde el fallo. */
  hace_s: number;
}

/** GPIO más alto del ESP32: un pin de `GET /api/placa` va de 0 a este. */
export const PIN_MAXIMO = 39;

/**
 * `regular: false` apaga el lazo de ese grupo: su salida no enciende por él y su medida es solo
 * informativa. Falta en los firmwares sin la capacidad `lazos_apagables`, que lo regulan todo,
 * y en los perfiles (`ConsignasPerfil`), donde solo se guarda el `false`.
 */
export interface LazoConsignas {
  regular?: boolean;
}

export interface Consignas {
  humedad: LazoConsignas & {
    objetivo_pct: number;
    banda_pct: number;
    /**
     * Humedad por encima de la cual la caja ventila; `null`, sin máximo. Falta en los firmwares
     * sin la capacidad `maximos_clima` y en los perfiles sin máximo (`ConsignasPerfil`), donde
     * solo se guarda el número.
     */
    maxima_pct?: number | null;
    /**
     * Cómo se dice la humedad objetivo: `humedad` (por `objetivo_pct`, lo de siempre) o `vpd` (la
     * caja traduce `vpd_objetivo_kpa` a una humedad con la temperatura que mide, dentro de los
     * rangos de siempre). Falta en los firmwares sin la capacidad `humedad_vpd` y en los perfiles
     * que regulan por humedad (`ConsignasPerfil`), donde solo se guarda el `vpd`.
     */
    modo?: ModoHumedad;
    /** El VPD del aire que se busca, en kPa; `null`, sin poner. Hace falta con `modo: "vpd"`. */
    vpd_objetivo_kpa?: number | null;
    /**
     * Nebulización por ráfagas: segundos de niebla y segundos de reposo antes de volver a
     * medir. Con `reposo_s` a 0 la niebla es seguida. Solo con la capacidad `rafagas`: faltan
     * en los firmwares anteriores a las ráfagas y en los que tienen `rafagas_caja` (0.29.0), que
     * los llevan en los ajustes (`atomizadores_rafaga_s` y `atomizadores_reposo_s`). Si faltan,
     * el formulario de consignas ni los muestra ni los envía.
     */
    rafaga_s?: number;
    reposo_s?: number;
  };
  co2: LazoConsignas & {
    maximo_ppm: number;
    /**
     * CO₂ por debajo del cual la válvula de CO₂ dosifica; `null`, sin enriquecer. Falta en los
     * firmwares sin la capacidad `co2`. Es de la caja: los perfiles no lo guardan ni lo ponen.
     */
    minimo_ppm?: number | null;
  };
  temperatura: LazoConsignas & {
    objetivo_c: number;
    banda_c: number;
    /** Temperatura por encima de la cual la caja ventila; como `humedad.maxima_pct`. */
    maxima_c?: number | null;
  };
  renovacion: LazoConsignas & { periodo_s: number; duracion_s: number };
  tiempos_maximos: {
    atomizadores_s: number;
    ventilador_s: number;
    calentador_s: number;
    pausa_s: number;
  };
}

export const MODOS_HUMEDAD = ["humedad", "vpd"] as const;
export type ModoHumedad = (typeof MODOS_HUMEDAD)[number];

/**
 * De dónde sale la humedad objetivo con la que regula la caja (`humedad_objetivo.motivo`):
 * `consigna`, es `humedad.objetivo_pct`; `vpd`, la equivalente al VPD pedido; `limite_minimo` y
 * `limite_maximo`, esa equivalente recortada al rango de la humedad objetivo; `humedad_maxima`,
 * recortada por `humedad.maxima_pct`; `fallo_sensor`, en modo `vpd` sin lecturas (no hay
 * objetivo); `sin_regular`, con el lazo de la humedad apagado.
 */
export const MOTIVOS_OBJETIVO_HUMEDAD = ["consigna", "vpd", "limite_minimo", "limite_maximo", "humedad_maxima", "fallo_sensor", "sin_regular"] as const;
export type MotivoObjetivoHumedad = (typeof MOTIVOS_OBJETIVO_HUMEDAD)[number];

/** El grupo `humedad_objetivo` de `/api/estado` (capacidad `humedad_vpd`). */
export interface EstadoHumedadObjetivo {
  modo: ModoHumedad;
  /** La humedad con la que regula el lazo ahora mismo; `null` si no hay (`fallo_sensor`, `sin_regular`). */
  objetivo_pct: number | null;
  /** Un motivo que esta web no conoce (de un firmware posterior) se deja como llega. */
  motivo: MotivoObjetivoHumedad | (string & {});
  /** Solo en modo `vpd`: el VPD pedido y la temperatura (suavizada) con la que se tradujo. */
  vpd_objetivo_kpa: number | null;
  temperatura_c: number | null;
}

/** Cuerpo de `PUT /api/consignas`: todos o solo algunos grupos y campos. */
export type ConsignasParciales = { [G in keyof Consignas]?: Partial<Consignas[G]> };

export const LUGARES_SONDA = ["sustrato", "deposito"] as const;
export type LugarSonda = (typeof LUGARES_SONDA)[number];

/** `GET /api/ajustes` (capacidad `ajustes`): lo que describe la instalación, no el cultivo. */
export interface Ajustes {
  /** Si esta caja lleva calentador. Quitarlo con él encendido lo apaga en el siguiente ciclo. */
  calentador_instalado: boolean;
  /** Altitud de la caja, entero de 0 a 3000. */
  altitud_m: number;
  /** Autocalibración del SCD40. De fábrica apagada: en una cámara cerrada no hay aire de ~400 ppm. */
  co2_autocalibracion: boolean;
  /**
   * El depósito lleva un interruptor de flotador en el GPIO 32: sin agua, los atomizadores
   * no encienden (motivo `sin_agua`). De fábrica `false`. Falta en los firmwares sin la
   * capacidad `deposito`: la web entonces ni lo muestra ni lo envía.
   */
  deposito_sensor?: boolean;
  /**
   * Hay una sonda DS18B20 en el sustrato (GPIO 4). Solo informa: no cambia ningún actuador.
   * De fábrica `false`. Falta en los firmwares sin la capacidad `sustrato`: la web entonces
   * ni lo muestra ni lo envía.
   */
  sonda_sustrato?: boolean;
  /**
   * Potencia a la que gira el ventilador de siempre cuando el control lo enciende (con un
   * firmware anterior al 0.34.0, también los de extracción añadidos): entero de 30 a 100
   * en pasos de 5. De fábrica 100 (todo o nada). No cambia cuándo se enciende. Falta en los
   * firmwares sin la capacidad `ventilador_pwm`: la web entonces ni lo muestra ni lo envía.
   */
  ventilador_potencia_pct?: number;
  /**
   * Autoajuste de la ráfaga de niebla: cada ráfaga dura lo que hace falta para llegar al
   * objetivo de humedad sin pasarse (como mucho `atomizadores_rafaga_s`, o `humedad.rafaga_s`
   * en un firmware anterior al 0.29.0), con reposo siempre detrás. De fábrica `true`. Falta en los firmwares sin la capacidad `autoajuste_rafaga`:
   * la web entonces ni lo muestra ni lo envía.
   */
  atomizadores_autoajuste?: boolean;
  /**
   * Segundos de niebla de cada ráfaga (5 a 600, de fábrica 30); con el autoajuste, el máximo.
   * Vale igual de día y de noche. Faltan los dos en los firmwares sin la capacidad
   * `rafagas_caja` (anteriores al 0.29.0), que llevan la ráfaga en las consignas
   * (`humedad.rafaga_s` y `humedad.reposo_s`).
   */
  atomizadores_rafaga_s?: number;
  /**
   * Segundos que esperan apagados los atomizadores tras cada ráfaga (0 a 600, de fábrica 90);
   * 0 es niebla seguida (con el autoajuste, 60 s). Tiene que ser menor que
   * `tiempos_maximos.pausa_s` de las consignas de día y de las de noche.
   */
  atomizadores_reposo_s?: number;
  /**
   * Corrección de calibración del SHT45: lo que se suma a su humedad (de −10 a 10 %) y a su
   * temperatura (de −3 a 3 °C) antes de publicarlas y de regular con ellas, con un decimal
   * como mucho. De fábrica 0. Faltan en los firmwares sin la capacidad `correccion_sht45`:
   * la web entonces ni las muestra ni las envía.
   */
  correccion_humedad_pct?: number;
  correccion_temperatura_c?: number;
  /**
   * Corrección de calibración de la sonda del sustrato: lo que se suma a cada lectura de la
   * DS18B20 antes de publicarla, de −10 a 10 °C con un decimal como mucho. De fábrica 0. Como
   * la sonda, solo informa. Falta en los firmwares sin la capacidad `correccion_sustrato`: la
   * web entonces ni la muestra ni la envía.
   */
  correccion_sustrato_c?: number;
  /**
   * Corrección de calibración del segundo sensor de clima: lo que se suma a su humedad (de −10 a
   * 10 %) y a su temperatura (de −3 a 3 °C) antes de publicarlas, con un decimal como mucho. De
   * fábrica 0. Como ese sensor, solo informan. Faltan en los firmwares sin la capacidad
   * `clima_2`: la web entonces ni las muestra ni las envía.
   */
  correccion_humedad_2_pct?: number;
  correccion_temperatura_2_c?: number;
  /**
   * Dónde está la sonda de temperatura: en el sustrato o en el depósito, donde compensa además el
   * pH y la conductividad. De fábrica `sustrato`. Falta en los firmwares sin la capacidad `ph_ec`:
   * la web entonces ni lo muestra ni lo envía.
   */
  sonda_sustrato_en?: LugarSonda;
  /**
   * Salidas que se activan con el pin a nivel bajo (módulos de relé que cierran con la
   * entrada a masa; la carga va al borne NO). De fábrica, ninguna. Es lo guardado en la
   * placa: cambiarlo pide la contraseña de actualización y reinicia la estación. Falta en
   * los firmwares sin la capacidad `polaridad`, que la fijan al compilar.
   */
  salidas_activas_bajo?: IdActuador[];
}

/** Cuerpo de `PUT /api/ajustes`: todos o solo algunos campos. */
export type AjustesParciales = Partial<Ajustes>;

/** Respuesta de `POST /api/calibracion/co2` (capacidad `calibracion_co2`). */
export interface CalibracionCo2 {
  /** La concentración real que se le dijo al sensor. */
  referencia_ppm: number;
  /** Lo que se ha movido la medida: negativa si el sensor medía de más. */
  correccion_ppm: number;
}

export interface DetalleError {
  campo: string;
  motivo: string;
}

export interface CuerpoError {
  error: { codigo: string; mensaje: string; detalles: DetalleError[] };
}
