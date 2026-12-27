// Qué hace cada salida de la estación (su función) y los límites de la composición. Las cuatro
// salidas de siempre tienen su función fija; las que se añaden (`PUT /api/composicion`) la
// eligen al crearse y no la cambian nunca. Lógica pura (sin Arduino). Contrato: docs/api.md,
// «/api/composicion».
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

// Salidas como mucho: las cuatro de siempre y seis añadidas.
constexpr int MAX_SALIDAS = 10;
// Las cuatro de siempre: atomizador_a, atomizador_b, ventilador y calentador, en las
// posiciones 0 a 3 de la composición, de la API y del historial.
constexpr int SALIDAS_FIJAS = 4;
constexpr int MAX_EXTRAS = MAX_SALIDAS - SALIDAS_FIJAS;
// Canales del periférico LEDC que usa el firmware (0 a 3), todos a 25 kHz y 10 bits: como
// mucho cuatro salidas regulables por PWM.
constexpr int MAX_PWM = 4;

enum class Funcion : uint8_t {
  // Atomizadores: suben la humedad por histéresis sobre el SHT45 y comparten ráfagas.
  Humedad,
  // Ventiladores de extracción: CO2 alto y renovación periódica.
  Extraccion,
  // Calentadores: suben la temperatura por histéresis sobre el SHT45.
  Calor,
  // Luz: encendida dentro de su horario (`/api/funciones`) si la placa tiene hora.
  Luz,
  // Recirculación del aire de dentro: periódica y, si se pide, mientras hay niebla.
  Recirculacion,
  // Bomba de rellenado del depósito, con el flotador (rellenado.h). Como mucho una.
  Rellenado,
  // Riego del suelo, por humedad o por horario (riego.h). Como mucho una.
  Riego,
  // Deshumidificador: baja la humedad por encima de su máximo (secado.h). Como mucho uno.
  Secado,
  // Aparato de frío: baja la temperatura por encima de su máximo (frio.h). Como mucho uno.
  Frio,
  // Electroválvula de CO2 para plantas (co2.h). Como mucho una.
  Co2,
};

constexpr const char* ID_HUMEDAD = "humedad";
constexpr const char* ID_EXTRACCION = "extraccion";
constexpr const char* ID_CALOR = "calor";
constexpr const char* ID_LUZ = "luz";
constexpr const char* ID_RECIRCULACION = "recirculacion";
constexpr const char* ID_RELLENADO = "rellenado";
constexpr const char* ID_RIEGO = "riego";
constexpr const char* ID_SECADO = "secado";
constexpr const char* ID_FRIO = "frio";
constexpr const char* ID_CO2 = "co2";

const char* id_funcion(Funcion funcion);
// false si el texto no es el id de ninguna función, ni siquiera de las previstas.
bool funcion_desde_id(const std::string& id, Funcion& funcion);

// Si este firmware sabe controlar salidas de esa función. Hoy, todas: la lista
// queda para una función que llegue más adelante.
constexpr bool funcion_soportada(Funcion funcion) {
  return funcion == Funcion::Humedad || funcion == Funcion::Extraccion ||
         funcion == Funcion::Calor || funcion == Funcion::Luz ||
         funcion == Funcion::Recirculacion || funcion == Funcion::Rellenado ||
         funcion == Funcion::Riego || funcion == Funcion::Secado ||
         funcion == Funcion::Frio || funcion == Funcion::Co2;
}

// Segundos encendido que admite una prueba de salida (POST /api/prueba), sumando sus
// repeticiones: lo que calienta o moja, el deshumidificador y el frío, 5; lo demás, 10. Una luz declarada como que calienta
// (`calienta` en la composición) también 5. La válvula del CO2, 2: es un gas asfixiante.
constexpr uint32_t PRUEBA_MAXIMA_VENTILADOR_S = 10;
constexpr uint32_t PRUEBA_MAXIMA_OTROS_S = 5;
constexpr uint32_t PRUEBA_MAXIMA_CO2_S = 2;
constexpr uint32_t prueba_maxima_funcion_s(Funcion funcion, bool calienta = false) {
  return funcion == Funcion::Co2 ? PRUEBA_MAXIMA_CO2_S
         : funcion == Funcion::Extraccion || funcion == Funcion::Recirculacion ||
                 (funcion == Funcion::Luz && !calienta)
             ? PRUEBA_MAXIMA_VENTILADOR_S
             : PRUEBA_MAXIMA_OTROS_S;
}

// Si una salida de esa función se puede regular por PWM (con un MOSFET activo a nivel alto): los
// ventiladores y la luz. Lo que moja o calienta va siempre todo o nada.
constexpr bool funcion_regulable(Funcion funcion) {
  return funcion == Funcion::Extraccion || funcion == Funcion::Recirculacion ||
         funcion == Funcion::Luz;
}
// Si pide un canal PWM sin decir nada: la extracción, como siempre; las demás hay que pedirlo.
constexpr bool pide_pwm_de_fabrica(Funcion funcion) { return funcion == Funcion::Extraccion; }

// La función de cada una de las cuatro de siempre, en su orden.
constexpr Funcion FUNCIONES_FIJAS[SALIDAS_FIJAS] = {Funcion::Humedad, Funcion::Humedad,
                                                     Funcion::Extraccion, Funcion::Calor};

}  // namespace setops
