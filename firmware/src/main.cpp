// Firmware de la estación setops: lee los sensores, controla los actuadores con el lazo
// de lib/setops_core (control.h), guarda las consignas y sirve la API de docs/api.md.
// El control no depende de la red ni de la web.
#include <Arduino.h>

#include <esp_attr.h>
#include <esp_mac.h>
#include <esp_rtc_time.h>
#include <esp_system.h>
#include <Update.h>
#include <esp_task_wdt.h>
#include <esp_timer.h>

#include "actualizador.h"
#include "almacen.h"
#include "api.h"
#include "arranques.h"
#include "bus_sensores.h"
#include "config.h"
#include "control.h"
#include "deposito.h"
#include "diagnostico.h"
#include "funciones.h"
#include "historial.h"
#include "hora.h"
#include "nombre.h"
#include "polaridad.h"
#include "red.h"
#include "salidas.h"
#include "servidor.h"
#include "sonda_sustrato.h"
#include "sondas_suelo.h"

#if __has_include("secrets.h")
#include "secrets.h"
#endif

// La traducción de setops_core usa los números de esp_reset_reason_t: si una versión del
// ESP-IDF los cambia, que no compile en vez de dar motivos equivocados.
static_assert(ESP_RST_POWERON == setops::causa_reinicio::ENCENDIDO, "esp_reset_reason_t");
static_assert(ESP_RST_SW == setops::causa_reinicio::SOFTWARE, "esp_reset_reason_t");
static_assert(ESP_RST_PANIC == setops::causa_reinicio::PANICO, "esp_reset_reason_t");
static_assert(ESP_RST_INT_WDT == setops::causa_reinicio::PERRO_INT, "esp_reset_reason_t");
static_assert(ESP_RST_TASK_WDT == setops::causa_reinicio::PERRO_TAREA, "esp_reset_reason_t");
static_assert(ESP_RST_WDT == setops::causa_reinicio::PERRO_OTRO, "esp_reset_reason_t");
static_assert(ESP_RST_BROWNOUT == setops::causa_reinicio::CAIDA_TENSION, "esp_reset_reason_t");
static_assert(ESP_RST_PWR_GLITCH == setops::causa_reinicio::PICO_TENSION, "esp_reset_reason_t");
static_assert(ESP_RST_CPU_LOCKUP == setops::causa_reinicio::CPU_BLOQUEADA, "esp_reset_reason_t");

// La copia de la hora en la memoria RTC: no se inicializa al arrancar (hora.h, HoraGuardada).
RTC_NOINIT_ATTR setops::HoraGuardada copia_hora;

