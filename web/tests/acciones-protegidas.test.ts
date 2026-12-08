// Tercera capa del modo demo y de la contraseña (la primera es src/proxy.ts; la segunda,
// `exigirSesion()` en src/lib/sesion-servidor.ts): un repaso estático de todos los archivos
// `"use server"` de src/app. Cada función exportada es una acción que cualquiera puede llamar
// con un POST, así que tiene que empezar por `exigirSesion()` (sesión y, en demo, solo
// lectura) o, si es de las pocas que no piden sesión, por `rechazarEnDemo()`. Vale también
// delegar en otra acción del mismo archivo que lo haga (`deshacer` → `recuperar`).

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APP = path.join(__dirname, "..", "src", "app");

/**
 * Las acciones que no piden sesión, cada una con su porqué. Todas llaman a `rechazarEnDemo()`:
 * en la demo no escribe ninguna, ni una cookie.
 */
const SIN_SESION: Record<string, string> = {
  entrar: "es la que crea la sesión",
  salir: "solo borra la cookie de sesión",
  cambiarTema: "cookie de presentación; tiene que ir también en /entrar",
  cambiarBarra: "cookie de presentación",
  cambiarDensidad: "cookie de presentación, como el tema",
  cambiarAtajos: "cookie de presentación",
};

function archivos(carpeta: string): string[] {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = path.join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(nombre) ? [ruta] : [];
  });
}

/** ¿Empieza el archivo (tras los comentarios) por la directiva `"use server"`? */
function esDeServidor(fuente: string): boolean {
  const sinComentarios = fuente.replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*/, "").trimStart();
  return /^["']use server["']/.test(sinComentarios);
}

