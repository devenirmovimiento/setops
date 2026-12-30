// Horas fuera de rango de un cultivo (src/lib/estres-cultivo.ts): cuánto tiempo, y cuánto, se salió
// el clima del ideal y del límite crítico de su especie, y la lista de episodios con lo que pasaba en
// la caja y el enlace a su gráfica. Dos formas: `HorasFueraDeRango`, el bloque entero (el resumen
// del cultivo y su informe), y `TextoFueraDeRango`, una celda de la comparación. Sin JavaScript.

import { duracion } from "@/lib/duracion";
import { NOMBRE_CAUSA, type EpisodioCultivo, type EstresCultivo, type EstresVariable, type NivelLimite } from "@/lib/estres-cultivo";
import { formatearFecha } from "@/lib/fechas";
import type { MagnitudLimite } from "@/lib/limites-especie";
import { REGISTRO_MAGNITUDES, sufijoUnidad } from "@/lib/magnitudes";
import type { FueraDeRango } from "@/lib/tiempo-en-rango";
import { BotonEnlace } from "./boton";
import { SIN_DATO } from "./clima-cultivo";
import { EstadoVacio } from "./compartidos";
import Link from "./enlace";

const NOMBRE_NIVEL: Record<NivelLimite, string> = { critico: "Límite crítico", ideal: "Rango ideal" };
const DEL_NIVEL: Record<NivelLimite, string> = { critico: "del límite crítico", ideal: "del ideal" };

/** Al minuto: con resúmenes por hora salen segundos que no significan nada. */
const tiempo = (s: number) => (s > 0 && s < 60 ? "menos de 1 min" : duracion(Math.round(s / 60) * 60));

