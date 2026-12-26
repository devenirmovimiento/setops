// Riego del suelo: una bomba o una electroválvula en una salida añadida. Riega por humedad (al
// bajar de `umbral_pct` la sonda elegida) o por horario (hasta cuatro horas al día), siempre una
// dosis fija, y entre dos riegos espera `pausa_s`. Lógica pura (sin Arduino).
//
// Salvaguardas, con los topes aprobados por el usuario el 2026-12-23, fijos aquí: se recortan
// también dentro de BombaRiego, valga lo que valga lo guardado. No se amplían.
// - Dosis: 120 s como mucho. La acota además un GuardaTiempo en el lazo (control.cpp).
// - Pausa entre riegos: 10 min como poco.
// - Tope diario de bomba: 20 min como mucho, contando las pruebas de salida. Con una dosis que ya
//   no cabe, no riega hasta el día siguiente de la hora local; sin hora, 24 h de reloj interno.
// - Tras RIEGOS_SIN_SUBIDA riegos seguidos sin que la sonda suba SUBIDA_MINIMA_SUELO_PCT, se
//   bloquea hasta que una persona lo quite (`POST /api/riego/desbloquear`). Sin sonda no se sabe.
// - No riega sin agua en el depósito, con agua en la bandeja, en pausa ni fuera de servicio; por
//   humedad, tampoco con la sonda en fallo o sin calibrar; por horario, tampoco sin hora.
// El bloqueo, lo gastado hoy y el último riego se guardan en la NVS (RiegoGuardado) **antes** de
// encender, con la dosis entera ya contada: un reinicio a medio riego no regala agua.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>

namespace setops {

constexpr int RIEGO_DOSIS_MINIMA_S = 1;
constexpr int RIEGO_DOSIS_MAXIMA_S = 120;
constexpr int RIEGO_PAUSA_MINIMA_S = 600;
constexpr int RIEGO_PAUSA_MAXIMA_S = 86400;
constexpr int RIEGO_DIA_MINIMO_S = 10;
constexpr int RIEGO_DIA_MAXIMO_S = 1200;
constexpr int RIEGO_UMBRAL_MINIMO_PCT = 5;
constexpr int RIEGO_UMBRAL_MAXIMO_PCT = 80;
constexpr int RIEGO_HORAS_MAXIMAS = 4;
// Un riego por horario empieza dentro de estos minutos desde su hora o se salta. No pasa de la
// pausa mínima, así que una hora nunca da dos riegos.
constexpr int RIEGO_VENTANA_HORA_MIN = 10;
static_assert(RIEGO_VENTANA_HORA_MIN * 60 <= RIEGO_PAUSA_MINIMA_S, "una hora, un solo riego");

constexpr int RIEGOS_SIN_SUBIDA = 2;
// Puntos de humedad que tiene que subir la sonda entre el inicio del riego y el final de la pausa:
// por encima de su ruido.
constexpr double SUBIDA_MINIMA_SUELO_PCT = 3.0;
constexpr uint32_t RIEGO_DIA_S = 86400;

enum class ModoRiego : uint8_t { Apagado, Humedad, Horario };
const char* id_modo_riego(ModoRiego modo);
bool modo_riego_desde_id(const std::string& id, ModoRiego& modo);

// El grupo `riego` de /api/funciones.
struct ParamRiego {
  ModoRiego modo = ModoRiego::Apagado;
  int sonda = 0;  // 0 = suelo_1, 1 = suelo_2
  int umbral_pct = 30;
  int dosis_s = 30;
  int pausa_s = 1800;
  int max_dia_s = 600;
  int cuantas_horas = 0;
  int horas_min[RIEGO_HORAS_MAXIMAS] = {0, 0, 0, 0};  // minutos del día, en orden
};
bool operator==(const ParamRiego& a, const ParamRiego& b);
// Los minutos que separan dos horas seguidas del horario, la que menos; un día con una o ninguna.
int separacion_horas_min(const ParamRiego& param);

// Por qué está bloqueado. Los valores van a la NVS: no se cambian.
enum class CausaRiego : uint8_t {
  Ninguna = 0,
  SinEfecto = 1,  // RIEGOS_SIN_SUBIDA riegos seguidos sin que suba la humedad
  Ilegible = 2,   // lo guardado no se entiende: ante la duda, no se riega
};
const char* id_causa_riego(CausaRiego causa);  // nullptr para Ninguna

// Lo que se guarda en la NVS (clave `riego`).
struct RiegoGuardado {
  CausaRiego causa = CausaRiego::Ninguna;
  bool hubo = false;        // ha regado alguna vez
  int64_t fin_utc_s = 0;    // final del último riego; 0 si no había hora
  uint32_t segundos = 0;    // de bomba en el día `dia`
  int32_t dia = 0;          // día local (RelojPared::dia_local()); 0 si no se sabe
  int sin_subida = 0;       // riegos seguidos sin subir la humedad
  bool evaluando = false;   // falta saber si el último hizo subir la humedad de `referencia`
  int sonda = 0;
  double referencia_pct = 0;
};
bool operator==(const RiegoGuardado& a, const RiegoGuardado& b);
inline bool operator!=(const RiegoGuardado& a, const RiegoGuardado& b) { return !(a == b); }
std::string serializar_riego(const RiegoGuardado& guardado);
// Un texto vacío es «nada guardado». Lo que no se entiende sale con la causa Ilegible.
RiegoGuardado riego_desde_texto(const std::string& texto);

struct EntradasRiego {
  uint32_t ahora_s = 0;
  bool hora_valida = false;
  int64_t utc_s = 0;
  int32_t dia = 0;
  int minuto_del_dia = -1;
  // Ni pausa, ni fuera de servicio, ni prueba en curso, ni el GuardaTiempo bloqueado.
  bool permiso = false;
  bool sin_agua = false;
  bool bandeja_con_agua = false;
  // La sonda elegida mide bien y está calibrada.
  bool sonda_ok = false;
  double humedad_pct = 0;
  ParamRiego param;
};

class BombaRiego {
 public:
  // Al arrancar. La pausa se cuenta desde el arranque hasta que haya hora con la que saber
  // cuánto hace del último riego.
  void restaurar(const RiegoGuardado& guardado, uint32_t ahora_s);
  // Un ciclo. Devuelve si quiere la salida encendida (el GuardaTiempo puede negarlo).
  bool actualizar(const EntradasRiego& entradas);
  // El GuardaTiempo la cortó regando.
  void cortada(const EntradasRiego& entradas);
  // Si una prueba de salida puede encenderla: con bloqueo, sin agua, con agua en la bandeja o
  // gastado el tope diario, no.
  bool admite_prueba(const EntradasRiego& entradas) const;
  // Lo que ha hecho la prueba en este ciclo: su tiempo cuenta para el tope diario.
  void anotar_prueba(bool encendida, uint32_t ahora_s);
  // Una persona quita el bloqueo. Ni la pausa ni lo gastado hoy se ponen a cero.
  void desbloquear();

