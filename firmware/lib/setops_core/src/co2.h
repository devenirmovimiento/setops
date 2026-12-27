// Enriquecimiento de CO2 para plantas: la electroválvula (normalmente cerrada) de una botella con
// regulador, en una salida añadida. Por debajo de `co2.minimo_ppm` (consigna opcional) dosifica en
// pulsos y espera entre dos para que el sensor lo note. Lógica pura (sin Arduino).
//
// El CO2 es un gas asfixiante y el sensor mide la caja, no la habitación. Límites aprobados por el
// usuario el 2026-12-23, fijos aquí: se recortan también dentro de DosificadorCo2, valga lo que
// valga lo guardado. No se amplían ni se hacen configurables por encima.
// - Techo de CO2_TECHO_PPM: por encima no abre nunca, tampoco en una prueba, y la extracción ventila
//   (control.cpp).
// - Pulso de 10 s como mucho y 2 min cerrada entre dos aperturas, también tras una prueba y tras un
//   reinicio. En una prueba de salida, 2 s como mucho.
// - Tope diario de 30 min de válvula abierta, pruebas incluidas; luego, cerrada hasta el día
//   siguiente de la hora local.
// - Cerrada sin SCD4x, con su lectura caída o dudosa, con la luz apagada, sin hora, mientras se
//   extrae o toca renovar, en pausa y fuera de servicio. No tiene modo manual.
// - Tras CO2_PULSOS_SIN_SUBIDA pulsos seguidos sin que suba el CO2 (botella vacía o fuga: el gas
//   puede estar yendo a la habitación) se bloquea hasta que una persona lo quite
//   (`POST /api/co2/desbloquear`).
// Lo que hay que recordar (Co2Guardado) se guarda en la NVS **antes** de abrir, con el pulso entero
// contado y dado por malo hasta que se vea subir el CO2: unos reinicios en bucle también bloquean.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>

namespace setops {

constexpr int CO2_MINIMO_MENOR_PPM = 600;
constexpr int CO2_MINIMO_MAYOR_PPM = 1200;
// Lo que `co2.maximo_ppm` tiene que pasar de `co2.minimo_ppm`.
constexpr int CO2_MARGEN_PPM = 200;
constexpr int CO2_TECHO_PPM = 1500;
// CO2 en la caja a partir del que se avisa («ventila la habitación») y al que deja de avisarse.
constexpr int CO2_PELIGRO_PPM = 2000;
constexpr int CO2_PELIGRO_VUELTA_PPM = 1900;
// Por debajo no es una medida creíble, ni en una caja cerrada con plantas a plena luz.
constexpr int CO2_DUDOSO_PPM = 200;

constexpr int CO2_PULSO_MINIMO_S = 1;
constexpr int CO2_PULSO_MAXIMO_S = 10;
constexpr int CO2_PAUSA_MINIMA_S = 120;
constexpr int CO2_PAUSA_MAXIMA_S = 3600;
constexpr int CO2_DIA_MINIMO_S = 10;
constexpr int CO2_DIA_MAXIMO_S = 1800;
constexpr int CO2_CAUDAL_MAXIMO_L_H = 3000;
constexpr int CO2_PULSOS_SIN_SUBIDA = 5;
// Lo que tiene que subir la lectura entre que abre y el final de la pausa: por encima del ruido del
// SCD4x.
constexpr int CO2_SUBIDA_MINIMA_PPM = 50;
constexpr uint32_t CO2_DIA_S = 86400;

// El grupo `co2` de /api/funciones.
struct ParamCo2 {
  int pulso_s = 2;
  int pausa_s = 180;
  int max_dia_s = 600;
  // Caudal del regulador, solo para estimar el gas gastado; 0 = sin declarar.
  int caudal_l_h = 0;
};
bool operator==(const ParamCo2& a, const ParamCo2& b);

// Por qué está bloqueado. Los valores van a la NVS: no se cambian.
enum class CausaCo2 : uint8_t {
  Ninguna = 0,
  SinEfecto = 1,  // CO2_PULSOS_SIN_SUBIDA pulsos seguidos sin que suba el CO2
  Ilegible = 2,   // lo guardado no se entiende o no se puede guardar: ante la duda, cerrada
};
const char* id_causa_co2(CausaCo2 causa);  // nullptr para Ninguna

// Lo que se guarda en la NVS (clave `co2`).
struct Co2Guardado {
  CausaCo2 causa = CausaCo2::Ninguna;
  uint32_t segundos = 0;  // de válvula abierta en el día `dia`
  int32_t dia = 0;        // día local (RelojPared::dia_local()); 0 si no se sabe
  int sin_subida = 0;     // pulsos seguidos sin subir el CO2, contando el que está sin comprobar
};
bool operator==(const Co2Guardado& a, const Co2Guardado& b);
inline bool operator!=(const Co2Guardado& a, const Co2Guardado& b) { return !(a == b); }
std::string serializar_co2(const Co2Guardado& guardado);
// Un texto vacío es «nada guardado». Lo que no se entiende sale con la causa Ilegible.
Co2Guardado co2_desde_texto(const std::string& texto);

struct EntradasCo2 {
  uint32_t ahora_s = 0;
  bool hora_valida = false;
  int32_t dia = 0;
  // Ni pausa, ni fuera de servicio, ni prueba en curso, ni el GuardaTiempo bloqueado.
  bool permiso = false;
  bool sensor_ok = false;  // hay SCD4x y su lectura es buena y reciente
  int co2_ppm = 0;
  // La autocalibración toma por aire limpio lo más bajo que ve: con CO2 añadido, mide de menos.
  bool autocalibracion = false;
  bool luz = false;             // encendida según su horario
  bool hay_extraccion = false;  // una que el lazo pueda usar
  bool ventilando = false;      // extrayendo, renovando o a punto
  int minimo_ppm = 0;           // 0 = sin enriquecer
  ParamCo2 param;
};

class DosificadorCo2 {
 public:
  // Al arrancar: cerrada, con la pausa entera por delante.
  void restaurar(const Co2Guardado& guardado, uint32_t ahora_s);
  // Un ciclo. Devuelve si quiere la válvula abierta (el GuardaTiempo puede negarlo).
  bool actualizar(const EntradasCo2& entradas);
  // El GuardaTiempo la cerró durante un pulso.
  void cortada(uint32_t ahora_s);
  // Si una prueba de salida puede abrirla (o seguir). No mira si hay sensor, pero con lectura manda
  // el techo.
  bool admite_prueba(const EntradasCo2& entradas) const;
  // Lo que ha hecho la prueba en este ciclo: cuenta para el tope diario y para la pausa.
  void anotar_prueba(bool abierta, uint32_t ahora_s);
  // No se ha podido guardar en la NVS: cerrada y bloqueada.
  void no_guardado(uint32_t ahora_s);
  // Una persona quita el bloqueo. Ni la pausa ni lo gastado hoy se ponen a cero.
  void desbloquear();

