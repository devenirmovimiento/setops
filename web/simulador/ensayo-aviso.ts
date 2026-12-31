// Ensayo del aviso anticipado (`limite_cerca`, src/lib/alertas.ts) contra cajas simuladas: el motor de
// alertas de verdad, con una lectura guardada por minuto como las del recolector, y la cuenta de
// cuántos avisos da y cuántos aciertan. Lo usan scripts/ensayar-aviso-anticipado.ts (la tabla de
// web/README.md) y tests/aviso-anticipado.test.ts. Con semilla: siempre da lo mismo.

import { CONSIGNAS_DE_FABRICA } from "../src/lib/api-estacion/consignas";
import { MotorAlertas } from "../src/lib/alertas";
import { crearCultivo } from "../src/lib/cultivos";
import { abrirBaseDeDatos } from "../src/lib/db";
import { guardarEspecie } from "../src/lib/especies-propias";
import { guardarEstacion } from "../src/lib/estaciones";
import { actividadDe, anotarMuestra, guardarLectura, muestrasVacias } from "../src/lib/historico";
import type { Critico } from "../src/lib/limites-especie";
import { ESCENARIOS_DE_PLANTAS, opcionesDePlantas, type NombreEscenarioPlantas } from "./escenarios-plantas";
import { EstacionSimulada, type OpcionesSimulador } from "./estacion-simulada";

type Magnitud = "temperatura" | "humedad";
type Limites = Partial<Record<Magnitud, Pick<Critico, "min" | "max">>>;

export interface Ensayo {
  dias: number;
  opciones: Omit<OpcionesSimulador, "nombre">;
  limites: Limites;
  /** Lo que cambia mientras corre, una vez por minuto. */
  mover?: (e: EstacionSimulada, hora: number) => void;
}

export interface ResultadoEnsayo {
  avisos: number;
  /** Avisos tras los que se pasó del límite, aunque fuera un minuto, en menos de vez y media el plazo. */
  aciertos: number;
  /** Veces que se pasó de un límite viniendo de al menos una hora dentro. */
  llegadas: number;
  /** De esas, las que tenían un aviso puesto, y con cuántos minutos de antelación. */
  avisadas: number;
  antelacion_min: number[];
  mensajes: string[];
}

const PLAZO_MIN = 90;
const INICIO_S = Date.UTC(2026, 6, 1) / 1000;
const SONDEO_S = 10;
/** Las demás reglas que leen la base cada minuto, apagadas: aquí no cuentan y tardan. */
const SOLO_ESTA = {
  SETOPS_ALERTA_CONGELADO_MIN: "no",
  SETOPS_ALERTA_CO2_NO_BAJA_MIN: "no",
  SETOPS_ALERTA_ATOMIZADORES_VECES: "no",
  SETOPS_ALERTA_DLI_DIAS: "no",
  SETOPS_ALERTA_REINICIOS_VECES: "no",
  SETOPS_ALERTA_TIEMPO_MAXIMO_VECES: "no",
};

