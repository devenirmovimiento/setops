#!/usr/bin/env node
// Genera los avisos de licencias de terceros que acompañan a los binarios del firmware.
//
//   node tools/avisos-terceros.mjs <carpeta-de-salida>      (desde firmware/, tras compilar)
//
// Deja en la carpeta:
//   AVISOS-DE-TERCEROS.txt            qué lleva el binario, con qué licencia, cómo
//                                     cumplir la LGPL y los textos de las licencias.
//   fuente-arduino-esp32-<v>.tar.gz   la fuente del núcleo Arduino-ESP32 (LGPL-2.1) con
//                                     la que se compiló, exactamente la instalada.
//
// Las versiones salen de los paquetes que tiene instalados PlatformIO (`pio system info`
// da su carpeta, o PLATFORMIO_CORE_DIR), no de una lista escrita aquí: si se sube la
// plataforma, los avisos cambian solos. Necesita haber compilado antes (`pio run -e
// esp32dev`) para que ArduinoJson, OneWire y DallasTemperature estén en .pio/libdeps. Lo
// usa scripts/publicar.sh.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENTORNO = "esp32dev";
const FIRMWARE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAIZ = path.resolve(FIRMWARE, "..");
const LICENCIAS = path.join(FIRMWARE, "licencias");

function falla(mensaje) {
  console.error(`ERROR: ${mensaje}`);
  process.exit(1);
}

const salida = process.argv[2];
if (!salida || process.argv.length > 3) {
  console.error("Uso: node tools/avisos-terceros.mjs <carpeta-de-salida>");
  process.exit(2);
}

function carpetaPlatformio() {
  if (process.env.PLATFORMIO_CORE_DIR) return process.env.PLATFORMIO_CORE_DIR;
  try {
    const info = JSON.parse(execFileSync("pio", ["system", "info", "--json-output"], { encoding: "utf8" }));
    return info.core_dir.value;
  } catch {
    return falla("no se pudo preguntar a PlatformIO por su carpeta (pio system info): ¿está instalado?");
  }
}

const paquetes = path.join(carpetaPlatformio(), "packages");
function leerPaquete(nombre) {
  const carpeta = path.join(paquetes, nombre);
  const manifiesto = path.join(carpeta, "package.json");
  if (!existsSync(manifiesto)) falla(`falta el paquete ${nombre} en ${paquetes}: compila antes con «pio run -e ${ENTORNO}»`);
  return { carpeta, ...JSON.parse(readFileSync(manifiesto, "utf8")) };
}
function leer(ruta) {
  if (!existsSync(ruta)) falla(`no existe ${ruta}`);
  return readFileSync(ruta, "utf8").replace(/\s+$/, "");
}
// El primer comentario /* ... */ de un archivo fuente que dice «Copyright», sin los
// asteriscos: es el aviso que la licencia BSD o MIT pide reproducir.
function avisoDeCabecera(ruta) {
  const m = [...leer(ruta).matchAll(/\/\*([\s\S]*?)\*\//g)].find((c) => /copyright/i.test(c[1]));
  if (!m) falla(`${ruta} no tiene un comentario con su aviso de copyright`);
  return m[1]
    .split("\n")
    .map((l) => l.replace(/^\s*\* ?/, "").replace(/\s+$/, ""))
    .join("\n")
    .trim();
}

const nucleo = leerPaquete("framework-arduinoespressif32");
const sdk = leerPaquete("framework-arduinoespressif32-esp32-libs");
const cadena = leerPaquete("toolchain-xtensa-esp-elf");
// «esp-idf: v6.1.1 051e4c4eb20», «arduino: release/v4.0.x 8f2cdd5bd»…
const versiones = Object.fromEntries(
  leer(path.join(sdk.carpeta, "versions.txt"))
    .split("\n")
    .map((l) => l.match(/^([^:]+):\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1].trim(), m[2].trim()]),
);
const [idfVersion, idfCommit] = (versiones["esp-idf"] ?? "").split(/\s+/);
const [, arduinoCommit] = (versiones.arduino ?? "").split(/\s+/);
if (!idfVersion) falla(`${sdk.carpeta}/versions.txt no dice la versión de ESP-IDF`);

const arduinoJson = path.join(FIRMWARE, ".pio/libdeps", ENTORNO, "ArduinoJson");
if (!existsSync(path.join(arduinoJson, "library.json")))
  falla(`no está ArduinoJson en ${arduinoJson}: compila antes con «pio run -e ${ENTORNO}»`);
const arduinoJsonVersion = JSON.parse(readFileSync(path.join(arduinoJson, "library.json"), "utf8")).version;

// Bibliotecas de la sonda del sustrato (DS18B20), fijadas en platformio.ini.
function biblioteca(nombre) {
  const carpeta = path.join(FIRMWARE, ".pio/libdeps", ENTORNO, nombre);
  if (!existsSync(path.join(carpeta, "library.json")))
    falla(`no está ${nombre} en ${carpeta}: compila antes con «pio run -e ${ENTORNO}»`);
  return { carpeta, version: JSON.parse(readFileSync(path.join(carpeta, "library.json"), "utf8")).version };
}
const oneWire = biblioteca("OneWire");
const dallas = biblioteca("DallasTemperature");

const setopsVersion = leer(path.join(FIRMWARE, "include/config.h")).match(/SETOPS_VERSION\s+"([^"]+)"/)?.[1];
if (!setopsVersion) falla("firmware/include/config.h no define SETOPS_VERSION");

