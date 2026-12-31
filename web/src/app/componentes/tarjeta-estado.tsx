import { puntoRocio_c, vpd_kPa } from "@/lib/psicrometria";
import {
  fueraDeServicio,
  aguaMedida,
  humedadSueloMedida,
  luzMedida,
  humedad2Medida,
  temperatura2Medida,
  temperaturaSustrato,
  type Consignas,
  type Diagnostico,
  type EstadoEstacion,
  type FuncionesEstacion,
} from "@/lib/api-estacion/tipos";
import { textoMotivo } from "@/lib/arranques";
import { duracion } from "@/lib/duracion";
import { formatearMs } from "@/lib/fechas";
import type { ReactNode } from "react";
import { IDS_SONDAS_AGUA } from "@/lib/api-estacion/agua";
import { textoFranja, type FranjaAgua } from "@/lib/franja-agua";
import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import { resumenManual, salidasEnManual } from "@/lib/api-estacion/manual";
import { contextoDe, type ContextoExplicacion, ordenarSalidas, type RafagaNiebla } from "@/lib/explicacion";
import type { PuntoHistorico } from "@/lib/historico";
import { tendencia, type EscalaFranja } from "@/lib/medida";
import type { LuzDelDia, LuzMedidaDias } from "@/lib/luz-medida";
import { MEDIDAS_TARJETA, REGISTRO_MAGNITUDES, type MedidaTarjeta } from "@/lib/magnitudes";
import { medidasDeLaCaja } from "@/lib/piezas-caja";
import type { Magnitud } from "@/lib/portada";
import type { Vista } from "@/lib/vista";
import { Minigrafica, textoMinigrafica } from "./minigrafica";
import { AyudaTermino } from "./ayuda-termino";
import { Aviso } from "./aviso";
import { EstadoActuador, type MenuDeSalida } from "./estado-actuador";
import { GrupoMedidas, Medida, type TamanoMedida } from "./medida";
import { Plegable } from "./plegable";
import { ResumenSalidas, salidasInstaladas } from "./resumen-salidas";

/**
 * Frase del último reinicio para la tarjeta, o `null` si no hay nada que contar: el
 * firmware no manda `diagnostico` (anterior a esa capacidad) o la placa arrancó al
 * darle corriente, que es lo normal.
 */
export function textoReinicio(diagnostico: Diagnostico | undefined): string | null {
  if (!diagnostico || diagnostico.motivo_reinicio === "encendido") return null;
  const motivo = textoMotivo(diagnostico.motivo_reinicio);
  return `Último reinicio: ${motivo}`;
}

/**
 * La serie de las minigráficas: por defecto las últimas 24 h; con `cubo_s` y `periodo`, otra
 * (en «Ahora» de la estación, la última hora, minuto a minuto).
 */
type Historico24h = { puntos: PuntoHistorico[]; desde_s: number; hasta_s: number; cubo_s?: number; periodo?: string };

/** La tendencia de una medida con la serie que ya trae la minigráfica, sin consultas nuevas. */
function tendenciaDe(historico: Historico24h, m: MedidaTarjeta) {
  return tendencia(
    historico.puntos.map((p) => ({ t: p.t, v: p[m.campo] })),
    historico.hasta_s,
    m.magnitud,
  );
}

function MinigraficaMedida({ historico, medida: m }: { historico: Historico24h; medida: MedidaTarjeta }) {
  const serie = historico.puntos.map((p) => ({ t: p.t, v: p[m.campo] }));
  const texto = historico.periodo ? textoMinigrafica(serie, m.unidad, m.decimalesMini, historico.periodo) : null;
  return (
    <Minigrafica
      serie={serie}
      desde_s={historico.desde_s}
      hasta_s={historico.hasta_s}
      unidad={m.unidad}
      decimales={m.decimalesMini}
      minimoRango={m.minimoRango}
      tono={m.tono}
      {...(historico.cubo_s ? { cubo_s: historico.cubo_s } : {})}
      {...(texto ? { texto } : {})}
    />
  );
}

