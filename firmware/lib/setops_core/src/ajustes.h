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

// Ráfaga y reposo de la niebla (ajustes `atomizadores_rafaga_s` y `atomizadores_reposo_s`).
constexpr int RAFAGA_MINIMA_S = 5;
constexpr int RAFAGA_MAXIMA_S = 600;
constexpr int REPOSO_MINIMO_S = 0;
constexpr int REPOSO_MAXIMO_S = 600;
// De fábrica, por ráfagas: con la niebla seguida la caja se pasaba nebulizando. Con el
// autoajuste (de fábrica activado) la ráfaga es el máximo y cada una se calcula más corta;
// 30 s de tope evitan pasarse aunque la ganancia aprendida sea mala, y 90 s de reposo dan
// tiempo a que la niebla llegue al SHT45 antes de volver a medir.
constexpr int RAFAGA_DE_FABRICA_S = 30;
constexpr int REPOSO_DE_FABRICA_S = 90;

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
  // Nebulización por ráfagas (control.h, Rafagas): segundos de niebla y segundos de reposo
  // antes de volver a medir y decidir, iguales con las consignas de día y con las de noche.
  // Con reposo 0, niebla seguida. El reposo es siempre menor que `tiempos_maximos.pausa_s` de
  // las consignas de día y de las de noche (reposo_admitido()).
  int atomizadores_rafaga_s;
  int atomizadores_reposo_s;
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
  // Corrección de calibración del segundo sensor de temperatura y humedad (clima_2.h): lo que se
  // suma a sus lecturas antes de publicarlas, con los mismos límites que la del principal. De
  // fábrica 0. No cambia lo que regula la caja; con el sensor fuera (sitio `exterior`), es la lectura
  // con la que se decide si ventilar por un máximo ayuda (aire_exterior.h), y dentro (sitio `caja`),
  // la que se compara con el principal (desacuerdo.h).
  double correccion_humedad_2_pct;
  double correccion_temperatura_2_c;
  // Dónde está esa sonda (`sonda_sustrato_en`): en el sustrato, o en el depósito de un cultivo en
  // agua, y entonces compensa las sondas de pH y de EC (agua.h). De fábrica, en el sustrato.
  bool sonda_en_deposito;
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
// devuelve true y rellena `resultado` solo si no hay ningún error. Con `dia` y `noche` (las
// consignas de /api/consignas y las de `ciclo.noche` de /api/funciones) añade la regla
// `atomizadores_reposo_s` < `tiempos_maximos.pausa_s` de las dos, con el error en
// `atomizadores_reposo_s`. `pausa_tramos_s` es la pausa más corta de los tramos de más del ciclo
// (`ciclo.tramos`; negativo = no hay ninguno): la misma regla con ella.
bool combinar_ajustes(const Ajustes& actuales, JsonObjectConst cambios, Ajustes& resultado,
                      std::vector<DetalleError>& errores, const Consignas* dia = nullptr,
                      const Consignas* noche = nullptr, int pausa_tramos_s = -1);

// El reposo más largo que admiten esas consignas: la menor de sus dos `pausa_s` menos 1.
int reposo_maximo_s(const Consignas& dia, const Consignas& noche);

// Al arrancar un firmware que trae la ráfaga en los ajustes sobre la NVS de uno anterior, que
// la tenía en las consignas. Si las de día guardadas tenían `reposo_s` > 0 (la persona había
// afinado las ráfagas), se copian su `rafaga_s` y su `reposo_s`; si no (o no las había), se
// quedan los de fábrica (30 y 90). Las de noche se descartan. Y en cualquier caso, si el
// reposo no es menor que alguna de las dos pausas, se recorta a reposo_maximo_s(). Devuelve
// true si ha cambiado algo de `ajustes`.
bool migrar_rafaga(const RafagaAntigua& dia_antigua, const Consignas& dia, const Consignas& noche,
                   Ajustes& ajustes);

// Recorta el reposo a reposo_maximo_s() si no cabe en las pausas. true si lo ha cambiado.
bool ajustar_reposo_a_pausas(const Consignas& dia, const Consignas& noche, Ajustes& ajustes);
// Lo mismo con la pausa más corta de todas las consignas de la caja, tramos de más incluidos
// (funciones.h, pausa_minima_s()).
bool ajustar_reposo_a_pausa(int pausa_minima_s, Ajustes& ajustes);

// La corrección del SHT45 que piden esos ajustes, y la del segundo sensor.
CorreccionSht45 correccion_sht45(const Ajustes& ajustes);
CorreccionSht45 correccion_clima_2(const Ajustes& ajustes);

// `con_polaridad` = false deja fuera `salidas_activas_bajo`: así se guardan en la NVS,
// donde la polaridad tiene su propia clave (src/almacen.cpp). Ahí tampoco va la corrección del
// segundo sensor mientras sea 0: un firmware anterior al 0.48.0 que vuelva tras una reversión no
// conoce esos campos y, al verlos, tomaría todos los ajustes de fábrica.

void ajustes_a_json(const Ajustes& ajustes, JsonObject destino, bool con_polaridad = true);
std::string serializar_ajustes(const Ajustes& ajustes, bool con_polaridad = true);

// Lee unos ajustes guardados como JSON (NVS). Lo que falte se toma de `base`. Devuelve
// false, sin tocar `resultado`, si el texto no vale.
bool ajustes_desde_texto(const std::string& texto, const Ajustes& base, Ajustes& resultado);

}  // namespace setops