export function ensayar({ dias, opciones, limites, mover }: Ensayo): ResultadoEnsayo {
  const db = abrirBaseDeDatos(":memory:");
  try {
    const sim = new EstacionSimulada({ semilla: 7, ...opciones, nombre: "caja1" });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    const criticos = Object.fromEntries(Object.entries(limites).map(([m, l]) => [m, { ...l, aguante_min: 60 }]));
    guardarEspecie(
      { nombre: "Delicada", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [{ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, criticos }] },
      null,
      db,
    );
    crearCultivo(estacion.id, { nombre: "Delicada 1", especie: "Delicada", tipo: "planta", inicio: INICIO_S - 86_400 }, db);
    const motor = new MotorAlertas({ db, env: SOLO_ESTA, canales: [], mantenimiento: { filtro_h: null, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: null, limpieza_deposito_dias: null } });

    const r: ResultadoEnsayo = { avisos: 0, aciertos: 0, llegadas: 0, avisadas: 0, antelacion_min: [], mensajes: [] };
    const dentroDesde = new Map<string, number>();
    /** `larga`: venía de al menos una hora dentro. */
    const cruces: { magnitud: string; minuto: number; larga: boolean }[] = [];
    let muestras = muestrasVacias();
    for (let minuto = 1; minuto <= dias * 1440; minuto++) {
      mover?.(sim, (minuto / 60) % 24);
      for (let s = 1; s <= 60; s++) {
        sim.paso(1);
        if (s % SONDEO_S === 0) anotarMuestra(muestras, sim.estado());
      }
      const estado = sim.estado();
      const ts = INICIO_S + minuto * 60;
      const respondia = !sim.sinRed;
      if (respondia) guardarLectura(estacion.id, estado, sim.consignas, ts, actividadDe(muestras), db);
      muestras = muestrasVacias();
      motor.evaluar(
        [{ estacion, vivo: { estacionId: estacion.id, estado, consignas: sim.consignas, ultimaRespuesta: ts * 1000, consignasLeidas: null, ultimoIntento: ts * 1000, error: null, avisoGrave: null }, conexion: respondia ? "conectada" : "comprobando" }],
        ts * 1000,
      );
      for (const [m, valor] of [["temperatura", sim.temperatura_c], ["humedad", sim.humedad_pct]] as const) {
        const l = limites[m];
        if (!l) continue;
        const fuera = (l.min !== null && valor < l.min) || (l.max !== null && valor > l.max);
        if (!fuera) {
          if (!dentroDesde.has(m)) dentroDesde.set(m, minuto);
          continue;
        }
        const desde = dentroDesde.get(m);
        dentroDesde.delete(m);
        if (desde !== undefined) cruces.push({ magnitud: m, minuto, larga: minuto - desde >= 60 });
      }
    }

    const alertas = db.prepare("SELECT clave, activada_en, resuelta_en, mensaje FROM alertas WHERE regla = 'limite_cerca' ORDER BY id").all() as unknown as {
      clave: string;
      activada_en: number;
      resuelta_en: number | null;
      mensaje: string;
    }[];
    const avisos = alertas.map((a) => ({
      magnitud: a.clave.split(":")[0],
      desde: (a.activada_en - INICIO_S) / 60,
      hasta: a.resuelta_en === null ? Infinity : (a.resuelta_en - INICIO_S) / 60,
    }));
    r.avisos = avisos.length;
    r.mensajes = alertas.map((a, i) => `${Math.floor(avisos[i].desde / 1440)} d ${Math.floor((avisos[i].desde % 1440) / 60)}:${String(avisos[i].desde % 60).padStart(2, "0")} ${a.mensaje}`);
    r.aciertos = avisos.filter((a) => cruces.some((c) => c.magnitud === a.magnitud && c.minuto >= a.desde && c.minuto - a.desde <= PLAZO_MIN * 1.5)).length;
    const llegadas = cruces.filter((c) => c.larga);
    r.llegadas = llegadas.length;
    for (const c of llegadas) {
      const aviso = avisos.find((a) => a.magnitud === c.magnitud && a.desde < c.minuto && a.hasta >= c.minuto);
      if (!aviso) continue;
      r.avisadas++;
      r.antelacion_min.push(c.minuto - aviso.desde);
    }
    return r;
  } finally {
    db.close();
  }
}

/** El aire de fuera en un día con esos extremos: lo más frío a las 4:00, lo más cálido a las 16:00. */
const fueraEntre = (min: number, max: number, humedad?: number) => (e: EstacionSimulada, hora: number) => {
  e.exterior = { temperatura_c: (min + max) / 2 - ((max - min) / 2) * Math.cos((2 * Math.PI * (hora - 4)) / 24), ...(humedad === undefined ? {} : { humedad_pct: humedad }) };
};

const SETAS: Limites = { temperatura: { min: 12, max: 28 }, humedad: { min: 75, max: null } };
const VERANO: Limites = { temperatura: { min: 10, max: 30 } };
const REALISTA = { fisica: "realista", ambiente: "ciclo", conCalentador: true, depositoMl: 1e9 } as const;
const FRIO = [{ id: "frio_a", funcion: "frio", pin: 13, conmutador: "rele" }] as const;

const deFallo = (escenario: NonNullable<OpcionesSimulador["escenario"]>, limites: Limites = SETAS): Ensayo => ({ dias: 2, opciones: { escenario, conCalentador: true }, limites });
const dePlantas = (nombre: NombreEscenarioPlantas, limites: Limites): Ensayo => ({ dias: 7, opciones: opcionesDePlantas(nombre), limites });

