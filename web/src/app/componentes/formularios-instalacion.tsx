"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "./enlace";
import { POTENCIAS_VENTILADOR, VENTILADOR_POTENCIA_MAXIMA_PCT, mismasSalidas } from "@/lib/api-estacion/ajustes";
import { NOMBRES_CONMUTADOR, admitePwm } from "@/lib/api-estacion/composicion";
import {
  IDS_ACTUADOR,
  NOMBRES_ACTUADOR,
  type Ajustes,
  type ComposicionEstacion,
  type IdActuador,
} from "@/lib/api-estacion/tipos";
import { piezaConmutador } from "@/lib/componentes/catalogo";
import {
  elegirOpcion,
  mismosValores,
  opcionesDe,
  salidasSinDeclarar,
  valoresComposicionDesde,
  type ValoresComposicion,
} from "@/lib/composicion-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import {
  REFERENCIA_CO2_POR_DEFECTO_PPM,
  TEXTO_RANGO_ALTITUD,
  TEXTO_RANGO_REFERENCIA,
  mensajeDeDetalleAjustes,
  mensajeDeDetalleCalibracion,
  validarCalibracion,
  validarFormularioAjustes,
  valoresAjustesDesde,
  type ValoresAjustes,
} from "@/lib/ajustes-formulario";
import { MensajeResultado } from "./compartidos";
import { useBaseEditable } from "./usar-base-editable";
import {
  calibrarCo2,
  cambiarAjustes,
  cambiarComposicion,
  cambiarPolaridad,
  type EstadoAccionAjustes,
  type EstadoAccionCalibracion,
  type EstadoAccionComposicion,
  type EstadoAccionPolaridad,
} from "../estaciones/[id]/acciones";
import { AyudaTermino } from "./ayuda-termino";

function iguales(a: ValoresAjustes, b: ValoresAjustes): boolean {
  return (
    a.calentador_instalado === b.calentador_instalado &&
    a.co2_autocalibracion === b.co2_autocalibracion &&
    a.deposito_sensor === b.deposito_sensor &&
    a.sonda_sustrato === b.sonda_sustrato &&
    a.ventilador_potencia_pct === b.ventilador_potencia_pct &&
    a.altitud_m.trim() === b.altitud_m.trim()
  );
}

/**
 * Casilla del calentador, altitud, autocalibración del CO₂ y, si el firmware los trae, sensor
 * de nivel del depósito, sonda del sustrato y potencia del ventilador (`PUT /api/ajustes`).
 */
