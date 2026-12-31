// Las cajas de plantas del simulador: un armario con foco, un propagador con cúpula, unas
// bandejas de microgreens y un terrario de plantas de colección. No son guiones de fallos (esos, en escenarios.ts), sino cajas ya
// montadas: qué piezas llevan, qué crece dentro y con qué días, y las consignas y la luz de la
// fase que les toca según la receta de serie de su especie.
//
// Las mismas opciones valen para sus usos: `npm run simulador -- --escenario propagador`, la
// siembra (`npm run sembrar -- --escenario propagador`, scripts/sembrar-plantas.ts) y las cajas de
// la demostración y de «muchas cajas» cuyo cultivo sea de plantas (`opcionesDeCultivo`).

import { ESPECIES } from "../src/lib/especies";
import { luzParaPlaca } from "../src/lib/horario-luz";
import { PERFILES_PREDEFINIDOS } from "../src/lib/perfiles";
import { RECETAS_PREDEFINIDAS } from "../src/lib/recetas";
import type { TipoCultivo } from "../src/lib/tipo-cultivo";
import type { OpcionesSimulador } from "./estacion-simulada";
import type { CrecimientoPlantas } from "./fisica";

export const ESCENARIOS_DE_PLANTAS = {
  "armario-plantas": "armario de albahaca con un foco que calienta: calor y humedad altos de día, y el CO₂ por debajo del de fuera",
  propagador: "esquejes bajo una cúpula: sin atomizadores, ventilador ni sensor de CO₂, la humedad la guarda la tapa",
  microgreens: "bandejas de microgreens recién destapadas bajo una tira LED: crecen en pocos días y cada vez transpiran más",
  terrario: "terrario de colección: un culantrillo con niebla y luz suave, y una Venus atrapamoscas que pasa el reposo invernal fuera de la caja",
} as const;

export type NombreEscenarioPlantas = keyof typeof ESCENARIOS_DE_PLANTAS;

export const NOMBRES_ESCENARIO_PLANTAS = Object.keys(ESCENARIOS_DE_PLANTAS) as NombreEscenarioPlantas[];

export function esEscenarioPlantas(nombre: string): nombre is NombreEscenarioPlantas {
  return Object.hasOwn(ESCENARIOS_DE_PLANTAS, nombre);
}

const especieDeSerie = (clave: string) => ESPECIES.find((e) => e.clave === clave);

interface CajaDePlantas {
  /** Lo que crece si no se dice otra especie: su clave (src/lib/especies.ts) y los días que lleva. */
  especie: string;
  dias: number;
  crecimiento: Omit<CrecimientoPlantas, "dias">;
  /** Brillo de la luz, si la placa la regula. */
  brillo_pct: number;
  opciones: Omit<OpcionesSimulador, "nombre">;
  /** Otro cultivo de la caja que ahora está fuera de ella, en una fase de su receta que se pasa fuera. */
  fuera?: CultivoFuera;
}

/** Un cultivo de la caja que está fuera de ella: su especie, los días que lleva y la fase (su posición en la receta) en la que está. */
export interface CultivoFuera {
  especie: string;
  dias: number;
  fase: number;
}

/** GPIO de la luz en todas: libre en la placa de fábrica. */
const PIN_LUZ = 13;

const COMUNES = { carga: "plantas", fisica: "realista", ambiente: "ciclo", sinAtomizadores: true, sensorLuz: true } as const;

