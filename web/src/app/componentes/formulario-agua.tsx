"use client";

// Asistente de calibración de una sonda del agua (`POST /api/calibracion/agua`), en
// «Mantenimiento». A diferencia de la del suelo, cada punto se guarda en la sonda al ponerlo, así
// que cada paso lleva la contraseña. El primer punto borra los demás (en el pH), y por eso siempre
// se empieza por él.

import { useState } from "react";
import { VALORES_PUNTO_AGUA, nombreSondaAgua, type IdSondaAgua, type PuntoAgua } from "@/lib/api-estacion/agua";
import { calibrarSondaAgua, type EstadoAccionAgua } from "../estaciones/[id]/acciones";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

interface Paso {
  punto: PuntoAgua;
  titulo: string;
  texto: string;
  boton: string;
}

const PASOS: Record<IdSondaAgua, readonly Paso[]> = {
  ph: [
    {
      punto: "medio",
      titulo: "Solución de pH 7",
      texto: "Aclara la sonda con agua destilada, métela en la solución de pH 7 y espera uno o dos minutos, hasta que la lectura no cambie. Este punto borra la calibración anterior.",
      boton: "Calibrar en pH 7",
    },
    {
      punto: "bajo",
      titulo: "Solución de pH 4",
      texto: "Aclárala otra vez, métela en la solución de pH 4 y espera a que la lectura no cambie.",
      boton: "Calibrar en pH 4",
    },
    {
      punto: "alto",
      titulo: "Solución de pH 10 (opcional)",
      texto: "Solo hace falta si tu agua pasa de pH 7. Aclárala, métela en la solución de pH 10 y espera a que la lectura no cambie. Si no, ya has terminado: aclárala y devuélvela al agua.",
      boton: "Calibrar en pH 10",
    },
  ],
  ec: [
    {
      punto: "seco",
      titulo: "Sonda seca",
      texto: "Saca la sonda del agua, sécala bien y déjala al aire.",
      boton: "Calibrar en seco",
    },
    {
      punto: "patron",
      titulo: "Solución patrón",
      texto: "Mete la sonda en la solución patrón, muévela para soltar las burbujas y espera a que la lectura no cambie. Escribe el valor de la botella a 25 °C.",
      boton: "Calibrar con el patrón",
    },
  ],
};

export function FormularioAgua({
  estacionId,
  sonda,
  puntos,
  guardada,
}: {
  estacionId: number;
  sonda: IdSondaAgua;
  /** Los que dice la placa que tiene; `null`, no lo sabe. */
  puntos: number | null;
  /** La web tiene guardada la contraseña de actualización de la estación. */
  guardada: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionAgua>(calibrarSondaAgua);
  const [clave, setClave] = useState("");
  const pasos = PASOS[sonda];
  const hechos = resultado?.hechos ?? 0;
  const paso = pasos[hechos] as Paso | undefined;
  const id = (campo: string) => `${sonda}-${campo}`;
  const patron = VALORES_PUNTO_AGUA.patron!;

  return (
    <form {...accion} className="pila hueco-3" data-calibrar-agua={sonda} data-paso={paso?.punto ?? "hecho"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="sonda" value={sonda} />
      <input type="hidden" name="hechos" value={hechos} />
      <h3>
        {puntos ? "Volver a calibrar" : "Calibrar"}: {nombreSondaAgua(sonda).replace("Sonda", "sonda")}
      </h3>
      {paso ? (
        <p>
          <strong>
            Paso {hechos + 1} de {pasos.length}: {paso.titulo}.
          </strong>{" "}
          {paso.texto}
        </p>
      ) : (
        <p>
          <strong>Calibrada.</strong> Aclárala y devuélvela al agua.
        </p>
      )}
      {paso?.punto === "patron" ? (
        <Campo etiqueta="Valor de la solución patrón" unidad="µS/cm" ayuda="Elige una cercana a lo que mides: para hidroponía, la de 1413. 12,88 mS/cm son 12880.">
          <input id={id("valor")} name="valor" type="number" min={patron.minimo} max={patron.maximo} step={1} defaultValue={1413} required disabled={enviando} />
        </Campo>
      ) : null}
      {paso || puntos ? (
        <>
          <Campo
            etiqueta="Contraseña de actualización de la estación"
            ayuda={
              guardada ? "La web la tiene guardada: deja el campo vacío para usarla." : "La que se puso en el portal de configuración de la caja."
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
              value={clave}
              onChange={(e) => setClave(e.target.value)}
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
        {paso ? (
          <Boton type="submit" name="punto" value={paso.punto} disabled={enviando}>
            {enviando ? "Calibrando…" : paso.boton}
          </Boton>
        ) : null}
        {hechos > 0 ? (
          <Boton type="submit" name="punto" value="empezar" variante="secundario" disabled={enviando} formNoValidate>
            Empezar de nuevo
          </Boton>
        ) : puntos ? (
          <Boton type="submit" name="punto" value="borrar" variante="discreto" disabled={enviando}>
            Borrar la calibración
          </Boton>
        ) : null}
      </div>
      <MensajeResultado resultado={resultado?.mensaje ? { ok: resultado.ok, mensaje: resultado.mensaje } : null} enviando={enviando} />
    </form>
  );
}