/**
 * El aviso de una tarjeta `caducada` (la caja no responde): de cuándo son las medidas que
 * enseña, para que no se lean como de ahora. «Estas medidas son de las 08:12 (hace 3 h): la
 * caja no responde.»; de otro día, con la fecha. `desde` y `ahora` en milisegundos Unix
 * (`vivo.ultimaRespuesta` del recolector); sin `desde`, sin hora.
 */
export function AvisoMedidasViejas({ desde, ahora, zona }: { desde: number | null; ahora: number; zona: string }) {
  let cuando: ReactNode = "el último estado conocido";
  if (desde !== null) {
    const hora = formatearMs(desde, "hora", zona);
    const mismoDia = formatearMs(desde, "fecha", zona) === formatearMs(ahora, "fecha", zona);
    cuando = (
      <>
        {mismoDia ? "de las " : `del ${formatearMs(desde, "corta", zona)} a las `}
        <time dateTime={new Date(desde).toISOString()}>{hora}</time> (hace {duracion((ahora - desde) / 1000)})
      </>
    );
  }
  return (
    <Aviso tono="aviso" data-medidas-viejas>
      Estas medidas son {cuando}: la caja no responde.
    </Aviso>
  );
}

/**
 * Las tres medidas principales (sin CO₂ si la caja no lleva SCD40), cada una una `Medida`. Con `consignas`, su estado frente a
 * la consigna (en palabra y forma), el indicador de franja y su objetivo; con `historico`
 * (las últimas 24 h de la caché), su minigráfica y su tendencia (frente a media hora antes). Fuera de servicio no se compara con nada:
 * decir «por debajo» de una consigna que nadie persigue confunde.
 */
export function MedidasPrincipales({
  estado,
  consignas,
  historico,
  tamano = "normal",
  escalas,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  historico?: Historico24h;
  tamano?: TamanoMedida;
  /** Las escalas de los indicadores de franja, si no son las de cada caja (las comunes al comparar cajas). */
  escalas?: Partial<Record<Magnitud, EscalaFranja | null>>;
}) {
  const { control } = estado;
  const fuera = fueraDeServicio(estado);
  const medidas = medidasDeLaCaja(MEDIDAS_TARJETA, estado);
  return (
    <GrupoMedidas columnas={medidas.length === 2 ? 2 : 3} tamano={tamano} data-medidas>
      {medidas.map((m) => (
        <Medida
          key={m.magnitud}
          magnitud={m.magnitud}
          titulo={m.titulo}
          valor={control[m.campo]}
          unidad={m.unidad}
          decimales={m.decimales}
          consignas={fuera ? null : consignas}
          tamano={tamano}
          vivo
          escala={escalas?.[m.magnitud]}
          nota={fuera ? "fuera de servicio" : undefined}
          minigrafica={historico ? <MinigraficaMedida historico={historico} medida={m} /> : undefined}
          tendencia={historico ? tendenciaDe(historico, m) : null}
        />
      ))}
    </GrupoMedidas>
  );
}

/**
 * Los grupos de medidas de una caja (las tres principales, el sustrato, las derivadas), juntos:
 * en la misma fila cuando caben, con todas las teselas del mismo ancho, y si no, cada grupo en
 * la suya (`.caja-medidas`, estilos/componentes/medidas.css).
 */
export function MedidasCaja({ children }: { children: ReactNode }) {
  return (
    <div className="caja-medidas" data-medidas-caja>
      {children}
    </div>
  );
}

/** VPD y punto de rocío, derivadas de la temperatura y la humedad: sin una de las dos, la raya de «sin dato». */
export function MedidasDerivadas({ control }: { control: EstadoEstacion["control"] }) {
  return (
    <GrupoMedidas columnas={2} tamano="compacta" className="secundarias">
      <Medida
        magnitud="vpd"
        titulo={
          <>
            VPD
            <AyudaTermino clave="vpd" />
          </>
        }
        valor={vpd_kPa(control.temperatura_c, control.humedad_pct)}
        unidad="kPa"
        decimales={2}
        tamano="compacta"
        vivo
      />
      <Medida
        magnitud="rocio"
        titulo={
          <>
            Punto de rocío
            <AyudaTermino clave="punto-de-rocio" />
          </>
        }
        valor={puntoRocio_c(control.temperatura_c, control.humedad_pct)}
        unidad="°C"
        decimales={1}
        tamano="compacta"
        vivo
      />
    </GrupoMedidas>
  );
}

