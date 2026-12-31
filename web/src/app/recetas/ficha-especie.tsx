// La ficha de una especie, de serie (src/lib/especies.ts) o propia, en «Especies y recetas»: su
// aviso de valores de partida, los días y rangos de cada fase, sus perfiles y las notas
// de cultivo (el dibujo va en su tarjeta, page.tsx), y, si los tiene, su rango ideal y sus límites
// críticos por fase (src/lib/limites-especie.ts), con el aviso de un perfil que se sale de ellos, y si
// tus cajas pueden con ella (src/lib/encaje.ts). Sus recetas van debajo, en la misma sección (page.tsx). Antes era la página
// /especies, que ahora lleva aquí.

import type { ComponentProps, ReactNode } from "react";
import { TEMPERATURA_HABITACION_FRESCA_C, fasesFrescas, textoRango, type Especie, type Rango } from "@/lib/especies";
import { avisosDePerfil, filasDeLimites, pideAgua } from "@/lib/limites-especie";
import { extrasDePerfil } from "@/lib/umbral-riego";
import type { Perfil } from "@/lib/perfiles";
import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { EnTusCajas } from "@/app/componentes/encaje-caja";
import { Plegable } from "@/app/componentes/plegable";
import Link from "@/app/componentes/enlace";
import { numero } from "@/app/componentes/clima-cultivo";
import { textoTotales } from "@/lib/cosecha";
import { motivoCorto } from "@/lib/cierre-cultivo";
import { rutaRecetaDeCultivo } from "@/lib/receta-de-cultivo";
import { CRITERIO_ORDEN, avisoEstadistico, type ResultadoCultivo, type ResultadosEspecie } from "@/lib/resultados-especie";
import { rutaInformeCultivo } from "@/lib/secciones-cultivo";
import { seCosecha } from "@/lib/tipo-cultivo";

const celda = (r: Rango | null) => (r ? textoRango(r) : "—");
/** «incubación», «primordios y fructificación», «a, b y c». */
function listaDeFases(fases: { nombre: string }[]): string {
  const nombres = fases.map((f) => f.nombre.toLowerCase());
  return nombres.length <= 1 ? nombres.join("") : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}