export function FormularioAjustes({
  estacionId,
  ajustes,
  sensorConfigurable,
  ventilador,
}: {
  estacionId: number;
  ajustes: Ajustes;
  /** El firmware envía altitud y autocalibración al SCD40 (capacidad `calibracion_co2`). */
  sensorConfigurable: boolean;
  /**
   * Lo que conmuta el ventilador, si la estación lo dice (capacidad `composicion`). Si no
   * admite PWM, la potencia no se puede cambiar aquí: no tendría efecto.
   */
  ventilador?: ComposicionEstacion["salidas"]["ventilador"];
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionAjustes | null, FormData>(cambiarAjustes, null);
  // Igual que el formulario de consignas: lo confirmado por la estación pasa a ser la
  // base, y si los ajustes cambian por otro lado sin nada a medio editar, se pone al día.
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable(
    ajustes,
    resultado ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.ajustes } : null,
    { valoresDe: valoresAjustesDesde, iguales },
  );

  // Al terminar una acción React restablece el formulario, y un <select> controlado se queda
  // enseñando la opción con la que se cargó la página aunque su valor sea otro: tras cada
  // respuesta de la estación se vuelve a poner el que toca.
  const selectorPotencia = useRef<HTMLSelectElement>(null);
  const potencia = valores.ventilador_potencia_pct;
  const marca = resultado?.marca;
  useEffect(() => {
    if (selectorPotencia.current && potencia !== undefined) selectorPotencia.current.value = potencia;
  }, [marca, potencia]);

  const validacion = validarFormularioAjustes(base, valores);
  const erroresAltitud = validacion.ok
    ? []
    : validacion.detalles.filter((d) => d.campo === "altitud_m").map(mensajeDeDetalleAjustes);
  const cambiado = (k: keyof ValoresAjustes) =>
    k === "altitud_m" ? valores.altitud_m.trim() !== valoresBase.altitud_m.trim() : valores[k] !== valoresBase[k];
  const sinPwm = ventilador !== undefined && !ventilador.admite_pwm;

  return (
    <form action={accion} className="formulario-consignas formulario-ajustes" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="original" value={JSON.stringify(base)} />
      <fieldset>
        <legend>Instalación</legend>
        <p className="ayuda">
          Describen la caja, no el cultivo: se cambian al montarla o moverla. Los perfiles no los tocan.
        </p>
        <div className={`casilla${cambiado("calentador_instalado") ? " cambiado" : ""}`}>
          <input
            id="ajuste-calentador"
            type="checkbox"
            name="calentador_instalado"
            checked={valores.calentador_instalado}
            onChange={(e) => setValores((v) => ({ ...v, calentador_instalado: e.target.checked }))}
            aria-describedby="ajuste-calentador-ayuda"
          />
          <div>
            <label htmlFor="ajuste-calentador">Esta caja lleva calentador</label>
            <small id="ajuste-calentador-ayuda" className="ayuda">
              Sin marcar, el calentador va siempre apagado. Si está encendido al quitarlo, se apaga en el siguiente
              ciclo.
            </small>
          </div>
        </div>
        <div className="campos">
          <div className={`campo${cambiado("altitud_m") ? " cambiado" : ""}${erroresAltitud.length ? " invalido" : ""}`}>
            <label htmlFor="ajuste-altitud">Altitud</label>
            <div className="con-unidad">
              <input
                id="ajuste-altitud"
                name="altitud_m"
                inputMode="numeric"
                autoComplete="off"
                value={valores.altitud_m}
                onChange={(e) => setValores((v) => ({ ...v, altitud_m: e.target.value }))}
                aria-invalid={erroresAltitud.length > 0 || undefined}
                aria-describedby="ajuste-altitud-ayuda"
              />
              <span className="unidad">m</span>
            </div>
            <small id="ajuste-altitud-ayuda" className={erroresAltitud.length ? "error" : "ayuda"}>
              {erroresAltitud.length
                ? erroresAltitud.join(" · ")
                : `${TEXTO_RANGO_ALTITUD}. Compensa la presión en la medida del CO₂.`}
            </small>
            <AyudaTermino clave="altitud" />
          </div>
        </div>
        <div className={`casilla${cambiado("co2_autocalibracion") ? " cambiado" : ""}`}>
          <input
            id="ajuste-autocalibracion"
            type="checkbox"
            name="co2_autocalibracion"
            checked={valores.co2_autocalibracion}
            onChange={(e) => setValores((v) => ({ ...v, co2_autocalibracion: e.target.checked }))}
            aria-describedby="ajuste-autocalibracion-ayuda"
          />
          <div>
            <label htmlFor="ajuste-autocalibracion">Autocalibración del sensor de CO₂</label>
            <AyudaTermino clave="autocalibracion-co2" />
            <small id="ajuste-autocalibracion-ayuda" className="ayuda">
              Supone que el sensor ve aire exterior (~420 ppm) al menos una vez por semana. En una caja de
              fructificación cerrada no pasa: déjala apagada y calibra a mano.
            </small>
          </div>
        </div>
        {valores.deposito_sensor === undefined ? null : (
          <div className={`casilla${cambiado("deposito_sensor") ? " cambiado" : ""}`}>
            <input
              id="ajuste-deposito"
              type="checkbox"
              name="deposito_sensor"
              checked={valores.deposito_sensor}
              onChange={(e) => setValores((v) => ({ ...v, deposito_sensor: e.target.checked }))}
              aria-describedby="ajuste-deposito-ayuda"
            />
            <div>
              <label htmlFor="ajuste-deposito">El depósito lleva sensor de nivel (flotador)</label>
              <small id="ajuste-deposito-ayuda" className="ayuda">
                Un interruptor de flotador entre el GPIO 32 y masa, que cierra cuando hay agua. Marcado, los
                atomizadores se apagan si pasa 5 s sin detectarla y vuelven cuando la detecta 30 s seguidos. Sin
                flotador conectado déjalo sin marcar: se leería siempre «sin agua».
              </small>
            </div>
          </div>
        )}
        {valores.sonda_sustrato === undefined ? null : (
          <div className={`casilla${cambiado("sonda_sustrato") ? " cambiado" : ""}`}>
            <input
              id="ajuste-sustrato"
              type="checkbox"
              name="sonda_sustrato"
              checked={valores.sonda_sustrato}
              onChange={(e) => setValores((v) => ({ ...v, sonda_sustrato: e.target.checked }))}
              aria-describedby="ajuste-sustrato-ayuda"
            />
            <div>
              <label htmlFor="ajuste-sustrato">Hay una sonda de temperatura en el sustrato (DS18B20)</label>
              <small id="ajuste-sustrato-ayuda" className="ayuda">
                Una sonda DS18B20 con el hilo de datos en el GPIO 4 y una resistencia de 4,7 kΩ a 3,3 V. Solo
                informa: el micelio genera calor al colonizar y el aire no lo muestra. No cambia lo que hacen el
                calentador ni el resto de salidas. Sin sonda conectada déjalo sin marcar: daría siempre fallo.
              </small>
            </div>
          </div>
        )}
        {valores.ventilador_potencia_pct === undefined ? null : (
          <>
            <div className="campos">
              <div className={`campo${cambiado("ventilador_potencia_pct") ? " cambiado" : ""}`}>
                <label htmlFor="ajuste-potencia-ventilador">Potencia del ventilador</label>
                <div className="con-unidad">
                  <select
                    ref={selectorPotencia}
                    id="ajuste-potencia-ventilador"
                    name="ventilador_potencia_pct"
                    value={valores.ventilador_potencia_pct}
                    onChange={(e) => setValores((v) => ({ ...v, ventilador_potencia_pct: e.target.value }))}
                    disabled={sinPwm}
                    aria-describedby={`ajuste-potencia-ventilador-rango ajuste-potencia-ventilador-ayuda${sinPwm ? " ajuste-potencia-ventilador-sin-pwm" : ""}`}
                  >
                    {POTENCIAS_VENTILADOR.map((p) => (
                      <option key={p} value={String(p)}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <span className="unidad">%</span>
                </div>
                <small id="ajuste-potencia-ventilador-rango" className="ayuda">
                  De 30 a 100 %, de 5 en 5.
                </small>
              </div>
            </div>
            <p id="ajuste-potencia-ventilador-ayuda" className="ayuda">
              A qué potencia gira el ventilador cuando el control lo enciende; no cambia cuándo se enciende ni
              cuánto tiempo. Con menos potencia hace menos ruido y renueva el aire más despacio. Al encender va
              medio segundo al 100 % para arrancar, pero{" "}
              <strong>por debajo de cierta potencia el ventilador puede no girar</strong>: compruébalo con la prueba
              de salidas después de cambiarla. Con el ventilador en un relé no se regula: gira siempre al 100 %.
            </p>
            {sinPwm ? (
              <p id="ajuste-potencia-ventilador-sin-pwm" className="aviso-composicion" data-potencia-sin-pwm>
                La potencia no se puede cambiar: el ventilador está declarado como{" "}
                <strong>
                  {NOMBRES_CONMUTADOR[ventilador.conmutador]}
                  {ventilador.activo_bajo ? " activo a nivel bajo" : ""}
                </strong>{" "}
                y solo un MOSFET activo a nivel alto se regula por PWM, así que gira siempre al 100 %. Si lo que lo
                conmuta es un MOSFET, decláralo en «Qué conmuta cada salida», más abajo.
              </p>
            ) : null}
          </>
        )}
        {sensorConfigurable ? null : (
          <p className="ayuda">
            Este firmware solo guarda la altitud y la autocalibración; no las envía al sensor. Actualízalo para que
            las use.
          </p>
        )}
      </fieldset>

      <div className="fila acciones-consignas">
        <button type="submit" disabled={enviando}>
          {enviando ? "Aplicando…" : "Aplicar a la estación"}
        </button>
        <button
          type="button"
          className="secundario"
          onClick={() => setValores(valoresBase)}
          disabled={!modificado}
        >
          Deshacer cambios
        </button>
        <span className="ayuda">
          {modificado ? "Hay cambios sin aplicar." : "El formulario muestra los ajustes en uso."}
        </span>
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}

const PINES_SALIDA: Record<IdActuador, number> = { atomizador_a: 25, atomizador_b: 26, ventilador: 27, calentador: 33 };

/**
 * Qué salidas se activan con el pin a nivel bajo (`salidas_activas_bajo` en
 * `PUT /api/ajustes`). Va aparte de los demás ajustes: pide confirmar y la contraseña de
 * actualización, que se escribe en cada envío (la web no la guarda), y reinicia la estación.
 */
export function FormularioPolaridad({ estacionId, salidas }: { estacionId: number; salidas: IdActuador[] }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionPolaridad | null, FormData>(
    cambiarPolaridad,
    null,
  );
  const [confirmado, setConfirmado] = useState(false);
  const { valores, setValores, valoresBase, modificado } = useBaseEditable<IdActuador[], IdActuador[]>(
    salidas,
    resultado
      ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.ajustes?.salidas_activas_bajo ?? null }
      : null,
    // Otra polaridad pide confirmar otra vez.
    { valoresDe: (v) => v, iguales: mismasSalidas, alConfirmar: () => setConfirmado(false) },
  );
  const marcar = (id: IdActuador, marcada: boolean) =>
    setValores((v) => IDS_ACTUADOR.filter((otra) => (otra === id ? marcada : v.includes(otra))));

  return (
    <form action={accion} className="formulario-consignas formulario-polaridad" data-polaridad>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Polaridad de las salidas</legend>
        <p className="ayuda">
          Cómo se activa lo que hay conectado a cada salida de la placa. Un MOSFET y la mayoría de los módulos de
          relé se activan con el pin a <strong>nivel alto</strong>: es lo normal y va sin marcar. Marca solo las
          salidas que lleven un módulo de relé que cierra con la entrada a masa (activo a nivel bajo) y no tenga
          puente H/L.
        </p>
        <p className="aviso-prueba" role="note">
          Con un relé activo a nivel bajo la carga va al borne <strong>NO</strong> (normalmente abierto), nunca al
          NC: así sigue apagada mientras la placa arranca, se reinicia o se queda sin alimentación. Si lo marcado
          aquí no coincide con lo montado, esa salida queda <strong>encendida cuando el control la quiere
          apagada</strong>, sin tiempo máximo que la corte: desconecta el calentador y los atomizadores antes de
          cambiarlo y comprueba cada salida con la prueba de salidas.
        </p>
        {IDS_ACTUADOR.map((id) => (
          <div key={id} className={`casilla${valores.includes(id) !== valoresBase.includes(id) ? " cambiado" : ""}`}>
            <input
              id={`polaridad-${id}`}
              type="checkbox"
              name={`bajo_${id}`}
              checked={valores.includes(id)}
              onChange={(e) => marcar(id, e.target.checked)}
            />
            <label htmlFor={`polaridad-${id}`}>
              {NOMBRES_ACTUADOR[id]} (GPIO {PINES_SALIDA[id]}) se activa a nivel bajo
            </label>
          </div>
        ))}
        {valores.includes("ventilador") ? (
          <p className="ayuda">
            Con el ventilador activo a nivel bajo (un relé) no hay regulación de potencia: gira siempre al 100 %.
          </p>
        ) : null}
        {modificado ? (
          <>
            <div className="casilla">
              <input
                id="polaridad-confirmar"
                type="checkbox"
                name="confirmar"
                checked={confirmado}
                onChange={(e) => setConfirmado(e.target.checked)}
              />
              <label htmlFor="polaridad-confirmar">
                He comprobado cómo se activa cada módulo y las cargas con relé van al borne NO
              </label>
            </div>
            <div className="campos">
              <div className="campo">
                <label htmlFor="polaridad-clave">Contraseña de actualización de la estación</label>
                <input
                  id="polaridad-clave"
                  name="clave"
                  type="password"
                  required
                  minLength={8}
                  maxLength={64}
                  autoComplete="off"
                  disabled={enviando}
                  aria-describedby="polaridad-clave-ayuda"
                />
                <small id="polaridad-clave-ayuda" className="ayuda">
                  La que se puso en el portal de configuración de la caja. La web no la guarda.
                </small>
              </div>
            </div>
          </>
        ) : null}
      </fieldset>

      <div className="fila acciones-consignas">
        <button type="submit" disabled={enviando || !modificado || !confirmado}>
          {enviando ? "Guardando…" : "Guardar y reiniciar la estación"}
        </button>
        <button type="button" className="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </button>
        <span className="ayuda">
          {modificado
            ? confirmado
              ? "Al guardar, la estación se reinicia y deja de responder unos segundos."
              : "Marca la casilla de confirmación para poder guardar."
            : "El formulario muestra la polaridad guardada en la estación."}
        </span>
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}

/**
 * Qué conmuta cada salida (`PUT /api/composicion`, capacidad `composicion`): por salida, una
 * pieza del catálogo, que fija el tipo de conmutador y propone la polaridad. Sustituye al
 * formulario de polaridad, que se queda para los firmwares sin la capacidad. Como él, pide
 * confirmar y la contraseña de actualización, y reinicia la estación.
 */
export function FormularioComposicion({
  estacionId,
  composicion,
  potenciaVentilador,
}: {
  estacionId: number;
  composicion: ComposicionEstacion;
  /** `ventilador_potencia_pct` de los ajustes, si el firmware lo tiene. */
  potenciaVentilador?: number;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionComposicion | null, FormData>(
    cambiarComposicion,
    null,
  );
  const [confirmado, setConfirmado] = useState(false);
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable<ComposicionEstacion, ValoresComposicion>(
    composicion,
    resultado ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.composicion ?? null } : null,
    // Otra composición pide confirmar otra vez.
    { valoresDe: valoresComposicionDesde, iguales: mismosValores, alConfirmar: () => setConfirmado(false) },
  );

  // Un <select> controlado vuelve a la opción con la que se cargó al terminar una acción:
  // tras cada respuesta se le pone la que toca, como al de la potencia del ventilador.
  const formulario = useRef<HTMLFormElement>(null);
  const marca = resultado?.marca;
  useEffect(() => {
    for (const id of IDS_ACTUADOR) {
      const selector = formulario.current?.elements.namedItem(`pieza_${id}`);
      if (selector instanceof HTMLSelectElement) selector.value = valores[id].opcion;
    }
  }, [marca, valores]);

  const sinDeclarar = salidasSinDeclarar(base);
  const ventiladorConPwm = base.salidas.ventilador.conmutador === "mosfet" && base.salidas.ventilador.admite_pwm;
  const potenciaReducida = potenciaVentilador !== undefined && potenciaVentilador < VENTILADOR_POTENCIA_MAXIMA_PCT;
  const prueba = enlaceCon(rutaSeccion(estacionId, "prueba"), {}, "prueba");

  return (
    <form ref={formulario} action={accion} className="formulario-consignas formulario-composicion" data-composicion>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Qué conmuta cada salida</legend>
        <p className="ayuda">
          Lo que hay montado entre cada salida de la placa y su carga. La placa no lo puede adivinar: decide si la
          salida se regula por PWM (solo un MOSFET activo a nivel alto) y con qué nivel del pin se enciende. Elegir
          una pieza propone su polaridad; cámbiala si tu módulo es distinto (por ejemplo, con un puente H/L).
        </p>
        {sinDeclarar.length > 0 ? (
          <p className="aviso-composicion" role="note" data-sin-declarar>
            {sinDeclarar.length === 1 ? "La salida " : "Las salidas "}
            <strong>{sinDeclarar.join(", ")}</strong> no {sinDeclarar.length === 1 ? "tiene" : "tienen"} declarado
            qué {sinDeclarar.length === 1 ? "la" : "las"} conmuta: {sinDeclarar.length === 1 ? "va" : "van"} todo o
            nada, sin PWM, y el esquema de la placa {sinDeclarar.length === 1 ? "la dibuja" : "las dibuja"} con un
            MOSFET. Decláralo aquí.
          </p>
        ) : null}
        {ventiladorConPwm && potenciaReducida ? (
          <p className="aviso-composicion grave" role="note" data-ventilador-pwm>
            El ventilador está declarado como <strong>MOSFET</strong> y recibe PWM de 25 kHz al {potenciaVentilador} %.
            Si en esta caja lo conmuta un <strong>relé</strong> (como el KY-019), decláralo ya: un relé no conmuta a
            25 kHz y se estropea. Mientras, pon la potencia del ventilador al 100 %.
          </p>
        ) : null}
        <p className="aviso-prueba" role="note">
          Con un relé, la carga va al borne <strong>NO</strong> (normalmente abierto), nunca al NC. Si lo declarado
          aquí no coincide con lo montado, una salida puede quedar <strong>encendida cuando el control la quiere
          apagada</strong>, sin tiempo máximo que la corte: desconecta el calentador y los atomizadores antes de
          cambiarlo y comprueba cada salida con la prueba de salidas.
        </p>
        <div className="salidas-composicion">
          {IDS_ACTUADOR.map((id) => {
            const v = valores[id];
            const guardado = valoresBase[id];
            const pieza = piezaConmutador(v.opcion);
            const salida = base.salidas[id];
            const cambiada = v.conmutador !== guardado.conmutador || v.activoBajo !== guardado.activoBajo;
            const pwm = admitePwm(v.conmutador, v.activoBajo);
            return (
              <div
                key={id}
                className={`salida-composicion${cambiada ? " cambiado" : ""}`}
                data-salida-composicion={id}
                data-conmutador={v.conmutador}
              >
                <div className="campo">
                  <label htmlFor={`composicion-${id}`}>
                    {NOMBRES_ACTUADOR[id]} (GPIO {salida.pin}){salida.instalada ? "" : ", sin instalar"}
                  </label>
                  <select
                    id={`composicion-${id}`}
                    name={`pieza_${id}`}
                    value={v.opcion}
                    onChange={(e) => setValores((todos) => ({ ...todos, [id]: elegirOpcion(todos[id], e.target.value) }))}
                    aria-describedby={`composicion-${id}-ayuda`}
                  >
                    {opcionesDe(guardado).map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.texto}
                      </option>
                    ))}
                  </select>
                  <input type="hidden" name={`conmutador_${id}`} value={v.conmutador} />
                  <small id={`composicion-${id}-ayuda`} className="ayuda">
                    {pieza
                      ? `${pieza.resumen}. ${pieza.bornes}. ${pieza.alimentacion}.`
                      : v.conmutador === "sin_declarar"
                        ? "Sin declarar: va todo o nada y no se regula por PWM."
                        : `${NOMBRES_CONMUTADOR[v.conmutador]}.`}
                    {id === "ventilador" ? (pwm ? " Se regula por PWM." : " No se regula por PWM: gira al 100 %.") : ""}
                  </small>
                  {pieza ? (
                    <ul className="notas-pieza ayuda">
                      {pieza.notas.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="casilla">
                  <input
                    id={`composicion-bajo-${id}`}
                    type="checkbox"
                    name={`bajo_${id}`}
                    checked={v.activoBajo}
                    onChange={(e) => setValores((todos) => ({ ...todos, [id]: { ...todos[id], activoBajo: e.target.checked } }))}
                  />
                  <label htmlFor={`composicion-bajo-${id}`}>Se activa a nivel bajo</label>
                </div>
              </div>
            );
          })}
        </div>
        {modificado ? (
          <>
            <div className="casilla">
              <input
                id="composicion-confirmar"
                type="checkbox"
                name="confirmar"
                checked={confirmado}
                onChange={(e) => setConfirmado(e.target.checked)}
              />
              <label htmlFor="composicion-confirmar">
                He comprobado lo montado en cada salida y las cargas con relé van al borne NO
              </label>
            </div>
            <div className="campos">
              <div className="campo">
                <label htmlFor="composicion-clave">Contraseña de actualización de la estación</label>
                <input
                  id="composicion-clave"
                  name="clave"
                  type="password"
                  required
                  minLength={8}
                  maxLength={64}
                  autoComplete="off"
                  disabled={enviando}
                  aria-describedby="composicion-clave-ayuda"
                />
                <small id="composicion-clave-ayuda" className="ayuda">
                  La que se puso en el portal de configuración de la caja. La web no la guarda.
                </small>
              </div>
            </div>
          </>
        ) : null}
      </fieldset>

      <div className="fila acciones-consignas">
        <button type="submit" disabled={enviando || !modificado || !confirmado}>
          {enviando ? "Guardando…" : "Guardar y reiniciar la estación"}
        </button>
        <button type="button" className="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </button>
        <span className="ayuda">
          {modificado
            ? confirmado
              ? "Al guardar, la estación se reinicia y deja de responder unos segundos."
              : "Marca la casilla de confirmación para poder guardar."
            : "El formulario muestra lo declarado en la estación."}
        </span>
      </div>

      <MensajeResultado resultado={resultado}>
        {resultado?.ok && resultado.reinicio ? (
          <p className="acciones-fila" data-probar-tras-composicion>
            <Link href={prueba}>Probar las salidas</Link>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}

/** Recalibración forzada del SCD40 (`POST /api/calibracion/co2`). */
export function FormularioCalibracion({ estacionId }: { estacionId: number }) {
  const [referencia, setReferencia] = useState(String(REFERENCIA_CO2_POR_DEFECTO_PPM));
  const [confirmado, setConfirmado] = useState(false);
  const [resultado, accion, enviando] = useActionState<EstadoAccionCalibracion | null, FormData>(
    calibrarCo2,
    null,
  );

  // Tras una calibración hecha se desmarca la casilla: otra calibración pide confirmar otra vez.
  const [marcaVista, setMarcaVista] = useState<number | null>(null);
  if (resultado && resultado.marca !== marcaVista) {
    setMarcaVista(resultado.marca);
    if (resultado.ok) setConfirmado(false);
  }

  const validacion = validarCalibracion(referencia, true);
  const erroresReferencia = validacion.ok ? [] : validacion.detalles.map(mensajeDeDetalleCalibracion);

  return (
    <form action={accion} className="formulario-consignas formulario-calibracion" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Calibrar el sensor de CO₂</legend>
        <p className="ayuda">
          Le dice al sensor qué concentración de CO₂ hay de verdad y corrige su medida para siempre. Hazlo con la
          caja <strong>abierta y ventilada al aire exterior durante varios minutos</strong> (lejos de personas,
          ventanas de cocina o tubos de escape), o al lado de un medidor de referencia.
        </p>
        <details className="pasos-calibracion-plegados" data-pasos-calibracion>
          <summary>Cómo calibrar, paso a paso</summary>
          <ol className="ayuda pasos-calibracion">
            <li>Pon antes la altitud correcta en «Instalación»: la calibración se hace con ella.</li>
            <li>
              Lleva la caja al aire libre o abre la tapa junto a una ventana abierta de par en par, y no respires
              hacia el sensor.
            </li>
            <li>
              Espera al menos 5 minutos con la estación encendida: el sensor exige 3 minutos seguidos midiendo sin
              fallos, y la cuenta vuelve a empezar si cambias la altitud o la autocalibración.
            </li>
            <li>Escribe la referencia: al aire libre, entre 420 y 430 ppm; si tienes un medidor al lado, lo que marque.</li>
            <li>Marca la casilla y pulsa «Calibrar». La medida del CO₂ vuelve en unos segundos.</li>
          </ol>
        </details>
        <div className="campos">
          <div className={`campo${erroresReferencia.length ? " invalido" : ""}`}>
            <label htmlFor="calibracion-referencia">Referencia</label>
            <div className="con-unidad">
              <input
                id="calibracion-referencia"
                name="referencia_ppm"
                inputMode="numeric"
                autoComplete="off"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                aria-invalid={erroresReferencia.length > 0 || undefined}
                aria-describedby="calibracion-referencia-ayuda"
              />
              <span className="unidad">ppm</span>
            </div>
            <small id="calibracion-referencia-ayuda" className={erroresReferencia.length ? "error" : "ayuda"}>
              {erroresReferencia.length ? erroresReferencia.join(" · ") : TEXTO_RANGO_REFERENCIA}
            </small>
          </div>
        </div>
        <div className="casilla">
          <input
            id="calibracion-confirmar"
            type="checkbox"
            name="confirmar"
            checked={confirmado}
            onChange={(e) => setConfirmado(e.target.checked)}
          />
          <label htmlFor="calibracion-confirmar">
            La caja lleva varios minutos abierta y ventilada al aire exterior (o junto a un medidor de referencia)
          </label>
        </div>
      </fieldset>

      <div className="fila acciones-consignas">
        <button type="submit" disabled={enviando || !confirmado}>
          {enviando ? "Calibrando…" : "Calibrar"}
        </button>
        {confirmado ? null : <span className="ayuda">Marca la casilla para poder calibrar.</span>}
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}
