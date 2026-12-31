import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import {
  PASOS_ASISTENTE,
  cajasAsistente,
  camposAsistente,
  completarAsistente,
  esPasoAsistente,
  gastosEscritos,
  indicePaso,
  leerAsistente,
  nombrePropuesto,
  ordenarRecetas,
  pasoInicial,
  recetaPropuesta,
  resolverPaso,
  resumenAsistente,
  rutaAsistente,
  type CajaAsistente,
  type Compatibilidad,
  type EstadoAsistente,
  type PasoAsistente,
} from "@/lib/asistente-cultivo";
import { encajeDeCajas, fasesEnLaCaja, ordenarPorEncaje } from "@/lib/encaje-cajas";
import { DIAS_ENCAJE, type EncajeCaja } from "@/lib/encaje";
import { especieDeCultivo } from "@/lib/limites-caja";
import { companeroNuevo, companerosPorCaja, convivenciaCon, rutaPropuesta } from "@/lib/companeros-caja";
import type { Convivencia as DatosConvivencia } from "@/lib/companeros";
import { ahoraSegundos, fechaFormulario, gramos, leerFecha, leerGramos, listarCultivos } from "@/lib/cultivos";
import { buscarEspecie, especiesDeTipo, recetaDePartida, textoDeEspecie, type Especie } from "@/lib/especies";
import { catalogoEspecies } from "@/lib/especies-propias";
import { especieQuePideAgua, estacionesConAguaPocasSales } from "@/lib/agua-pocas-sales";
import { opcionesOrigen } from "@/lib/genealogia";
import { faseQueToca, previsualizar } from "@/lib/grafo-receta";
import { CATEGORIAS_DEL_CULTIVO, consumosDeRecetas, listarInsumos } from "@/lib/inventario";
import { textoCantidad } from "@/lib/inventario-formato";
import { textoHorarioLuz, type HorarioLuz } from "@/lib/horario-luz";
import { extrasDePerfil, textoUmbralRiego } from "@/lib/umbral-riego";
import { listarPerfiles } from "@/lib/perfiles";
import { luzDeEstacion, piezasDeEstacion } from "@/lib/piezas-estacion";
import { buscarReceta, listarRecetas, resumenReceta, type Receta } from "@/lib/recetas";
import { consignasPuestas, recolector } from "@/lib/recolector";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { TextoEncaje } from "@/app/componentes/encaje-caja";
import { crearConAsistente } from "../acciones";
import { NoDisponible, EstadoVacio } from "../../componentes/compartidos";

import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Convivencia, TextoConvivencia } from "../../componentes/convivencia";
import { CamposSustratoYGasto } from "../../componentes/campos-con-que";
import { BotonesPaso, PasosAsistente } from "../../componentes/pasos-asistente";
import { VistaPreviaReceta } from "../../componentes/vista-previa-receta";
import { cargarVista } from "@/lib/vista-activa";
import { Chip } from "@/app/componentes/chip";
import { Ilustracion, ilustracionDeEspecie, ilustracionDeTipo } from "@/app/componentes/ilustracion";
import { Aviso } from "@/app/componentes/aviso";
import { formatoFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";
import { NOMBRES_TIPO, TIPOS_CULTIVO, TIPO_POR_DEFECTO, mayuscula, vocabulario } from "@/lib/tipo-cultivo";
import { seEnsenaElTipo } from "../../componentes/chip-tipo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Empezar un cultivo · Cultivos" };

type Busqueda = Record<string, string | string[] | undefined>;

/**
 * Asistente para empezar un cultivo (src/lib/asistente-cultivo.ts): tipo, qué, cómo, dónde, con
 * qué y resumen. Cada paso es un formulario GET a esta misma página con lo de los demás pasos en
 * campos ocultos: «Siguiente» valida el paso y «Atrás» vuelve sin perder nada. El resumen
 * manda todo a la acción de alta. `?estacion=<id>` deja la caja elegida y `?origen=<id>`, el
 * cultivo de origen. El formulario único de siempre sigue en /cultivos («alta rápida»).
 */
