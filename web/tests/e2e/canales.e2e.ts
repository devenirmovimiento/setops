// La salud de los canales de aviso de extremo a extremo: la web arranca con un ntfy de
// mentira (un servidor HTTP de este test) que primero responde 500 y después 200, y una
// alerta con su aviso pendiente. /sistema dice que el canal falla, desde cuándo y por qué;
// /actividad apunta el primer fallo y, cuando el canal vuelve, la recuperación, y /sistema
// deja de decir que falla. Ni la página ni la actividad llevan la dirección del canal.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

let e: EntornoE2E;
let ntfy: Server;
let roto = true;
let recibidos = 0;

beforeAll(async () => {
  ntfy = createServer((peticion, respuesta) => {
    peticion.resume();
    peticion.on("end", () => {
      recibidos++;
      respuesta.writeHead(roto ? 500 : 200).end(roto ? "no" : "ok");
    });
  });
  await new Promise<void>((listo) => ntfy.listen(0, "127.0.0.1", listo));
  const puerto = (ntfy.address() as AddressInfo).port;
  e = await arrancarEntorno(
    [],
    (db) => {
      const ahora_s = Math.floor(Date.now() / 1000);
      // Una caja que no responde: el motor no da veredicto de su humedad y la alerta sigue igual.
      const caja = Number(
        db
          .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:51', 'caja1', '127.0.0.1:1', 'manual', ?)")
          .run(new Date().toISOString()).lastInsertRowid,
      );
      db.prepare(
        `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, aviso_pendiente, aviso_desde)
         VALUES (?, 'humedad', '', 'activa', 'aviso', 'humedad fuera de consigna', 'Humedad 70 %', ?, ?, 'activada', ?)`,
      ).run(caja, ahora_s - 600, ahora_s - 60, ahora_s - 60);
    },
    { SETOPS_NTFY_URL: `http://127.0.0.1:${puerto}/tema-secreto` },
  );
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await new Promise((listo) => ntfy?.close(listo));
});

/** El HTML de `ruta` cuando cumple `condicion`, esperando a las vueltas del recolector. */
async function esperar(ruta: string, condicion: (html: string) => boolean, plazoMs = 120_000): Promise<string> {
  const hasta = Date.now() + plazoMs;
  let html = "";
  while (Date.now() < hasta) {
    html = (await (await e.pedir(ruta)).text()).replaceAll("<!-- -->", "");
    if (condicion(html)) return html;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`${ruta} no llega al estado esperado:\n${html.slice(0, 2_000)}`);
}

describe("salud de los canales de aviso", () => {
  it("/sistema dice que el canal falla y por qué, /actividad lo apunta, y al volver deja de decirlo", { timeout: 300_000 }, async () => {
    const falla = await esperar("/sistema", (h) => h.includes('data-salud-canal="falla"'));
    expect(falla).toMatch(/<strong>ntfy<\/strong> falla desde hace [^:]+: respondió HTTP 500/);
    expect(falla).toContain("ningún envío bueno todavía");
    expect(recibidos).toBeGreaterThan(0);

    const actividad = await esperar("/actividad", (h) => h.includes("Canal de aviso caído"));
    expect(actividad).toContain("El canal ntfy no entrega los avisos: respondió HTTP 500");

    roto = false;
    const bien = await esperar("/sistema", (h) => h.includes('data-salud-canal="bien"'));
    expect(bien).toMatch(/<strong>ntfy<\/strong>: entrega bien \(último envío hace/);
    expect(bien).not.toContain('data-salud-canal="falla"');
    const despues = await esperar("/actividad", (h) => h.includes("Canal de aviso recuperado"));
    expect(despues).toMatch(/El canal ntfy vuelve a entregar los avisos tras/);

    for (const html of [falla, actividad, bien, despues]) expect(html).not.toContain("tema-secreto");
  });
});
