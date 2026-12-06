// `npm run sembrar -- [--dias 60] [--forzar]`: llena la base de `SETOPS_DB` (o la de
// siempre, src/lib/db) con un histórico de demostración para probar la web sin estaciones:
//
// - Dos estaciones, «caja1» y «caja2» (sin calentador), con la MAC que les da el simulador
//   (`macDeNombre`) y su dirección por defecto (127.0.0.1:8081 y :8082). Si luego se arranca
//   `npm run simulador -- --estaciones 2`, la web las reconoce y pasan a conectadas.
// - Sus lecturas por minuto de los últimos `--dias` días, generadas avanzando
//   `EstacionSimulada` segundo a segundo en este mismo proceso (sin HTTP), y los resúmenes
//   por hora de `lecturas_hora`.
// - Dos cultivos: uno cerrado en caja1, con sus cosechas, y otro en curso en caja2, con
//   anotaciones de los cuatro tipos.
// - Eventos: el alta, un cambio de consignas, una desconexión de unas horas (con su hueco
//   en el histórico) y un fallo pasajero del SCD40.
//
// Se niega a escribir si la base ya tiene estaciones, salvo con `--forzar`: entonces quita
// solo las dos de demostración (con todo su histórico) y las vuelve a crear; las demás
// estaciones no se tocan.

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { abrirBaseDeDatos, rutaBaseDeDatos } from "../src/lib/db";
import { anotar, cerrarCultivo, crearCultivo } from "../src/lib/cultivos";
import { eliminarEstacion, guardarEstacion } from "../src/lib/estaciones";
import { anotarCambioConsignas, anotarEvento } from "../src/lib/eventos";
import {
  actividadDe,
  agregarHoras,
  anotarMuestra,
  guardarLectura,
  muestrasVacias,
  type MuestrasActividad,
} from "../src/lib/historico";
import { ponerAlDiaMicelio } from "../src/lib/micelio-datos";
import { partesLocales, zonaHoraria } from "../src/lib/zona-horaria";

export const DIAS_POR_DEFECTO = 60;
/** Más de un año no aporta nada a las gráficas y tarda minutos en generarse. */
export const DIAS_MAXIMOS = 400;

/** Las dos estaciones de demostración, con la dirección en que las sirve `npm run simulador`. */
export const ESTACIONES_DEMOSTRACION = [
  { nombre: "caja1", direccion: "127.0.0.1:8081", conCalentador: true, semilla: 1 },
  { nombre: "caja2", direccion: "127.0.0.1:8082", conCalentador: false, semilla: 2 },
] as const;

/** Cada cuánto «sondea» la siembra para la actividad de los actuadores, como el recolector. */
const SONDEO_S = 10;
const MINUTO_S = 60;
const DIA_S = 86_400;
/** Segundos que se simulan antes del inicio para que la caja empiece en consigna. */
const CALENTAMIENTO_S = 1_800;

export interface OpcionesSembrado {
  dias?: number;
  forzar?: boolean;
  /** Reloj en segundos Unix (para tests). */
  ahora_s?: number;
  /** Zona del reloj de la simulación (el ciclo diario del aire de fuera); por defecto `SETOPS_TZ`. */
  zona?: string;
  /** Direcciones de las estaciones, por nombre; por defecto las del simulador. */
  direcciones?: Partial<Record<string, string>>;
}

export interface ResultadoSembrado {
  estaciones: { id: number; nombre: string; lecturas: number; horas: number }[];
  /** Cultivo cerrado (caja1) y en curso (caja2). */
  cultivos: { cerrado: number; enCurso: number };
  anotaciones: number;
  eventos: number;
  /** Estaciones de demostración que había y se han quitado por `forzar`. */
  quitadas: number;
}

/** La base ya tiene estaciones y no se ha pedido `forzar`. */
export class BaseConDatos extends Error {
  constructor(readonly estaciones: number) {
    super(
      `La base ya tiene ${estaciones} ${estaciones === 1 ? "estación" : "estaciones"}: no se siembra nada para no mezclar ` +
        "datos de demostración con los reales. Usa otra base (SETOPS_DB=ruta) o, si de verdad quieres, --forzar: " +
        "quita solo caja1 y caja2 de demostración (con su histórico) y las vuelve a crear.",
    );
    this.name = "BaseConDatos";
  }
}

/** Días pedidos, validados: un entero entre 1 y `DIAS_MAXIMOS`. */
export function leerDias(texto: string | undefined): number {
  if (texto === undefined) return DIAS_POR_DEFECTO;
  const t = texto.trim();
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > DIAS_MAXIMOS) {
    throw new Error(`--dias no vale («${texto}»): pon un número entero de días entre 1 y ${DIAS_MAXIMOS}.`);
  }
  return Number(t);
}

