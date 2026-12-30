"use client";

// «Dividir la planta» de un cultivo de colección (src/lib/hechos-planta.ts): el nombre de la
// planta que sale, la caja en la que va y la fecha. La acción (`dividir`) crea el cultivo hijo,
// enlazado en la genealogía, lo apunta en el diario de la madre y lleva a la planta nueva.

import { dividir, type EstadoCultivo } from "../cultivos/acciones";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

export function FormularioDivision({
  cultivoId,
  nombre,
  cajas,
  cajaActual,
  hoy,
  inicio,
}: {
  cultivoId: number;
  /** El nombre que se propone para la planta nueva. */
  nombre: string;
  /** Todas las cajas; `llena`: sin plaza libre, no se puede elegir. */
  cajas: { id: number; nombre: string; llena: boolean }[];
  /** La caja de la madre: la que sale elegida si le queda sitio. */
  cajaActual: number;
  /** `AAAA-MM-DD`: hoy (la fecha propuesta y el tope) y el inicio de la madre (el mínimo). */
  hoy: string;
  inicio: string;
}) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoCultivo>(dividir);
  const libres = cajas.filter((c) => !c.llena);
  const elegida = libres.find((c) => c.id === cajaActual) ?? libres[0];
  return (
    <form {...accion} className="formulario-cultivo pila hueco-4" data-formulario="division">
      <input type="hidden" name="id" value={cultivoId} />
      <div className="campos">
        <Campo etiqueta="Nombre de la planta nueva">
          <input id={`nombre-division-${cultivoId}`} name="nombre" defaultValue={nombre} required maxLength={80} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Caja" ayuda={libres.length === 0 ? "Ninguna caja tiene una plaza libre: dale más plazas a una, o cierra o traslada un cultivo." : "La planta nueva ocupa una plaza."}>
          <select id={`caja-division-${cultivoId}`} name="estacion" defaultValue={elegida?.id ?? ""} required>
            <option value="" disabled>
              Elige una
            </option>
            {cajas.map((c) => (
              <option key={c.id} value={c.id} disabled={c.llena}>
                {c.llena ? `${c.nombre} (sin plazas libres)` : c.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Fecha de la división">
          <input id={`fecha-division-${cultivoId}`} name="cuando" type="date" defaultValue={hoy} min={inicio} max={hoy} required className="corto" />
        </Campo>
      </div>
      <Campo etiqueta="Notas de la planta nueva" ayuda="Opcional: qué parte es, cuántas raíces lleva…">
        <textarea id={`notas-division-${cultivoId}`} name="notas" maxLength={2000} rows={2} />
      </Campo>
      <div className="fila">
        <Boton type="submit" disabled={enviando || libres.length === 0}>
          {enviando ? "Dividiendo…" : "Dividir la planta"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} />
    </form>
  );
}
