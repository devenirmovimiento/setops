// Tareas que suelen hacerse en cada clase de fase, con las palabras de cada tipo de cultivo
// (src/lib/tipo-cultivo.ts): en una seta se abre la bolsa y se miran los primordios; en una
// planta, se riega y se miran las plagas; en una de colección, se abona, se tutora la vara y se le da reposo. Las llevan las recetas predefinidas de setas
// (src/lib/recetas.ts), se proponen al escribir una receta para una especie (/recetas) y son
// el ejemplo de sus campos vacíos. Son un punto de partida: se cambian en la receta. Solo datos.

import type { ClaseFase } from "./clase-fase";
import type { PlantillaTarea } from "./recetas";
import type { TipoCultivo } from "./tipo-cultivo";

function tarea(titulo: string, dia: number, repetir_dias: number | null = null): PlantillaTarea {
  return { titulo, tipo: "cultivo", dia, repetir_dias };
}

export const REVISAR_CONTAMINACION: PlantillaTarea[] = [tarea("Revisar si hay contaminación", 3), tarea("Revisar si hay contaminación", 7)];
export const FRUCTIFICACION_BOLSA: PlantillaTarea[] = [tarea("Abrir la bolsa", 0), tarea("Revisar si salen primordios", 4)];

const SUGERIDAS: Record<TipoCultivo, Partial<Record<ClaseFase, PlantillaTarea[]>>> = {
  seta: {
    arranque: REVISAR_CONTAMINACION,
    produccion: FRUCTIFICACION_BOLSA,
    reposo: [tarea("Rehidratar el bloque si ha perdido peso", 0)],
    final: [tarea("Retirar el bloque y cerrar el cultivo", 0)],
  },
  planta: {
    arranque: [tarea("Revisar si ha germinado", 5), tarea("Aclarar las plántulas que sobren", 10)],
    crecimiento: [tarea("Revisar el riego", 1, 2), tarea("Revisar si hay plagas", 7, 7)],
    produccion: [tarea("Revisar qué está listo para cortar", 3, 3), tarea("Revisar si hay plagas", 7, 7)],
    reposo: [tarea("Abonar y revisar si rebrota", 1)],
    final: [tarea("Retirar las plantas y cerrar el cultivo", 0)],
  },
  brotes: {
    arranque: [tarea("Humedecer la semilla", 0, 1), tarea("Revisar si ha germinado y quitar la tapa", 3)],
    crecimiento: [tarea("Regar por debajo", 0, 1), tarea("Revisar si hay moho", 2)],
    produccion: [tarea("Segar las bandejas", 0)],
    reposo: [tarea("Regar y revisar si rebrota", 1)],
    final: [tarea("Vaciar y lavar las bandejas, y cerrar el cultivo", 0)],
  },
  propagacion: {
    arranque: [tarea("Retirar los esquejes mustios o con moho", 3, 3), tarea("Revisar si hay raíz", 10)],
    crecimiento: [tarea("Ventilar un poco más cada día para endurecerlos", 1), tarea("Revisar el riego", 1, 2)],
    produccion: [tarea("Sacar los plantones enraizados", 0)],
    reposo: [tarea("Preparar los alvéolos para la tanda siguiente", 0)],
    final: [tarea("Lavar los alvéolos y cerrar el cultivo", 0)],
  },
  // Plantas de colección: sin cosecha ni final; se mantienen y se vigilan.
  coleccion: {
    arranque: [tarea("Revisar si se ha adaptado: hojas tersas y raíz nueva", 3, 7)],
    crecimiento: [tarea("Revisar el riego y el estado de las raíces", 1, 7), tarea("Revisar si hay plagas", 7, 14), tarea("Abonar", 14, 14)],
    produccion: [tarea("Tutorar la vara floral", 0), tarea("Retirar las flores marchitas", 7, 7)],
    reposo: [tarea("Regar menos y dejar de abonar", 0), tarea("Revisar si rebrota", 14, 14)],
    final: [tarea("Limpiar la maceta y cerrar el cultivo", 0)],
  },
};

/** Las tareas que se proponen para una fase; con `dias`, solo las que caben en ella. */
export function tareasSugeridas(tipo: TipoCultivo, clase: ClaseFase, dias: number | null = null): PlantillaTarea[] {
  return (SUGERIDAS[tipo][clase] ?? []).filter((t) => dias === null || t.dia < dias).map((t) => ({ ...t }));
}
