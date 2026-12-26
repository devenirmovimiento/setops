// Editar una anotación del diario: `editarAnotacion` (texto, fecha, peso, oleada y etiquetas;
// ni el tipo ni el id) y `editarAnotacionConFotos` (además, añadirle fotos hasta el máximo en
// la misma transacción), lo que cambia con ella (rendimiento, marcas de las
// gráficas, búsqueda), el cambio de fase que solo deja tocar texto y etiquetas, la acción
// `editarAnotacionDiario` y el «Editar» del diario que abre el panel derecho relleno.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  anotar,
  crearCultivo,
  editarAnotacion,
  eliminarAnotacion,
  fechaHoraFormulario,
  listarAnotaciones,
  marcasCultivo,
  rendimiento,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarAnotaciones, etiquetasDe } from "@/lib/diario";
import { FILTRO_VACIO } from "@/lib/diario-filtro";
import { editarAnotacionConFotos, fotosDeCultivo, guardarFotos, validarFotos } from "@/lib/fotos";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as unknown[] }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {} }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: unknown) => void compartida.avisos.push(a) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  usePathname: () => "/cultivos/1/diario",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
process.env.SETOPS_TZ = ZONA;
// 2026-12-01 00:00 en Madrid.
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;
const DIA = 86_400;
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC", "base64"),
);

let db: DatabaseSync;
let caja: number;
let cultivo: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.avisos = [];
  caja = Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:AA:AA:AA:AA:01', 'caja1', 'x', 'manual')")
      .run().lastInsertRowid,
  );
  cultivo = crearCultivo(caja, { nombre: "Gírgola", sustrato_g: 1000, inicio: DIA1 }, db).id;
});
afterEach(() => db.close());

