// Medidas del propio cultivo (la planta, el bloque), que una persona apunta en el diario: altura,
// número de hojas, diámetro, peso de la maceta o del bloque, u otra con nombre propio. Van en
// `anotaciones` con el tipo «medida» (migración 70): `medida` (la clave de una de las fijas o el
// nombre propio tal cual), `valor`, `unidad_medida` (`null` si no lleva) y `ejemplar` (de qué
// planta o bloque, si se dijo). Aquí, lo que no toca la base: unidades, texto, series, ritmo y
// comparación por día de cultivo. Las consultas, en src/lib/medidas-cultivo-datos.ts.
//
// Ojo: `medida.ts` y el componente `medida.tsx` son otra cosa, lo que mide la caja (el aire).
//
// Sin dependencias de la base ni de React: lo usan el servidor, los formularios y los tests.

export type ClaveMedida = "altura" | "hojas" | "diametro" | "peso";

interface DefinicionMedida {
  nombre: string;
  /** Unidades en las que se puede apuntar; la primera, la de fábrica. Vacío: se cuenta, sin unidad. */
  unidades: readonly string[];
  /** Un número de ejemplo para el campo. */
  ejemplo: string;
}

export const MEDIDAS_CULTIVO: Record<ClaveMedida, DefinicionMedida> = {
  altura: { nombre: "Altura", unidades: ["cm", "mm", "m"], ejemplo: "12,5" },
  hojas: { nombre: "Número de hojas", unidades: [], ejemplo: "8" },
  diametro: { nombre: "Diámetro", unidades: ["cm", "mm"], ejemplo: "6" },
  peso: { nombre: "Peso", unidades: ["g", "kg"], ejemplo: "850" },
};

export const CLAVES_MEDIDA = Object.keys(MEDIDAS_CULTIVO) as ClaveMedida[];

/** En el desplegable del formulario, la medida con nombre propio nuevo (se escribe aparte). */
export const MEDIDA_OTRA = "_otra";

/** Lo que cabe en cada campo de texto. */
export const LONGITUD_MEDIDA = { nombre: 40, unidad: 12, ejemplar: 40 } as const;
export const VALOR_MAXIMO = 1_000_000;

/** Unidades que se convierten entre sí: su dimensión y a cuántas de la básica equivalen. */
const CONVERTIBLES: Record<string, { dimension: string; factor: number }> = {
  mm: { dimension: "longitud", factor: 1 },
  cm: { dimension: "longitud", factor: 10 },
  m: { dimension: "longitud", factor: 1000 },
  g: { dimension: "masa", factor: 1 },
  kg: { dimension: "masa", factor: 1000 },
};

/** Otras formas de escribir lo mismo, sin tildes ni mayúsculas. */
const ALIAS_UNIDAD: Record<string, string> = {
  gr: "g", grs: "g", gramo: "g", gramos: "g",
  kgs: "kg", kilo: "kg", kilos: "kg", kilogramos: "kg",
  milimetros: "mm", centimetros: "cm", metros: "m",
};
const ALIAS_MEDIDA: Record<string, ClaveMedida> = {
  "numero de hojas": "hojas",
  "n.º de hojas": "hojas",
};

export class MedidaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "MedidaInvalida";
  }
}

/** Sin tildes, en minúsculas y con los espacios justos, para comparar nombres. */
export function claveTexto(v: string): string {
  return v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-ES").trim().replace(/\s+/g, " ");
}

export function esClaveMedida(v: unknown): v is ClaveMedida {
  return typeof v === "string" && Object.hasOwn(MEDIDAS_CULTIVO, v);
}

/** La clave de una fija si es una de ellas (también por su nombre), o el nombre propio, limpio. */
export function normalizarMedida(v: string | null | undefined): string {
  const nombre = (v ?? "").trim().replace(/\s+/g, " ");
  if (!nombre) throw new MedidaInvalida("Di qué se mide.");
  if (nombre.length > LONGITUD_MEDIDA.nombre) throw new MedidaInvalida(`El nombre de la medida no puede pasar de ${LONGITUD_MEDIDA.nombre} caracteres.`);
  const clave = claveTexto(nombre);
  return (esClaveMedida(clave) ? clave : ALIAS_MEDIDA[clave]) ?? nombre;
}

