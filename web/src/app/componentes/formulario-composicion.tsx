"use client";

// El formulario de la subsección «Placa y composición» de una estación (`PUT /api/composicion`):
// por salida, la carga del catálogo, qué la conmuta y su polaridad y, con las capacidades
// `composicion_pines` y `salidas_extra`, su pin, su pulso, si está montada y quitarla; los
// pines de los sensores; y una salida nueva. Con la capacidad `piezas_ausentes`, además, si la
// caja lleva cada una de las cuatro salidas de siempre (el calentador incluido: es el mismo
// dato que `calentador_instalado` de los ajustes, y con esa capacidad se declara solo aquí) y
// el sensor de CO₂; una de siempre que no está no enseña sus campos ni ocupa su GPIO. Sin esa
// capacidad el formulario es el de antes. Con `luz_regulable`, además, si se regula por PWM cada
// ventilador y cada luz con MOSFET y si la luz calienta la caja. Valida como el firmware antes de enviar. Lo que
// cambia en la placa pide confirmar y la contraseña de actualización y reinicia la estación;
// las piezas solas no.
//
// Cada salida va plegada en su `<details>` (`Plegable`), con un resumen de lo que tiene; sale
// abierta la que no tiene declarado qué la conmuta, tiene un error, cambios sin aplicar o se va
// a quitar. Un campo dentro de un `<details>` cerrado se envía igual: plegar no cambia qué se
// manda. Si el servidor devuelve un error de una salida, se abre y su campo recibe el foco.

import { FRIO_MINIMO_ENCENDIDO_S, FRIO_REPOSO_COMPRESOR_S, type AparatoFrio } from "@/lib/api-estacion/frio";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "./enlace";
import { VENTILADOR_POTENCIA_MAXIMA_PCT } from "@/lib/api-estacion/ajustes";
import {
  MAX_PWM,
  MAX_SALIDAS,
  NOMBRES_CONMUTADOR,
  PIN_SENAL_ARRANQUE,
  admitePwm,
  cambioDeModelo,
  idSalidaValido,
  modeloDeEstacion,
  salidasConPwm,
  type AlcanceComposicion,
} from "@/lib/api-estacion/composicion";
import {
  AVISO_BME280,
  CLIMA_2_DE_FABRICA,
  MODELOS_CLIMA,
  MODELOS_CLIMA_2,
  NOMBRES_SITIO_CLIMA,
  SITIOS_CLIMA,
  nombreModelo,
  textoDireccionesClima,
  type ModeloClima,
  type ModeloClima2,
  type SitioClima,
} from "@/lib/api-estacion/modelos-sensor";
import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import { NOMBRES_FUNCION, nombreSalida, nombreSondaSuelo, type ComposicionEstacion, type DetalleError, type FuncionConocida } from "@/lib/api-estacion/tipos";
import { cargasDeFuncion, piezaCarga, piezaConmutador, textoConsumo, TEXTO_PINES } from "@/lib/componentes/catalogo";
import type { PiezaMontada } from "@/lib/composicion";
import {
  NUEVA_VACIA,
  elegirOpcion,
  erroresDeValores,
  modeloDeValores,
  montaCo2,
  opcionesDe,
  pinesElegibles,
  pinesElegiblesSuelo,
  salidaAusente,
  salidasSinDeclarar,
  regulacionDe,
  textoDetalle,
  valoresCompletosDesde,
  valoresConRiego,
  type ValorSalidaCompleta,
  type ValoresCompletos,
} from "@/lib/composicion-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { anclaSalida } from "@/lib/menu-salida";
import { enlaceCon } from "@/lib/vista";
import { cambiarComposicion, type EstadoAccionComposicion } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { useBaseEditable } from "./usar-base-editable";
import { BarraAplicar } from "./barra-aplicar";
import { Campo, CampoCasilla } from "./campo";
import { Aviso } from "./aviso";
import { AvisoSeguridadCo2 } from "./aviso-co2";
import { Chip } from "./chip";
import { Plegable } from "./plegable";
import { useAccionFormulario } from "./usar-accion-formulario";
import { DATOS_TIPO_LUZ, TIPOS_LUZ, idDeTipoLuz, tipoDeLuz, type TipoLuz } from "@/lib/tipos-luz";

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

