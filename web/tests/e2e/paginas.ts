// Las páginas que recorren la auditoría de accesibilidad (accesibilidad.e2e.ts) y la medida
// en el móvil de 390 px (movil.e2e.ts). Solo datos y funciones puras: se importa sin arrancar
// nada, y `tests/paginas-auditadas.test.ts` comprueba en `npm test` que cada `page.tsx` de
// src/app está en las dos listas o en la exclusión de esa lista con su motivo.
//
// Las rutas con `[id]` se piden con lo que haya sembrado cada prueba (la estación, el cultivo,
// el insumo y la regla): por eso las listas son funciones de esos ids.

import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { PAGINAS_ESTACION, rutaPagina } from "@/lib/secciones-estacion";

/** Lo sembrado que necesitan las rutas con `[id]`. */
export interface IdsPaginas {
  estacion: number;
  cultivo: number;
  insumo: number;
  regla: number;
}

/** Las páginas que solo redirigen a otra: no pintan nada que auditar ni medir. */
const REDIRECCIONES: Record<string, string> = {
  "/cultivos/comparar": "solo redirige (308) a «Todos» (/cultivos/todos), que pinta la comparación",
  "/especies": "solo redirige (308) a /recetas, que se audita",
  "/placas": "solo redirige (308) a /estaciones, que se audita",
  "/placas/[id]": "solo redirige a «Placa y composición» de su estación, que se audita",
  "/referencia": "solo redirige a /referencia/ayuda, que se audita",
};

/**
 * Las pantallas de la auditoría de accesibilidad, en los dos temas, con sesión: cada página
 * (cada subsección una vez), y los paneles derechos y estados que se abren por la URL.
 */
export function pantallasAccesibilidad({ estacion, cultivo, insumo, regla }: IdsPaginas): string[] {
  return [
    "/",
    "/actividad",
    "/actividad/alertas",
    "/buscar?q=girgola",
    "/referencia/cableado",
    "/referencia/cableado?preajuste=con-reles-ky019",
    // El configurador con un error de pines y una salida añadida.
    "/referencia/cableado?e=1&n=5&p2=25&i4=luz&f4=luz&c4=tira-led-12v&m4=ky-019&p4=13&x3=1",
    "/calendario",
    "/cultivos",
    "/cultivos/diario",
    "/cultivos/etiquetas",
    "/cultivos/nuevo",
    "/cultivos/todos",
    "/cultivos?panel=nuevo",
    `/cultivos/${cultivo}?panel=anotar`,
    ...PAGINAS_CULTIVO.map((p) => rutaPaginaCultivo(cultivo, p.id)),
    `/cultivos/${cultivo}/informe`,
    `/cultivos/${cultivo}/receta`,
    `/cultivos/${cultivo}/receta?paso=diferencias`,
    `/cultivos/${cultivo}/etiqueta`,
    "/estaciones",
    "/estaciones?ver=tabla",
    `/estaciones/lote?accion=perfil&perfil=predefinido:shiitake&cajas=${estacion}`,
    `/estaciones/lote?accion=pausar&cajas=${estacion}`,
    // Un lote que ya no está; el resultado de uno, en el catálogo.
    "/estaciones/lote/1",
    ...PAGINAS_ESTACION.map((p) => rutaPagina(estacion, p.id)),
    `/estaciones/${estacion}/eventos`,
    `/estaciones/${estacion}/composicion/armado`,
    `/estaciones/${estacion}/etiqueta`,
    `/estaciones/${estacion}/entregar`,
    `/estaciones/${estacion}/quitar`,
    "/flujo",
    "/graficas",
    "/graficas?panel=configurar",
    "/informes",
    "/inventario",
    `/inventario/${insumo}`,
    "/pared",
    "/rapido",
    "/rapido?accion=anotar",
    "/rapido?accion=compra",
    "/recetas",
    "/recetas?panel=nueva-receta",
    "/recetas?panel=importar-receta",
    "/recetas?panel=nueva-especie",
    "/recetas?panel=importar-especies",
    "/perfiles",
    "/perfiles?panel=nuevo-perfil",
    "/perfiles?panel=nuevo-perfil&desde=predefinido:girgola",
    "/reglas",
    "/reglas/nueva",
    `/reglas/${regla}`,
    "/rendimiento",
    "/sistema",
    "/sistema/firmware",
    "/sistema/version",
    "/sistema/vistas",
    "/referencia/ayuda",
    "/referencia/empezar",
    "/referencia/construir",
    "/referencia/componentes",
    "/referencia/componentes/botones",
    "/sistema/integraciones",
    "/referencia/novedades",
    "/sistema/papelera",
    "/sistema/errores",
    "/sistema/restablecer",
    "/sistema/restablecer?paso=confirmar&partes=estaciones",
    "/tareas",
  ];
}

/** Las que la auditoría pide sin sesión y sin tema (la contraseña está puesta). */
export const PANTALLAS_SIN_SESION = ["/entrar"];

/** Las páginas que la auditoría de accesibilidad no recorre, con su porqué. */
export const EXCLUIDAS_ACCESIBILIDAD: Record<string, string> = {
  ...REDIRECCIONES,
  "/inicio": "fuera del modo demo redirige a /, que pinta el mismo panel y se audita",
};

