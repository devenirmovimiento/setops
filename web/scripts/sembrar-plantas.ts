// La siembra de una caja de plantas (`npm run sembrar -- --escenario armario-plantas`, `propagador`,
// `microgreens` o `terrario`): da de alta en una base vacía la `caja1` que levanta el simulador con ese mismo
// escenario (simulador/escenarios-plantas.ts), con su cultivo, sus tareas de fase y las lecturas
// de las últimas `horas`, generadas avanzando `EstacionSimulada` segundo a segundo.
//
// Usa la especie, la receta y los perfiles de serie. Con más de un día se ve crecer el cultivo, y
// si en ese tiempo cambia de fase, la caja cambia de consignas y de luz. El terrario lleva además
// un segundo cultivo que está fuera de la caja, en el reposo invernal de su receta.

import type { DatabaseSync } from "node:sqlite";
import { ESCENARIOS_DE_PLANTAS, cultivoDeEscenario, cultivoFueraDeEscenario, opcionesDePlantas, perfilPorDias, type NombreEscenarioPlantas } from "../simulador/escenarios-plantas";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { horaDeLaWeb } from "../src/lib/api-estacion/hora";
import { abrirBaseDeDatos } from "../src/lib/db";
import { recalcularEquipo } from "../src/lib/equipo";
import { ESPECIES } from "../src/lib/especies";
import { guardarEstacion } from "../src/lib/estaciones";
import { agregarHoras } from "../src/lib/historico";
import { crearCultivoConReceta } from "../src/lib/recetas";
import { partesLocales, zonaHoraria } from "../src/lib/zona-horaria";
import { anidable, aplicarFases, fecharEvento, generarHistorico, sucesosDePlantas } from "./sembrar";
import { BaseOcupada, HORAS_MAXIMAS, HORAS_POR_DEFECTO } from "./sembrar-muchas-cajas";

const MINUTO_S = 60;
const HORA_S = 3_600;
const DIA_S = 86_400;
/** Segundos que se simulan antes del inicio para que la caja llegue ya regulada. */
const CALENTAMIENTO_S = 1_800;

/** La primera estación de `npm run simulador`: al levantarlo con el escenario, la web la reconoce. */
export const CAJA_PLANTAS = { nombre: "caja1", direccion: "127.0.0.1:8081" } as const;

export interface OpcionesPlantas {
  horas?: number;
  /** Reloj en segundos Unix (para tests). */
  ahora_s?: number;
  /** Zona del reloj de la simulación; por defecto `SETOPS_TZ`. */
  zona?: string;
}

export interface ResultadoPlantas {
  estacion: number;
  cultivo: number;
  /** El cultivo que está fuera de la caja, si el escenario lo lleva. */
  fuera: number | null;
  lecturas: number;
}

