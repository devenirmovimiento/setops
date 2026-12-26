// Secciones de «Configuración» del panel de una estación: consignas, luz, aire y bomba,
// plazas, instalación, alertas calladas, nombre (y zona), contraseña de la caja y token.

import { volverAvisar } from "@/app/actividad/alertas/acciones";
import { Boton } from "@/app/componentes/boton";
import Link from "@/app/componentes/enlace";
import { Fecha } from "@/app/componentes/fecha";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { nombreReglaCallada } from "@/lib/alertas-calladas";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { estadoClaveDelPanel } from "@/lib/clave-caja";
import { PLAZAS } from "@/lib/cultivos";
import { listarEstaciones, tieneCapacidad } from "@/lib/estaciones";
import { llevaCo2 } from "@/lib/piezas-caja";
import { listarZonas } from "@/lib/zonas";
import { Ayuda, EstadoVacio, Seccion } from "../../../componentes/compartidos";
import { FormularioPlazas } from "../../../componentes/formularios-cultivo";
import { SeccionClave } from "../../../componentes/seccion-clave";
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

/** «Alertas de esta caja»: las reglas calladas aquí, desde cuándo y «Volver a avisar» (un formulario cada una). */
export function SeccionAlertasCaja({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, calladas, zona } = ctx;
  return (
    <Seccion
      id="alertas-caja"
      titulo="Alertas de esta caja"
      ayuda={
        <Ayuda>
          Los avisos que esta caja ya no da, porque en ella son lo normal. Se callan desde la propia alerta, en el{" "}
          <Link href="/actividad/alertas">centro de alertas</Link>, con «No avisar más de esto en {estacion.nombre}»; las
          graves (sin conexión, fallo de sensor, bomba bloqueada) no se pueden callar. Las demás cajas siguen avisando.
        </Ayuda>
      }
    >
      {calladas.length === 0 ? (
        <EstadoVacio data-sin-calladas>Esta caja avisa de todo: no tiene ninguna alerta callada.</EstadoVacio>
      ) : (
        <ul className="lista-limpia rejilla-secciones hueco-4" data-alertas-calladas={calladas.length}>
          {calladas.map((c) => (
            <li key={c.regla} className="pila hueco-2" data-callada={c.regla}>
              <strong>{nombreReglaCallada(c.regla)}</strong>
              <span className="meta">
                No avisa desde el <Fecha t={c.desde} estilo="fechaHora" zona={zona} />
                {c.nota ? <>. Entonces decía: «{c.nota}»</> : null}
              </span>
              <form action={volverAvisar}>
                <input type="hidden" name="estacion_id" value={estacion.id} />
                <input type="hidden" name="regla" value={c.regla} />
                <Boton variante="secundario" tamano="pequeno" aria-label={`Volver a avisar de «${nombreReglaCallada(c.regla)}» en ${estacion.nombre}`}>
                  Volver a avisar
                </Boton>
              </form>
            </li>
          ))}
        </ul>
      )}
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

export const PINTORES_CONFIGURACION: Pintores<"consignas" | "funciones" | "plazas" | "instalacion" | "alertas-caja" | "nombre" | "clave" | "token"> = {
  consignas: (ctx) => <SeccionConsignas estacion={ctx.estacion} consignas={ctx.consignas} />,

  // Lo lee el recolector (como las consignas). Qué salidas se regulan por PWM sale de la caché de
  // un minuto de la instalación, y solo si el firmware las regula.
  funciones: async (ctx) => {
    const { composicion } = tieneCapacidad(ctx.estacion, CAPACIDADES.luz_regulable)
      ? await ajustesDelPanel(ctx.estacion, ctx.conexion)
      : {};
    return (
      <SeccionFunciones
        estacion={ctx.estacion}
        estado={ctx.vivo.estado ?? null}
        funciones={ctx.vivo.funciones}
        consignas={ctx.consignas}
        composicion={composicion ?? null}
      />
    );
  },

  plazas: (ctx) => <SeccionPlazas ctx={ctx} />,

  // Los ajustes de la instalación no los guarda el recolector: salen de una caché de un
  // minuto por estación, no de una petición a la placa en cada refresco de 5 s. Es lo
  // único del panel que pregunta a la placa (con las funciones, que comparten su caché), y solo
  // en «Configuración» o en el panel derecho.
  instalacion: async (ctx) => {
    const { ajustes, error: errorAjustes, composicion } = await ajustesDelPanel(ctx.estacion, ctx.conexion);
    return (
      <SeccionInstalacion
        estacion={ctx.estacion}
        ajustes={ajustes}
        errorAjustes={errorAjustes}
        {...(composicion ? { composicion } : {})}
        {...(ctx.vivo.estado?.autoajuste ? { autoajuste: ctx.vivo.estado.autoajuste } : {})}
        {...(ctx.vivo.estado?.sensores.sustrato ? { sustrato: ctx.vivo.estado.sensores.sustrato } : {})}
        conCo2={llevaCo2(ctx.vivo.estado)}
        sensorConfigurado={ctx.vivo.estado?.sensores.scd40.configurado}
      />
    );
  },

  "alertas-caja": (ctx) => <SeccionAlertasCaja ctx={ctx} />,

  nombre: (ctx) => (
    <SeccionNombre
      estacion={ctx.estacion}
      otrosNombres={listarEstaciones()
        .filter((e) => e.id !== ctx.estacion.id)
        .map((e) => e.nombre_red)}
      conexion={ctx.conexion}
      zonas={listarZonas()}
    />
  ),

  // Si la caja tiene contraseña lo dice su `/api/info`, con caché de un minuto (como los ajustes).
  clave: async (ctx) => {
    // Detrás de la lectura de «Instalación» (la misma de la caché): la placa atiende las peticiones de una en una.
    await ajustesDelPanel(ctx.estacion, ctx.conexion);
    return (
      <SeccionClave
        estacion={ctx.estacion}
        clave={await estadoClaveDelPanel(ctx.estacion, ctx.conexion)}
        errorQuitar={typeof ctx.parametros.clave === "string" ? ctx.parametros.clave : null}
      />
    );
  },

  token: (ctx) => <SeccionToken ctx={ctx} />,
};
