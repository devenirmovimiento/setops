// `EstadoGeneral`: el estado de una caja en una píldora con forma, para leerlo sin color:
// ✓ en orden, ▲ avisos, ✕ grave, ‖ parada (pausa o fuera de servicio), ○ sin datos. Lo calcula
// `estadoGeneral` (src/lib/estado-general.ts) con la misma cola que «Qué toca ahora». Va en la
// cabecera de la estación (en sus siete subsecciones), en la tesela de cada caja del inicio y
// en «Estaciones». Los motivos van en el `title` y, para el lector de pantalla, en el texto.
// No es región viva: se repinta con cada refresco. Estilos en estilos/componentes/estado-general.css.

import { FORMA_NIVEL, type EstadoGeneralCaja, type NivelEstado } from "@/lib/estado-general";
import { Chip } from "./chip";
import type { TonoChip } from "./tono";

const TONO_NIVEL: Record<NivelEstado, TonoChip> = {
  bien: "exito",
  aviso: "aviso",
  grave: "peligro",
  parada: "neutro",
  "sin-datos": "neutro",
};

export function EstadoGeneral({
  general,
  conMotivos = true,
}: {
  general: EstadoGeneralCaja;
  /** `false` donde los motivos ya están al lado (la tesela del inicio, sobre «Qué toca ahora»). */
  conMotivos?: boolean;
}) {
  const motivos = conMotivos ? general.motivos.join(" · ") : undefined;
  return (
    <Chip tono={TONO_NIVEL[general.nivel]} className="estado-general" data-estado-general={general.nivel} title={motivos}>
      <span className="estado-general-forma" aria-hidden="true">
        {FORMA_NIVEL[general.nivel]}
      </span>
      {general.texto}
      {general.nivel === "bien" || !motivos ? null : <span className="solo-lector">: {motivos}</span>}
    </Chip>
  );
}
