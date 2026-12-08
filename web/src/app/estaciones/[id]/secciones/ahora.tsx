// Secciones del panel de una estación: «Ahora» (el día a día), «Diagnóstico» y las acciones
// (pausa, servicio y anotar en el diario de sus cultivos).

import Link from "@/app/componentes/enlace";
import { duracion } from "@/lib/duracion";
import { ventiladorCitaRenovacion } from "@/lib/explicacion";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { AlertasActivas } from "../../../componentes/alertas";
import { Avisos } from "../../../componentes/avisos";
import { BotonEnlace } from "../../../componentes/boton";
import { CicloDiaNoche } from "../../../componentes/ciclo-dia-noche";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { AvisosMantenimiento } from "../../../componentes/seccion-mantenimiento";
import { SeccionPausa } from "../../../componentes/seccion-pausa";
import { SeccionServicio } from "../../../componentes/seccion-servicio";
import { Tarjeta } from "../../../componentes/tarjeta";
import { TarjetaEstado } from "../../../componentes/tarjeta-estado";
import type { ContextoPanel, Pintores } from "./contexto";

function n(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

export function SeccionAhora({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo, conexion, consignas: c, ciclo, zona, fuera } = ctx;
  return (
    <Seccion id="ahora" titulo="Ahora" tituloSoloLector className="panel" data-estacion={estacion.nombre}>
      <AlertasActivas alertas={ctx.alertasArriba} ahora={ctx.ahora} />
      <Avisos avisos={ctx.avisos} />
      <AvisosMantenimiento estacionId={estacion.id} estado={ctx.mantenimiento} enlace={enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento")} />

      {vivo.estado ? (
        <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
          {conexion === "desconectada" ? (
            <p className="meta">Último estado conocido, ya no es actual:</p>
          ) : null}
          <TarjetaEstado estado={vivo.estado} consignas={c} funciones={vivo.funciones} vista="diario" />
        </Tarjeta>
      ) : null}

      {ciclo ? <CicloDiaNoche ciclo={ciclo} zona={zona} /> : null}

      {/* Cada medida ya lleva su objetivo y la frase del ventilador dice cada cuánto renueva
          el aire; aquí solo queda lo que no diga ninguna de las dos. */}
      {c && !vivo.estado ? (
        <p className="meta consignas-resumen">
          Consignas: HR {n(c.humedad.objetivo_pct)} ± {n(c.humedad.banda_pct)} % · CO₂ máx.{" "}
          {n(c.co2.maximo_ppm)} ppm · {n(c.temperatura.objetivo_c)} ± {n(c.temperatura.banda_c)} °C · renovación{" "}
          {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
        </p>
      ) : c && !fuera && !ventiladorCitaRenovacion(vivo.estado?.actuadores.ventilador, c) ? (
        <p className="meta consignas-resumen">
          Renovación del aire: {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
        </p>
      ) : null}
    </Seccion>
  );
}

export function SeccionDiagnostico({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo, conexion } = ctx;
  return (
    <Seccion id="diagnostico" titulo="Diagnóstico" className="panel" data-estacion={estacion.nombre}>
      <p className="meta" data-identidad>
        {estacion.direccion} · {estacion.mac} · firmware {vivo.estado?.version ?? estacion.version_firmware ?? "?"} ·{" "}
        {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
      </p>
      {vivo.estado ? (
        <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
          {conexion === "desconectada" ? (
            <p className="meta">Último estado conocido, ya no es actual:</p>
          ) : null}
          {/* Todo: las medidas derivadas (punto de rocío, VPD) y el pie con el diagnóstico de la placa. */}
          <TarjetaEstado estado={vivo.estado} consignas={ctx.consignas} funciones={vivo.funciones} vista="profundo" />
        </Tarjeta>
      ) : (
        <EstadoVacio>La estación todavía no ha respondido: su diagnóstico sale en cuanto lo haga.</EstadoVacio>
      )}
      <p className="meta" data-enlace-placa>
        Sus sensores, sus salidas y su salud en el último mes, en{" "}
        <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>.
      </p>
    </Seccion>
  );
}

/** Un botón «Anotar» por cultivo en curso de la caja: el diario se abre en el panel derecho del cultivo. */
export function SeccionAnotar({ ctx }: { ctx: ContextoPanel }) {
  const { cultivos, cultivo } = ctx;
  if (!cultivo) return null;
  return (
    <Seccion id="anotar" titulo="Diario de cultivo">
      <p className="fila hueco-2">
        {cultivos.map((c) => (
          <BotonEnlace key={c.id} href={`/cultivos/${c.id}?panel=anotar`}>
            {cultivos.length === 1 ? "Anotar" : `Anotar en «${c.nombre}»`}
          </BotonEnlace>
        ))}
      </p>
      <p className="meta">
        Una cosecha, una observación o un cambio de fase
        {cultivos.length === 1 ? ` de «${cultivo.nombre}»` : ": cada cultivo lleva su propio diario"}.
      </p>
    </Seccion>
  );
}

export const PINTORES_AHORA: Pintores<"ahora" | "diagnostico" | "pausa" | "servicio" | "anotar"> = {
  ahora: (ctx) => <SeccionAhora ctx={ctx} />,
  diagnostico: (ctx) => <SeccionDiagnostico ctx={ctx} />,
  pausa: (ctx) => (
    <SeccionPausa estacion={ctx.estacion} pausa={ctx.vivo.estado?.pausa} conexion={ctx.conexion} fuera={ctx.fuera} vista={ctx.vista} />
  ),
  servicio: (ctx) => (
    <SeccionServicio estacion={ctx.estacion} fuera={ctx.vivo.estado?.fuera_de_servicio} conexion={ctx.conexion} vista={ctx.vista} />
  ),
  anotar: (ctx) => <SeccionAnotar ctx={ctx} />,
};
