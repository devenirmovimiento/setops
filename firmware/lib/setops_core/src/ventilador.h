// Potencia del ventilador por PWM. El lazo sigue siendo todo o nada (histéresis y
// renovación periódica, control.h): esto solo dice con qué ciclo de trabajo gira cuando
// el lazo lo enciende. La potencia es un ajuste de la instalación (ajustes.h,
// `ventilador_potencia_pct`). Lógica pura, con tests nativos.
#pragma once

#include <stdint.h>

namespace setops {

// Rango del ajuste. Por debajo del mínimo un ventilador de dos hilos suele quedarse
// parado; de fábrica va al máximo, que es una salida digital como hasta ahora.
constexpr int VENTILADOR_POTENCIA_MINIMA_PCT = 30;
constexpr int VENTILADOR_POTENCIA_MAXIMA_PCT = 100;
constexpr int VENTILADOR_POTENCIA_PASO_PCT = 5;

// Al encender se le da toda la tensión este tiempo para vencer la inercia del motor: a
// potencia baja un ventilador parado puede no llegar a arrancar.
constexpr uint32_t VENTILADOR_ARRANQUE_MS = 500;

// La potencia dentro del rango del ajuste (un valor de fuera se lleva al extremo).
int potencia_ventilador_valida(int potencia_pct);

// Ciclo de trabajo, de 0 a 100: 0 apagado, 100 durante el arranque (`encendido_hace_ms`
// menor que VENTILADOR_ARRANQUE_MS) y después la potencia del ajuste.
int ciclo_ventilador_pct(bool encendido, uint32_t encendido_hace_ms, int potencia_pct);

// El ciclo de trabajo en cuentas de un PWM de `bits` de resolución: 0 es la salida
// siempre a nivel bajo y 2^bits, siempre a nivel alto (sin ningún pulso).
uint32_t cuentas_pwm(int ciclo_pct, uint8_t bits);

// Recuerda cuándo se encendió el ventilador para dar el arranque una vez por encendido.
class ArranqueVentilador {
 public:
  // El ciclo de trabajo de ahora. Hay que llamarlo en cada vuelta del bucle.
  int actualizar(bool encendido, uint32_t ahora_ms, int potencia_pct);

 private:
  bool encendido_ = false;
  // Una vez pasado el arranque ya no se mira el reloj: millis() da la vuelta a los 49 días.
  bool arrancado_ = false;
  uint32_t desde_ms_ = 0;
};

}  // namespace setops
