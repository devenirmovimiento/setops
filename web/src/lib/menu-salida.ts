// Qué ofrece el menú de una salida (`MenuSalida`, src/app/componentes/menu-salida.tsx): al tocar
// el ventilador, el calentador o un atomizador en «Ahora» o en «Placa y composición» se
// despliega con su modo manual (Auto, Encendido, Apagado; `PUT /api/manual`) y sus dos pruebas
// (encender 5 s y parpadear 3 veces; `POST /api/prueba`). Antes eran dos secciones, «Control
// manual» y «Probar las salidas»; ahora cada salida lleva lo suyo. Sin React: lo usan las
// páginas y los tests.

import { FRIO_SUELO_C } from "./api-estacion/frio";
import { CO2_TECHO_PPM } from "./api-estacion/co2";
import { segundosDeEncender } from "./api-estacion/prueba";
import { MANUAL_DE_ARRANQUE } from "./api-estacion/manual";
import {
  apiCompatible,
  bandejaConAgua,
  co2Bloqueado,
  esIdFijo,
  motivoIncompatible,
  riegoBloqueado,
  CAPACIDADES,
  MOTIVO_TEMPERATURA_MINIMA,
  type EstadoEstacion,
  type IdActuador,
  type ModoManual,
} from "./api-estacion/tipos";
import { duracion } from "./duracion";
import type { Estacion } from "./estaciones";
import { clase } from "./explicacion";
import type { Conexion } from "./recolector";

// Lo mismo que `tieneCapacidad` y `avisoIncompatible` de estaciones.ts, aquí para que este
// archivo (y `anclaSalida`) se pueda importar desde el navegador sin arrastrar la base.
function tieneCapacidad(estacion: Pick<Estacion, "capacidades">, nombre: string): boolean {
  return estacion.capacidades?.includes(nombre) ?? false;
}

function avisoIncompatible(estacion: Pick<Estacion, "version_api">): string | null {
  return apiCompatible(estacion.version_api) ? null : motivoIncompatible(estacion.version_api!);
}

/** Una parte del menú (el modo manual o la prueba): se puede usar, o por qué no. */
export type Disponible<T> = ({ disponible: true } & T) | { disponible: false; motivo: string };

export interface OpcionesSalida {
  id: string;
  /** Modo manual: solo las cuatro de siempre, con la capacidad `manual` (firmware 0.22.0). `null`: esta salida no lo tiene. */
  manual: Disponible<{ modo: ModoManual; instalada: boolean }> | null;
  /** Encender o apagar la luz un tiempo: solo las luces, con la capacidad `luces_a_mano` (firmware 0.46.0). `null`: no es una luz o el firmware no trae el grupo. */
  luz?: Disponible<{
    modo: ModoManual;
    restante_s: number;
    /** Se regula por PWM. Falta si no se sabe. */
    regulable?: boolean;
  }> | null;
  /** Prueba de 5 s o de tres parpadeos, con la capacidad `prueba`. `pega`: por qué no ahora (minutos, no segundos). `null`: sin la capacidad. */
  prueba: Disponible<{
    pega: string | null;
    enCurso: boolean;
    /** Solo «Encender 5 s»: un deshumidificador o un aparato de frío no se parpadea, un compresor descansa 3 min entre dos encendidos; ni la válvula de CO₂, por su pausa entre pulsos. */
    sinParpadeo?: boolean;
    /** Lo que dura «Encender» en esta salida: 5 s, o 2 en la válvula de CO₂. */
    segundos: number;
  }> | null;
}

type EstacionMenu = Pick<Estacion, "id" | "capacidades" | "version_api">;
type EstadoMenu = Pick<EstadoEstacion, "actuadores" | "pausa" | "prueba" | "fuera_de_servicio" | "rellenado" | "riego" | "co2" | "control" | "sensores" | "manual" | "luces_a_mano">;

/**
 * Por qué no se puede probar ahora esa salida, o `null` si se puede. Solo lo que dura minutos:
 * una prueba en marcha son segundos y el estado que ve el panel puede tener hasta 10, así que
 * no desactiva nada (si sigue en marcha, la estación lo dice).
 */
