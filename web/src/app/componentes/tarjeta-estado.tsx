import { puntoRocio_c, vpd_kPa } from "@/lib/psicrometria";
import {
  nombreSalida,
  fueraDeServicio,
  temperaturaSustrato,
  type Consignas,
  type Diagnostico,
  type EstadoActuador,
  type EstadoEstacion,
  type FuncionesEstacion,
} from "@/lib/api-estacion/tipos";
import { textoMotivo } from "@/lib/arranques";
import { duracion } from "@/lib/duracion";
import { contextoDe, explicarActuador, type ContextoExplicacion, type TonoExplicacion } from "@/lib/explicacion";
import type { PuntoHistorico } from "@/lib/historico";
import { frenteConsigna, objetivoMedida, type Magnitud } from "@/lib/portada";
import type { Vista } from "@/lib/vista";
import { Minigrafica } from "./minigrafica";
import { ValorVivo } from "./valor-vivo";
import { AyudaTermino } from "./ayuda-termino";
import { Aviso } from "./aviso";

/**
 * Frase del último reinicio para la tarjeta, o `null` si no hay nada que contar: el
 * firmware no manda `diagnostico` (anterior a esa capacidad) o la placa arrancó al
 * darle corriente, que es lo normal.
 */
export function textoReinicio(diagnostico: Diagnostico | undefined): string | null {
  if (!diagnostico || diagnostico.motivo_reinicio === "encendido") return null;
  const motivo = textoMotivo(diagnostico.motivo_reinicio);
  return `Último reinicio: ${motivo}`;
}

