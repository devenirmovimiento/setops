// API de lectura de la web para integraciones (docs/api-web.md): `GET /api/v1/estaciones`,
// `GET /api/v1/estaciones/<id>`, `GET /api/v1/estaciones/<id>/historico`, `GET /api/v1/tareas`,
// `GET /api/v1/cultivos`, `GET /api/v1/cultivos/<id>/medidas`, `GET /api/v1/alertas` y `GET /api/v1/resumen` (las métricas de
// Prometheus, en metricas.ts). Solo lee: el
// estado en vivo sale de la memoria del recolector (src/lib/recolector.ts) y lo demás de
// SQLite, así que una integración que pregunte cada pocos segundos no añade ni una
// petición a las estaciones. El acceso (token y sesión) está en api-v1-acceso.ts.

import { IDS_SONDAS_AGUA, type IdSondaAgua } from "./api-estacion/agua";
import { IDS_SONDAS_SUELO, type IdSondaSuelo } from "./api-estacion/suelo";
import type { DatabaseSync } from "node:sqlite";
import { alertasActivas, estaPospuesta, type Alerta } from "./alertas";
import { CODIGO_SIN_EFECTO, co2Bloqueado, riegoBloqueado, type Consignas, type EstadoActuador, type EstadoEstacion } from "./api-estacion/tipos";
import { buscarCultivo, cultivosEnCurso, diasTranscurridos, type CultivoConTotales } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion, listarEstaciones, type Estacion } from "./estaciones";
import { listarZonas, type Zona } from "./zonas";
import { esRangoHistorico, leerHistorico, RANGOS_HISTORICO, type PuntoHistorico, type RangoHistorico } from "./historico";
import { CLAVES_INTEGRACION, definicion, medidasDe, type CampoControl, type CampoResumen, type ClaveCalculada, type ClaveEnVivo } from "./magnitudes";
import { nombreMedida } from "./medidas-cultivo";
import { medidasDeCultivo } from "./medidas-cultivo-datos";
import { listarProgramaciones } from "./programaciones";
import { puntoRocio_c, vpd_kPa } from "./psicrometria";
import { etiquetaFase, faseDelCultivo } from "./recetas";
import { avisosDe, conexionDe, consignasPuestas, type Conexion, type EstadoVivo } from "./recolector";
import { respuestaJson } from "./api-v1-acceso";
import { fechaParaCampo, resumenTareas, tareasPendientes, urgencia, type TareaConNombres } from "./tareas";
import { zonaHoraria } from "./zona-horaria";

/** De dónde sale el estado en vivo: el recolector (`recolector().vivo`). Nunca sondea. */
export interface FuenteVivo {
  vivo(estacionId: number): EstadoVivo | undefined;
}

/** El id de la ruta, o `null` si no es un entero positivo. */
export function idDeRuta(id: string): number | null {
  return /^[1-9]\d{0,9}$/.test(id) ? Number(id) : null;
}

function iso(ms: number | null | undefined): string | null {
  return ms === null || ms === undefined ? null : new Date(ms).toISOString();
}

function redondear(v: number | null, decimales: number): number | null {
  if (v === null) return null;
  const f = 10 ** decimales;
  return Math.round(v * f) / f;
}

/** Lo que se sabe de cuándo llegó el dato y si la estación responde. */
export function frescura(vivo: EstadoVivo | undefined, ahora: number) {
  const ultima = vivo?.ultimaRespuesta ?? null;
  return {
    conexion: conexionDe(vivo, ahora) as Conexion,
    ultimo_dato: iso(ultima),
    edad_dato_s: ultima === null ? null : Math.max(0, Math.round((ahora - ultima) / 1000)),
  };
}

/** El valor de ahora de cada magnitud, con los decimales de la API; `null` si no se sabe. */
export function valoresEnVivo(estado: EstadoEstacion | null): Record<ClaveEnVivo, number | null> {
  const medidas = estado ? medidasDe(estado) : null;
  const t = medidas?.temperatura ?? null;
  const hr = medidas?.humedad ?? null;
  const valores: Record<ClaveCalculada & ClaveEnVivo, number | null> = { vpd: vpd_kPa(t, hr), rocio: puntoRocio_c(t, hr) };
  return Object.fromEntries(
    CLAVES_INTEGRACION.flatMap((c) => {
      const { api } = definicion(c);
      if (!api) return [];
      const v = { ...medidas, ...valores }[c as ClaveEnVivo] ?? null;
      return [[c, api.decimales === undefined ? v : redondear(v, api.decimales)]];
    }),
  ) as Record<ClaveEnVivo, number | null>;
}

