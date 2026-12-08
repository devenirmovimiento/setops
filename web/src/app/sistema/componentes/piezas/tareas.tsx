import { ListaTareas } from "@/app/componentes/tareas";
import type { TareaConNombres } from "@/lib/tareas";
import { AHORA_S, DIA_S, HOY_S, ZONA } from "../datos";
import { Ejemplo, Pieza } from "../pieza";

const tarea = (id: number, datos: Partial<TareaConNombres> & Pick<TareaConNombres, "titulo">): TareaConNombres => ({
  id,
  tipo: "cultivo",
  detalle: "",
  cultivo_id: null,
  estacion_id: null,
  vence: null,
  repetir_dias: null,
  hecha_en: null,
  creada_en: HOY_S - 7 * DIA_S,
  borrada_en: null,
  fase: null,
  programacion_id: null,
  mantenimiento: null,
  insumo_id: null,
  cultivo_nombre: null,
  estacion_nombre: null,
  ...datos,
});

/** Una tarea de cada urgencia. Los id son negativos: no coinciden con ninguna tarea real. */
export const TAREAS: TareaConNombres[] = [
  tarea(-1, { titulo: "Cambiar el filtro HEPA", tipo: "mantenimiento", vence: HOY_S - 2 * DIA_S, detalle: "El repuesto está en el cajón de la caja 1." }),
  tarea(-2, { titulo: "Rellenar el depósito", tipo: "mantenimiento", vence: HOY_S, repetir_dias: 3 }),
  tarea(-3, { titulo: "Revisar si hay contaminación", vence: HOY_S + 2 * DIA_S, fase: "Incubación" }),
  tarea(-4, { titulo: "Comprar paja de trigo", tipo: "compra" }),
  tarea(-5, { titulo: "Pasteurizar el sustrato", tipo: "preparacion", hecha_en: AHORA_S - DIA_S }),
];

export function CatalogoTareas() {
  return (
    <Pieza
      id="tareas"
      origen={
        <>
          <code>ListaTareas</code> (<code>tareas.tsx</code>): el borde izquierdo dice cuándo toca cada una (vencida,
          hoy, próxima, sin fecha, hecha). Con <code>compacta</code>, solo marcar hecha. Aquí no se pueden pulsar:
          sus botones actúan sobre tareas de verdad.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Completa">
          <div inert>
            <ListaTareas tareas={TAREAS} ahora_s={AHORA_S} zona={ZONA} />
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>compacta</code>}>
          <div inert>
            <ListaTareas tareas={TAREAS.slice(0, 3)} ahora_s={AHORA_S} zona={ZONA} compacta />
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
