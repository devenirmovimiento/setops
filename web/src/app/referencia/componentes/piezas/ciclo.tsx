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
    en_placa: true,
  };
  // El cambio a mano, en una caja con un firmware anterior: el horario lo lleva la web.
  // Con dos tramos de más (firmware 0.51.0): el día entero de un vistazo y un juego por tramo.
  const conTramos = {
    ...perfil,
    noche: {
      ...perfil.noche,
      tramos: [
        { desde_min: 12 * 60, consignas: { ...perfil.consignas, humedad: { ...perfil.consignas.humedad, objetivo_pct: 94 } } },
        { desde_min: 16 * 60, consignas: perfil.consignas },
      ],
    },
  };
  const tramos: EstadoCiclo = { ...estado, perfil: conTramos, tramo: tramoEn(conTramos.noche, AHORA_S, ZONA) };
  return {
    estado,
    manual: { ...estado, manual: true, en_placa: false },
    tramos,
    // El mismo perfil en una caja que no los sigue: solo su día y su noche, y lo dice.
    sinTramos: { ...estado, tramos_sin_aplicar: 2 },
  };
})();

export function CatalogoCiclo() {
  return (
    <Pieza
      id="ciclo"
      origen={
        <>
          <code>CicloDiaNoche</code> (<code>ciclo-dia-noche.tsx</code>, con los datos de <code>src/lib/ciclo.ts</code>):
          en el panel de una caja y en «Cómo va» de un cultivo, el tramo en vigor y hasta cuándo, los dos juegos de
          consignas del perfil y quién lleva el horario: la placa (firmware 0.27.0) o, con uno anterior, la web, con
          su límite. Si alguien ha cambiado las consignas a
          mano, cuándo vuelve el ciclo y el botón para volver ya. Con un perfil de más de dos tramos al día, en una caja
          que los sigue (firmware 0.51.0), el día entero con <code>TramosDia</code> y un juego por tramo; en una que no,
          el aviso de que solo sigue el día y la noche.
        </>
      }
    >
      <CicloDiaNoche ciclo={CICLO.estado} zona={ZONA} />
      <h3>Consignas cambiadas a mano</h3>
      <CicloDiaNoche ciclo={CICLO.manual} zona={ZONA} conPerfil={false} />
      <h3>Más de dos tramos al día</h3>
      <CicloDiaNoche ciclo={CICLO.tramos} zona={ZONA} ahora_s={AHORA_S} />
      <h3>Tramos de más en una caja que solo distingue día y noche</h3>
      <CicloDiaNoche ciclo={CICLO.sinTramos} zona={ZONA} />
    </Pieza>
  );
}
