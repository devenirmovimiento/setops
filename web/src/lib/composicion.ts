// Composición de cada estación en la base de la web (migración 38): qué pieza del catálogo
// (src/lib/componentes/catalogo.ts) hay en cada salida o sensor, con su modelo y sus notas,
// y el historial de cambios. Lo que decide el control (función, conmutador, polaridad, pin)
// lo guarda la placa (`GET /api/composicion`): aquí solo se apunta, para el historial, junto
// con lo que la placa no sabe.
//
// Una «foto» es lo que se sabe de cada elemento (salida, sensor o bus I²C) en un momento, en
// pares planos; dos fotos se comparan elemento a elemento y cada elemento que cambia es una
// fila de `composicion_cambios`. La última foto vista de cada estación queda en
// `composicion_vista`, para notar los cambios que no pasan por la web (el portal de la placa,
// otro firmware).

import type { DatabaseSync } from "node:sqlite";
import { MODELO_CLIMA_DE_FABRICA, NOMBRES_SITIO_CLIMA, esSitioClima, nombreModelo } from "./api-estacion/modelos-sensor";
import { NOMBRES_CONMUTADOR, llevaScd40, type ModeloComposicion } from "./api-estacion/composicion";
import { IDS_SONDAS_SUELO } from "./api-estacion/suelo";
import { NOMBRES_FUNCION, nombreSalida, nombreSondaSuelo, type FuncionConocida } from "./api-estacion/tipos";
import { piezaCatalogo } from "./componentes/catalogo";
import { db as dbCompartida } from "./db";
import { anotarEvento } from "./eventos";

export const ROLES_PIEZA = ["carga", "conmutador", "sensor"] as const;
export type RolPieza = (typeof ROLES_PIEZA)[number];

export const ELEMENTO_I2C = "i2c";
/** El SCD40 en una foto: solo está cuando la caja se ha declarado sin él (`fotoDe`). */
export const ELEMENTO_SCD40 = "scd40";
/** El sensor de temperatura y humedad en una foto: solo dice su modelo si no es el de fábrica. */
export const ELEMENTO_CLIMA = "sht45";
/** El segundo sensor de temperatura y humedad en una foto: solo está si la caja lo lleva. */
export const ELEMENTO_CLIMA_2 = "clima_2";

/** Lo que la web guarda de una pieza montada. */
export interface PiezaMontada {
  elemento: string;
  rol: RolPieza;
  /** Id del catálogo; `null` si solo hay modelo o notas. */
  pieza: string | null;
  modelo: string | null;
  notas: string | null;
  actualizada_en: number;
}

const LARGO_MAXIMO_MODELO = 120;
const LARGO_MAXIMO_NOTAS = 1000;

function ahora(): number {
  return Math.floor(Date.now() / 1000);
}

/** Las piezas montadas de una estación, por elemento y rol. */
export function leerPiezas(estacionId: number, db: DatabaseSync = dbCompartida()): PiezaMontada[] {
  return db
    .prepare(
      `SELECT elemento, rol, pieza, modelo, notas, actualizada_en FROM composicion_piezas
       WHERE estacion_id = ? ORDER BY elemento, rol`,
    )
    .all(estacionId)
    // node:sqlite da filas sin prototipo, y Next no deja pasarlas a un componente cliente
    // («Only plain objects… null prototypes are not supported»): se copian a objetos normales.
    .map((fila) => ({ ...fila }) as unknown as PiezaMontada);
}

/** Las piezas de una estación, `elemento → rol → pieza`. */
export function piezasPorElemento(piezas: readonly PiezaMontada[]): Map<string, Partial<Record<RolPieza, PiezaMontada>>> {
  const mapa = new Map<string, Partial<Record<RolPieza, PiezaMontada>>>();
  for (const p of piezas) mapa.set(p.elemento, { ...mapa.get(p.elemento), [p.rol]: p });
  return mapa;
}

function limpio(v: string | null | undefined, largo: number): string | null {
  const t = (v ?? "").trim().slice(0, largo);
  return t === "" ? null : t;
}

/**
 * Guarda (o borra, si no queda nada) la pieza de un elemento con un rol. Devuelve si ha
 * cambiado algo. Una pieza que no es del catálogo no se guarda.
 */
