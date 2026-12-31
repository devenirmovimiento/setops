// `npm run sembrar -- [--dias 60] [--forzar]`: llena la base de `SETOPS_DB` (o la de
// siempre, src/lib/db) con un histórico de demostración para probar la web sin estaciones:
//
// - Cuatro estaciones: «caja1» y «caja2» (sin calentador), de setas; «caja3», un armario de
//   plantas, y «caja4», unas bandejas de brotes (las de simulador/escenarios-plantas.ts). Llevan
//   la MAC que les da el simulador (`macDeNombre`) y su dirección por defecto (127.0.0.1:8081 a
//   :8084). Si luego se arranca `npm run simulador -- --estaciones 2` (con las `--salida-extra` de
//   `SALIDAS_AMPLIADAS` para caja1), la web reconoce las dos primeras; las cuatro, vivas, en el
//   modo demo.
// - caja1 es una caja ampliada (capacidad `salidas_extra`): además de las cuatro de siempre
//   lleva un tercer atomizador, un ventilador interior (recirculación), una tira LED con
//   horario y una bomba de rellenado con su flotador, con la pieza del catálogo de cada una,
//   su consumo y dos cambios en el historial de su composición (las salidas añadidas al
//   principio y, a mitad, el conmutador del tercer atomizador). Su actividad va a
//   `actividad_salidas`, como la de una caja real.
// - Sus lecturas por minuto de los últimos `--dias` días, generadas avanzando
//   `EstacionSimulada` segundo a segundo en este mismo proceso (sin HTTP), y los resúmenes
//   por hora de `lecturas_hora`. Las cajas de plantas, menos: caja4, desde que empezó su cultivo,
//   y caja3, una semana (`diasDeHistorico`).
// - Ocho cultivos (todo con nombre fijo «… de demostración»):
//   - «Gírgola de demostración», cerrado en caja1 (agotado), con tres oleadas y el lote del
//     proveedor del que viene;
//   - «Shiitake de demostración», en curso en caja2 (el que manda en sus consignas), con
//     anotaciones de los cuatro tipos, una foto, un cambio de fase programado a mano y otro
//     cancelado (en la papelera);
//   - «Gírgola por oleadas de demostración», en curso en caja2 con la receta propia
//     «Gírgola por oleadas (demostración)» (incubación → fructificación → reposo →
//     fructificación…; el reposo, con el perfil propio «Reposo entre oleadas (demostración)»): inoculado con la gírgola cerrada, ya ha pasado por una cosecha y un
//     reposo y está en su 2.ª vuelta de fructificación. Sus cambios de fase son los que deja
//     la web: `crearCultivoConReceta`, el planificador (aquí, como lo haría con un cultivo que
//     no manda en la caja: solo anota la fase) y `pasarPorHito` al anotar la cosecha. Necesita
//     unos 21 días: con menos `--dias`, empieza antes del histórico;
//   - «Gírgola del segundo lote (demostración)», cerrado en caja2, del mismo lote de
//     proveedor que la primera, y «División de la gírgola (demostración)», cerrado
//     (contaminado), división de la primera: genealogía y medias del tablero de rendimiento;
//   - «Albahaca de demostración», en caja3, ya en cortes, y «Rabanito de demostración, dos
//     bandejas», en caja4, recién destapado: con la receta de su especie, sus cambios de fase,
//     las tareas hechas hasta hoy, su diario y fotos de hojas;
//   - «Orquídea mariposa de demostración», una planta de colección que comparte caja3 con la
//     albahaca sin mandar en sus consignas: con la receta de serie de la Phalaenopsis, que va por
//     fecha (crecimiento, inducción de la vara en otoño y floración), y su diario de planta que
//     no se cosecha.
// - Fotos del diario: PNG generados aquí mismo; pequeños y con su miniatura, salvo uno grande
//   y sin ella cuyos tamaños genera el servidor con sharp.
// - Tareas de todos los tipos: manuales (vencida, para hoy, futura, hecha, una que se repite
//   y una borrada en la papelera), la de un aviso de mantenimiento de caja1, la de compra de un
//   insumo bajo mínimos, las de las fases de la receta y las que crean las reglas.
// - Inventario: cinco insumos «(demostración)» con su alta, gastos ligados a los cultivos,
//   una compra y el repuesto del filtro HEPA cambiado en caja1; el grano queda por debajo de
//   su mínimo, con su tarea de compra (lista de la compra). La receta lleva su consumo.
// - Mantenimiento: el filtro HEPA de caja1 cambiado y la duración de su depósito; y el depósito
//   de todas, vaciado y limpiado ayer.
// - Alertas para el centro de alertas: de caja2, el corte y el fallo del SCD40, resueltos, y
//   su depósito por rellenar, pospuesto hasta mañana; de caja1, su depósito por rellenar,
//   activa y sin ver, como la daría el motor en su primera vuelta.
// - Tres reglas: dos con disparos en el histórico (caja2 deja de responder → tarea; cosecha
//   del cultivo por oleadas → tarea de rehidratar), sacados con `ensayarRegla` y apuntados
//   como lo hace el motor, y una en pausa.
// - Eventos: el alta, un cambio de consignas, una desconexión de unas horas (con su hueco
//   en el histórico), un fallo pasajero del SCD40, el mantenimiento y los cambios de fase.
//
// Las fechas cuentan desde el final del histórico (`ahora_s`) y en la zona `zona`; las de
// las tareas son días enteros (`sumarDias`), así que salen vencidas, para hoy o futuras igual
// a cualquier hora del día.
//
// Con `--escenario muchas-cajas` no siembra esto, sino las 30 cajas de
// scripts/sembrar-muchas-cajas.ts (para ver y medir la web con muchas estaciones).
//
// Se niega a escribir si la base ya tiene estaciones, salvo con `--forzar`: entonces quita
// solo las cuatro de demostración (con todo lo que cuelga de ellas: histórico, cultivos, tareas,
// reglas de su ámbito) y lo que no cuelga de ellas pero tiene nombre de demostración (la
// receta con su perfil propio, los insumos con sus tareas de compra y las reglas), y lo vuelve a crear; lo demás
// no se toca.

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import { NOMBRES_ESCENARIO_PLANTAS, esEscenarioPlantas, opcionesDeCultivo, perfilPorDias } from "../simulador/escenarios-plantas";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";
import { guardarLamparas } from "../src/lib/dli-datos";
import { abrirBaseDeDatos, rutaBaseDeDatos } from "../src/lib/db";
import { anotar, buscarCultivo, cerrarCultivo, crearCultivo, eliminarAnotacion, sacarDeLaCaja, volverALaCaja, type NuevaAnotacion } from "../src/lib/cultivos";
import { eliminarEstacion, guardarEstacion } from "../src/lib/estaciones";
import { anotarCambioConsignas, anotarEvento } from "../src/lib/eventos";
import { modeloDeEstacion } from "../src/lib/api-estacion/composicion";
import { piezaConmutador } from "../src/lib/componentes/catalogo";
import { horaDeLaWeb } from "../src/lib/api-estacion/hora";
import { ESPECIES } from "../src/lib/especies";
import { nombreOrigenFallo, type FuncionSalida } from "../src/lib/api-estacion/tipos";
import { recalcularEquipo } from "../src/lib/equipo";
import { fotoDe, guardarFotoVista, guardarPieza, leerPiezas, marcarProbado, registrarCambios, type Foto } from "../src/lib/composicion";
import { anotarConFotos, type ArchivoFoto } from "../src/lib/fotos";
import { crearInsumo, gastar, guardarConsumoDeReceta, registrarMovimiento, tareaDeCompra, type Gasto } from "../src/lib/inventario";
import { ALERTAS_POR_DEFECTO } from "../src/lib/alertas";
import { HORA_VUELTA, posponerAlerta } from "../src/lib/centro-alertas";
import { estadoMantenimiento, guardarDuracionDeposito, registrarMantenimiento, textosVencido } from "../src/lib/mantenimiento";
import { buscarPerfil, crearPerfil } from "../src/lib/perfiles";
import { cancelarProgramacion, programar, type Programacion } from "../src/lib/programaciones";
import { crearCultivoConReceta, eliminarReceta, etiquetaFase, guardarReceta } from "../src/lib/recetas";
import { PLANTILLAS_REGLA, crearRegla, ensayarRegla, rellenarTexto, sujetosDe, type Regla } from "../src/lib/reglas";
import {
  completarTarea,
  crearTarea,
  crearTareaDeMantenimiento,
  eliminarTarea,
  resumenTareas,
  sumarDias,
  textoResumenTareas,
  type NuevaTarea,
} from "../src/lib/tareas";
import { tareasAlEntrarEnFase } from "../src/lib/tareas-receta";
import { continuarRecorrido, pasarPorHito } from "../src/lib/transiciones";
import {
  actividadDe,
  agregarHoras,
  anotarMuestra,
  guardarLectura,
  muestrasVacias,
  type MuestrasActividad,
} from "../src/lib/historico";
import { ponerAlDiaMicelio } from "../src/lib/micelio-datos";
import { instanteLocal, partesLocales, zonaHoraria } from "../src/lib/zona-horaria";
import { crearVista, ponerOculto } from "../src/lib/vistas";
import { guardarGrafica } from "../src/lib/graficas-guardadas";

export const DIAS_POR_DEFECTO = 60;
/** Más de un año no aporta nada a las gráficas y tarda minutos en generarse. */
export const DIAS_MAXIMOS = 400;

export interface EstacionDemostracion {
  nombre: string;
  direccion: string;
  conCalentador: boolean;
  semilla: number;
  /**
   * Lo que crece en ella, si es de plantas: la clave de su especie y los días que lleva ahora, al
   * final del histórico. La caja pasa a ser la de su escenario (simulador/escenarios-plantas.ts).
   */
  cultivo?: { especie: string; dias: number };
  /** Días de lecturas como mucho, si son menos que los de la siembra: cada día simulado cuesta tiempo al arrancar la demo. */
  diasDeHistorico?: number;
}

/**
 * Las estaciones de demostración: dos de setas, un armario de albahaca y unas bandejas de brotes.
 * Las direcciones son las que da `npm run simulador` a sus cuatro primeras cajas.
 */
export const ESTACIONES_DEMOSTRACION = [
  { nombre: "caja1", direccion: "127.0.0.1:8081", conCalentador: true, semilla: 1 },
  { nombre: "caja2", direccion: "127.0.0.1:8082", conCalentador: false, semilla: 2 },
  { nombre: "caja3", direccion: "127.0.0.1:8083", conCalentador: true, semilla: 3, cultivo: { especie: "albahaca", dias: 56 }, diasDeHistorico: 7 },
  { nombre: "caja4", direccion: "127.0.0.1:8084", conCalentador: true, semilla: 4, cultivo: { especie: "rabano", dias: 5 } },
] as const satisfies readonly EstacionDemostracion[];

/**
 * Las salidas añadidas de caja1, la caja ampliada: id, función, GPIO libre de la placa de
 * fábrica, la pieza del catálogo que la enciende, la que la conmuta y lo que gasta. Con el
 * simulador: `--salida-extra atomizador_c:humedad:13 --salida-extra ventilador_int:recirculacion:14 …`.
 */
export const SALIDAS_AMPLIADAS = [
  { id: "atomizador_c", funcion: "humedad", pin: 13, carga: "atomizador", conmutador: "mosfet-modulo", potencia_w: 2, caudal_ml_h: 300 },
  { id: "ventilador_int", funcion: "recirculacion", pin: 14, carga: "ventilador-interior", conmutador: "mosfet-modulo", potencia_w: 1.5, caudal_ml_h: null },
  { id: "luz", funcion: "luz", pin: 16, carga: "tira-led-5v", conmutador: "mosfet-modulo", potencia_w: 6, caudal_ml_h: null },
  { id: "bomba", funcion: "rellenado", pin: 17, carga: "bomba-5v", conmutador: "ky-019", potencia_w: 4, caudal_ml_h: null },
] as const satisfies readonly {
  id: string;
  funcion: FuncionSalida;
  pin: number;
  carga: string;
  conmutador: string;
  potencia_w: number;
  caudal_ml_h: number | null;
}[];

