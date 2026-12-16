import { cambiarDensidad } from "../acciones";
import type { Densidad } from "@/lib/densidad";
import { BotonConmutador } from "./boton-conmutador";
import { GrupoBotones } from "./boton";

const OPCIONES: { valor: Densidad; texto: string }[] = [
  { valor: "comoda", texto: "Cómoda" },
  { valor: "compacta", texto: "Compacta" },
];

/**
 * Densidad de la interfaz (src/lib/densidad.ts), junto al tema: dos botones de envío en un
 * formulario con acción de servidor, así que funciona sin JavaScript (el navegador manda el
 * formulario y el servidor vuelve a pintar la página con la densidad elegida).
 */
export function ConmutadorDensidad({ densidad }: { densidad: Densidad }) {
  return (
    <form action={cambiarDensidad} className="conmutador-tema" aria-label="Densidad" data-conmutador-densidad>
      <GrupoBotones>
        {OPCIONES.map((o) => (
          <BotonConmutador
            key={o.valor}
            name="densidad"
            value={o.valor}
            aria-pressed={densidad === o.valor}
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
