import { LeyendaDemo } from "@/app/componentes/leyenda-demo";
import { Pieza } from "../pieza";

export function CatalogoDemo() {
  return (
    <Pieza
      id="demo"
      origen={
        <>
          <code>LeyendaDemo</code> (<code>leyenda-demo.tsx</code>): la franja fija de arriba en modo demo (
          <code>SETOPS_DEMO</code>), en todas las páginas. <code>GuardaDemo</code> (<code>guarda-demo.tsx</code>): el aviso
          que sale abajo al pulsar un botón que escribiría (con un modal abierto, dentro de él y
          por encima); en la demo no se envía nada.
        </>
      }
    >
      <LeyendaDemo ejemplo />
      <p className="aviso-demo" data-ejemplo-aviso-demo>
        En la demo no se puede modificar nada. Es una instancia de demostración.
      </p>
    </Pieza>
  );
}
