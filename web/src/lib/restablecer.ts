// Restablecer la instalación (`/sistema/restablecer`): borrar de una vez, por partes, lo que
// guarda la web, para empezar de nuevo tras un tiempo de pruebas. No toca las cajas: siguen
// con sus consignas y su control, y lo que ellas guardan no cambia.
//
// Antes de borrar se guarda, si no se dice lo contrario, una copia de la base junto a ella; si
// la copia falla no se borra nada. Todo se borra en una transacción.

import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { AJUSTE_PRECIO_KWH, olvidarActividadEnCache } from "./actividad-datos";
import { carpetaCamara, limpiarArchivos } from "./capturas";
import { olvidarConsignaAnteriorEnCache } from "./consigna-anterior";
import { PATRON_COPIA_RESTABLECER, carpetaCopiasRestablecer, nombreCopiaRestablecer, volcarBase } from "./copia";
import { comprobarIntegridad, type CopiaEnDisco } from "./copias-programadas";
import { db as dbCompartida } from "./db";
import { recalcularTodoElEquipo } from "./equipo";
import { ignorarEstaciones } from "./estaciones-ignoradas";
import { AJUSTE_DIRECCION_QR } from "./etiquetas";
import { olvidarEstresEnCache } from "./estres-cultivo";
import { olvidarHistoricoEnCache } from "./historico";
import { olvidarPeriodoHistoricoEnCache } from "./periodo-historico";
import { AJUSTE_PRIMEROS_PASOS } from "./primeros-pasos";
import { recolector } from "./recolector";
import { ponerHistoricoDesde } from "./relleno-historial";
import { AJUSTE_HORA_RESUMEN } from "./resumen-tareas";
import { anotarSucesoWeb } from "./sucesos-web";
import { zonaHoraria } from "./zona-horaria";
import { olvidarEncaje } from "./encaje-cajas";
import { olvidarTiempoEnRango } from "./tiempo-en-rango-datos";

export type IdParte = "historico" | "capturas" | "cultivos" | "mantenimientos" | "inventario" | "propios" | "ajustes" | "estaciones";

interface Cuenta {
  /** Lo que se cuenta, con `n` filas. */
  sql: string;
  uno: string;
  varios: string;
}

export interface Parte {
  id: IdParte;
  titulo: string;
  /** Lo que se va con ella. */
  detalle: string;
  /** Marcada al entrar: lo normal al acabar unas pruebas y seguir con las mismas cajas. */
  marcada: boolean;
  /** Partes que se borran por fuerza con ella. */
  incluye?: readonly IdParte[];
  /** Tablas que se vacían (lo que cuelga de ellas cae en cascada). */
  tablas: readonly string[];
  cuentas: readonly Cuenta[];
}

const contar = (tabla: string, uno: string, varios: string): Cuenta => ({ sql: `SELECT COUNT(*) AS n FROM ${tabla}`, uno, varios });

/** Los ajustes que ha puesto la persona; los demás de `ajustes_web` son apuntes internos. */
const AJUSTES_PROPIOS = [AJUSTE_DIRECCION_QR, AJUSTE_HORA_RESUMEN, AJUSTE_PRECIO_KWH, AJUSTE_PRIMEROS_PASOS];

