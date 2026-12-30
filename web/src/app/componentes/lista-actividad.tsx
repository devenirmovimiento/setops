// Entradas del centro de actividad (src/lib/centro-actividad.ts): la lista de /actividad,
// por días, y el bloque «Lo último» del panel de inicio. Sin hooks: sirve en el servidor.

import type { ReactNode } from "react";
import Link from "./enlace";
import { diaDe, type DiaActividad, type EntradaActividad, type TipoActividad } from "@/lib/centro-actividad";
import { fechaIso, formatoFecha } from "@/lib/fechas";
import { agruparRepetidas, textoCorte, tituloGrupo, type GrupoActividad } from "@/lib/grupos-actividad";
import { Fecha } from "./fecha";
import { Bloque, claveBloque } from "./bloque";
import { Plegable } from "./plegable";

/** Un icono por tipo, dibujado a mano como los de la barra (icono-nav.tsx). Decorativos: el nombre va al lado. */
const TRAZOS: Record<TipoActividad, ReactNode> = {
  // Alerta: un triángulo con su exclamación.
  alerta: <path d="M10 3l7.5 13h-15zM10 8v3.5M10 14v.01" />,
  // Alerta resuelta: una marca de hecho dentro de un círculo.
  alerta_resuelta: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M6.8 10.2l2.2 2.2 4.2-4.6" />
    </>
  ),
  // Conexión perdida: la señal tachada.
  desconexion: <path d="M3 8a10 10 0 0 1 14 0M5.5 11a6.5 6.5 0 0 1 9 0M10 15v.01M3 3l14 14" />,
  // Conexión recuperada: la señal.
  reconexion: <path d="M3 8a10 10 0 0 1 14 0M5.5 11a6.5 6.5 0 0 1 9 0M8 13.5a3 3 0 0 1 4 0M10 16v.01" />,
  // Reinicio: una flecha en círculo.
  reinicio: <path d="M16 10a6 6 0 1 1-2-4.5M16 3v3.5h-3.5" />,
  // Consignas: dos deslizadores.
  consignas: (
    <>
      <path d="M3 6h14M3 14h14" />
      <circle cx="7" cy="6" r="1.8" />
      <circle cx="13" cy="14" r="1.8" />
    </>
  ),
  // Pausa: dos barras.
  pausa: <path d="M7.5 4.5v11M12.5 4.5v11" />,
  // Servicio: un interruptor.
  servicio: <path d="M10 3v6M6 5.5a6 6 0 1 0 8 0" />,
  // Cambio de fase: una flecha que avanza.
  fase: <path d="M3 10h12M11 6l4 4-4 4" />,
  // Anotación: un lápiz.
  anotacion: <path d="M4 16l1-4 8-8 3 3-8 8zM11.5 5.5l3 3" />,
  // Cosecha: una seta.
  cosecha: (
    <>
      <path d="M3 10a7 6 0 0 1 14 0z" />
      <path d="M8 10v5a2 2 0 0 0 4 0v-5" />
    </>
  ),
  // Medida: una regla.
  medida: <path d="M3 7h14v6H3zM6.5 7v3M10 7v3M13.5 7v3" />,
  // Incidencia: una exclamación dentro de un círculo.
  incidencia: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6.5v4M10 13.5v.01" />
    </>
  ),
  // Tarea creada: una casilla con un más.
  tarea_creada: (
    <>
      <rect x="3.5" y="3.5" width="13" height="13" rx="2" />
      <path d="M10 7v6M7 10h6" />
    </>
  ),
  // Tarea hecha: una casilla marcada.
  tarea_hecha: (
    <>
      <rect x="3.5" y="3.5" width="13" height="13" rx="2" />
      <path d="M6.8 10.2l2.2 2.2 4.2-4.6" />
    </>
  ),
  // Traslado: dos flechas entre cajas.
  traslado: <path d="M3 7h12l-3-3M17 13H5l3 3" />,
  // Inicio de cultivo: un brote.
  cultivo_inicio: <path d="M10 17V9M10 9c0-3 2-5 6-5 0 4-2 6-6 5zM10 11c0-2-1.5-4-5-4 0 3 1.5 4.5 5 4" />,
  // Cierre de cultivo: una caja cerrada.
  cultivo_cierre: (
    <>
      <rect x="3" y="7" width="14" height="10" rx="1" />
      <path d="M2.5 4h15v3h-15zM8 10.5h4" />
    </>
  ),
  // Firmware: un chip.
  firmware: (
    <>
      <rect x="5.5" y="5.5" width="9" height="9" rx="1" />
      <path d="M8 3v2.5M12 3v2.5M8 14.5V17M12 14.5V17M3 8h2.5M3 12h2.5M14.5 8H17M14.5 12H17" />
    </>
  ),
  // Copia de seguridad: un disco.
  copia: (
    <>
      <ellipse cx="10" cy="5" rx="6" ry="2.2" />
      <path d="M4 5v10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2V5M4 10c0 1.2 2.7 2.2 6 2.2s6-1 6-2.2" />
    </>
  ),
  // Canal de aviso: una antena que emite.
  canal: (
    <>
      <circle cx="10" cy="8.5" r="1.3" />
      <path d="M10 10v7M6.5 5a5 5 0 000 7M13.5 5a5 5 0 010 7M4 2.8a8.2 8.2 0 000 11.4M16 2.8a8.2 8.2 0 010 11.4" />
    </>
  ),
  // Regla disparada: un rayo, como en la barra.
  regla: <path d="M11 2.5L4.5 11h5l-1 6.5L15.5 9h-5z" />,
  // Otro evento de la caja: un punto en un círculo.
  evento: (
    <>
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="1.5" />
    </>
  ),
};

