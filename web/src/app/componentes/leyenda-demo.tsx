// Leyenda fija de la demo (src/lib/demo.ts): arriba en todas las páginas, también en la vista
// de pared y en la promoción, para que nadie la tome por una instalación con datos reales.
// La pinta el layout solo en modo demo. Estilos en src/app/estilos/componentes/demo.css.

import { TEXTO_LEYENDA_DEMO } from "@/lib/demo";
import { RUTA_EMPEZAR } from "@/lib/empezar";
import { conRutaBase } from "@/lib/ruta-base";

/** `ejemplo`: la del catálogo (/referencia/componentes), sin pegarse arriba y con otro nombre. */
export function LeyendaDemo({ ejemplo = false }: { ejemplo?: boolean }) {
  return (
    // Un <aside> con nombre: es un punto de referencia, y lo que lleva no queda fuera de ninguno.
    <aside
      className={ejemplo ? "leyenda-demo no-pegada" : "leyenda-demo"}
      aria-label={ejemplo ? "Ejemplo de la leyenda de demostración" : "Instancia de demostración"}
      {...(ejemplo ? { "data-ejemplo-leyenda-demo": "" } : { "data-leyenda-demo": "" })}
    >
      <p role="note">
        <span>{TEXTO_LEYENDA_DEMO}</span>{" "}
        {/* A «Cómo empezar», el recorrido entero (la portada solo lo resume). Un <a> y no el
            enlace de la web: la promoción se pinta sin barra, y eso lo decide el layout, que solo
            se vuelve a pintar con una carga completa. */}
        <a href={conRutaBase(RUTA_EMPEZAR)} data-leyenda-empezar>
          Instalar setops
        </a>
      </p>
    </aside>
  );
}
