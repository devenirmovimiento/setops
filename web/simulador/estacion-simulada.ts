// Estación simulada: imita el firmware (lazo de control y salvaguardas) con una física
// de juguete y sirve la API de docs/api.md. Sirve para desarrollar la web sin hardware.
// No es el firmware: si el comportamiento real cambia, el contrato manda (docs/api.md).

import {
  CLIMA_2_DE_FABRICA,
  DIRECCIONES_CLIMA,
  MODELO_CLIMA_DE_FABRICA,
  direccionesClima2,
  nombreModelo,
  textoDireccionesClima2,
  type ModeloClima,
  type ModeloClima2,
  type SitioClima,
} from "../src/lib/api-estacion/modelos-sensor";
import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AJUSTES_DE_FABRICA,
  combinarYValidarAjustes,
  corregirSht45,
  corregirSustrato,
  leerSalidasActivasBajo,
  mismasSalidas,
  sinCorreccionSht45,
  sinCorreccionSustrato,
  sinCorreccionClima2,
  sinLugarSonda,
  sinPolaridad,
  sinPotenciaVentilador,
  sinAutoajuste,
  sinSensorDeposito,
  sinSondaSustrato,
} from "../src/lib/api-estacion/ajustes";
import {
  admitePwm,
  combinarComposicion,
  composicionDeArranque,
  composicionParaGuardar,
  conmutadoresSinDeclarar,
  leerComposicionGuardada,
  mismaComposicion,
  combinarModelo,
  funcionRegulable,
  SIN_SONDAS_SUELO,
  type PinesSuelo,
  leerModeloGuardado,
  errorClima2,
  modeloAJson,
  modeloDeFabrica,
  modeloParaGuardar,
  mismoModelo,
  salidaConPwm,
  MAX_PWM,
  pinesLibres,
  PINES_SOLO_ENTRADA,
  aparcarAusentes,
  fijaAusente,
  llevaScd40,
  validarModelo,
  type ModeloComposicion,
  type SalidaModelo,
} from "../src/lib/api-estacion/composicion";
import { CONSIGNAS_DE_FABRICA, combinarYValidar, maximoDe, minimoCo2, objetivoPorVpd, porVpd, regula, sinLazos, sinMaximos, sinMinimoCo2, sinRafagas, sinVpd } from "../src/lib/api-estacion/consignas";
import { MOTIVO_SIN_REGULAR, consignasParaAnterior } from "./lazos-apagables";
import { CorteDeLuz, FOCO_C_POR_S, LUZ_C_POR_S, conLuzRegulable, repartirLuces, repartirPotencias } from "./luz-regulable";
import { BAJADA_MINIMA, VigilanteMaximo } from "./maximos-clima";
import { AireExterior } from "./aire-exterior";
import { DesacuerdoClima } from "./desacuerdo-clima";

/** Constante de tiempo del suavizado de la temperatura con la que se traduce el VPD (`VPD_SUAVIZADO_S` del firmware). */
export const VPD_SUAVIZADO_S = 300;
import { AguaSimulada, DIRECCIONES_AGUA } from "./agua";
import { leerCalibracionAgua } from "../src/lib/api-estacion/agua";
import { SONDA_SIMULADA, SueloSimulado } from "./suelo";
import { IDS_SONDAS_SUELO, combinarCalibraciones, type CalibracionesSuelo } from "../src/lib/api-estacion/suelo";
import {
  CAPACIDAD_RAFAGAS_CAJA,
  RAFAGA_CAJA_DE_FABRICA,
  apartarRafagaCaja,
  combinarRafagaCaja,
  migrarRafagaCaja,
  pausaAdmiteReposo,
  rafagaAntigua,
  type RafagaCaja,
} from "./rafagas-caja";
import {
  CAMPOS_HISTORIAL,
  CAMPOS_CLIMA_2,
  CAPACIDAD_HISTORIAL,
  PERIODO_HISTORIAL_S,
  validarConsultaHistorial,
} from "../src/lib/api-estacion/historial";
import { AutoajusteRafaga, REPOSO_AUTO_S } from "./autoajuste";
import { brilloLuzPct, CICLO_DE_FABRICA, combinarFunciones, extraDeLaPlaca, FUNCIONES_DE_FABRICA, luzDentro, luzDeSalida, tramoDeLaPlaca } from "../src/lib/api-estacion/funciones";
import { RelojPared, validarHora } from "../src/lib/api-estacion/hora";
import { AGUA_CONFIRMADA_S, BombaRellenado } from "../src/lib/api-estacion/rellenado";
import { BombaRiego, RANGOS_RIEGO, RIEGO_DE_FABRICA, type EntradasRiego } from "../src/lib/api-estacion/riego";
import { CO2_DE_FABRICA, CO2_TECHO_PPM, DosificadorCo2, PRUEBA_MAXIMA_CO2_S, RANGOS_CO2, type EntradasCo2 } from "../src/lib/api-estacion/co2";
import { FRIO_DE_FABRICA, FRIO_MINIMO_ENCENDIDO_S, FRIO_REPOSO_COMPRESOR_S, FRIO_SUELO_C, HISTERESIS_SUELO_FRIO_C, RANGOS_FRIO } from "../src/lib/api-estacion/frio";
import { RANGOS_SECADO, SECADO_DE_FABRICA, SECADO_REPOSO_COMPRESOR_S } from "../src/lib/api-estacion/secado";
import { validarPausa } from "../src/lib/api-estacion/pausa";
import { validarCuerpoNombre } from "../src/lib/api-estacion/nombre";
import { validarServicio } from "../src/lib/api-estacion/servicio";
import { LUZ_A_MANO_S, validarLuces } from "../src/lib/api-estacion/luces-a-mano";
import { versionDeImagen } from "../src/lib/firmware-fallido";
import { MANUAL_DE_ARRANQUE, validarManual } from "../src/lib/api-estacion/manual";
import { CAMPO_NVS } from "../src/lib/api-estacion/nvs";
import { PRUEBA_APAGADO_S, PRUEBA_ESPERA_S, duracionTotal_s, nivelDe, validarPrueba } from "../src/lib/api-estacion/prueba";
import {
  CAPACIDADES,
  CAPACIDAD_REGISTRO,
  CODIGO_SIN_AGUA,
  CODIGO_SIN_EFECTO,
  CONEXIONES_SENSOR,
  ORIGEN_BUS,
  type CodigoBus,
  FUNCIONES_BASICAS,
  FUNCIONES_FIJAS,
  IDS_ACTUADOR,
  ORIGEN_COMPOSICION,
  type FuncionSalida,
  MOTIVO_FUERA_DE_SERVICIO,
  MOTIVO_MANUAL,
  MOTIVO_PAUSA,
  MOTIVO_PRUEBA,
  MOTIVO_REPOSO,
  MOTIVO_SIN_AGUA,
  MOTIVO_SOBRETEMPERATURA,
  TEMPERATURA_TECHO_MANUAL_C,
  HISTERESIS_TECHO_MANUAL_C,
  MOTIVO_CO2_BAJO,
  MOTIVO_FUERA_DE_HORARIO,
  MOTIVO_HORARIO,
  MOTIVO_EXTERIOR_NO_AYUDA,
  MOTIVO_SENSORES_EN_DESACUERDO,
  MOTIVO_HUMEDAD_ALTA,
  MOTIVO_NIEBLA,
  MOTIVO_MINIMO_COMPRESOR,
  MOTIVO_TEMPERATURA_ALTA,
  MOTIVO_VENTILANDO,
  MOTIVO_CONTINUA,
  MOTIVO_RECIRCULACION,
  MOTIVO_REGANDO,
  MOTIVO_RELLENANDO,
  MOTIVO_SIN_HORA,
  MOTIVO_TOPE_DIARIO,
  CODIGO_SIN_FLOTADOR,
  ORIGEN_HORA,
  ORIGEN_RELLENADO,
  FUNCIONES_CON_CAPACIDAD,
  type FuncionesEstacion,
  ORIGEN_DEPOSITO,
  ORIGEN_SUSTRATO,
  ORIGEN_BH1750,
  ORIGEN_CLIMA_2,
  REFERENCIA_CO2_MAXIMA_PPM,
  REFERENCIA_CO2_MINIMA_PPM,
  type Ajustes,
  type CalibracionCo2,
  type ComposicionEstacion,
  type Conmutador,
  type Consignas,
  type MotivoReinicio,
  type RegistroArranques,
  type EstadoEstacion,
  type FalloSensor,
  type FichaPlaca,
  type PinReservado,
  type SensorPlaca,
  type HistorialEstacion,
  type IdActuador,
  type InfoEstacion,
  type MuestraHistorial,
  type Pausa,
  type Prueba,
  type CambioNombre,
  type CambioLuces,
  type CambioManual,
  type LucesAMano,
  type ModoManual,
  type ErrorNvs,
  type EstadoAutoajuste,
  type EstadoHumedadObjetivo,
  type ModosManual,
  type NvsPlaca,
  type Servicio,
  type SensorId,
  type DetalleError,
  type RecuperacionRed,
} from "../src/lib/api-estacion/tipos";
import {
  COMPOSICION_DE_SECADO,
  SECADO_CONSTANTE_S,
  SECADO_C_POR_S,
  SECADO_DE_ESCENARIO,
  SECADO_SUELO_PCT,
  motivoSecadoApagado,
  repartirHumedad,
} from "./secado";
import { COMPOSICION_DE_FRIO, EXTERIOR_CALUROSO, FRIO_C_POR_S, MAXIMA_CALUROSO_C, motivoFrioApagado, repartirTemperatura } from "./frio";
import { CAUDAL_DE_CO2_L_H, COMPOSICION_DE_CO2, CONSIGNA_CO2, GAS_PPM_S, LUZ_DE_CO2, fallosDeCo2, mensajeSinHora } from "./co2";
import { CAUDAL_RIEGO_ML_S, COMPOSICION_DE_RIEGO, fallosDeRiego } from "./riego";
import {
  AIRE_FRESCO_Y_SECO,
  DEPOSITO_ESCENARIO_ML,
  MAXIMOS_DE_EXTERIOR,
  aplicarEscenario,
  esEscenarioDeCo2,
  esEscenarioDeExterior,
  esEscenarioDeDeriva,
  esEscenarioDeRiego,
  type NombreEscenario,
} from "./escenarios";
import {
  AMBIENTE_CONSTANTE,
  CRECIMIENTO_POR_DEFECTO,
  FUGA_CON_CUPULA,
  FUGA_POR_S,
  CONSUMO_ATOMIZADOR_ML_S,
  DEPOSITO_REALISTA_ML,
  FUGA_JUGUETE_POR_S,
  PRODUCCION_CO2_PPM_S,
  PUERTA_CALOR_POR_S,
  PUERTA_POR_S,
  RETARDO_NIEBLA_S,
  aleatorioConSemilla,
  ambienteEn,
  caudalVentilador,
  pasoRealista,
  flujosPlantas,
  saturacion_g_m3,
  tamanoPlantas,
  type Ambiente,
  type CrecimientoPlantas,
  type NivelMicelio,
  type Plantas,
  type TipoAmbiente,
  type TipoCarga,
  type TipoFisica,
} from "./fisica";

export interface OpcionesSimulador {
  nombre: string;
  /**
   * Sin calentador, como la segunda caja. Es el valor de fábrica de
   * `calentador_instalado`: si hay ajustes guardados en `archivoAjustes`, mandan ellos.
   */
  conCalentador?: boolean;
  /** Sensores que fallan desde el arranque. */
  fallos?: SensorId[];
  /**
   * Bus I²C averiado desde el arranque: no contesta ningún sensor y `fallos` lleva delante
   * el diagnóstico de las líneas con ese código, como en el firmware.
   */
  bus?: CodigoBus | null;
  /**
   * Depósito vacío desde el arranque: los atomizadores no suben la humedad y acaban en
   * `sin_efecto`, como en el firmware.
   */
  sinAgua?: boolean;
  /**
   * El depósito lleva sensor de nivel (flotador): es el valor de fábrica de
   * `deposito_sensor`, y si hay ajustes guardados en `archivoAjustes`, mandan ellos. El
   * flotador lee el agua que ya simula el depósito (`sinAgua`, `rellenar()` y `depositoMl`):
   * sin agua 5 s, los atomizadores se apagan con el motivo `sin_agua`, como en el firmware.
   */
  sensorDeposito?: boolean;
  /**
   * Imita un firmware sin sensor de nivel del depósito: sin la capacidad `deposito`, sin
   * `deposito_sensor` en `/api/ajustes` (un `PUT` con él se rechaza como campo desconocido)
   * y sin `sensores.deposito` en `/api/estado`.
   */
  sinDeposito?: boolean;
  /**
   * Hay una sonda de temperatura en el sustrato (DS18B20): es el valor de fábrica de
   * `sonda_sustrato`, y si hay ajustes guardados en `archivoAjustes`, mandan ellos. La
   * sonda da la temperatura del aire más `sustratoExceso_c` (el calor del micelio).
   */
  sondaSustrato?: boolean;
  /**
   * Imita un firmware sin sonda del sustrato: sin la capacidad `sustrato`, sin
   * `sonda_sustrato` en `/api/ajustes` y sin `sensores.sustrato` en `/api/estado`. También
   * lo hace `sinDeposito`, que imita un firmware todavía anterior.
   */
  sinSustrato?: boolean;
  /**
   * Imita un firmware sin potencia regulable del ventilador: sin la capacidad
   * `ventilador_pwm`, sin `ventilador_potencia_pct` en `/api/ajustes` y con
   * `potencia_pct` siempre a 0 o 100. También lo hacen `sinSustrato` y `sinDeposito`, que
   * imitan firmwares todavía anteriores.
   */
  sinVentiladorPwm?: boolean;
  /**
   * Salidas que se activan a nivel bajo de fábrica (como compilar el firmware con el
   * entorno `esp32dev-reles`): es el valor de `salidas_activas_bajo` si no hay otro
   * guardado en `archivoAjustes`.
   */
  salidasActivasBajo?: IdActuador[];
  /**
   * Imita un firmware que fija la polaridad al compilar: sin la capacidad `polaridad` ni
   * `salidas_activas_bajo` en `/api/ajustes`. También lo hacen `sinVentiladorPwm`,
   * `sinSustrato` y `sinDeposito`, que imitan firmwares todavía anteriores.
   */
  sinPolaridad?: boolean;
  /**
   * Imita un firmware anterior al 0.17.0: sin la capacidad `prueba_fuera_de_servicio`,
   * `POST /api/prueba` responde `409 fuera_de_servicio` con la caja fuera de servicio.
   */
  sinPruebaFuera?: boolean;
  /**
   * Imita un firmware anterior a la nebulización por ráfagas: sin la capacidad `rafagas`,
   * sus consignas no traen `humedad.rafaga_s` ni `humedad.reposo_s` y un `PUT` con ellos
   * se rechaza como campo desconocido.
   */
  sinRafagas?: boolean;
  /** Imita un firmware sin `PUT /api/nombre`: ni la capacidad `nombre` ni la ruta. */
  sinNombre?: boolean;
  /** Imita un firmware anterior al 0.19.0: sin la capacidad `placa` ni `GET /api/placa`. */
  sinPlaca?: boolean;
  /**
   * Imita un firmware anterior al 0.21.0: sin la capacidad `composicion`, sin
   * `GET`/`PUT /api/composicion` ni `salidas.<id>.conmutador` en `GET /api/placa`, y con la
   * regla de antes para el PWM del ventilador (todo lo que no es activo a nivel bajo admite
   * PWM). También lo hacen `sinCorreccionSht45` y los que imitan firmwares aún anteriores.
   */
  sinComposicion?: boolean;
  /**
   * Qué conmuta cada salida, como si estuviera guardado en la NVS (clave `compos`): lo que
   * falte queda sin declarar. Si hay algo válido en `archivoComposicion`, manda eso. Sin
   * ninguno de los dos, la placa lo deduce en el primer arranque como el firmware
   * (`composicionDeArranque`).
   */
  conmutadores?: Partial<Record<IdActuador, Conmutador>>;
  /**
   * Imita la primera versión del firmware con composición: sin las capacidades
   * `composicion_pines` ni `salidas_extra` (pines fijos, solo las cuatro de siempre, y un
   * `PUT /api/composicion` que rechaza `pin`, `sensores`, `i2c` y los ids nuevos).
   */
  sinSalidasExtra?: boolean;
  /**
   * Salidas añadidas, como si estuvieran guardadas en la composición (solo sin nada válido en
   * `archivoComposicion`). Cada una con su id, función y pin; lo demás, de fábrica.
   */
  salidasExtra?: Array<Pick<SalidaModelo, "id" | "funcion" | "pin"> & Partial<SalidaModelo>>;
  /**
   * Imita un firmware 0.21.0 anterior a la hora de pared: sin las capacidades `hora`, `luz`,
   * `recirculacion` ni `rellenado`, sin `/api/hora`, `/api/funciones` ni
   * `/api/rellenado/rearmar`, sin los grupos `hora` y `rellenado` en `/api/estado` y sin dejar
   * crear salidas de esas funciones. También lo hacen `sinSalidasExtra` y los anteriores.
   */
  sinHora?: boolean;
  /**
   * Imita un firmware anterior al 0.22.0: sin las capacidades `manual` ni `nvs`, sin
   * `/api/manual`, sin el grupo `manual` de `/api/estado`, sin el grupo `nvs` de `/api/placa` y
   * sin el detalle `nvs` en los `500 error_interno`. También lo hacen `sinHora` y los anteriores.
   */
  sinManual?: boolean;
  /**
   * Imita un firmware anterior al 0.23.0: sin la capacidad `autoajuste_rafaga`, sin
   * `atomizadores_autoajuste` en `/api/ajustes` (un `PUT` con él se rechaza como campo
   * desconocido) y sin el grupo `autoajuste` de `/api/estado`. También lo hacen `sinManual` y
   * los anteriores.
   */
  sinAutoajuste?: boolean;
  /**
   * Imita un firmware anterior al 0.26.0: sin la capacidad `diagnostico_red` y, en
   * `GET /api/placa`, sin las caídas de la WiFi en `red`, sin `fallos_por_tipo` en los sensores
   * y sin `i2c.recuperaciones`. También lo hacen `sinAutoajuste` y los anteriores.
   */
  sinDiagnosticoRed?: boolean;
  /**
   * Imita un firmware anterior al 0.27.0: sin la capacidad `ciclo`, sin el grupo `ciclo` en
   * `/api/funciones` (un `PUT` con él se rechaza como grupo desconocido) ni en `/api/estado`, y
   * regula siempre con las consignas de `/api/consignas`. También lo hacen `sinDiagnosticoRed` y
   * los anteriores.
   */
  sinCiclo?: boolean;
  /**
   * Imita un firmware anterior al 0.28.0: sin la capacidad `correccion_sustrato`, sin
   * `correccion_sustrato_c` en `/api/ajustes` (un `PUT` con él se rechaza como campo
   * desconocido) y sin `sensores.sustrato.medido` en `/api/estado`. También lo hacen `sinCiclo`
   * y los anteriores.
   */
  sinCorreccionSustrato?: boolean;
  /**
   * Imita el firmware 0.29.0: la capacidad `rafagas_caja` en lugar de `rafagas`, y la ráfaga y el
   * reposo en `/api/ajustes` (`atomizadores_rafaga_s`, de fábrica 30, y `atomizadores_reposo_s`,
   * 90, iguales de día y de noche; simulador/rafagas-caja.ts) y no en las consignas ni en
   * `ciclo.noche`. Es lo de fábrica, también en el modo demo; con `false` imita un firmware
   * anterior al 0.29.0, con la ráfaga en las consignas (en la línea de órdenes,
   * `--sin-rafagas-caja`). No vale con `sinCorreccionSustrato`, `sinRafagas` ni los anteriores.
   */
  conRafagasCaja?: boolean;
  /**
   * Imita un firmware anterior al 0.31.0: sin la capacidad `piezas_ausentes`. Los atomizadores,
   * el ventilador y el SCD40 existen siempre: `PUT /api/composicion` responde `422` a
   * `instalada` en las cuatro de siempre y a `sensores.scd40`, `GET /api/composicion` no trae
   * `sensores.scd40`, `/api/estado` no trae `sensores.scd40.instalado`, un calentador sin
   * instalar sigue reservando su pin y la lista `ausentes` de una composición guardada se
   * ignora. También lo hacen `sinCambiarClave` y los anteriores.
   */
  sinPiezasAusentes?: boolean;
  /**
   * Imita un firmware anterior al 0.32.0: sin la capacidad `lazos_apagables`. Las consignas y
   * `ciclo.noche` no traen `regular` (un `PUT` con él responde `422`) y los rangos son los de
   * antes. Unas consignas guardadas que no entendería se leen como las dejó el 0.32.0 para él
   * (docs/api.md, «Volver a un firmware anterior al 0.32.0»). También lo hacen `sinPiezasAusentes` y los anteriores.
   */
  sinLazosApagables?: boolean;
  /**
   * Imita un firmware anterior al 0.33.0: sin la capacidad `maximos_clima`. Las consignas y
   * `ciclo.noche` no traen `humedad.maxima_pct` ni `temperatura.maxima_c` (un `PUT` con ellos
   * responde `422`) y la caja no ventila por ellos. También lo hacen `sinLazosApagables` y los anteriores.
   */
  sinMaximosClima?: boolean;
  /**
   * Imita un firmware anterior al 0.34.0: sin las capacidades `luz_regulable` ni
   * `potencia_propia`. La luz va todo o nada y no se corta por temperatura, los ventiladores
   * añadidos giran a `ventilador_potencia_pct`, y `/api/funciones` y `/api/composicion` no traen
   * los campos nuevos (un `PUT` con ellos responde `422`). También lo hacen `sinMaximosClima` y los anteriores.
   */
  sinLuzRegulable?: boolean;
  /**
   * Imita un firmware anterior al 0.35.0: sin la capacidad `bh1750`, y aunque el sensor de luz
   * esté conectado no sale en ningún sitio. También lo hacen `sinLuzRegulable` y los anteriores.
   */
  sinBh1750?: boolean;
  /**
   * Hay un sensor de luz BH1750 en el bus (capacidad `bh1750`): la placa lo encuentra al arrancar
   * y mide lo que dan las luces encendidas, cada una según su brillo. Sin él, nada en el estado.
   */
  sensorLuz?: boolean;
  /**
   * Imita un firmware anterior al 0.36.0: sin la capacidad `suelo` ni `/api/calibracion/suelo`, y
   * la composición sin `sensores.suelo_1`. También lo hacen `sinBh1750` y los anteriores.
   */
  sinSuelo?: boolean;
  /**
   * El GPIO de cada sonda de humedad del suelo (solo sin nada válido en `archivoComposicion`). Sin
   * ella, la caja no lleva ninguna. Arrancan calibradas, salvo con `sueloSinCalibrar`.
   */
  sondasSuelo?: Partial<PinesSuelo>;
  /**
   * Imita un firmware anterior al 0.37.0: sin la capacidad `riego` ni `/api/riego/desbloquear`, la
   * composición sin `sensores.bandeja` y las funciones sin el grupo `riego`. También lo hacen
   * `sinSuelo` y los anteriores.
   */
  sinRiego?: boolean;
  /**
   * Imita un firmware anterior al 0.38.0: sin la capacidad `modelos_sensor`, la composición sin
   * `sensores.sht45` y `/api/info` y `/api/placa` sin los modelos. También lo hacen `sinRiego` y
   * los anteriores.
   */
  sinModelosSensor?: boolean;
  /**
   * Imita un firmware anterior al 0.39.0: sin la capacidad `secado`, sin salidas de esa función y las
   * funciones sin su grupo. También lo hacen `sinModelosSensor` y los anteriores.
   */
  sinSecado?: boolean;
  /**
   * Imita un firmware anterior al 0.40.0: sin la capacidad `frio`, sin salidas de esa función y las
   * funciones sin su grupo. También lo hacen `sinSecado` y los anteriores.
   */
  sinFrio?: boolean;
  /**
   * Imita un firmware anterior al 0.41.0: sin la capacidad `co2` ni `/api/co2/desbloquear`, sin
   * `co2.minimo_ppm` y las funciones sin su grupo. También lo hacen `sinFrio` y los anteriores.
   */
  sinCo2?: boolean;
  /**
   * Imita un firmware anterior al 0.42.0: sin la capacidad `ph_ec` ni `/api/calibracion/agua`, sin
   * `sonda_sustrato_en` y, aunque las sondas del agua estén conectadas, sin ellas en ningún sitio.
   * También lo hacen `sinCo2` y los anteriores.
   */
  sinPhEc?: boolean;
  /**
   * Imita un firmware anterior al 0.43.0: sin la capacidad `luz_apagada`, y `/api/funciones` no trae
   * `luz.apagada` (un `PUT` con ella responde `422`). También lo hacen `sinPhEc` y los anteriores.
   */
  sinLuzApagada?: boolean;
  /**
   * Imita un firmware anterior al 0.44.0: sin la capacidad `luz_por_canal`, y `/api/funciones` no trae
   * `luces` (todas las luces siguen el mismo horario). También lo hacen `sinLuzApagada` y los anteriores.
   */
  sinLuzPorCanal?: boolean;
  /**
   * Imita un firmware anterior al 0.45.0: sin la capacidad `recuperacion_red`, y `GET /api/placa` no
   * trae `red.recuperacion`. También lo hacen `sinLuzPorCanal` y los anteriores.
   */
  sinRecuperacionRed?: boolean;
  /**
   * Imita un firmware anterior al 0.46.0: sin la capacidad `luces_a_mano`, sin `/api/luces` ni el grupo
   * `luces_a_mano` de `/api/estado`. También lo hacen `sinRecuperacionRed` y los anteriores.
   */
  sinLucesAMano?: boolean;
  /**
   * Imita un firmware anterior al 0.47.0: sin la capacidad `humedad_vpd`. Las consignas y
   * `ciclo.noche` no traen `humedad.modo` ni `humedad.vpd_objetivo_kpa` (un `PUT` con ellos responde
   * `422`), `/api/estado` no trae `humedad_objetivo` y la caja regula siempre por humedad relativa.
   * También lo hacen `sinLucesAMano` y los anteriores.
   */
  sinHumedadVpd?: boolean;
  /**
   * Imita un firmware anterior al 0.48.0: sin la capacidad `clima_2`. La composición no trae
   * `sensores.clima_2` (un `PUT` con él responde `422`, sensor desconocido), `/api/ajustes` no trae
   * sus dos correcciones y la opción `clima2` no hace nada. También lo hacen `sinHumedadVpd` y los
   * anteriores.
   */
  sinClima2?: boolean;
  /**
   * El segundo sensor de temperatura y humedad, declarado y montado (capacidad `clima_2`; solo
   * sin nada válido en `archivoComposicion`). En la caja solo informa y lee lo del principal más el
   * desvío de `desviarClima2`; fuera, el aire de la habitación (`ambiente` y `exterior`), y con la
   * capacidad `aire_exterior` el lazo lo mira para no ventilar por un máximo cuando no ayuda.
   */
  clima2?: { modelo: ModeloClima2; sitio?: SitioClima };
  /**
   * Imita un firmware anterior al 0.49.0: sin la capacidad `aire_exterior`. Con el segundo sensor
   * fuera de la caja ventila por sus máximos a ciegas, como siempre, y `/api/estado` no trae el
   * grupo `aire_exterior`. También lo hacen `sinClima2` y los anteriores.
   */
  sinAireExterior?: boolean;
  /**
   * Imita un firmware anterior al 0.50.0: sin la capacidad `desacuerdo_clima`. Con el segundo sensor
   * dentro de la caja solo informa: aunque no coincida con el principal, la niebla y el calor
   * deciden solo con el principal, y `/api/estado` no trae el grupo `desacuerdo_clima`. También lo
   * hacen `sinAireExterior` y los anteriores.
   */
  sinDesacuerdoClima?: boolean;
  /**
   * Imita un firmware anterior al 0.51.0: sin la capacidad `recirculacion_continua`, y
   * `/api/funciones` no trae `recirculacion.continua` (un `PUT` con ella responde `422`). También lo
   * hacen `sinDesacuerdoClima` y los anteriores.
   */
  sinRecirculacionContinua?: boolean;
  /**
   * Imita un firmware anterior al 0.52.0: sin la capacidad `tramos`. El ciclo solo distingue día y
   * noche: `/api/funciones` no trae `ciclo.tramos` (un `PUT` con él responde `422`, campo
   * desconocido), `/api/estado` no trae `ciclo.extra` y el cuerpo de una petición no pasa de
   * 2 KiB. También lo hacen `sinRecirculacionContinua` y los anteriores.
   */
  sinTramos?: boolean;
  /** Hay una sonda de pH y otra de conductividad en el bus (capacidad `ph_ec`), ya calibradas. */
  sondasAgua?: boolean;
  /** Esas sondas, sin calibrar. */
  aguaSinCalibrar?: boolean;
  /** El sensor de temperatura y humedad declarado y montado (solo sin nada válido en `archivoComposicion`). */
  sensorClima?: ModeloClima;
  /** El sensor de CO₂ que hay montado: la placa lo identifica. De fábrica, un SCD40. */
  sensorCo2?: "scd40" | "scd41";
  /** El GPIO del flotador de la bandeja (solo sin nada válido en `archivoComposicion`). */
  bandeja?: number;
  /** Las sondas arrancan como una placa nueva, sin calibrar (si no hay nada en `archivoSuelo`). */
  sueloSinCalibrar?: boolean;
  /**
   * La caja no lleva los dos atomizadores de siempre (`salidas.atomizador_a` y `atomizador_b`
   * con `instalada: false`), como si estuviera guardado en la composición: solo sin nada válido
   * en `archivoComposicion`, y no con `sinPiezasAusentes`. Sin ningún atomizador (tampoco
   * añadido) no hay ráfagas ni autoajuste.
   */
  sinAtomizadores?: boolean;
  /** Igual, sin el ventilador de siempre: no enciende nunca y la renovación queda para los añadidos. */
  sinVentilador?: boolean;
  /**
   * Igual, sin el sensor de CO₂ (`sensores.scd40.instalado: false`): sin fallo `scd40`, sin
   * lazo de CO₂ (la renovación periódica sigue) y con `409 no_instalado` en la calibración.
   */
  sinScd40?: boolean;
  /**
   * Imita un firmware anterior al 0.30.0: sin la capacidad `cambiar_clave` ni `PUT /api/clave`.
   * También lo hace `conRafagasCaja: false` (un firmware anterior al 0.29.0) y los anteriores.
   */
  sinCambiarClave?: boolean;
  /**
   * El flotador del depósito está roto (cable cortado, atascado abajo): lee «sin agua» siempre,
   * haya o no. Los atomizadores se apagan con `sin_agua` y la bomba de rellenado llena hasta
   * agotar su tiempo y se bloquea (`sin_nivel`), como en el firmware. Con `sensorDeposito`.
   */
  flotadorRoto?: boolean;
  /**
   * Imita un firmware anterior al 0.20.0: sin la capacidad `correccion_sht45`, sin
   * `correccion_humedad_pct` ni `correccion_temperatura_c` en `/api/ajustes` (un `PUT` con
   * ellos se rechaza como campo desconocido) y sin `sensores.sht45.medido` en `/api/estado`.
   * También lo hacen `sinPlaca`, `sinPolaridad` y los que imitan firmwares aún anteriores.
   */
  sinCorreccionSht45?: boolean;
  /**
   * Lo que el SHT45 simulado mide de más (o de menos) respecto al aire de la caja: un
   * sensor descalibrado, que es lo que la corrección de los ajustes compensa. De fábrica 0.
   */
  sesgoSht45?: { humedad_pct?: number; temperatura_c?: number };
  /**
   * Lo que la sonda del sustrato simulada mide de más (o de menos, en negativo): una DS18B20
   * descalibrada, que es lo que compensa `correccion_sustrato_c`. De fábrica 0.
   */
  sesgoSustrato_c?: number;
  /** Generador aleatorio, para tests deterministas. Manda sobre `semilla`. */
  aleatorio?: () => number;
  /** Semilla del ruido de las medidas: con la misma, la misma serie. Sin ella, `Math.random`. */
  semilla?: number;
  /**
   * El aire de fuera: `constante` (por defecto, 17 °C y 55 %) o `ciclo`, con temperatura y
   * humedad que cambian a lo largo del día según el reloj de la simulación.
   */
  ambiente?: TipoAmbiente;
  /**
   * Temperatura y humedad del aire de fuera, en lugar de las de `ambiente`: con un aire tan
   * húmedo o tan cálido como el máximo, ventilar no baja la medida (`sin_efecto`).
   */
  exterior?: { temperatura_c?: number; humedad_pct?: number };
  /**
   * `juguete` (por defecto, la de siempre) o `realista`: el aire guarda humedad absoluta,
   * así que calentar baja la humedad relativa y ventilar lo acerca todo al exterior.
   */
  fisica?: TipoFisica;
  /**
   * Lo que vive en la caja: `setas` (por defecto, lo de siempre) o `plantas`, que transpiran, gastan
   * CO₂ con las luces de la caja encendidas, lo producen a oscuras y crecen con los días.
   */
  carga?: TipoCarga;
  /** Con `carga: "plantas"`, cómo crecen; lo que falte, de `CRECIMIENTO_POR_DEFECTO`. */
  crecimiento?: Partial<CrecimientoPlantas>;
  /** La caja (o lo que lleva dentro) va tapada con una cúpula: pierde mucho menos aire por las juntas. */
  cupula?: boolean;
  /** Cuánto CO₂ produce el micelio. Por defecto `medio`, lo de siempre. Con plantas no cuenta. */
  micelio?: NivelMicelio;
  /** Consignas con las que arranca en lugar de las de fábrica (si no hay otras en `archivoConsignas`). */
  consignasDeArranque?: Partial<Consignas>;
  /** Lo mismo con el grupo `luz` de `/api/funciones`: el horario y, si la regula, su brillo. */
  luzDeArranque?: Partial<FuncionesEstacion["luz"]>;
  /**
   * Mililitros de agua del depósito, que se gastan al atomizar; al acabarse, como `sinAgua`.
   * Por defecto no se acaba nunca, salvo con la física realista (2000 ml) y con el
   * escenario `deposito-que-se-vacia` (20 ml).
   */
  depositoMl?: number;
  /** Guion de fallos determinista (ver `escenarios.ts`). Por defecto, ninguno. */
  escenario?: NombreEscenario | null;
  /** Recibe lo que va pasando en el escenario (para la terminal). */
  registro?: (mensaje: string) => void;
  /**
   * Archivo JSON donde se guardan las consignas, como la NVS del ESP32: sobreviven a
   * reiniciar el simulador. Sin él, cada arranque empieza con los valores de fábrica.
   */
  archivoConsignas?: string;
  /** Igual que `archivoConsignas`, para los ajustes de la instalación (`/api/ajustes`). */
  archivoAjustes?: string;
  /** Igual, para si la caja está fuera de servicio (`/api/servicio`). */
  archivoServicio?: string;
  /** Igual, para qué conmuta cada salida (`/api/composicion`). */
  archivoComposicion?: string;
  /** Igual, para la calibración de las sondas de humedad del suelo (`/api/calibracion/suelo`). */
  archivoSuelo?: string;
  /** Arranca fuera de servicio (si no hay nada guardado en `archivoServicio`). */
  fueraDeServicio?: boolean;
  /**
   * Contraseña de `POST /api/ota`. Sin ella (por defecto) la ruta está desactivada y
   * responde `403`, como el firmware sin contraseña.
   */
  claveOta?: string | null;
  /**
   * Las escrituras (`PUT /api/consignas`, `PUT /api/ajustes`, `PUT /api/servicio`, `PUT /api/nombre`, `POST
   * /api/calibracion/co2`, `POST` y `DELETE /api/pausa`) piden `claveOta` como token, igual que el firmware con esa casilla marcada en su
   * portal. Sin `claveOta` no tiene efecto. Por defecto, apagado.
   */
  tokenEnEscrituras?: boolean;
  /** Milisegundos entre aceptar un firmware y «reiniciarse». Por defecto 2000, como el firmware. */
  reinicioOtaMs?: number;
  /** Milisegundos que no responde mientras «arranca» el firmware nuevo. Por defecto 3000. */
  arranqueOtaMs?: number;
  /** Ver `firmwareNoArranca`. */
  firmwareNoArranca?: MotivoReinicio;
}

/** Tamaño de la partición de aplicación libre, como en el firmware (`min_spiffs.csv`). */
export const TAMANO_MAXIMO_OTA = 1_966_080;
/** Primer byte de una imagen de aplicación de ESP32. */
const BYTE_MAGICO_ESP32 = 0xe9;
/** La siguiente versión de parche (`0.4.0-sim` → `0.4.1-sim`), para imágenes sin versión. */
export function siguienteVersion(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)(.*)$/.exec(version);
  return m ? `${m[1]}.${m[2]}.${Number(m[3]) + 1}${m[4]}` : `${version}+1`;
}

/**
 * Versión que anuncia el simulador: la del firmware que imita, leída de
 * firmware/include/config.h (SETOPS_VERSION) con el sufijo «-sim». Si el simulador corre
 * fuera del repositorio y no encuentra ese archivo, «desconocida-sim».
 */
