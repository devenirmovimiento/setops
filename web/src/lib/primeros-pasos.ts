// Primeros pasos de la portada: lo que hay que hacer con la web recién instalada, cada paso
// con su estado (hecho o pendiente) calculado de los datos reales y su enlace a donde se
// hace. La lista se puede descartar (para toda la web: es una instalación local) y desaparece
// sola cuando todo está hecho. `primerosPasos` es pura; `datosPrimerosPasos` lee la base y el
// entorno, sin preguntar a ninguna estación.

import type { DatabaseSync } from "node:sqlite";
import { motorAlertas } from "@/lib/alertas";
import { estadoCopias } from "@/lib/copias-programadas";
import { db as dbCompartida } from "@/lib/db";
import { leerAjusteWeb } from "@/lib/informes";
import { piezasDeEstaciones } from "@/lib/piezas-estacion";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { claveConfigurada } from "@/lib/sesion";
import { enlaceCon } from "@/lib/vista";

/** Clave de `ajustes_web` que dice que se han descartado los primeros pasos. */
export const AJUSTE_PRIMEROS_PASOS = "primeros_pasos_descartados";

export type IdPaso = "estacion" | "sensores" | "calibracion" | "cultivo" | "alertas" | "copias" | "clave";

export interface PasoPrimerUso {
  id: IdPaso;
  titulo: string;
  /** Qué falta o qué se ha hecho, en una frase. */
  detalle: string;
  hecho: boolean;
  enlace: { href: string; texto: string };
}

export interface EstacionPrimerUso {
  id: number;
  nombre: string;
  /** Ha guardado alguna lectura con humedad y CO₂ (sin SCD40, con humedad): sus sensores han respondido. */
  sensoresBien: boolean;
  /** Tiene apuntada alguna calibración del CO₂ (desde la web o en su mantenimiento), o no lleva SCD40. */
  calibrada: boolean;
  /** Declara que no lleva sensor de CO₂ (SCD40): ni se le espera su lectura ni se calibra. */
  sinCo2?: boolean;
}

export interface DatosPrimerosPasos {
  estaciones: readonly EstacionPrimerUso[];
  /** Cultivos que se han empezado alguna vez (en curso o cerrados). */
  cultivos: number;
  /** Canales de alerta configurados. */
  canales: number;
  /** Hay copias automáticas configuradas. */
  copias: boolean;
  /** La web tiene contraseña de acceso. */
  clave: boolean;
}

/** Cuántas cajas se nombran en un paso; con más, las primeras y «N más» (30 nombres no se leen). */
export const MAXIMO_NOMBRES = 4;

