// El estado general de una caja en una palabra: «En orden», «En orden · 1 mantenimiento», «2 avisos», «1 grave»,
// «En pausa», «Fuera de servicio», «No responde» o «Sin datos». Lo pinta `EstadoGeneral`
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
import { clase } from "./explicacion";
import type { AlertaQueToca, AvisoQueToca, CajaQueToca, ElementoQueToca, EnlaceQueToca, GravedadQueToca } from "./que-toca";
import { rutaPlaca, rutaSeccion } from "./secciones-estacion";

export type NivelEstado = "bien" | "aviso" | "grave" | "parada" | "sin-datos";

export interface EstadoGeneralCaja {
  nivel: NivelEstado;
  /** Lo que dice el chip: «En orden», «En orden · 1 mantenimiento», «2 avisos», «1 grave», «No responde»… */
  texto: string;
  /**
   * Con nivel `bien`, cuántos mantenimientos tocan (vencidos y sin posponer). No cambian el
   * nivel, pero el chip los nombra y se abre con ellos; en estrecho, el chip dice solo «1 mant.».
   */
  mantenimientos?: number;
  /** Por qué, una frase por cosa (para el `title` y el lector de pantalla). */
  motivos: string[];
  /**
   * Los mismos motivos, con su frase y a dónde ir: la lista que abre el chip. Vacía con «En
   * orden» a secas y «Sin datos» (no hay nada que mirar ni dónde arreglarlo); con «En orden ·
   * 1 mantenimiento», el mantenimiento con su enlace para apuntarlo.
   */
  detalles: DetalleEstado[];
}

