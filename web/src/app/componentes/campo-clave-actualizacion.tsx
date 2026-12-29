"use client";

// La contraseña de actualización que pide la estación para encender algo a mano o probarlo. No se
// enseña hasta que hace falta: al pulsar un botón sin tenerla guardada, la acción responde con
// `pideClave` y sale `PedirClave`, con el campo y el botón que repite esa misma orden. Es una vuelta por
// el servidor, así que va igual sin JavaScript. `OtraClave` es, con una guardada, la forma de usar otra.
// Los campos son `clave` y `recordar`. Los llevan el menú de una salida y «Luces a mano»; estilos en
// estilos/componentes/manual.css.

import type { PideClave } from "../estaciones/[id]/acciones";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { Plegable } from "./plegable";

/** «Usar otra contraseña», plegada: la web ya tiene una guardada. */
export function OtraClave({ enviando }: { enviando: boolean }) {
  return (
    <Plegable data-clave="guardada" forma="discreto" resumen="Usar otra contraseña">
      <Campo etiqueta="Contraseña de actualización de la estación" ayuda="Solo si la guardada ya no vale." className="campo-clave">
        <input name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" disabled={enviando} />
      </Campo>
    </Plegable>
  );
}

/** El campo y su casilla, sin botón. */
function CamposClave({ enviando, enfocar = false, recordar = true }: { enviando: boolean; enfocar?: boolean; recordar?: boolean }) {
  return (
    <>
      <Campo etiqueta="Contraseña de actualización de la estación" ayuda="La del portal de configuración de la caja." className="campo-clave">
        <input name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" autoFocus={enfocar} disabled={enviando} />
      </Campo>
      <CampoCasilla etiqueta="Recordarla en la web">
        <input type="checkbox" name="recordar" value="si" defaultChecked={recordar} />
      </CampoCasilla>
    </>
  );
}

/**
 * La contraseña que falta para una orden ya pulsada. Va la primera del formulario: así Intro en el campo
 * envía esa orden y no la del primer botón que haya.
 */
export function PedirClave({ pide, orden, enviando }: { pide: PideClave; /** Lo que hace el botón: «Encender luz azul». */ orden: string; enviando: boolean }) {
  return (
    <div data-clave="pedida" className="pila hueco-2">
      <CamposClave enviando={enviando} enfocar recordar={pide.recordar} />
      <span>
        <Boton type="submit" name={pide.campo} value={pide.valor} tamano="pequeno" disabled={enviando} data-repetir-orden>
          {orden}
        </Boton>
      </span>
    </div>
  );
}

/**
 * Sin JavaScript, el menú de una salida vuelve cerrado tras cada envío y no se vería que pide la
 * contraseña: ahí se enseña desde el principio.
 */
export function ClaveSinJavaScript() {
  return (
    <noscript>
      <div data-clave="sin-javascript" className="pila hueco-2">
        <CamposClave enviando={false} />
      </div>
    </noscript>
  );
}