export default async function NuevoCultivo({ searchParams }: { searchParams: Promise<Busqueda> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const p = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const todas = listarRecetas();
  const perfiles = listarPerfiles();
  const origenes = opcionesOrigen();
  const insumos = listarInsumos()
    .filter((i) => CATEGORIAS_DEL_CULTIVO.includes(i.categoria))
    .map((i) => ({ id: i.id, nombre: i.nombre, categoria: i.categoria, unidad: i.unidad, existencias: i.existencias }));

  let leido = leerAsistente(p, fechaFormulario(ahora_s, zona));
  // Las especies del tipo elegido. Al cambiar de tipo, la elegida del catálogo del otro no vale.
  const catalogo = catalogoEspecies();
  const especies = especiesDeTipo(leido.tipo, catalogo);
  if (buscarEspecie(leido.especie, catalogo) && !buscarEspecie(leido.especie, especies)) {
    // Ni el nombre que se propuso con ella; uno escrito a mano se queda.
    const base = nombrePropuesto(leido.especie, [], catalogo).replace(/\d+$/, "");
    const propuesto = leido.nombre.startsWith(base) && /^\d+$/.test(leido.nombre.slice(base.length));
    leido = { ...leido, especie: "", nombre: propuesto ? "" : leido.nombre };
  }
  // Las recetas también son las del tipo: una de setas no le dice nada a una planta.
  const recetas = todas.filter((r) => r.tipo === leido.tipo);
  if (todas.some((r) => r.id === leido.receta && r.tipo !== leido.tipo)) leido = { ...leido, receta: null };
  // «Empezar uno que salga de este» (página de un cultivo): el origen ya elegido.
  const origenPedido = typeof p.origen === "string" && /^\d+$/.test(p.origen) ? Number(p.origen) : null;
  if (p.origen_tipo === undefined && origenPedido !== null && origenes.some((o) => o.id === origenPedido)) {
    leido = { ...leido, origen: { ...leido.origen, tipo: "cultivo", cultivo: origenPedido } };
  }
  const pedido: PasoAsistente = esPasoAsistente(p.paso) ? p.paso : pasoInicial(p);
  // La receta con la que se miran las cajas: la elegida o, si aún no, la propuesta.
  const idReceta = leido.receta ?? recetaPropuesta(leido.especie, recetas, especies);
  const receta = idReceta ? buscarReceta(idReceta) : null;
  const cajas = cajasAsistente(receta, ahora_s, zona, (id) => consignasPuestas(recolector().vivo(id)), undefined, (id) => ({
    piezas: piezasDeEstacion(id),
    luz: luzDeEstacion(id),
  }));
  const libres = cajas.filter((c) => c.libre);
  const estado = completarAsistente(leido, pedido, {
    nombre: nombrePropuesto(leido.especie, listarCultivos().map((c) => c.nombre), especies),
    receta: recetaPropuesta(leido.especie, recetas, especies),
    cajaUnica: libres.length === 1 ? libres[0].id : null,
  });
  const ctx = { zona, recetas, cajas, origenes: origenes.map((o) => o.id), insumos };
  const { paso, errores } = resolverPaso(pedido, estado, ctx);
  // Con los rangos de las especies, si conviviría con los que ya hay en cada caja, en la fase en la que empieza.
  const conCajas = paso === "donde" || paso === "resumen";
  const inicioElegido = leerFecha(estado.inicio, zona);
  const primeraFase = receta?.fases[estado.fase !== "" ? Number(estado.fase) : faseQueToca(receta, Number.isNaN(inicioElegido) ? ahora_s : inicioElegido, zona)] ?? null;
  const nuevo = { nombre: estado.nombre.trim() || "Este cultivo", especie: estado.especie, tipo: estado.tipo };
  const dentro = conCajas ? companerosPorCaja(ahora_s, zona) : new Map();
  // Una primera fase que se pasa fuera de la caja no comparte clima con nadie.
  const este = conCajas && !primeraFase?.fuera ? companeroNuevo(nuevo, primeraFase) : null;
  const juntos = new Map(cajas.map((c) => [c.id, este ? convivenciaCon(dentro.get(c.id), este) : null]));
  // Y si la caja puede con la especie, por lo que ha conseguido hasta ahora: ordena las cajas y lo explica.
  const especie = conCajas ? especieDeCultivo(nuevo, catalogo) : null;
  const encajes = especie ? encajeDeCajas(fasesEnLaCaja(especie, receta), cajas.map((c) => c.id), ahora_s, zona) : new Map<number, EncajeCaja>();
  // Y si la especie pide agua de pocas sales: en las cajas que no la declaran se avisa, sin impedirlo.
  const pideAgua = conCajas ? especieQuePideAgua(nuevo, catalogo) : null;
  const conAgua = pideAgua ? estacionesConAguaPocasSales() : new Set<number>();
  const sinAgua = (id: number | null) => (pideAgua && id !== null && !conAgua.has(id) ? pideAgua.nombre : null);
  const i = indicePaso(paso);
  const anterior = i > 0 ? PASOS_ASISTENTE[i - 1] : null;
  const siguiente = i < PASOS_ASISTENTE.length - 1 ? PASOS_ASISTENTE[i + 1] : null;
  const errorAlta = paso === "resumen" && typeof p.error === "string" ? p.error.slice(0, 500) : null;
  const ocultos = (excepto?: PasoAsistente) =>
    camposAsistente(estado, excepto).map(([c, v], n) => <input key={`${c}-${n}`} type="hidden" name={c} value={v} />);

  return (
    <>
      <CabeceraSeccion
        titulo="Empezar un cultivo"
        acciones={
          <Link href={enlaceNuevoCultivo(estado.estacion ?? undefined)} className="meta" data-alta-rapida>
            Alta rápida, en un solo formulario
          </Link>
        }
      />
      <section data-asistente={paso}>
        <PasosAsistente pasos={PASOS_ASISTENTE} actual={paso} enlace={(id) => rutaAsistente(estado, id as PasoAsistente)} etiqueta="Pasos para empezar un cultivo" />
        {errores.length > 0 || errorAlta ? (
          <Aviso tono="peligro" role="alert" data-errores-paso>
            <p>{errorAlta ?? "Falta algo en este paso:"}</p>
            {errores.length > 0 ? (
              <ul>
                {errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
          </Aviso>
        ) : null}

        {paso === "resumen" ? (
          <Resumen estado={estado} especies={especies} cajas={cajas} zona={zona} ahora_s={ahora_s} perfiles={perfiles} origenes={origenes} insumos={insumos} encaje={estado.estacion === null ? null : (encajes.get(estado.estacion) ?? null)} sinAgua={sinAgua(estado.estacion)} juntos={estado.estacion === null ? null : (juntos.get(estado.estacion) ?? null)} propuesta={estado.estacion === null ? null : rutaPropuesta(estado.estacion, { ...nuevo, fase: primeraFase })}>
            <div className="botones-paso">
              <form action={crearConAsistente} data-formulario="asistente-alta">
                {ocultos()}
                <Boton type="submit">Empezar el cultivo</Boton>
              </form>
              <form method="get" action={conRutaBase("/cultivos/nuevo")}>
                {ocultos()}
                <Boton type="submit" name="paso" value="con-que" variante="secundario" data-anterior="con-que">
                  Atrás: Con qué
                </Boton>
              </form>
            </div>
          </Resumen>
        ) : (
          <form method="get" action={conRutaBase("/cultivos/nuevo")} className="formulario-cultivo formulario-asistente pila hueco-4" data-formulario={`asistente-${paso}`}>
            {ocultos(paso)}
            {paso === "tipo" ? <PasoTipo estado={estado} /> : null}
            {paso === "que" ? <PasoQue estado={estado} especies={especies} /> : null}
            {paso === "como" ? <PasoComo estado={estado} zona={zona} especies={especies} recetas={recetas} /> : null}
            {paso === "donde" ? <PasoDonde estado={estado} cajas={ordenarPorEncaje(cajas, encajes)} juntos={juntos} encajes={encajes} sinAgua={sinAgua} /> : null}
            {paso === "con-que" ? <PasoConQue estado={estado} origenes={origenes} insumos={insumos} /> : null}
            <BotonesPaso
              anterior={anterior}
              siguiente={paso === "donde" && cajas.length === 0 ? null : siguiente}
              textoSiguiente={siguiente?.id === "resumen" ? "Ver el resumen" : undefined}
            />
          </form>
        )}
      </section>
    </>
  );
}

/** Lo primero: del tipo dependen las especies, las recetas, el paso «Con qué» y cómo se habla del cultivo. */
function PasoTipo({ estado }: { estado: EstadoAsistente }) {
  return (
    <fieldset className="paso-asistente" data-tipos-asistente data-tipo-elegido={estado.tipo}>
      <legend>Qué vas a cultivar</legend>
      <ul className="opciones-asistente">
        {TIPOS_CULTIVO.map((t) => (
          <li key={t}>
            <label className="opcion-asistente opcion-especie" data-tipo-opcion={t}>
              <input type="radio" name="tipo" value={t} defaultChecked={estado.tipo === t} />
              <Ilustracion nombre={ilustracionDeTipo(t)} />
              <span>
                <strong>{NOMBRES_TIPO[t].plural}</strong>
                <span className="meta dato-especie">{NOMBRES_TIPO[t].descripcion}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function PasoQue({ estado, especies }: { estado: EstadoAsistente; especies: Especie[] }) {
  const propuesta = nombrePropuesto(estado.especie, listarCultivos().map((c) => c.nombre), especies);
  // La especie elegida, si es del catálogo; si no, lo escrito va en «Otra».
  const delCatalogo = buscarEspecie(estado.especie, especies);
  // Las que no tienen dibujo propio llevan el de su tipo.
  const dibujo = (nombre: string) => {
    const suyo = ilustracionDeEspecie(nombre);
    return suyo === "generica" ? ilustracionDeTipo(estado.tipo) : suyo;
  };
  return (
    <fieldset className="paso-asistente">
      <legend>De qué especie</legend>
      <fieldset className="especies-asistente">
        <legend>Especie</legend>
        <p className="meta">
          {especies.length > 0 ? (
            <>
              Una del <Link href="/recetas">catálogo</Link> propone su receta en el paso siguiente. Se puede escribir
              cualquier otra.
            </>
          ) : (
            <>
              En el <Link href="/recetas">catálogo</Link> no hay ninguna de tipo {NOMBRES_TIPO[estado.tipo].nombre.toLowerCase()}{" "}
              todavía: escribe la tuya.
            </>
          )}
        </p>
        <ul className="opciones-asistente opciones-especie" data-especies={especies.length}>
          {especies.map((e) => (
            <li key={e.clave}>
              <label className="opcion-asistente opcion-especie" data-especie-opcion={e.clave}>
                <input type="radio" name="especie" value={textoDeEspecie(e)} defaultChecked={delCatalogo?.clave === e.clave} />
                <Ilustracion nombre={dibujo(e.nombre)} />
                <span>
                  <strong>{e.nombre}</strong>
                  <span className="meta dato-especie">
                    {e.cientifico ? <i>{e.cientifico}</i> : null}
                    {e.cientifico && (e.notas.dificultad || e.propia) ? " · " : null}
                    {[e.notas.dificultad, e.propia ? "propia" : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
          <li>
            <label className="opcion-asistente opcion-especie" data-especie-opcion="otra">
              <input type="radio" name="especie" value="" defaultChecked={!delCatalogo && (estado.especie !== "" || especies.length === 0)} />
              <Ilustracion nombre={ilustracionDeTipo(estado.tipo)} />
              <span>
                <strong>Otra</strong>
                <span className="meta dato-especie">la que escribas debajo</span>
              </span>
            </label>
          </li>
        </ul>
        <Campo etiqueta="Otra especie" ayuda="Solo cuenta si eliges «Otra».">
          <input
            id="especie-otra-asistente"
            name="especie_otra"
            defaultValue={delCatalogo ? "" : estado.especie}
            maxLength={80}
            autoComplete="off"
            placeholder={estado.tipo === "seta" ? "Agaricus bisporus" : vocabulario(estado.tipo).ejemplos.especie}
          />
        </Campo>
        <input type="hidden" name="marca_especie" value="1" />
        <CampoCasilla etiqueta="Guardarla en mis especies" ayuda="Al empezar el cultivo, con su nombre y su tipo; sus fases y su receta se completan después en el catálogo.">
          <input type="checkbox" name="guardar_especie" value="1" defaultChecked={estado.guardar_especie} />
        </CampoCasilla>
      </fieldset>
      <div className="campos">
        <Campo etiqueta="Nombre" ayuda={<>Vacío: «{propuesta}» (la especie y su número de lote).</>}>
          <input
            id="nombre-asistente"
            name="nombre"
            defaultValue={estado.nombre}
            maxLength={80}
            autoComplete="off"
            placeholder={propuesta}
          />
        </Campo>
        <Campo etiqueta="Inicio">
          <input id="inicio-asistente" name="inicio" type="date" defaultValue={estado.inicio} required />
        </Campo>
      </div>
    </fieldset>
  );
}

function PasoComo({ estado, zona, especies, recetas }: { estado: EstadoAsistente; zona: string; especies: Especie[]; recetas: Receta[] }) {
  const especie = buscarEspecie(estado.especie, especies);
  const partida = recetaDePartida(especie, recetas);
  const ordenadas = ordenarRecetas(especie, recetas);
  const elegida = estado.receta ? (recetas.find((r) => r.id === estado.receta) ?? null) : null;
  const inicio = leerFecha(estado.inicio, zona);
  return (
    <fieldset className="paso-asistente">
      <legend>Con qué receta</legend>
      <p className="ayuda-seccion" data-ayuda-seccion>
        Una <Link href="/recetas">receta</Link> programa sola el perfil de cada fase y crea sus tareas.
        {especie ? ` Primero, las que encajan con ${especie.nombre.toLowerCase()}.` : " Sin especie del catálogo, no hay ninguna recomendada."}
      </p>
      <ul className="opciones-asistente" data-recetas={ordenadas.length}>
        {ordenadas.map(({ receta, recomendada }) => (
          <li key={receta.id}>
            <label className="opcion-asistente" data-receta={receta.id}>
              <input type="radio" name="receta" value={receta.id} defaultChecked={estado.receta === receta.id} />
              <span>
                <strong>{receta.nombre}</strong>{" "}
                {recomendada ? (
                  <Chip tono="exito" data-recomendada>
                    {receta === partida ? "la de esta especie" : "encaja con esta especie"}
                  </Chip>
                ) : null}
                <span className="meta"> {resumenReceta(receta)}</span>
              </span>
            </label>
          </li>
        ))}
        <li>
          <label className="opcion-asistente" data-receta="">
            <input type="radio" name="receta" value="" defaultChecked={estado.receta === ""} />
            <span>
              <strong>Sin receta</strong>
              <span className="meta"> Las fases se anotan a mano y las consignas de la caja no cambian solas.</span>
            </span>
          </label>
        </li>
      </ul>
      {ordenadas.length === 0 ? (
        <EstadoVacio data-sin-recetas>
          No hay recetas de tipo {NOMBRES_TIPO[estado.tipo].nombre.toLowerCase()}: el cultivo empezará sin receta. También puedes{" "}
          <Link href="/recetas?panel=nueva-receta">escribir una</Link> antes.
        </EstadoVacio>
      ) : null}
      {elegida && !Number.isNaN(inicio) ? (
        <div className="vista-previa-asistente" data-vista-previa-asistente={elegida.id}>
          <h3>Calendario de «{elegida.nombre}» desde el inicio</h3>
          <VistaPreviaReceta previa={previsualizar(elegida, inicio, zona)} zona={zona} />
        </div>
      ) : null}
      <p>
        <Boton type="submit" name="paso" value="como" variante="secundario" tamano="pequeno" formNoValidate>
          Ver el calendario de la elegida
        </Boton>
      </p>
    </fieldset>
  );
}

/** Lo que pasa con las consignas si el cultivo va a esa caja. */
function TextoCompatibilidad({ c }: { c: Compatibilidad }) {
  if (c.tipo === "manda") {
    return <>Caja sin cultivos: este mandará en sus consignas y cada fase de la receta las cambiará.</>;
  }
  const comparte = `Comparte caja con «${c.con}», que manda en las consignas: las fases de este solo se anotarán en su diario, sin cambiar la caja.`;
  const de = (o: "perfil" | "caja") => (o === "perfil" ? "las de su fase" : "las que tiene ahora la caja");
  if (c.tipo === "compatible") return <>{comparte} Sus consignas ({de(c.origen)}) casan con las de la primera fase de la receta.</>;
  if (c.tipo === "distinta") {
    return (
      <>
        {comparte}{" "}
        <strong>Sus consignas no casan con las de la receta</strong> ({de(c.origen)}): {c.diferencias.map((d) => d.texto).join("; ")}.
      </>
    );
  }
  return <>{comparte} No se sabe si sus consignas casan con las de la receta.</>;
}

const TONO_COMPATIBILIDAD = { manda: "exito", compatible: "exito", distinta: "aviso", "sin-datos": "neutro" } as const;
const TEXTO_COMPATIBILIDAD = { manda: "manda", compatible: "consignas compatibles", distinta: "consignas distintas", "sin-datos": "sin datos" } as const;

/** La especie pide agua de pocas sales y la caja no la declara: se explica, no impide elegirla. */
function FaltaAgua({ especie }: { especie: string | null }) {
  if (especie === null) return null;
  return (
    <span className="faltas-caja" data-falta-agua-pocas-sales>
      <span>
        <Chip tono="aviso">agua sin declarar</Chip> {especie} pide agua de pocas sales (destilada, de ósmosis o de lluvia) y
        esta caja no la declara. Si ya la usas, márcalo en «Mantenimiento» de la caja.
      </span>
    </span>
  );
}

/** Lo que la receta pide y la caja no lleva: se explica, no impide elegirla. */
function FaltasCaja({ faltas }: { faltas: CajaAsistente["faltas"] }) {
  if (faltas.length === 0) return null;
  return (
    <span className="faltas-caja" data-faltas-caja={faltas.map((f) => f.pieza).join(" ")}>
      {faltas.map((f) => (
        <span key={f.pieza} data-falta={f.pieza}>
          <Chip tono="aviso">{TEXTO_FALTA[f.pieza]}</Chip> {f.texto}
        </span>
      ))}
    </span>
  );
}

const TEXTO_FALTA: Record<CajaAsistente["faltas"][number]["pieza"], string> = {
  atomizadores: "sin atomizadores",
  calentador: "sin calentador",
  ventilador: "sin ventilador",
  co2: "sin sensor de CO₂",
  luz: "sin luz",
};

function PasoDonde({
  estado,
  cajas,
  juntos,
  encajes,
  sinAgua,
}: {
  estado: EstadoAsistente;
  cajas: CajaAsistente[];
  /** El nombre de la especie si pide agua de pocas sales y esa caja no la declara; si no, `null`. */
  sinAgua: (id: number) => string | null;
  juntos: ReadonlyMap<number, DatosConvivencia | null>;
  /** Si cada caja puede con la especie; vacío, no hay especie o su ficha no dice límites. */
  encajes: ReadonlyMap<number, EncajeCaja>;
}) {
  if (cajas.length === 0) {
    return (
      <NoDisponible data-sin-cajas>
        No hay ninguna estación dada de alta: el cultivo necesita una caja. Primero da de alta una en{" "}
        <Link href="/estaciones">Estaciones</Link>.
      </NoDisponible>
    );
  }
  const llenas = cajas.every((c) => !c.libre);
  return (
    <fieldset className="paso-asistente">
      <legend>En qué caja</legend>
      {llenas ? (
        <NoDisponible data-cajas-llenas>
          Todas las cajas tienen sus plazas ocupadas: cierra o traslada un cultivo, o dale más plazas a una caja en su
          «Configuración» (Plazas).
        </NoDisponible>
      ) : null}
      {encajes.size > 0 ? (
        <p className="ayuda" data-orden-encaje>
          Primero las que mejor encajan con la especie, por lo que cada una ha medido en los últimos {DIAS_ENCAJE} días y en el mismo mes
          de otros años. Puedes elegir cualquiera con sitio.
        </p>
      ) : null}
      <ul className="opciones-asistente">
        {cajas.map((c) => (
          <li key={c.id}>
            <label className="opcion-asistente" data-caja={c.nombre} data-libre={c.libre}>
              <input type="radio" name="estacion" value={c.id} defaultChecked={estado.estacion === c.id} disabled={!c.libre} />
              <span>
                <strong>{c.nombre}</strong>{" "}
                <span className="meta dato-especie">
                  {c.ocupadas} de {c.plazas} {c.plazas === 1 ? "plaza ocupada" : "plazas ocupadas"}
                </span>{" "}
                {c.libre ? (
                  <Chip tono={TONO_COMPATIBILIDAD[c.compatibilidad.tipo]} data-compatibilidad={c.compatibilidad.tipo}>
                    {TEXTO_COMPATIBILIDAD[c.compatibilidad.tipo]}
                  </Chip>
                ) : (
                  <Chip tono="peligro" data-llena>
                    sin sitio
                  </Chip>
                )}
                {c.cultivos.length > 0 ? (
                  <span className="cultivos-caja">
                    {c.cultivos.map((x) => `«${x.nombre}» (${x.fase}${x.manda ? ", manda" : ""})`).join(", ")}
                  </span>
                ) : null}
                {c.libre ? (
                  <span className="ayuda compatibilidad-caja">
                    <TextoCompatibilidad c={c.compatibilidad} />
                  </span>
                ) : null}
                {c.libre && juntos.get(c.id) ? (
                  <span className="ayuda compatibilidad-caja">
                    <TextoConvivencia c={juntos.get(c.id)!} />
                  </span>
                ) : null}
                {encajes.get(c.id) ? <TextoEncaje e={encajes.get(c.id)!} /> : null}
                {c.libre ? <FaltasCaja faltas={c.faltas} /> : null}
                {c.libre ? <FaltaAgua especie={sinAgua(c.id)} /> : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function PasoConQue({
  estado,
  origenes,
  insumos,
}: {
  estado: EstadoAsistente;
  origenes: { id: number; nombre: string; detalle: string }[];
  insumos: { id: number; nombre: string; categoria: (typeof CATEGORIAS_DEL_CULTIVO)[number]; unidad: "g" | "kg" | "ml" | "l" | "unidades"; existencias: number }[];
}) {
  const receta = estado.receta ? buscarReceta(estado.receta) : null;
  const o = estado.origen;
  const voc = vocabulario(estado.tipo);
  return (
    <fieldset className="paso-asistente">
      <legend>Con qué</legend>
      <input type="hidden" name="marca_gastos" value="1" />
      {/* En escritorio, el sustrato y lo que se gasta junto al origen (utilidades.css). */}
      <div className="dos-columnas">
        <div className="pila hueco-4">
          <CamposSustratoYGasto
            sustrato={estado.sustrato}
            sustratoG={estado.sustrato_g}
            ejemplares={estado.ejemplares}
            semillaG={estado.semilla_g}
            insumos={insumos}
            consumoReceta={receta ? consumosDeRecetas()[receta.id] : undefined}
            escritos={estado.gastos ? Object.fromEntries(gastosEscritos(estado).map((g) => [g.insumo_id, g.cantidad])) : null}
            receta={receta?.nombre ?? null}
            tipo={estado.tipo}
          />
        </div>
        <fieldset className="origen-asistente" data-origen={o.tipo || "sin"}>
          <legend>{voc.origen.titulo}</legend>
          <div>
            {(
              [
                ["", "Sin indicar"],
                ["cultivo", voc.origen.cultivo],
                ["lote", voc.origen.lote],
              ] as const
            ).map(([valor, texto]) => (
              <CampoCasilla key={valor} etiqueta={texto}>
                <input
                  type="radio"
                  name="origen_tipo"
                  value={valor}
                  defaultChecked={o.tipo === valor}
                  disabled={valor === "cultivo" && origenes.length === 0}
                />
              </CampoCasilla>
            ))}
          </div>
          {/* Sin JavaScript se ven los dos grupos; con :has(), solo el del tipo marcado. */}
          {/* Vale para las dos procedencias, menos en setas: un lote de setas es siempre inóculo. */}
          <div className="campos origen-relacion" data-solo-cultivo={estado.tipo === "seta" || undefined}>
            <Campo etiqueta="Cómo">
              <select id="origen-relacion-asistente" name="origen_relacion" defaultValue={o.relacion}>
                {voc.relacionesOfrecidas.map((r) => (
                  <option key={r} value={r}>
                    {estado.tipo === "seta" ? voc.relaciones[r] : voc.relacionesCortas[r]}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <div className="campos origen-de-cultivo">
            <Campo etiqueta="Cultivo">
              <select id="origen-cultivo-asistente" name="origen_cultivo" defaultValue={o.cultivo ?? ""}>
                <option value="">Elige uno</option>
                {origenes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nombre} ({x.detalle})
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <div className="campos origen-de-lote">
            <Campo etiqueta="Proveedor">
              <input id="lote-proveedor-asistente" name="lote_proveedor" defaultValue={o.proveedor} maxLength={80} placeholder={voc.ejemplos.proveedor} autoComplete="off" />
            </Campo>
            <Campo etiqueta="Referencia">
              <input id="lote-referencia-asistente" name="lote_referencia" defaultValue={o.referencia} maxLength={80} placeholder={voc.ejemplos.lote} autoComplete="off" />
            </Campo>
            <Campo etiqueta="Fecha del lote">
              <input id="lote-fecha-asistente" name="lote_fecha" type="date" defaultValue={o.fecha} />
            </Campo>
          </div>
          <small className="ayuda">
            Opcional: de qué cultivo o de qué lote comprado viene, para seguir su linaje y, {voc.origen.aviso}.
          </small>
        </fieldset>
      </div>
      {insumos.length === 0 ? (
        <p className="meta" data-sin-insumos>
          No hay insumos de cultivo en el <Link href="/inventario">inventario</Link>: no se descuenta nada.
        </p>
      ) : null}
      <Campo etiqueta="Notas">
        <textarea id="notas-asistente" name="notas" defaultValue={estado.notas} maxLength={2000} rows={3} />
      </Campo>
    </fieldset>
  );
}

function Resumen({
  estado,
  especies,
  cajas,
  zona,
  ahora_s,
  perfiles,
  origenes,
  insumos,
  encaje,
  sinAgua,
  juntos,
  propuesta,
  children,
}: {
  estado: EstadoAsistente;
  especies: Especie[];
  cajas: CajaAsistente[];
  zona: string;
  ahora_s: number;
  perfiles: { id: string; nombre: string; luz: HorarioLuz | null; riego_umbral_pct?: number | null }[];
  origenes: { id: number; nombre: string }[];
  insumos: { id: number; nombre: string; unidad: "g" | "kg" | "ml" | "l" | "unidades" }[];
  /** Si la caja elegida puede con la especie; `null`, no hay con qué compararla. */
  encaje: EncajeCaja | null;
  /** El nombre de la especie si pide agua de pocas sales y la caja elegida no la declara; si no, `null`. */
  sinAgua: string | null;
  /** Si conviviría con los que ya hay en la caja elegida; `null`, no comparte. */
  juntos: DatosConvivencia | null;
  /** Dónde se ven las consignas propuestas para todos. */
  propuesta: string | null;
  children: ReactNode;
}) {
  const receta = estado.receta ? buscarReceta(estado.receta) : null;
  const caja = cajas.find((c) => c.id === estado.estacion)!;
  const inicio = leerFecha(estado.inicio, zona);
  const manda = caja.compatibilidad.tipo === "manda";
  const r = resumenAsistente(receta, inicio, manda, ahora_s, zona, perfiles, estado.fase === "" ? null : Number(estado.fase));
  const fecha = formatoFecha("diaSemana", zona);
  const dia = (t: number) => fecha.format(new Date(t * 1000));
  const peso = leerGramos(estado.sustrato_g);
  const gastos = gastosEscritos(estado);
  const voc = vocabulario(estado.tipo);
  const origen =
    estado.origen.tipo === "cultivo"
      ? `${voc.relaciones[estado.origen.relacion]} «${origenes.find((x) => x.id === estado.origen.cultivo)?.nombre ?? "?"}»`
      : estado.origen.tipo === "lote"
        ? `${estado.tipo === "seta" ? "Lote" : `${voc.relacionesCortas[estado.origen.relacion]}, lote`} ${[estado.origen.proveedor, estado.origen.referencia].filter(Boolean).join(", ")}${estado.origen.fecha ? ` (${estado.origen.fecha})` : ""}`
        : "sin indicar";
  return (
    <div className="resumen-asistente" data-resumen-asistente>
      <h2>Lo que se va a crear</h2>
      <ListaDatos className="datos-resumen">
        <Dato termino="Cultivo" data-resumen="nombre">
          «{estado.nombre}»{estado.especie ? ` · ${estado.especie}` : ""}
        </Dato>
        {estado.tipo !== TIPO_POR_DEFECTO || seEnsenaElTipo() ? (
          <Dato termino="Tipo" data-resumen="tipo">{NOMBRES_TIPO[estado.tipo].nombre}</Dato>
        ) : null}
        {estado.guardar_especie && estado.especie.trim() && !buscarEspecie(estado.especie, especies) ? (
          <Dato termino="Especie nueva" data-resumen="especie-nueva">
            «{estado.especie.trim()}» se guarda en tus especies
          </Dato>
        ) : null}
        <Dato termino="Inicio">{dia(inicio)}</Dato>
        <Dato termino="Receta" data-resumen="receta">{receta ? `«${receta.nombre}»` : "sin receta"}</Dato>
        <Dato termino="Caja" data-resumen="caja">
          {caja.nombre}, plaza {caja.ocupadas + 1} de {caja.plazas}
        </Dato>
        <Dato termino={mayuscula(voc.sustrato.singular)}>
          {estado.sustrato || "sin indicar"}
          {peso !== null && !Number.isNaN(peso) ? ` (${gramos(peso)})` : ""}
        </Dato>
        {voc.ejemplar && estado.ejemplares ? (
          <Dato termino={mayuscula(voc.ejemplar.plural)} data-resumen="ejemplares">{estado.ejemplares}</Dato>
        ) : null}
        {estado.semilla_g ? <Dato termino="Semilla por bandeja" data-resumen="semilla">{estado.semilla_g} g</Dato> : null}
        <Dato termino={voc.origen.titulo} data-resumen="origen">{origen}</Dato>
      </ListaDatos>
      {estado.notas ? <p className="notas-cultivo">{estado.notas}</p> : null}

      <h3>Cambios de fase</h3>
      {r.arranque ? (
        <form method="get" action={conRutaBase("/cultivos/nuevo")} className="fila" data-fase-inicial={r.arranque.fases[r.arranque.primera]}>
          {camposAsistente(estado, "resumen").map(([c, v], n) => (
            <input key={`${c}-${n}`} type="hidden" name={c} value={v} />
          ))}
          <input type="hidden" name="paso" value="resumen" />
          <label htmlFor="fase-inicial">
            Esta receta sigue el año. Por la fecha de inicio le toca «{r.arranque.fases[r.arranque.propuesta]}». Empieza en
          </label>
          <select id="fase-inicial" name="fase" defaultValue={String(r.arranque.primera)}>
            {r.arranque.fases.map((nombre, n) => (
              <option key={n} value={n}>
                {n + 1}. {nombre}
                {n === r.arranque!.propuesta ? " (la que toca por la fecha)" : ""}
              </option>
            ))}
          </select>
          <Boton type="submit" variante="secundario" tamano="pequeno">
            Cambiar
          </Boton>
        </form>
      ) : null}
      {r.fases.length === 0 ? (
        <p className="meta" data-resumen="sin-fases">
          Ninguno: sin receta, las fases se anotan a mano en el diario.
        </p>
      ) : (
        <>
          <ol className="fases-resumen" data-resumen="fases">
            {r.fases.map((f, n) => (
              <li key={n} data-saltada={n < r.saltadas || undefined}>
                <strong>{f.nombre}</strong>: {f.estimada ? "hacia el " : ""}
                {dia(f.empieza)}
                {f.dias !== null ? `, ${f.dias === 1 ? "1 día" : `${f.dias} días`}` : ""} ·{" "}
                {f.fuera ? (
                  <span data-fuera-de-la-caja>fuera de la caja: no se aplica ningún perfil</span>
                ) : (
                  `perfil «${f.perfil}»${extrasDePerfil(f) ? ` · ${extrasDePerfil(f)}` : ""}`
                )}
                {f.espera ? <span className="meta"> · sale {f.espera}</span> : null}
                {n < r.saltadas ? <span className="meta"> · ya habría terminado: no se programa</span> : null}
              </li>
            ))}
          </ol>
          {r.cortada ? <p className="meta">… y sigue dando vueltas: el bucle de la receta no tiene límite.</p> : null}
        </>
      )}

      <h3>Tareas</h3>
      {r.tareas.length === 0 ? (
        <p className="meta" data-resumen="sin-tareas">
          {receta ? "La fase con la que empieza no tiene tareas." : "Ninguna."}
          {receta ? " Las de las fases siguientes se crean al entrar en cada una." : ""}
        </p>
      ) : (
        <>
          <ul data-resumen="tareas">
            {r.tareas.map((t, n) => (
              <li key={n}>
                «{t.titulo}», el {dia(t.vence)}
                {t.repetir_dias ? `, y cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`} mientras dure la fase` : ""}
              </li>
            ))}
          </ul>
          <p className="meta">Las de las fases siguientes se crean al entrar en cada una.</p>
        </>
      )}

      <h3>Consignas de la caja</h3>
      {encaje ? <TextoEncaje e={encaje} /> : null}
      <FaltasCaja faltas={caja.faltas} />
      <FaltaAgua especie={sinAgua} />
      {juntos ? <Convivencia c={juntos} propuesta={propuesta} /> : null}
      {!receta ? (
        <p data-resumen="consignas">No cambian: sin receta, las consignas de «{caja.nombre}» se quedan como están.</p>
      ) : !manda ? (
        <p data-resumen="consignas">
          No cambian. <TextoCompatibilidad c={caja.compatibilidad} />
        </p>
      ) : (
        <ul data-resumen="consignas">
          {r.consignas.map((c, n) => (
            <li key={n}>
              Perfil «{c.perfil}»{c.luz ? `, con ${textoHorarioLuz(c.luz)} si la caja tiene luz,` : ""}{c.riego_umbral_pct !== null ? `${c.luz ? " y" : ","} con ${textoUmbralRiego(c.riego_umbral_pct)} si la caja tiene riego,` : ""} {c.ahora ? "al empezar, en menos de un minuto" : `el ${dia(c.cuando)} a las 09:00`}
            </li>
          ))}
        </ul>
      )}

      {gastos.length > 0 ? (
        <>
          <h3>Insumos que gasta</h3>
          <ul data-resumen="insumos">
            {gastos.map((g) => {
              const insumo = insumos.find((x) => x.id === g.insumo_id);
              return <li key={g.insumo_id}>{insumo ? `${textoCantidad(g.cantidad, insumo.unidad)} de ${insumo.nombre}` : "un insumo que ya no está"}</li>;
            })}
          </ul>
          {estado.forzar_gasto ? <p className="meta">Se descuentan aunque alguno quede en negativo.</p> : null}
        </>
      ) : null}
      {children}
    </div>
  );
}
