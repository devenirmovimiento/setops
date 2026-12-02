// Se ejecuta una vez al arrancar el servidor (`next dev`, `next start` o `node server.js`
// en el contenedor), antes de atender peticiones: aplica las migraciones pendientes y
// arranca el recolector y el descubrimiento por mDNS.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { db, rutaBaseDeDatos } = await import("./lib/db");
  try {
    db();
  } catch (e) {
    // Sin base de datos no hay histórico: mejor no arrancar y que el supervisor (Docker) lo vea.
    throw new Error(`[setops] No se pudo abrir la base de datos en ${rutaBaseDeDatos()}: ${(e as Error).message}`);
  }
  console.log(`[setops] Base de datos lista en ${rutaBaseDeDatos()}`);

  // Sondeo de las estaciones y una lectura por minuto al histórico. No durante `next build`.
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    const { iniciarRecolector } = await import("./lib/recolector");
    iniciarRecolector();
  }

  // Opcional: si el mDNS no está disponible (contenedor, otra red) no rompe nada y las
  // estaciones se dan de alta por IP.
  try {
    const { iniciarDescubrimientoContinuo } = await import("./lib/descubrimiento");
    iniciarDescubrimientoContinuo();
  } catch (e) {
    console.warn(`[setops] No se pudo arrancar el descubrimiento mDNS: ${(e as Error).message}`);
  }
}