/** Cambia la marca de tiempo de un evento (el alta se anota con la hora de ahora). */
function fecharEvento(id: number | null, ts_s: number, db: DatabaseSync): void {
  if (id !== null) db.prepare("UPDATE eventos SET ts = ? WHERE id = ?").run(ts_s, id);
}

/** Algo que le pasa a una estación en un instante de la siembra. */
interface Suceso {
  ts: number;
  hacer: () => void;
}

/**
 * Genera el histórico de una estación de `inicio_s` a `fin_s`: avanza la simulación
 * segundo a segundo, toma una muestra de los actuadores cada `SONDEO_S` y guarda una
 * lectura por minuto. Los sucesos se aplican en su instante. `desconectada(ts)` dice si a
 * esa hora la web no la veía: ese minuto no se guarda (el hueco del histórico).
 */
function generarHistorico(
  estacionId: number,
  sim: EstacionSimulada,
  inicio_s: number,
  fin_s: number,
  sucesos: Suceso[],
  desconectada: (ts: number) => boolean,
  db: DatabaseSync,
): number {
  const pendientes = [...sucesos].sort((a, b) => a.ts - b.ts);
  let muestras: MuestrasActividad = muestrasVacias();
  let lecturas = 0;
  for (let ts = inicio_s + 1; ts <= fin_s; ts++) {
    while (pendientes.length > 0 && pendientes[0].ts <= ts) pendientes.shift()!.hacer();
    sim.paso(1);
    if (ts % SONDEO_S === 0) anotarMuestra(muestras, sim.estado());
    if (ts % MINUTO_S !== 0) continue;
    if (!desconectada(ts)) {
      guardarLectura(estacionId, sim.estado(), sim.consignas, ts, actividadDe(muestras), db);
      lecturas++;
    }
    muestras = muestrasVacias();
  }
  return lecturas;
}