function numero(valor: number | null, decimales: number): string {
  return valor === null ? "—" : valor.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

/** Una salida instalada: nombre, encendida o apagada, y la frase de qué hace y por qué. */
function Salida({ id, a, contexto }: { id: string; a: EstadoActuador; contexto: ContextoExplicacion }) {
  if (!a.instalado) return null;
  const { frase, tono } = explicarActuador(id, a, contexto);
  const potencia = a.encendido && a.potencia_pct !== undefined ? ` · al ${a.potencia_pct} %` : "";
  return (
    <li className={CLASE_TONO[tono]} data-salida={id} data-tono={tono} data-motivo={a.motivo}>
      <span className="nombre">{nombreSalida(id)}</span>
      <span className="estado" data-estado-salida={a.encendido ? "encendido" : "apagado"}>
        {a.encendido ? "encendido" : "apagado"}
      </span>
      <span className="detalle" data-detalle-salida>
        {frase}
        {potencia}
      </span>
    </li>
  );
}

const CLASE_TONO: Record<TonoExplicacion, string> = {
  activo: "actuador encendido",
  normal: "actuador",
  alerta: "actuador alerta",
  detenido: "actuador detenido",
};

/** Las tres medidas principales, con lo que necesita su minigráfica. */
const MEDIDAS = [
  { magnitud: "humedad", titulo: "Humedad", campo: "humedad_pct", unidad: "%", decimales: 1, decimalesMini: 0, minimoRango: 4, tono: "hr" },
  { magnitud: "co2", titulo: "CO₂", campo: "co2_ppm", unidad: "ppm", decimales: 0, decimalesMini: 0, minimoRango: 200, tono: "co2" },
  { magnitud: "temperatura", titulo: "Temperatura", campo: "temperatura_c", unidad: "°C", decimales: 1, decimalesMini: 1, minimoRango: 2, tono: "temp" },
] as const satisfies readonly {
  magnitud: Magnitud;
  titulo: string;
  unidad: string;
  decimales: number;
  decimalesMini: number;
  minimoRango: number;
  campo: "humedad_pct" | "co2_ppm" | "temperatura_c";
  tono: "hr" | "co2" | "temp";
}[];

type Historico24h = { puntos: PuntoHistorico[]; desde_s: number; hasta_s: number };

/**
 * Las tres medidas principales. Con `consignas`, junto a cada una su objetivo y si está en
 * consigna, por debajo o por encima (en texto, no solo con color); con `historico` (las
 * últimas 24 h de la caché), su minigráfica. Fuera de servicio no se compara con nada:
 * decir «por debajo» de una consigna que nadie persigue confunde.
 */
export function MedidasPrincipales({
  estado,
  consignas,
  historico,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  historico?: Historico24h;
}) {
  const { control } = estado;
  const frente = fueraDeServicio(estado) ? null : consignas;
  return (
    <dl className="medidas" data-medidas>
      {MEDIDAS.map((m) => {
        const v = control[m.campo];
        const estadoMedida = frenteConsigna(m.magnitud, v, frente);
        const objetivo = objetivoMedida(m.magnitud, frente);
        return (
          <div key={m.magnitud} data-medida={m.magnitud}>
            <dt>{m.titulo}</dt>
            <dd>
              <ValorVivo valor={numero(v, m.decimales)} />
              <small> {m.unidad}</small>
            </dd>
            {estadoMedida ? (
              <dd className={estadoMedida === "en consigna" ? "frente-consigna" : "frente-consigna fuera"} data-frente-consigna>
                {estadoMedida}
              </dd>
            ) : null}
            {objetivo ? <dd className="objetivo-medida" data-objetivo-medida>
                {objetivo}
              </dd> : null}
            {historico ? (
              <dd className="mini">
                <Minigrafica
                  serie={historico.puntos.map((p) => ({ t: p.t, v: p[m.campo] }))}
                  desde_s={historico.desde_s}
                  hasta_s={historico.hasta_s}
                  unidad={m.unidad}
                  decimales={m.decimalesMini}
                  minimoRango={m.minimoRango}
                  tono={m.tono}
                />
              </dd>
            ) : null}
          </div>
        );
      })}
    </dl>
  );
}

/** VPD y punto de rocío, derivadas de la temperatura y la humedad: sin una de las dos, la raya de «sin dato». */
export function MedidasDerivadas({ control }: { control: EstadoEstacion["control"] }) {
  return (
    <dl className="medidas secundarias">
      <div data-medida="vpd">
        <dt>
          VPD
          <AyudaTermino clave="vpd" />
        </dt>
        <dd>
          <ValorVivo valor={numero(vpd_kPa(control.temperatura_c, control.humedad_pct), 2)} />
          <small> kPa</small>
        </dd>
      </div>
      <div>
        <dt>
          Punto de rocío
          <AyudaTermino clave="punto-de-rocio" />
        </dt>
        <dd>
          <ValorVivo valor={numero(puntoRocio_c(control.temperatura_c, control.humedad_pct), 1)} />
          <small> °C</small>
        </dd>
      </div>
    </dl>
  );
}

/**
 * Temperatura del sustrato y cuánto se separa de la del aire, si la caja lleva sonda
 * (`sensores.sustrato`). Solo informa: el control no la usa. Con la sonda caída, la raya de
 * «sin dato» y una nota; sin sonda, nada.
 */
export function MedidaSustrato({ estado }: { estado: EstadoEstacion }) {
  const sonda = estado.sensores.sustrato;
  if (!sonda) return null;
  const sustrato = temperaturaSustrato(estado);
  const aire = estado.control.temperatura_c;
  const diferencia = sustrato === null || aire === null ? null : sustrato - aire;
  return (
    <dl className="medidas secundarias" data-medida="sustrato">
      <div>
        <dt>Sustrato</dt>
        <dd>
          {numero(sustrato, 1)}
          <small> °C</small>
        </dd>
        {sustrato === null ? <dd className="frente-consigna fuera" data-frente-consigna>
            sonda sin lectura
          </dd> : null}
      </div>
      <div>
        <dt>Sustrato frente al aire</dt>
        <dd>
          {diferencia === null ? "—" : `${diferencia > 0 ? "+" : diferencia < 0 ? "−" : ""}${numero(Math.abs(diferencia), 1)}`}
          <small> °C</small>
        </dd>
      </div>
    </dl>
  );
}

/**
 * Las salidas instaladas, cada una con la frase de qué hace y por qué
 * (`explicarActuador`), y delante el aviso de fuera de servicio o de pausa si lo hay.
 * Sin `consignas`, las frases no citan umbrales.
 */
export function ListaSalidas({
  estado,
  consignas,
  funciones,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  /** `/api/funciones`, si se ha leído: las frases de la luz, la recirculación y la bomba citan sus horas y tiempos. */
  funciones?: FuncionesEstacion | null;
}) {
  const contexto: ContextoExplicacion = contextoDe(estado, consignas, funciones);
  // Las luces siguen su horario en la pausa de mantenimiento: quien abre la caja necesita ver.
  const conLuz = Object.values(estado.actuadores).some((a) => a.instalado && a.funcion === "luz");
  return (
    <>
      {fueraDeServicio(estado) ? (
        <Aviso tono="aviso" como="p" className="nota-pausa" data-servicio="fuera">
          <strong>Fuera de servicio:</strong> la caja no regula nada (atomizadores, ventilador y calentador apagados)
          hasta que la reactives. Los sensores siguen midiendo.
        </Aviso>
      ) : null}
      {estado.pausa?.activa ? (
        <Aviso tono="aviso" como="p" className="nota-pausa">
          {`En pausa de mantenimiento: ${conLuz ? "todo apagado salvo la luz, que sigue su horario" : "todo apagado"}, vuelve a regular en unos ${duracion(estado.pausa.restante_s)}.`}
        </Aviso>
      ) : null}
      <ul className="actuadores lista-limpia pila hueco-2" data-actuadores>
        {Object.entries(estado.actuadores).map(([id, a]) => (
          <Salida key={id} id={id} a={a} contexto={contexto} />
        ))}
      </ul>
    </>
  );
}

/** Tiempo en marcha, cobertura WiFi y, si no fue al darle corriente, el último reinicio. */
export function PieDiagnostico({ estado }: { estado: EstadoEstacion }) {
  const reinicio = textoReinicio(estado.diagnostico);
  return (
    <>
      <p className="meta">
        En marcha desde hace {duracion(estado.uptime_s)}
        {estado.wifi_rssi_dbm !== null ? ` · WiFi ${estado.wifi_rssi_dbm} dBm` : ""}
      </p>
      {reinicio ? <p className="meta reinicio">{reinicio}</p> : null}
    </>
  );
}

/**
 * Tarjeta con el estado del momento: todas las piezas de arriba, en orden. `consignas`
 * añade a cada medida su objetivo y su estado frente a él, y a cada salida los umbrales en
 * su frase; `historico`, las minigráficas de la portada. Si la caja lleva sonda en el
 * sustrato, su temperatura va en los dos modos. En `vista` día a día se omiten
 * las medidas derivadas (VPD y rocío) y el pie de diagnóstico (uptime, WiFi, reinicio); sin
 * `vista`, va todo.
 */
export function TarjetaEstado({
  estado,
  consignas,
  historico,
  vista = "profundo",
  funciones,
}: {
  estado: EstadoEstacion;
  consignas?: Consignas | null;
  historico?: Historico24h;
  vista?: Vista;
  /** `/api/funciones`, si se ha leído (para las frases de la luz, la recirculación y la bomba). */
  funciones?: FuncionesEstacion | null;
}) {
  const profundo = vista === "profundo";
  return (
    <>
      <MedidasPrincipales estado={estado} consignas={consignas} historico={historico} />
      <MedidaSustrato estado={estado} />
      {profundo ? <MedidasDerivadas control={estado.control} /> : null}
      <ListaSalidas estado={estado} consignas={consignas} funciones={funciones} />
      {profundo ? <PieDiagnostico estado={estado} /> : null}
    </>
  );
}
