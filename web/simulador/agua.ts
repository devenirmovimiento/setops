// Las sondas de pH y de conductividad de la estación simulada (capacidad `ph_ec`): el agua de un
// depósito de hidroponía al que le sube despacio el pH y, según se evapora, la conductividad; y las
// placas EZO que la miden, con su calibración por pasos. Solo informan: nada las mira.

import {
  IDS_SONDAS_AGUA,
  type CalibracionAgua,
  type CalibracionesAgua,
  type IdSondaAgua,
  type PeticionCalibracionAgua,
  type ResultadoCalibracionAgua,
} from "../src/lib/api-estacion/agua";
import type { EstadoEstacion, FalloSensor } from "../src/lib/api-estacion/tipos";

/** El agua recién preparada, en la franja de serie de la lechuga y de la albahaca. */
export const AGUA_NUEVA = { ph: 6, ec_us_cm: 1400 } as const;
/** Lo que sube el pH al día: la planta se lleva más nitratos que otra cosa. */
const PH_POR_S = 0.1 / 86_400;
const PH_TOPE = 8;
/** El agua que se va al día a 20 °C, en tanto por uno: las sales se quedan y la EC sube. */
const EVAPORADO_POR_S = 0.05 / 86_400;
const EC_TOPE = 20_000;
/** Lo que se equivoca una sonda sin calibrar. */
const PH_DESVIADO = 0.4;
const EC_DESVIADO = 0.85;
/** A cuántos grados se refiere la conductividad, y lo que cambia por grado. */
const REFERENCIA_C = 25;
const EC_POR_GRADO = 0.02;
const PERIODO_S = 30;
export const DIRECCIONES_AGUA: Record<IdSondaAgua, string> = { ph: "0x63", ec: "0x64" };
/** Lo que tarda la placa en poner un punto (`en_curso`). */
const CALIBRA_MS = 1_200;

type CodigoAgua = "sin_respuesta" | "fuera_de_rango";

interface Sonda {
  puntos: number;
  averia: CodigoAgua | null;
  fallo: { codigo: CodigoAgua; desde_s: number } | null;
  /** Lecturas fallidas de rachas ya terminadas, por tipo. */
  acumulados: Record<CodigoAgua, number>;
  /** La calibración que se está haciendo. */
  pedida: { peticion: PeticionCalibracionAgua; desde_ms: number } | null;
  ultima: CalibracionAgua["ultima"];
}

function sondaNueva(puntos: number): Sonda {
  return { puntos, averia: null, fallo: null, acumulados: { sin_respuesta: 0, fuera_de_rango: 0 }, pedida: null, ultima: null };
}

const redondear = (v: number, decimales: number) => Math.round(v * 10 ** decimales) / 10 ** decimales;

export class AguaSimulada {
  ph: number = AGUA_NUEVA.ph;
  ec_us_cm: number = AGUA_NUEVA.ec_us_cm;
  readonly sondas: Record<IdSondaAgua, Sonda>;
  /** Para los tests: la sonda no admite el punto que se le ponga. */
  rechaza = false;

  constructor(
    private readonly lleva: boolean,
    calibradas: boolean,
    private readonly ahora_ms: () => number = Date.now,
  ) {
    this.sondas = { ph: sondaNueva(calibradas ? 2 : 0), ec: sondaNueva(calibradas ? 1 : 0) };
  }

  instaladas(): IdSondaAgua[] {
    return this.lleva ? [...IDS_SONDAS_AGUA] : [];
  }

  /** Pasa el tiempo: el pH deriva y el agua se evapora, el doble por cada 10 °C de más. */
  pasar(dt: number, temperatura_c: number, uptime_s: number): void {
    this.ph = Math.min(PH_TOPE, this.ph + PH_POR_S * dt);
    this.ec_us_cm = Math.min(EC_TOPE, this.ec_us_cm * (1 + EVAPORADO_POR_S * 2 ** ((temperatura_c - 20) / 10) * dt));
    this.revisar(uptime_s);
  }

  /** Cambia el agua por otra recién preparada. */
  cambiar(): void {
    this.ph = AGUA_NUEVA.ph;
    this.ec_us_cm = AGUA_NUEVA.ec_us_cm;
  }

  averiar(id: IdSondaAgua, averia: CodigoAgua | null): void {
    this.sondas[id].averia = averia;
  }

  /** El firmware tarda tres lecturas en darla por caída; aquí es al momento. */
  private revisar(uptime_s: number): void {
    for (const id of this.instaladas()) {
      const s = this.sondas[id];
      if (s.averia === (s.fallo?.codigo ?? null)) continue;
      if (s.fallo) s.acumulados[s.fallo.codigo] += this.enCurso(s, uptime_s);
      s.fallo = s.averia ? { codigo: s.averia, desde_s: uptime_s } : null;
    }
  }

  private enCurso(s: Sonda, uptime_s: number): number {
    return s.fallo ? Math.floor(Math.max(0, uptime_s - s.fallo.desde_s) / PERIODO_S) + 1 : 0;
  }