export function versionFirmwareSimulada(
  configH = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../firmware/include/config.h"),
): string {
  try {
    // Empaquetado en la web (modo demo, src/lib/demo-arranque.ts), que Next no rastree el
    // proyecto entero por esta lectura: fuera del repositorio no hay config.h y da igual.
    const m = readFileSync(/*turbopackIgnore: true*/ configH, "utf8").match(/^\s*#define\s+SETOPS_VERSION\s+"([^"]+)"/m);
    if (m) return `${m[1]}-sim`;
  } catch {
    // sin el firmware al lado: no se inventa una versión
  }
  return "desconocida-sim";
}

const VERSION_FIRMWARE = versionFirmwareSimulada();
/** Como el firmware: el SCD40 tiene que llevar este tiempo midiendo sin fallos para calibrarlo. */
export const SCD40_ESTABLE_TRAS_S = 180;
// Actuador sin efecto, con los mismos umbrales que el firmware
// (firmware/lib/setops_core/src/control.h).
export const CICLOS_SIN_EFECTO = 3;
export const BLOQUEO_SIN_EFECTO_S = 1800;
const SUBIDA_MINIMA_HUMEDAD_PCT = 2;
const SUBIDA_MINIMA_TEMPERATURA_C = 0.5;
const MENSAJES_SIN_EFECTO: Partial<Record<IdActuador, string>> = {
  atomizador_a: "El atomizador A no sube la humedad: revisa el agua del depósito",
  atomizador_b: "El atomizador B no sube la humedad: revisa el agua del depósito",
  calentador: "El calentador no sube la temperatura",
};
/** Los mensajes del firmware (`mensaje_bus` de `lib/setops_core/src/bus.cpp`) con sus pines de fábrica. */
export const MENSAJES_BUS: Record<CodigoBus, string> = {
  bus_sda_bajo: "El SDA (GPIO21) está sujeto a masa: busca un corto con GND o un sensor sin 3V3 que lo retiene",
  bus_scl_bajo: "El SCL (GPIO22) está sujeto a masa: busca un corto con GND o un sensor sin 3V3 que lo retiene",
  bus_bajo:
    "El SDA (GPIO21) y el SCL (GPIO22) están sujetos a masa: busca un corto con GND o un sensor al que no le llega 3V3",
  bus_sda_sin_subida:
    "El SDA (GPIO21) no tiene nada conectado (sin resistencia de subida): revisa el cable SDA y la masa común",
  bus_scl_sin_subida:
    "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable SCL y la masa común",
  bus_sin_subida:
    "Ni el SDA (GPIO21) ni el SCL (GPIO22) tienen nada conectado (sin resistencias de subida): revisa los cuatro cables de los sensores (3V3, GND, SDA y SCL)",
};

/** MAC estable derivada del nombre, con el bit de «administrada localmente». */
export function macDeNombre(nombre: string): string {
  const h = createHash("sha256").update(`setops-sim-${nombre}`).digest();
  const bytes = [0x02, h[0], h[1], h[2], h[3], h[4]];
  return bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}

interface Actuador {
  instalado: boolean;
  encendido: boolean;
  motivo: string;
  encendido_s: number;
  /** Segundos de los tramos anteriores sin una pausa de seguridad completa entre medias: cuentan para el tiempo máximo. */
  acumulado_s: number;
  /** `uptime_s` del último apagado. */
  apagadoDesde_s: number;
  bloqueo_restante_s: number;
  /** Ciclos seguidos al máximo sin que su variable suba lo mínimo. */
  ciclosSinEfecto: number;
  /** Valor de la variable al empezar el primero de esos ciclos. */
  referencia: number | null;
  /** El bloqueo en curso es el largo de `sin_efecto`, no la pausa normal. */
  bloqueoLargo: boolean;
  /** `uptime_s` del primer bloqueo largo; `null` si tiene efecto. */
  sinEfectoDesde_s: number | null;
  /** El principal lo pide y está frenado porque los dos sensores de clima no coinciden (`desacuerdo_clima`). */
  frenado?: boolean;
  /** Al ciclo en curso se le quitó un encendido por eso: su agotamiento no cuenta para `sin_efecto`. */
  dudoso?: boolean;
  /** Venía de la recirculación continua: lo que llevaba encendida no cuenta para su tiempo máximo. */
  continua?: boolean;
}

/** La variable que tiene que mover un actuador y cuánto, para saber si tiene efecto. */
interface Efecto {
  valor: number;
  subidaMinima: number;
}

function actuador(instalado = true): Actuador {
  return {
    instalado,
    encendido: false,
    motivo: instalado ? "en_consigna" : "no_instalado",
    encendido_s: 0,
    acumulado_s: 0,
    apagadoDesde_s: 0,
    bloqueo_restante_s: 0,
    ciclosSinEfecto: 0,
    referencia: null,
    bloqueoLargo: false,
    sinEfectoDesde_s: null,
  };
}

/** Lo que se va sumando durante un minuto para su muestra del historial. */
function minutoVacio(minuto = 0) {
  return {
    /** `uptime_s / 60` del minuto en curso. */
    minuto,
    observado_s: 0,
    encendido_s: { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 } as Record<IdActuador, number>,
    /** Lo mismo de las salidas añadidas, por su id. */
    encendidoExtras_s: {} as Record<string, number>,
    temperatura_c: 0,
    humedad_pct: 0,
    /** Lo del segundo sensor de clima, ya corregido. */
    temperatura2_c: 0,
    humedad2_pct: 0,
    lecturasClima2: 0,
    lecturasSht45: 0,
    co2_ppm: 0,
    lecturasScd40: 0,
  };
}

/** Qué conmuta cada una de las cuatro de siempre en una composición. */
function conmutadoresDe(m: ModeloComposicion): Record<IdActuador, Conmutador> {
  const c = conmutadoresSinDeclarar();
  for (const s of m.salidas) if ((IDS_ACTUADOR as readonly string[]).includes(s.id)) c[s.id as IdActuador] = s.conmutador;
  return c;
}

function conEfecto(a: Actuador): void {
  a.ciclosSinEfecto = 0;
  a.referencia = null;
  a.sinEfectoDesde_s = null;
  a.dudoso = false;
}

/** Como el firmware (`deposito.h`): segundos seguidos sin agua para apagar y con agua para volver. */
/** Segundos de bomba que llenan el depósito simulado (con el flotador bien, para antes). */
export const LLENADO_SIMULADO_S = 10;
/** Tope de la luz encendida seguida y su descanso al agotarlo (`LUZ_MAXIMA_S`, `LUZ_PAUSA_S`). */
export const LUZ_MAXIMA_S = 20 * 3600;
export const LUZ_PAUSA_S = 3600;
const MENSAJE_SIN_FLOTADOR =
  "La bomba de rellenado necesita el flotador del depósito: activa deposito_sensor; hasta entonces no se enciende";
const MENSAJES_BLOQUEO: Record<string, string> = {
  limite_diario:
    "La bomba de rellenado ha llegado a su límite de llenados en 24 h: puede haber una fuga o el flotador fallar. Queda bloqueada hasta que la rearmes",
  reinicio:
    "La placa se reinició con la bomba de rellenado llenando: revisa el nivel del depósito y la alimentación. Queda bloqueada hasta que la rearmes",
  sin_nivel:
    "La bomba de rellenado agotó su tiempo sin que el flotador detectara agua: revisa el flotador, la bomba y el agua de reserva. Queda bloqueada hasta que la rearmes",
};
export const DEPOSITO_SIN_AGUA_S = 5;
export const DEPOSITO_CON_AGUA_S = 30;
const MENSAJE_SIN_AGUA = "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo";
const MENSAJE_SIN_AGUA_RIEGO =
  "El flotador no detecta agua; los atomizadores y el riego quedan apagados hasta rellenarlo";

/** GPIO de cada salida, los de `firmware/include/config.h`. */
const PINES: Record<IdActuador, number> = { atomizador_a: 25, atomizador_b: 26, ventilador: 27, calentador: 33 };

/** Como el firmware (`ESPERA_ANTES_DEL_PORTAL_MS`): sin red este tiempo, se abre solo el portal. */
const PORTAL_TRAS_S = 60;
/** Desde cuándo una caída es larga: se reinicia la radio y queda guardada. */
const CAIDA_LARGA_S = 180;
const ERROR_RED_SIMULADO = { codigo: 201, clase: "red_no_vista" };
/** Cada cuánto libera el bus I²C el simulador mientras está averiado (el firmware, cada tres fallos de los dos sensores). */
const RECUPERACION_BUS_CADA_S = 30;

/** Lo que `GET /api/placa` cuenta de los pines, igual que `firmware/include/config.h`. */
const PIN_I2C_SDA = 21;
const PIN_I2C_SCL = 22;
const I2C_FRECUENCIA_HZ = 100_000;
const PIN_NIVEL_DEPOSITO = 32;
const PIN_SONDA_SUSTRATO = 4;
const DIRECCION_SCD4X = "0x62";
/** Lo que mide el BME280 simulado: la presión a unos 550 m de altitud. */
const PRESION_HPA = 949.2;
/** El BH1750 con ADDR al aire, como se cablea en docs/hardware.md. */
const DIRECCION_BH1750 = "0x23";
/** Lo que mide el BH1750 con una luz al 100 %, en lux, y su tope. */
const LUX_POR_LUZ = 12_000;
const LUX_MAXIMOS = 54_612.5;
/** Lo que se cuela en la caja con todo apagado. */
const LUX_DE_FONDO = 2.5;
/** Como el firmware: el bus se escanea como mucho una vez por minuto. */
const PERIODO_ESCANEO_I2C_S = 60;
/** Cada cuánto lee el firmware cada sensor: un sensor caído suma un fallo por lectura. */
const PERIODO_LECTURA_S: Record<SensorId | "sustrato" | "bh1750" | "clima_2", number> = { sht45: 2, scd40: 1, sustrato: 5, bh1750: 5, clima_2: 5 };
const PINES_RESERVADOS: PinReservado[] = [
  { pin: 0, uso: "boton_boot" },
  { pin: 1, uso: "serie_tx" },
  { pin: 2, uso: "led" },
  { pin: 3, uso: "serie_rx" },
  ...[6, 7, 8, 9, 10, 11].map((pin) => ({ pin, uso: "flash" })),
];

/** Por qué no se admite una prueba de salida: el código de error de la API y su mensaje. */
export type RechazoPrueba = { ok: false; codigo: string; mensaje: string };

export class EstacionSimulada {
  /** Se puede cambiar en marcha, como al renombrar la estación desde su portal. */
  nombre: string;
  readonly mac: string;
  /** Versión del firmware que anuncia; se cambia en los tests para simular una actualización. */
  version = VERSION_FIRMWARE;
  /** Versión del contrato que anuncia en `/api/info`. */
  api = 1;
  consignas: Consignas;
  ajustes: Ajustes;
  uptime_s = 0;
  /**
   * Reloj de la simulación: segundos simulados desde que empezó, a medianoche. No vuelve a
   * cero con los reinicios, como `uptime_s`; de él salen el clima de fuera y los escenarios.
   */
  reloj_s = 0;
  /** Motivo del último reinicio que anuncia en `diagnostico`; se cambia en los tests. */
  motivoReinicio: MotivoReinicio = "encendido";
  /** Contraseña de `POST /api/ota`; `null` = actualización por WiFi desactivada. */
  claveOta: string | null;
  /** Las escrituras piden `claveOta` como token (se puede cambiar en marcha, como en el portal). */
  tokenEnEscrituras: boolean;
  /** Si es `false` imita un firmware anterior al 0.3.0: sin capacidad `ota` ni la ruta. */
  conOta = true;
  /** Si es `false` imita un firmware sin la pausa de mantenimiento: ni la capacidad ni la ruta ni el grupo. */
  conPausa = true;
  /** Si es `false` imita un firmware sin la prueba de salidas: ni la capacidad ni la ruta ni los grupos. */
  conPrueba = true;
  /** Si es `false` imita un firmware sin el fuera de servicio: ni la capacidad ni la ruta ni el campo. */
  conServicio = true;
  /** Si es `false` imita un firmware sin `PUT /api/nombre` (anterior al 0.11.0): ni la capacidad ni la ruta. */
  conNombre = true;
  /** Si es `false` imita un firmware anterior al 0.19.0: ni la capacidad `placa` ni la ruta. */
  conPlaca = true;
  /** El último escaneo del bus I²C (`GET /api/placa`); un reinicio lo olvida. */
  private escaneoI2c: { hecho_s: number; completo: boolean; direcciones: string[] } | null = null;
  /** Lecturas fallidas de cada sensor en rachas ya terminadas; las de la racha en curso se suman al contarlas. */
  private fallosAcumulados: Record<SensorId | "sustrato" | "bh1750" | "clima_2", number> = { sht45: 0, scd40: 0, sustrato: 0, bh1750: 0, clima_2: 0 };
  /** Veces que el flotador ha dado el depósito por vacío desde el arranque. */
  private vecesSinAgua = 0;
  /** Para los tests: la «NVS» no deja guardar el nombre. */
  falloAlGuardarNombre = false;
  /**
   * Se llama tras un `PUT /api/nombre` que cambia el nombre, como el firmware vuelve a
   * anunciar mDNS: `simulador/index.ts` publica el servicio con el nombre nuevo.
   */
  alRenombrar: ((anterior: string, nuevo: string) => void) | null = null;
  /**
   * Caja fuera de servicio: no regula nada hasta que se reactive. Como en la NVS del
   * firmware, sobrevive al reinicio de una actualización (y, con `archivoServicio`, a
   * reiniciar el simulador). Se cambia con `cambiarServicio()`.
   */
  fueraDeServicio = false;
  /** Para los tests: la «NVS» no deja guardar el cambio de servicio. */
  falloAlGuardarServicio = false;
  /**
   * Modo manual de las cuatro de siempre y la NVS en la ficha (capacidades `manual` y `nvs`,
   * firmware 0.22.0; opción `sinManual`).
   */
  readonly conManual: boolean;
  /** `PUT /api/manual`: lo pedido a mano. En RAM, como en el firmware: un reinicio lo vuelve todo a `auto`. */
  manual: ModosManual = { ...MANUAL_DE_ARRANQUE };
  /**
   * Autoajuste de la ráfaga de niebla (capacidad `autoajuste_rafaga`, firmware 0.23.0; opción
   * `sinAutoajuste`): con el ajuste activado, el lazo calcula cada ráfaga y aprende como el
   * firmware (simulador/autoajuste.ts).
   */
  readonly conAutoajuste: boolean;
  /**
   * Las caídas de la WiFi, los fallos por tipo y las recuperaciones del bus en la ficha
   * (capacidad `diagnostico_red`, firmware 0.26.0; opción `sinDiagnosticoRed`).
   */
  readonly conDiagnosticoRed: boolean;
  /**
   * El ciclo día y noche de las consignas en la placa: el grupo `ciclo` de `/api/funciones` y de
   * `/api/estado` (capacidad `ciclo`, firmware 0.27.0; opción `sinCiclo`).
   */
  readonly conCiclo: boolean;
  /**
   * La corrección de calibración de la sonda del sustrato: `correccion_sustrato_c` en
   * `/api/ajustes` y `sensores.sustrato.medido` (capacidad `correccion_sustrato`, firmware
   * 0.28.0; opción `sinCorreccionSustrato`).
   */
  readonly conCorreccionSustrato: boolean;
  /**
   * La ráfaga y el reposo de la niebla son ajustes de la caja (capacidad `rafagas_caja`,
   * firmware 0.29.0; con `conRafagasCaja: false`, no): van en `rafagaCaja`, no en las consignas.
   */
  readonly conRafagasCaja: boolean;
  /**
   * `PUT /api/clave`: cambiar o quitar `claveOta` con la actual (capacidad `cambiar_clave`,
   * firmware 0.30.0; opción `sinCambiarClave`). En RAM: el simulador vuelve a arrancar con la
   * contraseña de sus opciones.
   */
  readonly conCambiarClave: boolean;
  /**
   * Piezas que la caja no lleva (capacidad `piezas_ausentes`, firmware 0.31.0; opción
   * `sinPiezasAusentes`): las cuatro salidas de siempre y el SCD40 se pueden declarar sin
   * instalar en `PUT /api/composicion`. Lo que falta es lo de `modeloEnPines` (lo del arranque).
   */
  readonly conPiezasAusentes: boolean;
  /** Lazos que se apagan con `regular: false` (capacidad `lazos_apagables`, firmware 0.32.0; opción `sinLazosApagables`). */
  readonly conLazosApagables: boolean;
  /** Máximos de humedad y temperatura que ventilan (capacidad `maximos_clima`, firmware 0.33.0; opción `sinMaximosClima`). */
  readonly conMaximosClima: boolean;
  /**
   * Brillo, rampa y corte por temperatura de la luz, y potencia propia de cada ventilador
   * añadido (capacidades `luz_regulable` y `potencia_propia`, firmware 0.34.0; opción `sinLuzRegulable`).
   */
  readonly conLuzRegulable: boolean;
  /** Para los tests: la «NVS» no deja guardar el cambio de contraseña. */
  falloAlGuardarClave = false;
  /** Intentos fallidos seguidos de `PUT /api/clave` y desde cuándo (uptime_s) está frenada. */
  private fallosClave = 0;
  private claveFrenadaDesde_s: number | null = null;
  /** `atomizadores_rafaga_s` y `atomizadores_reposo_s` de `/api/ajustes`, con `conRafagasCaja`. */
  rafagaCaja: RafagaCaja = { ...RAFAGA_CAJA_DE_FABRICA };
  /** La ráfaga que traían las consignas guardadas por un firmware anterior, para migrarla. */
  private rafagaGuardadaEnConsignas: RafagaCaja | null = null;
  private consignasConRafaga = false;
  /** Lo que la sonda del sustrato mide de más (opción `sesgoSustrato_c`). Se cambia en los tests. */
  sesgoSustrato_c = 0;
  /**
   * Las caídas de la WiFi desde el arranque, como `SeguimientoRed` del firmware: las cuenta
   * `paso()` mirando `sinRed`. Tras un arranque la placa aún no está conectada, así que el
   * primer segundo (o lo que tarde en responder) es tiempo sin red, no una caída.
   */
  private recuperacion = { reintentos: 0, reinicios_radio: 0, ultima_larga: null as RecuperacionRed["ultima_larga"] };
  private red = { conectada: false, caidas: 0, enCaida: false, ultimaCaida_s: null as number | null, sinRed_s: 0, seguidos_s: 0, portales: 0 };
  /** Veces que se liberó el bus I²C en averías ya arregladas; las de la avería en curso se suman al contarlas. */
  private recuperacionesBus = 0;
  /** Lo aprendido por el autoajuste. En RAM, como en el firmware: un reinicio lo olvida. */
  aprendido = new AutoajusteRafaga();
  /** Niebla en el aire que aún no ha llegado al SHT45, en segundos de un atomizador (`RETARDO_NIEBLA_S`). */
  private nieblaEnCamino_s = 0;
  /** El código del ESP-IDF con el que falla la «NVS» simulada cuando no deja guardar. Se cambia en los tests. */
  codigoFalloNvs = "ESP_FAIL";
  /** El último fallo al escribir en la «NVS» desde el arranque (grupo `nvs` de `/api/placa`). */
  private ultimoErrorNvs: { codigo: string; clave: string; en_s: number } | null = null;
  /** `false` imita un firmware sin sensor de nivel del depósito (opción `sinDeposito`). */
  readonly conDeposito: boolean;
  /** `false` imita un firmware sin sonda del sustrato (opción `sinSustrato`). */
  readonly conSustrato: boolean;
  /** `false` imita un firmware sin potencia regulable del ventilador (opción `sinVentiladorPwm`). */
  readonly conVentiladorPwm: boolean;
  /** `false` imita un firmware sin corrección del SHT45 (opción `sinCorreccionSht45`). */
  readonly conCorreccionSht45: boolean;
  /** Lo que el SHT45 mide de más respecto al aire de la caja (opción `sesgoSht45`). Se cambia en los tests. */
  sesgoSht45 = { humedad_pct: 0, temperatura_c: 0 };
  /** La polaridad es un ajuste (capacidad `polaridad`); si no, se fija «al compilar». */
  readonly conPolaridad: boolean;
  /** Sabe qué conmuta cada salida (capacidad `composicion`, opción `sinComposicion`). */
  readonly conComposicion: boolean;
  /** Pines configurables y salidas añadidas (capacidades `composicion_pines` y `salidas_extra`). */
  readonly conSalidasExtra: boolean;
  /**
   * La composición guardada (`/api/composicion`): salidas, conmutadores, pines. La polaridad
   * de las cuatro de siempre no cuenta aquí: es la de los ajustes. Sin la capacidad, la de
   * fábrica sin declarar. Se cambia con `PUT /api/composicion`, que reinicia la placa.
   */
  modelo: ModeloComposicion = modeloDeFabrica();
  /** La que usan los pines: la guardada al arrancar. */
  modeloEnPines: ModeloComposicion = modeloDeFabrica();
  /** La composición guardada no se entendía al arrancar (fallo `composicion`, código `invalida`). */
  composicionInvalida = false;
  /** Los actuadores de las salidas añadidas de `modeloEnPines`, en su orden. */
  extras: { id: string; funcion: FuncionSalida; a: Actuador }[] = [];
  /**
   * Hora de pared, luz con horario, recirculación y bomba de rellenado (capacidades `hora`,
   * `luz`, `recirculacion` y `rellenado`; opción `sinHora`).
   */
  readonly conHora: boolean;
  /**
   * La hora que le puso la web (`PUT /api/hora`). En RAM, con su copia en la memoria RTC: un
   * reinicio pedido, un pánico o el perro guardián la conservan (`restaurada`); un encendido o
   * una caída de tensión la pierden.
   */
  readonly reloj = new RelojPared();
  /** `/api/funciones`, como la clave `funciones` de la NVS: sobrevive a los reinicios. */
  funciones: FuncionesEstacion = structuredClone(FUNCIONES_DE_FABRICA);
  /** El corte de las luces por temperatura, en RAM: tras un reinicio se decide con la primera lectura. */
  private corteDeLuz = new CorteDeLuz();
  /** Desde cuándo (uptime_s) está cortada cada luz dentro de su horario, por id. */
  private luzCortadaDesde_s: Record<string, number> = {};
  /** El brillo al que está cada luz encendida, por id. */
  private brilloLuces: Record<string, number> = {};
  /** La bomba de rellenado; su bloqueo sobrevive a los reinicios, como en la NVS (`rell_bloq`). */
  readonly bomba = new BombaRellenado();
  /** El flotador lee «sin agua» siempre (opción `flotadorRoto`). Se cambia en marcha. */
  flotadorRoto: boolean;
  /** Desde cuándo (uptime_s) el flotador lee agua sin interrupción; `null` si no la lee. */
  private contactoAguaDesde_s: number | null = null;
  /** Segundos que lleva bombeando el llenado en curso del depósito simulado. */
  private bombeado_s = 0;
  /** Ciclo de la recirculación: si ha empezado alguno y cuándo. */
  private recirculacionDesde_s: number | null = null;

  /** Qué conmuta cada una de las cuatro de siempre, lo guardado. */
  get conmutadores(): Record<IdActuador, Conmutador> {
    return conmutadoresDe(this.modelo);
  }
  set conmutadores(c: Record<IdActuador, Conmutador>) {
    for (const s of this.modelo.salidas) if (s.id in c) s.conmutador = c[s.id as IdActuador];
  }
  /** Lo que usan los pines de las cuatro de siempre: lo guardado al arrancar. Se cambia en los tests. */
  get conmutadoresEnPines(): Record<IdActuador, Conmutador> {
    return conmutadoresDe(this.modeloEnPines);
  }
  set conmutadoresEnPines(c: Record<IdActuador, Conmutador>) {
    for (const s of this.modeloEnPines.salidas) if (s.id in c) s.conmutador = c[s.id as IdActuador];
  }
  /** Fuera de servicio se puede probar una salida (capacidad `prueba_fuera_de_servicio`). */
  readonly conPruebaFuera: boolean;
  /** Grados que el sustrato está por encima del aire. Se cambia en los tests y con «f calor». */
  sustratoExceso_c = 2.5;
  /** Desde cuándo (uptime_s) no contesta la sonda del sustrato, o `null` si va bien. */
  private sustratoCaidoDesde_s: number | null = null;
  /** Conoce el sensor de luz (capacidad `bh1750`, firmware 0.35.0; opción `sinBh1750`). */
  readonly conBh1750: boolean;
  /** Hay un BH1750 conectado y la placa lo conoce (opción `sensorLuz`). */
  private readonly conSensorLuz: boolean;
  /** Desde cuándo (uptime_s) no contesta el sensor de luz, o `null` si va bien. */
  private luzCaidaDesde_s: number | null = null;
  /** Conoce las sondas de humedad del suelo (capacidad `suelo`, firmware 0.36.0; opción `sinSuelo`). */
  readonly conSuelo: boolean;
  /** Las macetas, sus sondas y su calibración. */
  readonly suelo: SueloSimulado;
  /** Conoce el riego (capacidad `riego`, firmware 0.37.0; opción `sinRiego`). */
  readonly conRiego: boolean;
  /** Conoce otros modelos de sensor (capacidad `modelos_sensor`, firmware 0.38.0; opción `sinModelosSensor`). */
  readonly conModelosSensor: boolean;
  /** Conoce el deshumidificador (capacidad `secado`, firmware 0.39.0; opción `sinSecado`). */
  readonly conSecado: boolean;
  /** El depósito del deshumidificador está lleno: gira y calienta, pero no seca. Se cambia con «f secado». */
  secadorLleno = false;
  /** `uptime_s` en que se apagó por última vez, o el arranque: desde ahí descansa el compresor. */
  private secadoApagadoDesde_s = 0;
  /** Le toca al deshumidificador bajar la humedad (`seca_humedad_`). */
  private secaHumedad = false;
  /** Conoce el aparato de frío (capacidad `frio`, firmware 0.40.0; opción `sinFrio`). */
  readonly conFrio: boolean;
  /** El aparato de frío está averiado: encendido, pero no enfría. Se cambia con «f frio». */
  frioAveriado = false;
  /** `uptime_s` en que se apagó por última vez, o el arranque: desde ahí descansa el compresor. */
  private frioApagadoDesde_s = 0;
  /** El tramo en curso lo arrancó el lazo, no una prueba: lleva el mínimo encendido del compresor. */
  private frioPorLazo = false;
  /** Le toca al aparato de frío bajar la temperatura (`enfria_temperatura_`). */
  private enfriaTemperatura = false;
  /** La caja está en el suelo fijo del frío (`bajo_suelo_frio_`). */
  private bajoSueloFrio = false;
  /** Conoce las sondas del agua (capacidad `ph_ec`, firmware 0.42.0; opción `sinPhEc`). */
  readonly conPhEc: boolean;
  /** Deja la luz siempre apagada (capacidad `luz_apagada`, firmware 0.43.0; opción `sinLuzApagada`). */
  readonly conLuzApagada: boolean;
  /** Programa cada luz por su lado (capacidad `luz_por_canal`, firmware 0.44.0; opción `sinLuzPorCanal`). */
  readonly conLuzPorCanal: boolean;
  /** Cuenta lo que hace para volver a la WiFi (capacidad `recuperacion_red`, firmware 0.45.0; opción `sinRecuperacionRed`). */
  readonly conRecuperacionRed: boolean;
  /** Enciende y apaga luces a mano un tiempo (capacidad `luces_a_mano`, firmware 0.46.0; opción `sinLucesAMano`). */
  readonly conLucesAMano: boolean;
  /** Regula la humedad por VPD (capacidad `humedad_vpd`, firmware 0.47.0; opción `sinHumedadVpd`). */
  readonly conHumedadVpd: boolean;
  /** Conoce el segundo sensor de clima (capacidad `clima_2`, firmware 0.48.0; opción `sinClima2`). */
  readonly conClima2: boolean;
  /** No ventila por un máximo si el aire de fuera no lo bajaría (capacidad `aire_exterior`, firmware 0.49.0; opción `sinAireExterior`). */
  readonly conAireExterior: boolean;
  /** Lo comparado con el aire de fuera en el último ciclo del lazo. */
  private readonly aireExterior = new AireExterior();
  /** Con dos sensores de clima en desacuerdo, nebuliza y calienta solo si los dos lo piden (capacidad `desacuerdo_clima`, firmware 0.50.0; opción `sinDesacuerdoClima`). */
  readonly conDesacuerdoClima: boolean;
  /** Puede dejar la recirculación siempre encendida (capacidad `recirculacion_continua`, firmware 0.51.0; opción `sinRecirculacionContinua`). */
  readonly conRecirculacionContinua: boolean;
  /** Más de dos tramos al día en el ciclo de las consignas (capacidad `tramos`, firmware 0.52.0; opción `sinTramos`). */
  readonly conTramos: boolean;
  /** Lo comparado entre los dos sensores de clima de la caja en el último ciclo del lazo. */
  private readonly desacuerdoClima = new DesacuerdoClima();
  /** Lo que el segundo sensor de clima lee de más (o de menos) que el aire que mide (`desviarClima2`). */
  private desvioClima2 = { humedad_pct: 0, temperatura_c: 0 };
  /** Desde cuándo no contesta el segundo sensor de clima (`soltarClima2`); `null`, contesta. */
  private clima2CaidoDesde_s: number | null = null;
  /** La temperatura suavizada con la que traduce el VPD a humedad (`TemperaturaSuavizada` del firmware); `null` sin lecturas. */
  private temperaturaVpd_c: number | null = null;
  /** El grupo `humedad_objetivo` de `/api/estado`, del último ciclo del lazo. */
  private objetivoHumedad: EstadoHumedadObjetivo = { modo: "humedad", objetivo_pct: null, motivo: "sin_regular", vpd_objetivo_kpa: null, temperatura_c: null };
  /** `PUT /api/luces`: lo pedido y hasta qué `uptime_s`. En RAM: un reinicio las devuelve a su horario. */
  private lucesPedidas: Record<string, { modo: ModoManual; hasta_s: number; brillo_pct: number }> = {};
  /** El agua del depósito de cultivo y sus sondas de pH y de conductividad. */
  readonly agua: AguaSimulada;
  /** Conoce el CO₂ para plantas (capacidad `co2`, firmware 0.41.0; opción `sinCo2`). */
  readonly conCo2: boolean;
  /** La válvula de CO₂; su bloqueo y lo gastado hoy sobreviven a los reinicios, como en la NVS. */
  readonly co2 = new DosificadorCo2();
  /** La botella está vacía o cerrada: la válvula abre y no entra gas. Se cambia con «f botella». */
  botellaVacia = false;
  /** La válvula no cierra: entra gas haya o no pulso. Se cambia con «f fuga». */
  fugaCo2 = false;
  /** Para los tests: la «NVS» no deja guardar el estado del CO₂. */
  falloAlGuardarCo2 = false;
  /** Se extrae aire, se ha pedido o se está renovando (`ventilando_`). */
  private ventilando = false;
  /** Hay una extracción montada que el lazo puede encender. */
  private hayExtraccion = false;
  /** El sensor de CO₂ montado. */
  private readonly modeloCo2: "scd40" | "scd41";
  /** El riego; su bloqueo y lo gastado hoy sobreviven a los reinicios, como en la NVS. */
  readonly riego = new BombaRiego();
  /** La bomba de riego gira sin agua: gasta su dosis y no moja. Se cambia con «f riego». */
  riegoSinAgua = false;
  /** Hay agua en la bandeja. Se cambia en los tests y con «f bandeja»; se llena si se riega de más. */
  aguaEnBandeja = false;
  /** El flotador de la bandeja ya filtrado: 5 s para el agua, 30 s para darla por seca. */
  private bandeja: { conAgua: boolean; cambioDesde_s: number | null; desde_s: number } | null = null;
  /** Para los tests: la «NVS» no deja guardar el estado del riego. */
  falloAlGuardarRiego = false;
  /** Para los tests: la «NVS» no deja guardar la calibración del suelo. */
  falloAlGuardarSuelo = false;
  /** Los focos no dan luz aunque su salida esté encendida. Se cambia en los tests y con «f foco». */
  focoFundido = false;
  /** Luz que entra de fuera, en lux. Se cambia en los tests y con «f claridad». */
  luzDeFuera_lux = 0;
  /** `false` imita un firmware anterior a las ráfagas (opción `sinRafagas`): sus consignas no las traen. */
  readonly conRafagas: boolean;
  /** Si es `false` imita un firmware sin el historial de lecturas: ni la capacidad ni la ruta. */
  conHistorial = true;
  /**
   * Si es `false` imita un firmware sin el registro de arranques: ni la capacidad, ni la
   * ruta, ni `diagnostico.arranques`.
   */
  conRegistro = true;
  /**
   * Registro de arranques (`GET /api/registro`), como el de la NVS del firmware: sobrevive
   * a `reiniciar()` pero no a reiniciar el simulador. Empieza con el arranque 1 en curso.
   */
  private readonly arranques: RegistroArranques = {
    arranques: 1,
    reinicios: [{ n: 1, motivo: "encendido", duracion_s: null }],
  };
  /** Salidas activas a nivel bajo (relés sin puente H/L), como el entorno `esp32dev-reles`. Se cambia en los tests. */
  activoBajo: Partial<Record<IdActuador, boolean>> = {};
  /** Partición de aplicación en marcha; cambia con cada actualización. */
  particion: "app0" | "app1" = "app0";
  /** El firmware recién llegado por OTA está a prueba hasta llevar 60 s en marcha. */
  otaAPrueba = false;
  /** Entre aceptar un firmware y terminar de arrancar: no responde a nada. */
  reiniciando = false;
  /** Bytes de firmware leídos por `POST /api/ota` desde el arranque (para los tests). */
  bytesOtaRecibidos = 0;
  readonly reinicioOtaMs: number;
  readonly arranqueOtaMs: number;
  /**
   * Con un motivo, el firmware que llega por OTA no arranca: la placa se reinicia por él y vuelve
   * al anterior, con los dos arranques en su registro. Se cambia en marcha.
   */
  firmwareNoArranca: MotivoReinicio | null;
  /** El firmware de la otra partición: al que se vuelve si el nuevo falla en su minuto de prueba. */
  private firmwareAnterior: { version: string; particion: "app0" | "app1" } | null = null;
  private readonly temporizadores = new Set<NodeJS.Timeout>();

  // Estado físico de la caja.
  temperatura_c = 19;
  /** Por encima del techo de los calentadores a mano o en prueba (con su histéresis). */
  private sobreTecho = false;
  humedad_pct = 82;
  co2_ppm = 950;

  readonly actuadores: Record<IdActuador, Actuador>;
  private readonly fallos = new Map<SensorId, number>();
  /** Diagnóstico del bus I²C en curso: su código y desde cuándo. */
  private falloBus: { codigo: CodigoBus; desde_s: number } | null = null;
  private ultimaLectura: Record<SensorId, number> = { sht45: 0, scd40: 0 };
  /** Error de medida del SCD40 (lo que da de más). La recalibración lo corrige; se cambia en los tests. */
  desviacionCo2_ppm = 0;
  /** Depósito vacío: los atomizadores se encienden pero no nebulizan. Se cambia en marcha. */
  sinAgua: boolean;
  /** Agua que queda en el depósito, en ml; `null` si no se acaba nunca. */
  deposito_ml: number | null;
  private readonly capacidadDeposito_ml: number | null;
  readonly ambiente: TipoAmbiente;
  /** Lo que se cambia del aire de fuera (`exterior`); se puede mover en marcha. */
  exterior: { temperatura_c?: number; humedad_pct?: number };
  readonly fisica: TipoFisica;
  readonly micelio: NivelMicelio;
  readonly carga: TipoCarga;
  readonly crecimiento: CrecimientoPlantas;
  readonly cupula: boolean;
  /** Segundos que han crecido las plantas: aparte de `reloj_s`, que se puede mover de hora. */
  private crecido_s = 0;
  readonly escenario: NombreEscenario | null;
  /** Sin red: el control sigue pero no responde a nadie. Lo mueven los escenarios. */
  sinRed = false;
  /** Señal WiFi que anuncia, sin el ruido. */
  rssiBase_dbm = -60;
  /** Puerta abierta: el clima de la caja se va al de fuera. */
  puertaAbierta = false;
  /**
   * La lectura de este ciclo falla. Un fallo suelto no da el sensor por caído (hacen falta
   * tres seguidos, o 30 s sin lectura): solo envejece la última lectura válida.
   */
  lecturaFallida: Record<SensorId, boolean> = { sht45: false, scd40: false };
  private readonly registro: ((mensaje: string) => void) | null;
  /** Para los tests: el sensor contesta que no a la recalibración. */
  rechazarCalibracion = false;
  /** `uptime_s` desde el que el SCD40 mide sin fallos ni paradas. */
  private scd40EstableDesde_s = 0;
  /** Tras recalibrar, el SCD40 no tiene lectura hasta su siguiente medida. */
  private scd40SinLectura = false;
  private renovacionDesde_s = 0;
  /** `uptime_s` en que termina la pausa de mantenimiento; `null` si no hay. En RAM, como el firmware. */
  private pausaHasta_s: number | null = null;
  /** La pausa cortó una renovación o le tocaba otra: al terminar se hace entera. */
  private renovacionPendiente = false;
  /** Prueba de salida en curso; `null` si no hay. En RAM, como el firmware. */
  private pruebaEnCurso: { actuador: string; desde_s: number; duracion_s: number; repeticiones: number } | null = null;
  /** `uptime_s` en que terminó (o terminará) la última prueba de cada actuador. */
  private finPrueba_s: Partial<Record<string, number>> = {};
  /**
   * Antirrebote del flotador, como `NivelDeposito` en el firmware: lo que da por bueno, desde
   * cuándo le lleva la contraria la lectura y desde cuándo falta el agua. `null` sin sensor
   * (ajuste `deposito_sensor`) o antes de la primera lectura. En RAM.
   */
  private nivel: { sinAgua: boolean; cambioDesde_s: number | null; desde_s: number } | null = null;
  // Nebulización por ráfagas (`humedad.reposo_s` mayor que 0), como `Rafagas` en el firmware.
  private pideNiebla = false;
  private enRafaga = false;
  private enReposo = false;
  /** `uptime_s` en que empezó la ráfaga o el reposo en curso. */
  private rafagaDesde_s = 0;
  /** Muestras por minuto de las últimas 24 h (`GET /api/historial`). En RAM, como el firmware. */
  private muestrasHistorial: MuestraHistorial[] = [];
  /** Lo acumulado del minuto en curso para su muestra. */
  private minutoHistorial = minutoVacio();
  private enRenovacion = false;
  private ventiladorPorCo2 = false;
  private readonly maximoHumedad = new VigilanteMaximo("humedad", CICLOS_SIN_EFECTO, BLOQUEO_SIN_EFECTO_S);
  private readonly maximoTemperatura = new VigilanteMaximo("temperatura", CICLOS_SIN_EFECTO, BLOQUEO_SIN_EFECTO_S);
  /** El máximo por el que se está extrayendo, que la recirculación acompaña; `null` si no. */
  private motivoMaximo: string | null = null;
  /** Lo que falta para el reintento de una extracción que se ha dejado de insistir (`sin_efecto`). */
  private desistido_s = 0;
  private readonly aleatorio: () => number;
  private readonly archivoConsignas: string | null;
  private readonly archivoAjustes: string | null;
  private readonly archivoServicio: string | null;
  private readonly archivoComposicion: string | null;
  private readonly archivoSuelo: string | null;

  constructor(opciones: OpcionesSimulador) {
    this.nombre = opciones.nombre;
    this.mac = macDeNombre(opciones.nombre);
    this.aleatorio =
      opciones.aleatorio ?? (opciones.semilla === undefined ? Math.random : aleatorioConSemilla(opciones.semilla));
    this.sinAgua = opciones.sinAgua ?? false;
    this.conRafagas = !(opciones.sinRafagas ?? false);
    this.conDeposito = !(opciones.sinDeposito ?? false);
    // La sonda llegó después del sensor de nivel: un firmware sin él tampoco la trae.
    this.conSustrato = this.conDeposito && !(opciones.sinSustrato ?? false);
    // Y la potencia del ventilador, después de la sonda.
    this.conVentiladorPwm = this.conSustrato && !(opciones.sinVentiladorPwm ?? false);
    // Y la polaridad como ajuste, después de la potencia.
    this.conPolaridad = this.conVentiladorPwm && !(opciones.sinPolaridad ?? false);
    this.conPruebaFuera = !(opciones.sinPruebaFuera ?? false);
    this.conNombre = !(opciones.sinNombre ?? false);
    this.conPlaca = !(opciones.sinPlaca ?? false);
    // Y la corrección del SHT45, después de la polaridad y de la ficha de la placa.
    this.conCorreccionSht45 = this.conPolaridad && this.conPlaca && !(opciones.sinCorreccionSht45 ?? false);
    // Y la composición, después de la corrección del SHT45.
    this.conComposicion = this.conCorreccionSht45 && !(opciones.sinComposicion ?? false);
    // Y los pines y las salidas añadidas, después del conmutador.
    this.conSalidasExtra = this.conComposicion && !(opciones.sinSalidasExtra ?? false);
    // Y la hora, la luz, la recirculación y la bomba, después de las salidas añadidas.
    this.conHora = this.conSalidasExtra && !(opciones.sinHora ?? false);
    // Y el modo manual y la NVS en la ficha, después de la hora.
    this.conManual = this.conHora && !(opciones.sinManual ?? false);
    // Y el autoajuste de la ráfaga, después del modo manual.
    this.conAutoajuste = this.conManual && !(opciones.sinAutoajuste ?? false);
    // Y las caídas de la WiFi y los fallos por tipo en la ficha, después del autoajuste.
    this.conDiagnosticoRed = this.conAutoajuste && !(opciones.sinDiagnosticoRed ?? false);
    // Y el ciclo día y noche en la placa, después del diagnóstico de la red.
    this.conCiclo = this.conDiagnosticoRed && !(opciones.sinCiclo ?? false);
    if (this.conCiclo) this.funciones.ciclo = structuredClone(CICLO_DE_FABRICA);
    this.conCorreccionSustrato = this.conCiclo && this.conSustrato && !(opciones.sinCorreccionSustrato ?? false);
    // Y la ráfaga y el reposo como ajustes de la caja, después de la corrección de la sonda.
    this.conRafagasCaja =
      this.conCorreccionSustrato && this.conRafagas && (opciones.conRafagasCaja ?? true);
    // Y `PUT /api/clave`, después de la ráfaga de la caja.
    this.conCambiarClave = this.conRafagasCaja && !(opciones.sinCambiarClave ?? false);
    // Y las piezas que la caja no lleva, después de `PUT /api/clave`.
    this.conPiezasAusentes = this.conCambiarClave && !(opciones.sinPiezasAusentes ?? false);
    // Y los lazos que se apagan, después de las piezas que la caja no lleva.
    this.conLazosApagables = this.conPiezasAusentes && !(opciones.sinLazosApagables ?? false);
    // Y los máximos que ventilan, después de los lazos que se apagan.
    this.conMaximosClima = this.conLazosApagables && !(opciones.sinMaximosClima ?? false);
    // Y la luz regulable y la potencia de cada ventilador, después de los máximos.
    this.conLuzRegulable = this.conMaximosClima && !(opciones.sinLuzRegulable ?? false);
    // Y el sensor de luz, después de la luz regulable.
    this.conBh1750 = this.conLuzRegulable && !(opciones.sinBh1750 ?? false);
    this.conSensorLuz = this.conBh1750 && (opciones.sensorLuz ?? false);
    // Y las sondas de humedad del suelo, después del sensor de luz.
    this.conSuelo = this.conBh1750 && !(opciones.sinSuelo ?? false);
    // Y el riego, después de las sondas de suelo.
    this.conRiego = this.conSuelo && !(opciones.sinRiego ?? false);
    // Y los modelos de sensor, después del riego.
    this.conModelosSensor = this.conRiego && !(opciones.sinModelosSensor ?? false);
    // Y el deshumidificador, después de los modelos.
    this.conSecado = this.conModelosSensor && !(opciones.sinSecado ?? false);
    if (this.conSecado) this.funciones.secado = { ...SECADO_DE_FABRICA };
    // Y el aparato de frío, después del deshumidificador.
    this.conFrio = this.conSecado && !(opciones.sinFrio ?? false);
    if (this.conFrio) this.funciones.frio = { ...FRIO_DE_FABRICA };
    // Y el CO₂ para plantas, después del frío.
    this.conCo2 = this.conFrio && !(opciones.sinCo2 ?? false);
    if (this.conCo2) this.funciones.co2 = { ...CO2_DE_FABRICA };
    // Y las sondas del agua, después del CO₂.
    this.conPhEc = this.conCo2 && !(opciones.sinPhEc ?? false);
    // Y la luz siempre apagada, después de las sondas del agua.
    this.conLuzApagada = this.conPhEc && !(opciones.sinLuzApagada ?? false);
    // Y la programación de cada luz, después de la luz siempre apagada.
    this.conLuzPorCanal = this.conLuzApagada && !(opciones.sinLuzPorCanal ?? false);
    this.conRecuperacionRed = this.conLuzPorCanal && !(opciones.sinRecuperacionRed ?? false);
    this.conLucesAMano = this.conRecuperacionRed && !(opciones.sinLucesAMano ?? false);
    this.conHumedadVpd = this.conLucesAMano && !(opciones.sinHumedadVpd ?? false);
    this.conClima2 = this.conHumedadVpd && !(opciones.sinClima2 ?? false);
    this.conAireExterior = this.conClima2 && !(opciones.sinAireExterior ?? false);
    this.conDesacuerdoClima = this.conAireExterior && !(opciones.sinDesacuerdoClima ?? false);
    this.conRecirculacionContinua = this.conDesacuerdoClima && !(opciones.sinRecirculacionContinua ?? false);
    this.conTramos = this.conRecirculacionContinua && !(opciones.sinTramos ?? false);
    if (this.conTramos && this.funciones.ciclo) this.funciones.ciclo.tramos = [];
    this.agua = new AguaSimulada(this.conPhEc && (opciones.sondasAgua ?? false), !(opciones.aguaSinCalibrar ?? false));
    this.modeloCo2 = opciones.sensorCo2 ?? "scd40";
    if (this.conRiego) this.funciones.riego = structuredClone(RIEGO_DE_FABRICA);
    if (this.conLuzRegulable) this.funciones = conLuzRegulable(this.funciones);
    if (this.conLuzApagada) this.funciones.luz.apagada = false;
    if (this.conRecirculacionContinua) this.funciones.recirculacion.continua = false;
    if (opciones.luzDeArranque) {
      const { encender_min, apagar_min, apagada, ...regulable } = { ...this.funciones.luz, ...opciones.luzDeArranque };
      this.funciones.luz = { encender_min, apagar_min, ...(this.conLuzRegulable ? regulable : {}), ...(this.conLuzApagada ? { apagada } : {}) };
    }
    if (!this.conLazosApagables && this.funciones.ciclo) {
      this.funciones.ciclo.noche = sinLazos(this.funciones.ciclo.noche);
    }
    if (!this.conMaximosClima && this.funciones.ciclo) {
      this.funciones.ciclo.noche = sinMaximos(this.funciones.ciclo.noche);
    }
    if (!this.conCo2 && this.funciones.ciclo) {
      this.funciones.ciclo.noche = sinMinimoCo2(this.funciones.ciclo.noche);
    }
    if (!this.conHumedadVpd && this.funciones.ciclo) {
      this.funciones.ciclo.noche = sinVpd(this.funciones.ciclo.noche);
    }
    if (this.conRafagasCaja && this.funciones.ciclo) {
      this.funciones.ciclo.noche = sinRafagas(this.funciones.ciclo.noche);
    }
    this.sesgoSustrato_c = opciones.sesgoSustrato_c ?? 0;
    this.flotadorRoto = opciones.flotadorRoto ?? false;
    this.sesgoSht45 = {
      humedad_pct: opciones.sesgoSht45?.humedad_pct ?? 0,
      temperatura_c: opciones.sesgoSht45?.temperatura_c ?? 0,
    };
    this.ambiente = opciones.ambiente ?? "constante";
    this.exterior = opciones.exterior ?? {};
    this.fisica = opciones.fisica ?? "juguete";
    this.micelio = opciones.micelio ?? "medio";
    this.crecimiento = { ...CRECIMIENTO_POR_DEFECTO, ...opciones.crecimiento };
    this.cupula = opciones.cupula ?? false;
    this.escenario = opciones.escenario ?? null;
    // El CO₂ solo se enriquece para plantas: con micelio, la caja ya lo tiene de sobra.
    this.carga = esEscenarioDeCo2(this.escenario) ? "plantas" : (opciones.carga ?? "setas");
    this.registro = opciones.registro ?? null;
    this.capacidadDeposito_ml =
      opciones.depositoMl ??
      (this.escenario === "deposito-que-se-vacia"
        ? DEPOSITO_ESCENARIO_ML
        : this.fisica === "realista"
          ? DEPOSITO_REALISTA_ML
          : null);
    this.deposito_ml = this.capacidadDeposito_ml;
    this.archivoConsignas = opciones.archivoConsignas ?? null;
    this.archivoAjustes = opciones.archivoAjustes ?? null;
    this.archivoServicio = opciones.archivoServicio ?? null;
    this.archivoComposicion = opciones.archivoComposicion ?? null;
    this.archivoSuelo = opciones.archivoSuelo ?? null;
    this.suelo = new SueloSimulado(this.leerCalibracionSuelo(opciones.sueloSinCalibrar ?? false));
    this.fueraDeServicio = this.leerServicioGuardado(opciones.fueraDeServicio ?? false);
    this.claveOta = opciones.claveOta ?? null;
    this.tokenEnEscrituras = opciones.tokenEnEscrituras ?? false;
    this.reinicioOtaMs = opciones.reinicioOtaMs ?? 2000;
    this.arranqueOtaMs = opciones.arranqueOtaMs ?? 3000;
    this.firmwareNoArranca = opciones.firmwareNoArranca ?? null;
    this.consignas = this.leerConsignasGuardadas(opciones.consignasDeArranque);
    const fabrica = {
      ...AJUSTES_DE_FABRICA,
      calentador_instalado: opciones.conCalentador ?? true,
      deposito_sensor: opciones.sensorDeposito ?? false,
      sonda_sustrato: opciones.sondaSustrato ?? false,
    };
    const conSegundo = this.conClima2 ? fabrica : sinCorreccionClima2(fabrica);
    const conCorreccion = this.conCorreccionSht45 ? conSegundo : sinCorreccionSht45(conSegundo);
    const conLugar = this.conPhEc ? conCorreccion : sinLugarSonda(conCorreccion);
    const conCorreccionDeLaSonda = this.conCorreccionSustrato ? conLugar : sinCorreccionSustrato(conLugar);
    const conSonda = this.conSustrato ? conCorreccionDeLaSonda : sinSondaSustrato(conCorreccionDeLaSonda);
    const conPotenciaSola = this.conVentiladorPwm ? conSonda : sinPotenciaVentilador(conSonda);
    const conPotencia = this.conAutoajuste ? conPotenciaSola : sinAutoajuste(conPotenciaSola);
    const conocidos = this.conPolaridad
      ? { ...conPotencia, salidas_activas_bajo: leerSalidasActivasBajo(opciones.salidasActivasBajo ?? []) ?? [] }
      : sinPolaridad(conPotencia);
    this.ajustes = this.leerAjustesGuardados(this.conDeposito ? conocidos : sinSensorDeposito(conocidos));
    if (this.conRafagasCaja) this.migrarRafagaCaja();
    // Como el firmware al arrancar: los pines usan la polaridad guardada.
    this.activoBajo = Object.fromEntries(
      (this.ajustes.salidas_activas_bajo ?? opciones.salidasActivasBajo ?? []).map((id) => [id, true]),
    );
    // Y, como el firmware 0.21.0, la composición: después de los ajustes, que la migración
    // necesita la polaridad y la potencia del ventilador.
    if (this.conComposicion) {
      // Los escenarios de riego llevan su bomba y su sonda si no se dice otra cosa, y arrancan con
      // la tierra seca para que la caja riegue enseguida.
      const deRiego = this.conRiego && esEscenarioDeRiego(this.escenario);
      if (deRiego) {
        this.funciones.riego!.modo = "humedad";
        this.suelo.sondas.suelo_1.agua_pct = this.suelo.sondas.suelo_2.agua_pct = 28;
      }
      // El del deshumidificador lleno: fuera hay más humedad que la máxima, así que ventilar no basta.
      const deSecado = this.conSecado && this.escenario === "deshumidificador-lleno";
      if (deSecado) {
        this.funciones.secado = { ...SECADO_DE_ESCENARIO };
        this.consignas.humedad.maxima_pct ??= 96;
        this.exterior = { humedad_pct: 99, ...this.exterior };
      }
      // El del exterior caluroso: ventilar mete aire más caliente, así que hay que enfriar.
      const deFrio = this.conFrio && this.escenario === "exterior-caluroso";
      if (deFrio) {
        this.consignas.temperatura.maxima_c ??= MAXIMA_CALUROSO_C;
        this.exterior = { ...EXTERIOR_CALUROSO, ...this.exterior };
      }
      // Los del CO₂: plantas con luz, un mínimo por encima del aire de fuera y sin autocalibración.
      const deCo2 = this.conCo2 && esEscenarioDeCo2(this.escenario);
      if (deCo2) {
        Object.assign(this.consignas.co2, { ...CONSIGNA_CO2, ...(minimoCo2(this.consignas) === null ? {} : this.consignas.co2) });
        Object.assign(this.funciones.luz, LUZ_DE_CO2);
        this.funciones.co2!.caudal_l_h = CAUDAL_DE_CO2_L_H;
      }
      // El del aire de fuera que cambia: los dos máximos y el segundo sensor fuera de la caja (de otro
      // modelo que el principal, que no pueden compartir dirección).
      const deExterior = this.conAireExterior && esEscenarioDeExterior(this.escenario);
      if (deExterior) {
        this.consignas.humedad.maxima_pct ??= MAXIMOS_DE_EXTERIOR.humedad_pct;
        this.consignas.temperatura.maxima_c ??= MAXIMOS_DE_EXTERIOR.temperatura_c;
        this.exterior = { ...AIRE_FRESCO_Y_SECO };
      }
      // El del sensor que deriva: el segundo sensor dentro de la caja.
      const deDeriva = this.conClima2 && esEscenarioDeDeriva(this.escenario);
      const conExterior: typeof opciones =
        deExterior && !opciones.clima2
          ? { ...opciones, clima2: { modelo: opciones.sensorClima === "bme280" ? "sht31" : "bme280", sitio: "exterior" } }
          : deDeriva && !opciones.clima2
            ? { ...opciones, clima2: { modelo: opciones.sensorClima === "sht31" ? "bme280" : "sht31", sitio: "caja" } }
            : opciones;
      const deEscenario = deRiego
        ? COMPOSICION_DE_RIEGO.salidasExtra
        : deSecado
          ? COMPOSICION_DE_SECADO
          : deFrio
            ? COMPOSICION_DE_FRIO
            : deCo2
              ? COMPOSICION_DE_CO2
              : undefined;
      this.modelo = this.leerComposicionGuardada(
        opciones.conmutadores,
        deEscenario && !opciones.salidasExtra?.length ? deEscenario : opciones.salidasExtra,
        deRiego && Object.keys(opciones.sondasSuelo ?? {}).length === 0
          ? { ...opciones, sondasSuelo: COMPOSICION_DE_RIEGO.sondasSuelo }
          : conExterior,
      );
      this.modeloEnPines = this.conPiezasAusentes ? this.modeloGuardado() : structuredClone(this.modelo);
      this.suelo.reiniciar(this.modeloEnPines.suelo ?? SIN_SONDAS_SUELO);
    }
    this.actuadores = {
      atomizador_a: actuador(this.fijaInstalada("atomizador_a")),
      atomizador_b: actuador(this.fijaInstalada("atomizador_b")),
      ventilador: actuador(this.fijaInstalada("ventilador")),
      calentador: actuador(this.fijaInstalada("calentador")),
    };
    this.crearExtras();
    for (const s of opciones.fallos ?? []) this.fallos.set(s, 0);
    if (opciones.bus) this.fallarBus(opciones.bus);
  }

  /** Lo guardado en el archivo, o los valores de fábrica si no hay nada válido. */
  private leerConsignasGuardadas(deArranque?: Partial<Consignas>): Consignas {
    const archivo = this.archivoConsignas;
    // Lo que falte en el archivo se toma de fábrica, como el firmware con lo que dejó en
    // NVS una versión anterior a las ráfagas.
    const conLazos =
      this.conRafagas && !this.conRafagasCaja ? structuredClone(CONSIGNAS_DE_FABRICA) : sinRafagas(CONSIGNAS_DE_FABRICA);
    // Un firmware anterior al 0.33.0 no lee los máximos guardados aparte por el nuevo.
    const sinLoNuevo = (c: Consignas) => (this.conHumedadVpd ? c : sinVpd(c));
    const conSuyas = (c: Consignas) => sinLoNuevo(!this.conMaximosClima ? sinMaximos(c) : this.conCo2 ? c : sinMinimoCo2(c));
    let fabrica = this.conLazosApagables ? conSuyas(conLazos) : sinLazos(conLazos);
    if (deArranque) {
      const r = combinarYValidar(conLazos, deArranque);
      if (!r.ok) throw new Error(`consignasDeArranque: ${r.detalles.map((d) => `${d.campo} ${d.motivo}`).join("; ")}`);
      fabrica = this.conLazosApagables ? conSuyas(r.consignas) : consignasParaAnterior(r.consignas);
    }
    if (!archivo || !existsSync(archivo)) return fabrica;
    try {
      const guardado = JSON.parse(readFileSync(archivo, "utf8"));
      if (this.conRafagasCaja && typeof guardado?.humedad === "object" && guardado.humedad !== null) {
        // Las de un firmware anterior al 0.29.0: la ráfaga se aparta para los ajustes.
        this.consignasConRafaga = "rafaga_s" in guardado.humedad || "reposo_s" in guardado.humedad;
        this.rafagaGuardadaEnConsignas = rafagaAntigua(guardado);
      }
      if ((!this.conRafagas || this.conRafagasCaja) && typeof guardado?.humedad === "object" && guardado.humedad !== null) {
        delete guardado.humedad.rafaga_s;
        delete guardado.humedad.reposo_s;
      }
      const r = combinarYValidar(conLazos, guardado);
      if (r.ok) return this.conLazosApagables ? conSuyas(r.consignas) : consignasParaAnterior(r.consignas);
      console.warn(`[simulador] ${archivo} no tiene consignas válidas; se usan las de fábrica`);
    } catch (e) {
      console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se usan las de fábrica`);
    }
    return fabrica;
  }

  /** Los ajustes guardados en el archivo sobre `fabrica`, o `fabrica` si no hay nada válido. */
  private leerAjustesGuardados(fabrica: Ajustes): Ajustes {
    const archivo = this.archivoAjustes;
    if (!archivo || !existsSync(archivo)) return fabrica;
    try {
      // Como la NVS tras cambiar de firmware: lo que falte sale de fábrica, y lo que un
      // firmware sin sensor de nivel no conoce (guardado por uno que sí), no se lee.
      const guardado: unknown = JSON.parse(readFileSync(archivo, "utf8"));
      if (!this.conDeposito && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).deposito_sensor;
      }
      if (!this.conSustrato && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).sonda_sustrato;
      }
      if (!this.conVentiladorPwm && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).ventilador_potencia_pct;
      }
      if (!this.conAutoajuste && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).atomizadores_autoajuste;
      }
      if (!this.conPolaridad && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).salidas_activas_bajo;
      }
      if (!this.conCorreccionSht45 && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).correccion_humedad_pct;
        delete (guardado as Record<string, unknown>).correccion_temperatura_c;
      }
      if (!this.conCorreccionSustrato && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).correccion_sustrato_c;
      }
      if (!this.conClima2 && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).correccion_humedad_2_pct;
        delete (guardado as Record<string, unknown>).correccion_temperatura_2_c;
      }
      if (!this.conPhEc && typeof guardado === "object" && guardado !== null) {
        delete (guardado as Record<string, unknown>).sonda_sustrato_en;
      }
      // La ráfaga y el reposo no son de los ajustes que conoce la web: se leen aparte.
      const { resto, rafaga } = apartarRafagaCaja(guardado);
      if (this.conRafagasCaja) {
        const leida = combinarRafagaCaja(RAFAGA_CAJA_DE_FABRICA, rafaga, null, null);
        if (leida.ok) this.rafagaCaja = leida.rafaga;
      }
      const r = combinarYValidarAjustes(fabrica, resto);
      if (r.ok) return r.ajustes;
      console.warn(`[simulador] ${archivo} no tiene ajustes válidos; se usan los de fábrica`);
    } catch (e) {
      console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se usan los de fábrica`);
    }
    return fabrica;
  }

  /**
   * La composición guardada en el archivo, la de `conmutadores` o, sin ninguna de las dos,
   * la deducida en el primer arranque, que se deja guardada como hace el firmware.
   */
  private leerComposicionGuardada(
    declarados?: Partial<Record<IdActuador, Conmutador>>,
    extras?: OpcionesSimulador["salidasExtra"],
    ausentes: Pick<OpcionesSimulador, "sinAtomizadores" | "sinVentilador" | "sinScd40" | "sondasSuelo" | "bandeja" | "sensorClima" | "clima2"> = {},
  ): ModeloComposicion {
    const archivo = this.archivoComposicion;
    const activas = this.ajustes.salidas_activas_bajo ?? [];
    // Con `piezas_ausentes`, el modelo sabe que una fija sin instalar deja libre su pin, y si
    // hay calentador lo dicen los ajustes.
    const conAusentes = (m: ModeloComposicion): ModeloComposicion => {
      if (!this.conPiezasAusentes) return m;
      if (this.conSuelo) m.suelo ??= { ...SIN_SONDAS_SUELO };
      if (this.conRiego) m.bandeja ??= null;
      if (this.conModelosSensor) m.modeloClima ??= MODELO_CLIMA_DE_FABRICA;
      if (this.conClima2) m.clima2 ??= { ...CLIMA_2_DE_FABRICA };
      m.piezasAusentes = true;
      m.scd40Instalado ??= true;
      m.salidas[IDS_ACTUADOR.indexOf("calentador")].instalada = this.ajustes.calentador_instalado;
      return m;
    };
    if (archivo && existsSync(archivo)) {
      try {
        const crudo: unknown = JSON.parse(readFileSync(archivo, "utf8"));
        // La primera versión con composición solo entiende los conmutadores.
        const leida = this.conSalidasExtra
          ? leerModeloGuardado(
              crudo,
              activas,
              this.funcionesSoportadas(),
              this.conPiezasAusentes ? { calentadorInstalado: this.ajustes.calentador_instalado } : undefined,
              this.conLuzRegulable,
              this.conSuelo,
              this.conRiego,
              this.conModelosSensor,
              this.conClima2,
            )
          : null;
        if (leida) return leida;
        const conmutadores = leerComposicionGuardada(crudo);
        if (conmutadores && !this.conSalidasExtra) return modeloDeFabrica(conmutadores, activas);
        console.warn(`[simulador] ${archivo} no tiene una composición válida; se deduce de los ajustes`);
      } catch (e) {
        console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se deduce de los ajustes`);
      }
      // Como el firmware 0.21.0 con pines: arranca con la de fábrica, no la sobrescribe y lo
      // cuenta en `fallos` hasta que un PUT la arregle.
      if (this.conSalidasExtra) {
        this.composicionInvalida = true;
        return conAusentes(modeloDeFabrica(composicionDeArranque(activas, this.ajustes.ventilador_potencia_pct), activas));
      }
    }
    const conmutadores = declarados
      ? { ...conmutadoresSinDeclarar(), ...declarados }
      : composicionDeArranque(activas, this.ajustes.ventilador_potencia_pct);
    const modelo = modeloDeFabrica(conmutadores, activas);
    if (this.conSalidasExtra) {
      for (const e of extras ?? []) {
        modelo.salidas.push({ conmutador: "sin_declarar", activoBajo: false, pinPulso: null, instalada: true, ...e });
      }
    }
    if (this.conPiezasAusentes) {
      conAusentes(modelo);
      for (const s of modelo.salidas.slice(0, IDS_ACTUADOR.length)) {
        if (ausentes.sinAtomizadores && (s.id === "atomizador_a" || s.id === "atomizador_b")) s.instalada = false;
        if (ausentes.sinVentilador && s.id === "ventilador") s.instalada = false;
      }
      if (ausentes.sinScd40) modelo.scd40Instalado = false;
      if (modelo.suelo) Object.assign(modelo.suelo, ausentes.sondasSuelo);
      if (this.conRiego) modelo.bandeja = ausentes.bandeja ?? null;
      if (this.conModelosSensor) modelo.modeloClima = ausentes.sensorClima ?? MODELO_CLIMA_DE_FABRICA;
      if (this.conClima2 && ausentes.clima2) {
        modelo.clima2 = { instalado: true, modelo: ausentes.clima2.modelo, sitio: ausentes.clima2.sitio ?? "caja" };
        // Lo que el firmware no dejaría declarar tampoco se monta.
        const choque = errorClima2(modelo);
        if (choque) throw new Error(`El segundo sensor de clima ${choque.motivo}`);
      }
      // Como al aceptar un `PUT`: si una añadida usa el pin de una que no está, el guardado se aparta.
      aparcarAusentes(modelo);
    }
    if (archivo) guardarJson(archivo, this.conSalidasExtra ? modeloParaGuardar(modelo) : composicionParaGuardar(conmutadores));
    return modelo;
  }

  /** Las funciones con las que deja crear salidas (`funciones` de `/api/composicion`). */
  funcionesSoportadas(): FuncionSalida[] {
    if (!this.conHora) return [...FUNCIONES_BASICAS];
    return [...FUNCIONES_BASICAS, ...FUNCIONES_CON_CAPACIDAD.filter((f) => (f !== "riego" || this.conRiego) && (f !== "secado" || this.conSecado) && (f !== "frio" || this.conFrio) && (f !== "co2" || this.conCo2))];
  }

  /** La salida de la bomba de rellenado montada, si la hay (como mucho una). */
  bombaMontada(): { id: string; funcion: FuncionSalida; a: Actuador } | undefined {
    return this.conHora ? this.extras.find((e) => e.funcion === "rellenado" && e.a.instalado) : undefined;
  }

  /** La salida de riego montada, si la hay (como mucho una). */
  riegoMontado(): { id: string; funcion: FuncionSalida; a: Actuador } | undefined {
    return this.conRiego ? this.extras.find((e) => e.funcion === "riego" && e.a.instalado) : undefined;
  }

  /** El deshumidificador montado, si lo hay (como mucho uno). */
  secadoMontado(): { id: string; funcion: FuncionSalida; a: Actuador } | undefined {
    return this.conSecado ? this.extras.find((e) => e.funcion === "secado" && e.a.instalado) : undefined;
  }

  /** Lo que le falta al compresor para poder arrancar: vale también para una prueba y tras un reinicio. */
  private reposoCompresor_s(): number {
    if (this.secadoMontado()?.a.encendido) return 0;
    return Math.max(0, SECADO_REPOSO_COMPRESOR_S - (this.uptime_s - this.secadoApagadoDesde_s));
  }

  /** El aparato de frío montado, si lo hay (como mucho uno). */
  frioMontado(): { id: string; funcion: FuncionSalida; a: Actuador } | undefined {
    return this.conFrio ? this.extras.find((e) => e.funcion === "frio" && e.a.instalado) : undefined;
  }

  /** El aparato de frío lleva compresor (lo de la composición del arranque). */
  private frioConCompresor(): boolean {
    return this.modeloEnPines.salidas.find((s) => s.funcion === "frio")?.aparato !== "otro";
  }

  /**
   * Lo que le falta al compresor del frío para poder arrancar: su reposo o, si lo que le queda del
   * tiempo máximo no da para su mínimo encendido, la pausa entera, que pone la cuenta a cero.
   */
  private reposoFrio_s(): number {
    const a = this.frioMontado()?.a;
    if (!a || a.encendido || !this.frioConCompresor()) return 0;
    const { maximo_s, pausa_s } = this.tiemposFrio();
    const espera_s = a.acumulado_s + FRIO_MINIMO_ENCENDIDO_S > maximo_s ? pausa_s : FRIO_REPOSO_COMPRESOR_S;
    return Math.max(0, espera_s - (this.uptime_s - this.frioApagadoDesde_s));
  }

  /** El máximo encendido y la pausa del frío, con sus topes. */
  private tiemposFrio(): { maximo_s: number; pausa_s: number } {
    const { max_s, pausa_s } = this.funciones.frio!;
    return { maximo_s: Math.min(max_s, RANGOS_FRIO.max_s[1]), pausa_s: Math.max(pausa_s, RANGOS_FRIO.pausa_s[0]) };
  }

  /** El compresor del frío, arrancado por el lazo, aún no ha cumplido su mínimo encendido. */
  private frioEnMinimo(dt: number): boolean {
    const a = this.frioMontado()?.a;
    return a?.encendido === true && this.frioPorLazo && this.frioConCompresor() && a.encendido_s + dt < FRIO_MINIMO_ENCENDIDO_S;
  }

  /** La válvula de CO₂ montada, si la hay (como mucho una). */
  co2Montado(): { id: string; funcion: FuncionSalida; a: Actuador } | undefined {
    return this.conCo2 ? this.extras.find((e) => e.funcion === "co2" && e.a.instalado) : undefined;
  }

  /** `POST /api/co2/desbloquear` ya autorizado. Lanza si la «NVS» no deja. */
  desbloquearCo2() {
    if (this.co2.causa) {
      if (this.falloAlGuardarCo2) throw new Error("la NVS no responde");
      this.co2.desbloquear();
    }
    return this.co2.json(this.uptime_s, this.funciones.co2!);
  }

  /** Algún calentador encendido: por el lazo, a mano o en prueba. */
  private calentadorEncendido(): boolean {
    return this.actuadores.calentador.encendido || this.extras.some((e) => e.funcion === "calor" && e.a.encendido);
  }

  /** Algún atomizador encendido: por el lazo, a mano o en prueba. */
  private nebuliza(): boolean {
    const { atomizador_a, atomizador_b } = this.actuadores;
    return atomizador_a.encendido || atomizador_b.encendido || this.extras.some((e) => e.funcion === "humedad" && e.a.encendido);
  }

  /** `POST /api/riego/desbloquear` ya autorizado. Lanza si la «NVS» no deja. */
  desbloquearRiego() {
    if (this.falloAlGuardarRiego) throw new Error("la NVS no responde");
    this.riego.desbloquear();
    return this.riego.json(this.uptime_s, this.funciones.riego!);
  }

  /** El flotador de la bandeja marca agua, ya filtrado. */
  bandejaConAgua(): boolean {
    return this.bandeja?.conAgua ?? false;
  }

  /** Su antirrebote, como el del depósito. */
  private leerBandeja(): void {
    if (typeof this.modeloEnPines.bandeja !== "number") {
      this.bandeja = null;
      return;
    }
    this.bandeja ??= { conAgua: this.aguaEnBandeja, cambioDesde_s: null, desde_s: this.uptime_s };
    const b = this.bandeja;
    if (this.aguaEnBandeja === b.conAgua) {
      b.cambioDesde_s = null;
      return;
    }
    b.cambioDesde_s ??= this.uptime_s;
    if (this.uptime_s - b.cambioDesde_s < (b.conAgua ? DEPOSITO_CON_AGUA_S : DEPOSITO_SIN_AGUA_S)) return;
    this.bandeja = { conAgua: this.aguaEnBandeja, cambioDesde_s: null, desde_s: b.cambioDesde_s };
  }

  /** `GET /api/hora` y la respuesta del `PUT`. */
  hora() {
    return this.reloj.json(this.uptime_s);
  }

  /** `POST /api/rellenado/rearmar` ya validado: la bomba vuelve a reposo. */
  rearmarBomba() {
    this.bomba.rearmar();
    return this.bomba.json(this.uptime_s, this.funciones.rellenado.pausa_s);
  }

  /**
   * Si la caja lleva una de las cuatro salidas de siempre. Con `piezas_ausentes`, lo que diga
   * la composición del arranque (`modeloEnPines`); el calentador, además, el ajuste
   * `calentador_instalado`, que lo puede quitar en marcha. Sin ella, todas menos el calentador.
   */
  private fijaInstalada(id: IdActuador): boolean {
    const enPines = !this.conPiezasAusentes || (this.modeloEnPines.salidas.find((s) => s.id === id)?.instalada ?? true);
    return enPines && (id !== "calentador" || this.ajustes.calentador_instalado);
  }

  /** La caja lleva el SCD40 (sin `piezas_ausentes`, siempre): lo de la composición del arranque. */
  get conScd40(): boolean {
    return llevaScd40(this.modeloEnPines);
  }

  /** Los actuadores de las salidas añadidas que usan los pines, en su orden. */
  private crearExtras(): void {
    this.extras = this.modeloEnPines.salidas
      .filter((s) => !(IDS_ACTUADOR as readonly string[]).includes(s.id))
      .map((s) => ({ id: s.id, funcion: s.funcion, a: actuador(s.instalada) }));
    // Como el firmware al arrancar: cada ventilador añadido, con su potencia. Con una composición
    // que no se entiende no se toca: se perdería la que tienen.
    if (this.conLuzRegulable && !(this.composicionInvalida && this.funciones.potencias)) {
      this.funciones.potencias = repartirPotencias(
        this.modeloEnPines.salidas,
        this.funciones.potencias,
        this.ajustes.ventilador_potencia_pct ?? 100,
      );
    }
    // Y cada luz, con su programación si la tenía.
    if (this.conLuzPorCanal && !(this.composicionInvalida && this.funciones.luces)) {
      this.funciones.luces = repartirLuces(this.modeloEnPines.salidas, this.funciones.luces);
    }
  }

  /** Una luz declarada como que calienta la caja (lo de la composición del arranque). */
  private calienta(id: string): boolean {
    return this.conLuzRegulable && this.modeloEnPines.salidas.find((s) => s.id === id)?.calienta === true;
  }

  /**
   * A qué potencia va una salida encendida, de 0 a 100: el ventilador, la de los ajustes; los
   * añadidos, la suya (antes del 0.34.0, la del ventilador); la luz, su brillo. Lo que no va por
   * PWM, 100.
   */
  private potenciaDe(id: string): number {
    if (id === "ventilador") return this.potenciaVentilador_pct();
    if (!this.regulada(id)) return 100;
    if (this.funcionDe(id) === "luz") return this.brilloLuces[id] ?? 100;
    return this.conLuzRegulable ? (this.funciones.potencias?.[id] ?? 100) : this.potenciaVentilador_pct();
  }

  /** Lo que calientan la caja las luces encendidas, en °C por segundo. */
  private calorDeLuces_c_s(): number {
    return this.extras
      .filter((e) => e.funcion === "luz" && e.a.encendido)
      .reduce((suma, e) => suma + (this.calienta(e.id) ? FOCO_C_POR_S : LUZ_C_POR_S) * (this.potenciaDe(e.id) / 100), 0);
  }

  /** El actuador de una salida, de las de siempre o añadida; `undefined` si no existe. */
  actuadorDe(id: string): Actuador | undefined {
    return (this.actuadores as Record<string, Actuador>)[id] ?? this.extras.find((e) => e.id === id)?.a;
  }

  /** La función de una salida. */
  funcionDe(id: string): FuncionSalida {
    return (FUNCIONES_FIJAS as Record<string, FuncionSalida>)[id] ?? this.extras.find((e) => e.id === id)?.funcion ?? "humedad";
  }

  /** Las salidas que se pueden probar (`POST /api/prueba`): las de siempre y las añadidas en uso. */
  salidasProbables(): { id: string; funcion: FuncionSalida; calienta?: boolean }[] {
    return [
      ...IDS_ACTUADOR.map((id) => ({ id, funcion: FUNCIONES_FIJAS[id] as FuncionSalida })),
      ...this.extras.map((e) => ({ id: e.id, funcion: e.funcion, calienta: this.calienta(e.id) })),
    ];
  }

  /** GPIO de una salida en uso. */
  pinDe(id: string): number {
    return this.modeloEnPines.salidas.find((s) => s.id === id)?.pin ?? PINES[id as IdActuador] ?? -1;
  }

  /** La polaridad que usan los pines de una salida. */
  activoBajoDe(id: string): boolean {
    if ((IDS_ACTUADOR as readonly string[]).includes(id)) return this.activoBajo[id as IdActuador] ?? false;
    return this.modeloEnPines.salidas.find((s) => s.id === id)?.activoBajo ?? false;
  }

  /**
   * Las salidas que van por PWM ahora, con su canal LEDC, como el firmware: las que lo piden
   * (de fábrica, las de extracción) con un conmutador que lo admite, en su orden, hasta `MAX_PWM`. Sin la capacidad, solo el
   * ventilador con la regla de antes.
   */
  canalesPwm(): Map<string, number> {
    const canales = new Map<string, number>();
    if (!this.conVentiladorPwm) return canales;
    if (!this.conSalidasExtra) {
      if (this.ventiladorRegulable()) canales.set("ventilador", 0);
      return canales;
    }
    for (const [i, s] of this.modeloEnPines.salidas.entries()) {
      if (canales.size >= MAX_PWM) break;
      // Una de siempre que la caja no lleva no gasta canal.
      if (fijaAusente(this.modeloEnPines, i)) continue;
      if (salidaConPwm({ ...s, activoBajo: this.activoBajoDe(s.id) })) canales.set(s.id, canales.size);
    }
    return canales;
  }

  /**
   * La composición guardada con la polaridad de las cuatro de siempre de los ajustes y, con
   * `piezas_ausentes`, con el calentador como diga `calentador_instalado` (su única fuente,
   * como `composicion_vigente` en api.cpp).
   */
  modeloGuardado(): ModeloComposicion {
    const activas = this.ajustes.salidas_activas_bajo ?? [];
    const m = structuredClone(this.modelo);
    for (const s of m.salidas) {
      if ((IDS_ACTUADOR as readonly string[]).includes(s.id)) s.activoBajo = activas.includes(s.id as IdActuador);
      if (this.conPiezasAusentes && s.id === "calentador") s.instalada = this.ajustes.calentador_instalado;
    }
    return m;
  }

  /**
   * `null` si el calentador se puede volver a instalar con `calentador_instalado: true`; si su
   * pin lo usa ya otra cosa (quedó libre al quitarlo), el detalle del `422`, como api.cpp.
   */
  choqueAlInstalarCalentador(): DetalleError | null {
    if (!this.conPiezasAusentes || this.ajustes.calentador_instalado) return null;
    const m = this.modeloGuardado();
    const calentador = m.salidas[IDS_ACTUADOR.indexOf("calentador")];
    calentador.instalada = true;
    if (validarModelo(m, this.funcionesSoportadas()).length === 0) return null;
    return {
      campo: "calentador_instalado",
      motivo: `el GPIO ${calentador.pin} del calentador ya lo usa otra cosa: instálalo con otro pin en /api/composicion (salidas.calentador)`,
    };
  }

  /** `true` si el pin del calentador se configuró al arrancar: si no, instalarlo pide reiniciar. */
  calentadorConfigurado(): boolean {
    return !this.conPiezasAusentes || (this.modeloEnPines.salidas[IDS_ACTUADOR.indexOf("calentador")]?.instalada ?? true);
  }

  /** Lo guardado en el archivo, o `fabrica` si no hay nada válido. */
  private leerServicioGuardado(fabrica: boolean): boolean {
    const archivo = this.archivoServicio;
    if (!archivo || !existsSync(archivo)) return fabrica;
    try {
      const guardado = JSON.parse(readFileSync(archivo, "utf8")) as { fuera_de_servicio?: unknown };
      if (typeof guardado?.fuera_de_servicio === "boolean") return guardado.fuera_de_servicio;
      console.warn(`[simulador] ${archivo} no dice si la caja está fuera de servicio; se usa ${fabrica}`);
    } catch (e) {
      console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se usa ${fabrica}`);
    }
    return fabrica;
  }

  /**
   * Cambia el nombre, como `PUT /api/nombre` con un nombre ya validado: si es el mismo no
   * hace nada; si no, lo «guarda» (lanza si la NVS falla, sin cambiar nada) y lo vuelve a
   * anunciar. La MAC no cambia. No se guarda entre arranques del simulador.
   */
  cambiarNombre(nombre: string): CambioNombre {
    const anterior = this.nombre;
    if (nombre !== anterior) {
      if (this.falloAlGuardarNombre) throw new Error("la NVS no responde");
      this.nombre = nombre;
      this.alRenombrar?.(anterior, nombre);
    }
    return { nombre, host: `setops-${nombre}.local`, reinicio: false };
  }

  /** Respuesta de `GET` y `PUT /api/servicio`. */
  servicio(): Servicio {
    return { fuera_de_servicio: this.fueraDeServicio };
  }

  /**
   * Pone la caja fuera de servicio o la reactiva, como `PUT /api/servicio`: primero se
   * guarda y solo después se aplica (si no se puede guardar, lanza y no cambia nada). Al
   * salir de servicio se acaban la pausa y la prueba que hubiera. Apaga al momento; en el
   * firmware, en el siguiente ciclo del lazo.
   */
  cambiarServicio(fuera: boolean): Servicio {
    if (fuera === this.fueraDeServicio) return this.servicio();
    if (this.falloAlGuardarServicio) throw new Error("la NVS no responde");
    if (this.archivoServicio) guardarJson(this.archivoServicio, { fuera_de_servicio: fuera });
    this.fueraDeServicio = fuera;
    if (fuera) {
      this.pausaHasta_s = null;
      if (this.pruebaEnCurso) {
        this.finPrueba_s[this.pruebaEnCurso.actuador] = this.uptime_s;
        this.pruebaEnCurso = null;
      }
    }
    this.controlar(0);
    return this.servicio();
  }

  /**
   * El tramo del ciclo día y noche con el que regula (`tramo_en_vigor` del firmware): noche solo
   * con el ciclo activo y la hora de pared dentro de su tramo; sin hora, de día.
   */
  tramoEnVigor(): "dia" | "noche" {
    return tramoDeLaPlaca(this.funciones.ciclo, this.reloj.minutoDelDia(this.uptime_s));
  }

  /** El tramo de más del ciclo que rige (`tramo_extra_en_vigor` del firmware): su índice en `ciclo.tramos`, o `null`. */
  extraEnVigor(): number | null {
    return extraDeLaPlaca(this.funciones.ciclo, this.reloj.minutoDelDia(this.uptime_s));
  }

  /** Las consignas con las que regula el lazo: las del tramo de más que rija, las de noche del ciclo en su tramo, o las de día. */
  consignasEnVigor(): Consignas {
    const ciclo = this.funciones.ciclo;
    const extra = this.extraEnVigor();
    if (ciclo && extra !== null) return ciclo.tramos![extra].consignas;
    return ciclo && this.tramoEnVigor() === "noche" ? ciclo.noche : this.consignas;
  }

  /** El grupo `ciclo` de `/api/estado`; `extra`, solo con la capacidad `tramos`. */
  cicloDelEstado(): { activo: boolean; tramo: "dia" | "noche"; sin_hora: boolean; extra?: number | null } {
    const activo = this.funciones.ciclo?.activo ?? false;
    return {
      activo,
      tramo: this.tramoEnVigor(),
      sin_hora: activo && !this.reloj.valida(),
      ...(this.conTramos ? { extra: this.extraEnVigor() } : {}),
    };
  }

  /** La pausa de seguridad más corta de los tramos de más del ciclo, o `null` si no hay ninguno. */
  pausaDeLosTramos(): number | null {
    const tramos = this.funciones.ciclo?.tramos ?? [];
    return tramos.length > 0 ? Math.min(...tramos.map((t) => t.consignas.tiempos_maximos.pausa_s)) : null;
  }

  /** Lo que admite el cuerpo de una petición: 4 KiB desde el 0.52.0, 2 KiB antes. */
  limiteCuerpo(): number {
    return this.conTramos ? 4096 : 2048;
  }

  /**
   * Al arrancar, como el firmware 0.29.0 (`migrar_rafaga`): la ráfaga afinada en las consignas
   * de día de un firmware anterior (`reposo_s` > 0) pasa a los ajustes; si no, quedan los
   * guardados o los de fábrica. El reposo, siempre por debajo de las dos pausas. Si cambia algo
   * o las consignas guardadas aún traían la ráfaga, se reescriben ajustes y consignas.
   */
  private migrarRafagaCaja(): void {
    const antes = this.rafagaCaja;
    this.rafagaCaja = migrarRafagaCaja(
      antes,
      this.rafagaGuardadaEnConsignas,
      this.consignas,
      this.funciones.ciclo?.noche ?? null,
    );
    const cambia =
      antes.atomizadores_rafaga_s !== this.rafagaCaja.atomizadores_rafaga_s ||
      antes.atomizadores_reposo_s !== this.rafagaCaja.atomizadores_reposo_s;
    if (cambia && this.archivoAjustes) guardarJson(this.archivoAjustes, this.ajustesJson());
    if (this.consignasConRafaga && this.archivoConsignas) guardarJson(this.archivoConsignas, this.consignas);
    this.rafagaGuardadaEnConsignas = null;
    this.consignasConRafaga = false;
  }

  /**
   * `/api/ajustes` como lo da el firmware: los ajustes y, con `conRafagasCaja`, la ráfaga y el
   * reposo detrás de `atomizadores_autoajuste`.
   */
  ajustesJson(): Record<string, unknown> {
    if (!this.conRafagasCaja) return { ...this.ajustes };
    const salida: Record<string, unknown> = {};
    let puesta = false;
    for (const [campo, valor] of Object.entries(this.ajustes)) {
      salida[campo] = valor;
      if (campo === "atomizadores_autoajuste") {
        Object.assign(salida, this.rafagaCaja);
        puesta = true;
      }
    }
    if (!puesta) Object.assign(salida, this.rafagaCaja);
    return salida;
  }

  /** Aplica consignas ya validadas y las guarda (como el firmware en NVS). */
  aplicarConsignas(consignas: Consignas): void {
    if (this.archivoConsignas) guardarJson(this.archivoConsignas, consignas);
    this.consignas = consignas;
  }

  /**
   * Aplica ajustes ya validados y los guarda. Como el firmware: quitar el calentador lo
   * apaga (en el firmware, en el siguiente ciclo del lazo) y ponerlo lo deja decidir.
   */
  aplicarAjustes(ajustes: Ajustes, rafaga: RafagaCaja = this.rafagaCaja): void {
    const anteriores = { ajustes: this.ajustes, rafaga: this.rafagaCaja };
    this.ajustes = ajustes;
    this.rafagaCaja = rafaga;
    try {
      if (this.archivoAjustes) guardarJson(this.archivoAjustes, this.ajustesJson());
    } catch (e) {
      this.ajustes = anteriores.ajustes;
      this.rafagaCaja = anteriores.rafaga;
      throw e;
    }
    // Un calentador que no estaba al arrancar no tiene el pin configurado: sigue sin instalar
    // hasta el reinicio (lo pide quien llama, como `guardar_ajustes` en main.cpp).
    const calentador = this.actuadores.calentador;
    const lleva = ajustes.calentador_instalado && this.calentadorConfigurado();
    if (calentador.instalado !== lleva) Object.assign(calentador, actuador(lleva));
  }

  /** `true` si el SCD40 lleva `SCD40_ESTABLE_TRAS_S` midiendo sin fallos: se puede recalibrar. */
  scd40Preparado(): boolean {
    return this.sensorOk("scd40") && this.uptime_s - this.scd40EstableDesde_s >= SCD40_ESTABLE_TRAS_S;
  }

  /**
   * Recalibración forzada, como `POST /api/calibracion/co2` en el firmware: la medida pasa a
   * coincidir con la referencia y el sensor se queda sin lectura hasta la siguiente (el
   * ventilador, mientras, solo renueva). Devuelve `null` si el sensor la rechaza.
   */
  calibrarCo2(referencia_ppm: number): CalibracionCo2 | null {
    // Aceptada o no, la medida se ha parado: la lectura anterior ya no vale.
    this.scd40SinLectura = true;
    this.scd40EstableDesde_s = this.uptime_s;
    if (this.rechazarCalibracion) return null;
    const correccion_ppm = Math.round(referencia_ppm - (this.co2_ppm + this.desviacionCo2_ppm));
    this.desviacionCo2_ppm += correccion_ppm;
    return { referencia_ppm, correccion_ppm };
  }

  /** La calibración guardada o, sin ella, la de las sondas simuladas (o ninguna, `sinCalibrar`). */
  private leerCalibracionSuelo(sinCalibrar: boolean): CalibracionesSuelo {
    const ninguna: CalibracionesSuelo = { suelo_1: null, suelo_2: null };
    if (this.archivoSuelo && existsSync(this.archivoSuelo)) {
      try {
        const r = combinarCalibraciones(ninguna, JSON.parse(readFileSync(this.archivoSuelo, "utf8")));
        if (r.ok) return r.calibraciones;
      } catch {
        // Como el firmware con una clave que no vale: sin calibrar.
      }
      return ninguna;
    }
    return sinCalibrar ? ninguna : { suelo_1: { ...SONDA_SIMULADA }, suelo_2: { ...SONDA_SIMULADA } };
  }

  /** `PUT /api/calibracion/suelo` ya validado y autorizado. Lanza si la «NVS» no deja. */
  calibrarSuelo(calibraciones: CalibracionesSuelo): void {
    if (this.falloAlGuardarSuelo) throw new Error("la NVS no responde");
    if (this.archivoSuelo) guardarJson(this.archivoSuelo, calibraciones);
    this.suelo.calibraciones = calibraciones;
    this.suelo.revisar(this.uptime_s);
  }

  /** `pausa` de `/api/estado` y respuesta de `POST` y `DELETE /api/pausa`. */
  pausa(): Pausa {
    const restante_s = this.pausaHasta_s === null ? 0 : Math.max(0, this.pausaHasta_s - this.uptime_s);
    return { activa: restante_s > 0, restante_s };
  }

  /**
   * Empieza la pausa de mantenimiento o la alarga (nunca la acorta), como `POST /api/pausa`.
   * Apaga todo al momento; en el firmware, en el siguiente ciclo del lazo.
   */
  pausar(duracion_s: number): Pausa {
    if (duracion_s > this.pausa().restante_s) this.pausaHasta_s = this.uptime_s + duracion_s;
    // Quien pausa va a abrir la caja: la prueba a medias se corta.
    if (this.pruebaEnCurso) {
      this.finPrueba_s[this.pruebaEnCurso.actuador] = this.uptime_s;
      this.pruebaEnCurso = null;
    }
    this.controlar(0);
    return this.pausa();
  }

  /** Termina la pausa, como `DELETE /api/pausa`. El lazo vuelve a decidir desde apagado. */
  reanudar(): Pausa {
    this.pausaHasta_s = null;
    this.controlar(0);
    return this.pausa();
  }

  /** La prueba en curso con lo que dura entera, o `null` si no hay o ya terminó. */
  private pruebaVigente(): { actuador: string; pasado_s: number; total_s: number; duracion_s: number } | null {
    const p = this.pruebaEnCurso;
    if (!p) return null;
    const total_s = duracionTotal_s(p.duracion_s, p.repeticiones);
    const pasado_s = this.uptime_s - p.desde_s;
    return pasado_s < total_s ? { actuador: p.actuador, pasado_s, total_s, duracion_s: p.duracion_s } : null;
  }

  /** `prueba` de `/api/estado` y respuesta de `POST /api/prueba`. */
  prueba(): Prueba {
    const p = this.pruebaVigente();
    return p
      ? { activa: true, actuador: p.actuador, restante_s: p.total_s - p.pasado_s }
      : { activa: false, actuador: null, restante_s: 0 };
  }

  /**
   * Prueba de una salida, como `POST /api/prueba` con la petición ya validada: la enciende
   * `duracion_s` segundos `repeticiones` veces y la apaga sola. Los mismos rechazos que el
   * firmware. Enciende al momento; en el firmware, en el siguiente ciclo del lazo.
   */
  probar(actuador: string, duracion_s: number, repeticiones = 1): Prueba | RechazoPrueba {
    const no = (codigo: string, mensaje: string): RechazoPrueba => ({ ok: false, codigo, mensaje });
    const a = this.actuadorDe(actuador);
    if (!a) return no("no_instalado", "Esta caja no lleva ese actuador");
    // Solo un firmware sin `prueba_fuera_de_servicio` rechaza la caja fuera de servicio.
    if (this.fueraDeServicio && !this.conPruebaFuera) {
      return no("fuera_de_servicio", "La caja está fuera de servicio; ponla en servicio antes de probar");
    }
    // El orden de los 409 es el de `probar_salida` en api.cpp: el depósito y la bomba
    // bloqueada se miran antes que la prueba en curso, la instalación y la pausa.
    const riego = this.funcionDe(actuador) === "riego";
    if (this.depositoSinAgua() && (riego || this.funcionDe(actuador) === "humedad")) {
      return no("sin_agua", "El flotador no detecta agua en el depósito; no se ha encendido nada");
    }
    // La bomba bloqueada no se prueba: primero hay que mirar el depósito y rearmarla.
    if (this.funcionDe(actuador) === "rellenado" && this.bomba.estado === "bloqueada") {
      return no(
        "rellenado_bloqueado",
        "La bomba de rellenado está bloqueada; revisa el depósito y rearmala antes de probarla. No se ha encendido nada",
      );
    }
    // El riego: ni bloqueado, ni con agua en la bandeja, ni pasando de su tope diario, al que suma.
    if (riego && this.funciones.riego) {
      if (this.riego.causa) {
        return no("riego_bloqueado", "El riego está bloqueado; revisa el agua, el tubo y la sonda y quita el bloqueo antes de probarlo. No se ha encendido nada");
      }
      if (this.bandejaConAgua()) return no("bandeja_con_agua", "Hay agua en la bandeja; vacíala antes de probar. No se ha encendido nada");
      if (this.riego.segundosHoy(this.uptime_s) + duracion_s * repeticiones > this.funciones.riego.max_dia_s) {
        return no("tope_diario", "La prueba no cabe en el tope de riego de hoy. No se ha encendido nada");
      }
    }
    const secado = this.funcionDe(actuador) === "secado";
    if (secado && this.nebuliza()) {
      return no("con_niebla", "Hay un atomizador encendido; espera a que termine para probar el deshumidificador. No se ha encendido nada");
    }
    const frio = this.funcionDe(actuador) === "frio";
    if (frio && this.calentadorEncendido()) {
      return no("con_calor", "Hay un calentador encendido; espera a que termine para probar el aparato de frío. No se ha encendido nada");
    }
    // La válvula de CO₂: la pausa entre aperturas la dice `bloqueado`.
    const deCo2 = this.funcionDe(actuador) === "co2" && this.co2Montado() !== undefined;
    if (deCo2) {
      if (this.co2.causa) {
        return no("co2_bloqueado", "La válvula de CO₂ está bloqueada; ventila la habitación, revisa la botella y el tubo y quita el bloqueo antes de probarla. No se ha abierto nada");
      }
      if (this.sensorOk("scd40") && this.co2Medido_ppm() >= CO2_TECHO_PPM) {
        return no("co2_alto", "Hay demasiado CO₂ en la caja; ventila antes de probar la válvula. No se ha abierto nada");
      }
      if (this.ventilando) {
        return no("ventilando", "Se está extrayendo aire; espera a que termine para probar la válvula de CO₂. No se ha abierto nada");
      }
      if (this.co2.dosificando) return no("bloqueado", "La válvula de CO₂ está dosificando; espera a que pase su pausa");
      if (this.co2.segundosHoy(this.uptime_s) + PRUEBA_MAXIMA_CO2_S > this.funciones.co2!.max_dia_s) {
        return no("tope_diario", "La prueba no cabe en el tope de CO₂ de hoy. No se ha abierto nada");
      }
    }
    // Una salida a mano no se prueba: primero hay que devolverla a `auto`. Como en api.cpp,
    // detrás del depósito y la bomba bloqueada y delante de la prueba en curso.
    if (this.conManual && this.manual[actuador as IdActuador] !== undefined && this.manual[actuador as IdActuador] !== "auto") {
      return no("manual", "Esa salida está en modo manual; devuélvela a automático antes de probarla. No se ha encendido nada");
    }
    if (this.luzPedida(actuador)) {
      return no("manual", "Esa luz está a mano; devuélvela a automático antes de probarla. No se ha encendido nada");
    }
    if (this.pruebaVigente()) return no("prueba_en_curso", "Ya hay una prueba en marcha; espera a que termine");
    if (!a.instalado) return no("no_instalado", "Esta caja no lleva ese actuador");
    if (this.pausa().activa) return no("en_pausa", "La caja está en pausa de mantenimiento; reanúdala antes de probar");
    const bloqueo_s = Math.max(a.bloqueo_restante_s, secado ? this.reposoCompresor_s() : frio ? this.reposoFrio_s() : deCo2 ? this.co2.espera_s(this.uptime_s, this.funciones.co2!) : 0);
    if (bloqueo_s > 0) {
      return no("bloqueado", `Ese actuador está en pausa de seguridad; faltan ${Math.ceil(bloqueo_s)} s`);
    }
    const fin_s = this.finPrueba_s[actuador];
    if (fin_s !== undefined && this.uptime_s < fin_s + PRUEBA_ESPERA_S) {
      return no(
        "espera",
        `Hay que esperar entre dos pruebas del mismo actuador; faltan ${fin_s + PRUEBA_ESPERA_S - this.uptime_s} s`,
      );
    }
    this.pruebaEnCurso = { actuador, desde_s: this.uptime_s, duracion_s, repeticiones };
    this.finPrueba_s[actuador] = this.uptime_s + duracionTotal_s(duracion_s, repeticiones);
    this.controlar(0);
    return this.prueba();
  }

  /**
   * Segundos que le quedan al freno de `PUT /api/clave` (0 si se puede intentar): tras
   * `INTENTOS_CLAVE_MAXIMOS` fallos seguidos no se compara nada durante `INTENTOS_CLAVE_ESPERA_S`.
   */
  esperaClave_s(): number {
    if (this.claveFrenadaDesde_s === null) return 0;
    const pasados = this.uptime_s - this.claveFrenadaDesde_s;
    // Un reinicio pone el reloj a cero y, como en el firmware, se lleva el freno (va en RAM).
    if (pasados < 0 || pasados >= INTENTOS_CLAVE_ESPERA_S) return 0;
    return Math.ceil(INTENTOS_CLAVE_ESPERA_S - pasados);
  }

  /** Un intento de `PUT /api/clave` con la contraseña mala o sin ella. */
  anotarFalloClave(): void {
    if (this.claveFrenadaDesde_s !== null && this.esperaClave_s() === 0) {
      this.claveFrenadaDesde_s = null;
      this.fallosClave = 0;
    }
    this.fallosClave++;
    if (this.fallosClave >= INTENTOS_CLAVE_MAXIMOS) this.claveFrenadaDesde_s = this.uptime_s;
  }

  /** La contraseña de `PUT /api/clave` era la buena: la cuenta de fallos vuelve a cero. */
  anotarAciertoClave(): void {
    this.fallosClave = 0;
    this.claveFrenadaDesde_s = null;
  }

  /**
   * `PUT /api/clave` ya autorizado: `nueva` sustituye a la contraseña, o `null` la quita. Al
   * quitarla se apagan el OTA y el token de las escrituras, y lo encendido a mano vuelve al lazo
   * (sin contraseña no habría cómo devolverlo a `auto`), como el firmware.
   */
  cambiarClave(nueva: string | null): { clave: boolean; auth: "ninguna" | "token"; ota: { habilitado: boolean } } {
    if (nueva !== this.claveOta) {
      if (this.falloAlGuardarClave) throw new Error("la NVS no responde");
      this.claveOta = nueva;
      if (nueva === null) {
        this.tokenEnEscrituras = false;
        this.manual = { ...MANUAL_DE_ARRANQUE };
        this.lucesPedidas = {};
        if (this.pruebaEnCurso) {
          this.finPrueba_s[this.pruebaEnCurso.actuador] = this.uptime_s;
          this.pruebaEnCurso = null;
        }
        this.controlar(0);
      }
    }
    return {
      clave: this.claveOta !== null,
      auth: this.token() === null ? "ninguna" : "token",
      ota: { habilitado: this.claveOta !== null },
    };
  }

  /** Token que piden las escrituras, o `null` si están abiertas. */
  token(): string | null {
    return this.tokenEnEscrituras ? this.claveOta : null;
  }

  info(): InfoEstacion {
    return {
      nombre: this.nombre,
      mac: this.mac,
      version: this.version,
      api: this.api,
      hardware: "simulador",
      auth: this.token() === null ? "ninguna" : "token",
      capacidades: [
        CAPACIDADES.consignas,
        ...(this.conOta ? [CAPACIDADES.ota] : []),
        CAPACIDADES.diagnostico,
        CAPACIDADES.ajustes,
        CAPACIDADES.calibracion_co2,
        ...(this.conPausa ? [CAPACIDADES.pausa] : []),
        ...(this.conPrueba ? [CAPACIDADES.prueba] : []),
        ...(this.conServicio ? [CAPACIDADES.fuera_de_servicio] : []),
        // Desde la 0.29.0 la ráfaga va en los ajustes: `rafagas_caja` en lugar de `rafagas`.
        ...(this.conRafagas ? [this.conRafagasCaja ? CAPACIDAD_RAFAGAS_CAJA : CAPACIDADES.rafagas] : []),
        ...(this.conHistorial ? [CAPACIDADES.historial] : []),
        ...(this.conNombre ? [CAPACIDADES.nombre] : []),
        ...(this.conRegistro ? [CAPACIDADES.registro] : []),
        ...(this.conDeposito ? [CAPACIDADES.deposito] : []),
        ...(this.conSustrato ? [CAPACIDADES.sustrato] : []),
        ...(this.conVentiladorPwm ? [CAPACIDADES.ventilador_pwm] : []),
        ...(this.conPolaridad ? [CAPACIDADES.polaridad] : []),
        ...(this.conServicio && this.conPruebaFuera ? [CAPACIDADES.prueba_fuera_de_servicio] : []),
        ...(this.conPlaca ? [CAPACIDADES.placa] : []),
        ...(this.conCorreccionSht45 ? [CAPACIDADES.correccion_sht45] : []),
        ...(this.conComposicion ? [CAPACIDADES.composicion] : []),
        ...(this.conSalidasExtra ? [CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra] : []),
        ...(this.conHora ? [CAPACIDADES.hora, CAPACIDADES.luz, CAPACIDADES.recirculacion, CAPACIDADES.rellenado] : []),
        ...(this.conManual ? [CAPACIDADES.manual, CAPACIDADES.nvs] : []),
        ...(this.conAutoajuste ? [CAPACIDADES.autoajuste_rafaga] : []),
        ...(this.conDiagnosticoRed ? [CAPACIDADES.diagnostico_red] : []),
        ...(this.conCiclo ? [CAPACIDADES.ciclo] : []),
        ...(this.conCorreccionSustrato ? [CAPACIDADES.correccion_sustrato] : []),
        ...(this.conCambiarClave ? [CAPACIDADES.cambiar_clave] : []),
        ...(this.conPiezasAusentes ? [CAPACIDADES.piezas_ausentes] : []),
        ...(this.conLazosApagables ? [CAPACIDADES.lazos_apagables] : []),
        ...(this.conMaximosClima ? [CAPACIDADES.maximos_clima] : []),
        ...(this.conLuzRegulable ? [CAPACIDADES.luz_regulable, CAPACIDADES.potencia_propia] : []),
        ...(this.conBh1750 ? [CAPACIDADES.bh1750] : []),
        ...(this.conSuelo ? [CAPACIDADES.suelo] : []),
        ...(this.conRiego ? [CAPACIDADES.riego] : []),
        ...(this.conModelosSensor ? [CAPACIDADES.modelos_sensor] : []),
        ...(this.conSecado ? [CAPACIDADES.secado] : []),
        ...(this.conFrio ? [CAPACIDADES.frio] : []),
        ...(this.conCo2 ? [CAPACIDADES.co2] : []),
        ...(this.conPhEc ? [CAPACIDADES.ph_ec] : []),
        ...(this.conLuzApagada ? [CAPACIDADES.luz_apagada] : []),
        ...(this.conLuzPorCanal ? [CAPACIDADES.luz_por_canal] : []),
        ...(this.conRecuperacionRed ? [CAPACIDADES.recuperacion_red] : []),
        ...(this.conLucesAMano ? [CAPACIDADES.luces_a_mano] : []),
        ...(this.conHumedadVpd ? [CAPACIDADES.humedad_vpd] : []),
        ...(this.conClima2 ? [CAPACIDADES.clima_2] : []),
        ...(this.conAireExterior ? [CAPACIDADES.aire_exterior] : []),
        ...(this.conDesacuerdoClima ? [CAPACIDADES.desacuerdo_clima] : []),
        ...(this.conRecirculacionContinua ? [CAPACIDADES.recirculacion_continua] : []),
        ...(this.conTramos ? [CAPACIDADES.tramos] : []),
      ],
      ...(this.conModelosSensor
        ? { sensores: { sht45: { modelo: this.modeloClima() }, scd40: { modelo: this.co2Identificado() } } }
        : {}),
      ...(this.conOta
        ? { ota: { habilitado: this.claveOta !== null, particion: this.particion, confirmado: !this.otaAPrueba } }
        : {}),
    };
  }

  /** El modelo del sensor de temperatura y humedad con el que arrancó. */
  private modeloClima(): ModeloClima {
    return this.modeloEnPines.modeloClima ?? MODELO_CLIMA_DE_FABRICA;
  }

  /** El segundo sensor de clima con el que arrancó, o `null` si la caja no lo lleva. */
  private clima2EnPines(): { modelo: ModeloClima2; sitio: SitioClima } | null {
    const segundo = this.modeloEnPines.clima2;
    return this.conClima2 && segundo?.instalado ? segundo : null;
  }

  /** `true` si la caja arrancó con el segundo sensor de clima declarado. */
  get llevaClima2(): boolean {
    return this.clima2EnPines() !== null;
  }

  /**
   * Lo que mide el segundo sensor de clima, sin ruido y sin tirar de `this.aleatorio` (para no
   * mover la secuencia de los tests): en la caja, el aire de la caja; fuera, el de la habitación.
   * Más su desvío. `null` si la caja no lo lleva o está suelto.
   */
  private clima2Medido(): { temperatura_c: number; humedad_pct: number } | null {
    const segundo = this.clima2EnPines();
    if (!segundo || this.clima2CaidoDesde_s !== null || this.falloBus) return null;
    const aire = segundo.sitio === "exterior" ? this.ambienteAhora() : { temperatura_c: this.temperatura_c, humedad_pct: this.humedad_pct };
    const r1 = (n: number) => Math.round(n * 10) / 10 + 0;
    return {
      temperatura_c: r1(aire.temperatura_c + this.desvioClima2.temperatura_c),
      humedad_pct: r1(Math.min(100, Math.max(0, aire.humedad_pct + this.desvioClima2.humedad_pct))),
    };
  }

  /**
   * El aire de fuera para el lazo: la lectura corregida del segundo sensor si está declarado como
   * exterior y contesta; `null` si no (o en un firmware sin la capacidad `aire_exterior`).
   */
  private aireDeFuera(): { temperatura_c: number; humedad_pct: number } | null {
    if (!this.conAireExterior || this.clima2EnPines()?.sitio !== "exterior") return null;
    const medido = this.clima2Medido();
    return medido ? this.clima2Corregido(medido) : null;
  }

  /**
   * El aire de la caja medido por segunda vez, para el lazo: la lectura corregida del segundo sensor
   * si está declarado dentro de la caja y contesta; `null` si no (o en un firmware sin la capacidad
   * `desacuerdo_clima`).
   */
  private segundoDeLaCaja(): { temperatura_c: number; humedad_pct: number } | null {
    if (!this.conDesacuerdoClima || this.clima2EnPines()?.sitio !== "caja") return null;
    const medido = this.clima2Medido();
    return medido ? this.clima2Corregido(medido) : null;
  }

  /** Lo que publica: lo medido más su corrección de los ajustes. */
  private clima2Corregido(medido: { temperatura_c: number; humedad_pct: number }): { temperatura_c: number; humedad_pct: number } {
    return corregirSht45(medido, {
      humedad_pct: this.ajustes.correccion_humedad_2_pct ?? 0,
      temperatura_c: this.ajustes.correccion_temperatura_2_c ?? 0,
    });
  }

  /**
   * Hace que el segundo sensor de clima lea eso de más (o de menos) que el aire que mide: es
   * como se ensaya que los dos sensores no coinciden. Lo que no se dice se queda como estaba.
   */
  desviarClima2(desvio: { humedad_pct?: number; temperatura_c?: number }): void {
    this.desvioClima2 = { ...this.desvioClima2, ...desvio };
  }

  /**
   * Suelta (o vuelve a conectar) el segundo sensor de clima. Como en el firmware, solo sale en
   * `fallos`, en `sensores.clima_2` y en la ficha de la placa: los actuadores ni se enteran.
   */
  soltarClima2(suelto: boolean): void {
    if (suelto && this.clima2EnPines() && this.clima2CaidoDesde_s === null) this.clima2CaidoDesde_s = this.uptime_s;
    if (!suelto && this.clima2CaidoDesde_s !== null) {
      this.fallosAcumulados.clima_2 += this.fallosDeLaRacha("clima_2", this.clima2CaidoDesde_s);
      this.clima2CaidoDesde_s = null;
    }
  }

  /** Lo que la placa sabe del sensor de CO₂: su modelo, o `null` si no lo lleva o no contesta. */
  private co2Identificado(): string | null {
    return this.conScd40 && !this.fallos.has("scd40") ? this.modeloCo2 : null;
  }

  /** La dirección I²C en la que está cada sensor del bus. */
  private direccionI2c(s: SensorId): string {
    return s === "sht45" ? DIRECCIONES_CLIMA[this.modeloClima()][0] : DIRECCION_SCD4X;
  }

  /**
   * Firmware aceptado por OTA: a los `reinicioOtaMs` deja de responder y a los
   * `arranqueOtaMs` más vuelve con la versión nueva, recién arrancado, en la otra
   * partición y a prueba, como el firmware. Con `firmwareNoArranca`, vuelve con el anterior.
   */
  programarReinicioOta(versionNueva: string): void {
    const tras = (ms: number, fn: () => void) => {
      const t = setTimeout(() => {
        this.temporizadores.delete(t);
        fn();
      }, ms);
      t.unref();
      this.temporizadores.add(t);
    };
    tras(this.reinicioOtaMs, () => {
      this.reiniciando = true;
      tras(this.arranqueOtaMs, () => {
        this.firmwareAnterior = { version: this.version, particion: this.particion };
        this.version = versionNueva;
        this.particion = this.particion === "app0" ? "app1" : "app0";
        this.otaAPrueba = true;
        this.reiniciar("reinicio_pedido");
        if (this.firmwareNoArranca) this.volverAlAnterior(this.firmwareNoArranca);
        this.reiniciando = false;
      });
    });
  }

  /** El firmware a prueba se reinicia por `motivo` antes de darse por bueno: la placa arranca con el anterior. */
  volverAlAnterior(motivo: MotivoReinicio): void {
    if (!this.otaAPrueba || !this.firmwareAnterior) return;
    Object.assign(this, this.firmwareAnterior);
    this.firmwareAnterior = null;
    this.otaAPrueba = false;
    this.reiniciar(motivo);
  }

  /**
   * La polaridad guardada ha cambiado (`PUT /api/ajustes`): la placa se reinicia y arranca
   * con ella en los pines. El firmware tarda un par de segundos; aquí es inmediato.
   */
  reiniciarPorPolaridad(): void {
    this.activoBajo = Object.fromEntries((this.ajustes.salidas_activas_bajo ?? []).map((id) => [id, true]));
    this.modeloEnPines = this.modeloGuardado();
    // Lo que la caja lleva de las cuatro de siempre también es lo del arranque.
    for (const id of IDS_ACTUADOR) this.actuadores[id].instalado = this.fijaInstalada(id);
    this.crearExtras();
    this.reiniciar("reinicio_pedido");
  }

  /**
   * La placa arranca de nuevo: `uptime_s` a cero, todo apagado y lo que vivía en RAM
   * (pausa, prueba, bloqueos) perdido. El clima de la caja y lo guardado siguen como estaban.
   */
  reiniciar(motivo: MotivoReinicio): void {
    this.apuntarArranque(motivo);
    this.motivoReinicio = motivo;
    const uptimeAntes_s = this.uptime_s;
    this.uptime_s = 0;
    this.ultimaLectura = { sht45: 0, scd40: 0 };
    this.scd40EstableDesde_s = 0;
    this.renovacionDesde_s = 0;
    this.pausaHasta_s = null;
    this.renovacionPendiente = false;
    this.pruebaEnCurso = null;
    this.finPrueba_s = {};
    // No se sabe cuándo se apagó el compresor: descansa desde el arranque.
    this.secadoApagadoDesde_s = 0;
    this.frioApagadoDesde_s = 0;
    this.frioPorLazo = false;
    this.bajoSueloFrio = false;
    // El modo manual vive en RAM: todo vuelve a `auto`. El último error de la NVS también se olvida.
    this.manual = { ...MANUAL_DE_ARRANQUE };
    this.lucesPedidas = {};
    this.ultimoErrorNvs = null;
    // Lo aprendido y la ráfaga a medias, también en RAM.
    this.aprendido = new AutoajusteRafaga();
    this.maximoHumedad.reiniciar();
    this.maximoTemperatura.reiniciar();
    this.aireExterior.olvidar();
    this.desacuerdoClima.olvidar();
    this.pideNiebla = this.enRafaga = this.enReposo = false;
    this.nivel = null;
    // Lo que cuenta la ficha de la placa también empieza de cero.
    this.escaneoI2c = null;
    this.fallosAcumulados = { sht45: 0, scd40: 0, sustrato: 0, bh1750: 0, clima_2: 0 };
    this.suelo.reiniciar(this.conSuelo ? (this.modeloEnPines.suelo ?? SIN_SONDAS_SUELO) : SIN_SONDAS_SUELO);
    this.agua.reiniciar();
    this.vecesSinAgua = 0;
    // La última caída larga vive en la NVS: solo se pierde lo contado desde el arranque.
    this.recuperacion = { ...this.recuperacion, reintentos: 0, reinicios_radio: 0 };
    this.red = { conectada: false, caidas: 0, enCaida: false, ultimaCaida_s: null, sinRed_s: 0, seguidos_s: 0, portales: 0 };
    this.recuperacionesBus = 0;
    // El historial vive en RAM, como en el firmware: un reinicio lo vacía.
    this.muestrasHistorial = [];
    this.minutoHistorial = minutoVacio();
    // Un bus averiado lo sigue estando al arrancar, y `desde_s` cuenta desde el arranque.
    if (this.falloBus) this.falloBus.desde_s = 0;
    for (const a of Object.values(this.actuadores)) Object.assign(a, actuador(a.instalado));
    for (const e of this.extras) Object.assign(e.a, actuador(e.a.instalado));
    // La hora vive en RAM y en la memoria RTC, que solo un encendido o una caída de tensión
    // borran; la recirculación empieza de nuevo. La bomba, como su clave de la
    // NVS: bloqueada sigue bloqueada y, a medio llenado, queda bloqueada por `reinicio`, salvo
    // en un reinicio pedido, que la para sabiendo que la para.
    if (motivo === "reinicio_pedido" || motivo === "panico" || motivo === "perro_guardian") {
      this.reloj.conservarTrasReinicio(uptimeAntes_s);
    } else {
      this.reloj.olvidar();
    }
    this.recirculacionDesde_s = null;
    this.corteDeLuz = new CorteDeLuz();
    this.luzCortadaDesde_s = {};
    this.contactoAguaDesde_s = null;
    this.bombeado_s = 0;
    if (motivo === "reinicio_pedido") this.bomba.parar(this.uptime_s);
    this.bomba.restaurar({ estado: this.bomba.estado, causa: this.bomba.causa });
    this.riego.restaurar(this.riego.guardado(), this.uptime_s);
    // Arranca cerrada, y con la pausa entera por delante.
    this.co2.restaurar(this.co2.guardado(), this.uptime_s);
    this.ventilando = false;
    this.bandeja = null;
  }

  /**
   * Cierra el arranque en curso y apunta uno nuevo, como el firmware: la duración es el
   * último uptime que habría guardado (una vez por hora), salvo en un reinicio pedido, que
   * la guarda justo antes.
   */
  private apuntarArranque(motivo: MotivoReinicio): void {
    const r = this.arranques;
    const ultimo = r.reinicios.at(-1);
    if (ultimo && ultimo.duracion_s === null) {
      ultimo.duracion_s = motivo === "reinicio_pedido" ? Math.floor(this.uptime_s) : Math.floor(this.uptime_s / 3600) * 3600;
    }
    r.arranques += 1;
    r.reinicios.push({ n: r.arranques, motivo, duracion_s: null });
    if (r.reinicios.length > CAPACIDAD_REGISTRO) r.reinicios.shift();
  }

  /** `GET /api/registro`: los últimos arranques, del más viejo al más nuevo. */
  registroArranques(): RegistroArranques {
    return structuredClone(this.arranques);
  }

  /**
   * El sensor de nivel da el depósito por vacío (ya filtrado). Siempre `false` sin sensor:
   * entonces la falta de agua solo se nota, tarde, por `sin_efecto`.
   */
  depositoSinAgua(): boolean {
    return this.nivel?.sinAgua ?? false;
  }

  /** Un ciclo del antirrebote del flotador, que lee `sinAgua`. Como `NivelDeposito::actualizar`. */
  private leerFlotador(): void {
    if (!this.ajustes.deposito_sensor) {
      this.nivel = null;
      this.vecesSinAgua = 0;
      this.contactoAguaDesde_s = null;
      return;
    }
    // Un flotador roto se lee «sin agua», haya o no: para la bomba es el lado peligroso.
    const lectura = this.flotadorRoto || this.sinAgua;
    // El filtro corto de la bomba: contacto con agua seguido.
    if (lectura) this.contactoAguaDesde_s = null;
    else this.contactoAguaDesde_s ??= this.uptime_s;
    const n = this.nivel;
    if (!n) {
      // La primera lectura vale tal cual: sin agua no se espera a nada para apagar.
      this.nivel = { sinAgua: lectura, cambioDesde_s: null, desde_s: this.uptime_s };
      this.vecesSinAgua = lectura ? 1 : 0;
      return;
    }
    if (lectura === n.sinAgua) {
      n.cambioDesde_s = null;
      return;
    }
    n.cambioDesde_s ??= this.uptime_s;
    if (this.uptime_s - n.cambioDesde_s < (n.sinAgua ? DEPOSITO_CON_AGUA_S : DEPOSITO_SIN_AGUA_S)) return;
    n.sinAgua = lectura;
    if (lectura) {
      this.vecesSinAgua += 1;
      n.desde_s = n.cambioDesde_s;
      this.anotar("el flotador no detecta agua: atomizadores apagados");
    }
    n.cambioDesde_s = null;
  }

  /** El flotador lee agua 2 s seguidos: lo que para la bomba de rellenado. */
  aguaConfirmada(): boolean {
    return this.contactoAguaDesde_s !== null && this.uptime_s - this.contactoAguaDesde_s >= AGUA_CONFIRMADA_S;
  }

  /** Llena el depósito (y deshace `sinAgua`). */
  rellenar(): void {
    this.sinAgua = false;
    this.deposito_ml = this.capacidadDeposito_ml;
  }

  /** El aire de fuera de la caja en este momento de la simulación. */
  ambienteAhora(): Ambiente {
    const base = this.ambiente === "constante" ? AMBIENTE_CONSTANTE : ambienteEn(this.ambiente, this.reloj_s);
    return {
      ...base,
      temperatura_c: this.exterior.temperatura_c ?? base.temperatura_c,
      humedad_pct: this.exterior.humedad_pct ?? base.humedad_pct,
    };
  }

  /** Cuenta algo que ha pasado en el escenario, con la hora de la simulación. */
  anotar(mensaje: string): void {
    this.registro?.(mensaje);
  }

  /** Cancela un reinicio pendiente (al parar el simulador). */
  cancelarTemporizadores(): void {
    for (const t of this.temporizadores) clearTimeout(t);
    this.temporizadores.clear();
  }

  sensorOk(s: SensorId): boolean {
    // Sin SCD40 declarado no se le habla: nunca hay lectura suya (ni fallo, en `estado()`).
    if (s === "scd40" && !this.conScd40) return false;
    if (s === "scd40" && this.scd40SinLectura) return false;
    return !this.fallos.has(s) && this.uptime_s - this.ultimaLectura[s] <= 30;
  }

  /**
   * Potencia a la que gira el ventilador cuando está encendido: la del ajuste
   * `ventilador_potencia_pct`, o 100 si el firmware imitado no la regula o la salida va en
   * un relé activo a nivel bajo (`activoBajo.ventilador`), que no admite PWM.
   */
  potenciaVentilador_pct(): number {
    if (!this.ventiladorRegulable()) return 100;
    return this.ajustes.ventilador_potencia_pct ?? 100;
  }

  /**
   * El ventilador va por PWM: con la capacidad `composicion`, si lo que hay en los pines es
   * un MOSFET activo a nivel alto; sin ella, la regla de antes (todo lo que no es activo a
   * nivel bajo).
   */
  ventiladorRegulable(): boolean {
    if (!this.conVentiladorPwm) return false;
    const bajo = this.activoBajo.ventilador ?? false;
    // Desde el 0.34.0 se puede dejar sin PWM para dar su canal a otra salida.
    // Se busca solo la suya: se pregunta varias veces por segundo simulado, y montar
    // `conmutadoresEnPines` entero era lo más caro de sembrar la demo.
    const suya = this.modeloEnPines.salidas.find((s) => s.id === "ventilador");
    if (this.conLuzRegulable && suya?.pidePwm === false) return false;
    return this.conComposicion ? admitePwm(suya?.conmutador ?? "sin_declarar", bajo) : !bajo;
  }

  /** `true` si la salida `id` gira a la potencia regulada (va por PWM). */
  private regulada(id: string): boolean {
    return id === "ventilador" ? this.ventiladorRegulable() : this.canalesPwm().has(id);
  }

  /** `GET /api/composicion` (y la respuesta de su `PUT`). */
  composicion(): ComposicionEstacion {
    if (this.conSalidasExtra) {
      const canales = this.canalesPwm();
      return modeloAJson(this.modeloGuardado(), (id) => canales.has(id), this.actuadores.calentador.instalado, this.funcionesSoportadas(), this.conLuzRegulable);
    }
    const salidas = {} as ComposicionEstacion["salidas"];
    for (const [id, a] of Object.entries(this.actuadores) as [IdActuador, Actuador][]) {
      const bajo = (this.ajustes.salidas_activas_bajo ?? []).includes(id);
      salidas[id] = {
        conmutador: this.conmutadores[id],
        activo_bajo: bajo,
        admite_pwm: admitePwm(this.conmutadores[id], bajo),
        pwm: id === "ventilador" && this.ventiladorRegulable(),
        pin: PINES[id],
        instalada: a.instalado,
      };
    }
    return { salidas };
  }

  /**
   * `PUT /api/composicion` ya validado y autorizado: guarda qué conmuta cada salida y su
   * polaridad. Como el firmware, se aplica reiniciando (`reiniciarPorPolaridad`).
   */
  aplicarComposicion(conmutadores: Record<IdActuador, Conmutador>, activasBajo: IdActuador[]): void {
    if (this.archivoComposicion) guardarJson(this.archivoComposicion, composicionParaGuardar(conmutadores));
    this.conmutadores = { ...conmutadores };
    if (!mismasSalidas(activasBajo, this.ajustes.salidas_activas_bajo ?? [])) {
      this.aplicarAjustes({ ...this.ajustes, salidas_activas_bajo: activasBajo });
    }
  }

  /** `PUT /api/composicion` completo (capacidad `salidas_extra`), ya validado y autorizado. */
  aplicarModelo(modelo: ModeloComposicion): void {
    // Si hay calentador se guarda en los ajustes (los obedece también un firmware anterior).
    // Como api.cpp: quitarlo va antes que la composición y ponerlo, después; si algo falla a
    // medias queda sin instalar, nunca instalado con un pin que ya es de otra salida.
    const calentador = this.conPiezasAusentes
      ? (modelo.salidas.find((s) => s.id === "calentador")?.instalada ?? true)
      : this.ajustes.calentador_instalado;
    const guardarCalentador = () => {
      if (calentador !== this.ajustes.calentador_instalado) this.aplicarAjustes({ ...this.ajustes, calentador_instalado: calentador });
    };
    if (!calentador) guardarCalentador();
    if (this.archivoComposicion) guardarJson(this.archivoComposicion, modeloParaGuardar(modelo));
    this.modelo = structuredClone(modelo);
    this.composicionInvalida = false;
    if (calentador) guardarCalentador();
    const activasBajo = modelo.salidas
      .filter((s) => (IDS_ACTUADOR as readonly string[]).includes(s.id) && s.activoBajo)
      .map((s) => s.id as IdActuador);
    if (!mismasSalidas(activasBajo, this.ajustes.salidas_activas_bajo ?? [])) {
      this.aplicarAjustes({ ...this.ajustes, salidas_activas_bajo: activasBajo });
    }
  }

  /**
   * Suelta (o vuelve a conectar) la sonda del sustrato. Como en el firmware, solo sale en
   * `fallos` y en `sensores.sustrato`: los actuadores ni se enteran.
   */
  fallarSustrato(falla: boolean): void {
    if (falla && this.sustratoCaidoDesde_s === null) this.sustratoCaidoDesde_s = this.uptime_s;
    if (!falla && this.sustratoCaidoDesde_s !== null) {
      this.fallosAcumulados.sustrato += this.fallosDeLaRacha("sustrato", this.sustratoCaidoDesde_s);
      this.sustratoCaidoDesde_s = null;
    }
  }

  /** Suelta (o vuelve a conectar) el sensor de luz: solo sale en `fallos` y en `sensores.bh1750`. */
  fallarLuz(falla: boolean): void {
    if (falla && this.conSensorLuz && this.luzCaidaDesde_s === null) this.luzCaidaDesde_s = this.uptime_s;
    if (!falla && this.luzCaidaDesde_s !== null) {
      this.fallosAcumulados.bh1750 += this.fallosDeLaRacha("bh1750", this.luzCaidaDesde_s);
      this.luzCaidaDesde_s = null;
    }
  }

  /** Cuánto alumbran las luces encendidas, sumado su brillo en %. */
  private luzEncendida_pct(): number {
    if (this.focoFundido) return 0;
    return this.extras.filter((e) => e.funcion === "luz" && e.a.encendido).reduce((suma, e) => suma + this.potenciaDe(e.id), 0);
  }

  /** Días que tienen las plantas de la caja ahora. */
  get diasPlantas(): number {
    return this.crecimiento.dias + this.crecido_s / 86_400;
  }

  /** Las plantas de la caja en este paso; `undefined` en una de setas. Con más de una luz ya no crecen más. */
  private plantas(): Plantas | undefined {
    if (this.carga !== "plantas") return undefined;
    return {
      tamano: tamanoPlantas(this.crecimiento, this.diasPlantas),
      luz: Math.min(1, this.luzEncendida_pct() / 100 + this.luzDeFuera_lux / LUX_POR_LUZ),
    };
  }

  /** Lo que llega al sensor de luz, en lux: cada luz encendida según su brillo y lo que entra de fuera. */
  private luz_lux(): number {
    const pct = this.luzEncendida_pct();
    // Con un decimal, como el firmware, y sin tirar de this.aleatorio.
    return Math.round(Math.min(LUX_MAXIMOS, LUX_DE_FONDO + this.luzDeFuera_lux + (LUX_POR_LUZ * pct) / 100) * 10) / 10;
  }

  /**
   * Cuenta las caídas de la WiFi como el firmware (`SeguimientoRed`): el tramo que acaba
   * ahora se pasó como estaba la red al empezarlo, y el portal se abre solo al minuto sin red.
   */
  private seguirRed(dt: number): void {
    const red = this.red;
    const conectada = !this.sinRed;
    if (!red.conectada) {
      red.sinRed_s += dt;
      if (red.enCaida) {
        red.ultimaCaida_s = (red.ultimaCaida_s ?? 0) + dt;
        const antes_s = red.seguidos_s;
        red.seguidos_s += dt;
        if (antes_s < PORTAL_TRAS_S && red.seguidos_s >= PORTAL_TRAS_S) red.portales += 1;
      }
    }
    if (!red.conectada && red.enCaida) this.recuperarRed(red.seguidos_s - dt, red.seguidos_s, conectada);
    if (red.conectada && !conectada) {
      red.caidas += 1;
      red.enCaida = true;
      red.ultimaCaida_s = 0;
      red.seguidos_s = 0;
    } else if (!red.conectada && conectada) {
      red.enCaida = false;
    }
    red.conectada = conectada;
  }

  /**
   * Los pasos del firmware para volver a la WiFi (`RecuperacionRed`), sin los que piden reiniciar la
   * placa: reintenta cada 30 s, reinicia la radio a los 3 min y después cada 5.
   */
  private recuperarRed(antes_s: number, ahora_s: number, vuelve: boolean): void {
    const r = this.recuperacion;
    const radios = (s: number) => (s < CAIDA_LARGA_S ? 0 : 1 + Math.floor((s - CAIDA_LARGA_S) / 300));
    const intentos = (s: number) => Math.floor(s / 30) - radios(s);
    r.reintentos += intentos(ahora_s) - intentos(antes_s);
    r.reinicios_radio += radios(ahora_s) - radios(antes_s);
    if (ahora_s < CAIDA_LARGA_S) return;
    r.ultima_larga = {
      sin_red_s: ahora_s,
      reintentos: intentos(ahora_s),
      reinicios_radio: radios(ahora_s),
      reinicios_placa: 0,
      clientes_portal: 0,
      ultimo_error: ERROR_RED_SIMULADO,
      resuelta_con: vuelve ? "reintento" : null,
    };
  }

  /** Veces que se ha liberado el bus I²C desde el arranque: una al averiarse y otra cada 30 s que sigue mal. */
  private recuperacionesDelBus(): number {
    const enCurso = this.falloBus ? Math.floor(Math.max(0, this.uptime_s - this.falloBus.desde_s) / RECUPERACION_BUS_CADA_S) + 1 : 0;
    return this.recuperacionesBus + enCurso;
  }

  /** Lecturas fallidas de una racha que empezó en `desde_s`: una por cada lectura que tocaba. */
  private fallosDeLaRacha(s: SensorId | "sustrato" | "bh1750" | "clima_2", desde_s: number): number {
    // Tras un reinicio el reloj vuelve a 0 y un sensor que ya fallaba conserva su `desde_s`.
    return Math.floor(Math.max(0, this.uptime_s - desde_s) / PERIODO_LECTURA_S[s]) + 1;
  }

  /** Lecturas fallidas de un sensor desde el arranque, como `fallos` de `GET /api/placa`. */
  private fallosDe(s: SensorId | "sustrato" | "bh1750" | "clima_2"): number {
    const desde_s =
      s === "sustrato"
        ? this.sustratoCaidoDesde_s
        : s === "bh1750"
          ? this.luzCaidaDesde_s
          : s === "clima_2"
            ? this.clima2CaidoDesde_s
            : (this.fallos.get(s) ?? null);
    return this.fallosAcumulados[s] + (desde_s === null ? 0 : this.fallosDeLaRacha(s, desde_s));
  }

  /**
   * Número de serie inventado pero estable: sale de la MAC, así que cada estación simulada
   * tiene los suyos y no cambian entre arranques.
   */
  private serie(prefijo: string, cifras: number, desde = 0): string {
    const hex = this.mac.replaceAll(":", "");
    return (prefijo + (hex + hex + hex).slice(desde)).slice(0, cifras).toUpperCase();
  }

  /**
   * `GET /api/placa`: la ficha de la placa. Como el firmware, escanea el bus I²C al pedirla
   * si el último escaneo tiene ya un minuto; con el bus averiado no llega a recorrerlo.
   */
  placa(): FichaPlaca {
    if (!this.escaneoI2c || this.uptime_s - this.escaneoI2c.hecho_s >= PERIODO_ESCANEO_I2C_S) {
      this.escaneoI2c = {
        hecho_s: this.uptime_s,
        completo: this.falloBus === null,
        direcciones: this.falloBus
          ? []
          : [
              // Por orden de dirección, como los recorre el firmware.
              ...(this.conSensorLuz && this.luzCaidaDesde_s === null ? [DIRECCION_BH1750] : []),
              ...(this.clima2EnPines() && this.clima2CaidoDesde_s === null ? [direccionesClima2(this.clima2EnPines()!.modelo)[0]] : []),
              ...(["sht45", "scd40"] as const)
                .filter((s) => !this.fallos.has(s) && (s !== "scd40" || this.conScd40))
                .map((s) => this.direccionI2c(s)),
              ...this.agua.instaladas().filter((id) => !this.agua.sondas[id].averia).map((id) => DIRECCIONES_AGUA[id]),
            ].sort(),
      };
    }
    const escaneo = this.escaneoI2c;
    const sensorI2c = (s: SensorId, cifras: number, desde: number): SensorPlaca => {
      // Una caja declarada sin SCD40 es, en el simulador, una caja que no lo tiene: no contesta
      // en el bus, no tiene serie y no acumula fallos.
      const instalado = s !== "scd40" || this.conScd40;
      const contesta = escaneo.direcciones.includes(this.direccionI2c(s)) || this.sensorOk(s);
      const fallos = instalado ? this.fallosDe(s) : 0;
      return {
        instalado,
        ...(this.conModelosSensor && s === "sht45" ? { modelo: this.modeloClima() } : {}),
        detectado: contesta ? true : escaneo.completo ? false : null,
        conexion: CONEXIONES_SENSOR.i2c,
        direccion: this.direccionI2c(s),
        // Como el firmware: la serie se olvida cuando el sensor deja de contestar; el SHT31 y el
        // BME280 no la dan.
        serie: this.fallos.has(s) || !instalado || (s === "sht45" && this.modeloClima() !== "sht45") ? null : this.serie("", cifras, desde),
        fallos,
        ...porTipo(fallos),
        ...(this.conModelosSensor && s === "sht45" && this.modeloClima() === "bme280"
          ? { presion_hpa: this.sensorOk(s) ? PRESION_HPA : null }
          : {}),
        ...(this.conModelosSensor && s === "scd40" ? { modelo: this.co2Identificado() } : {}),
      };
    };
    // El simulador solo sabe dejar de contestar: todos sus fallos son `sin_respuesta`.
    const porTipo = (fallos: number): Pick<SensorPlaca, "fallos_por_tipo"> =>
      this.conDiagnosticoRed ? { fallos_por_tipo: { sin_respuesta: fallos, crc: 0, fuera_de_rango: 0, saturado: 0 } } : {};
    const conFlotador = this.conDeposito && this.ajustes.deposito_sensor === true;
    const conSonda = this.conSustrato && this.ajustes.sonda_sustrato === true;
    const sondaDetectada = conSonda && this.sustratoCaidoDesde_s === null;
    const salidas = {} as FichaPlaca["salidas"];
    const canales = this.canalesPwm();
    const todas: [string, Actuador][] = [
      ...(Object.entries(this.actuadores) as [string, Actuador][]),
      ...this.extras.map((e): [string, Actuador] => [e.id, e.a]),
    ];
    for (const [id, a] of todas) {
      // Solo va por PWM lo de extracción, y solo si lo admite lo que lo conmuta.
      const canal = canales.get(id) ?? null;
      salidas[id] = {
        pin: this.pinDe(id),
        instalado: a.instalado,
        activo_bajo: this.activoBajoDe(id),
        pwm: canal !== null,
        canal,
        ...(this.conComposicion ? { conmutador: this.modeloEnPines.salidas.find((s) => s.id === id)?.conmutador ?? "sin_declarar" } : {}),
        ...(this.conSalidasExtra ? { funcion: this.funcionDe(id) } : {}),
      };
    }
    const enPines = this.modeloEnPines;
    return {
      chip: {
        modelo: "ESP32-D0WD-V3",
        revision: 301,
        nucleos: 2,
        frecuencia_mhz: 240,
        flash_bytes: 4 * 1024 * 1024,
        particion: this.particion,
        sdk: "simulador",
      },
      red: {
        conectada: true,
        ip: "127.0.0.1",
        mdns: `setops-${this.nombre}.local`,
        ssid: "simulador",
        canal: 6,
        // Sin tirar de this.aleatorio, para no mover la secuencia de los tests.
        rssi_dbm: this.rssiBase_dbm,
        ...(this.conDiagnosticoRed
          ? {
              caidas: this.red.caidas,
              ultima_caida_s: this.red.ultimaCaida_s,
              sin_red_s: this.red.sinRed_s,
              portales_sin_red: this.red.portales,
            }
          : {}),
        ...(this.conRecuperacionRed
          ? {
              recuperacion: {
                reintentos: this.recuperacion.reintentos,
                reinicios_radio: this.recuperacion.reinicios_radio,
                clientes_portal: 0,
                ultimo_error: this.recuperacion.reintentos > 0 ? ERROR_RED_SIMULADO : null,
                ultima_larga: this.recuperacion.ultima_larga,
              },
            }
          : {}),
      },
      i2c: {
        sda: this.conSalidasExtra ? enPines.sda : PIN_I2C_SDA,
        scl: this.conSalidasExtra ? enPines.scl : PIN_I2C_SCL,
        frecuencia_hz: I2C_FRECUENCIA_HZ,
        ...(this.conDiagnosticoRed ? { recuperaciones: this.recuperacionesDelBus() } : {}),
        escaneo: {
          edad_s: this.uptime_s - escaneo.hecho_s,
          completo: escaneo.completo,
          direcciones: [...escaneo.direcciones],
        },
      },
      sensores: {
        sht45: sensorI2c("sht45", 8, 4),
        scd40: sensorI2c("scd40", 12, 7),
        deposito: {
          instalado: conFlotador,
          detectado: null,
          conexion: CONEXIONES_SENSOR.digital,
          pin: this.conSalidasExtra ? enPines.deposito : PIN_NIVEL_DEPOSITO,
          serie: null,
          fallos: conFlotador ? this.vecesSinAgua : 0,
        },
        sustrato: {
          instalado: conSonda,
          detectado: conSonda ? sondaDetectada : null,
          conexion: CONEXIONES_SENSOR.un_hilo,
          pin: this.conSalidasExtra ? enPines.sustrato : PIN_SONDA_SUSTRATO,
          serie: sondaDetectada ? this.serie("28", 16) : null,
          fallos: conSonda ? this.fallosDe("sustrato") : 0,
          ...porTipo(conSonda ? this.fallosDe("sustrato") : 0),
        },
        // Como el firmware: solo si lo ha encontrado. No tiene número de serie.
        ...(this.conSensorLuz
          ? {
              bh1750: {
                instalado: true,
                detectado:
                  this.luzCaidaDesde_s === null || escaneo.direcciones.includes(DIRECCION_BH1750) ? true : escaneo.completo ? false : null,
                conexion: CONEXIONES_SENSOR.i2c,
                direccion: DIRECCION_BH1750,
                serie: null,
                fallos: this.fallosDe("bh1750"),
                ...porTipo(this.fallosDe("bh1750")),
              },
            }
          : {}),
        // Como el firmware: solo si la composición del arranque lo declara. Sin número de serie.
        ...(this.clima2EnPines()
          ? ((segundo) => {
              const direccion = direccionesClima2(segundo.modelo)[0];
              return {
                clima_2: {
                  instalado: true,
                  modelo: segundo.modelo,
                  detectado:
                    this.clima2CaidoDesde_s === null || escaneo.direcciones.includes(direccion) ? true : escaneo.completo ? false : null,
                  conexion: CONEXIONES_SENSOR.i2c,
                  direccion,
                  serie: null,
                  fallos: this.fallosDe("clima_2"),
                  ...porTipo(this.fallosDe("clima_2")),
                  sitio: segundo.sitio,
                },
              };
            })(this.clima2EnPines()!)
          : {}),
        // Como el firmware: solo las sondas de suelo que lleva la caja.
        ...Object.fromEntries(
          this.suelo.instaladas().map((id) => {
            const f = this.suelo.fallosDe(id, this.uptime_s);
            const fallos = f.sin_respuesta + f.fuera_de_rango;
            return [
              id,
              {
                instalado: true,
                detectado: this.suelo.sondas[id].fallo === null,
                conexion: CONEXIONES_SENSOR.analogica,
                pin: this.suelo.pines[id]!,
                serie: null,
                fallos,
                ...porTipo(fallos),
                ...(this.conDiagnosticoRed ? { fallos_por_tipo: { crc: 0, saturado: 0, ...f } } : {}),
              },
            ];
          }),
        ),
        ...Object.fromEntries(
          this.agua.instaladas().map((id) => {
            const f = this.agua.fallosDe(id, this.uptime_s);
            const fallos = f.sin_respuesta + f.fuera_de_rango;
            const contesta = this.agua.sondas[id].averia !== "sin_respuesta";
            return [
              id,
              {
                instalado: true,
                modelo: "ezo",
                detectado: contesta || escaneo.direcciones.includes(DIRECCIONES_AGUA[id]) ? true : escaneo.completo ? false : null,
                conexion: CONEXIONES_SENSOR.i2c,
                direccion: DIRECCIONES_AGUA[id],
                serie: null,
                fallos,
                ...(this.conDiagnosticoRed ? { fallos_por_tipo: { crc: 0, saturado: 0, ...f } } : {}),
              },
            ];
          }),
        ),
        ...(this.bandeja
          ? {
              bandeja: {
                instalado: true,
                detectado: null,
                conexion: CONEXIONES_SENSOR.digital,
                pin: this.modeloEnPines.bandeja!,
                serie: null,
                fallos: this.bandeja.conAgua ? 1 : 0,
              },
            }
          : {}),
      },
      salidas,
      pines_reservados: [
        ...structuredClone(PINES_RESERVADOS),
        // Como el firmware: el contacto del botón de los atomizadores que lo llevan.
        // No el de una de siempre que la caja no lleva: su pin y su pulso están libres.
        ...enPines.salidas
          .filter((s, i) => s.pinPulso !== null && !fijaAusente(enPines, i))
          .map((s) => ({ pin: s.pinPulso!, uso: `boton_${s.id}` })),
      ].sort((a, b) => a.pin - b.pin),
      ...(this.conSalidasExtra
        ? { pines: { libres_salida: pinesLibres(enPines), solo_entrada: [...PINES_SOLO_ENTRADA] } }
        : {}),
      ...(this.conManual ? { nvs: this.nvs() } : {}),
    };
  }

  /** Hace fallar (o recuperarse) un sensor. */
  fallar(s: SensorId, falla: boolean): void {
    if (falla && !this.fallos.has(s)) this.fallos.set(s, this.uptime_s);
    if (!falla && this.fallos.has(s)) {
      this.fallosAcumulados[s] += this.fallosDeLaRacha(s, this.fallos.get(s)!);
      this.fallos.delete(s);
    }
    // Un fallo vuelve a empezar la cuenta de los 3 minutos estables.
    if (s === "scd40") this.scd40EstableDesde_s = this.uptime_s;
  }

  /**
   * Avería (con un código) o arregla (con `null`) el bus I²C. Averiado, dejan de contestar
   * los dos sensores y `fallos` lleva delante la entrada del bus; al arreglarlo vuelven a
   * leer y la entrada desaparece sola, sin reiniciar, como en el firmware.
   */
  fallarBus(codigo: CodigoBus | null): void {
    if (codigo === null) {
      if (!this.falloBus) return;
      this.recuperacionesBus = this.recuperacionesDelBus();
      this.falloBus = null;
      this.fallar("sht45", false);
      this.fallar("scd40", false);
      this.fallarLuz(false);
      return;
    }
    this.falloBus = { codigo, desde_s: this.falloBus?.desde_s ?? this.uptime_s };
    this.fallar("sht45", true);
    this.fallar("scd40", true);
    this.fallarLuz(true);
  }

  /** Código del diagnóstico del bus en curso, o `null` si el bus va bien. */
  get codigoBus(): CodigoBus | null {
    return this.falloBus?.codigo ?? null;
  }

  private ruido(amplitud: number): number {
    return (this.aleatorio() * 2 - 1) * amplitud;
  }

  /**
   * Enciende o apaga respetando el tiempo máximo y la pausa de seguridad. Con `efecto`
   * (atomizadores y calentador con el sensor bien) vigila además que el actuador sirva
   * de algo: tras `CICLOS_SIN_EFECTO` ciclos al máximo sin la subida mínima, bloqueo
   * largo con motivo `sin_efecto` y luego un ciclo de reintento.
   * Como `GuardaTiempo` en control.cpp, los tramos encendidos suman para el tiempo máximo y
   * solo una pausa de seguridad completa apagado pone la cuenta a cero: ni el reposo entre
   * ráfagas ni llegar un momento a consigna la borran.
   */
  private mandar(
    a: Actuador,
    quiere: boolean,
    motivoOn: string,
    motivoOff: string,
    maximo_s: number,
    dt: number,
    efecto?: Efecto,
    pausaSeguridad_s = this.consignasEnVigor().tiempos_maximos.pausa_s,
  ) {
    if (!a.instalado) return;
    // Solo sigue «frenado» mientras lo apague el desacuerdo de los sensores.
    if (motivoOff !== MOTIVO_SENSORES_EN_DESACUERDO) a.frenado = false;
    if (a.bloqueo_restante_s > 0) {
      a.bloqueo_restante_s = Math.max(0, a.bloqueo_restante_s - dt);
      a.encendido = false;
      a.encendido_s = 0;
      a.motivo = a.bloqueoLargo ? "sin_efecto" : "tiempo_maximo";
      if (a.bloqueo_restante_s > 0) return;
      if (a.bloqueoLargo) {
        a.bloqueoLargo = false;
        a.ciclosSinEfecto = CICLOS_SIN_EFECTO - 1;
        a.referencia = null;
      }
    }
    if (quiere) {
      if (!a.encendido && this.uptime_s - a.apagadoDesde_s >= pausaSeguridad_s) a.acumulado_s = 0;
      a.encendido_s = a.encendido ? a.encendido_s + dt : 0;
      a.encendido = true;
      a.motivo = motivoOn;
      if (efecto && a.referencia === null) a.referencia = efecto.valor;
      if (a.acumulado_s + a.encendido_s >= maximo_s) {
        a.encendido = false;
        a.encendido_s = 0;
        a.acumulado_s = 0;
        a.motivo = "tiempo_maximo";
        a.bloqueo_restante_s = pausaSeguridad_s;
        if (!efecto) return;
        if (a.dudoso) {
          // Un ciclo con un encendido quitado por el desacuerdo de los sensores no demuestra nada.
          a.dudoso = false;
          a.referencia = null;
        } else if (efecto.valor - (a.referencia ?? efecto.valor) >= efecto.subidaMinima) {
          conEfecto(a);
        } else if (++a.ciclosSinEfecto >= CICLOS_SIN_EFECTO) {
          a.bloqueoLargo = true;
          a.motivo = "sin_efecto";
          a.bloqueo_restante_s = Math.max(BLOQUEO_SIN_EFECTO_S, a.bloqueo_restante_s);
          a.sinEfectoDesde_s ??= this.uptime_s;
        }
      }
    } else {
      if (a.encendido) {
        a.acumulado_s += a.encendido_s + dt;
        a.apagadoDesde_s = this.uptime_s;
      }
      a.encendido = false;
      a.encendido_s = 0;
      a.motivo = motivoOff;
      // La variable llegó a consigna: tuvo efecto.
      if (efecto) conEfecto(a);
    }
  }

  /** Avanza `dt` segundos: física y lazo de control. */
  paso(dt = 1): void {
    this.uptime_s += dt;
    this.reloj_s += dt;
    // Como el firmware: el nuevo se confirma tras 60 s de bucle principal.
    if (this.otaAPrueba && this.uptime_s >= 60) this.otaAPrueba = false;
    if (this.escenario) aplicarEscenario(this, dt);
    this.seguirRed(dt);
    const { atomizador_a, atomizador_b, ventilador, calentador } = this.actuadores;

    const atomizando = this.sinAgua ? 0 : Number(atomizador_a.encendido) + Number(atomizador_b.encendido);
    // La niebla tarda en evaporarse y llegar al sensor: lo que sube la humedad en este paso.
    this.nieblaEnCamino_s += atomizando * dt;
    const llega_s = this.nieblaEnCamino_s * (1 - Math.exp(-dt / RETARDO_NIEBLA_S));
    this.nieblaEnCamino_s -= llega_s;
    const nieblaQueLlega = dt > 0 ? llega_s / dt : 0;
    const exterior = this.ambienteAhora();
    this.crecido_s += dt;
    const plantas = this.plantas();
    const gas = this.fugaCo2 || (this.co2Montado()?.a.encendido === true && !this.botellaVacia) ? GAS_PPM_S : 0;
    const produccionCo2 = (plantas ? 0 : PRODUCCION_CO2_PPM_S[this.micelio]) + gas;
    const fuga = this.cupula ? FUGA_CON_CUPULA : 1;
    const secador = this.secadoMontado()?.a.encendido === true;
    const enfria = this.frioMontado()?.a.encendido === true && !this.frioAveriado;
    if (this.fisica === "realista") {
      const aire = pasoRealista(
        this,
        {
          atomizando: nieblaQueLlega,
          ventilador: ventilador.encendido,
          potenciaVentilador: this.potenciaVentilador_pct() / 100,
          calentador: calentador.encendido,
          calorLuces_c_s: this.calorDeLuces_c_s(),
          secando: secador && !this.secadorLleno,
          calorSecado_c_s: secador ? SECADO_C_POR_S : 0,
          enfriando: enfria,
          puertaAbierta: this.puertaAbierta,
          produccionCo2_ppm_s: produccionCo2,
          plantas,
          fuga,
          ambiente: exterior,
        },
        dt,
      );
      this.temperatura_c = aire.temperatura_c;
      this.humedad_pct = aire.humedad_pct;
      this.co2_ppm = aire.co2_ppm;
    } else {
      // Física de juguete.
      const flujos = plantas ? flujosPlantas(this, plantas) : null;
      const antes_pct = this.humedad_pct;
      const saturacion = saturacion_g_m3(this.temperatura_c);
      const aire = caudalVentilador(ventilador.encendido, this.potenciaVentilador_pct() / 100);
      this.humedad_pct += dt * (0.35 * nieblaQueLlega - 0.25 * aire - FUGA_JUGUETE_POR_S * fuga * (this.humedad_pct - exterior.humedad_pct));
      this.temperatura_c += dt * ((calentador.encendido ? 0.02 : 0) + this.calorDeLuces_c_s() + (secador ? SECADO_C_POR_S : 0) - (enfria ? FRIO_C_POR_S : 0) - 0.002 * (this.temperatura_c - exterior.temperatura_c));
      this.co2_ppm += dt * (produccionCo2 - aire * 0.03 * (this.co2_ppm - exterior.co2_ppm));
      if (flujos) {
        // Las plantas, y la fuga que devuelve el CO₂ que gastan: con setas esta física no la cuenta.
        this.humedad_pct += (dt * 100 * flujos.vapor_g_m3_s) / saturacion;
        this.co2_ppm += dt * (flujos.co2_ppm_s - FUGA_POR_S * fuga * (this.co2_ppm - exterior.co2_ppm));
      }
      if (this.puertaAbierta) {
        this.humedad_pct -= dt * PUERTA_POR_S * (this.humedad_pct - exterior.humedad_pct);
        this.temperatura_c -= dt * PUERTA_CALOR_POR_S * (this.temperatura_c - exterior.temperatura_c);
        this.co2_ppm -= dt * PUERTA_POR_S * (this.co2_ppm - exterior.co2_ppm);
      }
      // El ventilador mete aire de fuera: no puede secar la caja por debajo del ambiente. El
      // deshumidificador sí, y desde ahí la fuga la devuelve poco a poco.
      const suelo_pct = this.secadoMontado() ? Math.min(exterior.humedad_pct, antes_pct) : exterior.humedad_pct;
      this.humedad_pct = Math.min(99.5, Math.max(suelo_pct, this.humedad_pct));
      if (secador && !this.secadorLleno) {
        this.humedad_pct -= Math.max(0, this.humedad_pct - SECADO_SUELO_PCT) * (1 - Math.exp(-dt / SECADO_CONSTANTE_S));
      }
      this.co2_ppm = Math.max(plantas ? 0 : exterior.co2_ppm, this.co2_ppm);
    }

    // El depósito se gasta mientras nebulizan; vacío, los atomizadores ya no hacen nada.
    if (this.deposito_ml !== null && atomizando > 0) {
      this.deposito_ml = Math.max(0, this.deposito_ml - atomizando * CONSUMO_ATOMIZADOR_ML_S * dt);
      if (this.deposito_ml === 0) {
        this.sinAgua = true;
        this.anotar("depósito vacío");
      }
    }

    // La tierra se seca, y sus sondas lo cuentan: solo las mira el riego.
    this.suelo.secar(dt, this.temperatura_c, this.luzEncendida_pct());
    // La bomba de riego la moja, si tiene agua; lo que ya no absorbe va a la bandeja.
    if (this.riegoMontado()?.a.encendido && !this.sinAgua && !this.riegoSinAgua) {
      if (this.suelo.mojar(dt)) this.aguaEnBandeja = true;
      if (this.deposito_ml !== null) {
        this.deposito_ml = Math.max(0, this.deposito_ml - CAUDAL_RIEGO_ML_S * dt);
        if (this.deposito_ml === 0) this.sinAgua = true;
      }
    }
    this.suelo.revisar(this.uptime_s);
    // El agua de cultivo, sin bomba ni nada que la toque: solo se evapora.
    this.agua.pasar(dt, this.temperatura_c, this.uptime_s);

    // La bomba de rellenado llena el depósito: en unos segundos vuelve a haber agua.
    const bomba = this.bombaMontada();
    if (bomba?.a.encendido) {
      this.bombeado_s += dt;
      if (this.bombeado_s >= LLENADO_SIMULADO_S) {
        this.rellenar();
        this.bombeado_s = 0;
        this.anotar("la bomba ha llenado el depósito");
      }
    } else {
      this.bombeado_s = 0;
    }

    if (!this.fallos.has("sht45") && !this.lecturaFallida.sht45) this.ultimaLectura.sht45 = this.uptime_s;
    if (!this.fallos.has("scd40") && !this.lecturaFallida.scd40 && this.uptime_s % 5 === 0) {
      this.ultimaLectura.scd40 = this.uptime_s;
      this.scd40SinLectura = false;
    }

    this.controlar(dt);
    this.anotarEnHistorial(dt);
  }

  /**
   * Va haciendo la muestra del minuto, como el firmware: media de las lecturas válidas y
   * fracción del tiempo que estuvo encendido cada actuador. Al acabar el minuto la guarda
   * con `uptime_s` en su final; pasadas 1 440, cada una pisa la más vieja. Un paso de más
   * de un minuto deja una sola muestra: los minutos de en medio se quedan sin ella.
   */
  /**
   * Lo que el SHT45 da al lazo y al historial: el aire de la caja más el sesgo del sensor
   * (lo que mide) y, encima, la corrección de los ajustes. Sin ruido, como hasta ahora. Con
   * sesgo y corrección a 0 es el aire de la caja tal cual.
   */
  private sht45Corregido(): { humedad_pct: number; temperatura_c: number } {
    const sesgo = this.sesgoSht45;
    const correccion = {
      humedad_pct: this.ajustes.correccion_humedad_pct ?? 0,
      temperatura_c: this.ajustes.correccion_temperatura_c ?? 0,
    };
    if (!sesgo.humedad_pct && !sesgo.temperatura_c && !correccion.humedad_pct && !correccion.temperatura_c) {
      return { humedad_pct: this.humedad_pct, temperatura_c: this.temperatura_c };
    }
    return {
      humedad_pct: Math.min(100, Math.max(0, this.humedad_pct + sesgo.humedad_pct + correccion.humedad_pct)),
      temperatura_c: this.temperatura_c + sesgo.temperatura_c + correccion.temperatura_c,
    };
  }

  /** Lo que mide el SCD4x, sin ruido. */
  private co2Medido_ppm(): number {
    return Math.round(this.co2_ppm + this.desviacionCo2_ppm);
  }

  private anotarEnHistorial(dt: number): void {
    const m = this.minutoHistorial;
    m.observado_s += dt;
    for (const id of Object.keys(m.encendido_s) as IdActuador[]) {
      if (this.actuadores[id].encendido) m.encendido_s[id] += dt;
    }
    for (const e of this.extras) m.encendidoExtras_s[e.id] = (m.encendidoExtras_s[e.id] ?? 0) + (e.a.encendido ? dt : 0);
    // Sin ruido y sin tirar de this.aleatorio, para no mover la secuencia de los tests.
    if (this.sensorOk("sht45")) {
      // Como el firmware: el historial guarda lo corregido, que es con lo que se regula.
      const corregido = this.sht45Corregido();
      m.temperatura_c += corregido.temperatura_c;
      m.humedad_pct += corregido.humedad_pct;
      m.lecturasSht45++;
    }
    if (this.sensorOk("scd40")) {
      m.co2_ppm += this.co2_ppm + this.desviacionCo2_ppm;
      m.lecturasScd40++;
    }
    const segundo = this.clima2Medido();
    if (segundo) {
      const corregido = this.clima2Corregido(segundo);
      m.temperatura2_c += corregido.temperatura_c;
      m.humedad2_pct += corregido.humedad_pct;
      m.lecturasClima2++;
    }
    const minuto = Math.floor(this.uptime_s / PERIODO_HISTORIAL_S);
    if (minuto === m.minuto) return;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const fraccion = (id: IdActuador) => r2(Math.min(1, m.encendido_s[id] / m.observado_s));
    this.muestrasHistorial.push({
      uptime_s: minuto * PERIODO_HISTORIAL_S,
      temperatura_c: m.lecturasSht45 > 0 ? r1(m.temperatura_c / m.lecturasSht45) : null,
      humedad_pct: m.lecturasSht45 > 0 ? r1(m.humedad_pct / m.lecturasSht45) : null,
      co2_ppm: m.lecturasScd40 > 0 ? Math.round(m.co2_ppm / m.lecturasScd40) : null,
      actuadores: {
        atomizador_a: fraccion("atomizador_a"),
        atomizador_b: fraccion("atomizador_b"),
        ventilador: fraccion("ventilador"),
        calentador: fraccion("calentador"),
      },
      ...(this.extras.length > 0
        ? {
            extras: Object.fromEntries(
              this.extras.map((e) => [e.id, r2(Math.min(1, (m.encendidoExtras_s[e.id] ?? 0) / m.observado_s))]),
            ),
          }
        : {}),
      // Como el firmware: las dos columnas solo si la composición del arranque lo declara.
      ...(this.clima2EnPines()
        ? {
            clima_2: {
              temperatura_c: m.lecturasClima2 > 0 ? r1(m.temperatura2_c / m.lecturasClima2) : null,
              humedad_pct: m.lecturasClima2 > 0 ? r1(m.humedad2_pct / m.lecturasClima2) : null,
            },
          }
        : {}),
    });
    if (this.muestrasHistorial.length > CAPACIDAD_HISTORIAL) this.muestrasHistorial.shift();
    this.minutoHistorial = minutoVacio(minuto);
  }

  /**
   * `GET /api/historial` con la consulta ya validada: hasta `limite` muestras desde la
   * primera con `uptime_s >= desde_s`, y `siguiente_s` si quedan más.
   */
  historial(desde_s = 0, limite = CAPACIDAD_HISTORIAL): HistorialEstacion {
    const primera = this.muestrasHistorial.findIndex((m) => m.uptime_s >= desde_s);
    const desde = primera === -1 ? this.muestrasHistorial.length : primera;
    const muestras = this.muestrasHistorial.slice(desde, desde + limite);
    const siguiente = this.muestrasHistorial[desde + limite];
    return {
      uptime_s: this.uptime_s,
      periodo_s: PERIODO_HISTORIAL_S,
      muestras: structuredClone(muestras),
      siguiente_s: siguiente ? siguiente.uptime_s : null,
    };
  }

  /** El lazo de control: decide cada actuador. `dt` son los segundos que cuentan sus tiempos. */
  private controlar(dt: number): void {
    // Lo que el lazo haga con una salida a mano no cuenta: ni su tiempo máximo ni su vigilante
    // de efecto. Se guarda cómo estaba y, tras el lazo, se pone como manda el modo manual.
    const aMano = this.conManual ? IDS_ACTUADOR.filter((id) => this.manual[id] !== "auto") : [];
    const antes = aMano.map((id) => ({ ...this.actuadores[id] }));
    const parada = this.controlarClima(dt);
    if (this.conHora) this.controlarFunciones(dt, parada);
    aMano.forEach((id, i) => {
      Object.assign(this.actuadores[id], antes[i]);
      this.aplicarManual(id, dt);
    });
    // Detrás del modo manual: un atomizador encendido a mano también lo apaga.
    if (this.conSecado) this.controlarSecado(dt, parada);
    // Y un calentador encendido a mano, el aparato de frío.
    if (this.conFrio) this.controlarFrio(dt, parada);
    // Y la extracción, a mano o no, cierra la válvula de CO₂.
    if (this.conCo2) this.controlarCo2(dt, parada);
  }

  /**
   * Una salida a mano, con la precedencia de docs/api.md («Motivos») y del firmware: manda
   * `no_instalado` y después la pausa (en los dos modos, como `decidir_mando` en control.cpp);
   * en `encendido`, `sin_agua` (atomizadores), `fallo_sensor` (atomizadores y calentador, sin
   * el SHT45) y `sobretemperatura` (el calentador por encima del techo) la apagan; si no, `manual`, sin tiempo máximo ni bloqueos (por encima de
   * `fuera_de_servicio`, `tiempo_maximo`, `sin_efecto` y `prueba`). En `apagado`, apagada con
   * `manual`.
   */
  private aplicarManual(id: IdActuador, dt: number): void {
    const a = this.actuadores[id];
    if (!a.instalado) return;
    a.bloqueo_restante_s = 0;
    a.bloqueoLargo = false;
    a.acumulado_s = 0;
    a.ciclosSinEfecto = 0;
    a.referencia = null;
    const apagar = (motivo: string) => {
      a.encendido = false;
      a.encendido_s = 0;
      a.motivo = motivo;
    };
    // Como `decidir_mando` en control.cpp: la pausa gana a todo, también a lo apagado a mano.
    if (this.pausa().activa) return apagar(MOTIVO_PAUSA);
    if (this.manual[id] === "apagado") return apagar(MOTIVO_MANUAL);
    const humedad = id === "atomizador_a" || id === "atomizador_b";
    if (humedad && this.depositoSinAgua()) return apagar(MOTIVO_SIN_AGUA);
    if ((humedad || id === "calentador") && !this.sensorOk("sht45")) return apagar("fallo_sensor");
    if (id === "calentador" && this.sobreTecho) return apagar(MOTIVO_SOBRETEMPERATURA);
    a.encendido_s = a.encendido ? a.encendido_s + dt : 0;
    a.encendido = true;
    a.motivo = MOTIVO_MANUAL;
  }

  /** El grupo `autoajuste` de `/api/estado`: el ajuste y lo aprendido. */
  autoajuste(): EstadoAutoajuste {
    const { ganancia_pct_s, ciclos, rafaga_s } = this.aprendido;
    return {
      activo: this.ajustes.atomizadores_autoajuste ?? false,
      ganancia_pct_s: Math.round(ganancia_pct_s * 100) / 100,
      aprendida: ciclos > 0,
      ciclos,
      rafaga_s,
    };
  }

  /** Lo pedido a mano para esa luz si aún le queda tiempo; si no, `null`. */
  private luzPedida(id: string): { modo: ModoManual; hasta_s: number; brillo_pct: number } | null {
    const l = this.lucesPedidas[id];
    return l && l.hasta_s > this.uptime_s ? l : null;
  }

  /** Las luces montadas, por su id. */
  lucesMontadas(): string[] {
    return this.extras.filter((e) => e.funcion === "luz" && e.a.instalado).map((e) => e.id);
  }

  /** `GET` y `PUT /api/luces`, y el grupo `luces_a_mano` de `/api/estado`. */
  lucesAMano(): LucesAMano {
    return Object.fromEntries(
      this.lucesMontadas().map((id) => {
        const l = this.luzPedida(id);
        return [
          id,
          l
            ? { modo: l.modo, restante_s: Math.ceil(l.hasta_s - this.uptime_s), brillo_pct: l.modo === "encendido" ? l.brillo_pct : null }
            : { modo: "auto", restante_s: 0, brillo_pct: null },
        ];
      }),
    );
  }

  /** `PUT /api/luces` con un cuerpo ya validado: se aplica en el acto. */
  cambiarLuces(cambio: CambioLuces): LucesAMano {
    for (const [id, l] of Object.entries(cambio)) {
      if (l.modo === "auto") delete this.lucesPedidas[id];
      else this.lucesPedidas[id] = { modo: l.modo, hasta_s: this.uptime_s + (l.duracion_s ?? LUZ_A_MANO_S[1]), brillo_pct: l.brillo_pct ?? 100 };
    }
    this.controlar(0);
    return this.lucesAMano();
  }

  /** `GET` y `PUT /api/manual`, y el grupo `manual` de `/api/estado`. */
  modosManual(): ModosManual {
    return { ...this.manual };
  }

  /**
   * Cambia el modo de las salidas nombradas, como `PUT /api/manual` con un cuerpo ya validado:
   * `409 no_instalado` al encender un calentador que la caja no lleva (y entonces no cambia
   * nada). Una salida que vuelve a `auto` empieza apagada, con el tiempo encendido a cero y sin
   * bloqueo. Se aplica al momento; en el firmware, en la siguiente vuelta del lazo.
   */
  cambiarManual(cambio: CambioManual): ModosManual | RechazoPrueba {
    // Como api.cpp: mira lo que quedaría, no solo lo pedido.
    if ((cambio.calentador ?? this.manual.calentador) === "encendido" && !this.ajustes.calentador_instalado) {
      return { ok: false, codigo: "no_instalado", mensaje: "Esta caja no lleva calentador; no se ha cambiado nada" };
    }
    // Y, con `piezas_ausentes`, cualquiera de las otras tres que la caja no lleve.
    for (const id of IDS_ACTUADOR) {
      if (id !== "calentador" && (cambio[id] ?? this.manual[id]) === "encendido" && !this.actuadores[id].instalado) {
        return { ok: false, codigo: "no_instalado", mensaje: "Esta caja no lleva esa salida; no se ha cambiado nada" };
      }
    }
    for (const id of IDS_ACTUADOR) {
      const modo = cambio[id];
      if (modo === undefined) continue;
      if (modo === "auto" && this.manual[id] !== "auto") {
        const a = this.actuadores[id];
        Object.assign(a, actuador(a.instalado));
      }
      this.manual[id] = modo;
    }
    this.controlar(0);
    return this.modosManual();
  }

  /**
   * La «NVS» no ha dejado guardar `clave`: lo apunta como último error (grupo `nvs` de la
   * ficha) y devuelve los `detalles` del `500 error_interno`, con el código del ESP-IDF si el
   * firmware imitado tiene la capacidad `nvs`.
   */
  falloNvs(clave: string): { campo: string; motivo: string }[] {
    this.ultimoErrorNvs = { codigo: this.codigoFalloNvs, clave, en_s: this.uptime_s };
    return this.conManual ? [{ campo: CAMPO_NVS, motivo: this.codigoFalloNvs }] : [];
  }

  /** El grupo `nvs` de `/api/placa`: unas entradas fijas, de una placa con lo de siempre guardado. */
  private nvs(): NvsPlaca {
    const e = this.ultimoErrorNvs;
    const ultimo_error: ErrorNvs | null = e ? { codigo: e.codigo, clave: e.clave, hace_s: Math.max(0, Math.floor(this.uptime_s - e.en_s)) } : null;
    return { entradas_usadas: 113, entradas_libres: 391, entradas_total: 504, ultimo_error };
  }

  /** `true` si la salida es de luz, recirculación o rellenado: las decide `controlarFunciones`. */
  private esDeFuncion(id: string): boolean {
    return (FUNCIONES_CON_CAPACIDAD as readonly string[]).includes(this.funcionDe(id));
  }

  /**
   * Luz, recirculación y bomba de rellenado, como `decidir_luces`, `decidir_recirculacion` y
   * `decidir_rellenado` del firmware. `parada` es el motivo de la pausa o del fuera de
   * servicio, o `null`. Los sensores del clima no encienden ninguna; el SHT45 apaga la luz por
   * temperatura (capacidad `luz_regulable`).
   */
  private controlarFunciones(dt: number, parada: string | null): void {
    const vigente = this.pruebaVigente();
    /** El tramo de la prueba de esa salida (encendida o entre repeticiones), o `null` si no está en prueba. */
    const tramoPrueba = (id: string): boolean | null =>
      vigente && vigente.actuador === id ? vigente.pasado_s % (vigente.duracion_s + PRUEBA_APAGADO_S) < vigente.duracion_s : null;
    const fuera = parada === MOTIVO_FUERA_DE_SERVICIO;
    const enParada = parada !== null;

    // Luz: con hora, dentro de su horario. La pausa no la apaga; fuera de servicio, sí.
    const minuto = this.reloj.minutoDelDia(this.uptime_s);
    const sht = this.sensorOk("sht45");
    if (this.conLuzRegulable) this.corteDeLuz.decidir(sht ? this.sht45Corregido().temperatura_c : null, this.funciones.luz.corte_c);
    const cortada = this.conLuzRegulable && this.corteDeLuz.activo;
    const segundo = minuto === null ? -1 : minuto * 60 + (((this.reloj.epoch_s(this.uptime_s)! % 60) + 60) % 60);
    for (const e of this.extras.filter((x) => x.funcion === "luz")) {
      const horario = luzDeSalida(this.funciones, e.id);
      const dentro = minuto !== null && luzDentro(horario, minuto);
      const aMano = this.luzPedida(e.id);
      if (aMano) {
        // A mano: a la hora que sea, también en pausa y fuera de servicio, con los mismos cortes.
        const ciega = this.calienta(e.id) && !sht;
        const pide = aMano.modo === "encendido";
        this.brilloLuces[e.id] = aMano.brillo_pct;
        delete this.luzCortadaDesde_s[e.id];
        this.mandar(e.a, pide && !cortada && !ciega, MOTIVO_MANUAL, !pide ? MOTIVO_MANUAL : ciega ? "fallo_sensor" : MOTIVO_SOBRETEMPERATURA, LUZ_MAXIMA_S, dt, undefined, LUZ_PAUSA_S);
        continue;
      }
      const p = tramoPrueba(e.id);
      if (p !== null) {
        // En una prueba, al brillo de día y sin rampa. El corte manda también en ella.
        this.brilloLuces[e.id] = horario.brillo_pct ?? 100;
        delete this.luzCortadaDesde_s[e.id];
        const apagada = fuera ? parada! : p ? MOTIVO_SOBRETEMPERATURA : MOTIVO_PRUEBA;
        this.mandar(e.a, p && !cortada, MOTIVO_PRUEBA, apagada, LUZ_MAXIMA_S, dt, undefined, LUZ_PAUSA_S);
        continue;
      }
      // Un foco que calienta no se deja encendido sin medir la temperatura.
      const aCiegas = this.calienta(e.id) && !sht;
      const apagada = fuera
        ? parada!
        : minuto === null
          ? MOTIVO_SIN_HORA
          : !dentro
            ? MOTIVO_FUERA_DE_HORARIO
            : aCiegas
              ? "fallo_sensor"
              : MOTIVO_SOBRETEMPERATURA;
      this.brilloLuces[e.id] = brilloLuzPct(horario, segundo);
      this.mandar(e.a, !fuera && dentro && !aCiegas && !cortada, MOTIVO_HORARIO, apagada, LUZ_MAXIMA_S, dt, undefined, LUZ_PAUSA_S);
      if (fuera && e.a.instalado) e.a.motivo = parada!;
      if (e.a.instalado && e.a.motivo === MOTIVO_SOBRETEMPERATURA) this.luzCortadaDesde_s[e.id] ??= this.uptime_s;
      else delete this.luzCortadaDesde_s[e.id];
    }

    // Recirculación: `duracion_s` cada `periodo_s` (la primera al arrancar) y, con `con_niebla`,
    // mientras nebuliza algún atomizador. Apagada en pausa y fuera de servicio; el ciclo cortado
    // se hace entero al terminar. Lleva el tiempo máximo y la pausa del ventilador, salvo con
    // `continua`: siempre encendida, sin ninguno de los dos.
    const r = this.funciones.recirculacion;
    const c = this.consignasEnVigor().tiempos_maximos;
    if (r.continua) this.recirculacionDesde_s = null;
    const desde = this.recirculacionDesde_s;
    let enCiclo = desde !== null && this.uptime_s - desde < r.duracion_s;
    const toca = desde === null || this.uptime_s - desde >= r.periodo_s;
    if (enParada && enCiclo) {
      this.recirculacionDesde_s = null;
      enCiclo = false;
    }
    const periodica = !enParada && (enCiclo || toca);
    const atomizando = [this.actuadores.atomizador_a, this.actuadores.atomizador_b, ...this.extras.filter((x) => x.funcion === "humedad").map((x) => x.a)].some(
      (a) => a.encendido,
    );
    const niebla = !enParada && r.con_niebla && atomizando;
    let recirculando = false;
    let hay = false;
    for (const e of this.extras.filter((x) => x.funcion === "recirculacion")) {
      if (!e.a.instalado) continue;
      hay = true;
      const p = tramoPrueba(e.id);
      if (e.a.continua && (p !== null || !r.continua)) {
        // Al quitarla, o al probarla, decide desde apagada y con el tiempo a cero, como la placa.
        e.a.continua = false;
        e.a.encendido = false;
        e.a.encendido_s = 0;
        e.a.apagadoDesde_s = this.uptime_s;
      }
      if (p !== null) {
        this.mandar(e.a, p, MOTIVO_PRUEBA, enParada ? parada! : MOTIVO_PRUEBA, c.ventilador_s, dt);
        continue;
      }
      if (r.continua) {
        e.a.bloqueo_restante_s = 0;
        e.a.acumulado_s = 0;
        e.a.encendido_s = !enParada && e.a.encendido ? e.a.encendido_s + dt : 0;
        e.a.encendido = !enParada;
        e.a.motivo = enParada ? parada! : MOTIVO_CONTINUA;
        e.a.continua = true;
        continue;
      }
      const porMaximo = enParada ? null : this.motivoMaximo;
      const motivo = periodica ? MOTIVO_RECIRCULACION : niebla || porMaximo === null ? MOTIVO_NIEBLA : porMaximo;
      this.mandar(e.a, periodica || niebla || porMaximo !== null, motivo, enParada ? parada! : "en_consigna", c.ventilador_s, dt);
      if (e.a.encendido && periodica) recirculando = true;
      if (enParada && !e.a.encendido) e.a.motivo = parada!;
    }
    // El ciclo cuenta como empezado si alguna recirculó por él.
    if (hay && recirculando && toca && !enCiclo) this.recirculacionDesde_s = this.uptime_s;

    // Bomba de rellenado: la decide la bomba con el flotador y su guarda de tiempo la acota.
    const b = this.funciones.rellenado;
    let atendida = false;
    for (const e of this.extras.filter((x) => x.funcion === "rellenado")) {
      if (!e.a.instalado || atendida) {
        this.mandar(e.a, false, "", "no_instalado", b.max_s, dt, undefined, b.pausa_s);
        continue;
      }
      atendida = true;
      const p = tramoPrueba(e.id);
      const enPrueba = p !== null;
      const sensor = this.ajustes.deposito_sensor === true;
      const sinAgua = this.depositoSinAgua();
      const pide = this.bomba.actualizar({
        ahora_s: this.uptime_s,
        sensor,
        sinAgua,
        aguaConfirmada: this.aguaConfirmada(),
        permiso: !enParada && !enPrueba && e.a.bloqueo_restante_s === 0,
        max_s: b.max_s,
        pausa_s: b.pausa_s,
        diaMax: b.rellenados_dia_max,
      });
      const estabaBloqueada = e.a.bloqueo_restante_s > 0;
      this.mandar(e.a, enPrueba ? p : pide, enPrueba ? MOTIVO_PRUEBA : MOTIVO_RELLENANDO, "en_consigna", b.max_s, dt, undefined, b.pausa_s);
      // La guarda la cortó llenando (una prueba se comió parte del máximo): como agotar el tiempo.
      if (pide && !e.a.encendido && !estabaBloqueada && e.a.bloqueo_restante_s > 0) this.bomba.cortadaPorTiempo(this.uptime_s);
      if (!e.a.encendido) {
        e.a.motivo = enParada
          ? parada!
          : this.bomba.estado === "bloqueada"
            ? CODIGO_SIN_EFECTO
            : e.a.bloqueo_restante_s > 0
              ? "tiempo_maximo"
              : enPrueba
                ? MOTIVO_PRUEBA
                : !sensor
                  ? "fallo_sensor"
                  : sinAgua
                    ? MOTIVO_REPOSO
                    : "en_consigna";
      }
    }
    this.controlarRiego(dt, parada, tramoPrueba);
  }

  /** El deshumidificador, como `decidir_secado` del firmware. A quién le toca lo dejó dicho `controlarClima`. */
  private controlarSecado(dt: number, parada: string | null): void {
    const e = this.secadoMontado();
    if (!e) return;
    const { a } = e;
    const param = this.funciones.secado!;
    const hayMaxima = maximoDe(this.consignasEnVigor(), "humedad") !== null;
    const sht = this.sensorOk("sht45");
    const humedad = this.sht45Corregido().humedad_pct;
    const vigente = this.pruebaVigente();
    // La pausa cancela la prueba; fuera de servicio sí se prueba.
    const enPrueba = vigente?.actuador === e.id && parada !== MOTIVO_PAUSA;
    const caliente = sht && (this.maximoTemperatura.alta || this.sobreTecho);
    const pide = enPrueba || (sht && parada === null && this.secaHumedad);
    const atomizando = this.nebuliza();
    if (!enPrueba && !hayMaxima) {
      conEfecto(a);
      if (a.bloqueoLargo) {
        a.bloqueoLargo = false;
        a.bloqueo_restante_s = 0;
      }
    }
    const quiere = pide && !caliente && !atomizando && this.reposoCompresor_s() === 0;
    // El efecto es que baje: la humedad, con el signo cambiado. Parado por otra cosa no demuestra nada.
    const volvio = !enPrueba && sht && parada === null && !this.maximoHumedad.alta;
    const efecto = !enPrueba && (quiere || volvio) ? { valor: -humedad, subidaMinima: BAJADA_MINIMA.humedad } : undefined;
    const estaba = a.encendido;
    this.mandar(
      a,
      quiere,
      enPrueba ? MOTIVO_PRUEBA : MOTIVO_HUMEDAD_ALTA,
      "en_consigna",
      Math.min(param.max_s, RANGOS_SECADO.max_s[1]),
      dt,
      efecto,
      Math.max(param.pausa_s, RANGOS_SECADO.pausa_s[0]),
    );
    if (estaba && !a.encendido) this.secadoApagadoDesde_s = this.uptime_s;
    if (a.encendido) return;
    a.motivo = motivoSecadoApagado({
      parada,
      pide,
      caliente,
      sinEfecto: a.bloqueoLargo,
      bloqueado: a.bloqueo_restante_s > 0,
      atomizando,
      enPrueba,
      hayMaxima,
      sht,
      alta: this.maximoHumedad.alta,
    });
  }

  /** El aparato de frío, como `decidir_frio` del firmware. A quién le toca lo dejó dicho `controlarClima`. */
  private controlarFrio(dt: number, parada: string | null): void {
    const e = this.frioMontado();
    if (!e) return;
    const { a } = e;
    const { maximo_s, pausa_s } = this.tiemposFrio();
    const hayMaxima = maximoDe(this.consignasEnVigor(), "temperatura") !== null;
    const sht = this.sensorOk("sht45");
    const temperatura = this.sht45Corregido().temperatura_c;
    const vigente = this.pruebaVigente();
    // La pausa cancela la prueba; fuera de servicio sí se prueba.
    const enPrueba = vigente?.actuador === e.id && parada !== MOTIVO_PAUSA;
    const helada = sht && this.bajoSueloFrio;
    const pideLazo = sht && parada === null && this.enfriaTemperatura;
    const pide = enPrueba || pideLazo || (sht && parada === null && this.frioEnMinimo(dt));
    const calentando = this.calentadorEncendido();
    if (!enPrueba && !hayMaxima) {
      conEfecto(a);
      if (a.bloqueoLargo) {
        a.bloqueoLargo = false;
        a.bloqueo_restante_s = 0;
      }
    }
    const quiere = pide && !helada && !calentando && this.reposoFrio_s() === 0;
    // El efecto es que baje: la temperatura, con el signo cambiado. Parado por otra cosa no demuestra nada.
    const volvio = !enPrueba && sht && parada === null && !this.maximoTemperatura.alta;
    const efecto = !enPrueba && (quiere || volvio) ? { valor: -temperatura, subidaMinima: BAJADA_MINIMA.temperatura } : undefined;
    const estaba = a.encendido;
    const motivo = enPrueba ? MOTIVO_PRUEBA : pideLazo ? MOTIVO_TEMPERATURA_ALTA : MOTIVO_MINIMO_COMPRESOR;
    this.mandar(a, quiere, motivo, "en_consigna", maximo_s, dt, efecto, pausa_s);
    if (estaba && !a.encendido) this.frioApagadoDesde_s = this.uptime_s;
    if (!a.encendido || enPrueba) this.frioPorLazo = false;
    else if (!estaba) this.frioPorLazo = true;
    if (a.encendido) return;
    a.motivo = motivoFrioApagado({
      parada,
      pide,
      helada,
      sinEfecto: a.bloqueoLargo,
      bloqueado: a.bloqueo_restante_s > 0,
      calentando,
      enPrueba,
      hayMaxima,
      sht,
      alta: this.maximoTemperatura.alta,
    });
  }

  /** El riego, como `decidir_riego` del firmware: lo decide `BombaRiego` y la guarda de tiempo lo acota. */
  private controlarRiego(dt: number, parada: string | null, tramoPrueba: (id: string) => boolean | null): void {
    this.leerBandeja();
    const param = this.funciones.riego;
    const e = this.extras.find((x) => x.funcion === "riego" && x.a.instalado);
    if (!param || !e) return;
    const p = tramoPrueba(e.id);
    const epoch = this.reloj.epoch_s(this.uptime_s);
    const entradas: EntradasRiego = {
      ahora_s: this.uptime_s,
      hora:
        epoch === null
          ? null
          : {
              utc_s: epoch,
              dia: Math.floor((epoch + this.reloj.desfase_min(this.uptime_s)! * 60) / 86_400),
              minuto: this.reloj.minutoDelDia(this.uptime_s)!,
            },
      permiso: parada === null && p === null && e.a.bloqueo_restante_s === 0,
      sinAgua: this.depositoSinAgua(),
      bandejaConAgua: this.bandejaConAgua(),
      humedad_pct: this.suelo.estado(this.uptime_s)[param.sonda]?.humedad_pct ?? null,
      param,
    };
    const antes = this.riego.causa;
    const riega = this.riego.actualizar(entradas);
    if (this.riego.causa && !antes) this.anotar("riego bloqueado: dos riegos sin que suba la humedad del suelo");
    const pide = p === null ? riega : p && this.riego.admitePrueba(entradas);
    this.mandar(e.a, pide, p === null ? MOTIVO_REGANDO : MOTIVO_PRUEBA, "en_consigna", RANGOS_RIEGO.dosis_s[1], dt, undefined, RANGOS_RIEGO.pausa_s[0]);
    this.riego.anotarPrueba(p !== null && e.a.encendido, this.uptime_s);
    if (riega && !e.a.encendido) this.riego.cortada(entradas);
    if (e.a.encendido) return;
    const apagada = this.riego.motivoApagada(entradas);
    e.a.motivo =
      parada ??
      (this.riego.causa || entradas.sinAgua || entradas.bandejaConAgua
        ? apagada
        : e.a.bloqueo_restante_s > 0
          ? "tiempo_maximo"
          : p === null
            ? apagada
            : p
              ? MOTIVO_TOPE_DIARIO
              : MOTIVO_PRUEBA);
  }

  /** La válvula de CO₂, como `decidir_co2` del firmware: la decide `DosificadorCo2` y la guarda de tiempo la acota. */
  private controlarCo2(dt: number, parada: string | null): void {
    const e = this.co2Montado();
    if (!e) return;
    const { a } = e;
    const vigente = this.pruebaVigente();
    // La pausa cancela la prueba; fuera de servicio sí se prueba.
    const enPrueba = vigente?.actuador === e.id && parada !== MOTIVO_PAUSA;
    const tramo = enPrueba && vigente!.pasado_s < vigente!.duracion_s;
    const minuto = this.reloj.minutoDelDia(this.uptime_s);
    const epoch = this.reloj.epoch_s(this.uptime_s);
    const luces = this.extras.filter((x) => x.funcion === "luz" && x.a.instalado);
    const ventilando =
      this.ventilando || this.actuadores.ventilador.encendido || this.extras.some((x) => x.funcion === "extraccion" && x.a.encendido);
    this.ventilando = ventilando;
    const param = this.funciones.co2!;
    const entradas: EntradasCo2 = {
      ahora_s: this.uptime_s,
      dia: epoch === null ? null : Math.floor((epoch + this.reloj.desfase_min(this.uptime_s)! * 60) / 86_400),
      permiso: parada === null && !enPrueba && a.bloqueo_restante_s === 0,
      co2_ppm: this.conScd40 && this.sensorOk("scd40") ? this.co2Medido_ppm() : null,
      autocalibracion: this.ajustes.co2_autocalibracion,
      luz:
        minuto !== null &&
        (luces.length === 0
          ? luzDentro(this.funciones.luz, minuto)
          : luces.some((x) => x.a.encendido && luzDentro(luzDeSalida(this.funciones, x.id), minuto))),
      hayExtraccion: this.hayExtraccion,
      ventilando,
      minimo_ppm: minimoCo2(this.consignasEnVigor()),
      param,
    };
    const antes = this.co2.causa;
    const dosifica = this.co2.actualizar(entradas);
    if (this.co2.causa && !antes) this.anotar("válvula de CO₂ bloqueada: cinco pulsos sin que suba el CO₂");
    const pide = enPrueba ? tramo && this.co2.admitePrueba(entradas) : dosifica;
    this.mandar(a, pide, enPrueba ? MOTIVO_PRUEBA : MOTIVO_CO2_BAJO, "en_consigna", RANGOS_CO2.pulso_s[1], dt, undefined, RANGOS_CO2.pausa_s[0]);
    this.co2.anotarPrueba(enPrueba && a.encendido, this.uptime_s);
    if (dosifica && !a.encendido) this.co2.cortada(this.uptime_s);
    if (a.encendido) return;
    const cerrada = this.co2.motivoCerrada(entradas);
    a.motivo =
      parada ??
      (this.co2.causa
        ? cerrada
        : a.bloqueo_restante_s > 0
          ? "tiempo_maximo"
          : !enPrueba
            ? cerrada
            : entradas.co2_ppm !== null && entradas.co2_ppm >= CO2_TECHO_PPM
              ? "co2_alto"
              : ventilando
                ? MOTIVO_VENTILANDO
                : MOTIVO_PRUEBA);
  }

  /**
   * Regular la humedad por VPD, como `objetivo_humedad()` del firmware (vpd.cpp): con
   * `humedad.modo: "vpd"`, la humedad objetivo es la que da el VPD pedido a la temperatura del
   * SHT45, suavizada (constante de tiempo `VPD_SUAVIZADO_S`) y recortada a los rangos de siempre.
   * Deja en `objetivoHumedad` lo que dirá `/api/estado` y devuelve las consignas con ese objetivo.
   */
  private conObjetivoEfectivo(c: Consignas, sht: boolean, temperatura_c: number, dt: number): Consignas {
    if (!sht) this.temperaturaVpd_c = null;
    else if (this.temperaturaVpd_c === null) this.temperaturaVpd_c = temperatura_c;
    else if (dt > 0) this.temperaturaVpd_c += (temperatura_c - this.temperaturaVpd_c) * (1 - Math.exp(-dt / VPD_SUAVIZADO_S));
    const vpd = porVpd(c);
    const base = {
      modo: vpd ? ("vpd" as const) : ("humedad" as const),
      vpd_objetivo_kpa: vpd ? (c.humedad.vpd_objetivo_kpa ?? null) : null,
      temperatura_c: vpd && this.temperaturaVpd_c !== null ? Math.round(this.temperaturaVpd_c * 10) / 10 : null,
    };
    if (!regula(c, "humedad")) {
      this.objetivoHumedad = { ...base, objetivo_pct: null, motivo: "sin_regular" };
      return c;
    }
    if (!vpd) {
      this.objetivoHumedad = { ...base, objetivo_pct: c.humedad.objetivo_pct, motivo: "consigna" };
      return c;
    }
    const efectivo = objetivoPorVpd(c, this.temperaturaVpd_c);
    if (!efectivo) {
      this.objetivoHumedad = { ...base, objetivo_pct: null, motivo: "fallo_sensor" };
      return c;
    }
    this.objetivoHumedad = { ...base, ...efectivo };
    return { ...c, humedad: { ...c.humedad, objetivo_pct: efectivo.objetivo_pct } };
  }

  /** El grupo `humedad_objetivo` de `/api/estado` (capacidad `humedad_vpd`). */
  humedadObjetivo(): EstadoHumedadObjetivo {
    return { ...this.objetivoHumedad };
  }

  /** El lazo del clima: humedad, calor y extracción. Devuelve el motivo de la parada, si la hay. */
  private controlarClima(dt: number): string | null {
    const sht = this.sensorOk("sht45");
    // El lazo regula con la lectura del SHT45 ya corregida, no con el aire real de la caja.
    const lectura = this.sht45Corregido();
    // En modo `vpd`, con la humedad equivalente como objetivo: de aquí en adelante, una consigna más.
    const c = this.conHumedadVpd ? this.conObjetivoEfectivo(this.consignasEnVigor(), sht, lectura.temperatura_c, dt) : this.consignasEnVigor();
    const { atomizador_a, atomizador_b, ventilador, calentador } = this.actuadores;
    const scd = this.sensorOk("scd40");
    this.leerFlotador();
    const sinAgua = this.depositoSinAgua();
    // Techo de los calentadores a mano o en prueba, con su histéresis, como en el firmware:
    // solo se mira con lectura; sin ella se queda como estaba.
    if (sht) {
      if (lectura.temperatura_c > TEMPERATURA_TECHO_MANUAL_C) this.sobreTecho = true;
      else if (lectura.temperatura_c < TEMPERATURA_TECHO_MANUAL_C - HISTERESIS_TECHO_MANUAL_C) this.sobreTecho = false;
      if (lectura.temperatura_c <= FRIO_SUELO_C) this.bajoSueloFrio = true;
      else if (lectura.temperatura_c > FRIO_SUELO_C + HISTERESIS_SUELO_FRIO_C) this.bajoSueloFrio = false;
    }
    const techo = sht && this.sobreTecho;

    // Pausa de mantenimiento: nada pide encender. Los tiempos máximos, sus pausas de
    // seguridad y `sin_efecto` siguen contando como si el control no pidiera nada (por eso
    // no se pasa `efecto`: la caja abierta no demuestra que el actuador sirva). Fuera de
    // servicio es lo mismo sin final y con su motivo, que gana al de la pausa.
    const parada = this.conServicio && this.fueraDeServicio ? MOTIVO_FUERA_DE_SERVICIO : this.pausa().activa ? MOTIVO_PAUSA : null;
    // Los máximos: hasta que la medida vuelve, lo que la sube no pide nada (sin pelea entre lazos).
    const altos = [this.maximoHumedad, this.maximoTemperatura] as const;
    const medidas = [lectura.humedad_pct, lectura.temperatura_c] as const;
    altos.forEach((m, i) => m.decidir(c, sht && parada === null, medidas[i], this.uptime_s));
    this.motivoMaximo = null;
    this.desistido_s = 0;
    const hayExtraccion =
      (ventilador.instalado && (!this.conManual || this.manual.ventilador === "auto")) ||
      this.extras.some((e) => e.funcion === "extraccion" && e.a.instalado);
    this.hayExtraccion = hayExtraccion;
    this.ventilando = false;
    // El aire de fuera (capacidad `aire_exterior`): si ventilar bajaría cada medida. Solo lo miran
    // los dos máximos; sin lectura de fuera o del principal, como siempre.
    this.aireExterior.comparar(sht ? lectura : null, this.aireDeFuera());
    const fueraNoSeca = this.aireExterior.noSeca;
    const fueraNoEnfria = this.aireExterior.noEnfria;
    // Los dos sensores de clima de la caja (capacidad `desacuerdo_clima`): cada variable por su lado.
    // Solo lo miran la niebla y el calor del lazo, más abajo; sin lectura de los dos, como siempre.
    const segundoEnCaja = this.segundoDeLaCaja();
    this.desacuerdoClima.comparar(
      sht ? lectura : null,
      segundoEnCaja,
      { principal: this.modeloClima(), segundo: this.clima2EnPines()?.modelo ?? "sht31" },
      this.uptime_s,
    );
    if (parada !== null) this.desacuerdoClima.olvidarPeticiones();
    /** Apaga una salida que el principal pide porque el segundo no la pide: ni «en consigna» ni cuenta para `sin_efecto`. */
    const frenar = (a: Actuador, maximo_s: number) => {
      this.mandar(a, false, "", MOTIVO_SENSORES_EN_DESACUERDO, maximo_s, dt);
      if (a.instalado && a.motivo === MOTIVO_SENSORES_EN_DESACUERDO) {
        a.frenado = true;
        a.dudoso = true;
        a.referencia = null;
      }
    };
    const secado = this.secadoMontado();
    const reparto = secado
      ? repartirHumedad({
          orden: this.funciones.secado!.orden,
          alta: sht && this.maximoHumedad.alta,
          hayExtraccion,
          noBasta: this.maximoHumedad.noBasta,
          puede: !secado.a.bloqueoLargo && !this.maximoTemperatura.alta && !this.sobreTecho,
          fueraNoAyuda: fueraNoSeca,
        })
      : { ventila: true, seca: false };
    this.secaHumedad = reparto.seca;
    this.enfriaTemperatura = false;
    if (parada !== null) {
      const m = c.tiempos_maximos;
      this.mandar(atomizador_a, false, "", parada, m.atomizadores_s, dt);
      this.mandar(atomizador_b, false, "", parada, m.atomizadores_s, dt);
      this.mandar(calentador, false, "", parada, m.calentador_s, dt);
      this.mandar(ventilador, false, "", parada, m.ventilador_s, dt);
      const delClima = this.extras.filter((e) => !this.esDeFuncion(e.id));
      for (const e of delClima) this.mandar(e.a, false, "", parada, this.maximoDe(e.funcion), dt);
      // Un actuador bloqueado sigue bloqueado, pero lo que se ve es la parada.
      for (const a of [atomizador_a, atomizador_b, calentador, ventilador, ...delClima.map((e) => e.a)]) {
        if (a.instalado) a.motivo = parada;
      }
      // Fuera de servicio (no en pausa) una prueba de salida sí enciende la suya, como en
      // el firmware: es cuando se comprueba el cableado. En su tramo apagado sigue el
      // motivo de la parada.
      const enPrueba = parada === MOTIVO_FUERA_DE_SERVICIO ? this.pruebaVigente() : null;
      if (enPrueba && this.esDeFuncion(enPrueba.actuador)) {
        // La luz, la recirculación, la bomba y el riego las prueba controlarFunciones.
      } else if (enPrueba) {
        const a = this.actuadorDe(enPrueba.actuador)!;
        const funcion = this.funcionDe(enPrueba.actuador);
        const maximo_s = this.maximoDe(funcion);
        // Por encima del techo un calentador no enciende; apagado, se ve la parada.
        const porTecho = techo && funcion === "calor";
        if (!porTecho && enPrueba.pasado_s % (enPrueba.duracion_s + PRUEBA_APAGADO_S) < enPrueba.duracion_s) {
          this.mandar(a, true, MOTIVO_PRUEBA, MOTIVO_PRUEBA, maximo_s, 0);
        }
      } else if (parada === MOTIVO_FUERA_DE_SERVICIO) {
        this.pruebaEnCurso = null;
      }
      this.ventiladorPorCo2 = false;
      altos.forEach((m, i) => m.anotar(false, medidas[i], this.uptime_s, c.tiempos_maximos.ventilador_s));
      this.pideNiebla = this.enRafaga = this.enReposo = false;
      this.aprendido.cancelar();
      // La renovación a medias, o la que toque mientras tanto, se hace entera al terminar.
      if (this.enRenovacion || this.uptime_s - this.renovacionDesde_s >= c.renovacion.periodo_s) {
        this.renovacionPendiente = true;
      }
      this.enRenovacion = false;
      return parada;
    }
    this.pausaHasta_s = null;

    // Prueba de una salida: ese actuador hace lo que diga la prueba, sin mirar sensores ni
    // consignas y sin vigilar su efecto. El tiempo máximo y los bloqueos siguen mandando, y
    // lo encendido cuenta para el máximo. Los demás siguen con el lazo.
    const vigente = this.pruebaVigente();
    if (!vigente) this.pruebaEnCurso = null;
    // Con `porTecho` (un calentador por encima del techo) el tramo encendido se queda apagado
    // con `sobretemperatura`, que manda también sobre un bloqueo.
    const enPrueba = (a: Actuador, maximo_s: number, porTecho = false): boolean => {
      if (!vigente || this.actuadorDe(vigente.actuador) !== a) return false;
      const encendida = vigente.pasado_s % (vigente.duracion_s + PRUEBA_APAGADO_S) < vigente.duracion_s;
      this.mandar(a, encendida && !porTecho, MOTIVO_PRUEBA, MOTIVO_PRUEBA, maximo_s, dt);
      if (encendida && porTecho && a.instalado) a.motivo = MOTIVO_SOBRETEMPERATURA;
      return true;
    };

    // Ráfagas con reposo (`humedad.reposo_s` mayor que 0; un firmware anterior no lo
    // trae): una ráfaga de niebla, el reposo sin mirar la humedad y vuelta a decidir.
    const hrBaja = !this.maximoHumedad.alta && lectura.humedad_pct < c.humedad.objetivo_pct - c.humedad.banda_pct;
    // Con el autoajuste la niebla para en el objetivo (la que va de camino pone el resto) y hay
    // siempre reposo. Un firmware sin ráfagas no lo tiene.
    const autoajuste = this.conRafagas && this.ajustes.atomizadores_autoajuste === true;
    const hrAlta = this.maximoHumedad.alta || lectura.humedad_pct >= c.humedad.objetivo_pct + (autoajuste ? 0 : c.humedad.banda_pct);
    // Desde la 0.29.0, de los ajustes de la caja (iguales de día y de noche) y nunca más que la
    // pausa de seguridad menos 1, como el lazo del firmware.
    const rafaga_s = this.conRafagasCaja ? this.rafagaCaja.atomizadores_rafaga_s : (c.humedad.rafaga_s ?? 0);
    const reposoPedido_s = this.conRafagasCaja ? this.rafagaCaja.atomizadores_reposo_s : (c.humedad.reposo_s ?? 0);
    const reposo_s = Math.min(autoajuste && reposoPedido_s <= 0 ? REPOSO_AUTO_S : reposoPedido_s, c.tiempos_maximos.pausa_s - 1);
    // Sin ningún atomizador instalado (ni de siempre ni añadido) no hay nada que nebulice: ni
    // ráfagas ni autoajuste (`hay_humedad` en control.cpp).
    const hayHumedad = [atomizador_a, atomizador_b, ...this.extras.filter((e) => e.funcion === "humedad").map((e) => e.a)].some(
      (a) => a.instalado,
    );
    // Un lazo apagado en las consignas no pide nada: sus salidas, con `sin_regular`.
    const regulaHumedad = regula(c, "humedad");
    const conRafagas = sht && reposo_s > 0 && hayHumedad && regulaHumedad;
    // Lo que hicieron los atomizadores desde el ciclo anterior. A mano o en una prueba, la
    // medida no vale. Tampoco con un ventilador de extracción en marcha (la renovación del
    // arranque y las periódicas, el CO₂, a mano o en prueba): seca la caja mientras se mide.
    if (autoajuste && conRafagas) {
      const nebulizando = [atomizador_a, atomizador_b, ...this.extras.filter((e) => e.funcion === "humedad").map((e) => e.a)].filter(
        (a) => a.encendido,
      );
      // El deshumidificador también seca, y el frío condensa.
      const extrayendo = ventilador.encendido || this.extras.some((e) => ["extraccion", "secado", "frio"].includes(e.funcion) && e.a.encendido);
      if (extrayendo || nebulizando.some((a) => a.motivo === MOTIVO_MANUAL || a.motivo === MOTIVO_PRUEBA)) this.aprendido.cancelar();
      else this.aprendido.observar(lectura.humedad_pct, nebulizando.length > 0, this.uptime_s, reposo_s);
    } else {
      this.aprendido.cancelar();
    }
    // Donde deja de pedir niebla el principal, y con él el segundo sensor.
    const apagadoNiebla_pct = c.humedad.objetivo_pct + (autoajuste ? 0 : c.humedad.banda_pct);
    let frenaNiebla = false;
    if (!conRafagas) {
      this.pideNiebla = this.enRafaga = this.enReposo = false;
    } else {
      if (this.enReposo && this.uptime_s - this.rafagaDesde_s >= reposo_s) this.enReposo = false;
      if (!this.enReposo) {
        this.pideNiebla = hrBaja || (this.pideNiebla && !hrAlta);
        frenaNiebla = this.desacuerdoClima.frenarNiebla(this.pideNiebla, c.humedad.objetivo_pct, apagadoNiebla_pct);
        if (!this.pideNiebla || frenaNiebla) {
          this.enRafaga = false;
        } else if (!this.enRafaga) {
          this.enRafaga = true;
          this.rafagaDesde_s = this.uptime_s;
          if (autoajuste) this.aprendido.empezar(lectura.humedad_pct, c.humedad.objetivo_pct, rafaga_s, this.uptime_s);
        } else if (
          this.uptime_s - this.rafagaDesde_s >=
          (autoajuste && this.aprendido.rafaga_s > 0 ? Math.min(rafaga_s, this.aprendido.rafaga_s) : rafaga_s)
        ) {
          this.enRafaga = false;
          this.enReposo = true;
          this.rafagaDesde_s = this.uptime_s;
        }
      }
    }

    // Humedad: histéresis sobre el SHT45. Sin SHT45, apagados. Las añadidas de humedad
    // comparten la decisión y cada una lleva sus salvaguardas, como en el firmware.
    const deFuncion = (f: FuncionSalida) => this.extras.filter((e) => e.funcion === f).map((e) => e.a);
    for (const a of [atomizador_a, atomizador_b, ...deFuncion("humedad")]) {
      if (sinAgua) {
        // Solo añade apagado, también para la prueba de salidas. Un bloqueo sigue contando
        // por debajo, pero lo que se ve es que falta el agua.
        this.mandar(a, false, "", MOTIVO_SIN_AGUA, c.tiempos_maximos.atomizadores_s, dt);
        a.motivo = MOTIVO_SIN_AGUA;
        continue;
      }
      if (enPrueba(a, c.tiempos_maximos.atomizadores_s)) continue;
      if (!regulaHumedad) {
        this.mandar(a, false, "", MOTIVO_SIN_REGULAR, c.tiempos_maximos.atomizadores_s, dt);
        continue;
      }
      if (!sht) {
        this.mandar(a, false, "", "fallo_sensor", c.tiempos_maximos.atomizadores_s, dt);
        continue;
      }
      if (conRafagas) {
        const efecto = { valor: lectura.humedad_pct, subidaMinima: SUBIDA_MINIMA_HUMEDAD_PCT };
        if (this.enReposo) {
          // Sigue faltando humedad: ni es «en consigna» ni dice nada del efecto.
          this.mandar(a, false, "", MOTIVO_REPOSO, c.tiempos_maximos.atomizadores_s, dt);
        } else if (frenaNiebla) {
          frenar(a, c.tiempos_maximos.atomizadores_s);
        } else {
          this.mandar(a, this.pideNiebla, "bajo_consigna", "en_consigna", c.tiempos_maximos.atomizadores_s, dt, efecto);
        }
        continue;
      }
      const bajo = hrBaja;
      const alto = hrAlta;
      // Frenado sigue pidiendo: al dejar de frenar enciende aunque ya esté dentro de la banda.
      const quiere = bajo || ((a.encendido || a.frenado === true) && !alto);
      if (this.desacuerdoClima.frenarNiebla(quiere, c.humedad.objetivo_pct, apagadoNiebla_pct)) {
        frenar(a, c.tiempos_maximos.atomizadores_s);
        continue;
      }
      this.mandar(a, quiere, "bajo_consigna", "en_consigna", c.tiempos_maximos.atomizadores_s, dt, {
        valor: lectura.humedad_pct,
        subidaMinima: SUBIDA_MINIMA_HUMEDAD_PCT,
      });
    }

    // Una ráfaga con todo apagado (bloqueo) no cuenta: empezará entera cuando puedan encender.
    if (this.enRafaga && ![atomizador_a, atomizador_b, ...deFuncion("humedad")].some((a) => a.encendido)) this.enRafaga = false;

    // El calentador del lazo espera a que el compresor del frío cumpla su mínimo encendido.
    const esperaAlFrio = sht && !this.bajoSueloFrio && this.frioEnMinimo(dt);
    // Temperatura: histéresis sobre el SHT45, sin respaldo del SCD40.
    for (const a of [calentador, ...deFuncion("calor")]) {
      if (enPrueba(a, c.tiempos_maximos.calentador_s, techo)) {
        // Lo manda la prueba.
      } else if (!regula(c, "temperatura")) {
        this.mandar(a, false, "", MOTIVO_SIN_REGULAR, c.tiempos_maximos.calentador_s, dt);
      } else if (!sht) {
        this.mandar(a, false, "", "fallo_sensor", c.tiempos_maximos.calentador_s, dt);
      } else {
        const bajo = !this.maximoTemperatura.alta && lectura.temperatura_c < c.temperatura.objetivo_c - c.temperatura.banda_c;
        const alto = this.maximoTemperatura.alta || lectura.temperatura_c >= c.temperatura.objetivo_c + c.temperatura.banda_c;
        const quiere = !esperaAlFrio && (bajo || ((a.encendido || a.frenado === true) && !alto));
        if (this.desacuerdoClima.frenarCalor(quiere, c.temperatura.objetivo_c, c.temperatura.objetivo_c + c.temperatura.banda_c)) {
          frenar(a, c.tiempos_maximos.calentador_s);
          continue;
        }
        this.mandar(a, quiere, "bajo_consigna", "en_consigna", c.tiempos_maximos.calentador_s, dt, {
          valor: lectura.temperatura_c,
          subidaMinima: SUBIDA_MINIMA_TEMPERATURA_C,
        });
      }
    }

    // CO₂ y renovación. Sin SCD40 (caído o porque la caja no lo lleva), solo el ciclo de
    // renovación. El ventilador de siempre que la caja no lleva no enciende (`mandar` no lo
    // toca) y la renovación y el CO₂ siguen con los de extracción añadidos.
    // Con válvula de CO₂, por encima de su techo se ventila siempre, diga lo que diga la consigna.
    const conTecho = this.co2Montado() !== undefined;
    const vigilaCo2 = regula(c, "co2") || conTecho;
    const maximoCo2 = !conTecho ? c.co2.maximo_ppm : regula(c, "co2") ? Math.min(c.co2.maximo_ppm, CO2_TECHO_PPM) : CO2_TECHO_PPM;
    if (scd && vigilaCo2) {
      if (this.co2_ppm > maximoCo2) this.ventiladorPorCo2 = true;
      else if (this.co2_ppm < maximoCo2 - 100) this.ventiladorPorCo2 = false;
    } else {
      this.ventiladorPorCo2 = false;
    }
    // Por encima de un máximo se ventila, salvo contra un atomizador o un calentador encendido a
    // mano o en prueba.
    const encendida = (a: Actuador, f: FuncionSalida) => a.encendido || deFuncion(f).some((x) => x.encendido);
    const atomizando = atomizador_a.encendido || encendida(atomizador_b, "humedad");
    const calentando = encendida(calentador, "calor");
    // Tampoco por un máximo que el aire de fuera no bajaría: solo quita esa extracción.
    const quierePorHumedad = this.maximoHumedad.pide && reparto.ventila && !atomizando;
    const porHumedad = quierePorHumedad && !fueraNoSeca;
    const frio = this.frioMontado();
    const repartoTemperatura = frio
      ? repartirTemperatura({
          orden: this.funciones.frio!.orden,
          alta: sht && this.maximoTemperatura.alta,
          hayExtraccion,
          noBasta: this.maximoTemperatura.noBasta,
          puede: !frio.a.bloqueoLargo && !calentando && !this.bajoSueloFrio,
          fueraNoAyuda: fueraNoEnfria,
        })
      : { ventila: true, enfria: false };
    this.enfriaTemperatura = repartoTemperatura.enfria;
    const quierePorTemperatura = this.maximoTemperatura.pide && repartoTemperatura.ventila && !calentando;
    const porTemperatura = quierePorTemperatura && !fueraNoEnfria;
    const sinAyuda = (quierePorHumedad && fueraNoSeca) || (quierePorTemperatura && fueraNoEnfria);
    const hayMaximo = (maximoDe(c, "humedad") !== null && !this.soloSeca()) || (maximoDe(c, "temperatura") !== null && !this.soloEnfria());
    const renueva = regula(c, "renovacion");
    const parado =
      !vigilaCo2 && !renueva && !hayMaximo ? MOTIVO_SIN_REGULAR : hayMaximo && !sht ? "fallo_sensor" : "en_consigna";
    /** Uno de extracción, con su motivo por orden de prioridad: CO₂, humedad, temperatura y renovación. */
    const extraer = (a: Actuador) => {
      const pedido = this.ventiladorPorCo2 || porHumedad || porTemperatura || this.enRenovacion;
      // Lo pedido cuenta aunque su guarda de tiempo no lo deje encender.
      this.ventilando ||= pedido;
      const motivo = this.ventiladorPorCo2
        ? "co2_alto"
        : porHumedad
          ? MOTIVO_HUMEDAD_ALTA
          : porTemperatura
            ? MOTIVO_TEMPERATURA_ALTA
            : "renovacion";
      this.mandar(a, pedido, motivo, parado, c.tiempos_maximos.ventilador_s, dt);
      // Solo se ventilaría por un máximo y se ha dejado de insistir.
      const desistidos = altos.filter((m) => m.desistido && (m === this.maximoHumedad ? reparto : repartoTemperatura).ventila);
      if (!pedido && desistidos.length > 0 && a.instalado) {
        a.motivo = CODIGO_SIN_EFECTO;
        this.desistido_s = Math.min(...desistidos.map((m) => m.bloqueoRestante_s(this.uptime_s)));
      } else if (!pedido && sinAyuda && a.instalado && a.motivo === parado) {
        // Solo se ventilaría por un máximo y el aire de fuera no lo bajaría.
        a.motivo = MOTIVO_EXTERIOR_NO_AYUDA;
      }
      return a.encendido;
    };
    // Los ventiladores añadidos siguen al de siempre, cada uno con sus guardas.
    const extraccion = () =>
      deFuncion("extraccion").filter((a) => !enPrueba(a, c.tiempos_maximos.ventilador_s) && extraer(a)).length > 0;
    /** Lo que ha hecho la extracción: lo mira el vigilante de los máximos y lo acompaña la recirculación. */
    const terminar = (extrayendo: boolean) => {
      // Ventilar con un aire de fuera que se sabe que no la baja no cuenta como un ciclo sin efecto.
      this.maximoHumedad.anotar(extrayendo && !atomizando && reparto.ventila && !fueraNoSeca, medidas[0], this.uptime_s, c.tiempos_maximos.ventilador_s);
      this.maximoTemperatura.anotar(
        extrayendo && !calentando && repartoTemperatura.ventila && !fueraNoEnfria,
        medidas[1],
        this.uptime_s,
        c.tiempos_maximos.ventilador_s,
      );
      this.motivoMaximo = !extrayendo ? null : porHumedad ? MOTIVO_HUMEDAD_ALTA : porTemperatura ? MOTIVO_TEMPERATURA_ALTA : null;
      return null;
    };
    // Con el ventilador en prueba, la renovación que tocaba empezar espera a que termine.
    if (enPrueba(ventilador, c.tiempos_maximos.ventilador_s)) return terminar(extraccion());
    if (renueva) {
      const enCiclo = this.uptime_s - this.renovacionDesde_s;
      if (enCiclo >= c.renovacion.periodo_s || this.renovacionPendiente) this.renovacionDesde_s = this.uptime_s;
      this.renovacionPendiente = false;
    }
    this.enRenovacion = renueva && this.uptime_s - this.renovacionDesde_s < c.renovacion.duracion_s;
    const elDeSiempre = extraer(ventilador);
    return terminar(extraccion() || elDeSiempre);
  }

  /** Lleva deshumidificador y seca sin ventilar: la extracción no mira la humedad máxima. */
  private soloSeca(): boolean {
    return this.secadoMontado() !== undefined && this.funciones.secado!.orden === "solo_secar";
  }

  /** Lleva aparato de frío y enfría sin ventilar: la extracción no mira la temperatura máxima. */
  private soloEnfria(): boolean {
    return this.frioMontado() !== undefined && this.funciones.frio!.orden === "solo_enfriar";
  }

  /** El tiempo máximo de una función, de `tiempos_maximos` (y de `/api/funciones` la luz y la bomba). */
  private maximoDe(funcion: FuncionSalida): number {
    const m = this.consignasEnVigor().tiempos_maximos;
    if (funcion === "luz") return LUZ_MAXIMA_S;
    if (funcion === "rellenado") return this.funciones.rellenado.max_s;
    if (funcion === "riego") return RANGOS_RIEGO.dosis_s[1];
    if (funcion === "secado") return this.funciones.secado!.max_s;
    if (funcion === "frio") return this.funciones.frio!.max_s;
    if (funcion === "co2") return RANGOS_CO2.pulso_s[1];
    return funcion === "extraccion" || funcion === "recirculacion" ? m.ventilador_s : funcion === "calor" ? m.calentador_s : m.atomizadores_s;
  }

  estado(): EstadoEstacion {
    const sht = this.sensorOk("sht45");
    const scd = this.sensorOk("scd40");
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const sinLectura = (s: SensorId) =>
      (this.ultimaLectura[s] === 0 && this.fallos.has(s)) || (s === "scd40" && this.scd40SinLectura);
    const edad = (s: SensorId) => (sinLectura(s) ? null : this.uptime_s - this.ultimaLectura[s]);
    // Lo que mide el sensor (el aire, su sesgo y algo de ruido) y lo que publica: lo medido
    // más la corrección de los ajustes.
    const medido = {
      temperatura_c: r1(this.temperatura_c + this.sesgoSht45.temperatura_c + this.ruido(0.05)),
      humedad_pct: r1(Math.min(100, Math.max(0, this.humedad_pct + this.sesgoSht45.humedad_pct + this.ruido(0.2)))),
    };
    const corregido = corregirSht45(medido, {
      humedad_pct: this.ajustes.correccion_humedad_pct ?? 0,
      temperatura_c: this.ajustes.correccion_temperatura_c ?? 0,
    });
    const tSht = corregido.temperatura_c;
    const hSht = corregido.humedad_pct;
    const co2 = Math.round(this.co2_ppm + this.desviacionCo2_ppm + this.ruido(5));

    // Como el firmware: el bus delante (es la causa) y detrás el `sin_respuesta` de cada sensor.
    const fallos: FalloSensor[] = [];
    if (this.falloBus) {
      fallos.push({
        sensor: ORIGEN_BUS,
        codigo: this.falloBus.codigo,
        mensaje: MENSAJES_BUS[this.falloBus.codigo],
        desde_s: this.falloBus.desde_s,
      });
    }
    for (const [sensor, desde_s] of this.fallos) {
      // Una caja declarada sin SCD40 no lleva su fallo.
      if (sensor === "scd40" && !this.conScd40) continue;
      fallos.push({
        sensor,
        codigo: "sin_respuesta",
        mensaje:
          sensor === "sht45"
            ? `El ${nombreModelo(this.modeloClima(), "sht45")} no responde en ${DIRECCIONES_CLIMA[this.modeloClima()].join(" ni en ")}`
            : `El ${nombreModelo(this.conModelosSensor ? this.modeloCo2 : null, "scd40")} no responde en ${DIRECCION_SCD4X}`,
        desde_s,
      });
    }

    // Sonda del sustrato: la temperatura real del aire (sin el ruido del SHT45) más el calor
    // del micelio y su sesgo, en los escalones de 1/16 °C de una DS18B20. Sin tirar de
    // this.aleatorio, para no mover la secuencia de los tests. Como el firmware, publica lo
    // medido con la corrección sumada y, aparte, lo medido.
    const conSonda = this.conSustrato && this.ajustes.sonda_sustrato === true;
    const sustratoOk = conSonda && this.sustratoCaidoDesde_s === null;
    const sustratoMedido = sustratoOk
      ? Math.round((this.temperatura_c + this.sustratoExceso_c + this.sesgoSustrato_c) * 16) / 16
      : null;
    if (conSonda && this.sustratoCaidoDesde_s !== null) {
      fallos.push({
        sensor: ORIGEN_SUSTRATO,
        codigo: "sin_respuesta",
        mensaje: "La sonda del sustrato no responde: revisa el cable y la resistencia de 4,7 kΩ",
        desde_s: this.sustratoCaidoDesde_s,
      });
    }

    // Sensor de luz: como en el firmware, detrás de la sonda del sustrato.
    const luzOk = this.conSensorLuz && this.luzCaidaDesde_s === null;
    if (this.luzCaidaDesde_s !== null) {
      fallos.push({
        sensor: ORIGEN_BH1750,
        codigo: "sin_respuesta",
        mensaje: `El BH1750 no responde en ${DIRECCION_BH1750}`,
        desde_s: this.luzCaidaDesde_s,
      });
    }

    // Segundo sensor de clima: solo informa, y con el bus averiado tampoco contesta.
    const segundo = this.clima2EnPines();
    const segundoMedido = this.clima2Medido();
    const segundoPublicado = segundoMedido ? this.clima2Corregido(segundoMedido) : null;
    // Suelto, o con el bus averiado, que se lo lleva por delante como a los demás.
    const segundoCaidoDesde_s = this.clima2CaidoDesde_s ?? this.falloBus?.desde_s ?? null;
    if (segundo && segundoCaidoDesde_s !== null) {
      fallos.push({
        sensor: ORIGEN_CLIMA_2,
        codigo: "sin_respuesta",
        mensaje: `El segundo sensor de clima (${segundo.modelo.toUpperCase()}) no responde en ${textoDireccionesClima2(segundo.modelo)}`,
        desde_s: segundoCaidoDesde_s,
      });
    }

    // Sondas de humedad del suelo: detrás del sensor de luz.
    fallos.push(...this.suelo.fallos(), ...this.agua.fallos());

    if (this.composicionInvalida) {
      fallos.push({
        sensor: ORIGEN_COMPOSICION,
        codigo: "invalida",
        mensaje: "La composición guardada no vale: la placa usa la de fábrica hasta que se corrija",
        desde_s: 0,
      });
    }
    if (this.nivel?.sinAgua) {
      const mensaje = this.riegoMontado() ? MENSAJE_SIN_AGUA_RIEGO : MENSAJE_SIN_AGUA;
      fallos.push({ sensor: ORIGEN_DEPOSITO, codigo: CODIGO_SIN_AGUA, mensaje, desde_s: this.nivel.desde_s });
    }

    const actuadores = {} as EstadoEstacion["actuadores"];
    const todas: [string, Actuador][] = [
      ...(Object.entries(this.actuadores) as [string, Actuador][]),
      ...this.extras.map((e): [string, Actuador] => [e.id, e.a]),
    ];
    for (const [id, a] of todas) {
      const funcion = this.funcionDe(id);
      if (a.instalado && a.sinEfectoDesde_s !== null) {
        fallos.push({
          sensor: id,
          codigo: CODIGO_SIN_EFECTO,
          mensaje:
            MENSAJES_SIN_EFECTO[id as IdActuador] ??
            (funcion === "calor"
              ? `El calentador ${id} no sube la temperatura: revisa su alimentación`
              : funcion === "secado"
              ? `El deshumidificador no baja la humedad: vacía su depósito y mira que esté encendido y la caja cerrada. Se vuelve a intentar cada 30 min`
              : funcion === "frio"
              ? `El aparato de frío no baja la temperatura: mira que esté encendido, que eche fuera su calor y la caja cerrada. Se vuelve a intentar cada 30 min`
              : `El atomizador ${id} no sube la humedad: revisa el agua del depósito`),
          desde_s: a.sinEfectoDesde_s,
        });
      }
      const conPotencia = this.conLuzRegulable ? funcionRegulable(funcion) : funcion === "extraccion";
      actuadores[id] = {
        instalado: a.instalado,
        encendido: a.encendido,
        ...(conPotencia && (id === "ventilador" || this.conSalidasExtra)
          ? { potencia_pct: a.encendido ? this.potenciaDe(id) : 0 }
          : {}),
        ...(this.conSalidasExtra ? { funcion } : {}),
        motivo: a.motivo,
        encendido_s: a.encendido_s,
        bloqueo_restante_s:
          funcion === "secado" && a.instalado
            ? Math.max(a.bloqueo_restante_s, this.reposoCompresor_s())
            : funcion === "frio" && a.instalado
            ? Math.max(a.bloqueo_restante_s, this.reposoFrio_s())
            : funcion === "co2" && a.instalado
            ? Math.max(a.bloqueo_restante_s, this.co2.espera_s(this.uptime_s, this.funciones.co2!))
            : funcion === "extraccion" && a.motivo === CODIGO_SIN_EFECTO
              ? Math.max(a.bloqueo_restante_s, this.desistido_s)
              : a.bloqueo_restante_s,
        // Con `piezas_ausentes`, una de las cuatro de siempre sin instalar no tiene pin: sin `salida`.
        ...(this.conPrueba && !(this.conPiezasAusentes && !a.instalado && (IDS_ACTUADOR as readonly string[]).includes(id))
          ? {
              salida: {
                pin: this.pinDe(id),
                activo_bajo: this.activoBajoDe(id),
                nivel: nivelDe({ activo_bajo: this.activoBajoDe(id) }, a.encendido),
              },
            }
          : {}),
      };
    }

    for (const m of [this.maximoHumedad, this.maximoTemperatura]) {
      const fallo = (m === this.maximoHumedad ? this.soloSeca() : this.soloEnfria()) ? null : m.fallo();
      if (fallo) fallos.push(fallo);
    }

    for (const e of this.extras) {
      const desde_s = this.luzCortadaDesde_s[e.id];
      if (desde_s === undefined) continue;
      fallos.push({
        sensor: e.id,
        codigo: MOTIVO_SOBRETEMPERATURA,
        mensaje: `La luz ${e.id} está apagada por temperatura alta y vuelve sola al enfriarse la caja: revisa la ventilación, el brillo y dónde va el foco`,
        desde_s,
      });
    }

    // Como el firmware, detrás de los actuadores: la falta de hora con alguna luz montada y la
    // bomba de rellenado sin flotador o bloqueada.
    const bomba = this.bombaMontada();
    const conLuz = this.extras.some((e) => e.funcion === "luz" && e.a.instalado);
    const riego = this.riegoMontado() ? this.funciones.riego! : null;
    const porHorario = riego?.modo === "horario";
    const valvula = this.co2Montado();
    const { ciclo } = this.funciones;
    const enriquece =
      valvula !== undefined &&
      (minimoCo2(this.consignas) !== null ||
        (ciclo?.activo === true && (minimoCo2(ciclo.noche) !== null || (ciclo.tramos ?? []).some((t) => minimoCo2(t.consignas) !== null))));
    if (this.conHora && !this.reloj.valida() && (conLuz || porHorario || enriquece)) {
      const mensaje = mensajeSinHora(conLuz, porHorario, enriquece);
      fallos.push({ sensor: ORIGEN_HORA, codigo: MOTIVO_SIN_HORA, mensaje, desde_s: 0 });
    }
    if (bomba && !this.ajustes.deposito_sensor) {
      fallos.push({ sensor: ORIGEN_RELLENADO, codigo: CODIGO_SIN_FLOTADOR, mensaje: MENSAJE_SIN_FLOTADOR, desde_s: 0 });
    }
    if (bomba && this.bomba.estado === "bloqueada") {
      fallos.push({
        sensor: ORIGEN_RELLENADO,
        codigo: CODIGO_SIN_EFECTO,
        mensaje: MENSAJES_BLOQUEO[this.bomba.causa ?? "sin_nivel"] ?? MENSAJES_BLOQUEO.sin_nivel,
        desde_s: this.bomba.bloqueadaDesde_s,
      });
    }
    fallos.push(
      ...fallosDeRiego({
        uptime_s: this.uptime_s,
        bandejaDesde_s: this.bandeja?.conAgua ? this.bandeja.desde_s : null,
        riego: this.riego,
        param: riego,
        sonda: riego && this.suelo.pines[riego.sonda] !== null ? (this.suelo.calibraciones[riego.sonda] ? "bien" : "sin_calibrar") : "falta",
      }),
    );
    if (valvula) {
      fallos.push(
        ...fallosDeCo2({
          id: valvula.id,
          uptime_s: this.uptime_s,
          co2: this.co2,
          param: this.funciones.co2!,
          activo: enriquece,
          conSensor: this.conScd40,
          autocalibracion: this.ajustes.co2_autocalibracion,
        }),
      );
    }

    return {
      nombre: this.nombre,
      mac: this.mac,
      version: this.version,
      uptime_s: this.uptime_s,
      wifi_rssi_dbm: Math.round(this.rssiBase_dbm + this.ruido(4)),
      sensores: {
        sht45: {
          ok: sht,
          temperatura_c: sht ? tSht : null,
          humedad_pct: sht ? hSht : null,
          edad_s: edad("sht45"),
          ...(this.conCorreccionSht45
            ? {
                medido: {
                  temperatura_c: sht ? medido.temperatura_c : null,
                  humedad_pct: sht ? medido.humedad_pct : null,
                },
              }
            : {}),
        },
        scd40: {
          ...(this.conPiezasAusentes ? { instalado: this.conScd40 } : {}),
          ok: scd,
          co2_ppm: scd ? co2 : null,
          temperatura_c: scd ? r1(this.temperatura_c + 0.5) : null,
          humedad_pct: scd ? r1(Math.min(this.humedad_pct - 2.5, 90)) : null,
          edad_s: this.conScd40 ? edad("scd40") : null,
          // El simulador aplica los ajustes al momento; sin sensor no hay nada que configurar.
          configurado: this.conScd40,
        },
        ...(this.conDeposito
          ? {
              deposito: this.ajustes.deposito_sensor
                ? // Recién activado y aún sin leer, se da lo que lee el flotador.
                  { instalado: true, ok: !(this.nivel?.sinAgua ?? this.sinAgua) }
                : { instalado: false, ok: null },
            }
          : {}),
        // Como el firmware: el grupo solo sale con el ajuste activado.
        ...(conSonda
          ? {
              sustrato: {
                ok: sustratoOk,
                temperatura_c:
                  sustratoMedido === null
                    ? null
                    : corregirSustrato(sustratoMedido, this.ajustes.correccion_sustrato_c ?? 0),
                // La sonda se lee cada 5 s; caída, lo que lleva sin contestar.
                edad_s: sustratoOk ? this.uptime_s % 5 : this.uptime_s - this.sustratoCaidoDesde_s!,
                ...(this.conCorreccionSustrato ? { medido: { temperatura_c: sustratoMedido } } : {}),
              },
            }
          : {}),
        // Como el firmware: el grupo solo sale si ha encontrado el sensor.
        ...(this.conSensorLuz
          ? {
              bh1750: {
                ok: luzOk,
                luz_lux: luzOk ? this.luz_lux() : null,
                // Se lee cada 5 s; caído, lo que lleva sin contestar.
                edad_s: luzOk ? this.uptime_s % 5 : this.uptime_s - this.luzCaidaDesde_s!,
              },
            }
          : {}),
        // Como el firmware: el grupo solo sale si la composición del arranque lo declara.
        ...(segundo
          ? {
              clima_2: {
                modelo: segundo.modelo,
                sitio: segundo.sitio,
                ok: segundoPublicado !== null,
                temperatura_c: segundoPublicado?.temperatura_c ?? null,
                humedad_pct: segundoPublicado?.humedad_pct ?? null,
                // Se lee cada 5 s; caído, lo que lleva sin contestar.
                edad_s: segundoPublicado
                  ? this.uptime_s % PERIODO_LECTURA_S.clima_2
                  : this.uptime_s - (segundoCaidoDesde_s ?? this.uptime_s),
                medido: {
                  temperatura_c: segundoMedido?.temperatura_c ?? null,
                  humedad_pct: segundoMedido?.humedad_pct ?? null,
                },
              },
            }
          : {}),
        ...this.suelo.estado(this.uptime_s),
        ...this.agua.estado(
          this.uptime_s,
          this.temperatura_c,
          // Compensa con la sonda de temperatura solo si está en el depósito y va bien.
          conSonda && sustratoMedido !== null && this.ajustes.sonda_sustrato_en === "deposito"
            ? corregirSustrato(this.temperatura_c, this.ajustes.correccion_sustrato_c ?? 0)
            : null,
        ),
        ...(this.bandeja ? { bandeja: { instalado: true, ok: !this.bandeja.conAgua } } : {}),
      },
      control: {
        temperatura_c: sht ? tSht : null,
        humedad_pct: sht ? hSht : null,
        co2_ppm: scd ? co2 : null,
      },
      actuadores,
      fallos,
      diagnostico: {
        motivo_reinicio: this.motivoReinicio,
        // Sin tirar de this.aleatorio, para no mover la secuencia de los tests.
        memoria_libre_bytes: 182_000 - (this.uptime_s % 60) * 16,
        memoria_minima_bytes: 151_208,
        // Como el firmware: un ciclo cada 250 ms, alguno algo más largo.
        ciclo_maximo_ms: this.uptime_s > 0 ? 250 + (this.uptime_s % 13) : null,
        ...(this.conRegistro ? { arranques: this.arranques.arranques } : {}),
      },
      ...(this.conPausa ? { pausa: this.pausa() } : {}),
      ...(this.conPrueba ? { prueba: this.prueba() } : {}),
      ...(this.conServicio ? { fuera_de_servicio: this.fueraDeServicio } : {}),
      ...(this.conHora ? { hora: this.hora() } : {}),
      ...(bomba ? { rellenado: this.bomba.json(this.uptime_s, this.funciones.rellenado.pausa_s) } : {}),
      ...(riego ? { riego: this.riego.json(this.uptime_s, riego) } : {}),
      ...(valvula ? { co2: this.co2.json(this.uptime_s, this.funciones.co2!) } : {}),
      // Delante del modo manual, como en el firmware.
      ...(this.conCiclo ? { ciclo: this.cicloDelEstado() } : {}),
      ...(this.conHumedadVpd ? { humedad_objetivo: this.humedadObjetivo() } : {}),
      // Solo con el segundo sensor declarado fuera de la caja, como el firmware.
      ...(this.conAireExterior && segundo?.sitio === "exterior" ? { aire_exterior: this.aireExterior.json() } : {}),
      // Y este, solo con el segundo dentro de la caja.
      ...(this.conDesacuerdoClima && segundo?.sitio === "caja" ? { desacuerdo_clima: this.desacuerdoClima.json() } : {}),
      ...(this.conManual ? { manual: this.modosManual() } : {}),
      // Detrás del modo manual, como en el firmware.
      ...(this.conAutoajuste ? { autoajuste: this.autoajuste() } : {}),
      ...(this.conLucesAMano && this.lucesMontadas().length > 0 ? { luces_a_mano: this.lucesAMano() } : {}),
    };
  }
}

