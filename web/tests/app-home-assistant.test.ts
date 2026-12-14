// La app de Home Assistant (home-assistant/setops/, docs/home-assistant.md): el cambio de la
// ruta marcadora por la de verdad (web/docker/ha/ruta-base.mjs), el arranque con sus opciones y
// el proxy de ingress (web/docker/ha/arrancar.mjs), y que config.yaml y sus traducciones digan
// lo mismo que ese arranque.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
// @ts-expect-error: script de Node en JavaScript, sin tipos.
import { RUTA_MARCADORA, aplicar, marcadoraEnFilaDeTexto, preparar, sustituir } from "../docker/ha/ruta-base.mjs";
// @ts-expect-error: script de Node en JavaScript, sin tipos.
import { SEGMENTO, destinoIngress, entornoDeOpciones, limpiarLocation, servidorIngress } from "../docker/ha/arrancar.mjs";

const RAIZ = path.resolve(__dirname, "../..");
const APP = path.join(RAIZ, "home-assistant/setops");
const ENTRADA = "/api/hassio_ingress/Zx9_k-3TQ";
const BASE = ENTRADA + SEGMENTO;

describe("ruta marcadora", () => {
  it("se cambia en todas sus formas", () => {
    const m = RUTA_MARCADORA;
    const compilado = [
      `"basePath":"${m}"`,
      `href="${m}/estaciones"`,
      `"regex":"^\\\\${m}(?:/)?$"`, // en JSON: ^\\/__…
      `new RegExp("^\\${m}/api")`, // en JS: ^\/__…
      `desde=%2F${m.slice(1)}%2Ftareas`,
    ].join("\n");
    expect(sustituir(compilado, BASE).split("\n")).toEqual([
      `"basePath":"${BASE}"`,
      `href="${BASE}/estaciones"`,
      `"regex":"^${BASE.replaceAll("/", "\\\\/")}(?:/)?$"`,
      `new RegExp("^${BASE.replaceAll("/", "\\/")}/api")`,
      `desde=${BASE.replaceAll("/", "%2F")}%2Ftareas`,
    ]);
    // Vacía: la web en la raíz.
    expect(sustituir(`a="${m}/x" b="${m}"`, "")).toBe('a="/x" b=""');
  });

  it("no acepta una ruta que habría que escapar", () => {
    expect(() => sustituir("x", "/a b")).toThrow();
    expect(() => sustituir("x", "/a/")).toThrow();
    expect(() => sustituir("x", "a")).toThrow();
  });

  it("ve la marcadora dentro de una fila de texto RSC, que tiene longitud fija", () => {
    const texto = `${RUTA_MARCADORA}/x`;
    expect(marcadoraEnFilaDeTexto(`0:["$","a"]\n5:T${Buffer.byteLength(texto).toString(16)},${texto}`)).toBe(true);
    expect(marcadoraEnFilaDeTexto(`0:["$","a","${RUTA_MARCADORA}"]\n5:T3,abc`)).toBe(false);
  });

  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it("se prepara al construir y se aplica al arrancar, tantas veces como haga falta", () => {
    dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-ruta-base-"));
    const escribir = (rel: string, contenido: string) => {
      mkdirSync(path.dirname(path.join(dir!, rel)), { recursive: true });
      writeFileSync(path.join(dir!, rel), contenido);
    };
    escribir("server.js", `const c = {"basePath":"${RUTA_MARCADORA}"};`);
    escribir(".next/static/chunks/a.js", `p("${RUTA_MARCADORA}/api/eventos")`);
    escribir(".next/server/app/index.html", `<a href="${RUTA_MARCADORA}/tareas">`);
    escribir(".next/server/app/sin.html", "<p>nada</p>");
    escribir("node_modules/x/index.js", `"${RUTA_MARCADORA}"`); // no se toca
    expect(preparar(dir)).toBe(3);

    expect(aplicar(dir, BASE)).toBe(3);
    expect(readFileSync(path.join(dir, ".next/server/app/index.html"), "utf8")).toBe(`<a href="${BASE}/tareas">`);
    expect(aplicar(dir, BASE)).toBe(0); // ya estaba
    // Otra ruta (Home Assistant reinstalado): sale de las copias, no de lo ya cambiado.
    expect(aplicar(dir, "/api/hassio_ingress/otro/setops")).toBe(3);
    expect(readFileSync(path.join(dir, "server.js"), "utf8")).toBe('const c = {"basePath":"/api/hassio_ingress/otro/setops"};');
    expect(readFileSync(path.join(dir, "node_modules/x/index.js"), "utf8")).toContain(RUTA_MARCADORA);
  });

  it("preparar falla si no hay marcadora (la imagen se compiló sin ella) o está en un binario", () => {
    dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-ruta-base-"));
    writeFileSync(path.join(dir, "server.js"), "sin nada");
    expect(() => preparar(dir)).toThrow(/ningún archivo/);
    mkdirSync(path.join(dir, ".next"));
    writeFileSync(path.join(dir, ".next/x.woff2"), RUTA_MARCADORA);
    expect(() => preparar(dir)).toThrow(/no es de texto/);
  });
});

