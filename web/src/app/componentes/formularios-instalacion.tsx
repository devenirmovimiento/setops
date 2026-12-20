"use client";

import { useEffect, useRef, useState } from "react";
import { POTENCIAS_VENTILADOR, corregirSustrato, mismasSalidas } from "@/lib/api-estacion/ajustes";
import { NOMBRES_CONMUTADOR } from "@/lib/api-estacion/composicion";
import {
  IDS_ACTUADOR,
  NOMBRES_ACTUADOR,
  type Ajustes,
  type ComposicionEstacion,
  type EstadoAutoajuste,
  type IdActuador,
  type LecturaSustrato,
} from "@/lib/api-estacion/tipos";
import {
  REFERENCIA_CO2_POR_DEFECTO_PPM,
  TEXTO_RANGO_ALTITUD,
  TEXTO_RANGO_CORRECCION_SUSTRATO,
  leerDecimal,
  TEXTO_RANGO_REFERENCIA,
  mensajeDeDetalleAjustes,
  mensajeDeDetalleCalibracion,
  textoAutoajuste,
  validarCalibracion,
  validarFormularioAjustes,
  valoresAjustesDesde,
  type ValoresAjustes,
} from "@/lib/ajustes-formulario";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { useBaseEditable } from "./usar-base-editable";
import {
  calibrarCo2,
  cambiarAjustes,
  cambiarPolaridad,
  type EstadoAccionAjustes,
  type EstadoAccionCalibracion,
  type EstadoAccionPolaridad,
} from "../estaciones/[id]/acciones";
import { AyudaTermino } from "./ayuda-termino";
import { Plegable } from "./plegable";
import { Aviso } from "./aviso";
import { useAccionFormulario } from "./usar-accion-formulario";

function iguales(a: ValoresAjustes, b: ValoresAjustes): boolean {
  return (
    a.calentador_instalado === b.calentador_instalado &&
    a.co2_autocalibracion === b.co2_autocalibracion &&
    a.deposito_sensor === b.deposito_sensor &&
    a.sonda_sustrato === b.sonda_sustrato &&
    a.ventilador_potencia_pct === b.ventilador_potencia_pct &&
    a.atomizadores_autoajuste === b.atomizadores_autoajuste &&
    a.correccion_sustrato_c?.trim() === b.correccion_sustrato_c?.trim() &&
    a.altitud_m.trim() === b.altitud_m.trim()
  );
}

/** Una temperatura de la sonda para leerla: «20,06 °C» (la sonda da dieciseisavos). */
function textoTemperaturaSonda(c: number): string {
  return `${c.toLocaleString("es-ES", { maximumFractionDigits: 2 })} °C`;
}

/**
 * Casilla del calentador, altitud, autocalibración del CO₂ y, si el firmware los trae, sensor
 * de nivel del depósito, sonda del sustrato, potencia del ventilador y autoajuste de la ráfaga
 * de niebla, con lo aprendido, y la corrección de calibración de la sonda del sustrato
 * (`PUT /api/ajustes`).
 */
