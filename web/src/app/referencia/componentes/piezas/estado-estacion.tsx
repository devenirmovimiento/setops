import type { Consignas, EstadoActuador, EstadoEstacion } from "@/lib/api-estacion/tipos";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { EstadoConexion } from "@/app/componentes/avisos";
import { EstadoGeneral } from "@/app/componentes/estado-general";
import type { EstadoGeneralCaja } from "@/lib/estado-general";
import { InsigniaFueraDeServicio } from "@/app/componentes/seccion-servicio";
import { AHORA_S, DIA_S, PUNTOS } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { Tarjeta } from "@/app/componentes/tarjeta";

/** Las consignas de la caja de ejemplo. */
export const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 20, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 600, calentador_s: 600, pausa_s: 60 },
};

const salida = (datos: Partial<EstadoActuador> & Pick<EstadoActuador, "encendido" | "motivo">): EstadoActuador => ({
  instalado: true,
  encendido_s: 0,
  bloqueo_restante_s: 0,
  ...datos,
});

/**
 * Una caja de ejemplo trabajando: húmeda por debajo de la consigna (el atomizador A echa
 * niebla), CO₂ en consigna, el ventilador renovando al 60 % y el calentador en reposo.
 */
export const ESTADO: EstadoEstacion = {
  nombre: "caja1",
  version: "0.4.0",
  uptime_s: 3 * DIA_S + 4 * 3_600,
  wifi_rssi_dbm: -61,
  sensores: {
    sht45: { ok: true, temperatura_c: 19.6, humedad_pct: 85.4, edad_s: 2 },
    scd40: { ok: true, co2_ppm: 720, temperatura_c: 19.9, humedad_pct: 84.8, edad_s: 4 },
  },
  control: { temperatura_c: 19.6, humedad_pct: 85.4, co2_ppm: 720 },
  actuadores: {
    atomizador_a: salida({ encendido: true, motivo: "bajo_consigna", encendido_s: 40 }),
    atomizador_b: salida({ instalado: false, encendido: false, motivo: "en_consigna" }),
    ventilador: salida({ encendido: true, motivo: "renovacion", encendido_s: 25, potencia_pct: 60 }),
    calentador: salida({ encendido: false, motivo: "en_consigna" }),
  },
  fallos: [],
  diagnostico: { motivo_reinicio: "perro_guardian", memoria_libre_bytes: 182_000, memoria_minima_bytes: 160_000, ciclo_maximo_ms: 12 },
  pausa: { activa: false, restante_s: 0 },
  fuera_de_servicio: false,
};

/** La misma caja, apagada a propósito. */
const FUERA: EstadoEstacion = {
  ...ESTADO,
  fuera_de_servicio: true,
  actuadores: Object.fromEntries(
    Object.entries(ESTADO.actuadores).map(([id, a]) => [id, { ...a, encendido: false, motivo: "fuera_de_servicio" as const, encendido_s: 0 }]),
  ) as EstadoEstacion["actuadores"],
};

/** La misma caja en pausa de mantenimiento, con 12 minutos por delante. */
const PAUSA: EstadoEstacion = {
  ...ESTADO,
  pausa: { activa: true, restante_s: 12 * 60 },
  actuadores: Object.fromEntries(
    Object.entries(ESTADO.actuadores).map(([id, a]) => [id, { ...a, encendido: false, motivo: "pausa" as const, encendido_s: 0 }]),
  ) as EstadoEstacion["actuadores"],
};

/** Los estados generales del catálogo con su lista de motivos. */
const IR_CAJA = { href: "/estaciones/1", texto: "Ir a la caja" };
const GENERAL_AVISOS: EstadoGeneralCaja = {
  nivel: "aviso",
  texto: "2 avisos",
  motivos: ["Humedad fuera de consigna", "Calentador: parado por tiempo máximo"],
  detalles: [
    { clave: "alerta", gravedad: "aviso", titulo: "Humedad fuera de consigna", detalle: "Lleva 20 min por debajo de 87 %.", ir: IR_CAJA },
    {
      clave: "salvaguarda:calentador",
      gravedad: "aviso",
      titulo: "Calentador: parado por tiempo máximo",
      detalle: "Llegó a su tiempo máximo encendido y descansa por seguridad.",
      ir: IR_CAJA,
    },
  ],
};
const GENERAL_GRAVE: EstadoGeneralCaja = {
  nivel: "grave",
  texto: "1 grave",
  motivos: ["Depósito sin agua"],
  detalles: [{ clave: "sin_agua", gravedad: "grave", titulo: "Depósito sin agua", detalle: "Los atomizadores no pueden humedecer.", ir: IR_CAJA }],
};
const GENERAL_PAUSA: EstadoGeneralCaja = {
  nivel: "parada",
  texto: "En pausa",
  motivos: ["Vuelve a regular en unos 10 min."],
  detalles: [{ clave: "pausa", gravedad: "info", titulo: "En pausa de mantenimiento", detalle: "Vuelve a regular en unos 10 min.", ir: IR_CAJA }],
};