  Co2Guardado guardado() const;
  // Por qué está cerrada, sin contar paradas, pruebas ni el GuardaTiempo.
  const char* motivo_cerrada(const EntradasCo2& entradas) const;

  bool dosificando() const { return dosificando_; }
  bool bloqueada() const { return causa_ != CausaCo2::Ninguna; }
  CausaCo2 causa() const { return causa_; }
  uint32_t bloqueada_desde_s() const { return bloqueada_desde_s_; }
  int pulsos_sin_subida() const { return sin_subida_ - (evaluando_ ? 1 : 0); }
  uint32_t abierta_s(uint32_t ahora_s) const;
  uint32_t segundos_hoy(uint32_t ahora_s) const;
  // Ya no cabe otro pulso en el tope diario.
  bool tope_alcanzado(const ParamCo2& param, uint32_t ahora_s) const;
  uint32_t tope_desde_s() const { return fin_s_; }
  uint32_t espera_s(uint32_t ahora_s, const ParamCo2& param) const;
  // La caja ha pasado de CO2_PELIGRO_PPM y aún no se ha visto bajar.
  bool peligro() const { return peligro_; }
  uint32_t peligro_desde_s() const { return peligro_desde_s_; }

 private:
  void contar_dia(const EntradasCo2& e);
  void evaluar(const EntradasCo2& e);
  void cerrar(uint32_t ahora_s);
  void olvidar_pulso();
  void bloquear(CausaCo2 causa, uint32_t ahora_s);

  CausaCo2 causa_ = CausaCo2::Ninguna;
  uint32_t bloqueada_desde_s_ = 0;
  bool dosificando_ = false;
  uint32_t inicio_s_ = 0;
  uint32_t pulso_s_ = 0;
  bool probando_ = false;
  uint32_t prueba_desde_s_ = 0;
  // Cierre de la última apertura; al principio, el arranque.
  uint32_t fin_s_ = 0;
  uint32_t segundos_ = 0;
  int32_t dia_ = 0;
  uint32_t ventana_desde_s_ = 0;
  int sin_subida_ = 0;
  bool evaluando_ = false;
  int referencia_ppm_ = 0;
  bool peligro_ = false;
  uint32_t peligro_desde_s_ = 0;
};

// El grupo `co2` de /api/estado y la respuesta de POST /api/co2/desbloquear.
void co2_a_json(const DosificadorCo2& dosificador, const ParamCo2& param, uint32_t ahora_s,
                JsonObject destino);

}  // namespace setops
