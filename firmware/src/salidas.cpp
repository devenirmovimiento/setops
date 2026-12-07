#include "salidas.h"

#include <Arduino.h>

#include "atomizador.h"
#include "config.h"
#include "polaridad.h"
#include "ventilador.h"

namespace salidas {

namespace {

setops::SecuenciaAtomizador atomizador_a(ATOMIZADOR_POR_PULSO, ATOMIZADOR_ESPERA_MS,
                                         ATOMIZADOR_PULSO_MS);
setops::SecuenciaAtomizador atomizador_b(ATOMIZADOR_POR_PULSO, ATOMIZADOR_ESPERA_MS,
                                         ATOMIZADOR_PULSO_MS);

// Salidas que se activan con el pin a nivel bajo (ajuste `salidas_activas_bajo`). Se fija
// en iniciar() y no cambia hasta el siguiente arranque.
uint8_t activas_bajo = 0;
setops::Composicion composicion_arranque;

bool activo_bajo(uint8_t pin) {
  if (pin == PIN_ATOMIZADOR_A) return (activas_bajo & setops::SALIDA_ATOMIZADOR_A) != 0;
  if (pin == PIN_ATOMIZADOR_B) return (activas_bajo & setops::SALIDA_ATOMIZADOR_B) != 0;
  if (pin == PIN_VENTILADOR) return (activas_bajo & setops::SALIDA_VENTILADOR) != 0;
  if (pin == PIN_CALENTADOR) return (activas_bajo & setops::SALIDA_CALENTADOR) != 0;
  // Los pines del botón de los atomizadores (ATOMIZADOR_POR_PULSO) son siempre a nivel alto.
  return false;
}

void escribir(uint8_t pin, bool encendido) {
  digitalWrite(pin, setops::nivel_alto(encendido, activo_bajo(pin)) ? HIGH : LOW);
}

// El nivel se fija antes de pasar el pin a salida para que no haya un pico al arrancar.
void salida_apagada(uint8_t pin) {
  escribir(pin, false);
  pinMode(pin, OUTPUT);
  escribir(pin, false);
}

void escribir_atomizador(setops::SecuenciaAtomizador& secuencia, bool encendido,
                         uint32_t ahora_ms, uint8_t pin_alimentacion, uint8_t pin_boton) {
  setops::SenalesAtomizador senales = secuencia.actualizar(encendido, ahora_ms);
  escribir(pin_alimentacion, senales.alimentacion);
  if (ATOMIZADOR_POR_PULSO) escribir(pin_boton, senales.boton);
}

setops::ArranqueVentilador arranque_ventilador;
// El PWM del ventilador está configurado. Si no, la salida es digital.
bool ventilador_pwm = false;
// Lo último escrito en el PWM.
uint32_t ventilador_cuentas = 0;

void escribir_ventilador(bool encendido, int potencia_pct, uint32_t ahora_ms) {
  if (!ventilador_pwm) {
    escribir(PIN_VENTILADOR, encendido);
    return;
  }
  int ciclo = arranque_ventilador.actualizar(encendido, ahora_ms, potencia_pct);
  // Con 0 y con 100 % no hay pulsos: la salida queda fija, como una digital.
  uint32_t cuentas = setops::cuentas_pwm(ciclo, VENTILADOR_PWM_BITS);
  // Solo se toca el periférico cuando cambia: esto corre en cada vuelta de loop().
  if (cuentas == ventilador_cuentas) return;
  if (ledcWrite(PIN_VENTILADOR, cuentas)) ventilador_cuentas = cuentas;
}

}  // namespace

void iniciar(uint8_t polaridad_guardada, const setops::Composicion& composicion) {
  activas_bajo = polaridad_guardada & setops::SALIDAS_TODAS;
  composicion_arranque = composicion;
  const uint8_t pines[] = {PIN_ATOMIZADOR_A, PIN_ATOMIZADOR_B, PIN_VENTILADOR, PIN_CALENTADOR};
  for (uint8_t pin : pines) salida_apagada(pin);
  if (ATOMIZADOR_POR_PULSO) {
    salida_apagada(PIN_BOTON_ATOMIZADOR_A);
    salida_apagada(PIN_BOTON_ATOMIZADOR_B);
  }
  // El pin ya está a nivel bajo; el PWM lo toma con el ciclo de trabajo a 0. Solo con un
  // MOSFET activo a nivel alto: un relé (activo a nivel alto o bajo), un SSR o una salida sin
  // declarar se quedan en digital, todo o nada.
  if (setops::admite_pwm(composicion.conmutador[setops::INDICE_VENTILADOR],
                         activo_bajo(PIN_VENTILADOR))) {
    ventilador_pwm = ledcAttachChannel(PIN_VENTILADOR, VENTILADOR_PWM_HZ, VENTILADOR_PWM_BITS,
                                       VENTILADOR_PWM_CANAL);
    if (ventilador_pwm) {
      ledcWrite(PIN_VENTILADOR, 0);
    } else {
      // Sin PWM sigue siendo una salida digital apagada.
      salida_apagada(PIN_VENTILADOR);
    }
  }
}

uint8_t polaridad() { return activas_bajo; }

const setops::Composicion& composicion() { return composicion_arranque; }

bool ventilador_regulable() { return ventilador_pwm; }

void apagar_todo() { aplicar(setops::SalidasControl(), 0); }

void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms) {
  escribir_atomizador(atomizador_a, decision.atomizador_a.encendido, ahora_ms, PIN_ATOMIZADOR_A,
                      PIN_BOTON_ATOMIZADOR_A);
  escribir_atomizador(atomizador_b, decision.atomizador_b.encendido, ahora_ms, PIN_ATOMIZADOR_B,
                      PIN_BOTON_ATOMIZADOR_B);
  escribir_ventilador(decision.ventilador.encendido, decision.ventilador_potencia_pct, ahora_ms);
  escribir(PIN_CALENTADOR, decision.calentador.instalado && decision.calentador.encendido);
}

}  // namespace salidas
