// Sección «Control manual» del panel de una estación: encender y apagar a mano las cuatro
// salidas de siempre (`PUT /api/manual`). Solo con la capacidad `manual` (firmware 0.22.0); con
// un firmware anterior conocido, una línea que dice que hace falta actualizarlo. Aquí también
// `InsigniaManual`, la etiqueta que recuerda en cabeceras y tarjetas que algo está a mano.

import { MANUAL_DE_ARRANQUE, resumenManual, salidasEnManual } from "@/lib/api-estacion/manual";
import { CAPACIDADES, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon, type Vista } from "@/lib/vista";
import { Aviso } from "./aviso";
import { AyudaTermino } from "./ayuda-termino";
import { Chip } from "./chip";
import { Ayuda, Explicacion, NoDisponible, Seccion } from "./compartidos";
import { FormularioManual } from "./formulario-manual";

/**
 * Etiqueta «Manual» para cabeceras y tarjetas: alguna salida está encendida o apagada a mano y
 * no vuelve sola a automático. Lleva en el `title` y para el lector cuáles. Sin ninguna, nada.
 */
export function InsigniaManual({ estado }: { estado: Pick<EstadoEstacion, "manual"> | null | undefined }) {
  const salidas = salidasEnManual(estado);
  if (salidas.length === 0) return null;
  const encendida = salidas.some((s) => s.modo === "encendido");
  const resumen = resumenManual(salidas);
  return (
    <Chip tono={encendida ? "aviso" : "info"} data-insignia-manual={encendida ? "encendido" : "apagado"}>
      <span title={resumen}>
        Manual
        <span className="solo-lector">{`: ${resumen}`}</span>
      </span>
    </Chip>
  );
}

export function SeccionManual({
  estacion,
  estado,
  conexion,
  vista = "profundo",
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api"> & Partial<Pick<Estacion, "tiene_clave_ota">>;
  /** El último estado leído; `null` si aún no hay ninguno. */
  estado: EstadoEstacion | null;
  conexion: Conexion;
  vista?: Vista;
}) {
  // `capacidades` null = aún sin leer (alta anterior): no se sabe, no se enseña nada.
  if (estacion.capacidades === null) return null;
  const incompatible = avisoIncompatible(estacion);
  const firmware = enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware");
  return (
    <Seccion
      id="manual"
      className="seccion-manual"
      titulo={
        <>
          Control manual
          <AyudaTermino clave="modo-manual" />
        </>
      }
      ayuda={
        <Ayuda larga vista={vista}>
          Enciende o apaga a mano los atomizadores (el humidificador), el ventilador y el calentador, por ejemplo para
          comprobar que funcionan o para forzar la humedad un rato. «Auto» devuelve la salida a la caja, que decide con
          sus consignas.
        </Ayuda>
      }
    >
      {!tieneCapacidad(estacion, CAPACIDADES.manual) ? (
        <NoDisponible data-sin-manual>
          El firmware de esta estación no tiene modo manual (capacidad <code>manual</code>, desde la versión 0.22.0).
          Actualízalo en <a href={firmware}>«Firmware»</a> para encender y apagar las salidas desde aquí.
        </NoDisponible>
      ) : incompatible ? (
        <NoDisponible>No se puede usar el modo manual de esta estación desde la web: {incompatible}.</NoDisponible>
      ) : conexion === "desconectada" || !estado ? (
        <NoDisponible>
          La estación no responde: no se pueden cambiar sus salidas desde aquí. Si vuelve tras un reinicio, todas
          estarán en automático.
        </NoDisponible>
      ) : (
        <>
          <Aviso tono="aviso" role="note" data-aviso-manual>
            <p>
              <strong>Encendida a mano, una salida no se apaga sola por tiempo</strong>: sigue hasta que la pases a
              «Auto». Solo la paran el SHT45 caído (atomizadores y calentador), el depósito sin agua (atomizadores) o
              una pausa de mantenimiento.
            </p>
            <Explicacion resumen="Qué más hay que saber">
              <p>
                Lo manual vive en la memoria de la placa: un reinicio, un corte de luz o una actualización del firmware
                lo devuelven todo a automático. Manda también con la caja fuera de servicio. Cada cambio pide la
                contraseña de actualización de la estación; la web pone la que tiene guardada. Una salida a mano no se
                puede probar en «Probar las salidas» hasta volverla a «Auto».
              </p>
            </Explicacion>
          </Aviso>
          {estado.fuera_de_servicio ? (
            <p className="ayuda-seccion" data-ayuda-seccion data-manual-fuera>
              La caja está fuera de servicio: lo que pongas a mano manda igual; lo que esté en «Auto» sigue apagado.
            </p>
          ) : null}
          {estado.pausa?.activa ? (
            <p className="ayuda-seccion" data-ayuda-seccion data-manual-pausa>
              La caja está en pausa de mantenimiento: todo apagado, también lo manual. Al terminar vuelve lo que hayas
              pedido.
            </p>
          ) : null}
          <FormularioManual
            estacionId={estacion.id}
            tieneClave={estacion.tiene_clave_ota === true}
            estado={estado}
            modos={estado.manual ?? MANUAL_DE_ARRANQUE}
          />
        </>
      )}
    </Seccion>
  );
}