const CAJAS: Record<NombreEscenarioPlantas, CajaDePlantas> = {
  "armario-plantas": {
    especie: "albahaca",
    dias: 35,
    crecimiento: { dias_mitad: 28, masa: 1 },
    // Unos 7 °C por encima de fuera: con más, ventila por calor todo el día y no guarda la humedad.
    brillo_pct: 70,
    opciones: { ...COMUNES, salidasExtra: [{ id: "foco", funcion: "luz", pin: PIN_LUZ, conmutador: "mosfet", calienta: true, pidePwm: true }] },
  },
  propagador: {
    especie: "esquejes",
    dias: 6,
    crecimiento: { dias_mitad: 14, masa: 0.3 },
    // Luz suave: sin raíz, con más se mustian.
    brillo_pct: 50,
    opciones: {
      ...COMUNES,
      cupula: true,
      sinVentilador: true,
      sinScd40: true,
      salidasExtra: [{ id: "luz", funcion: "luz", pin: PIN_LUZ, conmutador: "mosfet" }],
    },
  },
  microgreens: {
    especie: "microgreens",
    dias: 4,
    crecimiento: { dias_mitad: 6, masa: 0.6 },
    brillo_pct: 100,
    opciones: { ...COMUNES, salidasExtra: [{ id: "luz", funcion: "luz", pin: PIN_LUZ, conmutador: "mosfet" }] },
  },
  terrario: {
    // Una planta de colección no se cosecha ni acaba: lleva meses y crece despacio.
    especie: "culantrillo",
    dias: 120,
    crecimiento: { dias_mitad: 150, masa: 0.5 },
    // Luz suave: el culantrillo es de sombra.
    brillo_pct: 40,
    // Con atomizadores: su perfil regula la humedad.
    opciones: { ...COMUNES, sinAtomizadores: false, salidasExtra: [{ id: "luz", funcion: "luz", pin: PIN_LUZ, conmutador: "mosfet" }] },
    // La carnívora entró en reposo (la segunda fase de su receta) hace un mes, y lo pasa en una ventana fría.
    fuera: { especie: "dionaea", dias: 30, fase: 1 },
  },
};

const POR_TIPO: Record<TipoCultivo, NombreEscenarioPlantas | null> = {
  seta: null,
  planta: "armario-plantas",
  brotes: "microgreens",
  propagacion: "propagador",
  coleccion: "terrario",
};

/** El cultivo de un escenario si no se dice otro. */
export function cultivoDeEscenario(nombre: NombreEscenarioPlantas): { especie: string; dias: number } {
  const { especie, dias } = CAJAS[nombre];
  return { especie, dias };
}

/** El cultivo del escenario que está fuera de la caja, si lo hay. */
export function cultivoFueraDeEscenario(nombre: NombreEscenarioPlantas): CultivoFuera | null {
  return CAJAS[nombre].fuera ?? null;
}

/** El id del perfil de la fase en que está, por días, un cultivo con esa receta de serie. */
export function perfilPorDias(receta: string, dias: number): string {
  const r = RECETAS_PREDEFINIDAS.find((x) => x.id === receta);
  if (!r) throw new Error(`No existe la receta «${receta}»`);
  let pasados = 0;
  for (const fase of r.fases) {
    if (fase.dias === null || dias < pasados + fase.dias) return fase.perfil;
    pasados += fase.dias;
  }
  return r.fases.at(-1)!.perfil;
}

/** Las opciones del simulador de un escenario, con lo que crece en él a los `dias` que lleve. */
export function opcionesDePlantas(
  nombre: NombreEscenarioPlantas,
  cultivo: { especie: string; dias: number } = cultivoDeEscenario(nombre),
): Omit<OpcionesSimulador, "nombre"> {
  const caja = CAJAS[nombre];
  const receta = especieDeSerie(cultivo.especie)?.receta;
  if (!receta) throw new Error(`La especie «${cultivo.especie}» no tiene receta de serie`);
  const perfil = PERFILES_PREDEFINIDOS.find((p) => p.id === perfilPorDias(receta, cultivo.dias))!;
  return {
    ...caja.opciones,
    crecimiento: { ...caja.crecimiento, dias: cultivo.dias },
    consignasDeArranque: perfil.consignas,
    luzDeArranque: { ...(perfil.luz ? luzParaPlaca(perfil.luz, true) : {}), brillo_pct: caja.brillo_pct },
  };
}

/** Las de la caja que pide un cultivo por el tipo de su especie: con setas (o sin saberla), nada que cambiar. */
export function opcionesDeCultivo(cultivo: { especie: string; dias: number }): Partial<OpcionesSimulador> {
  const tipo = especieDeSerie(cultivo.especie)?.tipo;
  const nombre = tipo ? POR_TIPO[tipo] : null;
  return nombre ? opcionesDePlantas(nombre, cultivo) : {};
}
