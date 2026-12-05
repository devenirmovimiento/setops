// Tarjeta de una estación en la portada: cabecera con la conexión, alertas y avisos, el
// estado del momento con su minigráfica de 24 h y el estado frente a la consigna, y el
// cultivo en curso. Todo sale del recolector, de la caché del histórico y de la base de
// datos: ninguna petición a la placa.
//
// En día a día (src/lib/vista.ts) se omiten, sin llegar a pintarse: la línea dirección ·
// MAC · firmware · origen, el VPD y el punto de rocío, el pie de diagnóstico (uptime, WiFi
// y último reinicio) y «CSV de 30 días». Si se añade o se quita algo de esa lista, hay que
// cambiar también `OMITIDO_PORTADA` (el pie de la portada). Quitar la estación no está
// aquí: está en su panel, en profundidad («Zona de peligro»).

import Link from "./enlace";
import type { Alerta } from "@/lib/alertas";
import { diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import type { Estacion } from "@/lib/estaciones";
import type { PuntoHistorico } from "@/lib/historico";
import type { Aviso, Conexion, EstadoVivo } from "@/lib/recolector";
import type { Vista } from "@/lib/vista";
import { AlertasActivas } from "./alertas";
import { Avisos, EstadoConexion } from "./avisos";
import { resumenCosecha } from "./lista-cultivos";
import { InsigniaFueraDeServicio } from "./seccion-servicio";
import { TarjetaEstado } from "./tarjeta-estado";
import type { Omitido } from "./vista";

/** Lo que la tarjeta solo enseña en profundidad, para el pie «En profundidad hay además». */
export const OMITIDO_PORTADA: readonly Omitido[] = [
  { texto: "la dirección, la MAC y el firmware de cada estación" },
  { texto: "el punto de rocío y el déficit de presión de vapor" },
  { texto: "el tiempo en marcha, el WiFi y el último reinicio" },
  { texto: "el CSV de 30 días" },
];

export function TarjetaPortada(props: {
  estacion: Estacion;
  conexion: Conexion;
  vivo: EstadoVivo;
  avisos: Aviso[];
  alertas: Alerta[];
  /** ms Unix del instante de la instantánea. */
  ahora: number;
  /** Últimas 24 h de la caché del histórico; `null` si no se ha leído (estación sin conexión). */
  historico: PuntoHistorico[] | null;
  /** El cultivo en curso que manda en la caja (el único, si solo hay uno). */
  cultivo: CultivoConTotales | null;
  /** Los demás cultivos en curso de la caja, si la comparten. */
  otrosCultivos?: CultivoConTotales[];
  zona: string;
  /** Sin ella, en profundidad (todo). */
  vista?: Vista;
}) {
  const { estacion, conexion, vivo, avisos, alertas, ahora, historico, cultivo, otrosCultivos = [], zona, vista = "profundo" } = props;
  const profundo = vista === "profundo";
  const ahora_s = Math.floor(ahora / 1000);
  // Lo último que dijo: fuera de servicio no cambia sola, así que vale aunque ya no responda.
  const fuera = fueraDeServicio(vivo.estado);
  return (
    <li className="tarjeta" data-estacion={estacion.nombre}>
      <div className="tarjeta-cabecera">
        <h2>
          <Link href={`/estaciones/${estacion.id}`}>{estacion.nombre}</Link>
        </h2>
        {fuera ? <InsigniaFueraDeServicio /> : null}
        <EstadoConexion conexion={conexion} />
      </div>
      {profundo ? (
        <p className="meta" data-identidad>
          {estacion.direccion} · {estacion.mac} · firmware {estacion.version_firmware ?? "?"} ·{" "}
          {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
        </p>
      ) : null}
      <AlertasActivas alertas={alertas} ahora={ahora} />
      <Avisos avisos={avisos} />
      {conexion === "conectada" && vivo.estado ? (
        <TarjetaEstado
          estado={vivo.estado}
          consignas={vivo.consignas}
          historico={historico ? { puntos: historico, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
          vista={vista}
        />
      ) : null}
      {fuera ? (
        <p className="meta">
          <Link href={`/estaciones/${estacion.id}#servicio`} className="enlace-panel">
            Volver a ponerla en servicio…
          </Link>
        </p>
      ) : null}
      {cultivo ? (
        <p className="meta cultivo-portada" data-cultivo={cultivo.nombre}>
          Cultivo en curso: <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link> · día{" "}
          {diasTranscurridos(cultivo.inicio, ahora_s, zona)} · {resumenCosecha(cultivo)}
        </p>
      ) : null}
      {otrosCultivos.map((c) => (
        <p className="meta cultivo-portada" data-cultivo={c.nombre} key={c.id}>
          Comparte la caja: <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link> · día{" "}
          {diasTranscurridos(c.inicio, ahora_s, zona)} · {resumenCosecha(c)}
        </p>
      ))}
      <div className="pie-tarjeta">
        <span className="enlaces-tarjeta">
          <Link href={`/estaciones/${estacion.id}`} className="enlace-panel">
            Panel e histórico →
          </Link>
          {profundo ? (
            <a href={`/estaciones/${estacion.id}/exportar.csv`} className="enlace-panel" download>
              CSV de 30 días
            </a>
          ) : null}
        </span>
      </div>
    </li>
  );
}
