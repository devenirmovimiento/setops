// Las dos vistas de patrones del explorador (/graficas?tipo=calor y ?tipo=distribucion): el
// mapa de calor por día y hora y la distribución de cada magnitud. La página (page.tsx) pone
// el formulario, que es el mismo que el de las líneas; aquí va lo que se dibuja debajo.

import Link from "@/app/componentes/enlace";
import { MAGNITUDES, enlaceExplorador } from "@/lib/explorador";
import { duracion } from "@/lib/duracion";
import { fechaHora } from "@/lib/grafica";
import { formatoNumero, textoPorcentaje } from "@/lib/patrones";
import type { DatosPatrones, PatronMagnitud } from "@/lib/patrones-datos";
import { Vacio } from "../componentes/compartidos";
import { GraficaDistribucion } from "../componentes/grafica-distribucion";
import { MapaCalor } from "../componentes/mapa-calor";

export function SeccionPatrones({ datos, zona }: { datos: DatosPatrones; zona: string }) {
  const { estado, visible, cultivo } = datos;
  if (!datos.hayCajas) {
    return (
      <section>
        <Vacio>No hay nada que enseñar con lo elegido.</Vacio>
      </section>
    );
  }
  const calor = estado.tipo === "calor";
  const acercado = estado.zoom !== null;
  return (
    <section id="graficas" className="explorador patrones" data-tipo={estado.tipo} data-desde={visible.desde_s} data-hasta={visible.hasta_s}>
      <div className="titulo-seccion">
        <h2>
          {cultivo ? `«${cultivo.nombre}»: ` : ""}del {fechaHora(visible.desde_s, zona)} al {fechaHora(visible.hasta_s, zona)}
        </h2>
        <nav className="rangos" aria-label="Otras vistas de este periodo">
          {calor ? (
            <>
              <Link href={enlaceExplorador(estado, { color: "valor" })} scroll={false} aria-current={estado.color === "valor" ? "page" : undefined}>
                Color por valor
              </Link>
              <Link
                href={enlaceExplorador(estado, { color: "consigna" })}
                scroll={false}
                aria-current={estado.color === "consigna" ? "page" : undefined}
              >
                Color por consigna
              </Link>
            </>
          ) : null}
          <Link href={enlaceExplorador(estado, { tipo: calor ? "distribucion" : "calor" })} scroll={false}>
            {calor ? "Ver la distribución" : "Ver el mapa de calor"}
          </Link>
          <Link href={enlaceExplorador(estado, { tipo: "lineas" })} scroll={false}>
            Ver las líneas
          </Link>
          {acercado ? (
            <Link href={enlaceExplorador(estado, { zoom: null })} scroll={false}>
              Ver todo el periodo
            </Link>
          ) : null}
        </nav>
      </div>
      <p className="meta">
        {calor ? (
          <>
            Cada fila es un día y cada columna una hora del reloj: la celda es la media de esa hora. Sirve para ver lo que
            se repite a la misma hora (que la caja se seque a media tarde, por ejemplo).{" "}
            {estado.color === "consigna"
              ? "El color dice si esa hora estuvo dentro de la consigna que había puesta; fuera de ella, la celda lleva además una flecha hacia arriba o hacia abajo."
              : "Cuanto más alto el valor, más intenso el color (la leyenda de cada mapa dice a qué valores corresponde cada paso)."}{" "}
            Los días de cambio de hora tienen una hora que no existió o una repetida.
          </>
        ) : (
          <>
            Cada barra es la parte del tiempo que la magnitud pasó en ese intervalo de valores.{" "}
            {cultivo
              ? "Hay un histograma por fase del cultivo, con los mismos ejes para compararlos."
              : "Los histogramas de la misma magnitud comparten ejes, para comparar las cajas."}{" "}
            Los porcentajes de consigna usan la que había guardada en cada minuto.
          </>
        )}{" "}
        Horas en la zona {zona}.
      </p>

      {datos.magnitudes.map((m) => (calor ? <Mapas key={m.magnitud} m={m} datos={datos} zona={zona} /> : <Distribuciones key={m.magnitud} m={m} zona={zona} />))}
    </section>
  );
}

function Mapas({ m, datos, zona }: { m: PatronMagnitud; datos: DatosPatrones; zona: string }) {
  const titulo = MAGNITUDES[m.magnitud].titulo;
  return (
    <div className="graficas-explorador" data-patron={m.magnitud}>
      {m.mapas.map((s) => (
        <MapaCalor
          key={s.id}
          id={s.id}
          titulo={`${titulo} · ${s.nombre}`}
          mapa={s.mapa}
          escala={m.escala}
          color={datos.estado.color}
          zona={zona}
        />
      ))}
    </div>
  );
}

function Distribuciones({ m, zona }: { m: PatronMagnitud; zona: string }) {
  const mag = MAGNITUDES[m.magnitud];
  const valor = (v: number | null) => (v === null ? "sin dato" : formatoNumero(v, mag.decimales));
  const conConsigna = mag.consigna.tipo !== "ninguna";
  const conBanda = mag.consigna.tipo === "banda";
  return (
    <div className="graficas-explorador" data-patron={m.magnitud}>
      {m.distribuciones.length > 1 ? (
        <div className="comparar-distribuciones">
          <h3>{mag.titulo}: comparación</h3>
          <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Comparación de ${mag.titulo}`}>
            <table>
              <caption className="solo-lector">
                {mag.titulo}: tiempo respecto a la consigna, mediana y percentiles de cada histograma, en {mag.unidad}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">De qué</th>
                  {conConsigna ? <th scope="col">Dentro de consigna</th> : null}
                  {conConsigna ? <th scope="col">Por encima</th> : null}
                  {conBanda ? <th scope="col">Por debajo</th> : null}
                  <th scope="col">Percentil 5 ({mag.unidad})</th>
                  <th scope="col">Mediana ({mag.unidad})</th>
                  <th scope="col">Percentil 95 ({mag.unidad})</th>
                  <th scope="col">Tiempo con dato</th>
                </tr>
              </thead>
              <tbody>
                {m.distribuciones.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">
                      {d.nombre}
                      <span className="desde">
                        del {fechaHora(d.ventana.desde_s, zona)} al {fechaHora(d.ventana.hasta_s, zona)}
                      </span>
                    </th>
                    {conConsigna ? <td>{textoPorcentaje(d.cifras.dentro_pct)}</td> : null}
                    {conConsigna ? <td>{textoPorcentaje(d.cifras.encima_pct)}</td> : null}
                    {conBanda ? <td>{textoPorcentaje(d.cifras.debajo_pct)}</td> : null}
                    <td>{valor(d.cifras.p5)}</td>
                    <td>{valor(d.cifras.mediana)}</td>
                    <td>{valor(d.cifras.p95)}</td>
                    <td>{d.cifras.minutos > 0 ? duracion(d.cifras.minutos * 60) : "sin dato"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {m.distribuciones.map((d) => (
        <GraficaDistribucion
          key={d.id}
          id={d.id}
          titulo={`${mag.titulo} · ${d.nombre}`}
          magnitud={m.magnitud}
          cifras={d.cifras}
          barras={d.barras}
          intervalos={m.intervalos}
          barraMaxima={m.barraMaxima}
          franja={d.franja}
          variasConsignas={d.variasConsignas}
          recortado={d.recortado}
        />
      ))}
    </div>
  );
}
