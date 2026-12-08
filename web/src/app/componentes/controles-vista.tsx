// Los controles de «Editar vista» (web/README.md, «Vistas»): las casillas de una sección
// («Sección», «Datos», «Explicación») y la de una pestaña o una entrada de la barra. Cada una
// es un botón de un formulario que llama a `alternarOcultoVista`, así que funciona sin
// JavaScript; `aria-pressed` dice si se ve. Sin hooks ni "use client": los pintan `Seccion`,
// `CabeceraSeccion` y la barra lateral. Estilos en src/app/estilos/componentes/vistas.css.

import type { ReactNode } from "react";
import { alternarOcultoVista } from "../acciones-vistas";
import { claveParte, type VisibilidadSeccion } from "@/lib/vistas-claves";
import { Boton } from "./boton";

/** Una casilla: se ve (marcada) o no. Pulsarla cambia lo guardado en la vista. */
function Casilla({
  clave,
  visible,
  children,
  etiqueta,
  sola = false,
}: {
  clave: string;
  visible: boolean;
  children: ReactNode;
  etiqueta?: string;
  /** Solo la casilla, sin texto a la vista (junto a una pestaña o una entrada de la barra). */
  sola?: boolean;
}) {
  return (
    <Boton
      type="submit"
      name="clave"
      value={clave}
      variante="plano"
      className={sola ? "casilla-vista casilla-vista-sola" : "casilla-vista"}
      title={etiqueta}
      aria-pressed={visible}
      aria-label={etiqueta}
      data-casilla-vista={clave}
    >
      {children}
    </Boton>
  );
}

/** El formulario de una o varias casillas de la vista `vista`. */
function FormularioVista({ vista, etiqueta, children, className }: { vista: number; etiqueta: string; children: ReactNode; className?: string }) {
  return (
    <form action={alternarOcultoVista} className={`controles-vista${className ? ` ${className}` : ""}`} role="group" aria-label={etiqueta}>
      <input type="hidden" name="vista" value={vista} />
      {children}
    </form>
  );
}

/**
 * Las casillas de una sección: la sección entera y, si las tiene, sus datos y su explicación
 * (su ayuda). `nombre` es el título en texto, para los lectores de pantalla.
 */
export function ControlesSeccion({
  vista,
  clave,
  visibilidad,
  conDatos,
  conExplicacion,
  nombre,
}: {
  vista: number;
  clave: string;
  visibilidad: VisibilidadSeccion;
  conDatos: boolean;
  conExplicacion: boolean;
  nombre: string;
}) {
  return (
    <FormularioVista vista={vista} etiqueta={`Qué se ve de «${nombre}» en esta vista`}>
      <span className="meta controles-vista-titulo" aria-hidden="true">
        Mostrar:
      </span>
      <Casilla clave={clave} visible={visibilidad.seccion}>
        Sección
      </Casilla>
      {conDatos ? (
        <Casilla clave={claveParte(clave, "datos")} visible={visibilidad.datos}>
          Datos
        </Casilla>
      ) : null}
      {conExplicacion ? (
        <Casilla clave={claveParte(clave, "explicacion")} visible={visibilidad.explicacion}>
          Explicación
        </Casilla>
      ) : null}
    </FormularioVista>
  );
}

/** Una sola casilla, para una pestaña o una entrada de la barra lateral. */
export function CasillaVista({ vista, clave, visible, nombre }: { vista: number; clave: string; visible: boolean; nombre: string }) {
  return (
    <FormularioVista vista={vista} etiqueta={`«${nombre}» en esta vista`} className="controles-vista-sueltos">
      <Casilla clave={clave} visible={visible} etiqueta={`Mostrar «${nombre}»`} sola>
        <span className="solo-lector">{visible ? "Se ve" : "Oculta"}</span>
      </Casilla>
    </FormularioVista>
  );
}
