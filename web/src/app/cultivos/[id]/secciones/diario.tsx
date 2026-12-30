// «Diario» de un cultivo: las anotaciones, con su búsqueda y sus fotos en miniatura, y el
// panel derecho de editar una (`?panel=editar-anotacion-<id>`, `PanelEditarAnotacion`). La
// galería está en su pestaña, Fotos (fotos.tsx).
//
// Va por páginas de 50, de la más reciente a la más antigua, con un cursor en la URL
// (`?antes=<ts>_<id>`, como /actividad) que conserva el filtro: «Ver anteriores» es un
// enlace y funciona sin JavaScript. Un enlace a una anotación concreta lleva
// `?anotacion=<id>` (`enlaceAnotacion`) y abre la página que la contiene.

import { BotonEnlace } from "@/app/componentes/boton";
import Link from "@/app/componentes/enlace";
import {
  ANOTACIONES_POR_PAGINA,
  TIPOS_ANOTACION,
  anotacionDeCultivo,
  contarAnotaciones,
  cursorDeAnotacion,
  fechaHoraFormulario,
  leerCursorAnotacion,
  paginaAnotaciones,
  textoCursorAnotacion,
  type Anotacion,
  type CursorAnotacion,
} from "@/lib/cultivos";
import { buscarAnotaciones, etiquetasDe, fotosDeAnotaciones } from "@/lib/diario";
import type { Foto } from "@/lib/fotos";
import { medidasPropias } from "@/lib/medidas-cultivo-datos";
import {
  describirFiltro,
  hayFiltro,
  parametrosFiltro,
  textoResultado,
} from "@/lib/diario-filtro";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { enlaceAnotar } from "@/lib/secciones-cultivo";
import { enlaceCon } from "@/lib/vista";
import { borrarAnotacion, borrarFoto } from "../../acciones";
import { AnclaAnotacion } from "../../../componentes/ancla-anotacion";
import { BotonConfirmar } from "../../../componentes/boton-confirmar";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { EtiquetasAnotacion, FiltroDiarioFormulario, InsigniaAnotacion } from "../../../componentes/filtro-diario";
import { BotonBorrar, MenuAcciones } from "../../../componentes/menu-acciones";
import { FormularioAnotacion } from "../../../componentes/formularios-cultivo";
import { EnlacePanel, PanelDerecho, enlacePanel } from "../../../componentes/panel-derecho";
import { ilustracionDeEspecie } from "../../../componentes/ilustracion";
import { nombreOleada } from "../../../componentes/rendimiento-cultivo";
import { textoMedida } from "@/lib/cosecha";
import { seCosecha, vocabulario } from "@/lib/tipo-cultivo";
import type { ContextoCultivo, ParametrosBusqueda, PintoresCultivo } from "./contexto";
import { conRutaBase } from "@/lib/ruta-base";

/** El id del panel derecho que edita la anotación `id`. */
export const panelEditarAnotacion = (id: number) => `editar-anotacion-${id}`;

/** La anotación que pide editar el `?panel=` de la URL, o `null`. */
export function anotacionDelPanel(panel: string | null): number | null {
  const m = panel ? /^editar-anotacion-(\d{1,9})$/.exec(panel) : null;
  return m ? Number(m[1]) : null;
}

const uno = (p: ParametrosBusqueda, k: string): string | undefined => {
  const v = p[k];
  return Array.isArray(v) ? v[0] : v;
};

/** La página del diario con el mismo filtro y, si se da, otro cursor; sin panel ni anotación pedida. */
function urlPaginaDiario(ruta: string, p: ParametrosBusqueda, cursor: CursorAnotacion | null): string {
  const quedan: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === "antes" || k === "anotacion" || k === "panel" || v === undefined) continue;
    quedan[k] = Array.isArray(v) ? v : [v];
  }
  if (cursor) quedan.antes = [textoCursorAnotacion(cursor)];
  return enlaceCon(ruta, quedan, "diario");
}

/**
 * Lo que pinta el diario en esta petición: una página de anotaciones (las que cumplen el
 * filtro, si lo hay), sus fotos, el cursor de la siguiente y, con filtro, cuántas lo cumplen.
 */
