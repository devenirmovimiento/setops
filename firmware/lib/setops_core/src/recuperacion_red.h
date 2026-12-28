// Qué hace la placa para volver a la WiFi cuando la pierde o no la encuentra al arrancar, y la
// cuenta de lo que ha hecho (capacidad `recuperacion_red`, `red.recuperacion` en GET /api/placa).
// Tres pasos, del que menos molesta al que más: volver a intentar la conexión, reiniciar la radio
// entera y, como último recurso y solo en un momento seguro, reiniciar la placa. Lógica pura, con
// tests nativos; src/red.cpp la llama en cada vuelta y hace lo que dice.
#pragma once

#include <stdint.h>

#include <string>

#include "estado.h"
#include "control.h"

namespace setops {

struct RedPlaca;

// Reintento de la red guardada. Con alguien conectado al portal, más espaciado: el intento cambia
// de canal y lo corta un momento, pero un móvil que se queda conectado no puede parar los intentos.
constexpr uint32_t REINTENTO_RED_MS = 30UL * 1000UL;
constexpr uint32_t REINTENTO_RED_CON_CLIENTES_MS = 2UL * 60UL * 1000UL;
// Apagar y encender la radio: al llevar esto sin red y después cada tanto. Con alguien en el
// portal se espera más: le tira la conexión.
constexpr uint32_t REINICIO_RADIO_MS = 3UL * 60UL * 1000UL;
constexpr uint32_t REPETIR_REINICIO_RADIO_MS = 5UL * 60UL * 1000UL;
constexpr uint32_t REINICIO_RADIO_CON_CLIENTES_MS = 10UL * 60UL * 1000UL;
// Reiniciar la placa: a los 30 min sin red; si no sirve, el doble cada vez, hasta uno al día. Un
// router apagado una semana no puede tener la caja reiniciándose cada media hora.
constexpr uint32_t REINICIO_PLACA_MS = 30UL * 60UL * 1000UL;
constexpr uint32_t REINICIO_PLACA_MAXIMO_MS = 24UL * 60UL * 60UL * 1000UL;
// Cada cuánto se guarda en la NVS cómo va una caída larga.
constexpr uint32_t GUARDAR_CAIDA_MS = 60UL * 60UL * 1000UL;

// Lo último que se hizo antes de volver a tener red. Se guarda como número: no cambiar los valores.
enum class PasoRed : uint8_t {
  Ninguno = 0,
  Reintento = 1,
  Radio = 2,
  Placa = 3,
  // La placa arrancó por otra razón (alguien la desenchufó) y entonces conectó.
  Arranque = 4,
};
const char* id_paso_red(PasoRed paso);  // "reintento"…; nullptr con Ninguno

// Códigos propios de `ultimo_error`, fuera de los del ESP-IDF (wifi_err_reason_t, hasta 212).
constexpr uint8_t ERROR_RED_NINGUNO = 0;
constexpr uint8_t ERROR_RED_NO_EMPIEZA = 255;  // el ESP-IDF rechazó empezar el intento
// Clase del motivo por el que falló la conexión: "red_no_vista", "clave_rechazada",
// "senal_perdida", "router_rechaza", "no_empieza" u "otro".
const char* clase_error_red(uint8_t codigo);

// Una caída larga (REINICIO_RADIO_MS o más), también si la placa se reinicia en medio. Vive en la
// NVS: es lo que queda para saber qué pasó cuando alguien ya ha desenchufado la placa.
struct CaidaRed {
  uint32_t reintentos = 0;
  uint32_t reinicios_radio = 0;
  uint32_t reinicios_placa = 0;
  uint32_t sin_red_s = 0;
  uint8_t ultimo_error = ERROR_RED_NINGUNO;
  // Los aparatos que llegó a haber a la vez en el portal.
  uint8_t clientes_portal = 0;
  PasoRed resuelta_con = PasoRed::Ninguno;  // Ninguno: sigue sin red
  // La placa va a reiniciarse por esto: el arranque siguiente es cosa suya.
  bool reinicio_propio = false;

  std::string serializar() const;
  // false, sin tocar nada, si el texto no vale.
  bool cargar(const char* texto);
};

enum class AccionRed : uint8_t { Nada, Reintentar, ReiniciarRadio, ReiniciarPlaca };

struct EntradaRed {
  bool conectada = false;
  bool hay_credenciales = false;
  bool portal_manual = false;  // abierto con el botón BOOT: alguien lo está usando
  uint8_t clientes_portal = 0;
  // Reiniciar la placa ahora no toca nada en marcha (reinicio_seguro()).
  bool puede_reiniciar = false;
  uint32_t ahora_ms = 0;  // millis(): aguanta su desbordamiento
};

class RecuperacionRed {
 public:
  // Al arrancar, con lo que hubiera guardado: una caída sin resolver sigue siendo la misma.
  void restaurar(const CaidaRed& guardada);
  // Qué toca hacer ahora. Quien llama lo hace siempre.
  AccionRed atender(const EntradaRed& entrada);
  // Una conexión que falla o se pierde, con su motivo.
  void error(uint8_t codigo);
  // Hay que guardar ultima() en la NVS; preguntarlo lo da por hecho.
  bool toca_guardar();

  bool hay_ultima() const { return hay_ultima_; }
  const CaidaRed& ultima() const { return ultima_; }
  void rellenar(RedPlaca& red) const;

 private:
  void empezar_ultima();

  bool iniciada_ = false;
  uint32_t anterior_ms_ = 0;
  // De la caída en curso, en este arranque.
  uint64_t sin_red_ms_ = 0;
  uint32_t desde_intento_ms_ = 0;
  uint32_t desde_radio_ms_ = 0;
  uint32_t desde_guardado_ms_ = 0;
  uint32_t resto_ms_ = 0;
  CaidaRed actual_;
  PasoRed paso_ = PasoRed::Arranque;
  bool hay_ultima_ = false;
  bool abierta_ = false;  // ultima_ es la caída en curso
  bool guardar_ = false;
  CaidaRed ultima_;
  // Desde el arranque.
  uint32_t reintentos_ = 0;
  uint32_t reinicios_radio_ = 0;
  uint8_t ultimo_error_ = ERROR_RED_NINGUNO;
  uint8_t clientes_ = 0;
};

// Cuánto hay que llevar sin red, en este arranque, para reiniciar la placa si ya se ha reiniciado
// `veces` por la misma caída.
uint32_t espera_reinicio_placa_ms(uint32_t veces);

// Si un reinicio no corta nada ni se salta una salvaguarda: apagado todo lo que calienta, moja,
// enfría, seca o da gas (la luz y los ventiladores sí pueden ir, vuelven solos) y sin ninguna
// pausa de seguridad en curso, que un reinicio olvidaría.
bool reinicio_seguro(const SalidasControl& salidas);

}  // namespace setops
