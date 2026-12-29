// La ayuda única de un bloque (un grupo de consignas) o de una página: un «?» junto a su título
// que despliega en una sola ventana cómo funciona y los términos del glosario que le tocan.
//
// Como `AyudaTermino`, usa el atributo `popover`: se abre sin JavaScript y con el teclado, y
// Escape o tocar fuera la cierran. El botón (`BotonAyudaBloque`) y el texto
// (`TextoAyudaBloque`) van por separado, unidos por `id`, porque el título de un grupo es un
// `<legend>` y ahí no caben párrafos. En las vistas que tienen las explicaciones abiertas, el
// texto se ve sin pulsar nada y el «?» no sale (estilos/componentes/ayuda.css).

import type { ReactNode } from "react";
import { enlaceGlosario, terminoDe, type ClaveGlosario } from "@/lib/glosario";
import Link from "./enlace";
import { Boton } from "./boton";

/** Un término dentro de la ayuda de un bloque. `sinBreve`: el texto del bloque ya lo dice. */
export interface TerminoBloque {
  clave: ClaveGlosario;
  sinBreve?: boolean;
}

export function BotonAyudaBloque({ id, nombre }: { id: string; nombre: string }) {
  return (
    <span className="termino-ayuda ayuda-bloque-interruptor" data-ayuda-bloque={id}>
      <Boton type="button" variante="plano" className="boton-ayuda" popoverTarget={id} aria-label={nombre}>
        ?
      </Boton>
    </span>
  );
}

export function TextoAyudaBloque({
  id,
  titulo,
  terminos = [],
  children,
}: {
  id: string;
  titulo: ReactNode;
  terminos?: readonly TerminoBloque[];
  children?: ReactNode;
}) {
  return (
    <div id={id} popover="auto" className="ayuda-desplegada ayuda-bloque" role="note" data-texto-ayuda-bloque="">
      <strong className="ayuda-desplegada-titulo">{titulo}</strong>
      {children}
      {terminos.map(({ clave, sinBreve }) => {
        const t = terminoDe(clave);
        return (
          <p key={clave} data-termino={clave}>
            <strong>{t.termino}.</strong> {sinBreve ? null : `${t.breve} `}
            <Link href={enlaceGlosario(clave)} aria-label={`Más en el glosario: ${t.termino}`}>
              Más en el glosario
            </Link>
          </p>
        );
      })}
    </div>
  );
}
