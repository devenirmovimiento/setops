// Glosario y ayuda en su sitio (src/lib/glosario.ts, componentes/ayuda-termino.tsx y
// /referencia/ayuda): cada «?» del código tiene su término en el glosario, los textos breves
// caben en la ayuda del día a día, y la página enseña todos los términos con su ancla.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/referencia/ayuda",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { abrirBaseDeDatos } from "@/lib/db";
import { COMO_SE_HACE, TERMINOS, URL_PROBLEMAS, enlaceGlosario, terminoDe, type ClaveGlosario } from "@/lib/glosario";
import { descartarPrimerosPasos } from "@/lib/primeros-pasos";

const RAIZ = path.join(__dirname, "..", "src");

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = path.join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.tsx?$/.test(n) ? [ruta] : [];
  });
}

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

describe("glosario", () => {
  it("cada término tiene clave única de ancla, texto breve de como mucho 200 caracteres, explicación y dónde se usa", () => {
    const claves = TERMINOS.map((t) => t.clave);
    expect(new Set(claves).size).toBe(claves.length);
    for (const t of TERMINOS) {
      expect(t.clave, t.clave).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(t.breve.length, t.clave).toBeLessThanOrEqual(200);
      expect(t.explicacion.length, t.clave).toBeGreaterThan(t.breve.length / 2);
      expect(t.usos.length, t.clave).toBeGreaterThan(0);
      for (const u of t.usos) expect(u.href, `${t.clave}: ${u.texto}`).toMatch(/^\//);
    }
  });

  it("trae los términos que pide la ayuda en su sitio", () => {
    const claves: string[] = TERMINOS.map((t) => t.clave);
    for (const c of [
      "vpd",
      "vpd-plantas",
      "fotoperiodo",
      "endurecimiento",
      "punto-de-rocio",
      "banda",
      "rafagas",
      "manda",
      "eficiencia-biologica",
      "oleada",
      "autocalibracion-co2",
      "pausa",
      "fuera-de-servicio",
    ]) {
      expect(claves).toContain(c);
    }
  });

  it("cada <AyudaTermino clave> del código existe en el glosario, y se usan casi todos", () => {
    const claves = new Set<string>(TERMINOS.map((t) => t.clave));
    const usadas = new Set<string>();
    for (const archivo of archivos(path.join(RAIZ, "app"))) {
      for (const m of readFileSync(archivo, "utf8").matchAll(/<AyudaTermino\s+clave="([^"]+)"/g)) {
        expect(claves.has(m[1]), `${path.relative(RAIZ, archivo)}: «${m[1]}»`).toBe(true);
        usadas.add(m[1]);
      }
    }
    // Lo que no sale junto a ningún control se explica solo en el glosario; que sean pocos.
    expect(usadas.size).toBeGreaterThanOrEqual(15);
  });

  it("el «?» despliega el texto breve del glosario y enlaza a su ancla; se abre con un botón, sin ratón", () => {
    const html = renderToStaticMarkup(createElement(AyudaTermino, { clave: "vpd" satisfies ClaveGlosario }));
    const id = /popoverTarget="([^"]+)"|popovertarget="([^"]+)"/i.exec(html);
    expect(id).not.toBeNull();
    const destino = id![1] ?? id![2];
    expect(html).toMatch(/<button type="button"[^>]*popovertarget=/i);
    expect(html).toContain(`aria-label="Qué es «VPD»"`);
    expect(html).toContain(`id="${destino}" popover="auto"`);
    expect(html).toContain(terminoDe("vpd").breve);
    expect(html).toContain(`href="${enlaceGlosario("vpd")}"`);
  });
});

describe("/referencia/ayuda", () => {
  async function pagina(): Promise<string> {
    const { default: Ayuda } = await import("@/app/referencia/ayuda/page");
    return renderToStaticMarkup(await Ayuda());
  }

  it("enseña cada término con su ancla y su explicación, cómo se hacen las tareas frecuentes y la guía de problemas", async () => {
    const html = await pagina();
    expect(html).toContain(`data-glosario="${TERMINOS.length}"`);
    for (const t of TERMINOS) {
      expect(html).toContain(`<dt id="${t.clave}" data-termino="${t.clave}">`);
      expect(html).toContain(t.explicacion.replace(/"/g, "&quot;"));
    }
    for (const c of ["empezar-un-cultivo", "trasladar-un-cultivo", "cambiar-de-fase", "actualizar-el-firmware", "probar-las-salidas"]) {
      expect(COMO_SE_HACE.map((x) => x.id)).toContain(c);
      expect(html).toContain(`id="${c}" data-como="${c}"`);
    }
    expect(html).toContain(`href="${URL_PROBLEMAS}"`);
    expect(html).not.toContain("Volver a enseñar los primeros pasos");
  });

  it("con los primeros pasos descartados, ofrece volver a enseñarlos", async () => {
    descartarPrimerosPasos(true, db);
    expect(await pagina()).toContain("Volver a enseñar los primeros pasos");
  });
});
