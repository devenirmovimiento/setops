// Parámetros de las funciones que no dependen de las consignas del cultivo: el horario de la
// luz, la recirculación del aire y la bomba de rellenado del depósito, y el ciclo día y noche
// de las consignas (`GET` y `PUT /api/funciones` de docs/api.md). Son ajustes de la caja: se guardan en la placa, en su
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

// Ciclo día y noche de las consignas. Con `activo`, la placa regula con las de `noche` desde
// `noche_desde_min` hasta `dia_desde_min` (minutos de la hora local; el tramo de noche puede
// cruzar la medianoche) y con las de `/api/consignas`, que son las de día, el resto. **Sin hora
// de pared regula con las de día.** `noche` son unas consignas completas, con los mismos campos,
// rangos y reglas entre campos que las de día (consignas.h): sus tiempos máximos son los que
// valen de noche, y no pueden salirse de los rangos de siempre. Las salvaguardas del lazo no
// miran el tramo.
struct CicloDiaNoche {
  bool activo = false;
  int dia_desde_min = 8 * 60;
  int noche_desde_min = 20 * 60;
  Consignas noche = consignas_de_fabrica();
};

enum class Tramo : uint8_t { Dia = 0, Noche = 1 };

// "dia" o "noche", el campo `ciclo.tramo` de GET /api/estado.
const char* texto_tramo(Tramo tramo);

// El tramo en vigor: noche solo con el ciclo activo, hora válida y el minuto del día (0 a
// 1439) dentro de [noche_desde_min, dia_desde_min). En cualquier otro caso, día.
Tramo tramo_en_vigor(const CicloDiaNoche& ciclo, bool hora_valida, int minuto_del_dia);

// Las consignas con las que regula el lazo: `ciclo.noche` en el tramo de noche y `dia` (las de
// /api/consignas) en el de día.
const Consignas& consignas_en_vigor(const Consignas& dia, const CicloDiaNoche& ciclo,
                                    bool hora_valida, int minuto_del_dia);

struct Funciones {
  HorarioLuz luz;
  ParamRecirculacion recirculacion;
  ParamRellenado rellenado;
  CicloDiaNoche ciclo;
};

bool operator==(const Funciones& a, const Funciones& b);
inline bool operator!=(const Funciones& a, const Funciones& b) { return !(a == b); }

Funciones funciones_de_fabrica();

// Minutos que dura el tramo de luz (0 si encender y apagar coinciden).
int duracion_luz_min(const HorarioLuz& horario);
// Si ese minuto del día (0 a 1439) cae dentro del tramo: [encender, apagar).
bool luz_dentro(const HorarioLuz& horario, int minuto_del_dia);

// Rangos (tabla de docs/api.md) y reglas entre campos. `consignas` (puede ser nullptr) añade
// la regla `recirculacion.duracion_s` ≤ `tiempos_maximos.ventilador_s`. Las consignas de noche
// se validan enteras, con el campo de cada error detrás de `ciclo.noche.`. `reposo_caja_s` (el
// ajuste `atomizadores_reposo_s`; negativo = no se mira) añade la regla
// `ciclo.noche.tiempos_maximos.pausa_s` > reposo de la caja.
bool validar_funciones(const Funciones& funciones, const Consignas* consignas,
                       std::vector<DetalleError>& errores, int reposo_caja_s = -1);

// Combina un PUT /api/funciones (parcial por grupo y campo) con lo actual y valida el
// resultado. Todo o nada: rellena `resultado` solo si no hay ningún error. Rechaza grupos y
// campos desconocidos (también `humedad.rafaga_s` y `humedad.reposo_s` en `ciclo.noche`: son
// ajustes de la caja).
bool combinar_funciones(const Funciones& actuales, JsonObjectConst cambios,
                        const Consignas& consignas, Funciones& resultado,
                        std::vector<DetalleError>& errores, int reposo_caja_s = -1);

void funciones_a_json(const Funciones& funciones, JsonObject destino);
std::string serializar_funciones(const Funciones& funciones);

// Lo que se guarda en la NVS: como serializar_funciones(), pero con las consignas de noche que
// entiende un firmware anterior al 0.32.0 (consignas.h, consignas_para_anterior()); las exactas
// van en su propia clave. Sin esto, ese firmware apagaría el ciclo día y noche.
std::string serializar_funciones_para_anterior(const Funciones& funciones);

// Lee las guardadas en la NVS. Tolerante con grupos y campos que no conoce (de un firmware
// posterior); false, sin tocar `resultado`, si no es un objeto o algo conocido no vale. Unas
// consignas de noche que no se entienden no tiran lo demás: el ciclo queda como de fábrica
// (apagado) y se regula con las de día. La ráfaga y el reposo que guardaba en las de noche un
// firmware anterior se descartan (ahora son ajustes de la caja) sin tirar el ciclo.
bool funciones_desde_texto(const std::string& texto, Funciones& resultado);

}  // namespace setops
