import { Insignia } from "@/app/componentes/compartidos";
import { EstadoConexion } from "@/app/componentes/avisos";
import { InsigniaCultivo } from "@/app/componentes/lista-cultivos";
import { InsigniaFueraDeServicio } from "@/app/componentes/seccion-servicio";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoInsignias() {
  return (
    <Pieza
      id="insignias"
      origen={
        <>
          <code>Insignia</code> (<code>compartidos.tsx</code>): un estado en una píldora, siempre con texto además
          del color. Las de un estado concreto la envuelven: <code>EstadoConexion</code> (<code>avisos.tsx</code>),{" "}
          <code>InsigniaCultivo</code> (<code>lista-cultivos.tsx</code>) e <code>InsigniaFueraDeServicio</code> (
          <code>seccion-servicio.tsx</code>).
        </>
      }
    >
      <div className="fila">
        <Insignia tono="bien">conectada</Insignia>
        <Insignia tono="aviso">sin datos recientes</Insignia>
        <Insignia tono="grave">sin conexión</Insignia>
        <Insignia tono="neutro">cerrado</Insignia>
      </div>
      <p className="meta">
        Tonos: <code>bien</code>, <code>aviso</code>, <code>grave</code> y <code>neutro</code>.
      </p>
      <div className="ejemplos">
        <Ejemplo nombre={<code>EstadoConexion</code>}>
          <div className="fila">
            <EstadoConexion conexion="conectada" />
            <EstadoConexion conexion="desconectada" />
            <EstadoConexion conexion="comprobando" />
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>InsigniaCultivo</code>}>
          <div className="fila">
            <InsigniaCultivo enCurso />
            <InsigniaCultivo enCurso={false} />
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>InsigniaFueraDeServicio</code>}>
          <div className="fila">
            <InsigniaFueraDeServicio />
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
