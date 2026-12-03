import { puntoRocio_c, vpd_kPa } from "@/lib/psicrometria";
import { NOMBRES_ACTUADOR, type Diagnostico, type EstadoActuador, type EstadoEstacion } from "@/lib/api-estacion/tipos";

const MOTIVOS: Record<string, string> = {
  en_consigna: "en consigna",
  bajo_consigna: "bajo consigna",
  renovacion: "renovación",
  co2_alto: "CO₂ alto",
  tiempo_maximo: "tiempo máximo",
  sin_efecto: "sin efecto",
  pausa: "en pausa",
  fallo_sensor: "fallo de sensor",
  no_instalado: "no instalado",
};

const MOTIVOS_REINICIO: Record<string, string> = {
  perro_guardian: "perro guardián (el firmware se colgó)",
  caida_tension: "caída de tensión",
  reinicio_pedido: "pedido (configuración o firmware nuevos)",
  panico: "fallo del firmware (pánico)",
  otro: "otro motivo",
};

/**
 * Frase del último reinicio para la tarjeta, o `null` si no hay nada que contar: el
 * firmware no manda `diagnostico` (anterior a esa capacidad) o la placa arrancó al
 * darle corriente, que es lo normal.
 */
export function textoReinicio(diagnostico: Diagnostico | undefined): string | null {
  if (!diagnostico || diagnostico.motivo_reinicio === "encendido") return null;
  const motivo = MOTIVOS_REINICIO[diagnostico.motivo_reinicio] ?? diagnostico.motivo_reinicio;
  return `Último reinicio: ${motivo}`;
}

function numero(valor: number | null, decimales: number): string {
  return valor === null ? "—" : valor.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

export function duracion(segundos: number): string {
  if (segundos < 60) return `${segundos} s`;
  if (segundos < 3600) return `${Math.floor(segundos / 60)} min ${segundos % 60} s`;
  const h = Math.floor(segundos / 3600);
  if (h < 48) return `${h} h ${Math.floor((segundos % 3600) / 60)} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

function Actuador({ id, a }: { id: string; a: EstadoActuador }) {
  if (!a.instalado) return null;
  let detalle = MOTIVOS[a.motivo] ?? a.motivo;
  if (a.encendido && a.encendido_s > 0) detalle += ` · ${duracion(a.encendido_s)}`;
  if (a.encendido && a.potencia_pct !== undefined) detalle += ` · ${a.potencia_pct} %`;
  if (a.bloqueo_restante_s > 0) detalle += ` · bloqueado ${duracion(a.bloqueo_restante_s)}`;
  const aviso = a.motivo === "tiempo_maximo" || a.motivo === "sin_efecto" || a.motivo === "fallo_sensor";
  return (
    <li className={a.encendido ? "actuador encendido" : aviso ? "actuador alerta" : "actuador"}>
      <span className="nombre">{NOMBRES_ACTUADOR[id] ?? id}</span>
      <span className="estado">{a.encendido ? "encendido" : "apagado"}</span>
      <span className="detalle">{detalle}</span>
    </li>
  );
}

export function TarjetaEstado({ estado }: { estado: EstadoEstacion }) {
  const { control } = estado;
  const reinicio = textoReinicio(estado.diagnostico);
  return (
    <>
      <dl className="medidas">
        <div>
          <dt>Humedad</dt>
          <dd>
            {numero(control.humedad_pct, 1)}
            <small> %</small>
          </dd>
        </div>
        <div>
          <dt>CO₂</dt>
          <dd>
            {numero(control.co2_ppm, 0)}
            <small> ppm</small>
          </dd>
        </div>
        <div>
          <dt>Temperatura</dt>
          <dd>
            {numero(control.temperatura_c, 1)}
            <small> °C</small>
          </dd>
        </div>
      </dl>
      {/* Derivadas de la temperatura y la humedad: sin una de las dos, la raya de «sin dato». */}
      <dl className="medidas secundarias">
        <div>
          <dt>VPD</dt>
          <dd>
            {numero(vpd_kPa(control.temperatura_c, control.humedad_pct), 2)}
            <small> kPa</small>
          </dd>
        </div>
        <div>
          <dt>Punto de rocío</dt>
          <dd>
            {numero(puntoRocio_c(control.temperatura_c, control.humedad_pct), 1)}
            <small> °C</small>
          </dd>
        </div>
      </dl>

      {estado.pausa?.activa ? (
        <p className="nota-pausa">
          En pausa de mantenimiento: todo apagado, vuelve a regular en unos {duracion(estado.pausa.restante_s)}.
        </p>
      ) : null}
      <ul className="actuadores">
        {Object.entries(estado.actuadores).map(([id, a]) => (
          <Actuador key={id} id={id} a={a} />
        ))}
      </ul>

      <p className="meta">
        En marcha desde hace {duracion(estado.uptime_s)}
        {estado.wifi_rssi_dbm !== null ? ` · WiFi ${estado.wifi_rssi_dbm} dBm` : ""}
      </p>
      {reinicio ? <p className="meta reinicio">{reinicio}</p> : null}
    </>
  );
}
