// Mapa de calor por día y hora (tipo «calor» del explorador, /graficas): una tabla con una
// fila por día y una columna por hora del reloj de la zona; cada celda es la media de esa
// hora. Se colorea por el valor (una escala de un solo tono en cinco pasos, `--calor-1` a
// `--calor-5`) o por dónde cae respecto a la consigna de esa hora. No depende solo del
// color: la leyenda dice a qué valores corresponde cada paso, fuera de consigna la celda
// lleva además una flecha (arriba o abajo), cada celda dice su valor al señalarla o
// enfocarla (`lectura-mapa.tsx`) y para el lector de pantalla es una tabla normal con sus
// cabeceras. Debajo, un resumen en texto y la misma tabla con las cifras a la vista.

import { sufijoUnidad } from "@/lib/magnitudes";
import { MAGNITUDES, type IdMagnitud } from "@/lib/explorador";
import {
  etiquetaDia,
  etiquetaHora,
  formatoNumero,
  pasoCalor,
  resumenMapa,
  textoCelda,
  type CeldaCalor,
  type EscalaCalor,
  type MapaCalor as DatosMapa,
} from "@/lib/patrones";
import { LecturaMapa } from "./lectura-mapa";
import { Plegable } from "./plegable";

interface Props {
  /** Único en la página: va en los `id` del resumen. */
  id: string;
  /** Título de la figura. */
  titulo: string;
  mapa: DatosMapa;
  /** La escala de color, común a los mapas de la misma magnitud. `null` sin datos. */
  escala: EscalaCalor | null;
  /** Qué se colorea. Sin consigna guardada (o en una magnitud que no la tiene) se colorea el valor. */
  color: "valor" | "consigna";
  zona: string;
}

const HORAS = Array.from({ length: 24 }, (_, h) => h);

const SIGNO = { encima: "▲", debajo: "▼", dentro: "" } as const;

/** Clase de color de una celda y el signo que lleva dentro. */
function aspecto(celda: CeldaCalor, escala: EscalaCalor | null, porConsigna: boolean): { clase: string; signo: string } {
  if (celda.estado === "no-existe") return { clase: "calor-no-existe", signo: "" };
  if (celda.estado === "sin-dato" || celda.v === null || !escala) return { clase: "calor-sin-dato", signo: "" };
  if (!porConsigna) return { clase: `calor-${pasoCalor(celda.v, escala)}`, signo: "" };
  if (celda.posicion === null) return { clase: "calor-sin-consigna", signo: "·" };
  return { clase: `calor-${celda.posicion}`, signo: SIGNO[celda.posicion] };
}

/** Si el mapa de una magnitud se puede colorear por consigna: la tiene y se guardó en alguna hora. */
export function coloreaPorConsigna(mapa: DatosMapa, color: "valor" | "consigna"): boolean {
  return color === "consigna" && mapa.conConsigna > 0;
}

