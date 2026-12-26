// Arranque del modo demo (`SETOPS_DEMO=si`, src/lib/demo.ts), llamado desde
// src/instrumentation.ts antes de abrir la base: borra la base de la demo, arranca dentro de
// este mismo proceso las dos estaciones simuladas de los datos de demostración (en
// 127.0.0.1), siembra la base con `sembrar` (web/scripts/sembrar.ts) apuntando a ellas y
// programa el reinicio diario. Nada de esto se carga sin `SETOPS_DEMO`: instrumentation.ts lo
// importa con `import()` solo en demo.
//
// Reinicio diario: a la hora de `SETOPS_DEMO_REINICIO` el proceso sale con código 0 para que
// el supervisor (Docker con `restart: unless-stopped`, Coolify) lo relance; al volver a
// arrancar borra la base y siembra de nuevo, con las fechas de ese día. Así las tareas «para
// hoy» siguen siendo de hoy, los id no cambian y no queda nada de lo de ayer.

import { rmSync } from "node:fs";
import { ESTACIONES_DEMOSTRACION, opcionesSimuladorDemostracion, sembrar } from "../../scripts/sembrar";
import { arrancarSimulador, type SimuladorEnMarcha } from "../../simulador/estacion-simulada";
import { horaDeLaWeb } from "./api-estacion/hora";
import { db, rutaBaseDemo } from "./db";
import { demoCongelada, diasDemo, puertoDemo, reinicioDemo } from "./demo";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

type Entorno = Record<string, string | undefined>;

const global_ = globalThis as typeof globalThis & {
  __setopsDemo?: { simuladores: SimuladorEnMarcha[]; reinicio: ReturnType<typeof setTimeout> | null };
};

/**
 * Milisegundos desde `ahora_ms` hasta la próxima `hora:minuto` en `zona` (nunca 0: si es
 * justo ahora, la de mañana). Con el cambio de hora un día dura 23 o 25 horas; da igual.
 */
export function msHastaReinicio(hora: number, minuto: number, zona: string, ahora_ms: number): number {
  const ahora_s = Math.floor(ahora_ms / 1000);
  const p = partesLocales(ahora_s, zona);
  let objetivo = instanteLocal(p.anio, p.mes, p.dia, hora, zona, minuto);
  if (objetivo * 1000 <= ahora_ms) {
    // Mañana: el mismo día del calendario más uno (Date.UTC lleva bien el fin de mes).
    const manana = new Date(Date.UTC(p.anio, p.mes - 1, p.dia + 1));
    objetivo = instanteLocal(manana.getUTCFullYear(), manana.getUTCMonth() + 1, manana.getUTCDate(), hora, zona, minuto);
  }
  return Math.max(1000, objetivo * 1000 - ahora_ms);
}

/** Borra la base de la demo y sus archivos de acompañamiento (WAL, memoria compartida). */
export function borrarBaseDemo(ruta: string): void {
  for (const sufijo of ["", "-wal", "-shm", "-journal"]) rmSync(`${ruta}${sufijo}`, { force: true });
}

export interface DemoEnMarcha {
  ruta: string;
  direcciones: Record<string, string>;
  dias: number;
  /** Milisegundos hasta el reinicio diario, o `null` si está apagado. */
  reinicio_ms: number | null;
}

/**
 * Prepara la demo: base nueva, estaciones simuladas y siembra. Lanza si algo falla (sin
 * demo no hay web que enseñar: mejor que el supervisor lo vea). `salir` es para los tests.
 */
