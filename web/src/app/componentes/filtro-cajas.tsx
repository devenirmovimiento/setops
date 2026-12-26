// La barra con la que se filtra por caja, zona y texto una lista que junta cosas de muchas cajas
// (`BarraFiltroCajas`: /cultivos, /flujo, /tareas y las alertas activas) y su campo de zona
// suelto (`CampoZona`), que usan también las barras de /actividad y /calendario. El filtro lo lee
// src/lib/filtro-cajas.ts. Con una sola caja no hay campo de caja, y sin zonas creadas no hay
// campo de zona. Se enseña en el catálogo (/referencia/componentes/selectores).

import type { Estacion } from "@/lib/estaciones";
import { PARAMETROS_FILTRO_CAJAS, TEXTO_MAXIMO_FILTRO, hayFiltroCajas, sinParametros, type FiltroCajas } from "@/lib/filtro-cajas";
import type { ParametrosPagina } from "@/lib/tabla";
import { enlaceCon } from "@/lib/vista";
import { PARAMETRO_ZONA, opcionesZona, valorFiltroZona, type FiltroZona, type Zona } from "@/lib/zonas";
import { BarraFiltros } from "./barra-filtros";
import { Campo } from "./campo";
import type { AtributosData } from "./tono";

/** El desplegable de zona de una barra de filtros. Sin zonas creadas no pinta nada. */
export function CampoZona({
  id,
  estaciones,
  zonas,
  filtro,
}: {
  id: string;
  estaciones: readonly Pick<Estacion, "zona_id">[];
  zonas: readonly Zona[];
  filtro: FiltroZona;
}) {
  const opciones = opcionesZona(estaciones, zonas);
  if (opciones.length === 0) return null;
  return (
    <Campo etiqueta="Zona">
      <select id={id} name={PARAMETRO_ZONA} defaultValue={valorFiltroZona(filtro) ?? ""}>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    </Campo>
  );
}

export function BarraFiltroCajas({
  ruta,
  parametros,
  olvidar = [],
  etiqueta,
  idBase,
  estaciones,
  zonas,
  filtro,
  ejemplo,
  ...data
}: {
  ruta: string;
  /** Los de la página: se conservan los que no son del filtro ni están en `olvidar`. */
  parametros: ParametrosPagina;
  /** Lo que no sobrevive a un cambio de filtro: la página en la que se estaba, el panel abierto… */
  olvidar?: readonly string[];
  /** El nombre del formulario: «Filtrar las tareas». */
  etiqueta: string;
  /** Prefijo de los `id` de sus campos. */
  idBase: string;
  estaciones: readonly Pick<Estacion, "id" | "nombre" | "zona_id">[];
  zonas: readonly Zona[];
  filtro: FiltroCajas;
  /** El `placeholder` de la búsqueda. */
  ejemplo?: string;
} & AtributosData) {
  const resto = sinParametros(parametros, [...PARAMETROS_FILTRO_CAJAS, ...olvidar]);
  const ocultos = Object.entries(resto).flatMap(([clave, valor]) => [valor].flat().flatMap((v) => (v ? [[clave, v] as const] : [])));
  return (
    <BarraFiltros
      accion={ruta}
      etiqueta={etiqueta}
      ocultos={ocultos}
      quitar={hayFiltroCajas(filtro) ? enlaceCon(ruta, resto) : null}
      desplazar={false}
      plegarEnEstrecho
      data-barra-cajas
      {...data}
    >
      <Campo etiqueta="Buscar">
        <input id={`${idBase}-q`} type="search" name="q" defaultValue={filtro.texto} maxLength={TEXTO_MAXIMO_FILTRO} placeholder={ejemplo} />
      </Campo>
      {estaciones.length > 1 ? (
        <Campo etiqueta="Caja">
          <select id={`${idBase}-caja`} name="caja" defaultValue={filtro.caja ?? ""}>
            <option value="">Todas</option>
            {estaciones.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </Campo>
      ) : null}
      <CampoZona id={`${idBase}-zona`} estaciones={estaciones} zonas={zonas} filtro={filtro.zona} />
    </BarraFiltros>
  );
}
