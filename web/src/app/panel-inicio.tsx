// El panel de inicio: la portada (src/app/page.tsx) en modo normal y `/inicio`
// (src/app/inicio/page.tsx) en modo demo, donde la portada es la promoción (src/lib/demo.ts).
// Las dos páginas son `force-dynamic`: lee la base y el recolector en cada visita.

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { VistaCamara } from "@/app/componentes/vista-camara";
import { alertasPendientes, alertasPorCaja } from "@/lib/alertas";
import { estadoCopias } from "@/lib/copias-programadas";
import { gruposLoUltimo } from "@/lib/lo-ultimo-visto";
import { textoCursor } from "@/lib/centro-actividad";
import { tituloGrupo } from "@/lib/grupos-actividad";
import { fueraDeServicio, nombreSalida, type Consignas, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { modoDemo, rutaInicio } from "@/lib/demo";
import { ahoraSegundos, cultivosEnCursoPorCaja, diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { contextoDe, explicarActuador, motivoBreve, ordenarSalidas } from "@/lib/explicacion";
import { listarEstaciones } from "@/lib/estaciones";
import { lecturasRecientes, type PuntoReciente } from "@/lib/historico";
import {
  COOKIE_DENSIDAD,
  DURACION_DENSIDAD_S,
  COLA_ENTERA,
  ESTADOS_RESUMEN,
  MAXIMO_QUE_TOCA_MOVIL,
  PARAMETRO_COLA,
  PARAMETRO_DENSIDAD,
  PARAMETRO_ESTADO,
  contarEstados,
  enTarjeta,
  estadoResumen,
  gruposInicio,
  hrefInicio,
  leerDensidad,
  leerFiltroEstado,
  recortarQueToca,
  textoCuenta,
  textoResto,
  textoRestoTira,
  tiraCajas,
  type CuentaEstados,
  type Densidad,
  type EstadoResumen,
  type TiraCajas,
} from "@/lib/inicio";
import { estadoMedida, tendencia } from "@/lib/medida";
import { NOMBRE_SIN_ZONA, listarZonas, opcionesZona } from "@/lib/zonas";
import { MenuLote } from "@/app/componentes/menu-lote";
import { cookies } from "next/headers";
import { MEDIDAS_TARJETA, llevaMagnitud } from "@/lib/magnitudes";
import { progresoFase, proximosPasos, resumenPanel } from "@/lib/panel-cultivos";
import { datosPrimerosPasos, mostrarPrimerosPasos, primerosPasos, primerosPasosDescartados } from "@/lib/primeros-pasos";
import { colaQueToca, elementosCopias, finDeFase, gruposQueToca, loProximo, type ElementoProximo, type ElementoQueToca } from "@/lib/que-toca";
import { lineasDeTiempo, type LineaDeTiempo } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import {
  cuentaOleada,
  datosDepositos,
  datosResumenDia,
  gruposResumenDia,
  oleadasEnCurso,
  textoCuentaOleada,
  textoHoras,
  type CuentaDeposito,
  type CuentaOleada,
  type GrupoResumen,
  type TrozoResumen,
} from "@/lib/resumen-dia";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { medidasDeLaCaja, piezasDeLaCaja } from "@/lib/piezas-caja";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { cajaQueToca, estadoGeneral, type EstadoGeneralCaja, type NivelEstado } from "@/lib/estado-general";
import { EstadoGeneral } from "./componentes/estado-general";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AnotarUnToque } from "./componentes/anotar-un-toque";
import { ArrastrarCultivos } from "./componentes/arrastrar-cultivos";
import { AutoRefresco } from "./componentes/auto-refresco";
import { AyudaTermino } from "./componentes/ayuda-termino";
import { EstadoConexion } from "./componentes/avisos";
import { Ayuda, NoDisponible, Seccion, EstadoVacio } from "./componentes/compartidos";
import { GeneradorPared } from "./componentes/generador-pared";
import { EnlacePanel, PanelDerecho, panelPedido } from "./componentes/panel-derecho";
import { SeccionConsignas } from "./componentes/seccion-consignas";
import { InsigniaFueraDeServicio } from "./componentes/seccion-servicio";
import { IconoNav } from "./componentes/icono-nav";
import { InsigniaManual } from "./componentes/insignia-manual";
import { ListaActividad } from "./componentes/lista-actividad";
import { PrimerosPasos } from "./componentes/primeros-pasos";
import { CabeceraSeccion } from "./componentes/cabecera-seccion";
import { EstadoActuador } from "./componentes/estado-actuador";
import { GrupoMedidas, Medida, MedidaFila } from "./componentes/medida";
import { BotonHecha } from "./componentes/formulario-tarea";
import { cargarVista } from "@/lib/vista-activa";
import { marcarEntradaVista, marcarLoUltimoVisto } from "./acciones-actividad";
import { completar, completarConMantenimiento, posponer } from "./tareas/acciones";
import { inicioDelDia, resumenTareas, sumarDias, tareasPendientes, tareasQueTocan, textoResumenTareas, textoVence, TIPOS_TAREA } from "@/lib/tareas";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { Tarjeta, type VarianteTarjeta } from "./componentes/tarjeta";
import { CajasCompactas, type FilaCaja } from "./componentes/cajas-compactas";
import { RecordarDensidad } from "./componentes/recordar-densidad";
import { SelectorSegmentado } from "./componentes/selector-segmentado";
import { portadasDeCultivos, type FotoPortada } from "@/lib/fotos";
import { medidasMiniatura, urlFoto } from "@/lib/fotos-formato";
import { formatoFecha } from "@/lib/fechas";
import { haceCuanto } from "@/lib/alertas";
import { conRutaBase } from "@/lib/ruta-base";
import { nombreTanda, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";
import { ChipTipo } from "./componentes/chip-tipo";
import { BarraProgreso } from "./componentes/barra-progreso";
import { segundosDeLecturas } from "@/lib/refresco";
import { UMBRAL_RESUMEN, UMBRAL_MOSAICO } from "@/lib/umbrales-cajas";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

/** Cuántas tareas de los próximos días salen en «Lo próximo» (las de hoy y las vencidas están en la cola). */
const DIAS_PROXIMOS = 3;

/** Las medidas (sin CO₂ si la caja no lleva SCD40) en su tamaño compacto, con el indicador de franja. Fuera de servicio no se comparan. */
function MedidasCaja({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const fuera = fueraDeServicio(estado);
  const medidas = medidasDeLaCaja(MEDIDAS_TARJETA, estado);
  return (
    <GrupoMedidas columnas={medidas.length === 2 ? 2 : 3} tamano="compacta" data-medidas data-medidas-tesela>
      {medidas.map((m) => (
        <Medida
          key={m.magnitud}
          magnitud={m.magnitud}
          titulo={m.titulo}
          valor={estado.control[m.campo]}
          unidad={m.unidad}
          decimales={m.decimales}
          consignas={fuera ? null : consignas}
          tamano="compacta"
          vivo
          // Con las consignas leídas y sin nota, un CO₂ sin tope dice solo «sin límite».
          nota={fuera ? "fuera de servicio" : consignas ? undefined : "consignas sin leer"}
        />
      ))}
    </GrupoMedidas>
  );
}

/** El nombre de una salida dentro de una frase: «calentador», «atomizador 1». */
const enFrase = (id: string) => {
  const n = nombreSalida(id);
  return n.charAt(0).toLowerCase() + n.slice(1);
};

/**
 * Las salidas instaladas. En ancho, cada una en su punto (icono, forma del estado y nombre). En
 * un hueco estrecho, donde el nombre de cada punto no cabe y el `title` no existe en una
 * pantalla táctil, una línea que se lee: primero lo parado por una salvaguarda, lo que va a mano
 * y lo que está en prueba, con su motivo breve; después lo encendido, por su nombre, y lo demás
 * contado («Encendido: calentador, luz · 6 apagadas»). Las dos formas salen siempre y el CSS
 * enseña una (paginas/inicio.css): funciona sin JavaScript.
 */
function SalidasCaja({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const contexto = contextoDe(estado, consignas);
  const instaladas = ordenarSalidas(estado.actuadores).filter(([, a]) => a.instalado);
  if (instaladas.length === 0) return null;
  const destacadas = instaladas.filter(([id, a]) => a.motivo === "manual" || a.motivo === "prueba" || explicarActuador(id, a, contexto).tono === "alerta");
  const resto = instaladas.filter((s) => !destacadas.includes(s));
  const encendidas = resto.filter(([, a]) => a.encendido);
  const apagadas = resto.length - encendidas.length;
  const punto = ([id, a]: (typeof instaladas)[number]) => <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" nombre={enFrase(id)} />;
  const separados = (salidas: typeof instaladas, conMotivo: boolean) =>
    salidas.map((s, i) => (
      <span key={s[0]}>
        {i > 0 ? ", " : null}
        {punto(s)}
        {conMotivo ? ` (${motivoBreve(s[0], s[1], contexto)})` : null}
      </span>
    ));
  return (
    <div className="tesela-salidas" data-salidas={instaladas.filter(([, a]) => a.encendido).length}>
      <h3 className="solo-lector">Salidas</h3>
      <ul className="lista-limpia fila hueco-4" data-puntos-salidas>
        {instaladas.map(([id, a]) => (
          <li key={id}>
            <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" />
          </li>
        ))}
      </ul>
      <p className="tesela-salidas-resumen" data-resumen-salidas>
        {destacadas.length > 0 ? (
          <>
            <span data-salidas-destacadas={destacadas.length}>{separados(destacadas, true)}</span>
            {" · "}
          </>
        ) : null}
        <span data-salidas-encendidas={encendidas.length}>
          {encendidas.length > 0 ? (
            <>
              <span className="tesela-salidas-rotulo">Encendido:</span> {separados(encendidas, false)}
            </>
          ) : destacadas.length > 0 ? (
            "nada más encendido"
          ) : (
            "Nada encendido"
          )}
        </span>
        {apagadas > 0 ? <span data-salidas-apagadas={apagadas}>{` · ${apagadas} ${apagadas === 1 ? "apagada" : "apagadas"}`}</span> : null}
      </p>
    </div>
  );
}

export interface DatosCaja {
  estacion: ReturnType<typeof listarEstaciones>[number];
  cultivos: CultivoConTotales[];
  conexion: "conectada" | "desconectada" | "comprobando";
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  alertas: number;
  alertaGrave: boolean;
  /** El estado general de la caja (src/lib/estado-general.ts), con su cola de «Qué toca ahora». */
  general: EstadoGeneralCaja;
  deposito: CuentaDeposito;
}

const numero = (n: number, decimales: number) => n.toLocaleString("es-ES", { maximumFractionDigits: decimales });
const horasTexto = (h: number) => `${numero(h, h < 10 ? 1 : 0)} h`;

/** Días con su unidad, o en horas si no llega a uno: «unos 3 días», «unas 18 h». */
function diasTexto(dias: number): string {
  if (dias < 1) return `unas ${textoHoras(dias * 24 * 60)}`;
  const n = numero(dias, dias < 10 ? 1 : 0);
  return `unos ${n} ${n === "1" ? "día" : "días"}`;
}

/**
 * La cuenta atrás del depósito en la tesela: cuántas horas de atomizador le quedan y, al
 * ritmo de los últimos días, cuántos días son, con su margen. Sin datos para estimarlo, lo
 * dice y lleva a Mantenimiento.
 */
function CuentaDepositoCaja({ cuenta, estacionId }: { cuenta: CuentaDeposito; estacionId: number }) {
  const mantenimiento = `${rutaSeccion(estacionId, "mantenimiento")}#mantenimiento`;
  let cuerpo: ReactNode;
  if (cuenta.tipo === "estimacion") {
    const d = cuenta.dias;
    cuerpo = (
      <>
        <strong>quedan {horasTexto(cuenta.quedan_h)} de atomizador</strong>
        {" · "}
        {d ? (
          <span data-dias-deposito={numero(d.tipico, 1)}>
            {diasTexto(d.tipico)}
            <span className="tesela-cuenta-detalle">
              {" "}
              al ritmo de estos días ({d.hasta === null ? `${numero(d.desde, 1)} o más` : `de ${numero(d.desde, 1)} a ${numero(d.hasta, 1)}`})
            </span>
          </span>
        ) : cuenta.sin_dias === "sin-gasto" ? (
          "los atomizadores no han gastado agua estos días"
        ) : (
          <span data-sin-estimacion>sin estimación en días: pocos datos de los últimos días</span>
        )}
      </>
    );
  } else if (cuenta.tipo === "agotado") {
    cuerpo = (
      <>
        <strong>ya ha gastado las {horasTexto(cuenta.capacidad_h)} que aguanta</strong> · <Link href={mantenimiento}>apunta el relleno</Link>
      </>
    );
  } else if (cuenta.tipo === "sin-relleno") {
    cuerpo = (
      <span data-sin-estimacion>
        sin estimación hasta que <Link href={mantenimiento}>apuntes un relleno</Link>
      </span>
    );
  } else {
    cuerpo = (
      <span data-sin-estimacion>
        sin estimación: falta <Link href={mantenimiento}>cuánto aguanta</Link>
      </span>
    );
  }
  // Sin capacidad o sin relleno no hay cuenta, solo un aviso de qué falta: en un hueco estrecho
  // se calla (está en Mantenimiento), para que las medidas de todas las cajas quepan.
  const aviso = cuenta.tipo === "sin-capacidad" || cuenta.tipo === "sin-relleno";
  return (
    <p className={aviso ? "tesela-cuenta tesela-cuenta-aviso meta" : "tesela-cuenta meta"} data-cuenta-deposito={cuenta.tipo}>
      <span className="tesela-cuenta-nombre">Depósito</span> {cuerpo}
    </p>
  );
}

/** La cuenta atrás de la próxima oleada de un cultivo, o por qué no la hay. */
function CuentaOleadaCultivo({ cuenta, cultivoId, tipo }: { cuenta: CuentaOleada; cultivoId: number; tipo: TipoCultivo }) {
  const href = `/cultivos/${cultivoId}/rendimiento`;
  // «Oleada» en setas, «corte» en plantas y brotes (src/lib/tipo-cultivo.ts).
  const { tanda } = vocabulario(tipo);
  return (
    <p className="tesela-cuenta meta" data-cuenta-oleada={cuenta.tipo}>
      {cuenta.tipo === "estimacion" ? (
        <>
          <span className="tesela-cuenta-nombre">{nombreTanda(tanda, cuenta.siguiente)}</span>{" "}
          <Link href={href} title={`${tanda.femenino ? "Estimada" : "Estimado"} con ${cuenta.intervalos} intervalos entre ${tanda.plural}`}>
            <strong>{textoCuentaOleada(cuenta)}</strong>
          </Link>
        </>
      ) : (
        <>
          <span className="tesela-cuenta-nombre">{cuenta.tipo === "sin-cosechas" ? `${tanda.femenino ? "Próxima" : "Próximo"} ${tanda.singular}` : nombreTanda(tanda, cuenta.siguiente)}</span>{" "}
          <span data-sin-estimacion>
            {cuenta.tipo === "sin-cosechas" ? (
              "sin estimación hasta la primera cosecha"
            ) : (
              <>
                sin estimación: <Link href={href}>pocos datos</Link> ({cuenta.intervalos === 1 ? "solo un intervalo" : "ningún intervalo"} entre {tanda.plural})
              </>
            )}
          </span>
        </>
      )}
    </p>
  );
}

/**
 * Un cultivo dentro de la tesela de su caja: su nombre, la fase con su día y su avance, sus
 * dos acciones (anotar en un toque y, con más de una caja, trasladar) y, si tiene fotos, su foto de
 * portada (src/lib/fotos.ts: la elegida en su pestaña Fotos o la más reciente). Se arrastra
 * a otra caja.
 */
function CultivoEnTesela({
  cultivo,
  caja,
  ahora_s,
  zona,
  conManda,
  arrastrable,
  oleada,
  linea,
  portada,
}: {
  cultivo: CultivoConTotales;
  caja: number;
  ahora_s: number;
  zona: string;
  conManda: boolean;
  arrastrable: boolean;
  oleada: CuentaOleada | null;
  linea: LineaDeTiempo | null;
  portada: FotoPortada | null;
}) {
  const fase = linea?.actual ?? null;
  const avance = fase ? progresoFase(fase.dia, fase.de) : null;
  // La próxima oleada: si ya ha dado alguna o si está en una fase de producción de su receta.
  const cuenta = oleada ?? (fase?.clase === "produccion" ? cuentaOleada(null) : null);
  return (
    <li
      className="cultivo-en-marcha"
      data-cultivo={cultivo.nombre}
      // Se arrastra a otra caja para trasladarlo (arrastrar-cultivos.tsx).
      draggable={arrastrable}
      data-cultivo-id={cultivo.id}
      data-caja-id={caja}
    >
      <p className="cultivo-en-marcha-nombre">
        <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>
        <ChipTipo tipo={cultivo.tipo} />
        {conManda && cultivo.manda === 1 ? (
          <span>
            <Chip tono="exito" data-manda>
              Manda
            </Chip>
            <AyudaTermino clave="manda" />
          </span>
        ) : null}
      </p>
      <p className="meta" data-fase={fase?.nombre}>
        {fase ? (
          <>
            <strong>{fase.nombre}</strong>, día {fase.dia}
            {fase.de !== null ? ` de ${fase.de}` : ""}
            {fase.estado === "pendiente" ? " (consignas aún sin aplicar)" : fase.estado === "fallida" ? " (sus consignas no se pudieron aplicar)" : ""}
          </>
        ) : (
          <span data-sin-receta>Sin receta</span>
        )}
        {` · día ${diasTranscurridos(cultivo.inicio, ahora_s, zona)} del cultivo`}
      </p>
      {avance !== null ? <BarraProgreso porcentaje={avance} etiqueta={`Avance de la fase de ${cultivo.nombre}`} sinTexto /> : null}
      {cuenta ? <CuentaOleadaCultivo cuenta={cuenta} cultivoId={cultivo.id} tipo={cultivo.tipo} /> : null}
      <div className="cultivo-en-marcha-acciones fila meta">
        {/* La anotación mínima (foto, peso y una línea) en un modal, sin pasar por el panel derecho. */}
        <AnotarUnToque cultivo={{ id: cultivo.id, nombre: cultivo.nombre, tipo: cultivo.tipo }} />
        {/* La alternativa al arrastre, a la vista: con el teclado o con el dedo (el arrastre de
            HTML no funciona en una pantalla táctil), el formulario de traslado del cultivo. */}
        {arrastrable ? (
          <Link href={`/cultivos/${cultivo.id}/ajustes#traslado`} data-trasladar aria-label={`Trasladar ${cultivo.nombre} a otra caja`}>
            Trasladar
          </Link>
        ) : null}
      </div>
      {portada ? (
        // Decorativa: el nombre ya enlaza al cultivo. No se arrastra sola (se arrastra la tarjeta).
        // eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión
        <img
          className="cultivo-en-marcha-portada"
          src={conRutaBase(urlFoto(portada.id, "miniatura"))}
          alt=""
          width={medidasMiniatura(portada.ancho, portada.alto, 64).ancho}
          height={medidasMiniatura(portada.ancho, portada.alto, 64).alto}
          loading="lazy"
          decoding="async"
          draggable={false}
          data-portada={portada.id}
        />
      ) : null}
    </li>
  );
}

/**
 * Cómo se pinta la tesela de una caja según su estado general: lo grave con el borde del
 * peligro, los avisos con el del aviso y una caja que no responde (con su último estado) hundida
 * y con el borde discontinuo; lo demás, normal. El color no va solo: la forma y el texto del
 * estado general dicen lo mismo.
 */
export function varianteTesela(nivel: NivelEstado, conexion: DatosCaja["conexion"], conEstado: boolean): VarianteTarjeta {
  if (conexion === "desconectada" && conEstado) return "caducada";
  if (nivel === "grave") return "peligro";
  if (nivel === "aviso") return "aviso";
  return "normal";
}

/**
 * La tesela de una caja: su estado de conexión, sus tres medidas con su franja, los puntos
 * de sus salidas, sus cultivos (el que manda, primero) y sus plazas libres. Es también el
 * destino del arrastre de un cultivo. Las alertas no se repiten aquí: solo cuántas hay, que
 * llevan a «Qué toca ahora».
 */
export function TeselaCaja({
  caja,
  ahora_s,
  zona,
  parametros,
  arrastrable,
  oleadas,
  lineas,
  portadas,
}: {
  caja: DatosCaja;
  ahora_s: number;
  zona: string;
  parametros: Record<string, string | string[] | undefined>;
  arrastrable: boolean;
  oleadas: ReadonlyMap<number, CuentaOleada>;
  /** La línea de tiempo y la foto de portada de los cultivos, por id: leídas de una vez para todas las teselas. */
  lineas: ReadonlyMap<number, LineaDeTiempo | null>;
  portadas: ReadonlyMap<number, FotoPortada>;
}) {
  const { estacion, cultivos, conexion, estado } = caja;
  const libres = Math.max(0, estacion.plazas - cultivos.length);
  const fuera = estado ? fueraDeServicio(estado) : false;
  const conDatos = conexion === "conectada" && estado !== null;
  // El depósito, si se sabe cuánto aguanta o si la caja tiene atomizador (para decir qué falta).
  // Sin nada que nebulice no hay cuenta del depósito, aunque la caja tenga puesta su capacidad.
  const conAtomizador = piezasDeLaCaja(estado).atomizadores;
  const conDeposito = conAtomizador && (caja.deposito.tipo !== "sin-capacidad" || estado !== null);
  return (
    <Tarjeta
      como="section"
      className="tesela-caja"
      variante={varianteTesela(caja.general.nivel, conexion, estado !== null)}
      nivel={3}
      data-caja={estacion.nombre}
      // El nivel del estado general: con «grave» o «aviso», el estado se lee con más peso
      // (estado-general.css).
      data-nivel={caja.general.nivel}
      data-tesela={estacion.id}
      data-conexion-caja={conexion}
      // Destino del arrastre de un cultivo (arrastrar-cultivos.tsx).
      data-soltar-caja={estacion.id}
      data-caja-nombre={estacion.nombre}
      data-plazas-libres={libres}
      titulo={<Link href={`/estaciones/${estacion.id}`}>{estacion.nombre}</Link>}
      junto={
        <span className="tesela-estado fila fila-continua hueco-2">
          {/* Con algo pendiente, el estado enlaza a su sitio en «Qué toca ahora». Fuera de
              servicio ya lo dice su insignia. */}
          {caja.alertas > 0 && (caja.general.nivel === "aviso" || caja.general.nivel === "grave") ? (
            <a href="#que-toca" className="tesela-alertas" data-alertas-caja={caja.alertas}>
              <EstadoGeneral general={caja.general} conMotivos={false} />
            </a>
          ) : fuera && caja.general.nivel === "parada" ? null : (
            <EstadoGeneral general={caja.general} conMotivos={false} />
          )}
          {fuera ? <InsigniaFueraDeServicio /> : null}
          <InsigniaManual estado={estado} />
          <EstadoConexion conexion={conexion} />
        </span>
      }
    >
      {conDatos ? (
        <>
          <MedidasCaja estado={estado} consignas={caja.consignas} />
          <SalidasCaja estado={estado} consignas={caja.consignas} />
        </>
      ) : (
        <NoDisponible>
          {conexion === "comprobando" ? "Esperando la primera lectura…" : "La estación no responde: no hay datos de ahora."}{" "}
          {conexion === "comprobando" ? null : <Link href={rutaPlaca(estacion.id)}>Ver su placa</Link>}
        </NoDisponible>
      )}
      {conDeposito ? <CuentaDepositoCaja cuenta={caja.deposito} estacionId={estacion.id} /> : null}
      <div className="tesela-vista">
      {estacion.tiene_camara ? <VistaCamara estacionId={estacion.id} nombre={estacion.nombre} enPanel /> : null}
      {cultivos.length > 0 ? (
        <ul className="cultivos-caja lista-limpia">
          {cultivos.map((c) => (
            <CultivoEnTesela
              key={c.id}
              cultivo={c}
              caja={estacion.id}
              ahora_s={ahora_s}
              zona={zona}
              conManda={cultivos.length > 1}
              arrastrable={arrastrable}
              oleada={oleadas.get(c.id) ?? null}
              linea={lineas.get(c.id) ?? null}
              // Con cámara, su imagen ya está al lado, en grande.
              portada={estacion.tiene_camara ? null : (portadas.get(c.id) ?? null)}
            />
          ))}
        </ul>
      ) : null}
      </div>
      <p className="tesela-pie meta">
        <span data-plazas={libres}>
          {cultivos.length === 0 ? "Vacía, " : null}
          {libres === 0 ? (cultivos.length === 0 ? "sin plazas" : "Sin plazas libres") : libres === 1 ? (cultivos.length === 0 ? "una plaza libre" : "Una plaza libre") : `${libres} plazas libres`}
          {libres > 0 ? (
            <>
              {" · "}
              <Link href={enlaceNuevoCultivo(estacion.id)}>Empezar un cultivo</Link>
            </>
          ) : null}
        </span>
        <span className="tesela-enlaces">
          <Link href={`/estaciones/${estacion.id}/historico`}>Histórico</Link>
          <EnlacePanel ruta={rutaInicio()} parametros={parametros} panel={`consignas-${estacion.id}`} comoEnlace>
            Consignas
          </EnlacePanel>
        </span>
      </p>
    </Tarjeta>
  );
}

/** El icono de cada asunto del resumen del día (icono-nav.tsx). */
const ICONO_ASUNTO = { tareas: "tareas", fase: "calendario", caja: "estacion" } as const;

/**
 * El resumen del día, en una lista corta: lo que hay que hacer (tareas y cambios de fase) y cómo
 * han ido las cajas (fuera de consigna), un asunto y un enlace por línea
 * (src/lib/resumen-dia.ts, `gruposResumenDia`). Sin nada, una frase; con algo en «Qué toca
 * ahora», no dice que todo está en orden.
 */
function ResumenDia({ grupos, enCola }: { grupos: GrupoResumen[]; enCola: number }) {
  if (grupos.length === 0) {
    return (
      <p className="resumen-dia-nada" data-resumen-dia={0}>
        <strong>Hoy:</strong> {enCola === 0 ? "todo en orden, " : null}sin tareas ni cambios de fase en los próximos días, y las cajas dentro de consigna.
      </p>
    );
  }
  const trozos = (lista: TrozoResumen[]) => lista.map((t, i) => (typeof t === "string" ? t : <strong key={i}>{t.cifra}</strong>));
  return (
    <div className="resumen-dia" data-resumen-dia={grupos.reduce((n, g) => n + g.asuntos.length, 0)}>
      {grupos.map((g) => (
        <div key={g.grupo} data-grupo-resumen={g.grupo}>
          <p id={`resumen-dia-${g.grupo}`} className="resumen-dia-rotulo">
            {g.rotulo}
          </p>
          <ul className="lista-limpia" aria-labelledby={`resumen-dia-${g.grupo}`}>
            {g.asuntos.map((a) => (
              <li key={a.clave} className="resumen-dia-asunto" data-asunto={a.clave} data-asuntos-fuera={a.fuera}>
                <span className="resumen-dia-icono">
                  <IconoNav entrada={ICONO_ASUNTO[a.tipo]} />
                </span>
                <span>
                  <Link href={a.href}>{trozos(a.enlace)}</Link>
                  {trozos(a.resto)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * La franja de resumen: cuántas cajas hay en cada estado (✕ con incidencia, ▲ con aviso, ○ sin
 * conexión, ‖ en pausa, ✓ bien), cada cifra un enlace que filtra la lista de abajo y baja hasta
 * ella. Los estados sin ninguna caja no salen. Es un `SelectorSegmentado`: funciona sin
 * JavaScript y el elegido lleva `aria-current`.
 */
function ResumenEstados({
  cuenta,
  total,
  filtro,
  parametros,
}: {
  cuenta: CuentaEstados;
  total: number;
  filtro: EstadoResumen | null;
  parametros: Record<string, string | string[] | undefined>;
}) {
  const href = (estado: EstadoResumen | null) => hrefInicio(rutaInicio(), parametros, { [PARAMETRO_ESTADO]: estado }, "cajas");
  return (
    <SelectorSegmentado
      className="resumen-estados"
      etiqueta="Cajas por estado"
      actual={filtro ?? "todas"}
      desplazar={false}
      data-resumen-estados={total}
      opciones={[
        {
          id: "todas",
          href: href(null),
          texto: (
            <>
              Todas <strong className="resumen-estados-cifra">{total}</strong>
            </>
          ),
        },
        ...ESTADOS_RESUMEN.filter((e) => cuenta[e.id] > 0 || e.id === filtro).map((e) => ({
          id: e.id,
          href: href(e.id),
          datos: { "data-cuenta-estado": cuenta[e.id] },
          texto: (
            <>
              <span className="forma-estado" data-forma aria-hidden="true">
                {e.forma}
              </span>{" "}
              <strong className="resumen-estados-cifra">{cuenta[e.id]}</strong>{" "}
              <span>
                {e.antes ? <span className="resumen-estados-antes">{e.antes}</span> : null}
                {e.corto}
              </span>
            </>
          ),
        })),
      ]}
    />
  );
}

/** El resumen de un grupo (una zona), en línea: «✕ 1 · ▲ 2 · ✓ 5», con las palabras para el lector. */
function ResumenGrupo({ cuenta }: { cuenta: CuentaEstados }) {
  const con = ESTADOS_RESUMEN.filter((e) => cuenta[e.id] > 0);
  return (
    <p className="grupo-zona-resumen meta" data-resumen-grupo>
      {con.map((e, i) => (
        <span key={e.id} data-estado-grupo={e.id} title={textoCuenta(e.id, cuenta[e.id])}>
          {i > 0 ? " · " : null}
          <span className="forma-estado" data-forma aria-hidden="true">
            {e.forma}
          </span>{" "}
          {cuenta[e.id]}
          <span className="solo-lector">
            {" "}
            {e.antes}
            {e.corto}
          </span>
        </span>
      ))}
    </p>
  );
}

/** Una caja en la tira del móvil. Sin conexión, `estado` es `null`: su última lectura no es de ahora. */
interface CajaTira {
  id: number;
  nombre: string;
  general: EstadoGeneralCaja;
  resumen: EstadoResumen;
  estado: EstadoEstacion | null;
  /** `null` también fuera de servicio, que no se compara con sus consignas. */
  consignas: Consignas | null;
  /** Alguna de sus medidas está fuera de consigna. */
  fuera: boolean;
}

function cajaTira(c: {
  estacion: { id: number; nombre: string };
  conexion: DatosCaja["conexion"];
  vivo: { estado: EstadoEstacion | null; consignas: Consignas | null };
  general: EstadoGeneralCaja;
  resumen: EstadoResumen;
}): CajaTira {
  const estado = c.conexion === "conectada" ? c.vivo.estado : null;
  const consignas = estado && !fueraDeServicio(estado) ? c.vivo.consignas : null;
  const fuera =
    estado !== null &&
    medidasDeLaCaja(MEDIDAS_TARJETA, estado).some((m) => {
      const frente = estadoMedida(m.magnitud, estado.control[m.campo], consignas);
      return frente === "por debajo" || frente === "por encima";
    });
  return { id: c.estacion.id, nombre: c.estacion.nombre, general: c.general, resumen: c.resumen, estado, consignas, fuera };
}

/**
 * «¿Va todo bien?», lo primero del panel en el móvil (en ancho no sale: paginas/inicio.css): una
 * línea por caja con su estado y sus tres medidas en cifras, que lleva entera a su «Ahora». Lo que está
 * fuera de consigna lleva su forma (▼ ▲) y su fondo; una caja que no responde, rayas. Qué cajas
 * salen lo decide `tiraCajas` (src/lib/inicio.ts). No es `CajasCompactas`: su ficha del móvil son
 * tres líneas por caja, con enlaces dentro, y aquí tienen que caber todas en la primera pantalla.
 */
function TiraDeCajas({ tira }: { tira: TiraCajas<CajaTira> }) {
  const resto = textoRestoTira(tira);
  return (
    <div role="group" className="tira-cajas" aria-labelledby="titulo-tira-cajas" data-tira-cajas={tira.visibles.length}>
      <h2 id="titulo-tira-cajas" className="solo-lector">
        Cómo están las cajas
      </h2>
      {tira.visibles.length > 0 ? (
        <ul className="tira-cajas-lista lista-limpia">
          {tira.visibles.map((c) => (
            <li key={c.id}>
              <Link href={`/estaciones/${c.id}`} className="tira-caja" data-tira-caja={c.id} data-nivel={c.general.nivel} data-fuera-de-consigna={c.fuera || undefined}>
                <span className="tira-caja-quien">
                  <strong className="tira-caja-nombre">{c.nombre}</strong>
                  <EstadoGeneral general={c.general} conMotivos={false} />
                </span>
                {MEDIDAS_TARJETA.map((m) =>
                  // Sin sensor de CO₂, su hueco vacío: las columnas siguen alineadas.
                  llevaMagnitud(c.estado, m.magnitud) ? (
                    <MedidaFila
                      key={m.magnitud}
                      magnitud={m.magnitud}
                      titulo={m.titulo}
                      valor={c.estado ? c.estado.control[m.campo] : null}
                      unidad={m.unidad}
                      decimales={m.decimales}
                      consignas={c.consignas}
                      vivo
                      conFranja={false}
                    />
                  ) : (
                    <span key={m.magnitud} />
                  ),
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {resto ? (
        <a href="#cajas" className="tira-cajas-resto" data-tira-resto={tira.resto.atencion + tira.resto.enOrden}>
          {resto}
        </a>
      ) : null}
    </div>
  );
}

const TONO_GRAVEDAD = { grave: "peligro", aviso: "aviso", info: "neutro" } as const;
const FORMA_GRAVEDAD = { grave: "▲", aviso: "●", info: "○" } as const;

/** Qué es cada elemento de la cola, en una palabra (va también por escrito, no solo en color). */
function etiquetaDe(e: ElementoQueToca): string {
  if (e.tipo === "tarea") return e.vencida ? "Tarea vencida" : "Tarea de hoy";
  if (e.tipo === "mantenimiento") return "Mantenimiento";
  if (e.tipo === "pausa" || e.tipo === "fuera_de_servicio") return "Estado";
  if (e.tipo === "copia") return e.gravedad === "grave" ? "Grave" : "Aviso";
  return e.gravedad === "grave" ? "Grave" : e.tipo === "aviso" ? "Aviso" : "Alerta";
}

/**
 * La cola en sus grupos (src/lib/que-toca.ts, `gruposQueToca`): «Urgente», «Las cajas», «Tareas
 * vencidas» y «Para hoy», cada uno con su rótulo (un título de nivel 3, para saltar de uno a
 * otro) y su lista. Los vacíos no salen; con un solo grupo, la lista sin rótulo. A partir de los
 * `enMovil` más urgentes, lo demás va marcado (`que-toca-mas`) y el móvil lo esconde.
 */
function ColaQueToca({ cola, enMovil, ahora_s, zona }: { cola: ElementoQueToca[]; enMovil: number; ahora_s: number; zona: string }) {
  const grupos = gruposQueToca(cola);
  const demas = new Set(cola.slice(enMovil));
  const lista = (elementos: ElementoQueToca[], idTitulo?: string) => (
    <ol className="cola-que-toca lista-limpia" aria-labelledby={idTitulo}>
      {elementos.map((e) => (
        <ElementoCola key={e.clave} e={e} demas={demas.has(e)} ahora_s={ahora_s} zona={zona} />
      ))}
    </ol>
  );
  if (grupos.length === 1) return lista(grupos[0].elementos);
  return (
    <div className="grupos-que-toca">
      {grupos.map((g) => (
        <div key={g.grupo} className={g.elementos.every((e) => demas.has(e)) ? "grupo-que-toca que-toca-mas" : "grupo-que-toca"} data-grupo-que-toca={g.grupo}>
          <h3 id={`que-toca-${g.grupo}`} className="grupo-que-toca-titulo">
            {g.rotulo} <span className="grupo-que-toca-cuenta">({g.elementos.length})</span>
          </h3>
          {lista(g.elementos, `que-toca-${g.grupo}`)}
        </div>
      ))}
    </div>
  );
}

/** Un elemento de «Qué toca ahora», con sus acciones: formularios y enlaces, sin JavaScript. */
function ElementoCola({ e, demas, ahora_s, zona }: { e: ElementoQueToca; demas: boolean; ahora_s: number; zona: string }) {
  const t = e.tarea;
  return (
    <li className={demas ? "que-toca que-toca-mas" : "que-toca"} data-que-toca={e.tipo} data-gravedad={e.gravedad} data-clave={e.clave} data-tarea={t?.id}>
      {t && t.mantenimiento === null ? (
        // La casilla de la tarea, delante, como en la lista de tareas.
        <form action={completar} className="que-toca-hecha">
          <input type="hidden" name="id" value={t.id} />
          <BotonHecha titulo={t.titulo} />
        </form>
      ) : (
        <span className="que-toca-marca" data-gravedad={e.gravedad} aria-hidden="true">
          {FORMA_GRAVEDAD[e.gravedad]}
        </span>
      )}
      <div className="que-toca-cuerpo">
        <p>
          <Chip tono={TONO_GRAVEDAD[e.gravedad]} className="que-toca-etiqueta">
            {etiquetaDe(e)}
          </Chip>{" "}
          <strong>{e.titulo}</strong>
        </p>
        <p className="meta">
          {e.caja ? <Link href={`/estaciones/${e.caja.id}`}>{e.caja.nombre}</Link> : null}
          {e.caja && (e.detalle || t || e.desde !== null) ? " · " : null}
          {t ? (
            <>
              {TIPOS_TAREA[t.tipo]} · {textoVence(t, ahora_s, zona)}
              {t.cultivo_nombre ? ` · ${t.cultivo_nombre}` : ""}
            </>
          ) : (
            <>
              {e.detalle}
              {e.desde !== null ? `${e.detalle ? " · " : ""}desde hace ${haceCuanto(e.desde, ahora_s * 1000)}` : null}
            </>
          )}
        </p>
        {t?.detalle ? <p className="meta">{t.detalle}</p> : null}
      </div>
      <div className="que-toca-acciones fila fila-continua hueco-4">
        {t ? (
          <>
            {t.mantenimiento !== null ? (
              // Hacer la tarea de un aviso de mantenimiento lo apunta a la vez.
              <form action={t.estacion_id !== null ? completarConMantenimiento : completar}>
                <input type="hidden" name="id" value={t.id} />
                <Boton type="submit" variante="secundario" tamano="pequeno" data-hecha-y-apuntada={t.estacion_id !== null || undefined}>
                  {t.estacion_id !== null ? "Hecha y apuntar" : "Hecha"}
                </Boton>
              </form>
            ) : null}
            <form action={posponer}>
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="dias" value="1" />
              <Boton type="submit" variante="discreto" tamano="pequeno" data-posponer title="Pasarla a mañana (o un día más)" aria-label={`Mañana (pasar «${t.titulo}» un día)`}>
                Mañana
              </Boton>
            </form>
          </>
        ) : null}
        {e.apuntar ? (
          <BotonEnlace href={e.apuntar.href} variante="secundario" tamano="pequeno" data-apuntar>
            {e.apuntar.texto}
          </BotonEnlace>
        ) : null}
        {e.ir ? (
          <Link href={e.ir.href} data-ir>
            {e.ir.texto}
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/** Minutos de lecturas que hacen falta para la tendencia de una medida (src/lib/medida.ts): dos ventanas de 10 separadas media hora. */
const MINUTOS_TENDENCIA = 45;

/** La tendencia de las tres medidas de una caja, con sus lecturas por minuto de los últimos tres cuartos de hora. */
function tendenciasDe(puntos: readonly PuntoReciente[], ahora_s: number): FilaCaja["tendencias"] {
  return Object.fromEntries(MEDIDAS_TARJETA.map((m) => [m.magnitud, tendencia(puntos.map((p) => ({ t: p.t, v: p[m.campo] })), ahora_s, m.magnitud)]));
}

/**
 * Panel de inicio, como cuadro de mandos. En el móvil, primero la tira con el estado de las cajas
 * (`TiraDeCajas`) y «Qué toca ahora» con tres asuntos y «Ver los N». Arriba lo urgente: con más de `UMBRAL_RESUMEN` cajas,
 * la franja con cuántas hay en cada estado (cada cifra filtra la lista), y «Qué toca ahora», una
 * sola cola con las tareas que tocan y lo que pasa en las cajas, cada cosa una vez y como mucho
 * `MAXIMO_QUE_TOCA` (el resto, tras «ver todo»). Debajo, las cajas con su estado en vivo, por
 * gravedad y agrupadas por zona, en dos densidades (src/lib/inicio.ts): «tarjetas» (una tesela
 * por caja: medidas con su franja, salidas, cultivos y plazas libres) o «compacta» (una fila por
 * caja, `CajasCompactas`). Después lo próximo y «Lo último», que desde unos 1600 px van en un
 * lateral.
 *
 * Se repinta cada pocos segundos: lo que lee de la base son consultas de todas las cajas a la
 * vez, nunca una por caja o por cultivo (tests/consultas-inicio.test.ts lo comprueba).
 */
export async function PanelInicio({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  await cargarVista();
  const zona = zonaHoraria();
  const r = recolector();
  // Sin las pospuestas en el centro de alertas: vuelven solas al vencer su plazo.
  const alertas = alertasPendientes();
  const estaciones = listarEstaciones();
  // Primeros pasos: con la web recién instalada, lo que falta por hacer (src/lib/primeros-pasos.ts).
  // En la demo no: sus botones escriben y la demo ya viene con todo hecho. Descartados, ni se miran.
  const pasosPrimerUso = modoDemo() || primerosPasosDescartados() ? [] : primerosPasos(datosPrimerosPasos(estaciones));
  const conPrimerosPasos = mostrarPrimerosPasos(pasosPrimerUso, false);
  const instantaneas = await Promise.all(estaciones.map(async (estacion) => ({ estacion, ...(await r.instantanea(estacion)) })));
  const ahora = horaDeLosDatos(instantaneas);
  const ahora_s = Math.floor(ahora / 1000);
  const enCurso = cultivosEnCursoPorCaja();
  const porCaja = alertasPorCaja(alertas);
  const cajas = instantaneas.map((i) => ({
    ...i,
    cultivos: enCurso.get(i.estacion.id) ?? [],
    deLaCaja: porCaja.get(i.estacion.id) ?? [],
  }));
  const conCultivo = cajas.filter((c) => c.cultivos.length > 0);
  const conSitio = cajas.filter((c) => c.cultivos.length < c.estacion.plazas);

  // «Qué toca ahora»: las tareas vencidas y de hoy y lo que pasa en las cajas, en una cola.
  const hoy = inicioDelDia(ahora_s, zona);
  const cola = colaQueToca({
    cajas: cajas.map((c) =>
      cajaQueToca({ id: c.estacion.id, nombre: c.estacion.nombre, conexion: c.conexion, estado: c.vivo.estado, alertas: c.deLaCaja, avisos: c.avisos }),
    ),
    tareas: tareasQueTocan(ahora_s, zona),
    inicioHoy_s: hoy,
    // Las copias de seguridad, sin caja: no cuentan en el estado de ninguna.
    sistema: elementosCopias(estadoCopias(), ahoraSegundos()),
  });
  const tareas = resumenTareas(ahora_s, zona);
  // Cuántas cosas de cada caja hay en la cola (sin tareas): la tesela solo dice cuántas.
  const enCola = (id: number) => cola.filter((e) => e.tipo !== "tarea" && e.caja?.id === id);
  // En el inicio, lo más urgente de la cola; el resto está en /tareas y en el centro de alertas.
  // Con «Ver los N» (el enlace del móvil), entera.
  const colaEntera = parametros[PARAMETRO_COLA] === COLA_ENTERA;
  const recortada = recortarQueToca(cola, colaEntera ? cola.length : undefined);
  const resto = textoResto(recortada.resto);

  // Las cajas con su estado general y su estado del resumen: por él se cuentan, se filtran y se ordenan.
  const conEstado = cajas.map((c) => {
    const suyas = enCola(c.estacion.id);
    const general = estadoGeneral({ id: c.estacion.id, conexion: c.conexion, estado: c.vivo.estado, cola: suyas });
    return { ...c, suyas, general, resumen: estadoResumen(general, c.conexion) };
  });
  const cuenta = contarEstados(conEstado);
  const tira = tiraCajas(conEstado.map(cajaTira));
  const zonas = listarZonas();
  const filtro = leerFiltroEstado(parametros[PARAMETRO_ESTADO]);
  const grupos = gruposInicio(conEstado, zonas, filtro);
  const hayZonas = zonas.length > 0 && conEstado.some((c) => c.estacion.zona_id !== null);
  // Con pocas cajas el inicio es el de siempre: sin franja ni conmutador, y en tarjetas.
  const muchas = cajas.length > UMBRAL_RESUMEN;
  const { densidad, elegida } = muchas
    ? leerDensidad(parametros[PARAMETRO_DENSIDAD], (await cookies()).get(COOKIE_DENSIDAD)?.value, cajas.length)
    : { densidad: "tarjetas" as Densidad, elegida: false };
  const pintaTarjeta = (resumen: EstadoResumen) => enTarjeta(densidad, resumen, cajas.length, filtro);
  const hayTarjetas = conEstado.some((c) => pintaTarjeta(c.resumen));

  // Las cuentas atrás de las teselas: la próxima oleada de cada cultivo en curso con oleadas.
  const oleadas = new Map(
    conCultivo.length > 0 ? [...oleadasEnCurso(zona, ahora_s).values()].map((e) => [e.id, cuentaOleada(e)] as const) : [],
  );
  const pasos = proximosPasos();

  // «Lo próximo»: cambios de fase, cosechas esperadas y las tareas de los próximos días.
  const manana = sumarDias(ahora_s, 1, zona);
  const hasta = sumarDias(ahora_s, DIAS_PROXIMOS + 1, zona);
  const cosechas: Extract<ElementoProximo, { tipo: "cosecha" }>[] = [];
  // La línea de tiempo de cada cultivo: la usan las cosechas de «Lo próximo», las teselas y los chips de la fila compacta.
  const lineas = lineasDeTiempo(
    cajas.flatMap((c) => c.cultivos),
    ahora_s,
    zona,
  );
  for (const c of conCultivo) {
    for (const cultivo of c.cultivos) {
      const linea = lineas.get(cultivo.id);
      const actual = linea?.actual;
      if (!actual || !linea.enEspera.some((s) => s.condicion === "hito" && /cosecha/i.test(s.texto))) continue;
      cosechas.push({
        tipo: "cosecha",
        clave: `cosecha:${cultivo.id}`,
        cuando: finDeFase(ahora_s, actual),
        cultivo: { id: cultivo.id, nombre: cultivo.nombre },
        fase: actual.nombre,
      });
    }
  }
  const proximo = loProximo({
    fases: pasos.map((p) => ({
      tipo: "fase" as const,
      clave: `fase:${p.programacion}`,
      cuando: p.cuando,
      cultivo: { id: p.cultivo_id, nombre: p.cultivo },
      caja: p.estacion,
      fase: p.fase,
      aplica: p.aplica,
    })),
    cosechas,
    tareas: tareasPendientes().filter((t) => t.vence !== null && t.vence >= manana && t.vence < hasta),
  });

  // Panel derecho: las consignas de una caja (`?panel=consignas-<id>`), sin salir de aquí.
  const pedido = /^consignas-(\d+)$/.exec(panelPedido(parametros) ?? "");
  const enPanel = pedido ? (cajas.find((c) => c.estacion.id === Number(pedido[1])) ?? null) : null;
  // «Lo último»: las entradas importantes más recientes sin ver (src/lib/lo-ultimo-visto.ts),
  // sin las alertas que siguen activas (esas están en «Qué toca ahora») y las repetidas en una.
  const ultimo = gruposLoUltimo(alertas.map((a) => a.id));
  const fechaHora = formatoFecha("diaSemanaHora", zona);
  const fecha = formatoFecha("diaSemanaCorta", zona);
  const resumen = resumenPanel({
    cultivos: conCultivo.reduce((n, c) => n + c.cultivos.length, 0),
    cajas: conCultivo.length,
    alertas: alertas.length,
    plazasLibres: conSitio.reduce((n, c) => n + c.estacion.plazas - c.cultivos.length, 0),
  });
  // El resumen del día: tareas, cambios de fase, y cajas fuera de consigna.
  const resumenDia = gruposResumenDia(
    datosResumenDia(
      estaciones,
      pasos.map((p) => ({ cultivo_id: p.cultivo_id, cultivo: p.cultivo, fase: p.fase, cuando: p.cuando })),
      alertas.length,
      ahora_s,
      zona,
    ),
    ahora_s,
    zona,
  );
  const arrastrable = cajas.length > 1;
  const nombreZona = new Map(zonas.map((z) => [z.id, z.nombre]));
  // Lo que solo pintan las teselas (el depósito y las portadas) y lo que solo pintan las filas (la
  // tendencia), leído de una vez para las cajas que van en cada forma.
  const pintadas = grupos.flatMap((g) => g.cajas);
  const enTeselas = pintadas.filter((c) => pintaTarjeta(c.resumen));
  const depositos = datosDepositos(
    enTeselas.map((c) => c.estacion.id),
    ahora_s,
  );
  const portadas = portadasDeCultivos(enTeselas.flatMap((c) => c.cultivos.map((cultivo) => cultivo.id)));
  const recientes = lecturasRecientes(
    pintadas.filter((c) => !pintaTarjeta(c.resumen) && c.conexion === "conectada" && c.vivo.estado).map((c) => c.estacion.id),
    ahora_s - MINUTOS_TENDENCIA * 60,
    ahora_s,
  );
  const tesela = (c: (typeof conEstado)[number]) => (
    <TeselaCaja
      key={c.estacion.id}
      caja={{
        estacion: c.estacion,
        cultivos: c.cultivos,
        conexion: c.conexion,
        estado: c.vivo.estado,
        consignas: c.vivo.consignas,
        alertas: c.suyas.filter((e) => e.gravedad !== "info").length,
        alertaGrave: c.suyas.some((e) => e.gravedad === "grave"),
        general: c.general,
        deposito: depositos.get(c.estacion.id)!,
      }}
      ahora_s={ahora_s}
      zona={zona}
      parametros={parametros}
      arrastrable={arrastrable}
      oleadas={oleadas}
      lineas={lineas}
      portadas={portadas}
    />
  );
  const fila = (c: (typeof conEstado)[number]): FilaCaja => ({
    id: c.estacion.id,
    nombre: c.estacion.nombre,
    zona: c.estacion.zona_id !== null ? (nombreZona.get(c.estacion.zona_id) ?? null) : null,
    conexion: c.conexion,
    general: c.general,
    resumen: c.resumen,
    estado: c.vivo.estado,
    consignas: c.vivo.consignas,
    tendencias: recientes.has(c.estacion.id) ? tendenciasDe(recientes.get(c.estacion.id)!, ahora_s) : {},
    cultivos: c.cultivos.map((cultivo) => {
      const actual = lineas.get(cultivo.id)?.actual ?? null;
      return { id: cultivo.id, nombre: cultivo.nombre, fase: actual?.nombre ?? null, dia: actual?.dia ?? null };
    }),
  });
  const haySecundario = conCultivo.length > 0 || proximo.length > 0 || ultimo.length > 0;

  const secundario = (
    <>
      {conCultivo.length > 0 || proximo.length > 0 ? (
        <Seccion
          id="proximos"
          className="lo-proximo"
          data-proximos={proximo.length}
          titulo="Lo próximo"
          cabeza="tarjeta"
          acciones={<Link href="/calendario">Calendario</Link>}
        >
          {proximo.length === 0 ? (
            <EstadoVacio
              para="Los cambios de fase, las cosechas que se esperan y las tareas de los próximos días."
              accion={
                <BotonEnlace href="/flujo" variante="secundario">
                  Abrir el flujo de fases
                </BotonEnlace>
              }
            >
              No hay nada programado. Los cambios de fase se programan solos al empezar un cultivo con receta, o a mano desde la
              página de cada cultivo.
            </EstadoVacio>
          ) : (
            <ol className="lista-pasos">
              {proximo.map((p) => (
                <li key={p.clave} data-proximo={p.tipo}>
                  {p.cuando !== null ? (
                    <time dateTime={new Date(p.cuando * 1000).toISOString()}>
                      {p.tipo === "fase" ? fechaHora.format(new Date(p.cuando * 1000)) : fecha.format(new Date(p.cuando * 1000))}
                      {p.tipo === "cosecha" ? " (aprox.)" : ""}
                    </time>
                  ) : (
                    <span className="meta">Sin fecha</span>
                  )}
                  {p.tipo === "fase" ? (
                    <span>
                      <Link href={`/cultivos/${p.cultivo.id}`}>{p.cultivo.nombre}</Link> pasa a <strong>{p.fase}</strong> en {p.caja}
                      {p.aplica ? "" : " (solo se anota: en la caja manda otro cultivo)"}
                    </span>
                  ) : p.tipo === "cosecha" ? (
                    <span>
                      Cosecha de <Link href={`/cultivos/${p.cultivo.id}`}>{p.cultivo.nombre}</Link>, al final de <strong>{p.fase}</strong>
                    </span>
                  ) : (
                    <span>
                      Tarea: {p.tarea.titulo}
                      {p.tarea.cultivo_nombre ? ` (${p.tarea.cultivo_nombre})` : p.tarea.estacion_nombre ? ` (${p.tarea.estacion_nombre})` : ""}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Seccion>
      ) : null}

      {ultimo.length > 0 ? (
        <Seccion
          id="lo-ultimo"
          className="lo-ultimo"
          aria-labelledby="titulo-lo-ultimo"
          data-lo-ultimo={ultimo.length}
          titulo="Lo último"
          idTitulo="titulo-lo-ultimo"
          cabeza="tarjeta"
          acciones={
            <>
              {/* Hasta la más reciente que se ve: lo que llegue después sigue saliendo. */}
              <form action={marcarLoUltimoVisto} className="marcar-todo-visto">
                <input type="hidden" name="ts" value={ultimo[0].entradas[0].ts} />
                <input type="hidden" name="clave" value={ultimo[0].entradas[0].clave} />
                <Boton type="submit" variante="secundario" tamano="pequeno" data-marcar-todo-visto>
                  Marcar todo como visto
                </Boton>
              </form>
              <Link href="/actividad">Ver toda la actividad</Link>
            </>
          }
        >
          <ListaActividad
            grupos={ultimo}
            zona={zona}
            ahora={ahora_s}
            accion={(g) => (
              <form action={marcarEntradaVista}>
                {g.entradas.map((e) => (
                  <input key={e.clave} type="hidden" name="entrada" value={textoCursor(e)} />
                ))}
                <Boton
                  type="submit"
                  variante="secundario"
                  tamano="pequeno"
                  data-marcar-visto={g.principal.clave}
                  aria-label={`Marcar como visto: ${g.principal.nombre}, ${tituloGrupo(g)}${g.entradas.length > 1 ? ` (${g.entradas.length} entradas)` : ""}`}
                >
                  Marcar como visto
                </Boton>
              </form>
            )}
          />
        </Seccion>
      ) : null}
    </>
  );

  return (
    <>
      <CabeceraSeccion
        className="cabecera-panel"
        titulo="Cultivos en marcha"
        debajo={
          cajas.length > 0 ? (
            <>
              <ResumenDia grupos={resumenDia} enCola={cola.length} />
              <p className="resumen-portada" data-resumen>
                {resumen}
              </p>
            </>
          ) : null
        }
        acciones={
          <span className="acciones-cabecera-panel fila hueco-4">
            <AutoRefresco segundos={5} segundosLecturas={segundosDeLecturas(cajas.length, 5)} datos={ahora} zona={zona} />
            {/* Un <a> y no el enlace de la web: la vista de pared se pinta sin la barra, y eso
                lo decide el layout, que solo se vuelve a pintar con una carga completa. */}
            <a href={conRutaBase("/pared")} className="enlace-panel enlace-pared" data-enlace-pared>
              Vista de pared
            </a>
            {cajas.length > 0 ? (
              <EnlacePanel ruta={rutaInicio()} parametros={parametros} panel="pared" comoEnlace className="enlace-panel enlace-pared">
                Enlace para una pantalla
              </EnlacePanel>
            ) : null}
          </span>
        }
      />

      {muchas ? <ResumenEstados cuenta={cuenta} total={cajas.length} filtro={filtro} parametros={parametros} /> : null}

      {cajas.length > 0 ? <TiraDeCajas tira={tira} /> : null}

      {/* Sin cajas, los primeros pasos son lo primero; con ellas, van debajo de «Qué toca ahora». */}
      {conPrimerosPasos && cajas.length === 0 ? <PrimerosPasos pasos={pasosPrimerUso} /> : null}

      {cajas.length === 0 ? (
        <EstadoVacio
          data-sin-estaciones
          dibujo="caja"
          para="Aquí se siguen los cultivos en marcha de cada caja: su clima, su fase y lo que toca hacer."
          accion={<BotonEnlace href="/estaciones">Dar de alta una estación</BotonEnlace>}
        >
          Todavía no hay ninguna estación dada de alta: sin ella no hay cajas ni cultivos que seguir.
        </EstadoVacio>
      ) : null}

      {/* Lo principal (las cajas y la cola) y lo secundario (lo próximo y lo último): uno
          debajo del otro y, desde unos 1600 px de ventana, lo secundario en un lateral
          (paginas/inicio.css). */}
      {cajas.length > 0 ? (
        <div className="panel-inicio">
          <div className="panel-principal">
            <Seccion
              id="que-toca"
              className="que-toca-ahora"
              data-que-toca-total={cola.length}
              data-que-toca-visibles={recortada.visibles.length}
              titulo="Qué toca ahora"
              cabeza="tarjeta"
              enTarjeta
              acciones={<Link href="/tareas">{tareas.pendientes > 0 ? textoResumenTareas(tareas) : "Tareas"}</Link>}
              ayuda={
                <Ayuda>
                  Las tareas vencidas y las de hoy junto con lo que pasa ahora en las cajas y en las copias de seguridad, lo más
                  urgente arriba. Cada alerta sale una vez, aquí. Las tareas se hacen o se pasan a mañana desde aquí mismo.
                </Ayuda>
              }
            >
              {cola.length === 0 ? (
                <EstadoVacio data-nada-que-toca>Nada que hacer ahora: ni tareas para hoy ni alertas activas.</EstadoVacio>
              ) : (
                <ColaQueToca cola={recortada.visibles} enMovil={colaEntera ? cola.length : MAXIMO_QUE_TOCA_MOVIL} ahora_s={ahora_s} zona={zona} />
              )}
              {colaEntera || cola.length > MAXIMO_QUE_TOCA_MOVIL ? (
                <p className={colaEntera ? "que-toca-ver" : "que-toca-ver que-toca-ver-todos"}>
                  <Link
                    href={hrefInicio(rutaInicio(), parametros, { [PARAMETRO_COLA]: colaEntera ? null : COLA_ENTERA }, "que-toca")}
                    scroll={false}
                    data-ver-cola={colaEntera ? "menos" : "entera"}
                  >
                    {colaEntera ? "Ver solo lo más urgente" : `Ver los ${cola.length}`}
                  </Link>
                </p>
              ) : null}
              {resto ? (
                // Lo que no cabe en el inicio: las tareas siguen en su página y lo de las cajas, en el centro de alertas.
                <p className="que-toca-resto meta" data-que-toca-resto={cola.length - recortada.visibles.length}>
                  {resto}{" "}
                  <span className="que-toca-resto-enlaces">
                    {recortada.resto.tareas > 0 ? <Link href="/tareas">Ver todas las tareas</Link> : null}
                    {recortada.resto.alertas > 0 ? <Link href="/actividad/alertas">Ver todas las alertas</Link> : null}
                  </span>
                </p>
              ) : null}
            </Seccion>

            {conPrimerosPasos ? <PrimerosPasos pasos={pasosPrimerUso} /> : null}

            <Seccion
              id="cajas"
              className="cajas-ahora"
              data-cajas={cajas.length}
              data-densidad={densidad}
              titulo="Las cajas, ahora"
              tituloSoloLector
            >
              {elegida ? <RecordarDensidad densidad={densidad} cookie={COOKIE_DENSIDAD} duracion_s={DURACION_DENSIDAD_S} /> : null}
              {muchas ? (
                <div className="cajas-barra" data-cajas-barra>
                  <p className="cajas-barra-cuenta" data-cajas-filtradas={filtro ?? undefined}>
                    {filtro ? (
                      <>
                        <strong>{textoCuenta(filtro, cuenta[filtro])}</strong> de {cajas.length}.{" "}
                        <Link href={hrefInicio(rutaInicio(), parametros, { [PARAMETRO_ESTADO]: null }, "cajas")} scroll={false} data-quitar-filtro-estado>
                          Ver todas
                        </Link>
                      </>
                    ) : (
                      <strong>
                        {cajas.length} cajas{hayZonas ? `, por zona y por gravedad` : ", por gravedad"}
                      </strong>
                    )}
                  </p>
                  <SelectorSegmentado
                    etiqueta="Cómo se ven las cajas"
                    actual={densidad}
                    desplazar={false}
                    data-conmutador-densidad={densidad}
                    opciones={(["tarjetas", "compacta"] as const).map((d) => ({
                      id: d,
                      texto: d === "tarjetas" ? "Tarjetas" : "Compacta",
                      href: hrefInicio(rutaInicio(), parametros, { [PARAMETRO_DENSIDAD]: d }, "cajas"),
                    }))}
                  />
                </div>
              ) : null}
              {arrastrable && conCultivo.length > 0 && hayTarjetas ? <ArrastrarCultivos /> : null}
              {conCultivo.length === 0 ? (
                <EstadoVacio
                  data-sin-cultivos
                  dibujo="sin-cultivos"
                  accion={<BotonEnlace href={enlaceNuevoCultivo()}>Empezar un cultivo</BotonEnlace>}
                >
                  {cajas.length === 1 ? "La estación está dada de alta" : `Las ${cajas.length} estaciones están dadas de alta`}, pero
                  no hay ningún cultivo en marcha.
                </EstadoVacio>
              ) : null}
              {filtro && grupos.length === 0 ? (
                <EstadoVacio motivo="filtro" data-sin-cajas-en-estado>
                  Ahora mismo no hay ninguna caja en ese estado.
                </EstadoVacio>
              ) : null}
              {grupos.map((g) => {
                const enTarjetas = g.cajas.filter((c) => pintaTarjeta(c.resumen));
                const enFilas = g.cajas.filter((c) => !pintaTarjeta(c.resumen));
                const nombre = g.zona?.nombre ?? NOMBRE_SIN_ZONA;
                const idTitulo = `zona-inicio-${g.zona?.id ?? 0}`;
                return (
                  <div key={g.zona?.id ?? 0} className="grupo-zona" data-grupo-zona={g.zona?.id ?? 0} role={hayZonas ? "group" : undefined} aria-labelledby={hayZonas ? idTitulo : undefined}>
                    {hayZonas ? (
                      <div className="grupo-zona-cabecera">
                        <h3 id={idTitulo} className="grupo-zona-titulo">
                          {nombre} <span className="grupo-zona-cuenta">({g.total})</span>
                        </h3>
                        <ResumenGrupo cuenta={g.cuenta} />
                        {/* Todas las de la zona, también las que el filtro por estado no enseña. */}
                        <MenuLote nombre={nombre} ids={conEstado.filter((c) => c.estacion.zona_id === (g.zona?.id ?? null)).map((c) => c.estacion.id)} />
                      </div>
                    ) : null}
                    {enTarjetas.length > 0 ? <div className="teselas-cajas">{enTarjetas.map(tesela)}</div> : null}
                    {enFilas.length > 0 ? (
                      <CajasCompactas
                        titulo={
                          densidad === "compacta"
                            ? hayZonas
                              ? `Cajas de ${nombre}`
                              : "Cajas"
                            : hayZonas
                              ? `Cajas de ${nombre} que van bien`
                              : "Cajas que van bien"
                        }
                        cajas={enFilas.map(fila)}
                      />
                    ) : null}
                  </div>
                );
              })}
            </Seccion>
          </div>
          {haySecundario ? <div className="panel-lateral">{secundario}</div> : null}
        </div>
      ) : null}

      {enPanel ? (
        <PanelDerecho
          id={`consignas-${enPanel.estacion.id}`}
          titulo="Consignas"
          subtitulo={enPanel.estacion.nombre}
          ruta={rutaInicio()}
          parametros={parametros}
        >
          <SeccionConsignas estacion={enPanel.estacion} consignas={enPanel.vivo.consignas} />
        </PanelDerecho>
      ) : null}

      {panelPedido(parametros) === "pared" && cajas.length > 0 ? (
        <PanelDerecho
          id="pared"
          titulo="Enlace para una pantalla"
          subtitulo="La vista de pared para una tablet o un monitor: ábrela ahí y guarda la dirección"
          ruta={rutaInicio()}
          parametros={parametros}
        >
          <GeneradorPared
            zonas={opcionesZona(cajas.map((c) => c.estacion), zonas)}
            densidadInicial={cajas.length > UMBRAL_MOSAICO ? "mosaico" : "columnas"}
          />
        </PanelDerecho>
      ) : null}
    </>
  );
}
