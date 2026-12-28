// «Actualizar las N cajas al X.Y.Z» (src/lib/actualizar-todas.ts): el botón, que baja el firmware
// si hace falta y empieza el despliegue escalonado, y el aviso de arriba de la página que lo
// lleva, con «Ahora no» (no vuelve a salir hasta el siguiente firmware). Formularios normales:
// funcionan sin JavaScript.

import { avisarDeFirmware, textoActualizarTodas, type FirmwareParaTodas } from "@/lib/actualizar-todas";
import { VERSION_WEB } from "@/lib/novedades";
import { avisarDeVersion } from "@/lib/version-disponible";
import { BotonPaso } from "../estaciones/[id]/entregar/boton-paso";
import { actualizarTodasLasCajas, descartarFirmware } from "../sistema/acciones-version";
import { Aviso } from "./aviso";
import { Boton } from "./boton";

/** Lo que pasa al pulsarlo: no hay otra confirmación. */
function QuePasa({ nuevo }: { nuevo: FirmwareParaTodas }) {
  const sinClave = nuevo.cajas.filter((e) => !e.tiene_clave_ota).length;
  return (
    <>
      {nuevo.cajas.length > 1 ? "Primero va una; si arranca bien, las demás. " : ""}
      Cada caja deja de regular mientras se actualiza, alrededor de un minuto.
      {sinClave > 0 ? " Antes se pide la contraseña de actualización que falta." : ""}
    </>
  );
}

export function ActualizarTodas({ nuevo }: { nuevo: FirmwareParaTodas }) {
  return (
    <form action={actualizarTodasLasCajas} className="fila" data-actualizar-todas={nuevo.version}>
      <BotonPaso>{textoActualizarTodas(nuevo)}</BotonPaso>
      <span className="meta">
        <QuePasa nuevo={nuevo} />
      </span>
    </form>
  );
}

export function AvisoFirmware() {
  // De uno en uno: primero el de la web, que es quien sabe hablar con el firmware nuevo.
  const nuevo = avisarDeVersion(VERSION_WEB) ? null : avisarDeFirmware();
  if (!nuevo) return null;
  return (
    <Aviso
      tono="info"
      role="note"
      className="aviso-de-pagina"
      data-aviso-firmware={nuevo.version}
      acciones={
        <>
          <form action={actualizarTodasLasCajas}>
            <BotonPaso>{textoActualizarTodas(nuevo)}</BotonPaso>
          </form>
          <form action={descartarFirmware}>
            <input type="hidden" name="version" value={nuevo.version} />
            <Boton type="submit" variante="secundario" aria-label="Ahora no: cerrar el aviso del firmware nuevo">
              Ahora no
            </Boton>
          </form>
        </>
      }
    >
      <p>
        <strong>Hay un firmware nuevo para tus cajas ({nuevo.version}).</strong> <QuePasa nuevo={nuevo} />
      </p>
    </Aviso>
  );
}
