// Secciones de «Placa y composición» del panel de una estación: salidas y sensores con su pieza,
// pin, conmutador y estado, y la composición; y, plegadas de entrada (`SECCIONES_PLEGADAS`,
// src/lib/secciones-estacion.ts), el esquema, los cambios, la corrección del SHT45, el consumo y lo que da cada luz. La
// placa se pregunta una sola vez (con las mismas cachés de un minuto que «Instalación»; ver
// `datosPlaca` en contexto.ts), y se apunta lo que haya cambiado sin pasar por la web, en su
// composición y en el equipo del inventario.

import Link from "@/app/componentes/enlace";
import { leerConsumo } from "@/lib/actividad-datos";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { leerLamparas } from "@/lib/dli-datos";
import { FUENTE_FACTORES, pideMedida } from "@/lib/dli";
import { listarCambios } from "@/lib/composicion";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { tieneCapacidad } from "@/lib/estaciones";
import type { DatosPlaca } from "@/lib/placas";
import { DIAS_SALUD } from "@/lib/salud";
import { conRutaBase } from "@/lib/ruta-base";
import { rutaPagina } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Ayuda, Explicacion, NoDisponible, Seccion } from "../../../componentes/compartidos";
import { AyudaTermino } from "../../../componentes/ayuda-termino";
import { FormularioConsumo } from "../../../componentes/formulario-consumo";
import { FormularioLamparas } from "../../../componentes/formulario-lamparas";
import { SeccionCambiosComposicion, SeccionComposicion } from "../../../componentes/seccion-composicion";
import { FormularioCorreccion, FormularioCorreccion2 } from "../../../placas/correccion";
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
        <>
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
          {correccion.segundo ? (
            <FormularioCorreccion2
              estacionId={estacion.id}
              nombre={estacion.nombre}
              ajustes={correccion.ajustes}
              segundo={correccion.segundo}
              principal={sensor}
            />
          ) : null}
        </>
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

/** Lo que da cada luz de la caja, para estimar la luz diaria (src/lib/dli.ts). */
export function SeccionLamparas({ ctx, datos }: { ctx: ContextoPanel; datos: DatosPlaca }) {
  const { estacion } = ctx;
  const luces = datos.salidas.filter((x) => x.funcion === "luz" && x.instalada !== false).map((x) => x.id);
  if (luces.length === 0) return null;
  const conSensor = datos.sensores.some((x) => x.id === "bh1750" && x.instalado);
  return (
    <Seccion
      id="lamparas"
      titulo="Luz que da cada lámpara"
      className="bloque-placa"
      ayuda={
        <Ayuda>
          Para estimar la luz que recibe la planta al día (DLI) <AyudaTermino clave="dli" />.{" "}
          {conSensor
            ? "La caja mide lux: di a cuánta luz útil para la planta (PPFD) equivalen con cada lámpara. Si además pones el PPFD al 100 %, sirve también para los ratos sin sensor."
            : "La caja no lleva sensor de luz: hace falta el PPFD que da cada lámpara al 100 %. Con el horario y el brillo solos no se sabe, y no se enseña ninguna cifra."}{" "}
          Vacío: no se estima. Lo guarda la web, no la placa, y vale también para los días ya guardados.
        </Ayuda>
      }
    >
      <Explicacion resumen="Cómo se mide">
        <p className="ayuda-seccion">
          Pon un medidor PAR junto al sensor de la caja, a la altura de las plantas, con esa lámpara encendida, y copia lo que marcan los dos en
          el mismo momento. El PPFD al 100 % es lo que marca con el brillo al máximo; si mueves la lámpara, vuelve a medirlo. El sensor tiene un
          error del 20 %: la luz diaria es siempre una estimación.
        </p>
        <p className="ayuda-seccion">
          Sin medidor PAR se puede elegir el tipo de lámpara, solo entre los que tienen un valor publicado (
          <a href={conRutaBase(FUENTE_FACTORES.href)}>{FUENTE_FACTORES.texto}</a>). Para los LED blancos no hay ninguno: cambia de uno a otro, y hay que medirlo.
        </p>
        {luces.length > 1 ? (
          <p className="ayuda-seccion" data-ayuda-varias-lamparas>
            El sensor mide la suma de todas las encendidas. Si tienen el mismo dato, se usa ese; si es distinto, los lux se reparten según el PPFD al 100 % de
            cada una, así que hace falta ponerlo en todas. Si siempre se encienden juntas, lo más fiable es medir con todas encendidas y poner
            esos mismos lux y PPFD en cada una.
          </p>
        ) : null}
      </Explicacion>
      {luces.some(pideMedida) ? (
        <p className="meta" data-aviso-luz-de-color>
          Con luces rojas o azules los lux engañan: el sensor ve la luz como el ojo, que casi no ve esos colores, y la planta sí los aprovecha. Con
          ellas solo vale lo medido con un medidor PAR.
        </p>
      ) : null}
      <FormularioLamparas estacionId={estacion.id} luces={luces} lamparas={leerLamparas(estacion.id)} conSensor={conSensor} />
    </Seccion>
  );
}

export const PINTORES_COMPOSICION: Pintores<
  "salidas" | "sensores" | "piezas" | "cambios" | "correccion" | "consumo" | "lamparas" | "esquema"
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

  lamparas: async (ctx) => <SeccionLamparas ctx={ctx} datos={await ctx.datosPlaca()} />,

  esquema: async (ctx) => <BloqueEsquema datos={await ctx.datosPlaca()} vista={ctx.vista} zona={ctx.zona} />,

};
