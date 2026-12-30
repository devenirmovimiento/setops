import { LineaDeVidaCultivo } from "@/app/componentes/linea-de-vida";
import { construirLineaDeVida } from "@/lib/linea-de-vida";
import type { Programacion } from "@/lib/programaciones";
import { AHORA_S, DIA_S, HOY_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

/** Una foto de muestra para la banda de fotos, sin pasar por la base: un SVG liso. */
const MINIATURA_EJEMPLO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="#8a7350"/><circle cx="60" cy="50" r="22" fill="#d9c8a6"/></svg>',
)}`;

/** Un cambio de fase de receta, para la línea de vida de ejemplo. */
function faseDeEjemplo(id: number, fase: string, cuando: number, dias: number | null, estado: Programacion["estado"]): Programacion {
  return {
    id,
    cultivo_id: 7,
    perfil: "predefinido:girgola",
    perfil_nombre: fase,
    cuando,
    estado,
    detalle: "",
    creada_en: AHORA_S - 30 * DIA_S,
    actualizada_en: cuando,
    fase,
    fase_dias: dias,
    nodo: null,
    vuelta: 1,
    receta: "Gírgola de ejemplo",
    borrada_en: null,
    fuera: 0,
    aclimatar_dias: 0,
    aclimatar_cada_h: 24,
  };
}

/** Un cultivo de 24 días con traslado, tres fases (una programada), cosechas, una incidencia y tareas. */
export const VIDA = construirLineaDeVida(
  {
    cultivo: { id: 7, nombre: "Gírgola de ejemplo", inicio: AHORA_S - 24 * DIA_S, fin: null, manda: 1, estacion_id: 2, estacion_nombre: "caja2" },
    programaciones: [
      faseDeEjemplo(1, "Incubación", AHORA_S - 24 * DIA_S, 14, "aplicada"),
      faseDeEjemplo(2, "Fructificación", AHORA_S - 10 * DIA_S, 14, "aplicada"),
      faseDeEjemplo(3, "Descanso", AHORA_S + 4 * DIA_S, 5, "pendiente"),
    ],
    anotaciones: [
      { id: 1, ts: AHORA_S - 20 * DIA_S, tipo: "nota", texto: "Micelio ya visible", peso_g: null, cantidad: null, unidad: null, oleada: null },
      { id: 2, ts: AHORA_S - 12 * DIA_S, tipo: "incidencia", texto: "Moho verde en una esquina", peso_g: null, cantidad: null, unidad: null, oleada: null },
      { id: 3, ts: AHORA_S - 5 * DIA_S, tipo: "cosecha", texto: "", peso_g: 420, cantidad: null, unidad: null, oleada: 1 },
      { id: 4, ts: AHORA_S - 4 * DIA_S, tipo: "cosecha", texto: "", peso_g: 180, cantidad: null, unidad: null, oleada: 1 },
      { id: 5, ts: AHORA_S - 2 * DIA_S, tipo: "nota", texto: "Segunda tanda de primordios", peso_g: null, cantidad: null, unidad: null, oleada: null },
    ],
    estancias: [
      { id: 1, estacion_id: 1, estacion_nombre: "caja1", desde: AHORA_S - 24 * DIA_S, hasta: AHORA_S - 15 * DIA_S },
      { id: 2, estacion_id: 2, estacion_nombre: "caja2", desde: AHORA_S - 15 * DIA_S, hasta: null },
    ],
    // En caja1 mandaba; en caja2 llegó sin mandar y pasó a hacerlo al cerrarse el otro cultivo.
    mandos: [
      { estancia_id: 1, desde: AHORA_S - 24 * DIA_S, manda: 1 },
      { estancia_id: 2, desde: AHORA_S - 15 * DIA_S, manda: 0 },
      { estancia_id: 2, desde: AHORA_S - 8 * DIA_S, manda: 1 },
    ],
    fotos: new Map([[5, [{ id: 9001, mini: MINIATURA_EJEMPLO }, { id: 9002, mini: MINIATURA_EJEMPLO }]]]),
    tareas: [
      { id: 1, titulo: "Abrir las bolsas", vence: null, hecha_en: AHORA_S - 10 * DIA_S },
      { id: 2, titulo: "Limpiar el filtro", vence: HOY_S - 2 * DIA_S, hecha_en: null },
      { id: 3, titulo: "Pesar la segunda oleada", vence: HOY_S + 3 * DIA_S, hecha_en: null },
    ],
    // Un clima inventado pero fijo: flojo al principio, con un día sin lecturas.
    clima: (desde_s) => {
      const dia = Math.round((desde_s - (AHORA_S - 24 * DIA_S)) / DIA_S);
      if (dia === 9) return { en_consigna: { humedad: null, temperatura: null, co2: null }, cobertura_pct: 0, recortado: false };
      return {
        en_consigna: { humedad: dia < 6 ? 45 + dia * 6 : 92, temperatura: dia % 7 === 3 ? 70 : 97, co2: 100 },
        cobertura_pct: 100,
        recortado: false,
      };
    },
  },
  AHORA_S,
  ZONA,
);

export function CatalogoLineaDeVida() {
  return (
    <Pieza
      id="linea-de-vida"
      origen={
        <>
          <code>LineaDeVidaCultivo</code> (<code>linea-de-vida.tsx</code>, con los datos de{" "}
          <code>src/lib/linea-de-vida.ts</code>): la historia de un cultivo en bandas alineadas sobre un eje de
          tiempo. Lo que aún no ha llegado va con trazo discontinuo, cada hito tiene su símbolo y el clima se lee en
          la altura de la barra de cada día. Cada elemento es un enlace a su detalle; debajo, la tabla cronológica. En
          pantallas estrechas el eje baja en vertical. Con <code>compacta</code>, en pequeño y sin interacción, para
          un informe.
        </>
      }
    >
      <LineaDeVidaCultivo linea={VIDA} zona={ZONA} />
      <h3>Compacta</h3>
      <LineaDeVidaCultivo linea={VIDA} zona={ZONA} compacta />
    </Pieza>
  );
}
