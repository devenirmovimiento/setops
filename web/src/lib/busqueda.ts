// Búsqueda global (la paleta de Ctrl+K y la página `/buscar`): cultivos, estaciones, tareas,
// recetas, especies, anotaciones del diario, las páginas de la web, las acciones frecuentes
// (entre ellas, abrir cada gráfica guardada del explorador) y los ajustes: cada sección de
// ajustes de cada estación y los grupos de `/sistema`, por sus palabras clave
// (src/lib/busqueda-ajustes.ts), sin preguntar nada a las placas.
//
// Se resuelve aquí, en el servidor. Lo que vive en SQLite se busca con `LIKE` sobre el texto
// pasado por `sin_acentos()`, una función que se registra en la conexión y que normaliza
// igual que el código (src/lib/busqueda-formato.ts): así «girgola» encuentra «Gírgola» y
// «GÍRGOLA». Lo que vive en el código (especies, recetas predefinidas, páginas, acciones y ajustes)
// se filtra con esa misma normalización. Cada palabra de la consulta tiene que aparecer.
// Quien la llama comprueba antes la sesión (la ruta `/api/buscar` y la página).

import type { DatabaseSync } from "node:sqlite";
import {
  GRUPOS_BUSQUEDA,
  LIMITE_PALETA,
  coincide,
  extracto,
  limpiarConsulta,
  normalizar,
  terminosDe,
  type GrupoBusqueda,
  type RespuestaBusqueda,
  type ResultadoBusqueda,
  type TipoResultado,
} from "./busqueda-formato";
import { TIPOS_ANOTACION, type TipoAnotacion } from "./cultivos";
import { textoMedidaCultivo, type CamposMedida } from "./medidas-cultivo";
import { db as dbCompartida } from "./db";
import { AJUSTES_ESTACION, AJUSTES_SISTEMA } from "./busqueda-ajustes";
import { catalogoEspecies } from "./especies-propias";
import { listarEstaciones } from "./estaciones";
import { listarGraficasGuardadas } from "./graficas-guardadas";
import { RECETAS_PREDEFINIDAS, anclaReceta } from "./recetas";
import { enlaceAnotacion, enlaceAnotar, enlaceNuevoCultivo } from "./secciones-cultivo";
import { PAGINAS_ESTACION, SECCIONES_ESTACION, paginaDeSeccion, rutaPagina, rutaSeccion, seccionesDe } from "./secciones-estacion";
import { recolector } from "./recolector";
import { seccionesPresentes } from "./secciones-presentes";
import { GRUPOS_AJUSTES } from "./secciones-web";
import { TIPOS_TAREA, enlaceTarea, type TipoTarea } from "./tareas-formato";
import { enlaceCon } from "./vista";
import { zonaHoraria } from "./zona-horaria";
import { rutaInicio } from "./demo";
import { formatoFecha } from "@/lib/fechas";

export * from "./busqueda-formato";

const conFuncion = new WeakSet<DatabaseSync>();

/** Registra `sin_acentos()` en la conexión, una vez. */
function preparar(db: DatabaseSync): void {
  if (conFuncion.has(db)) return;
  db.function("sin_acentos", { deterministic: true }, (valor) => (typeof valor === "string" ? normalizar(valor) : valor));
  conFuncion.add(db);
}

/** El `WHERE` de una búsqueda: cada término tiene que estar en `campos` (una expresión SQL de texto). */
function condicion(campos: string, terminos: readonly string[]): { sql: string; parametros: string[] } {
  return {
    sql: terminos.map(() => `sin_acentos(${campos}) LIKE ? ESCAPE '\\'`).join(" AND "),
    // % y _ son comodines de LIKE: se buscan como letras.
    parametros: terminos.map((t) => `%${t.replace(/[\\%_]/g, "\\$&")}%`),
  };
}

