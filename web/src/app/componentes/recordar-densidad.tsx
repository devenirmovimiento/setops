"use client";

// Recuerda en este dispositivo la densidad del inicio que alguien acaba de elegir («tarjetas» o
// «compacta», src/lib/inicio.ts). El conmutador son enlaces con `?densidad=` (funciona sin
// JavaScript); con JavaScript, al pintarse con esa elección se guarda en una cookie de
// preferencia, como las cajas fijadas de la barra (navegacion.tsx), y la próxima visita sin el
// parámetro la respeta. «Estaciones» recuerda igual su forma, tarjetas o tabla
// (src/lib/lista-estaciones.ts). No es un POST: también vale en la demo, que no escribe nada en la web.

import { useEffect } from "react";

/** `cookie` y `duracion_s` llegan del servidor (`COOKIE_DENSIDAD` y `DURACION_DENSIDAD_S`): src/lib/inicio.ts lee la base y no entra en el navegador. */
export function RecordarDensidad({ densidad, cookie, duracion_s }: { densidad: string; cookie: string; duracion_s: number }) {
  useEffect(() => {
    document.cookie = `${cookie}=${densidad}; path=/; max-age=${duracion_s}; samesite=lax`;
  }, [densidad, cookie, duracion_s]);
  return null;
}
