// Fotografía de la estación y su JSON para /api/estado (docs/api.md).
#pragma once

#include <ArduinoJson.h>

#include <string>

#include "bus.h"
#include "clima.h"
#include "co2.h"
#include "diagnostico.h"
#include "funcion.h"
#include "hora.h"
#include "luces_a_mano.h"
#include "manual.h"
#include "rellenado.h"
#include "riego.h"
#include "sensores.h"
#include "agua.h"
#include "aire_exterior.h"
#include "desacuerdo.h"
#include "suelo.h"
#include "sustrato.h"
#include "vpd.h"

namespace setops {

// Motivos de `actuadores.<id>.motivo`.
namespace motivo {
constexpr const char* EN_CONSIGNA = "en_consigna";
// Su lazo está apagado en las consignas (`regular: false`): no enciende por él.
constexpr const char* SIN_REGULAR = "sin_regular";
constexpr const char* BAJO_CONSIGNA = "bajo_consigna";
constexpr const char* REPOSO = "reposo";  // atomizador esperando entre dos ráfagas
constexpr const char* RENOVACION = "renovacion";
constexpr const char* CO2_ALTO = "co2_alto";
// Extracción encendida porque la medida pasa de su máximo (`humedad.maxima_pct`,
// `temperatura.maxima_c`), y la recirculación mientras ventila por eso.
// También el deshumidificador, por la humedad, y el aparato de frío, por la temperatura.
constexpr const char* HUMEDAD_ALTA = "humedad_alta";
constexpr const char* TEMPERATURA_ALTA = "temperatura_alta";
// Extracción apagada porque solo se querría ventilar por un máximo y el aire de fuera no lo bajaría
// (aire_exterior.h): no es más seco, en humedad absoluta, o no es más fresco.
constexpr const char* EXTERIOR_NO_AYUDA = "exterior_no_ayuda";
// Atomizador o calentador apagado porque los dos sensores de clima de la caja no coinciden en su
// variable y el segundo no lo pide (desacuerdo.h). El principal sí lo pide: no es `en_consigna`.
constexpr const char* SENSORES_EN_DESACUERDO = "sensores_en_desacuerdo";
// Deshumidificador o aparato de frío apagado porque primero se intenta ventilando (secado.h, frio.h).
constexpr const char* VENTILANDO = "ventilando";
// Aparato de frío: encendido solo para cumplir el mínimo de su compresor; apagado porque hay un
// calentador encendido; y apagado por el suelo fijo de FRIO_SUELO_C.
constexpr const char* MINIMO_COMPRESOR = "minimo_compresor";
constexpr const char* CALENTANDO = "calentando";
constexpr const char* TEMPERATURA_MINIMA = "temperatura_minima";
constexpr const char* TIEMPO_MAXIMO = "tiempo_maximo";
constexpr const char* SIN_EFECTO = "sin_efecto";
// atomizador con el depósito vacío según el sensor de nivel (deposito.h)
constexpr const char* SIN_AGUA = "sin_agua";
constexpr const char* PAUSA = "pausa";  // pausa de mantenimiento (POST /api/pausa)
constexpr const char* PRUEBA = "prueba";  // prueba de la salida (POST /api/prueba)
constexpr const char* MANUAL = "manual";  // modo manual (PUT /api/manual)
// salida de calor a mano o en prueba apagada por el techo de temperatura (control.h)
constexpr const char* SOBRETEMPERATURA = "sobretemperatura";
// caja fuera de servicio (PUT /api/servicio)
constexpr const char* FUERA_DE_SERVICIO = "fuera_de_servicio";
constexpr const char* FALLO_SENSOR = "fallo_sensor";
constexpr const char* NO_INSTALADO = "no_instalado";
constexpr const char* SIN_CONTROL = "sin_control";
// Luz (funciones.h): encendida dentro de su horario, apagada fuera, y apagada porque la placa
// no tiene hora (PUT /api/hora).
constexpr const char* HORARIO = "horario";
constexpr const char* FUERA_DE_HORARIO = "fuera_de_horario";
constexpr const char* SIN_HORA = "sin_hora";
// Recirculación: su ciclo periódico, o mientras nebuliza algún atomizador. `niebla` es también el
// motivo del deshumidificador apagado porque nebuliza alguno.
constexpr const char* RECIRCULACION = "recirculacion";
constexpr const char* NIEBLA = "niebla";
// Recirculación siempre encendida (`recirculacion.continua` de /api/funciones).
constexpr const char* CONTINUA = "continua";
// Bomba de rellenado llenando el depósito (rellenado.h).
constexpr const char* RELLENANDO = "rellenando";
// Riego (riego.h): regando, sin sitio para otra dosis en el tope diario y con agua en la bandeja.
constexpr const char* REGANDO = "regando";
constexpr const char* TOPE_DIARIO = "tope_diario";
constexpr const char* BANDEJA_CON_AGUA = "bandeja_con_agua";
// Válvula de CO2 (co2.h): dosificando; y cerrada porque la luz está apagada, porque la medida no es
// de fiar o porque no hay una extracción que el lazo pueda usar. También usa `co2_alto` (por encima
// de su techo), `ventilando`, `reposo`, `tope_diario` y `sin_hora`.
constexpr const char* CO2_BAJO = "co2_bajo";
constexpr const char* SIN_LUZ = "sin_luz";
constexpr const char* LECTURA_DUDOSA = "lectura_dudosa";
constexpr const char* SIN_EXTRACCION = "sin_extraccion";
}  // namespace motivo

struct EstadoActuador {
  bool instalado = true;
  bool encendido = false;
  const char* motivo = motivo::SIN_CONTROL;
  uint32_t encendido_s = 0;
  uint32_t bloqueo_restante_s = 0;
  // Agotó varias veces su tiempo máximo sin mover su variable (control.h). Sale en
  // `fallos` de /api/estado desde `sin_efecto_desde_s` hasta que vuelva a tener efecto.
  bool sin_efecto = false;
  uint32_t sin_efecto_desde_s = 0;
  // Su salida en la placa, para el grupo `salida` de /api/estado: el GPIO y si se activa
  // a nivel bajo. Lo pone quien conoce los pines (src/main.cpp); con -1 el grupo no sale.
  int pin = -1;
  bool activo_bajo = false;
  // Su función (funcion.h, `id_funcion`) para `actuadores.<id>.funcion`. Lo pone quien conoce
  // la composición (src/main.cpp); con nullptr no sale.
  const char* funcion = nullptr;
};

// Un máximo de las consignas que lo que lo baja (hoy, ventilar) no consigue cumplir: va en
// `fallos` con `sensor: "humedad_maxima"` o `"temperatura_maxima"`. Es de la variable y no de una
// salida: lo comparten todos los ventiladores de extracción.
struct EstadoMaximo {
  bool sin_efecto = false;
  uint32_t sin_efecto_desde_s = 0;
};

// Una salida añadida (`PUT /api/composicion`): su id, su función, su estado y, si es de
// extracción, la potencia a la que gira. El lazo las decide (control.h) y /api/estado las
// cuenta detrás de las cuatro de siempre, en el orden de la composición.
struct ActuadorExtra {
  // Apunta a un texto que vive tanto como la composición del arranque (src/salidas.cpp) o el
  // lazo; nunca se libera mientras la placa está en marcha.
  const char* id = nullptr;
  Funcion funcion = Funcion::Humedad;
  EstadoActuador estado;
  // Los ventiladores y la luz: a qué potencia (o brillo) va; 0 apagada.
  int potencia_pct = 0;
  // Solo la luz: si está declarada como que calienta (composicion.h) y si está apagada por
  // temperatura alta cuando le tocaba estar encendida, y desde cuándo. Sale en `fallos`.
  bool calienta = false;
  bool corte = false;
  uint32_t corte_desde_s = 0;
};

// Lo que /api/info y /api/estado cuentan de la actualización por WiFi (`POST /api/ota`).
// Nunca la contraseña.
struct InfoOta {
  bool habilitado = false;  // hay contraseña de actualización
  std::string particion;    // partición de aplicación en marcha: "app0" o "app1"
  // false mientras un firmware recién llegado por OTA está a prueba: si se reinicia
  // antes de confirmarse, vuelve el anterior.
  bool confirmado = true;
};

struct Instantanea {
  std::string nombre;
  std::string mac;  // como en /api/info: mayúsculas separada por `:`
  std::string version;
  uint32_t uptime_s = 0;
  bool wifi_conectada = false;
  int wifi_rssi_dbm = 0;

