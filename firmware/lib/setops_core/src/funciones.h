// Parámetros de las funciones que no dependen de las consignas del cultivo: el horario de la
// luz, la recirculación del aire y la bomba de rellenado del depósito (`GET` y
// `PUT /api/funciones` de docs/api.md). Son ajustes de la caja: se guardan en la placa, en su
// propia clave de la NVS (`funciones`), nunca dentro de `ajustes` ni `consignas` (un firmware
// anterior que vuelva tras una reversión leería un campo desconocido y caería a los de
// fábrica). Se cambian sin reiniciar. Lógica pura (sin Arduino).
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>
#include <vector>

#include "consignas.h"

namespace setops {

constexpr int MINUTOS_DIA = 1440;
// La luz enciende como mucho 20 h seguidas (y como poco 1 min).
constexpr int LUZ_TRAMO_MINIMO_MIN = 1;
constexpr int LUZ_TRAMO_MAXIMO_MIN = 20 * 60;

// Tramo de luz en minutos de la hora local: enciende en `encender_min` y apaga en
// `apagar_min`. Puede cruzar la medianoche (encender 20:00, apagar 08:00).
struct HorarioLuz {
  int encender_min = 8 * 60;
  int apagar_min = 20 * 60;
};

// Recirculación del aire de dentro (ventilador interior): `duracion_s` cada `periodo_s` y, con
// `con_niebla`, también mientras nebuliza algún atomizador.
struct ParamRecirculacion {
  int periodo_s = 1800;
  int duracion_s = 120;
  bool con_niebla = true;
};

// Bomba de rellenado del depósito (rellenado.h).
struct ParamRellenado {
  int max_s = 30;               // un llenado no pasa de esto
  int pausa_s = 1800;           // espera mínima entre el final de un llenado y el siguiente
  int rellenados_dia_max = 4;   // llenados en 24 h; uno más bloquea la bomba
};

struct Funciones {
  HorarioLuz luz;
  ParamRecirculacion recirculacion;
  ParamRellenado rellenado;
};

bool operator==(const Funciones& a, const Funciones& b);
inline bool operator!=(const Funciones& a, const Funciones& b) { return !(a == b); }

Funciones funciones_de_fabrica();

// Minutos que dura el tramo de luz (0 si encender y apagar coinciden).
int duracion_luz_min(const HorarioLuz& horario);
// Si ese minuto del día (0 a 1439) cae dentro del tramo: [encender, apagar).
bool luz_dentro(const HorarioLuz& horario, int minuto_del_dia);

// Rangos (tabla de docs/api.md) y reglas entre campos. `consignas` (puede ser nullptr) añade
// la regla `recirculacion.duracion_s` ≤ `tiempos_maximos.ventilador_s`.
bool validar_funciones(const Funciones& funciones, const Consignas* consignas,
                       std::vector<DetalleError>& errores);

// Combina un PUT /api/funciones (parcial por grupo y campo) con lo actual y valida el
// resultado. Todo o nada: rellena `resultado` solo si no hay ningún error. Rechaza grupos y
// campos desconocidos.
bool combinar_funciones(const Funciones& actuales, JsonObjectConst cambios,
                        const Consignas& consignas, Funciones& resultado,
                        std::vector<DetalleError>& errores);

void funciones_a_json(const Funciones& funciones, JsonObject destino);
std::string serializar_funciones(const Funciones& funciones);

// Lee las guardadas en la NVS. Tolerante con grupos y campos que no conoce (de un firmware
// posterior); false, sin tocar `resultado`, si no es un objeto o algo conocido no vale.
bool funciones_desde_texto(const std::string& texto, Funciones& resultado);

}  // namespace setops
