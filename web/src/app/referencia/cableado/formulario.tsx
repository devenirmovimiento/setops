// Formulario del configurador de /referencia/cableado: las piezas de la caja, salida a salida, con su
// carga, lo que la conmuta y su GPIO; los sensores opcionales; y añadir o quitar salidas
// hasta el límite de la placa. Es un formulario GET a la propia página: el estado vive en la
// URL y funciona sin JavaScript (src/lib/cableado/configurador.ts lo lee y lo valida).

import { MAX_SALIDAS, PINES_LIBRES } from "@/lib/api-estacion/composicion";
import { FUNCIONES_SALIDA, NOMBRES_FUNCION, esIdFijo, nombreSalida, nombreSondaSuelo } from "@/lib/api-estacion/tipos";
import { MODELOS_CLIMA, MODELOS_CLIMA_2, NOMBRES_SITIO_CLIMA, SITIOS_CLIMA, nombreModelo } from "@/lib/api-estacion/modelos-sensor";
import { IDS_SONDAS_SUELO, PINES_ADC1 } from "@/lib/api-estacion/suelo";
import { PIEZAS_CONMUTADOR, cargasDeFuncion, piezaDe, textoConsumo } from "@/lib/componentes/catalogo";
import { CAMPO_CLIMA_2, CAMPO_MODELO_CLIMA, CAMPO_SITIO_CLIMA_2, CAMPO_MODELO_CO2, CAMPO_SCD40, MODELOS_CO2_CONFIGURADOR, campoInstalada, type ErrorCampo } from "@/lib/cableado/configurador";
import { conScd40, pinSensor, type Configuracion, type PinSensor } from "@/lib/cableado/datos";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { conRutaBase } from "@/lib/ruta-base";

function Pin({
  nombre,
  etiqueta,
  valor,
  errores,
  vacio,
  pines = PINES_LIBRES,
}: {
  nombre: string;
  etiqueta: string;
  valor: number | null;
  errores: ErrorCampo[];
  /** Texto de la opción vacía, si la hay («sin pulso»). */
  vacio?: string;
  /** Los GPIO que valen; de fábrica, los de cualquier uso. */
  pines?: readonly number[];
}) {
  const suyos = errores.filter((e) => e.campo === nombre);
  const id = `cfg-${nombre}`;
  // Un GPIO que no es de la tabla (de una estación) se enseña igual, para que se vea el error.
  const opciones = valor !== null && valor >= 0 && !pines.includes(valor) ? [valor, ...pines] : [...pines];
  return (
    <Campo etiqueta={etiqueta} error={suyos.length ? suyos.map((e) => e.mensaje).join(" ") : undefined}>
      <select id={id} name={nombre} defaultValue={valor === null || valor < 0 ? "" : String(valor)}>
        {vacio !== undefined || valor === null || valor < 0 ? <option value="">{vacio ?? "Elige un GPIO"}</option> : null}
        {opciones.map((p) => (
          <option key={p} value={p}>
            GPIO {p}
          </option>
        ))}
      </select>
    </Campo>
  );
}

