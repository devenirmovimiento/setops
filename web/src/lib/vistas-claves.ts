// Vistas guardadas (web/README.md, «Vistas»): las claves de lo que una vista puede ocultar y
// cómo se lee lo oculto. Sin base de datos, sin React y sin Next: lo usan el servidor, la barra
// lateral (en el navegador) y los tests. Las vistas en sí están en src/lib/vistas.ts; la de
// esta petición, en src/lib/vista-activa.ts.
//
// Una clave es estable y va **por patrón de página, no por cosa concreta**: ocultar «Pausa» en
// «Ahora» de una estación vale para todas las estaciones. Hay tres familias:
//
// - `seccion:<ámbito>/<id>`: una sección entera (`seccion:estacion/ahora/pausa`); con
//   `#datos` o `#explicacion`, solo esa parte (`seccion:estacion/ahora/pausa#explicacion`).
// - `pestana:<ámbito>`: la pestaña de una subsección en la cabecera de su sección
//   (`pestana:estacion/diagnostico`).
// - `nav:<id>`: una entrada de la barra lateral (`nav:actividad`, `nav:estacion-3`), y
//   `nav:grupo-<id>` un grupo entero (`nav:grupo-gestion`).
//
// El ámbito de una página sale de su ruta (`ambitoDeRuta`): `/estaciones/3/historico` es
// `estacion/historico`, `/cultivos/7` es `cultivo/resumen`, `/flujo` es `cultivos/flujo`.

/** Cookie del navegador con la vista que usa (su id). No es `setops_vista`: esa fue otra cosa hasta diciembre de 2026. */
export const COOKIE_VISTA = "setops_vista_activa";
/**
 * Cabecera interna con la ruta y la búsqueda de la página (la pone el proxy, src/proxy.ts): con
 * ella sabe el servidor el ámbito de la página y si está en modo «Editar vista».
 */
export const CABECERA_URL = "x-setops-url";
/** Un año, como el tema. */
export const DURACION_COOKIE_VISTA_S = 365 * 24 * 60 * 60;
/** Parámetro de la URL que pone una página en modo «Editar vista» (`?editar-vista=1`). */
export const PARAMETRO_EDITAR = "editar-vista";
/** Largo máximo del nombre de una vista. */
export const LARGO_NOMBRE_VISTA = 40;

export type TipoVista = "todo" | "defecto" | "propia";

/**
 * Si la barra enseña el desplegable de la vista o solo «Gestionar vistas». Recién instalada no
 * hay nada que elegir: solo están las de fábrica y se usa «Por defecto», que no oculta nada.
 * Con una vista propia, con «Por defecto» ocultando algo o usando «Todo», cambiar sirve.
 */
export function hayVistasQueElegir(vistas: readonly { tipo: TipoVista }[], enUso: { tipo: TipoVista }, ocultos: number): boolean {
  return enUso.tipo !== "defecto" || ocultos > 0 || vistas.some((v) => v.tipo === "propia");
}

/**
 * Cómo enseña una vista las explicaciones (la `ayuda` de cada sección): `abiertas`, debajo del
 * título, o `plegadas`, tras el «?» de la sección, que las despliega en su sitio. «Por defecto»
 * nace con ellas plegadas; «Todo», siempre abiertas.
 */
export type ModoExplicaciones = "abiertas" | "plegadas";

export interface VistaGuardada {
  id: number;
  nombre: string;
  tipo: TipoVista;
  creada_en: number;
  explicaciones: ModoExplicaciones;
}

/** Lo que llega de la base o de un formulario, como modo de las explicaciones: cualquier otra cosa es `abiertas`. */
export function leerModoExplicaciones(valor: unknown): ModoExplicaciones {
  return valor === "plegadas" ? "plegadas" : "abiertas";
}

/** ¿Pliega esta vista las explicaciones tras su «?»? «Todo» nunca. */
export function plegaExplicaciones(vista: Pick<VistaGuardada, "tipo" | "explicaciones"> | null | undefined): boolean {
  return vista !== null && vista !== undefined && vista.tipo !== "todo" && vista.explicaciones === "plegadas";
}

/** Las dos partes de una sección que se pueden ocultar por separado. */
export type ParteSeccion = "datos" | "explicacion";

/** Qué se ve de una sección. */
export interface VisibilidadSeccion {
  seccion: boolean;
  datos: boolean;
  explicacion: boolean;
}

const SEGMENTO = "[a-z0-9]+(?:-[a-z0-9]+)*";
const AMBITO = `${SEGMENTO}(?:/${SEGMENTO})*`;
const CLAVE_VALIDA = new RegExp(`^(?:seccion:${AMBITO}(?:#(?:datos|explicacion))?|pestana:${AMBITO}|nav:${SEGMENTO})$`);

/** ¿Es una clave que una vista puede guardar? (Lo que llega de un formulario se comprueba aquí.) */
export function esClaveValida(clave: unknown): clave is string {
  return typeof clave === "string" && clave.length <= 200 && CLAVE_VALIDA.test(clave);
}

/** Las rutas cuyo ámbito no es el de quitar los números: la primera subsección de cada sección y las que viven fuera de su carpeta. */
const AMBITOS_FIJOS: Record<string, string> = {
  "": "inicio",
  inicio: "inicio",
  "estaciones/:id": "estacion/ahora",
  "cultivos/:id": "cultivo/resumen",
  cultivos: "cultivos/en-curso",
  flujo: "cultivos/flujo",
  recetas: "cultivos/recetas",
  especies: "cultivos/recetas",
  perfiles: "cultivos/perfiles",
  sistema: "sistema/ajustes",
  "inventario/:id": "inventario/insumo",
  "reglas/:id": "reglas/regla",
  "placas/:id": "estacion/composicion",
};

