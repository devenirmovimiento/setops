// La línea junto al título de cada panel del acordeón de «Configuración» de una estación (y de
// lo que va plegado): el valor actual, para no tener que abrirlo a ciegas. Sale de lo que ya
// tiene el contexto del panel (`secciones/contexto.ts`: estado y consignas del recolector,
// funciones, alertas calladas, la propia estación), sin preguntar nada a la placa. Lo que no está
// ahí sin preguntar (p. ej. la altitud, que vive en `/api/ajustes`) no se resume: el resumen dice
// lo que hay dentro. Sin React: lo usan el panel y los tests.

import { CAPACIDADES, type Consignas, type EstadoEstacion, type FuncionesEstacion } from "./api-estacion/tipos";
import { textoMinuto } from "./api-estacion/funciones";
import type { Estacion } from "./estaciones";
import type { IdSeccionEstacion } from "./secciones-estacion";

/** Lo que necesita el resumen: un trozo del contexto del panel. */
export interface DatosResumen {
  estacion: Pick<Estacion, "nombre" | "nombre_red" | "capacidades" | "plazas" | "tiene_token">;
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  funciones: FuncionesEstacion | null;
  /** Reglas de alerta calladas en esta caja. */
  calladas: number;
  /** La estación pide token en las escrituras. */
  loPide: boolean;
}

function numero(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

function tiene(estacion: DatosResumen["estacion"], capacidad: string): boolean {
  return estacion.capacidades?.includes(capacidad) ?? false;
}

/** «a», «a y b», «a, b y c». */
function enumerar(partes: readonly string[], y = "y"): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} ${y} ${partes[partes.length - 1]}`;
}

function resumenConsignas({ consignas }: DatosResumen): string {
  if (!consignas) return "humedad, CO₂, temperatura y tiempos máximos";
  return `HR ${numero(consignas.humedad.objetivo_pct)} % · CO₂ ${numero(consignas.co2.maximo_ppm)} ppm · ${numero(consignas.temperatura.objetivo_c)} °C`;
}

function resumenFunciones({ estacion, funciones }: DatosResumen): string {
  const luz = tiene(estacion, CAPACIDADES.luz);
  const aire = tiene(estacion, CAPACIDADES.recirculacion);
  const bomba = tiene(estacion, CAPACIDADES.rellenado);
  if (!funciones) {
    return enumerar([luz ? "horario de la luz" : null, aire ? "recirculación" : null, bomba ? "bomba de rellenado" : null].filter((x): x is string => x !== null));
  }
  const partes: string[] = [];
  if (luz) partes.push(`luz de ${textoMinuto(funciones.luz.encender_min)} a ${textoMinuto(funciones.luz.apagar_min)}`);
  if (aire) partes.push(`aire ${funciones.recirculacion.duracion_s} s cada ${numero(funciones.recirculacion.periodo_s / 60)} min`);
  if (bomba) {
    const n = funciones.rellenado.rellenados_dia_max;
    partes.push(`bomba hasta ${n} ${n === 1 ? "llenado" : "llenados"} al día`);
  }
  return partes.join(" · ");
}

/**
 * Lo que lleva la caja según su estado: el calentador y los sensores opcionales que su firmware
 * conoce («con calentador · flotador · sin sonda del sustrato»). Sin estado, lo que hay dentro.
 */
function resumenInstalacion({ estacion, estado }: DatosResumen): string {
  const conDeposito = tiene(estacion, CAPACIDADES.deposito);
  const conSustrato = tiene(estacion, CAPACIDADES.sustrato);
  if (!estado) {
    return enumerar(
      ["calentador", "altitud", "CO₂", conDeposito ? "flotador del depósito" : null, conSustrato ? "sonda del sustrato" : null].filter(
        (x): x is string => x !== null,
      ),
    );
  }
  const lleva: string[] = [];
  const falta: string[] = [];
  (estado.actuadores.calentador?.instalado ? lleva : falta).push("calentador");
  if (conDeposito || estado.sensores.deposito) (estado.sensores.deposito?.instalado ? lleva : falta).push("flotador");
  if (conSustrato || estado.sensores.sustrato) (estado.sensores.sustrato ? lleva : falta).push("sonda del sustrato");
  return [lleva.length ? `con ${lleva.join(" · ")}` : null, falta.length ? `sin ${enumerar(falta, "ni")}` : null]
    .filter(Boolean)
    .join(" · ");
}

function resumenAlertas({ calladas }: DatosResumen): string {
  if (calladas === 0) return "avisa de todo";
  return calladas === 1 ? "1 callada" : `${calladas} calladas`;
}

function resumenToken({ estacion, loPide }: DatosResumen): string {
  return `${loPide ? "lo pide" : "no lo pide"} · ${estacion.tiene_token ? "guardado" : "sin guardar"}`;
}

const RESUMENES: Partial<Record<IdSeccionEstacion, (d: DatosResumen) => string>> = {
  consignas: resumenConsignas,
  funciones: resumenFunciones,
  plazas: ({ estacion }) => (estacion.plazas === 1 ? "1 plaza" : `${estacion.plazas} plazas`),
  instalacion: resumenInstalacion,
  "alertas-caja": resumenAlertas,
  nombre: ({ estacion }) => (estacion.nombre === estacion.nombre_red ? estacion.nombre : `${estacion.nombre} · en la red, ${estacion.nombre_red}`),
  token: resumenToken,
  entregar: () => "comprobar la caja e imprimir su ficha",
  quitar: () => "dejar de vigilarla y borrar su histórico",
};

/** El resumen de una sección, o `undefined` si no lleva (las que no van en el acordeón). */
export function resumenSeccion(id: IdSeccionEstacion, datos: DatosResumen): string | undefined {
  return RESUMENES[id]?.(datos) || undefined;
}
