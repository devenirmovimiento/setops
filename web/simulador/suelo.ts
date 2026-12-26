// Las sondas de humedad del suelo de la estación simulada (capacidad `suelo`): una maceta por
// sonda que se seca con el tiempo, más deprisa con luz y con calor, y lo que da la sonda en
// milivoltios. Solo las mira el riego (simulador/riego.ts).

import { SIN_SONDAS_SUELO, type PinesSuelo } from "../src/lib/api-estacion/composicion";
import {
  IDS_SONDAS_SUELO,
  humedadSuelo,
  lecturaImposible,
  type CalibracionesSuelo,
  type IdSondaSuelo,
} from "../src/lib/api-estacion/suelo";
import type { FalloSensor, LecturaSuelo } from "../src/lib/api-estacion/tipos";

/** Lo que da la sonda simulada al aire y en agua: sus dos puntos de verdad. */
export const SONDA_SIMULADA = { seco_mv: 2750, mojado_mv: 1300 } as const;
/** Lo que da una sonda suelta con su resistencia a GND, y una en corto con los 3,3 V. */
const SUELTA_MV = 0;
const EN_CORTO_MV = 3150;
/** Lo que se seca la tierra a 20 °C y a oscuras: unos 10 puntos al día. */
const SECADO_PCT_POR_S = 10 / 86_400;
/** Lo que sube con la bomba de riego en marcha: 15 puntos con la dosis de fábrica, 30 s. */
const MOJADO_PCT_POR_S = 0.5;
const PERIODO_S = 5;

export type DondeSonda = "tierra" | "aire" | "agua";
type CodigoSuelo = "sin_respuesta" | "fuera_de_rango";

interface Sonda {
  /** Agua que le queda a la tierra, de 0 a 100. */
  agua_pct: number;
  donde: DondeSonda;
  averia: CodigoSuelo | null;
  fallo: { codigo: CodigoSuelo; desde_s: number } | null;
  /** Lecturas fallidas de rachas ya terminadas, por tipo. */
  acumulados: Record<CodigoSuelo, number>;
}

function sondaNueva(agua_pct: number): Sonda {
  return { agua_pct, donde: "tierra", averia: null, fallo: null, acumulados: { sin_respuesta: 0, fuera_de_rango: 0 } };
}

export class SueloSimulado {
  /** En qué pin está cada sonda desde el arranque; `null`, la caja no la lleva. */
  pines: PinesSuelo = { ...SIN_SONDAS_SUELO };
  readonly sondas: Record<IdSondaSuelo, Sonda> = { suelo_1: sondaNueva(70), suelo_2: sondaNueva(55) };

  constructor(public calibraciones: CalibracionesSuelo) {}

  instaladas(): IdSondaSuelo[] {
    return IDS_SONDAS_SUELO.filter((id) => this.pines[id] !== null);
  }

  /** La tierra se seca: el doble por cada 10 °C de más, y hasta el triple con las luces al 100 %. */
  secar(dt: number, temperatura_c: number, luz_pct: number): void {
    const ritmo = SECADO_PCT_POR_S * 2 ** ((temperatura_c - 20) / 10) * (1 + (2 * Math.min(100, luz_pct)) / 100);
    for (const s of Object.values(this.sondas)) s.agua_pct = Math.max(0, s.agua_pct - ritmo * dt);
  }

  /** Un tramo de riego. Devuelve `true` si la tierra ya no absorbe más. */
  mojar(dt: number): boolean {
    let rebosa = false;
    for (const s of Object.values(this.sondas)) {
      rebosa ||= s.agua_pct + MOJADO_PCT_POR_S * dt > 100;
      s.agua_pct = Math.min(100, s.agua_pct + MOJADO_PCT_POR_S * dt);
    }
    return rebosa;
  }

  regar(): void {
    for (const s of Object.values(this.sondas)) s.agua_pct = 90;
  }

  poner(donde: DondeSonda): void {
    for (const s of Object.values(this.sondas)) s.donde = donde;
  }

