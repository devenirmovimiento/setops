// Bloque «Riego» de «Mantenimiento»: qué hace la bomba de riego, cuánto ha regado hoy y, si está
// bloqueada, por qué, qué revisar y el botón que quita el bloqueo (pide la contraseña de actualización).

import { textoCausaRiego, textoEstadoRiego, revisarAntesDeDesbloquear } from "@/lib/api-estacion/riego";
import { bandejaConAgua, riegoBloqueado, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { duracion } from "@/lib/duracion";
import { enlaceCon } from "@/lib/vista";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { Aviso } from "./aviso";
import { Seccion } from "./compartidos";
import Link from "./enlace";
import { DesbloquearRiego } from "./formulario-riego";
import { Dato, ListaDatos } from "./lista-datos";

export function SeccionRiego({
  estacionId,
  estado,
  guardada,
}: {
  estacionId: number;
  estado: Pick<EstadoEstacion, "sensores" | "riego"> | null;
  /** La web tiene guardada la contraseña de actualización. */
  guardada: boolean;
}) {
  const riego = estado?.riego;
  if (!riego) return null;
  const bandeja = estado.sensores.bandeja;
  return (
    <Seccion id="riego" titulo="Riego">
      {riegoBloqueado(estado) ? (
        <>
          <Aviso tono="peligro" data-riego-bloqueado={riego.causa ?? ""}>
            <p>
              <strong>El riego está bloqueado</strong>: {textoCausaRiego(riego.causa)}. No volverá a regar hasta que quites el
              bloqueo.
            </p>
            <p>{revisarAntesDeDesbloquear(riego.causa)}</p>
          </Aviso>
          <DesbloquearRiego estacionId={estacionId} riego={riego} guardada={guardada} />
        </>
      ) : (
        <p data-estado-riego={riego.estado}>{textoEstadoRiego(riego)}</p>
      )}
      <ListaDatos>
        <Dato termino="Último riego">{riego.ultimo_hace_s === null ? "no consta" : `hace ${duracion(riego.ultimo_hace_s)}`}</Dato>
        <Dato termino="Bomba hoy">
          {duracion(riego.segundos_hoy)} de {duracion(riego.max_dia_s)}
        </Dato>
        <Dato termino="Bandeja">
          {bandeja === undefined
            ? "sin flotador: la caja no sabe si rebosa"
            : bandejaConAgua(estado)
              ? "con agua: vacíala, no riega mientras"
              : bandeja.ok === null
                ? "sin lectura"
                : "seca"}
        </Dato>
      </ListaDatos>
      <p>
        <Link href={enlaceCon(rutaSeccion(estacionId, "funciones"), {}, "funciones")}>Cambiar cuándo y cuánto riega</Link>
      </p>
    </Seccion>
  );
}