/** Los cultivos de demostración (se van con su estación al resembrar). */
export const CULTIVOS_DEMOSTRACION = {
  cerrado: "Gírgola de demostración",
  enCurso: "Shiitake de demostración",
  segundaVuelta: "Gírgola por oleadas de demostración",
  deLote: "Gírgola del segundo lote (demostración)",
  hijo: "División de la gírgola (demostración)",
  albahaca: "Albahaca de demostración",
  brotes: "Rabanito de demostración, dos bandejas",
  orquidea: "Orquídea mariposa de demostración",
} as const;

/**
 * Lo de demostración que no cuelga de las estaciones, por su nombre fijo: es lo único de eso
 * que se quita al volver a sembrar.
 */
export const RECETA_DEMOSTRACION = "Gírgola por oleadas (demostración)";
/** El perfil propio de la fase de reposo de esa receta (/perfiles): con descripción y noche. */
export const PERFIL_DEMOSTRACION = "Reposo entre oleadas (demostración)";
export const INSUMOS_DEMOSTRACION = {
  paja: "Paja de trigo (demostración)",
  serrin: "Serrín de roble (demostración)",
  grano: "Grano de centeno inoculado (demostración)",
  bolsas: "Bolsas de cultivo con filtro (demostración)",
  filtro: "Filtro HEPA de repuesto (demostración)",
} as const;
export const REGLAS_DEMOSTRACION = {
  desconexion: "Caja2 sin respuesta (demostración)",
  cosecha: "Rehidratar tras la cosecha (demostración)",
  pausada: "CO₂ alto media hora (demostración)",
} as const;

/** Títulos de las tareas que se crean a mano (las de receta, regla, mantenimiento y compra los ponen ellas). */
export const TAREAS_DEMOSTRACION = {
  vencida: "Revisar la junta de la puerta de caja2",
  hoy: "Pasteurizar paja para el próximo lote",
  hoyCultivo: "Pesar los bloques de shiitake",
  futura: "Pedir cepa nueva de shiitake al proveedor",
  repetida: "Rellenar el depósito con agua destilada",
  hecha: "Montar la segunda balda en caja1",
  borrada: "Probar otra mezcla de sustrato",
  mantenimiento: "Limpiar la caja",
} as const;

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
  /**
   * Cultivo cerrado (caja1) y en curso (caja2, el que manda); el de la receta con oleadas en
   * su 2.ª vuelta de fructificación (caja2, inoculado con el cerrado); la división del
   * cerrado (cerrada, en caja2), el del mismo lote de proveedor que el cerrado (cerrado, caja2) y
   * los de plantas, en curso: la albahaca (caja3), los brotes (caja4) y la orquídea de colección
   * (caja3, con la albahaca, que es la que manda).
   */
  cultivos: { cerrado: number; enCurso: number; segundaVuelta: number; hijo: number; deLote: number; albahaca: number; brotes: number; orquidea: number };
  /** Anotaciones del diario de los ocho cultivos, sin la que está en la papelera. */
  anotaciones: number;
  fotos: number;
  /** Eventos de las cuatro estaciones. */
  eventos: number;
  /** La receta propia con el bucle de oleadas. */
  receta: { id: string; nombre: string };
  insumos: { ids: number[]; bajoMinimo: number };
  /** Ids de tareas: las manuales por urgencia y las que salen solas. */
  tareas: {
    vencida: number;
    hoy: number;
    futura: number;
    hecha: number;
    /** La siguiente de la que se repite (la anterior está hecha). */
    repetida: number;
    mantenimiento: number;
    compra: number;
    /** Pendientes de la fase en la que está el cultivo en su 2.ª vuelta. */
    deFase: number[];
    /** Las que crearon los disparos de las reglas. */
    deRegla: number[];
  };
  reglas: { desconexion: number; cosecha: number; pausada: number; disparos: number };
  /**
   * Ids de alertas de caja2: las resueltas (el corte y el fallo del SCD40) y la del depósito
   * pospuesta, `null` si con tan pocos días aún no le toca rellenarlo. `activas`, las de caja1:
   * sus mantenimientos vencidos (el depósito), vacía si aún no le toca ninguno.
   */
  alertas: { resueltas: number[]; pospuesta: number | null; activas: number[] };
  /** Lo que se ha mandado a la papelera: una tarea, una anotación y un cambio de fase cancelado. */
  papelera: { tarea: number; anotacion: number; fase: number };
  /** Estaciones de demostración que había y se han quitado por `forzar`. */
  quitadas: number;
}

