// Bloque «Contraseña de la caja» de «Configuración»: si la caja tiene contraseña de
// actualización y si protege también los cambios, cambiarla y quitarla (`PUT /api/clave`,
// capacidad `cambiar_clave`). Sin la capacidad o sin contraseña puesta, dice qué hacer. La
// contraseña no se pinta nunca: de la guardada en la web solo se sabe si la hay.

import Link from "@/app/componentes/enlace";
import type { EstadoClaveCaja } from "@/lib/clave-caja";
import type { Estacion } from "@/lib/estaciones";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { quitarClaveCaja } from "../estaciones/[id]/acciones";
import { Aviso } from "./aviso";
import { BotonConfirmar } from "./boton-confirmar";
import { Campo } from "./campo";
import { Ayuda, NoDisponible, Seccion } from "./compartidos";
import { FormularioClave } from "./formulario-clave";

/** Cómo se pone, se cambia o se quita la contraseña en el portal de configuración de la placa. */
function EnElPortal({ nombre }: { nombre: string }) {
  return (
    <>
      mantén pulsado el botón <strong>BOOT</strong> de la placa 3 s, conéctate desde el móvil a la red WiFi{" "}
      <code>{`setops-${nombre}`}</code> que abre y, en la página que aparece (<code>http://192.168.4.1/</code>), usa
      «Contraseña de actualización».
    </>
  );
}

/** Lo que dice el error de «Quitar la contraseña» que trae la dirección (`?clave=<código>`). */
export function textoErrorQuitar(codigo: string): string {
  switch (codigo) {
    case "no_autorizado":
      return "La caja no ha aceptado la contraseña actual: escríbela y vuelve a confirmarlo. No se ha quitado nada.";
    case "demasiados_intentos":
      return "Demasiados intentos seguidos con una contraseña que no era: la caja no admite otro durante un minuto. No se ha quitado nada.";
    case "formulario":
      return "Falta la contraseña actual de la caja, o no puede ser esa. No se ha quitado nada.";
    default:
      return "No se ha podido quitar la contraseña: la caja sigue con la que tenía.";
  }
}

export function SeccionClave({
  estacion,
  clave,
  errorQuitar,
}: {
  estacion: Pick<Estacion, "id" | "nombre" | "nombre_red" | "ota_auto">;
  clave: EstadoClaveCaja;
  /** El código del último intento fallido de quitarla (`?clave=`), si lo hay. */
  errorQuitar?: string | null;
}) {
  const { situacion, conClave, protegeCambios, guardada } = clave;
  const firmware = enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware");
  // Con la guardada rechazada (o sin ninguna), hay que escribirla para quitarla.
  const pedirActual = !guardada || errorQuitar === "no_autorizado" || errorQuitar === "formulario";
  return (
    <Seccion
      id="clave"
      titulo="Contraseña de la caja"
      ayuda={
        <Ayuda>
          Es la contraseña de actualización de la placa. La piden la actualización por WiFi, la prueba de salidas, el
          modo manual y los cambios de polaridad y de composición. La web no la enseña en ninguna página.
        </Ayuda>
      }
    >
      <p data-clave-caja={conClave === null ? "no-se-sabe" : conClave ? "si" : "no"} data-protege-cambios={protegeCambios ? "si" : "no"}>
        {conClave === null ? (
          <>No se sabe ahora mismo si esta caja tiene contraseña.</>
        ) : conClave ? (
          <>
            Esta caja <strong>tiene contraseña</strong>.{" "}
            {protegeCambios
              ? "Protege también los cambios de consignas y de ajustes: la caja los pide con ella, como token."
              : "No protege los cambios de consignas ni de ajustes: eso se activa con una casilla del portal de la placa."}{" "}
            {guardada ? "La web la tiene guardada." : "La web no la tiene guardada."}
          </>
        ) : (
          <>
            Esta caja <strong>no tiene contraseña</strong>: no se puede actualizar por WiFi, ni probar sus salidas, ni
            usar el modo manual, y cualquiera en la red puede cambiar sus consignas.
          </>
        )}
      </p>

      {situacion === "sin_leer" ? (
        <NoDisponible>Aún no se ha leído qué firmware lleva esta estación: vuelve cuando responda.</NoDisponible>
      ) : situacion === "sin_capacidad" ? (
        <NoDisponible data-sin-capacidad="cambiar_clave">
          El firmware de esta estación no admite cambiar la contraseña desde la web (capacidad{" "}
          <code>cambiar_clave</code>, desde la versión 0.30.0). <Link href={firmware}>Actualiza el firmware</Link> para
          hacerlo aquí. Mientras tanto se cambia o se quita en el portal de la placa:{" "}
          <EnElPortal nombre={estacion.nombre_red} />
        </NoDisponible>
      ) : situacion === "incompatible" ? (
        <NoDisponible>No se puede cambiar la contraseña de esta estación desde la web: no se le envían cambios.</NoDisponible>
      ) : situacion === "desconectada" ? (
        <NoDisponible>
          La estación no responde: no se le puede cambiar la contraseña desde aquí hasta que vuelva. También se puede
          en el portal de la placa: <EnElPortal nombre={estacion.nombre_red} />
        </NoDisponible>
      ) : situacion === "sin_clave" ? (
        <NoDisponible data-sin-clave>
          Desde la web no se puede poner: para ponerla, <EnElPortal nombre={estacion.nombre_red} /> Después guárdala en{" "}
          <Link href={firmware}>Firmware</Link> («Actualizaciones automáticas») para que la web actualice la caja con un
          clic.
        </NoDisponible>
      ) : (
        <>
          <h3 className="titulo-clave">Cambiar la contraseña</h3>
          <FormularioClave estacionId={estacion.id} guardada={guardada} />

          <h3 className="titulo-clave">Quitar la contraseña</h3>
          {errorQuitar ? (
            <Aviso tono="peligro" data-error-quitar={errorQuitar}>
              <p>{textoErrorQuitar(errorQuitar)}</p>
            </Aviso>
          ) : null}
          <BotonConfirmar
            accion={quitarClaveCaja}
            campos={{ estacion_id: estacion.id }}
            etiqueta="Quitar la contraseña"
            objeto={`de «${estacion.nombre}»`}
            confirmar="Sí, quitarla"
            aviso={
              <>
                Sin contraseña dejan de funcionar la <strong>actualización por WiFi</strong>
                {estacion.ota_auto ? " (y «Actualizar sola», que la web apaga)" : " (y «Actualizar sola»)"}, la{" "}
                <strong>prueba de salidas</strong> y el <strong>modo manual</strong> (lo que esté encendido o apagado a
                mano vuelve a automático), y nadie protege los cambios de consignas ni de ajustes. La web borra la que
                tiene guardada. Volver a ponerla no se puede desde aquí: hay que ir al portal de la placa (botón BOOT 3
                s).
              </>
            }
          >
            {pedirActual ? (
              <Campo etiqueta="Contraseña actual de la caja" ayuda={guardada ? "Si la dejas vacía se usa la que guarda la web." : undefined}>
                <input name="actual" type="password" required={!guardada} minLength={8} maxLength={64} autoComplete="off" />
              </Campo>
            ) : null}
          </BotonConfirmar>
        </>
      )}
    </Seccion>
  );
}
