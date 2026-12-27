// Bloque «CO₂» de «Mantenimiento»: qué hace la válvula de CO₂, cuánto ha estado abierta y cuánto gas
// ha gastado hoy y, si está bloqueada, por qué, qué revisar y el botón que quita el bloqueo.

import { CO2_PULSOS_SIN_SUBIDA, revisarAntesDeDesbloquearCo2, textoCausaCo2, textoEstadoCo2 } from "@/lib/api-estacion/co2";
import { co2Bloqueado, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { duracion } from "@/lib/duracion";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Aviso } from "./aviso";
import { Seccion } from "./compartidos";
import Link from "./enlace";
import { DesbloquearCo2 } from "./formulario-co2";
import { Dato, ListaDatos } from "./lista-datos";

export function SeccionCo2({
  estacionId,
  estado,
  guardada,
}: {
  estacionId: number;
  estado: Pick<EstadoEstacion, "co2"> | null;
  /** La web tiene guardada la contraseña de actualización. */
  guardada: boolean;
}) {
  const co2 = estado?.co2;
  if (!co2) return null;
  return (
    <Seccion id="co2" titulo="CO₂">
      {co2Bloqueado(estado) ? (
        <>
          <Aviso tono="peligro" data-co2-bloqueado={co2.causa ?? ""}>
            <p>
              <strong>La válvula de CO₂ está bloqueada</strong>: {textoCausaCo2(co2.causa)}. No volverá a abrirse hasta que quites
              el bloqueo.
            </p>
            <p>{revisarAntesDeDesbloquearCo2(co2.causa)}</p>
          </Aviso>
          <DesbloquearCo2 estacionId={estacionId} co2={co2} guardada={guardada} />
        </>
      ) : (
        <p data-estado-co2={co2.estado}>{textoEstadoCo2(co2)}</p>
      )}
      <ListaDatos>
        <Dato termino="Válvula abierta hoy">
          {duracion(co2.segundos_hoy)} de {duracion(co2.max_dia_s)}
        </Dato>
        <Dato termino="Gas gastado hoy">
          {co2.litros_hoy === null
            ? "sin estimar: falta el caudal del regulador"
            : `unos ${co2.litros_hoy.toLocaleString("es-ES", { maximumFractionDigits: 1 })} L`}
        </Dato>
        <Dato termino="Pulsos seguidos sin que suba el CO₂">
          {co2.pulsos_sin_subida} de {CO2_PULSOS_SIN_SUBIDA}
        </Dato>
      </ListaDatos>
      <p>
        <Link href={enlaceCon(rutaSeccion(estacionId, "funciones"), {}, "funciones")}>Cambiar los pulsos y el tope del día</Link>
      </p>
    </Seccion>
  );
}
