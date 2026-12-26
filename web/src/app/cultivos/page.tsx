import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { ahoraSegundos, fechaFormulario, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { PARAMETROS_FILTRO_CAJAS, hayFiltroCajas, leerFiltroCajas, pasaFiltroCajas, sinParametros } from "@/lib/filtro-cajas";
import { CATEGORIAS_DEL_CULTIVO, consumosDeRecetas, listarInsumos } from "@/lib/inventario";
import { faseDelCultivo, listarRecetas, resumenReceta } from "@/lib/recetas";
import { enlaceAsistente } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { listarZonas } from "@/lib/zonas";
import { Ayuda, NoDisponible, Seccion, EstadoVacio } from "../componentes/compartidos";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { BarraFiltroCajas } from "../componentes/filtro-cajas";
import { FormularioCultivo } from "../componentes/formularios-cultivo";
import { ListaCultivos } from "../componentes/lista-cultivos";
import { EnlacePanel, PanelDerecho, panelPedido } from "../componentes/panel-derecho";
import { opcionesOrigen } from "@/lib/genealogia";
import { SIN_ORIGEN_FORMULARIO } from "@/lib/origen-formulario";
import { catalogoEspecies } from "@/lib/especies-propias";
import { cargarVista } from "@/lib/vista-activa";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "cultivos") };

/**
 * Cultivos en curso de todas las estaciones: la subsección del día a día de «Cultivos», con
 * su fase y su día. Empezar uno es el panel derecho (`?panel=nuevo`; `?estacion=<id>` deja
 * la caja elegida y `?origen=<id>`, el cultivo del que sale): se abre con el botón de la
 * cabecera y solo se ve cuando hace falta. Los cerrados, la comparación y el CSV están en
 * «Todos» (`/cultivos/todos`). La lista se filtra por caja, zona y texto (`?caja=`, `?zona=`, `?q=`,
 * src/lib/filtro-cajas.ts) y es una tabla paginada: sus parámetros llevan el prefijo `curso-`.
 */