export const PARTES: readonly Parte[] = [
  {
    id: "historico",
    titulo: "Histórico de las cajas",
    detalle: "Las medidas, las gráficas, los eventos, las alertas y la actividad.",
    marcada: true,
    tablas: ["lecturas", "lecturas_hora", "actividad_salidas", "actividad_salidas_hora", "micelio_hora", "eventos", "alertas", "sucesos_web", "errores_web", "regla_disparos", "regla_estados"],
    cuentas: [contar("lecturas", "lectura", "lecturas"), contar("lecturas_hora", "hora resumida", "horas resumidas"), contar("eventos", "evento", "eventos"), contar("alertas", "alerta", "alertas")],
  },
  {
    id: "capturas",
    titulo: "Fotos automáticas y timelapses",
    detalle: "Lo que ha hecho sola la cámara de cada caja. Sus archivos no van en la copia de la base.",
    marcada: true,
    tablas: ["capturas", "timelapses"],
    cuentas: [contar("capturas", "foto", "fotos"), contar("timelapses", "timelapse", "timelapses")],
  },
  {
    id: "cultivos",
    titulo: "Cultivos y tareas",
    detalle: "Los cultivos en marcha y cerrados, con su diario, sus fotos, sus cosechas, sus timelapses, sus reglas y sus cambios de fase, y todas las tareas.",
    marcada: true,
    tablas: ["cultivos", "tareas"],
    cuentas: [contar("cultivos", "cultivo", "cultivos"), contar("anotaciones", "anotación", "anotaciones"), contar("fotos", "foto", "fotos"), contar("tareas", "tarea", "tareas")],
  },
  {
    id: "mantenimientos",
    titulo: "Mantenimientos hechos",
    detalle: "Cuándo se rellenó el depósito, se cambió un filtro o se calibró un sensor. Los avisos vuelven a contar desde cero.",
    marcada: true,
    tablas: ["mantenimientos"],
    cuentas: [contar("mantenimientos", "mantenimiento", "mantenimientos")],
  },
  {
    id: "inventario",
    titulo: "Inventario",
    detalle: "Los insumos, sus existencias y sus movimientos, y lo que cada receta dice que gasta. Las piezas montadas en las cajas se vuelven a apuntar solas.",
    marcada: false,
    tablas: ["insumos"],
    cuentas: [contar("insumos", "insumo", "insumos"), contar("movimientos_insumo", "movimiento", "movimientos")],
  },
  {
    id: "propios",
    titulo: "Recetas, perfiles, especies y reglas propias",
    detalle: "Lo que has creado tú, y las gráficas guardadas. Lo que trae setops se queda.",
    marcada: false,
    incluye: ["cultivos"],
    tablas: ["recetas", "perfiles", "especies", "reglas", "graficas_guardadas"],
    cuentas: [contar("recetas", "receta", "recetas"), contar("perfiles", "perfil", "perfiles"), contar("especies", "especie", "especies"), contar("reglas", "regla", "reglas")],
  },
  {
    id: "ajustes",
    titulo: "Zonas y ajustes de la web",
    detalle: "Las zonas, el precio del kWh, la dirección de los QR y la hora del resumen de la mañana.",
    marcada: false,
    tablas: ["zonas"],
    cuentas: [contar("zonas", "zona", "zonas")],
  },
  {
    id: "estaciones",
    titulo: "Conexión con las cajas",
    detalle: "Quita las cajas de la web, con su composición, su cámara y sus contraseñas guardadas. Siguen funcionando solas, y no vuelven hasta que las des de alta.",
    marcada: false,
    incluye: ["historico", "capturas", "cultivos", "mantenimientos"],
    tablas: ["estaciones"],
    cuentas: [contar("estaciones", "caja", "cajas")],
  },
];

/** Las partes pedidas y las que van con ellas, en el orden de `PARTES`. Lo desconocido se ignora. */
export function partesConIncluidas(pedidas: readonly string[]): Parte[] {
  const ids = new Set<string>(pedidas);
  for (const p of PARTES) if (ids.has(p.id)) p.incluye?.forEach((i) => ids.add(i));
  return PARTES.filter((p) => ids.has(p.id));
}

/** «1.234 lecturas, 12 eventos», o «nada guardado». */
export function textoCuentas(parte: Parte, db: DatabaseSync = dbCompartida()): string {
  const textos = parte.cuentas.flatMap((c) => {
    const n = Number((db.prepare(c.sql).get() as { n: number }).n);
    return n === 0 ? [] : [`${n.toLocaleString("es-ES")} ${n === 1 ? c.uno : c.varios}`];
  });
  return textos.length === 0 ? "nada guardado" : textos.join(", ");
}

export interface OpcionesRestablecer {
  /** Guardar antes una copia de la base. Por defecto, sí. */
  copia?: boolean;
  db?: DatabaseSync;
  carpetaCopias?: string;
  carpetaFotos?: string;
  ahora_ms?: number;
}

export interface ResultadoRestablecer {
  partes: Parte[];
  /** Nombre de la copia guardada, o `null` si no se pidió. */
  copia: string | null;
}

