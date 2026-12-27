// Lo que sale de la web hacia fuera con las magnitudes: los CSV, las métricas de Prometheus,
// /api/v1 y el paquete de Home Assistant. Son contratos (hay hojas de cálculo, paneles y
// automatizaciones que los leen), así que se comparan enteros con las instantáneas de
// tests/instantaneas/magnitudes/, sacadas antes de que las listas salieran del registro
// (src/lib/magnitudes.ts). Si una cambia a propósito (una magnitud nueva añade su columna al
// final, su métrica y su entidad), se regenera con `npx vitest run magnitudes-salidas -u` y se
// mira que el diff solo añada.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { detalleEstacion, historicoEstacion, listaEstaciones } from "@/lib/api-v1";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { IDS_MAGNITUD, MAGNITUDES, magnitudDe, nombreCortoSerie } from "@/lib/explorador";
import { csvExplorador } from "@/lib/explorador-datos";
import { respuestaExportacion } from "@/lib/exportar";
import { agregarHoras, guardarLectura, leerAgregadosHora, leerHistoricoEntre } from "@/lib/historico";
import { gruposDeEntidades, paqueteHomeAssistant, tarjetaLovelace } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { formatearMetricas, muestrasDeEstaciones } from "@/lib/metricas";
import type { EstadoVivo } from "@/lib/recolector";
import { MEDIDAS } from "@/lib/reglas-formato";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 4, 12, 0, 0);
const AHORA_S = AHORA / 1000;
const archivo = (nombre: string) => `./instantaneas/magnitudes/${nombre}`;
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

let db: DatabaseSync;
let vivos: Map<number, EstadoVivo>;
let ids: number[];
const fuente = { vivo: (id: number) => vivos.get(id) };

