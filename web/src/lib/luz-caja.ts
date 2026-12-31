// La luz de una caja: ponerle el horario del perfil que se le aplica (`PUT /api/funciones`, grupo
// `luz`) y decir cómo la tiene. Lo usan los tres caminos por los que llega un perfil: el
// formulario de consignas y las acciones por lotes (src/lib/acciones-caja.ts) y los cambios de
// fase, también los de una receta (src/lib/programaciones.ts).
//
// - Un perfil sin horario de luz no la toca: ni la lee.
// - Con brillo para la luz común (src/lib/brillo-luz.ts), en una caja con la capacidad
//   `luz_regulable`, se le pone con el horario o, si el perfil no lo lleva, solo el brillo. No
//   enciende una luz apagada ni toca el de las que van por su cuenta.
// - Con brillo para cada tipo de luz (src/lib/luces-perfil.ts), en una caja que los tenga y con la
//   capacidad `luz_por_canal`, cada luz recibe el suyo. En las demás no se hace ni se dice nada.
// - Si la caja no tiene salida de luz, no es un fallo: se dice y se sigue con las consignas.
// - Se escribe antes que las consignas. Si la caja no responde, quien llama reintenta todo, y lo
//   que ya se puso no se repite: se compara con lo que tiene la placa.
// - Lo que se cambia después a mano se respeta hasta el siguiente perfil con horario.

import type { DatabaseSync } from "node:sqlite";
import { ErrorEstacion, type ClienteEstacion } from "./api-estacion/cliente";
import { admiteLuzApagada, cambioDeFunciones, combinarFunciones, luzDeSalida, tieneLuzRegulable } from "./api-estacion/funciones";
import { salidasInstaladas } from "./api-estacion/salidas";
import { CAPACIDADES, enMinuscula, type EstadoEstacion, type FuncionesEstacion, type FuncionesParciales } from "./api-estacion/tipos";
import { textoBrilloLuz } from "./brillo-luz";
import { tramoEn } from "./ciclo";
import { duracion } from "./duracion";
import { tieneCapacidad, type Estacion } from "./estaciones";
import { anotarEvento } from "./eventos";
import { mensajeDeDetalleFunciones } from "./funciones-formulario";
import { NOTA_LUZ_APAGADA, horarioDePlaca, luzParaPlaca, mismoHorario, textoHorarioLuz } from "./horario-luz";
import { lucesDePerfil, textoLucesDeCaja, textoLucesPerfil, tiposDeLuces } from "./luces-perfil";
import type { Perfil } from "./perfiles";

/** ¿Lleva la caja alguna salida de luz montada? */
export function tieneLuz(estado: Pick<EstadoEstacion, "actuadores"> | null | undefined): boolean {
  return estado ? salidasInstaladas(estado).some((s) => s.funcion === "luz") : false;
}

/**
 * ¿Hay alguna caja que conoce la luz pero no la deja siempre apagada (sin la capacidad
 * `luz_apagada`)? Con ella, los perfiles avisan de que esa caja la enciende 1 min al día.
 */
export function hayCajaSinLuzApagada(estaciones: readonly Pick<Estacion, "capacidades">[]): boolean {
  return estaciones.some((e) => tieneCapacidad(e, CAPACIDADES.luz) && !tieneCapacidad(e, CAPACIDADES.luz_apagada));
}

export type ResultadoLuz =
  | { estado: "puesta" | "igual"; funciones: FuncionesEstacion; texto: string }
  /** No se ha tocado, y por qué: la caja no lleva luz o no admite el horario. */
  | { estado: "sin_luz" | "rechazada"; texto: string };

export interface PlanLuz {
  /** Escribe el horario si la placa no lo tiene ya y lo anota en el registro de la caja. */
  aplicar: (opciones?: { ahora_s?: number; db?: DatabaseSync }) => Promise<ResultadoLuz>;
}

