import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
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
import { SUBSECCIONES_CULTIVOS } from "@/lib/secciones-web";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { instanteLocal, zonaHoraria } from "@/lib/zona-horaria";
import { BotonConfirmar } from "../componentes/boton-confirmar";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { EditorReceta } from "../componentes/editor-receta";
import { FlujoReceta } from "../componentes/flujo-receta";
import { FormularioReceta } from "../componentes/formulario-receta";
import { EnlacePanel, PanelDerecho, panelPedido } from "../componentes/panel-derecho";
import { VistaPreviaReceta } from "../componentes/vista-previa-receta";
import { borrar, duplicar, type ValoresReceta } from "./acciones";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Vacio } from "@/app/componentes/compartidos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Recetas de cultivo" };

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
    fases: r.fases.map((f) => ({
      nombre: f.nombre,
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
    <details className="vista-previa" open={abierta} data-previa-de={receta.nombre}>
      <summary>Vista previa del calendario</summary>
      <form method="get" action={`/recetas#${ancla}`} className="fila">
        <input type="hidden" name="previa" value={receta.id} />
        <label htmlFor={`${ancla}-desde`}>Empezando el</label>
        <input id={`${ancla}-desde`} type="date" name="desde" defaultValue={desde} required />
        <button type="submit" className="secundario pequeno">
          Ver
        </button>
      </form>
      <VistaPreviaReceta previa={previsualizar(receta, instanteLocal(a, m, d, 12, zona), zona)} zona={zona} />
    </details>
  );
}

/** Botón para duplicar una receta como propia y adaptarla. */
function Duplicar({ receta, texto }: { receta: Receta; texto: string }) {
  return (
    <form action={duplicar} className="duplicar-receta">
      <input type="hidden" name="receta" value={receta.id} />
      <button type="submit" className="secundario pequeno">
        {texto}
      </button>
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

/**
 * Recetas de cultivo, una subsección de Cultivos (conserva su ruta, /recetas): las
 * predefinidas (que se pueden duplicar para adaptarlas) y las propias, con su editor visual,
 * su formulario, su vista previa y su borrado. El alta de una receta nueva es el panel
 * derecho (`?panel=nueva-receta`), que abre el botón de la cabecera.
 */
export default async function Recetas({ searchParams }: { searchParams?: Promise<Parametros> } = {}) {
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
    fases: [{ nombre: "Incubación", perfil: perfilInicial, dias: 14, tareas: [] }],
    transiciones: [],
  };
  const ruta = "/recetas";
  const conAlta = panelPedido(parametros) === PANEL_NUEVA_RECETA;

  return (
    <>
      <CabeceraSeccion
        titulo={
          <>
            Recetas de cultivo
            <AyudaTermino clave="receta" />
          </>
        }
        acciones={
          <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_NUEVA_RECETA} className="boton pequeno">
            Nueva receta
          </EnlacePanel>
        }
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="recetas"
        etiqueta="Subsecciones de Cultivos"
      />

      <section>
        <p className="ayuda-seccion">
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
        <h2>Predefinidas</h2>
        <p className="ayuda-seccion">No se pueden cambiar: para adaptar una, duplícala y edita la copia en «Propias».</p>
        <ul className="cultivos recetas">
          {RECETAS_PREDEFINIDAS.map((r) => (
            <li key={r.id} id={anclaReceta(r.id)} className="tarjeta" data-receta={r.nombre}>
              <h3>{r.nombre}</h3>
              <p className="meta">{r.descripcion}</p>
              <Dibujo receta={r} perfiles={nombres} />
              <Fases receta={r} perfiles={nombres} />
              <PreviaDeReceta receta={r} desde={desdeDe(r)} abierta={previaPedida === r.id} zona={zona} />
              <Duplicar receta={r} texto="Duplicar para adaptarla" />
            </li>
          ))}
        </ul>
      </section>

      <section id="propias">
        <h2>Propias</h2>
        {propias.length === 0 ? (
          <Vacio
            para="Una receta propia guarda tus fases, con sus consignas y su duración, para usarla al empezar un cultivo."
            accion={
              <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_NUEVA_RECETA} className="boton secundario">
                Crear una receta
              </EnlacePanel>
            }
          >
            Todavía no hay ninguna: se crean desde cero o copiando una predefinida.
          </Vacio>
        ) : (
          <ul className="cultivos recetas">
            {propias.map((r) => {
              const id = idPropio(r.id)!;
              const valores = valoresDe(r);
              return (
                <li key={r.id} id={anclaReceta(r.id)} className="tarjeta" data-receta={r.nombre}>
                  <h3>{r.nombre}</h3>
                  {r.descripcion ? <p className="meta">{r.descripcion}</p> : null}
                  <Dibujo receta={r} perfiles={nombres} />
                  <Fases receta={r} perfiles={nombres} />
                  <PreviaDeReceta receta={r} desde={desdeDe(r)} abierta={previaPedida === r.id} zona={zona} />
                  <details className="editar-cultivo editar-receta" open={editar === String(id)} data-editar-receta={id}>
                    <summary>Editar</summary>
                    <EditorReceta
                      id={id}
                      inicial={{ nombre: r.nombre, descripcion: r.descripcion, fases: r.fases, transiciones: r.transiciones }}
                      {...delEditor}
                    />
                    <details className="formulario-alternativo">
                      <summary>Editar con el formulario (sin arrastrar)</summary>
                      <FormularioReceta
                        id={id}
                        valores={valores}
                        filasTransiciones={filasTransiciones(valores.transiciones?.length ?? 0)}
                        {...comunes}
                      />
                    </details>
                  </details>
                  <div className="fila acciones-receta">
                    <Duplicar receta={r} texto="Duplicar" />
                    <BotonConfirmar
                      accion={borrar}
                      campos={{ id }}
                      objeto={`la receta «${r.nombre}»`}
                      aviso="Se borra la receta con sus fases. Los cultivos que ya se empezaron con ella no cambian. No se puede deshacer."
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="ayuda-seccion">
          Editar o borrar una receta no cambia los cultivos que ya se empezaron con ella: sus cambios de fase están en
          la página de cada cultivo.
        </p>
      </section>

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
            <details className="formulario-alternativo">
              <summary>Crearla con el formulario (sin arrastrar)</summary>
              <FormularioReceta
                valores={{ nombre: "", descripcion: "", fases: [], transiciones: [] }}
                filasTransiciones={filasTransiciones(0)}
                {...comunes}
              />
            </details>
          </div>
        </PanelDerecho>
      ) : null}
    </>
  );
}
