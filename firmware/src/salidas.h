// Salidas físicas de los actuadores. Qué se enciende lo decide el lazo de control de
// lib/setops_core (control.h); aquí solo se llevan sus decisiones a los pines, salida a
// salida según la composición del arranque (composicion.h).
#pragma once

#include <stdint.h>

#include "composicion.h"
#include "control.h"

namespace salidas {

// Configura los pines de todas las salidas de la composición y lo deja todo apagado, cada una
// con su polaridad (`activas_bajo`, máscara de SALIDA_* de polaridad.h leída de la NVS, para
// las cuatro de siempre; la suya en la composición para las añadidas): el nivel de apagado es
// el correcto desde la primera escritura. Orden: primero el pin de cada salida (las cuatro de
// siempre y luego las añadidas), después los de pulso de los atomizadores que lo lleven y al
// final el PWM de las que se regulan. Hasta entonces los pines están como los deja el reset,
// en alta impedancia; los que la composición no usa siguen así. Es lo primero que hace setup()
// tras leerla. Qué conmuta cada salida decide si se regula por PWM: solo las que lo
// piden (ventiladores y luces) con un MOSFET activo a nivel alto, como mucho MAX_PWM (canales LEDC 0 a 3, en orden); un relé,
// aunque sea activo a nivel alto (KY-019), nunca.
void iniciar(uint8_t activas_bajo, const setops::Composicion& composicion);

// La composición con la que se configuraron los pines. Como la polaridad, no cambia hasta
// el siguiente arranque.
const setops::Composicion& composicion();

// La polaridad con la que se configuraron los pines. No cambia hasta el siguiente
// arranque: cambiar el ajuste reinicia la placa.
uint8_t polaridad();

// Si la salida en la posición `i` de la composición se activa a nivel bajo.
bool activa_bajo(int i);

// Si la salida en la posición `i` se regula por PWM: solo si su conmutador lo admite
// (composicion.h, `admite_pwm`) y el periférico se pudo configurar; si no, es todo o nada y
// gira al 100 %. `canal` (puede ser nullptr) recibe su canal LEDC.
bool regulable(int i, int* canal = nullptr);
// regulable() del ventilador de siempre.
bool ventilador_regulable();

// Si el pin de la salida en la posición `i` se configuró al arrancar. Una de las cuatro de
// siempre que no estaba instalada, no: instalarla pide reiniciar.
bool configurada(int i);

// Todo apagado ya, sin esperar al lazo (antes de reiniciar, por ejemplo).
void apagar_todo();

// Lleva a los pines la última decisión del lazo. Se llama en cada vuelta de loop(): el
// arranque de cada ventilador regulado (ventilador.h) y el pulso de los atomizadores se
// cuentan aquí, en milisegundos.
void aplicar(const setops::SalidasControl& decision, uint32_t ahora_ms);

}  // namespace salidas
