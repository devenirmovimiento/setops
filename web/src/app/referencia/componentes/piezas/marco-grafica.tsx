import { MarcoGrafica } from "@/app/componentes/marco-grafica";
import {
  BandaConsigna,
  Barras,
  EjeX,
  EjeY,
  ALTO_FRANJA,
  FranjasActuador,
  Leyenda,
  LineaBase,
  MarcasVerticales,
  MuestraColor,
  MuestraTrazo,
  SerieLinea,
  SinDatos,
  TablaGrafica,
  type PuntoConsigna,
} from "@/app/componentes/primitivas-grafica";
import {
  ALTO_GRAFICA,
  MARGENES,
  cifra,
  escalaVertical,
  escalaX,
  escalaY,
  etiquetaX,
  fechaHora,
  geometria,
  marcasX,
  redondear,
  tramos,
  tramosActividad,
} from "@/lib/grafica";
import { AHORA_S, CUBO_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Ejemplo, Pieza } from "../pieza";

const DESDE_S = AHORA_S - DIA_S;

/** Una serie con su consigna, una marca y la franja de un actuador, hecha a mano con las primitivas. */
function EjemploLinea() {
  const serie = PUNTOS.map((p) => ({ t: p.t, v: p.humedad_pct }));
  const consigna: PuntoConsigna[] = PUNTOS.map((p) => ({ t: p.t, v: 90, arriba: 93, abajo: 87 }));
  // El atomizador, encendido cuando la humedad baja de la consigna.
  const atomizador = tramosActividad(
    PUNTOS.map((p) => ({ t: p.t, f: p.humedad_pct === null ? null : p.humedad_pct < 88 ? 0.6 : 0 })),
    CUBO_S,
  );
  const franjas = [{ clave: "atomizador", nombre: "Atomizador A", texto: "Atomizador A: encendido cuando baja la humedad", tramos: atomizador }];
  const extra = franjas.length * ALTO_FRANJA;
  const geo = geometria({ alto: ALTO_GRAFICA + extra, margenes: { aba: MARGENES.aba + extra } });
  const y = escalaY([...serie.flatMap((p) => (p.v === null ? [] : [p.v])), 87, 93], 10);
  const px = escalaX(geo, DESDE_S, AHORA_S);
  const py = escalaVertical(geo, y.min, y.max);
  const xc = (t: number) => px(t + CUBO_S / 2);
  const marca = { t: DESDE_S + DIA_S / 2, x: px(DESDE_S + DIA_S / 2), tipo: "fase" as const, texto: `Fase: fructificación, ${fechaHora(DESDE_S + DIA_S / 2, ZONA)}` };
  const conDato = serie.filter((p): p is { t: number; v: number } => p.v !== null);
  return (
    <MarcoGrafica
      className="hr"
      data-ejemplo-marco="linea"
      titulo="Humedad relativa"
      meta="%"
      geo={geo}
      svg={{ "aria-label": "Humedad relativa: ejemplo con banda de consigna, una marca y la franja del atomizador", "aria-describedby": "resumen-ejemplo-marco" }}
      lectura={{
        puntos: conDato.map((p) => ({ x: redondear(xc(p.t)), titulo: fechaHora(p.t, ZONA), valores: [{ texto: `${cifra(p.v, 1)} %`, y: redondear(py(p.v)) }] })),
        distanciaMax: (CUBO_S / DIA_S) * geo.anchoArea,
        nombre: "Leer los valores del ejemplo de humedad",
        inicio: "ultimo",
        marcas: [{ x: redondear(marca.x), texto: marca.texto }],
      }}
      despues={
        <>
          <Leyenda
            entradas={[
              { clave: "serie", muestra: <MuestraTrazo className="serie" />, texto: "Humedad medida" },
              { clave: "banda", muestra: <MuestraColor className="banda" />, texto: "Banda de consigna" },
            ]}
          />
          <p className="resumen-serie" id="resumen-ejemplo-marco">
            Ejemplo: la humedad oscila alrededor del 90 % y la consigna es 90 ± 3 %.
          </p>
        </>
      }
      tabla={
        <TablaGrafica
          resumen="Ver los datos en una tabla (cada 15 min)"
          etiqueta="Tabla del ejemplo de humedad"
          caption="Humedad relativa del ejemplo, en %."
          columnas={["Hora", "Humedad (%)"]}
          filas={serie.slice(0, 8).map((p) => ({ clave: p.t, cabecera: fechaHora(p.t, ZONA), celdas: [p.v === null ? "sin dato" : cifra(p.v, 1)] }))}
        />
      }
    >
      <EjeY geo={geo} marcas={y.marcas} y={py} />
      <EjeX geo={geo} marcas={marcasX(DESDE_S, AHORA_S, ZONA).map((t) => ({ v: t, texto: etiquetaX(t, true, ZONA) }))} x={px} />
      <BandaConsigna tramos={tramos(consigna, CUBO_S * 3)} tipo="banda" cubo_s={CUBO_S} hasta_s={AHORA_S} x={px} y={py} />
      <SerieLinea tramos={tramos(serie, CUBO_S * 3)} x={xc} y={py} className="serie" />
      <MarcasVerticales geo={geo} marcas={[marca]} />
      <FranjasActuador geo={geo} franjas={franjas} x={px} desde_s={DESDE_S} hasta_s={AHORA_S} />
    </MarcoGrafica>
  );
}

