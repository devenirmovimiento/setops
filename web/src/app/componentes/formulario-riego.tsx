"use client";

// El formulario del riego (grupo `riego` de `PUT /api/funciones`), en «Luz, aire y bomba», y el botón
// que quita su bloqueo (`POST /api/riego/desbloquear`), en «Mantenimiento».

import { useActionState, useEffect, useRef, useState } from "react";
import { MODOS_RIEGO, revisarAntesDeDesbloquear, textoCausaRiego } from "@/lib/api-estacion/riego";
import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import type { EstadoRiego, FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { AYUDAS_FUNCIONES, CAMPOS_HORA_RIEGO } from "@/lib/funciones-formulario";
import { desbloquearRiego, type EstadoAccionDesbloqueo } from "../estaciones/[id]/acciones";
import { Aviso } from "./aviso";
import { BarraAplicar } from "./barra-aplicar";
import { Boton } from "./boton";
import { Campo as CampoPrimitiva } from "./campo";
import { Explicacion, MensajeResultado } from "./compartidos";
import { DialogoConfirmar } from "./dialogo-confirmar";
import { Campo, cambiosDe, useFormularioGrupo } from "./formularios-funciones";

const TEXTO_MODO: Record<(typeof MODOS_RIEGO)[number], string> = {
  apagado: "Nunca (apagado)",
  humedad: "Cuando la tierra se seca",
  horario: "A unas horas",
};

/**
 * El riego: cuándo (por la humedad del suelo o a unas horas), la dosis, la pausa y el tope del día.
 * Los límites fijos de la placa van en la ayuda de cada campo y no se pueden pasar.
 */
export function FormularioRiego({
  estacionId,
  funciones,
  sondas,
  bandeja,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** Las sondas de suelo que lleva la caja. */
  sondas: readonly string[];
  /** La bandeja lleva su flotador. */
  bandeja: boolean;
}) {
  const f = useFormularioGrupo("riego", funciones);
  const v = f.valores;
  // Un <select> controlado vuelve a la opción con la que se cargó al terminar una acción: tras
  // cada respuesta se le pone la que toca. Si no, se vería «Nunca» con el riego recién encendido.
  const selectorModo = useRef<HTMLSelectElement>(null);
  const selectorSonda = useRef<HTMLSelectElement>(null);
  const marca = f.resultado?.marca;
  useEffect(() => {
    if (selectorModo.current) selectorModo.current.value = v.modo;
    if (selectorSonda.current) selectorSonda.current.value = v.sonda;
  }, [marca, v.modo, v.sonda]);
  const erroresHoras = f.errorDe("riego.horas_min");
  const erroresUmbral = f.errorDe("riego.umbral_pct");
  // Lo que no usa el modo elegido no se enseña, salvo que tenga un error que haya que arreglar.
  const conUmbral = v.modo === "humedad" || erroresUmbral.length > 0;
  const conHoras = v.modo === "horario" || erroresHoras.length > 0;
  const sinSonda = !sondas.includes(v.sonda);
  const numero = (k: "umbral" | "dosis_s" | "pausa_min" | "dia_min", id: string) => (
    <input id={id} name={k} inputMode="decimal" autoComplete="off" value={v[k]} onChange={(e) => f.setValores((x) => ({ ...x, [k]: e.target.value }))} />
  );
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="riego" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="riego" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      {conUmbral ? null : <input type="hidden" name="umbral" value={v.umbral} />}
      {conHoras ? null : CAMPOS_HORA_RIEGO.map((k) => <input key={k} type="hidden" name={k} value={v[k]} />)}
      <fieldset>
        <legend>Riego</legend>
        <div className="campos">
          <Campo
            id="riego-modo"
            etiqueta="Cuándo riega"
            ayuda="Lo decide la placa, también con la web parada."
            errores={f.errorDe("riego.modo")}
            cambiado={v.modo !== f.valoresBase.modo}
          >
            <select ref={selectorModo} id="riego-modo" name="modo" value={v.modo} onChange={(e) => f.setValores((x) => ({ ...x, modo: e.target.value }))}>
              {MODOS_RIEGO.map((m) => (
                <option key={m} value={m}>
                  {TEXTO_MODO[m]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo
            id="riego-sonda"
            etiqueta="Sonda"
            ayuda={v.modo === "horario" ? "Comprueba que el riego moja la tierra." : "La que está en la maceta que se riega."}
            errores={f.errorDe("riego.sonda")}
            cambiado={v.sonda !== f.valoresBase.sonda}
          >
            <select ref={selectorSonda} id="riego-sonda" name="sonda" value={v.sonda} onChange={(e) => f.setValores((x) => ({ ...x, sonda: e.target.value }))}>
              {IDS_SONDAS_SUELO.map((id, i) => (
                <option key={id} value={id}>
                  {`Sonda ${i + 1}${sondas.includes(id) ? "" : " (la caja no la lleva)"}`}
                </option>
              ))}
            </select>
          </Campo>
          {conUmbral ? (
            <Campo
              id="riego-umbral"
              etiqueta="Riega por debajo de"
              unidad="%"
              ayuda={AYUDAS_FUNCIONES.riego_umbral}
              errores={erroresUmbral}
              cambiado={v.umbral !== f.valoresBase.umbral}
            >
              {numero("umbral", "riego-umbral")}
            </Campo>
          ) : null}
          <Campo
            id="riego-dosis"
            etiqueta="Dosis de cada riego"
            unidad="s"
            ayuda={AYUDAS_FUNCIONES.riego_dosis}
            errores={f.errorDe("riego.dosis_s")}
            cambiado={v.dosis_s !== f.valoresBase.dosis_s}
          >
            {numero("dosis_s", "riego-dosis")}
          </Campo>
          <Campo
            id="riego-pausa"
            etiqueta="Pausa entre riegos"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.riego_pausa}
            errores={f.errorDe("riego.pausa_s")}
            cambiado={v.pausa_min !== f.valoresBase.pausa_min}
          >
            {numero("pausa_min", "riego-pausa")}
          </Campo>
          <Campo
            id="riego-dia"
            etiqueta="Tope de bomba al día"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.riego_dia}
            errores={f.errorDe("riego.max_dia_s")}
            cambiado={v.dia_min !== f.valoresBase.dia_min}
          >
            {numero("dia_min", "riego-dia")}
          </Campo>
          {conHoras
            ? CAMPOS_HORA_RIEGO.map((k, i) => (
                <Campo
                  key={k}
                  id={`riego-${k}`}
                  etiqueta={`Hora ${i + 1}`}
                  ayuda={i === 0 ? AYUDAS_FUNCIONES.riego_horas : "Vacía, no riega."}
                  errores={i === 0 ? erroresHoras : []}
                  cambiado={v[k] !== f.valoresBase[k]}
                >
                  <input
                    id={`riego-${k}`}
                    name={k}
                    type="time"
                    step={60}
                    value={v[k]}
                    onChange={(e) => f.setValores((x) => ({ ...x, [k]: e.target.value }))}
                  />
                </Campo>
              ))
            : null}
        </div>
        {v.modo === "horario" && sinSonda ? (
          <Aviso tono="aviso" como="p" role="note" data-riego-sin-sonda>
            Sin sonda de humedad del suelo, la placa riega a su hora con los mismos topes, pero{" "}
            <strong>no se entera si el agua no llega</strong>: no se bloquea aunque la tierra siga seca o ya esté empapada.
          </Aviso>
        ) : null}
        {v.modo === "humedad" && sinSonda ? (
          <Aviso tono="peligro" como="p" role="note" data-riego-necesita-sonda>
            La caja no lleva esa sonda: por humedad <strong>no regará</strong> hasta que la montes, la declares en «Placa y
            composición» y la calibres.
          </Aviso>
        ) : null}
        {v.modo !== "apagado" && !bandeja ? (
          <Aviso tono="aviso" como="p" role="note" data-riego-sin-bandeja>
            Falta el flotador de la bandeja: funciona sin él, pero la caja no se entera si el agua rebosa la maceta.
          </Aviso>
        ) : null}
        <p className="ayuda">
          No riega con la sonda en fallo (por humedad), sin agua en el depósito, con agua en la bandeja, en pausa ni fuera de
          servicio.
        </p>
        <Explicacion>
          <p className="ayuda">
            Si tras dos riegos seguidos la humedad no sube, <strong>se bloquea hasta que alguien lo quite</strong> en
            «Mantenimiento», también tras un reinicio: el tubo está suelto, no hay agua o la sonda no está en la maceta. La
            prueba de la salida cuenta para el tope del día. Sin hora, el horario no riega.
          </p>
        </Explicacion>
      </fieldset>
      <BarraAplicar
        enviando={f.enviando}
        modificado={f.modificado}
        cambios={cambiosDe(f.valores, f.valoresBase)}
        errores={f.hayErrores}
        deshacer={() => f.setValores(f.valoresBase)}
      />
      <MensajeResultado resultado={f.resultado} />
    </form>
  );
}

/**
 * El botón «Quitar el bloqueo» del riego, con su confirmación y la contraseña de actualización
 * (la estación la pide siempre): dice por qué se bloqueó y qué mirar antes.
 */
export function DesbloquearRiego({ estacionId, riego, guardada }: { estacionId: number; riego: EstadoRiego; guardada: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionDesbloqueo | null, FormData>(desbloquearRiego, null);
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="rearmar-bomba" data-desbloquear-riego>
      <Boton type="button" variante="peligro" onClick={() => setAbierto(true)} disabled={enviando}>
        Quitar el bloqueo
      </Boton>
      {abierto ? (
        <DialogoConfirmar
          titulo="¿Quitar el bloqueo del riego?"
          confirmar="Sí, lo he revisado: quitar"
          cancelar="No, volver"
          peligro
          accion={accion}
          campos={{ estacion_id: estacionId }}
          extra={
            <CampoPrimitiva
              id="riego-clave"
              etiqueta="Contraseña de actualización de la estación"
              ayuda={
                guardada
                  ? "La web la tiene guardada: déjala vacía para usarla."
                  : "La que se puso en el portal de configuración de la caja. La web no la guarda."
              }
            >
              <input id="riego-clave" name="clave" type="password" required={!guardada} minLength={8} maxLength={64} autoComplete="off" />
            </CampoPrimitiva>
          }
          alConfirmar={() => setAbierto(false)}
          alCancelar={() => setAbierto(false)}
        >
          <p data-causa-bloqueo>
            <strong>Se bloqueó porque {textoCausaRiego(riego.causa)}.</strong>
          </p>
          <p>{revisarAntesDeDesbloquear(riego.causa)}</p>
          <p>Volverá a regar solo, con la misma pausa y el mismo tope del día, y se bloqueará otra vez si pasa lo mismo.</p>
        </DialogoConfirmar>
      ) : null}
      <MensajeResultado resultado={resultado} enviando={enviando} esperando="Quitando el bloqueo…" />
    </div>
  );
}
