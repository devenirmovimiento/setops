// Lógica del actualizador de setops, sin dependencias y sin efectos propios: todo lo que
// toca el mundo (docker, el .env, el estado guardado, la salud de la web, el reloj) llega
// inyectado en `deps`. servidor.mjs pone las piezas de verdad; los tests
// (web/tests/actualizador.test.ts), unas falsas.
//
// Hace tres cosas y ninguna más:
//   GET  /estado      versión actual y anterior, y cómo acabó la última operación.
//   POST /actualizar  {version, copia}: a una versión MAYOR que la instalada.
//   POST /volver      {restaurar}: a la versión anterior apuntada, restaurando o no la copia.
// De la petición solo acepta un número de versión, un nombre de copia con patrón fijo y un
// sí o no. La imagen, el servicio y la carpeta del proyecto salen de su configuración.

/** Versión exacta X.Y.Z. */
export const PATRON_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
/** Copia que hace la web antes de actualizar (src/lib/actualizacion-web.ts). */
export const PATRON_COPIA = /^setops-antes-de-\d{1,4}\.\d{1,4}\.\d{1,4}-\d{8}-\d{6}\.db$/;
/** Largo mínimo del token. */
export const TOKEN_MINIMO = 32;
/** Fallos de token seguidos antes de bloquear. */
export const FALLOS_ANTES_DE_BLOQUEAR = 5;
export const BLOQUEO_MS = 60_000;
/** Lo que se espera a que la web nueva conteste sana. */
export const ESPERA_SALUD_MS = 240_000;
export const INTERVALO_SALUD_MS = 5_000;
/** Largo máximo del cuerpo de una petición. */
export const CUERPO_MAXIMO = 4096;

export function validarVersion(v) {
  return typeof v === "string" && PATRON_VERSION.test(v);
}

/** Negativo si a < b, positivo si a > b, 0 si iguales; null si alguna no vale. */
export function compararVersiones(a, b) {
  if (!validarVersion(a) || !validarVersion(b)) return null;
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Las variables de un .env (`CLAVE=valor`, comentarios fuera, comillas simples o dobles quitadas). */
export function leerEnv(texto) {
  const salida = {};
  for (const linea of String(texto).split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(linea);
    if (!m) continue;
    let v = m[2];
    if (/^".*"$/.test(v) || /^'.*'$/.test(v)) v = v.slice(1, -1);
    salida[m[1]] = v;
  }
  return salida;
}

/**
 * El .env con `cambios` aplicados: cambia la línea de cada variable donde esté (respetando
 * el resto del archivo, comentarios incluidos) y añade al final las que no estaban. Los
 * valores solo pueden ser versiones o vacíos: nada que necesite comillas.
 */
export function reescribirEnv(texto, cambios) {
  for (const [clave, valor] of Object.entries(cambios)) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(clave)) throw new Error(`variable no válida: ${clave}`);
    if (valor !== "" && !validarVersion(valor)) throw new Error(`valor no válido para ${clave}`);
  }
  const pendientes = new Map(Object.entries(cambios));
  const lineas = String(texto).split("\n");
  const salida = lineas.map((linea) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(linea);
    if (!m || !pendientes.has(m[1])) return linea;
    const valor = pendientes.get(m[1]);
    pendientes.delete(m[1]);
    return `${m[1]}=${valor}`;
  });
  if (pendientes.size > 0) {
    if (salida.length > 0 && salida[salida.length - 1] === "") salida.pop();
    for (const [clave, valor] of pendientes) salida.push(`${clave}=${valor}`);
    salida.push("");
  }
  return salida.join("\n");
}