/**
 * Temperatura del sustrato y cuánto se separa de la del aire, si la caja lleva sonda
 * (`sensores.sustrato`). Solo informa: el control no la usa. Con la sonda caída, la raya de
 * «sin dato» y «sonda sin lectura»; sin sonda, nada.
 */
export function MedidaSustrato({ estado }: { estado: EstadoEstacion }) {
  const sonda = estado.sensores.sustrato;
  if (!sonda) return null;
  const sustrato = temperaturaSustrato(estado);
  const aire = estado.control.temperatura_c;
  const diferencia = sustrato === null || aire === null ? null : sustrato - aire;
  return (
    <GrupoMedidas columnas={2} tamano="compacta" className="secundarias" data-medida-sustrato>
      <Medida magnitud="sustrato" titulo="Sustrato" valor={sustrato} unidad="°C" decimales={1} tamano="compacta" textoSinDatos="sonda sin lectura" />
      <Medida magnitud="sustrato-aire" titulo="Sustrato frente al aire" valor={diferencia} unidad="°C" decimales={1} tamano="compacta" conSigno />
    </GrupoMedidas>
  );
}

/**
 * Lo que mide el segundo sensor de temperatura y humedad, si la caja lo lleva
 * (`sensores.clima_2`). La caja regula con el principal. Dentro de la caja dice además cuánto se
 * separa del principal, que es para lo que está; fuera, que es el aire de fuera y, si la caja lo
 * compara antes de ventilar por un máximo (`aire_exterior`), el agua que lleva y si ventilar serviría.
 * Dentro, si la caja frena con él (`desacuerdo_clima`) y los dos no coinciden, lo dice con lo que frena.
 * Con el sensor caído, la raya de «sin dato»; sin sensor, nada.
 */
