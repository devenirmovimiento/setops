// `EstadoActuador`: la única forma de pintar una salida de la caja. El icono de su función,
// su nombre, su estado en palabra y forma (● encendido, ○ apagado, ‖ pausado, ◆ en prueba; en
// la fila, una `EtiquetaEstado`, el `StatusLabel` de Bardioc) y
// el motivo en dos o tres palabras; la frase entera de qué hace y por qué
// (`explicarActuador`) va en el detalle, al desplegar. Dos formas: `fila` (una `<li>` de la
// lista de salidas) y `punto` (en línea, compacto: el icono, la forma y el nombre, con el
// estado para el lector y en el `title`; en una tabla, la palabra del estado). Estilos en estilos/componentes/actuadores.css.

import type { ReactNode } from "react";
import { nombreSalida, type EstadoActuador as DatosActuador } from "@/lib/api-estacion/tipos";
import {
  FORMA_ESTADO_SALIDA,
  clase,
  estadoSalida,
  explicarActuador,
  motivoBreve,
  type Clase,
  type ContextoExplicacion,
  type TonoExplicacion,
} from "@/lib/explicacion";
import type { OpcionesSalida } from "@/lib/menu-salida";
import { EtiquetaEstado } from "./etiqueta-estado";
import { MenuSalida } from "./menu-salida";
import { Plegable } from "./plegable";
import { clases, type TonoChip } from "./tono";
import { tipoDeLuz } from "@/lib/tipos-luz";

/** El tono de cada estado de una salida en su `EtiquetaEstado`: el color acompaña a la forma. */
const TONO_ESTADO_SALIDA: Record<ReturnType<typeof estadoSalida>, TonoChip> = {
  encendido: "exito",
  apagado: "neutro",
  pausado: "neutro",
  "en prueba": "info",
};

/** Lo que necesita el menú de una salida (`MenuSalida`): la estación y lo que ofrece. */
export interface MenuDeSalida {
  estacionId: number;
  tieneClave: boolean;
  opciones: OpcionesSalida;
}

/** Los trazos del icono de cada clase de salida, en una caja de 20 × 20 (también en `EsquemaCaja`). */
export const TRAZOS_SALIDA: Record<Clase, ReactNode> = {
  // Atomizador: una gota con su niebla.
  atomizador: (
    <>
      <path d="M10 3c2.5 3.2 4.5 5.800 4.5 8.200a4.5 4.5 0 0 1-9 0C5.500 8.800 7.500 6.200 10 3z" />
      <path d="M3 5.5h1.5M15.500 5.500H17M3 9h1" />
    </>
  ),
  // Ventilador: tres aspas alrededor del eje.
  ventilador: (
    <>
      <circle cx="10" cy="10" r="1.5" />
      <path d="M10 8.500C9 5.500 10 3 12.500 3.500 14 4 13 7 11.300 9.200M11.500 10.500c3 .5 5 2.500 3.800 4.500-1 1.300-3.500-.5-4.800-3M8.700 10.800C7 13.500 4.500 14.500 3.500 12.500c-.6-1.600 2.200-2.800 5-3" />
    </>
  ),
  // Calentador: tres ondas de calor sobre una base.
  calentador: (
    <>
      <path d="M6 13c-1.500-2 1.500-3.500 0-6M10 13c-1.500-2 1.500-3.500 0-6M14 13c-1.500-2 1.500-3.500 0-6" />
      <path d="M3.500 16.500h13" />
    </>
  ),
  // Luz: una bombilla.
  luz: (
    <>
      <path d="M7.500 13.500c0-1.500-2.500-3-2.500-6a5 5 0 0 1 10 0c0 3-2.500 4.500-2.500 6z" />
      <path d="M8 16h4M8.500 18h3" />
    </>
  ),
  // Recirculación: dos flechas en círculo.
  recirculacion: (
    <>
      <path d="M15.500 8A6 6 0 0 0 4.500 7M4.500 12a6 6 0 0 0 11 1" />
      <path d="M4.500 3.500V7H8M15.500 16.500V13H12" />
    </>
  ),
  // Bomba de rellenado: una gota que sube al depósito.
  bomba: (
    <>
      <path d="M3.500 11h13v5.500h-13z" />
      <path d="M10 9V2.500M7.500 5L10 2.500 12.500 5" />
    </>
  ),
  // Bomba de riego: una gota que cae sobre una planta.
  riego: (
    <>
      <path d="M10 2.500c1.600 2 2.500 3.300 2.500 4.600a2.500 2.500 0 0 1-5 0c0-1.300.9-2.600 2.500-4.600z" />
      <path d="M10 17v-4.500M10 15c-3.500 0-5-1.300-5-3.500 3 0 5 1 5 3.500zM10 15c3.500 0 5-1.300 5-3.500-3 0-5 1-5 3.500zM4 17h12" />
    </>
  ),
  // Deshumidificador: una gota que cae del aire a su cubo.
  secado: (
    <>
      <path d="M3 4.500c1.700-1.500 3.300 1.500 5 0M12 4.500c1.700-1.500 3.300 1.500 5 0" />
      <path d="M10 5.500c1.300 1.700 2 2.700 2 3.700a2 2 0 0 1-4 0c0-1 .7-2 2-3.700z" />
      <path d="M4.500 13v4h11v-4" />
    </>
  ),
  // Aparato de frío: un copo.
  frio: (
    <>
      <path d="M10 2.500v15M3.500 6.250l13 7.500M16.500 6.250l-13 7.500" />
      <path d="M8 3.500l2 2 2-2M8 16.500l2-2 2 2M3.500 9l2.700-.8L5.500 5.500M16.500 11l-2.700.8.700 2.700M16.500 9l-2.700-.8.700-2.700M3.500 11l2.700.8-.7 2.700" />
    </>
  ),
  // Válvula de CO₂: una botella con su grifo.
  co2: (
    <>
      <path d="M7 17.5V9a3 3 0 0 1 6 0v8.5z" />
      <path d="M10 6V3.5M7.5 3.5h5M13 5h3.5" />
    </>
  ),
  // Otra salida: un enchufe.
  otro: (
    <>
      <rect x="5" y="7" width="10" height="9" rx="2" />
      <path d="M8 3.500V7M12 3.500V7M10 16v2" />
    </>
  ),
};

