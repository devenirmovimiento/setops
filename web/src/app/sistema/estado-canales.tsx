// Estado de entrega de los canales de aviso (`MotorAlertas.estadoCanales`), en el apartado
// «Alertas e informe» de /sistema, junto a «Enviar notificación de prueba».

import { haceCuanto, type EstadoCanal } from "@/lib/alertas";
import { Aviso } from "@/app/componentes/aviso";

/**
 * Cómo entrega cada canal de aviso, junto a «Enviar notificación de prueba». El estado vive
 * en la memoria del proceso que sondea las estaciones (el único que envía): si este no lo
 * es, lo dice en vez de enseñar un «sin envíos» que no sería verdad. Nunca la dirección ni
 * el token del canal: solo su nombre y el motivo del fallo.
 */
export function EstadoCanales({ estados, envia, ahora_s }: { estados: EstadoCanal[]; envia: boolean; ahora_s: number }) {
  const hace = (t_ms: number) => haceCuanto(Math.floor(t_ms / 1000), ahora_s * 1000);
  if (!envia) {
    return (
      <p className="meta" data-estado-canales="otro-proceso">
        Los avisos los envía el proceso que sondea las estaciones, y no es este: aquí no se sabe cómo entrega cada
        canal. La notificación de prueba sí lo comprueba.
      </p>
    );
  }
  return (
    <div className="pila hueco-2" data-estado-canales="este-proceso">
      {estados.map((e) =>
        e.fallandoDesde !== null ? (
          <Aviso key={e.canal} tono="aviso" role="status" data-estado-canal={e.canal} data-salud-canal="falla">
            <strong>{e.canal}</strong> falla desde hace {hace(e.fallandoDesde)}: {e.error}{" "}
            ({e.fallos === 1 ? "1 intento fallido" : `${e.fallos} intentos seguidos fallidos`};{" "}
            {e.ultimoOk !== null ? `último envío bueno hace ${hace(e.ultimoOk)}` : "ningún envío bueno todavía"}).
          </Aviso>
        ) : (
          <p key={e.canal} className="meta" data-estado-canal={e.canal} data-salud-canal={e.ultimoOk !== null ? "bien" : "sin-envios"}>
            <strong>{e.canal}</strong>:{" "}
            {e.ultimoOk !== null ? `entrega bien (último envío hace ${hace(e.ultimoOk)}).` : "sin envíos todavía."}
          </p>
        ),
      )}
    </div>
  );
}