const incluye = path.join(sdk.carpeta, "include");
const fuenteNucleo = `fuente-arduino-esp32-${nucleo.version}.tar.gz`;
const urlIdf = `https://github.com/espressif/esp-idf/tree/${idfCommit || idfVersion}`;
const urlArduino = `https://github.com/espressif/arduino-esp32/tree/${arduinoCommit || "master"}`;
const licencias = path.join(cadena.carpeta, "share/licenses");

const linea = "=".repeat(78);
const seccion = (titulo, cuerpo) => `${linea}\n${titulo}\n${linea}\n\n${cuerpo.replace(/\s+$/, "")}\n`;

const texto = [
  `AVISOS DE LICENCIAS DE TERCEROS - firmware de setops ${setopsVersion}

Este firmware es software libre con licencia MIT (archivo LICENSE, que va con estos
binarios y al final de este archivo). Para funcionar lleva enlazado, dentro del mismo
binario, software de terceros con sus propias licencias. Este archivo dice cuál, con qué
versión, dónde está su código fuente y reproduce los avisos y las licencias que piden.
Se genera al publicar, con tools/avisos-terceros.mjs, a partir de los paquetes con los
que se compiló.
`,
  seccion(
    "1. Qué lleva el binario",
    `- Núcleo Arduino para ESP32 (arduino-esp32), paquete de PlatformIO
  framework-arduinoespressif32 ${nucleo.version}${arduinoCommit ? `, commit ${arduinoCommit}` : ""}.
  Licencia: LGPL-2.1-or-later. Se compila desde su fuente junto con el firmware.
  Fuente: ${fuenteNucleo} (con esta versión) y ${urlArduino}

- ESP-IDF ${idfVersion}${idfCommit ? ` (commit ${idfCommit})` : ""}, de Espressif, precompilado en el paquete
  framework-arduinoespressif32-esp32-libs ${sdk.version}. Licencia: Apache-2.0.
  Fuente: ${urlIdf}
  Incluye, entre otros, estos componentes de terceros:
    - FreeRTOS (sistema operativo): MIT. Aviso en la sección 3.
    - lwIP (pila TCP/IP): BSD-3-Clause. Aviso en la sección 3.
    - wpa_supplicant (autenticación WiFi): BSD-3-Clause. Aviso en la sección 3.
    - TLSF (gestor de memoria): BSD-3-Clause. Aviso en la sección 3.
    - Mbed TLS / TF-PSA-Crypto (criptografía): Apache-2.0 (o GPL-2.0-or-later, a elegir;
      aquí se usa Apache-2.0).
    - mDNS de Espressif (espressif__mdns): Apache-2.0.
    - Bibliotecas binarias de Espressif para la radio (WiFi, PHY, coexistencia), que
      Espressif distribuye con ESP-IDF bajo sus propias condiciones.
  La lista completa de componentes de ESP-IDF y sus licencias está en
  https://docs.espressif.com/projects/esp-idf/en/${idfVersion}/esp32/COPYRIGHT.html

- ArduinoJson ${arduinoJsonVersion}, de Benoît Blanchon. Licencia: MIT.
  Fuente: https://github.com/bblanchon/ArduinoJson/tree/v${arduinoJsonVersion}

- OneWire ${oneWire.version}, de Jim Studt, Paul Stoffregen y otros (bus de un hilo de la sonda
  del sustrato). Licencia: MIT. Aviso en la sección 3.
  Fuente: https://github.com/PaulStoffregen/OneWire/tree/v${oneWire.version}

- DallasTemperature ${dallas.version}, de Miles Burton y otros (sonda DS18B20). Licencia: MIT.
  Fuente: https://github.com/milesburton/Arduino-Temperature-Control-Library/tree/v${dallas.version}

- Bibliotecas de ejecución de la cadena de compilación (toolchain-xtensa-esp-elf
  ${cadena.version}): libgcc y libstdc++ (GPL-3.0 con la GCC Runtime Library Exception,
  que no impone condiciones al programa compilado) y la biblioteca C de newlib (varias
  licencias de tipo BSD; avisos en la sección 4).
  Fuente: https://github.com/espressif/crosstool-NG

La imagen completa (setops-firmware-*-completo.bin) lleva además el cargador de
arranque y la tabla de particiones de ESP-IDF (Apache-2.0).
`,
  ),
  seccion(
    "2. LGPL-2.1: cómo obtener la fuente y volver a enlazar",
    `El núcleo arduino-esp32 tiene licencia LGPL-2.1-or-later y va enlazado de forma
estática dentro del binario. Para cumplir su apartado 6 a), cada versión publicada del
firmware lleva, en la misma página de la Release de GitHub:

- ${fuenteNucleo}: la fuente completa del núcleo (cores/, libraries/,
  variants/esp32/ y los archivos de compilación) con la que se compiló este binario.
- El código fuente completo de setops en esa etiqueta («Source code» de la Release, o
  https://github.com/devenirmovimiento/setops), con licencia MIT.

Para cambiar el núcleo y volver a enlazar el firmware con él:

1. Descarga y descomprime la fuente de setops de la misma etiqueta y
   ${fuenteNucleo} en una carpeta, y modifica el núcleo a tu gusto.
2. En firmware/platformio.ini, dentro de [env:esp32dev], añade
     platform_packages = platformio/framework-arduinoespressif32 @ file:///ruta/al/nucleo
3. Compila con «pio run -e esp32dev» desde firmware/.
4. Escribe el binario en la placa por USB («pio run -e esp32dev -t upload») o por WiFi
   (firmware/tools/ota.sh). La placa no tiene arranque seguro ni cifrado de flash: acepta
   cualquier firmware que le escribas.

Los pasos de compilación detallados están en firmware/README.md.
`,
  ),
  seccion(
    "3. Avisos de copyright de los componentes BSD y MIT",
    [
      ["FreeRTOS", path.join(incluye, "freertos/FreeRTOS-Kernel/include/freertos/FreeRTOS.h")],
      ["lwIP", path.join(incluye, "lwip/lwip/src/include/lwip/opt.h")],
      [`OneWire ${oneWire.version}`, path.join(oneWire.carpeta, "OneWire.cpp")],
    ]
      .map(([nombre, ruta]) => `--- ${nombre} ---\n\n${avisoDeCabecera(ruta)}\n`)
      .concat([
        `--- wpa_supplicant ---

Copyright (c) 2002-2019, Jouni Malinen <j@w1.fi> and contributors.
All Rights Reserved.
Distribuido con la licencia BSD-3-Clause (texto en la sección 5).
`,
        `--- TLSF ---

Copyright (c) 2006-2016, Matthew Conte. All rights reserved.
Distribuido con la licencia BSD-3-Clause (texto en la sección 5).
`,
      ])
      .join("\n"),
  ),
  seccion("4. Avisos de newlib (biblioteca C)", leer(path.join(licencias, "newlib/COPYING.NEWLIB"))),
  seccion(
    "5. Textos de las licencias",
    [
      ["setops (LICENSE)", path.join(RAIZ, "LICENSE")],
      [`ArduinoJson ${arduinoJsonVersion} (MIT)`, path.join(arduinoJson, "LICENSE.txt")],
      [`DallasTemperature ${dallas.version} (MIT)`, path.join(dallas.carpeta, "LICENSE")],
      ["GNU Lesser General Public License 2.1 (arduino-esp32)", path.join(LICENCIAS, "LGPL-2.1.txt")],
      ["Apache License 2.0 (ESP-IDF, Mbed TLS, mDNS)", path.join(LICENCIAS, "Apache-2.0.txt")],
      ["BSD-3-Clause (lwIP, wpa_supplicant, TLSF)", path.join(LICENCIAS, "BSD-3-Clause.txt")],
      ["GCC Runtime Library Exception (libgcc, libstdc++)", path.join(licencias, "gcc/COPYING.RUNTIME")],
    ]
      .map(([titulo, ruta]) => `--- ${titulo} ---\n\n${leer(ruta)}\n`)
      .join("\n"),
  ),
].join("\n");

