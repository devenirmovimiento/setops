"use client";

// Bloque de órdenes de la terminal con su botón «Copiar» («Cómo empezar», en
// /referencia/empezar, y la cámara, en /referencia/construir). Las órdenes parten de línea en vez de desbordar; sin JavaScript se
// seleccionan a mano y el botón no hace nada. Estilos en estilos/componentes/copiar-ordenes.css;
// se enseña en el catálogo (/referencia/componentes/botones). Con `conTope`, para un texto que
// puede crecer sin fin (el registro de /sistema/errores), el bloque tiene un alto máximo y se
// desplaza por dentro, también con el teclado.

import { BotonCopiar } from "./boton-copiar";

export function CopiarOrdenes({ ordenes, etiqueta, conTope = false }: { ordenes: string; etiqueta: string; conTope?: boolean }) {
  return (
    <div className={conTope ? "copiar-ordenes copiar-ordenes-con-tope" : "copiar-ordenes"} data-copiar-ordenes>
      <pre aria-label={etiqueta} {...(conTope ? { tabIndex: 0, role: "region" } : {})}>
        <code>{ordenes}</code>
      </pre>
      <div className="copiar-ordenes-pie">
        <BotonCopiar texto={ordenes} data-copiar copiado="Copiadas." fallo="No se pudieron copiar: selecciónalas a mano." />
      </div>
    </div>
  );
}
