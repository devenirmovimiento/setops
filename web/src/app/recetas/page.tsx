import { Boton, BotonEnlace } from "@/app/componentes/boton";
import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ESPECIES, TEMPERATURA_HABITACION_FRESCA_C, recetasPorEspecie, textoRango, type Especie } from "@/lib/especies";
import { ahoraSegundos, fechaFormulario } from "@/lib/cultivos";
import type { Borrador } from "@/lib/editor-receta";
import { nodosDeReceta } from "@/lib/flujo";
import { previsualizar } from "@/lib/grafo-receta";
import { listarPerfiles } from "@/lib/perfiles";
import {
  DIAS_FASE,
  MAXIMO_FASES,
  MAXIMO_SALIDAS,
  MAXIMO_TAREAS_FASE,
  RECETAS_PREDEFINIDAS,
  anclaReceta,
  esLineal,
  hastaCuando,
  idPropio,
  salidasDe,
  textoCondicion,
  listarRecetasPropias,
  type PlantillaTarea,
  type Receta,
} from "@/lib/recetas";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { enlaceCon } from "@/lib/vista";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { instanteLocal, zonaHoraria } from "@/lib/zona-horaria";
import { BotonConfirmar } from "../componentes/boton-confirmar";
import { AbrirPlegada } from "../componentes/abrir-plegada";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { EditorReceta } from "../componentes/editor-receta";
import { FlujoReceta } from "../componentes/flujo-receta";
import { FormularioReceta } from "../componentes/formulario-receta";
import { EnlacePanel, PanelDerecho, panelPedido } from "../componentes/panel-derecho";
import { SeccionPlegable } from "../componentes/seccion-plegable";
import { VistaPreviaReceta } from "../componentes/vista-previa-receta";
import { borrar, duplicar, type ValoresReceta } from "./acciones";
import { FichaEspecie } from "./ficha-especie";
import { ImportarReceta } from "./importar-receta";
import { TAMANO_MAXIMO_ARCHIVO_RECETA, nombreArchivoReceta, rutaDescargaReceta } from "@/lib/recetas-archivo";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { Plegable } from "@/app/componentes/plegable";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { IlustracionEspecie } from "../componentes/ilustracion";
import { conRutaBase } from "@/lib/ruta-base";
import { TIPO_POR_DEFECTO, nombreClase, nombreTipo } from "@/lib/tipo-cultivo";
import { seEnsenaElTipo } from "../componentes/chip-tipo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "recetas") };

/** «día 3 · cultivo», «al entrar, cada 7 días · cultivo». */
function textoPlantilla(t: PlantillaTarea): string {
  const cuando = t.dia === 0 ? "al entrar" : `día ${t.dia}`;
  const repite = t.repetir_dias === null ? "" : `, cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}`;
  return `${cuando}${repite} · ${TIPOS_TAREA[t.tipo].toLowerCase()}`;
}