/** Las filas que coinciden, hasta `limite`, y cuántas hay en total. */
function filasDe<T>(
  db: DatabaseSync,
  consulta: { columnas: string; desde: string; campos: string; orden: string; solo?: string },
  terminos: readonly string[],
  limite: number,
): { filas: T[]; total: number } {
  const c = condicion(consulta.campos, terminos);
  // `solo`: una condición fija de la tabla (lo que está en la papelera no se busca).
  const donde = consulta.solo ? `${consulta.solo} AND ${c.sql}` : c.sql;
  const total = Number(
    (db.prepare(`SELECT COUNT(*) AS n FROM ${consulta.desde} WHERE ${donde}`).get(...c.parametros) as { n: number }).n,
  );
  if (total === 0) return { filas: [], total };
  const filas = db
    .prepare(`SELECT ${consulta.columnas} FROM ${consulta.desde} WHERE ${donde} ORDER BY ${consulta.orden} LIMIT ?`)
    .all(...c.parametros, limite) as unknown as T[];
  return { filas, total };
}

/** Lo que se filtra en el código: los que coinciden, hasta `limite`, y cuántos son. */
function filtrar<T>(todos: readonly T[], texto: (x: T) => string, terminos: readonly string[], limite: number): { filas: T[]; total: number } {
  const suyos = todos.filter((x) => coincide(texto(x), terminos));
  return { filas: suyos.slice(0, limite), total: suyos.length };
}

const unir = (...partes: (string | null | undefined | false)[]): string => partes.filter(Boolean).join(" · ");

/**
 * Si lo que se va a ver (título y detalle) no lleva algún término, un extracto del primer
 * texto que sí lo lleva (las notas del cultivo, el detalle de la tarea): que se vea por qué
 * ha salido ese resultado.
 */
function porQue(visible: string, ocultos: readonly (string | null)[], terminos: readonly string[]): string {
  const v = normalizar(visible);
  const faltan = terminos.filter((t) => !v.includes(t));
  if (faltan.length === 0) return "";
  const donde = ocultos.find((o) => o && faltan.some((t) => normalizar(o).includes(t)));
  return donde ? extracto(donde, faltan, 70) : "";
}

interface Pagina {
  titulo: string;
  href: string;
  /** Otras palabras por las que se encuentra, además del título. */
  claves?: string;
  detalle?: string;
}

