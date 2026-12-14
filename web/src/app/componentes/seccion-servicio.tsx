// Bloque «Servicio» del panel de una estación: el interruptor «En servicio / Fuera de
// servicio» para una caja montada pero sin usar. Solo con un firmware que anuncie la
// capacidad `fuera_de_servicio`; con uno anterior conocido, dice que hay que actualizarlo.

import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon, type Vista } from "@/lib/vista";
import { FormularioServicio } from "./formulario-servicio";
import { Ayuda, NoDisponible, Seccion } from "./compartidos";

import { AyudaTermino } from "./ayuda-termino";
import { Chip } from "@/app/componentes/chip";
import { conRutaBase } from "@/lib/ruta-base";

/** Etiqueta «Fuera de servicio» para cabeceras y tarjetas: texto además de color. */
export function InsigniaFueraDeServicio() {
  return (
    <Chip tono="aviso" data-insignia-servicio data-servicio="fuera">
      Fuera de servicio
    </Chip>
  );
}

export function SeccionServicio({
  estacion,
  fuera,
  conexion,
  vista = "profundo",
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** `fuera_de_servicio` del último estado leído; `undefined` si aún no hay ninguno o no lo trae. */
  fuera: boolean | undefined;
  conexion: Conexion;
  /**
   * En día a día no lleva el párrafo que explica para qué sirve (lo que va a pasar ya lo
   * dice la confirmación del interruptor); sin ella, va todo.
   */
  vista?: Vista;
}) {
  // `capacidades` null = aún sin leer (alta anterior): no se sabe, no se enseña nada.
  if (estacion.capacidades === null) return null;
  const incompatible = avisoIncompatible(estacion);
  // «Firmware» está en la subsección «Mantenimiento»: el enlace lleva allí.
  const firmware = enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware");
  return (
    <Seccion
      id="servicio"
      titulo={
        <>
          Servicio
          <AyudaTermino clave="fuera-de-servicio" />
        </>
      }
      ayuda={
        <Ayuda larga vista={vista}>
          Si la caja está montada pero no la usas, ponla fuera de servicio: deja de nebulizar, ventilar y calentar
          hasta que la reactives, también después de un reinicio o de actualizar el firmware. Los sensores siguen
          midiendo y el histórico se sigue guardando. Mientras tanto no saltan alertas de humedad, temperatura, CO₂ ni
          de actuadores; las de conexión, de fallo de sensor y de reinicio sí.
        </Ayuda>
      }
    >
      {!tieneCapacidad(estacion, CAPACIDADES.fuera_de_servicio) ? (
        <NoDisponible>
          El firmware de esta estación no admite ponerla fuera de servicio (capacidad <code>fuera_de_servicio</code>,
          desde la versión 0.7.0). Actualízalo en <a href={conRutaBase(firmware)}>«Firmware»</a> para tener el interruptor aquí.
        </NoDisponible>
      ) : incompatible ? (
        <NoDisponible>No se puede cambiar el servicio de esta estación desde la web: {incompatible}.</NoDisponible>
      ) : conexion === "desconectada" || fuera === undefined ? (
        <NoDisponible>
          {fuera === true
            ? "La estación no responde. Lo último que dijo es que estaba fuera de servicio, y eso no cambia sola: "
            : "La estación no responde: "}
          no se puede cambiar su servicio desde aquí hasta que vuelva. También se puede cambiar en el portal de la
          placa (botón BOOT 3 s).
        </NoDisponible>
      ) : (
        <FormularioServicio estacionId={estacion.id} fuera={fuera} />
      )}
    </Seccion>
  );
}
