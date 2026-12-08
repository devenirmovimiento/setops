// Lo que comparten las secciones de la página de un cultivo (cultivo.tsx): el cultivo, la
// subpágina pedida, su diario, su cosecha, su caja y su fase. Lo calcula la página una vez
// por petición y se lo pasa a cada sección (`secciones/*.tsx`); lo que solo usa una sección
// lo calcula ella, y solo si se pinta.

import type { ReactNode } from "react";
import { ahoraSegundos, cultivoConTotales, cultivosEnCurso, estanciasDe, listarAnotaciones, rendimiento } from "@/lib/cultivos";
import { etiquetasUsadas } from "@/lib/diario";
import { leerFiltroDiario } from "@/lib/diario-filtro";
import { estadoCiclo } from "@/lib/ciclo";
import { fotosDeCultivo } from "@/lib/fotos";
import { listarProgramaciones } from "@/lib/programaciones";
import { lineaDeTiempo, recetaPorNombre } from "@/lib/recetas";
import { nivelDePaginaCultivo, rutaPaginaCultivo, type IdSeccionCultivo, type PaginaCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";

export type ParametrosBusqueda = Record<string, string | string[] | undefined>;

/** Un cultivo con sus totales, como lo lee la página. */
export type CultivoConTotales = NonNullable<ReturnType<typeof cultivoConTotales>>;

/** Lo que necesita cada sección del cultivo para pintarse. */
export type ContextoCultivo = ReturnType<typeof contextoCultivo> & {
  /** Las secciones que se pintan en esta petición (las de la subpágina que la vista no oculta). */
  pintadas: ReadonlySet<IdSeccionCultivo>;
};

/** El contenido de una sección: solo se calcula si la sección se pinta. */
export type PintarSeccionCultivo = (ctx: ContextoCultivo) => ReactNode | Promise<ReactNode>;

/** Las secciones de un archivo de `secciones/`, por su `id` de src/lib/secciones-cultivo.ts. */
export type PintoresCultivo<K extends IdSeccionCultivo = IdSeccionCultivo> = Record<K, PintarSeccionCultivo>;

export function contextoCultivo(
  cultivo: CultivoConTotales,
  pagina: PaginaCultivo,
  parametros: ParametrosBusqueda,
  /** Se ha pedido el panel de anotar (`?panel=anotar`). */
  anotarEnPanel: boolean,
) {
  // Nivel de detalle de la subpágina: «Resumen» es la del día a día; las demás llevan todo.
  const vista = nivelDePaginaCultivo(pagina);
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const enCurso = cultivo.fin === null;
  const programaciones = listarProgramaciones(cultivo.id);
  const enLaCaja = enCurso ? cultivosEnCurso(cultivo.estacion_id) : [];
  return {
    cultivo,
    pagina,
    vista,
    profundo: vista === "profundo",
    parametros,
    ruta: rutaPaginaCultivo(cultivo.id, pagina),
    zona,
    ahora_s,
    enCurso,
    // Ciclo día y noche de su caja (src/lib/ciclo.ts), si lo hay; solo con el cultivo en curso.
    cicloCaja: enCurso ? estadoCiclo(cultivo.estacion_id, ahora_s, zona) : null,
    anotaciones: listarAnotaciones(cultivo.id),
    fotos: fotosDeCultivo(cultivo.id),
    cosecha: rendimiento(cultivo.id, zona, undefined, ahora_s)!,
    fecha: new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" }),
    fechaHora: new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" }),
    programaciones,
    // Búsqueda en el diario (`?q=…&tipo=…`, src/lib/diario-filtro.ts): con filtro salen las
    // que lo cumplen; sin él, todas.
    filtro: { ...leerFiltroDiario(parametros), cultivo: cultivo.id },
    // Para el autocompletado del formulario de anotar y el selector del filtro.
    usadas: pagina === "diario" || anotarEnPanel ? etiquetasUsadas().map((e) => e.etiqueta) : [],
    // Su caja: las estancias (más de una si se ha trasladado) y los cultivos con los que la comparte.
    estancias: estanciasDe(cultivo.id),
    companeros: enLaCaja.filter((c) => c.id !== cultivo.id),
    queManda: enLaCaja.find((c) => c.manda === 1) ?? null,
    // Con su receta: en qué fase del grafo está y qué salidas esperan a un hito o a alguien.
    linea: enCurso ? lineaDeTiempo(programaciones, ahora_s, zona, recetaPorNombre(cultivo.receta)) : null,
  };
}
