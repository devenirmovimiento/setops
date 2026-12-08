// Secciones de «Mantenimiento» del panel de una estación: recordatorios, tareas de la caja,
// prueba de salidas y firmware.

import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { ahoraSegundos } from "@/lib/cultivos";
import { tieneCapacidad } from "@/lib/estaciones";
import { actualizacionPara, firmwareDisponible } from "@/lib/firmware-disponible";
import { duracionDeposito } from "@/lib/mantenimiento";
import { TAMANO_MAXIMO_FIRMWARE } from "@/lib/ota";
import { tareasPendientes } from "@/lib/tareas";
import { Aviso } from "../../../componentes/aviso";
import { DetallesTecnicos, Explicacion, NoDisponible, Seccion } from "../../../componentes/compartidos";
import { FormularioActualizar, FormularioPreferenciasOta } from "../../../componentes/formulario-actualizacion";
import { FormularioFirmware } from "../../../componentes/formulario-firmware";
import { Plegable } from "../../../componentes/plegable";
import { SeccionMantenimiento } from "../../../componentes/seccion-mantenimiento";
import { SeccionPrueba } from "../../../componentes/seccion-prueba";
import { BloqueTareas } from "../../../componentes/tareas";
import type { ContextoPanel, Pintores } from "./contexto";

export function SeccionTareas({ ctx }: { ctx: ContextoPanel }) {
  const { estacion } = ctx;
  return (
    <Seccion id="tareas" titulo="Tareas de esta caja">
      <BloqueTareas
        tareas={tareasPendientes({ estacionId: estacion.id })}
        ahora_s={ahoraSegundos()}
        zona={ctx.zona}
        tipo="mantenimiento"
        estacionId={estacion.id}
        vacio="No hay tareas pendientes para esta caja."
      />
    </Seccion>
  );
}

export function SeccionFirmware({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo } = ctx;
  const sinOta = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota);
  // Lo que la web tiene para ofrecer (SETOPS_FIRMWARE_DIR) y si a esta estación le toca.
  const disponible = firmwareDisponible();
  const pendiente = actualizacionPara(estacion, disponible);
  return (
    <Seccion id="firmware" titulo="Firmware">
      <p>
        Versión instalada: <strong>{vivo.estado?.version ?? estacion.version_firmware ?? "desconocida"}</strong>
      </p>
      {sinOta ? (
        <NoDisponible>
          El firmware de esta estación no admite la actualización por WiFi (capacidad <code>ota</code>, desde la
          versión 0.3.0). Hay que flashearla una vez por USB; las siguientes ya se pueden hacer desde aquí.
        </NoDisponible>
      ) : (
        <>
          <Aviso tono="aviso" className="aviso-de-pagina">
            <p>
              <strong>Mientras se actualiza, la caja no regula</strong>: <strong>no la desenchufes</strong> hasta un
              minuto después.
            </p>
            <Explicacion resumen="Por qué">
              <p>
                Apaga los atomizadores, el ventilador y el calentador hasta que arranca con el firmware nuevo (unos 15–30
                s de subida y unos segundos de reinicio). El firmware nuevo queda a prueba 60 s y, si se reinicia en ese
                rato, vuelve solo al anterior.
              </p>
            </Explicacion>
          </Aviso>
          {pendiente ? (
            <div data-actualizacion={pendiente.version}>
              <h3>Hay una versión nueva: {pendiente.version}</h3>
              <FormularioActualizar estacionId={estacion.id} version={pendiente.version} tieneClave={estacion.tiene_clave_ota} />
            </div>
          ) : disponible ? (
            <p data-al-dia>
              Está al día: la web no tiene un firmware más nuevo (el último es el {disponible.version}).
            </p>
          ) : (
            <>
              <p className="meta" data-sin-carpeta>
                La web no tiene firmwares que ofrecer: se puede subir el archivo a mano, abajo.
              </p>
              <DetallesTecnicos>
                <p className="meta">
                  Para actualizar con un clic o sola, deja los <code>setops-firmware-X.Y.Z.bin</code> en la carpeta de{" "}
                  <code>SETOPS_FIRMWARE_DIR</code> (ver Sistema).
                </p>
              </DetallesTecnicos>
            </>
          )}
          {/* Un ajuste que se toca una vez: plegado, con lo que hay ahora en su resumen. */}
          <Plegable
            resumen={`Actualizaciones automáticas: ${estacion.ota_auto ? "sí" : estacion.tiene_clave_ota ? "no, pero con un clic" : "no"}`}
          >
            <p className="ayuda-seccion" data-ayuda-seccion>
              {estacion.ota_auto
                ? "La web actualiza sola esta estación cuando hay un firmware nuevo."
                : estacion.tiene_clave_ota
                  ? "La web recuerda la contraseña de actualización: se actualiza con un clic. No lo hace sola."
                  : "La web no guarda su contraseña de actualización: se escribe en cada una."}
            </p>
            <FormularioPreferenciasOta estacionId={estacion.id} tieneClave={estacion.tiene_clave_ota} auto={estacion.ota_auto} />
          </Plegable>
          <Plegable resumen="Subir un archivo de firmware a mano">
            <FormularioFirmware estacionId={estacion.id} maximoBytes={TAMANO_MAXIMO_FIRMWARE} />
          </Plegable>
        </>
      )}
    </Seccion>
  );
}

export const PINTORES_MANTENIMIENTO: Pintores<"mantenimiento" | "tareas" | "prueba" | "firmware"> = {
  mantenimiento: (ctx) => (
    <SeccionMantenimiento
      estacionId={ctx.estacion.id}
      estado={ctx.mantenimiento}
      deposito_h={duracionDeposito(ctx.estacion.id)}
      zona={ctx.zona}
    />
  ),
  tareas: (ctx) => <SeccionTareas ctx={ctx} />,
  prueba: (ctx) => <SeccionPrueba estacion={ctx.estacion} estado={ctx.vivo.estado ?? null} conexion={ctx.conexion} />,
  firmware: (ctx) => <SeccionFirmware ctx={ctx} />,
};