  SeguimientoSensor sht45;
  // Lo que mide el SHT45, sin corregir, y la corrección de calibración de los ajustes en
  // uso. /api/estado publica la lectura corregida (corregir_sht45) y, aparte, la medida.
  LecturaSht45 lectura_sht45;
  // Qué modelo es (clima.h): solo cambia el texto de sus fallos.
  ModeloClima modelo_clima = ModeloClima::Sht45;
  CorreccionSht45 correccion_sht45;
  SeguimientoSensor scd40;
  LecturaScd40 lectura_scd40;
  // Qué SCD4x dice que es; sin saberlo, los textos dicen «SCD40».
  VarianteScd4x variante_scd4x = VarianteScd4x::Desconocida;
  // El SCD40 aceptó la altitud y la autocalibración de los ajustes en uso.
  bool scd40_configurado = false;
  // La caja lleva SCD40 (composicion.h). Sin él, `sensores.scd40` sale con `instalado: false`
  // y todo a null, y no hay fallo `scd40`.
  bool scd40_instalado = true;
  // Último diagnóstico de las líneas del bus I2C (bus.h) y los GPIO de cada una, para el
  // mensaje. Los pone quien conoce los pines (src/main.cpp).
  DiagnosticoBus bus;
  int bus_pin_sda = -1;
  int bus_pin_scl = -1;