/** Un motivo del estado general con lo que hace falta para actuar: qué pasa, por qué y a dónde ir. */
export interface DetalleEstado {
  /** Única entre los de la caja (la de su elemento de «Qué toca ahora»). */
  clave: string;
  gravedad: GravedadQueToca;
  titulo: string;
  /** La frase que lo explica, si la hay. */
  detalle: string | null;
  /** «Ir a la caja», «Ver su placa», «Apuntarlo»… */
  ir: EnlaceQueToca | null;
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

/** El detalle de un elemento de «Qué toca ahora»: su frase y su enlace (o, si no tiene, el de apuntarlo). */
function detalleDe(e: ElementoQueToca): DetalleEstado {
  return { clave: e.clave, gravedad: e.gravedad, titulo: e.titulo, detalle: e.detalle, ir: e.ir ?? e.apuntar };
}

/** Lo que dice el lector de pantalla y el `title`: un título por motivo. */
function titulos(detalles: DetalleEstado[]): string[] {
  return detalles.map((d) => d.titulo);
}

/**
 * El estado general. `cola` son los elementos de «Qué toca ahora» de **esta** caja que no son
 * tareas; `estado`, su último estado (para las salidas paradas por una salvaguarda); `id`, la
 * caja (para el enlace de esas salidas).
 */
export function estadoGeneral({
  id,
  conexion,
  estado,
  cola,
}: {
  id: number;
  conexion: CajaQueToca["conexion"];
  estado: EstadoEstacion | null | undefined;
  cola: ElementoQueToca[];
}): EstadoGeneralCaja {
  // Las tareas y los mantenimientos que tocan no dicen que la caja vaya mal: tienen su sitio
  // (la cola del inicio y la marca de la pestaña «Mantenimiento»). Los mantenimientos sí se
  // nombran cuando no hay nada más (abajo): «En orden» a secas solo sin nada pendiente. Los
  // pospuestos no llegan aquí: las páginas pasan a `cajaQueToca` las alertas sin posponer.
  const propios = cola.filter((e) => e.tipo !== "tarea" && e.tipo !== "mantenimiento");
  if (propios.some((e) => e.tipo === "sin_respuesta")) {
    const detalles = propios.map(detalleDe);
    return { nivel: "grave", texto: "No responde", motivos: titulos(detalles), detalles };
  }
  const sinEstado = conexion === "comprobando" || !estado;
  if (sinEstado && propios.length === 0) {
    return { nivel: "sin-datos", texto: "Sin datos", motivos: ["Aún no ha llegado su primer estado"], detalles: [] };
  }

  const graves = propios.filter((e) => e.gravedad === "grave").map(detalleDe);
  const avisos = propios.filter((e) => e.gravedad === "aviso").map(detalleDe);
  // Las salidas paradas por una salvaguarda, si su alerta no lo dice ya.
  const conAlertaDeTiempo = propios.some((e) => e.tipo === "alerta" && /tiempo máximo|sin efecto|ventilar no baja/i.test(e.titulo));
  if (!conAlertaDeTiempo && estado) {
    for (const [salida, a] of Object.entries(estado.actuadores)) {
      if (!a.instalado || !MOTIVOS_SALVAGUARDA.has(a.motivo)) continue;
      const nombre = NOMBRES_ACTUADOR[salida] ?? salida.replaceAll("_", " ");
      const sinEfecto = a.motivo === "sin_efecto";
      avisos.push({
        clave: `salvaguarda:${salida}`,
        gravedad: "aviso",
        titulo: `${nombre}: ${sinEfecto ? "parado, sin efecto" : "parado por tiempo máximo"}`,
        detalle: sinEfecto && clase(salida, a.funcion) === "ventilador"
          ? "Ventilar no baja la medida de su máximo; lo vuelve a intentar dentro de un rato."
          : sinEfecto && clase(salida, a.funcion) === "secado"
          ? "No consigue bajar la humedad: vacía su depósito y mira que esté encendido y la caja cerrada. Lo vuelve a intentar dentro de un rato."
          : sinEfecto && clase(salida, a.funcion) === "frio"
          ? "No consigue bajar la temperatura: mira que esté encendido, que eche fuera su calor y la caja cerrada. Lo vuelve a intentar dentro de un rato."
          : sinEfecto && clase(salida, a.funcion) === "co2"
          ? "Bloqueada: el CO₂ no sube al abrirla. Ventila la habitación, revisa la botella y el tubo y quita el bloqueo en «Mantenimiento»."
          : sinEfecto
          ? "Llegó a su tiempo máximo encendido sin mover la medida y descansa por seguridad."
          : "Llegó a su tiempo máximo encendido y descansa por seguridad.",
        ir: { href: `/estaciones/${id}`, texto: "Ir a la caja" },
      });
    }
  }

  if (graves.length > 0) {
    const texto = avisos.length > 0 ? `${cuantos(graves.length, "grave", "graves")} · ${cuantos(avisos.length, "aviso", "avisos")}` : cuantos(graves.length, "grave", "graves");
    const detalles = [...graves, ...avisos];
    return { nivel: "grave", texto, motivos: titulos(detalles), detalles };
  }
  if (avisos.length > 0) return { nivel: "aviso", texto: cuantos(avisos.length, "aviso", "avisos"), motivos: titulos(avisos), detalles: avisos };
  const fuera = propios.find((e) => e.tipo === "fuera_de_servicio");
  if (fuera) return { nivel: "parada", texto: "Fuera de servicio", motivos: ["No regula nada"], detalles: [detalleDe(fuera)] };
  const pausa = propios.find((e) => e.tipo === "pausa");
  if (pausa) return { nivel: "parada", texto: "En pausa", motivos: [pausa.detalle ?? "Pausa de mantenimiento"], detalles: [detalleDe(pausa)] };
  const mantenimientos = cola.filter((e) => e.tipo === "mantenimiento").map(detalleDe);
  if (mantenimientos.length > 0) {
    return {
      nivel: "bien",
      texto: `En orden · ${cuantos(mantenimientos.length, "mantenimiento", "mantenimientos")}`,
      mantenimientos: mantenimientos.length,
      motivos: titulos(mantenimientos),
      detalles: mantenimientos,
    };
  }
  return { nivel: "bien", texto: "En orden", motivos: ["Nada pendiente: sin alertas ni avisos"], detalles: [] };
}
