"use client";

import { useState } from "react";

/**
 * Una cifra que se actualiza en vivo (la de una medida de la caja). Cuando cambia respecto a
 * la que se veía, su fondo destella un momento con el color de su magnitud y se apaga
 * (`.valor-vivo[data-destello]`, componentes/medidas.css): se ve qué lectura acaba de moverse.
 * Al cargar la página no destella (no ha cambiado nada) ni tampoco sin JavaScript, donde la
 * cifra se pinta tal cual; con «reducir movimiento», tampoco.
 *
 * `valor` es la cifra ya redondeada: un cambio que no se ve no destella.
 */
export function ValorVivo({ valor }: { valor: string }) {
  // La cifra anterior y cuántas veces ha cambiado: el patrón de React para guardar algo de
  // la pintada anterior, sin efecto. Cada cambio da otra `key`, y la animación vuelve a empezar.
  const [anterior, setAnterior] = useState(valor);
  const [cambios, setCambios] = useState(0);
  if (valor !== anterior) {
    setAnterior(valor);
    setCambios(cambios + 1);
  }
  // Sin cambios, la cifra tal cual: lo mismo que pinta el servidor.
  if (cambios === 0) return valor;
  return (
    <span key={cambios} className="valor-vivo" data-destello="">
      {valor}
    </span>
  );
}
