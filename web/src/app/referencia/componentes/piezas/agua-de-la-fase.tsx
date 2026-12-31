import { AguaDeLaFase } from "@/app/componentes/agua-de-la-fase";
import { aguaDeLaFase } from "@/lib/agua-especie";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { FaseEspecie } from "@/lib/especies";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

/** Una fase inventada: agua ácida y de muy pocas sales. */
const FASE: FaseEspecie = {
  nombre: "Crecimiento",
  dias: null,
  temperatura: null,
  humedad: null,
  perfil: null,
  ph: { min: 5, max: 6.5 },
  ec: { min: 0, max: 100 },
  criticos: { ph: { min: 4, max: 7.5, aguante_min: 2 * 24 * 60 }, ec: { min: null, max: 200, aguante_min: null } },
};

const sonda = { ok: true, edad_s: 5, puntos_calibracion: 2, compensacion_c: null };
const sensores = (s: Partial<EstadoEstacion["sensores"]>) => ({ sensores: s as EstadoEstacion["sensores"] });
const A_MANO = [{ id: 1, ts: AHORA_S - 3 * 86_400, medida: "pH del agua", valor: 6.1, unidad_medida: null, ejemplar: null }];
const comun = { fase: FASE.nombre, zona: ZONA, mantenimiento: "#agua-de-la-fase", anotar: () => "#agua-de-la-fase" };

export function CatalogoAguaDeLaFase() {
  return (
    <Pieza
      id="agua-de-la-fase"
      origen={
        <>
          <code>AguaDeLaFase</code> (<code>agua-de-la-fase.tsx</code>, con <code>src/lib/agua-especie.ts</code>): el pH y la conductividad que pide la
          fase en curso de un cultivo, en «Cómo va», frente a lo que mide la sonda de su caja. Solo enseña: la caja no corrige el agua.
        </>
      }
    >
      <h3>Con las sondas calibradas</h3>
      <AguaDeLaFase {...comun} agua={aguaDeLaFase(FASE, sensores({ ph: { ...sonda, ph: 5.8 }, ec: { ...sonda, ec_us_cm: 260 } }), [])} />
      <h3>Con una sonda sin calibrar y la otra sin responder</h3>
      <AguaDeLaFase {...comun} agua={aguaDeLaFase(FASE, sensores({ ph: { ...sonda, puntos_calibracion: 0, ph: 9.9 }, ec: { ...sonda, ok: false, ec_us_cm: null } }), [])} />
      <h3>Sin sondas, con una medida apuntada a mano</h3>
      <AguaDeLaFase {...comun} agua={aguaDeLaFase(FASE, sensores({}), A_MANO)} />
    </Pieza>
  );
}
