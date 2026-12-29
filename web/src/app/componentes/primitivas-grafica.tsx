// Primitivas de las gráficas SVG: ejes con su rejilla, series (línea, banda de consigna,
// barras, franjas de actuador), marcas verticales, el «sin datos», la leyenda y la tabla de
// datos alternativa. Se dibujan dentro de `MarcoGrafica` (marco-grafica.tsx) con la geometría
// de src/lib/grafica.ts; todas son de servidor y no necesitan JavaScript. Los colores salen de
// `--serie`, que pone la clase de la magnitud (`hr`, `co2`, `temp`, `vpd`) o la de la
// categoría (`linea-N`, `serie-eN`, `apilada-N`) en estilos/componentes/graficas.css.

import type { ReactNode } from "react";
import { caminoEscalones, caminoLinea, cifraEje, type Geometria, type TramoActividad } from "@/lib/grafica";
import { Plegable } from "./plegable";
import type { AtributosData } from "./tono";

// --- Ejes y rejilla ---------------------------------------------------------------------------

/** Una marca de un eje: el valor donde va y su rótulo. */
export interface MarcaEje {
  v: number;
  texto?: string;
  ancla?: "start" | "middle" | "end";
}

/**
 * Eje Y: una línea de rejilla horizontal por marca y su rótulo a la izquierda del área. Sin
 * `rejilla`, solo los rótulos.
 */
