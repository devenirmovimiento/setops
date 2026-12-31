// Migraciones de la base de datos. Se aplican solas al arrancar (instrumentation.ts)
// y, por si acaso, al abrir la conexión. Cada una corre una sola vez, en una
// transacción, y queda apuntada en `migraciones`.
//
// Para cambiar el esquema: añade una entrada al final con el siguiente id.
// Nunca edites ni reordenes una migración ya publicada.

import type { DatabaseSync } from "node:sqlite";

export interface Migracion {
  id: number;
  nombre: string;
  sql: string;
  /**
   * Rehace una tabla a la que apuntan claves foráneas de otras (el procedimiento de SQLite
   * para cambiar un CHECK: tabla nueva, copiar, DROP y RENAME). Con las claves foráneas
   * activas, el DROP borraría en cascada lo que cuelga de ella, así que se desactivan antes
   * de la transacción (dentro no tiene efecto), se comprueban con `foreign_key_check` antes
   * del COMMIT y se vuelven a activar después.
   */
  sinClavesForaneas?: boolean;
}

export const MIGRACIONES: Migracion[] = [
  {
    id: 1,
    nombre: "estaciones",
    sql: `
      CREATE TABLE estaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        -- Identificador estable (docs/api.md): la IP cambia con DHCP y el nombre puede repetirse.
        mac TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        -- host o host:puerto con el que se le habla (IP o nombre .local).
        direccion TEXT NOT NULL,
        -- 'manual' (alta por IP o nombre) o 'mdns' (descubierta en la red).
        origen TEXT NOT NULL CHECK (origen IN ('manual', 'mdns')),
        version_firmware TEXT,
        version_api INTEGER,
        hardware TEXT,
        creada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        actualizada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        vista_en TEXT
      );
    `,
  },
  {
    id: 2,
    nombre: "lecturas",
    sql: `
      -- Histórico: una fila por estación y minuto, la guarda el recolector (src/lib/recolector.ts).
      CREATE TABLE lecturas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Segundos Unix en que la web recibió la lectura (la estación no tiene hora real).
        ts INTEGER NOT NULL,
        -- Valores del lazo de control (control.* de /api/estado). NULL = sensor caído.
        temperatura_c REAL,
        humedad_pct REAL,
        co2_ppm REAL,
        -- Consignas en uso en ese momento, para superponerlas en las gráficas.
        hr_objetivo_pct REAL,
        hr_banda_pct REAL,
        co2_maximo_ppm REAL,
        t_objetivo_c REAL,
        t_banda_c REAL,
        -- Número de fallos de sensor activos.
        fallos INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX lecturas_estacion_ts ON lecturas (estacion_id, ts);
    `,
  },
  {
    id: 3,
    nombre: "perfiles",
    sql: `
      -- Perfiles de cultivo propios (los predefinidos viven en src/lib/perfiles.ts).
      -- Rellenan humedad, CO₂, temperatura y renovación; los tiempos máximos son de la caja.
      CREATE TABLE perfiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        hr_objetivo_pct REAL NOT NULL,
        hr_banda_pct REAL NOT NULL,
        co2_maximo_ppm INTEGER NOT NULL,
        t_objetivo_c REAL NOT NULL,
        t_banda_c REAL NOT NULL,
        renovacion_periodo_s INTEGER NOT NULL,
        renovacion_duracion_s INTEGER NOT NULL,
        creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `,
  },
  {
    id: 4,
    nombre: "capacidades de las estaciones",
    sql: `
      -- capacidades de /api/info como lista JSON (["consignas","ota"]). NULL = aún no
      -- leídas; el recolector las rellena al primer sondeo (src/lib/recolector.ts).
      ALTER TABLE estaciones ADD COLUMN capacidades TEXT;
    `,
  },
  {
    id: 5,
    nombre: "actividad de los actuadores y datos secundarios",
    sql: `
      -- Fracción (0–1) de los sondeos del minuto en que cada actuador estaba encendido.
      -- NULL en las filas anteriores a esta migración y si el actuador no está instalado.
      ALTER TABLE lecturas ADD COLUMN atomizador_a_on REAL;
      ALTER TABLE lecturas ADD COLUMN atomizador_b_on REAL;
      ALTER TABLE lecturas ADD COLUMN ventilador_on REAL;
      ALTER TABLE lecturas ADD COLUMN calentador_on REAL;
      -- Datos secundarios de /api/estado en el momento de guardar (NULL si no los hay).
      ALTER TABLE lecturas ADD COLUMN scd40_temperatura_c REAL;
      ALTER TABLE lecturas ADD COLUMN scd40_humedad_pct REAL;
      ALTER TABLE lecturas ADD COLUMN wifi_rssi_dbm INTEGER;
      ALTER TABLE lecturas ADD COLUMN uptime_s INTEGER;
    `,
  },
  {
    id: 6,
    nombre: "eventos",
    sql: `
      -- Registro de eventos de cada estación (src/lib/eventos.ts): transiciones que ve el
      -- recolector (desconexión, fallo de sensor, reinicio…) y acciones hechas desde la web.
      CREATE TABLE eventos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Segundos Unix en que la web vio el evento.
        ts INTEGER NOT NULL,
        -- Clave estable del tipo de evento (desconexion, fallo_sensor_inicio, consignas…).
        tipo TEXT NOT NULL,
        gravedad TEXT NOT NULL CHECK (gravedad IN ('info', 'aviso', 'grave')),
        mensaje TEXT NOT NULL,
        -- Detalle en JSON (valores anterior y nuevo, código del fallo…). NULL si no hay.
        datos TEXT
      );
      CREATE INDEX eventos_estacion_ts ON eventos (estacion_id, ts DESC, id DESC);
    `,
  },
  {
    id: 7,
    nombre: "alertas",
    sql: `
      -- Alertas de cada estación (src/lib/alertas.ts): una fila cada vez que una regla se
      -- cumple más tiempo que su espera. Las resueltas se quedan como historial.
      CREATE TABLE alertas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Regla (desconectada, fallo_sensor, humedad, temperatura, co2, tiempo_maximo, reinicio)
        -- y, en las que tienen varios, qué sensor o actuador ('' en las demás).
        regla TEXT NOT NULL,
        clave TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL CHECK (estado IN ('activa', 'resuelta')),
        gravedad TEXT NOT NULL CHECK (gravedad IN ('aviso', 'grave')),
        titulo TEXT NOT NULL,
        mensaje TEXT NOT NULL,
        -- Segundos Unix: desde cuándo se cumple la condición, cuándo pasó la espera y se dio
        -- la alerta, y cuándo se resolvió.
        desde INTEGER NOT NULL,
        activada_en INTEGER NOT NULL,
        resuelta_en INTEGER,
        -- Último aviso entregado, para no repetirlo antes de tiempo.
        notificada_en INTEGER,
        -- Aviso que falta por entregar, desde cuándo y por qué canales ha salido ya (lista JSON).
        aviso_pendiente TEXT CHECK (aviso_pendiente IN ('activada', 'recordatorio', 'resuelta')),
        aviso_desde INTEGER,
        canales_hechos TEXT
      );
      -- Como mucho una alerta activa por estación, regla y clave.
      CREATE UNIQUE INDEX alertas_activa ON alertas (estacion_id, regla, clave) WHERE estado = 'activa';
      CREATE INDEX alertas_estacion ON alertas (estacion_id, estado, resuelta_en DESC);
    `,
  },
  {
    id: 8,
    nombre: "cultivos y anotaciones",
    sql: `
      -- Cultivos (lotes) de cada estación y su diario (src/lib/cultivos.ts). Se borran con
      -- la estación, como el histórico.
      CREATE TABLE cultivos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        especie TEXT NOT NULL DEFAULT '',
        sustrato TEXT NOT NULL DEFAULT '',
        -- Peso del sustrato en gramos, para la eficiencia biológica. NULL si no se anotó.
        sustrato_g REAL CHECK (sustrato_g IS NULL OR sustrato_g > 0),
        -- Segundos Unix: inicio y cierre. fin NULL = en curso.
        inicio INTEGER NOT NULL,
        fin INTEGER,
        notas TEXT NOT NULL DEFAULT '',
        creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CHECK (fin IS NULL OR fin >= inicio)
      );
      -- Como mucho un cultivo en curso por estación.
      CREATE UNIQUE INDEX cultivos_en_curso ON cultivos (estacion_id) WHERE fin IS NULL;
      CREATE INDEX cultivos_estacion ON cultivos (estacion_id, inicio DESC);

      CREATE TABLE anotaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        -- Segundos Unix del momento al que se refiere la anotación.
        ts INTEGER NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('nota', 'fase', 'cosecha', 'incidencia')),
        texto TEXT NOT NULL DEFAULT '',
        -- Peso cosechado en gramos (solo en las de tipo cosecha). NULL si no se pesó.
        peso_g REAL CHECK (peso_g IS NULL OR peso_g > 0)
      );
      CREATE INDEX anotaciones_cultivo_ts ON anotaciones (cultivo_id, ts DESC, id DESC);
    `,
  },
  {
    id: 9,
    nombre: "programaciones",
    sql: `
      -- Cambios de fase programados de un cultivo (src/lib/programaciones.ts): aplicar un
      -- perfil a su estación en una fecha. Se borran con el cultivo.
      CREATE TABLE programaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        -- Id del perfil de src/lib/perfiles.ts: predefinido:<clave> o propio:<id>.
        perfil TEXT NOT NULL,
        -- Nombre del perfil al programarlo, por si después se borra o se renombra.
        perfil_nombre TEXT NOT NULL,
        -- Segundos Unix en que hay que aplicarlo.
        cuando INTEGER NOT NULL,
        estado TEXT NOT NULL DEFAULT 'pendiente'
          CHECK (estado IN ('pendiente', 'aplicada', 'fallida', 'cancelada')),
        -- Último error de un intento, o por qué falló o se canceló. '' si no hay nada.
        detalle TEXT NOT NULL DEFAULT '',
        -- Segundos Unix del alta y del último cambio de estado o intento.
        creada_en INTEGER NOT NULL,
        actualizada_en INTEGER NOT NULL
      );
      CREATE INDEX programaciones_pendientes ON programaciones (estado, cuando);
      CREATE INDEX programaciones_cultivo ON programaciones (cultivo_id, cuando);
    `,
  },
  {
    id: 10,
    nombre: "token de las escrituras de cada estación",
    sql: `
      -- auth de /api/info ('ninguna' o 'token'). NULL = aún no leído.
      ALTER TABLE estaciones ADD COLUMN auth TEXT;
      -- Token que la web manda en las escrituras (Authorization: Bearer) si la estación lo
      -- pide. En claro: la web tiene que poder enviarlo. NULL = no hay ninguno guardado.
      ALTER TABLE estaciones ADD COLUMN token TEXT;
      `,
  },
  {
    id: 11,
    nombre: "agregados horarios del histórico",
    sql: `
      -- Una fila por estación y hora (UTC) cerrada con lecturas (src/lib/historico.ts). La
      -- rellenan el recolector al cerrar cada hora y un relleno por lotes al arrancar; la
      -- leen los rangos largos del histórico y sobrevive a la retención de SETOPS_RETENCION_DIAS.
      -- Cada media lleva su _n (filas con dato) para combinar horas sin sesgo.
      CREATE TABLE lecturas_hora (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Segundos Unix del inicio de la hora (múltiplo de 3600).
        hora INTEGER NOT NULL,
        -- Lecturas por minuto que había en la hora y el máximo de fallos de sensor.
        minutos INTEGER NOT NULL,
        fallos_max INTEGER,
        temperatura_c_media REAL, temperatura_c_min REAL, temperatura_c_max REAL, temperatura_c_n INTEGER NOT NULL,
        humedad_pct_media REAL, humedad_pct_min REAL, humedad_pct_max REAL, humedad_pct_n INTEGER NOT NULL,
        co2_ppm_media REAL, co2_ppm_min REAL, co2_ppm_max REAL, co2_ppm_n INTEGER NOT NULL,
        hr_objetivo_pct_media REAL, hr_objetivo_pct_n INTEGER NOT NULL,
        hr_banda_pct_media REAL, hr_banda_pct_n INTEGER NOT NULL,
        co2_maximo_ppm_media REAL, co2_maximo_ppm_n INTEGER NOT NULL,
        t_objetivo_c_media REAL, t_objetivo_c_n INTEGER NOT NULL,
        t_banda_c_media REAL, t_banda_c_n INTEGER NOT NULL,
        -- Fracciones de actividad de los actuadores (media de las del minuto).
        atomizador_a_on_media REAL, atomizador_a_on_n INTEGER NOT NULL,
        atomizador_b_on_media REAL, atomizador_b_on_n INTEGER NOT NULL,
        ventilador_on_media REAL, ventilador_on_n INTEGER NOT NULL,
        calentador_on_media REAL, calentador_on_n INTEGER NOT NULL,
        PRIMARY KEY (estacion_id, hora)
      );
    `,
  },
  {
    id: 12,
    nombre: "cerrojo de la instancia que sondea",
    sql: `
      -- Qué proceso de la web hace el trabajo que no se puede repetir (src/lib/lider.ts):
      -- sondear las estaciones, guardar lecturas y evaluar alertas. Durante un despliegue
      -- rodante hay dos procesos sobre la misma base; solo sondea el que tiene la fila, que
      -- la renueva en cada vuelta. Si deja de renovarla, la toma otro.
      CREATE TABLE lider (
        -- Qué se reparte ('recolector').
        recurso TEXT PRIMARY KEY,
        -- Identificador aleatorio del proceso que lo tiene.
        instancia TEXT NOT NULL,
        -- ms Unix de la última renovación.
        renovado_en INTEGER NOT NULL
      );
    `,
  },
  {
    id: 13,
    nombre: "recetas de cultivo",
    sql: `
      -- Recetas propias (src/lib/recetas.ts; las predefinidas viven en el código): una lista
      -- ordenada de fases, cada una con un perfil y una duración en días.
      CREATE TABLE recetas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        descripcion TEXT NOT NULL DEFAULT '',
        creada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        actualizada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE TABLE receta_fases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receta_id INTEGER NOT NULL REFERENCES recetas(id) ON DELETE CASCADE,
        -- Posición de la fase en la receta, desde 0.
        orden INTEGER NOT NULL,
        nombre TEXT NOT NULL,
        -- Id del perfil de src/lib/perfiles.ts: predefinido:<clave> o propio:<id>.
        perfil TEXT NOT NULL,
        -- Duración en días. NULL solo en la última fase: dura hasta que se cierre el cultivo.
        dias INTEGER CHECK (dias IS NULL OR dias BETWEEN 1 AND 120),
        UNIQUE (receta_id, orden)
      );
      -- Nombre de la receta con la que se empezó el cultivo. NULL = sin receta.
      ALTER TABLE cultivos ADD COLUMN receta TEXT;
      -- Fase de la receta a la que corresponde la programación y lo que dura (NULL en las
      -- programadas a mano y, la duración, en una última fase sin fin).
      ALTER TABLE programaciones ADD COLUMN fase TEXT;
      ALTER TABLE programaciones ADD COLUMN fase_dias INTEGER;
    `,
  },
  {
    id: 14,
    nombre: "origen de las lecturas",
    sql: `
      -- De dónde sale la fila: NULL = la guardó el recolector al sondear (lo normal);
      -- 'placa' = recuperada después del historial que guarda la estación
      -- (GET /api/historial, src/lib/relleno-historial.ts), para un rato en que la web no
      -- la vio. Esas filas no llevan consignas ni datos secundarios.
      ALTER TABLE lecturas ADD COLUMN origen TEXT;
    `,
  },
  {
    id: 15,
    nombre: "ajustes de la web",
    sql: `
      -- Valores sueltos que la web tiene que recordar entre arranques, por clave. P. ej.
      -- 'informe_semanal_ultima' = última semana ISO cuyo informe ya salió (src/lib/informes.ts).
      CREATE TABLE ajustes_web (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL,
        -- Segundos Unix del último cambio.
        actualizado_en INTEGER NOT NULL
      );
    `,
  },
  {
    id: 16,
    nombre: "mantenimiento de cada caja",
    sql: `
      -- Mantenimientos hechos en cada caja (src/lib/mantenimiento.ts): rellenar el depósito,
      -- cambiar el filtro HEPA o los discos de los atomizadores, calibrar el CO₂ y limpiar.
      -- Se borran con la estación.
      CREATE TABLE mantenimientos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL CHECK (tipo IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'limpieza')),
        -- Segundos Unix en que se hizo.
        fecha INTEGER NOT NULL,
        nota TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX mantenimientos_estacion ON mantenimientos (estacion_id, tipo, fecha DESC);
      -- Horas de atomizador que aguanta el depósito lleno de esta caja. NULL = sin recordatorio.
      ALTER TABLE estaciones ADD COLUMN deposito_horas REAL CHECK (deposito_horas IS NULL OR deposito_horas > 0);
    `,
  },
  {
    id: 17,
    nombre: "último arranque visto",
    sql: `
      -- Número del último arranque de la placa ya anotado como evento (GET /api/registro,
      -- src/lib/arranques.ts). NULL = aún no se ha leído su registro.
      ALTER TABLE estaciones ADD COLUMN ultimo_arranque INTEGER;
    `,
  },
  {
    id: 18,
    nombre: "temperatura del sustrato",
    sql: `
      -- Sonda opcional del sustrato (sensores.sustrato de /api/estado, capacidad sustrato).
      -- NULL = la caja no la lleva, el firmware no la conoce o la sonda no estaba bien.
      ALTER TABLE lecturas ADD COLUMN sustrato_c REAL;
      -- Y su resumen por hora, como las otras medidas (src/lib/historico.ts).
      ALTER TABLE lecturas_hora ADD COLUMN sustrato_c_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN sustrato_c_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN sustrato_c_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN sustrato_c_n INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 19,
    nombre: "oleada de cada cosecha",
    sql: `
      -- Número de oleada de una cosecha (src/lib/cultivos.ts, rendimiento). NULL en las
      -- anotaciones que no son cosechas y en las cosechas anteriores a esta migración, que
      -- se enseñan como «sin oleada» y no se reasignan solas.
      ALTER TABLE anotaciones ADD COLUMN oleada INTEGER CHECK (oleada IS NULL OR oleada >= 1);
    `,
  },
  {
    id: 20,
    nombre: "fotos del diario",
    sql: `
      -- Fotos de las anotaciones del diario (src/lib/fotos.ts), con los bytes dentro de la
      -- base para que la copia siga siendo un solo archivo. Se borran con su anotación (y,
      -- por ella, con el cultivo y la estación). AUTOINCREMENT: un id no se reutiliza nunca,
      -- así que /cultivos/fotos/<id> se puede guardar en la caché del navegador sin caducar.
      CREATE TABLE fotos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anotacion_id INTEGER NOT NULL REFERENCES anotaciones(id) ON DELETE CASCADE,
        -- Tipo reconocido por el contenido del archivo, no el que dijo el navegador.
        mime TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
        datos BLOB NOT NULL,
        -- Píxeles tal como se ve (con la orientación EXIF aplicada).
        ancho INTEGER NOT NULL CHECK (ancho > 0),
        alto INTEGER NOT NULL CHECK (alto > 0),
        -- Segundos Unix en que se subió.
        creada_en INTEGER NOT NULL
      );
      CREATE INDEX fotos_anotacion ON fotos (anotacion_id, id);
    `,
  },
  {
    id: 21,
    nombre: "varios cultivos por caja y traslados",
    sql: `
      -- Una caja admite varios cultivos a la vez (dos bloques de micelio, p. ej.) y un
      -- cultivo se puede trasladar a otra caja conservando su historia (src/lib/cultivos.ts).
      --
      -- estancias: en qué caja ha estado cada cultivo y cuándo. Cada cultivo tiene al menos
      -- una; la última, con hasta NULL mientras siga en curso. cultivos.estacion_id sigue
      -- siendo la caja en la que está (o estaba al cerrarse). El clima de un cultivo sale
      -- de las lecturas de cada caja durante su estancia en ella.
      CREATE TABLE estancias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Segundos Unix. hasta NULL = sigue en esa caja.
        desde INTEGER NOT NULL,
        hasta INTEGER,
        CHECK (hasta IS NULL OR hasta >= desde)
      );
      CREATE INDEX estancias_cultivo ON estancias (cultivo_id, desde);
      CREATE INDEX estancias_estacion ON estancias (estacion_id, desde);
      INSERT INTO estancias (cultivo_id, estacion_id, desde, hasta)
        SELECT id, estacion_id, inicio, fin FROM cultivos;

      -- Ya no hay un solo cultivo en curso por caja: el límite son sus plazas.
      DROP INDEX cultivos_en_curso;
      ALTER TABLE estaciones ADD COLUMN plazas INTEGER NOT NULL DEFAULT 2 CHECK (plazas BETWEEN 1 AND 8);

      -- Los cultivos de una caja comparten el aire, así que solo uno manda en las consignas:
      -- sus cambios de fase programados aplican su perfil a la caja; los de los demás solo
      -- se anotan en su diario. Como mucho uno por caja.
      ALTER TABLE cultivos ADD COLUMN manda INTEGER NOT NULL DEFAULT 0 CHECK (manda IN (0, 1));
      UPDATE cultivos SET manda = 1 WHERE fin IS NULL;
      CREATE UNIQUE INDEX cultivos_manda ON cultivos (estacion_id) WHERE fin IS NULL AND manda = 1;
    `,
  },
  {
    id: 22,
    nombre: "nombre de la estación en la web",
    sql: `
      -- Una estación tiene dos nombres (src/lib/estaciones.ts). nombre_red es el de la placa:
      -- el que da su /api/info y con el que se anuncia (setops-<nombre>.local), solo letras
      -- minúsculas, cifras y guiones. nombre es el que se ve en la web: el mismo mientras
      -- nombre_propio sea 0, o uno puesto a mano en la web (con mayúsculas, espacios,
      -- acentos…) si es 1, que ya no cambia cuando la placa dice el suyo.
      ALTER TABLE estaciones ADD COLUMN nombre_red TEXT;
      UPDATE estaciones SET nombre_red = nombre;
      ALTER TABLE estaciones ADD COLUMN nombre_propio INTEGER NOT NULL DEFAULT 0 CHECK (nombre_propio IN (0, 1));
    `,
  },
  {
    id: 23,
    nombre: "actualización del firmware con un clic o sola",
    sql: `
      -- Para actualizar el firmware de una estación sin escribir cada vez su contraseña de
      -- actualización (src/lib/firmware-disponible.ts): la web la guarda si la persona lo
      -- pide (clave_ota, como el token: nunca sale de aquí hacia las páginas) y, con ella
      -- guardada, puede actualizarla sola cuando hay una versión nueva (ota_auto).
      ALTER TABLE estaciones ADD COLUMN clave_ota TEXT;
      ALTER TABLE estaciones ADD COLUMN ota_auto INTEGER NOT NULL DEFAULT 0 CHECK (ota_auto IN (0, 1));
    `,
  },
  {
    id: 24,
    nombre: "tareas",
    sql: `
      -- Tareas pendientes (src/lib/tareas.ts): lo que hay que hacer en un cultivo, el
      -- mantenimiento de una caja, las compras, la preparación de sustrato o inóculo, o
      -- cualquier otra cosa. Una tarea puede ir ligada a un cultivo o a una estación (se
      -- borra con ellos), tener fecha y repetirse cada tantos días: al marcarla hecha se
      -- crea la siguiente.
      CREATE TABLE tareas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT NOT NULL CHECK (tipo IN ('cultivo', 'mantenimiento', 'compra', 'preparacion', 'general')),
        titulo TEXT NOT NULL,
        detalle TEXT NOT NULL DEFAULT '',
        cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE CASCADE,
        estacion_id INTEGER REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Segundos Unix de la medianoche (en SETOPS_TZ) del día en que toca. NULL = sin fecha.
        vence INTEGER,
        repetir_dias INTEGER CHECK (repetir_dias IS NULL OR repetir_dias BETWEEN 1 AND 365),
        -- Segundos Unix en que se marcó hecha. NULL = pendiente.
        hecha_en INTEGER,
        creada_en INTEGER NOT NULL
      );
      CREATE INDEX tareas_pendientes ON tareas (hecha_en, vence);
      CREATE INDEX tareas_cultivo ON tareas (cultivo_id);
      CREATE INDEX tareas_estacion ON tareas (estacion_id);
    `,
  },
  {
    id: 25,
    nombre: "papelera",
    sql: `
      -- Borrado blando (src/lib/papelera.ts): lo que se puede recuperar no se borra, se
      -- marca con los segundos Unix en que se borró. NULL = no está borrado. Lo marcado no
      -- sale en ninguna lista, total ni exportación; se ve en /sistema/papelera, de donde se
      -- recupera, y a los 30 días se borra de verdad (con sus fotos, en el caso de una
      -- anotación, por ON DELETE CASCADE).
      ALTER TABLE tareas ADD COLUMN borrada_en INTEGER;
      ALTER TABLE anotaciones ADD COLUMN borrada_en INTEGER;
      -- En los cambios de fase solo se marcan los que se cancelan desde la web.
      ALTER TABLE programaciones ADD COLUMN borrada_en INTEGER;
      CREATE INDEX tareas_borradas ON tareas (borrada_en) WHERE borrada_en IS NOT NULL;
      CREATE INDEX anotaciones_borradas ON anotaciones (borrada_en) WHERE borrada_en IS NOT NULL;
      CREATE INDEX programaciones_borradas ON programaciones (borrada_en) WHERE borrada_en IS NOT NULL;
    `,
  },
  {
    id: 26,
    nombre: "señal WiFi en los agregados horarios",
    sql: `
      -- Salud de la placa (src/lib/salud.ts): la señal WiFi de cada hora, para que su
      -- gráfica no dependa de las filas por minuto, que la retención borra. La señal por
      -- minuto ya se guardaba (lecturas.wifi_rssi_dbm, migración 5); _n dice cuántas filas
      -- de la hora la traían (0 = sin dato: filas antiguas o recuperadas de la placa).
      ALTER TABLE lecturas_hora ADD COLUMN wifi_rssi_dbm_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN wifi_rssi_dbm_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN wifi_rssi_dbm_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN wifi_rssi_dbm_n INTEGER NOT NULL DEFAULT 0;
      -- Las horas ya resumidas se completan con las filas por minuto que queden.
      UPDATE lecturas_hora
         SET (wifi_rssi_dbm_media, wifi_rssi_dbm_min, wifi_rssi_dbm_max, wifi_rssi_dbm_n) = (
               SELECT AVG(l.wifi_rssi_dbm), MIN(l.wifi_rssi_dbm), MAX(l.wifi_rssi_dbm), COUNT(l.wifi_rssi_dbm)
                 FROM lecturas l
                WHERE l.estacion_id = lecturas_hora.estacion_id
                  AND l.ts >= lecturas_hora.hora AND l.ts < lecturas_hora.hora + 3600);
    `,
  },
  {
    id: 27,
    nombre: "consumo de las salidas",
    sql: `
      -- Actividad de los actuadores, agua y energía (src/lib/actividad.ts). Lo que gasta cada
      -- salida de cada caja, puesto a mano en la ficha de la placa: la potencia en vatios y,
      -- en los atomizadores, el caudal de niebla en ml/h. Solo lo usa la web para estimar
      -- energía y agua; la placa no lo sabe. NULL = sin poner. Se borra con la estación.
      CREATE TABLE consumo_salidas (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        salida TEXT NOT NULL CHECK (salida IN ('atomizador_a', 'atomizador_b', 'ventilador', 'calentador')),
        potencia_w REAL CHECK (potencia_w IS NULL OR (potencia_w > 0 AND potencia_w <= 5000)),
        caudal_ml_h REAL CHECK (caudal_ml_h IS NULL OR (caudal_ml_h > 0 AND caudal_ml_h <= 10000)),
        PRIMARY KEY (estacion_id, salida)
      );
      -- Carga del ventilador en el minuto (0–1): la fracción encendido por la potencia del
      -- PWM a la que giraba (actuadores.ventilador.potencia_pct / 100). Igual a ventilador_on
      -- si va a todo o nada. NULL en las filas anteriores y en las recuperadas de la placa:
      -- entonces se toma ventilador_on.
      ALTER TABLE lecturas ADD COLUMN ventilador_carga REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ventilador_carga_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ventilador_carga_n INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 28,
    nombre: "actividad del micelio",
    sql: `
      -- Actividad del micelio estimada por el CO₂ (src/lib/micelio.ts): por estación y hora
      -- UTC, la mediana de las pendientes de subida del CO₂ (ppm/min) de los tramos con el
      -- ventilador apagado que acaban en esa hora. pendiente_ppm_min NULL = ningún tramo útil
      -- (tramos = 0); descartados, los que no contaron (cortos, con huecos, cerca del aire de
      -- fuera o del máximo del sensor). La rellena el mantenimiento del histórico desde las
      -- filas por minuto (también hacia atrás) antes de que la retención las borre, y no se
      -- borra con ella. Se borra con la estación.
      CREATE TABLE micelio_hora (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        hora INTEGER NOT NULL,
        pendiente_ppm_min REAL,
        tramos INTEGER NOT NULL DEFAULT 0 CHECK (tramos >= 0),
        descartados INTEGER NOT NULL DEFAULT 0 CHECK (descartados >= 0),
        PRIMARY KEY (estacion_id, hora)
      );
    `,
  },
  {
    id: 29,
    nombre: "tareas de las recetas y del mantenimiento",
    sql: `
      -- Plantillas de tarea de cada fase de las recetas propias (src/lib/recetas.ts; las de
      -- las predefinidas viven en el código): al entrar un cultivo en la fase se crea una
      -- tarea por plantilla (src/lib/tareas-receta.ts), a dia días del inicio de la fase.
      CREATE TABLE receta_tareas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receta_id INTEGER NOT NULL REFERENCES recetas(id) ON DELETE CASCADE,
        -- Posición de la fase en la receta (receta_fases.orden), desde 0.
        fase INTEGER NOT NULL,
        orden INTEGER NOT NULL,
        titulo TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('cultivo', 'mantenimiento', 'compra', 'preparacion', 'general')),
        dia INTEGER NOT NULL CHECK (dia BETWEEN 0 AND 120),
        repetir_dias INTEGER CHECK (repetir_dias IS NULL OR repetir_dias BETWEEN 1 AND 365),
        UNIQUE (receta_id, fase, orden)
      );
      -- De dónde sale una tarea. fase: nombre de la fase de la receta que la creó (NULL = no
      -- viene de una receta); programacion_id: el cambio de fase que la creó, para no
      -- crearla dos veces. mantenimiento: el aviso de mantenimiento de su estación del que
      -- sale (src/lib/mantenimiento.ts), uno de sus tipos; NULL = ninguno.
      ALTER TABLE tareas ADD COLUMN fase TEXT;
      ALTER TABLE tareas ADD COLUMN programacion_id INTEGER;
      ALTER TABLE tareas ADD COLUMN mantenimiento TEXT
        CHECK (mantenimiento IS NULL OR mantenimiento IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'limpieza'));
      CREATE INDEX tareas_fase ON tareas (cultivo_id, fase) WHERE fase IS NOT NULL;
      CREATE INDEX tareas_mantenimiento ON tareas (estacion_id, mantenimiento) WHERE mantenimiento IS NOT NULL;
    `,
  },
  {
    id: 30,
    nombre: "inventario de insumos",
    sql: `
      -- Insumos (src/lib/inventario.ts): lo que se gasta y se compra. Las existencias no se
      -- guardan: son la suma de sus movimientos.
      CREATE TABLE insumos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        categoria TEXT NOT NULL CHECK (categoria IN ('sustrato', 'grano', 'envases', 'filtros', 'atomizadores', 'limpieza', 'otros')),
        unidad TEXT NOT NULL CHECK (unidad IN ('g', 'kg', 'ml', 'l', 'unidades')),
        -- Por debajo de esto se crea la tarea de compra.
        minimo REAL NOT NULL DEFAULT 0 CHECK (minimo >= 0),
        -- Precio orientativo por unidad (en la moneda que se use); NULL = sin precio.
        precio REAL CHECK (precio IS NULL OR precio >= 0),
        notas TEXT NOT NULL DEFAULT '',
        creado_en INTEGER NOT NULL,
        -- Segundos Unix en que se retiró de la lista (se conserva por sus movimientos); NULL = en uso.
        retirado_en INTEGER
      );
      -- Entradas (compras), salidas (gastos) y ajustes. cantidad lleva el signo: lo que suma
      -- o resta a las existencias. coste: el de una salida al precio de ese momento (NULL sin precio).
      CREATE TABLE movimientos_insumo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        insumo_id INTEGER NOT NULL REFERENCES insumos(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'salida', 'ajuste')),
        cantidad REAL NOT NULL,
        motivo TEXT NOT NULL DEFAULT '',
        cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE SET NULL,
        estacion_id INTEGER REFERENCES estaciones(id) ON DELETE SET NULL,
        coste REAL
      );
      CREATE INDEX movimientos_insumo_insumo ON movimientos_insumo (insumo_id, ts);
      CREATE INDEX movimientos_insumo_cultivo ON movimientos_insumo (cultivo_id) WHERE cultivo_id IS NOT NULL;
      -- Consumo habitual de una receta (su id de src/lib/recetas.ts: predefinida:<clave> o
      -- propia:<id>): lo que propone gastar el alta de un cultivo con ella.
      CREATE TABLE receta_insumos (
        receta TEXT NOT NULL,
        insumo_id INTEGER NOT NULL REFERENCES insumos(id) ON DELETE CASCADE,
        cantidad REAL NOT NULL CHECK (cantidad > 0),
        PRIMARY KEY (receta, insumo_id)
      );
      -- La tarea de compra de un insumo que bajó de su mínimo (una pendiente por insumo).
      ALTER TABLE tareas ADD COLUMN insumo_id INTEGER REFERENCES insumos(id) ON DELETE SET NULL;
      CREATE INDEX tareas_insumo ON tareas (insumo_id) WHERE insumo_id IS NOT NULL;
    `,
  },
  {
    id: 31,
    nombre: "recetas con ramas, bucles y condiciones de paso",
    sql: `
      -- Una receta es un grafo (src/lib/recetas.ts): sus fases son los nodos y estas, las
      -- transiciones entre ellas (las de las predefinidas viven en el código). Una fase puede
      -- tener varias salidas, probadas por orden, y una puede volver a una fase anterior.
      -- condicion: 'dias' (al acabar los días de la fase de origen), 'manual' (alguien lo
      -- pasa) o 'hito' (al anotar en el diario algo de hito_tipo y/o que contenga hito_marca).
      -- max_vueltas: la transición solo se sigue si la fase destino lleva menos vueltas que
      -- eso (NULL = sin límite). desde y a son receta_fases.orden.
      CREATE TABLE receta_transiciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receta_id INTEGER NOT NULL REFERENCES recetas(id) ON DELETE CASCADE,
        desde INTEGER NOT NULL,
        orden INTEGER NOT NULL,
        a INTEGER NOT NULL,
        condicion TEXT NOT NULL CHECK (condicion IN ('dias', 'manual', 'hito')),
        hito_tipo TEXT CHECK (hito_tipo IS NULL OR hito_tipo IN ('cosecha', 'nota', 'incidencia')),
        hito_marca TEXT,
        max_vueltas INTEGER CHECK (max_vueltas IS NULL OR max_vueltas BETWEEN 1 AND 20),
        nombre TEXT NOT NULL DEFAULT '',
        UNIQUE (receta_id, desde, orden)
      );
      -- Las recetas propias que ya había eran una lista: pasan a un grafo lineal, cada fase con
      -- duración a la siguiente por días. Se comportan exactamente igual.
      INSERT INTO receta_transiciones (receta_id, desde, orden, a, condicion)
        SELECT f.receta_id, f.orden, 0, f.orden + 1, 'dias' FROM receta_fases f
         WHERE f.dias IS NOT NULL
           AND EXISTS (SELECT 1 FROM receta_fases s WHERE s.receta_id = f.receta_id AND s.orden = f.orden + 1);
      -- Por dónde va un cultivo en el grafo de su receta: cada cambio de fase de receta guarda
      -- su nodo (receta_fases.orden o la posición en una predefinida), la vuelta (1 = la
      -- primera vez que el cultivo entra en esa fase) y el nombre de la receta. Los anteriores
      -- a esta migración quedan con el nodo vacío (se busca por el nombre de la fase) y en la
      -- primera vuelta.
      ALTER TABLE programaciones ADD COLUMN nodo INTEGER;
      ALTER TABLE programaciones ADD COLUMN vuelta INTEGER CHECK (vuelta IS NULL OR vuelta >= 1);
      ALTER TABLE programaciones ADD COLUMN receta TEXT;
      UPDATE programaciones
         SET vuelta = 1, receta = (SELECT c.receta FROM cultivos c WHERE c.id = programaciones.cultivo_id)
       WHERE fase IS NOT NULL;
    `,
  },
  {
    id: 32,
    nombre: "origen de los cultivos (genealogía de lotes)",
    sql: `
      -- De dónde viene un cultivo (src/lib/genealogia.ts): de otro cultivo de la web
      -- (origen_cultivo_id, con origen_relacion 'inoculo' si se inoculó con él o 'division'
      -- si es una división suya) o de un lote externo descrito a mano (proveedor, referencia
      -- del grano o de la cepa y fecha del lote, en segundos Unix). Las dos cosas no van
      -- juntas, y sin ninguna el cultivo no dice su origen. Sin ciclos: lo comprueba la web.
      -- Al borrar un cultivo, sus hijos pasan a colgar del origen que tenía él (lo hace
      -- eliminarCultivo); el SET NULL es solo la red por si se borra por otro camino.
      ALTER TABLE cultivos ADD COLUMN origen_cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE SET NULL;
      ALTER TABLE cultivos ADD COLUMN origen_relacion TEXT
        CHECK (origen_relacion IS NULL OR origen_relacion IN ('inoculo', 'division'));
      ALTER TABLE cultivos ADD COLUMN lote_proveedor TEXT NOT NULL DEFAULT '';
      ALTER TABLE cultivos ADD COLUMN lote_referencia TEXT NOT NULL DEFAULT '';
      ALTER TABLE cultivos ADD COLUMN lote_fecha INTEGER;
      CREATE INDEX cultivos_origen ON cultivos (origen_cultivo_id) WHERE origen_cultivo_id IS NOT NULL;
    `,
  },
  {
    id: 33,
    nombre: "miniaturas de las fotos y etiquetas de las anotaciones del diario",
    sql: `
      -- Miniatura de cada foto para la galería del diario (src/lib/diario.ts): la genera el
      -- navegador al subirla (componentes/campo-fotos.tsx) y el servidor la valida igual
      -- que la foto. Las fotos de antes no la tienen y la galería les sirve la original.
      ALTER TABLE fotos ADD COLUMN miniatura BLOB;
      ALTER TABLE fotos ADD COLUMN miniatura_mime TEXT
        CHECK (miniatura_mime IS NULL OR miniatura_mime IN ('image/jpeg', 'image/png', 'image/webp'));
      -- Etiquetas libres de una anotación («primordios», «contaminación», «riego»), ya
      -- normalizadas (minúsculas, sin espacios de sobra). Sirven de filtro del diario y una
      -- puede ser la marca del hito de una transición de receta. Se van con su anotación.
      CREATE TABLE anotacion_etiquetas (
        anotacion_id INTEGER NOT NULL REFERENCES anotaciones(id) ON DELETE CASCADE,
        etiqueta TEXT NOT NULL CHECK (length(etiqueta) BETWEEN 1 AND 30),
        PRIMARY KEY (anotacion_id, etiqueta)
      );
      CREATE INDEX anotacion_etiquetas_etiqueta ON anotacion_etiquetas (etiqueta);
    `,
  },
  {
    id: 34,
    nombre: "motivo y valoración del cierre de un cultivo",
    sql: `
      -- Al cerrar un cultivo se dice por qué (src/lib/cultivos.ts, MOTIVOS_CIERRE) y se escribe
      -- una valoración breve: «qué haría distinto». Salen en su informe de cierre
      -- (/cultivos/<id>/informe). Los cerrados antes de esta migración no los tienen.
      ALTER TABLE cultivos ADD COLUMN cierre_motivo TEXT
        CHECK (cierre_motivo IS NULL OR cierre_motivo IN ('terminado', 'agotado', 'contaminado', 'otro'));
      ALTER TABLE cultivos ADD COLUMN cierre_valoracion TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    id: 35,
    nombre: "ciclo día y noche de consignas",
    sql: `
      -- Variante de noche de un perfil propio (src/lib/ciclo.ts): las mismas magnitudes con
      -- otros valores y las horas, en minutos desde la medianoche de SETOPS_TZ, en que
      -- empiezan el día y la noche. Sin variante (noche_activa = 0) el perfil se comporta como
      -- antes. Los valores se guardan aunque esté desactivada, para no perderlos.
      ALTER TABLE perfiles ADD COLUMN noche_activa INTEGER NOT NULL DEFAULT 0 CHECK (noche_activa IN (0, 1));
      ALTER TABLE perfiles ADD COLUMN noche_dia_desde_min INTEGER CHECK (noche_dia_desde_min IS NULL OR noche_dia_desde_min BETWEEN 0 AND 1439);
      ALTER TABLE perfiles ADD COLUMN noche_desde_min INTEGER CHECK (noche_desde_min IS NULL OR noche_desde_min BETWEEN 0 AND 1439);
      ALTER TABLE perfiles ADD COLUMN noche_hr_objetivo_pct REAL;
      ALTER TABLE perfiles ADD COLUMN noche_hr_banda_pct REAL;
      ALTER TABLE perfiles ADD COLUMN noche_co2_maximo_ppm REAL;
      ALTER TABLE perfiles ADD COLUMN noche_t_objetivo_c REAL;
      ALTER TABLE perfiles ADD COLUMN noche_t_banda_c REAL;
      ALTER TABLE perfiles ADD COLUMN noche_renovacion_periodo_s INTEGER;
      ALTER TABLE perfiles ADD COLUMN noche_renovacion_duracion_s INTEGER;
      -- Perfil en vigor en cada caja y por dónde va su ciclo. Lo escribe el planificador al
      -- aplicar un cambio de fase del cultivo que manda; cada vuelta compara el tramo que
      -- toca con el aplicado (por estado, no por evento). tramo_inicio es el instante en que
      -- empezó el tramo ya aplicado; manual_inicio, el del tramo en que alguien cambió las
      -- consignas a mano (el ciclo no las pisa hasta el siguiente); fallo y fallo_inicio, el
      -- tramo que la estación no admitió. Se borra cuando ese cultivo deja de mandar en la caja.
      CREATE TABLE ciclos (
        estacion_id INTEGER PRIMARY KEY REFERENCES estaciones(id) ON DELETE CASCADE,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        perfil TEXT NOT NULL,
        perfil_nombre TEXT NOT NULL,
        tramo TEXT CHECK (tramo IS NULL OR tramo IN ('dia', 'noche')),
        tramo_inicio INTEGER,
        manual_inicio INTEGER,
        fallo TEXT,
        fallo_inicio INTEGER,
        actualizado_en INTEGER NOT NULL
      );
    `,
  },
  {
    id: 36,
    nombre: "reglas",
    sql: `
      -- Reglas definidas por la persona (src/lib/reglas.ts): «cuando pase esto, haz esto».
      -- Una condición y una o varias acciones (crear una tarea, mandar un aviso, anotar en el
      -- diario), nunca de control. Ámbito: una caja (estacion_id), un cultivo (cultivo_id) o
      -- todos (los dos NULL). La condición y las acciones van en JSON.
      CREATE TABLE reglas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL,
        activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
        estacion_id INTEGER REFERENCES estaciones(id) ON DELETE CASCADE,
        cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE CASCADE,
        condicion TEXT NOT NULL,
        acciones TEXT NOT NULL,
        -- Tiempo mínimo entre dos disparos para la misma caja o cultivo, en minutos.
        espera_min INTEGER NOT NULL DEFAULT 60 CHECK (espera_min BETWEEN 0 AND 10080),
        -- Segundos Unix. vigente_desde: desde cuándo cuenta lo que pasa (alta, edición o
        -- reanudación); lo anterior no la dispara.
        creada_en INTEGER NOT NULL,
        actualizada_en INTEGER NOT NULL,
        vigente_desde INTEGER NOT NULL,
        CHECK (estacion_id IS NULL OR cultivo_id IS NULL)
      );
      -- Estado de cada regla para cada caja o cultivo (sujeto 'e:<id>' o 'c:<id>'; '*' guarda
      -- el último suceso visto): si está armada (puede dispararse) o espera a que su condición
      -- deje de cumplirse, su último disparo y la marca de lo último que la disparó.
      CREATE TABLE regla_estados (
        regla_id INTEGER NOT NULL REFERENCES reglas(id) ON DELETE CASCADE,
        sujeto TEXT NOT NULL,
        armada INTEGER NOT NULL DEFAULT 1 CHECK (armada IN (0, 1)),
        ultimo_disparo INTEGER,
        marca TEXT,
        PRIMARY KEY (regla_id, sujeto)
      );
      -- Registro de disparos: cuándo, sobre qué, con qué valor y qué hizo cada acción.
      CREATE TABLE regla_disparos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        regla_id INTEGER NOT NULL REFERENCES reglas(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        sujeto TEXT NOT NULL,
        estacion_id INTEGER REFERENCES estaciones(id) ON DELETE SET NULL,
        cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE SET NULL,
        valor TEXT NOT NULL DEFAULT '',
        -- Lista JSON de { accion, ok, detalle }.
        resultados TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX regla_disparos_regla ON regla_disparos (regla_id, ts DESC, id DESC);
    `,
  },
  {
    id: 37,
    nombre: "sucesos de la web y orden de la actividad",
    sql: `
      -- Sucesos de la web que no son de ninguna estación ni dejaban rastro en otra tabla
      -- (src/lib/sucesos-web.ts): las copias de seguridad, programadas o descargadas. Los lee
      -- el centro de actividad (src/lib/centro-actividad.ts), que junta en una línea de
      -- tiempo esta tabla con eventos, alertas, anotaciones, tareas, cultivos y disparos de
      -- reglas sin copiar nada.
      CREATE TABLE sucesos_web (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        -- Segundos Unix.
        ts INTEGER NOT NULL,
        -- Clave estable del tipo ('copia', 'copia_fallida', 'copia_descargada').
        tipo TEXT NOT NULL,
        gravedad TEXT NOT NULL CHECK (gravedad IN ('info', 'aviso', 'grave')),
        mensaje TEXT NOT NULL,
        -- Detalle en JSON (nombre del archivo, error…). NULL si no hay.
        datos TEXT
      );
      CREATE INDEX sucesos_web_ts ON sucesos_web (ts DESC, id DESC);
      -- La actividad lee los eventos de todas las estaciones por fecha.
      CREATE INDEX eventos_ts ON eventos (ts DESC, id DESC);
    `,
  },
  {
    id: 38,
    nombre: "composición de las estaciones: piezas y cambios",
    sql: `
      -- Qué pieza del catálogo (src/lib/componentes/catalogo.ts) hay en cada salida o sensor
      -- de cada estación (src/lib/composicion.ts). Lo que decide el control (función,
      -- conmutador, polaridad, pin) lo guarda la placa (GET /api/composicion); aquí va solo lo
      -- que la placa no sabe: el modelo comercial y las notas.
      CREATE TABLE composicion_piezas (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        -- Id de la salida (atomizador_a, atomizador_c…) o del sensor (sht45, scd40, deposito, sustrato).
        elemento TEXT NOT NULL,
        -- 'carga' (lo que enciende la salida), 'conmutador' (lo que la conmuta) o 'sensor'.
        rol TEXT NOT NULL CHECK (rol IN ('carga', 'conmutador', 'sensor')),
        -- Id de la pieza en el catálogo; NULL si solo hay modelo o notas.
        pieza TEXT,
        -- Marca y modelo, a mano («Noctua NF-A8 PWM»).
        modelo TEXT,
        notas TEXT,
        actualizada_en INTEGER NOT NULL,
        PRIMARY KEY (estacion_id, elemento, rol)
      );
      -- Historial de cambios de la composición: uno por elemento cambiado, con lo de antes y
      -- lo de después en JSON (NULL si no existía o se quitó).
      CREATE TABLE composicion_cambios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        elemento TEXT NOT NULL,
        antes TEXT,
        despues TEXT,
        -- 'web' (cambiado desde la subsección «Composición») o 'estacion' (visto distinto en la
        -- placa sin que lo cambiara la web: el portal, otro firmware).
        origen TEXT NOT NULL CHECK (origen IN ('web', 'estacion')),
        -- Cuándo se probó la salida tras el cambio (POST /api/prueba); NULL si aún no.
        probado_en INTEGER
      );
      CREATE INDEX composicion_cambios_estacion ON composicion_cambios (estacion_id, ts DESC, id DESC);
      -- La última composición vista de cada estación (la foto de src/lib/composicion.ts, en
      -- JSON): con ella se ve si ha cambiado sin pasar por la web.
      CREATE TABLE composicion_vista (
        estacion_id INTEGER PRIMARY KEY REFERENCES estaciones(id) ON DELETE CASCADE,
        foto TEXT NOT NULL,
        ts INTEGER NOT NULL
      );
    `,
  },
  {
    id: 39,
    nombre: "actividad de las salidas añadidas y consumo de cualquier salida",
    sql: `
      -- Actividad por minuto de las salidas añadidas (capacidad salidas_extra: atomizador_c,
      -- ventilador_interior, luz…; src/lib/historico.ts). Las cuatro de siempre siguen en sus
      -- columnas <id>_on de lecturas; las demás van aquí, una fila por salida instalada y
      -- minuto, con el mismo ts que su fila de lecturas. Sin fila = sin dato (no instalada,
      -- no venía o no existía aún). funcion: la que tenía la salida al guardarla (humedad,
      -- extraccion, calor, luz, recirculacion, rellenado…), NULL si no se sabía. carga: la
      -- fracción encendida por la potencia del PWM (0–1), NULL si la placa no la dice. La
      -- retención la borra como las filas por minuto; se borra con la estación.
      CREATE TABLE actividad_salidas (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        salida TEXT NOT NULL,
        funcion TEXT,
        fraccion REAL NOT NULL CHECK (fraccion >= 0 AND fraccion <= 1),
        carga REAL CHECK (carga IS NULL OR (carga >= 0 AND carga <= 1)),
        PRIMARY KEY (estacion_id, salida, ts)
      );
      CREATE INDEX actividad_salidas_ts ON actividad_salidas (estacion_id, ts);
      -- Su resumen por hora UTC cerrada, como lecturas_hora: la media de las fracciones y de la
      -- carga con sus _n (minutos con dato). Sobrevive a la retención; se borra con la estación.
      CREATE TABLE actividad_salidas_hora (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        hora INTEGER NOT NULL,
        salida TEXT NOT NULL,
        funcion TEXT,
        fraccion_media REAL,
        fraccion_n INTEGER NOT NULL,
        carga_media REAL,
        carga_n INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (estacion_id, hora, salida)
      );
      -- consumo_salidas (migración 27) admitía solo los cuatro ids de siempre: se rehace sin
      -- ese CHECK para poner la potencia y el caudal de las salidas añadidas. Mismas columnas y
      -- mismos límites; los datos se copian tal cual.
      CREATE TABLE consumo_salidas_nueva (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        salida TEXT NOT NULL CHECK (length(salida) BETWEEN 1 AND 32),
        potencia_w REAL CHECK (potencia_w IS NULL OR (potencia_w > 0 AND potencia_w <= 5000)),
        caudal_ml_h REAL CHECK (caudal_ml_h IS NULL OR (caudal_ml_h > 0 AND caudal_ml_h <= 10000)),
        PRIMARY KEY (estacion_id, salida)
      );
      INSERT INTO consumo_salidas_nueva (estacion_id, salida, potencia_w, caudal_ml_h)
        SELECT estacion_id, salida, potencia_w, caudal_ml_h FROM consumo_salidas;
      DROP TABLE consumo_salidas;
      ALTER TABLE consumo_salidas_nueva RENAME TO consumo_salidas;
    `,
  },
  {
    id: 40,
    nombre: "equipo de las cajas en el inventario",
    sinClavesForaneas: true,
    sql: `
      -- La categoría «equipo» (src/lib/equipo.ts): lo que monta cada caja (la placa, los
      -- sensores y las piezas del catálogo declaradas en su composición). Sus filas las crea
      -- y mantiene la web; sus existencias son los repuestos, aparte de lo montado. SQLite no
      -- cambia un CHECK: se rehace insumos con la categoría nueva y la columna equipo, con
      -- los mismos ids (movimientos, recetas y tareas siguen apuntando a ellos).
      CREATE TABLE insumos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        categoria TEXT NOT NULL CHECK (categoria IN ('sustrato', 'grano', 'envases', 'filtros', 'atomizadores', 'limpieza', 'equipo', 'otros')),
        unidad TEXT NOT NULL CHECK (unidad IN ('g', 'kg', 'ml', 'l', 'unidades')),
        minimo REAL NOT NULL DEFAULT 0 CHECK (minimo >= 0),
        precio REAL CHECK (precio IS NULL OR precio >= 0),
        notas TEXT NOT NULL DEFAULT '',
        creado_en INTEGER NOT NULL,
        retirado_en INTEGER,
        -- Clave estable del equipo que la web lleva sola ('placa:esp32', 'pieza:sht45',
        -- 'pieza:ky-019'…); NULL en los insumos que se dan de alta a mano.
        equipo TEXT UNIQUE CHECK (equipo IS NULL OR categoria = 'equipo')
      );
      INSERT INTO insumos_nueva (id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en)
        SELECT id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en FROM insumos;
      DROP TABLE insumos;
      ALTER TABLE insumos_nueva RENAME TO insumos;
      -- Lo que monta cada estación ahora, por clave de equipo: de aquí sale el «en uso» de
      -- cada fila de equipo (la suma de todas las cajas). Se rehace al cambiar la composición,
      -- al dar de alta una estación y con su estado (flotador y sonda); se borra con ella.
      CREATE TABLE equipo_montado (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        equipo TEXT NOT NULL,
        cantidad INTEGER NOT NULL CHECK (cantidad > 0),
        PRIMARY KEY (estacion_id, equipo)
      );
      CREATE INDEX equipo_montado_equipo ON equipo_montado (equipo);
    `,
  },
  {
    id: 41,
    nombre: "vistas guardadas",
    sql: `
      -- Vistas (src/lib/vistas.ts): qué partes de la web se ven. «Todo» (tipo 'todo') lo
      -- enseña todo y no se edita; «Por defecto» ('defecto') es la que se usa si el navegador
      -- no ha elegido otra (cookie setops_vista_activa); las demás son propias. Solo hay una
      -- de cada tipo fijo.
      CREATE TABLE vistas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(nombre)) BETWEEN 1 AND 40),
        tipo TEXT NOT NULL CHECK (tipo IN ('todo', 'defecto', 'propia')),
        creada_en INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX vistas_tipo_fijo ON vistas (tipo) WHERE tipo <> 'propia';
      -- Lo que oculta cada vista, por clave estable (src/lib/vistas-claves.ts:
      -- 'seccion:estacion/ahora/pausa#explicacion', 'pestana:estacion/diagnostico', 'nav:actividad').
      CREATE TABLE vistas_ocultos (
        vista_id INTEGER NOT NULL REFERENCES vistas(id) ON DELETE CASCADE,
        clave TEXT NOT NULL,
        PRIMARY KEY (vista_id, clave)
      );
      INSERT INTO vistas (id, nombre, tipo, creada_en) VALUES
        (1, 'Todo', 'todo', CAST(strftime('%s', 'now') AS INTEGER)),
        (2, 'Por defecto', 'defecto', CAST(strftime('%s', 'now') AS INTEGER));
    `,
  },
  {
    id: 42,
    nombre: "actividad en las horas resumidas",
    sql: `
      -- Lo que la actividad de las salidas (src/lib/actividad.ts) contaba recorriendo cada
      -- minuto, guardado también en cada hora resumida para no tener que leer meses de
      -- minutos (src/lib/actividad-sql.ts lo calcula al resumir cada hora). NULL = sin
      -- calcular: las horas cuyos minutos ya no están enteros siguen como antes.
      -- encendidos: minutos encendida cuyo minuto anterior (aunque sea de la hora de antes) no
      -- lo estaba, no tenía dato o quedaba a más de 90 s. pide_*_min: minutos en que la humedad
      -- estaba por debajo de su banda, el CO2 por encima del máximo o la temperatura por debajo
      -- de su banda. atomizador_alguno_min: minutos con algún atomizador encendido (también
      -- las añadidas de humedad). ventilador_plena_min y plena_min: minutos a plena potencia
      -- (la carga del PWM si se guardó; si no, la fracción encendida).
      ALTER TABLE lecturas_hora ADD COLUMN atomizador_a_encendidos INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN atomizador_b_encendidos INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN ventilador_encendidos INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN calentador_encendidos INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN pide_hr_min INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN pide_co2_min INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN pide_t_min INTEGER;
      ALTER TABLE lecturas_hora ADD COLUMN atomizador_alguno_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ventilador_plena_min REAL;
      ALTER TABLE actividad_salidas_hora ADD COLUMN encendidos INTEGER;
      ALTER TABLE actividad_salidas_hora ADD COLUMN pide_min INTEGER;
      ALTER TABLE actividad_salidas_hora ADD COLUMN plena_min REAL;

      -- Las horas ya resumidas, con los minutos que quedan (solo si siguen todos).
      UPDATE lecturas_hora SET
        atomizador_a_encendidos = g.a_e, atomizador_b_encendidos = g.b_e,
        ventilador_encendidos = g.v_e, calentador_encendidos = g.c_e,
        pide_hr_min = g.pide_hr, pide_co2_min = g.pide_co2, pide_t_min = g.pide_t,
        atomizador_alguno_min = g.alguno, ventilador_plena_min = g.plena
      FROM (
        WITH m AS (
          SELECT l.estacion_id, l.ts, l.atomizador_a_on AS a, l.atomizador_b_on AS b,
                 l.ventilador_on AS v, l.calentador_on AS c, l.ventilador_carga AS vc,
                 CASE WHEN l.humedad_pct < l.hr_objetivo_pct - l.hr_banda_pct THEN 1 ELSE 0 END AS pide_hr,
                 CASE WHEN l.co2_ppm > l.co2_maximo_ppm THEN 1 ELSE 0 END AS pide_co2,
                 CASE WHEN l.temperatura_c < l.t_objetivo_c - l.t_banda_c THEN 1 ELSE 0 END AS pide_t,
                 LAG(l.ts) OVER w AS ant_ts,
                 LAG(l.atomizador_a_on) OVER w AS ant_a, LAG(l.atomizador_b_on) OVER w AS ant_b,
                 LAG(l.ventilador_on) OVER w AS ant_v, LAG(l.calentador_on) OVER w AS ant_c,
                 MAX(COALESCE(l.atomizador_a_on, 0), COALESCE(l.atomizador_b_on, 0), COALESCE(
                   (SELECT MAX(s.fraccion) FROM actividad_salidas s
                     WHERE s.estacion_id = l.estacion_id AND s.ts = l.ts AND s.funcion = 'humedad'), 0)) AS alguno
            FROM lecturas l
          WINDOW w AS (PARTITION BY l.estacion_id ORDER BY l.ts)
        )
        SELECT estacion_id, (ts / 3600) * 3600 AS hora, COUNT(*) AS minutos,
               SUM(CASE WHEN a > 0 AND NOT (ant_ts IS NOT NULL AND ts - ant_ts <= 90 AND COALESCE(ant_a, 0) > 0) THEN 1 ELSE 0 END) AS a_e,
               SUM(CASE WHEN b > 0 AND NOT (ant_ts IS NOT NULL AND ts - ant_ts <= 90 AND COALESCE(ant_b, 0) > 0) THEN 1 ELSE 0 END) AS b_e,
               SUM(CASE WHEN v > 0 AND NOT (ant_ts IS NOT NULL AND ts - ant_ts <= 90 AND COALESCE(ant_v, 0) > 0) THEN 1 ELSE 0 END) AS v_e,
               SUM(CASE WHEN c > 0 AND NOT (ant_ts IS NOT NULL AND ts - ant_ts <= 90 AND COALESCE(ant_c, 0) > 0) THEN 1 ELSE 0 END) AS c_e,
               SUM(pide_hr) AS pide_hr, SUM(pide_co2) AS pide_co2, SUM(pide_t) AS pide_t, SUM(alguno) AS alguno,
               SUM(CASE WHEN v IS NOT NULL THEN COALESCE(vc, v) END) AS plena
          FROM m
         GROUP BY estacion_id, ts / 3600
      ) g
      WHERE lecturas_hora.estacion_id = g.estacion_id AND lecturas_hora.hora = g.hora AND lecturas_hora.minutos = g.minutos;

      UPDATE actividad_salidas_hora SET encendidos = g.e, pide_min = g.pide, plena_min = g.plena
      FROM (
        WITH m AS (
          SELECT estacion_id, ts,
                 CASE WHEN humedad_pct < hr_objetivo_pct - hr_banda_pct THEN 1 ELSE 0 END AS pide_hr,
                 CASE WHEN co2_ppm > co2_maximo_ppm THEN 1 ELSE 0 END AS pide_co2,
                 CASE WHEN temperatura_c < t_objetivo_c - t_banda_c THEN 1 ELSE 0 END AS pide_t,
                 LAG(ts) OVER (PARTITION BY estacion_id ORDER BY ts) AS ant
            FROM lecturas
        )
        SELECT m.estacion_id, (m.ts / 3600) * 3600 AS hora, e.salida, COUNT(*) AS n,
               SUM(CASE WHEN e.fraccion > 0 AND NOT (m.ant IS NOT NULL AND m.ts - m.ant <= 90 AND COALESCE(a.fraccion, 0) > 0) THEN 1 ELSE 0 END) AS e,
               SUM(CASE e.funcion WHEN 'humedad' THEN m.pide_hr WHEN 'extraccion' THEN m.pide_co2 WHEN 'calor' THEN m.pide_t ELSE 0 END) AS pide,
               SUM(COALESCE(e.carga, e.fraccion)) AS plena
          FROM m
          JOIN actividad_salidas e ON e.estacion_id = m.estacion_id AND e.ts = m.ts
          LEFT JOIN actividad_salidas a ON a.estacion_id = e.estacion_id AND a.salida = e.salida AND a.ts = m.ant
         GROUP BY m.estacion_id, m.ts / 3600, e.salida
      ) g
      WHERE actividad_salidas_hora.estacion_id = g.estacion_id AND actividad_salidas_hora.hora = g.hora
        AND actividad_salidas_hora.salida = g.salida AND actividad_salidas_hora.fraccion_n = g.n;
    `,
  },
  {
    id: 43,
    nombre: "si un cultivo mandaba en cada estancia",
    sql: `
      -- mandos: si el cultivo mandaba en las consignas de la caja durante cada estancia, y
      -- desde cuándo (src/lib/cultivos.ts lo apunta al crearlo, trasladarlo, cerrar o borrar
      -- otro de la caja y al hacerlo mandar). Cada fila vale desde 'desde' hasta la siguiente
      -- de la misma estancia o el final de esta. Lo que pasa a la línea de vida
      -- (src/lib/linea-de-vida.ts): un tramo de la estancia sin fila delante es «no se sabe».
      CREATE TABLE mandos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estancia_id INTEGER NOT NULL REFERENCES estancias(id) ON DELETE CASCADE,
        -- Segundos Unix.
        desde INTEGER NOT NULL,
        manda INTEGER NOT NULL CHECK (manda IN (0, 1))
      );
      CREATE INDEX mandos_estancia ON mandos (estancia_id, desde);
      -- Hasta ahora solo se sabía de la última estancia (cultivos.manda): se da por buena
      -- para toda ella, como ya hacía la línea de vida. Las anteriores siguen sin saberse.
      INSERT INTO mandos (estancia_id, desde, manda)
        SELECT s.id, s.desde, c.manda FROM estancias s JOIN cultivos c ON c.id = s.cultivo_id
         WHERE s.id = (SELECT u.id FROM estancias u WHERE u.cultivo_id = c.id ORDER BY u.desde DESC, u.id DESC LIMIT 1);
    `,
  },  {
    id: 44,
    nombre: "explicaciones plegadas en las vistas",
    sql: `
      -- Cómo enseña cada vista las explicaciones de las secciones (src/lib/vistas.ts):
      -- 'abiertas', debajo del título como siempre, o 'plegadas', tras el «?» de la sección.
      -- «Todo» las enseña siempre abiertas, valga lo que valga aquí.
      ALTER TABLE vistas ADD COLUMN explicaciones TEXT NOT NULL DEFAULT 'abiertas'
        CHECK (explicaciones IN ('abiertas', 'plegadas'));
      -- «Por defecto» nace con ellas plegadas; si alguien ya la editó (oculta algo), se queda
      -- como la dejó: con las explicaciones que no ocultó, abiertas. Las propias, igual.
      UPDATE vistas SET explicaciones = 'plegadas'
       WHERE tipo = 'defecto' AND NOT EXISTS (SELECT 1 FROM vistas_ocultos o WHERE o.vista_id = vistas.id);
    `,
  },
  {
    id: 45,
    nombre: "alertas vistas y pospuestas",
    sql: `
      -- Centro de alertas (src/lib/centro-alertas.ts): lo que la persona hace con una alerta
      -- activa. \`estado\` sigue diciendo solo si la condición se cumple (activa o resuelta);
      -- vista y pospuesta salen de estas columnas, en segundos Unix.
      -- Cuándo se marcó como vista (NULL: nueva).
      ALTER TABLE alertas ADD COLUMN vista_en INTEGER;
      -- Pospuesta hasta ese instante y cuándo se pospuso: mientras no llegue, no cuenta en la
      -- insignia ni en «Qué toca ahora». Al vencer vuelve sola, sin tocar la fila.
      ALTER TABLE alertas ADD COLUMN pospuesta_hasta INTEGER;
      ALTER TABLE alertas ADD COLUMN pospuesta_en INTEGER;
      -- 1: mientras esté pospuesta tampoco se repite por los canales de aviso. Una grave solo
      -- se silencia si la persona lo pide al posponerla.
      ALTER TABLE alertas ADD COLUMN silenciada INTEGER NOT NULL DEFAULT 0 CHECK (silenciada IN (0, 1));
    `,
  },
  {
    id: 46,
    nombre: "foto de portada de los cultivos y tamaños de las fotos",
    sql: `
      -- La foto que la persona elige como portada del cultivo (src/lib/fotos.ts): la de su
      -- tarjeta, la cabecera de su resumen y su informe de cierre. NULL: la más reciente.
      -- Si se borra la foto, vuelve a NULL; si su anotación va a la papelera, no cuenta.
      ALTER TABLE cultivos ADD COLUMN foto_portada INTEGER REFERENCES fotos(id) ON DELETE SET NULL;
      -- Cada foto en los tamaños de fotos-formato.ts (TAMANOS_FOTO) que genera el servidor
      -- la primera vez que se piden (src/lib/fotos-tamanos.ts). Se puede vaciar sin perder
      -- nada: se vuelven a generar. Se borran con su foto.
      CREATE TABLE fotos_tamanos (
        foto_id INTEGER NOT NULL REFERENCES fotos(id) ON DELETE CASCADE,
        tamano TEXT NOT NULL CHECK (tamano IN ('miniatura', 'media')),
        mime TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
        datos BLOB NOT NULL,
        ancho INTEGER NOT NULL,
        alto INTEGER NOT NULL,
        PRIMARY KEY (foto_id, tamano)
      );
    `,
  },
  {
    id: 47,
    nombre: "gráficas guardadas",
    sql: `
      -- Combinaciones del explorador (/graficas) guardadas con un nombre (src/lib/graficas-guardadas.ts).
      -- \`consulta\` es la cadena de consultaExplorador (src/lib/explorador.ts), sin \`?\` ni acercamiento:
      -- se vuelve a leer con leerEstado, así que una antigua nunca rompe la página. Los rangos rápidos
      -- quedan relativos (r=7d) y los libres, con sus fechas. No van a la papelera: se borran con
      -- confirmación.
      CREATE TABLE graficas_guardadas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        consulta TEXT NOT NULL,
        creada_en INTEGER NOT NULL
      );
    `,
  },
  {
    id: 48,
    nombre: "índices de las novedades de la actividad",
    sql: `
      -- La insignia de «Actividad» de la barra (novedadesActividad, src/lib/centro-actividad.ts)
      -- se cuenta en cada página y en cada refresco de 5 s: lo nuevo desde la última visita
      -- en las alertas que saltaron, las que se resolvieron y el diario. Sin estos índices,
      -- cada cuenta recorría las tablas enteras.
      CREATE INDEX alertas_activada ON alertas (activada_en);
      CREATE INDEX alertas_resuelta ON alertas (resuelta_en) WHERE resuelta_en IS NOT NULL;
      CREATE INDEX anotaciones_ts ON anotaciones (ts);
    `,
  },
  {
    id: 49,
    nombre: "reglas de alerta calladas por caja",
    sql: `
      -- «No avisar más de esto en caja1» (src/lib/alertas-calladas.ts): una regla de gravedad
      -- «aviso» que el motor de alertas deja de evaluar en esa estación. \`desde\`, segundos Unix
      -- en que se calló; \`nota\`, lo que decía la alerta entonces. Se borran con la estación.
      CREATE TABLE alertas_calladas (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        regla TEXT NOT NULL,
        desde INTEGER NOT NULL,
        nota TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (estacion_id, regla)
      );
    `,
  },
  {
    id: 50,
    nombre: "descripción de los perfiles propios",
    sql: `
      -- Lo que la persona cuenta de un perfil propio en la página «Perfiles» (src/lib/perfiles.ts),
      -- como la de los predefinidos. Vacía en los que ya había y en los que se guardan desde el
      -- formulario de consignas de una estación, que no la pide.
      ALTER TABLE perfiles ADD COLUMN descripcion TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    id: 51,
    nombre: "zonas de las estaciones",
    sql: `
      -- Zonas (src/lib/zonas.ts): la sala o la estantería donde está cada caja, para agruparlas
      -- cuando son muchas. \`orden\` es el sitio de la zona en las listas (de menor a mayor). Una
      -- caja sin zona (\`zona_id\` NULL) es válida y es lo normal con pocas cajas; borrar una zona
      -- deja las suyas sin zona. Sin zonas creadas, la web no enseña nada de esto.
      CREATE TABLE zonas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        orden INTEGER NOT NULL DEFAULT 0
      );
      ALTER TABLE estaciones ADD COLUMN zona_id INTEGER REFERENCES zonas(id) ON DELETE SET NULL;
      CREATE INDEX estaciones_zona ON estaciones (zona_id) WHERE zona_id IS NOT NULL;
    `,
  },
  {
    id: 52,
    nombre: "tipo de cultivo",
    sql: `
      -- Tipo de cultivo (src/lib/tipo-cultivo.ts): 'seta', 'planta', 'brotes' (microgreens y
      -- germinados) o 'propagacion' (esquejes y plantel). Decide el vocabulario y qué módulos
      -- de la web aplican. Todo lo que ya había es 'seta'. Los valores los valida el código
      -- (\`esTipoCultivo\`), no un CHECK: añadir un tipo no debe obligar a rehacer la tabla.
      ALTER TABLE cultivos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'seta';
      ALTER TABLE recetas ADD COLUMN tipo TEXT NOT NULL DEFAULT 'seta';
    `,
  },
  {
    id: 53,
    nombre: "perfiles con lazos sin regular",
    sql: `
      -- Qué lazos regula un perfil, de día y de noche («regular» de las consignas, capacidad
      -- lazos_apagables del firmware 0.32.0): 1 lo regula, 0 no. Los que ya había, todos.
      ALTER TABLE perfiles ADD COLUMN regula_hr INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN regula_co2 INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN regula_t INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN regula_renovacion INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN noche_regula_hr INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN noche_regula_co2 INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN noche_regula_t INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE perfiles ADD COLUMN noche_regula_renovacion INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    id: 54,
    nombre: "índices para el inicio con muchas cajas",
    sql: `
      -- Lo que el inicio pregunta de todas las cajas a la vez en cada refresco, comprobado con
      -- EXPLAIN QUERY PLAN (tests/consultas-inicio.test.ts). Parciales: solo guardan esas filas.
      -- La última calibración del CO₂ de cada caja, sin recorrer todos sus eventos.
      CREATE INDEX eventos_calibracion ON eventos (estacion_id, ts) WHERE tipo = 'calibracion_co2';
      -- Las cosechas de cada cultivo, sin recorrer todo el diario.
      CREATE INDEX anotaciones_cosecha ON anotaciones (cultivo_id, borrada_en) WHERE tipo = 'cosecha';
      -- Los cultivos en curso, sin recorrer los cerrados.
      CREATE INDEX cultivos_abiertos ON cultivos (estacion_id) WHERE fin IS NULL;
    `,
  },
  {
    id: 55,
    nombre: "especies propias y especie de cada receta",
    sql: `
      -- Especies que da de alta la persona (src/lib/especies-propias.ts), con la misma forma que
      -- las de serie, que siguen en el código (src/lib/especies.ts). Se borran a la papelera
      -- (\`borrada_en\`, segundos Unix). El nombre no lleva UNIQUE: el de una borrada queda libre,
      -- y lo comprueba el código. El tipo lo valida \`esTipoCultivo\`, como en cultivos y recetas.
      CREATE TABLE especies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL,
        cientifico TEXT NOT NULL DEFAULT '',
        tipo TEXT NOT NULL DEFAULT 'seta',
        dificultad TEXT,
        co2_alto TEXT NOT NULL DEFAULT '',
        luz TEXT NOT NULL DEFAULT '',
        notas TEXT NOT NULL DEFAULT '',
        borrada_en INTEGER
      );
      -- Sus fases, las que haga falta: días, temperatura (°C) y humedad (%) orientativos, o NULL,
      -- y el id del perfil sugerido.
      CREATE TABLE especie_fases (
        especie_id INTEGER NOT NULL REFERENCES especies(id) ON DELETE CASCADE,
        orden INTEGER NOT NULL,
        nombre TEXT NOT NULL,
        dias_min INTEGER,
        dias_max INTEGER,
        t_min REAL,
        t_max REAL,
        hr_min REAL,
        hr_max REAL,
        perfil TEXT,
        PRIMARY KEY (especie_id, orden)
      );
      -- La especie de cada receta propia, por su clave ('girgola', 'propia-3'); NULL, ninguna.
      -- Hasta ahora se deducía del perfil de fructificación: lo que había se queda con la que
      -- salía (la primera del catálogo cuyo perfil usa alguna de sus fases). El catálogo era solo
      -- de setas: las recetas de otro tipo quedan sin especie.
      ALTER TABLE recetas ADD COLUMN especie TEXT;
      WITH catalogo (orden, clave) AS (
        VALUES (1, 'girgola'), (2, 'girgola-verano'), (3, 'cardo'), (4, 'girgola-rosa'), (5, 'girgola-amarilla'),
               (6, 'shiitake'), (7, 'melena'), (8, 'reishi'), (9, 'chopo')
      )
      UPDATE recetas SET especie = (
        SELECT c.clave FROM catalogo c JOIN receta_fases f ON f.perfil = 'predefinido:' || c.clave
         WHERE f.receta_id = recetas.id ORDER BY c.orden LIMIT 1
      ) WHERE tipo = 'seta';
      -- Al borrar del todo una especie o un perfil propio, nadie se queda apuntando a él.
      CREATE TRIGGER especies_fuera_de_recetas AFTER DELETE ON especies BEGIN
        UPDATE recetas SET especie = NULL WHERE especie = 'propia-' || old.id;
      END;
      CREATE TRIGGER perfiles_fuera_de_especies AFTER DELETE ON perfiles BEGIN
        UPDATE especie_fases SET perfil = NULL WHERE perfil = 'propio:' || old.id;
      END;
    `,
  },
  {
    id: 56,
    nombre: "clase de las fases de las recetas",
    sql: `
      -- Clase de cada fase de receta (src/lib/clase-fase.ts): 'arranque', 'crecimiento',
      -- 'produccion', 'reposo' o 'final'. La elige quien escribe la receta y es lo que mira la
      -- web; los valores los valida el código (\`esClaseFase\`), no un CHECK, como el tipo.
      ALTER TABLE receta_fases ADD COLUMN clase TEXT NOT NULL DEFAULT 'produccion';
      -- Las que ya había se rellenan una sola vez con lo que la web deducía hasta ahora: por su
      -- nombre y, si no dice nada, por su perfil y su sitio. LIKE no distingue mayúsculas, y
      -- ninguna de estas raíces lleva tilde. Las palabras de plantas, solo en lo que no es de setas.
      UPDATE receta_fases SET clase = CASE
        WHEN nombre LIKE '%reposo%' OR nombre LIKE '%descanso%' OR nombre LIKE '%rehidrat%' OR nombre LIKE '%remojo%' THEN 'reposo'
        WHEN nombre LIKE '%agotad%' OR nombre LIKE '%cosechad%' OR nombre LIKE '%terminad%' OR nombre LIKE '%acabad%' OR nombre LIKE '%final%' OR nombre LIKE '%retir%' OR nombre LIKE '%cierre%' OR nombre LIKE '%cerrar%' THEN 'final'
        WHEN nombre LIKE '%incuba%' OR nombre LIKE '%coloniza%' OR nombre LIKE '%inocula%' THEN 'arranque'
        WHEN nombre LIKE '%fructifica%' OR nombre LIKE '%induc%' OR nombre LIKE '%primordio%' OR nombre LIKE '%oleada%' OR nombre LIKE '%cosecha%' THEN 'produccion'
        WHEN (SELECT r.tipo FROM recetas r WHERE r.id = receta_id) <> 'seta' AND (nombre LIKE '%germina%' OR nombre LIKE '%enraiza%' OR nombre LIKE '%siembra%') THEN 'arranque'
        WHEN (SELECT r.tipo FROM recetas r WHERE r.id = receta_id) <> 'seta' AND (nombre LIKE '%vegetativ%' OR nombre LIKE '%crecimiento%') THEN 'crecimiento'
        WHEN (SELECT r.tipo FROM recetas r WHERE r.id = receta_id) <> 'seta' AND nombre LIKE '%flora%' THEN 'produccion'
        WHEN orden = 0 THEN 'arranque'
        WHEN perfil = 'predefinido:incubacion' THEN 'reposo'
        ELSE 'produccion'
      END;
    `,
  },
  {
    id: 57,
    nombre: "cosecha por unidades y origen, cierre e insumos de plantas",
    // Rehace cultivos e insumos, a las que apuntan otras tablas.
    sinClavesForaneas: true,
    sql: `
      -- Una cosecha se puede contar además de pesar (src/lib/cosecha.ts): cantidad y unidad van
      -- juntas, y los gramos siguen en peso_g. Las cosechas de antes no la tienen.
      ALTER TABLE anotaciones ADD COLUMN cantidad REAL CHECK (cantidad IS NULL OR cantidad > 0);
      ALTER TABLE anotaciones ADD COLUMN unidad TEXT
        CHECK (unidad IS NULL OR unidad IN ('unidades', 'manojos', 'bandejas'))
        CHECK ((unidad IS NULL) = (cantidad IS NULL));

      -- SQLite no cambia un CHECK: se rehace cultivos, con los mismos ids, para admitir los
      -- orígenes 'semilla', 'esqueje' y 'trasplante' y los cierres 'plaga', 'espigado' y
      -- 'trasplantado'. Y una columna nueva, ejemplares: cuántas plantas o bandejas son.
      CREATE TABLE cultivos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        especie TEXT NOT NULL DEFAULT '',
        sustrato TEXT NOT NULL DEFAULT '',
        sustrato_g REAL CHECK (sustrato_g IS NULL OR sustrato_g > 0),
        inicio INTEGER NOT NULL,
        fin INTEGER,
        notas TEXT NOT NULL DEFAULT '',
        creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        receta TEXT,
        manda INTEGER NOT NULL DEFAULT 0 CHECK (manda IN (0, 1)),
        origen_cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE SET NULL,
        origen_relacion TEXT
          CHECK (origen_relacion IS NULL OR origen_relacion IN ('inoculo', 'division', 'semilla', 'esqueje', 'trasplante')),
        lote_proveedor TEXT NOT NULL DEFAULT '',
        lote_referencia TEXT NOT NULL DEFAULT '',
        lote_fecha INTEGER,
        cierre_motivo TEXT
          CHECK (cierre_motivo IS NULL OR cierre_motivo IN ('terminado', 'agotado', 'contaminado', 'plaga', 'espigado', 'trasplantado', 'otro')),
        cierre_valoracion TEXT NOT NULL DEFAULT '',
        foto_portada INTEGER REFERENCES fotos(id) ON DELETE SET NULL,
        tipo TEXT NOT NULL DEFAULT 'seta',
        ejemplares INTEGER CHECK (ejemplares IS NULL OR ejemplares > 0),
        CHECK (fin IS NULL OR fin >= inicio)
      );
      INSERT INTO cultivos_nueva (id, estacion_id, nombre, especie, sustrato, sustrato_g, inicio, fin, notas, creado_en, receta,
                                  manda, origen_cultivo_id, origen_relacion, lote_proveedor, lote_referencia, lote_fecha,
                                  cierre_motivo, cierre_valoracion, foto_portada, tipo)
        SELECT id, estacion_id, nombre, especie, sustrato, sustrato_g, inicio, fin, notas, creado_en, receta,
               manda, origen_cultivo_id, origen_relacion, lote_proveedor, lote_referencia, lote_fecha,
               cierre_motivo, cierre_valoracion, foto_portada, tipo
          FROM cultivos;
      -- El contador de ids sigue donde iba: el de un cultivo borrado no se vuelve a dar.
      DELETE FROM sqlite_sequence WHERE name = 'cultivos_nueva';
      INSERT INTO sqlite_sequence (name, seq) SELECT 'cultivos_nueva', seq FROM sqlite_sequence WHERE name = 'cultivos';
      DROP TABLE cultivos;
      ALTER TABLE cultivos_nueva RENAME TO cultivos;
      -- Los índices se van con la tabla: los mismos que tenía.
      CREATE INDEX cultivos_estacion ON cultivos (estacion_id, inicio DESC);
      CREATE UNIQUE INDEX cultivos_manda ON cultivos (estacion_id) WHERE fin IS NULL AND manda = 1;
      CREATE INDEX cultivos_origen ON cultivos (origen_cultivo_id) WHERE origen_cultivo_id IS NOT NULL;
      CREATE INDEX cultivos_abiertos ON cultivos (estacion_id) WHERE fin IS NULL;

      -- Lo mismo con insumos, para las categorías 'semillas', 'nutrientes' y 'macetas'.
      CREATE TABLE insumos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        categoria TEXT NOT NULL CHECK (categoria IN ('sustrato', 'grano', 'semillas', 'nutrientes', 'macetas', 'envases', 'filtros',
                                                     'atomizadores', 'limpieza', 'equipo', 'otros')),
        unidad TEXT NOT NULL CHECK (unidad IN ('g', 'kg', 'ml', 'l', 'unidades')),
        minimo REAL NOT NULL DEFAULT 0 CHECK (minimo >= 0),
        precio REAL CHECK (precio IS NULL OR precio >= 0),
        notas TEXT NOT NULL DEFAULT '',
        creado_en INTEGER NOT NULL,
        retirado_en INTEGER,
        equipo TEXT UNIQUE CHECK (equipo IS NULL OR categoria = 'equipo')
      );
      INSERT INTO insumos_nueva (id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en, equipo)
        SELECT id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en, equipo FROM insumos;
      DELETE FROM sqlite_sequence WHERE name = 'insumos_nueva';
      INSERT INTO sqlite_sequence (name, seq) SELECT 'insumos_nueva', seq FROM sqlite_sequence WHERE name = 'insumos';
      DROP TABLE insumos;
      ALTER TABLE insumos_nueva RENAME TO insumos;
    `,
  },
  {
    id: 58,
    nombre: "gramos de semilla por bandeja",
    sql: `
      -- Cuánta semilla lleva cada bandeja de un cultivo de brotes, en gramos. Las bandejas van
      -- en ejemplares. Los demás tipos no la llevan, y en lo que ya había no se sabe.
      ALTER TABLE cultivos ADD COLUMN semilla_g REAL CHECK (semilla_g IS NULL OR semilla_g > 0);
    `,
  },
  {
    id: 59,
    nombre: "máximos de humedad y temperatura",
    sql: `
      -- Los máximos que ventilan (humedad.maxima_pct y temperatura.maxima_c, capacidad
      -- maximos_clima del firmware 0.33.0). NULL: sin máximo, como todo lo que ya había.
      ALTER TABLE perfiles ADD COLUMN hr_maxima_pct REAL;
      ALTER TABLE perfiles ADD COLUMN t_maxima_c REAL;
      ALTER TABLE perfiles ADD COLUMN noche_hr_maxima_pct REAL;
      ALTER TABLE perfiles ADD COLUMN noche_t_maxima_c REAL;
      -- El máximo en uso en cada lectura, y su media por hora, como las demás consignas.
      ALTER TABLE lecturas ADD COLUMN hr_maxima_pct REAL;
      ALTER TABLE lecturas ADD COLUMN t_maxima_c REAL;
      ALTER TABLE lecturas_hora ADD COLUMN hr_maxima_pct_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN hr_maxima_pct_n INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE lecturas_hora ADD COLUMN t_maxima_c_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN t_maxima_c_n INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 60,
    nombre: "horario de luz de los perfiles",
    sql: `
      -- El fotoperiodo que un perfil pone en la caja con sus consignas (src/lib/horario-luz.ts):
      -- minutos de la hora local en que enciende y apaga, o luz_apagada = 1, siempre apagada. Con
      -- las dos horas a NULL y luz_apagada = 0 (todos los que había), el perfil no toca la luz.
      ALTER TABLE perfiles ADD COLUMN luz_apagada INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE perfiles ADD COLUMN luz_encender_min INTEGER;
      ALTER TABLE perfiles ADD COLUMN luz_apagar_min INTEGER;
    `,
  },
  {
    id: 61,
    nombre: "luz medida",
    sql: `
      -- Lo que mide el sensor de luz BH1750 (sensores.bh1750, capacidad bh1750 del firmware
      -- 0.35.0), en lux, y su resumen por hora. NULL: la caja no lo lleva o no respondía.
      ALTER TABLE lecturas ADD COLUMN luz_lux REAL;
      ALTER TABLE lecturas_hora ADD COLUMN luz_lux_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN luz_lux_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN luz_lux_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN luz_lux_n INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 62,
    nombre: "humedad del suelo",
    sql: `
      -- Lo que miden las sondas de humedad del suelo (sensores.suelo_1 y suelo_2, capacidad suelo
      -- del firmware 0.36.0), en %, y su resumen por hora. NULL: la caja no la lleva, fallaba o
      -- está sin calibrar.
      ALTER TABLE lecturas ADD COLUMN suelo_1_pct REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_1_pct_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_1_pct_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_1_pct_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_1_pct_n INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE lecturas ADD COLUMN suelo_2_pct REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_2_pct_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_2_pct_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_2_pct_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN suelo_2_pct_n INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 63,
    nombre: "umbral de riego de los perfiles",
    sql: `
      -- La humedad del suelo por debajo de la que riega la caja en la fase de ese perfil
      -- (src/lib/umbral-riego.ts), en %. NULL (todos los que había): el perfil no toca el riego.
      ALTER TABLE perfiles ADD COLUMN riego_umbral_pct INTEGER;
    `,
  },
  {
    id: 64,
    nombre: "caudal de la bomba de riego",
    sql: `
      -- El caudal de consumo_salidas llegaba a 10000 ml/h, lo de un atomizador: una bomba de riego
      -- da decenas de litros por hora. SQLite no cambia un CHECK: se rehace la tabla con las mismas
      -- columnas y el límite nuevo; los datos se copian tal cual.
      CREATE TABLE consumo_salidas_nueva (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        salida TEXT NOT NULL CHECK (length(salida) BETWEEN 1 AND 32),
        potencia_w REAL CHECK (potencia_w IS NULL OR (potencia_w > 0 AND potencia_w <= 5000)),
        caudal_ml_h REAL CHECK (caudal_ml_h IS NULL OR (caudal_ml_h > 0 AND caudal_ml_h <= 600000)),
        PRIMARY KEY (estacion_id, salida)
      );
      INSERT INTO consumo_salidas_nueva (estacion_id, salida, potencia_w, caudal_ml_h)
        SELECT estacion_id, salida, potencia_w, caudal_ml_h FROM consumo_salidas;
      DROP TABLE consumo_salidas;
      ALTER TABLE consumo_salidas_nueva RENAME TO consumo_salidas;
    `,
  },
  {
    id: 65,
    nombre: "ph y conductividad del agua",
    sql: `
      -- Lo que miden las sondas del agua (sensores.ph y sensores.ec, capacidad ph_ec del firmware
      -- 0.42.0) y su resumen por hora: pH, y conductividad a 25 °C en µS/cm. NULL: la caja no la
      -- lleva o fallaba.
      ALTER TABLE lecturas ADD COLUMN ph REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ph_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ph_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ph_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ph_n INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE lecturas ADD COLUMN ec_us_cm REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ec_us_cm_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ec_us_cm_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ec_us_cm_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN ec_us_cm_n INTEGER NOT NULL DEFAULT 0;
      -- La franja deseada de cada una en la fase de ese perfil (src/lib/franja-agua.ts): solo avisa.
      -- NULL (todos los que había): sin franja.
      ALTER TABLE perfiles ADD COLUMN ph_minimo REAL;
      ALTER TABLE perfiles ADD COLUMN ph_maximo REAL;
      ALTER TABLE perfiles ADD COLUMN ec_minima_us_cm REAL;
      ALTER TABLE perfiles ADD COLUMN ec_maxima_us_cm REAL;
      -- Calibrar cada sonda es un mantenimiento más, con su recordatorio. La última calibración
      -- hecha desde el panel sale de sus eventos.
      CREATE INDEX eventos_calibracion_agua ON eventos (estacion_id, ts) WHERE tipo = 'calibracion_agua';
      -- SQLite no cambia un CHECK: mantenimientos se rehace con las mismas columnas y los dos tipos
      -- nuevos (nada la referencia), y en tareas se cambia solo la columna.
      CREATE TABLE mantenimientos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL CHECK (tipo IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'limpieza')),
        -- Segundos Unix en que se hizo.
        fecha INTEGER NOT NULL,
        nota TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO mantenimientos_nueva (id, estacion_id, tipo, fecha, nota)
        SELECT id, estacion_id, tipo, fecha, nota FROM mantenimientos;
      DROP TABLE mantenimientos;
      ALTER TABLE mantenimientos_nueva RENAME TO mantenimientos;
      CREATE INDEX mantenimientos_estacion ON mantenimientos (estacion_id, tipo, fecha DESC);
      DROP INDEX tareas_mantenimiento;
      ALTER TABLE tareas RENAME COLUMN mantenimiento TO mantenimiento_antes;
      ALTER TABLE tareas ADD COLUMN mantenimiento TEXT
        CHECK (mantenimiento IS NULL OR mantenimiento IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'limpieza'));
      UPDATE tareas SET mantenimiento = mantenimiento_antes WHERE mantenimiento_antes IS NOT NULL;
      ALTER TABLE tareas DROP COLUMN mantenimiento_antes;
      CREATE INDEX tareas_mantenimiento ON tareas (estacion_id, mantenimiento) WHERE mantenimiento IS NOT NULL;
    `,
  },
  {
    id: 66,
    nombre: "cámara de cada estación, capturas y timelapses",
    sql: `
      -- La cámara de una estación (src/lib/camara.ts): la dirección que da su foto. NULL, sin
      -- cámara. Y su captura automática: cada cuántos minutos (NULL, apagada), a qué hora es la
      -- primera del día y a qué hora deja de hacerlas (NULL, todo el día), en minutos del día.
      ALTER TABLE estaciones ADD COLUMN camara_url TEXT;
      ALTER TABLE estaciones ADD COLUMN camara_periodo_min INTEGER;
      ALTER TABLE estaciones ADD COLUMN camara_desde_min INTEGER NOT NULL DEFAULT 720;
      ALTER TABLE estaciones ADD COLUMN camara_hasta_min INTEGER;
      -- Las fotos que hace sola (src/lib/capturas.ts). La imagen va en un archivo, no aquí:
      -- <carpeta de la base>/camara/<estación>/<ts>.jpg. \`ts\`, el instante que tocaba (s Unix).
      -- De qué cultivo son lo dicen sus estancias.
      CREATE TABLE capturas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        ancho INTEGER NOT NULL,
        alto INTEGER NOT NULL,
        bytes INTEGER NOT NULL,
        UNIQUE (estacion_id, ts)
      );
      -- Los vídeos de un cultivo (src/lib/timelapse.ts), también en archivos:
      -- <carpeta de la base>/camara/timelapses/<id>.mp4. \`alto\`, el pedido, en píxeles.
      CREATE TABLE timelapses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        creado_en INTEGER NOT NULL,
        estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'haciendo', 'listo', 'error')),
        fps INTEGER NOT NULL,
        alto INTEGER NOT NULL,
        fotos INTEGER NOT NULL DEFAULT 0,
        bytes INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );
      CREATE INDEX timelapses_cultivo ON timelapses (cultivo_id, id);
    `,
  },
  {
    id: 67,
    nombre: "errores de la propia web, para el registro de errores",
    sql: `
      -- Lo que falla dentro de la web (src/lib/errores-web.ts), que antes solo salía en el
      -- registro del proceso. Uno repetido es la misma fila: \`clave\` es su origen y su
      -- mensaje sin cifras. \`primera\` y \`ultima\`, segundos Unix.
      CREATE TABLE errores_web (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        clave TEXT NOT NULL UNIQUE,
        origen TEXT NOT NULL,
        mensaje TEXT NOT NULL,
        pila TEXT,
        primera INTEGER NOT NULL,
        ultima INTEGER NOT NULL,
        veces INTEGER NOT NULL DEFAULT 1
      );
    `,
  },
  {
    id: 68,
    nombre: "brillo de cada tipo de luz en los perfiles",
    sql: `
      -- El brillo de las luces azul, roja, cálida y fría que un perfil pone en la caja que las lleve
      -- (src/lib/luces-perfil.ts), en JSON. NULL (todos los que había): no las distingue.
      ALTER TABLE perfiles ADD COLUMN luces TEXT;
    `,
  },
  {
    id: 69,
    nombre: "luz que se enciende para la foto de la cámara",
    sql: `
      -- La luz que la web enciende mientras la cámara hace una foto (src/lib/foto-con-luz.ts): su id
      -- (NULL, ninguna) y su brillo. \`camara_luz_fallo\`, por qué no se pudo encender la última vez:
      -- mientras no sea NULL, ya se ha avisado y no se repite.
      ALTER TABLE estaciones ADD COLUMN camara_luz TEXT;
      ALTER TABLE estaciones ADD COLUMN camara_luz_brillo_pct INTEGER NOT NULL DEFAULT 100;
      ALTER TABLE estaciones ADD COLUMN camara_luz_fallo TEXT;
    `,
  },
  {
    id: 70,
    nombre: "medidas del cultivo en el diario",
    // Rehace anotaciones, a la que apuntan fotos y anotacion_etiquetas.
    sinClavesForaneas: true,
    sql: `
      -- SQLite no cambia un CHECK: se rehace anotaciones, con los mismos ids, para admitir el tipo
      -- 'medida' (altura, hojas, diámetro, peso u otra: src/lib/medidas-cultivo.ts) y sus columnas:
      -- qué se mide, cuánto, en qué unidad (NULL si no lleva) y de qué ejemplar (NULL si no se dice).
      CREATE TABLE anotaciones_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('nota', 'fase', 'cosecha', 'incidencia', 'medida')),
        texto TEXT NOT NULL DEFAULT '',
        peso_g REAL CHECK (peso_g IS NULL OR peso_g > 0),
        oleada INTEGER CHECK (oleada IS NULL OR oleada >= 1),
        borrada_en INTEGER,
        cantidad REAL CHECK (cantidad IS NULL OR cantidad > 0),
        unidad TEXT CHECK (unidad IS NULL OR unidad IN ('unidades', 'manojos', 'bandejas')),
        medida TEXT,
        valor REAL CHECK (valor IS NULL OR valor >= 0),
        unidad_medida TEXT,
        ejemplar TEXT,
        CHECK ((unidad IS NULL) = (cantidad IS NULL)),
        CHECK ((tipo = 'medida') = (medida IS NOT NULL)),
        CHECK ((tipo = 'medida') = (valor IS NOT NULL)),
        CHECK (tipo = 'medida' OR (unidad_medida IS NULL AND ejemplar IS NULL))
      );
      INSERT INTO anotaciones_nueva (id, cultivo_id, ts, tipo, texto, peso_g, oleada, borrada_en, cantidad, unidad)
        SELECT id, cultivo_id, ts, tipo, texto, peso_g, oleada, borrada_en, cantidad, unidad FROM anotaciones;
      -- El contador de ids sigue donde iba: el de una anotación purgada no se vuelve a dar.
      DELETE FROM sqlite_sequence WHERE name = 'anotaciones_nueva';
      INSERT INTO sqlite_sequence (name, seq) SELECT 'anotaciones_nueva', seq FROM sqlite_sequence WHERE name = 'anotaciones';
      DROP TABLE anotaciones;
      ALTER TABLE anotaciones_nueva RENAME TO anotaciones;
      -- Los índices se van con la tabla: los mismos que tenía, y el de las medidas.
      CREATE INDEX anotaciones_cultivo_ts ON anotaciones (cultivo_id, ts DESC, id DESC);
      CREATE INDEX anotaciones_borradas ON anotaciones (borrada_en) WHERE borrada_en IS NOT NULL;
      CREATE INDEX anotaciones_ts ON anotaciones (ts);
      CREATE INDEX anotaciones_cosecha ON anotaciones (cultivo_id, borrada_en) WHERE tipo = 'cosecha';
      CREATE INDEX anotaciones_medida ON anotaciones (cultivo_id, ts) WHERE tipo = 'medida';
    `,
  },
  {
    id: 71,
    nombre: "rango ideal y límite crítico de cada fase de una especie",
    sql: `
      -- Los límites de una especie propia en cada fase (src/lib/limites-especie.ts). La temperatura
      -- y la humedad que ya había (t_min, t_max, hr_min, hr_max) pasan a ser su rango ideal sin
      -- tocarlas; se añaden la temperatura ideal de noche, el VPD (kPa) y el CO₂ (ppm) ideales y,
      -- por magnitud, el límite crítico mínimo y máximo y los minutos que aguanta fuera de él.
      -- Todo NULL en lo que había: no se sabe. \`fuente\`, de dónde salen las cifras.
      ALTER TABLE especie_fases ADD COLUMN t_noche_min REAL;
      ALTER TABLE especie_fases ADD COLUMN t_noche_max REAL;
      ALTER TABLE especie_fases ADD COLUMN vpd_min REAL;
      ALTER TABLE especie_fases ADD COLUMN vpd_max REAL;
      ALTER TABLE especie_fases ADD COLUMN co2_min REAL;
      ALTER TABLE especie_fases ADD COLUMN co2_max REAL;
      ALTER TABLE especie_fases ADD COLUMN t_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN t_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN t_aguante_min INTEGER;
      ALTER TABLE especie_fases ADD COLUMN hr_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN hr_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN hr_aguante_min INTEGER;
      ALTER TABLE especie_fases ADD COLUMN vpd_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN vpd_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN vpd_aguante_min INTEGER;
      ALTER TABLE especie_fases ADD COLUMN co2_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN co2_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN co2_aguante_min INTEGER;
      ALTER TABLE especie_fases ADD COLUMN fuente TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    id: 72,
    nombre: "salidas por fecha y fases fuera de la caja en las recetas",
    sql: `
      -- SQLite no cambia un CHECK: se rehace receta_transiciones, con los mismos ids, para admitir
      -- la condición 'fecha' (src/lib/recetas.ts): se sigue al llegar un día y un mes del año
      -- (fecha_dia y fecha_mes, NULL en las demás). Nadie apunta a esta tabla.
      CREATE TABLE receta_transiciones_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receta_id INTEGER NOT NULL REFERENCES recetas(id) ON DELETE CASCADE,
        desde INTEGER NOT NULL,
        orden INTEGER NOT NULL,
        a INTEGER NOT NULL,
        condicion TEXT NOT NULL CHECK (condicion IN ('dias', 'manual', 'hito', 'fecha')),
        hito_tipo TEXT CHECK (hito_tipo IS NULL OR hito_tipo IN ('cosecha', 'nota', 'incidencia')),
        hito_marca TEXT,
        max_vueltas INTEGER CHECK (max_vueltas IS NULL OR max_vueltas BETWEEN 1 AND 20),
        nombre TEXT NOT NULL DEFAULT '',
        fecha_dia INTEGER CHECK (fecha_dia IS NULL OR fecha_dia BETWEEN 1 AND 31),
        fecha_mes INTEGER CHECK (fecha_mes IS NULL OR fecha_mes BETWEEN 1 AND 12),
        UNIQUE (receta_id, desde, orden),
        CHECK ((condicion = 'fecha') = (fecha_dia IS NOT NULL)),
        CHECK ((fecha_dia IS NULL) = (fecha_mes IS NULL))
      );
      INSERT INTO receta_transiciones_nueva (id, receta_id, desde, orden, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre)
        SELECT id, receta_id, desde, orden, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre FROM receta_transiciones;
      DELETE FROM sqlite_sequence WHERE name = 'receta_transiciones_nueva';
      INSERT INTO sqlite_sequence (name, seq) SELECT 'receta_transiciones_nueva', seq FROM sqlite_sequence WHERE name = 'receta_transiciones';
      DROP TABLE receta_transiciones;
      ALTER TABLE receta_transiciones_nueva RENAME TO receta_transiciones;
      -- Una fase que se pasa fuera de la caja (un reposo en una ventana fría o en la nevera): 1.
      -- El cambio de fase programado lo copia, como el nombre y los días de la fase.
      ALTER TABLE receta_fases ADD COLUMN fuera INTEGER NOT NULL DEFAULT 0 CHECK (fuera IN (0, 1));
      ALTER TABLE programaciones ADD COLUMN fuera INTEGER NOT NULL DEFAULT 0 CHECK (fuera IN (0, 1));
      -- Desde cuándo (segundos Unix) está un cultivo en curso fuera de su caja; NULL = dentro.
      -- Mientras está fuera no tiene estancia abierta (src/lib/cultivos.ts) ni manda en la caja.
      ALTER TABLE cultivos ADD COLUMN fuera_desde INTEGER;
    `,
  },
  {
    id: 73,
    nombre: "perfiles que regulan la humedad por VPD",
    sql: `
      -- El VPD objetivo (kPa) de un perfil que regula la humedad por VPD (capacidad humedad_vpd del
      -- firmware 0.47.0), de día y en su variante de noche. NULL: por humedad relativa, como todos
      -- los que ya había. La humedad objetivo del perfil se queda: es la que pone en una caja cuyo
      -- firmware no regula por VPD.
      ALTER TABLE perfiles ADD COLUMN hr_vpd_kpa REAL;
      ALTER TABLE perfiles ADD COLUMN noche_hr_vpd_kpa REAL;
    `,
  },
  {
    id: 74,
    nombre: "aclimatación: pasar de un perfil a otro poco a poco",
    sql: `
      -- Una fase de receta, y un cambio de fase programado (también a mano), pueden pedir que su
      -- perfil se ponga poco a poco (src/lib/aclimatacion.ts): en aclimatar_dias días (0, de
      -- golpe, como siempre) y con un paso cada aclimatar_cada_h horas.
      ALTER TABLE receta_fases ADD COLUMN aclimatar_dias INTEGER NOT NULL DEFAULT 0 CHECK (aclimatar_dias BETWEEN 0 AND 21);
      ALTER TABLE receta_fases ADD COLUMN aclimatar_cada_h INTEGER NOT NULL DEFAULT 24 CHECK (aclimatar_cada_h IN (24, 12, 8, 6, 4));
      ALTER TABLE programaciones ADD COLUMN aclimatar_dias INTEGER NOT NULL DEFAULT 0 CHECK (aclimatar_dias BETWEEN 0 AND 21);
      ALTER TABLE programaciones ADD COLUMN aclimatar_cada_h INTEGER NOT NULL DEFAULT 24 CHECK (aclimatar_cada_h IN (24, 12, 8, 6, 4));
      -- La aclimatación de cada caja. La abre el planificador al aplicar el cambio de fase y cada
      -- vuelta compara el paso que toca con el puesto (por estado, no por evento). origen es lo que
      -- tenía la caja al empezar, en JSON: de ahí parte cada valor. paso es el último puesto y
      -- clave, ese paso con el tramo de día o de noche en que se puso; clave_manual, aquel en que
      -- alguien cambió las consignas a mano (no se pisan hasta el siguiente), y clave_fallo, el que
      -- la estación no admitió. saltada_en: la persona pidió ir ya al final. Las que acaban se
      -- quedan, con su fin: son las que enseña el calendario.
      CREATE TABLE aclimataciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        perfil TEXT NOT NULL,
        perfil_nombre TEXT NOT NULL,
        origen TEXT NOT NULL,
        origen_nombre TEXT NOT NULL DEFAULT '',
        inicio INTEGER NOT NULL,
        dias INTEGER NOT NULL CHECK (dias BETWEEN 1 AND 21),
        cada_h INTEGER NOT NULL CHECK (cada_h IN (24, 12, 8, 6, 4)),
        estado TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'terminada', 'parada')),
        paso INTEGER NOT NULL DEFAULT 0,
        clave TEXT,
        clave_manual TEXT,
        clave_fallo TEXT,
        fallo TEXT,
        saltada_en INTEGER,
        fin INTEGER,
        fin_motivo TEXT NOT NULL DEFAULT '',
        actualizada_en INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX aclimataciones_activa ON aclimataciones (estacion_id) WHERE estado = 'activa';
      CREATE INDEX aclimataciones_cultivo ON aclimataciones (cultivo_id, inicio);
    `,
  },
  {
    id: 75,
    nombre: "luz diaria (DLI): lo que da cada lámpara y lo que pide cada fase",
    sql: `
      -- Lo que la persona dice de cada luz de una caja (src/lib/dli.ts), para pasar de lux o de horas
      -- encendida a la luz que aprovecha la planta: lo medido con un medidor PAR (a esos lux, esos
      -- µmol·m⁻²·s⁻¹), el tipo de lámpara con un factor publicado y su PPFD al 100 % de brillo.
      -- NULL: no se sabe. Sin fila, no se estima nada con ella.
      CREATE TABLE luz_lamparas (
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        salida TEXT NOT NULL CHECK (length(salida) BETWEEN 1 AND 32),
        medida_lux REAL CHECK (medida_lux IS NULL OR medida_lux > 0),
        medida_ppfd REAL CHECK (medida_ppfd IS NULL OR medida_ppfd > 0),
        tipo TEXT,
        ppfd_100 REAL CHECK (ppfd_100 IS NULL OR ppfd_100 > 0),
        PRIMARY KEY (estacion_id, salida),
        CHECK ((medida_lux IS NULL) = (medida_ppfd IS NULL))
      );
      -- El rango de luz diaria (mol·m⁻²·día⁻¹) y de horas de luz de cada fase de una especie propia.
      ALTER TABLE especie_fases ADD COLUMN dli_min REAL;
      ALTER TABLE especie_fases ADD COLUMN dli_max REAL;
      ALTER TABLE especie_fases ADD COLUMN horas_luz_min REAL;
      ALTER TABLE especie_fases ADD COLUMN horas_luz_max REAL;
    `,
  },
  {
    id: 76,
    nombre: "segundo sensor de clima y contraste del sensor de humedad",
    sql: `
      -- Lo que mide el segundo sensor de temperatura y humedad (sensores.clima_2, capacidad clima_2
      -- del firmware 0.48.0), ya con su corrección, y su resumen por hora. NULL: la caja no lo
      -- lleva o no respondía. Solo informa: lo que regula sigue en temperatura_c y humedad_pct.
      ALTER TABLE lecturas ADD COLUMN temperatura_2_c REAL;
      ALTER TABLE lecturas ADD COLUMN humedad_2_pct REAL;
      ALTER TABLE lecturas_hora ADD COLUMN temperatura_2_c_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN temperatura_2_c_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN temperatura_2_c_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN temperatura_2_c_n INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE lecturas_hora ADD COLUMN humedad_2_pct_media REAL;
      ALTER TABLE lecturas_hora ADD COLUMN humedad_2_pct_min REAL;
      ALTER TABLE lecturas_hora ADD COLUMN humedad_2_pct_max REAL;
      ALTER TABLE lecturas_hora ADD COLUMN humedad_2_pct_n INTEGER NOT NULL DEFAULT 0;
      -- Contrastar el sensor de humedad (la prueba de la sal) es un mantenimiento más, con su
      -- recordatorio, lleve la caja segundo sensor o no. SQLite no cambia un CHECK: como en la 65,
      -- mantenimientos se rehace con las mismas columnas (nada la referencia) y en tareas se
      -- cambia solo la columna.
      CREATE TABLE mantenimientos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL CHECK (tipo IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'contraste_humedad', 'limpieza')),
        -- Segundos Unix en que se hizo.
        fecha INTEGER NOT NULL,
        nota TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO mantenimientos_nueva (id, estacion_id, tipo, fecha, nota)
        SELECT id, estacion_id, tipo, fecha, nota FROM mantenimientos;
      DROP TABLE mantenimientos;
      ALTER TABLE mantenimientos_nueva RENAME TO mantenimientos;
      CREATE INDEX mantenimientos_estacion ON mantenimientos (estacion_id, tipo, fecha DESC);
      DROP INDEX tareas_mantenimiento;
      ALTER TABLE tareas RENAME COLUMN mantenimiento TO mantenimiento_antes;
      ALTER TABLE tareas ADD COLUMN mantenimiento TEXT
        CHECK (mantenimiento IS NULL OR mantenimiento IN ('deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'contraste_humedad', 'limpieza'));
      UPDATE tareas SET mantenimiento = mantenimiento_antes WHERE mantenimiento_antes IS NOT NULL;
      ALTER TABLE tareas DROP COLUMN mantenimiento_antes;
      CREATE INDEX tareas_mantenimiento ON tareas (estacion_id, mantenimiento) WHERE mantenimiento IS NOT NULL;
    `,
  },
  {
    id: 77,
    nombre: "ph y conductividad del agua por fase de especie",
    sql: `
      -- Lo que cada fase de una especie propia pide del agua (src/lib/limites-especie.ts): el pH y
      -- la conductividad (µS/cm) ideales, lo que la daña y los minutos que aguanta fuera. NULL: no
      -- se sabe, que es lo que vale para todas las fases que ya había. Solo avisa: nada corrige el agua.
      ALTER TABLE especie_fases ADD COLUMN ph_min REAL;
      ALTER TABLE especie_fases ADD COLUMN ph_max REAL;
      ALTER TABLE especie_fases ADD COLUMN ec_min REAL;
      ALTER TABLE especie_fases ADD COLUMN ec_max REAL;
      ALTER TABLE especie_fases ADD COLUMN ph_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN ph_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN ph_aguante_min INTEGER;
      ALTER TABLE especie_fases ADD COLUMN ec_crit_min REAL;
      ALTER TABLE especie_fases ADD COLUMN ec_crit_max REAL;
      ALTER TABLE especie_fases ADD COLUMN ec_aguante_min INTEGER;
    `,
  },
  {
    id: 78,
    nombre: "limpieza del depósito de la niebla y agua de pocas sales",
    sql: `
      -- Vaciar y limpiar el depósito de la niebla es un mantenimiento más, por días. SQLite no
      -- cambia un CHECK: como en la 65 y la 76, mantenimientos se rehace con las mismas columnas
      -- (nada la referencia) y en tareas se cambia solo la columna.
      CREATE TABLE mantenimientos_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL CHECK (tipo IN ('deposito', 'limpieza_deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'contraste_humedad', 'limpieza')),
        -- Segundos Unix en que se hizo.
        fecha INTEGER NOT NULL,
        nota TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO mantenimientos_nueva (id, estacion_id, tipo, fecha, nota)
        SELECT id, estacion_id, tipo, fecha, nota FROM mantenimientos;
      DROP TABLE mantenimientos;
      ALTER TABLE mantenimientos_nueva RENAME TO mantenimientos;
      CREATE INDEX mantenimientos_estacion ON mantenimientos (estacion_id, tipo, fecha DESC);
      DROP INDEX tareas_mantenimiento;
      ALTER TABLE tareas RENAME COLUMN mantenimiento TO mantenimiento_antes;
      ALTER TABLE tareas ADD COLUMN mantenimiento TEXT
        CHECK (mantenimiento IS NULL OR mantenimiento IN ('deposito', 'limpieza_deposito', 'filtro', 'discos', 'calibracion_co2', 'calibracion_ph', 'calibracion_ec', 'contraste_humedad', 'limpieza'));
      UPDATE tareas SET mantenimiento = mantenimiento_antes WHERE mantenimiento_antes IS NOT NULL;
      ALTER TABLE tareas DROP COLUMN mantenimiento_antes;
      CREATE INDEX tareas_mantenimiento ON tareas (estacion_id, mantenimiento) WHERE mantenimiento IS NOT NULL;
      -- «Agua de pocas sales (destilada, de ósmosis o de lluvia)»: lo declara la persona en cada
      -- caja. 0 es «no se sabe», lo de fábrica; la web no lo mide.
      ALTER TABLE estaciones ADD COLUMN agua_pocas_sales INTEGER NOT NULL DEFAULT 0;
      -- Y la especie propia que la pide (las de serie lo dicen en src/lib/especies.ts).
      ALTER TABLE especies ADD COLUMN agua_pocas_sales INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    id: 79,
    nombre: "brillo de la luz común en los perfiles",
    sql: `
      -- El brillo (%) que un perfil propio pone a la luz común de la caja (src/lib/brillo-luz.ts,
      -- luz.brillo_pct de la placa). NULL: no lo toca, como todos los que ya había.
      ALTER TABLE perfiles ADD COLUMN luz_brillo_pct INTEGER CHECK (luz_brillo_pct IS NULL OR luz_brillo_pct BETWEEN 5 AND 100);
    `,
  },
  {
    id: 80,
    nombre: "aclimatación de consignas sueltas, sin cultivo ni perfil",
    sql: `
      -- «Aplicar poco a poco» desde el formulario de consignas de una estación: sin cultivo
      -- (cultivo_id NULL) y con las consignas a las que va en destino, en JSON (las que se
      -- escribieron, con las luces del perfil que se hubiera cargado). Con cultivo, destino es NULL
      -- y va al perfil, como hasta ahora. SQLite no quita un NOT NULL: se rehace la tabla con las
      -- mismas filas (nada la referencia).
      CREATE TABLE aclimataciones_nueva (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estacion_id INTEGER NOT NULL REFERENCES estaciones(id) ON DELETE CASCADE,
        cultivo_id INTEGER REFERENCES cultivos(id) ON DELETE CASCADE,
        perfil TEXT NOT NULL,
        perfil_nombre TEXT NOT NULL,
        destino TEXT,
        origen TEXT NOT NULL,
        origen_nombre TEXT NOT NULL DEFAULT '',
        inicio INTEGER NOT NULL,
        dias INTEGER NOT NULL CHECK (dias BETWEEN 1 AND 21),
        cada_h INTEGER NOT NULL CHECK (cada_h IN (24, 12, 8, 6, 4)),
        estado TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'terminada', 'parada')),
        paso INTEGER NOT NULL DEFAULT 0,
        clave TEXT,
        clave_manual TEXT,
        clave_fallo TEXT,
        fallo TEXT,
        saltada_en INTEGER,
        fin INTEGER,
        fin_motivo TEXT NOT NULL DEFAULT '',
        actualizada_en INTEGER NOT NULL,
        CHECK ((cultivo_id IS NULL) = (destino IS NOT NULL))
      );
      INSERT INTO aclimataciones_nueva (id, estacion_id, cultivo_id, perfil, perfil_nombre, origen, origen_nombre, inicio, dias, cada_h, estado, paso, clave, clave_manual, clave_fallo, fallo, saltada_en, fin, fin_motivo, actualizada_en)
        SELECT id, estacion_id, cultivo_id, perfil, perfil_nombre, origen, origen_nombre, inicio, dias, cada_h, estado, paso, clave, clave_manual, clave_fallo, fallo, saltada_en, fin, fin_motivo, actualizada_en FROM aclimataciones;
      DROP TABLE aclimataciones;
      ALTER TABLE aclimataciones_nueva RENAME TO aclimataciones;
      CREATE UNIQUE INDEX aclimataciones_activa ON aclimataciones (estacion_id) WHERE estado = 'activa';
      CREATE INDEX aclimataciones_cultivo ON aclimataciones (cultivo_id, inicio);
    `,
  },
  {
    id: 81,
    nombre: "tramos de más en los perfiles",
    sql: `
      -- Los tramos de más del ciclo de un perfil propio, además del día y la noche (src/lib/tramos.ts):
      -- el JSON de la lista, cada uno con su desde_min y sus consignas. NULL: solo día y noche, como
      -- todos los que ya había.
      ALTER TABLE perfiles ADD COLUMN noche_tramos TEXT;
    `,
  },
  {
    id: 82,
    nombre: "el tramo del ciclo de una caja puede ser uno de más",
    sql: `
      -- ciclos.tramo solo admitía 'dia' y 'noche' (migración 35). Con los tramos de más del ciclo
      -- (src/lib/tramos.ts) puede ser también el id de uno de ellos, «t» y su minuto de inicio
      -- ('t720' es el de las 12:00). SQLite no deja cambiar un CHECK: se rehace la tabla, con las
      -- mismas columnas y claves, y se copian sus filas.
      CREATE TABLE ciclos_nueva (
        estacion_id INTEGER PRIMARY KEY REFERENCES estaciones(id) ON DELETE CASCADE,
        cultivo_id INTEGER NOT NULL REFERENCES cultivos(id) ON DELETE CASCADE,
        perfil TEXT NOT NULL,
        perfil_nombre TEXT NOT NULL,
        tramo TEXT CHECK (tramo IS NULL OR tramo IN ('dia', 'noche') OR tramo GLOB 't[0-9]*'),
        tramo_inicio INTEGER,
        manual_inicio INTEGER,
        fallo TEXT,
        fallo_inicio INTEGER,
        actualizado_en INTEGER NOT NULL
      );
      INSERT INTO ciclos_nueva (estacion_id, cultivo_id, perfil, perfil_nombre, tramo, tramo_inicio, manual_inicio, fallo, fallo_inicio, actualizado_en)
        SELECT estacion_id, cultivo_id, perfil, perfil_nombre, tramo, tramo_inicio, manual_inicio, fallo, fallo_inicio, actualizado_en FROM ciclos;
      DROP TABLE ciclos;
      ALTER TABLE ciclos_nueva RENAME TO ciclos;
    `,
  },
];

/**
 * Abre la conexión como la quiere la web: espera hasta 5 s si otra tiene el candado, modo
 * WAL y claves foráneas. Pasar una base nueva a WAL pide un candado exclusivo que SQLite no
 * siempre espera con `busy_timeout` (si otro proceso la está abriendo a la vez responde
 * «database is locked» al momento), así que ese paso se reintenta aquí durante unos segundos.
 */
export function prepararConexion(db: DatabaseSync): void {
  db.exec("PRAGMA busy_timeout = 5000;");
  const limite = Date.now() + 15_000;
  for (;;) {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
      break;
    } catch (e) {
      if (!/locked|busy/i.test((e as Error).message) || Date.now() > limite) throw e;
      // Espera corta y síncrona: esto pasa al arrancar, antes de atender nada.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 + Math.floor(Math.random() * 50));
    }
  }
  db.exec("PRAGMA foreign_keys = ON;");
}

export function aplicarMigraciones(db: DatabaseSync, migraciones: Migracion[] = MIGRACIONES): number[] {
  // Con varios procesos abriendo la misma base a la vez (la web y un script, o los workers
  // de vitest), uno espera al otro en vez de fallar al instante con SQLITE_BUSY.
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS migraciones (
      id INTEGER PRIMARY KEY,
      nombre TEXT NOT NULL,
      aplicada_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  const yaAplicada = db.prepare("SELECT 1 FROM migraciones WHERE id = ?");
  const aplicadas: number[] = [];
  for (const m of [...migraciones].sort((a, b) => a.id - b.id)) {
    if (yaAplicada.get(m.id)) continue;
    const conClaves = m.sinClavesForaneas ? Boolean((db.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys) : false;
    if (m.sinClavesForaneas) db.exec("PRAGMA foreign_keys = OFF;");
    try {
      aplicarUna(db, m, yaAplicada, aplicadas);
    } finally {
      if (conClaves) db.exec("PRAGMA foreign_keys = ON;");
    }
  }
  return aplicadas;
}

function aplicarUna(
  db: DatabaseSync,
  m: Migracion,
  yaAplicada: ReturnType<DatabaseSync["prepare"]>,
  aplicadas: number[],
): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    // Se vuelve a mirar con el candado de escritura ya tomado: otro proceso ha podido
    // aplicarla entre la consulta de arriba y el BEGIN (y entonces su CREATE TABLE o su
    // ALTER TABLE fallarían aquí con «already exists» o «duplicate column name»).
    if (yaAplicada.get(m.id)) {
      db.exec("COMMIT");
      return;
    }
    // Solo cuentan las claves que rompa esta migración, no las que ya hubiera rotas.
    const rotas = () => (m.sinClavesForaneas ? db.prepare("PRAGMA foreign_key_check").all().length : 0);
    const antes = rotas();
    db.exec(m.sql);
    if (rotas() > antes) throw new Error("deja claves foráneas rotas");
    db.prepare("INSERT INTO migraciones (id, nombre) VALUES (?, ?)").run(m.id, m.nombre);
    db.exec("COMMIT");
    aplicadas.push(m.id);
  } catch (e) {
    // Todo o nada: ni tablas a medias ni el número apuntado. Si SQLite ya deshizo la
    // transacción por su cuenta, el ROLLBACK falla y lo que importa es el error original.
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ya no había transacción */
    }
    throw new Error(`Falló la migración ${m.id} (${m.nombre}): ${(e as Error).message}`);
  }
}