namespace {

// Tiempo que hay que mantener pulsado BOOT para abrir el portal.
const uint32_t PULSACION_PORTAL_MS = 3000;
// Cada cuánto decide el lazo. Los tiempos del control van en segundos.
const uint32_t CICLO_CONTROL_MS = 250;
// Cada cuánto se guarda uptime_s en la NVS para saber, en el siguiente arranque, cuánto
// duró este. Una escritura por hora: la flash no se gasta en marcha normal.
const uint32_t PERIODO_UPTIME_S = 3600;
// Cada cuánto se renueva la copia de la hora en la memoria RTC (RAM: no gasta nada). Con ella
// fresca, lo que se suma al restaurarla es lo que tardó el reinicio.
const uint32_t PERIODO_COPIA_HORA_MS = 5000;

setops::Consignas consignas;
setops::Entorno entorno;
// Ajustes de la instalación. PUT /api/ajustes los cambia y el lazo los lee en cada ciclo:
// quitar el calentador lo apaga en el siguiente.
setops::Ajustes ajustes = setops::ajustes_de_fabrica();
// La composición guardada (GET y PUT /api/composicion). La de los pines es la del arranque,
// salidas::composicion(): un cambio se aplica reiniciando.
setops::Composicion composicion;
// La guardada en la NVS no se entendía al arrancar: van las cuatro de siempre en sus pines de
// fábrica y /api/estado lo cuenta en `fallos`.
bool composicion_invalida = false;
setops::LazoControl lazo;
// Hora de pared que pone la web (PUT /api/hora). En RAM, con su copia en la memoria RTC
// (`copia_hora`, fuera del espacio de nombres anónimo): tras un reinicio por software, un pánico
// o el perro guardián se restaura; tras un encendido o una caída de tensión no hay hora y la luz
// queda apagada hasta el siguiente sondeo.
setops::RelojPared hora;
uint32_t ultima_copia_hora_ms = 0;
// Parámetros de la luz, la recirculación, la bomba de rellenado y la potencia de cada ventilador
// añadido (GET y PUT /api/funciones).
// Se leen de la NVS en setup(); el lazo los lee en cada ciclo.
setops::Funciones funciones;
// Lo último que quedó guardado de la bomba de rellenado (clave `rell_bloq`): cuando el lazo
// dice otra cosa, se guarda antes de llevarlo a los pines.
uint8_t rellenado_guardado = 0;
// La composición del arranque tiene una bomba de rellenado montada.
bool hay_rellenado = false;
// Lo mismo del riego (clave `riego`), y si la composición del arranque lo tiene montado.
setops::RiegoGuardado riego_guardado;
bool hay_riego = false;
// Y de la válvula de CO2 (clave `co2`).
setops::Co2Guardado co2_guardado;
bool hay_co2 = false;
// Flotador de la bandeja, con el mismo antirrebote: cierra a masa en seco, así que su «sin agua»
// (contacto abierto) es agua en la bandeja o un cable suelto.
setops::NivelDeposito bandeja;
// Sensor de nivel del depósito (ajuste `deposito_sensor`): antirrebote del flotador. En
// RAM: tras un reinicio vale la primera lectura.
setops::NivelDeposito deposito;
// Pausa de mantenimiento (POST y DELETE /api/pausa). En RAM: un reinicio la termina.
setops::PausaMantenimiento pausa;
// Si el último ciclo del lazo fue con pausa: cuando cambia, el siguiente ciclo no espera.
bool lazo_en_pausa = false;
// Prueba de una salida (POST /api/prueba). En RAM: un reinicio la corta.
setops::PruebaSalidas prueba;
// Lo que la prueba mandaba en el último ciclo del lazo: cuando cambia, tampoco espera.
setops::Actuador lazo_prueba = setops::Actuador::Ninguno;
bool lazo_prueba_encendida = false;
// Modo manual de las cuatro salidas de siempre (PUT /api/manual). En RAM: un reinicio lo
// vuelve todo a `auto`.
setops::ModosManuales manual;
// Lo que valía en el último ciclo del lazo: cuando cambia, tampoco espera.
setops::ModosManuales lazo_manual;
// Luces encendidas o apagadas a mano un tiempo (PUT /api/luces). En RAM: un reinicio las devuelve a
// su horario. Y lo que valían en el último ciclo del lazo.
setops::LucesAMano luces_a_mano;
setops::LucesAMano lazo_luces;
bool lazo_luces_alguna = false;
// Caja fuera de servicio (PUT /api/servicio y el portal). Se lee de la NVS en setup(),
// antes del primer ciclo del lazo: un reinicio o una actualización no la reactivan.
bool fuera_de_servicio = false;
// Lo que valía en el último ciclo del lazo: cuando cambia, tampoco espera.
bool lazo_fuera_de_servicio = false;
// Una muestra por minuto de las últimas 24 h (GET /api/historial). En RAM y en memoria
// estática (33,8 KiB): un reinicio lo vacía.
setops::Historial historial;
setops::MinutoHistorial minuto_historial;
// Los dos puntos de cada sonda de humedad del suelo (GET y PUT /api/calibracion/suelo).
setops::CalibracionesSuelo calibraciones_suelo;
// Los últimos 16 arranques y el contador (GET /api/registro). Vive en la NVS; se carga y
// se cierra el arranque anterior en setup().
setops::RegistroArranques registro;
// Hora de marcha (uptime_s / PERIODO_UPTIME_S) del último uptime guardado.
uint32_t hora_uptime_guardada = 0;
uint32_t ultimo_control_ms = 0;
// Tiempo entre dos ciclos del lazo (lo normal, poco más de CICLO_CONTROL_MS). loop()
// comparte vuelta con el servidor web: un cliente lento lo alarga.
setops::MaximoVentana ciclos_control;
bool control_desde_loop = false;  // el primer ciclo de loop() no se mide: viene de setup()
const char* motivo_reinicio = setops::motivo_reinicio::OTRO;
uint32_t boton_desde_ms = 0;
bool boton_pulsado = false;

// Segundos desde el arranque. No usa millis(), que se desborda a los 49 días.
uint32_t uptime_s() { return static_cast<uint32_t>(esp_timer_get_time() / 1000000LL); }
// Milisegundos desde el arranque, del mismo reloj y en 64 bits: los tramos de una prueba
// de salida duran un segundo y con segundos enteros saldrían a medias.
uint64_t uptime_ms() { return static_cast<uint64_t>(esp_timer_get_time() / 1000LL); }

// Copia la hora a la memoria RTC con la lectura del reloj RTC, que sigue contando durante un
// reinicio (esp_timer vuelve a cero). Sin hora, la copia no vale.
void guardar_copia_hora() {
  copia_hora = setops::guardar_hora(hora, uptime_s(), esp_rtc_get_time_us());
  ultima_copia_hora_ms = millis();
}

// El id de la salida en esa posición de la composición del arranque; nullptr para Ninguno.
// Apunta a la composición de salidas::, que no cambia hasta el siguiente arranque.
const char* id_salida(setops::Actuador actuador) {
  int i = setops::indice_de(actuador);
  const setops::Composicion& montada = salidas::composicion();
  if (i < 0 || i >= montada.cuantas) return nullptr;
  return montada.salidas[i].id.c_str();
}

// Un ciclo del lazo con las lecturas del momento. Un sensor que no está bien (lectura
// fallida o vieja) no se usa.
// Lo que el SCD40 debe tener configurado según los ajustes en uso.
setops::ConfigScd40 config_scd40() {
  setops::ConfigScd40 config;
  config.altitud_m = ajustes.altitud_m;
  config.autocalibracion = ajustes.co2_autocalibracion;
  return config;
}

void controlar(uint32_t ahora_ms) {
  ultimo_control_ms = ahora_ms;
  setops::EntradasControl entradas;
  entradas.ahora_s = uptime_s();
  entradas.sht45_ok = bus_sensores::seguimiento_sht45().ok(entradas.ahora_s);
  // El lazo regula con la lectura ya corregida (ajustes `correccion_*`), la misma que
  // publica /api/estado. Si el sensor no está bien, `sht45_ok` sigue mandando.
  setops::LecturaSht45 sht45 = setops::corregir_sht45(bus_sensores::lectura_sht45(),
                                                      setops::correccion_sht45(ajustes));
  entradas.temperatura_c = sht45.temperatura_c;
  entradas.humedad_pct = sht45.humedad_pct;
  // Lo que la caja no lleva (composición del arranque): ni se conmuta ni se espera.
  const setops::Composicion& montada_lazo = salidas::composicion();
  entradas.scd40_instalado = montada_lazo.scd40_instalado;
  entradas.scd40_ok = entradas.scd40_instalado &&
                      bus_sensores::seguimiento_scd40().ok(entradas.ahora_s);
  entradas.co2_ppm = bus_sensores::lectura_scd40().co2_ppm;
  entradas.co2_autocalibracion = ajustes.co2_autocalibracion;
  entradas.atomizador_a_instalado = montada_lazo.salidas[0].instalada;
  entradas.atomizador_b_instalado = montada_lazo.salidas[1].instalada;
  entradas.ventilador_instalado = montada_lazo.salidas[setops::INDICE_VENTILADOR].instalada;
  // El calentador se puede quitar en marcha (PUT /api/ajustes); ponerlo, solo si su pin se
  // configuró al arrancar (si no, la placa se reinicia: guardar_ajustes).
  entradas.calentador_instalado = ajustes.calentador_instalado &&
                                  salidas::configurada(setops::INDICE_CALENTADOR);
  // Con la salida en relé no hay PWM: el estado dice el 100 % que gira de verdad.
  entradas.ventilador_potencia_pct =
      salidas::ventilador_regulable() ? ajustes.ventilador_potencia_pct : 100;
  entradas.autoajuste_rafaga = ajustes.atomizadores_autoajuste;
  // La ráfaga y el reposo de la niebla son de la caja: los mismos de día y de noche.
  entradas.atomizadores_rafaga_s = ajustes.atomizadores_rafaga_s;
  entradas.atomizadores_reposo_s = ajustes.atomizadores_reposo_s;
  entradas.en_pausa = pausa.activa(entradas.ahora_s);
  lazo_en_pausa = entradas.en_pausa;
  uint64_t ahora_prueba_ms = uptime_ms();
  entradas.prueba = prueba.actuador(ahora_prueba_ms);
  entradas.prueba_encendida = prueba.encendida(ahora_prueba_ms);
  lazo_prueba = entradas.prueba;
  lazo_prueba_encendida = entradas.prueba_encendida;
  entradas.fuera_de_servicio = fuera_de_servicio;
  lazo_fuera_de_servicio = fuera_de_servicio;
  entradas.manual = manual;
  lazo_manual = manual;
  entradas.luces_a_mano = luces_a_mano;
  lazo_luces = luces_a_mano;
  lazo_luces_alguna = luces_a_mano.alguna(entradas.ahora_s);
  // El flotador cierra a masa con agua: nivel bajo = hay agua. Cable roto = sin agua.
  deposito.actualizar(ajustes.deposito_sensor,
                      digitalRead(salidas::composicion().pin_deposito) == LOW,
                      entradas.ahora_s);
  entradas.sin_agua = deposito.sin_agua();
  entradas.deposito_sensor = deposito.instalado();
  entradas.agua_confirmada = deposito.agua_confirmada();
  const int pin_bandeja = salidas::composicion().pin_bandeja;
  bandeja.actualizar(pin_bandeja >= 0, pin_bandeja >= 0 && digitalRead(pin_bandeja) == LOW,
                     entradas.ahora_s);
  entradas.bandeja_con_agua = bandeja.sin_agua();
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) {
    entradas.suelo_ok[i] =
        sondas_suelo::sonda(i).humedad_pct(entradas.ahora_s, entradas.suelo_pct[i]);
  }
  entradas.utc_s = hora.epoch_s(entradas.ahora_s);
  entradas.dia_local = hora.dia_local(entradas.ahora_s);
  entradas.hora_valida = hora.valida();
  entradas.minuto_del_dia = hora.minuto_del_dia(entradas.ahora_s);
  entradas.segundo_del_minuto = hora.segundo_del_minuto(entradas.ahora_s);
  entradas.funciones = funciones;
  // El aire de fuera, si la caja lleva el segundo sensor de clima declarado como exterior y mide
  // bien: solo sirve para no ventilar por un máximo cuando no ayuda (aire_exterior.h).
  setops::LecturaSht45 aire_de_fuera;
  entradas.exterior_ok = bus_sensores::sensor_clima_2().aire_exterior(
      setops::correccion_clima_2(ajustes), entradas.ahora_s, aire_de_fuera);
  if (entradas.exterior_ok) {
    entradas.exterior_temperatura_c = aire_de_fuera.temperatura_c;
    entradas.exterior_humedad_pct = aire_de_fuera.humedad_pct;
  }
  // Y si lo lleva dentro de la caja: solo sirve para no nebulizar ni calentar cuando los dos
  // sensores no coinciden y el segundo no lo pide (desacuerdo.h).
  setops::LecturaSht45 segunda_de_la_caja;
  entradas.segundo_ok = bus_sensores::sensor_clima_2().aire_de_la_caja(
      setops::correccion_clima_2(ajustes), entradas.ahora_s, segunda_de_la_caja);
  if (entradas.segundo_ok) {
    entradas.segundo_temperatura_c = segunda_de_la_caja.temperatura_c;
    entradas.segundo_humedad_pct = segunda_de_la_caja.humedad_pct;
  }
  entradas.modelo_clima = salidas::composicion().modelo_clima;
  entradas.segundo_modelo = bus_sensores::sensor_clima_2().modelo();
  const setops::SalidasControl& salidas_lazo = lazo.actualizar(entradas, consignas);
  // La bomba de rellenado que empieza a llenar o se bloquea lo deja guardado antes de que
  // salidas::aplicar() lo lleve al pin: un reinicio a medio llenado la encuentra bloqueada.
  uint8_t rellenado_ahora = lazo.rellenado().guardado();
  if (rellenado_ahora != rellenado_guardado) {
    if (almacen::guardar_rellenado(rellenado_ahora)) {
      rellenado_guardado = rellenado_ahora;
    } else {
      Serial.println("[nvs] No se pudo guardar el estado de la bomba de rellenado");
    }
  }

