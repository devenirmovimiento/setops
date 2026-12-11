// Comprobación de salud para Docker (HEALTHCHECK) y monitores: 200 si la base de datos
// responde y tiene todas las migraciones aplicadas; 503 si no. No pregunta a las
// estaciones: una caja apagada no hace que la web esté enferma.
//
// Es pública (la usan el HEALTHCHECK y el actualizador, que solo leen `ok` y `version`): sin
// una sesión de verdad (con `SETOPS_CLAVE` y su cookie) no lleva el texto de ningún error,
// que puede traer rutas del servidor; solo `ok: false`. Con sesión, `copia.error` y `error`.

import { estadoCopias } from "@/lib/copias-programadas";
import { db } from "@/lib/db";
import { MIGRACIONES } from "@/lib/db/migraciones";
import { liderActual } from "@/lib/lider";
import { VERSION_WEB } from "@/lib/novedades";
import { RECURSO_RECOLECTOR, recolector } from "@/lib/recolector";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

/** Si la petición trae una sesión válida (sin `SETOPS_CLAVE` no la hay: la ruta es pública). */
async function conSesion(): Promise<boolean> {
  try {
    return claveConfigurada() !== null && (await haySesion());
  } catch {
    return false;
  }
}

export async function GET() {
  const detalle = await conSesion();
  try {
    const conexion = db();
    const aplicadas = (conexion.prepare("SELECT COUNT(*) AS n FROM migraciones").get() as { n: number }).n;
    const estaciones = (conexion.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number }).n;
    // Por estación, para que use el índice (estacion_id, ts) y no recorra todo el histórico.
    const ultima = conexion
      .prepare("SELECT MAX((SELECT MAX(ts) FROM lecturas WHERE estacion_id = e.id)) AS ts FROM estaciones e")
      .get() as { ts: number | null };
    const ok = aplicadas >= MIGRACIONES.length;
    // Con dos procesos sobre la misma base (despliegue rodante), solo uno sondea.
    const lider = ok ? liderActual(conexion, RECURSO_RECOLECTOR, Date.now()) : null;
    // Copias programadas: informativo, un fallo no cambia el código de respuesta.
    const copias = estadoCopias();
    return Response.json(
      {
        ok,
        // La versión que corre: el actualizador espera a verla para dar por buena una actualización.
        version: VERSION_WEB,
        migraciones: { aplicadas, esperadas: MIGRACIONES.length },
        estaciones,
        ultimaLectura: ultima.ts,
        recolector:
          process.env.SETOPS_RECOLECTOR === "no"
            ? "desactivado"
            : lider?.instancia === recolector().instancia
              ? "activo"
              : "en espera",
        copia: { configuradas: copias.configuradas, ultima: copias.ultima, ok: copias.ok, ...(detalle ? { error: copias.error } : {}) },
      },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { ok: false, version: VERSION_WEB, ...(detalle ? { error: (e as Error).message } : {}) },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
