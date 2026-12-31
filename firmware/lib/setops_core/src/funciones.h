// Parámetros de las funciones que no dependen de las consignas del cultivo: el horario de la
// luz con su brillo, su rampa y su corte por temperatura, la recirculación del aire, la potencia
// de cada ventilador añadido y la bomba de rellenado del depósito, y el ciclo día y noche
// de las consignas (`GET` y `PUT /api/funciones` de docs/api.md). Son ajustes de la caja: se guardan en la placa, en su
// propia clave de la NVS (`funciones`), nunca dentro de `ajustes` ni `consignas` (un firmware
// anterior que vuelva tras una reversión leería un campo desconocido y caería a los de
// fábrica). Se cambian sin reiniciar. Lógica pura (sin Arduino).
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>
#include <vector>

#include "co2.h"
#include "composicion.h"
#include "consignas.h"
#include "frio.h"
#include "riego.h"
#include "secado.h"
#include "ventilador.h"

namespace setops {

constexpr int MINUTOS_DIA = 1440;
// La luz enciende como mucho 20 h seguidas (y como poco 1 min).
constexpr int LUZ_TRAMO_MINIMO_MIN = 1;
constexpr int LUZ_TRAMO_MAXIMO_MIN = 20 * 60;

// Brillo de día de una luz regulada por PWM y minutos de amanecer y de atardecer.
constexpr int LUZ_BRILLO_MINIMO_PCT = 5;
constexpr int LUZ_BRILLO_MAXIMO_PCT = 100;
constexpr int LUZ_RAMPA_MAXIMA_MIN = 120;
// Corte de la luz por temperatura alta (control.h, decidir_luces()). El máximo del ajuste es un
// tope fijo, el mismo techo del calentador (TEMPERATURA_TECHO_MANUAL_C): no se puede superar.
constexpr int LUZ_CORTE_MINIMO_C = 20;
constexpr int LUZ_CORTE_MAXIMO_C = 35;

// Tramo de luz en minutos de la hora local: enciende en `encender_min` y apaga en
// `apagar_min`. Puede cruzar la medianoche (encender 20:00, apagar 08:00). `brillo_pct` y
// `rampa_min` solo cuentan en una salida regulada por PWM; `corte_c`, en todas.
struct HorarioLuz {
  int encender_min = 8 * 60;
  int apagar_min = 20 * 60;
  int brillo_pct = LUZ_BRILLO_MAXIMO_PCT;
  int rampa_min = 0;  // dentro del tramo: sube al empezar y baja antes de acabar
  int corte_c = LUZ_CORTE_MAXIMO_C;
  // Siempre apagada: no enciende ningún minuto, diga lo que diga el tramo, que se conserva.
  bool apagada = false;
};

// La programación propia de una luz (`luces.<id>` de /api/funciones). Sin ella (`propia` a false)
// sigue la común, `luz`. El corte por temperatura es siempre el común: `horario.corte_c` no cuenta.
struct LuzSalida {
  char id[17] = "";
  bool propia = false;
  HorarioLuz horario;
};

// Recirculación del aire de dentro (ventilador interior): `duracion_s` cada `periodo_s` y, con
// `con_niebla`, también mientras nebuliza algún atomizador. Con `continua` no para: ni el ciclo ni
// la niebla cuentan, y no lleva el tiempo máximo ni la pausa del ventilador (control.h). Los otros
// tres se conservan y se siguen validando: son lo que sigue un firmware anterior al 0.51.0.
struct ParamRecirculacion {
  int periodo_s = 1800;
  int duracion_s = 120;
  bool con_niebla = true;
  bool continua = false;
};

// Bomba de rellenado del depósito (rellenado.h). Los del riego están en riego.h (ParamRiego) y los
// del deshumidificador, en secado.h (ParamSecado), y los del frío, en frio.h (ParamFrio); los del CO2, en
// co2.h (ParamCo2).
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

// Potencia de un ventilador añadido (de extracción o de recirculación), por su id. La del
// ventilador de siempre es el ajuste `ventilador_potencia_pct`. Con el id en un array: el lazo
// recibe una copia de las funciones en cada ciclo y así no toca la memoria dinámica.
struct PotenciaSalida {
  char id[17] = "";
  int pct = VENTILADOR_POTENCIA_MAXIMA_PCT;
};

struct Funciones {
  HorarioLuz luz;
  ParamRecirculacion recirculacion;
  ParamRellenado rellenado;
  ParamRiego riego;
  ParamSecado secado;
  ParamFrio frio;
  ParamCo2 co2;
  CicloDiaNoche ciclo;
  // Un elemento por ventilador añadido de la composición del arranque (ajustar_potencias()).
  int cuantas_potencias = 0;
  PotenciaSalida potencias[MAX_EXTRAS];
  // false si lo guardado es de un firmware anterior al 0.34.0, con una sola potencia para todos.
  // Dice cómo estaba guardado, no qué se pide: no cuenta al comparar.
  bool hay_potencias = false;
  // Un elemento por luz de la composición del arranque (ajustar_luces()).
  int cuantas_luces = 0;
  LuzSalida luces[MAX_EXTRAS];
};

bool operator==(const Funciones& a, const Funciones& b);
inline bool operator!=(const Funciones& a, const Funciones& b) { return !(a == b); }

Funciones funciones_de_fabrica();

// Minutos que dura el tramo de luz (0 si encender y apagar coinciden), también con `apagada`.
int duracion_luz_min(const HorarioLuz& horario);
// Si a ese minuto del día (0 a 1439) toca luz: dentro del tramo, [encender, apagar), y sin `apagada`.
bool luz_dentro(const HorarioLuz& horario, int minuto_del_dia);

// Brillo que toca en ese segundo del día (0 a 86399): 0 fuera del tramo; dentro, `brillo_pct`,
// con la rampa en sus dos extremos (nunca menos del 1 %). Una rampa que no cabe dos veces en el
// tramo se queda en la mitad de este.
int brillo_luz_pct(const HorarioLuz& horario, int segundo_del_dia);

// El horario que sigue la luz con ese id: el suyo o, si no tiene, el común (con su `apagada`).
// El corte por temperatura es siempre el común, `luz.corte_c`.
HorarioLuz horario_de_luz(const Funciones& funciones, const std::string& id);

// La potencia del ventilador añadido con ese id; 100 si no tiene ninguna puesta.
int potencia_de(const Funciones& funciones, const std::string& id);

// Al arrancar: deja un elemento por ventilador añadido de `composicion`, en su orden. Los que
// faltan salen a 100 o, si lo guardado es de un firmware con una sola potencia para todos
// (`hay_potencias` a false), a `heredada_pct`, que es la que llevaban. Los de salidas que ya no
// están se olvidan. true si ha cambiado algo (hay que guardarlo).
bool ajustar_potencias(const Composicion& composicion, int heredada_pct, Funciones& funciones);

// Al arrancar: deja un elemento por luz de `composicion`, en su orden, cada una con su programación
// si la tenía. La de una salida que ya no es una luz se olvida: solo entonces devuelve true (hay
// que guardarlo).
bool ajustar_luces(const Composicion& composicion, Funciones& funciones);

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
// ajustes de la caja), en `potencias` los ids que no son de un ventilador añadido y en `luces`
// los que no son de una luz.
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