export function guardarPieza(
  estacionId: number,
  datos: { elemento: string; rol: RolPieza; pieza?: string | null; modelo?: string | null; notas?: string | null },
  ts_s: number = ahora(),
  db: DatabaseSync = dbCompartida(),
): boolean {
  const pieza = limpio(datos.pieza, 64);
  if (pieza !== null && !piezaCatalogo(pieza)) throw new Error(`«${pieza}» no es una pieza del catálogo`);
  const modelo = limpio(datos.modelo, LARGO_MAXIMO_MODELO);
  const notas = limpio(datos.notas, LARGO_MAXIMO_NOTAS);
  const antes = db
    .prepare("SELECT pieza, modelo, notas FROM composicion_piezas WHERE estacion_id = ? AND elemento = ? AND rol = ?")
    .get(estacionId, datos.elemento, datos.rol) as { pieza: string | null; modelo: string | null; notas: string | null } | undefined;
  if (antes && antes.pieza === pieza && antes.modelo === modelo && antes.notas === notas) return false;
  if (pieza === null && modelo === null && notas === null) {
    if (!antes) return false;
    db.prepare("DELETE FROM composicion_piezas WHERE estacion_id = ? AND elemento = ? AND rol = ?").run(
      estacionId,
      datos.elemento,
      datos.rol,
    );
    return true;
  }
  db.prepare(
    `INSERT INTO composicion_piezas (estacion_id, elemento, rol, pieza, modelo, notas, actualizada_en)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, elemento, rol) DO UPDATE SET
       pieza = excluded.pieza, modelo = excluded.modelo, notas = excluded.notas, actualizada_en = excluded.actualizada_en`,
  ).run(estacionId, datos.elemento, datos.rol, pieza, modelo, notas, Math.floor(ts_s));
  return true;
}

/** Borra las piezas de un elemento (una salida añadida que se quita). */
export function borrarPiezasDe(estacionId: number, elemento: string, db: DatabaseSync = dbCompartida()): void {
  db.prepare("DELETE FROM composicion_piezas WHERE estacion_id = ? AND elemento = ?").run(estacionId, elemento);
}

// ------------------------------------------------------------------------------- fotos

/** Lo que se sabe de un elemento, en pares planos (para guardarlo y compararlo). */
export type FotoElemento = Record<string, string | number | boolean | null>;
/** Lo que se sabe de cada elemento de una estación, por su id. */
export type Foto = Record<string, FotoElemento>;

/**
 * La foto de una composición: cada salida con su función, conmutador, polaridad, pines y si
 * está instalada; el flotador, la sonda y el bus con sus pines; y las piezas que la web sabe
 * de cada uno (sin las notas, que no son un cambio de la composición).
 */
export function fotoDe(modelo: ModeloComposicion | null, piezas: readonly PiezaMontada[] = []): Foto {
  const foto: Foto = {};
  if (modelo) {
    for (const s of modelo.salidas) {
      foto[s.id] = {
        funcion: s.funcion,
        conmutador: s.conmutador,
        activo_bajo: s.activoBajo,
        pin: s.pin,
        pin_pulso: s.pinPulso,
        instalada: s.instalada,
      };
    }
    foto.deposito = { pin: modelo.deposito };
    foto.sustrato = { pin: modelo.sustrato };
    foto[ELEMENTO_I2C] = { sda: modelo.sda, scl: modelo.scl };
    // El SCD40 solo sale en la foto cuando la caja se declara sin él: así una estación que
    // estrena el firmware 0.31.0 con su sensor no apunta un cambio que nadie ha hecho.
    // Las sondas de humedad del suelo, igual: solo las que lleva.
    for (const id of IDS_SONDAS_SUELO) {
      const pin = modelo.suelo?.[id] ?? null;
      if (pin !== null) foto[id] = { pin };
    }
    // Y el flotador de la bandeja del riego.
    if (typeof modelo.bandeja === "number") foto.bandeja = { pin: modelo.bandeja };
    // El modelo del sensor de temperatura y humedad, igual: solo si no es un SHT45.
    if (modelo.modeloClima && modelo.modeloClima !== MODELO_CLIMA_DE_FABRICA) foto[ELEMENTO_CLIMA] = { modelo: modelo.modeloClima };
    // Y el segundo sensor de clima, solo si la caja lo lleva.
    if (modelo.clima2?.instalado) foto[ELEMENTO_CLIMA_2] = { modelo: modelo.clima2.modelo, sitio: modelo.clima2.sitio };
    if (!llevaScd40(modelo)) foto[ELEMENTO_SCD40] = { instalado: false };
  }
  for (const p of piezas) {
    const f = (foto[p.elemento] ??= {});
    if (p.pieza !== null) f[`pieza_${p.rol}`] = p.pieza;
    if (p.modelo !== null) f[`modelo_${p.rol}`] = p.modelo;
  }
  return foto;
}

