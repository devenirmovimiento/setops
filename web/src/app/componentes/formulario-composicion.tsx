"use client";

// El formulario de la subsección «Placa y composición» de una estación (`PUT /api/composicion`):
// por salida, la carga del catálogo, qué la conmuta y su polaridad y, con las capacidades
// `composicion_pines` y `salidas_extra`, su pin, su pulso, si está montada y quitarla; los
// pines de los sensores; y una salida nueva. Valida como el firmware antes de enviar. Lo que
// cambia en la placa pide confirmar y la contraseña de actualización y reinicia la estación;
// las piezas solas no.

import { useEffect, useRef, useState } from "react";
import Link from "./enlace";
import { VENTILADOR_POTENCIA_MAXIMA_PCT } from "@/lib/api-estacion/ajustes";
import {
  MAX_SALIDAS,
  NOMBRES_CONMUTADOR,
  PIN_SENAL_ARRANQUE,
  admitePwm,
  cambioDeModelo,
  idSalidaValido,
  modeloDeEstacion,
  type AlcanceComposicion,
} from "@/lib/api-estacion/composicion";
import { NOMBRES_FUNCION, nombreSalida, type ComposicionEstacion, type FuncionConocida } from "@/lib/api-estacion/tipos";
import { cargasDeFuncion, piezaCarga, piezaConmutador, textoConsumo, TEXTO_PINES } from "@/lib/componentes/catalogo";
import type { PiezaMontada } from "@/lib/composicion";
import {
  NUEVA_VACIA,
  elegirOpcion,
  erroresDeValores,
  modeloDeValores,
  opcionesDe,
  pinesElegibles,
  salidasSinDeclarar,
  textoDetalle,
  valoresCompletosDesde,
  type ValorSalidaCompleta,
  type ValoresCompletos,
} from "@/lib/composicion-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { anclaSalida } from "@/lib/menu-salida";
import { enlaceCon } from "@/lib/vista";
import { cambiarComposicion, type EstadoAccionComposicion } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { useBaseEditable } from "./usar-base-editable";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { Aviso } from "./aviso";
import { useAccionFormulario } from "./usar-accion-formulario";

interface Base {
  composicion: ComposicionEstacion;
  piezas: PiezaMontada[];
}

const valoresDe = (b: Base) => valoresCompletosDesde(b.composicion, b.piezas);
const iguales = (a: ValoresCompletos, b: ValoresCompletos) => JSON.stringify(a) === JSON.stringify(b);

/** Opciones de un desplegable de GPIO. */
function OpcionesPin({ pines, vacia }: { pines: readonly number[]; vacia?: string }) {
  return (
    <>
      {vacia !== undefined ? <option value="">{vacia}</option> : null}
      {pines.map((p) => (
        <option key={p} value={String(p)}>
          GPIO {p}
          {p === PIN_SENAL_ARRANQUE ? " (señal al arrancar)" : ""}
        </option>
      ))}
    </>
  );
}

