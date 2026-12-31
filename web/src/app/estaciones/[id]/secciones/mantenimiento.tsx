// Secciones de «Mantenimiento» del panel de una estación: recordatorios, tareas de la caja
// y firmware. (La prueba de cada salida está en su menú: `MenuSalida`.)

import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { ahoraSegundos } from "@/lib/cultivos";
import { tieneCapacidad } from "@/lib/estaciones";
import { actualizacionPara, firmwareDisponible } from "@/lib/firmware-disponible";
import { consejoDe, entreParentesis, firmwareFallido } from "@/lib/firmware-fallido";
import { franjaDeCaja } from "@/lib/franja-caja";
import { declaraAguaPocasSales } from "@/lib/agua-pocas-sales";
import { duracionDeposito } from "@/lib/mantenimiento";
import { TAMANO_MAXIMO_FIRMWARE } from "@/lib/ota";
import { enlaceRegistroErrores } from "@/lib/registro-errores";
import { tareasPendientes } from "@/lib/tareas";
import { Aviso } from "../../../componentes/aviso";
import { BotonEnlace } from "../../../componentes/boton";
import { DetallesTecnicos, Explicacion, NoDisponible, Seccion } from "../../../componentes/compartidos";
import { FormularioActualizar, FormularioPreferenciasOta } from "../../../componentes/formulario-actualizacion";
import { FormularioFirmware } from "../../../componentes/formulario-firmware";
import { Plegable } from "../../../componentes/plegable";
import { SeccionAgua } from "../../../componentes/seccion-agua";
import { SeccionMantenimiento } from "../../../componentes/seccion-mantenimiento";
import { SeccionCo2 } from "../../../componentes/seccion-co2";
import { SeccionRiego } from "../../../componentes/seccion-riego";
import { SeccionSuelo } from "../../../componentes/seccion-suelo";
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
        pagina={{ ruta: ctx.ruta, parametros: ctx.parametros }}
      />
    </Seccion>
  );
}

/**
 * Lo que pasa mientras se actualiza: solo junto a lo que actualiza (el botón de la versión
 * pendiente o la subida a mano), no cuando no hay nada que actualizar.
 */
function AvisoMientrasActualiza() {
  return (
    <Aviso tono="aviso" className="aviso-de-pagina" data-aviso-actualizar>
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
  );
}

export function SeccionFirmware({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo } = ctx;
  const sinOta = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota);
  // Lo que la web tiene para ofrecer (SETOPS_FIRMWARE_DIR) y si a esta estación le toca.
  const disponible = firmwareDisponible();
  const pendiente = actualizacionPara(estacion, disponible);
  const fallo = pendiente ? firmwareFallido(estacion.id, pendiente.version) : null;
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
          {pendiente ? (
            // El formulario, siempre en el mismo sitio del árbol: al fallar no pierde su mensaje.
            <div data-actualizacion={pendiente.version} data-fallida={fallo ? "si" : undefined} className={fallo ? "pila hueco-4" : undefined}>
              <h3>{fallo ? `El firmware ${pendiente.version} falló en esta caja` : `Hay una versión nueva: ${pendiente.version}`}</h3>
              {fallo ? (
                <>
                  <p>
                    No ha arrancado bien{entreParentesis(fallo.motivo)} y la caja ha vuelto sola al {estacion.version_firmware}, con el que
                    funciona con normalidad. Se ofrecerá la siguiente versión.{consejoDe(fallo.motivo)}
                  </p>
                  <p>
                    <BotonEnlace href={enlaceRegistroErrores(estacion.id, fallo.ts)} variante="secundario" data-registro-errores>
                      Preparar el registro de errores
                    </BotonEnlace>
                  </p>
                  <p className="meta">Si lo intentas otra vez, la caja no regula mientras se actualiza: no la desenchufes hasta un minuto después.</p>
                </>
              ) : (
                <AvisoMientrasActualiza />
              )}
              <FormularioActualizar
                estacionId={estacion.id}
                version={pendiente.version}
                tieneClave={estacion.tiene_clave_ota}
                otraVez={fallo !== null}
              />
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
            <AvisoMientrasActualiza />
            <FormularioFirmware estacionId={estacion.id} maximoBytes={TAMANO_MAXIMO_FIRMWARE} />
          </Plegable>
        </>
      )}
    </Seccion>
  );
}

export const PINTORES_MANTENIMIENTO: Pintores<"mantenimiento" | "tareas" | "riego" | "co2" | "suelo" | "agua" | "firmware"> = {
  mantenimiento: (ctx) => (
    <SeccionMantenimiento
      estacionId={ctx.estacion.id}
      estado={ctx.mantenimiento}
      deposito_h={duracionDeposito(ctx.estacion.id)}
      aguaPocasSales={declaraAguaPocasSales(ctx.estacion.id)}
      zona={ctx.zona}
      pospuestos={ctx.mantenimientoPospuesto}
    />
  ),
  tareas: (ctx) => <SeccionTareas ctx={ctx} />,
  riego: (ctx) => <SeccionRiego estacionId={ctx.estacion.id} estado={ctx.vivo.estado} guardada={ctx.estacion.tiene_clave_ota} />,
  co2: (ctx) => <SeccionCo2 estacionId={ctx.estacion.id} estado={ctx.vivo.estado} guardada={ctx.estacion.tiene_clave_ota} />,
  suelo: (ctx) => <SeccionSuelo estacionId={ctx.estacion.id} estado={ctx.vivo.estado} guardada={ctx.estacion.tiene_clave_ota} />,
  agua: (ctx) => (
    <SeccionAgua
      estacionId={ctx.estacion.id}
      estado={ctx.vivo.estado}
      franja={franjaDeCaja(ctx.estacion.id, ahoraSegundos())}
      guardada={ctx.estacion.tiene_clave_ota}
    />
  ),
  firmware: (ctx) => <SeccionFirmware ctx={ctx} />,
};