/** Los campos del grupo `control`; con `soloResumen`, los que van también en la lista de estaciones. */
function controlDe(estado: EstadoEstacion | null, soloResumen: true): Record<CampoResumen, number | null>;
function controlDe(estado: EstadoEstacion | null): Record<CampoControl, number | null>;
function controlDe(estado: EstadoEstacion | null, soloResumen = false): Record<string, number | null> {
  const valores = valoresEnVivo(estado);
  return Object.fromEntries(
    CLAVES_INTEGRACION.flatMap((c) => {
      const { api } = definicion(c);
      return api?.grupo === "control" && (api.enResumen || !soloResumen) ? [[api.campo, valores[c as ClaveEnVivo]]] : [];
    }),
  );
}

function actuadorDe(a: EstadoActuador) {
  return {
    instalado: a.instalado,
    encendido: a.encendido,
    motivo: a.motivo,
    encendido_s: a.encendido_s,
    bloqueo_restante_s: a.bloqueo_restante_s,
    ...(a.potencia_pct === undefined ? {} : { potencia_pct: a.potencia_pct }),
  };
}

function alertaDe(a: Alerta) {
  return {
    id: a.id,
    regla: a.regla,
    clave: a.clave,
    gravedad: a.gravedad,
    titulo: a.titulo,
    mensaje: a.mensaje,
    desde: iso(a.desde * 1000),
    activada_en: iso(a.activada_en * 1000),
    // Pospuesta en el centro de alertas hasta entonces (sigue activa); `null` si no lo está o ya venció.
    pospuesta_hasta: a.pospuesta_hasta !== null && a.pospuesta_hasta * 1000 > Date.now() ? iso(a.pospuesta_hasta * 1000) : null,
  };
}

/**
 * Fase de un cultivo en curso (la de `faseDelCultivo`, la misma que enseña su tarjeta) y su
 * próximo cambio de fase programado: el pendiente más cercano, sin los de la papelera.
 */
function faseYSiguiente(c: CultivoConTotales, ahora: number, db: DatabaseSync, zona: string) {
  const f = faseDelCultivo(c, Math.floor(ahora / 1000), zona, db);
  const p = listarProgramaciones(c.id, db).find((p) => p.estado === "pendiente");
  return {
    fase: { nombre: f.nombre, dia: f.dia, de: f.de },
    siguiente_fase: p
      ? { nombre: p.fase ? etiquetaFase(p.fase, p.vuelta) : p.perfil_nombre, cuando: iso(p.cuando * 1000) as string, aplica: c.manda === 1 }
      : null,
  };
}

/** Un cultivo en curso como lo da la API. */
function cultivoApi(c: CultivoConTotales, ahora: number, db: DatabaseSync, zona: string) {
  return {
    id: c.id,
    nombre: c.nombre,
    // `seta`, `planta`, `brotes` o `propagacion` (src/lib/tipo-cultivo.ts).
    tipo: c.tipo,
    especie: c.especie,
    receta: c.receta,
    inicio: iso(c.inicio * 1000),
    dia: diasTranscurridos(c.inicio, Math.floor(ahora / 1000), zona),
    cosechado_g: c.cosechado_g,
    // Lo contado en vez de pesado, por unidad: `[{ "unidad": "manojos", "cantidad": 3 }]`.
    cosechado_por_unidad: c.cosechado_por_unidad,
    // Plantas o bandejas que son, o `null` si no se anotó.
    ejemplares: c.ejemplares,
    manda: c.manda === 1,
    ...faseYSiguiente(c, ahora, db, zona),
  };
}

/** Los cultivos en curso de la caja: primero el que manda en sus consignas. */
function cultivosDe(estacionId: number, ahora: number, db: DatabaseSync, zona: string) {
  return cultivosEnCurso(estacionId, db).map((c) => cultivoApi(c, ahora, db, zona));
}

