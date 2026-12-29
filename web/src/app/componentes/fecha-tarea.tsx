import type { ReactNode } from "react";
import type { Urgencia } from "@/lib/tareas";

/**
 * Cuándo toca una tarea («vencida hace 3 días», «hoy»), con el mismo tono en toda la web: aviso si
 * está vencida, nunca peligro. El texto lo dice ya; el color solo lo acompaña.
 */
export function FechaTarea({ urgencia, children }: { urgencia: Urgencia; children: ReactNode }) {
  return (
    <span className="tarea-vence" data-vence={urgencia}>
      {children}
    </span>
  );
}
