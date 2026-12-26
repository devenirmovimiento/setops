// La siembra de una caja de plantas (`npm run sembrar -- --escenario armario-plantas`, `propagador`
// o `microgreens`): da de alta en una base vacía la `caja1` que levanta el simulador con ese mismo
// escenario (simulador/escenarios-plantas.ts), con su cultivo, sus tareas de fase y las lecturas
// de las últimas `horas`, generadas avanzando `EstacionSimulada` segundo a segundo.
//
// Usa la especie, la receta y los perfiles de serie. Con más de un día se ve crecer el cultivo, y
// si en ese tiempo cambia de fase, la caja cambia de consignas y de luz.

import type { DatabaseSync } from "node:sqlite";
import { ESCENARIOS_DE_PLANTAS, cultivoDeEscenario, opcionesDePlantas, perfilPorDias, type NombreEscenarioPlantas } from "../simulador/escenarios-plantas";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { horaDeLaWeb } from "../src/lib/api-estacion/hora";
import { abrirBaseDeDatos } from "../src/lib/db";
import { recalcularEquipo } from "../src/lib/equipo";
import { ESPECIES } from "../src/lib/especies";
import { guardarEstacion } from "../src/lib/estaciones";
import { agregarHoras } from "../src/lib/historico";
import { crearCultivoConReceta } from "../src/lib/recetas";
import { partesLocales, zonaHoraria } from "../src/lib/zona-horaria";
import { anidable, fecharEvento, generarHistorico, type Suceso } from "./sembrar";
import { BaseOcupada, HORAS_MAXIMAS, HORAS_POR_DEFECTO, aplicarFases } from "./sembrar-muchas-cajas";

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

  // El cambio de fase, a la hora en que toca, y la hora de la placa una vez al día.
  const sucesos: Suceso[] = [];
  const perfilA = (ts: number) => perfilPorDias(especie.receta!, (ts - empezado) / DIA_S);
  for (let ts = inicio + HORA_S; ts <= fin; ts += HORA_S) {
    if (perfilA(ts) !== perfilA(ts - HORA_S)) {
      sucesos.push({
        ts,
        hacer: () => {
          const { consignasDeArranque, luzDeArranque } = opcionesA(ts);
          sim.aplicarConsignas({ ...sim.consignas, ...structuredClone(consignasDeArranque) });
          Object.assign(sim.funciones.luz, luzDeArranque);
        },
      });
    }
    if ((ts - inicio) % DIA_S === 0) sucesos.push({ ts, hacer: () => ponerHora(ts) });
  }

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
    db.exec("COMMIT");
    recalcularEquipo(estacion.id, { deposito: false, sustrato: false }, fin, db);
    return { estacion: estacion.id, cultivo: cultivo.id, lecturas };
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
    console.log(`Para verla conectada: npm run simulador -- --escenario ${escenario}`);
    return r;
  } finally {
    db.close();
  }
}
