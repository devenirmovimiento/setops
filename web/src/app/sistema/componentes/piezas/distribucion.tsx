import { GraficaDistribucion } from "@/app/componentes/grafica-distribucion";
import { distribucion, histograma, intervalosPara, type Muestra } from "@/lib/patrones";
import { Pieza } from "../pieza";

/** Minutos en cada valor de humedad, para el histograma. */
const MUESTRAS: Muestra[] = Array.from({ length: 60 }, (_, i) => {
  const v = 84 + i * 0.2;
  return { v, n: Math.round(400 * Math.exp(-(((v - 90.5) / 2.2) ** 2))) + (i < 8 ? 40 : 0), posicion: v < 87 ? "debajo" : v > 93 ? "encima" : "dentro" };
});

const INTERVALOS = intervalosPara(84, 95.8, 1);

const BARRAS = histograma(MUESTRAS, INTERVALOS);

export function CatalogoDistribucion() {
  return (
    <Pieza
      id="distribucion"
      origen={
        <>
          <code>GraficaDistribucion</code> (<code>grafica-distribucion.tsx</code>): el histograma de una magnitud, con
          la franja de la consigna de fondo y la mediana y los percentiles 5 y 95 rotulados. Los intervalos y la
          altura vienen de fuera, para comparar varios barra a barra. Debajo, el tiempo dentro, por encima y por
          debajo de la consigna en una frase, y la tabla de los intervalos.
        </>
      }
    >
      <div className="graficas-explorador">
        <GraficaDistribucion
          id="ejemplo-distribucion"
          titulo="Humedad relativa · caja1"
          magnitud="humedad"
          cifras={distribucion(MUESTRAS)}
          barras={BARRAS}
          intervalos={INTERVALOS}
          barraMaxima={Math.max(...BARRAS)}
          franja={{ tipo: "banda", abajo: 87, arriba: 93 }}
        />
      </div>
    </Pieza>
  );
}
