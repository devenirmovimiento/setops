// Secciones de «Configuración» del panel de una estación: consignas, luz, aire y bomba,
// plazas, instalación, nombre y token.

import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { PLAZAS } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { Ayuda, Seccion } from "../../../componentes/compartidos";
import { FormularioPlazas } from "../../../componentes/formularios-cultivo";
import { FormularioToken } from "../../../componentes/formulario-token";
import { SeccionConsignas } from "../../../componentes/seccion-consignas";
import { SeccionFunciones } from "../../../componentes/seccion-funciones";
import { SeccionInstalacion } from "../../../componentes/seccion-instalacion";
import { SeccionNombre } from "../../../componentes/seccion-nombre";
import type { ContextoPanel, Pintores } from "./contexto";

export function SeccionPlazas({ ctx }: { ctx: ContextoPanel }) {
  const { estacion } = ctx;
  return (
    <Seccion id="plazas" titulo="Plazas" ayuda={<Ayuda>Cuántos cultivos caben a la vez en la caja. Comparten su clima: las consignas las lleva el que manda.</Ayuda>}>
      <FormularioPlazas estacionId={estacion.id} plazas={estacion.plazas} maximo={PLAZAS.maximo} />
    </Seccion>
  );
}

export function SeccionToken({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, loPide } = ctx;
  return (
    <Seccion
      id="token"
      titulo="Token de la estación"
      ayuda={
        <Ayuda>
          {loPide
            ? "Esta estación solo acepta cambios de consignas, de ajustes, calibraciones del CO₂, pausas, cambios de servicio y de nombre con su token. Verla no lo necesita."
            : "Esta estación no pide token ahora mismo, pero la web guarda uno suyo: se manda con cada cambio. Quítalo si ya no lo usa."}
          {loPide && estacion.tiene_token ? " La web tiene uno guardado." : ""}
        </Ayuda>
      }
    >
      <FormularioToken estacionId={estacion.id} tieneToken={estacion.tiene_token} loPide={loPide} />
    </Seccion>
  );
}

export const PINTORES_CONFIGURACION: Pintores<"consignas" | "funciones" | "plazas" | "instalacion" | "nombre" | "token"> = {
  consignas: (ctx) => <SeccionConsignas estacion={ctx.estacion} consignas={ctx.consignas} />,

  // Lo lee el recolector (como las consignas): no pregunta a la placa.
  funciones: (ctx) => (
    <SeccionFunciones estacion={ctx.estacion} estado={ctx.vivo.estado ?? null} funciones={ctx.vivo.funciones} consignas={ctx.consignas} />
  ),

  plazas: (ctx) => <SeccionPlazas ctx={ctx} />,

  // Los ajustes de la instalación no los guarda el recolector: salen de una caché de un
  // minuto por estación, no de una petición a la placa en cada refresco de 5 s. Es lo
  // único del panel que pregunta a la placa, y solo en «Configuración» o en el panel derecho.
  instalacion: async (ctx) => {
    const { ajustes, error: errorAjustes, composicion } = await ajustesDelPanel(ctx.estacion, ctx.conexion);
    return (
      <SeccionInstalacion
        estacion={ctx.estacion}
        ajustes={ajustes}
        errorAjustes={errorAjustes}
        {...(composicion ? { composicion } : {})}
        {...(ctx.vivo.estado?.autoajuste ? { autoajuste: ctx.vivo.estado.autoajuste } : {})}
        sensorConfigurado={ctx.vivo.estado?.sensores.scd40.configurado}
      />
    );
  },

  nombre: (ctx) => (
    <SeccionNombre
      estacion={ctx.estacion}
      otrosNombres={listarEstaciones()
        .filter((e) => e.id !== ctx.estacion.id)
        .map((e) => e.nombre_red)}
      conexion={ctx.conexion}
    />
  ),

  token: (ctx) => <SeccionToken ctx={ctx} />,
};
