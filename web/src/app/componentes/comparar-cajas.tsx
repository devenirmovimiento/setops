// Comparar cajas en vivo (en Estaciones, /estaciones?cajas=…#comparar): de dos a cuatro cajas
// lado a lado con las mismas escalas. Arriba, una columna por caja con sus tres medidas (el
// indicador de franja con la escala común a todas, así la misma cifra cae en el mismo sitio),
// su objetivo de consigna y sus salidas; o, con `columnas={false}` (cuando la página ya enseña
// cada caja en su tarjeta), solo una fila compacta por caja con sus tres franjas en la escala
// común. Debajo, una gráfica por magnitud con la última hora de todas las cajas superpuesta,
// una línea por caja, en un mismo eje. En el móvil las columnas se apilan. Todo sale del recolector y de la caché del histórico (src/lib/comparar-cajas.ts): se
// pinta en el servidor y sin JavaScript se ve igual.

import Link from "./enlace";
import { fueraDeServicio, type Consignas } from "@/lib/api-estacion/tipos";
import {
  ANCLA_COMPARAR_CAJAS,
  CUBO_COMPARAR_S,
  MAXIMO_CAJAS,
  MINIMO_CAJAS,
  PARAMETRO_CAJAS,
  PERIODO_COMPARAR_S,
  minutosConDato,
  serieUltimaHora,
  type EleccionCajas,
} from "@/lib/comparar-cajas";
import type { Estacion } from "@/lib/estaciones";
import {
  ALTO_ESTRECHO,
  ANCHO_ESTRECHO,
  aclararMarcas,
  cifra,
  escalaVertical,
  escalaX,
  escalaY,
  etiquetaX,
  geometria,
  marcasX,
  redondear,
  tramos,
  type Geometria,
  type PuntoLectura,
} from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { escalaFranjaComun, estadoMedida, indicadorFranja, type EscalaFranja } from "@/lib/medida";
import { llevaCo2 } from "@/lib/piezas-caja";
import type { Magnitud } from "@/lib/portada";
import type { Conexion, EstadoVivo } from "@/lib/recolector";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { formatearFecha } from "@/lib/fechas";
import { Aviso } from "./aviso";
import { EstadoConexion } from "./avisos";
import { Boton } from "./boton";
import { TRAZOS } from "./comparar-cultivos";
import { MarcoGrafica } from "./marco-grafica";
import { IndicadorFranja } from "./medida";
import { EjeX, EjeY, Leyenda, MuestraTrazo, SerieLinea, SinDatos, TablaGrafica } from "./primitivas-grafica";
import { InsigniaFueraDeServicio } from "./seccion-servicio";
import { ListaSalidas, MEDIDAS, MedidasPrincipales } from "./tarjeta-estado";
import { Tarjeta } from "./tarjeta";
import { conRutaBase } from "@/lib/ruta-base";
import { PARAMETRO_ZONA } from "@/lib/zonas";

/** Una caja de la comparación: lo del recolector y su histórico reciente (`null` si no se ha leído). */
export interface CajaComparada {
  estacion: Pick<Estacion, "id" | "nombre">;
  conexion: Conexion;
  vivo: EstadoVivo;
  historico: PuntoHistorico[] | null;
}

/** Las consignas que valen para comparar: ninguna si la caja está fuera de servicio (no persigue nada). */
function consignasDe(c: CajaComparada): Consignas | null {
  return c.vivo.estado && !fueraDeServicio(c.vivo.estado) ? (c.vivo.consignas ?? null) : null;
}

/** Si la caja mide eso: todo, menos el CO₂ de una que no lleva SCD40. */
function mide(c: CajaComparada, magnitud: Magnitud): boolean {
  return magnitud !== "co2" || llevaCo2(c.vivo.estado);
}

/** Las medidas que tiene alguna de las cajas comparadas. */
function medidasComunes(cajas: readonly CajaComparada[]) {
  return MEDIDAS.filter((m) => cajas.length === 0 || cajas.some((c) => mide(c, m.magnitud)));
}

