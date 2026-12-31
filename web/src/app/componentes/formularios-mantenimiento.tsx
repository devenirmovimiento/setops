"use client";

// Solo el tipo: src/lib/mantenimiento.ts abre la base y no puede llegar al navegador.
import type { TipoMantenimiento } from "@/lib/mantenimiento";
import { textoCantidad, type UnidadInsumo } from "@/lib/inventario-formato";
import { guardarAgua, guardarDeposito, marcarMantenimiento, type EstadoAccionMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useAccionFormulario } from "./usar-accion-formulario";

/** La acción recorta la nota a `NOTA_MAXIMA` de src/lib/mantenimiento.ts: el mismo valor. */
const NOTA_MAXIMA = 200;

/** Un repuesto del inventario que se puede descontar al hacer el mantenimiento. */
export interface Repuesto {
  id: number;
  nombre: string;
  unidad: UnidadInsumo;
  existencias: number;
}

/**
 * «Hecho hoy» de un tipo de mantenimiento, con una nota opcional. Con `repuestos` (el
 * filtro, los discos), ofrece descontar uno del inventario. Con `conRelleno` (la limpieza del
 * depósito en una caja con el recordatorio del relleno), ofrece apuntar también el relleno.
 */
export function FormularioHechoHoy({
  estacionId,
  tipo,
  nombre,
  repuestos = [],
  conRelleno = false,
}: {
  estacionId: number;
  tipo: TipoMantenimiento;
  nombre: string;
  repuestos?: Repuesto[];
  conRelleno?: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionMantenimiento>(marcarMantenimiento);
  const idNota = `mantenimiento-nota-${tipo}`;
  const idRepuesto = `mantenimiento-repuesto-${tipo}`;
  return (
    <form {...accion} className="formulario-mantenimiento">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="tipo" value={tipo} />
      <div className="fila">
        <input
          id={idNota}
          name="nota"
          maxLength={NOTA_MAXIMA}
          placeholder="Nota (opcional)"
          aria-label={`Nota sobre «${nombre}» (opcional)`}
          autoComplete="off"
        />
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Apuntando…" : "Hecho hoy"}
        </Boton>
      </div>
      {conRelleno ? (
        <CampoCasilla etiqueta="Apuntar también el relleno del depósito" data-con-relleno>
          <input type="checkbox" name="con_relleno" value="1" defaultChecked />
        </CampoCasilla>
      ) : null}
      {repuestos.length > 0 ? (
        <div className="fila repuesto-mantenimiento">
          <label htmlFor={idRepuesto}>Descontar del inventario</label>
          <select id={idRepuesto} name="repuesto" defaultValue={String(repuestos[0].id)}>
            <option value="">Nada</option>
            {repuestos.map((r) => (
              <option key={r.id} value={r.id}>
                {`1 de ${r.nombre} (hay ${textoCantidad(r.existencias, r.unidad)})`}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}

/** Horas de atomizador que aguanta el depósito de esta caja. */
export function FormularioDeposito({ estacionId, horas }: { estacionId: number; horas: number | null }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionMantenimiento>(guardarDeposito);
  return (
    <form {...accion} className="formulario-mantenimiento">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Horas de atomizador que aguanta el depósito"
        ayuda={
          <>
            Horas con algún atomizador encendido que dura uno lleno. Vacío: sin recordatorio.
          </>
        }
        accion={
          <Boton type="submit" variante="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </Boton>
        }
      >
        <input
          id="mantenimiento-deposito"
          name="deposito_horas"
          inputMode="decimal"
          defaultValue={horas === null ? "" : String(horas).replace(".", ",")}
          key={horas ?? "vacio"}
          autoComplete="off"
        />
      </Campo>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}

/** La casilla «Agua de pocas sales» de esta caja: la declara la persona; sin marcar, no se sabe. */
export function FormularioAguaPocasSales({ estacionId, declara, etiqueta }: { estacionId: number; declara: boolean; etiqueta: string }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionMantenimiento>(guardarAgua);
  return (
    <form {...accion} className="formulario-mantenimiento" data-agua-pocas-sales={declara ? "si" : "no-se-sabe"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <CampoCasilla
        etiqueta={etiqueta}
        ayuda="El agua con la que llenas esta caja. Sin marcar: no se sabe. La web no la mide; solo avisa al poner aquí una especie que la pide."
      >
        <input type="checkbox" name="agua_pocas_sales" value="1" defaultChecked={declara} key={declara ? "si" : "no"} />
      </CampoCasilla>
      <div className="fila">
        <Boton type="submit" variante="secundario" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
