// Formulario del portal de configuración (`POST /guardar`), sin servidor ni NVS: aquí
// están las reglas de lo que se acepta y de lo que se guarda. src/servidor.cpp lee los
// campos, llama a validar_portal() y escribe en la NVS lo que esta decide.
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

// Campos del formulario, tal como llegan (sin recortar ni normalizar).
struct FormularioPortal {
  std::string ssid;
  std::string clave;  // contraseña de la WiFi; vacía = conservar la guardada o red abierta
  std::string nombre;
  bool calentador = false;
  bool fuera_de_servicio = false;  // casilla «Dejar la caja fuera de servicio»
  std::string clave_ota;  // contraseña de actualización nueva; vacía = conservar
  bool quitar_ota = false;
  bool api_protegida = false;
  std::string clave_ota_actual;  // «Contraseña de actualización actual»
  // Casillas «se activa a nivel bajo» de cada salida: máscara de SALIDA_* (polaridad.h).
  uint8_t salidas_activas_bajo = 0;
};

// Lo que la estación tiene guardado cuando llega el formulario.
struct EstadoPortal {
  std::string ssid;       // red WiFi guardada; vacía si no hay
  std::string clave_ota;  // contraseña de actualización guardada en la NVS; vacía si no hay
  // Contraseña de actualización de secrets.h, si es la que vale (ninguna en la NVS que la
  // tape ni la marca de «quitada a propósito»); vacía si no hay. Para sustituirla por otra
  // en la NVS o para quitarla hay que saberla.
  std::string clave_ota_fija;
  bool api_protegida = false;  // la casilla del token, tal como está guardada
  uint8_t salidas_activas_bajo = 0;  // la polaridad guardada
};

// `borrar` quita la que haya, sea la de la NVS o la de secrets.h: quien guarda deja además
// la marca de «quitada a propósito» para que la de secrets.h no vuelva en el arranque.
enum class CambioClaveOta { conservar, guardar, borrar };

// Lo que hay que guardar. Si `valido` es false no se guarda nada y `error` dice por qué.
struct CambiosPortal {
  bool valido = false;
  std::string error;
  std::string nombre;  // normalizado
  bool calentador = false;
  bool fuera_de_servicio = false;
  bool guardar_wifi = false;  // false = misma red y sin contraseña nueva: se conserva
  std::string ssid;           // recortado
  std::string clave;
  CambioClaveOta clave_ota = CambioClaveOta::conservar;
  std::string clave_ota_nueva;  // solo con CambioClaveOta::guardar
  bool api_protegida = false;
  uint8_t salidas_activas_bajo = 0;
};

// true si el formulario cambia la contraseña de actualización, la quita o cambia la
// casilla del token respecto a lo guardado.
bool portal_toca_la_clave_ota(const FormularioPortal& formulario, const EstadoPortal& estado);

// true si el formulario cambia la polaridad de alguna salida respecto a lo guardado.
bool portal_cambia_la_polaridad(const FormularioPortal& formulario, const EstadoPortal& estado);

// Valida el formulario entero. Con una contraseña de actualización vigente (la de la NVS
// o, si no hay, la de secrets.h), todo lo que la cambie, la quite, cambie la casilla del token o cambie la polaridad de
// una salida exige la actual (se compara en tiempo constante, como en `POST /api/ota`);
// sin ella, ni siquiera la WiFi o el nombre de esa petición se guardan. Cambiar solo la
// WiFi, el nombre, el calentador o si la caja está fuera de servicio no la pide.
CambiosPortal validar_portal(const FormularioPortal& formulario, const EstadoPortal& estado);

}  // namespace setops
