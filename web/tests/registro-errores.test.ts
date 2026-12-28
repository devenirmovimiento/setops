// El registro de errores que la persona envía por correo (src/lib/registro-errores.ts) y los
// errores de la propia web que recoge (src/lib/errores-web.ts).

import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarErrorWeb } from "@/lib/errores-web";
import { guardarEstacion } from "@/lib/estaciones";
import { componerRegistro, enlaceCorreo, tapar } from "@/lib/registro-errores";

const AHORA = Date.UTC(2026, 11, 28, 12) / 1000;
let db: DatabaseSync;
const componer = (p = {}, env = {}) => componerRegistro(p, { db, zona: "UTC", ahora_s: AHORA, env, vivo: () => undefined });
const evento = (caja: number, ts: number, tipo: string, gravedad: string, mensaje: string, datos: object | null = null) =>
  db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje, datos) VALUES (?, ?, ?, ?, ?, ?)").run(caja, ts, tipo, gravedad, mensaje, datos && JSON.stringify(datos));

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  for (const i of [1, 2]) {
    guardarEstacion({ mac: `AA:BB:CC:DD:EE:0${i}`, nombre: `caja${i}`, version: "0.30.0", api: 1, hardware: "", capacidades: [], auth: "token" } as unknown as Parameters<typeof guardarEstacion>[0], `192.168.1.${i}`, "manual", db);
  }
  db.exec("DELETE FROM eventos");
});

describe("registro de errores", () => {
  it("lleva lo de la caja y el periodo pedidos, y nada de fuera", () => {
    evento(1, AHORA - 3600, "desconexion", "aviso", "Deja de responder: 192.168.1.1 no ha respondido en 3 s");
    evento(1, AHORA - 3500, "desconexion", "aviso", "Deja de responder: 192.168.1.1 no ha respondido en 4 s");
    evento(1, AHORA - 3400, "reinicio", "aviso", "Reinicio", { motivo: "caida_tension" });
    evento(1, AHORA - 3300, "consignas", "info", "Consignas cambiadas a mano");
    evento(1, AHORA - 20 * 86400, "tiempo_maximo", "grave", "Muy antiguo");
    evento(2, AHORA - 3600, "tiempo_maximo", "grave", "De la otra caja");
    const r = componer({ estacion: "1" });
    expect(r.rango).toMatchObject({ desde: "2026-12-22", hasta: "2026-12-28" });
    expect(r.texto).toContain("×2: Deja de responder: [IP]");
    expect(r.texto).toContain("Reinicios: 1 por caída de tensión");
    expect(r.texto).not.toMatch(/Muy antiguo|otra caja|Consignas cambiadas/);
    expect(r.problemas).toBe(3);
    expect(componer().texto).toContain("De la otra caja");
    expect(componer({ desde: "2026-12-01", hasta: "2026-12-10" }).texto).toContain("Muy antiguo");
    expect(r.archivo).toBe("setops-errores-caja1-2026-12-22-2026-12-28.txt");
  });

  it("una alerta que empezó antes y seguía activa también sale", () => {
    db.prepare("INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en) VALUES (1, 'humedad', '', 'activa', 'aviso', 'Humedad', 'baja', ?, ?)").run(AHORA - 30 * 86400, AHORA - 30 * 86400);
    expect(componer({ estacion: "1" }).texto).toContain("sigue activa");
  });

  it("los errores de la web, con los repetidos contados", () => {
    anotarErrorWeb({ origen: "/estaciones/[id]", mensaje: "Error: falla 12", pila: "Error: falla\n    at pagina (http://host/x.js:1)" }, AHORA - 100, db);
    anotarErrorWeb({ origen: "/estaciones/[id]", mensaje: "Error: falla 13", pila: "Error: falla" }, AHORA - 50, db);
    const { texto } = componer({ estacion: "2" });
    expect(texto).toContain("/estaciones/[id] ×2: Error: falla 13");
    for (let i = 0; i < 230; i++) anotarErrorWeb({ origen: `o${"x".repeat(i)}`, mensaje: "m" }, AHORA, db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM errores_web").get()).toEqual({ n: 200 });
  });

  it("tapa direcciones, MAC, correos y contraseñas, y deja horas y versiones", () => {
    db.exec("UPDATE estaciones SET token = 'token-de-la-caja' WHERE id = 1");
    evento(1, AHORA - 60, "fallo", "grave", "token-de-la-caja y clave-de-la-web en http://10.0.0.9:8095/snapshot?x=1");
    const { texto, correo } = componer({ comentario: "Escríbeme a yo@ejemplo.es" }, { SETOPS_CLAVE: "clave-de-la-web" });
    for (const t of [texto, decodeURIComponent(correo.split("body=")[1])]) expect(t).not.toMatch(/token-de-la-caja|clave-de-la-web|10\.0\.0\.9|yo@ejemplo/);
    expect(tapar("AA:BB:CC:DD:EE:01 aabbccddee01 fe80::1:2:3 caja1.local:80 /api/hassio_ingress/abc_D-1/setops")).toBe("[MAC] [MAC] [IP] [equipo] [panel]/setops");
    expect(tapar("a las 16:19:01, firmware 0.32.0, 21,5 °C")).toBe("a las 16:19:01, firmware 0.32.0, 21,5 °C");
  });

  it("el correo va a su dirección, cabe en un mailto y pide el adjunto", () => {
    const largo = enlaceCorreo("Asunto", Array.from({ length: 300 }, (_, i) => `línea ñ ${i}`), "registro.txt");
    expect(largo.startsWith("mailto:info@devenirmovimiento.es?subject=Asunto&body=")).toBe(true);
    expect(largo.length).toBeLessThanOrEqual(1900);
    const cuerpo = decodeURIComponent(largo.split("body=")[1]);
    expect(cuerpo).toContain("[…]");
    expect(cuerpo).toContain("registro.txt");
  });

  it("una caja que no está, o unas fechas al revés, dan su motivo", () => {
    expect(() => componer({ estacion: "99" })).toThrow(/ya no está/);
    expect(() => componer({ desde: "2026-12-10", hasta: "2026-12-01" })).toThrow(/posterior/);
  });
});
