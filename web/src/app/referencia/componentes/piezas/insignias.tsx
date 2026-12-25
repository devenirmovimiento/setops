import { EstadoConexion } from "@/app/componentes/avisos";
import { InsigniaCultivo } from "@/app/componentes/lista-cultivos";
import { InsigniaFueraDeServicio } from "@/app/componentes/seccion-servicio";
import { InsigniaManual } from "@/app/componentes/insignia-manual";
import { MANUAL_DE_ARRANQUE } from "@/lib/api-estacion/manual";
import { Ejemplo, Pieza } from "../pieza";
import { Chip } from "@/app/componentes/chip";
import { ChipTipo } from "@/app/componentes/chip-tipo";
import { TIPOS_CULTIVO } from "@/lib/tipo-cultivo";
import { EtiquetaEstado, PuntoEstado } from "@/app/componentes/etiqueta-estado";

export function CatalogoInsignias() {
  return (
    <Pieza
      id="insignias"
      origen={
        <>
          <code>Chip</code> (<code>chip.tsx</code>): un estado en una píldora, siempre con texto además del color,
          con el mismo vocabulario de tonos que <code>Aviso</code>. Las de un estado concreto la envuelven: <code>EstadoConexion</code> (<code>avisos.tsx</code>),{" "}
          <code>InsigniaCultivo</code> (<code>lista-cultivos.tsx</code>), <code>InsigniaFueraDeServicio</code> (
          <code>seccion-servicio.tsx</code>), <code>InsigniaManual</code> (<code>insignia-manual.tsx</code>) y{" "}
          <code>ChipTipo</code> (<code>chip-tipo.tsx</code>).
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
        <Ejemplo
          nombre={
            <>
              <code>EtiquetaEstado</code> y <code>PuntoEstado</code> (<code>etiqueta-estado.tsx</code>, el{" "}
              <code>StatusLabel</code> y el <code>StatusDot</code> de Bardioc)
            </>
          }
        >
          <div className="fila">
            <EtiquetaEstado tono="exito" forma="✓">
              En orden
            </EtiquetaEstado>
            <EtiquetaEstado tono="aviso" forma="▲">
              2 avisos
            </EtiquetaEstado>
            <EtiquetaEstado tono="peligro" forma="✕">
              Grave
            </EtiquetaEstado>
            <EtiquetaEstado tono="neutro" forma="‖">
              Parada
            </EtiquetaEstado>
            <EtiquetaEstado tono="info" forma="◆">
              en prueba
            </EtiquetaEstado>
          </div>
          <p className="meta">
            El estado sin fondo, para filas, listas y cabeceras: la forma (la que se lee sin color) en el color de su tono
            y la palabra al lado; aviso y peligro, enteros en su color. Lo usan <code>EstadoGeneral</code>, la fila de{" "}
            <code>EstadoActuador</code> y la conexión de la pared. Nunca se parte: si no cabe, acaba en «…». El punto (
            <PuntoEstado vivo /> lleno, <PuntoEstado vivo={false} /> hueco) es decorativo, siempre junto a su palabra.
          </p>
        </Ejemplo>
        <Ejemplo nombre={<code>InsigniaCultivo</code>}>
          <div className="fila">
            <InsigniaCultivo enCurso />
            <InsigniaCultivo enCurso={false} />
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>ChipTipo</code> (<code>chip-tipo.tsx</code>)
            </>
          }
        >
          <div className="fila" data-ejemplo-chip-tipo>
            {TIPOS_CULTIVO.map((t) => (
              <ChipTipo key={t} tipo={t} siempre />
            ))}
          </div>
          <p className="meta">
            El tipo de un cultivo junto a su nombre (<code>src/lib/tipo-cultivo.ts</code>). Mientras todos los cultivos
            son de setas no se pinta; aquí va con <code>siempre</code>.
          </p>
        </Ejemplo>
        <Ejemplo nombre={<code>InsigniaFueraDeServicio</code>}>
          <div className="fila">
            <InsigniaFueraDeServicio />
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>InsigniaManual</code>}>
          <div className="fila">
            <InsigniaManual estado={{ manual: { ...MANUAL_DE_ARRANQUE, calentador: "encendido" } }} />
            <InsigniaManual estado={{ manual: { ...MANUAL_DE_ARRANQUE, ventilador: "apagado" } }} />
          </div>
          <p className="meta">
            Alguna salida está a mano y no vuelve sola a automático: en aviso si hay alguna encendida, en info si solo
            hay apagadas. Sin ninguna a mano no pinta nada.
          </p>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