describe("editarAnotacion", () => {
  it("corregir el peso de una cosecha cambia el total, la eficiencia y la marca de la gráfica; fotos e id se quedan", () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 35, texto: "Racimo", ts: DIA1 + 10 * DIA, etiquetas: ["racimo"] }, db);
    guardarFotos(c.id, validarFotos([{ nombre: "a.png", bytes: PNG }]), db);
    expect(rendimiento(cultivo, ZONA, db, DIA1 + 20 * DIA)).toMatchObject({ total_g: 35, eficiencia_pct: expect.closeTo(3.5) });

    const e = editarAnotacion(c.id, { texto: "Racimo grande", peso_g: 350, ts: DIA1 + 11 * DIA, etiquetas: ["Grande", "racimo"] }, db)!;
    expect(e).toMatchObject({ id: c.id, tipo: "cosecha", peso_g: 350, oleada: 1, ts: DIA1 + 11 * DIA, texto: "Racimo grande" });
    expect(e.etiquetas).toEqual(["grande", "racimo"]);
    expect(rendimiento(cultivo, ZONA, db, DIA1 + 20 * DIA)).toMatchObject({ total_g: 350, eficiencia_pct: expect.closeTo(35), dias_hasta_primera: 11 });
    expect(marcasCultivo(caja, DIA1, DIA1 + 20 * DIA, db)).toEqual([
      { t: DIA1 + 11 * DIA, tipo: "cosecha", etiqueta: expect.stringContaining("350 g") },
    ]);
    // La misma anotación, con su foto y sus etiquetas nuevas.
    expect(listarAnotaciones(cultivo, db).map((a) => a.id)).toEqual([c.id]);
    expect(fotosDeCultivo(cultivo, db).get(c.id)).toHaveLength(1);
    expect(etiquetasDe([c.id], db).get(c.id)).toEqual(["grande", "racimo"]);
  });

  it("la búsqueda del diario encuentra el texto nuevo y no el viejo", () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Primordios en la cara norte", ts: DIA1 + DIA }, db);
    editarAnotacion(n.id, { texto: "Moho verde en una esquina" }, db);
    const buscar = (texto: string) => buscarAnotaciones({ ...FILTRO_VACIO, texto, cultivo }, ZONA, {}, db).total;
    expect(buscar("moho")).toBe(1);
    expect(buscar("primordios")).toBe(0);
  });

  it("sin fecha, la deja como estaba (con sus segundos); el peso se cambia por lo contado; sin oleada, la conserva", () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 100, oleada: 1, ts: DIA1 + DIA + 17 }, db);
    anotar(cultivo, { tipo: "cosecha", peso_g: 50, oleada: 2, ts: DIA1 + 9 * DIA }, db);
    // Sin medida ninguna no: una cosecha lleva peso o cantidad.
    expect(() => editarAnotacion(c.id, {}, db)).toThrow(/peso|cantidad/);
    expect(editarAnotacion(c.id, { cantidad: 3, unidad: "manojos" }, db)).toMatchObject({
      ts: DIA1 + DIA + 17,
      peso_g: null,
      cantidad: 3,
      unidad: "manojos",
      oleada: 1,
      texto: "",
    });
    expect(editarAnotacion(c.id, { peso_g: 120, oleada: 2 }, db)).toMatchObject({ peso_g: 120, oleada: 2 });
    expect(rendimiento(cultivo, ZONA, db)!.oleadas.map((o) => [o.oleada, o.gramos])).toEqual([[2, 170]]);
  });

  it("un cambio de fase solo deja cambiar el texto y las etiquetas", () => {
    const f = anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 5 * DIA }, db);
    expect(() => editarAnotacion(f.id, { texto: "Fructificación", ts: DIA1 + 6 * DIA }, db)).toThrow(/solo se cambian el texto/);
    expect(() => editarAnotacion(f.id, { texto: "Fructificación", peso_g: 10 }, db)).toThrow(/peso solo/);
    expect(() => editarAnotacion(f.id, { texto: "Fructificación", oleada: 1 }, db)).toThrow(/oleada solo/);
    expect(() => editarAnotacion(f.id, { texto: " " }, db)).toThrow(/Escribe algo/);
    // La misma fecha sí vale: es la que tiene.
    const e = editarAnotacion(f.id, { texto: "Fructificación · abrir la bolsa", ts: DIA1 + 5 * DIA, etiquetas: ["bolsa"] }, db)!;
    expect(e).toMatchObject({ tipo: "fase", ts: DIA1 + 5 * DIA, texto: "Fructificación · abrir la bolsa", etiquetas: ["bolsa"] });
  });

  it("rechaza lo que no vale con las validaciones de anotar y deja la anotación como estaba", () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego", ts: DIA1 + DIA }, db);
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 100, ts: DIA1 + 2 * DIA }, db);
    expect(() => editarAnotacion(n.id, { texto: "" }, db)).toThrow(/Escribe algo/);
    expect(() => editarAnotacion(n.id, { texto: "x".repeat(2001) }, db)).toThrow(/2000/);
    expect(() => editarAnotacion(n.id, { texto: "Riego", peso_g: 10 }, db)).toThrow(/peso solo/);
    expect(() => editarAnotacion(n.id, { texto: "Riego", etiquetas: ["x".repeat(31)] }, db)).toThrow(/30 caracteres/);
    expect(() => editarAnotacion(c.id, { peso_g: -1 }, db)).toThrow(/mayor que 0/);
    expect(() => editarAnotacion(c.id, { peso_g: 100, oleada: 3 }, db)).toThrow(/la siguiente es la 1/);
    expect(() => editarAnotacion(c.id, { peso_g: 100, oleada: 0 }, db)).toThrow(/desde 1/);
    expect(() => editarAnotacion(c.id, { peso_g: 100, ts: NaN }, db)).toThrow(/fecha/);
    expect(listarAnotaciones(cultivo, db).map((a) => [a.texto, a.peso_g, a.oleada])).toEqual([
      ["", 100, 1],
      ["Riego", null, null],
    ]);
  });

  it("no edita una anotación borrada ni una que no existe", () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego" }, db);
    eliminarAnotacion(n.id, db);
    expect(editarAnotacion(n.id, { texto: "Otro" }, db)).toBeNull();
    expect(db.prepare("SELECT texto FROM anotaciones WHERE id = ?").get(n.id)).toEqual({ texto: "Riego" });
    expect(editarAnotacion(999, { texto: "Otro" }, db)).toBeNull();
  });
});

