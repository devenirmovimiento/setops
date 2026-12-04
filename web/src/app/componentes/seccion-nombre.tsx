// Bloque «Nombre de la estación» del panel: el campo para renombrarla si el firmware
// anuncia la capacidad `nombre`; si no, cómo se hace en el portal de la placa.

import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import { FormularioNombre } from "./formulario-nombre";
import { Ayuda, NoDisponible, Seccion } from "./compartidos";

/** Cómo se cambia el nombre en el portal de configuración de la placa. */
export function ComoCambiarEnElPortal({ nombre }: { nombre: string }) {
  return (
    <>
      mantén pulsado el botón <strong>BOOT</strong> de la placa 3 s, conéctate desde el móvil a la red WiFi{" "}
      <code>{`setops-${nombre}`}</code> que abre y cambia «Nombre de la estación» en la página que aparece. Al guardar, la
      placa se reinicia.
    </>
  );
}

export function SeccionNombre({
  estacion,
  otrosNombres,
  conexion,
}: {
  estacion: Pick<Estacion, "id" | "nombre" | "capacidades" | "version_api">;
  /** Nombres de las demás estaciones dadas de alta, para avisar si se repite. */
  otrosNombres: string[];
  conexion: Conexion;
}) {
  // `capacidades` null = aún sin leer (alta anterior): no se sabe, no se enseña nada.
  if (estacion.capacidades === null) return null;
  const incompatible = avisoIncompatible(estacion);
  return (
    <Seccion
      id="nombre"
      titulo="Nombre de la estación"
      ayuda={
        <Ayuda>
          Es como aparece en la web y en la red: <code>{`setops-${estacion.nombre}.local`}</code>. Cambiarlo no toca la WiFi,
        las consignas ni el histórico, que la web guarda por la MAC de la placa. Si la diste de alta por su nombre{" "}
        <code>.local</code>, la web apunta también la dirección nueva.
        </Ayuda>
      }
    >
      {!tieneCapacidad(estacion, CAPACIDADES.nombre) ? (
        <NoDisponible data-sin-capacidad="nombre">
          El firmware de esta estación no admite cambiar el nombre desde la web (capacidad <code>nombre</code>, desde la
          versión 0.11.0). Se cambia en el portal de la placa: <ComoCambiarEnElPortal nombre={estacion.nombre} /> O
          actualiza el firmware en «Firmware» para cambiarlo aquí.
        </NoDisponible>
      ) : incompatible ? (
        <NoDisponible>No se puede cambiar el nombre de esta estación desde la web: {incompatible}.</NoDisponible>
      ) : conexion === "desconectada" ? (
        <NoDisponible>
          La estación no responde: no se le puede cambiar el nombre desde aquí hasta que vuelva. También se puede
          cambiar en el portal de la placa: <ComoCambiarEnElPortal nombre={estacion.nombre} />
        </NoDisponible>
      ) : (
        <FormularioNombre estacionId={estacion.id} nombre={estacion.nombre} otrosNombres={otrosNombres} />
      )}
    </Seccion>
  );
}