  // El riego, igual: antes de encender queda guardada la dosis entera, y el bloqueo en cuanto lo hay.
  const setops::RiegoGuardado riego_ahora = lazo.riego().guardado();
  if (hay_riego && riego_ahora != riego_guardado) {
    if (almacen::guardar_riego(riego_ahora)) {
      riego_guardado = riego_ahora;
    } else {
      Serial.println("[nvs] No se pudo guardar el estado del riego");
    }
  }

  // La válvula de CO2, igual, pero si no se puede guardar no se abre: sin ello, un reinicio olvidaría
  // el bloqueo y lo gastado hoy.
  const setops::Co2Guardado co2_ahora = lazo.co2().guardado();
  if (hay_co2 && co2_ahora != co2_guardado) {
    if (almacen::guardar_co2(co2_ahora)) {
      co2_guardado = co2_ahora;
    } else {
      Serial.println("[nvs] No se pudo guardar el estado del CO2: válvula cerrada y bloqueada");
      lazo.co2_no_guardado(entradas.ahora_s);
    }
  }

  // Lo mismo que ha visto y decidido el lazo va haciendo la muestra del minuto.
  setops::ObservacionHistorial observacion;
  observacion.sht45_ok = entradas.sht45_ok;
  observacion.temperatura_c = entradas.temperatura_c;
  observacion.humedad_pct = entradas.humedad_pct;
  observacion.scd40_ok = entradas.scd40_ok;
  observacion.co2_ppm = entradas.co2_ppm;
  // El segundo sensor de clima va al historial tal cual, esté donde esté.
  const setops::SensorClima2& segundo = bus_sensores::sensor_clima_2();
  observacion.clima_2_ok = segundo.instalado() && segundo.seguimiento().ok(entradas.ahora_s);
  if (observacion.clima_2_ok) {
    const setops::LecturaSht45 segunda =
        setops::corregir_sht45(segundo.lectura(), setops::correccion_clima_2(ajustes));
    observacion.temperatura_2_c = segunda.temperatura_c;
    observacion.humedad_2_pct = segunda.humedad_pct;
  }
  observacion.atomizador_a = salidas_lazo.atomizador_a.encendido;
  observacion.atomizador_b = salidas_lazo.atomizador_b.encendido;
  observacion.ventilador = salidas_lazo.ventilador.encendido;
  observacion.calentador = salidas_lazo.calentador.encendido;
  for (int i = 0; i < salidas_lazo.cuantas_extras && i < setops::MAX_EXTRAS; i++) {
    observacion.extras[i] = salidas_lazo.extras[i].estado.instalado &&
                            salidas_lazo.extras[i].estado.encendido;
  }
  setops::MuestraHistorial muestra;
  if (minuto_historial.observar(ahora_prueba_ms, observacion, muestra)) historial.anadir(muestra);
}

// Reinicia la placa si loop() deja de dar vueltas: un firmware colgado no puede dejar
// un calentador o un atomizador encendido.
void iniciar_perro_guardian() {
  esp_task_wdt_config_t configuracion = {};
  configuracion.timeout_ms = PERRO_GUARDIAN_MS;
  configuracion.trigger_panic = true;
  if (esp_task_wdt_reconfigure(&configuracion) != ESP_OK) esp_task_wdt_init(&configuracion);
  enableLoopWDT();
}