/** Configuración desde las variables de entorno del contenedor. Lanza si falta algo o el token es corto. */
export function leerConfig(env) {
  const token = env.SETOPS_ACTUALIZADOR_TOKEN ?? "";
  if (token.length < TOKEN_MINIMO) {
    throw new Error(`SETOPS_ACTUALIZADOR_TOKEN tiene que tener al menos ${TOKEN_MINIMO} caracteres (instalar.sh genera uno).`);
  }
  const directorio = (env.SETOPS_PROYECTO_DIR ?? "").trim();
  if (!directorio.startsWith("/")) throw new Error("SETOPS_PROYECTO_DIR tiene que ser la ruta absoluta de la carpeta de la instalación.");
  const servicio = env.SETOPS_SERVICIO?.trim() || "web";
  const nombre = /^[a-z0-9][a-z0-9_-]*$/;
  if (!nombre.test(servicio)) throw new Error("SETOPS_SERVICIO no es un nombre de servicio válido.");
  const servicioActualizador = env.SETOPS_SERVICIO_ACTUALIZADOR?.trim() || "actualizador";
  if (!nombre.test(servicioActualizador)) throw new Error("SETOPS_SERVICIO_ACTUALIZADOR no es un nombre de servicio válido.");
  const imagen = env.SETOPS_IMAGEN?.trim() || "ghcr.io/devenirmovimiento/setops-web";
  const imagenActualizador = env.SETOPS_IMAGEN_ACTUALIZADOR?.trim() || "ghcr.io/devenirmovimiento/setops-actualizador";
  const imagenValida = /^[a-z0-9][a-z0-9._/:-]*[a-z0-9]$/;
  if (!imagenValida.test(imagen) || !imagenValida.test(imagenActualizador)) throw new Error("SETOPS_IMAGEN no es un nombre de imagen válido.");
  const proyecto = env.SETOPS_COMPOSE_PROYECTO?.trim() || null;
  return {
    token,
    directorio: directorio.replace(/\/+$/, "") || "/",
    archivoCompose: env.SETOPS_COMPOSE_ARCHIVO?.trim() || "docker-compose.yml",
    servicio,
    servicioActualizador,
    imagen,
    imagenActualizador,
    proyecto,
    urlWeb: env.SETOPS_WEB_URL?.trim() || `http://${servicio}:3000`,
    version: env.SETOPS_VERSION_PROPIA?.trim() || "desarrollo",
    esperaSaludMs: Number(env.SETOPS_ESPERA_SALUD_S) > 0 ? Number(env.SETOPS_ESPERA_SALUD_S) * 1000 : ESPERA_SALUD_MS,
  };
}

/**
 * Control del token: comparación en tiempo constante (la hace `deps.compararSecreto`) y,
 * tras 5 fallos seguidos, un minuto sin aceptar nada.
 */
export function crearControlAcceso(token, compararSecreto, ahora) {
  let fallos = 0;
  let bloqueadoHasta = 0;
  return {
    /** "ok", "bloqueado" o "no". */
    comprobar(cabecera) {
      if (ahora() < bloqueadoHasta) return "bloqueado";
      const m = /^Bearer (.+)$/.exec(cabecera ?? "");
      if (m && compararSecreto(m[1], token)) {
        fallos = 0;
        return "ok";
      }
      fallos += 1;
      if (fallos >= FALLOS_ANTES_DE_BLOQUEAR) {
        fallos = 0;
        bloqueadoHasta = ahora() + BLOQUEO_MS;
      }
      return "no";
    },
  };
}

/** Últimas `n` líneas de un texto. */
function ultimas(texto, n = 30) {
  return String(texto ?? "").trimEnd().split("\n").slice(-n).join("\n").slice(-4000);
}

/**
 * El actualizador. `deps`:
 *   docker(args)        → Promise<{codigo, salida}>  (`docker` con esa lista de argumentos, sin intérprete)
 *   leerEnv()           → Promise<string>            (el .env de la instalación)
 *   escribirEnv(texto)  → Promise<void>              (atómico)
 *   leerEstado()        → Promise<object|null>       (lo guardado de la última operación)
 *   guardarEstado(obj)  → Promise<void>
 *   salud()             → Promise<{ok, version}|null> (GET /api/salud de la web)
 *   dormir(ms), ahora()
 *   registrar(mensaje)
 */
