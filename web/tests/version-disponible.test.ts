// Comprobación de versiones nuevas (src/lib/version-disponible.ts): la elección de releases,
// las respuestas raras de GitHub, el planificador con reloj falso y, sobre todo, que con
// SETOPS_BUSCAR_VERSIONES=no (o en demo) no sale ninguna petición. También el aviso de arriba.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  AJUSTE_VERSION,
  PRIMERA_VUELTA_MS,
  avisarDeVersion,
  busquedaActivada,
  buscarVersiones,
  cambiosDeNotas,
  descartarAvisoVersion,
  elegirReleases,
  iniciarBusquedaVersiones,
  leerVersionDisponible,
  pararBusquedaVersiones,
  repositorio,
  tocaBuscar,
  vueltaVersiones,
  webMasNueva,
} from "@/lib/version-disponible";

const LISTA = [
  { tag_name: "web-v0.3.0", html_url: "https://github.com/x/y/releases/tag/web-v0.3.0", body: "- Uno\n- Dos", published_at: "2026-12-10T00:00:00Z" },
  { tag_name: "web-v0.10.0", draft: true, html_url: "u", body: "borrador" },
  { tag_name: "web-v0.9.0", prerelease: true, html_url: "u", body: "preliminar" },
  { tag_name: "web-v0.4.0", html_url: "https://github.com/x/y/releases/tag/web-v0.4.0", body: "- Cuatro", published_at: null },
  { tag_name: "web-v0.5.0-rc1", html_url: "u", body: "rara" },
  {
    tag_name: "firmware-v0.21.0",
    html_url: "https://github.com/x/y/releases/tag/firmware-v0.21.0",
    assets: [{ name: "setops-firmware-0.21.0.bin", size: 1000 }, { name: "SHA256SUMS", size: 90 }],
  },
  { tag_name: "firmware-v0.4.0", html_url: "u", assets: [] },
  { tag_name: "otra-cosa", html_url: "u" },
];

function respuesta(cuerpo: unknown, status = 200, cabeceras: Record<string, string> = {}): Response {
  return new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status, headers: cabeceras });
}