  // Sensor de nivel del depósito (deposito.h): si la caja lo lleva (ajuste
  // `deposito_sensor`) y, ya filtrado, si falta el agua y desde cuándo.
  bool deposito_instalado = false;
  bool deposito_sin_agua = false;
  uint32_t deposito_sin_agua_desde_s = 0;

  // Sonda de temperatura del sustrato (sustrato.h): si la caja la lleva (ajuste
  // `sonda_sustrato`), su seguimiento y su última lectura válida, sin corregir. Solo
  // informa. /api/estado publica la lectura con `correccion_sustrato_c` sumada
  // (corregir_sustrato) y, aparte, la medida.
  bool sustrato_instalada = false;
  SeguimientoSensor sustrato;
  double sustrato_c = 0;
  double correccion_sustrato_c = 0;

  // Sensor de luz (bh1750.h): si ha contestado desde el arranque, su dirección, su seguimiento
  // y su última lectura válida. Solo informa.
  bool bh1750_instalado = false;
  uint8_t bh1750_direccion = 0;
  SeguimientoSensor bh1750;
  double luz_lux = 0;

  // El segundo sensor de temperatura y humedad (clima_2.h), si la composición del arranque lo
  // declara: su modelo y su sitio, donde contesta, su seguimiento, su última lectura válida sin
  // corregir y su corrección de calibración. Al lazo le llega el de sitio `exterior` para no
  // ventilar por un máximo (aire_exterior.h) y el de sitio `caja` para no nebulizar ni calentar si
  // no coincide con el principal (desacuerdo.h).
  SegundoClima clima_2;
  uint8_t clima_2_direccion = 0;
  SeguimientoSensor seguimiento_clima_2;
  LecturaSht45 lectura_clima_2;
  CorreccionSht45 correccion_clima_2;

  // Sondas de humedad del suelo (suelo.h), con su calibración. Solo informan.
  SondaSuelo suelo[MAX_SONDAS_SUELO];

  // Sondas de pH y de conductividad del agua (agua.h), en el orden de IDS_SONDAS_AGUA. Solo informan.
  FotoAgua agua[SONDAS_AGUA];

  EstadoActuador atomizador_a;
  EstadoActuador atomizador_b;
  EstadoActuador ventilador;
  int ventilador_potencia_pct = 0;
  EstadoActuador calentador;
  // Las salidas añadidas, en el orden de la composición del arranque: la de la posición
  // SALIDAS_FIJAS + i va en extras[i].
  int cuantas_extras = 0;
  ActuadorExtra extras[MAX_EXTRAS];

  EstadoMaximo humedad_maxima;
  EstadoMaximo temperatura_maxima;
  // La humedad objetivo en vigor y de dónde sale (vpd.h): el grupo `humedad_objetivo`.
  ObjetivoHumedad humedad_objetivo;
  // Lo que el lazo ha comparado con el aire de fuera (aire_exterior.h): el grupo `aire_exterior`,
  // que solo sale con el segundo sensor de clima declarado con sitio `exterior`.
  EstadoExterior aire_exterior;
  // Lo que el lazo ha comparado entre los dos sensores de clima de la caja (desacuerdo.h): el grupo
  // `desacuerdo_clima`, que solo sale con el segundo declarado con sitio `caja`.
  EstadoDesacuerdo desacuerdo_clima;

  // La composición guardada en la NVS no se entendía al arrancar: van las cuatro de siempre
  // con los pines de fábrica, ninguna añadida, y `fallos` lo dice (`sensor: "composicion"`).
  bool composicion_invalida = false;

