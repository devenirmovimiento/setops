// Bomba de rellenado del depósito: lo único de la estación que puede inundar. Llena cuando el
// flotador dice «sin agua» (ya filtrado, deposito.h) y para en cuanto lo dice «con agua» 2 s
// seguidos, al agotar `rellenado.max_s` o al perder el permiso (pausa, fuera de servicio, una
// prueba). Entre dos llenados espera `rellenado.pausa_s`. Lógica pura (sin Arduino).
//
// El flotador roto (cable cortado, desconectado, atascado abajo) se lee «sin agua», que para la
// bomba es el lado peligroso. Por eso, agotar el tiempo sin que el flotador diga agua, pasar de
// `rellenados_dia_max` llenados en 24 h o reiniciarse a medio llenado la BLOQUEAN hasta que una
// persona la rearme (`POST /api/rellenado/rearmar`), y el bloqueo se guarda en la NVS
// (`rell_bloq`, guardado()) para que ningún reinicio la vuelva a intentar. No se relaja nunca.
// El tiempo máximo de un tramo encendido lo lleva además un GuardaTiempo en el lazo (control.h),
// por el que cuenta también la prueba de salidas.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

namespace setops {

enum class EstadoRellenado : uint8_t { Reposo, Llenando, Bloqueado };

// Por qué está bloqueada. Los valores van a la NVS: no se cambian.
enum class CausaBloqueo : uint8_t {
  Ninguna = 0,
  SinNivel = 1,      // agotó `max_s` sin que el flotador dijera agua
  LimiteDiario = 2,  // le tocaba un llenado más de `rellenados_dia_max` en 24 h
  Reinicio = 3,      // la placa se reinició a medio llenado (o lo guardado no se entiende)
};

// Lo guardado en la NVS mientras llena: si la placa arranca y lo encuentra, se reinició a medio
// llenado (un corte, el perro guardián, una caída de tensión al arrancar la bomba…).
constexpr uint8_t RELLENADO_GUARDADO_LLENANDO = 0x80;
// Ventana del límite diario.
constexpr uint32_t RELLENADO_VENTANA_S = 86400;
// Tope de `rellenados_dia_max` (funciones.h): los inicios que se recuerdan.
constexpr int RELLENADOS_DIA_TOPE = 48;

// Lo que la bomba mira en cada ciclo.
struct EntradasRellenado {
  uint32_t ahora_s = 0;
  // La caja tiene flotador (ajuste `deposito_sensor`). Sin él nunca enciende.
  bool sensor = false;
  // Depósito vacío, con el filtro de NivelDeposito::sin_agua().
  bool sin_agua = false;
  // Contacto con agua 2 s seguidos (NivelDeposito::agua_confirmada()).
  bool agua_confirmada = false;
  // Ni pausa de mantenimiento, ni fuera de servicio, ni prueba de salidas, ni el GuardaTiempo
  // en pausa de seguridad.
  bool permiso = false;
  uint32_t max_s = 30;
  uint32_t pausa_s = 1800;
  uint32_t dia_max = 4;
};

class BombaRellenado {
 public:
  // Al arrancar, con lo que había en la NVS (0 si nada): una bomba bloqueada sigue bloqueada y
  // una que estaba llenando queda bloqueada por `Reinicio`. Un valor que no se entiende,
  // también: ante la duda, no se bombea.
  void restaurar(uint8_t guardado);
  // Un ciclo. Devuelve si quiere la bomba encendida (el GuardaTiempo puede negarlo).
  bool actualizar(const EntradasRellenado& entradas);
  // El GuardaTiempo la cortó por su máximo mientras llenaba: como agotar el tiempo.
  void cortada_por_tiempo(uint32_t ahora_s);
  // Una persona la rearma: vuelve a reposo y olvida los llenados de las últimas 24 h.
  void rearmar();

  // Lo que hay que tener guardado en la NVS ahora: 0, la causa del bloqueo o
  // RELLENADO_GUARDADO_LLENANDO.
  uint8_t guardado() const;

  EstadoRellenado estado() const { return estado_; }
  bool bloqueada() const { return estado_ == EstadoRellenado::Bloqueado; }
  CausaBloqueo causa() const { return causa_; }
  uint32_t bloqueada_desde_s() const { return bloqueada_desde_s_; }
  // Segundos que lleva llenando; 0 si no llena.
  uint32_t llenando_s(uint32_t ahora_s) const;
  // Llenados empezados en las últimas 24 h.
  int llenados_24h(uint32_t ahora_s) const;
  // Segundos de `pausa_s` que faltan desde el último llenado; 0 si ya puede.
  uint32_t espera_s(uint32_t ahora_s, uint32_t pausa_s) const;

 private:
  void bloquear(CausaBloqueo causa, uint32_t ahora_s);
  void terminar(uint32_t ahora_s);

  EstadoRellenado estado_ = EstadoRellenado::Reposo;
  CausaBloqueo causa_ = CausaBloqueo::Ninguna;
  uint32_t bloqueada_desde_s_ = 0;
  uint32_t inicio_s_ = 0;
  bool hubo_fin_ = false;
  uint32_t fin_s_ = 0;
  int cuantos_ = 0;
  uint32_t inicios_[RELLENADOS_DIA_TOPE] = {};
};

const char* id_estado_rellenado(EstadoRellenado estado);
// null para Ninguna.
const char* id_causa_bloqueo(CausaBloqueo causa);

// El grupo `rellenado` de /api/estado y la respuesta de POST /api/rellenado/rearmar:
// {"estado":...,"causa":...,"llenando_s":...,"llenados_24h":...,"espera_s":...}.
void rellenado_a_json(const BombaRellenado& bomba, uint32_t ahora_s, uint32_t pausa_s,
                      JsonObject destino);

}  // namespace setops
