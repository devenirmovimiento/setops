import { CasillaVista, ControlesSeccion } from "@/app/componentes/controles-vista";
import { SelectorVista } from "@/app/componentes/selector-vista";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoVistas() {
  return (
    <Pieza
      id="vistas"
      origen={
        <>
          Las vistas (web/README.md, «Vistas»): <code>Seccion</code>, <code>SeccionPlegable</code>,{" "}
          <code>CabeceraSeccion</code> y la barra obedecen solas a la vista de la página (la carga{" "}
          <code>await cargarVista()</code>). En «Editar vista» pintan estas casillas (<code>controles-vista.tsx</code>):
          un botón de un formulario por cada cosa, con <code>aria-pressed</code> si se ve. El desplegable de la barra
          es <code>SelectorVista</code> (<code>selector-vista.tsx</code>), un formulario GET; con{" "}
          <code>soloEnlace</code> (nada que elegir) queda «Gestionar vistas». Aquí no envían nada.
        </>
      }
    >
      <div className="ejemplos" inert>
        <Ejemplo nombre={<code>ControlesSeccion</code>}>
          <ControlesSeccion
            vista={0}
            clave="seccion:ejemplo/pausa"
            visibilidad={{ seccion: true, datos: true, explicacion: false }}
            conDatos
            conExplicacion
            nombre="Pausa"
          />
        </Ejemplo>
        <Ejemplo nombre={<code>CasillaVista</code>}>
          <ul className="lista-limpia pila hueco-2">
            <li className="fila fila-continua">
              Diagnóstico <CasillaVista vista={0} clave="pestana:ejemplo/diagnostico" visible nombre="Diagnóstico" />
            </li>
            <li className="fila fila-continua">
              Registro <CasillaVista vista={0} clave="pestana:ejemplo/registro" visible={false} nombre="Registro" />
            </li>
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorVista</code>}>
          <SelectorVista
            vistas={[
              { id: 1, nombre: "Todo" },
              { id: 2, nombre: "Por defecto" },
              { id: 3, nombre: "Solo lo diario" },
            ]}
            actual={2}
            volverInicial="/referencia/componentes"
          />
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorVista soloEnlace</code>}>
          <SelectorVista vistas={[]} actual={0} volverInicial="/referencia/componentes" soloEnlace />
        </Ejemplo>
        <Ejemplo nombre="Lo oculto, al editar">
          <div className="vista-oculto" data-vista-oculto="explicacion">
            <p className="ayuda-seccion" data-ayuda-seccion>Una explicación que la vista oculta: solo se ve mientras se edita.</p>
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