describe("editarAnotacionConFotos", () => {
  const foto = (nombre: string) => ({ nombre, bytes: PNG });
  const cuantas = (id: number) => fotosDeCultivo(cultivo, db).get(id)?.length ?? 0;

  it("añade una foto a una anotación con tres y cambia el texto en el mismo paso", () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 200, texto: "Racimo", ts: DIA1 + DIA }, db);
    guardarFotos(c.id, validarFotos([foto("a.png"), foto("b.png"), foto("c.png")]), db);
    const e = editarAnotacionConFotos(c.id, { texto: "Racimo, con la foto de después", peso_g: 200 }, [foto("d.png")], db)!;
    expect(e).toMatchObject({ id: c.id, texto: "Racimo, con la foto de después", peso_g: 200 });
    expect(cuantas(c.id)).toBe(4);
  });

  it("rechaza la quinta con un mensaje claro y no guarda ni el texto ni ninguna foto", () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego", ts: DIA1 + DIA }, db);
    guardarFotos(n.id, validarFotos([foto("a.png"), foto("b.png"), foto("c.png")]), db);
    expect(() => editarAnotacionConFotos(n.id, { texto: "Otro" }, [foto("d.png"), foto("e.png")], db)).toThrow(
      "Una anotación lleva como mucho 4 fotos y esta ya tiene 3: cabe 1 más.",
    );
    guardarFotos(n.id, validarFotos([foto("d.png")], 3), db);
    expect(() => editarAnotacionConFotos(n.id, { texto: "Otro" }, [foto("e.png")], db)).toThrow(/ya tiene 4: borra alguna/);
    expect(cuantas(n.id)).toBe(4);
    expect(listarAnotaciones(cultivo, db)[0].texto).toBe("Riego");
  });

  it("un tipo que no es una imagen no entra, y lo que no vale del texto tampoco deja las fotos", () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego", ts: DIA1 + DIA }, db);
    const svg = { nombre: "dibujo.svg", bytes: new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>") };
    expect(() => editarAnotacionConFotos(n.id, { texto: "Otro" }, [svg], db)).toThrow(/no es una imagen JPEG, PNG o WebP/);
    // La foto vale pero el texto no: la transacción no deja la foto suelta.
    expect(() => editarAnotacionConFotos(n.id, { texto: "" }, [foto("a.png")], db)).toThrow(/Escribe algo/);
    expect(cuantas(n.id)).toBe(0);
    expect(listarAnotaciones(cultivo, db)[0].texto).toBe("Riego");
  });

  it("también en un cambio de fase; sin fotos es editarAnotacion; borrada, no hace nada", () => {
    const f = anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 5 * DIA }, db);
    expect(editarAnotacionConFotos(f.id, { texto: "Fructificación" }, [foto("a.png")], db)).toMatchObject({ tipo: "fase", ts: DIA1 + 5 * DIA });
    expect(cuantas(f.id)).toBe(1);
    expect(editarAnotacionConFotos(f.id, { texto: "Fructificación · bolsa" }, [], db)).toMatchObject({ texto: "Fructificación · bolsa" });
    expect(cuantas(f.id)).toBe(1);
    eliminarAnotacion(f.id, db);
    expect(editarAnotacionConFotos(f.id, { texto: "Otro" }, [foto("b.png")], db)).toBeNull();
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM fotos WHERE anotacion_id = ?").get(f.id) as { n: number }).n)).toBe(1);
  });
});

