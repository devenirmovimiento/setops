"use client";

// Ayuda en su sitio: un botón «?» junto a un término o un control que despliega su definición
// breve y el enlace a su entrada del glosario (/referencia/ayuda). El texto sale de
// src/lib/glosario.ts, la misma fuente que el glosario, así que no pueden decir cosas
// distintas.
//
// Usa el atributo `popover` del navegador: el botón lo abre y lo cierra sin JavaScript
// (`popovertarget`), con el teclado (Intro o Espacio) y sin pasar el ratón; Escape o pulsar
// fuera lo cierran y el navegador dice al lector de pantalla si está desplegado. Es «use client» solo por
// `useId`, para que dos ayudas del mismo término en una página no repitan `id`; el servidor
// la pinta entera.

import { useId } from "react";
import { enlaceGlosario, terminoDe, type ClaveGlosario } from "@/lib/glosario";
import Link from "./enlace";
import { Boton } from "./boton";

export function AyudaTermino({ clave }: { clave: ClaveGlosario }) {
  const t = terminoDe(clave);
  const id = `ayuda-${clave}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <span className="termino-ayuda" data-ayuda-termino={clave}>
      <Boton type="button" variante="plano" className="boton-ayuda" popoverTarget={id} aria-label={`Qué es «${t.termino}»`}>
        ?
      </Boton>
      <span id={id} popover="auto" className="ayuda-desplegada" role="note">
        <strong className="ayuda-desplegada-titulo">{t.termino}</strong>
        <span className="ayuda-desplegada-texto">{t.breve}</span>
        <Link href={enlaceGlosario(clave)} className="ayuda-desplegada-enlace">
          Más en el glosario
        </Link>
      </span>
    </span>
  );
}