/** Las páginas fijas de la web, por su nombre. */
const PAGINAS: readonly Pagina[] = [
  { titulo: "Panel", href: rutaInicio(), claves: "inicio portada", detalle: "Los cultivos en marcha" },
  { titulo: "Flujo de fases", href: "/flujo", claves: "tablero", detalle: "Cultivos" },
  { titulo: "Tareas", href: "/tareas", claves: "pendientes" },
  { titulo: "Calendario", href: "/calendario", claves: "agenda fechas mes semana ical" },
  { titulo: "Cultivos", href: "/cultivos" },
  { titulo: "Comparar cultivos", href: "/cultivos/todos#comparar", claves: "lado a lado", detalle: "Cultivos" },
  { titulo: "Especies y recetas", href: "/recetas", claves: "catálogo fichas", detalle: "Cultivos" },
  { titulo: "Perfiles", href: "/perfiles", claves: "consignas humedad temperatura co2 noche duplicar", detalle: "Cultivos" },
  { titulo: "Rendimiento", href: "/rendimiento", claves: "cosechas eficiencia oleadas tablero kilos" },
  { titulo: "Estaciones", href: "/estaciones", claves: "todas cajas" },
  { titulo: "Gráficas", href: "/graficas", claves: "explorador histórico comparar cajas zoom", detalle: "Estaciones" },
  { titulo: "Inventario", href: "/inventario", claves: "insumos compra existencias sustrato grano bolsas filtros repuestos" },
  { titulo: "Reglas", href: "/reglas", claves: "automatizar cuando avisar condición disparo plantilla" },
  { titulo: "Informes", href: "/informes", claves: "semanal" },
  { titulo: "Sistema", href: "/sistema", claves: "copia de seguridad ajustes alertas avisos variables de entorno despliegue" },
  { titulo: "Firmware de las cajas", href: "/sistema/firmware", detalle: "Sistema", claves: "actualizar actualización versión estaciones despliegue ota todas de una vez un botón" },
  { titulo: "Versión", href: "/sistema/version", detalle: "Sistema", claves: "actualizar actualización versión nueva firmware" },
  { titulo: "Papelera", href: "/sistema/papelera", detalle: "Sistema", claves: "borrado recuperar deshacer" },
  { titulo: "Registro de errores", href: "/sistema/errores", detalle: "Sistema", claves: "fallos correo email enviar soporte problema informe log" },
  { titulo: "Restablecer la instalación", href: "/sistema/restablecer", detalle: "Sistema", claves: "reset borrar todo datos empezar de cero limpiar fábrica" },
  { titulo: "Ayuda", href: "/referencia/ayuda", detalle: "Referencia", claves: "referencia documentación glosario términos cómo se hace vpd rocío banda oleada problemas" },
  { titulo: "Novedades", href: "/referencia/novedades", detalle: "Referencia", claves: "cambios changelog" },
  { titulo: "Cómo empezar", href: "/referencia/empezar", claves: "instalar instalación docker home assistant app firmware wifi primeros pasos otra caja mqtt", detalle: "Referencia" },
  { titulo: "Construir una estación", href: "/referencia/construir", claves: "guía montaje caja taladrar perforar hepa atomizadores depósito flashear firmware puesta en marcha cámara usb webcam timelapse", detalle: "Referencia" },
  { titulo: "Cableado", href: "/referencia/cableado", claves: "esquema conexiones montaje", detalle: "Referencia" },
  { titulo: "Catálogo de componentes", href: "/referencia/componentes", detalle: "Referencia" },
];

interface FilaCultivo {
  id: number;
  nombre: string;
  especie: string;
  sustrato: string;
  notas: string;
  receta: string | null;
  fin: number | null;
  estacion: string;
}

interface FilaEstacion {
  id: number;
  nombre: string;
  nombre_red: string | null;
  direccion: string;
}

interface FilaTarea {
  id: number;
  tipo: TipoTarea;
  titulo: string;
  detalle: string;
  hecha_en: number | null;
  cultivo_id: number | null;
  cultivo: string | null;
  estacion: string | null;
}

interface FilaAnotacion extends CamposMedida {
  id: number;
  cultivo_id: number;
  ts: number;
  tipo: TipoAnotacion;
  texto: string;
  cultivo: string;
}

export interface OpcionesBusqueda {
  /** Resultados por grupo, como mucho. */
  limite?: number;
  /** Zona horaria con la que se escriben las fechas. */
  zona?: string;
}

/**
 * Busca en toda la web. Sin consulta devuelve solo los atajos: las acciones frecuentes y las
 * páginas. Los grupos sin resultados no salen.
 */
