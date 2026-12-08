import { Plegable } from "@/app/componentes/plegable";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoPlegables() {
  return (
    <Pieza
      id="plegables"
      origen={
        <>
          <code>Plegable</code> (<code>plegable.tsx</code>): lo único que pinta un <code>&lt;details&gt;</code> en
          la web; funciona sin JavaScript. Tres formas de resumen: <code>enlace</code> (la de siempre),{" "}
          <code>titulo</code> (un bloque de formulario que casi no se toca) y <code>discreto</code> (lo que casi
          nadie necesita). <code>SeccionPlegable</code> (una sección entera, en «Seccion») y{" "}
          <code>BotonConfirmar</code> (en «Modal de confirmación») lo usan por dentro.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>forma=&quot;enlace&quot;</code>}>
          <Plegable resumen="Ver los datos en una tabla">
            <p className="meta">Lo de dentro, que se pinta al abrirlo.</p>
          </Plegable>
        </Ejemplo>
        <Ejemplo nombre={<code>forma=&quot;titulo&quot; abierto</code>}>
          <Plegable forma="titulo" resumen="Tareas de la fase" abierto>
            <p className="meta">Un bloque de un formulario, aquí abierto de partida.</p>
          </Plegable>
        </Ejemplo>
        <Ejemplo nombre={<code>forma=&quot;discreto&quot;</code>}>
          <Plegable forma="discreto" resumen="Usar otra contraseña">
            <p className="meta">Lo que casi nadie necesita.</p>
          </Plegable>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