export function IconoActividad({ tipo }: { tipo: TipoActividad }) {
  return (
    <svg
      className="icono-actividad"
      data-icono-actividad={tipo}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRAZOS[tipo] ?? TRAZOS.evento}
    </svg>
  );
}

/** Con ella, la hora sale relativa si es cercana («hace 3 h»), como en «Lo último». */
type Relativa = { ahora: number; zona: string };

/** La caja, el cultivo y el sitio del detalle, enlazados y separados por puntos. */
function Donde({ entrada: e, enlace = e.enlace }: { entrada: EntradaActividad; enlace?: EntradaActividad["enlace"] }) {
  return (
    <>
      {e.cultivo ? <Link href={`/cultivos/${e.cultivo.id}`}>{e.cultivo.nombre}</Link> : null}
      {e.cultivo && e.estacion ? " · " : null}
      {e.estacion ? <Link href={`/estaciones/${e.estacion.id}`}>{e.estacion.nombre}</Link> : null}
      {enlace ? (
        <>
          {e.cultivo || e.estacion ? " · " : null}
          <Link href={enlace.href}>{enlace.texto}</Link>
        </>
      ) : null}
    </>
  );
}

/**
 * Una fila de la lista: icono y nombre del tipo, qué pasó (y, en una alerta, debajo lo que
 * añade su mensaje), dónde y cuándo. Si junta varias repetidas (src/lib/grupos-actividad.ts),
 * dice cuántas veces y cuándo fue la última, y se despliega para verlas una a una.
 */