export function buscar(consulta: unknown, opciones: OpcionesBusqueda = {}, db: DatabaseSync = dbCompartida()): RespuestaBusqueda {
  const texto = limpiarConsulta(consulta);
  const terminos = terminosDe(texto);
  const limite = Math.max(1, Math.floor(opciones.limite ?? LIMITE_PALETA));
  const zona = opciones.zona ?? zonaHoraria();
  const hayConsulta = terminos.length > 0;
  preparar(db);

  const porTipo = new Map<TipoResultado, { resultados: ResultadoBusqueda[]; total: number }>();
  const poner = (tipo: TipoResultado, resultados: Omit<ResultadoBusqueda, "tipo">[], total: number) => {
    if (resultados.length > 0) porTipo.set(tipo, { resultados: resultados.map((r) => ({ ...r, tipo })), total });
  };

  // Acciones: las dos fijas, anotar en cada cultivo en curso y las consignas de cada caja.
  const estaciones = listarEstaciones(db);
  const enCurso = db
    .prepare("SELECT id, nombre FROM cultivos WHERE fin IS NULL ORDER BY inicio DESC, id DESC")
    .all() as unknown as { id: number; nombre: string }[];
  const acciones: Omit<ResultadoBusqueda, "tipo">[] = [
    { id: "accion-cultivo", titulo: "Empezar un cultivo", detalle: "Cultivos", href: enlaceNuevoCultivo() },
    { id: "accion-tarea", titulo: "Apuntar una tarea", detalle: "Tareas", href: "/tareas#nueva" },
    ...enCurso.map((c) => ({
      id: `accion-anotar-${c.id}`,
      titulo: `Anotar en ${c.nombre}`,
      detalle: "Diario del cultivo",
      href: enlaceAnotar(c.id),
    })),
    ...estaciones.map((e) => ({
      id: `accion-consignas-${e.id}`,
      titulo: `Abrir las consignas de ${e.nombre}`,
      detalle: "Configuración de la estación",
      href: enlaceCon(rutaSeccion(e.id, "consignas"), {}, "consignas"),
    })),
    // Las gráficas guardadas del explorador (src/lib/graficas-guardadas.ts).
    ...listarGraficasGuardadas(db).map((g) => ({
      id: `accion-grafica-${g.id}`,
      titulo: `Abrir la gráfica «${g.nombre}»`,
      detalle: "Gráficas guardadas",
      href: g.href,
    })),
  ];
  const suyas = filtrar(acciones, (a) => a.titulo, terminos, limite);
  poner("accion", suyas.filas, suyas.total);

  // Ajustes, solo al buscar: cada sección de ajustes de cada caja que la tiene (las mismas que
  // pinta su panel) y los grupos de Ajustes de la web. Se encuentran por el título, el detalle
  // y sus palabras clave; ningún valor de la estación.
  if (hayConsulta) {
    const tiene = new Map(
      estaciones.map((e) => [e.id, new Set<string>(seccionesDe(seccionesPresentes(e, false, recolector().vivo(e.id)?.estado)).map((x) => x.id))] as const),
    );
    const ajustes: (Omit<ResultadoBusqueda, "tipo"> & { claves: string })[] = [
      ...AJUSTES_ESTACION.flatMap((a) => {
        const seccion = SECCIONES_ESTACION.find((x) => x.id === a.seccion)!;
        const pagina = PAGINAS_ESTACION.find((p) => p.id === paginaDeSeccion(a.seccion))!.titulo;
        return estaciones
          .filter((e) => tiene.get(e.id)!.has(a.seccion) && (a.requiere?.(e) ?? true))
          .map((e) => ({
            id: `ajuste-${e.id}-${a.seccion}`,
            titulo: `${seccion.titulo} de ${e.nombre}`,
            detalle: unir(pagina, a.detalle),
            href: enlaceCon(rutaSeccion(e.id, a.seccion), {}, a.seccion),
            claves: a.claves,
          }));
      }),
      ...AJUSTES_SISTEMA.map((a) => ({
        id: `ajuste-sistema-${a.grupo}`,
        titulo: GRUPOS_AJUSTES.find((g) => g.id === a.grupo)!.titulo,
        detalle: unir("Sistema", a.detalle),
        href: `/sistema#${a.grupo}`,
        claves: a.claves,
      })),
    ];
    const losAjustes = filtrar(ajustes, (a) => `${a.titulo} ${a.detalle} ${a.claves}`, terminos, limite);
    poner(
      "ajuste",
      losAjustes.filas.map((a) => ({ id: a.id, titulo: a.titulo, detalle: a.detalle, href: a.href })),
      losAjustes.total,
    );
  }

  // Páginas: las fijas y, al buscar, las subpáginas de cada estación.
  const paginas: Pagina[] = [
    ...PAGINAS,
    ...(hayConsulta
      ? estaciones.flatMap((e) =>
          PAGINAS_ESTACION.filter((p) => p.id !== "ahora").map((p) => ({
            titulo: `${p.titulo} de ${e.nombre}`,
            href: rutaPagina(e.id, p.id),
            detalle: "Estación",
          })),
        )
      : []),
  ];
  const lasPaginas = filtrar(paginas, (p) => `${p.titulo} ${p.claves ?? ""}`, terminos, hayConsulta ? limite : PAGINAS.length);
  poner(
    "pagina",
    lasPaginas.filas.map((p) => ({ id: `pagina-${p.href}`, titulo: p.titulo, detalle: p.detalle ?? "", href: p.href })),
    lasPaginas.total,
  );

  if (hayConsulta) {
    const cultivos = filasDe<FilaCultivo>(
      db,
      {
        columnas: "c.id, c.nombre, c.especie, c.sustrato, c.notas, c.receta, c.fin, e.nombre AS estacion",
        desde: "cultivos c JOIN estaciones e ON e.id = c.estacion_id",
        campos: "c.nombre || ' ' || c.especie || ' ' || c.sustrato || ' ' || c.notas || ' ' || COALESCE(c.receta, '') || ' ' || e.nombre",
        // Los que están en curso, primero; después, del más reciente al más antiguo.
        orden: "(c.fin IS NOT NULL), c.inicio DESC, c.id DESC",
      },
      terminos,
      limite,
    );
    poner(
      "cultivo",
      cultivos.filas.map((c) => {
        const detalle = unir(c.especie, c.estacion, c.fin === null ? "en curso" : "cerrado");
        return {
          id: `cultivo-${c.id}`,
          titulo: c.nombre,
          detalle: unir(detalle, porQue(`${c.nombre} ${detalle}`, [c.sustrato, c.receta, c.notas], terminos)),
          href: `/cultivos/${c.id}`,
        };
      }),
      cultivos.total,
    );

    const cajas = filasDe<FilaEstacion>(
      db,
      {
        columnas: "id, nombre, nombre_red, direccion",
        desde: "estaciones",
        campos: "nombre || ' ' || COALESCE(nombre_red, '') || ' ' || direccion || ' ' || mac",
        orden: "nombre, id",
      },
      terminos,
      limite,
    );
    poner(
      "estacion",
      cajas.filas.map((e) => ({
        id: `estacion-${e.id}`,
        titulo: e.nombre,
        detalle: unir(e.nombre_red && e.nombre_red !== e.nombre ? e.nombre_red : null, e.direccion),
        href: `/estaciones/${e.id}`,
      })),
      cajas.total,
    );

    const tareas = filasDe<FilaTarea>(
      db,
      {
        columnas: "t.id, t.tipo, t.titulo, t.detalle, t.hecha_en, t.cultivo_id, c.nombre AS cultivo, e.nombre AS estacion",
        desde: "tareas t LEFT JOIN cultivos c ON c.id = t.cultivo_id LEFT JOIN estaciones e ON e.id = t.estacion_id",
        campos: "t.titulo || ' ' || t.detalle",
        solo: "t.borrada_en IS NULL",
        // Las pendientes, primero y por fecha; después las hechas, de la más reciente a la más antigua.
        orden: "(t.hecha_en IS NOT NULL), (t.vence IS NULL), t.vence, t.hecha_en DESC, t.id DESC",
      },
      terminos,
      limite,
    );
    poner(
      "tarea",
      tareas.filas.map((t) => {
        const detalle = unir(TIPOS_TAREA[t.tipo], t.hecha_en === null ? "pendiente" : "hecha", t.cultivo ?? t.estacion);
        return {
          id: `tarea-${t.id}`,
          titulo: t.titulo,
          detalle: unir(detalle, porQue(t.titulo, [t.detalle], terminos)),
          // Una pendiente tiene su fila en /tareas; las hechas van juntas en su tabla.
          href: t.hecha_en === null ? enlaceTarea(t.id) : "/tareas#hechas",
        };
      }),
      tareas.total,
    );

    // Recetas: las predefinidas (en el código) y las propias (en la base), por nombre,
    // descripción o el nombre de alguna de sus fases.
    const predefinidas = filtrar(
      RECETAS_PREDEFINIDAS,
      (r) => `${r.nombre} ${r.descripcion} ${r.fases.map((f) => f.nombre).join(" ")}`,
      terminos,
      limite,
    );
    const propias = filasDe<{ id: number; nombre: string; descripcion: string }>(
      db,
      {
        columnas: "r.id, r.nombre, r.descripcion",
        desde: "recetas r",
        campos:
          "r.nombre || ' ' || r.descripcion || ' ' || COALESCE((SELECT group_concat(f.nombre, ' ') FROM receta_fases f WHERE f.receta_id = r.id), '')",
        orden: "r.nombre COLLATE NOCASE, r.id",
      },
      terminos,
      limite,
    );
    poner(
      "receta",
      [
        // Las propias, primero: son las que ha escrito quien busca.
        ...propias.filas.map((r) => ({ id: `propia:${r.id}`, nombre: r.nombre, descripcion: r.descripcion, de: "Propia" })),
        ...predefinidas.filas.map((r) => ({ id: r.id, nombre: r.nombre, descripcion: r.descripcion, de: "Predefinida" })),
      ]
        .slice(0, limite)
        .map((r) => ({
          id: anclaReceta(r.id),
          titulo: r.nombre,
          detalle: unir(r.de, r.descripcion ? extracto(r.descripcion, terminos, 70) : ""),
          href: `/recetas#${anclaReceta(r.id)}`,
        })),
      predefinidas.total + propias.total,
    );

    const especies = filtrar(catalogoEspecies(db), (e) => `${e.nombre} ${e.cientifico}`, terminos, limite);
    poner(
      "especie",
      especies.filas.map((e) => ({ id: `especie-${e.clave}`, titulo: e.nombre, detalle: unir(e.propia ? "Propia" : "", e.cientifico), href: `/recetas#${e.clave}` })),
      especies.total,
    );

    const fecha = formatoFecha("fecha", zona);
    const anotaciones = filasDe<FilaAnotacion>(
      db,
      {
        columnas: "a.id, a.cultivo_id, a.ts, a.tipo, a.texto, a.medida, a.valor, a.unidad_medida, a.ejemplar, c.nombre AS cultivo",
        desde: "anotaciones a JOIN cultivos c ON c.id = a.cultivo_id",
        campos: "a.texto || ' ' || COALESCE(a.medida, '') || ' ' || COALESCE(a.ejemplar, '')",
        solo: "a.borrada_en IS NULL",
        orden: "a.ts DESC, a.id DESC",
      },
      terminos,
      limite,
    );
    poner(
      "anotacion",
      anotaciones.filas.map((a) => ({
        id: `anotacion-${a.id}`,
        titulo: [textoMedidaCultivo(a), a.texto && extracto(a.texto, terminos)].filter(Boolean).join(" · "),
        detalle: unir(TIPOS_ANOTACION[a.tipo], a.cultivo, fecha.format(new Date(a.ts * 1000))),
        href: enlaceAnotacion(a.cultivo_id, a.id),
      })),
      anotaciones.total,
    );
  }

  const grupos: GrupoBusqueda[] = GRUPOS_BUSQUEDA.flatMap((g) => {
    const suyo = porTipo.get(g.tipo);
    return suyo ? [{ tipo: g.tipo, titulo: g.titulo, resultados: suyo.resultados, total: suyo.total }] : [];
  });
  return { consulta: texto, grupos };
}
