import { cambiarTema } from "../acciones";
import type { Tema } from "@/lib/tema";
import { BotonConmutador } from "./boton-conmutador";
import { GrupoBotones } from "./boton";
import { IconoNav } from "./icono-nav";

/** Las tres opciones, cada una con su icono (icono-nav.tsx) y su nombre, que es el del botón. */
const OPCIONES: { valor: Tema; icono: string; nombre: string }[] = [
  { valor: "claro", icono: "tema-claro", nombre: "Tema claro" },
  { valor: "oscuro", icono: "tema-oscuro", nombre: "Tema oscuro" },
  { valor: "auto", icono: "tema-auto", nombre: "Tema del sistema" },
];

/**
 * Los tres botones del tema, solo con su icono (sol, luna y pantalla) en una pieza de pastilla:
 * cada uno un `BotonConmutador` de envío con `aria-pressed`, su nombre en `aria-label` y el mismo
 * texto en `title` para quien pasa el ratón. Van dentro de un formulario: el de
 * `ConmutadorTema`, o uno de ejemplo en el catálogo (con `nombre`, para no pisar el de verdad).
 */
export function BotonesTema({ tema, nombre = "tema" }: { tema: Tema; nombre?: string }) {
  return (
    <GrupoBotones className="selector-tema">
      {OPCIONES.map((o) => (
        <BotonConmutador
          key={o.valor}
          name={nombre}
          value={o.valor}
          aria-pressed={tema === o.valor}
          aria-label={o.nombre}
          title={o.nombre}
          variante="secundario"
          tamano="pequeno"
          className="boton-tema"
        >
          <IconoNav entrada={o.icono} />
        </BotonConmutador>
      ))}
    </GrupoBotones>
  );
}

/**
 * El tema de la web, al pie de la barra lateral (y en el menú «Más» del móvil, que es la misma
 * barra): tres botones de envío en un formulario con acción de servidor, así que funciona sin
 * JavaScript (el navegador manda el formulario y el servidor vuelve a pintar la página con el
 * tema).
 */
export function ConmutadorTema({ tema }: { tema: Tema }) {
  return (
    <form action={cambiarTema} className="conmutador-tema" aria-label="Tema">
      <BotonesTema tema={tema} />
    </form>
  );
}
