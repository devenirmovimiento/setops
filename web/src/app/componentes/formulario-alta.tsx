"use client";

import { useActionState } from "react";
import { buscar, darDeAlta, type EstadoFormulario } from "../acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { useAccionFormulario } from "./usar-accion-formulario";

export function FormularioAlta() {
  const [alta, accionAlta, dandoDeAlta] = useAccionFormulario<EstadoFormulario>(darDeAlta);
  const [busqueda, accionBuscar, buscando] = useActionState<EstadoFormulario | null>(buscar, null);

  return (
    <div className="alta pila hueco-4">
      <form {...accionAlta} className="fila">
        <label htmlFor="direccion">IP o nombre</label>
        <input
          id="direccion"
          name="direccion"
          placeholder="192.168.1.40 o setops-caja1.local"
          required
          autoComplete="off"
          spellCheck={false}
        />
        <Boton type="submit" disabled={dandoDeAlta}>
          {dandoDeAlta ? "Comprobando…" : "Dar de alta"}
        </Boton>
      </form>
      <MensajeResultado resultado={alta} />

      <form action={accionBuscar} className="fila">
        <span className="ayuda">O busca las que se anuncian en la red local (<code>_setops._tcp</code>):</span>
        <Boton type="submit" disabled={buscando} variante="secundario">
          {buscando ? "Buscando…" : "Buscar en la red"}
        </Boton>
      </form>
      <MensajeResultado resultado={busqueda} />
    </div>
  );
}
