import { FormularioTarea } from "@/app/componentes/formulario-tarea";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoFormularioTarea() {
  return (
    <Pieza
      id="formulario-tarea"
      origen={
        <>
          <code>FormularioTarea</code> (<code>formulario-tarea.tsx</code>): apuntar una tarea. En <code>/tareas</code>{" "}
          pregunta de qué cultivo o estación es; dentro de un cultivo o de una estación el vínculo ya va puesto. Con{" "}
          <code>tarea</code>, el mismo formulario edita una pendiente: sale relleno en el panel derecho («Editar» de su
          menú «⋯», <code>PanelEditarTarea</code>), y si nació de una receta, de un mantenimiento o de un insumo solo
          deja cambiar título, detalle y fecha. Aquí, inerte: no apunta ni guarda nada.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Con cultivos y estaciones para elegir (/tareas)">
          <div inert>
            <FormularioTarea
              cultivos={[{ id: -1, nombre: "Gírgola de ejemplo" }]}
              estaciones={[{ id: -1, nombre: "caja1" }]}
              vence="2026-12-07"
            />
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Dentro de un cultivo (<code>cultivoId</code>), tipo <code>cultivo</code>
            </>
          }
        >
          <div inert>
            <FormularioTarea cultivoId={-1} tipo="cultivo" />
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Editando una tarea (<code>tarea</code>), relleno
            </>
          }
        >
          <div inert>
            <FormularioTarea
              tarea={{
                id: -1,
                tipo: "compra",
                titulo: "Comprar paja de cereal",
                detalle: "Dos pacas, en la cooperativa.",
                vence: "2026-12-07",
                repetir_dias: 30,
                cultivo_id: null,
                estacion_id: -1,
              }}
              cultivos={[{ id: -1, nombre: "Gírgola de ejemplo" }]}
              estaciones={[{ id: -1, nombre: "caja1" }]}
            />
          </div>
        </Ejemplo>
        <Ejemplo nombre="Editando una tarea de una receta: solo título, detalle y fecha">
          <div inert>
            <FormularioTarea
              tarea={{
                id: -2,
                tipo: "cultivo",
                titulo: "Abrir la bolsa por arriba",
                detalle: "",
                vence: "2026-12-09",
                repetir_dias: null,
                cultivo_id: -1,
                estacion_id: -1,
                origen: "de la fase «Fructificación» de su receta",
              }}
            />
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
