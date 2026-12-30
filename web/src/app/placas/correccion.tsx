"use client";

// El formulario de la corrección de calibración del SHT45, dentro del bloque «Sensores» de
// la ficha de una placa. Enseña lo que mide el sensor, lo que publica ya corregido y, si
// hay otras cajas, la diferencia media con cada una (la del bloque «Salud») como ayuda para
// elegirla. Qué se enseña lo decide src/lib/correccion-sht45.ts; guarda la acción de
// acciones.ts. Estilos en src/app/estilos/paginas/placas.css.

import Link from "@/app/componentes/enlace";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { MensajeResultado } from "@/app/componentes/compartidos";
import { useBaseEditable } from "@/app/componentes/usar-base-editable";
import { corregirSht45, type CampoCorreccion, type CampoCorreccion2 } from "@/lib/api-estacion/ajustes";
import { NOMBRES_SITIO_CLIMA } from "@/lib/api-estacion/modelos-sensor";
import type { Ajustes } from "@/lib/api-estacion/tipos";
import {
  TEXTO_RANGO_CORRECCION,
  TEXTO_RANGO_CORRECCION_2,
  leerDecimal,
  mensajeDeDetalleAjustes,
  textoConSigno,
  validarFormularioCorreccion,
  validarFormularioCorreccion2,
  valoresCorreccion2Desde,
  valoresCorreccionDesde,
  type ValoresCorreccion,
  type ValoresCorreccion2,
} from "@/lib/ajustes-formulario";
import type { AyudaComparacion, ParSht45, SegundoCorreccion } from "@/lib/correccion-sht45";
import { cambiarCorreccionClima2, cambiarCorreccionSht45, type EstadoAccionCorreccion } from "./acciones";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { useAccionFormulario } from "@/app/componentes/usar-accion-formulario";

const CAMPOS: { campo: CampoCorreccion; clave: keyof ParSht45; nombre: string; unidad: string }[] = [
  { campo: "correccion_humedad_pct", clave: "humedad_pct", nombre: "Humedad", unidad: "%" },
  { campo: "correccion_temperatura_c", clave: "temperatura_c", nombre: "Temperatura", unidad: "°C" },
];

function iguales(a: ValoresCorreccion, b: ValoresCorreccion): boolean {
  return CAMPOS.every(({ campo }) => a[campo].trim() === b[campo].trim());
}

function lectura(valor: number | null | undefined, unidad: string): string {
  if (valor === null || valor === undefined) return "—";
  return `${valor.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unidad}`;
}

