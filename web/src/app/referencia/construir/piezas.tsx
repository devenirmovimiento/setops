// Las piezas de la guía de construcción (guia.mdx) que no se escriben a mano: la lista de
// materiales, el esquema, la tabla de cables y los pasos de cableado salen del mismo generador
// que el configurador de /referencia/cableado (src/lib/cableado/), con la caja del proyecto
// (calentador y relés KY-019 en las cuatro salidas). Los GPIO son los de `GPIO` en
// src/lib/cableado/datos.ts, que tests/cableado.test.ts compara con firmware/include/config.h:
// así el diagrama de la guía no puede decir otros pines que docs/hardware.md y el firmware.
// El plano de perforado sí es un dibujo fijo (no depende de la composición).
// Las que llevan `lado-guia` van al lado del texto en pantallas anchas (estilos/paginas/construir.css).

import Link from "@/app/componentes/enlace";
import { Aviso } from "@/app/componentes/aviso";
import { Plegable } from "@/app/componentes/plegable";
import { configuracionDe, datosVariante, esquemaDe, GPIO, I2C, type VariantePlantas } from "@/lib/cableado/datos";
import { GRUPOS_MATERIAL, materialesDe, type Materiales } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { amperios, textoFuente } from "@/lib/cableado/corriente";
import { COLORES_CABLE, NOTA_CRUCES, NOTA_SERIGRAFIA, esquemaSvgDe } from "@/lib/cableado/svg";
import { AVISO_PROPUESTA, tablaDe } from "@/lib/cableado/tabla";

/** La caja que se construye en la guía: la de las cajas del proyecto. */
export const VARIANTE_GUIA = "con-reles-ky019" as const;
/** El configurador con esa caja ya elegida, para cambiar piezas. */
export const HREF_CONFIGURADOR = `/referencia/cableado?preajuste=${VARIANTE_GUIA}`;

const configuracion = configuracionDe(VARIANTE_GUIA);
const esquema = esquemaDe(configuracion);

/** Los pasos del cableado en sí; flashear, probar y cerrar van en sus propios pasos de la guía. */
const GRUPOS_CABLEADO = new Set(["preparar", "alimentacion", "sensores", "salidas", "protecciones"]);