/** Un elemento que cambia entre dos fotos: `null` si no estaba o ya no está. */
export interface Diferencia {
  elemento: string;
  antes: FotoElemento | null;
  despues: FotoElemento | null;
}

function mismoElemento(a: FotoElemento | undefined, b: FotoElemento | undefined): boolean {
  if (!a || !b) return a === b;
  const claves = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...claves].every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/** Los elementos que cambian de `antes` a `despues`, en el orden de `despues` y luego los quitados. */
export function diferencias(antes: Foto, despues: Foto): Diferencia[] {
  const ids = [...Object.keys(despues), ...Object.keys(antes).filter((id) => !(id in despues))];
  return ids
    .filter((id) => !mismoElemento(antes[id], despues[id]))
    .map((id) => ({ elemento: id, antes: antes[id] ?? null, despues: despues[id] ?? null }));
}

/** Nombre para la persona de un elemento. */
export function nombreElemento(elemento: string): string {
  switch (elemento) {
    case "sht45":
      return "SHT45";
    case "scd40":
      return "SCD40";
    case ELEMENTO_CLIMA_2:
      return "Segundo sensor de temperatura y humedad";
    case "deposito":
      return "Flotador del depósito";
    case "sustrato":
      return "Sonda del sustrato";
    case "suelo_1":
    case "suelo_2":
      return nombreSondaSuelo(elemento);
    case "bandeja":
      return "Flotador de la bandeja del riego";
    case ELEMENTO_I2C:
      return "Bus I²C";
    default:
      return nombreSalida(elemento);
  }
}

const ETIQUETAS: Record<string, string> = {
  funcion: "función",
  conmutador: "conmutador",
  activo_bajo: "polaridad",
  pin: "GPIO",
  pin_pulso: "GPIO del pulso",
  instalada: "instalada",
  sda: "SDA",
  scl: "SCL",
  pieza_carga: "carga",
  pieza_conmutador: "pieza del conmutador",
  pieza_sensor: "sensor",
  modelo_carga: "modelo de la carga",
  modelo_conmutador: "modelo del conmutador",
  modelo_sensor: "modelo del sensor",
  modelo: "modelo",
};

/** Un valor de una foto, para la persona. */
function textoValor(clave: string, v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return clave === "pin_pulso" ? "sin pulso" : "—";
  if (clave === "activo_bajo") return v ? "activa a nivel bajo" : "activa a nivel alto";
  if (clave === "instalada") return v ? "sí" : "no";
  if (clave === "conmutador") return NOMBRES_CONMUTADOR[v as keyof typeof NOMBRES_CONMUTADOR] ?? String(v);
  if (clave === "funcion") return NOMBRES_FUNCION[v as FuncionConocida] ?? String(v);
  if (clave.startsWith("pieza_")) return piezaCatalogo(String(v))?.nombre ?? String(v);
  return String(v);
}

/** Un elemento entero, en una frase corta: «humedad, GPIO 13, relé». */
function resumenElemento(f: FotoElemento): string {
  const partes: string[] = [];
  if (f.pieza_carga) partes.push(textoValor("pieza_carga", f.pieza_carga));
  else if (f.funcion) partes.push(textoValor("funcion", f.funcion));
  if (f.pin !== undefined && f.pin !== null) partes.push(`GPIO ${f.pin}`);
  if (f.conmutador) partes.push(textoValor("conmutador", f.conmutador));
  if (f.pieza_sensor) partes.push(textoValor("pieza_sensor", f.pieza_sensor));
  return partes.join(", ");
}

