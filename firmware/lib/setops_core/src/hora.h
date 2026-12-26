// Hora de pared de la placa (`PUT /api/hora` de docs/api.md). La placa no tiene hora propia y
// la red de las estaciones no inicia conexiones (nada de NTP): se la pone la web en cada sondeo
// que lo necesite, con el desfase de su zona y el próximo cambio de hora, para que la placa siga
// el horario de verano sin base de zonas. La usan el horario de la luz y el ciclo día y noche de
// las consignas (funciones.h). Vive
// en RAM, con una copia en la memoria RTC (`HoraGuardada`) que sobrevive a un reinicio por
// software, un pánico o el perro guardián: tras uno de esos se restaura sumando lo que avanzó el
// reloj RTC (`origen` = `restaurada`). Tras un encendido o una caída de tensión no hay hora: la
// luz queda apagada (`sin_hora`) y se regula con las consignas de día hasta el siguiente sondeo.
// Lógica pura (sin Arduino).
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <vector>

#include "consignas.h"  // DetalleError

namespace setops {

// 2026-01-01T00:00:00Z: una hora anterior es un reloj sin poner (el de la web o el nuestro).
constexpr int64_t HORA_EPOCH_MINIMO_S = 1767225600;
// 2100-01-01T00:00:00Z.
constexpr int64_t HORA_EPOCH_MAXIMO_S = 4102444800;
// Desfases que existen: de UTC−12 a UTC+14.
constexpr int DESFASE_MINIMO_MIN = -720;
constexpr int DESFASE_MAXIMO_MIN = 840;
// Un cambio de hora más lejos que esto no es «el próximo».
constexpr int64_t CAMBIO_HORA_MAXIMO_S = 400LL * 86400;

// El próximo cambio de hora de la zona: a partir de `epoch_s` (UTC) vale `desfase_min`.
struct CambioHora {
  bool hay = false;
  int64_t epoch_s = 0;
  int desfase_min = 0;
};

// De dónde sale la hora que tiene la placa: la puso la web (`PUT /api/hora`) o se restauró de
// la memoria RTC tras un reinicio por software.
enum class OrigenHora : uint8_t { Web = 0, Restaurada = 1 };

// "web" o "restaurada", el campo `origen` de GET /api/hora.
const char* texto_origen_hora(OrigenHora origen);

class RelojPared {
 public:
  // Pone la hora: `epoch_s` (UTC) es la de `ahora_s` del reloj de marcha. Origen `web`.
  void poner(int64_t epoch_s, int desfase_min, const CambioHora& cambio, uint32_t ahora_s);
  // La restaura tras un reinicio: `epoch_s` (UTC) es la de `ahora_s` y `edad_s`, los segundos
  // que lleva desde que la puso la web (siguen contando: la web la renueva a las 6 h igual).
  // `desfase_min` y `cambio`, los que se guardaron. Origen `restaurada`.
  void restaurar(int64_t epoch_s, uint32_t edad_s, int desfase_min, const CambioHora& cambio,
                 uint32_t ahora_s);

  bool valida() const { return hay_; }
  OrigenHora origen() const { return origen_; }
  // Segundos desde que se puso; 0 sin hora.
  uint32_t edad_s(uint32_t ahora_s) const;
  // UTC; 0 sin hora.
  int64_t epoch_s(uint32_t ahora_s) const;
  // El desfase que vale ahora: el del cambio si ya ha pasado.
  int desfase_min(uint32_t ahora_s) const;
  // El cambio que aún no ha llegado; false si no hay (o ya pasó).
  bool cambio_pendiente(uint32_t ahora_s, CambioHora& cambio) const;
  // Minuto de la hora local (0 a 1439); -1 sin hora.
  int minuto_del_dia(uint32_t ahora_s) const;
  // Día de la hora local, contado desde 1970; 0 sin hora. Para el tope diario del riego.
  int32_t dia_local(uint32_t ahora_s) const;
  // Segundo dentro de ese minuto (0 a 59); 0 sin hora. Para la rampa de la luz.
  int segundo_del_minuto(uint32_t ahora_s) const;

