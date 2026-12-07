// El formulario «Qué conmuta cada salida» (Configuración → Instalación) sin React: de la
// composición de la estación (`GET /api/composicion`) a lo que enseña, de lo que se envía a
// lo que se pide a la placa, cómo se describe un cambio y qué se dice de cada error.

import { cambioDeComposicion, esConmutador, NOMBRES_CONMUTADOR, type Composicion } from "@/lib/api-estacion/composicion";
import {
  IDS_ACTUADOR,
  NOMBRES_ACTUADOR,
  type ComposicionEstacion,
  type Conmutador,
  type IdActuador,
} from "@/lib/api-estacion/tipos";
import { PIEZAS_CONMUTADOR, piezaConmutador, piezaDe } from "@/lib/componentes/catalogo";

/** Opción del desplegable de una salida que no es una pieza del catálogo. */
export const SIN_DECLARAR = "sin_declarar";
/** Prefijo de la opción «lo guardado» cuando no corresponde a ninguna pieza del catálogo. */
const PREFIJO_TIPO = "tipo:";

/** Lo que el formulario lleva de una salida. */
export interface ValorSalida {
  /** Lo elegido en el desplegable: `sin_declarar`, el `id` de una pieza o `tipo:<conmutador>`. */
  opcion: string;
  conmutador: Conmutador;
  activoBajo: boolean;
}

export type ValoresComposicion = Record<IdActuador, ValorSalida>;

/** La opción del desplegable que corresponde a un conmutador con su polaridad. */
export function opcionDe(conmutador: Conmutador, activoBajo: boolean): string {
  if (conmutador === "sin_declarar") return SIN_DECLARAR;
  return piezaDe(conmutador, activoBajo)?.id ?? `${PREFIJO_TIPO}${conmutador}`;
}

export function valoresComposicionDesde(c: ComposicionEstacion): ValoresComposicion {
  return Object.fromEntries(
    IDS_ACTUADOR.map((id) => {
      const s = c.salidas[id];
      return [id, { opcion: opcionDe(s.conmutador, s.activo_bajo), conmutador: s.conmutador, activoBajo: s.activo_bajo }];
    }),
  ) as ValoresComposicion;
}

/**
 * Lo que pasa al elegir otra opción: una pieza fija el conmutador y propone su polaridad;
 * `sin_declarar` y lo guardado conservan la polaridad que había.
 */
export function elegirOpcion(actual: ValorSalida, opcion: string): ValorSalida {
  const pieza = piezaConmutador(opcion);
  if (pieza) return { opcion, conmutador: pieza.conmutador, activoBajo: pieza.activoBajo };
  if (opcion === SIN_DECLARAR) return { opcion, conmutador: "sin_declarar", activoBajo: actual.activoBajo };
  const tipo = opcion.startsWith(PREFIJO_TIPO) ? opcion.slice(PREFIJO_TIPO.length) : "";
  return esConmutador(tipo) ? { opcion, conmutador: tipo, activoBajo: actual.activoBajo } : actual;
}

/** Las opciones del desplegable de una salida: sin declarar, las piezas y, si hace falta, lo guardado. */
export function opcionesDe(guardado: ValorSalida): { valor: string; texto: string }[] {
  const opciones = [
    { valor: SIN_DECLARAR, texto: "Sin declarar" },
    ...PIEZAS_CONMUTADOR.map((p) => ({ valor: p.id, texto: p.nombre })),
  ];
  if (guardado.opcion.startsWith(PREFIJO_TIPO)) {
    opciones.push({
      valor: guardado.opcion,
      texto: `Lo guardado: ${NOMBRES_CONMUTADOR[guardado.conmutador]}, activo a nivel ${guardado.activoBajo ? "bajo" : "alto"}`,
    });
  }
  return opciones;
}

export function mismosValores(a: ValoresComposicion, b: ValoresComposicion): boolean {
  return IDS_ACTUADOR.every((id) => a[id].conmutador === b[id].conmutador && a[id].activoBajo === b[id].activoBajo);
}

