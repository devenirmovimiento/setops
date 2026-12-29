import { detalleAlerta, tituloAlerta } from "@/lib/titulo-alerta";
import { haceCuanto, type Alerta, type GravedadAlerta } from "@/lib/alertas";
import { duracion } from "@/lib/duracion";
import type { OpcionesTabla } from "@/lib/tabla";
import { anunciablesDeAlertas } from "@/lib/anuncios";
import { AnuncioNuevos } from "./anuncio";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Chip } from "./chip";
import { Aviso, ListaAvisos } from "./aviso";
import { formatoFecha } from "@/lib/fechas";
import { marcarVista } from "@/app/actividad/alertas/acciones";
import Enlace from "./enlace";
import { Boton } from "./boton";

/**
 * Alertas activas de una estación (src/lib/alertas.ts): lo que lleva mal más que su
 * espera; la lista no se pinta si no hay ninguna. Como los avisos, no es región viva
 * (cambia «desde hace…» en cada refresco): solo se anuncia la alerta que aparece.
 *
 * Las que alguien ya marcó como vistas (`vista_en`, centro de alertas) siguen activas —verlas
 * no las arregla—, pero dejan de ocupar un bloque cada una: van juntas en una línea discreta,
 * con el enlace al centro de alertas. Con `marcar`, cada una nueva lleva su «Marcar como vista»
 * (la acción del centro de alertas, un formulario: funciona sin JavaScript). Con `compactas` (la
 * tarjeta de `/estaciones`), en un hueco estrecho cada una se queda en un renglón: su título y
 * desde cuándo; el detalle, en la página de la caja.
 */
export function AlertasActivas({
  alertas,
  ahora,
  marcar = false,
  compactas = false,
}: {
  alertas: Alerta[];
  ahora: number;
  marcar?: boolean;
  compactas?: boolean;
}) {
  const nuevas = alertas.filter((a) => a.vista_en === null);
  const vistas = alertas.filter((a) => a.vista_en !== null);
  return (
    <>
      <AnuncioNuevos elementos={anunciablesDeAlertas(nuevas)} />
      {alertas.length ? (
        <ListaAvisos etiqueta="Alertas activas" className={compactas ? "avisos-compactos" : undefined}>
          {nuevas.map((a) => (
            <Aviso
              key={a.id}
              como="li"
              tono={a.gravedad === "grave" ? "peligro" : "aviso"}
              titulo={
                compactas ? (
                  <>
                    <span className="aviso-detalle">Alerta: </span>
                    {tituloAlerta(a.titulo)}
                  </>
                ) : (
                  `Alerta: ${tituloAlerta(a.titulo)}`
                )
              }
              data-regla={a.regla}
              acciones={
                marcar ? (
                  <form action={marcarVista}>
                    <input type="hidden" name="id" value={a.id} />
                    <Boton variante="secundario" tamano="pequeno" aria-label={`Marcar como vista la alerta ${tituloAlerta(a.titulo)}`} data-marcar-vista={a.id}>
                      Marcar como vista
                    </Boton>
                  </form>
                ) : undefined
              }
            >
              {compactas ? (
                <span className="aviso-desde">
                  <span className="aviso-detalle">{[detalleAlerta(a.titulo, a.mensaje), "desde "].filter(Boolean).join(" · ")}</span>
                  {`hace ${haceCuanto(a.desde, ahora)}`}
                </span>
              ) : (
                <span>
                  {[detalleAlerta(a.titulo, a.mensaje), `desde hace ${haceCuanto(a.desde, ahora)}`].filter(Boolean).join(" · ")}
                </span>
              )}
            </Aviso>
          ))}
          {vistas.length ? (
            <Aviso como="li" tono="info" enLinea data-alertas-vistas={vistas.length} acciones={<Enlace href="/actividad/alertas">Centro de alertas</Enlace>}>
              <span>
                {vistas.length === 1 ? "Vista, sigue activa: " : `${vistas.length} vistas, siguen activas: `}
                {vistas.map((a, i) => (
                  <span key={a.id} data-regla={a.regla}>
                    {i > 0 ? " · " : null}
                    {tituloAlerta(a.titulo)} (desde hace {haceCuanto(a.desde, ahora)})
                  </span>
                ))}
              </span>
            </Aviso>
          ) : null}
        </ListaAvisos>
      ) : null}
    </>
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
  const formato = formatoFecha("fechaHora", zona);
  const fecha = (s: number) => <time dateTime={new Date(s * 1000).toISOString()}>{formato.format(new Date(s * 1000))}</time>;
  const dura = (a: Alerta) => (a.resuelta_en === null ? null : Math.max(0, a.resuelta_en - a.activada_en));
  return [
    {
      id: "alerta",
      titulo: "Alerta",
      cabeceraDeFila: true,
      orden: (a) => a.titulo,
      texto: (a) => `${tituloAlerta(a.titulo)} ${a.mensaje}`,
      celda: (a) => (
        <>
          {tituloAlerta(a.titulo)}
          <span className="meta mensaje-alerta">{detalleAlerta(a.titulo, a.mensaje)}</span>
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
        <Chip tono={a.gravedad === "grave" ? "peligro" : "aviso"}>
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