export default async function Cultivos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const pedida = parametros.estacion;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const cultivos = listarCultivos();
  const enCurso = cultivos.filter((c) => c.fin === null);
  const cajas = listarEstaciones();
  const zonas = listarZonas();
  const filtro = leerFiltroCajas(parametros, cajas, zonas);
  const visibles = enCurso.filter((c) => pasaFiltroCajas(filtro, c.estacion_id, [c.nombre, c.especie, c.sustrato, c.estacion_nombre]));
  const fases = new Map(visibles.map((c) => [c.id, faseDelCultivo(c, ahora_s, zona)]));
  const estaciones = cajas.map((e) => ({
    id: e.id,
    nombre: e.nombre,
    // Sin plazas libres no se puede elegir: dice quién las ocupa.
    ocupada:
      enCurso.filter((c) => c.estacion_id === e.id).length >= e.plazas
        ? enCurso
            .filter((c) => c.estacion_id === e.id)
            .map((c) => c.nombre)
            .join(", ")
        : null,
  }));
  const elegida = typeof pedida === "string" && /^\d+$/.test(pedida) ? Number(pedida) : undefined;
  const ruta = "/cultivos";
  // El alta rápida, en el panel derecho: solo se calcula lo suyo si está abierto.
  const conAlta = panelPedido(parametros) === "nuevo";
  const origenes = conAlta ? opcionesOrigen() : [];
  const origenPedido =
    typeof parametros.origen === "string" && origenes.some((o) => String(o.id) === parametros.origen) ? Number(parametros.origen) : null;
  const libres = estaciones.filter((e) => e.ocupada === null);
  // Lo que conserva el enlace que abre el panel: la caja elegida.
  const abrir = { ...parametros, origen: undefined };

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        acciones={
          libres.length > 0 ? (
            <span className="botones-panel">
              <BotonEnlace href={enlaceAsistente(elegida)} variante="secundario" tamano="pequeno" data-empezar-cultivo>
                Paso a paso
              </BotonEnlace>
              <EnlacePanel ruta={ruta} parametros={abrir} panel="nuevo" variante="primario">
                Empezar un cultivo
              </EnlacePanel>
            </span>
          ) : null
        }
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="cultivos"
        etiqueta="Subsecciones de Cultivos"
      />

      <Seccion id="en-curso" titulo="En curso" ayuda={<Ayuda larga vista="diario">
          Cada cultivo es un lote en una estación, de su inicio a su cierre, con un diario de notas, cambios de fase,
          cosechas e incidencias.
        </Ayuda>}>
        {enCurso.length === 0 ? (
          <EstadoVacio
            dibujo="sin-cultivos"
            para="Cada cultivo es un lote en una caja, de su inicio a su cierre, con su diario, sus fases y sus cosechas."
            accion={
              <EnlacePanel ruta={ruta} parametros={abrir} panel="nuevo" variante="primario" tamano="normal">
                Empezar un cultivo
              </EnlacePanel>
            }
          >
            Ninguna estación tiene un cultivo en curso.
          </EstadoVacio>
        ) : (
          <>
            <BarraFiltroCajas
              ruta={ruta}
              parametros={parametros}
              olvidar={["curso-pagina", "panel", "estacion", "origen"]}
              etiqueta="Filtrar los cultivos en curso"
              idBase="cultivos"
              estaciones={cajas}
              zonas={zonas}
              filtro={filtro}
              ejemplo="gírgola, paja, caja 1…"
            />
            {visibles.length === 0 && hayFiltroCajas(filtro) ? (
              <EstadoVacio
                motivo="filtro"
                accion={
                  <BotonEnlace href={enlaceCon(ruta, sinParametros(parametros, PARAMETROS_FILTRO_CAJAS))} variante="secundario">
                    Quitar los filtros
                  </BotonEnlace>
                }
              >
                Ningún cultivo en curso pasa el filtro.
              </EstadoVacio>
            ) : (
              <ListaCultivos
                titulo="Cultivos en curso"
                cultivos={visibles}
                ahora_s={ahora_s}
                zona={zona}
                fases={fases}
                tabla={{ ruta, parametros, prefijo: "curso", paginada: true }}
              />
            )}
          </>
        )}
        {enCurso.length > 0 ? (
          <p className="meta">
            Los cerrados, compararlos y descargarlos en CSV, en <Link href="/cultivos/todos">Todos</Link>. Para pegar en
            los bloques,{" "}
            <Link href="/cultivos/etiquetas" data-enlace-etiquetas>
              las etiquetas con QR
            </Link>
            .
          </p>
        ) : null}
      </Seccion>

      {conAlta ? (
        <PanelDerecho id="nuevo" titulo="Empezar un cultivo" subtitulo="Alta rápida: todo de una vez" ruta={ruta} parametros={parametros}>
          {estaciones.length === 0 ? (
            <NoDisponible>
              Primero da de alta una estación en <Link href="/sistema">Sistema</Link>.
            </NoDisponible>
          ) : libres.length === 0 ? (
            <NoDisponible>
              Todas las estaciones tienen sus plazas ocupadas: cierra o traslada un cultivo, o dale más plazas a una caja
              en su «Configuración».
            </NoDisponible>
          ) : (
            <>
              <p className="aviso-asistente" data-enlace-asistente>
                <BotonEnlace href={enlaceAsistente(elegida)} variante="secundario">
                  Paso a paso, con el asistente
                </BotonEnlace>{" "}
                <span className="meta">
                  Te enseña el calendario de la receta, qué cajas tienen sitio y si casan sus consignas, y lo que se va a
                  crear antes de empezar. Con una <Link href="/recetas">receta</Link>, los cambios de perfil de cada fase
                  quedan programados desde el alta.
                </span>
              </p>
              <FormularioCultivo
                estaciones={estaciones}
                recetas={listarRecetas().map((r) => ({ id: r.id, nombre: r.nombre, resumen: resumenReceta(r), especie: r.especie }))}
                especies={catalogoEspecies()}
                insumos={listarInsumos()
                  .filter((i) => CATEGORIAS_DEL_CULTIVO.includes(i.categoria))
                  .map((i) => ({
                    id: i.id,
                    nombre: i.nombre,
                    categoria: i.categoria,
                    unidad: i.unidad,
                    existencias: i.existencias,
                  }))}
                consumos={consumosDeRecetas()}
                valores={{
                  estacion: libres.some((e) => e.id === elegida)
                    ? elegida
                    : libres.length === 1
                      ? libres[0].id
                      : undefined,
                  nombre: "",
                  especie: "",
                  sustrato: "",
                  sustrato_g: null,
                  inicio: fechaFormulario(ahora_s, zona),
                  notas: "",
                  origen:
                    origenPedido === null
                      ? SIN_ORIGEN_FORMULARIO
                      : { ...SIN_ORIGEN_FORMULARIO, tipo: "cultivo", cultivo: origenPedido },
                }}
                origenes={origenes}
              />
            </>
          )}
        </PanelDerecho>
      ) : null}
    </>
  );
}
