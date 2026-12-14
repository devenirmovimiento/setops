// La ruta base de la imagen de la app de Home Assistant (docs/home-assistant.md). Next.js fija
// `basePath` al compilar, pero la ruta por la que Home Assistant sirve la app
// (`/api/hassio_ingress/<token>`) es de cada instalación y solo se sabe al arrancar. Así que
// la imagen se compila con una ruta marcadora (`RUTA_MARCADORA`) y, antes de arrancar Next,
// esto la cambia por la de verdad en lo compilado:
//
//   node ruta-base.mjs preparar <dir>        al construir la imagen (Dockerfile, etapa build-ha)
//   node ruta-base.mjs aplicar <dir> <ruta>  al arrancar (arrancar.mjs), como root
//
// `preparar` busca los archivos de `.next/` y `server.js` que llevan la marcadora y guarda una
// copia de cada uno en `<dir>/.ruta-base/`; `aplicar` los reescribe desde esas copias, así que
// se puede aplicar otra ruta las veces que haga falta. Si la ruta es la ya aplicada no toca
// nada. Sin dependencias: corre en la imagen, fuera de Next. Tests en tests/ruta-base-ha.test.ts.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/** La ruta con la que se compila la imagen de Home Assistant (`SETOPS_RUTA_BASE`). */
export const RUTA_MARCADORA = "/__setops_ruta_base__";
const NOMBRE = RUTA_MARCADORA.slice(1);

/**
 * La marcadora y la barra de delante, tal como sale en lo compilado: `/` en el código y el HTML,
 * `\/` dentro de una expresión regular (las rutas del manifiesto), `\\/` en esa expresión
 * metida en un JSON, y `%2F` en una dirección codificada.
 */
const PATRON = new RegExp(String.raw`(\\\\/|\\/|/|%2[Ff])` + NOMBRE, "g");

/** Las extensiones que se leen como texto. Una binaria con la marcadora es un error. */
const TEXTO = new Set([".js", ".mjs", ".cjs", ".json", ".html", ".rsc", ".meta", ".css", ".txt", ".body", ".map", ".webmanifest", ".xml", ".svg"]);

/** ¿Vale como ruta base? Vacía o segmentos de URL sin nada que escapar («/a/b»). */
export function rutaValida(ruta) {
  return ruta === "" || /^(\/[A-Za-z0-9._~-]+)+$/.test(ruta);
}

/** `texto` con la ruta marcadora cambiada por `ruta` («» la quita), en todas sus formas. */
export function sustituir(texto, ruta) {
  if (!rutaValida(ruta)) throw new Error(`ruta base no válida: «${ruta}»`);
  const segmentos = ruta === "" ? [] : ruta.slice(1).split("/");
  return texto.replace(PATRON, (_, barra) => segmentos.map((s) => barra + s).join(""));
}

/**
 * Las filas de texto largo del formato RSC (`<id>:T<longitud en hex>,<texto>`) dicen cuántos
 * bytes ocupan: cambiar la marcadora por una ruta de otra longitud dentro de una las rompería.
 * Devuelve si `texto` tiene la marcadora dentro de una de esas filas.
 */
export function marcadoraEnFilaDeTexto(texto) {
  const bytes = Buffer.from(texto, "utf8");
  const fila = /(?:^|\n)[0-9a-f]+:T([0-9a-f]+),/g;
  for (const m of texto.matchAll(fila)) {
    const inicio = Buffer.byteLength(texto.slice(0, m.index + m[0].length), "utf8");
    const cuerpo = bytes.subarray(inicio, inicio + parseInt(m[1], 16)).toString("utf8");
    if (cuerpo.includes(NOMBRE)) return true;
  }
  return false;
}

function recorrer(dir, rel = "") {
  const fuera = [];
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = path.posix.join(rel, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "cache") continue;
      fuera.push(...recorrer(dir, r));
    } else if (e.isFile()) fuera.push(r);
  }
  return fuera;
}

/** Los archivos de lo compilado en `dir` que pueden llevar la marcadora. */
function candidatos(dir) {
  const fuera = existsSync(path.join(dir, "server.js")) ? ["server.js"] : [];
  if (existsSync(path.join(dir, ".next"))) fuera.push(...recorrer(dir, ".next"));
  return fuera;
}

const ESTADO = ".ruta-base";

/** Al construir la imagen: guarda la copia de cada archivo con la marcadora. Devuelve cuántos. */
export function preparar(dir) {
  const con = [];
  for (const rel of candidatos(dir)) {
    const datos = readFileSync(path.join(dir, rel));
    if (!datos.includes(NOMBRE)) continue;
    if (!TEXTO.has(path.extname(rel))) throw new Error(`${rel} lleva la ruta marcadora y no es de texto: no se puede cambiar al arrancar`);
    const texto = datos.toString("utf8");
    if (rel.endsWith(".rsc") && marcadoraEnFilaDeTexto(texto)) {
      throw new Error(`${rel} lleva la ruta marcadora dentro de una fila de texto RSC: cambiarla rompería su longitud`);
    }
    const copia = path.join(dir, ESTADO, "originales", rel);
    mkdirSync(path.dirname(copia), { recursive: true });
    writeFileSync(copia, datos);
    con.push(rel);
  }
  if (con.length === 0) throw new Error(`ningún archivo de ${dir} lleva la ruta marcadora: ¿se compiló con SETOPS_RUTA_BASE=${RUTA_MARCADORA}?`);
  writeFileSync(path.join(dir, ESTADO, "archivos.json"), JSON.stringify(con, null, 1));
  return con.length;
}

/**
 * Al arrancar: escribe en `dir` los archivos con la marcadora cambiada por `ruta`. Si ya
 * estaba aplicada esa misma ruta, no hace nada. Devuelve cuántos archivos ha reescrito.
 */
export function aplicar(dir, ruta) {
  if (!rutaValida(ruta)) throw new Error(`ruta base no válida: «${ruta}»`);
  const estado = path.join(dir, ESTADO);
  const archivos = JSON.parse(readFileSync(path.join(estado, "archivos.json"), "utf8"));
  const huella = createHash("sha256").update(JSON.stringify([ruta, archivos])).digest("hex");
  const aplicada = path.join(estado, "aplicada");
  if (existsSync(aplicada) && readFileSync(aplicada, "utf8") === huella) return 0;
  for (const rel of archivos) {
    const nuevo = sustituir(readFileSync(path.join(estado, "originales", rel), "utf8"), ruta);
    if (nuevo.includes(NOMBRE)) throw new Error(`${rel}: queda la ruta marcadora en una forma que no se sabe cambiar`);
    const destino = path.join(dir, rel);
    const temporal = `${destino}.ruta-base-tmp`;
    writeFileSync(temporal, nuevo);
    renameSync(temporal, destino);
  }
  writeFileSync(aplicada, huella);
  return archivos.length;
}

// Uso desde la línea de órdenes (Dockerfile).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [orden, dir, ruta] = process.argv.slice(2);
  if (orden === "preparar" && dir) console.log(`[setops] Ruta base: ${preparar(dir)} archivos con la ruta marcadora.`);
  else if (orden === "aplicar" && dir && ruta !== undefined) console.log(`[setops] Ruta base «${ruta}»: ${aplicar(dir, ruta)} archivos reescritos.`);
  else {
    console.error("Uso: node ruta-base.mjs preparar <dir> | aplicar <dir> <ruta>");
    process.exit(2);
  }
}