  RiegoGuardado guardado() const;
  // Por qué está apagada, sin contar paradas, pruebas ni el GuardaTiempo.
  const char* motivo_apagada(const EntradasRiego& entradas) const;

  bool regando() const { return regando_; }
  bool bloqueada() const { return causa_ != CausaRiego::Ninguna; }
  CausaRiego causa() const { return causa_; }
  uint32_t bloqueada_desde_s() const { return bloqueada_desde_s_; }
  int riegos_sin_subida() const { return sin_subida_; }
  uint32_t regando_s(uint32_t ahora_s) const { return regando_ ? ahora_s - inicio_s_ : 0; }
  uint32_t segundos_hoy(uint32_t ahora_s) const;
  // Ya no cabe otra dosis en el tope diario.
  bool tope_alcanzado(const ParamRiego& param, uint32_t ahora_s) const;
  uint32_t espera_s(uint32_t ahora_s, const ParamRiego& param) const;
  // Segundos desde el final del último riego. false si no ha regado o no se sabe cuándo.
  bool ultimo_hace_s(uint32_t ahora_s, uint32_t& hace_s) const;

 private:
  void contar_dia(const EntradasRiego& e);
  void situar_ultimo(const EntradasRiego& e);
  void evaluar(const EntradasRiego& e);
  bool toca(const EntradasRiego& e) const;
  void terminar(const EntradasRiego& e, bool completa);
  void bloquear(CausaRiego causa, uint32_t ahora_s);

  CausaRiego causa_ = CausaRiego::Ninguna;
  uint32_t bloqueada_desde_s_ = 0;
  bool regando_ = false;
  uint32_t inicio_s_ = 0;
  uint32_t dosis_s_ = 0;
  bool probando_ = false;
  uint32_t prueba_desde_s_ = 0;
  bool hubo_ = false;
  uint32_t fin_s_ = 0;
  int64_t fin_utc_s_ = 0;
  // Tras un reinicio, `fin_s_` es el arranque y no el final de verdad.
  bool desde_arranque_ = false;
  uint32_t segundos_ = 0;
  int32_t dia_ = 0;
  uint32_t ventana_desde_s_ = 0;
  int sin_subida_ = 0;
  bool evaluando_ = false;
  int sonda_ = 0;
  double referencia_pct_ = 0;
};

// El grupo `riego` de /api/estado y la respuesta de POST /api/riego/desbloquear.
void riego_a_json(const BombaRiego& bomba, const ParamRiego& param, uint32_t ahora_s,
                  JsonObject destino);

}  // namespace setops
