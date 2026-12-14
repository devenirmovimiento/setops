import { EjemploAvisoTemporal } from "../ejemplos-cliente";
import { Pieza } from "../pieza";
import { conRutaBase } from "@/lib/ruta-base";

export function CatalogoAvisoTemporal() {
  return (
    <Pieza
      id="aviso-temporal"
      origen={
        <>
          <code>AvisoTemporal</code> dentro de <code>RegionAvisos</code> (<code>aviso-temporal.tsx</code>): la frase
          que sale abajo tras una acción y se va sola a los 8 segundos; se puede cerrar antes y espera mientras tiene
          el ratón encima o el foco dentro. Es para lo que se puede recuperar: en vez de preguntar antes de borrar, se
          borra y se ofrece «Deshacer» (lo borrado queda en la <a href={conRutaBase("/sistema/papelera")}>papelera</a>). Lo que no
          se puede deshacer sigue con el modal de confirmación. Desde una acción de servidor se pone con{" "}
          <code>ponerAviso()</code> (<code>src/lib/aviso-servidor.ts</code>) y lo pinta el layout.
        </>
      }
    >
      <EjemploAvisoTemporal />
    </Pieza>
  );
}