export function MapaCalor({ id, titulo, mapa, escala, color, zona }: Props) {
  const mag = MAGNITUDES[mapa.magnitud as IdMagnitud];
  const porConsigna = coloreaPorConsigna(mapa, color);
  const resumen = resumenMapa(mapa);
  const valor = (v: number) => `${formatoNumero(v, mag.decimales)}${sufijoUnidad(mag.unidad)}`;
  const idResumen = `resumen-${id}`;
  const conDatos = mapa.conDato > 0 && escala !== null;
  const hayInexistentes = mapa.filas.some((f) => f.celdas.some((c) => c.estado === "no-existe"));
  const haySinDato = mapa.filas.some((f) => f.celdas.some((c) => c.estado === "sin-dato"));
  const haySinConsigna = porConsigna && mapa.conConsigna < mapa.conDato;
  const evaluadas = resumen.dentro + resumen.encima + resumen.debajo;
  const pct = (n: number) => formatoNumero((n / evaluadas) * 100, 0);

  return (
    <figure className="grafica mapa-de-calor" data-mapa-calor data-magnitud={mapa.magnitud} data-grafica={id} data-color={porConsigna ? "consigna" : "valor"}>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        <span className="meta">{mag.unidad}</span>
      </figcaption>
      {conDatos ? (
        <>
          <LecturaMapa ayuda="Señala o enfoca una celda para leer su valor; con las flechas del teclado se pasa de una a otra.">
            <div className="mapa-desplazable" role="region" aria-label={`Mapa de calor de ${titulo}`}>
              <table className="mapa-calor" aria-describedby={idResumen}>
                <caption className="solo-lector">
                  {titulo}: media de cada hora, un día por fila{mag.unidad ? `, en ${mag.unidad}` : ""}. Horas en la zona {zona}.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Día</th>
                    {HORAS.map((h) => (
                      <th key={h} scope="col">
                        <span aria-hidden="true">{String(h).padStart(2, "0")}</span>
                        <span className="solo-lector">{etiquetaHora(h)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {mapa.filas.map((f, i) => (
                    <tr key={f.dia}>
                      <th scope="row">{etiquetaDia(f)}</th>
                      {f.celdas.map((c) => {
                        const { clase, signo } = aspecto(c, escala, porConsigna);
                        const texto = textoCelda(f, c, mapa.magnitud);
                        // Una sola parada de tabulador: la primera celda (las flechas llevan a las demás).
                        const foco = i === 0 && c.hora === 0 ? 0 : -1;
                        return (
                          <td key={c.hora} className={clase} data-calor={clase.replace(/^calor-/, "")} data-celda={c.estado} title={texto} tabIndex={foco}>
                            {signo ? <span aria-hidden="true">{signo}</span> : null}
                            <span className="solo-lector">{texto.slice(texto.indexOf(": ") + 2)}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </LecturaMapa>
          <ul className="leyenda-calor" aria-label="Leyenda">
            {porConsigna ? (
              <>
                <li>
                  <span className="muestra-calor calor-dentro" data-calor="dentro" aria-hidden="true" /> dentro de la consigna
                </li>
                <li>
                  <span className="muestra-calor calor-encima" data-calor="encima" aria-hidden="true">
                    ▲
                  </span>{" "}
                  por encima
                </li>
                {mag.consigna.tipo === "banda" ? (
                  <li>
                    <span className="muestra-calor calor-debajo" data-calor="debajo" aria-hidden="true">
                      ▼
                    </span>{" "}
                    por debajo
                  </li>
                ) : null}
                {haySinConsigna ? (
                  <li>
                    <span className="muestra-calor calor-sin-consigna" data-calor="sin-consigna" aria-hidden="true">
                      ·
                    </span>{" "}
                    sin consigna guardada
                  </li>
                ) : null}
              </>
            ) : (
              escala.pasos.map((p, i) => (
                <li key={i}>
                  <span className={`muestra-calor calor-${i + 1}`} data-calor={i + 1} aria-hidden="true" /> {formatoNumero(p.desde, mag.decimales)}–
                  {formatoNumero(p.hasta, mag.decimales)} {mag.unidad}
                </li>
              ))
            )}
            {haySinDato ? (
              <li>
                <span className="muestra-calor calor-sin-dato" data-calor="sin-dato" aria-hidden="true" /> sin dato
              </li>
            ) : null}
            {hayInexistentes ? (
              <li>
                <span className="muestra-calor calor-no-existe" data-calor="no-existe" aria-hidden="true" /> hora que no existió (cambio de hora)
              </li>
            ) : null}
          </ul>
        </>
      ) : null}
      <p className="resumen-serie" id={idResumen}>
        {conDatos && resumen.horaMinima && resumen.horaMaxima ? (
          <>
            De media entre todos los días, la hora más baja es la de las {etiquetaHora(resumen.horaMinima.hora)} (
            {valor(resumen.horaMinima.media)}) y la más alta la de las {etiquetaHora(resumen.horaMaxima.hora)} (
            {valor(resumen.horaMaxima.media)}).
            {evaluadas > 0 ? (
              <>
                {" "}
                De las horas con consigna, el {pct(resumen.dentro)} % dentro, el {pct(resumen.encima)} % por encima
                {mag.consigna.tipo === "banda" ? ` y el ${pct(resumen.debajo)} % por debajo` : ""}.
                {resumen.horaPeor
                  ? ` La hora que más veces estuvo fuera: las ${etiquetaHora(resumen.horaPeor.hora)} (${resumen.horaPeor.fuera} de ${resumen.horaPeor.dias} días).`
                  : ""}
              </>
            ) : null}
            {color === "consigna" && !porConsigna
              ? mag.consigna.tipo === "ninguna"
                ? " Esta magnitud no tiene consigna: se colorea por su valor."
                : " No hay consigna guardada en este periodo: se colorea por su valor."
              : ""}
          </>
        ) : (
          "Sin datos en este periodo."
        )}
      </p>
      {conDatos ? (
        <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla (media de cada hora)">
          {/* Desplazable con el teclado: recibe el foco. */}
          <div className="tabla-desplazable tabla-mapa" tabIndex={0} role="region" aria-label={`Tabla de ${titulo}`}>
            <table>
              <caption>
                {titulo}: media de cada hora{mag.unidad ? `, en ${mag.unidad}` : ""}. Horas en la zona {zona}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Día</th>
                  {HORAS.map((h) => (
                    <th key={h} scope="col">
                      {etiquetaHora(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mapa.filas.map((f) => (
                  <tr key={f.dia}>
                    <th scope="row">{etiquetaDia(f)}</th>
                    {f.celdas.map((c) => (
                      <td key={c.hora}>
                        {c.estado === "no-existe" ? "no existió" : c.v === null ? "sin dato" : formatoNumero(c.v, mag.decimales)}
                        {porConsigna && c.posicion && c.posicion !== "dentro" ? ` ${SIGNO[c.posicion]}` : ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Media</th>
                  {mapa.mediasPorHora.map((m, h) => (
                    <td key={h}>{m === null ? "sin dato" : formatoNumero(m, mag.decimales)}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </Plegable>
      ) : null}
    </figure>
  );
}
