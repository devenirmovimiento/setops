import type { ReactNode } from "react";

/**
 * Confirmación en dos pasos para lo que no se puede deshacer (borrar una anotación, una
 * receta o un perfil propio, cancelar un cambio de fase). Funciona sin JavaScript: es un
 * `<details>` cerrado cuyo `summary` («Borrar…») solo lo abre; dentro van lo que se
 * pierde y el botón que de verdad envía el formulario a la acción de servidor.
 *
 * No tiene estado ni hooks, así que vale tanto en componentes de servidor como de cliente.
 */
export function BotonConfirmar({
  accion,
  campos,
  objeto,
  aviso,
  etiqueta = "Borrar",
  confirmar = "Sí, borrar",
}: {
  /** Acción de servidor que recibe el formulario. */
  accion: (datos: FormData) => void | Promise<void>;
  /** Campos ocultos que se envían con el formulario (el id, normalmente). */
  campos: Record<string, string | number>;
  /** Lo que se borra, para el nombre accesible: «la anotación del 3 dic, 10:15». */
  objeto: string;
  /** Lo que se pierde, visible al abrir la confirmación. */
  aviso: ReactNode;
  /** Verbo del primer paso («Borrar», «Cancelar»). */
  etiqueta?: string;
  /** Texto del botón que envía («Sí, borrar»). */
  confirmar?: string;
}) {
  return (
    <details className="boton-confirmar">
      <summary aria-label={`${etiqueta} ${objeto}`}>{`${etiqueta}…`}</summary>
      <div className="confirmacion">
        <p>{aviso}</p>
        <form action={accion}>
          {Object.entries(campos).map(([nombre, valor]) => (
            <input key={nombre} type="hidden" name={nombre} value={valor} />
          ))}
          <button type="submit" className="peligro pequeno" aria-label={`${confirmar}: ${objeto}`}>
            {confirmar}
          </button>
        </form>
      </div>
    </details>
  );
}