/** «Altura», «Número de hojas» o el nombre propio. */
export function nombreMedida(medida: string): string {
  return esClaveMedida(medida) ? MEDIDAS_CULTIVO[medida].nombre : medida;
}

/**
 * La unidad con la que se guarda, o `null` si no lleva. Vacía, la habitual de esa medida. En las
 * fijas tiene que ser una de las suyas: 12 cm de peso es un descuido, no un dato.
 */
export function normalizarUnidad(medida: string, v: string | null | undefined): string | null {
  const escrita = (v ?? "").trim().replace(/\s+/g, " ");
  const llana = claveTexto(escrita);
  const unidad = ALIAS_UNIDAD[llana] ?? (Object.hasOwn(CONVERTIBLES, llana) ? llana : escrita);
  if (!esClaveMedida(medida)) {
    if (unidad.length > LONGITUD_MEDIDA.unidad) throw new MedidaInvalida(`La unidad no puede pasar de ${LONGITUD_MEDIDA.unidad} caracteres.`);
    return unidad || null;
  }
  const { nombre, unidades } = MEDIDAS_CULTIVO[medida];
  if (unidades.length === 0) {
    if (unidad && llana !== "hojas" && llana !== "hoja") throw new MedidaInvalida(`${nombre} no lleva unidad: deja vacío ese campo.`);
    return null;
  }
  if (!unidad) return unidades[0];
  if (!unidades.includes(unidad)) {
    throw new MedidaInvalida(`${nombre} se apunta en ${unidades.slice(0, -1).join(", ")} o ${unidades.at(-1)}, no en «${unidad.slice(0, 20)}».`);
  }
  return unidad;
}

/** El número medido: de 0 en adelante, con tres decimales como mucho; las hojas, enteras. */
export function normalizarValor(medida: string, v: number | null | undefined): number {
  if (v === null || v === undefined) throw new MedidaInvalida("Pon cuánto mide.");
  if (!Number.isFinite(v) || v < 0) throw new MedidaInvalida("La medida tiene que ser un número de 0 en adelante.");
  if (v > VALOR_MAXIMO) throw new MedidaInvalida("La medida es demasiado grande.");
  if (medida === "hojas" && !Number.isInteger(v)) throw new MedidaInvalida("El número de hojas tiene que ser entero.");
  return Math.round(v * 1000) / 1000;
}

export function normalizarEjemplar(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().replace(/\s+/g, " ");
  if (s.length > LONGITUD_MEDIDA.ejemplar) throw new MedidaInvalida(`El ejemplar no puede pasar de ${LONGITUD_MEDIDA.ejemplar} caracteres.`);
  return s || null;
}

/** Un número tal como se escribe en español, con los decimales que tenga (tres como mucho). */
export function cifraMedida(v: number, decimales = 3): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales });
}

/** «12,5 cm», «8». */
export function valorConUnidad(valor: number, unidad: string | null, decimales?: number): string {
  return unidad ? `${cifraMedida(valor, decimales)} ${unidad}` : cifraMedida(valor, decimales);
}

/** Los campos de una medida, como están en su fila de `anotaciones`. */
export interface CamposMedida {
  medida?: string | null;
  valor?: number | null;
  unidad_medida?: string | null;
  ejemplar?: string | null;
}

/** «Altura: 12,5 cm (Planta 2)», o `null` si la fila no es una medida. */
export function textoMedidaCultivo(m: CamposMedida): string | null {
  if (!m.medida || m.valor === null || m.valor === undefined) return null;
  const quien = m.ejemplar ? ` (${m.ejemplar})` : "";
  return `${nombreMedida(m.medida)}: ${valorConUnidad(Number(m.valor), m.unidad_medida ?? null)}${quien}`;
}