/** El icono de la función de una salida, con el color de la luz si se sabe: decorativo, el nombre va al lado. */
export function IconoSalida({ id, funcion }: { id: string; funcion?: string }) {
  const c = clase(id, funcion);
  return (
    <svg
      className="icono-salida"
      data-icono-salida={c}
      data-luz={(c === "luz" ? tipoDeLuz(id) : null) ?? undefined}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRAZOS_SALIDA[c]}
    </svg>
  );
}

/** «encendido al 60 %» si la salida lleva PWM y está encendida. */
function textoEstado(a: DatosActuador): string {
  const estado = estadoSalida(a);
  return a.encendido && a.potencia_pct !== undefined ? `${estado} al ${a.potencia_pct} %` : estado;
}

/**
 * Una salida instalada. `contexto` da las lecturas y consignas para su frase; `forma` elige
 * fila (con el motivo breve y la frase al desplegar; `detalleAbierto` la deja abierta) o punto
 * compacto. Una salida no instalada no se pinta.
 */
export function EstadoActuador({
  id,
  actuador: a,
  contexto,
  forma = "fila",
  nombre = nombreSalida(id),
  detalleAbierto,
  rotulo = "nombre",
  menu,
}: {
  id: string;
  actuador: DatosActuador;
  contexto: ContextoExplicacion;
  forma?: "fila" | "punto";
  nombre?: string;
  detalleAbierto?: boolean;
  /**
   * Solo en `punto`: qué se lee al lado de la forma. `nombre` (por defecto) con el estado para
   * el lector; `estado` en una tabla cuya fila ya nombra la salida.
   */
  rotulo?: "nombre" | "estado";
  /** Solo en `fila`: el nombre despliega el menú de la salida (modo manual y prueba). */
  menu?: MenuDeSalida | null;
}) {
  if (!a.instalado) return null;
  const { frase, tono } = explicarActuador(id, a, contexto);
  const estado = estadoSalida(a);
  const datos = {
    "data-salida": id,
    "data-tono": tono satisfies TonoExplicacion,
    "data-motivo": a.motivo,
    "data-estado-salida": estado,
  };
  const forma_ = (
    <span className="forma-estado" data-forma aria-hidden="true">
      {FORMA_ESTADO_SALIDA[estado]}
    </span>
  );
  if (forma === "punto") {
    return (
      <span className="estado-actuador-punto" data-punto-salida title={`${nombre}: ${textoEstado(a)}. ${frase}`} {...datos}>
        <IconoSalida id={id} funcion={a.funcion} />
        {forma_}
        {rotulo === "estado" ? (
          <>
            <span className="estado" data-estado-texto>
              {textoEstado(a)}
            </span>
            <span className="solo-lector">{`. ${frase}`}</span>
          </>
        ) : (
          <>
            <span data-nombre-salida>
              {nombre}
            </span>
            <span className="solo-lector">{`: ${textoEstado(a)}. ${frase}`}</span>
          </>
        )}
      </span>
    );
  }
  return (
    <li className={clases("estado-actuador", `tono-${tono}`)} data-fila-salida {...datos}>
      <IconoSalida id={id} funcion={a.funcion} />
      {menu ? (
        <MenuSalida
          estacionId={menu.estacionId}
          tieneClave={menu.tieneClave}
          opciones={menu.opciones}
          nombre={nombre}
          ahora={`${textoEstado(a)} · ${motivoBreve(id, a, contexto)}`}
        >
          <span data-nombre-salida>{nombre}</span>
        </MenuSalida>
      ) : (
        <span data-nombre-salida>
          {nombre}
        </span>
      )}
      <EtiquetaEstado tono={TONO_ESTADO_SALIDA[estado]} forma={FORMA_ESTADO_SALIDA[estado]} className="estado" data-estado-texto>
        {textoEstado(a)}
      </EtiquetaEstado>
      <Plegable forma="discreto" className="motivo" resumen={motivoBreve(id, a, contexto)} abierto={detalleAbierto} data-motivo-breve>
        <span className="detalle" data-detalle-salida>
          {frase}
        </span>
      </Plegable>
    </li>
  );
}
