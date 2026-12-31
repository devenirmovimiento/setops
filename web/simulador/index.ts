// npm run simulador -- [--estaciones 2] [--nombre caja1] [--puerto 8081]
//                      [--sin-calentador] [--fallo sht45|scd40] [--bus CODIGO] [--sin-agua] [--sin-rafagas] [--sin-nombre] [--sin-placa] [--sin-correccion]
//                      [--sin-composicion] [--sin-salidas-extra] [--sin-hora] [--sin-manual] [--sin-autoajuste] [--sin-diagnostico-red] [--sin-ciclo] [--sin-tramos] [--sin-correccion-sustrato] [--sin-rafagas-caja] [--sin-cambiar-clave] [--sin-piezas-ausentes] [--sin-lazos-apagables] [--sin-maximos-clima] [--sin-luz-regulable] [--sin-bh1750] [--sin-suelo] [--sin-riego] [--sin-modelos-sensor] [--sin-secado] [--sin-frio] [--sin-co2] [--sin-ph-ec] [--sin-luz-apagada] [--sin-luz-por-canal] [--sin-recuperacion-red] [--sensor-clima MODELO] [--clima-2 MODELO[:SITIO]] [--sin-clima-2] [--sin-aire-exterior] [--sin-desacuerdo-clima] [--sin-recirculacion-continua] [--sensor-co2 MODELO] [--bandeja PIN] [--sin-atomizadores] [--sin-ventilador] [--sin-scd40] [--salida-extra ID:FUNCION:PIN]
//                      [--flotador-roto]
//                      [--sensor-deposito] [--sin-deposito] [--sonda-sustrato] [--sensor-luz] [--sonda-suelo PIN] [--suelo-sin-calibrar] [--sondas-agua] [--agua-sin-calibrar] [--sin-ventilador-pwm]
//                      [--reles] [--sin-polaridad]
//                      [--sin-mdns]
//                      [--datos DIR] [--fabrica] [--sin-persistencia] [--clave-ota CLAVE] [--firmware-no-arranca MOTIVO]
//                      [--token] [--ambiente constante|ciclo] [--exterior HR,T] [--fisica juguete|realista]
//                      [--carga setas|plantas] [--dias-plantas N] [--cupula] [--micelio bajo|medio|alto] [--deposito-ml ML] [--escenario NOMBRE]
//                      [--velocidad N] [--semilla N]
//
// Levanta una o varias estaciones simuladas con la API de docs/api.md y las anuncia
// por mDNS (`_setops._tcp`) para que la web las descubra sola.