export function EjeY({
  geo,
  marcas,
  y,
  rejilla = true,
}: {
  geo: Geometria;
  marcas: readonly (number | MarcaEje)[];
  y: (v: number) => number;
  rejilla?: boolean;
}) {
  return (
    <>
      {marcas.map((marca) => {
        const { v, texto } = typeof marca === "number" ? { v: marca, texto: undefined } : marca;
        return (
          <g key={`y${v}`}>
            {rejilla ? <line className="rejilla" x1={geo.x0} x2={geo.x1} y1={y(v)} y2={y(v)} /> : null}
            <text className="eje" x={geo.m.izq - 6} y={y(v) + 4} textAnchor="end">
              {texto ?? cifraEje(v)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/**
 * Eje X: una línea de rejilla vertical por marca (de `y0` a `y1`) y su rótulo debajo, a 8
 * unidades del borde (o en `yTexto`). Sin `rejilla`, solo los rótulos.
 */
export function EjeX({
  geo,
  marcas,
  x,
  rejilla = true,
  yTexto,
}: {
  geo: Geometria;
  marcas: readonly MarcaEje[];
  x: (v: number) => number;
  rejilla?: boolean;
  yTexto?: number;
}) {
  return (
    <>
      {marcas.map((m) => (
        <g key={`x${m.v}`}>
          {rejilla ? <line className="rejilla" x1={x(m.v)} x2={x(m.v)} y1={geo.y0} y2={geo.y1} /> : null}
          <text className="eje" x={x(m.v)} y={yTexto ?? geo.alto - 8} textAnchor={m.ancla ?? "middle"}>
            {m.texto ?? cifraEje(m.v)}
          </text>
        </g>
      ))}
    </>
  );
}

/** Línea de base del área (el cero de unas barras). */
export function LineaBase({ geo, className }: { geo: Geometria; className?: string }) {
  return <line className={`rejilla ${className ?? ""}`.trim()} x1={geo.x0} x2={geo.x1} y1={geo.y1} y2={geo.y1} />;
}

/** «Sin datos…» en el centro del área. */
export function SinDatos({ geo, children = "Sin datos en este periodo" }: { geo: Geometria; children?: ReactNode }) {
  return (
    <text className="sin-datos" x={geo.x0 + geo.anchoArea / 2} y={geo.y0 + geo.altoArea / 2} textAnchor="middle">
      {children}
    </text>
  );
}

// --- Series -----------------------------------------------------------------------------------

/**
 * Una serie en línea, partida en tramos continuos: cada tramo de dos o más puntos es un
 * trazo; uno suelto, un punto (o, con `punto="marca"`, nada: lo dibuja quien llama).
 */
export function SerieLinea<P extends { t: number; v: number | null }>({
  tramos,
  x,
  y,
  className,
  claseSuelto,
  radio = 2,
  datos,
}: {
  tramos: P[][];
  x: (t: number) => number;
  y: (v: number) => number;
  /** Clase del trazo; la del punto suelto, `claseSuelto`. */
  className: string;
  claseSuelto?: string | null;
  radio?: number;
  /** Atributos `data-*` de cada trazo. */
  datos?: Record<`data-${string}`, string | number>;
}) {
  return (
    <>
      {tramos.map((tr, i) =>
        tr.length === 1 ? (
          claseSuelto === null ? null : (
            <circle key={i} className={claseSuelto ?? "punto-serie"} cx={x(tr[0].t).toFixed(1)} cy={y(tr[0].v as number).toFixed(1)} r={radio} />
          )
        ) : (
          <path key={i} className={className} d={caminoLinea(tr.map((p) => ({ x: x(p.t), y: y(p.v as number) })))} {...datos} />
        ),
      )}
    </>
  );
}

/** Un punto de la consigna por cubo: el objetivo con su banda, o el máximo. */
export interface PuntoConsigna {
  t: number;
  v: number | null;
  arriba: number;
  abajo: number;
}

/**
 * La consigna de fondo, en escalones (cada punto vale para todo su cubo): la banda
 * objetivo ± banda con la línea del objetivo, o la línea del máximo.
 */
export function BandaConsigna({
  tramos,
  tipo,
  cubo_s,
  hasta_s,
  x,
  y,
}: {
  tramos: PuntoConsigna[][];
  tipo: "banda" | "maximo" | "ninguna";
  cubo_s: number;
  hasta_s: number;
  x: (t: number) => number;
  y: (v: number) => number;
}) {
  if (tipo === "ninguna") return null;
  const escalon = (tr: PuntoConsigna[], valor: (p: PuntoConsigna) => number, o?: { inverso?: boolean; continuar?: boolean }) =>
    caminoEscalones(tr, valor, cubo_s, hasta_s, x, y, o);
  return (
    <>
      {tramos.map((tr, i) =>
        tipo === "banda" ? (
          <g key={i}>
            <path
              className="banda"
              data-consigna="banda"
              d={escalon(tr, (p) => p.arriba) + escalon(tr, (p) => p.abajo, { inverso: true, continuar: true }) + "Z"}
            />
            <path className="objetivo" data-consigna="objetivo" d={escalon(tr, (p) => p.v as number)} />
          </g>
        ) : (
          <path key={i} className="maximo" data-consigna="maximo" d={escalon(tr, (p) => p.v as number)} />
        ),
      )}
    </>
  );
}

/** Un rótulo de límite: dónde acaba su línea y qué dice. */
export interface RotuloLimite {
  x: number;
  y: number;
  /** Lo que cabe: «máx. 75 %: caja1». */
  texto: string;
  /** Entero, con todas las cajas (en el `<title>`). */
  completo: string;
  tipo: "objetivo" | "maximo";
}

/** Alto que ocupa cada rótulo de límite. */
const ALTO_ROTULO = 14;

/**
 * De qué caja es cada límite, escrito sobre el final de su línea. Los que caen a la misma altura se
 * apilan; como cada uno lleva su cifra, se sabe cuál es aunque quede algo apartado de su línea.
 */
export function RotulosLimite({ geo, rotulos }: { geo: Geometria; rotulos: readonly RotuloLimite[] }) {
  const puestos = [...rotulos].sort((a, b) => a.y - b.y).map((r) => ({ ...r, yTexto: r.y - 4 }));
  puestos.forEach((r, i) => {
    r.yTexto = Math.max(r.yTexto, i === 0 ? geo.y0 + ALTO_ROTULO + 6 : puestos[i - 1].yTexto + ALTO_ROTULO);
  });
  // Si los últimos se salen por abajo, empujan hacia arriba a los que tengan encima.
  for (let i = puestos.length - 1, tope = geo.y1 - 4; i >= 0; i--, tope -= ALTO_ROTULO) puestos[i].yTexto = Math.min(puestos[i].yTexto, tope);
  return (
    <>
      {puestos.map((r) => {
        // Una línea que acaba a la izquierda (una estancia corta) lo lleva hacia la derecha.
        const alInicio = r.x < geo.x0 + geo.anchoArea / 2;
        return (
          <text
            key={`${r.tipo}${r.completo}`}
            className={`rotulo-limite rotulo-${r.tipo}`}
            data-limite={r.tipo}
            x={(alInicio ? Math.max(geo.x0 + 4, r.x - 20) : r.x - 4).toFixed(1)}
            y={r.yTexto.toFixed(1)}
            textAnchor={alInicio ? "start" : "end"}
          >
            <title>{r.completo}</title>
            {r.texto}
          </text>
        );
      })}
    </>
  );
}

/** Un punto de una banda mín–máx: la media (`null` sin dato, corta la banda) y sus extremos. */
export interface PuntoBanda {
  t: number;
  v: number | null;
  abajo: number;
  arriba: number;
}

/**
 * La banda mín–máx de una serie: el área entre el mínimo y el máximo de cada cubo, con cada
 * punto en el centro de su cubo como la línea de la media que va encima. Un tramo de un solo
 * punto es una raya vertical. El color, el de la serie (`--serie`) muy tenue.
 */
export function BandaExtremos({
  tramos,
  x,
  y,
  className,
  datos,
}: {
  tramos: PuntoBanda[][];
  x: (t: number) => number;
  y: (v: number) => number;
  className: string;
  datos?: Record<`data-${string}`, string | number>;
}) {
  return (
    <>
      {tramos.map((tr, i) => {
        const arriba = tr.map((p) => ({ x: x(p.t), y: y(p.arriba) }));
        const abajo = tr.map((p) => ({ x: x(p.t), y: y(p.abajo) })).reverse();
        // Un punto suelto: una raya del mínimo al máximo, con algo de ancho para que se vea.
        const d =
          tr.length === 1
            ? `M${(arriba[0].x - 1).toFixed(1)},${arriba[0].y.toFixed(1)}h2V${abajo[0].y.toFixed(1)}h-2Z`
            : `${caminoLinea(arriba)}${caminoLinea(abajo).replace(/^M/, "L")}Z`;
        return <path key={i} className={`banda-extremos ${className}`} d={d} {...datos} />;
      })}
    </>
  );
}

/** Una barra (vertical u horizontal): su caja en unidades del viewBox. */
export interface Barra {
  clave: string | number;
  x: number;
  y: number;
  ancho: number;
  alto: number;
  className?: string;
  /** Texto del `<title>`: lo que dice la barra al pasar por encima. */
  titulo?: string;
  datos?: Record<`data-${string}`, string | number | boolean>;
}

/** Barras: rectángulos con el color de su serie y su `<title>`. */
export function Barras({ barras, className, rx }: { barras: readonly Barra[]; className?: string; rx?: number }) {
  return (
    <>
      {barras.map((b) => (
        <rect
          key={b.clave}
          className={[className, b.className].filter(Boolean).join(" ") || undefined}
          x={b.x.toFixed(1)}
          y={b.y.toFixed(1)}
          width={b.ancho.toFixed(1)}
          height={b.alto.toFixed(1)}
          rx={rx}
          {...b.datos}
        >
          {b.titulo ? <title>{b.titulo}</title> : null}
        </rect>
      ))}
    </>
  );
}

/** Alto de cada franja de actuador, de su rótulo encima y separación entre franjas. */
export const FRANJA = 16;
export const ROTULO_FRANJA = 13;
export const SEP_FRANJA = 6;
/** Lo que ocupa cada franja con su rótulo: lo que agranda el margen de abajo de la gráfica. */
export const ALTO_FRANJA = ROTULO_FRANJA + FRANJA + SEP_FRANJA;

/** Una franja de actuador ya calculada: su nombre, su texto y los tramos encendidos. */
export interface Franja {
  clave: string;
  /** Nombre entero, el rótulo de la franja: «Atomizador A». */
  nombre: string;
  texto: string;
  tramos: TramoActividad[];
}

/**
 * Franjas de actuador bajo el área: una fila por actuador con la fracción de cada cubo en que
 * estuvo encendido (la altura de la barra). Van entre el área y los rótulos del eje X, cada
 * una con su nombre entero encima, alineado con el área (en el margen izquierdo no cabe).
 */
export function FranjasActuador({
  geo,
  franjas,
  x,
  desde_s,
  hasta_s,
}: {
  geo: Geometria;
  franjas: readonly Franja[];
  x: (t: number) => number;
  desde_s: number;
  hasta_s: number;
}) {
  return (
    <>
      {franjas.map((f, i) => {
        const y0 = geo.y1 + SEP_FRANJA + ROTULO_FRANJA + i * ALTO_FRANJA;
        return (
          <g key={f.clave} data-franja-actividad={f.clave}>
            <title>{f.texto}</title>
            <text className="eje rotulo-franja" x={geo.x0} y={y0 - 3}>
              {f.nombre}
            </text>
            <rect className="fondo-franja" x={geo.x0} y={y0} width={geo.anchoArea} height={FRANJA} />
            {f.tramos.map((tr) => {
              const x0 = x(Math.max(desde_s, tr.desde));
              const x1 = x(Math.min(hasta_s, tr.hasta));
              const h = FRANJA * tr.fraccion;
              return (
                <rect
                  key={tr.desde}
                  className="actividad"
                  x={x0.toFixed(1)}
                  y={(y0 + FRANJA - h).toFixed(1)}
                  width={Math.max(0.8, x1 - x0).toFixed(1)}
                  height={h.toFixed(1)}
                />
              );
            })}
          </g>
        );
      })}
    </>
  );
}

/** Tipos de marca vertical: cada uno con su forma en lo alto de la línea. */
export type TipoMarca = "fase" | "cosecha" | "reinicio" | "traslado" | "alerta" | "incidencia" | "nota";

/** Dibujo de la cabeza de una marca, en lo alto de su línea: cada tipo, una forma. */
export function cabezaMarca(tipo: TipoMarca, x: number, y: number): string {
  const n = (v: number) => v.toFixed(1);
  switch (tipo) {
    case "fase": // triángulo hacia abajo
      return `M${n(x - 3.5)},${n(y)}h7l-3.5,6z`;
    case "cosecha": // círculo
      return `M${n(x - 3)},${n(y + 3)}a3,3 0 1,0 6,0a3,3 0 1,0 -6,0Z`;
    case "reinicio": // rombo pequeño
      return `M${n(x)},${n(y)}l3.5,3.5l-3.5,3.5l-3.5,-3.5z`;
    case "traslado": // rombo
      return `M${n(x)},${n(y - 1)}l3.5,4l-3.5,4l-3.5,-4Z`;
    case "alerta": // triángulo hacia arriba
      return `M${n(x - 3.5)},${n(y + 6)}h7l-3.5,-6z`;
    case "incidencia": // aspa
      return `M${n(x - 3)},${n(y)}l6,6M${n(x - 3)},${n(y + 6)}l6,-6`;
    default: // nota: cuadrado
      return `M${n(x - 2.5)},${n(y)}h5v5h-5Z`;
  }
}

/**
 * Marcas verticales del periodo (cambios de fase, cosechas, reinicios, notas…): una línea de
 * arriba abajo del área, con una franja ancha e invisible para señalarla sin puntería, y una
 * forma por tipo en lo alto. Su texto va en el `<title>`. La que junta varias alertas
 * (`juntarAlertas`, src/lib/grafica.ts) lleva su número al lado de la forma.
 */
export function MarcasVerticales({
  geo,
  marcas,
}: {
  geo: Geometria;
  marcas: readonly { x: number; t: number; tipo: TipoMarca; texto: string; cuantas?: number }[];
}) {
  return (
    <>
      {marcas.map((m, i) => (
        <g key={`k${i}`} className={`marca-grafica marca-${m.tipo}`} data-marca={m.tipo} data-t={m.t} data-cuantas={(m.cuantas ?? 1) > 1 ? m.cuantas : undefined}>
          <title>{m.texto}</title>
          <line className="zona-marca" x1={m.x.toFixed(1)} x2={m.x.toFixed(1)} y1={geo.y0} y2={geo.y1} />
          <line className="linea-marca" x1={m.x.toFixed(1)} x2={m.x.toFixed(1)} y1={geo.y0} y2={geo.y1} />
          <path className="cabeza-marca" d={cabezaMarca(m.tipo, m.x, geo.y0)} />
          {(m.cuantas ?? 1) > 1 ? (
            // Pegada al borde derecho, el número va al otro lado para no salirse.
            <text className="numero-marca" x={m.x + 16 > geo.x1 ? m.x - 5 : m.x + 5} y={geo.y0 + 7} textAnchor={m.x + 16 > geo.x1 ? "end" : "start"}>
              {m.cuantas}
            </text>
          ) : null}
        </g>
      ))}
    </>
  );
}

// --- Leyenda ----------------------------------------------------------------------------------

/** Muestra del trazo de una serie para la leyenda: el mismo dibujo que la línea. */
export function MuestraTrazo({ className }: { className: string }) {
  return (
    <svg className="muestra-trazo" viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
      <path className={className} d="M1,5H35" />
    </svg>
  );
}

/** Muestra del color de una serie de barras o áreas para la leyenda. */
export function MuestraColor({ className }: { className: string }) {
  return (
    <svg className="muestra-serie" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <rect className={className} x="0" y="0" width="12" height="12" rx="2" />
    </svg>
  );
}

/**
 * Leyenda en texto, fuera del SVG: una entrada por serie con su muestra y su nombre (que dice
 * también el trazo o la posición: las series no se distinguen solo por el color).
 */
export function Leyenda({
  entradas,
  className,
  ...datos
}: {
  entradas: readonly { clave: string | number; muestra?: ReactNode; texto: ReactNode }[];
  className?: string;
} & AtributosData) {
  return (
    <ul className={`leyenda-grafica ${className ?? ""}`.trim()} {...datos}>
      {entradas.map((e) => (
        <li key={e.clave}>
          {e.muestra}
          {e.muestra ? " " : null}
          {e.texto}
        </li>
      ))}
    </ul>
  );
}

// --- Tabla de datos alternativa ---------------------------------------------------------------

/**
 * La tabla con las cifras de la gráfica, desplegable bajo ella: para quien no la ve y para
 * leer valores exactos. La región desplazable recibe el foco para moverse con el teclado.
 */
export function TablaGrafica({
  resumen,
  etiqueta,
  caption,
  columnas,
  filas,
  className,
  datosTabla,
  ...datos
}: {
  /** Texto del desplegable: «Ver los datos en una tabla (media de cada hora)». */
  resumen: string;
  /** Nombre de la región desplazable. */
  etiqueta: string;
  caption: ReactNode;
  columnas: readonly ReactNode[];
  filas: readonly { clave: string | number; cabecera: ReactNode; celdas: readonly ReactNode[]; claseCabecera?: string; claseCelda?: string }[];
  className?: string;
  /** Atributos `data-*` de la `<table>` (los del desplegable van sueltos). */
  datosTabla?: AtributosData;
} & AtributosData) {
  return (
    <Plegable className={`tabla-grafica ${className ?? ""}`.trim()} resumen={resumen} {...datos}>
      {/* Desplazable con el teclado: recibe el foco. */}
      <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={etiqueta}>
        <table {...datosTabla}>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {columnas.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.clave}>
                <th scope="row" className={f.claseCabecera}>
                  {f.cabecera}
                </th>
                {f.celdas.map((c, i) => (
                  <td key={i} className={f.claseCelda}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Plegable>
  );
}
