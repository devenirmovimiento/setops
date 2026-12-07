"use client";

// Los formularios de «Luz, aire y bomba» (`PUT /api/funciones`) y el botón que rearma la bomba
// de rellenado (`POST /api/rellenado/rearmar`). Cada grupo va en su formulario: se aplica sin
// reiniciar la estación. La lógica (leer, validar, mensajes) está en src/lib/funciones-formulario.ts.

import { useActionState, useState, type ReactNode } from "react";
import { duracion } from "@/lib/duracion";
import { revisarAntesDeRearmar, textoCausaBloqueo } from "@/lib/api-estacion/rellenado";
import type { EstadoRellenado, FuncionesEstacion, NivelDeposito } from "@/lib/api-estacion/tipos";
import {
  AYUDAS_FUNCIONES,
  leerGrupoFunciones,
  mensajeDeDetalleFunciones,
  valoresFuncionesDe,
  type GrupoFuncion,
  type ValoresFunciones,
} from "@/lib/funciones-formulario";
import {
  cambiarFunciones,
  rearmarBomba,
  type EstadoAccionFunciones,
  type EstadoAccionRearme,
} from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { DialogoConfirmar } from "./dialogo-confirmar";
import { useBaseEditable } from "./usar-base-editable";

function igualesGrupo<G extends GrupoFuncion>(a: ValoresFunciones[G], b: ValoresFunciones[G]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Lo común de los tres formularios: base editable, validación espejo, envío y mensajes. */
function useFormularioGrupo<G extends GrupoFuncion>(grupo: G, funciones: FuncionesEstacion, maxVentilador_s?: number | null) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionFunciones | null, FormData>(cambiarFunciones, null);
  const editable = useBaseEditable<FuncionesEstacion, ValoresFunciones[G]>(
    funciones,
    resultado ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.funciones ?? null } : null,
    { valoresDe: (f) => valoresFuncionesDe(f)[grupo] as ValoresFunciones[G], iguales: igualesGrupo },
  );
  const lectura = leerGrupoFunciones(grupo, editable.valores, editable.base, maxVentilador_s);
  const erroresLocales = lectura.ok ? [] : lectura.detalles;
  // Los de la estación (tras enviar) y, mientras se edita, los de la validación espejo.
  const errorDe = (campo: string): string[] => [
    ...erroresLocales.filter((d) => d.campo === campo).map(mensajeDeDetalleFunciones),
    ...(editable.modificado ? [] : (resultado?.errores ?? []).filter((e) => e.campo === campo).map((e) => e.mensaje)),
  ];
  return { resultado, accion, enviando, ...editable, errorDe, hayErrores: erroresLocales.length > 0 };
}

function Campo({
  id,
  etiqueta,
  unidad,
  ayuda,
  errores,
  cambiado,
  children,
}: {
  id: string;
  etiqueta: string;
  unidad?: string;
  ayuda: ReactNode;
  errores: string[];
  cambiado: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`campo${cambiado ? " cambiado" : ""}${errores.length ? " invalido" : ""}`}>
      <label htmlFor={id}>{etiqueta}</label>
      {unidad ? (
        <div className="con-unidad">
          {children}
          <span className="unidad">{unidad}</span>
        </div>
      ) : (
        children
      )}
      <small id={`${id}-ayuda`} className={errores.length ? "error" : "ayuda"}>
        {errores.length ? errores.join(" · ") : ayuda}
      </small>
    </div>
  );
}

function Botones({ enviando, modificado, hayErrores, deshacer }: { enviando: boolean; modificado: boolean; hayErrores: boolean; deshacer: () => void }) {
  return (
    <div className="fila acciones-consignas">
      <button type="submit" disabled={enviando || !modificado || hayErrores}>
        {enviando ? "Aplicando…" : "Aplicar a la estación"}
      </button>
      <button type="button" className="secundario" onClick={deshacer} disabled={!modificado}>
        Deshacer cambios
      </button>
      <span className="ayuda">{modificado ? "Hay cambios sin aplicar." : "El formulario muestra lo que tiene la estación."}</span>
    </div>
  );
}