/**
 * El ámbito de una página, a partir de su ruta: el patrón de la página sin lo concreto. Los
 * segmentos numéricos (el id de una estación, un cultivo…) se cambian por `:id`; el resultado
 * se busca en `AMBITOS_FIJOS` o, si no está, es la ruta sin los `:id` (`/estaciones/3/historico`
 * → `estacion/historico`, con «estaciones/:id» en singular: es una estación).
 */
export function ambitoDeRuta(ruta: string | null | undefined): string {
  const limpia = (ruta ?? "/").split(/[?#]/)[0].toLowerCase();
  const segmentos = limpia.split("/").filter(Boolean).map((s) => (/^\d+$/.test(s) ? ":id" : s));
  const patron = segmentos.join("/");
  if (patron in AMBITOS_FIJOS) return AMBITOS_FIJOS[patron];
  // Referencia (ayuda, novedades, cableado y componentes) fue de Sistema hasta diciembre de
  // 2026: conserva su ámbito de entonces, para que lo que ya ocultaba una vista lo siga ocultando.
  if (segmentos[0] === "referencia" && segmentos.length > 1) return ["sistema", ...segmentos.slice(1)].join("/");
  // Lo que cuelga de una estación o de un cultivo concretos: «estacion/<subsección>».
  if (segmentos[0] === "estaciones" && segmentos[1] === ":id") return ["estacion", ...segmentos.slice(2)].join("/");
  if (segmentos[0] === "cultivos" && segmentos[1] === ":id") return ["cultivo", ...segmentos.slice(2)].join("/");
  const sinIds = segmentos.filter((s) => s !== ":id" && new RegExp(`^${SEGMENTO}$`).test(s));
  return sinIds.length > 0 ? sinIds.join("/") : "inicio";
}

/** Clave de una sección de una página: `seccion:<ámbito>/<id>`. */
export function claveSeccion(ambito: string, id: string): string {
  return `seccion:${ambito}/${id}`;
}

/** Clave de una parte de una sección (sus datos o su explicación). */
export function claveParte(clave: string, parte: ParteSeccion): string {
  return `${clave}#${parte}`;
}

/** Clave de la pestaña que lleva a `href`: `pestana:<ámbito de esa ruta>`. */
export function clavePestana(href: string): string {
  return `pestana:${ambitoDeRuta(href)}`;
}

/** Clave de una entrada de la barra lateral. */
export function claveNav(id: string): string {
  return `nav:${id}`;
}

/** Clave de un grupo entero de la barra lateral. */
export function claveGrupoNav(id: string): string {
  return `nav:grupo-${id}`;
}

/** Qué se ve de la sección `clave` con lo oculto de una vista. */
export function visibilidad(ocultos: ReadonlySet<string>, clave: string | null): VisibilidadSeccion {
  if (!clave) return { seccion: true, datos: true, explicacion: true };
  return {
    seccion: !ocultos.has(clave),
    datos: !ocultos.has(claveParte(clave, "datos")),
    explicacion: !ocultos.has(claveParte(clave, "explicacion")),
  };
}

/** ¿Está oculta la entrada `id` de la barra (ella o su grupo)? */
export function navOculta(ocultos: ReadonlySet<string>, id: string, grupo: string): boolean {
  return ocultos.has(claveNav(id)) || ocultos.has(claveGrupoNav(grupo));
}

/** ¿Lleva la URL (ruta y búsqueda) el modo «Editar vista»? */
export function editandoEn(busqueda: URLSearchParams | string | null | undefined): boolean {
  const p = typeof busqueda === "string" || !busqueda ? new URLSearchParams(busqueda ?? "") : busqueda;
  const v = p.get(PARAMETRO_EDITAR);
  return v !== null && v !== "0" && v !== "no";
}

/**
 * La misma URL (ruta y búsqueda, sin el ancla) con el modo «Editar vista» puesto o quitado;
 * los demás parámetros se conservan.
 */
export function enlaceEditarVista(url: string, editar: boolean): string {
  const [ruta, busqueda = ""] = url.split("#")[0].split("?");
  const p = new URLSearchParams(busqueda);
  p.delete(PARAMETRO_EDITAR);
  if (editar) p.set(PARAMETRO_EDITAR, "1");
  const q = p.toString();
  return `${ruta || "/"}${q ? `?${q}` : ""}`;
}

/** A dónde se vuelve tras cambiar de vista: una ruta de esta web (empieza por una sola `/`), o la portada. */
export function rutaDeVuelta(volver: unknown): string {
  if (typeof volver !== "string") return "/";
  const v = volver.trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\") || /[\r\n]/.test(v)) return "/";
  return v;
}

/** El nombre de una vista, limpio: sin espacios de más. `null` si está vacío o es demasiado largo. */
export function nombreVistaValido(nombre: unknown): string | null {
  if (typeof nombre !== "string") return null;
  const limpio = nombre.replace(/\s+/g, " ").trim();
  return limpio.length >= 1 && limpio.length <= LARGO_NOMBRE_VISTA ? limpio : null;
}

/** Una clave, en palabras, para la lista de lo oculto de una vista (`/sistema/vistas`). */
export function describirClave(clave: string): string {
  const [familia, resto = ""] = clave.split(/:(.*)/s);
  if (familia === "nav") return resto.startsWith("grupo-") ? `Barra lateral: el grupo «${resto.slice(6)}»` : `Barra lateral: «${resto}»`;
  if (familia === "pestana") return `Pestaña: ${resto}`;
  const [ruta, parte] = resto.split("#");
  const cosa = parte === "datos" ? "los datos de" : parte === "explicacion" ? "la explicación de" : "la sección";
  return `${cosa[0].toUpperCase()}${cosa.slice(1)} ${ruta}`;
}
