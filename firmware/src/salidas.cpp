#include "salidas.h"

#include <Arduino.h>

#include <esp_timer.h>

#include <atomic>

#include "atomizador.h"
#include "co2.h"
#include "config.h"
#include "polaridad.h"
#include "ventilador.h"

namespace salidas {

namespace {

// Se fijan en iniciar() y no cambian hasta el siguiente arranque.
uint8_t activas_bajo = 0;
setops::Composicion composicion_arranque;

// Lo de cada salida, en la posición de la composición.
struct EstadoSalida {
  bool configurada = false;  // su pin es una salida apagada
  bool bajo = false;         // se activa a nivel bajo
  setops::SecuenciaAtomizador secuencia;  // solo humedad con `pin_pulso`
  bool pwm = false;          // el PWM está configurado; si no, la salida es digital
  int canal = -1;
  setops::ArranqueVentilador arranque;
  uint32_t cuentas = 0;      // lo último escrito en el PWM
};
EstadoSalida estados[setops::MAX_SALIDAS];

// El nivel que corresponde en el pin; los de pulso son siempre activos a nivel alto.
void escribir(int pin, bool encendido, bool bajo) {
  if (pin < 0) return;
  digitalWrite(pin, setops::nivel_alto(encendido, bajo) ? HIGH : LOW);
}

// El nivel se fija antes de pasar el pin a salida para que no haya un pico al arrancar.
void salida_apagada(int pin, bool bajo) {
  escribir(pin, false, bajo);
  pinMode(pin, OUTPUT);
  escribir(pin, false, bajo);
}

// La válvula del CO2 la cierra también un temporizador al cumplir el pulso máximo, por si loop() se
// atasca atendiendo la red con ella abierta. Hasta que el lazo la pida cerrada no se vuelve a abrir.
esp_timer_handle_t cierre_co2 = nullptr;
std::atomic<bool> co2_cortado{false};
bool co2_abierto = false;

void escribir_co2(int i, bool abrir) {
  const int pin = composicion_arranque.salidas[i].pin;
  if (abrir && !co2_abierto) {
    co2_cortado = false;
    // Sin temporizador no se abre.
    abrir = cierre_co2 != nullptr &&
            esp_timer_start_once(cierre_co2, setops::CO2_PULSO_MAXIMO_S * 1000000ULL) == ESP_OK;
  } else if (!abrir && co2_abierto) {
    esp_timer_stop(cierre_co2);
  }
  co2_abierto = abrir;
  escribir(pin, abrir && !co2_cortado, estados[i].bajo);
}

void cerrar_co2(void* indice) {
  const int i = static_cast<int>(reinterpret_cast<intptr_t>(indice));
  co2_cortado = true;
  escribir(composicion_arranque.salidas[i].pin, false, estados[i].bajo);
}

void escribir_salida(int i, bool encendido, int potencia_pct, uint32_t ahora_ms) {
  EstadoSalida& estado = estados[i];
  if (!estado.configurada) return;
  const setops::SalidaConfigurada& salida = composicion_arranque.salidas[i];
  if (salida.funcion == setops::Funcion::Humedad) {
    setops::SenalesAtomizador senales = estado.secuencia.actualizar(encendido, ahora_ms);
    escribir(salida.pin, senales.alimentacion, estado.bajo);
    if (salida.pin_pulso >= 0) escribir(salida.pin_pulso, senales.boton, false);
    return;
  }
  if (salida.funcion == setops::Funcion::Co2) {
    escribir_co2(i, encendido);
    return;
  }
  if (!estado.pwm) {
    escribir(salida.pin, encendido, estado.bajo);
    return;
  }
  // El golpe de arranque a plena tensión es para los motores: una luz va directa a su brillo.
  int ciclo = salida.funcion == setops::Funcion::Luz
                  ? (encendido ? potencia_pct : 0)
                  : estado.arranque.actualizar(encendido, ahora_ms, potencia_pct);
  // Con 0 y con 100 % no hay pulsos: la salida queda fija, como una digital.
  uint32_t cuentas = setops::cuentas_pwm(ciclo, VENTILADOR_PWM_BITS);
  // Solo se toca el periférico cuando cambia: esto corre en cada vuelta de loop().
  if (cuentas == estado.cuentas) return;
  if (ledcWrite(salida.pin, cuentas)) estado.cuentas = cuentas;
}

}  // namespace

void iniciar(uint8_t polaridad_guardada, const setops::Composicion& composicion) {
  activas_bajo = polaridad_guardada & setops::SALIDAS_TODAS;
  composicion_arranque = composicion;
  const int cuantas = composicion.cuantas;
  // Primero, el pin de cada salida apagado: en la de fábrica, 25, 26, 27 y 33 como siempre.
  for (int i = 0; i < cuantas; i++) {
    EstadoSalida& estado = estados[i];
    estado.bajo = setops::salida_activa_bajo(composicion, activas_bajo, i);
    // Una de las cuatro de siempre que la caja no lleva no toca su pin: se queda como lo deja
    // el reset (alta impedancia) y libre para otra cosa. Nunca se escribe en él.
    if (i < setops::SALIDAS_FIJAS && !composicion.salidas[i].instalada) continue;
    salida_apagada(composicion.salidas[i].pin, estado.bajo);
    estado.configurada = true;
    if (composicion.salidas[i].funcion == setops::Funcion::Co2 && cierre_co2 == nullptr) {
      esp_timer_create_args_t cierre = {};
      cierre.callback = cerrar_co2;
      cierre.arg = reinterpret_cast<void*>(static_cast<intptr_t>(i));
      cierre.name = "cierre_co2";
      if (esp_timer_create(&cierre, &cierre_co2) != ESP_OK) cierre_co2 = nullptr;
    }
  }
  // Los pulsos de los atomizadores que lo llevan (activos a nivel alto).
  for (int i = 0; i < cuantas; i++) {
    const setops::SalidaConfigurada& salida = composicion.salidas[i];
    bool por_pulso = estados[i].configurada && salida.funcion == setops::Funcion::Humedad &&
                     salida.pin_pulso >= 0;
    estados[i].secuencia =
        setops::SecuenciaAtomizador(por_pulso, ATOMIZADOR_ESPERA_MS, ATOMIZADOR_PULSO_MS);
    if (por_pulso) salida_apagada(salida.pin_pulso, false);
  }
  // El pin ya está apagado; el PWM lo toma con el ciclo de trabajo a 0. Solo los ventiladores y
  // las luces que lo piden y con un MOSFET activo a nivel alto: un relé (activo a nivel alto o bajo), un SSR
  // o una salida sin declarar se quedan en digital, todo o nada. Los canales, en orden desde
  // el del ventilador de siempre; si no quedan, digital.
  int canal = VENTILADOR_PWM_CANAL;
  for (int i = 0; i < cuantas; i++) {
    if (!setops::salida_con_pwm(composicion, activas_bajo, i)) continue;
    if (canal >= VENTILADOR_PWM_CANAL + setops::MAX_PWM) break;
    int pin = composicion.salidas[i].pin;
    EstadoSalida& estado = estados[i];
    estado.pwm = ledcAttachChannel(pin, VENTILADOR_PWM_HZ, VENTILADOR_PWM_BITS, canal);
    if (estado.pwm) {
      estado.canal = canal;
      ledcWrite(pin, 0);
    } else {
      // Sin PWM sigue siendo una salida digital apagada.
      salida_apagada(pin, estado.bajo);
    }
    canal++;
  }
}

uint8_t polaridad() { return activas_bajo; }

const setops::Composicion& composicion() { return composicion_arranque; }

bool activa_bajo(int i) {
  return i >= 0 && i < composicion_arranque.cuantas && estados[i].bajo;
}

bool regulable(int i, int* canal) {
  if (i < 0 || i >= composicion_arranque.cuantas || !estados[i].pwm) return false;
  if (canal != nullptr) *canal = estados[i].canal;
  return true;
}

bool ventilador_regulable() { return regulable(setops::INDICE_VENTILADOR); }

bool configurada(int i) {
  return i >= 0 && i < composicion_arranque.cuantas && estados[i].configurada;
}

void apagar_todo() { aplicar(setops::SalidasControl(), 0); }

void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms) {
  escribir_salida(0, decision.atomizador_a.instalado && decision.atomizador_a.encendido, 0,
                  ahora_ms);
  escribir_salida(1, decision.atomizador_b.instalado && decision.atomizador_b.encendido, 0,
                  ahora_ms);
  escribir_salida(setops::INDICE_VENTILADOR,
                  decision.ventilador.instalado && decision.ventilador.encendido,
                  decision.ventilador_potencia_pct, ahora_ms);
  escribir_salida(setops::INDICE_CALENTADOR,
                  decision.calentador.instalado && decision.calentador.encendido, 0, ahora_ms);
  for (int i = setops::SALIDAS_FIJAS; i < composicion_arranque.cuantas; i++) {
    const setops::ActuadorExtra& extra = decision.extras[i - setops::SALIDAS_FIJAS];
    // Lo que el lazo no conoce (sin configurar) o no está montado va apagado.
    bool encendido = i - setops::SALIDAS_FIJAS < decision.cuantas_extras &&
                     extra.estado.instalado && extra.estado.encendido;
    escribir_salida(i, encendido, extra.potencia_pct, ahora_ms);
  }
}

}  // namespace salidas