/** Horario de la luz: enciende y apaga a una hora (hh:mm) de la zona de la web. */
export function FormularioLuz({ estacionId, funciones }: { estacionId: number; funciones: FuncionesEstacion }) {
  const f = useFormularioGrupo("luz", funciones);
  const v = f.valores;
  return (
    <form action={f.accion} className="formulario-consignas formulario-funciones" data-funcion="luz" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="luz" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Horario de la luz</legend>
        <div className="campos">
          <Campo id="luz-encender" etiqueta="Enciende a las" ayuda="Hora local de la web." errores={f.errorDe("luz.encender_min")} cambiado={v.encender !== f.valoresBase.encender}>
            <input
              id="luz-encender"
              name="encender"
              type="time"
              step={60}
              value={v.encender}
              onChange={(e) => f.setValores((x) => ({ ...x, encender: e.target.value }))}
              aria-describedby="luz-encender-ayuda"
            />
          </Campo>
          <Campo id="luz-apagar" etiqueta="Apaga a las" ayuda={AYUDAS_FUNCIONES.luz} errores={f.errorDe("luz.apagar_min")} cambiado={v.apagar !== f.valoresBase.apagar}>
            <input
              id="luz-apagar"
              name="apagar"
              type="time"
              step={60}
              value={v.apagar}
              onChange={(e) => f.setValores((x) => ({ ...x, apagar: e.target.value }))}
              aria-describedby="luz-apagar-ayuda"
            />
          </Campo>
        </div>
        <p className="ayuda">
          El horario lo guarda la placa y lo sigue aunque la web esté parada. Necesita la hora, que le pone la web: tras
          un reinicio, <strong>sin hora la luz queda apagada</strong> hasta el siguiente sondeo. En la pausa de
          mantenimiento <strong>sigue encendida</strong> (quien abre la caja necesita ver); fuera de servicio, no. Nunca
          pasa de 20 h seguidas.
        </p>
      </fieldset>
      <Botones enviando={f.enviando} modificado={f.modificado} hayErrores={f.hayErrores} deshacer={() => f.setValores(f.valoresBase)} />
      <MensajeResultado resultado={f.resultado} />
    </form>
  );
}

/** Recirculación del aire de dentro: cada cuánto, cuánto y si también mientras nebuliza. */
export function FormularioRecirculacion({
  estacionId,
  funciones,
  maxVentilador_s,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** `tiempos_maximos.ventilador_s` de las consignas, si se han leído: la recirculación no pasa de él. */
  maxVentilador_s?: number | null;
}) {
  const f = useFormularioGrupo("recirculacion", funciones, maxVentilador_s);
  const v = f.valores;
  return (
    <form action={f.accion} className="formulario-consignas formulario-funciones" data-funcion="recirculacion" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="recirculacion" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Recirculación del aire</legend>
        <div className="campos">
          <Campo id="recirculacion-periodo" etiqueta="Cada" unidad="min" ayuda={AYUDAS_FUNCIONES.periodo} errores={f.errorDe("recirculacion.periodo_s")} cambiado={v.periodo_min !== f.valoresBase.periodo_min}>
            <input
              id="recirculacion-periodo"
              name="periodo_min"
              inputMode="numeric"
              autoComplete="off"
              value={v.periodo_min}
              onChange={(e) => f.setValores((x) => ({ ...x, periodo_min: e.target.value }))}
              aria-describedby="recirculacion-periodo-ayuda"
            />
          </Campo>
          <Campo
            id="recirculacion-duracion"
            etiqueta="Durante"
            unidad="s"
            ayuda={
              maxVentilador_s
                ? `${AYUDAS_FUNCIONES.duracion} Ahora el máximo es ${duracion(maxVentilador_s)}.`
                : AYUDAS_FUNCIONES.duracion
            }
            errores={f.errorDe("recirculacion.duracion_s")}
            cambiado={v.duracion_s !== f.valoresBase.duracion_s}
          >
            <input
              id="recirculacion-duracion"
              name="duracion_s"
              inputMode="numeric"
              autoComplete="off"
              value={v.duracion_s}
              onChange={(e) => f.setValores((x) => ({ ...x, duracion_s: e.target.value }))}
              aria-describedby="recirculacion-duracion-ayuda"
            />
          </Campo>
        </div>
        <div className={`casilla${v.con_niebla !== f.valoresBase.con_niebla ? " cambiado" : ""}`}>
          <input
            id="recirculacion-niebla"
            type="checkbox"
            name="con_niebla"
            checked={v.con_niebla}
            onChange={(e) => f.setValores((x) => ({ ...x, con_niebla: e.target.checked }))}
            aria-describedby="recirculacion-niebla-ayuda"
          />
          <div>
            <label htmlFor="recirculacion-niebla">También mientras nebulizan los atomizadores</label>
            <small id="recirculacion-niebla-ayuda" className="ayuda">
              Reparte la niebla por la caja. No depende de ningún sensor; se apaga en la pausa y fuera de servicio.
            </small>
          </div>
        </div>
      </fieldset>
      <Botones enviando={f.enviando} modificado={f.modificado} hayErrores={f.hayErrores} deshacer={() => f.setValores(f.valoresBase)} />
      <MensajeResultado resultado={f.resultado} />
    </form>
  );
}

