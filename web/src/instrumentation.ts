// Se ejecuta una vez al arrancar el servidor (`next dev` o `next start`):
// aplica las migraciones pendientes y arranca el recolector y el descubrimiento por mDNS.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { db, rutaBaseDeDatos } = await import("./lib/db");
  db();
  console.log(`[setops] Base de datos lista en ${rutaBaseDeDatos()}`);

  // Sondeo de las estaciones y una lectura por minuto al histórico. No durante `next build`.
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    const { iniciarRecolector } = await import("./lib/recolector");
    iniciarRecolector();
  }

  const { iniciarDescubrimientoContinuo } = await import("./lib/descubrimiento");
  try {
    iniciarDescubrimientoContinuo();
  } catch (e) {
    console.warn(`[setops] No se pudo arrancar el descubrimiento mDNS: ${(e as Error).message}`);
  }
}