function FilaActividad({
  grupo: g,
  hora,
  relativa,
  nueva = false,
  accion = null,
  corte = textoCorte(g),
}: {
  grupo: GrupoActividad;
  /** Cómo se escribe su hora: solo la hora en la lista por días, fecha y hora en «Lo último». */
  hora: Intl.DateTimeFormat;
  relativa?: Relativa;
  nueva?: boolean;
  /** Algo que hacer con la fila, al final («Marcar como visto» en «Lo último»). */
  accion?: ReactNode;
  /** Lo que se dice de un grupo partido. */
  corte?: string | null;
}) {
  const e = g.principal;
  const varias = g.entradas.length > 1;
  const cuando = (ts: number) =>
    relativa ? <Fecha t={ts} ahora={relativa.ahora} zona={relativa.zona} /> : <time dateTime={fechaIso(ts)}>{hora.format(new Date(ts * 1000))}</time>;
  const enlace = e.enlace ?? g.entradas.find((x) => x.enlace)?.enlace ?? null;
  const titulo = tituloGrupo(g);
  return (
    <li
      className="entrada-actividad"
      data-actividad={e.clave}
      data-tipo={e.tipo}
      data-gravedad={g.gravedad}
      data-importante={g.importante ? "1" : undefined}
      data-nueva={nueva ? "1" : undefined}
      data-con-accion={accion ? "1" : undefined}
      data-grupo={varias ? g.entradas.length : undefined}
    >
      <span className="tipo-actividad">
        <IconoActividad tipo={e.tipo} />
        <span>{e.nombre}</span>
      </span>
      <div className="que-actividad">
        <span>{titulo}</span>
        {e.detalle ? <span className="detalle-actividad">{e.detalle}</span> : null}
        {e.estacion || e.cultivo || enlace ? (
          <span className="donde-actividad">
            <Donde entrada={e} enlace={enlace} />
            {varias ? (
              <span className="cuenta-actividad" data-veces={g.veces}>
                {" · "}
                {g.veces === 1 ? "1 vez" : `${g.veces} veces`}
                {g.sigue || g.viene ? " aquí" : ""}
                {g.veces === 1 ? ", " : ", la última "}
                {relativa ? null : "a las "}
                {cuando(g.ultima)}
                {g.resuelto ? ", ya resuelto" : ""}
              </span>
            ) : null}
          </span>
        ) : null}
        {corte ? (
          <span className="donde-actividad" data-corte>
            {corte}
          </span>
        ) : null}
        {varias ? (
          <Plegable
            forma="discreto"
            resumen={`Ver las ${g.entradas.length} entradas`}
            propsResumen={{ "aria-label": `Ver las ${g.entradas.length} entradas de «${titulo}»` }}
          >
            <ol className="entradas-grupo lista-limpia">
              {g.entradas.map((x) => (
                <li key={x.clave} data-entrada-grupo={x.clave}>
                  <time dateTime={fechaIso(x.ts)}>{hora.format(new Date(x.ts * 1000))}</time>
                  <span>
                    {x.nombre}
                    {/* El título de la alerta ya está arriba: aquí, solo lo que añade cada una. */}
                    {x.tipo === "alerta" || x.tipo === "alerta_resuelta" ? (x.detalle ? `: ${x.detalle}` : "") : `: ${x.texto}`}
                  </span>
                </li>
              ))}
            </ol>
          </Plegable>
        ) : null}
      </div>
      {/* En «Lo último», la hora de un grupo es la de la última, que ya va con su cuenta. */}
      {varias && relativa ? null : cuando(g.entradas[0].ts)}
      {accion ? <span className="accion-actividad">{accion}</span> : null}
    </li>
  );
}

/** Filas sueltas, sin días (el bloque «Lo último» del panel), cada una con su acción si la hay. */
export function ListaActividad({
  grupos,
  zona,
  ahora,
  accion,
}: {
  grupos: readonly GrupoActividad[];
  zona: string;
  /** El momento de referencia (segundos Unix): con él, lo de las últimas horas sale «hace 3 h». */
  ahora?: number;
  accion?: (g: GrupoActividad) => ReactNode;
}) {
  const hora = formatoFecha("fechaHora", zona);
  const relativa = ahora !== undefined ? { ahora, zona } : undefined;
  return (
    <ol className="lista-actividad lista-limpia compacta">
      {grupos.map((g) => (
        <FilaActividad key={g.clave} grupo={g} hora={hora} relativa={relativa} accion={accion?.(g)} corte={g.sigue ? "Hay más, anteriores, en la actividad" : null} />
      ))}
    </ol>
  );
}

/**
 * Entradas por días, cada día con su título (la lista de /actividad), con las repetidas de
 * cada día juntas. `fuera`, las que quedan justo antes y después de la página: si un grupo
 * sigue al otro lado, lo dice.
 */
export function DiasActividad({
  dias,
  zona,
  nuevas = false,
  fuera = {},
}: {
  dias: readonly DiaActividad[];
  zona: string;
  nuevas?: boolean;
  fuera?: { anterior?: EntradaActividad | null; siguiente?: EntradaActividad | null };
}) {
  const hora = formatoFecha("hora", zona);
  // Las de otro día no parten el grupo: ya lo corta el título del día.
  const delDia = (e: EntradaActividad | null | undefined, dia: string) => (e && diaDe(e.ts, zona) === dia ? e : null);
  return (
    <>
      {dias.map((d, i) => (
        <Bloque
          key={d.dia}
          clave={claveBloque("dia", d.dia)}
          titulo={d.titulo}
          nivel={3}
          idTitulo={`dia-${nuevas ? "n" : "a"}-${d.dia}`}
          className="dia-actividad"
          data-dia={d.dia}
        >
          <ol className="lista-actividad lista-limpia">
            {agruparRepetidas(d.entradas, {
              anterior: i === 0 ? delDia(fuera.anterior, d.dia) : null,
              siguiente: i === dias.length - 1 ? delDia(fuera.siguiente, d.dia) : null,
            }).map((g) => (
              <FilaActividad key={g.clave} grupo={g} hora={hora} nueva={nuevas} />
            ))}
          </ol>
        </Bloque>
      ))}
    </>
  );
}
