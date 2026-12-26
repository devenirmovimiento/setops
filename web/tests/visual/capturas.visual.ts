// Regresión visual (`npm run test:visual`, web/README.md, «Regresión visual»). Con Chromium de
// Playwright (`playwright-core`) sobre la web en modo demo, captura:
// - cada sección del catálogo (`/referencia/componentes/<id>`, solo el contenido, sin la barra),
//   en claro y en oscuro, a 1440 y a 390 px;
// - las pantallas principales (`PANTALLAS`, abajo), enteras, en claro, a 1440 y a 390 px, y
//   también a 1920 y a 2560 (los dos anchos de página, el lateral del panel y las columnas de
//   los formularios en pantallas anchas);
// y compara cada una con su referencia (captura.ts). El escenario de 30 cajas va aparte, en
// muchas-cajas.visual.ts.
//
// Determinista: el servidor corre con la fecha parada (reloj-fijo.mjs) y las estaciones de la
// demo congeladas (`SETOPS_DEMO_CONGELADA`), el navegador con la misma fecha parada, el
// movimiento reducido, las animaciones apagadas y sin cursor de texto; la zona horaria, el
// idioma y la escala de píxel son fijos, y la letra va sin subpíxel. El render de la letra sí depende de la máquina, por
// eso las referencias van por plataforma (sistema y versión de Chromium) y se comparan en la
// misma en que se generaron.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, it } from "vitest";
import { SECCIONES_CATALOGO } from "@/app/referencia/componentes/secciones";
import { arrancarEntorno, type EntornoE2E } from "../e2e/entorno";
import {
  abrir,
  ANCHOS,
  capturador,
  entornoRelojParado,
  navegadorDeCapturas,
  nuevaPagina,
  OPCIONES_CAPTURA,
  type Ancho,
  type Tema,
} from "./captura";
import { leerPng, type Imagen } from "./png";

const navegador = await navegadorDeCapturas(import.meta.url);
const { capturar, podar } = capturador(navegador);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-visual-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let totalPrevisto = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    ...entornoRelojParado(),
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
    SETOPS_DEMO_CONGELADA: "si",
  });
  // Abrir «Placa y composición» por primera vez apunta lo que ha cambiado en la placa desde la
  // siembra, y según quién acabe antes la lista de «Cambios» lo enseña ya o en la visita
  // siguiente. Una visita antes de capturar deja eso hecho para todas.
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  const estaciones = db.prepare("SELECT id FROM estaciones").all() as { id: number }[];
  db.close();
  for (const { id } of estaciones) await (await fetch(`${e.url}/estaciones/${id}/composicion`)).text();
}, 600_000);

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
  // Las de muchas cajas las poda su batería.
  podar(totalPrevisto, (f) => !f.startsWith("muchas-"));
});

/** El primer id de una consulta sobre la base de la demo. */
function primerId(consulta: string): number {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return (db.prepare(consulta).get() as { id: number }).id;
  } finally {
    db.close();
  }
}

/** Abre la ruta en una página nueva, captura (la página entera o un elemento) y la cierra. */
async function tomar(tema: Tema, ancho: Ancho, ruta: string, selector?: string): Promise<Imagen> {
  const p = await nuevaPagina(navegador!, e.url, tema, ancho);
  try {
    await abrir(p, e.url, ruta);
    return leerPng(selector ? await p.locator(selector).first().screenshot(OPCIONES_CAPTURA) : await p.screenshot(OPCIONES_CAPTURA));
  } finally {
    await p.context().close();
  }
}

const TEMAS: Tema[] = ["claro", "oscuro"];
/** El catálogo, a 1440 y a 390; las pantallas, además, a 1920 y a 2560. */
const ANCHOS_CATALOGO: Ancho[] = ["escritorio", "movil"];
const ANCHOS_PANTALLAS = Object.keys(ANCHOS) as Ancho[];

/** Las pantallas reales, en claro y a los cuatro anchos. `ruta` recibe los id de la demo. */
const PANTALLAS: { nombre: string; ruta: (ids: { estacion: number; cultivo: number }) => string }[] = [
  { nombre: "promocion", ruta: () => "/" },
  { nombre: "empezar", ruta: () => "/referencia/empezar" },
  { nombre: "inicio", ruta: () => "/inicio" },
  { nombre: "estaciones", ruta: () => "/estaciones" },
  { nombre: "estaciones-tabla", ruta: () => "/estaciones?ver=tabla" },
  { nombre: "estacion-ahora", ruta: ({ estacion }) => `/estaciones/${estacion}` },
  { nombre: "estacion-historico", ruta: ({ estacion }) => `/estaciones/${estacion}/historico` },
  { nombre: "estacion-diagnostico", ruta: ({ estacion }) => `/estaciones/${estacion}/diagnostico` },
  { nombre: "estacion-mantenimiento", ruta: ({ estacion }) => `/estaciones/${estacion}/mantenimiento` },
  { nombre: "estacion-configuracion", ruta: ({ estacion }) => `/estaciones/${estacion}/configuracion` },
  { nombre: "estacion-composicion", ruta: ({ estacion }) => `/estaciones/${estacion}/composicion` },
  { nombre: "estacion-registro", ruta: ({ estacion }) => `/estaciones/${estacion}/registro` },
  { nombre: "cultivo-resumen", ruta: ({ cultivo }) => `/cultivos/${cultivo}` },
  { nombre: "cultivo-fotos", ruta: ({ cultivo }) => `/cultivos/${cultivo}/fotos` },
  { nombre: "cultivos", ruta: () => "/cultivos" },
  { nombre: "graficas", ruta: () => "/graficas" },
  { nombre: "tareas", ruta: () => "/tareas" },
  { nombre: "calendario", ruta: () => "/calendario" },
  { nombre: "calendario-agenda", ruta: () => "/calendario?ver=agenda" },
  { nombre: "actividad", ruta: () => "/actividad" },
  { nombre: "alertas", ruta: () => "/actividad/alertas" },
  { nombre: "sistema", ruta: () => "/sistema" },
];

totalPrevisto = SECCIONES_CATALOGO.length * TEMAS.length * ANCHOS_CATALOGO.length + PANTALLAS.length * ANCHOS_PANTALLAS.length;

describe.skipIf(!navegador)("regresión visual", () => {
  for (const tema of TEMAS) {
    for (const ancho of ANCHOS_CATALOGO) {
      describe(`catálogo, ${tema}, ${ANCHOS[ancho]} px`, () => {
        for (const { id } of SECCIONES_CATALOGO) {
          it(id, async () => {
            await capturar(`catalogo-${id}-${tema}-${ANCHOS[ancho]}`, () =>
              tomar(tema, ancho, `/referencia/componentes/${id}`, "main#contenido"),
            );
          });
        }
      });
    }
  }

  for (const ancho of ANCHOS_PANTALLAS) {
    describe(`pantallas, claro, ${ANCHOS[ancho]} px`, () => {
      for (const pantalla of PANTALLAS) {
        it(pantalla.nombre, async () => {
          const ids = {
            estacion: primerId("SELECT id FROM estaciones ORDER BY id"),
            cultivo: primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id"),
          };
          await capturar(`pantalla-${pantalla.nombre}-claro-${ANCHOS[ancho]}`, () => tomar("claro", ancho, pantalla.ruta(ids)));
        });
      }
    });
  }
});
