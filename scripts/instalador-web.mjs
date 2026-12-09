#!/usr/bin/env node
// Pone una versión del firmware en el instalador desde el navegador (docs/instalar/): copia
// la imagen completa a docs/instalar/firmware/, borra la de la versión anterior y reescribe
// manifest.json (formato de ESP Web Tools) para que apunte a ella. Lo llama
// scripts/publicar.sh después de crear la GitHub Release del firmware; se puede usar a mano.
//
//   node scripts/instalador-web.mjs [--en-seco] [--forzar] [--raiz <dir>] X.Y.Z <imagen-completa.bin>
//
// La imagen va junto a la página, y no enlazada a la descarga de la release, porque la
// descarga de GitHub no manda cabeceras CORS y ESP Web Tools la lee con fetch().
// No baja de versión: si el manifiesto ya tiene una más nueva, no toca nada (--forzar sí).
// --en-seco comprueba y dice qué haría, sin escribir.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function uso() {
  console.error("Uso: node scripts/instalador-web.mjs [--en-seco] [--forzar] [--raiz <dir>] X.Y.Z <imagen-completa.bin>");
  process.exit(2);
}
function falla(mensaje) {
  console.error(`ERROR: ${mensaje}`);
  process.exit(1);
}

/** -1, 0 o 1, como un comparador; las versiones son X.Y.Z. */
export function compararVersiones(a, b) {
  const pa = a.match(SEMVER).slice(1).map(Number);
  const pb = b.match(SEMVER).slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

/** El manifiesto de ESP Web Tools para una versión: una sola pieza, la imagen completa en 0x0. */
export function manifiesto(version) {
  return {
    name: "setops",
    version,
    // El firmware no habla Improv por serie: sin esto, el diálogo espera 10 s a que conteste.
    new_install_improv_wait_time: 0,
    builds: [{ chipFamily: "ESP32", parts: [{ path: `firmware/${nombreImagen(version)}`, offset: 0 }] }],
  };
}

export function nombreImagen(version) {
  return `setops-firmware-${version}-completo.bin`;
}

function principal(argumentos) {
  let enSeco = false;
  let forzar = false;
  let raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const resto = [];
  for (let i = 0; i < argumentos.length; i++) {
    const a = argumentos[i];
    if (a === "--en-seco") enSeco = true;
    else if (a === "--forzar") forzar = true;
    else if (a === "--raiz") raiz = path.resolve(argumentos[++i] ?? uso());
    else if (a.startsWith("-")) uso();
    else resto.push(a);
  }
  if (resto.length !== 2) uso();
  const [version, imagen] = resto;
  if (!SEMVER.test(version)) falla(`la versión tiene que ser X.Y.Z, no «${version}»`);
  if (!existsSync(imagen) || !statSync(imagen).isFile()) falla(`no existe la imagen ${imagen}`);
  const bytes = statSync(imagen).size;
  // La imagen completa empieza con 4 KiB de relleno y el cargador en 0x1000: algo más
  // pequeño es la aplicación sola (setops-firmware-X.Y.Z.bin), que en 0x0 no arranca.
  if (bytes < 0x10000) falla(`${imagen} ocupa ${bytes} bytes: no parece la imagen completa (va en 0x0)`);

  const carpeta = path.join(raiz, "docs/instalar");
  const rutaManifiesto = path.join(carpeta, "manifest.json");
  if (!existsSync(rutaManifiesto)) falla(`no existe ${rutaManifiesto}`);
  const anterior = JSON.parse(readFileSync(rutaManifiesto, "utf8")).version;
  if (SEMVER.test(anterior ?? "") && compararVersiones(version, anterior) < 0 && !forzar) {
    console.log(`El instalador ya ofrece el firmware ${anterior}, más nuevo que ${version}: no se cambia (--forzar para hacerlo).`);
    return;
  }

  const carpetaImagenes = path.join(carpeta, "firmware");
  const destino = path.join(carpetaImagenes, nombreImagen(version));
  const sobran = existsSync(carpetaImagenes)
    ? readdirSync(carpetaImagenes).filter((f) => f.endsWith(".bin") && f !== nombreImagen(version))
    : [];
  const relativa = (p) => path.relative(raiz, p);
  if (enSeco) {
    console.log(`En seco: se copiaría ${imagen} a ${relativa(destino)} (${bytes} bytes)`);
    for (const f of sobran) console.log(`En seco: se borraría ${relativa(path.join(carpetaImagenes, f))}`);
    console.log(`En seco: ${relativa(rutaManifiesto)} pasaría de ${anterior} a ${version}`);
    return;
  }
  mkdirSync(carpetaImagenes, { recursive: true });
  copyFileSync(imagen, destino);
  for (const f of sobran) rmSync(path.join(carpetaImagenes, f));
  writeFileSync(rutaManifiesto, `${JSON.stringify(manifiesto(version), null, 2)}\n`);
  console.log(`Instalador: firmware ${version} en ${relativa(destino)} (${bytes} bytes); manifest.json actualizado.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2));
}
