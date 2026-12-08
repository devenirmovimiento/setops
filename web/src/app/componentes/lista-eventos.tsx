import { EVENTOS_POR_PAGINA, type Evento, type GravedadEvento } from "@/lib/eventos";
import type { EstadoTabla, OpcionesTabla, PaginaTabla } from "@/lib/tabla";
import { Tabla, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Chip } from "@/app/componentes/chip";
import type { TonoChip } from "@/app/componentes/tono";

const TEXTO_GRAVEDAD: Record<GravedadEvento, string> = {
  info: "info",
  aviso: "aviso",
  grave: "grave",
};

const TONO_GRAVEDAD: Record<GravedadEvento, TonoChip> = {
  info: "neutro",
  aviso: "aviso",
  grave: "peligro",
};

/** Insignia con la gravedad de un evento. */
export function InsigniaGravedad({ gravedad }: { gravedad: GravedadEvento }) {
  return (
    <Chip tono={TONO_GRAVEDAD[gravedad] ?? "neutro"} className="gravedad">
      {TEXTO_GRAVEDAD[gravedad] ?? gravedad}
    </Chip>
  );
}

export const GRAVEDADES: readonly { valor: GravedadEvento; texto: string }[] = [
  { valor: "grave", texto: "Grave" },
  { valor: "aviso", texto: "Aviso" },
  { valor: "info", texto: "Info" },
];

/** Tamaños de página del registro de eventos, y el que sale si la URL no dice otro. */
export const OPCIONES_TABLA_EVENTOS: OpcionesTabla = {
  ordenInicial: { columna: "fecha", sentido: "desc" },
  porPagina: EVENTOS_POR_PAGINA,
  tamanos: [25, EVENTOS_POR_PAGINA, 100],
};

/**
 * Columnas del registro de eventos. Ordena y filtra la consulta (`listarEventos`), no la
 * tabla: por eso `orden: true` y el filtro sin `valor`.
 */
export function columnasEventos(zona: string): ColumnaTabla<Evento>[] {
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "medium" });
  return [
    {
      id: "fecha",
      titulo: "Fecha",
      sinEtiqueta: true,
      orden: true,
      primero: "desc",
      celda: (e) => <time dateTime={new Date(e.ts * 1000).toISOString()}>{fecha.format(new Date(e.ts * 1000))}</time>,
    },
    {
      id: "gravedad",
      titulo: "Gravedad",
      sinEtiqueta: true,
      orden: true,
      primero: "desc",
      filtro: { opciones: GRAVEDADES, todos: "Todas" },
      celda: (e) => <InsigniaGravedad gravedad={e.gravedad} />,
    },
    {
      id: "mensaje",
      titulo: "Qué pasó",
      sinEtiqueta: true,
      celda: (e) => <span className="mensaje">{e.mensaje}</span>,
    },
  ];
}

/**
 * Registro de eventos de una estación, en una tabla (`Tabla`). Con `pagina`, `estado` y
 * `url` (la página /estaciones/<id>/eventos) se ordena, se filtra y se pagina desde la URL;
 * con solo `eventos` (el panel) son los últimos, del más nuevo al más viejo, sin controles.
 */
export function ListaEventos({
  eventos,
  zona,
  pagina,
  estado,
  url,
}: {
  eventos: Evento[];
  zona: string;
  pagina?: PaginaTabla<Evento>;
  estado?: EstadoTabla;
  url?: UrlTabla;
}) {
  return (
    <Tabla
      titulo="Eventos"
      className="eventos-tabla"
      columnas={columnasEventos(zona)}
      clave={(e) => e.id}
      fila={(e) => ({ className: `evento-${e.gravedad}`, "data-evento": e.id, "data-tipo": e.tipo })}
      pagina={pagina ?? { filas: eventos, total: eventos.length, sinFiltrar: eventos.length, pagina: 1, paginas: 1, porPagina: 0 }}
      estado={estado}
      url={url}
      opciones={OPCIONES_TABLA_EVENTOS}
      buscar="Buscar en los eventos"
      vacio="Todavía no hay eventos."
    />
  );
}
