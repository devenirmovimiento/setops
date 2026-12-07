// Piezas que se repiten en todas las pantallas: el resultado de una acción, la ayuda de una
// sección, el estado vacío, lo que no se puede usar ahora, la sección con su título y la
// insignia de estado. Sin hooks ni "use client": sirven igual en el servidor y dentro de un
// formulario del navegador. Sus clases están en
// src/app/estilos/componentes/mensajes.css y se enseñan en /sistema/componentes.

import type { ReactNode } from "react";
import type { Vista } from "@/lib/vista";

/** Atributos `data-*` que se pasan tal cual al elemento (los usan los tests y el e2e). */
type AtributosData = { [k: `data-${string}`]: string | number | boolean | undefined };

/** Lo que devuelve una acción de servidor y se le enseña a la persona. */
export interface ResultadoAccion {
  ok: boolean;
  mensaje: string;
  /** Errores sueltos (p. ej. uno por campo), en lista bajo el mensaje. */
  errores?: readonly { campo?: string; mensaje: string }[];
}

/**
 * Resultado de una acción: una región `status` que está siempre en la página (vacía hasta
 * que llega algo), para que el lector de pantalla anuncie el resultado al llegar y no al
 * pintarse la página. Variante «bien» o «mal», con texto además del color, y la lista de
 * errores si la hay. Mientras se envía no se enseña el resultado anterior: si hay
 * `esperando`, se enseña eso.
 */
export function MensajeResultado({
  resultado,
  enviando = false,
  esperando,
  id,
  children,
}: {
  resultado: ResultadoAccion | null | undefined;
  enviando?: boolean;
  /** Lo que se dice mientras se envía («Enviando la prueba…»). */
  esperando?: ReactNode;
  /** `id` del párrafo del mensaje, para un `aria-describedby`. */
  id?: string;
  /** Algo más que acompaña al resultado (p. ej. un aviso del nombre repetido). */
  children?: ReactNode;
}) {
  const visible = resultado && !enviando ? resultado : null;
  return (
    <div role="status" className="region-resultado">
      {enviando && esperando ? (
        <div className="resultado resultado-esperando" data-resultado="esperando">
          {esperando}
        </div>
      ) : visible ? (
        <>
          <div
            className={`resultado ${visible.ok ? "resultado-bien" : "resultado-mal"}`}
            data-resultado={visible.ok ? "bien" : "mal"}
          >
            <p id={id}>{visible.mensaje}</p>
            {visible.errores?.length ? (
              <ul>
                {visible.errores.map((e) => (
                  <li key={`${e.campo ?? ""}-${e.mensaje}`}>{e.mensaje}</li>
                ))}
              </ul>
            ) : null}
          </div>
          {children}
        </>
      ) : null}
    </div>
  );
}

/**
 * Ayuda de una sección: qué es y para qué sirve. No es un estado: para «no hay nada» está
 * `Vacio`. La `larga` solo sale en profundidad cuando la pantalla tiene modo (`vista`); sin
 * `vista`, sale siempre.
 */
export function Ayuda({
  children,
  larga = false,
  vista,
  ...data
}: {
  children?: ReactNode;
  larga?: boolean;
  vista?: Vista;
} & AtributosData) {
  if (larga && vista === "diario") return null;
  return (
    <p className="ayuda-seccion" {...data}>
      {children}
    </p>
  );
}

/**
 * Por qué está vacío: «todavía» no hay nada (lo normal al empezar) o no hay nada «con este
 * filtro» (hay datos, pero ninguno pasa lo elegido). Lo que no se puede ahora no es un estado
 * vacío: es `NoDisponible`.
 */
export type MotivoVacio = "todavia" | "filtro";

/**
 * Estado vacío: aquí no hay nada (ni datos, ni cultivos, ni eventos…). `children` dice por
 * qué; `para`, para qué sirve la pantalla o el bloque, y `accion`, la primera acción (un
 * botón o un enlace con clase `boton`). Sin `para` ni `accion` es un párrafo, como siempre;
 * con alguno, un bloque con los tres en ese orden. Lleva `data-vacio` con su `motivo`.
 */
export function Vacio({
  children,
  para,
  accion,
  motivo = "todavia",
  ...data
}: {
  children?: ReactNode;
  para?: ReactNode;
  accion?: ReactNode;
  motivo?: MotivoVacio;
} & AtributosData) {
  if (!para && !accion) {
    return (
      <p className="vacio" data-vacio={motivo} {...data}>
        {children}
      </p>
    );
  }
  return (
    <div className="vacio vacio-completo" data-vacio={motivo} {...data}>
      {para ? <p className="vacio-para">{para}</p> : null}
      {children ? <p>{children}</p> : null}
      {accion ? <p className="vacio-accion">{accion}</p> : null}
    </div>
  );
}

/**
 * Lo que la sección haría y ahora no se puede (firmware sin la capacidad, estación que no
 * responde…), con el porqué. Ni ayuda ni estado vacío.
 */
export function NoDisponible({ children, ...data }: { children?: ReactNode } & AtributosData) {
  return (
    <p className="no-disponible" {...data}>
      {children}
    </p>
  );
}

/**
 * Sección de una página: `<section id>` (el ancla de sus enlaces y del índice), su título,
 * las acciones a la derecha del título y la ayuda debajo. En el panel de una estación el
 * `id` es el de su entrada en src/lib/secciones-estacion.ts.
 */
export function Seccion({
  id,
  titulo,
  nivel = 2,
  acciones,
  ayuda,
  className,
  children,
  ...data
}: {
  id?: string;
  titulo: ReactNode;
  /** `h1` solo para la primera de la página. */
  nivel?: 1 | 2 | 3;
  acciones?: ReactNode;
  ayuda?: ReactNode;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  const Titulo = `h${nivel}` as const;
  return (
    <section id={id} className={className} {...data}>
      {acciones ? (
        <div className="titulo-seccion">
          <Titulo>{titulo}</Titulo>
          {acciones}
        </div>
      ) : (
        <Titulo>{titulo}</Titulo>
      )}
      {ayuda}
      {children}
    </section>
  );
}

/** Tonos de una insignia: bien (verde), aviso (ámbar), grave (rojo) y neutro (gris). */
export type TonoInsignia = "bien" | "aviso" | "grave" | "neutro";

/**
 * Insignia de estado (conexión, estado del cultivo, gravedad de un evento, fuera de
 * servicio): una píldora con texto, nunca solo color.
 */
export function Insignia({
  tono,
  className,
  children,
  ...data
}: {
  tono: TonoInsignia;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  return (
    <span className={`insignia insignia-${tono}${className ? ` ${className}` : ""}`} {...data}>
      {children}
    </span>
  );
}
