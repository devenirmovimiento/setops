"use client";

// «Luces a mano»: encender o apagar cualquier luz de la caja el tiempo que haga falta, para revisar el
// cultivo o fotografiarlo (`PUT /api/luces`, firmware 0.46.0). Al terminar, cada una vuelve sola a su
// horario. `LucesAMano` es la tarjeta de «Ahora», con todas; el menú de una luz (`MenuSalida`) lleva
// los mismos campos y botones para ella sola. Estilos en estilos/componentes/manual.css; se enseña en
// el catálogo (/referencia/componentes).

import { DURACIONES_LUZ, DURACION_LUZ_S, LUZ_A_MANO_BRILLO, TEXTOS_LUZ } from "@/lib/api-estacion/luces-a-mano";
import { MODOS_MANUAL, type LuzAMano } from "@/lib/api-estacion/tipos";
import { cambiarLucesAMano, type EstadoAccionManual } from "../estaciones/[id]/acciones";
import { Boton, GrupoBotones } from "./boton";
import { Campo } from "./campo";
import { CampoClaveActualizacion } from "./campo-clave-actualizacion";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Para encender otra con lo mismo no hay que volver a elegirlos. */
const CAMPOS = ["duracion_s", "brillo_pct"] as const;

/** Cuánto tiempo y a qué brillo: los campos `duracion_s` y `brillo_pct`. */
export function CamposLuzAMano({ enviando }: { enviando: boolean }) {
  return (
    <div className="luces-a-mano-campos">
      <Campo etiqueta="Durante">
        <select name="duracion_s" defaultValue={DURACION_LUZ_S} disabled={enviando}>
          {DURACIONES_LUZ.map((d) => (
            <option key={d.s} value={d.s}>
              {d.texto}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Brillo" unidad="%" ayuda="Solo en las que se regulan.">
        <input name="brillo_pct" type="number" inputMode="numeric" min={LUZ_A_MANO_BRILLO[0]} max={LUZ_A_MANO_BRILLO[1]} step={1} defaultValue={100} disabled={enviando} />
      </Campo>
    </div>
  );
}

/** Los tres botones de una luz, con el modo en que está pulsado. */
export function BotonesLuz({ id, nombre, modo, enviando }: { id: string; nombre: string; modo: LuzAMano["modo"]; enviando: boolean }) {
  return (
    <GrupoBotones etiqueta={`${nombre} a mano`}>
      {MODOS_MANUAL.map((m) => (
        <Boton
          key={m}
          type="submit"
          name="orden_luz"
          value={`${id}:${m}`}
          variante="secundario"
          tamano="pequeno"
          aria-pressed={modo === m}
          disabled={enviando}
          data-opcion-luz={m}
        >
          {TEXTOS_LUZ[m]}
        </Boton>
      ))}
    </GrupoBotones>
  );
}

export interface LuzDelPanel extends LuzAMano {
  id: string;
  nombre: string;
  /** Qué hace ahora y por qué, en una frase. */
  ahora: string;
}

export function LucesAMano({ estacionId, luces, tieneClave }: { estacionId: number; luces: readonly LuzDelPanel[]; tieneClave: boolean }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionManual>(cambiarLucesAMano, { conservar: CAMPOS });
  const varias = luces.length > 1;
  return (
    <form {...accion} className="pila hueco-3" data-formulario="luces-a-mano">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div>
        <h3>{varias ? "Luces a mano" : "Luz a mano"}</h3>
        <p className="meta">
          Para revisar el cultivo o fotografiarlo. Al terminar el tiempo {varias ? "vuelven solas" : "vuelve sola"} a su horario.
        </p>
      </div>
      <CamposLuzAMano enviando={enviando} />
      <ul className="luces-a-mano lista-limpia">
        {luces.map((l) => (
          <li key={l.id} data-luz-a-mano={l.id} data-modo={l.modo}>
            <span>
              <strong>{l.nombre}</strong>
              <small className="ayuda">{l.ahora}</small>
            </span>
            <BotonesLuz id={l.id} nombre={l.nombre} modo={l.modo} enviando={enviando} />
          </li>
        ))}
        {varias ? (
          <li data-luz-a-mano="todas">
            <strong>Todas</strong>
            <GrupoBotones etiqueta="Todas las luces a mano">
              {MODOS_MANUAL.map((m) => (
                <Boton key={m} type="submit" name="orden_luz" value={`todas:${m}`} variante="secundario" tamano="pequeno" disabled={enviando} data-opcion-luz={m}>
                  {TEXTOS_LUZ[m]}
                </Boton>
              ))}
            </GrupoBotones>
          </li>
        ) : null}
      </ul>
      <CampoClaveActualizacion tieneClave={tieneClave} enviando={enviando} />
      <MensajeResultado resultado={resultado} enviando={enviando} esperando={<p>Enviando…</p>} />
    </form>
  );
}