/** Una caja con cinco minutos de lecturas en cada una de las dos últimas horas. */
function caja(nombre: string, ip: string, opciones: Partial<OpcionesSimulador>, control: EstadoEstacion["control"], sustrato_c: number | null) {
  const sim = new EstacionSimulada({ nombre, aleatorio: () => 0.5, ...opciones });
  const { estacion } = guardarEstacion(sim.info(), ip, "manual", db);
  const estado = structuredClone(sim.estado()) as EstadoEstacion;
  estado.control = { ...control };
  estado.uptime_s = 7_200;
  estado.wifi_rssi_dbm = -61;
  Object.assign(estado.sensores.scd40, { ok: true, temperatura_c: 20.5, humedad_pct: 81 });
  estado.sensores.sustrato = sustrato_c === null ? undefined : { ok: true, temperatura_c: sustrato_c, edad_s: 1 };
  if (sustrato_c === null) delete estado.sensores.sustrato;
  // La caja con sonda lleva también el sensor de luz y las dos sondas de humedad del suelo.
  else {
    estado.sensores.bh1750 = { ok: true, luz_lux: 8200, edad_s: 1 };
    estado.sensores.suelo_1 = { ok: true, humedad_pct: 43.5, edad_s: 1, calibrada: true, lectura_mv: 2119 };
    estado.sensores.suelo_2 = { ok: true, humedad_pct: 61, edad_s: 1, calibrada: true, lectura_mv: 1866 };
    estado.sensores.ph = { ok: true, ph: 6.02, edad_s: 1, puntos_calibracion: 3, compensacion_c: 18.4 };
    estado.sensores.ec = { ok: true, ec_us_cm: 1413.3, edad_s: 1, puntos_calibracion: 2, compensacion_c: 18.4 };
  }
  for (const [i, base] of [AHORA_S - 7_200, AHORA_S - 3_600].entries()) {
    for (let m = 0; m < 5; m++) {
      const lectura = structuredClone(estado);
      lectura.control.temperatura_c! += i + m / 10;
      lectura.control.humedad_pct! += i + m / 5;
      if (lectura.control.co2_ppm !== null) lectura.control.co2_ppm += 10 * i + m;
      if (lectura.sensores.sustrato) lectura.sensores.sustrato.temperatura_c! += m / 4;
      if (lectura.sensores.bh1750) lectura.sensores.bh1750.luz_lux! += 100 * m;
      if (lectura.sensores.suelo_1) lectura.sensores.suelo_1.humedad_pct! -= m / 2;
      if (lectura.sensores.ec) lectura.sensores.ec.ec_us_cm! += 10 * m;
      guardarLectura(estacion.id, lectura, sim.consignas, base + m * 60, { atomizador_a: 0.5, atomizador_b: 0, ventilador: 1, calentador: 0.25 }, db);
    }
  }
  agregarHoras(estacion.id, AHORA_S - 7_200, AHORA_S, AHORA_S, db);
  vivos.set(estacion.id, {
    estacionId: estacion.id,
    estado,
    consignas: sim.consignas,
    ultimaRespuesta: AHORA - 4_000,
    consignasLeidas: AHORA - 30_000,
    ultimoIntento: AHORA - 4_000,
    error: null,
    avisoGrave: null,
  });
  return estacion.id;
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  db = abrirBaseDeDatos(":memory:");
  vivos = new Map();
  ids = [
    caja("caja1", "192.168.1.40", {}, { temperatura_c: 20, humedad_pct: 85, co2_ppm: 650 }, 23.4),
    caja("caja2", "192.168.1.41", { sinScd40: true }, { temperatura_c: 18.25, humedad_pct: 70, co2_ppm: null }, null),
  ];
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

describe("lo que sale de la web con las magnitudes no cambia", () => {
  it("el CSV del histórico de una caja, con las columnas en su sitio", async () => {
    const r = respuestaExportacion(String(ids[0]), new URLSearchParams("desde=2026-12-04&hasta=2026-12-04"), { db, zona: ZONA, ahora_s: AHORA_S });
    await expect(await r.text()).toMatchFileSnapshot(archivo("exportar.csv"));
  });

  it("el CSV del explorador con todas las magnitudes", async () => {
    const series = ids.map((id) => ({ nombre: `caja ${id}`, puntos: leerHistoricoEntre(id, AHORA_S - 7_201, AHORA_S, 60, false, db, ZONA) }));
    await expect(csvExplorador(series, [...IDS_MAGNITUD], ZONA)).toMatchFileSnapshot(archivo("explorador.csv"));
  });

  it("las métricas de Prometheus", async () => {
    await expect(formatearMetricas(muestrasDeEstaciones(fuente, AHORA, db))).toMatchFileSnapshot(archivo("metricas.txt"));
  });

  it("las medidas de /api/v1: la lista, el detalle y el histórico, por minutos y por horas", async () => {
    const lista = listaEstaciones(fuente, AHORA, db, ZONA).estaciones.map((e) => ({ id: e.id, resumen: e.resumen }));
    const detalle = ids.map((id) => {
      const { control, sustrato, deposito, luz, suelo_1, suelo_2, ph, ec } = detalleEstacion(id, fuente, AHORA, db, ZONA)!;
      return { id, control, sustrato, deposito, luz, suelo_1, suelo_2, ph, ec };
    });
    const historico = ids.map((id) => historicoEstacion(id, "24h", AHORA, db, ZONA));
    const horario = ids.map((id) => leerHistoricoEntre(id, AHORA_S - 86_400, AHORA_S, 10_800, true, db, ZONA, true));
    await expect(json({ lista, detalle, historico, horario })).toMatchFileSnapshot(archivo("api-v1.json"));
  });

  it("lo que se resume en `lecturas_hora`", async () => {
    await expect(json(ids.map((id) => leerAgregadosHora(id, 0, AHORA_S, db)))).toMatchFileSnapshot(archivo("lecturas-hora.json"));
  });

  it("las entidades de Home Assistant: el paquete, las de MQTT y la tarjeta", async () => {
    const equipos = equiposDeEstaciones(fuente, db);
    await expect(paqueteHomeAssistant(equipos, { base: "http://setops.lan:3000", conToken: true })).toMatchFileSnapshot(archivo("home-assistant.yaml"));
    await expect(json(gruposDeEntidades(equipos))).toMatchFileSnapshot(archivo("home-assistant-entidades.json"));
    await expect(equipos.map(tarjetaLovelace).join("\n")).toMatchFileSnapshot(archivo("home-assistant-tarjetas.yaml"));
  });

  it("cómo se llaman, se miden y se dibujan en el explorador y en las reglas", async () => {
    const explorador = IDS_MAGNITUD.map((id) => {
      const { titulo, unidad, decimales, minimoRango, dominio, columna, consigna, extremos } = magnitudDe(id);
      return { id, corto: nombreCortoSerie(id), titulo, unidad, decimales, minimoRango, dominio, columna, consigna, extremos };
    });
    expect(Object.keys(MAGNITUDES)).toEqual(IDS_MAGNITUD);
    const reglas = Object.entries(MEDIDAS).map(([id, m]) => {
      const { nombre, unidad, decimales, margen, consigna, minimo, maximo } = m;
      return { id, nombre, unidad, decimales, margen, consigna, minimo, maximo };
    });
    await expect(json({ explorador, reglas })).toMatchFileSnapshot(archivo("nombres.json"));
  });
});
