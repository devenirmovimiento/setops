// El aviso de seguridad del CO₂ para plantas: sale al montar una válvula de CO₂ («Placa y
// composición») y al poner un CO₂ mínimo («Cambiar consignas»), y hay que aceptarlo para poder
// guardar. La casilla va en el formulario (`acepta_co2`) y el servidor la exige: ocultar el aviso
// no basta para saltárselo. No se guarda que se aceptó: cada vez que se activa se vuelve a leer.

import { AVISO_CO2, CAMPO_ACEPTA_CO2 } from "@/lib/api-estacion/co2";
import { Aviso } from "./aviso";
import { CampoCasilla } from "./campo";

export function AvisoSeguridadCo2({
  id,
  aceptado,
  cambiar,
}: {
  /** El `id` de la casilla: puede haber más de un formulario en la página. */
  id: string;
  aceptado: boolean;
  cambiar: (aceptado: boolean) => void;
}) {
  return (
    <Aviso tono="peligro" titulo="El CO₂ es un gas asfixiante y no huele" data-aviso-co2>
      <p>Una fuga puede dejar sin aire la habitación sin que nadie lo note. Antes de activarlo, comprueba que:</p>
      <ul>
        {AVISO_CO2.map((frase) => (
          <li key={frase}>{frase}</li>
        ))}
      </ul>
      <CampoCasilla etiqueta="Lo he leído y se cumple en esta habitación">
        <input id={id} type="checkbox" name={CAMPO_ACEPTA_CO2} value="si" checked={aceptado} onChange={(e) => cambiar(e.target.checked)} />
      </CampoCasilla>
    </Aviso>
  );
}
