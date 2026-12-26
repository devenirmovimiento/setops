// La siembra del escenario «muchas cajas» (`npm run sembrar -- --escenario muchas-cajas`, y
// dentro de `npm run muchas-cajas`): da de alta las 30 cajas de simulador/muchas-cajas.ts en
// una base vacía, con lo que hace falta para ver y medir la web con muchas estaciones
// (docs/interfaz/muchas-cajas.md):
//
// - cada caja con la MAC, las capacidades y la dirección de su estación simulada, de modo que
//   al levantar el simulador del escenario la web las reconoce y pasan a conectadas;
// - las cuatro zonas (una por sala, en su orden) y cada caja en la suya, menos la recién
//   montada, que queda sin zona;
// - sus lecturas por minuto de las últimas `horas` (24 por defecto) y los resúmenes por hora,
//   generados avanzando `EstacionSimulada` segundo a segundo, como la siembra de demostración;
// - lo que le pasa a cada una, ya dentro del histórico: el sensor que falla desde hace tres
//   horas, la puerta abierta desde hace dos, la caída desde hace seis (sin lecturas desde
//   entonces) y la pausa de mantenimiento desde hace diez minutos, con sus eventos;
// - sus cultivos, cada uno con la receta de serie de su especie y empezado hace los días que
//   dice el escenario, así que unos están en incubación y otros fructificando; los que llevan
//   más de una semana fructificando, con una cosecha apuntada;
// - las tareas de las fases y una docena de manuales: vencidas, para hoy y futuras;
// - las alertas activas que daría el motor (src/lib/alertas.ts) con las cajas así, con sus
//   mismos textos, para que se vean desde la primera carga sin esperar a que pasen sus esperas.
//
// No siembra recetas, perfiles, insumos ni reglas propios: usa los de serie. Se niega a
// escribir si la base ya tiene estaciones; es un escenario de pruebas, con su propia base.

import type { DatabaseSync } from "node:sqlite";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import {
  CAJAS_MUCHAS_CAJAS,
  ESPECIES_ESCENARIO,
  ZONAS_MUCHAS_CAJAS,
  consignasDeCaja,
  diasDeIncubacion,
  direccionesMuchasCajas,
  opcionesSimuladorMuchasCajas,
  sensorQueFalla,
  type CajaEscenario,
  type EstadoCaja,
} from "../simulador/muchas-cajas";
import { ALERTAS_POR_DEFECTO, fueraDeBanda } from "../src/lib/alertas";
import { horaDeLaWeb } from "../src/lib/api-estacion/hora";
import { abrirBaseDeDatos } from "../src/lib/db";
import { PAUSA_MAXIMA_S } from "../src/lib/api-estacion/pausa";
import { nombreOrigenFallo } from "../src/lib/api-estacion/tipos";
import { anotar, buscarCultivo, cambiarPlazas, PLAZAS } from "../src/lib/cultivos";
import { recalcularEquipo } from "../src/lib/equipo";
import { guardarEstacion } from "../src/lib/estaciones";
import { anotarEvento, anotarPausa, anotarServicio } from "../src/lib/eventos";
import { agregarHoras } from "../src/lib/historico";
import { guardarDuracionDeposito } from "../src/lib/mantenimiento";
import { ponerAlDiaMicelio } from "../src/lib/micelio-datos";
import { buscarPerfil } from "../src/lib/perfiles";
import type { Programacion } from "../src/lib/programaciones";
import { crearCultivoConReceta, etiquetaFase } from "../src/lib/recetas";
import { crearTarea, sumarDias, type NuevaTarea } from "../src/lib/tareas";
import { tareasAlEntrarEnFase } from "../src/lib/tareas-receta";
import { continuarRecorrido } from "../src/lib/transiciones";
import { partesLocales, zonaHoraria } from "../src/lib/zona-horaria";
import { crearZona, ponerZonaDeEstacion } from "../src/lib/zonas";
import { anidable, fecharEvento, generarHistorico, sembrarMantenimientoVencido, type Suceso } from "./sembrar";

