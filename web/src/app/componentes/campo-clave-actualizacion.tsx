"use client";

// `CampoClaveActualizacion`: la contraseña de actualización que pide la estación para encender algo a
// mano o probarlo. Si la web ya la tiene, va plegada; si no, se pide, con la casilla de recordarla. Los
// campos son `clave` y `recordar`. La llevan el menú de una salida y «Luces a mano».

import { Campo, CampoCasilla } from "./campo";
import { Plegable } from "./plegable";

export function CampoClaveActualizacion({ tieneClave, enviando }: { tieneClave: boolean; enviando: boolean }) {
  return tieneClave ? (
      <Plegable data-clave="guardada" forma="discreto" resumen="Usar otra contraseña">
        <Campo etiqueta="Contraseña de actualización de la estación" ayuda="Solo si la guardada ya no vale.">
          <input name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" disabled={enviando} />
        </Campo>
      </Plegable>
    ) : (
      <div data-clave="pedida" className="pila hueco-2">
        <Campo etiqueta="Contraseña de actualización de la estación" ayuda="La del portal de configuración de la caja.">
          <input name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" disabled={enviando} />
        </Campo>
        <CampoCasilla etiqueta="Recordarla en la web">
          <input type="checkbox" name="recordar" value="si" defaultChecked />
        </CampoCasilla>
      </div>
    );
}
