// Generador de QR (src/lib/qr.ts): vectores conocidos (de la norma y de otra implementación)
// y un descodificador independiente, escrito aquí a partir de la norma ISO/IEC 18004, que lee
// la matriz módulo a módulo, comprueba la corrección Reed-Solomon de cada bloque y saca el
// texto. Si el generador se equivoca en la colocación, la máscara, el formato, el reparto en
// bloques o la corrección, el texto no sale.

import { describe, expect, it } from "vitest";
import {
  MARGEN_QR,
  TextoDemasiadoLargo,
  bitsFormato,
  bitsVersion,
  capacidadBytes,
  correccionReedSolomon,
  generarQr,
  trazadoQr,
  versionPara,
  type CodigoQr,
  type Mascara,
} from "@/lib/qr";

// --- Descodificador de prueba ------------------------------------------------------------

/** Bloques de nivel M: [EC por bloque, [[bloques, datos por bloque], ...]], tabla 9 de la norma. */
const BLOQUES: Record<number, [number, [number, number][]]> = {
  1: [10, [[1, 16]]],
  2: [16, [[1, 28]]],
  3: [26, [[1, 44]]],
  4: [18, [[2, 32]]],
  5: [24, [[2, 43]]],
  6: [16, [[4, 27]]],
  7: [18, [[4, 31]]],
  8: [22, [[2, 38], [2, 39]]],
  9: [22, [[3, 36], [2, 37]]],
  10: [26, [[4, 43], [1, 44]]],
};
const ALINEACION: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

// GF(256) con 0x11D, aparte del del generador.
const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  x &= 0xff;
}
const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a] + LOG[b]) % 255]);

/** Síndromes de un bloque (datos + corrección): todos cero si no tiene errores. */
function sindromes(bloque: number[], n: number): number[] {
  return Array.from({ length: n }, (_, i) => bloque.reduce((s, c) => mul(s, EXP[i]) ^ c, 0));
}

/** Los 15 bits de formato válidos de nivel M, de la tabla C.1 de la norma. */
const FORMATO_M = [
  0b101010000010010, 0b101000100100101, 0b101111001111100, 0b101101101001011, 0b100010111111001, 0b100000011001110,
  0b100111110010111, 0b100101010100000,
];

function esFuncion(version: number, y: number, x: number): boolean {
  const t = 17 + 4 * version;
  if ((y < 9 && x < 9) || (y < 9 && x >= t - 8) || (y >= t - 8 && x < 9)) return true; // buscadores, separadores y formato
  if (y === 6 || x === 6) return true; // temporización
  const c = ALINEACION[version];
  for (const cy of c) {
    for (const cx of c) {
      if ((cy === 6 && cx === 6) || (cy === 6 && cx === t - 7) || (cy === t - 7 && cx === 6)) continue;
      if (Math.abs(y - cy) <= 2 && Math.abs(x - cx) <= 2) return true;
    }
  }
  if (version >= 7 && ((y < 6 && x >= t - 11 && x < t - 8) || (x < 6 && y >= t - 11 && y < t - 8))) return true;
  return false;
}

const MASCARA: ((y: number, x: number) => boolean)[] = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (_y, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
];

