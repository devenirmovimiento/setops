// Se ejecuta una vez al arrancar el servidor (`next dev`, `next start` o `node server.js`
// en el contenedor), antes de atender peticiones: aplica las migraciones pendientes y
// arranca el recolector, el planificador de cambios de fase, el mantenimiento del histórico,
// el informe semanal, el resumen diario de tareas, las copias programadas (si están configuradas) y el descubrimiento
// por mDNS.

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
    const { iniciarRecolector, recolector } = await import("./lib/recolector");
    iniciarRecolector();

    // Cambios de fase programados: una vuelta por minuto (y otra nada más arrancar, que
    // aplica lo vencido hace menos de 24 h y marca fallido lo más antiguo).
    const { iniciarPlanificador } = await import("./lib/programaciones");
    iniciarPlanificador({ alAplicar: (id, consignas) => recolector().anotarConsignas(id, consignas) });

    // Agregados horarios del histórico (relleno por lotes al arrancar) y, con
    // SETOPS_RETENCION_DIAS, borrado diario de las lecturas por minuto antiguas.
    const { iniciarMantenimientoHistorico } = await import("./lib/mantenimiento-historico");
    iniciarMantenimientoHistorico();

    // Informe semanal por los canales de notificación, los lunes a las 08:00 de SETOPS_TZ
    // (o al arrancar, si la web estaba apagada y no han pasado dos días). Se apaga con
    // SETOPS_INFORME_SEMANAL=no; sin canales no envía nada.
    const { iniciarInformeSemanal } = await import("./lib/informes");
    iniciarInformeSemanal();

    // Resumen diario de tareas por los canales de notificación, a la hora elegida en
    // /sistema (apagado mientras no se elija); sin canales no envía nada.
    const { iniciarResumenTareas } = await import("./lib/resumen-tareas");
    iniciarResumenTareas();

    // Copias programadas de la base, solo con SETOPS_COPIAS_DIR (sin ella, ni temporizador
    // ni archivos). Un fallo se registra y se ve en /sistema; no toca al recolector.
    const { iniciarCopiasProgramadas } = await import("./lib/copias-programadas");
    iniciarCopiasProgramadas();

    // Actualización automática del firmware de las estaciones que lo tienen pedido, solo
    // con SETOPS_FIRMWARE_DIR (sin ella, ni temporizador). Se apaga con SETOPS_OTA_AUTO=no.
    const { iniciarActualizador } = await import("./lib/firmware-disponible");
    iniciarActualizador({ recolector });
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
