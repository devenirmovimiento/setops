import { EstadoConexion } from "@/app/componentes/avisos";
import { InsigniaCultivo } from "@/app/componentes/lista-cultivos";
import { InsigniaFueraDeServicio } from "@/app/componentes/seccion-servicio";
import { Ejemplo, Pieza } from "../pieza";
import { Chip } from "@/app/componentes/chip";

export function CatalogoInsignias() {
  return (
    <Pieza
      id="insignias"
      origen={
        <>
          <code>Chip</code> (<code>chip.tsx</code>): un estado en una píldora, siempre con texto además del color,
          con el mismo vocabulario de tonos que <code>Aviso</code>. Las de un estado concreto la envuelven: <code>EstadoConexion</code> (<code>avisos.tsx</code>),{" "}
          <code>InsigniaCultivo</code> (<code>lista-cultivos.tsx</code>) e <code>InsigniaFueraDeServicio</code> (
          <code>seccion-servicio.tsx</code>).
        </>
      }
    >
      <div className="fila">
        <Chip tono="info">en curso</Chip>
        <Chip tono="exito">conectada</Chip>
        <Chip tono="aviso">sin datos recientes</Chip>
        <Chip tono="peligro">sin conexión</Chip>
        <Chip tono="neutro">cerrado</Chip>
      </div>
      <p className="meta">
        Tonos: <code>info</code>, <code>exito</code>, <code>aviso</code>, <code>peligro</code> y <code>neutro</code>; se
        leen en <code>data-tono</code>.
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
