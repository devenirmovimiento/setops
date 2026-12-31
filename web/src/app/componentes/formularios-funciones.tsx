"use client";

// Los formularios de «Luz, aire y bomba» (`PUT /api/funciones`) y el botón que rearma la bomba
// de rellenado (`POST /api/rellenado/rearmar`). Cada grupo va en su formulario: se aplica sin
// reiniciar la estación. La lógica (leer, validar, mensajes) está en src/lib/funciones-formulario.ts.

import { useActionState, useState, type ReactElement, type ReactNode } from "react";
import { duracion } from "@/lib/duracion";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { DATOS_TIPO_LUZ, tipoDeLuz } from "@/lib/tipos-luz";
import { revisarAntesDeRearmar, textoCausaBloqueo } from "@/lib/api-estacion/rellenado";
import type { EstadoRellenado, FuncionesEstacion, NivelDeposito } from "@/lib/api-estacion/tipos";
import {
  AYUDAS_FUNCIONES,
  MODOS_PROGRAMA_LUZ,
  leerGrupoFunciones,
  mensajeDeDetalleFunciones,
  valoresFuncionesDe,
  type GrupoFuncion,
  type ValoresLuzPropia,
  type ValoresFunciones,
} from "@/lib/funciones-formulario";
import {
  cambiarFunciones,
  rearmarBomba,
  type EstadoAccionFunciones,
  type EstadoAccionRearme,
} from "../estaciones/[id]/acciones";
import { Explicacion, MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { BarraAplicar } from "./barra-aplicar";
import { Campo as CampoPrimitiva, CampoCasilla } from "./campo";
import { IconoSalida } from "./estado-actuador";
import { DialogoConfirmar } from "./dialogo-confirmar";
import { useBaseEditable } from "./usar-base-editable";
import { useAccionFormulario } from "./usar-accion-formulario";

function igualesGrupo<G extends GrupoFuncion>(a: ValoresFunciones[G], b: ValoresFunciones[G]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Lo común de los formularios: base editable, validación espejo, envío y mensajes. */
export function useFormularioGrupo<G extends GrupoFuncion>(grupo: G, funciones: FuncionesEstacion, maxVentilador_s?: number | null) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionFunciones>(cambiarFunciones, { casillasControladas: true });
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

/** Un campo del grupo: el error (de la estación o de la validación espejo) sustituye a la ayuda. */
export function Campo({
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
  children: ReactElement;
}) {
  return (
    <CampoPrimitiva
      id={id}
      etiqueta={etiqueta}
      unidad={unidad}
      ayuda={errores.length ? undefined : ayuda}
      error={errores.length ? errores.join(" · ") : undefined}
      estado={cambiado ? "cambiado" : undefined}
    >
      {children}
    </CampoPrimitiva>
  );
}

/** Cuántos campos del grupo difieren de lo que tiene la estación. */
export function cambiosDe<V extends object>(valores: V, base: V): number {
  return (Object.keys(valores) as (keyof V)[]).filter((k) => JSON.stringify(valores[k]) !== JSON.stringify(base[k])).length;
}

/**
 * La luz: enciende y apaga a una hora (hh:mm) de la zona de la web y, si el firmware los tiene
 * (capacidad `luz_regulable`), su brillo, su rampa y la temperatura que la apaga. Con la capacidad
 * `luz_apagada`, también se puede dejar siempre apagada.
 */
export function FormularioLuz({
  estacionId,
  funciones,
  regulada,
  comun = false,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** Hay luces que se programan aparte: este horario es el de las que siguen el común. */
  comun?: boolean;
  /** Si alguna luz de la caja se regula por PWM; sin saberlo, `undefined`. */
  regulada?: boolean;
}) {
  const f = useFormularioGrupo("luz", funciones);
  const v = f.valores;
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="luz" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="luz" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>{v.brillo === undefined ? "Horario de la luz" : comun ? "Horario y brillo comunes" : "Horario y brillo de la luz"}</legend>
        <div className="campos">
          <Campo id="luz-encender" etiqueta="Enciende a las" ayuda="Hora local de la web." errores={f.errorDe("luz.encender_min")} cambiado={v.encender !== f.valoresBase.encender}>
            <input
              id="luz-encender"
              name="encender"
              type="time"
              step={60}
              value={v.encender}
              onChange={(e) => f.setValores((x) => ({ ...x, encender: e.target.value }))}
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
            />
          </Campo>
          {v.brillo !== undefined ? (
            <>
              <Campo id="luz-brillo" etiqueta="Brillo" unidad="%" ayuda={AYUDAS_FUNCIONES.brillo} errores={f.errorDe("luz.brillo_pct")} cambiado={v.brillo !== f.valoresBase.brillo}>
                <input
                  id="luz-brillo"
                  name="brillo"
                  inputMode="numeric"
                  autoComplete="off"
                  value={v.brillo}
                  onChange={(e) => f.setValores((x) => ({ ...x, brillo: e.target.value }))}
                />
              </Campo>
              <Campo id="luz-rampa" etiqueta="Amanecer y atardecer" unidad="min" ayuda={AYUDAS_FUNCIONES.rampa} errores={f.errorDe("luz.rampa_min")} cambiado={v.rampa !== f.valoresBase.rampa}>
                <input
                  id="luz-rampa"
                  name="rampa"
                  inputMode="numeric"
                  autoComplete="off"
                  value={v.rampa ?? ""}
                  onChange={(e) => f.setValores((x) => ({ ...x, rampa: e.target.value }))}
                />
              </Campo>
              <Campo id="luz-corte" etiqueta="Se apaga por encima de" unidad="°C" ayuda={AYUDAS_FUNCIONES.corte} errores={f.errorDe("luz.corte_c")} cambiado={v.corte !== f.valoresBase.corte}>
                <input
                  id="luz-corte"
                  name="corte"
                  inputMode="numeric"
                  autoComplete="off"
                  value={v.corte ?? ""}
                  onChange={(e) => f.setValores((x) => ({ ...x, corte: e.target.value }))}
                />
              </Campo>
            </>
          ) : null}
        </div>
        {v.apagada !== undefined ? (
          <CampoCasilla
            etiqueta="Siempre apagada"
            ayuda="No enciende ningún minuto. Las horas se guardan para cuando la quites."
            error={f.errorDe("luz.apagada").join(" · ") || undefined}
            estado={v.apagada !== f.valoresBase.apagada ? "cambiado" : undefined}
          >
            <input
              id="luz-apagada"
              type="checkbox"
              name="apagada"
              checked={v.apagada}
              onChange={(e) => f.setValores((x) => ({ ...x, apagada: e.target.checked }))}
            />
          </CampoCasilla>
        ) : null}
        {v.brillo !== undefined && regulada === false ? (
          <p className="ayuda" data-luz-sin-regular>
            Ninguna luz de esta caja se regula por PWM: van al 100 % y sin rampa. Para regularlas hace falta un MOSFET activo a
            nivel alto y marcar «Regular el brillo por PWM» en «Placa y composición». Un relé no se regula nunca.
          </p>
        ) : null}
        <p className="ayuda">La placa sigue el horario aunque la web esté parada.</p>
        <Explicacion>
          <p className="ayuda">
            Necesita la hora, que le pone la web: tras un reinicio, <strong>sin hora la luz queda apagada</strong> hasta el
            siguiente sondeo. En la pausa de mantenimiento <strong>sigue encendida</strong> (quien abre la caja necesita
            ver); fuera de servicio, no. Nunca pasa de 20 h seguidas.
          </p>
          {v.corte !== undefined ? (
            <p className="ayuda">
              Si el SHT45 mide más que la temperatura de corte, <strong>todas las luces se apagan</strong>, reguladas o no,
              y vuelven solas al enfriarse la caja. Si el SHT45 deja de medir, se apagan solo las declaradas como foco que
              calienta.
            </p>
          ) : null}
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
 * La programación de cada luz (capacidad `luz_por_canal`): con el horario común, con el suyo (horas,
 * brillo y rampa) o siempre apagada. Todas en un formulario, para repartir el brillo de una vez.
 */
export function FormularioLuces({
  estacionId,
  funciones,
  sinRegular = [],
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** Las que no se regulan por PWM: van al 100 % y sin rampa. */
  sinRegular?: readonly string[];
}) {
  const f = useFormularioGrupo("luces", funciones);
  const cambiar = (id: string, cambio: Partial<ValoresLuzPropia>) => f.setValores((x) => ({ ...x, [id]: { ...x[id], ...cambio } }));
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="luces" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="luces" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <p className="ayuda">
        Programa cada luz por su lado: sus horas, su brillo y su amanecer. El corte por temperatura es el mismo para todas y se
        pone en el horario común.
      </p>
      {Object.entries(f.valores).map(([id, v]) => {
        const b = f.valoresBase[id];
        const tipo = tipoDeLuz(id);
        const campo = (k: keyof ValoresLuzPropia) => ({
          id: `luces-${id}-${k}`,
          name: `luz_${k}:${id}`,
          value: v[k],
          onChange: (e: { target: { value: string } }) => cambiar(id, { [k]: e.target.value }),
        });
        const cambiado = (k: keyof ValoresLuzPropia) => v.modo !== b.modo || v[k] !== b[k];
        return (
          <fieldset key={id} data-programa-luz={id}>
            <legend>
              <IconoSalida id={id} funcion="luz" /> {nombreSalida(id)}
              {tipo ? <span className="ayuda"> · {DATOS_TIPO_LUZ[tipo].emite}</span> : null}
            </legend>
            <div className="campos">
              <Campo id={`luces-${id}-modo`} etiqueta="Cómo va" ayuda={undefined} errores={f.errorDe(`luces.${id}`)} cambiado={v.modo !== b.modo}>
                <select {...campo("modo")}>
                  {MODOS_PROGRAMA_LUZ.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.texto}
                    </option>
                  ))}
                </select>
              </Campo>
              {v.modo === "propia" ? (
                <>
                  <Campo id={`luces-${id}-encender`} etiqueta="Enciende a las" ayuda={undefined} errores={f.errorDe(`luces.${id}.encender_min`)} cambiado={cambiado("encender")}>
                    <input {...campo("encender")} type="time" step={60} />
                  </Campo>
                  <Campo id={`luces-${id}-apagar`} etiqueta="Apaga a las" ayuda={AYUDAS_FUNCIONES.luz} errores={f.errorDe(`luces.${id}.apagar_min`)} cambiado={cambiado("apagar")}>
                    <input {...campo("apagar")} type="time" step={60} />
                  </Campo>
                  <Campo
                    id={`luces-${id}-brillo`}
                    etiqueta="Brillo"
                    unidad="%"
                    ayuda={sinRegular.includes(id) ? "No se regula por PWM: va al 100 %. Se cambia en «Placa y composición»." : AYUDAS_FUNCIONES.brillo_propio}
                    errores={f.errorDe(`luces.${id}.brillo_pct`)}
                    cambiado={cambiado("brillo")}
                  >
                    <input {...campo("brillo")} inputMode="numeric" autoComplete="off" />
                  </Campo>
                  <Campo id={`luces-${id}-rampa`} etiqueta="Amanecer y atardecer" unidad="min" ayuda={AYUDAS_FUNCIONES.rampa} errores={f.errorDe(`luces.${id}.rampa_min`)} cambiado={cambiado("rampa")}>
                    <input {...campo("rampa")} inputMode="numeric" autoComplete="off" />
                  </Campo>
                </>
              ) : null}
            </div>
          </fieldset>
        );
      })}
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
 * Recirculación del aire de dentro: cada cuánto, cuánto y si también mientras nebuliza. Con la
 * capacidad `recirculacion_continua`, también se puede dejar siempre encendida.
 */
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
    <form {...f.accion} className="formulario-consignas" data-funcion="recirculacion" noValidate>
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
            />
          </Campo>
        </div>
        <CampoCasilla
          etiqueta="También mientras nebulizan los atomizadores"
          ayuda="Reparte la niebla. Se apaga en la pausa y fuera de servicio."
          estado={v.con_niebla !== f.valoresBase.con_niebla ? "cambiado" : undefined}
        >
          <input
            id="recirculacion-niebla"
            type="checkbox"
            name="con_niebla"
            checked={v.con_niebla}
            onChange={(e) => f.setValores((x) => ({ ...x, con_niebla: e.target.checked }))}
          />
        </CampoCasilla>
        {v.continua !== undefined ? (
          <CampoCasilla
            etiqueta="Siempre encendida"
            ayuda={v.continua ? `${AYUDAS_FUNCIONES.continua} El ciclo de arriba se guarda para cuando la quites.` : AYUDAS_FUNCIONES.continua}
            estado={v.continua !== f.valoresBase.continua ? "cambiado" : undefined}
          >
            <input
              id="recirculacion-continua"
              type="checkbox"
              name="continua"
              checked={v.continua}
              onChange={(e) => f.setValores((x) => ({ ...x, continua: e.target.checked }))}
            />
          </CampoCasilla>
        ) : null}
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

/** La potencia de cada ventilador añadido (extracción y recirculación), con la capacidad `potencia_propia`. */
export function FormularioPotencias({
  estacionId,
  funciones,
  sinRegular = [],
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** Los que no se regulan por PWM y giran al 100 % digan lo que digan. */
  sinRegular?: readonly string[];
}) {
  const f = useFormularioGrupo("potencias", funciones);
  const v = f.valores;
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="potencias" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="potencias" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Potencia de los ventiladores añadidos</legend>
        <div className="campos">
          {Object.keys(v).map((id) => (
            <Campo
              key={id}
              id={`potencia-${id}`}
              etiqueta={nombreSalida(id)}
              unidad="%"
              ayuda={
                sinRegular.includes(id)
                  ? "No se regula por PWM: gira al 100 %. Se cambia en «Placa y composición»."
                  : AYUDAS_FUNCIONES.potencia
              }
              errores={f.errorDe(`potencias.${id}`)}
              cambiado={v[id] !== f.valoresBase[id]}
            >
              <input
                id={`potencia-${id}`}
                name={`potencia_${id}`}
                inputMode="numeric"
                autoComplete="off"
                value={v[id]}
                onChange={(e) => f.setValores((x) => ({ ...x, [id]: e.target.value }))}
              />
            </Campo>
          ))}
        </div>
        <p className="ayuda">A qué potencia gira cada uno cuando el control lo enciende; no cambia cuándo.</p>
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

/** Bomba de rellenado: tiempo máximo de un llenado, pausa entre llenados y llenados al día. */
export function FormularioRellenado({ estacionId, funciones }: { estacionId: number; funciones: FuncionesEstacion }) {
  const f = useFormularioGrupo("rellenado", funciones);
  const v = f.valores;
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="rellenado" noValidate>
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
            />
          </Campo>
        </div>
        <p className="ayuda">
          Lo único de la caja que puede inundar: si algo falla, <strong>se bloquea hasta que la rearmes</strong>.
        </p>
        <Explicacion>
          <p className="ayuda">
            Llena cuando el flotador dice que falta agua y para en cuanto la detecta. Si agota el tiempo máximo sin que el
            flotador diga agua, o pasa de los llenados al día, se bloquea hasta que la rearmes, también tras un reinicio.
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
      <Boton type="button" variante="peligro" onClick={() => setAbierto(true)} disabled={enviando || sinFlotador}>
        Rearmar la bomba
      </Boton>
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
