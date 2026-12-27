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
  AYUDA_RAFAGA_CAJA,
  AYUDA_REPOSO_CAJA,
  REFERENCIA_CO2_POR_DEFECTO_PPM,
  TEXTO_RANGO_ALTITUD,
  TEXTO_RANGO_RAFAGA,
  TEXTO_RANGO_REPOSO,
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
import Link from "./enlace";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useBaseEditable } from "./usar-base-editable";
import { BarraAplicar } from "./barra-aplicar";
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
import { useErroresEstacion } from "./usar-errores-estacion";

/** Los dos campos de la ráfaga de la caja (capacidad `rafagas_caja`), en el orden en que se ven. */
const CAMPOS_RAFAGA = [
  {
    campo: "atomizadores_rafaga_s",
    id: "ajuste-rafaga",
    etiqueta: "Ráfaga de niebla",
    rango: TEXTO_RANGO_RAFAGA,
    ayuda: AYUDA_RAFAGA_CAJA,
  },
  {
    campo: "atomizadores_reposo_s",
    id: "ajuste-reposo",
    etiqueta: "Reposo tras la ráfaga",
    rango: TEXTO_RANGO_REPOSO,
    ayuda: AYUDA_REPOSO_CAJA,
  },
] as const;

function iguales(a: ValoresAjustes, b: ValoresAjustes): boolean {
  return (
    a.calentador_instalado === b.calentador_instalado &&
    a.co2_autocalibracion === b.co2_autocalibracion &&
    a.deposito_sensor === b.deposito_sensor &&
    a.sonda_sustrato === b.sonda_sustrato &&
    a.ventilador_potencia_pct === b.ventilador_potencia_pct &&
    a.atomizadores_autoajuste === b.atomizadores_autoajuste &&
    a.atomizadores_rafaga_s?.trim() === b.atomizadores_rafaga_s?.trim() &&
    a.atomizadores_reposo_s?.trim() === b.atomizadores_reposo_s?.trim() &&
    a.sonda_sustrato_en === b.sonda_sustrato_en &&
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
 * de niebla, con lo aprendido, la ráfaga y el reposo de la niebla (capacidad `rafagas_caja`) y
 * la corrección de calibración de la sonda del sustrato (`PUT /api/ajustes`).
 */
export function FormularioAjustes({
  estacionId,
  ajustes,
  sensorConfigurable,
  ventilador,
  autoajuste,
  sustrato,
  calentadorEnComposicion,
}: {
  estacionId: number;
  ajustes: Ajustes;
  /**
   * Con la capacidad `piezas_ausentes`, la ruta de «Placa y composición»: ahí se dice qué lleva
   * la caja (las cuatro salidas de siempre y el SCD40). La casilla del calentador sigue aquí
   * (quitarlo no pide contraseña ni reinicia) con el enlace: `calentador_instalado` y
   * `salidas.calentador.instalada` son el mismo dato en la placa.
   */
  calentadorEnComposicion?: string;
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
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionAjustes>(cambiarAjustes, { casillasControladas: true });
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
  // Lo que rechazó la estación (p. ej. un reposo que no cabe en la pausa de seguridad), en su
  // campo mientras siga con lo que se envió.
  const erroresEstacion = useErroresEstacion(resultado, valores as unknown as Record<string, unknown>);
  const erroresDe = (campo: keyof ValoresAjustes) => {
    const deLaWeb = validacion.ok ? [] : validacion.detalles.filter((d) => d.campo === campo).map(mensajeDeDetalleAjustes);
    return deLaWeb.length ? deLaWeb : (erroresEstacion.get(campo) ?? []);
  };
  const erroresAltitud = erroresDe("altitud_m");
  const erroresCorreccionSustrato = erroresDe("correccion_sustrato_c");
  const cambiado = (k: keyof ValoresAjustes) =>
    k === "altitud_m" || k === "correccion_sustrato_c" || k === "atomizadores_rafaga_s" || k === "atomizadores_reposo_s"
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
  const sinPedirPwm = ventilador?.pide_pwm === false;
  const sinPwm = ventilador !== undefined && (!ventilador.admite_pwm || sinPedirPwm);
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
        <CampoCasilla
          etiqueta="Esta caja lleva calentador"
          estado={cambiado("calentador_instalado") ? "cambiado" : undefined}
          ayuda="Sin marcar, el calentador va siempre apagado. Si está encendido al quitarlo, se apaga en el siguiente ciclo."
        >
          <input
            id="ajuste-calentador"
            type="checkbox"
            name="calentador_instalado"
            checked={valores.calentador_instalado}
            onChange={(e) => setValores((v) => ({ ...v, calentador_instalado: e.target.checked }))}
          />
        </CampoCasilla>
        {calentadorEnComposicion ? (
          <p className="ayuda" data-calentador-en-composicion>
            Es el mismo dato que «La caja lleva esta salida» del calentador en{" "}
            <Link href={calentadorEnComposicion}>Placa y composición</Link>, donde se declara también si la caja no lleva
            atomizadores, ventilador o sensor de CO₂. Volver a ponerlo reinicia la placa.
          </p>
        ) : null}
        <div className="campos">
          <Campo
            etiqueta="Altitud"
            unidad="m"
            estado={cambiado("altitud_m") ? "cambiado" : undefined}
            error={erroresAltitud.length ? erroresAltitud.join(" · ") : undefined}
            ayuda={erroresAltitud.length ? undefined : `${TEXTO_RANGO_ALTITUD}. Compensa la presión en la medida del CO₂.`}
            trasEtiqueta={<AyudaTermino clave="altitud" />}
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
        <CampoCasilla
          etiqueta="Autocalibración del sensor de CO₂"
          estado={cambiado("co2_autocalibracion") ? "cambiado" : undefined}
          trasEtiqueta={<AyudaTermino clave="autocalibracion-co2" />}
          ayuda="Supone que el sensor ve aire exterior (~420 ppm) al menos una vez por semana. En una caja de cultivo cerrada no pasa: déjala apagada y calibra a mano."
        >
          <input
            id="ajuste-autocalibracion"
            type="checkbox"
            name="co2_autocalibracion"
            checked={valores.co2_autocalibracion}
            onChange={(e) => setValores((v) => ({ ...v, co2_autocalibracion: e.target.checked }))}
          />
        </CampoCasilla>
        {valores.deposito_sensor === undefined ? null : (
          <CampoCasilla
            etiqueta="El depósito lleva sensor de nivel (flotador)"
            estado={cambiado("deposito_sensor") ? "cambiado" : undefined}
            ayuda="Un interruptor de flotador entre el GPIO 32 y masa, que cierra cuando hay agua. Marcado, los atomizadores se apagan si pasa 5 s sin detectarla y vuelven cuando la detecta 30 s seguidos. Sin flotador conectado déjalo sin marcar: se leería siempre «sin agua»."
          >
            <input
              id="ajuste-deposito"
              type="checkbox"
              name="deposito_sensor"
              checked={valores.deposito_sensor}
              onChange={(e) => setValores((v) => ({ ...v, deposito_sensor: e.target.checked }))}
            />
          </CampoCasilla>
        )}
        {valores.sonda_sustrato === undefined ? null : (
          <CampoCasilla
            etiqueta="Hay una sonda de temperatura en el sustrato (DS18B20)"
            estado={cambiado("sonda_sustrato") ? "cambiado" : undefined}
            ayuda="Una sonda DS18B20 con el hilo de datos en el GPIO 4 y una resistencia de 4,7 kΩ a 3,3 V. Solo informa de lo que el aire no muestra: el calor del micelio al colonizar, en setas, o el frío de la tierra, en plantas. No cambia lo que hacen el calentador ni el resto de salidas. Sin sonda conectada déjalo sin marcar: daría siempre fallo."
          >
            <input
              id="ajuste-sustrato"
              type="checkbox"
              name="sonda_sustrato"
              checked={valores.sonda_sustrato}
              onChange={(e) => setValores((v) => ({ ...v, sonda_sustrato: e.target.checked }))}
            />
          </CampoCasilla>
        )}
        {valores.sonda_sustrato && valores.sonda_sustrato_en !== undefined ? (
          <div className="campos">
            <Campo
              etiqueta="Dónde está la sonda"
              estado={cambiado("sonda_sustrato_en") ? "cambiado" : undefined}
              ayuda="En el depósito, la placa compensa con ella el pH y la conductividad del agua."
            >
              <select
                id="ajuste-sustrato-en"
                name="sonda_sustrato_en"
                value={valores.sonda_sustrato_en}
                onChange={(e) => setValores((v) => ({ ...v, sonda_sustrato_en: e.target.value }))}
              >
                <option value="sustrato">En el sustrato</option>
                <option value="deposito">En el depósito de agua</option>
              </select>
            </Campo>
          </div>
        ) : null}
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
          <CampoCasilla
            etiqueta="Ajustar la ráfaga de niebla sola"
            estado={cambiado("atomizadores_autoajuste") ? "cambiado" : undefined}
            trasEtiqueta={<AyudaTermino clave="autoajuste-rafaga" />}
            ayuda={
              valores.atomizadores_rafaga_s === undefined
                ? "La caja calcula cuánto nebulizar para llegar a la humedad objetivo sin pasarse y aprende cuánto sube con cada ráfaga. La ráfaga de las consignas pasa a ser el máximo, y siempre reposa después (un minuto si el reposo es 0). Sin marcar, ráfagas fijas, como antes."
                : "La caja calcula cuánto nebulizar para llegar a la humedad objetivo sin pasarse y aprende cuánto sube con cada ráfaga. La ráfaga de aquí abajo pasa a ser el máximo, y siempre reposa después (un minuto si el reposo es 0). Sin marcar, ráfagas fijas."
            }
            extra={
              aprendido ? (
                <small id="ajuste-autoajuste-aprendido" className="ayuda" data-autoajuste-aprendido>
                  {aprendido}
                </small>
              ) : null
            }
          >
            <input
              id="ajuste-autoajuste"
              type="checkbox"
              name="atomizadores_autoajuste"
              checked={valores.atomizadores_autoajuste}
              onChange={(e) => setValores((v) => ({ ...v, atomizadores_autoajuste: e.target.checked }))}
              // La ayuda primero y lo aprendido después, como se leen (CampoCasilla no repite la ayuda).
              aria-describedby={aprendido ? "ajuste-autoajuste-ayuda ajuste-autoajuste-aprendido" : undefined}
            />
          </CampoCasilla>
        )}
        {valores.atomizadores_rafaga_s === undefined || valores.atomizadores_reposo_s === undefined ? null : (
          <>
            <p className="ayuda" data-rafaga-caja>
              La niebla va por ráfagas
              <AyudaTermino clave="rafagas" />: una ráfaga, el reposo sin mirar la humedad (para que la niebla se reparta
              antes de volver a medir) y vuelta a decidir. Son de la caja, valen con las consignas de día y con las de
              noche, y los perfiles no las cambian. Si el reposo es largo para lo que nebuliza la ráfaga, la humedad no
              llegará al objetivo.
            </p>
            <div className="campos">
              {CAMPOS_RAFAGA.map((c) => {
                const errores = erroresDe(c.campo);
                return (
                  <Campo
                    key={c.campo}
                    etiqueta={c.etiqueta}
                    unidad="s"
                    estado={cambiado(c.campo) ? "cambiado" : undefined}
                    className="campo-explicado"
                    error={errores.length ? errores.join(" · ") : undefined}
                    ayuda={errores.length ? undefined : `${c.rango}. ${c.ayuda}`}
                  >
                    <input
                      id={c.id}
                      name={c.campo}
                      inputMode="numeric"
                      autoComplete="off"
                      value={valores[c.campo] ?? ""}
                      onChange={(e) => setValores((v) => ({ ...v, [c.campo]: e.target.value }))}
                    />
                  </Campo>
                );
              })}
            </div>
          </>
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
              {ventilador?.pide_pwm !== undefined
                ? " Es solo la del ventilador de siempre: la de los añadidos va en «Luz, aire y bomba»."
                : ""}
            </p>
            {sinPwm && ventilador.admite_pwm ? (
              <Aviso tono="aviso" como="p" id="ajuste-potencia-ventilador-sin-pwm" data-potencia-sin-pwm>
                La potencia no se puede cambiar: el ventilador no tiene marcado «Regular la potencia por PWM» en «Placa y
                composición», así que gira siempre al 100 %.
              </Aviso>
            ) : sinPwm ? (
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

      <BarraAplicar
        enviando={enviando}
        modificado={modificado}
        cambios={(Object.keys(valores) as (keyof ValoresAjustes)[]).filter(cambiado).length}
        errores={!validacion.ok}
        deshacer={() => setValores(valoresBase)}
      />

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
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionPolaridad>(cambiarPolaridad, { casillasControladas: true });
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
          <CampoCasilla
            key={id}
            etiqueta={
              <>
                {NOMBRES_ACTUADOR[id]} (GPIO {PINES_SALIDA[id]}) se activa a nivel bajo
              </>
            }
            estado={valores.includes(id) !== valoresBase.includes(id) ? "cambiado" : undefined}
          >
            <input
              id={`polaridad-${id}`}
              type="checkbox"
              name={`bajo_${id}`}
              checked={valores.includes(id)}
              onChange={(e) => marcar(id, e.target.checked)}
            />
          </CampoCasilla>
        ))}
        {valores.includes("ventilador") ? (
          <p className="ayuda">
            Con el ventilador activo a nivel bajo (un relé) no hay regulación de potencia: gira siempre al 100 %.
          </p>
        ) : null}
        {modificado ? (
          <>
            <CampoCasilla etiqueta="He comprobado cómo se activa cada módulo y las cargas con relé van al borne NO">
              <input
                id="polaridad-confirmar"
                type="checkbox"
                name="confirmar"
                checked={confirmado}
                onChange={(e) => setConfirmado(e.target.checked)}
              />
            </CampoCasilla>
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

      <BarraAplicar
        enviando={enviando}
        modificado={modificado}
        bloqueado={!confirmado}
        texto="Guardar y reiniciar la estación"
        textoOcupado="Guardando…"
        motivo={
          confirmado
            ? "Al guardar, la estación se reinicia y deja de responder unos segundos."
            : "Marca la casilla de confirmación para poder guardar."
        }
        deshacer={() => setValores(valoresBase)}
      />

      <MensajeResultado resultado={resultado} />
    </form>
  );
}

/** Recalibración forzada del SCD40 (`POST /api/calibracion/co2`). */
export function FormularioCalibracion({ estacionId }: { estacionId: number }) {
  const [referencia, setReferencia] = useState(String(REFERENCIA_CO2_POR_DEFECTO_PPM));
  const [confirmado, setConfirmado] = useState(false);
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCalibracion>(calibrarCo2, { casillasControladas: true });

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
        <CampoCasilla etiqueta="La caja lleva varios minutos abierta y ventilada al aire exterior (o junto a un medidor de referencia)">
          <input
            id="calibracion-confirmar"
            type="checkbox"
            name="confirmar"
            checked={confirmado}
            onChange={(e) => setConfirmado(e.target.checked)}
          />
        </CampoCasilla>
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