/** Escritura atómica, como la NVS: un corte a medias no deja un archivo roto. */
function guardarJson(archivo: string, datos: unknown): void {
  mkdirSync(path.dirname(archivo), { recursive: true });
  const temporal = `${archivo}.tmp`;
  writeFileSync(temporal, `${JSON.stringify(datos, null, 2)}\n`);
  renameSync(temporal, archivo);
}

// ---------------------------------------------------------------- HTTP

/**
 * Toda respuesta cierra la conexión, como el firmware (el `WebServer` de Arduino manda siempre
 * `Connection: close`). Si quedara abierta, el `fetch` de la web la guardaría para la petición
 * siguiente y, al parar el simulador y arrancar otro en el mismo puerto, esa petición saldría por
 * una conexión muerta y fallaría con ECONNRESET.
 */
function enviar(res: http.ServerResponse, codigo: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) {
  const texto = JSON.stringify(cuerpo);
  res.writeHead(codigo, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(texto),
    Connection: "close",
    ...cabeceras,
  });
  res.end(texto);
}

function error(
  res: http.ServerResponse,
  http_: number,
  codigo: string,
  mensaje: string,
  detalles: { campo: string; motivo: string }[] = [],
  cabeceras: Record<string, string> = {},
) {
  enviar(res, http_, { error: { codigo, mensaje, detalles } }, cabeceras);
}