export function FormularioComposicion({
  estacionId,
  composicion,
  piezas = [],
  alcance = { pines: false, extras: false, funciones: [] },
  libres,
  potenciaVentilador,
  rutaInstalacion,
}: {
  estacionId: number;
  composicion: ComposicionEstacion;
  /** Lo que la web sabe de las piezas de la estación. */
  piezas?: PiezaMontada[];
  /** Qué deja cambiar el firmware (capacidades `composicion_pines` y `salidas_extra`). */
  alcance?: AlcanceComposicion;
  /** `pines.libres_salida` de `GET /api/placa`, si la ficha se ha podido leer. */
  libres?: readonly number[] | null;
  /** `ventilador_potencia_pct` de los ajustes, si el firmware lo tiene. */
  potenciaVentilador?: number;
  /** Dónde se activa el flotador del depósito («Instalación»), para la bomba de rellenado. */
  rutaInstalacion?: string;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionComposicion>(cambiarComposicion);
  const [confirmado, setConfirmado] = useState(false);
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable<Base, ValoresCompletos>(
    { composicion, piezas },
    resultado
      ? {
          marca: resultado.marca,
          ok: resultado.ok,
          valor: resultado.composicion ? { composicion: resultado.composicion, piezas: resultado.piezas ?? piezas } : null,
        }
      : null,
    // Otra composición pide confirmar otra vez.
    { valoresDe, iguales, alConfirmar: () => setConfirmado(false) },
  );

  // Un <select> controlado vuelve a la opción con la que se cargó al terminar una acción: tras
  // cada respuesta se le pone la que toca.
  const formulario = useRef<HTMLFormElement>(null);
  const marca = resultado?.marca;
  useEffect(() => {
    for (const s of valores.salidas) {
      const selector = formulario.current?.elements.namedItem(`pieza_${s.id}`);
      if (selector instanceof HTMLSelectElement) selector.value = s.opcion;
    }
  }, [marca, valores]);

  const actual = modeloDeEstacion(base.composicion);
  const errores = erroresDeValores(actual, valores, alcance);
  const cambiaPlaca = cambioDeModelo(actual, modeloDeValores(valores)) !== null;
  const sinDeclarar = salidasSinDeclarar(base.composicion);
  const ventilador = base.composicion.salidas.ventilador;
  const ventiladorConPwm = ventilador.conmutador === "mosfet" && ventilador.admite_pwm;
  const potenciaReducida = potenciaVentilador !== undefined && potenciaVentilador < VENTILADOR_POTENCIA_MAXIMA_PCT;
  const quedan = valores.salidas.filter((s) => !s.quitar).length;
  const caben = alcance.extras && quedan < MAX_SALIDAS;
  const elegibles = (propio: number | null) => pinesElegibles(propio, actual, valores, libres);
  const errorDe = (campo: string) => errores.filter((e) => e.campo === campo || e.campo.startsWith(`${campo}.`));

  const cambiar = (id: string, cambio: Partial<ValorSalidaCompleta>) =>
    setValores((v) => ({ ...v, salidas: v.salidas.map((s) => (s.id === id ? { ...s, ...cambio } : s)) }));

  // El menú de cada salida, en «Salidas» de esta misma página: lo abre su ancla.
  const enlacePrueba = (id: string) => enlaceCon(rutaSeccion(estacionId, "salidas"), {}, anclaSalida(id));

  return (
    <form ref={formulario} {...accion} className="formulario-consignas" data-composicion>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <fieldset>
        <legend>Qué conmuta cada salida</legend>
        <p className="ayuda">
          Lo que hay montado entre cada salida de la placa y su carga. La placa no lo puede adivinar: decide si la
          salida se regula por PWM (solo un MOSFET activo a nivel alto) y con qué nivel del pin se enciende. Elegir
          una pieza propone su polaridad; cámbiala si tu módulo es distinto (por ejemplo, con un puente H/L).
          {alcance.pines ? " Cada salida va en el GPIO que elijas entre los libres." : ""}
        </p>
        {sinDeclarar.length > 0 ? (
          <Aviso tono="aviso" como="p" role="note" data-sin-declarar>
            {sinDeclarar.length === 1 ? "La salida " : "Las salidas "}
            <strong>{sinDeclarar.join(", ")}</strong> no {sinDeclarar.length === 1 ? "tiene" : "tienen"} declarado
            qué {sinDeclarar.length === 1 ? "la" : "las"} conmuta: {sinDeclarar.length === 1 ? "va" : "van"} todo o
            nada, sin PWM, y el esquema de la placa {sinDeclarar.length === 1 ? "la dibuja" : "las dibuja"} con un
            MOSFET. Decláralo aquí.
          </Aviso>
        ) : null}
        {ventiladorConPwm && potenciaReducida ? (
          <Aviso tono="peligro" como="p" role="note" data-ventilador-pwm>
            El ventilador está declarado como <strong>MOSFET</strong> y recibe PWM de 25 kHz al {potenciaVentilador} %.
            Si en esta caja lo conmuta un <strong>relé</strong> (como el KY-019), decláralo ya: un relé no conmuta a
            25 kHz y se estropea. Mientras, pon la potencia del ventilador al 100 %.
          </Aviso>
        ) : null}
        <Aviso tono="aviso" como="p" role="note">
          Con un relé, la carga va al borne <strong>NO</strong> (normalmente abierto), nunca al NC. Si lo declarado
          aquí no coincide con lo montado, una salida puede quedar <strong>encendida cuando el control la quiere
          apagada</strong>, sin tiempo máximo que la corte: desconecta el calentador y los atomizadores antes de
          cambiarlo y comprueba cada salida con la prueba de salidas.
          {alcance.pines
            ? " Antes de volver a un firmware anterior, deja los pines como los de fábrica: uno anterior vuelve a ellos y lo movido queda sin control."
            : ""}
        </Aviso>
        <div className="salidas-composicion">
          {valores.salidas.map((v) => {
            const guardado = valoresBase.salidas.find((s) => s.id === v.id);
            const salida = base.composicion.salidas[v.id];
            const pieza = piezaConmutador(v.opcion);
            const carga = piezaCarga(v.carga);
            const cambiada = !guardado || JSON.stringify(guardado) !== JSON.stringify(v);
            const pwm = admitePwm(v.conmutador, v.activoBajo);
            const nombre = nombreSalida(v.id);
            const cargas = cargasDeFuncion(v.funcion);
            const fallos = errorDe(`salidas.${v.id}`);
            return (
              <div
                key={v.id}
                className={`salida-composicion${cambiada ? " cambiado" : ""}${v.quitar ? " quitada" : ""}`}
                data-salida-composicion={v.id}
                data-conmutador={v.conmutador}
                role="group"
                aria-labelledby={`composicion-titulo-${v.id}`}
              >
                {/* El nombre de la salida es el título de su ficha; cada desplegable lleva su propia etiqueta. */}
                <p className="titulo-salida-composicion" id={`composicion-titulo-${v.id}`}>
                  {nombre} (GPIO {salida?.pin ?? v.pin}){salida && !salida.instalada ? ", sin instalar" : ""}
                  {v.fija ? "" : ` · ${NOMBRES_FUNCION[v.funcion as FuncionConocida] ?? v.funcion}`}
                </p>
                <Campo
                  etiqueta="Qué la conmuta"
                  ayuda={
                    <>
                      {pieza
                        ? `${pieza.resumen}. ${pieza.bornes}. ${pieza.alimentacion}.`
                        : v.conmutador === "sin_declarar"
                          ? "Sin declarar: va todo o nada y no se regula por PWM."
                          : `${NOMBRES_CONMUTADOR[v.conmutador]}.`}
                      {v.funcion === "extraccion" ? (pwm ? " Se regula por PWM." : " No se regula por PWM: gira al 100 %.") : ""}
                    </>
                  }
                  extra={
                    <>
                      <input type="hidden" name={`conmutador_${v.id}`} value={v.conmutador} />
                      {pieza ? (
                        <ul className="notas-pieza ayuda">
                          {pieza.notas.map((n) => (
                            <li key={n}>{n}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  }
                >
                  <select
                    id={`composicion-${v.id}`}
                    name={`pieza_${v.id}`}
                    value={v.opcion}
                    disabled={v.quitar}
                    onChange={(e) => cambiar(v.id, elegirOpcion(v, e.target.value))}
                  >
                    {opcionesDe(guardado ?? v).map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.texto}
                      </option>
                    ))}
                  </select>
                </Campo>
                <div className="casilla">
                  <input
                    id={`composicion-bajo-${v.id}`}
                    type="checkbox"
                    name={`bajo_${v.id}`}
                    checked={v.activoBajo}
                    disabled={v.quitar}
                    onChange={(e) => cambiar(v.id, { activoBajo: e.target.checked })}
                  />
                  <label htmlFor={`composicion-bajo-${v.id}`}>Se activa a nivel bajo</label>
                </div>
                <div className="campos">
                  <Campo
                    etiqueta="Carga"
                    extra={
                      carga ? (
                        <small className="ayuda" data-carga={carga.id}>
                          {textoConsumo(carga)}
                          {carga.diodo ? " · con diodo en antiparalelo" : ""} · {TEXTO_PINES[carga.pines]}.
                        </small>
                      ) : null
                    }
                  >
                    <select
                      id={`composicion-carga-${v.id}`}
                      name={`carga_${v.id}`}
                      value={v.carga}
                      disabled={v.quitar}
                      onChange={(e) => cambiar(v.id, { carga: e.target.value })}
                    >
                      <option value="">Sin decir</option>
                      {cargas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </Campo>
                  <Campo etiqueta="Marca y modelo">
                    <input
                      id={`composicion-modelo-${v.id}`}
                      name={`modelo_${v.id}`}
                      value={v.modelo}
                      maxLength={120}
                      autoComplete="off"
                      disabled={v.quitar}
                      onChange={(e) => cambiar(v.id, { modelo: e.target.value })}
                    />
                  </Campo>
                  {alcance.pines ? (
                    // El error del pin sale abajo, con los de toda la salida (data-error-salida): se enlaza con él.
                    <Campo etiqueta="GPIO" className={errorDe(`salidas.${v.id}.pin`).length ? "invalido" : undefined}>
                      <select
                        id={`composicion-pin-${v.id}`}
                        name={`pin_${v.id}`}
                        value={String(v.pin)}
                        disabled={v.quitar}
                        onChange={(e) => cambiar(v.id, { pin: Number(e.target.value) })}
                        aria-invalid={errorDe(`salidas.${v.id}.pin`).length > 0 || undefined}
                        aria-describedby={errorDe(`salidas.${v.id}.pin`).length ? `composicion-error-${v.id}` : undefined}
                      >
                        <OpcionesPin pines={elegibles(v.pin)} />
                      </select>
                    </Campo>
                  ) : null}
                  {alcance.pines && v.funcion === "humedad" ? (
                    <Campo etiqueta="GPIO del pulso" ayuda="Solo si la placa del atomizador pide pulsar su botón tras recibir alimentación.">
                      <select
                        id={`composicion-pulso-${v.id}`}
                        name={`pulso_${v.id}`}
                        value={v.pinPulso === null ? "" : String(v.pinPulso)}
                        disabled={v.quitar}
                        onChange={(e) => cambiar(v.id, { pinPulso: e.target.value === "" ? null : Number(e.target.value) })}
                      >
                        <OpcionesPin pines={elegibles(v.pinPulso)} vacia="Sin pulso" />
                      </select>
                    </Campo>
                  ) : null}
                </div>
                {alcance.extras && !v.fija ? (
                  <div className="fila">
                    <span className="casilla">
                      <input
                        id={`composicion-instalada-${v.id}`}
                        type="checkbox"
                        name={`instalada_${v.id}`}
                        checked={v.instalada}
                        disabled={v.quitar}
                        onChange={(e) => cambiar(v.id, { instalada: e.target.checked })}
                      />
                      <label htmlFor={`composicion-instalada-${v.id}`}>Montada (sin marcar no se enciende nunca)</label>
                    </span>
                    <span className="casilla">
                      <input
                        id={`composicion-quitar-${v.id}`}
                        type="checkbox"
                        name={`quitar_${v.id}`}
                        checked={v.quitar}
                        onChange={(e) => cambiar(v.id, { quitar: e.target.checked })}
                      />
                      <label htmlFor={`composicion-quitar-${v.id}`}>Quitar esta salida</label>
                    </span>
                  </div>
                ) : null}
                {fallos.length ? (
                  <small className="error" id={`composicion-error-${v.id}`} data-error-salida={v.id}>
                    {fallos.map((f) => f.motivo).join(" · ")}
                  </small>
                ) : null}
              </div>
            );
          })}
        </div>
      </fieldset>

      {alcance.pines ? (
        <fieldset data-pines-sensores>
          <legend>Pines de los sensores</legend>
          <div className="campos">
            {(
              [
                ["deposito", "Flotador del depósito", "sensores.deposito.pin"],
                ["sustrato", "Sonda del sustrato", "sensores.sustrato.pin"],
                ["sda", "SDA del bus I²C", "i2c.sda"],
                ["scl", "SCL del bus I²C", "i2c.scl"],
              ] as const
            ).map(([clave, texto, campo]) => (
              // El error sale en la lista de abajo (data-errores-composicion): se enlaza con ella.
              <Campo key={clave} etiqueta={texto} className={errorDe(campo).length ? "invalido" : undefined}>
                <select
                  id={`composicion-pin-${clave}`}
                  name={`pin_${clave}`}
                  value={String(valores[clave])}
                  onChange={(e) => setValores((v) => ({ ...v, [clave]: Number(e.target.value) }))}
                  aria-invalid={errorDe(campo).length > 0 || undefined}
                  aria-describedby={errorDe(campo).length ? "composicion-errores" : undefined}
                >
                  <OpcionesPin pines={elegibles(valores[clave])} />
                </select>
              </Campo>
            ))}
          </div>
        </fieldset>
      ) : null}

      {caben ? (
        <fieldset data-salida-nueva>
          <legend>Añadir una salida</legend>
          <p className="ayuda">
            Hasta {MAX_SALIDAS} salidas contando las cuatro de siempre. Una salida añadida comparte la decisión con las
            de su función (la humedad, el CO₂, la temperatura) y lleva sus propias salvaguardas. Su id no cambia nunca.
          </p>
          <div className="campos">
            <Campo
              etiqueta="Id"
              className={valores.nueva.id && !idSalidaValido(valores.nueva.id) ? "invalido" : undefined}
              ayuda="Minúsculas, cifras y _, de 2 a 16 (empieza por letra)."
            >
              <input
                id="composicion-nueva-id"
                name="nueva_id"
                value={valores.nueva.id}
                maxLength={16}
                pattern="[a-z][a-z0-9_]{1,15}"
                autoComplete="off"
                placeholder="atomizador_c"
                onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, id: e.target.value.trim() } }))}
                // Un id que no vale: la ayuda dice el formato.
                aria-invalid={(valores.nueva.id && !idSalidaValido(valores.nueva.id)) || undefined}
              />
            </Campo>
            <Campo etiqueta="Función">
              <select
                id="composicion-nueva-funcion"
                name="nueva_funcion"
                value={valores.nueva.funcion}
                onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, funcion: e.target.value, carga: "" } }))}
              >
                {alcance.funciones.map((f) => (
                  <option key={f} value={f}>
                    {NOMBRES_FUNCION[f as FuncionConocida] ?? f}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="GPIO">
              <select
                id="composicion-nueva-pin"
                name="nueva_pin"
                value={valores.nueva.pin === null ? "" : String(valores.nueva.pin)}
                onChange={(e) =>
                  setValores((v) => ({ ...v, nueva: { ...v.nueva, pin: e.target.value === "" ? null : Number(e.target.value) } }))
                }
              >
                <OpcionesPin pines={elegibles(valores.nueva.pin)} vacia="Elige un GPIO" />
              </select>
            </Campo>
            <Campo etiqueta="Carga">
              <select
                id="composicion-nueva-carga"
                name="nueva_carga"
                value={valores.nueva.carga}
                onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, carga: e.target.value } }))}
              >
                <option value="">Sin decir</option>
                {cargasDeFuncion(valores.nueva.funcion).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo
              etiqueta="Qué la conmuta"
              extra={<input type="hidden" name="nueva_conmutador" value={valores.nueva.conmutador} />}
            >
              <select
                id="composicion-nueva-pieza"
                name="nueva_pieza"
                value={valores.nueva.opcion}
                onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, ...elegirOpcion(v.nueva, e.target.value) } }))}
              >
                {opcionesDe(NUEVA_VACIA).map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.texto}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          {valores.nueva.funcion === "rellenado" ? (
            <p className={alcance.depositoSensor === false ? "error" : "ayuda"} data-bomba-flotador>
              La bomba de rellenado se para con el flotador del depósito: la estación no la deja montar sin él
              {alcance.depositoSensor === false ? ", y esta caja no lo tiene activado" : ""}. Actívalo antes en{" "}
              {rutaInstalacion ? <Link href={rutaInstalacion}>Instalación</Link> : "Instalación"} («El depósito lleva sensor de
              nivel (flotador)»). Como mucho una bomba por caja.
            </p>
          ) : null}
          <div className="casilla">
            <input
              id="composicion-nueva-bajo"
              type="checkbox"
              name="nueva_bajo"
              checked={valores.nueva.activoBajo}
              onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, activoBajo: e.target.checked } }))}
            />
            <label htmlFor="composicion-nueva-bajo">Se activa a nivel bajo</label>
          </div>
        </fieldset>
      ) : null}

      {errores.length > 0 ? (
        <Aviso tono="peligro" id="composicion-errores" role="alert" data-errores-composicion>
          <ul>
          {errores.map((e) => (
            <li key={`${e.campo}:${e.motivo}`}>{textoDetalle(e)}</li>
          ))}
        </ul>
        </Aviso>
      ) : null}

      {modificado && cambiaPlaca ? (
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
            <Campo
              etiqueta="Contraseña de actualización de la estación"
              ayuda="La que se puso en el portal de configuración de la caja. La web no la guarda."
            >
              <input
                id="composicion-clave"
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

      <div className="fila">
        <Boton type="submit" disabled={enviando || !modificado || errores.length > 0 || (cambiaPlaca && !confirmado)}>
          {enviando ? "Guardando…" : cambiaPlaca || !modificado ? "Guardar y reiniciar la estación" : "Guardar"}
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </Boton>
        <span className="ayuda">
          {!modificado
            ? "El formulario muestra lo declarado en la estación."
            : errores.length > 0
              ? "Corrige lo que la estación no aceptaría."
              : cambiaPlaca
                ? confirmado
                  ? "Al guardar, la estación se reinicia y deja de responder unos segundos."
                  : "Marca la casilla de confirmación para poder guardar."
                : "Solo cambian las piezas: la estación no se reinicia."}
        </span>
      </div>

      <MensajeResultado resultado={resultado}>
        {resultado?.ok && resultado.cambiadas?.length ? (
          <p className="fila hueco-2" data-probar-tras-composicion>
            Prueba lo cambiado:{" "}
            {resultado.cambiadas.map((id, i) => (
              <span key={id}>
                {i > 0 ? " · " : ""}
                <Link href={enlacePrueba(id)} data-probar-salida={id}>
                  {nombreSalida(id)}
                </Link>
              </span>
            ))}
          </p>
        ) : resultado?.ok && resultado.reinicio ? (
          <p className="fila hueco-2" data-probar-tras-composicion>
            <Link href={enlaceCon(rutaSeccion(estacionId, "salidas"), {}, "salidas")}>Probar las salidas (toca cada una en «Salidas»)</Link>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
