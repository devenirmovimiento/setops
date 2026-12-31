import { Aclimatacion } from "@/app/componentes/aclimatacion";
import type { EstadoAclimatacion } from "@/lib/aclimatacion";
import { diaDelPaso, inicioDelPaso, pasosDe, perfilDelPaso } from "@/lib/aclimatacion-pasos";
import { PERFILES_PREDEFINIDOS, type Perfil } from "@/lib/perfiles";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

/** Aclimatación de ejemplo: de un 90 % de humedad a un 60 % en 6 días, por el tercero. */
const ACLIMATACION = (() => {
  const base = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:girgola")!;
  const consignas = (hr: number) => ({ ...base.consignas, humedad: { objetivo_pct: hr, banda_pct: 5 } });
  const perfil: Perfil = { ...base, id: "propio:1", nombre: "Endurecimiento", propio: true, noche: null, luz: null, consignas: consignas(60) };
  const plan = { dias: 6, cada_h: 24 };
  const inicio = AHORA_S - 2 * 86_400 - 3600;
  const paso = 3;
  const estado: EstadoAclimatacion = {
    id: 1,
    estacion_id: 1,
    cultivo_id: 1,
    cultivo_nombre: "Esquejes de higuera",
    perfil,
    origen_nombre: "Enraizado",
    plan,
    inicio,
    paso,
    dia: diaDelPaso(plan, paso),
    pasos: pasosDe(plan),
    hoy: perfilDelPaso({ dia: consignas(90), noche: null, luces: null }, perfil, paso, pasosDe(plan)),
    tramo: null,
    siguiente_s: inicioDelPaso(plan, inicio, paso + 1),
    final_s: inicioDelPaso(plan, inicio, pasosDe(plan)),
    aplicado: true,
    manual: false,
    fallo: null,
    saltando: false,
    en_placa: true,
  };
  return {
    estado,
    manual: { ...estado, manual: true },
    suelta: { ...estado, cultivo_id: null, cultivo_nombre: "", origen_nombre: "", perfil: { ...perfil, id: "", nombre: "" } },
  };
})();

export function CatalogoAclimatacion() {
  return (
    <Pieza
      id="aclimatacion"
      origen={
        <>
          <code>Aclimatacion</code> (<code>aclimatacion.tsx</code>, con los datos de <code>src/lib/aclimatacion.ts</code>):
          en el panel de una caja y en «Cómo va» de un cultivo, por qué día va el paso poco a poco a un perfil, las
          consignas de hoy y las del final, cuándo es el paso siguiente y los botones de saltar al final y de parar. Si
          alguien ha cambiado las consignas a mano, hasta cuándo se respetan y el botón para volver ya. Usa las clases
          del ciclo día y noche.
        </>
      }
    >
      <Aclimatacion aclimatacion={ACLIMATACION.estado} zona={ZONA} ahora_s={AHORA_S} />
      <h3>Consignas cambiadas a mano</h3>
      <Aclimatacion aclimatacion={ACLIMATACION.manual} zona={ZONA} ahora_s={AHORA_S} conCultivo={false} />
      <h3>De unas consignas sueltas, sin cultivo</h3>
      <Aclimatacion aclimatacion={ACLIMATACION.suelta} zona={ZONA} ahora_s={AHORA_S} />
    </Pieza>
  );
}