export function FormularioCorreccion({
  estacionId,
  nombre,
  sensor = "SHT45",
  ajustes,
  medido,
  corregido,
  ayudas,
  dias,
}: {
  estacionId: number;
  nombre: string;
  /** El modelo del sensor de temperatura y humedad («SHT31»). */
  sensor?: string;
  ajustes: Ajustes;
  medido: ParSht45 | null;
  corregido: ParSht45 | null;
  ayudas: AyudaComparacion[];
  /** Los días que abarca la comparación con las otras cajas. */
  dias: number;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCorreccion>(cambiarCorreccionSht45);
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable(
    ajustes,
    resultado ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.ajustes } : null,
    { valoresDe: valoresCorreccionDesde, iguales },
  );
  const validacion = validarFormularioCorreccion(base, valores);
  const erroresDe = (campo: CampoCorreccion) =>
    validacion.ok ? [] : validacion.detalles.filter((d) => d.campo === campo).map(mensajeDeDetalleAjustes);

  // Lo que daría el sensor con lo escrito, antes de aplicarlo: lo medido más esa corrección.
  const escrito = {
    humedad_pct: leerDecimal(valores.correccion_humedad_pct),
    temperatura_c: leerDecimal(valores.correccion_temperatura_c),
  };
  const previsto =
    modificado &&
    validacion.ok &&
    medido &&
    medido.humedad_pct !== null &&
    medido.temperatura_c !== null &&
    typeof escrito.humedad_pct === "number" &&
    typeof escrito.temperatura_c === "number"
      ? corregirSht45(
          { humedad_pct: medido.humedad_pct, temperatura_c: medido.temperatura_c },
          { humedad_pct: escrito.humedad_pct, temperatura_c: escrito.temperatura_c },
        )
      : null;
  const conAyuda = ayudas.filter((a) => a.humedad || a.temperatura);

  return (
    <form {...accion} className="formulario-consignas formulario-correccion" noValidate data-correccion>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="original" value={JSON.stringify(base)} />
      <fieldset>
        <legend>Corrección</legend>
        <p className="ayuda">
          Lo que se suma a cada lectura del {sensor} de {nombre}. La estación publica el valor corregido y regula con él,
          y el histórico lo guarda así desde que se aplica. Con 0 se usa lo que mide el sensor. El CO₂ no se corrige
          aquí: se recalibra en «Configuración».
        </p>
        <div className="tabla-placa" tabIndex={0} role="region" aria-label={`Lectura del ${sensor}, medida y corregida`}>
          <table data-lectura-correccion>
            <caption>
              {medido
                ? "Lo que mide ahora el sensor y lo que publica la estación."
                : "La estación no está dando datos ahora: no se sabe qué mide el sensor."}
            </caption>
            <thead>
              <tr>
                <th scope="col">Variable</th>
                <th scope="col">Medido</th>
                <th scope="col">Corrección en uso</th>
                <th scope="col">Corregido</th>
                {previsto ? <th scope="col">Con lo escrito</th> : null}
              </tr>
            </thead>
            <tbody>
              {CAMPOS.map(({ campo, clave, nombre: variable, unidad }) => (
                <tr key={campo} data-variable={clave}>
                  <th scope="row">{variable}</th>
                  <td data-medido>{lectura(medido?.[clave], unidad)}</td>
                  <td data-en-uso>
                    {textoConSigno(base[campo] ?? 0)} {unidad}
                  </td>
                  <td data-corregido>{lectura(corregido?.[clave], unidad)}</td>
                  {previsto ? <td data-previsto>{lectura(previsto[clave], unidad)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="campos">
          {CAMPOS.map(({ campo, nombre: variable, unidad }) => {
            const errores = erroresDe(campo);
            const cambiado = valores[campo].trim() !== valoresBase[campo].trim();
            return (
              <Campo
                key={campo}
                etiqueta={`${variable}: sumar`}
                unidad={unidad}
                estado={cambiado ? "cambiado" : undefined}
                error={errores.length ? errores.join(" · ") : undefined}
                ayuda={errores.length ? undefined : `${TEXTO_RANGO_CORRECCION[campo]}. Negativo si el sensor mide de más.`}
              >
                <input
                  id={`placa-${campo}`}
                  name={campo}
                  inputMode="text"
                  autoComplete="off"
                  value={valores[campo]}
                  onChange={(e) => setValores((v) => ({ ...v, [campo]: e.target.value }))}
                />
              </Campo>
            );
          })}
        </div>

        {conAyuda.length > 0 ? (
          <div className="ayuda-correccion" data-ayuda-correccion>
            <p>
              Para elegirla: diferencia media de esta caja con {conAyuda.length === 1 ? "la otra" : "las otras"} en los
              últimos {dias} días, en las horas en que las dos estaban en consigna con el mismo objetivo (esta menos la
              otra, ya con las correcciones que tuviera cada una entonces).
            </p>
            <ul>
              {conAyuda.map((a) => (
                <li key={a.otra.id} data-otra={a.otra.id}>
                  Frente a <Link href={rutaPlaca(a.otra.id)}>{a.otra.nombre}</Link>:{" "}
                  {[
                    a.humedad
                      ? `humedad ${textoConSigno(a.humedad.media)} % (${a.humedad.horas.toLocaleString("es-ES")} h comparables)`
                      : null,
                    a.temperatura
                      ? `temperatura ${textoConSigno(a.temperatura.media)} °C (${a.temperatura.horas.toLocaleString("es-ES")} h comparables)`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  .
                </li>
              ))}
            </ul>
            <p>
              Es solo una pista: cada caja regula con su propio sensor, así que dos cajas en consigna se parecen
              aunque uno de los dos mida mal. Lo fiable es poner los dos sensores juntos en el mismo aire un rato, o
              contrastar con un higrómetro de referencia, y corregir la diferencia que se vea entonces en «Medido».
            </p>
          </div>
        ) : (
          <p className="ayuda" data-ayuda-correccion="sin-datos">
            Para elegirla, pon este sensor junto a otro de confianza en el mismo aire un rato y corrige la diferencia
            que veas en «Medido».
            {ayudas.length > 0
              ? " Todavía no hay horas comparables con las otras cajas (las dos en consigna con el mismo objetivo)."
              : ""}
          </p>
        )}
      </fieldset>

      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Aplicando…" : "Aplicar la corrección"}
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </Boton>
        <span className="ayuda">
          {modificado ? "Hay cambios sin aplicar." : "El formulario muestra la corrección en uso."}
        </span>
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}

const CAMPOS_2: { campo: CampoCorreccion2; clave: keyof ParSht45; nombre: string; unidad: string }[] = [
  { campo: "correccion_humedad_2_pct", clave: "humedad_pct", nombre: "Humedad", unidad: "%" },
  { campo: "correccion_temperatura_2_c", clave: "temperatura_c", nombre: "Temperatura", unidad: "°C" },
];

function iguales2(a: ValoresCorreccion2, b: ValoresCorreccion2): boolean {
  return CAMPOS_2.every(({ campo }) => a[campo].trim() === b[campo].trim());
}

/**
 * La corrección propia del segundo sensor de temperatura y humedad (`sensores.clima_2`), debajo
 * de la del principal. Solo se pinta en una caja que lo lleva y con un firmware que la trae.
 */
export function FormularioCorreccion2({
  estacionId,
  nombre,
  ajustes,
  segundo,
  principal = "SHT45",
}: {
  estacionId: number;
  nombre: string;
  ajustes: Ajustes;
  segundo: SegundoCorreccion;
  /** El modelo del sensor principal («SHT45»), para nombrarlo. */
  principal?: string;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCorreccion>(cambiarCorreccionClima2);
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable(
    ajustes,
    resultado ? { marca: resultado.marca, ok: resultado.ok, valor: resultado.ajustes } : null,
    { valoresDe: valoresCorreccion2Desde, iguales: iguales2 },
  );
  const validacion = validarFormularioCorreccion2(base, valores);
  const erroresDe = (campo: CampoCorreccion2) =>
    validacion.ok ? [] : validacion.detalles.filter((d) => d.campo === campo).map(mensajeDeDetalleAjustes);
  const modelo = segundo.modelo.toUpperCase();
  const enLaCaja = segundo.sitio === "caja";

  return (
    <form {...accion} className="formulario-consignas formulario-correccion" noValidate data-correccion-2>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="original" value={JSON.stringify(base)} />
      <fieldset>
        <legend>Corrección del segundo sensor</legend>
        <p className="ayuda">
          Lo que se suma a cada lectura del segundo sensor de temperatura y humedad de {nombre} ({modelo},{" "}
          {NOMBRES_SITIO_CLIMA[segundo.sitio].toLowerCase()}). Tiene su corrección propia, aparte de la del {principal}.
          Este sensor solo informa: la caja no regula con él, así que cambiarla no enciende ni apaga nada.
          {enLaCaja
            ? " Sí cambia lo que la web compara con el principal para avisar de que los dos no coinciden."
            : ""}
        </p>
        <div className="tabla-placa" tabIndex={0} role="region" aria-label="Lectura del segundo sensor, medida y corregida">
          <table data-lectura-correccion-2>
            <caption>Lo que mide ahora el segundo sensor y lo que publica la estación.</caption>
            <thead>
              <tr>
                <th scope="col">Variable</th>
                <th scope="col">Medido</th>
                <th scope="col">Corrección en uso</th>
                <th scope="col">Corregido</th>
              </tr>
            </thead>
            <tbody>
              {CAMPOS_2.map(({ campo, clave, nombre: variable, unidad }) => (
                <tr key={campo} data-variable={clave}>
                  <th scope="row">{variable}</th>
                  <td data-medido>{lectura(segundo.medido[clave], unidad)}</td>
                  <td data-en-uso>
                    {textoConSigno(base[campo] ?? 0)} {unidad}
                  </td>
                  <td data-corregido>{lectura(segundo.corregido[clave], unidad)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="campos">
          {CAMPOS_2.map(({ campo, nombre: variable, unidad }) => {
            const errores = erroresDe(campo);
            const cambiado = valores[campo].trim() !== valoresBase[campo].trim();
            return (
              <Campo
                key={campo}
                etiqueta={`${variable} del segundo sensor: sumar`}
                unidad={unidad}
                estado={cambiado ? "cambiado" : undefined}
                error={errores.length ? errores.join(" · ") : undefined}
                ayuda={errores.length ? undefined : `${TEXTO_RANGO_CORRECCION_2[campo]}. Negativo si el sensor mide de más.`}
              >
                <input
                  id={`placa-${campo}`}
                  name={campo}
                  inputMode="text"
                  autoComplete="off"
                  value={valores[campo]}
                  onChange={(e) => setValores((v) => ({ ...v, [campo]: e.target.value }))}
                />
              </Campo>
            );
          })}
        </div>

        <p className="ayuda" data-ayuda-correccion-2>
          Para elegirla, la prueba de la sal: una noche con el sensor en un recipiente cerrado junto a sal de mesa
          húmeda, que deja el aire al 75,3 %, y la diferencia con lo que salga en «Medido» es su corrección (si mide
          78,1 %, −2,8). Los pasos están en docs/hardware.md, «Contrastar el sensor de humedad». Sirve igual para el
          principal, y es la manera de saber cuál de los dos miente cuando no coinciden.
        </p>
      </fieldset>

      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Aplicando…" : "Aplicar la corrección del segundo sensor"}
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => setValores(valoresBase)} disabled={!modificado}>
          Deshacer cambios
        </Boton>
        <span className="ayuda">
          {modificado ? "Hay cambios sin aplicar." : "El formulario muestra la corrección en uso."}
        </span>
      </div>

      <MensajeResultado resultado={resultado} />
    </form>
  );
}
