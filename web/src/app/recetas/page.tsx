import { planDeFase, textoPlan } from "@/lib/aclimatacion-pasos";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { TEMPERATURA_HABITACION_FRESCA_C, especieDeReceta, filtrarEspecies, recetasPorEspecie, textoUltimaFase, type Especie } from "@/lib/especies";
import { NOMBRE_ARCHIVO_ESPECIES, TAMANO_MAXIMO_ARCHIVO_ESPECIES, rutaDescargaEspecies } from "@/lib/especies-archivo";
import { catalogoEspecies, idDeEspecie } from "@/lib/especies-propias";
import { encajeDeCajas, ordenarPorEncaje } from "@/lib/encaje-cajas";
import { listarEstaciones } from "@/lib/estaciones";
import { modoDemo } from "@/lib/demo";
import { equiposDeClima } from "@/lib/piezas-estacion";
import { resultadosPorEspecie } from "@/lib/resultados-especie";
import { proponerClase } from "@/lib/clase-fase";
import { ahoraSegundos, fechaFormulario } from "@/lib/cultivos";
import { DIAS_FASE_NUEVA, type Borrador } from "@/lib/editor-receta";
import { nodosDeReceta, type PerfilesDeFlujo } from "@/lib/flujo";
import { extrasDePerfil } from "@/lib/umbral-riego";
import { previsualizar, sigueElAnio, textoFecha } from "@/lib/grafo-receta";
import { listarPerfiles } from "@/lib/perfiles";
import {
  DIAS_FASE,
  MAXIMO_FASES,
  MAXIMO_SALIDAS,
  MAXIMO_TAREAS_FASE,
  DESFASE_MESES,
  RECETAS_PREDEFINIDAS,
  anclaReceta,
  esLineal,
  hastaCuando,
  idPropio,
  salidasDe,
  textoCondicion,
  transicionesLineales,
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
import { EnlacePanel, PanelDerecho, enlacePanel, panelPedido } from "../componentes/panel-derecho";
import { SeccionPlegable } from "../componentes/seccion-plegable";
import { VistaPreviaReceta } from "../componentes/vista-previa-receta";
import { borrar as borrarEspecie, duplicar as duplicarEspecie } from "../especies/acciones";
import { ESPECIE_VACIA, valoresDeEspecie } from "../especies/valores";
import { BotonBorrar, MenuAcciones } from "../componentes/menu-acciones";
import { BarraFiltros } from "../componentes/barra-filtros";
import { Campo } from "../componentes/campo";
import { Chip } from "../componentes/chip";
import { borrar, duplicar, moverCalendario, type ValoresReceta } from "./acciones";
import { CompartirEspecie } from "./compartir-especie";
import { FichaEspecie } from "./ficha-especie";
import { FormularioEspecie, ImportarEspecies } from "./formulario-especie";
import { ImportarReceta } from "./importar-receta";
import { TAMANO_MAXIMO_ARCHIVO_RECETA, nombreArchivoReceta, rutaDescargaReceta } from "@/lib/recetas-archivo";
import { Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { Plegable } from "@/app/componentes/plegable";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { Ilustracion, esIlustracion, ilustracionDeTipo } from "../componentes/ilustracion";
import { conRutaBase } from "@/lib/ruta-base";
import { hayLucesDeColores } from "@/lib/luces-instaladas";
import { tareasSugeridas } from "@/lib/tareas-sugeridas";
import { NOMBRES_TIPO, TIPOS_CULTIVO, TIPO_POR_DEFECTO, esTipoCultivo, nombreClase, nombreTipo } from "@/lib/tipo-cultivo";
import { seEnsenaElTipo } from "../componentes/chip-tipo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "recetas") };

/** «día 3 · cultivo», «al entrar, cada 7 días · cultivo». */
function textoPlantilla(t: PlantillaTarea): string {
  const cuando = t.dia === 0 ? "al entrar" : `día ${t.dia}`;
  const repite = t.repetir_dias === null ? "" : `, cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}`;
  return `${cuando}${repite} · ${TIPOS_TAREA[t.tipo].toLowerCase()}`;
}

/** « · luz 18 h (06:00–00:00)» si el perfil de la fase lleva horario de luz, y su umbral de riego. */
function extrasDe(p: Parameters<typeof extrasDePerfil>[0]): string {
  const extras = extrasDePerfil(p);
  return extras ? ` · ${extras}` : "";
}

function Fases({ receta, perfiles }: { receta: Receta; perfiles: PerfilesDeFlujo }) {
  // Con ramas, cada fase dice además sus salidas en lista (y encima va el dibujo).
  const lineal = esLineal(receta);
  return (
    <ol className="fases-receta">
      {receta.fases.map((f, i) => (
        <li key={i}>
          <strong>{f.nombre}</strong>
          {f.dias === null ? `, ${hastaCuando(receta, i)}` : `, ${f.dias} ${f.dias === 1 ? "día" : "días"}`} ·{" "}
          {f.fuera ? (
            <span data-fuera-de-la-caja>fuera de la caja: no se aplica ningún perfil</span>
          ) : (
            <>
              {perfiles.get(f.perfil)?.nombre ?? <span className="error">perfil borrado: corrige la fase</span>}
              {extrasDe(perfiles.get(f.perfil))}
              {planDeFase(f) ? <span data-aclimatar>{` · se aclimata ${textoPlan(planDeFase(f)!)}`}</span> : null}
            </>
          )}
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
    especie: r.especie ?? "",
    fases: r.fases.map((f) => ({
      nombre: f.nombre,
      clase: f.clase,
      perfil: f.perfil,
      dias: f.dias === null ? "" : String(f.dias),
      fuera: f.fuera ? "si" : "",
      aclimatar_dias: f.aclimatar_dias ? String(f.aclimatar_dias) : "",
      aclimatar_cada_h: f.aclimatar_cada_h ? String(f.aclimatar_cada_h) : "",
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
          fecha_dia: t.fecha ? String(t.fecha.dia) : "",
          fecha_mes: t.fecha ? String(t.fecha.mes) : "",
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

/**
 * Mover unos meses el calendario de una receta que sigue el año (hemisferio sur, un ciclo
 * adelantado): un formulario normal, sin JavaScript. Las que no tienen salidas por fecha no lo enseñan.
 */
function MoverCalendario({ receta }: { receta: Receta }) {
  if (!sigueElAnio(receta)) return null;
  const ancla = anclaReceta(receta.id);
  const fechas = receta.transiciones.flatMap((t) => (t.condicion === "fecha" && t.fecha ? [textoFecha(t.fecha)] : []));
  return (
    <Plegable data-mover-calendario={receta.nombre} forma="titulo" resumen="Mover el calendario (hemisferio sur, ciclo adelantado)">
      <p className="ayuda">
        Esta receta cambia de fase por fecha: el {fechas.join(" y el ")}. Si tus estaciones van al revés (hemisferio sur) o tu
        ciclo va adelantado o atrasado, mueve todas sus fechas unos meses.{" "}
        {receta.propia
          ? "Los cambios de fase que ya estén programados en un cultivo no se tocan."
          : "Es una receta predefinida: se guarda una copia tuya con el calendario movido."}
      </p>
      <form action={moverCalendario} className="fila">
        <input type="hidden" name="receta" value={receta.id} />
        <label htmlFor={`${ancla}-meses`}>Mover todas las fechas</label>
        <select id={`${ancla}-meses`} name="meses" defaultValue="6">
          {Array.from({ length: DESFASE_MESES.max }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? "mes" : "meses"} más tarde{n === 6 ? " (hemisferio sur)" : ""}
            </option>
          ))}
        </select>
        <Boton type="submit" variante="secundario" tamano="pequeno">
          Mover
        </Boton>
      </form>
    </Plegable>
  );
}

/** Botón para duplicar una receta como propia y adaptarla. */
function Duplicar({ receta, texto }: { receta: Receta; texto: string }) {
  return (
    <form action={duplicar} data-duplicar-receta>
      <input type="hidden" name="receta" value={receta.id} />
      <Boton type="submit" variante="discreto" tamano="pequeno">
        {texto}
      </Boton>
    </form>
  );
}

/** El dibujo de una receta con ramas (las lineales se leen bien en la lista). */
function Dibujo({ receta, perfiles }: { receta: Receta; perfiles: PerfilesDeFlujo }) {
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

/** Lo más largo que se busca en el catálogo. */
const TEXTO_MAXIMO_BUSCADOR = 100;

type Parametros = Record<string, string | string[] | undefined>;

/** El panel derecho con el alta de una receta (`/recetas?panel=nueva-receta`). */
const PANEL_NUEVA_RECETA = "nueva-receta";
/** El panel derecho con la importación de una receta desde un archivo (`/recetas?panel=importar-receta`). */
const PANEL_IMPORTAR = "importar-receta";
/** Los paneles derechos de las especies propias: el alta y la importación. */
const PANEL_NUEVA_ESPECIE = "nueva-especie";
const PANEL_IMPORTAR_ESPECIES = "importar-especies";
/** Compartir una especie propia con todo lo suyo (`/recetas?panel=compartir-especie&especie=<clave>`). */
const PANEL_COMPARTIR_ESPECIE = "compartir-especie";

/** «Empezar un cultivo» con esta receta: el asistente de alta, con la especie y la receta ya puestas. */
function enlaceEmpezar(receta: Receta, especie: Especie | null): string {
  const tipo = receta.tipo === TIPO_POR_DEFECTO ? undefined : receta.tipo;
  return enlaceCon("/cultivos/nuevo", { tipo, especie: especie?.nombre, receta: receta.id });
}

/** Una receta nueva para una especie: sus fases con sus perfiles, el centro de sus días y las tareas que suelen hacerse en ellas. */
function borradorDeEspecie(e: Especie, perfilInicial: string): Borrador {
  const fases = e.fases.slice(0, MAXIMO_FASES).map((f, i, todas) => {
    const centro = f.dias && i < todas.length - 1 ? Math.round((f.dias.min + f.dias.max) / 2) : null;
    const dias = i === todas.length - 1 ? null : Math.min(DIAS_FASE.max, Math.max(DIAS_FASE.min, centro ?? DIAS_FASE_NUEVA));
    const clase = proponerClase(e.tipo, i, todas.length);
    return { nombre: f.nombre, clase, perfil: f.perfil ?? perfilInicial, dias, tareas: tareasSugeridas(e.tipo, clase, dias) };
  });
  return { nombre: "", descripcion: "", especie: e.clave, fases, transiciones: transicionesLineales(fases) };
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
 * (las de serie, src/lib/especies.ts, y las propias, src/lib/especies-propias.ts), plegada, con su
 * ficha y debajo sus recetas, las que guardan esa especie (`recetasPorEspecie`), las propias primero. Van en
 * tarjetas agrupadas por tipo, todas cerradas: solo se pinta abierta la que se está editando o la
 * que tiene la receta que se edita o previsualiza. Arriba, el buscador (`?q=`, por nombre común o
 * científico) y el filtro por tipo (`?tipo=`), un formulario GET, y los enlaces a las recetas
 * propias. Las propias que no son de ninguna especie van en su bloque, al final. El alta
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

  const deColores = hayLucesDeColores();
  const perfilesEnteros = listarPerfiles().map((p) => (deColores ? p : { ...p, luces: null }));
  const perfiles = perfilesEnteros.map((p) => ({ id: p.id, nombre: p.nombre, luz: p.luz, luz_brillo_pct: p.luz_brillo_pct, luces: p.luces, riego_umbral_pct: p.riego_umbral_pct, agua: p.agua }));
  const nombres: PerfilesDeFlujo = new Map(perfiles.map((p) => [p.id, p]));
  const propias = listarRecetasPropias();
  const catalogo = catalogoEspecies();
  // «Tus resultados» de cada especie con algún cultivo cerrado (src/lib/resultados-especie.ts).
  // Si cada caja puede con cada especie, por lo que ha conseguido hasta ahora.
  const cajas = listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }));
  const equipos = equiposDeClima(cajas.map((c) => c.id));
  const enCajas = (e: Especie) => {
    const encajes = encajeDeCajas(e.fases, cajas.map((c) => c.id), ahoraSegundos(), zonaHoraria(), undefined, equipos);
    return ordenarPorEncaje(cajas, encajes).flatMap((c) => (encajes.has(c.id) ? [{ ...c, encaje: encajes.get(c.id)! }] : []));
  };
  const resultados = resultadosPorEspecie(catalogo, ahoraSegundos());
  const especies = catalogo.map((e) => ({ clave: e.clave, nombre: e.nombre, tipo: e.tipo }));
  const { porEspecie, sinEspecie } = recetasPorEspecie([...propias, ...RECETAS_PREDEFINIDAS], catalogo);
  const tipoPedido = uno("tipo");
  const filtro = { texto: (uno("q") ?? "").trim().slice(0, TEXTO_MAXIMO_BUSCADOR), tipo: esTipoCultivo(tipoPedido) ? tipoPedido : null };
  const filtrado = filtro.texto !== "" || filtro.tipo !== null;
  const visibles = filtrarEspecies(catalogo, filtro);
  const grupos = TIPOS_CULTIVO.map((tipo) => ({ tipo, suyas: visibles.filter((e) => e.tipo === tipo) })).filter((g) => g.suyas.length > 0);
  // Una receta sin especie no tiene nombre que buscar: con texto no sale; por tipo, sí.
  const pasa = (r: Receta) => {
    const especie = especieDeReceta(r, catalogo);
    return especie ? visibles.includes(especie) : !filtro.texto && (filtro.tipo === null || r.tipo === filtro.tipo);
  };
  const propiasVisibles = propias.filter(pasa);
  const sinEspecieVisibles = sinEspecie.filter(pasa);
  const comunes = { perfiles, especies, filas: MAXIMO_FASES, diasMin: DIAS_FASE.min, diasMax: DIAS_FASE.max, filasTareas: MAXIMO_TAREAS_FASE };
  const delEditor = {
    perfiles,
    especies,
    maximoFases: MAXIMO_FASES,
    maximoSalidas: MAXIMO_SALIDAS,
    diasMin: DIAS_FASE.min,
    diasMax: DIAS_FASE.max,
    zona,
    hoy,
  };
  const perfilInicial = perfiles.find((p) => p.id === "predefinido:incubacion")?.id ?? perfiles[0]?.id ?? "";
  // «Crear una receta para esta especie»: el alta, con sus fases ya puestas.
  const especieNueva = catalogo.find((e) => e.clave === uno("especie")) ?? null;
  const nueva: Borrador = especieNueva?.fases.length
    ? borradorDeEspecie(especieNueva, perfilInicial)
    : {
        nombre: "",
        descripcion: "",
        especie: especieNueva?.clave ?? null,
        fases: [{ nombre: "Incubación", clase: "arranque", perfil: perfilInicial, dias: 14, tareas: [] }],
        transiciones: [],
      };
  const ruta = "/recetas";
  const conAlta = panelPedido(parametros) === PANEL_NUEVA_RECETA;
  const conImportar = panelPedido(parametros) === PANEL_IMPORTAR;
  const conAltaEspecie = panelPedido(parametros) === PANEL_NUEVA_ESPECIE;
  const conImportarEspecies = panelPedido(parametros) === PANEL_IMPORTAR_ESPECIES;
  const editarEspecie = uno("editar-especie");
  // La receta que se edita o se previsualiza: su especie se pinta abierta.
  const pedida = (r: Receta) => r.id === previaPedida || (editar !== null && r.id === `propia:${editar}`);

  /** La tarjeta de una receta: la predefinida se duplica para adaptarla; la propia, además, se edita y se borra. */
  const tarjeta = (r: Receta, especie: Especie | null) => {
    const id = idPropio(r.id);
    const valores = id === null ? null : valoresDe(r);
    return (
      <Tarjeta como="li" key={r.id} id={anclaReceta(r.id)} data-receta={r.nombre} data-propia={r.propia ? "" : undefined} titulo={r.nombre} nivel={especie ? 4 : 3} variante={r.propia ? "destacada" : "normal"} junto={r.propia ? <Chip tono="info">Propia</Chip> : undefined}>
        <p className="meta">
          {/* El tipo, solo si la receta o algún cultivo no son de setas (chip-tipo.tsx). */}
          {[
            r.propia ? null : "Predefinida",
            r.tipo !== TIPO_POR_DEFECTO || seEnsenaElTipo() ? nombreTipo(r.tipo).toLowerCase() : null,
            r.descripcion || null,
          ]
            .filter(Boolean)
            .join(" · ")}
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
        <MoverCalendario receta={r} />
        {id !== null && valores ? (
          <Plegable className="editar-receta" abierto={editar === String(id)} data-editar-receta={id} resumen="Editar">
            <EditorReceta
              id={id}
              tipo={r.tipo}
              inicial={{ nombre: r.nombre, descripcion: r.descripcion, especie: r.especie, fases: r.fases, transiciones: r.transiciones }}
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
          <MenuAcciones nombre={`la receta «${r.nombre}»`}>
            <Duplicar receta={r} texto="Crear una receta a partir de esta" />
            <BotonEnlace
              nativo
              href={rutaDescargaReceta(r.id)}
              download={nombreArchivoReceta(r.nombre)}
              variante="discreto"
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
          </MenuAcciones>
        </div>
      </Tarjeta>
    );
  };

  /** Al pie de la ficha de una especie: duplicarla y, si es propia, editarla, compartirla, descargarla y borrarla. */
  const accionesDeEspecie = (e: Especie) => {
    const id = idDeEspecie(e.clave);
    return (
      <>
        {id !== null ? (
          <Plegable forma="titulo" abierto={editarEspecie === String(id)} data-editar-especie={id} resumen="Editar la especie">
            <FormularioEspecie id={id} valores={valoresDeEspecie(e)} perfiles={perfiles} />
          </Plegable>
        ) : null}
        <div className="fila acciones-receta">
          <form action={duplicarEspecie} data-duplicar-especie={e.clave}>
            <input type="hidden" name="especie" value={e.clave} />
            <Boton type="submit" variante="secundario" tamano="pequeno" aria-label={`Duplicar la especie «${e.nombre}» como propia`}>
              Duplicar como propia
            </Boton>
          </form>
          {id !== null ? (
            <>
              <EnlacePanel
                ruta={ruta}
                parametros={{ ...parametros, especie: e.clave }}
                panel={PANEL_COMPARTIR_ESPECIE}
                aria-label={`Compartir la especie «${e.nombre}» con sus recetas y sus perfiles`}
              >
                Compartir
              </EnlacePanel>
              <BotonEnlace
                nativo
                href={rutaDescargaEspecies(e.clave)}
                download={NOMBRE_ARCHIVO_ESPECIES}
                variante="secundario"
                tamano="pequeno"
                aria-label={`Descargar la especie «${e.nombre}» como archivo`}
              >
                Descargar
              </BotonEnlace>
              <BotonBorrar accion={borrarEspecie} campos={{ id }} objeto={`la especie «${e.nombre}»`} />
            </>
          ) : null}
          <BotonEnlace nativo href={`#${e.clave}`} variante="discreto" tamano="pequeno" data-enlace-especie={e.clave} aria-label={`Enlace a la ficha de «${e.nombre}»`}>
            Enlace a esta ficha
          </BotonEnlace>
        </div>
      </>
    );
  };

  const cabecera = ayudaDePagina({
    titulo: "Especies y recetas",
    termino: { clave: "receta" },
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Elige una especie para ver su ficha y sus recetas: la predefinida, que no se cambia, y las tuyas, con la especie que les
        pongas. Para adaptar una receta, «Crear una receta a partir de esta» y edita la copia; para adaptar una especie,
        «Duplicar como propia». Las recetas que no son de ninguna van al final, en «Recetas sin especie».
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        junto={cabecera.junto}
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

      <Seccion id="intro" titulo="Especies y recetas" tituloSoloLector ayuda={cabecera.ayuda}>
        <BarraFiltros
          accion={ruta}
          etiqueta="Buscar una especie"
          quitar={filtrado ? ruta : null}
          desplazar={false}
          data-filtro-especies
        >
          <Campo etiqueta="Especie">
            <input id="especies-q" type="search" name="q" defaultValue={filtro.texto} maxLength={TEXTO_MAXIMO_BUSCADOR} placeholder="albahaca, Pleurotus…" />
          </Campo>
          <Campo etiqueta="Tipo">
            <select id="especies-tipo" name="tipo" defaultValue={filtro.tipo ?? ""}>
              <option value="">Todos</option>
              {TIPOS_CULTIVO.map((t) => (
                <option key={t} value={t}>
                  {NOMBRES_TIPO[t].plural}
                </option>
              ))}
            </select>
          </Campo>
        </BarraFiltros>
        {propiasVisibles.length > 0 ? (
          <nav aria-labelledby="tus-recetas" className="recetas-propias" data-tus-recetas>
            <h2 id="tus-recetas">Tus recetas</h2>
            <ul>
              {propiasVisibles.map((r) => (
                <li key={r.id}>
                  <a href={`#${anclaReceta(r.id)}`}>{r.nombre}</a>{" "}
                  <span className="meta">({especieDeReceta(r, catalogo)?.nombre ?? "sin especie"})</span>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <p className="fila" data-acciones-especies>
          <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_NUEVA_ESPECIE}>
            Nueva especie
          </EnlacePanel>
          <EnlacePanel ruta={ruta} parametros={parametros} panel={PANEL_IMPORTAR_ESPECIES}>
            Importar especies
          </EnlacePanel>
          {catalogo.some((e) => e.propia) ? (
            <BotonEnlace nativo href={rutaDescargaEspecies()} download={NOMBRE_ARCHIVO_ESPECIES} variante="secundario" tamano="pequeno">
              Descargar mis especies
            </BotonEnlace>
          ) : null}
        </p>
      </Seccion>

      {/* Las especies, en tarjetas agrupadas por tipo (el dibujo, el nombre, el científico, sus
          recetas, la dificultad y a qué temperatura fructifica); la que se abre ocupa todo el
          ancho, con su ficha a un lado y sus recetas al otro (estilos/paginas/recetas.css). */}
      {grupos.map(({ tipo, suyas }) => (
        <div key={tipo} role="group" className="grupo-especies" aria-labelledby={`especies-${tipo}`} data-grupo-especies={tipo}>
          <h2 id={`especies-${tipo}`}>{NOMBRES_TIPO[tipo].plural}</h2>
          <div className="rejilla-especies pila" data-rejilla-especies>
            {suyas.map((e) => {
              const recetas = porEspecie.get(e.clave)!;
              const ultima = textoUltimaFase(e);
              return (
                <SeccionPlegable
                  key={e.clave}
                  id={e.clave}
                  className="especie-plegable"
                  nivel={3}
                  titulo={
                    <span className="nombre-especie">
                      <Ilustracion nombre={esIlustracion(e.clave) ? e.clave : ilustracionDeTipo(e.tipo)} />
                      {e.nombre}
                    </span>
                  }
                  resumen={
                    <>
                      {e.propia ? "Propia · " : null}
                      {e.cientifico ? (
                        <>
                          <i>{e.cientifico}</i> ·{" "}
                        </>
                      ) : null}
                      {cuentaRecetas(recetas)}
                      {e.notas.dificultad ? ` · dificultad ${e.notas.dificultad}` : null}
                      {ultima ? ` · ${ultima}` : null}
                    </>
                  }
                  abierta={recetas.some(pedida) || e.clave === `propia-${editarEspecie}`}
                >
                  <Seccion id={e.clave} titulo={e.nombre} nivel={3} data-especie={e.nombre}>
                    <div className="especie-abierta">
                      <FichaEspecie especie={e} perfiles={perfilesEnteros} resultados={resultados.get(e.clave)} cajas={enCajas(e)}>
                        {accionesDeEspecie(e)}
                      </FichaEspecie>
                      {recetas.length > 0 ? (
                        <ul className="lista-limpia rejilla rejilla-ancha recetas" aria-label={`Recetas de ${e.nombre}`}>
                          {recetas.map((r) => tarjeta(r, e))}
                        </ul>
                      ) : (
                        <EstadoVacio
                          para="Con una, al empezar un cultivo de esta especie se programan solas sus fases."
                          accion={
                            <EnlacePanel ruta={ruta} parametros={{ ...parametros, especie: e.clave }} panel={PANEL_NUEVA_RECETA} tamano="normal">
                              Crear una receta para esta especie
                            </EnlacePanel>
                          }
                        >
                          Esta especie no tiene recetas.
                        </EstadoVacio>
                      )}
                    </div>
                  </Seccion>
                </SeccionPlegable>
              );
            })}
          </div>
        </div>
      ))}
      {visibles.length === 0 ? (
        <EstadoVacio motivo="filtro" accion={<Link href={ruta}>Ver todas las especies</Link>}>
          Ninguna especie pasa el filtro.
        </EstadoVacio>
      ) : null}

      {!filtrado || sinEspecieVisibles.length > 0 ? (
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
            <p className="meta">Todas tus recetas son de una especie: están con ella, más arriba.</p>
          ) : (
            <ul className="lista-limpia rejilla rejilla-ancha recetas">{sinEspecieVisibles.map((r) => tarjeta(r, null))}</ul>
          )}
          <p className="ayuda-seccion" data-ayuda-seccion>
            Editar o borrar una receta no cambia los cultivos que ya se empezaron con ella: sus cambios de fase están en
            la página de cada cultivo.
          </p>
        </Seccion>
      ) : null}

      <Plegable className="como-funcionan-recetas" data-como-funcionan forma="titulo" resumen="Cómo funciona una receta y de dónde salen los valores">
        <p className="ayuda-seccion" data-ayuda-seccion>
          Una receta es una serie de fases, cada una con un perfil de consignas y una duración. De una fase se pasa a la
          siguiente al cumplir sus días, o, en las recetas con ramas, al anotar un hito (una cosecha) o a mano, y se
          puede volver a una anterior para otra oleada u otro corte. Al{" "}
          <Link href={enlaceNuevoCultivo()}>empezar un cultivo</Link> con una receta, la web deja programado el cambio de
          perfil de cada fase: la primera se aplica al momento y las siguientes a las 09:00 del día que les toca (lo que
          espera a un hito o a alguien, cuando ocurre). Los
          perfiles no tocan los tiempos máximos de la caja, y cerrar el cultivo cancela lo que quede pendiente. Cada fase
          puede llevar además sus tareas (revisar, abrir la bolsa, regar…), que se crean solas en el cultivo al entrar en ella;
          si sale de la fase, las que aún no tocaban van a la papelera.
        </p>
        <Aviso tono="info" como="p" className="aviso-valores">
          <strong>Valores de partida a ajustar.</strong> Las fichas y las recetas predefinidas salen de la bibliografía
          (en setas, Stamets, <i>Growing Gourmet and Medicinal Mushrooms</i>, y guías de productores; en brotes, plantas y
          propagación, guías de extensión agraria) y cada cepa o variedad, sustrato y caja piden los suyos: revísalos antes de fiarte de ellos y guarda tus ajustes en un perfil o una receta propios. Las
          cajas calientan pero no enfrían: lo que pida menos de {TEMPERATURA_HABITACION_FRESCA_C} °C solo se consigue en
          una habitación fresca o con un aparato de frío. No hay cifras de rendimiento: dependen demasiado de la cepa o la variedad y del sustrato.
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
            <EditorReceta key={especieNueva?.clave ?? ""} inicial={nueva} {...delEditor} />
            <Plegable className="formulario-alternativo" forma="titulo" resumen="Crearla con el formulario (sin arrastrar)">
              <FormularioReceta
                valores={{ nombre: "", descripcion: "", tipo: especieNueva?.tipo, especie: especieNueva?.clave, fases: [], transiciones: [] }}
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
      {conAltaEspecie ? (
        <PanelDerecho
          id={PANEL_NUEVA_ESPECIE}
          titulo="Nueva especie"
          subtitulo="Sus fases y sus valores orientativos"
          ruta={ruta}
          parametros={parametros}
        >
          <FormularioEspecie valores={ESPECIE_VACIA} perfiles={perfiles} />
        </PanelDerecho>
      ) : null}
      {conImportarEspecies ? (
        <PanelDerecho
          id={PANEL_IMPORTAR_ESPECIES}
          titulo="Importar especies"
          subtitulo="Desde el archivo que da «Compartir» o «Descargar»"
          ruta={ruta}
          parametros={parametros}
        >
          <ImportarEspecies maximoBytes={TAMANO_MAXIMO_ARCHIVO_ESPECIES} demo={modoDemo()} volver={enlacePanel(ruta, {}, PANEL_IMPORTAR_ESPECIES)} />
        </PanelDerecho>
      ) : null}
      {panelPedido(parametros) === PANEL_COMPARTIR_ESPECIE ? (
        <PanelDerecho
          id={PANEL_COMPARTIR_ESPECIE}
          titulo={`Compartir ${especieNueva ? `«${especieNueva.nombre}»` : "una especie"}`}
          subtitulo="Con sus recetas y sus perfiles, en un solo archivo"
          ruta={ruta}
          parametros={{ ...parametros, especie: undefined }}
        >
          <CompartirEspecie clave={uno("especie") ?? ""} />
        </PanelDerecho>
      ) : null}
    </>
  );
}