/** La base ya tiene estaciones y no se ha pedido `forzar`. */
export class BaseConDatos extends Error {
  constructor(readonly estaciones: number) {
    super(
      `La base ya tiene ${estaciones} ${estaciones === 1 ? "estación" : "estaciones"}: no se siembra nada para no mezclar ` +
        "datos de demostración con los reales. Usa otra base (SETOPS_DB=ruta) o, si de verdad quieres, --forzar: " +
        "quita solo lo de demostración (de caja1 a caja4 con su histórico, y la receta, los insumos y las reglas de " +
        "demostración) y lo vuelve a crear.",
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
export function fecharEvento(id: number | null, ts_s: number, db: DatabaseSync): void {
  if (id !== null) db.prepare("UPDATE eventos SET ts = ? WHERE id = ?").run(ts_s, id);
}

/** Algo que le pasa a una estación en un instante de la siembra. */
export interface Suceso {
  ts: number;
  hacer: () => void;
}

/**
 * Genera el histórico de una estación de `inicio_s` a `fin_s`: avanza la simulación
 * segundo a segundo, toma una muestra de los actuadores cada `SONDEO_S` y guarda una
 * lectura por minuto. Los sucesos se aplican en su instante. `desconectada(ts)` dice si a
 * esa hora la web no la veía: ese minuto no se guarda (el hueco del histórico).
 */
export function generarHistorico(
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

/**
 * La misma conexión, para usarla dentro de la transacción de la siembra: las funciones de la
 * web que abren la suya (`BEGIN IMMEDIATE` … `COMMIT` o `ROLLBACK`: `guardarReceta`,
 * `crearCultivoConReceta`, `anotarConFotos`, `registrarMantenimiento`) pasan a usar un
 * SAVEPOINT, que sí se anida. Lo demás llega tal cual a la conexión.
 */
export function anidable(db: DatabaseSync): DatabaseSync {
  const abiertos: string[] = [];
  let n = 0;
  const exec = (sql: string): void => {
    const orden = sql.trim().replace(/;$/, "").toUpperCase();
    if (/^BEGIN( DEFERRED| IMMEDIATE| EXCLUSIVE)?( TRANSACTION)?$/.test(orden)) {
      abiertos.push(`sembrar_${++n}`);
      db.exec(`SAVEPOINT ${abiertos.at(-1)}`);
    } else if (orden === "COMMIT" || orden === "END") {
      db.exec(`RELEASE ${abiertos.pop() ?? "sin_transaccion"}`);
    } else if (orden === "ROLLBACK") {
      const nombre = abiertos.pop() ?? "sin_transaccion";
      db.exec(`ROLLBACK TO ${nombre}; RELEASE ${nombre}`);
    } else {
      db.exec(sql);
    }
  };
  return new Proxy(db, {
    get(objetivo, clave) {
      if (clave === "exec") return exec;
      const valor = Reflect.get(objetivo, clave, objetivo) as unknown;
      // Los métodos nativos exigen la conexión de verdad como `this`.
      return typeof valor === "function" ? (valor as (...a: unknown[]) => unknown).bind(objetivo) : valor;
    },
  });
}

// ------------------------------------------------------------------ fotos

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLA_CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Un trozo de PNG: largo, tipo, datos y CRC del tipo y los datos. */
function trozoPng(tipo: string, datos: Uint8Array): Buffer {
  const cuerpo = Buffer.concat([Buffer.from(tipo, "ascii"), datos]);
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}

/** Lo que sale en una foto de demostración: sombreros de seta, hojas grandes o unos brotes apretados. */
export type TemaFoto = "setas" | "hojas" | "brotes";

/**
 * Una «foto» de demostración: un PNG RGB de `ancho` × `alto` con unos sombreros de seta
 * sobre el sustrato (o unas hojas sobre la tierra), sin nada descargado. El dibujo va en coordenadas relativas, así que la
 * miniatura (el mismo `motivo`, más pequeña) es la misma imagen. Pesa unos pocos kB.
 */
export function pngDeDemostracion(ancho: number, alto: number, motivo: number, tema: TemaFoto = "setas"): Uint8Array {
  // Sombreros: centro (x, y) y radio relativos, y tono; repartidos por `motivo`.
  let semilla = 0x9e3779b9 ^ (motivo * 2654435761);
  const azar = () => {
    semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0;
    return semilla / 2 ** 32;
  };
  const sombreros = Array.from({ length: 5 + (motivo % 3) }, () => ({
    x: 0.15 + azar() * 0.7,
    y: 0.25 + azar() * 0.5,
    r: 0.07 + azar() * 0.1,
    tono: azar(),
  }));
  const pintar = tema === "setas" ? null : pintorDeHojas(tema, azar, ancho / alto);
  const filas = Buffer.alloc((ancho * 3 + 1) * alto);
  for (let y = 0; y < alto; y++) {
    const fila = y * (ancho * 3 + 1);
    filas[fila] = 0; // sin filtro
    for (let x = 0; x < ancho; x++) {
      const u = x / ancho;
      const v = y / alto;
      // Sustrato: pardo claro, más oscuro abajo.
      let [r, g, b] = [196 - 50 * v, 170 - 50 * v, 128 - 40 * v];
      if (pintar) [r, g, b] = pintar(u, v);
      for (const s of pintar ? [] : sombreros) {
        const d = Math.hypot((u - s.x) * (ancho / alto), v - s.y) / s.r;
        if (d < 1) {
          const luz = 1 - 0.35 * d * d;
          [r, g, b] = [(222 + 20 * s.tono) * luz, (206 - 30 * s.tono) * luz, (172 - 60 * s.tono) * luz];
        } else if (d < 1.12) {
          [r, g, b] = [110, 86, 60];
        }
      }
      const i = fila + 1 + x * 3;
      filas[i] = Math.round(r);
      filas[i + 1] = Math.round(g);
      filas[i + 2] = Math.round(b);
    }
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, compresión y filtro estándar, sin entrelazado
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozoPng("IHDR", cabecera),
    trozoPng("IDAT", deflateSync(filas)),
    trozoPng("IEND", new Uint8Array(0)),
  ]);
}

/**
 * El color de cada punto de una foto de plantas: hojas de albahaca, pocas y grandes, con su nervio,
 * o cotiledones de brote, muchos y pequeños, sobre la tierra oscura. Las de delante tapan a las otras.
 */
function pintorDeHojas(tema: "hojas" | "brotes", azar: () => number, proporcion: number): (u: number, v: number) => [number, number, number] {
  const brotes = tema === "brotes";
  const hojas = Array.from({ length: brotes ? 200 : 16 }, () => {
    const angulo = azar() * 2 * Math.PI;
    const largo = brotes ? 0.035 + azar() * 0.02 : 0.13 + azar() * 0.09;
    return { x: azar() * proporcion, y: 0.08 + azar() * 0.84, cos: Math.cos(angulo), sen: Math.sin(angulo), largo, ancho: largo * (brotes ? 0.7 : 0.55), tono: azar() };
  });
  return (u, v) => {
    const x = u * proporcion;
    for (const h of hojas) {
      const a = ((x - h.x) * h.cos + (v - h.y) * h.sen) / h.largo;
      const b = ((v - h.y) * h.cos - (x - h.x) * h.sen) / h.ancho;
      // Más estrecha hacia la punta (a = 1).
      const d = Math.hypot(a, b / (1 - 0.35 * a));
      if (d >= 1) continue;
      const luz = (d > 0.93 ? 0.7 : 1) * (0.78 + 0.22 * h.tono) * (Math.abs(b) < 0.05 && !brotes ? 1.18 : 1 - 0.2 * Math.abs(b));
      return [(brotes ? 128 : 78) * luz, (brotes ? 190 : 156) * luz, (brotes ? 92 : 62) * luz];
    }
    return [70 - 22 * v, 52 - 18 * v, 40 - 14 * v];
  };
}

/** Lado de las fotos de demostración y de sus miniaturas (por debajo del máximo de la galería). */
const FOTO_PX = { ancho: 400, alto: 300 } as const;
const MINIATURA_PX = { ancho: 200, alto: 150 } as const;
/**
 * Una foto grande y sin miniatura del navegador, como la de un móvil que no la hizo: la
 * única de la demo cuyos `?tam=media` y `?tam=miniatura` genera el servidor con sharp
 * (src/lib/fotos-tamanos.ts), y así se ve desde fuera si sharp carga. Al lado máximo de la
 * galería (`LADO_MAXIMO_PX`) y muy por debajo de `MAX_BYTES_FOTO`.
 */
const FOTO_GRANDE_PX = { ancho: 1600, alto: 1200 } as const;

/**
 * Apunta una anotación con fotos de demostración, como el formulario del diario, fechadas con
 * ella. Con `grande`, la foto va a `FOTO_GRANDE_PX` y sin miniatura.
 */
function anotarConFotosDeDemostracion(
  cultivoId: number,
  a: NuevaAnotacion & { ts: number },
  motivos: number[],
  db: DatabaseSync,
  { grande = false, tema = "setas" }: { grande?: boolean; tema?: TemaFoto } = {},
) {
  const archivo = (lado: { ancho: number; alto: number }, m: number): ArchivoFoto => ({
    nombre: `demostracion-${m}.png`,
    bytes: pngDeDemostracion(lado.ancho, lado.alto, m, tema),
  });
  const anotacion = anotarConFotos(
    cultivoId,
    a,
    motivos.map((m) => archivo(grande ? FOTO_GRANDE_PX : FOTO_PX, m)),
    db,
    grande ? [] : motivos.map((m) => archivo(MINIATURA_PX, m)),
  );
  // `guardarFotos` las fecha con el reloj de la máquina: se llevan a la hora de la anotación.
  db.prepare("UPDATE fotos SET creada_en = ? WHERE anotacion_id = ?").run(a.ts, anotacion.id);
  return anotacion;
}

// ------------------------------------------------------------------ planificador y reglas

/**
 * Lo que haría el planificador (src/lib/programaciones.ts) con los cambios de fase pendientes
 * de un cultivo hasta `hasta`, cada uno un minuto después de su hora: marcarlo aplicado,
 * anotar la fase en el diario y un evento en su caja, crear las tareas de la fase
 * (`tareasAlEntrarEnFase`) y programar el camino por días que sigue (`continuarRecorrido`).
 * Solo vale para un cultivo que no manda en su caja: entonces la web no habla con la
 * estación y solo anota la fase. Los eventos anteriores a `desde` (la caja aún no estaba dada
 * de alta en el histórico) no se apuntan.
 */
function planificarHasta(cultivoId: number, hasta: number, desde: number, zona: string, db: DatabaseSync): void {
  for (;;) {
    const p = db
      .prepare("SELECT * FROM programaciones WHERE cultivo_id = ? AND estado = 'pendiente' AND cuando + 60 <= ? ORDER BY cuando, id LIMIT 1")
      .get(cultivoId, hasta) as Programacion | undefined;
    if (!p) return;
    const t = p.cuando + 60;
    const cultivo = buscarCultivo(cultivoId, db)!;
    if (cultivo.manda === 1) throw new Error(`«${cultivo.nombre}» manda en su caja: el planificador hablaría con la estación.`);
    const perfil = buscarPerfil(p.perfil, db)!;
    const manda = db.prepare("SELECT nombre FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(cultivo.estacion_id) as
      | { nombre: string }
      | undefined;
    const motivo = manda ? `en la caja manda «${manda.nombre}»` : "este cultivo no manda en las consignas de la caja";
    db.prepare("UPDATE programaciones SET estado = 'aplicada', detalle = ?, actualizada_en = ? WHERE id = ?").run(
      `Solo anotada: ${motivo}; las consignas no se han tocado.`,
      t,
      p.id,
    );
    const fase = p.fase ? `${etiquetaFase(p.fase, p.vuelta)}: ` : "";
    anotar(cultivo.id, { tipo: "fase", texto: `${fase}${perfil.nombre} (programado, sin cambiar las consignas: ${motivo})`, ts: t }, db);
    if (t >= desde) {
      anotarEvento(
        cultivo.estacion_id,
        {
          tipo: "fase_programada",
          gravedad: "info",
          mensaje: `Fase programada «${perfil.nombre}» del cultivo «${cultivo.nombre}» anotada sin cambiar las consignas: ${motivo}`,
          datos: { programacion: p.id, cultivo: cultivo.id, perfil: perfil.id, cuando: p.cuando, solo_anotada: true },
        },
        t,
        db,
      );
    }
    tareasAlEntrarEnFase(p, zona, t, db);
    continuarRecorrido(p, zona, t, db);
  }
}

/**
 * Lo que haría el planificador (src/lib/programaciones.ts) con los cambios de fase de un
 * cultivo que ya tocan: marcarlos aplicados, anotar la fase en el diario, crear las tareas de
 * la fase y programar el camino por días que sigue. Las consignas no hay que mandarlas: la caja
 * simulada ya las tiene, puestas por la propia siembra. En una fase que se pasa fuera de la caja,
 * el cultivo sale de ella, y al acabarla, vuelve.
 */
export function aplicarFases(cultivoId: number, hasta: number, zona: string, db: DatabaseSync): void {
  for (;;) {
    const p = db
      .prepare("SELECT * FROM programaciones WHERE cultivo_id = ? AND estado = 'pendiente' AND cuando <= ? ORDER BY cuando, id LIMIT 1")
      .get(cultivoId, hasta) as Programacion | undefined;
    if (!p) return;
    const cultivo = buscarCultivo(cultivoId, db)!;
    if (p.fase !== null && Number(p.fuera) === 1) {
      // Una fase que se pasa fuera de la caja: no hay perfil que aplicar, el cultivo sale de ella.
      db.prepare("UPDATE programaciones SET estado = 'aplicada', detalle = ?, actualizada_en = ? WHERE id = ?").run("Fase fuera de la caja: no se aplica ningún perfil.", hasta, p.id);
      sacarDeLaCaja(cultivo.id, Math.min(p.cuando, hasta), db);
      anotar(cultivo.id, { tipo: "fase", texto: `${etiquetaFase(p.fase, p.vuelta)}: fuera de la caja (programado)`, ts: Math.max(p.cuando, cultivo.inicio) }, db);
      tareasAlEntrarEnFase(p, zona, hasta, db);
      continuarRecorrido(p, zona, hasta, db);
      continue;
    }
    if (cultivo.fuera_desde !== null) volverALaCaja(cultivo.id, Math.min(p.cuando, hasta), db);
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

/**
 * Los sucesos de una caja de plantas entre `inicio` y `fin`: la hora de la placa, una vez al día, y
 * las consignas y la luz de cada fase, a la hora en que toca. `perfilA` y `opcionesA` dan el perfil
 * y las opciones del simulador (simulador/escenarios-plantas.ts) en cada instante.
 */
export function sucesosDePlantas(
  sim: EstacionSimulada,
  { inicio, fin, zona, perfilA, opcionesA }: {
    inicio: number;
    fin: number;
    zona: string;
    perfilA: (ts: number) => string;
    opcionesA: (ts: number) => Partial<OpcionesSimulador>;
  },
): Suceso[] {
  const sucesos: Suceso[] = [];
  for (let ts = inicio + 3_600; ts <= fin; ts += 3_600) {
    if (perfilA(ts) !== perfilA(ts - 3_600)) {
      sucesos.push({
        ts,
        hacer: () => {
          const { consignasDeArranque, luzDeArranque } = opcionesA(ts);
          sim.aplicarConsignas({ ...sim.consignas, ...structuredClone(consignasDeArranque) });
          Object.assign(sim.funciones.luz, luzDeArranque);
        },
      });
    }
    if ((ts - inicio) % DIA_S === 0) sucesos.push({ ts, hacer: () => sim.reloj.poner(horaDeLaWeb(ts * 1000, zona), sim.uptime_s) });
  }
  return sucesos;
}

/** Lo que `sembrarCultivoDePlantas` pone en una caja de plantas, además de la especie y los días de `ESTACIONES_DEMOSTRACION`. */
interface CultivoDePlantas {
  datos: Omit<Parameters<typeof crearCultivoConReceta>[1], "especie" | "tipo" | "inicio">;
  tema: TemaFoto;
  /** Su diario: el día del cultivo (0 es el de la siembra), la hora y, si la lleva, su foto. */
  diario: (Omit<NuevaAnotacion, "ts"> & { dia: number; hora: number; foto?: number })[];
}

/**
 * El cultivo de una caja de plantas, con la receta de serie de su especie desde el día en que
 * empezó: sus cambios de fase, a su hora; las tareas de cada fase, hechas la tarde del día en que
 * vencían (quedan las de hoy en adelante), y su diario.
 */
function sembrarCultivoDePlantas(
  estacionId: number,
  especie: EspecieDeSerie,
  empezado: number,
  hoy: number,
  { datos, tema, diario }: CultivoDePlantas,
  fin: number,
  zona: string,
  db: DatabaseSync,
): number {
  const { cultivo } = crearCultivoConReceta(
    estacionId,
    { ...datos, especie: especie.cientifico, tipo: especie.tipo, inicio: empezado },
    especie.receta!,
    zona,
    empezado,
    db,
  );
  const siguienteFase = db.prepare("SELECT MIN(cuando) AS ts FROM programaciones WHERE cultivo_id = ? AND estado = 'pendiente' AND cuando <= ?");
  const vencida = db.prepare("SELECT id, vence FROM tareas WHERE cultivo_id = ? AND hecha_en IS NULL AND borrada_en IS NULL AND vence < ? ORDER BY vence, id LIMIT 1");
  for (;;) {
    const { ts: fase } = siguienteFase.get(cultivo.id, fin) as { ts: number | null };
    for (;;) {
      const t = vencida.get(cultivo.id, Math.min(hoy, fase ?? hoy)) as { id: number; vence: number } | undefined;
      if (!t) break;
      completarTarea(t.id, zona, Math.max(empezado, t.vence + 18 * 3_600), db);
    }
    if (fase === null) break;
    aplicarFases(cultivo.id, fase, zona, db);
  }
  // Lo que cada cambio de fase retiró de la anterior: aquí solo llenaría la papelera.
  db.prepare("DELETE FROM tareas WHERE cultivo_id = ? AND borrada_en IS NOT NULL").run(cultivo.id);
  const p = partesLocales(empezado, zona);
  for (const { dia, hora, foto, ...a } of diario) {
    const anotacion = { ...a, ts: instanteLocal(p.anio, p.mes, p.dia + dia, hora, zona) };
    if (foto === undefined) anotar(cultivo.id, anotacion, db);
    else anotarConFotosDeDemostracion(cultivo.id, anotacion, [foto], db, { tema });
  }
  return cultivo.id;
}

/** Los cultivos de las cajas de plantas, por caja. */
const PLANTAS_DEMOSTRACION: Record<"caja3" | "caja4", CultivoDePlantas> = {
  caja3: {
    datos: {
      nombre: CULTIVOS_DEMOSTRACION.albahaca,
      sustrato: "Fibra de coco y perlita",
      sustrato_g: 2400,
      ejemplares: 4,
      notas: "Cultivo de ejemplo en el armario de plantas.",
      origen: { tipo: "lote", proveedor: "Semillas del Valle", referencia: "Albahaca genovesa, sobre 2026-04", fecha: null },
    },
    tema: "hojas",
    diario: [
      { dia: 0, hora: 10, tipo: "nota", texto: "Sembradas seis semillas en cuatro macetas, tapadas con film.", etiquetas: ["siembra"] },
      { dia: 6, hora: 19, tipo: "nota", texto: "Han nacido todas: fuera el film." },
      { dia: 20, hora: 19, tipo: "nota", texto: "Segundo par de hojas. Se deja una planta por maceta.", etiquetas: ["aclareo"], foto: 1 },
      { dia: 21, hora: 19, tipo: "medida", medida: "altura", valor: 6, ejemplar: "Maceta 1" },
      { dia: 21, hora: 19, tipo: "medida", medida: "altura", valor: 5, ejemplar: "Maceta 2" },
      { dia: 28, hora: 19, tipo: "medida", medida: "altura", valor: 9.5, ejemplar: "Maceta 1" },
      { dia: 28, hora: 19, tipo: "medida", medida: "altura", valor: 7.5, ejemplar: "Maceta 2" },
      { dia: 33, hora: 20, tipo: "incidencia", texto: "Mosquitas negras en la tierra de dos macetas: trampa amarilla y menos riego." },
      { dia: 36, hora: 19, tipo: "medida", medida: "altura", valor: 15, ejemplar: "Maceta 1" },
      { dia: 36, hora: 19, tipo: "medida", medida: "altura", valor: 12, ejemplar: "Maceta 2" },
      { dia: 41, hora: 19, tipo: "nota", texto: "Despuntadas por encima del tercer nudo.", etiquetas: ["poda"], foto: 2 },
      { dia: 48, hora: 19, tipo: "medida", medida: "altura", valor: 22.5, ejemplar: "Maceta 1" },
      { dia: 48, hora: 19, tipo: "medida", medida: "altura", valor: 18, ejemplar: "Maceta 2" },
      { dia: 50, hora: 19, tipo: "cosecha", texto: "Primer corte: las puntas de las cuatro.", peso_g: 85, cantidad: 3, unidad: "manojos", foto: 4 },
    ],
  },
  caja4: {
    datos: {
      nombre: CULTIVOS_DEMOSTRACION.brotes,
      sustrato: "Manta de cáñamo",
      ejemplares: 2,
      semilla_g: 20,
      notas: "Cultivo de ejemplo de brotes, de una sola siega.",
      origen: { tipo: "lote", proveedor: "Semillas del Valle", referencia: "Rabanito rosa, saco 2026-09", fecha: null },
    },
    tema: "brotes",
    diario: [
      { dia: 0, hora: 10, tipo: "nota", texto: "Dos bandejas sembradas, a oscuras y con peso encima.", etiquetas: ["siembra"] },
      { dia: 2, hora: 19, tipo: "nota", texto: "Destapadas: tallos blancos y cotiledones aún amarillos.", etiquetas: ["destapado"] },
      { dia: 4, hora: 19, tipo: "nota", texto: "Ya verdes y de unos 4 cm. Riego por debajo.", foto: 3 },
    ],
  },
};

/**
 * La planta de colección: una orquídea que lleva en la casa desde hace `ORQUIDEA_DIAS` días y
 * comparte el armario de la albahaca. No se cosecha: su diario son notas, medidas e incidencias.
 */
const ORQUIDEA_DIAS = 200;
const ORQUIDEA_DEMOSTRACION: CultivoDePlantas = {
  datos: {
    nombre: CULTIVOS_DEMOSTRACION.orquidea,
    sustrato: "Corteza de pino y esfagno",
    ejemplares: 1,
    notas: "Planta de colección de ejemplo: no se cosecha ni se cierra al acabar un ciclo. Comparte el armario con la albahaca, que es la que manda en sus consignas.",
    origen: { tipo: "lote", proveedor: "Vivero del Valle", referencia: "Comprada en flor, maceta de 12 cm", fecha: null },
  },
  tema: "hojas",
  diario: [
    { dia: 0, hora: 11, tipo: "nota", texto: "Llega en flor. A la balda de arriba, lejos del foco." },
    { dia: 45, hora: 19, tipo: "nota", texto: "Se cae la última flor. Vara cortada por encima del segundo nudo.", etiquetas: ["poda"] },
    { dia: 90, hora: 19, tipo: "nota", texto: "Raíz nueva con la punta verde y una hoja asomando.", etiquetas: ["riego"] },
    { dia: 120, hora: 20, tipo: "incidencia", texto: "Cochinilla en la axila de una hoja: retirada con alcohol." },
    { dia: 150, hora: 19, tipo: "medida", medida: "altura", valor: 14, ejemplar: "Hoja nueva" },
    { dia: 190, hora: 19, tipo: "medida", medida: "altura", valor: 19, ejemplar: "Hoja nueva" },
  ],
};

type EspecieDeSerie = (typeof ESPECIES)[number];

/** La especie de serie de una clave de `EstacionDemostracion.cultivo`. */
function especieDe(clave: string): EspecieDeSerie {
  const e = ESPECIES.find((x) => x.clave === clave);
  if (!e?.receta) throw new Error(`La especie «${clave}» no tiene receta de serie`);
  return e;
}

/**
 * Los disparos que habría tenido una regla de acción «crear una tarea» entre su alta y `fin`
 * (`ensayarRegla`, la misma evaluación que el motor), apuntados como los apunta el motor
 * (src/lib/reglas.ts, `ejecutar`): la tarea, la fila de `regla_disparos` con lo que hizo y el
 * estado del sujeto. Devuelve las tareas creadas.
 */
function dispararEnElHistorico(regla: Regla, fin: number, zona: string, db: DatabaseSync): number[] {
  const accion = regla.acciones.find((a) => a.tipo === "tarea");
  if (!accion || accion.tipo !== "tarea" || regla.acciones.length !== 1) throw new Error("Solo reglas con una acción de tarea.");
  const sujetos = new Map(sujetosDe(regla, db).map((s) => [s.cultivo ? `${s.cultivo} (${s.caja})` : s.caja, s]));
  const dias = Math.ceil((fin - regla.vigente_desde) / DIA_S) + 1;
  const tareas: number[] = [];
  for (const d of ensayarRegla(regla, fin, db, dias).disparos) {
    const s = sujetos.get(d.sujeto);
    if (!s || d.ts < regla.vigente_desde) continue;
    const titulo = rellenarTexto(accion.titulo, { caja: s.caja, cultivo: s.cultivo, valor: d.valor, regla: regla.nombre });
    const tarea = crearTarea(
      {
        tipo: accion.tipo_tarea,
        titulo,
        detalle: `Creada por la regla «${regla.nombre}»${d.valor ? `: ${d.valor}` : ""}.`,
        cultivo_id: s.cultivo_id,
        estacion_id: s.cultivo_id === null ? s.estacion_id : null,
        vence: accion.plazo_dias === null ? null : sumarDias(d.ts, accion.plazo_dias, zona),
      },
      zona,
      d.ts,
      db,
    );
    tareas.push(tarea.id);
    db.prepare("INSERT INTO regla_disparos (regla_id, ts, sujeto, estacion_id, cultivo_id, valor, resultados) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      regla.id,
      d.ts,
      d.sujeto,
      s.estacion_id,
      s.cultivo_id,
      d.valor,
      JSON.stringify([{ accion: "tarea", ok: true, detalle: `Tarea «${tarea.titulo}» (#${tarea.id})` }]),
    );
    db.prepare(
      `INSERT INTO regla_estados (regla_id, sujeto, armada, ultimo_disparo) VALUES (?, ?, 1, ?)
       ON CONFLICT (regla_id, sujeto) DO UPDATE SET ultimo_disparo = excluded.ultimo_disparo`,
    ).run(regla.id, s.clave, d.ts);
  }
  return tareas;
}

/**
 * Quita lo de demostración que no cuelga de las estaciones (lo demás se va con ellas): la
 * receta (con su consumo) y el perfil propio de su reposo, los insumos (con sus movimientos y sus tareas de compra) y las
 * reglas, todo por su nombre fijo.
 */
function quitarDemostracion(db: DatabaseSync): void {
  const insumos = Object.values(INSUMOS_DEMOSTRACION);
  const marcas = insumos.map(() => "?").join(", ");
  db.prepare(`DELETE FROM tareas WHERE insumo_id IN (SELECT id FROM insumos WHERE nombre IN (${marcas}))`).run(...insumos);
  db.prepare(`DELETE FROM insumos WHERE nombre IN (${marcas})`).run(...insumos);
  const receta = db.prepare("SELECT id FROM recetas WHERE nombre = ?").get(RECETA_DEMOSTRACION) as { id: number } | undefined;
  if (receta) eliminarReceta(receta.id, db);
  db.prepare("DELETE FROM perfiles WHERE nombre = ?").run(PERFIL_DEMOSTRACION);
  const reglas = Object.values(REGLAS_DEMOSTRACION);
  db.prepare(`DELETE FROM reglas WHERE nombre IN (${reglas.map(() => "?").join(", ")})`).run(...reglas);
}

/**
 * Las alertas de caja2 para el centro de alertas (/actividad/alertas), como las deja el motor:
 * - resueltas, sacadas del registro de eventos: el corte de WiFi («sin conexión», grave) y el
 *   fallo pasajero del SCD40, cada una activada tras su espera por defecto
 *   (`ALERTAS_POR_DEFECTO`) y resuelta al volver;
 * - el depósito por rellenar, pospuesto hasta `hasta_s`. Es uno pequeño, de 1 h de atomizador
 *   (caja2 gasta casi una al día), para que toque ya con dos días de histórico; si caja2 aún no
 *   lleva esas horas, no se crea: el motor tampoco la daría.
 */
function sembrarAlertas(
  estacionId: number,
  ahora_s: number,
  hasta_s: number,
  db: DatabaseSync,
): { resueltas: number[]; pospuesta: number | null } {
  const insertar = db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en, notificada_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const eventoTs = (tipo: string) =>
    (db.prepare("SELECT MIN(ts) AS ts FROM eventos WHERE estacion_id = ? AND tipo = ?").get(estacionId, tipo) as { ts: number | null }).ts;
  const resueltas: number[] = [];
  const resuelta = (regla: string, clave: string, gravedad: "aviso" | "grave", titulo: string, mensaje: string, desde: number, hasta: number, esperaMs: number | null) => {
    // Con la regla apagada, el motor no la habría dado.
    if (esperaMs === null) return;
    const activada = desde + Math.round(esperaMs / 1000);
    if (activada >= hasta) return;
    resueltas.push(Number(insertar.run(estacionId, regla, clave, "resuelta", gravedad, titulo, mensaje, desde, activada, hasta, activada).lastInsertRowid));
  };
  const corte = eventoTs("desconexion");
  const vuelta = eventoTs("reconexion");
  if (corte !== null && vuelta !== null) {
    resuelta("desconectada", "", "grave", "sin conexión", "La estación no responde: sin respuesta", corte, vuelta, ALERTAS_POR_DEFECTO.desconexionMs);
  }
  const fallo = eventoTs("fallo_sensor_inicio");
  const arreglo = eventoTs("fallo_sensor_fin");
  if (fallo !== null && arreglo !== null) {
    resuelta(
      "fallo_sensor",
      "scd40",
      "grave",
      "fallo del sensor SCD40",
      `${nombreOrigenFallo("scd40")}: El SCD40 no responde en 0x62 (sin_respuesta)`,
      fallo,
      arreglo,
      ALERTAS_POR_DEFECTO.sensorMs,
    );
  }

  guardarDuracionDeposito(estacionId, 1, db);
  const deposito = estadoMantenimiento(estacionId, { db, ahora: ahora_s * 1000 }).find((e) => e.tipo === "deposito");
  let pospuesta: number | null = null;
  if (deposito?.vencido) {
    const { titulo, mensaje } = textosVencido(deposito);
    // Activa desde hace un día: la persona la vio venir y la dejó para mañana.
    const desde = ahora_s - 86_400;
    const id = Number(
      insertar.run(estacionId, "mantenimiento", "deposito", "activa", "aviso", titulo, mensaje, desde, desde, null, desde).lastInsertRowid,
    );
    pospuesta = posponerAlerta(id, hasta_s, { ahora_s: ahora_s - 3_600, db })?.id ?? null;
  }
  return { resueltas, pospuesta };
}

/**
 * Los mantenimientos vencidos de una estación, como alertas activas sin ver, tal como las da el
 * motor (src/lib/alertas.ts) en su primera vuelta: desde ahora, ya avisadas y con los mismos
 * textos. El motor las encuentra al arrancar y las deja como están. Devuelve sus ids.
 */
export function sembrarMantenimientoVencido(estacionId: number, ahora_s: number, db: DatabaseSync): number[] {
  const insertar = db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, notificada_en)
     VALUES (?, 'mantenimiento', ?, 'activa', 'aviso', ?, ?, ?, ?, ?)`,
  );
  return estadoMantenimiento(estacionId, { db, ahora: ahora_s * 1000 })
    .filter((e) => e.vencido)
    .map((e) => {
      const { titulo, mensaje } = textosVencido(e);
      return Number(insertar.run(estacionId, e.tipo, titulo, mensaje, ahora_s, ahora_s, ahora_s).lastInsertRowid);
    });
}

/**
 * La composición de la caja ampliada: la pieza del catálogo de cada salida añadida (lo que la
 * enciende y lo que la conmuta) y su historial, como lo dejaría la web: las cuatro salidas
 * añadidas al principio del histórico y, a mitad, el tercer atomizador pasa de un KY-019 a un
 * MOSFET (cambio probado después con la prueba de salidas). La última foto queda como vista.
 */
function sembrarComposicion(estacionId: number, sim: EstacionSimulada, inicio: number, dias: number, db: DatabaseSync): void {
  const modelo = modeloDeEstacion(sim.composicion());
  const alta = inicio + 3_600;
  const cambio = inicio + Math.floor((dias * DIA_S) / 2) + 2 * 3_600;
  const ids = SALIDAS_AMPLIADAS.map((s) => s.id) as string[];
  const solo = (foto: Foto): Foto => Object.fromEntries(Object.entries(foto).filter(([id]) => ids.includes(id)));
  // Al principio: con un KY-019 en el tercer atomizador.
  for (const s of SALIDAS_AMPLIADAS) {
    guardarPieza(estacionId, { elemento: s.id, rol: "carga", pieza: s.carga }, alta, db);
    guardarPieza(estacionId, { elemento: s.id, rol: "conmutador", pieza: s.id === "atomizador_c" ? "ky-019" : s.conmutador }, alta, db);
  }
  const fotoAlta = solo(fotoDe(modelo, leerPiezas(estacionId, db)));
  // El tercer atomizador empezó con el relé: así lo vio la placa entonces.
  fotoAlta.atomizador_c = { ...fotoAlta.atomizador_c, conmutador: "rele" };
  registrarCambios(
    estacionId,
    ids.map((id) => ({ elemento: id, antes: null, despues: fotoAlta[id] ?? null })),
    "web",
    alta,
    db,
  );
  // A mitad: el MOSFET.
  const antes = fotoDe(modelo, leerPiezas(estacionId, db));
  antes.atomizador_c = fotoAlta.atomizador_c;
  guardarPieza(estacionId, { elemento: "atomizador_c", rol: "conmutador", pieza: "mosfet-modulo", notas: "Cambiado por un MOSFET: el relé hacía clic con cada ráfaga" }, cambio, db);
  const despues = fotoDe(modelo, leerPiezas(estacionId, db));
  registrarCambios(estacionId, [{ elemento: "atomizador_c", antes: antes.atomizador_c, despues: despues.atomizador_c }], "web", cambio, db);
  marcarProbado(estacionId, "atomizador_c", cambio + 600, db);
  guardarFotoVista(estacionId, despues, cambio, db);
}

/**
 * Las opciones del simulador de una estación de demostración: las mismas para la siembra y
 * para las estaciones vivas del modo demo (src/lib/demo-arranque.ts), para que la web las
 * reconozca como las sembradas.
 */
export function opcionesSimuladorDemostracion(d: EstacionDemostracion): OpcionesSimulador {
  return {
    ...(d.cultivo ? opcionesDeCultivo(d.cultivo) : {}),
    nombre: d.nombre,
    conCalentador: d.conCalentador,
    semilla: d.semilla,
    ambiente: "ciclo",
    // caja1, la ampliada: sus salidas añadidas y el flotador que pide la bomba.
    ...(d.nombre === "caja1"
      ? {
          salidasExtra: SALIDAS_AMPLIADAS.map(({ id, funcion, pin, conmutador }) => ({
            id,
            funcion,
            pin,
            conmutador: piezaConmutador(conmutador)?.conmutador ?? "sin_declarar",
          })),
          sensorDeposito: true,
        }
      : {}),
  };
}

/** Siembra la base. Lanza `BaseConDatos` si ya tiene estaciones y no se pide `forzar`. */
export function sembrar(db: DatabaseSync, opciones: OpcionesSembrado = {}): ResultadoSembrado {
  const dias = opciones.dias ?? DIAS_POR_DEFECTO;
  if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_MAXIMOS) throw new Error(`dias: entre 1 y ${DIAS_MAXIMOS}`);
  const zona = opciones.zona ?? zonaHoraria();
  // Hasta el último minuto cerrado: así la siguiente lectura del recolector no choca.
  const fin = Math.floor((opciones.ahora_s ?? Date.now() / 1000) / MINUTO_S) * MINUTO_S;
  const inicio = fin - dias * DIA_S;

  // Días de calendario contados desde el de `fin`, en la zona: `elDia(-2, 9)` son las 09:00 de anteayer.
  const pf = partesLocales(fin, zona);
  const elDia = (n: number, hora: number, minuto = 0) => instanteLocal(pf.anio, pf.mes, pf.dia + n, hora, zona, minuto);

  const demos: readonly EstacionDemostracion[] = ESTACIONES_DEMOSTRACION;
  /** Cuándo empezó el cultivo de una caja de plantas: a las 9:00 del día que toca. */
  const empezadoEn = (d: EstacionDemostracion) => elDia(-d.cultivo!.dias, 9);
  /** Desde cuándo hay histórico de una caja: la de plantas, nunca antes de empezar su cultivo. */
  const inicioDe = (d: EstacionDemostracion) =>
    Math.max(inicio, d.cultivo ? empezadoEn(d) : inicio, d.diasDeHistorico === undefined ? inicio : fin - d.diasDeHistorico * DIA_S);
  /** Una caja de plantas como estaba en `ts`: con menos crecido y las consignas y la luz de su fase. */
  const plantasA = (d: EstacionDemostracion, ts: number) =>
    opcionesDeCultivo({ especie: d.cultivo!.especie, dias: Math.max(0, ts - empezadoEn(d)) / DIA_S });

  const sims = demos.map(
    (d) => new EstacionSimulada({ ...opcionesSimuladorDemostracion(d), ...(d.cultivo ? plantasA(d, inicioDe(d)) : {}) }),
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
    quitarDemostracion(db);

    const estaciones: ResultadoSembrado["estaciones"] = [];

    for (const [i, demo] of demos.entries()) {
      const sim = sims[i];
      const inicio = inicioDe(demo);
      // El reloj de la simulación empieza a medianoche: se adelanta a la hora local del
      // inicio para que el aire de fuera siga el día y la noche de verdad.
      const p = partesLocales(inicio, zona);
      const segundoDelDia = p.hora * 3600 + p.minuto * 60 + p.segundo;
      // La hora de pared que le pone la web (la luz de caja1 va con horario).
      const ponerHora = (ts: number) => sim.reloj.poner(horaDeLaWeb(ts * 1000, zona), sim.uptime_s);
      ponerHora(inicio - CALENTAMIENTO_S);
      // Media hora de arranque antes del inicio, sin guardar: la caja llega ya regulada.
      sim.reloj_s = (segundoDelDia - CALENTAMIENTO_S + DIA_S) % DIA_S;
      for (let s = 0; s < CALENTAMIENTO_S; s++) sim.paso(1);
      const direccion = opciones.direcciones?.[demo.nombre] ?? demo.direccion;
      const { estacion } = guardarEstacion(sim.info(), direccion, "manual", db);
      // El alta se anota con la hora de ahora: se lleva al principio del histórico (el evento
      // y la fecha de la estación, de la que cuentan los mantenimientos que nunca se han hecho).
      const alta = db.prepare("SELECT id FROM eventos WHERE estacion_id = ? AND tipo = 'alta'").get(estacion.id) as
        | { id: number }
        | undefined;
      fecharEvento(alta?.id ?? null, inicio, db);
      db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date(inicio * 1000).toISOString(), estacion.id);
      if (demo.nombre === "caja1") {
        // Lo que gasta cada salida, para que la actividad estime energía y agua
        // (src/lib/actividad.ts); caja2 se queda sin, para ver la invitación a ponerlo.
        const consumo = db.prepare("INSERT INTO consumo_salidas (estacion_id, salida, potencia_w, caudal_ml_h) VALUES (?, ?, ?, ?)");
        consumo.run(estacion.id, "atomizador_a", 2, 300);
        consumo.run(estacion.id, "atomizador_b", 2, 300);
        consumo.run(estacion.id, "ventilador", 3, null);
        for (const s of SALIDAS_AMPLIADAS) consumo.run(estacion.id, s.id, s.potencia_w, s.caudal_ml_h);
      }

      if (demo.nombre === "caja3") {
        // Lo que daría un medidor PAR bajo su foco, para que se vea la luz diaria (src/lib/dli.ts); cifras de ejemplo.
        guardarLamparas(estacion.id, { foco: { medida: { lux: 12_000, ppfd: 200 }, tipo: null, ppfd_100: 200 } }, db);
      }

      const sucesos: Suceso[] = [];
      // Como el recolector: la hora se vuelve a poner cada día (y así sigue los cambios de hora).
      if (demo.cultivo) {
        const receta = especieDe(demo.cultivo.especie).receta!;
        const perfilA = (ts: number) => perfilPorDias(receta, Math.max(0, ts - empezadoEn(demo)) / DIA_S);
        sucesos.push(...sucesosDePlantas(sim, { inicio, fin, zona, perfilA, opcionesA: (ts) => plantasA(demo, ts) }));
      } else {
        for (let d = 1; d < dias; d++) sucesos.push({ ts: inicio + d * DIA_S, hacer: () => ponerHora(inicio + d * DIA_S) });
      }
      if (demo.nombre === "caja1") sembrarComposicion(estacion.id, sim, inicio, dias, db);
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
            anotarCambioConsignas(estacion.id, anteriores, nuevas, cuando, db);
          },
        });
      } else if (demo.nombre === "caja2") {
        // Un corte de WiFi de tres horas (hueco en el histórico) y un fallo pasajero del SCD40.
        const desde = inicio + Math.floor(dias / 3) * DIA_S + 2 * 3600;
        desconexion = { desde, hasta: desde + 3 * 3600 };
        const corte = desconexion;
        const evento = (ts: number, e: Parameters<typeof anotarEvento>[1]) => anotarEvento(estacion.id, e, ts, db);
        sucesos.push(
          {
            ts: corte.desde,
            hacer: () =>
              evento(corte.desde, {
                tipo: "desconexion",
                gravedad: "grave",
                mensaje: "Deja de responder: sin respuesta (datos de demostración)",
                datos: { error: "sin respuesta", ultima_respuesta_s: corte.desde },
              }),
          },
          {
            ts: corte.hasta,
            hacer: () =>
              evento(corte.hasta, {
                tipo: "reconexion",
                gravedad: "info",
                mensaje: "Vuelve a responder tras 3 h",
                datos: { sin_respuesta_s: corte.hasta - corte.desde },
              }),
          },
        );
        const fallo = inicio + Math.max(1, Math.floor((dias * 2) / 3)) * DIA_S - 6 * 3600;
        sucesos.push(
          {
            ts: fallo,
            hacer: () => {
              sim.fallar("scd40", true);
              evento(fallo, {
                tipo: "fallo_sensor_inicio",
                gravedad: "aviso",
                mensaje: "SCD40: El SCD40 no responde en 0x62",
                datos: { sensor: "scd40", codigo: "sin_respuesta", mensaje: "El SCD40 no responde en 0x62" },
              });
            },
          },
          {
            ts: fallo + 20 * 60,
            hacer: () => {
              sim.fallar("scd40", false);
              evento(fallo + 20 * 60, {
                tipo: "fallo_sensor_fin",
                gravedad: "info",
                mensaje: "SCD40: vuelve a leer bien tras 20 min",
                datos: { sensor: "scd40", codigo: "sin_respuesta", duracion_s: 20 * 60 },
              });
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
      if (!demo.cultivo) ponerAlDiaMicelio(estacion.id, fin, db);
      estaciones.push({ id: estacion.id, nombre: estacion.nombre, lecturas, horas });
    }

    const [caja1, caja2] = estaciones;
    // Lo que en la web abre su propia transacción va por aquí (ver `anidable`).
    const dbt = anidable(db);
    // `dia(3)` es la medianoche de dentro de tres días (la fecha de una tarea).
    const dia = (n: number) => sumarDias(fin, n, zona);
    // Lo que tiene que estar en un día ya pasado aunque el histórico sea de un día: como muy tarde, ayer a mediodía.
    const antesDeHoy = (ts: number) => Math.min(ts, elDia(-1, 12));

    // Cultivos: uno cerrado en caja1 (la primera mitad, con tres oleadas), del lote de un proveedor.
    const mitad = Math.max(1, Math.floor(dias / 2));
    const loteGirgola = { tipo: "lote" as const, proveedor: "Micelios del Valle", referencia: "PO-117, grano de centeno", fecha: inicio - 12 * DIA_S };
    const cerrado = crearCultivo(
      caja1.id,
      {
        nombre: CULTIVOS_DEMOSTRACION.cerrado,
        especie: "Pleurotus ostreatus",
        sustrato: "Paja de trigo pasteurizada",
        sustrato_g: 5000,
        inicio,
        notas: "Cultivo de ejemplo sembrado por npm run sembrar.",
        origen: loteGirgola,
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
      // Lo que pesa el bloque, que baja con cada oleada: se compara con el de su mismo lote, abajo.
      ...[5000, 4650, 3500, 2700, 2300].map((valor, i) => ({ tipo: "medida" as const, ts: enCaja1(0.05 + i * 0.22), medida: "peso", valor, unidad_medida: "g" })),
    ];
    for (const a of diarioCerrado) anotar(cerrado.id, a, db);
    cerrarCultivo(cerrado.id, inicio + mitad * DIA_S, db, {
      motivo: "agotado",
      valoracion: "Tres oleadas; la tercera, floja. La próxima vez, rehidratar el bloque entre oleadas.",
    });

    // En caja2, antes del shiitake: otro del mismo lote y una división del de caja1, los dos
    // cerrados (con el de caja1 son tres gírgolas cerradas: el tablero ya saca medias).
    const inicioEnCurso = fin - Math.max(1, Math.floor(dias / 3)) * DIA_S;
    const antesDelShiitake = (fraccion: number) => inicio + Math.floor((inicioEnCurso - inicio) * fraccion);
    const deLote = crearCultivo(
      caja2.id,
      {
        nombre: CULTIVOS_DEMOSTRACION.deLote,
        especie: "Pleurotus ostreatus",
        sustrato: "Paja de trigo pasteurizada",
        sustrato_g: 4000,
        inicio: antesDelShiitake(0),
        notas: "Del mismo lote de grano que la gírgola de caja1.",
        origen: loteGirgola,
      },
      db,
    );
    for (const a of [
      { tipo: "nota" as const, ts: antesDelShiitake(0.02), texto: "Bloques del segundo lote colocados." },
      { tipo: "cosecha" as const, ts: antesDelShiitake(0.25), texto: "Primera oleada", peso_g: 700, oleada: 1 },
      { tipo: "cosecha" as const, ts: antesDelShiitake(0.4), texto: "Segunda oleada", peso_g: 380, oleada: 2 },
      ...[4000, 3700, 2750, 2200].map((valor, i) => ({ tipo: "medida" as const, ts: antesDelShiitake(0.03 + i * 0.13), medida: "peso", valor, unidad_medida: "g" })),
    ]) {
      anotar(deLote.id, a, db);
    }
    cerrarCultivo(deLote.id, antesDelShiitake(0.45), db, { motivo: "terminado" });
    const hijo = crearCultivo(
      caja2.id,
      {
        nombre: CULTIVOS_DEMOSTRACION.hijo,
        especie: "Pleurotus ostreatus",
        sustrato: "Paja de trigo pasteurizada",
        sustrato_g: 2000,
        inicio: antesDelShiitake(0.5),
        notas: "Medio bloque de la gírgola de caja1, para probarlo en la otra caja.",
        origen: { tipo: "cultivo", cultivo_id: cerrado.id, relacion: "division" },
      },
      db,
    );
    for (const a of [
      { tipo: "incidencia" as const, ts: antesDelShiitake(0.7), texto: "Moho verde en una esquina del bloque." },
      { tipo: "cosecha" as const, ts: antesDelShiitake(0.8), texto: "Una oleada corta", peso_g: 260, oleada: 1 },
    ]) {
      anotar(hijo.id, a, db);
    }
    cerrarCultivo(hijo.id, antesDelShiitake(0.95), db, {
      motivo: "contaminado",
      valoracion: "El moho volvió tras la cosecha. Partir el bloque en una mesa limpia y con alcohol.",
    });

    // El shiitake en curso en caja2 (el que manda en sus consignas), de un lote de otro proveedor.
    const enCurso = crearCultivo(
      caja2.id,
      {
        nombre: CULTIVOS_DEMOSTRACION.enCurso,
        especie: "Lentinula edodes",
        sustrato: "Serrín de roble suplementado",
        sustrato_g: 3000,
        inicio: inicioEnCurso,
        notas: "Cultivo de ejemplo en curso.",
        origen: { tipo: "lote", proveedor: "Hongos del Bierzo", referencia: "LE-3782", fecha: inicioEnCurso - 30 * DIA_S },
      },
      db,
    );
    const enCaja2 = (fraccion: number) => inicioEnCurso + Math.floor((fin - inicioEnCurso) * fraccion);
    anotar(enCurso.id, { tipo: "nota", ts: enCaja2(0.05), texto: "Bloques sin la bolsa y a la caja." }, db);
    // Una nota repetida por error, que va a la papelera.
    const repetida = anotar(enCurso.id, { tipo: "nota", ts: enCaja2(0.06), texto: "Bloques sin la bolsa y a la caja (repetida)." }, db);
    eliminarAnotacion(repetida.id, db, Math.min(fin, repetida.ts + 3600));
    anotar(enCurso.id, { tipo: "fase", ts: enCaja2(0.4), texto: "Choque de frío hecho." }, db);
    anotarConFotosDeDemostracion(enCurso.id, { tipo: "cosecha", ts: enCaja2(0.8), texto: "Primeras setas", peso_g: 150 }, [3], dbt, {
      grande: true,
    });
    // Un cambio de perfil programado a mano para dentro de tres días y otro cancelado (en la papelera).
    const programadas = elDia(-1, 20);
    programar(enCurso.id, { perfil: "predefinido:shiitake", cuando: elDia(3, 9) }, programadas, db);
    const cancelada = programar(enCurso.id, { perfil: "predefinido:incubacion", cuando: elDia(1, 9) }, programadas, db);
    cancelarProgramacion(cancelada.id, programadas + 300, db);

    // Receta propia con bucle de oleadas (como la predefinida «Gírgola por oleadas», con un
    // reposo de cinco días) y un cultivo que la sigue en caja2, inoculado con el de caja1:
    // incubación de hace 21 días, primera fructificación, cosecha hace 7, reposo y, desde
    // anteayer, la 2.ª vuelta de fructificación. No manda en la caja (manda el shiitake).
    // El reposo entre oleadas con un perfil propio: fresco de noche y algo menos húmedo que la
    // fructificación, para que /perfiles enseñe uno con descripción, noche y una receta que lo usa.
    const reposo = crearPerfil(
      {
        nombre: PERFIL_DEMOSTRACION,
        descripcion: "Perfil de ejemplo de npm run sembrar: el bloque descansa entre dos oleadas, algo más seco y con poca renovación.",
        consignas: {
          humedad: { objetivo_pct: 85, banda_pct: 5 },
          co2: { maximo_ppm: 2000 },
          temperatura: { objetivo_c: 20, banda_c: 1.5 },
          renovacion: { periodo_s: 1800, duracion_s: 30 },
        },
        noche: {
          activa: true,
          dia_desde: "8:00",
          noche_desde: "21:00",
          consignas: {
            humedad: { objetivo_pct: 85, banda_pct: 5 },
            co2: { maximo_ppm: 2000 },
            temperatura: { objetivo_c: 17, banda_c: 1.5 },
            renovacion: { periodo_s: 1800, duracion_s: 30 },
          },
        },
      },
      dbt,
    );
    const receta = guardarReceta(
      {
        nombre: RECETA_DEMOSTRACION,
        especie: "girgola",
        descripcion: "Receta de ejemplo de npm run sembrar: tras cada cosecha, cinco días de reposo y otra oleada, hasta tres.",
        fases: [
          {
            nombre: "Incubación",
            clase: "arranque",
            perfil: "predefinido:incubacion",
            dias: 10,
            tareas: [
              { titulo: "Revisar si hay contaminación", tipo: "cultivo", dia: 3, repetir_dias: null },
              { titulo: "Revisar cómo va la colonización", tipo: "cultivo", dia: 7, repetir_dias: null },
            ],
          },
          {
            nombre: "Fructificación",
            clase: "produccion",
            perfil: "predefinido:girgola",
            dias: null,
            tareas: [
              { titulo: "Abrir la bolsa y pulverizar", tipo: "cultivo", dia: 0, repetir_dias: null },
              { titulo: "Revisar si salen primordios", tipo: "cultivo", dia: 4, repetir_dias: null },
            ],
          },
          {
            nombre: "Reposo",
            clase: "reposo",
            perfil: reposo.id,
            dias: 5,
            tareas: [{ titulo: "Rehidratar el bloque si ha perdido peso", tipo: "cultivo", dia: 0, repetir_dias: null }],
          },
          {
            nombre: "Bloque agotado",
            clase: "final",
            perfil: "predefinido:incubacion",
            dias: null,
            tareas: [{ titulo: "Retirar el bloque y cerrar el cultivo", tipo: "cultivo", dia: 0, repetir_dias: null }],
          },
        ],
        transiciones: [
          { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
          { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 2, nombre: "Otra oleada" },
          { desde: 1, a: 3, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: null, nombre: "Terminar" },
          { desde: 1, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "Terminar ya" },
          { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otra oleada" },
        ],
      },
      null,
      dbt,
    );
    const t0 = elDia(-21, 9);
    const { cultivo: segunda } = crearCultivoConReceta(
      caja2.id,
      {
        nombre: CULTIVOS_DEMOSTRACION.segundaVuelta,
        especie: "Pleurotus ostreatus",
        sustrato: "Paja de trigo pasteurizada, en bloque",
        sustrato_g: 4000,
        inicio: t0,
        notas: "Cultivo de ejemplo con una receta de oleadas: ya ha dado una y va por la segunda.",
        origen: { tipo: "cultivo", cultivo_id: cerrado.id, relacion: "inoculo" },
      },
      receta.id,
      zona,
      t0,
      dbt,
    );
    const hacer = (titulo: string, t: number) => {
      const f = db
        .prepare("SELECT id FROM tareas WHERE cultivo_id = ? AND titulo = ? AND hecha_en IS NULL AND borrada_en IS NULL ORDER BY vence, id LIMIT 1")
        .get(segunda.id, titulo) as { id: number } | undefined;
      if (!f) throw new Error(`Falta la tarea «${titulo}» del cultivo por oleadas.`);
      completarTarea(f.id, zona, t, db);
    };
    planificarHasta(segunda.id, elDia(-18, 10), inicio, zona, db); // Incubación
    hacer("Revisar si hay contaminación", elDia(-18, 10));
    hacer("Revisar cómo va la colonización", elDia(-14, 10));
    planificarHasta(segunda.id, elDia(-11, 10), inicio, zona, db); // Fructificación
    hacer("Abrir la bolsa y pulverizar", elDia(-11, 10));
    anotarConFotosDeDemostracion(
      segunda.id,
      { tipo: "nota", ts: elDia(-9, 18), texto: "Primordios por todo el bloque.", etiquetas: ["primordios"] },
      [1],
      dbt,
    );
    hacer("Revisar si salen primordios", elDia(-7, 9, 30));
    const cosecha = anotarConFotosDeDemostracion(
      segunda.id,
      { tipo: "cosecha", ts: elDia(-7, 11), texto: "Primera oleada: racimos grandes.", peso_g: 640 },
      [2, 5],
      dbt,
    );
    // Como al anotar desde la web: la cosecha es el hito de «Otra oleada» y pasa al reposo.
    pasarPorHito(segunda.id, cosecha, zona, cosecha.ts, dbt);
    planificarHasta(segunda.id, elDia(-6, 10), inicio, zona, db); // Reposo
    hacer("Rehidratar el bloque si ha perdido peso", elDia(-6, 10));
    planificarHasta(segunda.id, fin, inicio, zona, db); // Fructificación, 2.ª vuelta (anteayer)
    anotar(segunda.id, { tipo: "nota", ts: elDia(-1, 19), texto: "Vuelven a salir primordios en la cara de arriba.", etiquetas: ["primordios"] }, db);

    // Inventario: el alta de cada insumo, lo que gasta cada cultivo al empezar, una compra y
    // el repuesto del filtro. Se apunta por orden de fecha, como se habría ido apuntando.
    const altaInventario = Math.min(inicio, t0) - 3600;
    const insumo = (datos: Parameters<typeof crearInsumo>[0], existencias: number) =>
      crearInsumo(datos, { existenciasIniciales: existencias, zona, ahora_s: altaInventario }, db).id;
    const paja = insumo({ nombre: INSUMOS_DEMOSTRACION.paja, categoria: "sustrato", unidad: "kg", minimo: 5, precio: 0.4, notas: "Para pasteurizar." }, 25);
    const serrin = insumo({ nombre: INSUMOS_DEMOSTRACION.serrin, categoria: "sustrato", unidad: "kg", minimo: 5, precio: 0.3 }, 12);
    const grano = insumo(
      { nombre: INSUMOS_DEMOSTRACION.grano, categoria: "grano", unidad: "g", minimo: 500, precio: 0.012, notas: "Pedirlo con una semana de margen." },
      1500,
    );
    const bolsas = insumo({ nombre: INSUMOS_DEMOSTRACION.bolsas, categoria: "envases", unidad: "unidades", minimo: 10, precio: 0.35 }, 40);
    const filtro = insumo({ nombre: INSUMOS_DEMOSTRACION.filtro, categoria: "filtros", unidad: "unidades", minimo: 1, precio: 6.5 }, 2);
    const consumoReceta: Gasto[] = [
      { insumo_id: grano, cantidad: 400 },
      { insumo_id: paja, cantidad: 4 },
      { insumo_id: bolsas, cantidad: 2 },
    ];
    guardarConsumoDeReceta(receta.id, consumoReceta, db);
    const tFiltro = Math.max(inicio, fin - 12 * DIA_S);
    const alEmpezar = (c: { id: number; estacion_id: number; inicio: number }, gastos: Gasto[]) => ({
      ts: antesDeHoy(c.inicio),
      hacer: (ts: number) => gastar(gastos, { motivo: "Al empezar el cultivo", cultivo_id: c.id, estacion_id: c.estacion_id, forzar: true, zona, ahora_s: ts }, db),
    });
    const movimientos = [
      alEmpezar(cerrado, [
        { insumo_id: grano, cantidad: 500 },
        { insumo_id: paja, cantidad: 5 },
        { insumo_id: bolsas, cantidad: 4 },
      ]),
      alEmpezar(deLote, [
        { insumo_id: grano, cantidad: 400 },
        { insumo_id: paja, cantidad: 4 },
        { insumo_id: bolsas, cantidad: 4 },
      ]),
      alEmpezar(hijo, [{ insumo_id: bolsas, cantidad: 2 }]),
      alEmpezar(enCurso, [
        { insumo_id: serrin, cantidad: 3 },
        { insumo_id: bolsas, cantidad: 3 },
      ]),
      alEmpezar(segunda, consumoReceta),
      {
        ts: antesDeHoy(inicio + mitad * DIA_S + 11 * 3600),
        hacer: (ts: number) => registrarMovimiento(paja, { tipo: "entrada", cantidad: 20, motivo: "Compra en la cooperativa" }, zona, ts, db),
      },
      {
        ts: antesDeHoy(tFiltro),
        hacer: (ts: number) =>
          registrarMovimiento(filtro, { tipo: "salida", cantidad: 1, motivo: "Mantenimiento: cambiar el filtro HEPA", estacion_id: caja1.id }, zona, ts, db),
      },
    ].sort((a, b) => a.ts - b.ts);
    for (const m of movimientos) m.hacer(m.ts);
    // El grano ha quedado en 200 g, por debajo de sus 500: tiene su tarea de compra.
    const compra = tareaDeCompra(grano, db);
    if (compra === null) throw new Error("El grano de demostración no ha quedado por debajo de su mínimo.");

    // Mantenimiento de caja1: el filtro HEPA cambiado, lo que dura su depósito y la tarea de
    // un aviso de limpieza de hace tres días, sin hacer.
    registrarMantenimiento(caja1.id, "filtro", "Filtro nuevo; el viejo estaba gris.", { db: dbt, ahora: tFiltro * 1000 });
    guardarDuracionDeposito(caja1.id, 4, db);
    // El depósito de cada caja, vaciado y limpiado ayer: su recordatorio (cada 3 días) va por la mitad.
    // Directo a la tabla, sin evento: el registro de la demostración no cuenta una limpieza por caja.
    const limpiar = db.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) VALUES (?, 'limpieza_deposito', ?, '')");
    for (const e of estaciones) limpiar.run(e.id, fin - DIA_S);
    const mantenimiento = crearTareaDeMantenimiento(
      caja1.id,
      "limpieza",
      TAREAS_DEMOSTRACION.mantenimiento,
      "Limpieza de la caja: toca limpiar la caja (aviso de mantenimiento).",
      zona,
      elDia(-3, 8),
      db,
    )!.tarea.id;

    // Alertas para el centro de alertas: las resueltas del corte y del fallo del SCD40 de
    // caja2, como las habría dado el motor (src/lib/alertas.ts) con sus esperas por defecto, y
    // el depósito de caja2 pospuesto hasta mañana. Pospuesta y no activa: el motor la
    // encuentra al arrancar y la deja como está (su condición se cumple), y no cuenta en la
    // insignia de la barra. La activa, el depósito de caja1, también va ya sembrada: si la diera
    // el motor en su primera vuelta, unos segundos después de arrancar, lo que se mira justo al
    // arrancar (las capturas de `npm run test:visual` filtradas) saldría sin ella.
    const alertas = { ...sembrarAlertas(caja2.id, fin, elDia(1, HORA_VUELTA), db), activas: sembrarMantenimientoVencido(caja1.id, fin, db) };

    // Tareas a mano, de todas las urgencias (las fechas son días: salen igual a cualquier hora).
    const tarea = (d: NuevaTarea, creada: number) => crearTarea(d, zona, creada, db).id;
    const vencida = tarea(
      { tipo: "general", titulo: TAREAS_DEMOSTRACION.vencida, detalle: "Entra aire por la esquina de abajo.", estacion_id: caja2.id, vence: dia(-2) },
      elDia(-6, 19),
    );
    const hoy = tarea({ tipo: "preparacion", titulo: TAREAS_DEMOSTRACION.hoy, estacion_id: caja1.id, vence: dia(0) }, elDia(-2, 20));
    tarea({ tipo: "cultivo", titulo: TAREAS_DEMOSTRACION.hoyCultivo, cultivo_id: enCurso.id, vence: dia(0) }, elDia(-1, 9));
    const futura = tarea({ tipo: "compra", titulo: TAREAS_DEMOSTRACION.futura, cultivo_id: enCurso.id, vence: dia(5) }, elDia(-1, 9));
    // Una semanal hecha hace seis días: la siguiente es para mañana.
    const semanal = tarea({ tipo: "general", titulo: TAREAS_DEMOSTRACION.repetida, estacion_id: caja2.id, vence: dia(-6), repetir_dias: 7 }, elDia(-13, 9));
    const siguiente = completarTarea(semanal, zona, elDia(-6, 18), db)!.siguiente!.id;
    const hecha = tarea({ tipo: "general", titulo: TAREAS_DEMOSTRACION.hecha, estacion_id: caja1.id, vence: dia(-4) }, elDia(-8, 10));
    completarTarea(hecha, zona, elDia(-4, 17), db);
    const borrada = tarea({ tipo: "preparacion", titulo: TAREAS_DEMOSTRACION.borrada, estacion_id: caja1.id, vence: dia(3) }, elDia(-3, 21));
    eliminarTarea(borrada, db, elDia(-1, 21));

    // Los cultivos de las cajas de plantas, cada uno con la receta de su especie.
    const [albahaca, brotes] = demos.flatMap((d, i) =>
      d.cultivo
        ? [sembrarCultivoDePlantas(estaciones[i].id, especieDe(d.cultivo.especie), empezadoEn(d), dia(0), PLANTAS_DEMOSTRACION[d.nombre as "caja3" | "caja4"], fin, zona, dbt)]
        : [],
    );
    // La planta de colección, en la caja de la albahaca: llegó después y no manda en sus consignas.
    const caja3 = estaciones[demos.findIndex((d) => d.nombre === "caja3")];
    const orquidea = sembrarCultivoDePlantas(caja3.id, especieDe("phalaenopsis"), elDia(-ORQUIDEA_DIAS, 9), dia(0), ORQUIDEA_DEMOSTRACION, fin, zona, dbt);

    // Reglas: dos con disparos en el histórico (cada uno con su tarea, ya hecha) y una en pausa.
    const desconexion = crearRegla(
      {
        nombre: REGLAS_DEMOSTRACION.desconexion,
        ambito: `e:${caja2.id}`,
        condicion: { tipo: "suceso", suceso: "desconexion" },
        acciones: [{ tipo: "tarea", titulo: "Revisar la WiFi de {caja}", tipo_tarea: "mantenimiento", plazo_dias: 0 }],
      },
      inicio,
      db,
    );
    const rehidratar = crearRegla(
      {
        nombre: REGLAS_DEMOSTRACION.cosecha,
        ambito: `c:${segunda.id}`,
        condicion: { tipo: "suceso", suceso: "cosecha" },
        acciones: [{ tipo: "tarea", titulo: "Rehidratar {cultivo}", tipo_tarea: "cultivo", plazo_dias: 2 }],
      },
      t0,
      db,
    );
    const co2 = PLANTILLAS_REGLA.find((p) => p.id === "co2-alto")!;
    const pausada = crearRegla(
      { nombre: REGLAS_DEMOSTRACION.pausada, ambito: "todos", condicion: co2.condicion, acciones: co2.acciones, espera_min: co2.espera_min, activa: false },
      elDia(-10, 12),
      db,
    );
    const porDesconexion = dispararEnElHistorico(desconexion, fin, zona, db);
    const reconexion = db.prepare("SELECT MAX(ts) AS ts FROM eventos WHERE estacion_id = ? AND tipo = 'reconexion'").get(caja2.id) as {
      ts: number;
    };
    for (const id of porDesconexion) completarTarea(id, zona, Math.min(fin, reconexion.ts + 600), db);
    const porCosecha = dispararEnElHistorico(rehidratar, fin, zona, db);
    for (const id of porCosecha) completarTarea(id, zona, elDia(-5, 10), db);

    // Como tras una vuelta del motor: lo ya anotado no vuelve a disparar las reglas de suceso.
    const reglas = [desconexion.id, rehidratar.id, pausada.id];
    const maximo = (tabla: "eventos" | "anotaciones") => (db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${tabla}`).get() as { m: number }).m;
    db.prepare("UPDATE regla_estados SET marca = ? WHERE sujeto = '*' AND regla_id IN (?, ?, ?)").run(
      JSON.stringify({ eventos: maximo("eventos"), anotaciones: maximo("anotaciones") }),
      ...reglas,
    );

    const cultivos = [cerrado.id, enCurso.id, segunda.id, deLote.id, hijo.id, albahaca, brotes, orquidea];
    const cuantos = (sql: string, ...p: number[]) => Number((db.prepare(sql).get(...p) as { n: number }).n);
    const enCultivos = `(${cultivos.map(() => "?").join(", ")})`;
    resultado = {
      estaciones,
      cultivos: { cerrado: cerrado.id, enCurso: enCurso.id, segundaVuelta: segunda.id, hijo: hijo.id, deLote: deLote.id, albahaca, brotes, orquidea },
      anotaciones: cuantos(`SELECT COUNT(*) AS n FROM anotaciones WHERE borrada_en IS NULL AND cultivo_id IN ${enCultivos}`, ...cultivos),
      fotos: cuantos(`SELECT COUNT(*) AS n FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id WHERE a.cultivo_id IN ${enCultivos}`, ...cultivos),
      eventos: cuantos(`SELECT COUNT(*) AS n FROM eventos WHERE estacion_id IN (${estaciones.map(() => "?").join(", ")})`, ...estaciones.map((e) => e.id)),
      receta: { id: receta.id, nombre: receta.nombre },
      insumos: { ids: [paja, serrin, grano, bolsas, filtro], bajoMinimo: grano },
      tareas: {
        vencida,
        hoy,
        futura,
        hecha,
        repetida: siguiente,
        mantenimiento,
        compra,
        deFase: (
          db
            .prepare("SELECT id FROM tareas WHERE cultivo_id = ? AND fase IS NOT NULL AND hecha_en IS NULL AND borrada_en IS NULL ORDER BY vence, id")
            .all(segunda.id) as { id: number }[]
        ).map((f) => f.id),
        deRegla: [...porDesconexion, ...porCosecha],
      },
      alertas,
      reglas: {
        desconexion: desconexion.id,
        cosecha: rehidratar.id,
        pausada: pausada.id,
        disparos: cuantos("SELECT COUNT(*) AS n FROM regla_disparos WHERE regla_id IN (?, ?, ?)", ...reglas),
      },
      papelera: { tarea: borrada, anotacion: repetida.id, fase: cancelada.id },
      quitadas,
    };
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  // El equipo de cada caja (src/lib/equipo.ts), ya apuntado en el inventario: si no, se apuntaría
  // la primera vez que alguien abre una página, y en la demo mirar no debe escribir nada.
  for (const e of resultado.estaciones) {
    recalcularEquipo(e.id, { deposito: e.nombre === "caja1", sustrato: false }, fin, db);
  }
  sembrarVista(db);
  sembrarGraficas(db, resultado.estaciones);
  return resultado;
}

/** Una vista de ejemplo (web/README.md, «Vistas»): en la demo no se puede crear ninguna, pero sí cambiar a esta. */
export const VISTA_DEMOSTRACION = {
  nombre: "Solo lo diario (demostración)",
  ocultos: [
    "nav:informes",
    "nav:calendario",
    "pestana:estacion/diagnostico",
    "pestana:estacion/registro",
    "seccion:inicio/lo-ultimo",
    "seccion:estacion/configuracion/plazas#explicacion",
    "seccion:sistema/ajustes/intro",
  ],
};

function sembrarVista(db: DatabaseSync): void {
  db.prepare("DELETE FROM vistas WHERE nombre = ? AND tipo = 'propia'").run(VISTA_DEMOSTRACION.nombre);
  const vista = crearVista(VISTA_DEMOSTRACION.nombre, null, db);
  for (const clave of VISTA_DEMOSTRACION.ocultos) ponerOculto(vista.id, clave, true, db);
}

/**
 * Dos gráficas guardadas del explorador (web/README.md, «Explorador de gráficas»): en la demo no se
 * puede guardar ninguna, pero sí ver la fila «Guardadas» y abrirlas. Con --forzar se rehacen.
 */
export const GRAFICAS_DEMOSTRACION = [
  { nombre: "Humedad y CO₂ de caja1 y caja2 (demostración)", consulta: (ids: number[]) => `e=${ids.slice(0, 2).join(",")}&m=humedad,co2&r=7d` },
  { nombre: "Mapa de calor de caja1 (demostración)", consulta: (ids: number[]) => `tipo=calor&e=${ids[0]}&m=humedad&r=30d` },
];

function sembrarGraficas(db: DatabaseSync, estaciones: ResultadoSembrado["estaciones"]): void {
  const ids = estaciones.map((e) => e.id);
  for (const g of GRAFICAS_DEMOSTRACION) {
    db.prepare("DELETE FROM graficas_guardadas WHERE nombre = ?").run(g.nombre);
    guardarGrafica(g.nombre, g.consulta(ids), db);
  }
}

const AYUDA = `npm run sembrar -- [--dias N] [--forzar]
npm run sembrar -- --escenario muchas-cajas|armario-plantas|propagador|microgreens|terrario [--horas N]

Llena la base de SETOPS_DB (o web/datos/setops.db) con datos de demostración: cuatro
estaciones (caja1, ampliada con un tercer atomizador, un ventilador interior, una tira LED y
una bomba de rellenado, y caja2, de setas; caja3, un armario de albahaca, y caja4, unas bandejas
de brotes) con sus lecturas por minuto y por hora de los últimos N días y algunos eventos; ocho
cultivos (uno con una receta de oleadas en su segunda vuelta, otros con su linaje o el lote de su
proveedor, uno de plantas, uno de brotes y una orquídea de colección) con su diario y fotos; tareas de todas las
urgencias; inventario con un insumo bajo mínimos; reglas con disparos; mantenimiento, y
algo en la papelera.

  --dias N   Días de histórico, de 1 a ${DIAS_MAXIMOS} (por defecto ${DIAS_POR_DEFECTO}).
             El cultivo con receta necesita unos 21: con menos, empieza antes del histórico.
  --forzar   Siembra aunque la base ya tenga estaciones: quita y vuelve a crear solo lo de
             demostración (caja1 a caja4 con lo suyo, y la receta, los insumos y las reglas
             «(demostración)»); lo demás no se toca.

  --escenario muchas-cajas
             En vez de la demostración, el escenario de 30 cajas para ver y medir la web con
             muchas (scripts/sembrar-muchas-cajas.ts), solo en una base vacía. Para verlas
             conectadas: npm run simulador -- --escenario muchas-cajas. Las dos cosas y la web,
             con su propia base: npm run muchas-cajas.
  --escenario armario-plantas, propagador, microgreens o terrario
             Una sola caja de plantas con su cultivo (scripts/sembrar-plantas.ts), también solo en
             una base vacía; el terrario, de plantas de colección, con otro en su reposo fuera de la caja. Para verla conectada: npm run simulador -- --escenario con el mismo nombre.
  --horas N  Con --escenario, horas de histórico de cada caja (por defecto 24).
`;

async function principal(): Promise<number> {
  const { values } = parseArgs({
    options: {
      dias: { type: "string" },
      forzar: { type: "boolean", default: false },
      escenario: { type: "string" },
      horas: { type: "string" },
      ayuda: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.ayuda) {
    console.log(AYUDA);
    return 0;
  }
  if (values.escenario !== undefined) {
    const { escenario } = values;
    if (escenario !== "muchas-cajas" && !esEscenarioPlantas(escenario)) {
      throw new Error(`--escenario: no existe «${escenario}». Hay: muchas-cajas, ${NOMBRES_ESCENARIO_PLANTAS.join(", ")}`);
    }
    if (values.dias !== undefined || values.forzar) throw new Error("--escenario no admite --dias ni --forzar: usa --horas y una base vacía.");
    // Solo como programa: fuera del paquete de la web, que lleva este archivo por el modo demo.
    const m = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "./sembrar-muchas-cajas");
    const horas = m.leerHoras(values.horas);
    if (escenario === "muchas-cajas") m.sembrarYContar(rutaBaseDeDatos(), horas);
    else {
      const plantas = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "./sembrar-plantas");
      plantas.sembrarPlantasYContar(rutaBaseDeDatos(), escenario, horas);
    }
    return 0;
  }
  if (values.horas !== undefined) throw new Error("--horas solo vale con --escenario; la demostración va por --dias.");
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
    const c = r.cultivos;
    console.log(
      `  8 cultivos: cerrado /cultivos/${c.cerrado}, en curso /cultivos/${c.enCurso}, en su 2.ª vuelta /cultivos/${c.segundaVuelta}, ` +
        `división /cultivos/${c.hijo}, del mismo lote /cultivos/${c.deLote}, albahaca /cultivos/${c.albahaca}, brotes /cultivos/${c.brotes} y orquídea de colección /cultivos/${c.orquidea}; ${r.anotaciones} anotaciones, ${r.fotos} fotos y ${r.eventos} eventos`,
    );
    console.log(`  Receta «${r.receta.nombre}» (/recetas), ${r.insumos.ids.length} insumos (/inventario, uno bajo mínimos)`);
    console.log(
      `  ${textoResumenTareas(resumenTareas(Math.floor(Date.now() / 1000), zonaHoraria(), db))} (/tareas), ` +
        `3 reglas con ${r.reglas.disparos} disparos (/reglas) y 3 cosas en la papelera (/sistema/papelera)`,
    );
    const extras = SALIDAS_AMPLIADAS.map((x) => `--salida-extra ${x.id}:${x.funcion}:${x.pin}`).join(" ");
    console.log(
      `Hecho en ${((Date.now() - t0) / 1000).toFixed(1)} s. Para ver conectadas las dos de setas: npm run simulador -- --estaciones 2 ${extras} --sensor-deposito`,
    );
    return 0;
  } finally {
    db.close();
  }
}

// Solo al ejecutarlo como programa: los tests importan `sembrar` sin efectos.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().then(
    (codigo) => {
      process.exitCode = codigo;
    },
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exitCode = 1;
    },
  );
}
