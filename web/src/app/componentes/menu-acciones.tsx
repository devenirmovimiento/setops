// `MenuAcciones`: las acciones de una tarjeta o de una fila (posponer, editar, borrar…) tras
// un botón «⋯», en vez de varios enlaces sueltos (auditoría visual, «Inconsistencias entre
// páginas»). Es un `Plegable`: sin JavaScript se abre y se cierra con el propio `<details>`,
// y cada acción es un formulario o un enlace normal. Dentro, cada acción es una fila del
// menú; «Borrar» va la última y con `BotonBorrar`, igual en todas partes.
//
// `BotonBorrar` es la única forma de «Borrar» lo que se puede recuperar (va a la papelera y
// el aviso ofrece «Deshacer», web/src/lib/papelera.ts); lo irreversible usa `BotonConfirmar`,
// que pinta su «Borrar…» con el mismo aspecto. Estilos en `estilos/componentes/botones.css`;
// se enseñan en el catálogo (/referencia/componentes/selectores).

import type { ReactNode } from "react";
import { Boton } from "./boton";
import { Plegable } from "./plegable";
import { clases, type AtributosData } from "./tono";

export function MenuAcciones({
  nombre,
  className,
  children,
  ...data
}: {
  /** De qué son las acciones, para el nombre accesible: «la tarea: Regar». */
  nombre: string;
  className?: string;
  /** Las acciones, una por elemento: formularios con su `Boton`, enlaces o `BotonBorrar`. */
  children: ReactNode;
} & AtributosData) {
  return (
    <Plegable
      className={clases("menu-acciones", className)}
      forma="discreto"
      resumen={
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <circle cx="3" cy="8" r="1.6" fill="currentColor" />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" />
          <circle cx="13" cy="8" r="1.6" fill="currentColor" />
        </svg>
      }
      propsResumen={{ "aria-label": `Acciones de ${nombre}`, title: "Acciones" }}
      data-menu-acciones
      {...data}
    >
      <div className="menu-acciones-lista pila hueco-1">{children}</div>
    </Plegable>
  );
}

/** «Borrar» de lo que va a la papelera: sin preguntar, con el aviso de «Deshacer». */
export function BotonBorrar({
  accion,
  campos,
  objeto,
  texto = "Borrar",
}: {
  /** Acción de servidor que recibe el formulario. */
  accion: (datos: FormData) => void | Promise<void>;
  /** Campos ocultos que se envían (el id, normalmente). */
  campos: Record<string, string | number>;
  /** Lo que se borra, para el nombre accesible: «la tarea: Regar». */
  objeto: string;
  /** El verbo, si no es «Borrar» (el «Cancelar» de un cambio de fase pendiente). */
  texto?: string;
}) {
  return (
    <form action={accion} className="formulario-borrar">
      {Object.entries(campos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Boton type="submit" variante="discreto" tamano="pequeno" className="boton-borrar" aria-label={`${texto} ${objeto}`} data-borrar>
        {texto}
      </Boton>
    </form>
  );
}
