// «Diario» de un cultivo: las anotaciones, con su búsqueda y sus fotos en miniatura, y el
// panel derecho de editar una (`?panel=editar-anotacion-<id>`, `PanelEditarAnotacion`). La
// galería está en su pestaña, Fotos (fotos.tsx).

import { BotonEnlace } from "@/app/componentes/boton";
import { TIPOS_ANOTACION, fechaHoraFormulario, gramos } from "@/lib/cultivos";
import { buscarAnotaciones, etiquetasDe } from "@/lib/diario";
import {
  describirFiltro,
  hayFiltro,
  parametrosFiltro,
  textoResultado,
} from "@/lib/diario-filtro";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { enlaceAnotar } from "@/lib/secciones-cultivo";
import { borrarAnotacion, borrarFoto } from "../../acciones";
import { BotonConfirmar } from "../../../componentes/boton-confirmar";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { EtiquetasAnotacion, FiltroDiarioFormulario, InsigniaAnotacion } from "../../../componentes/filtro-diario";
import { BotonBorrar, MenuAcciones } from "../../../componentes/menu-acciones";
import { FormularioAnotacion } from "../../../componentes/formularios-cultivo";
import { EnlacePanel, PanelDerecho, enlacePanel } from "../../../componentes/panel-derecho";
import { ilustracionDeEspecie } from "../../../componentes/ilustracion";
import { nombreOleada } from "../../../componentes/rendimiento-cultivo";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

/** El id del panel derecho que edita la anotación `id`. */
export const panelEditarAnotacion = (id: number) => `editar-anotacion-${id}`;

/** La anotación que pide editar el `?panel=` de la URL, o `null`. */
export function anotacionDelPanel(panel: string | null): number | null {
  const m = panel ? /^editar-anotacion-(\d{1,9})$/.exec(panel) : null;
  return m ? Number(m[1]) : null;
}

export function SeccionDiario({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, pagina, zona, anotaciones, fotos, fechaHora, filtro, ruta, parametros, usadas, enCurso } = ctx;
  const busqueda = hayFiltro(filtro) && pagina === "diario" ? buscarAnotaciones(filtro, zona) : null;
  const anotacionesVistas = busqueda ? busqueda.anotaciones : anotaciones;
  const etiquetasVistas = pagina === "diario" ? etiquetasDe(anotacionesVistas.map((a) => a.id)) : new Map<number, string[]>();
  const enlaceEtiqueta = (e: string) => {
    const q = parametrosFiltro({ ...filtro, etiqueta: e, cultivo: null });
    return `${ruta}?${q}#diario`;
  };
  return (
    <Seccion id="diario" titulo="Diario">
      {anotaciones.length > 0 ? <FiltroDiarioFormulario filtro={filtro} accion={ruta} etiquetas={usadas} ancla="diario" /> : null}
      {busqueda ? (
        <p className="meta" role="status" data-resultado-busqueda={busqueda.total}>
          {textoResultado(busqueda.total, describirFiltro(filtro, TIPOS_ANOTACION))}
          {busqueda.total > busqueda.anotaciones.length ? ` Salen las ${busqueda.anotaciones.length} más recientes.` : ""}
        </p>
      ) : null}
      {anotaciones.length === 0 ? (
        <EstadoVacio
          dibujo={ilustracionDeEspecie(cultivo.especie)}
          para="El diario guarda las notas, las cosechas, las incidencias y los cambios de fase de este cultivo."
          accion={
            enCurso ? (
              <BotonEnlace href={enlaceAnotar(cultivo.id)} variante="secundario">
                Anotar algo
              </BotonEnlace>
            ) : null
          }
        >
          Todavía no hay anotaciones. Los cambios de fase y las cosechas salen también como marcas en las gráficas de
          la estación.
        </EstadoVacio>
      ) : anotacionesVistas.length === 0 ? null : (
        <ol className="eventos diario" data-diario>
          {anotacionesVistas.map((a) => {
            const suyas = fotos.get(a.id) ?? [];
            const cuando = fechaHora.format(new Date(a.ts * 1000));
            return (
              // El `id` es el ancla a la que lleva la búsqueda global (src/lib/busqueda.ts).
              <li key={a.id} className="evento" data-tipo={a.tipo} id={`anotacion-${a.id}`}>
                <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                <InsigniaAnotacion tipo={a.tipo} />
                <span className="mensaje">
                  {a.tipo === "cosecha" ? (
                    <span data-oleada={a.oleada ?? "sin"}>
                      {nombreOleada(a.oleada)}
                      {a.peso_g !== null || a.texto ? " · " : null}
                    </span>
                  ) : null}
                  {a.peso_g !== null ? <strong>{gramos(a.peso_g)}</strong> : null}
                  {a.peso_g !== null && a.texto ? " · " : null}
                  {a.texto}
                  <EtiquetasAnotacion etiquetas={etiquetasVistas.get(a.id) ?? []} enlace={enlaceEtiqueta} />
                </span>
                {/* Sin preguntar: va a la papelera (con sus fotos) y el aviso que sale ofrece deshacerlo. */}
                <MenuAcciones nombre={`la anotación del ${cuando}`} className="accion-fila">
                  {/* Corrige texto, fecha, peso, oleada y etiquetas sin perder sus fotos ni su ancla. */}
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
                          <a href={`/cultivos/fotos/${f.id}`}>
                            {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/cultivos/fotos/${f.id}?miniatura=1`}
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
    </Seccion>
  );
}

/**
 * El panel derecho de editar una anotación del cultivo (`?panel=editar-anotacion-<id>`): el
 * formulario de anotar, relleno y sin fotos. Al guardar vuelve a la página, a la anotación.
 * No pinta nada si el panel pedido no es ese o la anotación no es de este cultivo o está en
 * la papelera.
 */
export function PanelEditarAnotacion({ ctx, panel }: { ctx: ContextoCultivo; panel: string | null }) {
  const id = anotacionDelPanel(panel);
  const a = id === null ? undefined : ctx.anotaciones.find((x) => x.id === id);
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
        etiquetasUsadas={usadas}
        anotacion={{
          id: a.id,
          tipo: a.tipo,
          texto: a.texto,
          peso_g: a.peso_g,
          oleada: a.oleada,
          ts: fechaHoraFormulario(a.ts, zona),
          etiquetas: etiquetasDe([a.id]).get(a.id) ?? [],
        }}
        volver={`${enlacePanel(ruta, parametros, null)}#anotacion-${a.id}`}
      />
    </PanelDerecho>
  );
}

export const PINTORES_DIARIO: PintoresCultivo<"diario"> = {
  diario: (ctx) => <SeccionDiario ctx={ctx} />,
};
