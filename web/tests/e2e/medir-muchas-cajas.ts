// `npm run medir:muchas-cajas -- [--capturas DIR] [--sin-capturas]`: la medición de
// docs/interfaz/muchas-cajas.md. Siembra el escenario de 30 cajas con 24 h de lecturas en una
// base temporal, levanta sus estaciones simuladas y la web compilada (`next start`; compila si
// hace falta), y saca por la salida, en Markdown:
//
// - el tiempo de respuesta del servidor de inicio, /estaciones, /cultivos, /tareas, /graficas
//   y /pared: la primera petición y la mediana y el máximo de las siguientes, con su tamaño;
// - las consultas SQL de cada carga (tests/e2e/contar-sql.mjs), el mínimo de varias para dejar
//   fuera las del sondeo de fondo, y las que más se repiten en el inicio;
// - con Chromium de Playwright, el alto de cada página a 390 y 1440 px y las capturas del
//   inicio, la barra lateral y /estaciones (JPEG, las tres primeras pantallas, en `--capturas`). Sin Chromium descargado,
//   `SETOPS_E2E_CHROMIUM=/ruta/al/ejecutable` usa uno ya instalado.
//
// Vive en tests/ y no en scripts/ porque usa el entorno de las pruebas de extremo a extremo y
// Playwright, que no entran en la imagen Docker (tests/contexto-docker.test.ts).
//
// Los tiempos dependen de la máquina: sirven para comparar antes y después en la misma.

import { mkdirSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Browser, Page } from "playwright-core";
import { arrancarMuchasCajas } from "../../simulador/muchas-cajas";
import { arrancarEntorno } from "./entorno";
import { abrirNavegador } from "./navegador";
import { HORAS_POR_DEFECTO, sembrarMuchasCajas } from "../../scripts/sembrar-muchas-cajas";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.resolve(AQUI, "..", "..", "..", "docs", "interfaz", "capturas");

/** Las pantallas principales: las mismas que recorre tests/e2e/muchas-cajas.e2e.ts. */
export const PAGINAS_MEDIDAS = ["/inicio", "/estaciones", "/cultivos", "/tareas", "/graficas", "/pared"] as const;
const ANCHOS = [390, 1440] as const;
const REPETICIONES = 9;
const PANTALLAS_CAPTURADAS = 3;
const REPETICIONES_SQL = 5;

const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const ms = (v: number) => `${Math.round(v)} ms`;

async function puertoLibre(): Promise<number> {
  return new Promise((ok, ko) => {
    const s = net.createServer();
    s.once("error", ko);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => ok(port));
    });
  });
}

interface CuentaSql {
  total: number;
  consultas: [string, number][];
}

