import { Chip } from "@/app/componentes/chip";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { Ejemplo, Pieza } from "../pieza";

const MUESTRAS = ["Primera", "Segunda", "Tercera"];

export function CatalogoComposicion() {
  return (
    <Pieza
      id="composicion"
      origen={
        <>
          Utilidades de composición (<code>estilos/componentes/utilidades.css</code>): se combinan en el marcado en
          vez de repetir sus declaraciones en una regla propia. <code>pila</code> (uno debajo de otro),{" "}
          <code>fila</code> (uno al lado de otro, y que bajen si no caben; con <code>fila-extremos</code>,{" "}
          <code>fila-continua</code> y <code>alinear-base</code>), <code>rejilla</code> (tantas columnas como quepan;{" "}
          <code>rejilla-ancha</code>), <code>dos-columnas</code> (las secciones de una página de ajustes o los bloques
          de un formulario largo, en dos columnas cuando el contenido pasa de 56rem; lo que va a lo ancho de las dos,
          con <code>ancho-completo</code>), <code>rejilla-secciones</code> (los grupos de un formulario o las
          secciones de una página de ajustes en tantas columnas como quepan, de 36rem como poco: una en el portátil,
          dos a 1920 px y tres a 2560; reparte las cajas sin ensanchar los campos), <code>lista-limpia</code> (sin viñetas ni sangría) y los huecos de la
          escala, <code>hueco-1</code> a <code>hueco-6</code>.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>lista-limpia pila hueco-2</code>}>
          <ul className="lista-limpia pila hueco-2">
            {MUESTRAS.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>fila</code>}>
          <div className="fila">
            {MUESTRAS.map((m) => (
              <Chip key={m} tono="neutro">
                {m}
              </Chip>
            ))}
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>fila fila-extremos</code>}>
          <div className="fila fila-extremos">
            <strong>Título</strong>
            <a href="#composicion">Acción →</a>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>lista-limpia rejilla</code>}>
          <ul className="lista-limpia rejilla hueco-3">
            {MUESTRAS.map((m) => (
              <Tarjeta key={m} como="li">
                {m}
              </Tarjeta>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>dos-columnas</code>}>
          <div className="dos-columnas hueco-3">
            {MUESTRAS.slice(0, 2).map((m) => (
              <Tarjeta key={m}>{m}</Tarjeta>
            ))}
            <Tarjeta className="ancho-completo">{MUESTRAS[2]}, con ancho-completo</Tarjeta>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>rejilla-secciones</code>}>
          <div className="rejilla-secciones hueco-3">
            {MUESTRAS.map((m) => (
              <Tarjeta key={m}>{m}</Tarjeta>
            ))}
            <Tarjeta className="ancho-completo">Cuarta, con ancho-completo</Tarjeta>
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