export const HORAS_POR_DEFECTO = 24;
/** Con más de una semana, 30 cajas son más de 300 000 lecturas y la siembra tarda minutos. */
export const HORAS_MAXIMAS = 7 * 24;

const MINUTO_S = 60;
const HORA_S = 3_600;
const DIA_S = 86_400;
/** Segundos que se simulan antes del inicio para que la caja empiece en consigna. */
const CALENTAMIENTO_S = 1_800;

/** Cuánto hace que le pasa a cada caja lo que le pasa. */
const DESDE_HACE_S: Partial<Record<EstadoCaja, number>> = {
  "fallo-co2": 3 * HORA_S,
  "fallo-sht45": 3 * HORA_S,
  "puerta-abierta": 2 * HORA_S,
  caida: 6 * HORA_S,
  pausa: 10 * MINUTO_S,
};

export interface OpcionesMuchasCajas {
  horas?: number;
  /** Reloj en segundos Unix (para tests). */
  ahora_s?: number;
  /** Zona del reloj de la simulación; por defecto `SETOPS_TZ`. */
  zona?: string;
  /** Direcciones de las estaciones, por nombre; por defecto las del simulador del escenario. */
  direcciones?: Partial<Record<string, string>>;
}

export interface ResultadoMuchasCajas {
  estaciones: { id: number; nombre: string; estado: EstadoCaja; lecturas: number; horas: number }[];
  /** Cultivos en curso. */
  cultivos: number;
  /** Tareas pendientes: las de las fases y las manuales. */
  tareas: number;
  /** Alertas activas, y cuántas cajas tienen alguna. */
  alertas: number;
  cajasConAlerta: number;
}

/** Horas pedidas, validadas: un entero entre 1 y `HORAS_MAXIMAS`. */
export function leerHoras(texto: string | undefined): number {
  if (texto === undefined) return HORAS_POR_DEFECTO;
  const t = texto.trim();
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > HORAS_MAXIMAS) {
    throw new Error(`--horas no vale («${texto}»): pon un número entero de horas entre 1 y ${HORAS_MAXIMAS}.`);
  }
  return Number(t);
}

/** La base ya tiene estaciones: el escenario va siempre en una base propia. */
export class BaseOcupada extends Error {
  constructor(
    readonly estaciones: number,
    escenario = "muchas cajas",
  ) {
    super(
      `La base ya tiene ${estaciones} ${estaciones === 1 ? "estación" : "estaciones"}: el escenario «${escenario}» solo se siembra ` +
        "en una base vacía, para no mezclarlo con datos reales. Usa otra base (SETOPS_DB=ruta)" +
        (escenario === "muchas cajas" ? " o `npm run muchas-cajas`, que trae la suya." : "."),
    );
    this.name = "BaseOcupada";
  }
}

/**
 * Lo que haría el planificador (src/lib/programaciones.ts) con los cambios de fase de un
 * cultivo que ya tocan: marcarlos aplicados, anotar la fase en el diario, crear las tareas de
 * la fase y programar el camino por días que sigue. Las consignas no hay que mandarlas: la
 * caja ya las tiene (`consignasDeCaja`).
 */
