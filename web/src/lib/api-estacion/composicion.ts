// Composición de la estación tal como la define docs/api.md («/api/composicion»): qué
// conmuta cada salida, aparte de su polaridad. La autoridad es el firmware
// (lib/setops_core/src/composicion.{h,cpp} y la ruta en api.cpp); esta copia la usan el
// simulador y la web para no enviar lo que la estación va a rechazar y para saber, sin
// preguntarle, si una salida admite PWM. Si cambia una regla, cambia en los tres sitios.

import { VENTILADOR_POTENCIA_MAXIMA_PCT } from "./ajustes";
import { CONMUTADORES, IDS_ACTUADOR, type Conmutador, type DetalleError, type IdActuador } from "./tipos";

/** Motivo del firmware para un conmutador que no es ninguno de los conocidos. */
export const MOTIVO_CONMUTADOR = "debe ser sin_declarar, mosfet, rele o ssr";

/** Nombre corto para la persona de cada tipo de conmutador. */
export const NOMBRES_CONMUTADOR: Record<Conmutador, string> = {
  sin_declarar: "sin declarar",
  mosfet: "MOSFET",
  rele: "relé",
  ssr: "relé de estado sólido",
};

export function esConmutador(v: unknown): v is Conmutador {
  return typeof v === "string" && (CONMUTADORES as readonly string[]).includes(v);
}

/**
 * Si una salida con ese conmutador y esa polaridad se puede regular por PWM: solo un MOSFET
 * activo a nivel alto. Un relé no conmuta a 25 kHz, aunque sea activo a nivel alto (KY-019);
 * un SSR tampoco, y lo `sin_declarar` va todo o nada.
 */
export function admitePwm(conmutador: Conmutador, activoBajo: boolean): boolean {
  return conmutador === "mosfet" && !activoBajo;
}

/** Lo que la composición guarda de cada salida y lo que cambia un `PUT`. */
export interface Composicion {
  conmutadores: Record<IdActuador, Conmutador>;
  /** La polaridad (`salidas_activas_bajo`), en el orden de la API. */
  activasBajo: IdActuador[];
}

/** Las cuatro salidas sin declarar: lo que tiene una composición que no se ha deducido aún. */
export function conmutadoresSinDeclarar(): Record<IdActuador, Conmutador> {
  return Object.fromEntries(IDS_ACTUADOR.map((id) => [id, "sin_declarar"])) as Record<IdActuador, Conmutador>;
}

/**
 * La composición del primer arranque de un firmware con la capacidad `composicion`, como
 * `composicion_de_arranque` del firmware, sin cambiar ningún nivel de pin ni lo que hacía el
 * ventilador: lo activo a nivel bajo es un relé; el ventilador activo a nivel alto con la
 * potencia por debajo del 100 % ya recibía PWM y queda como MOSFET; lo demás, sin declarar.
 */
export function composicionDeArranque(
  activasBajo: readonly IdActuador[],
  ventiladorPotenciaPct: number = VENTILADOR_POTENCIA_MAXIMA_PCT,
): Record<IdActuador, Conmutador> {
  const conmutadores = conmutadoresSinDeclarar();
  for (const id of IDS_ACTUADOR) {
    if (activasBajo.includes(id)) conmutadores[id] = "rele";
    else if (id === "ventilador" && ventiladorPotenciaPct < VENTILADOR_POTENCIA_MAXIMA_PCT) conmutadores[id] = "mosfet";
  }
  return conmutadores;
}

/**
 * Lee la composición guardada (`{"v":1,"conmutadores":{...}}`, la clave `compos` de la NVS).
 * Tolerante como el firmware: salidas que no conoce se ignoran y las que faltan quedan sin
 * declarar; `null` si no es un objeto o un conmutador conocido trae un valor que no vale.
 */
export function leerComposicionGuardada(v: unknown): Record<IdActuador, Conmutador> | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const crudos = (v as Record<string, unknown>).conmutadores;
  if (typeof crudos !== "object" || crudos === null || Array.isArray(crudos)) return null;
  const conmutadores = conmutadoresSinDeclarar();
  for (const [id, valor] of Object.entries(crudos)) {
    if (!(IDS_ACTUADOR as readonly string[]).includes(id)) continue;
    if (!esConmutador(valor)) return null;
    conmutadores[id as IdActuador] = valor;
  }
  return conmutadores;
}

