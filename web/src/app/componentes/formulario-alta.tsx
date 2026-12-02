"use client";

import { useActionState } from "react";
import { buscar, darDeAlta, type EstadoFormulario } from "../acciones";

export function FormularioAlta() {
  const [alta, accionAlta, dandoDeAlta] = useActionState<EstadoFormulario | null, FormData>(darDeAlta, null);
  const [busqueda, accionBuscar, buscando] = useActionState<EstadoFormulario | null>(buscar, null);

  return (
    <div className="alta">
      <form action={accionAlta} className="fila">
        <label htmlFor="direccion">IP o nombre</label>
        <input
          id="direccion"
          name="direccion"
          placeholder="192.168.1.40 o setops-caja1.local"
          required
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" disabled={dandoDeAlta}>
          {dandoDeAlta ? "Comprobando…" : "Dar de alta"}
        </button>
      </form>
      {alta ? <p className={alta.ok ? "aviso" : "error"}>{alta.mensaje}</p> : null}

      <form action={accionBuscar} className="fila">
        <span className="ayuda">O busca las que se anuncian en la red local (<code>_setops._tcp</code>):</span>
        <button type="submit" disabled={buscando} className="secundario">
          {buscando ? "Buscando…" : "Buscar en la red"}
        </button>
      </form>
      {busqueda ? <p className={busqueda.ok ? "aviso" : "error"}>{busqueda.mensaje}</p> : null}
    </div>
  );
}
