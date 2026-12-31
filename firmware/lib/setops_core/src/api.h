// La API HTTP de docs/api.md, sin red: recibe una petición ya leída y devuelve la
// respuesta. src/servidor.cpp la conecta al servidor web del ESP32.
#pragma once

#include <stddef.h>

#include <functional>
#include <string>
#include <vector>

#include "ajustes.h"
#include "arranques.h"
#include "consignas.h"
#include "control.h"
#include "composicion.h"
#include "estado.h"
#include "funciones.h"
#include "historial.h"
#include "hora.h"
#include "intentos.h"
#include "placa.h"

namespace setops {

constexpr int VERSION_API = 1;
// 4 KiB (2 hasta el 0.51.0): el grupo `ciclo` de PUT /api/funciones con sus cuatro tramos de más
// lleva seis consignas completas.
constexpr size_t CUERPO_MAXIMO = 4096;
constexpr const char* TIPO_JSON = "application/json; charset=utf-8";

// Cadenas de `capacidades` en /api/info (y en el TXT de mDNS, separadas por comas):
// lo que este firmware sabe hacer. Cada función nueva de la API añade aquí la suya y
// la web decide por ellas qué ofrece (docs/api.md, «Capacidades»).
namespace capacidad {
constexpr const char* CONSIGNAS = "consignas";  // GET y PUT /api/consignas
constexpr const char* OTA = "ota";              // POST /api/ota
constexpr const char* DIAGNOSTICO = "diagnostico";  // `diagnostico` en GET /api/estado
constexpr const char* AJUSTES = "ajustes";          // GET y PUT /api/ajustes
// POST /api/calibracion/co2 y `sensores.scd40.configurado` en GET /api/estado
constexpr const char* CALIBRACION_CO2 = "calibracion_co2";
// POST y DELETE /api/pausa, `pausa` en GET /api/estado y el motivo `pausa`
constexpr const char* PAUSA = "pausa";
// POST /api/prueba, `prueba` y `actuadores.<id>.salida` en GET /api/estado y el motivo `prueba`
constexpr const char* PRUEBA = "prueba";
// GET y PUT /api/servicio, `fuera_de_servicio` en GET /api/estado y el motivo
// `fuera_de_servicio`
constexpr const char* FUERA_DE_SERVICIO = "fuera_de_servicio";
// `humedad.rafaga_s` y `humedad.reposo_s` en /api/consignas y el motivo `reposo`. Ya no se
// anuncia: desde la 0.29.0 la ráfaga y el reposo son ajustes de la caja (RAFAGAS_CAJA), y
// una web anterior que viera `rafagas` los mandaría en las consignas.
constexpr const char* RAFAGAS = "rafagas";
// `atomizadores_rafaga_s` y `atomizadores_reposo_s` en /api/ajustes (iguales de día y de
// noche; ya no van en /api/consignas ni en `ciclo.noche`) y el motivo `reposo`
constexpr const char* RAFAGAS_CAJA = "rafagas_caja";
constexpr const char* HISTORIAL = "historial";  // GET /api/historial
constexpr const char* NOMBRE = "nombre";        // PUT /api/nombre
// GET /api/registro y `diagnostico.arranques` en GET /api/estado
constexpr const char* REGISTRO = "registro";
// `deposito_sensor` en /api/ajustes, `sensores.deposito` en GET /api/estado, el motivo
// `sin_agua` y el fallo `deposito`
constexpr const char* DEPOSITO = "deposito";
// `sonda_sustrato` en /api/ajustes, `sensores.sustrato` en GET /api/estado y el fallo
// `sustrato`
constexpr const char* SUSTRATO = "sustrato";
// `ventilador_potencia_pct` en /api/ajustes y `actuadores.ventilador.potencia_pct` con la
// potencia real en GET /api/estado
constexpr const char* VENTILADOR_PWM = "ventilador_pwm";
// `salidas_activas_bajo` en /api/ajustes: la polaridad de cada salida se guarda en la
// placa y no depende del binario
constexpr const char* POLARIDAD = "polaridad";
// POST /api/prueba se admite también con la caja fuera de servicio
constexpr const char* PRUEBA_FUERA_DE_SERVICIO = "prueba_fuera_de_servicio";
// GET /api/placa: la ficha de la placa (chip, red, bus I2C, sensores, salidas y pines)
constexpr const char* PLACA = "placa";
// `correccion_humedad_pct` y `correccion_temperatura_c` en /api/ajustes: lo que se suma a
// la lectura del SHT45, y `sensores.sht45.medido` (sin corregir) en GET /api/estado
constexpr const char* CORRECCION_SHT45 = "correccion_sht45";
// GET y PUT /api/composicion: qué conmuta cada salida (MOSFET, relé, SSR) aparte de su
// polaridad, y `salidas.<id>.conmutador` en GET /api/placa
constexpr const char* COMPOSICION = "composicion";
// `PUT /api/composicion` cambia también los pines de las salidas, del flotador, de la sonda y
// del bus I2C, y `pines` (libres y solo de entrada) en GET /api/placa
constexpr const char* COMPOSICION_PINES = "composicion_pines";
// `PUT /api/composicion` añade y quita salidas (de cualquier función); las añadidas salen
// en `actuadores` de /api/estado, en `salidas` de /api/placa, en el historial y en
// POST /api/prueba, y `actuadores.<id>.funcion` dice qué hace cada una
constexpr const char* SALIDAS_EXTRA = "salidas_extra";
// GET y PUT /api/hora (la web pone la hora de pared) y el grupo `hora` en GET /api/estado
constexpr const char* HORA = "hora";
// Salidas de la función `luz` con su horario en GET y PUT /api/funciones (`luz`), los motivos
// `horario`, `fuera_de_horario` y `sin_hora` y el fallo `hora`
constexpr const char* LUZ = "luz";
// Salidas de la función `recirculacion`, el grupo `recirculacion` de /api/funciones y los
// motivos `recirculacion` y `niebla`
constexpr const char* RECIRCULACION = "recirculacion";
// Salida de la función `rellenado` (bomba del depósito), el grupo `rellenado` de /api/funciones
// y de GET /api/estado, POST /api/rellenado/rearmar, el motivo `rellenando` y el fallo
// `rellenado`
constexpr const char* RELLENADO = "rellenado";
// GET y PUT /api/manual (encender o apagar a mano las cuatro salidas de siempre), el grupo
// `manual` de GET /api/estado, el motivo `manual` y el 409 `manual` de POST /api/prueba
constexpr const char* MANUAL = "manual";
// El grupo `nvs` de GET /api/placa y el código del ESP-IDF en `detalles` de los 500 por no
// poder guardar en la NVS
constexpr const char* NVS = "nvs";
// El ajuste `atomizadores_autoajuste` de /api/ajustes, el grupo `autoajuste` de GET
// /api/estado (autoajuste.h)
constexpr const char* AUTOAJUSTE_RAFAGA = "autoajuste_rafaga";
// En GET /api/placa: las caídas de la WiFi (`red.caidas`, `red.ultima_caida_s`,
// `red.sin_red_s`, `red.portales_sin_red`), los fallos de cada sensor por código
// (`sensores.<id>.fallos_por_tipo`) y las veces que se ha liberado el bus
// (`i2c.recuperaciones`)
constexpr const char* DIAGNOSTICO_RED = "diagnostico_red";
// El grupo `ciclo` de GET y PUT /api/funciones (ciclo día y noche de las consignas: la placa
// cambia sola a las de noche con su hora de pared) y el grupo `ciclo` de GET /api/estado
constexpr const char* CICLO = "ciclo";
// `correccion_sustrato_c` en /api/ajustes: lo que se suma a la lectura de la sonda del
// sustrato, y `sensores.sustrato.medido` (sin corregir) en GET /api/estado
constexpr const char* CORRECCION_SUSTRATO = "correccion_sustrato";
// PUT /api/clave: cambiar o quitar la contraseña de actualización sin pasar por el portal
constexpr const char* CAMBIAR_CLAVE = "cambiar_clave";
// `PUT /api/composicion` admite `instalada` en las cuatro salidas de siempre y
// `sensores.scd40.instalado`: lo no instalado no se conmuta, no da fallo y deja libre su pin;
// `sensores.scd40.instalado` en GET /api/estado
constexpr const char* PIEZAS_AUSENTES = "piezas_ausentes";
// `regular` (true o false) en `humedad`, `co2`, `temperatura` y `renovacion` de /api/consignas y
// de `ciclo.noche`, el motivo `sin_regular` y los rangos para plantas (humedad desde el 30 %,
// temperatura desde 5 °C y renovación hasta cada 24 h)
constexpr const char* LAZOS_APAGABLES = "lazos_apagables";
// `humedad.maxima_pct` y `temperatura.maxima_c` (número o null) en /api/consignas y en
// `ciclo.noche`, los motivos `humedad_alta` y `temperatura_alta` y los fallos `humedad_maxima` y
// `temperatura_maxima` de /api/estado
constexpr const char* MAXIMOS_CLIMA = "maximos_clima";
// Brillo, rampa y corte por temperatura de la luz (`luz.brillo_pct`, `luz.rampa_min` y
// `luz.corte_c` en /api/funciones), `pide_pwm` y `calienta` en /api/composicion, su
// `potencia_pct` y el motivo y el fallo `sobretemperatura` en /api/estado
constexpr const char* LUZ_REGULABLE = "luz_regulable";
// Una potencia por ventilador: `potencias` en /api/funciones (los añadidos, también los de
// recirculación); `ventilador_potencia_pct` es solo la del de siempre
constexpr const char* POTENCIA_PROPIA = "potencia_propia";
// Sensor de luz BH1750, opcional y detectado solo: `sensores.bh1750` en GET /api/estado y en
// GET /api/placa (solo si ha contestado desde el arranque) y el fallo `bh1750`
constexpr const char* BH1750 = "bh1750";
// Hasta dos sondas capacitivas de humedad del suelo: `sensores.suelo_1` y `suelo_2` en
// /api/composicion, GET /api/estado y GET /api/placa, los fallos `suelo_1` y `suelo_2`, y
// GET y PUT /api/calibracion/suelo
constexpr const char* SUELO = "suelo";
// Una salida de la función `riego`, el grupo `riego` de /api/funciones y de GET /api/estado,
// `sensores.bandeja` en /api/composicion y GET /api/estado, POST /api/riego/desbloquear, los
// motivos `regando`, `tope_diario` y `bandeja_con_agua` y los fallos `riego` y `bandeja`
constexpr const char* RIEGO = "riego";
// Otros modelos de sensor: `sensores.sht45.modelo` en /api/composicion (SHT45, SHT31 o BME280),
// y `modelo` de los dos sensores del lazo en GET /api/info (`sensores`) y GET /api/placa
constexpr const char* MODELOS_SENSOR = "modelos_sensor";
// Una salida de la función `secado` (deshumidificador), el grupo `secado` de /api/funciones, el
// motivo `ventilando` y `humedad_alta` y `niebla` en esa salida
constexpr const char* SECADO = "secado";
// Una salida de la función `frio` (con su `aparato` en /api/composicion), el grupo `frio` de
// /api/funciones, los motivos `minimo_compresor`, `calentando` y `temperatura_minima` y
// `temperatura_alta` y `ventilando` en esa salida
constexpr const char* FRIO = "frio";
// Una salida de la función `co2` (válvula para enriquecer con CO2), `co2.minimo_ppm` en
// /api/consignas y en `ciclo.noche`, el grupo `co2` de /api/funciones y de GET /api/estado, POST
// /api/co2/desbloquear, los motivos `co2_bajo`, `sin_luz`, `lectura_dudosa` y `sin_extraccion` y los
// fallos de esa salida
constexpr const char* CO2 = "co2";
// Sondas de pH y de conductividad del agua (placas EZO por I2C), opcionales, detectadas solas y solo
// informativas: `sensores.ph` y `sensores.ec` en GET /api/estado y en GET /api/placa, los fallos `ph`
// y `ec`, `sonda_sustrato_en` en /api/ajustes y GET y POST /api/calibracion/agua
constexpr const char* PH_EC = "ph_ec";
// Luz siempre apagada: `luz.apagada` (true o false) en /api/funciones
constexpr const char* LUZ_APAGADA = "luz_apagada";
// Programación propia de cada luz (horario, brillo, rampa y apagada): `luces.<id>` en
// /api/funciones. La que no la tiene (`null`) sigue la común, `luz`.
constexpr const char* LUZ_POR_CANAL = "luz_por_canal";
// Lo que hace la placa para volver a la WiFi: `red.recuperacion` en GET /api/placa
constexpr const char* RECUPERACION_RED = "recuperacion_red";
// Encender o apagar una luz a mano un tiempo (GET y PUT /api/luces), el grupo `luces_a_mano` de
// GET /api/estado y el motivo `manual` en las luces
constexpr const char* LUCES_A_MANO = "luces_a_mano";
// Regular la humedad por VPD: `humedad.modo` ("humedad" o "vpd") y `humedad.vpd_objetivo_kpa`
// (número o null) en /api/consignas y en `ciclo.noche`, y el grupo `humedad_objetivo` de GET
// /api/estado
constexpr const char* HUMEDAD_VPD = "humedad_vpd";
// Segundo sensor de temperatura y humedad, opcional y solo informativo: `sensores.clima_2` en
// /api/composicion (`instalado`, `modelo`, `sitio`), en GET /api/estado y en GET /api/placa (solo si
// está declarado), el fallo `clima_2`, las columnas `clima_2_temperatura_c` y `clima_2_humedad_pct`
// de GET /api/historial y `correccion_humedad_2_pct` y `correccion_temperatura_2_c` en /api/ajustes
constexpr const char* CLIMA_2 = "clima_2";
// No ventilar por un máximo cuando el aire de fuera no lo bajaría (con `sensores.clima_2` de sitio
// `exterior`): el motivo `exterior_no_ayuda` en las salidas de extracción y el grupo `aire_exterior`
// de GET /api/estado
constexpr const char* AIRE_EXTERIOR = "aire_exterior";
// Con `sensores.clima_2` de sitio `caja` y los dos sensores en desacuerdo sostenido, los
// atomizadores y los calentadores solo encienden si los dos lo piden: el motivo
// `sensores_en_desacuerdo` y el grupo `desacuerdo_clima` de GET /api/estado
constexpr const char* DESACUERDO_CLIMA = "desacuerdo_clima";
// Recirculación siempre encendida: `recirculacion.continua` (true o false) en /api/funciones y el
// motivo `continua` en las salidas de la función `recirculacion`
constexpr const char* RECIRCULACION_CONTINUA = "recirculacion_continua";
// Más de dos tramos al día en el ciclo de las consignas: `ciclo.tramos` en GET y PUT
// /api/funciones (hasta 4 tramos de más, cada uno con su `desde_min` y sus `consignas`) y
// `ciclo.extra` en GET /api/estado
constexpr const char* TRAMOS = "tramos";
}  // namespace capacidad

constexpr const char* const CAPACIDADES[] = {capacidad::CONSIGNAS, capacidad::OTA,
                                             capacidad::DIAGNOSTICO, capacidad::AJUSTES,
                                             capacidad::CALIBRACION_CO2, capacidad::PAUSA,
                                             capacidad::PRUEBA,
                                             capacidad::FUERA_DE_SERVICIO,
                                             capacidad::RAFAGAS_CAJA,
                                             capacidad::HISTORIAL,
                                             capacidad::NOMBRE,
                                             capacidad::REGISTRO,
                                             capacidad::DEPOSITO,
                                             capacidad::SUSTRATO,
                                             capacidad::VENTILADOR_PWM,
                                             capacidad::POLARIDAD,
                                             capacidad::PRUEBA_FUERA_DE_SERVICIO,
                                             capacidad::PLACA,
                                             capacidad::CORRECCION_SHT45,
                                             capacidad::COMPOSICION,
                                             capacidad::COMPOSICION_PINES,
                                             capacidad::SALIDAS_EXTRA,
                                             capacidad::HORA,
                                             capacidad::LUZ,
                                             capacidad::RECIRCULACION,
                                             capacidad::RELLENADO,
                                             capacidad::MANUAL,
                                             capacidad::NVS,
                                             capacidad::AUTOAJUSTE_RAFAGA,
                                             capacidad::DIAGNOSTICO_RED,
                                             capacidad::CICLO,
                                             capacidad::CORRECCION_SUSTRATO,
                                             capacidad::CAMBIAR_CLAVE,
                                             capacidad::PIEZAS_AUSENTES,
                                             capacidad::LAZOS_APAGABLES,
                                             capacidad::MAXIMOS_CLIMA,
                                             capacidad::LUZ_REGULABLE,
                                             capacidad::POTENCIA_PROPIA,
                                             capacidad::BH1750,
                                             capacidad::SUELO,
                                             capacidad::RIEGO,
                                             capacidad::MODELOS_SENSOR,
                                             capacidad::SECADO,
                                             capacidad::FRIO,
                                             capacidad::CO2,
                                             capacidad::PH_EC,
                                             capacidad::LUZ_APAGADA,
                                             capacidad::LUZ_POR_CANAL,
                                             capacidad::RECUPERACION_RED,
                                             capacidad::LUCES_A_MANO,
                                             capacidad::HUMEDAD_VPD,
                                             capacidad::CLIMA_2,
                                             capacidad::AIRE_EXTERIOR,
                                             capacidad::DESACUERDO_CLIMA,
                                             capacidad::RECIRCULACION_CONTINUA,
                                             capacidad::TRAMOS};

// Rango de `referencia_ppm` en POST /api/calibracion/co2. Por debajo de 400 ppm no hay
// aire real; por encima de 2000 ppm ya no es una referencia fiable para calibrar.
constexpr int REFERENCIA_CO2_MINIMA_PPM = 400;
constexpr int REFERENCIA_CO2_MAXIMA_PPM = 2000;

// Las capacidades unidas por comas, para el registro TXT de mDNS: como mucho
// TXT_CAPACIDADES_MAXIMO caracteres (255 de una cadena TXT menos «capacidades=»), cortando por
// una coma; las que no caben solo salen en /api/info.
constexpr size_t TXT_CAPACIDADES_MAXIMO = 255 - 12;
std::string capacidades_txt();

// Un parámetro de la cadena de consulta (`?desde_s=3600`), ya descodificado.
struct Parametro {
  std::string nombre;
  std::string valor;
};

struct Peticion {
  std::string metodo;  // en mayúsculas: "GET", "PUT"...
  std::string ruta;    // sin la cadena de consulta
  std::vector<Parametro> consulta;  // la cadena de consulta, en el orden en que llega
  bool tiene_tipo_contenido = false;
  std::string tipo_contenido;
  size_t longitud_cuerpo = 0;  // la declarada en Content-Length
  std::string cuerpo;
  bool tiene_autorizacion = false;
  std::string autorizacion;  // cabecera Authorization, tal como llega
};

struct Respuesta {
  int codigo = 200;
  std::string cuerpo;
  std::string allow;  // cabecera Allow; vacía si no lleva
  std::string autenticar;  // cabecera WWW-Authenticate; vacía si no lleva
  uint32_t reintentar_s = 0;  // cabecera Retry-After, en segundos; 0 si no lleva
};

struct Identidad {
  std::string nombre;
  std::string mac;
  std::string version;
  std::string hardware;
};

// Lo que la API necesita de la estación.
struct Entorno {
  Identidad identidad;
  // Consignas en uso. PUT las cambia solo si `guardar` devuelve true.
  Consignas* consignas = nullptr;
  // Persiste las consignas (NVS). false = no se pudo guardar.
  std::function<bool(const Consignas&)> guardar;
  // Ajustes de la instalación en uso. PUT los cambia solo si `guardar_ajustes` devuelve
  // true; el lazo los lee en cada ciclo, así que se aplican sin reiniciar.
  Ajustes* ajustes = nullptr;
  // Persiste los ajustes (NVS). false = no se pudo guardar. Si cambia
  // `salidas_activas_bajo`, quien lo implementa programa además el reinicio que la
  // aplica: los pines siguen con la polaridad del arranque hasta entonces.
  std::function<bool(const Ajustes&)> guardar_ajustes;
  // Composición guardada (GET y PUT /api/composicion): qué conmuta cada salida. Puede no ser
  // aún la de los pines: cambiarla reinicia la placa, como la polaridad.
  // `guardar_composicion` persiste la composición y la polaridad juntas (NVS; false = no se
  // pudo y no se cambia nada) y programa el reinicio si difieren de las del arranque.
  // `salidas_composicion` da, de cada salida de esa composición y en su orden, si está
  // instalada y si se regula por PWM ahora (en la del arranque, buscada por id).
  Composicion* composicion = nullptr;
  std::function<bool(const Composicion&, uint8_t activas_bajo)> guardar_composicion;
  std::function<void(const Composicion&, SalidaComposicion* salidas)> salidas_composicion;
  // La guardada en la NVS no se entendía al arrancar (composicion.h): un PUT que repite la
  // que está en uso también la guarda, para que el fallo se arregle sin cambiar nada.
  bool composicion_invalida = false;
  // Hora de pared (GET y PUT /api/hora), con el reloj `reloj_s`. En RAM; `hora_puesta`, si
  // está, se llama tras cada PUT que la cambia (src/main.cpp guarda la copia en la memoria RTC).
  RelojPared* hora = nullptr;
  std::function<void()> hora_puesta;
  // Parámetros de la luz, la recirculación y la bomba (GET y PUT /api/funciones). PUT los
  // cambia solo si `guardar_funciones` (NVS, clave `funciones`) devuelve true; el lazo los lee
  // en cada ciclo: sin reinicio.
  Funciones* funciones = nullptr;
  std::function<bool(const Funciones&)> guardar_funciones;
  // Rearma la bomba de rellenado (POST /api/rellenado/rearmar): primero guarda en la NVS que
  // ya no está bloqueada y solo entonces la rearma; false si no se pudo guardar (sigue
  // bloqueada). Si la composición no tiene bomba no se llama (lo dice la instantánea).
  std::function<bool()> rearmar_rellenado;
  // Quita el bloqueo del riego (POST /api/riego/desbloquear, que pide siempre
  // `clave_actualizacion`): como la de rellenado, primero lo guarda.
  std::function<bool()> desbloquear_riego;
  // Lo mismo de la válvula de CO2 (POST /api/co2/desbloquear).
  std::function<bool()> desbloquear_co2;
  // Recalibra el SCD40 con esa concentración real de CO2 (ya validada). Bloquea cerca
  // de un segundo y deja el sensor sin datos hasta su siguiente medida.
  std::function<ResultadoCalibracionCo2(int referencia_ppm)> calibrar_co2;
  // Calibración de las sondas de humedad del suelo (GET y PUT /api/calibracion/suelo). PUT pide
  // siempre `clave_actualizacion` y la cambia solo si `guardar_calibraciones_suelo` (NVS, y la
  // lleva a las sondas) devuelve true. Qué sondas hay lo dice la instantánea.
  CalibracionesSuelo* calibraciones_suelo = nullptr;
  std::function<bool(const CalibracionesSuelo&)> guardar_calibraciones_suelo;
  // Deja pedida una calibración de una sonda del agua (POST /api/calibracion/agua, siempre con
  // `clave_actualizacion`), que se hace sin parar el lazo. false si la sonda no está para eso.
  // Cómo van las sondas lo dice la instantánea.
  std::function<bool(const PeticionCalibracionAgua&)> calibrar_agua;
  // Pausa de mantenimiento (POST y DELETE /api/pausa); el lazo la mira en cada ciclo.
  // `reloj_s` da los segundos desde el arranque, el mismo reloj que usa el lazo.
  PausaMantenimiento* pausa = nullptr;
  std::function<uint32_t()> reloj_s;
  // Prueba de una salida (POST /api/prueba); el lazo la mira en cada ciclo. `reloj_ms`
  // da los milisegundos desde el arranque en 64 bits, del mismo reloj que `reloj_s`.
  PruebaSalidas* prueba = nullptr;
  std::function<uint64_t()> reloj_ms;
  // Contraseña de actualización, la misma de POST /api/ota. POST /api/prueba y cambiar
  // `salidas_activas_bajo` en PUT /api/ajustes la piden siempre, esté o no activado el
  // token de las escrituras; vacía = no se puede probar ninguna salida ni cambiar la
  // polaridad por la API. No sale en ninguna respuesta.
  std::string clave_actualizacion;
  // Cambiar o quitar esa contraseña (PUT /api/clave). `guardar_clave` la persiste en la NVS
  // (`nueva` vacía = quitarla, con la marca de «quitada a propósito» para que la de secrets.h
  // no vuelva) y la lleva a POST /api/ota y al anuncio de mDNS; false = no se pudo guardar y
  // no cambia nada. `clave_actualizacion`, `token` y `ota.habilitado` los pone al día la API.
  // `freno_clave` cuenta los intentos fallidos de esa ruta, con el reloj `reloj_s`.
  std::function<bool(const std::string& nueva)> guardar_clave;
  FrenoIntentos freno_clave;
  // Modo manual de las cuatro salidas de siempre (GET y PUT /api/manual); el lazo lo mira en
  // cada ciclo. En RAM. PUT pide siempre `clave_actualizacion`, como POST /api/prueba.
  ModosManuales* manual = nullptr;
  // Luces a mano (GET y PUT /api/luces), por su posición entre las salidas añadidas, con el reloj
  // `reloj_s`. En RAM. PUT pide siempre `clave_actualizacion`.
  LucesAMano* luces_a_mano = nullptr;
  // El código del ESP-IDF del último fallo al escribir en la NVS (`ESP_FAIL`...), o vacío si
  // no lo hay o no se sabe: va en `detalles` de los 500 por no poder guardar.
  std::function<std::string()> error_nvs;
  // Caja fuera de servicio (GET y PUT /api/servicio); el lazo lo mira en cada ciclo. PUT
  // lo cambia solo si `guardar_fuera_de_servicio` (NVS) devuelve true: lo que se aplica y
  // lo que queda guardado para el siguiente arranque nunca difieren.
  bool* fuera_de_servicio = nullptr;
  std::function<bool(bool)> guardar_fuera_de_servicio;
  // Las muestras por minuto de las últimas 24 h (GET /api/historial); las añade el lazo.
  const Historial* historial = nullptr;
  // Los ids de las salidas añadidas de la composición del arranque, en su orden: las columnas
  // del historial detrás de las cuatro de siempre.
  std::vector<std::string> columnas_extra;
  // La composición del arranque declara el segundo sensor de clima: sus dos columnas, al final.
  bool historial_clima_2 = false;
  // Los últimos arranques de la placa (GET /api/registro); src/main.cpp lo carga de la
  // NVS y lo cierra al arrancar.
  const RegistroArranques* registro = nullptr;
  // Cambiar el nombre (PUT /api/nombre). `guardar_nombre` lo persiste en la NVS (false =
  // no se pudo y no se cambia nada); `anunciar_nombre` lo vuelve a anunciar por mDNS sin
  // tocar la WiFi y devuelve false si no ha podido, en cuyo caso es quien lo implementa
  // quien programa el reinicio que lo anuncia (la respuesta lo dice con `reinicio`).
  std::function<bool(const std::string&)> guardar_nombre;
  std::function<bool(const std::string&)> anunciar_nombre;
  // Fotografía del momento para /api/estado.
  std::function<Instantanea()> instantanea;
  // La ficha de la placa para GET /api/placa. Quien lo implementa puede escanear el bus
  // I2C al llamarlo (como mucho una vez por minuto): se llama desde el servidor web, nunca
  // desde el lazo de control.
  std::function<FichaPlaca()> placa;
  // Estado de la actualización por WiFi, para /api/info.
  InfoOta ota;
  // Token de las escrituras (PUT /api/consignas, PUT /api/ajustes, PUT /api/servicio,
  // PUT /api/nombre, PUT /api/hora, PUT /api/funciones, POST /api/calibracion/co2,
  // POST /api/rellenado/rearmar y POST y DELETE /api/pausa). Vacío = sin protección, como
  // de fábrica. Es la contraseña de actualización cuando la persona marca en el portal que también proteja la API
  // (token_escrituras). No sale en ninguna respuesta.
  std::string token;
};

// true si esa petición cambia algo en la estación y por tanto pide el token cuando lo hay.
// `POST /api/ota`, `POST /api/prueba`, `PUT /api/manual`, `PUT /api/luces`, `PUT /api/clave`,
// `PUT /api/calibracion/suelo`, `POST /api/calibracion/agua`,
// `POST /api/riego/desbloquear` y `POST /api/co2/desbloquear` no pasan por aquí: siempre piden la contraseña de actualización
// (ota.h y `Entorno::clave_actualizacion`).
bool es_escritura(const std::string& metodo, const std::string& ruta);

// El token que protege las escrituras: la contraseña de actualización si la protección
// está activada y hay contraseña; vacío (sin protección) en cualquier otro caso.
std::string token_escrituras(bool proteccion_activada, const std::string& clave_ota);

// Valor de `auth` en /api/info y en el TXT de mDNS: "token" o "ninguna".
const char* texto_auth(const std::string& token);

// true si la ruta pertenece a la API (/api o /api/...).
bool es_ruta_api(const std::string& ruta);

Respuesta atender(const Peticion& peticion, Entorno& entorno);

// Respuesta de error con la forma común de docs/api.md.
Respuesta respuesta_error(int codigo_http, const char* codigo, const std::string& mensaje,
                          const std::vector<DetalleError>& detalles = {});

}  // namespace setops