/** Lee una matriz de módulos y devuelve el texto (modo byte, nivel M). Falla si algo no cuadra. */
function descodificar(m: readonly (readonly boolean[])[]): { texto: string; version: number; mascara: number } {
  const t = m.length;
  const version = (t - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 10) throw new Error(`tamaño ${t} no válido`);
  // Formato: la copia de junto al buscador de arriba a la izquierda (bit 14 el primero).
  const posiciones: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  let formato = 0;
  for (const [y, x] of posiciones) formato = (formato << 1) | (m[y][x] ? 1 : 0);
  const mascara = FORMATO_M.indexOf(formato);
  if (mascara < 0) throw new Error(`formato ${formato.toString(2)} no es de nivel M`);
  // La segunda copia dice lo mismo.
  let segunda = 0;
  for (let i = 0; i < 7; i++) segunda = (segunda << 1) | (m[t - 1 - i][8] ? 1 : 0);
  for (let i = 0; i < 8; i++) segunda = (segunda << 1) | (m[8][t - 8 + i] ? 1 : 0);
  if (segunda !== formato) throw new Error("las dos copias del formato no coinciden");
  if (!m[t - 8][8]) throw new Error("falta el módulo oscuro");
  if (version >= 7) {
    let v = 0;
    for (let i = 17; i >= 0; i--) v = (v << 1) | (m[Math.floor(i / 3)][t - 11 + (i % 3)] ? 1 : 0);
    if (v >> 12 !== version) throw new Error(`la información de versión dice ${v >> 12}`);
  }
  // Datos: en zigzag desde abajo a la derecha, sin los módulos de función, quitando la máscara.
  const bits: number[] = [];
  let subiendo = true;
  for (let derecha = t - 1; derecha > 0; derecha -= 2) {
    if (derecha === 6) derecha = 5;
    for (let k = 0; k < t; k++) {
      const y = subiendo ? t - 1 - k : k;
      for (const x of [derecha, derecha - 1]) {
        if (esFuncion(version, y, x)) continue;
        bits.push((m[y][x] !== MASCARA[mascara](y, x)) ? 1 : 0);
      }
    }
    subiendo = !subiendo;
  }
  const [nEc, grupos] = BLOQUES[version];
  const largos = grupos.flatMap(([n, d]) => Array.from({ length: n }, () => d));
  const total = largos.reduce((s, d) => s + d + nEc, 0);
  const codewords = Array.from({ length: total }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((s, b) => (s << 1) | b, 0));
  // Desentrelaza: primero los datos por columnas, luego la corrección.
  const datos = largos.map(() => [] as number[]);
  const ec = largos.map(() => [] as number[]);
  let i = 0;
  for (let c = 0; c < Math.max(...largos); c++) for (let b = 0; b < largos.length; b++) if (c < largos[b]) datos[b].push(codewords[i++]);
  for (let c = 0; c < nEc; c++) for (let b = 0; b < largos.length; b++) ec[b].push(codewords[i++]);
  datos.forEach((d, b) => {
    if (sindromes([...d, ...ec[b]], nEc).some((s) => s !== 0)) throw new Error(`el bloque ${b} no pasa la corrección`);
  });
  const flujo = datos.flat().flatMap((c) => Array.from({ length: 8 }, (_, k) => (c >> (7 - k)) & 1));
  let p = 0;
  const leer = (n: number) => {
    let v = 0;
    for (let k = 0; k < n; k++) v = (v << 1) | flujo[p++];
    return v;
  };
  const modo = leer(4);
  if (modo !== 0b0100) throw new Error(`modo ${modo} no es byte`);
  const n = leer(version < 10 ? 8 : 16);
  const bytes = Uint8Array.from({ length: n }, () => leer(8));
  if (leer(4) !== 0) throw new Error("falta el terminador");
  return { texto: new TextDecoder("utf-8", { fatal: true }).decode(bytes), version, mascara };
}

// --- Vectores ----------------------------------------------------------------------------

const comoFilas = (qr: CodigoQr) => qr.modulos.map((f) => f.map((b) => (b ? "1" : "0")).join(""));

/**
 * Matrices de referencia generadas con la biblioteca `qrcode` de npm (MIT), con modo byte,
 * nivel M y la misma máscara. Se comprobó además que la coinciden módulo a módulo en 48
 * casos (de la versión 1 a la 10 y las ocho máscaras) y que `jsQR` las lee todas.
 */
const REFERENCIA: { texto: string; mascara: Mascara; version: number; filas: string[] }[] = [
  {
    texto: "HOLA",
    mascara: 2,
    version: 1,
    filas: [
      "111111100011001111111", "100000100110001000001", "101110101100001011101", "101110101111001011101", "101110101001101011101",
      "100000101010101000001", "111111101010101111111", "000000001101100000000", "101111100010101111100", "101010000100100101000",
      "010001111001010011010", "010100010100000111100", "010111110101010010101", "000000001001111001000", "111111100100101100110",
      "100000101001111001100", "101110101000100100110", "101110101000100100100", "101110101011010011100", "100000100110000110100",
      "111111101001010010110",
    ],
  },
  {
    texto: "http://setops.local:3000/cultivos/7?desde=qr",
    mascara: 5,
    version: 4,
    filas: [
      "111111100101001000001010101111111", "100000101111011001001110001000001", "101110101111010111110001101011101",
      "101110101001000000000000101011101", "101110100111110100100000101011101", "100000100111100010101110101000001",
      "111111101010101010101010101111111", "000000001011001000100001100000000", "100000101010111111101010011001110",
      "000100011011000100011011010111100", "101011100000000100100100100010100", "110101011100101010010010111111111",
      "000000110000111011101111001000011", "001001010110111010001111001101011", "001010111010101000110110000001010",
      "101111011110011100110010110110101", "101010110100011001111010010111001", "010001001110010111010101001001111",
      "111110111111111100011001001001101", "011111001101011011101101000111111", "100101101110111110011111010111011",
      "111000001111011010101111000111100", "101000101010000110101010010101010", "101111001000010000100010010100100",
      "110100100010011100111000111110000", "000000001100111110111000100010101", "111111100100010110101101101010110",
      "100000100011000110001001100010100", "101110100001010100100100111111010", "101110100111110011001010110011001",
      "101110100011011010001010100110011", "100000100110110110011011010011100", "111111101001011001010010110110010",
    ],
  },
];

