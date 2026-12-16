import { cambiarTema } from "../acciones";
import type { Tema } from "@/lib/tema";
import { BotonConmutador } from "./boton-conmutador";
import { GrupoBotones } from "./boton";

const OPCIONES: { valor: Tema; texto: string }[] = [
  { valor: "auto", texto: "Auto" },
  { valor: "claro", texto: "Claro" },
  { valor: "oscuro", texto: "Oscuro" },
];

/**
 * Tres botones de envío en un formulario con acción de servidor: funciona sin JavaScript
 * (el navegador manda el formulario y el servidor vuelve a pintar la página con el tema).
 */
export function ConmutadorTema({ tema }: { tema: Tema }) {
  return (
    <form action={cambiarTema} className="conmutador-tema" aria-label="Tema de colores">
      <GrupoBotones>
        {OPCIONES.map((o) => (
          <BotonConmutador
            key={o.valor}
            name="tema"
            value={o.valor}
            aria-pressed={tema === o.valor}
            variante="secundario"
            tamano="pequeno"
          >
            {o.texto}
          </BotonConmutador>
        ))}
      </GrupoBotones>
    </form>
  );
}
