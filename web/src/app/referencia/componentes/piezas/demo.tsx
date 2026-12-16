import { MetodosInstalacion, PasosCaja } from "@/app/componentes/como-empezar";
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
          por encima); en la demo no se envía nada. <code>PasosCaja</code> y <code>MetodosInstalacion</code>{" "}
          (<code>como-empezar.tsx</code>): los pasos de la caja y las tres formas de instalar la web, iguales en la portada
          de la demo y en «Cómo empezar»; con <code>nativo</code>, los enlaces a la web son <code>&lt;a&gt;</code> normales.
        </>
      }
    >
      <LeyendaDemo ejemplo />
      <p className="aviso-demo" data-ejemplo-aviso-demo>
        En la demo no se puede modificar nada. Es una instancia de demostración.
      </p>
      <PasosCaja />
      <MetodosInstalacion />
    </Pieza>
  );
}
