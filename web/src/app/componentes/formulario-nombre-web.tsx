"use client";

import { useActionState } from "react";
import { cambiarNombreWeb, type EstadoAccionNombre } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo } from "./campo";

/**
 * Campo para poner a mano el nombre con el que la estación se ve en la web: texto libre
 * (mayúsculas, espacios, acentos…). No toca la placa. Vacío, vuelve al nombre de la placa.
 */
export function FormularioNombreWeb({
  estacionId,
  nombre,
  propio,
  nombreRed,
  maximo,
}: {
  estacionId: number;
  nombre: string;
  /** El nombre está puesto a mano; si no, es el de la placa. */
  propio: boolean;
  nombreRed: string;
  maximo: number;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionNombre | null, FormData>(cambiarNombreWeb, null);
  return (
    <form action={accion} className="formulario-nombre" data-formulario="nombre-web">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Nombre en la web"
        ayuda={
          <>
            Hasta {maximo} caracteres, con mayúsculas, espacios, acentos o símbolos: «Caja 1 · Gírgola». Vacío, se ve
            con el nombre de la placa («{nombreRed}»).
          </>
        }
      >
        <input
          id="nombre-web-estacion"
          name="nombre"
          type="text"
          // Tras guardar, el campo enseña el nombre que ha quedado.
          key={resultado?.marca ?? 0}
          defaultValue={propio ? (resultado?.nombre ?? nombre) : ""}
          maxLength={maximo}
          placeholder={nombreRed}
          autoComplete="off"
        />
      </Campo>
      <Boton type="submit" disabled={enviando}>
        {enviando ? "Guardando…" : "Guardar el nombre"}
      </Boton>
      <MensajeResultado resultado={resultado} />
    </form>
  );
}