/** Siembra la base. Lanza `BaseConDatos` si ya tiene estaciones y no se pide `forzar`. */
export function sembrar(db: DatabaseSync, opciones: OpcionesSembrado = {}): ResultadoSembrado {
  const dias = opciones.dias ?? DIAS_POR_DEFECTO;
  if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAXIMOS) throw new Error(`dias: entre 1 y ${DIAS_MAXIMOS}`);
  const zona = opciones.zona ?? zonaHoraria();
  // Hasta el último minuto cerrado: así la siguiente lectura del recolector no choca.
  const fin = Math.floor((opciones.ahora_s ?? Date.now() / 1000) / MINUTO_S) * MINUTO_S;
  const inicio = fin - dias * DIA_S;

  const sims = ESTACIONES_DEMOSTRACION.map(
    (d) => new EstacionSimulada({ nombre: d.nombre, conCalentador: d.conCalentador, semilla: d.semilla, ambiente: "ciclo" }),
  );
  const macs = sims.map((s) => s.mac);

  const { n: existentes } = db.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number };
  if (existentes > 0 && !opciones.forzar) throw new BaseConDatos(existentes);

  let quitadas = 0;
  let resultado: ResultadoSembrado | null = null;
  db.exec("BEGIN");
  try {
    for (const mac of macs) {
      const fila = db.prepare("SELECT id FROM estaciones WHERE mac = ?").get(mac) as { id: number } | undefined;
      if (fila && eliminarEstacion(fila.id, db)) quitadas++;
    }

    // El reloj de la simulación empieza a medianoche: se adelanta a la hora local del
    // inicio para que el aire de fuera siga el día y la noche de verdad.
    const p = partesLocales(inicio, zona);
    const segundoDelDia = p.hora * 3600 + p.minuto * 60 + p.segundo;

    const estaciones: ResultadoSembrado["estaciones"] = [];
    let eventos = 0;
    const contar = (id: number | null) => {
      if (id !== null) eventos++;
      return id;
    };

    for (const [i, demo] of ESTACIONES_DEMOSTRACION.entries()) {
      const sim = sims[i];
      // Media hora de arranque antes del inicio, sin guardar: la caja llega ya regulada.
      sim.reloj_s = (segundoDelDia - CALENTAMIENTO_S + DIA_S) % DIA_S;
      for (let s = 0; s < CALENTAMIENTO_S; s++) sim.paso(1);
      const direccion = opciones.direcciones?.[demo.nombre] ?? demo.direccion;
      const { estacion } = guardarEstacion(sim.info(), direccion, "manual", db);
      // El alta se anota con la hora de ahora: se lleva al principio del histórico.
      const alta = db.prepare("SELECT id FROM eventos WHERE estacion_id = ? AND tipo = 'alta'").get(estacion.id) as
        | { id: number }
        | undefined;
      fecharEvento(alta?.id ?? null, inicio, db);
      if (alta) eventos++;
      if (demo.nombre === "caja1") {
        // Lo que gasta cada salida, para que la actividad estime energía y agua
        // (src/lib/actividad.ts); caja2 se queda sin, para ver la invitación a ponerlo.
        const consumo = db.prepare("INSERT INTO consumo_salidas (estacion_id, salida, potencia_w, caudal_ml_h) VALUES (?, ?, ?, ?)");
        consumo.run(estacion.id, "atomizador_a", 2, 300);
        consumo.run(estacion.id, "atomizador_b", 2, 300);
        consumo.run(estacion.id, "ventilador", 3, null);
      }

      const sucesos: Suceso[] = [];
      let desconexion: { desde: number; hasta: number } | null = null;
      if (demo.nombre === "caja1") {
        // A mitad del histórico se sube la humedad objetivo, como al pasar de incubación a fructificación.
        const cuando = inicio + Math.floor(dias / 2) * DIA_S + 10 * 3600;
        sucesos.push({
          ts: cuando,
          hacer: () => {
            const anteriores = structuredClone(sim.consignas);
            const nuevas = structuredClone(sim.consignas);
            nuevas.humedad.objetivo_pct = Math.min(95, anteriores.humedad.objetivo_pct + 2);
            sim.aplicarConsignas(nuevas);
            contar(anotarCambioConsignas(estacion.id, anteriores, nuevas, cuando, db));
          },
        });
      } else {
        // Un corte de WiFi de tres horas (hueco en el histórico) y un fallo pasajero del SCD40.
        const desde = inicio + Math.floor(dias / 3) * DIA_S + 2 * 3600;
        desconexion = { desde, hasta: desde + 3 * 3600 };
        const corte = desconexion;
        sucesos.push(
          {
            ts: corte.desde,
            hacer: () =>
              contar(
                anotarEvento(
                  estacion.id,
                  {
                    tipo: "desconexion",
                    gravedad: "grave",
                    mensaje: "Deja de responder: sin respuesta (datos de demostración)",
                    datos: { error: "sin respuesta", ultima_respuesta_s: corte.desde },
                  },
                  corte.desde,
                  db,
                ),
              ),
          },
          {
            ts: corte.hasta,
            hacer: () =>
              contar(
                anotarEvento(
                  estacion.id,
                  {
                    tipo: "reconexion",
                    gravedad: "info",
                    mensaje: "Vuelve a responder tras 3 h",
                    datos: { sin_respuesta_s: corte.hasta - corte.desde },
                  },
                  corte.hasta,
                  db,
                ),
              ),
          },
        );
        const fallo = inicio + Math.max(1, Math.floor((dias * 2) / 3)) * DIA_S - 6 * 3600;
        sucesos.push(
          {
            ts: fallo,
            hacer: () => {
              sim.fallar("scd40", true);
              contar(
                anotarEvento(
                  estacion.id,
                  {
                    tipo: "fallo_sensor_inicio",
                    gravedad: "aviso",
                    mensaje: "SCD40: El SCD40 no responde en 0x62",
                    datos: { sensor: "scd40", codigo: "sin_respuesta", mensaje: "El SCD40 no responde en 0x62" },
                  },
                  fallo,
                  db,
                ),
              );
            },
          },
          {
            ts: fallo + 20 * 60,
            hacer: () => {
              sim.fallar("scd40", false);
              contar(
                anotarEvento(
                  estacion.id,
                  {
                    tipo: "fallo_sensor_fin",
                    gravedad: "info",
                    mensaje: "SCD40: vuelve a leer bien tras 20 min",
                    datos: { sensor: "scd40", codigo: "sin_respuesta", duracion_s: 20 * 60 },
                  },
                  fallo + 20 * 60,
                  db,
                ),
              );
            },
          },
        );
      }

      const lecturas = generarHistorico(
        estacion.id,
        sim,
        inicio,
        fin,
        sucesos,
        (ts) => desconexion !== null && ts > desconexion.desde && ts <= desconexion.hasta,
        db,
      );
      const horas = agregarHoras(estacion.id, inicio, fin, fin, db);
      // La actividad del micelio de todo el histórico (src/lib/micelio-datos.ts).
      ponerAlDiaMicelio(estacion.id, fin, db);
      estaciones.push({ id: estacion.id, nombre: estacion.nombre, lecturas, horas });
    }

    // Cultivos: uno cerrado en caja1 (la primera mitad, con tres oleadas) y uno en curso en caja2.
    const [caja1, caja2] = estaciones;
    const mitad = Math.max(1, Math.floor(dias / 2));
    const cerrado = crearCultivo(
      caja1.id,
      {
        nombre: "Gírgola de demostración",
        especie: "Pleurotus ostreatus",
        sustrato: "Paja de trigo pasteurizada",
        sustrato_g: 5000,
        inicio,
        notas: "Cultivo de ejemplo sembrado por npm run sembrar.",
      },
      db,
    );
    const enCaja1 = (fraccion: number) => inicio + Math.floor(mitad * DIA_S * fraccion);
    const diarioCerrado = [
      { tipo: "nota" as const, ts: enCaja1(0.02), texto: "Bloques colocados en la caja." },
      { tipo: "fase" as const, ts: enCaja1(0.3), texto: "Primordios: se sube la humedad." },
      { tipo: "cosecha" as const, ts: enCaja1(0.5), texto: "Primera oleada", peso_g: 820, oleada: 1 },
      { tipo: "incidencia" as const, ts: enCaja1(0.6), texto: "Algo de moho verde en un bloque: retirado." },
      { tipo: "cosecha" as const, ts: enCaja1(0.75), texto: "Segunda oleada", peso_g: 540, oleada: 2 },
      { tipo: "cosecha" as const, ts: enCaja1(0.95), texto: "Tercera oleada", peso_g: 210, oleada: 3 },
    ];
    for (const a of diarioCerrado) anotar(cerrado.id, a, db);
    cerrarCultivo(cerrado.id, inicio + mitad * DIA_S, db);

    const inicioEnCurso = fin - Math.max(1, Math.floor(dias / 3)) * DIA_S;
    const enCurso = crearCultivo(
      caja2.id,
      {
        nombre: "Shiitake de demostración",
        especie: "Lentinula edodes",
        sustrato: "Serrín de roble suplementado",
        sustrato_g: 3000,
        inicio: inicioEnCurso,
        notas: "Cultivo de ejemplo en curso.",
      },
      db,
    );
    const enCaja2 = (fraccion: number) => inicioEnCurso + Math.floor((fin - inicioEnCurso) * fraccion);
    const diarioEnCurso = [
      { tipo: "nota" as const, ts: enCaja2(0.05), texto: "Bloques sin la bolsa y a la caja." },
      { tipo: "fase" as const, ts: enCaja2(0.4), texto: "Choque de frío hecho." },
      { tipo: "cosecha" as const, ts: enCaja2(0.8), texto: "Primeras setas", peso_g: 150 },
    ];
    for (const a of diarioEnCurso) anotar(enCurso.id, a, db);

    resultado = {
      estaciones,
      cultivos: { cerrado: cerrado.id, enCurso: enCurso.id },
      anotaciones: diarioCerrado.length + diarioEnCurso.length,
      eventos,
      quitadas,
    };
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return resultado;
}

