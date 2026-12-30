// Formulario de búsqueda del diario (pestaña Diario de un cultivo y `/cultivos/diario`): un
// formulario GET, así que funciona sin JavaScript y el filtro queda en la URL
// (src/lib/diario-filtro.ts). Lo resuelve el servidor (src/lib/diario.ts).

import Link from "./enlace";
import { Campo, CampoCasilla } from "./campo";
import { TIPOS_ANOTACION, type TipoAnotacion } from "@/lib/cultivos";
import { hayFiltro, type FiltroDiario } from "@/lib/diario-filtro";
import { BarraFiltros } from "./barra-filtros";
import { Chip } from "./chip";
import type { TonoChip } from "./tono";

export function FiltroDiarioFormulario({
  filtro,
  accion,
  etiquetas,
  cultivos,
  ocultos = {},
  ancla,
  sinCosecha = false,
}: {
  /** En el diario de un cultivo que no se cosecha (una planta de colección): sin la casilla «Cosecha», salvo que ya se filtre por ella. */
  sinCosecha?: boolean;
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
    <BarraFiltros
      accion={ancla ? `${accion}#${ancla}` : accion}
      etiqueta="Filtrar el diario"
      ocultos={Object.entries(ocultos).flatMap(([k, v]) => (v === undefined ? [] : [[k, v] as const]))}
      quitar={hayFiltro(filtro) ? `${accion}${quitar ? `?${quitar}` : ""}${ancla ? `#${ancla}` : ""}` : null}
      plegarEnEstrecho
      data-filtro-diario
    >
      <Campo etiqueta="Texto">
        <input id={id("q")} type="search" name="q" defaultValue={filtro.texto} maxLength={100} placeholder="moho, riego…" />
      </Campo>
      {cultivos ? (
        <Campo etiqueta="Cultivo">
          <select id={id("cultivo")} name="cultivo" defaultValue={filtro.cultivo === null ? "" : String(filtro.cultivo)}>
            <option value="">Todos</option>
            {cultivos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </Campo>
      ) : null}
      <Campo etiqueta="Etiqueta">
        <select id={id("etiqueta")} name="etiqueta" defaultValue={filtro.etiqueta}>
          <option value="">Cualquiera</option>
          {opcionesEtiqueta.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Desde">
        <input id={id("desde")} type="date" name="desde" defaultValue={filtro.desde} />
      </Campo>
      <Campo etiqueta="Hasta">
        <input id={id("hasta")} type="date" name="hasta" defaultValue={filtro.hasta} />
      </Campo>
      <fieldset>
        <legend>Tipo</legend>
        {(Object.keys(TIPOS_ANOTACION) as TipoAnotacion[]).filter((t) => t !== "cosecha" || !sinCosecha || filtro.tipos.includes("cosecha")).map((t) => (
          <CampoCasilla key={t} etiqueta={TIPOS_ANOTACION[t]}>
            <input type="checkbox" name="tipo" value={t} defaultChecked={filtro.tipos.includes(t)} />
          </CampoCasilla>
        ))}
        <CampoCasilla etiqueta="Solo con fotos">
          <input type="checkbox" name="fotos" value="1" defaultChecked={filtro.soloFotos} />
        </CampoCasilla>
      </fieldset>
    </BarraFiltros>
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

const TONO_ANOTACION: Record<TipoAnotacion, TonoChip> = { nota: "neutro", fase: "info", cosecha: "exito", incidencia: "peligro", medida: "info" };

/** El tipo de una anotación del diario, como la gravedad de un evento: un `Chip` con su tono. */
export function InsigniaAnotacion({ tipo }: { tipo: TipoAnotacion }) {
  return (
    <Chip tono={TONO_ANOTACION[tipo]}>
      {TIPOS_ANOTACION[tipo]}
    </Chip>
  );
}