/** Como `intentos.h` del firmware: fallos seguidos de `PUT /api/clave` antes del freno, y lo que dura. */
export const INTENTOS_CLAVE_MAXIMOS = 5;
export const INTENTOS_CLAVE_ESPERA_S = 60;

/**
 * El cuerpo de `PUT /api/clave`, como `leer_clave_nueva` de api.cpp: `nueva` obligatoria, un
 * texto de 8 a 64 caracteres ASCII imprimibles sin espacios, o `null` para quitarla.
 */
function validarClaveNueva(
  cuerpo: object,
): { ok: true; nueva: string | null } | { ok: false; detalles: { campo: string; motivo: string }[] } {
  const detalles: { campo: string; motivo: string }[] = [];
  let nueva: string | null = null;
  let visto = false;
  for (const [campo, valor] of Object.entries(cuerpo)) {
    if (campo !== "nueva") {
      detalles.push({ campo, motivo: "campo desconocido" });
      continue;
    }
    visto = true;
    if (valor === null) nueva = null;
    else if (typeof valor !== "string") detalles.push({ campo, motivo: "debe ser un texto, o null para quitar la contraseña" });
    else if (!/^[\x21-\x7e]{8,64}$/.test(valor)) detalles.push({ campo, motivo: "debe tener de 8 a 64 caracteres, sin espacios ni tildes" });
    else nueva = valor;
  }
  if (!visto) detalles.push({ campo: "nueva", motivo: "falta" });
  return detalles.length > 0 ? { ok: false, detalles } : { ok: true, nueva };
}

