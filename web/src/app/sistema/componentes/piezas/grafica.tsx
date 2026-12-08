import { Grafica } from "@/app/componentes/grafica";
import { AHORA_S, CUBO_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Pieza } from "../pieza";

export function CatalogoGrafica() {
  return (
    <Pieza
      id="grafica"
      origen={
        <>
          <code>Grafica</code> (<code>grafica.tsx</code>): una serie con su consigna (banda, máximo o ninguna), el
          resumen en texto y la tabla por horas desplegable. Un hueco en los datos se deja en blanco, no se une.
        </>
      }
    >
      <div className="graficas">
        <Grafica
          titulo="Humedad relativa"
          unidad="%"
          decimales={1}
          minimoRango={10}
          campo="humedad_pct"
          consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
          tono="hr"
          puntos={PUNTOS}
          desde_s={AHORA_S - DIA_S}
          hasta_s={AHORA_S}
          cubo_s={CUBO_S}
          zona={ZONA}
        />
        <Grafica
          titulo="CO₂"
          unidad="ppm"
          decimales={0}
          minimoRango={200}
          campo="co2_ppm"
          consigna={{ tipo: "maximo", maximo: "co2_maximo_ppm" }}
          tono="co2"
          puntos={PUNTOS}
          desde_s={AHORA_S - DIA_S}
          hasta_s={AHORA_S}
          cubo_s={CUBO_S}
          zona={ZONA}
        />
        <Grafica
          titulo="Temperatura (sin datos)"
          unidad="°C"
          decimales={1}
          minimoRango={4}
          id="ejemplo-sin-datos"
          serie={[]}
          consigna={{ tipo: "ninguna" }}
          tono="temp"
          puntos={[]}
          desde_s={AHORA_S - DIA_S}
          hasta_s={AHORA_S}
          cubo_s={CUBO_S}
          zona={ZONA}
        />
      </div>
    </Pieza>
  );
}