  /** Suelta la sonda (o la deja en corto, `fuera_de_rango`), o la arregla con `null`. */
  averiar(id: IdSondaSuelo, averia: CodigoSuelo | null): void {
    this.sondas[id].averia = averia;
  }

  lectura_mv(id: IdSondaSuelo): number {
    const s = this.sondas[id];
    if (s.averia) return s.averia === "sin_respuesta" ? SUELTA_MV : EN_CORTO_MV;
    const pct = s.donde === "aire" ? 0 : s.donde === "agua" ? 100 : s.agua_pct;
    return Math.round(SONDA_SIMULADA.seco_mv - ((SONDA_SIMULADA.seco_mv - SONDA_SIMULADA.mojado_mv) * pct) / 100);
  }

  /** Cierra o abre la racha de fallos de cada sonda. El firmware tarda tres lecturas; aquí es al momento. */
  revisar(uptime_s: number): void {
    for (const id of IDS_SONDAS_SUELO) {
      const s = this.sondas[id];
      const codigo =
        this.pines[id] === null ? null : (s.averia ?? (lecturaImposible(this.lectura_mv(id), this.calibraciones[id]) ? "fuera_de_rango" : null));
      if (codigo === (s.fallo?.codigo ?? null)) continue;
      if (s.fallo) s.acumulados[s.fallo.codigo] += this.enCurso(s, uptime_s);
      s.fallo = codigo ? { codigo, desde_s: uptime_s } : null;
    }
  }

  private enCurso(s: Sonda, uptime_s: number): number {
    return s.fallo ? Math.floor(Math.max(0, uptime_s - s.fallo.desde_s) / PERIODO_S) + 1 : 0;
  }

  /** Lecturas fallidas desde el arranque, por tipo. */
  fallosDe(id: IdSondaSuelo, uptime_s: number): Record<CodigoSuelo, number> {
    const s = this.sondas[id];
    const f = { ...s.acumulados };
    if (s.fallo) f[s.fallo.codigo] += this.enCurso(s, uptime_s);
    return f;
  }

  /** Un arranque: la cuenta de fallos empieza de cero y se usan los pines guardados. */
  reiniciar(pines: PinesSuelo): void {
    this.pines = { ...pines };
    for (const s of Object.values(this.sondas)) {
      s.fallo = null;
      s.acumulados = { sin_respuesta: 0, fuera_de_rango: 0 };
    }
    this.revisar(0);
  }

  /** `sensores.suelo_1` y `suelo_2` de `/api/estado`: solo las que lleva la caja. */
  estado(uptime_s: number): Partial<Record<IdSondaSuelo, LecturaSuelo>> {
    return Object.fromEntries(
      this.instaladas().map((id) => {
        const { fallo } = this.sondas[id];
        const cal = this.calibraciones[id];
        const lectura_mv = this.lectura_mv(id);
        return [
          id,
          {
            ok: fallo === null,
            humedad_pct: fallo || !cal ? null : humedadSuelo(lectura_mv, cal),
            edad_s: fallo ? uptime_s - fallo.desde_s : uptime_s % PERIODO_S,
            calibrada: cal !== null,
            lectura_mv,
          },
        ];
      }),
    );
  }

  /** Sus entradas en `fallos`, con los textos del firmware. */
  fallos(): FalloSensor[] {
    return this.instaladas().flatMap((id) => {
      const { fallo } = this.sondas[id];
      if (!fallo) return [];
      const nombre = `La sonda de humedad del suelo ${IDS_SONDAS_SUELO.indexOf(id) + 1}`;
      return [
        {
          sensor: id,
          codigo: fallo.codigo,
          mensaje:
            fallo.codigo === "fuera_de_rango"
              ? `${nombre} da una lectura imposible: revisa el cable o vuelve a calibrarla`
              : `${nombre} no responde: revisa el cable y la alimentación`,
          desde_s: fallo.desde_s,
        },
      ];
    });
  }
}