setops::Instantanea instantanea() {
  setops::Instantanea foto;
  foto.nombre = entorno.identidad.nombre;
  foto.mac = entorno.identidad.mac;
  foto.version = entorno.identidad.version;
  foto.uptime_s = uptime_s();
  foto.wifi_conectada = red::conectada();
  foto.wifi_rssi_dbm = foto.wifi_conectada ? red::rssi_dbm() : 0;
  foto.sht45 = bus_sensores::seguimiento_sht45();
  foto.lectura_sht45 = bus_sensores::lectura_sht45();
  foto.modelo_clima = bus_sensores::lector_clima().modelo();
  foto.correccion_sht45 = setops::correccion_sht45(ajustes);
  foto.scd40 = bus_sensores::seguimiento_scd40();
  foto.lectura_scd40 = bus_sensores::lectura_scd40();
  foto.variante_scd4x = bus_sensores::variante_scd4x();
  foto.scd40_configurado = bus_sensores::scd40_configurado();
  foto.bus = bus_sensores::diagnostico_bus();
  const setops::Composicion& montada = salidas::composicion();
  foto.scd40_instalado = montada.scd40_instalado;
  foto.bus_pin_sda = montada.pin_sda;
  foto.bus_pin_scl = montada.pin_scl;
  foto.deposito_instalado = deposito.instalado();
  foto.deposito_sin_agua = deposito.sin_agua();
  foto.deposito_sin_agua_desde_s = deposito.sin_agua_desde_s();
  foto.sustrato_instalada = sonda_sustrato::sonda().instalada();
  foto.sustrato = sonda_sustrato::sonda().seguimiento();
  foto.sustrato_c = sonda_sustrato::sonda().temperatura_c();
  foto.correccion_sustrato_c = ajustes.correccion_sustrato_c;
  foto.bh1750_instalado = bus_sensores::sensor_bh1750().instalado();
  foto.bh1750_direccion = bus_sensores::sensor_bh1750().direccion();
  foto.bh1750 = bus_sensores::sensor_bh1750().seguimiento();
  foto.luz_lux = bus_sensores::sensor_bh1750().lux();
  const setops::SensorClima2& segundo = bus_sensores::sensor_clima_2();
  foto.clima_2.instalado = segundo.instalado();
  foto.clima_2.modelo = segundo.modelo();
  foto.clima_2.sitio = segundo.sitio();
  foto.clima_2_direccion = segundo.direccion();
  foto.seguimiento_clima_2 = segundo.seguimiento();
  foto.lectura_clima_2 = segundo.lectura();
  foto.correccion_clima_2 = setops::correccion_clima_2(ajustes);
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) foto.suelo[i] = sondas_suelo::sonda(i);
  for (int i = 0; i < setops::SONDAS_AGUA; i++) {
    foto.agua[i] = setops::foto_agua(bus_sensores::sonda_agua(i));
  }
  setops::volcar_actuadores(lazo.salidas(), foto);
  // Los pines y la polaridad que usan las salidas (los del arranque), no los que haya
  // pendientes de reinicio.
  setops::EstadoActuador* fijas[setops::SALIDAS_FIJAS] = {&foto.atomizador_a, &foto.atomizador_b,
                                                          &foto.ventilador, &foto.calentador};
  for (int i = 0; i < setops::SALIDAS_FIJAS; i++) {
    // Lo no instalado no tiene pin: el grupo `salida` no sale.
    fijas[i]->pin = fijas[i]->instalado ? montada.salidas[i].pin : -1;
    fijas[i]->activo_bajo = salidas::activa_bajo(i);
    fijas[i]->funcion = setops::id_funcion(setops::FUNCIONES_FIJAS[i]);
  }
  for (int i = 0; i < foto.cuantas_extras && i < setops::MAX_EXTRAS; i++) {
    int indice = setops::SALIDAS_FIJAS + i;
    if (indice >= montada.cuantas) break;
    foto.extras[i].estado.pin = montada.salidas[indice].pin;
    foto.extras[i].estado.activo_bajo = salidas::activa_bajo(indice);
  }
  // Hasta que un PUT /api/composicion la deje guardada (api.cpp).
  foto.composicion_invalida = entorno.composicion_invalida;
  foto.hora = hora;
  foto.ciclo_activo = funciones.ciclo.activo;
  foto.ciclo_noche = setops::tramo_en_vigor(funciones.ciclo, hora.valida(),
                                            hora.minuto_del_dia(foto.uptime_s)) ==
                     setops::Tramo::Noche;
  foto.ciclo_extra = setops::tramo_extra_en_vigor(funciones.ciclo, hora.valida(),
                                                  hora.minuto_del_dia(foto.uptime_s));
  foto.hay_rellenado = hay_rellenado;
  foto.rellenado = lazo.rellenado();
  foto.rellenado_pausa_s = static_cast<uint32_t>(funciones.rellenado.pausa_s);
  foto.hay_riego = hay_riego;
  foto.riego = lazo.riego();
  foto.riego_param = funciones.riego;
  foto.hay_co2 = hay_co2;
  foto.co2 = lazo.co2();
  foto.co2_param = funciones.co2;
  foto.co2_ventila = lazo.ventilando();
  foto.co2_activo = consignas.co2_minimo_ppm > 0 ||
                    (funciones.ciclo.activo && funciones.ciclo.noche.co2_minimo_ppm > 0);
  for (int i = 0; funciones.ciclo.activo && i < funciones.ciclo.cuantos_tramos; i++) {
    if (funciones.ciclo.tramos[i].consignas.co2_minimo_ppm > 0) foto.co2_activo = true;
  }
  foto.co2_autocalibracion = ajustes.co2_autocalibracion;
  foto.bandeja_instalada = bandeja.instalado();
  foto.bandeja_con_agua = bandeja.sin_agua();
  foto.bandeja_con_agua_desde_s = bandeja.sin_agua_desde_s();
  foto.ota = actualizador::info();
  foto.diagnostico.motivo_reinicio = motivo_reinicio;
  foto.diagnostico.memoria_libre_bytes = ESP.getFreeHeap();
  foto.diagnostico.memoria_minima_bytes = ESP.getMinFreeHeap();
  foto.diagnostico.hay_ciclo = ciclos_control.maximo(millis(), foto.diagnostico.ciclo_maximo_ms);
  foto.diagnostico.arranques = registro.arranques();
  foto.pausa_activa = pausa.activa(foto.uptime_s);
  foto.pausa_restante_s = pausa.restante_s(foto.uptime_s);
  uint64_t ahora_ms = uptime_ms();
  foto.prueba_actuador = id_salida(prueba.actuador(ahora_ms));
  foto.prueba_restante_s = prueba.restante_s(ahora_ms);
  foto.fuera_de_servicio = fuera_de_servicio;
  foto.manual = manual;
  foto.luces_a_mano = luces_a_mano;
  foto.autoajuste_activo = ajustes.atomizadores_autoajuste;
  foto.autoajuste_ganancia_pct_s = lazo.autoajuste().ganancia_pct_s();
  foto.autoajuste_aprendida = lazo.autoajuste().aprendida();
  foto.autoajuste_ciclos = lazo.autoajuste().ciclos();
  foto.autoajuste_rafaga_s = lazo.autoajuste().rafaga_s();
  return foto;
}