function cifra(v: number, m: MagnitudLimite): string {
  const { unidad, decimales } = REGISTRO_MAGNITUDES[m];
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: decimales, useGrouping: false })}${sufijoUnidad(unidad)}`;
}

/** Lo que se alejó por el tiempo que estuvo así: «6 °C·h», «12 puntos·h». */
function acumulado(v: number, m: MagnitudLimite): string {
  const { unidad, decimales } = REGISTRO_MAGNITUDES[m];
  const n = v.toLocaleString("es-ES", { maximumFractionDigits: Math.max(1, decimales), useGrouping: false });
  return `${n} ${unidad === "%" ? "puntos" : unidad}·h`;
}

function Fuera({ f, m }: { f: FueraDeRango; m: MagnitudLimite }) {
  if (f.s <= 0) return <>nada</>;
  return (
    <>
      {tiempo(f.s)} <span className="extremos">({acumulado(f.acumulado, m)})</span>
    </>
  );
}

function Filas({ variables }: { variables: readonly EstresVariable[] }) {
  return variables.flatMap((v) =>
    (["critico", "ideal"] as const).flatMap((nivel) => {
      const t = v[nivel];
      if (!t) return [];
      // Un crítico puede decir solo un lado: del otro no se sabe, que no es lo mismo que «nada».
      const lados = nivel === "critico" ? v.lados_criticos : { debajo: true, encima: true };
      return [
        <tr key={`${v.magnitud}-${nivel}`} data-variable={v.magnitud} data-nivel={nivel}>
          <th scope="row">
            {REGISTRO_MAGNITUDES[v.magnitud].corto}
            <span className="desde">{NOMBRE_NIVEL[nivel]}</span>
          </th>
          <td data-lado="debajo">{lados.debajo ? <Fuera f={t.debajo} m={v.magnitud} /> : "sin límite"}</td>
          <td data-lado="encima">{lados.encima ? <Fuera f={t.encima} m={v.magnitud} /> : "sin límite"}</td>
          <td data-dentro>{tiempo(t.dentro_s)}</td>
          <td data-sin-datos>{t.sin_datos_s > 0 ? tiempo(t.sin_datos_s) : "nada"}</td>
        </tr>,
      ];
    }),
  );
}

function Episodio({ e, zona }: { e: EpisodioCultivo; zona: string }) {
  const mismoDia = formatearFecha(e.desde_s, "fecha", zona) === formatearFecha(e.hasta_s, "fecha", zona);
  const { corto } = REGISTRO_MAGNITUDES[e.magnitud];
  return (
    <li data-episodio={e.magnitud} data-nivel={e.nivel}>
      <strong>
        {corto} por {e.lado === "encima" ? "encima" : "debajo"} {DEL_NIVEL[e.nivel]}
      </strong>
      : {tiempo(e.fuera_s)}, del <time dateTime={new Date(e.desde_s * 1000).toISOString()}>{formatearFecha(e.desde_s, "fechaHora", zona)}</time> {mismoDia ? "a las" : "al"}{" "}
      <time dateTime={new Date(e.hasta_s * 1000).toISOString()}>{formatearFecha(e.hasta_s, mismoDia ? "hora" : "fechaHora", zona)}</time>. Lo peor,{" "}
      {cifra(e.peor, e.magnitud)} (el límite es {cifra(e.limite, e.magnitud)}); en total, {acumulado(e.acumulado, e.magnitud)}. En {e.estacion_nombre}, fase «{e.fase}».{" "}
      <Link href={e.href} data-grafica-episodio>
        Ver la gráfica de ese rato
      </Link>
      {e.causas.length > 0 ? (
        <ul data-causas>
          {e.causas.map((c, i) => (
            <li key={i} data-causa={c.clase}>
              {NOMBRE_CAUSA[c.clase]}, {formatearFecha(c.desde_s, "cortaHora", zona)}: {c.texto}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta" data-sin-causas>
          La caja no tiene nada anotado de ese rato.
        </p>
      )}
    </li>
  );
}

export function HorasFueraDeRango({
  estres,
  nombre,
  zona,
  episodios,
  porFases = false,
  todos = null,
}: {
  estres: EstresCultivo;
  /** El del cultivo, para el nombre de la tabla. */
  nombre: string;
  zona: string;
  /** Cuántos episodios se listan, los peores primero. */
  episodios: number;
  /** Además del total, lo de cada fase. */
  porFases?: boolean;
  /** Dónde está la lista más larga y lo de cada fase. */
  todos?: string | null;
}) {
  if (estres.motivo !== null) {
    return (
      <EstadoVacio data-sin-estres={estres.motivo}>
        {estres.motivo === "sin-empezar" ? "El cultivo todavía no ha empezado." : "Su especie no dice entre qué valores vive: sin eso no hay con qué comparar."}
      </EstadoVacio>
    );
  }
  const lista = estres.episodios.slice(0, episodios);
  const grupos = porFases && estres.fases.length > 1 ? estres.fases : [];
  const notas = [
    estres.aproximado ? "Las lecturas por minuto más antiguas ya se han borrado: esa parte sale de los resúmenes por hora y es aproximada." : null,
    estres.noche_sin_horas ? "La especie pide otra temperatura de noche, pero el perfil de la fase no dice a qué hora empieza: vale lo ideal de día o de noche." : null,
    estres.sin_limites_s > 0 ? `${tiempo(estres.sin_limites_s)} en fases que no casan con ninguna de su especie con límites: no se comparan.` : null,
    estres.fuera_de_caja_s >= 60 ? `${tiempo(estres.fuera_de_caja_s)} fuera de la caja: no se miden.` : null,
    estres.breves > 0 ? `${estres.breves === 1 ? "Un episodio más breve no se lista, pero cuenta" : `${estres.breves} episodios más breves no se listan, pero cuentan`} en las horas.` : null,
  ].filter((n) => n !== null);
  return (
    <div className="pila hueco-3" data-estres-cultivo data-aproximado={estres.aproximado}>
      {estres.total.length > 0 ? (
        <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Horas fuera de rango de ${nombre}`}>
          <table>
            <caption>Tiempo fuera de lo que admite su especie ({estres.especie}) y, entre paréntesis, lo acumulado: cuánto se alejó por las horas que duró.</caption>
            <thead>
              <tr>
                <th scope="col">Medida</th>
                <th scope="col">Por debajo</th>
                <th scope="col">Por encima</th>
                <th scope="col">Dentro</th>
                <th scope="col">Sin datos</th>
              </tr>
            </thead>
            <tbody data-grupo="total">
              {grupos.length > 0 ? (
                <tr>
                  <th scope="rowgroup" colSpan={5}>
                    Todo el cultivo
                  </th>
                </tr>
              ) : null}
              <Filas variables={estres.total} />
            </tbody>
            {grupos.map((f) => (
              <tbody key={f.fase.desde_s} data-grupo={f.fase.nombre}>
                <tr>
                  <th scope="rowgroup" colSpan={5}>
                    {f.fase.nombre}
                    <span className="desde">
                      desde el {formatearFecha(f.fase.desde_s, "fechaHora", zona)}
                      {f.variables.length === 0 ? " · sin nada que comparar" : ""}
                    </span>
                  </th>
                </tr>
                <Filas variables={f.variables} />
              </tbody>
            ))}
          </table>
        </div>
      ) : (
        <EstadoVacio data-sin-comparar>Ninguna de las fases vividas en la caja se puede comparar con las de su especie.</EstadoVacio>
      )}
      {estres.total.length > 0 ? (
        lista.length > 0 ? (
          <>
            <h3>{estres.total_episodios > lista.length ? `Los ${lista.length === 1 ? "peor episodio" : `${lista.length} peores episodios`} de ${estres.total_episodios}` : "Episodios"}</h3>
            <ul className="lista-limpia pila hueco-3" data-episodios={estres.total_episodios}>
              {lista.map((e) => (
                <Episodio key={`${e.estacion_id}-${e.magnitud}-${e.nivel}-${e.lado}-${e.desde_s}`} e={e} zona={zona} />
              ))}
            </ul>
          </>
        ) : (
          <p data-episodios={0}>Ningún episodio de los que se listan (más de 5 minutos fuera del crítico o de media hora fuera del ideal), en el tiempo con datos.</p>
        )
      ) : null}
      {notas.length > 0 ? (
        <ul className="meta" data-notas-estres>
          {notas.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {todos ? (
        <p>
          <BotonEnlace href={todos} variante="secundario" tamano="pequeno" data-estres-entero>
            Ver por fases y con más episodios
          </BotonEnlace>
        </p>
      ) : null}
    </div>
  );
}

/** Lo que una medida estuvo fuera de uno de los rangos, en una celda: «2 h por encima (6 °C·h)». */
export function TextoFueraDeRango({ estres, magnitud, nivel }: { estres: EstresCultivo; magnitud: MagnitudLimite; nivel: NivelLimite }) {
  const t = estres.total.find((v) => v.magnitud === magnitud)?.[nivel];
  if (!t) return <>sin límites</>;
  if (t.sin_datos_s >= t.total_s) return <>{SIN_DATO}</>;
  const lados = (["debajo", "encima"] as const).filter((l) => t[l].s > 0);
  return (
    <span data-fuera-de={nivel}>
      {lados.length === 0 ? "nada" : lados.map((l) => `${tiempo(t[l].s)} por ${l} (${acumulado(t[l].acumulado, magnitud)})`).join(", ")}
      {t.sin_datos_s >= 60 ? <span className="extremos"> · {tiempo(t.sin_datos_s)} sin datos</span> : null}
    </span>
  );
}
