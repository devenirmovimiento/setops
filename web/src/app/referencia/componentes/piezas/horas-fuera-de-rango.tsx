import { HorasFueraDeRango, TextoFueraDeRango } from "@/app/componentes/estres-cultivo";
import type { EstresCultivo } from "@/lib/estres-cultivo";
import { tiempoEnRango } from "@/lib/tiempo-en-rango";
import { Ejemplo, Pieza } from "../pieza";

const HORA = 3_600;
const DESDE = Date.UTC(2026, 10, 3, 9, 0) / 1000;

/** Un día con dos horas a 33 °C, ocho sin datos y el resto a 24 °C, de una especie inventada. */
const DIA = [
  { valor: 33, dura_s: 2 * HORA },
  { valor: 24, dura_s: 14 * HORA },
];
const TEMPERATURA = {
  magnitud: "temperatura",
  ideal: tiempoEnRango(DIA, { min: 18, max: 26 }, 24 * HORA),
  critico: tiempoEnRango(DIA, { min: null, max: 30 }, 24 * HORA),
  lados_criticos: { debajo: false, encima: true },
} as const;

const ESTRES: EstresCultivo = {
  motivo: null,
  especie: "Orquídea",
  fases: [],
  total: [TEMPERATURA],
  episodios: [
    {
      magnitud: "temperatura",
      nivel: "critico",
      lado: "encima",
      desde_s: DESDE,
      hasta_s: DESDE + 2 * HORA,
      fuera_s: 2 * HORA,
      acumulado: 6,
      peor: 33,
      limite: 30,
      aproximado: false,
      estacion_id: 1,
      estacion_nombre: "caja1",
      fase: "Crecimiento",
      causas: [{ clase: "actuador", texto: "El extractor funciona, pero la temperatura no baja", desde_s: DESDE + 600 }],
      href: "#horas-fuera-de-rango",
    },
  ],
  total_episodios: 1,
  breves: 2,
  sin_limites_s: 0,
  fuera_de_caja_s: 0,
  aproximado: true,
  noche_sin_horas: false,
};

export function CatalogoEstresCultivo() {
  return (
    <Pieza
      id="horas-fuera-de-rango"
      origen={
        <>
          <code>HorasFueraDeRango</code> y <code>TextoFueraDeRango</code> (<code>estres-cultivo.tsx</code>, con las cuentas de{" "}
          <code>src/lib/estres-cultivo.ts</code>): cuánto se ha salido el clima de lo que admite la especie, y en qué
          episodios. El bloque va en el resumen del cultivo y en su informe; la frase, en la comparación. Lo que falta sale
          como «Sin datos», nunca como bien.
        </>
      }
    >
      <Ejemplo nombre="HorasFueraDeRango">
        <HorasFueraDeRango estres={ESTRES} nombre="Mi orquídea" zona="Europe/Madrid" episodios={3} />
      </Ejemplo>
      <Ejemplo nombre="TextoFueraDeRango">
        <p>
          <TextoFueraDeRango estres={ESTRES} magnitud="temperatura" nivel="critico" />
        </p>
      </Ejemplo>
    </Pieza>
  );
}