describe("QR: piezas de la norma", () => {
  it("la corrección Reed-Solomon da la del ejemplo clásico «HELLO WORLD» 1-M", () => {
    const datos = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(correccionReedSolomon(datos, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it("los bits de formato de nivel M son los de la tabla de la norma, para las ocho máscaras", () => {
    expect(([0, 1, 2, 3, 4, 5, 6, 7] as Mascara[]).map(bitsFormato)).toEqual(FORMATO_M);
  });

  it("los bits de versión son los de la tabla de la norma", () => {
    expect(bitsVersion(7)).toBe(0b000111110010010100);
    expect(bitsVersion(8)).toBe(0b001000010110111100);
    expect(bitsVersion(10)).toBe(0b001010010011010011);
  });

  it("cabe lo que dice la norma en modo byte con nivel M, y elige la versión más pequeña", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(capacidadBytes)).toEqual([14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
    expect(versionPara(14)).toBe(1);
    expect(versionPara(15)).toBe(2);
    expect(versionPara(213)).toBe(10);
    expect(() => versionPara(214)).toThrow(TextoDemasiadoLargo);
    expect(() => generarQr("x".repeat(214))).toThrow(/213/);
  });
});

describe("QR: vectores conocidos", () => {
  it.each(REFERENCIA)("«$texto» con la máscara $mascara coincide módulo a módulo con la referencia", ({ texto, mascara, version, filas }) => {
    const qr = generarQr(texto, { mascara });
    expect(qr.version).toBe(version);
    expect(qr.tamano).toBe(filas.length);
    expect(comoFilas(qr)).toEqual(filas);
  });

  it("y el descodificador de prueba lee las matrices de referencia", () => {
    for (const r of REFERENCIA) {
      expect(descodificar(r.filas.map((f) => [...f].map((c) => c === "1")))).toEqual({ texto: r.texto, version: r.version, mascara: r.mascara });
    }
  });
});

describe("QR: lo que se genera se lee", () => {
  const TEXTOS = [
    "a",
    "http://localhost:3000/cultivos/1?desde=qr",
    "https://setops.tailnet-1234.ts.net/cultivos/123456?desde=qr",
    "http://192.168.1.20:3000/estaciones/12",
    "Gírgola · ñandú · 菌 · 🍄",
    "y".repeat(150),
    "z".repeat(213),
  ];

  it.each(TEXTOS)("«%s» se descodifica igual con cada una de las ocho máscaras", (texto) => {
    for (let k = 0; k < 8; k++) {
      const qr = generarQr(texto, { mascara: k as Mascara });
      expect(descodificar(qr.modulos)).toMatchObject({ texto, mascara: k });
    }
  });

  it("sin máscara pedida elige una y el resultado se lee; de la versión 1 a la 10", () => {
    const versiones = new Set<number>();
    for (let n = 1; n <= 213; n += 7) {
      const texto = `http://h/${"c".repeat(Math.max(0, n - 9))}`.slice(0, n);
      const qr = generarQr(texto);
      versiones.add(qr.version);
      expect(descodificar(qr.modulos).texto).toBe(texto);
    }
    expect([...versiones].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("con un módulo de datos cambiado, la corrección lo detecta (no se lee un texto equivocado)", () => {
    const qr = generarQr("http://localhost:3000/cultivos/1?desde=qr", { mascara: 0 });
    const dañado = qr.modulos.map((f) => [...f]);
    dañado[qr.tamano - 1][qr.tamano - 1] = !dañado[qr.tamano - 1][qr.tamano - 1];
    expect(() => descodificar(dañado)).toThrow(/corrección/);
  });

  it("el trazado SVG pinta exactamente los módulos oscuros, desplazados por el margen", () => {
    const qr = generarQr("HOLA", { mascara: 2 });
    const pintados = new Set<string>();
    for (const m of trazadoQr(qr).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let k = 0; k < Number(m[3]); k++) pintados.add(`${Number(m[2]) - MARGEN_QR},${Number(m[1]) - MARGEN_QR + k}`);
    }
    const oscuros = new Set<string>();
    qr.modulos.forEach((f, y) => f.forEach((b, x) => b && oscuros.add(`${y},${x}`)));
    expect(pintados).toEqual(oscuros);
  });
});