function nombres(estaciones: readonly EstacionPrimerUso[]): string {
  if (estaciones.length > MAXIMO_NOMBRES) {
    const primeras = estaciones.slice(0, MAXIMO_NOMBRES - 1).map((e) => `«${e.nombre}»`);
    return `${primeras.join(", ")} y ${estaciones.length - primeras.length} más`;
  }
  const n = estaciones.map((e) => `«${e.nombre}»`);
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

/** Los siete pasos, en el orden en que se hacen. */
export function primerosPasos(d: DatosPrimerosPasos): PasoPrimerUso[] {
  const hayEstaciones = d.estaciones.length > 0;
  const sinSensores = d.estaciones.filter((e) => !e.sensoresBien);
  const sinCalibrar = d.estaciones.filter((e) => !e.calibrada);
  const algunaSinCo2 = d.estaciones.some((e) => e.sinCo2);
  const ningunaConCo2 = hayEstaciones && d.estaciones.every((e) => e.sinCo2);
  return [
    {
      id: "estacion",
      titulo: "Dar de alta una estación",
      detalle: hayEstaciones
        ? d.estaciones.length === 1
          ? "Hay 1 estación dada de alta."
          : `Hay ${d.estaciones.length} estaciones dadas de alta.`
        : "Las que están en la misma red aparecen solas; si no, escribe su dirección.",
      hecho: hayEstaciones,
      enlace: { href: "/sistema#estaciones", texto: "Dar de alta" },
    },
    {
      id: "sensores",
      titulo: "Comprobar sus sensores",
      detalle: !hayEstaciones
        ? "Después del alta: en «Placa y composición» de cada estación se ve si responden el de humedad y el de CO₂."
        : sinSensores.length === 0
          ? algunaSinCo2
            ? "Los sensores de todas las estaciones han medido."
            : "Todas las estaciones han medido humedad y CO₂."
          : `Todavía sin lecturas de ${sinSensores.every((e) => e.sinCo2) ? "humedad" : "humedad y CO₂"}: ${nombres(sinSensores)}. Mira su «Placa y composición».`,
      hecho: hayEstaciones && sinSensores.length === 0,
      enlace: { href: sinSensores.length > 0 ? rutaPlaca(sinSensores[0].id) : "/estaciones", texto: "Abrir su placa y composición" },
    },
    {
      id: "calibracion",
      titulo: "Poner su altitud y calibrar el CO₂",
      detalle: !hayEstaciones
        ? "Después del alta, en la configuración de cada estación."
        : sinCalibrar.length === 0
          ? ningunaConCo2
            ? "Ninguna estación lleva sensor de CO₂: no hay nada que calibrar."
            : algunaSinCo2
              ? "Todas las estaciones con sensor de CO₂ tienen una calibración apuntada."
              : "Todas las estaciones tienen una calibración del CO₂ apuntada."
          : `Sin calibración del CO₂ apuntada: ${nombres(sinCalibrar)}. Pon antes la altitud de la caja.`,
      hecho: hayEstaciones && sinCalibrar.length === 0,
      enlace: {
        href:
          sinCalibrar.length > 0
            ? enlaceCon(rutaSeccion(sinCalibrar[0].id, "instalacion"), {}, "instalacion")
            : "/estaciones",
        texto: "Abrir los ajustes de la instalación",
      },
    },
    {
      id: "cultivo",
      titulo: "Empezar un cultivo",
      detalle:
        d.cultivos > 0
          ? "Ya hay cultivos: se siguen en el panel de inicio."
          : "El asistente pide qué cultivas, la especie, la receta y la caja.",
      hecho: d.cultivos > 0,
      enlace: { href: "/cultivos/nuevo", texto: "Empezar un cultivo" },
    },
    {
      id: "alertas",
      titulo: "Configurar un canal de alertas",
      detalle:
        d.canales > 0
          ? "Las alertas llegan también fuera de la web."
          : "Sin canal, las alertas solo se ven con la web abierta. Puede ser ntfy, Telegram o un webhook.",
      hecho: d.canales > 0,
      enlace: { href: "/sistema#alertas", texto: "Ver cómo se configura" },
    },
    {
      id: "copias",
      titulo: "Programar las copias de seguridad",
      detalle: d.copias
        ? "Se hace una copia de la base cada día."
        : "Una copia diaria de la base en una carpeta, mejor en otro disco.",
      hecho: d.copias,
      enlace: { href: "/sistema#copia", texto: "Ver cómo se programan" },
    },
    {
      id: "clave",
      titulo: "Poner contraseña de acceso",
      detalle: d.clave
        ? "La web pide contraseña."
        : "Sin ella, cualquiera que llegue a la dirección de la web entra y cambia consignas.",
      hecho: d.clave,
      enlace: { href: "/sistema#acceso", texto: "Ver cómo se pone" },
    },
  ];
}

/** Se enseña si no se ha descartado y queda algún paso por hacer. */
export function mostrarPrimerosPasos(pasos: readonly PasoPrimerUso[], descartados: boolean): boolean {
  return !descartados && pasos.some((p) => !p.hecho);
}

/** «3 de 7 hechos». */
export function textoAvance(pasos: readonly PasoPrimerUso[]): string {
  const hechos = pasos.filter((p) => p.hecho).length;
  return `${hechos} de ${pasos.length} ${hechos === 1 ? "hecho" : "hechos"}`;
}

/** Los datos de la base y del entorno. `canales` y `copias` se pueden pasar (en los tests). */
export function datosPrimerosPasos(
  estaciones: readonly { id: number; nombre: string }[],
  opciones: { db?: DatabaseSync; env?: Record<string, string | undefined>; canales?: number } = {},
): DatosPrimerosPasos {
  const db = opciones.db ?? dbCompartida();
  const env = opciones.env ?? process.env;
  const piezas = piezasDeEstaciones(estaciones.map((e) => e.id), db);
  // De todas las cajas de una vez. A la que no lleva SCD40 solo se le busca una lectura con
  // humedad: nunca tendrá una con CO₂, y buscarla recorrería todo su histórico.
  const filas = db
    .prepare(
      `SELECT value ->> 0 AS id,
              CASE WHEN value ->> 1
                THEN EXISTS (SELECT 1 FROM lecturas WHERE estacion_id = value ->> 0 AND humedad_pct IS NOT NULL AND co2_ppm IS NOT NULL)
                ELSE EXISTS (SELECT 1 FROM lecturas WHERE estacion_id = value ->> 0 AND humedad_pct IS NOT NULL)
              END AS medida,
              EXISTS (SELECT 1 FROM mantenimientos WHERE estacion_id = value ->> 0 AND tipo = 'calibracion_co2')
                OR EXISTS (SELECT 1 FROM eventos WHERE estacion_id = value ->> 0 AND tipo = 'calibracion_co2' AND gravedad = 'info') AS calibrada
         FROM json_each(?)`,
    )
    .all(JSON.stringify(estaciones.map((e) => [e.id, piezas.get(e.id)!.co2 ? 1 : 0]))) as { id: number; medida: number; calibrada: number }[];
  const deCaja = new Map(filas.map((f) => [Number(f.id), f]));
  const cultivos = db.prepare("SELECT COUNT(*) AS n FROM cultivos").get() as { n: number };
  return {
    estaciones: estaciones.map((e) => {
      const { co2 } = piezas.get(e.id)!;
      const f = deCaja.get(e.id)!;
      return {
        id: e.id,
        nombre: e.nombre,
        sensoresBien: Number(f.medida) === 1,
        calibrada: !co2 || Number(f.calibrada) === 1,
        ...(co2 ? {} : { sinCo2: true }),
      };
    }),
    cultivos: Number(cultivos.n),
    canales: opciones.canales ?? motorAlertas().canales().length,
    copias: estadoCopias(env).configuradas,
    clave: claveConfigurada(env) !== null,
  };
}

/** Si se han descartado los primeros pasos. */
export function primerosPasosDescartados(db: DatabaseSync = dbCompartida()): boolean {
  return leerAjusteWeb(AJUSTE_PRIMEROS_PASOS, db) === "1";
}

/** Descarta (o vuelve a enseñar, con `false`) los primeros pasos. */
export function descartarPrimerosPasos(descartar = true, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  if (!descartar) {
    db.prepare("DELETE FROM ajustes_web WHERE clave = ?").run(AJUSTE_PRIMEROS_PASOS);
    return;
  }
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, '1', ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_PRIMEROS_PASOS, ahora_s);
}
