// Salidas físicas de los actuadores. Qué se enciende lo decide el lazo de control de
// lib/setops_core (control.h); aquí solo se llevan sus decisiones a los pines.
#pragma once

#include <stdint.h>

#include "control.h"

namespace salidas {

// Configura los pines y lo deja todo apagado. Es lo primero que hace setup().
void iniciar();

// Si la salida del ventilador se regula por PWM: no con ella en relé (config.h) ni si el
// periférico no se pudo configurar; entonces es todo o nada y gira al 100 %.
bool ventilador_regulable();

// Todo apagado ya, sin esperar al lazo (antes de reiniciar, por ejemplo).
void apagar_todo();

// Lleva a los pines la última decisión del lazo. Se llama en cada vuelta de loop(): el
// arranque del ventilador (ventilador.h) se cuenta aquí, en milisegundos.
void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms);

}  // namespace salidas
