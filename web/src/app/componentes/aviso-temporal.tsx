"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DURACION_AVISO_MS } from "@/lib/aviso-temporal";
import { Boton } from "./boton";
import { IconoTono } from "./aviso";

/**
 * Aviso temporal: una frase corta que sale abajo tras una acción («Tarea borrada.») con, si
 * hace falta, un botón («Deshacer»), y se va sola a los pocos segundos. Se puede cerrar
 * antes, y no se va mientras tiene el ratón encima o el foco dentro (que dé tiempo a pulsar).
 *
 * Va dentro de una región `role="status"` que ya está en la página (`RegionAvisos`), para
 * que los lectores de pantalla lo anuncien al aparecer. Sin JavaScript se queda a la vista
 * hasta la siguiente página y sus botones, que son formularios, funcionan igual.
 */
export function AvisoTemporal({
  clave,
  texto,
  error = false,
  duracionMs = DURACION_AVISO_MS,
  accionCerrar,
  alCerrar,
  children,
}: {
  /** Distinta en cada aviso: uno nuevo con el mismo texto vuelve a salir y a contar. */
  clave: string | number;
  texto: string;
  /** Algo ha ido mal: se pinta como error. */
  error?: boolean;
  duracionMs?: number;
  /** Acción de servidor de «Cerrar» (borra la cookie del aviso): así cierra también sin JavaScript. */
  accionCerrar?: (datos: FormData) => void | Promise<void>;
  /** Se llama al cerrarse, a mano o por tiempo. */
  alCerrar?: () => void;
  /** Los botones del aviso («Deshacer»): formularios o botones. */
  children?: ReactNode;
}) {
  const [cerrado, setCerrado] = useState<string | number | null>(null);
  const [parado, setParado] = useState(false);
  const visible = cerrado !== clave;

  useEffect(() => {
    if (!visible || parado) return;
    const t = setTimeout(() => {
      setCerrado(clave);
      alCerrar?.();
    }, duracionMs);
    return () => clearTimeout(t);
  }, [clave, visible, parado, duracionMs, alCerrar]);

  if (!visible) return null;
  const cerrar = () => {
    setCerrado(clave);
    alCerrar?.();
  };
  const botonCerrar = (tipo: "submit" | "button") => (
    <Boton type={tipo} variante="discreto" tamano="pequeno" className="aviso-temporal-cerrar" aria-label="Cerrar el aviso" onClick={tipo === "button" ? cerrar : undefined}>
      <span aria-hidden="true">×</span>
    </Boton>
  );
  return (
    <div
      className={error ? "aviso-temporal aviso-temporal-error" : "aviso-temporal"}
      data-aviso-temporal={clave}
      data-error={error || undefined}
      onMouseEnter={() => setParado(true)}
      onMouseLeave={() => setParado(false)}
      onFocus={() => setParado(true)}
      onBlur={() => setParado(false)}
    >
      <IconoTono tono={error ? "peligro" : "info"} />
      <p className="aviso-temporal-texto">{texto}</p>
      {children}
      {accionCerrar ? (
        // El formulario se envía (la cookie se borra) y, mientras, el aviso ya se ha quitado.
        <form action={accionCerrar} onSubmit={cerrar}>
          {botonCerrar("submit")}
        </form>
      ) : (
        botonCerrar("button")
      )}
    </div>
  );
}

/**
 * La región viva en la que salen los avisos temporales, fija abajo. Tiene que estar siempre
 * en la página, aunque esté vacía: un lector de pantalla solo anuncia lo que cambia dentro
 * de una región que ya existía.
 */
export function RegionAvisos({ children, enLinea = false }: { children?: ReactNode; /** En su sitio en vez de fija abajo (el catálogo). */ enLinea?: boolean }) {
  return (
    <div className={enLinea ? "avisos-temporales en-linea" : "avisos-temporales"} role="status" aria-live="polite" data-avisos-temporales>
      {children}
    </div>
  );
}