/** Como antes de que una caja admitiera varios: el que manda, sin el campo `manda`. */
function cultivoDe(cultivos: ReturnType<typeof cultivosDe>) {
  if (cultivos.length === 0) return null;
  const c = cultivos[0];
  return {
    id: c.id,
    nombre: c.nombre,
    // `seta`, `planta`, `brotes` o `propagacion` (src/lib/tipo-cultivo.ts).
    tipo: c.tipo,
    especie: c.especie,
    receta: c.receta,
    inicio: c.inicio,
    dia: c.dia,
    cosechado_g: c.cosechado_g,
    cosechado_por_unidad: c.cosechado_por_unidad,
    ejemplares: c.ejemplares,
    fase: c.fase,
    siguiente_fase: c.siguiente_fase,
  };
}

/**
 * Sensores opcionales de la caja, con lo que miden, el riego, el deshumidificador, el aparato de frío y la válvula de CO₂: `null` si la caja no lo lleva (o el
 * firmware no lo conoce). La temperatura del sustrato, la luz, la humedad del suelo, el pH y la conductividad son `null` si su sensor no está bien.
 */
function sensoresOpcionalesDe(estado: EstadoEstacion | null) {
  const s = estado?.sensores.sustrato;
  const d = estado?.sensores.deposito;
  const l = estado?.sensores.bh1750;
  const c2 = estado?.sensores.clima_2;
  const r = estado?.riego;
  const c = estado?.co2;
  const b = estado?.sensores.bandeja;
  const aparato = (funcion: "secado" | "frio") => {
    const [id, a] = Object.entries(estado?.actuadores ?? {}).find(([, x]) => x.funcion === funcion && x.instalado) ?? [];
    if (!a) return null;
    // Del fallo y no del motivo: mientras lo reintenta, sigue sin conseguirlo.
    const sinEfecto = estado?.fallos.some((f) => f.sensor === id && f.codigo === CODIGO_SIN_EFECTO) ?? false;
    return { encendido: a.encendido, motivo: a.motivo, sin_efecto: sinEfecto };
  };
  const suelo = (id: IdSondaSuelo) => {
    const x = estado?.sensores[id];
    return x ? { ok: x.ok, calibrada: x.calibrada, humedad_pct: valoresEnVivo(estado)[id] } : null;
  };
  const agua = (id: IdSondaAgua) => {
    const x = estado?.sensores[id];
    if (!x) return null;
    const comun = { ok: x.ok, puntos_calibracion: x.puntos_calibracion, compensacion_c: x.compensacion_c };
    const valor = valoresEnVivo(estado)[id];
    return id === "ph" ? { ...comun, ph: valor } : { ...comun, ec_us_cm: valor };
  };
  return {
    sustrato: s ? { ok: s.ok, temperatura_c: valoresEnVivo(estado).sustrato } : null,
    deposito: d && d.instalado ? { ok: d.ok, sin_agua: d.ok === false } : null,
    riego: r
      ? {
          estado: r.estado,
          modo: r.modo,
          bloqueado: riegoBloqueado(estado),
          causa: r.causa,
          segundos_hoy: r.segundos_hoy,
          max_dia_s: r.max_dia_s,
          tope_diario: r.tope_diario,
          ultimo_hace_s: r.ultimo_hace_s,
        }
      : null,
    secado: aparato("secado"),
    frio: aparato("frio"),
    valvula_co2: c
      ? {
          estado: c.estado,
          bloqueada: co2Bloqueado(estado),
          causa: c.causa,
          segundos_hoy: c.segundos_hoy,
          max_dia_s: c.max_dia_s,
          tope_diario: c.tope_diario,
          litros_hoy: c.litros_hoy,
          peligro: c.peligro,
        }
      : null,
    bandeja: b ? { ok: b.ok, con_agua: b.ok === false } : null,
    luz: l ? { ok: l.ok, luz_lux: valoresEnVivo(estado).luz } : null,
    // El segundo sensor de temperatura y humedad: solo informa, no regula nada.
    clima_2: c2
      ? { ok: c2.ok, modelo: c2.modelo, sitio: c2.sitio, temperatura_c: valoresEnVivo(estado).temperatura_2, humedad_pct: valoresEnVivo(estado).humedad_2 }
      : null,
    ...(Object.fromEntries(IDS_SONDAS_SUELO.map((id) => [id, suelo(id)])) as Record<IdSondaSuelo, ReturnType<typeof suelo>>),
    ...(Object.fromEntries(IDS_SONDAS_AGUA.map((id) => [id, agua(id)])) as Record<IdSondaAgua, ReturnType<typeof agua>>),
  };
}