/** Lo que cambia de un elemento, en una frase: «Atomizador C: GPIO 13 → 14». */
export function describirDiferencia(d: Diferencia): string {
  const nombre = nombreElemento(d.elemento);
  // El SCD40 solo está en la foto mientras falta: aparecer es quitarlo y desaparecer, ponerlo.
  if (d.elemento === ELEMENTO_SCD40 && d.despues?.instalado === false && !d.antes) return `${nombre}: la caja ya no lo lleva`;
  if (d.elemento === ELEMENTO_SCD40 && d.antes?.instalado === false && !d.despues) return `${nombre}: la caja vuelve a llevarlo`;
  // El modelo del sensor de temperatura y humedad: sin él en la foto, es el de fábrica.
  if (d.elemento === ELEMENTO_CLIMA && (d.antes?.modelo ?? null) !== (d.despues?.modelo ?? null)) {
    const modelo = (f: FotoElemento | null) => nombreModelo(typeof f?.modelo === "string" ? f.modelo : null, "sht45");
    return `Sensor de temperatura y humedad: ${modelo(d.antes)} → ${modelo(d.despues)}`;
  }
  if (d.elemento === ELEMENTO_CLIMA_2) {
    const texto = (f: FotoElemento) =>
      `${String(f.modelo ?? "").toUpperCase()}, ${esSitioClima(f.sitio) ? NOMBRES_SITIO_CLIMA[f.sitio].toLowerCase() : String(f.sitio ?? "—")}`;
    if (!d.antes && d.despues) return `${nombre}: añadido (${texto(d.despues)})`;
    if (d.antes && !d.despues) return `${nombre}: la caja ya no lo lleva`;
    if (d.antes && d.despues) return `${nombre}: ${texto(d.antes)} → ${texto(d.despues)}`;
  }
  if (!d.antes && d.despues) return `${nombre}: añadida (${resumenElemento(d.despues)})`;
  if (d.antes && !d.despues) return `${nombre}: quitada`;
  const a = d.antes ?? {};
  const b = d.despues ?? {};
  const claves = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a[k] ?? null) !== (b[k] ?? null));
  return `${nombre}: ${claves.map((k) => `${ETIQUETAS[k] ?? k} ${textoValor(k, a[k])} → ${textoValor(k, b[k])}`).join("; ")}`;
}

// --------------------------------------------------------------------- historial de cambios

export type OrigenCambio = "web" | "estacion";

export interface CambioRegistrado {
  id: number;
  ts: number;
  elemento: string;
  antes: FotoElemento | null;
  despues: FotoElemento | null;
  origen: OrigenCambio;
  probado_en: number | null;
}

/**
 * Apunta un cambio por elemento y un evento en la estación que los resume. Con origen
 * `estacion`, el evento es un aviso: la composición ha cambiado sin pasar por la web.
 * Devuelve los ids de los cambios apuntados.
 */
