// Lo que comparten las secciones del panel de una estación (panel.tsx): la estación, su
// estado vivo, la subpágina pedida y las lecturas perezosas de la placa. Lo lee el panel una
// vez por petición y se lo pasa a cada sección (`secciones/*.tsx`); lo que solo usa una
// sección lo calcula ella.

import { IDS_SONDAS_AGUA } from "@/lib/api-estacion/agua";
import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import { cajaQueToca, estadoGeneral } from "@/lib/estado-general";
import { colaQueToca } from "@/lib/que-toca";
import type { ReactNode } from "react";
import { alertasActivas, estaPospuesta, mantenimientosPospuestos } from "@/lib/alertas";
import { reglasCalladas } from "@/lib/alertas-calladas";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { modeloDeEstacion } from "@/lib/api-estacion/composicion";
import { estadoCiclo } from "@/lib/ciclo";
import { formatoFecha } from "@/lib/fechas";
import { composicionVista, leerPiezas, sincronizarConPlaca } from "@/lib/composicion";
import { cultivosEnCurso } from "@/lib/cultivos";
import { opcionalesDeEstado, recalcularEquipo } from "@/lib/equipo";
import { pideToken, type Estacion } from "@/lib/estaciones";
import { actualizacionPara } from "@/lib/firmware-disponible";
import { firmwareFallido } from "@/lib/firmware-fallido";
import { RANGOS_HISTORICO, esRangoHistorico, type RangoHistorico } from "@/lib/historico";
import { estadoMantenimientoEnCache } from "@/lib/mantenimiento";
import { placaDeLaEstacion } from "@/lib/placa-en-cache";
import { componerPlaca, type DatosPlaca } from "@/lib/placas";
import { listarProgramaciones } from "@/lib/programaciones";
import { lineaDeTiempo } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import { saludDeLaPlaca, type SaludPlaca } from "@/lib/salud";
import { nivelDePagina, rutaPagina, type IdSeccionEstacion, type PaginaEstacion } from "@/lib/secciones-estacion";
import { zonaHoraria } from "@/lib/zona-horaria";

export type ParametrosBusqueda = Record<string, string | string[] | undefined>;

/** Lo que necesita cada sección del panel para pintarse. */
export type ContextoPanel = Awaited<ReturnType<typeof contextoPanel>>;

/** El contenido de una sección: solo se calcula si la sección se pinta. */
export type PintarSeccion = (ctx: ContextoPanel) => ReactNode | Promise<ReactNode>;

/** Las secciones de un archivo de `secciones/`, por su `id` de src/lib/secciones-estacion.ts. */
export type Pintores<K extends IdSeccionEstacion = IdSeccionEstacion> = Record<K, PintarSeccion>;