/**
 * Lo que un perfil cambia en las luces de una caja con esas funciones, y lo que pide, dicho para la
 * persona; `null` si no pide nada que esta caja pueda hacer. Lo usan `prepararLuz` y la vista previa
 * de las acciones por lotes.
 */
export function cambioDeLuzDePerfil(
  actuales: FuncionesEstacion,
  perfil: Pick<Perfil, "luz" | "luz_brillo_pct" | "luces">,
): { cambio: FuncionesParciales | null; pedido: string; brillo: number | null; reparto: string } | null {
  const { luz } = perfil;
  const tipos = tiposDeLuces(Object.keys(actuales.luces ?? {}));
  const luces = tipos.length > 0 ? (perfil.luces ?? null) : null;
  const brillo = tieneLuzRegulable(actuales) ? (perfil.luz_brillo_pct ?? null) : null;
  if (luz === null && !luces && brillo === null) return null;
  const comun = cambioDeFunciones(actuales, {
    luz: { ...(luz === null ? {} : luzParaPlaca(luz, admiteLuzApagada(actuales))), ...(brillo === null ? {} : { brillo_pct: brillo }) },
  });
  const propias = lucesDePerfil(actuales, { luz, luces }, { ...actuales.luz, ...comun?.luz });
  const reparto = luces ? textoLucesPerfil(luces, tipos) : "";
  return {
    cambio: comun || propias ? { ...comun, ...(propias ? { luces: propias } : {}) } : null,
    pedido: [luz === null ? "" : textoHorarioLuz(luz), brillo === null ? "" : textoBrilloLuz(brillo), reparto].filter(Boolean).join("; "),
    brillo,
    reparto,
  };
}

/**
 * Lee cómo está la luz de la caja y prepara el horario del perfil, su brillo y el de cada tipo de luz,
 * sin escribir nada; `null` si el perfil no lleva ninguno que valga en esta caja. Lanza `ErrorEstacion` si la caja no responde.
 */
export async function prepararLuz(
  estacion: Pick<Estacion, "id" | "capacidades">,
  cliente: ClienteEstacion,
  perfil: Pick<Perfil, "id" | "nombre" | "luz" | "luz_brillo_pct" | "luces">,
): Promise<PlanLuz | null> {
  const { luz } = perfil;
  // Sin horario, solo interesan los brillos: a una caja que no los admite ni se le pregunta.
  const conBrillo = perfil.luz_brillo_pct != null && tieneCapacidad(estacion, CAPACIDADES.luz_regulable);
  const conColores = Boolean(perfil.luces) && tieneCapacidad(estacion, CAPACIDADES.luz_por_canal);
  if (luz === null && !conBrillo && !conColores) return null;
  const listo = (r: ResultadoLuz): PlanLuz => ({ aplicar: async () => r });
  if (!tieneLuz(await cliente.estado())) {
    if (luz === null) return null;
    return listo({ estado: "sin_luz", texto: `La caja no tiene salida de luz: el horario del perfil (${textoHorarioLuz(luz)}) no se aplica.` });
  }
  const actuales = await cliente.funciones();
  const deLuz = cambioDeLuzDePerfil(actuales, perfil);
  if (!deLuz) return null;
  const { cambio, pedido, brillo, reparto } = deLuz;
  const deQue = luz === null ? "Las luces" : "Horario de luz";
  const rechazada = (motivo: string): ResultadoLuz => ({
    estado: "rechazada",
    texto: `La estación no admite ${luz === null ? "las luces" : "el horario de luz"} del perfil (${pedido}): ${motivo}. Sigue con el que tenía.`,
  });
  if (!cambio) return listo({ estado: "igual", funciones: actuales, texto: luz === null ? `Ya tenía sus luces así: ${pedido}.` : `Ya tenía su horario de luz: ${pedido}.` });
  const previa = combinarFunciones(actuales, cambio, Number.MAX_SAFE_INTEGER);
  if (!previa.ok) return listo(rechazada(previa.detalles.map(mensajeDeDetalleFunciones).join("; ")));
  return {
    aplicar: async ({ ahora_s, db } = {}) => {
      let nuevas: FuncionesEstacion;
      try {
        nuevas = await cliente.cambiarFunciones(cambio);
      } catch (e) {
        // No se arregla reintentando: se dice y las consignas siguen su camino.
        if (e instanceof ErrorEstacion && e.codigo === "funcion_invalida") {
          return rechazada(e.detalles.length > 0 ? e.detalles.map(mensajeDeDetalleFunciones).join("; ") : e.message);
        }
        throw e;
      }
      try {
        const antes = [luz === null ? "" : textoHorarioLuz(horarioDePlaca(actuales.luz)), brillo === null ? "" : textoBrilloLuz(actuales.luz.brillo_pct!), reparto ? textoLucesDeCaja(actuales) : ""].filter(Boolean).join("; ");
        anotarEvento(
          estacion.id,
          {
            tipo: "funciones",
            gravedad: "info",
            mensaje: `${deQue} del perfil «${perfil.nombre}»: ${pedido} (antes, ${antes})`,
            datos: { grupo: "luz", perfil: perfil.id, anterior: actuales.luz, nuevo: nuevas.luz, ...(cambio.luces ? { luces: { anterior: actuales.luces, nuevo: nuevas.luces } } : {}) },
          },
          ahora_s,
          db,
        );
      } catch (e) {
        // El cambio ya está en la placa: no se informa como fallo.
        console.error(`[setops] No se ha podido anotar el cambio de la luz: ${(e as Error).message}`);
      }
      return { estado: "puesta", funciones: nuevas, texto: `${luz === null ? "Luces" : "Horario de luz"}: ${pedido}.` };
    },
  };
}

