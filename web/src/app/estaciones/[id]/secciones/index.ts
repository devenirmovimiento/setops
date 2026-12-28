// Todas las secciones del panel de una estación, por su `id` de src/lib/secciones-estacion.ts:
// cada archivo de esta carpeta pinta las de un grupo, y el tipo obliga a que no falte ninguna.

import type { Pintores } from "./contexto";
import { PINTORES_AHORA } from "./ahora";
import { PINTORES_CAMARA } from "./camara";
import { PINTORES_COMPOSICION } from "./composicion";
import { PINTORES_CONFIGURACION } from "./configuracion";
import { PINTORES_CULTIVO } from "./cultivo";
import { PINTORES_HISTORICO } from "./historico";
import { PINTORES_MANTENIMIENTO } from "./mantenimiento";
import { PINTORES_REGISTRO } from "./registro";

export const PINTORES_ESTACION: Pintores = {
  ...PINTORES_AHORA,
  ...PINTORES_CAMARA,
  ...PINTORES_CULTIVO,
  ...PINTORES_HISTORICO,
  ...PINTORES_MANTENIMIENTO,
  ...PINTORES_CONFIGURACION,
  ...PINTORES_COMPOSICION,
  ...PINTORES_REGISTRO,
};