/** Las zonas por id, para poner la de cada caja (`zona` en las estaciones; `null` sin zona). */
function zonasPorId(db: DatabaseSync): Map<number, Zona> {
  return new Map(listarZonas(db).map((z) => [z.id, z]));
}

function identidad(e: Estacion, zonas: Map<number, Zona>) {
  const z = e.zona_id !== null ? zonas.get(e.zona_id) : undefined;
  return { id: e.id, nombre: e.nombre, nombre_red: e.nombre_red, mac: e.mac, zona: z ? { id: z.id, nombre: z.nombre, orden: z.orden } : null };
}

/** `GET /api/v1/estaciones`. */
export function listaEstaciones(
  fuente: FuenteVivo,
  ahora = Date.now(),
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
) {
  const alertas = alertasActivas(undefined, db);
  const zonas = zonasPorId(db);
  return {
    generado_en: iso(ahora),
    estaciones: listarEstaciones(db).map((e) => {
      const suyas = alertas.filter((a) => a.estacion_id === e.id);
      const vivo = fuente.vivo(e.id);
      const estado = vivo?.estado ?? null;
      const cultivos = cultivosDe(e.id, ahora, db, zona);
      const cultivo = cultivoDe(cultivos);
      return {
        ...identidad(e, zonas),
        ...frescura(vivo, ahora),
        resumen: {
          ...controlDe(estado, true),
          en_pausa: estado?.pausa?.activa ?? false,
          // Las pospuestas siguen contando en `alertas_activas` (el contrato de siempre);
          // `alertas_pospuestas` dice cuántas son, para quien quiera restarlas.
          alertas_activas: suyas.length,
          alertas_pospuestas: pospuestas(suyas, ahora),
          cultivo: cultivo ? { nombre: cultivo.nombre, dia: cultivo.dia } : null,
          cultivos_en_curso: cultivos.length,
        },
      };
    }),
  };
}

/** `GET /api/v1/estaciones/<id>`, o `null` si no existe. */
export function detalleEstacion(
  id: number,
  fuente: FuenteVivo,
  ahora = Date.now(),
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
) {
  const e = buscarEstacion(id, db);
  if (!e) return null;
  const vivo = fuente.vivo(e.id);
  const estado = vivo?.estado ?? null;
  // Las guardadas en la caja, no las efectivas: en modo `vpd` la humedad con la que regula va en el estado.
  const consignas: Consignas | null = consignasPuestas(vivo);
  const cultivos = cultivosDe(e.id, ahora, db, zona);
  return {
    ...identidad(e, zonasPorId(db)),
    version_firmware: estado?.version ?? e.version_firmware,
    generado_en: iso(ahora),
    ...frescura(vivo, ahora),
    uptime_s: estado?.uptime_s ?? null,
    wifi_rssi_dbm: estado?.wifi_rssi_dbm ?? null,
    control: controlDe(estado),
    actuadores: estado ? Object.fromEntries(Object.entries(estado.actuadores).map(([k, a]) => [k, actuadorDe(a)])) : {},
    pausa: estado?.pausa ? { activa: estado.pausa.activa, restante_s: estado.pausa.restante_s } : null,
    fallos: estado?.fallos.map((f) => ({ sensor: f.sensor, codigo: f.codigo, mensaje: f.mensaje })) ?? [],
    consignas,
    consignas_leidas_en: iso(vivo?.consignasLeidas),
    avisos: avisosDe(vivo, ahora, e).map((a) => ({ tipo: a.tipo, mensaje: a.mensaje, grave: a.grave ?? false })),
    ...sensoresOpcionalesDe(estado),
    alertas_activas: alertasActivas(e.id, db).map(alertaDe),
    cultivo: cultivoDe(cultivos),
    cultivos,
  };
}

export const RANGO_POR_DEFECTO: RangoHistorico = "24h";

