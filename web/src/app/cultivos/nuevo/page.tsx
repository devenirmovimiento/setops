import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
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
  recetaPropuesta,
  resolverPaso,
  resumenAsistente,
  rutaAsistente,
  type CajaAsistente,
  type Compatibilidad,
  type EstadoAsistente,
  type PasoAsistente,
} from "@/lib/asistente-cultivo";
import { RELACIONES_ORIGEN, ahoraSegundos, fechaFormulario, gramos, leerFecha, leerGramos, listarCultivos } from "@/lib/cultivos";
import { ESPECIES, buscarEspecie } from "@/lib/especies";
import { opcionesOrigen } from "@/lib/genealogia";
import { previsualizar } from "@/lib/grafo-receta";
import { CATEGORIAS_DEL_CULTIVO, consumosDeRecetas, listarInsumos } from "@/lib/inventario";
import { textoCantidad } from "@/lib/inventario-formato";
import { listarPerfiles } from "@/lib/perfiles";
import { buscarReceta, listarRecetas, resumenReceta } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { crearConAsistente } from "../acciones";
import { Insignia, NoDisponible, Vacio } from "../../componentes/compartidos";
import { CamposSustratoYGasto } from "../../componentes/campos-con-que";
import { Migas } from "../../componentes/migas";
import { BotonesPaso, PasosAsistente } from "../../componentes/pasos-asistente";
import { SubnavegacionCultivos } from "../../componentes/subnavegacion-cultivos";
import { VistaPreviaReceta } from "../../componentes/vista-previa-receta";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Empezar un cultivo · Cultivos" };

type Busqueda = Record<string, string | string[] | undefined>;

/**
 * Asistente para empezar un cultivo (src/lib/asistente-cultivo.ts): qué, cómo, dónde, con qué
 * y resumen. Cada paso es un formulario GET a esta misma página con lo de los demás pasos en
 * campos ocultos: «Siguiente» valida el paso y «Atrás» vuelve sin perder nada. El resumen
 * manda todo a la acción de alta. `?estacion=<id>` deja la caja elegida y `?origen=<id>`, el
 * cultivo de origen. El formulario único de siempre sigue en /cultivos («alta rápida»).
 */
