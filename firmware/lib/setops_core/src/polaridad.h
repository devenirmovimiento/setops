// Polaridad de las salidas: cuáles se activan con el pin a nivel bajo (módulos de relé
// que cierran con la entrada a masa y no traen puente H/L) y cuáles a nivel alto (MOSFET
// y relés activos a nivel alto, lo normal). Es un ajuste de la instalación que se guarda
// en la placa, en su propia clave de la NVS: el binario con el que se actualice no lo
// cambia. Lógica pura (sin Arduino). Contrato: docs/api.md, `salidas_activas_bajo`.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>

#include "prueba.h"  // Actuador

namespace setops {

// Un bit por salida. La máscara entera es lo que se guarda en la NVS.
constexpr uint8_t SALIDA_ATOMIZADOR_A = 1 << 0;
constexpr uint8_t SALIDA_ATOMIZADOR_B = 1 << 1;
constexpr uint8_t SALIDA_VENTILADOR = 1 << 2;
constexpr uint8_t SALIDA_CALENTADOR = 1 << 3;
constexpr uint8_t SALIDAS_TODAS =
    SALIDA_ATOMIZADOR_A | SALIDA_ATOMIZADOR_B | SALIDA_VENTILADOR | SALIDA_CALENTADOR;

constexpr const char* MOTIVO_POLARIDAD_INVALIDA =
    "debe ser una lista con atomizador_a, atomizador_b, ventilador o calentador, sin repetir";

// El bit de ese actuador; 0 para Ninguno.
uint8_t bit_salida(Actuador actuador);

// true si esa máscara solo tiene bits de salidas que existen.
constexpr bool polaridad_valida(unsigned mascara) { return (mascara & ~SALIDAS_TODAS) == 0u; }

// true si la salida de ese actuador se activa con el pin a nivel bajo.
bool salida_activa_bajo(uint8_t activas_bajo, Actuador actuador);

// El nivel que hay que poner en el pin: true = alto. Es la única traducción de «encendido»
// a nivel que hay en el firmware (src/salidas.cpp) y la que cuenta GET /api/estado.
constexpr bool nivel_alto(bool encendido, bool activo_bajo) { return encendido != activo_bajo; }

// Con qué polaridad arranca la placa. Si hay una guardada y vale, es esa: las macros
// SETOPS_*_ACTIVO_BAJO del binario ya no cuentan, así que actualizar con otro binario no
// la cambia. Si no hay ninguna (primer arranque de un firmware con este ajuste) o la
// guardada no vale, es la de fábrica del binario, y `guardar` pide dejarla escrita.
struct PolaridadArranque {
  uint8_t activas_bajo = 0;
  bool guardar = false;
};
PolaridadArranque polaridad_de_arranque(bool hay_guardada, unsigned guardada, uint8_t de_fabrica);

// La lista de ids de docs/api.md, en el orden de siempre (atomizador_a ... calentador).
void polaridad_a_json(uint8_t activas_bajo, JsonArray destino);
// «ventilador, calentador», o «ninguna». Para el registro por el puerto serie.
std::string texto_polaridad(uint8_t activas_bajo);

// Lee la lista. false, sin tocar `activas_bajo`, si no es una lista de ids conocidos sin
// repetir (MOTIVO_POLARIDAD_INVALIDA).
bool polaridad_desde_json(JsonVariantConst valor, uint8_t& activas_bajo);

}  // namespace setops
