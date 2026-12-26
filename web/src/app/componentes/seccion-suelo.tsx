// Bloque «Humedad del suelo» de «Mantenimiento»: las sondas que lleva la caja, lo que miden y el
// asistente para calibrarlas. Solo mueve algo la que se elija para una bomba de riego.

import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import { nombreSondaSuelo, type EstadoEstacion, type LecturaSuelo } from "@/lib/api-estacion/tipos";
import { Explicacion, Seccion } from "./compartidos";
import { FormularioSuelo } from "./formulario-suelo";
import { Dato, ListaDatos } from "./lista-datos";

function textoLectura(s: LecturaSuelo): string {
  const mv = s.lectura_mv === null ? null : `${s.lectura_mv.toLocaleString("es-ES")} mV`;
  if (!s.ok) return `sin lectura válida${mv ? ` (${mv})` : ""}: revisa el cable, o vuelve a calibrarla si la has cambiado`;
  if (s.humedad_pct === null) return `sin calibrar${mv ? ` (${mv})` : ""}`;
  return `${s.humedad_pct.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %${mv ? ` (${mv})` : ""}`;
}

export function SeccionSuelo({
  estacionId,
  estado,
  guardada,
}: {
  estacionId: number;
  estado: Pick<EstadoEstacion, "sensores"> | null;
  guardada: boolean;
}) {
  const sondas = IDS_SONDAS_SUELO.flatMap((id) => {
    const lectura = estado?.sensores[id];
    return lectura ? [{ id, lectura }] : [];
  });
  return (
    <Seccion id="suelo" titulo="Humedad del suelo">
      <ListaDatos>
        {sondas.map((s) => (
          <Dato key={s.id} termino={nombreSondaSuelo(s.id)} data-sonda-suelo={s.id}>
            {textoLectura(s.lectura)}
          </Dato>
        ))}
      </ListaDatos>
      <Explicacion resumen="Qué es calibrar">
        <p>
          Cada sonda capacitiva da su propia tensión: la calibración le dice cuál es la suya al aire (0 %) y en agua (100
          %). Calíbrala al montarla y cada vez que la cambies por otra. El porcentaje es relativo a esos dos puntos y
          depende de la tierra: sirve para comparar la misma maceta un día con otro.
        </p>
      </Explicacion>
      {sondas.map((s) => (
        <FormularioSuelo key={s.id} estacionId={estacionId} sonda={s.id} calibrada={s.lectura.calibrada} guardada={guardada} />
      ))}
    </Seccion>
  );
}