/** El cuerpo de la función que empieza en `desde` (de su primera `{` a la que la cierra). */
function cuerpo(fuente: string, desde: number): string {
  // La `{` del cuerpo: la primera tras cerrar los parámetros (y el tipo de retorno, si lo hay).
  let i = fuente.indexOf("(", desde);
  let nivel = 0;
  for (; i < fuente.length; i++) {
    if (fuente[i] === "(") nivel++;
    else if (fuente[i] === ")" && --nivel === 0) break;
  }
  const inicio = fuente.indexOf("{", fuente.slice(i).search(/\)\s*(:[^{]*)?\{/) + i);
  nivel = 0;
  for (let j = inicio; j < fuente.length; j++) {
    if (fuente[j] === "{") nivel++;
    else if (fuente[j] === "}" && --nivel === 0) return fuente.slice(inicio, j + 1);
  }
  return fuente.slice(inicio);
}

export interface Desprotegida {
  nombre: string;
  motivo: string;
}

/** Las acciones exportadas de un archivo `"use server"` que no están protegidas. */
export function accionesDesprotegidas(conComentarios: string): { acciones: string[]; desprotegidas: Desprotegida[] } {
  // Lo que diga un comentario no cuenta.
  const fuente = conComentarios.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
  const desprotegidas: Desprotegida[] = [];
  // Exportar otra cosa que una función (`export const x = async …`) no se puede revisar aquí.
  for (const m of fuente.matchAll(/^export\s+(?:const|let|var)\s+(\w+)/gm)) {
    desprotegidas.push({ nombre: m[1], motivo: "exportada como variable: escríbela como `export async function`" });
  }
  const cuerpos = new Map<string, string>();
  for (const m of fuente.matchAll(/^export\s+(?:default\s+)?async\s+function\s+(\w+)/gm)) {
    cuerpos.set(m[1], cuerpo(fuente, m.index!));
  }
  const protegida = new Map<string, boolean>();
  const directa = (c: string, nombre: string) =>
    /\bawait\s+exigirSesion\(\)/.test(c) || (nombre in SIN_SESION && /\brechazarEnDemo\(\)/.test(c));
  for (const [nombre, c] of cuerpos) protegida.set(nombre, directa(c, nombre));
  // Delegar en otra acción protegida del mismo archivo cuenta (una vuelta basta: no hay cadenas).
  for (const [nombre, c] of cuerpos) {
    if (protegida.get(nombre)) continue;
    const delega = [...cuerpos.keys()].some((otra) => otra !== nombre && protegida.get(otra) && new RegExp(`\\bawait\\s+${otra}\\(`).test(c));
    if (delega) protegida.set(nombre, true);
  }
  for (const [nombre, ok] of protegida) {
    if (ok) continue;
    desprotegidas.push({
      nombre,
      motivo:
        nombre in SIN_SESION
          ? "no pide sesión pero tampoco llama a rechazarEnDemo()"
          : "no llama a `await exigirSesion()` (ni delega en otra acción que lo haga)",
    });
  }
  return { acciones: [...cuerpos.keys()], desprotegidas };
}

const deServidor = archivos(APP)
  .map((ruta) => ({ ruta: path.relative(APP, ruta), fuente: readFileSync(ruta, "utf8") }))
  .filter((a) => esDeServidor(a.fuente));

describe("acciones de servidor protegidas", () => {
  it("encuentra los archivos de acciones y sus funciones", () => {
    expect(deServidor.length).toBeGreaterThanOrEqual(16);
    const total = deServidor.reduce((n, a) => n + accionesDesprotegidas(a.fuente).acciones.length, 0);
    expect(total).toBeGreaterThanOrEqual(80);
  });

  it.each(deServidor.map((a) => [a.ruta, a.fuente] as const))("%s: toda acción exportada exige sesión o rechaza la demo", (_ruta, fuente) => {
    expect(accionesDesprotegidas(fuente).desprotegidas).toEqual([]);
  });

  it("las de las vistas (acciones-vistas.ts) piden sesión: cambiar de vista no es una acción, es un GET", () => {
    const vistas = deServidor.find((a) => a.ruta === "acciones-vistas.ts");
    expect(vistas, "acciones-vistas.ts").toBeDefined();
    const { acciones, desprotegidas } = accionesDesprotegidas(vistas!.fuente);
    expect([...acciones].sort()).toEqual(["alternarOcultoVista", "borrarVistaGuardada", "cambiarExplicacionesVista", "crearVistaNueva", "renombrarVistaGuardada", "restablecerVistaGuardada"]);
    expect(desprotegidas).toEqual([]);
    for (const nombre of acciones) expect(Object.keys(SIN_SESION)).not.toContain(nombre);
  });

  it("las que no piden sesión siguen existiendo (la lista no guarda nombres muertos)", () => {
    const todas = new Set(deServidor.flatMap((a) => accionesDesprotegidas(a.fuente).acciones));
    for (const nombre of Object.keys(SIN_SESION)) expect(todas, nombre).toContain(nombre);
  });

  it("detecta una acción a la que se le ha quitado exigirSesion", () => {
    const buena = `"use server";
export async function borrar(datos: FormData): Promise<void> {
  await exigirSesion();
  hacer(datos);
}
export async function deshacer(datos: FormData) {
  await borrar(datos);
}`;
    expect(accionesDesprotegidas(buena)).toEqual({ acciones: ["borrar", "deshacer"], desprotegidas: [] });
    const sinSesion = buena.replace("  await exigirSesion();\n", "");
    expect(accionesDesprotegidas(sinSesion).desprotegidas.map((d) => d.nombre)).toEqual(["borrar", "deshacer"]);
    // Que se nombre en un comentario no vale.
    const comentada = buena.replace("  await exigirSesion();", "  // await exigirSesion(); ya lo hace el proxy");
    expect(accionesDesprotegidas(comentada).desprotegidas.map((d) => d.nombre)).toContain("borrar");
    // Las de la lista corta sin rechazarEnDemo(), tampoco.
    const tema = `"use server";\nexport async function cambiarTema(datos: FormData) {\n  guardar(datos);\n}`;
    expect(accionesDesprotegidas(tema).desprotegidas.map((d) => d.nombre)).toEqual(["cambiarTema"]);
    expect(accionesDesprotegidas(`export const x = async () => {};`).desprotegidas.map((d) => d.nombre)).toEqual(["x"]);
  });
});
