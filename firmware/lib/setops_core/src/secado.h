// Deshumidificador: una salida añadida, todo o nada, que baja la humedad cuando pasa de
// `humedad.maxima_pct` y ventilar no basta. Aquí, sus parámetros (grupo `secado` de
// /api/funciones); quién baja la humedad en cada momento y las salvaguardas las lleva el lazo
// (control.cpp, LazoControl::decidir_secado()). Lógica pura (sin Arduino).
//
// Salvaguardas:
// - Tiempo máximo encendido (`max_s`) y pausa (`pausa_s`), con un GuardaTiempo.
// - SECADO_REPOSO_COMPRESOR_S apagado antes de volver a arrancar, fijo: vale también para una
//   prueba de salida y tras un reinicio de la placa (no se sabe cuándo se apagó).
// - Sin lecturas del SHT45, apagado. Nunca a la vez que un atomizador, lo encienda quien lo
//   encienda.
// - Calienta: por encima de `temperatura.maxima_c`, si la hay, y siempre por encima del techo de
//   35 °C del calentador, apagado.
// - Si tras CICLOS_SIN_EFECTO tiempos máximos seguidos la humedad no baja, descansa
//   BLOQUEO_SIN_EFECTO_S antes de cada reintento y sale en `fallos` (el depósito lleno).
// - Apagado en pausa y fuera de servicio. No entra en el modo manual.
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

constexpr int SECADO_MAX_MINIMO_S = 300;
constexpr int SECADO_MAX_MAXIMO_S = 7200;
constexpr int SECADO_PAUSA_MAXIMA_S = 7200;
// Lo que un compresor necesita parado antes de volver a arrancar, para que se iguale su presión.
constexpr uint32_t SECADO_REPOSO_COMPRESOR_S = 180;
constexpr int SECADO_PAUSA_MINIMA_S = static_cast<int>(SECADO_REPOSO_COMPRESOR_S);

// Quién baja la humedad por encima del máximo.
enum class OrdenSecado : uint8_t {
  // Primero se ventila; si tras un ciclo entero (`tiempos_maximos.ventilador_s`) no ha bajado, o
  // no hay con qué ventilar, se seca hasta que vuelva.
  VentilarPrimero,
  // La extracción no se enciende por la humedad (sí por CO2, renovación y temperatura).
  SoloSecar,
  ALaVez,
};
const char* id_orden_secado(OrdenSecado orden);
bool orden_secado_desde_id(const std::string& id, OrdenSecado& orden);

struct ParamSecado {
  OrdenSecado orden = OrdenSecado::VentilarPrimero;
  int max_s = 3600;
  int pausa_s = 600;
};
bool operator==(const ParamSecado& a, const ParamSecado& b);

}  // namespace setops
