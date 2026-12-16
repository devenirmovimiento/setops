import { ICONOS_NAV, IconoNav } from "@/app/componentes/icono-nav";
import { Pieza } from "../pieza";

export function CatalogoIconos() {
  return (
    <Pieza
      id="iconos"
      origen={
        <>
          <code>IconoNav</code> (<code>icono-nav.tsx</code>): un icono por entrada de la barra lateral, dibujado a mano
          en SVG, y los tres del conmutador de tema de su pie (<code>tema-claro</code>, <code>tema-oscuro</code> y{" "}
          <code>tema-auto</code>). Toma el color del texto y es decorativo: el nombre va al lado, o en el{" "}
          <code>aria-label</code> de su botón. Una entrada sin icono propio (una estación, <code>estacion-3</code>) lleva
          el de estación.
        </>
      }
    >
      <ul className="muestras-iconos">
        {ICONOS_NAV.map((clave) => (
          <li key={clave} className="fila fila-continua">
            <IconoNav entrada={clave} />
            <code>{clave}</code>
          </li>
        ))}
      </ul>
    </Pieza>
  );
}
