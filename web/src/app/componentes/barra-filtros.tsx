// `BarraFiltros`: la barra con la que se filtra una lista (actividad, tareas hechas,
// inventario, diario, calendario, rendimiento, cultivos…). Una sola forma en toda la web
// (auditoría visual, «Inconsistencias entre páginas»): sus campos en fila, que bajan de
// línea si no caben, y al final siempre «Filtrar» (pequeño, secundario) y, si hay algo
// filtrado, «Quitar los filtros». Es un formulario GET normal: funciona sin JavaScript, y la
// URL dice lo filtrado. Los campos los pone quien la usa, con `Campo`; los grupos de casillas,
// en un `<fieldset>` con su leyenda. Estilos en `estilos/componentes/tablas.css`; se enseña en
// el catálogo (/referencia/componentes/selectores).
//
// Con `plegarEnEstrecho`, en una pantalla estrecha sale plegada tras «Filtros» (abierta si hay
// algo filtrado), para que la lista llegue antes; con sitio, se ve como siempre. Es un
// `Plegable` con `.plegable-estrecho` (componentes/plegables.css), así que va sin JavaScript.

import Form from "next/form";
import type { ReactNode } from "react";
import { Boton } from "./boton";
import { Plegable } from "./plegable";
import Link from "./enlace";
import { clases, type AtributosData } from "./tono";

export function BarraFiltros({
  accion,
  etiqueta,
  ocultos = [],
  quitar = null,
  textoQuitar = "Quitar los filtros",
  desplazar = true,
  plegarEnEstrecho = false,
  className,
  children,
  ...data
}: {
  /** La ruta a la que va el formulario (con su `#ancla`, si la hay). */
  accion: string;
  /** El nombre del formulario de búsqueda: «Filtrar la actividad». */
  etiqueta: string;
  /** Lo que hay que conservar de la URL y no es de esta barra (otra tabla, la vista…). */
  ocultos?: readonly (readonly [string, string])[];
  /** Adónde lleva «Quitar los filtros»; sin él (nada filtrado), no sale. */
  quitar?: string | null;
  textoQuitar?: string;
  /** Si al filtrar se vuelve arriba (no, cuando la lista está a media página). */
  desplazar?: boolean;
  /** Plegada en pantallas estrechas tras «Filtros» (abierta si hay algo filtrado). */
  plegarEnEstrecho?: boolean;
  className?: string;
  children: ReactNode;
} & AtributosData) {
  const contenido = (
    <>
      {ocultos.map(([clave, valor], i) => (
        <input key={`${clave}-${i}`} type="hidden" name={clave} value={valor} />
      ))}
      {children}
      <div className="barra-filtros-acciones fila">
        <Boton type="submit" variante="secundario" tamano="pequeno" data-filtrar>
          Filtrar
        </Boton>
        {quitar ? (
          <Link href={quitar} scroll={desplazar ? undefined : false} data-quitar-filtro>
            {textoQuitar}
          </Link>
        ) : null}
      </div>
    </>
  );
  const props = { className: clases("tabla-filtros", "barra-filtros", className), role: "search", "aria-label": etiqueta, ...data };
  // Sin desplazarse: el `Form` de Next navega sin recargar y sin subir; sin JavaScript es el mismo GET.
  const formulario = desplazar ? (
    <form method="get" action={accion} {...props}>
      {contenido}
    </form>
  ) : (
    <Form action={accion} scroll={false} {...props}>
      {contenido}
    </Form>
  );
  if (!plegarEnEstrecho) return formulario;
  return (
    <Plegable className="plegable-estrecho filtros-plegables" abierto={quitar !== null} resumen={quitar ? "Filtros (hay algo filtrado)" : "Filtros"} data-filtros-plegables>
      {formulario}
    </Plegable>
  );
}