export function MedidaClima2({ estado }: { estado: EstadoEstacion }) {
  const segundo = estado.sensores.clima_2;
  if (!segundo) return null;
  const fuera = segundo.sitio === "exterior";
  const valores = { humedad: humedad2Medida(estado), temperatura: temperatura2Medida(estado) };
  const principal = { humedad: estado.sensores.sht45.ok ? estado.sensores.sht45.humedad_pct : null, temperatura: estado.sensores.sht45.ok ? estado.sensores.sht45.temperatura_c : null };
  /** «0,6 puntos más que el principal»; fuera de la caja no se comparan. */
  const frente = (clave: "humedad" | "temperatura", unidad: string) => {
    const a = valores[clave];
    const b = principal[clave];
    if (fuera || a === null || b === null) return undefined;
    const d = Math.round((a - b) * 10) / 10;
    if (d === 0) return "igual que el principal";
    return `${Math.abs(d).toLocaleString("es-ES", { maximumFractionDigits: 1 })} ${unidad} ${d > 0 ? "más" : "menos"} que el principal`;
  };
  // Dentro de la caja, si los dos llevan un rato sin coincidir y la caja frena con ello (capacidad
  // `desacuerdo_clima`): qué deja de encender sin el visto bueno del segundo.
  const desacuerdo = !fuera && estado.desacuerdo_clima?.ok ? estado.desacuerdo_clima : null;
  const frenteYDesacuerdo = (clave: "humedad" | "temperatura", unidad: string) => {
    const nota = frente(clave, unidad);
    if (!desacuerdo?.[clave].en_desacuerdo) return nota;
    const regla = clave === "humedad" ? "la niebla solo enciende si los dos la piden" : "el calor solo enciende si los dos lo piden";
    return `${nota ? `${nota}: ` : ""}en desacuerdo, ${regla}`;
  };
  const de = (clave: "humedad_2" | "temperatura_2") => REGISTRO_MAGNITUDES[clave];
  // Fuera de la caja, lo que la caja compara antes de ventilar por un máximo (capacidad
  // `aire_exterior`): el agua que lleva el aire de cada lado y si ventilar serviría.
  const aire = fuera && estado.aire_exterior?.ok ? estado.aire_exterior : null;
  const g = (v: number | null) => (v === null ? "—" : v.toLocaleString("es-ES", { maximumFractionDigits: 1 }));
  const notaAgua = aire
    ? `${g(aire.humedad_absoluta_g_m3)} g/m³ de agua; dentro, ${g(aire.interior_humedad_absoluta_g_m3)}${aire.ventilar_seca === false ? ": ventilar no secaría" : ""}`
    : undefined;
  const notaFresco = aire?.ventilar_enfria === false ? "ventilar no enfriaría la caja" : undefined;
  return (
    <GrupoMedidas columnas={2} tamano="compacta" className="secundarias" data-medida-clima-2={segundo.sitio}>
      <Medida
        magnitud="humedad_2"
        titulo={
          <>
            {fuera ? "Humedad fuera de la caja" : "Humedad, segundo sensor"}
            <AyudaTermino clave="segundo-sensor" />
          </>
        }
        valor={valores.humedad}
        unidad={de("humedad_2").unidad}
        decimales={de("humedad_2").decimales}
        tamano="compacta"
        nota={notaAgua ?? frenteYDesacuerdo("humedad", "puntos")}
        textoSinDatos="sensor sin lectura"
      />
      <Medida
        magnitud="temperatura_2"
        titulo={fuera ? "Temperatura fuera de la caja" : "Temperatura, segundo sensor"}
        valor={valores.temperatura}
        unidad={de("temperatura_2").unidad}
        decimales={de("temperatura_2").decimales}
        tamano="compacta"
        nota={notaFresco ?? frenteYDesacuerdo("temperatura", "°C")}
        textoSinDatos="sensor sin lectura"
      />
    </GrupoMedidas>
  );
}

/**
 * La luz que se mide y, con `dias`, las horas de luz reales de hoy (y las de ayer), si la caja
 * lleva sensor de luz (`sensores.bh1750`). Solo informa. Con el sensor caído, la raya de «sin
 * dato»; sin sensor, nada.
 */
export function MedidaLuz({ estado, dias }: { estado: EstadoEstacion; dias?: LuzMedidaDias | null }) {
  if (!estado.sensores.bh1750) return null;
  const { titulo, unidad, decimales } = REGISTRO_MAGNITUDES.luz;
  const horas = (d: LuzDelDia | null | undefined) => (d ? d.con_luz_s / 3600 : null);
  const ayer = horas(dias?.ayer);
  return (
    <GrupoMedidas columnas={dias ? 2 : 1} tamano="compacta" className="secundarias" data-medida-luz>
      <Medida magnitud="luz" titulo={titulo} valor={luzMedida(estado)} unidad={unidad} decimales={decimales} tamano="compacta" textoSinDatos="sensor sin lectura" />
      {dias ? (
        <Medida
          magnitud="horas-luz"
          titulo="Horas de luz hoy"
          valor={horas(dias.hoy)}
          unidad="h"
          decimales={1}
          tamano="compacta"
          nota={ayer === null ? undefined : `ayer, ${ayer.toLocaleString("es-ES", { maximumFractionDigits: 1 })} h`}
        />
      ) : null}
    </GrupoMedidas>
  );
}

/**
 * La humedad del suelo de cada sonda que lleva la caja (`sensores.suelo_1` y `suelo_2`). Solo
 * informa. Con la sonda en fallo o sin calibrar, la raya de «sin dato» y por qué.
 */
