import { FormularioTarea } from "@/app/componentes/formulario-tarea";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoFormularioTarea() {
  return (
    <Pieza
      id="formulario-tarea"
      origen={
        <>
          <code>FormularioTarea</code> (<code>formulario-tarea.tsx</code>): apuntar una tarea. En <code>/tareas</code>{" "}
          pregunta de qué cultivo o estación es; dentro de un cultivo o de una estación el vínculo ya va puesto. Aquí,
          inerte: no apunta nada.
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
      </div>
    </Pieza>
  );
}
