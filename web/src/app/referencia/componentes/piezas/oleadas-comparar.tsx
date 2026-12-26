import { BarrasOleadasComparar } from "@/app/componentes/comparar-cultivos";
import type { CultivoComparado, OleadaComparada } from "@/lib/comparar";
import { Pieza } from "../pieza";

/** Una oleada de ejemplo: lo que lee la gráfica (gramos, día y número). */
const oleada = (n: number | null, gramos: number, dia: number): OleadaComparada => ({
  oleada: n,
  cosechas: 1,
  gramos,
  por_unidad: [],
  eficiencia_pct: null,
  primera: 0,
  ultima: 0,
  dias_desde_anterior: null,
  dia,
});

const cultivo = (id: number, nombre: string) => ({ id, nombre }) as CultivoComparado["cultivo"];

const CULTIVOS: Pick<CultivoComparado, "cultivo" | "oleadas">[] = [
  { cultivo: cultivo(1, "Gírgola, lote 3"), oleadas: [oleada(1, 620, 21), oleada(2, 340, 33), oleada(3, 120, 47)] },
  { cultivo: cultivo(2, "Gírgola, lote 4"), oleadas: [oleada(1, 540, 19), oleada(2, 410, 30)] },
  { cultivo: cultivo(3, "Shiitake, bloque 1"), oleadas: [oleada(1, 280, 64)] },
];

export function CatalogoOleadasComparar() {
  return (
    <Pieza
      id="oleadas-comparar"
      origen={
        <>
          <code>BarrasOleadasComparar</code> (<code>comparar-cultivos.tsx</code>): lo cosechado en cada oleada de
          varios cultivos, agrupado por oleada, con una barra por cultivo. Cada barra lleva el color y, en el borde, el
          trazo de la línea de su cultivo en las gráficas de comparar, y la leyenda lo dice en texto. Debajo, un resumen
          por cultivo y la tabla con los gramos y el día de cultivo de cada oleada. En pantallas estrechas usa su dibujo
          más alto.
        </>
      }
    >
      <div className="graficas">
        <BarrasOleadasComparar cultivos={CULTIVOS} />
      </div>
    </Pieza>
  );
}
