import { Minigrafica } from "@/app/componentes/minigrafica";
import { AHORA_S, DIA_S, PUNTOS } from "../datos";
import { Pieza } from "../pieza";

export function CatalogoMinigrafica() {
  return (
    <Pieza
      id="minigrafica"
      origen={
        <>
          <code>Minigrafica</code> (<code>minigrafica.tsx</code>): las últimas 24 h de una magnitud, sin ejes, junto
          a su valor. El dibujo es decorativo; lo que dice va en un texto para lectores de pantalla.
        </>
      }
    >
      <dl className="medidas">
        {(
          [
            ["Humedad", "humedad_pct", "%", 0, 4, "hr", "91,2"],
            ["CO₂", "co2_ppm", "ppm", 0, 200, "co2", "720"],
            ["Temperatura", "temperatura_c", "°C", 1, 2, "temp", "19,6"],
          ] as const
        ).map(([titulo, campo, unidad, decimales, minimoRango, tono, valor]) => (
          <div key={campo}>
            <dt>{titulo}</dt>
            <dd>
              {valor}
              <small> {unidad}</small>
            </dd>
            <dd className="mini">
              <Minigrafica
                serie={PUNTOS.map((p) => ({ t: p.t, v: p[campo] }))}
                desde_s={AHORA_S - DIA_S}
                hasta_s={AHORA_S}
                unidad={unidad}
                decimales={decimales}
                minimoRango={minimoRango}
                tono={tono}
              />
            </dd>
          </div>
        ))}
      </dl>
      <p className="meta">
        Tonos: <code>hr</code>, <code>co2</code> y <code>temp</code>.
      </p>
    </Pieza>
  );
}
