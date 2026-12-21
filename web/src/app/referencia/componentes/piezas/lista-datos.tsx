import { Dato, ListaDatos } from "@/app/componentes/lista-datos";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoListaDatos() {
  return (
    <Pieza
      id="lista-datos"
      origen={
        <>
          Los datos de una cosa (un cultivo, una regla, un insumo, una placa) son una <code>ListaDatos</code> con un{" "}
          <code>Dato</code> por cada uno (<code>lista-datos.tsx</code>): un <code>&lt;dl&gt;</code> con su{" "}
          <code>&lt;dt&gt;</code> y su <code>&lt;dd&gt;</code>, en fila o, con <code>forma=&quot;columnas&quot;</code>, el
          nombre a la izquierda y el valor a la derecha: es el <code>orientation=&quot;horizontal&quot;</code> de Bardioc,
          con el nombre en una columna de 10rem, y apila nombre y valor cuando la propia lista mide menos de 28rem. Un
          dato sin valor dice «—».
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>ListaDatos</code>}>
          <ListaDatos>
            <Dato termino="Día">23, desde el 23 nov</Dato>
            <Dato termino="Cosechado">1,57 kg en 3 cosechas</Dato>
            <Dato termino="Eficiencia biológica">31,4 %</Dato>
            <Dato termino="Coste por kilo">5,00 por kg</Dato>
          </ListaDatos>
        </Ejemplo>
        <Ejemplo nombre={<code>ListaDatos forma=&quot;columnas&quot;</code>}>
          <ListaDatos forma="columnas">
            <Dato termino="Chip">ESP32-D0WD-V3 (revisión v3.1)</Dato>
            <Dato termino="MAC">02:1F:EC:00:A8:FF</Dato>
            <Dato termino="Señal">−61 dBm (buena)</Dato>
            <Dato termino="Memoria libre" />
          </ListaDatos>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