/**
 * Las salidas con un error que ha devuelto el servidor, en orden, con el `id` del campo que
 * recibe el foco: el del pin, el del pulso o, si no, el de «Qué la conmuta».
 */
export function salidasConError(detalles: readonly DetalleError[] | undefined): { id: string; campo: string }[] {
  const vistas = new Map<string, string>();
  for (const d of detalles ?? []) {
    const m = /^salidas\.([^.]+)(?:\.(.+))?$/.exec(d.campo);
    if (!m || vistas.has(m[1])) continue;
    const id = m[1];
    vistas.set(id, m[2] === "pin" ? `composicion-pin-${id}` : m[2] === "pin_pulso" ? `composicion-pulso-${id}` : `composicion-${id}`);
  }
  return [...vistas].map(([id, campo]) => ({ id, campo }));
}

/** La primera letra en minúscula, para seguir una frase («tira LED de 5 V»). */
const enFrase = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** Qué recibe la salida con lo elegido: PWM, o todo o nada y por qué. Vacío si su función nunca se regula. */
function textoPwm(funcion: string, pwm: boolean, pide: boolean, regulables: boolean): string {
  const { regulable, deFabrica } = regulacionDe(funcion);
  if (!regulable || (!regulables && !deFabrica)) return "";
  const aTope = funcion === "luz" ? "va siempre al 100 %, sin brillo ni rampa" : "gira al 100 %";
  if (!pwm) return ` No se regula por PWM: ${aTope}.`;
  return pide ? " Se regula por PWM." : ` Se podría regular por PWM, pero no se le ha pedido: ${aTope}.`;
}

/** Qué aparato de frío es (capacidad `frio`): con compresor, la placa le deja sus mínimos apagado y encendido. */
function SelectorAparato({ id, nombre, valor, cambiar }: { id: string; nombre: string; valor: AparatoFrio; cambiar: (v: AparatoFrio) => void }) {
  return (
    <Campo
      etiqueta="Tipo de aparato"
      extra={
        <small className="ayuda" data-ayuda-aparato>
          {valor === "compresor"
            ? `Pasa siempre ${FRIO_REPOSO_COMPRESOR_S / 60} min apagado antes de volver a arrancar, y no para antes de ${FRIO_MINIMO_ENCENDIDO_S / 60}. Ante la duda, déjalo así.`
            : "Sin esos mínimos. Solo para los que no llevan compresor: con uno, los arranques seguidos lo estropean."}
        </small>
      }
    >
      <select id={id} name={nombre} value={valor} onChange={(e) => cambiar(e.target.value === "otro" ? "otro" : "compresor")}>
        <option value="compresor">Con compresor (nevera, enfriador, aire portátil)</option>
        <option value="otro">Sin compresor (Peltier, evaporativo)</option>
      </select>
    </Campo>
  );
}

/**
 * Lo que una salida regulable declara con la capacidad `luz_regulable`: si pide uno de los
 * canales PWM (solo se ofrece con un MOSFET activo a nivel alto; con otro conmutador se manda lo
 * que hubiera, sin tocarlo) y, en una luz, si calienta la caja.
 */