export function crearActualizador(config, deps) {
  let enCurso = null;
  let proyecto = config.proyecto;
  const registrar = deps.registrar ?? (() => {});

  async function nombreProyecto() {
    if (proyecto) return proyecto;
    if (deps.proyectoPropio) proyecto = await deps.proyectoPropio();
    if (!proyecto) throw new Error("no sé el nombre del proyecto de Compose (define SETOPS_COMPOSE_PROYECTO)");
    return proyecto;
  }

  async function compose(...args) {
    const p = await nombreProyecto();
    return deps.docker([
      "compose",
      "-p",
      p,
      "--project-directory",
      config.directorio,
      "-f",
      `${config.directorio}/${config.archivoCompose}`,
      ...args,
    ]);
  }

  async function versiones() {
    const env = leerEnv(await deps.leerEnv());
    return {
      actual: validarVersion(env.SETOPS_WEB_VERSION) ? env.SETOPS_WEB_VERSION : null,
      anterior: validarVersion(env.SETOPS_WEB_VERSION_ANTERIOR) ? env.SETOPS_WEB_VERSION_ANTERIOR : null,
    };
  }

  async function guardar(estado) {
    try {
      await deps.guardarEstado(estado);
    } catch (e) {
      registrar(`no se pudo guardar el estado: ${e.message}`);
    }
  }

  /** Espera a que la web conteste `ok` con `version`, hasta `esperaSaludMs`. */
  async function esperarSalud(version) {
    const limite = deps.ahora() + config.esperaSaludMs;
    let ultima = null;
    for (;;) {
      try {
        ultima = await deps.salud();
      } catch {
        ultima = null;
      }
      if (ultima && ultima.ok === true && ultima.version === version) return { ok: true };
      if (deps.ahora() >= limite) break;
      await deps.dormir(INTERVALO_SALUD_MS);
    }
    return {
      ok: false,
      motivo: ultima
        ? ultima.version !== version
          ? `la web contesta con la versión ${ultima.version ?? "?"}, no con la ${version}`
          : "la web contesta, pero dice que no está sana (¿migraciones?)"
        : `la web no ha contestado en ${Math.round(config.esperaSaludMs / 1000)} s`,
    };
  }

  async function restaurar(copia) {
    const r = await compose("run", "--rm", "--no-deps", "-T", "--entrypoint", "setops-restaurar", config.servicio, copia);
    return r.codigo === 0 ? { ok: true } : { ok: false, salida: ultimas(r.salida, 10) };
  }

  async function ejecutarActualizacion({ version, copia, desde, envOriginal, estado }) {
    const fallo = async (motivo, extra = {}) => {
      Object.assign(estado, { estado: "fallo", motivo, terminado: deps.ahora(), ...extra });
      await guardar(estado);
      registrar(`fallo: ${motivo}`);
    };

    const pull = await deps.docker(["pull", `${config.imagen}:${version}`]);
    if (pull.codigo !== 0) {
      return fallo(`no se ha podido bajar la imagen ${config.imagen}:${version}; no se ha cambiado nada`, {
        registro: ultimas(pull.salida, 10),
      });
    }
    const pullActualizador = await deps.docker(["pull", `${config.imagenActualizador}:${version}`]);
    const relevar = pullActualizador.codigo === 0;
    if (!relevar) registrar(`no se pudo bajar ${config.imagenActualizador}:${version}: el actualizador sigue en la suya`);

    const cambios = { SETOPS_WEB_VERSION: version, SETOPS_WEB_VERSION_ANTERIOR: desde };
    if (relevar) cambios.SETOPS_ACTUALIZADOR_VERSION = version;
    try {
      await deps.escribirEnv(reescribirEnv(envOriginal, cambios));
    } catch (e) {
      return fallo(`no se ha podido escribir el .env: ${e.message}; no se ha cambiado nada`);
    }

    const arranque = await compose("up", "-d", "--no-deps", config.servicio);
    const sana = arranque.codigo === 0 ? await esperarSalud(version) : { ok: false, motivo: "docker compose no ha podido arrancar la versión nueva" };
    if (sana.ok) {
      Object.assign(estado, { estado: "actualizada", terminado: deps.ahora() });
      await guardar(estado);
      registrar(`actualizada a ${version}`);
      if (relevar) {
        // Se releva a sí mismo con un contenedor de un solo uso de la imagen nueva.
        const r = await compose("run", "-d", "--rm", "--no-deps", config.servicioActualizador, "relevo");
        if (r.codigo !== 0) registrar(`no se pudo lanzar el relevo: ${ultimas(r.salida, 5)}`);
      }
      return;
    }

    // Vuelta atrás: el .env de antes, parar, restaurar la copia y arrancar la anterior.
    registrar(`la versión ${version} no ha sanado (${sana.motivo}): vuelta a ${desde}`);
    const registro = ultimas((await compose("logs", "--no-color", "--tail", "40", config.servicio)).salida, 30);
    try {
      await deps.escribirEnv(envOriginal);
    } catch (e) {
      return fallo(`la versión ${version} no arrancó y no se ha podido volver a escribir el .env: ${e.message}`, { registro });
    }
    await compose("stop", config.servicio);
    const restaurada = await restaurar(copia);
    await compose("up", "-d", "--no-deps", config.servicio);
    const vuelta = await esperarSalud(desde);
    Object.assign(estado, {
      estado: vuelta.ok ? "revertida" : "fallo",
      motivo: vuelta.ok
        ? sana.motivo
        : `la versión ${version} no arrancó (${sana.motivo}) y la ${desde} tampoco contesta (${vuelta.motivo})`,
      restaurada: restaurada.ok,
      registro: restaurada.ok ? registro : `${registro}\n--- restauración ---\n${restaurada.salida}`,
      terminado: deps.ahora(),
    });
    await guardar(estado);
  }

  async function ejecutarVuelta({ hacia, restaurarCopia, copia, envOriginal, estado }) {
    try {
      await deps.escribirEnv(reescribirEnv(envOriginal, { SETOPS_WEB_VERSION: hacia, SETOPS_WEB_VERSION_ANTERIOR: "" }));
    } catch (e) {
      Object.assign(estado, { estado: "fallo", motivo: `no se ha podido escribir el .env: ${e.message}`, terminado: deps.ahora() });
      return guardar(estado);
    }
    await compose("stop", config.servicio);
    let restaurada = null;
    if (restaurarCopia) restaurada = await restaurar(copia);
    await compose("up", "-d", "--no-deps", config.servicio);
    const sana = await esperarSalud(hacia);
    Object.assign(estado, {
      estado: sana.ok ? "vuelta" : "fallo",
      motivo: sana.ok ? null : sana.motivo,
      restaurada: restaurada ? restaurada.ok : false,
      registro: restaurada && !restaurada.ok ? restaurada.salida : undefined,
      terminado: deps.ahora(),
    });
    await guardar(estado);
  }

  function lanzar(trabajo) {
    enCurso = trabajo()
      .catch((e) => registrar(`error inesperado: ${e.message}`))
      .finally(() => {
        enCurso = null;
      });
    return enCurso;
  }

  return {
    /** Promesa de la operación en marcha (para los tests), o null. */
    get enCurso() {
      return enCurso;
    },

    async estado() {
      const { actual, anterior } = await versiones();
      const ultima = await deps.leerEstado().catch(() => null);
      return {
        version: actual,
        anterior,
        en_curso: enCurso !== null,
        ultima: ultima ?? null,
        actualizador: config.version,
      };
    },

    /** Devuelve {estado HTTP, cuerpo}. Si acepta, la operación sigue en segundo plano (202). */
    async actualizar(peticion) {
      const version = peticion?.version;
      const copia = peticion?.copia;
      if (!validarVersion(version)) return { estado: 400, cuerpo: { error: "version", mensaje: "La versión tiene que ser X.Y.Z." } };
      if (typeof copia !== "string" || !PATRON_COPIA.test(copia)) {
        return { estado: 400, cuerpo: { error: "copia", mensaje: "Falta la copia de antes de actualizar, o su nombre no vale." } };
      }
      if (enCurso) return { estado: 409, cuerpo: { error: "en_curso", mensaje: "Ya hay una operación en marcha." } };
      const envOriginal = await deps.leerEnv();
      const env = leerEnv(envOriginal);
      const desde = env.SETOPS_WEB_VERSION;
      if (!validarVersion(desde)) {
        return { estado: 409, cuerpo: { error: "sin_version", mensaje: "El .env no dice la versión instalada (SETOPS_WEB_VERSION=X.Y.Z)." } };
      }
      if ((compararVersiones(version, desde) ?? 0) <= 0) {
        return { estado: 400, cuerpo: { error: "no_mayor", mensaje: `Solo se actualiza a una versión mayor que la ${desde}.` } };
      }
      const estado = { operacion: "actualizar", estado: "en_curso", version, desde, copia, inicio: deps.ahora() };
      await guardar(estado);
      registrar(`actualizando de ${desde} a ${version}`);
      lanzar(() => ejecutarActualizacion({ version, copia, desde, envOriginal, estado }));
      return { estado: 202, cuerpo: { aceptada: true, version, desde } };
    },

    async volver(peticion) {
      const restaurarCopia = peticion?.restaurar === true;
      if (peticion?.restaurar !== undefined && typeof peticion.restaurar !== "boolean") {
        return { estado: 400, cuerpo: { error: "restaurar", mensaje: "«restaurar» es sí o no." } };
      }
      if (enCurso) return { estado: 409, cuerpo: { error: "en_curso", mensaje: "Ya hay una operación en marcha." } };
      const envOriginal = await deps.leerEnv();
      const env = leerEnv(envOriginal);
      const hacia = env.SETOPS_WEB_VERSION_ANTERIOR;
      const desde = env.SETOPS_WEB_VERSION;
      if (!validarVersion(hacia)) {
        return { estado: 409, cuerpo: { error: "sin_anterior", mensaje: "No hay una versión anterior apuntada a la que volver." } };
      }
      let copia = null;
      if (restaurarCopia) {
        const ultima = await deps.leerEstado().catch(() => null);
        copia = ultima?.operacion === "actualizar" && ultima.desde === hacia && PATRON_COPIA.test(ultima.copia ?? "") ? ultima.copia : null;
        if (!copia) {
          return { estado: 409, cuerpo: { error: "sin_copia", mensaje: "No se sabe qué copia restaurar: vuelve sin restaurar." } };
        }
      }
      const estado = { operacion: "volver", estado: "en_curso", version: hacia, desde, copia, inicio: deps.ahora() };
      await guardar(estado);
      registrar(`volviendo de ${desde} a ${hacia}${copia ? `, restaurando ${copia}` : ""}`);
      lanzar(() => ejecutarVuelta({ hacia, restaurarCopia, copia, envOriginal, estado }));
      return { estado: 202, cuerpo: { aceptada: true, version: hacia } };
    },

    /** Modo `relevo`: el contenedor de un solo uso con la imagen nueva recrea el servicio del actualizador. */
    async relevo() {
      await deps.dormir(3000);
      const r = await compose("up", "-d", "--no-deps", config.servicioActualizador);
      if (r.codigo !== 0) throw new Error(`no se pudo recrear el actualizador: ${ultimas(r.salida, 5)}`);
    },
  };
}

