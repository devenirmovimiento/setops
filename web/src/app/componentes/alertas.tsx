import { haceCuanto, type Alerta, type GravedadAlerta } from "@/lib/alertas";
import { duracion } from "@/lib/duracion";
import type { OpcionesTabla } from "@/lib/tabla";
import { anunciablesDeAlertas } from "@/lib/anuncios";
import { AnuncioNuevos } from "./anuncio";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Chip } from "./chip";
import { Aviso, ListaAvisos } from "./aviso";

/**
 * Alertas activas de una estación (src/lib/alertas.ts): lo que lleva mal más que su
 * espera; la lista no se pinta si no hay ninguna. Como los avisos, no es región viva
 * (cambia «desde hace…» en cada refresco): solo se anuncia la alerta que aparece.
 */
export function AlertasActivas({ alertas, ahora }: { alertas: Alerta[]; ahora: number }) {
  return (
    <>
      <AnuncioNuevos elementos={anunciablesDeAlertas(alertas)} />
      {alertas.length ? <ListaAlertas alertas={alertas} ahora={ahora} /> : null}
    </>
  );
}

function ListaAlertas({ alertas, ahora }: { alertas: Alerta[]; ahora: number }) {
  return (
    <ListaAvisos etiqueta="Alertas activas">
      {alertas.map((a) => (
        <Aviso key={a.id} como="li" tono={a.gravedad === "grave" ? "peligro" : "aviso"} titulo={`Alerta: ${a.titulo}`} data-regla={a.regla}>
          <span>
            {a.mensaje} · desde hace {haceCuanto(a.desde, ahora)}
          </span>
        </Aviso>
      ))}
    </ListaAvisos>
  );
}

/** Tabla de alertas resueltas: 10 por página, de la última resuelta a la primera. Parámetros `alertas-…`. */
export const OPCIONES_TABLA_ALERTAS: OpcionesTabla = {
  prefijo: "alertas",
  ordenInicial: { columna: "resuelta", sentido: "desc" },
  porPagina: 10,
  tamanos: [10, 25, 50],
};

const GRAVEDADES_ALERTA: readonly { valor: GravedadAlerta; texto: string }[] = [
  { valor: "grave", texto: "Grave" },
  { valor: "aviso", texto: "Aviso" },
];

/** Columnas de la tabla de alertas resueltas. */
export function columnasAlertasResueltas(zona: string): ColumnaTabla<Alerta>[] {
  const formato = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const fecha = (s: number) => <time dateTime={new Date(s * 1000).toISOString()}>{formato.format(new Date(s * 1000))}</time>;
  const dura = (a: Alerta) => (a.resuelta_en === null ? null : Math.max(0, a.resuelta_en - a.activada_en));
  return [
    {
      id: "alerta",
      titulo: "Alerta",
      cabeceraDeFila: true,
      orden: (a) => a.titulo,
      texto: (a) => `${a.titulo} ${a.mensaje}`,
      celda: (a) => (
        <>
          {a.titulo}
          <span className="meta mensaje-alerta">{a.mensaje}</span>
        </>
      ),
    },
    {
      id: "gravedad",
      titulo: "Gravedad",
      primero: "desc",
      orden: (a) => (a.gravedad === "grave" ? 1 : 0),
      filtro: { valor: (a) => a.gravedad, opciones: GRAVEDADES_ALERTA, todos: "Todas" },
      celda: (a) => (
        <Chip tono={a.gravedad === "grave" ? "peligro" : "aviso"} className="gravedad">
          {a.gravedad}
        </Chip>
      ),
    },
    { id: "activada", titulo: "Activada", primero: "desc", orden: (a) => a.activada_en, celda: (a) => fecha(a.activada_en) },
    {
      id: "resuelta",
      titulo: "Resuelta",
      primero: "desc",
      orden: (a) => a.resuelta_en,
      celda: (a) => (a.resuelta_en === null ? "?" : fecha(a.resuelta_en)),
    },
    {
      id: "duracion",
      titulo: "Duró",
      numerica: true,
      primero: "desc",
      orden: dura,
      celda: (a) => {
        const s = dura(a);
        return s === null ? "?" : duracion(s);
      },
    },
  ];
}

/**
 * Historial de alertas ya resueltas, en una tabla (`TablaDatos`): de la última resuelta a la
 * primera, 10 por página, con búsqueda, filtro por gravedad y orden por cualquier columna. Con
 * `url` (la subsección «Registro»), sus parámetros llevan el prefijo `alertas-`; sin ella, sin controles.
 */
export function AlertasResueltas({ alertas, zona, url }: { alertas: Alerta[]; zona: string; url?: UrlTabla }) {
  return (
    <TablaDatos
      titulo="Alertas resueltas"
      className="alertas-resueltas"
      columnas={columnasAlertasResueltas(zona)}
      filas={alertas}
      clave={(a) => a.id}
      fila={(a) => ({ "data-regla": a.regla, "data-alerta": a.id })}
      url={url ? { ...url, ancla: url.ancla ?? "alertas" } : undefined}
      opciones={OPCIONES_TABLA_ALERTAS}
      buscar="Buscar en las alertas"
      vacio="Ninguna alerta resuelta todavía."
    />
  );
}
