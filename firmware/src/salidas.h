// Salidas físicas de los actuadores. Qué se enciende lo decide el lazo de control de
// lib/setops_core (control.h); aquí solo se llevan sus decisiones a los pines.
#pragma once

#include <stdint.h>

#include "control.h"

namespace salidas {

// Configura los pines y lo deja todo apagado, cada salida con su polaridad
// (`activas_bajo`, máscara de SALIDA_* de polaridad.h, leída de la NVS): el nivel de
// apagado es el correcto desde la primera escritura. Hasta entonces los pines están como
// los deja el reset, en alta impedancia. Es lo primero que hace setup() tras leerla.
void iniciar(uint8_t activas_bajo);

// La polaridad con la que se configuraron los pines. No cambia hasta el siguiente
// arranque: cambiar el ajuste reinicia la placa.
uint8_t polaridad();

// Si la salida del ventilador se regula por PWM: no con ella activa a nivel bajo (un
// relé) ni si el periférico no se pudo configurar; entonces es todo o nada y gira al 100 %.
bool ventilador_regulable();

// Todo apagado ya, sin esperar al lazo (antes de reiniciar, por ejemplo).
void apagar_todo();

// Lleva a los pines la última decisión del lazo. Se llama en cada vuelta de loop(): el
// arranque del ventilador (ventilador.h) se cuenta aquí, en milisegundos.
void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms);

}  // namespace salidas