const ENV = { SETOPS_BUSCAR_VERSIONES: undefined } as Record<string, string | undefined>;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
});
afterEach(() => {
  db.close();
  pararBusquedaVersiones();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("cuándo se busca", () => {
  it("encendida por defecto; apagada con SETOPS_BUSCAR_VERSIONES=no y en demo", () => {
    expect(busquedaActivada({})).toBe(true);
    expect(busquedaActivada({ SETOPS_BUSCAR_VERSIONES: "si" })).toBe(true);
    expect(busquedaActivada({ SETOPS_BUSCAR_VERSIONES: "no" })).toBe(false);
    expect(busquedaActivada({ SETOPS_BUSCAR_VERSIONES: " NO " })).toBe(false);
    expect(busquedaActivada({ SETOPS_DEMO: "si" })).toBe(false);
  });

  it("el repositorio: SETOPS_REPO si es dueño/repo; si no, el de fábrica", () => {
    expect(repositorio({})).toBe("devenirmovimiento/setops");
    expect(repositorio({ SETOPS_REPO: "yo/mi-setops" })).toBe("yo/mi-setops");
    expect(repositorio({ SETOPS_REPO: "../../evil?x=1" })).toBe("devenirmovimiento/setops");
  });

  it("una vez al día", () => {
    expect(tocaBuscar(null, 1000)).toBe(true);
    expect(tocaBuscar(1000, 1000 + 3600)).toBe(false);
    expect(tocaBuscar(1000, 1000 + 86_400)).toBe(true);
    // Un reloj que va hacia atrás no la deja sin comprobar para siempre.
    expect(tocaBuscar(5000, 1000)).toBe(true);
  });
});

describe("la elección de releases", () => {
  it("la mayor de la web y la del firmware, sin borradores, preliminares ni etiquetas raras", () => {
    const { web, firmware } = elegirReleases(LISTA);
    expect(web).toEqual({ version: "0.4.0", url: "https://github.com/x/y/releases/tag/web-v0.4.0", notas: "- Cuatro", publicada: null });
    expect(firmware).toMatchObject({ version: "0.21.0", archivos: [{ nombre: "setops-firmware-0.21.0.bin", bytes: 1000 }, { nombre: "SHA256SUMS", bytes: 90 }] });
  });

  it("sin releases, nada; algo que no es una lista, error", () => {
    expect(elegirReleases([])).toEqual({ web: null, firmware: null });
    expect(() => elegirReleases({ message: "Not Found" })).toThrow();
  });

  it("las notas: los elementos de lista, sin el apartado de archivos", () => {
    expect(cambiosDeNotas("### Web\n\n- **Uno** con `código`\n  que sigue\n- Dos\n\n### Archivos\n\n- `x.bin`: el binario")).toEqual([
      "**Uno** con `código` que sigue",
      "Dos",
    ]);
  });
});

describe("buscarVersiones", () => {
  it("guarda la mayor y el ETag; sin credenciales ni datos de la instalación", async () => {
    const pedir = vi.fn(async () => respuesta(LISTA, 200, { etag: '"abc"' }));
    const v = await buscarVersiones({ db, env: ENV, fetch: pedir as typeof fetch, ahora_s: 1000 });
    expect(v).toMatchObject({ web: { version: "0.4.0" }, firmware: { version: "0.21.0" }, comprobado_en: 1000, error: null, etag: '"abc"' });
    expect(leerVersionDisponible(db)).toEqual(v);
    const [url, init] = pedir.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/devenirmovimiento/setops/releases?per_page=30");
    const cabeceras = init.headers as Record<string, string>;
    expect(cabeceras["User-Agent"]).toBe("setops");
    expect(Object.keys(cabeceras).map((c) => c.toLowerCase())).not.toContain("authorization");
    expect(init.credentials).toBe("omit");
  });

  it("con 304 se queda con lo que sabía y apunta la hora", async () => {
    await buscarVersiones({ db, env: ENV, fetch: (async () => respuesta(LISTA, 200, { etag: '"e1"' })) as typeof fetch, ahora_s: 1000 });
    const pedir = vi.fn(async () => new Response(null, { status: 304 }));
    const v = await buscarVersiones({ db, env: ENV, fetch: pedir as typeof fetch, ahora_s: 2000 });
    expect((pedir.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ "If-None-Match": '"e1"' });
    expect(v).toMatchObject({ web: { version: "0.4.0" }, comprobado_en: 2000, error: null });
  });

  it("el límite de la API (403), sin red o un JSON roto: se anota el error y no se pierde lo sabido", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await buscarVersiones({ db, env: ENV, fetch: (async () => respuesta(LISTA)) as typeof fetch, ahora_s: 1000 });
    const limite = await buscarVersiones({ db, env: ENV, fetch: (async () => respuesta({ message: "rate limit" }, 403)) as typeof fetch, ahora_s: 2000 });
    expect(limite).toMatchObject({ web: { version: "0.4.0" }, comprobado_en: 2000 });
    expect(limite.error).toMatch(/límite/);
    const sinRed = await buscarVersiones({
      db,
      env: ENV,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
      ahora_s: 3000,
    });
    expect(sinRed).toMatchObject({ web: { version: "0.4.0" }, error: "fetch failed" });
    const roto = await buscarVersiones({ db, env: ENV, fetch: (async () => respuesta("{no es json")) as typeof fetch, ahora_s: 4000 });
    expect(roto.error).toMatch(/JSON roto/);
    expect(roto.web?.version).toBe("0.4.0");
  });

  it("apagada: cero llamadas a fetch", async () => {
    const pedir = vi.fn();
    await buscarVersiones({ db, env: { SETOPS_BUSCAR_VERSIONES: "no" }, fetch: pedir as unknown as typeof fetch });
    await buscarVersiones({ db, env: { SETOPS_DEMO: "si" }, fetch: pedir as unknown as typeof fetch });
    expect(await vueltaVersiones({ db, env: { SETOPS_BUSCAR_VERSIONES: "no" }, fetch: pedir as unknown as typeof fetch })).toBe(false);
    expect(pedir).not.toHaveBeenCalled();
    expect(leerVersionDisponible(db).comprobado_en).toBeNull();
  });
});

describe("el planificador", () => {
  it("con SETOPS_BUSCAR_VERSIONES=no no arranca ni llama a fetch aunque pasen días", async () => {
    vi.useFakeTimers();
    const pedir = vi.fn();
    vi.stubGlobal("fetch", pedir);
    try {
      expect(iniciarBusquedaVersiones({ db, env: { SETOPS_BUSCAR_VERSIONES: "no" } })).toBe(false);
      await vi.advanceTimersByTimeAsync(3 * 86_400_000);
      expect(pedir).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("la primera a los 5 minutos y luego una al día, solo el líder", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-07T10:00:00Z") });
    const pedir = vi.fn(async () => respuesta(LISTA));
    expect(iniciarBusquedaVersiones({ db, env: ENV, fetch: pedir as typeof fetch, instancia: "a" })).toBe(true);
    await vi.advanceTimersByTimeAsync(PRIMERA_VUELTA_MS - 1000);
    expect(pedir).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(pedir).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20 * 3600_000);
    expect(pedir).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 3600_000);
    expect(pedir).toHaveBeenCalledTimes(2);
    // Otro proceso sobre la misma base no pregunta mientras el primero tiene el cerrojo,
    // aunque tocara (se borra lo guardado).
    db.prepare("DELETE FROM ajustes_web WHERE clave = ?").run(AJUSTE_VERSION);
    expect(await vueltaVersiones({ db, env: ENV, fetch: pedir as typeof fetch, instancia: "b", ahora_s: Date.now() / 1000 + 60 })).toBe(false);
    expect(await vueltaVersiones({ db, env: ENV, fetch: pedir as typeof fetch, instancia: "a", ahora_s: Date.now() / 1000 + 60 })).toBe(true);
  });
});

describe("el aviso de arriba", () => {
  async function conVersion(version: string) {
    await buscarVersiones({
      db,
      env: ENV,
      fetch: (async () => respuesta([{ tag_name: `web-v${version}`, html_url: "u", body: "- Algo" }])) as typeof fetch,
      ahora_s: 1000,
    });
  }

  it("sale con una versión mayor que la instalada y se cierra con «Ahora no» hasta la siguiente", async () => {
    await conVersion("0.3.0");
    expect(webMasNueva(leerVersionDisponible(db), "0.2.0")?.version).toBe("0.3.0");
    expect(avisarDeVersion("0.3.0", db, ENV)).toBeNull();
    expect(avisarDeVersion("0.2.0", db, ENV)?.version).toBe("0.3.0");
    descartarAvisoVersion("0.3.0", db);
    expect(avisarDeVersion("0.2.0", db, ENV)).toBeNull();
    await conVersion("0.3.1");
    expect(avisarDeVersion("0.2.0", db, ENV)?.version).toBe("0.3.1");
  });

  it("no sale con la búsqueda apagada ni en demo, aunque haya algo guardado", async () => {
    await conVersion("9.0.0");
    expect(avisarDeVersion("0.2.0", db, { SETOPS_BUSCAR_VERSIONES: "no" })).toBeNull();
    expect(avisarDeVersion("0.2.0", db, { SETOPS_DEMO: "1" })).toBeNull();
  });

  it("el componente pinta «Ver» y «Ahora no»", async () => {
    vi.resetModules();
    const { db: compartida } = await import("@/lib/db");
    const { AJUSTE_VERSION: clave } = await import("@/lib/version-disponible");
    expect(clave).toBe(AJUSTE_VERSION);
    compartida()
      .prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, 0) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor")
      .run(clave, JSON.stringify({ web: { version: "99.0.0", url: "u", notas: "", publicada: null }, firmware: null, comprobado_en: 1, error: null, etag: null }));
    const { AvisoVersion } = await import("@/app/componentes/aviso-version");
    const anterior = process.env.SETOPS_BUSCAR_VERSIONES;
    delete process.env.SETOPS_BUSCAR_VERSIONES;
    try {
      const html = renderToStaticMarkup(AvisoVersion());
      expect(html).toContain('data-aviso-version="99.0.0"');
      expect(html).toContain('href="/sistema/version"');
      expect(html).toContain("Ahora no");
      process.env.SETOPS_BUSCAR_VERSIONES = "no";
      expect(AvisoVersion()).toBeNull();
    } finally {
      if (anterior === undefined) delete process.env.SETOPS_BUSCAR_VERSIONES;
      else process.env.SETOPS_BUSCAR_VERSIONES = anterior;
    }
  });
});