describe("opciones de la app", () => {
  it("pasan a las variables de la web", () => {
    const { variables, avisos } = entornoDeOpciones(
      {
        zona_horaria: "Europe/Madrid",
        retencion_dias: 365,
        descubrir_estaciones: true,
        clave: "frase larga",
        carpeta_copias: "/share/setops/copias",
        variables: ["SETOPS_NTFY_URL=http://ntfy.lan/setops?a=b=c", "SETOPS_BUSCAR_VERSIONES=si"],
      },
      { TZ: "UTC" },
    );
    expect(avisos).toEqual([]);
    expect(variables).toEqual({
      SETOPS_TZ: "Europe/Madrid",
      SETOPS_RETENCION_DIAS: "365",
      SETOPS_MDNS: "si",
      SETOPS_CLAVE: "frase larga",
      SETOPS_COPIAS_DIR: "/share/setops/copias",
      SETOPS_NTFY_URL: "http://ntfy.lan/setops?a=b=c",
      SETOPS_BUSCAR_VERSIONES: "si",
      SETOPS_FIRMWARE_DIR: "/data/firmware",
    });
  });

  it("por defecto: la zona del sistema, sin contraseña, sin borrar nada y sin preguntar a GitHub", () => {
    const { variables, avisos } = entornoDeOpciones(
      { zona_horaria: "", retencion_dias: 0, descubrir_estaciones: false, clave: "", carpeta_copias: "", variables: [] },
      { TZ: "Europe/Lisbon" },
    );
    expect(avisos).toEqual([]);
    expect(variables).toEqual({ SETOPS_TZ: "Europe/Lisbon", SETOPS_MDNS: "no", SETOPS_BUSCAR_VERSIONES: "no", SETOPS_FIRMWARE_DIR: "/data/firmware" });
  });

  it("lo que no vale se ignora con un aviso", () => {
    const { variables, avisos } = entornoDeOpciones({
      carpeta_copias: "/etc/copias",
      variables: ["PATH=/x", "SETOPS_RUTA_BASE=/y", "SETOPS_DB=/tmp/x.db", "basura"],
    });
    expect(variables.SETOPS_COPIAS_DIR).toBeUndefined();
    expect(variables.SETOPS_RUTA_BASE).toBeUndefined();
    expect(variables.SETOPS_DB).toBeUndefined();
    expect(variables).not.toHaveProperty("PATH");
    expect(avisos).toHaveLength(5);
    expect(entornoDeOpciones({ carpeta_copias: "/share/../etc" }).variables.SETOPS_COPIAS_DIR).toBeUndefined();
  });
});