/** El rango de `?rango=`; el de por defecto si falta y `null` si no es uno de los conocidos. */
export function rangoDeConsulta(valor: string | null): RangoHistorico | null {
  if (valor === null || valor === "") return RANGO_POR_DEFECTO;
  return esRangoHistorico(valor) ? valor : null;
}

export function respuestaRangoInvalido(): Response {
  return respuestaJson(
    {
      error: "rango_invalido",
      mensaje: `El rango tiene que ser uno de: ${Object.keys(RANGOS_HISTORICO).join(", ")}.`,
      rangos: Object.keys(RANGOS_HISTORICO),
    },
    400,
  );
}

/** `GET /api/v1/estaciones/<id>/historico`, o `null` si la estación no existe. */
export function historicoEstacion(
  id: number,
  rango: RangoHistorico,
  ahora = Date.now(),
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
): {
  id: number;
  nombre: string;
  rango: RangoHistorico;
  cubo_s: number;
  desde_s: number;
  hasta_s: number;
  puntos: PuntoHistorico[];
} | null {
  const e = buscarEstacion(id, db);
  if (!e) return null;
  const hasta_s = Math.floor(ahora / 1000);
  const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
  return {
    id: e.id,
    nombre: e.nombre,
    rango,
    cubo_s,
    desde_s: hasta_s - segundos,
    hasta_s,
    puntos: leerHistorico(e.id, rango, ahora / 1000, db, zona),
  };
}

function tareaDe(t: TareaConNombres, ahora_s: number, zona: string) {
  return {
    id: t.id,
    tipo: t.tipo,
    titulo: t.titulo,
    detalle: t.detalle,
    urgencia: urgencia(t, ahora_s, zona),
    vence: t.vence === null ? null : fechaParaCampo(t.vence, zona),
    repetir_dias: t.repetir_dias,
    cultivo: t.cultivo_id === null ? null : { id: t.cultivo_id, nombre: t.cultivo_nombre },
    estacion: t.estacion_id === null ? null : { id: t.estacion_id, nombre: t.estacion_nombre },
    origen: t.fase !== null ? "receta" : t.mantenimiento !== null ? "mantenimiento" : t.insumo_id !== null ? "inventario" : "manual",
    fase: t.fase,
    mantenimiento: t.mantenimiento,
    insumo: t.insumo_id,
    creada_en: iso(t.creada_en * 1000),
  };
}

/** `GET /api/v1/tareas`: las pendientes (sin las de la papelera), con su urgencia, y cuántas tocan. */
export function listaTareas(ahora = Date.now(), db: DatabaseSync = dbCompartida(), zona: string = zonaHoraria()) {
  const ahora_s = Math.floor(ahora / 1000);
  return {
    generado_en: iso(ahora),
    zona,
    resumen: resumenTareas(ahora_s, zona, db),
    tareas: tareasPendientes({}, db).map((t) => tareaDe(t, ahora_s, zona)),
  };
}

/** `GET /api/v1/cultivos`: los cultivos en curso de todas las cajas, con su caja y su fase. */
export function listaCultivos(ahora = Date.now(), db: DatabaseSync = dbCompartida(), zona: string = zonaHoraria()) {
  return {
    generado_en: iso(ahora),
    zona,
    // Por caja (en el orden de la lista de estaciones) y, dentro de cada una, primero el que manda.
    cultivos: listarEstaciones(db).flatMap((e) =>
      cultivosEnCurso(e.id, db).map((c) => ({ ...cultivoApi(c, ahora, db, zona), estacion: { id: e.id, nombre: e.nombre } })),
    ),
  };
}

/** `GET /api/v1/cultivos/<id>/medidas`: lo medido en la planta o el bloque, o `null` si no existe el cultivo. */
export function medidasCultivo(id: number, ahora = Date.now(), db: DatabaseSync = dbCompartida(), zona: string = zonaHoraria()) {
  const c = buscarCultivo(id, db);
  if (!c) return null;
  return {
    generado_en: iso(ahora),
    zona,
    cultivo: { id: c.id, nombre: c.nombre, especie: c.especie, inicio: iso(c.inicio * 1000), fin: iso(c.fin === null ? null : c.fin * 1000) },
    medidas: medidasDeCultivo(id, db).map((m) => ({
      id: m.id,
      cuando: iso(m.ts * 1000),
      dia: diasTranscurridos(c.inicio, m.ts, zona),
      medida: m.medida,
      nombre: nombreMedida(m.medida),
      valor: m.valor,
      unidad: m.unidad_medida,
      ejemplar: m.ejemplar,
    })),
  };
}

