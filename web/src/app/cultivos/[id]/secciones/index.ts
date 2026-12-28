// Todas las secciones de la página de un cultivo, por su `id` de src/lib/secciones-cultivo.ts:
// cada archivo de esta carpeta pinta las de una subpágina, y el tipo obliga a que no falte ninguna.

import type { PintoresCultivo } from "./contexto";
import { PINTORES_AJUSTES } from "./ajustes";
import { PINTORES_COMO_VA } from "./como-va";
import { PINTORES_DIARIO } from "./diario";
import { PINTORES_FASES } from "./fases";
import { PINTORES_FOTOS } from "./fotos";
import { PINTORES_RENDIMIENTO } from "./rendimiento";
import { PINTORES_RESUMEN } from "./resumen";
import { PINTORES_TIMELAPSE } from "./timelapse";

export const PINTORES_CULTIVO: PintoresCultivo = {
  ...PINTORES_RESUMEN,
  ...PINTORES_COMO_VA,
  ...PINTORES_DIARIO,
  ...PINTORES_FOTOS,
  ...PINTORES_TIMELAPSE,
  ...PINTORES_FASES,
  ...PINTORES_RENDIMIENTO,
  ...PINTORES_AJUSTES,
};