// La ficha de la placa (GET /api/placa). La pide el servidor web desde loop(), después
// del ciclo del lazo: el escaneo del bus I2C que puede lanzar no corre dentro de él.
setops::FichaPlaca ficha_placa() {
  setops::FichaPlaca ficha;
  ficha.ahora_s = uptime_s();
  ficha.chip.modelo = ESP.getChipModel();
  ficha.chip.revision = ESP.getChipRevision();
  ficha.chip.nucleos = ESP.getChipCores();
  ficha.chip.frecuencia_mhz = static_cast<int>(ESP.getCpuFreqMHz());
  ficha.chip.flash_bytes = ESP.getFlashChipSize();
  ficha.chip.particion = actualizador::info().particion;
  ficha.chip.sdk = ESP.getSdkVersion();

  ficha.red.conectada = red::conectada();
  ficha.red.mdns = red::nombre_mdns();
  if (ficha.red.conectada) {
    ficha.red.ip = red::ip();
    ficha.red.ssid = red::ssid_conectada();
    ficha.red.canal = red::canal();
    ficha.red.rssi_dbm = red::rssi_dbm();
  }
  red::seguimiento().rellenar(ficha.red);
  red::recuperacion().rellenar(ficha.red);

  const setops::Composicion& montada = salidas::composicion();
  ficha.i2c_pin_sda = montada.pin_sda;
  ficha.i2c_pin_scl = montada.pin_scl;
  ficha.i2c_frecuencia_hz = I2C_FRECUENCIA_HZ;
  ficha.hay_recuperaciones = true;
  ficha.i2c_recuperaciones = bus_sensores::diagnostico_bus().recuperaciones();
  ficha.escaneo = bus_sensores::escanear(ficha.ahora_s);

  ficha.sht45.responde = bus_sensores::seguimiento_sht45().ok(ficha.ahora_s);
  ficha.sht45.serie = bus_sensores::serie_sht45();
  const setops::LectorClima& clima = bus_sensores::lector_clima();
  ficha.modelo_clima = clima.modelo();
  ficha.sht45_direccion = clima.direccion();
  ficha.hay_presion = ficha.sht45.responde && clima.presion_hpa(ficha.presion_hpa);
  setops::rellenar_fallos(bus_sensores::seguimiento_sht45(), ficha.sht45);
  ficha.scd40.instalado = montada.scd40_instalado;
  ficha.scd40.responde =
      ficha.scd40.instalado && bus_sensores::seguimiento_scd40().ok(ficha.ahora_s);
  ficha.scd40.serie = bus_sensores::serie_scd40();
  ficha.variante_scd4x = bus_sensores::variante_scd4x();
  setops::rellenar_fallos(bus_sensores::seguimiento_scd40(), ficha.scd40);
  ficha.deposito.instalado = deposito.instalado();
  ficha.deposito.fallos = deposito.veces_sin_agua();
  ficha.deposito_pin = montada.pin_deposito;
  ficha.sustrato.instalado = sonda_sustrato::sonda().instalada();
  ficha.sustrato.detectado =
      sonda_sustrato::detectada() ? setops::Deteccion::Si : setops::Deteccion::No;
  ficha.sustrato.serie = sonda_sustrato::serie();
  setops::rellenar_fallos(sonda_sustrato::sonda().seguimiento(), ficha.sustrato);
  ficha.sustrato_pin = montada.pin_sustrato;
  const setops::SensorBh1750& luz = bus_sensores::sensor_bh1750();
  ficha.bh1750.instalado = luz.instalado();
  ficha.bh1750.responde = luz.seguimiento().ok(ficha.ahora_s);
  ficha.bh1750_direccion = luz.direccion();
  setops::rellenar_fallos(luz.seguimiento(), ficha.bh1750);
  const setops::SensorClima2& segundo = bus_sensores::sensor_clima_2();
  ficha.clima_2.instalado = segundo.instalado();
  ficha.clima_2.responde = segundo.seguimiento().ok(ficha.ahora_s);
  ficha.clima_2_modelo = segundo.modelo();
  ficha.clima_2_sitio = segundo.sitio();
  ficha.clima_2_direccion = segundo.direccion();
  setops::rellenar_fallos(segundo.seguimiento(), ficha.clima_2);
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) {
    const setops::SondaSuelo& suelo = sondas_suelo::sonda(i);
    ficha.suelo[i].instalado = suelo.instalada();
    ficha.suelo[i].detectado =
        suelo.seguimiento().ok(ficha.ahora_s) ? setops::Deteccion::Si : setops::Deteccion::No;
    setops::rellenar_fallos(suelo.seguimiento(), ficha.suelo[i]);
    ficha.suelo_pin[i] = montada.pin_suelo[i];
  }

  for (int i = 0; i < setops::SONDAS_AGUA; i++) {
    const setops::SondaAgua& agua = bus_sensores::sonda_agua(i);
    ficha.agua[i].instalado = agua.instalada();
    ficha.agua[i].responde = agua.seguimiento().ok(ficha.ahora_s);
    ficha.agua_direccion[i] = agua.direccion();
    ficha.agua_modelo[i] = agua.modelo();
    setops::rellenar_fallos(agua.seguimiento(), ficha.agua[i]);
  }

  ficha.bandeja.instalado = bandeja.instalado();
  ficha.bandeja.fallos = bandeja.veces_sin_agua();
  ficha.bandeja_pin = montada.pin_bandeja;

  // Los pines, la polaridad y el conmutador que usan las salidas (los del arranque), como en
  // /api/estado.
  auto rellenar = [&](int i, setops::SalidaPlaca& salida) {
    const setops::SalidaConfigurada& configurada = montada.salidas[i];
    salida.pin = configurada.pin;
    salida.activo_bajo = salidas::activa_bajo(i);
    salida.pwm = salidas::regulable(i, &salida.canal);
    salida.conmutador = setops::id_conmutador(configurada.conmutador);
    salida.funcion = setops::id_funcion(configurada.funcion);
    salida.instalado = i == setops::INDICE_CALENTADOR
                           ? ajustes.calentador_instalado && salidas::configurada(i)
                           : configurada.instalada;
  };
  rellenar(0, ficha.atomizador_a);
  rellenar(1, ficha.atomizador_b);
  rellenar(setops::INDICE_VENTILADOR, ficha.ventilador);
  rellenar(setops::INDICE_CALENTADOR, ficha.calentador);
  for (int i = setops::SALIDAS_FIJAS; i < montada.cuantas; i++) {
    setops::SalidaPlacaExtra extra;
    extra.id = montada.salidas[i].id;
    rellenar(i, extra.salida);
    ficha.extras.push_back(extra);
  }

  ficha.reservados.push_back({PIN_BOTON_PORTAL, setops::uso_pin::BOTON_BOOT});
  ficha.reservados.push_back({PIN_SERIE_TX, setops::uso_pin::SERIE_TX});
  ficha.reservados.push_back({PIN_LED_PLACA, setops::uso_pin::LED});
  ficha.reservados.push_back({PIN_SERIE_RX, setops::uso_pin::SERIE_RX});
  for (uint8_t pin = PIN_FLASH_PRIMERO; pin <= PIN_FLASH_ULTIMO; pin++) {
    ficha.reservados.push_back({pin, setops::uso_pin::FLASH});
  }
  // El contacto del botón de los atomizadores que lo llevan (`pin_pulso`).
  for (int i = 0; i < montada.cuantas; i++) {
    const setops::SalidaConfigurada& salida = montada.salidas[i];
    if (salida.funcion != setops::Funcion::Humedad || salida.pin_pulso < 0) continue;
    if (i < setops::SALIDAS_FIJAS && !salida.instalada) continue;
    ficha.reservados.push_back(
        {salida.pin_pulso, i == 0   ? std::string(setops::uso_pin::BOTON_ATOMIZADOR_A)
                           : i == 1 ? std::string(setops::uso_pin::BOTON_ATOMIZADOR_B)
                                    : setops::uso_pin::PREFIJO_BOTON + salida.id});
  }
  // Lo que queda libre para una salida nueva y lo que solo es de entrada.
  ficha.hay_pines = true;
  ficha.libres_salida = setops::pines_libres(setops::usos_pin(montada));
  ficha.solo_entrada = setops::pines_solo_entrada();
  ficha.hay_nvs = true;
  ficha.nvs = almacen::ficha_nvs();
  return ficha;
}

// Contraseña de la actualización por WiFi: la del portal (NVS) o, si no hay, la de
// secrets.h, salvo que se haya quitado a propósito (portal o PUT /api/clave): entonces la de
// secrets.h no vuelve. Vacía = OTA desactivado.
std::string clave_ota() {
  std::string fija;
#ifdef OTA_CLAVE
  if (setops::clave_ota_valida(OTA_CLAVE)) {
    fija = OTA_CLAVE;
  } else {
    Serial.println("[ota] OTA_CLAVE de secrets.h no vale (8 a 64 caracteres sin espacios)");
  }
#endif
  return setops::clave_ota_vigente(almacen::leer_clave_ota(), fija, almacen::clave_ota_quitada());
}

void atender_boton(uint32_t ahora_ms) {
  bool pulsado = digitalRead(PIN_BOTON_PORTAL) == LOW;
  if (!pulsado) {
    boton_pulsado = false;
    return;
  }
  if (!boton_pulsado) {
    boton_pulsado = true;
    boton_desde_ms = ahora_ms;
    return;
  }
  if (ahora_ms - boton_desde_ms >= PULSACION_PORTAL_MS && !red::portal_activo()) {
    Serial.println("[portal] Abierto con el botón BOOT");
    red::abrir_portal(true);
  }
}

