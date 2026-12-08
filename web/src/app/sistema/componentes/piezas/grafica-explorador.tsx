import { GraficaExplorador } from "@/app/componentes/grafica-explorador";
import { AHORA_S, CUBO_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Pieza } from "../pieza";

export function CatalogoGraficaExplorador() {
  return (
    <Pieza
      id="grafica-explorador"
      origen={
        <>
          <code>GraficaExplorador</code> (<code>grafica-explorador.tsx</code>): una magnitud con una línea por
          caja, la del explorador de <code>/graficas</code>. Cada caja se distingue por el trazo y el marcador de su
          línea además del color, la leyenda va dentro del SVG y las marcas del periodo son líneas verticales con su
          texto. Con <code>hrefZoom</code> se acerca arrastrando; debajo, la descarga en PNG o SVG, el resumen por
          caja y la tabla.
        </>
      }
    >
      <div className="graficas-explorador">
        <GraficaExplorador
          id="ejemplo-varias-cajas"
          magnitud="humedad"
          series={[
            { nombre: "caja1", indice: 0, puntos: PUNTOS },
            {
              nombre: "caja2",
              indice: 1,
              puntos: PUNTOS.map((p) => ({ ...p, humedad_pct: p.humedad_pct === null ? null : p.humedad_pct - 4 })),
            },
          ]}
          visible={{ desde_s: AHORA_S - DIA_S, hasta_s: AHORA_S }}
          cubo_s={CUBO_S}
          zona={ZONA}
          marcas={[
            { t: AHORA_S - DIA_S / 2, tipo: "fase", texto: "Fase: fructificación", estacion_id: 1 },
            { t: AHORA_S - DIA_S / 4, tipo: "alerta", texto: "Alerta: humedad baja", estacion_id: 2 },
          ]}
        />
      </div>
    </Pieza>
  );
}