describe("acción editarAnotacionDiario", () => {
  const formulario = (campos: Record<string, string>, archivos: File[] = []) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    for (const a of archivos) f.append("fotos", a);
    return f;
  };
  const editar = async (campos: Record<string, string>, archivos: File[] = []) =>
    (await import("@/app/cultivos/acciones")).editarAnotacionDiario(null, formulario(campos, archivos));
  const png = (nombre: string) => new File([PNG], nombre, { type: "image/png" });
  const cuantas = (id: number) => fotosDeCultivo(cultivo, db).get(id)?.length ?? 0;

  it("guarda peso, fecha, oleada y etiquetas; con la fecha que tenía, no la toca", async () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 35, ts: DIA1 + DIA + 42 }, db);
    const antes = fechaHoraFormulario(c.ts, ZONA);
    expect(await editar({ id: String(c.id), peso_g: "350,5", texto: "Corregido", ts: antes, ts_antes: antes, oleada: "1", etiquetas: "Racimo" })).toMatchObject({
      ok: true,
      mensaje: "Anotación guardada.",
    });
    expect(listarAnotaciones(cultivo, db)[0]).toMatchObject({ id: c.id, peso_g: 350.5, texto: "Corregido", ts: DIA1 + DIA + 42 });
    expect(etiquetasDe([c.id], db).get(c.id)).toEqual(["racimo"]);
    // Otra fecha en el campo: la nueva, al minuto.
    expect(await editar({ id: String(c.id), peso_g: "350", ts: "2026-12-03T10:30", ts_antes: antes })).toMatchObject({ ok: true });
    expect(listarAnotaciones(cultivo, db)[0].ts).toBe(DIA1 + 2 * DIA + 10 * 3600 + 30 * 60);
  });

  it("lo que no vale vuelve al formulario sin tocar nada", async () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 35, ts: DIA1 + DIA }, db);
    const f = anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: DIA1 + DIA }, db);
    expect(await editar({ id: String(c.id), peso_g: "mucho" })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/gramos/) });
    expect(await editar({ id: String(c.id), ts: "ayer" })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/fecha/) });
    expect(await editar({ id: String(c.id), oleada: "dos" })).toMatchObject({ ok: false });
    expect(await editar({ id: String(c.id), etiquetas: "x".repeat(31) })).toMatchObject({ ok: false });
    expect(await editar({ id: String(f.id), texto: "Fructificación", ts: "2026-12-05T10:00" })).toMatchObject({
      ok: false,
      mensaje: expect.stringMatching(/solo se cambian el texto/),
    });
    expect(await editar({ id: "999", texto: "x" })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/no existe/) });
    expect(await editar({ id: "x", texto: "x" })).toMatchObject({ ok: false });
    expect(listarAnotaciones(cultivo, db).map((a) => [a.tipo, a.peso_g, a.ts])).toEqual([
      ["fase", null, DIA1 + DIA],
      ["cosecha", 35, DIA1 + DIA],
    ]);
  });

  it("añade las fotos del formulario hasta el máximo; la quinta vuelve con el error y sin tocar nada", async () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Cosecha de la mañana", ts: DIA1 + DIA }, db);
    guardarFotos(n.id, validarFotos([{ nombre: "a.png", bytes: PNG }, { nombre: "b.png", bytes: PNG }]), db);
    expect(await editar({ id: String(n.id), texto: "Cosecha de la mañana" }, [png("c.png")])).toMatchObject({
      ok: true,
      mensaje: "Anotación guardada con 1 foto nueva.",
    });
    expect(cuantas(n.id)).toBe(3);
    // El campo vacío manda un archivo sin nombre y de cero bytes: no cuenta.
    expect(await editar({ id: String(n.id), texto: "Igual" }, [new File([], "")])).toMatchObject({ ok: true, mensaje: "Anotación guardada." });
    expect(await editar({ id: String(n.id), texto: "Con dos más" }, [png("d.png"), png("e.png")])).toMatchObject({
      ok: false,
      mensaje: "Una anotación lleva como mucho 4 fotos y esta ya tiene 3: cabe 1 más.",
    });
    expect(await editar({ id: String(n.id), texto: "Con texto" }, [new File(["hola"], "nota.txt", { type: "text/plain" })])).toMatchObject({
      ok: false,
      mensaje: expect.stringMatching(/no es una imagen JPEG, PNG o WebP/),
    });
    expect(cuantas(n.id)).toBe(3);
    expect(listarAnotaciones(cultivo, db)[0].texto).toBe("Igual");
  });

  it("con `volver` (el panel derecho) pone el aviso y vuelve a la anotación", async () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego" }, db);
    const volver = `/cultivos/${cultivo}/diario#anotacion-${n.id}`;
    await expect(editar({ id: String(n.id), texto: "Riego corto", volver })).rejects.toThrow(`REDIRECT ${volver}`);
    expect(compartida.avisos).toEqual([{ texto: "Anotación guardada." }]);
    expect(listarAnotaciones(cultivo, db)[0].texto).toBe("Riego corto");
    await expect(editar({ id: String(n.id), texto: "Riego corto", volver }, [png("a.png"), png("b.png")])).rejects.toThrow(`REDIRECT ${volver}`);
    expect(compartida.avisos.at(-1)).toEqual({ texto: "Anotación guardada con 2 fotos nuevas." });
    expect(cuantas(n.id)).toBe(2);
  });
});