function Fases({ receta, perfiles }: { receta: Receta; perfiles: Map<string, string> }) {
  // Con ramas, cada fase dice además sus salidas en lista (y encima va el dibujo).
  const lineal = esLineal(receta);
  return (
    <ol className="fases-receta">
      {receta.fases.map((f, i) => (
        <li key={i}>
          <strong>{f.nombre}</strong>
          {f.dias === null ? `, ${hastaCuando(receta, i)}` : `, ${f.dias} ${f.dias === 1 ? "día" : "días"}`} ·{" "}
          {perfiles.get(f.perfil) ?? <span className="error">perfil borrado: corrige la fase</span>}
          <span className="meta" data-clase={f.clase}>
            {" "}
            · clase «{nombreClase(receta.tipo, f.clase)}»
          </span>
          {!lineal && salidasDe(receta, i).length > 0 ? (
            <ul className="salidas-receta" aria-label={`Salidas de «${f.nombre}»`}>
              {salidasDe(receta, i).map((t, j) => (
                <li key={j} data-salida={receta.fases[t.a].nombre}>
                  {t.a <= i ? "Vuelve a" : "Pasa a"} «{receta.fases[t.a].nombre}» {textoCondicion(t, receta.fases)}
                  {t.nombre ? <span className="meta"> ({t.nombre})</span> : null}
                  {t.max_vueltas !== null ? (
                    <span className="meta">
                      {" "}
                      · hasta {t.max_vueltas} {t.max_vueltas === 1 ? "vez" : "veces"}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {f.tareas && f.tareas.length > 0 ? (
            <ul className="tareas-de-fase" aria-label={`Tareas al entrar en «${f.nombre}»`}>
              {f.tareas.map((t, j) => (
                <li key={j} data-plantilla={t.titulo}>
                  {t.titulo} <span className="meta">({textoPlantilla(t)})</span>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Filas de transición del formulario: las que tiene y unas cuantas más en blanco. */
const filasTransiciones = (escritas: number) => Math.min(MAXIMO_FASES * MAXIMO_SALIDAS, Math.max(8, escritas + 4));

/** Una receta como valores del formulario; las transiciones, solo si no es una lista. */
function valoresDe(r: Receta): ValoresReceta {
  return {
    nombre: r.nombre,
    descripcion: r.descripcion,
    tipo: r.tipo,
    fases: r.fases.map((f) => ({
      nombre: f.nombre,
      clase: f.clase,
      perfil: f.perfil,
      dias: f.dias === null ? "" : String(f.dias),
      tareas: (f.tareas ?? []).map((t) => ({
        titulo: t.titulo,
        tipo: t.tipo,
        dia: String(t.dia),
        repetir: t.repetir_dias === null ? "" : String(t.repetir_dias),
      })),
    })),
    transiciones: esLineal(r)
      ? []
      : r.transiciones.map((t) => ({
          desde: String(t.desde),
          a: String(t.a),
          condicion: t.condicion,
          hito_tipo: t.hito?.tipo ?? "",
          hito_marca: t.hito?.marca ?? "",
          vueltas: t.max_vueltas === null ? "" : String(t.max_vueltas),
          nombre: t.nombre,
        })),
  };
}

/**
 * La vista previa del calendario de una receta, plegada: con la fecha pedida en la URL
 * (`?previa=<id>&desde=AAAA-MM-DD`, un formulario GET que funciona sin JavaScript) o con hoy.
 */
function PreviaDeReceta({ receta, desde, abierta, zona }: { receta: Receta; desde: string; abierta: boolean; zona: string }) {
  const [a, m, d] = desde.split("-").map(Number);
  const ancla = anclaReceta(receta.id);
  return (
    <Plegable className="vista-previa" abierto={abierta} data-previa-de={receta.nombre} forma="titulo" resumen="Vista previa del calendario">
      <form method="get" action={conRutaBase(`/recetas#${ancla}`)} className="fila">
        <input type="hidden" name="previa" value={receta.id} />
        <label htmlFor={`${ancla}-desde`}>Empezando el</label>
        <input id={`${ancla}-desde`} type="date" name="desde" defaultValue={desde} required />
        <Boton type="submit" variante="secundario" tamano="pequeno">
          Ver
        </Boton>
      </form>
      <VistaPreviaReceta previa={previsualizar(receta, instanteLocal(a, m, d, 12, zona), zona)} zona={zona} />
    </Plegable>
  );
}

/** Botón para duplicar una receta como propia y adaptarla. */
function Duplicar({ receta, texto }: { receta: Receta; texto: string }) {
  return (
    <form action={duplicar} className="duplicar-receta" data-duplicar-receta>
      <input type="hidden" name="receta" value={receta.id} />
      <Boton type="submit" variante="secundario" tamano="pequeno">
        {texto}
      </Boton>
    </form>
  );
}

/** El dibujo de una receta con ramas (las lineales se leen bien en la lista). */
function Dibujo({ receta, perfiles }: { receta: Receta; perfiles: Map<string, string> }) {
  if (esLineal(receta)) return null;
  return (
    <FlujoReceta
      recetaId={receta.id}
      nombre={receta.nombre}
      nodos={nodosDeReceta(receta, perfiles)}
      transiciones={receta.transiciones}
    />
  );
}

type Parametros = Record<string, string | string[] | undefined>;

/** El panel derecho con el alta de una receta (`/recetas?panel=nueva-receta`). */
const PANEL_NUEVA_RECETA = "nueva-receta";
/** El panel derecho con la importación de una receta desde un archivo (`/recetas?panel=importar-receta`). */
const PANEL_IMPORTAR = "importar-receta";

/** «Empezar un cultivo» con esta receta: el asistente de alta, con la especie y la receta ya puestas. */
function enlaceEmpezar(receta: Receta, especie: Especie | null): string {
  return enlaceCon("/cultivos/nuevo", { especie: especie?.nombre, receta: receta.id });
}

/** «1 receta», «3 recetas, 2 tuyas». */
function cuentaRecetas(recetas: readonly Receta[]): string {
  const tuyas = recetas.filter((r) => r.propia).length;
  const total = `${recetas.length} ${recetas.length === 1 ? "receta" : "recetas"}`;
  return tuyas === 0 ? total : `${total}, ${tuyas} ${tuyas === 1 ? "tuya" : "tuyas"}`;
}

/**
 * Especies y recetas, una subsección de Cultivos (conserva la ruta de las recetas, /recetas;
 * /especies lleva aquí, y sus anclas `#<clave>` a la especie). Cada especie del catálogo
 * (src/lib/especies.ts), plegada, con su ficha y debajo sus recetas: la predefinida y las propias
 * que usan su perfil de fructificación (`recetasPorEspecie`). Se pintan abiertas las que tienen
 * recetas propias (lo del día a día) y la que tiene la receta que se está editando o
 * previsualizando. Las propias que no son de ninguna especie van en su bloque, al final. El alta
 * de una receta nueva es el panel derecho (`?panel=nueva-receta`), que abre el botón de la cabecera.
 */
export default async function Recetas({ searchParams }: { searchParams?: Promise<Parametros> } = {}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros: Parametros = (await searchParams) ?? {};
  const uno = (k: string) => (typeof parametros[k] === "string" ? (parametros[k] as string) : null);
  const editar = uno("editar");
  const previaPedida = uno("previa");
  const zona = zonaHoraria();
  const hoy = fechaFormulario(ahoraSegundos(), zona);
  const desdePedido = /^\d{4}-\d{2}-\d{2}$/.test(uno("desde") ?? "") ? uno("desde")! : null;
  const desdeDe = (r: Receta) => (previaPedida === r.id && desdePedido ? desdePedido : hoy);

  const perfiles = listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }));
  const nombres = new Map(perfiles.map((p) => [p.id, p.nombre]));
  const propias = listarRecetasPropias();
  const { porEspecie, sinEspecie } = recetasPorEspecie([...RECETAS_PREDEFINIDAS, ...propias]);
  const comunes = { perfiles, filas: MAXIMO_FASES, diasMin: DIAS_FASE.min, diasMax: DIAS_FASE.max, filasTareas: MAXIMO_TAREAS_FASE };
  const delEditor = {
    perfiles,
    maximoFases: MAXIMO_FASES,
    maximoSalidas: MAXIMO_SALIDAS,
    diasMin: DIAS_FASE.min,
    diasMax: DIAS_FASE.max,
    zona,
    hoy,
  };
  const perfilInicial = perfiles.find((p) => p.id === "predefinido:incubacion")?.id ?? perfiles[0]?.id ?? "";
  const nueva: Borrador = {
    nombre: "",
    descripcion: "",
    fases: [{ nombre: "Incubación", clase: "arranque", perfil: perfilInicial, dias: 14, tareas: [] }],
    transiciones: [],
  };
  const ruta = "/recetas";
  const conAlta = panelPedido(parametros) === PANEL_NUEVA_RECETA;
  const conImportar = panelPedido(parametros) === PANEL_IMPORTAR;
  // La receta que se edita o se previsualiza: su especie se pinta abierta.
  const pedida = (r: Receta) => r.id === previaPedida || (editar !== null && r.id === `propia:${editar}`);

  /** La tarjeta de una receta: la predefinida se duplica para adaptarla; la propia, además, se edita y se borra. */
  const tarjeta = (r: Receta, especie: Especie | null) => {
    const id = idPropio(r.id);
    const valores = id === null ? null : valoresDe(r);
    return (
      <Tarjeta como="li" key={r.id} id={anclaReceta(r.id)} data-receta={r.nombre} data-propia={r.propia ? "" : undefined} titulo={r.nombre} nivel={3}>
        <p className="meta">
          {r.propia ? "Propia" : "Predefinida"}
          {/* El tipo, solo si la receta o algún cultivo no son de setas (chip-tipo.tsx). */}
          {r.tipo !== TIPO_POR_DEFECTO || seEnsenaElTipo() ? ` · ${nombreTipo(r.tipo).toLowerCase()}` : ""}
          {r.descripcion ? ` · ${r.descripcion}` : ""}
        </p>
        {/* Las fases en una línea; el dibujo, sus salidas y sus tareas, al desplegarla. */}
        <Plegable
          forma="titulo"
          abierto={pedida(r)}
          data-fases-de={r.nombre}
          resumen={`Fases: ${r.fases.map((f) => f.nombre).join(" → ")}`}
        >
          <Dibujo receta={r} perfiles={nombres} />
          <Fases receta={r} perfiles={nombres} />
        </Plegable>
        <PreviaDeReceta receta={r} desde={desdeDe(r)} abierta={previaPedida === r.id} zona={zona} />
        {id !== null && valores ? (
          <Plegable className="editar-receta" abierto={editar === String(id)} data-editar-receta={id} resumen="Editar">
            <EditorReceta
              id={id}
              tipo={r.tipo}
              inicial={{ nombre: r.nombre, descripcion: r.descripcion, fases: r.fases, transiciones: r.transiciones }}
              {...delEditor}
            />
            <Plegable className="formulario-alternativo" forma="titulo" resumen="Editar con el formulario (sin arrastrar)">
              <FormularioReceta
                id={id}
                valores={valores}
                filasTransiciones={filasTransiciones(valores.transiciones?.length ?? 0)}
                {...comunes}
              />
            </Plegable>
          </Plegable>
        ) : null}
        <div className="fila acciones-receta">
          <BotonEnlace href={enlaceEmpezar(r, especie)} tamano="pequeno" data-empezar-con={r.id}>
            Empezar un cultivo
          </BotonEnlace>
          <Duplicar receta={r} texto="Crear una receta a partir de esta" />
          <BotonEnlace
            nativo
            href={rutaDescargaReceta(r.id)}
            download={nombreArchivoReceta(r.nombre)}
            variante="secundario"
            tamano="pequeno"
            data-descargar-receta={r.id}
            aria-label={`Descargar la receta «${r.nombre}» como archivo`}
          >
            Descargar
          </BotonEnlace>
          {id !== null ? (
            <BotonConfirmar
              accion={borrar}
              campos={{ id }}
              objeto={`la receta «${r.nombre}»`}
              aviso="Se borra la receta con sus fases. Los cultivos que ya se empezaron con ella no cambian. No se puede deshacer."
            />
          ) : null}
        </div>
      </Tarjeta>
    );
  };

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        junto={<AyudaTermino clave="receta" />}
        acciones={
          <span className="botones-panel">
            <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_IMPORTAR}>
              Importar una receta
            </EnlacePanel>
            <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_NUEVA_RECETA} variante="primario">
              Nueva receta
            </EnlacePanel>
          </span>
        }
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="recetas"
        etiqueta="Subsecciones de Cultivos"
      />
      <AbrirPlegada />

      <Seccion id="intro" titulo="Especies y recetas" tituloSoloLector ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Cada especie con su ficha y sus recetas: la predefinida, que no se cambia, y las tuyas que usan su perfil de
          fructificación. Para adaptar una, «Crear una receta a partir de esta» y edita la copia. Las tuyas con perfiles
          propios van al final, en «Recetas sin especie».
        </p>}>
        <nav aria-label="Índice de especies" className="indice-especies">
          <ul>
            {ESPECIES.map((e) => (
              <li key={e.clave}>
                <IlustracionEspecie especie={e.nombre} tamano="pequena" /> <a href={`#${e.clave}`}>{e.nombre}</a>{" "}
                <span className="meta">({cuentaRecetas(porEspecie.get(e.clave)!)})</span>
              </li>
            ))}
            <li>
              <a href="#propias">Sin especie</a> <span className="meta">({cuentaRecetas(sinEspecie)})</span>
            </li>
          </ul>
        </nav>
      </Seccion>

      {/* Las especies: con sitio, en rejilla de fichas (el nombre, el científico, sus recetas y
          a qué temperatura fructifica); la que se abre ocupa todo el ancho, con su ficha a un
          lado y sus recetas al otro (estilos/paginas/recetas.css). */}
      <div className="rejilla-especies pila" data-rejilla-especies>
        {ESPECIES.map((e) => {
          const recetas = porEspecie.get(e.clave)!;
          return (
            <SeccionPlegable
              key={e.clave}
              id={e.clave}
              className="especie-plegable"
              titulo={e.nombre}
              resumen={
                <>
                  <i>{e.cientifico}</i> · {cuentaRecetas(recetas)} · dificultad {e.notas.dificultad} · fructifica a{" "}
                  {textoRango(e.temperatura.fructificacion)} °C
                </>
              }
              abierta={recetas.some((r) => r.propia || pedida(r))}
            >
              <Seccion id={e.clave} titulo={e.nombre} data-especie={e.nombre}>
                <div className="especie-abierta">
                  <FichaEspecie especie={e} />
                  <ul className="lista-limpia rejilla rejilla-ancha recetas" aria-label={`Recetas de ${e.nombre}`}>
                    {recetas.map((r) => tarjeta(r, e))}
                  </ul>
                </div>
              </Seccion>
            </SeccionPlegable>
          );
        })}
      </div>

      <Seccion id="propias" titulo="Recetas sin especie">
        {propias.length === 0 ? (
          <EstadoVacio
            para="Una receta propia guarda tus fases, con sus consignas y su duración, para usarla al empezar un cultivo."
            accion={
              <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_NUEVA_RECETA} tamano="normal">
                Crear una receta
              </EnlacePanel>
            }
          >
            Todavía no hay ninguna: se crean desde cero o a partir de la de una especie.
          </EstadoVacio>
        ) : sinEspecie.length === 0 ? (
          <p className="meta">Todas tus recetas usan el perfil de una especie: están con ella, más arriba.</p>
        ) : (
          <ul className="lista-limpia rejilla rejilla-ancha recetas">{sinEspecie.map((r) => tarjeta(r, null))}</ul>
        )}
        <p className="ayuda-seccion" data-ayuda-seccion>
          Editar o borrar una receta no cambia los cultivos que ya se empezaron con ella: sus cambios de fase están en
          la página de cada cultivo.
        </p>
      </Seccion>

      <Plegable className="como-funcionan-recetas" data-como-funcionan forma="titulo" resumen="Cómo funciona una receta y de dónde salen los valores">
        <p className="ayuda-seccion" data-ayuda-seccion>
          Una receta es una serie de fases, cada una con un perfil de consignas y una duración. De una fase se pasa a la
          siguiente al cumplir sus días, o, en las recetas con ramas, al anotar un hito (una cosecha) o a mano, y se
          puede volver a una anterior para otra oleada. Al{" "}
          <Link href={enlaceNuevoCultivo()}>empezar un cultivo</Link> con una receta, la web deja programado el cambio de
          perfil de cada fase: la primera se aplica al momento y las siguientes a las 09:00 del día que les toca (lo que
          espera a un hito o a alguien, cuando ocurre). Los
          perfiles no tocan los tiempos máximos de la caja, y cerrar el cultivo cancela lo que quede pendiente. Cada fase
          puede llevar además sus tareas (revisar, abrir la bolsa…), que se crean solas en el cultivo al entrar en ella;
          si sale de la fase, las que aún no tocaban van a la papelera.
        </p>
        <Aviso tono="info" como="p" className="aviso-valores">
          <strong>Valores de partida a ajustar.</strong> Las fichas y las recetas predefinidas salen de la bibliografía
          (Stamets, <i>Growing Gourmet and Medicinal Mushrooms</i>, y guías de productores) y cada cepa, sustrato y caja
          piden los suyos: revísalos antes de fiarte de ellos y guarda tus ajustes en un perfil o una receta propios. Las
          cajas calientan pero no enfrían: lo que pida menos de {TEMPERATURA_HABITACION_FRESCA_C} °C solo se consigue en
          una habitación fresca. No hay cifras de rendimiento: dependen demasiado de la cepa y del sustrato.
        </Aviso>
      </Plegable>

      {conAlta ? (
        <PanelDerecho
          id={PANEL_NUEVA_RECETA}
          titulo="Nueva receta"
          subtitulo="Sus fases, con sus consignas y su duración"
          ruta={ruta}
          parametros={parametros}
        >
          <div id="nueva" data-nueva-receta>
            <EditorReceta inicial={nueva} {...delEditor} />
            <Plegable className="formulario-alternativo" forma="titulo" resumen="Crearla con el formulario (sin arrastrar)">
              <FormularioReceta
                valores={{ nombre: "", descripcion: "", fases: [], transiciones: [] }}
                filasTransiciones={filasTransiciones(0)}
                {...comunes}
              />
            </Plegable>
          </div>
        </PanelDerecho>
      ) : null}
      {conImportar ? (
        <PanelDerecho
          id={PANEL_IMPORTAR}
          titulo="Importar una receta"
          subtitulo="Desde el archivo que da «Descargar»"
          ruta={ruta}
          parametros={parametros}
        >
          <ImportarReceta maximoBytes={TAMANO_MAXIMO_ARCHIVO_RECETA} />
        </PanelDerecho>
      ) : null}
    </>
  );
}
