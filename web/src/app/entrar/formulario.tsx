"use client";

import { useActionState } from "react";
import { entrar, type EstadoEntrar } from "./acciones";
import { MensajeResultado } from "../componentes/compartidos";

export function FormularioEntrar({ desde }: { desde: string }) {
  const [resultado, accion, enviando] = useActionState<EstadoEntrar | null, FormData>(entrar, null);

  return (
    <form action={accion} className="formulario-entrar">
      <input type="hidden" name="desde" value={desde} />
      <div className="campo">
        <label htmlFor="clave-acceso">Contraseña</label>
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
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Comprobando…" : "Entrar"}
        </button>
      </div>
      <MensajeResultado resultado={resultado ? { ok: false, mensaje: resultado.mensaje } : null} enviando={enviando} id="clave-acceso-error" />
    </form>
  );
}
