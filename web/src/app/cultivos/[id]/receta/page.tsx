import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos, buscarCultivo } from "@/lib/cultivos";
import { duracion } from "@/lib/duracion";
import {
  claveEleccion,
  diferenciasConOrigen,
  leerElecciones,
  parametrosDeElecciones,
  planDeReceta,
  propuestaDeCultivo,
  rutaRecetaDeCultivo,
  type FasePropuesta,
  type VariableDeFase,
  type VariableReceta,
} from "@/lib/receta-de-cultivo";
import { DIAS_FASE, LONGITUD_MAXIMA_RECETA, anclaReceta } from "@/lib/recetas";
import { rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { cargarVista } from "@/lib/vista-activa";
import { Aviso } from "../../../componentes/aviso";
import { Boton, BotonEnlace } from "../../../componentes/boton";
import { Campo, GrupoOpciones, Opcion } from "../../../componentes/campo";
import { numero, SIN_DATO } from "../../../componentes/clima-cultivo";
import { Ayuda, Seccion } from "../../../componentes/compartidos";
import { Tarjeta } from "../../../componentes/tarjeta";
import { guardar } from "./acciones";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function cultivoPedido(id: string) {
  return /^\d+$/.test(id) ? buscarCultivo(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const cultivo = cultivoPedido((await params).id);
  return { title: cultivo ? `Crear receta · ${cultivo.nombre} · Cultivos` : "Cultivo no encontrado" };
}

const VARIABLE: Record<VariableReceta, { nombre: string; unidad: string; decimales: number }> = {
  humedad: { nombre: "Humedad", unidad: "%", decimales: 1 },
  temperatura: { nombre: "Temperatura", unidad: "°C", decimales: 1 },
  co2: { nombre: "CO₂", unidad: "ppm", decimales: 0 },
};

const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

/** «92 ± 5 %» o «máx. 800 ppm». */
function textoConsigna(v: VariableDeFase): string {
  const { unidad, decimales } = VARIABLE[v.variable];
  if (v.variable === "co2") return `máx. ${numero(v.consigna, 0)} ${unidad}`;
  return `${numero(v.consigna, decimales)} ± ${numero(v.banda, decimales)} ${unidad}`;
}

/** Lo que se guardaría al elegir lo medido: «15,0 °C» o «máx. 1.150 ppm». */
function textoValorMedido(v: VariableDeFase): string {
  const { unidad, decimales } = VARIABLE[v.variable];
  return `${v.variable === "co2" ? "máx. " : ""}${numero(v.valorMedido, decimales)} ${unidad}`;
}

function FaseDeLaPropuesta({ fase, diasElegidos, elegido }: { fase: FasePropuesta; diasElegidos: string; elegido: (v: VariableReceta) => boolean }) {
  const i = fase.indice;
  const apartadas = fase.variables.filter((v) => v.seAparta && v.valorMedido !== null);
  return (
    <Tarjeta como="section" nivel={2} titulo={`${i + 1}. ${fase.nombre}`} data-fase-propuesta={fase.nombre}>
      {fase.visitas === 0 ? (
        <p className="meta" data-sin-llegar>
          El cultivo no ha llegado a esta fase: se copia de la receta de origen, con su perfil
          {fase.perfilBase ? ` («${fase.perfilBase.nombre}»)` : ""} tal cual.
        </p>
      ) : (
        <p className="meta" data-duracion-real>
          {fase.dias_reales !== null ? (
            <>
              Duró <strong>{dias(fase.dias_reales)}</strong>
              {fase.visitas > 1 ? ` de media en ${fase.visitas} veces que pasó por ella (${duracion(fase.segundos)} en total)` : ` (${duracion(fase.segundos)})`}
              {fase.dias_recortados ? `: más de lo que admite una fase de receta, que son ${DIAS_FASE.max} días` : ""}.
            </>
          ) : (
            <>Sigue en ella ({duracion(fase.segundos)} hasta ahora): aún no tiene duración real y se propone la de la receta de origen, si la hay.</>
          )}
          {fase.enCurso && fase.dias_reales !== null ? " Sigue en ella: la vuelta en curso no cuenta para la media." : ""}{" "}
          {fase.perfilBase ? `Perfil de partida: «${fase.perfilBase.nombre}».` : "No se sabe qué perfil tenía: lo que no guardan las lecturas (renovación, luz) va con los valores de fábrica."}
        </p>
      )}
      <Campo
        etiqueta="Días de la fase en la receta"
        unidad="días"
        ayuda={`De ${DIAS_FASE.min} a ${DIAS_FASE.max}. En blanco, sin duración: hasta que se pase a mano o se cierre el cultivo.`}
      >
        <input type="number" name={`dias_${i}`} min={DIAS_FASE.min} max={DIAS_FASE.max} step={1} inputMode="numeric" defaultValue={diasElegidos} />
      </Campo>
      {fase.pocosDatos ? (
        <Aviso tono="aviso" como="p" data-pocos-datos>
          {fase.pocosDatos}
        </Aviso>
      ) : null}
      {fase.variables.length > 0 ? (
        <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Consignas y clima medido de «${fase.nombre}»`}>
          <table>
            <caption>
              Consignas en vigor más tiempo y clima medido en «{fase.nombre}»{fase.soloDia ? ", en las horas de día" : ""}.
            </caption>
            <thead>
              <tr>
                <th scope="col">Variable</th>
                <th scope="col">Consigna</th>
                <th scope="col">Tiempo con ella</th>
                <th scope="col">Medido (media)</th>
                <th scope="col">Se guarda</th>
              </tr>
            </thead>
            <tbody>
              {fase.variables.map((v) => (
                <tr key={v.variable} data-variable={v.variable} data-se-aparta={v.seAparta || undefined}>
                  <th scope="row">{VARIABLE[v.variable].nombre}</th>
                  <td>
                    {textoConsigna(v)}
                    {v.regula ? null : <span className="meta"> (sin regular)</span>}
                  </td>
                  <td>{v.vigente_pct === null ? <span className="meta">la del perfil</span> : `${numero(v.vigente_pct, 0)} %`}</td>
                  <td>{v.medido === null ? SIN_DATO : `${numero(v.medido, VARIABLE[v.variable].decimales)} ${VARIABLE[v.variable].unidad}`}</td>
                  <td>{v.seAparta && v.valorMedido !== null ? <strong>eliges tú, abajo</strong> : "la consigna"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {fase.soloDia ? (
        <p className="meta" data-solo-dia>
          Su perfil tiene variante de noche: lo de arriba es lo de las horas de día, y la noche se copia tal cual.
        </p>
      ) : null}
      {apartadas.map((v) => (
        <GrupoOpciones
          key={v.variable}
          radios
          leyenda={`${VARIABLE[v.variable].nombre}: lo medido se apartó de la consigna. ¿Qué guardas?`}
          ayuda={
            v.variable === "co2"
              ? "El CO₂ medio estuvo por encima de su máximo. Con lo medido, el máximo sube al múltiplo de 50 ppm por encima de esa media."
              : "La media quedó fuera de la banda. Con lo medido, el objetivo pasa a ser esa media y la banda se queda como estaba."
          }
        >
          <Opcion etiqueta={`La consigna: ${textoConsigna(v)}`}>
            <input type="radio" name={`v_${i}_${v.variable}`} value="consigna" defaultChecked={!elegido(v.variable)} />
          </Opcion>
          <Opcion etiqueta={`Lo medido: ${textoValorMedido(v)}`}>
            <input type="radio" name={`v_${i}_${v.variable}`} value="medido" defaultChecked={elegido(v.variable)} />
          </Opcion>
        </GrupoOpciones>
      ))}
    </Tarjeta>
  );
}

/**
 * «Crear receta de este cultivo» (src/lib/receta-de-cultivo.ts), en dos pasos y sin JavaScript:
 * primero lo que se propone por fase, con lo que hay que elegir (un formulario GET); después
 * (`?paso=diferencias`), qué cambia respecto a la receta de origen y el botón que la guarda.
 */
export default async function RecetaDeCultivo({ params, searchParams }: Parametros) {
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  // La vista de este navegador (src/lib/vista-activa.ts), que leen sus secciones.
  await cargarVista();
  const parametros = await searchParams;
  const uno = (k: string) => (typeof parametros[k] === "string" ? (parametros[k] as string) : null);
  const ruta = rutaRecetaDeCultivo(cultivo.id);
  const propuesta = propuestaDeCultivo(cultivo, ahoraSegundos());
  const elecciones = leerElecciones(uno);
  const plan = planDeReceta(propuesta, elecciones);
  const enDiferencias = uno("paso") === "diferencias" && propuesta.impedimento === null;
  const volver = rutaPaginaCultivo(cultivo.id, "rendimiento");

  return (
    <>
      <Seccion
        clave={false}
        nivel={1}
        titulo={`Crear receta de «${cultivo.nombre}»`}
        data-receta-de-cultivo={cultivo.id}
        ayuda={
          <Ayuda>
            Una receta propia con lo que de verdad tuvo este cultivo: lo que duró cada fase y las consignas que más
            tiempo estuvieron puestas, con el clima medido al lado. Se guarda como una receta y unos perfiles nuevos:{" "}
            {propuesta.origen ? <>la receta «{propuesta.origen.nombre}» y sus perfiles no cambian</> : <>no se cambia ninguna receta ni perfil que ya tengas</>}.
            Lo que las lecturas no guardan (renovación, luz, riego y la noche) se copia del perfil que tenía cada fase.
          </Ayuda>
        }
      >
        <p className="meta">
          <Link href={volver}>Volver al cultivo</Link>
          {cultivo.fin === null ? " · Sigue en curso: lo propuesto llega hasta ahora." : ""}
        </p>
      </Seccion>

      {propuesta.impedimento ? (
        <Aviso tono="aviso" como="p" data-impedimento>
          {propuesta.impedimento}
        </Aviso>
      ) : enDiferencias ? (
        <Seccion clave={false} titulo={`Qué cambia respecto a ${propuesta.origen ? `«${propuesta.origen.nombre}»` : "la receta de origen"}`} data-paso="diferencias">
          {propuesta.origen ? (
            <p className="meta">
              {propuesta.conservaForma
                ? "La receta nueva conserva las fases, las ramas y las tareas de la de origen; cambia lo de abajo."
                : "El cultivo tuvo fases que no son de su receta: la nueva es una lista con las fases que tuvo, casadas con las de origen por su nombre."}{" "}
              <Link href={`/recetas#${anclaReceta(propuesta.origen.id)}`}>Ver la receta de origen</Link>.
            </p>
          ) : (
            <Aviso tono="info" como="p" data-sin-origen>
              {cultivo.receta
                ? `La receta «${cultivo.receta}» con la que empezó ya no existe: no hay con qué comparar. Esto es lo que se guardará.`
                : "Este cultivo no siguió ninguna receta: no hay con qué comparar. Esto es lo que se guardará."}
            </Aviso>
          )}
          {plan.errores.length > 0 ? (
            <Aviso tono="peligro" titulo="Así no se puede guardar" data-errores-receta>
              <ul>
                {plan.errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Aviso>
          ) : null}
          <ol className="fases-receta" data-diferencias>
            {diferenciasConOrigen(propuesta, plan).map((d, k) => {
              const planeada = plan.fases.find((f) => f.fase.nombre === d.nombre);
              return (
                <li key={k} data-diferencia-fase={d.nombre} data-situacion={d.situacion}>
                  <strong>{d.nombre}</strong>
                  {d.situacion === "quitada" ? (
                    <span className="meta"> · estaba en la receta de origen y en la nueva no está.</span>
                  ) : d.situacion === "nueva" ? (
                    <span className="meta">
                      {" "}
                      · {propuesta.origen ? "fase nueva, que no estaba en la de origen" : "fase nueva"}:{" "}
                      {planeada?.dias != null ? dias(planeada.dias) : "sin duración"}
                      {planeada?.perfil ? `, con el perfil propio nuevo «${planeada.perfil.nombre}»` : ""}.
                    </span>
                  ) : d.cambios.length === 0 ? (
                    <span className="meta"> · igual que en la receta de origen.</span>
                  ) : (
                    <ul>
                      {d.cambios.map((c) => (
                        <li key={c.que} data-cambio={c.que}>
                          {c.que}: {c.antes} → <strong>{c.despues}</strong>
                          {c.cuanto ? <span className="meta"> ({c.cuanto})</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
          <form action={guardar} data-guardar-receta>
            <input type="hidden" name="cultivo" value={cultivo.id} />
            {Object.entries(parametrosDeElecciones({ ...elecciones, nombre: plan.nombre })).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            {/* El nombre, fuera del botón: uno largo no cabe en el ancho de un móvil. */}
            <p className="meta" data-nombre-receta>
              Se guardará como «{plan.nombre}», con {plan.fases.filter((f) => f.perfil).length === 1 ? "un perfil propio nuevo" : `${plan.fases.filter((f) => f.perfil).length} perfiles propios nuevos`}.
            </p>
            <p className="fila">
              <Boton type="submit" disabled={plan.errores.length > 0}>
                Guardar como receta propia
              </Boton>
              <BotonEnlace href={`${ruta}?${new URLSearchParams(parametrosDeElecciones(elecciones))}`} variante="secundario">
                Volver a elegir
              </BotonEnlace>
            </p>
          </form>
        </Seccion>
      ) : (
        <form action={ruta} method="get" className="formulario-cultivo receta-de-cultivo" data-paso="propuesta">
          <input type="hidden" name="paso" value="diferencias" />
          <Campo etiqueta="Nombre de la receta" obligatorio ayuda="Tiene que ser nuevo: no se escribe encima de ninguna receta.">
            <input type="text" name="nombre" maxLength={LONGITUD_MAXIMA_RECETA.nombre} defaultValue={plan.nombre} />
          </Campo>
          {propuesta.fases.map((fase) => {
            const pedidos = elecciones.dias && Object.hasOwn(elecciones.dias, fase.indice) ? elecciones.dias[fase.indice] : fase.dias;
            return (
              <FaseDeLaPropuesta
                key={fase.indice}
                fase={fase}
                diasElegidos={pedidos === null || Number.isNaN(pedidos) ? "" : String(pedidos)}
                elegido={(v) => elecciones.variables?.[claveEleccion(fase.indice, v)] === "medido"}
              />
            );
          })}
          <p className="fila">
            <Boton type="submit">Ver qué cambia antes de guardar</Boton>
          </p>
        </form>
      )}
    </>
  );
}