/**
 * «luz 18 h (06:00–00:00), se apaga en 3 h 20 min»: el horario que tiene la caja y cuánto falta
 * para el cambio. Sin cuenta atrás si ahora no la manda el horario (a mano, fuera de servicio, sin
 * hora…). Si las luces van cada una a su hora, el de cada una, sin cuenta atrás. `null` si la caja no
 * lleva luz o no se ha leído su horario.
 */
export function textoLuzDeCaja(
  estado: Pick<EstadoEstacion, "actuadores"> | null | undefined,
  funciones: Pick<FuncionesEstacion, "luz" | "luces"> | null | undefined,
  ahora_s: number,
  zona: string,
): string | null {
  if (!estado || !funciones || !tieneLuz(estado)) return null;
  const luces = salidasInstaladas(estado).filter((s) => s.funcion === "luz");
  const deCada = luces.map((s) => ({ nombre: enMinuscula(s.nombre), horario: horarioDePlaca(luzDeSalida(funciones, s.id)) }));
  // Las apagadas del todo no cambian la cuenta: manda el horario de las que encienden.
  const conHoras = deCada.filter((l) => l.horario !== "apagada");
  const horario = (conHoras[0] ?? deCada[0]).horario;
  if (conHoras.some((l) => !mismoHorario(l.horario, horario))) {
    return deCada.map((l) => `${l.nombre}, ${textoHorarioLuz(l.horario).replace(/^luz /, "")}`).join("; ");
  }
  const texto = textoHorarioLuz(horario);
  if (horario === "apagada") return admiteLuzApagada(funciones) ? texto : `${texto} (${NOTA_LUZ_APAGADA})`;
  const porHorario = luces.every((s) => ["horario", "fuera_de_horario"].includes(estado.actuadores[s.id]?.motivo));
  if (!porHorario) return texto;
  // Con los límites reales del día, como el ciclo día y noche: vale también al cambiar la hora.
  const t = tramoEn({ dia_desde_min: horario.encender_min, noche_desde_min: horario.apagar_min }, ahora_s, zona);
  // En minutos enteros hacia arriba: «en 1 min», no «en 43 s».
  return `${texto}, ${t.tramo === "dia" ? "se apaga" : "se enciende"} en ${duracion(Math.ceil((t.fin - ahora_s) / 60) * 60)}`;
}
