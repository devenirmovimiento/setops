import type { Metadata } from "next";
import { alertasPendientes, alertasPorCaja } from "@/lib/alertas";
import { depositoSinAgua, fueraDeServicio, type Consignas, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { cultivosEnCursoPorCaja, diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { listarEstaciones, type Estacion } from "@/lib/estaciones";
import { progresoFase, proximosPasos } from "@/lib/panel-cultivos";
import { medidasDeLaCaja } from "@/lib/piezas-caja";
import {
  elegirCajas,
  leerParametrosPared,
  enlacePared,
  urgenciasPared,
  type UrgenciaPared,
} from "@/lib/pared";
import { contextoDe, ordenarSalidas } from "@/lib/explicacion";
import { MEDIDAS_TARJETA } from "@/lib/magnitudes";
import { lineasDeTiempo, type LineaDeTiempo } from "@/lib/recetas";
import { recolector, type Conexion } from "@/lib/recolector";
import { inicioDelDia, tareasPendientes } from "@/lib/tareas";
import { FORMA_NIVEL, estadoDeCaja, type EstadoGeneralCaja } from "@/lib/estado-general";
import { FORMA_ESTADO_MEDIDA, estadoMedida } from "@/lib/medida";
import { cifra } from "@/lib/grafica";
import { NOMBRE_SIN_ZONA, filtrarPorZona, leerFiltroZona, listarZonas } from "@/lib/zonas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../componentes/auto-refresco";
import { BarraProgreso } from "../componentes/barra-progreso";
import { EstadoActuador } from "../componentes/estado-actuador";
import { EtiquetaEstado } from "../componentes/etiqueta-estado";
import { GrupoMedidas, Medida } from "../componentes/medida";
import { ParedCliente } from "./pared-cliente";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { Aviso } from "@/app/componentes/aviso";
import { formatoFecha } from "@/lib/fechas";
import { EstadoVacio } from "@/app/componentes/compartidos";
import { clasesBoton } from "@/app/componentes/boton";
import { conRutaBase } from "@/lib/ruta-base";

// Lee el estado del recolector y la base de datos en cada visita, como el panel.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Vista de pared" };

const TEXTO_CONEXION: Record<Conexion, string> = {
  conectada: "conectada",
  desconectada: "no responde",
  comprobando: "comprobando…",
};

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

interface DatosCaja {
  estacion: Estacion;
  conexion: Conexion;
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  cultivos: CultivoConTotales[];
  /** La línea de tiempo del cultivo que manda. */
  linea: LineaDeTiempo | null;
  /** Su estado general, el mismo que en el inicio y en «Estaciones» (src/lib/estado-general.ts). */
  general: EstadoGeneralCaja;
}

/**
 * Las medidas (sin CO₂ si la caja no lleva SCD40) en tamaño `enorme` (`Medida`), cada una con su estado frente a la
 * consigna en palabra y forma y su indicador de franja. Fuera de servicio no se comparan.
 */
function Medidas({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const fuera = fueraDeServicio(estado);
  return (
    <GrupoMedidas columnas={1} tamano="enorme">
      {medidasDeLaCaja(MEDIDAS_TARJETA, estado).map((m) => (
        <Medida
          key={m.magnitud}
          magnitud={m.magnitud}
          titulo={m.titulo}
          valor={estado.control[m.campo]}
          unidad={m.unidad}
          // En la pared, la humedad sin decimales: los de la minigráfica.
          decimales={m.decimalesMini}
          consignas={fuera ? null : consignas}
          tamano="enorme"
          vivo
          nota={fuera ? "sin consigna: fuera de servicio" : consignas ? undefined : "consignas sin leer"}
        />
      ))}
    </GrupoMedidas>
  );
}

/** Las salidas instaladas, cada una en su punto compacto: icono, forma del estado y nombre. */
function Salidas({ estado, consignas }: { estado: EstadoEstacion; consignas: Consignas | null }) {
  const contexto = contextoDe(estado, consignas);
  const instaladas = ordenarSalidas(estado.actuadores).filter(([, a]) => a.instalado);
  const encendidas = instaladas.filter(([, a]) => a.encendido).length;
  return (
    <div data-salidas={encendidas}>
      <h3 className="solo-lector">Salidas</h3>
      <ul className="lista-limpia fila hueco-5">
        {instaladas.map(([id, a]) => (
          <li key={id}>
            <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** El cultivo que manda en la caja (fase, día y avance) y los nombres de los demás. */
function Cultivo({ cultivos, linea, ahora_s, zona }: { cultivos: CultivoConTotales[]; linea: LineaDeTiempo | null; ahora_s: number; zona: string }) {
  const [manda, ...otros] = cultivos;
  if (!manda) {
    return (
      <div className="pared-cultivo" data-sin-cultivo>
        <p>Sin cultivo</p>
      </div>
    );
  }
  const fase = linea?.actual ?? null;
  const avance = fase ? progresoFase(fase.dia, fase.de) : null;
  return (
    <div className="pared-cultivo" data-cultivo={manda.nombre}>
      <h3>{manda.nombre}</h3>
      <p data-fase={fase?.nombre}>
        {fase ? (
          <>
            <strong>{fase.nombre}</strong>, día {fase.dia}
            {fase.de !== null ? ` de ${fase.de}` : ""}
          </>
        ) : (
          "Sin receta"
        )}{" "}
        · día {diasTranscurridos(manda.inicio, ahora_s, zona)} del cultivo
      </p>
      {avance !== null ? (
        <BarraProgreso porcentaje={avance} etiqueta="Avance de la fase" tamano="grande" />
      ) : null}
      {otros.length > 0 ? (
        <p data-otros-cultivos={otros.length}>
          <span className="pared-etiqueta">También:</span> {otros.map((c) => c.nombre).join(", ")}
        </p>
      ) : null}
    </div>
  );
}

/** La columna de una caja: nombre, medidas, salidas y cultivo. */
function ColumnaCaja({ caja, ahora_s, zona }: { caja: DatosCaja; ahora_s: number; zona: string }) {
  const { estacion, conexion, estado } = caja;
  const conDatos = conexion === "conectada" && estado !== null;
  return (
    <Tarjeta como="section" className="pared-caja" data-caja={estacion.nombre} data-conexion={conexion} aria-labelledby={`pared-caja-${estacion.id}`}>
      <header className="fila fila-extremos alinear-base">
        <h2 id={`pared-caja-${estacion.id}`}>{estacion.nombre}</h2>
        <EtiquetaEstado
          tono={conexion === "conectada" ? "exito" : conexion === "desconectada" ? "peligro" : "neutro"}
          forma={conexion === "conectada" ? "●" : conexion === "desconectada" ? "■" : "○"}
          className="pared-conexion"
        >
          {TEXTO_CONEXION[conexion]}
        </EtiquetaEstado>
      </header>
      {conDatos ? (
        <>
          <Medidas estado={estado} consignas={caja.consignas} />
          <Salidas estado={estado} consignas={caja.consignas} />
        </>
      ) : (
        <p className="pared-sin-datos" data-sin-datos>
          {conexion === "comprobando" ? "Esperando la primera lectura…" : "La estación no responde: no hay datos de ahora."}
        </p>
      )}
      <Cultivo cultivos={caja.cultivos} linea={caja.linea} ahora_s={ahora_s} zona={zona} />
    </Tarjeta>
  );
}

/**
 * La frase de una tesela del mosaico: lo peor que le pasa a la caja según su estado general, con
 * el texto de `urgenciasPared` si lo tiene (se lee de lejos), y cuántas cosas más hay.
 */
function textoTesela(general: EstadoGeneralCaja, urgencias: readonly UrgenciaPared[]): string {
  // Lo grave va primero en `detalles`: el primero es el peor.
  const [peor] = general.detalles;
  if (!peor) return general.nivel === "sin-datos" ? "Esperando datos…" : general.texto;
  // Las claves de los dos son las mismas: lo que sale en ambos se cuenta una vez.
  const otras = new Set([...general.detalles, ...urgencias].map((x) => x.clave)).size - 1;
  const texto = urgencias.find((u) => u.clave === peor.clave)?.texto.replace(/^Alerta: /, "") ?? peor.titulo;
  return `${texto}${otras > 0 ? ` y ${otras} más` : ""}`;
}

/** La tesela de una caja en el mosaico: estado, nombre, las tres medidas y qué le pasa. */
function TeselaCaja({ caja, urgencias }: { caja: DatosCaja; urgencias: readonly UrgenciaPared[] }) {
  const { estacion, conexion, estado } = caja;
  const { nivel } = caja.general;
  const texto = textoTesela(caja.general, urgencias);
  // Una caja que no responde enseña rayas, no sus últimas cifras como si fueran de ahora.
  const viva = conexion === "conectada" && estado !== null;
  return (
    <section className="pared-tesela" data-caja={estacion.nombre} data-conexion={conexion} data-nivel={nivel} aria-labelledby={`pared-caja-${estacion.id}`}>
      <h2 id={`pared-caja-${estacion.id}`}>
        <span aria-hidden="true">
          {FORMA_NIVEL[nivel]}
        </span>{" "}
        {estacion.nombre}
      </h2>
      <dl>
        {(estado ? medidasDeLaCaja(MEDIDAS_TARJETA, estado) : MEDIDAS_TARJETA).map((m) => {
          const valor = viva ? estado.control[m.campo] : null;
          const frente = viva && !fueraDeServicio(estado) ? estadoMedida(m.magnitud, valor, caja.consignas) : null;
          const fuera = frente === "por debajo" || frente === "por encima" ? frente : null;
          return (
            <div key={m.magnitud} className="pared-tesela-medida" data-medida-tesela={m.magnitud} data-frente={frente ?? undefined}>
              <dt>{m.titulo}</dt>
              <dd>
                {fuera ? (
                  <>
                    <span aria-hidden="true">{FORMA_ESTADO_MEDIDA[fuera]} </span>
                    <span className="solo-lector">{fuera}: </span>
                  </>
                ) : null}
                {valor === null || !Number.isFinite(valor) ? "—" : cifra(valor, m.decimalesMini)} <small>{m.unidad}</small>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="pared-tesela-estado" title={texto}>
        {texto}
      </p>
    </section>
  );
}

/** En mosaico, lo urgente va en cada tesela: arriba, una línea con cuántas cajas piden algo. */
function ResumenMosaico({ graves, avisos, sinDatos, total, ultimoDato, zona }: { graves: number; avisos: number; sinDatos: number; total: number; ultimoDato: number | null; zona: string }) {
  if (graves + avisos + sinDatos === 0) return <Urgente urgencias={[]} ultimoDato={ultimoDato} zona={zona} />;
  const cajas = (n: number) => `${n} ${n === 1 ? "caja" : "cajas"}`;
  return (
    <p className="pared-resumen" data-resumen-mosaico data-graves={graves} data-avisos={avisos}>
      {graves > 0 ? (
        <strong data-gravedad="grave">
          {FORMA_NIVEL.grave} {cajas(graves)} con algo grave
        </strong>
      ) : null}
      {avisos > 0 ? (
        <strong data-gravedad="aviso">
          {FORMA_NIVEL.aviso} {cajas(avisos)} con avisos o en pausa
        </strong>
      ) : null}
      {sinDatos > 0 ? <span>{cajas(sinDatos)} sin datos</span> : null}
      <span data-sin-pendiente={total - graves - avisos - sinDatos}>
        {cajas(total - graves - avisos - sinDatos)} sin nada pendiente
      </span>
    </p>
  );
}

/** Lo urgente arriba y grande; sin nada, la franja discreta de «todo en orden». */
function Urgente({ urgencias, ultimoDato, zona }: { urgencias: UrgenciaPared[]; ultimoDato: number | null; zona: string }) {
  if (urgencias.length === 0) {
    const hora = ultimoDato
      ? formatoFecha("hora", zona).format(new Date(ultimoDato))
      : null;
    return (
      <p className="pared-en-orden" data-en-orden>
        <span aria-hidden="true">✓</span> Todo en orden{hora ? ` · último dato a las ${hora}` : " · aún sin datos"}
      </p>
    );
  }
  return (
    <section className="pared-urgente" aria-labelledby="pared-urgente" data-urgencias={urgencias.length}>
      <h2 id="pared-urgente" className="solo-lector">
        Lo urgente
      </h2>
      <ul className="lista-limpia pila">
        {urgencias.map((u) => (
          <Aviso key={u.clave} como="li" tono={u.grave ? "peligro" : "aviso"} data-urgencia={u.tipo} data-gravedad={u.grave ? "grave" : "aviso"}>
            <strong>{u.caja}</strong>: {u.texto}
          </Aviso>
        ))}
      </ul>
    </section>
  );
}

/**
 * Vista de pared: para dejarla abierta en una tablet o un monitor junto a las cajas y leerla
 * de lejos sin tocar nada. Sin barra lateral (el layout la omite en esta ruta), una columna
 * por caja con lo urgente arriba y las tareas del día y el próximo cambio de fase abajo.
 * `?tema=claro|oscuro|auto` fija el tema (por defecto, oscuro); `?cajas=1,2` y `?zona=3` eligen
 * qué cajas salen, y `?densidad=mosaico` las pone en teselas pequeñas, para verlas todas a la vez
 * cuando son muchas. Se guarda el enlace en el dispositivo (lo arma el panel «Enlace para una
 * pantalla» del inicio, componentes/generador-pared.tsx). Lógica en src/lib/pared.ts.
 */
export default async function Pared({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  const { tema, densidad, cajas: pedidas } = leerParametrosPared(parametros);
  const filtro = leerFiltroZona(parametros.zona, listarZonas());
  const zona = zonaHoraria();
  const r = recolector();
  const alertas = alertasPendientes();
  const estaciones = filtrarPorZona(elegirCajas(listarEstaciones(), pedidas), filtro);
  const filtrada = pedidas !== null || filtro.tipo !== "todas";
  const instantaneas = await Promise.all(estaciones.map(async (estacion) => ({ estacion, ...(await r.instantanea(estacion)) })));
  const ahora = horaDeLosDatos(instantaneas);
  const ahora_s = Math.floor(ahora / 1000);

  const enCurso = cultivosEnCursoPorCaja();
  const mandan = estaciones.flatMap((e) => enCurso.get(e.id)?.slice(0, 1) ?? []);
  const lineas = lineasDeTiempo(mandan, ahora_s, zona);
  const porCaja = alertasPorCaja(alertas);
  const cajas: DatosCaja[] = instantaneas.map((i) => ({
    estacion: i.estacion,
    conexion: i.conexion,
    estado: i.vivo.estado,
    consignas: i.vivo.consignas,
    cultivos: enCurso.get(i.estacion.id) ?? [],
    linea: lineas.get(enCurso.get(i.estacion.id)?.[0]?.id ?? 0) ?? null,
    general: estadoDeCaja({
      id: i.estacion.id,
      nombre: i.estacion.nombre,
      conexion: i.conexion,
      estado: i.vivo.estado,
      alertas: porCaja.get(i.estacion.id) ?? [],
      avisos: i.avisos,
    }),
  }));
  const urgencias = urgenciasPared(
    instantaneas.map((i) => {
      const estado = i.vivo.estado;
      return {
        id: i.estacion.id,
        nombre: i.estacion.nombre,
        conexion: i.conexion,
        // «No responde desde hace 3 min», sin el detalle técnico del error, que no se lee de lejos.
        desconexion: i.avisos.find((a) => a.tipo === "desconectada")?.mensaje.replace(/ \(.*\)$/, "") ?? null,
        alertas: porCaja.get(i.estacion.id) ?? [],
        sinAgua: depositoSinAgua(estado),
        fueraDeServicio: estado ? fueraDeServicio(estado) : false,
        pausa_s: estado?.pausa?.activa ? estado.pausa.restante_s : null,
      };
    }),
  );
  const ultimoDato = instantaneas.reduce<number | null>(
    (max, i) => (i.vivo.ultimaRespuesta !== null && (max === null || i.vivo.ultimaRespuesta > max) ? i.vivo.ultimaRespuesta : max),
    null,
  );

  // Pie: las tareas vencidas y las de hoy (todas, no solo las de estas cajas: son del día), y
  // el próximo cambio de fase de las cajas que se ven.
  const hoy = inicioDelDia(ahora_s, zona);
  const tareas = tareasPendientes().filter((t) => t.vence !== null && t.vence <= hoy);
  const MAX_TAREAS = 4;
  const ids = new Set(estaciones.map((e) => e.id));
  const proximo = proximosPasos(50).find((p) => ids.has(p.estacion_id)) ?? null;
  const fechaHora = formatoFecha("diaSemanaHora", zona);

  // En mosaico, las que piden algo van primero (lo grave antes) y no rotan nunca.
  const enMosaico = densidad === "mosaico" && cajas.length > 0;
  const porCajaUrgencias = new Map<number, UrgenciaPared[]>();
  for (const u of urgencias) porCajaUrgencias.set(u.cajaId, [...(porCajaUrgencias.get(u.cajaId) ?? []), u]);
  const suyas = (c: DatosCaja) => porCajaUrgencias.get(c.estacion.id) ?? [];
  const graves = cajas.filter((c) => c.general.nivel === "grave");
  const conAviso = cajas.filter((c) => c.general.nivel === "aviso" || c.general.nivel === "parada");
  const tranquilas = cajas.filter((c) => c.general.nivel === "bien" || c.general.nivel === "sin-datos");
  const sinDatos = cajas.filter((c) => c.general.nivel === "sin-datos").length;
  const vencidas = tareas.filter((t) => t.vence! < hoy).length;

  return (
    <div className="pared" data-tema-pared={tema} data-vista-pared={enMosaico ? "mosaico" : "columnas"}>
      <h1 className="solo-lector">Vista de pared</h1>
      <ParedCliente
        barra={
          <>
            <span className="pared-marca">setops</span>
            {filtro.tipo !== "todas" ? <span data-zona-pared>{filtro.tipo === "zona" ? filtro.zona.nombre : NOMBRE_SIN_ZONA}</span> : null}
            <AutoRefresco segundos={5} datos={ahora} zona={zona} pared />
          </>
        }
        mosaico={enMosaico ? { fijas: graves.length + conAviso.length } : null}
        urgente={
          enMosaico ? (
            <ResumenMosaico graves={graves.length} avisos={conAviso.length} sinDatos={sinDatos} total={cajas.length} ultimoDato={ultimoDato} zona={zona} />
          ) : (
            <Urgente urgencias={urgencias} ultimoDato={ultimoDato} zona={zona} />
          )
        }
        cajas={
          cajas.length === 0
            ? [
                <div key="vacio" className="pared-vacia">
                  <EstadoVacio
                    data-sin-estaciones
                    dibujo="caja"
                    motivo={filtrada ? "filtro" : "todavia"}
                    accion={
                      <a href={conRutaBase(filtrada ? enlacePared({ densidad, tema }) : "/estaciones")} className={clasesBoton({ variante: "secundario" })}>
                        {filtrada ? "Ver todas las cajas" : "Dar de alta una estación"}
                      </a>
                    }
                  >
                    {filtro.tipo !== "todas" ? "No hay ninguna caja en esa zona." : pedidas ? "Ninguna de las cajas de la dirección existe." : "Todavía no hay ninguna caja dada de alta."}
                  </EstadoVacio>
                </div>,
              ]
            : enMosaico
              ? [...graves, ...conAviso, ...tranquilas].map((c) => <TeselaCaja key={c.estacion.id} caja={c} urgencias={suyas(c)} />)
              : cajas.map((c) => <ColumnaCaja key={c.estacion.id} caja={c} ahora_s={ahora_s} zona={zona} />)
        }
        pie={
          <>
            <div data-tareas={tareas.length}>
              <h2>Tareas de hoy</h2>
              {enMosaico && tareas.length > 0 ? (
                // El sitio es para las cajas: solo cuántas.
                <p>{[vencidas > 0 ? `▲ ${vencidas} ${vencidas === 1 ? "vencida" : "vencidas"}` : null, tareas.length > vencidas ? `${tareas.length - vencidas} para hoy` : null].filter(Boolean).join(" · ")}</p>
              ) : tareas.length === 0 ? (
                <p>Nada pendiente para hoy.</p>
              ) : (
                <ul>
                  {tareas.slice(0, MAX_TAREAS).map((t) => (
                    <li key={t.id} data-tarea={t.vence! < hoy ? "vencida" : "hoy"}>
                      {t.vence! < hoy ? (
                        <strong>
                          <span aria-hidden="true">▲</span> Vencida:{" "}
                        </strong>
                      ) : null}
                      {t.titulo}
                      {t.cultivo_nombre ? ` (${t.cultivo_nombre})` : t.estacion_nombre ? ` (${t.estacion_nombre})` : ""}
                    </li>
                  ))}
                  {tareas.length > MAX_TAREAS ? <li>y {tareas.length - MAX_TAREAS} más</li> : null}
                </ul>
              )}
            </div>
            <div data-proximo={proximo ? proximo.programacion : undefined}>
              <h2>Próximo cambio de fase</h2>
              {proximo ? (
                <p>
                  <strong>{proximo.cultivo}</strong> pasa a <strong>{proximo.fase}</strong> en {proximo.estacion}, el{" "}
                  <time dateTime={new Date(proximo.cuando * 1000).toISOString()}>{fechaHora.format(new Date(proximo.cuando * 1000))}</time>
                </p>
              ) : (
                <p>Ninguno programado.</p>
              )}
            </div>
          </>
        }
      />
    </div>
  );
}