/** Bomba de rellenado: tiempo máximo de un llenado, pausa entre llenados y llenados al día. */
export function FormularioRellenado({ estacionId, funciones }: { estacionId: number; funciones: FuncionesEstacion }) {
  const f = useFormularioGrupo("rellenado", funciones);
  const v = f.valores;
  return (
    <form action={f.accion} className="formulario-consignas formulario-funciones" data-funcion="rellenado" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="rellenado" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Bomba de rellenado</legend>
        <div className="campos">
          <Campo id="rellenado-max" etiqueta="Tiempo máximo de un llenado" unidad="s" ayuda={AYUDAS_FUNCIONES.max} errores={f.errorDe("rellenado.max_s")} cambiado={v.max_s !== f.valoresBase.max_s}>
            <input
              id="rellenado-max"
              name="max_s"
              inputMode="numeric"
              autoComplete="off"
              value={v.max_s}
              onChange={(e) => f.setValores((x) => ({ ...x, max_s: e.target.value }))}
              aria-describedby="rellenado-max-ayuda"
            />
          </Campo>
          <Campo id="rellenado-pausa" etiqueta="Pausa entre llenados" unidad="min" ayuda={AYUDAS_FUNCIONES.pausa} errores={f.errorDe("rellenado.pausa_s")} cambiado={v.pausa_min !== f.valoresBase.pausa_min}>
            <input
              id="rellenado-pausa"
              name="pausa_min"
              inputMode="numeric"
              autoComplete="off"
              value={v.pausa_min}
              onChange={(e) => f.setValores((x) => ({ ...x, pausa_min: e.target.value }))}
              aria-describedby="rellenado-pausa-ayuda"
            />
          </Campo>
          <Campo id="rellenado-dia" etiqueta="Llenados al día" ayuda={AYUDAS_FUNCIONES.dia} errores={f.errorDe("rellenado.rellenados_dia_max")} cambiado={v.dia_max !== f.valoresBase.dia_max}>
            <input
              id="rellenado-dia"
              name="dia_max"
              inputMode="numeric"
              autoComplete="off"
              value={v.dia_max}
              onChange={(e) => f.setValores((x) => ({ ...x, dia_max: e.target.value }))}
              aria-describedby="rellenado-dia-ayuda"
            />
          </Campo>
        </div>
        <p className="ayuda">
          Lo único de la caja que puede inundar. Llena cuando el flotador dice que falta agua y para en cuanto la
          detecta. Si agota el tiempo máximo sin que el flotador diga agua, o pasa de los llenados al día, <strong>se
          bloquea hasta que la rearmes</strong>, también tras un reinicio.
        </p>
      </fieldset>
      <Botones enviando={f.enviando} modificado={f.modificado} hayErrores={f.hayErrores} deshacer={() => f.setValores(f.valoresBase)} />
      <MensajeResultado resultado={f.resultado} />
    </form>
  );
}

/** Qué dice ahora el flotador, para la persona. */
function textoFlotador(deposito: NivelDeposito | undefined): string {
  if (!deposito?.instalado) return "El flotador del depósito no está activado: la bomba no se enciende sin él.";
  if (deposito.ok === true) return "El flotador detecta agua ahora mismo.";
  if (deposito.ok === false) return "El flotador dice que falta agua: al rearmarla, la bomba volverá a llenar en cuanto pueda.";
  return "No se sabe qué lee el flotador ahora.";
}

/**
 * El botón «Rearmar la bomba», con su confirmación: dice por qué se bloqueó, qué mirar antes y
 * qué lee el flotador. La acción vuelve a mirar el flotador antes de rearmar.
 */
export function RearmarBomba({
  estacionId,
  rellenado,
  deposito,
  max_s,
}: {
  estacionId: number;
  rellenado: EstadoRellenado;
  deposito?: NivelDeposito;
  /** `rellenado.max_s`, si se ha leído. */
  max_s?: number;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionRearme | null, FormData>(rearmarBomba, null);
  const [abierto, setAbierto] = useState(false);
  const sinFlotador = !deposito?.instalado;
  return (
    <div className="rearmar-bomba" data-rearmar>
      <button type="button" className="peligro" onClick={() => setAbierto(true)} disabled={enviando || sinFlotador}>
        Rearmar la bomba
      </button>
      {sinFlotador ? (
        <p className="ayuda">Activa antes el flotador del depósito en «Ajustes de la instalación»: sin él no se rearma.</p>
      ) : null}
      {abierto ? (
        <DialogoConfirmar
          titulo="¿Rearmar la bomba de rellenado?"
          confirmar="Sí, he mirado el depósito: rearmar"
          cancelar="No, volver"
          peligro
          accion={accion}
          campos={{ estacion_id: estacionId }}
          alConfirmar={() => setAbierto(false)}
          alCancelar={() => setAbierto(false)}
        >
          <p data-causa-bloqueo>
            <strong>Se bloqueó porque {textoCausaBloqueo(rellenado.causa)}.</strong>
          </p>
          <p>{revisarAntesDeRearmar(rellenado.causa)}</p>
          <p data-flotador>{textoFlotador(deposito)}</p>
          <p>
            Rearmada, vuelve a llenar sola cuando el flotador diga que falta agua
            {max_s ? `, como mucho ${duracion(max_s)} cada vez` : ""}, y se vuelve a bloquear si pasa lo mismo.
          </p>
        </DialogoConfirmar>
      ) : null}
      <MensajeResultado resultado={resultado} enviando={enviando} esperando="Rearmando la bomba…" />
    </div>
  );
}