/** Siembra la caja. Lanza `BaseOcupada` si la base ya tiene estaciones. */
export function sembrarPlantas(db: DatabaseSync, escenario: NombreEscenarioPlantas, opciones: OpcionesPlantas = {}): ResultadoPlantas {
  const horas = opciones.horas ?? HORAS_POR_DEFECTO;
  if (!Number.isInteger(horas) || horas < 1 || horas > HORAS_MAXIMAS) throw new Error(`horas: entre 1 y ${HORAS_MAXIMAS}`);
  const zona = opciones.zona ?? zonaHoraria();
  const fin = Math.floor((opciones.ahora_s ?? Date.now() / 1000) / MINUTO_S) * MINUTO_S;
  const cultivoFinal = cultivoDeEscenario(escenario);
  const empezado = fin - cultivoFinal.dias * DIA_S;
  // Nunca antes de empezar el cultivo: la caja se simula con él dentro.
  const inicio = Math.max(empezado, fin - horas * HORA_S);

  const { n: existentes } = db.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number };
  if (existentes > 0) throw new BaseOcupada(existentes, escenario);

  const especie = ESPECIES.find((e) => e.clave === cultivoFinal.especie)!;
  const opcionesA = (ts: number) => opcionesDePlantas(escenario, { especie: especie.clave, dias: (ts - empezado) / DIA_S });
  const sim = new EstacionSimulada({ ...opcionesA(inicio), nombre: CAJA_PLANTAS.nombre, semilla: 1 });
  const ponerHora = (ts: number) => sim.reloj.poner(horaDeLaWeb(ts * 1000, zona), sim.uptime_s);

  const perfilA = (ts: number) => perfilPorDias(especie.receta!, (ts - empezado) / DIA_S);
  const sucesos = sucesosDePlantas(sim, { inicio, fin, zona, perfilA, opcionesA });

  db.exec("BEGIN");
  try {
    const p = partesLocales(inicio, zona);
    ponerHora(inicio - CALENTAMIENTO_S);
    sim.reloj_s = (p.hora * HORA_S + p.minuto * MINUTO_S + p.segundo - CALENTAMIENTO_S + DIA_S) % DIA_S;
    for (let s = 0; s < CALENTAMIENTO_S; s++) sim.paso(1);

    const { estacion } = guardarEstacion(sim.info(), CAJA_PLANTAS.direccion, "manual", db);
    const alta = db.prepare("SELECT id FROM eventos WHERE estacion_id = ? AND tipo = 'alta'").get(estacion.id) as { id: number } | undefined;
    fecharEvento(alta?.id ?? null, inicio, db);
    db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date(inicio * 1000).toISOString(), estacion.id);

    const lecturas = generarHistorico(estacion.id, sim, inicio, fin, sucesos, () => false, db);
    agregarHoras(estacion.id, inicio, fin, fin, db);

    const dbt = anidable(db);
    const { cultivo } = crearCultivoConReceta(
      estacion.id,
      { nombre: `${especie.nombre} de prueba`, especie: especie.cientifico || especie.nombre, tipo: especie.tipo, inicio: empezado },
      especie.receta!,
      zona,
      fin,
      dbt,
    );
    aplicarFases(cultivo.id, fin, zona, dbt);
    // El que está fuera: empieza ya en su fase de fuera, y al aplicarla sale de la caja.
    let fuera: number | null = null;
    const otro = cultivoFueraDeEscenario(escenario);
    if (otro) {
      const suya = ESPECIES.find((e) => e.clave === otro.especie)!;
      const desde = fin - otro.dias * DIA_S;
      fuera = crearCultivoConReceta(
        estacion.id,
        { nombre: `${suya.nombre} de prueba`, especie: suya.cientifico || suya.nombre, tipo: suya.tipo, inicio: desde },
        suya.receta!,
        zona,
        desde,
        dbt,
        otro.fase,
      ).cultivo.id;
      aplicarFases(fuera, fin, zona, dbt);
    }
    db.exec("COMMIT");
    recalcularEquipo(estacion.id, { deposito: false, sustrato: false }, fin, db);
    return { estacion: estacion.id, cultivo: cultivo.id, fuera, lecturas };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** `npm run sembrar -- --escenario <uno de plantas> [--horas N]`: siembra la base de `ruta` y lo cuenta. */
export function sembrarPlantasYContar(ruta: string, escenario: NombreEscenarioPlantas, horas: number): ResultadoPlantas {
  const db = abrirBaseDeDatos(ruta);
  try {
    const r = sembrarPlantas(db, escenario, { horas });
    console.log(`Sembrado el escenario «${escenario}» en ${ruta}: ${ESCENARIOS_DE_PLANTAS[escenario]}.`);
    console.log(`  ${CAJA_PLANTAS.nombre} con ${r.lecturas} lecturas por minuto y su cultivo, en /cultivos/${r.cultivo}`);
    if (r.fuera !== null) console.log(`  y otro que pasa el reposo fuera de la caja, en /cultivos/${r.fuera}`);
    console.log(`Para verla conectada: npm run simulador -- --escenario ${escenario}`);
    return r;
  } finally {
    db.close();
  }
}
