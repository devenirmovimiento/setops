// Ninguna exportación muerta en src/lib ni en src/app: una función exportada que nadie usa es
// código que hay que leer, mantener y probar para nada. Recorre las exportaciones de valores
// (funciones, constantes, clases, enum) y busca, en todo el código de la web (src, tests,
// scripts, simulador y los archivos de configuración), otro archivo que nombre el módulo (import,
// import(), vi.mock, export … from) y use el nombre. Los tipos no cuentan: un tipo exportado que
// solo aparece en la firma de otra exportación es normal.
//
// Una exportación que no importa nadie pero se usa dentro de su propio archivo no es código
// muerto y no se señala: quitarle el `export` a los cientos que hay así sería mucho cambio sin
// efecto. Lo que se señala es lo que no usa nadie, ni su propio archivo.
//
// Las excepciones van en las dos listas de abajo, cada una con su motivo. Si este test falla con
// una exportación tuya, úsala o bórrala; si es a propósito (una API para quien no está en este
// repositorio), apúntala en EXCEPCIONES diciendo por qué.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..");

/** Lo que Next lee por su nombre en los archivos de src/app (páginas, layouts, rutas). */
const DE_NEXT = new Set([
  "default",
  "metadata",
  "generateMetadata",
  "viewport",
  "generateViewport",
  "generateStaticParams",
  "generateImageMetadata",
  "dynamic",
  "dynamicParams",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "maxDuration",
  "experimental_ppr",
  "alt",
  "size",
  "contentType",
  // Los métodos de las rutas (route.ts).
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

/** Exportaciones sin importador a propósito, `ruta relativa a web/#nombre` → motivo. */
const EXCEPCIONES: Record<string, string> = {};

/** Carpetas cuyos archivos pueden importar algo de src. */
const CARPETAS_IMPORTADORAS = ["src", "tests", "scripts", "simulador"];
const EXTENSIONES_IMPORTADORAS = /\.(ts|tsx|mts|mjs|js|mdx)$/;
const EXTENSIONES_FUENTE = /\.(ts|tsx)$/;

function archivos(dir: string, filtro: RegExp): string[] {
  const salida: string[] = [];
  for (const nombre of readdirSync(dir)) {
    if (nombre === "node_modules" || nombre.startsWith(".")) continue;
    const ruta = path.join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta, filtro));
    else if (filtro.test(nombre) && !nombre.endsWith(".d.ts")) salida.push(ruta);
  }
  return salida;
}

/** El archivo al que apunta un especificador (`@/lib/x`, `./x`, `../x`), o null si es de un paquete. */
function resolver(especificador: string, desde: string, virtuales: ReadonlyMap<string, string> = new Map()): string | null {
  let base: string;
  if (especificador.startsWith("@/")) base = path.join(RAIZ, "src", especificador.slice(2));
  else if (especificador.startsWith("./") || especificador.startsWith("../")) base = path.resolve(path.dirname(desde), especificador);
  else return null;
  const candidatos = [base, ...[".ts", ".tsx", ".mdx"].map((e) => base + e), ...["index.ts", "index.tsx"].map((i) => path.join(base, i))];
  for (const c of candidatos) {
    if (virtuales.has(c)) return c;
    try {
      if (statSync(c).isFile()) return c;
    } catch {
      // No existe: el siguiente.
    }
  }
  return null;
}

interface Modulo {
  /** Nombres de valores que exporta el archivo, con la línea. */
  exportados: Map<string, number>;
  /** Veces que aparece cada identificador en el archivo (la declaración incluida). */
  identificadores: Map<string, number>;
  /** Archivos que reexporta entero con `export * from`. */
  reexportaTodo: string[];
}

