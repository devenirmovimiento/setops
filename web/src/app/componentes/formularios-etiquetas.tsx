"use client";

// Formularios de la trazabilidad: la dirección de los QR (/sistema#etiquetas) y el botón que
// crea las tareas de revisar los hermanos de un cultivo contaminado.

import { useActionState } from "react";
import { guardarDireccionEtiquetas, revisarHermanos, type EstadoEtiquetas } from "../acciones-etiquetas";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo } from "./campo";

/** Dirección base de los QR: vacía, la de la página desde la que se imprime. */
export function FormularioDireccionQr({ guardada, actual }: { guardada: string | null; actual: string | null }) {
  const [resultado, accion, enviando] = useActionState<EstadoEtiquetas | null, FormData>(guardarDireccionEtiquetas, null);
  return (
    <form action={accion} className="formulario-mantenimiento" data-formulario-direccion-qr>
      <Campo
        etiqueta="Dirección de la web en los QR"
        ayuda={
          <>
            Vacía: la dirección con la que abras la página de la etiqueta
            {actual ? ` (ahora, ${actual})` : ""}. Pon otra si desde el móvil la web se abre con otra: la IP de la red
            local en vez de <code>localhost</code>, o su nombre en Tailscale. Las etiquetas ya impresas no cambian.
          </>
        }
        accion={
          <Boton type="submit" variante="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </Boton>
        }
      >
        <input
          id="direccion-qr"
          name="direccion"
          type="url"
          inputMode="url"
          defaultValue={guardada ?? ""}
          key={`${guardada ?? "vacia"}-${resultado?.marca ?? 0}`}
          placeholder={actual ?? "http://192.168.1.20:3000"}
          autoComplete="off"
          className="campo-ancho"
        />
      </Campo>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}

/** Crea la tarea «Revisar si hay contaminación» a los hermanos en curso que aún no la tienen. */
export function BotonRevisarHermanos({ cultivoId, pendientes }: { cultivoId: number; pendientes: number }) {
  const [resultado, accion, enviando] = useActionState<EstadoEtiquetas | null, FormData>(revisarHermanos, null);
  return (
    <form action={accion} className="formulario-cultivo pila hueco-4" data-revisar-hermanos>
      <input type="hidden" name="cultivo" value={cultivoId} />
      <div className="fila">
        <Boton type="submit" variante="secundario" tamano="pequeno" disabled={enviando || pendientes === 0}>
          {enviando
            ? "Creando…"
            : pendientes === 0
              ? "Todos tienen ya su tarea"
              : `Crear la tarea de revisarlos (${pendientes})`}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
