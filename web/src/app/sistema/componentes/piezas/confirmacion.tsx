import { EjemploBotonConfirmar, EjemploConfirmacion, EjemploDialogoConfirmar } from "../ejemplos-cliente";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoConfirmacion() {
  return (
    <Pieza
      id="confirmacion"
      origen={
        <>
          El modal de <code>dialogo-confirmar.tsx</code>, uno para todo lo que pregunta antes de hacer algo:{" "}
          <code>useConfirmacion()</code> dentro de un manejador y <code>BotonConfirmar</code> para enviar un
          formulario; <code>DialogoConfirmar</code> es el modal en sí, para quien lleva su propio estado. Sin JavaScript, <code>BotonConfirmar</code> es un desplegable con el botón dentro.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>useConfirmacion()</code>}>
          <EjemploConfirmacion />
        </Ejemplo>
        <Ejemplo nombre={<code>DialogoConfirmar</code>}>
          <EjemploDialogoConfirmar />
        </Ejemplo>
        <Ejemplo nombre={<code>BotonConfirmar</code>}>
          <div className="fila">
            <EjemploBotonConfirmar />
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
