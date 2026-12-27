import { BotonesPaso, PasosAsistente } from "@/app/componentes/pasos-asistente";
import { indicePaso, PASOS_ASISTENTE } from "@/lib/asistente-cultivo";
import { Pieza } from "../pieza";
import { conRutaBase } from "@/lib/ruta-base";

export function CatalogoPasos() {
  const i = indicePaso("donde");
  return (
    <Pieza
      id="pasos"
      origen={
        <>
          <code>PasosAsistente</code> y <code>BotonesPaso</code> (<code>pasos-asistente.tsx</code>): el asistente para
          empezar un cultivo (<code>/cultivos/nuevo</code>). Los pasos hechos son enlaces para volver; cada botón envía el
          formulario del paso con <code>name=&quot;paso&quot;</code>, así que funciona sin JavaScript.
        </>
      }
    >
      <PasosAsistente pasos={PASOS_ASISTENTE} actual="donde" enlace={() => "/referencia/componentes#pasos"} etiqueta="Pasos de ejemplo" />
      <form action={conRutaBase("/referencia/componentes")} method="get" className="formulario-cultivo pila hueco-4">
        <BotonesPaso anterior={PASOS_ASISTENTE[i - 1]} siguiente={PASOS_ASISTENTE[i + 1]} />
      </form>
    </Pieza>
  );
}