export default async function NuevoCultivo({ searchParams }: { searchParams: Promise<Busqueda> }) {
  const p = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const recetas = listarRecetas();
  const perfiles = listarPerfiles();
  const origenes = opcionesOrigen();
  const insumos = listarInsumos()
    .filter((i) => CATEGORIAS_DEL_CULTIVO.includes(i.categoria))
    .map((i) => ({ id: i.id, nombre: i.nombre, categoria: i.categoria, unidad: i.unidad, existencias: i.existencias }));

  let leido = leerAsistente(p, fechaFormulario(ahora_s, zona));
  // «Empezar uno que salga de este» (página de un cultivo): el origen ya elegido.
  const origenPedido = typeof p.origen === "string" && /^\d+$/.test(p.origen) ? Number(p.origen) : null;
  if (p.origen_tipo === undefined && origenPedido !== null && origenes.some((o) => o.id === origenPedido)) {
    leido = { ...leido, origen: { ...leido.origen, tipo: "cultivo", cultivo: origenPedido } };
  }
  const pedido: PasoAsistente = esPasoAsistente(p.paso) ? p.paso : "que";
  // La receta con la que se miran las cajas: la elegida o, si aún no, la propuesta.
  const idReceta = leido.receta ?? recetaPropuesta(leido.especie, recetas);
  const receta = idReceta ? buscarReceta(idReceta) : null;
  const cajas = cajasAsistente(receta, ahora_s, zona, (id) => recolector().vivo(id)?.consignas ?? null);
  const libres = cajas.filter((c) => c.libre);
  const estado = completarAsistente(leido, pedido, {
    nombre: nombrePropuesto(leido.especie, listarCultivos().map((c) => c.nombre)),
    receta: recetaPropuesta(leido.especie, recetas),
    cajaUnica: libres.length === 1 ? libres[0].id : null,
  });
  const ctx = { zona, recetas, cajas, origenes: origenes.map((o) => o.id), insumos };
  const { paso, errores } = resolverPaso(pedido, estado, ctx);
  const i = indicePaso(paso);
  const anterior = i > 0 ? PASOS_ASISTENTE[i - 1] : null;
  const siguiente = i < PASOS_ASISTENTE.length - 1 ? PASOS_ASISTENTE[i + 1] : null;
  const errorAlta = paso === "resumen" && typeof p.error === "string" ? p.error.slice(0, 500) : null;
  const ocultos = (excepto?: PasoAsistente) =>
    camposAsistente(estado, excepto).map(([c, v], n) => <input key={`${c}-${n}`} type="hidden" name={c} value={v} />);

  return (
    <>
      <SubnavegacionCultivos actual="cultivos" />
      <Migas niveles={[{ texto: "Cultivos", href: "/cultivos" }, { texto: "Empezar un cultivo" }]} />
      <section className="asistente-cultivo" data-asistente={paso}>
        <div className="titulo-seccion">
          <h1>Empezar un cultivo</h1>
          <Link href={enlaceNuevoCultivo(estado.estacion ?? undefined)} className="meta" data-alta-rapida>
            Alta rápida, en un solo formulario
          </Link>
        </div>
        <PasosAsistente pasos={PASOS_ASISTENTE} actual={paso} enlace={(id) => rutaAsistente(estado, id as PasoAsistente)} etiqueta="Pasos para empezar un cultivo" />
        {errores.length > 0 || errorAlta ? (
          <div className="resultado resultado-mal" role="alert" data-errores-paso>
            <p>{errorAlta ?? "Falta algo en este paso:"}</p>
            {errores.length > 0 ? (
              <ul>
                {errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {paso === "resumen" ? (
          <Resumen estado={estado} cajas={cajas} zona={zona} ahora_s={ahora_s} perfiles={perfiles} origenes={origenes} insumos={insumos}>
            <div className="botones-paso">
              <form action={crearConAsistente} data-formulario="asistente-alta">
                {ocultos()}
                <button type="submit">Empezar el cultivo</button>
              </form>
              <form method="get" action="/cultivos/nuevo">
                {ocultos()}
                <button type="submit" name="paso" value="con-que" className="secundario" data-anterior="con-que">
                  Atrás: Con qué
                </button>
              </form>
            </div>
          </Resumen>
        ) : (
          <form method="get" action="/cultivos/nuevo" className="formulario-cultivo" data-formulario={`asistente-${paso}`}>
            {ocultos(paso)}
            {paso === "que" ? <PasoQue estado={estado} /> : null}
            {paso === "como" ? <PasoComo estado={estado} zona={zona} /> : null}
            {paso === "donde" ? <PasoDonde estado={estado} cajas={cajas} /> : null}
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

function PasoQue({ estado }: { estado: EstadoAsistente }) {
  const propuesta = nombrePropuesto(estado.especie, listarCultivos().map((c) => c.nombre));
  return (
    <fieldset className="paso-asistente">
      <legend>Qué vas a cultivar</legend>
      <div className="campos">
        <div className="campo">
          <label htmlFor="especie-asistente">Especie</label>
          <input
            id="especie-asistente"
            name="especie"
            defaultValue={estado.especie}
            maxLength={80}
            list="especies-asistente"
            autoComplete="off"
            placeholder="Pleurotus ostreatus"
            aria-describedby="ayuda-especie-asistente"
          />
          <datalist id="especies-asistente">
            {ESPECIES.map((e) => (
              <option key={e.clave} value={e.cientifico}>
                {e.nombre}
              </option>
            ))}
          </datalist>
          <small className="ayuda" id="ayuda-especie-asistente">
            Una del <Link href="/especies">catálogo</Link> propone su receta en el paso siguiente. Se puede escribir
            cualquier otra.
          </small>
        </div>
        <div className="campo">
          <label htmlFor="nombre-asistente">Nombre</label>
          <input
            id="nombre-asistente"
            name="nombre"
            defaultValue={estado.nombre}
            maxLength={80}
            autoComplete="off"
            placeholder={propuesta}
            aria-describedby="ayuda-nombre-asistente"
          />
          <small className="ayuda" id="ayuda-nombre-asistente">
            Vacío: «{propuesta}» (la especie y su número de lote).
          </small>
        </div>
        <div className="campo">
          <label htmlFor="inicio-asistente">Inicio</label>
          <input id="inicio-asistente" name="inicio" type="date" defaultValue={estado.inicio} required />
        </div>
      </div>
      <p className="meta">Catálogo: {ESPECIES.map((e) => `${e.nombre} (${e.cientifico})`).join(", ")}.</p>
    </fieldset>
  );
}

function PasoComo({ estado, zona }: { estado: EstadoAsistente; zona: string }) {
  const recetas = listarRecetas();
  const especie = buscarEspecie(estado.especie);
  const ordenadas = ordenarRecetas(especie, recetas);
  const elegida = estado.receta ? (recetas.find((r) => r.id === estado.receta) ?? null) : null;
  const inicio = leerFecha(estado.inicio, zona);
  return (
    <fieldset className="paso-asistente">
      <legend>Con qué receta</legend>
      <p className="ayuda-seccion">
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
                  <Insignia tono="bien" data-recomendada>
                    {receta.id === especie?.receta ? "la de esta especie" : "encaja con esta especie"}
                  </Insignia>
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
      {ordenadas.length === 0 ? <Vacio data-sin-recetas>No hay recetas: el cultivo empezará sin receta.</Vacio> : null}
      {elegida && !Number.isNaN(inicio) ? (
        <div className="vista-previa-asistente" data-vista-previa-asistente={elegida.id}>
          <h3>Calendario de «{elegida.nombre}» desde el inicio</h3>
          <VistaPreviaReceta previa={previsualizar(elegida, inicio, zona)} zona={zona} />
        </div>
      ) : null}
      <p>
        <button type="submit" name="paso" value="como" className="secundario pequeno" formNoValidate>
          Ver el calendario de la elegida
        </button>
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

const TONO_COMPATIBILIDAD = { manda: "bien", compatible: "bien", distinta: "aviso", "sin-datos": "neutro" } as const;
const TEXTO_COMPATIBILIDAD = { manda: "manda", compatible: "consignas compatibles", distinta: "consignas distintas", "sin-datos": "sin datos" } as const;

function PasoDonde({ estado, cajas }: { estado: EstadoAsistente; cajas: CajaAsistente[] }) {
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
          panel (Cultivo, en profundidad).
        </NoDisponible>
      ) : null}
      <ul className="opciones-asistente">
        {cajas.map((c) => (
          <li key={c.id}>
            <label className="opcion-asistente opcion-caja" data-caja={c.nombre} data-libre={c.libre}>
              <input type="radio" name="estacion" value={c.id} defaultChecked={estado.estacion === c.id} disabled={!c.libre} />
              <span>
                <strong>{c.nombre}</strong>{" "}
                <span className="meta">
                  {c.ocupadas} de {c.plazas} {c.plazas === 1 ? "plaza ocupada" : "plazas ocupadas"}
                </span>{" "}
                {c.libre ? (
                  <Insignia tono={TONO_COMPATIBILIDAD[c.compatibilidad.tipo]} data-compatibilidad={c.compatibilidad.tipo}>
                    {TEXTO_COMPATIBILIDAD[c.compatibilidad.tipo]}
                  </Insignia>
                ) : (
                  <Insignia tono="grave" data-llena>
                    sin sitio
                  </Insignia>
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
  return (
    <fieldset className="paso-asistente">
      <legend>Con qué</legend>
      <input type="hidden" name="marca_gastos" value="1" />
      <CamposSustratoYGasto
        sustrato={estado.sustrato}
        sustratoG={estado.sustrato_g}
        insumos={insumos}
        consumoReceta={receta ? consumosDeRecetas()[receta.id] : undefined}
        escritos={estado.gastos ? Object.fromEntries(gastosEscritos(estado).map((g) => [g.insumo_id, g.cantidad])) : null}
        receta={receta?.nombre ?? null}
      />
      <fieldset className="campos-origen origen-asistente" data-origen={o.tipo || "sin"}>
        <legend>Origen</legend>
        <div className="tipos-origen">
          {(
            [
              ["", "Sin indicar"],
              ["cultivo", "Otro cultivo"],
              ["lote", "Lote externo"],
            ] as const
          ).map(([valor, texto]) => (
            <label key={valor} className="casilla">
              <input
                type="radio"
                name="origen_tipo"
                value={valor}
                defaultChecked={o.tipo === valor}
                disabled={valor === "cultivo" && origenes.length === 0}
              />
              <span>{texto}</span>
            </label>
          ))}
        </div>
        {/* Sin JavaScript se ven los dos grupos; con :has(), solo el del tipo marcado. */}
        <div className="campos origen-de-cultivo">
          <div className="campo">
            <label htmlFor="origen-relacion-asistente">Cómo</label>
            <select id="origen-relacion-asistente" name="origen_relacion" defaultValue={o.relacion}>
              {Object.entries(RELACIONES_ORIGEN).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="origen-cultivo-asistente">Cultivo</label>
            <select id="origen-cultivo-asistente" name="origen_cultivo" defaultValue={o.cultivo ?? ""}>
              <option value="">Elige uno</option>
              {origenes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nombre} ({x.detalle})
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="campos origen-de-lote">
          <div className="campo">
            <label htmlFor="lote-proveedor-asistente">Proveedor</label>
            <input id="lote-proveedor-asistente" name="lote_proveedor" defaultValue={o.proveedor} maxLength={80} placeholder="Micelios del Norte" autoComplete="off" />
          </div>
          <div className="campo">
            <label htmlFor="lote-referencia-asistente">Referencia</label>
            <input id="lote-referencia-asistente" name="lote_referencia" defaultValue={o.referencia} maxLength={80} placeholder="Grano PO-2211, cepa HK35" autoComplete="off" />
          </div>
          <div className="campo">
            <label htmlFor="lote-fecha-asistente">Fecha del lote</label>
            <input id="lote-fecha-asistente" name="lote_fecha" type="date" defaultValue={o.fecha} />
          </div>
        </div>
        <small className="ayuda">
          Opcional: de qué cultivo o de qué lote comprado viene, para seguir su linaje y, si uno se contamina, avisar de
          los que vienen del mismo.
        </small>
      </fieldset>
      {insumos.length === 0 ? (
        <p className="meta" data-sin-insumos>
          No hay insumos de cultivo en el <Link href="/inventario">inventario</Link>: no se descuenta nada.
        </p>
      ) : null}
      <div className="campo">
        <label htmlFor="notas-asistente">Notas</label>
        <textarea id="notas-asistente" name="notas" defaultValue={estado.notas} maxLength={2000} rows={3} />
      </div>
    </fieldset>
  );
}

function Resumen({
  estado,
  cajas,
  zona,
  ahora_s,
  perfiles,
  origenes,
  insumos,
  children,
}: {
  estado: EstadoAsistente;
  cajas: CajaAsistente[];
  zona: string;
  ahora_s: number;
  perfiles: { id: string; nombre: string }[];
  origenes: { id: number; nombre: string }[];
  insumos: { id: number; nombre: string; unidad: "g" | "kg" | "ml" | "l" | "unidades" }[];
  children: ReactNode;
}) {
  const receta = estado.receta ? buscarReceta(estado.receta) : null;
  const caja = cajas.find((c) => c.id === estado.estacion)!;
  const inicio = leerFecha(estado.inicio, zona);
  const manda = caja.compatibilidad.tipo === "manda";
  const r = resumenAsistente(receta, inicio, manda, ahora_s, zona, perfiles);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const dia = (t: number) => fecha.format(new Date(t * 1000));
  const peso = leerGramos(estado.sustrato_g);
  const gastos = gastosEscritos(estado);
  const origen =
    estado.origen.tipo === "cultivo"
      ? `${RELACIONES_ORIGEN[estado.origen.relacion]} «${origenes.find((x) => x.id === estado.origen.cultivo)?.nombre ?? "?"}»`
      : estado.origen.tipo === "lote"
        ? `Lote ${[estado.origen.proveedor, estado.origen.referencia].filter(Boolean).join(", ")}${estado.origen.fecha ? ` (${estado.origen.fecha})` : ""}`
        : "sin indicar";
  return (
    <div className="resumen-asistente" data-resumen-asistente>
      <h2>Lo que se va a crear</h2>
      <dl className="datos-cultivo datos-resumen">
        <div>
          <dt>Cultivo</dt>
          <dd data-resumen="nombre">
            «{estado.nombre}»{estado.especie ? ` · ${estado.especie}` : ""}
          </dd>
        </div>
        <div>
          <dt>Inicio</dt>
          <dd>{dia(inicio)}</dd>
        </div>
        <div>
          <dt>Receta</dt>
          <dd data-resumen="receta">{receta ? `«${receta.nombre}»` : "sin receta"}</dd>
        </div>
        <div>
          <dt>Caja</dt>
          <dd data-resumen="caja">
            {caja.nombre}, plaza {caja.ocupadas + 1} de {caja.plazas}
          </dd>
        </div>
        <div>
          <dt>Sustrato</dt>
          <dd>
            {estado.sustrato || "sin indicar"}
            {peso !== null && !Number.isNaN(peso) ? ` (${gramos(peso)})` : ""}
          </dd>
        </div>
        <div>
          <dt>Origen</dt>
          <dd>{origen}</dd>
        </div>
      </dl>
      {estado.notas ? <p className="notas-cultivo">{estado.notas}</p> : null}

      <h3>Cambios de fase</h3>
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
                {f.dias !== null ? `, ${f.dias === 1 ? "1 día" : `${f.dias} días`}` : ""} · perfil «{f.perfil}»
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
              Perfil «{c.perfil}» {c.ahora ? "al empezar, en menos de un minuto" : `el ${dia(c.cuando)} a las 09:00`}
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
