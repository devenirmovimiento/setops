import { BotonConmutador } from "@/app/componentes/boton-conmutador";
import { BotonImprimirInforme } from "@/app/componentes/boton-imprimir-informe";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";

export function CatalogoBotones({ ruta, parametros }: PropsPieza) {
  // El conmutador de ejemplo manda un GET a esta misma página: lo pulsado queda en la dirección.
  const encendido = parametros["ejemplo-conmutador"] !== "no";
  return (
    <Pieza
      id="botones"
      origen={
        <>
          Un <code>&lt;button&gt;</code> sin clase es el principal. Las variantes son clases:{" "}
          <code>secundario</code>, <code>discreto</code>, <code>peligro</code> y <code>pequeno</code>. Un enlace
          con aspecto de botón lleva <code>boton</code>.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>&lt;button&gt;</code>}>
          <div className="fila">
            <button type="button">Aplicar a la estación</button>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>button.secundario</code>}>
          <div className="fila">
            <button type="button" className="secundario">
              Guardar como perfil
            </button>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>button.discreto</code>}>
          <div className="fila">
            <button type="button" className="discreto">
              Descartar los cambios
            </button>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>button.peligro</code>}>
          <div className="fila">
            <button type="button" className="peligro">
              Sí, borrar
            </button>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>.pequeno</code>, con cualquiera de las anteriores
            </>
          }
        >
          <div className="fila">
            <button type="button" className="pequeno">
              Hecho hoy
            </button>
            <button type="button" className="secundario pequeno">
              Editar
            </button>
            <button type="button" className="discreto pequeno">
              +1 día
            </button>
            <button type="button" className="peligro pequeno">
              Sí, borrar
            </button>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>disabled</code> (no disponible) y <code>aria-busy</code> (trabajando)
            </>
          }
        >
          <div className="fila">
            <button type="button" disabled>
              Sin cambios que aplicar
            </button>
            <button type="button" disabled aria-busy="true">
              Aplicando…
            </button>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>a.boton</code> y <code>a.boton.secundario</code>: enlaces que parecen botones
            </>
          }
        >
          <div className="fila">
            <a href="#botones" className="boton">
              Empezar un cultivo
            </a>
            <a href="#botones" className="boton secundario">
              Cambiar consignas
            </a>
            <a href="#botones" className="boton secundario pequeno">
              Cerrar
            </a>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>a.enlace-panel</code> y <code>a.discreto</code>: enlaces de acción
            </>
          }
        >
          <div className="fila">
            <a href="#botones" className="enlace-panel">
              Panel e histórico →
            </a>
            <a href="#botones" className="discreto">
              Ver todas
            </a>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BotonConmutador</code> (<code>boton-conmutador.tsx</code>): con <code>aria-pressed</code>, y{" "}
              <code>aria-busy</code> mientras se envía
            </>
          }
        >
          <form action={`${ruta}#botones`} method="get" className="fila" aria-label="Conmutador de ejemplo">
            <BotonConmutador name="ejemplo-conmutador" value="si" aria-pressed={encendido} className="secundario pequeno">
              Encendidos
            </BotonConmutador>
            <BotonConmutador name="ejemplo-conmutador" value="no" aria-pressed={!encendido} className="secundario pequeno">
              Apagados
            </BotonConmutador>
          </form>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BotonImprimirInforme</code> (<code>boton-imprimir-informe.tsx</code>): solo con JavaScript
            </>
          }
        >
          <div className="fila">
            <BotonImprimirInforme />
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