/** Las casillas para elegir qué cajas se comparan: solo si hay más de las que caben de una vez o de dos. */
export function ElegirCajas({
  todas,
  elegidas,
  filtroZona = null,
}: {
  todas: readonly Pick<Estacion, "id" | "nombre">[];
  elegidas: readonly number[];
  /** El `?zona=` con el que está filtrada la página (src/lib/zonas.ts), para no perderlo al comparar. */
  filtroZona?: string | null;
}) {
  return (
    <form method="get" action={conRutaBase(`/estaciones#${ANCLA_COMPARAR_CAJAS}`)} className="formulario-comparar" data-elegir-cajas>
      {filtroZona ? <input type="hidden" name={PARAMETRO_ZONA} value={filtroZona} /> : null}
      <fieldset className="elegir-cajas">
        <legend>Cajas que comparar</legend>
        {todas.map((e) => (
          <label key={e.id} className="casilla-comparar">
            <input type="checkbox" name={PARAMETRO_CAJAS} value={e.id} defaultChecked={elegidas.includes(e.id)} />
            {e.nombre}
          </label>
        ))}
      </fieldset>
      <Boton type="submit">Comparar</Boton>
      <span className="meta">
        Marca de {MINIMO_CAJAS} a {MAXIMO_CAJAS} cajas.
      </span>
    </form>
  );
}

/** Las escalas de los indicadores de franja comunes a las cajas comparadas, por magnitud. */
type EscalasComunes = Partial<Record<Magnitud, EscalaFranja | null>>;

/** Las escalas comunes de las tres medidas: las de las consignas de todas las cajas que se comparan. */
function escalasComunes(cajas: readonly CajaComparada[]): EscalasComunes {
  const consignas = cajas.map(consignasDe);
  return Object.fromEntries(MEDIDAS.map((m) => [m.magnitud, escalaFranjaComun(m.magnitud, consignas)])) as EscalasComunes;
}

/**
 * Las franjas de las cajas comparadas, una fila compacta por caja: su trazo, su nombre y el
 * indicador de franja de cada medida con la escala común, sin cifras (las cifras, el estado y
 * las salidas ya están en la tarjeta de cada caja). Cada franja dice su valor en su texto
 * alternativo. Encima, una vez, el nombre de cada medida.
 */