/** Sin alertas ni avisos, con un mantenimiento vencido: sigue «En orden», pero lo nombra y se abre. */
const GENERAL_MANTENIMIENTO: EstadoGeneralCaja = {
  nivel: "bien",
  texto: "En orden · 1 mantenimiento",
  mantenimientos: 1,
  motivos: ["Toca rellenar el depósito"],
  detalles: [
    {
      clave: "mantenimiento",
      gravedad: "aviso",
      titulo: "Toca rellenar el depósito",
      detalle: "Hace 9 días que no se apunta.",
      ir: { href: "/estaciones/1/mantenimiento#mantenimiento", texto: "Apuntarlo" },
    },
  ],
};

export const HISTORICO = { puntos: PUNTOS, desde_s: AHORA_S - DIA_S, hasta_s: AHORA_S };

export function CatalogoEstadoEstacion() {
  return (
    <Pieza
      id="estado-estacion"
      origen={
        <>
          <code>TarjetaEstado</code> (<code>tarjeta-estado.tsx</code>): la tarjeta principal de la web, con las medidas
          frente a su consigna, las salidas con la frase de qué hacen y por qué y, en la vista a fondo, VPD, rocío y el
          pie de diagnóstico. En la cabecera, <code>EstadoGeneral</code> (<code>estado-general.tsx</code>: ✓ en orden, ▲ avisos, ✕
          grave, ‖ parada, ○ sin datos, con la misma cola que «Qué toca ahora»; con algo que mirar, se toca y abre la lista de motivos con su enlace) y <code>EstadoConexion</code> (<code>avisos.tsx</code>), cuyo punto late
          mientras está conectada, y, si la caja está apagada a propósito, <code>InsigniaFueraDeServicio</code>{" "}
          (<code>seccion-servicio.tsx</code>). Cada cifra es un <code>ValorVivo</code> (<code>valor-vivo.tsx</code>): cuando
          cambia con el refresco en vivo, destella un momento con el color de su magnitud.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo
          nombre={
            <>
              <code>vista=&quot;diario&quot;</code>, con <code>consignas</code> e <code>historico</code>
            </>
          }
        >
          <Tarjeta titulo="caja1" nivel={3} junto={<EstadoConexion conexion="conectada" />}>
            <TarjetaEstado estado={ESTADO} consignas={CONSIGNAS} historico={HISTORICO} vista="diario" />
          </Tarjeta>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>vista=&quot;profundo&quot;</code>: con derivadas y diagnóstico
            </>
          }
        >
          <Tarjeta>
            <TarjetaEstado estado={ESTADO} consignas={CONSIGNAS} vista="profundo" />
          </Tarjeta>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>EstadoGeneral</code>: los cinco niveles (forma y texto). Con algo que mirar, se toca y abre los motivos con su
              frase y a dónde ir; un mantenimiento que toca no cambia el nivel, pero se nombra («En orden · 1 mantenimiento»)
            </>
          }
        >
          <div className="fila hueco-2">
            <EstadoGeneral general={{ nivel: "bien", texto: "En orden", motivos: ["Nada pendiente: sin alertas ni avisos"], detalles: [] }} />
            <EstadoGeneral general={GENERAL_AVISOS} />
            <EstadoGeneral general={GENERAL_GRAVE} />
            <EstadoGeneral general={GENERAL_MANTENIMIENTO} />
            <EstadoGeneral general={GENERAL_PAUSA} />
            <EstadoGeneral general={{ nivel: "sin-datos", texto: "Sin datos", motivos: ["Aún no ha llegado su primer estado"], detalles: [] }} />
          </div>
        </Ejemplo>
        <Ejemplo nombre="Fuera de servicio: no se compara con ninguna consigna">
          <Tarjeta titulo="caja2" nivel={3} junto={<InsigniaFueraDeServicio />}>
            <TarjetaEstado estado={FUERA} consignas={CONSIGNAS} vista="diario" />
          </Tarjeta>
        </Ejemplo>
        <Ejemplo nombre="En pausa de mantenimiento">
          <Tarjeta>
            <TarjetaEstado estado={PAUSA} consignas={CONSIGNAS} vista="diario" />
          </Tarjeta>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
