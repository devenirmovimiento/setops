"use client";

import { useActionState } from "react";
import { entrar, type EstadoEntrar } from "./acciones";
import { MensajeResultado } from "../componentes/compartidos";
import { Boton } from "../componentes/boton";
import { Campo } from "../componentes/campo";

export function FormularioEntrar({ desde }: { desde: string }) {
  const [resultado, accion, enviando] = useActionState<EstadoEntrar | null, FormData>(entrar, null);

  return (
    <form action={accion} className="formulario-entrar" data-ancho-pagina="lectura">
      <input type="hidden" name="desde" value={desde} />
      <Campo etiqueta="Contraseña">
        <input
          id="clave-acceso"
          name="clave"
          type="password"
          required
          autoComplete="current-password"
          autoFocus
          disabled={enviando}
          aria-invalid={resultado ? true : undefined}
          aria-describedby={resultado ? "clave-acceso-error" : undefined}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Comprobando…" : "Entrar"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado ? { ok: false, mensaje: resultado.mensaje } : null} enviando={enviando} id="clave-acceso-error" />
    </form>
  );
}
