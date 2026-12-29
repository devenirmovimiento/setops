// Tarjeta de una estación en la portada: cabecera con la conexión, alertas y avisos, el
// estado del momento con su minigráfica de 24 h y el estado frente a la consigna, y el
// cultivo en curso. Todo sale del recolector, de la caché del histórico y de la base de
// datos: ninguna petición a la placa.
//
// En día a día (`vista="diario"`, src/lib/vista.ts) se omiten, sin llegar a pintarse: la
// línea dirección · MAC · firmware · origen, el VPD y el punto de rocío, el pie de
// diagnóstico (uptime, WiFi y último reinicio) y «CSV de 30 días». Todo eso está en las
// subsecciones de la estación («Diagnóstico» e «Histórico»). Quitar la estación tampoco
// está aquí: está en su «Configuración» («Zona de peligro»).
//
// En un hueco estrecho va compacta, solo con CSS (sale igual sin JavaScript): cada aviso en un
// renglón, las salidas plegadas tras su resumen y sin el pie, porque la cabecera entera ya
// lleva a la caja.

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
import { InsigniaManual } from "./insignia-manual";
import { TarjetaEstado } from "./tarjeta-estado";
import { EstadoGeneral } from "./estado-general";
import { cajaQueToca, estadoGeneral } from "@/lib/estado-general";
import { colaQueToca } from "@/lib/que-toca";
import { Tarjeta } from "./tarjeta";
import { conRutaBase } from "@/lib/ruta-base";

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
  // El estado general, con la misma cola que el inicio (src/lib/estado-general.ts).
  const general = estadoGeneral({
    id: estacion.id,
    conexion,
    estado: vivo.estado,
    cola: colaQueToca({
      cajas: [cajaQueToca({ id: estacion.id, nombre: estacion.nombre, conexion, estado: vivo.estado, alertas, avisos })],
      tareas: [],
      inicioHoy_s: 0,
    }),
  });
  return (
    <Tarjeta
      como="li"
      data-estacion={estacion.nombre}
      titulo={estacion.nombre}
      href={`/estaciones/${estacion.id}`}
      enlace="cabecera"
      junto={
        <>
          {fuera && general.nivel === "parada" ? null : <EstadoGeneral general={general} />}
          {fuera ? <InsigniaFueraDeServicio /> : null}
          <InsigniaManual estado={vivo.estado} />
          <EstadoConexion conexion={conexion} />
        </>
      }
      pie={
        <span className="enlaces-tarjeta">
          <Link href={`/estaciones/${estacion.id}`} className="enlace-panel">
            Panel e histórico →
          </Link>
          {profundo ? (
            <a href={conRutaBase(`/estaciones/${estacion.id}/exportar.csv`)} className="enlace-panel" download>
              CSV de 30 días
            </a>
          ) : null}
        </span>
      }
    >
      {profundo ? (
        <p className="meta" data-identidad>
          {estacion.direccion} · {estacion.mac} · firmware {estacion.version_firmware ?? "?"} ·{" "}
          {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
        </p>
      ) : null}
      <AlertasActivas alertas={alertas} ahora={ahora} compactas />
      <Avisos avisos={avisos} compactos />
      {conexion === "conectada" && vivo.estado ? (
        <TarjetaEstado
          estado={vivo.estado}
          consignas={vivo.consignas}
          historico={historico ? { puntos: historico, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
          vista={vista}
          tamano="compacta"
          salidasPlegadas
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
        <p className="meta" data-cultivo={cultivo.nombre}>
          Cultivo en curso: <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link> · día{" "}
          {diasTranscurridos(cultivo.inicio, ahora_s, zona)} · {resumenCosecha(cultivo)}
        </p>
      ) : null}
      {otrosCultivos.map((c) => (
        <p className="meta" data-cultivo={c.nombre} key={c.id}>
          Comparte la caja: <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link> · día{" "}
          {diasTranscurridos(c.inicio, ahora_s, zona)} · {resumenCosecha(c)}
        </p>
      ))}
    </Tarjeta>
  );
}