export function FranjasCajas({ cajas, escalas = escalasComunes(cajas) }: { cajas: readonly CajaComparada[]; escalas?: EscalasComunes }) {
  const medidas = medidasComunes(cajas);
  return (
    <ul className="lista-limpia franjas-cajas" data-franjas-cajas={cajas.length} data-n-medidas={medidas.length}>
      <li className="franjas-caja franjas-cajas-cabecera" aria-hidden="true">
        <span />
        {medidas.map((m) => (
          <span key={m.magnitud} className="meta">
            {m.titulo}
          </span>
        ))}
      </li>
      {cajas.map((c, i) => {
        const estado = c.vivo.estado;
        const consignas = consignasDe(c);
        return (
          <li key={c.estacion.id} className="franjas-caja" data-franjas-caja={c.estacion.nombre} data-conexion={c.conexion}>
            <span className="franjas-caja-nombre" data-nombre-caja>
              <MuestraTrazo className={`linea-comparar linea-${i}`} />
              <span className="solo-lector">Línea {TRAZOS[i]}: </span>
              <Link href={`/estaciones/${c.estacion.id}`}>{c.estacion.nombre}</Link>
              {c.conexion === "desconectada" && estado ? <span className="meta"> (último estado conocido)</span> : null}
            </span>
            {estado && fueraDeServicio(estado) ? (
              <span className="meta franjas-caja-sin-estado" data-sin-consignas>
                Fuera de servicio: no persigue ninguna consigna.
              </span>
            ) : estado ? (
              medidas.map((m) => {
                if (!mide(c, m.magnitud)) {
                  return (
                    <span key={m.magnitud} data-franja-magnitud={m.magnitud} data-sin-sensor>
                      <span className="meta">
                        <span className="solo-lector">{m.titulo}: </span>sin sensor
                      </span>
                    </span>
                  );
                }
                const valor = estado.control[m.campo];
                const indicador = indicadorFranja(m.magnitud, m.titulo, valor, m.unidad, m.decimales, consignas, escalas[m.magnitud]);
                return (
                  <span key={m.magnitud} data-franja-magnitud={m.magnitud}>
                    {indicador ? (
                      <IndicadorFranja indicador={indicador} estado={estadoMedida(m.magnitud, valor, consignas)} tamano="compacta" />
                    ) : (
                      <span className="meta">
                        <span className="solo-lector">{m.titulo}: </span>sin consigna
                      </span>
                    )}
                  </span>
                );
              })
            ) : (
              <span className="meta franjas-caja-sin-estado" data-sin-estado>
                Todavía no ha contestado.
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** La columna de una caja: su conexión, sus medidas frente a su consigna con la escala común y sus salidas. */
function ColumnaCaja({
  caja,
  indice,
  escalas,
}: {
  caja: CajaComparada;
  indice: number;
  escalas: EscalasComunes;
}) {
  const { estacion, conexion, vivo } = caja;
  const estado = vivo.estado;
  const fuera = estado ? fueraDeServicio(estado) : false;
  return (
    <Tarjeta
      como="li"
      data-caja-comparada={estacion.nombre}
      variante={conexion === "desconectada" ? "caducada" : "normal"}
      titulo={
        <>
          <MuestraTrazo className={`linea-comparar linea-${indice}`} />{" "}
          <Link href={`/estaciones/${estacion.id}`}>{estacion.nombre}</Link>
        </>
      }
      junto={
        <>
          {fuera ? <InsigniaFueraDeServicio /> : null}
          <EstadoConexion conexion={conexion} />
        </>
      }
      pie={
        <span className="enlaces-tarjeta">
          <Link href={`/estaciones/${estacion.id}`} className="enlace-panel">
            Panel →
          </Link>
          <Link href={`${rutaSeccion(estacion.id, "consignas")}#consignas`} className="enlace-panel">
            Cambiar sus consignas
          </Link>
        </span>
      }
    >
      <p className="meta solo-lector">Línea {TRAZOS[indice]} en las gráficas de la última hora.</p>
      {estado ? (
        <>
          {conexion === "desconectada" ? <p className="meta">Último estado conocido, ya no es actual:</p> : null}
          <MedidasPrincipales estado={estado} consignas={vivo.consignas} tamano="compacta" escalas={escalas} />
          <ListaSalidas estado={estado} consignas={vivo.consignas} />
        </>
      ) : (
        <p className="meta" data-sin-estado>
          Todavía no ha contestado: no hay nada que comparar de esta caja.
        </p>
      )}
    </Tarjeta>
  );
}

/** La gráfica de una magnitud con la última hora de todas las cajas, una línea por caja, en un mismo eje. */
export function GraficaUltimaHoraCajas({
  cajas,
  medida,
  desde_s,
  hasta_s,
  zona,
}: {
  cajas: readonly CajaComparada[];
  medida: (typeof MEDIDAS)[number];
  desde_s: number;
  hasta_s: number;
  zona: string;
}) {
  // Una caja que no mide esto no tiene línea; las demás conservan su trazo (`i`).
  const series = cajas
    .map((c, i) => ({ c, i, puntos: serieUltimaHora(c.historico ?? [], medida.magnitud, desde_s, hasta_s) }))
    .filter((s) => mide(s.c, medida.magnitud));
  const valores = series.flatMap((s) => s.puntos.flatMap((p) => (p.v === null ? [] : [p.v])));
  const conDatos = valores.length > 0;
  const y = escalaY(valores, medida.minimoRango);
  const geo = geometria();
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const fmt = (v: number | null) => (v === null ? "sin dato" : cifra(v, medida.decimales));
  const minutos = minutosConDato(series.map((s) => s.puntos));
  const valorEn = (s: (typeof series)[number], t: number) => s.puntos.find((p) => p.t === t)?.v ?? null;
  const id = `comparar-cajas-${medida.magnitud}`;
  const resumen = series.map((s) => {
    const nombre = `${s.c.estacion.nombre} (línea ${TRAZOS[s.i]})`;
    const con = s.puntos.flatMap((p) => (p.v === null ? [] : [p.v]));
    if (con.length === 0) return `${nombre}: sin datos en la última hora.`;
    const ultimo = con[con.length - 1];
    return `${nombre}: de ${fmt(Math.min(...con))} a ${fmt(Math.max(...con))} ${medida.unidad}, la última ${fmt(ultimo)} ${medida.unidad}.`;
  });
  const ticks = marcasX(desde_s, hasta_s, zona);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const px = escalaX(g, desde_s, hasta_s);
    const py = escalaVertical(g, y.min, y.max);
    const lectura: PuntoLectura[] = minutos.map((t) => ({
      x: redondear(px(t)),
      titulo: formatearFecha(t, "hora", zona),
      valores: series.flatMap((s) => {
        const v = valorEn(s, t);
        return v === null ? [] : [{ texto: `${s.c.estacion.nombre}: ${fmt(v)} ${medida.unidad}`, y: redondear(py(v)), clase: `linea-${s.i}` }];
      }),
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: Math.max(g.anchoArea / 60, 8) },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          <EjeX geo={g} marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((t) => ({ v: t, texto: etiquetaX(t, true, zona) }))} x={px} />
          {series.map((s) => (
            <g key={s.c.estacion.id} data-serie={s.c.estacion.nombre}>
              {/* Un minuto sin dato (más de dos seguidos) corta la línea. */}
              <SerieLinea
                tramos={tramos(s.puntos, CUBO_COMPARAR_S * 2)}
                x={px}
                y={py}
                className={`linea-comparar linea-${s.i}`}
                claseSuelto={`punto-comparar linea-${s.i}`}
                radio={2.5}
                datos={{ "data-trazo": s.i }}
              />
            </g>
          ))}
          {!conDatos ? <SinDatos geo={g}>Sin datos de ninguna caja en la última hora</SinDatos> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  return (
    <MarcoGrafica
      data-grafica-cajas={medida.magnitud}
      titulo={medida.titulo}
      meta={`última hora, en ${medida.unidad}`}
      antes={
        <Leyenda
          entradas={series.map((s) => ({
            clave: s.c.estacion.id,
            muestra: <MuestraTrazo className={`linea-comparar linea-${s.i}`} />,
            texto: `Línea ${TRAZOS[s.i]}: ${s.c.estacion.nombre}`,
          }))}
        />
      }
      geo={geo}
      svg={{
        "aria-describedby": `resumen-${id}`,
        "aria-label": conDatos ? `${medida.titulo} en la última hora, una línea por caja` : `${medida.titulo}: sin datos de ninguna caja en la última hora`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer ${medida.titulo} de cada caja` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <ul className="resumen-actividad" id={`resumen-${id}`}>
          {resumen.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      }
      tabla={
        minutos.length ? (
          <TablaGrafica
            resumen="Ver los datos en una tabla (cada minuto)"
            etiqueta={`Tabla de ${medida.titulo} de cada caja`}
            caption={
              <>
                {medida.titulo} de cada caja en la última hora, minuto a minuto, en {medida.unidad}.
              </>
            }
            columnas={["Hora", ...series.map((s) => s.c.estacion.nombre)]}
            filas={minutos.map((t) => ({ clave: t, cabecera: formatearFecha(t, "hora", zona), celdas: series.map((s) => fmt(valorEn(s, t))) }))}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}

/**
 * La comparación entera: el aviso si se pidió algo que no vale, las casillas para elegir (con
 * más cajas de las que caben de una vez), las columnas (o, con `columnas={false}`, la fila
 * compacta de franjas) y las gráficas de la última hora.
 */
export function ComparacionCajas({
  cajas,
  todas,
  eleccion,
  hasta_s,
  zona,
  columnas = true,
  filtroZona = null,
  elegir = true,
}: {
  /** Las elegidas, en orden. */
  cajas: readonly CajaComparada[];
  todas: readonly Pick<Estacion, "id" | "nombre">[];
  eleccion: EleccionCajas;
  hasta_s: number;
  zona: string;
  /**
   * `false` cuando la página ya enseña cada caja en su tarjeta (Estaciones con pocas cajas): sin
   * la columna de cada una, solo la fila compacta de franjas con la escala común.
   */
  columnas?: boolean;
  /** El `?zona=` con el que está filtrada la página, que las casillas conservan. */
  filtroZona?: string | null;
  /** `false` cuando se eligen en otro sitio de la página (la tabla de Estaciones): sin casillas aquí. */
  elegir?: boolean;
}) {
  const escalas = escalasComunes(cajas);
  const desde_s = hasta_s - PERIODO_COMPARAR_S;
  return (
    <>
      {eleccion.aviso ? (
        <Aviso tono="aviso" como="p" data-aviso-cajas>
          {eleccion.aviso}
        </Aviso>
      ) : null}
      {elegir && todas.length > MINIMO_CAJAS ? <ElegirCajas todas={todas} elegidas={eleccion.ids} filtroZona={filtroZona} /> : null}
      {columnas ? (
        <ul className="lista-limpia comparar-cajas" data-cajas={cajas.length}>
          {cajas.map((c, i) => (
            <ColumnaCaja key={c.estacion.id} caja={c} indice={i} escalas={escalas} />
          ))}
        </ul>
      ) : (
        <FranjasCajas cajas={cajas} escalas={escalas} />
      )}
      <div className="graficas graficas-cajas" data-graficas-cajas>
        {medidasComunes(cajas).map((m) => (
          <GraficaUltimaHoraCajas key={m.magnitud} cajas={cajas} medida={m} desde_s={desde_s} hasta_s={hasta_s} zona={zona} />
        ))}
      </div>
    </>
  );
}