  /** Lecturas fallidas desde el arranque, por tipo. */
  fallosDe(id: IdSondaAgua, uptime_s: number): Record<CodigoAgua, number> {
    const s = this.sondas[id];
    const f = { ...s.acumulados };
    if (s.fallo) f[s.fallo.codigo] += this.enCurso(s, uptime_s);
    return f;
  }

  /** Un arranque: la cuenta de fallos empieza de cero. La calibración la guarda cada sonda. */
  reiniciar(): void {
    for (const s of Object.values(this.sondas)) {
      Object.assign(s, { fallo: null, acumulados: { sin_respuesta: 0, fuera_de_rango: 0 }, pedida: null, ultima: null });
    }
    this.revisar(0);
  }

  /**
   * Lo que mide cada sonda con el agua a `agua_c`. `compensacion_c` es lo que la placa le dice que
   * hay, o `null` si no lo sabe y le dice 25 °C.
   */
  private medir(id: IdSondaAgua, agua_c: number, compensacion_c: number | null): number {
    const dicha_c = compensacion_c ?? REFERENCIA_C;
    const calibrada = this.sondas[id].puntos > 0;
    if (id === "ph") {
      const ph = 7 + ((this.ph - 7) * (agua_c + 273.15)) / (dicha_c + 273.15);
      return redondear(ph + (calibrada ? 0 : PH_DESVIADO), 2);
    }
    const factor = (t: number) => 1 + EC_POR_GRADO * (t - REFERENCIA_C);
    return redondear(((this.ec_us_cm * factor(agua_c)) / factor(dicha_c)) * (calibrada ? 1 : EC_DESVIADO), 1);
  }

  /** `sensores.ph` y `ec` de `/api/estado`: solo si la caja las lleva. */
  estado(uptime_s: number, agua_c: number, compensacion_c: number | null): Pick<EstadoEstacion["sensores"], "ph" | "ec"> {
    return Object.fromEntries(
      this.instaladas().map((id) => {
        const { fallo, puntos } = this.sondas[id];
        return [
          id,
          {
            ok: fallo === null,
            [id === "ph" ? "ph" : "ec_us_cm"]: fallo ? null : this.medir(id, agua_c, compensacion_c),
            edad_s: fallo ? uptime_s - fallo.desde_s : uptime_s % PERIODO_S,
            puntos_calibracion: puntos,
            compensacion_c,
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
      const nombre = `El sensor de ${id === "ph" ? "pH" : "conductividad"}`;
      return [
        {
          sensor: id,
          codigo: fallo.codigo,
          mensaje: fallo.codigo === "fuera_de_rango" ? `${nombre} da valores fuera de rango` : `${nombre} no responde en ${DIRECCIONES_AGUA[id]}`,
          desde_s: fallo.desde_s,
        },
      ];
    });
  }

  /** Termina la calibración pedida cuando le toca. */
  private terminar(id: IdSondaAgua): void {
    const s = this.sondas[id];
    if (!s.pedida || this.ahora_ms() - s.pedida.desde_ms < CALIBRA_MS) return;
    const { punto } = s.pedida.peticion;
    const resultado: ResultadoCalibracionAgua = s.averia ? "sin_respuesta" : this.rechaza ? "rechazada" : "hecha";
    s.pedida = null;
    s.ultima = { punto, resultado };
    if (resultado !== "hecha") return;
    if (punto === "borrar") s.puntos = 0;
    // El pH 7 borra los demás; en seco no cuenta como punto.
    else if (punto === "medio" || punto === "patron") s.puntos = 1;
    else if (punto === "bajo") s.puntos = Math.max(2, s.puntos);
    else if (punto === "alto") s.puntos = Math.min(3, s.puntos + 1);
  }

  /** `GET /api/calibracion/agua`. */
  calibraciones(): CalibracionesAgua {
    const de = (id: IdSondaAgua): CalibracionAgua | null => {
      if (!this.lleva) return null;
      this.terminar(id);
      const { puntos, pedida, ultima } = this.sondas[id];
      return { puntos, en_curso: pedida !== null, ultima };
    };
    return { ph: de("ph"), ec: de("ec") };
  }

  /** `POST /api/calibracion/agua` ya validado: el 409 que daría el firmware, o `null` si se empieza. */
  calibrar(peticion: PeticionCalibracionAgua): { codigo: string; mensaje: string } | null {
    const { sonda: id, punto } = peticion;
    if (!this.lleva) return { codigo: "no_instalado", mensaje: `Esta caja no lleva la sonda ${id}; no se ha calibrado nada` };
    this.terminar(id);
    const s = this.sondas[id];
    if (s.pedida) return { codigo: "no_preparado", mensaje: "Esa sonda ya se está calibrando; espera unos segundos" };
    if (s.fallo) return { codigo: "no_preparado", mensaje: "La sonda no está midiendo bien; no se ha calibrado nada" };
    if ((punto === "bajo" || punto === "alto") && s.puntos === 0) {
      return { codigo: "falta_punto_medio", mensaje: "Calibra primero el punto medio (pH 7); no se ha calibrado nada" };
    }
    s.pedida = { peticion, desde_ms: this.ahora_ms() };
    return null;
  }
}
