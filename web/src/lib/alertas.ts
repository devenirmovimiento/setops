// Motor de alertas: lo que lleva un rato mal y merece un aviso fuera de la web. El
// recolector le pasa en cada vuelta el estado de cada estación; el motor decide qué
// reglas se cumplen desde hace más que su espera (para no avisar por un parpadeo), guarda
// cada alerta en la tabla `alertas` (activa o resuelta) y la notifica por los canales
// configurados (src/lib/canales-alerta.ts) al activarse, al resolverse y, mientras siga
// activa, como mucho una vez cada 6 h. Sin canales, las alertas se ven igual en la web. Las
// iguales de varias cajas salen en un solo mensaje y cada canal tiene un tope por hora
// (src/lib/avisos-agrupados.ts).
//
// Reglas: estación desconectada, fallo de sensor, humedad, temperatura o CO₂ fuera de
// consigna (el tiempo en pausa de mantenimiento no cuenta), actuador que llega a su
// tiempo máximo varias veces en una hora (lo cuenta en el registro de eventos,
// src/lib/eventos.ts), reinicio por perro guardián o caída de tensión y reinicios
// repetidos (más de unos cuantos eventos `reinicio` en 24 h, también del registro). Esperas y
// umbrales: variables SETOPS_ALERTA_* (web/README.md).
//
// Anomalías (todas de gravedad «aviso»): lo que no es un fallo declarado pero huele a
// avería. Tres salen del estado en vivo, con su espera como las de consigna: los dos
// sensores discrepan en temperatura, la WiFi llega débil y, si la caja lleva sonda en el
// sustrato, este pasa de su temperatura máxima (`sustrato_caliente`). Otras tres salen de
// las lecturas por minuto guardadas (tabla `lecturas`) y por eso se evalúan como mucho una vez por minuto
// y estación, no en cada vuelta: sensor congelado, CO₂ que no baja con el ventilador
// puesto y atomizadores que trabajan mucho más que los días anteriores. Su ventana está
// en los datos, así que sobreviven a un reinicio de la web. Sin lecturas suficientes no
// hay veredicto: ni saltan ni se resuelven.
//
// Sensores de clima en desacuerdo (`clima_en_desacuerdo`, grave, clave `humedad` o `temperatura`):
// lo mismo que `clima_discrepa` (aviso) en una caja que además frena con ellos la niebla o el calor
// (capacidad `desacuerdo_clima`, firmware 0.50.0). Dice las dos lecturas, qué se está frenando y
// qué hacer; salta con la ventana de la web o en cuanto la placa lo da por sostenido, no se puede
// callar en una caja, y en esas cajas sustituye al aviso.
//
// Las que dependen de un actuador van por su función, no por su id: el tiempo máximo una y
// otra vez vale para cualquier salida (con el texto de lo que hace), y el sensor congelado,
// el CO₂ que no baja y los atomizadores forzados cuentan también las salidas añadidas de
// humedad, extracción y calor (`actividad_salidas`). Sin salidas añadidas, las consultas son
// las de siempre.
//
// Mantenimiento (gravedad «aviso», clave el tipo): toca rellenar el depósito o vaciarlo y
// limpiarlo, cambiar el filtro o los discos, calibrar el CO₂ o limpiar la caja (src/lib/mantenimiento.ts). Sale
// del uso guardado y de la fecha, no del estado en vivo: se evalúa aunque la estación no
// responda, como mucho una vez por minuto, y se resuelve al apuntar el mantenimiento.
//
// Bomba de rellenado bloqueada (`bomba_bloqueada`, grave, sin espera): la bomba agotó su tiempo
// sin que el flotador dijera agua, pasó de su límite diario o se reinició llenando; no vuelve
// a llenar hasta que una persona la rearme. Sin hora (`sin_hora`, aviso): la estación lleva un
// rato sin hora de pared con alguna luz montada, así que la luz está apagada; la web se la pone
// en cada sondeo, así que si dura es que el `PUT /api/hora` falla. Luz cortada por temperatura
// (`luz_cortada`, aviso, clave el id de la luz): la caja ha pasado de `luz.corte_c` dentro del
// horario de la luz. Vuelve sola al enfriarse; el cultivo se queda sin luz mientras. Las tres
// salen de `fallos` y no se repiten como «fallo de sensor».
//
// Riego bloqueado (`riego_bloqueado`, grave, sin espera): dos riegos seguidos sin que suba la
// humedad del suelo, o la placa no entiende lo que tenía guardado; no riega hasta que alguien quite
// el bloqueo. Tope diario del riego (`riego_tope`, aviso, sin espera): hoy no cabe otra dosis; se
// resuelve sola al cambiar de día. Las dos salen de `fallos`, con el sensor `riego`.
//
// CO₂ para plantas (en una caja con válvula de CO₂; salen de `fallos`, con el id de la válvula):
// bloqueada (`co2_bloqueado`, grave) y en su tope diario (`co2_tope`, aviso), como las del riego. Y
// `co2_peligroso` (grave, sin espera): la caja ha pasado de 2000 ppm y el gas puede estar llenando la
// habitación. Es la única que no se puede apagar con una variable, ni callar, ni posponer, y salta
// también en pausa de mantenimiento y fuera de servicio.
//
// Luz medida (avisos; solo en las cajas con sensor de luz, src/lib/luz-medida.ts): con una luz
// encendida según la placa no se mide luz (`luz_no_medida`: foco fundido, cable, relé), o con
// todas apagadas se mide (`luz_inesperada`: relé pegado, luz de fuera). Cada una solo da
// veredicto en su mitad del horario, así que la de un foco fundido sigue activa por la noche
// hasta que se vuelva a medir luz, en vez de resolverse y saltar otra vez cada día.
//
// Suelo seco (`suelo_seco`, aviso, clave la sonda): la humedad del suelo de una sonda calibrada
// baja de `sueloPct`; toca regar a mano. Se resuelve al pasarlo en `REARME_SUELO_PCT` puntos. Con
// la sonda en fallo no hay veredicto: eso es un fallo de sensor, y lo que hubiera activo sigue.
//
// El agua (`agua_fuera` y `agua_sin_calibrar`, avisos, clave la sonda: `ph` o `ec`): el pH o la
// conductividad fuera de la franja del perfil de la fase (src/lib/franja-caja.ts), y una sonda que
// la placa dice que no tiene ningún punto calibrado. Se corrige a mano: no hay dosificación. Sin
// franja, fuera de servicio o sin esa sonda no avisa. Una sin calibrar no dice si está fuera: lo que
// mide no vale. `agua_fuera` se resuelve al volver a entrar con el margen de su magnitud.
//
// Agua fuera del límite crítico de la especie (`agua_critica`, aviso, clave `<ph|ec>:<especie>:<fase>`):
// el pH o la conductividad pasan de lo que daña a un cultivo de la caja en su fase
// (`criticosDeAguaDeCaja`, src/lib/limites-caja.ts) durante los minutos que esa fase aguanta, o 60 min
// (`aguaCriticaMs`) si no lo dice. Es la misma regla del límite crítico (la espera que no se pierde sin
// veredicto ni al reiniciar la web, el margen para volver), pero con otro nombre y de gravedad «aviso»,
// a propósito: la sonda mide el agua del depósito y no la que hay en la maceta, el agua cambia despacio
// y se corrige a mano, y una sonda de pH deriva; una grave no se puede callar y se recuerda cada 6 h.
// Así se puede callar en una caja o apagar sin tocar la del clima. Solo con la sonda montada, sin fallo
// y calibrada: en fallo o sin saber aún sus puntos no hay veredicto, y sin calibrar no avisa (lo dice
// `agua_sin_calibrar`). No depende de la franja del perfil ni de qué cultivo manda.
//
// Límite crítico de la especie (`limite_critico`, grave, clave `<magnitud>:<especie>:<fase>`): la
// temperatura, la humedad, el VPD o el CO₂ pasan de lo que daña a un cultivo de la caja, mande o no,
// en la fase en la que está (src/lib/limites-caja.ts) durante los minutos que esa fase aguanta, o 15 min
// (`criticoMs`) si no se sabe. No mira la consigna ni si la caja regula. Se resuelve al volver dentro
// con el margen de la magnitud. Sin veredicto (pausa, sin conexión, sensor caído, o ya dentro pero
// sin ese margen) lo que esperaba se queda como estaba: ese tiempo ni cuenta ni borra el anterior,
// que con aguantes de horas sería no avisar nunca. Al arrancar la web, la espera se recupera de las
// lecturas guardadas. Mientras está activa, la de consigna de esa magnitud no manda ningún mensaje:
// ni nace, ni se recuerda, ni dice que se ha resuelto.
//
// Cerca del límite crítico (`limite_cerca`, aviso, con la misma clave): la temperatura o la humedad
// aún están dentro, pero al ritmo de la última hora llegan en menos de `anticipadoMs` (90 min). La
// estimación, que aguanta el vaivén de los actuadores, está en src/lib/aviso-anticipado.ts. Sale de
// `lecturas`, como mucho una vez por minuto y sin más espera. Una vez dada, se queda mientras
// se siga acercando; si acaba en la crítica, esta la sustituye y la anticipada se resuelve
// sin mandar nada.
//
// Luz diaria fuera de lo que pide la fase (`dli_fuera`, aviso, clave `<especie>:<fase>`): los últimos
// `dliDias` días cerrados (3) recibieron una DLI estimada (src/lib/dli.ts) por debajo o por encima del
// rango. La cuenta está en los días, así que no lleva espera y se mira también sin conexión. Hoy no
// cuenta, ni un día con huecos salvo que ya pase del máximo. Se resuelve con un día entero dentro del
// rango; si del último no se sabe, se queda como estaba.
//
// Vista y pospuesta (src/lib/centro-alertas.ts): lo que la persona hace con una alerta activa
// en el centro de alertas. No cambian `estado`, que solo dice si la condición se cumple: una
// pospuesta cuya condición desaparece se resuelve como cualquier otra, y al vencer el plazo
// vuelve sola porque «pospuesta» es solo `pospuesta_hasta` en el futuro. Posponer saca la
// alerta de la insignia y de «Qué toca ahora» (`alertasPendientes`); en los canales solo calla
// el recordatorio de cada 6 h de las que llevan `silenciada` (las de gravedad «aviso» siempre;
// una grave, solo si se pidió al posponerla). El aviso de que se ha resuelto sale siempre.
//
// Calladas en una caja (src/lib/alertas-calladas.ts): «No avisar más de esto en caja1» deja de
// evaluar una regla de gravedad «aviso» solo en esa estación. Sus condiciones se quitan antes
// de activar nada y la regla se da por evaluada, así que lo activo se resuelve solo; al volver
// a avisar, su espera empieza de cero. Las graves no se callan.
//
// Con la caja fuera de servicio (`fuera_de_servicio` en /api/estado) no hay alertas de
// clima (humedad, temperatura, CO₂, límite crítico) ni de actuadores (tiempo máximo, sin efecto): no
// regula a propósito, y las que estuvieran activas se dan por resueltas para que no se
// repitan cada 6 h durante semanas. Las de conexión, fallo de sensor y reinicio siguen:
// la placa sigue encendida y midiendo, y un sensor caído o una placa que se reinicia sola
// conviene saberlo antes de volver a usar la caja.

import { IDS_SONDAS_AGUA, esSondaAgua, nombreSondaAgua } from "./api-estacion/agua";
import { IDS_SONDAS_SUELO, esSondaSuelo } from "./api-estacion/suelo";
import type { DatabaseSync } from "node:sqlite";
import {
  CODIGO_CO2_PELIGROSO,
  CODIGO_SIN_AGUA,
  CODIGO_SIN_EFECTO,
  CODIGO_SIN_FLOTADOR,
  ORIGEN_BH1750,
  ORIGEN_CLIMA_2,
  type LecturaClima2,
  aguaMedida,
  humedadSueloMedida,
  ORIGEN_HORA,
  ORIGEN_HUMEDAD_MAXIMA,
  CODIGO_SIN_SENSOR,
  CODIGO_SIN_SONDA,
  MOTIVO_LECTURA_DUDOSA,
  MOTIVO_SENSORES_EN_DESACUERDO,
  MOTIVO_TOPE_DIARIO,
  ORIGEN_BANDEJA,
  ORIGEN_RELLENADO,
  ORIGEN_RIEGO,
  ORIGEN_SUSTRATO,
  type EstadoEstacion,
  esFalloDeBus,
  esFalloDeCorteDeLuz,
  esFalloDeMaximo,
  fueraDeServicio,
  enMinuscula,
  nombreOrigenFallo,
  nombreSalida,
  temperaturaSustrato,
  type FuncionSalida,
} from "./api-estacion/tipos";
import { salidasInstaladas } from "./api-estacion/salidas";
import { minimoCo2, regula } from "./api-estacion/consignas";
import { funcionDe } from "./api-estacion/composicion";
import { reglasCalladas } from "./alertas-calladas";
import { sqlFraccionAnadidas, tieneSalidasAnadidas } from "./historico";
import {
  canalesDesdeEntorno,
  describirErrorCanal,
  type Canal,
  type Notificacion,
} from "./canales-alerta";
import {
  apuntarEnvio,
  componerGrupo,
  componerTope,
  enviosDeLaHora,
  gruposQueTocan,
  type FilaPendiente,
  type GrupoAvisos,
  type TipoAviso,
} from "./avisos-agrupados";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import type { Estacion } from "./estaciones";
import { DIAS_FUERA_AVISO, TEXTO_ORIGEN, UNIDAD_DLI, textoDli, textoRangoDli } from "./dli";
import { luzPedidaConDias } from "./dli-datos";
import { textoFranja } from "./franja-agua";
import { franjaDeCaja } from "./franja-caja";
import { catalogoEspecies } from "./especies-propias";
import type { Especie } from "./especies";
import { anticipar, esAnticipada, hastaDondeDeja, lecturasParaTendencia, tendenciaDe } from "./aviso-anticipado";
import { criticosDeAguaDeCaja, criticosDeCaja, frenteAlCritico, fueraDesdeSegunLecturas, lecturasValenDesde, medidasConLimite, type CriticoDeCaja } from "./limites-caja";
import { textoAguante, type MagnitudAgua } from "./limites-especie";
import { LUX_CON_LUZ, luzFrenteASalidas } from "./luz-medida";
import {
  estadoMantenimiento,
  esTipoMantenimiento,
  textosVencido,
  ultimoIdMantenimiento,
  umbralesMantenimiento,
  type TipoMantenimiento,
  type UmbralesMantenimiento,
} from "./mantenimiento";
import { CLAVES_REGULADAS, REGISTRO_MAGNITUDES, esClaveRegulada, limitesConsigna, medidasDe, sufijoUnidad, type ClaveRegulada } from "./magnitudes";
import { piezasDeLaCaja, type PiezasCaja } from "./piezas-caja";
import { fotoVista } from "./composicion";
import { HUMEDAD_ALTA_PCT, contrastar, umbralHumedadDe, umbralesContraste, type ParContraste } from "./contraste-clima";
import { MODELO_CLIMA_DE_FABRICA, esModeloClima } from "./api-estacion/modelos-sensor";
import { piezasDeEstacion } from "./piezas-estacion";
import type { Conexion, EstadoVivo } from "./recolector";
import { anotarSucesoWeb } from "./sucesos-web";
import { revisarAntesDeRearmar, textoCausaBloqueo } from "./api-estacion/rellenado";
import { revisarAntesDeDesbloquear, textoCausaRiego } from "./api-estacion/riego";
import { zonaHoraria } from "./zona-horaria";
import { CO2_PELIGRO_PPM, revisarAntesDeDesbloquearCo2, textoCausaCo2 } from "./api-estacion/co2";

export type ReglaAlerta =
  | "desconectada"
  | "fallo_sensor"
  /** Fuera de consigna: una por magnitud que la tiene (src/lib/magnitudes.ts). */
  | ClaveRegulada
  | "limite_critico"
  | "limite_cerca"
  | "tiempo_maximo"
  | "reinicio"
  | "reinicios_repetidos"
  | "sensor_congelado"
  | "sensores_discrepan"
  /** El sensor de clima principal y el segundo, los dos en la caja, no coinciden (clave `humedad` o `temperatura`). */
  | "clima_discrepa"
  /** Lo mismo en una caja que además frena la niebla o el calor con ellos (capacidad `desacuerdo_clima`): grave. */
  | "clima_en_desacuerdo"
  | "co2_no_baja"
  | "wifi_debil"
  | "sustrato_caliente"
  | "atomizadores_forzados"
  | "bomba_bloqueada"
  | "riego_bloqueado"
  | "riego_tope"
  | "co2_bloqueado"
  | "co2_tope"
  | "co2_peligroso"
  | "sin_hora"
  | "luz_cortada"
  | "luz_no_medida"
  | "luz_inesperada"
  | "dli_fuera"
  | "suelo_seco"
  | "agua_fuera"
  | "agua_sin_calibrar"
  /** El pH o la conductividad, fuera del límite crítico de la especie de un cultivo de la caja. */
  | "agua_critica"
  | "mantenimiento";

