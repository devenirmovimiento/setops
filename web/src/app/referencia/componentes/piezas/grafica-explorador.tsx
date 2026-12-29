import { GraficaExplorador } from "@/app/componentes/grafica-explorador";
import { RejillaCajas } from "@/app/componentes/rejilla-cajas";
import { AHORA_S, CUBO_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Pieza } from "../pieza";
import type { PuntoHistorico } from "@/lib/historico";

/** Los puntos con el mínimo y el máximo de cada cubo, como los lee la vista de banda: ± `ancho`. */
function conExtremos(puntos: PuntoHistorico[], desfase: number, ancho: number): PuntoHistorico[] {
  return puntos.map((p, i) => {
    const v = p.humedad_pct === null ? null : p.humedad_pct + desfase;
    // Más abierta a ratos, como cuando el atomizador entra y sale dentro del cubo.
    const a = ancho * (1 + (i % 7) / 6);
    return { ...p, humedad_pct: v, humedad_pct_min: v === null ? null : v - a, humedad_pct_max: v === null ? null : v + a * 0.7 };
  });
}

export function CatalogoGraficaExplorador() {
  return (
    <Pieza
      id="grafica-explorador"
      origen={
        <>
          <code>GraficaExplorador</code> (<code>grafica-explorador.tsx</code>): una magnitud con una línea por
          caja, la del explorador de <code>/graficas</code>. Si los puntos traen su mínimo y su máximo (la vista por
          defecto), cada caja es su media con una banda tenue del mínimo al máximo (<code>BandaExtremos</code>), por
          encima de la consigna. Cada caja se distingue por el trazo y el marcador de su línea además del color, la
          leyenda va dentro del SVG y las marcas del periodo son líneas verticales con su texto (las alertas pegadas, en
          una con su número). Cada límite dice de qué caja es al final de su línea (<code>RotulosLimite</code>); el que
          comparten varias se dibuja una vez, con sus nombres. Con{" "}
          <code>dominio</code> comparte la escala con otras gráficas de la magnitud, con <code>cursor</code> marca el
          instante que se lee en las demás de su grupo y con <code>hrefZoom</code> se acerca arrastrando; con <code>sola</code> (una gráfica sola en
          su sección) lleva además un dibujo panorámico que en una pantalla ancha llena la fila; debajo, la
          descarga en PNG o SVG, el resumen por caja y la tabla. Para más de seis cajas,{" "}
          <code>RejillaCajas</code> (<code>rejilla-cajas.tsx</code>): una minigráfica por caja, todas con la misma
          escala, con la consigna de fondo, la última cifra y su mínimo y su máximo; el nombre abre esa caja sola.
        </>
      }
    >
      <div className="graficas-explorador">
        <GraficaExplorador
          id="ejemplo-varias-cajas"
          magnitud="humedad"
          series={[
            { nombre: "caja1", indice: 0, puntos: conExtremos(PUNTOS, 0, 1.2) },
            { nombre: "caja2", indice: 1, puntos: conExtremos(PUNTOS, -4, 0.8) },
          ]}
          visible={{ desde_s: AHORA_S - DIA_S, hasta_s: AHORA_S }}
          cubo_s={CUBO_S}
          zona={ZONA}
          cursor="catalogo-explorador"
          sola
          marcas={[
            { t: AHORA_S - DIA_S / 2, tipo: "fase", texto: "Fase: fructificación", estacion_id: 1 },
            { t: AHORA_S - DIA_S / 4, tipo: "alerta", texto: "Alerta: humedad baja", estacion_id: 2 },
          ]}
        />
      </div>
      <RejillaCajas
        magnitud="humedad"
        visible={{ desde_s: AHORA_S - DIA_S, hasta_s: AHORA_S }}
        cubo_s={CUBO_S}
        cajas={[0, -4, 2, -9, 1, -2, 3, 0].map((desfase, i) => ({
          id: i + 1,
          nombre: `caja${i + 1}`,
          // La última, sin datos en el periodo.
          puntos: i === 7 ? [] : conExtremos(PUNTOS, desfase, 0),
          href: "#grafica-explorador",
        }))}
      />
    </Pieza>
  );
}
