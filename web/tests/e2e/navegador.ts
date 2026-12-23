// El navegador de las pruebas de extremo a extremo y de la regresión visual (Chromium de
// Playwright, `playwright-core`): el único sitio que lo arranca (web/README.md, «Comprobaciones»).
//
// - Con `SETOPS_E2E_NAVEGADOR=obligatorio`, si Chromium no arranca el archivo falla con el motivo
//   y cómo instalarlo: así una máquina de CI sin navegador no da por buenas pruebas que no midió.
// - Sin la variable, el archivo salta sus pruebas con navegador (devuelve null) y lo dice: un
//   aviso por archivo y, al final de la ejecución, el resumen de cuántos se saltaron y por qué
//   (navegador-registro.ts, el globalSetup de vitest.e2e.config.ts y vitest.visual.config.ts).
// - Con `SETOPS_E2E_CHROMIUM=/ruta/al/ejecutable` arranca ese Chromium en vez del que descarga
//   Playwright: para una máquina sin salida a internet que ya tiene uno instalado.

import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit, type Browser, type LaunchOptions } from "playwright-core";
import { inject } from "vitest";
import { INSTALAR } from "./navegador-registro";

declare module "vitest" {
  export interface ProvidedContext {
    /** Archivo en el que cada archivo de pruebas apunta que se saltó el navegador. */
    navegadorSaltados: string;
  }
}


/** ¿Pide el entorno que el navegador sea obligatorio? */
export function navegadorObligatorio(entorno: Record<string, string | undefined> = process.env): boolean {
  return entorno.SETOPS_E2E_NAVEGADOR?.trim().toLowerCase() === "obligatorio";
}

/** La primera línea del error de Playwright, que es la que dice qué falta. */
export function motivo(error: unknown): string {
  const texto = error instanceof Error ? error.message : String(error);
  // Sin el marco de caracteres de caja ni la línea «browserType.launch:», que no dicen qué falta.
  const lineas = texto.split("\n").map((l) => l.replace(/[═║╔╗╚╝]/g, "").trim());
  return lineas.find((l) => l && !/^=+$/.test(l) && !/^browserType\.\w+:$/.test(l)) ?? "error desconocido";
}

/** El Chromium de `SETOPS_E2E_CHROMIUM`, si se ha dado: opciones de `launch` que lo eligen. */
export function chromiumPropio(entorno: Record<string, string | undefined> = process.env): LaunchOptions {
  const ruta = entorno.SETOPS_E2E_CHROMIUM?.trim();
  return ruta ? { executablePath: ruta } : {};
}

/**
 * Arranca Chromium para el archivo de pruebas `archivo` (su `import.meta.url`). Sin navegador,
 * lanza un error si `SETOPS_E2E_NAVEGADOR=obligatorio`; si no, devuelve null, avisa y lo apunta
 * para el resumen final.
 */
export async function abrirNavegador(archivo: string, opciones?: LaunchOptions): Promise<Browser | null> {
  try {
    return await chromium.launch({ ...chromiumPropio(), ...opciones });
  } catch (error) {
    const nombre = path.basename(archivo.startsWith("file:") ? fileURLToPath(archivo) : archivo);
    const porque = motivo(error);
    if (navegadorObligatorio()) {
      throw new Error(
        `${nombre}: SETOPS_E2E_NAVEGADOR=obligatorio y Chromium no arranca (${porque}). ` +
          `Instálalo con \`${INSTALAR}\` o quita la variable para saltar estas pruebas.`,
      );
    }
    console.warn(`${nombre}: sin Chromium se saltan sus pruebas con navegador (${porque}). Para correrlas: \`${INSTALAR}\`.`);
    apuntarSaltado(nombre, porque);
    return null;
  }
}

/** El motor con el que arrancó `abrirNavegadorDispositivo`. */
export type Motor = "webkit" | "chromium";

/**
 * Arranca WebKit (el motor de Safari) para probar con el perfil de un iPhone o un iPad
 * (`devices` de Playwright). Si WebKit no arranca (en Linux, si faltan las bibliotecas del
 * sistema que pide, como `libicu74` en una distribución que trae otra versión), avisa del motivo
 * y cae a Chromium con `abrirNavegador`, que mantiene su regla de saltarse o fallar. Devuelve el
 * navegador y el motor con el que arrancó, o null si tampoco hay Chromium.
 */
export async function abrirNavegadorDispositivo(archivo: string): Promise<{ navegador: Browser; motor: Motor } | null> {
  try {
    return { navegador: await webkit.launch(), motor: "webkit" };
  } catch (error) {
    const nombre = path.basename(archivo.startsWith("file:") ? fileURLToPath(archivo) : archivo);
    console.warn(
      `${nombre}: WebKit no arranca (${motivo(error)}); se prueba con Chromium y el perfil del dispositivo. ` +
        "Para WebKit: `npx playwright install --with-deps webkit`.",
    );
    const navegador = await abrirNavegador(archivo);
    return navegador ? { navegador, motor: "chromium" } : null;
  }
}

function apuntarSaltado(nombre: string, porque: string): void {
  let registro: string | undefined;
  try {
    registro = inject("navegadorSaltados");
  } catch {
    registro = undefined;
  }
  if (registro) appendFileSync(registro, JSON.stringify({ nombre, porque }) + "\n");
}
