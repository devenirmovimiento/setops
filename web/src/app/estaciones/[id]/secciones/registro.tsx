// Secciones de «Registro» del panel de una estación (eventos, arranques, alertas e informe
// semanal) y la zona de peligro (prepararla para entregarla y quitarla).

import Link from "@/app/componentes/enlace";
import { alertasResueltas } from "@/lib/alertas";
import { listarEventos } from "@/lib/eventos";
import { recolector } from "@/lib/recolector";
import { EVENTOS_EN_PANEL, rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { AlertasResueltas } from "../../../componentes/alertas";
import { BotonEnlace } from "../../../componentes/boton";
import { Ayuda, Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { ListaEventos } from "../../../componentes/lista-eventos";
import { SeccionArranques } from "../../../componentes/seccion-arranques";
import type { ContextoPanel, Pintores } from "./contexto";
import { BloqueSalud } from "../../../placas/salud";

/** Cuántas alertas resueltas lee «Registro», de la última resuelta hacia atrás. */
const ALERTAS_RESUELTAS = 200;

export function SeccionEventos({ ctx }: { ctx: ContextoPanel }) {
  const eventos =
    ctx.pagina === "registro" ? listarEventos(ctx.estacion.id, { porPagina: EVENTOS_EN_PANEL }) : { eventos: [], total: 0 };
  return (
    <Seccion
      id="eventos"
      titulo="Eventos"
      acciones={
        eventos.total > 0 ? (
          <Link href={`${ctx.base}/eventos`} className="enlace-panel">
            {eventos.total > eventos.eventos.length ? `Ver los ${eventos.total} eventos` : "Ver en su página"}
          </Link>
        ) : null
      }
    >
      {eventos.eventos.length === 0 ? (
        <EstadoVacio dibujo="en-orden">
          Todavía no hay eventos. Aquí aparecen las desconexiones, los fallos de sensor, los reinicios, las pausas,
          las pruebas de salida, los cambios de servicio y los cambios de consignas desde que la web la vigila.
        </EstadoVacio>
      ) : (
        <ListaEventos eventos={eventos.eventos} zona={ctx.zona} />
      )}
    </Seccion>
  );
}

export function SeccionAlertas({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, ruta, parametros } = ctx;
  // Las últimas resueltas, en una tabla de 10 por página que se filtra y se ordena en memoria.
  const resueltas = alertasResueltas(estacion.id, ALERTAS_RESUELTAS);
  return (
    <Seccion
      id="alertas"
      titulo="Alertas"
      ayuda={
        <>
          <Ayuda>
            {ctx.alertas.length === 0
              ? "Ahora no hay ninguna alerta activa en esta estación."
              : "Las alertas activas están arriba, bajo el nombre de la estación."}{" "}
            Las de todas las cajas, con lo que se puede hacer con cada una (marcarla vista o posponerla), están en el{" "}
            <Link href="/actividad/alertas">centro de alertas</Link>.{" "}
            Salta una cuando algo lleva mal más que su espera: sin conexión, fallo de sensor, humedad, temperatura o
            CO₂ fuera de consigna, un actuador que llega a su tiempo máximo una y otra vez, un reinicio por perro
            guardián o caída de tensión o más de 3 arranques en 24 h. Con la caja fuera de servicio solo saltan las de
            conexión, fallo de sensor y reinicio.
          </Ayuda>
          <Ayuda larga>
            También avisa de lo que no es un fallo declarado pero huele a avería: un sensor congelado (la humedad o la
            temperatura repiten el mismo valor 45 min con los atomizadores o el calentador encendidos), los dos
            sensores que discrepan (más de 3 °C entre el SHT45 y el SCD40 durante 30 min), el CO₂ que no baja (el
            ventilador encendido casi toda la última media hora sin que baje 50 ppm: filtro saturado o ventilador
            parado), la WiFi débil (por debajo de −80 dBm durante 30 min) y los atomizadores forzados (en las últimas
            3 h, más del doble de lo habitual a esa hora en los 7 días anteriores con la misma consigna: depósito bajo
            o fuga de humedad).
          </Ayuda>
          <Ayuda>
            Y recuerda el mantenimiento: rellenar el depósito, cambiar el filtro o los discos, calibrar el CO₂ o limpiar la
            caja cuando pasa su recordatorio. Esas salen arriba como aviso y se resuelven al pulsar «Hecho hoy» en{" "}
            <Link href={enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento")}>
              Mantenimiento
            </Link>
            .
          </Ayuda>
        </>
      }
    >
      {resueltas.length > 0 ? (
        <>
          <h3>Resueltas</h3>
          <AlertasResueltas alertas={resueltas} zona={ctx.zona} url={{ ruta, parametros, ancla: "alertas" }} />
        </>
      ) : (
        <EstadoVacio
          dibujo={ctx.alertas.length > 0 ? null : "en-orden"}
          data-sin-resueltas
          accion={
            <BotonEnlace href="/actividad/alertas" variante="secundario">
              Ir al centro de alertas
            </BotonEnlace>
          }
        >
          Esta caja no tiene alertas resueltas.
          {ctx.alertas.length > 0
            ? ctx.alertas.length === 1
              ? " Tiene 1 alerta activa: la verás en el centro de alertas."
              : ` Tiene ${ctx.alertas.length} alertas activas: las verás en el centro de alertas.`
            : null}
        </EstadoVacio>
      )}
    </Seccion>
  );
}

export function SeccionInforme({ ctx }: { ctx: ContextoPanel }) {
  return (
    <Seccion
      id="informe"
      titulo="Informe semanal"
      ayuda={
        <Ayuda>
          Lo que pasó cada semana, de lunes a domingo: tiempo en consigna, medias y extremos, horas de cada actuador,
          alertas, reinicios y el cultivo.
        </Ayuda>
      }
    >
      <p className="enlaces-tarjeta">
        <Link href={`/informes#estacion-${ctx.estacion.id}`}>Ver el informe de la última semana</Link>
      </p>
    </Seccion>
  );
}

export function SeccionEntregar({ ctx }: { ctx: ContextoPanel }) {
  return (
    <Seccion
      id="entregar"
      titulo="Preparar para entregar"
      ayuda={
        <Ayuda>
          Para dar la caja a otra persona: comprueba en la placa el firmware, el servicio, las salidas, los sensores y la
          contraseña de actualización, ofrece lo que los arregla y prepara una ficha para imprimir. No borra nada.
        </Ayuda>
      }
    >
      <p>
        <Link href={`${ctx.base}/entregar`} className="discreto">
          Preparar para entregar…
        </Link>
      </p>
    </Seccion>
  );
}

export function SeccionQuitar({ ctx }: { ctx: ContextoPanel }) {
  return (
    <Seccion
      id="quitar"
      titulo="Quitar esta estación"
      ayuda={
        <Ayuda>
          La web deja de vigilarla y borra su histórico, sus eventos, sus alertas, su mantenimiento y sus cultivos. La estación sigue
          funcionando sola. Antes de borrar nada se enseña lo que se pierde y se pide confirmación.
        </Ayuda>
      }
    >
      <p>
        <Link href={`${ctx.base}/quitar`} className="discreto">
          Quitar de la lista…
        </Link>
      </p>
    </Seccion>
  );
}

export const PINTORES_REGISTRO: Pintores<"eventos" | "arranques" | "alertas" | "informe" | "entregar" | "quitar" | "salud"> = {
  // Cómo han ido la placa y sus sensores en los últimos 30 días.
  salud: async (ctx) => {
    const datos = await ctx.datosPlaca();
    return <BloqueSalud salud={ctx.saludPlaca(datos)} nombre={ctx.estacion.nombre} vista={ctx.vista} zona={ctx.zona} />;
  },
  eventos: (ctx) => <SeccionEventos ctx={ctx} />,
  arranques: (ctx) => (
    <SeccionArranques registro={recolector().registroArranques(ctx.estacion.id)} url={{ ruta: ctx.ruta, parametros: ctx.parametros, ancla: "arranques" }} />
  ),
  alertas: (ctx) => <SeccionAlertas ctx={ctx} />,
  informe: (ctx) => <SeccionInforme ctx={ctx} />,
  entregar: (ctx) => <SeccionEntregar ctx={ctx} />,
  quitar: (ctx) => <SeccionQuitar ctx={ctx} />,
};
