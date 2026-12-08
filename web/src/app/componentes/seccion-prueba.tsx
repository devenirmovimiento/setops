// Sección «Probar las salidas» del panel de una estación: solo existe si el firmware
// anuncia la capacidad `prueba`. Con un firmware anterior no se enseña nada.

import { CAPACIDADES, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import { FormularioPrueba } from "./formulario-prueba";
import { Ayuda, Explicacion, NoDisponible, Seccion } from "./compartidos";
import { Plegable } from "./plegable";
import { Aviso } from "./aviso";

export function SeccionPrueba({
  estacion,
  estado,
  conexion,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api"> & Partial<Pick<Estacion, "tiene_clave_ota">>;
  /** El último estado leído; `null` si aún no hay ninguno. */
  estado: EstadoEstacion | null;
  conexion: Conexion;
}) {
  if (!tieneCapacidad(estacion, CAPACIDADES.prueba)) return null;
  const incompatible = avisoIncompatible(estacion);
  return (
    <Seccion
      id="prueba"
      className="seccion-prueba"
      titulo="Probar las salidas"
      ayuda={
        <Ayuda>
          Para comprobar el cableado recién hecho: enciende una salida unos segundos, o la hace parpadear tres veces, y
        la apaga sola. Compara lo que dice la tabla con el LED del relé y con la carga.
        </Ayuda>
      }
    >
      <Aviso tono="aviso" role="note">
        <p>
          <strong>Enciende la salida de verdad y sin mirar los sensores.</strong> Prueba el calentador y los atomizadores
          con el depósito lleno y la caja a la vista.
        </p>
        <Explicacion resumen="Por qué y sus límites">
          <p>
            El calentador calienta y los atomizadores vibran aunque no haya agua. Por eso dura como mucho 5 s (10 s el
            ventilador), solo se prueba una salida cada vez y hay que esperar 1 min para repetir la misma. La estación
            exige su contraseña de actualización; la web pone la que tiene guardada.
          </p>
        </Explicacion>
      </Aviso>
      {incompatible ? (
        <NoDisponible>No se pueden probar las salidas de esta estación desde la web: {incompatible}.</NoDisponible>
      ) : conexion === "desconectada" || !estado ? (
        <NoDisponible>La estación no responde: no se pueden probar sus salidas desde aquí.</NoDisponible>
      ) : (
        <>
          {estado.fuera_de_servicio ? (
            tieneCapacidad(estacion, CAPACIDADES.prueba_fuera_de_servicio) ? (
              <p className="ayuda-seccion" data-ayuda-seccion data-prueba-fuera="si">
                La caja está fuera de servicio: es buen momento para probar el cableado. La prueba enciende solo esa
                salida esos segundos; la caja sigue fuera de servicio y no regula nada.
              </p>
            ) : (
              <NoDisponible data-prueba-fuera="no">
                La caja está fuera de servicio y su firmware no deja probar las salidas así (hace falta el 0.17.0 o
                posterior). Ponla en servicio para probarlas, o actualiza el firmware.
              </NoDisponible>
            )
          ) : null}
          <FormularioPrueba
            estacionId={estacion.id}
            tieneClave={estacion.tiene_clave_ota === true}
            estado={estado}
            fueraPermitida={tieneCapacidad(estacion, CAPACIDADES.prueba_fuera_de_servicio)}
          />
        </>
      )}
      <Plegable className="ayuda-prueba" resumen="Qué significa cada resultado">
        <ul>
          <li>
            <strong>El LED del relé cambia y la carga también:</strong> esa salida está bien cableada.
          </li>
          <li>
            <strong>El LED del relé no cambia:</strong> el relé no recibe la señal o necesita otra alimentación. Mira
            el cable del pin a la entrada IN, la masa común y si el módulo va a 5 V o a 3,3 V.
          </li>
          <li>
            <strong>El LED cambia pero la carga no:</strong> revisa COM y NO (la carga va entre el borne NO y su
            alimentación, no en NC) y la alimentación de la propia carga.
          </li>
          <li>
            <strong>Va al revés (encendida en reposo y se apaga en la prueba):</strong> la polaridad no coincide con
            el módulo. La columna «Se activa a nivel» dice con cuál se compiló el firmware.
          </li>
        </ul>
        <p className="ayuda">
          «Nivel ahora» es el que el firmware pone en el pin, no una medida: con un polímetro entre el pin y masa
          tienes que leer lo mismo.
        </p>
      </Plegable>
    </Seccion>
  );
}
