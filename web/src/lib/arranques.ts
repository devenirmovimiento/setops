// Registro de arranques de la placa (`GET /api/registro`, capacidad `registro`): la web
// anota un evento `reinicio` por cada arranque que no hubiera visto, con su motivo y lo que
// duró encendido el anterior. Lo llama el recolector (src/lib/recolector.ts) en el primer
// sondeo y cada vez que `diagnostico.arranques` cambia.
//
// `estaciones.ultimo_arranque` guarda el número del último arranque ya anotado, así que un
// reinicio de la web no repite nada. La primera vez que la web lee el registro de una
// estación (columna a NULL) solo toma nota del número: los arranques de antes de vigilarla
// no se anotan, porque su hora es desconocida y contarían como reinicios de hoy.
//
// La hora del evento: el arranque en curso empezó hace `uptime_s`; los anteriores que la
// web no vio (estaba apagada o sin conexión) se sitúan hacia atrás restando la duración que
// guarda la placa, que es un mínimo, así que esas horas son aproximadas
// (`datos.hora_aproximada`).

import type { DatabaseSync } from "node:sqlite";
import type { ArranquePlaca, MotivoReinicio, RegistroArranques } from "./api-estacion/tipos";
import { duracion } from "./duracion";
import { anotarEvento, type GravedadEvento } from "./eventos";

/** Cómo se cuenta cada `motivo_reinicio` (diagnóstico y registro de arranques). */
export const MOTIVOS_REINICIO: Record<string, string> = {
  encendido: "encendido (al darle corriente)",
  perro_guardian: "perro guardián (el firmware se colgó)",
  caida_tension: "caída de tensión",
  reinicio_pedido: "pedido (configuración o firmware nuevos)",
  panico: "fallo del firmware (pánico)",
  otro: "otro motivo",
};

export function textoMotivo(motivo: MotivoReinicio): string {
  return MOTIVOS_REINICIO[motivo] ?? motivo;
}

/** Los motivos que no son normales: un reinicio pedido o un encendido no preocupan. */
function gravedadDe(motivo: MotivoReinicio): GravedadEvento {
  return motivo === "reinicio_pedido" || motivo === "encendido" ? "info" : "aviso";
}

/** El último arranque ya anotado; `null` si aún no se ha leído nunca el registro. */
export function ultimoArranqueVisto(estacionId: number, db: DatabaseSync): number | null {
  const f = db.prepare("SELECT ultimo_arranque FROM estaciones WHERE id = ?").get(estacionId) as
    | { ultimo_arranque: number | null }
    | undefined;
  return f?.ultimo_arranque ?? null;
}

export interface ResultadoArranques {
  /** Eventos anotados. */
  anotados: number;
  /** Arranques que la placa ya no guarda (más de 16 desde la última vez): solo se cuentan. */
  perdidos: number;
}

/**
 * Los arranques de `registro` posteriores a `visto`. Si el contador de la placa es menor
 * que lo visto, su registro se ha vaciado (NVS borrada o corrupta): todo lo que trae es
 * nuevo. `perdidos`, los que pasaron y ya no están en el anillo.
 */
export function arranquesNuevos(
  registro: RegistroArranques,
  visto: number,
): { nuevos: ArranquePlaca[]; perdidos: number } {
  const desde = registro.arranques < visto ? 0 : visto;
  const nuevos = registro.reinicios.filter((r) => r.n > desde);
  const primero = nuevos[0]?.n ?? registro.arranques + 1;
  return { nuevos, perdidos: Math.max(0, primero - desde - 1) };
}

/**
 * Anota un evento `reinicio` por cada arranque de `registro` que no se hubiera anotado y
 * apunta el último en `estaciones.ultimo_arranque`, todo en una transacción. `uptime_s` es
 * el de la estación al leer el registro y `ahora_ms`, la hora de la web.
 */
export function anotarArranques(
  estacionId: number,
  registro: RegistroArranques,
  { uptime_s, ahora_ms, db }: { uptime_s: number; ahora_ms: number; db: DatabaseSync },
): ResultadoArranques {
  db.exec("BEGIN IMMEDIATE");
  try {
    const fila = db.prepare("SELECT ultimo_arranque FROM estaciones WHERE id = ?").get(estacionId) as
      | { ultimo_arranque: number | null }
      | undefined;
    // La estación se ha quitado mientras se le preguntaba.
    if (!fila) {
      db.exec("COMMIT");
      return { anotados: 0, perdidos: 0 };
    }
    const visto = fila.ultimo_arranque;
    let resultado: ResultadoArranques = { anotados: 0, perdidos: 0 };
    if (visto !== null && visto !== registro.arranques) {
      resultado = anotar(estacionId, registro, visto, uptime_s, ahora_ms, db);
    }
    if (visto !== registro.arranques) {
      db.prepare("UPDATE estaciones SET ultimo_arranque = ? WHERE id = ?").run(registro.arranques, estacionId);
    }
    db.exec("COMMIT");
    return resultado;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ya no había transacción */
    }
    throw e;
  }
}

function anotar(
  estacionId: number,
  registro: RegistroArranques,
  visto: number,
  uptime_s: number,
  ahora_ms: number,
  db: DatabaseSync,
): ResultadoArranques {
  const { nuevos, perdidos } = arranquesNuevos(registro, visto);
  const porNumero = new Map(registro.reinicios.map((r) => [r.n, r]));
  // Hora de inicio de cada arranque, del más nuevo hacia atrás: el último (el que está en
  // curso) empezó hace `uptime_s`; cada uno de los anteriores, lo que duró antes del siguiente.
  const inicio = new Map<number, { ts: number; aproximada: boolean }>();
  let ts = ahora_ms / 1000 - uptime_s;
  for (let i = registro.reinicios.length - 1; i >= 0; i--) {
    const r = registro.reinicios[i];
    inicio.set(r.n, { ts, aproximada: i < registro.reinicios.length - 1 });
    ts -= registro.reinicios[i - 1]?.duracion_s ?? 0;
  }
  let anotados = 0;
  nuevos.forEach((r, i) => {
    const anterior = porNumero.get(r.n - 1);
    // La placa guarda su uptime una vez por hora: 0 es que cayó antes de la primera.
    const duro =
      anterior?.duracion_s === null || anterior?.duracion_s === undefined
        ? ""
        : anterior.duracion_s === 0
          ? " (el arranque anterior duró menos de una hora)"
          : ` (el arranque anterior duró al menos ${duracion(anterior.duracion_s)})`;
    const sinGuardar = i === 0 && perdidos > 0 ? `; antes hubo ${perdidos} que la placa ya no guarda` : "";
    const hora = inicio.get(r.n)!;
    const id = anotarEvento(
      estacionId,
      {
        tipo: "reinicio",
        gravedad: gravedadDe(r.motivo),
        mensaje: `Arranque n.º ${r.n}: ${textoMotivo(r.motivo)}${duro}${sinGuardar}`,
        datos: {
          n: r.n,
          motivo: r.motivo,
          duracion_anterior_s: anterior?.duracion_s ?? null,
          ...(hora.aproximada ? { hora_aproximada: true } : {}),
          ...(i === 0 && perdidos > 0 ? { perdidos } : {}),
        },
      },
      Math.floor(hora.ts),
      db,
    );
    if (id !== null) anotados++;
  });
  return { anotados, perdidos };
}
