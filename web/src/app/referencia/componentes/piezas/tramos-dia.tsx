import { TramosDia } from "@/app/componentes/tramos-dia";
import type { HorasCiclo, IdTramo } from "@/lib/tramos";
import { Pieza } from "../pieza";

/** Día y noche, sin más. */
const DOS: HorasCiclo = { dia_desde_min: 8 * 60, noche_desde_min: 20 * 60 };

/** El máximo: día, noche y cuatro tramos de más, con la noche pasando por la medianoche. */
const SEIS: HorasCiclo = {
  dia_desde_min: 7 * 60,
  noche_desde_min: 21 * 60,
  tramos: [{ desde_min: 4 * 60 }, { desde_min: 10 * 60 }, { desde_min: 14 * 60 }, { desde_min: 17 * 60 + 30 }],
};

const DETALLE: Record<string, string> = {
  dia: "HR 80 %, 22 °C",
  noche: "HR 90 %, 14 °C",
  t240: "niebla de madrugada: HR 97 %, 13 °C",
  t600: "HR 70 %, 24 °C",
  t840: "bajón del mediodía: HR 60 %, 26 °C",
  t1050: "HR 85 %, 20 °C",
};

export function CatalogoTramosDia() {
  return (
    <Pieza
      id="tramos-dia"
      origen={
        <>
          <code>TramosDia</code> (<code>tramos-dia.tsx</code>, con las cuentas de <code>src/lib/tramos.ts</code>): el día
          partido en los tramos del ciclo de consignas, día, noche y hasta cuatro de más (firmware 0.51.0). Una barra de 0 a
          24 h con un trozo por tramo, el que cruza la medianoche en dos, y debajo la lista que dice lo mismo con palabras.
          Cada trozo lleva el número de su tramo y la noche va rayada: no se lee solo por el color. Sin JavaScript.
        </>
      }
    >
      <h3>Día y noche</h3>
      <TramosDia horas={DOS} detalle={(id: IdTramo) => DETALLE[id] ?? null} />
      <h3>Seis tramos, con el que rige y la hora de ahora</h3>
      <TramosDia horas={SEIS} vigente="t840" ahora_min={15 * 60 + 20} detalle={(id: IdTramo) => DETALLE[id] ?? null} titulo="Bosque nuboso" />
    </Pieza>
  );
}