export type GravedadAlerta = "aviso" | "grave";

export interface Alerta {
  id: number;
  estacion_id: number;
  regla: ReglaAlerta | (string & {});
  /** Qué sensor o actuador, en las reglas que tienen varios; vacía en las demás. */
  clave: string;
  estado: "activa" | "resuelta";
  gravedad: GravedadAlerta;
  titulo: string;
  mensaje: string;
  /** Segundos Unix desde los que se cumple la condición. */
  desde: number;
  /** Segundos Unix en que pasó la espera y se dio la alerta. */
  activada_en: number;
  resuelta_en: number | null;
  /** Segundos Unix del último aviso entregado (o dado por hecho si no hay canales). */
  notificada_en: number | null;
  aviso_pendiente: "activada" | "recordatorio" | "resuelta" | null;
  aviso_desde: number | null;
  canales_hechos: string | null;
  /** Segundos Unix en que se marcó como vista en el centro de alertas; `null` si no. */
  vista_en: number | null;
  /** Pospuesta hasta ese instante (segundos Unix); pasado, vuelve sola. `null` si no se ha pospuesto. */
  pospuesta_hasta: number | null;
  pospuesta_en: number | null;
  /** 1: mientras esté pospuesta, tampoco se repite por los canales de aviso. */
  silenciada: number;
}

// ------------------------------------------------------------ configuración

export interface ConfiguracionAlertas {
  /** Esperas en ms. `null` = regla apagada. */
  desconexionMs: number | null;
  sensorMs: number | null;
  consignaMs: number | null;
  /**
   * Espera del límite crítico de una fase que no dice cuánto aguanta; sin ella, `CRITICO_POR_DEFECTO_MS`.
   * `null` = regla apagada, también en las fases que lo dicen.
   */
  criticoMs?: number | null;
  /** Se avisa si, al ritmo que va, falta menos que esto para el límite crítico. `null` = regla apagada. */
  anticipadoMs: number | null;
  /** Veces que un actuador llega a `tiempo_maximo` dentro de la ventana. `null` = regla apagada. */
  tiempoMaximoVeces: number | null;
  tiempoMaximoVentanaMs: number;
  /** Cuánto dura activa la alerta de reinicio si la estación no vuelve a reiniciarse. `null` = regla apagada. */
  reinicioMs: number | null;
  /** Arranques en `VENTANA_REINICIOS_MS` por encima de los que se avisa. `null` = regla apagada. */
  reiniciosVeces: number | null;
  /** Cada cuánto se repite el aviso de una alerta que sigue activa. `null` = no se repite. */
  repetirMs: number | null;
  /** Cuánto se espera a juntar las alertas iguales de otras cajas. `null` = un mensaje por alerta. */
  agruparMs: number | null;
  /** Mensajes de alertas por canal en una hora. `null` = sin tope. */
  topeHora: number | null;
  /** Ventana en la que humedad o temperatura repiten el mismo valor. `null` = regla apagada. */
  congeladoMs: number | null;
  /** Espera de la discrepancia de temperatura entre el SHT45 y el SCD40. `null` = regla apagada. */
  discrepanciaMs: number | null;
  /** Ventana en la que el sensor de clima principal y el segundo se llevan más de lo que admiten. `null` = regla apagada. */
  contrasteMs: number | null;
  /** Ventana en la que el ventilador no consigue bajar el CO₂. `null` = regla apagada. */
  co2NoBajaMs: number | null;
  /** Espera de la WiFi débil. `null` = regla apagada. */
  wifiMs: number | null;
  /** Cuántas veces la mediana de los días anteriores han de trabajar los atomizadores. `null` = regla apagada. */
  atomizadoresVeces: number | null;
  /** Espera del sustrato caliente. `null` = regla apagada. */
  sustratoMs: number | null;
  /** Temperatura del sustrato (°C) por encima de la que se avisa. */
  sustratoC: number;
  /** Espera de la bomba de rellenado bloqueada. `null` = regla apagada. */
  bombaMs: number | null;
  /** Espera del riego bloqueado y de su tope diario. `null` = las dos reglas apagadas. */
  riegoMs: number | null;
  /** Espera de la válvula de CO₂ bloqueada y de su tope diario. `null` = las dos reglas apagadas (`co2_peligroso` no se apaga). */
  co2ValvulaMs: number | null;
  /** Espera de la estación sin hora con luces montadas. `null` = regla apagada. */
  sinHoraMs: number | null;
  /** Espera de la luz apagada por temperatura alta. `null` = regla apagada. */
  luzCortadaMs: number | null;
  /** Espera de la luz encendida que no se mide y de la que se mide con todo apagado. `null` = las dos reglas apagadas. */
  luzMedidaMs: number | null;
  /** Lux a partir de los que se cuenta que hay luz (también en las horas de luz del día). */
  luzLux: number;
  /** Días seguidos con la luz diaria (DLI) fuera de lo que pide la fase para avisar. `null` = regla apagada. */
  dliDias: number | null;
  /** Espera del suelo seco. `null` = regla apagada. */
  sueloMs: number | null;
  /** Humedad del suelo (%) por debajo de la que se avisa de que toca regar. */
  sueloPct: number;
  /** Espera del pH o la EC fuera de la franja del perfil. `null` = regla apagada. */
  aguaMs: number | null;
  /** Espera de la sonda de pH o de EC sin calibrar. `null` = regla apagada. */
  aguaSinCalibrarMs: number | null;
  /**
   * Espera del pH o la EC fuera del límite crítico de una fase que no dice cuánto aguanta; sin ella,
   * `AGUA_CRITICA_POR_DEFECTO_MS`. `null` = regla apagada, también en las fases que lo dicen.
   */
  aguaCriticaMs?: number | null;
}

export const ALERTAS_POR_DEFECTO: ConfiguracionAlertas = {
  desconexionMs: 5 * 60_000,
  sensorMs: 5 * 60_000,
  consignaMs: 30 * 60_000,
  anticipadoMs: 90 * 60_000,
  tiempoMaximoVeces: 3,
  tiempoMaximoVentanaMs: 60 * 60_000,
  reinicioMs: 30 * 60_000,
  reiniciosVeces: 3,
  repetirMs: 6 * 3_600_000,
  // El sondeo va cada 10 s: en 75 s caben las cajas que caen juntas aunque no se note a la vez.
  agruparMs: 75_000,
  topeHora: 20,
  congeladoMs: 45 * 60_000,
  discrepanciaMs: 30 * 60_000,
  contrasteMs: 30 * 60_000,
  co2NoBajaMs: 30 * 60_000,
  wifiMs: 30 * 60_000,
  atomizadoresVeces: 2,
  sustratoMs: 30 * 60_000,
  sustratoC: 30,
  // La bomba bloqueada no se arregla sola: se avisa en cuanto se ve.
  bombaMs: 0,
  // Ni el riego bloqueado; y del tope conviene enterarse el mismo día.
  riegoMs: 0,
  co2ValvulaMs: 0,
  // La web pone la hora en el sondeo siguiente al reinicio: si en 15 min no lo ha conseguido, algo falla.
  sinHoraMs: 15 * 60_000,
  // Un corte corto lo arregla la propia caja al ventilar: se avisa del que dura.
  luzCortadaMs: 10 * 60_000,
  luzMedidaMs: 15 * 60_000,
  luzLux: LUX_CON_LUZ,
  dliDias: DIAS_FUERA_AVISO,
  sueloMs: 30 * 60_000,
  sueloPct: 30,
  aguaMs: 30 * 60_000,
  // Da tiempo a montarla y calibrarla sin que avise.
  aguaSinCalibrarMs: 60 * 60_000,
};

/** Más que la del clima: el agua cambia despacio, y rellenar el depósito o mover la sonda la descoloca un rato. */
export const AGUA_CRITICA_POR_DEFECTO_MS = 60 * 60_000;

/** Menos que la espera de consigna: no es «un poco fuera», es que la especie se está dañando. */
export const CRITICO_POR_DEFECTO_MS = 15 * 60_000;

/** Puntos que tiene que pasar la humedad del suelo de su umbral para dar la alerta por resuelta. */
const REARME_SUELO_PCT = 3;

/** Ventana de la regla `reinicios_repetidos`. */
export const VENTANA_REINICIOS_MS = 24 * 3_600_000;
/** Las reglas que leen `lecturas` se evalúan como mucho cada tanto por estación. */
export const PERIODO_ANOMALIAS_MS = 60_000;
/** Ventana mínima (min) de las reglas que cuentan lecturas por minuto: con menos, cualquier dato suelto las dispara. */
const VENTANA_MINIMA_MIN = 5;
/** Parte de los minutos de una ventana que ha de tener lectura para dar un veredicto. */
const COBERTURA_MINIMA = 0.9;
/** Los dos sensores discrepan si sus temperaturas se llevan más que esto. */
export const DISCREPANCIA_MAXIMA_C = 3;
/** El ventilador «lleva encendido» si lo ha estado más que esta parte de la ventana. */
export const VENTILADOR_ENCENDIDO_MINIMO = 0.8;
/** Lo que tiene que bajar el CO₂ en la ventana con el ventilador puesto. */
export const BAJADA_CO2_MINIMA_PPM = 50;
/** Por debajo de esto el CO₂ ya está cerca del aire de fuera y no puede bajar más: no cuenta. */
export const CO2_CERCA_DEL_AMBIENTE_PPM = 600;
/** La WiFi es débil por debajo de esto. */
export const WIFI_DEBIL_DBM = -80;
/** Ventana de los atomizadores y días anteriores con los que se compara. */
export const VENTANA_ATOMIZADORES_MS = 3 * 3_600_000;
export const DIAS_ATOMIZADORES = 7;
/** Días anteriores comparables (misma consigna, con lecturas) que hacen falta para tener mediana. */
export const DIAS_ATOMIZADORES_MINIMOS = 3;
/** Minutos de atomizador encendido en la ventana por debajo de los que no se avisa (mediana casi nula). */
export const ATOMIZADORES_MINIMO_MIN = 10;

type Entorno = Record<string, string | undefined>;

/**
 * Lee un número de una variable. Vacía = valor por defecto; `no` apaga la regla si se
 * puede apagar. Un valor que no vale deja el de por defecto y un aviso (sin el valor).
 */
function numeroDe(
  env: Entorno,
  nombre: string,
  defecto: number,
  avisos: string[],
  opciones: { apagable?: boolean; entero?: boolean; minimo?: number } = {},
): number | null {
  const texto = env[nombre]?.trim();
  if (!texto) return defecto;
  if (opciones.apagable && /^(no|off|false)$/i.test(texto)) return null;
  const valor = Number(texto.replace(",", "."));
  const minimo = opciones.minimo ?? 0;
  if (!Number.isFinite(valor) || valor < minimo || (opciones.entero && !Number.isInteger(valor))) {
    avisos.push(`${nombre} no es un valor válido: se usa el de por defecto (${defecto}).`);
    return defecto;
  }
  return valor;
}

/** Esperas y umbrales desde las variables `SETOPS_ALERTA_*`, y los avisos de las que no valen. */
export function configuracionAlertas(env: Entorno = process.env): { config: ConfiguracionAlertas; avisos: string[] } {
  const avisos: string[] = [];
  const d = ALERTAS_POR_DEFECTO;
  const ms = (valor: number | null, unidad: number) => (valor === null ? null : valor * unidad);
  const min = (nombre: string, defecto: number | null, apagable = true) =>
    ms(numeroDe(env, nombre, defecto! / 60_000, avisos, { apagable }), 60_000);
  const config: ConfiguracionAlertas = {
    desconexionMs: min("SETOPS_ALERTA_DESCONEXION_MIN", d.desconexionMs),
    sensorMs: min("SETOPS_ALERTA_SENSOR_MIN", d.sensorMs),
    consignaMs: min("SETOPS_ALERTA_CONSIGNA_MIN", d.consignaMs),
    ...(env.SETOPS_ALERTA_CRITICO_MIN?.trim() ? { criticoMs: min("SETOPS_ALERTA_CRITICO_MIN", CRITICO_POR_DEFECTO_MS) } : {}),
    anticipadoMs: ms(
      numeroDe(env, "SETOPS_ALERTA_ANTICIPADO_MIN", d.anticipadoMs! / 60_000, avisos, { apagable: true, minimo: VENTANA_MINIMA_MIN }),
      60_000,
    ),
    tiempoMaximoVeces: numeroDe(env, "SETOPS_ALERTA_TIEMPO_MAXIMO_VECES", d.tiempoMaximoVeces!, avisos, {
      apagable: true,
      entero: true,
      minimo: 1,
    }),
    tiempoMaximoVentanaMs: ms(
      numeroDe(env, "SETOPS_ALERTA_TIEMPO_MAXIMO_VENTANA_MIN", d.tiempoMaximoVentanaMs / 60_000, avisos, { minimo: 1 }),
      60_000,
    )!,
    reinicioMs: min("SETOPS_ALERTA_REINICIO_MIN", d.reinicioMs),
    reiniciosVeces: numeroDe(env, "SETOPS_ALERTA_REINICIOS_VECES", d.reiniciosVeces!, avisos, {
      apagable: true,
      entero: true,
      minimo: 1,
    }),
    repetirMs: ms(
      numeroDe(env, "SETOPS_ALERTA_REPETIR_H", d.repetirMs! / 3_600_000, avisos, { apagable: true, minimo: 0.1 }),
      3_600_000,
    ),
    agruparMs: ms(numeroDe(env, "SETOPS_ALERTA_AGRUPAR_S", d.agruparMs! / 1000, avisos, { apagable: true }), 1000),
    topeHora: numeroDe(env, "SETOPS_ALERTA_TOPE_HORA", d.topeHora!, avisos, { apagable: true, entero: true, minimo: 1 }),
    congeladoMs: ms(
      numeroDe(env, "SETOPS_ALERTA_CONGELADO_MIN", d.congeladoMs! / 60_000, avisos, { apagable: true, minimo: VENTANA_MINIMA_MIN }),
      60_000,
    ),
    discrepanciaMs: min("SETOPS_ALERTA_DISCREPANCIA_MIN", d.discrepanciaMs),
    contrasteMs: ms(
      numeroDe(env, "SETOPS_ALERTA_CONTRASTE_MIN", d.contrasteMs! / 60_000, avisos, { apagable: true, minimo: VENTANA_MINIMA_MIN }),
      60_000,
    ),
    co2NoBajaMs: ms(
      numeroDe(env, "SETOPS_ALERTA_CO2_NO_BAJA_MIN", d.co2NoBajaMs! / 60_000, avisos, { apagable: true, minimo: VENTANA_MINIMA_MIN }),
      60_000,
    ),
    wifiMs: min("SETOPS_ALERTA_WIFI_MIN", d.wifiMs),
    // Con 1 o menos saltaría en un día cualquiera: tiene que ser más que la mediana.
    atomizadoresVeces: numeroDe(env, "SETOPS_ALERTA_ATOMIZADORES_VECES", d.atomizadoresVeces!, avisos, {
      apagable: true,
      minimo: 1.1,
    }),
    sustratoMs: min("SETOPS_ALERTA_SUSTRATO_MIN", d.sustratoMs),
    // Sin mínimo en cero: en una sala fría el umbral puede ser cualquier temperatura razonable.
    sustratoC: numeroDe(env, "SETOPS_ALERTA_SUSTRATO_C", d.sustratoC, avisos, { minimo: 1 })!,
    bombaMs: min("SETOPS_ALERTA_BOMBA_MIN", d.bombaMs),
    riegoMs: min("SETOPS_ALERTA_RIEGO_MIN", d.riegoMs),
    co2ValvulaMs: min("SETOPS_ALERTA_CO2_VALVULA_MIN", d.co2ValvulaMs),
    sinHoraMs: min("SETOPS_ALERTA_SIN_HORA_MIN", d.sinHoraMs),
    luzCortadaMs: min("SETOPS_ALERTA_LUZ_CORTADA_MIN", d.luzCortadaMs),
    luzMedidaMs: min("SETOPS_ALERTA_LUZ_MEDIDA_MIN", d.luzMedidaMs),
    luzLux: numeroDe(env, "SETOPS_ALERTA_LUZ_LUX", d.luzLux, avisos, { minimo: 1 })!,
    dliDias: numeroDe(env, "SETOPS_ALERTA_DLI_DIAS", d.dliDias!, avisos, { apagable: true, entero: true, minimo: 1 }),
    sueloMs: min("SETOPS_ALERTA_SUELO_MIN", d.sueloMs),
    sueloPct: numeroDe(env, "SETOPS_ALERTA_SUELO_PCT", d.sueloPct, avisos, { minimo: 1 })!,
    aguaMs: min("SETOPS_ALERTA_AGUA_MIN", d.aguaMs),
    aguaSinCalibrarMs: min("SETOPS_ALERTA_AGUA_SIN_CALIBRAR_MIN", d.aguaSinCalibrarMs),
    ...(env.SETOPS_ALERTA_AGUA_CRITICA_MIN?.trim() ? { aguaCriticaMs: min("SETOPS_ALERTA_AGUA_CRITICA_MIN", AGUA_CRITICA_POR_DEFECTO_MS) } : {}),
  };
  return { config, avisos };
}

