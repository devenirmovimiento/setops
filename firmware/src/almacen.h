// Lo que la estación guarda en NVS: consignas, ajustes de la instalación (si lleva
// calentador, altitud, autocalibración del CO2), si la caja está fuera de servicio,
// nombre, WiFi, la contraseña de actualización, si esa contraseña protege también las
// escrituras de la API y el registro de los últimos arranques con el último uptime_s
// guardado (una vez por hora en marcha normal).
#pragma once

#include <Arduino.h>

#include <string>

#include "ajustes.h"
#include "arranques.h"
#include "composicion.h"
#include "consignas.h"
#include "funciones.h"
#include "placa.h"
#include "co2.h"
#include "riego.h"
#include "suelo.h"

namespace almacen {

// Abre la NVS. false si no se pudo: todo se lee entonces con sus valores de fábrica. No
// escribe por el puerto serie: se llama antes de abrirlo, para leer la polaridad.
bool iniciar();

// El código del ESP-IDF del último fallo al escribir en la NVS desde el arranque
// (`ESP_FAIL`, `ESP_ERR_NVS_NOT_ENOUGH_SPACE`...), o vacío si no ha habido ninguno. Va en
// `detalles` de los 500 de la API.
std::string codigo_ultimo_error();
// El grupo `nvs` de GET /api/placa: entradas usadas y libres de toda la partición y el
// último fallo al escribir.
setops::NvsPlaca ficha_nvs();

// Polaridad de las salidas (máscara de SALIDA_*, polaridad.h), en su propia clave: ni un
// firmware anterior ni unos ajustes guardados que no valgan la tocan. La primera vez que
// arranca un firmware con este ajuste, guarda la de fábrica del binario (las macros
// SETOPS_*_ACTIVO_BAJO de config.h); desde entonces manda lo guardado, con cualquier
// binario. Es lo primero que se lee en setup(), antes de configurar los pines.
uint8_t leer_polaridad();
// Guarda y relee para comprobar. No escribe si ya es la guardada.
bool guardar_polaridad(uint8_t activas_bajo);

// La composición de la estación (composicion.h: salidas, qué las conmuta, sus pines y los de
// los sensores), en su propia clave. La primera vez que arranca un firmware con composición
// (0.21.0) la deduce de la polaridad y de la potencia del ventilador sin cambiar ningún nivel
// de pin, con los pines de fábrica de config.h, y la deja escrita; desde entonces manda lo
// guardado. Si lo guardado no se entiende, la misma deducción sin salidas añadidas y
// `invalida` (no se sobrescribe). Se lee en setup() antes de configurar los pines, con la
// polaridad ya leída.
setops::ComposicionArranque leer_composicion(uint8_t activas_bajo, int ventilador_potencia_pct,
                                             bool calentador_instalado);
// Los pines de fábrica de config.h.
setops::PinesFabrica pines_de_fabrica();
// Guarda y relee para comprobar. No escribe si ya es la guardada.
bool guardar_composicion(const setops::Composicion& composicion);

// Consignas guardadas; las de fábrica si no hay ninguna o no valen. Si las escribió un
// firmware anterior al 0.29.0 y traen `humedad.rafaga_s` y `humedad.reposo_s`, se devuelven en
// `antigua` (si no es nullptr) para migrarlas a los ajustes.
setops::Consignas leer_consignas(setops::RafagaAntigua* antigua = nullptr);
// Guarda y relee para comprobar. false si no quedaron escritas. Van en dos claves: la de siempre
// (`consignas`), con unas que entiende un firmware anterior al 0.32.0, y las exactas en
// `consig_exac` solo si hacen falta; las de noche, igual (`funciones` y `noche_exac`).
bool guardar_consignas(const setops::Consignas& consignas);

// Parámetros de la luz, la recirculación y la bomba de rellenado (GET y PUT /api/funciones),
// en su propia clave (`funciones`); los de fábrica si no hay o no valen.
setops::Funciones leer_funciones();
// Guarda y relee para comprobar. false si no quedaron escritos.
bool guardar_funciones(const setops::Funciones& funciones);

// Calibración de las sondas de humedad del suelo (GET y PUT /api/calibracion/suelo), en su propia
// clave (`suelo_cal`); sin calibrar si no hay o no vale.
setops::CalibracionesSuelo leer_calibraciones_suelo();
// Guarda y relee para comprobar. false si no quedó escrita.
bool guardar_calibraciones_suelo(const setops::CalibracionesSuelo& calibraciones);

// Lo que hay que recordar de la bomba de rellenado entre arranques (rellenado.h, clave
// `rell_bloq`): 0, la causa de su bloqueo o que estaba llenando. 0 si no hay nada guardado.
uint8_t leer_rellenado();
// Guarda y relee para comprobar. No escribe si ya es lo guardado.
bool guardar_rellenado(uint8_t valor);

// Lo que hay que recordar del riego entre arranques (riego.h, clave `riego`).
setops::RiegoGuardado leer_riego();
// Guarda y relee para comprobar. No escribe si ya es lo guardado.
bool guardar_riego(const setops::RiegoGuardado& guardado);

// Lo que hay que recordar de la válvula de CO2 entre arranques (co2.h, clave `co2`).
setops::Co2Guardado leer_co2();
// Guarda y relee para comprobar. No escribe si ya es lo guardado.
bool guardar_co2(const setops::Co2Guardado& guardado);

// Nombre guardado, o `por_defecto` si no hay o no es válido.
std::string leer_nombre(const std::string& por_defecto);
// Guarda y relee para comprobar. false si no vale o no quedó escrito.
bool guardar_nombre(const std::string& nombre);

// Credenciales guardadas en el portal. false si no hay.
bool leer_wifi(String& ssid, String& clave);
// No escribe lo que ya está guardado igual.
bool guardar_wifi(const String& ssid, const String& clave);

// Ajustes guardados; los de fábrica si no hay o no valen. La primera vez que se leen
// tras actualizar desde un firmware sin ajustes, se migra el valor de la clave antigua
// `calentador` (la del portal) y se borra esa clave.
setops::Ajustes leer_ajustes();
// `salidas_activas_bajo` sale siempre de leer_polaridad(), no del texto de los ajustes.
// Guarda y relee para comprobar. false si no quedaron escritos. La polaridad va a su
// clave, y primero: si no queda escrita, los demás ajustes tampoco se tocan.
bool guardar_ajustes(const setops::Ajustes& ajustes);

// Si esta caja lleva calentador (solo hay uno para las dos). Atajo sobre los ajustes,
// para el portal.
bool leer_calentador();
// Lo que cambia el portal: guarda las dos cosas y conserva los demás ajustes.
bool guardar_instalacion(bool calentador_instalado, uint8_t salidas_activas_bajo);

// Si la caja está fuera de servicio (PUT /api/servicio y el portal): no regula nada hasta
// que se reactive. En servicio de fábrica. Vive en la NVS, que ni un reinicio ni una
// actualización por WiFi tocan.
bool leer_fuera_de_servicio();
// Guarda y relee para comprobar. false si no quedó escrito.
bool guardar_fuera_de_servicio(bool fuera);

// Contraseña de la actualización por WiFi (POST /api/ota). Vacía si no hay o no vale.
std::string leer_clave_ota();
// La guarda y borra la marca de «quitada a propósito»: vuelve a haber contraseña.
bool guardar_clave_ota(const std::string& clave);
// La quita a propósito (portal o PUT /api/clave): primero deja la marca `ota_quitada`, para
// que la `OTA_CLAVE` de secrets.h no se reinstale en el siguiente arranque, y después borra
// la guardada. false = no se pudo y sigue habiendo la contraseña que había.
bool quitar_clave_ota();
// true si la contraseña se quitó a propósito y nadie ha vuelto a poner una.
bool clave_ota_quitada();

// Si la contraseña de actualización protege también las escrituras de la API (el token
// de docs/api.md). Apagado de fábrica; sin contraseña no tiene efecto.
bool leer_api_protegida();
bool guardar_api_protegida(bool protegida);

// Registro de arranques (GET /api/registro). Vacío y con el contador a cero si no hay o
// el texto guardado no vale.
setops::RegistroArranques leer_registro();
// Guarda y relee para comprobar. false si no quedó escrito.
bool guardar_registro(const setops::RegistroArranques& registro);

// La última caída larga de la WiFi (recuperacion_red.h). false si no hay o no se entiende.
bool leer_caida_red(setops::CaidaRed& caida);
bool guardar_caida_red(const setops::CaidaRed& caida);

// Último uptime_s guardado del arranque en curso: con él se cierra en el siguiente. Se
// escribe al arrancar (0, si no lo era ya), una vez por hora y antes de un reinicio pedido;
// nada más, para no gastar la flash. false si no hay ninguno.
bool leer_uptime(uint32_t& uptime_s);
bool guardar_uptime(uint32_t uptime_s);

}  // namespace almacen