/** Barras de una categoría cada una, con la línea de base y la lectura por barra. */
function EjemploBarras() {
  const datos = [
    { nombre: "Lunes", g: 120 },
    { nombre: "Martes", g: 0 },
    { nombre: "Miércoles", g: 340 },
    { nombre: "Jueves", g: 210 },
  ];
  const geo = geometria({ alto: 180 });
  const max = 400;
  const paso = geo.anchoArea / datos.length;
  const py = escalaVertical(geo, 0, max);
  const centro = (i: number) => geo.x0 + i * paso + paso / 2;
  return (
    <MarcoGrafica
      className="grafica-barras"
      data-ejemplo-marco="barras"
      titulo="Cosecha por día"
      meta="g"
      geo={geo}
      svg={{ "aria-label": "Cosecha por día: una barra por día", "aria-describedby": "resumen-ejemplo-barras" }}
      lectura={{
        puntos: datos.map((d, i) => ({ x: redondear(centro(i)), titulo: d.nombre, valores: [{ texto: `${d.g} g`, y: redondear(py(d.g)) }] })),
        distanciaMax: paso / 2,
        nombre: "Leer la cosecha de cada día del ejemplo",
      }}
      despues={
        <p className="resumen-serie" id="resumen-ejemplo-barras">
          670 g en cuatro días; el que más, el miércoles (340 g).
        </p>
      }
    >
      <EjeY geo={geo} marcas={[0, 200, 400]} y={py} />
      <Barras
        className="barra-dia"
        barras={datos.flatMap((d, i) =>
          d.g > 0 ? [{ clave: d.nombre, x: geo.x0 + i * paso + 4, y: py(d.g), ancho: paso - 8, alto: geo.y1 - py(d.g), titulo: `${d.nombre}: ${d.g} g` }] : [],
        )}
      />
      <EjeX geo={geo} rejilla={false} marcas={datos.map((d, i) => ({ v: i, texto: d.nombre }))} x={centro} />
      <LineaBase geo={geo} className="base-barras" />
    </MarcoGrafica>
  );
}

/** Sin datos: el marco, los ejes vacíos y el aviso en el centro. */
function EjemploSinDatos() {
  const geo = geometria({ alto: 160 });
  const py = escalaVertical(geo, 0, 1);
  return (
    <MarcoGrafica
      className="temp"
      data-ejemplo-marco="sin-datos"
      titulo="Temperatura"
      meta="°C"
      geo={geo}
      svg={{ "aria-label": "Temperatura: sin datos en este periodo" }}
      lectura={{ puntos: [], nombre: "Leer los valores del ejemplo sin datos" }}
    >
      <EjeY geo={geo} marcas={[0, 1]} y={py} />
      <SinDatos geo={geo} />
    </MarcoGrafica>
  );
}

export function CatalogoMarcoGrafica() {
  return (
    <Pieza
      id="marco-grafica"
      origen={
        <>
          <code>MarcoGrafica</code> (<code>marco-grafica.tsx</code>) es lo común a todas las gráficas: la figura con su
          título, el SVG con su texto alternativo, el resumen, la tabla de datos y la lectura con el puntero, el dedo o
          el teclado (<code>lectura-grafica.tsx</code>; Tab llega a la gráfica y las flechas pasan de un punto a otro).
          Dentro van las primitivas de <code>primitivas-grafica.tsx</code> (<code>EjeY</code>, <code>EjeX</code>,{" "}
          <code>SerieLinea</code>, <code>BandaConsigna</code>, <code>BandaExtremos</code> (la banda mín–máx de una
          serie, en el explorador), <code>Barras</code>, <code>FranjasActuador</code> (con el nombre entero de cada
          salida encima),{" "}
          <code>MarcasVerticales</code>, <code>Leyenda</code>, <code>TablaGrafica</code>…) con la geometría de{" "}
          <code>src/lib/grafica.ts</code> (<code>geometria()</code>, <code>escalaX()</code>,{" "}
          <code>escalaVertical()</code>). El color de cada serie es <code>--serie</code>, que pone la clase de la
          magnitud o la de su categoría. Con <code>cursor</code> en la lectura, las gráficas apiladas de un mismo grupo
          marcan el instante que se lee en cualquiera de ellas. Sin JavaScript todo se ve igual; solo falta la lectura.
        </>
      }
    >
      <div className="graficas">
        <Ejemplo nombre="Línea con consigna, marca y franja de actuador">
          <EjemploLinea />
        </Ejemplo>
        <Ejemplo nombre="Barras">
          <EjemploBarras />
        </Ejemplo>
        <Ejemplo nombre="Sin datos">
          <EjemploSinDatos />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