// ------------------------------------------------------------ textos

function duracion(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 172_800) {
    const m = Math.floor((s % 3600) / 60);
    return m === 0 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 3600)} h ${m} min`;
  }
  return `${Math.floor(s / 86_400)} d`;
}

/** «desde hace 12 min», para la web y los recordatorios. */
export function haceCuanto(desde_s: number, ahora_ms: number): string {
  return duracion(ahora_ms - desde_s * 1000);
}

function n(valor: number, decimales: number): string {
  return valor.toLocaleString("es-ES", { maximumFractionDigits: decimales });
}

const REINICIOS_QUE_ALERTAN: Record<string, string> = {
  perro_guardian: "perro guardián (el firmware se colgó)",
  caida_tension: "caída de tensión (revisa la fuente y el cableado)",
};

// ------------------------------------------------------------ reglas

/** Una regla que se cumple ahora mismo en una estación. */
interface Condicion {
  regla: ReglaAlerta;
  clave: string;
  gravedad: GravedadAlerta;
  titulo: string;
  mensaje: string;
  /** ms Unix desde los que se cumple, si se sabe; si no, desde que el motor la ve. */
  desde?: number;
  /** Espera propia en ms, en vez de la de su regla. */
  esperaMs?: number;
}

export interface EntradaAlertas {
  estacion: Pick<Estacion, "id" | "nombre">;
  vivo: EstadoVivo | undefined;
  conexion: Conexion;
}

/** Fuera de `objetivo ± banda`: la frase que lo cuenta, o `null` si está dentro. */
export function fueraDeBanda(valor: number, objetivo: number, banda: number, unidad: string): string | null {
  const consigna = `consigna ${n(objetivo, 1)} ± ${n(banda, 1)} ${unidad}`;
  if (valor < objetivo - banda) return `${n(valor, 1)} ${unidad}, por debajo de ${n(objetivo - banda, 1)} ${unidad} (${consigna})`;
  if (valor > objetivo + banda) return `${n(valor, 1)} ${unidad}, por encima de ${n(objetivo + banda, 1)} ${unidad} (${consigna})`;
  return null;
}

/** «A», «A» y «B»: los nombres de los cultivos, entre comillas. */
function entreComillas(nombres: string[]): string {
  const citados = nombres.map((x) => `«${x}»`);
  return citados.length === 1 ? citados[0] : `${citados.slice(0, -1).join(", ")} y ${citados.at(-1)}`;
}

/** Lo que dice la alerta de un límite crítico pasado por `lado`: qué cultivo, cuánto se mide y cuál es el límite. */
function textosCritico({ magnitud, critico, fase, cultivos }: CriticoDeCaja, lado: "min" | "max", valor: number): Pick<Condicion, "titulo" | "mensaje"> {
  const { corto, unidad, decimales } = REGISTRO_MAGNITUDES[magnitud];
  const quien = entreComillas(cultivos.map((c) => c.nombre));
  const nombre = magnitud === "temperatura" || magnitud === "humedad" ? corto.toLowerCase() : corto;
  const aguanta = critico.aguante_min === null ? "" : `, que aguanta ${textoAguante(critico.aguante_min)}`;
  return {
    titulo: `${nombre} fuera del límite crítico de ${quien}`,
    mensaje: `${corto} ${n(valor, decimales)} ${unidad}, por ${lado === "min" ? "debajo" : "encima"} del límite crítico de ${quien}: ${n(critico[lado]!, 3)} ${unidad} en la fase «${fase}»${aguanta}`,
  };
}

/** Lo que dice el aviso del agua fuera del límite crítico: cultivo, valor y límite, y que la caja no la corrige. */
function textosAguaCritica({ magnitud, critico, fase, cultivos }: CriticoDeCaja<MagnitudAgua>, lado: "min" | "max", valor: number): Pick<Condicion, "titulo" | "mensaje"> {
  const { titulo, unidad, decimales } = REGISTRO_MAGNITUDES[magnitud];
  const u = sufijoUnidad(unidad);
  const quien = entreComillas(cultivos.map((c) => c.nombre));
  const aguanta = critico.aguante_min === null ? "" : `, que aguanta ${textoAguante(critico.aguante_min)}`;
  return {
    // «agua:» delante: donde se pinta con la primera letra en mayúscula, «PH» no sería «pH».
    titulo: `agua: ${magnitud === "ph" ? "pH" : "conductividad"} fuera del límite crítico de ${quien}`,
    mensaje: `${titulo}: ${n(valor, decimales)}${u}, por ${lado === "min" ? "debajo" : "encima"} del límite crítico de ${quien}: ${n(critico[lado]!, 3)}${u} en la fase «${fase}»${aguanta}. Es el agua del depósito, no la de la maceta, y la caja no la corrige: cámbiala o ajústala a mano`,
  };
}

/** Lo que dice el aviso anticipado: a qué ritmo va, a qué límite y cuánto falta, de 5 en 5 min hacia abajo. */
function textosCerca({ magnitud, critico, fase, cultivos }: CriticoDeCaja, lado: "min" | "max", valor: number, porHora: number, faltan_min: number): Pick<Condicion, "titulo" | "mensaje"> {
  const { corto, unidad, decimales } = REGISTRO_MAGNITUDES[magnitud];
  const quien = entreComillas(cultivos.map((c) => c.nombre));
  const ritmo = `${porHora > 0 ? "subiendo" : "bajando"} ${n(Math.abs(porHora), 1)} ${unidad} por hora`;
  const falta = faltan_min < 5 ? "menos de 5 min" : `unos ${textoAguante(Math.floor(faltan_min / 5) * 5)}`;
  return {
    titulo: `${corto.toLowerCase()} cerca del límite crítico de ${quien}`,
    mensaje: `${corto} ${n(valor, decimales)} ${unidad} y ${ritmo}; a este ritmo llega al límite crítico de ${quien} (${n(critico[lado]!, 3)} ${unidad} en la fase «${fase}») en ${falta}`,
  };
}

/** Sin entregar en este tiempo, un aviso se abandona (queda en el registro del servidor). */
export const CADUCIDAD_AVISO_MS = 24 * 3_600_000;
/** Tiempo máximo de cada petición a un canal. */
export const TIMEOUT_CANAL_MS = 5_000;
/** Tope de la espera entre reintentos a un canal que falla. */
const REINTENTO_MAXIMO_MS = 10 * 60_000;

export interface OpcionesMotor {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  /** Variables de entorno de las que salen umbrales y canales (por defecto, `process.env`). */
  env?: Entorno;
  config?: Partial<ConfiguracionAlertas>;
  /** Umbrales de mantenimiento (por defecto, de las variables `SETOPS_MANTENIMIENTO_*`). */
  mantenimiento?: UmbralesMantenimiento;
  canales?: Canal[];
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Cómo entrega un canal, visto por el proceso que envía (`MotorAlertas.estadoCanales`). Solo
 * el nombre del canal y el motivo de `describirErrorCanal`: nunca su dirección ni su token.
 */
export interface EstadoCanal {
  canal: string;
  /** ms Unix del último envío que entregó; `null` si todavía ninguno. */
  ultimoOk: number | null;
  /** Fallos seguidos desde el último envío bueno (0 si entrega bien). */
  fallos: number;
  /** ms Unix del primer fallo de la racha actual; `null` si no falla. */
  fallandoDesde: number | null;
  /** Motivo del último fallo de la racha; `null` si no falla. */
  error: string | null;
}

export interface ResultadoPrueba {
  canal: string;
  ok: boolean;
  error: string | null;
}

/** Reglas que leen `lecturas`: se evalúan juntas, como mucho cada `PERIODO_ANOMALIAS_MS`. */
const REGLAS_DE_LECTURAS = ["sensor_congelado", "co2_no_baja", "atomizadores_forzados"] as const;

/** Veredicto guardado de las reglas de `lecturas` de una estación. */
interface VeredictoLecturas {
  /** ms Unix en que se calculó. */
  en: number;
  condiciones: Condicion[];
  evaluadas: ReglaAlerta[];
}

/** Veredicto guardado del aviso anticipado de una estación. */
interface VeredictoAnticipados {
  /** ms Unix en que se calculó. */
  en: number;
  condiciones: Condicion[];
  /** `regla|clave` de lo que no se puede decir: lo que hubiera activo sigue. */
  sinVeredicto: string[];
}

/** Veredicto guardado de la regla de mantenimiento de una estación. */
interface VeredictoMantenimiento {
  /** ms Unix en que se calculó. */
  en: number;
  /** Último mantenimiento apuntado cuando se calculó: uno nuevo lo invalida. */
  ultimoId: number;
  /** Las piezas de la caja cuando se calculó (JSON): si cambian, también se recalcula. */
  lleva: string;
  condiciones: Condicion[];
}

/** Lecturas por minuto que hacen falta en una ventana para dar un veredicto. */
function lecturasNecesarias(ventanaMs: number): number {
  return Math.ceil((ventanaMs / 60_000) * COBERTURA_MINIMA);
}

/**
 * Por qué preocupa que una salida llegue una y otra vez a su tiempo máximo, según lo que hace:
 * lo que regula una variable no consigue llevarla a la consigna; la luz y la recirculación
 * no se apagan solas.
 */
export function porQueTiempoMaximo(funcion: FuncionSalida | null): string {
  switch (funcion) {
    case "luz":
      return "la luz no se apaga a su hora; revisa su horario";
    case "recirculacion":
      return "la recirculación no para; revisa su ciclo";
    case "rellenado":
      return "la bomba no llena el depósito; revisa el flotador y el agua de reserva";
    case "secado":
      return "seca sin parar y la humedad no baja de su máximo; vacía su depósito y mira que la caja cierre bien";
    case "frio":
      return "enfría sin parar y la temperatura no baja de su máximo; mira que eche fuera su calor y que la caja cierre bien";
    case "riego":
      return "el riego no para a su tiempo; revisa la bomba y lo que la conmuta";
    case "co2":
      return "la válvula no cierra a su tiempo; cierra la botella y revisa la válvula y lo que la conmuta";
    default:
      return "no consigue llegar a la consigna";
  }
}

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  const mitad = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mitad] : (v[mitad - 1] + v[mitad]) / 2;
}

export class MotorAlertas {
  readonly config: ConfiguracionAlertas;
  readonly umbralesMantenimiento: UmbralesMantenimiento;
  /** Avisos de configuración (variables que no valen). Nombran la variable, nunca su valor. */
  readonly avisos: string[];
  private readonly canales_: Canal[];
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly fetch_: typeof fetch;
  private readonly timeoutMs: number;
  /** Desde cuándo (ms) se cumple cada condición que aún no ha pasado su espera o ya es alerta. */
  private readonly pendientes = new Map<string, number>();
  /**
   * Reglas calladas en una caja (`estación|regla`, src/lib/alertas-calladas.ts): `Infinity`
   * mientras lo están y, al volver a avisar, el instante (ms) desde el que cuenta su espera,
   * también en las reglas que traen su propio «desde».
   */
  private readonly calladas = new Map<string, number>();
  /** Texto más reciente de cada alerta activa, para los recordatorios. */
  private readonly mensajes = new Map<number, string>();
  /** Fallos seguidos de cada canal y cuándo se le vuelve a intentar. */
  private readonly reintentos = new Map<string, { fallos: number; proximo: number }>();
  /** Último envío bueno de cada canal y la racha de fallos en curso (`estadoCanales`). */
  private readonly salud = new Map<string, EstadoCanal>();
  /** Última vuelta (ms) de cada estación: lo que pasa sin veredicto del límite crítico no cuenta en su espera. */
  private readonly ultimaVuelta = new Map<number, number>();
  /** Estaciones cuya espera del límite crítico ya se ha recuperado de las lecturas guardadas. */
  private readonly criticoRecuperado = new Set<number>();
  /** Lo mismo para el límite crítico del agua (`agua_critica`). */
  private readonly aguaCriticaRecuperada = new Set<number>();
  /** Último veredicto de las reglas que leen `lecturas`, por estación. */
  private readonly deLecturas = new Map<number, VeredictoLecturas>();
  /** Último veredicto del aviso anticipado, por estación. */
  private readonly deAnticipados = new Map<number, VeredictoAnticipados>();
  /** Último veredicto de la regla de mantenimiento, por estación. */
  private readonly deMantenimiento = new Map<number, VeredictoMantenimiento>();
  private enCurso: Promise<void> | null = null;

  constructor(opciones: OpcionesMotor = {}) {
    const env = opciones.env ?? process.env;
    const leida = configuracionAlertas(env);
    this.config = { ...leida.config, ...opciones.config };
    this.avisos = [...leida.avisos];
    if (opciones.mantenimiento) {
      this.umbralesMantenimiento = opciones.mantenimiento;
    } else {
      const m = umbralesMantenimiento(env);
      this.umbralesMantenimiento = m.umbrales;
      this.avisos.push(...m.avisos);
    }
    if (opciones.canales) {
      this.canales_ = opciones.canales;
    } else {
      const c = canalesDesdeEntorno(env);
      this.canales_ = c.canales;
      this.avisos.push(...c.avisos);
    }
    this.db = opciones.db ? () => opciones.db! : dbCompartida;
    this.ahora = opciones.ahora ?? Date.now;
    // Se resuelve en cada llamada para que valga un `fetch` global sustituido después.
    this.fetch_ = opciones.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.timeoutMs = opciones.timeoutMs ?? TIMEOUT_CANAL_MS;
  }

  /** Nombres de los canales configurados (`ntfy`, `webhook`, `telegram`). */
  canales(): string[] {
    return this.canales_.map((c) => c.nombre);
  }

  /**
   * Cómo entrega cada canal configurado los avisos de las alertas: último envío bueno,
   * fallos seguidos y el motivo del último. Vive en la memoria de este proceso, así que solo
   * lo sabe el que sondea las estaciones (el único que envía). No cuenta la notificación de
   * prueba, que da su resultado aparte.
   */
  estadoCanales(): EstadoCanal[] {
    return this.canales_.map(
      (c) => ({ ...(this.salud.get(c.nombre) ?? { canal: c.nombre, ultimoOk: null, fallos: 0, fallandoDesde: null, error: null }) }),
    );
  }

  // ---------------------------------------------------------- evaluación

  /**
   * Evalúa las reglas de todas las estaciones con lo que el recolector sabe de ellas.
   * No lanza: un fallo de la base de datos se registra y no rompe el sondeo.
   */
  evaluar(entradas: EntradaAlertas[], ahora: number = this.ahora()): void {
    const ids = new Set(entradas.map((e) => e.estacion.id));
    for (const clave of this.pendientes.keys()) {
      if (!ids.has(Number(clave.split("|")[0]))) this.pendientes.delete(clave);
    }
    for (const clave of this.calladas.keys()) {
      if (!ids.has(Number(clave.split("|")[0]))) this.calladas.delete(clave);
    }
    for (const id of this.deLecturas.keys()) {
      if (!ids.has(id)) this.deLecturas.delete(id);
    }
    for (const id of this.deAnticipados.keys()) {
      if (!ids.has(id)) this.deAnticipados.delete(id);
    }
    for (const id of this.deMantenimiento.keys()) {
      if (!ids.has(id)) this.deMantenimiento.delete(id);
    }
    for (const id of this.ultimaVuelta.keys()) {
      if (!ids.has(id)) {
        this.ultimaVuelta.delete(id);
        this.criticoRecuperado.delete(id);
        this.aguaCriticaRecuperada.delete(id);
      }
    }
    // El catálogo se lee una vez por vuelta, y solo si alguna caja tiene cultivos.
    let especies: Especie[] | null = null;
    const catalogo = () => (especies ??= catalogoEspecies(this.db()));
    for (const entrada of entradas) {
      try {
        this.evaluarEstacion(entrada, ahora, catalogo);
      } catch (e) {
        console.error(`[setops] Alertas: no se han podido evaluar las de «${entrada.estacion.nombre}»: ${(e as Error).message}`);
      }
    }
  }

  /**
   * Olvida desde cuándo se cumple cada condición aún sin alerta. Lo llama el recolector al
   * tomar el relevo de otro proceso: lo que recordaba de antes puede estar viejo.
   */
  olvidarPendientes(): void {
    this.pendientes.clear();
    this.ultimaVuelta.clear();
    this.criticoRecuperado.clear();
    this.aguaCriticaRecuperada.clear();
    this.calladas.clear();
    this.deLecturas.clear();
    this.deAnticipados.clear();
    this.deMantenimiento.clear();
  }

  /** Espera de cada regla en ms; `null` si está apagada. */
  private espera(regla: ReglaAlerta): number | null {
    const c = this.config;
    if (esClaveRegulada(regla)) return c.consignaMs;
    switch (regla) {
      case "desconectada":
        return c.desconexionMs;
      case "fallo_sensor":
        return c.sensorMs;
      case "limite_critico":
        return c.criticoMs === undefined ? CRITICO_POR_DEFECTO_MS : c.criticoMs;
      // La tendencia ya es de una hora: sin más espera.
      case "limite_cerca":
        return c.anticipadoMs === null ? null : 0;
      case "tiempo_maximo":
        return c.tiempoMaximoVeces === null ? null : 0;
      case "reinicio":
        return c.reinicioMs === null ? null : 0;
      case "reinicios_repetidos":
        return c.reiniciosVeces === null ? null : 0;
      // Las que leen `lecturas` llevan la ventana en los datos: sin espera en memoria.
      case "sensor_congelado":
        return c.congeladoMs === null ? null : 0;
      case "co2_no_baja":
        return c.co2NoBajaMs === null ? null : 0;
      case "atomizadores_forzados":
        return c.atomizadoresVeces === null ? null : 0;
      case "sensores_discrepan":
        return c.discrepanciaMs;
      // La ventana va en los datos, como en las que leen `lecturas`.
      case "clima_discrepa":
      case "clima_en_desacuerdo":
        return c.contrasteMs === null ? null : 0;
      case "wifi_debil":
        return c.wifiMs;
      case "sustrato_caliente":
        return c.sustratoMs;
      case "bomba_bloqueada":
        return c.bombaMs;
      case "riego_bloqueado":
      case "riego_tope":
        return c.riegoMs;
      case "co2_bloqueado":
      case "co2_tope":
        return c.co2ValvulaMs;
      // El gas puede estar saliendo a la habitación: siempre activa y sin espera.
      case "co2_peligroso":
        return 0;
      case "sin_hora":
        return c.sinHoraMs;
      case "luz_cortada":
        return c.luzCortadaMs;
      case "luz_no_medida":
      case "luz_inesperada":
        return c.luzMedidaMs;
      // Los días ya son la espera.
      case "dli_fuera":
        return c.dliDias === null ? null : 0;
      case "suelo_seco":
        return c.sueloMs;
      case "agua_fuera":
        return c.aguaMs;
      case "agua_sin_calibrar":
        return c.aguaSinCalibrarMs;
      case "agua_critica":
        return c.aguaCriticaMs === undefined ? AGUA_CRITICA_POR_DEFECTO_MS : c.aguaCriticaMs;
      // Sin espera: el umbral ya es de horas o días. Cada tipo sin umbral no da condición.
      case "mantenimiento":
        return 0;
    }
  }

  /**
   * Sensor congelado: la humedad o la temperatura de control repiten exactamente el mismo
   * valor en todas las lecturas de la ventana mientras algún actuador de esa magnitud
   * (atomizadores o calentador) ha estado encendido. `null` = sin lecturas suficientes.
   */
  private sensorCongelado(db: DatabaseSync, estacionId: number, ahora: number): Condicion[] | null {
    const ventana = this.config.congeladoMs!;
    // Cualquier atomizador y cualquier calentador, también los añadidos.
    const humedadAnadida = tieneSalidasAnadidas(estacionId, "humedad", db) ? `, COALESCE(${sqlFraccionAnadidas("humedad")}, 0)` : "";
    const calorAnadido = tieneSalidasAnadidas(estacionId, "calor", db) ? `, COALESCE(${sqlFraccionAnadidas("calor")}, 0)` : "";
    const f = db
      .prepare(
        `SELECT COUNT(*) AS n,
                COUNT(humedad_pct) AS h_n, MIN(humedad_pct) AS h_min, MAX(humedad_pct) AS h_max,
                MAX(MAX(COALESCE(atomizador_a_on, 0), COALESCE(atomizador_b_on, 0)${humedadAnadida})) AS h_actuador,
                COUNT(temperatura_c) AS t_n, MIN(temperatura_c) AS t_min, MAX(temperatura_c) AS t_max,
                MAX(${calorAnadido ? `MAX(COALESCE(calentador_on, 0)${calorAnadido})` : "COALESCE(calentador_on, 0)"}) AS t_actuador
           FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ?`,
      )
      .get(estacionId, Math.floor((ahora - ventana) / 1000), Math.floor(ahora / 1000)) as Record<string, number | null>;
    if ((f.n ?? 0) < lecturasNecesarias(ventana)) return null;
    const condiciones: Condicion[] = [];
    const mirar = (clave: "humedad" | "temperatura", p: "h" | "t", unidad: string, actuador: string) => {
      // Una lectura sin valor es un sensor caído (otra regla), no uno congelado.
      if (f[`${p}_n`] !== f.n || f[`${p}_min`] !== f[`${p}_max`] || !(f[`${p}_actuador`]! > 0)) return;
      condiciones.push({
        regla: "sensor_congelado",
        clave,
        gravedad: "aviso",
        titulo: `${clave} congelada: el sensor repite el mismo valor`,
        mensaje: `La ${clave} lleva ${duracion(ventana)} en ${n(f[`${p}_min`]!, 2)} ${unidad} exactos con ${actuador} en ese tiempo: el sensor puede estar colgado o mojado`,
        desde: ahora - ventana,
      });
    };
    mirar("humedad", "h", "%", "los atomizadores encendidos");
    mirar("temperatura", "t", "°C", "el calentador encendido");
    return condiciones;
  }

  /**
   * Los dos sensores de clima no coinciden: con el segundo **en la caja**, casi todas las
   * lecturas por minuto de la ventana se llevan más de lo que admite la exactitud de los dos
   * modelos, y hacia el mismo lado (src/lib/contraste-clima.ts). Un pico no llega: hace falta
   * la ventana entera. `null` = sin lecturas suficientes de los dos (uno caído, web recién
   * arrancada): sin veredicto, lo activo sigue. Solo avisa: la caja regula con el principal.
   *
   * En una caja que además frena con ellos (capacidad `desacuerdo_clima`: `/api/estado` trae el
   * grupo `desacuerdo_clima`) no es un aviso sino la alerta grave `clima_en_desacuerdo`, que dice
   * las dos lecturas, qué se está frenando y qué hacer, y salta también en cuanto la placa lo da
   * por sostenido (diez minutos), sin esperar a la ventana de la web.
   */
  private climaDiscrepa(db: DatabaseSync, estacionId: number, estado: EstadoEstacion, segundo: LecturaClima2, ahora: number): Condicion[] | null {
    const ventana = this.config.contrasteMs!;
    const desde_s = Math.floor((ahora - ventana) / 1000);
    const hasta_s = Math.floor(ahora / 1000);
    /** Lo que guardó cada minuto de la ventana de una magnitud del principal y de su pareja del segundo. */
    const pares = (principal: "humedad" | "temperatura", segundo: "humedad_2" | "temperatura_2") =>
      db
        .prepare(
          `SELECT ${REGISTRO_MAGNITUDES[principal].columna} AS principal, ${REGISTRO_MAGNITUDES[segundo].columna} AS segundo
             FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ?`,
        )
        .all(estacionId, desde_s, hasta_s) as unknown as ParContraste[];
    // El modelo del principal, de la última composición vista; sin saberlo, el de fábrica.
    const visto = fotoVista(estacionId, db)?.sht45?.modelo;
    const principal = esModeloClima(visto) ? visto : MODELO_CLIMA_DE_FABRICA;
    const umbrales = umbralesContraste(principal, segundo.modelo);
    const minutos = ventana / 60_000;
    const humedad = contrastar(pares("humedad", "humedad_2"), minutos, umbralHumedadDe(umbrales));
    const temperatura = contrastar(pares("temperatura", "temperatura_2"), minutos, () => umbrales.temperatura_c);
    // La placa que frena con ellos ya da su veredicto en cada sondeo: con él basta.
    if (humedad.discrepan === null && temperatura.discrepan === null && !estado.desacuerdo_clima?.ok) return null;
    const condiciones: Condicion[] = [];
    const nombres = `El sensor principal (${principal.toUpperCase()}) y el segundo (${segundo.modelo.toUpperCase()})`;
    // La caja frena con ellos (capacidad `desacuerdo_clima`): la regla grave, con lo que está
    // frenando. También si lo dice ya la placa (diez minutos) y la ventana de la web aún no.
    const freno = estado.desacuerdo_clima?.ok ? estado.desacuerdo_clima : null;
    const conFreno = estado.desacuerdo_clima !== undefined;
    const frenadas = (funcion: FuncionSalida) =>
      salidasInstaladas(estado)
        .filter((s) => s.funcion === funcion && estado.actuadores[s.id]?.motivo === MOTIVO_SENSORES_EN_DESACUERDO)
        .map((s) => s.nombre);
    const queFrena = (funcion: FuncionSalida, que: string, pide: string, frena: boolean | null | undefined) => {
      const salidas = frenadas(funcion);
      if (salidas.length > 0) return `Ahora mismo está frenando ${que} (${salidas.join(", ")}): el principal ${pide} y el segundo no`;
      return frena ? `Ahora mismo está frenando ${que}: el principal ${pide} y el segundo no` : `Ahora mismo no está frenando ${que}`;
    };
    const humedadGrave = conFreno && (humedad.discrepan === true || freno?.humedad.en_desacuerdo === true);
    const temperaturaGrave = conFreno && (temperatura.discrepan === true || freno?.temperatura.en_desacuerdo === true);
    if (humedadGrave) {
      // Las medias de la ventana si ya la llena; si no, lo que dicen ahora la placa y los dos sensores.
      const p = humedad.discrepan ? humedad.principal! : estado.control.humedad_pct;
      const s2 = humedad.discrepan ? humedad.segundo! : segundo.humedad_pct;
      const diferencia = humedad.discrepan ? Math.abs(humedad.diferencia!) : Math.abs(freno!.humedad.diferencia_pct ?? 0);
      const umbral = humedad.discrepan ? humedad.umbral! : (freno!.humedad.umbral_pct ?? umbrales.humedad_pct);
      const lecturas = p === null || s2 === null ? "" : `: ${n(p, 1)} % el principal y ${n(s2, 1)} % el segundo, ${n(diferencia, 1)} puntos de diferencia, más de los ${n(umbral, 1)} que admiten los dos juntos`;
      condiciones.push({
        regla: "clima_en_desacuerdo",
        clave: "humedad",
        gravedad: "grave",
        titulo: "sensores en desacuerdo en la humedad: la niebla solo enciende si los dos la piden",
        mensaje: `${nombres} no coinciden en la humedad${lecturas}. Uno de los dos miente y la caja no sabe cuál: sigue regulando con el principal, pero mientras no coincidan los atomizadores solo nebulizan si los dos dicen que falta humedad. ${queFrena("humedad", "la niebla", "la pide", freno?.humedad.frena)}. Contrasta los dos con la prueba de la sal y corrige o cambia el que se desvíe`,
        ...(humedad.discrepan ? { desde: ahora - ventana } : {}),
      });
    } else if (humedad.discrepan && !conFreno) {
      const alta = humedad.umbral === umbrales.humedad_alta_pct;
      condiciones.push({
        regla: "clima_discrepa",
        clave: "humedad",
        gravedad: "aviso",
        titulo: "los dos sensores de clima no coinciden en la humedad",
        mensaje: `${nombres} llevan ${duracion(ventana)} sin coincidir: de media ${n(humedad.principal!, 1)} % y ${n(humedad.segundo!, 1)} %, ${n(Math.abs(humedad.diferencia!), 1)} puntos de diferencia, más de los ${n(humedad.umbral!, 1)} que admiten los dos juntos${alta ? ` por encima del ${HUMEDAD_ALTA_PCT} %` : ""}. Uno de los dos miente: la caja sigue regulando con el principal. Contrasta los dos con la prueba de la sal`,
        desde: ahora - ventana,
      });
    }
    if (temperaturaGrave) {
      const p = temperatura.discrepan ? temperatura.principal! : estado.control.temperatura_c;
      const s2 = temperatura.discrepan ? temperatura.segundo! : segundo.temperatura_c;
      const diferencia = temperatura.discrepan ? Math.abs(temperatura.diferencia!) : Math.abs(freno!.temperatura.diferencia_c ?? 0);
      const umbral = temperatura.discrepan ? temperatura.umbral! : (freno!.temperatura.umbral_c ?? umbrales.temperatura_c);
      const lecturas = p === null || s2 === null ? "" : `: ${n(p, 1)} °C el principal y ${n(s2, 1)} °C el segundo, ${n(diferencia, 1)} °C de diferencia, más de los ${n(umbral, 1)} °C que admiten los dos juntos`;
      condiciones.push({
        regla: "clima_en_desacuerdo",
        clave: "temperatura",
        gravedad: "grave",
        titulo: "sensores en desacuerdo en la temperatura: el calor solo enciende si los dos lo piden",
        mensaje: `${nombres} no coinciden en la temperatura${lecturas}. Uno de los dos miente y la caja no sabe cuál: sigue regulando con el principal, pero mientras no coincidan solo calienta si los dos dicen que hace frío. ${queFrena("calor", "el calor", "lo pide", freno?.temperatura.frena)}. Mira que estén juntos y lejos del calentador, y contrástalos con un termómetro de confianza`,
        ...(temperatura.discrepan ? { desde: ahora - ventana } : {}),
      });
    } else if (temperatura.discrepan && !conFreno) {
      condiciones.push({
        regla: "clima_discrepa",
        clave: "temperatura",
        gravedad: "aviso",
        titulo: "los dos sensores de clima no coinciden en la temperatura",
        mensaje: `${nombres} llevan ${duracion(ventana)} sin coincidir: de media ${n(temperatura.principal!, 1)} °C y ${n(temperatura.segundo!, 1)} °C, ${n(Math.abs(temperatura.diferencia!), 1)} °C de diferencia, más de los ${n(temperatura.umbral!, 1)} °C que admiten los dos juntos. La caja sigue regulando con el principal: mira que estén juntos y lejos del calentador`,
        desde: ahora - ventana,
      });
    }
    return condiciones;
  }

  /**
   * CO₂ que no baja: el ventilador ha estado encendido casi toda la ventana y el CO₂ no ha
   * bajado lo mínimo desde que empezó. `null` = sin lecturas suficientes.
   */
  private co2NoBaja(db: DatabaseSync, estacionId: number, ahora: number): Condicion[] | null {
    const ventana = this.config.co2NoBajaMs!;
    // Cualquier ventilador de renovación: el más encendido de cada minuto.
    const anadidos = tieneSalidasAnadidas(estacionId, "extraccion", db);
    const ventilador = anadidos
      ? `MAX(COALESCE(ventilador_on, 0), COALESCE(${sqlFraccionAnadidas("extraccion")}, 0))`
      : "ventilador_on";
    const filas = db
      .prepare(
        `SELECT co2_ppm, ${ventilador} AS ventilador_on FROM lecturas
          WHERE estacion_id = ? AND ts > ? AND ts <= ? AND co2_ppm IS NOT NULL
            AND ${anadidos ? `(ventilador_on IS NOT NULL OR ${sqlFraccionAnadidas("extraccion")} IS NOT NULL)` : "ventilador_on IS NOT NULL"}
          ORDER BY ts`,
      )
      .all(estacionId, Math.floor((ahora - ventana) / 1000), Math.floor(ahora / 1000)) as { co2_ppm: number; ventilador_on: number }[];
    if (filas.length < lecturasNecesarias(ventana)) return null;
    const encendido = filas.reduce((suma, fila) => suma + fila.ventilador_on, 0) / filas.length;
    const primero = filas[0].co2_ppm;
    const ultimo = filas[filas.length - 1].co2_ppm;
    if (encendido <= VENTILADOR_ENCENDIDO_MINIMO || primero - ultimo >= BAJADA_CO2_MINIMA_PPM || ultimo < CO2_CERCA_DEL_AMBIENTE_PPM) {
      return [];
    }
    const cambio =
      ultimo > primero ? `ha subido de ${n(primero, 0)} a ${n(ultimo, 0)} ppm` : `solo ha pasado de ${n(primero, 0)} a ${n(ultimo, 0)} ppm`;
    return [
      {
        regla: "co2_no_baja",
        clave: "",
        gravedad: "aviso",
        titulo: "el CO₂ no baja con el ventilador encendido",
        mensaje: anadidos
          ? `Los ventiladores de renovación han estado encendidos el ${n(encendido * 100, 0)} % de los últimos ${duracion(ventana)} y el CO₂ ${cambio}: revisa el filtro (saturado) y que los ventiladores giren`
          : `El ventilador ha estado encendido el ${n(encendido * 100, 0)} % de los últimos ${duracion(ventana)} y el CO₂ ${cambio}: revisa el filtro (saturado) y que el ventilador gire`,
        desde: ahora - ventana,
      },
    ];
  }

  /**
   * Atomizadores forzados: en las últimas 3 h han estado encendidos más de `atomizadoresVeces`
   * veces la mediana de esas mismas 3 h de los 7 días anteriores con la misma consigna de
   * humedad. `null` = sin lecturas suficientes de las últimas 3 h; sin días comparables
   * bastantes (o con la consigna cambiada dentro de la ventana) no hay con qué comparar y
   * el veredicto es que no se cumple.
   */
  private atomizadoresForzados(db: DatabaseSync, estacionId: number, ahora: number): Condicion[] | null {
    const ventana_s = VENTANA_ATOMIZADORES_MS / 1000;
    const ahora_s = Math.floor(ahora / 1000);
    // Todos los atomizadores, también los añadidos: sus minutos se suman.
    const anadidos = tieneSalidasAnadidas(estacionId, "humedad", db);
    const consulta = db.prepare(
      `SELECT COUNT(*) AS n,
              SUM(COALESCE(atomizador_a_on, 0) + COALESCE(atomizador_b_on, 0)${anadidos ? ` + COALESCE(${sqlFraccionAnadidas("humedad", "SUM")}, 0)` : ""}) AS minutos,
              COUNT(hr_objetivo_pct) AS consigna_n, MIN(hr_objetivo_pct) AS consigna_min, MAX(hr_objetivo_pct) AS consigna_max
         FROM lecturas
        WHERE estacion_id = ? AND ts > ? AND ts <= ?
          AND (atomizador_a_on IS NOT NULL OR atomizador_b_on IS NOT NULL${anadidos ? ` OR ${sqlFraccionAnadidas("humedad")} IS NOT NULL` : ""})`,
    );
    type Tramo = { n: number; minutos: number | null; consigna_n: number; consigna_min: number | null; consigna_max: number | null };
    const tramo = (dias: number) => {
      const fin = ahora_s - dias * 86_400;
      return consulta.get(estacionId, fin - ventana_s, fin) as unknown as Tramo;
    };
    const necesarias = lecturasNecesarias(VENTANA_ATOMIZADORES_MS);
    // Misma consigna: todas las lecturas del tramo la traen y es una sola.
    const consignaDe = (t: Tramo) => (t.consigna_n === t.n && t.consigna_min === t.consigna_max ? t.consigna_min : null);

    const hoy = tramo(0);
    if (hoy.n < necesarias) return null;
    const consigna = consignaDe(hoy);
    if (consigna === null) return [];
    const anteriores: number[] = [];
    for (let dia = 1; dia <= DIAS_ATOMIZADORES; dia++) {
      const t = tramo(dia);
      if (t.n >= necesarias && consignaDe(t) === consigna) anteriores.push(t.minutos ?? 0);
    }
    if (anteriores.length < DIAS_ATOMIZADORES_MINIMOS) return [];
    const minutos = hoy.minutos ?? 0;
    const habitual = mediana(anteriores);
    if (minutos < ATOMIZADORES_MINIMO_MIN || minutos <= habitual * this.config.atomizadoresVeces!) return [];
    return [
      {
        regla: "atomizadores_forzados",
        clave: "",
        gravedad: "aviso",
        titulo: "los atomizadores trabajan mucho más de lo habitual",
        mensaje: `En las últimas ${duracion(VENTANA_ATOMIZADORES_MS)} los atomizadores han estado encendidos ${n(minutos, 0)} min, frente a ${n(habitual, 0)} min de mediana a esta hora en los ${anteriores.length} días anteriores con la misma consigna de humedad (${n(consigna, 1)} %): mira el nivel del depósito y si la caja pierde humedad`,
        desde: ahora - VENTANA_ATOMIZADORES_MS,
      },
    ];
  }

  /**
   * Las tres reglas que leen `lecturas`, como mucho una vez cada `PERIODO_ANOMALIAS_MS`
   * por estación: entre medias vale el último veredicto. Fuera de servicio la caja no
   * regula a propósito y las tres dependen de un actuador: veredicto sin condiciones.
   */
  private anomaliasDeLecturas(db: DatabaseSync, estacionId: number, fuera: boolean, ahora: number): VeredictoLecturas {
    const guardado = this.deLecturas.get(estacionId);
    if (!fuera && guardado && ahora >= guardado.en && ahora - guardado.en < PERIODO_ANOMALIAS_MS) return guardado;
    const veredicto: VeredictoLecturas = { en: ahora, condiciones: [], evaluadas: [] };
    const calcular = {
      sensor_congelado: () => this.sensorCongelado(db, estacionId, ahora),
      co2_no_baja: () => this.co2NoBaja(db, estacionId, ahora),
      atomizadores_forzados: () => this.atomizadoresForzados(db, estacionId, ahora),
    };
    for (const regla of REGLAS_DE_LECTURAS) {
      if (this.espera(regla) === null) continue; // Apagada: ya la da por evaluada quien llama.
      const condiciones = fuera ? [] : calcular[regla]();
      if (condiciones === null) continue;
      veredicto.evaluadas.push(regla);
      veredicto.condiciones.push(...condiciones);
    }
    if (fuera) this.deLecturas.delete(estacionId);
    else this.deLecturas.set(estacionId, veredicto);
    return veredicto;
  }

  /**
   * Mantenimientos vencidos, como mucho una vez cada `PERIODO_ANOMALIAS_MS` por estación:
   * entre medias vale el último veredicto, salvo que se haya apuntado uno nuevo o haya
   * cambiado lo que lleva la caja (`piezas`: lo que no lleva no pide mantenimiento).
   */
  private mantenimientoVencido(db: DatabaseSync, estacionId: number, piezas: PiezasCaja, ahora: number): Condicion[] {
    const ultimoId = ultimoIdMantenimiento(estacionId, db);
    const lleva = JSON.stringify(piezas);
    const guardado = this.deMantenimiento.get(estacionId);
    if (guardado && guardado.ultimoId === ultimoId && guardado.lleva === lleva && ahora >= guardado.en && ahora - guardado.en < PERIODO_ANOMALIAS_MS) {
      return guardado.condiciones;
    }
    const condiciones: Condicion[] = estadoMantenimiento(estacionId, { db, ahora, umbrales: this.umbralesMantenimiento, piezas })
      .filter((e) => e.vencido)
      .map((e) => ({ regla: "mantenimiento", clave: e.tipo, gravedad: "aviso", ...textosVencido(e) }));
    this.deMantenimiento.set(estacionId, { en: ahora, ultimoId, lleva, condiciones });
    return condiciones;
  }

  /**
   * Límites críticos de los cultivos de la caja, con datos y sin pausa: lo que se pasa va a
   * `condiciones` y lo que no se puede decir (sin lectura, o dentro sin el margen), a `sinVeredicto`.
   */
  private limitesCriticos(
    db: DatabaseSync,
    estacionId: number,
    estado: EstadoEstacion,
    ahora: number,
    catalogo: () => Especie[],
    sinVeredicto: Set<string>,
  ): Condicion[] {
    const condiciones: Condicion[] = [];
    const medidas = medidasConLimite(estado.control);
    const recuperar = !this.criticoRecuperado.has(estacionId);
    this.criticoRecuperado.add(estacionId);
    const ahora_s = Math.floor(ahora / 1000);
    const conCo2 = piezasDeLaCaja(estado).co2;
    for (const l of criticosDeCaja(estacionId, ahora_s, catalogo, db)) {
      if (l.magnitud === "co2" && !conCo2) continue;
      const valor = medidas[l.magnitud];
      const donde = valor === null ? "margen" : frenteAlCritico(l.magnitud, valor, l.critico);
      if (donde === "dentro") continue;
      if (valor === null || donde === "margen") {
        sinVeredicto.add(`limite_critico|${l.clave}`);
        continue;
      }
      const esperaMs = l.critico.aguante_min === null ? this.espera("limite_critico")! : l.critico.aguante_min * 60_000;
      condiciones.push({
        regla: "limite_critico",
        clave: l.clave,
        gravedad: "grave",
        ...textosCritico(l, donde, valor),
        esperaMs,
        desde: recuperar ? Math.min(ahora, fueraDesdeSegunLecturas(estacionId, l, ahora_s, Math.ceil(esperaMs / 1000) + 60, db) * 1000) : undefined,
      });
    }
    return condiciones;
  }

  /**
   * El pH y la conductividad frente al límite crítico de los cultivos de la caja (`agua_critica`), con
   * datos y sin pausa. Solo con la sonda montada y calibrada; de lo que no se puede decir (sonda en
   * fallo, puntos aún sin leer, o dentro sin el margen), a `sinVeredicto`.
   */
  private aguaCritica(db: DatabaseSync, estacionId: number, estado: EstadoEstacion, ahora: number, catalogo: () => Especie[], sinVeredicto: Set<string>): Condicion[] {
    const condiciones: Condicion[] = [];
    if (!IDS_SONDAS_AGUA.some((id) => estado.sensores[id])) return condiciones;
    const recuperar = !this.aguaCriticaRecuperada.has(estacionId);
    this.aguaCriticaRecuperada.add(estacionId);
    const ahora_s = Math.floor(ahora / 1000);
    for (const l of criticosDeAguaDeCaja(estacionId, ahora_s, catalogo, db)) {
      const sonda = estado.sensores[l.magnitud];
      // Sin esa sonda, o sin calibrar (lo que mide no vale): ni avisa ni espera.
      if (!sonda || sonda.puntos_calibracion === 0) continue;
      const valor = sonda.puntos_calibracion === null ? null : aguaMedida(estado, l.magnitud);
      const donde = valor === null ? "margen" : frenteAlCritico(l.magnitud, valor, l.critico);
      if (donde === "dentro") continue;
      if (valor === null || donde === "margen") {
        sinVeredicto.add(`agua_critica|${l.clave}`);
        continue;
      }
      const esperaMs = l.critico.aguante_min === null ? this.espera("agua_critica")! : l.critico.aguante_min * 60_000;
      condiciones.push({
        regla: "agua_critica",
        clave: l.clave,
        gravedad: "aviso",
        ...textosAguaCritica(l, donde, valor),
        esperaMs,
        desde: recuperar ? Math.min(ahora, fueraDesdeSegunLecturas(estacionId, l, ahora_s, Math.ceil(esperaMs / 1000) + 60, db) * 1000) : undefined,
      });
    }
    return condiciones;
  }

  /**
   * Lo que se acerca a un límite crítico (`limite_cerca`), como mucho una vez cada
   * `PERIODO_ANOMALIAS_MS` por estación: entre medias vale el último veredicto.
   */
  private limitesCerca(db: DatabaseSync, estacionId: number, estado: EstadoEstacion, consignas: EstadoVivo["consignas"] | undefined, ahora: number, catalogo: () => Especie[]): VeredictoAnticipados {
    const guardado = this.deAnticipados.get(estacionId);
    if (guardado && ahora >= guardado.en && ahora - guardado.en < PERIODO_ANOMALIAS_MS) return guardado;
    const veredicto: VeredictoAnticipados = { en: ahora, condiciones: [], sinVeredicto: [] };
    this.deAnticipados.set(estacionId, veredicto);
    const ahora_s = Math.floor(ahora / 1000);
    const lleva = (funciones: readonly FuncionSalida[]) => salidasInstaladas(estado).some((s) => s.funcion !== null && funciones.includes(s.funcion));
    for (const l of criticosDeCaja(estacionId, ahora_s, catalogo, db)) {
      const { magnitud } = l;
      if (!esAnticipada(magnitud)) continue;
      const lecturas = lecturasParaTendencia(estacionId, magnitud, lecturasValenDesde(estacionId, l.cultivos, ahora_s, db), ahora_s, db);
      const tendencia = tendenciaDe(magnitud, lecturas, ahora_s);
      const c = consignas ? limitesConsigna(magnitud, consignas) : null;
      const deja =
        c?.tipo === "banda" ? hastaDondeDeja(magnitud, { ...c, objetivo: regula(consignas, magnitud) ? c.objetivo : null }, lleva) : { min: null, max: null };
      const v = tendencia && anticipar(tendencia, l.critico, deja, this.config.anticipadoMs! / 60_000);
      if (tendencia && v?.que === "llega") {
        veredicto.condiciones.push({
          regla: "limite_cerca",
          clave: l.clave,
          gravedad: "aviso",
          ...textosCerca(l, v.lado, tendencia.valor, tendencia.porHora, v.faltan_min),
        });
      } else if (v?.que !== "no_llega" || frenteAlCritico(magnitud, lecturas.at(-1)!.valor, l.critico) !== "dentro") {
        // Sin lecturas bastantes, aún dudoso, o pegado al límite o pasado de él: la que hubiera sigue.
        veredicto.sinVeredicto.push(`limite_cerca|${l.clave}`);
      }
    }
    return veredicto;
  }

  /** Luz diaria fuera del rango de la fase `dliDias` días seguidos; de lo que no se sabe, a `sinVeredicto`. */
  private luzDiariaFuera(db: DatabaseSync, estacionId: number, ahora: number, catalogo: () => Especie[], sinVeredicto: Set<string>): Condicion[] {
    const n_dias = this.config.dliDias!;
    const pedidas = luzPedidaConDias(estacionId, { ahora_s: Math.floor(ahora / 1000), zona: zonaHoraria(), n: n_dias }, catalogo, db);
    return pedidas.flatMap((p): Condicion[] => {
      if (p.racha === "sin_saber") sinVeredicto.add(`dli_fuera|${p.clave}`);
      if (p.racha !== "fuera") return [];
      const dias = p.dias.map((d) => d!);
      const quien = entreComillas(p.cultivos.map((c) => c.nombre));
      const lados = new Set(dias.map((d) => (d.mol > p.dli.max ? "por encima" : "por debajo")));
      const lado = lados.size === 1 ? [...lados][0] : "fuera";
      const origenes = [...new Set(dias.map((d) => TEXTO_ORIGEN[d.origen]))].join(" y ");
      return [
        {
          regla: "dli_fuera",
          clave: p.clave,
          gravedad: "aviso",
          titulo: `luz diaria ${lado} de la que pide ${quien}`,
          mensaje: `${n_dias === 1 ? "Ayer recibió" : `En los últimos ${n_dias} días ha recibido`} unos ${dias.map((d) => textoDli(d.mol)).join(" · ")} ${UNIDAD_DLI} (DLI, ${origenes}) y la fase «${p.fase}» pide ${textoRangoDli(p.dli)}`,
          desde: dias[0].dia * 1000,
        },
      ];
    });
  }

  private evaluarEstacion({ estacion, vivo, conexion }: EntradaAlertas, ahora: number, catalogo: () => Especie[]): void {
    const db = this.db();
    const condiciones: Condicion[] = [];
    /** Reglas de las que hay veredicto en esta vuelta; las demás se quedan como estén. */
    const evaluadas = new Set<string>();
    /** `regla|clave` de lo que no se puede decir nada aunque haya veredicto del resto de su regla. */
    const sinVeredicto = new Set<string>();
    const apagada = (regla: ReglaAlerta) => {
      if (this.espera(regla) !== null) return false;
      evaluadas.add(regla); // Una regla apagada resuelve lo que hubiera activo de ella.
      return true;
    };

    if (!apagada("desconectada") && vivo && conexion !== "comprobando") {
      evaluadas.add("desconectada");
      if (conexion === "desconectada") {
        condiciones.push({
          regla: "desconectada",
          clave: "",
          gravedad: "grave",
          titulo: "sin conexión",
          mensaje: `La estación no responde${vivo.error ? `: ${vivo.error}` : ""}`,
          desde: vivo.ultimaRespuesta ?? undefined,
        });
      }
    }

    // Lo demás sale de la última respuesta: solo vale si es reciente y de esta estación.
    const estado = vivo?.estado;
    const hayDatos = conexion === "conectada" && !!estado && vivo?.avisoGrave?.tipo !== "otra_estacion";
    // Fuera de servicio no regula a propósito: ni clima ni actuadores (cabecera del archivo).
    const fuera = hayDatos && fueraDeServicio(estado);
    // Lo que depende de una pieza que la caja declara no llevar no avisa, y lo que hubiera
    // activo de cuando la llevaba se resuelve.
    const sinPieza = new Set<ReglaAlerta>();
    if (hayDatos) {
      const piezas = piezasDeLaCaja(estado);
      if (!piezas.co2) for (const regla of ["co2", "co2_no_baja", "sensores_discrepan"] as const) sinPieza.add(regla);
      if (!piezas.ventilador) sinPieza.add("co2_no_baja");
      if (!piezas.atomizadores) sinPieza.add("atomizadores_forzados");
      for (const regla of sinPieza) evaluadas.add(regla);
    }

    if (!apagada("tiempo_maximo") && fuera) {
      // Sin condiciones: lo que hubiera activo se resuelve.
      evaluadas.add("tiempo_maximo");
    } else if (!apagada("tiempo_maximo")) {
      evaluadas.add("tiempo_maximo");
      const veces = new Map<string, number>();
      const desde_s = Math.floor((ahora - this.config.tiempoMaximoVentanaMs) / 1000);
      const filas = db
        .prepare("SELECT datos FROM eventos WHERE estacion_id = ? AND tipo = 'tiempo_maximo' AND ts > ?")
        .all(estacion.id, desde_s) as { datos: string | null }[];
      for (const f of filas) {
        let actuador: unknown;
        try {
          actuador = (JSON.parse(f.datos ?? "null") as { actuador?: unknown } | null)?.actuador;
        } catch {
          continue;
        }
        if (typeof actuador === "string") veces.set(actuador, (veces.get(actuador) ?? 0) + 1);
      }
      for (const [actuador, cuantas] of veces) {
        if (cuantas < this.config.tiempoMaximoVeces!) continue;
        // Sus eventos son de cuando la caja lo llevaba.
        if (estado?.actuadores[actuador]?.instalado === false) continue;
        const nombre = nombreSalida(actuador);
        // Lo que dice depende de lo que hace la salida (las añadidas, con su función del estado).
        const funcion = funcionDe(actuador, estado?.actuadores[actuador]?.funcion);
        condiciones.push({
          regla: "tiempo_maximo",
          clave: actuador,
          gravedad: "aviso",
          titulo: `${enMinuscula(nombre)} en tiempo máximo una y otra vez`,
          mensaje: `${nombre} ha llegado a su tiempo máximo encendido ${cuantas} veces en ${duracion(this.config.tiempoMaximoVentanaMs)}: ${porQueTiempoMaximo(funcion)}`,
        });
      }
    }

    if (!apagada("fallo_sensor") && hayDatos) {
      evaluadas.add("fallo_sensor");
      for (const f of estado.fallos) {
        // La bomba bloqueada, la falta de hora y la luz cortada tienen su propia regla (abajo).
        if ((f.sensor === ORIGEN_RELLENADO && f.codigo === CODIGO_SIN_EFECTO) || f.sensor === ORIGEN_HORA || esFalloDeCorteDeLuz(f)) continue;
        // Del riego, aquí solo la falta de su sonda; el bloqueo y el tope, abajo.
        if (f.sensor === ORIGEN_RIEGO && f.codigo !== CODIGO_SIN_SONDA) continue;
        if (fuera && (f.sensor === ORIGEN_RIEGO || f.sensor === ORIGEN_BANDEJA)) continue;
        // Un actuador «sin efecto» no es un sensor caído: fuera de servicio no avisa. Tampoco
        // el depósito sin agua de una caja que no se está usando, ni la bomba sin flotador.
        if (fuera && (f.codigo === CODIGO_SIN_EFECTO || f.codigo === CODIGO_SIN_AGUA || f.codigo === CODIGO_SIN_FLOTADOR)) continue;
        // La sonda del sustrato, el sensor de luz y las sondas de suelo y del agua solo informan: que fallen no deja la caja sin
        // control. Un máximo que no baja ventilando tampoco es una avería: es que el aire de fuera no ayuda.
        // De la válvula de CO₂, aquí solo la medida que le falta; el bloqueo, el tope y el peligro, abajo.
        const deCo2 = estado.actuadores[f.sensor]?.funcion === "co2";
        if (deCo2 && (fuera || (f.codigo !== CODIGO_SIN_SENSOR && f.codigo !== MOTIVO_LECTURA_DUDOSA))) continue;
        const deSustrato = f.sensor === ORIGEN_SUSTRATO;
        const deLuz = f.sensor === ORIGEN_BH1750;
        // El segundo sensor de clima no regula nada: sin él solo se pierde la comparación.
        const deClima2 = f.sensor === ORIGEN_CLIMA_2;
        const deSuelo = esSondaSuelo(f.sensor) || esSondaAgua(f.sensor);
        const deMaximo = esFalloDeMaximo(f);
        // Sin sonda o con agua en la bandeja no se riega, que es lo seguro; lo demás sigue.
        const deRiego = f.sensor === ORIGEN_RIEGO || f.sensor === ORIGEN_BANDEJA;
        // El deshumidificador que no seca (casi siempre, el depósito lleno): lo demás sigue.
        const deSecado = f.codigo === CODIGO_SIN_EFECTO && estado.actuadores[f.sensor]?.funcion === "secado";
        // Y el aparato de frío que no enfría: la caja se queda como si no lo llevara.
        const deFrio = f.codigo === CODIGO_SIN_EFECTO && estado.actuadores[f.sensor]?.funcion === "frio";
        condiciones.push({
          regla: "fallo_sensor",
          clave: f.sensor,
          gravedad: deSustrato || deLuz || deClima2 || deSuelo || deMaximo || deRiego || deSecado || deFrio || deCo2 ? "aviso" : "grave",
          titulo:
            deSustrato
              ? "fallo de la sonda del sustrato"
              : deLuz
              ? "fallo del sensor de luz"
              : deClima2
              ? "fallo del segundo sensor de clima"
              : deSuelo
              ? `fallo de la ${enMinuscula(nombreOrigenFallo(f.sensor))}`
              : f.sensor === ORIGEN_RIEGO
              ? "riego por humedad sin su sonda"
              : f.sensor === ORIGEN_BANDEJA
              ? "agua en la bandeja del riego"
              : deCo2
              ? "no se dosifica CO₂: su medida no vale"
              : deSecado
              ? `${enMinuscula(nombreOrigenFallo(f.sensor))} no consigue bajar la humedad`
              : deFrio
              ? "el aparato de frío no consigue bajar la temperatura"
              : deMaximo
              ? `ventilar no baja la ${f.sensor === ORIGEN_HUMEDAD_MAXIMA ? "humedad" : "temperatura"}`
              : f.codigo === CODIGO_SIN_EFECTO
              ? `${enMinuscula(nombreOrigenFallo(f.sensor))} sin efecto`
              : f.codigo === CODIGO_SIN_AGUA
                ? "depósito sin agua"
              : f.codigo === CODIGO_SIN_FLOTADOR
                ? "bomba de rellenado sin flotador"
              : esFalloDeBus(f)
                ? "fallo del bus I²C de los sensores"
                : `fallo del sensor ${f.sensor.toUpperCase()}`,
          mensaje: `${nombreOrigenFallo(f.sensor)}: ${f.mensaje} (${f.codigo})`,
          // La estación dice desde cuándo falla: vale aunque la web acabe de arrancar.
          desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
        });
      }
    }

    // La bomba de rellenado bloqueada, el riego y la válvula de CO₂ bloqueados o en su tope, la caja sin hora con algo
    // por horario y la luz cortada por temperatura: salen de `fallos`.
    // Fuera de servicio no avisan (ni bombea ni alumbra) y lo activo se resuelve.
    for (const regla of ["bomba_bloqueada", "riego_bloqueado", "riego_tope", "co2_bloqueado", "co2_tope", "sin_hora", "luz_cortada"] as const) {
      if (apagada(regla) || !hayDatos) continue;
      evaluadas.add(regla);
      if (fuera) continue;
      for (const f of estado.fallos) {
        if (regla === "bomba_bloqueada" && f.sensor === ORIGEN_RELLENADO && f.codigo === CODIGO_SIN_EFECTO) {
          const causa = estado.rellenado?.causa ?? null;
          condiciones.push({
            regla,
            clave: "",
            gravedad: "grave",
            titulo: "bomba de rellenado bloqueada",
            mensaje:
              `La bomba de rellenado está bloqueada y no volverá a llenar hasta que la rearmes: ${causa ? textoCausaBloqueo(causa) : f.mensaje}. ` +
              revisarAntesDeRearmar(causa),
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        if (regla === "riego_bloqueado" && f.sensor === ORIGEN_RIEGO && f.codigo === CODIGO_SIN_EFECTO) {
          const causa = estado.riego?.causa ?? null;
          condiciones.push({
            regla,
            clave: "",
            gravedad: "grave",
            titulo: "riego bloqueado",
            mensaje:
              `El riego está bloqueado y no volverá a regar hasta que quites el bloqueo en «Mantenimiento»: ${causa ? textoCausaRiego(causa) : f.mensaje}. ` +
              revisarAntesDeDesbloquear(causa),
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        if (regla === "riego_tope" && f.sensor === ORIGEN_RIEGO && f.codigo === MOTIVO_TOPE_DIARIO) {
          const r = estado.riego;
          condiciones.push({
            regla,
            clave: "",
            gravedad: "aviso",
            titulo: "riego en su tope diario",
            mensaje:
              `La bomba de riego ha llegado a su tope de hoy${r ? ` (${duracion(r.segundos_hoy * 1000)} de ${duracion(r.max_dia_s * 1000)})` : ""} y no riega hasta mañana. ` +
              "Mira si el agua llega a la tierra, si la maceta drena de más o si la dosis se queda corta",
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        const deValvulaCo2 = estado.actuadores[f.sensor]?.funcion === "co2";
        if (regla === "co2_bloqueado" && deValvulaCo2 && f.codigo === CODIGO_SIN_EFECTO) {
          const causa = estado.co2?.causa ?? null;
          condiciones.push({
            regla,
            clave: "",
            gravedad: "grave",
            titulo: "válvula de CO₂ bloqueada",
            mensaje:
              `La válvula de CO₂ está bloqueada y no se abrirá hasta que quites el bloqueo en «Mantenimiento»: ${causa ? textoCausaCo2(causa) : f.mensaje}. ` +
              revisarAntesDeDesbloquearCo2(causa).replace(/\.$/, ""),
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        if (regla === "co2_tope" && deValvulaCo2 && f.codigo === MOTIVO_TOPE_DIARIO) {
          const c = estado.co2;
          condiciones.push({
            regla,
            clave: "",
            gravedad: "aviso",
            titulo: "CO₂ en su tope diario",
            mensaje:
              `La válvula de CO₂ ha llegado a su tope de hoy${c ? ` (${duracion(c.segundos_hoy * 1000)} de ${duracion(c.max_dia_s * 1000)})` : ""} y no se abre hasta mañana. ` +
              "Si pasa a menudo, mira que la caja cierre bien y busca fugas de gas",
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        if (regla === "luz_cortada" && esFalloDeCorteDeLuz(f)) {
          const corte = vivo?.funciones?.luz.corte_c;
          const t = estado.control.temperatura_c;
          condiciones.push({
            regla,
            clave: f.sensor,
            gravedad: "aviso",
            titulo: `${enMinuscula(nombreSalida(f.sensor))} apagada por temperatura alta`,
            mensaje:
              `${nombreSalida(f.sensor)} está apagada dentro de su horario porque la caja ${corte !== undefined ? `ha pasado de ${n(corte, 0)} °C` : "está demasiado caliente"}` +
              `${t !== null ? ` (ahora ${n(t, 1)} °C)` : ""}. Vuelve sola al enfriarse: revisa la ventilación, el brillo y dónde va el foco`,
            desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
          });
        }
        if (regla === "sin_hora" && f.sensor === ORIGEN_HORA) {
          // Lo que va por hora en esta caja: sus luces, el riego por horario y el CO₂, que va con la luz.
          const conLuz = salidasInstaladas(estado).some((s) => s.funcion === "luz");
          const conRiego = estado.riego?.modo === "horario";
          const conCo2 = estado.co2 !== undefined && minimoCo2(vivo?.consignas) !== null;
          const partes = [conLuz || (!conRiego && !conCo2) ? "luz apagada" : "", conRiego ? "sin riego" : "", conCo2 ? "sin dosificar CO₂" : ""].filter(Boolean);
          const parado = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0];
          condiciones.push({
            regla,
            clave: "",
            gravedad: "aviso",
            titulo: `la estación no tiene hora: ${parado}`,
            mensaje:
              `La placa no tiene hora de pared: ${parado}. La web se la pone tras cada sondeo: mira el registro de la web (token de la estación, zona SETOPS_TZ)`,
            // La hora se pierde al reiniciar: falta desde el arranque.
            desde: ahora - estado.uptime_s * 1000,
          });
        }
      }
    }

    // Demasiado CO₂ en una caja con válvula: puede estar llenando la habitación. No la apaga ninguna
    // variable, no se calla ni se pospone, y vale también en pausa y fuera de servicio.
    if (hayDatos) {
      evaluadas.add("co2_peligroso");
      for (const f of estado.fallos) {
        if (f.codigo !== CODIGO_CO2_PELIGROSO) continue;
        const ppm = estado.control.co2_ppm;
        condiciones.push({
          regla: "co2_peligroso",
          clave: "",
          gravedad: "grave",
          titulo: "demasiado CO₂: ventila la habitación",
          mensaje:
            `El CO₂ de la caja ha pasado de ${n(CO2_PELIGRO_PPM, 0)} ppm${ppm !== null ? ` (ahora ${n(ppm, 0)} ppm)` : ""}: ventila la habitación, cierra la botella y sal si te mareas. ` +
            "El CO₂ es un gas asfixiante y no huele, y el sensor de la caja no mide el aire que respiras",
          desde: ahora - Math.max(0, estado.uptime_s - f.desde_s) * 1000,
        });
      }
    }

    const consignas = vivo?.consignas;
    // Todas con la misma espera: o se vigilan todas o ninguna.
    const sinConsigna = CLAVES_REGULADAS.filter(apagada).length > 0;
    // En pausa de mantenimiento la caja está abierta y sin regular a propósito: no hay
    // veredicto. Lo que iba camino de ser alerta empieza de cero al terminar, y una alerta
    // que ya estaba activa ni se resuelve ni se repite por lo que pase en la pausa.
    const enPausa = estado?.pausa?.activa === true;
    if (!sinConsigna && fuera) {
      // Veredicto sin condiciones: nada va camino de ser alerta y lo activo se resuelve.
      for (const clave of CLAVES_REGULADAS) evaluadas.add(clave);
    } else if (!sinConsigna && hayDatos && consignas && !enPausa) {
      const medidas = medidasDe(estado);
      for (const clave of CLAVES_REGULADAS) {
        const valor = medidas[clave];
        // Sin lectura (sensor caído) no hay veredicto: una alerta activa no se da por resuelta.
        if (valor === null) continue;
        evaluadas.add(clave);
        const { corto, unidad } = REGISTRO_MAGNITUDES[clave];
        const limites = limitesConsigna(clave, consignas);
        const comun = { regla: clave, clave: "", gravedad: "aviso" } as const;
        // Con su lazo apagado la medida es informativa: veredicto sin condición, salvo su máximo.
        const regulada = regula(consignas, clave);
        if (limites.tipo === "banda") {
          const fuera = regulada && fueraDeBanda(valor, limites.objetivo, limites.banda, unidad);
          if (fuera) {
            condiciones.push({ ...comun, titulo: `${corto.toLowerCase()} fuera de consigna`, mensaje: `${corto} ${fuera}` });
          } else if (limites.maximo !== null && valor > limites.maximo) {
            condiciones.push({
              ...comun,
              titulo: `${corto.toLowerCase()} por encima del máximo`,
              mensaje: `${corto} ${n(valor, 1)} ${unidad}, por encima del máximo de ${n(limites.maximo, 1)} ${unidad}`,
            });
          }
        } else if (regulada && valor > limites.maximo) {
          condiciones.push({
            ...comun,
            titulo: `${corto} por encima del máximo`,
            mensaje: `${corto} ${n(valor, 0)} ${unidad}, por encima del máximo de ${n(limites.maximo, 0)} ${unidad}`,
          });
        }
      }
    }

    if (!apagada("limite_critico") && hayDatos && (fuera || !enPausa)) {
      evaluadas.add("limite_critico");
      // Delante de todas: si coincide con la de consigna de su magnitud, manda ella.
      if (!fuera) condiciones.unshift(...this.limitesCriticos(db, estacion.id, estado, ahora, catalogo, sinVeredicto));
    }

    if (!apagada("limite_cerca") && hayDatos && (fuera || !enPausa)) {
      evaluadas.add("limite_cerca");
      if (!fuera) {
        const cerca = this.limitesCerca(db, estacion.id, estado, vivo?.consignas, ahora, catalogo);
        condiciones.push(...cerca.condiciones);
        for (const clave of cerca.sinVeredicto) sinVeredicto.add(clave);
      }
    }
    // En pausa, fuera de servicio o sin conexión, al volver se mira de nuevo.
    if (!hayDatos || fuera || enPausa) this.deAnticipados.delete(estacion.id);

    if (!apagada("reinicio") && hayDatos) {
      evaluadas.add("reinicio");
      const motivo = estado.diagnostico ? REINICIOS_QUE_ALERTAN[estado.diagnostico.motivo_reinicio] : undefined;
      // Activa mientras la estación lleve poco en marcha desde ese reinicio; se resuelve
      // sola cuando aguanta `reinicioMs` sin volver a caer.
      if (motivo && estado.uptime_s * 1000 < this.config.reinicioMs!) {
        condiciones.push({
          regla: "reinicio",
          clave: "",
          gravedad: "grave",
          titulo: `reinicio por ${estado.diagnostico!.motivo_reinicio === "perro_guardian" ? "perro guardián" : "caída de tensión"}`,
          mensaje: `La estación se ha reiniciado por ${motivo}`,
          desde: ahora - estado.uptime_s * 1000,
        });
      }
    }

    // Sale del registro de eventos, como tiempo_maximo: se evalúa aunque no responda (una
    // placa que se reinicia sin parar puede no llegar a contestar) y fuera de servicio.
    if (!apagada("reinicios_repetidos")) {
      evaluadas.add("reinicios_repetidos");
      const desde_s = Math.floor((ahora - VENTANA_REINICIOS_MS) / 1000);
      const fila = db
        .prepare("SELECT COUNT(*) AS n, MIN(ts) AS desde FROM eventos WHERE estacion_id = ? AND tipo = 'reinicio' AND ts > ?")
        .get(estacion.id, desde_s) as { n: number; desde: number | null };
      const veces = Number(fila.n);
      if (veces > this.config.reiniciosVeces!) {
        condiciones.push({
          regla: "reinicios_repetidos",
          clave: "",
          gravedad: "aviso",
          titulo: "se reinicia una y otra vez",
          mensaje: `La estación ha arrancado ${veces} veces en ${duracion(VENTANA_REINICIOS_MS)}: revisa la fuente, el cableado y los eventos de reinicio`,
          desde: fila.desde === null ? undefined : fila.desde * 1000,
        });
      }
    }

    // Anomalías. Los dos sensores miden la misma caja: si sus temperaturas se separan, uno
    // de los dos miente. La humedad no se compara: el SCD40 mide mal por encima del 90 %.
    if (!apagada("sensores_discrepan") && hayDatos) {
      const { sht45, scd40 } = estado.sensores;
      // Con uno de los dos caído no hay con qué comparar: sin veredicto.
      if (sht45.ok && scd40.ok && sht45.temperatura_c !== null && scd40.temperatura_c !== null) {
        evaluadas.add("sensores_discrepan");
        const diferencia = Math.abs(sht45.temperatura_c - scd40.temperatura_c);
        if (diferencia > DISCREPANCIA_MAXIMA_C) {
          condiciones.push({
            regla: "sensores_discrepan",
            clave: "",
            gravedad: "aviso",
            titulo: "los dos sensores discrepan en la temperatura",
            mensaje: `El SHT45 da ${n(sht45.temperatura_c, 1)} °C y el SCD40 ${n(scd40.temperatura_c, 1)} °C: se llevan ${n(diferencia, 1)} °C, más de ${n(DISCREPANCIA_MAXIMA_C, 0)} °C`,
          });
        }
      }
    }

    // El principal y el segundo sensor de clima, si el segundo está dentro de la caja (el de
    // fuera mide otro aire). Sin segundo sensor no hay nada que comparar y lo activo se resuelve.
    // En la caja que frena con ellos, la grave (`clima_en_desacuerdo`) en vez del aviso.
    if (!apagada("clima_discrepa") && hayDatos) {
      const segundo = estado.sensores.clima_2;
      if (!segundo || segundo.sitio !== "caja") {
        evaluadas.add("clima_discrepa");
        evaluadas.add("clima_en_desacuerdo");
      } else {
        const veredicto = this.climaDiscrepa(db, estacion.id, estado, segundo, ahora);
        if (veredicto !== null) {
          evaluadas.add("clima_discrepa");
          evaluadas.add("clima_en_desacuerdo");
          condiciones.push(...veredicto);
        }
      }
    }

    if (!apagada("wifi_debil") && hayDatos && estado.wifi_rssi_dbm !== null) {
      evaluadas.add("wifi_debil");
      if (estado.wifi_rssi_dbm < WIFI_DEBIL_DBM) {
        condiciones.push({
          regla: "wifi_debil",
          clave: "",
          gravedad: "aviso",
          titulo: "señal WiFi débil",
          mensaje: `La señal WiFi es de ${n(estado.wifi_rssi_dbm, 0)} dBm, por debajo de ${n(WIFI_DEBIL_DBM, 0)} dBm: la estación puede perder la conexión`,
        });
      }
    }

    // El micelio genera calor al colonizar: el sustrato puede pasarse de temperatura con el
    // aire de la caja en consigna. Fuera de servicio no hay cultivo que vigilar. Sin sonda,
    // o con la sonda caída (eso es un fallo de sensor), no hay veredicto.
    if (!apagada("sustrato_caliente") && fuera) {
      evaluadas.add("sustrato_caliente");
    } else if (!apagada("sustrato_caliente") && hayDatos) {
      const sustrato_c = temperaturaSustrato(estado);
      if (sustrato_c !== null) {
        evaluadas.add("sustrato_caliente");
        if (sustrato_c > this.config.sustratoC) {
          const aire_c = estado.control.temperatura_c;
          condiciones.push({
            regla: "sustrato_caliente",
            clave: "",
            gravedad: "aviso",
            titulo: "sustrato demasiado caliente",
            mensaje:
              `El sustrato está a ${n(sustrato_c, 1)} °C, por encima de ${n(this.config.sustratoC, 1)} °C` +
              (aire_c === null ? "" : ` (el aire de la caja, a ${n(aire_c, 1)} °C)`) +
              ": baja la temperatura de la caja; si son setas, el micelio se calienta al colonizar: separa los bloques",
          });
        }
      }
    }

    // Lo que se mide frente a lo que la placa dice que tiene encendido. Sin sensor de luz, sin
    // ninguna luz montada o fuera de servicio, lo activo se resuelve; con el sensor caído (eso es
    // un fallo de sensor) o en una pausa (la caja está abierta), sin veredicto.
    for (const regla of ["luz_no_medida", "luz_inesperada"] as const) {
      if (apagada(regla) || !hayDatos) continue;
      const luz = luzFrenteASalidas(estado, this.config.luzLux);
      if (fuera || luz === "no_aplica") {
        evaluadas.add(regla);
      } else if (luz?.regla === regla) {
        evaluadas.add(regla);
        if (!luz.discrepa) continue;
        const luces = luz.salidas.map(nombreSalida).join(", ");
        const noMedida = regla === "luz_no_medida";
        condiciones.push({
          regla,
          clave: "",
          gravedad: "aviso",
          titulo: noMedida ? "la luz está encendida y no se mide luz" : "se mide luz con la luz apagada",
          mensaje: noMedida
            ? `La luz debería estar encendida (${luces}) y el sensor solo mide ${n(luz.lux, 0)} lx: revisa el foco, su cable, su relé y que nada tape el sensor`
            : `La luz debería estar apagada (${luces}) y el sensor mide ${n(luz.lux, 0)} lx: revisa si el relé se ha quedado pegado o si entra luz de fuera`,
        });
      }
    }

    // Toca regar a mano. Fuera de servicio, o sin sonda (o sin calibrar), lo activo se resuelve.
    if (!apagada("suelo_seco") && hayDatos) {
      evaluadas.add("suelo_seco");
      for (const id of fuera ? [] : IDS_SONDAS_SUELO) {
        const sonda = estado.sensores[id];
        if (!sonda?.calibrada) continue;
        const pct = humedadSueloMedida(estado, id);
        if (pct !== null && pct < this.config.sueloPct) {
          const cual = estado.sensores.suelo_1 && estado.sensores.suelo_2 ? ` de la sonda ${id === "suelo_1" ? 1 : 2}` : "";
          condiciones.push({
            regla: "suelo_seco",
            clave: id,
            gravedad: "aviso",
            titulo: `suelo seco${cual}: toca regar`,
            mensaje: `La humedad del suelo${cual} es del ${n(pct, 0)} %, por debajo del ${n(this.config.sueloPct, 0)} %: ${estado.riego && estado.riego.modo !== "apagado" ? "mira por qué no la ha regado la bomba" : "riega a mano"}`,
          });
        } else if (pct === null || pct < this.config.sueloPct + REARME_SUELO_PCT) {
          sinVeredicto.add(`suelo_seco|${id}`);
        }
      }
    }

    if (hayDatos) {
      for (const regla of ["agua_fuera", "agua_sin_calibrar"] as const) if (!apagada(regla)) evaluadas.add(regla);
      const sondas = fuera ? [] : IDS_SONDAS_AGUA.filter((id) => estado.sensores[id]);
      const deFase = sondas.length > 0 && this.config.aguaMs !== null ? franjaDeCaja(estacion.id, Math.floor(ahora / 1000), db) : null;
      for (const id of sondas) {
        const { ok, puntos_calibracion } = estado.sensores[id]!;
        const nombre = nombreSondaAgua(id).replace("Sonda", "sonda");
        if (this.config.aguaSinCalibrarMs !== null) {
          if (puntos_calibracion === null || !ok) sinVeredicto.add(`agua_sin_calibrar|${id}`);
          else if (puntos_calibracion === 0) {
            condiciones.push({
              regla: "agua_sin_calibrar",
              clave: id,
              gravedad: "aviso",
              titulo: `${nombre} sin calibrar`,
              mensaje: `La ${nombre} no tiene ningún punto calibrado y lo que mide no vale: calíbrala en «Mantenimiento»`,
            });
          }
        }
        const franja = deFase?.franja[id];
        if (!deFase || !franja || puntos_calibracion === 0) continue;
        const valor = aguaMedida(estado, id);
        const { titulo, decimales, unidad, regla } = REGISTRO_MAGNITUDES[id];
        if (valor === null) sinVeredicto.add(`agua_fuera|${id}`);
        else if (valor < franja.minimo || valor > franja.maximo) {
          const lado = valor < franja.minimo ? "por debajo" : "por encima";
          const cifra = `${n(valor, decimales)}${unidad ? ` ${unidad}` : ""}`;
          condiciones.push({
            regla: "agua_fuera",
            clave: id,
            gravedad: "aviso",
            titulo: `${id === "ph" ? "pH" : "conductividad"} del agua fuera de su franja`,
            mensaje: `${titulo}: ${cifra}, ${lado} de la franja de «${deFase.perfil}» (${textoFranja(id, franja)})`,
          });
        } else if (valor < franja.minimo + regla.margen || valor > franja.maximo - regla.margen) {
          sinVeredicto.add(`agua_fuera|${id}`);
        }
      }
    }

    // El agua frente al límite crítico de la especie: como el del clima, en pausa se queda como estaba.
    if (!apagada("agua_critica") && hayDatos && (fuera || !enPausa)) {
      evaluadas.add("agua_critica");
      if (!fuera) condiciones.push(...this.aguaCritica(db, estacion.id, estado, ahora, catalogo, sinVeredicto));
    }

    for (const regla of REGLAS_DE_LECTURAS) apagada(regla);
    if (hayDatos) {
      const veredicto = this.anomaliasDeLecturas(db, estacion.id, fuera, ahora);
      for (const regla of veredicto.evaluadas) evaluadas.add(regla);
      condiciones.push(...veredicto.condiciones.filter((c) => !sinPieza.has(c.regla)));
    } else {
      // Desconectada: ni se evalúan ni se resuelven, y al volver se miran de nuevo.
      this.deLecturas.delete(estacion.id);
    }

    // Luz diaria: de los días guardados, con o sin conexión.
    if (!apagada("dli_fuera")) {
      evaluadas.add("dli_fuera");
      if (!fuera) condiciones.push(...this.luzDiariaFuera(db, estacion.id, ahora, catalogo, sinVeredicto));
    }

    // Mantenimiento: del uso guardado y de la fecha, con o sin conexión.
    evaluadas.add("mantenimiento");
    condiciones.push(...this.mantenimientoVencido(db, estacion.id, estado ? piezasDeLaCaja(estado) : piezasDeEstacion(estacion.id, db), ahora));

    const activas = db
      .prepare("SELECT * FROM alertas WHERE estacion_id = ? AND estado = 'activa'")
      .all(estacion.id) as unknown as Alerta[];
    const prefijo = `${estacion.id}|`;
    const cumplidas = new Set<string>();
    const ahora_s = Math.floor(ahora / 1000);

    // «No avisar más de esto en esta caja»: sus condiciones no cuentan, y la regla se da por
    // evaluada (aunque no haya datos) para que lo que hubiera activo se resuelva solo.
    const calladas = new Set<string>(reglasCalladas(estacion.id, db).map((c) => c.regla));
    for (const regla of calladas) {
      evaluadas.add(regla);
      this.calladas.set(`${prefijo}${regla}`, Infinity);
    }
    // Al volver a avisar, la espera empieza de cero: desde esta vuelta.
    for (const [clave, desde] of this.calladas) {
      if (clave.startsWith(prefijo) && desde === Infinity && !calladas.has(clave.slice(prefijo.length))) this.calladas.set(clave, ahora);
    }
    const queCuentan = calladas.size > 0 ? condiciones.filter((c) => !calladas.has(c.regla)) : condiciones;
    const reglasCumplidas = new Set<string>();
    /** Magnitudes con su límite crítico activo, al empezar la vuelta o desde esta. */
    const enCritico = new Set<string>();
    /** Las claves enteras: su aviso anticipado queda sustituido. */
    const clavesEnCritico = new Set<string>();
    const apuntarCritico = (a: Pick<Alerta, "regla" | "clave">) => {
      if (a.regla !== "limite_critico") return;
      enCritico.add(a.clave.split(":")[0]);
      clavesEnCritico.add(a.clave);
    };
    const sustituida = (a: { regla: string; clave: string }) => a.regla === "limite_cerca" && clavesEnCritico.has(a.clave);
    activas.forEach(apuntarCritico);

    for (const c of queCuentan) {
      const clave = `${prefijo}${c.regla}|${c.clave}`;
      cumplidas.add(clave);
      reglasCumplidas.add(`${prefijo}${c.regla}`);
      const desde = Math.min(
        ahora,
        Math.max(c.desde ?? this.pendientes.get(clave) ?? ahora, this.calladas.get(`${prefijo}${c.regla}`) ?? -Infinity),
      );
      this.pendientes.set(clave, desde);
      const activa = activas.find((a) => a.regla === c.regla && a.clave === c.clave);
      if (activa) {
        this.mensajes.set(activa.id, c.mensaje);
        continue;
      }
      if (ahora - desde < (c.esperaMs ?? this.espera(c.regla)!)) continue;
      // Su magnitud ya tiene la grave: la de consigna no nace mientras dure.
      if (enCritico.has(c.regla) || sustituida(c)) continue;
      apuntarCritico(c);
      db.prepare(
        `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en,
                              aviso_pendiente, aviso_desde)
         SELECT id, ?, ?, 'activa', ?, ?, ?, ?, ?, 'activada', ? FROM estaciones WHERE id = ?`,
      ).run(c.regla, c.clave, c.gravedad, c.titulo, c.mensaje, Math.floor(desde / 1000), ahora_s, ahora_s, estacion.id);
      avisarCambio({ tipo: "alerta", estacion: estacion.id });
    }

    for (const a of activas) {
      // La anticipada, en cuanto está la crítica, diga lo que diga su veredicto.
      if (!sustituida(a)) {
        if (!evaluadas.has(a.regla) || cumplidas.has(`${prefijo}${a.regla}|${a.clave}`)) continue;
        if (sinVeredicto.has(`${a.regla}|${a.clave}`) && !calladas.has(a.regla)) continue;
      }
      // Resuelta a la vez que la crítica de su magnitud, o con ella aún activa: no manda otro mensaje.
      const callar = enCritico.has(a.regla) || sustituida(a);
      db.prepare(
        `UPDATE alertas SET estado = 'resuelta', resuelta_en = ?, aviso_pendiente = ?, aviso_desde = ?,
                            canales_hechos = NULL, pospuesta_hasta = NULL, pospuesta_en = NULL, silenciada = 0
          WHERE id = ?`,
      ).run(ahora_s, callar ? null : "resuelta", callar ? null : ahora_s, a.id);
      this.mensajes.delete(a.id);
      avisarCambio({ tipo: "alerta", estacion: estacion.id });
    }

    // El mensaje de consigna que aún esperaba a salir cuando salta la crítica de su magnitud se da
    // por hecho: sale solo el grave.
    for (const magnitud of enCritico) {
      db.prepare(
        `UPDATE alertas SET aviso_pendiente = NULL, aviso_desde = NULL, canales_hechos = NULL, notificada_en = ?
          WHERE estacion_id = ? AND regla = ? AND estado = 'activa' AND aviso_pendiente IS NOT NULL`,
      ).run(ahora_s, estacion.id, magnitud);
    }

    // Lo que ya no se cumple, o de lo que no hay datos (estación caída), empieza de cero. La espera
    // del límite crítico (el del clima y el del agua), si no hay veredicto, se queda como estaba: se le suma lo que ha pasado.
    const transcurrido = Math.max(0, ahora - (this.ultimaVuelta.get(estacion.id) ?? ahora));
    this.ultimaVuelta.set(estacion.id, ahora);
    for (const [clave, desde] of this.pendientes) {
      if (!clave.startsWith(prefijo) || cumplidas.has(clave)) continue;
      const suya = clave.slice(prefijo.length);
      const conAguante = (["limite_critico", "agua_critica"] as const).find((r) => suya.startsWith(`${r}|`));
      const enEspera = conAguante !== undefined && (!evaluadas.has(conAguante) || sinVeredicto.has(suya));
      if (enEspera) this.pendientes.set(clave, desde + transcurrido);
      else this.pendientes.delete(clave);
    }
    // Lo mismo con el «desde» de una regla que se volvió a avisar: vale mientras se cumpla.
    for (const [clave, desde] of this.calladas) {
      if (clave.startsWith(prefijo) && desde !== Infinity && !reglasCumplidas.has(clave)) this.calladas.delete(clave);
    }
  }

  // ---------------------------------------------------------- notificación

  /**
   * Entrega los avisos pendientes (activación, recordatorio, resolución) por cada canal.
   * Un canal que falla no impide los demás; lo suyo se reintenta en la siguiente vuelta
   * y, si sigue fallando, cada vez más espaciado. Las alertas iguales de varias cajas esperan
   * a la ventana y salen juntas. No lanza y no se solapa consigo misma.
   */
  despachar(ahora: number = this.ahora()): Promise<void> {
    this.enCurso ??= this.despacharAhora(ahora)
      .catch((e: unknown) => console.error(`[setops] Alertas: fallo al notificar: ${(e as Error).message}`))
      .finally(() => {
        this.enCurso = null;
      });
    return this.enCurso;
  }

  private async despacharAhora(ahora: number): Promise<void> {
    const db = this.db();
    const ahora_s = Math.floor(ahora / 1000);

    // `co2_peligroso` se recuerda aunque los recordatorios estén apagados, y cada 6 h como mucho.
    const cadaPeligro = Math.min(this.config.repetirMs ?? Infinity, ALERTAS_POR_DEFECTO.repetirMs!);
    const viejas = db
      .prepare(
        `SELECT id FROM alertas
          WHERE estado = 'activa' AND aviso_pendiente IS NULL AND notificada_en IS NOT NULL
            AND notificada_en <= CASE regla WHEN 'co2_peligroso' THEN ? ELSE ? END
            -- Pospuesta y silenciada: el recordatorio espera a que venza el plazo.
            AND NOT (silenciada = 1 AND pospuesta_hasta IS NOT NULL AND pospuesta_hasta > ?)
            -- La de consigna, mientras la crítica de su magnitud siga activa: ya se recuerda esa.
            AND NOT EXISTS (SELECT 1 FROM alertas c WHERE c.estacion_id = alertas.estacion_id AND c.estado = 'activa'
                               AND c.regla = 'limite_critico' AND c.clave LIKE alertas.regla || ':%')`,
      )
      .all(
        Math.floor((ahora - cadaPeligro) / 1000),
        this.config.repetirMs === null ? -1 : Math.floor((ahora - this.config.repetirMs) / 1000),
        ahora_s,
      ) as { id: number }[];
    for (const { id } of viejas) {
      db.prepare(
        `UPDATE alertas SET aviso_pendiente = 'recordatorio', aviso_desde = ?, canales_hechos = NULL,
                            mensaje = COALESCE(?, mensaje)
          WHERE id = ?`,
      ).run(ahora_s, this.mensajes.get(id) ?? null, id);
    }
    // Pospuesta mientras su recordatorio esperaba a salir: se retira, y vuelve al vencer el plazo.
    db.prepare(
      `UPDATE alertas SET aviso_pendiente = NULL, aviso_desde = NULL
        WHERE aviso_pendiente = 'recordatorio' AND canales_hechos IS NULL
          AND silenciada = 1 AND pospuesta_hasta IS NOT NULL AND pospuesta_hasta > ?`,
    ).run(ahora_s);

    const filas = db
      .prepare(
        `SELECT a.*, e.nombre AS estacion_nombre, e.mac AS estacion_mac, e.direccion AS estacion_direccion
           FROM alertas a JOIN estaciones e ON e.id = a.estacion_id
          WHERE a.aviso_pendiente IS NOT NULL ORDER BY a.id`,
      )
      .all() as unknown as FilaPendiente[];

    const cerrar = db.prepare(
      `UPDATE alertas SET aviso_pendiente = NULL, aviso_desde = NULL, canales_hechos = NULL, notificada_en = ?
        WHERE id = ? AND aviso_pendiente = ?`,
    );
    const apuntar = db.prepare("UPDATE alertas SET canales_hechos = ? WHERE id = ? AND aviso_pendiente = ?");
    const pendientes: { fila: FilaPendiente; hechos: Set<string> }[] = [];

    for (const fila of filas) {
      const tipo = fila.aviso_pendiente!;
      // Sin canales no sale ninguna petición: el aviso se da por hecho y la alerta se ve en la web.
      if (this.canales_.length === 0) {
        cerrar.run(ahora_s, fila.id, tipo);
        continue;
      }
      const hechos = new Set(leerLista(fila.canales_hechos));
      if (ahora - (fila.aviso_desde ?? ahora_s) * 1000 > CADUCIDAD_AVISO_MS) {
        console.error(
          `[setops] Alertas: se abandona el aviso «${tipo}» de la alerta ${fila.id} tras ${duracion(CADUCIDAD_AVISO_MS)} sin poder entregarlo.`,
        );
        const sinEntregar = this.canales_.map((c) => c.nombre).filter((c) => !hechos.has(c));
        anotarSucesoWeb(
          {
            tipo: "aviso_abandonado",
            gravedad: "grave",
            mensaje:
              `Se abandona el aviso «${tipo}» de «${fila.estacion_nombre}: ${fila.titulo}» tras ${duracion(CADUCIDAD_AVISO_MS)} ` +
              `sin poder entregarlo por ${sinEntregar.join(", ")}`,
            datos: { alerta: fila.id, aviso: tipo, canales: sinEntregar },
          },
          ahora_s,
          db,
        );
        cerrar.run(ahora_s, fila.id, tipo);
        continue;
      }
      pendientes.push({ fila, hechos });
    }

    // Todos los canales a la vez: uno lento no retrasa a los demás.
    await Promise.all(
      this.canales_.map((canal) => {
        const faltan = pendientes.filter((p) => !p.hechos.has(canal.nombre));
        const hechosDe = new Map(faltan.map((p) => [p.fila.id, p.hechos]));
        return this.despacharCanal(canal, faltan.map((p) => p.fila), ahora, (entregadas) => {
          for (const fila of entregadas) {
            const hechos = hechosDe.get(fila.id)!.add(canal.nombre);
            const lista = JSON.stringify(this.canales_.map((c) => c.nombre).filter((c) => hechos.has(c)));
            // Si mientras tanto la alerta ha cambiado (se ha resuelto), esto no toca su aviso nuevo.
            apuntar.run(lista, fila.id, fila.aviso_pendiente);
            if (this.canales_.every((c) => hechos.has(c.nombre))) cerrar.run(ahora_s, fila.id, fila.aviso_pendiente);
          }
        });
      }),
    );
  }

  /**
   * Lo pendiente de un canal, agrupado y hasta su tope por hora. Deja de insistir en esta vuelta
   * al primer fallo. `entregadas` recibe las alertas de cada mensaje que ha salido.
   */
  private async despacharCanal(
    canal: Canal,
    filas: FilaPendiente[],
    ahora: number,
    entregadas: (filas: FilaPendiente[]) => void,
  ): Promise<void> {
    const reintento = this.reintentos.get(canal.nombre);
    if (reintento && ahora < reintento.proximo) return;
    const db = this.db();
    const ahora_s = Math.floor(ahora / 1000);
    const tope = this.config.topeHora;
    const sinHueco: GrupoAvisos[] = [];

    for (const grupo of gruposQueTocan(filas, this.config.agruparMs, ahora)) {
      if (!grupo.urgente && tope !== null && enviosDeLaHora(canal.nombre, ahora_s, db).mensajes.length >= tope) {
        sinHueco.push(grupo);
        continue;
      }
      if (!(await this.enviar(canal, componerGrupo(grupo, ahora, db, componer)))) return;
      apuntarEnvio(canal.nombre, "mensaje", ahora_s, db);
      entregadas(grupo.filas);
    }

    // Un solo «Hay N avisos más» por hora; lo que llegue después espera a que haya hueco.
    if (sinHueco.length === 0 || tope === null || enviosDeLaHora(canal.nombre, ahora_s, db).tope_en !== null) return;
    if (!(await this.enviar(canal, componerTope(sinHueco, tope, ahora, db)))) return;
    apuntarEnvio(canal.nombre, "tope", ahora_s, db);
    entregadas(sinHueco.flatMap((g) => g.filas));
  }

  /** Envía por un canal. Devuelve si ha ido bien; si no, lo registra y espacia el reintento. */
  private async enviar(canal: Canal, notificacion: Notificacion): Promise<boolean> {
    try {
      await canal.enviar(notificacion, { fetch: this.fetch_, timeoutMs: this.timeoutMs });
      this.reintentos.delete(canal.nombre);
      const ahora = this.ahora();
      const antes = this.salud.get(canal.nombre);
      if (antes && antes.fallos > 0 && antes.fallandoDesde !== null) {
        anotarSucesoWeb(
          {
            tipo: "canal_recuperado",
            gravedad: "info",
            mensaje: `El canal ${canal.nombre} vuelve a entregar los avisos tras ${duracion(ahora - antes.fallandoDesde)} fallando (${antes.fallos} ${antes.fallos === 1 ? "intento fallido" : "intentos fallidos"})`,
            datos: { canal: canal.nombre, fallos: antes.fallos },
          },
          Math.floor(ahora / 1000),
          this.db(),
        );
      }
      this.salud.set(canal.nombre, { canal: canal.nombre, ultimoOk: ahora, fallos: 0, fallandoDesde: null, error: null });
      return true;
    } catch (e) {
      const ahora = this.ahora();
      const error = describirErrorCanal(e, this.timeoutMs);
      const fallos = (this.reintentos.get(canal.nombre)?.fallos ?? 0) + 1;
      // El primer reintento, en la siguiente vuelta; después 30 s, 1 min, 2 min… hasta 10 min.
      const espera = fallos === 1 ? 0 : Math.min(30_000 * 2 ** (fallos - 2), REINTENTO_MAXIMO_MS);
      this.reintentos.set(canal.nombre, { fallos, proximo: ahora + espera });
      const antes = this.salud.get(canal.nombre);
      this.salud.set(canal.nombre, {
        canal: canal.nombre,
        ultimoOk: antes?.ultimoOk ?? null,
        fallos,
        fallandoDesde: fallos === 1 ? ahora : (antes?.fallandoDesde ?? ahora),
        error,
      });
      // En la actividad, solo el primero de cada racha: los reintentos van al registro.
      if (fallos === 1) {
        anotarSucesoWeb(
          {
            tipo: "canal_fallo",
            gravedad: "aviso",
            mensaje: `El canal ${canal.nombre} no entrega los avisos: ${error}`,
            datos: { canal: canal.nombre, error },
          },
          Math.floor(ahora / 1000),
          this.db(),
        );
      }
      console.error(
        `[setops] Alertas: no se ha podido notificar por ${canal.nombre} (intento ${fallos}): ${error}. ` +
          (espera === 0 ? "Se reintenta en la siguiente vuelta." : `Se reintenta en ${duracion(espera)}.`),
      );
      return false;
    }
  }

  /** «Enviar notificación de prueba»: un mensaje por cada canal configurado, sin reintentos. */
  async probar(ahora: number = this.ahora()): Promise<ResultadoPrueba[]> {
    const notificacion: Notificacion = {
      tipo: "prueba",
      gravedad: "aviso",
      titulo: "setops: notificación de prueba",
      mensaje: "Si lees esto, este canal de alertas de setops funciona.",
      ts: new Date(ahora).toISOString(),
      alerta: null,
      estacion: null,
    };
    return Promise.all(
      this.canales_.map(async (canal) => {
        try {
          await canal.enviar(notificacion, { fetch: this.fetch_, timeoutMs: this.timeoutMs });
          return { canal: canal.nombre, ok: true, error: null };
        } catch (e) {
          const error = describirErrorCanal(e, this.timeoutMs);
          console.error(`[setops] Alertas: la notificación de prueba por ${canal.nombre} ha fallado: ${error}`);
          return { canal: canal.nombre, ok: false, error };
        }
      }),
    );
  }
}

function leerLista(json: string | null): string[] {
  try {
    const v: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Título y texto de un aviso de una alerta. */
function componer(fila: FilaPendiente, tipo: TipoAviso, ahora: number): Notificacion {
  let titulo = `${fila.estacion_nombre}: ${fila.titulo}`;
  let mensaje = `${fila.mensaje}.`;
  if (tipo === "recordatorio") {
    titulo = `${fila.estacion_nombre}: sigue — ${fila.titulo}`;
    mensaje = `${fila.mensaje}. Sigue así desde hace ${haceCuanto(fila.desde, ahora)}.`;
  } else if (tipo === "resuelta") {
    titulo = `${fila.estacion_nombre}: resuelto — ${fila.titulo}`;
    mensaje = `Vuelve a la normalidad tras ${duracion(((fila.resuelta_en ?? fila.desde) - fila.desde) * 1000)}. Era: ${fila.mensaje}.`;
  }
  const iso = (s: number | null) => (s === null ? null : new Date(s * 1000).toISOString());
  return {
    tipo,
    gravedad: fila.gravedad,
    titulo,
    mensaje,
    ts: new Date(ahora).toISOString(),
    alerta: {
      id: fila.id,
      regla: fila.regla,
      clave: fila.clave,
      estado: fila.estado,
      desde: iso(fila.desde)!,
      activada_en: iso(fila.activada_en)!,
      resuelta_en: iso(fila.resuelta_en),
    },
    estacion: {
      id: fila.estacion_id,
      nombre: fila.estacion_nombre,
      mac: fila.estacion_mac,
      direccion: fila.estacion_direccion,
    },
  };
}

// ------------------------------------------------------------ lectura

/** Alertas activas, de una estación o de todas, de la más antigua a la más nueva. */
export function alertasActivas(estacionId?: number, db: DatabaseSync = dbCompartida()): Alerta[] {
  return (
    estacionId === undefined
      ? db.prepare("SELECT * FROM alertas WHERE estado = 'activa' ORDER BY activada_en, id").all()
      : db.prepare("SELECT * FROM alertas WHERE estado = 'activa' AND estacion_id = ? ORDER BY activada_en, id").all(estacionId)
  ) as unknown as Alerta[];
}

/** ¿Está pospuesta ahora mismo? (`ahora_s`, segundos Unix). */
export function estaPospuesta(a: Pick<Alerta, "estado" | "pospuesta_hasta">, ahora_s: number): boolean {
  return a.estado === "activa" && a.pospuesta_hasta !== null && a.pospuesta_hasta > ahora_s;
}

/**
 * Los mantenimientos cuya alerta está pospuesta ahora (la clave de una alerta de mantenimiento
 * es su tipo), con la hora a la que vuelve (segundos Unix). Lo vencido de esos tipos no se
 * pinta como aviso en «Ahora» ni marca la pestaña «Mantenimiento» hasta que venza el plazo.
 */
export function mantenimientosPospuestos(
  alertas: Pick<Alerta, "regla" | "clave" | "estado" | "pospuesta_hasta">[],
  ahora_s: number,
): Partial<Record<TipoMantenimiento, number>> {
  const pospuestos: Partial<Record<TipoMantenimiento, number>> = {};
  for (const a of alertas) {
    if (a.regla === "mantenimiento" && esTipoMantenimiento(a.clave) && estaPospuesta(a, ahora_s)) pospuestos[a.clave] = a.pospuesta_hasta!;
  }
  return pospuestos;
}

/**
 * Alertas activas que no están pospuestas: las que cuentan en la insignia de la barra, en
 * «Qué toca ahora» y en las tarjetas de las cajas. Las pospuestas siguen en el centro de
 * alertas (/actividad/alertas) y vuelven aquí solas al vencer su plazo.
 */
export function alertasPendientes(estacionId?: number, ahora: number = Date.now(), db: DatabaseSync = dbCompartida()): Alerta[] {
  const ahora_s = Math.floor(ahora / 1000);
  return alertasActivas(estacionId, db).filter((a) => !estaPospuesta(a, ahora_s));
}

/** Alertas agrupadas por su caja, en el orden en que venían. Una caja sin ninguna no está en el mapa. */
export function alertasPorCaja(alertas: readonly Alerta[]): Map<number, Alerta[]> {
  const porCaja = new Map<number, Alerta[]>();
  for (const a of alertas) {
    const lista = porCaja.get(a.estacion_id);
    if (lista) lista.push(a);
    else porCaja.set(a.estacion_id, [a]);
  }
  return porCaja;
}

/** Las últimas alertas ya resueltas de una estación, de la más nueva a la más vieja. */
export function alertasResueltas(estacionId: number, limite = 10, db: DatabaseSync = dbCompartida()): Alerta[] {
  return db
    .prepare("SELECT * FROM alertas WHERE estado = 'resuelta' AND estacion_id = ? ORDER BY resuelta_en DESC, id DESC LIMIT ?")
    .all(estacionId, limite) as unknown as Alerta[];
}

const global_ = globalThis as unknown as { __setopsAlertas?: MotorAlertas };

/** Motor compartido del proceso. Al crearlo dice qué canales hay, sin sus valores. */
export function motorAlertas(): MotorAlertas {
  if (!global_.__setopsAlertas) {
    const motor = new MotorAlertas();
    global_.__setopsAlertas = motor;
    for (const aviso of motor.avisos) console.warn(`[setops] Alertas: ${aviso}`);
    const canales = motor.canales();
    console.info(
      canales.length > 0
        ? `[setops] Alertas: se notifican por ${canales.join(", ")}.`
        : "[setops] Alertas: ningún canal de notificación configurado; se ven solo en la web.",
    );
  }
  return global_.__setopsAlertas;
}
