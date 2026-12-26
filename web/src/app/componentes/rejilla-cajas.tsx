// `RejillaCajas`: una magnitud de muchas cajas a la vez, en minigráficas pequeñas, una por caja y
// todas con la misma escala y el mismo eje de tiempo («Comparar cajas» de /graficas). Superponer
// más de seis líneas no se lee; así se ve de un vistazo cuál se sale. Cada una lleva su nombre
// (que abre esa caja sola, en grande), su última cifra, la consigna de fondo y, debajo, su mínimo
// y su máximo. Se pinta en el servidor y sin capa de lectura: con 30 cajas y tres magnitudes son
// noventa, y para leer un instante está la gráfica grande. El texto alternativo va en cada SVG.
//
// Estilos en estilos/componentes/rejilla-cajas.css; se enseña en el catálogo
// (/referencia/componentes/grafica-explorador).

import { consignaDe, magnitudDe, maximoQueVentila, serieDe, valoresEje, type IdSerie, type PuntoConsigna, type Ventana } from "@/lib/explorador";
import { caminoEscalones, caminoLinea, cifra, escalaVertical, escalaX, escalaY, geometria, resumenSerie, tramos } from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { Bloque, claveBloque } from "./bloque";
import Link from "./enlace";

export interface CajaRejilla {
  id: number;
  nombre: string;
  puntos: PuntoHistorico[];
  /** A dónde lleva su nombre: esa caja sola, en líneas. */
  href: string;
}

const GEO = geometria({ ancho: 240, alto: 56, margenes: { izq: 0, der: 0, arr: 2, aba: 2 } });

export function RejillaCajas({
  magnitud,
  cajas,
  visible,
  cubo_s,
  consigna = true,
}: {
  magnitud: IdSerie;
  cajas: readonly CajaRejilla[];
  visible: Ventana;
  cubo_s: number;
  /** Dibujar la consigna de fondo. */
  consigna?: boolean;
}) {
  const { titulo, unidad, decimales, minimoRango, consigna: tipo } = magnitudDe(magnitud);
  const { desde_s, hasta_s } = visible;
  // La escala común: lo que abarcan todas.
  let min = Infinity;
  let max = -Infinity;
  for (const c of cajas) {
    for (const v of valoresEje(c.puntos, magnitud, consigna)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const eje = escalaY(min <= max ? [min, max] : [], minimoRango);
  const enX = escalaX(GEO, desde_s, hasta_s);
  const x = (t: number) => Math.min(GEO.x1, Math.max(GEO.x0, enX(t)));
  const y = escalaVertical(GEO, eje.min, eje.max);
  const conUnidad = (v: number) => `${cifra(v, decimales)} ${unidad}`;
  const idTitulo = `rejilla-${magnitud.replace(":", "-")}`;
  const hueco = cubo_s * 3;
  const escalones = (ps: PuntoConsigna[], valor: (p: PuntoConsigna) => number, o?: { inverso?: boolean; continuar?: boolean }) =>
    caminoEscalones(ps, valor, cubo_s, hasta_s, x, y, o);

  return (
    <Bloque clave={claveBloque("magnitud", magnitud)} nivel={3} titulo={titulo} idTitulo={idTitulo} className="rejilla-graficas" data-rejilla-graficas={magnitud}>
      <p className="meta" data-escala-comun>
        La misma escala en todas: de {conUnidad(eje.min)} a {conUnidad(eje.max)}.
      </p>
      <ul className="rejilla-graficas-lista">
        {cajas.map((c) => {
          const serie = serieDe(c.puntos, magnitud);
          const resumen = resumenSerie(serie);
          const deConsigna = consigna ? tramos(consignaDe(c.puntos, magnitud) ?? [], hueco) : [];
          const ventila = consigna ? tramos(maximoQueVentila(c.puntos, magnitud) ?? [], hueco) : [];
          const topes = tipo.tipo === "maximo" ? deConsigna : ventila;
          return (
            <li key={c.id} className="mini-caja" data-mini-caja={c.nombre}>
              <div className="mini-caja-cabecera">
                <Link href={c.href} className="mini-caja-nombre" title={c.nombre}>
                  {c.nombre}
                </Link>
                <span className="mini-caja-ultimo">{resumen ? conUnidad(resumen.ultimo) : "—"}</span>
              </div>
              <svg
                viewBox={`0 0 ${GEO.ancho} ${GEO.alto}`}
                preserveAspectRatio="none"
                role="img"
                focusable="false"
                aria-label={
                  resumen
                    ? `${titulo} de ${c.nombre}: mínimo ${conUnidad(resumen.minimo)}, máximo ${conUnidad(resumen.maximo)}, media ${conUnidad(resumen.media)}`
                    : `${titulo} de ${c.nombre}: sin datos en este periodo`
                }
              >
                {tipo.tipo === "banda"
                  ? deConsigna.map((ps, i) => (
                      <path key={`b${i}`} className="mini-caja-banda" data-consigna="banda" d={`${escalones(ps, (p) => p.arriba)}${escalones(ps, (p) => p.abajo, { inverso: true, continuar: true })}Z`} />
                    ))
                  : null}
                {topes.map((ps, i) => (
                  <path key={`m${i}`} className="mini-caja-maximo" data-consigna="maximo" d={escalones(ps, (p) => p.v as number)} />
                ))}
                {tramos(serie, hueco).map((ps, i) => (
                  <path
                    key={`s${i}`}
                    className="mini-caja-linea"
                    d={
                      ps.length === 1
                        ? `M${x(ps[0].t).toFixed(1)},${y(ps[0].v as number).toFixed(1)}h2`
                        : caminoLinea(ps.map((p) => ({ x: x(p.t + cubo_s / 2), y: y(p.v as number) })))
                    }
                  />
                ))}
              </svg>
              <span className="mini-caja-rango" aria-hidden="true">
                {resumen ? `${cifra(resumen.minimo, decimales)}–${conUnidad(resumen.maximo)}` : "sin datos"}
              </span>
            </li>
          );
        })}
      </ul>
    </Bloque>
  );
}
