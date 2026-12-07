// Bloque «Pausar la caja» del panel de una estación: solo existe si el firmware anuncia
// la capacidad `pausa`. Con un firmware anterior no se enseña nada.

import { CAPACIDADES, type Pausa } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import type { Vista } from "@/lib/vista";
import { FormularioPausa } from "./formulario-pausa";
import { Ayuda, NoDisponible, Seccion } from "./compartidos";
import { AyudaTermino } from "./ayuda-termino";

export function SeccionPausa({
  estacion,
  pausa,
  conexion,
  fuera = false,
  vista = "profundo",
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** `pausa` del último estado leído; `undefined` si aún no hay ninguno. */
  pausa: Pausa | undefined;
  conexion: Conexion;
  /** La caja está fuera de servicio: ya está todo apagado y no hay nada que pausar. */
  fuera?: boolean;
  /** En día a día no lleva el párrafo que explica para qué sirve; sin ella, va todo. */
  vista?: Vista;
}) {
  if (!tieneCapacidad(estacion, CAPACIDADES.pausa)) return null;
  const incompatible = avisoIncompatible(estacion);
  return (
    <Seccion
      id="pausa"
      titulo={
        <>
          Pausar la caja
          <AyudaTermino clave="pausa" />
        </>
      }
      ayuda={
        <Ayuda larga vista={vista}>
          Para cosechar o limpiar sin que nebulice ni ventile con la tapa abierta: apaga los atomizadores, el
          ventilador y el calentador durante unos minutos y después vuelve a regular sola, aunque cierres esta página.
        </Ayuda>
      }
    >
      {incompatible ? (
        <NoDisponible>No se puede pausar esta estación desde la web: {incompatible}.</NoDisponible>
      ) : fuera ? (
        <NoDisponible>
          La caja está fuera de servicio: ya está todo apagado, sin límite de tiempo. Para que vuelva a regular,
          ponla en servicio en <a href="#servicio">«Servicio»</a>.
        </NoDisponible>
      ) : conexion === "desconectada" ? (
        <NoDisponible>La estación no responde: no se puede pausar ni reanudar desde aquí.</NoDisponible>
      ) : (
        <FormularioPausa estacionId={estacion.id} pausa={pausa ?? { activa: false, restante_s: 0 }} />
      )}
    </Seccion>
  );
}
