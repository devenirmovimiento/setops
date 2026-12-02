// Lazo de control de la estación: decide qué hace cada actuador a partir de las
// lecturas y las consignas. Lógica pura (sin Arduino) para probarla en el PC.
// Las reglas y las salvaguardas son las de docs/api.md.
#pragma once

#include <stdint.h>

#include "consignas.h"
#include "estado.h"

namespace setops {

// El ventilador deja de extraer por CO2 cuando baja de `maximo_ppm` menos esto.
constexpr int HISTERESIS_CO2_PPM = 100;

// Tiempo máximo encendido de un actuador. Cuando lo agota, lo apaga y lo bloquea
// durante la pausa. El tiempo encendido se acumula entre tramos: solo vuelve a cero
// tras una pausa completa apagado, para que un corte breve (un sensor que parpadea,
// una consigna que cambia) no sirva para saltarse el máximo.
class GuardaTiempo {
 public:
  // `pedido`: lo que quiere el control. Devuelve si la salida queda encendida.
  bool actualizar(bool pedido, uint32_t ahora_s, uint32_t maximo_s, uint32_t pausa_s);

  bool encendido() const { return encendido_; }
  bool bloqueado() const { return bloqueado_; }
  // Segundos que lleva encendido en este tramo; 0 si está apagado.
  uint32_t encendido_s(uint32_t ahora_s) const;
  // Segundos de pausa de seguridad que le quedan; 0 si no está bloqueado.
  uint32_t bloqueo_restante_s(uint32_t ahora_s) const;

 private:
  void apagar(uint32_t ahora_s);

  bool encendido_ = false;
  bool bloqueado_ = false;
  uint32_t tramo_desde_s_ = 0;
  uint32_t acumulado_s_ = 0;  // de tramos anteriores sin una pausa completa entre medias
  uint32_t apagado_desde_s_ = 0;
  uint32_t pausa_s_ = 0;
};

// Lo que el lazo necesita saber en cada ciclo. Un sensor que no está `ok` no se usa:
// sus valores se ignoran.
struct EntradasControl {
  uint32_t ahora_s = 0;  // segundos desde el arranque
  bool sht45_ok = false;
  double temperatura_c = 0;
  double humedad_pct = 0;
  bool scd40_ok = false;
  int co2_ppm = 0;
  bool calentador_instalado = true;
};

struct SalidasControl {
  EstadoActuador atomizador_a;
  EstadoActuador atomizador_b;
  EstadoActuador ventilador;
  int ventilador_potencia_pct = 0;
  EstadoActuador calentador;
};

// Copia la decisión del lazo a la fotografía que sirve /api/estado.
void volcar_actuadores(const SalidasControl& salidas, Instantanea& foto);

// Nada más crearse está en estado seguro: todo apagado. La primera llamada a
// actualizar() empieza una renovación de aire; atomizadores y calentador no se
// encienden hasta que el SHT45 da una lectura válida.
class LazoControl {
 public:
  LazoControl();

  // Un ciclo del lazo. Hay que llamarlo al menos una vez por segundo.
  const SalidasControl& actualizar(const EntradasControl& entradas, const Consignas& consignas);

  // La última decisión.
  const SalidasControl& salidas() const { return salidas_; }

 private:
  GuardaTiempo guarda_atomizador_a_;
  GuardaTiempo guarda_atomizador_b_;
  GuardaTiempo guarda_ventilador_;
  GuardaTiempo guarda_calentador_;
  bool pide_humedad_ = false;
  bool pide_calor_ = false;
  bool co2_alto_ = false;
  bool hubo_renovacion_ = false;
  uint32_t renovacion_desde_s_ = 0;
  SalidasControl salidas_;
};

}  // namespace setops
