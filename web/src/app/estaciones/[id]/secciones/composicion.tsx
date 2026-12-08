// Secciones de «Placa y composición» del panel de una estación: lo del día a día arriba
// (salidas y sensores con su pieza, pin, conmutador y estado), lo demás plegado debajo. La
// placa se pregunta una sola vez (con las mismas cachés de un minuto que «Instalación»; ver
// `datosPlaca` en contexto.ts), y se apunta lo que haya cambiado sin pasar por la web, en su
// composición y en el equipo del inventario.

import Link from "@/app/componentes/enlace";
import { leerConsumo } from "@/lib/actividad-datos";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { fotoVista, listarCambios } from "@/lib/composicion";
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
import { BloqueSalud } from "../../../placas/salud";
import { BloquePlaca, BloqueSalidas, BloqueSensores } from "../../../placas/piezas";
import type { ContextoPanel, Pintores } from "./contexto";

/** La corrección del SHT45: los ajustes, de la caché del panel; la ayuda, de la comparación que ya calcula «Salud». */
export function SeccionCorreccion({
  ctx,
  correccion,
}: {
  ctx: ContextoPanel;
  correccion: ReturnType<typeof datosCorreccion>;
}) {
  const { estacion } = ctx;
  return (
    <Seccion
      id="correccion"
      titulo="Corrección de calibración del SHT45"
      ayuda={
        <Ayuda larga vista={ctx.vista}>
          Lo que se suma a la humedad y a la temperatura que mide el SHT45. La estación regula con el valor corregido
          y el histórico lo guarda así.
        </Ayuda>
      }
    >
      {correccion.disponible ? (
        <FormularioCorreccion
          estacionId={estacion.id}
          nombre={estacion.nombre}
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
  // responde, las añadidas de la última composición vista (src/lib/composicion.ts).
  const salidasConsumo = [
    ...datos.salidas.map((x) => ({ id: x.id, funcion: x.funcion })),
    ...Object.entries(fotoVista(estacion.id) ?? {})
      .filter(([id, f]) => typeof f.funcion === "string" && !datos.salidas.some((x) => x.id === id))
      .map(([id, f]) => ({ id, funcion: f.funcion as string })),
  ];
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
          atomizador se mide con lo que baja el depósito en una hora encendido. El ventilador, a plena potencia: con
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
  "salidas" | "sensores" | "piezas" | "cambios" | "correccion" | "consumo" | "esquema" | "placa" | "salud"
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
    return <SeccionCorreccion ctx={ctx} correccion={correccion} />;
  },

  consumo: async (ctx) => <SeccionConsumo ctx={ctx} datos={await ctx.datosPlaca()} />,

  esquema: async (ctx) => <BloqueEsquema datos={await ctx.datosPlaca()} vista={ctx.vista} zona={ctx.zona} />,

  placa: async (ctx) => <BloquePlaca datos={await ctx.datosPlaca()} vista={ctx.vista} zona={ctx.zona} />,

  salud: async (ctx) => {
    const datos = await ctx.datosPlaca();
    return <BloqueSalud salud={ctx.saludPlaca(datos)} nombre={ctx.estacion.nombre} vista={ctx.vista} zona={ctx.zona} />;
  },
};
