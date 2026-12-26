// Bloque «Esquema de conexión» de la ficha de una placa (/placas/<id>): el esquema de ESA
// estación, dibujado de su configuración por el generador de src/lib/cableado/ y con el
// estado en vivo encima, las discrepancias entre lo configurado y lo detectado y la tabla de
// conexiones, que es la alternativa en texto del dibujo. Qué se dibuja y qué no cuadra lo
// decide src/lib/esquema-placa.ts. Estilos en src/app/estilos/paginas/cableado.css.

import Link from "@/app/componentes/enlace";
import { Ayuda, NoDisponible, Seccion } from "@/app/componentes/compartidos";
import { COLORES_CABLE, idCable } from "@/lib/cableado/svg";
import type { FilaConexion } from "@/lib/cableado/tabla";
import { discrepancias, esquemaDePlaca, idEsquema, salidasSinDibujar, svgDePlaca, type Discrepancia } from "@/lib/esquema-placa";
import type { DatosPlaca } from "@/lib/placas";
import type { Vista } from "@/lib/vista";
import { EsquemaEnlazado } from "./esquema-enlazado";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";
import { formatoFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";

/** Ruta del SVG de la estación, para abrirlo solo o descargarlo. */
export function rutaSvgPlaca(estacionId: number, descargar = false): string {
  return `/placas/${estacionId}/esquema.svg${descargar ? "?descargar=1" : ""}`;
}

/** Lo que no cuadra, encima del dibujo; cada cosa con dónde mirar. */
function Discrepancias({ lista }: { lista: readonly Discrepancia[] }) {
  if (lista.length === 0) return null;
  return (
    <div data-discrepancias>
      <h3>Lo configurado y lo detectado no cuadran</h3>
      <ListaAvisos className="discrepancias">
        {lista.map((d) => (
          <Aviso key={d.clave} como="li" tono="peligro" data-discrepancia={d.clave} data-componente={d.componente}>
            {d.mensaje}{" "}
            <span className="mirar">
              Mira{" "}
              {d.mirar.map((m, i) => (
                <span key={m.href}>
                  {i > 0 ? " y " : ""}
                  <Link href={m.href}>{m.texto}</Link>
                </span>
              ))}
              .
            </span>
          </Aviso>
        ))}
      </ListaAvisos>
    </div>
  );
}

function TablaConexiones({ filas, idSvg }: { filas: readonly FilaConexion[]; idSvg: string }) {
  return (
    <div className="conexiones" tabIndex={0} role="region" aria-label="Conexiones de la estación">
      <table data-conexiones id={`${idSvg}-tabla`}>
        <caption>
          Un cable por fila, con el código que lleva en el esquema ({filas.length} cables). El código de cada fila
          lleva a su cable en el dibujo.
        </caption>
        <thead>
          <tr>
            <th scope="col">Cable</th>
            <th scope="col">De</th>
            <th scope="col">A</th>
            <th scope="col">Nota</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.etiqueta} data-cable={f.etiqueta} data-de={f.deComponente} data-a={f.aComponente}>
              <th scope="row" className="cable">
                <span className="muestra" style={{ background: `var(${COLORES_CABLE[f.color][0]})` }} aria-hidden="true" />
                <a href={`#${idCable(idSvg, f.indice)}`} title="Ver este cable en el esquema">
                  {f.cable}
                </a>
              </th>
              <td>{f.de}</td>
              <td>{f.a}</td>
              <td>{f.nota}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Bloque «Esquema de conexión». Sin ficha ni estado no dibuja nada inventado: lo dice y
 * enlaza al esquema genérico de /referencia/cableado.
 */
export function BloqueEsquema({ datos, vista, zona }: { datos: DatosPlaca; vista: Vista; zona: string }) {
  const { estacion } = datos;
  const dibujo = esquemaDePlaca(datos);
  const idSvg = idEsquema(estacion.id);
  const hora = formatoFecha("horaSegundos", zona).format(new Date(datos.ahora));
  const sinDibujar = salidasSinDibujar(datos);
  return (
    <Seccion
      id="esquema"
      titulo="Esquema de conexión"
      className="bloque-placa cableado"
      acciones={
        dibujo ? (
          <span className="fila hueco-2 acciones-esquema">
            <a href={conRutaBase(rutaSvgPlaca(estacion.id, true))} download data-descargar-esquema>
              Descargar el SVG
            </a>
            <a href={conRutaBase(rutaSvgPlaca(estacion.id))} data-abrir-esquema>
              Abrirlo solo, para imprimirlo
            </a>
          </span>
        ) : undefined
      }
      ayuda={
        <Ayuda larga vista={vista}>
          El cableado de esta estación tal como está montada: solo las salidas y los sensores que tiene, cada salida
          con su pin y con lo que la conmuta (un MOSFET, un módulo de relé o un SSR, según lo declarado en
          «Qué conmuta cada salida»). Encima va lo que hace ahora cada cosa.
          Señala un cable o un componente y se resalta su fila en la tabla de debajo, y al revés; con el teclado,
          entra en el dibujo y recórrelo con las flechas (Intro lleva a la fila; Escape lo suelta). El archivo que se
          descarga lleva el cableado, sin el estado.
        </Ayuda>
      }
    >
      {!dibujo ? (
        <NoDisponible data-sin-esquema>
          La web todavía no sabe cómo está montada esta estación (no tiene ni su ficha ni un estado suyo), así que no
          puede dibujar su esquema. Mientras tanto, el <Link href="/referencia/cableado">esquema genérico de una caja</Link>.
        </NoDisponible>
      ) : (
        <>
          <Discrepancias lista={discrepancias(datos)} />
          {dibujo.supuestos.length > 0 ? (
            <NoDisponible data-supuestos>
              {datos.placa.ficha
                ? "Lo que el esquema supone: "
                : "Sin la ficha de la placa, el esquema sale de su último estado: "}
              {dibujo.supuestos.join("; ")}.
            </NoDisponible>
          ) : null}
          {dibujo.pinesPropios.length > 0 ? (
            <p className="meta" data-pines-propios>
              Pines que no son los de fábrica: {dibujo.pinesPropios.join(", ")}.
            </p>
          ) : null}
          {sinDibujar.length > 0 ? (
            <p className="meta" data-sin-dibujar>
              No se dibuja {sinDibujar.join(", ")}: aquí van solo las cuatro salidas de siempre. El de las añadidas, en «Armado».
            </p>
          ) : null}
          <EsquemaEnlazado
            esquema={
              // SVG generado por nuestro código; el nombre de la estación y lo que llega de la
              // placa van escapados (src/lib/cableado/svg.ts).
              <figure
                className="esquema"
                tabIndex={0}
                role="group"
                aria-label={`Esquema de conexión de ${estacion.nombre}. Con las flechas se recorren sus componentes y sus cables.`}
                data-esquema-teclado
                data-esquema-de={estacion.nombre}
                dangerouslySetInnerHTML={{ __html: svgDePlaca(datos, dibujo.esquema, { enVivo: true, hora }) }}
              />
            }
            tabla={
              <>
                <h3 id="conexiones">Conexiones</h3>
                <TablaConexiones filas={dibujo.filas} idSvg={idSvg} />
              </>
            }
          />
          <p className="meta">
            El mismo esquema para una caja cualquiera, por variantes, está en <Link href="/referencia/cableado">Cableado</Link>.
          </p>
        </>
      )}
    </Seccion>
  );
}