/** Una lista de materiales por grupos. `caja`: de qué caja es, como sigue a «Electrónica de». */
function TablaMateriales({ lineas, caja, variante }: { lineas: Materiales["lineas"]; caja: string; variante: string }) {
  return (
    <div className="conexiones" tabIndex={0} role="region" aria-label={`Electrónica de ${caja}`}>
      <table data-materiales-guia={variante}>
        <caption>Electrónica de {caja}. «Si no la trae»: solo si el módulo no la lleva ya.</caption>
        <thead>
          <tr>
            <th scope="col">Cantidad</th>
            <th scope="col">Pieza</th>
            <th scope="col">Para qué</th>
          </tr>
        </thead>
        {GRUPOS_MATERIAL.map((g) => {
          const suyas = lineas.filter((l) => l.grupo === g.id);
          if (suyas.length === 0) return null;
          return (
            <tbody key={g.id}>
              <tr className="grupo-material">
                <th scope="colgroup" colSpan={3}>
                  {g.titulo}
                </th>
              </tr>
              {suyas.map((l) => (
                <tr key={l.clave}>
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
  );
}

/** La lista de la electrónica de la caja de setas, por grupos, con la fuente recomendada. */
export function MaterialesElectronica() {
  const { lineas, presupuesto } = materialesDe(configuracion, esquema);
  return (
    <>
      <TablaMateriales lineas={lineas} caja="una caja con calentador y relés KY-019" variante={VARIANTE_GUIA} />
      <p>
        Fuente de las cargas: <strong>{textoFuente(presupuesto.fuente5)}</strong>, con un fusible de{" "}
        {amperios(presupuesto.fuente5.recomendada_a)} A. Los consumos son típicos y hay que medirlos con las piezas
        compradas (el presupuesto completo, en el <Link href={HREF_CONFIGURADOR}>configurador</Link>).
      </p>
    </>
  );
}

/**
 * La electrónica de una de las cajas de plantas: su lista, su esquema (plegados, para que la guía
 * no se haga interminable) y el enlace al configurador, que da además sus cables y sus pasos.
 */
export function VarianteCaja({ variante }: { variante: VariantePlantas }) {
  const datos = datosVariante(variante);
  const conf = configuracionDe(variante);
  const e = esquemaDe(conf);
  const { lineas, presupuesto } = materialesDe(conf, e);
  const titulo = `Esquema de conexión: ${datos.titulo}`;
  const svg = esquemaSvgDe(e, {
    id: `guia-${variante}`,
    titulo,
    rotulo: titulo,
    descripcion: datos.descripcion,
    notas: [AVISO_PROPUESTA, NOTA_SERIGRAFIA, NOTA_CRUCES],
  });
  const fuentes = [
    `de 5 V, ${textoFuente(presupuesto.fuente5)}`,
    ...(presupuesto.fuente12 ? [`de 12 V, ${textoFuente(presupuesto.fuente12)}`] : []),
  ];
  return (
    <div className="pila hueco-3" data-variante-guia={variante}>
      <Plegable resumen={`Electrónica: ${datos.titulo}`}>
        <TablaMateriales lineas={lineas} caja={datos.titulo} variante={variante} />
      </Plegable>
      <Plegable resumen={titulo}>
        {/* SVG generado por nuestro propio código, como el de `EsquemaCableado`. */}
        <figure className="esquema" data-esquema-variante={variante} tabIndex={0} role="region" aria-label={titulo} dangerouslySetInnerHTML={{ __html: svg }} />
      </Plegable>
      <p>
        Fuentes de las cargas: <strong>{fuentes.join("; ")}</strong>. Los cables uno a uno, los pasos de montaje y otras piezas, en el{" "}
        <Link href={`/referencia/cableado?preajuste=${variante}`}>configurador con esta caja</Link>.
      </p>
    </div>
  );
}

/** Los pines de fábrica, de los mismos datos que el esquema. */
export function TablaPines() {
  const filas: [string, string][] = [
    ["I²C SDA (SHT45 y SCD40)", String(GPIO.PIN_I2C_SDA)],
    ["I²C SCL (SHT45 y SCD40)", String(GPIO.PIN_I2C_SCL)],
    ["Atomizador A", String(GPIO.PIN_ATOMIZADOR_A)],
    ["Atomizador B", String(GPIO.PIN_ATOMIZADOR_B)],
    ["Ventilador", String(GPIO.PIN_VENTILADOR)],
    ["Calentador", String(GPIO.PIN_CALENTADOR)],
    ["Sensor de nivel del depósito (opcional)", String(GPIO.PIN_NIVEL_DEPOSITO)],
    ["Sonda del sustrato DS18B20 (opcional)", String(GPIO.PIN_SONDA_SUSTRATO)],
    ["Botón BOOT de la placa (portal de configuración)", String(GPIO.PIN_BOTON_PORTAL)],
  ];
  const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;
  return (
    <div className="conexiones lado-guia" data-lado tabIndex={0} role="region" aria-label="Pines de fábrica del ESP32">
      <table data-pines-guia>
        <caption>
          Pines de fábrica del ESP32. Direcciones I²C: SHT45 en {hex(I2C.sht45)}, SCD40 en {hex(I2C.scd40)}.
        </caption>
        <thead>
          <tr>
            <th scope="col">Señal</th>
            <th scope="col">GPIO</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(([senal, gpio]) => (
            <tr key={senal} data-pin={gpio}>
              <th scope="row">{senal}</th>
              <td className="cantidad">{gpio}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** El esquema de conexión de la caja de la guía, el mismo SVG que el del configurador. */
export function EsquemaCableado() {
  const titulo = `Esquema de conexión: ${datosVariante(VARIANTE_GUIA).titulo}`;
  const svg = esquemaSvgDe(esquema, {
    id: "guia",
    titulo,
    rotulo: titulo,
    descripcion: `${datosVariante(VARIANTE_GUIA).descripcion} Dibuja los ${esquema.conexiones.length} cables, cada uno con su código; lo mismo, en texto, está en la tabla de conexiones que sigue al esquema.`,
    notas: [AVISO_PROPUESTA, NOTA_SERIGRAFIA, NOTA_CRUCES],
  });
  // SVG generado por nuestro propio código; todo texto de fuera va escapado (svg.ts).
  // Se desplaza en horizontal en pantallas estrechas: con foco de teclado para poder hacerlo sin ratón.
  return <figure className="esquema lado-guia lado-amplio" data-lado data-esquema-guia tabIndex={0} role="region" aria-label={titulo} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Un cable por fila, con el código que lleva en el esquema. */
export function ConexionesCableado() {
  const filas = tablaDe(esquema);
  return (
    <div className="conexiones lado-guia lado-amplio" data-lado tabIndex={0} role="region" aria-label="Conexiones, un cable por fila">
      <table data-conexiones-guia>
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
  );
}

/** Los pasos del cableado, del generador: alimentación, sensores, cada salida y el repaso. */
export function PasosCableado() {
  const pasos = pasosDe(configuracion, esquema).filter((p) => GRUPOS_CABLEADO.has(p.grupo));
  return (
    <ol className="pasos-armado" data-pasos-guia>
      {pasos.map((p) => (
        <li key={p.id} data-paso={p.id}>
          <h3>{p.titulo}</h3>
          <ul>
            {p.texto.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          {p.aviso ? (
            <Aviso tono="aviso" como="p" className="aviso-paso">
              {p.aviso}
            </Aviso>
          ) : null}
          {p.cables.length > 0 ? (
            <p className="cables-paso">
              Cables: <span className="codigos">{p.cables.join(", ")}</span>
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * Plano de perforado: la caja vista de lado, con la entrada de aire (ventilador de 50 mm y
 * filtro HEPA) arriba en una pared corta, la salida pasiva (tubo de 10/13 mm) abajo en la de enfrente
 * y el paso de cables. Cotas orientativas: es una propuesta, se ajusta con las piezas reales.
 */
export function PlanoCaja() {
  // 1 cm = 10 unidades. La caja: 41,5 cm de largo y 35 de alto, con sitio alrededor para las cotas.
  const x0 = 90;
  const y0 = 30;
  const largo = 415;
  const alto = 350;
  const suelo = y0 + alto;
  return (
    <figure className="plano-caja lado-guia" data-lado data-plano-caja>
      <svg viewBox="0 0 600 440" fontSize="14" role="img" aria-labelledby="plano-caja-titulo plano-caja-desc">
        <title id="plano-caja-titulo">Plano de perforado de la caja, vista de lado</title>
        <desc id="plano-caja-desc">
          Caja de 41,5 cm de largo y 35 cm de alto. En la pared corta de la izquierda, a unos 25 cm del fondo, la entrada de
          aire: un agujero de unos 45 mm con el ventilador de 50 mm por dentro, soplando hacia dentro, y el filtro HEPA por
          fuera. En la pared corta de la derecha, a unos 10 cm del fondo y por encima del agua del depósito, la salida pasiva: un
          agujero de 13 mm con un trozo de tubo de 10/13 mm. Arriba en la pared de la derecha, a unos 30 cm del fondo, el
          paso de cables con su pasamuros. El depósito con los atomizadores va en el fondo, junto a la salida; los sensores, a
          media altura y lejos de la niebla.
        </desc>
        {/* La caja y su tapa. */}
        <rect className="plano-pared" x={x0} y={y0} width={largo} height={alto} rx="8" />
        <rect className="plano-tapa" x={x0 - 8} y={y0 - 12} width={largo + 16} height="14" rx="4" />
        {/* Entrada: ventilador por dentro y HEPA por fuera, a 25 cm del fondo. */}
        <rect className="plano-hepa" x={x0 - 22} y={suelo - 250 - 32} width="18" height="64" rx="3" />
        <rect className="plano-ventilador" x={x0 + 2} y={suelo - 250 - 25} width="14" height="50" />
        <line className="plano-flujo" x1={x0 + 22} y1={suelo - 250} x2={x0 + 90} y2={suelo - 250} markerEnd="url(#plano-flecha)" />
        <text className="plano-texto" x={x0 + 26} y={suelo - 250 - 40}>
          Entrada: ⌀ 45 mm
        </text>
        <text className="plano-texto plano-suave" x={x0 + 26} y={suelo - 250 - 22}>
          ventilador dentro, HEPA fuera
        </text>
        {/* Salida: tubo de 10/13 mm a 10 cm del fondo. */}
        <rect className="plano-tubo" x={x0 + largo - 20} y={suelo - 100 - 6} width="50" height="12" />
        <line className="plano-flujo" x1={x0 + largo - 80} y1={suelo - 100} x2={x0 + largo + 40} y2={suelo - 100} markerEnd="url(#plano-flecha)" />
        <text className="plano-texto" x={x0 + largo - 250} y={suelo - 100 - 16}>
          Salida pasiva: ⌀ 13 mm, tubo 10/13
        </text>
        {/* Paso de cables a 30 cm del fondo. */}
        <circle className="plano-paso" cx={x0 + largo} cy={suelo - 300} r="9" />
        <text className="plano-texto" x={x0 + largo - 180} y={suelo - 300 + 5}>
          Paso de cables ⌀ 20 mm
        </text>
        {/* Depósito con los atomizadores, en el fondo y junto a la salida. */}
        <rect className="plano-deposito" x={x0 + largo - 175} y={suelo - 60} width="165" height="56" rx="4" />
        <rect className="plano-agua" x={x0 + largo - 173} y={suelo - 38} width="161" height="32" />
        <text className="plano-texto" x={x0 + largo - 167} y={suelo - 43}>
          Depósito y atomizadores
        </text>
        {/* Sensores a media altura, lejos de la niebla. */}
        <rect className="plano-sensor" x={x0 + 150} y={suelo - 190} width="46" height="24" rx="3" />
        <text className="plano-texto" x={x0 + 128} y={suelo - 198}>
          SHT45 y SCD40
        </text>
        {/* Cotas desde el fondo. */}
        <line className="plano-cota" x1={x0 - 40} y1={suelo} x2={x0 - 40} y2={suelo - 250} />
        <text className="plano-texto plano-suave" x={x0 - 50} y={suelo - 95} transform={`rotate(-90 ${x0 - 50} ${suelo - 95})`}>
          ≈ 25 cm
        </text>
        <line className="plano-cota" x1={x0 + largo + 50} y1={suelo} x2={x0 + largo + 50} y2={suelo - 100} />
        <text className="plano-texto plano-suave" x={x0 + largo + 70} y={suelo - 24} transform={`rotate(-90 ${x0 + largo + 70} ${suelo - 24})`}>
          ≈ 10 cm
        </text>
        <line className="plano-cota" x1={x0} y1={suelo + 26} x2={x0 + largo} y2={suelo + 26} />
        <text className="plano-texto plano-suave" x={x0 + largo / 2 - 25} y={suelo + 48}>
          41,5 cm
        </text>
        <defs>
          <marker id="plano-flecha" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path className="plano-punta" d="M0,0 L10,5 L0,10 z" />
          </marker>
        </defs>
      </svg>
      <figcaption>
        Vista de lado. Cotas orientativas, medidas desde el fondo: ajústalas a tu caja y a tus piezas.
      </figcaption>
    </figure>
  );
}
