import { describe, expect, it } from "vitest";
import { BaseConDatos, DIAS_MAXIMOS, DIAS_POR_DEFECTO, leerDias, sembrar } from "../scripts/sembrar";
import { macDeNombre } from "../simulador/estacion-simulada";
import { abrirBaseDeDatos } from "../src/lib/db";
import { listarAnotaciones, listarCultivos } from "../src/lib/cultivos";
import { guardarEstacion, listarEstaciones } from "../src/lib/estaciones";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const AHORA = Date.UTC(2026, 11, 1, 12, 0, 30) / 1000;

function contar(db: ReturnType<typeof abrirBaseDeDatos>, sql: string, ...p: number[]): number {
  return (db.prepare(sql).get(...p) as { n: number }).n;
}

describe("npm run sembrar", () => {
  it("sobre una base vacía deja estaciones, lecturas, horas resumidas, cultivos, anotaciones y eventos", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 2, ahora_s: AHORA, zona: "Europe/Madrid" });

    const estaciones = listarEstaciones(db);
    expect(estaciones.map((e) => [e.nombre, e.mac, e.direccion])).toEqual([
      ["caja1", macDeNombre("caja1"), "127.0.0.1:8081"],
      ["caja2", macDeNombre("caja2"), "127.0.0.1:8082"],
    ]);

    const [caja1, caja2] = r.estaciones;
    // Una lectura por minuto hasta el último minuto cerrado; caja2 pierde las 3 h del corte.
    expect(caja1.lecturas).toBe(2 * 1440);
    expect(caja2.lecturas).toBe(2 * 1440 - 180);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas WHERE estacion_id = ?", caja1.id)).toBe(caja1.lecturas);
    const ultima = contar(db, "SELECT MAX(ts) AS n FROM lecturas WHERE estacion_id = ?", caja1.id);
    expect(ultima).toBe(Math.floor(AHORA / 60) * 60);
    expect(caja1.horas).toBe(48);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas_hora WHERE estacion_id = ?", caja1.id)).toBe(48);

    // Datos con sentido: la caja regula la humedad y los actuadores se mueven.
    const medias = db
      .prepare(
        `SELECT AVG(humedad_pct) AS hr, AVG(atomizador_a_on) AS atom,
                AVG(calentador_on) AS calor, MAX(fallos) AS fallos
           FROM lecturas WHERE estacion_id = ?`,
      )
      .get(caja1.id) as { hr: number; atom: number; calor: number | null; fallos: number };
    expect(medias.hr).toBeGreaterThan(80);
    expect(medias.atom).toBeGreaterThan(0);
    expect(medias.calor).not.toBeNull();
    const calorCaja2 = db.prepare("SELECT MAX(calentador_on) AS n FROM lecturas WHERE estacion_id = ?").get(caja2.id) as {
      n: number | null;
    };
    expect(calorCaja2.n).toBeNull();
    expect(contar(db, "SELECT MAX(fallos) AS n FROM lecturas WHERE estacion_id = ?", caja2.id)).toBe(1);

    const cultivos = listarCultivos({}, db);
    expect(cultivos).toHaveLength(2);
    const cerrado = cultivos.find((c) => c.id === r.cultivos.cerrado)!;
    const enCurso = cultivos.find((c) => c.id === r.cultivos.enCurso)!;
    expect(cerrado.fin).not.toBeNull();
    expect(cerrado.estacion_id).toBe(caja1.id);
    expect(cerrado.cosechas).toBe(3);
    expect(cerrado.cosechado_g).toBe(1570);
    expect(enCurso.fin).toBeNull();
    expect(enCurso.estacion_id).toBe(caja2.id);
    expect(new Set(listarAnotaciones(cerrado.id, db).map((a) => a.tipo))).toEqual(new Set(["nota", "fase", "cosecha", "incidencia"]));
    expect(r.anotaciones).toBe(9);

    const tipos = (db.prepare("SELECT tipo FROM eventos ORDER BY ts, id").all() as { tipo: string }[]).map((e) => e.tipo);
    expect(tipos).toEqual(
      expect.arrayContaining(["alta", "consignas", "desconexion", "reconexion", "fallo_sensor_inicio", "fallo_sensor_fin"]),
    );
    expect(r.eventos).toBe(tipos.length);
    // Ningún evento en el futuro ni antes del histórico.
    const inicio = Math.floor(AHORA / 60) * 60 - 2 * 86_400;
    expect(contar(db, "SELECT COUNT(*) AS n FROM eventos WHERE ts < ? OR ts > ?", inicio, AHORA)).toBe(0);
    db.close();
  }, 30_000);

  it("se niega si la base ya tiene estaciones y, con forzar, solo rehace las de demostración", () => {
    const db = abrirBaseDeDatos(":memory:");
    const real = new EstacionSimulada({ nombre: "mi-caja" });
    guardarEstacion(real.info(), "192.168.1.50", "manual", db);

    expect(() => sembrar(db, { dias: 1, ahora_s: AHORA })).toThrow(BaseConDatos);
    expect(() => sembrar(db, { dias: 1, ahora_s: AHORA })).toThrow(/ya tiene 1 estación.*--forzar/);
    expect(listarEstaciones(db)).toHaveLength(1);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas")).toBe(0);

    const primera = sembrar(db, { dias: 1, ahora_s: AHORA, forzar: true });
    expect(primera.quitadas).toBe(0);
    const segunda = sembrar(db, { dias: 1, ahora_s: AHORA, forzar: true });
    expect(segunda.quitadas).toBe(2);
    expect(listarEstaciones(db).map((e) => e.nombre).sort()).toEqual(["caja1", "caja2", "mi-caja"]);
    // Lo de la primera siembra se ha ido con sus estaciones: no hay nada duplicado.
    expect(contar(db, "SELECT COUNT(*) AS n FROM cultivos")).toBe(2);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas")).toBe(segunda.estaciones.reduce((s, e) => s + e.lecturas, 0));
    db.close();
  }, 30_000);

  it("valida --dias", () => {
    expect(leerDias(undefined)).toBe(DIAS_POR_DEFECTO);
    expect(leerDias("90")).toBe(90);
    expect(leerDias(String(DIAS_MAXIMOS))).toBe(DIAS_MAXIMOS);
    for (const malo of ["0", "-3", "1.5", "muchos", "", String(DIAS_MAXIMOS + 1)]) {
      expect(() => leerDias(malo), malo).toThrow(/--dias no vale/);
    }
  });
});
