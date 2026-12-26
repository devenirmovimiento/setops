// Los turnos del recolector (src/lib/recolector.ts): cuántas estaciones se sondean a la vez.
// Sin tope, con 30 cajas cada vuelta abriría 30 conexiones de golpe. El tope solo no basta:
// una caja caída ocupa su turno hasta que vence la espera de la petición (3 s), y unas cuantas
// juntas dejarían a las demás en la cola. Por eso las que fallaron en su último sondeo («lentas»)
// solo pueden ocupar una parte de los turnos, y los demás quedan siempre para las que responden.
//
// No depende de nada, para poder probarlo.

/** Cuántas estaciones se sondean a la vez, como mucho. */
export const SONDEOS_A_LA_VEZ = 8;
/** De esos turnos, cuántos pueden ocupar a la vez las que fallaron en su último sondeo. */
export const SONDEOS_LENTOS_A_LA_VEZ = 4;

interface EnCola {
  id: number;
  lenta: boolean;
  entrar: () => void;
}

export class TurnosSondeo {
  /** Quién tiene turno, y si entró como lenta. */
  private readonly dentro = new Map<number, boolean>();
  private cola: EnCola[] = [];

  constructor(
    private readonly maximo = SONDEOS_A_LA_VEZ,
    private readonly maximoLentas = SONDEOS_LENTOS_A_LA_VEZ,
  ) {}

  private cabe(lenta: boolean): boolean {
    if (this.dentro.size >= this.maximo) return false;
    return !lenta || [...this.dentro.values()].filter(Boolean).length < this.maximoLentas;
  }

  /**
   * Pide turno. Devuelve `null` si entra ya, y si no, la promesa de cuando le toque. Con
   * `delante` (alguien lo está esperando) se pone el primero de la cola. Quien entra tiene que
   * llamar a `soltar` al acabar; una misma estación no pide turno dos veces a la vez.
   */
  pedir(id: number, { lenta = false, delante = false }: { lenta?: boolean; delante?: boolean } = {}): Promise<void> | null {
    if (this.cabe(lenta)) {
      this.dentro.set(id, lenta);
      return null;
    }
    return new Promise((entrar) => {
      const puesto = { id, lenta, entrar };
      if (delante) this.cola.unshift(puesto);
      else this.cola.push(puesto);
    });
  }

  /** Pone la primera a una estación que espera turno. `false` si no estaba esperando. */
  adelantar(id: number): boolean {
    const puesto = this.cola.find((p) => p.id === id);
    if (!puesto) return false;
    this.cola = [puesto, ...this.cola.filter((p) => p !== puesto)];
    return true;
  }

  soltar(id: number): void {
    this.dentro.delete(id);
    for (;;) {
      const i = this.cola.findIndex((p) => this.cabe(p.lenta));
      if (i < 0) return;
      const [puesto] = this.cola.splice(i, 1);
      this.dentro.set(puesto.id, puesto.lenta);
      puesto.entrar();
    }
  }
}

/**
 * Cuánto espera cada estación desde el principio de la vuelta, en ms: repartidas por igual a lo
 * largo de `reparto_ms` en el orden dado, que es siempre el mismo, así que cada una se sondea
 * siempre a la misma altura del periodo. Con las que caben de una vez (`SONDEOS_A_LA_VEZ`), ninguna espera.
 */
export function esperasDeReparto(cuantas: number, reparto_ms: number): number[] {
  if (cuantas <= SONDEOS_A_LA_VEZ) return Array.from({ length: cuantas }, () => 0);
  return Array.from({ length: cuantas }, (_, i) => Math.round((i * reparto_ms) / cuantas));
}