export async function contextoPanel(estacion: Estacion, pagina: PaginaEstacion, parametros: ParametrosBusqueda) {
  // Nivel de detalle de la subpágina: «Ahora» es la del día a día; las demás llevan todo.
  const vista = nivelDePagina(pagina);
  const rango: RangoHistorico = pagina === "historico" && esRangoHistorico(parametros.rango) ? parametros.rango : "24h";
  const { vivo, conexion, avisos, ahora } = await recolector().instantanea(estacion);
  const hasta_s = Math.floor(ahora / 1000);
  const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
  const zona = zonaHoraria();
  // Los cultivos en curso de la caja: primero el que manda en sus consignas.
  const cultivos = cultivosEnCurso(estacion.id);
  const alertas = alertasActivas(estacion.id);
  const masNuevo = actualizacionPara(estacion);
  // Si esa versión ya falló en esta caja no se ofrece: se dice, y se espera a la siguiente.
  const firmwareQueFallo = masNuevo ? firmwareFallido(estacion.id, masNuevo.version) : null;
  const actualizacionPendiente = firmwareQueFallo ? null : masNuevo;

  // Lo de la placa («Placa y composición»), leído una sola vez para todas sus secciones: la
  // ficha (caché de un minuto) junto al estado del recolector, su salud de 30 días y su
  // composición. Leerla apunta lo que haya cambiado sin pasar por la web (composición y
  // equipo del inventario, src/lib/equipo.ts). Si la placa no contesta y no hay ficha ni estado,
  // las salidas y los sensores salen de la última composición vista (`conComposicionVista`).
  let placaLeida: Promise<DatosPlaca> | null = null;
  const datosPlaca = () =>
    (placaLeida ??= placaDeLaEstacion(estacion, conexion).then((placa) =>
      componerPlaca(estacion, { vivo, conexion, ahora }, placa, actualizacionPendiente, composicionVista(estacion.id)),
    ));
  let salud: SaludPlaca | null = null;
  const saludPlaca = (datos: DatosPlaca) =>
    (salud ??= saludDeLaPlaca(estacion.id, {
      sustratoInstalado: datos.sensores.find((x) => x.id === "sustrato")?.instalado ?? null,
      luzInstalado: datos.sensores.find((x) => x.id === "bh1750")?.instalado ?? null,
      sueloInstaladas: IDS_SONDAS_SUELO.filter((id) => datos.sensores.some((x) => x.id === id && x.instalado)),
      aguaInstaladas: IDS_SONDAS_AGUA.filter((id) => datos.sensores.some((x) => x.id === id && x.instalado)),
      scd40Instalado: datos.sensores.find((x) => x.id === "scd40")?.instalado ?? null,
    }));
  let composicionPromesa: Promise<{ piezas: ReturnType<typeof leerPiezas> }> | null = null;
  const composicionLeida = () =>
    (composicionPromesa ??= Promise.all([ajustesDelPanel(estacion, conexion), datosPlaca()]).then(([{ composicion }, datos]) => {
      if (composicion) {
        try {
          sincronizarConPlaca(estacion.id, modeloDeEstacion(composicion));
        } catch (e) {
          console.error(`[setops] No se ha podido comparar la composición de ${estacion.nombre}: ${(e as Error).message}`);
        }
      }
      try {
        const deFicha = datos.placa.ficha?.sensores;
        recalcularEquipo(estacion.id, {
          ...opcionalesDeEstado(datos.enVivo ? vivo.estado : null),
          ...(deFicha ? { deposito: deFicha.deposito.instalado, sustrato: deFicha.sustrato.instalado, modeloCo2: deFicha.scd40.modelo } : {}),
        });
      } catch (e) {
        console.error(`[setops] No se ha podido poner al día el equipo de ${estacion.nombre}: ${(e as Error).message}`);
      }
      return { piezas: leerPiezas(estacion.id) };
    }));

  return {
    estacion,
    pagina,
    vista,
    profundo: vista === "profundo",
    parametros,
    /** La primera subpágina: de ella cuelgan las demás, los eventos y quitar. */
    base: rutaPagina(estacion.id, "ahora"),
    ruta: rutaPagina(estacion.id, pagina),
    rango,
    // Un mapa de calor o una distribución de un solo día dicen poco: como poco, 30 días.
    rangoPatrones: (rango === "24h" || rango === "7d" ? "30d" : rango) as RangoHistorico,
    vivo,
    conexion,
    avisos,
    ahora,
    hasta_s,
    desde_s: hasta_s - segundos,
    segundos,
    cubo_s,
    zona,
    // Ciclo día y noche de la caja, si el perfil en vigor lo tiene (src/lib/ciclo.ts).
    ciclo: estadoCiclo(estacion.id, hasta_s, zona),
    cultivos,
    cultivo: cultivos[0] ?? null,
    lineas: new Map(cultivos.map((c) => [c.id, lineaDeTiempo(listarProgramaciones(c.id), hasta_s, zona)])),
    consignas: vivo.consignas,
    alertas,
    // Las reglas de alerta calladas en esta caja: «Configuración» las lista y «Diagnóstico» lo dice.
    calladas: reglasCalladas(estacion.id),
    // Lo que toca de mantenimiento sale arriba como aviso (con caché de un minuto: suma horas
    // de actividad). Sus alertas no se repiten encima: dicen lo mismo.
    mantenimiento: estadoMantenimientoEnCache(estacion.id),
    // Los tipos de mantenimiento con su alerta pospuesta, y hasta cuándo: no salen como aviso
    // ni marcan la pestaña «Mantenimiento» hasta que vence el plazo (una línea discreta lo dice).
    mantenimientoPospuesto: mantenimientosPospuestos(alertas, hasta_s),
    // Tampoco las pospuestas en el centro de alertas (/actividad/alertas), hasta que venza su plazo.
    alertasArriba: alertas.filter((a) => a.regla !== "mantenimiento" && !estaPospuesta(a, hasta_s)),
    // El estado general de la caja (src/lib/estado-general.ts), con la misma cola que el inicio.
    general: estadoGeneral({
      id: estacion.id,
      conexion,
      estado: vivo.estado,
      cola: colaQueToca({
        cajas: [
          cajaQueToca({
            id: estacion.id,
            nombre: estacion.nombre,
            conexion,
            estado: vivo.estado,
            alertas: alertas.filter((a) => !estaPospuesta(a, hasta_s)),
            avisos,
          }),
        ],
        tareas: [],
        inicioHoy_s: 0,
      }),
    }),
    loPide: pideToken(estacion),
    fuera: fueraDeServicio(vivo.estado),
    fechaHora: formatoFecha("fechaHora", zona),
    actualizacionPendiente,
    firmwareQueFallo,
    datosPlaca,
    saludPlaca,
    composicionLeida,
  };
}
