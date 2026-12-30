import { ESCENAS, ILUSTRACIONES, Ilustracion, IlustracionEspecie } from "@/app/componentes/ilustracion";
import { ESPECIES } from "@/lib/especies";
import { Ejemplo, Pieza } from "../pieza";

const NOMBRES: Record<string, string> = {
  ...Object.fromEntries(ESPECIES.map((e) => [e.clave, e.nombre])),
  generica: "Genérica (fuera del catálogo)",
  caja: "La caja",
  "tipo-planta": "Planta (tipo de cultivo)",
  "tipo-brotes": "Brotes (tipo de cultivo)",
  "tipo-propagacion": "Propagación (tipo de cultivo)",
  "tipo-coleccion": "Colección (tipo de cultivo)",
  "sin-cultivos": "Sin cultivos",
  "sin-datos": "Sin datos",
  "en-orden": "Todo en orden",
};

export function CatalogoIlustraciones() {
  const especies = ILUSTRACIONES.filter((c) => c !== "caja" && !(ESCENAS as readonly string[]).includes(c));
  return (
    <Pieza
      id="ilustraciones"
      origen={
        <>
          <code>Ilustracion</code> (<code>ilustracion.tsx</code>): dibujos a línea propios, uno por especie del catálogo
          (<code>src/lib/especies.ts</code>) más uno genérico, uno por tipo de cultivo que no es de setas, el de la caja y tres escenas para los estados vacíos. Con{" "}
          <code>currentColor</code>: toman el color del texto en los dos temas. <code>IlustracionEspecie</code> elige el de
          lo escrito en el campo «especie» de un cultivo. Tres tamaños: <code>pequena</code> (barra lateral y listas, sin los
          trazos de detalle), <code>media</code> (tarjetas) y <code>grande</code> (escenas de <code>EstadoVacio</code>).
        </>
      }
    >
      <ul className="muestras-ilustraciones" data-ilustraciones={especies.length}>
        {especies.map((clave) => (
          <li key={clave} className="pila hueco-2">
            <Ilustracion nombre={clave} />
            <span className="fila fila-continua hueco-2">
              <Ilustracion nombre={clave} tamano="pequena" />
              <span>{NOMBRES[clave]}</span>
            </span>
            <code>{clave}</code>
          </li>
        ))}
      </ul>
      <div className="ejemplos">
        <Ejemplo nombre={<code>Ilustracion nombre=&quot;caja&quot;</code>}>
          <Ilustracion nombre="caja" />
        </Ejemplo>
        {ESCENAS.map((escena) => (
          <Ejemplo key={escena} nombre={<code>Ilustracion nombre=&quot;{escena}&quot; tamano=&quot;grande&quot;</code>}>
            <Ilustracion nombre={escena} tamano="grande" />
            <p className="meta">{NOMBRES[escena]}</p>
          </Ejemplo>
        ))}
        <Ejemplo nombre={<code>IlustracionEspecie especie=&quot;Lentinula edodes&quot;</code>}>
          <IlustracionEspecie especie="Lentinula edodes" />
        </Ejemplo>
        <Ejemplo nombre={<code>IlustracionEspecie especie=&quot;Agaricus bisporus&quot;</code>}>
          <IlustracionEspecie especie="Agaricus bisporus" />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
