#include "salidas.h"

#include <Arduino.h>

#include "atomizador.h"
#include "config.h"

namespace salidas {

namespace {

setops::SecuenciaAtomizador atomizador_a(ATOMIZADOR_POR_PULSO, ATOMIZADOR_ESPERA_MS,
                                         ATOMIZADOR_PULSO_MS);
setops::SecuenciaAtomizador atomizador_b(ATOMIZADOR_POR_PULSO, ATOMIZADOR_ESPERA_MS,
                                         ATOMIZADOR_PULSO_MS);

// Salidas que se activan con el pin a nivel bajo (relés sin puente H/L, ver config.h).
bool activo_bajo(uint8_t pin) {
  if (pin == PIN_ATOMIZADOR_A) return SETOPS_ATOMIZADOR_A_ACTIVO_BAJO;
  if (pin == PIN_ATOMIZADOR_B) return SETOPS_ATOMIZADOR_B_ACTIVO_BAJO;
  if (pin == PIN_VENTILADOR) return SETOPS_VENTILADOR_ACTIVO_BAJO;
  if (pin == PIN_CALENTADOR) return SETOPS_CALENTADOR_ACTIVO_BAJO;
  return false;
}

void escribir(uint8_t pin, bool encendido) {
  digitalWrite(pin, encendido != activo_bajo(pin) ? HIGH : LOW);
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

}  // namespace

void iniciar() {
  const uint8_t pines[] = {PIN_ATOMIZADOR_A, PIN_ATOMIZADOR_B, PIN_VENTILADOR, PIN_CALENTADOR};
  for (uint8_t pin : pines) salida_apagada(pin);
  if (ATOMIZADOR_POR_PULSO) {
    salida_apagada(PIN_BOTON_ATOMIZADOR_A);
    salida_apagada(PIN_BOTON_ATOMIZADOR_B);
  }
}

void apagar_todo() { aplicar(setops::SalidasControl(), 0); }

void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms) {
  escribir_atomizador(atomizador_a, decision.atomizador_a.encendido, ahora_ms, PIN_ATOMIZADOR_A,
                      PIN_BOTON_ATOMIZADOR_A);
  escribir_atomizador(atomizador_b, decision.atomizador_b.encendido, ahora_ms, PIN_ATOMIZADOR_B,
                      PIN_BOTON_ATOMIZADOR_B);
  // Todo o nada: el ventilador USB no lleva entrada de PWM (potencia 0 o 100 %).
  escribir(PIN_VENTILADOR, decision.ventilador.encendido);
  escribir(PIN_CALENTADOR, decision.calentador.instalado && decision.calentador.encendido);
}

}  // namespace salidas
