#!/usr/bin/env node
// Genera los avisos de licencias de terceros de la web: cada paquete de npm que va en
// producción (los de package-lock.json que no son solo de desarrollo y están instalados),
// con su versión, su licencia y el texto de sus archivos LICENSE/NOTICE, más las
// bibliotecas que Next.js lleva ya empaquetadas en next/dist/compiled.
//
//   node scripts/avisos-terceros.mjs [salida]      (desde web/, con node_modules instalado)
//
// Sin salida escribe AVISOS-DE-TERCEROS.txt. La imagen Docker lo genera al compilar y lo
// deja en /app junto con LICENSE (ver Dockerfile).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ARCHIVO_DE_LICENCIA = /^(licen[cs]e|copying|notice)([.-].*)?$/i;

function archivosDeLicencia(carpeta) {
  return readdirSync(carpeta)
    .filter((f) => ARCHIVO_DE_LICENCIA.test(f) && statSync(path.join(carpeta, f)).isFile())
    .sort();
}

function licenciaDeclarada(pkg) {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(" OR ");
  return "sin declarar";
}

// Sin archivo de licencia, el apartado «License»/«Licensing» del README, que es donde lo
// ponen algunos paquetes (los binarios de libvips de sharp, por ejemplo).
function licenciaDelReadme(carpeta) {
  const readme = readdirSync(carpeta).find((f) => /^readme(\.md)?$/i.test(f));
  if (!readme) return null;
  const m = readFileSync(path.join(carpeta, readme), "utf8").match(/^(#{1,3}) *licen[cs]\w*[^\n]*\n([\s\S]*?)(?=^#{1,3} |(?![\s\S]))/im);
  return m ? m[2].trim() : null;
}

function bloque(titulo, carpeta, archivos) {
  const textos = archivos.map((f) => readFileSync(path.join(carpeta, f), "utf8").replace(/\s+$/, ""));
  if (!textos.length) textos.push(licenciaDelReadme(carpeta) ?? "(el paquete no trae archivo de licencia)");
  return `--- ${titulo} ---\n\n${textos.join("\n\n")}\n`;
}

const COPYLEFT = /\b(L?GPL|MPL)/;
function repositorio(pkg) {
  const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  return (url ?? pkg.homepage ?? "").replace(/^git\+/, "").replace(/\.git$/, "");
}

/** Paquetes de producción instalados: [{ nombre, version, licencia, carpeta }]. */
export function paquetesDeProduccion(web) {
  const lock = JSON.parse(readFileSync(path.join(web, "package-lock.json"), "utf8"));
  const vistos = new Map();
  for (const [ruta, info] of Object.entries(lock.packages ?? {})) {
    if (!ruta || info.dev || info.link) continue;
    const carpeta = path.join(web, ruta);
    const manifiesto = path.join(carpeta, "package.json");
    // Los opcionales de otra plataforma (binarios de @next/swc-*, @img/*) no se instalan.
    if (!existsSync(manifiesto)) continue;
    const pkg = JSON.parse(readFileSync(manifiesto, "utf8"));
    const nombre = pkg.name ?? ruta.slice(ruta.lastIndexOf("node_modules/") + "node_modules/".length);
    const clave = `${nombre}@${pkg.version}`;
    if (!vistos.has(clave))
      vistos.set(clave, { nombre, version: pkg.version, licencia: licenciaDeclarada(pkg), carpeta, repositorio: repositorio(pkg) });
  }
  return [...vistos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre) || a.version.localeCompare(b.version));
}

/** Las bibliotecas que Next.js trae empaquetadas, con su archivo de licencia. */
function compiladasDeNext(web) {
  const raiz = path.join(web, "node_modules/next/dist/compiled");
  if (!existsSync(raiz)) return [];
  const resultado = [];
  const recorrer = (carpeta, nivel) => {
    const archivos = archivosDeLicencia(carpeta);
    if (archivos.length) resultado.push({ nombre: path.relative(raiz, carpeta), carpeta, archivos });
    if (nivel >= 3) return;
    for (const e of readdirSync(carpeta, { withFileTypes: true }))
      if (e.isDirectory()) recorrer(path.join(carpeta, e.name), nivel + 1);
  };
  for (const e of readdirSync(raiz, { withFileTypes: true }))
    if (e.isDirectory()) recorrer(path.join(raiz, e.name), 1);
  return resultado.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export function generarAvisos(web) {
  const propio = JSON.parse(readFileSync(path.join(web, "package.json"), "utf8"));
  const paquetes = paquetesDeProduccion(web);
  const compiladas = compiladasDeNext(web);
  const linea = "=".repeat(78);
  const seccion = (titulo, cuerpo) => `${linea}\n${titulo}\n${linea}\n\n${cuerpo.replace(/\s+$/, "")}\n`;
  const ancho = Math.max(...paquetes.map((p) => `${p.nombre}@${p.version}`.length));
  const copyleft = paquetes.filter((p) => COPYLEFT.test(p.licencia));
  const licencias = path.join(web, "licencias");
  return [
    `AVISOS DE LICENCIAS DE TERCEROS - web de setops ${propio.version}

La web de setops es software libre con licencia MIT (archivo LICENSE, junto a este). La
imagen lleva además los paquetes de npm de esta lista, cada uno con su licencia, y se
construye sobre la imagen oficial node:22-alpine (Node.js, licencia MIT, y paquetes de
Alpine Linux con las suyas: https://github.com/nodejs/node/blob/main/LICENSE y
https://pkgs.alpinelinux.org). Se genera al compilar la imagen, con
scripts/avisos-terceros.mjs, a partir de package-lock.json y de node_modules.
`,
    seccion(
      `1. Paquetes de npm (${paquetes.length})`,
      paquetes.map((p) => `${`${p.nombre}@${p.version}`.padEnd(ancho)}  ${p.licencia}`).join("\n"),
    ),
    seccion(
      "2. Textos de las licencias de los paquetes",
      paquetes.map((p) => bloque(`${p.nombre}@${p.version} (${p.licencia})`, p.carpeta, archivosDeLicencia(p.carpeta))).join("\n"),
    ),
    seccion(
      "3. Bibliotecas empaquetadas dentro de Next.js (next/dist/compiled)",
      compiladas.length
        ? compiladas.map((c) => bloque(c.nombre, c.carpeta, c.archivos)).join("\n")
        : "(no hay bibliotecas empaquetadas con archivo de licencia)",
    ),
    ...(copyleft.length
      ? [
          seccion(
            "4. Bibliotecas con licencia LGPL: fuente y textos de la licencia",
            `Estos paquetes llevan bibliotecas con licencia LGPL (o MPL) que se cargan de forma
dinámica, como archivos aparte dentro de node_modules: se pueden sustituir por otra
versión compilada a partir de su fuente. La fuente de cada una, en la versión indicada,
está en su repositorio:

${copyleft.map((p) => `- ${p.nombre}@${p.version} (${p.licencia}): ${p.repositorio || "ver su package.json"}`).join("\n")}

--- GNU Lesser General Public License 3.0 ---

${readFileSync(path.join(licencias, "LGPL-3.0.txt"), "utf8").trim()}

--- GNU General Public License 3.0 (a la que remite la LGPL 3.0) ---

${readFileSync(path.join(licencias, "GPL-3.0.txt"), "utf8").trim()}
`,
          ),
        ]
      : []),
  ].join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const salida = path.resolve(process.argv[2] ?? path.join(web, "AVISOS-DE-TERCEROS.txt"));
  writeFileSync(salida, generarAvisos(web));
  console.log(`Avisos de terceros: ${salida}`);
}