mkdirSync(salida, { recursive: true });
writeFileSync(path.join(salida, "AVISOS-DE-TERCEROS.txt"), texto);

// La fuente del núcleo: lo que se compila (cores, libraries, la variante de la placa y
// los archivos de compilación), sin tools/ (binarios y scripts de subida, 60 MB), y con
// el texto de la LGPL dentro, que el paquete de PlatformIO no trae.
const temporal = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "avisos-"));
try {
  const raizTar = `arduino-esp32-${nucleo.version}`;
  const contenido = ["cores", "libraries", "variants/esp32", "package.json", "platform.txt", "boards.txt",
    "CMakeLists.txt", "Kconfig.projbuild", "idf_component.yml"].filter((p) => existsSync(path.join(nucleo.carpeta, p)));
  const destino = path.join(temporal, raizTar);
  for (const p of contenido) cpSync(path.join(nucleo.carpeta, p), path.join(destino, p), { recursive: true });
  copyFileSync(path.join(LICENCIAS, "LGPL-2.1.txt"), path.join(destino, "LICENSE.md"));
  execFileSync("tar", ["-czf", path.resolve(salida, fuenteNucleo), "-C", temporal, raizTar]);
} finally {
  rmSync(temporal, { recursive: true, force: true });
}
console.log(`Avisos: ${path.join(salida, "AVISOS-DE-TERCEROS.txt")}`);
console.log(`Fuente del núcleo (LGPL): ${path.join(salida, fuenteNucleo)}`);