/**
 * Cuántas de esas alertas activas están pospuestas en el centro de alertas de la web. Siguen
 * contando como activas: este número es aparte, para que un panel pueda restarlas.
 */
export function pospuestas(alertas: Alerta[], ahora = Date.now()): number {
  const ahora_s = Math.floor(ahora / 1000);
  return alertas.filter((a) => estaPospuesta(a, ahora_s)).length;
}

/** `GET /api/v1/alertas`: las alertas activas de todas las cajas, con su caja. */
export function listaAlertas(ahora = Date.now(), db: DatabaseSync = dbCompartida()) {
  const estaciones = new Map(listarEstaciones(db).map((e) => [e.id, e.nombre]));
  const activas = alertasActivas(undefined, db);
  const alertas = activas
    .map((a) => ({ ...alertaDe(a), estacion: { id: a.estacion_id, nombre: estaciones.get(a.estacion_id) ?? null } }))
    // Las graves primero; dentro de cada gravedad, la más reciente primero.
    .sort((a, b) => Number(b.gravedad === "grave") - Number(a.gravedad === "grave") || (b.activada_en ?? "").localeCompare(a.activada_en ?? "") || b.id - a.id);
  return {
    generado_en: iso(ahora),
    resumen: { activas: alertas.length, graves: alertas.filter((a) => a.gravedad === "grave").length, pospuestas: pospuestas(activas, ahora) },
    alertas,
  };
}

/**
 * `GET /api/v1/resumen`: lo justo para un panel (una tarjeta de Home Assistant, una pantalla):
 * cajas conectadas, alertas activas, tareas que tocan y el próximo cambio de fase.
 */
export function resumenGeneral(
  fuente: FuenteVivo,
  ahora = Date.now(),
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
) {
  const estaciones = listarEstaciones(db);
  const conexiones = estaciones.map((e) => frescura(fuente.vivo(e.id), ahora).conexion);
  const alertas = alertasActivas(undefined, db);
  const tareas = resumenTareas(Math.floor(ahora / 1000), zona, db);
  const proximo = db
    .prepare(
      `SELECT p.id, p.cuando, p.fase, p.vuelta, p.perfil_nombre, c.id AS cultivo_id, c.nombre AS cultivo, c.manda,
              e.id AS estacion_id, e.nombre AS estacion
         FROM programaciones p
         JOIN cultivos c ON c.id = p.cultivo_id
         JOIN estaciones e ON e.id = c.estacion_id
        WHERE p.estado = 'pendiente' AND p.borrada_en IS NULL AND c.fin IS NULL
        ORDER BY p.cuando, p.id LIMIT 1`,
    )
    .get() as
    | { cuando: number; fase: string | null; vuelta: number | null; perfil_nombre: string; cultivo_id: number; cultivo: string; manda: number; estacion_id: number; estacion: string }
    | undefined;
  const cultivos = Number((db.prepare("SELECT COUNT(*) AS n FROM cultivos WHERE fin IS NULL").get() as { n: number }).n);
  return {
    generado_en: iso(ahora),
    zona,
    estaciones: {
      total: estaciones.length,
      conectadas: conexiones.filter((c) => c === "conectada").length,
      desconectadas: conexiones.filter((c) => c === "desconectada").length,
    },
    alertas: { activas: alertas.length, graves: alertas.filter((a) => a.gravedad === "grave").length, pospuestas: pospuestas(alertas, ahora) },
    tareas,
    cultivos_en_curso: cultivos,
    proximo_cambio_fase: proximo
      ? {
          cuando: iso(proximo.cuando * 1000) as string,
          fase: proximo.fase ? etiquetaFase(proximo.fase, proximo.vuelta) : proximo.perfil_nombre,
          aplica: Number(proximo.manda) === 1,
          cultivo: { id: Number(proximo.cultivo_id), nombre: proximo.cultivo },
          estacion: { id: Number(proximo.estacion_id), nombre: proximo.estacion },
        }
      : null,
  };
}