function tieneExport(nodo: ts.Node): boolean {
  return ts.canHaveModifiers(nodo) && (ts.getModifiers(nodo) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function esDefault(nodo: ts.Node): boolean {
  return ts.canHaveModifiers(nodo) && (ts.getModifiers(nodo) ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
}

function nombresDeEnlace(nombre: ts.BindingName, salida: string[]): void {
  if (ts.isIdentifier(nombre)) salida.push(nombre.text);
  else for (const e of nombre.elements) if (!ts.isOmittedExpression(e)) nombresDeEnlace(e.name, salida);
}

function leerModulo(ruta: string, texto: string): Modulo {
  const fuente = ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, ruta.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const exportados = new Map<string, number>();
  const reexportaTodo: string[] = [];
  const anotar = (nombre: string, nodo: ts.Node) => exportados.set(nombre, fuente.getLineAndCharacterOfPosition(nodo.getStart(fuente)).line + 1);
  for (const s of fuente.statements) {
    if (ts.isExportAssignment(s)) anotar("default", s);
    else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) continue;
      if (!s.exportClause) {
        const destino = s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? resolver(s.moduleSpecifier.text, ruta) : null;
        if (destino) reexportaTodo.push(destino);
      } else if (ts.isNamedExports(s.exportClause)) {
        for (const e of s.exportClause.elements) if (!e.isTypeOnly) anotar(e.name.text, e);
      }
    } else if (tieneExport(s)) {
      if (esDefault(s)) anotar("default", s);
      else if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) {
        if (s.name) anotar(s.name.text, s);
      } else if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) {
          const nombres: string[] = [];
          nombresDeEnlace(d.name, nombres);
          for (const n of nombres) anotar(n, d);
        }
      }
    }
  }
  return { exportados, reexportaTodo, identificadores: contarIdentificadores(fuente) };
}

function contarIdentificadores(fuente: ts.SourceFile): Map<string, number> {
  const cuenta = new Map<string, number>();
  const visitar = (nodo: ts.Node) => {
    if (ts.isIdentifier(nodo) || ts.isPrivateIdentifier(nodo)) cuenta.set(nodo.text, (cuenta.get(nodo.text) ?? 0) + 1);
    ts.forEachChild(nodo, visitar);
  };
  visitar(fuente);
  return cuenta;
}