describe("proxy de ingress", () => {
  it("pasa a Next lo de la web con la ruta de ingress delante; lo demás lleva a la web", () => {
    expect(destinoIngress("/setops", ENTRADA)).toEqual({ pasar: `${ENTRADA}/setops` });
    expect(destinoIngress("/setops/api/eventos?x=1", ENTRADA)).toEqual({ pasar: `${ENTRADA}/setops/api/eventos?x=1` });
    expect(destinoIngress("/", ENTRADA)).toEqual({ redirigir: `${ENTRADA}/setops` });
    expect(destinoIngress("/setopsx", ENTRADA)).toEqual({ redirigir: `${ENTRADA}/setops` });
  });

  it("deja en su ruta los Location con la dirección interna", () => {
    const hosts = ["127.0.0.1:4000", "172.30.32.1:63000"];
    expect(limpiarLocation("http://127.0.0.1:4000/b/entrar?desde=%2F", hosts)).toBe("/b/entrar?desde=%2F");
    expect(limpiarLocation("http://172.30.32.1:63000/b/", hosts)).toBe("/b/");
    expect(limpiarLocation("/b/tareas", hosts)).toBe("/b/tareas");
    expect(limpiarLocation("https://github.com/x", hosts)).toBe("https://github.com/x");
  });

  const servidores: http.Server[] = [];
  afterEach(async () => {
    await Promise.all(
      servidores.splice(0).map((s) => {
        s.closeAllConnections();
        return new Promise((r) => s.close(r));
      }),
    );
  });
  async function escuchar(s: http.Server): Promise<number> {
    servidores.push(s);
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
    return (s.address() as AddressInfo).port;
  }

  it("de verdad: filtra por IP, añade la ruta, limpia Location y no retiene el flujo de avisos", async () => {
    const vistas: string[] = [];
    let soltarFlujo = () => {};
    const next = http.createServer((pet, res) => {
      vistas.push(pet.url!);
      if (pet.url!.endsWith("/redirige")) {
        res.writeHead(307, { Location: `http://${pet.headers.host}${BASE}/entrar` });
        res.end();
      } else if (pet.url!.endsWith("/api/eventos")) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write("data: hola\n\n");
        soltarFlujo = () => res.end("data: adios\n\n");
      } else {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
      }
    });
    const puertoNext = await escuchar(next);
    const puerto = await escuchar(servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"] }));
    const url = `http://127.0.0.1:${puerto}`;

    const r = await fetch(`${url}/setops/tareas?x=1`);
    expect(await r.text()).toBe("ok");
    expect(vistas).toEqual([`${BASE}/tareas?x=1`]);

    const raiz = await fetch(`${url}/`, { redirect: "manual" });
    expect(raiz.status).toBe(302);
    expect(raiz.headers.get("location")).toBe(BASE);

    const redirige = await fetch(`${url}/setops/redirige`, { redirect: "manual" });
    expect(redirige.headers.get("location")).toBe(`${BASE}/entrar`);

    // El primer aviso llega antes de que Next cierre el flujo.
    const flujo = await fetch(`${url}/setops/api/eventos`);
    const lector = flujo.body!.getReader();
    expect(new TextDecoder().decode((await lector.read()).value)).toBe("data: hola\n\n");
    soltarFlujo();
    await lector.cancel();

    // Desde otra IP (no el Supervisor), nada.
    const soloOtro = await escuchar(servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["172.30.32.2"] }));
    const rechazada = await fetch(`http://127.0.0.1:${soloOtro}/setops/tareas`);
    expect(rechazada.status).toBe(403);
    expect(vistas).toHaveLength(3); // la raíz y la rechazada no llegan a Next
  });
});

describe("config.yaml de la app", () => {
  const config = parse(readFileSync(path.join(APP, "config.yaml"), "utf8"));

  it("está en un repositorio de apps (repository.yaml en la raíz)", () => {
    const repo = parse(readFileSync(path.join(RAIZ, "repository.yaml"), "utf8"));
    expect(repo.name).toBe("setops");
    expect(repo.url).toBe("https://github.com/devenirmovimiento/setops");
  });

  it("usa la imagen publicada para las dos arquitecturas, con ingress en la ruta del arranque", () => {
    expect(config.slug).toBe("setops");
    expect(config.image).toBe("ghcr.io/devenirmovimiento/setops-ha");
    expect(config.arch).toEqual(["amd64", "aarch64"]);
    expect(config.ingress).toBe(true);
    expect(`/${config.ingress_entry}`).toBe(SEGMENTO);
    expect(config.host_network).toBe(true);
    expect(config.hassio_api).toBe(true);
    expect(config.panel_icon).toBe("mdi:sprout");
    expect(config.version).toBe(JSON.parse(readFileSync(path.join(RAIZ, "web/package.json"), "utf8")).version);
  });

  it("cada opción tiene su tipo, su traducción y llega a una variable", () => {
    const opciones = Object.keys(config.options);
    expect(Object.keys(config.schema)).toEqual(opciones);
    for (const idioma of ["es", "en"]) {
      const traduccion = parse(readFileSync(path.join(APP, `translations/${idioma}.yaml`), "utf8"));
      expect(Object.keys(traduccion.configuration), idioma).toEqual(opciones);
    }
    // Con todas puestas, cada una cambia algo.
    const base = entornoDeOpciones(config.options, {}).variables;
    const puestas: Record<string, unknown> = {
      zona_horaria: "Europe/Madrid",
      retencion_dias: 30,
      descubrir_estaciones: !config.options.descubrir_estaciones,
      clave: "x",
      carpeta_copias: "/share/c",
      variables: ["SETOPS_NTFY_URL=http://n"],
    };
    expect(Object.keys(puestas).sort()).toEqual([...opciones].sort());
    for (const [clave, valor] of Object.entries(puestas)) {
      expect(entornoDeOpciones({ ...config.options, [clave]: valor }, {}).variables, clave).not.toEqual(base);
    }
  });
});