export function impedimentoPrueba(estado: EstadoMenu, id: string, fueraPermitida: boolean): string | null {
  const a = estado.actuadores[id];
  if (!a) return "la estación no tiene esa salida";
  // La bomba bloqueada no se prueba: primero se revisa el depósito y se rearma.
  if (a.funcion === "rellenado" && estado.rellenado?.estado === "bloqueada") return "bomba bloqueada: rearmala en Configuración";
  if (a.funcion === "riego") {
    if (riegoBloqueado(estado)) return "riego bloqueado: revísalo en Mantenimiento";
    if (bandejaConAgua(estado)) return "hay agua en la bandeja";
    if (estado.riego?.tope_diario) return "tope de riego de hoy alcanzado";
  }
  // Un firmware anterior al 0.17.0 no deja probar con la caja fuera de servicio.
  if (estado.fuera_de_servicio && !fueraPermitida) return "caja fuera de servicio (hace falta el firmware 0.17.0)";
  if (estado.pausa?.activa) return "caja en pausa";
  // A mano no se prueba: la estación respondería 409 `manual`.
  const modo = esIdFijo(id) ? estado.manual?.[id as IdActuador] : undefined;
  if (modo && modo !== "auto") return "está a mano: vuelve a «Auto» para probarla";
  if ((estado.luces_a_mano?.[id]?.modo ?? "auto") !== "auto") return "está a mano: devuélvela a su horario para probarla";
  if (a.funcion === "secado") {
    if (Object.entries(estado.actuadores).some(([otro, x]) => clase(otro, x.funcion) === "atomizador" && x.encendido)) return "hay un atomizador encendido";
    if (a.bloqueo_restante_s > 0) return `su compresor descansa ${duracion(a.bloqueo_restante_s)}`;
  }
  if (a.funcion === "frio") {
    if (Object.entries(estado.actuadores).some(([otro, x]) => clase(otro, x.funcion) === "calentador" && x.encendido)) return "hay un calentador encendido";
    if (a.motivo === MOTIVO_TEMPERATURA_MINIMA) return `la caja está a ${FRIO_SUELO_C} °C o menos`;
  }
  if (a.funcion === "co2") {
    if (co2Bloqueado(estado)) return "válvula bloqueada: revísala en Mantenimiento";
    if ((estado.control.co2_ppm ?? 0) >= CO2_TECHO_PPM) return `la caja pasa de ${CO2_TECHO_PPM} ppm de CO₂: ventila antes`;
    if (Object.entries(estado.actuadores).some(([otro, x]) => clase(otro, x.funcion) === "ventilador" && x.encendido)) return "se está extrayendo aire";
    if (estado.co2?.tope_diario) return "tope de CO₂ de hoy alcanzado";
  }
  if (a.bloqueo_restante_s > 0) return `en pausa de seguridad ${duracion(a.bloqueo_restante_s)}`;
  return null;
}

/** Lo que no deja usar nada del menú: la estación sin responder o con un firmware que la web no entiende. */
function bloqueoGeneral(estacion: EstacionMenu, estado: EstadoMenu | null, conexion: Conexion): string | null {
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return `no se puede desde la web: ${incompatible}`;
  if (conexion === "desconectada" || !estado) return "la estación no responde";
  return null;
}

/**
 * Las opciones del menú de una salida, o `null` si no lleva menú (ni modo manual ni prueba en
 * este firmware, o la salida no está instalada y no es de las de siempre). `capacidades` null
 * (alta anterior, aún sin leer): sin menú.
 */
export function opcionesSalida(
  estacion: EstacionMenu,
  estado: EstadoMenu | null,
  conexion: Conexion,
  id: string,
  /** Si es una luz: si se regula por PWM, cuando se sabe (la composición o la ficha de la placa). */
  regulable?: boolean,
): OpcionesSalida | null {
  if (estacion.capacidades === null) return null;
  const fija = esIdFijo(id);
  const a = estado?.actuadores[id];
  const instalada = a?.instalado ?? false;
  const bloqueo = bloqueoGeneral(estacion, estado, conexion);

  let manual: OpcionesSalida["manual"] = null;
  if (fija) {
    manual = !tieneCapacidad(estacion, CAPACIDADES.manual)
      ? { disponible: false, motivo: "el modo manual llega con el firmware 0.22.0: actualízalo en «Firmware»" }
      : bloqueo
        ? { disponible: false, motivo: bloqueo }
        : { disponible: true, modo: (estado?.manual ?? MANUAL_DE_ARRANQUE)[id as IdActuador], instalada };
  }

  let luz: OpcionesSalida["luz"] = null;
  if (a?.funcion === "luz" && instalada) {
    const suya = estado?.luces_a_mano?.[id];
    luz = !tieneCapacidad(estacion, CAPACIDADES.luces_a_mano)
      ? { disponible: false, motivo: "encender una luz a mano llega con el firmware 0.46.0: actualízalo en «Firmware»" }
      : bloqueo
        ? { disponible: false, motivo: bloqueo }
        : { disponible: true, modo: suya?.modo ?? "auto", restante_s: suya?.restante_s ?? 0, ...(regulable === undefined ? {} : { regulable }) };
  }

  let prueba: OpcionesSalida["prueba"] = null;
  if (tieneCapacidad(estacion, CAPACIDADES.prueba) && (instalada || !estado)) {
    prueba = bloqueo
      ? { disponible: false, motivo: bloqueo }
      : {
          disponible: true,
          pega: impedimentoPrueba(estado!, id, tieneCapacidad(estacion, CAPACIDADES.prueba_fuera_de_servicio)),
          enCurso: estado!.prueba?.activa === true && estado!.prueba.actuador === id,
          segundos: segundosDeEncender(id, a?.funcion),
          ...(a?.funcion === "secado" || a?.funcion === "frio" || a?.funcion === "co2" ? { sinParpadeo: true } : {}),
        };
  }

  // Una salida añadida sin instalar no tiene nada que hacer; las de siempre conservan su modo.
  if (!manual && !prueba && !luz) return null;
  return { id, manual, prueba, ...(luz ? { luz } : {}) };
}

/** El ancla del menú de una salida: un enlace a `…/composicion#salida-<id>` lo abre. */
export function anclaSalida(id: string): string {
  return `salida-${id}`;
}
