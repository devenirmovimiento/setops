// Formulario de búsqueda del diario (pestaña Diario de un cultivo y `/cultivos/diario`): un
// formulario GET, así que funciona sin JavaScript y el filtro queda en la URL
// (src/lib/diario-filtro.ts). Lo resuelve el servidor (src/lib/diario.ts).

import Link from "./enlace";
import { TIPOS_ANOTACION, type TipoAnotacion } from "@/lib/cultivos";
import { hayFiltro, type FiltroDiario } from "@/lib/diario-filtro";

export function FiltroDiarioFormulario({
  filtro,
  accion,
  etiquetas,
  cultivos,
  ocultos = {},
  ancla,
}: {
  filtro: FiltroDiario;
  /** Ruta a la que va el formulario (la misma página). */
  accion: string;
  /** Etiquetas ya usadas, para el selector. */
  etiquetas: string[];
  /** Solo en `/cultivos/diario`: los cultivos para elegir uno. */
  cultivos?: { id: number; nombre: string }[];
  /** Parámetros que se conservan al filtrar (p. ej. `vista`). */
  ocultos?: Record<string, string | undefined>;
  /** Ancla a la que vuelve la página al filtrar. */
  ancla?: string;
}) {
  const id = (c: string) => `diario-${c}`;
  const quitar = new URLSearchParams(
    Object.entries({ ...ocultos, cultivo: cultivos && filtro.cultivo !== null ? String(filtro.cultivo) : undefined }).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  ).toString();
  // La etiqueta pedida sale en el selector aunque ya no la use ninguna anotación.
  const opcionesEtiqueta = filtro.etiqueta && !etiquetas.includes(filtro.etiqueta) ? [filtro.etiqueta, ...etiquetas] : etiquetas;
  return (
    <form
      method="get"
      action={ancla ? `${accion}#${ancla}` : accion}
      className="tabla-filtros filtro-diario"
      role="search"
      aria-label="Buscar en el diario"
      data-filtro-diario
    >
      {Object.entries(ocultos).map(([k, v]) => (v === undefined ? null : <input key={k} type="hidden" name={k} value={v} />))}
      <div className="campo">
        <label htmlFor={id("q")}>Texto</label>
        <input id={id("q")} type="search" name="q" defaultValue={filtro.texto} maxLength={100} placeholder="moho, primordios…" />
      </div>
      {cultivos ? (
        <div className="campo">
          <label htmlFor={id("cultivo")}>Cultivo</label>
          <select id={id("cultivo")} name="cultivo" defaultValue={filtro.cultivo === null ? "" : String(filtro.cultivo)}>
            <option value="">Todos</option>
            {cultivos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="campo">
        <label htmlFor={id("etiqueta")}>Etiqueta</label>
        <select id={id("etiqueta")} name="etiqueta" defaultValue={filtro.etiqueta}>
          <option value="">Cualquiera</option>
          {opcionesEtiqueta.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </div>
      <div className="campo">
        <label htmlFor={id("desde")}>Desde</label>
        <input id={id("desde")} type="date" name="desde" defaultValue={filtro.desde} />
      </div>
      <div className="campo">
        <label htmlFor={id("hasta")}>Hasta</label>
        <input id={id("hasta")} type="date" name="hasta" defaultValue={filtro.hasta} />
      </div>
      <fieldset className="filtro-tipos">
        <legend>Tipo</legend>
        {(Object.keys(TIPOS_ANOTACION) as TipoAnotacion[]).map((t) => (
          <label key={t} className="casilla">
            <input type="checkbox" name="tipo" value={t} defaultChecked={filtro.tipos.includes(t)} />
            {TIPOS_ANOTACION[t]}
          </label>
        ))}
        <label className="casilla">
          <input type="checkbox" name="fotos" value="1" defaultChecked={filtro.soloFotos} />
          Solo con fotos
        </label>
      </fieldset>
      <button type="submit" className="secundario pequeno">
        Buscar
      </button>
      {hayFiltro(filtro) ? (
        <Link href={`${accion}${quitar ? `?${quitar}` : ""}${ancla ? `#${ancla}` : ""}`} data-quitar-filtro>
          Quitar los filtros
        </Link>
      ) : null}
    </form>
  );
}

/** Las etiquetas de una anotación, como pastillas que filtran por ellas. */
export function EtiquetasAnotacion({ etiquetas, enlace }: { etiquetas: string[]; enlace?: (e: string) => string }) {
  if (etiquetas.length === 0) return null;
  return (
    <ul className="etiquetas-anotacion" aria-label="Etiquetas" data-etiquetas={etiquetas.join(",")}>
      {etiquetas.map((e) => (
        <li key={e}>{enlace ? <Link href={enlace(e)}>{e}</Link> : e}</li>
      ))}
    </ul>
  );
}
