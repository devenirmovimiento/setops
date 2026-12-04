"use client";

import { useActionState, useState } from "react";
import type { Ajustes } from "@/lib/api-estacion/tipos";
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
import {
  calibrarCo2,
  cambiarAjustes,
  type EstadoAccionAjustes,
  type EstadoAccionCalibracion,
} from "../estaciones/[id]/acciones";

function Resultado({ r }: { r: { ok: boolean; mensaje: string; errores: { campo: string; mensaje: string }[] } }) {
  return (
    <div className={r.ok ? "resultado ok" : "resultado mal"} role={r.ok ? "status" : "alert"}>
      <p className={r.ok ? "aviso" : "error"}>{r.mensaje}</p>
      {r.errores.length ? (
        <ul>
          {r.errores.map((e) => (
            <li key={`${e.campo}-${e.mensaje}`}>{e.mensaje}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function iguales(a: ValoresAjustes, b: ValoresAjustes): boolean {
  return (
    a.calentador_instalado === b.calentador_instalado &&
    a.co2_autocalibracion === b.co2_autocalibracion &&
    a.deposito_sensor === b.deposito_sensor &&
    a.sonda_sustrato === b.sonda_sustrato &&
    a.altitud_m.trim() === b.altitud_m.trim()
  );
}

/**
 * Casilla del calentador, altitud, autocalibración del CO₂ y, si el firmware los trae, sensor
 * de nivel del depósito y sonda del sustrato (`PUT /api/ajustes`).
 */
export function FormularioAjustes({
  estacionId,
  ajustes,
  sensorConfigurable,
}: {
  estacionId: number;
  ajustes: Ajustes;
  /** El firmware envía altitud y autocalibración al SCD40 (capacidad `calibracion_co2`). */
  sensorConfigurable: boolean;
}) {
  const [base, setBase] = useState<Ajustes>(ajustes);
  const [valores, setValores] = useState<ValoresAjustes>(() => valoresAjustesDesde(ajustes));
  const [resultado, accion, enviando] = useActionState<EstadoAccionAjustes | null, FormData>(cambiarAjustes, null);

  const valoresBase = valoresAjustesDesde(base);
  const modificado = !iguales(valores, valoresBase);

  // Igual que el formulario de consignas: lo confirmado por la estación pasa a ser la
  // base, y si los ajustes cambian por otro lado sin nada a medio editar, se pone al día.
  const [marcaVista, setMarcaVista] = useState<number | null>(null);
  const [ajustesVistos, setAjustesVistos] = useState(JSON.stringify(ajustes));
  if (resultado && resultado.marca !== marcaVista) {
    setMarcaVista(resultado.marca);
    if (resultado.ok && resultado.ajustes) {
      setBase(resultado.ajustes);
      setValores(valoresAjustesDesde(resultado.ajustes));
    }
  }
  const jsonAjustes = JSON.stringify(ajustes);
  if (jsonAjustes !== ajustesVistos) {
    setAjustesVistos(jsonAjustes);
    if (!modificado && jsonAjustes !== JSON.stringify(base)) {
      setBase(ajustes);
      setValores(valoresAjustesDesde(ajustes));
    }
  }

  const validacion = validarFormularioAjustes(base, valores);
  const erroresAltitud = validacion.ok
    ? []
    : validacion.detalles.filter((d) => d.campo === "altitud_m").map(mensajeDeDetalleAjustes);
  const cambiado = (k: keyof ValoresAjustes) =>
    k === "altitud_m" ? valores.altitud_m.trim() !== valoresBase.altitud_m.trim() : valores[k] !== valoresBase[k];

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
        {sensorConfigurable ? null : (
          <p className="ayuda">
            Este firmware solo guarda la altitud y la autocalibración; no las envía al sensor. Actualízalo para que
            las use.
          </p>
        )}
      </fieldset>

      <div className="fila acciones-consignas">
        <button type="submit" disabled={enviando}>
          {enviando ? "Aplicando…" : "Guardar ajustes"}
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
          {modificado ? "Hay cambios sin guardar." : "El formulario muestra los ajustes en uso."}
        </span>
      </div>

      {resultado ? <Resultado r={resultado} /> : null}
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
          ventanas de cocina o tubos de escape), o al lado de un medidor de referencia:
        </p>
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

      {resultado ? <Resultado r={resultado} /> : null}
    </form>
  );
}