function CasillasRegulacion({
  funcion,
  pwm,
  pidePwm,
  calienta,
  id,
  nombre,
  canales,
  cambiar,
}: {
  funcion: string;
  /** El conmutador elegido admite PWM. */
  pwm: boolean;
  pidePwm: boolean;
  calienta: boolean;
  /** Final de los `id` de sus campos. */
  id: string;
  /** El `name` de cada campo, desde el de la API. */
  nombre: (campo: "pide_pwm" | "calienta") => string;
  /** Cuántas salidas se regulan con lo editado. */
  canales: number;
  cambiar: (cambio: { pidePwm?: boolean; calienta?: boolean }) => void;
}) {
  if (!regulacionDe(funcion).regulable) return null;
  return (
    <>
      <input type="hidden" name={`hay_${nombre("pide_pwm")}`} value="1" />
      {pwm ? (
        <CampoCasilla
          etiqueta={funcion === "luz" ? "Regular el brillo por PWM" : "Regular la potencia por PWM"}
          ayuda={`La placa regula ${MAX_PWM} salidas como mucho; con lo elegido, ${canales}. ${
            funcion === "luz"
              ? "Solo con una tira o un driver que admita PWM a 25 kHz en su alimentación o en su entrada de regulación."
              : "Sin marcar, gira al 100 %."
          }`}
        >
          <input
            id={`composicion-pwm-${id}`}
            type="checkbox"
            name={nombre("pide_pwm")}
            checked={pidePwm}
            onChange={(e) => cambiar({ pidePwm: e.target.checked })}
          />
        </CampoCasilla>
      ) : pidePwm ? (
        <input type="hidden" name={nombre("pide_pwm")} value="1" />
      ) : null}
      {funcion === "luz" ? (
        <CampoCasilla
          etiqueta="Es un foco que calienta la caja"
          ayuda="Marcado, se apaga también si el SHT45 deja de medir. Cualquier luz se apaga sola si la caja pasa de la temperatura de corte."
          extra={<input type="hidden" name={`hay_${nombre("calienta")}`} value="1" />}
        >
          <input
            id={`composicion-calienta-${id}`}
            type="checkbox"
            name={nombre("calienta")}
            checked={calienta}
            onChange={(e) => cambiar({ calienta: e.target.checked })}
          />
        </CampoCasilla>
      ) : null}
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
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionComposicion>(cambiarComposicion, { casillasControladas: true });
  const [confirmado, setConfirmado] = useState(false);
  const [aceptaCo2, setAceptaCo2] = useState(false);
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
    {
      valoresDe,
      iguales,
      alConfirmar: () => {
        setConfirmado(false);
        setAceptaCo2(false);
      },
    },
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

  // Lo que la persona ha abierto o plegado a mano, por salida; sin elegir, cada una sale abierta
  // o plegada según lo que tenga (`debeAbrirse`). Cada respuesta del servidor y «Deshacer
  // cambios» lo olvidan; un error del servidor abre su salida y enfoca su campo.
  const [eleccion, setEleccion] = useState<Record<string, boolean>>({});
  const [porEnfocar, setPorEnfocar] = useState<{ campo: string; salida: string; marca: number } | null>(null);
  const [marcaVista, setMarcaVista] = useState(marca);
  if (marca !== marcaVista) {
    setMarcaVista(marca);
    const conError = resultado && !resultado.ok ? salidasConError(resultado.detalles) : [];
    setEleccion(Object.fromEntries(conError.map((e) => [e.id, true])));
    if (conError.length > 0 && marca !== undefined) setPorEnfocar({ campo: conError[0].campo, salida: conError[0].id, marca });
  }
  useEffect(() => {
    if (!porEnfocar) return;
    const ficha = formulario.current?.querySelector<HTMLDetailsElement>(`[data-salida-composicion="${porEnfocar.salida}"]`);
    if (ficha) ficha.open = true;
    const campo = document.getElementById(porEnfocar.campo);
    const destino = campo instanceof HTMLElement && !(campo as HTMLInputElement).disabled ? campo : ficha?.querySelector("summary");
    destino?.focus();
    destino?.scrollIntoView({ block: "center" });
  }, [porEnfocar]);

  const actual = modeloDeEstacion(base.composicion);
  const errores = erroresDeValores(actual, valores, alcance);
  const cambiaPlaca = cambioDeModelo(actual, modeloDeValores(valores)) !== null;
  const conAvisoCo2 = montaCo2(actual, modeloDeValores(valores));
  const sinDeclarar = salidasSinDeclarar(base.composicion);
  const ventilador = base.composicion.salidas.ventilador;
  const ventiladorConPwm = ventilador.conmutador === "mosfet" && ventilador.admite_pwm && ventilador.pide_pwm !== false;
  const canales = salidasConPwm(modeloDeValores(valores)).length;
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
        {/* Los avisos, uno al lado de otro en un monitor ancho (componentes/composicion.css). */}
        <div className="avisos-composicion">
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
        </div>
        <div className="salidas-composicion">
          {valores.salidas.map((v) => {
            const guardado = valoresBase.salidas.find((s) => s.id === v.id);
            const pieza = piezaConmutador(v.opcion);
            const carga = piezaCarga(v.carga);
            const cambiada = !guardado || JSON.stringify(guardado) !== JSON.stringify(v);
            const pwm = admitePwm(v.conmutador, v.activoBajo);
            const nombre = nombreSalida(v.id);
            const funcion = NOMBRES_FUNCION[v.funcion as FuncionConocida] ?? v.funcion;
            const cargas = cargasDeFuncion(v.funcion);
            const fallos = errorDe(`salidas.${v.id}`);
            const sinDeclararla = v.conmutador === "sin_declarar" && v.instalada;
            // Una de las de siempre que la caja no lleva: solo su casilla, sin lo demás.
            const ausente = salidaAusente(valores, v);
            const debeAbrirse = sinDeclararla || fallos.length > 0 || cambiada || v.quitar;
            // Con un error de la validación siempre abierta: el error está dentro.
            const abierta = fallos.length > 0 || (eleccion[v.id] ?? debeAbrirse);
            // Lo que se ve plegada: nombre, pin, función (las añadidas), qué la conmuta y la carga.
            const partes: ReactNode[] = ausente ? ["la caja no la lleva"] : [`GPIO ${v.pin}`];
            if (!ausente) {
              if (!v.fija && enFrase(funcion) !== enFrase(nombre)) partes.push(enFrase(funcion));
              partes.push(
                sinDeclararla ? (
                  <Chip tono="aviso" data-chip-sin-declarar>
                    sin declarar
                  </Chip>
                ) : (
                  NOMBRES_CONMUTADOR[v.conmutador]
                ),
              );
              if (carga) partes.push(enFrase(carga.nombre));
              if (!v.instalada) partes.push("sin instalar");
            }
            return (
              <Plegable
                key={v.id}
                forma="titulo"
                abierto={abierta}
                onToggle={(e) => {
                  const abiertaAhora = e.currentTarget.open;
                  setEleccion((previa) => (previa[v.id] === abiertaAhora ? previa : { ...previa, [v.id]: abiertaAhora }));
                }}
                className={`salida-composicion${cambiada ? " cambiado" : ""}${v.quitar ? " quitada" : ""}`}
                data-salida-composicion={v.id}
                data-conmutador={v.conmutador}
                data-cambiada={cambiada || undefined}
                data-ausente={ausente || undefined}
                propsResumen={{ id: `composicion-titulo-${v.id}` }}
                resumen={
                  <span className="resumen-salida-composicion" data-resumen-salida={v.id}>
                    <span className="titulo-salida-composicion">{nombre}</span>
                    {partes.map((p, i) => (
                      <span key={i}>
                        {" · "}
                        {p}
                      </span>
                    ))}
                    {v.quitar || cambiada ? " " : null}
                    {v.quitar ? (
                      <Chip tono="peligro">se quita</Chip>
                    ) : cambiada ? (
                      <Chip tono="aviso">sin aplicar</Chip>
                    ) : null}
                    {fallos.length ? " " : null}
                    {fallos.length ? <Chip tono="peligro">con un error</Chip> : null}
                  </span>
                }
              >
                <div className="cuerpo-salida-composicion">
                  {valores.ausentes && v.fija ? (
                    <CampoCasilla
                      etiqueta="La caja lleva esta salida"
                      ayuda={
                        v.id === "calentador"
                          ? "Sin marcar no se enciende nunca, ni en una prueba ni a mano, no da fallo y su GPIO queda libre para otra salida. Es lo que antes se decía en «Instalación» con «Esta caja lleva calentador»."
                          : "Sin marcar no se enciende nunca, ni en una prueba ni a mano, no da fallo y su GPIO queda libre para otra salida."
                      }
                      extra={<input type="hidden" name={`hay_instalada_${v.id}`} value="1" />}
                    >
                      <input
                        id={`composicion-instalada-${v.id}`}
                        type="checkbox"
                        name={`instalada_${v.id}`}
                        checked={v.instalada}
                        onChange={(e) => cambiar(v.id, { instalada: e.target.checked })}
                      />
                    </CampoCasilla>
                  ) : null}
                  {ausente ? (
                    <p className="ayuda" data-salida-ausente={v.id}>
                      La caja no lleva {enFrase(nombre)}: la placa no toca su pin. Si la vuelves a marcar tomará el GPIO{" "}
                      {v.pin}, o el que elijas si ese ya lo usa otra cosa.
                    </p>
                  ) : (
                    <>
                      <Campo
                        etiqueta="Qué la conmuta"
                        ayuda={
                          <>
                            {pieza
                              ? `${pieza.resumen}. ${pieza.bornes}. ${pieza.alimentacion}.`
                              : v.conmutador === "sin_declarar"
                                ? "Sin declarar: va todo o nada y no se regula por PWM."
                                : `${NOMBRES_CONMUTADOR[v.conmutador]}.`}
                            {textoPwm(v.funcion, pwm, v.pidePwm, alcance.regulables === true)}
                          </>
                        }
                        extra={
                          <>
                            <input type="hidden" name={`conmutador_${v.id}`} value={v.conmutador} />
                            {pieza && pieza.notas.length > 0 ? (
                              <ul className="notas-pieza ayuda">
                                <li>{pieza.notas[0]}</li>
                              </ul>
                            ) : null}
                            {pieza && pieza.notas.length > 1 ? (
                              <Plegable forma="discreto" resumen="Cómo se conecta" data-como-se-conecta={v.id}>
                                <ul className="notas-pieza ayuda">
                                  {pieza.notas.slice(1).map((n) => (
                                    <li key={n}>{n}</li>
                                  ))}
                                </ul>
                              </Plegable>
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
                      <CampoCasilla etiqueta="Se activa a nivel bajo">
                        <input
                          id={`composicion-bajo-${v.id}`}
                          type="checkbox"
                          name={`bajo_${v.id}`}
                          checked={v.activoBajo}
                          disabled={v.quitar}
                          onChange={(e) => cambiar(v.id, { activoBajo: e.target.checked })}
                        />
                      </CampoCasilla>
                      {alcance.regulables && !v.quitar ? (
                        <CasillasRegulacion
                          funcion={v.funcion}
                          pwm={pwm}
                          pidePwm={v.pidePwm}
                          calienta={v.calienta}
                          id={v.id}
                          nombre={(campo) => `${campo}_${v.id}`}
                          canales={canales}
                          cambiar={(cambio) => cambiar(v.id, cambio)}
                        />
                      ) : null}
                      {v.funcion === "frio" && !v.quitar ? (
                        <SelectorAparato
                          id={`composicion-aparato-${v.id}`}
                          nombre={`aparato_${v.id}`}
                          valor={v.aparato}
                          cambiar={(aparato) => cambiar(v.id, { aparato })}
                        />
                      ) : null}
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
                    </>
                  )}
                  {alcance.extras && !v.fija ? (
                    <div className="fila">
                      <CampoCasilla etiqueta="Montada (sin marcar no se enciende nunca)">
                        <input
                          id={`composicion-instalada-${v.id}`}
                          type="checkbox"
                          name={`instalada_${v.id}`}
                          checked={v.instalada}
                          disabled={v.quitar}
                          onChange={(e) => cambiar(v.id, { instalada: e.target.checked })}
                        />
                      </CampoCasilla>
                      <CampoCasilla etiqueta="Quitar esta salida">
                        <input
                          id={`composicion-quitar-${v.id}`}
                          type="checkbox"
                          name={`quitar_${v.id}`}
                          checked={v.quitar}
                          onChange={(e) => cambiar(v.id, { quitar: e.target.checked })}
                        />
                      </CampoCasilla>
                    </div>
                  ) : null}
                  {fallos.length ? (
                    <small className="error" id={`composicion-error-${v.id}`} data-error-salida={v.id}>
                      {fallos.map((f) => f.motivo).join(" · ")}
                    </small>
                  ) : null}
                </div>
              </Plegable>
            );
          })}
        </div>
      </fieldset>

      {valores.modeloClima || valores.clima2 ? (
        <fieldset data-modelos-sensor>
          <legend>Modelo de los sensores</legend>
          {valores.modeloClima ? (
          <>
          <div className="campos">
            <Campo
              etiqueta="Sensor de temperatura y humedad"
              className={errorDe("sensores.sht45.modelo").length ? "invalido" : undefined}
            >
              <select
                id="composicion-modelo-clima"
                name="modelo_clima"
                value={valores.modeloClima}
                onChange={(e) => setValores((v) => ({ ...v, modeloClima: e.target.value as ModeloClima }))}
                aria-invalid={errorDe("sensores.sht45.modelo").length > 0 || undefined}
                aria-describedby={errorDe("sensores.sht45.modelo").length ? "composicion-errores" : "composicion-ayuda-clima"}
              >
                {MODELOS_CLIMA.map((m) => (
                  <option key={m} value={m}>
                    {nombreModelo(m, "sht45")} (I²C {textoDireccionesClima(m)})
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <p className="ayuda" id="composicion-ayuda-clima" data-ayuda-clima>
            Declara el modelo que has montado: la placa no lo adivina, porque el SHT31 y el SHT45 usan la misma dirección.
            Con otro modelo del declarado no hay lecturas, y la niebla y el calor quedan apagados.
          </p>
          {valores.modeloClima === "bme280" ? (
            <Aviso tono="aviso" como="p" role="note" data-aviso-bme280>
              {AVISO_BME280}
            </Aviso>
          ) : null}
          </>
          ) : null}
          {valores.clima2 ? (
            <>
              <div className="campos" data-clima-2>
                <Campo
                  etiqueta="Segundo sensor de temperatura y humedad"
                  className={errorDe("sensores.clima_2").length ? "invalido" : undefined}
                  error={errorDe("sensores.clima_2").length ? errorDe("sensores.clima_2").map((e) => e.motivo).join(" · ") : undefined}
                >
                  <select
                    id="composicion-clima-2-modelo"
                    name="clima_2_modelo"
                    value={valores.clima2.instalado ? valores.clima2.modelo : ""}
                    onChange={(e) =>
                      setValores((v) => {
                        const antes = v.clima2 ?? CLIMA_2_DE_FABRICA;
                        return {
                          ...v,
                          clima2: e.target.value === "" ? { ...antes, instalado: false } : { ...antes, instalado: true, modelo: e.target.value as ModeloClima2 },
                        };
                      })
                    }
                    aria-invalid={errorDe("sensores.clima_2").length > 0 || undefined}
                    aria-describedby={errorDe("sensores.clima_2").length ? undefined : "composicion-ayuda-clima-2"}
                  >
                    <option value="">No lleva</option>
                    {MODELOS_CLIMA_2.map((m) => (
                      <option key={m} value={m}>
                        {m === "sht31" ? "SHT31 (0x45, ADDR a 3V3)" : "BME280 (0x76 o 0x77)"}
                      </option>
                    ))}
                  </select>
                </Campo>
                {valores.clima2.instalado ? (
                  <Campo etiqueta="Dónde está">
                    <select
                      id="composicion-clima-2-sitio"
                      name="clima_2_sitio"
                      value={valores.clima2.sitio}
                      onChange={(e) => setValores((v) => (v.clima2 ? { ...v, clima2: { ...v.clima2, sitio: e.target.value as SitioClima } } : v))}
                    >
                      {SITIOS_CLIMA.map((s) => (
                        <option key={s} value={s}>
                          {NOMBRES_SITIO_CLIMA[s]}
                        </option>
                      ))}
                    </select>
                  </Campo>
                ) : null}
              </div>
              <p className="ayuda" id="composicion-ayuda-clima-2" data-ayuda-clima-2>
                Opcional, y solo informa: la caja regula siempre con el sensor principal, y que el segundo falle o diga
                otra cosa no enciende ni apaga nada. En la caja, junto al principal, sirve para contrastarlo: la web avisa
                si los dos dejan de coincidir de forma sostenida. Fuera de la caja mide el aire de la habitación. El SHT31
                de segundo lleva su pin ADDR unido a 3V3, para contestar en la 0x45; va en el mismo bus I²C, sin gastar
                ningún pin.
              </p>
            </>
          ) : null}
        </fieldset>
      ) : null}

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
            {valores.suelo
              ? IDS_SONDAS_SUELO.map((id) => {
                  const campo = `sensores.${id}.pin`;
                  const pin = valores.suelo![id];
                  return (
                    <Campo key={id} etiqueta={nombreSondaSuelo(id)} className={errorDe(campo).length ? "invalido" : undefined}>
                      <select
                        id={`composicion-pin-${id}`}
                        name={`pin_${id}`}
                        value={pin === null ? "" : String(pin)}
                        onChange={(e) =>
                          setValores((v) => ({ ...v, suelo: { ...v.suelo!, [id]: e.target.value === "" ? null : Number(e.target.value) } }))
                        }
                        aria-invalid={errorDe(campo).length > 0 || undefined}
                        aria-describedby={errorDe(campo).length ? "composicion-errores" : undefined}
                      >
                        <OpcionesPin pines={pinesElegiblesSuelo(pin, valores)} vacia="No la lleva" />
                      </select>
                    </Campo>
                  );
                })
              : null}
            {valores.bandeja !== undefined ? (
              <Campo etiqueta="Flotador de la bandeja del riego" className={errorDe("sensores.bandeja.pin").length ? "invalido" : undefined}>
                <select
                  id="composicion-pin-bandeja"
                  name="pin_bandeja"
                  value={valores.bandeja === null ? "" : String(valores.bandeja)}
                  onChange={(e) => setValores((v) => ({ ...v, bandeja: e.target.value === "" ? null : Number(e.target.value) }))}
                  aria-invalid={errorDe("sensores.bandeja.pin").length > 0 || undefined}
                  aria-describedby={errorDe("sensores.bandeja.pin").length ? "composicion-errores" : undefined}
                >
                  <OpcionesPin pines={elegibles(valores.bandeja)} vacia="No lo lleva" />
                </select>
              </Campo>
            ) : null}
          </div>
          {valores.bandeja !== undefined && valores.bandeja !== null ? (
            <p className="ayuda" data-ayuda-bandeja>
              El flotador de la bandeja cierra con la bandeja seca y abre con agua, al revés que el del depósito: con agua, o
              con el cable suelto, la caja no riega.
            </p>
          ) : null}
          {valores.bandeja === null && valoresConRiego(valores) ? (
            <Aviso tono="aviso" como="p" role="note" data-sin-bandeja>
              La bomba de riego no tiene flotador en la bandeja: es opcional, pero sin él la caja no se entera si el agua
              rebosa la maceta. Los topes de tiempo siguen limitando lo que puede echar.
            </Aviso>
          ) : null}
          {valores.suelo ? (
            <p className="ayuda" data-ayuda-suelo>
              Las sondas de humedad del suelo son analógicas: solo valen los GPIO 32 a 36 y el 39. Al poner una, calíbrala en
              «Mantenimiento».
            </p>
          ) : null}
          {valores.ausentes ? (
            <CampoCasilla
              etiqueta="La caja lleva sensor de CO₂ (SCD40)"
              estado={valores.scd40 !== valoresBase.scd40 ? "cambiado" : undefined}
              ayuda="Sin marcar, la caja no mide el CO₂: no da fallo por no tenerlo, no se puede calibrar y el ventilador solo hace la renovación periódica. El sensor de temperatura y humedad es obligatorio. El SCD41 cuenta como SCD40: la placa lo identifica sola."
              extra={<input type="hidden" name="hay_scd40" value="1" />}
            >
              <input
                id="composicion-scd40"
                type="checkbox"
                name="scd40_instalado"
                checked={valores.scd40}
                onChange={(e) => setValores((v) => ({ ...v, scd40: e.target.checked }))}
              />
            </CampoCasilla>
          ) : null}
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
                onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, funcion: e.target.value, carga: "", pidePwm: null, calienta: false, aparato: "compresor" } }))}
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
          {valores.nueva.funcion === "luz" ? (
            <Campo
              etiqueta="Color de la luz"
              ayuda="Pone el id, y con él la web la distingue en el dibujo de la caja, en su uso y en los perfiles. Una salida por color: se añaden de una en una."
            >
              <select
                id="composicion-nueva-tipo-luz"
                value={tipoDeLuz(valores.nueva.id) ?? ""}
                onChange={(e) =>
                  setValores((v) => {
                    const tipo = (e.target.value || null) as TipoLuz | null;
                    return { ...v, nueva: { ...v.nueva, id: idDeTipoLuz(tipo, v.salidas.map((s) => s.id)), ...(tipo ? { pidePwm: true } : {}) } };
                  })
                }
              >
                <option value="">Blanca, o sin distinguir</option>
                {TIPOS_LUZ.map((t) => (
                  <option key={t} value={t}>
                    {DATOS_TIPO_LUZ[t].corto} ({DATOS_TIPO_LUZ[t].emite})
                  </option>
                ))}
              </select>
            </Campo>
          ) : null}
          {valores.nueva.funcion === "rellenado" ? (
            <p className={alcance.depositoSensor === false ? "error" : "ayuda"} data-bomba-flotador>
              La bomba de rellenado se para con el flotador del depósito: la estación no la deja montar sin él
              {alcance.depositoSensor === false ? ", y esta caja no lo tiene activado" : ""}. Actívalo antes en{" "}
              {rutaInstalacion ? <Link href={rutaInstalacion}>Instalación</Link> : "Instalación"} («El depósito lleva sensor de
              nivel (flotador)»). Como mucho una bomba por caja.
            </p>
          ) : null}
          {valores.nueva.funcion === "riego" ? (
            <p className="ayuda" data-bomba-riego>
              Se añade apagada: el modo, la dosis y los límites se ponen después en «Configuración». Lleva válvula
              antirretorno y corte de sifón en el tubo, y bandeja bajo la maceta. Como mucho una bomba de riego por caja. Antes de
              volver a un firmware anterior al 0.37.0, quítala: uno anterior no entiende la composición y deja sin conectar todas
              las salidas añadidas.
            </p>
          ) : null}
          {valores.nueva.funcion === "secado" ? (
            <p className="ayuda" data-ayuda-secado>
              Seca cuando la humedad pasa de la «humedad máxima» de las consignas: sin ella no enciende. Va por un relé o por un
              enchufe con relé, con su propia alimentación, nunca desde la placa. Como mucho un deshumidificador por caja.
            </p>
          ) : null}
          {valores.nueva.funcion === "frio" ? (
            <>
              <SelectorAparato
                id="composicion-nueva-aparato"
                nombre="nueva_aparato"
                valor={valores.nueva.aparato}
                cambiar={(aparato) => setValores((v) => ({ ...v, nueva: { ...v.nueva, aparato } }))}
              />
              <p className="ayuda" data-ayuda-frio>
                Enfría cuando la temperatura pasa de la «temperatura máxima» de las consignas: sin ella no enciende. Un
                compresor va por un contactor o un enchufe con relé para motores, con su propia alimentación, nunca desde la
                placa. Al enfriar condensa agua: ponle un desagüe. Como mucho un aparato de frío por caja.
              </p>
            </>
          ) : null}
          {valores.nueva.funcion === "co2" ? (
            <p className="ayuda" data-ayuda-co2>
              Una electroválvula <strong>normalmente cerrada</strong> tras el regulador de la botella, con antirretorno. Dosifica
              por debajo del «CO₂ mínimo» de las consignas: sin él no se abre. La caja tiene que llevar extracción. Como mucho una
              válvula de CO₂ por caja.
            </p>
          ) : null}
          <CampoCasilla etiqueta="Se activa a nivel bajo">
            <input
              id="composicion-nueva-bajo"
              type="checkbox"
              name="nueva_bajo"
              checked={valores.nueva.activoBajo}
              onChange={(e) => setValores((v) => ({ ...v, nueva: { ...v.nueva, activoBajo: e.target.checked } }))}
            />
          </CampoCasilla>
          {alcance.regulables ? (
            <CasillasRegulacion
              funcion={valores.nueva.funcion}
              pwm={admitePwm(valores.nueva.conmutador, valores.nueva.activoBajo)}
              pidePwm={valores.nueva.pidePwm ?? regulacionDe(valores.nueva.funcion).deFabrica}
              calienta={valores.nueva.calienta}
              id="nueva"
              nombre={(campo) => `nueva_${campo}`}
              canales={canales}
              cambiar={(cambio) => setValores((v) => ({ ...v, nueva: { ...v.nueva, ...cambio } }))}
            />
          ) : null}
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

      {modificado && conAvisoCo2 ? <AvisoSeguridadCo2 id="composicion-acepta-co2" aceptado={aceptaCo2} cambiar={setAceptaCo2} /> : null}

      {modificado && cambiaPlaca ? (
        <>
          <CampoCasilla etiqueta="He comprobado lo montado en cada salida y las cargas con relé van al borne NO">
            <input
              id="composicion-confirmar"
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

      <BarraAplicar
        enviando={enviando}
        modificado={modificado}
        errores={errores.length > 0}
        bloqueado={cambiaPlaca && (!confirmado || (conAvisoCo2 && !aceptaCo2))}
        texto={cambiaPlaca || !modificado ? "Guardar y reiniciar la estación" : "Guardar"}
        textoOcupado="Guardando…"
        motivo={
          cambiaPlaca
            ? conAvisoCo2 && !aceptaCo2
              ? "Acepta el aviso de seguridad del CO₂ para poder guardar."
              : confirmado
              ? "Al guardar, la estación se reinicia y deja de responder unos segundos."
              : "Marca la casilla de confirmación para poder guardar."
            : "Solo cambian las piezas: la estación no se reinicia."
        }
        deshacer={() => {
          setValores(valoresBase);
          setEleccion({});
        }}
      />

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
