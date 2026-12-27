// Bloque «pH y conductividad del agua» de «Mantenimiento»: las sondas que lleva la caja, lo que
// miden y el asistente para calibrarlas. Solo informan: aquí no hay nada que dosifique.

import { IDS_SONDAS_AGUA, nombreSondaAgua, type IdSondaAgua } from "@/lib/api-estacion/agua";
import { aguaMedida, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { textoFranja } from "@/lib/franja-agua";
import type { FranjaDeCaja } from "@/lib/franja-caja";
import { REGISTRO_MAGNITUDES } from "@/lib/magnitudes";
import { Ayuda, Explicacion, Seccion } from "./compartidos";
import { FormularioAgua } from "./formulario-agua";
import { Dato, ListaDatos } from "./lista-datos";

function textoLectura(estado: Pick<EstadoEstacion, "sensores">, id: IdSondaAgua): string {
  const { puntos_calibracion: puntos, compensacion_c } = estado.sensores[id]!;
  const valor = aguaMedida(estado, id);
  if (valor === null) return "sin lectura: revisa el cable";
  const { unidad, decimales } = REGISTRO_MAGNITUDES[id];
  const cifra = valor.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  return [
    `${cifra}${unidad ? ` ${unidad}` : ""}`,
    puntos === null ? null : puntos === 0 ? "sin calibrar" : `${puntos} ${puntos === 1 ? "punto calibrado" : "puntos calibrados"}`,
    compensacion_c === null
      ? "compensado a 25 °C fijos"
      : `compensado con el agua a ${compensacion_c.toLocaleString("es-ES", { maximumFractionDigits: 1 })} °C`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SeccionAgua({
  estacionId,
  estado,
  franja,
  guardada,
}: {
  estacionId: number;
  estado: Pick<EstadoEstacion, "sensores"> | null;
  /** La franja de la fase del cultivo en curso, si su perfil la lleva. */
  franja: FranjaDeCaja | null;
  guardada: boolean;
}) {
  const sondas = IDS_SONDAS_AGUA.filter((id) => estado?.sensores[id]);
  return (
    <Seccion
      id="agua"
      titulo="pH y conductividad del agua"
      ayuda={<Ayuda>Solo informan y avisan: la caja no corrige el agua. Lo que haya que añadir se añade a mano.</Ayuda>}
    >
      <ListaDatos>
        {sondas.map((id) => (
          <Dato key={id} termino={nombreSondaAgua(id)} data-sonda-agua={id}>
            {textoLectura(estado!, id)}
            {franja?.franja[id] ? ` · franja de «${franja.perfil}», ${textoFranja(id, franja.franja[id])}` : ""}
          </Dato>
        ))}
      </ListaDatos>
      <Explicacion resumen="Cuándo calibrar y cómo guardar las sondas">
        <p>
          Calíbralas al montarlas, al cambiar de sonda y cuando lo pida el recordatorio. Usa soluciones nuevas y a
          temperatura ambiente, y aclara la sonda con agua destilada entre una y otra. Para que la temperatura se
          compense, mete la sonda DS18B20 en el depósito y márcalo en «Instalación».
        </p>
        <p>
          La sonda de pH no puede secarse: si la sacas del agua, guárdala con su tapón y solución de almacenamiento
          (KCl), nunca en agua destilada. La de conductividad se guarda limpia y seca.
        </p>
      </Explicacion>
      {sondas.map((id) => (
        <FormularioAgua key={id} estacionId={estacionId} sonda={id} puntos={estado!.sensores[id]!.puntos_calibracion} guardada={guardada} />
      ))}
    </Seccion>
  );
}
