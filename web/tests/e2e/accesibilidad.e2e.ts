// Auditoría automática de accesibilidad (`npm run test:e2e`): recorre las pantallas principales
// (cada subsección una vez, y los paneles derechos que se abren por la URL) en los dos temas
// (claro y oscuro), y pasa axe-core y las reglas propias (auditoria.ts) por el HTML servido. Falla con cualquier fallo
// grave: lo que axe da por serio o crítico, las reglas del mínimo (REGLAS_EXIGIDAS) y las propias.
// No necesita navegador.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { crearInsumo } from "../../src/lib/inventario";
import { programar } from "../../src/lib/programaciones";
import { guardarReceta } from "../../src/lib/recetas";
import { crearTarea } from "../../src/lib/tareas";
import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { PAGINAS_ESTACION, rutaPagina } from "@/lib/secciones-estacion";
import { auditarHtml, describirFallos, esGrave } from "./auditoria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

let e: EntornoE2E;
let cultivo = 0;
let caja1 = 0;
let insumo = 0;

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
    insumo = crearInsumo({ nombre: "Paja picada", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 5, zona: "Europe/Madrid" }, db).id;
  });
});

afterAll(async () => {
  await e?.parar();
});

/** Las pantallas principales: las de la barra, las de un cultivo, las de una caja y las de sistema. */
function pantallas(): string[] {
  return [
    "/",
    "/actividad",
    "/actividad/alertas",
    "/buscar?q=girgola",
    "/referencia/cableado",
    "/referencia/cableado?preajuste=con-reles-ky019",
    // El configurador con un error de pines y una salida añadida.
    "/referencia/cableado?e=1&n=5&p2=25&i4=luz&f4=luz&c4=tira-led-12v&m4=ky-019&p4=13&x3=1",
    "/calendario",
    "/cultivos",
    "/cultivos/diario",
    "/cultivos/etiquetas",
    "/cultivos/nuevo",
    "/cultivos/todos",
    "/cultivos?panel=nuevo",
    `/cultivos/${cultivo}?panel=anotar`,
    ...PAGINAS_CULTIVO.map((p) => rutaPaginaCultivo(cultivo, p.id)),
    `/cultivos/${cultivo}/informe`,
    "/estaciones",
    ...PAGINAS_ESTACION.map((p) => rutaPagina(caja1, p.id)),
    `/estaciones/${caja1}/eventos`,
    `/estaciones/${caja1}/composicion/armado`,
    "/flujo",
    "/graficas",
    "/graficas?panel=configurar",
    "/informes",
    "/inventario",
    `/inventario/${insumo}`,
    "/pared",
    "/rapido",
    "/rapido?accion=anotar",
    "/rapido?accion=compra",
    "/recetas",
    "/recetas?panel=nueva-receta",
    "/recetas?panel=importar-receta",
    "/reglas",
    "/reglas/nueva",
    "/rendimiento",
    "/sistema",
    "/sistema/version",
    "/referencia/ayuda",
    "/referencia/construir",
    "/referencia/componentes",
    "/sistema/integraciones",
    "/referencia/novedades",
    "/sistema/papelera",
    "/tareas",
  ];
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

  it("la página para entrar tampoco tiene fallos graves", async () => {
    const r = await e.pedir("/entrar");
    expect(r.status).toBe(200);
    const graves = (await auditarHtml(await r.text(), `${e.url}/entrar`)).filter(esGrave);
    expect(describirFallos(graves)).toBe("");
  });
});
