// La bomba de rellenado del depósito tal como la define docs/api.md («Bomba de rellenado» en
// las salvaguardas y `POST /api/rellenado/rearmar`). La autoridad es el firmware
// (lib/setops_core/src/rellenado.cpp); esta copia la usa el simulador, y los textos, la web.
//
// Llena cuando el flotador dice «sin agua» (ya filtrado) y para con 2 s seguidos de contacto con
// agua, al agotar `max_s` o al perder el permiso. Entre dos llenados espera `pausa_s`. Agotar el
// tiempo sin que el flotador diga agua, pasar de `rellenados_dia_max` en 24 h o reiniciarse a
// medio llenado la BLOQUEAN hasta que una persona la rearme, y el bloqueo sobrevive a los
// reinicios. Nada de esto se relaja.

import type { CAUSAS_BLOQUEO, EstadoBomba, EstadoRellenado } from "./tipos";

type Causa = (typeof CAUSAS_BLOQUEO)[number];

/** Ventana del límite diario. */
export const RELLENADO_VENTANA_S = 86_400;
/** Tope de `rellenados_dia_max`: los inicios que se recuerdan. */
export const RELLENADOS_DIA_TOPE = 48;
/** Segundos seguidos de contacto con agua que paran la bomba (filtro corto propio). */
export const AGUA_CONFIRMADA_S = 2;

/** Lo que mira la bomba en cada ciclo. */
export interface EntradasRellenado {
  ahora_s: number;
  /** La caja tiene flotador (`deposito_sensor`). Sin él nunca enciende. */
  sensor: boolean;
  /** Depósito vacío, con el filtro de siempre (5 s sin agua). */
  sinAgua: boolean;
  /** Contacto con agua 2 s seguidos. */
  aguaConfirmada: boolean;
  /** Ni pausa, ni fuera de servicio, ni prueba, ni la guarda de tiempo en pausa de seguridad. */
  permiso: boolean;
  max_s: number;
  pausa_s: number;
  diaMax: number;
}

export class BombaRellenado {
  estado: EstadoBomba = "reposo";
  causa: Causa | null = null;
  bloqueadaDesde_s = 0;
  private inicio_s = 0;
  private fin_s: number | null = null;
  private inicios: number[] = [];

  /** Al arrancar con lo guardado: bloqueada sigue bloqueada; llenando, bloqueada por `reinicio`. */
  restaurar(guardado: { estado: EstadoBomba; causa: BombaRellenado["causa"] }): void {
    this.estado = "reposo";
    this.causa = null;
    this.inicios = [];
    this.fin_s = null;
    this.bloqueadaDesde_s = 0;
    if (guardado.estado === "llenando") this.bloquear("reinicio", 0);
    else if (guardado.estado === "bloqueada") this.bloquear(guardado.causa ?? "reinicio", 0);
  }

  private bloquear(causa: Causa, ahora_s: number): void {
    this.estado = "bloqueada";
    this.causa = causa;
    this.bloqueadaDesde_s = ahora_s;
    this.fin_s = ahora_s;
  }

  private terminar(ahora_s: number): void {
    this.estado = "reposo";
    this.fin_s = ahora_s;
  }

  /** Un ciclo: si quiere la bomba encendida (la guarda de tiempo puede negarlo). */
  actualizar(e: EntradasRellenado): boolean {
    const ahora = e.ahora_s;
    if (this.estado === "bloqueada") return false;
    if (this.estado === "llenando") {
      if (!e.permiso || !e.sensor || e.aguaConfirmada) {
        this.terminar(ahora);
        return false;
      }
      if (ahora - this.inicio_s >= e.max_s) {
        this.bloquear("sin_nivel", ahora);
        return false;
      }
      return true;
    }
    if (!e.permiso || !e.sensor || !e.sinAgua) return false;
    if (this.espera_s(ahora, e.pausa_s) > 0) return false;
    if (this.llenados24h(ahora) >= Math.min(e.diaMax, RELLENADOS_DIA_TOPE)) {
      this.bloquear("limite_diario", ahora);
      return false;
    }
    if (this.inicios.length === RELLENADOS_DIA_TOPE) this.inicios.shift();
    this.inicios.push(ahora);
    this.estado = "llenando";
    this.inicio_s = ahora;
    return true;
  }

  /** La guarda de tiempo la cortó mientras llenaba: como agotar el tiempo. */
  cortadaPorTiempo(ahora_s: number): void {
    if (this.estado === "llenando") this.bloquear("sin_nivel", ahora_s);
  }

  /** Una persona la rearma: vuelve a reposo y olvida los llenados de 24 h. La espera sigue contando. */
  rearmar(): void {
    this.estado = "reposo";
    this.causa = null;
    this.inicios = [];
  }

  /** Para un reinicio pedido (actualización, composición): la para sabiendo que la para. */
  parar(ahora_s: number): void {
    if (this.estado === "llenando") this.terminar(ahora_s);
  }

  llenando_s(ahora_s: number): number {
    return this.estado === "llenando" ? ahora_s - this.inicio_s : 0;
  }

  llenados24h(ahora_s: number): number {
    return this.inicios.filter((t) => ahora_s - t < RELLENADO_VENTANA_S).length;
  }

  espera_s(ahora_s: number, pausa_s: number): number {
    if (this.fin_s === null || this.estado === "llenando") return 0;
    const pasado = ahora_s - this.fin_s;
    return pasado < pausa_s ? pausa_s - pasado : 0;
  }

  /** El grupo `rellenado` de `/api/estado` y la respuesta del rearme. */
  json(ahora_s: number, pausa_s: number): EstadoRellenado {
    const bloqueada = this.estado === "bloqueada";
    return {
      estado: this.estado,
      causa: bloqueada ? this.causa : null,
      llenando_s: Math.floor(this.llenando_s(ahora_s)),
      llenados_24h: this.llenados24h(ahora_s),
      espera_s: bloqueada ? 0 : Math.ceil(this.espera_s(ahora_s, pausa_s)),
    };
  }
}

/** Por qué está bloqueada, para la persona. */
export const TEXTOS_CAUSA_BLOQUEO: Record<string, string> = {
  sin_nivel:
    "agotó su tiempo máximo sin que el flotador dijera que había agua: el flotador puede estar roto o atascado, la bomba sin agua de reserva o el depósito ser más grande de lo que llena en ese tiempo",
  limite_diario:
    "llegó a su límite de llenados en 24 h: puede haber una fuga o un flotador que bascula",
  reinicio: "la placa se reinició mientras llenaba (un corte de luz, el perro guardián o una caída de tensión al arrancar la bomba)",
};

/** Texto de la causa de un bloqueo; una que la web no conoce, tal cual. */
export function textoCausaBloqueo(causa: string | null | undefined): string {
  if (!causa) return "no dice la causa";
  return TEXTOS_CAUSA_BLOQUEO[causa] ?? `causa «${causa}»`;
}

/** Qué hay que mirar antes de rearmar, según la causa. */
export function revisarAntesDeRearmar(causa: string | null | undefined): string {
  switch (causa) {
    case "sin_nivel":
      return "Mira que el flotador sube y baja libre y que su cable está bien, que la bomba tiene agua de reserva y que no hay agua fuera del depósito.";
    case "limite_diario":
      return "Busca fugas en el depósito y los tubos, y mira que el flotador no bascule con el agua.";
    case "reinicio":
      return "Mira el nivel del depósito (que no se haya desbordado) y la alimentación: si la placa se cae al arrancar la bomba, la fuente se queda corta.";
    default:
      return "Mira el depósito, el flotador y la bomba.";
  }
}
