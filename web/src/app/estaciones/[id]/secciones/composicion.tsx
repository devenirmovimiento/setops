// Secciones de «Placa y composición» del panel de una estación: salidas y sensores con su pieza,
// pin, conmutador y estado, y la composición; y, plegadas de entrada (`SECCIONES_PLEGADAS`,
// src/lib/secciones-estacion.ts), el esquema, los cambios, la corrección del SHT45 y el consumo. La
// placa se pregunta una sola vez (con las mismas cachés de un minuto que «Instalación»; ver
// `datosPlaca` en contexto.ts), y se apunta lo que haya cambiado sin pasar por la web, en su
// composición y en el equipo del inventario.

import Link from "@/app/componentes/enlace";
import { leerConsumo } from "@/lib/actividad-datos";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { listarCambios } from "@/lib/composicion";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { tieneCapacidad } from "@/lib/estaciones";
import type { DatosPlaca } from "@/lib/placas";
import { DIAS_SALUD } from "@/lib/salud";
import { rutaPagina } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Ayuda, NoDisponible, Seccion } from "../../../componentes/compartidos";
import { FormularioConsumo } from "../../../componentes/formulario-consumo";
import { SeccionCambiosComposicion, SeccionComposicion } from "../../../componentes/seccion-composicion";
import { FormularioCorreccion } from "../../../placas/correccion";
import { BloqueEsquema } from "../../../placas/esquema";
import { BloqueSalidas, BloqueSensores } from "../../../placas/piezas";
import type { ContextoPanel, Pintores } from "./contexto";

/** La corrección del SHT45: los ajustes, de la caché del panel; la ayuda, de la comparación que ya calcula «Salud». */
export function SeccionCorreccion({
  ctx,
  correccion,
  sensor = "SHT45",
}: {
  ctx: ContextoPanel;
  correccion: ReturnType<typeof datosCorreccion>;
  /** El modelo del sensor de temperatura y humedad de la caja. */
  sensor?: string;
}) {
  const { estacion } = ctx;
  return (
    <Seccion
      id="correccion"
      titulo={`Corrección de calibración del ${sensor}`}
      ayuda={
        <Ayuda larga vista={ctx.vista}>
          Lo que se suma a la humedad y a la temperatura que mide el {sensor}. La estación regula con el valor corregido
          y el histórico lo guarda así.
        </Ayuda>
      }
    >
      {correccion.disponible ? (
        <FormularioCorreccion
          estacionId={estacion.id}
          nombre={estacion.nombre}
          sensor={sensor}
          ajustes={correccion.ajustes}
          medido={correccion.medido}
          corregido={correccion.corregido}
          ayudas={correccion.ayudas}
          dias={DIAS_SALUD}
        />
      ) : (
        <NoDisponible data-sin-correccion={correccion.motivo}>{correccion.texto}</NoDisponible>
      )}
    </Seccion>
  );
}

export function SeccionConsumo({ ctx, datos }: { ctx: ContextoPanel; datos: DatosPlaca }) {
  const { estacion } = ctx;
  // Las salidas a las que poner consumo: las de la ficha y el estado y, si la placa no
  // responde, las de la última composición vista (`conComposicionVista`, src/lib/placas.ts).
  const salidasConsumo = datos.salidas.map((x) => ({ id: x.id, funcion: x.funcion }));
  return (
    <Seccion
      id="consumo"
      titulo="Consumo de las salidas"
      className="bloque-placa"
      acciones={
        <Link href={enlaceCon(rutaPagina(estacion.id, "historico"), { rango: "30d" }, "actividad")} data-enlace-actividad>
          Ver la actividad
        </Link>
      }
      ayuda={
        <Ayuda>
          Lo que gasta cada salida encendida, para estimar la energía y el agua en la actividad de la caja (histórico,
          explorador de gráficas e informe semanal). Mira la etiqueta o la hoja del fabricante; el caudal de un
          atomizador se mide con lo que baja el depósito en una hora encendido, y el de la bomba de riego, en ml por minuto, con lo que echa en un vaso.
          El ventilador, a plena potencia: con
          PWM se cuenta la parte que gira. Vacío: sin estimar. Lo guarda la web, no la placa.
        </Ayuda>
      }
    >
      <FormularioConsumo
        estacionId={estacion.id}
        consumo={leerConsumo(estacion.id)}
        instaladas={Object.fromEntries(datos.salidas.map((x) => [x.id, x.instalada]))}
        salidas={salidasConsumo}
      />
    </Seccion>
  );
}

export const PINTORES_COMPOSICION: Pintores<
  "salidas" | "sensores" | "piezas" | "cambios" | "correccion" | "consumo" | "esquema"
> = {
  salidas: async (ctx) => {
    const [datos, { piezas }] = await Promise.all([ctx.datosPlaca(), ctx.composicionLeida()]);
    return <BloqueSalidas datos={datos} vista={ctx.vista} zona={ctx.zona} piezas={piezas} />;
  },

  sensores: async (ctx) => {
    const [datos, { piezas }] = await Promise.all([ctx.datosPlaca(), ctx.composicionLeida()]);
    return <BloqueSensores datos={datos} vista={ctx.vista} zona={ctx.zona} piezas={piezas} />;
  },

  piezas: async (ctx) => {
    const [{ ajustes, error, composicion }, datos, { piezas }] = await Promise.all([
      ajustesDelPanel(ctx.estacion, ctx.conexion),
      ctx.datosPlaca(),
      ctx.composicionLeida(),
    ]);
    return (
      <SeccionComposicion
        estacion={ctx.estacion}
        {...(composicion ? { composicion } : {})}
        error={error}
        ficha={datos.placa.ficha}
        piezas={piezas}
        {...(ajustes?.ventilador_potencia_pct !== undefined ? { potenciaVentilador: ajustes.ventilador_potencia_pct } : {})}
        {...(ajustes?.deposito_sensor !== undefined ? { depositoSensor: ajustes.deposito_sensor } : {})}
      />
    );
  },

  cambios: (ctx) => (
    <SeccionCambiosComposicion
      estacionId={ctx.estacion.id}
      cambios={listarCambios(ctx.estacion.id)}
      zona={ctx.zona}
      conPrueba={tieneCapacidad(ctx.estacion, CAPACIDADES.prueba)}
    />
  ),

  correccion: async (ctx) => {
    const [datos, leidos] = await Promise.all([ctx.datosPlaca(), ajustesDelPanel(ctx.estacion, ctx.conexion)]);
    const correccion = datosCorreccion(ctx.estacion, datos.enVivo ? datos.vivo.estado : null, leidos, ctx.saludPlaca(datos).comparaciones);
    return <SeccionCorreccion ctx={ctx} correccion={correccion} sensor={datos.sensores.find((x) => x.id === "sht45")?.nombre} />;
  },

  consumo: async (ctx) => <SeccionConsumo ctx={ctx} datos={await ctx.datosPlaca()} />,

  esquema: async (ctx) => <BloqueEsquema datos={await ctx.datosPlaca()} vista={ctx.vista} zona={ctx.zona} />,

};
