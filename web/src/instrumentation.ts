// Se ejecuta una vez al arrancar el servidor (`next dev`, `next start` o `node server.js`
// en el contenedor), antes de atender peticiones: aplica las migraciones pendientes y
// arranca el recolector, el planificador de cambios de fase, el mantenimiento del histórico,
// el informe semanal, el resumen de la mañana, las copias programadas (si están configuradas), las
// fotos automáticas de las cámaras, las
// entidades de Home Assistant por MQTT (si hay broker), el latido (si hay dirección) y el descubrimiento
// por mDNS. En modo demo (`SETOPS_DEMO`, src/lib/demo.ts) antes siembra su propia base y
// arranca dos estaciones simuladas (src/lib/demo-arranque.ts), y no arranca lo que escribe
// fuera o avisa: copias, fotos de las cámaras, actualizador de firmware, informe, resumen de tareas, MQTT ni mDNS.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Modo demo: base desechable sembrada y estaciones simuladas dentro de este proceso.
  const { modoDemo } = await import("./lib/demo");
  const demo = modoDemo() && process.env.NEXT_PHASE !== "phase-production-build";
  if (demo) {
    const { prepararDemo } = await import("./lib/demo-arranque");
    await prepararDemo();
  }

  const { db, rutaBaseDeDatos } = await import("./lib/db");
  try {
    db();
  } catch (e) {
    // Sin base de datos no hay histórico: mejor no arrancar y que el supervisor (Docker) lo vea.
    throw new Error(`[setops] No se pudo abrir la base de datos en ${rutaBaseDeDatos()}: ${(e as Error).message}`);
  }
  const { vigilarConsola } = await import("./lib/errores-web");
  vigilarConsola();
  console.log(`[setops] Base de datos lista en ${rutaBaseDeDatos()}`);

  // No durante `next build`.
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    // Lo que tarda el disco en guardar y el volcado del WAL, en otro hilo (src/lib/disco.ts).
    const { iniciarDisco } = await import("./lib/disco");
    if (!demo) iniciarDisco();

    // Sondeo de las estaciones y una lectura por minuto al histórico.
    const { iniciarRecolector, recolector } = await import("./lib/recolector");
    iniciarRecolector();

    // Entidades de Home Assistant por MQTT discovery, solo con SETOPS_MQTT_URL: las publica el
    // proceso que sondea, al acabar cada vuelta del recolector (src/lib/mqtt-publicador.ts).
    const { iniciarMqttHomeAssistant } = await import("./lib/mqtt-publicador");
    if (!demo) iniciarMqttHomeAssistant(recolector());

    // Latido saliente, solo con SETOPS_LATIDO_URL: tras una vuelta del recolector y si las
    // lecturas se guardan (src/lib/latido.ts).
    const { iniciarLatido } = await import("./lib/latido");
    if (!demo) iniciarLatido(recolector());

    // Aviso de que setops ha estado parado, por los canales de notificación: lo detecta el
    // recolector al volver y aquí se entrega (src/lib/parada.ts).
    const { entregarAvisoParada } = await import("./lib/parada");
    if (!demo) {
      recolector().alTerminarVuelta((sondea) => {
        if (sondea) void entregarAvisoParada().catch((e: unknown) => console.warn(`[setops] Fallo en el aviso de parada: ${(e as Error).message}`));
      });
    }

    // Cambios de fase programados: una vuelta por minuto (y otra nada más arrancar, que
    // aplica lo vencido hace menos de 24 h y marca fallido lo más antiguo).
    const { iniciarPlanificador } = await import("./lib/programaciones");
    iniciarPlanificador({
      alAplicar: (id, consignas) => recolector().anotarConsignas(id, consignas),
      alPonerLuz: (id, funciones) => recolector().anotarFunciones(id, funciones),
    });

    // Agregados horarios del histórico (relleno por lotes al arrancar) y, con
    // SETOPS_RETENCION_DIAS, borrado diario de las lecturas por minuto antiguas.
    const { iniciarMantenimientoHistorico } = await import("./lib/mantenimiento-historico");
    iniciarMantenimientoHistorico();

    // Informe semanal por los canales de notificación, los lunes a las 08:00 de SETOPS_TZ
    // (o al arrancar, si la web estaba apagada y no han pasado dos días). Se apaga con
    // SETOPS_INFORME_SEMANAL=no; sin canales no envía nada.
    const { iniciarInformeSemanal } = await import("./lib/informes");
    if (!demo) iniciarInformeSemanal();

    // Resumen de la mañana por los canales de notificación, a la hora elegida en
    // /sistema (apagado mientras no se elija); sin canales no envía nada.
    const { iniciarResumenTareas } = await import("./lib/resumen-tareas");
    if (!demo) iniciarResumenTareas();

    // Copias programadas de la base, solo con SETOPS_COPIAS_DIR (sin ella, ni temporizador
    // ni archivos). Un fallo se registra y se ve en /sistema; no toca al recolector.
    const { iniciarCopiasProgramadas } = await import("./lib/copias-programadas");
    if (!demo) iniciarCopiasProgramadas();

    // Fotos automáticas de las cámaras de las cajas y los timelapses de sus cultivos; sin
    // cámaras no hace nada.
    const { iniciarCapturas } = await import("./lib/capturas");
    if (!demo) iniciarCapturas();

    // Actualización automática del firmware de las estaciones que lo tienen pedido, solo
    // con SETOPS_FIRMWARE_DIR (sin ella, ni temporizador). Se apaga con SETOPS_OTA_AUTO=no.
    const { iniciarActualizador } = await import("./lib/firmware-disponible");
    // Con un despliegue por lotes en marcha (src/lib/lotes.ts) espera: primero, la primera caja.
    const { despliegueEnMarcha } = await import("./lib/lotes");
    if (!demo) iniciarActualizador({ recolector, retenido: () => despliegueEnMarcha() !== null });

    // Comprobación diaria de versiones nuevas en GitHub (src/lib/version-disponible.ts): la
    // primera a los 5 min. No arranca con SETOPS_BUSCAR_VERSIONES=no ni en modo demo.
    const { iniciarBusquedaVersiones } = await import("./lib/version-disponible");
    if (!demo) iniciarBusquedaVersiones();
  }

  // Opcional: si el mDNS no está disponible (contenedor, otra red) no rompe nada y las
  // estaciones se dan de alta por IP.
  try {
    const { iniciarDescubrimientoContinuo } = await import("./lib/descubrimiento");
    if (!demo) iniciarDescubrimientoContinuo();
  } catch (e) {
    console.warn(`[setops] No se pudo arrancar el descubrimiento mDNS: ${(e as Error).message}`);
  }
}

/** Un error al servir una página, una ruta o una acción: al registro de errores (src/lib/errores-web.ts). */
export async function onRequestError(error: unknown, _peticion: unknown, contexto: { routePath: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { anotarErrorWeb } = await import("./lib/errores-web");
  const e = error instanceof Error ? error : new Error(String(error));
  // La ruta del código (`/estaciones/[id]`), no la pedida: esa puede llevar datos.
  anotarErrorWeb({ origen: contexto.routePath, mensaje: `${e.name}: ${e.message}`, pila: e.stack });
}
