import { Avisos } from "@/app/componentes/avisos";
import { AlertasActivas } from "@/app/componentes/alertas";
import type { Alerta } from "@/lib/alertas";
import type { Aviso } from "@/lib/recolector";
import { AHORA_S } from "../datos";
import { Ejemplo, Pieza } from "../pieza";

/** Un aviso de cada tono: uno normal y uno grave. Sin avisos, la lista no se pinta. */
const AVISOS: Aviso[] = [
  { tipo: "sin_lectura", mensaje: "SCD40: sin lectura válida (desde hace 40 s)" },
  { tipo: "fallo_sensor", mensaje: "Atomizador A: apagado por tiempo máximo encendido", grave: true },
];

const alerta = (id: number, datos: Pick<Alerta, "regla" | "gravedad" | "titulo" | "mensaje" | "desde">): Alerta => ({
  id,
  estacion_id: 1,
  clave: "",
  estado: "activa",
  activada_en: datos.desde,
  resuelta_en: null,
  notificada_en: null,
  aviso_pendiente: null,
  aviso_desde: null,
  canales_hechos: null,
  ...datos,
});

/** Una alerta de aviso y otra grave, con el «desde hace…» contado desde el ahora fijo. */
const ALERTAS: Alerta[] = [
  alerta(-1, { regla: "humedad", gravedad: "aviso", titulo: "Humedad baja", mensaje: "78 % durante 20 min", desde: AHORA_S - 25 * 60 }),
  alerta(-2, { regla: "desconectada", gravedad: "grave", titulo: "Sin conexión", mensaje: "La estación no responde", desde: AHORA_S - 2 * 3_600 }),
];

export function CatalogoAvisos() {
  return (
    <Pieza
      id="avisos"
      origen={
        <>
          Las clases de estado no se mezclan: <code>.avisos</code> son los avisos de una estación (
          <code>Avisos</code>, <code>avisos.tsx</code>), <code>.alertas</code> sus alertas activas (
          <code>AlertasActivas</code>, <code>alertas.tsx</code>), <code>.advertencia</code> una advertencia suelta de una página y{" "}
          <code>.error</code> el texto de un campo que no vale.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>Avisos</code>}>
          <Avisos avisos={AVISOS} />
        </Ejemplo>
        <Ejemplo nombre={<code>AlertasActivas</code>}>
          <AlertasActivas alertas={ALERTAS} ahora={AHORA_S * 1000} />
        </Ejemplo>
        <Ejemplo nombre={<code>p.advertencia</code>}>
          <p className="advertencia">La semana «2026-W60» no existe: se enseña la última.</p>
        </Ejemplo>
        <Ejemplo nombre={<code>p.error</code>}>
          <p className="error">La última copia automática falló: no hay sitio en el disco.</p>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