function mismaClave(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

/**
 * `POST /api/ota` como el firmware: comprueba las cabeceras antes de leer el cuerpo (y si
 * algo no vale contesta y cierra sin leerlo), luego tamaño, MD5 y que sea una imagen de
 * ESP32. Si todo vale responde `200` y se «reinicia» con la versión de la imagen.
 */
function manejarOta(estacion: EstacionSimulada, req: http.IncomingMessage, res: http.ServerResponse) {
  const rechazar = (http_: number, codigo: string, mensaje: string, detalles: { campo: string; motivo: string }[] = [], extra = {}) =>
    error(res, http_, codigo, mensaje, detalles, extra);

  if (estacion.claveOta === null) {
    return rechazar(403, "ota_desactivado", "Esta estación no tiene contraseña de actualización");
  }
  const auth = req.headers.authorization ?? "";
  const m = /^Bearer (.+)$/.exec(auth);
  if (!m || !mismaClave(m[1], estacion.claveOta)) {
    return rechazar(401, "no_autorizado", "Falta la contraseña o no es correcta", [], { "WWW-Authenticate": "Bearer" });
  }
  if ((req.headers["content-type"] ?? "").toLowerCase().split(";")[0].trim() !== "application/octet-stream") {
    return rechazar(415, "tipo_no_soportado", "El firmware se envía como application/octet-stream");
  }
  const longitudCruda = req.headers["content-length"];
  const longitud = longitudCruda !== undefined && /^\d+$/.test(longitudCruda) ? Number(longitudCruda) : NaN;
  if (!Number.isFinite(longitud) || longitud === 0) {
    return rechazar(400, "cabecera_invalida", "Falta Content-Length o no vale", [
      { campo: "Content-Length", motivo: "obligatoria" },
    ]);
  }
  const md5 = String(req.headers["x-md5"] ?? "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(md5)) {
    return rechazar(400, "cabecera_invalida", "Falta X-MD5 o no vale", [
      { campo: "X-MD5", motivo: "32 dígitos hexadecimales" },
    ]);
  }
  // Como ota.cpp: el tamaño se compara con la partición después de mirar las cabeceras.
  if (longitud > TAMANO_MAXIMO_OTA) {
    return rechazar(413, "cuerpo_demasiado_grande", `El firmware no cabe: como mucho ${TAMANO_MAXIMO_OTA} bytes`);
  }
  if (estacion.otaAPrueba || estacion.reiniciando) {
    return rechazar(503, "ocupado", "El firmware en marcha aún está a prueba");
  }

  const trozos: Buffer[] = [];
  let recibidos = 0;
  req.on("data", (t: Buffer) => {
    recibidos += t.length;
    estacion.bytesOtaRecibidos += t.length;
    if (recibidos <= longitud) trozos.push(t);
  });
  req.on("end", () => {
    const imagen = Buffer.concat(trozos);
    if (recibidos !== longitud) {
      return rechazar(400, "cabecera_invalida", "El cuerpo no mide lo que dice Content-Length", [
        { campo: "Content-Length", motivo: "no coincide con el cuerpo" },
      ]);
    }
    if (createHash("md5").update(imagen).digest("hex") !== md5) {
      return rechazar(422, "firmware_invalido", "El MD5 no coincide; sigue el firmware anterior");
    }
    if (imagen[0] !== BYTE_MAGICO_ESP32) {
      return rechazar(422, "firmware_invalido", "No es un firmware de ESP32; sigue el firmware anterior");
    }
    const nueva = versionDeImagen(imagen) ?? siguienteVersion(estacion.version);
    enviar(res, 200, { ok: true, bytes: imagen.length, md5, reinicio_s: Math.round(estacion.reinicioOtaMs / 1000) });
    estacion.programarReinicioOta(nueva);
  });
}

export function manejador(estacion: EstacionSimulada): http.RequestListener {
  return (req, res) => {
    // «Reiniciándose» o sin red: no hay nadie al otro lado.
    if (estacion.reiniciando || estacion.sinRed) {
      req.socket.destroy();
      return;
    }
    const ruta = (req.url ?? "/").split("?")[0];
    const metodo = req.method ?? "GET";
    const rutas: Record<string, string[]> = {
      "/api/info": ["GET"],
      "/api/estado": ["GET"],
      "/api/consignas": ["GET", "PUT"],
      "/api/ajustes": ["GET", "PUT"],
      "/api/calibracion/co2": ["POST"],
      ...(estacion.conSuelo ? { "/api/calibracion/suelo": ["GET", "PUT"] } : {}),
      ...(estacion.conPhEc ? { "/api/calibracion/agua": ["GET", "POST"] } : {}),
      ...(estacion.conPausa ? { "/api/pausa": ["POST", "DELETE"] } : {}),
      ...(estacion.conPrueba ? { "/api/prueba": ["POST"] } : {}),
      ...(estacion.conServicio ? { "/api/servicio": ["GET", "PUT"] } : {}),
      ...(estacion.conNombre ? { "/api/nombre": ["PUT"] } : {}),
      ...(estacion.conHistorial ? { "/api/historial": ["GET"] } : {}),
      ...(estacion.conRegistro ? { "/api/registro": ["GET"] } : {}),
      ...(estacion.conPlaca ? { "/api/placa": ["GET"] } : {}),
      ...(estacion.conComposicion ? { "/api/composicion": ["GET", "PUT"] } : {}),
      ...(estacion.conHora
        ? { "/api/hora": ["GET", "PUT"], "/api/funciones": ["GET", "PUT"], "/api/rellenado/rearmar": ["POST"] }
        : {}),
      ...(estacion.conRiego ? { "/api/riego/desbloquear": ["POST"] } : {}),
      ...(estacion.conCo2 ? { "/api/co2/desbloquear": ["POST"] } : {}),
      ...(estacion.conOta ? { "/api/ota": ["POST"] } : {}),
      ...(estacion.conManual ? { "/api/manual": ["GET", "PUT"] } : {}),
      ...(estacion.conLucesAMano ? { "/api/luces": ["GET", "PUT"] } : {}),
      ...(estacion.conCambiarClave ? { "/api/clave": ["PUT"] } : {}),
    };
    const permitidos = rutas[ruta];
    if (!permitidos) return error(res, 404, "no_encontrado", `No existe ${ruta}`);
    if (!permitidos.includes(metodo)) {
      return error(res, 405, "metodo_no_permitido", `Esta ruta solo admite ${permitidos.join(" y ")}`, [], {
        Allow: permitidos.join(", "),
      });
    }

    if (ruta === "/api/ota") return manejarOta(estacion, req, res);

    if (metodo === "GET") {
      if (ruta === "/api/info") return enviar(res, 200, estacion.info());
      if (ruta === "/api/estado") return enviar(res, 200, estacion.estado());
      if (ruta === "/api/ajustes") return enviar(res, 200, estacion.ajustesJson());
      if (ruta === "/api/servicio") return enviar(res, 200, estacion.servicio());
      if (ruta === "/api/registro") return enviar(res, 200, estacion.registroArranques());
      if (ruta === "/api/placa") return enviar(res, 200, estacion.placa());
      if (ruta === "/api/composicion") return enviar(res, 200, estacion.composicion());
      if (ruta === "/api/calibracion/suelo") return enviar(res, 200, estacion.suelo.calibraciones);
      if (ruta === "/api/calibracion/agua") return enviar(res, 200, estacion.agua.calibraciones());
      if (ruta === "/api/hora") return enviar(res, 200, estacion.hora());
      if (ruta === "/api/funciones") return enviar(res, 200, estacion.funciones);
      if (ruta === "/api/manual") return enviar(res, 200, estacion.modosManual());
      if (ruta === "/api/luces") return enviar(res, 200, estacion.lucesAMano());
      if (ruta === "/api/historial") {
        const consulta = validarConsultaHistorial(new URLSearchParams((req.url ?? "").split("?")[1] ?? ""));
        if (!consulta.ok) {
          return error(res, 422, "historial_invalido", "Hay parámetros de la consulta que no valen", consulta.detalles);
        }
        // En filas compactas, con sus columnas en `campos`, como el firmware.
        const pagina = estacion.historial(consulta.desde_s, consulta.limite);
        return enviar(res, 200, {
          uptime_s: pagina.uptime_s,
          periodo_s: pagina.periodo_s,
          campos: [...CAMPOS_HISTORIAL, ...estacion.extras.map((e) => e.id), ...(estacion.llevaClima2 ? CAMPOS_CLIMA_2 : [])],
          muestras: pagina.muestras.map((m) => [
            m.uptime_s,
            m.temperatura_c,
            m.humedad_pct,
            m.co2_ppm,
            m.actuadores.atomizador_a,
            m.actuadores.atomizador_b,
            m.actuadores.ventilador,
            m.actuadores.calentador,
            // Cambiar la composición reinicia y vacía el historial: todas llevan las mismas.
            ...estacion.extras.map((e) => m.extras?.[e.id] ?? 0),
            ...(estacion.llevaClima2 ? [m.clima_2?.temperatura_c ?? null, m.clima_2?.humedad_pct ?? null] : []),
          ]),
          siguiente_s: pagina.siguiente_s,
        });
      }
      return enviar(res, 200, estacion.consignas);
    }

    // PUT /api/consignas, PUT /api/ajustes, PUT /api/servicio, PUT /api/nombre, POST
    // /api/calibracion/co2 y POST y DELETE /api/pausa. Con token, antes de mirar el cuerpo, como el firmware.
    const token = estacion.token();
    if (ruta === "/api/prueba") {
      // Siempre la contraseña de actualización, haya o no token, y antes de mirar el cuerpo.
      if (estacion.claveOta === null) {
        return error(
          res,
          403,
          "prueba_desactivada",
          "Esta estación no tiene contraseña de actualización: ponle una en el portal para poder probar sus salidas",
        );
      }
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], estacion.claveOta)) {
        return error(
          res,
          401,
          "no_autorizado",
          "Falta la contraseña de actualización o no es correcta; no se ha encendido nada",
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
    } else if (ruta === "/api/calibracion/suelo" || ruta === "/api/calibracion/agua") {
      const sondas = ruta === "/api/calibracion/agua" ? "de pH y de conductividad" : "de humedad del suelo";
      // Siempre la contraseña de actualización, haya o no token, y antes de mirar el cuerpo.
      if (estacion.claveOta === null) {
        return error(
          res,
          403,
          "calibracion_protegida",
          `Esta estación no tiene contraseña de actualización: ponle una en el portal para poder calibrar sus sondas ${sondas}`,
        );
      }
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], estacion.claveOta)) {
        return error(
          res,
          401,
          "no_autorizado",
          "Falta la contraseña de actualización o no es correcta; no se ha calibrado nada",
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
    } else if (ruta === "/api/riego/desbloquear" || ruta === "/api/co2/desbloquear") {
      const [codigo, que] = ruta === "/api/co2/desbloquear" ? ["co2_protegido", "CO₂"] : ["riego_protegido", "riego"];
      // Siempre la contraseña de actualización, haya o no token, y antes de mirar el cuerpo.
      if (estacion.claveOta === null) {
        return error(
          res,
          403,
          codigo,
          `Esta estación no tiene contraseña de actualización: ponle una en el portal para poder quitar el bloqueo del ${que}`,
        );
      }
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], estacion.claveOta)) {
        return error(
          res,
          401,
          "no_autorizado",
          `Falta la contraseña de actualización o no es correcta; el ${que} sigue como estaba`,
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
    } else if (ruta === "/api/manual" || ruta === "/api/luces") {
      // Como la prueba: siempre la contraseña de actualización, también para volver a `auto`
      // o apagar, haya o no token, y antes de mirar el cuerpo.
      if (estacion.claveOta === null) {
        return error(
          res,
          403,
          "manual_desactivado",
          "Esta estación no tiene contraseña de actualización: ponle una en el portal para poder usar el modo manual",
        );
      }
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], estacion.claveOta)) {
        return error(
          res,
          401,
          "no_autorizado",
          "Falta la contraseña de actualización o no es correcta; no se ha cambiado nada",
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
    } else if (ruta === "/api/clave") {
      // Siempre la contraseña de actualización en vigor, antes de mirar el cuerpo, y con freno:
      // tras varios fallos seguidos ni siquiera se compara durante un rato.
      if (estacion.claveOta === null) {
        req.resume();
        return error(
          res,
          403,
          "clave_desactivada",
          "Esta estación no tiene contraseña de actualización: no hay nada que cambiar por aquí. Se pone en el portal de configuración",
        );
      }
      const espera_s = estacion.esperaClave_s();
      if (espera_s > 0) {
        req.resume();
        return error(
          res,
          429,
          "demasiados_intentos",
          `Demasiados intentos con una contraseña que no es; no se ha cambiado nada. Reintenta en ${espera_s} s`,
          [],
          { "Retry-After": String(espera_s) },
        );
      }
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], estacion.claveOta)) {
        estacion.anotarFalloClave();
        req.resume();
        return error(
          res,
          401,
          "no_autorizado",
          "Falta la contraseña de actualización actual o no es correcta; no se ha cambiado nada",
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
      estacion.anotarAciertoClave();
    } else if (token !== null && ruta !== "/api/composicion") {
      // La composición no pide el token de las escrituras sino la contraseña de
      // actualización, y después de mirar el cuerpo, como el firmware.
      const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
      if (!m || !mismaClave(m[1], token)) {
        return error(
          res,
          401,
          "no_autorizado",
          "Falta el token de la estación o no es correcto; no se ha cambiado nada",
          [],
          { "WWW-Authenticate": "Bearer" },
        );
      }
    }
    // Sin cuerpo: terminar la pausa. Sin pausa en curso no es un error.
    if (metodo === "DELETE") {
      req.resume();
      return enviar(res, 200, estacion.reanudar());
    }
    // El rearme va sin cuerpo (o con `{}`): sin tipo de contenido no se mira nada más.
    if (ruta === "/api/rellenado/rearmar" && !req.headers["content-type"]) {
      req.resume();
      if (!estacion.bombaMontada()) return error(res, 409, "sin_rellenado", "Esta caja no tiene bomba de rellenado montada");
      return enviar(res, 200, estacion.rearmarBomba());
    }
    // Quitar el bloqueo del riego o el del CO₂, igual.
    const desbloquear = () => {
      if (ruta === "/api/co2/desbloquear") {
        if (!estacion.co2Montado()) return error(res, 409, "sin_co2", "Esta caja no tiene válvula de CO₂ montada");
        try {
          return enviar(res, 200, estacion.desbloquearCo2());
        } catch {
          return error(res, 500, "error_interno", "No se pudo guardar; la válvula de CO₂ sigue bloqueada", estacion.falloNvs("co2"));
        }
      }
      if (!estacion.riegoMontado()) return error(res, 409, "sin_riego", "Esta caja no tiene riego montado");
      try {
        return enviar(res, 200, estacion.desbloquearRiego());
      } catch {
        return error(res, 500, "error_interno", "No se pudo guardar; el riego sigue bloqueado", estacion.falloNvs("riego"));
      }
    };
    if ((ruta === "/api/riego/desbloquear" || ruta === "/api/co2/desbloquear") && !req.headers["content-type"]) {
      req.resume();
      return desbloquear();
    }
    // Como `leer_objeto_json` en api.cpp: primero el tamaño (413) y luego el tipo (415).
    const esJson = (req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json");
    const longitudDeclarada = Number(req.headers["content-length"] ?? 0);
    const limiteCuerpo = estacion.limiteCuerpo();
    const cuerpoGrande = `El cuerpo pasa de ${limiteCuerpo / 1024} KiB`;
    if (longitudDeclarada > limiteCuerpo) {
      req.resume();
      return error(res, 413, "cuerpo_demasiado_grande", cuerpoGrande);
    }
    const trozos: Buffer[] = [];
    let tamano = 0;
    let demasiado = false;
    req.on("data", (t: Buffer) => {
      tamano += t.length;
      if (tamano > limiteCuerpo) demasiado = true;
      else trozos.push(t);
    });
    req.on("end", () => {
      if (demasiado) return error(res, 413, "cuerpo_demasiado_grande", cuerpoGrande);
      if (!esJson) return error(res, 415, "tipo_no_soportado", "El cuerpo debe ser application/json");
      let cuerpo: unknown;
      try {
        cuerpo = JSON.parse(Buffer.concat(trozos).toString("utf8"));
      } catch {
        return error(res, 400, "json_invalido", "El cuerpo no es JSON");
      }
      if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
        return error(res, 400, "json_invalido", "El cuerpo debe ser un objeto JSON");
      }
      if (ruta === "/api/prueba") {
        const r = validarPrueba(cuerpo, estacion.salidasProbables());
        if (!r.ok) return error(res, 422, "prueba_invalida", "La prueba no vale; no se ha encendido nada", r.detalles);
        const hecha = estacion.probar(r.actuador, r.duracion_s, r.repeticiones);
        if ("ok" in hecha) return error(res, 409, hecha.codigo, hecha.mensaje);
        return enviar(res, 200, hecha);
      }
      if (ruta === "/api/luces") {
        const r = validarLuces(cuerpo, estacion.lucesMontadas());
        if (!r.ok) return error(res, 422, "luces_invalidas", "La petición no vale; no se ha cambiado nada", r.detalles);
        return enviar(res, 200, estacion.cambiarLuces(r.cambio));
      }
      if (ruta === "/api/manual") {
        const r = validarManual(cuerpo);
        if (!r.ok) return error(res, 422, "manual_invalido", "La petición no vale; no se ha cambiado nada", r.detalles);
        const hecho = estacion.cambiarManual(r.cambio);
        if ("ok" in hecho) return error(res, 409, hecho.codigo, hecho.mensaje);
        return enviar(res, 200, hecho);
      }
      if (ruta === "/api/hora") {
        const r = validarHora(cuerpo);
        if (!r.ok) return error(res, 422, "hora_invalida", "La hora no vale; la placa sigue con la que tenía", r.detalles);
        estacion.reloj.poner(r.hora, estacion.uptime_s);
        return enviar(res, 200, estacion.hora());
      }
      if (ruta === "/api/funciones") {
        const r = combinarFunciones(estacion.funciones, cuerpo, estacion.consignas.tiempos_maximos.ventilador_s, estacion.consignas);
        if (!r.ok) return error(res, 422, "funcion_invalida", "Hay parámetros que no valen; no se ha cambiado nada", r.detalles);
        // La pausa de noche, y la de cada tramo de más, no baja hasta el reposo de la niebla de la caja.
        const ciclo = estacion.conRafagasCaja ? r.funciones.ciclo : undefined;
        const reposo_s = estacion.rafagaCaja.atomizadores_reposo_s;
        const pausas = ciclo
          ? [
              pausaAdmiteReposo(ciclo.noche, reposo_s, "ciclo.noche.tiempos_maximos.pausa_s"),
              ...(ciclo.tramos ?? []).map((t, i) => pausaAdmiteReposo(t.consignas, reposo_s, `ciclo.tramos.${i}.consignas.tiempos_maximos.pausa_s`)),
            ].filter((p) => p !== null)
          : [];
        if (pausas.length > 0) return error(res, 422, "funcion_invalida", "Hay parámetros que no valen; no se ha cambiado nada", pausas);
        estacion.funciones = r.funciones;
        return enviar(res, 200, estacion.funciones);
      }
      if (ruta === "/api/rellenado/rearmar") {
        const campos = Object.keys(cuerpo);
        if (campos.length > 0) {
          return error(
            res,
            422,
            "rearme_invalido",
            "El rearme no lleva datos; no se ha cambiado nada",
            campos.map((campo) => ({ campo, motivo: "campo desconocido" })),
          );
        }
        if (!estacion.bombaMontada()) return error(res, 409, "sin_rellenado", "Esta caja no tiene bomba de rellenado montada");
        return enviar(res, 200, estacion.rearmarBomba());
      }
      if (ruta === "/api/riego/desbloquear" || ruta === "/api/co2/desbloquear") {
        const campos = Object.keys(cuerpo);
        if (campos.length > 0) {
          return error(
            res,
            422,
            "desbloqueo_invalido",
            "Quitar el bloqueo no lleva datos; no se ha cambiado nada",
            campos.map((campo) => ({ campo, motivo: "campo desconocido" })),
          );
        }
        return desbloquear();
      }
      if (ruta === "/api/nombre") {
        const r = validarCuerpoNombre(cuerpo);
        if (!r.ok) {
          return error(res, 422, "nombre_invalido", "El nombre no vale; la estación sigue con el que tenía", r.detalles);
        }
        try {
          return enviar(res, 200, estacion.cambiarNombre(r.nombre));
        } catch {
          return error(
            res,
            500,
            "error_interno",
            "No se pudo guardar el nombre; la estación sigue con el que tenía",
            estacion.falloNvs("nombre"),
          );
        }
      }
      if (ruta === "/api/clave") {
        const r = validarClaveNueva(cuerpo);
        if (!r.ok) {
          return error(res, 422, "clave_invalida", "La petición no vale; la contraseña sigue siendo la que era", r.detalles);
        }
        try {
          return enviar(res, 200, estacion.cambiarClave(r.nueva));
        } catch {
          return error(
            res,
            500,
            "error_interno",
            "No se pudo guardar el cambio; la contraseña sigue siendo la que era",
            estacion.falloNvs(r.nueva === null ? "ota_quitada" : "ota_clave"),
          );
        }
      }
      if (ruta === "/api/servicio") {
        const r = validarServicio(cuerpo);
        if (!r.ok) {
          return error(res, 422, "servicio_invalido", "La petición no vale; la caja sigue como estaba", r.detalles);
        }
        try {
          return enviar(res, 200, estacion.cambiarServicio(r.fuera_de_servicio));
        } catch {
          return error(res, 500, "error_interno", "No se pudo guardar el cambio; la caja sigue como estaba", estacion.falloNvs("fuera_serv"));
        }
      }
      if (ruta === "/api/pausa") {
        const r = validarPausa(cuerpo);
        if (!r.ok) {
          return error(res, 422, "pausa_invalida", "La duración no vale; la pausa sigue como estaba", r.detalles);
        }
        if (estacion.conServicio && estacion.fueraDeServicio) {
          return error(
            res,
            409,
            "fuera_de_servicio",
            "La caja está fuera de servicio: ya está todo apagado, sin límite de tiempo",
          );
        }
        return enviar(res, 200, estacion.pausar(r.duracion_s));
      }
      if (ruta === "/api/calibracion/suelo") {
        const antes = estacion.suelo.calibraciones;
        const r = combinarCalibraciones(antes, cuerpo);
        if (!r.ok) return error(res, 422, "calibracion_invalida", "La calibración no vale; no se ha cambiado nada", r.detalles);
        // Borrar la de una sonda que ya no está sí se puede.
        for (const id of IDS_SONDAS_SUELO) {
          const nueva = r.calibraciones[id];
          if (nueva && JSON.stringify(nueva) !== JSON.stringify(antes[id]) && estacion.suelo.pines[id] === null) {
            return error(res, 409, "no_instalado", `Esta caja no lleva la sonda ${id}; no se ha calibrado nada`);
          }
        }
        try {
          estacion.calibrarSuelo(r.calibraciones);
        } catch {
          return error(res, 500, "error_interno", "No se pudo guardar la calibración; sigue la anterior", estacion.falloNvs("suelo_cal"));
        }
        return enviar(res, 200, estacion.suelo.calibraciones);
      }
      if (ruta === "/api/calibracion/agua") {
        const r = leerCalibracionAgua(cuerpo as Record<string, unknown>);
        if (!r.ok) return error(res, 422, "calibracion_invalida", "La calibración no vale; no se ha calibrado nada", r.detalles);
        const pega = estacion.agua.calibrar(r.peticion);
        if (pega) return error(res, 409, pega.codigo, pega.mensaje);
        return enviar(res, 202, estacion.agua.calibraciones());
      }
      if (ruta === "/api/calibracion/co2") {
        const detalles: { campo: string; motivo: string }[] = [];
        const { referencia_ppm, ...resto } = cuerpo as Record<string, unknown>;
        for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });
        if (!("referencia_ppm" in cuerpo)) {
          detalles.push({ campo: "referencia_ppm", motivo: "falta" });
        } else if (typeof referencia_ppm !== "number" || !Number.isInteger(referencia_ppm)) {
          detalles.push({ campo: "referencia_ppm", motivo: "debe ser un número entero" });
        } else if (referencia_ppm < REFERENCIA_CO2_MINIMA_PPM || referencia_ppm > REFERENCIA_CO2_MAXIMA_PPM) {
          detalles.push({
            campo: "referencia_ppm",
            motivo: `debe estar entre ${REFERENCIA_CO2_MINIMA_PPM} y ${REFERENCIA_CO2_MAXIMA_PPM}`,
          });
        }
        if (detalles.length > 0) {
          return error(res, 422, "calibracion_invalida", "La referencia no vale; no se ha calibrado nada", detalles);
        }
        if (!estacion.conScd40) {
          return error(res, 409, "no_instalado", "Esta caja no lleva SCD40; no se ha calibrado nada");
        }
        if (!estacion.scd40Preparado()) {
          return error(
            res,
            409,
            "no_preparado",
            "El SCD40 tiene que llevar al menos 3 minutos midiendo sin fallos; no se ha calibrado nada",
          );
        }
        const hecha = estacion.calibrarCo2(referencia_ppm as number);
        if (!hecha) {
          return error(res, 500, "calibracion_rechazada", "El SCD40 ha rechazado la recalibración; sigue con la que tenía");
        }
        return enviar(res, 200, hecha);
      }
      if (ruta === "/api/composicion" && estacion.conSalidasExtra) {
        const actual = estacion.modeloGuardado();
        const r = combinarModelo(actual, cuerpo, {
          pines: true,
          extras: true,
          funciones: estacion.funcionesSoportadas(),
          // Como el firmware: una bomba de rellenado nueva exige el flotador.
          depositoSensor: estacion.ajustes.deposito_sensor === true,
          ausentes: estacion.conPiezasAusentes,
          regulables: estacion.conLuzRegulable,
          suelo: estacion.conSuelo,
          riego: estacion.conRiego,
          modelos: estacion.conModelosSensor,
          clima2: estacion.conClima2,
        });
        if (!r.ok) {
          return error(res, 422, "composicion_invalida", "Hay datos de la composición que no valen; no se ha cambiado nada", r.detalles);
        }
        // Repetir lo que ya hay no pide la contraseña ni reinicia (salvo con la guardada inválida).
        if (mismoModelo(actual, r.modelo) && !estacion.composicionInvalida) return enviar(res, 200, estacion.composicion());
        if (estacion.claveOta === null) {
          return error(
            res,
            403,
            "composicion_protegida",
            "Esta estación no tiene contraseña de actualización: ponle una en el portal para poder cambiar su composición. No se ha cambiado nada",
          );
        }
        const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
        if (!m || !mismaClave(m[1], estacion.claveOta)) {
          return error(
            res,
            401,
            "no_autorizado",
            "Cambiar la composición pide la contraseña de actualización: falta o no es correcta; no se ha cambiado nada",
            [],
            { "WWW-Authenticate": "Bearer" },
          );
        }
        try {
          estacion.aplicarModelo(r.modelo);
        } catch (e) {
          return error(
            res,
            500,
            "error_interno",
            `No se pudo guardar la composición: ${(e as Error).message}; sigue la anterior`,
            estacion.falloNvs("compos"),
          );
        }
        enviar(res, 200, { ...estacion.composicion(), reinicio: true });
        estacion.reiniciarPorPolaridad();
        return;
      }
      if (ruta === "/api/composicion") {
        const actual = { conmutadores: estacion.conmutadores, activasBajo: estacion.ajustes.salidas_activas_bajo ?? [] };
        const r = combinarComposicion(actual, cuerpo);
        if (!r.ok) {
          return error(
            res,
            422,
            "composicion_invalida",
            "Hay datos de la composición que no valen; no se ha cambiado nada",
            r.detalles,
          );
        }
        // Repetir lo que ya hay no pide la contraseña ni reinicia.
        if (mismaComposicion(actual, r)) return enviar(res, 200, estacion.composicion());
        if (estacion.claveOta === null) {
          return error(
            res,
            403,
            "composicion_protegida",
            "Esta estación no tiene contraseña de actualización: ponle una en el portal para poder cambiar qué conmuta cada salida. No se ha cambiado nada",
          );
        }
        const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
        if (!m || !mismaClave(m[1], estacion.claveOta)) {
          return error(
            res,
            401,
            "no_autorizado",
            "Cambiar la composición pide la contraseña de actualización: falta o no es correcta; no se ha cambiado nada",
            [],
            { "WWW-Authenticate": "Bearer" },
          );
        }
        try {
          estacion.aplicarComposicion(r.conmutadores, r.activasBajo);
        } catch (e) {
          return error(
            res,
            500,
            "error_interno",
            `No se pudo guardar la composición: ${(e as Error).message}; sigue la anterior`,
            estacion.falloNvs("compos"),
          );
        }
        // Lo guardado, con lo que usan los pines hasta el reinicio, que viene enseguida.
        enviar(res, 200, { ...estacion.composicion(), reinicio: true });
        estacion.reiniciarPorPolaridad();
        return;
      }
      if (ruta === "/api/ajustes") {
        // Con `rafagas_caja`, la ráfaga y el reposo se validan aparte (con la regla de las pausas
        // de día y de noche) y el resto, como siempre.
        const { resto, rafaga } = estacion.conRafagasCaja ? apartarRafagaCaja(cuerpo) : { resto: cuerpo, rafaga: {} };
        const r = combinarYValidarAjustes(estacion.ajustes, resto);
        const rr = combinarRafagaCaja(
          estacion.rafagaCaja,
          rafaga,
          estacion.consignas,
          estacion.funciones.ciclo?.noche ?? null,
          estacion.pausaDeLosTramos(),
        );
        if (!r.ok || !rr.ok) {
          const detalles = [...(r.ok ? [] : r.detalles), ...(rr.ok ? [] : rr.detalles)];
          return error(res, 422, "ajuste_invalido", "Hay ajustes que no valen; no se ha cambiado nada", detalles);
        }
        // El pin de un calentador no instalado queda libre y puede haberlo tomado otra salida:
        // volver a instalarlo con ese pin ocupado mandaría dos cosas por el mismo GPIO.
        const choque = r.ajustes.calentador_instalado ? estacion.choqueAlInstalarCalentador() : null;
        if (choque) return error(res, 422, "ajuste_invalido", "Hay ajustes que no valen; no se ha cambiado nada", [choque]);
        // Un calentador que no estaba al arrancar no tiene el pin configurado: se instala reiniciando.
        const instalaCalentador = r.ajustes.calentador_instalado && !estacion.calentadorConfigurado();
        // Cambiar la polaridad pide siempre la contraseña de actualización, como el firmware.
        const cambiaPolaridad = !mismasSalidas(
          r.ajustes.salidas_activas_bajo ?? [],
          estacion.ajustes.salidas_activas_bajo ?? [],
        );
        if (cambiaPolaridad) {
          if (estacion.claveOta === null) {
            return error(
              res,
              403,
              "polaridad_protegida",
              "Esta estación no tiene contraseña de actualización: ponle una en el portal para poder cambiar la polaridad de sus salidas (o cámbiala en el propio portal). No se ha cambiado nada",
            );
          }
          const m = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "");
          if (!m || !mismaClave(m[1], estacion.claveOta)) {
            return error(
              res,
              401,
              "no_autorizado",
              "Cambiar la polaridad de las salidas pide la contraseña de actualización: falta o no es correcta; no se ha cambiado nada",
              [],
              { "WWW-Authenticate": "Bearer" },
            );
          }
        }
        try {
          estacion.aplicarAjustes(r.ajustes, rr.rafaga);
        } catch (e) {
          return error(res, 500, "error_interno", `No se pudieron guardar los ajustes: ${(e as Error).message}`, estacion.falloNvs("ajustes"));
        }
        enviar(res, 200, estacion.ajustesJson());
        // Y la aplica reiniciándose, como el firmware: los pines no cambian en marcha.
        if (cambiaPolaridad || instalaCalentador) estacion.reiniciarPorPolaridad();
        return;
      }
      const r = combinarYValidar(estacion.consignas, cuerpo);
      if (!r.ok) {
        return error(res, 422, "consigna_invalida", "Hay consignas que no valen; no se ha cambiado nada", r.detalles);
      }
      // La pausa de seguridad no baja hasta el reposo de la niebla de la caja.
      const pausa = estacion.conRafagasCaja
        ? pausaAdmiteReposo(r.consignas, estacion.rafagaCaja.atomizadores_reposo_s, "tiempos_maximos.pausa_s")
        : null;
      if (pausa) {
        return error(res, 422, "consigna_invalida", "Hay consignas que no valen; no se ha cambiado nada", [pausa]);
      }
      try {
        estacion.aplicarConsignas(r.consignas);
      } catch (e) {
        return error(
          res,
          500,
          "error_interno",
          `No se pudieron guardar las consignas: ${(e as Error).message}`,
          estacion.falloNvs("consignas"),
        );
      }
      enviar(res, 200, estacion.consignas);
    });
  };
}

