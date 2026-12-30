// Lo que comparten las secciones de la página de un cultivo (cultivo.tsx): el cultivo, la
// subpágina pedida, su cosecha, su caja y su fase. Lo calcula la página una vez por petición
// y se lo pasa a cada sección (`secciones/*.tsx`); lo que solo usa una sección lo calcula
// ella, y solo si se pinta: el diario (de 50 en 50) y sus fotos, en diario.tsx; lo último
// anotado, en como-va.tsx; todas las anotaciones, solo para el clima (rendimiento.tsx).

import type { ReactNode } from "react";
import { ahoraSegundos, cultivoConTotales, cultivosEnCurso, estanciasDe, rendimiento } from "@/lib/cultivos";
import { etiquetasUsadas } from "@/lib/diario";
import { leerFiltroDiario } from "@/lib/diario-filtro";
import { estadoAclimatacion } from "@/lib/aclimatacion";
import { estadoCiclo } from "@/lib/ciclo";
import { listarProgramaciones } from "@/lib/programaciones";
import { lineaDeTiempo, recetaPorNombre } from "@/lib/recetas";
import { nivelDePaginaCultivo, rutaPaginaCultivo, type IdSeccionCultivo, type PaginaCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { formatoFecha } from "@/lib/fechas";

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
  /** Se ha pedido el panel de anotar (`?panel=anotar`) o el de editar una anotación. */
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
    // Y su aclimatación (src/lib/aclimatacion.ts), si la caja está pasando poco a poco a un perfil.
    aclimatacionCaja: enCurso ? estadoAclimatacion(cultivo.estacion_id, ahora_s, zona) : null,
    cosecha: rendimiento(cultivo.id, zona, undefined, ahora_s)!,
    fecha: formatoFecha("fecha", zona),
    fechaHora: formatoFecha("fechaHora", zona),
    programaciones,
    // Búsqueda en el diario (`?q=…&tipo=…`, src/lib/diario-filtro.ts): con filtro salen las
    // que lo cumplen; sin él, todas. En los dos casos, de 50 en 50 (`?antes=`).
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
