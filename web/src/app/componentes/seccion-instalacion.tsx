// Sección «Ajustes de la instalación» del panel de una estación: los formularios si el
// firmware anuncia las capacidades `ajustes` y `calibracion_co2`, y si no, qué hace falta.

import type { ReactNode } from "react";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { FormularioAjustes, FormularioCalibracion } from "./formularios-instalacion";

export function SeccionInstalacion({
  estacion,
  ajustes,
  errorAjustes,
  sensorConfigurado,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** Lo que devuelve `GET /api/ajustes`, o `null` si no se ha podido leer. */
  ajustes: Ajustes | null;
  /** Por qué no se han podido leer los ajustes, si es el caso. */
  errorAjustes: string | null;
  /** `sensores.scd40.configurado` del último estado; `undefined` si no lo manda. */
  sensorConfigurado?: boolean;
}) {
  const incompatible = avisoIncompatible(estacion);
  const conAjustes = tieneCapacidad(estacion, CAPACIDADES.ajustes);
  const conCalibracion = tieneCapacidad(estacion, CAPACIDADES.calibracion_co2);

  let contenidoAjustes: ReactNode;
  if (incompatible) {
    contenidoAjustes = (
      <p className="vacio">
        No se pueden cambiar los ajustes de esta estación desde la web: {incompatible}.
      </p>
    );
  } else if (estacion.capacidades === null) {
    contenidoAjustes = (
      <p className="vacio">
        Todavía no se sabe qué admite el firmware de esta estación. Cuando responda, aquí podrás decir si lleva
        calentador, a qué altitud está y calibrar su sensor de CO₂.
      </p>
    );
  } else if (!conAjustes) {
    contenidoAjustes = (
      <p className="vacio" data-sin-capacidad="ajustes">
        El firmware de esta estación no admite cambiar los ajustes de la instalación por la API (capacidad{" "}
        <code>ajustes</code>). Actualiza su firmware para decir desde aquí si lleva calentador, a qué altitud está
        y si el sensor de CO₂ se autocalibra; mientras tanto, el calentador se cambia en el portal de la estación.
      </p>
    );
  } else if (ajustes) {
    contenidoAjustes = (
      <>
        <FormularioAjustes estacionId={estacion.id} ajustes={ajustes} sensorConfigurable={conCalibracion} />
        {conCalibracion && sensorConfigurado === false ? (
          <p className="ayuda">
            El sensor de CO₂ todavía no ha aplicado la altitud y la autocalibración (tarda unos segundos tras un
            cambio, y no lo hace mientras el sensor falla).
          </p>
        ) : null}
      </>
    );
  } else {
    contenidoAjustes = (
      <p className="vacio">
        No se han podido leer los ajustes de esta estación{errorAjustes ? `: ${errorAjustes}` : ""}. Cuando
        responda podrás cambiarlos aquí.
      </p>
    );
  }

  let contenidoCalibracion: ReactNode = null;
  if (!incompatible && estacion.capacidades !== null) {
    contenidoCalibracion = conCalibracion ? (
      <FormularioCalibracion estacionId={estacion.id} />
    ) : (
      <p className="vacio" data-sin-capacidad="calibracion_co2">
        Para calibrar el sensor de CO₂ desde aquí hace falta un firmware con la capacidad{" "}
        <code>calibracion_co2</code>: actualiza el de esta estación.
      </p>
    );
  }

  return (
    <section id="instalacion">
      <h2>Ajustes de la instalación</h2>
      <div className="consignas">
        {contenidoAjustes}
        {contenidoCalibracion}
      </div>
    </section>
  );
}