export function FormularioConfigurador({
  configuracion: c,
  errores,
}: {
  configuracion: Configuracion;
  errores: ErrorCampo[];
}) {
  const lleno = c.salidas.length >= MAX_SALIDAS;
  const pinesSensor: [string, PinSensor, string][] = [
    ["sda", "PIN_I2C_SDA", "SDA del bus I²C"],
    ["scl", "PIN_I2C_SCL", "SCL del bus I²C"],
    ["pd", "PIN_NIVEL_DEPOSITO", "Flotador"],
    ["ps", "PIN_SONDA_SUSTRATO", "Sonda del sustrato"],
  ];
  const errorDe = (campo: string) => errores.filter((e) => e.campo === campo);
  return (
    <form method="get" action={conRutaBase("/referencia/cableado")} className="configurador" data-configurador>
      <input type="hidden" name="e" value="2" />
      <input type="hidden" name="n" value={c.salidas.length} />

      {c.salidas.map((s, k) => {
        const fija = esIdFijo(s.id);
        const cargas = cargasDeFuncion(s.funcion);
        const modulo = s.modulo ?? piezaDe(s.conmutador, s.activoBajo)?.id ?? (s.activoBajo ? "rele-activo-bajo" : "mosfet-modulo");
        return (
          <fieldset key={s.id} className="salida-configurador" data-salida={s.id}>
            <legend>
              {nombreSalida(s.id)}
              <span className="meta"> · {NOMBRES_FUNCION[s.funcion]}</span>
            </legend>
            {!fija ? (
              <>
                <input type="hidden" name={`i${k}`} value={s.id} />
                <input type="hidden" name={`f${k}`} value={s.funcion} />
              </>
            ) : null}
            <div className="campos">
              <Campo etiqueta="Carga">
                <select id={`cfg-c${k}`} name={`c${k}`} defaultValue={s.carga}>
                  {cargas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({textoConsumo(p)})
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Lo que la conmuta">
                <select id={`cfg-m${k}`} name={`m${k}`} defaultValue={modulo}>
                  {PIEZAS_CONMUTADOR.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
              <Pin nombre={`p${k}`} etiqueta="GPIO" valor={s.pin} errores={errores} />
              {s.funcion === "humedad" ? (
                <Pin nombre={`u${k}`} etiqueta="GPIO del pulso (solo con el atomizador por pulso)" valor={s.pinPulso} errores={errores} vacio="Sin pulso" />
              ) : null}
            </div>
            {fija ? (
              <CampoCasilla
                etiqueta={s.id === "calentador" ? "La caja lleva calentador" : "La caja lleva esta salida"}
                ayuda={
                  s.instalada
                    ? undefined
                    : "No se compra, no se cablea y no se prueba, y su GPIO queda libre para otra salida."
                }
              >
                <input id={`cfg-${campoInstalada(k)}`} type="checkbox" name={campoInstalada(k)} value="1" defaultChecked={s.instalada} />
              </CampoCasilla>
            ) : null}
            {!fija ? (
              <Boton type="submit" name="accion" value={`quitar-${k}`} variante="secundario" tamano="pequeno">
                Quitar {nombreSalida(s.id)}
              </Boton>
            ) : null}
          </fieldset>
        );
      })}

      <fieldset className="salida-configurador">
        <legend>Añadir una salida</legend>
        {lleno ? (
          <p className="ayuda">Ya hay {MAX_SALIDAS} salidas: es lo más que lleva una placa.</p>
        ) : (
          <div className="fila">
            <label htmlFor="cfg-nueva" className="solo-lector">
              Función de la salida nueva
            </label>
            <select id="cfg-nueva" name="nueva" defaultValue="luz">
              {FUNCIONES_SALIDA.filter((f) => (f !== "riego" && f !== "secado" && f !== "frio" && f !== "co2") || !c.salidas.some((s) => s.funcion === f)).map((f) => (
                <option key={f} value={f}>
                  {NOMBRES_FUNCION[f]}
                </option>
              ))}
            </select>
            <Boton type="submit" name="accion" value="anadir" variante="secundario">
              Añadir
            </Boton>
          </div>
        )}
        <p className="ayuda">
          Hasta {MAX_SALIDAS} salidas, contando las cuatro de siempre; la nueva va al primer GPIO libre. Las añadidas piden
          el firmware 0.21.0 o posterior.
        </p>
      </fieldset>

      <fieldset className="salida-configurador">
        <legend>Sensores opcionales y pines del bus</legend>
        <CampoCasilla etiqueta="Flotador en el depósito (sensor de nivel)" error={errorDe("fl")[0]?.mensaje}>
          <input id="cfg-fl" type="checkbox" name="fl" value="1" defaultChecked={c.flotador} />
        </CampoCasilla>
        <CampoCasilla etiqueta="Sonda DS18B20 en el sustrato">
          <input id="cfg-so" type="checkbox" name="so" value="1" defaultChecked={c.sonda} />
        </CampoCasilla>
        <CampoCasilla etiqueta="La caja lleva sensor de CO₂ (SCD40)">
          <input id={`cfg-${CAMPO_SCD40}`} type="checkbox" name={CAMPO_SCD40} value="1" defaultChecked={conScd40(c)} />
        </CampoCasilla>
        <div className="campos">
          <Campo etiqueta="Sensor de temperatura y humedad">
            <select id={`cfg-${CAMPO_MODELO_CLIMA}`} name={CAMPO_MODELO_CLIMA} defaultValue={c.modeloClima ?? "sht45"}>
              {MODELOS_CLIMA.map((m) => (
                <option key={m} value={m}>
                  {nombreModelo(m, "sht45")}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Modelo del sensor de CO₂">
            <select id={`cfg-${CAMPO_MODELO_CO2}`} name={CAMPO_MODELO_CO2} defaultValue={c.modeloCo2 === "scd41" ? "scd41" : "scd40"}>
              {MODELOS_CO2_CONFIGURADOR.map((m) => (
                <option key={m} value={m}>
                  {nombreModelo(m, "scd40")}
                </option>
              ))}
            </select>
          </Campo>
        </div>
        <div className="campos">
          <Campo etiqueta="Segundo sensor de temperatura y humedad" error={errorDe(CAMPO_CLIMA_2)[0]?.mensaje}>
            <select id={`cfg-${CAMPO_CLIMA_2}`} name={CAMPO_CLIMA_2} defaultValue={c.clima2?.modelo ?? ""}>
              <option value="">No lo lleva</option>
              {MODELOS_CLIMA_2.map((m) => (
                <option key={m} value={m}>
                  {nombreModelo(m, "sht45")}
                  {m === "sht31" ? " (ADDR a 3V3, 0x45)" : ""}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Dónde está">
            <select id={`cfg-${CAMPO_SITIO_CLIMA_2}`} name={CAMPO_SITIO_CLIMA_2} defaultValue={c.clima2?.sitio ?? "caja"}>
              {SITIOS_CLIMA.map((s) => (
                <option key={s} value={s}>
                  {NOMBRES_SITIO_CLIMA[s]}
                </option>
              ))}
            </select>
          </Campo>
        </div>
        <p className="ayuda">
          El segundo sensor es opcional y solo informa: va en el mismo bus, en paralelo con el principal, y sirve para
          ver que este miente. Pide el firmware 0.48.0 o posterior. No puede ser del mismo modelo que el principal si
          los dos son SHT31 o los dos BME280: compartirían dirección.
        </p>
        <p className="ayuda">
          El de temperatura y humedad va siempre, en el bus I²C. El SHT45 es el recomendado; el SHT31 y el BME280 piden el
          firmware 0.38.0 o posterior, y el BME280 no se recomienda para setas. El de CO₂, salvo en una caja que no lo
          regula (un propagador de esquejes, una bandeja de brotes). Una caja sin atomizadores, sin ventilador o sin SCD40 pide el firmware
          0.31.0 o posterior.
        </p>
        <div className="campos">
          {pinesSensor.map(([nombre, pin, etiqueta]) => (
            <Pin key={nombre} nombre={nombre} etiqueta={etiqueta} valor={pinSensor(c, pin)} errores={errores} />
          ))}
          {IDS_SONDAS_SUELO.map((id, i) => (
            <Pin
              key={id}
              nombre={`s${i + 1}`}
              etiqueta={nombreSondaSuelo(id)}
              valor={c.suelo?.[id] ?? null}
              errores={errores}
              vacio="No la lleva"
              pines={PINES_ADC1}
            />
          ))}
          <Pin nombre="ba" etiqueta="Flotador de la bandeja del riego" valor={c.bandeja ?? null} errores={errores} vacio="No lo lleva" />
        </div>
        <p className="ayuda">
          Las sondas de humedad del suelo son analógicas: solo valen los GPIO 32 a 36 y el 39. El 34 y el 35 no sirven para
          otra cosa, así que son los primeros que conviene usar. El
          flotador de la bandeja es de la bomba de riego: cierra en seco y abre con agua, al revés que el del depósito.
        </p>
      </fieldset>

      <Boton type="submit">
        Ver el resultado
      </Boton>
    </form>
  );
}