/** Lo más rápido que corre el reloj: una hora simulada por segundo real. */
export const VELOCIDAD_MAXIMA = 3600;

export interface SimuladorEnMarcha {
  estacion: EstacionSimulada;
  servidor: http.Server;
  puerto: number;
  parar: () => Promise<void>;
}

/** Con `velocidad` alta el reloj no se mueve más de una vez cada tantos milisegundos reales. */
const TIC_MINIMO_MS = 50;

/**
 * Arranca una estación simulada en `puerto` (0 = uno libre). El reloj avanza cada segundo,
 * o `velocidad` segundos simulados por cada segundo real.
 */
export async function arrancarSimulador(
  opciones: OpcionesSimulador & { puerto?: number; host?: string; reloj?: boolean; velocidad?: number; calentamiento_s?: number },
): Promise<SimuladorEnMarcha> {
  const velocidad = opciones.velocidad ?? 1;
  if (!Number.isInteger(velocidad) || velocidad < 1 || velocidad > VELOCIDAD_MAXIMA) {
    throw new Error(`velocidad: un entero entre 1 y ${VELOCIDAD_MAXIMA}`);
  }
  const estacion = new EstacionSimulada(opciones);
  // Arranca con un rato de historia para que haya lecturas y actuadores en marcha.
  const calentamiento_s = opciones.calentamiento_s ?? 120;
  for (let i = 0; i < calentamiento_s; i++) estacion.paso(1);
  const servidor = http.createServer(manejador(estacion));
  // El firmware no contesta «100 Continue»: el cliente espera un momento y manda el
  // cuerpo, o recibe antes el rechazo. Sin este oyente Node lo contestaría solo.
  servidor.on("checkContinue", manejador(estacion));
  await new Promise<void>((ok, ko) => {
    servidor.once("error", ko);
    servidor.listen(opciones.puerto ?? 0, opciones.host ?? "0.0.0.0", () => ok());
  });
  // Siempre pasos de un segundo simulado, como el lazo del firmware: con más velocidad
  // se dan más pasos, no pasos más largos.
  const tic_ms = Math.max(TIC_MINIMO_MS, 1000 / velocidad);
  let debidos = 0;
  const reloj =
    opciones.reloj === false
      ? null
      : setInterval(() => {
          debidos += (velocidad * tic_ms) / 1000;
          for (; debidos >= 1; debidos--) estacion.paso(1);
        }, tic_ms);
  return {
    estacion,
    servidor,
    puerto: (servidor.address() as AddressInfo).port,
    parar: () =>
      new Promise((ok) => {
        if (reloj) clearInterval(reloj);
        estacion.cancelarTemporizadores();
        servidor.close(() => ok());
        servidor.closeAllConnections();
      }),
  };
}
