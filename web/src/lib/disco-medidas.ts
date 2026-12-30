// Lo que tarda el disco en guardar, en memoria: lo apunta src/lib/disco.ts con cada medida y lo
// enseña «Sistema». No se escribe en la base: con el disco saturado, solo lo empeoraría.

/** Desde aquí, guardar tarda demasiado: una tarjeta SD sana lo hace en décimas de segundo. */
export const UMBRAL_DISCO_LENTO_MS = 2_000;
/** Un disco que ha ido lento se avisa durante este tiempo: suele ir a rachas. */
export const MEMORIA_DISCO_MS = 3_600_000;

interface Medida {
  /** ms Unix en que acabó. */
  en: number;
  ms: number;
}

interface Medidas {
  ultima: Medida | null;
  /** Las que han pasado del umbral en la última hora. */
  lentas: Medida[];
  /** Cuándo empezó la medida que aún no ha vuelto. */
  enCurso: number | null;
}

const global_ = globalThis as unknown as { __setopsDisco?: Medidas };
const medidas = (): Medidas => (global_.__setopsDisco ??= { ultima: null, lentas: [], enCurso: null });

export function empezarMedida(ahora = Date.now()): void {
  medidas().enCurso = ahora;
}

/** Acaba la medida en curso; con `ms` nulo no ha podido medirse y no cuenta. */
export function acabarMedida(ms: number | null, ahora = Date.now()): void {
  const m = medidas();
  m.enCurso = null;
  if (ms === null) return;
  m.ultima = { en: ahora, ms };
  anotarEscrituraLenta(ms, ahora);
}

/** Apunta una escritura si ha pasado del umbral. */
export function anotarEscrituraLenta(ms: number, ahora = Date.now()): void {
  if (ms < UMBRAL_DISCO_LENTO_MS) return;
  const m = medidas();
  m.lentas = [...m.lentas.filter((l) => ahora - l.en < MEMORIA_DISCO_MS), { en: ahora, ms }].slice(-50);
}

export interface EstadoDisco {
  /** La última medida, o `null` si aún no hay. */
  ultima: Medida | null;
  /** Lo que más ha tardado una escritura en la última hora, si pasa del umbral (o la que sigue en curso). */
  peor_ms: number | null;
  lento: boolean;
}

export function estadoDisco(ahora = Date.now()): EstadoDisco {
  const m = medidas();
  const esperando = m.enCurso === null ? 0 : ahora - m.enCurso;
  const peor = Math.max(esperando, ...m.lentas.filter((l) => ahora - l.en < MEMORIA_DISCO_MS).map((l) => l.ms));
  const lento = peor >= UMBRAL_DISCO_LENTO_MS;
  return { ultima: m.ultima, peor_ms: lento ? peor : null, lento };
}

/** «35 ms» o «4,2 s». */
export function textoTiempoDisco(ms: number): string {
  if (ms < 1) return "menos de 1 ms";
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  return `${(ms / 1_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} s`;
}

/** Olvida las medidas (para tests). */
export function olvidarMedidas(): void {
  global_.__setopsDisco = undefined;
}
