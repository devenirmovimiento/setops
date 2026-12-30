import { EnTusCajas, TextoEncaje } from "@/app/componentes/encaje-caja";
import type { EncajeCaja } from "@/lib/encaje";
import { Ejemplo, Pieza } from "../pieza";

/** Una caja sin aparato de frío y otra que cumple, de una especie inventada. */
const NO_LLEGA: EncajeCaja = {
  veredicto: "no",
  variables: [
    {
      magnitud: "temperatura",
      veredicto: "no",
      pide: "Reposo, de noche (10-14 °C)",
      motivo: "sin aparato de frío no baja de la temperatura de la habitación: lo más frío que ha medido es 21 °C",
      ayuda: "frio",
    },
    { magnitud: "humedad", veredicto: "justo", pide: "Reposo (80-90 %)", motivo: "cuando se le ha pedido, ha estado dentro el 62 % del tiempo", ayuda: null },
    { magnitud: "co2", veredicto: "sin-datos", pide: "Reposo (como mucho 1000 ppm)", motivo: "la caja no lleva sensor de CO₂", ayuda: "sensor_co2" },
  ],
  conseguido: [{ magnitud: "temperatura", dias: 30, p5: 21.2, p95: 24.1, dia_noche: 1.3, oscila: 0.8 }],
};
const LLEGA: EncajeCaja = {
  veredicto: "llega",
  variables: [{ magnitud: "temperatura", veredicto: "llega", pide: "Reposo, de noche (10-14 °C)", motivo: "cuando se le ha pedido, ha estado dentro el 96 % del tiempo", ayuda: null }],
  conseguido: [{ magnitud: "temperatura", dias: 30, p5: 12.1, p95: 22.4, dia_noche: 8.6, oscila: 0.6 }],
};

export function CatalogoEncajeCaja() {
  return (
    <Pieza
      id="encaje-caja"
      origen={
        <>
          <code>TextoEncaje</code> y <code>EnTusCajas</code> (<code>encaje-caja.tsx</code>, con las cuentas de <code>src/lib/encaje.ts</code>):
          si una caja puede con una especie, por lo que ha medido hasta ahora, con el motivo de cada variable y lo que ayudaría.
          La línea va en el paso «Dónde» del asistente y en su resumen; el bloque, en la ficha de la especie.
        </>
      }
    >
      <Ejemplo nombre="TextoEncaje">
        <TextoEncaje e={NO_LLEGA} />
      </Ejemplo>
      <Ejemplo nombre="EnTusCajas">
        <EnTusCajas
          especie="ejemplo"
          cajas={[
            { id: 1, nombre: "caja1", encaje: LLEGA },
            { id: 2, nombre: "caja2", encaje: NO_LLEGA },
          ]}
        />
      </Ejemplo>
    </Pieza>
  );
}