async function principal(): Promise<void> {
  const { values } = parseArgs({
    options: { capturas: { type: "string", default: CAPTURAS }, "sin-capturas": { type: "boolean", default: false } },
  });
  const contador = await puertoLibre();
  const sql = async (ruta = "/"): Promise<CuentaSql> => (await fetch(`http://127.0.0.1:${contador}${ruta}`)).json() as Promise<CuentaSql>;

  const cajas = await arrancarMuchasCajas({ puertoBase: 0 });
  let navegador: Browser | null = null;
  const entorno = await arrancarEntorno(
    [],
    (db) => void sembrarMuchasCajas(db, { horas: HORAS_POR_DEFECTO, direcciones: cajas.direcciones }),
    { NODE_OPTIONS: `--import ${path.join(AQUI, "contar-sql.mjs")}`, SETOPS_CONTAR_SQL_PUERTO: String(contador), SETOPS_BUSCAR_VERSIONES: "no" },
  );
  try {
    // Dos vueltas del sondeo: las cajas ya salen conectadas y el motor de alertas ha pasado.
    await new Promise((ok) => setTimeout(ok, 25_000));

    console.log(`Máquina: ${os.cpus()[0]?.model ?? "?"} (${os.cpus().length} hilos), Node ${process.version}.\n`);
    console.log("| Página | Primera petición | Mediana | Máximo | HTML |");
    console.log("|---|---:|---:|---:|---:|");
    for (const ruta of PAGINAS_MEDIDAS) {
      const tiempos: number[] = [];
      let bytes = 0;
      for (let i = 0; i < REPETICIONES; i++) {
        const t0 = performance.now();
        const r = await entorno.pedir(ruta);
        bytes = (await r.arrayBuffer()).byteLength;
        tiempos.push(performance.now() - t0);
        if (r.status !== 200) throw new Error(`GET ${ruta}: ${r.status}`);
      }
      const [primera, ...resto] = tiempos;
      console.log(`| \`${ruta}\` | ${ms(primera)} | ${ms(mediana(resto))} | ${ms(Math.max(...resto))} | ${Math.round(bytes / 1024)} kB |`);
    }

    console.log("\n| Página | Consultas SQL por carga | Consultas distintas |");
    console.log("|---|---:|---:|");
    let delInicio: CuentaSql | null = null;
    for (const ruta of PAGINAS_MEDIDAS) {
      let mejor: CuentaSql | null = null;
      for (let i = 0; i < REPETICIONES_SQL; i++) {
        await sql("/reiniciar");
        await (await entorno.pedir(ruta)).arrayBuffer();
        const cuenta = await sql();
        if (mejor === null || cuenta.total < mejor.total) mejor = cuenta;
      }
      if (ruta === "/inicio") delInicio = mejor;
      console.log(`| \`${ruta}\` | ${mejor!.total} | ${mejor!.consultas.length} |`);
    }
    console.log("\nLas que más se repiten en una carga del inicio:\n");
    console.log("| Veces | Consulta |");
    console.log("|---:|---|");
    for (const [texto, veces] of delInicio!.consultas.slice(0, 12)) {
      console.log(`| ${veces} | \`${texto.length > 150 ? `${texto.slice(0, 150)}…` : texto}\` |`);
    }

    // Como las pruebas de extremo a extremo: el de Playwright o el de `SETOPS_E2E_CHROMIUM`.
    navegador = await abrirNavegador(import.meta.url);
    if (!navegador) {
      console.log("\nSin Chromium no hay alturas ni capturas.");
      return;
    }
    if (!values["sin-capturas"]) mkdirSync(values.capturas, { recursive: true });
    console.log("\n| Página | Ancho | Alto del documento | Pantallas | Elementos | Desborde horizontal |");
    console.log("|---|---:|---:|---:|---:|---|");
    for (const ancho of ANCHOS) {
      const alto = ancho === 390 ? 844 : 900;
      const contexto = await navegador.newContext({
        viewport: { width: ancho, height: alto },
        locale: "es-ES",
        ...(ancho === 390 ? { isMobile: true, hasTouch: true } : {}),
      });
      const p: Page = await contexto.newPage();
      // Las páginas miden decenas de pantallas: la captura se queda con las tres primeras (el
      // alto entero va en la tabla).
      const principio = async () => ({
        fullPage: true,
        clip: { x: 0, y: 0, width: ancho, height: Math.min(await p.evaluate(() => document.documentElement.scrollHeight), PANTALLAS_CAPTURADAS * alto) },
      });
      const captura = async (nombre: string, opciones: Parameters<Page["screenshot"]>[0] = {}) => {
        if (values["sin-capturas"]) return;
        await p.screenshot({ path: path.join(values.capturas, `muchas-cajas-${nombre}-${ancho}.jpg`), type: "jpeg", quality: 55, ...opciones });
      };
      for (const ruta of PAGINAS_MEDIDAS) {
        await p.goto(`${entorno.url}${ruta}`, { waitUntil: "load" });
        const m = await p.evaluate(() => ({
          alto: document.documentElement.scrollHeight,
          ancho: document.documentElement.scrollWidth,
          ventana: document.documentElement.clientWidth,
          elementos: document.querySelectorAll("*").length,
        }));
        console.log(
          `| \`${ruta}\` | ${ancho} px | ${m.alto.toLocaleString("es-ES")} px | ${(m.alto / alto).toFixed(1)} | ${m.elementos.toLocaleString("es-ES")} | ${m.ancho > m.ventana ? `sí: ${m.ancho} px` : "no"} |`,
        );
        if (ruta === "/inicio") {
          await captura("inicio", await principio());
          // La barra lateral: a 1440 px, la columna de la izquierda; en el móvil, tras «Más».
          if (ancho === 390) {
            await p.locator('[data-destino="mas"]').tap();
            await p.waitForTimeout(400);
            await captura("barra");
          } else {
            const barra = await p.locator("[data-barra-lateral]").evaluate((el) => ({ alto: el.scrollHeight, visible: el.clientHeight, enlaces: el.querySelectorAll("a").length }));
            console.log(`| barra lateral | ${ancho} px | ${barra.alto.toLocaleString("es-ES")} px (se ven ${barra.visible}) | ${(barra.alto / alto).toFixed(1)} | ${barra.enlaces} enlaces | |`);
            await captura("barra", { clip: { x: 0, y: 0, width: 320, height: alto } });
          }
        }
        if (ruta === "/estaciones") await captura("estaciones", await principio());
      }
      await contexto.close();
    }
  } finally {
    await navegador?.close();
    await entorno.parar();
    await cajas.parar();
  }
}

principal().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e);
    process.exit(1);
  },
);
