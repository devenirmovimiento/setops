import { MapaCalor } from "@/app/componentes/mapa-calor";
import type { PuntoHistorico } from "@/lib/historico";
import { escalaCalor, mapaDeCalor } from "@/lib/patrones";
import { AHORA_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Pieza } from "../pieza";

/** Medias horarias de diez días para el mapa de calor: la caja se seca cada tarde. */
const HORAS_MAPA: PuntoHistorico[] = Array.from({ length: 10 * 24 }, (_, i) => {
  const hora = i % 24;
  const tarde = hora >= 14 && hora <= 17;
  return {
    ...PUNTOS[0],
    t: AHORA_S - 10 * DIA_S + i * 3_600,
    humedad_pct: i >= 100 && i < 103 ? null : (tarde ? 84 : 90) + ((i * 7) % 5) * 0.6,
    // El segundo día aún no había consigna guardada.
    hr_objetivo_pct: i >= 24 && i < 48 ? null : 90,
  };
});

const VENTANA_MAPA = { desde_s: AHORA_S - 10 * DIA_S, hasta_s: AHORA_S };

const MAPA = mapaDeCalor(HORAS_MAPA, "humedad", VENTANA_MAPA, ZONA);

const ESCALA_MAPA = escalaCalor(
  MAPA.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))),
  1,
);

export function CatalogoMapaCalor() {
  return (
    <Pieza
      id="mapa-calor"
      origen={
        <>
          <code>MapaCalor</code> (<code>mapa-calor.tsx</code>, con los datos de <code>src/lib/patrones.ts</code>): una
          fila por día y una columna por hora del reloj; cada celda, la media de esa hora. Por valor, una escala de un
          solo tono en cinco pasos (<code>--calor-1</code> a <code>--calor-5</code>) con su leyenda; por consigna,
          dentro o fuera, y fuera con una flecha hacia arriba o hacia abajo. Cada celda dice su valor al señalarla o
          enfocarla (con las flechas del teclado se recorre), y debajo van el resumen y la tabla con las cifras.
        </>
      }
    >
      <div className="graficas-explorador">
        <MapaCalor id="ejemplo-mapa-valor" titulo="Humedad relativa · por valor" mapa={MAPA} escala={ESCALA_MAPA} color="valor" zona={ZONA} />
        <MapaCalor id="ejemplo-mapa-consigna" titulo="Humedad relativa · por consigna" mapa={MAPA} escala={ESCALA_MAPA} color="consigna" zona={ZONA} />
      </div>
    </Pieza>
  );
}
