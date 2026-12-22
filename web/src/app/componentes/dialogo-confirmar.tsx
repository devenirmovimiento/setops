"use client";

// El modal de confirmación de la web, uno para todo lo que pregunta antes de hacer algo:
// borrar, cancelar, trasladar un cultivo, cambiarlo de fase. Es un <dialog> nativo abierto
// con showModal(): atrapa el foco, se cierra con Escape y deja el resto de la página inerte.
//
// Tres formas de usarlo:
// - `DialogoConfirmar`: el modal en sí, para quien lleva su propio estado de abierto.
// - `useConfirmacion()`: `if (!(await confirmar({ titulo, texto }))) return;`, en lugar de
//   `window.confirm`, para lo que se decide dentro de un manejador (un arrastre).
// - `BotonConfirmar` (boton-confirmar.tsx): un botón que pregunta y envía un formulario a
//   una acción de servidor.

import { useCallback, useId, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useModal } from "./usar-modal";
import { Boton } from "./boton";

export interface OpcionesConfirmacion {
  /** La pregunta: «¿Borrar la anotación?». */
  titulo: string;
  /** Qué va a pasar o qué se pierde. */
  texto?: ReactNode;
  /** Texto del botón que confirma. */
  confirmar?: string;
  cancelar?: string;
  /** La acción no se puede deshacer: el botón que confirma va en rojo. */
  peligro?: boolean;
}

function BotonEnviar({ texto, peligro }: { texto: string; peligro: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Boton type="submit" variante={peligro ? "peligro" : "primario"} data-peligro={peligro || undefined} ocupado={pending} data-confirmar>
      {texto}
    </Boton>
  );
}

/**
 * El modal. Se abre al montarse y avisa con `alCancelar` (Cancelar, Escape o pulsar fuera) o
 * `alConfirmar`. Con `accion`, confirmar envía un formulario con `campos` a esa acción de
 * servidor y, al terminar, llama a `alConfirmar`.
 */
export function DialogoConfirmar({
  titulo,
  children,
  confirmar = "Confirmar",
  cancelar = "Cancelar",
  peligro = false,
  alConfirmar,
  alCancelar,
  accion,
  campos = {},
  extra,
}: Omit<OpcionesConfirmacion, "texto"> & {
  children?: ReactNode;
  alConfirmar: () => void;
  alCancelar: () => void;
  accion?: (datos: FormData) => void | Promise<void>;
  campos?: Record<string, string | number>;
  /** Con `accion`: campos visibles que se envían con el formulario, antes de los botones. */
  extra?: ReactNode;
}) {
  const ref = useModal();
  const idTitulo = useId();
  const idTexto = useId();
  const botones = (
    <div className="dialogo-botones">
      {/* Cancelar va primero y recibe el foco: Intro no confirma por accidente. */}
      <Boton type="button" variante="secundario" onClick={alCancelar} autoFocus data-autofoco data-cancelar>
        {cancelar}
      </Boton>
      {accion ? (
        <BotonEnviar texto={confirmar} peligro={peligro} />
      ) : (
        <Boton type="button" variante={peligro ? "peligro" : "primario"} data-peligro={peligro || undefined} onClick={alConfirmar} data-confirmar>
          {confirmar}
        </Boton>
      )}
    </div>
  );
  return (
    <dialog
      ref={ref}
      className="dialogo"
      aria-labelledby={idTitulo}
      aria-describedby={children ? idTexto : undefined}
      data-dialogo-confirmar
      onCancel={(e) => {
        e.preventDefault();
        alCancelar();
      }}
      // Pulsar fuera (en el fondo) es cancelar: el clic llega al propio <dialog>.
      onClick={(e) => {
        if (e.target === e.currentTarget) alCancelar();
      }}
    >
      <div className="dialogo-cuerpo">
        <h2 id={idTitulo}>{titulo}</h2>
        {children ? (
          <div id={idTexto} className="dialogo-texto">
            {children}
          </div>
        ) : null}
        {accion ? (
          <form
            action={async (datos) => {
              await accion(datos);
              alConfirmar();
            }}
          >
            {Object.entries(campos).map(([nombre, valor]) => (
              <input key={nombre} type="hidden" name={nombre} value={valor} />
            ))}
            {extra}
            {botones}
          </form>
        ) : (
          botones
        )}
      </div>
    </dialog>
  );
}

/**
 * Confirmación dentro de un manejador: `confirmar(opciones)` abre el modal y devuelve una
 * promesa con la respuesta. `dialogo` hay que pintarlo en el componente.
 */
export function useConfirmacion(): { confirmar: (opciones: OpcionesConfirmacion) => Promise<boolean>; dialogo: ReactNode } {
  const [pedido, setPedido] = useState<{ opciones: OpcionesConfirmacion; responder: (si: boolean) => void } | null>(null);
  const confirmar = useCallback(
    (opciones: OpcionesConfirmacion) => new Promise<boolean>((responder) => setPedido({ opciones, responder })),
    [],
  );
  const cerrar = (si: boolean) => {
    pedido?.responder(si);
    setPedido(null);
  };
  const dialogo = pedido ? (
    <DialogoConfirmar
      titulo={pedido.opciones.titulo}
      confirmar={pedido.opciones.confirmar}
      cancelar={pedido.opciones.cancelar}
      peligro={pedido.opciones.peligro}
      alConfirmar={() => cerrar(true)}
      alCancelar={() => cerrar(false)}
    >
      {pedido.opciones.texto ? <p>{pedido.opciones.texto}</p> : null}
    </DialogoConfirmar>
  ) : null;
  return { confirmar, dialogo };
}