describe("«Editar» en el diario", () => {
  async function diario(busqueda: Record<string, string> = {}): Promise<string> {
    const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
    const nodo = (await DetalleCultivo({
      params: Promise.resolve({ id: String(cultivo) }),
      searchParams: Promise.resolve(busqueda),
      pagina: "diario",
    })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  it("el menú de cada anotación abre el panel derecho con el formulario relleno y el campo para añadir fotos", async () => {
    const c = anotar(cultivo, { tipo: "cosecha", peso_g: 350.5, oleada: 1, texto: "Racimo", ts: DIA1 + DIA, etiquetas: ["racimo"] }, db);
    const sinPanel = await diario();
    expect(sinPanel).toContain(`href="/cultivos/${cultivo}/diario?panel=editar-anotacion-${c.id}"`);
    expect(sinPanel).toContain("aria-label=\"Editar la anotación del ");
    expect(sinPanel).not.toContain('data-formulario="editar-anotacion"');

    const html = await diario({ panel: `editar-anotacion-${c.id}` });
    expect(html).toContain(`data-panel="editar-anotacion-${c.id}"`);
    const form = /<form[^>]*data-formulario="editar-anotacion"[\s\S]*?<\/form>/.exec(html)![0];
    expect(form).toContain(`name="id" value="${c.id}"`);
    expect(form).toContain(`name="volver" value="/cultivos/${cultivo}/diario#anotacion-${c.id}"`);
    expect(form).toContain('value="350,5"');
    expect(form).toContain('<option value="1" selected="">1 (actual)</option>');
    expect(form).toContain(`value="${fechaHoraFormulario(DIA1 + DIA, ZONA)}"`);
    expect(form).toContain(">Racimo</textarea>");
    expect(form).toContain('value="racimo"');
    expect(form).toContain('name="fotos"');
    expect(form).toMatch(/Hasta 4, en JPEG/);
    expect(form).not.toContain('name="tipo"');
    expect(form).toContain("Guardar los cambios");
  });

  it("con fotos dice cuántas caben todavía; con cuatro, que no cabe ninguna", async () => {
    const n = anotar(cultivo, { tipo: "nota", texto: "Riego", ts: DIA1 + DIA }, db);
    guardarFotos(n.id, validarFotos([1, 2, 3].map((i) => ({ nombre: `${i}.png`, bytes: PNG }))), db);
    const formDe = async () =>
      /<form[^>]*data-formulario="editar-anotacion"[\s\S]*?<\/form>/.exec(await diario({ panel: `editar-anotacion-${n.id}` }))![0];
    let form = await formDe();
    expect(form).toContain('name="fotos"');
    expect(form).toContain("Añadir fotos");
    expect(form).toMatch(/Ya tiene 3 fotos: cabe 1 más/);
    guardarFotos(n.id, validarFotos([{ nombre: "4.png", bytes: PNG }], 3), db);
    form = await formDe();
    expect(form).not.toContain('name="fotos"');
    expect(form).toContain('data-campo-fotos="lleno"');
    expect(form).toMatch(/Ya tiene 4 fotos, el máximo/);
  });

  it("el de un cambio de fase no enseña la fecha; uno de la papelera o de otro cultivo no abre nada", async () => {
    const f = anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: DIA1 + DIA }, db);
    const form = /<form[^>]*data-formulario="editar-anotacion"[\s\S]*?<\/form>/.exec(await diario({ panel: `editar-anotacion-${f.id}` }))![0];
    expect(form).not.toContain('name="ts"');
    expect(form).toContain("aquí se cambian el texto y las etiquetas, y se le añaden fotos");
    expect(form).toContain('name="fotos"');

    const otro = crearCultivo(caja, { nombre: "Otro", inicio: DIA1 }, db);
    const ajena = anotar(otro.id, { tipo: "nota", texto: "Ajena" }, db);
    expect(await diario({ panel: `editar-anotacion-${ajena.id}` })).not.toContain('data-formulario="editar-anotacion"');
    eliminarAnotacion(f.id, db);
    expect(await diario({ panel: `editar-anotacion-${f.id}` })).not.toContain('data-formulario="editar-anotacion"');
  });
});
