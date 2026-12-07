// La corrección de calibración del SHT45 en «Placa y composición» de una estación
// (/estaciones/<id>/composicion#correccion): qué enseña el formulario. Sin React ni peticiones: junta lo que ya se leyó
// (el último estado del recolector, los ajustes de la estación y la comparación con las
// otras cajas del bloque «Salud») y dice si se puede corregir y con qué ayudas.
//
// La corrección la aplica el firmware (docs/api.md, «/api/ajustes»): suma un valor fijo a
// la humedad y a la temperatura que mide el SHT45, publica el resultado y regula con él.

import { conCorreccionSht45 } from "@/lib/api-estacion/ajustes";
import { CAPACIDADES, type Ajustes, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { ComparacionCajas, VariableComparada } from "@/lib/salud";

/** Humedad y temperatura del SHT45; `null` lo que no se tiene. */
export interface ParSht45 {
  humedad_pct: number | null;
  temperatura_c: number | null;
}

/** La diferencia media con otra caja (esta menos la otra), de la comparación de «Salud». */
export interface AyudaComparacion {
  otra: { id: number; nombre: string };
  /** `null` si no hay ninguna hora comparable de esa variable. */
  humedad: { media: number; horas: number } | null;
  temperatura: { media: number; horas: number } | null;
}

export type CorreccionDisponible =
  | {
      disponible: true;
      /** Los ajustes en uso, con la corrección. */
      ajustes: Ajustes & { correccion_humedad_pct: number; correccion_temperatura_c: number };
      /** Lo que mide el sensor ahora, sin corregir; `null` si la estación no da datos. */
      medido: ParSht45 | null;
      /** Lo que publica ahora, ya corregido. */
      corregido: ParSht45 | null;
      ayudas: AyudaComparacion[];
    }
  | {
      disponible: false;
      motivo: "incompatible" | "sin_capacidad" | "sin_ajustes";
      /** La explicación para la persona. */
      texto: string;
    };

function ayudaDe(c: ComparacionCajas): AyudaComparacion {
  const de = (variable: VariableComparada) => {
    const d = c.variables.find((v) => v.variable === variable);
    return d && d.media !== null && d.horas > 0 ? { media: d.media, horas: d.horas } : null;
  };
  return { otra: { id: c.otra.id, nombre: c.otra.nombre }, humedad: de("humedad"), temperatura: de("temperatura") };
}

/**
 * Lo que el formulario de la corrección tiene para enseñar. `estado` es el último de la
 * estación solo si está dando datos ahora (si no, `null`: lo medido sería viejo).
 */
export function datosCorreccion(
  estacion: Pick<Estacion, "capacidades" | "version_api">,
  estado: EstadoEstacion | null,
  leidos: { ajustes: Ajustes | null; error: string | null },
  comparaciones: readonly ComparacionCajas[],
): CorreccionDisponible {
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) {
    return {
      disponible: false,
      motivo: "incompatible",
      texto: `No se puede cambiar la corrección de esta estación desde la web: ${incompatible}.`,
    };
  }
  if (!tieneCapacidad(estacion, CAPACIDADES.correccion_sht45)) {
    return {
      disponible: false,
      motivo: "sin_capacidad",
      texto:
        "El firmware de esta estación no admite corregir la calibración del SHT45 (capacidad correccion_sht45, " +
        "desde el 0.20.0): publica y regula con lo que mide el sensor, tal cual. Actualízalo para poder igualarlo " +
        "con otro sensor.",
    };
  }
  if (!leidos.ajustes || !conCorreccionSht45(leidos.ajustes)) {
    return {
      disponible: false,
      motivo: "sin_ajustes",
      texto: `No se ha podido leer la corrección que tiene ahora la estación${
        leidos.error ? ` (${leidos.error})` : ""
      }: hasta que responda no se puede cambiar.`,
    };
  }
  const sht45 = estado?.sensores.sht45 ?? null;
  return {
    disponible: true,
    ajustes: leidos.ajustes,
    medido: sht45?.medido ? { humedad_pct: sht45.medido.humedad_pct, temperatura_c: sht45.medido.temperatura_c } : null,
    corregido: sht45 ? { humedad_pct: sht45.humedad_pct, temperatura_c: sht45.temperatura_c } : null,
    ayudas: comparaciones.map(ayudaDe),
  };
}