export function composicionDe(v: ValoresComposicion): Composicion {
  return {
    conmutadores: Object.fromEntries(IDS_ACTUADOR.map((id) => [id, v[id].conmutador])) as Record<IdActuador, Conmutador>,
    activasBajo: IDS_ACTUADOR.filter((id) => v[id].activoBajo),
  };
}

export function composicionDeEstacion(c: ComposicionEstacion): Composicion {
  return composicionDe(valoresComposicionDesde(c));
}

/**
 * Lee lo enviado: `conmutador_<id>` y la casilla `bajo_<id>` de cada salida. `null` si
 * falta un conmutador o no es uno de los conocidos.
 */
export function leerFormularioComposicion(datos: FormData): Composicion | null {
  const conmutadores = {} as Record<IdActuador, Conmutador>;
  for (const id of IDS_ACTUADOR) {
    const v = datos.get(`conmutador_${id}`);
    if (!esConmutador(v)) return null;
    conmutadores[id] = v;
  }
  return { conmutadores, activasBajo: IDS_ACTUADOR.filter((id) => datos.get(`bajo_${id}`) !== null) };
}

/** «relé, activo a nivel alto»: lo que dice una salida para la persona. */
export function textoSalida(conmutador: Conmutador, activoBajo: boolean): string {
  const pieza = piezaDe(conmutador, activoBajo);
  const polaridad = `activo a nivel ${activoBajo ? "bajo" : "alto"}`;
  if (conmutador === "sin_declarar") return `${NOMBRES_CONMUTADOR.sin_declarar} (${polaridad})`;
  return pieza ? `${pieza.nombre} (${polaridad})` : `${NOMBRES_CONMUTADOR[conmutador]} (${polaridad})`;
}

/** Cada salida que cambia, en una frase: «Ventilador: sin declarar (…) → Relé KY-019 (…)». */
export function describirCambiosComposicion(antes: Composicion, despues: Composicion): string[] {
  const cambio = cambioDeComposicion(antes, despues);
  if (!cambio) return [];
  return IDS_ACTUADOR.filter((id) => cambio.salidas[id]).map(
    (id) =>
      `${NOMBRES_ACTUADOR[id]}: ${textoSalida(antes.conmutadores[id], antes.activasBajo.includes(id))} → ${textoSalida(
        despues.conmutadores[id],
        despues.activasBajo.includes(id),
      )}`,
  );
}

/** Las salidas instaladas que no tienen declarado qué las conmuta, por su nombre. */
export function salidasSinDeclarar(c: ComposicionEstacion): string[] {
  return IDS_ACTUADOR.filter((id) => c.salidas[id].instalada && c.salidas[id].conmutador === "sin_declarar").map(
    (id) => NOMBRES_ACTUADOR[id],
  );
}

/**
 * Texto para la persona de un error al cambiar la composición, por su `codigo`
 * (docs/api.md). `mensajeEstacion` es el `mensaje` que manda la estación, de respaldo.
 */
export function mensajeErrorComposicion(codigo: string, mensajeEstacion: string): string {
  switch (codigo) {
    case "composicion_protegida":
      return (
        "Esta estación no tiene contraseña de actualización, así que no deja cambiar qué conmuta cada salida " +
        "por la red. Ponle una en su portal de configuración. No se ha cambiado nada."
      );
    case "composicion_invalida":
      return `La estación no ha aceptado la composición: ${mensajeEstacion}. No se ha cambiado nada.`;
    case "no_autorizado":
      return `No se ha cambiado nada: ${mensajeEstacion}.`;
    case "tiempo_agotado":
      return (
        "La estación no ha respondido a tiempo y no se sabe si ha guardado el cambio. Si lo guardó, se está " +
        "reiniciando: espera unos segundos y mira aquí qué tiene declarado cada salida."
      );
    case "sin_conexion":
      return "No se puede conectar con la estación; no se ha cambiado nada.";
    case "ocupado":
      return "La estación está ocupada (arrancando o atendiendo otra petición). No se ha cambiado nada; reinténtalo en unos segundos.";
    default:
      return `No se ha podido cambiar la composición: ${mensajeEstacion}. La estación sigue con la que tenía.`;
  }
}