/** La dimensión de una unidad: «longitud» para mm, cm y m; las demás, solo ellas mismas. */
function dimension(unidad: string | null): string {
  if (unidad === null) return "";
  return CONVERTIBLES[unidad]?.dimension ?? `=${claveTexto(unidad)}`;
}

/** Un valor pasado a otra unidad, o `null` si no se puede (de cm a g). */
export function convertir(valor: number, de: string | null, a: string | null): number | null {
  if (dimension(de) !== dimension(a)) return null;
  if (de === a || de === null || a === null || !CONVERTIBLES[de] || !CONVERTIBLES[a]) return valor;
  return Number(((valor * CONVERTIBLES[de].factor) / CONVERTIBLES[a].factor).toPrecision(12));
}

/** Identifica una serie: la misma medida en unidades que se convierten entre sí. */
export function claveSerie(medida: string, unidad: string | null): string {
  return `${claveTexto(medida)}|${dimension(unidad)}`;
}

/** Una medida ya leída del diario. */
export interface MedidaApuntada {
  id: number;
  /** Segundos Unix. */
  ts: number;
  medida: string;
  valor: number;
  unidad_medida: string | null;
  ejemplar: string | null;
}

export interface PuntoMedida {
  id: number;
  ts: number;
  valor: number;
}

/** Lo medido en un ejemplar (`null`: sin decir cuál), por fecha. */
export interface LineaMedida {
  ejemplar: string | null;
  puntos: PuntoMedida[];
}

/** Todo lo apuntado de una medida en un cultivo, en la unidad de la última. */
export interface SerieMedida {
  clave: string;
  medida: string;
  nombre: string;
  unidad: string | null;
  lineas: LineaMedida[];
}

const porFecha = (a: { ts: number; id: number }, b: { ts: number; id: number }) => a.ts - b.ts || a.id - b.id;

/**
 * Las series de un cultivo: una por medida (y por unidades que no se convierten), con una línea
 * por ejemplar. Las fijas primero, en su orden; las propias, por nombre.
 */
export function seriesDeMedidas(medidas: readonly MedidaApuntada[]): SerieMedida[] {
  const grupos = new Map<string, MedidaApuntada[]>();
  for (const m of [...medidas].sort(porFecha)) {
    const clave = claveSerie(m.medida, m.unidad_medida);
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(m);
    else grupos.set(clave, [m]);
  }
  const orden = (m: string) => (esClaveMedida(m) ? CLAVES_MEDIDA.indexOf(m) : CLAVES_MEDIDA.length);
  return [...grupos]
    .map(([clave, suyas]) => {
      const { medida, unidad_medida: unidad } = suyas[suyas.length - 1];
      const lineas = new Map<string, LineaMedida>();
      for (const m of suyas) {
        const k = claveTexto(m.ejemplar ?? "");
        let linea = lineas.get(k);
        if (!linea) lineas.set(k, (linea = { ejemplar: m.ejemplar, puntos: [] }));
        linea.puntos.push({ id: m.id, ts: m.ts, valor: convertir(m.valor, m.unidad_medida, unidad) ?? m.valor });
      }
      return {
        clave,
        medida,
        nombre: nombreMedida(medida),
        unidad,
        // Lo que no dice de qué ejemplar es, primero.
        lineas: [...lineas].sort(([a], [b]) => a.localeCompare(b, "es", { numeric: true })).map(([, l]) => l),
      };
    })
    .sort((a, b) => orden(a.medida) - orden(b.medida) || a.nombre.localeCompare(b.nombre, "es") || a.clave.localeCompare(b.clave));
}

const DIA_S = 86_400;
/** Con menos tiempo entre dos medidas no se calcula un ritmo: sería casi todo error de medir. */
const MINIMO_RITMO_S = 0.75 * DIA_S;