export async function prepararDemo(
  env: Entorno = process.env,
  { salir = () => process.exit(0), ahora_ms = Date.now() }: { salir?: () => void; ahora_ms?: number } = {},
): Promise<DemoEnMarcha> {
  const t0 = Date.now();
  // Se leen todas antes de tocar nada: un valor mal escrito no deja la base a medias.
  const dias = diasDemo(env);
  const puerto = puertoDemo(env);
  const reinicio = reinicioDemo(env);
  const ruta = rutaBaseDemo(env);
  const zona = zonaHoraria();
  const congelada = demoCongelada(env);

  console.log(`[setops] Modo demo: base desechable en ${ruta}, sin contraseña y de solo lectura.`);
  if (env.SETOPS_CLAVE) console.warn("[setops] Modo demo: SETOPS_CLAVE se ignora; se entra sin contraseña.");
  if (env.SETOPS_DB || env.DATABASE_URL) {
    console.log("[setops] Modo demo: SETOPS_DB y DATABASE_URL se ignoran; la base real no se abre.");
  }

  // Una conexión de un arranque anterior en este mismo proceso (`next dev`) se cierra antes.
  const g = global_ as unknown as { __setopsDb?: { close(): void } };
  try {
    g.__setopsDb?.close();
  } catch {
    // ya estaba cerrada
  }
  g.__setopsDb = undefined;
  await pararDemo();
  borrarBaseDemo(ruta);

  // Las estaciones vivas, con las mismas opciones que la siembra y su reloj en la hora local.
  const simuladores: SimuladorEnMarcha[] = [];
  global_.__setopsDemo = { simuladores, reinicio: null };
  const ahora_s = Math.floor(ahora_ms / 1000);
  const p = partesLocales(ahora_s, zona);
  for (const [i, d] of ESTACIONES_DEMOSTRACION.entries()) {
    const sim = await arrancarSimulador({
      ...opcionesSimuladorDemostracion(d),
      host: "127.0.0.1",
      puerto: puerto === 0 ? 0 : puerto + i,
      // Con un rato andado: el autoajuste de la ráfaga ya ha aprendido y la caja está nebulizando
      // dentro de la banda, con varias salidas encendidas que enseñar y sin aviso de condensación
      // (sale un par de minutos al pasar la ráfaga, como en una caja de verdad).
      calentamiento_s: 3_763,
      // Congelada (las capturas de `npm run test:visual`): sin el tic de cada segundo y sin
      // ruido en las medidas, que con semilla cambiaría según cuántas veces se le pregunte.
      reloj: !congelada,
      ...(congelada ? { aleatorio: () => 0.5 } : {}),
    });
    sim.estacion.reloj_s = p.hora * 3600 + p.minuto * 60 + p.segundo;
    sim.estacion.reloj.poner(horaDeLaWeb(ahora_ms, zona), sim.estacion.uptime_s);
    simuladores.push(sim);
  }
  const direcciones = Object.fromEntries(ESTACIONES_DEMOSTRACION.map((d, i) => [d.nombre, `127.0.0.1:${simuladores[i].puerto}`]));

  // `db()` abre la base nueva (con `rutaBaseDeDatos`, que en demo es esta) y aplica las migraciones.
  const r = sembrar(db(), { dias, direcciones });
  // La siembra va en una sola transacción: su WAL ocupa tanto como la base. Se vuelca ya.
  db().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const lecturas = r.estaciones.reduce((n, e) => n + e.lecturas, 0);
  console.log(
    `[setops] Modo demo: sembrados ${dias} días (${lecturas} lecturas) y estaciones simuladas en ` +
      `${Object.values(direcciones).join(" y ")}, en ${((Date.now() - t0) / 1000).toFixed(1)} s.`,
  );

  let reinicio_ms: number | null = null;
  if (reinicio) {
    reinicio_ms = msHastaReinicio(reinicio.hora, reinicio.minuto, zona, ahora_ms);
    const hhmm = `${String(reinicio.hora).padStart(2, "0")}:${String(reinicio.minuto).padStart(2, "0")}`;
    console.log(
      `[setops] Modo demo: se reinicia cada día a las ${hhmm} (${zona}), dentro de ${Math.round(reinicio_ms / 60_000)} min; ` +
        "el supervisor la relanza y vuelve a sembrar.",
    );
    global_.__setopsDemo.reinicio = setTimeout(() => {
      console.log("[setops] Modo demo: reinicio diario. Sale para volver a sembrar con las fechas de hoy.");
      try {
        db().close();
      } catch {
        // da igual: se borra al volver
      }
      salir();
    }, reinicio_ms);
  } else {
    console.log("[setops] Modo demo: sin reinicio diario (SETOPS_DEMO_REINICIO=no).");
  }
  return { ruta, direcciones, dias, reinicio_ms };
}

/** Para las estaciones simuladas y el temporizador del reinicio (tests y `next dev`). */
export async function pararDemo(): Promise<void> {
  const demo = global_.__setopsDemo;
  if (!demo) return;
  global_.__setopsDemo = undefined;
  if (demo.reinicio) clearTimeout(demo.reinicio);
  await Promise.all(demo.simuladores.map((s) => s.parar()));
}
