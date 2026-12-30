// La app de Home Assistant (home-assistant/setops/, docs/home-assistant.md): el cambio de la
// ruta marcadora por la de verdad (web/docker/ha/ruta-base.mjs), el arranque con sus opciones y
// el proxy de ingress (web/docker/ha/arrancar.mjs), y que config.yaml y sus traducciones digan
// lo mismo que ese arranque.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { CABECERA_ACCESO, soloVer } from "../src/lib/acceso";
import { COOKIE_SESION, crearValorSesion, sesionValida } from "../src/lib/sesion";
// @ts-expect-error: script de Node en JavaScript, sin tipos.
import { RUTA_MARCADORA, aplicar, marcadoraEnFilaDeTexto, preparar, sustituir } from "../docker/ha/ruta-base.mjs";
import {
  OPCIONES_DEL_ARRANQUE,
  SEGMENTO,
  cabecerasDirecto,
  destinoDirecto,
  destinoIngress,
  entornoDeOpciones,
  esSqlite,
  ACCESOS,
  importarBase,
  limpiarLocation,
  parar,
  puertoLibre,
  servidorDirecto,
  servidorIngress,
  accesoDe,
  cabecerasIngress,
  conAcceso,
  valorSesion,
  variablesMqtt,
  // @ts-expect-error: script de Node en JavaScript, sin tipos.
} from "../docker/ha/arrancar.mjs";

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
        latido_url: " http://kuma.lan/api/push/x ",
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
      SETOPS_LATIDO_URL: "http://kuma.lan/api/push/x",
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

  it("mqtt y puerto_web los usa el arranque: MQTT por defecto, sin puerto directo", () => {
    expect(entornoDeOpciones({})).toMatchObject({ mqtt: true, puertoWeb: 0 });
    expect(entornoDeOpciones({ mqtt: true, puerto_web: 3000 })).toMatchObject({ mqtt: true, puertoWeb: 3000, avisos: [] });
    // Un broker propio en variables vale con mqtt; sin mqtt, se quita.
    const propio = ["SETOPS_MQTT_URL=mqtt://otro:1883", "SETOPS_MQTT_CLAVE=x"];
    expect(entornoDeOpciones({ variables: propio }).variables.SETOPS_MQTT_URL).toBe("mqtt://otro:1883");
    const apagado = entornoDeOpciones({ mqtt: false, variables: propio });
    expect(apagado.mqtt).toBe(false);
    expect(Object.keys(apagado.variables).filter((v) => v.startsWith("SETOPS_MQTT_"))).toEqual([]);
    expect(apagado.avisos).toHaveLength(2);
    expect(entornoDeOpciones({ puerto_web: 70000 })).toMatchObject({ puertoWeb: 0, avisos: [expect.stringMatching(/puerto_web/)] });
  });

  it("el broker del Supervisor pasa a SETOPS_MQTT_*", () => {
    const datos = { host: "core-mosquitto", port: 1883, ssl: false, username: "addons", password: "secreta", protocol: "3.1.1" };
    expect(variablesMqtt(datos)).toEqual({ SETOPS_MQTT_URL: "mqtt://core-mosquitto:1883", SETOPS_MQTT_USUARIO: "addons", SETOPS_MQTT_CLAVE: "secreta" });
    expect(variablesMqtt({ ...datos, ssl: true }, "127.0.0.1").SETOPS_MQTT_URL).toBe("mqtts://127.0.0.1:1883");
    expect(variablesMqtt({ host: "::1", port: 1883 }).SETOPS_MQTT_URL).toBe("mqtt://[::1]:1883");
    expect(variablesMqtt({ host: "", port: 1883 })).toBeNull();
    expect(variablesMqtt(undefined)).toBeNull();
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
    const puerto = await escuchar(servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"], accesoUsuarios: "todo" }));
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

describe("sesión de setops por ingress", () => {
  it("la cookie que firma el arranque es la misma que la de la web y la web la da por buena", () => {
    expect(valorSesion("secreta", 1_800_000_000)).toBe(crearValorSesion("secreta", 1_800_000_000));
    expect(sesionValida(valorSesion("secreta"), "secreta")).toBe(true);
    expect(sesionValida(valorSesion("otra"), "secreta")).toBe(false);
  });

  it("con contraseña cambia la cookie de sesión del navegador y deja las demás; sin ella no toca nada", () => {
    const h = cabecerasIngress({ cookie: `setops_tema=oscuro; ${COOKIE_SESION}=viejo.x; otra=1`, host: "h" }, "secreta", 1_800_000_000);
    expect(h.host).toBe("h");
    expect(h.cookie).toBe(`setops_tema=oscuro; otra=1; ${COOKIE_SESION}=${crearValorSesion("secreta", 1_800_000_000)}`);
    expect(cabecerasIngress({}, "secreta").cookie).toMatch(new RegExp(`^${COOKIE_SESION}=\\d+\\.`));
    const sin = { cookie: "a=1" };
    expect(cabecerasIngress(sin, null)).toBe(sin);
  });

  it("de verdad: Next recibe la sesión por ingress", async () => {
    let cookie = "";
    const next = http.createServer((pet, res) => {
      cookie = String(pet.headers.cookie ?? "");
      res.end("ok");
    });
    await new Promise<void>((r) => next.listen(0, "127.0.0.1", () => r()));
    const puertoNext = (next.address() as AddressInfo).port;
    const ingress = servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"], clave: "secreta", accesoUsuarios: "todo" });
    await new Promise<void>((r) => ingress.listen(0, "127.0.0.1", () => r()));
    try {
      await fetch(`http://127.0.0.1:${(ingress.address() as AddressInfo).port}/setops/tareas`, { headers: { cookie: "setops_tema=claro" } });
      const valor = /setops_sesion=([^;]+)/.exec(cookie)?.[1];
      expect(cookie).toContain("setops_tema=claro");
      expect(sesionValida(valor, "secreta")).toBe(true);
    } finally {
      for (const s of [ingress, next]) {
        s.closeAllConnections();
        await new Promise((r) => s.close(r));
      }
    }
  });
});

describe("quién entra por ingress", () => {
  const ADMIN = { "x-remote-user-groups": "system-users, system-admin" };
  const NORMAL = { "x-remote-user-groups": "system-users" };

  it("los administradores, siempre; los demás, lo que diga la opción; sin grupos no se sabe quién es", () => {
    for (const opcion of ["ninguno", "ver", "todo"]) {
      expect(accesoDe(ADMIN, opcion)).toBe("todo");
      expect(accesoDe(NORMAL, opcion)).toBe(opcion);
      expect(accesoDe({}, opcion)).toBe(opcion);
    }
    expect(accesoDe(NORMAL)).toBe("ninguno");
    // Un grupo que se parece no vale.
    expect(accesoDe({ "x-remote-user-groups": "system-admin-no,xsystem-admin" }, "ver")).toBe("ver");
  });

  it("la cabecera de acceso la pone el proxy, no el navegador, y la web la entiende", () => {
    expect(conAcceso({ [CABECERA_ACCESO]: "todo", a: "1" }, "ver")).toEqual({ [CABECERA_ACCESO]: "ver", a: "1" });
    expect(conAcceso({ [CABECERA_ACCESO]: "ver", a: "1" }, "todo")).toEqual({ a: "1" });
    expect(soloVer(new Headers(conAcceso({}, "ver")))).toBe(true);
    // Por el puerto directo tampoco pasan.
    expect(cabecerasDirecto({ ...ADMIN, [CABECERA_ACCESO]: "ver", a: "1" }, null)).toEqual({ a: "1" });
  });

  it("la opción: de fábrica nadie más, y lo que no vale también cierra", () => {
    expect(entornoDeOpciones({}).accesoUsuarios).toBe("ninguno");
    expect(entornoDeOpciones({ acceso_usuarios: "ver" }).accesoUsuarios).toBe("ver");
    const mala = entornoDeOpciones({ acceso_usuarios: "todos" });
    expect(mala.accesoUsuarios).toBe("ninguno");
    expect(mala.avisos.join()).toContain("acceso_usuarios");
  });

  it("de verdad: quien no tiene acceso no llega a la web; quien solo ve llega marcado", async () => {
    const vistas: (string | undefined)[] = [];
    const next = http.createServer((pet, res) => {
      vistas.push(pet.headers[CABECERA_ACCESO] as string | undefined);
      res.end("ok");
    });
    const abiertos: http.Server[] = [];
    const escuchar = async (s: http.Server) => {
      abiertos.push(s);
      await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
      return (s.address() as AddressInfo).port;
    };
    try {
      const puertoNext = await escuchar(next);
      const con = async (accesoUsuarios: string | undefined) =>
        `http://127.0.0.1:${await escuchar(servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"], accesoUsuarios }))}/setops/`;
      const deFabrica = await con(undefined);
      const cerrada = await fetch(deFabrica, { headers: NORMAL });
      expect(cerrada.status).toBe(403);
      expect(await cerrada.text()).toContain("Acceso de los usuarios que no son administradores");
      const anonima = await fetch(`${deFabrica}api/copia`, { method: "POST" });
      expect(anonima.status).toBe(403);
      expect(await anonima.text()).toContain("Supervisor");
      expect(vistas).toEqual([]);
      expect((await fetch(deFabrica, { headers: ADMIN })).status).toBe(200);
      const ver = await con("ver");
      expect((await fetch(ver, { headers: { ...NORMAL, [CABECERA_ACCESO]: "todo" } })).status).toBe(200);
      expect(vistas).toEqual([undefined, "ver"]);
    } finally {
      for (const s of abiertos) {
        s.closeAllConnections();
        await new Promise((r) => s.close(r));
      }
    }
  });
});

describe("importar una base al arrancar", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Una base SQLite de verdad con una fila que la distingue. */
  function base(ruta: string, marca: string) {
    mkdirSync(path.dirname(ruta), { recursive: true });
    const db = new DatabaseSync(ruta);
    db.exec("PRAGMA journal_mode = DELETE; CREATE TABLE marca (texto TEXT)");
    db.prepare("INSERT INTO marca VALUES (?)").run(marca);
    db.close();
  }
  const marcaDe = (ruta: string) => {
    const db = new DatabaseSync(ruta, { readOnly: true });
    const fila = db.prepare("SELECT texto FROM marca").get() as { texto: string };
    db.close();
    return fila.texto;
  };
  const FECHA = new Date("2026-12-15T09:30:05Z");

  function preparar() {
    dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-importar-"));
    return { origen: path.join(dir, "share/setops/importar.db"), destino: path.join(dir, "data/setops.db") };
  }

  it("sin archivo no hace nada", () => {
    const { origen, destino } = preparar();
    expect(importarBase({ origen, destino })).toBeNull();
    expect(existsSync(destino)).toBe(false);
  });

  it("pone la importada, guarda la anterior con su WAL, quita el -shm y renombra el origen", () => {
    const { origen, destino } = preparar();
    base(origen, "docker");
    base(destino, "app");
    writeFileSync(`${destino}-wal`, "wal viejo");
    writeFileSync(`${destino}-shm`, "shm viejo");

    const r = importarBase({ origen, destino, fecha: FECHA });
    expect(r).toMatchObject({ importada: true, antes: `${destino}.antes-2026-12-15T09-30-05` });
    expect(readdirSync(path.dirname(destino)).sort()).toEqual(["setops.db", "setops.db.antes-2026-12-15T09-30-05", "setops.db.antes-2026-12-15T09-30-05-wal"]);
    expect(marcaDe(destino)).toBe("docker");
    expect(marcaDe(`${destino}.antes-2026-12-15T09-30-05`)).toBe("app");
    expect(readFileSync(`${destino}.antes-2026-12-15T09-30-05-wal`, "utf8")).toBe("wal viejo");
    expect(existsSync(`${destino}-wal`)).toBe(false);
    expect(existsSync(`${destino}-shm`)).toBe(false);
    expect(existsSync(origen)).toBe(false);
    expect(existsSync(`${origen}.importada-2026-12-15T09-30-05`)).toBe(true);
    // La siguiente vez no hay nada que importar.
    expect(importarBase({ origen, destino })).toBeNull();
  });

  it("sin base anterior, solo la pone", () => {
    const { origen, destino } = preparar();
    base(origen, "docker");
    expect(importarBase({ origen, destino, fecha: FECHA })).toMatchObject({ importada: true, antes: null });
    expect(marcaDe(destino)).toBe("docker");
  });

  it("si no es SQLite, o se copió con la web en marcha (con -wal), avisa y no toca nada", () => {
    const { origen, destino } = preparar();
    base(destino, "app");
    mkdirSync(path.dirname(origen), { recursive: true });
    writeFileSync(origen, "esto no es una base");
    expect(esSqlite(origen)).toBe(false);
    expect(importarBase({ origen, destino })).toMatchObject({ importada: false, mensaje: expect.stringMatching(/no es una base de datos SQLite/) });
    expect(marcaDe(destino)).toBe("app");
    expect(existsSync(origen)).toBe(true);

    rmSync(origen);
    base(origen, "docker");
    expect(esSqlite(origen)).toBe(true);
    writeFileSync(`${origen}-wal`, "datos sin pasar a la base");
    expect(importarBase({ origen, destino })).toMatchObject({ importada: false, mensaje: expect.stringMatching(/\.backup/) });
    expect(marcaDe(destino)).toBe("app");
    expect(existsSync(origen)).toBe(true);
  });
});

describe("puerto directo", () => {
  it("respeta la ruta base si la trae y la pone si no", () => {
    expect(destinoDirecto("/", BASE)).toEqual({ pasar: BASE });
    expect(destinoDirecto("/?x=1", BASE)).toEqual({ pasar: `${BASE}?x=1` });
    expect(destinoDirecto("/tareas?x=1", BASE)).toEqual({ pasar: `${BASE}/tareas?x=1` });
    expect(destinoDirecto(`${BASE}/tareas`, BASE)).toEqual({ pasar: `${BASE}/tareas` });
    expect(destinoDirecto(BASE, BASE)).toEqual({ pasar: BASE });
    expect(destinoDirecto(`${BASE}x`, BASE)).toEqual({ pasar: `${BASE}${BASE}x` });
    expect(destinoDirecto("/_next/static/a.js", BASE)).toEqual({ pasar: `${BASE}/_next/static/a.js` });
  });

  it("no pasa las cabeceras de Home Assistant y añade la IP de quien conecta", () => {
    const limpias = cabecerasDirecto(
      {
        host: "pi.lan:3000",
        cookie: "setops_sesion=x",
        "x-ingress-path": "/api/hassio_ingress/falso",
        "x-forwarded-prefix": "/api/hassio_ingress/falso",
        "x-remote-user-name": "admin",
        "x-hass-source": "core.ingress",
        "x-forwarded-for": "203.0.113.9",
        "x-forwarded-proto": "https",
      },
      "192.168.1.5",
    );
    expect(limpias).toEqual({ host: "pi.lan:3000", cookie: "setops_sesion=x", "x-forwarded-for": "203.0.113.9, 192.168.1.5", "x-forwarded-proto": "https" });
    expect(cabecerasDirecto({}, "192.168.1.5")["x-forwarded-for"]).toBe("192.168.1.5");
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

  it("de verdad: sin filtro de IP, con la ruta base, cookies y Location en su ruta", async () => {
    const vistas: { url: string; cabeceras: http.IncomingHttpHeaders }[] = [];
    const next = http.createServer((pet, res) => {
      vistas.push({ url: pet.url!, cabeceras: pet.headers });
      if (pet.url!.endsWith("/entrar")) {
        res.writeHead(303, { Location: `http://${pet.headers.host}${BASE}/`, "Set-Cookie": "setops_sesion=abc; Path=/; HttpOnly; SameSite=Lax" });
        res.end();
      } else {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
      }
    });
    const puertoNext = await escuchar(next);
    // Aunque el ingress solo admita al Supervisor, el directo atiende a cualquiera.
    const puerto = await escuchar(servidorDirecto({ rutaBase: BASE, puertoNext }));
    const url = `http://127.0.0.1:${puerto}`;

    expect(await (await fetch(`${url}/`)).text()).toBe("ok");
    expect(await (await fetch(`${url}/tareas`, { headers: { "X-Ingress-Path": "/api/hassio_ingress/falso" } })).text()).toBe("ok");
    expect(await (await fetch(`${url}${BASE}/estaciones`)).text()).toBe("ok");
    expect(vistas.map((v) => v.url)).toEqual([BASE, `${BASE}/tareas`, `${BASE}/estaciones`]);
    expect(vistas[1].cabeceras["x-ingress-path"]).toBeUndefined();
    expect(vistas[1].cabeceras["x-forwarded-for"]).toBe("127.0.0.1");

    const entrar = await fetch(`${url}/entrar`, { method: "POST", redirect: "manual" });
    expect(entrar.status).toBe(303);
    expect(entrar.headers.get("location")).toBe(`${BASE}/`);
    expect(entrar.headers.get("set-cookie")).toContain("Path=/");
  });
});

describe("parada (SIGTERM del Supervisor)", () => {
  const servidores: http.Server[] = [];
  afterEach(async () => {
    await Promise.all(
      servidores.splice(0).map((s) => {
        s.closeAllConnections();
        return new Promise((r) => (s.listening ? s.close(r) : r(undefined)));
      }),
    );
  });
  async function escuchar(s: http.Server): Promise<number> {
    servidores.push(s);
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
    return (s.address() as AddressInfo).port;
  }
  /** Un Next de mentira: el flujo de avisos no acaba nunca, `/lenta` tarda y `/nunca` no responde. */
  function nextFalso() {
    return http.createServer((pet, res) => {
      if (pet.url!.endsWith("/api/eventos")) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write("data: hola\n\n");
      } else if (pet.url!.endsWith("/lenta")) {
        setTimeout(() => res.end("guardado"), 300);
      } else if (!pet.url!.endsWith("/nunca")) {
        res.end("ok");
      }
    });
  }

  it("corta el flujo de avisos, deja acabar lo que está en curso, cierra la base y sale con 0", async () => {
    const puertoNext = await escuchar(nextFalso());
    const ingress = servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"], accesoUsuarios: "todo" });
    const url = `http://127.0.0.1:${await escuchar(ingress)}`;
    // Una conexión keep-alive ya libre tampoco retiene la parada.
    expect(await (await fetch(`${url}/setops/tareas`)).text()).toBe("ok");
    const flujo = await fetch(`${url}/setops/api/eventos`);
    const lector = flujo.body!.getReader();
    await lector.read();
    const lenta = fetch(`${url}/setops/lenta`, { method: "POST" }).then((r) => r.text());
    await new Promise((r) => setTimeout(r, 50));

    const avisos: string[] = [];
    let baseCerrada = false;
    const inicio = Date.now();
    const codigo = await parar({
      servidores: [ingress, null],
      cerrarBase: () => (baseCerrada = true),
      registrar: () => {},
      avisar: (t: string) => avisos.push(t),
    });
    expect(codigo).toBe(0);
    expect(Date.now() - inicio).toBeLessThan(2_000);
    expect(await lenta).toBe("guardado");
    expect(baseCerrada).toBe(true);
    expect(avisos).toEqual([]);
    expect(ingress.listening).toBe(false);
    // El flujo de avisos se ha cortado.
    expect(await lector.read().then((r) => r.done, () => true)).toBe(true);
  });

  it("si algo no acaba en el tope, lo corta, lo dice y sale con 0 igualmente", async () => {
    const puertoNext = await escuchar(nextFalso());
    const ingress = servidorIngress({ entrada: ENTRADA, puertoNext, clientes: ["127.0.0.1"], accesoUsuarios: "todo" });
    const url = `http://127.0.0.1:${await escuchar(ingress)}`;
    const colgada = fetch(`${url}/setops/nunca`).catch(() => "cortada");
    await new Promise((r) => setTimeout(r, 50));

    const avisos: string[] = [];
    let baseCerrada = false;
    const codigo = await parar({
      servidores: [ingress],
      cerrarBase: () => (baseCerrada = true),
      tope: 200,
      registrar: () => {},
      avisar: (t: string) => avisos.push(t),
    });
    expect(codigo).toBe(0);
    expect(avisos).toEqual([expect.stringMatching(/Parada forzada/)]);
    expect(baseCerrada).toBe(true);
    expect(await colgada).toBe("cortada");
  });

  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  // Como root, arrancar.mjs se pasa al usuario `setops` de la imagen, que fuera de ella no existe
  // (el CI propio de atlas corre los tests como root en un contenedor): ahí no se puede arrancar
  // de verdad y la prueba se salta. Fuera de root (el PC de desarrollo, el orquestador) corre.
  const comoRoot = typeof process.getuid === "function" && process.getuid() === 0;
  it.skipIf(comoRoot)("de verdad: arrancar.mjs sale con 0 y enseguida tras SIGTERM, con una página con el flujo de avisos abierta", async () => {
    dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-parada-"));
    // La web, de mentira: como Next 16, con SIGTERM saldría con 143 si no fuera por
    // NEXT_MANUAL_SIG_HANDLE; el flujo de avisos mantiene vivo el proceso con su latido, y deja
    // la base abierta en `globalThis.__setopsDb`, como src/lib/db/index.ts.
    writeFileSync(
      path.join(dir, "server.js"),
      `const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const basePath = "${RUTA_MARCADORA}";
if (!process.env.NEXT_MANUAL_SIG_HANDLE) process.on("SIGTERM", () => process.exit(143));
const db = new DatabaseSync(process.env.DATABASE_URL.replace(/^file:/, ""));
db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t (x); INSERT INTO t VALUES (1);");
globalThis.__setopsDb = db;
http.createServer((pet, res) => {
  if (pet.url.endsWith("/api/eventos")) {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: hola\\n\\n");
    const latido = setInterval(() => res.write(": latido\\n\\n"), 200);
    res.on("close", () => clearInterval(latido));
  } else res.end(basePath.length ? "ok" : "");
}).listen(Number(process.env.PORT), process.env.HOSTNAME);
`,
    );
    preparar(dir);
    // Sin el Supervisor delante nadie dice quién entra: que valga cualquiera.
    writeFileSync(path.join(dir, "opciones.json"), JSON.stringify({ acceso_usuarios: "todo" }));
    const puerto = await puertoLibre();
    const entorno: NodeJS.ProcessEnv = {
      ...process.env,
      SETOPS_HA_ENTRADA: ENTRADA,
      SETOPS_HA_PUERTO: String(puerto),
      SETOPS_HA_CLIENTES: "127.0.0.1",
      SETOPS_HA_APP: dir,
      SETOPS_HA_OPCIONES: path.join(dir, "opciones.json"),
      SETOPS_HA_IMPORTAR: path.join(dir, "importar.db"),
      SETOPS_HA_ESTADO: path.join(dir, "estado.json"),
      DATABASE_URL: `file:${path.join(dir, "setops.db")}`,
    };
    for (const nombre of ["SUPERVISOR_TOKEN", "SETOPS_MQTT_URL", "NEXT_MANUAL_SIG_HANDLE"]) delete entorno[nombre];
    const hijo = spawn(process.execPath, [path.resolve(__dirname, "../docker/ha/arrancar.mjs")], { env: entorno, stdio: ["ignore", "pipe", "pipe"] });
    let salida = "";
    hijo.stdout.on("data", (d) => (salida += d));
    hijo.stderr.on("data", (d) => (salida += d));
    const fin = new Promise<number | null>((r) => hijo.on("exit", (codigo) => r(codigo)));
    try {
      const url = `http://127.0.0.1:${puerto}`;
      for (let i = 0; ; i++) {
        const r = await fetch(`${url}/setops/tareas`).catch(() => null);
        if (r?.ok) break;
        if (i > 100) throw new Error(`no arranca: ${salida}`);
        await new Promise((res) => setTimeout(res, 100));
      }
      const flujo = await fetch(`${url}/setops/api/eventos`);
      expect(new TextDecoder().decode((await flujo.body!.getReader().read()).value)).toBe("data: hola\n\n");

      const inicio = Date.now();
      hijo.kill("SIGTERM");
      expect(await fin).toBe(0);
      expect(Date.now() - inicio).toBeLessThan(3_000);
      expect(salida).toMatch(/SIGTERM: parando/);
      expect(salida).toMatch(/Parada limpia/);
      // La base se ha cerrado: SQLite vuelca el WAL y lo borra al cerrar la última conexión.
      expect(existsSync(path.join(dir, "setops.db-wal"))).toBe(false);
    } finally {
      hijo.kill("SIGKILL");
    }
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
    // Entran también los que no administran, si la opción lo dice: de fábrica, no.
    expect(config.panel_admin).toBe(false);
    expect(config.options.acceso_usuarios).toBe("ninguno");
    expect(config.schema.acceso_usuarios).toBe(`list(${ACCESOS.join("|")})`);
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
    // Con todas puestas, cada una cambia algo: las de la web, sus variables; las del arranque, lo suyo.
    const base = entornoDeOpciones(config.options, {}).variables;
    expect(config.options).toMatchObject({ mqtt: true, puerto_web: 0 });
    expect(config.services).toEqual(["mqtt:want"]);
    expect(entornoDeOpciones({ ...config.options, mqtt: false }, {}).mqtt).toBe(false);
    expect(entornoDeOpciones({ ...config.options, puerto_web: 8080 }, {}).puertoWeb).toBe(8080);
    const puestas: Record<string, unknown> = {
      zona_horaria: "Europe/Madrid",
      retencion_dias: 30,
      descubrir_estaciones: !config.options.descubrir_estaciones,
      clave: "x",
      carpeta_copias: "/share/c",
      latido_url: "http://kuma.lan/x",
      variables: ["SETOPS_NTFY_URL=http://n"],
    };
    expect(Object.keys(puestas).sort()).toEqual(opciones.filter((o) => !OPCIONES_DEL_ARRANQUE.includes(o)).sort());
    for (const [clave, valor] of Object.entries(puestas)) {
      expect(entornoDeOpciones({ ...config.options, [clave]: valor }, {}).variables, clave).not.toEqual(base);
    }
  });
});
