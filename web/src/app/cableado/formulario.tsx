// Formulario del configurador de /cableado: las piezas de la caja, salida a salida, con su
// carga, lo que la conmuta y su GPIO; los sensores opcionales; y añadir o quitar salidas
// hasta el límite de la placa. Es un formulario GET a la propia página: el estado vive en la
// URL y funciona sin JavaScript (src/lib/cableado/configurador.ts lo lee y lo valida).

import { MAX_SALIDAS, PINES_LIBRES } from "@/lib/api-estacion/composicion";
import { FUNCIONES_SALIDA, NOMBRES_FUNCION, esIdFijo, nombreSalida } from "@/lib/api-estacion/tipos";
import { PIEZAS_CONMUTADOR, cargasDeFuncion, piezaDe, textoConsumo } from "@/lib/componentes/catalogo";
import type { ErrorCampo } from "@/lib/cableado/configurador";
import { pinSensor, type Configuracion, type PinSensor } from "@/lib/cableado/datos";

function Pin({
  nombre,
  etiqueta,
  valor,
  errores,
  vacio,
}: {
  nombre: string;
  etiqueta: string;
  valor: number | null;
  errores: ErrorCampo[];
  /** Texto de la opción vacía, si la hay («sin pulso»). */
  vacio?: string;
}) {
  const suyos = errores.filter((e) => e.campo === nombre);
  const id = `cfg-${nombre}`;
  // Un GPIO que no es de la tabla (de una estación) se enseña igual, para que se vea el error.
  const opciones = valor !== null && valor >= 0 && !(PINES_LIBRES as readonly number[]).includes(valor) ? [valor, ...PINES_LIBRES] : [...PINES_LIBRES];
  return (
    <div className={`campo${suyos.length ? " invalido" : ""}`}>
      <label htmlFor={id}>{etiqueta}</label>
      <select
        id={id}
        name={nombre}
        defaultValue={valor === null || valor < 0 ? "" : String(valor)}
        {...(suyos.length ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {})}
      >
        {vacio !== undefined || valor === null || valor < 0 ? <option value="">{vacio ?? "Elige un GPIO"}</option> : null}
        {opciones.map((p) => (
          <option key={p} value={p}>
            GPIO {p}
          </option>
        ))}
      </select>
      {suyos.length ? (
        <small className="error" id={`${id}-error`}>
          {suyos.map((e) => e.mensaje).join(" ")}
        </small>
      ) : null}
    </div>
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
    <form method="get" action="/cableado" className="configurador" data-configurador>
      <input type="hidden" name="e" value="1" />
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
              <div className="campo">
                <label htmlFor={`cfg-c${k}`}>Carga</label>
                <select id={`cfg-c${k}`} name={`c${k}`} defaultValue={s.carga}>
                  {cargas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({textoConsumo(p)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`cfg-m${k}`}>Lo que la conmuta</label>
                <select id={`cfg-m${k}`} name={`m${k}`} defaultValue={modulo}>
                  {PIEZAS_CONMUTADOR.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <Pin nombre={`p${k}`} etiqueta="GPIO" valor={s.pin} errores={errores} />
              {s.funcion === "humedad" ? (
                <Pin nombre={`u${k}`} etiqueta="GPIO del pulso (solo con el atomizador por pulso)" valor={s.pinPulso} errores={errores} vacio="Sin pulso" />
              ) : null}
            </div>
            {s.id === "calentador" ? (
              <div className="casilla">
                <input id="cfg-x3" type="checkbox" name="x3" value="1" defaultChecked={s.instalada} />
                <label htmlFor="cfg-x3">La caja lleva calentador</label>
              </div>
            ) : null}
            {!fija ? (
              <button type="submit" name="accion" value={`quitar-${k}`} className="secundario pequeno">
                Quitar {nombreSalida(s.id)}
              </button>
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
              {FUNCIONES_SALIDA.map((f) => (
                <option key={f} value={f}>
                  {NOMBRES_FUNCION[f]}
                </option>
              ))}
            </select>
            <button type="submit" name="accion" value="anadir" className="secundario">
              Añadir
            </button>
          </div>
        )}
        <p className="ayuda">
          Hasta {MAX_SALIDAS} salidas, contando las cuatro de siempre; la nueva va al primer GPIO libre. Las añadidas piden
          el firmware 0.21.0 o posterior.
        </p>
      </fieldset>

      <fieldset className="salida-configurador">
        <legend>Sensores opcionales y pines del bus</legend>
        <div className={`casilla${errorDe("fl").length ? " invalido" : ""}`}>
          <input
            id="cfg-fl"
            type="checkbox"
            name="fl"
            value="1"
            defaultChecked={c.flotador}
            {...(errorDe("fl").length ? { "aria-invalid": true, "aria-describedby": "cfg-fl-error" } : {})}
          />
          <div>
            <label htmlFor="cfg-fl">Flotador en el depósito (sensor de nivel)</label>
            {errorDe("fl").length ? (
              <small className="error" id="cfg-fl-error">
                {errorDe("fl")[0].mensaje}
              </small>
            ) : null}
          </div>
        </div>
        <div className="casilla">
          <input id="cfg-so" type="checkbox" name="so" value="1" defaultChecked={c.sonda} />
          <label htmlFor="cfg-so">Sonda DS18B20 en el sustrato</label>
        </div>
        <p className="ayuda">El SHT45 y el SCD40 van siempre, en el bus I²C.</p>
        <div className="campos">
          {pinesSensor.map(([nombre, pin, etiqueta]) => (
            <Pin key={nombre} nombre={nombre} etiqueta={etiqueta} valor={pinSensor(c, pin)} errores={errores} />
          ))}
        </div>
      </fieldset>

      <button type="submit">
        Ver el resultado
      </button>
    </form>
  );
}
