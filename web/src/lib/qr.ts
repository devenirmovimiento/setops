// Generador de códigos QR (ISO/IEC 18004) para las etiquetas de los cultivos y de las
// estaciones (src/lib/etiquetas.ts). Se genera en la propia web, sin servicios externos
// ni dependencias: una URL corta cabe de sobra en lo que hace falta aquí.
//
// Lo que implementa, y nada más:
// - Modo byte (UTF-8), que vale para cualquier URL.
// - Corrección de errores de nivel M (recupera hasta un 15 % de módulos dañados: una
//   etiqueta algo rozada o manchada se sigue leyendo).
// - Versiones 1 a 10 (de 21×21 a 57×57 módulos): hasta 213 bytes con nivel M.
// - Las ocho máscaras, y se queda con la de menor penalización (las cuatro reglas de la
//   norma), salvo que se pida una concreta (los tests la fijan para comparar con vectores).
//
// Sin dependencias de React ni de Next: lo usan las páginas de etiquetas y los tests.

/** Bloques de corrección de nivel M por versión: [codewords de EC por bloque, [bloques, datos por bloque]...]. */
const BLOQUES_M: readonly (readonly [number, readonly (readonly [number, number])[]])[] = [
  [0, []], // sin versión 0
  [10, [[1, 16]]],
  [16, [[1, 28]]],
  [26, [[1, 44]]],
  [18, [[2, 32]]],
  [24, [[2, 43]]],
  [16, [[4, 27]]],
  [18, [[4, 31]]],
  [22, [[2, 38], [2, 39]]],
  [22, [[3, 36], [2, 37]]],
  [26, [[4, 43], [1, 44]]],
];

/** Centros de los patrones de alineación por versión. */
const ALINEACION: readonly (readonly number[])[] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

export const VERSION_MAXIMA = 10;

/** Una máscara de las ocho de la norma (0 a 7). */
export type Mascara = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CodigoQr {
  version: number;
  /** Módulos por lado (21 + 4 × (versión − 1)), sin el margen. */
  tamano: number;
  mascara: Mascara;
  /** `modulos[fila][columna]`: `true` es un módulo oscuro. */
  modulos: boolean[][];
}

export class TextoDemasiadoLargo extends Error {
  constructor(bytes: number) {
    super(`El texto ocupa ${bytes} bytes y en un QR de versión ${VERSION_MAXIMA} con nivel M caben ${capacidadBytes(VERSION_MAXIMA)}.`);
    this.name = "TextoDemasiadoLargo";
  }
}

/** Codewords de datos que caben en una versión con nivel M. */
export function codewordsDeDatos(version: number): number {
  return BLOQUES_M[version][1].reduce((s, [n, datos]) => s + n * datos, 0);
}

/** Bytes de texto que caben en una versión (modo byte, nivel M). */
export function capacidadBytes(version: number): number {
  const bitsCabecera = 4 + (version < 10 ? 8 : 16);
  return Math.floor((codewordsDeDatos(version) * 8 - bitsCabecera) / 8);
}

// --- Reed-Solomon sobre GF(256) con el polinomio 0x11D ---------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

export function multiplicarGf(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

/** Polinomio generador de grado `n`: (x − α⁰)(x − α¹)…(x − αⁿ⁻¹), sin el coeficiente principal. */
function generador(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const siguiente = new Array<number>(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      siguiente[j] ^= g[j];
      siguiente[j + 1] ^= multiplicarGf(g[j], EXP[i]);
    }
    g = siguiente;
  }
  return g.slice(1);
}

/** Codewords de corrección de un bloque de datos: el resto de dividir por el generador. */
export function correccionReedSolomon(datos: readonly number[], n: number): number[] {
  const g = generador(n);
  const resto = new Array<number>(n).fill(0);
  for (const d of datos) {
    const factor = d ^ resto.shift()!;
    resto.push(0);
    for (let i = 0; i < n; i++) resto[i] ^= multiplicarGf(g[i], factor);
  }
  return resto;
}

