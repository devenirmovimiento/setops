// Los valores de partida del formulario de la página «Perfiles» (formulario-perfil.tsx): los de
// un perfil que se edita o se duplica, o los de fábrica para uno nuevo. Son los textos de cada
// campo, con coma decimal, como los escribiría la persona.

import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { CAMPO_BRILLO_LUZ } from "@/lib/brillo-luz";
import { CAMPOS, RUTAS_CASILLAS, camposDeTramosDeMas, esDePerfil, valoresConLazos, type ConsignasPerfil } from "@/lib/consignas-formulario";
import { camposDeFranja } from "@/lib/franja-agua";
import { camposDeLuz } from "@/lib/horario-luz";
import { camposDeLuces } from "@/lib/luces-perfil";
import { DIA_DESDE_POR_DEFECTO_MIN, NOCHE_DESDE_POR_DEFECTO_MIN, type Perfil } from "@/lib/perfiles";
import { CAMPO_UMBRAL_RIEGO } from "@/lib/umbral-riego";
import type { ValoresPerfil } from "./acciones";

/** «08:00» para un `<input type="time">`. */
function hora(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Los campos de un perfil de esas consignas y sus casillas «no regular», por su ruta y con `prefijo` delante. */
function campos(consignas: ConsignasPerfil, prefijo = ""): ValoresPerfil {
  const valores = valoresConLazos(consignas);
  const rutas = [...RUTAS_CASILLAS, ...CAMPOS.filter(esDePerfil).map((c) => c.ruta)];
  return Object.fromEntries(rutas.map((ruta) => [`${prefijo}${ruta}`, valores[ruta] ?? ""]));
}

/**
 * El formulario relleno con un perfil (`nombre` aparte: el de la copia al duplicar). Sin
 * variante de noche, la de partida: las mismas consignas, de 8:00 a 20:00 y desactivada.
 */
export function valoresDePerfil(
  perfil: Pick<Perfil, "consignas" | "noche" | "luz" | "luz_brillo_pct" | "riego_umbral_pct" | "agua" | "luces" | "descripcion">,
  nombre: string,
): ValoresPerfil {
  const noche = perfil.noche;
  return {
    nombre,
    descripcion: perfil.descripcion,
    ...campos(perfil.consignas),
    ...camposDeLuz(perfil.luz),
    [CAMPO_BRILLO_LUZ]: perfil.luz_brillo_pct == null ? "" : String(perfil.luz_brillo_pct),
    ...camposDeLuces(perfil.luces),
    [CAMPO_UMBRAL_RIEGO]: perfil.riego_umbral_pct == null ? "" : String(perfil.riego_umbral_pct),
    ...camposDeFranja(perfil.agua),
    noche_activa: noche?.activa ? "si" : "",
    "noche.dia_desde": hora(noche?.dia_desde_min ?? DIA_DESDE_POR_DEFECTO_MIN),
    "noche.noche_desde": hora(noche?.noche_desde_min ?? NOCHE_DESDE_POR_DEFECTO_MIN),
    ...campos(noche?.consignas ?? perfil.consignas, "noche."),
    // Los cuatro huecos de «Más tramos al día»: los que no se usan, sin hora y con las consignas de la noche.
    ...camposDeTramosDeMas(noche?.tramos, noche?.consignas ?? perfil.consignas),
  };
}

/** Un perfil nuevo: sin nombre ni descripción, con los valores de fábrica de la estación. */
export function valoresDeFabrica(): ValoresPerfil {
  const { humedad, co2, temperatura, renovacion } = CONSIGNAS_DE_FABRICA;
  const consignas: ConsignasPerfil = {
    humedad: { objetivo_pct: humedad.objetivo_pct, banda_pct: humedad.banda_pct },
    co2,
    temperatura,
    renovacion,
  };
  return valoresDePerfil({ consignas, noche: null, luz: null, descripcion: "" }, "");
}