function paginaDelDiario(ctx: ContextoCultivo) {
  const { cultivo, pagina, zona, filtro, parametros } = ctx;
  const filtrando = hayFiltro(filtro) && pagina === "diario";
  let antes = leerCursorAnotacion(uno(parametros, "antes"));
  // `?anotacion=<id>` (desde /buscar, el calendario, la galería…): la página que la contiene.
  const pedida = /^\d{1,9}$/.exec(uno(parametros, "anotacion") ?? "");
  if (!antes && !filtrando && pedida) antes = cursorDeAnotacion(cultivo.id, Number(pedida[0])) ?? null;
  const n = ANOTACIONES_POR_PAGINA;
  let anotaciones: Anotacion[];
  let fotos: Map<number, Foto[]>;
  let siguiente: CursorAnotacion | null;
  let total: number | null = null;
  if (filtrando) {
    // Una de más para saber si hay página siguiente; las fotos ya vienen con la búsqueda.
    const r = buscarAnotaciones(filtro, zona, { limite: n + 1, antes });
    anotaciones = r.anotaciones.slice(0, n);
    fotos = new Map(r.anotaciones.map((a) => [a.id, a.fotos]));
    const ultima = anotaciones.at(-1);
    siguiente = r.anotaciones.length > n && ultima ? { ts: ultima.ts, id: ultima.id } : null;
    total = r.total;
  } else {
    ({ anotaciones, siguiente } = paginaAnotaciones(cultivo.id, { limite: n, antes }));
    fotos = fotosDeAnotaciones(anotaciones.map((a) => a.id));
  }
  return { antes, anotaciones, fotos, siguiente, total };
}