/** «Incubación 14 d · 23,1 °C · 88 %». */
function textoFase(f: ResultadoCultivo["fases"][number]): string {
  const d = Math.max(1, Math.round(f.segundos / 86_400));
  return [
    `${f.nombre} ${d} d`,
    f.temperatura_c === null ? null : `${numero(f.temperatura_c, 1)} °C`,
    f.humedad_pct === null ? null : `${numero(f.humedad_pct, 0)} % HR`,
    f.co2_ppm === null ? null : `${numero(f.co2_ppm, 0)} ppm`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Lo cosechado y, si se midió la planta o el bloque, lo que creció. */
function CosechaOCrecimiento({ r }: { r: ResultadoCultivo }) {
  const c = r.cultivo;
  const cosecha =
    c.cosechas > 0
      ? `${textoTotales(c.cosechado_g, c.cosechado_por_unidad)} en ${c.cosechas} ${c.cosechas === 1 ? "cosecha" : "cosechas"}${
          c.eficiencia_pct === null ? "" : ` · eficiencia ${numero(c.eficiencia_pct, 0)} %`
        }`
      : null;
  if (!cosecha && r.crecimiento.length === 0) return <span className="meta">{seCosecha(c.tipo) ? "sin cosechas ni medidas" : "sin medidas"}</span>;
  return (
    <>
      {cosecha}
      {r.crecimiento.map((m) => (
        <span key={m} className="meta">
          {cosecha || m !== r.crecimiento[0] ? <br /> : null}
          {m}
        </span>
      ))}
    </>
  );
}

/**
 * «Tus resultados»: los cultivos cerrados de la especie, el mejor primero (src/lib/resultados-especie.ts).
 * Enseña los datos y dice con qué orden; no saca conclusiones de ellos.
 */
export function ResultadosDeEspecie({ especie, resultados }: { especie: Especie; resultados: ResultadosEspecie }) {
  const { total, mostrados } = resultados;
  return (
    <Plegable
      forma="titulo"
      className="resultados-especie"
      resumen={`Tus resultados: ${total === 1 ? "un cultivo cerrado" : `${total} cultivos cerrados`}`}
      data-resultados-especie={especie.clave}
    >
      <div className="tabla-resultados" tabIndex={0} role="region" aria-label={`Tus resultados con ${especie.nombre}`}>
        <table>
          <caption>
            Tus cultivos cerrados de {especie.nombre}, el mejor primero{total > mostrados.length ? ` (los ${mostrados.length} primeros de ${total})` : ""}.
          </caption>
          <thead>
            <tr>
              <th scope="col">Cultivo</th>
              <th scope="col">Duración</th>
              <th scope="col">Clima medio por fase</th>
              <th scope="col">{seCosecha(especie.tipo) ? "Cosecha o crecimiento" : "Crecimiento"}</th>
              <th scope="col">Valoración</th>
              <th scope="col">Repetirlo</th>
            </tr>
          </thead>
          <tbody>
            {mostrados.map((r) => (
              <tr key={r.cultivo.id} data-resultado={r.cultivo.id} data-estropeado={r.estropeado || undefined}>
                <th scope="row">
                  <Link href={rutaInformeCultivo(r.cultivo.id)}>{r.cultivo.nombre}</Link>
                </th>
                <td>{`${r.duracion_dias} ${r.duracion_dias === 1 ? "día" : "días"}`}</td>
                <td>
                  {r.fases.length === 0
                    ? "—"
                    : r.fases.map((f, i) => (
                        <span key={i}>
                          {i > 0 ? <br /> : null}
                          {textoFase(f)}
                        </span>
                      ))}
                </td>
                <td>
                  <CosechaOCrecimiento r={r} />
                </td>
                <td>
                  {r.cultivo.cierre_motivo ? motivoCorto(r.cultivo.cierre_motivo, r.cultivo.tipo) : <span className="meta">sin motivo</span>}
                  {r.cultivo.cierre_valoracion ? (
                    <>
                      <br />
                      <span className="meta">{r.cultivo.cierre_valoracion}</span>
                    </>
                  ) : null}
                </td>
                <td>
                  <Link href={rutaRecetaDeCultivo(r.cultivo.id)} data-crear-receta={r.cultivo.id}>
                    Crear receta
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta" data-orden-resultados>
        {CRITERIO_ORDEN}
      </p>
      <p className="meta" data-aviso-estadistico>
        {avisoEstadistico(total)}
      </p>
    </Plegable>
  );
}

export function FichaEspecie({
  especie,
  perfiles,
  resultados,
  cajas = [],
  children,
}: {
  especie: Especie;
  perfiles: Perfil[];
  /** Sus cultivos cerrados (src/lib/resultados-especie.ts); sin ninguno, no sale el bloque. */
  resultados?: ResultadosEspecie;
  /** Si cada caja puede con ella, la que mejor encaja primero (src/lib/encaje-cajas.ts). */
  cajas?: ComponentProps<typeof EnTusCajas>["cajas"];
  children?: ReactNode;
}) {
  const { notas } = especie;
  const frias = fasesFrescas(especie);
  const conHumedad = especie.fases.some((f) => f.humedad !== null);
  const conPerfil = especie.fases.filter((f) => f.perfil !== null);
  const conLimites = especie.fases.map((f) => ({ fase: f, filas: filasDeLimites(f) })).filter((x) => x.filas.length > 0);
  return (
    <Tarjeta className="ficha-de-especie" data-ficha-especie={especie.clave}>
      <p className="meta">
        {especie.cientifico ? <i>{especie.cientifico}</i> : especie.propia ? "Sin nombre científico" : "Varias especies"}
        {notas.dificultad ? <> · dificultad {notas.dificultad}</> : null}
      </p>
      <Aviso tono="info" como="p" className="aviso-valores">
        Valores de partida a ajustar: revísalos con tu {especie.tipo === "seta" ? "cepa" : "variedad"} y tu caja.
      </Aviso>
      {frias.length > 0 ? (
        <Aviso tono="aviso" como="p" className="aviso-valores">
          <strong>Solo en una habitación fresca o con un aparato de frío.</strong> Pide menos de {TEMPERATURA_HABITACION_FRESCA_C} °C en{" "}
          {listaDeFases(frias)}, y la caja, por sí sola, calienta pero no enfría.
        </Aviso>
      ) : null}
      {especie.fases.length > 0 ? (
        <table className="tabla-especie">
          <caption>{conHumedad ? "Días, temperaturas y humedad orientativos" : "Días y temperaturas orientativos"}</caption>
          <thead>
            <tr>
              <th scope="col">Fase</th>
              <th scope="col">Días</th>
              <th scope="col">°C</th>
              {conHumedad ? <th scope="col">% HR</th> : null}
            </tr>
          </thead>
          <tbody>
            {especie.fases.map((f, i) => (
              <tr key={i}>
                <th scope="row">{f.nombre}</th>
                <td>{celda(f.dias)}</td>
                <td>{celda(f.temperatura)}</td>
                {conHumedad ? <td>{celda(f.humedad)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="meta">Todavía no tiene fases: añádelas en «Editar la especie».</p>
      )}
      {conLimites.length > 0 ? (
        <div className="limites-especie" data-limites-especie={especie.clave}>
          <div className="tabla-limites" tabIndex={0} role="region" aria-label={`Rango ideal y límites críticos de ${especie.nombre}`}>
            <table>
              <caption>Lo que prefiere (ideal) y lo que la daña (crítico), por fase</caption>
              <thead>
                <tr>
                  <th scope="col">Fase</th>
                  <th scope="col">Variable</th>
                  <th scope="col">Ideal</th>
                  <th scope="col">La daña</th>
                  <th scope="col">Aguanta</th>
                </tr>
              </thead>
              <tbody>
                {conLimites.flatMap(({ fase, filas }, i) =>
                  filas.map((fila, j) => (
                    <tr key={`${i}-${fila.magnitud}`} data-limite={fila.magnitud}>
                      {j === 0 ? (
                        <th scope="rowgroup" rowSpan={filas.length}>
                          {fase.nombre}
                        </th>
                      ) : null}
                      <th scope="row">{fila.nombre}</th>
                      <td>{fila.ideal || "—"}</td>
                      <td>{fila.critico || "—"}</td>
                      <td>{fila.aguante || (fila.critico ? "no se sabe" : "—")}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <p className="meta">
            «La daña» es el límite crítico de la especie, no la consigna de la caja; «aguanta», el tiempo que tolera fuera de él.
            Lo que no se sabe va con una raya. Si un cultivo en curso en esa fase pasa del crítico ese tiempo, salta una alerta grave.
          </p>
          {conLimites.some(({ fase }) => pideAgua(fase)) ? (
            <p className="meta" data-agua-especie>
              El pH y la conductividad son los del agua con la que se riega o en la que vive. La caja no la corrige, y solo la
              vigila si lleva esa sonda y está calibrada: entonces, pasar del crítico da un aviso, no una alerta grave, porque la
              sonda mide el depósito y no la maceta. Sin sonda, mídela a mano y apúntala en el diario del cultivo como una medida.
            </p>
          ) : null}
          {conLimites.some(({ fase }) => fase.fuente) ? (
            <p className="meta" data-fuente-limites>
              {conLimites.flatMap(({ fase }) => (fase.fuente ? [`Fuente de ${fase.nombre.toLowerCase()}: ${fase.fuente}`] : [])).join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}
      {conPerfil.length > 0 ? (
        <dl className="ficha-especie pila">
          {conPerfil.map((f, i) => {
            const p = perfiles.find((x) => x.id === f.perfil);
            // Solo lo de esta fase: el mismo perfil puede ir en varias.
            const avisos = p ? avisosDePerfil(p, [{ nombre: especie.nombre, fases: [f] }]) : [];
            return (
              <div key={i}>
                <dt>{especie.tipo === "seta" ? `Perfil de ${f.nombre.toLowerCase()}` : `Perfil de «${f.nombre}»`}</dt>
                <dd>
                  {p ? (
                    <>
                      {p.nombre}
                      <br />
                      <span className="meta">
                        {textoConsignas(p.consignas)}
                        {extrasDePerfil(p) ? ` · ${extrasDePerfil(p)}` : ""}
                      </span>
                      {avisos.length > 0 ? (
                        <Aviso tono="aviso" className="aviso-valores" data-aviso-limite-perfil>
                          <strong>Este perfil se sale del límite crítico de la fase.</strong>{" "}
                          {avisos.map((a) => a.texto.slice(a.texto.indexOf(": ") + 2).replace(/^./, (c) => c.toUpperCase())).join(" ")}
                        </Aviso>
                      ) : null}
                    </>
                  ) : (
                    <span className="error">perfil que no existe</span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : null}
      {notas.aguaPocasSales ? (
        <p data-pide-agua-pocas-sales={especie.clave}>
          Pide <strong>agua de pocas sales</strong> (destilada, de ósmosis o de lluvia): la niebla deja en las hojas las sales del
          agua. Se declara en «Mantenimiento» de cada caja.
        </p>
      ) : null}
      {notas.co2Alto || notas.luz || notas.otras ? (
        <Plegable forma="titulo" resumen={notas.co2Alto ? "Notas de cultivo: CO₂ alto, luz y más" : "Notas de cultivo: luz y más"} data-notas-especie={especie.clave}>
          <dl className="ficha-especie pila">
            {notas.co2Alto ? (
              <div>
                <dt>Con CO₂ alto</dt>
                <dd>{notas.co2Alto}</dd>
              </div>
            ) : null}
            {notas.luz ? (
              <div>
                <dt>Luz</dt>
                <dd>{notas.luz}</dd>
              </div>
            ) : null}
            {notas.otras ? (
              <div>
                <dt>Además</dt>
                <dd>{notas.otras}</dd>
              </div>
            ) : null}
          </dl>
        </Plegable>
      ) : null}
      <EnTusCajas especie={especie.clave} cajas={cajas} />
      {resultados && resultados.total > 0 ? <ResultadosDeEspecie especie={especie} resultados={resultados} /> : null}
      {children}
    </Tarjeta>
  );
}
