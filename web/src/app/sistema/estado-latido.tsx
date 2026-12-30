// Estado del latido saliente (src/lib/latido.ts), en el apartado «Alertas e informe» de
// /sistema, junto a los canales de aviso. Nunca la dirección: solo cómo va y por qué falla.

import { haceCuanto } from "@/lib/alertas";
import type { EstadoLatido } from "@/lib/latido";
import { Aviso } from "@/app/componentes/aviso";

export function EstadoDelLatido({ estado, ahora_s }: { estado: EstadoLatido | null; ahora_s: number }) {
  const hace = (t_ms: number) => haceCuanto(Math.floor(t_ms / 1000), ahora_s * 1000);
  if (estado === null) {
    return (
      <p className="meta" data-latido="sin-configurar">
        <strong>Sin latido</strong>: si se para setops, no avisa nadie. Su dirección se define al desplegar.
      </p>
    );
  }
  const ultimo = estado.ultimoOk !== null ? `último envío bueno hace ${hace(estado.ultimoOk)}` : "ningún envío bueno todavía";
  if (estado.invalida) {
    return (
      <Aviso tono="aviso" role="status" data-latido="invalido">
        <strong>El latido no se envía</strong>: la dirección definida al desplegar no es una dirección http(s) válida.
      </Aviso>
    );
  }
  if (estado.detenido !== null) {
    return (
      <Aviso tono="aviso" role="status" data-latido="detenido">
        <strong>El latido no se envía</strong>: {estado.detenido} ({ultimo}).
      </Aviso>
    );
  }
  if (estado.fallandoDesde !== null) {
    return (
      <Aviso tono="aviso" role="status" data-latido="falla">
        <strong>El latido</strong> falla desde hace {hace(estado.fallandoDesde)}: {estado.error} (
        {estado.fallos === 1 ? "1 intento fallido" : `${estado.fallos} intentos seguidos fallidos`}; {ultimo}).
      </Aviso>
    );
  }
  if (!estado.sondea) {
    return (
      <p className="meta" data-latido="otro-proceso">
        <strong>Latido</strong>: lo envía el proceso que sondea las estaciones, y no es este.
      </p>
    );
  }
  return (
    <p className="meta" data-latido={estado.ultimoOk !== null ? "bien" : "sin-envios"}>
      <strong>Latido</strong>: {estado.ultimoOk !== null ? `sale bien (último envío hace ${hace(estado.ultimoOk)}).` : "sin envíos todavía."}
    </p>
  );
}
