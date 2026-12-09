"use client";

import { useActionState } from "react";
import { TEXTOS_MODO } from "@/lib/api-estacion/manual";
import { IDS_ACTUADOR, MODOS_MANUAL, nombreSalida, type EstadoEstacion, type ModosManual } from "@/lib/api-estacion/tipos";
import { estadoSalida, motivoBreve, type ContextoExplicacion } from "@/lib/explicacion";
import { cambiarModoManual, type EstadoAccionManual } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { Plegable } from "./plegable";
import { EstadoActuador, IconoSalida } from "./estado-actuador";

/**
 * Una fila por cada una de las cuatro salidas de siempre (`PUT /api/manual`), con su selector
 * de tres estados (Auto, Encendido, Apagado; el pulsado lleva `aria-pressed`) y lo que hace de
 * verdad la salida (`actuadores.<id>`: encendida o apagada y por qué). Una salida que la caja no
 * lleva no ofrece «Encendido». La contraseña de actualización, como en «Probar las salidas»: si
 * la web la tiene guardada la pone ella; si no, se escribe una vez.
 */
export function FormularioManual({
  estacionId,
  estado,
  modos,
  tieneClave = false,
}: {
  estacionId: number;
  estado: Pick<EstadoEstacion, "actuadores" | "pausa" | "prueba" | "rellenado">;
  /** Lo pedido para cada salida (el grupo `manual` del último estado). */
  modos: ModosManual;
  /** La web tiene guardada la contraseña de actualización de la estación: no se pide. */
  tieneClave?: boolean;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionManual | null, FormData>(cambiarModoManual, null);
  // Solo cuenta si cada salida está encendida y por qué: sin lecturas, su frase no cita valores.
  const contexto: ContextoExplicacion = {
    control: { temperatura_c: null, humedad_pct: null, co2_ppm: null },
    pausa: estado.pausa,
    prueba: estado.prueba,
    ...(estado.rellenado ? { rellenado: estado.rellenado } : {}),
  };

  return (
    <form action={accion} className="formulario-manual pila">
      <input type="hidden" name="estacion_id" value={estacionId} />
      {tieneClave ? (
        <Plegable data-clave="guardada" forma="discreto" resumen="La web usa la contraseña de la estación que tiene guardada">
          <Campo
            etiqueta="Contraseña de actualización de la estación"
            ayuda="Solo si la guardada ya no vale (la estación responde que no es correcta): escribe la nueva y la web la usará en este cambio."
          >
            <input id="manual-clave" name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" disabled={enviando} />
          </Campo>
        </Plegable>
      ) : (
        <div className="aparece" data-clave="pedida">
          <Campo etiqueta="Contraseña de actualización de la estación" ayuda="La del portal de configuración de la caja.">
            <input
              id="manual-clave"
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
            firmware y la prueba de salidas)
          </label>
        </div>
      )}
      <ul className="control-manual lista-limpia" aria-label="Modo de cada salida">
        {IDS_ACTUADOR.map((id) => {
          const a = estado.actuadores[id];
          const modo = modos[id];
          const nombre = nombreSalida(id);
          const instalada = a?.instalado ?? false;
          // Lo pedido a mano y lo que hace no coinciden: algo de lo que manda sobre el modo manual la tiene apagada.
          const frenada = modo === "encendido" && a !== undefined && !a.encendido;
          return (
            <li key={id} className="fila-manual" data-manual={id} data-modo={modo} id={`manual-${id}`}>
              <span className="fila-manual-salida">
                {a && instalada ? (
                  <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" />
                ) : (
                  <span className="estado-actuador-punto">
                    <IconoSalida id={id} />
                    <span data-nombre-salida>{nombre}</span>
                  </span>
                )}
              </span>
              <span className="fila-manual-real meta" data-real={a?.encendido ? "encendido" : "apagado"}>
                {!a || !instalada ? "No instalado en esta caja" : `Ahora: ${estadoSalida(a)} · ${motivoBreve(id, a)}`}
                {frenada && instalada ? <strong className="fila-manual-frenada"> · pedido encendido, pero no puede</strong> : null}
              </span>
              <span className="conmutador-manual" role="group" aria-label={`Modo de ${nombre}`}>
                {MODOS_MANUAL.filter((m) => m !== "encendido" || instalada).map((m) => (
                  <Boton
                    key={m}
                    type="submit"
                    name="modo"
                    value={`${id}:${m}`}
                    variante="secundario"
                    tamano="pequeno"
                    aria-pressed={modo === m}
                    disabled={enviando}
                    data-opcion-manual={m}
                  >
                    {TEXTOS_MODO[m]}
                  </Boton>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <MensajeResultado resultado={resultado} enviando={enviando} esperando={<p>Enviando el cambio…</p>} />
    </form>
  );
}
