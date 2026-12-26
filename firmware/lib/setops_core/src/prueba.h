// Prueba de una salida para comprobar el cableado (`POST /api/prueba` de docs/api.md):
// enciende un actuador unos segundos, o lo hace parpadear, y lo apaga sola. Es la única
// forma de encender algo sin que lo pida el lazo y sin mirar los sensores, y por eso va
// tan acotada: segundos contados, un actuador cada vez, espera entre dos pruebas del
// mismo y siempre con la contraseña de actualización (api.cpp). Lógica pura.
//
// Aquí solo se lleva el reloj de la prueba. Quien enciende es el lazo
// (`EntradasControl::prueba`), con su tiempo máximo y sus bloqueos de siempre.
#pragma once

#include <stdint.h>

#include "estado.h"
#include "funcion.h"

namespace setops {

// Una salida de la estación por su posición en la composición (composicion.h): 0 a 3 las
// cuatro de siempre, con nombre, y de SALIDAS_FIJAS a MAX_SALIDAS - 1 las añadidas
// (actuador_de_indice()). Ninguno es «ninguna salida».
enum class Actuador : int8_t {
  Ninguno = -1,
  AtomizadorA = 0,
  AtomizadorB = 1,
  Ventilador = 2,
  Calentador = 3,
};

// La salida en esa posición; Ninguno si no es una posición válida.
constexpr Actuador actuador_de_indice(int indice) {
  return indice >= 0 && indice < MAX_SALIDAS ? static_cast<Actuador>(indice) : Actuador::Ninguno;
}
// La posición de esa salida; -1 para Ninguno.
constexpr int indice_de(Actuador actuador) { return static_cast<int>(actuador); }
// Si es una de las cuatro de siempre.
constexpr bool es_fija(Actuador actuador) {
  return indice_de(actuador) >= 0 && indice_de(actuador) < SALIDAS_FIJAS;
}

// El id de docs/api.md de las cuatro de siempre («atomizador_a»...); nullptr para Ninguno y
// para las añadidas, cuyo id está en la composición.
const char* id_actuador(Actuador actuador);
// La de siempre con ese id; Ninguno si no es ninguna de las cuatro.
Actuador actuador_por_id(const char* id);

// Segundos encendido que admite una prueba, sumando todas sus repeticiones, según la función
// de la salida (funcion.h): lo que calienta o moja, la mitad que un ventilador. Para las
// cuatro de siempre se sabe por la posición; para una añadida sin su función, 0.
uint32_t prueba_maxima_s(Actuador actuador);
// Veces que se enciende en una prueba (parpadeo), con este tiempo apagado entre dos.
constexpr uint32_t PRUEBA_REPETICIONES_MAXIMAS = 3;
constexpr uint32_t PRUEBA_APAGADO_MS = 1000;
// Espera entre el final de una prueba y la siguiente del mismo actuador.
constexpr uint32_t PRUEBA_ESPERA_S = 60;

// true si esa duración y esas repeticiones valen para ese actuador: de 1 s en adelante,
// de 1 a PRUEBA_REPETICIONES_MAXIMAS veces y sin pasar en total de prueba_maxima_s().
bool prueba_valida(Actuador actuador, uint32_t duracion_s, uint32_t repeticiones);
// Lo mismo para una salida de esa función (`calienta`: una luz declarada así).
bool prueba_valida(Funcion funcion, uint32_t duracion_s, uint32_t repeticiones,
                   bool calienta = false);

enum class ResultadoPrueba {
  Aceptada,
  Invalida,     // actuador, duración o repeticiones fuera de rango
  EnCurso,      // ya hay una prueba, de este actuador o de otro
  Espera,       // hace menos de PRUEBA_ESPERA_S de la última de este actuador
  NoInstalado,  // la caja no lleva ese actuador
  Bloqueado,    // en pausa de seguridad por `tiempo_maximo` o `sin_efecto`
  EnPausa,      // pausa de mantenimiento: hay alguien con la caja abierta
};

class PruebaSalidas {
 public:
  // `estado` es el de ese actuador en la última decisión del lazo y `en_pausa`, si hay
  // pausa de mantenimiento. `ahora_ms` son milisegundos desde el arranque, en 64 bits:
  // no se desbordan. Solo empieza la prueba si devuelve Aceptada.
  ResultadoPrueba pedir(Actuador actuador, uint32_t duracion_s, uint32_t repeticiones,
                        uint64_t ahora_ms, const EstadoActuador& estado, bool en_pausa);
  // Lo mismo para cualquier salida, también una añadida, con su función (que da el máximo).
  ResultadoPrueba pedir(Actuador actuador, Funcion funcion, uint32_t duracion_s,
                        uint32_t repeticiones, uint64_t ahora_ms, const EstadoActuador& estado,
                        bool en_pausa, bool calienta = false);
  // La corta ya (empieza una pausa de mantenimiento). La espera cuenta desde aquí.
  void cortar(uint64_t ahora_ms);

  bool activa(uint64_t ahora_ms) const { return actuador(ahora_ms) != Actuador::Ninguno; }
  // El actuador en prueba; Ninguno si no hay o ya terminó.
  Actuador actuador(uint64_t ahora_ms) const;
  // true en los tramos encendidos de la prueba; false entre repeticiones y sin prueba.
  bool encendida(uint64_t ahora_ms) const;
  // Segundos que le quedan, hacia arriba; 0 si no hay prueba.
  uint32_t restante_s(uint64_t ahora_ms) const;
  // Segundos que faltan para poder probar otra vez ese actuador; 0 si ya se puede.
  uint32_t espera_restante_s(Actuador actuador, uint64_t ahora_ms) const;

 private:
  uint64_t total_ms() const;

  Actuador actuador_ = Actuador::Ninguno;
  uint64_t desde_ms_ = 0;
  uint32_t duracion_ms_ = 0;
  uint32_t repeticiones_ = 0;
  // Final de la última prueba de cada actuador (previsto o por corte).
  bool hubo_[MAX_SALIDAS] = {};
  uint64_t fin_ms_[MAX_SALIDAS] = {};
};

}  // namespace setops
