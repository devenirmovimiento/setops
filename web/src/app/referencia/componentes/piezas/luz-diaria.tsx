import { BloqueDli } from "@/app/componentes/bloque-dli";
import type { ResumenDli } from "@/lib/dli-datos";
import { inicioDelDia, sumarDias } from "@/lib/tareas";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

const HOY = inicioDelDia(AHORA_S, ZONA);
const RESUMEN: ResumenDli = {
  dias: [8.6, 8.4, null, 5.1, 8.7, 8.5, 4.2].map((mol, i) => ({
    dia: sumarDias(HOY, i - 6, ZONA),
    dli:
      mol === null
        ? null
        : { dia: sumarDias(HOY, i - 6, ZONA), mol, origen: i === 1 ? "horario" : "sensor", incompleto: i === 3, enCurso: i === 6, con_luz_s: i === 6 ? 21_000 : 43_200, carga_s: 25_920 },
  })),
  falta: null,
  pedidas: [
    {
      clave: "ejemplo:1",
      fase: "Vegetativo",
      cultivos: ["Albahaca de ejemplo"],
      dli: { min: 10, max: 14 },
      horas_luz: { min: 12, max: 16 },
      ayuda: "Con esta luz al 60 % harían falta 14 h para llegar a 10 mol·m⁻²·día⁻¹. Ahora está 12 h al día.",
    },
  ],
};

export function CatalogoLuzDiaria() {
  return (
    <Pieza
      id="luz-diaria"
      origen={
        <>
          <code>BloqueDli</code> (<code>bloque-dli.tsx</code>, con los cálculos de <code>src/lib/dli.ts</code>): la luz diaria estimada de una caja,
          en «Ahora» y en «Cómo va» de sus cultivos. Cada valor dice si sale del sensor o del horario y si el día está entero. Si no se puede
          estimar, dice qué falta y lleva a ponerlo.
        </>
      }
    >
      <BloqueDli resumen={RESUMEN} zona={ZONA} enlace="#luz-diaria" />
      <h3>Sin el dato de la lámpara</h3>
      <BloqueDli resumen={{ dias: [], falta: { que: "factor", luces: ["luz"] }, pedidas: [] }} zona={ZONA} enlace="#luz-diaria" />
    </Pieza>
  );
}