// La ráfaga y el reposo de la niebla pasaron de las consignas a los ajustes en la 0.29.0
// (ajustes.h, migrar_rafaga()). Si las consignas guardadas aún los traían (las escribió un
// firmware anterior), se pasan a los ajustes y se reescriben las consignas sin ellos; los
// ajustes van primero: si no quedan escritos, las consignas tampoco se tocan y se migra otra
// vez en el siguiente arranque. En cualquier caso el reposo queda por debajo de las dos pausas.
void pasar_rafaga_a_ajustes(const setops::RafagaAntigua& antigua) {
  bool cambia = antigua.hay ? setops::migrar_rafaga(antigua, consignas, funciones.ciclo.noche, ajustes)
                            : setops::ajustar_reposo_a_pausas(consignas, funciones.ciclo.noche, ajustes);
  // Y por debajo de la pausa de cada tramo de más del ciclo.
  if (setops::ajustar_reposo_a_pausa(setops::pausa_minima_s(consignas, funciones.ciclo), ajustes)) {
    cambia = true;
  }
  if (cambia && !almacen::guardar_ajustes(ajustes)) {
    Serial.println("[nvs] No se pudieron guardar la ráfaga y el reposo de la niebla");
    return;
  }
  if (!antigua.hay) return;
  Serial.printf("[nvs] Ráfaga y reposo de la niebla en los ajustes: %d s y %d s\n",
                ajustes.atomizadores_rafaga_s, ajustes.atomizadores_reposo_s);
  if (!almacen::guardar_consignas(consignas)) {
    Serial.println("[nvs] No se pudieron reescribir las consignas sin la ráfaga");
  }
}

}  // namespace

// La tarea de loop() atiende también las peticiones HTTP, y una respuesta con el estado entero pasa de
// los 8 KB que trae Arduino: el 0.46.0 la desbordaba y la placa se reiniciaba con la primera consulta.
SET_LOOP_TASK_STACK_SIZE(16 * 1024);