export function MedidaSuelo({ estado }: { estado: EstadoEstacion }) {
  const sondas = IDS_SONDAS_SUELO.filter((id) => estado.sensores[id]);
  if (sondas.length === 0) return null;
  return (
    <GrupoMedidas columnas={sondas.length === 1 ? 1 : 2} tamano="compacta" className="secundarias" data-medida-suelo>
      {sondas.map((id) => {
        const { titulo, unidad, decimales } = REGISTRO_MAGNITUDES[id];
        return (
          <Medida
            key={id}
            magnitud={id}
            titulo={titulo}
            valor={humedadSueloMedida(estado, id)}
            unidad={unidad}
            decimales={decimales}
            tamano="compacta"
            textoSinDatos={estado.sensores[id]!.ok ? "sonda sin calibrar" : "sonda sin lectura"}
          />
        );
      })}
    </GrupoMedidas>
  );
}

/**
 * El pH y la conductividad del agua, si la caja lleva esas sondas (`sensores.ph` y `ec`), con la
 * franja de la fase si se pasa. Solo informan. Una sin calibrar enseña lo que mide y lo dice.
 */
export function MedidaAgua({ estado, franja }: { estado: EstadoEstacion; franja?: FranjaAgua | null }) {
  const sondas = IDS_SONDAS_AGUA.filter((id) => estado.sensores[id]);
  if (sondas.length === 0) return null;
  return (
    <GrupoMedidas columnas={sondas.length === 1 ? 1 : 2} tamano="compacta" className="secundarias" data-medida-agua>
      {sondas.map((id) => {
        const { titulo, unidad, decimales } = REGISTRO_MAGNITUDES[id];
        const deFase = franja?.[id];
        return (
          <Medida
            key={id}
            magnitud={id}
            titulo={titulo}
            valor={aguaMedida(estado, id)}
            unidad={unidad}
            decimales={decimales}
            tamano="compacta"
            nota={estado.sensores[id]!.puntos_calibracion === 0 ? "sin calibrar" : deFase ? `franja, ${textoFranja(id, deFase)}` : undefined}
            textoSinDatos="sonda sin lectura"
          />
        );
      })}
    </GrupoMedidas>
  );
}

/**
 * Las salidas instaladas, cada una con la frase de qué hace y por qué
 * (`explicarActuador`), y delante el aviso de fuera de servicio o de pausa si lo hay.
 * Sin `consignas`, las frases no citan umbrales.
 */
export function ListaSalidas({
  estado,
  consignas,
  funciones,
  rafagaCaja,
  detalleAbierto,
  menus,
  plegadaEnEstrecho = false,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  /** `/api/funciones`, si se ha leído: las frases de la luz, la recirculación y la bomba citan sus horas y tiempos. */
  funciones?: FuncionesEstacion | null;
  /** La ráfaga y el reposo de los ajustes de la caja (capacidad `rafagas_caja`), si se han leído. */
  rafagaCaja?: RafagaNiebla | null;
  /** La frase de cada salida, desplegada (la vista a fondo). */
  detalleAbierto?: boolean;
  /** El menú de cada salida (modo manual y prueba), en el panel de la estación: tocar su nombre lo despliega. */
  menus?: (id: string) => MenuDeSalida | null;
  /** En un hueco estrecho, plegada tras su resumen (`ResumenSalidas`); con sitio, como siempre. */
  plegadaEnEstrecho?: boolean;
}) {
  const contexto: ContextoExplicacion = { ...contextoDe(estado, consignas, funciones), rafagaCaja };
  // Las luces siguen su horario en la pausa de mantenimiento: quien abre la caja necesita ver.
  const conLuz = Object.values(estado.actuadores).some((a) => a.instalado && a.funcion === "luz");
  const lista = (
    <ul className="actuadores lista-limpia pila hueco-2" data-actuadores id={menus ? "lista-salidas" : undefined}>
      {ordenarSalidas(estado.actuadores).map(([id, a]) => (
        <EstadoActuador key={id} id={id} actuador={a} contexto={contexto} detalleAbierto={detalleAbierto} menu={menus?.(id)} />
      ))}
    </ul>
  );
  return (
    <>
      {fueraDeServicio(estado) ? (
        <Aviso tono="aviso" como="p" className="nota-pausa" data-servicio="fuera">
          <strong>Fuera de servicio:</strong> la caja no regula nada (atomizadores, ventilador y calentador apagados)
          hasta que la reactives. Los sensores siguen midiendo.
        </Aviso>
      ) : null}
      {salidasEnManual(estado).length > 0 ? (
        <Aviso tono="aviso" como="p" className="nota-pausa" data-nota-manual>
          <strong>Modo manual:</strong> {resumenManual(salidasEnManual(estado))}. No vuelve solo a automático: toca la salida y
          pásala a «Auto», o se quedará así hasta que se reinicie la placa.
        </Aviso>
      ) : null}
      {estado.pausa?.activa ? (
        <Aviso tono="aviso" como="p" className="nota-pausa">
          {`En pausa de mantenimiento: ${conLuz ? "todo apagado salvo la luz, que sigue su horario" : "todo apagado"}, vuelve a regular en unos ${duracion(estado.pausa.restante_s)}.`}
        </Aviso>
      ) : null}
      {plegadaEnEstrecho && salidasInstaladas(estado).length > 0 ? (
        <Plegable className="salidas-plegadas" resumen={<ResumenSalidas estado={estado} consignas={consignas} />} data-salidas-plegadas>
          {lista}
        </Plegable>
      ) : (
        lista
      )}
    </>
  );
}

