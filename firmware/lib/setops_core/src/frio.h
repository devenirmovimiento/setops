// Aparato de frío (célula Peltier, enfriador, nevera o aire portátil): una salida añadida, todo o
// nada, que baja la temperatura cuando pasa de `temperatura.maxima_c` y ventilar no basta. Aquí, sus
// parámetros (grupo `frio` de /api/funciones) y sus topes; quién baja la temperatura en cada momento
// y las salvaguardas las lleva el lazo (control.cpp, LazoControl::decidir_frio()). Lógica pura (sin
// Arduino).
//
// Salvaguardas:
// - Tiempo máximo encendido (`max_s`) y pausa (`pausa_s`), con un GuardaTiempo.
// - Con un compresor (`aparato` de la composición, lo de fábrica): FRIO_REPOSO_COMPRESOR_S apagado
//   antes de volver a arrancar, también en una prueba y tras un reinicio de la placa (no se sabe
//   cuándo se apagó), y FRIO_MINIMO_ENCENDIDO_S encendido una vez que lo arranca el lazo. Ese mínimo
//   encendido cede ante todas las demás salvaguardas y ante lo que pida la persona. No arranca si no
//   le cabe antes del tiempo máximo.
// - Sin lecturas del SHT45, apagado. Nunca a la vez que un calentador, lo encienda quien lo encienda.
// - Nunca por debajo de FRIO_SUELO_C, diga lo que diga la consigna y también en una prueba.
// - Si tras CICLOS_SIN_EFECTO tiempos máximos seguidos la temperatura no baja, descansa
//   BLOQUEO_SIN_EFECTO_S antes de cada reintento y sale en `fallos`.
// - Apagado en pausa y fuera de servicio. No entra en el modo manual.
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

constexpr int FRIO_MAX_MINIMO_S = 300;
constexpr int FRIO_MAX_MAXIMO_S = 7200;
constexpr int FRIO_PAUSA_MAXIMA_S = 7200;
// Lo que un compresor necesita parado antes de volver a arrancar, para que se iguale su presión, y
// lo que tiene que girar para que le vuelva el aceite.
constexpr uint32_t FRIO_REPOSO_COMPRESOR_S = 180;
constexpr uint32_t FRIO_MINIMO_ENCENDIDO_S = 120;
constexpr int FRIO_PAUSA_MINIMA_S = static_cast<int>(FRIO_REPOSO_COMPRESOR_S);
// Un tramo entero del máximo más corto tiene que admitir el mínimo encendido.
static_assert(FRIO_MAX_MINIMO_S > static_cast<int>(FRIO_MINIMO_ENCENDIDO_S),
              "el mínimo encendido del compresor cabe en el tiempo máximo");
// Suelo fijo: a esta temperatura o por debajo no enfría, y vuelve a poder al subir la histéresis.
constexpr double FRIO_SUELO_C = 8.0;
constexpr double HISTERESIS_SUELO_FRIO_C = 0.5;

// Quién baja la temperatura por encima del máximo.
enum class OrdenFrio : uint8_t {
  // Primero se ventila; si tras un ciclo entero (`tiempos_maximos.ventilador_s`) no ha bajado, o
  // no hay con qué ventilar, se enfría hasta que vuelva.
  VentilarPrimero,
  // La extracción no se enciende por la temperatura (sí por CO2, renovación y humedad).
  SoloEnfriar,
  ALaVez,
};
const char* id_orden_frio(OrdenFrio orden);
bool orden_frio_desde_id(const std::string& id, OrdenFrio& orden);

struct ParamFrio {
  OrdenFrio orden = OrdenFrio::VentilarPrimero;
  int max_s = 3600;
  int pausa_s = 600;
};
bool operator==(const ParamFrio& a, const ParamFrio& b);

}  // namespace setops