export function registrarCambios(
  estacionId: number,
  difs: readonly Diferencia[],
  origen: OrigenCambio,
  ts_s: number = ahora(),
  db: DatabaseSync = dbCompartida(),
): number[] {
  if (difs.length === 0) return [];
  const insertar = db.prepare(
    `INSERT INTO composicion_cambios (estacion_id, ts, elemento, antes, despues, origen)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const ids = difs.map((d) =>
    Number(
      insertar.run(
        estacionId,
        Math.floor(ts_s),
        d.elemento,
        d.antes ? JSON.stringify(d.antes) : null,
        d.despues ? JSON.stringify(d.despues) : null,
        origen,
      ).lastInsertRowid,
    ),
  );
  const frases = difs.map(describirDiferencia);
  anotarEvento(
    estacionId,
    {
      tipo: "composicion",
      gravedad: origen === "web" ? "info" : "aviso",
      mensaje:
        origen === "web"
          ? `Composición cambiada desde la web: ${frases.join(" · ")}`
          : `La composición de la placa ha cambiado sin pasar por la web: ${frases.join(" · ")}`,
      datos: { origen, elementos: difs.map((d) => d.elemento) },
    },
    ts_s,
    db,
  );
  return ids;
}

/** Los últimos cambios de la composición de una estación, del más nuevo al más viejo. */
export function listarCambios(estacionId: number, limite = 50, db: DatabaseSync = dbCompartida()): CambioRegistrado[] {
  const filas = db
    .prepare(
      `SELECT id, ts, elemento, antes, despues, origen, probado_en FROM composicion_cambios
       WHERE estacion_id = ? ORDER BY ts DESC, id DESC LIMIT ?`,
    )
    .all(estacionId, limite) as { id: number; ts: number; elemento: string; antes: string | null; despues: string | null; origen: OrigenCambio; probado_en: number | null }[];
  return filas.map((f) => ({
    ...f,
    antes: f.antes ? (JSON.parse(f.antes) as FotoElemento) : null,
    despues: f.despues ? (JSON.parse(f.despues) as FotoElemento) : null,
  }));
}

/**
 * Marca como probados los cambios de una salida que aún no lo estaban (tras una prueba de
 * salida que la estación ha aceptado). Devuelve cuántos.
 */
export function marcarProbado(estacionId: number, elemento: string, ts_s: number = ahora(), db: DatabaseSync = dbCompartida()): number {
  const r = db
    .prepare(
      `UPDATE composicion_cambios SET probado_en = ?
       WHERE estacion_id = ? AND elemento = ? AND probado_en IS NULL AND despues IS NOT NULL`,
    )
    .run(Math.floor(ts_s), estacionId, elemento);
  return Number(r.changes);
}

/** Las salidas con un cambio aún sin probar, por su id. */
export function salidasSinProbar(estacionId: number, db: DatabaseSync = dbCompartida()): string[] {
  return (
    db
      .prepare(
        `SELECT DISTINCT elemento FROM composicion_cambios
         WHERE estacion_id = ? AND probado_en IS NULL AND despues IS NOT NULL AND despues LIKE '%"funcion"%'`,
      )
      .all(estacionId) as { elemento: string }[]
  ).map((f) => f.elemento);
}

// ------------------------------------------------------------------- lo visto en la placa

/** La última composición que la web vio en una estación y cuándo (s Unix). */
export interface ComposicionVista {
  foto: Foto;
  ts: number;
}

/** La última composición vista de una estación, con su fecha; `null` si nunca se ha visto. */
export function composicionVista(estacionId: number, db: DatabaseSync = dbCompartida()): ComposicionVista | null {
  const fila = db.prepare("SELECT foto, ts FROM composicion_vista WHERE estacion_id = ?").get(estacionId) as
    | { foto: string; ts: number }
    | undefined;
  return fila ? { foto: JSON.parse(fila.foto) as Foto, ts: Number(fila.ts) } : null;
}

/** La última foto vista de una estación; `null` si nunca se ha visto. */
export function fotoVista(estacionId: number, db: DatabaseSync = dbCompartida()): Foto | null {
  return composicionVista(estacionId, db)?.foto ?? null;
}

/** `fotoVista` de varias estaciones con una sola consulta: por id; la que nunca se ha visto no está en el mapa. */
export function fotosVistas(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, Foto> {
  if (estacionIds.length === 0) return new Map();
  const filas = db
    .prepare("SELECT estacion_id, foto FROM composicion_vista WHERE estacion_id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify(estacionIds)) as { estacion_id: number; foto: string }[];
  return new Map(filas.map((f) => [Number(f.estacion_id), JSON.parse(f.foto) as Foto]));
}

export function guardarFotoVista(estacionId: number, foto: Foto, ts_s: number = ahora(), db: DatabaseSync = dbCompartida()): void {
  db.prepare(
    `INSERT INTO composicion_vista (estacion_id, foto, ts) VALUES (?, ?, ?)
     ON CONFLICT (estacion_id) DO UPDATE SET foto = excluded.foto, ts = excluded.ts`,
  ).run(estacionId, JSON.stringify(foto), Math.floor(ts_s));
}

/**
 * Compara lo que dice la placa ahora con lo último visto: la primera vez solo lo apunta; si
 * ha cambiado sin pasar por la web, lo registra con origen `estacion`. Sin cambios, solo pone
 * al día su fecha (`ts`): es la que se enseña cuando la placa deja de responder («lo último que
 * la web vio, el …»). Devuelve los cambios encontrados.
 */
export function sincronizarConPlaca(
  estacionId: number,
  modelo: ModeloComposicion,
  ts_s: number = ahora(),
  db: DatabaseSync = dbCompartida(),
): Diferencia[] {
  const actual = fotoDe(modelo, leerPiezas(estacionId, db));
  const vista = fotoVista(estacionId, db);
  const difs = vista ? diferencias(vista, actual) : [];
  if (difs.length > 0) registrarCambios(estacionId, difs, "estacion", ts_s, db);
  if (!vista || difs.length > 0) guardarFotoVista(estacionId, actual, ts_s, db);
  else db.prepare("UPDATE composicion_vista SET ts = ? WHERE estacion_id = ?").run(Math.floor(ts_s), estacionId);
  return difs;
}

/**
 * Apunta un cambio hecho desde la web: compara la foto de antes con la de después (lo que
 * respondió la placa y las piezas ya guardadas), registra cada elemento que cambia con origen
 * `web`, deja la foto como vista y devuelve las diferencias.
 */
export function registrarCambioWeb(
  estacionId: number,
  antes: Foto,
  despues: Foto,
  ts_s: number = ahora(),
  db: DatabaseSync = dbCompartida(),
): Diferencia[] {
  const difs = diferencias(antes, despues);
  registrarCambios(estacionId, difs, "web", ts_s, db);
  guardarFotoVista(estacionId, despues, ts_s, db);
  return difs;
}
