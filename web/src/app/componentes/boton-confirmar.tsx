"use client";

import { useState, type ReactNode } from "react";
import { Boton } from "./boton";
import { DialogoConfirmar } from "./dialogo-confirmar";
import { Plegable } from "./plegable";

/**
 * Botón que pregunta antes de hacer lo que no se puede deshacer (borrar un cultivo, una
 * foto, una receta o un perfil propio, o borrar del todo algo de la papelera) y envía un
 * formulario a una acción de servidor. Lo que sí se puede recuperar (una tarea, una
 * anotación, un cambio de fase cancelado) no pregunta: va a la papelera y ofrece «Deshacer»
 * (aviso-temporal.tsx). Con JavaScript abre el modal de confirmación (dialogo-confirmar.tsx). Sin
 * JavaScript sigue funcionando: es un `Plegable` cuyo resumen («Borrar…») despliega lo
 * que se pierde y el botón que envía.
 */
export function BotonConfirmar({
  accion,
  campos,
  objeto,
  aviso,
  etiqueta = "Borrar",
  confirmar = "Sí, borrar",
  peligro = true,
}: {
  /** Acción de servidor que recibe el formulario. */
  accion: (datos: FormData) => void | Promise<void>;
  /** Campos ocultos que se envían con el formulario (el id, normalmente). */
  campos: Record<string, string | number>;
  /** Lo que se borra, para el nombre accesible y el título: «la anotación del 3 dic, 10:15». */
  objeto: string;
  /** Lo que se pierde, visible al abrir la confirmación. */
  aviso: ReactNode;
  /** Verbo del primer paso («Borrar», «Cancelar»). */
  etiqueta?: string;
  /** Texto del botón que envía («Sí, borrar»). */
  confirmar?: string;
  /** El botón que confirma va en rojo. */
  peligro?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <Plegable
        className="boton-confirmar"
        forma="discreto"
        data-boton-confirmar
        resumen={`${etiqueta}…`}
        propsResumen={{
          "aria-label": `${etiqueta} ${objeto}`,
          // Con JavaScript, el modal en vez del desplegable.
          onClick: (e) => {
            e.preventDefault();
            setAbierto(true);
          },
        }}
      >
        <div className="confirmacion">
          <p>{aviso}</p>
          <form action={accion}>
            {Object.entries(campos).map(([nombre, valor]) => (
              <input key={nombre} type="hidden" name={nombre} value={valor} />
            ))}
            <Boton type="submit" variante={peligro ? "peligro" : "primario"} tamano="pequeno" aria-label={`${confirmar}: ${objeto}`}>
              {confirmar}
            </Boton>
          </form>
        </div>
      </Plegable>
      {abierto ? (
        <DialogoConfirmar
          titulo={`¿${etiqueta} ${objeto}?`}
          confirmar={confirmar}
          cancelar="No, volver"
          peligro={peligro}
          accion={accion}
          campos={campos}
          alConfirmar={() => setAbierto(false)}
          alCancelar={() => setAbierto(false)}
        >
          <p>{aviso}</p>
        </DialogoConfirmar>
      ) : null}
    </>
  );
}
