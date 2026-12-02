// Se ejecuta una vez al arrancar el servidor (`next dev` o `next start`):
// aplica las migraciones pendientes y arranca el descubrimiento por mDNS.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { db, rutaBaseDeDatos } = await import("./lib/db");
  db();
  console.log(`[setops] Base de datos lista en ${rutaBaseDeDatos()}`);

  const { iniciarDescubrimientoContinuo } = await import("./lib/descubrimiento");
  try {
    iniciarDescubrimientoContinuo();
  } catch (e) {
    console.warn(`[setops] No se pudo arrancar el descubrimiento mDNS: ${(e as Error).message}`);
  }
}