import { compartenDireccion, esModeloClima, esModeloClima2, esSitioClima } from "../src/lib/api-estacion/modelos-sensor";
import { IDS_SONDAS_SUELO, PINES_ADC1 } from "../src/lib/api-estacion/suelo";
import type { DondeSonda } from "./suelo";
import { rmSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { Bonjour } from "bonjour-service";
import { MOTIVO_ID, PINES_LIBRES, idSalidaValido, tipoPin } from "../src/lib/api-estacion/composicion";
import { CODIGOS_BUS, type CodigoBus, type SensorId } from "../src/lib/api-estacion/tipos";
import { ESCENARIOS, ESCENARIOS_DE_CONJUNTO, NOMBRES_ESCENARIO, esEscenario } from "./escenarios";
import { horaDeLaWeb } from "../src/lib/api-estacion/hora";
import { partesLocales, zonaHoraria } from "../src/lib/zona-horaria";
import { ESCENARIOS_DE_PLANTAS, NOMBRES_ESCENARIO_PLANTAS, cultivoDeEscenario, esEscenarioPlantas, opcionesDePlantas } from "./escenarios-plantas";
import { ESCENARIO_MUCHAS_CAJAS, PUERTO_BASE_MUCHAS_CAJAS, arrancarMuchasCajas } from "./muchas-cajas";
import { VELOCIDAD_MAXIMA, arrancarSimulador, type SimuladorEnMarcha } from "./estacion-simulada";
import {
  NIVELES_MICELIO,
  TIPOS_AMBIENTE,
  TIPOS_CARGA,
  TIPOS_FISICA,
  type NivelMicelio,
  type TipoAmbiente,
  type TipoCarga,
  type TipoFisica,
} from "./fisica";

const AYUDA = `Simulador de estaciones setops

Uso: npm run simulador -- [opciones]

  --estaciones N      Cuántas estaciones levantar (por defecto 1, hasta 50). Se llaman caja1, caja2…
                      y la segunda y siguientes no tienen calentador, como las cajas reales.
  --nombre NOMBRE     Nombre de la primera estación (por defecto caja1).
  --puerto P          Puerto de la primera (por defecto 8081); las demás, los siguientes.
  --sin-calentador    La primera estación tampoco tiene calentador.
  --fallo SENSOR      sht45 o scd40: ese sensor falla desde el arranque (se puede repetir).
  --bus CODIGO        Bus I²C averiado desde el arranque: no contesta ningún sensor y la
                      estación lo diagnostica con ese código (bus_sda_bajo, bus_scl_bajo,
                      bus_bajo, bus_sda_sin_subida, bus_scl_sin_subida o bus_sin_subida).
  --sin-agua          Depósito vacío desde el arranque: los atomizadores no suben la humedad
                      y a los tres ciclos quedan bloqueados 30 min con «sin_efecto».
  --sensor-deposito   El depósito lleva sensor de nivel (flotador): arranca con el ajuste
                      «deposito_sensor» activado (si no hay otro guardado). El flotador lee
                      el agua del depósito simulado (--sin-agua, --deposito-ml, «f agua» y
                      «r agua»): tras 5 s sin agua los atomizadores se apagan con «sin_agua»
                      y vuelven tras 30 s con agua. Sin esta opción el ajuste arranca
                      apagado y se activa desde el panel.
  --sin-deposito      Imita un firmware sin sensor de nivel: sin la capacidad «deposito», sin
                      «deposito_sensor» en los ajustes ni «sensores.deposito» en el estado.
  --sonda-sustrato    Hay una sonda de temperatura en el sustrato (DS18B20): arranca con el
                      ajuste «sonda_sustrato» activado (si no hay otro guardado) y da una
                      temperatura unos 2,5 °C por encima de la del aire, que es el calor del
                      micelio. Solo informa. Sin esta opción el ajuste arranca apagado y se
                      activa desde el panel. «f sustrato» la suelta y «f calor» la sube 12 °C.
  --sensor-luz        Hay un sensor de luz BH1750 en el bus I²C de todas las estaciones: mide lo
                      que dan las luces encendidas según su brillo (unos 12.000 lx cada una al
                      100 %) y solo informa. La luz se pone con --salida-extra. «f luz» suelta el
                      sensor, «f foco» funde los focos y «f claridad» mete luz de fuera.
  --sin-ventilador-pwm  Imita un firmware sin potencia regulable del ventilador: sin la
                      capacidad «ventilador_pwm» ni «ventilador_potencia_pct» en los ajustes.
                      Sin esta opción la potencia se cambia desde el panel y el aire que
                      mueve el ventilador escala con ella.
  --reles             Ventilador y calentador activos a nivel bajo de fábrica, como el
                      firmware del entorno esp32dev-reles (si no hay otra polaridad guardada).
                      Se cambia desde el panel con la contraseña de actualización (--clave-ota).
  --sin-polaridad     Imita un firmware que fija la polaridad al compilar: sin la capacidad
                      «polaridad» ni «salidas_activas_bajo» en los ajustes.
  --sin-prueba-fuera  Imita un firmware anterior al 0.17.0: fuera de servicio no deja probar las salidas
                      (sin la capacidad «prueba_fuera_de_servicio»).
  --sin-rafagas       Imita un firmware anterior a la nebulización por ráfagas: sin la
                      capacidad «rafagas» ni las consignas humedad.rafaga_s y reposo_s.
  --sin-nombre        Imita un firmware anterior al 0.11.0: sin la capacidad «nombre» ni
                      PUT /api/nombre (el panel explica cómo cambiarlo en el portal). Con
                      ella, el nombre se cambia en marcha y se vuelve a anunciar por mDNS,
                      pero no se guarda entre arranques del simulador.
  --sin-placa         Imita un firmware anterior al 0.19.0: sin la capacidad «placa» ni
                      GET /api/placa (la ficha de la placa).
  --sin-correccion    Imita un firmware anterior al 0.20.0: sin la capacidad «correccion_sht45»,
                      sin la corrección del SHT45 en los ajustes ni «sensores.sht45.medido».
  --sin-composicion   Imita un firmware anterior al 0.21.0: sin la capacidad «composicion» ni
                      GET/PUT /api/composicion (qué conmuta cada salida); el panel ofrece la
                      polaridad como antes. Con ella, la composición se deduce en el primer
                      arranque y se declara desde el panel con la contraseña de actualización.
  --sin-salidas-extra Imita la primera versión con composición: sin las capacidades
                      «composicion_pines» ni «salidas_extra» (pines fijos y solo las cuatro
                      salidas de siempre). Sin esta opción, los pines se cambian y las salidas
                      se añaden en la subsección «Composición» de la estación.
  --sin-hora          Imita un firmware anterior a la hora de pared: sin las capacidades
                      «hora», «luz», «recirculacion» ni «rellenado» (sin /api/hora,
                      /api/funciones ni rearme de la bomba). Sin esta opción, la web le pone
                      la hora tras cada sondeo y la luz sigue su horario.
  --sin-manual        Imita un firmware anterior al 0.22.0: sin las capacidades «manual» ni
                      «nvs» (sin /api/manual ni el grupo «nvs» de la ficha de la placa). Sin
                      esta opción, las cuatro salidas de siempre se encienden y apagan a mano
                      desde la página de la estación.
  --sin-autoajuste    Imita un firmware anterior al 0.23.0: sin la capacidad
                      «autoajuste_rafaga» (sin el ajuste «atomizadores_autoajuste» ni el
                      grupo «autoajuste» del estado). Sin esta opción, la estación calcula
                      cada ráfaga y aprende cuánto sube la humedad, como el firmware.
  --sin-diagnostico-red
                      Imita un firmware anterior al 0.26.0: sin la capacidad
                      «diagnostico_red» (la ficha de la placa no trae las caídas de la WiFi,
                      los fallos por tipo ni las recuperaciones del bus).
  --sin-ciclo         Imita un firmware anterior al 0.27.0: sin la capacidad «ciclo» (sin el
                      grupo «ciclo» en /api/funciones ni en el estado). Sin esta opción, el
                      ciclo día y noche de las consignas lo lleva la estación: cambia de tramo
                      con su hora de pared aunque la web esté parada; con ella, la web le
                      escribe las consignas de cada tramo, como antes.
  --sin-correccion-sustrato
                      Imita un firmware anterior al 0.28.0: sin la capacidad
                      «correccion_sustrato» (sin «correccion_sustrato_c» en los ajustes ni
                      «sensores.sustrato.medido» en el estado).
  --sin-rafagas-caja  Imita un firmware anterior al 0.29.0: con la capacidad «rafagas» y la
                      ráfaga y el reposo en las consignas (humedad.rafaga_s y reposo_s, también
                      en «ciclo.noche»). Sin esta opción, la estación anuncia «rafagas_caja» y
                      los lleva en los ajustes (atomizadores_rafaga_s, de fábrica 30, y
                      atomizadores_reposo_s, 90), iguales de día y de noche.
  --sin-cambiar-clave Imita un firmware anterior al 0.30.0: sin la capacidad «cambiar_clave» ni
                      PUT /api/clave. Sin esta opción, la contraseña de --clave-ota se cambia
                      o se quita con esa ruta (en memoria: al volver a arrancar el simulador
                      vale otra vez la de --clave-ota). También lo hace --sin-rafagas-caja.
  --sin-piezas-ausentes
                      Imita un firmware anterior al 0.31.0: sin la capacidad «piezas_ausentes».
                      Los atomizadores, el ventilador y el SCD40 existen siempre: PUT
                      /api/composicion responde 422 a «instalada» en las cuatro salidas de
                      siempre y a «sensores.scd40», y el estado no trae
                      «sensores.scd40.instalado». También lo hace --sin-cambiar-clave.
  --sin-lazos-apagables
                      Imita un firmware anterior al 0.32.0: sin la capacidad «lazos_apagables».
                      Las consignas no traen «regular» (con él, 422) y sus rangos son los de
                      antes: humedad desde el 60 %, temperatura desde 10 °C y renovación cada
                      dos horas como mucho. También lo hace --sin-piezas-ausentes.
  --sin-maximos-clima
                      Imita un firmware anterior al 0.33.0: sin la capacidad «maximos_clima».
                      Las consignas no traen «humedad.maxima_pct» ni «temperatura.maxima_c»
                      (con ellos, 422). También lo hace --sin-lazos-apagables.
  --sin-luz-regulable
                      Imita un firmware anterior al 0.34.0: sin las capacidades «luz_regulable»
                      ni «potencia_propia». La luz va todo o nada, sin brillo, rampa ni corte por
                      temperatura, y los ventiladores añadidos giran a la potencia del de siempre.
                      También lo hace --sin-maximos-clima.
  --sin-bh1750        Imita un firmware anterior al 0.35.0: sin la capacidad «bh1750» (el sensor
                      de luz no sale aunque esté conectado). También lo hace --sin-luz-regulable.
  --sonda-suelo PIN   La primera estación lleva una sonda de humedad del suelo en ese GPIO del
                      ADC1 (32, 33, 34, 35, 36 o 39), si no tiene otra composición guardada. Dos
                      veces, dos sondas. La tierra se seca unos 10 puntos al día, más deprisa con
                      luz y con calor («regar» la moja).
  --suelo-sin-calibrar
                      Las sondas de suelo arrancan sin calibrar, como en una placa nueva.
  --sin-suelo         Imita un firmware anterior al 0.36.0: sin la capacidad «suelo» ni
                      /api/calibracion/suelo. También lo hace --sin-bh1750.
  --sin-riego         Imita un firmware anterior al 0.37.0: sin la capacidad «riego» (ni salidas
                      de riego, ni sus ajustes, ni el flotador de la bandeja). También lo hace
                      --sin-suelo.
  --sin-modelos-sensor
                      Imita un firmware anterior al 0.38.0: sin la capacidad «modelos_sensor» (el
                      sensor de temperatura y humedad es un SHT45 y la placa no dice modelos).
                      También lo hace --sin-riego.
  --sin-secado        Imita un firmware anterior al 0.39.0: sin la capacidad «secado». También lo
                      hace --sin-modelos-sensor. El deshumidificador se añade con --salida-extra
                      deshumidificador:secado:PIN y seca por encima de la humedad máxima.
  --sin-frio          Imita un firmware anterior al 0.40.0: sin la capacidad «frio». También lo hace
                      --sin-secado. El aparato de frío se añade con --salida-extra frio:frio:PIN y
                      enfría por encima de la temperatura máxima.
  --sin-co2           Imita un firmware anterior al 0.41.0: sin la capacidad «co2». También lo hace
                      --sin-frio. La válvula de CO₂ se añade con --salida-extra valvula_co2:co2:PIN
                      y dosifica, con luz, por debajo del CO₂ mínimo.
  --sin-ph-ec         Imita un firmware anterior al 0.42.0: sin la capacidad «ph_ec» (las sondas
                      del agua no salen aunque estén conectadas). También lo hace --sin-co2.
  --sin-luz-apagada   Imita un firmware anterior al 0.43.0: sin la capacidad «luz_apagada» (la luz
                      enciende 1 min al día como poco). También lo hace --sin-ph-ec.
  --sin-luz-por-canal Imita un firmware anterior al 0.44.0: sin la capacidad «luz_por_canal» (todas
                      las luces siguen el mismo horario). También lo hace --sin-luz-apagada.
  --sin-recuperacion-red  Imita un firmware anterior al 0.45.0: sin la capacidad «recuperacion_red».
  --sin-luces-a-mano  Imita un firmware anterior al 0.46.0: sin la capacidad «luces_a_mano» (las luces solo
                      siguen su horario). También lo hace --sin-recuperacion-red.
  --sin-humedad-vpd   Imita un firmware anterior al 0.47.0: sin la capacidad «humedad_vpd» (regula
                      siempre por humedad relativa). También lo hace --sin-luces-a-mano.
  --sondas-agua       La primera estación lleva una sonda de pH y otra de conductividad en el
                      agua de cultivo: el pH sube 0,1 al día y la conductividad, según se evapora
                      el agua, un 5 % al día a 20 °C («agua nueva» la cambia).
  --agua-sin-calibrar Esas sondas arrancan sin calibrar.
  --sensor-clima MODELO
                      El sensor de temperatura y humedad de la primera estación: sht45 (de
                      fábrica), sht31 o bme280, si no tiene otra composición guardada.
  --clima-2 MODELO[:SITIO]
                      La primera estación lleva un segundo sensor de temperatura y humedad:
                      sht31 o bme280, en la caja (de fábrica) o en el exterior
                      («--clima-2 bme280:exterior»), si no tiene otra composición guardada. No
                      vale del mismo modelo que el principal. «f clima2» lo suelta y «f desvio»
                      lo hace leer 8 % menos de humedad y 1,5 °C más que el principal. En el
                      exterior mide el aire de --ambiente y --exterior, y la caja no ventila
                      por un máximo que ese aire no bajaría («exterior_no_ayuda»). En la caja,
                      si lleva diez minutos sin coincidir con el principal, la niebla y el
                      calor solo encienden si los dos lo piden («sensores_en_desacuerdo»).
  --sin-clima-2       Imita un firmware anterior al 0.48.0: sin la capacidad «clima_2» (sin segundo
                      sensor de clima). También lo hace --sin-humedad-vpd.
  --sin-aire-exterior Imita un firmware anterior al 0.49.0: sin la capacidad «aire_exterior». Con el
                      segundo sensor fuera, ventila por sus máximos a ciegas. También lo hace
                      --sin-clima-2.
  --sin-desacuerdo-clima
                      Imita un firmware anterior al 0.50.0: sin la capacidad «desacuerdo_clima». El
                      segundo sensor de la caja solo informa. También lo hace --sin-aire-exterior.
  --sin-recirculacion-continua
                      Imita un firmware anterior al 0.51.0: sin la capacidad
                      «recirculacion_continua» (el ventilador interior solo va por ciclos). También
                      lo hace --sin-desacuerdo-clima.
  --sin-tramos        Imita un firmware anterior al 0.52.0: sin la capacidad «tramos». El ciclo de las
                      consignas solo distingue día y noche (sin «ciclo.tramos» ni «ciclo.extra») y
                      el cuerpo de una petición no pasa de 2 KiB. También lo hace --sin-recirculacion-continua.
  --sensor-co2 MODELO El sensor de CO₂ de la primera estación: scd40 (de fábrica) o scd41.
  --bandeja PIN       La primera estación lleva el flotador de la bandeja del riego en ese GPIO
                      libre, si no tiene otra composición guardada. La bomba de riego se añade con
                      --salida-extra bomba_riego:riego:PIN y riega cuando se configura en el panel.
  --sin-atomizadores  La primera estación arranca sin los dos atomizadores de siempre (si no
                      tiene otra composición guardada): «instalada: false», motivo
                      «no_instalado», sus GPIO 25 y 26 libres, y sin ráfagas ni autoajuste
                      mientras no se le añada otro atomizador. No con --sin-piezas-ausentes.
  --sin-ventilador    Igual, sin el ventilador de siempre: no enciende nunca y su GPIO 27 queda
                      libre. La renovación y el CO₂ siguen con los de extracción añadidos.
  --sin-scd40         Igual, sin sensor de CO₂ («sensores.scd40.instalado: false»): sin fallo
                      «scd40», sin lazo de CO₂ (la renovación periódica sigue) y con 409
                      «no_instalado» al calibrar. Las tres se pueden combinar, y con
                      --sin-calentador: un propagador que solo mide temperatura y humedad.
  --salida-extra ID:FUNCION:PIN
                      La primera estación arranca con esa salida añadida (si no tiene otra
                      composición guardada), p. ej. «atomizador_c:humedad:13», «luz_1:luz:13»
                      o «bomba:rellenado:14» (la bomba, con --sensor-deposito). Se puede repetir.
  --flotador-roto     El flotador del depósito lee «sin agua» siempre (cable cortado): los
                      atomizadores se apagan y la bomba de rellenado llena hasta agotar su
                      tiempo y se bloquea, como en el firmware. Con --sensor-deposito.
  --sesgo-sht45 HR,T  El SHT45 de la primera estación mide de más: tantos puntos de humedad y
                      tantos grados (p. ej. «2.5,-0.4»). Es lo que la corrección compensa.
  --sesgo-sustrato T  La sonda del sustrato de la primera estación mide T grados de más (de
                      menos si es negativo, p. ej. «-4.3»). Es lo que compensa
                      «correccion_sustrato_c». Con --sonda-sustrato.
  --sin-mdns          No anunciar por mDNS (dar de alta a mano con 127.0.0.1:PUERTO).
  --fuera-de-servicio La última estación arranca fuera de servicio (montada pero sin usar:
                      no regula nada), si no tiene otra cosa guardada.
  --datos DIR         Carpeta donde cada estación guarda sus consignas, sus ajustes, su composición y si
                      está fuera de servicio, como la NVS del ESP32 (por defecto
                      datos/simulador): sobreviven a reiniciarlo.
  --fabrica           Borra lo guardado y arranca con los valores de fábrica.
  --sin-persistencia  No lee ni guarda nada: cada arranque, los valores de fábrica.
  --clave-ota CLAVE   Contraseña de la actualización por WiFi (POST /api/ota) de todas
                      las estaciones (por defecto «simulador»). Con --clave-ota "" la
                      actualización queda desactivada, como en una placa sin contraseña.
                      Al aceptar un firmware la estación deja de responder unos segundos
                      y vuelve con la versión de la imagen (o la siguiente de parche).
  --firmware-no-arranca MOTIVO
                      El firmware que se le envía no arranca: la estación se reinicia por
                      ese motivo (panico, perro_guardian o caida_tension) y vuelve sola con
                      el que tenía, como una placa de verdad.
  --token             Las escrituras (PUT /api/consignas, PUT /api/ajustes, PUT
                      /api/servicio, POST /api/calibracion/co2 y POST y DELETE
                      /api/pausa) piden como token
                      la contraseña de --clave-ota,
                      igual que una placa con esa casilla marcada en su portal. Las
                      estaciones anuncian auth "token" y la web pide el token en su panel.
  --ambiente TIPO     El aire de fuera: constante (por defecto, 17 °C y 55 %) o ciclo, que
                      va de 15 °C y 65 % a las 3:00 a 22 °C y 45 % a las 15:00 del reloj de
                      la simulación, que empieza a medianoche.
  --exterior HR,T     Humedad y temperatura del aire de fuera en lugar de las de --ambiente
                      (p. ej. «98,30»; «98,» o «,30» para cambiar solo una). Con un aire tan
                      húmedo o cálido como el máximo de las consignas, ventilar no lo baja y a
                      los tres ciclos la caja deja de insistir 30 min con «sin_efecto».
  --fisica TIPO       juguete (por defecto, la de siempre) o realista: el aire guarda
                      humedad absoluta, así que calentar baja la humedad relativa y ventilar
                      acerca temperatura, humedad y CO₂ a los de fuera; y el depósito se
                      gasta (2000 ml si no se dice otro volumen).
  --carga TIPO        Lo que crece en la caja: setas (por defecto) o plantas, que transpiran (más
                      con luz y calor), gastan CO₂ con las luces de la caja encendidas y lo
                      producen a oscuras. La luz se pone con --salida-extra.
  --dias-plantas N    Días que llevan las plantas al arrancar (por defecto 25, la mitad de su
                      tamaño; en un escenario de plantas, los suyos). Crecen con el reloj.
  --cupula            La caja va tapada: pierde diez veces menos aire por las juntas.
  --micelio NIVEL     Cuánto CO₂ produce el micelio: bajo, medio (por defecto) o alto.
  --deposito-ml ML    Agua del depósito. Cada atomizador encendido gasta unos 250 ml por
                      hora; vacío, es como --sin-agua. Sin esta opción no se acaba, salvo
                      con --fisica realista y con el escenario deposito-que-se-vacia.
  --escenario NOMBRE  Guion de fallos, siempre igual en cada ejecución:
${NOMBRES_ESCENARIO.map((n) => `                        ${n}\n                          ${ESCENARIOS[n]}.`).join("\n")}
                      Cajas de plantas ya montadas, con la física realista, el ambiente en ciclo, su
                      luz y las consignas de su fase. No guardan nada en --datos y arrancan a la
                      hora local, para que la luz siga su horario aunque no haya web:
${NOMBRES_ESCENARIO_PLANTAS.map((n) => `                        ${n}\n                          ${ESCENARIOS_DE_PLANTAS[n]}.`).join("\n")}
                      Y uno de conjunto, que decide qué estaciones hay (sin --estaciones ni
                      las opciones por estación, y sin guardar nada en --datos):
                        muchas-cajas
                          ${ESCENARIOS_DE_CONJUNTO["muchas-cajas"]}.
                          La base que las trae dadas de alta: npm run sembrar -- --escenario
                          muchas-cajas. Todo junto, con la web: npm run muchas-cajas.
  --velocidad N       Segundos simulados por cada segundo real (por defecto 1, hasta
                      ${VELOCIDAD_MAXIMA}): con 30, una salvaguarda de 30 minutos se ve en uno. El
                      uptime_s de la estación corre igual de deprisa; la web sigue fechando
                      sus lecturas con la hora real.
  --semilla N         Semilla del ruido de las medidas: con la misma, la misma serie. La
                      estación número k usa N + k - 1.
  -h, --ayuda         Esta ayuda.

Mientras corre, escribe en la terminal:
  f sht45 / f scd40   hace fallar ese sensor en todas las estaciones
  r sht45 / r scd40   lo recupera
  f agua / r agua     vacía o rellena el depósito de los atomizadores
  f bus / r bus       suelta el cable SCL (bus_scl_sin_subida, sin ningún sensor) o lo conecta
  f puerta / r puerta abre o cierra la puerta de la caja: el clima se va al de fuera
  f sustrato / r sustrato  suelta o conecta la sonda del sustrato (con --sonda-sustrato)
  f calor / r calor   el sustrato se calienta 12 °C por encima del aire, o vuelve a 2,5 °C
  f luz / r luz       suelta o conecta el sensor de luz (con --sensor-luz)
  f clima2 / r clima2 suelta o conecta el segundo sensor de clima (con --clima-2)
  f desvio / r desvio el segundo sensor de clima lee 8 % menos y 1,5 °C más, o vuelve a coincidir
  f foco / r foco     funde los focos (su salida sigue encendida) o los cambia
  f suelo / r suelo   suelta o conecta las sondas de humedad del suelo (con --sonda-suelo)
  f ph / r ph         suelta o conecta la sonda de pH (con --sondas-agua)
  f ec / r ec         suelta o conecta la de conductividad
  agua nueva          cambia el agua de cultivo por otra recién preparada
  f riego / r riego   deja la bomba de riego sin agua, o se la devuelve
  f secado / r secado llena el depósito del deshumidificador (deja de secar), o lo vacía
  f frio / r frio     avería el aparato de frío (encendido, no enfría), o lo arregla
  f botella / r botella  vacía la botella de CO₂ (la válvula abre y no sube), o la llena
  f fuga / r fuga     la válvula de CO₂ no cierra: sigue entrando gas, o vuelve a cerrar
  f bandeja / r bandeja  hay agua en la bandeja, o se vacía
  regar               moja la tierra (90 %)
  suelo aire / suelo agua / suelo tierra  dónde están las sondas, para calibrarlas
  f claridad / r claridad  entra luz de fuera en la caja (400 lx) o deja de entrar
`;

/** Con más, cada una con su servidor y su reloj, una máquina normal ya no las mueve a tiempo. */
const ESTACIONES_MAXIMAS = 50;

const { values } = parseArgs({
  options: {
    estaciones: { type: "string", default: "1" },
    nombre: { type: "string", default: "caja1" },
    puerto: { type: "string", default: "8081" },
    "sin-calentador": { type: "boolean", default: false },
    fallo: { type: "string", multiple: true, default: [] },
    bus: { type: "string" },
    "sin-agua": { type: "boolean", default: false },
    "sensor-deposito": { type: "boolean", default: false },
    "sin-deposito": { type: "boolean", default: false },
    "sonda-sustrato": { type: "boolean", default: false },
    "sensor-luz": { type: "boolean", default: false },
    "sin-ventilador-pwm": { type: "boolean", default: false },
    reles: { type: "boolean", default: false },
    "sin-polaridad": { type: "boolean", default: false },
    "sin-prueba-fuera": { type: "boolean", default: false },
    "sin-rafagas": { type: "boolean", default: false },
    "sin-nombre": { type: "boolean", default: false },
    "sin-placa": { type: "boolean", default: false },
    "sin-correccion": { type: "boolean", default: false },
    "sin-composicion": { type: "boolean", default: false },
    "sin-salidas-extra": { type: "boolean", default: false },
    "sin-hora": { type: "boolean", default: false },
    "sin-manual": { type: "boolean", default: false },
    "sin-autoajuste": { type: "boolean", default: false },
    "sin-diagnostico-red": { type: "boolean", default: false },
    "sin-ciclo": { type: "boolean", default: false },
    "sin-correccion-sustrato": { type: "boolean", default: false },
    "sin-rafagas-caja": { type: "boolean", default: false },
    "sin-cambiar-clave": { type: "boolean", default: false },
    "sin-piezas-ausentes": { type: "boolean", default: false },
    "sin-lazos-apagables": { type: "boolean", default: false },
    "sin-maximos-clima": { type: "boolean", default: false },
    "sin-luz-regulable": { type: "boolean", default: false },
    "sin-bh1750": { type: "boolean", default: false },
    "sonda-suelo": { type: "string", multiple: true, default: [] },
    "suelo-sin-calibrar": { type: "boolean", default: false },
    "sin-suelo": { type: "boolean", default: false },
    "sin-riego": { type: "boolean", default: false },
    "sin-secado": { type: "boolean", default: false },
    "sin-frio": { type: "boolean", default: false },
    "sin-co2": { type: "boolean", default: false },
    "sin-ph-ec": { type: "boolean", default: false },
    "sin-luz-apagada": { type: "boolean", default: false },
    "sin-luz-por-canal": { type: "boolean", default: false },
    "sin-recuperacion-red": { type: "boolean", default: false },
    "sin-luces-a-mano": { type: "boolean", default: false },
    "sin-humedad-vpd": { type: "boolean", default: false },
    "sondas-agua": { type: "boolean", default: false },
    "agua-sin-calibrar": { type: "boolean", default: false },
    "sin-modelos-sensor": { type: "boolean", default: false },
    "sensor-clima": { type: "string" },
    "clima-2": { type: "string" },
    "sin-clima-2": { type: "boolean", default: false },
    "sin-aire-exterior": { type: "boolean", default: false },
    "sin-desacuerdo-clima": { type: "boolean", default: false },
    "sin-recirculacion-continua": { type: "boolean", default: false },
    "sin-tramos": { type: "boolean", default: false },
    "sensor-co2": { type: "string" },
    bandeja: { type: "string" },
    "sin-atomizadores": { type: "boolean", default: false },
    "sin-ventilador": { type: "boolean", default: false },
    "sin-scd40": { type: "boolean", default: false },
    "sesgo-sustrato": { type: "string" },
    "flotador-roto": { type: "boolean", default: false },
    "salida-extra": { type: "string", multiple: true, default: [] },
    "sesgo-sht45": { type: "string" },
    "fuera-de-servicio": { type: "boolean", default: false },
    "sin-mdns": { type: "boolean", default: false },
    datos: { type: "string", default: path.join("datos", "simulador") },
    fabrica: { type: "boolean", default: false },
    "sin-persistencia": { type: "boolean", default: false },
    "clave-ota": { type: "string", default: "simulador" },
    "firmware-no-arranca": { type: "string" },
    token: { type: "boolean", default: false },
    ambiente: { type: "string" },
    exterior: { type: "string" },
    fisica: { type: "string" },
    carga: { type: "string" },
    "dias-plantas": { type: "string" },
    cupula: { type: "boolean", default: false },
    micelio: { type: "string", default: "medio" },
    "deposito-ml": { type: "string" },
    escenario: { type: "string" },
    velocidad: { type: "string", default: "1" },
    semilla: { type: "string" },
    ayuda: { type: "boolean", short: "h", default: false },
  },
});

if (values.ayuda) {
  console.log(AYUDA);
  process.exit(0);
}

const cuantas = Number(values.estaciones);
const puertoBase = Number(values.puerto);
const fallos = values.fallo as string[];
if (!Number.isInteger(cuantas) || cuantas < 1 || cuantas > ESTACIONES_MAXIMAS) {
  throw new Error(`--estaciones debe estar entre 1 y ${ESTACIONES_MAXIMAS}`);
}
if (!Number.isInteger(puertoBase) || puertoBase < 1 || puertoBase > 65535) throw new Error("--puerto no válido");
const claveOta = values["clave-ota"] === "" ? null : values["clave-ota"];
if (claveOta !== null && !/^[\x21-\x7e]{8,64}$/.test(claveOta)) {
  throw new Error("--clave-ota: de 8 a 64 caracteres ASCII sin espacios");
}
const MOTIVOS_DE_FALLO = ["panico", "perro_guardian", "caida_tension"] as const;
const firmwareNoArranca = MOTIVOS_DE_FALLO.find((m) => m === values["firmware-no-arranca"]);
if (values["firmware-no-arranca"] !== undefined && !firmwareNoArranca) {
  throw new Error(`--firmware-no-arranca: ${MOTIVOS_DE_FALLO.join(", ")}`);
}
if (values.token && claveOta === null) {
  throw new Error("--token necesita una contraseña: el token es la de --clave-ota");
}
for (const f of fallos) if (f !== "sht45" && f !== "scd40") throw new Error(`--fallo: sensor desconocido ${f}`);
const incluye = <T extends string>(lista: readonly T[], valor: string): valor is T => lista.includes(valor as T);
const bus = values.bus;
if (bus !== undefined && !incluye<CodigoBus>(CODIGOS_BUS, bus)) throw new Error(`--bus: ${CODIGOS_BUS.join(", ")}`);
const { micelio } = values;
// El escenario de conjunto decide qué estaciones hay; los demás le pasan algo a cada una.
const conjunto = values.escenario === ESCENARIO_MUCHAS_CAJAS;
const plantas = values.escenario !== undefined && esEscenarioPlantas(values.escenario) ? values.escenario : null;
const escenario = conjunto || plantas ? undefined : values.escenario;
const diasPlantas = values["dias-plantas"] === undefined ? undefined : Number(values["dias-plantas"]);
if (diasPlantas !== undefined && (values["dias-plantas"]!.trim() === "" || !(diasPlantas >= 0 && diasPlantas <= 730))) {
  throw new Error("--dias-plantas: un número de días entre 0 y 730");
}
// Lo que se diga en la línea de órdenes manda sobre lo del escenario de plantas; los días, también en qué fase están.
const montada = plantas
  ? opcionesDePlantas(plantas, { ...cultivoDeEscenario(plantas), ...(diasPlantas === undefined ? {} : { dias: diasPlantas }) })
  : null;
const ambiente = values.ambiente ?? montada?.ambiente ?? "constante";
const fisica = values.fisica ?? montada?.fisica ?? "juguete";
const carga = values.carga ?? montada?.carga ?? "setas";
if (!incluye<TipoCarga>(TIPOS_CARGA, carga)) throw new Error(`--carga: ${TIPOS_CARGA.join(" o ")}`);
if (diasPlantas !== undefined && carga !== "plantas") throw new Error("--dias-plantas necesita --carga plantas o un escenario de plantas");
if (!incluye<TipoAmbiente>(TIPOS_AMBIENTE, ambiente)) throw new Error(`--ambiente: ${TIPOS_AMBIENTE.join(" o ")}`);
if (!incluye<TipoFisica>(TIPOS_FISICA, fisica)) throw new Error(`--fisica: ${TIPOS_FISICA.join(" o ")}`);
if (!incluye<NivelMicelio>(NIVELES_MICELIO, micelio)) throw new Error(`--micelio: ${NIVELES_MICELIO.join(", ")}`);
if (escenario !== undefined && !esEscenario(escenario)) {
  throw new Error(`--escenario: no existe «${escenario}». Hay: ${[...NOMBRES_ESCENARIO, ...NOMBRES_ESCENARIO_PLANTAS, ESCENARIO_MUCHAS_CAJAS].join(", ")}`);
}
const depositoMl = values["deposito-ml"] === undefined ? undefined : Number(values["deposito-ml"]);
if (depositoMl !== undefined && !(Number.isFinite(depositoMl) && depositoMl > 0 && depositoMl <= 100_000)) {
  throw new Error("--deposito-ml: mililitros, más de 0 y hasta 100000");
}
const velocidad = Number(values.velocidad);
if (!Number.isInteger(velocidad) || velocidad < 1 || velocidad > VELOCIDAD_MAXIMA) {
  throw new Error(`--velocidad: un entero entre 1 y ${VELOCIDAD_MAXIMA}`);
}
const semilla = values.semilla === undefined ? undefined : Number(values.semilla);
if (semilla !== undefined && !(Number.isInteger(semilla) && semilla >= 0 && semilla <= 0xffff_ffff)) {
  throw new Error("--semilla: un entero entre 0 y 4294967295");
}
let sesgoSht45: { humedad_pct: number; temperatura_c: number } | undefined;
if (values["sesgo-sht45"] !== undefined) {
  const partes = values["sesgo-sht45"].split(",").map((p) => Number(p.trim()));
  if (partes.length !== 2 || partes.some((n) => !Number.isFinite(n))) {
    throw new Error("--sesgo-sht45: dos números separados por una coma, humedad y temperatura (p. ej. 2.5,-0.4)");
  }
  sesgoSht45 = { humedad_pct: partes[0], temperatura_c: partes[1] };
}
let exterior: { humedad_pct?: number; temperatura_c?: number } | undefined;
if (values.exterior !== undefined) {
  const [hr, t, ...sobran] = values.exterior.split(",").map((p) => (p.trim() === "" ? undefined : Number(p)));
  const mal = (n: number | undefined, min: number, max: number) => n !== undefined && !(n >= min && n <= max);
  if (sobran.length > 0 || (hr === undefined && t === undefined) || mal(hr, 0, 100) || mal(t, -20, 50)) {
    throw new Error("--exterior: humedad (0 a 100) y temperatura (-20 a 50) separadas por una coma (p. ej. 98,30 o 98,)");
  }
  exterior = { ...(hr === undefined ? {} : { humedad_pct: hr }), ...(t === undefined ? {} : { temperatura_c: t }) };
}
let sesgoSustrato_c: number | undefined;
if (values["sesgo-sustrato"] !== undefined) {
  sesgoSustrato_c = Number(values["sesgo-sustrato"].trim());
  if (values["sesgo-sustrato"].trim() === "" || !Number.isFinite(sesgoSustrato_c)) {
    throw new Error("--sesgo-sustrato: un número de grados (p. ej. -4.3)");
  }
}

const pinesSuelo = (values["sonda-suelo"] as string[]).map(Number);
if (
  pinesSuelo.length > IDS_SONDAS_SUELO.length ||
  new Set(pinesSuelo).size !== pinesSuelo.length ||
  pinesSuelo.some((p) => !(PINES_ADC1 as readonly number[]).includes(p))
) {
  throw new Error(`--sonda-suelo: hasta dos, cada una en un GPIO distinto de ${PINES_ADC1.join(", ")}`);
}
const sondasSuelo = Object.fromEntries(pinesSuelo.map((pin, i) => [IDS_SONDAS_SUELO[i], pin]));

const sensorClima = values["sensor-clima"];
if (sensorClima !== undefined && !esModeloClima(sensorClima)) {
  console.error("--sensor-clima tiene que ser sht45, sht31 o bme280");
  process.exit(1);
}
const [modeloClima2, sitioClima2 = "caja", ...sobraClima2] = (values["clima-2"] ?? "").split(":");
if (values["clima-2"] !== undefined) {
  if (!esModeloClima2(modeloClima2) || !esSitioClima(sitioClima2) || sobraClima2.length > 0) {
    console.error("--clima-2 tiene que ser sht31 o bme280, y su sitio, caja o exterior: --clima-2 bme280:exterior");
    process.exit(1);
  }
  if (compartenDireccion(sensorClima ?? "sht45", modeloClima2)) {
    console.error(`--clima-2 ${modeloClima2} compartiría dirección I2C con el sensor principal: elige el otro modelo`);
    process.exit(1);
  }
}
const clima2 =
  esModeloClima2(modeloClima2) && esSitioClima(sitioClima2) ? { modelo: modeloClima2, sitio: sitioClima2 } : undefined;
const sensorCo2 = values["sensor-co2"];
if (sensorCo2 !== undefined && sensorCo2 !== "scd40" && sensorCo2 !== "scd41") {
  console.error("--sensor-co2 tiene que ser scd40 o scd41");
  process.exit(1);
}
const pinBandeja = values.bandeja === undefined ? undefined : Number(values.bandeja);
if (pinBandeja !== undefined && tipoPin(pinBandeja) !== "libre") {
  throw new Error(`--bandeja: uno de los GPIO libres (${PINES_LIBRES.join(", ")})`);
}

/** `1d 02:03:04` del reloj de la simulación. */
function horaSimulada(reloj_s: number): string {
  const dos = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const dias = Math.floor(reloj_s / 86_400);
  const resto = reloj_s % 86_400;
  return `${dias > 0 ? `${dias}d ` : ""}${dos(resto / 3600)}:${dos((resto % 3600) / 60)}:${dos(resto % 60)}`;
}

const base = values.nombre.replace(/\d+$/, "");
const primerNumero = Number(/\d+$/.exec(values.nombre)?.[0] ?? 1);
const nombres = Array.from({ length: cuantas }, (_, i) => (i === 0 ? values.nombre : `${base}${primerNumero + i}`));

const enMarcha: SimuladorEnMarcha[] = [];
if (conjunto) {
  // Sin persistencia y cada caja con sus opciones: las de la línea de órdenes por estación no cuentan.
  const horaDe = (nombre: string) => {
    const reloj_s = enMarcha.find((s) => s.estacion.nombre === nombre)?.estacion.reloj_s;
    return reloj_s === undefined ? "" : ` ${horaSimulada(reloj_s)}`;
  };
  const cajas = await arrancarMuchasCajas({
    puertoBase: values.puerto === "8081" ? PUERTO_BASE_MUCHAS_CAJAS : puertoBase,
    velocidad,
    registro: (nombre, mensaje) => console.log(`[${nombre}${horaDe(nombre)}] ${mensaje}`),
  });
  for (const { caja, sim } of cajas.simuladores) {
    enMarcha.push(sim);
    console.log(`Estación «${caja.nombre}» (${caja.sala}) en http://127.0.0.1:${sim.puerto}/api/estado${caja.estado === "normal" ? "" : ` · ${caja.estado}`}`);
  }
  const caidas = Object.entries(cajas.direcciones).filter(([nombre]) => !cajas.simuladores.some((s) => s.caja.nombre === nombre));
  for (const [nombre, direccion] of caidas) console.log(`Estación «${nombre}» caída: no se levanta (su dirección es ${direccion})`);
  console.log(`Escenario «${ESCENARIO_MUCHAS_CAJAS}»: ${ESCENARIOS_DE_CONJUNTO[ESCENARIO_MUCHAS_CAJAS]}.`);
}
// Las cajas de plantas tampoco guardan nada: una composición guardada antes les quitaría la luz.
const sinPersistencia = values["sin-persistencia"] || plantas !== null;
for (const [i, nombre] of conjunto ? [] : nombres.entries()) {
  const archivoConsignas = sinPersistencia
    ? undefined
    : path.resolve(values.datos, `${nombre}.json`);
  const archivoAjustes = sinPersistencia
    ? undefined
    : path.resolve(values.datos, `${nombre}.ajustes.json`);
  if (archivoConsignas && values.fabrica) rmSync(archivoConsignas, { force: true });
  const archivoServicio = sinPersistencia
    ? undefined
    : path.resolve(values.datos, `${nombre}.servicio.json`);
  if (archivoAjustes && values.fabrica) rmSync(archivoAjustes, { force: true });
  if (archivoServicio && values.fabrica) rmSync(archivoServicio, { force: true });
  const archivoComposicion = sinPersistencia
    ? undefined
    : path.resolve(values.datos, `${nombre}.composicion.json`);
  if (archivoComposicion && values.fabrica) rmSync(archivoComposicion, { force: true });
  const archivoSuelo = sinPersistencia ? undefined : path.resolve(values.datos, `${nombre}.suelo.json`);
  if (archivoSuelo && values.fabrica) rmSync(archivoSuelo, { force: true });
  const salidasExtra = (values["salida-extra"] as string[]).map((texto) => {
    const [id, funcion, pin] = texto.split(":");
    if (!id || !funcion || !/^\d+$/.test(pin ?? "")) {
      console.error(`--salida-extra «${texto}»: se escribe ID:FUNCION:PIN, p. ej. atomizador_c:humedad:13`);
      process.exit(2);
    }
    // Como el firmware (`id_salida_valido`): un id que una placa real rechazaría, tampoco.
    if (!idSalidaValido(id)) {
      console.error(`--salida-extra «${texto}»: el id ${MOTIVO_ID}`);
      process.exit(2);
    }
    return { id, funcion, pin: Number(pin) };
  });
  const sim = await arrancarSimulador({
    ...montada,
    archivoConsignas,
    archivoAjustes,
    archivoServicio,
    archivoComposicion,
    archivoSuelo,
    fueraDeServicio: values["fuera-de-servicio"] && i === nombres.length - 1,
    nombre,
    puerto: puertoBase + i,
    conCalentador: i === 0 ? !values["sin-calentador"] : false,
    fallos: fallos as SensorId[],
    bus: bus ?? null,
    sinAgua: values["sin-agua"],
    sensorDeposito: values["sensor-deposito"],
    sinDeposito: values["sin-deposito"],
    sondaSustrato: values["sonda-sustrato"],
    sensorLuz: values["sensor-luz"] || montada?.sensorLuz,
    sinVentiladorPwm: values["sin-ventilador-pwm"],
    salidasActivasBajo: values.reles ? ["ventilador", "calentador"] : [],
    sinPolaridad: values["sin-polaridad"],
    sinPruebaFuera: values["sin-prueba-fuera"],
    sinRafagas: values["sin-rafagas"],
    sinNombre: values["sin-nombre"],
    sinPlaca: values["sin-placa"],
    sinCorreccionSht45: values["sin-correccion"],
    sinComposicion: values["sin-composicion"],
    sinSalidasExtra: values["sin-salidas-extra"],
    sinHora: values["sin-hora"],
    sinManual: values["sin-manual"],
    sinAutoajuste: values["sin-autoajuste"],
    sinDiagnosticoRed: values["sin-diagnostico-red"],
    sinCiclo: values["sin-ciclo"],
    sinCorreccionSustrato: values["sin-correccion-sustrato"],
    conRafagasCaja: !values["sin-rafagas-caja"],
    sinCambiarClave: values["sin-cambiar-clave"],
    sinPiezasAusentes: values["sin-piezas-ausentes"],
    sinLazosApagables: values["sin-lazos-apagables"],
    sinMaximosClima: values["sin-maximos-clima"],
    sinLuzRegulable: values["sin-luz-regulable"],
    sinBh1750: values["sin-bh1750"],
    sinSuelo: values["sin-suelo"],
    sinRiego: values["sin-riego"],
    sinModelosSensor: values["sin-modelos-sensor"],
    sinSecado: values["sin-secado"],
    sinFrio: values["sin-frio"],
    sinCo2: values["sin-co2"],
    sinPhEc: values["sin-ph-ec"],
    sinLuzApagada: values["sin-luz-apagada"],
    sinLuzPorCanal: values["sin-luz-por-canal"],
    sinRecuperacionRed: values["sin-recuperacion-red"],
    sinLucesAMano: values["sin-luces-a-mano"],
    sinHumedadVpd: values["sin-humedad-vpd"],
    sinClima2: values["sin-clima-2"],
    sinAireExterior: values["sin-aire-exterior"],
    sinDesacuerdoClima: values["sin-desacuerdo-clima"],
    sinRecirculacionContinua: values["sin-recirculacion-continua"],
    sinTramos: values["sin-tramos"],
    aguaSinCalibrar: values["agua-sin-calibrar"],
    sondasAgua: i === 0 && (values["sondas-agua"] || values["agua-sin-calibrar"]),
    ...(i === 0 ? { ...(sensorClima ? { sensorClima } : {}), ...(clima2 ? { clima2 } : {}), ...(sensorCo2 ? { sensorCo2 } : {}) } : {}),
    sueloSinCalibrar: values["suelo-sin-calibrar"],
    // Lo que no lleva la primera caja, como --sin-calentador y --salida-extra.
    ...(i === 0
      ? {
          sinAtomizadores: values["sin-atomizadores"] || montada?.sinAtomizadores,
          sinVentilador: values["sin-ventilador"] || montada?.sinVentilador,
          sinScd40: values["sin-scd40"] || montada?.sinScd40,
        }
      : {}),
    flotadorRoto: values["flotador-roto"],
    ...(i === 0
      ? {
          salidasExtra: [...(montada?.salidasExtra ?? []), ...salidasExtra],
          sondasSuelo,
          ...(pinBandeja === undefined ? {} : { bandeja: pinBandeja }),
        }
      : {}),
    ...(i === 0 && sesgoSht45 ? { sesgoSht45 } : {}),
    ...(i === 0 && sesgoSustrato_c !== undefined ? { sesgoSustrato_c } : {}),
    claveOta,
    firmwareNoArranca,
    tokenEnEscrituras: values.token,
    ambiente,
    ...(exterior ? { exterior } : {}),
    fisica,
    carga,
    crecimiento: { ...montada?.crecimiento, ...(diasPlantas === undefined ? {} : { dias: diasPlantas }) },
    cupula: values.cupula || montada?.cupula,
    micelio,
    depositoMl,
    escenario: escenario ?? null,
    velocidad,
    semilla: semilla === undefined ? undefined : (semilla + i) % 0x1_0000_0000,
    registro: (mensaje) => {
      const reloj_s = enMarcha[i]?.estacion.reloj_s;
      console.log(`[${nombre}${reloj_s === undefined ? "" : ` ${horaSimulada(reloj_s)}`}] ${mensaje}`);
    },
  });
  if (plantas) {
    const ahora_ms = Date.now();
    const p = partesLocales(Math.floor(ahora_ms / 1000), zonaHoraria());
    sim.estacion.reloj_s = p.hora * 3600 + p.minuto * 60 + p.segundo;
    sim.estacion.reloj.poner(horaDeLaWeb(ahora_ms, zonaHoraria()), sim.estacion.uptime_s);
  }
  enMarcha.push(sim);
  console.log(
    `Estación «${nombre}» (${sim.estacion.mac}) en http://127.0.0.1:${sim.puerto}/api/estado` +
      (sim.estacion.actuadores.calentador.instalado ? "" : " · sin calentador") +
      (sim.estacion.fueraDeServicio ? " · fuera de servicio" : "") +
      (sim.estacion.token() !== null ? " · las escrituras piden token" : "") +
      (archivoConsignas ? ` · consignas en ${path.relative(process.cwd(), archivoConsignas)}` : ""),
  );
}
const modo = [
  ambiente !== "constante" ? `ambiente ${ambiente}` : "",
  fisica !== "juguete" ? `física ${fisica}` : "",
  carga !== "setas" ? `carga ${carga}` : "",
  micelio !== "medio" ? `micelio ${micelio}` : "",
  velocidad !== 1 ? `${velocidad} s simulados por segundo` : "",
  semilla !== undefined ? `semilla ${semilla}` : "",
].filter(Boolean);
if (modo.length > 0) console.log(`Simulación: ${modo.join(" · ")}.`);
if (plantas) console.log(`Escenario «${plantas}»: ${ESCENARIOS_DE_PLANTAS[plantas]}.`);
if (escenario) console.log(`Escenario «${escenario}»: ${ESCENARIOS[escenario]}.`);

let bonjour: Bonjour | null = null;
if (!values["sin-mdns"]) {
  bonjour = new Bonjour({}, (e: Error) => console.warn(`mDNS: ${e.message}`));
  const mdns = (bonjour as unknown as { server?: { mdns?: NodeJS.EventEmitter } }).server?.mdns;
  mdns?.on("error", (e: Error) => console.warn(`No se puede anunciar por mDNS (${e.message}); da de alta a mano.`));
  mdns?.on("warning", () => {});
  const anunciar = (sim: SimuladorEnMarcha) => {
    const info = sim.estacion.info();
    return bonjour!.publish({
      name: info.nombre,
      type: "setops",
      protocol: "tcp",
      port: sim.puerto,
      host: `setops-${info.nombre}.local`,
      txt: { nombre: info.nombre, mac: info.mac, version: info.version, api: String(info.api), ruta: "/api", auth: info.auth },
    });
  };
  for (const sim of enMarcha) {
    let servicio = anunciar(sim);
    // PUT /api/nombre: como el firmware, deja de anunciarse con el nombre viejo y se
    // anuncia con el nuevo.
    sim.estacion.alRenombrar = (anterior, nuevo) => {
      console.log(`[${anterior}] Renombrada: ahora «${nuevo}» (setops-${nuevo}.local)`);
      const viejo = servicio;
      viejo.stop?.(() => {});
      servicio = anunciar(sim);
    };
  }
  console.log("Anunciadas por mDNS como _setops._tcp. Para no anunciarlas: --sin-mdns.");
}

process.stdin.setEncoding("utf8");
const MOTIVOS_REINICIO = ["encendido", "perro_guardian", "caida_tension", "reinicio_pedido", "panico", "otro"];

process.stdin.on("data", (linea: string) => {
  // «reinicio [motivo]»: la placa arranca de nuevo y lo apunta en su registro de arranques.
  const reinicio = /^\s*reinicio(?:\s+([a-z_]+))?\s*$/.exec(linea);
  if (reinicio) {
    const motivo = reinicio[1] ?? "perro_guardian";
    if (!MOTIVOS_REINICIO.includes(motivo)) return console.log(`Motivos: ${MOTIVOS_REINICIO.join(", ")}`);
    for (const sim of enMarcha) sim.estacion.reiniciar(motivo);
    return console.log(`reiniciadas por ${motivo}`);
  }
  if (/^\s*regar\s*$/.test(linea)) {
    for (const sim of enMarcha) sim.estacion.suelo.regar();
    return console.log("tierra regada");
  }
  if (/^\s*agua\s+nueva\s*$/.test(linea)) {
    for (const sim of enMarcha) sim.estacion.agua.cambiar();
    return console.log("agua de cultivo recién preparada");
  }
  const donde = /^\s*suelo\s+(aire|agua|tierra)\s*$/.exec(linea);
  if (donde) {
    for (const sim of enMarcha) sim.estacion.suelo.poner(donde[1] as DondeSonda);
    return console.log(`sondas de suelo: ${donde[1]}`);
  }
  const m = /^\s*([fr])\s+(sht45|scd40|agua|puerta|bus|sustrato|calor|luz|foco|claridad|suelo|ph|ec|riego|bandeja|secado|frio|botella|fuga|clima2|desvio)\s*$/.exec(linea);
  if (!m) {
    return console.log(
      "Órdenes: f sht45 | f scd40 | f agua | f puerta | f bus | f sustrato | f calor | f luz | f clima2 | f desvio | f foco | f claridad | r sht45 | r scd40 | r agua | r puerta | r bus | r sustrato | r calor | r luz | r clima2 | r desvio | r foco | r claridad | f suelo | r suelo | f ph | r ph | f ec | r ec | f riego | r riego | f secado | r secado | f frio | r frio | f botella | r botella | f fuga | r fuga | f bandeja | r bandeja | regar | agua nueva | suelo aire|agua|tierra | reinicio [motivo]",
    );
  }
  if (m[2] === "agua") {
    for (const sim of enMarcha) {
      if (m[1] === "f") sim.estacion.sinAgua = true;
      else sim.estacion.rellenar();
    }
    return console.log(m[1] === "f" ? "depósito vacío" : "depósito lleno");
  }
  if (m[2] === "bus") {
    for (const sim of enMarcha) sim.estacion.fallarBus(m[1] === "f" ? "bus_scl_sin_subida" : null);
    return console.log(m[1] === "f" ? "cable SCL suelto: no contesta ningún sensor" : "bus I²C conectado de nuevo");
  }
  if (m[2] === "sustrato") {
    for (const sim of enMarcha) sim.estacion.fallarSustrato(m[1] === "f");
    return console.log(m[1] === "f" ? "sonda del sustrato suelta" : "sonda del sustrato conectada");
  }
  if (m[2] === "luz") {
    for (const sim of enMarcha) sim.estacion.fallarLuz(m[1] === "f");
    return console.log(m[1] === "f" ? "sensor de luz suelto" : "sensor de luz conectado");
  }
  if (m[2] === "clima2") {
    for (const sim of enMarcha) sim.estacion.soltarClima2(m[1] === "f");
    return console.log(m[1] === "f" ? "segundo sensor de clima suelto" : "segundo sensor de clima conectado");
  }
  if (m[2] === "desvio") {
    for (const sim of enMarcha) sim.estacion.desviarClima2(m[1] === "f" ? { humedad_pct: -8, temperatura_c: 1.5 } : { humedad_pct: 0, temperatura_c: 0 });
    return console.log(m[1] === "f" ? "el segundo sensor de clima lee 8 % menos y 1,5 °C más" : "el segundo sensor de clima vuelve a coincidir");
  }
  if (m[2] === "suelo") {
    for (const sim of enMarcha) for (const id of IDS_SONDAS_SUELO) sim.estacion.suelo.averiar(id, m[1] === "f" ? "sin_respuesta" : null);
    return console.log(m[1] === "f" ? "sondas de suelo sueltas" : "sondas de suelo conectadas");
  }
  if (m[2] === "ph" || m[2] === "ec") {
    for (const sim of enMarcha) sim.estacion.agua.averiar(m[2], m[1] === "f" ? "sin_respuesta" : null);
    return console.log(`${m[2] === "ph" ? "sonda de pH" : "sonda de conductividad"} ${m[1] === "f" ? "suelta" : "conectada"}`);
  }
  if (m[2] === "riego") {
    for (const sim of enMarcha) sim.estacion.riegoSinAgua = m[1] === "f";
    return console.log(m[1] === "f" ? "bomba de riego sin agua" : "bomba de riego con agua");
  }
  if (m[2] === "secado") {
    for (const sim of enMarcha) sim.estacion.secadorLleno = m[1] === "f";
    return console.log(m[1] === "f" ? "depósito del deshumidificador lleno" : "depósito del deshumidificador vacío");
  }
  if (m[2] === "frio") {
    for (const sim of enMarcha) sim.estacion.frioAveriado = m[1] === "f";
    return console.log(m[1] === "f" ? "aparato de frío averiado" : "aparato de frío arreglado");
  }
  if (m[2] === "botella") {
    for (const sim of enMarcha) sim.estacion.botellaVacia = m[1] === "f";
    return console.log(m[1] === "f" ? "botella de CO₂ vacía" : "botella de CO₂ llena");
  }
  if (m[2] === "fuga") {
    for (const sim of enMarcha) sim.estacion.fugaCo2 = m[1] === "f";
    return console.log(m[1] === "f" ? "la válvula de CO₂ no cierra" : "la válvula de CO₂ cierra");
  }
  if (m[2] === "bandeja") {
    for (const sim of enMarcha) sim.estacion.aguaEnBandeja = m[1] === "f";
    return console.log(m[1] === "f" ? "agua en la bandeja" : "bandeja vacía");
  }
  if (m[2] === "foco") {
    for (const sim of enMarcha) sim.estacion.focoFundido = m[1] === "f";
    return console.log(m[1] === "f" ? "focos fundidos" : "focos cambiados");
  }
  if (m[2] === "claridad") {
    for (const sim of enMarcha) sim.estacion.luzDeFuera_lux = m[1] === "f" ? 400 : 0;
    return console.log(m[1] === "f" ? "entra luz de fuera: 400 lx más" : "ya no entra luz de fuera");
  }
  if (m[2] === "calor") {
    for (const sim of enMarcha) sim.estacion.sustratoExceso_c = m[1] === "f" ? 12 : 2.5;
    return console.log(m[1] === "f" ? "sustrato 12 °C por encima del aire" : "sustrato 2,5 °C por encima del aire");
  }
  if (m[2] === "puerta") {
    for (const sim of enMarcha) sim.estacion.puertaAbierta = m[1] === "f";
    return console.log(m[1] === "f" ? "puerta abierta" : "puerta cerrada");
  }
  for (const sim of enMarcha) sim.estacion.fallar(m[2] as SensorId, m[1] === "f");
  console.log(`${m[2]} ${m[1] === "f" ? "fallando" : "recuperado"}`);
});

let parando = false;
async function parar() {
  if (parando) return;
  parando = true;
  console.log("\nParando el simulador…");
  await new Promise<void>((ok) => (bonjour ? bonjour.unpublishAll(() => ok()) : ok()));
  bonjour?.destroy();
  await Promise.all(enMarcha.map((s) => s.parar()));
  process.exit(0);
}
process.on("SIGINT", parar);
process.on("SIGTERM", parar);
