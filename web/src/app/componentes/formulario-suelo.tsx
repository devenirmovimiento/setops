"use client";

// Asistente de calibración de una sonda de humedad del suelo (`PUT /api/calibracion/suelo`), en
// «Mantenimiento»: medir con la sonda al aire, medir con la sonda en agua y guardar los dos
// puntos. Lo medido va y vuelve en la respuesta de cada paso: hasta «Guardar» no se escribe nada
// en la placa, así que dejarlo a medias conserva la calibración que hubiera.

import type { IdSondaSuelo } from "@/lib/api-estacion/suelo";
import { nombreSondaSuelo } from "@/lib/api-estacion/tipos";
import { calibrarSondaSuelo, type EstadoAccionSuelo } from "../estaciones/[id]/acciones";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

const PASOS = [
  { id: "seco", titulo: "Sonda al aire" },
  { id: "mojado", titulo: "Sonda en agua" },
  { id: "guardar", titulo: "Guardar" },
] as const;

export function FormularioSuelo({
  estacionId,
  sonda,
  calibrada,
  guardada,
}: {
  estacionId: number;
  sonda: IdSondaSuelo;
  calibrada: boolean;
  /** La web tiene guardada la contraseña de actualización de la estación. */
  guardada: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionSuelo>(calibrarSondaSuelo);
  const seco = resultado?.seco_mv ?? null;
  const mojado = resultado?.mojado_mv ?? null;
  const paso = seco === null ? 0 : mojado === null ? 1 : 2;
  const mv = (v: number) => `${v.toLocaleString("es-ES")} mV`;
  const id = (campo: string) => `${sonda}-${campo}`;

  return (
    <form {...accion} className="pila hueco-3" data-calibrar-suelo={sonda} data-paso={PASOS[paso].id}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="sonda" value={sonda} />
      {seco !== null ? <input type="hidden" name="seco_mv" value={seco} /> : null}
      {mojado !== null ? <input type="hidden" name="mojado_mv" value={mojado} /> : null}
      <h3>
        {calibrada ? "Volver a calibrar" : "Calibrar"}: {nombreSondaSuelo(sonda).toLowerCase()}
      </h3>
      <p>
        <strong>
          Paso {paso + 1} de {PASOS.length}: {PASOS[paso].titulo}.
        </strong>{" "}
        {paso === 0
          ? "Saca la sonda de la tierra, límpiala y sécala bien. Déjala al aire, sin tocar la parte plana, espera 10 segundos y mide."
          : paso === 1
            ? "Métela en un vaso de agua solo hasta la línea marcada, con la electrónica fuera del agua. Espera 10 segundos y mide."
            : "Los dos puntos están medidos. Guárdalos en la placa y vuelve a clavar la sonda en la tierra."}
      </p>
      {seco !== null ? (
        <p className="meta" data-puntos-suelo>
          Al aire, {mv(seco)}
          {mojado === null ? "" : ` · en agua, ${mv(mojado)}`}.
        </p>
      ) : null}
      {paso === 2 ? (
        <>
          <Campo
            etiqueta="Contraseña de actualización de la estación"
            ayuda={
              guardada
                ? "La web la tiene guardada: deja el campo vacío para usarla."
                : "La que se puso en el portal de configuración de la caja."
            }
          >
            <input
              id={id("clave")}
              name="clave"
              type="password"
              required={!guardada}
              minLength={8}
              maxLength={64}
              autoComplete="off"
              disabled={enviando}
              placeholder={guardada ? "La que guarda la web" : undefined}
            />
          </Campo>
          {guardada ? null : (
            <CampoCasilla etiqueta="Recordarla en la web, para no volver a escribirla">
              <input id={id("recordar")} type="checkbox" name="recordar" value="si" />
            </CampoCasilla>
          )}
        </>
      ) : null}
      <div className="fila">
        <Boton type="submit" name="paso" value={PASOS[paso].id} disabled={enviando}>
          {enviando ? (paso === 2 ? "Guardando…" : "Midiendo…") : paso === 0 ? "Medir al aire" : paso === 1 ? "Medir en agua" : "Guardar la calibración"}
        </Boton>
        {paso > 0 ? (
          <Boton type="submit" name="paso" value="empezar" variante="secundario" disabled={enviando} formNoValidate>
            Empezar de nuevo
          </Boton>
        ) : null}
      </div>
      <MensajeResultado resultado={resultado?.mensaje ? { ok: resultado.ok, mensaje: resultado.mensaje } : null} enviando={enviando} />
    </form>
  );
}