export function SeccionDiario({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, pagina, fechaHora, filtro, ruta, parametros, usadas, enCurso } = ctx;
  const enElDiario = contarAnotaciones(cultivo.id);
  const conCosecha = seCosecha(cultivo.tipo);
  const { antes, anotaciones: anotacionesVistas, fotos, siguiente, total } =
    enElDiario > 0 ? paginaDelDiario(ctx) : { antes: null, anotaciones: [], fotos: new Map<number, Foto[]>(), siguiente: null, total: null };
  const busqueda = total === null ? null : { total, anotaciones: anotacionesVistas };
  const etiquetasVistas = pagina === "diario" ? etiquetasDe(anotacionesVistas.map((a) => a.id)) : new Map<number, string[]>();
  const enlaceEtiqueta = (e: string) => {
    const q = parametrosFiltro({ ...filtro, etiqueta: e, cultivo: null });
    return `${ruta}?${q}#diario`;
  };
  return (
    <Seccion id="diario" titulo="Diario">
      <AnclaAnotacion />
      {enElDiario > 0 ? <FiltroDiarioFormulario filtro={filtro} accion={ruta} etiquetas={usadas} ancla="diario" sinCosecha={!conCosecha} /> : null}
      {busqueda ? (
        <p className="meta" role="status" data-resultado-busqueda={busqueda.total}>
          {textoResultado(busqueda.total, describirFiltro(filtro, TIPOS_ANOTACION))}
          {busqueda.total > busqueda.anotaciones.length && !antes ? ` Salen las ${busqueda.anotaciones.length} más recientes.` : ""}
        </p>
      ) : null}
      {enElDiario === 0 ? (
        <EstadoVacio
          dibujo={ilustracionDeEspecie(cultivo.especie)}
          para={
            conCosecha
              ? "El diario guarda las notas, las cosechas, las incidencias, las medidas y los cambios de fase de este cultivo."
              : "El diario guarda las notas, las floraciones, los trasplantes, las podas, las incidencias, las medidas y los cambios de fase de esta planta."
          }
          accion={
            enCurso ? (
              <BotonEnlace href={enlaceAnotar(cultivo.id)} variante="secundario">
                Anotar algo
              </BotonEnlace>
            ) : null
          }
        >
          Todavía no hay anotaciones. {conCosecha ? "Los cambios de fase y las cosechas" : "Los cambios de fase y las incidencias"} salen también como marcas en las gráficas de
          la estación.
        </EstadoVacio>
      ) : anotacionesVistas.length === 0 ? null : (
        <ol className="eventos diario" data-diario>
          {anotacionesVistas.map((a) => {
            const suyas = fotos.get(a.id) ?? [];
            const medida = textoMedida(a);
            const cuando = fechaHora.format(new Date(a.ts * 1000));
            return (
              // El `id` es el ancla a la que lleva la búsqueda global (src/lib/busqueda.ts).
              <li key={a.id} className="evento" data-tipo={a.tipo} id={`anotacion-${a.id}`}>
                <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                <InsigniaAnotacion tipo={a.tipo} />
                <span className="mensaje">
                  {a.tipo === "cosecha" ? (
                    <span data-oleada={a.oleada ?? "sin"}>
                      {nombreOleada(a.oleada, vocabulario(cultivo.tipo).tanda)}
                      {medida || a.texto ? " · " : null}
                    </span>
                  ) : null}
                  {medida ? <strong>{medida}</strong> : null}
                  {medida && a.texto ? " · " : null}
                  {a.texto}
                  <EtiquetasAnotacion etiquetas={etiquetasVistas.get(a.id) ?? []} enlace={enlaceEtiqueta} />
                </span>
                {/* Sin preguntar: va a la papelera (con sus fotos) y el aviso que sale ofrece deshacerlo. */}
                <MenuAcciones nombre={`la anotación del ${cuando}`} className="accion-fila">
                  {/* Corrige texto, fecha, peso, oleada y etiquetas y añade fotos, sin perder las suyas ni su ancla. */}
                  <EnlacePanel
                    ruta={ruta}
                    parametros={parametros}
                    panel={panelEditarAnotacion(a.id)}
                    variante="discreto"
                    tamano="pequeno"
                    aria-label={`Editar la anotación del ${cuando}`}
                  >
                    Editar
                  </EnlacePanel>
                  <BotonBorrar accion={borrarAnotacion} campos={{ id: a.id }} objeto={`la anotación del ${cuando}`} />
                </MenuAcciones>
                {suyas.length > 0 ? (
                  <ul className="fotos-anotacion" data-fotos={suyas.length}>
                    {suyas.map((f, i) => {
                      const mini = medidasMiniatura(f.ancho, f.alto);
                      const cual = suyas.length > 1 ? `Foto ${i + 1} de ${suyas.length}` : "Foto";
                      const de = `de la anotación del ${cuando} (${TIPOS_ANOTACION[a.tipo].toLowerCase()})`;
                      return (
                        <li key={f.id}>
                          <a href={conRutaBase(`/cultivos/fotos/${f.id}`)}>
                            {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={conRutaBase(`/cultivos/fotos/${f.id}?miniatura=1`)}
                              width={mini.ancho}
                              height={mini.alto}
                              loading="lazy"
                              decoding="async"
                              alt={`${cual} ${de}`}
                            />
                          </a>
                          <BotonConfirmar
                            accion={borrarFoto}
                            campos={{ id: f.id }}
                            objeto={`la ${cual.toLowerCase()} ${de}`}
                            aviso="Se borra solo esta foto; la anotación se queda. No se puede deshacer."
                          />
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {siguiente || antes ? (
        <nav className="paginacion" aria-label="Páginas del diario" data-paginas-diario>
          {antes ? <Link href={urlPaginaDiario(ruta, parametros, null)}>← Lo más reciente</Link> : <span />}
          {siguiente ? (
            <Link href={urlPaginaDiario(ruta, parametros, siguiente)} rel="next" data-ver-anteriores>
              Ver anteriores →
            </Link>
          ) : null}
        </nav>
      ) : null}
    </Seccion>
  );
}

/**
 * El panel derecho de editar una anotación del cultivo (`?panel=editar-anotacion-<id>`): el
 * formulario de anotar, relleno y con el campo para añadirle fotos hasta el máximo. Al guardar vuelve a la página, a la anotación.
 * No pinta nada si el panel pedido no es ese o la anotación no es de este cultivo o está en
 * la papelera.
 */
export function PanelEditarAnotacion({ ctx, panel }: { ctx: ContextoCultivo; panel: string | null }) {
  const id = anotacionDelPanel(panel);
  const a = id === null ? undefined : anotacionDeCultivo(ctx.cultivo.id, id);
  if (!a) return null;
  const { cultivo, ruta, parametros, zona, fechaHora, usadas, cosecha } = ctx;
  return (
    <PanelDerecho
      id={panelEditarAnotacion(a.id)}
      titulo="Editar la anotación"
      subtitulo={`${TIPOS_ANOTACION[a.tipo]} del ${fechaHora.format(new Date(a.ts * 1000))}`}
      ruta={ruta}
      parametros={parametros}
    >
      <FormularioAnotacion
        key={a.id}
        cultivoId={cultivo.id}
        ultimaOleada={cosecha.ultima_oleada}
        tipoCultivo={cultivo.tipo}
        etiquetasUsadas={usadas}
        medidasPropias={a.tipo === "medida" ? medidasPropias() : []}
        anotacion={{
          id: a.id,
          tipo: a.tipo,
          texto: a.texto,
          peso_g: a.peso_g,
          cantidad: a.cantidad,
          unidad: a.unidad,
          oleada: a.oleada,
          medida: a.medida,
          valor: a.valor,
          unidad_medida: a.unidad_medida,
          ejemplar: a.ejemplar,
          ts: fechaHoraFormulario(a.ts, zona),
          etiquetas: etiquetasDe([a.id]).get(a.id) ?? [],
          fotos: fotosDeAnotaciones([a.id]).get(a.id)?.length ?? 0,
        }}
        volver={`${enlacePanel(ruta, parametros, null)}#anotacion-${a.id}`}
      />
    </PanelDerecho>
  );
}

export const PINTORES_DIARIO: PintoresCultivo<"diario"> = {
  diario: (ctx) => <SeccionDiario ctx={ctx} />,
};