void setup() {
  // Lo primero, la polaridad de las salidas (NVS) y los pines apagados con ella: nada más
  // se hace antes, ni abrir el puerto serie. Hasta aquí los pines siguen como los deja el
  // reset, en alta impedancia, y la etapa de potencia en reposo (docs/hardware.md).
  bool nvs_abierta = almacen::iniciar();
  // La composición se deduce, la primera vez, de la polaridad y de la potencia del
  // ventilador: hay que leer los ajustes antes de configurar los pines.
  uint8_t polaridad_arranque = almacen::leer_polaridad();
  setops::Ajustes ajustes_arranque = almacen::leer_ajustes();
  setops::ComposicionArranque composicion_arranque =
      almacen::leer_composicion(polaridad_arranque, ajustes_arranque.ventilador_potencia_pct,
                                ajustes_arranque.calentador_instalado);
  salidas::iniciar(polaridad_arranque, composicion_arranque.composicion);
  composicion_invalida = composicion_arranque.invalida;
  pinMode(PIN_BOTON_PORTAL, INPUT_PULLUP);
  // Se configura siempre, lleve o no flotador la caja: solo se lee con el ajuste activado.
  pinMode(salidas::composicion().pin_deposito, INPUT_PULLUP);
  if (salidas::composicion().pin_bandeja >= 0) {
    pinMode(salidas::composicion().pin_bandeja, INPUT_PULLUP);
  }
  // El bus de la sonda del sustrato, como entrada (solo se usa con el ajuste activado).
  sonda_sustrato::iniciar(salidas::composicion().pin_sustrato);

  Serial.begin(115200);
  Serial.println();
  Serial.println("[setops] Firmware " SETOPS_VERSION);
  motivo_reinicio = setops::texto_motivo_reinicio(static_cast<int>(esp_reset_reason()));
  Serial.printf("[setops] Motivo del reinicio: %s\n", motivo_reinicio);
  {
    setops::ResultadoRestaurar restaurada =
        setops::restaurar_hora(copia_hora, static_cast<int>(esp_reset_reason()),
                               esp_rtc_get_time_us(), uptime_s(), hora);
    Serial.printf("[hora] Hora de antes del reinicio: %s\n",
                  setops::texto_resultado_restaurar(restaurada));
    // Desde ya, la copia es la de este arranque (sin hora, una que no vale).
    guardar_copia_hora();
  }

  if (!nvs_abierta) {
    Serial.println("[nvs] No se pudo abrir el almacenamiento; se usan valores de fábrica");
  }
  Serial.printf("[salidas] Activas a nivel bajo: %s\n",
                setops::texto_polaridad(salidas::polaridad()).c_str());
  if (composicion_invalida) {
    Serial.println("[nvs] La composición guardada no vale: solo las cuatro salidas de siempre, "
                   "en sus pines de fábrica");
  }
  // Las salidas añadidas, al lazo, en el orden de la composición del arranque.
  {
    const setops::Composicion& montada = salidas::composicion();
    setops::ConfigExtraLazo extras[setops::MAX_EXTRAS];
    int cuantas = 0;
    for (int i = setops::SALIDAS_FIJAS; i < montada.cuantas && cuantas < setops::MAX_EXTRAS; i++) {
      extras[cuantas].id = montada.salidas[i].id;
      extras[cuantas].funcion = montada.salidas[i].funcion;
      extras[cuantas].instalada = montada.salidas[i].instalada;
      extras[cuantas].regulable = salidas::regulable(i);
      extras[cuantas].calienta = montada.salidas[i].calienta;
      extras[cuantas].compresor = montada.salidas[i].compresor;
      if (montada.salidas[i].funcion == setops::Funcion::Rellenado && montada.salidas[i].instalada) {
        hay_rellenado = true;
      }
      if (montada.salidas[i].funcion == setops::Funcion::Riego && montada.salidas[i].instalada) {
        hay_riego = true;
      }
      if (montada.salidas[i].funcion == setops::Funcion::Co2 && montada.salidas[i].instalada) {
        hay_co2 = true;
      }
      entorno.columnas_extra.push_back(montada.salidas[i].id);
      cuantas++;
    }
    lazo.configurar_extras(extras, cuantas);
    Serial.printf("[salidas] %d salidas añadidas\n", cuantas);
  }
  // Cierra el arranque anterior con el último uptime que guardó y apunta este. Luego el
  // uptime vuelve a 0: si este arranque cae antes de una hora, duró menos de una hora.
  registro = almacen::leer_registro();
  uint32_t uptime_anterior_s = 0;
  bool hay_uptime_anterior = almacen::leer_uptime(uptime_anterior_s);
  registro.arrancar(motivo_reinicio, hay_uptime_anterior, uptime_anterior_s);
  if (!almacen::guardar_registro(registro)) {
    Serial.println("[nvs] No se pudo guardar el registro de arranques");
  }
  almacen::guardar_uptime(0);
  Serial.printf("[setops] Arranque n.º %lu\n", static_cast<unsigned long>(registro.arranques()));
  setops::RafagaAntigua rafaga_antigua;
  consignas = almacen::leer_consignas(&rafaga_antigua);
  funciones = almacen::leer_funciones();
  // Cada ventilador añadido, con su potencia; la primera vez, la única que había para todos. Con
  // una composición que no se entiende no se toca: faltarían los suyos y se perdería la que tienen.
  if (!composicion_invalida &&
      setops::ajustar_potencias(salidas::composicion(), ajustes_arranque.ventilador_potencia_pct,
                                funciones) &&
      !almacen::guardar_funciones(funciones)) {
    Serial.println("[nvs] No se pudo guardar la potencia de cada ventilador");
  }
  // Cada luz, con su programación; la de una que ya no está se olvida.
  if (!composicion_invalida && setops::ajustar_luces(salidas::composicion(), funciones) &&
      !almacen::guardar_funciones(funciones)) {
    Serial.println("[nvs] No se pudo guardar la programación de cada luz");
  }
  // La bomba de rellenado bloqueada sigue bloqueada, y la que se quedó llenando se bloquea: lo
  // que quede de esto se guarda en el primer ciclo, antes de tocar ningún pin.
  rellenado_guardado = almacen::leer_rellenado();
  lazo.restaurar_rellenado(rellenado_guardado);
  if (lazo.rellenado().bloqueada()) {
    Serial.printf("[rellenado] Bomba bloqueada (%s): hay que rearmarla\n",
                  setops::id_causa_bloqueo(lazo.rellenado().causa()));
  }
  riego_guardado = almacen::leer_riego();
  lazo.restaurar_riego(riego_guardado, uptime_s());
  if (lazo.riego().bloqueada()) {
    Serial.printf("[riego] Bloqueado (%s): hay que quitar el bloqueo\n",
                  setops::id_causa_riego(lazo.riego().causa()));
  }
  co2_guardado = almacen::leer_co2();
  lazo.restaurar_co2(co2_guardado, uptime_s());
  if (lazo.co2().bloqueada()) {
    Serial.printf("[co2] Válvula bloqueada (%s): hay que quitar el bloqueo\n",
                  setops::id_causa_co2(lazo.co2().causa()));
  }
  ajustes = ajustes_arranque;
  pasar_rafaga_a_ajustes(rafaga_antigua);
  composicion = salidas::composicion();
  fuera_de_servicio = almacen::leer_fuera_de_servicio();
  if (fuera_de_servicio) Serial.println("[setops] Caja fuera de servicio: no se regula nada");
#ifdef OTA_CLAVE
  // La contraseña de actualización de secrets.h se guarda en la NVS la primera vez: así una
  // placa flasheada por USB con ella queda lista para actualizarse por WiFi con cualquier
  // binario posterior, también uno compilado sin secrets.h. La del portal sigue mandando:
  // si ya hay una guardada, no se toca. Y si se quitó a propósito (marca `ota_quitada`), no
  // vuelve: la caja entregada sin contraseña sigue sin ella aunque el binario la traiga.
  if (nvs_abierta && setops::toca_guardar_clave_fija(almacen::leer_clave_ota(), OTA_CLAVE,
                                                     almacen::clave_ota_quitada())) {
    if (almacen::guardar_clave_ota(OTA_CLAVE)) {
      Serial.println("[ota] Contraseña de actualización de secrets.h guardada en la placa");
    }
  }
#endif

  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  entorno.identidad.mac = setops::formatear_mac(mac);
  entorno.identidad.nombre = almacen::leer_nombre(setops::nombre_por_defecto(mac));
  entorno.identidad.version = SETOPS_VERSION;
  entorno.identidad.hardware = SETOPS_HARDWARE;
  entorno.consignas = &consignas;
  entorno.guardar = almacen::guardar_consignas;
  entorno.ajustes = &ajustes;
  // Una polaridad nueva no se lleva a los pines en marcha: se guarda y la placa se
  // reinicia, con todo apagado antes (loop()) y la nueva puesta desde el primer momento.
  entorno.guardar_ajustes = [](const setops::Ajustes& nuevos) {
    if (!almacen::guardar_ajustes(nuevos)) return false;
    if (nuevos.salidas_activas_bajo != salidas::polaridad()) servidor::programar_reinicio();
    // Un calentador que no estaba al arrancar no tiene el pin configurado: se instala
    // reiniciando, como una salida añadida.
    if (nuevos.calentador_instalado && !salidas::configurada(setops::INDICE_CALENTADOR)) {
      servidor::programar_reinicio();
    }
    return true;
  };
  entorno.composicion = &composicion;
  entorno.composicion_invalida = composicion_invalida;
  // Como la polaridad: no se lleva a los pines en marcha. Se guarda (primero la composición,
  // luego la polaridad; si la polaridad no queda escrita se deja la composición como estaba)
  // y, si difiere de la del arranque, la placa se reinicia con todo apagado antes.
  entorno.guardar_composicion = [](const setops::Composicion& nueva, uint8_t activas_bajo) {
    setops::Composicion anterior = composicion;
    if (!almacen::guardar_composicion(nueva)) return false;
    if (!almacen::guardar_polaridad(activas_bajo)) {
      almacen::guardar_composicion(anterior);
      return false;
    }
    if (nueva != salidas::composicion() || activas_bajo != salidas::polaridad()) {
      servidor::programar_reinicio();
    }
    return true;
  };
  // De cada salida de la composición guardada: instalada y si se regula ahora (buscada por
  // id en la del arranque; una recién añadida, pendiente de reinicio, aún no).
  entorno.salidas_composicion = [](const setops::Composicion& guardada,
                                   setops::SalidaComposicion* lista) {
    for (int i = 0; i < guardada.cuantas && i < setops::MAX_SALIDAS; i++) {
      int montada = setops::indice_salida(salidas::composicion(), guardada.salidas[i].id);
      lista[i].pwm = salidas::regulable(montada);
    }
  };
  entorno.hora = &hora;
  entorno.hora_puesta = guardar_copia_hora;
  entorno.funciones = &funciones;
  entorno.guardar_funciones = almacen::guardar_funciones;
  // Primero queda guardado que ya no está bloqueada; solo entonces se rearma.
  entorno.rearmar_rellenado = []() {
    if (!almacen::guardar_rellenado(0)) return false;
    rellenado_guardado = 0;
    lazo.rearmar_rellenado();
    Serial.println("[rellenado] Bomba rearmada");
    return true;
  };
  entorno.desbloquear_riego = []() {
    setops::RiegoGuardado sin_bloqueo = lazo.riego().guardado();
    sin_bloqueo.causa = setops::CausaRiego::Ninguna;
    sin_bloqueo.sin_subida = 0;
    if (!almacen::guardar_riego(sin_bloqueo)) return false;
    riego_guardado = sin_bloqueo;
    lazo.desbloquear_riego();
    Serial.println("[riego] Bloqueo quitado");
    return true;
  };
  entorno.desbloquear_co2 = []() {
    setops::Co2Guardado sin_bloqueo = lazo.co2().guardado();
    sin_bloqueo.causa = setops::CausaCo2::Ninguna;
    sin_bloqueo.sin_subida = 0;
    if (!almacen::guardar_co2(sin_bloqueo)) return false;
    co2_guardado = sin_bloqueo;
    lazo.desbloquear_co2();
    Serial.println("[co2] Bloqueo quitado");
    return true;
  };
  entorno.calibrar_co2 = [](int referencia_ppm) {
    return bus_sensores::recalibrar_co2(referencia_ppm, uptime_s());
  };
  calibraciones_suelo = almacen::leer_calibraciones_suelo();
  sondas_suelo::iniciar(salidas::composicion().pin_suelo);
  sondas_suelo::calibrar(calibraciones_suelo, uptime_s());
  entorno.calibraciones_suelo = &calibraciones_suelo;
  entorno.guardar_calibraciones_suelo = [](const setops::CalibracionesSuelo& nuevas) {
    if (!almacen::guardar_calibraciones_suelo(nuevas)) return false;
    sondas_suelo::calibrar(nuevas, uptime_s());
    return true;
  };
  entorno.calibrar_agua = [](const setops::PeticionCalibracionAgua& peticion) {
    return bus_sensores::calibrar_agua(peticion, uptime_s());
  };
  entorno.pausa = &pausa;
  entorno.reloj_s = uptime_s;
  entorno.prueba = &prueba;
  entorno.reloj_ms = uptime_ms;
  entorno.fuera_de_servicio = &fuera_de_servicio;
  entorno.guardar_fuera_de_servicio = almacen::guardar_fuera_de_servicio;
  entorno.manual = &manual;
  entorno.luces_a_mano = &luces_a_mano;
  entorno.error_nvs = almacen::codigo_ultimo_error;
  entorno.historial = &historial;
  entorno.historial_clima_2 = salidas::composicion().clima_2.instalado;
  entorno.registro = &registro;
  entorno.guardar_nombre = almacen::guardar_nombre;
  // PUT /api/nombre: mDNS se anuncia otra vez en marcha; si no arranca, se reinicia.
  entorno.anunciar_nombre = [](const std::string& nombre) {
    if (red::cambiar_nombre(nombre)) return true;
    servidor::programar_reinicio();
    return false;
  };
  entorno.instantanea = instantanea;
  entorno.placa = ficha_placa;
  Serial.printf("[setops] Estación «%s», MAC %s\n", entorno.identidad.nombre.c_str(),
                entorno.identidad.mac.c_str());

  std::string clave = clave_ota();
  // El token de las escrituras es esa misma contraseña, si el portal lo tiene activado.
  entorno.token = setops::token_escrituras(almacen::leer_api_protegida(), clave);
  Serial.println(entorno.token.empty() ? "[api] Escrituras sin token"
                                       : "[api] Las escrituras piden el token");
  // POST /api/prueba la pide siempre, con token o sin él.
  entorno.clave_actualizacion = clave;
  // PUT /api/clave: primero queda guardado y solo entonces cambia lo que está en marcha
  // (la subida de firmware y, si se quita, el `auth` de mDNS). Quitarla apaga también la
  // casilla del token: sin contraseña no protege nada, y así no vuelve sola con la siguiente.
  entorno.guardar_clave = [](const std::string& nueva) {
    if (nueva.empty()) {
      if (!almacen::quitar_clave_ota()) return false;
      almacen::guardar_api_protegida(false);
      red::cambiar_auth(setops::texto_auth(""));
    } else if (!almacen::guardar_clave_ota(nueva)) {
      return false;
    }
    actualizador::cambiar_clave(nueva);
    return true;
  };
  actualizador::iniciar(clave);
  entorno.ota = actualizador::info();

  bus_sensores::iniciar(uptime_s(), salidas::composicion().pin_sda,
                        salidas::composicion().pin_scl, salidas::composicion().scd40_instalado,
                        salidas::composicion().modelo_clima, salidas::composicion().clima_2);
  if (!salidas::composicion().scd40_instalado) Serial.println("[sensores] Caja sin SCD40");
  bus_sensores::configurar_scd40(config_scd40());
  // Primer ciclo, todavía sin lecturas: empieza la renovación de aire y nada más (fuera
  // de servicio, ni eso).
  controlar(millis());
  salidas::aplicar(lazo.salidas(), millis());
  red::iniciar(entorno.identidad.nombre, entorno.identidad.mac, setops::texto_auth(entorno.token));
  servidor::iniciar(&entorno);
  iniciar_perro_guardian();
}

