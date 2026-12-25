// Sección «Ajustes de la instalación» del panel de una estación: los formularios si el
// firmware anuncia las capacidades `ajustes`, `composicion` (o, antes, `polaridad`) y
// `calibracion_co2`, y si no, qué hace falta.

import type { ReactNode } from "react";
import {
  CAPACIDADES,
  type Ajustes,
  type ComposicionEstacion,
  type EstadoAutoajuste,
  type LecturaSustrato,
} from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { rutaPagina } from "@/lib/secciones-estacion";
import Link from "./enlace";
import { FormularioAjustes, FormularioCalibracion, FormularioPolaridad } from "./formularios-instalacion";
import { NoDisponible, Seccion } from "./compartidos";

export function SeccionInstalacion({
  estacion,
  ajustes,
  errorAjustes,
  sensorConfigurado,
  composicion,
  autoajuste,
  sustrato,
  conCo2 = true,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** Lo que devuelve `GET /api/ajustes`, o `null` si no se ha podido leer. */
  ajustes: Ajustes | null;
  /** Por qué no se han podido leer los ajustes, si es el caso. */
  errorAjustes: string | null;
  /** `sensores.scd40.configurado` del último estado; `undefined` si no lo manda. */
  sensorConfigurado?: boolean;
  /** Lo que devuelve `GET /api/composicion`, con la capacidad `composicion` y los ajustes leídos. */
  composicion?: ComposicionEstacion;
  /** El grupo `autoajuste` del último estado (capacidad `autoajuste_rafaga`), si viene. */
  autoajuste?: EstadoAutoajuste;
  /** `sensores.sustrato` del último estado (con la sonda activada), si viene: lo medido. */
  sustrato?: LecturaSustrato;
  /** La caja lleva sensor de CO₂ (SCD40): sin él no hay nada que calibrar ni que configurarle. */
  conCo2?: boolean;
}) {
  const incompatible = avisoIncompatible(estacion);
  const conAjustes = tieneCapacidad(estacion, CAPACIDADES.ajustes);
  const conCalibracion = tieneCapacidad(estacion, CAPACIDADES.calibracion_co2);
  const conComposicion = tieneCapacidad(estacion, CAPACIDADES.composicion);

  let contenidoAjustes: ReactNode;
  if (incompatible) {
    contenidoAjustes = (
      <NoDisponible>
        No se pueden cambiar los ajustes de esta estación desde la web: {incompatible}.
      </NoDisponible>
    );
  } else if (estacion.capacidades === null) {
    contenidoAjustes = (
      <NoDisponible>
        Todavía no se sabe qué admite el firmware de esta estación. Cuando responda, aquí podrás decir si lleva
        calentador, a qué altitud está y calibrar su sensor de CO₂.
      </NoDisponible>
    );
  } else if (!conAjustes) {
    contenidoAjustes = (
      <NoDisponible data-sin-capacidad="ajustes">
        El firmware de esta estación no admite cambiar los ajustes de la instalación por la API (capacidad{" "}
        <code>ajustes</code>). Actualiza su firmware para decir desde aquí si lleva calentador, a qué altitud está
        y si el sensor de CO₂ se autocalibra; mientras tanto, el calentador se cambia en el portal de la estación.
      </NoDisponible>
    );
  } else if (ajustes) {
    contenidoAjustes = (
      <>
        <FormularioAjustes
          estacionId={estacion.id}
          ajustes={ajustes}
          sensorConfigurable={conCalibracion}
          {...(conComposicion && composicion ? { ventilador: composicion.salidas.ventilador } : {})}
          {...(conComposicion && tieneCapacidad(estacion, CAPACIDADES.piezas_ausentes)
            ? { calentadorEnComposicion: rutaPagina(estacion.id, "composicion") }
            : {})}
          {...(autoajuste ? { autoajuste } : {})}
          {...(sustrato ? { sustrato } : {})}
        />
        {conCo2 && conCalibracion && sensorConfigurado === false ? (
          <p className="ayuda">
            El sensor de CO₂ todavía no ha aplicado la altitud y la autocalibración (tarda unos segundos tras un
            cambio, y no lo hace mientras el sensor falla).
          </p>
        ) : null}
      </>
    );
  } else {
    contenidoAjustes = (
      <NoDisponible>
        No se han podido leer los ajustes de esta estación{errorAjustes ? `: ${errorAjustes}` : ""}. Cuando
        responda podrás cambiarlos aquí.
      </NoDisponible>
    );
  }

  // Qué conmuta cada salida (capacidad `composicion`), que también cambia la polaridad, está en
  // la subsección «Placa y composición»; sin ella, la polaridad de las salidas si el firmware la guarda
  // como ajuste (capacidad `polaridad`).
  let contenidoPolaridad: ReactNode = null;
  if (!incompatible && conComposicion) {
    contenidoPolaridad = (
      <p className="meta" data-enlace-composicion>
        Qué conmuta cada salida, su polaridad y sus pines se declaran en la subsección{" "}
        <Link href={rutaPagina(estacion.id, "composicion")}>Placa y composición</Link>.
      </p>
    );
  } else if (!incompatible && conAjustes && ajustes) {
    contenidoPolaridad =
      ajustes.salidas_activas_bajo !== undefined ? (
        <FormularioPolaridad estacionId={estacion.id} salidas={ajustes.salidas_activas_bajo} />
      ) : (
        <NoDisponible data-sin-capacidad="polaridad">
          El firmware de esta estación fija al compilar si cada salida se activa a nivel alto o bajo (capacidad{" "}
          <code>polaridad</code>). Actualízalo para cambiarlo desde aquí; si la placa lleva relés activos a nivel
          bajo, actualízala con el binario del entorno <code>esp32dev-reles</code> para que conserve su polaridad.
        </NoDisponible>
      );
  }

  let contenidoCalibracion: ReactNode = null;
  if (!conCo2) {
    contenidoCalibracion = (
      <p className="meta" data-sin-scd40>
        Esta caja no lleva sensor de CO₂ (SCD40): no hay nada que calibrar. Se declara en{" "}
        <Link href={rutaPagina(estacion.id, "composicion")}>Placa y composición</Link>.
      </p>
    );
  } else if (!incompatible && estacion.capacidades !== null) {
    contenidoCalibracion = conCalibracion ? (
      <FormularioCalibracion estacionId={estacion.id} />
    ) : (
      <NoDisponible data-sin-capacidad="calibracion_co2">
        Para calibrar el sensor de CO₂ desde aquí hace falta un firmware con la capacidad{" "}
        <code>calibracion_co2</code>: actualiza el de esta estación.
      </NoDisponible>
    );
  }

  return (
    <Seccion id="instalacion" titulo="Ajustes de la instalación">
      <div className="consignas">
        {/* El enlace a «Placa y composición» va primero: dice dónde está lo que antes vivía aquí. El
            formulario de polaridad de los firmwares sin `composicion`, detrás de los ajustes. */}
        {conComposicion ? contenidoPolaridad : null}
        {/* Los ajustes, la polaridad y la calibración, cada uno en su columna cuando caben. */}
        <div className="rejilla-secciones hueco-5" data-bloques-instalacion>
          <div className="consignas">{contenidoAjustes}</div>
          {conComposicion || !contenidoPolaridad ? null : <div className="consignas">{contenidoPolaridad}</div>}
          {contenidoCalibracion ? <div className="consignas">{contenidoCalibracion}</div> : null}
        </div>
      </div>
    </Seccion>
  );
}