export function aplicarFases(cultivoId: number, hasta: number, zona: string, db: DatabaseSync): void {
  for (;;) {
    const p = db
      .prepare("SELECT * FROM programaciones WHERE cultivo_id = ? AND estado = 'pendiente' AND cuando <= ? ORDER BY cuando, id LIMIT 1")
      .get(cultivoId, hasta) as Programacion | undefined;
    if (!p) return;
    const cultivo = buscarCultivo(cultivoId, db)!;
    const perfil = buscarPerfil(p.perfil, db)!;
    const fase = p.fase ? `${etiquetaFase(p.fase, p.vuelta)}: ` : "";
    let detalle = "";
    let texto = `${fase}${perfil.nombre} (programado)`;
    if (cultivo.manda !== 1) {
      const manda = db.prepare("SELECT nombre FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(cultivo.estacion_id) as
        | { nombre: string }
        | undefined;
      const motivo = manda ? `en la caja manda «${manda.nombre}»` : "este cultivo no manda en las consignas de la caja";
      detalle = `Solo anotada: ${motivo}; las consignas no se han tocado.`;
      texto = `${fase}${perfil.nombre} (programado, sin cambiar las consignas: ${motivo})`;
    }
    db.prepare("UPDATE programaciones SET estado = 'aplicada', detalle = ?, actualizada_en = ? WHERE id = ?").run(detalle, hasta, p.id);
    anotar(cultivo.id, { tipo: "fase", texto, ts: Math.max(p.cuando, cultivo.inicio) }, db);
    tareasAlEntrarEnFase(p, zona, hasta, db);
    continuarRecorrido(p, zona, hasta, db);
  }
}

/** Las alertas activas de una caja, como las daría el motor con la caja así al final del histórico. */
function sembrarAlertas(estacionId: number, caja: CajaEscenario, sim: EstacionSimulada, fin: number, db: DatabaseSync): number {
  const insertar = db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, notificada_en)
     VALUES (?, ?, ?, 'activa', ?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  const activa = (regla: string, clave: string, gravedad: "aviso" | "grave", titulo: string, mensaje: string, desde: number, esperaMs: number | null) => {
    // Con la regla apagada o la espera sin cumplir, el motor aún no la habría dado.
    if (esperaMs === null) return;
    const activada = desde + Math.round(esperaMs / 1000);
    if (activada > fin) return;
    insertar.run(estacionId, regla, clave, gravedad, titulo, mensaje, desde, activada, activada);
    n++;
  };
  if (caja.estado === "caida") {
    const desde = fin - DESDE_HACE_S.caida!;
    activa("desconectada", "", "grave", "sin conexión", "La estación no responde: sin respuesta", desde, ALERTAS_POR_DEFECTO.desconexionMs);
    return n;
  }
  const estado = sim.estado();
  // Fuera de servicio no avisa de lo que no regula, y en pausa no hay veredicto del clima.
  if (caja.estado === "fuera-de-servicio") return n;
  for (const f of estado.fallos) {
    const titulo =
      f.codigo === "sin_efecto"
        ? `${nombreOrigenFallo(f.sensor).toLowerCase()} sin efecto`
        : f.codigo === "sin_agua"
          ? "depósito sin agua"
          : `fallo del sensor ${f.sensor.toUpperCase()}`;
    const desde = fin - Math.max(0, Math.round(estado.uptime_s - f.desde_s));
    activa("fallo_sensor", f.sensor, "grave", titulo, `${nombreOrigenFallo(f.sensor)}: ${f.mensaje} (${f.codigo})`, desde, ALERTAS_POR_DEFECTO.sensorMs);
  }
  if (caja.estado === "puerta-abierta" && estado.control.humedad_pct !== null) {
    const { objetivo_pct, banda_pct } = sim.consignas.humedad;
    const fuera = fueraDeBanda(estado.control.humedad_pct, objetivo_pct, banda_pct, "%");
    if (fuera) {
      activa("humedad", "", "aviso", "humedad fuera de consigna", `Humedad ${fuera}`, fin - DESDE_HACE_S["puerta-abierta"]! + 10 * MINUTO_S, ALERTAS_POR_DEFECTO.consignaMs);
    }
  }
  return n;
}

/** Las tareas manuales del escenario: `dia` cuenta desde hoy (negativo, vencida). */
const TAREAS_MANUALES: { caja: string; tipo: NuevaTarea["tipo"]; titulo: string; dia: number; repetir?: number }[] = [
  { caja: "fruct-a-03", tipo: "mantenimiento", titulo: "Rellenar el depósito y limpiar los discos de los atomizadores", dia: -2 },
  { caja: "fruct-a-06", tipo: "mantenimiento", titulo: "Mirar por qué no responde: fuente y WiFi", dia: -1 },
  { caja: "incubacion-03", tipo: "mantenimiento", titulo: "Revisar el cable del SCD40", dia: -1 },
  { caja: "fruct-b-01", tipo: "cultivo", titulo: "Cosechar el shiitake antes de que abra el sombrero", dia: 0 },
  { caja: "fruct-a-01", tipo: "cultivo", titulo: "Cosechar la primera oleada", dia: 0 },
  { caja: "fruct-a-08", tipo: "mantenimiento", titulo: "Cambiar la junta de la puerta", dia: 0 },
  { caja: "incubacion-06", tipo: "mantenimiento", titulo: "Limpiar la caja con alcohol", dia: 0 },
  { caja: "fruct-b-04", tipo: "mantenimiento", titulo: "Rellenar el depósito", dia: 0 },
  { caja: "fruct-b-02", tipo: "cultivo", titulo: "Pesar y fotografiar la melena", dia: 1 },
  { caja: "lab-02", tipo: "mantenimiento", titulo: "Montar el ventilador nuevo y volver a ponerla en servicio", dia: 2 },
  { caja: "incubacion-01", tipo: "cultivo", titulo: "Revisar la colonización de las tres bolsas", dia: 3, repetir: 7 },
  { caja: "fruct-a-04", tipo: "cultivo", titulo: "Rehidratar los bloques tras la cosecha", dia: 4 },
  { caja: "lab-04", tipo: "compra", titulo: "Comprar grano inoculado para estrenar la caja", dia: 5 },
  { caja: "fruct-b-05", tipo: "mantenimiento", titulo: "Cambiar el filtro HEPA", dia: 9 },
];

/** Siembra el escenario. Lanza `BaseOcupada` si la base ya tiene estaciones. */
export function sembrarMuchasCajas(db: DatabaseSync, opciones: OpcionesMuchasCajas = {}): ResultadoMuchasCajas {
  const horas = opciones.horas ?? HORAS_POR_DEFECTO;
  if (!Number.isInteger(horas) || horas < 1 || horas > HORAS_MAXIMAS) throw new Error(`horas: entre 1 y ${HORAS_MAXIMAS}`);
  const zona = opciones.zona ?? zonaHoraria();
  // Hasta el último minuto cerrado: así la siguiente lectura del recolector no choca.
  const fin = Math.floor((opciones.ahora_s ?? Date.now() / 1000) / MINUTO_S) * MINUTO_S;
  const inicio = fin - horas * HORA_S;
  const direcciones = { ...direccionesMuchasCajas(), ...opciones.direcciones };

  const { n: existentes } = db.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number };
  if (existentes > 0) throw new BaseOcupada(existentes);

  const estaciones: ResultadoMuchasCajas["estaciones"] = [];
  const sims = new Map<string, EstacionSimulada>();
  let alertas = 0;
  let cajasConAlerta = 0;
  db.exec("BEGIN");
  try {
    // Lo que en la web abre su propia transacción va por aquí (ver `anidable`).
    const dbt = anidable(db);
    const p = partesLocales(inicio, zona);
    const segundoDelDia = p.hora * 3600 + p.minuto * 60 + p.segundo;

    // Las zonas (src/lib/zonas.ts): una por sala, en su orden.
    const zonaDe = new Map(ZONAS_MUCHAS_CAJAS.map((nombre) => [nombre, crearZona(nombre, db).id]));

    for (const [i, caja] of CAJAS_MUCHAS_CAJAS.entries()) {
      const sim = new EstacionSimulada(opcionesSimuladorMuchasCajas(caja, false));
      sims.set(caja.nombre, sim);
      sim.aplicarConsignas(consignasDeCaja(caja, sim.consignas));
      sim.reloj.poner(horaDeLaWeb((inicio - CALENTAMIENTO_S) * 1000, zona), sim.uptime_s);
      // Media hora de arranque antes del inicio, sin guardar: la caja llega ya regulada.
      sim.reloj_s = (segundoDelDia - CALENTAMIENTO_S + DIA_S) % DIA_S;
      for (let s = 0; s < CALENTAMIENTO_S; s++) sim.paso(1);

      const { estacion } = guardarEstacion(sim.info(), direcciones[caja.nombre]!, "manual", db);
      // El alta se anota con la hora de ahora: se lleva al principio del histórico, de donde
      // cuentan también los mantenimientos que nunca se han hecho.
      const alta = db.prepare("SELECT id FROM eventos WHERE estacion_id = ? AND tipo = 'alta'").get(estacion.id) as { id: number } | undefined;
      fecharEvento(alta?.id ?? null, inicio, db);
      db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date(inicio * 1000).toISOString(), estacion.id);
      if (caja.zona !== null) ponerZonaDeEstacion(estacion.id, zonaDe.get(caja.zona)!, db);
      if (caja.estado === "fuera-de-servicio") anotarServicio(estacion.id, true, "web", inicio + 5 * MINUTO_S, db);

      // Lo que le pasa, en su momento; si el histórico es más corto, desde su principio.
      const desde = Math.max(inicio + MINUTO_S, fin - (DESDE_HACE_S[caja.estado] ?? 0));
      const sucesos: Suceso[] = [];
      const falla = sensorQueFalla(caja);
      if (falla) {
        sucesos.push({
          ts: desde,
          hacer: () => {
            sim.fallar(falla, true);
            const mensaje = `El ${falla.toUpperCase()} no responde`;
            anotarEvento(
              estacion.id,
              { tipo: "fallo_sensor_inicio", gravedad: "aviso", mensaje: `${falla.toUpperCase()}: ${mensaje}`, datos: { sensor: falla, codigo: "sin_respuesta", mensaje } },
              desde,
              db,
            );
          },
        });
      }
      if (caja.estado === "puerta-abierta") sucesos.push({ ts: desde, hacer: () => (sim.puertaAbierta = true) });
      if (caja.estado === "pausa") {
        sucesos.push({
          ts: desde,
          hacer: () => {
            const pausa = sim.pausar(PAUSA_MAXIMA_S);
            anotarPausa(estacion.id, { origen: "web", duracion_s: PAUSA_MAXIMA_S, restante_s: pausa.restante_s }, desde, db);
          },
        });
      }
      if (caja.estado === "caida") {
        sucesos.push({
          ts: desde,
          hacer: () =>
            void anotarEvento(
              estacion.id,
              { tipo: "desconexion", gravedad: "grave", mensaje: "Deja de responder: sin respuesta", datos: { error: "sin respuesta", ultima_respuesta_s: desde } },
              desde,
              db,
            ),
        });
      }
      const lecturas = generarHistorico(estacion.id, sim, inicio, fin, sucesos, (ts) => caja.estado === "caida" && ts > desde, db);
      const resumidas = agregarHoras(estacion.id, inicio, fin, fin, db);
      ponerAlDiaMicelio(estacion.id, fin, db);
      estaciones.push({ id: estacion.id, nombre: estacion.nombre, estado: caja.estado, lecturas, horas: resumidas });

      // Los cultivos: el más antiguo primero, que es el que pasa a mandar en la caja.
      if (caja.cultivos.length > PLAZAS.defecto) cambiarPlazas(estacion.id, caja.cultivos.length, db);
      const porAntiguedad = caja.cultivos.map((c, n) => ({ ...c, n })).sort((a, b) => b.dias - a.dias);
      for (const c of porAntiguedad) {
        const e = ESPECIES_ESCENARIO[c.especie];
        // El lote, por la caja y su plaza: nombres distintos y siempre los mismos.
        const nombre = `${e.nombre} · lote ${String(i + 1).padStart(2, "0")}${"ABC"[c.n]}`;
        // Inoculado a media mañana de hace `dias` días.
        const inoculado = sumarDias(fin, -c.dias, zona) + 10 * HORA_S + c.n * 20 * MINUTO_S;
        const { cultivo } = crearCultivoConReceta(
          estacion.id,
          { nombre, especie: e.especie, sustrato: e.sustrato, sustrato_g: e.sustrato_g, inicio: Math.min(inoculado, fin - MINUTO_S) },
          e.receta,
          zona,
          fin,
          dbt,
        );
        aplicarFases(cultivo.id, fin, zona, dbt);
        // Más de una semana fructificando: ya dio su primera oleada.
        const fructificando = c.dias - diasDeIncubacion(c);
        if (fructificando >= 8) {
          const peso_g = Math.round((e.sustrato_g * (0.12 + ((i * 7 + c.n * 3) % 9) / 100)) / 10) * 10;
          anotar(cultivo.id, { tipo: "cosecha", texto: "Primera oleada", peso_g, oleada: 1, ts: sumarDias(fin, -(fructificando - 7), zona) + 11 * HORA_S }, db);
        }
      }

      if (caja.depositoPorRellenar) {
        // Un depósito pequeño, de un cuarto de hora de atomizador: ya le toca con un día de histórico.
        guardarDuracionDeposito(estacion.id, 0.25, db);
        alertas += sembrarMantenimientoVencido(estacion.id, fin, db).length;
      }
      const propias = sembrarAlertas(estacion.id, caja, sim, fin, db);
      alertas += propias;
      if (propias > 0 || caja.depositoPorRellenar) cajasConAlerta++;
    }

    const idDe = new Map(estaciones.map((e) => [e.nombre, e.id]));
    for (const t of TAREAS_MANUALES) {
      crearTarea(
        { tipo: t.tipo, titulo: t.titulo, estacion_id: idDe.get(t.caja) ?? null, vence: sumarDias(fin, t.dia, zona), repetir_dias: t.repetir ?? null },
        zona,
        fin - DIA_S,
        db,
      );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  // El equipo de cada caja (src/lib/equipo.ts), ya apuntado: si no, se apuntaría la primera
  // vez que alguien abre una página.
  for (const e of estaciones) {
    recalcularEquipo(e.id, { deposito: sims.get(e.nombre)!.estado().sensores.deposito?.instalado ?? false, sustrato: false }, fin, db);
  }
  const cuantos = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
  return {
    estaciones,
    cultivos: cuantos("SELECT COUNT(*) AS n FROM cultivos WHERE fin IS NULL"),
    tareas: cuantos("SELECT COUNT(*) AS n FROM tareas WHERE hecha_en IS NULL AND borrada_en IS NULL"),
    alertas,
    cajasConAlerta,
  };
}

/** `npm run sembrar -- --escenario muchas-cajas [--horas N]`: siembra la base de `ruta` y lo cuenta. */
export function sembrarYContar(ruta: string, horas: number, opciones: Omit<OpcionesMuchasCajas, "horas"> = {}): ResultadoMuchasCajas {
  const db = abrirBaseDeDatos(ruta);
  try {
    const t0 = Date.now();
    const r = sembrarMuchasCajas(db, { ...opciones, horas });
    const lecturas = r.estaciones.reduce((n, e) => n + e.lecturas, 0);
    console.log(`Sembrado el escenario «muchas cajas» en ${ruta}, en ${((Date.now() - t0) / 1000).toFixed(1)} s:`);
    console.log(`  ${r.estaciones.length} cajas con ${horas} h de histórico (${lecturas.toLocaleString("es-ES")} lecturas por minuto)`);
    console.log(`  ${r.cultivos} cultivos en curso, ${r.tareas} tareas pendientes y ${r.alertas} alertas activas en ${r.cajasConAlerta} cajas`);
    const con = (estado: EstadoCaja) => r.estaciones.filter((e) => e.estado === estado).map((e) => e.nombre).join(", ");
    console.log(`  caída: ${con("caida")} · en pausa: ${con("pausa")} · fuera de servicio: ${con("fuera-de-servicio")}`);
    return r;
  } finally {
    db.close();
  }
}
