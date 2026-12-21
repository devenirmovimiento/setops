"use client";

// La fila con la que terminan los formularios que cambian algo en la placa (consignas, luz,
// aire y bomba, instalación, polaridad, composición): el botón que envía, «Deshacer cambios» y
// el estado en palabras. Igual en todos:
//
// - Con JavaScript, el botón principal se desactiva sin cambios o con errores. Antes de
//   hidratar (sin JavaScript) no: el formulario se envía igual y la estación valida.
//   `bloqueado` (una confirmación propia sin marcar) lo desactiva siempre.
// - Con cambios sin aplicar se queda pegada al borde de abajo del área de contenido
//   (barra-aplicar.css), encima de la navegación de abajo del móvil.
// - Mientras hay cambios a medias, salir de la página (cerrar, recargar, otra dirección) pide
//   confirmación con `beforeunload`. La navegación interna de Next no se intercepta: la versión
//   instalada no da una forma limpia de hacerlo.

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Boton } from "./boton";

const sinSuscripcion = () => () => {};

/** El estado en palabras: «Lo que tiene la estación», «3 cambios sin aplicar»… */
export function textoEstadoAplicar({
  modificado,
  cambios,
  errores,
}: {
  modificado: boolean;
  cambios?: number;
  errores?: boolean;
}): string {
  if (!modificado) return "Lo que tiene la estación.";
  if (errores) return "Corrige lo marcado antes de aplicar.";
  if (cambios === undefined || cambios < 1) return "Hay cambios sin aplicar.";
  return cambios === 1 ? "Un cambio sin aplicar." : `${cambios} cambios sin aplicar.`;
}

export function BarraAplicar({
  enviando,
  modificado,
  deshacer,
  cambios,
  errores = false,
  bloqueado = false,
  motivo,
  texto = "Aplicar a la estación",
  textoOcupado = "Aplicando…",
  etiqueta = "Aplicar los cambios",
}: {
  enviando: boolean;
  /** Hay algo distinto de lo que tiene la estación (`modificado` de `useBaseEditable`). */
  modificado: boolean;
  deshacer: () => void;
  /** Cuántos cambios hay sin aplicar, si el formulario los cuenta. */
  cambios?: number;
  /** La validación de la web encuentra algo que la estación no aceptaría. */
  errores?: boolean;
  /** Desactiva el botón también sin JavaScript (una confirmación propia sin marcar). */
  bloqueado?: boolean;
  /** Lo que falta o lo que pasará al enviar, tras el estado cuando hay cambios. */
  motivo?: ReactNode;
  texto?: string;
  textoOcupado?: string;
  /** Nombre accesible de la barra. */
  etiqueta?: string;
}) {
  const hidratado = useSyncExternalStore(sinSuscripcion, () => true, () => false);

  useEffect(() => {
    if (!modificado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Los navegadores antiguos piden también `returnValue`.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [modificado]);

  const desactivado = enviando || bloqueado || (hidratado && (!modificado || errores));
  return (
    <div className="barra-aplicar" role="group" aria-label={etiqueta} data-barra-aplicar data-pendiente={modificado ? "" : undefined}>
      <div className="fila">
        <Boton type="submit" disabled={desactivado}>
          {enviando ? textoOcupado : texto}
        </Boton>
        <Boton type="button" variante="secundario" onClick={deshacer} disabled={!modificado}>
          Deshacer cambios
        </Boton>
        <span className="ayuda" role="status" data-estado-aplicar>
          {textoEstadoAplicar({ modificado, cambios, errores })}
          {modificado && !errores && motivo ? <> {motivo}</> : null}
        </span>
      </div>
    </div>
  );
}