export function FormularioAjustes({
  estacionId,
  ajustes,
  sensorConfigurable,
  ventilador,
  autoajuste,
  sustrato,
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
  /** El grupo `autoajuste` del último estado (capacidad `autoajuste_rafaga`): lo aprendido. */
  autoajuste?: EstadoAutoajuste;
  /** El grupo `sensores.sustrato` del último estado, si la estación está dando datos: lo medido. */
  sustrato?: LecturaSustrato;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionAjustes>(cambiarAjustes);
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
  const erroresCorreccionSustrato = validacion.ok
    ? []
    : validacion.detalles.filter((d) => d.campo === "correccion_sustrato_c").map(mensajeDeDetalleAjustes);
  const cambiado = (k: keyof ValoresAjustes) =>
    k === "altitud_m" || k === "correccion_sustrato_c"
      ? (valores[k] ?? "").trim() !== (valoresBase[k] ?? "").trim()
      : valores[k] !== valoresBase[k];
  // La corrección de la sonda, solo si el firmware la trae (capacidad `correccion_sustrato`) y la
  // sonda está marcada. Lo medido sin corregir es lo que da la sonda ahora; con lo escrito, lo
  // que publicaría.
  const conCorreccionSustrato = valores.correccion_sustrato_c !== undefined && valores.sonda_sustrato === true;
  const medidoSustrato = sustrato?.ok ? (sustrato.medido?.temperatura_c ?? null) : null;
  const correccionEscrita = valores.correccion_sustrato_c === undefined ? null : leerDecimal(valores.correccion_sustrato_c);
  const sustratoCorregido =
    medidoSustrato !== null && typeof correccionEscrita === "number" && erroresCorreccionSustrato.length === 0
      ? corregirSustrato(medidoSustrato, correccionEscrita)
      : null;
  const sinPwm = ventilador !== undefined && !ventilador.admite_pwm;
  // Lo aprendido es lo que hace la placa ahora: se enseña con el ajuste que tiene guardado, no
  // con lo que se esté marcando sin aplicar.
  const aprendido = autoajuste ? textoAutoajuste(autoajuste) : null;

  return (
    <form {...accion} className="formulario-consignas" noValidate>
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
          <Campo
            etiqueta="Altitud"
            unidad="m"
            estado={cambiado("altitud_m") ? "cambiado" : undefined}
            error={erroresAltitud.length ? erroresAltitud.join(" · ") : undefined}
            ayuda={erroresAltitud.length ? undefined : `${TEXTO_RANGO_ALTITUD}. Compensa la presión en la medida del CO₂.`}
            extra={<AyudaTermino clave="altitud" />}
          >
            <input
              id="ajuste-altitud"
              name="altitud_m"
              inputMode="numeric"
              autoComplete="off"
              value={valores.altitud_m}
              onChange={(e) => setValores((v) => ({ ...v, altitud_m: e.target.value }))}
            />
          </Campo>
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
        {conCorreccionSustrato ? (
          <>
            <div className="campos">
              <Campo
                etiqueta="Corrección de la sonda del sustrato"
                unidad="°C"
                estado={cambiado("correccion_sustrato_c") ? "cambiado" : undefined}
                error={erroresCorreccionSustrato.length ? erroresCorreccionSustrato.join(" · ") : undefined}
                ayuda={
                  erroresCorreccionSustrato.length
                    ? undefined
                    : `${TEXTO_RANGO_CORRECCION_SUSTRATO}. Se suma a cada lectura de la sonda; 0 es sin corrección.`
                }
              >
                <input
                  id="ajuste-correccion-sustrato"
                  name="correccion_sustrato_c"
                  inputMode="decimal"
                  autoComplete="off"
                  value={valores.correccion_sustrato_c}
                  onChange={(e) => setValores((v) => ({ ...v, correccion_sustrato_c: e.target.value }))}
                  aria-describedby="ajuste-correccion-sustrato-explicacion"
                />
              </Campo>
            </div>
            <p id="ajuste-correccion-sustrato-explicacion" className="ayuda" data-correccion-sustrato>
              Para calibrarla, deja la sonda junto al SHT45 unos minutos, hasta que las dos se estabilicen, y escribe
              la diferencia: lo que marca el SHT45 menos lo que marca la sonda sin corregir. Solo cambia lo que se
              publica; nada del control mira la sonda.
              {medidoSustrato !== null ? (
                <>
                  {" "}
                  Ahora la sonda mide <strong data-sustrato-medido>{textoTemperaturaSonda(medidoSustrato)}</strong> sin
                  corregir
                  {sustratoCorregido !== null ? (
                    <>
                      {" "}
                      y, con esta corrección, publicaría{" "}
                      <strong data-sustrato-corregido>{textoTemperaturaSonda(sustratoCorregido)}</strong>
                    </>
                  ) : null}
                  .
                </>
              ) : null}
            </p>
          </>
        ) : null}
        {valores.atomizadores_autoajuste === undefined ? null : (
          <div className={`casilla${cambiado("atomizadores_autoajuste") ? " cambiado" : ""}`}>
            <input
              id="ajuste-autoajuste"
              type="checkbox"
              name="atomizadores_autoajuste"
              checked={valores.atomizadores_autoajuste}
              onChange={(e) => setValores((v) => ({ ...v, atomizadores_autoajuste: e.target.checked }))}
              aria-describedby={`ajuste-autoajuste-ayuda${aprendido ? " ajuste-autoajuste-aprendido" : ""}`}
            />
            <div>
              <label htmlFor="ajuste-autoajuste">Ajustar la ráfaga de niebla sola</label>
              <AyudaTermino clave="autoajuste-rafaga" />
              <small id="ajuste-autoajuste-ayuda" className="ayuda">
                La caja calcula cuánto nebulizar para llegar a la humedad objetivo sin pasarse y aprende cuánto sube
                con cada ráfaga. La ráfaga de las consignas pasa a ser el máximo, y siempre reposa después (un minuto
                si el reposo es 0). Sin marcar, ráfagas fijas, como antes.
              </small>
              {aprendido ? (
                <small id="ajuste-autoajuste-aprendido" className="ayuda" data-autoajuste-aprendido>
                  {aprendido}
                </small>
              ) : null}
            </div>
          </div>
        )}
        {valores.ventilador_potencia_pct === undefined ? null : (
          <>
            <div className="campos">
              <Campo
                etiqueta="Potencia del ventilador"
                unidad="%"
                estado={cambiado("ventilador_potencia_pct") ? "cambiado" : undefined}
                ayuda="De 30 a 100 %, de 5 en 5."
              >
                <select
                  ref={selectorPotencia}
                  id="ajuste-potencia-ventilador"
                  name="ventilador_potencia_pct"
                  value={valores.ventilador_potencia_pct}
                  onChange={(e) => setValores((v) => ({ ...v, ventilador_potencia_pct: e.target.value }))}
                  disabled={sinPwm}
                  aria-describedby={`ajuste-potencia-ventilador-explicacion${sinPwm ? " ajuste-potencia-ventilador-sin-pwm" : ""}`}
                >
                  {POTENCIAS_VENTILADOR.map((p) => (
                    <option key={p} value={String(p)}>
                      {p}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            <p id="ajuste-potencia-ventilador-explicacion" className="ayuda">
              A qué potencia gira el ventilador cuando el control lo enciende; no cambia cuándo se enciende ni
              cuánto tiempo. Con menos potencia hace menos ruido y renueva el aire más despacio. Al encender va
              medio segundo al 100 % para arrancar, pero{" "}
              <strong>por debajo de cierta potencia el ventilador puede no girar</strong>: compruébalo con la prueba
              de salidas después de cambiarla. Con el ventilador en un relé no se regula: gira siempre al 100 %.
            </p>
            {sinPwm ? (
              <Aviso tono="aviso" como="p" id="ajuste-potencia-ventilador-sin-pwm" data-potencia-sin-pwm>
                La potencia no se puede cambiar: el ventilador está declarado como{" "}
                <strong>
                  {NOMBRES_CONMUTADOR[ventilador.conmutador]}
                  {ventilador.activo_bajo ? " activo a nivel bajo" : ""}
                </strong>{" "}
                y solo un MOSFET activo a nivel alto se regula por PWM, así que gira siempre al 100 %. Si lo que lo
                conmuta es un MOSFET, decláralo en la subsección «Placa y composición» de la estación.
              </Aviso>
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

      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Aplicando…" : "Aplicar a la estación"}
        </Boton>
        <Boton
          type="button"
          variante="secundario"
          onClick={() => setValores(valoresBase)}
          disabled={!modificado}
        >
          Deshacer cambios
        </Boton>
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
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionPolaridad>(cambiarPolaridad);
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
    <form {...accion} className="formulario-consignas" data-polaridad>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Polaridad de las salidas</legend>
        <p className="ayuda">
          Cómo se activa lo que hay conectado a cada salida de la placa. Un MOSFET y la mayoría de los módulos de
          relé se activan con el pin a <strong>nivel alto</strong>: es lo normal y va sin marcar. Marca solo las
          salidas que lleven un módulo de relé que cierra con la entrada a masa (activo a nivel bajo) y no tenga
          puente H/L.
        </p>
        <Aviso tono="aviso" como="p" role="note">
          Con un relé activo a nivel bajo la carga va al borne <strong>NO</strong> (normalmente abierto), nunca al
          NC: así sigue apagada mientras la placa arranca, se reinicia o se queda sin alimentación. Si lo marcado
          aquí no coincide con lo montado, esa salida queda <strong>encendida cuando el control la quiere
          apagada</strong>, sin tiempo máximo que la corte: desconecta el calentador y los atomizadores antes de
          cambiarlo y comprueba cada salida con la prueba de salidas.
        </Aviso>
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
              <Campo
                etiqueta="Contraseña de actualización de la estación"
                ayuda="La que se puso en el portal de configuración de la caja. La web no la guarda."
              >
                <input
                  id="polaridad-clave"
                  name="clave"
                  type="password"
                  required
                  minLength={8}
                  maxLength={64}
                  autoComplete="off"
                  disabled={enviando}
                />
              </Campo>
            </div>
          </>
        ) : null}
      </fieldset>

      <div className="fila">
        <Boton type="submit" disabled={enviando || !modificado || !confirmado}>
          {enviando ? "Guardando…" : "Guardar y reiniciar la estación"}
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </Boton>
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

/** Recalibración forzada del SCD40 (`POST /api/calibracion/co2`). */
export function FormularioCalibracion({ estacionId }: { estacionId: number }) {
  const [referencia, setReferencia] = useState(String(REFERENCIA_CO2_POR_DEFECTO_PPM));
  const [confirmado, setConfirmado] = useState(false);
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCalibracion>(calibrarCo2);

  // Tras una calibración hecha se desmarca la casilla: otra calibración pide confirmar otra vez.
  const [marcaVista, setMarcaVista] = useState<number | null>(null);
  if (resultado && resultado.marca !== marcaVista) {
    setMarcaVista(resultado.marca);
    if (resultado.ok) setConfirmado(false);
  }

  const validacion = validarCalibracion(referencia, true);
  const erroresReferencia = validacion.ok ? [] : validacion.detalles.map(mensajeDeDetalleCalibracion);

  return (
    <form {...accion} className="formulario-consignas" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Calibrar el sensor de CO₂</legend>
        <p className="ayuda">
          Le dice al sensor qué concentración de CO₂ hay de verdad y corrige su medida para siempre. Hazlo con la
          caja <strong>abierta y ventilada al aire exterior durante varios minutos</strong> (lejos de personas,
          ventanas de cocina o tubos de escape), o al lado de un medidor de referencia.
        </p>
        <Plegable data-pasos-calibracion resumen="Cómo calibrar, paso a paso">
          <ol className="ayuda pasos-calibracion pila hueco-2">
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
        </Plegable>
        <div className="campos">
          <Campo
            etiqueta="Referencia"
            unidad="ppm"
            error={erroresReferencia.length ? erroresReferencia.join(" · ") : undefined}
            ayuda={erroresReferencia.length ? undefined : TEXTO_RANGO_REFERENCIA}
          >
            <input
              id="calibracion-referencia"
              name="referencia_ppm"
              inputMode="numeric"
              autoComplete="off"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
            />
          </Campo>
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

      <div className="fila">
        <Boton type="submit" disabled={enviando || !confirmado}>
          {enviando ? "Calibrando…" : "Calibrar"}
        </Boton>
        {confirmado ? null : <span className="ayuda">Marca la casilla para poder calibrar.</span>}
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}
