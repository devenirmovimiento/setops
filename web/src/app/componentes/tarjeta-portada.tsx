// Tarjeta de una estación en la portada: cabecera con la conexión, alertas y avisos, el
// estado del momento con su minigráfica de 24 h y el estado frente a la consigna, y el
// cultivo en curso. Todo sale del recolector, de la caché del histórico y de la base de
// datos: ninguna petición a la placa.

import Link from "next/link";
import type { Alerta } from "@/lib/alertas";
import { diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import type { Estacion } from "@/lib/estaciones";
import type { PuntoHistorico } from "@/lib/historico";
import type { Aviso, Conexion, EstadoVivo } from "@/lib/recolector";
import { AlertasActivas } from "./alertas";
import { Avisos, EstadoConexion } from "./avisos";
import { resumenCosecha } from "./lista-cultivos";
import { InsigniaFueraDeServicio } from "./seccion-servicio";
import { TarjetaEstado } from "./tarjeta-estado";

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
  cultivo: CultivoConTotales | null;
  zona: string;
}) {
  const { estacion, conexion, vivo, avisos, alertas, ahora, historico, cultivo, zona } = props;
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
      <p className="meta">
        {estacion.direccion} · {estacion.mac} · firmware {estacion.version_firmware ?? "?"} ·{" "}
        {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
      </p>
      <AlertasActivas alertas={alertas} ahora={ahora} />
      <Avisos avisos={avisos} />
      {conexion === "conectada" && vivo.estado ? (
        <TarjetaEstado
          estado={vivo.estado}
          consignas={vivo.consignas}
          historico={historico ? { puntos: historico, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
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
      <div className="pie-tarjeta">
        <span className="enlaces-tarjeta">
          <Link href={`/estaciones/${estacion.id}`} className="enlace-panel">
            Panel e histórico →
          </Link>
          <a href={`/estaciones/${estacion.id}/exportar.csv`} className="enlace-panel" download>
            CSV de 30 días
          </a>
        </span>
        <Link href={`/estaciones/${estacion.id}/quitar`} className="discreto">
          Quitar de la lista…
        </Link>
      </div>
    </li>
  );
}
