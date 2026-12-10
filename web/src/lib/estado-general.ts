// El estado general de una caja en una palabra: «En orden», «2 avisos», «1 grave», «En pausa»,
// «Fuera de servicio», «No responde» o «Sin datos». Lo pinta `EstadoGeneral`
// (src/app/componentes/estado-general.tsx) en la cabecera de la estación, en la tesela de cada
// caja del inicio y en «Estaciones».
//
// No es otra regla: sale de la misma cola que «Qué toca ahora» (`colaQueToca`,
// src/lib/que-toca.ts) —lo que no responde, el depósito sin agua, las alertas, los avisos del
// recolector, la pausa y el fuera de servicio—, así la estación y el inicio dicen lo mismo. Le
// suma las salidas paradas por una salvaguarda (tiempo máximo o sin efecto), que se ven en la
// lista de salidas antes de que salte su alerta. Una medida suelta fuera de su banda **no**
// cuenta: con la niebla a ráfagas entra y sale cada minuto, y el chip parpadearía; para eso
// está la alerta de humedad o temperatura, que espera a que dure, y la tesela de la medida.
//
// Sin React ni base de datos: lo prueban tests/estado-general.test.ts.

import { NOMBRES_ACTUADOR, depositoSinAgua, fueraDeServicio, type EstadoEstacion } from "./api-estacion/tipos";
import type { AlertaQueToca, AvisoQueToca, CajaQueToca, ElementoQueToca } from "./que-toca";
import { rutaPlaca, rutaSeccion } from "./secciones-estacion";

export type NivelEstado = "bien" | "aviso" | "grave" | "parada" | "sin-datos";

export interface EstadoGeneralCaja {
  nivel: NivelEstado;
  /** Lo que dice el chip: «En orden», «2 avisos», «1 grave», «No responde»… */
  texto: string;
  /** Por qué, una frase por cosa (para el `title` y el lector de pantalla). */
  motivos: string[];
}

/** La forma de cada nivel, para leerlo sin color. */
export const FORMA_NIVEL: Record<NivelEstado, string> = {
  bien: "✓",
  aviso: "▲",
  grave: "✕",
  parada: "‖",
  "sin-datos": "○",
};

/** Motivos de una salida que la paran por seguridad y que la persona tiene que mirar. */
const MOTIVOS_SALVAGUARDA = new Set(["tiempo_maximo", "sin_efecto"]);

/**
 * La caja como la pide `colaQueToca`, con lo que ya sabe la página (el inicio y la estación lo
 * arman igual, así los dos dicen lo mismo).
 */
export function cajaQueToca({
  id,
  nombre,
  conexion,
  estado,
  alertas,
  avisos,
}: {
  id: number;
  nombre: string;
  conexion: CajaQueToca["conexion"];
  estado: EstadoEstacion | null | undefined;
  alertas: AlertaQueToca[];
  avisos: AvisoQueToca[];
}): CajaQueToca {
  const conectada = conexion === "conectada";
  return {
    id,
    nombre,
    conexion,
    alertas,
    avisos,
    sinAgua: conectada && depositoSinAgua(estado ?? null),
    fueraDeServicio: conectada && estado ? fueraDeServicio(estado) : false,
    pausa_s: conectada && estado?.pausa?.activa ? estado.pausa.restante_s : null,
    rutas: {
      caja: `/estaciones/${id}`,
      placa: rutaPlaca(id),
      mantenimiento: `${rutaSeccion(id, "mantenimiento")}#mantenimiento`,
    },
  };
}

function cuantos(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/**
 * El estado general. `cola` son los elementos de «Qué toca ahora» de **esta** caja que no son
 * tareas; `estado`, su último estado (para las salidas paradas por una salvaguarda).
 */
export function estadoGeneral({
  conexion,
  estado,
  cola,
}: {
  conexion: CajaQueToca["conexion"];
  estado: EstadoEstacion | null | undefined;
  cola: ElementoQueToca[];
}): EstadoGeneralCaja {
  // Las tareas y los mantenimientos que tocan no dicen que la caja vaya mal: tienen su sitio
  // (la cola del inicio y la marca de la pestaña «Mantenimiento»).
  const propios = cola.filter((e) => e.tipo !== "tarea" && e.tipo !== "mantenimiento");
  if (propios.some((e) => e.tipo === "sin_respuesta")) {
    return { nivel: "grave", texto: "No responde", motivos: propios.map((e) => e.titulo) };
  }
  const sinEstado = conexion === "comprobando" || !estado;
  if (sinEstado && propios.length === 0) {
    return { nivel: "sin-datos", texto: "Sin datos", motivos: ["Aún no ha llegado su primer estado"] };
  }

  const graves = propios.filter((e) => e.gravedad === "grave").map((e) => e.titulo);
  const avisos = propios.filter((e) => e.gravedad === "aviso").map((e) => e.titulo);
  // Las salidas paradas por una salvaguarda, si su alerta no lo dice ya.
  const conAlertaDeTiempo = propios.some((e) => e.tipo === "alerta" && /tiempo máximo|sin efecto/i.test(e.titulo));
  if (!conAlertaDeTiempo && estado) {
    for (const [id, a] of Object.entries(estado.actuadores)) {
      if (!a.instalado || !MOTIVOS_SALVAGUARDA.has(a.motivo)) continue;
      const nombre = NOMBRES_ACTUADOR[id] ?? id.replaceAll("_", " ");
      avisos.push(`${nombre}: ${a.motivo === "sin_efecto" ? "parado, sin efecto" : "parado por tiempo máximo"}`);
    }
  }

  if (graves.length > 0) {
    const texto = avisos.length > 0 ? `${cuantos(graves.length, "grave", "graves")} · ${cuantos(avisos.length, "aviso", "avisos")}` : cuantos(graves.length, "grave", "graves");
    return { nivel: "grave", texto, motivos: [...graves, ...avisos] };
  }
  if (avisos.length > 0) return { nivel: "aviso", texto: cuantos(avisos.length, "aviso", "avisos"), motivos: avisos };
  if (propios.some((e) => e.tipo === "fuera_de_servicio")) return { nivel: "parada", texto: "Fuera de servicio", motivos: ["No regula nada"] };
  if (propios.some((e) => e.tipo === "pausa")) {
    const p = propios.find((e) => e.tipo === "pausa");
    return { nivel: "parada", texto: "En pausa", motivos: [p?.detalle ?? "Pausa de mantenimiento"] };
  }
  return { nivel: "bien", texto: "En orden", motivos: ["Nada pendiente: sin alertas ni avisos"] };
}