 private:
  bool hay_ = false;
  OrigenHora origen_ = OrigenHora::Web;
  int64_t epoch_base_s_ = 0;
  uint32_t ahora_base_s_ = 0;
  int desfase_min_ = 0;
  CambioHora cambio_;
};

// Copia de la hora en la memoria RTC (`RTC_NOINIT_ATTR` en src/main.cpp), que no se borra en un
// reinicio por software, un pánico ni el perro guardián, pero sí al encender o con una caída de
// tensión. Sin inicializadores: una variable RTC_NOINIT con constructor se pondría a cero al
// arrancar. El CRC cubre todo lo anterior a él; con `magico` distinto, o sin hora al guardarla,
// no vale. El firmware la reescribe cada pocos segundos, tras cada PUT /api/hora y justo antes de
// reiniciar.
struct HoraGuardada {
  uint32_t magico;
  uint8_t origen;  // OrigenHora
  uint8_t hay_cambio;
  uint8_t reservado[2];
  int32_t desfase_min;
  int32_t cambio_desfase_min;
  uint32_t edad_s;  // segundos desde el PUT de la web en el momento de guardarla
  int64_t epoch_s;  // UTC en el momento de guardarla
  int64_t cambio_epoch_s;
  uint64_t rtc_us;  // lectura del reloj RTC en ese momento
  uint32_t crc;
};

// «SHOR». Cambia si cambia la forma de HoraGuardada: una copia de otro firmware no vale.
constexpr uint32_t HORA_GUARDADA_MAGICO = 0x53484F52;
// Más que esto entre la última copia y el arranque no es un reinicio: el reloj RTC se ha ido o la
// copia es vieja. Se guarda cada pocos segundos y reiniciar tarda unos pocos.
constexpr uint64_t HORA_AVANCE_MAXIMO_S = 900;

// CRC-32 (IEEE, el de zlib) de `longitud` bytes.
uint32_t crc32_ieee(const void* datos, size_t longitud);

// La copia de `reloj` tal como está en `ahora_s`, con la lectura `rtc_us` del reloj RTC. Sin hora,
// una copia que no vale (mágico 0).
HoraGuardada guardar_hora(const RelojPared& reloj, uint32_t ahora_s, uint64_t rtc_us);

// Por qué se restauró o no la hora al arrancar (para el registro por el puerto serie).
enum class ResultadoRestaurar : uint8_t {
  Restaurada,
  MotivoArranque,  // encendido, caída de tensión u otro que borra la memoria RTC
  SinCopia,        // mágico distinto: no hay copia, o no tenía hora
  CrcMalo,
  RelojAtras,      // el reloj RTC va por detrás de la copia: se reinició
  SaltoAbsurdo,    // más de HORA_AVANCE_MAXIMO_S desde la copia
  FueraDeRango,    // la hora o el desfase que saldrían no valen
};

const char* texto_resultado_restaurar(ResultadoRestaurar resultado);

// Solo un reinicio que conserva la memoria y el reloj RTC: pedido por software, pánico, perro
// guardián o CPU bloqueada (`causa_reinicio` de diagnostico.h).
bool reinicio_conserva_rtc(int causa);

// Restaura en `reloj` la hora de `copia` si el arranque `causa` la conserva, mágico y CRC valen
// y el reloj RTC (`rtc_us_ahora`) ha avanzado poco: la hora es la guardada más lo avanzado.
// Si no, no toca `reloj`.
ResultadoRestaurar restaurar_hora(const HoraGuardada& copia, int causa, uint64_t rtc_us_ahora,
                                  uint32_t ahora_s, RelojPared& reloj);

// Lee el cuerpo de PUT /api/hora: `epoch_s` y `desfase_min` obligatorios, `cambio` opcional
// (objeto con los dos, o null) y ningún otro campo. Todo o nada.
bool leer_hora(JsonObjectConst cuerpo, int64_t& epoch_s, int& desfase_min, CambioHora& cambio,
               std::vector<DetalleError>& errores);

// El grupo `hora` de /api/estado y la respuesta de GET y PUT /api/hora:
// {"valida":...,"epoch_s":...,"desfase_min":...,"minuto_del_dia":...,"edad_s":...,"cambio":...,
// "origen":...}. Sin hora, todo null salvo `valida`.
void hora_a_json(const RelojPared& reloj, uint32_t ahora_s, JsonObject destino);

}  // namespace setops