  // Hora de pared que puso la web (PUT /api/hora): el grupo `hora` y, si hay una luz montada
  // y no hay hora, el fallo `hora`.
  RelojPared hora;
  // La bomba de rellenado, si la composición tiene una salida de rellenado: el grupo
  // `rellenado` y sus fallos. `rellenado_pausa_s` es `rellenado.pausa_s` de /api/funciones.
  bool hay_rellenado = false;
  BombaRellenado rellenado;
  uint32_t rellenado_pausa_s = 0;
  // El riego, si la composición tiene una salida de riego montada: el grupo `riego` y sus fallos,
  // con sus parámetros de /api/funciones.
  bool hay_riego = false;
  BombaRiego riego;
  ParamRiego riego_param;
  // La válvula de CO2, si la composición tiene una montada: el grupo `co2` y sus fallos. `co2_ventila`,
  // si se está extrayendo o toca renovar; `co2_activo`, si alguna consigna (de día o de noche) tiene CO2 mínimo.
  bool hay_co2 = false;
  DosificadorCo2 co2;
  ParamCo2 co2_param;
  bool co2_ventila = false;
  bool co2_activo = false;
  bool co2_autocalibracion = false;
  // Flotador de la bandeja (`sensores.bandeja` de /api/composicion), ya filtrado.
  bool bandeja_instalada = false;
  bool bandeja_con_agua = false;
  uint32_t bandeja_con_agua_desde_s = 0;

  // Ciclo día y noche de las consignas (funciones.h): el grupo `ciclo`. `ciclo_noche`, si el
  // lazo regula con las de noche; con el ciclo activo y sin hora de pared regula con las de día
  // y el grupo lo dice (`sin_hora`).
  bool ciclo_activo = false;
  bool ciclo_noche = false;
  // El tramo de más del ciclo con el que regula el lazo (su índice en `ciclo.tramos` de
  // /api/funciones), o -1 si regula con las de día o las de noche: el campo `ciclo.extra`.
  int ciclo_extra = -1;

  InfoOta ota;
  Diagnostico diagnostico;

  // Pausa de mantenimiento en curso y lo que le queda (control.h).
  bool pausa_activa = false;
  uint32_t pausa_restante_s = 0;

  // Prueba de una salida en curso (prueba.h): el id del actuador, o nullptr si no hay.
  const char* prueba_actuador = nullptr;
  uint32_t prueba_restante_s = 0;

  // Caja fuera de servicio (`PUT /api/servicio`): no regula nada hasta que se reactive.
  bool fuera_de_servicio = false;

  // Modo manual de las cuatro de siempre (manual.h, `PUT /api/manual`): el grupo `manual`.
  ModosManuales manual;
  // Luces a mano (luces_a_mano.h, `PUT /api/luces`), por su posición en `extras`: el grupo
  // `luces_a_mano`, que solo sale si la caja lleva alguna luz.
  LucesAMano luces_a_mano;

  // Autoajuste de la ráfaga de niebla (autoajuste.h): el grupo `autoajuste`.
  bool autoajuste_activo = false;
  double autoajuste_ganancia_pct_s = 0;
  bool autoajuste_aprendida = false;
  uint32_t autoajuste_ciclos = 0;
  uint32_t autoajuste_rafaga_s = 0;
};

// Actuador apagado sin lazo de control (como en la versión 0.1.0), o porque la caja
// no lleva esa pieza.
EstadoActuador actuador_sin_control(bool instalado);

void ota_a_json(const InfoOta& ota, JsonObject destino);
// `{"activa": ..., "restante_s": ...}`: el grupo `pausa` de /api/estado y la respuesta de
// POST y DELETE /api/pausa. Sin pausa, `restante_s` es 0.
void pausa_a_json(bool activa, uint32_t restante_s, JsonObject destino);
// `{"activa": ..., "actuador": ..., "restante_s": ...}`: el grupo `prueba` de /api/estado y
// la respuesta de POST /api/prueba. Sin prueba (`actuador` nullptr), `null` y 0.
void prueba_a_json(const char* actuador, uint32_t restante_s, JsonObject destino);
// `{"fuera_de_servicio": ...}`: la respuesta de GET y PUT /api/servicio.
void servicio_a_json(bool fuera_de_servicio, JsonObject destino);
// `{"atomizador_a": "auto", ...}`: el grupo `manual` de /api/estado y la respuesta de GET y
// PUT /api/manual.
void manual_a_json(const ModosManuales& modos, JsonObject destino);
// `{"luz_azul": {"modo": "encendido", "restante_s": 873, "brillo_pct": 100}, ...}`, una por luz
// instalada: el grupo `luces_a_mano` de /api/estado y la respuesta de GET y PUT /api/luces.
void luces_a_mano_a_json(const Instantanea& estado, JsonObject destino);
void diagnostico_a_json(const Diagnostico& diagnostico, JsonObject destino);
void estado_a_json(const Instantanea& estado, JsonObject destino);
std::string serializar_estado(const Instantanea& estado);

}  // namespace setops
