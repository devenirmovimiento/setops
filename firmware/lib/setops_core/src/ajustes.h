// Ajustes de la instalación: lo que describe la caja y no el cultivo (si lleva
// calentador, a qué altitud está, si el SCD40 se autocalibra, si el depósito lleva
// sensor de nivel, si hay sonda de temperatura en el sustrato, a qué potencia gira el
// ventilador, qué corrección de calibración llevan el SHT45 y la sonda del sustrato y qué salidas se activan a
// nivel bajo). Valores de fábrica,
// validación y JSON. Lógica pura (sin Arduino). Contrato: docs/api.md, «/api/ajustes».
#pragma once

#include <ArduinoJson.h>

#include <string>
#include <vector>

#include "consignas.h"  // DetalleError
#include "polaridad.h"
#include "sensores.h"    // límites de la corrección del SHT45
#include "sustrato.h"    // límite de la corrección de la sonda del sustrato
#include "ventilador.h"  // rango de la potencia

namespace setops {

constexpr int ALTITUD_MINIMA_M = 0;
constexpr int ALTITUD_MAXIMA_M = 3000;

struct Ajustes {
  bool calentador_instalado;
  int altitud_m;
  // La autocalibración del SCD40 supone aire de ~400 ppm una vez por semana, que en una
  // cámara cerrada no ocurre: de fábrica, apagada.
  bool co2_autocalibracion;
  // El depósito lleva un interruptor de flotador (deposito.h): sin agua, los atomizadores
  // no encienden. De fábrica, sin él: una caja sin flotador se leería siempre «sin agua».
  bool deposito_sensor;
  // Hay una sonda DS18B20 clavada en el sustrato (sustrato.h). Solo informa: no cambia
  // ningún actuador. De fábrica, sin ella: una caja sin sonda daría siempre fallo.
  bool sonda_sustrato;
  // Potencia a la que gira el ventilador cuando el lazo lo enciende (ventilador.h): de
  // VENTILADOR_POTENCIA_MINIMA_PCT a 100 en pasos de 5. De fábrica 100, todo o nada.
  int ventilador_potencia_pct;
  // Autoajuste de la ráfaga de niebla (autoajuste.h): cada ráfaga se calcula para llegar al
  // objetivo de humedad sin pasarse, aprendiendo cuánto sube la caja. De fábrica, activado.
  bool atomizadores_autoajuste;
  // Corrección de calibración del SHT45 (sensores.h, corregir_sht45): lo que se suma a su
  // humedad y a su temperatura antes de publicarlas y de regular con ellas. Con un
  // decimal, dentro de ±CORRECCION_HUMEDAD_MAXIMA_PCT y ±CORRECCION_TEMPERATURA_MAXIMA_C.
  // De fábrica 0: se publica lo que mide el sensor.
  double correccion_humedad_pct;
  double correccion_temperatura_c;
  // Corrección de calibración de la sonda del sustrato (sustrato.h, corregir_sustrato): lo
  // que se suma a cada lectura válida antes de publicarla. Con un decimal, dentro de
  // ±sustrato::CORRECCION_MAXIMA_C. De fábrica 0. Como la sonda, solo informa.
  double correccion_sustrato_c;
  // Salidas que se activan con el pin a nivel bajo (polaridad.h): máscara de SALIDA_*.
  // Aquí, ninguna; la de fábrica de cada binario la pone src/almacen.cpp. Es lo guardado:
  // lo que los pines usan es lo que había al arrancar, y cambiarla reinicia la placa.
  uint8_t salidas_activas_bajo;
};

// De fábrica: con calentador (como el portal hasta ahora), a nivel del mar, sin
// autocalibración del CO2, sin sensor de nivel en el depósito, sin sonda en el sustrato
// con el ventilador al 100 %, con el autoajuste de la ráfaga, el SHT45 y la sonda del
// sustrato sin corrección y todas las salidas activas a nivel alto.
Ajustes ajustes_de_fabrica();

// Combina `cambios` (parcial) con `actuales` y valida el resultado. Todo o nada:
// devuelve true y rellena `resultado` solo si no hay ningún error.
bool combinar_ajustes(const Ajustes& actuales, JsonObjectConst cambios, Ajustes& resultado,
                      std::vector<DetalleError>& errores);

// `con_polaridad` = false deja fuera `salidas_activas_bajo`: así se guardan en la NVS,
// donde la polaridad tiene su propia clave (src/almacen.cpp).
// La corrección del SHT45 que piden esos ajustes.
CorreccionSht45 correccion_sht45(const Ajustes& ajustes);

void ajustes_a_json(const Ajustes& ajustes, JsonObject destino, bool con_polaridad = true);
std::string serializar_ajustes(const Ajustes& ajustes, bool con_polaridad = true);

// Lee unos ajustes guardados como JSON (NVS). Lo que falte se toma de `base`. Devuelve
// false, sin tocar `resultado`, si el texto no vale.
bool ajustes_desde_texto(const std::string& texto, const Ajustes& base, Ajustes& resultado);

}  // namespace setops