void loop() {
  uint32_t ahora_ms = millis();
  // PUT /api/ajustes cambia `ajustes`; si toca al SCD40, el bus lo reconfigura solo.
  bus_sensores::configurar_scd40(config_scd40());
  bus_sensores::atender(ahora_ms, uptime_s());
  // La sonda del sustrato va aparte y después: solo informa, el lazo no la ve.
  sonda_sustrato::atender(ajustes.sonda_sustrato, ahora_ms, uptime_s());
  // Y las de humedad del suelo, igual.
  sondas_suelo::atender(ahora_ms, uptime_s());
  // Y las de pH y conductividad, compensadas con la del sustrato si está en el depósito.
  {
    const setops::SondaSustrato& sonda = sonda_sustrato::sonda();
    const bool en_el_agua = ajustes.sonda_en_deposito && sonda.instalada() &&
                            sonda.seguimiento().ok(uptime_s());
    bus_sensores::atender_agua(
        en_el_agua,
        en_el_agua ? setops::corregir_sustrato(sonda.temperatura_c(), ajustes.correccion_sustrato_c)
                   : 0,
        ahora_ms, uptime_s());
  }
  // Una pausa que empieza o termina (POST o DELETE /api/pausa en la vuelta anterior) se
  // aplica ya: las salidas y /api/estado no esperan al siguiente ciclo.
  bool cambia_la_pausa = pausa.activa(uptime_s()) != lazo_en_pausa;
  // Lo mismo una prueba de salida que empieza, termina o cambia de tramo.
  uint64_t ahora_prueba_ms = uptime_ms();
  bool cambia_la_prueba = prueba.actuador(ahora_prueba_ms) != lazo_prueba ||
                          prueba.encendida(ahora_prueba_ms) != lazo_prueba_encendida;
  // Y poner la caja fuera de servicio o reactivarla (PUT /api/servicio).
  bool cambia_el_servicio = fuera_de_servicio != lazo_fuera_de_servicio;
  // Y el modo manual de una salida (PUT /api/manual).
  bool cambia_el_manual = manual != lazo_manual;
  // Y las luces a mano, también cuando a la última se le acaba el tiempo.
  bool cambian_las_luces = luces_a_mano != lazo_luces ||
                           luces_a_mano.alguna(uptime_s()) != lazo_luces_alguna;
  if (ahora_ms - ultimo_control_ms >= CICLO_CONTROL_MS || cambia_la_pausa || cambia_la_prueba ||
      cambia_el_servicio || cambia_el_manual || cambian_las_luces) {
    if (control_desde_loop) ciclos_control.registrar(ahora_ms, ahora_ms - ultimo_control_ms);
    control_desde_loop = true;
    controlar(ahora_ms);
  }
  salidas::aplicar(lazo.salidas(), ahora_ms);
  // Último recurso tras mucho rato sin WiFi, y nunca en mitad de algo: ni con una pausa, una
  // prueba o el modo manual (que un reinicio devuelve a automático), ni con algo que caliente,
  // moje, enfríe, seque o dé gas encendido o esperando su pausa de seguridad.
  const bool puede_reiniciar = !pausa.activa(uptime_s()) && !prueba.activa(uptime_ms()) &&
                               !manual.alguna() && !luces_a_mano.alguna(uptime_s()) &&
                               !Update.isRunning() &&
                               setops::reinicio_seguro(lazo.salidas());
  if (red::atender(ahora_ms, puede_reiniciar)) {
    Serial.println("[red] Demasiado tiempo sin red: se reinicia la placa");
    servidor::programar_reinicio();
  }
  servidor::atender();
  atender_boton(ahora_ms);
  // Llegar aquí durante OTA_CONFIRMACION_S es la prueba de que un firmware recién
  // actualizado funciona: sensores, lazo, red y servidor han dado vueltas sin colgarse.
  actualizador::atender(uptime_s());
  entorno.ota = actualizador::info();

  // Una vez por hora, el uptime a la NVS: con él se cierra este arranque en el siguiente.
  uint32_t hora_de_marcha = uptime_s() / PERIODO_UPTIME_S;
  if (hora_de_marcha > hora_uptime_guardada) {
    hora_uptime_guardada = hora_de_marcha;
    almacen::guardar_uptime(uptime_s());
  }

  if (ahora_ms - ultima_copia_hora_ms >= PERIODO_COPIA_HORA_MS) guardar_copia_hora();

  if (servidor::reinicio_pendiente(ahora_ms)) {
    Serial.println("[setops] Configuración o firmware nuevos: reiniciando");
    salidas::apagar_todo();
    // Un reinicio pedido para la bomba de rellenado sabiendo que la para: no es un reinicio a
    // medio llenado y no la bloquea.
    if (rellenado_guardado == setops::RELLENADO_GUARDADO_LLENANDO) almacen::guardar_rellenado(0);
    // Un reinicio pedido sabe exactamente cuánto ha durado este arranque.
    almacen::guardar_uptime(uptime_s());
    // Y la hora, para que la luz siga con su horario tras el reinicio.
    guardar_copia_hora();
    delay(100);
    ESP.restart();
  }
  delay(2);
}
