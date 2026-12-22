// Actualización del firmware por HTTP (`POST /api/ota` de docs/api.md), sin red ni
// flash: aquí están la contraseña, la validación de cabeceras y la máquina de estados
// de la subida. src/actualizador.cpp pone la escritura real y src/servidor.cpp la
// conecta al servidor web.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include <functional>
#include <string>
#include <utility>

#include "api.h"

namespace setops {

constexpr size_t CLAVE_OTA_MINIMA = 8;
constexpr size_t CLAVE_OTA_MAXIMA = 64;
// Una subida que no ha terminado en este tiempo se corta: mientras dura, el lazo de
// control está parado (con todo apagado) y no puede quedarse así por un cliente lento.
constexpr uint32_t OTA_TIEMPO_MAXIMO_MS = 180000;
// El firmware nuevo se da por bueno cuando el bucle principal lleva este tiempo
// dando vueltas. Si se reinicia antes, el cargador de arranque vuelve al anterior.
constexpr uint32_t OTA_CONFIRMACION_S = 60;
// Tras aceptar un firmware, la estación se reinicia este tiempo después de responder, para
// que la respuesta llegue entera. Es lo que dice `reinicio_s`: múltiplo de 1000 para que
// el número entero de segundos sea exacto.
constexpr uint32_t OTA_REINICIO_MS = 2000;
static_assert(OTA_REINICIO_MS % 1000 == 0, "reinicio_s tiene que ser exacto");
// Primer byte de toda imagen de aplicación del ESP32.
constexpr uint8_t OTA_BYTE_MAGICO = 0xE9;
constexpr const char* TIPO_BINARIO = "application/octet-stream";

// De 8 a 64 caracteres ASCII imprimibles y sin espacios (viaja en una cabecera HTTP).
bool clave_ota_valida(const std::string& clave);

// La contraseña que vale al arrancar. `guardada` es la de la NVS (la del portal o la de
// `PUT /api/clave`) y manda siempre; `fija`, la `OTA_CLAVE` de secrets.h con la que se compiló
// (vacía si no hay o no vale), que solo cuenta sin ninguna guardada y si `quitada` es false:
// con la marca de «quitada a propósito» de la NVS no vuelve aunque el binario la traiga.
// Vacía = sin contraseña (OTA desactivado).
std::string clave_ota_vigente(const std::string& guardada, const std::string& fija, bool quitada);

// true si en este arranque hay que guardar en la NVS la de secrets.h: la primera vez, sin
// ninguna guardada y sin la marca de «quitada a propósito».
bool toca_guardar_clave_fija(const std::string& guardada, const std::string& fija, bool quitada);

// Compara sin salir en la primera diferencia, para que el tiempo de respuesta no
// diga cuántos caracteres del principio se han acertado.
bool iguales_tiempo_constante(const std::string& a, const std::string& b);

// Saca el token de una cabecera `Authorization: Bearer <token>`. false si no es Bearer
// o viene vacío.
bool token_bearer(const std::string& cabecera, std::string& token);

// 32 dígitos hexadecimales, en mayúsculas o minúsculas.
bool md5_valido(const std::string& md5);

// Cabeceras de la petición, tal como llegan.
struct CabecerasOta {
  std::string metodo;  // en mayúsculas
  bool tiene_autorizacion = false;
  std::string autorizacion;
  std::string tipo_contenido;
  long long longitud = -1;  // Content-Length; -1 si no viene
  std::string md5;          // cabecera X-MD5
};

// Quien escribe de verdad en la partición OTA libre (en la placa, `Update`).
class EscritorOta {
 public:
  virtual ~EscritorOta() = default;
  // Bytes que caben en la partición libre; 0 si no hay partición OTA.
  virtual size_t capacidad() const = 0;
  // true si el firmware en marcha viene de un OTA y aún no se ha confirmado: hasta
  // entonces no se puede escribir otro.
  virtual bool pendiente_de_confirmar() const = 0;
  virtual bool iniciar(size_t tamano, const std::string& md5, std::string& error) = 0;
  virtual bool escribir(const uint8_t* datos, size_t cuantos, std::string& error) = 0;
  // Comprueba el MD5 y la imagen y la deja marcada para el siguiente arranque.
  virtual bool terminar(std::string& error) = 0;
  virtual void abortar() = 0;
};

// Una subida de firmware, de las cabeceras al último byte. El orden de uso es
// empezar() → recibir()* → terminar(), o cortar() si la conexión se cae.
class ActualizacionOta {
 public:
  enum class Fase {
    Reposo,      // sin subida en curso
    Recibiendo,  // escribiendo en la partición libre, actuadores apagados
    Descartando, // la subida ya ha fallado; se lee el resto para poder responder
    Completa,    // firmware escrito y validado: toca reiniciar
  };

  // `clave` vacía = OTA desactivado. `apagar_actuadores` se llama antes de escribir
  // nada; `alimentar_perro`, en cada paso que puede tardar.
  ActualizacionOta(EscritorOta& escritor, std::string clave,
                   std::function<void()> apagar_actuadores,
                   std::function<void()> alimentar_perro = nullptr);

  bool habilitado() const { return !clave_.empty(); }
  // `PUT /api/clave`: la contraseña nueva vale desde la siguiente subida; vacía la desactiva.
  void cambiar_clave(std::string clave) { clave_ = std::move(clave); }
  Fase fase() const { return fase_; }
  // true mientras el lazo de control debe estar parado con todo apagado.
  bool en_curso() const { return fase_ == Fase::Recibiendo || fase_ == Fase::Descartando; }
  bool reinicio_pendiente() const { return fase_ == Fase::Completa; }
  size_t recibidos() const { return recibidos_; }

  // Con las cabeceras leídas y antes del cuerpo. true = aceptada, hay que pasarle el
  // cuerpo. false = rechazada sin tocar nada: respuesta() lleva el error y lo correcto
  // es enviarlo y cerrar la conexión sin leer el cuerpo.
  bool empezar(const CabecerasOta& cabeceras, uint32_t ahora_ms);

  // Un trozo del cuerpo. false = se ha agotado el tiempo: hay que cortar la conexión
  // (ya se ha abortado la escritura).
  bool recibir(const uint8_t* datos, size_t cuantos, uint32_t ahora_ms);

  // Fin del cuerpo. Deja en respuesta() el resultado definitivo.
  void terminar();

  // La conexión se cayó o se cortó: se aborta la escritura y se vuelve a Reposo. El
  // firmware en marcha no se ha tocado.
  void cortar();

  const Respuesta& respuesta() const { return respuesta_; }

 private:
  void fallar(const Respuesta& respuesta);

  EscritorOta& escritor_;
  std::string clave_;
  std::function<void()> apagar_actuadores_;
  std::function<void()> alimentar_perro_;
  Fase fase_ = Fase::Reposo;
  size_t esperados_ = 0;
  size_t recibidos_ = 0;
  uint32_t desde_ms_ = 0;
  std::string md5_;
  Respuesta respuesta_;
};

// Decide cuándo dar por bueno un firmware recién llegado por OTA.
class ConfirmacionArranque {
 public:
  // `pendiente`: el firmware en marcha está a prueba (viene de un OTA sin confirmar).
  explicit ConfirmacionArranque(bool pendiente = false) : pendiente_(pendiente) {}

  bool pendiente() const { return pendiente_; }

  // Se llama desde el bucle principal. Devuelve true una sola vez: cuando toca
  // confirmar el firmware.
  bool toca_confirmar(uint32_t uptime_s);

 private:
  bool pendiente_;
};

}  // namespace setops
