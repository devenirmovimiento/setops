// El riego de una caja: ponerle el umbral del perfil que se le aplica (`PUT /api/funciones`, campo
// `riego.umbral_pct`). Mismos caminos y mismas reglas que la luz (src/lib/luz-caja.ts): un perfil sin
// umbral no lo toca, una caja sin riego no es un fallo (se dice y se sigue) y se escribe antes que las
// consignas. Solo cambia el umbral: ni enciende el riego, ni su modo, ni sus límites.

import type { DatabaseSync } from "node:sqlite";
import { ErrorEstacion, type ClienteEstacion } from "./api-estacion/cliente";
import { combinarFunciones } from "./api-estacion/funciones";
import { salidasInstaladas } from "./api-estacion/salidas";
import type { EstadoEstacion, FuncionesEstacion } from "./api-estacion/tipos";
import { anotarEvento } from "./eventos";
import { mensajeDeDetalleFunciones } from "./funciones-formulario";
import type { Perfil } from "./perfiles";
import { textoUmbralRiego } from "./umbral-riego";

/** ¿Lleva la caja una bomba de riego montada? */
export function tieneRiego(estado: Pick<EstadoEstacion, "actuadores"> | null | undefined): boolean {
  return estado ? salidasInstaladas(estado).some((s) => s.funcion === "riego") : false;
}

export type ResultadoRiego =
  | { estado: "puesto" | "igual"; funciones: FuncionesEstacion; texto: string }
  /** No se ha tocado, y por qué: la caja no lleva riego o no admite el umbral. */
  | { estado: "sin_riego" | "rechazado"; texto: string };

export interface PlanRiego {
  /** Escribe el umbral si la placa no lo tiene ya y lo anota en el registro de la caja. */
  aplicar: (opciones?: { ahora_s?: number; db?: DatabaseSync }) => Promise<ResultadoRiego>;
}

/**
 * Lee cómo está el riego de la caja y prepara el umbral del perfil, sin escribir nada; `null` si el
 * perfil no lleva. Lanza `ErrorEstacion` si la caja no responde.
 */
export async function prepararRiego(
  estacionId: number,
  cliente: ClienteEstacion,
  perfil: Pick<Perfil, "id" | "nombre" | "riego_umbral_pct">,
): Promise<PlanRiego | null> {
  const umbral = perfil.riego_umbral_pct ?? null;
  if (umbral === null) return null;
  const pedido = textoUmbralRiego(umbral);
  const listo = (r: ResultadoRiego): PlanRiego => ({ aplicar: async () => r });
  const sinRiego = () => listo({ estado: "sin_riego", texto: `La caja no lleva bomba de riego: el umbral del perfil (${pedido}) no se aplica.` });
  if (!tieneRiego(await cliente.estado())) return sinRiego();
  const actuales = await cliente.funciones();
  const antes = actuales.riego;
  if (!antes) return sinRiego();
  const nota = antes.modo === "humedad" ? "" : " (ahora no riega por humedad: contará cuando la pongas en ese modo)";
  if (antes.umbral_pct === umbral) return listo({ estado: "igual", funciones: actuales, texto: `Ya tenía su umbral de riego: ${pedido}${nota}.` });
  const rechazado = (motivo: string): ResultadoRiego => ({
    estado: "rechazado",
    texto: `La estación no admite el umbral de riego del perfil (${pedido}): ${motivo}. Sigue con el que tenía.`,
  });
  const cambio = { riego: { umbral_pct: umbral } };
  const previa = combinarFunciones(actuales, cambio, Number.MAX_SAFE_INTEGER);
  if (!previa.ok) return listo(rechazado(previa.detalles.map(mensajeDeDetalleFunciones).join("; ")));
  return {
    aplicar: async ({ ahora_s, db } = {}) => {
      let nuevas: FuncionesEstacion;
      try {
        nuevas = await cliente.cambiarFunciones(cambio);
      } catch (e) {
        // No se arregla reintentando: se dice y las consignas siguen su camino.
        if (e instanceof ErrorEstacion && e.codigo === "funcion_invalida") {
          return rechazado(e.detalles.length > 0 ? e.detalles.map(mensajeDeDetalleFunciones).join("; ") : e.message);
        }
        throw e;
      }
      try {
        anotarEvento(
          estacionId,
          {
            tipo: "funciones",
            gravedad: "info",
            mensaje: `Umbral de riego del perfil «${perfil.nombre}»: ${pedido} (antes, ${antes.umbral_pct} %)`,
            datos: { grupo: "riego", perfil: perfil.id, anterior: antes, nuevo: nuevas.riego ?? null },
          },
          ahora_s,
          db,
        );
      } catch (e) {
        // El cambio ya está en la placa: no se informa como fallo.
        console.error(`[setops] No se ha podido anotar el cambio del riego: ${(e as Error).message}`);
      }
      return { estado: "puesto", funciones: nuevas, texto: `Umbral de riego: ${pedido}${nota}.` };
    },
  };
}
