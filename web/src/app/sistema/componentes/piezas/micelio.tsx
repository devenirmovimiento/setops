import { ResumenActividadMicelio, SeccionMicelio } from "@/app/componentes/micelio";
import { tendenciaMicelio, type PuntoMicelio } from "@/lib/micelio";
import type { MicelioCultivo, ResumenMicelio } from "@/lib/micelio-datos";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

/**
 * Actividad del micelio de ejemplo: 24 días de un cultivo que pasó de incubación a
 * fructificación, con la subida del CO₂ creciendo al colonizar, un pico en la primera
 * oleada y la bajada después de cosecharla.
 */
const MICELIO = (() => {
  const dia = 86_400;
  const inicio = AHORA_S - 24 * dia;
  const valor = (d: number) => (d < 10 ? 0.6 + d * 0.35 : d < 16 ? 4.1 + (d - 10) * 0.25 : 5.6 - (d - 16) * 0.4);
  const puntos: PuntoMicelio[] = Array.from({ length: 24 }, (_, d) => ({
    t: inicio + d * dia,
    v: d === 7 ? null : Number(valor(d).toFixed(2)),
    tramos: d === 7 ? 0 : 40 + (d % 5),
    descartados: d === 7 ? 12 : 3,
  }));
  const datos: MicelioCultivo = {
    cubo_s: dia,
    cajas: [{ estacion_id: 1, nombre: "caja1", desde_s: inicio, hasta_s: AHORA_S, puntos }],
    tramos: puntos.reduce((s, p) => s + p.tramos, 0),
    descartados: puntos.reduce((s, p) => s + p.descartados, 0),
    compartida: [{ id: 2, nombre: "Shiitake de ejemplo", estacion_nombre: "caja1" }],
  };
  const dias = puntos.slice(-7);
  const resumen: ResumenMicelio = {
    ...tendenciaMicelio(dias),
    dias,
    linea: dias.flatMap((p) => [0, 1, 2, 3].map((k) => ({ t: p.t + k * 6 * 3_600, v: p.v === null ? null : p.v + (k - 1.5) * 0.1, tramos: 10, descartados: 1 }))),
    desde_s: dias[0].t,
    hasta_s: AHORA_S,
  };
  const marcas = [
    { t: inicio + 10 * dia, tipo: "fase" as const, texto: "Fase: fructificación", estacion_id: 1 },
    { t: inicio + 15 * dia, tipo: "cosecha" as const, texto: "Cosecha, oleada 1: 420 g", estacion_id: 1 },
  ];
  return { datos, resumen, marcas, inicio };
})();

export function CatalogoMicelio() {
  return (
    <Pieza
      id="micelio"
      origen={
        <>
          <code>SeccionMicelio</code>, <code>ResumenActividadMicelio</code> y <code>ExplicacionMicelio</code> (
          <code>micelio.tsx</code>, con los cálculos de <code>src/lib/micelio.ts</code>): la velocidad de subida del CO₂
          con el ventilador parado a lo largo de la vida de un cultivo, con sus cambios de fase y cosechas marcados, y
          la tendencia de los últimos días en una frase con su minigráfica. Siempre con la explicación de qué es y qué
          no es, y con el aviso si la caja se comparte.
        </>
      }
    >
      <SeccionMicelio
        cultivoId={1}
        datos={MICELIO.datos}
        visible={{ desde_s: MICELIO.inicio, hasta_s: AHORA_S }}
        marcas={MICELIO.marcas}
        zona={ZONA}
      />
      <h3>Tendencia en «Cómo va»</h3>
      <ResumenActividadMicelio resumen={MICELIO.resumen} companeros={[]} href="#micelio" />
    </Pieza>
  );
}
