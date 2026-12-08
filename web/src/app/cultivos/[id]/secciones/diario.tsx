// «Diario» de un cultivo: la galería de fotos (con dos para comparar) y las anotaciones, con
// su búsqueda.

import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { TIPOS_ANOTACION, gramos } from "@/lib/cultivos";
import { buscarAnotaciones, etiquetasDe, galeriaDeCultivo, textoClima, type FotoGaleria } from "@/lib/diario";
import {
  alternarComparacion,
  describirFiltro,
  hayFiltro,
  leerComparacion,
  parametrosFiltro,
  textoResultado,
} from "@/lib/diario-filtro";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { enlaceAnotar } from "@/lib/secciones-cultivo";
import { borrarAnotacion, borrarFoto } from "../../acciones";
import { BotonConfirmar } from "../../../componentes/boton-confirmar";
import { CompararFotos } from "../../../componentes/comparar-fotos";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { EtiquetasAnotacion, FiltroDiarioFormulario, InsigniaAnotacion } from "../../../componentes/filtro-diario";
import { BotonBorrar, MenuAcciones } from "../../../componentes/menu-acciones";
import { GaleriaDiario, type FotoVista } from "../../../componentes/galeria-diario";
import { EnlacePanel } from "../../../componentes/panel-derecho";
import { ilustracionDeEspecie } from "../../../componentes/ilustracion";
import { nombreOleada } from "../../../componentes/rendimiento-cultivo";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

export function SeccionGaleria({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, pagina, zona, ahora_s, fechaHora, filtro, ruta, parametros, enCurso } = ctx;
  // Galería de fotos (pestaña Diario), con las dos elegidas para comparar (`?comparar=a,b`).
  const galeria = pagina === "diario" ? galeriaDeCultivo(cultivo, zona, ahora_s) : null;
  const elegidas = leerComparacion(parametros.comparar).filter((id) => galeria?.fotos.some((f) => f.id === id));
  /** La URL de esta página con el `?comparar=` cambiado, conservando el filtro. */
  const conComparar = (ids: number[]) => {
    const q = parametrosFiltro({ ...filtro, cultivo: null });
    if (ids.length > 0) q.set("comparar", ids.join(","));
    const texto = q.toString();
    return `${ruta}${texto ? `?${texto}` : ""}#galeria`;
  };
  const aVista = (f: FotoGaleria): FotoVista => {
    const mini = medidasMiniatura(f.ancho, f.alto, 180);
    return {
      id: f.id,
      ancho: f.ancho,
      alto: f.alto,
      miniAncho: mini.ancho,
      miniAlto: mini.alto,
      mini: `/cultivos/fotos/${f.id}?miniatura=1`,
      original: `/cultivos/fotos/${f.id}`,
      ts: f.ts,
      dia: f.dia,
      fase: f.fase,
      fecha: fechaHora.format(new Date(f.ts * 1000)),
      fechaIso: new Date(f.ts * 1000).toISOString(),
      tipo: TIPOS_ANOTACION[f.tipo],
      texto: f.texto,
      etiquetas: f.etiquetas,
      clima: textoClima(f.clima),
      climaAproximado: f.clima?.media_hora ?? false,
      anotacion: `#anotacion-${f.anotacion_id}`,
      comparar: conComparar(alternarComparacion(elegidas, f.id)),
      elegida: elegidas.includes(f.id),
    };
  };
  const fotosGaleria = galeria ? galeria.fotos.map(aVista) : [];
  const comparadas = elegidas.length === 2 ? elegidas.map((id) => fotosGaleria.find((f) => f.id === id)!) : null;
  return (
    <Seccion id="galeria" className="galeria-cultivo" titulo="Fotos">
      {comparadas ? (
        <CompararFotos a={comparadas[0]} b={comparadas[1]} quitar={conComparar([])} />
      ) : elegidas.length === 1 ? (
        <p className="meta" data-comparar-falta>
          Elegida la foto del día {fotosGaleria.find((f) => f.id === elegidas[0])?.dia}: elige otra con «Comparar»
          para verlas una frente a otra. <Link href={conComparar([])} scroll={false}>Cancelar</Link>
        </p>
      ) : null}
      {fotosGaleria.length === 0 ? (
        <EstadoVacio
          data-sin-fotos
          dibujo={ilustracionDeEspecie(cultivo.especie)}
          accion={
            enCurso ? (
              <EnlacePanel ruta={ruta} parametros={parametros} panel="anotar" variante="secundario" tamano="normal">
                Anotar con una foto
              </EnlacePanel>
            ) : null
          }
        >
          Todavía no hay fotos. Se añaden al anotar en el diario, y aquí se ordenan por día y fase.
        </EstadoVacio>
      ) : (
        <GaleriaDiario
          fotos={fotosGaleria}
          tramos={galeria!.grupos.reduce<{ fase: string; desde: number; hasta: number }[]>((tramos, g) => {
            const desde = tramos.at(-1)?.hasta ?? 0;
            tramos.push({ fase: g.fase, desde, hasta: desde + g.fotos.length });
            return tramos;
          }, [])}
        />
      )}
    </Seccion>
  );
}

export function SeccionDiario({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, pagina, zona, anotaciones, fotos, fechaHora, filtro, ruta, usadas, enCurso } = ctx;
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
              <li key={a.id} className={`evento anotacion-${a.tipo}`} data-tipo={a.tipo} id={`anotacion-${a.id}`}>
                <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                <InsigniaAnotacion tipo={a.tipo} />
                <span className="mensaje">
                  {a.tipo === "cosecha" ? (
                    <span className="oleada" data-oleada={a.oleada ?? "sin"}>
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

export const PINTORES_DIARIO: PintoresCultivo<"galeria" | "diario"> = {
  galeria: (ctx) => <SeccionGaleria ctx={ctx} />,
  diario: (ctx) => <SeccionDiario ctx={ctx} />,
};
