import { cambiarVista } from "../acciones";
import { NOMBRES_VISTA, VISTAS, type Vista } from "@/lib/vista";
import { BotonConmutador } from "./boton-conmutador";

/**
 * Conmutador «Día a día / En profundidad» de la cabecera: dos botones de envío en un
 * formulario con acción de servidor, así que funciona sin JavaScript (el navegador manda el
 * formulario y el servidor vuelve a pintar la página en el modo elegido). Marca la
 * preferencia guardada en el dispositivo; si una URL con `?vista=` la contradice, lo dice la
 * franja de la página (`FranjaVista`).
 */
export function ConmutadorVista({ vista }: { vista: Vista }) {
  return (
    <form action={cambiarVista} className="conmutador-vista" aria-label="Modo de vista">
      {VISTAS.map((v) => (
        <BotonConmutador key={v} name="vista" value={v} aria-pressed={vista === v} className="secundario pequeno">
          {NOMBRES_VISTA[v]}
        </BotonConmutador>
      ))}
    </form>
  );
}