/** Cuánto cambia por día entre dos medidas, o `null` si están demasiado juntas. */
export function ritmoDiario(de: PuntoMedida, a: PuntoMedida): number | null {
  const s = a.ts - de.ts;
  return s < MINIMO_RITMO_S ? null : ((a.valor - de.valor) / s) * DIA_S;
}

export interface ResumenLinea {
  ultima: PuntoMedida;
  /** La anterior con la que se compara: la más reciente a casi un día o más de la última. */
  anterior: PuntoMedida | null;
  /** Por día, desde la anterior y desde la primera. */
  ritmo: number | null;
  ritmoTotal: number | null;
}

export function resumenLinea(linea: LineaMedida): ResumenLinea {
  const { puntos } = linea;
  const ultima = puntos[puntos.length - 1];
  const anterior = puntos.findLast((p) => ultima.ts - p.ts >= MINIMO_RITMO_S) ?? null;
  return {
    ultima,
    anterior,
    ritmo: anterior ? ritmoDiario(anterior, ultima) : null,
    ritmoTotal: puntos.length > 1 ? ritmoDiario(puntos[0], ultima) : null,
  };
}

const conSigno = (v: number, unidad: string | null, decimales: number) => {
  const r = Number(v.toFixed(decimales));
  return r === 0 ? null : `${r > 0 ? "+" : "−"}${valorConUnidad(Math.abs(r), unidad, decimales)}`;
};

/** «+1,2 cm al día» si cambia deprisa, «+2,1 cm a la semana» si despacio, «sin cambios» o `null`. */
export function textoRitmo(porDia: number | null, unidad: string | null): string | null {
  if (porDia === null) return null;
  const alDia = Math.abs(porDia) >= 1;
  const v = alDia ? porDia : porDia * 7;
  const texto = conSigno(v, unidad, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 2);
  return texto ? `${texto} ${alDia ? "al día" : "a la semana"}` : "sin cambios";
}

/** «+3 cm», «sin cambios»: lo que ha cambiado entre dos medidas. */
export function textoCambioMedida(de: number, a: number, unidad: string | null): string {
  return conSigno(a - de, unidad, 3) ?? "sin cambios";
}

// --- Comparar cultivos ------------------------------------------------------------------------

export interface MedidaComparada {
  clave: string;
  nombre: string;
  unidad: string | null;
  /** Una lista por cultivo, en el orden dado: la media de sus ejemplares cada día de cultivo. */
  porCultivo: { dia: number; valor: number }[][];
}

/**
 * Las medidas que tienen al menos dos de los cultivos, cada una en una sola unidad (la del
 * primero que la tiene) y por día de cultivo. De un ejemplar medido dos veces el mismo día cuenta
 * la última; de varios ejemplares, la media.
 */
export function medidasComparadas(cultivos: readonly { series: SerieMedida[]; dia: (ts: number) => number }[]): MedidaComparada[] {
  const claves = [...new Set(cultivos.flatMap((c) => c.series.map((s) => s.clave)))];
  return claves.flatMap((clave) => {
    const suyas = cultivos.map((c) => c.series.find((s) => s.clave === clave));
    const primera = suyas.find((s) => s !== undefined)!;
    if (suyas.filter((s) => s !== undefined).length < 2) return [];
    const porCultivo = suyas.map((s, i) => {
      const dias = new Map<number, number[]>();
      for (const l of s?.lineas ?? []) {
        const deLinea = new Map<number, number>();
        for (const p of l.puntos) deLinea.set(cultivos[i].dia(p.ts), convertir(p.valor, s!.unidad, primera.unidad) ?? p.valor);
        for (const [d, v] of deLinea) dias.set(d, [...(dias.get(d) ?? []), v]);
      }
      return [...dias].sort(([a], [b]) => a - b).map(([dia, vs]) => ({ dia, valor: vs.reduce((x, y) => x + y, 0) / vs.length }));
    });
    return [{ clave, nombre: primera.nombre, unidad: primera.unidad, porCultivo }];
  });
}