const AYUDA = `npm run sembrar -- [--dias N] [--forzar]

Llena la base de SETOPS_DB (o web/datos/setops.db) con datos de demostración: dos
estaciones (caja1 y caja2), sus lecturas por minuto y por hora de los últimos N días,
dos cultivos con su diario y algunos eventos.

  --dias N   Días de histórico, de 1 a ${DIAS_MAXIMOS} (por defecto ${DIAS_POR_DEFECTO}).
  --forzar   Siembra aunque la base ya tenga estaciones: quita y vuelve a crear solo
             caja1 y caja2 de demostración; las demás no se tocan.
`;

function principal(): number {
  const { values } = parseArgs({
    options: {
      dias: { type: "string" },
      forzar: { type: "boolean", default: false },
      ayuda: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.ayuda) {
    console.log(AYUDA);
    return 0;
  }
  const dias = leerDias(values.dias);
  const ruta = rutaBaseDeDatos();
  const db = abrirBaseDeDatos(ruta);
  try {
    const t0 = Date.now();
    const r = sembrar(db, { dias, forzar: values.forzar });
    console.log(`Sembrados ${dias} ${dias === 1 ? "día" : "días"} de demostración en ${ruta}:`);
    if (r.quitadas > 0) console.log(`Quitadas ${r.quitadas} estaciones de demostración anteriores (--forzar).`);
    for (const e of r.estaciones) {
      console.log(`  ${e.nombre} (id ${e.id}): ${e.lecturas} lecturas por minuto y ${e.horas} horas resumidas`);
    }
    console.log(
      `  2 cultivos (cerrado: /cultivos/${r.cultivos.cerrado}, en curso: /cultivos/${r.cultivos.enCurso}), ` +
        `${r.anotaciones} anotaciones y ${r.eventos} eventos`,
    );
    console.log(`Hecho en ${((Date.now() - t0) / 1000).toFixed(1)} s. Para verlas conectadas: npm run simulador -- --estaciones 2`);
    return 0;
  } finally {
    db.close();
  }
}

// Solo al ejecutarlo como programa: los tests importan `sembrar` sin efectos.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = principal();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
