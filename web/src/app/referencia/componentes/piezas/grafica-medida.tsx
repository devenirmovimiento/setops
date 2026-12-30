import { GraficaMedida } from "@/app/componentes/grafica-medida";
import { seriesDeMedidas, type MedidaApuntada } from "@/lib/medidas-cultivo";
import { AHORA_S, DIA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

const INICIO = AHORA_S - 40 * DIA_S;

/** La altura de dos plantas, cada semana, y el peso de un bloque medido una sola vez. */
const [ALTURA, PESO] = seriesDeMedidas([
  ...[4, 6.5, 11, 16.5, 21].flatMap((valor, i): MedidaApuntada[] => [
    { id: 2 * i + 1, ts: INICIO + (8 + i * 7) * DIA_S, medida: "altura", valor, unidad_medida: "cm", ejemplar: "Planta 1" },
    { id: 2 * i + 2, ts: INICIO + (8 + i * 7) * DIA_S, medida: "altura", valor: valor * 0.8, unidad_medida: "cm", ejemplar: "Planta 2" },
  ]),
  { id: 20, ts: INICIO + 20 * DIA_S, medida: "peso", valor: 850, unidad_medida: "g", ejemplar: null },
]);

const FASES = [
  { nombre: "Germinación", desde_s: INICIO, hasta_s: INICIO + 9 * DIA_S },
  { nombre: "Crecimiento", desde_s: INICIO + 9 * DIA_S, hasta_s: INICIO + 30 * DIA_S },
  { nombre: "Cosecha", desde_s: INICIO + 30 * DIA_S, hasta_s: AHORA_S },
];

export function CatalogoGraficaMedida() {
  const visible = { desde_s: INICIO, hasta_s: AHORA_S };
  return (
    <Pieza
      id="grafica-medida"
      origen={
        <>
          <code>GraficaMedida</code> (<code>grafica-medida.tsx</code>, con las cuentas de{" "}
          <code>src/lib/medidas-cultivo.ts</code>): lo que alguien mide en la planta o el bloque, una línea por
          ejemplar sobre las fases del cultivo, y a qué ritmo cambia. Con una sola medida aún no hay ritmo.
        </>
      }
    >
      <GraficaMedida id="catalogo-altura" serie={ALTURA} fases={FASES} visible={visible} zona={ZONA} />
      <GraficaMedida id="catalogo-peso" serie={PESO} fases={[]} visible={visible} zona={ZONA} />
    </Pieza>
  );
}
