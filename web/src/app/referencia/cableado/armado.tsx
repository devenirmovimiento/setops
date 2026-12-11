// Lo que sale de una configuración de caja: la lista de materiales con el presupuesto de
// corriente, el esquema de conexión, la tabla de cables y los pasos de montaje. Lo pintan
// el configurador de /referencia/cableado y el «Armado» de cada estación
// (/estaciones/<id>/composicion/armado), con los mismos datos (src/lib/cableado/). Sin
// JavaScript; pensado también para imprimir (componentes/cableado.css, `@media print`).

import { COLORES_CABLE, NOTA_CRUCES, NOTA_SERIGRAFIA, esquemaSvgDe } from "@/lib/cableado/svg";
import { AVISO_PROPUESTA, tablaDe } from "@/lib/cableado/tabla";
import { esquemaDe, type Configuracion } from "@/lib/cableado/datos";
import { GRUPOS_MATERIAL, materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { amperios, textoCorriente, textoFuente } from "@/lib/cableado/corriente";
import { Seccion } from "@/app/componentes/compartidos";
import { Aviso } from "@/app/componentes/aviso";

const ORIGEN: Record<string, string> = {
  cargas_5v: "Fuente de 5 V",
  cargas_12v: "Fuente de 12 V",
  esp32: "USB del ESP32",
};

export function ResultadoArmado({
  configuracion,
  id,
  titulo,
  descripcion,
}: {
  configuracion: Configuracion;
  /** Prefijo de los `id` del SVG y de las anclas: único en la página. */
  id: string;
  /** Lo que se rotula en el dibujo: «Esquema de conexión de caja1». Se escapa. */
  titulo: string;
  /** La frase de qué es: va en la descripción del dibujo. */
  descripcion: string;
}) {
  const esquema = esquemaDe(configuracion);
  const filas = tablaDe(esquema);
  const materiales = materialesDe(configuracion, esquema);
  const pasos = pasosDe(configuracion, esquema);
  const { presupuesto } = materiales;
  const svg = esquemaSvgDe(esquema, {
    id,
    titulo,
    rotulo: titulo,
    descripcion: `${descripcion} Dibuja los ${esquema.conexiones.length} cables, cada uno con su código; lo mismo, en texto, está en la tabla «Conexiones» que sigue al esquema.`,
    notas: [AVISO_PROPUESTA, NOTA_SERIGRAFIA, NOTA_CRUCES],
  });

  return (
    <div className="armado" data-armado>
      <Seccion className="cableado" id={`${id}-materiales`} aria-labelledby={`${id}-materiales-titulo`} titulo="Lista de materiales" idTitulo={`${id}-materiales-titulo`}>
        <div className="conexiones" tabIndex={0} role="region" aria-label="Tabla de materiales, por grupos">
          <table data-materiales>
            <caption>
              Lo que hace falta para esta caja, por grupos. «Si no la trae»: solo si el módulo no la lleva ya.
            </caption>
            <thead>
              <tr>
                <th scope="col">Cantidad</th>
                <th scope="col">Pieza</th>
                <th scope="col">Para qué</th>
              </tr>
            </thead>
            {GRUPOS_MATERIAL.map((g) => {
              const suyas = materiales.lineas.filter((l) => l.grupo === g.id);
              if (suyas.length === 0) return null;
              return (
                <tbody key={g.id}>
                  <tr className="grupo-material">
                    <th scope="colgroup" colSpan={3}>
                      {g.titulo}
                    </th>
                  </tr>
                  {suyas.map((l) => (
                    <tr key={l.clave} data-material={l.clave}>
                      <td className="cantidad">{l.cantidad}</td>
                      <th scope="row">
                        {l.nombre}
                        {l.siNoLaTrae ? <span className="meta"> · si no la trae</span> : null}
                      </th>
                      <td>
                        {l.uso}
                        {l.nota ? <small className="nota-material">{l.nota}</small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>

        <h3>Presupuesto de corriente</h3>
        <p className="ayuda-seccion" data-ayuda-seccion>
          Valores típicos a medir con las piezas compradas. Fuente de las cargas de 5 V:{" "}
          <strong data-fuente-5v>{textoFuente(presupuesto.fuente5)}</strong>, con un fusible de{" "}
          {amperios(presupuesto.fuente5.recomendada_a)} A.
          {presupuesto.fuente12 ? (
            <>
              {" "}
              Fuente de 12 V: <strong data-fuente-12v>{textoFuente(presupuesto.fuente12)}</strong>.
            </>
          ) : null}
        </p>
        <div className="conexiones" tabIndex={0} role="region" aria-label="Tabla del presupuesto de corriente">
          <table data-presupuesto>
            <caption>Lo que gasta cada cosa encendida, y de dónde sale.</caption>
            <thead>
              <tr>
                <th scope="col">Qué</th>
                <th scope="col">De dónde</th>
                <th scope="col">Corriente</th>
              </tr>
            </thead>
            <tbody>
              {presupuesto.lineas.map((l) => (
                <tr key={l.clave}>
                  <th scope="row">
                    {l.nombre}
                    {l.nota ? <small className="nota-material">{l.nota}</small> : null}
                  </th>
                  <td>{ORIGEN[l.origen]}</td>
                  <td className="cantidad">{textoCorriente([l.min_ma, l.max_ma])}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Cargas de 5 V, todo a la vez</th>
                <td>Fuente de 5 V</td>
                <td className="cantidad">{textoCorriente(presupuesto.total5)}</td>
              </tr>
              {presupuesto.fuente12 ? (
                <tr>
                  <th scope="row">Cargas de 12 V, todo a la vez</th>
                  <td>Fuente de 12 V</td>
                  <td className="cantidad">{textoCorriente(presupuesto.total12)}</td>
                </tr>
              ) : null}
              <tr>
                <th scope="row">ESP32, sensores y relés</th>
                <td>USB del ESP32</td>
                <td className="cantidad">{textoCorriente(presupuesto.esp32)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Seccion>

      <Seccion className="cableado salto-impresion" id={`${id}-esquema`} aria-labelledby={`${id}-esquema-titulo`} titulo="Esquema de conexión" idTitulo={`${id}-esquema-titulo`}>
        {/* SVG generado por nuestro propio código; todo texto de fuera va escapado (svg.ts). */}
        <figure className="esquema" tabIndex={0} role="region" aria-label={titulo} dangerouslySetInnerHTML={{ __html: svg }} />
      </Seccion>

      <Seccion className="cableado" id={`${id}-conexiones`} aria-labelledby={`${id}-conexiones-titulo`} titulo="Conexiones" idTitulo={`${id}-conexiones-titulo`}>
        <div className="conexiones" tabIndex={0} role="region" aria-label="Conexiones, un cable por fila">
          <table data-conexiones>
            <caption>Un cable por fila, con el código que lleva en el esquema ({filas.length} cables).</caption>
            <thead>
              <tr>
                <th scope="col">De</th>
                <th scope="col">A</th>
                <th scope="col">Cable</th>
                <th scope="col">Nota</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.etiqueta}>
                  <td>{f.de}</td>
                  <td>{f.a}</td>
                  <td className="cable">
                    <span className="muestra" style={{ background: `var(${COLORES_CABLE[f.color][0]})` }} aria-hidden="true" />
                    {f.cable}
                  </td>
                  <td>{f.nota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>

      <Seccion className="cableado salto-impresion" id={`${id}-pasos`} aria-labelledby={`${id}-pasos-titulo`} titulo="Pasos de montaje" idTitulo={`${id}-pasos-titulo`}>
        <ol className="pasos-armado" data-pasos>
          {pasos.map((p) => (
            <li key={p.id} id={`${id}-paso-${p.id}`} data-paso={p.id}>
              <h3>{p.titulo}</h3>
              <ul>
                {p.texto.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
              {p.aviso ? <Aviso tono="aviso" como="p" className="aviso-paso">{p.aviso}</Aviso> : null}
              {p.cables.length > 0 ? (
                <p className="cables-paso">
                  Cables: <span className="codigos">{p.cables.join(", ")}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </Seccion>
    </div>
  );
}