/** Los ensayos, por su nombre. `sana`: no tiene que dar ningún aviso. */
export const ENSAYOS: Record<string, Ensayo & { que: string; sana?: boolean }> = {
  "sana-setas": { que: "caja de setas sana, bien cerrada, con calentador y ciclo de día y noche fuera", sana: true, dias: 7, opciones: { ...REALISTA, cupula: true }, limites: SETAS },
  "setas-aire-seco": { que: "la misma con fugas: la niebla no puede con el aire de fuera y la humedad va de 45 a 92 %", dias: 7, opciones: REALISTA, limites: SETAS },
  "sana-juguete": { que: "la caja de siempre del simulador", sana: true, dias: 7, opciones: { conCalentador: true }, limites: SETAS },
  "armario-plantas": { que: ESCENARIOS_DE_PLANTAS["armario-plantas"], sana: true, ...dePlantas("armario-plantas", { temperatura: { min: 10, max: 33 }, humedad: { min: 25, max: null } }) },
  propagador: { que: ESCENARIOS_DE_PLANTAS.propagador, sana: true, ...dePlantas("propagador", { temperatura: { min: 10, max: 32 }, humedad: { min: 50, max: null } }) },
  microgreens: { que: ESCENARIOS_DE_PLANTAS.microgreens, sana: true, ...dePlantas("microgreens", { temperatura: { min: 10, max: 32 }, humedad: { min: 25, max: null } }) },
  "verano-pasa": { que: "verano caluroso, 22 a 34 °C fuera, sin aparato de frío; límite 30 °C", dias: 7, opciones: REALISTA, limites: VERANO, mover: fueraEntre(22, 34) },
  "verano-roza": { que: "verano caluroso, 20 a 29,5 °C fuera: se queda a medio grado del límite de 30 °C", dias: 7, opciones: REALISTA, limites: VERANO, mover: fueraEntre(20, 29.5) },
  "verano-justo": { que: "verano caluroso, 20 a 31,5 °C fuera: pasa del límite por poco", dias: 7, opciones: REALISTA, limites: VERANO, mover: fueraEntre(20, 31.5) },
  "verano-con-frio": {
    que: "el verano de 20 a 31,5 °C con aparato de frío y máxima de 27 °C",
    dias: 7,
    opciones: { ...REALISTA, salidasExtra: [...FRIO], consignasDeArranque: { temperatura: { ...CONSIGNAS_DE_FABRICA.temperatura, maxima_c: 27 } } },
    limites: VERANO,
    mover: (e, hora) => {
      e.funciones.frio!.orden = "solo_enfriar";
      fueraEntre(20, 31.5)(e, hora);
    },
  },
  "verano-frio-corto": {
    que: "el verano de 22 a 34 °C con aparato de frío y máxima de 27 °C, que en cada pausa de 10 min del compresor deja subir la caja por encima del límite",
    dias: 7,
    opciones: { ...REALISTA, salidasExtra: [...FRIO], consignasDeArranque: { temperatura: { ...CONSIGNAS_DE_FABRICA.temperatura, maxima_c: 27 } } },
    limites: VERANO,
    mover: (e, hora) => {
      e.funciones.frio!.orden = "solo_enfriar";
      fueraEntre(22, 34)(e, hora);
    },
  },
  "verano-ventila-primero": {
    que: "el verano de 22 a 34 °C con aparato de frío y máxima de 27 °C, ventilando antes de enfriar: mete aire a 34 °C y pasa del límite a ratos",
    dias: 7,
    opciones: { ...REALISTA, salidasExtra: [...FRIO], consignasDeArranque: { temperatura: { ...CONSIGNAS_DE_FABRICA.temperatura, maxima_c: 27 } } },
    limites: VERANO,
    mover: fueraEntre(22, 34),
  },
  "invierno-sin-calefaccion": { que: "invierno, 6 a 16 °C fuera, sin calentador; límite 10 °C", dias: 7, opciones: { ...REALISTA, conCalentador: false }, limites: VERANO, mover: fueraEntre(6, 16) },
  "deposito-que-se-vacia": { que: "el depósito se acaba y la humedad cae", ...deFallo("deposito-que-se-vacia") },
  "puerta-abierta": { que: "cada 20 min, puerta abierta 3 min", ...deFallo("puerta-abierta", { temperatura: SETAS.temperatura, humedad: { min: 60, max: null } }) },
  "wifi-inestable": { que: "la caja deja de responder a ratos", ...deFallo("wifi-inestable") },
  reinicios: { que: "se reinicia cada 10 min", ...deFallo("reinicios") },
  "sensor-intermitente": { que: "lecturas sueltas fallidas", ...deFallo("sensor-intermitente") },
  "cable-scl-suelto": { que: "cada 10 min, 2 min sin sensores", ...deFallo("cable-scl-suelto") },
  "deshumidificador-lleno": { que: "99 % fuera y el deshumidificador lleno; límite 97 %", ...deFallo("deshumidificador-lleno", { humedad: { min: 75, max: 97 } }) },
  "exterior-caluroso": { que: "32 °C fuera, con aparato de frío", ...deFallo("exterior-caluroso", VERANO) },
};