/** Los nombres que usa un archivo importador: sus identificadores (sin los comentarios) o, en MDX, su texto. */
function nombresUsados(ruta: string, texto: string): (nombre: string) => boolean {
  if (ruta.endsWith(".mdx")) return (nombre) => new RegExp(`\\b${nombre}\\b`).test(texto);
  const tipo = ruta.endsWith(".tsx") ? ts.ScriptKind.TSX : ruta.endsWith(".ts") || ruta.endsWith(".mts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const cuenta = contarIdentificadores(ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, tipo));
  return (nombre) => cuenta.has(nombre);
}

const ESPECIFICADOR = /["'`](@\/[^"'`]+|\.{1,2}\/[^"'`]+)["'`]/g;

interface SinUso {
  /** `ruta relativa a web/#nombre`, como en EXCEPCIONES. */
  clave: string;
  /** `ruta:línea nombre`, para el mensaje. */
  texto: string;
}

/**
 * Las exportaciones muertas, sin mirar EXCEPCIONES. `extra` son archivos de src que no existen
 * en el disco (ruta relativa a web/ → contenido), para probar el propio detector.
 */
function buscarSinUso(extra: Record<string, string> = {}): SinUso[] {
  const virtuales = new Map(Object.entries(extra).map(([r, t]) => [path.join(RAIZ, r), t]));
  const leer = (ruta: string) => virtuales.get(ruta) ?? readFileSync(ruta, "utf8");
  const fuentes = [...["src/lib", "src/app"].flatMap((d) => archivos(path.join(RAIZ, d), EXTENSIONES_FUENTE)), ...virtuales.keys()];
  const importadores = [
    ...CARPETAS_IMPORTADORAS.flatMap((d) => archivos(path.join(RAIZ, d), EXTENSIONES_IMPORTADORAS)),
    ...readdirSync(RAIZ).filter((n) => EXTENSIONES_IMPORTADORAS.test(n)).map((n) => path.join(RAIZ, n)),
  ];
  importadores.push(...virtuales.keys());
  const modulos = new Map(fuentes.map((f) => [f, leerModulo(f, leer(f))]));

  // Quién nombra cada módulo: un archivo que lo cita en un import, un import(), un vi.mock o un
  // export … from. El que cita un barril (`export * from`) cita también lo que el barril reexporta.
  const citadoPor = new Map<string, Set<string>>();
  const usa = new Map<string, (nombre: string) => boolean>();
  for (const imp of importadores) {
    const texto = leer(imp);
    usa.set(imp, nombresUsados(imp, texto));
    for (const m of texto.matchAll(ESPECIFICADOR)) {
      const pendientes = [resolver(m[1], imp, virtuales)];
      const vistos = new Set<string>();
      while (pendientes.length > 0) {
        const destino = pendientes.pop();
        if (!destino || vistos.has(destino) || destino === imp) continue;
        vistos.add(destino);
        if (!citadoPor.has(destino)) citadoPor.set(destino, new Set());
        citadoPor.get(destino)!.add(imp);
        pendientes.push(...(modulos.get(destino)?.reexportaTodo ?? []));
      }
    }
  }

  const sinUso: SinUso[] = [];
  for (const [ruta, { exportados, identificadores }] of modulos) {
    const relativa = path.relative(RAIZ, ruta).split(path.sep).join("/");
    const deApp = relativa.startsWith("src/app/");
    for (const [nombre, linea] of exportados) {
      if (deApp && DE_NEXT.has(nombre)) continue;
      // Usada en su propio archivo: no es código muerto (ver la cabecera).
      if ((identificadores.get(nombre) ?? 0) > 1) continue;
      // Una exportación por defecto se importa con el nombre que quiera quien la importa.
      const buscado = nombre === "default" ? "import" : nombre;
      const usada = [...(citadoPor.get(ruta) ?? [])].some((imp) => buscado === "import" || usa.get(imp)!(buscado));
      if (!usada) sinUso.push({ clave: `${relativa}#${nombre}`, texto: `${relativa}:${linea} ${nombre}` });
    }
  }
  return sinUso.sort((a, b) => a.texto.localeCompare(b.texto));
}

describe("exportaciones sin uso", () => {
  it("ninguna exportación de src/lib ni de src/app está muerta", () => {
    const sinUso = buscarSinUso()
      .filter((e) => !(e.clave in EXCEPCIONES))
      .map((e) => e.texto);
    expect(
      sinUso,
      `Exportaciones que no usa nadie (úsalas, bórralas o apúntalas en EXCEPCIONES con su motivo):\n${sinUso.join("\n")}`,
    ).toEqual([]);
  });

  it("cada excepción sigue existiendo y sigue sin uso", () => {
    const sinUso = new Set(buscarSinUso().map((e) => e.clave));
    const sobrantes = Object.keys(EXCEPCIONES).filter((clave) => !sinUso.has(clave));
    expect(sobrantes, "excepciones que ya se usan o ya no existen: quítalas de EXCEPCIONES").toEqual([]);
  });

  it("señala una exportación nueva que no usa nadie, con su archivo y su línea", () => {
    const sinUso = buscarSinUso({
      "src/lib/prueba-muerta.ts": [
        "export const USADA_DENTRO = 2;",
        "export function nadieLaUsa(): number {",
        "  return 1;",
        "}",
        "export function laImportaOtro(): number {",
        "  return USADA_DENTRO;",
        "}",
        "export type SoloUnTipo = number;",
      ].join("\n"),
      "src/app/prueba-muerta/page.tsx": [
        'import { laImportaOtro } from "@/lib/prueba-muerta";',
        "export const dynamic = \"force-dynamic\";",
        "export default function Pagina() {",
        "  return laImportaOtro();",
        "}",
      ].join("\n"),
    }).filter((e) => e.clave.includes("prueba-muerta"));
    expect(sinUso.map((e) => e.texto)).toEqual(["src/lib/prueba-muerta.ts:2 nadieLaUsa"]);
  });
});