/**
 * Atiende una petición ya leída: `{metodo, ruta, autorizacion, cuerpo}` (cuerpo en texto).
 * Devuelve `{estado, cuerpo}`. Cualquier otra ruta o método: 404 o 405.
 */
export async function atender(actualizador, acceso, peticion) {
  const rutas = { "/estado": "GET", "/actualizar": "POST", "/volver": "POST" };
  const ruta = peticion.ruta;
  if (!Object.hasOwn(rutas, ruta)) return { estado: 404, cuerpo: { error: "no_existe" } };
  const permiso = acceso.comprobar(peticion.autorizacion);
  if (permiso === "bloqueado") return { estado: 429, cuerpo: { error: "bloqueado", mensaje: "Demasiados intentos con un token malo: espera un minuto." } };
  if (permiso !== "ok") return { estado: 401, cuerpo: { error: "token" } };
  if (peticion.metodo !== rutas[ruta]) return { estado: 405, cuerpo: { error: "metodo" } };
  if (ruta === "/estado") return { estado: 200, cuerpo: await actualizador.estado() };
  let datos = {};
  if (peticion.cuerpo) {
    if (peticion.cuerpo.length > CUERPO_MAXIMO) return { estado: 413, cuerpo: { error: "grande" } };
    try {
      datos = JSON.parse(peticion.cuerpo);
    } catch {
      return { estado: 400, cuerpo: { error: "json" } };
    }
    if (!datos || typeof datos !== "object" || Array.isArray(datos)) return { estado: 400, cuerpo: { error: "json" } };
  }
  return ruta === "/actualizar" ? actualizador.actualizar(datos) : actualizador.volver(datos);
}
