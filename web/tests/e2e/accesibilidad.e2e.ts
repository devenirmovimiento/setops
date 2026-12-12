// Auditoría automática de accesibilidad (`npm run test:e2e`): recorre todas las páginas de
// tests/e2e/paginas.ts (cada subsección una vez, y los paneles derechos que se abren por la URL) en los dos temas
// (claro y oscuro), y pasa axe-core y las reglas propias (auditoria.ts) por el HTML servido. Falla con cualquier fallo
// grave: lo que axe da por serio o crítico, las reglas del mínimo (REGLAS_EXIGIDAS) y las propias.
// No necesita navegador.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { crearInsumo } from "../../src/lib/inventario";
import { programar } from "../../src/lib/programaciones";
import { guardarReceta } from "../../src/lib/recetas";
import { crearTarea } from "../../src/lib/tareas";
import { PLANTILLAS_REGLA, crearRegla } from "../../src/lib/reglas";
import { auditarHtml, describirFallos, esGrave } from "./auditoria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { PANTALLAS_SIN_SESION, pantallasAccesibilidad } from "./paginas";

let e: EntornoE2E;
let cultivo = 0;
let caja1 = 0;
let insumo = 0;
let regla = 0;

beforeAll(async () => {
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2", conCalentador: false, fallos: ["sht45"] }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    caja1 = estaciones.caja1.id;
    cultivo = crearCultivo(caja1, { nombre: "Gírgola de prueba", inicio: ahora - 5 * 86_400 }, db).id;
    anotar(cultivo, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    anotar(cultivo, { tipo: "nota", texto: "Primordios en la cara norte", ts: ahora - 7200 }, db);
    programar(cultivo, { perfil: "predefinido:girgola", cuando: ahora + 86_400 }, ahora, db);
    guardarReceta({ nombre: "Receta propia", fases: [{ nombre: "Fructificación", perfil: "predefinido:girgola", dias: null }] }, null, db);
    crearTarea({ tipo: "cultivo", titulo: "Girar los bloques", cultivo_id: cultivo, vence: ahora - 86_400 }, "Europe/Madrid", ahora, db);
    const plantilla = PLANTILLAS_REGLA[0];
    regla = crearRegla({ nombre: plantilla.nombre, ambito: "todos", condicion: plantilla.condicion, acciones: plantilla.acciones }, ahora, db).id;
    insumo = crearInsumo({ nombre: "Paja picada", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 5, zona: "Europe/Madrid" }, db).id;
  });
});

afterAll(async () => {
  await e?.parar();
});

/** Las pantallas de la auditoría (tests/e2e/paginas.ts), con lo sembrado arriba. */
function pantallas(): string[] {
  return pantallasAccesibilidad({ estacion: caja1, cultivo, insumo, regla });
}

const TEMAS = ["claro", "oscuro"] as const;

describe("auditoría automática de accesibilidad", () => {
  it("la lista lleva todas las subsecciones de una caja, incluido «Diagnóstico»", () => {
    expect(pantallas()).toContain(`/estaciones/${caja1}/diagnostico`);
    expect(pantallas()).toContain(`/estaciones/${caja1}/mantenimiento`);
  });

  for (const tema of TEMAS) {
    it(`las pantallas principales en tema ${tema} no tienen fallos graves`, { timeout: 600_000 }, async () => {
      const cookie = `setops_tema=${tema}`;
      const informe: string[] = [];
      for (const ruta of new Set(pantallas())) {
        const r = await e.pedir(ruta, { cookie });
        expect(r.status, `GET ${ruta}`).toBe(200);
        const html = await r.text();
        expect(html, `${ruta}: data-tema`).toContain(`data-tema="${tema}"`);
        const graves = (await auditarHtml(html, `${e.url}${ruta}`)).filter(esGrave);
        if (graves.length) informe.push(`${ruta}\n${describirFallos(graves)}`);
      }
      expect(informe.join("\n\n"), "fallos graves de accesibilidad").toBe("");
    });
  }

  it.each(PANTALLAS_SIN_SESION)("%s, sin sesión, tampoco tiene fallos graves", async (ruta) => {
    const r = await e.pedir(ruta);
    expect(r.status).toBe(200);
    const graves = (await auditarHtml(await r.text(), `${e.url}${ruta}`)).filter(esGrave);
    expect(describirFallos(graves)).toBe("");
  });
});
