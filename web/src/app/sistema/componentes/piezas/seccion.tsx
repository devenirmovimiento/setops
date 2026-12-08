import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { Ayuda, Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoSeccion() {
  return (
    <Pieza
      id="seccion"
      origen={
        <>
          <code>Seccion</code> (<code>compartidos.tsx</code>): <code>&lt;section id&gt;</code> con su título, las
          acciones a la derecha del título y la ayuda debajo. Todas las secciones de esta página lo son.{" "}
          <code>SeccionPlegable</code> (<code>seccion-plegable.tsx</code>) la envuelve en un <code>&lt;details&gt;</code>{" "}
          con su título: lo que no se mira a diario en una subsección larga («Placa y composición»).
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Con acciones y ayuda">
          <Seccion
            titulo="Eventos"
            nivel={3}
            acciones={
              <a href="#seccion" className="enlace-panel">
                Ver todos →
              </a>
            }
            ayuda={<Ayuda>Lo último que ha pasado en la caja.</Ayuda>}
          >
            <EstadoVacio>No hay eventos en este periodo.</EstadoVacio>
          </Seccion>
        </Ejemplo>
        <Ejemplo nombre="Solo con título">
          <Seccion titulo="Mantenimiento" nivel={3}>
            <p className="meta">El contenido de la sección.</p>
          </Seccion>
        </Ejemplo>
        <Ejemplo nombre={<code>SeccionPlegable</code>}>
          <SeccionPlegable id="ejemplo-plegada" titulo="Salud en el último mes" resumen="1 salida sin probar">
            <Seccion id="ejemplo-plegada-seccion" titulo="Salud en el último mes">
              <p className="meta">Lo que no se mira a diario, plegado: un enlace a su ancla la abre.</p>
            </Seccion>
          </SeccionPlegable>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
