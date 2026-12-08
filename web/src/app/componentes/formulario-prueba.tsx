"use client";

import { useActionState } from "react";
import { PRUEBAS_DEL_PANEL, type PruebaDelPanel } from "@/lib/api-estacion/prueba";
import { salidasInstaladas } from "@/lib/api-estacion/salidas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { probarSalida, type EstadoAccionPrueba } from "../estaciones/[id]/acciones";
import { duracion } from "@/lib/duracion";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { Plegable } from "./plegable";
import { EstadoActuador } from "./estado-actuador";
import type { ContextoExplicacion } from "@/lib/explicacion";

const TEXTO_NIVEL = { alto: "alto (3,3 V)", bajo: "bajo (0 V)" } as const;

/**
 * Por qué no se puede probar ahora esa salida, o `null` si se puede. Solo lo que dura
 * minutos: una prueba en marcha son segundos y el estado que ve el panel puede tener
 * hasta 10, así que no desactiva nada (si sigue en marcha, la estación lo dice).
 */
function impedimento(
  estado: Pick<EstadoEstacion, "actuadores" | "pausa" | "fuera_de_servicio" | "rellenado">,
  id: string,
  fueraPermitida: boolean,
): string | null {
  const a = estado.actuadores[id];
  // La bomba bloqueada no se prueba: primero se revisa el depósito y se rearma.
  if (a.funcion === "rellenado" && estado.rellenado?.estado === "bloqueada") return "bomba bloqueada: rearmala en Configuración";
  // Un firmware anterior al 0.17.0 no deja probar con la caja fuera de servicio.
  if (estado.fuera_de_servicio && !fueraPermitida) return "caja fuera de servicio";
  if (estado.pausa?.activa) return "caja en pausa";
  if (a.bloqueo_restante_s > 0) return `en pausa de seguridad ${duracion(a.bloqueo_restante_s)}`;
  return null;
}

/**
 * Tabla de las salidas con sus dos pruebas (`POST /api/prueba`): encender 5 s y parpadear
 * 3 veces. `estado` es el último leído de la estación. La estación pide su contraseña de
 * actualización en cada prueba: si la web la tiene guardada la pone ella y aquí no se pide;
 * si no, se escribe una vez y, salvo que se desmarque, la web la recuerda.
 */
export function FormularioPrueba({
  estacionId,
  estado,
  fueraPermitida = false,
  tieneClave = false,
}: {
  estacionId: number;
  /** La web tiene guardada la contraseña de actualización de la estación: no se pide. */
  tieneClave?: boolean;
  estado: Pick<EstadoEstacion, "actuadores" | "pausa" | "prueba" | "fuera_de_servicio" | "rellenado">;
  /** El firmware admite la prueba con la caja fuera de servicio (capacidad `prueba_fuera_de_servicio`). */
  fueraPermitida?: boolean;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionPrueba | null, FormData>(probarSalida, null);
  // Las de siempre y, con la capacidad `salidas_extra`, las añadidas: las que tenga la estación.
  const instalados = salidasInstaladas(estado).filter((s) => estado.actuadores[s.id]);
  // Aquí solo cuenta si cada salida está encendida, en prueba o parada: sin lecturas, la frase
  // de su `title` no cita valores.
  const contexto: ContextoExplicacion = {
    control: { temperatura_c: null, humedad_pct: null, co2_ppm: null },
    pausa: estado.pausa,
    prueba: estado.prueba,
    ...(estado.rellenado ? { rellenado: estado.rellenado } : {}),
  };

  return (
    <form action={accion} className="formulario-prueba pila" data-prueba={estado.prueba?.activa ? "activa" : "no"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {tieneClave ? (
        <Plegable data-clave="guardada" forma="discreto" resumen="La web usa la contraseña de la estación que tiene guardada">
          <Campo
            etiqueta="Contraseña de actualización de la estación"
            ayuda={
              <>
                Solo si la guardada ya no vale (la estación responde que no es correcta): escribe la nueva y la web la
                usará en esta prueba.
              </>
            }
          >
            <input
              id="prueba-clave"
              name="clave"
              type="password"
              minLength={8}
              maxLength={64}
              autoComplete="off"
              disabled={enviando}
            />
          </Campo>
        </Plegable>
      ) : (
        <div className="aparece" data-clave="pedida">
          <Campo
            etiqueta="Contraseña de actualización de la estación"
            ayuda="La del portal de configuración de la caja."
          >
            <input
              id="prueba-clave"
              name="clave"
              type="password"
              required
              minLength={8}
              maxLength={64}
              autoComplete="off"
              disabled={enviando}
            />
          </Campo>
          <label className="casilla">
            <input type="checkbox" name="recordar" value="si" defaultChecked /> Recordarla en la web (también para el
            firmware)
          </label>
        </div>
      )}
      {/* `tabla-fichas` y `data-titulo`: en el móvil cada salida es una ficha con sus botones a la vista. */}
      <div className="tabla-desplazable tabla-prueba tabla-fichas">
        <table>
          <caption>
            Cada salida y su pin ahora; al probarla, pasa a «Se activa a nivel»
          </caption>
          <thead>
            <tr>
              <th scope="col">Salida</th>
              <th scope="col">Pin</th>
              <th scope="col">Se activa a nivel</th>
              <th scope="col">Nivel ahora</th>
              <th scope="col">Estado</th>
              <th scope="col">Probar</th>
            </tr>
          </thead>
          <tbody>
            {instalados.map(({ id, nombre }) => {
              const a = estado.actuadores[id];
              const pega = impedimento(estado, id, fueraPermitida);
              return (
                <tr key={id} data-salida={id} data-encendido={a.encendido ? "si" : "no"} id={`prueba-${id}`}>
                  <th scope="row">{nombre}</th>
                  <td data-titulo="Pin">{a.salida ? `GPIO ${a.salida.pin}` : "—"}</td>
                  <td data-titulo="Se activa a nivel">{a.salida ? (a.salida.activo_bajo ? "bajo" : "alto") : "—"}</td>
                  <td data-titulo="Nivel ahora" data-nivel={a.salida?.nivel}>{a.salida ? TEXTO_NIVEL[a.salida.nivel] : "—"}</td>
                  <td data-titulo="Estado">
                    <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" rotulo="estado" />
                    <small className="ayuda">{a.encendido ? "LED del relé o MOSFET encendido" : "LED del relé o MOSFET apagado"}</small>
                  </td>
                  <td className="celda-probar">
                    <div className="fila">
                      {(Object.keys(PRUEBAS_DEL_PANEL) as PruebaDelPanel[]).map((modo) => (
                        <Boton
                          key={modo}
                          type="submit"
                          name="prueba"
                          value={`${id}:${modo}`}
                          variante={modo === "parpadear" ? "secundario" : "primario"}
                          disabled={enviando || pega !== null}
                          aria-label={`${PRUEBAS_DEL_PANEL[modo].texto}: ${nombre}`}
                        >
                          {PRUEBAS_DEL_PANEL[modo].texto}
                        </Boton>
                      ))}
                    </div>
                    {pega ? <small className="ayuda">No ahora: {pega}.</small> : null}
                    {!pega && estado.prueba?.activa && estado.prueba.actuador === id ? (
                      <small className="ayuda">En prueba ahora mismo.</small>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} esperando={<p>Enviando la prueba…</p>} />
    </form>
  );
}