/**
 * Las páginas que se miden en el móvil, en la web en modo demo: todas las que pintan algo, con
 * la vista por defecto.
 */
export function paginasMovil({ estacion, cultivo, insumo, regla }: IdsPaginas): string[] {
  return [
    "/",
    "/inicio",
    "/actividad",
    "/actividad/alertas",
    "/buscar?q=girgola",
    "/tareas",
    "/calendario",
    "/flujo",
    "/rapido",
    "/pared",
    "/cultivos",
    "/cultivos/diario",
    "/cultivos/etiquetas",
    "/cultivos/nuevo",
    "/cultivos/todos",
    ...PAGINAS_CULTIVO.map((p) => rutaPaginaCultivo(cultivo, p.id)),
    `/cultivos/${cultivo}/informe`,
    `/cultivos/${cultivo}/receta`,
    `/cultivos/${cultivo}/receta?paso=diferencias`,
    `/cultivos/${cultivo}/etiqueta`,
    "/rendimiento",
    "/estaciones",
    "/estaciones?ver=tabla",
    `/estaciones/lote?accion=perfil&perfil=predefinido:shiitake&cajas=${estacion}`,
    `/estaciones/lote?accion=pausar&cajas=${estacion}`,
    // Un lote que ya no está; el resultado de uno, en el catálogo.
    "/estaciones/lote/1",
    ...PAGINAS_ESTACION.map((p) => rutaPagina(estacion, p.id)),
    `/estaciones/${estacion}/eventos`,
    `/estaciones/${estacion}/composicion/armado`,
    `/estaciones/${estacion}/etiqueta`,
    `/estaciones/${estacion}/entregar`,
    `/estaciones/${estacion}/quitar`,
    "/graficas",
    "/reglas",
    "/reglas/nueva",
    `/reglas/${regla}`,
    "/inventario",
    `/inventario/${insumo}`,
    "/recetas",
    "/perfiles",
    "/informes",
    "/sistema",
    "/sistema/firmware",
    "/sistema/version",
    "/sistema/vistas",
    "/sistema/integraciones",
    "/sistema/errores",
    "/sistema/restablecer",
    "/sistema/papelera",
    "/referencia/ayuda",
    "/referencia/novedades",
    "/referencia/cableado",
    "/referencia/empezar",
    "/referencia/construir",
    "/referencia/componentes/botones",
  ];
}

/** Las páginas que no se miden en el móvil, con su porqué. */
export const EXCLUIDAS_MOVIL: Record<string, string> = {
  ...REDIRECCIONES,
  "/entrar": "en la demo no hay contraseña y redirige al panel; su accesibilidad se audita aparte (PANTALLAS_SIN_SESION)",
  "/referencia/componentes":
    "el catálogo entero pinta las piezas fuera de su página (el mapa de calor, con celdas de 21 × 19 px, enlaces " +
    "sueltos de las tarjetas) y mide más de 90 pantallas; se mide una sección suelta (/referencia/componentes/botones)",
};

/**
 * Las páginas del móvil sin el tope de seis pantallas de alto, con su porqué: las listas que se
 * paginan y los documentos que se leen de arriba abajo (o se imprimen). Las zonas táctiles y la
 * cabecera se miden igual.
 */
export const SIN_TOPE_DE_ALTO: Record<string, string> = {
  "/":
    "la portada de la demo: qué hace, la caja en vivo, capturas y las instrucciones de instalación de cada forma (Docker, Home Assistant), enteras, como pidió el usuario el 2026-12-16",
  "/calendario":
    "va por meses (o semanas) con «Mes anterior» y «Mes siguiente», y en un mes cargado su agenda es tan larga como lo que tenga",
  "/cultivos/[id]/informe": "es el informe para imprimir: una hoja tras otra",
  "/estaciones/[id]/composicion": "la placa entera: salidas, sensores, el esquema dibujado, sus cambios, la corrección y el consumo",
  "/estaciones/[id]/composicion/armado": "la hoja de armado para imprimir: material, esquema y pasos de cableado",
  "/referencia/cableado": "el configurador con su lista, su esquema y sus pasos de cableado, como la hoja de armado",
  "/referencia/construir": "la guía de construcción, de principio a fin, con su índice de pasos al principio",
};

/**
 * La página que sirve una dirección (sin la consulta) entre `paginas` (como `/cultivos/[id]`):
 * como Next, la que más segmentos fijos casa (`/cultivos/nuevo` antes que `/cultivos/[id]`).
 * Null si ninguna.
 */
export function paginaDe(direccion: string, paginas: Iterable<string>): string | null {
  const segmentos = (r: string) => r.split("/").filter(Boolean);
  const pedidos = segmentos(direccion.split(/[?#]/)[0]);
  let mejor: { pagina: string; fijos: number } | null = null;
  for (const pagina of paginas) {
    const partes = segmentos(pagina);
    if (partes.length !== pedidos.length) continue;
    let fijos = 0;
    const casa = partes.every((p, i) => {
      if (/^\[[^\].]+\]$/.test(p)) return true;
      fijos++;
      return p === pedidos[i];
    });
    if (casa && (!mejor || fijos > mejor.fijos)) mejor = { pagina, fijos };
  }
  return mejor?.pagina ?? null;
}
