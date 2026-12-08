import { MensajeResultado } from "@/app/componentes/compartidos";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoResultado() {
  return (
    <Pieza
      id="resultado"
      origen={
        <>
          <code>MensajeResultado</code> (<code>compartidos.tsx</code>): lo que devuelve una acción. La región está
          siempre en la página, vacía hasta que llega algo, para que el lector de pantalla lo anuncie.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Ha ido bien">
          <MensajeResultado resultado={{ ok: true, mensaje: "Consignas aplicadas en la estación." }} />
        </Ejemplo>
        <Ejemplo nombre="Ha ido mal">
          <MensajeResultado resultado={{ ok: false, mensaje: "La estación no responde. No se ha cambiado nada." }} />
        </Ejemplo>
        <Ejemplo nombre="Mal, con la lista de errores">
          <MensajeResultado
            resultado={{
              ok: false,
              mensaje: "Hay 2 valores que no valen.",
              errores: [
                { campo: "hr_objetivo_pct", mensaje: "Humedad objetivo: entre 40 y 99 %." },
                { campo: "co2_maximo_ppm", mensaje: "CO₂ máximo: entre 400 y 5000 ppm." },
              ],
            }}
          />
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Mientras se envía, con <code>esperando</code>
            </>
          }
        >
          <MensajeResultado resultado={null} enviando esperando="Enviando la prueba…" />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
