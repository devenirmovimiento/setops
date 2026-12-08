// Lo que usa `npm run test:visual` sin navegador (tests/visual/): el PNG propio, que lee y
// escribe sin perder nada, y la comparación con su umbral y su imagen de diferencias.

import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { comparar, TOLERANCIA_CANAL } from "../tests/visual/comparar";
import { escribirPng, leerPng, type Imagen } from "../tests/visual/png";

function imagen(ancho: number, alto: number, pixel: (x: number, y: number) => [number, number, number, number]): Imagen {
  const datos = new Uint8Array(ancho * alto * 4);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) datos.set(pixel(x, y), (y * ancho + x) * 4);
  return { ancho, alto, datos };
}

const degradado = imagen(37, 23, (x, y) => [(x * 7) & 255, (y * 11) & 255, (x * y) & 255, x % 5 === 0 ? 128 : 255]);

describe("PNG de las capturas", () => {
  it("lo que escribe se lee igual, byte a byte", () => {
    const leida = leerPng(escribirPng(degradado));
    expect(leida.ancho).toBe(37);
    expect(leida.alto).toBe(23);
    expect(Buffer.from(leida.datos).equals(Buffer.from(degradado.datos))).toBe(true);
  });

  it("lee RGB sin alfa (como guarda Chromium) con alfa 255", () => {
    // Un PNG de 2 × 1 en RGB, filtro 0, hecho a mano.
    const crc = (b: Buffer) => {
      let c = 0xffffffff;
      for (const x of b) {
        c ^= x;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const trozo = (nombre: string, cuerpo: Buffer) => {
      const largo = Buffer.alloc(4);
      largo.writeUInt32BE(cuerpo.length);
      const tipo = Buffer.from(nombre, "latin1");
      const suma = Buffer.alloc(4);
      suma.writeUInt32BE(crc(Buffer.concat([tipo, cuerpo])));
      return Buffer.concat([largo, tipo, cuerpo, suma]);
    };
    const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      trozo("IHDR", ihdr),
      trozo("IDAT", deflateSync(Buffer.from([0, 10, 20, 30, 40, 50, 60]))),
      trozo("IEND", Buffer.alloc(0)),
    ]);
    expect([...leerPng(png).datos]).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
  });

  it("rechaza lo que no es PNG", () => {
    expect(() => leerPng(Buffer.from("no soy una imagen"))).toThrow(/no es un PNG/);
  });
});

describe("comparación de capturas", () => {
  it("iguales: ningún píxel distinto", () => {
    expect(comparar(degradado, degradado).distintos).toBe(0);
  });

  it("dentro de la tolerancia por canal no cuenta; por encima, sí, y sale en rojo", () => {
    const casi = imagen(37, 23, (x, y) => {
      const o = (y * 37 + x) * 4;
      const [r, g, b, a] = degradado.datos.slice(o, o + 4);
      return [Math.min(255, r + TOLERANCIA_CANAL), g, b, a];
    });
    expect(comparar(degradado, casi).distintos).toBe(0);

    const otra = { ...degradado, datos: degradado.datos.slice() };
    otra.datos[(5 * 37 + 3) * 4 + 2] ^= 0x40;
    const r = comparar(degradado, otra);
    expect(r.distintos).toBe(1);
    expect(r.otroTamano).toBe(false);
    expect([...r.diferencias.datos.slice((5 * 37 + 3) * 4, (5 * 37 + 3) * 4 + 4)]).toEqual([230, 0, 0, 255]);
  });

  it("otro tamaño: lo que sobra cuenta como distinto y sale en magenta", () => {
    const mas = imagen(37, 24, (x, y) => (y < 23 ? [...degradado.datos.slice((y * 37 + x) * 4, (y * 37 + x) * 4 + 4)] as [number, number, number, number] : [0, 0, 0, 255]));
    const r = comparar(degradado, mas);
    expect(r.otroTamano).toBe(true);
    expect(r.distintos).toBe(37);
    expect(r.diferencias.alto).toBe(24);
    expect([...r.diferencias.datos.slice(23 * 37 * 4, 23 * 37 * 4 + 4)]).toEqual([255, 0, 255, 255]);
  });
});
