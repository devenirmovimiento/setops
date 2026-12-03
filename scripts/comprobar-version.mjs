#!/usr/bin/env node
// Comprueba que cada pieza de setops declara la misma versión en todos sus archivos y,
// si hay etiqueta de publicación, que coincide con ella. Node sin dependencias.
//
//   node scripts/comprobar-version.mjs                       # versiones y etiquetas de HEAD
//   node scripts/comprobar-version.mjs --etiqueta firmware-v0.3.0
//   node scripts/comprobar-version.mjs --raiz <carpeta>      # otra copia del repo (tests)
//
// Firmware: SETOPS_VERSION en firmware/include/config.h y "version" en
// firmware/lib/setops_core/library.json. Etiqueta firmware-vX.Y.Z.
// Web: "version" en web/package.json y en web/package-lock.json (raíz y paquete "").
// Etiqueta web-vX.Y.Z.
// Sin --etiqueta mira las etiquetas que apuntan a HEAD (si hay git); las que no
// empiezan por firmware-v ni web-v se ignoran.
//
// Sale con 0 si todo coincide y con 1 si algo no, diciendo qué archivo y qué valor.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PREFIJOS = { "firmware-v": "firmware", "web-v": "web" };

function uso(mensaje) {
  if (mensaje) console.error(mensaje);
  console.error("Uso: node scripts/comprobar-version.mjs [--etiqueta firmware-vX.Y.Z|web-vX.Y.Z] [--raiz <carpeta>]");
  process.exit(2);
}

function argumentos(argv) {
  const opciones = { etiquetas: [], raiz: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--etiqueta" || a === "--raiz") {
      const valor = argv[++i];
      if (!valor) uso(`Falta el valor de ${a}`);
      if (a === "--etiqueta") opciones.etiquetas.push(valor);
      else opciones.raiz = valor;
    } else if (a === "--ayuda" || a === "-h" || a === "--help") {
      uso();
    } else {
      uso(`Argumento desconocido: ${a}`);
    }
  }
  return opciones;
}

/** Lee un archivo del repo; si no se puede, apunta el error y devuelve null. */
function leer(raiz, relativa, errores) {
  try {
    return readFileSync(path.join(raiz, relativa), "utf8");
  } catch (e) {
    errores.push(`${relativa}: no se puede leer (${e.code ?? e.message})`);
    return null;
  }
}

function leerJson(raiz, relativa, errores) {
  const texto = leer(raiz, relativa, errores);
  if (texto === null) return null;
  try {
    return JSON.parse(texto);
  } catch (e) {
    errores.push(`${relativa}: JSON no válido (${e.message})`);
    return null;
  }
}

/** Fuentes de la versión de cada pieza: [archivo, valor o null]. */
export function fuentesDeVersion(raiz, errores) {
  const fuentes = { firmware: [], web: [] };

  const config = leer(raiz, "firmware/include/config.h", errores);
  if (config !== null) {
    const m = config.match(/^\s*#define\s+SETOPS_VERSION\s+"([^"]*)"/m);
    if (!m) errores.push('firmware/include/config.h: no se encuentra #define SETOPS_VERSION "..."');
    fuentes.firmware.push(["firmware/include/config.h (SETOPS_VERSION)", m ? m[1] : null]);
  }
  const libreria = leerJson(raiz, "firmware/lib/setops_core/library.json", errores);
  if (libreria) fuentes.firmware.push(["firmware/lib/setops_core/library.json", libreria.version ?? null]);

  const paquete = leerJson(raiz, "web/package.json", errores);
  if (paquete) fuentes.web.push(["web/package.json", paquete.version ?? null]);
  const bloqueo = leerJson(raiz, "web/package-lock.json", errores);
  if (bloqueo) {
    fuentes.web.push(["web/package-lock.json", bloqueo.version ?? null]);
    if (bloqueo.packages?.[""]) {
      fuentes.web.push(['web/package-lock.json (packages[""])', bloqueo.packages[""].version ?? null]);
    }
  }
  return fuentes;
}

function etiquetasDeHead(raiz) {
  try {
    const salida = execFileSync("git", ["-C", raiz, "tag", "--points-at", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return salida.split("\n").map((t) => t.trim()).filter(Boolean);
  } catch {
    return []; // sin git o fuera de un repositorio: solo se comparan los archivos
  }
}

export function comprobar({ raiz, etiquetas, explicitas }) {
  const errores = [];
  const lineas = [];
  const fuentes = fuentesDeVersion(raiz, errores);
  const versiones = {};

  for (const [pieza, lista] of Object.entries(fuentes)) {
    for (const [archivo, valor] of lista) {
      if (valor === null) errores.push(`${archivo}: sin versión`);
      else if (!SEMVER.test(valor)) errores.push(`${archivo}: «${valor}» no es una versión X.Y.Z`);
    }
    const distintas = [...new Set(lista.map(([, v]) => v).filter((v) => v !== null))];
    if (distintas.length > 1) {
      errores.push(
        `${pieza}: las versiones no coinciden:\n` + lista.map(([a, v]) => `    ${a}: ${v ?? "(sin versión)"}`).join("\n"),
      );
    } else if (distintas.length === 1) {
      versiones[pieza] = distintas[0];
      lineas.push(`${pieza}: ${distintas[0]} (${lista.map(([a]) => a).join(", ")})`);
    }
  }

  for (const etiqueta of etiquetas) {
    const prefijo = Object.keys(PREFIJOS).find((p) => etiqueta.startsWith(p));
    if (!prefijo) {
      if (explicitas) errores.push(`Etiqueta «${etiqueta}»: tiene que empezar por firmware-v o web-v`);
      continue;
    }
    const pieza = PREFIJOS[prefijo];
    const version = etiqueta.slice(prefijo.length);
    if (!SEMVER.test(version)) {
      errores.push(`Etiqueta «${etiqueta}»: «${version}» no es una versión X.Y.Z`);
    } else if (versiones[pieza] !== undefined && versiones[pieza] !== version) {
      errores.push(`Etiqueta «${etiqueta}»: el ${pieza} está en ${versiones[pieza]}, no en ${version}`);
    } else if (versiones[pieza] !== undefined) {
      lineas.push(`etiqueta ${etiqueta}: coincide`);
    }
  }
  return { errores, lineas, versiones };
}

const esPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (esPrincipal) {
  const opciones = argumentos(process.argv.slice(2));
  const raiz = path.resolve(opciones.raiz ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const explicitas = opciones.etiquetas.length > 0;
  const etiquetas = explicitas ? opciones.etiquetas : etiquetasDeHead(raiz);
  const { errores, lineas } = comprobar({ raiz, etiquetas, explicitas });
  for (const l of lineas) console.log(l);
  if (errores.length > 0) {
    for (const e of errores) console.error(`ERROR ${e}`);
    console.error("Versiones desalineadas: cámbialas a la vez (ver «Publicar una versión» en README.md).");
    process.exit(1);
  }
  console.log("Versiones alineadas.");
}
