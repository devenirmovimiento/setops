"use client";

// Lo que da cada luz de una caja, para estimar la luz diaria (src/lib/dli.ts, sin base de datos).
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { FACTORES_PUBLICADOS, UNIDAD_PPFD, pideMedida, type Lamparas, type TipoLampara } from "@/lib/dli";
import { guardarLuzDeLamparas, type EstadoAccionLamparas } from "../acciones-lamparas";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

const texto = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));

export function FormularioLamparas({
  estacionId,
  luces,
  lamparas,
  conSensor,
}: {
  estacionId: number;
  /** Los ids de las luces de la caja. */
  luces: readonly string[];
  lamparas: Lamparas;
  /** Con sensor de luz se pide a cuánto equivalen sus lux; sin él, solo el PPFD al 100 %. */
  conSensor: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionLamparas>(guardarLuzDeLamparas);
  const errorDe = (campo: string) => resultado?.errores.find((e) => e.campo === campo)?.mensaje;
  const marca = resultado?.marca ?? 0;
  const numero = (campo: string, etiqueta: string, unidad: string, valor: number | null | undefined, ayuda?: string) => (
    <Campo etiqueta={etiqueta} unidad={unidad} error={errorDe(campo)} ayuda={ayuda}>
      <input name={campo} inputMode="decimal" defaultValue={texto(valor)} key={`${marca}-${valor ?? ""}`} autoComplete="off" data-campo-lampara={campo} />
    </Campo>
  );
  return (
    <form {...accion} data-formulario-lamparas>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {luces.map((id) => {
        const l = lamparas[id];
        const nombre = nombreSalida(id);
        // Sin sensor ahora, lo que ya estuviera puesto de sus lux se conserva.
        return (
          <fieldset key={id} data-lampara={id}>
            <legend>{nombre}</legend>
            <input type="hidden" name="lampara" value={id} />
            <div className="campos">
              {conSensor ? (
                <>
                  {numero(`lux_${id}`, "A estos lux del sensor", "lx", l?.medida?.lux)}
                  {numero(`ppfd_${id}`, "el medidor PAR marca", UNIDAD_PPFD, l?.medida?.ppfd)}
                  {pideMedida(id) ? null : (
                    <Campo etiqueta="Sin medidor: tipo de lámpara" error={errorDe(`tipo_${id}`)} ayuda="Lo medido manda sobre el tipo.">
                      <select name={`tipo_${id}`} defaultValue={l?.tipo ?? ""} key={`${marca}-${l?.tipo ?? ""}`}>
                        <option value="">Ninguno de estos (LED, no lo sé)</option>
                        {(Object.keys(FACTORES_PUBLICADOS) as TipoLampara[]).map((t) => (
                          <option key={t} value={t}>
                            {FACTORES_PUBLICADOS[t].nombre}
                          </option>
                        ))}
                      </select>
                    </Campo>
                  )}
                </>
              ) : (
                <>
                  <input type="hidden" name={`lux_${id}`} value={texto(l?.medida?.lux)} />
                  <input type="hidden" name={`ppfd_${id}`} value={texto(l?.medida?.ppfd)} />
                  <input type="hidden" name={`tipo_${id}`} value={l?.tipo ?? ""} />
                </>
              )}
              {numero(`ppfd100_${id}`, "PPFD al 100 %", UNIDAD_PPFD, l?.ppfd_100, "A la altura de las plantas, con el brillo al máximo.")}
            </div>
          </fieldset>
        );
      })}
      <p className="fila hueco-2">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar lo que da cada lámpara"}
        </Boton>
      </p>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