/** Guarda la copia y comprueba que se puede leer; si algo falla, no deja el archivo a medias. */
function guardarCopia(db: DatabaseSync, carpeta: string, ahora_ms: number): string {
  const nombre = nombreCopiaRestablecer(ahora_ms / 1000, zonaHoraria());
  const ruta = path.join(carpeta, nombre);
  if (existsSync(ruta)) throw new Error(`Ya hay una copia «${nombre}».`);
  try {
    volcarBase(db, ruta);
    comprobarIntegridad(ruta);
  } catch (e) {
    rmSync(ruta, { force: true });
    throw e;
  }
  return nombre;
}

/** Borra las partes pedidas (y las que incluyen). Lanza, sin haber borrado nada, si falla la copia o el borrado. */
export function restablecer(pedidas: readonly string[], o: OpcionesRestablecer = {}): ResultadoRestablecer {
  const partes = partesConIncluidas(pedidas);
  if (partes.length === 0) throw new Error("No se ha elegido nada que borrar.");
  const db = o.db ?? dbCompartida();
  const ahora_ms = o.ahora_ms ?? Date.now();
  const ahora_s = Math.floor(ahora_ms / 1000);
  const copia = o.copia === false ? null : guardarCopia(db, o.carpetaCopias ?? carpetaCopiasRestablecer(), ahora_ms);
  const hay = (id: IdParte) => partes.some((p) => p.id === id);

  db.exec("BEGIN IMMEDIATE");
  try {
    if (hay("estaciones")) {
      const macs = (db.prepare("SELECT mac FROM estaciones").all() as { mac: string }[]).map((f) => f.mac);
      ignorarEstaciones(macs, db);
    }
    if (hay("ajustes")) {
      const borrar = db.prepare("DELETE FROM ajustes_web WHERE clave = ?");
      for (const clave of AJUSTES_PROPIOS) borrar.run(clave);
    }
    for (const parte of partes) for (const tabla of parte.tablas) db.exec(`DELETE FROM ${tabla}`);
    // Las piezas que lleva montadas cada caja vuelven al inventario, con sus repuestos a cero.
    if (hay("inventario")) recalcularTodoElEquipo(ahora_s, db);
    // Cada caja guarda sus últimas 24 h: sin esto, el relleno del histórico las traería de vuelta.
    if (hay("historico")) ponerHistoricoDesde(ahora_s, db);
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ya no había transacción */
    }
    throw e;
  }

  olvidarHistoricoEnCache();
  olvidarPeriodoHistoricoEnCache();
  olvidarConsignaAnteriorEnCache();
  olvidarActividadEnCache();
  olvidarTiempoEnRango(db);
  olvidarEncaje(db);
  olvidarEstresEnCache();
  recolector().olvidarLoVisto();
  // Los de menos de una hora caen en la limpieza periódica (src/lib/capturas.ts).
  if (hay("capturas") || hay("cultivos")) limpiarArchivos({ db, carpeta: o.carpetaFotos ?? carpetaCamara(), ahora_ms });
  try {
    // Lo borrado sigue ocupando el archivo hasta compactarlo.
    db.exec("VACUUM");
  } catch (e) {
    console.warn(`[setops] Restablecida, pero no se ha podido compactar la base: ${(e as Error).message}`);
  }
  anotarSucesoWeb(
    { tipo: "restablecida", gravedad: "aviso", mensaje: `Instalación restablecida: borrado ${partes.map((p) => `«${p.titulo}»`).join(", ")}`, datos: { partes: partes.map((p) => p.id), copia } },
    ahora_s,
    db,
  );
  return { partes, copia };
}

/** Las copias hechas antes de restablecer, de la más nueva a la más antigua. */
export function copiasRestablecer(carpeta: string = carpetaCopiasRestablecer()): CopiaEnDisco[] {
  let nombres: string[];
  try {
    nombres = readdirSync(carpeta).filter((n) => PATRON_COPIA_RESTABLECER.test(n));
  } catch {
    return [];
  }
  return nombres
    .sort()
    .reverse()
    .map((nombre) => {
      const st = statSync(path.join(carpeta, nombre));
      return { nombre, tamano: st.size, mtime_s: st.mtimeMs / 1000 };
    });
}

/** Borra una de esas copias. `false` si el nombre no es de una de ellas. */
export function borrarCopiaRestablecer(nombre: string, carpeta: string = carpetaCopiasRestablecer()): boolean {
  if (!PATRON_COPIA_RESTABLECER.test(nombre) || !existsSync(path.join(carpeta, nombre))) return false;
  rmSync(path.join(carpeta, nombre));
  return true;
}
