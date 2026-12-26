// Regresión visual del escenario de 30 cajas (simulador/muchas-cajas.ts; `npm run test:visual --
// muchas-cajas`): el inicio en sus dos densidades, la barra lateral, `/estaciones` en tabla,
// `/cultivos`, el tablero por fase y la pared en mosaico, en claro, a 390, 1440 y 2560 px.
//
// Determinista como las capturas de la demo (captura.ts): la web y la siembra con la fecha
// parada, y las estaciones congeladas, sin tic ni ruido. Antes de capturar espera a que la web
// haya sondeado todas las cajas que responden.

import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { sembrarMuchasCajas } from "../../scripts/sembrar-muchas-cajas";
import { arrancarMuchasCajas, type MuchasCajasEnMarcha } from "../../simulador/muchas-cajas";
import { arrancarEntorno, type EntornoE2E } from "../e2e/entorno";
import {
  abrir,
  AHORA_MS,
  ANCHOS,
  capturador,
  entornoRelojParado,
  navegadorDeCapturas,
  nuevaPagina,
  OPCIONES_CAPTURA,
  ZONA,
  type Ancho,
} from "./captura";
import { leerPng, type Imagen } from "./png";

const navegador = await navegadorDeCapturas(import.meta.url);
const { capturar, podar } = capturador(navegador);

/** Los anchos de esta batería: móvil, escritorio y muy ancho. */
const ANCHOS_MUCHAS: Ancho[] = ["movil", "escritorio", "muyAncho"];

const PANTALLAS: { nombre: string; ruta: string }[] = [
  { nombre: "inicio-compacta", ruta: "/?densidad=compacta" },
  { nombre: "inicio-tarjetas", ruta: "/?densidad=tarjetas" },
  { nombre: "estaciones-tabla", ruta: "/estaciones?ver=tabla" },
  { nombre: "cultivos", ruta: "/cultivos" },
  { nombre: "tablero", ruta: "/flujo" },
  { nombre: "pared-mosaico", ruta: "/pared?densidad=mosaico" },
];

/** Lo que se espera como mucho a que la web haya sondeado las cajas. */
const ESPERA_SONDEO_MS = 90_000;

let cajas: MuchasCajasEnMarcha;
let e: EntornoE2E;
const totalPrevisto = (PANTALLAS.length + 1) * ANCHOS_MUCHAS.length;

/** Espera a que haya una lectura del instante parado de cada caja que responde. */
async function esperarSondeo(base: string, cuantas: number): Promise<void> {
  const limite = performance.now() + ESPERA_SONDEO_MS;
  for (;;) {
    const db = new DatabaseSync(base, { readOnly: true });
    let n: number;
    try {
      n = Number((db.prepare("SELECT COUNT(DISTINCT estacion_id) AS n FROM lecturas WHERE ts >= ?").get(AHORA_MS / 1000) as { n: number }).n);
    } finally {
      db.close();
    }
    if (n >= cuantas) return;
    if (performance.now() > limite) throw new Error(`La web solo ha sondeado ${n} de las ${cuantas} cajas en ${ESPERA_SONDEO_MS} ms`);
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

beforeAll(async () => {
  if (!navegador) return;
  cajas = await arrancarMuchasCajas({ puertoBase: 0, congeladas: true });
  e = await arrancarEntorno(
    [],
    (db) => {
      // La siembra, con la misma fecha parada que la web y hasta el minuto anterior.
      vi.useFakeTimers({ toFake: ["Date"], now: AHORA_MS });
      try {
        sembrarMuchasCajas(db, { ahora_s: AHORA_MS / 1000 - 60, zona: ZONA, direcciones: cajas.direcciones });
      } finally {
        vi.useRealTimers();
      }
    },
    entornoRelojParado(),
  );
  // El primer sondeo arranca con la primera petición o con el servidor: se pide el inicio y se espera.
  await (await e.pedir("/")).text();
  await esperarSondeo(e.base, cajas.simuladores.length);
}, 600_000);

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  await cajas?.parar();
  podar(totalPrevisto, (f) => f.startsWith("muchas-"));
});

async function tomar(ancho: Ancho, ruta: string): Promise<Imagen> {
  const p = await nuevaPagina(navegador!, e.url, "claro", ancho);
  try {
    await abrir(p, e.url, ruta);
    return leerPng(await p.screenshot(OPCIONES_CAPTURA));
  } finally {
    await p.context().close();
  }
}

/**
 * La barra lateral como se ve, sin agrandar la ventana (su lista de cajas ocupa lo que queda de
 * alto): en escritorio, la columna; en el móvil, lo que sale al tocar «Más».
 */
async function tomarBarra(ancho: Ancho): Promise<Imagen> {
  const p = await nuevaPagina(navegador!, e.url, "claro", ancho);
  try {
    await abrir(p, e.url, "/cultivos", { entera: false });
    if (ancho !== "movil") return leerPng(await p.locator("[data-barra-lateral]").screenshot(OPCIONES_CAPTURA));
    await p.locator('[data-destino="mas"]').tap();
    await p.waitForTimeout(500);
    return leerPng(await p.screenshot(OPCIONES_CAPTURA));
  } finally {
    await p.context().close();
  }
}

describe.skipIf(!navegador)("regresión visual con 30 cajas", () => {
  for (const ancho of ANCHOS_MUCHAS) {
    describe(`claro, ${ANCHOS[ancho]} px`, () => {
      for (const { nombre, ruta } of PANTALLAS) {
        it(nombre, async () => {
          await capturar(`muchas-${nombre}-claro-${ANCHOS[ancho]}`, () => tomar(ancho, ruta));
        });
      }
      it("barra", async () => {
        await capturar(`muchas-barra-claro-${ANCHOS[ancho]}`, () => tomarBarra(ancho));
      });
    });
  }
});
