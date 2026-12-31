// Lo que una receta pide y una caja no puede dar, para avisarlo antes de empezar un cultivo en
// ella (el paso «Dónde» y el resumen del asistente, src/lib/asistente-cultivo.ts). Nunca
// bloquea: hay quien calienta la habitación o pone una lámpara aparte. Se mira cada fase:
// - el perfil (y su noche, si está activa) dice qué lazos regula: humedad, temperatura, CO₂ y
//   renovación (src/lib/api-estacion/consignas.ts);
// - la luz la dice el horario del perfil, si lo lleva (src/lib/horario-luz.ts): con un tramo
//   encendido la pide; «siempre apagada», no. Sin horario, la pide la clase de la fase según el
//   tipo de cultivo (`clasesConLuz`, src/lib/tipo-cultivo.ts).
// Qué lleva la caja sale de su estado o de su última composición (src/lib/piezas-estacion.ts);
// de lo que no se sabe no se avisa. Sin React ni base de datos.

import { regula } from "./api-estacion/consignas";
import type { ConsignasPerfil } from "./consignas-formulario";
import type { Perfil } from "./perfiles";
import type { PiezasCaja } from "./piezas-caja";
import type { Receta } from "./recetas";
import { vocabulario } from "./tipo-cultivo";

/** Lo que se sabe de una caja; `luz` a `null`, no se sabe. */
export interface EquipoCaja {
  piezas: PiezasCaja;
  luz: boolean | null;
}

export interface FaltaEnCaja {
  pieza: "atomizadores" | "calentador" | "ventilador" | "co2" | "luz";
  /** Qué pide la receta, qué le falta a la caja y qué pasará. */
  texto: string;
}

/** «24 °C», o «18-24 °C» si las fases piden valores distintos. */
function valores(lista: number[], unidad: string): string {
  const f = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
  const [min, max] = [Math.min(...lista), Math.max(...lista)];
  return `${min === max ? f(min) : `${f(min)}-${f(max)}`} ${unidad}`;
}

/** Los nombres de las fases, entre comillas y sin repetir: «Incubación» y «Fructificación». */
function nombres(fases: { nombre: string }[]): string {
  const n = [...new Set(fases.map((f) => `«${f.nombre}»`))];
  return n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

/** Lo que le falta a la caja para esa receta, en frases. Vacío: puede con todo (o no se sabe). */
export function faltasDeCaja(
  receta: Pick<Receta, "tipo" | "fases">,
  perfiles: readonly Pick<Perfil, "id" | "consignas" | "noche" | "luz">[],
  { piezas, luz }: EquipoCaja,
): FaltaEnCaja[] {
  const { clasesConLuz } = vocabulario(receta.tipo);
  const fases = receta.fases.map((f) => {
    const perfil = perfiles.find((p) => p.id === f.perfil);
    const consignas: ConsignasPerfil[] = perfil ? [perfil.consignas, ...(perfil.noche?.activa ? [perfil.noche.consignas, ...(perfil.noche.tramos ?? []).map((t) => t.consignas)] : [])] : [];
    const pideLuz = perfil?.luz ? perfil.luz !== "apagada" : clasesConLuz.includes(f.clase);
    return { nombre: f.nombre, pideLuz, consignas };
  });
  /** Las fases con algún juego de consignas que lo pide, y solo esos juegos. */
  const que = (pide: (c: ConsignasPerfil) => boolean) =>
    fases.map((f) => ({ ...f, consignas: f.consignas.filter(pide) })).filter((f) => f.consignas.length > 0);
  const faltas: FaltaEnCaja[] = [];

  const humedad = que((c) => regula(c, "humedad"));
  if (!piezas.atomizadores && humedad.length > 0) {
    const pide = valores(humedad.flatMap((f) => f.consignas.map((c) => c.humedad.objetivo_pct)), "% de humedad");
    faltas.push({
      pieza: "atomizadores",
      texto: `La receta pide ${pide} en ${nombres(humedad)} y esta caja no tiene atomizadores: tendrá la humedad de la habitación.`,
    });
  }
  const temperatura = que((c) => regula(c, "temperatura"));
  if (!piezas.calentador && temperatura.length > 0) {
    const pide = valores(temperatura.flatMap((f) => f.consignas.map((c) => c.temperatura.objetivo_c)), "°C");
    faltas.push({
      pieza: "calentador",
      texto: `La receta pide ${pide} en ${nombres(temperatura)} y esta caja no tiene calentador: tendrá la temperatura de la habitación.`,
    });
  }
  const co2 = que((c) => regula(c, "co2"));
  const aire = que((c) => regula(c, "co2") || regula(c, "renovacion"));
  if (!piezas.ventilador && aire.length > 0) {
    faltas.push({
      pieza: "ventilador",
      texto: `La receta pide renovar el aire en ${nombres(aire)} y esta caja no tiene ventilador: habrá que abrirla a mano.`,
    });
  } else if (!piezas.co2 && co2.length > 0) {
    faltas.push({
      pieza: "co2",
      texto: `La receta pone un máximo de CO₂ en ${nombres(co2)} y esta caja no tiene sensor de CO₂: el ventilador no sabrá cuándo se pasa.`,
    });
  }
  const conLuz = fases.filter((f) => f.pideLuz);
  if (luz === false && conLuz.length > 0) {
    faltas.push({
      pieza: "luz",
      texto: `La receta necesita luz en ${nombres(conLuz)} y esta caja no tiene ninguna salida de luz: pon una lámpara aparte o añade la salida en la composición de la caja.`,
    });
  }
  return faltas;
}