/** Tiempo en marcha, cobertura WiFi y, si no fue al darle corriente, el último reinicio. */
export function PieDiagnostico({ estado }: { estado: EstadoEstacion }) {
  const reinicio = textoReinicio(estado.diagnostico);
  return (
    <>
      <p className="meta">
        En marcha desde hace {duracion(estado.uptime_s)}
        {estado.wifi_rssi_dbm !== null ? ` · WiFi ${estado.wifi_rssi_dbm} dBm` : ""}
      </p>
      {reinicio ? <p className="meta">{reinicio}</p> : null}
    </>
  );
}

/**
 * Tarjeta con el estado del momento: todas las piezas de arriba, en orden. `consignas`
 * añade a cada medida su objetivo y su estado frente a él, y a cada salida los umbrales en
 * su frase; `historico`, las minigráficas de la portada. Si la caja lleva sonda en el
 * sustrato, su temperatura va en los dos modos. En `vista` día a día se omiten
 * las medidas derivadas (VPD y rocío) y el pie de diagnóstico (uptime, WiFi, reinicio); sin
 * `vista`, va todo.
 */
export function TarjetaEstado({
  estado,
  consignas,
  historico,
  vista = "profundo",
  funciones,
  rafagaCaja,
  tamano = "normal",
  salidasPlegadas,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  historico?: Historico24h;
  vista?: Vista;
  /** El de las medidas: `compacta` en la tarjeta de una caja (inicio, estaciones), `normal` en la estación. */
  tamano?: TamanoMedida;
  /** `/api/funciones`, si se ha leído (para las frases de la luz, la recirculación y la bomba). */
  funciones?: FuncionesEstacion | null;
  /** La ráfaga y el reposo de los ajustes de la caja (capacidad `rafagas_caja`), si se han leído. */
  rafagaCaja?: RafagaNiebla | null;
  /** En un hueco estrecho, las salidas plegadas tras su resumen (la tarjeta de `/estaciones`). */
  salidasPlegadas?: boolean;
}) {
  const profundo = vista === "profundo";
  return (
    <>
      <MedidasCaja>
        <MedidasPrincipales estado={estado} consignas={consignas} historico={historico} tamano={tamano} />
        <MedidaClima2 estado={estado} />
        <MedidaSustrato estado={estado} />
        <MedidaLuz estado={estado} />
        <MedidaSuelo estado={estado} />
        <MedidaAgua estado={estado} />
        {profundo ? <MedidasDerivadas control={estado.control} /> : null}
      </MedidasCaja>
      <ListaSalidas estado={estado} consignas={consignas} funciones={funciones} rafagaCaja={rafagaCaja} detalleAbierto={profundo} plegadaEnEstrecho={salidasPlegadas} />
      {profundo ? <PieDiagnostico estado={estado} /> : null}
    </>
  );
}