/** Lo que se guarda en la NVS (y en el archivo del simulador). */
export function composicionParaGuardar(conmutadores: Record<IdActuador, Conmutador>): {
  v: 1;
  conmutadores: Record<IdActuador, Conmutador>;
} {
  return { v: 1, conmutadores: { ...conmutadores } };
}

export type ResultadoComposicion = ({ ok: true } & Composicion) | { ok: false; detalles: DetalleError[] };

/**
 * Combina un `PUT /api/composicion` (parcial: `{"salidas":{"<id>":{"conmutador","activo_bajo"}}}`)
 * con lo actual, como `combinar_composicion` del firmware. Todo o nada: rechaza campos, ids de
 * salida y valores desconocidos con los mismos motivos.
 */
export function combinarComposicion(actual: Composicion, cuerpo: unknown): ResultadoComposicion {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const conmutadores = { ...actual.conmutadores };
  const bajo = new Set<IdActuador>(actual.activasBajo);
  for (const clave of Object.keys(cuerpo)) {
    if (clave !== "salidas") detalles.push({ campo: clave, motivo: "campo desconocido" });
  }
  const salidas = (cuerpo as Record<string, unknown>).salidas;
  if (salidas === undefined || salidas === null) {
    detalles.push({ campo: "salidas", motivo: "falta: un objeto con las salidas que cambian" });
  } else if (typeof salidas !== "object" || Array.isArray(salidas)) {
    detalles.push({ campo: "salidas", motivo: "debe ser un objeto" });
  } else {
    for (const [id, datos] of Object.entries(salidas)) {
      const campo = `salidas.${id}`;
      if (!(IDS_ACTUADOR as readonly string[]).includes(id)) {
        detalles.push({ campo, motivo: "salida desconocida" });
        continue;
      }
      if (typeof datos !== "object" || datos === null || Array.isArray(datos)) {
        detalles.push({ campo, motivo: "debe ser un objeto" });
        continue;
      }
      for (const [nombre, valor] of Object.entries(datos)) {
        const ruta = `${campo}.${nombre}`;
        if (nombre === "conmutador") {
          if (esConmutador(valor)) conmutadores[id as IdActuador] = valor;
          else detalles.push({ campo: ruta, motivo: MOTIVO_CONMUTADOR });
        } else if (nombre === "activo_bajo") {
          if (typeof valor !== "boolean") detalles.push({ campo: ruta, motivo: "debe ser true o false" });
          else if (valor) bajo.add(id as IdActuador);
          else bajo.delete(id as IdActuador);
        } else {
          detalles.push({ campo: ruta, motivo: "campo desconocido" });
        }
      }
    }
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, conmutadores, activasBajo: IDS_ACTUADOR.filter((id) => bajo.has(id)) };
}

/** `true` si las dos composiciones dicen lo mismo de cada salida. */
export function mismaComposicion(a: Composicion, b: Composicion): boolean {
  return IDS_ACTUADOR.every(
    (id) => a.conmutadores[id] === b.conmutadores[id] && a.activasBajo.includes(id) === b.activasBajo.includes(id),
  );
}

/**
 * El cuerpo mínimo de `PUT /api/composicion` para pasar de `actual` a `deseada`: solo las
 * salidas y los campos que cambian. `null` si no cambia nada.
 */
export function cambioDeComposicion(
  actual: Composicion,
  deseada: Composicion,
): { salidas: Partial<Record<IdActuador, { conmutador?: Conmutador; activo_bajo?: boolean }>> } | null {
  const salidas: Partial<Record<IdActuador, { conmutador?: Conmutador; activo_bajo?: boolean }>> = {};
  for (const id of IDS_ACTUADOR) {
    const cambio: { conmutador?: Conmutador; activo_bajo?: boolean } = {};
    if (actual.conmutadores[id] !== deseada.conmutadores[id]) cambio.conmutador = deseada.conmutadores[id];
    const bajo = deseada.activasBajo.includes(id);
    if (actual.activasBajo.includes(id) !== bajo) cambio.activo_bajo = bajo;
    if (Object.keys(cambio).length > 0) salidas[id] = cambio;
  }
  return Object.keys(salidas).length > 0 ? { salidas } : null;
}
