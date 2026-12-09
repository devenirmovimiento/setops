// El panel de inicio: la portada (src/app/page.tsx) en modo normal y `/inicio`
// (src/app/inicio/page.tsx) en modo demo, donde la portada es la promoción (src/lib/demo.ts).
// Las dos páginas son `force-dynamic`: lee la base y el recolector en cada visita.

import Link from "@/app/componentes/enlace";
import { alertasPendientes } from "@/lib/alertas";
import { loUltimo, LO_ULTIMO_LIMITE } from "@/lib/lo-ultimo-visto";
import { depositoSinAgua, fueraDeServicio, type Consignas, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { modoDemo, rutaInicio } from "@/lib/demo";
import { cultivosEnCurso, diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { contextoDe } from "@/lib/explicacion";
import { listarEstaciones } from "@/lib/estaciones";
import type { Magnitud } from "@/lib/portada";
import { progresoFase, proximosPasos, resumenPanel } from "@/lib/panel-cultivos";
import { datosPrimerosPasos, mostrarPrimerosPasos, primerosPasos, primerosPasosDescartados } from "@/lib/primeros-pasos";
import { listarProgramaciones } from "@/lib/programaciones";
import { colaQueToca, finDeFase, loProximo, sinAlertasActivas, type ElementoProximo, type ElementoQueToca } from "@/lib/que-toca";
import { lineaDeTiempo, recetaPorNombre } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ArrastrarCultivos } from "./componentes/arrastrar-cultivos";
import { AutoRefresco } from "./componentes/auto-refresco";
import { AyudaTermino } from "./componentes/ayuda-termino";
import { EstadoConexion } from "./componentes/avisos";
import { Ayuda, NoDisponible, Seccion, EstadoVacio } from "./componentes/compartidos";
import { EnlacePanel, PanelDerecho, panelPedido } from "./componentes/panel-derecho";
import { SeccionConsignas } from "./componentes/seccion-consignas";
import { InsigniaFueraDeServicio } from "./componentes/seccion-servicio";
import { ListaActividad } from "./componentes/lista-actividad";
import { PrimerosPasos } from "./componentes/primeros-pasos";
import { CabeceraSeccion } from "./componentes/cabecera-seccion";
import { EstadoActuador } from "./componentes/estado-actuador";
import { GrupoMedidas, Medida } from "./componentes/medida";
import { BotonHecha } from "./componentes/formulario-tarea";
import { cargarVista } from "@/lib/vista-activa";
import { marcarEntradaVista, marcarLoUltimoVisto } from "./acciones-actividad";
import { completar, completarConMantenimiento, posponer } from "./tareas/acciones";
import { inicioDelDia, resumenTareas, sumarDias, tareasPendientes, tareasQueTocan, textoResumenTareas, textoVence, TIPOS_TAREA } from "@/lib/tareas";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { Tarjeta } from "./componentes/tarjeta";
import { portadaDeCultivo } from "@/lib/fotos";
import { medidasMiniatura, urlFoto } from "@/lib/fotos-formato";
import { formatoFecha } from "@/lib/fechas";
import { haceCuanto } from "@/lib/alertas";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

/** Las tres medidas de la tesela de una caja: las que tienen consigna. */
const MEDIDAS: { magnitud: Magnitud; titulo: string; campo: "humedad_pct" | "co2_ppm" | "temperatura_c"; unidad: string; decimales: number }[] = [
  { magnitud: "humedad", titulo: "Humedad", campo: "humedad_pct", unidad: "%", decimales: 1 },
  { magnitud: "co2", titulo: "CO₂", campo: "co2_ppm", unidad: "ppm", decimales: 0 },
  { magnitud: "temperatura", titulo: "Temperatura", campo: "temperatura_c", unidad: "°C", decimales: 1 },
];

/** Cuántas tareas de los próximos días salen en «Lo próximo» (las de hoy y las vencidas están en la cola). */
const DIAS_PROXIMOS = 3;

/** Las tres medidas en su tamaño compacto, con el indicador de franja. Fuera de servicio no se comparan. */
function MedidasCaja({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const fuera = fueraDeServicio(estado);
  return (
    <GrupoMedidas columnas={3} tamano="compacta" data-medidas data-medidas-tesela>
      {MEDIDAS.map((m) => (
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
          nota={fuera ? "fuera de servicio" : "consignas sin leer"}
        />
      ))}
    </GrupoMedidas>
  );
}

/** Las salidas instaladas, cada una en su punto: icono, forma del estado y nombre. */
function SalidasCaja({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const contexto = contextoDe(estado, consignas);
  const instaladas = Object.entries(estado.actuadores).filter(([, a]) => a.instalado);
  if (instaladas.length === 0) return null;
  return (
    <div className="tesela-salidas" data-salidas={instaladas.filter(([, a]) => a.encendido).length}>
      <h3 className="solo-lector">Salidas</h3>
      <ul className="lista-limpia fila hueco-4">
        {instaladas.map(([id, a]) => (
          <li key={id}>
            <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" />
          </li>
        ))}
      </ul>
    </div>
  );
}

interface DatosCaja {
  estacion: ReturnType<typeof listarEstaciones>[number];
  cultivos: CultivoConTotales[];
  conexion: "conectada" | "desconectada" | "comprobando";
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  alertas: number;
  alertaGrave: boolean;
}

/**
 * Un cultivo dentro de la tesela de su caja: su nombre, la fase con su día y su avance, sus
 * dos acciones (anotar y, con más de una caja, trasladar) y, si tiene fotos, su foto de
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
}: {
  cultivo: CultivoConTotales;
  caja: number;
  ahora_s: number;
  zona: string;
  conManda: boolean;
  arrastrable: boolean;
}) {
  const linea = lineaDeTiempo(listarProgramaciones(cultivo.id), ahora_s, zona, recetaPorNombre(cultivo.receta));
  const fase = linea?.actual ?? null;
  const avance = fase ? progresoFase(fase.dia, fase.de) : null;
  const portada = portadaDeCultivo(cultivo.id);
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
      {avance !== null ? <progress max={100} value={avance} aria-label={`Avance de la fase de ${cultivo.nombre}: ${avance} %`} /> : null}
      <p className="cultivo-en-marcha-acciones meta">
        <Link href={`/cultivos/${cultivo.id}?panel=anotar`} aria-label={`Anotar en ${cultivo.nombre}`}>
          Anotar
        </Link>
        {/* La alternativa al arrastre, a la vista: con el teclado o con el dedo (el arrastre de
            HTML no funciona en una pantalla táctil), el formulario de traslado del cultivo. */}
        {arrastrable ? (
          <Link href={`/cultivos/${cultivo.id}/ajustes#traslado`} data-trasladar aria-label={`Trasladar ${cultivo.nombre} a otra caja`}>
            Trasladar
          </Link>
        ) : null}
      </p>
      {portada ? (
        // Decorativa: el nombre ya enlaza al cultivo. No se arrastra sola (se arrastra la tarjeta).
        // eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión
        <img
          className="cultivo-en-marcha-portada"
          src={urlFoto(portada.id, "miniatura")}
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
 * La tesela de una caja: su estado de conexión, sus tres medidas con su franja, los puntos
 * de sus salidas, sus cultivos (el que manda, primero) y sus plazas libres. Es también el
 * destino del arrastre de un cultivo. Las alertas no se repiten aquí: solo cuántas hay, que
 * llevan a «Qué toca ahora».
 */
function TeselaCaja({
  caja,
  ahora_s,
  zona,
  parametros,
  arrastrable,
}: {
  caja: DatosCaja;
  ahora_s: number;
  zona: string;
  parametros: Record<string, string | string[] | undefined>;
  arrastrable: boolean;
}) {
  const { estacion, cultivos, conexion, estado } = caja;
  const libres = Math.max(0, estacion.plazas - cultivos.length);
  const fuera = estado ? fueraDeServicio(estado) : false;
  const conDatos = conexion === "conectada" && estado !== null;
  return (
    <Tarjeta
      como="section"
      className="tesela-caja"
      nivel={3}
      data-caja={estacion.nombre}
      data-tesela={estacion.id}
      data-conexion-caja={conexion}
      // Destino del arrastre de un cultivo (arrastrar-cultivos.tsx).
      data-soltar-caja={estacion.id}
      data-caja-nombre={estacion.nombre}
      data-plazas-libres={libres}
      titulo={<Link href={`/estaciones/${estacion.id}`}>{estacion.nombre}</Link>}
      junto={
        <span className="tesela-estado fila fila-continua hueco-2">
          {caja.alertas > 0 ? (
            <a href="#que-toca" className="tesela-alertas" data-alertas-caja={caja.alertas}>
              <Chip tono={caja.alertaGrave ? "peligro" : "aviso"}>{caja.alertas === 1 ? "1 alerta" : `${caja.alertas} alertas`}</Chip>
            </a>
          ) : null}
          {fuera ? <InsigniaFueraDeServicio /> : null}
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
            />
          ))}
        </ul>
      ) : null}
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

const TONO_GRAVEDAD = { grave: "peligro", aviso: "aviso", info: "neutro" } as const;
const FORMA_GRAVEDAD = { grave: "▲", aviso: "●", info: "○" } as const;

/** Qué es cada elemento de la cola, en una palabra (va también por escrito, no solo en color). */
function etiquetaDe(e: ElementoQueToca): string {
  if (e.tipo === "tarea") return e.vencida ? "Tarea vencida" : "Tarea de hoy";
  if (e.tipo === "mantenimiento") return "Mantenimiento";
  if (e.tipo === "pausa" || e.tipo === "fuera_de_servicio") return "Estado";
  return e.gravedad === "grave" ? "Grave" : e.tipo === "aviso" ? "Aviso" : "Alerta";
}

/** Un elemento de «Qué toca ahora», con sus acciones: formularios y enlaces, sin JavaScript. */
function ElementoCola({ e, ahora_s, zona }: { e: ElementoQueToca; ahora_s: number; zona: string }) {
  const t = e.tarea;
  return (
    <li className="que-toca" data-que-toca={e.tipo} data-gravedad={e.gravedad} data-clave={e.clave} data-tarea={t?.id}>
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

/**
 * Panel de inicio, como cuadro de mandos: arriba una tesela por caja con su estado en vivo
 * (medidas con su franja, salidas, cultivos y plazas libres); luego una sola cola, «Qué toca
 * ahora», con las tareas que tocan y lo que pasa en las cajas, cada cosa una vez; después lo
 * próximo y «Lo último». Desde unos 1600 px, lo próximo y lo último van en un lateral.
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
  const pasosPrimerUso = primerosPasos(datosPrimerosPasos(estaciones));
  // En la demo no: sus botones escriben y la demo ya viene con todo hecho.
  const conPrimerosPasos = !modoDemo() && mostrarPrimerosPasos(pasosPrimerUso, primerosPasosDescartados());
  const instantaneas = await Promise.all(estaciones.map(async (estacion) => ({ estacion, ...(await r.instantanea(estacion)) })));
  const ahora = horaDeLosDatos(instantaneas);
  const ahora_s = Math.floor(ahora / 1000);
  const cajas = instantaneas.map((i) => {
    const deLaCaja = alertas.filter((a) => a.estacion_id === i.estacion.id);
    return {
      ...i,
      cultivos: cultivosEnCurso(i.estacion.id),
      deLaCaja,
    };
  });
  const conCultivo = cajas.filter((c) => c.cultivos.length > 0);
  const conSitio = cajas.filter((c) => c.cultivos.length < c.estacion.plazas);

  // «Qué toca ahora»: las tareas vencidas y de hoy y lo que pasa en las cajas, en una cola.
  const hoy = inicioDelDia(ahora_s, zona);
  const cola = colaQueToca({
    cajas: cajas.map((c) => {
      const estado = c.vivo.estado;
      const conectada = c.conexion === "conectada";
      return {
        id: c.estacion.id,
        nombre: c.estacion.nombre,
        conexion: c.conexion,
        alertas: c.deLaCaja,
        avisos: c.avisos,
        sinAgua: conectada && depositoSinAgua(estado),
        fueraDeServicio: conectada && estado ? fueraDeServicio(estado) : false,
        pausa_s: conectada && estado?.pausa?.activa ? estado.pausa.restante_s : null,
        rutas: {
          caja: `/estaciones/${c.estacion.id}`,
          placa: rutaPlaca(c.estacion.id),
          mantenimiento: `${rutaSeccion(c.estacion.id, "mantenimiento")}#mantenimiento`,
        },
      };
    }),
    tareas: tareasQueTocan(ahora_s, zona),
    inicioHoy_s: hoy,
  });
  const tareas = resumenTareas(ahora_s, zona);
  // Cuántas cosas de cada caja hay en la cola (sin tareas): la tesela solo dice cuántas.
  const enCola = (id: number) => cola.filter((e) => e.tipo !== "tarea" && e.caja?.id === id);

  // «Lo próximo»: cambios de fase, cosechas esperadas y las tareas de los próximos días.
  const manana = sumarDias(ahora_s, 1, zona);
  const hasta = sumarDias(ahora_s, DIAS_PROXIMOS + 1, zona);
  const cosechas: Extract<ElementoProximo, { tipo: "cosecha" }>[] = [];
  for (const c of conCultivo) {
    for (const cultivo of c.cultivos) {
      const linea = lineaDeTiempo(listarProgramaciones(cultivo.id), ahora_s, zona, recetaPorNombre(cultivo.receta));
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
    fases: proximosPasos().map((p) => ({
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
  // sin las alertas que siguen activas: esas están en «Qué toca ahora».
  const ultimo = sinAlertasActivas(
    loUltimo(LO_ULTIMO_LIMITE + alertas.length),
    alertas.map((a) => a.id),
  ).slice(0, LO_ULTIMO_LIMITE);
  const fechaHora = formatoFecha("diaSemanaHora", zona);
  const fecha = formatoFecha("diaSemanaCorta", zona);
  const resumen = resumenPanel({
    cultivos: conCultivo.reduce((n, c) => n + c.cultivos.length, 0),
    cajas: conCultivo.length,
    alertas: alertas.length,
    plazasLibres: conSitio.reduce((n, c) => n + c.estacion.plazas - c.cultivos.length, 0),
  });
  const arrastrable = cajas.length > 1;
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
                <input type="hidden" name="ts" value={ultimo[0].ts} />
                <input type="hidden" name="clave" value={ultimo[0].clave} />
                <Boton type="submit" variante="secundario" tamano="pequeno" data-marcar-todo-visto>
                  Marcar todo como visto
                </Boton>
              </form>
              <Link href="/actividad">Ver toda la actividad</Link>
            </>
          }
        >
          <ListaActividad
            entradas={ultimo}
            zona={zona}
            ahora={ahora_s}
            accion={(e) => (
              <form action={marcarEntradaVista}>
                <input type="hidden" name="ts" value={e.ts} />
                <input type="hidden" name="clave" value={e.clave} />
                <Boton
                  type="submit"
                  variante="secundario"
                  tamano="pequeno"
                  data-marcar-visto={e.clave}
                  aria-label={`Marcar como visto: ${e.nombre}, ${e.texto}`}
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
            <p className="resumen-portada" data-resumen>
              {resumen}
            </p>
          ) : null
        }
        acciones={
          <span className="acciones-cabecera-panel fila hueco-4">
            <AutoRefresco segundos={5} datos={ahora} zona={zona} />
            {/* Un <a> y no el enlace de la web: la vista de pared se pinta sin la barra, y eso
                lo decide el layout, que solo se vuelve a pintar con una carga completa. */}
            <a href="/pared" className="enlace-panel enlace-pared" data-enlace-pared>
              Vista de pared
            </a>
          </span>
        }
      />

      {conPrimerosPasos ? <PrimerosPasos pasos={pasosPrimerUso} /> : null}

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
              id="cajas"
              className="cajas-ahora"
              data-cajas={cajas.length}
              titulo="Las cajas, ahora"
              tituloSoloLector
            >
              {arrastrable && conCultivo.length > 0 ? <ArrastrarCultivos /> : null}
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
              <div className="teselas-cajas">
                {cajas.map((c) => {
                  const suyas = enCola(c.estacion.id);
                  return (
                    <TeselaCaja
                      key={c.estacion.id}
                      caja={{
                        estacion: c.estacion,
                        cultivos: c.cultivos,
                        conexion: c.conexion,
                        estado: c.vivo.estado,
                        consignas: c.vivo.consignas,
                        alertas: suyas.filter((e) => e.gravedad !== "info").length,
                        alertaGrave: suyas.some((e) => e.gravedad === "grave"),
                      }}
                      ahora_s={ahora_s}
                      zona={zona}
                      parametros={parametros}
                      arrastrable={arrastrable}
                    />
                  );
                })}
              </div>
            </Seccion>

            <Seccion
              id="que-toca"
              className="que-toca-ahora"
              data-que-toca-total={cola.length}
              titulo="Qué toca ahora"
              cabeza="tarjeta"
              enTarjeta
              acciones={<Link href="/tareas">{tareas.pendientes > 0 ? textoResumenTareas(tareas) : "Tareas"}</Link>}
              ayuda={
                <Ayuda>
                  Las tareas vencidas y las de hoy junto con lo que pasa ahora en las cajas, lo más urgente arriba. Cada alerta sale
                  una vez, aquí. Las tareas se hacen o se pasan a mañana desde aquí mismo.
                </Ayuda>
              }
            >
              {cola.length === 0 ? (
                <EstadoVacio data-nada-que-toca>Nada que hacer ahora: ni tareas para hoy ni alertas activas.</EstadoVacio>
              ) : (
                <ol className="cola-que-toca lista-limpia">
                  {cola.map((e) => (
                    <ElementoCola key={e.clave} e={e} ahora_s={ahora_s} zona={zona} />
                  ))}
                </ol>
              )}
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
    </>
  );
}
