import { CicloDiaNoche } from "@/app/componentes/ciclo-dia-noche";
import { tramoEn, type EstadoCiclo } from "@/lib/ciclo";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

/** Ciclo día y noche de ejemplo: la gírgola de verano con su noche prudente activada. */
const CICLO = (() => {
  const base = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:girgola-verano")!;
  const perfil = { ...base, noche: { ...base.noche!, activa: true } };
  const tramo = tramoEn(perfil.noche, AHORA_S, ZONA);
  const estado: EstadoCiclo = {
    estacion_id: 1,
    cultivo_id: 1,
    cultivo_nombre: "Gírgola lote 3",
    perfil,
    tramo,
    aplicado: true,
    manual: false,
    fallo: null,
  };
  return { estado, manual: { ...estado, manual: true } };
})();

export function CatalogoCiclo() {
  return (
    <Pieza
      id="ciclo"
      origen={
        <>
          <code>CicloDiaNoche</code> (<code>ciclo-dia-noche.tsx</code>, con los datos de <code>src/lib/ciclo.ts</code>):
          en el panel de una caja y en «Cómo va» de un cultivo, el tramo en vigor y hasta cuándo, los dos juegos de
          consignas del perfil y el límite de que el horario vive en la web. Si alguien ha cambiado las consignas a
          mano, cuándo vuelve el ciclo y el botón para volver ya.
        </>
      }
    >
      <CicloDiaNoche ciclo={CICLO.estado} zona={ZONA} />
      <h3>Consignas cambiadas a mano</h3>
      <CicloDiaNoche ciclo={CICLO.manual} zona={ZONA} conPerfil={false} />
    </Pieza>
  );
}