// --- Codificación de los datos ----------------------------------------------------------

/** La versión más pequeña en la que cabe un texto de `bytes` bytes. */
export function versionPara(bytes: number): number {
  for (let v = 1; v <= VERSION_MAXIMA; v++) if (bytes <= capacidadBytes(v)) return v;
  throw new TextoDemasiadoLargo(bytes);
}

/** Codewords de datos (modo byte, terminador y relleno) de un texto en una versión. */
export function codewordsDatos(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const poner = (valor: number, largo: number) => {
    for (let i = largo - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
  };
  poner(0b0100, 4);
  poner(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) poner(b, 8);
  const capacidad = codewordsDeDatos(version) * 8;
  poner(0, Math.min(4, capacidad - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) codewords.push(bits.slice(i, i + 8).reduce((s, b) => (s << 1) | b, 0));
  for (let relleno = 0; codewords.length < codewordsDeDatos(version); relleno++) codewords.push(relleno % 2 === 0 ? 0xec : 0x11);
  return codewords;
}

/** Reparte los datos en bloques, calcula su corrección y los entrelaza como pide la norma. */
export function entrelazar(datos: readonly number[], version: number): number[] {
  const [nCorreccion, grupos] = BLOQUES_M[version];
  const bloques: number[][] = [];
  let i = 0;
  for (const [n, largo] of grupos) {
    for (let b = 0; b < n; b++) {
      bloques.push(datos.slice(i, i + largo));
      i += largo;
    }
  }
  const correccion = bloques.map((b) => correccionReedSolomon(b, nCorreccion));
  const salida: number[] = [];
  const masLargo = Math.max(...bloques.map((b) => b.length));
  for (let c = 0; c < masLargo; c++) for (const b of bloques) if (c < b.length) salida.push(b[c]);
  for (let c = 0; c < nCorreccion; c++) for (const e of correccion) salida.push(e[c]);
  return salida;
}

// --- Matriz -----------------------------------------------------------------------------

/** Bits de formato (15) para nivel M y una máscara, con su BCH y la máscara 0x5412. */
export function bitsFormato(mascara: Mascara): number {
  const datos = (0b00 << 3) | mascara; // nivel M = 00
  let resto = datos;
  for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
  return ((datos << 10) | resto) ^ 0x5412;
}

/** Bits de versión (18) para las versiones 7 en adelante, con su BCH. */
export function bitsVersion(version: number): number {
  let resto = version;
  for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25);
  return (version << 12) | resto;
}

const MASCARAS: readonly ((fila: number, col: number) => boolean)[] = [
  (y, x) => (x + y) % 2 === 0,
  (y) => y % 2 === 0,
  (_y, x) => x % 3 === 0,
  (y, x) => (x + y) % 3 === 0,
  (y, x) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (y, x) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (y, x) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (y, x) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** ¿Invierte la máscara `m` el módulo (fila, columna)? */
export function aplicaMascara(m: Mascara, fila: number, col: number): boolean {
  return MASCARAS[m](fila, col);
}

class Matriz {
  readonly modulos: boolean[][];
  /** Módulos de función (patrones, formato, versión): ni datos ni máscara. */
  readonly funcion: boolean[][];

  constructor(readonly tamano: number) {
    this.modulos = Array.from({ length: tamano }, () => new Array<boolean>(tamano).fill(false));
    this.funcion = Array.from({ length: tamano }, () => new Array<boolean>(tamano).fill(false));
  }

  poner(fila: number, col: number, oscuro: boolean) {
    this.modulos[fila][col] = oscuro;
    this.funcion[fila][col] = true;
  }

  copiar(): Matriz {
    const m = new Matriz(this.tamano);
    for (let y = 0; y < this.tamano; y++) {
      m.modulos[y] = [...this.modulos[y]];
      m.funcion[y] = [...this.funcion[y]];
    }
    return m;
  }
}

/** Patrones de función: buscadores con su separador, temporización, alineación y el módulo oscuro. */
function patrones(m: Matriz, version: number): void {
  const t = m.tamano;
  for (let i = 0; i < t; i++) {
    m.poner(6, i, i % 2 === 0);
    m.poner(i, 6, i % 2 === 0);
  }
  for (const [fila, col] of [
    [3, 3],
    [3, t - 4],
    [t - 4, 3],
  ]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const y = fila + dy;
        const x = col + dx;
        if (y < 0 || y >= t || x < 0 || x >= t) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        m.poner(y, x, d !== 2 && d !== 4);
      }
    }
  }
  const centros = ALINEACION[version];
  for (const fila of centros) {
    for (const col of centros) {
      // Las tres esquinas de los buscadores no llevan alineación.
      if ((fila === 6 && col === 6) || (fila === 6 && col === t - 7) || (fila === t - 7 && col === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) m.poner(fila + dy, col + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Reserva la zona del formato (se escribe con la máscara elegida) y la de versión.
  formato(m, 0);
  if (version >= 7) {
    const bits = bitsVersion(version);
    for (let i = 0; i < 18; i++) {
      const oscuro = ((bits >>> i) & 1) === 1;
      const a = t - 11 + (i % 3);
      const b = Math.floor(i / 3);
      m.poner(b, a, oscuro);
      m.poner(a, b, oscuro);
    }
  }
}

/** Escribe las dos copias de los bits de formato de una máscara. */
function formato(m: Matriz, mascara: Mascara): void {
  const t = m.tamano;
  const bits = bitsFormato(mascara);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  // Primera copia, alrededor del buscador de arriba a la izquierda.
  for (let i = 0; i <= 5; i++) m.poner(i, 8, bit(i));
  m.poner(7, 8, bit(6));
  m.poner(8, 8, bit(7));
  m.poner(8, 7, bit(8));
  for (let i = 9; i < 15; i++) m.poner(8, 14 - i, bit(i));
  // Segunda copia, partida entre los otros dos buscadores.
  for (let i = 0; i < 8; i++) m.poner(8, t - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) m.poner(t - 15 + i, 8, bit(i));
  m.poner(t - 8, 8, true); // el módulo siempre oscuro
}

/** Coloca los codewords en zigzag, de dos en dos columnas, de abajo a la derecha hacia arriba. */
function colocarDatos(m: Matriz, codewords: readonly number[]): void {
  const t = m.tamano;
  const total = codewords.length * 8;
  let i = 0;
  for (let derecha = t - 1; derecha >= 1; derecha -= 2) {
    if (derecha === 6) derecha = 5; // salta la columna de temporización
    const subiendo = ((derecha + 1) & 2) === 0;
    for (let v = 0; v < t; v++) {
      const fila = subiendo ? t - 1 - v : v;
      for (let j = 0; j < 2; j++) {
        const col = derecha - j;
        if (m.funcion[fila][col]) continue;
        // Los bits sobrantes (si los hay) quedan claros.
        m.modulos[fila][col] = i < total && ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
}

function enmascarar(m: Matriz, mascara: Mascara): void {
  for (let y = 0; y < m.tamano; y++) {
    for (let x = 0; x < m.tamano; x++) if (!m.funcion[y][x] && MASCARAS[mascara](y, x)) m.modulos[y][x] = !m.modulos[y][x];
  }
}

/** Penalización de la norma (reglas 1 a 4): cuanto menor, más fácil de leer. */
export function penalizacion(modulos: readonly (readonly boolean[])[]): number {
  const t = modulos.length;
  let total = 0;
  const lineas: boolean[][] = [];
  for (let y = 0; y < t; y++) lineas.push([...modulos[y]]);
  for (let x = 0; x < t; x++) lineas.push(modulos.map((fila) => fila[x]));
  const buscador = [true, false, true, true, true, false, true];
  for (const linea of lineas) {
    // Regla 1: cinco o más módulos seguidos del mismo color.
    let racha = 1;
    for (let i = 1; i <= t; i++) {
      if (i < t && linea[i] === linea[i - 1]) racha++;
      else {
        if (racha >= 5) total += 3 + (racha - 5);
        racha = 1;
      }
    }
    // Regla 3: 1:1:3:1:1 con cuatro claros a un lado (fuera del símbolo cuenta como claro).
    for (let i = 0; i + 7 <= t; i++) {
      if (!buscador.every((b, k) => linea[i + k] === b)) continue;
      const claros = (desde: number, hasta: number) => {
        for (let k = desde; k < hasta; k++) if (k >= 0 && k < t && linea[k]) return false;
        return true;
      };
      if (claros(i - 4, i)) total += 40;
      if (claros(i + 7, i + 11)) total += 40;
    }
  }
  // Regla 2: bloques de 2×2 del mismo color.
  for (let y = 0; y + 1 < t; y++) {
    for (let x = 0; x + 1 < t; x++) {
      const c = modulos[y][x];
      if (c === modulos[y][x + 1] && c === modulos[y + 1][x] && c === modulos[y + 1][x + 1]) total += 3;
    }
  }
  // Regla 4: proporción de oscuros lejos del 50 %.
  const oscuros = modulos.reduce((s, fila) => s + fila.filter(Boolean).length, 0);
  total += Math.floor(Math.abs((oscuros * 20) / (t * t) - 10)) * 10;
  return total;
}

/** Bytes UTF-8 de un texto. */
export function utf8(texto: string): Uint8Array {
  return new TextEncoder().encode(texto);
}

/**
 * Código QR de un texto (modo byte, nivel M), en la versión más pequeña en la que cabe.
 * Sin `mascara`, prueba las ocho y se queda con la de menor penalización.
 */
export function generarQr(texto: string, opciones: { mascara?: Mascara; version?: number } = {}): CodigoQr {
  const bytes = utf8(texto);
  const minima = versionPara(bytes.length);
  const version = opciones.version ?? minima;
  if (!Number.isInteger(version) || version < minima || version > VERSION_MAXIMA) {
    throw new RangeError(`Versión ${version} no válida para ${bytes.length} bytes: de ${minima} a ${VERSION_MAXIMA}.`);
  }
  const base = new Matriz(17 + 4 * version);
  patrones(base, version);
  colocarDatos(base, entrelazar(codewordsDatos(bytes, version), version));
  const probar = (mascara: Mascara) => {
    const m = base.copiar();
    enmascarar(m, mascara);
    formato(m, mascara);
    return m;
  };
  let elegida: { m: Matriz; mascara: Mascara } | null = null;
  if (opciones.mascara !== undefined) {
    elegida = { m: probar(opciones.mascara), mascara: opciones.mascara };
  } else {
    let mejor = Infinity;
    for (let k = 0; k < 8; k++) {
      const mascara = k as Mascara;
      const m = probar(mascara);
      const p = penalizacion(m.modulos);
      if (p < mejor) {
        mejor = p;
        elegida = { m, mascara };
      }
    }
  }
  return { version, tamano: base.tamano, mascara: elegida!.mascara, modulos: elegida!.m.modulos };
}

/** Margen claro alrededor del símbolo, en módulos (la norma pide 4). */
export const MARGEN_QR = 4;

/**
 * El código como un único trazado SVG (`d` de un `<path>`), en unidades de módulo y con el
 * margen ya sumado: cada tramo horizontal de módulos oscuros es un rectángulo. Va con
 * `viewBox="0 0 lado lado"`, donde `lado = tamano + 2 × MARGEN_QR`.
 */
export function trazadoQr(qr: CodigoQr): string {
  const partes: string[] = [];
  for (let y = 0; y < qr.tamano; y++) {
    let x = 0;
    while (x < qr.tamano) {
      if (!qr.modulos[y][x]) {
        x++;
        continue;
      }
      const inicio = x;
      while (x < qr.tamano && qr.modulos[y][x]) x++;
      partes.push(`M${inicio + MARGEN_QR} ${y + MARGEN_QR}h${x - inicio}v1h-${x - inicio}z`);
    }
  }
  return partes.join("");
}
